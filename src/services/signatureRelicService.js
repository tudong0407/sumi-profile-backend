/**
 * src/services/signatureRelicService.js
 * Đài Quay Trấn (Signature Relic Gacha) & Thức Tỉnh Trấn Bảo 3 Dạng (SuMi Ver 2.6):
 * - Quy đổi 2 chiều thanh toán linh hoạt (không bị trần 200 TT Chủ Nhật cản trở):
 *   + Từ TT đã tích (`users.red_gold_crystals`): 2 TT = 15 Vé Cầu Trấn (1 chiều TT -> Vé).
 *   + Từ LT trực tiếp (`users.linh_thach`) theo đúng 1.45x giá /roll 80 LT:
 *     1 Vé = 116 LT • 10x (9 Vé) = 1.044 LT • Gói 15 Vé = 1.740 LT.
 * - Tỉ lệ & Bảo hiểm:
 *   + Pool Thần Thoại nâng lên 1.00% (0.03% Độc Nhất + 0.97% Thần Thoại thường).
 *   + Cứu Cực Trấn Bảo: 0.0065% / lượt (TUYỆT ĐỐI miễn nhiễm mọi buff Luck!).
 *   + Bảo hiểm cứng (Hard Pity): 9.580 lượt (chắc chắn nổ Cứu Cực ở lượt 9.580 và reset pity = 0).
 * - Bộ lọc Pet đang sở hữu & chống trùng 0%:
 *   + Chỉ rơi Trấn Bảo thuộc 120 món công khai của các Kemonomimi/Nữ Tinh Linh mà user ĐANG SỞ HỮU và CHƯA CÓ.
 *   + Nếu sở hữu 0 Pet đủ điều kiện HOẶC đã đủ 3/3 cho toàn bộ Pet đang có -> CHẶN TRƯỚC KHI QUAY (0 mất vé/LT/TT).
 *   + Nếu quay 10x (9 Vé) mà nổ nốt món cuối cùng ở lượt k < 10 -> DỪNG NGAY và hoàn trả Vé/LT dư theo tỉ lệ pro-rata!
 * - Thức Tỉnh 3 Dạng:
 *   + Dạng 1 (0 TT): Nguyên Bản Cứu Cực.
 *   + Dạng 2 (20 TT, cần Pet chủ nhân Chân Thần+): Thức Tỉnh Chân Thần (mở Tuyệt Kỹ Trấn Bảo v1).
 *   + Dạng 3 (40 TT, cần Pet chủ nhân Hồn Nguyên): Đỉnh Cao Hồn Nguyên (MAX chỉ số +35%+, Tuyệt Kỹ v2, Thần Kỹ Sáng Thế 3 trục).
 * - Tuyệt đối 0 Unicode pictograph emojis.
 */

import { supabase as _supabase } from '../config/supabase.js';
import {
  EQUIPMENT_CATALOG,
  EQUIPMENT_BY_ID,
  PET_BY_TYPE,
  MYTHIC_UNIQUE_ITEM_IDS,
  V26_SIGNATURE_RELICS,
  V26_PUBLIC_SIGNATURE_RELICS,
  V26_SIGNATURE_BY_ID,
  V26_PUBLIC_SIGNATURE_OWNER_PET_IDS,
  SIGNATURE_STAGE_CONFIG,
  normalizeSignatureStage,
  getSignatureRelicAssetPath,
  getSignatureRelicStageStats,
  getSignatureRelicUltimateForStage,
  getSignatureRelicGenesisForStage,
} from '../data/catalog.js';
import { em, uiEm, tierEmoji, itemEmoji, gradeEmoji } from '../config/emojiHelper.js';
import { withGlobalUserLock, parsePositiveSafeInt } from '../utils/userMutex.js';
import {
  adjustUserLinhThachAtomic,
  adjustUserRedGoldCrystalsAtomic,
  adjustUserSignatureTicketsAtomic,
} from '../utils/atomicLedger.js';
import { invalidateInventoryCache } from './inventoryService.js';

let supabase = _supabase;

export function __setSupabaseMockForSignatureRelics(mockClient) {
  supabase = mockClient === undefined ? _supabase : mockClient;
}

export const SIGNATURE_TT_PER_BUNDLE = 2;
export const SIGNATURE_TICKETS_PER_TT_BUNDLE = 15;
export const SIGNATURE_TICKET_COST_1X = 1;
export const SIGNATURE_TICKET_COST_10X = 9;
export const SIGNATURE_LT_PER_TICKET = 116; // 80 * 1.45
export const SIGNATURE_LT_10X_COST = 1044; // 720 * 1.45 = 9 * 116
export const SIGNATURE_LT_15_BUNDLE_COST = 1740; // 116 * 15

export const SIGNATURE_HARD_PITY = 9580;

export const SIGNATURE_RATES = Object.freeze({
  cuuCuc: 0.000065, // 0.0065% — strictly immune to Luck buffs
  uniqueMythic: 0.0003, // 0.03%
  standardMythic: 0.0097, // 0.97% (total Mythic pool = 1.00%)
  mythicTotal: 0.01,
  epic: 0.14,
  rare: 0.25,
  common: 0.599935,
});

export const SIGNATURE_AWAKEN_FEES = Object.freeze({
  2: 20,
  3: 40,
});

const ENCHANT_GRADE_RANK = Object.freeze({ D: 0, C: 1, B: 2, A: 3, S: 4 });

function rollDefaultEnchantGrade(rng = Math.random) {
  const r = rng() * 100;
  if (r < 2) return 'S';
  if (r < 10) return 'A';
  if (r < 28) return 'B';
  if (r < 58) return 'C';
  return 'D';
}

export function computeSignatureGachaEligiblePool(ownedPetTypes, ownedItemIds) {
  const petSet = ownedPetTypes instanceof Set ? ownedPetTypes : new Set(ownedPetTypes || []);
  const itemSet = ownedItemIds instanceof Set ? ownedItemIds : new Set(ownedItemIds || []);

  const ownedEligiblePets = [...V26_PUBLIC_SIGNATURE_OWNER_PET_IDS].filter((pt) => petSet.has(pt));
  const totalForOwnedPets = V26_PUBLIC_SIGNATURE_RELICS.filter((r) => petSet.has(r.signature_pet_type));
  const missingRelics = totalForOwnedPets.filter((r) => !itemSet.has(r.item_id));

  return {
    ownedEligiblePets,
    totalForOwnedPetsCount: totalForOwnedPets.length,
    ownedForEligiblePetsCount: totalForOwnedPets.length - missingRelics.length,
    missingRelics,
  };
}

/**
 * Quay phân bậc 1 lượt tại Đài Quay Trấn.
 * LƯU Ý: Cứu Cực (0.0065%) TUYỆT ĐỐI miễn nhiễm mọi buff Luck — cố ý bỏ qua mọi tham số luck!
 */
export function rollSingleSignatureTier(rng = Math.random, nextPity = 1) {
  if (Number(nextPity) >= SIGNATURE_HARD_PITY) {
    return { tier: 'cuu_cuc', pityTriggered: true };
  }
  const r = Number(rng());
  const cuuCut = SIGNATURE_RATES.cuuCuc;
  const uniqCut = cuuCut + SIGNATURE_RATES.uniqueMythic;
  const mythicCut = cuuCut + SIGNATURE_RATES.mythicTotal;
  const epicCut = mythicCut + SIGNATURE_RATES.epic;
  const rareCut = epicCut + SIGNATURE_RATES.rare;

  if (r < cuuCut) return { tier: 'cuu_cuc', pityTriggered: false };
  if (r < uniqCut) return { tier: 'unique_mythic', pityTriggered: false };
  if (r < mythicCut) return { tier: 'mythic', pityTriggered: false };
  if (r < epicCut) return { tier: 'epic', pityTriggered: false };
  if (r < rareCut) return { tier: 'rare', pityTriggered: false };
  return { tier: 'common', pityTriggered: false };
}

/**
 * Tính hoàn trả pro-rata khi quay 10x (9 Vé hoặc 1.044 LT) nhưng đã hoàn tất 100% Trấn Bảo ở lượt k < 10.
 */
export function computeMid10xUnusedRefund(rollsExecuted, { paidWith = 'tickets', totalPaidTickets = SIGNATURE_TICKET_COST_10X, totalPaidLt = SIGNATURE_LT_10X_COST } = {}) {
  const k = Math.max(0, Math.min(10, Math.floor(Number(rollsExecuted) || 0)));
  if (k >= 10) return { unusedRolls: 0, refundTickets: 0, refundLt: 0 };
  const unusedRolls = 10 - k;
  if (paidWith === 'tickets') {
    const refundTickets = Math.floor((unusedRolls / 10) * Number(totalPaidTickets || SIGNATURE_TICKET_COST_10X));
    return { unusedRolls, refundTickets, refundLt: 0 };
  }
  if (paidWith === 'lt') {
    const refundLt = Math.floor((unusedRolls / 10) * Number(totalPaidLt || SIGNATURE_LT_10X_COST));
    return { unusedRolls, refundTickets: 0, refundLt };
  }
  return { unusedRolls, refundTickets: 0, refundLt: 0 };
}

async function fetchUserSignatureState(cleanId) {
  const [userRes, petsRes, itemsRes] = await Promise.all([
    supabase
      .from('users')
      .select('user_id, linh_thach, red_gold_crystals, signature_tickets, signature_pity')
      .eq('user_id', cleanId)
      .maybeSingle(),
    supabase
      .from('user_pets')
      .select('pet_id, pet_type, pet_name, is_evolved, is_hon_nguyen')
      .eq('user_id', cleanId),
    supabase
      .from('user_pet_items')
      .select('id, item_id, quantity, enchant_grade, signature_stage, equipped_to_pet, slot')
      .eq('user_id', cleanId),
  ]);

  if (userRes?.error) throw new Error(`User lookup failed: ${userRes.error.message}`);
  if (petsRes?.error) throw new Error(`Pet lookup failed: ${petsRes.error.message}`);
  if (itemsRes?.error) throw new Error(`Item lookup failed: ${itemsRes.error.message}`);

  return {
    user: userRes?.data || null,
    pets: Array.isArray(petsRes?.data) ? petsRes.data : [],
    items: Array.isArray(itemsRes?.data) ? itemsRes.data : [],
  };
}

export async function getSignatureGachaHub(userId) {
  const cleanId = String(userId || '').trim();
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'Thiếu userId hợp lệ.' };
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Không thể kết nối cơ sở dữ liệu.' };

  const { user, pets, items } = await fetchUserSignatureState(cleanId);
  if (!user) return { success: false, status: 404, error: 'USER_NOT_FOUND', message: 'Chưa có hồ sơ người chơi.' };

  const ownedPetTypes = new Set(pets.map((p) => p.pet_type));
  const ownedItemIds = new Set(items.map((it) => it.item_id));
  const poolInfo = computeSignatureGachaEligiblePool(ownedPetTypes, ownedItemIds);

  const linhThach = Number(user.linh_thach || 0);
  const crystals = Number(user.red_gold_crystals || 0);
  const tickets = Number(user.signature_tickets || 0);
  const pity = Number(user.signature_pity || 0);
  const remainingPity = Math.max(0, SIGNATURE_HARD_PITY - pity);
  const canRoll = poolInfo.ownedEligiblePets.length > 0 && poolInfo.missingRelics.length > 0;

  const lines = [
    `${tierEmoji('cuu_cuc')} **ĐÀI QUAY TRẤN — CỨU CỰC CHUYÊN VŨ (VER 2.6)**`,
    `• **Tài sản hiện có:** **${tickets.toLocaleString('vi-VN')} Vé Cầu Trấn** • **${crystals.toLocaleString('vi-VN')} TT** ${em('red_gold_crystal')} • **${linhThach.toLocaleString('vi-VN')} LT** ${em('su_linhthach')}`,
    `• **Bảo hiểm cứng (Hard Pity):** \`${pity.toLocaleString('vi-VN')} / ${SIGNATURE_HARD_PITY.toLocaleString('vi-VN')}\` *(còn ${remainingPity.toLocaleString('vi-VN')} lượt)*`,
    `• **Bể Cứu Cực khả dụng (0% trùng):** **${poolInfo.missingRelics.length}** món chưa có *(từ ${poolInfo.ownedEligiblePets.length} Kemonomimi/Nữ Tinh Linh đang sở hữu • đã thu thập ${poolInfo.ownedForEligiblePetsCount}/${poolInfo.totalForOwnedPetsCount})*`,
    `• **Tỉ lệ rớt Đài Quay Trấn:**`,
    `\u00A0\u00A0↳ Cứu Cực Chuyên Vũ: **0.0065%** *(miễn nhiễm hoàn toàn buff Luck)*`,
    `\u00A0\u00A0↳ Thần Thoại nâng cấp: **1.00%** *(0.03% Độc Nhất + 0.97% Thần Thoại thường)*`,
    `• **Quy đổi Vé & Thanh toán (không bị trần 200 TT Chủ Nhật cản trở):**`,
    `\u00A0\u00A0↳ Từ TT tích trữ (1 chiều): **${SIGNATURE_TT_PER_BUNDLE} TT = ${SIGNATURE_TICKETS_PER_TT_BUNDLE} Vé Cầu Trấn**`,
    `\u00A0\u00A0↳ Trả thẳng LT (1.45× giá /roll): **1 Vé = ${SIGNATURE_LT_PER_TICKET} LT** • **10× (9 Vé) = ${SIGNATURE_LT_10X_COST.toLocaleString('vi-VN')} LT** • **Gói 15 Vé = ${SIGNATURE_LT_15_BUNDLE_COST.toLocaleString('vi-VN')} LT**`,
  ];

  return {
    success: true,
    user_id: cleanId,
    linh_thach: linhThach,
    red_gold_crystals: crystals,
    signature_tickets: tickets,
    signature_pity: pity,
    hard_pity: SIGNATURE_HARD_PITY,
    remaining_pity: remainingPity,
    can_roll: canRoll,
    owned_eligible_pet_count: poolInfo.ownedEligiblePets.length,
    owned_eligible_pets: poolInfo.ownedEligiblePets,
    eligible_missing_count: poolInfo.missingRelics.length,
    eligible_owned_count: poolInfo.ownedForEligiblePetsCount,
    eligible_total_count: poolInfo.totalForOwnedPetsCount,
    rates: SIGNATURE_RATES,
    pricing: {
      tt_per_bundle: SIGNATURE_TT_PER_BUNDLE,
      tickets_per_tt_bundle: SIGNATURE_TICKETS_PER_TT_BUNDLE,
      lt_per_ticket: SIGNATURE_LT_PER_TICKET,
      lt_10x_cost: SIGNATURE_LT_10X_COST,
      lt_15_bundle_cost: SIGNATURE_LT_15_BUNDLE_COST,
      tickets_1x: SIGNATURE_TICKET_COST_1X,
      tickets_10x: SIGNATURE_TICKET_COST_10X,
    },
    message: lines.join('\n'),
  };
}

export async function buySignatureTickets(userId, payload = {}) {
  const cleanId = String(userId || '').trim();
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'Thiếu userId hợp lệ.' };
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Không thể kết nối cơ sở dữ liệu.' };

  const method = String(payload.method || payload.currency || 'tt').trim().toLowerCase();
  if (method !== 'tt' && method !== 'lt') {
    return {
      success: false,
      status: 400,
      error: 'INVALID_PAYMENT_METHOD',
      message: 'Chỉ hỗ trợ quy đổi Vé Cầu Trấn bằng `tt` (2 TT = 15 Vé) hoặc `lt` (1 Vé = 116 LT • 15 Vé = 1.740 LT).',
    };
  }

  return withGlobalUserLock(cleanId, async () => {
    const { data: user, error: userErr } = await supabase
      .from('users')
      .select('user_id, linh_thach, red_gold_crystals, signature_tickets')
      .eq('user_id', cleanId)
      .maybeSingle();
    if (userErr) return { success: false, status: 500, error: 'USER_LOOKUP_FAILED', message: userErr.message };
    if (!user) return { success: false, status: 404, error: 'USER_NOT_FOUND', message: 'Chưa có hồ sơ người chơi.' };

    if (method === 'tt') {
      const bundles = parsePositiveSafeInt(payload.bundles ?? payload.quantity ?? 1);
      if (!bundles || bundles > 1000) {
        return { success: false, status: 400, error: 'INVALID_BUNDLE_COUNT', message: 'Số gói quy đổi TT phải là số nguyên dương (1..1000).' };
      }
      const ttCost = bundles * SIGNATURE_TT_PER_BUNDLE;
      const ticketsGain = bundles * SIGNATURE_TICKETS_PER_TT_BUNDLE;

      const ttRes = await adjustUserRedGoldCrystalsAtomic(cleanId, -ttCost, { client: supabase });
      if (!ttRes.ok) {
        return {
          success: false,
          status: 400,
          error: ttRes.error || 'INSUFFICIENT_CRYSTALS',
          message: `Cần **${ttCost.toLocaleString('vi-VN')} TT** ${em('red_gold_crystal')} để đổi **${ticketsGain.toLocaleString('vi-VN')} Vé Cầu Trấn** *(hiện có: **${Number(user.red_gold_crystals || 0).toLocaleString('vi-VN')} TT**)*.`,
        };
      }

      const tktRes = await adjustUserSignatureTicketsAtomic(cleanId, ticketsGain, { client: supabase });
      if (!tktRes.ok) {
        await adjustUserRedGoldCrystalsAtomic(cleanId, ttCost, { client: supabase }).catch(() => {});
        return { success: false, status: 500, error: tktRes.error || 'TICKET_CREDIT_FAILED', message: 'Lỗi cộng Vé Cầu Trấn, đã hoàn trả TT.' };
      }

      return {
        success: true,
        method: 'tt',
        bundles,
        spent_tt: ttCost,
        spent_lt: 0,
        tickets_gained: ticketsGain,
        red_gold_crystals: Number(ttRes.newBalance ?? (Number(user.red_gold_crystals || 0) - ttCost)),
        signature_tickets: Number(tktRes.newBalance ?? (Number(user.signature_tickets || 0) + ticketsGain)),
        message: `${tierEmoji('cuu_cuc')} Đổi thành công **+${ticketsGain.toLocaleString('vi-VN')} Vé Cầu Trấn** từ **-${ttCost.toLocaleString('vi-VN')} TT** ${em('red_gold_crystal')} *(tỉ lệ 2 TT = 15 Vé)*!`,
      };
    }

    // Direct unbounded LT conversion (1 Vé = 116 LT; 15 Vé bundle = 1,740 LT)
    let ticketsGain = 0;
    if (payload.tickets !== undefined && payload.tickets !== null) {
      ticketsGain = parsePositiveSafeInt(payload.tickets);
    } else {
      const bundles = parsePositiveSafeInt(payload.bundles ?? 1);
      ticketsGain = bundles ? bundles * SIGNATURE_TICKETS_PER_TT_BUNDLE : 0;
    }
    if (!ticketsGain || ticketsGain > 15000) {
      return { success: false, status: 400, error: 'INVALID_TICKET_COUNT', message: 'Số lượng Vé mua bằng LT phải là số nguyên dương (1..15.000).' };
    }
    const ltCost = ticketsGain * SIGNATURE_LT_PER_TICKET;

    const ltRes = await adjustUserLinhThachAtomic(cleanId, -ltCost, { client: supabase });
    if (!ltRes.ok) {
      return {
        success: false,
        status: 400,
        error: ltRes.error || 'INSUFFICIENT_LT',
        message: `Cần **${ltCost.toLocaleString('vi-VN')} LT** ${em('su_linhthach')} để mua **${ticketsGain.toLocaleString('vi-VN')} Vé Cầu Trấn** *(116 LT/Vé — hiện có: **${Number(user.linh_thach || 0).toLocaleString('vi-VN')} LT**)*.`,
      };
    }

    const tktRes = await adjustUserSignatureTicketsAtomic(cleanId, ticketsGain, { client: supabase });
    if (!tktRes.ok) {
      await adjustUserLinhThachAtomic(cleanId, ltCost, { client: supabase }).catch(() => {});
      return { success: false, status: 500, error: tktRes.error || 'TICKET_CREDIT_FAILED', message: 'Lỗi cộng Vé Cầu Trấn, đã hoàn trả LT.' };
    }

    return {
      success: true,
      method: 'lt',
      spent_tt: 0,
      spent_lt: ltCost,
      tickets_gained: ticketsGain,
      linh_thach: Number(ltRes.newBalance ?? (Number(user.linh_thach || 0) - ltCost)),
      signature_tickets: Number(tktRes.newBalance ?? (Number(user.signature_tickets || 0) + ticketsGain)),
      message: `${tierEmoji('cuu_cuc')} Mua thành công **+${ticketsGain.toLocaleString('vi-VN')} Vé Cầu Trấn** với giá **-${ltCost.toLocaleString('vi-VN')} LT** ${em('su_linhthach')} *(116 LT/Vé)*!`,
    };
  });
}

async function grantOrUpgradeItemRow(cleanId, itemMeta, rolledGrade, isSignatureDrop = false) {
  const { data: existing, error: lookupErr } = await supabase
    .from('user_pet_items')
    .select('id, quantity, enchant_grade, signature_stage')
    .eq('user_id', cleanId)
    .eq('item_id', itemMeta.item_id)
    .maybeSingle();
  if (lookupErr) throw new Error(`Item lookup failed: ${lookupErr.message}`);

  if (existing) {
    if (isSignatureDrop) {
      // Defensive guard: signature pool already excludes owned items, never create dupes
      return { existed: true, gradeUpgraded: false, prevGrade: existing.enchant_grade || 'D' };
    }
    const prevQty = Math.max(1, Number(existing.quantity || 1));
    const prevGrade = String(existing.enchant_grade || 'D').toUpperCase();
    const upgraded = (ENCHANT_GRADE_RANK[rolledGrade] ?? 0) > (ENCHANT_GRADE_RANK[prevGrade] ?? 0);
    const patch = { quantity: prevQty + 1 };
    if (upgraded) patch.enchant_grade = rolledGrade;
    const { error: updErr } = await supabase
      .from('user_pet_items')
      .update(patch)
      .eq('id', existing.id);
    if (updErr) throw new Error(`Item update failed: ${updErr.message}`);
    return { existed: true, gradeUpgraded: upgraded, prevGrade };
  }

  const row = {
    user_id: cleanId,
    item_id: itemMeta.item_id,
    item_type: itemMeta.item_type,
    quantity: 1,
    enchant_grade: rolledGrade,
    is_unique: Boolean(itemMeta.is_unique),
    ...(isSignatureDrop ? { signature_stage: 1 } : {}),
  };
  const { error: insErr } = await supabase.from('user_pet_items').insert(row);
  if (insErr) {
    const err = new Error(`Item insert failed: ${insErr.message}`);
    if (insErr.code) err.code = insErr.code;
    throw err;
  }
  return { existed: false, gradeUpgraded: false, prevGrade: null };
}

function isUniqueConflictError(err) {
  if (!err) return false;
  const code = String(err.code || '').trim();
  if (code === '23505') return true;
  return /duplicate key|unique constraint|23505/i.test(String(err.message || ''));
}

export async function rollSignatureGacha(userId, payload = {}) {
  const cleanId = String(userId || '').trim();
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'Thiếu userId hợp lệ.' };
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Không thể kết nối cơ sở dữ liệu.' };

  const rawCount = Number(payload.count ?? 1);
  const count = rawCount === 10 ? 10 : (rawCount === 1 ? 1 : 0);
  if (!count) {
    return { success: false, status: 400, error: 'INVALID_ROLL_COUNT', message: 'Đài Quay Trấn chỉ hỗ trợ quay `1` lượt (1 Vé / 116 LT) hoặc `10` lượt (9 Vé / 1.044 LT).' };
  }
  const payWithPref = String(payload.payWith || payload.payment || 'auto').trim().toLowerCase();
  if (!['auto', 'tickets', 'lt'].includes(payWithPref)) {
    return { success: false, status: 400, error: 'INVALID_PAYMENT_MODE', message: 'Phương thức thanh toán phải là `auto`, `tickets` hoặc `lt`.' };
  }
  const rng = typeof payload.rng === 'function' ? payload.rng : Math.random;

  return withGlobalUserLock(cleanId, async () => {
    const { user, pets, items } = await fetchUserSignatureState(cleanId);
    if (!user) return { success: false, status: 404, error: 'USER_NOT_FOUND', message: 'Chưa có hồ sơ người chơi.' };

    // 1. Owned-Pet Filter & 0%-Dupe Guard — CHECK BEFORE DEDUCTING ANY TICKET / LT / TT!
    const ownedPetTypes = new Set(pets.map((p) => p.pet_type));
    const ownedItemIds = new Set(items.map((it) => it.item_id));
    const poolInfo = computeSignatureGachaEligiblePool(ownedPetTypes, ownedItemIds);

    if (poolInfo.ownedEligiblePets.length === 0) {
      return {
        success: false,
        status: 400,
        error: 'NO_ELIGIBLE_SIGNATURE_PET',
        spent_tickets: 0,
        spent_lt: 0,
        spent_tt: 0,
        signature_tickets: Number(user.signature_tickets || 0),
        linh_thach: Number(user.linh_thach || 0),
        message: `${uiEm('ui_lock')} Bạn chưa sở hữu bất kỳ **Kemonomimi / Nữ Tinh Linh** nào có Trấn Bảo Cứu Cực! Hệ thống đã **chặn trước khi quay (0 mất Vé / LT / TT)**.`,
      };
    }

    if (poolInfo.missingRelics.length === 0) {
      return {
        success: false,
        status: 400,
        error: 'ALL_OWNED_PET_SIGNATURES_COMPLETE',
        spent_tickets: 0,
        spent_lt: 0,
        spent_tt: 0,
        signature_tickets: Number(user.signature_tickets || 0),
        linh_thach: Number(user.linh_thach || 0),
        message: `${uiEm('ui_lock')} Bạn đã sở hữu đủ **3/3 Trấn Bảo Cứu Cực** cho toàn bộ **${poolInfo.ownedEligiblePets.length}** Linh Thú đủ điều kiện! Hệ thống đã **chặn trước khi quay (0 mất Vé / LT / TT)**.`,
      };
    }

    // 2. Payment resolution & atomic deduction
    const ticketNeed = count === 10 ? SIGNATURE_TICKET_COST_10X : SIGNATURE_TICKET_COST_1X;
    const ltNeed = count === 10 ? SIGNATURE_LT_10X_COST : SIGNATURE_LT_PER_TICKET;
    const curTickets = Number(user.signature_tickets || 0);
    const curLt = Number(user.linh_thach || 0);

    let paidWith = payWithPref;
    if (paidWith === 'auto') {
      paidWith = curTickets >= ticketNeed ? 'tickets' : 'lt';
    }

    let spentTickets = 0;
    let spentLt = 0;
    let balanceTickets = curTickets;
    let balanceLt = curLt;

    if (paidWith === 'tickets') {
      const tktRes = await adjustUserSignatureTicketsAtomic(cleanId, -ticketNeed, { client: supabase });
      if (!tktRes.ok) {
        return {
          success: false,
          status: 400,
          error: tktRes.error || 'INSUFFICIENT_SIGNATURE_TICKETS',
          spent_tickets: 0,
          spent_lt: 0,
          signature_tickets: curTickets,
          linh_thach: curLt,
          message: `Cần **${ticketNeed} Vé Cầu Trấn** để quay ${count}× *(hiện có: **${curTickets} Vé** — đổi 2 TT = 15 Vé hoặc trả thẳng ${ltNeed.toLocaleString('vi-VN')} LT)*.`,
        };
      }
      spentTickets = ticketNeed;
      balanceTickets = Number(tktRes.newBalance ?? (curTickets - ticketNeed));
    } else {
      const ltRes = await adjustUserLinhThachAtomic(cleanId, -ltNeed, { client: supabase });
      if (!ltRes.ok) {
        return {
          success: false,
          status: 400,
          error: ltRes.error || 'INSUFFICIENT_LT',
          spent_tickets: 0,
          spent_lt: 0,
          signature_tickets: curTickets,
          linh_thach: curLt,
          message: `Cần **${ltNeed.toLocaleString('vi-VN')} LT** ${em('su_linhthach')} để quay ${count}× trực tiếp *(hiện có: **${curLt.toLocaleString('vi-VN')} LT**)*.`,
        };
      }
      spentLt = ltNeed;
      balanceLt = Number(ltRes.newBalance ?? (curLt - ltNeed));
    }

    // 3. Prepare non-signature pools (strictly excluding is_signature, is_exclusive_fuyumi, is_retired_fuyumi_legacy, drop_rate === 0)
    const rollableStandard = EQUIPMENT_CATALOG.filter((it) =>
      !it.is_signature
      && !it.is_exclusive_fuyumi
      && !it.is_retired_fuyumi_legacy
      && !it.is_hon_nguyen_only
      && Number(it.drop_rate ?? 0) > 0);
    const poolByRarity = {
      common: rollableStandard.filter((it) => it.rarity_key === 'common'),
      rare: rollableStandard.filter((it) => it.rarity_key === 'rare'),
      epic: rollableStandard.filter((it) => it.rarity_key === 'epic'),
      mythic: rollableStandard.filter((it) => it.rarity_key === 'mythic' && !it.is_unique),
      unique_mythic: rollableStandard.filter((it) => it.rarity_key === 'mythic' && it.is_unique),
    };

    const takenUniques = new Set();
    let uniqueCacheLoaded = false;
    const ensureTakenUniques = async () => {
      if (uniqueCacheLoaded) return;
      const { data: ownedUniques } = await supabase
        .from('user_pet_items')
        .select('item_id')
        .eq('is_unique', true)
        .in('item_id', [...MYTHIC_UNIQUE_ITEM_IDS]);
      for (const r of ownedUniques || []) takenUniques.add(r.item_id);
      uniqueCacheLoaded = true;
    };

    // 4. Execute rolls with live 0%-dupe tracking & mid-10x early stop + pro-rata refund!
    const remainingEligible = poolInfo.missingRelics.slice();
    let currentPity = Number(user.signature_pity || 0);
    const results = [];
    let rollsExecuted = 0;
    let stoppedEarly = false;
    let cuuCucDrops = 0;

    try {
      for (let i = 1; i <= count; i += 1) {
        rollsExecuted = i;
        const nextPity = currentPity + 1;
        const rolled = rollSingleSignatureTier(rng, nextPity);
        const rolledGrade = rollDefaultEnchantGrade(rng);

        if (rolled.tier === 'cuu_cuc' && remainingEligible.length > 0) {
          const pickIdx = Math.floor(rng() * remainingEligible.length);
          const pickedSig = remainingEligible.splice(pickIdx, 1)[0];
          await grantOrUpgradeItemRow(cleanId, pickedSig, rolledGrade, true);
          currentPity = 0;
          cuuCucDrops += 1;
          results.push({
            roll_index: i,
            kind: 'signature_relic',
            item_id: pickedSig.item_id,
            name: pickedSig.item_name,
            slot: pickedSig.item_type,
            owner_pet_id: pickedSig.signature_pet_type,
            owner_pet_name: pickedSig.owner_pet_name,
            rarity: 'Cứu Cực',
            rarity_key: 'cuu_cuc',
            signature_stage: 1,
            enchant_grade: rolledGrade,
            pity_triggered: rolled.pityTriggered,
            emoji: itemEmoji(pickedSig.item_id, tierEmoji('cuu_cuc'), false, 1),
            grade_emoji: gradeEmoji(rolledGrade),
          });

          // Mid-10x completion stop: stop immediately when final remaining signature relic drops!
          if (count === 10 && remainingEligible.length === 0 && i < 10) {
            stoppedEarly = true;
            break;
          }
          continue;
        }

        let tierPool = poolByRarity[rolled.tier] || poolByRarity.common;
        if (rolled.tier === 'unique_mythic') {
          await ensureTakenUniques();
          const availUniq = poolByRarity.unique_mythic.filter((it) => !takenUniques.has(it.item_id));
          tierPool = availUniq.length > 0 ? availUniq : poolByRarity.mythic;
        }
        if (!tierPool || tierPool.length === 0) tierPool = poolByRarity.common;
        let picked = tierPool[Math.floor(rng() * tierPool.length)];
        if (picked.is_unique) takenUniques.add(picked.item_id);
        try {
          await grantOrUpgradeItemRow(cleanId, picked, rolledGrade, false);
        } catch (insErr) {
          // Concurrent unique conflict (Postgres 23505): fall back cleanly to standard mythic pool (matching economyService.js)
          if (picked.is_unique && isUniqueConflictError(insErr) && poolByRarity.mythic.length > 0) {
            takenUniques.add(picked.item_id);
            picked = poolByRarity.mythic[Math.floor(rng() * poolByRarity.mythic.length)];
            await grantOrUpgradeItemRow(cleanId, picked, rolledGrade, false);
          } else {
            throw insErr;
          }
        }
        currentPity = nextPity;
        results.push({
          roll_index: i,
          kind: 'equipment',
          item_id: picked.item_id,
          name: picked.item_name,
          slot: picked.item_type,
          rarity: picked.rarity,
          rarity_key: picked.rarity_key,
          is_unique: Boolean(picked.is_unique),
          enchant_grade: rolledGrade,
          pity_triggered: false,
          emoji: itemEmoji(picked.item_id, tierEmoji(picked.rarity_key)),
          grade_emoji: gradeEmoji(rolledGrade),
        });
      }
    } catch (err) {
      let partialRefundTickets = 0;
      let partialRefundLt = 0;
      if (results.length === 0) {
        if (spentTickets > 0) await adjustUserSignatureTicketsAtomic(cleanId, spentTickets, { client: supabase }).catch(() => {});
        if (spentLt > 0) await adjustUserLinhThachAtomic(cleanId, spentLt, { client: supabase }).catch(() => {});
        partialRefundTickets = spentTickets;
        partialRefundLt = spentLt;
      } else {
        // Persist pity for already-committed rolls & refund remaining unexecuted rolls in mid-10x failure!
        try {
          await supabase
            .from('users')
            .update({ signature_pity: currentPity, updated_at: new Date().toISOString() })
            .eq('user_id', cleanId);
        } catch {
          // best-effort pity persistence on mid-batch failure
        }
        if (count === 10 && results.length < 10) {
          const ref = computeMid10xUnusedRefund(results.length, {
            paidWith,
            totalPaidTickets: spentTickets,
            totalPaidLt: spentLt,
          });
          if (ref.refundTickets > 0) {
            const refRes = await adjustUserSignatureTicketsAtomic(cleanId, ref.refundTickets, { client: supabase }).catch(() => ({ ok: false }));
            if (refRes.ok) partialRefundTickets = ref.refundTickets;
          }
          if (ref.refundLt > 0) {
            const refRes = await adjustUserLinhThachAtomic(cleanId, ref.refundLt, { client: supabase }).catch(() => ({ ok: false }));
            if (refRes.ok) partialRefundLt = ref.refundLt;
          }
        }
        try {
          await invalidateInventoryCache(cleanId);
        } catch {
          // ignore
        }
      }
      return {
        success: false,
        status: 500,
        error: 'SIGNATURE_ROLL_FAILED',
        partial_rolls_committed: results.length,
        signature_pity: currentPity,
        refunded_tickets: partialRefundTickets,
        refunded_lt: partialRefundLt,
        message: `Lỗi khi quay Đài Quay Trấn: ${err.message}`,
      };
    }

    // 5. Mid-10x pro-rata unused refund if completed early
    let refundedTickets = 0;
    let refundedLt = 0;
    if (stoppedEarly) {
      const ref = computeMid10xUnusedRefund(rollsExecuted, {
        paidWith,
        totalPaidTickets: spentTickets,
        totalPaidLt: spentLt,
      });
      if (ref.refundTickets > 0) {
        const refRes = await adjustUserSignatureTicketsAtomic(cleanId, ref.refundTickets, { client: supabase });
        if (refRes.ok) {
          refundedTickets = ref.refundTickets;
          balanceTickets = Number(refRes.newBalance ?? (balanceTickets + ref.refundTickets));
        }
      }
      if (ref.refundLt > 0) {
        const refRes = await adjustUserLinhThachAtomic(cleanId, ref.refundLt, { client: supabase });
        if (refRes.ok) {
          refundedLt = ref.refundLt;
          balanceLt = Number(refRes.newBalance ?? (balanceLt + ref.refundLt));
        }
      }
    }

    const { error: pityUpdateErr } = await supabase
      .from('users')
      .update({ signature_pity: currentPity, updated_at: new Date().toISOString() })
      .eq('user_id', cleanId);
    if (pityUpdateErr) {
      console.error('[SignatureRelicService] Failed to update signature_pity:', pityUpdateErr.message);
      return {
        success: false,
        status: 500,
        error: 'SIGNATURE_PITY_UPDATE_FAILED',
        partial_rolls_committed: results.length,
        signature_pity: currentPity,
        results,
        message: `Lỗi lưu chỉ số Bảo Hiểm Đài Quay Trấn: ${pityUpdateErr.message}`,
      };
    }

    try {
      await invalidateInventoryCache(cleanId);
    } catch {
      // best-effort cache invalidation
    }

    const netSpentTickets = spentTickets - refundedTickets;
    const netSpentLt = spentLt - refundedLt;
    const summaryLines = [
      `${tierEmoji('cuu_cuc')} **KẾT QUẢ ĐÀI QUAY TRẤN (${rollsExecuted}/${count} LƯỢT)**`,
      ...results.map((r) => `• ${r.emoji} ${r.grade_emoji} **${r.name}** *(${r.rarity}${r.pity_triggered ? ' • BẢO HIỂM 9.580' : ''})*`),
      ...(stoppedEarly
        ? [`• ${uiEm('ui_sparkle')} **Hoàn tất 100% Trấn Bảo ở lượt ${rollsExecuted}/10** — đã dừng ngay và hoàn trả **${refundedTickets > 0 ? `+${refundedTickets} Vé` : `+${refundedLt.toLocaleString('vi-VN')} LT`}**!`]
        : []),
      `• **Pity hiện tại:** \`${currentPity.toLocaleString('vi-VN')} / ${SIGNATURE_HARD_PITY.toLocaleString('vi-VN')}\` • **Còn lại trong bể:** **${remainingEligible.length}** Trấn Bảo`,
    ];

    return {
      success: true,
      paid_with: paidWith,
      requested_count: count,
      rolls_executed: rollsExecuted,
      stopped_early: stoppedEarly,
      cuu_cuc_drops: cuuCucDrops,
      spent_tickets: netSpentTickets,
      spent_lt: netSpentLt,
      refunded_tickets: refundedTickets,
      refunded_lt: refundedLt,
      signature_tickets: balanceTickets,
      linh_thach: balanceLt,
      signature_pity: currentPity,
      remaining_eligible_count: remainingEligible.length,
      results,
      message: summaryLines.join('\n'),
    };
  });
}

export async function awakenSignatureRelic(userId, payload = {}) {
  const cleanId = String(userId || '').trim();
  const itemId = String(payload.itemId || payload.item_id || '').trim().toLowerCase();
  if (!cleanId || !itemId) {
    return { success: false, status: 400, error: 'INVALID_INPUT', message: 'Thiếu userId hoặc mã item_id Trấn Bảo.' };
  }
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Không thể kết nối cơ sở dữ liệu.' };

  const relicMeta = V26_SIGNATURE_BY_ID[itemId];
  if (!relicMeta) {
    return { success: false, status: 404, error: 'NOT_A_SIGNATURE_RELIC', message: `\`${itemId}\` không phải Trấn Bảo Cứu Cực.` };
  }

  return withGlobalUserLock(cleanId, async () => {
    const { user, pets, items } = await fetchUserSignatureState(cleanId);
    if (!user) return { success: false, status: 404, error: 'USER_NOT_FOUND', message: 'Chưa có hồ sơ người chơi.' };

    const ownedItem = items.find((it) => String(it.item_id || '').toLowerCase() === itemId);
    if (!ownedItem) {
      return { success: false, status: 404, error: 'SIGNATURE_RELIC_NOT_OWNED', message: `Bạn chưa sở hữu **${relicMeta.item_name}**.` };
    }

    const currentStage = normalizeSignatureStage(ownedItem.signature_stage ?? 1);
    if (currentStage >= 3) {
      return {
        success: false,
        status: 400,
        error: 'ALREADY_MAX_STAGE',
        signature_stage: 3,
        message: `**${relicMeta.item_name}** đã đạt **Dạng 3 — Đỉnh Cao Hồn Nguyên** (tối đa)!`,
      };
    }

    const nextStage = currentStage + 1;
    const ownerPet = pets.find((p) => p.pet_type === relicMeta.signature_pet_type);
    if (!ownerPet) {
      return {
        success: false,
        status: 400,
        error: 'OWNER_PET_NOT_OWNED',
        message: `Cần sở hữu Linh Thú chủ nhân **${relicMeta.owner_pet_name}** (\`${relicMeta.signature_pet_type}\`) để thức tỉnh **${relicMeta.item_name}**.`,
      };
    }

    const isFuyumiFox = ownerPet.pet_type === 'cuu_vi_hong_ho';
    const isChanThanPlus = Boolean(ownerPet.is_evolved || ownerPet.is_hon_nguyen || isFuyumiFox);
    const isHonNguyen = Boolean(ownerPet.is_hon_nguyen || isFuyumiFox);

    if (nextStage === 2 && !isChanThanPlus) {
      return {
        success: false,
        status: 400,
        error: 'OWNER_PET_REQUIRES_CHAN_THAN',
        message: `Thức tỉnh **Dạng 2 (Thức Tỉnh Chân Thần)** yêu cầu **${relicMeta.owner_pet_name}** đạt cảnh giới **Chân Thần trở lên**!`,
      };
    }
    if (nextStage === 3 && !isHonNguyen) {
      return {
        success: false,
        status: 400,
        error: 'OWNER_PET_REQUIRES_HON_NGUYEN',
        message: `Thức tỉnh **Dạng 3 (Đỉnh Cao Hồn Nguyên)** yêu cầu **${relicMeta.owner_pet_name}** đạt cảnh giới **Hồn Nguyên**!`,
      };
    }

    const ttFee = SIGNATURE_AWAKEN_FEES[nextStage];
    const ttRes = await adjustUserRedGoldCrystalsAtomic(cleanId, -ttFee, { client: supabase });
    if (!ttRes.ok) {
      return {
        success: false,
        status: 400,
        error: ttRes.error || 'INSUFFICIENT_CRYSTALS',
        required_tt: ttFee,
        red_gold_crystals: Number(user.red_gold_crystals || 0),
        message: `Cần **${ttFee} TT** ${em('red_gold_crystal')} để thức tỉnh **${relicMeta.item_name}** lên **Dạng ${nextStage}** *(hiện có: **${Number(user.red_gold_crystals || 0)} TT**)*.`,
      };
    }

    const { error: updErr } = await supabase
      .from('user_pet_items')
      .update({ signature_stage: nextStage })
      .eq('id', ownedItem.id);
    if (updErr) {
      await adjustUserRedGoldCrystalsAtomic(cleanId, ttFee, { client: supabase }).catch(() => {});
      return { success: false, status: 500, error: 'AWAKEN_UPDATE_FAILED', message: 'Lỗi cập nhật trạng thái thức tỉnh Trấn Bảo, đã hoàn trả TT.' };
    }

    try {
      await invalidateInventoryCache(cleanId);
    } catch {
      // best-effort cache invalidation
    }

    const nextStats = getSignatureRelicStageStats(relicMeta, nextStage, false);
    const unlockedUlt = getSignatureRelicUltimateForStage(itemId, nextStage, false);
    const unlockedGenesis = nextStage >= 3 ? getSignatureRelicGenesisForStage(itemId, nextStage, false) : null;
    const stageCfg = SIGNATURE_STAGE_CONFIG[nextStage];

    const lines = [
      `${tierEmoji('cuu_cuc')} **THỨC TỈNH TRẤN BẢO THÀNH CÔNG!**`,
      `• **Trấn Bảo:** **${relicMeta.item_name}** (\`Dạng ${currentStage} → Dạng ${nextStage}\` • **${stageCfg.label}**)`,
      `• **Tiêu hao:** **-${ttFee} TT** ${em('red_gold_crystal')} *(còn **${Number(ttRes.newBalance ?? 0).toLocaleString('vi-VN')} TT**)*`,
      `• **Chỉ số mới:** ATK +${nextStats.bonus_atk} • DEF +${nextStats.bonus_def} • SPD +${nextStats.bonus_spd}${nextStats.bonus_hp ? ` • HP +${nextStats.bonus_hp.toLocaleString('vi-VN')}` : ''}`,
      ...(unlockedUlt ? [`• **Tuyệt Kỹ Trấn Bảo:** **${unlockedUlt.name}** — *${unlockedUlt.description}*`] : []),
      ...(unlockedGenesis ? [`• **Thần Kỹ Sáng Thế (Dạng 3):** **${unlockedGenesis.name}** — *${unlockedGenesis.desc}*`] : []),
    ];

    return {
      success: true,
      item_id: itemId,
      item_name: relicMeta.item_name,
      owner_pet_id: relicMeta.signature_pet_type,
      from_stage: currentStage,
      to_stage: nextStage,
      stage_label: stageCfg.label,
      asset_path: getSignatureRelicAssetPath(itemId, nextStage),
      spent_tt: ttFee,
      red_gold_crystals: Number(ttRes.newBalance ?? (Number(user.red_gold_crystals || 0) - ttFee)),
      stats: nextStats,
      ultimate: unlockedUlt,
      genesis: unlockedGenesis,
      message: lines.join('\n'),
    };
  });
}

export function getSignatureRelicCatalogSummary(filters = {}) {
  const ownerPetId = String(filters.ownerPetId || filters.pet_type || '').trim().toLowerCase();
  const slot = String(filters.slot || '').trim().toLowerCase();
  let items = V26_SIGNATURE_RELICS;
  if (ownerPetId) items = items.filter((r) => r.signature_pet_type === ownerPetId);
  if (['weapon', 'gem', 'soul'].includes(slot)) items = items.filter((r) => r.item_type === slot);

  return {
    success: true,
    total: items.length,
    public_total: V26_PUBLIC_SIGNATURE_RELICS.length,
    fuyumi_exclusive_total: V26_SIGNATURE_RELICS.length - V26_PUBLIC_SIGNATURE_RELICS.length,
    stages: SIGNATURE_STAGE_CONFIG,
    rates: SIGNATURE_RATES,
    hard_pity: SIGNATURE_HARD_PITY,
    items: items.map((r) => ({
      item_id: r.item_id,
      item_name: r.item_name,
      slot: r.item_type,
      owner_pet_id: r.signature_pet_type,
      owner_pet_name: r.owner_pet_name,
      element: r.element,
      rarity: r.rarity,
      rarity_key: r.rarity_key,
      is_exclusive_fuyumi: Boolean(r.is_exclusive_fuyumi),
      drop_rate: r.drop_rate,
      stage_assets: r.stage_assets,
      hax_skill: r.hax_skill,
      hax_description: r.hax_description,
      stage_stats: {
        1: getSignatureRelicStageStats(r, 1, false),
        2: getSignatureRelicStageStats(r, 2, false),
        3: getSignatureRelicStageStats(r, 3, false),
      },
      ultimate_s2: getSignatureRelicUltimateForStage(r.item_id, 2, false),
      ultimate_s3: getSignatureRelicUltimateForStage(r.item_id, 3, false),
      genesis_s3: getSignatureRelicGenesisForStage(r.item_id, 3, false),
    })),
  };
}
