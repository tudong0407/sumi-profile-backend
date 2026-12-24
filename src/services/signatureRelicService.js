/**
 * src/services/signatureRelicService.js
 * Đài Quay Trấn Bể Mở (Open-Pool Signature Gacha), Tâm Nguyện Định Hướng (PA A),
 * Trọng Số 4:1:0 & Tự Động Tinh Luyện R1-R5, ACID RPC & Thức Tỉnh Trấn Bảo 3 Dạng (SuMi Ver 2.7):
 * - Quy đổi 2 chiều thanh toán linh hoạt (PA B2 Ver 3.1, không bị trần 200 TT Chủ Nhật cản trở):
 *   + Từ TT đã tích (`users.red_gold_crystals`): 3 TT = 15 Vé Cầu Trấn (1 chiều TT -> Vé, không giới hạn ngày).
 *   + Từ LT trực tiếp (`users.linh_thach`) theo PA B2 (tối đa 15 Vé/ngày bằng LT):
 *     1 Vé = 225 LT • 10x (9 Vé) = 2.000 LT • Gói 15 Vé = 3.375 LT.
 * - Tỉ lệ & Bảo hiểm:
 *   + Pool Thần Thoại 1.00% (0.015% Độc Nhất + 0.985% Thần Thoại thường).
 *   + Cứu Cực Trấn Bảo: 0.0065% / lượt (TUYỆT ĐỐI miễn nhiễm mọi buff Luck!).
 *   + Bảo hiểm cận trần (Soft Guarantee): 8.500 - 9.580 lượt -> 100% đúng Pet Tâm Nguyện & GIỮ NGUYÊN Ấn Định Mệnh (PA A).
 *   + Bảo hiểm cứng (Hard Pity): 9.580 lượt (chắc chắn nổ Cứu Cực ở lượt 9.580 và reset pity = 0).
 *   + Nổ sớm (< 8.500 lượt): 40% đúng Pet Tâm Nguyện / 60% lệch bể công khai còn lại (nhận 1/1 Ấn Định Mệnh).
 * - Bể Mở 219 món công khai (73 Pet) & Trọng số 4 : 1 : 0:
 *   + Ai cũng có thể quay (không khóa sở hữu Pet). Chỉ cần chọn 1 trong 73 Pet Tâm Nguyện công khai (loại trừ cuu_vi_hong_ho).
 *   + Trọng số chọn món: Chưa sở hữu = 4 • Đã có R1-R4 = 1 (tự động Tinh Luyện +1, giữ bậc Khắc Ấn cao nhất, quantity=1) • R5 MAX = 0.
 *   + Chặn quay nếu Pet Tâm Nguyện đã đạt 3/3 R5 hoặc toàn bộ 219/219 món công khai đạt R5 (0 mất Vé/LT/TT).
 * - Thức Tỉnh 3 Dạng:
 *   + Dạng 1 (0 TT / 0 LT): Nguyên Bản Cứu Cực.
 *   + Dạng 2 (80 TT + 80.000 LT, cần Pet chủ nhân Chân Thần+): Thức Tỉnh Chân Thần (mở Tuyệt Kỹ Trấn Bảo v1).
 *   + Dạng 3 (160 TT + 180.000 LT, cần Pet chủ nhân Hồn Nguyên): Đỉnh Cao Hồn Nguyên (MAX chỉ số +35%+, Tuyệt Kỹ v2, Thần Kỹ Sáng Thế 3 trục).
 * - Tuyệt đối 0 Unicode pictograph emojis.
 */

import { supabase as _supabase } from '../config/supabase.js';
import {
  EQUIPMENT_CATALOG,
  DOMAIN_CATALOG,
  DIVINE_SENSE_CATALOG,
  DIVINE_REALM_CATALOG,
  PET_BY_TYPE,
  MYTHIC_UNIQUE_ITEM_IDS,
  MYTHIC_UNIQUE_DOMAIN_IDS,
  MYTHIC_UNIQUE_SENSE_IDS,
  MYTHIC_UNIQUE_REALM_IDS,
  ALL_UNIFIED_SIGNATURE_ITEMS,
  PUBLIC_UNIFIED_SIGNATURE_ITEMS,
  UNIFIED_SIGNATURE_BY_ID,
  PUBLIC_UNIFIED_SIGNATURE_OWNER_PET_IDS,
  SIGNATURE_STAGE_CONFIG,
  SIGNATURE_MAX_REFINE,
  SIGNATURE_REFINEMENT_CONFIG,
  SIGNATURE_OFF_OWNER_LABEL,
  normalizeSignatureStage,
  normalizeSignatureRefine,
  getSignatureRelicAssetPath,
  getSignatureRelicStageStats,
  getSignatureRelicUltimateForStage,
  getSignatureRelicGenesisForStage,
} from '../data/catalog.js';
import {
  em,
  uiEm,
  tierEmoji,
  itemEmoji,
  gradeEmoji,
  domainEmoji,
  senseEmoji,
  realmEmojiById,
} from '../config/emojiHelper.js';
import { withGlobalUserLock, parsePositiveSafeInt } from '../utils/userMutex.js';
import {
  adjustUserLinhThachAtomic,
  adjustUserRedGoldCrystalsAtomic,
  adjustUserSignatureTicketsAtomic,
} from '../utils/atomicLedger.js';
import { invalidateInventoryCache } from './inventoryService.js';
import { invalidateUniqueOwnersMapCache } from './wikiService.js';
import { getUserBusyExplorationAssets } from './explorerService.js';
import { getVnDateKey } from './activePveDecayService.js';
import { getRuntimeConfig } from './runtimeConfigService.js';

let supabase = _supabase;

export function __setSupabaseMockForSignatureRelics(mockClient) {
  supabase = mockClient === undefined ? _supabase : mockClient;
}

export const SIGNATURE_TT_PER_BUNDLE = 3;
export const SIGNATURE_TICKETS_PER_TT_BUNDLE = 15;
export const SIGNATURE_TICKET_COST_1X = 1;
export const SIGNATURE_TICKET_COST_10X = 9;
export const SIGNATURE_LT_PER_TICKET = 225; // Ver 3.1 PA B2: 225 LT / Vé
export const SIGNATURE_LT_10X_COST = 2000; // Ver 3.1 PA B2: 2.000 LT / 10× (9 Vé)
export const SIGNATURE_LT_15_BUNDLE_COST = 3375; // Ver 3.1 PA B2: 15 * 225 = 3.375 LT
export const SIGNATURE_LT_TICKET_DAILY_CAP = 15; // Ver 3.1 PA B2: Hard daily cap 15 Vé/ngày when buying with LT (TT uncapped)

export function getEffectiveSignaturePricing() {
  let gachaCfg = null;
  try {
    gachaCfg = getRuntimeConfig('gacha');
  } catch {
    gachaCfg = null;
  }
  const toPosInt = (val, fallback) => {
    const n = Number(val);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
  };
  const ltPerTicket = toPosInt(gachaCfg?.ltPerTicket, SIGNATURE_LT_PER_TICKET);
  const lt10xCost = toPosInt(gachaCfg?.lt10xCost, SIGNATURE_LT_10X_COST);
  const lt15BundleCost = toPosInt(gachaCfg?.lt15BundleCost, SIGNATURE_LT_15_BUNDLE_COST);
  const dailyLtTicketCap = toPosInt(gachaCfg?.dailyLtTicketCap, SIGNATURE_LT_TICKET_DAILY_CAP);
  const rawSurcharge = Number(gachaCfg?.autoRollSurchargeRate);
  const autoRollSurchargeRate = Number.isFinite(rawSurcharge) && rawSurcharge >= 0 ? rawSurcharge : 0.10;
  return {
    ltPerTicket,
    lt10xCost,
    lt15BundleCost,
    dailyLtTicketCap,
    autoRollSurchargeRate,
    ttPerBundle: SIGNATURE_TT_PER_BUNDLE,
    ticketsPerTtBundle: SIGNATURE_TICKETS_PER_TT_BUNDLE,
    tickets1x: SIGNATURE_TICKET_COST_1X,
    tickets10x: SIGNATURE_TICKET_COST_10X,
  };
}

export const SIGNATURE_HARD_PITY = 9580;
export const SIGNATURE_SOFT_GUARANTEE_PITY = 8500;
export const SIGNATURE_EARLY_WISHLIST_CHANCE = 0.40;
export const SIGNATURE_DROP_WEIGHTS = Object.freeze({ unowned: 4, ownedSubMax: 1, maxed: 0 });

export const SIGNATURE_RATES = Object.freeze({
  cuuCuc: 0.000065, // 0.0065% — strictly immune to Luck buffs
  uniqueMythic: 0.00015, // 0.015%
  standardMythic: 0.00985, // 0.985% (total Mythic pool = 1.00%)
  mythicTotal: 0.01,
  epic: 0.14,
  rare: 0.25,
  common: 0.599935,
});

// Unified Total Roll Pool ("Bể Tổng Roll"): non-Cứu-Cực rolls split 50% Pháp Bảo / 50% Lãnh Địa (34% Linh Vực • 33% Thần Thức • 33% Thần Cảnh)
export const SIGNATURE_STANDARD_DOMAIN_SHARE = 0.50;
export const SIGNATURE_DOMAIN_KIND_SPLIT = Object.freeze({
  domain: 0.34,
  sense: 0.33,
  realm: 0.33,
});
export const SIGNATURE_DOMAIN_KIND_LABELS = Object.freeze({
  domain: 'Linh Vực',
  sense: 'Thần Thức',
  realm: 'Thần Cảnh',
});

export function pickSignatureDomainKind(rng = Math.random) {
  const r = clampRngUnit(rng());
  if (r < SIGNATURE_DOMAIN_KIND_SPLIT.domain) return 'domain';
  if (r < SIGNATURE_DOMAIN_KIND_SPLIT.domain + SIGNATURE_DOMAIN_KIND_SPLIT.sense) return 'sense';
  return 'realm';
}

function isRollableStandardEquipment(it) {
  return Boolean(
    it
    && !it.is_signature
    && !it.is_exclusive_fuyumi
    && !it.is_retired_fuyumi_legacy
    && !it.is_hon_nguyen_only
    && Number(it.drop_rate ?? 0) > 0,
  );
}

function isRollableStandardDomainEntity(x) {
  return Boolean(
    x
    && !x.is_signature
    && !x.is_signature_domain
    && !x.is_exclusive_fuyumi
    && !x.is_retired_fuyumi_legacy
    && !x.is_hon_nguyen_only
    && Number(x.drop_rate ?? 0) > 0,
  );
}

function bucketByRarity(list) {
  return {
    common: list.filter((it) => it.rarity_key === 'common'),
    rare: list.filter((it) => it.rarity_key === 'rare'),
    epic: list.filter((it) => it.rarity_key === 'epic'),
    mythic: list.filter((it) => it.rarity_key === 'mythic' && !it.is_unique),
    unique_mythic: list.filter((it) => it.rarity_key === 'mythic' && Boolean(it.is_unique)),
  };
}

/**
 * Builds the non-Cứu-Cực standard roll pools for `/quaytran` (Bể Tổng Roll):
 *  - All public rollable Equipment (Weapon / Gem / Soul)
 *  - All public rollable Domains (Linh Vực / Thần Thức / Thần Cảnh), including Ver 3.0 Lãnh Địa
 */
export function buildSignatureStandardPools() {
  const rollableEquipment = EQUIPMENT_CATALOG.filter(isRollableStandardEquipment);
  const rollableDomains = DOMAIN_CATALOG.filter(isRollableStandardDomainEntity);
  const rollableSenses = DIVINE_SENSE_CATALOG.filter(isRollableStandardDomainEntity);
  const rollableRealms = DIVINE_REALM_CATALOG.filter(isRollableStandardDomainEntity);

  const equipmentByRarity = bucketByRarity(rollableEquipment);
  const domainsByKindAndRarity = {
    domain: bucketByRarity(rollableDomains),
    sense: bucketByRarity(rollableSenses),
    realm: bucketByRarity(rollableRealms),
  };

  const allDomainsTotal = rollableDomains.length + rollableSenses.length + rollableRealms.length;
  const standardTotal = rollableEquipment.length + allDomainsTotal;
  const cuuCucPublic = PUBLIC_UNIFIED_SIGNATURE_ITEMS.length;

  return {
    equipmentByRarity,
    domainsByKindAndRarity,
    counts: {
      cuu_cuc_public: cuuCucPublic,
      equipment_total: rollableEquipment.length,
      domain_total: rollableDomains.length,
      sense_total: rollableSenses.length,
      realm_total: rollableRealms.length,
      all_domains_total: allDomainsTotal,
      standard_total: standardTotal,
      public_total_all: cuuCucPublic + standardTotal,
    },
  };
}

export const SIGNATURE_AWAKEN_FEES = Object.freeze({
  2: 80,
  3: 160,
});
export const SIGNATURE_AWAKEN_LT_FEES = Object.freeze({
  2: 80000,
  3: 180000,
});

const ENCHANT_GRADE_RANK = Object.freeze({ D: 0, C: 1, B: 2, A: 3, S: 4 });

function clampRngUnit(raw) {
  const n = Number(raw);
  return Number.isFinite(n) ? Math.min(Math.max(n, 0), 1 - Number.EPSILON) : 0;
}

function rollDefaultEnchantGrade(rng = Math.random) {
  const r = clampRngUnit(rng()) * 100;
  if (r < 2) return 'S';
  if (r < 10) return 'A';
  if (r < 28) return 'B';
  if (r < 58) return 'C';
  return 'D';
}

function isMissingColumnError(error) {
  if (!error) return false;
  const code = String(error.code || '').trim().toUpperCase();
  if (code === '42703') return true;
  return /column .* does not exist/i.test(String(error.message || ''));
}

function isMissingRpcError(error) {
  if (!error) return false;
  const code = String(error.code || '').trim().toUpperCase();
  if (code === 'PGRST202' || code === '42883') return true;
  const msg = `${error.message || ''} ${error.details || ''} ${error.hint || ''}`;
  return /could not find the function|unknown mock rpc/i.test(msg);
}

/**
 * Shared public Wishlist Pet validator ([RT2-08]).
 * Strictly rejects empty, Fuyumi-exclusive `cuu_vi_hong_ho`, and any non-public pet ID.
 */
export function assertValidPublicWishlistPet(rawPetType) {
  const petType = String(rawPetType || '').trim().toLowerCase();
  if (!petType) {
    return {
      ok: false,
      status: 400,
      error: 'MISSING_WISHLIST_PET',
      message: `Hãy chọn **Pet Tâm Nguyện** (1 trong ${PUBLIC_UNIFIED_SIGNATURE_OWNER_PET_IDS.size} Linh Thú Thú Nhân / Tinh Linh / Thiên Thần / Vampire công khai) trước khi quay Đài Quay Trấn.`,
    };
  }
  if (petType === 'cuu_vi_hong_ho') {
    return {
      ok: false,
      status: 400,
      error: 'EXCLUSIVE_PET_NOT_ROLLABLE',
      message: '**Cửu Vĩ Hồng Hồ** là Linh Thú độc quyền — không thể chọn làm Pet Tâm Nguyện trong Đài Quay Trấn công khai.',
    };
  }
  if (!PUBLIC_UNIFIED_SIGNATURE_OWNER_PET_IDS.has(petType)) {
    return {
      ok: false,
      status: 400,
      error: 'INVALID_WISHLIST_PET',
      message: `Pet Tâm Nguyện không hợp lệ: \`${petType}\`. Chỉ hỗ trợ ${PUBLIC_UNIFIED_SIGNATURE_OWNER_PET_IDS.size} Linh Thú Hồn Nguyên công khai.`,
    };
  }
  return {
    ok: true,
    petType,
    petMeta: PET_BY_TYPE[petType] || null,
  };
}

function toRefineMap(refineByItemId) {
  const map = new Map();
  if (!refineByItemId) return map;
  if (refineByItemId instanceof Map) {
    for (const [k, v] of refineByItemId.entries()) {
      const n = Math.floor(Number(v) || 0);
      map.set(k, n <= 0 ? 0 : normalizeSignatureRefine(n));
    }
    return map;
  }
  if (Array.isArray(refineByItemId)) {
    for (const row of refineByItemId) {
      const id = row?.item_id || row?.entity_id || '';
      if (id && UNIFIED_SIGNATURE_BY_ID[id]) {
        map.set(id, normalizeSignatureRefine(row.signature_refine ?? 1));
      }
    }
    return map;
  }
  if (typeof refineByItemId === 'object') {
    for (const [k, v] of Object.entries(refineByItemId)) {
      const n = Math.floor(Number(v) || 0);
      map.set(k, n <= 0 ? 0 : normalizeSignatureRefine(n));
    }
  }
  return map;
}

/**
 * Weighted relic selector implementing 4 : 1 : 0 (Unowned : Owned R1-R4 : Maxed R5).
 * Immune to rng = 1.0, negative, NaN, and IEEE-754 cumulative rounding edge cases ([RT2-05, RT2-09]).
 */
export function pickWeightedSignatureRelic(candidates, refineByItemId, rng = Math.random) {
  const weighted = [];
  let totalWeight = 0;
  for (const relic of (candidates || [])) {
    const rawRef = refineByItemId instanceof Map
      ? Number(refineByItemId.get(relic.item_id) || 0)
      : Number(refineByItemId?.[relic.item_id] || 0);
    const weight = rawRef <= 0
      ? SIGNATURE_DROP_WEIGHTS.unowned
      : (rawRef < SIGNATURE_MAX_REFINE ? SIGNATURE_DROP_WEIGHTS.ownedSubMax : SIGNATURE_DROP_WEIGHTS.maxed);
    if (weight > 0) {
      weighted.push({ relic, weight });
      totalWeight += weight;
    }
  }
  if (weighted.length === 0 || totalWeight <= 0) return null;

  const r = clampRngUnit(rng());
  let threshold = r * totalWeight;
  for (const entry of weighted) {
    threshold -= entry.weight;
    if (threshold < 0) return entry.relic;
  }
  return weighted[weighted.length - 1].relic;
}

/**
 * Computes live Open-Pool & Wishlist R1-R5 candidate state.
 */
export function computeSignatureWishlistPool(wishlistPetType, refineByItemId, ownedPetTypes = new Set()) {
  const refineMap = toRefineMap(refineByItemId);
  const petSet = ownedPetTypes instanceof Set ? ownedPetTypes : new Set(ownedPetTypes || []);
  const cleanWish = String(wishlistPetType || '').trim().toLowerCase();
  const isValidWish = PUBLIC_UNIFIED_SIGNATURE_OWNER_PET_IDS.has(cleanWish);

  const wishlistRelics = isValidWish
    ? PUBLIC_UNIFIED_SIGNATURE_ITEMS.filter((r) => r.signature_pet_type === cleanWish)
    : [];

  let unownedCount = 0;
  let subMaxCount = 0;
  let maxedCount = 0;
  const slotsProgress = wishlistRelics.map((r) => {
    const ref = Number(refineMap.get(r.item_id) || 0);
    if (ref <= 0) unownedCount += 1;
    else if (ref < SIGNATURE_MAX_REFINE) subMaxCount += 1;
    else maxedCount += 1;
    return {
      item_id: r.item_id,
      item_name: r.item_name,
      slot: r.item_type,
      is_signature_domain: Boolean(r.is_signature_domain),
      refine: ref,
      refine_code: ref > 0 ? (SIGNATURE_REFINEMENT_CONFIG[ref]?.code || `R${ref}`) : 'Chưa có',
      is_maxed: ref >= SIGNATURE_MAX_REFINE,
    };
  });

  const isWishlistAllR5 = wishlistRelics.length === 3 && maxedCount === 3;
  const wishlistCandidates = wishlistRelics.filter((r) => Number(refineMap.get(r.item_id) || 0) < SIGNATURE_MAX_REFINE);
  const offTargetCandidates = PUBLIC_UNIFIED_SIGNATURE_ITEMS.filter(
    (r) => (!isValidWish || r.signature_pet_type !== cleanWish) && Number(refineMap.get(r.item_id) || 0) < SIGNATURE_MAX_REFINE,
  );
  const totalPublicMaxedCount = PUBLIC_UNIFIED_SIGNATURE_ITEMS.reduce(
    (acc, r) => acc + (Number(refineMap.get(r.item_id) || 0) >= SIGNATURE_MAX_REFINE ? 1 : 0),
    0,
  );
  const isAllPublicMaxed = totalPublicMaxedCount >= PUBLIC_UNIFIED_SIGNATURE_ITEMS.length;

  return {
    wishlistPetType: isValidWish ? cleanWish : null,
    isOwnedWishlistPet: isValidWish && petSet.has(cleanWish),
    wishlistRelics,
    slotsProgress,
    unownedCount,
    subMaxCount,
    maxedCount,
    isWishlistAllR5,
    wishlistCandidates,
    offTargetCandidates,
    totalPublicCount: PUBLIC_UNIFIED_SIGNATURE_ITEMS.length,
    totalPublicMaxedCount,
    isAllPublicMaxed,
    refineMap,
  };
}

/**
 * Legacy helper retained for backward compatibility with callers inspecting owned-pet signature collection progress.
 */
export function computeSignatureGachaEligiblePool(ownedPetTypes, ownedItemIds) {
  const petSet = ownedPetTypes instanceof Set ? ownedPetTypes : new Set(ownedPetTypes || []);
  const itemSet = ownedItemIds instanceof Set ? ownedItemIds : new Set(ownedItemIds || []);

  const ownedEligiblePets = [...PUBLIC_UNIFIED_SIGNATURE_OWNER_PET_IDS].filter((pt) => petSet.has(pt));
  const totalForOwnedPets = PUBLIC_UNIFIED_SIGNATURE_ITEMS.filter((r) => petSet.has(r.signature_pet_type));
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
  const r = clampRngUnit(rng());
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
 * Tính hoàn trả pro-rata khi quay 10x (9 Vé hoặc 2.000 LT theo PA B2) nhưng dừng sớm ở lượt k < 10.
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

async function fetchUserSignatureDomains(cleanId) {
  try {
    const tbl = supabase.from('user_domains');
    if (!tbl || typeof tbl.select !== 'function') return [];
    let domRes = await tbl
      .select('id, entity_kind, entity_id, quantity, is_equipped, is_signature_domain, signature_stage, signature_refine, enchant_grade')
      .eq('user_id', cleanId);
    if (domRes?.error && isMissingColumnError(domRes.error)) {
      domRes = await supabase
        .from('user_domains')
        .select('id, entity_kind, entity_id, quantity, is_equipped')
        .eq('user_id', cleanId);
    }
    if (domRes?.error) {
      // Mocks or unmigrated test fixtures without user_domains table fail open cleanly
      return [];
    }
    return (Array.isArray(domRes?.data) ? domRes.data : [])
      .filter((r) => Boolean(r?.is_signature_domain || UNIFIED_SIGNATURE_BY_ID[r?.entity_id]))
      .map((r) => ({
        ...r,
        item_id: r.entity_id,
        is_signature_domain: true,
        storage_table: 'user_domains',
        signature_stage: normalizeSignatureStage(r.signature_stage || 1),
        signature_refine: normalizeSignatureRefine(r.signature_refine || 1),
        enchant_grade: String(r.enchant_grade || 'D').toUpperCase(),
      }));
  } catch {
    return [];
  }
}

async function fetchUserSignatureItems(cleanId) {
  let itemsRes = await supabase
    .from('user_pet_items')
    .select('id, item_id, quantity, enchant_grade, signature_stage, signature_refine, equipped_to_pet, slot')
    .eq('user_id', cleanId);
  if (itemsRes?.error && isMissingColumnError(itemsRes.error)) {
    itemsRes = await supabase
      .from('user_pet_items')
      .select('id, item_id, quantity, enchant_grade, signature_stage, equipped_to_pet, slot')
      .eq('user_id', cleanId);
  }
  if (itemsRes?.error) throw new Error(`Item lookup failed: ${itemsRes.error.message}`);
  const equipItems = Array.isArray(itemsRes?.data) ? itemsRes.data : [];
  const sigDomains = await fetchUserSignatureDomains(cleanId);
  return [...equipItems, ...sigDomains];
}

async function fetchUserSignatureState(cleanId) {
  const fetchUser = async () => {
    let res = await supabase
      .from('users')
      .select('user_id, linh_thach, red_gold_crystals, signature_tickets, signature_pity, signature_wishlist_pet, signature_fate_points')
      .eq('user_id', cleanId)
      .maybeSingle();
    if (res?.error && isMissingColumnError(res.error)) {
      res = await supabase
        .from('users')
        .select('user_id, linh_thach, red_gold_crystals, signature_tickets, signature_pity')
        .eq('user_id', cleanId)
        .maybeSingle();
    }
    return res;
  };

  const [userRes, petsRes, items] = await Promise.all([
    fetchUser(),
    supabase
      .from('user_pets')
      .select('pet_id, pet_type, pet_name, is_evolved, is_hon_nguyen')
      .eq('user_id', cleanId),
    fetchUserSignatureItems(cleanId),
  ]);

  if (userRes?.error) throw new Error(`User lookup failed: ${userRes.error.message}`);
  if (petsRes?.error) throw new Error(`Pet lookup failed: ${petsRes.error.message}`);

  return {
    user: userRes?.data || null,
    pets: Array.isArray(petsRes?.data) ? petsRes.data : [],
    items,
  };
}

async function getBusyExplorerAssetsForSignature(cleanId) {
  if (supabase === _supabase) {
    return getUserBusyExplorationAssets(cleanId).catch(() => null);
  }
  try {
    const tbl = supabase.from('explorer_expeditions');
    if (!tbl) return null;
    const expRes = await tbl
      .select('pet_id, pet_type, locked_equip_ids, locked_domain_ids')
      .eq('user_id', cleanId)
      .eq('status', 'active')
      .maybeSingle();
    const expRow = expRes?.data || null;
    if (!expRow) return null;
    return {
      isExploring: true,
      expedition: expRow,
      busyPetId: expRow.pet_id != null ? String(expRow.pet_id) : null,
      busyPetType: expRow.pet_type ? String(expRow.pet_type) : null,
      busyEquipIds: new Set((Array.isArray(expRow.locked_equip_ids) ? expRow.locked_equip_ids : []).map(String)),
      busyDomainIds: new Set((Array.isArray(expRow.locked_domain_ids) ? expRow.locked_domain_ids : []).map(String)),
    };
  } catch {
    return null;
  }
}

export async function setSignatureWishlistPet(userId, payload = {}) {
  const cleanId = String(userId || '').trim();
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'Thiếu userId hợp lệ.' };
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Không thể kết nối cơ sở dữ liệu.' };

  const rawPetType = payload.petType ?? payload.pet_type ?? payload.wishlistPet ?? payload.wishlist_pet;
  const check = assertValidPublicWishlistPet(rawPetType);
  if (!check.ok) {
    return {
      success: false,
      status: check.status,
      error: check.error,
      message: check.message,
    };
  }

  return withGlobalUserLock(cleanId, async () => {
    const { user, pets, items } = await fetchUserSignatureState(cleanId);
    if (!user) return { success: false, status: 404, error: 'USER_NOT_FOUND', message: 'Chưa có hồ sơ người chơi.' };

    // Strictly update ONLY signature_wishlist_pet — NEVER overwrite signature_pity or signature_fate_points!
    const { error: updErr } = await supabase
      .from('users')
      .update({
        signature_wishlist_pet: check.petType,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', cleanId);
    if (updErr) {
      return {
        success: false,
        status: 500,
        error: 'WISHLIST_UPDATE_FAILED',
        message: `Lỗi lưu Pet Tâm Nguyện: ${updErr.message}`,
      };
    }

    const ownedPetTypes = new Set(pets.map((p) => p.pet_type));
    const pool = computeSignatureWishlistPool(check.petType, items, ownedPetTypes);
    const petName = check.petMeta?.name || check.petType;
    const pity = Number(user.signature_pity || 0);
    const fatePoints = Math.max(0, Math.min(1, Number(user.signature_fate_points || 0)));
    const ownedTag = pool.isOwnedWishlistPet ? ' [Đang Sở Hữu]' : '';
    const slotText = pool.slotsProgress
      .map((s) => `${s.slot.toUpperCase()}: **${s.refine_code}**`)
      .join(' • ');

    const lines = [
      `${tierEmoji('cuu_cuc')} **ĐÃ ĐẶT PET TÂM NGUYỆN ĐÀI QUAY TRẤN!**`,
      `• **Pet Tâm Nguyện:** **${petName}**${ownedTag} (\`${check.petType}\`)`,
      `• **Tiến độ Tinh Luyện 3 món:** ${slotText}`,
      `• **Giữ nguyên tích lũy:** Pity \`${pity.toLocaleString('vi-VN')} / ${SIGNATURE_HARD_PITY.toLocaleString('vi-VN')}\` • **Ấn Định Mệnh:** \`${fatePoints}/1\``,
      ...(pool.isWishlistAllR5
        ? [`• ${uiEm('ui_warn')} Pet Tâm Nguyện này đã đạt **3/3 R5 MAX** — hãy đổi sang Pet khác trước khi quay!`]
        : []),
    ];

    return {
      success: true,
      wishlist_pet_type: check.petType,
      wishlist_pet_name: petName,
      is_owned_pet: pool.isOwnedWishlistPet,
      signature_pity: pity,
      signature_fate_points: fatePoints,
      slots_progress: pool.slotsProgress,
      is_wishlist_all_r5: pool.isWishlistAllR5,
      message: lines.join('\n'),
    };
  });
}

export async function getSignatureGachaHub(userId) {
  const cleanId = String(userId || '').trim();
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'Thiếu userId hợp lệ.' };
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Không thể kết nối cơ sở dữ liệu.' };

  const { user, pets, items } = await fetchUserSignatureState(cleanId);
  if (!user) return { success: false, status: 404, error: 'USER_NOT_FOUND', message: 'Chưa có hồ sơ người chơi.' };

  const ownedPetTypes = new Set(pets.map((p) => p.pet_type));
  const ownedItemIds = new Set(items.map((it) => it.item_id));
  const legacyPoolInfo = computeSignatureGachaEligiblePool(ownedPetTypes, ownedItemIds);
  const wishlistPool = computeSignatureWishlistPool(user.signature_wishlist_pet, items, ownedPetTypes);

  const linhThach = Number(user.linh_thach || 0);
  const crystals = Number(user.red_gold_crystals || 0);
  const tickets = Number(user.signature_tickets || 0);
  const pity = Number(user.signature_pity || 0);
  const fatePoints = Math.max(0, Math.min(1, Number(user.signature_fate_points || 0)));
  const remainingPity = Math.max(0, SIGNATURE_HARD_PITY - pity);
  const canRoll = Boolean(wishlistPool.wishlistPetType && !wishlistPool.isWishlistAllR5 && !wishlistPool.isAllPublicMaxed);

  // Pin owned Kemo/Elf/Angel/Vampire pets first with [Đang Sở Hữu] tag for Wishlist selector UX
  const wishlistOptions = [...PUBLIC_UNIFIED_SIGNATURE_OWNER_PET_IDS]
    .map((pt) => {
      const petMeta = PET_BY_TYPE[pt] || {};
      const owned = ownedPetTypes.has(pt);
      const petRelics = PUBLIC_UNIFIED_SIGNATURE_ITEMS.filter((r) => r.signature_pet_type === pt);
      const maxedSlots = petRelics.reduce((acc, r) => acc + (Number(wishlistPool.refineMap.get(r.item_id) || 0) >= SIGNATURE_MAX_REFINE ? 1 : 0), 0);
      const baseName = petMeta.name || petMeta.pet_name || pt;
      return {
        pet_type: pt,
        pet_name: baseName,
        label: owned ? `${baseName} [Đang Sở Hữu]` : baseName,
        owned,
        is_vampire: Boolean(petMeta.is_vampire),
        maxed_slots: maxedSlots,
        is_all_r5: petRelics.length === 3 && maxedSlots === 3,
      };
    })
    .sort((a, b) => {
      if (a.owned !== b.owned) return a.owned ? -1 : 1;
      return a.pet_name.localeCompare(b.pet_name, 'vi');
    });

  const wishPetMeta = wishlistPool.wishlistPetType ? (PET_BY_TYPE[wishlistPool.wishlistPetType] || null) : null;
  const wishPetName = wishPetMeta?.name || wishPetMeta?.pet_name || wishlistPool.wishlistPetType;
  const wishHeader = wishlistPool.wishlistPetType
    ? `**${wishPetName}**${wishlistPool.isOwnedWishlistPet ? ' [Đang Sở Hữu]' : ''} (${wishlistPool.slotsProgress.map((s) => `${s.slot.toUpperCase()}: ${s.refine_code}`).join(' • ')})`
    : `*Chưa chọn — hãy chọn 1 trong ${PUBLIC_UNIFIED_SIGNATURE_OWNER_PET_IDS.size} Linh Thú Hồn Nguyên công khai!*`;

  const ownedPreview = wishlistOptions
    .filter((o) => o.owned)
    .slice(0, 5)
    .map((o) => `**${o.label}**`)
    .join(', ');

  const stdPools = buildSignatureStandardPools();
  const pricing = getEffectiveSignaturePricing();
  const vnDate = getVnDateKey();
  const ltBoughtToday = await getSignatureLtTicketBoughtToday(cleanId, vnDate);
  const ltRemainingToday = Math.max(0, pricing.dailyLtTicketCap - ltBoughtToday);

  const lines = [
    `${tierEmoji('cuu_cuc')} **ĐÀI QUAY TRẤN — BỂ TỔNG ROLL TOÀN BỘ (VER 3.1 • PA B2)**`,
    `• **Tài sản hiện có:** **${tickets.toLocaleString('vi-VN')} Vé Cầu Trấn** • **${crystals.toLocaleString('vi-VN')} TT** ${em('red_gold_crystal')} • **${linhThach.toLocaleString('vi-VN')} LT** ${em('su_linhthach')}`,
    `• **Bể Tổng Roll (${stdPools.counts.public_total_all.toLocaleString('vi-VN')} món công khai):** **${stdPools.counts.cuu_cuc_public}** Cứu Cực + **${stdPools.counts.equipment_total}** Pháp Bảo + **${stdPools.counts.all_domains_total}** Lãnh Địa *(${stdPools.counts.domain_total} Linh Vực • ${stdPools.counts.sense_total} Thần Thức • ${stdPools.counts.realm_total} Thần Cảnh)*`,
    `• **Pet Tâm Nguyện (Bể Mở ${PUBLIC_UNIFIED_SIGNATURE_ITEMS.length} món Cứu Cực):** ${wishHeader}`,
    `• **Ấn Định Mệnh:** \`${fatePoints}/1\` • **Bảo hiểm cứng:** \`${pity.toLocaleString('vi-VN')} / ${SIGNATURE_HARD_PITY.toLocaleString('vi-VN')}\` *(còn ${remainingPity.toLocaleString('vi-VN')} lượt)*`,
    `• **Cơ chế Định Hướng Tâm Nguyện & Trọng số 4 : 1 : 0:**`,
    `\u00A0\u00A0↳ Cận trần **${SIGNATURE_SOFT_GUARANTEE_PITY.toLocaleString('vi-VN')}–${SIGNATURE_HARD_PITY.toLocaleString('vi-VN')} lượt:** 100% đúng Pet Tâm Nguyện & **giữ nguyên Ấn Định Mệnh 1/1**`,
    `\u00A0\u00A0↳ Nổ sớm **(< ${SIGNATURE_SOFT_GUARANTEE_PITY.toLocaleString('vi-VN')} lượt):** **40%** đúng Tâm Nguyện / **60%** lệch ${Math.max(0, PUBLIC_UNIFIED_SIGNATURE_ITEMS.length - 3)} món công khai *(tích **1/1 Ấn Định Mệnh** bảo đảm lần nổ sớm kế tiếp)*`,
    `\u00A0\u00A0↳ Ưu tiên món thiếu **4 : 1 : 0:** Chưa có (**4**) • Đã có R1–R4 (**1**, tự động Tinh Luyện +1) • R5 MAX (**0**) • Tiến độ toàn bể: \`${wishlistPool.totalPublicMaxedCount}/${wishlistPool.totalPublicCount} R5\``,
    `• **Tỉ lệ rớt Bể Tổng Roll (\`/quaytran\`):**`,
    `\u00A0\u00A0↳ Cứu Cực Chuyên Vũ & Huyết Vực: **0.0065%** *(miễn nhiễm hoàn toàn buff Luck)*`,
    `\u00A0\u00A0↳ Bể Tổng Pháp Bảo & Lãnh Địa (**50%** Pháp Bảo / **50%** Lãnh Địa): **1.00%** Thần Thoại *(0.015% Độc Nhất + 0.985% thường)* • **14%** Tiên • **25%** Linh • **59.9935%** Phàm`,
    `• **Quy đổi Vé & Thanh toán PA B2 (không bị trần 200 TT Chủ Nhật cản trở):**`,
    `\u00A0\u00A0↳ Từ TT tích trữ (1 chiều, không giới hạn ngày): **${SIGNATURE_TT_PER_BUNDLE} TT = ${SIGNATURE_TICKETS_PER_TT_BUNDLE} Vé Cầu Trấn**`,
    `\u00A0\u00A0↳ Trả thẳng LT (PA B2): **1 Vé = ${pricing.ltPerTicket.toLocaleString('vi-VN')} LT** • **10× (9 Vé) = ${pricing.lt10xCost.toLocaleString('vi-VN')} LT** • **Gói 15 Vé = ${pricing.lt15BundleCost.toLocaleString('vi-VN')} LT** *(mua Vé bằng LT tối đa **${pricing.dailyLtTicketCap} Vé/ngày** — hôm nay còn **${ltRemainingToday}/${pricing.dailyLtTicketCap} Vé**)*`,
    `• **Auto-Roll Cứu Cực:** Bấm nút **Auto-Roll Cứu Cực** bên dưới hoặc dùng \`/autoroll loai:signature muc_tieu:cuu_cuc\` *(+${Math.round(pricing.autoRollSurchargeRate * 100)}% phí LT = ${(pricing.lt10xCost + Math.ceil(pricing.lt10xCost * pricing.autoRollSurchargeRate)).toLocaleString('vi-VN')} LT/10× • 0% phí khi dùng Vé Cầu Trấn)*`,
    ...(ownedPreview ? [`• **Linh Thú đang sở hữu (ghim đầu danh sách):** ${ownedPreview}`] : []),
  ];

  return {
    success: true,
    user_id: cleanId,
    linh_thach: linhThach,
    red_gold_crystals: crystals,
    signature_tickets: tickets,
    signature_pity: pity,
    hard_pity: SIGNATURE_HARD_PITY,
    soft_guarantee_pity: SIGNATURE_SOFT_GUARANTEE_PITY,
    early_wishlist_chance: SIGNATURE_EARLY_WISHLIST_CHANCE,
    drop_weights: SIGNATURE_DROP_WEIGHTS,
    remaining_pity: remainingPity,
    signature_wishlist_pet: wishlistPool.wishlistPetType,
    wishlist_pet_name: wishPetName || null,
    signature_fate_points: fatePoints,
    slots_progress: wishlistPool.slotsProgress,
    is_wishlist_all_r5: wishlistPool.isWishlistAllR5,
    total_public_maxed_count: wishlistPool.totalPublicMaxedCount,
    total_public_count: wishlistPool.totalPublicCount,
    is_all_public_maxed: wishlistPool.isAllPublicMaxed,
    unified_pool_summary: stdPools.counts,
    wishlist_options: wishlistOptions,
    can_roll: canRoll,
    owned_eligible_pet_count: legacyPoolInfo.ownedEligiblePets.length,
    owned_eligible_pets: legacyPoolInfo.ownedEligiblePets,
    eligible_missing_count: wishlistPool.wishlistCandidates.length,
    eligible_owned_count: legacyPoolInfo.ownedForEligiblePetsCount,
    eligible_total_count: legacyPoolInfo.totalForOwnedPetsCount,
    rates: SIGNATURE_RATES,
    pricing: {
      tt_per_bundle: SIGNATURE_TT_PER_BUNDLE,
      tickets_per_tt_bundle: SIGNATURE_TICKETS_PER_TT_BUNDLE,
      lt_per_ticket: pricing.ltPerTicket,
      lt_10x_cost: pricing.lt10xCost,
      lt_15_bundle_cost: pricing.lt15BundleCost,
      daily_lt_ticket_cap: pricing.dailyLtTicketCap,
      lt_tickets_bought_today: ltBoughtToday,
      lt_tickets_remaining_today: ltRemainingToday,
      auto_roll_surcharge_rate: pricing.autoRollSurchargeRate,
      tickets_1x: SIGNATURE_TICKET_COST_1X,
      tickets_10x: SIGNATURE_TICKET_COST_10X,
    },
    message: lines.join('\n'),
  };
}

function isMissingSignatureCapRpcError(error) {
  if (!error) return false;
  const code = String(error.code || '').trim().toUpperCase();
  if (code === 'PGRST202' || code === '42883') return true;
  const msg = `${error.message || ''} ${error.details || ''} ${error.hint || ''}`;
  return /could not find the function|unknown mock rpc/i.test(msg);
}

async function getSignatureLtTicketBoughtToday(cleanId, vnDate) {
  if (!supabase) return 0;
  try {
    const tbl = supabase.from('signature_lt_ticket_daily');
    if (!tbl || typeof tbl.select !== 'function') return 0;
    const { data, error } = await tbl
      .select('bought_today')
      .eq('user_id', cleanId)
      .eq('vn_date', vnDate)
      .maybeSingle();
    if (error || !data) return 0;
    return Math.max(0, Math.floor(Number(data.bought_today || 0)));
  } catch {
    return 0;
  }
}

async function consumeSignatureLtTicketDailyAtomic(cleanId, vnDate, qty, cap) {
  if (typeof supabase.rpc === 'function') {
    const { data, error } = await supabase.rpc('rpc_consume_signature_lt_ticket_daily', {
      p_user_id: cleanId,
      p_vn_date: vnDate,
      p_qty: qty,
      p_cap: cap,
    });
    if (!error) {
      const row = Array.isArray(data) ? data[0] : data;
      return {
        ok: Boolean(row?.ok),
        boughtToday: Math.max(0, Math.floor(Number(row?.bought_today ?? 0))),
        remaining: Math.max(0, Math.floor(Number(row?.remaining ?? 0))),
        error: row?.error || null,
      };
    }
    if (!isMissingSignatureCapRpcError(error)) {
      return {
        ok: false,
        boughtToday: 0,
        remaining: 0,
        error: error.message || 'DAILY_CAP_RPC_FAILED',
        systemError: true,
      };
    }
  }

  // Fallback atomic CAS on signature_lt_ticket_daily
  const MAX_ATTEMPTS = 8;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const { data: existing, error: readErr } = await supabase
      .from('signature_lt_ticket_daily')
      .select('bought_today')
      .eq('user_id', cleanId)
      .eq('vn_date', vnDate)
      .maybeSingle();
    if (readErr) {
      return { ok: false, boughtToday: 0, remaining: 0, error: readErr.message || 'DAILY_CAP_READ_FAILED', systemError: true };
    }

    if (!existing) {
      if (qty > cap) {
        return { ok: false, boughtToday: 0, remaining: Math.max(0, cap), error: 'DAILY_LT_TICKET_CAP_EXCEEDED' };
      }
      const { data: inserted, error: insErr } = await supabase
        .from('signature_lt_ticket_daily')
        .insert({
          user_id: cleanId,
          vn_date: vnDate,
          bought_today: qty,
          updated_at: new Date().toISOString(),
        })
        .select('bought_today')
        .maybeSingle();
      if (!insErr) {
        const row = Array.isArray(inserted) ? inserted[0] : inserted;
        const bought = Math.max(qty, Math.floor(Number(row?.bought_today ?? qty)));
        return { ok: true, boughtToday: bought, remaining: Math.max(0, cap - bought), error: null };
      }
      if (isUniqueConflictError(insErr)) continue;
      return { ok: false, boughtToday: 0, remaining: 0, error: insErr.message || 'DAILY_CAP_INSERT_FAILED', systemError: true };
    }

    const cur = Math.max(0, Math.floor(Number(existing.bought_today || 0)));
    if (cur + qty > cap) {
      return { ok: false, boughtToday: cur, remaining: Math.max(0, cap - cur), error: 'DAILY_LT_TICKET_CAP_EXCEEDED' };
    }

    const nextVal = cur + qty;
    const { data: updated, error: updErr } = await supabase
      .from('signature_lt_ticket_daily')
      .update({ bought_today: nextVal, updated_at: new Date().toISOString() })
      .eq('user_id', cleanId)
      .eq('vn_date', vnDate)
      .eq('bought_today', cur)
      .select('bought_today')
      .maybeSingle();
    if (updErr) {
      return { ok: false, boughtToday: cur, remaining: Math.max(0, cap - cur), error: updErr.message || 'DAILY_CAP_UPDATE_FAILED', systemError: true };
    }
    const updRow = Array.isArray(updated) ? updated[0] : updated;
    if (updRow) {
      const bought = Math.max(nextVal, Math.floor(Number(updRow.bought_today ?? nextVal)));
      return { ok: true, boughtToday: bought, remaining: Math.max(0, cap - bought), error: null };
    }
  }
  return { ok: false, boughtToday: 0, remaining: 0, error: 'DAILY_CAP_CAS_CONFLICT', systemError: true };
}

async function rollbackSignatureLtTicketDaily(cleanId, vnDate, qty) {
  const safeQty = Math.max(0, Math.floor(Number(qty) || 0));
  if (!safeQty) return { ok: true };
  const MAX_ATTEMPTS = 8;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    try {
      const { data: existing, error: readErr } = await supabase
        .from('signature_lt_ticket_daily')
        .select('bought_today')
        .eq('user_id', cleanId)
        .eq('vn_date', vnDate)
        .maybeSingle();
      if (readErr) {
        console.error('[SignatureRelicService] Daily LT ticket cap rollback read failed:', readErr.message || readErr);
        continue;
      }
      if (!existing) return { ok: true };
      const cur = Math.max(0, Math.floor(Number(existing.bought_today || 0)));
      const nextVal = Math.max(0, cur - safeQty);
      const { data: updated, error: updErr } = await supabase
        .from('signature_lt_ticket_daily')
        .update({ bought_today: nextVal, updated_at: new Date().toISOString() })
        .eq('user_id', cleanId)
        .eq('vn_date', vnDate)
        .eq('bought_today', cur)
        .select('bought_today')
        .maybeSingle();
      if (updErr) {
        console.error('[SignatureRelicService] Daily LT ticket cap rollback update failed:', updErr.message || updErr);
        continue;
      }
      const updRow = Array.isArray(updated) ? updated[0] : updated;
      if (updRow) {
        return { ok: true, boughtToday: Number(updRow.bought_today ?? nextVal) };
      }
    } catch (err) {
      console.error('[SignatureRelicService] Daily LT ticket cap rollback failed:', err?.message || err);
    }
  }
  console.error('[SignatureRelicService] Daily LT ticket cap rollback exhausted retries:', { cleanId, vnDate, safeQty });
  return { ok: false };
}

export async function buySignatureTickets(userId, payload = {}) {
  const cleanId = String(userId || '').trim();
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'Thiếu userId hợp lệ.' };
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Không thể kết nối cơ sở dữ liệu.' };

  const pricing = getEffectiveSignaturePricing();
  const method = String(payload.method || payload.currency || 'tt').trim().toLowerCase();
  if (method !== 'tt' && method !== 'lt') {
    return {
      success: false,
      status: 400,
      error: 'INVALID_PAYMENT_METHOD',
      message: `Chỉ hỗ trợ quy đổi Vé Cầu Trấn bằng \`tt\` (${SIGNATURE_TT_PER_BUNDLE} TT = ${SIGNATURE_TICKETS_PER_TT_BUNDLE} Vé) hoặc \`lt\` (1 Vé = ${pricing.ltPerTicket} LT • ${SIGNATURE_TICKETS_PER_TT_BUNDLE} Vé = ${pricing.lt15BundleCost.toLocaleString('vi-VN')} LT • tối đa ${pricing.dailyLtTicketCap} Vé/ngày).`,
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

    // [RT2-10] Block ticket purchases when ALL public Signature Relics are already R5 MAX!
    const ownedItems = await fetchUserSignatureItems(cleanId);
    const publicPool = computeSignatureWishlistPool(null, ownedItems);
    if (publicPool.isAllPublicMaxed) {
      return {
        success: false,
        status: 400,
        error: 'ALL_PUBLIC_SIGNATURES_MAXED_R5',
        spent_tt: 0,
        spent_lt: 0,
        red_gold_crystals: Number(user.red_gold_crystals || 0),
        linh_thach: Number(user.linh_thach || 0),
        signature_tickets: Number(user.signature_tickets || 0),
        message: `${uiEm('ui_lock')} Bạn đã đạt **R5 MAX cho toàn bộ ${PUBLIC_UNIFIED_SIGNATURE_ITEMS.length}/${PUBLIC_UNIFIED_SIGNATURE_ITEMS.length} Trấn Bảo & Huyết Vực Cứu Cực công khai**! Hệ thống đã **chặn mua thêm Vé Cầu Trấn (0 mất TT/LT)**.`,
      };
    }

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
          spent_tt: 0,
          spent_lt: 0,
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
        message: `${tierEmoji('cuu_cuc')} Đổi thành công **+${ticketsGain.toLocaleString('vi-VN')} Vé Cầu Trấn** từ **-${ttCost.toLocaleString('vi-VN')} TT** ${em('red_gold_crystal')} *(tỉ lệ ${SIGNATURE_TT_PER_BUNDLE} TT = ${SIGNATURE_TICKETS_PER_TT_BUNDLE} Vé — không giới hạn ngày)*!`,
      };
    }

    // PA B2 LT->Ticket conversion (225 LT/Vé • 15 Vé = 3,375 LT • hard daily cap 15 Vé/ngày)
    let ticketsGain = 0;
    if (payload.tickets !== undefined && payload.tickets !== null) {
      ticketsGain = parsePositiveSafeInt(payload.tickets);
    } else if (payload.amount !== undefined && payload.amount !== null) {
      ticketsGain = parsePositiveSafeInt(payload.amount);
    } else {
      const bundles = parsePositiveSafeInt(payload.bundles ?? 1);
      ticketsGain = bundles ? bundles * SIGNATURE_TICKETS_PER_TT_BUNDLE : 0;
    }
    if (!ticketsGain || ticketsGain > 15000) {
      return { success: false, status: 400, error: 'INVALID_TICKET_COUNT', message: 'Số lượng Vé mua bằng LT phải là số nguyên dương.' };
    }

    const fullBundles = Math.floor(ticketsGain / SIGNATURE_TICKETS_PER_TT_BUNDLE);
    const remTickets = ticketsGain % SIGNATURE_TICKETS_PER_TT_BUNDLE;
    const ltCost = (fullBundles * pricing.lt15BundleCost) + (remTickets * pricing.ltPerTicket);
    const curLt = Number(user.linh_thach || 0);

    // Pre-check LT before reserving daily cap so insufficient LT never burns daily quota
    if (curLt < ltCost) {
      return {
        success: false,
        status: 400,
        error: 'INSUFFICIENT_LT',
        spent_tt: 0,
        spent_lt: 0,
        linh_thach: curLt,
        signature_tickets: Number(user.signature_tickets || 0),
        message: `Cần **${ltCost.toLocaleString('vi-VN')} LT** ${em('su_linhthach')} để mua **${ticketsGain.toLocaleString('vi-VN')} Vé Cầu Trấn** *(${pricing.ltPerTicket.toLocaleString('vi-VN')} LT/Vé — hiện có: **${curLt.toLocaleString('vi-VN')} LT**)*.`,
      };
    }

    // Atomic daily LT->Ticket cap check & reservation (UTC+7 day key)
    const vnDate = getVnDateKey(payload.nowMs);
    const capRes = await consumeSignatureLtTicketDailyAtomic(cleanId, vnDate, ticketsGain, pricing.dailyLtTicketCap);
    if (!capRes.ok) {
      if (capRes.systemError) {
        return {
          success: false,
          status: 500,
          error: capRes.error || 'DAILY_CAP_CHECK_FAILED',
          spent_tt: 0,
          spent_lt: 0,
          message: 'Lỗi kiểm tra hạn mức mua Vé Cầu Trấn bằng LT hôm nay. Vui lòng thử lại sau ít giây.',
        };
      }
      return {
        success: false,
        status: 400,
        error: 'DAILY_LT_TICKET_CAP_EXCEEDED',
        spent_tt: 0,
        spent_lt: 0,
        bought_today: capRes.boughtToday,
        remaining_today: capRes.remaining,
        daily_cap: pricing.dailyLtTicketCap,
        linh_thach: curLt,
        signature_tickets: Number(user.signature_tickets || 0),
        message: `${uiEm('ui_lock')} Vượt hạn mức mua Vé Cầu Trấn bằng LT trong ngày (**${pricing.dailyLtTicketCap} Vé/ngày**)! Hôm nay bạn đã mua **${capRes.boughtToday}/${pricing.dailyLtTicketCap} Vé**, chỉ còn mua thêm được **${capRes.remaining} Vé** bằng LT *(đổi bằng TT \`${SIGNATURE_TT_PER_BUNDLE} TT = ${SIGNATURE_TICKETS_PER_TT_BUNDLE} Vé\` không giới hạn ngày)*.`,
      };
    }

    const ltRes = await adjustUserLinhThachAtomic(cleanId, -ltCost, { client: supabase });
    if (!ltRes.ok) {
      await rollbackSignatureLtTicketDaily(cleanId, vnDate, ticketsGain);
      return {
        success: false,
        status: 400,
        error: ltRes.error || 'INSUFFICIENT_LT',
        spent_tt: 0,
        spent_lt: 0,
        message: `Cần **${ltCost.toLocaleString('vi-VN')} LT** ${em('su_linhthach')} để mua **${ticketsGain.toLocaleString('vi-VN')} Vé Cầu Trấn** *(${pricing.ltPerTicket.toLocaleString('vi-VN')} LT/Vé — hiện có: **${curLt.toLocaleString('vi-VN')} LT**)*.`,
      };
    }

    const tktRes = await adjustUserSignatureTicketsAtomic(cleanId, ticketsGain, { client: supabase });
    if (!tktRes.ok) {
      await adjustUserLinhThachAtomic(cleanId, ltCost, { client: supabase }).catch(() => {});
      await rollbackSignatureLtTicketDaily(cleanId, vnDate, ticketsGain);
      return { success: false, status: 500, error: tktRes.error || 'TICKET_CREDIT_FAILED', message: 'Lỗi cộng Vé Cầu Trấn, đã hoàn trả LT.' };
    }

    return {
      success: true,
      method: 'lt',
      spent_tt: 0,
      spent_lt: ltCost,
      tickets_gained: ticketsGain,
      bought_today: capRes.boughtToday,
      remaining_today: capRes.remaining,
      daily_cap: pricing.dailyLtTicketCap,
      vn_date: vnDate,
      linh_thach: Number(ltRes.newBalance ?? (curLt - ltCost)),
      signature_tickets: Number(tktRes.newBalance ?? (Number(user.signature_tickets || 0) + ticketsGain)),
      message: `${tierEmoji('cuu_cuc')} Mua thành công **+${ticketsGain.toLocaleString('vi-VN')} Vé Cầu Trấn** với giá **-${ltCost.toLocaleString('vi-VN')} LT** ${em('su_linhthach')} *(${pricing.ltPerTicket.toLocaleString('vi-VN')} LT/Vé • Hôm nay: **${capRes.boughtToday}/${pricing.dailyLtTicketCap} Vé**, còn **${capRes.remaining} Vé**)*!`,
    };
  });
}

async function lookupOwnedItemRow(cleanId, itemId) {
  let res = await supabase
    .from('user_pet_items')
    .select('id, quantity, enchant_grade, signature_stage, signature_refine')
    .eq('user_id', cleanId)
    .eq('item_id', itemId)
    .maybeSingle();
  if (res?.error && isMissingColumnError(res.error)) {
    res = await supabase
      .from('user_pet_items')
      .select('id, quantity, enchant_grade, signature_stage')
      .eq('user_id', cleanId)
      .eq('item_id', itemId)
      .maybeSingle();
  }
  if (res?.error) throw new Error(`Item lookup failed: ${res.error.message}`);
  return res?.data || null;
}

/**
 * Grants or upgrades an item in `user_pet_items` using ONLY strict 17-column PostgreSQL schema
 * (ZERO illegal `item_type` column! [RT2-01]).
 * For Signature Relics: auto-refines R1 -> R5 with hard-clamped `quantity = 1` ([RT2-02, RT2-05]).
 */
async function grantOrUpgradeItemRow(cleanId, itemMeta, rolledGrade, isSignatureDrop = false) {
  const existing = await lookupOwnedItemRow(cleanId, itemMeta.item_id);

  if (existing) {
    const prevGrade = String(existing.enchant_grade || 'D').toUpperCase();
    const upgraded = (ENCHANT_GRADE_RANK[rolledGrade] ?? 0) > (ENCHANT_GRADE_RANK[prevGrade] ?? 0);
    const bestGrade = upgraded ? rolledGrade : prevGrade;

    if (isSignatureDrop) {
      const prevRefine = normalizeSignatureRefine(existing.signature_refine ?? 1);
      if (prevRefine >= SIGNATURE_MAX_REFINE) {
        const err = new Error(`Signature relic ${itemMeta.item_id} is already R5 (MAX).`);
        err.code = 'SIGNATURE_RELIC_ALREADY_MAX_REFINE';
        throw err;
      }
      const nextRefine = Math.min(SIGNATURE_MAX_REFINE, prevRefine + 1);
      const patch = {
        signature_refine: nextRefine,
        quantity: 1,
        ...(upgraded ? { enchant_grade: rolledGrade } : {}),
      };
      let updQuery = supabase
        .from('user_pet_items')
        .update(patch)
        .eq('id', existing.id);
      if (existing.signature_refine !== undefined && existing.signature_refine !== null) {
        updQuery = updQuery.eq('signature_refine', prevRefine);
      }
      if (typeof updQuery.select === 'function') {
        updQuery = updQuery.select('id, signature_refine');
      }
      const { data: updRows, error: updErr } = await updQuery;
      if (updErr) {
        const err = new Error(`Signature refine update failed: ${updErr.message}`);
        if (updErr.code) err.code = updErr.code;
        throw err;
      }
      if (Array.isArray(updRows) && updRows.length === 0) {
        const err = new Error('CONCURRENT_REFINE_CONFLICT');
        err.code = 'CONCURRENT_REFINE_CONFLICT';
        throw err;
      }
      return {
        existed: true,
        fromRefine: prevRefine,
        toRefine: nextRefine,
        enchantGrade: bestGrade,
        gradeUpgraded: upgraded,
        prevGrade,
      };
    }

    const prevQty = Math.max(1, Number(existing.quantity || 1));
    const patch = { quantity: prevQty + 1 };
    if (upgraded) patch.enchant_grade = rolledGrade;
    const { error: updErr } = await supabase
      .from('user_pet_items')
      .update(patch)
      .eq('id', existing.id);
    if (updErr) throw new Error(`Item update failed: ${updErr.message}`);
    return { existed: true, fromRefine: 0, toRefine: 0, enchantGrade: bestGrade, gradeUpgraded: upgraded, prevGrade };
  }

  // Strictly real `user_pet_items` columns only (ZERO `item_type`! [RT2-01])
  const row = {
    user_id: cleanId,
    item_id: itemMeta.item_id,
    equipped_to_pet: null,
    slot: null,
    source: isSignatureDrop ? 'signature_gacha' : 'gacha',
    paid_price: 0,
    quantity: 1,
    enchant_grade: rolledGrade,
    enchant_pity: 0,
    is_unique: Boolean(itemMeta.is_unique),
    ...(isSignatureDrop ? { signature_stage: 1, signature_refine: 1 } : {}),
  };
  const { error: insErr } = await supabase.from('user_pet_items').insert(row);
  if (insErr) {
    const err = new Error(`Item insert failed: ${insErr.message}`);
    if (insErr.code) err.code = insErr.code;
    throw err;
  }
  return {
    existed: false,
    fromRefine: 0,
    toRefine: isSignatureDrop ? 1 : 0,
    enchantGrade: rolledGrade,
    gradeUpgraded: false,
    prevGrade: null,
  };
}

/**
 * Atomically claims a Signature Relic drop together with `(signature_pity = 0, signature_fate_points = nextFatePoints)` ([RT2-03, RT2-06]).
 * Primary path: single-transaction Postgres RPC `rpc_claim_signature_drop`.
 * Fallback path (missing RPC in mocks/unmigrated nodes): Write-Ahead CAS on `users` BEFORE touching `user_pet_items`, with compensating rollback on grant error.
 */
async function lookupOwnedSignatureDomainRow(cleanId, entityId) {
  const res = await supabase
    .from('user_domains')
    .select('id, entity_kind, entity_id, quantity, enchant_grade, signature_stage, signature_refine, is_signature_domain')
    .eq('user_id', cleanId)
    .eq('entity_id', entityId)
    .maybeSingle();
  if (res?.error) throw new Error(`Domain lookup failed: ${res.error.message}`);
  return res?.data || null;
}

async function grantOrUpgradeSignatureDomainRow(cleanId, domainMeta, rolledGrade) {
  const entityId = domainMeta.item_id || domainMeta.entity_id || domainMeta.id;
  const entityKind = domainMeta.entity_kind || domainMeta.item_type || 'domain';
  const existing = await lookupOwnedSignatureDomainRow(cleanId, entityId);
  const nowIso = new Date().toISOString();

  if (existing) {
    const prevGrade = String(existing.enchant_grade || 'D').toUpperCase();
    const upgraded = (ENCHANT_GRADE_RANK[rolledGrade] ?? 0) > (ENCHANT_GRADE_RANK[prevGrade] ?? 0);
    const bestGrade = upgraded ? rolledGrade : prevGrade;
    const prevRefine = normalizeSignatureRefine(existing.signature_refine || 1);
    if (prevRefine >= SIGNATURE_MAX_REFINE) {
      const err = new Error(`Signature domain ${entityId} is already R5 (MAX).`);
      err.code = 'SIGNATURE_RELIC_ALREADY_MAX_REFINE';
      throw err;
    }
    const nextRefine = Math.min(SIGNATURE_MAX_REFINE, prevRefine + 1);
    const patch = {
      is_signature_domain: true,
      signature_stage: normalizeSignatureStage(existing.signature_stage || 1),
      signature_refine: nextRefine,
      quantity: 1,
      ...(upgraded ? { enchant_grade: rolledGrade } : {}),
      updated_at: nowIso,
    };
    let updQuery = supabase
      .from('user_domains')
      .update(patch)
      .eq('id', existing.id);
    if (existing.signature_refine !== undefined && existing.signature_refine !== null) {
      updQuery = updQuery.eq('signature_refine', existing.signature_refine);
    }
    if (typeof updQuery.select === 'function') {
      updQuery = updQuery.select('id, signature_refine');
    }
    const { data: updRows, error: updErr } = await updQuery;
    if (updErr) {
      const err = new Error(`Signature domain refine update failed: ${updErr.message}`);
      if (updErr.code) err.code = updErr.code;
      throw err;
    }
    if (Array.isArray(updRows) && updRows.length === 0) {
      const err = new Error('CONCURRENT_REFINE_CONFLICT');
      err.code = 'CONCURRENT_REFINE_CONFLICT';
      throw err;
    }
    return {
      existed: true,
      fromRefine: prevRefine,
      toRefine: nextRefine,
      enchantGrade: bestGrade,
      gradeUpgraded: upgraded,
      prevGrade,
    };
  }

  const row = {
    user_id: cleanId,
    entity_kind: entityKind,
    entity_id: entityId,
    quantity: 1,
    is_equipped: false,
    is_unique: false,
    source: 'signature_gacha',
    is_signature_domain: true,
    signature_stage: 1,
    signature_refine: 1,
    enchant_grade: rolledGrade,
    updated_at: nowIso,
  };
  const { error: insErr } = await supabase.from('user_domains').insert(row);
  if (insErr) {
    const err = new Error(`Signature domain insert failed: ${insErr.message}`);
    if (insErr.code) err.code = insErr.code;
    throw err;
  }
  return {
    existed: false,
    fromRefine: 0,
    toRefine: 1,
    enchantGrade: rolledGrade,
    gradeUpgraded: false,
    prevGrade: null,
  };
}

async function lookupOwnedStandardDomainRow(cleanId, entityKind, entityId) {
  const res = await supabase
    .from('user_domains')
    .select('id, quantity')
    .eq('user_id', cleanId)
    .eq('entity_kind', entityKind)
    .eq('entity_id', entityId)
    .maybeSingle();
  if (res?.error) throw new Error(`Domain lookup failed: ${res.error.message}`);
  return res?.data || null;
}

/**
 * Grants or stacks a standard (non-signature) Linh Vực / Thần Thức / Thần Cảnh in `user_domains`.
 * Intentionally omits signature columns so Postgres defaults (`is_signature_domain = false`,
 * `signature_stage = 0`, `signature_refine = 0`) satisfy `chk_ud_signature_*` and pre-migration schemas.
 */
async function grantOrUpgradeStandardDomainRow(cleanId, entityKind, domainMeta) {
  const entityId = domainMeta.id;
  const existing = await lookupOwnedStandardDomainRow(cleanId, entityKind, entityId);
  const nowIso = new Date().toISOString();

  if (existing) {
    const prevQty = Math.max(1, Number(existing.quantity || 1));
    const nextQty = prevQty + 1;
    const { error: updErr } = await supabase
      .from('user_domains')
      .update({ quantity: nextQty, updated_at: nowIso })
      .eq('id', existing.id);
    if (updErr) {
      const err = new Error(`Domain update failed: ${updErr.message}`);
      if (updErr.code) err.code = updErr.code;
      throw err;
    }
    return { existed: true, quantity: nextQty };
  }

  const row = {
    user_id: cleanId,
    entity_kind: entityKind,
    entity_id: entityId,
    quantity: 1,
    is_equipped: false,
    is_unique: Boolean(domainMeta.is_unique),
    source: 'signature_gacha',
  };
  const { error: insErr } = await supabase.from('user_domains').insert(row);
  if (insErr) {
    if (!domainMeta.is_unique && isUniqueConflictError(insErr)) {
      const racedRow = await lookupOwnedStandardDomainRow(cleanId, entityKind, entityId);
      if (racedRow) {
        const prevQty = Math.max(1, Number(racedRow.quantity || 1));
        const nextQty = prevQty + 1;
        const { error: retryUpdErr } = await supabase
          .from('user_domains')
          .update({ quantity: nextQty, updated_at: nowIso })
          .eq('id', racedRow.id);
        if (retryUpdErr) {
          const err = new Error(`Domain update failed: ${retryUpdErr.message}`);
          if (retryUpdErr.code) err.code = retryUpdErr.code;
          throw err;
        }
        return { existed: true, quantity: nextQty };
      }
    }
    const err = new Error(`Domain insert failed: ${insErr.message}`);
    if (insErr.code) err.code = insErr.code;
    throw err;
  }
  return { existed: false, quantity: 1 };
}

async function claimSignatureDropAtomic({
  cleanId,
  itemMeta,
  rolledGrade,
  expectedPity,
  expectedFate,
  nextPity,
  nextFate,
  userHasPityCol = true,
  userHasFateCol = true,
}) {
  const isSigDomain = Boolean(itemMeta?.is_signature_domain);

  if (typeof supabase.rpc === 'function') {
    const rpcName = isSigDomain ? 'rpc_claim_signature_domain_drop' : 'rpc_claim_signature_drop';
    const rpcParams = isSigDomain
      ? {
          p_user_id: cleanId,
          p_entity_kind: itemMeta.entity_kind || itemMeta.item_type || 'domain',
          p_entity_id: itemMeta.item_id,
          p_enchant_grade: rolledGrade,
          p_expected_pity: expectedPity,
          p_expected_fate: expectedFate,
          p_next_pity: nextPity,
          p_next_fate: nextFate,
        }
      : {
          p_user_id: cleanId,
          p_item_id: itemMeta.item_id,
          p_enchant_grade: rolledGrade,
          p_expected_pity: expectedPity,
          p_expected_fate: expectedFate,
          p_next_pity: nextPity,
          p_next_fate: nextFate,
        };
    const { data, error } = await supabase.rpc(rpcName, rpcParams);
    if (error) {
      if (!isMissingRpcError(error)) {
        const err = new Error(error.message || 'RPC_CLAIM_SIGNATURE_DROP_FAILED');
        if (error.code) err.code = error.code;
        throw err;
      }
      // Missing RPC -> fall through to Write-Ahead CAS fallback
    } else {
      const row = Array.isArray(data) ? data[0] : data;
      if (!row?.ok) {
        const err = new Error(row?.error || 'CLAIM_SIGNATURE_DROP_REJECTED');
        err.code = row?.error || 'CLAIM_SIGNATURE_DROP_REJECTED';
        throw err;
      }
      return {
        existed: Boolean(row.existed),
        fromRefine: Number(row.from_refine ?? 0),
        toRefine: Number(row.to_refine ?? 1),
        enchantGrade: String(row.enchant_grade || rolledGrade).toUpperCase(),
        gradeUpgraded: Boolean(row.grade_upgraded),
      };
    }
  }

  // Fallback path (no RPC): Pre-check R5 guard, then Write-Ahead CAS pity/fate update BEFORE granting item!
  const existing = isSigDomain
    ? await lookupOwnedSignatureDomainRow(cleanId, itemMeta.item_id)
    : await lookupOwnedItemRow(cleanId, itemMeta.item_id);
  if (existing && normalizeSignatureRefine(existing.signature_refine ?? 1) >= SIGNATURE_MAX_REFINE) {
    const err = new Error(`Signature ${isSigDomain ? 'domain' : 'relic'} ${itemMeta.item_id} is already R5 (MAX).`);
    err.code = 'SIGNATURE_RELIC_ALREADY_MAX_REFINE';
    throw err;
  }

  let casQuery = supabase
    .from('users')
    .update({
      signature_pity: nextPity,
      signature_fate_points: nextFate,
      updated_at: new Date().toISOString(),
    })
    .eq('user_id', cleanId);

  if (userHasPityCol) {
    casQuery = casQuery.eq('signature_pity', expectedPity);
  } else if (typeof casQuery.is === 'function') {
    casQuery = casQuery.is('signature_pity', null);
  }
  if (userHasFateCol) {
    casQuery = casQuery.eq('signature_fate_points', expectedFate);
  } else if (typeof casQuery.is === 'function') {
    casQuery = casQuery.is('signature_fate_points', null);
  }
  if (typeof casQuery.select === 'function') {
    casQuery = casQuery.select('user_id');
  }

  const { data: casRows, error: casErr } = await casQuery;
  if (casErr) {
    const err = new Error(`Write-ahead pity update failed: ${casErr.message}`);
    if (casErr.code) err.code = casErr.code;
    throw err;
  }
  if (Array.isArray(casRows) && casRows.length === 0) {
    const err = new Error('PITY_STATE_CONFLICT');
    err.code = 'PITY_STATE_CONFLICT';
    throw err;
  }

  try {
    return isSigDomain
      ? await grantOrUpgradeSignatureDomainRow(cleanId, itemMeta, rolledGrade)
      : await grantOrUpgradeItemRow(cleanId, itemMeta, rolledGrade, true);
  } catch (grantErr) {
    // Compensate pity/fate with CAS predicates so we NEVER clobber a concurrent writer!
    const { error: compErr } = await supabase
      .from('users')
      .update({
        signature_pity: expectedPity,
        signature_fate_points: expectedFate,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', cleanId)
      .eq('signature_pity', nextPity)
      .eq('signature_fate_points', nextFate);
    if (compErr) {
      console.error('[SignatureRelicService] Compensating pity restore failed:', compErr.message);
    }
    throw grantErr;
  }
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

  const pricing = getEffectiveSignaturePricing();
  const rawCount = Number(payload.count ?? 1);
  const count = rawCount === 10 ? 10 : (rawCount === 1 ? 1 : 0);
  if (!count) {
    return { success: false, status: 400, error: 'INVALID_ROLL_COUNT', message: `Đài Quay Trấn chỉ hỗ trợ quay \`1\` lượt (1 Vé / ${pricing.ltPerTicket.toLocaleString('vi-VN')} LT) hoặc \`10\` lượt (9 Vé / ${pricing.lt10xCost.toLocaleString('vi-VN')} LT).` };
  }
  const payWithPref = String(payload.payWith || payload.payment || 'auto').trim().toLowerCase();
  if (!['auto', 'tickets', 'lt'].includes(payWithPref)) {
    return { success: false, status: 400, error: 'INVALID_PAYMENT_MODE', message: 'Phương thức thanh toán phải là `auto`, `tickets` hoặc `lt`.' };
  }
  const rng = typeof payload.rng === 'function' ? payload.rng : Math.random;

  return withGlobalUserLock(cleanId, async () => {
    const { user, pets, items } = await fetchUserSignatureState(cleanId);
    if (!user) return { success: false, status: 404, error: 'USER_NOT_FOUND', message: 'Chưa có hồ sơ người chơi.' };

    const curTickets = Number(user.signature_tickets || 0);
    const curLt = Number(user.linh_thach || 0);

    // 1. Open-Pool Wishlist resolution & validation BEFORE any DB write or currency deduction ([RT2-08])
    const payloadWishlistRaw = payload.wishlistPet ?? payload.wishlist_pet ?? payload.petType ?? payload.pet_type;
    const hasPayloadWishlist = payloadWishlistRaw !== undefined && payloadWishlistRaw !== null && String(payloadWishlistRaw).trim() !== '';
    const storedWishlist = String(user.signature_wishlist_pet || '').trim().toLowerCase();

    let wishlistPet = '';
    if (hasPayloadWishlist) {
      const wishCheck = assertValidPublicWishlistPet(payloadWishlistRaw);
      if (!wishCheck.ok) {
        return {
          success: false,
          status: wishCheck.status,
          error: wishCheck.error,
          spent_tickets: 0,
          spent_lt: 0,
          spent_tt: 0,
          signature_tickets: curTickets,
          linh_thach: curLt,
          message: wishCheck.message,
        };
      }
      wishlistPet = wishCheck.petType;
    } else if (!storedWishlist) {
      return {
        success: false,
        status: 400,
        error: 'WISHLIST_PET_REQUIRED',
        spent_tickets: 0,
        spent_lt: 0,
        spent_tt: 0,
        signature_tickets: curTickets,
        linh_thach: curLt,
        message: `${uiEm('ui_lock')} Hãy chọn **Pet Tâm Nguyện** (1 trong ${PUBLIC_UNIFIED_SIGNATURE_OWNER_PET_IDS.size} Linh Thú Hồn Nguyên công khai) trước khi quay Đài Quay Trấn! Hệ thống đã **chặn trước khi quay (0 mất Vé / LT / TT)**.`,
      };
    } else {
      const storedCheck = assertValidPublicWishlistPet(storedWishlist);
      if (!storedCheck.ok) {
        return {
          success: false,
          status: storedCheck.status,
          error: storedCheck.error,
          spent_tickets: 0,
          spent_lt: 0,
          spent_tt: 0,
          signature_tickets: curTickets,
          linh_thach: curLt,
          message: storedCheck.message,
        };
      }
      wishlistPet = storedCheck.petType;
    }

    const ownedPetTypes = new Set(pets.map((p) => p.pet_type));
    const refineByItemId = toRefineMap(items);
    const initialPool = computeSignatureWishlistPool(wishlistPet, refineByItemId, ownedPetTypes);

    if (initialPool.isAllPublicMaxed) {
      return {
        success: false,
        status: 400,
        error: 'ALL_PUBLIC_SIGNATURES_MAXED_R5',
        spent_tickets: 0,
        spent_lt: 0,
        spent_tt: 0,
        signature_tickets: curTickets,
        linh_thach: curLt,
        message: `${uiEm('ui_lock')} Bạn đã đạt **R5 MAX cho toàn bộ ${PUBLIC_UNIFIED_SIGNATURE_ITEMS.length}/${PUBLIC_UNIFIED_SIGNATURE_ITEMS.length} Trấn Bảo & Huyết Vực Cứu Cực công khai**! Hệ thống đã **chặn trước khi quay (0 mất Vé / LT / TT)**.`,
      };
    }

    if (initialPool.isWishlistAllR5) {
      const wishName = PET_BY_TYPE[wishlistPet]?.name || wishlistPet;
      return {
        success: false,
        status: 400,
        error: 'WISHLIST_PET_ALL_R5',
        spent_tickets: 0,
        spent_lt: 0,
        spent_tt: 0,
        signature_tickets: curTickets,
        linh_thach: curLt,
        message: `${uiEm('ui_lock')} Pet Tâm Nguyện **${wishName}** đã đạt đủ **3/3 Trấn Bảo R5 MAX**! Hãy đổi sang Pet Tâm Nguyện khác trước khi quay *(0 mất Vé / LT / TT)*!`,
      };
    }

    // Persist payload.wishlistPet ONLY AFTER passing all validations!
    if (hasPayloadWishlist && wishlistPet !== storedWishlist) {
      const { error: wUpdErr } = await supabase
        .from('users')
        .update({ signature_wishlist_pet: wishlistPet, updated_at: new Date().toISOString() })
        .eq('user_id', cleanId);
      if (wUpdErr) {
        return {
          success: false,
          status: 500,
          error: 'WISHLIST_UPDATE_FAILED',
          spent_tickets: 0,
          spent_lt: 0,
          spent_tt: 0,
          signature_tickets: curTickets,
          linh_thach: curLt,
          message: `Lỗi cập nhật Pet Tâm Nguyện: ${wUpdErr.message}`,
        };
      }
    }

    // 2. Payment resolution & atomic deduction
    const ticketNeed = count === 10 ? SIGNATURE_TICKET_COST_10X : SIGNATURE_TICKET_COST_1X;
    const ltNeed = count === 10 ? pricing.lt10xCost : pricing.ltPerTicket;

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
          message: `Cần **${ticketNeed} Vé Cầu Trấn** để quay ${count}× *(hiện có: **${curTickets} Vé** — đổi ${SIGNATURE_TT_PER_BUNDLE} TT = ${SIGNATURE_TICKETS_PER_TT_BUNDLE} Vé hoặc trả thẳng ${ltNeed.toLocaleString('vi-VN')} LT)*.`,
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

    // 3. Prepare unified non-signature pools (50% Pháp Bảo / 50% Lãnh Địa: Linh Vực • Thần Thức • Thần Cảnh)
    const { equipmentByRarity: poolByRarity, domainsByKindAndRarity } = buildSignatureStandardPools();

    // [RT2-09] Checked ensureTakenUniques: throws on DB error without caching empty set!
    const takenUniques = new Set();
    let uniqueCacheLoaded = false;
    const ensureTakenUniques = async () => {
      if (uniqueCacheLoaded) return;
      const { data: ownedUniques, error: uniqErr } = await supabase
        .from('user_pet_items')
        .select('item_id')
        .eq('is_unique', true)
        .in('item_id', [...MYTHIC_UNIQUE_ITEM_IDS]);
      if (uniqErr) {
        throw new Error(`Unique ownership lookup failed: ${uniqErr.message}`);
      }
      for (const r of ownedUniques || []) takenUniques.add(r.item_id);
      uniqueCacheLoaded = true;
    };

    // [RT2-09] Checked ensureTakenUniqueDomains: throws on DB error without caching empty set!
    const takenUniqueDomains = {
      domain: new Set(),
      sense: new Set(),
      realm: new Set(),
    };
    let uniqueDomainCacheLoaded = false;
    const allUniqueDomainIds = [
      ...MYTHIC_UNIQUE_DOMAIN_IDS,
      ...MYTHIC_UNIQUE_SENSE_IDS,
      ...MYTHIC_UNIQUE_REALM_IDS,
    ];
    const ensureTakenUniqueDomains = async () => {
      if (uniqueDomainCacheLoaded) return;
      const { data: ownedUniqueDoms, error: domUniqErr } = await supabase
        .from('user_domains')
        .select('entity_kind, entity_id')
        .eq('is_unique', true)
        .in('entity_id', allUniqueDomainIds);
      if (domUniqErr) {
        throw new Error(`Unique domain ownership lookup failed: ${domUniqErr.message}`);
      }
      for (const r of ownedUniqueDoms || []) {
        const k = r?.entity_kind;
        if (k && takenUniqueDomains[k]) {
          takenUniqueDomains[k].add(r.entity_id);
        } else if (r?.entity_id) {
          if (MYTHIC_UNIQUE_DOMAIN_IDS.has(r.entity_id)) takenUniqueDomains.domain.add(r.entity_id);
          if (MYTHIC_UNIQUE_SENSE_IDS.has(r.entity_id)) takenUniqueDomains.sense.add(r.entity_id);
          if (MYTHIC_UNIQUE_REALM_IDS.has(r.entity_id)) takenUniqueDomains.realm.add(r.entity_id);
        }
      }
      uniqueDomainCacheLoaded = true;
    };

    // 4. Execute rolls with live R1-R5 + Fate Point + PA A tracking & ACID commits!
    let currentPity = Number(user.signature_pity || 0);
    let currentFatePoints = Math.max(0, Math.min(1, Number(user.signature_fate_points || 0)));
    let persistedPity = currentPity;
    let persistedFatePoints = currentFatePoints;
    let userHasPityCol = user.signature_pity !== undefined && user.signature_pity !== null;
    let userHasFateCol = user.signature_fate_points !== undefined && user.signature_fate_points !== null;

    const results = [];
    let rollsExecuted = 0;
    let stoppedEarly = false;
    let cuuCucDrops = 0;
    let touchedUniqueDrop = false;

    try {
      for (let i = 1; i <= count; i += 1) {
        rollsExecuted = i;
        const nextPity = currentPity + 1;
        const rolled = rollSingleSignatureTier(rng, nextPity);
        const rolledGrade = rollDefaultEnchantGrade(rng);

        if (rolled.tier === 'cuu_cuc') {
          const livePool = computeSignatureWishlistPool(wishlistPet, refineByItemId, ownedPetTypes);
          const isNearPityGuarantee = nextPity >= SIGNATURE_SOFT_GUARANTEE_PITY;
          const isFateGuarantee = currentFatePoints >= 1;

          let pickedSig = null;
          let fateConsumed = false;
          let nextFatePoints = currentFatePoints;

          if (isNearPityGuarantee) {
            // [RT2-07 PA A] Near-Pity (8,500..9,580): guaranteed Wishlist & PRESERVES fate_points = 1!
            pickedSig = pickWeightedSignatureRelic(livePool.wishlistCandidates, refineByItemId, rng)
              || pickWeightedSignatureRelic(livePool.offTargetCandidates, refineByItemId, rng);
            fateConsumed = false;
            nextFatePoints = currentFatePoints;
          } else if (isFateGuarantee) {
            // Early drop (< 8,500) with Ấn Định Mệnh = 1: guaranteed Wishlist & consumes 1 -> 0
            pickedSig = pickWeightedSignatureRelic(livePool.wishlistCandidates, refineByItemId, rng)
              || pickWeightedSignatureRelic(livePool.offTargetCandidates, refineByItemId, rng);
            fateConsumed = true;
            nextFatePoints = 0;
          } else {
            // Early drop (< 8,500) with fate_points = 0: 40% Wishlist / 60% Off-Target (117-all-R5 fallback -> Wishlist)
            const branchRoll = clampRngUnit(rng());
            const wantWishlist = branchRoll < SIGNATURE_EARLY_WISHLIST_CHANCE || livePool.offTargetCandidates.length === 0;
            pickedSig = wantWishlist
              ? (pickWeightedSignatureRelic(livePool.wishlistCandidates, refineByItemId, rng)
                || pickWeightedSignatureRelic(livePool.offTargetCandidates, refineByItemId, rng))
              : (pickWeightedSignatureRelic(livePool.offTargetCandidates, refineByItemId, rng)
                || pickWeightedSignatureRelic(livePool.wishlistCandidates, refineByItemId, rng));
          }

          if (!pickedSig) {
            throw new Error('NO_SUBMAX_SIGNATURE_RELIC_AVAILABLE');
          }

          // Compute isWishlistDrop AFTER picking (including fallback so 117-all-R5 NEVER wrongly grants fate=1!)
          const isWishlistDrop = pickedSig.signature_pet_type === wishlistPet;
          if (!isNearPityGuarantee && !isFateGuarantee) {
            nextFatePoints = isWishlistDrop ? 0 : 1;
          } else if (!isWishlistDrop) {
            nextFatePoints = 1;
          }

          // Pass persistedPity/persistedFatePoints directly (NO blind pre-drop users.update!) so cross-node CAS stays airtight!
          const dropRes = await claimSignatureDropAtomic({
            cleanId,
            itemMeta: pickedSig,
            rolledGrade,
            expectedPity: persistedPity,
            expectedFate: persistedFatePoints,
            nextPity: 0,
            nextFate: nextFatePoints,
            userHasPityCol,
            userHasFateCol,
          });

          // Live-mutate ALL state immediately for subsequent rolls inside the same 10x!
          refineByItemId.set(pickedSig.item_id, dropRes.toRefine);
          currentPity = 0;
          currentFatePoints = nextFatePoints;
          persistedPity = 0;
          persistedFatePoints = nextFatePoints;
          userHasPityCol = true;
          userHasFateCol = true;
          cuuCucDrops += 1;

          const isSigDomainDrop = Boolean(pickedSig.is_signature_domain);
          results.push({
            roll_index: i,
            kind: isSigDomainDrop ? 'signature_domain' : 'signature_relic',
            is_signature_domain: isSigDomainDrop,
            storage_table: isSigDomainDrop ? 'user_domains' : 'user_pet_items',
            entity_kind: isSigDomainDrop ? (pickedSig.entity_kind || pickedSig.item_type) : null,
            entity_id: isSigDomainDrop ? pickedSig.item_id : null,
            item_id: pickedSig.item_id,
            name: pickedSig.item_name,
            slot: pickedSig.item_type,
            owner_pet_id: pickedSig.signature_pet_type,
            owner_pet_name: pickedSig.owner_pet_name,
            rarity: 'Cứu Cực',
            rarity_key: 'cuu_cuc',
            signature_stage: 1,
            from_refine: dropRes.fromRefine,
            to_refine: dropRes.toRefine,
            signature_refine: dropRes.toRefine,
            is_wishlist_drop: isWishlistDrop,
            fate_consumed: fateConsumed,
            fate_points_after: currentFatePoints,
            near_pity_triggered: isNearPityGuarantee,
            enchant_grade: dropRes.enchantGrade,
            grade_upgraded: dropRes.gradeUpgraded,
            pity_triggered: rolled.pityTriggered,
            emoji: itemEmoji(pickedSig.item_id, tierEmoji('cuu_cuc'), false, 1),
            grade_emoji: gradeEmoji(dropRes.enchantGrade),
          });

          // Mid-10x completion stop: stop immediately when Wishlist Pet reaches 3/3 R5 or 120/120 R5!
          const afterPool = computeSignatureWishlistPool(wishlistPet, refineByItemId, ownedPetTypes);
          if (count === 10 && (afterPool.isWishlistAllR5 || afterPool.isAllPublicMaxed) && i < 10) {
            stoppedEarly = true;
            break;
          }
          continue;
        }

        // 50/50 unified total-pool branch: [0, 0.50) = Pháp Bảo, [0.50, 1.00) = Lãnh Địa (Linh Vực / Thần Thức / Thần Cảnh)
        const wantDomain = clampRngUnit(rng()) >= (1 - SIGNATURE_STANDARD_DOMAIN_SHARE);

        if (wantDomain) {
          let entityKind = pickSignatureDomainKind(rng);
          let kindBuckets = domainsByKindAndRarity[entityKind] || domainsByKindAndRarity.domain;
          let tierPool = kindBuckets[rolled.tier] || kindBuckets.common;

          if (rolled.tier === 'unique_mythic') {
            await ensureTakenUniqueDomains();
            const availUniq = kindBuckets.unique_mythic.filter((d) => !takenUniqueDomains[entityKind].has(d.id));
            if (availUniq.length > 0) {
              tierPool = availUniq;
            } else {
              // Cross-kind fallback across domain / sense / realm before falling back to standard mythic
              const altKinds = [];
              for (const altKind of ['domain', 'sense', 'realm']) {
                if (altKind === entityKind) continue;
                const altAvail = (domainsByKindAndRarity[altKind]?.unique_mythic || [])
                  .filter((d) => !takenUniqueDomains[altKind].has(d.id));
                if (altAvail.length > 0) altKinds.push({ kind: altKind, avail: altAvail });
              }
              if (altKinds.length > 0) {
                const chosenAlt = altKinds[Math.floor(clampRngUnit(rng()) * altKinds.length)];
                entityKind = chosenAlt.kind;
                kindBuckets = domainsByKindAndRarity[entityKind];
                tierPool = chosenAlt.avail;
              } else {
                tierPool = kindBuckets.mythic;
              }
            }
          }

          if (!tierPool || tierPool.length === 0) tierPool = kindBuckets.common;
          let pickedDom = tierPool[Math.floor(clampRngUnit(rng()) * tierPool.length)];
          if (pickedDom.is_unique) takenUniqueDomains[entityKind].add(pickedDom.id);

          let domGrantRes;
          try {
            domGrantRes = await grantOrUpgradeStandardDomainRow(cleanId, entityKind, pickedDom);
          } catch (insErr) {
            const fallbackMythic = kindBuckets.mythic || [];
            if (pickedDom.is_unique && isUniqueConflictError(insErr) && fallbackMythic.length > 0) {
              takenUniqueDomains[entityKind].add(pickedDom.id);
              pickedDom = fallbackMythic[Math.floor(clampRngUnit(rng()) * fallbackMythic.length)];
              domGrantRes = await grantOrUpgradeStandardDomainRow(cleanId, entityKind, pickedDom);
            } else {
              throw insErr;
            }
          }

          if (pickedDom.is_unique) touchedUniqueDrop = true;
          currentPity = nextPity;
          const domIcon = entityKind === 'domain'
            ? domainEmoji(pickedDom.id, tierEmoji(pickedDom.rarity_key))
            : entityKind === 'sense'
              ? senseEmoji(pickedDom.id, tierEmoji(pickedDom.rarity_key))
              : realmEmojiById(pickedDom.id, tierEmoji(pickedDom.rarity_key));

          results.push({
            roll_index: i,
            kind: 'domain',
            storage_table: 'user_domains',
            entity_kind: entityKind,
            entity_id: pickedDom.id,
            item_id: pickedDom.id,
            name: pickedDom.name,
            slot: entityKind,
            slot_label: SIGNATURE_DOMAIN_KIND_LABELS[entityKind] || 'Lãnh Địa',
            rarity: pickedDom.rarity,
            rarity_key: pickedDom.rarity_key,
            is_unique: Boolean(pickedDom.is_unique),
            quantity: domGrantRes?.quantity || 1,
            pity_triggered: false,
            emoji: domIcon,
            grade_emoji: '',
          });
          continue;
        }

        let tierPool = poolByRarity[rolled.tier] || poolByRarity.common;
        if (rolled.tier === 'unique_mythic') {
          await ensureTakenUniques();
          const availUniq = poolByRarity.unique_mythic.filter((it) => !takenUniques.has(it.item_id));
          tierPool = availUniq.length > 0 ? availUniq : poolByRarity.mythic;
        }
        if (!tierPool || tierPool.length === 0) tierPool = poolByRarity.common;
        let picked = tierPool[Math.floor(clampRngUnit(rng()) * tierPool.length)];
        if (picked.is_unique) takenUniques.add(picked.item_id);
        try {
          await grantOrUpgradeItemRow(cleanId, picked, rolledGrade, false);
        } catch (insErr) {
          // Concurrent unique conflict (Postgres 23505): fall back cleanly to standard mythic pool
          if (picked.is_unique && isUniqueConflictError(insErr) && poolByRarity.mythic.length > 0) {
            takenUniques.add(picked.item_id);
            picked = poolByRarity.mythic[Math.floor(clampRngUnit(rng()) * poolByRarity.mythic.length)];
            await grantOrUpgradeItemRow(cleanId, picked, rolledGrade, false);
          } else {
            throw insErr;
          }
        }
        if (picked.is_unique) touchedUniqueDrop = true;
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
      let pitySyncError = null;
      if (results.length === 0) {
        if (spentTickets > 0) await adjustUserSignatureTicketsAtomic(cleanId, spentTickets, { client: supabase }).catch(() => {});
        if (spentLt > 0) await adjustUserLinhThachAtomic(cleanId, spentLt, { client: supabase }).catch(() => {});
        partialRefundTickets = spentTickets;
        partialRefundLt = spentLt;
      } else {
        // Persist pity & fate_points for already-committed rolls, checking { error }!
        // Skip overwriting if err.code === 'PITY_STATE_CONFLICT' so we NEVER clobber a concurrent node's state!
        if ((currentPity !== persistedPity || currentFatePoints !== persistedFatePoints) && err?.code !== 'PITY_STATE_CONFLICT') {
          try {
            const { error: catchPityErr } = await supabase
              .from('users')
              .update({
                signature_pity: currentPity,
                signature_fate_points: currentFatePoints,
                updated_at: new Date().toISOString(),
              })
              .eq('user_id', cleanId);
            if (catchPityErr) {
              pitySyncError = catchPityErr.message;
            } else {
              persistedPity = currentPity;
              persistedFatePoints = currentFatePoints;
            }
          } catch (syncEx) {
            pitySyncError = syncEx.message;
          }
        }
        // Refund ONLY unexecuted rolls (10 - results.length) — NEVER refund committed rolls!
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
        if (touchedUniqueDrop) {
          try {
            invalidateUniqueOwnersMapCache();
          } catch {
            // ignore
          }
        }
      }
      return {
        success: false,
        status: 500,
        error: 'SIGNATURE_ROLL_FAILED',
        partial_rolls_committed: results.length,
        signature_pity: currentPity,
        signature_fate_points: currentFatePoints,
        pity_sync_error: pitySyncError,
        refunded_tickets: partialRefundTickets,
        refunded_lt: partialRefundLt,
        results,
        message: `Lỗi khi quay Đài Quay Trấn: ${err.message}`,
      };
    }

    // 5. Mid-10x pro-rata unused refund if Wishlist Pet hit 3/3 R5 (or 120/120 R5) early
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

    if (currentPity !== persistedPity || currentFatePoints !== persistedFatePoints) {
      const { error: pityUpdateErr } = await supabase
        .from('users')
        .update({
          signature_pity: currentPity,
          signature_fate_points: currentFatePoints,
          updated_at: new Date().toISOString(),
        })
        .eq('user_id', cleanId);
      if (pityUpdateErr) {
        console.error('[SignatureRelicService] Failed to update signature_pity:', pityUpdateErr.message);
        return {
          success: false,
          status: 500,
          error: 'SIGNATURE_PITY_UPDATE_FAILED',
          partial_rolls_committed: results.length,
          signature_pity: currentPity,
          signature_fate_points: currentFatePoints,
          results,
          message: `Lỗi lưu chỉ số Bảo Hiểm Đài Quay Trấn: ${pityUpdateErr.message}`,
        };
      }
    }

    try {
      await invalidateInventoryCache(cleanId);
    } catch {
      // best-effort cache invalidation
    }
    if (touchedUniqueDrop) {
      try {
        invalidateUniqueOwnersMapCache();
      } catch {
        // best-effort cache invalidation
      }
    }

    const finalPool = computeSignatureWishlistPool(wishlistPet, refineByItemId, ownedPetTypes);
    const netSpentTickets = spentTickets - refundedTickets;
    const netSpentLt = spentLt - refundedLt;

    const formatResultLine = (r) => {
      if (r.kind === 'signature_relic' || r.kind === 'signature_domain') {
        const refTag = r.from_refine > 0 ? `R${r.from_refine} → R${r.to_refine}` : 'MỚI (R1)';
        const wishTag = r.is_wishlist_drop ? 'ĐÚNG TÂM NGUYỆN' : 'LỆCH BỂ (+1 Ấn Định Mệnh)';
        const pityTag = r.pity_triggered
          ? ' • BẢO HIỂM 9.580'
          : (r.near_pity_triggered ? ' • BẢO HIỂM CẬN TRẦN 8.500+' : '');
        return `• ${r.emoji} ${r.grade_emoji} **${r.name}** *(${r.rarity} • ${refTag} • ${wishTag}${pityTag})*`;
      }
      if (r.kind === 'domain') {
        const uniqTag = r.is_unique ? ' • ĐỘC NHẤT' : '';
        return `• ${r.emoji} **${r.name}** *(${r.slot_label || 'Lãnh Địa'} • ${r.rarity}${uniqTag})*`;
      }
      const uniqTag = r.is_unique ? ' • ĐỘC NHẤT' : '';
      return `• ${r.emoji} ${r.grade_emoji} **${r.name}** *(${r.rarity}${uniqTag})*`;
    };

    const summaryLines = [
      `${tierEmoji('cuu_cuc')} **KẾT QUẢ ĐÀI QUAY TRẤN (${rollsExecuted}/${count} LƯỢT)**`,
      ...results.map(formatResultLine),
      ...(stoppedEarly
        ? [
            refundedTickets > 0 || refundedLt > 0
              ? `• ${uiEm('ui_sparkle')} **Pet Tâm Nguyện đã đạt 3/3 R5 MAX ở lượt ${rollsExecuted}/10** — đã dừng ngay và hoàn trả **${refundedTickets > 0 ? `+${refundedTickets} Vé` : `+${refundedLt.toLocaleString('vi-VN')} LT`}**!`
              : `• ${uiEm('ui_sparkle')} **Pet Tâm Nguyện đã đạt 3/3 R5 MAX ở lượt ${rollsExecuted}/10** — đã dừng ngay!`,
          ]
        : []),
      `• **Pity hiện tại:** \`${currentPity.toLocaleString('vi-VN')} / ${SIGNATURE_HARD_PITY.toLocaleString('vi-VN')}\` • **Ấn Định Mệnh:** \`${currentFatePoints}/1\` • **Tâm Nguyện còn lại (< R5):** **${finalPool.wishlistCandidates.length}/3**`,
    ];

    return {
      success: true,
      paid_with: paidWith,
      requested_count: count,
      rolls_executed: rollsExecuted,
      stopped_early: stoppedEarly,
      cuu_cuc_drops: cuuCucDrops,
      wishlist_pet_type: wishlistPet,
      spent_tickets: netSpentTickets,
      spent_lt: netSpentLt,
      refunded_tickets: refundedTickets,
      refunded_lt: refundedLt,
      signature_tickets: balanceTickets,
      linh_thach: balanceLt,
      signature_pity: currentPity,
      signature_fate_points: currentFatePoints,
      is_wishlist_all_r5: finalPool.isWishlistAllR5,
      is_all_public_maxed: finalPool.isAllPublicMaxed,
      total_public_maxed_count: finalPool.totalPublicMaxedCount,
      remaining_eligible_count: finalPool.wishlistCandidates.length,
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

  const relicMeta = UNIFIED_SIGNATURE_BY_ID[itemId];
  if (!relicMeta) {
    return { success: false, status: 404, error: 'NOT_A_SIGNATURE_RELIC', message: `\`${itemId}\` không phải Trấn Bảo / Huyết Vực Cứu Cực.` };
  }
  const isSigDomain = Boolean(relicMeta.is_signature_domain);

  return withGlobalUserLock(cleanId, async () => {
    const [{ user, pets, items }, busyExp] = await Promise.all([
      fetchUserSignatureState(cleanId),
      getBusyExplorerAssetsForSignature(cleanId),
    ]);
    if (!user) return { success: false, status: 404, error: 'USER_NOT_FOUND', message: 'Chưa có hồ sơ người chơi.' };

    const ownedItem = items.find((it) => String(it.item_id || it.entity_id || '').toLowerCase() === itemId);
    if (!ownedItem) {
      return { success: false, status: 404, error: 'SIGNATURE_RELIC_NOT_OWNED', message: `Bạn chưa sở hữu **${relicMeta.item_name}**.` };
    }

    // [RT3-07] Block awakening BEFORE deducting TT if this relic/domain is currently locked on an active /explorer expedition!
    const busySet = isSigDomain ? busyExp?.busyDomainIds : busyExp?.busyEquipIds;
    if (
      busyExp?.isExploring
      && busySet
      && (busySet.has(itemId) || (ownedItem.id != null && busySet.has(String(ownedItem.id))))
    ) {
      return {
        success: false,
        status: 400,
        error: 'ITEM_BUSY_EXPLORING',
        message: `${uiEm('ui_lock')} **${relicMeta.item_name}** đang đi Khám Phá (\`/explorer\`) — hãy hoàn thành chuyến khám phá trước khi Thức Tỉnh!`,
      };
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
    const ltFee = SIGNATURE_AWAKEN_LT_FEES[nextStage];
    const curLt = Number(user.linh_thach || 0);
    const curTt = Number(user.red_gold_crystals || 0);
    if (curLt < ltFee) {
      return {
        success: false,
        status: 400,
        error: 'INSUFFICIENT_LINH_THACH',
        required_lt: ltFee,
        required_tt: ttFee,
        linh_thach: curLt,
        red_gold_crystals: curTt,
        message: `Cần **${ltFee.toLocaleString('vi-VN')} LT** ${em('su_linhthach')} *(và **${ttFee} TT** ${em('red_gold_crystal')})* để thức tỉnh **${relicMeta.item_name}** lên **Dạng ${nextStage}** *(hiện có: **${curLt.toLocaleString('vi-VN')} LT** • **${curTt} TT**)*.`,
      };
    }
    if (curTt < ttFee) {
      return {
        success: false,
        status: 400,
        error: 'INSUFFICIENT_CRYSTALS',
        required_lt: ltFee,
        required_tt: ttFee,
        linh_thach: curLt,
        red_gold_crystals: curTt,
        message: `Cần **${ttFee} TT** ${em('red_gold_crystal')} *(và **${ltFee.toLocaleString('vi-VN')} LT** ${em('su_linhthach')})* để thức tỉnh **${relicMeta.item_name}** lên **Dạng ${nextStage}** *(hiện có: **${curTt} TT** • **${curLt.toLocaleString('vi-VN')} LT**)*.`,
      };
    }

    const ltRes = await adjustUserLinhThachAtomic(cleanId, -ltFee, { client: supabase });
    if (!ltRes.ok) {
      return {
        success: false,
        status: 400,
        error: ltRes.error || 'INSUFFICIENT_LINH_THACH',
        required_lt: ltFee,
        required_tt: ttFee,
        linh_thach: curLt,
        red_gold_crystals: curTt,
        message: `Cần **${ltFee.toLocaleString('vi-VN')} LT** ${em('su_linhthach')} *(và **${ttFee} TT** ${em('red_gold_crystal')})* để thức tỉnh **${relicMeta.item_name}** lên **Dạng ${nextStage}** *(hiện có: **${curLt.toLocaleString('vi-VN')} LT**)*.`,
      };
    }

    const ttRes = await adjustUserRedGoldCrystalsAtomic(cleanId, -ttFee, { client: supabase });
    if (!ttRes.ok) {
      await adjustUserLinhThachAtomic(cleanId, ltFee, { client: supabase }).catch(() => {});
      return {
        success: false,
        status: 400,
        error: ttRes.error || 'INSUFFICIENT_CRYSTALS',
        required_lt: ltFee,
        required_tt: ttFee,
        linh_thach: curLt,
        red_gold_crystals: curTt,
        message: `Cần **${ttFee} TT** ${em('red_gold_crystal')} *(và **${ltFee.toLocaleString('vi-VN')} LT** ${em('su_linhthach')})* để thức tỉnh **${relicMeta.item_name}** lên **Dạng ${nextStage}** *(hiện có: **${curTt} TT**)*.`,
      };
    }

    // [RT2-06] Optimistic CAS on signature_stage so concurrent multi-node awakenings NEVER double-charge LT/TT!
    const targetTable = isSigDomain ? 'user_domains' : 'user_pet_items';
    let updQuery = supabase
      .from(targetTable)
      .update({
        signature_stage: nextStage,
        ...(isSigDomain ? { updated_at: new Date().toISOString() } : {}),
      })
      .eq('id', ownedItem.id)
      .eq('signature_stage', currentStage);
    if (typeof updQuery.select === 'function') {
      updQuery = updQuery.select('id, signature_stage, signature_refine');
    }
    const { data: updatedRows, error: updErr } = await updQuery;
    if (updErr || (Array.isArray(updatedRows) && updatedRows.length === 0)) {
      await Promise.all([
        adjustUserRedGoldCrystalsAtomic(cleanId, ttFee, { client: supabase }).catch(() => {}),
        adjustUserLinhThachAtomic(cleanId, ltFee, { client: supabase }).catch(() => {}),
      ]);
      if (!updErr) {
        return {
          success: false,
          status: 409,
          error: 'CONCURRENT_AWAKEN_CONFLICT',
          message: 'Trấn Bảo vừa được thức tỉnh ở tiến trình khác — đã hoàn trả LT & TT an toàn.',
        };
      }
      return { success: false, status: 500, error: 'AWAKEN_UPDATE_FAILED', message: 'Lỗi cập nhật trạng thái thức tỉnh Trấn Bảo, đã hoàn trả LT & TT.' };
    }

    try {
      await invalidateInventoryCache(cleanId);
    } catch {
      // best-effort cache invalidation
    }

    // [RT2-10] Pass currentRefine into getSignatureRelicStageStats so R2-R5 stats display accurately!
    const currentRefine = normalizeSignatureRefine(
      updatedRows?.[0]?.signature_refine ?? ownedItem.signature_refine ?? 1,
    );
    const nextStats = getSignatureRelicStageStats(relicMeta, nextStage, false, currentRefine);
    const unlockedUlt = getSignatureRelicUltimateForStage(itemId, nextStage, false);
    const unlockedGenesis = nextStage >= 3 ? getSignatureRelicGenesisForStage(itemId, nextStage, false) : null;
    const stageCfg = SIGNATURE_STAGE_CONFIG[nextStage];
    const refCfg = SIGNATURE_REFINEMENT_CONFIG[currentRefine];

    const nextLtBalance = Number(ltRes.newBalance ?? Math.max(0, curLt - ltFee));
    const nextTtBalance = Number(ttRes.newBalance ?? Math.max(0, curTt - ttFee));
    const lines = [
      `${tierEmoji('cuu_cuc')} **THỨC TỈNH TRẤN BẢO THÀNH CÔNG!**`,
      `• **Trấn Bảo:** **${relicMeta.item_name}** (\`Dạng ${currentStage} → Dạng ${nextStage}\` • **${stageCfg.label}** • **${refCfg.code}**)`,
      `• **Tiêu hao:** **-${ltFee.toLocaleString('vi-VN')} LT** ${em('su_linhthach')} & **-${ttFee} TT** ${em('red_gold_crystal')} *(còn **${nextLtBalance.toLocaleString('vi-VN')} LT** • **${nextTtBalance} TT**)*`,
      `• **Chỉ số mới (${refCfg.code}):** ATK +${nextStats.bonus_atk} • DEF +${nextStats.bonus_def} • SPD +${nextStats.bonus_spd}${nextStats.bonus_hp ? ` • HP +${nextStats.bonus_hp.toLocaleString('vi-VN')}` : ''}${nextStats.bonus_crit ? ` • CRIT +${nextStats.bonus_crit}%` : ''}`,
      ...(unlockedUlt ? [`• **Tuyệt Kỹ Trấn Bảo:** **${unlockedUlt.name}** — *${unlockedUlt.description}*`] : []),
      ...(unlockedGenesis ? [`• **Thần Kỹ Sáng Thế (Dạng 3):** **${unlockedGenesis.name}** — *${unlockedGenesis.desc}*`] : []),
    ];

    return {
      success: true,
      item_id: itemId,
      item_name: relicMeta.item_name,
      is_signature_domain: isSigDomain,
      storage_table: isSigDomain ? 'user_domains' : 'user_pet_items',
      owner_pet_id: relicMeta.signature_pet_type,
      from_stage: currentStage,
      to_stage: nextStage,
      signature_refine: currentRefine,
      stage_label: stageCfg.label,
      asset_path: getSignatureRelicAssetPath(itemId, nextStage),
      spent_lt: ltFee,
      linh_thach: nextLtBalance,
      spent_tt: ttFee,
      red_gold_crystals: nextTtBalance,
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
  let items = ALL_UNIFIED_SIGNATURE_ITEMS;
  if (ownerPetId) items = items.filter((r) => r.signature_pet_type === ownerPetId);
  if (['weapon', 'gem', 'soul', 'domain', 'sense', 'realm'].includes(slot)) {
    items = items.filter((r) => r.item_type === slot || r.entity_kind === slot);
  }

  const stdPools = buildSignatureStandardPools();

  return {
    success: true,
    total: items.length,
    public_total: PUBLIC_UNIFIED_SIGNATURE_ITEMS.length,
    fuyumi_exclusive_total: ALL_UNIFIED_SIGNATURE_ITEMS.length - PUBLIC_UNIFIED_SIGNATURE_ITEMS.length,
    public_wish_pet_count: PUBLIC_UNIFIED_SIGNATURE_OWNER_PET_IDS.size,
    unified_pool_summary: stdPools.counts,
    stages: SIGNATURE_STAGE_CONFIG,
    refinement: SIGNATURE_REFINEMENT_CONFIG,
    off_owner_label: SIGNATURE_OFF_OWNER_LABEL,
    rates: SIGNATURE_RATES,
    hard_pity: SIGNATURE_HARD_PITY,
    soft_guarantee_pity: SIGNATURE_SOFT_GUARANTEE_PITY,
    early_wishlist_chance: SIGNATURE_EARLY_WISHLIST_CHANCE,
    drop_weights: SIGNATURE_DROP_WEIGHTS,
    items: items.map((r) => ({
      item_id: r.item_id,
      item_name: r.item_name,
      slot: r.item_type,
      is_signature_domain: Boolean(r.is_signature_domain),
      storage_table: r.is_signature_domain ? 'user_domains' : 'user_pet_items',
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
        1: getSignatureRelicStageStats(r, 1, false, 1),
        2: getSignatureRelicStageStats(r, 2, false, 1),
        3: getSignatureRelicStageStats(r, 3, false, 1),
      },
      ultimate_s2: getSignatureRelicUltimateForStage(r.item_id, 2, false),
      ultimate_s3: getSignatureRelicUltimateForStage(r.item_id, 3, false),
      genesis_s3: getSignatureRelicGenesisForStage(r.item_id, 3, false),
    })),
  };
}
