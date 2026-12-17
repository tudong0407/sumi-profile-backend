/**
 * src/services/farmService.js
 * Hệ thống Nuôi Trồng Thời Gian Thực (/farm) & Đổi Quà Nông Sản (/exchange) cho SuMi Family v1.3.
 */

import { supabase as _supabase } from '../config/supabase.js';
let supabase = _supabase;
export function __setSupabaseMockForFarm(mockClient) {
  supabase = mockClient === undefined ? _supabase : mockClient;
}
let roleBuffLoaderForFarm = null;
export function __setRoleBuffLoaderForFarm(loader) {
  roleBuffLoaderForFarm = typeof loader === 'function' ? loader : null;
}
import { tryGrantResetCardDrop, RESET_CARD_NAMES } from '../data/v23ResetDropCatalog.js';
import { withGlobalUserLock, parsePositiveSafeInt } from '../utils/userMutex.js';
import {
  adjustUserLinhThachAtomic,
  adjustUserFarmEssenceAtomic,
  adjustInventoryQtyAtomic,
} from '../utils/atomicLedger.js';
import {
  FARM_SEEDS,
  FARM_SEED_BY_ID,
  EXCHANGE_ITEMS,
  EXCHANGE_ITEM_BY_ID,
  ROLE_FARM_LT_CAP_PCT,
} from '../data/catalog.js';
import { em, farmEmoji, uiEm } from '../config/emojiHelper.js';
import {
  ensureUserInitialized,
  ensureUserInitializedWithClient,
  getUserActiveRoleBuffTotals,
} from './profileService.js';
import { addInventoryItem, trackQuestActivity, getVnDateKey } from './questService.js';
import { claimNextAlchemyDmNotification, runAlchemyAutoProtect } from './alchemyService.js';
import { invalidateInventoryCache } from './inventoryService.js';
import { computeBondBuffsForTier } from '../data/v18PetBondCatalog.js';
import { getActivePetBondBuffs, applyAllSourceLtBonus, rollPetCompanionReward } from './petBondService.js';
import { PET_BY_TYPE } from '../data/catalog.js';
import { getRuntimeConfig } from './runtimeConfigService.js';

function resolveRuntimeAutoFarmChancePct(tier = 0, petType = null, isEvolved = false) {
  const baseBuffs = computeBondBuffsForTier(tier, petType, isEvolved);
  const t = Math.max(0, Math.min(10, Math.floor(Number(tier) || 0)));
  if (t < 5) return 0;
  const meta = PET_BY_TYPE[String(petType || '')] || {};
  const evolved = Boolean(isEvolved);
  const isFuyumi = petType === 'cuu_vi_hong_ho' || Boolean(meta.is_exclusive_fuyumi);
  const effectiveTier = t >= 10 && (evolved || isFuyumi) ? 10 : Math.min(9, t);
  const tiersMap = getRuntimeConfig('farm_bond').bondAutoFarmTiers;
  const rawProb = tiersMap?.[effectiveTier] ?? tiersMap?.[String(effectiveTier)];
  if (rawProb !== undefined && rawProb !== null) {
    return Number((Number(rawProb) * 100).toFixed(2));
  }
  return Number(baseBuffs.autoFarmChancePct || 0);
}

export function getPetCareCycleKey(row) {
  return `care:${row?.last_cared_at || row?.planted_at || ''}`;
}

export function evaluatePetFarmAutoHarvestCycle({ tier = 0, isEvolved = false, petType = null, rolledAlready = false, rng = Math.random } = {}) {
  const chancePct = resolveRuntimeAutoFarmChancePct(tier, petType, isEvolved);
  if (rolledAlready || chancePct <= 0) {
    return { rolled: !rolledAlready, success: false, chancePct };
  }
  const hit = chancePct >= 100 || (rng() * 100 < chancePct);
  return { rolled: true, success: hit, chancePct };
}

export function planPetFarmAutoCycle({
  plots = [],
  tier = 0,
  isEvolved = false,
  petType = null,
  hasActiveAutoCard = false,
  now = new Date(),
  careRng = Math.random,
  harvestRng = Math.random,
} = {}) {
  if (hasActiveAutoCard) {
    return { active: false, reason: 'AUTO_CARD_ACTIVE', dueUnrolled: [], readyUnrolled: [], careChancePct: 0, careSuccess: false, harvestChancePct: 0, harvestSuccess: false };
  }
  const chancePct = resolveRuntimeAutoFarmChancePct(tier, petType, isEvolved);
  if (chancePct <= 0) {
    return { active: false, reason: 'TIER_TOO_LOW', dueUnrolled: [], readyUnrolled: [], careChancePct: 0, careSuccess: false, harvestChancePct: 0, harvestSuccess: false };
  }

  const snaps = plots.map((p) => (typeof p.computed_status === 'string' ? p : computePlotSnapshot(p, now)));
  const dueUnrolled = snaps.filter((p) => p.needs_care && p.pet_auto_rolled_cycle !== getPetCareCycleKey(p));
  const readyUnrolled = snaps.filter((p) => p.computed_status === 'ready' && p.seed && p.mature_at_iso && p.pet_auto_rolled_cycle !== p.mature_at_iso);

  const careRoll = dueUnrolled.length > 0
    ? evaluatePetFarmAutoHarvestCycle({ tier, isEvolved, petType, rolledAlready: false, rng: careRng })
    : { rolled: false, success: false, chancePct };

  const harvestRoll = readyUnrolled.length > 0
    ? evaluatePetFarmAutoHarvestCycle({ tier, isEvolved, petType, rolledAlready: false, rng: harvestRng })
    : { rolled: false, success: false, chancePct };

  return {
    active: true,
    dueUnrolled,
    readyUnrolled,
    careChancePct: careRoll.chancePct,
    careSuccess: careRoll.success,
    harvestChancePct: harvestRoll.chancePct,
    harvestSuccess: harvestRoll.success,
  };
}

const MAX_FARM_SLOTS = 8;
const DEFAULT_FARM_SLOTS = 4;
export const FARM_CARE_SPEEDUP_MS = 30 * 60000; // Rút ngắn 30 phút thời gian chín mỗi lần tưới/cho ăn đúng giờ (công bố Ver 1.7)
export const FARM_PROTECT_EXTENSION_MS = 2 * 3600000;
export const FARM_PROTECT_TRIGGER_WINDOW_MS = 5 * 60000;
export const FARM_AUTO_CARD_DURATION_MS = 24 * 3600000;
export const FARM_GROWTH_MED_REDUCTION_RATE = 0.25;
export const FARM_YIELD_STARCH_BONUS_RATE = 0.30;

const SLOT_TYPES_BY_INDEX = {
  1: 'linh_dien',
  2: 'linh_dien',
  3: 'linh_cac',
  4: 'linh_cac',
  5: 'linh_dien',
  6: 'linh_cac',
  7: 'linh_dien',
  8: 'linh_cac',
};

async function withFarmLock(userId, fn) {
  return withGlobalUserLock(userId || 'global', fn);
}

function sanitizeUserId(id) {
  if (!id) return null;
  const s = String(id).trim();
  return /^[0-9]{15,22}$/.test(s) ? s : null;
}

function formatDurationHm(ms) {
  const totalMin = Math.max(1, Math.ceil(ms / 60000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h > 0 && m > 0) return `${h}g ${m}p`;
  if (h > 0) return `${h}g`;
  return `${m}p`;
}

function formatRemainShort(ms) {
  const mins = Math.max(1, Math.ceil(ms / 60000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h${m > 0 ? `${m}p` : ''}` : `${m}p`;
}

export function resolveSeedQuery(raw) {
  let s = String(raw || '').trim();
  if (!s) return null;
  const emojiM = s.match(/^<a?:([a-zA-Z0-9_]+):\d+>$/) || s.match(/^:([a-zA-Z0-9_]+):$/);
  if (emojiM) s = emojiM[1];
  const lower = s.toLowerCase().trim();
  if (!lower) return null;
  if (FARM_SEED_BY_ID[lower]) return FARM_SEED_BY_ID[lower];
  const clean = lower.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').trim();
  if (!clean) return null;
  return FARM_SEEDS.find((sd) => sd.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').includes(clean)) || null;
}

function computePlotTimings(row, seed, now) {
  const plantedMs = new Date(row.planted_at || now).getTime();
  const lastCaredMs = new Date(row.last_cared_at || row.planted_at || now).getTime();
  const careCount = Math.max(0, Number(row.care_count || 0));
  const careSpeedupMs = Number(getRuntimeConfig('farm_bond').careSpeedupMin ?? 30) * 60000;
  const matureMs = Math.max(plantedMs, plantedMs + seed.growth_hours * 3600000 - careCount * careSpeedupMs);
  const wiltDeadlineMs = lastCaredMs + seed.wilt_hours * 3600000;
  const careDueMs = lastCaredMs + seed.care_interval_hours * 3600000;
  return { plantedMs, lastCaredMs, careCount, matureMs, wiltDeadlineMs, careDueMs };
}

export function computePlotSnapshot(row, now) {
  const isCac = row.plot_type === 'linh_cac';
  const plotLabel = isCac ? 'Linh Các' : 'Linh Điền';
  if (!row.seed_id || row.status === 'empty') {
    const emptyDesc = isCac
      ? '**Đang Trống** — Sẵn sàng ấp trứng linh thú.'
      : '**Đang Trống** — Sẵn sàng gieo hạt giống.';
    return {
      ...row,
      plot_label: plotLabel,
      computed_status: 'empty',
      needs_care: false,
      summary: `Ô #${row.slot_index}: ${emptyDesc}`,
    };
  }

  const seed = FARM_SEED_BY_ID[row.seed_id];
  if (!seed) {
    return { ...row, plot_label: plotLabel, computed_status: 'empty', needs_care: false, summary: `Ô #${row.slot_index}: Trống` };
  }

  if (row.status === 'wilted') {
    return {
      ...row,
      seed,
      plot_label: plotLabel,
      computed_status: 'wilted',
      needs_care: false,
      summary: `Ô #${row.slot_index}: ${seed.icon} **${seed.name}** — **ĐÃ HÉO / BỎ ĐI** *(Bấm Dọn Ô Héo để dọn)*`,
    };
  }

  const nowMs = now.getTime();
  const { matureMs, wiltDeadlineMs, careDueMs } = computePlotTimings(row, seed, now);
  const matureIso = new Date(matureMs).toISOString();

  if (row.status === 'ready' || (nowMs >= matureMs && matureMs <= wiltDeadlineMs)) {
    return {
      ...row,
      seed,
      plot_label: plotLabel,
      computed_status: 'ready',
      mature_at_iso: matureIso,
      needs_care: false,
      summary: `Ô #${row.slot_index}: ${seed.icon} **${seed.name}** — **CHÍN MUỒI** *(Thu +${seed.reward_lt} LT & +${seed.reward_essence} ${farmEmoji('farm_essence')})*`,
    };
  }

  if (nowMs >= wiltDeadlineMs) {
    return {
      ...row,
      seed,
      plot_label: plotLabel,
      computed_status: 'wilted',
      needs_care: false,
      summary: `Ô #${row.slot_index}: ${seed.icon} **${seed.name}** — **ĐÃ HÉO / BỎ ĐI** *(Quá ${seed.wilt_hours}h chưa chăm sóc)*`,
    };
  }

  const needsCare = nowMs >= careDueMs;
  const remMatureTxt = formatDurationHm(Math.max(60000, matureMs - nowMs));
  const remWiltTxt = formatDurationHm(Math.max(60000, wiltDeadlineMs - nowMs));
  const careLabel = isCac ? 'ĐẾN GIỜ CHO ĂN!' : 'ĐẾN GIỜ TƯỚI NƯỚC!';
  const remCareTxt = needsCare ? careLabel : `Chăm sau ${formatDurationHm(careDueMs - nowMs)}`;

  return {
    ...row,
    seed,
    plot_label: plotLabel,
    computed_status: 'growing',
    needs_care: needsCare,
    summary: `Ô #${row.slot_index}: ${seed.icon} **${seed.name}** • Chín sau \`${remMatureTxt}\` • \`${remCareTxt}\` *(Héo sau ${remWiltTxt})*`,
  };
}

async function loadAndSyncPlots(cleanId, unlockedCount, now, db = supabase) {
  const maxSlots = Number(getRuntimeConfig('farm_bond').maxSlots ?? MAX_FARM_SLOTS);
  const cap = Math.max(DEFAULT_FARM_SLOTS, Math.min(maxSlots, Number(unlockedCount) || DEFAULT_FARM_SLOTS));
  const { data: existing } = await db
    .from('user_farm_plots')
    .select('*')
    .eq('user_id', cleanId)
    .order('slot_index', { ascending: true });

  const existingByIdx = new Map((existing || []).map((r) => [r.slot_index, r]));
  const missing = [];
  for (let i = 1; i <= cap; i += 1) {
    if (!existingByIdx.has(i)) {
      missing.push({
        user_id: cleanId,
        slot_index: i,
        plot_type: SLOT_TYPES_BY_INDEX[i] || (i % 2 === 1 ? 'linh_dien' : 'linh_cac'),
        status: 'empty',
        care_count: 0,
      });
    }
  }
  if (missing.length > 0) {
    await db.from('user_farm_plots').upsert(missing, { onConflict: 'user_id,slot_index' });
    const { data: reloaded } = await db
      .from('user_farm_plots')
      .select('*')
      .eq('user_id', cleanId)
      .order('slot_index', { ascending: true });
    existing?.splice(0, existing.length, ...(reloaded || []));
  }

  const plots = (existing || []).slice(0, cap).map((r) => computePlotSnapshot(r, now));
  const statusUpdates = [];
  for (const p of plots) {
    if (p.computed_status !== p.status && p.id) {
      statusUpdates.push(
        db.from('user_farm_plots').update({ status: p.computed_status, updated_at: now.toISOString() }).eq('id', p.id),
      );
      p.status = p.computed_status;
    }
  }
  if (statusUpdates.length > 0) await Promise.all(statusUpdates);
  return { cap, plots };
}

export async function getFarmStatus(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID tu sĩ không hợp lệ.' };
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Cơ sở dữ liệu chưa sẵn sàng.' };

  const now = options.now instanceof Date ? options.now : new Date();
  return withFarmLock(cleanId, async () => {
    const { user } = await ensureUserInitialized(cleanId, {
      username: options.username,
      fallbackUsername: options.fallbackUsername,
      avatarUrl: options.avatarUrl,
    });
    if (!user) return { success: false, status: 500, error: 'USER_INIT_FAILED', message: 'Không thể khởi tạo hồ sơ.' };

    const { cap, plots } = await loadAndSyncPlots(cleanId, user.farm_slots_unlocked, now);
    const { data: farmInvRows } = await supabase
      .from('user_inventory')
      .select('item_id, quantity')
      .eq('user_id', cleanId)
      .in('item_id', ['farm_auto_card', 'farm_protect_card', 'farm_growth_med', 'farm_yield_starch']);
    const farmInvMap = new Map((farmInvRows || []).map((r) => [r.item_id, Number(r.quantity || 0)]));
    const autoMs = user.farm_auto_until ? new Date(user.farm_auto_until).getTime() : 0;
    const autoRemainMs = Math.max(0, autoMs - now.getTime());
    const activeBuffParts = [];
    if (autoRemainMs > 0) activeBuffParts.push(`${em('farm_auto_card')} Auto 24h (**còn ${formatRemainShort(autoRemainMs)}**)`);
    if (user.farm_growth_med_active) activeBuffParts.push(`${em('farm_growth_med')} Thuốc -25% Giờ (**đã bật**)`);
    if (user.farm_yield_starch_active) activeBuffParts.push(`${em('farm_yield_starch')} Bột +30% Sản Lượng (**đã bật**)`);
    const farmBagLine = [
      `${em('farm_auto_card')} Auto \`x${farmInvMap.get('farm_auto_card') || 0}\``,
      `${em('farm_protect_card')} Bảo Vệ \`x${farmInvMap.get('farm_protect_card') || 0}\``,
      `${em('farm_growth_med')} Thuốc \`x${farmInvMap.get('farm_growth_med') || 0}\``,
      `${em('farm_yield_starch')} Bột \`x${farmInvMap.get('farm_yield_starch') || 0}\``,
    ].join(' • ');
    const activeBuffLine = activeBuffParts.length > 0 ? activeBuffParts.join(' • ') : 'Chưa kích hoạt buff nào';
    const essenceIcon = farmEmoji('farm_essence');
    const ltIcon = em('su_linhthach');
    const essence = Number(user.farm_essence || 0);
    const bal = Number(user.linh_thach || 0);

    const readyCount = plots.filter((p) => p.computed_status === 'ready').length;
    const careCount = plots.filter((p) => p.needs_care).length;
    const wiltedCount = plots.filter((p) => p.computed_status === 'wilted').length;

    const linhDienPlots = plots.filter((p) => p.plot_type !== 'linh_cac');
    const linhCacPlots = plots.filter((p) => p.plot_type === 'linh_cac');
    const lockEm = uiEm('ui_lock');

    const linhDienLines = linhDienPlots.map((p) => `• ${p.summary}`);
    for (const lockedIdx of [5, 7]) {
      if (cap < lockedIdx) {
        linhDienLines.push(`• ${lockEm} **Ô #${lockedIdx}:** Chưa mở khóa *(Đổi tại \`/exchange\`)*`);
      }
    }

    const linhCacLines = linhCacPlots.map((p) => `• ${p.summary}`);
    for (const lockedIdx of [6, 8]) {
      if (cap < lockedIdx) {
        linhCacLines.push(`• ${lockEm} **Ô #${lockedIdx}:** Chưa mở khóa *(Đổi tại \`/exchange\`)*`);
      }
    }

    const formatSeedLine = (s) =>
      `• ${s.icon} **${s.name}** (\`${s.seed_id}\`) — \`${s.cost_lt} LT\` → \`${s.reward_lt} LT + ${s.reward_essence}\` ${essenceIcon}`;
    const linhDienSeeds = FARM_SEEDS.filter((s) => s.plot_type !== 'linh_cac').map(formatSeedLine);
    const linhCacSeeds = FARM_SEEDS.filter((s) => s.plot_type === 'linh_cac').map(formatSeedLine);

    const maxSlots = Number(getRuntimeConfig('farm_bond').maxSlots ?? MAX_FARM_SLOTS);
    return {
      success: true,
      user_id: cleanId,
      username: user.username,
      linh_thach: bal,
      farm_essence: essence,
      slots_unlocked: cap,
      max_slots: maxSlots,
      linh_dien_slots: linhDienPlots.length,
      linh_cac_slots: linhCacPlots.length,
      ready_count: readyCount,
      care_due_count: careCount,
      wilted_count: wiltedCount,
      farm_items: {
        farm_auto_card: farmInvMap.get('farm_auto_card') || 0,
        farm_protect_card: farmInvMap.get('farm_protect_card') || 0,
        farm_growth_med: farmInvMap.get('farm_growth_med') || 0,
        farm_yield_starch: farmInvMap.get('farm_yield_starch') || 0,
      },
      active_buffs: {
        farm_auto_until: autoRemainMs > 0 ? user.farm_auto_until : null,
        farm_growth_med_active: Boolean(user.farm_growth_med_active),
        farm_yield_starch_active: Boolean(user.farm_yield_starch_active),
      },
      plots,
      title: `${essenceIcon} LINH ĐIỀN & LINH THÚ CÁC — ${user.username}`,
      description: [
        `• **Số Dư:** **${bal.toLocaleString('vi-VN')}** ${ltIcon} • **Linh Quả Tiên Giới:** **${essence.toLocaleString('vi-VN')}** ${essenceIcon}`,
        `• **Linh Điền:** \`${linhDienPlots.length}/4\` • **Linh Các:** \`${linhCacPlots.length}/4\` *(Tổng \`${cap}/${maxSlots}\` ô • Tự động DM nhắc tưới & cảnh báo héo 1h/30p/15p)*`,
        `• **Buff /farm:** ${activeBuffLine}`,
        `• **Vật Phẩm Hiện Có:** ${farmBagLine}`,
        '',
        `**${farmEmoji('seed_linh_thao')} KHU LINH ĐIỀN (${linhDienPlots.length}/4 ô):**`,
        ...linhDienLines,
        '────────────────────────',
        `**${farmEmoji('egg_linh_thu')} KHU LINH THÚ CÁC (${linhCacPlots.length}/4 ô):**`,
        ...linhCacLines,
        '────────────────────────',
        `**${farmEmoji('seed_linh_thao')} Cửa Hàng Hạt Giống (Linh Điền):**`,
        ...linhDienSeeds,
        `**${farmEmoji('egg_linh_thu')} Cửa Hàng Trứng (Linh Các):**`,
        ...linhCacSeeds,
      ].join('\n'),
      footer: '',
    };
  });
}

export async function plantFarmPlot(userId, rawSeedId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID tu sĩ không hợp lệ.' };
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Cơ sở dữ liệu chưa sẵn sàng.' };

  const cleanSeedInput = String(rawSeedId || '').trim();
  if (!cleanSeedInput) {
    return {
      success: false,
      status: 400,
      error: 'MISSING_SEED',
      message: 'Vui lòng chọn Hạt Giống hoặc Trứng muốn gieo ở tham số `hat_giong` (`seed_linh_thao`, `seed_tien_thao`, `seed_than_moc`, `egg_linh_thu`, `egg_tien_thu`, `egg_than_thu`)!',
    };
  }
  const seed = resolveSeedQuery(cleanSeedInput);
  if (!seed) {
    return {
      success: false,
      status: 404,
      error: 'SEED_NOT_FOUND',
      message: `Không tìm thấy Hạt Giống hay Trứng nào khớp \`${cleanSeedInput}\`. Các mã chuẩn: \`seed_linh_thao\`, \`seed_tien_thao\`, \`seed_than_moc\`, \`egg_linh_thu\`, \`egg_tien_thu\`, \`egg_than_thu\`.`,
    };
  }

  return withFarmLock(cleanId, async () => {
    const now = options.now instanceof Date ? options.now : new Date();
    const { user } = await ensureUserInitialized(cleanId, { username: options.username });
    if (!user) return { success: false, status: 500, error: 'USER_INIT_FAILED', message: 'Không thể khởi tạo hồ sơ.' };

    const bal = Number(user.linh_thach || 0);
    if (bal < seed.cost_lt) {
      return {
        success: false,
        status: 400,
        error: 'INSUFFICIENT_LINH_THACH',
        message: `Cần **${seed.cost_lt.toLocaleString('vi-VN')}** ${em('su_linhthach')} để mua **${seed.name}** (hiện có **${bal.toLocaleString('vi-VN')}**).`,
      };
    }

    const { plots } = await loadAndSyncPlots(cleanId, user.farm_slots_unlocked, now);
    const reqSlot = Number(options.slotIndex) || null;
    const plantAll = Boolean(options.plantAll);
    const matchingEmpty = plots.filter((p) =>
      p.computed_status === 'empty'
      && p.plot_type === seed.plot_type
      && (!reqSlot || p.slot_index === reqSlot),
    );

    if (matchingEmpty.length === 0) {
      return {
        success: false,
        status: 400,
        error: 'NO_EMPTY_MATCHING_PLOT',
        message: `Hiện không có ô **${seed.plot_label}** nào trống để ${seed.plot_type === 'linh_cac' ? 'ấp trứng' : 'gieo giống'} **${seed.name}**!`,
      };
    }

    const targets = plantAll
      ? matchingEmpty.slice(0, Math.max(1, Math.floor(bal / seed.cost_lt)))
      : [matchingEmpty[0]];
    const totalCost = seed.cost_lt * targets.length;
    if (bal < totalCost) {
      return {
        success: false,
        status: 400,
        error: 'INSUFFICIENT_LINH_THACH',
        message: `Cần **${totalCost.toLocaleString('vi-VN')}** ${em('su_linhthach')} để trồng **${targets.length}× ${seed.name}** (hiện có **${bal.toLocaleString('vi-VN')}**).`,
      };
    }

    const nowIso = now.toISOString();
    const growthMedActive = Boolean(user.farm_growth_med_active);
    const growthMedReduceRate = Number(getRuntimeConfig('farm_bond').growthMedReducePct ?? FARM_GROWTH_MED_REDUCTION_RATE);
    const medShiftMs = growthMedActive ? Math.round(seed.growth_hours * 3600000 * growthMedReduceRate) : 0;
    const effectivePlantedIso = new Date(now.getTime() - medShiftMs).toISOString();

    const ltDed = await adjustUserLinhThachAtomic(cleanId, -totalCost, { client: supabase });
    if (!ltDed.ok) {
      if (ltDed.error === 'INSUFFICIENT_LT') {
        const curBal = Number(ltDed.newBalance ?? bal);
        return {
          success: false,
          status: 400,
          error: 'INSUFFICIENT_LINH_THACH',
          message: `Cần **${totalCost.toLocaleString('vi-VN')}** ${em('su_linhthach')} để trồng **${targets.length}× ${seed.name}** (hiện có **${curBal.toLocaleString('vi-VN')}**).`,
        };
      }
      throw new Error(`Farm plant LT deduction failed: ${ltDed.error || 'UNKNOWN'}`);
    }
    const nextBal = Number(ltDed.newBalance ?? (bal - totalCost));

    const targetIds = targets.map((t) => t.id);
    const writeTasks = [
      supabase.from('user_farm_plots').update({
        seed_id: seed.seed_id,
        status: 'growing',
        planted_at: effectivePlantedIso,
        last_cared_at: nowIso,
        care_count: 0,
        dm_care_notified: false,
        dm_wilt_stage: 0,
        protected_this_cycle: false,
        updated_at: nowIso,
      }).in('id', targetIds),
    ];
    if (growthMedActive) {
      writeTasks.push(supabase.from('users').update({ farm_growth_med_active: false, updated_at: nowIso }).eq('user_id', cleanId));
    }
    const writeResults = await Promise.all(writeTasks);
    const writeErr = writeResults.find((r) => r?.error)?.error;
    if (writeErr) {
      await adjustUserLinhThachAtomic(cleanId, totalCost, { client: supabase }).catch(() => {});
      throw new Error(`Farm plant plot update failed: ${writeErr.message}`);
    }
    await trackQuestActivity(cleanId, { farmDelta: targets.length, now });

    const medNote = growthMedActive ? ` *(Đã tiêu hao ${em('farm_growth_med')} Thuốc Kích Thích -${Math.round(growthMedReduceRate * 100)}% thời gian chín!)*` : '';
    const slotText = targets.length === 1 ? `**Ô #${targets[0].slot_index}**` : `**${targets.length} ô** (${targets.map((t) => `#${t.slot_index}`).join(', ')})`;
    return {
      success: true,
      slot_index: targets[0].slot_index,
      planted_count: targets.length,
      seed_id: seed.seed_id,
      seed_name: seed.name,
      cost_lt: totalCost,
      linh_thach: nextBal,
      message: `${seed.icon} Đã đặt **${seed.name}** vào ${slotText} (${seed.plot_label})!${medNote}\n• Thời gian trưởng thành: **${growthMedActive ? (seed.growth_hours * (1 - growthMedReduceRate)).toFixed(1) : seed.growth_hours} giờ** • Tổng chi: **-${totalCost.toLocaleString('vi-VN')}** ${em('su_linhthach')}\n• Số dư còn lại: **${nextBal.toLocaleString('vi-VN')}** ${em('su_linhthach')}`,
    };
  });
}

async function waterDuePlotsAndAdvance(duePlots, now, nowIso, db = supabase) {
  if (!Array.isArray(duePlots) || duePlots.length === 0) {
    return { wateredSlots: [], ripenedNowCount: 0 };
  }
  const nowMs = now.getTime();
  const careSpeedupMs = Number(getRuntimeConfig('farm_bond').careSpeedupMin ?? 30) * 60000;
  let ripenedNowCount = 0;
  await Promise.all(duePlots.map((p) => {
    const nextCareCount = (Number(p.care_count) || 0) + 1;
    const plantedMs = new Date(p.planted_at || nowIso).getTime();
    const growthHours = Number(p.seed?.growth_hours || 0);
    const nextMatureMs = growthHours > 0
      ? Math.max(plantedMs, plantedMs + growthHours * 3600000 - nextCareCount * careSpeedupMs)
      : Infinity;
    const ripenedNow = nowMs >= nextMatureMs;
    if (ripenedNow) ripenedNowCount += 1;
    return db.from('user_farm_plots').update({
      last_cared_at: nowIso,
      care_count: nextCareCount,
      status: ripenedNow ? 'ready' : 'growing',
      dm_care_notified: false,
      dm_wilt_stage: 0,
      pet_auto_rolled_cycle: null,
      updated_at: nowIso,
    }).eq('id', p.id);
  }));
  return { wateredSlots: duePlots.map((p) => `#${p.slot_index}`), ripenedNowCount };
}

async function loadFarmRoleLtPctSafe(userId, { userLevel = null, db = supabase, now = new Date() } = {}) {
  if (roleBuffLoaderForFarm) {
    try {
      const custom = await roleBuffLoaderForFarm(userId, { userLevel, db, now });
      return Math.min(ROLE_FARM_LT_CAP_PCT, Math.max(0, Number(custom?.farmLtBonusPct ?? custom ?? 0)));
    } catch {
      return 0;
    }
  }
  if (!db) return 0;
  try {
    const buffs = await getUserActiveRoleBuffTotals(userId, { db, now, userLevel });
    return Math.min(ROLE_FARM_LT_CAP_PCT, Math.max(0, Number(buffs?.farmLtBonusPct || 0)));
  } catch {
    return 0;
  }
}

async function harvestReadyPlotsAndReset({ userId, userRow, readyPlots, now, nowIso, trackQuest = false, db = supabase, rng = Math.random }) {
  let gainLt = 0;
  let gainEssence = 0;
  for (const p of readyPlots) {
    gainLt += Number(p.seed?.reward_lt) || 0;
    gainEssence += Number(p.seed?.reward_essence) || 0;
  }

  const starchActive = Boolean(userRow?.farm_yield_starch_active);
  if (starchActive) {
    const yieldBonusRate = Number(getRuntimeConfig('farm_bond').yieldStarchBonusPct ?? FARM_YIELD_STARCH_BONUS_RATE);
    gainLt = Math.round(gainLt * (1 + yieldBonusRate));
    gainEssence = Math.round(gainEssence * (1 + yieldBonusRate));
  }
  const bondLtPct = db === _supabase
    ? Math.max(0, Number((await getActivePetBondBuffs(userId).catch(() => null))?.buffs?.allSourceLtPct || 0))
    : 0;
  const roleFarmLtPct = await loadFarmRoleLtPctSafe(userId, { userLevel: userRow?.level, db, now });
  const totalLtBonusPct = bondLtPct + roleFarmLtPct;
  if (gainLt > 0 && totalLtBonusPct > 0) {
    gainLt = Math.round(gainLt * (1 + totalLtBonusPct / 100));
  }

  let nextBal = Number(userRow?.linh_thach || 0) + gainLt;
  let nextEssence = Number(userRow?.farm_essence || 0) + gainEssence;

  const ops = [
    ...(starchActive
      ? [db.from('users').update({ farm_yield_starch_active: false, updated_at: nowIso }).eq('user_id', userId)]
      : []),
    ...readyPlots.map((p) =>
      db.from('user_farm_plots').update({
        seed_id: null,
        status: 'empty',
        planted_at: null,
        last_cared_at: null,
        care_count: 0,
        dm_care_notified: false,
        dm_wilt_stage: 0,
        protected_this_cycle: false,
        pet_auto_rolled_cycle: null,
        updated_at: nowIso,
      }).eq('id', p.id),
    ),
  ];
  const opsRes = await Promise.all(ops);
  const opErr = opsRes.find((r) => r?.error)?.error;
  if (opErr) {
    throw new Error(`Farm harvest update failed: ${opErr.message}`);
  }
  let creditedEssence = false;
  if (gainEssence > 0) {
    const essRes = await adjustUserFarmEssenceAtomic(userId, gainEssence, { client: db });
    if (!essRes.ok) {
      throw new Error(`Farm harvest essence credit failed: ${essRes.error || 'UNKNOWN'}`);
    }
    creditedEssence = true;
    if (essRes.newBalance !== null) nextEssence = essRes.newBalance;
  }
  if (gainLt > 0) {
    const ltRes = await adjustUserLinhThachAtomic(userId, gainLt, { client: db });
    if (!ltRes.ok) {
      if (creditedEssence && gainEssence > 0) {
        await adjustUserFarmEssenceAtomic(userId, -gainEssence, { client: db }).catch(() => {});
      }
      throw new Error(`Farm harvest LT credit failed: ${ltRes.error || 'UNKNOWN'}`);
    }
    if (ltRes.newBalance !== null) nextBal = ltRes.newBalance;
  }
  if (trackQuest && db === _supabase) await trackQuestActivity(userId, { farmDelta: 1, now });

  const crossResetDrops = [];
  let crossResetCapped = false;
  for (const p of readyPlots) {
    if (Number(p?.seed?.growth_hours || 0) >= 24) {
      const dropRes = await tryGrantResetCardDrop(db, userId, 'life_skill', { rng });
      if (dropRes.granted) {
        crossResetDrops.push(dropRes.itemId);
      } else if (dropRes.capped) {
        crossResetCapped = true;
      }
    }
  }

  return { gainLt, gainEssence, nextBal, nextEssence, starchActive, roleFarmLtPct, crossResetDrops, crossResetCapped };
}

export async function careAllPlots(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID tu sĩ không hợp lệ.' };
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Cơ sở dữ liệu chưa sẵn sàng.' };

  return withFarmLock(cleanId, async () => {
    const now = options.now instanceof Date ? options.now : new Date();
    const { user } = await ensureUserInitialized(cleanId, { username: options.username });
    const { plots } = await loadAndSyncPlots(cleanId, user?.farm_slots_unlocked, now);

    const duePlots = plots.filter((p) => p.needs_care);
    if (duePlots.length === 0) {
      const growingPlots = plots.filter((p) => p.computed_status === 'growing');
      return {
        success: true,
        cared_count: 0,
        message: growingPlots.length > 0
          ? `${em('su_el_thuy')} Tất cả các ô đang sinh trưởng đều đã đủ linh khí. Vui lòng quay lại khi tới khung giờ tưới nước / cho ăn!`
          : `Hiện không có ô nào đang sinh trưởng cần chăm sóc.`,
      };
    }

    const nowIso = now.toISOString();
    const [{ ripenedNowCount }] = await Promise.all([
      waterDuePlotsAndAdvance(duePlots, now, nowIso),
      trackQuestActivity(cleanId, { farmDelta: 1, now }),
    ]);

    const readyNote = ripenedNowCount > 0 ? ` (${ripenedNowCount} ô đã chín muồi, có thể thu hoạch ngay!)` : '';
    return {
      success: true,
      cared_count: duePlots.length,
      ripened_now_count: ripenedNowCount,
      slots: duePlots.map((p) => p.slot_index),
      message: `${em('su_el_thuy')} Đã tưới Linh Tuyền & cho ăn thành công cho **${duePlots.length} ô** (${duePlots.map((p) => `#${p.slot_index}`).join(', ')})! Đồng hồ sinh trưởng được gia cố an toàn.${readyNote}`,
    };
  });
}

export async function harvestAllPlots(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID tu sĩ không hợp lệ.' };
  const db = options.supabase !== undefined ? options.supabase : supabase;
  if (!db) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Cơ sở dữ liệu chưa sẵn sàng.' };

  return withFarmLock(cleanId, async () => {
    const now = options.now instanceof Date ? options.now : new Date();
    let user = null;
    if (db !== _supabase) {
      const { data: uRow } = await db
        .from('users')
        .select('*')
        .eq('user_id', cleanId)
        .maybeSingle();
      user = uRow || null;
    } else {
      const initRes = await ensureUserInitialized(cleanId, { username: options.username });
      user = initRes?.user || null;
    }
    if (!user) return { success: false, status: 500, error: 'USER_INIT_FAILED', message: 'Không thể khởi tạo hồ sơ.' };

    const { plots } = await loadAndSyncPlots(cleanId, user.farm_slots_unlocked, now, db);
    const readyPlots = plots.filter((p) => p.computed_status === 'ready' && p.seed);
    if (readyPlots.length === 0) {
      return {
        success: false,
        status: 400,
        error: 'NO_READY_PLOTS',
        message: 'Chưa có ô Linh Điền hoặc Linh Các nào chín muồi để thu hoạch!',
      };
    }

    const nowIso = now.toISOString();
    const dropRng = typeof options.dropRng === 'function'
      ? options.dropRng
      : (typeof options.rng === 'function' ? options.rng : Math.random);
    const {
      gainLt,
      gainEssence,
      nextBal,
      nextEssence,
      starchActive: yieldStarchActive,
      roleFarmLtPct,
      crossResetDrops,
      crossResetCapped,
    } = await harvestReadyPlotsAndReset({
      userId: cleanId,
      userRow: user,
      readyPlots,
      now,
      nowIso,
      trackQuest: true,
      db,
      rng: dropRng,
    });

    const bondInfo = db === _supabase ? await getActivePetBondBuffs(cleanId).catch(() => null) : null;
    const companionGift = bondInfo?.petRow
      ? await rollPetCompanionReward({ userId: cleanId, pet: bondInfo.petRow, context: 'farm_harvest' }).catch(() => null)
      : null;

    const essIcon = farmEmoji('farm_essence');
    const starchNote = yieldStarchActive ? ` *(Đã kích hoạt ${em('farm_yield_starch')} Bột Tăng Sản Lượng +30%!)*` : '';
    const giftNote = companionGift
      ? `\n• ${em('bond_gift_box', em('su_gift'))} **Quà Đồng Hành (${bondInfo.petName}):** Nhặt thêm ${companionGift.summaryText}!`
      : '';
    const crossDropNote = crossResetDrops.length > 0
      ? crossResetDrops.map((cid) => `\n• ${em(cid)} **CƠ DUYÊN CÂY TRỒNG 24H:** Nhặt được **+1 ${RESET_CARD_NAMES[cid] || cid}**!`).join('')
      : (crossResetCapped ? `\n• *Túi đã đầy 10/10 thẻ Reset chéo vừa rơi.*` : '');
    return {
      success: true,
      harvested_count: readyPlots.length,
      yield_starch_applied: yieldStarchActive,
      role_farm_lt_pct: roleFarmLtPct,
      reward_linh_thach: gainLt,
      reward_essence: gainEssence,
      companion_gift: companionGift,
      cross_reset_card_drops: crossResetDrops,
      cross_reset_card_drop: crossResetDrops[0] || null,
      cross_reset_card_capped: Boolean(crossResetCapped),
      linh_thach: companionGift ? nextBal + Number(companionGift.ltGained || 0) : nextBal,
      farm_essence: nextEssence,
      message: `${essIcon} **THU HOẠCH NÔNG TRẠI THÀNH CÔNG (${readyPlots.length} Ô)!**${starchNote}\n• Thu về: **+${gainLt.toLocaleString('vi-VN')}** ${em('su_linhthach')} • **+${gainEssence.toLocaleString('vi-VN')}** ${essIcon} **Linh Quả Tiên Giới**\n• Kho hiện tại: **${(companionGift ? nextBal + Number(companionGift.ltGained || 0) : nextBal).toLocaleString('vi-VN')} LT** • **${nextEssence.toLocaleString('vi-VN')} Linh Quả** *(Dùng tại \`/exchange\` & \`/luyendan\`)*${giftNote}${crossDropNote}`,
    };
  });
}

export async function clearWiltedPlots(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID tu sĩ không hợp lệ.' };
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Cơ sở dữ liệu chưa sẵn sàng.' };

  return withFarmLock(cleanId, async () => {
    const now = options.now instanceof Date ? options.now : new Date();
    const { user } = await ensureUserInitialized(cleanId);
    const { plots } = await loadAndSyncPlots(cleanId, user?.farm_slots_unlocked, now);
    const wilted = plots.filter((p) => p.computed_status === 'wilted');
    if (wilted.length === 0) {
      return { success: true, cleared_count: 0, message: 'Không có ô nào bị héo để dọn dẹp.' };
    }
    const nowIso = now.toISOString();
    await Promise.all(
      wilted.map((p) =>
        supabase.from('user_farm_plots').update({
          seed_id: null,
          status: 'empty',
          planted_at: null,
          last_cared_at: null,
          care_count: 0,
          dm_care_notified: false,
          dm_wilt_stage: 0,
          updated_at: nowIso,
        }).eq('id', p.id),
      ),
    );
    return {
      success: true,
      cleared_count: wilted.length,
      message: `${uiEm('ui_refresh')} Đã dọn dẹp **${wilted.length} ô bị héo** về trạng thái trống.`,
    };
  });
}

export async function getExchangeCatalog(userId) {
  const cleanId = sanitizeUserId(userId);
  let essence = 0;
  let slots = DEFAULT_FARM_SLOTS;
  if (cleanId && supabase) {
    const { user } = await ensureUserInitialized(cleanId);
    essence = Number(user?.farm_essence || 0);
    slots = Number(user?.farm_slots_unlocked || DEFAULT_FARM_SLOTS);
  }

  const essIcon = farmEmoji('farm_essence');
  const lines = EXCHANGE_ITEMS.map((it) =>
    `• ${it.icon} **${it.name}** (\`${it.exchange_id}\`) — Giá: **${it.cost_essence}** ${essIcon} *(${it.description})*`,
  );

  const maxSlots = Number(getRuntimeConfig('farm_bond').maxSlots ?? MAX_FARM_SLOTS);
  return {
    success: true,
    farm_essence: essence,
    slots_unlocked: slots,
    max_slots: maxSlots,
    items: EXCHANGE_ITEMS,
    title: `${essIcon} CỬA HÀNG QUY ĐỔI LINH QUẢ TIÊN GIỚI (/exchange)`,
    description: [
      `• **Linh Quả Đang Có:** **${essence.toLocaleString('vi-VN')}** ${essIcon} • **Ô Canh Tác:** \`${slots}/${maxSlots}\``,
      '',
      ...lines,
    ].join('\n'),
    footer: '',
  };
}

export async function buyExchangeItem(userId, rawExchangeId, rawQty = 1, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID tu sĩ không hợp lệ.' };
  const db = options.supabase !== undefined ? options.supabase : supabase;
  if (!db) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Cơ sở dữ liệu chưa sẵn sàng.' };

  const needle = normalizeEssenceItemKey(rawExchangeId);
  const item = EXCHANGE_ITEM_BY_ID[needle];
  if (!item) {
    return {
      success: false,
      status: 404,
      error: 'EXCHANGE_ITEM_NOT_FOUND',
      message: `Không tìm thấy vật phẩm quy đổi '${rawExchangeId}'. Dùng \`/exchange\` để xem danh sách hợp lệ.`,
    };
  }

  const isOmittedQty = rawQty === undefined || (typeof rawQty === 'string' && (!rawQty.trim() || /^\{.+\}$/.test(rawQty.trim())));
  const qty = isOmittedQty ? 1 : parsePositiveSafeInt(rawQty, { min: 1, max: 50 });
  if (qty === null) {
    return {
      success: false,
      status: 400,
      error: 'INVALID_QUANTITY',
      message: 'Số lượng quy đổi phải là số nguyên từ 1 đến 50.',
    };
  }

  return withFarmLock(cleanId, async () => {
    const now = options.now instanceof Date ? options.now : new Date();
    let user = null;
    if (db !== _supabase) {
      const { data: uRow } = await db
        .from('users')
        .select('*')
        .eq('user_id', cleanId)
        .maybeSingle();
      user = uRow || null;
    } else {
      const initRes = await ensureUserInitialized(cleanId, { username: options.username });
      user = initRes?.user || null;
    }
    if (!user) return { success: false, status: 500, error: 'USER_INIT_FAILED', message: 'Không thể khởi tạo hồ sơ.' };

    const curEssence = Number(user.farm_essence || 0);
    const totalCost = item.cost_essence * qty;
    if (curEssence < totalCost) {
      return {
        success: false,
        status: 400,
        error: 'INSUFFICIENT_FARM_ESSENCE',
        message: `Cần **${totalCost.toLocaleString('vi-VN')}** ${farmEmoji('farm_essence')} **Linh Quả Tiên Giới** để đổi **${qty}× ${item.name}** (hiện có **${curEssence.toLocaleString('vi-VN')}**).`,
      };
    }

    const nowIso = now.toISOString();
    const nextEssence = curEssence - totalCost;

    if (item.reward_kind === 'farm_slot') {
      const maxSlots = Number(getRuntimeConfig('farm_bond').maxSlots ?? MAX_FARM_SLOTS);
      const curSlots = Number(user.farm_slots_unlocked || DEFAULT_FARM_SLOTS);
      if (curSlots + qty > maxSlots) {
        return {
          success: false,
          status: 400,
          error: 'MAX_FARM_SLOTS',
          message: `Bạn đang mở **${curSlots}/${maxSlots}** ô canh tác (tối đa ${maxSlots} ô)!`,
        };
      }
      const essRes = await adjustUserFarmEssenceAtomic(cleanId, -totalCost, { client: db });
      if (!essRes.ok) {
        if (essRes.error === 'INSUFFICIENT_FARM_ESSENCE') {
          return {
            success: false,
            status: 400,
            error: 'INSUFFICIENT_FARM_ESSENCE',
            message: `Cần **${totalCost.toLocaleString('vi-VN')}** ${farmEmoji('farm_essence')} **Linh Quả Tiên Giới** để đổi **${qty}× ${item.name}** (hiện có **${Number(essRes.newBalance ?? curEssence).toLocaleString('vi-VN')}**).`,
          };
        }
        throw new Error(`Exchange essence deduction failed: ${essRes.error || 'UNKNOWN'}`);
      }
      const finalEssence = Number(essRes.newBalance ?? nextEssence);
      const nextSlots = curSlots + qty;
      const { error: slotErr } = await db.from('users').update({
        farm_slots_unlocked: nextSlots,
        updated_at: nowIso,
      }).eq('user_id', cleanId);
      if (slotErr) {
        await adjustUserFarmEssenceAtomic(cleanId, totalCost, { client: db }).catch(() => {});
        throw new Error(`Exchange farm slot unlock failed: ${slotErr.message}`);
      }
      await loadAndSyncPlots(cleanId, nextSlots, now, db);
      invalidateInventoryCache(cleanId);
      return {
        success: true,
        exchange_id: item.exchange_id,
        quantity: qty,
        farm_essence: finalEssence,
        slots_unlocked: nextSlots,
        message: `${item.icon} Đã mở khóa thêm **${qty} Ô Canh Tác** (Tổng: \`${nextSlots}/${maxSlots}\` ô) • Linh Quả còn lại: **${finalEssence.toLocaleString('vi-VN')}**!`,
      };
    }

    if (item.reward_kind === 'linh_thach') {
      const gainLt = item.reward_amount * qty;
      const essRes = await adjustUserFarmEssenceAtomic(cleanId, -totalCost, { client: db });
      if (!essRes.ok) {
        if (essRes.error === 'INSUFFICIENT_FARM_ESSENCE') {
          return {
            success: false,
            status: 400,
            error: 'INSUFFICIENT_FARM_ESSENCE',
            message: `Cần **${totalCost.toLocaleString('vi-VN')}** ${farmEmoji('farm_essence')} **Linh Quả Tiên Giới** để đổi **${qty}× ${item.name}** (hiện có **${Number(essRes.newBalance ?? curEssence).toLocaleString('vi-VN')}**).`,
          };
        }
        throw new Error(`Exchange essence deduction failed: ${essRes.error || 'UNKNOWN'}`);
      }
      const finalEssence = Number(essRes.newBalance ?? nextEssence);
      const ltRes = await adjustUserLinhThachAtomic(cleanId, gainLt, { client: db });
      if (!ltRes.ok) {
        await adjustUserFarmEssenceAtomic(cleanId, totalCost, { client: db }).catch(() => {});
        throw new Error(`Exchange LT credit failed: ${ltRes.error || 'UNKNOWN'}`);
      }
      const nextBal = Number(ltRes.newBalance ?? (Number(user.linh_thach || 0) + gainLt));
      invalidateInventoryCache(cleanId);
      return {
        success: true,
        exchange_id: item.exchange_id,
        quantity: qty,
        role_farm_lt_pct: 0,
        reward_linh_thach: gainLt,
        linh_thach: nextBal,
        farm_essence: finalEssence,
        message: `${em('su_linhthach')} Quy đổi thành công **+${gainLt.toLocaleString('vi-VN')} Linh Thạch**! (Ví: **${nextBal.toLocaleString('vi-VN')} LT** • Linh Quả còn: **${finalEssence.toLocaleString('vi-VN')}**)`,
      };
    }

    const totalGain = item.reward_amount * qty;
    let sharedDailyBaitCheck = null;
    if (item.exchange_id === 'bait_huyet_long' && Number(item.daily_buy_limit || 0) > 0) {
      const dailyLimit = Number(item.daily_buy_limit);
      const todayKey = getVnDateKey(now);
      const { data: fishProf, error: fishReadErr } = await db
        .from('user_fishing_profiles')
        .select('*')
        .eq('user_id', cleanId)
        .maybeSingle();
      if (fishReadErr) {
        throw new Error(`Exchange fishing profile read failed: ${fishReadErr.message}`);
      }
      const sameDay = fishProf?.casts_date === todayKey;
      const boughtToday = sameDay ? Math.max(0, Math.floor(Number(fishProf?.huyet_long_bought_today || 0))) : 0;
      if (boughtToday + totalGain > dailyLimit) {
        const leftToday = Math.max(0, dailyLimit - boughtToday);
        return {
          success: false,
          status: 400,
          error: 'DAILY_BAIT_LIMIT_REACHED',
          huyet_long_bought_today: boughtToday,
          huyet_long_remaining_today: leftToday,
          message: `• **${item.name}** giới hạn đổi tối đa **${dailyLimit} viên/ngày** *(dùng chung giữa \`/exchange\` & \`/cauca\` — hôm nay còn đổi được: **${leftToday}** viên)*! Chưa trừ Linh Quả.`,
        };
      }
      sharedDailyBaitCheck = {
        fishProf,
        todayKey,
        sameDay,
        prevBoughtToday: boughtToday,
        nextBoughtToday: boughtToday + totalGain,
      };
    }

    const essRes = await adjustUserFarmEssenceAtomic(cleanId, -totalCost, { client: db });
    if (!essRes.ok) {
      if (essRes.error === 'INSUFFICIENT_FARM_ESSENCE') {
        return {
          success: false,
          status: 400,
          error: 'INSUFFICIENT_FARM_ESSENCE',
          message: `Cần **${totalCost.toLocaleString('vi-VN')}** ${farmEmoji('farm_essence')} **Linh Quả Tiên Giới** để đổi **${qty}× ${item.name}** (hiện có **${Number(essRes.newBalance ?? curEssence).toLocaleString('vi-VN')}**).`,
        };
      }
      throw new Error(`Exchange essence deduction failed: ${essRes.error || 'UNKNOWN'}`);
    }
    const finalEssence = Number(essRes.newBalance ?? nextEssence);

    if (sharedDailyBaitCheck) {
      const { fishProf, todayKey, sameDay, nextBoughtToday } = sharedDailyBaitCheck;
      let fishWriteErr = null;
      if (fishProf) {
        const { error: updErr } = await db
          .from('user_fishing_profiles')
          .update({
            casts_date: todayKey,
            casts_used: sameDay ? Math.max(0, Math.floor(Number(fishProf.casts_used || 0))) : 0,
            traps_used: sameDay ? Math.max(0, Math.floor(Number(fishProf.traps_used || 0))) : 0,
            huyet_long_bought_today: nextBoughtToday,
            updated_at: nowIso,
          })
          .eq('user_id', cleanId);
        fishWriteErr = updErr;
      } else {
        const { error: upsErr } = await db
          .from('user_fishing_profiles')
          .upsert({
            user_id: cleanId,
            rod_tier: 1,
            selected_ground_id: 'ground_1',
            selected_bait_id: 'bait_linh_thao',
            ngu_phu: 0,
            sea_boss_scales: 0,
            casts_date: todayKey,
            casts_used: 0,
            traps_used: 0,
            huyet_long_bought_today: nextBoughtToday,
            market_lt_date: todayKey,
            market_lt_today: 0,
            fish_bag_json: {},
            active_cast_json: null,
            pending_boss_json: null,
            active_traps_json: [],
            aquarium_slots_json: [],
            sashimi_used_date: null,
            total_catches: 0,
            total_boss_kills: 0,
            best_weight_kg: 0,
            updated_at: nowIso,
          }, { onConflict: 'user_id' });
        fishWriteErr = upsErr;
      }
      if (fishWriteErr) {
        await adjustUserFarmEssenceAtomic(cleanId, totalCost, { client: db }).catch(() => {});
        throw new Error(`Exchange fishing profile daily cap update failed: ${fishWriteErr.message}`);
      }
    }

    const invRes = await adjustInventoryQtyAtomic(
      cleanId,
      item.item_id,
      'consumable',
      totalGain,
      item.max_stack ? Number(item.max_stack) : null,
      { client: db },
    );
    if (!invRes.ok) {
      await adjustUserFarmEssenceAtomic(cleanId, totalCost, { client: db }).catch(() => {});
      if (sharedDailyBaitCheck) {
        try {
          const rollbackPatch = sharedDailyBaitCheck.fishProf
            ? {
                casts_date: sharedDailyBaitCheck.fishProf.casts_date,
                casts_used: sharedDailyBaitCheck.fishProf.casts_used,
                traps_used: sharedDailyBaitCheck.fishProf.traps_used,
                huyet_long_bought_today: sharedDailyBaitCheck.fishProf.huyet_long_bought_today,
                updated_at: new Date().toISOString(),
              }
            : {
                huyet_long_bought_today: 0,
                updated_at: new Date().toISOString(),
              };
          const { error: rbErr } = await db
            .from('user_fishing_profiles')
            .update(rollbackPatch)
            .eq('user_id', cleanId);
          if (rbErr) {
            console.warn('[farmService] huyet_long_bought_today rollback failed:', rbErr.message || rbErr);
          }
        } catch (rbErr) {
          console.warn('[farmService] huyet_long_bought_today rollback threw:', rbErr?.message || rbErr);
        }
      }
      if (invRes.error === 'EXCEEDS_MAX_STACK') {
        return {
          success: false,
          status: 400,
          error: 'INVENTORY_STACK_LIMIT',
          message: `Bạn chỉ có thể giữ tối đa **${item.max_stack}** **${item.name}** trong túi (hiện có \`${invRes.newQty}/${item.max_stack}\`)!`,
        };
      }
      throw new Error(`Exchange inventory grant failed: ${invRes.error || 'UNKNOWN'}`);
    }
    const nextQty = invRes.newQty;
    invalidateInventoryCache(cleanId);

    return {
      success: true,
      exchange_id: item.exchange_id,
      item_id: item.item_id,
      quantity: totalGain,
      inventory_quantity: nextQty,
      farm_essence: finalEssence,
      ...(sharedDailyBaitCheck ? { huyet_long_bought_today: sharedDailyBaitCheck.nextBoughtToday } : {}),
      message: `${item.icon} Quy đổi thành công **+${totalGain} ${item.name}**! (Trong túi: \`${nextQty}\` • Linh Quả còn: **${finalEssence.toLocaleString('vi-VN')}**)`,
    };
  });
}

function normalizeEssenceItemKey(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  const m = s.match(/^<a?:([a-zA-Z0-9_]+):\d+>$/) || s.match(/^:([a-zA-Z0-9_]+):$/);
  if (m) s = m[1];
  const lower = s.toLowerCase().trim();
  if (!lower) return '';
  if (EXCHANGE_ITEM_BY_ID[lower]) return lower;
  const clean = lower.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').trim();
  if (!clean) return '';
  const found = EXCHANGE_ITEMS.find((it) => it.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').includes(clean));
  return found ? found.exchange_id : lower;
}

const WILT_STAGE_META = {
  1: { type: 'wilt_60', label: 'Còn 1 giờ nữa là héo!' },
  2: { type: 'wilt_30', label: 'Còn 30 phút nữa là héo!' },
  3: { type: 'wilt_15', label: 'Còn 15 phút nữa là héo!' },
};

/**
 * Đánh giá trạng thái chuyển đổi & cảnh báo DM cho 1 ô Linh Điền / Linh Các đang trồng.
 */
export function evaluatePlotReminder(row, now = new Date()) {
  if (!row || !row.seed_id || row.status !== 'growing') {
    return { transitionStatus: null, alert: null };
  }

  const seed = FARM_SEED_BY_ID[row.seed_id];
  if (!seed) {
    return { transitionStatus: null, alert: null };
  }

  const nowMs = now.getTime();
  const { matureMs, wiltDeadlineMs, careDueMs } = computePlotTimings(row, seed, now);

  if (nowMs >= matureMs && matureMs <= wiltDeadlineMs) {
    return { transitionStatus: 'ready', alert: null };
  }
  if (nowMs >= wiltDeadlineMs) {
    return { transitionStatus: 'wilted', alert: null };
  }

  const remWiltMs = wiltDeadlineMs - nowMs;
  const remMatureMs = matureMs - nowMs;
  const isCac = row.plot_type === 'linh_cac';
  const plotLabel = isCac ? 'Linh Các' : 'Linh Điền';
  const curWiltStage = Number(row.dm_wilt_stage || 0);
  const careNotified = Boolean(row.dm_care_notified);
  const canWiltBeforeMature = wiltDeadlineMs < matureMs;

  if (canWiltBeforeMature && nowMs >= careDueMs) {
    let targetStage = 0;
    if (remWiltMs <= 15 * 60000) targetStage = 3;
    else if (remWiltMs <= 30 * 60000) targetStage = 2;
    else if (remWiltMs <= 60 * 60000) targetStage = 1;

    if (targetStage > curWiltStage) {
      const meta = WILT_STAGE_META[targetStage];
      return {
        transitionStatus: null,
        alert: {
          row_id: row.id,
          user_id: row.user_id,
          slot_index: row.slot_index,
          plot_type: row.plot_type,
          plot_label: plotLabel,
          type: meta.type,
          stage: targetStage,
          urgency_label: meta.label,
          next_dm_care_notified: true,
          next_dm_wilt_stage: targetStage,
          seed,
          rem_wilt_ms: remWiltMs,
          rem_mature_ms: remMatureMs,
        },
      };
    }
  }

  if (!careNotified && nowMs >= careDueMs) {
    return {
      transitionStatus: null,
      alert: {
        row_id: row.id,
        user_id: row.user_id,
        slot_index: row.slot_index,
        plot_type: row.plot_type,
        plot_label: plotLabel,
        type: 'care_due',
        stage: curWiltStage,
        urgency_label: isCac ? 'Đã tới giờ cho ăn / tưới chăm!' : 'Đã tới giờ tưới nước!',
        next_dm_care_notified: true,
        next_dm_wilt_stage: curWiltStage,
        seed,
        rem_wilt_ms: remWiltMs,
        rem_mature_ms: remMatureMs,
      },
    };
  }

  return { transitionStatus: null, alert: null };
}

function formatFarmDmPayload(userId, alerts, remainingUsers) {
  const hasUrgentWilt = alerts.some((a) => a.stage >= 2);
  const hasAnyWilt = alerts.some((a) => a.stage >= 1);
  const warnEm = uiEm('ui_warn');
  const clockEm = uiEm('ui_clock_timer');
  const sproutEm = farmEmoji('seed_linh_thao');

  const dmTitle = hasAnyWilt
    ? `${warnEm} CẢNH BÁO LINH ĐIỀN & LINH CÁC SẮP HÉO!`
    : `${sproutEm} ĐÃ TỚI GIỜ TƯỚI NƯỚC / CHĂM SÓC!`;

  const dmColor = hasUrgentWilt ? '#ef4444' : (hasAnyWilt ? '#f59e0b' : '#10b981');

  const lines = alerts.map((a) => {
    const remWiltTxt = formatDurationHm(Math.max(60000, a.rem_wilt_ms));
    const remMatureTxt = formatDurationHm(Math.max(60000, a.rem_mature_ms));
    const icon = a.seed?.icon || sproutEm;
    const name = a.seed?.name || a.plot_label;
    if (a.stage >= 1) {
      return `• **Ô #${a.slot_index} (${a.plot_label}):** ${icon} **${name}** — **${a.urgency_label}** *(Còn \`${remWiltTxt}\` • Chín sau \`${remMatureTxt}\`)*`;
    }
    return `• **Ô #${a.slot_index} (${a.plot_label}):** ${icon} **${name}** — **${a.urgency_label}** *(Héo sau \`${remWiltTxt}\` • Chín sau \`${remMatureTxt}\`)*`;
  });

  const dmDescription = [
    ...lines,
    '',
    `${clockEm} Dùng lệnh \`/farm\` (bấm nút **Tưới / Cho Ăn**) hoặc \`/farm hanh_dong:care\` trong server để chăm sóc ngay nhé!`,
  ].join('\n');

  return {
    success: true,
    has_notification: true,
    user_id: userId,
    dm_title: dmTitle,
    dm_description: dmDescription,
    dm_color: dmColor,
    remaining_users: remainingUsers,
    alerts: alerts.map((a) => ({
      slot_index: a.slot_index,
      plot_type: a.plot_type,
      plot_label: a.plot_label,
      type: a.type,
      stage: a.stage,
      seed_id: a.seed?.seed_id || null,
      seed_name: a.seed?.name || null,
    })),
  };
}

let dmClaimQueue = Promise.resolve();

export function evaluateFarmAutoProtect(row, protectQty, now = new Date()) {
  if (!row || row.status !== 'growing' || !row.seed_id || row.protected_this_cycle) {
    return { shouldProtect: false };
  }
  if (Number(protectQty || 0) <= 0) return { shouldProtect: false };
  const seed = FARM_SEED_BY_ID[row.seed_id];
  if (!seed) return { shouldProtect: false };
  const nowMs = now.getTime();
  const { matureMs, wiltDeadlineMs } = computePlotTimings(row, seed, now);
  if (nowMs >= matureMs) return { shouldProtect: false };
  // Không tốn bùa nếu ô chắc chắn chín trước hạn héo (`wiltDeadlineMs >= matureMs`) hoặc ĐÃ héo (`remWiltMs <= 0`)
  if (!(wiltDeadlineMs < matureMs)) return { shouldProtect: false };
  const remWiltMs = wiltDeadlineMs - nowMs;
  if (remWiltMs <= 0 || remWiltMs > FARM_PROTECT_TRIGGER_WINDOW_MS) return { shouldProtect: false };
  const protectExtHours = Number(getRuntimeConfig('farm_bond').protectExtHours ?? 2);
  const extMs = protectExtHours * 3600000;
  if (wiltDeadlineMs + extMs <= nowMs) return { shouldProtect: false };
  const newLastCaredIso = new Date(new Date(row.last_cared_at || row.planted_at || now).getTime() + extMs).toISOString();
  return {
    shouldProtect: true,
    seed,
    newLastCaredIso,
  };
}

export async function activateFarmAutoCard(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID không hợp lệ.' };
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Cơ sở dữ liệu chưa sẵn sàng.' };

  return withFarmLock(cleanId, async () => {
    const now = options.now instanceof Date ? options.now : new Date();
    const { user } = await ensureUserInitialized(cleanId, { username: options.username });
    let deductedAutoCard = false;
    if (!options.skipInventoryCheck) {
      const invRes = await adjustInventoryQtyAtomic(cleanId, 'farm_auto_card', 'consumable', -1, null, { client: supabase });
      if (!invRes.ok) {
        if (invRes.error === 'INSUFFICIENT_QTY') {
          return {
            success: false,
            status: 400,
            error: 'NO_ITEM',
            message: `Bạn không có ${em('farm_auto_card')} **Thẻ Tự Động Chăm Farm 24h**! Hãy mua ở \`/shop_dacbiet\` hoặc đi \`/explorer\`.`,
          };
        }
        throw new Error(`Consume farm_auto_card failed: ${invRes.error || 'UNKNOWN'}`);
      }
      deductedAutoCard = true;
    }
    const baseMs = user?.farm_auto_until && new Date(user.farm_auto_until).getTime() > now.getTime()
      ? new Date(user.farm_auto_until).getTime()
      : now.getTime();
    const autoCardHours = Number(getRuntimeConfig('farm_bond').autoCardHours ?? 24);
    const nextUntil = new Date(baseMs + autoCardHours * 3600000).toISOString();
    const { error: updErr } = await supabase.from('users').update({ farm_auto_until: nextUntil, updated_at: now.toISOString() }).eq('user_id', cleanId);
    if (updErr) {
      if (deductedAutoCard) {
        await adjustInventoryQtyAtomic(cleanId, 'farm_auto_card', 'consumable', 1, null, { client: supabase }).catch(() => {});
      }
      throw new Error(`Activate farm_auto_card failed: ${updErr.message}`);
    }
    if (deductedAutoCard) invalidateInventoryCache(cleanId);
    const remHours = Math.round((new Date(nextUntil).getTime() - now.getTime()) / 3600000);
    return {
      success: true,
      item_id: 'farm_auto_card',
      farm_auto_until: nextUntil,
      message: `${em('farm_auto_card')} Đã kích hoạt **Thẻ Tự Động Chăm Farm 24h**! Bot sẽ tự tưới/cho ăn \`-30p\` và tự thu hoạch khi chín *(còn ~**${remHours} giờ** • Không tự trồng lại)*!`,
    };
  });
}

export async function useFarmGrowthMed(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID không hợp lệ.' };
  const db = options.supabase !== undefined ? options.supabase : supabase;
  if (!db) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Cơ sở dữ liệu chưa sẵn sàng.' };

  return withFarmLock(cleanId, async () => {
    const now = options.now instanceof Date ? options.now : new Date();
    const nowIso = now.toISOString();
    let user = null;
    if (db !== _supabase) {
      const { data: uRow } = await db.from('users').select('*').eq('user_id', cleanId).maybeSingle();
      user = uRow || null;
    } else {
      const initRes = await ensureUserInitialized(cleanId, { username: options.username });
      user = initRes?.user || null;
    }
    const { plots } = await loadAndSyncPlots(cleanId, user?.farm_slots_unlocked, now, db);
    const growing = plots.filter((p) => p.computed_status === 'growing' && p.seed);
    if (growing.length === 0 && user?.farm_growth_med_active) {
      return {
        success: false,
        status: 409,
        error: 'ALREADY_ACTIVE',
        message: `${em('farm_growth_med')} Bạn đã chuẩn bị sẵn **Thuốc Kích Thích Tăng Trưởng (-25% thời gian chín)** cho vụ trồng/ấp trứng kế tiếp rồi!`,
      };
    }

    let deductedGrowthMed = false;
    if (!options.skipInventoryCheck) {
      const invRes = await adjustInventoryQtyAtomic(cleanId, 'farm_growth_med', 'consumable', -1, null, { client: db });
      if (!invRes.ok) {
        if (invRes.error === 'INSUFFICIENT_QTY') {
          return { success: false, status: 400, error: 'NO_ITEM', message: `Bạn không có ${em('farm_growth_med')} **Thuốc Kích Thích Tăng Trưởng**!` };
        }
        throw new Error(`Consume farm_growth_med failed: ${invRes.error || 'UNKNOWN'}`);
      }
      deductedGrowthMed = true;
    }

    try {
      const fbCfg = getRuntimeConfig('farm_bond');
      const growthMedReduceRate = Number(fbCfg.growthMedReducePct ?? FARM_GROWTH_MED_REDUCTION_RATE);
      const careSpeedupMs = Number(fbCfg.careSpeedupMin ?? 30) * 60000;
      if (growing.length > 0) {
        const pResults = await Promise.all(growing.map((p) => {
          const shiftMs = Math.round(p.seed.growth_hours * 3600000 * growthMedReduceRate);
          const newPlantedMs = new Date(p.planted_at || nowIso).getTime() - shiftMs;
          const { careCount } = computePlotTimings(p, p.seed, now);
          const nextMatureMs = newPlantedMs + p.seed.growth_hours * 3600000 - careCount * careSpeedupMs;
          return db.from('user_farm_plots').update({
            planted_at: new Date(newPlantedMs).toISOString(),
            status: now.getTime() >= nextMatureMs ? 'ready' : 'growing',
            updated_at: nowIso,
          }).eq('id', p.id);
        }));
        const pErr = pResults.find((r) => r?.error)?.error;
        if (pErr) throw new Error(pErr.message);
        if (deductedGrowthMed) invalidateInventoryCache(cleanId);
        return {
          success: true,
          item_id: 'farm_growth_med',
          affected_plots: growing.length,
          message: `${em('farm_growth_med')} Đã rải **Thuốc Kích Thích Tăng Trưởng (-25% thời gian chín)** lên **${growing.length} ô** đang phát triển!`,
        };
      }

      const { error: uErr } = await db.from('users').update({ farm_growth_med_active: true, updated_at: nowIso }).eq('user_id', cleanId);
      if (uErr) throw new Error(uErr.message);
      if (deductedGrowthMed) invalidateInventoryCache(cleanId);
    } catch (err) {
      if (deductedGrowthMed) {
        await adjustInventoryQtyAtomic(cleanId, 'farm_growth_med', 'consumable', 1, null, { client: db }).catch(() => {});
      }
      throw err;
    }
    return {
      success: true,
      item_id: 'farm_growth_med',
      queued_next_plant: true,
      message: `${em('farm_growth_med')} Đã chuẩn bị **Thuốc Kích Thích Tăng Trưởng (-25% thời gian chín)** cho vụ trồng/ấp trứng kế tiếp!`,
    };
  });
}

export async function useFarmYieldStarch(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID không hợp lệ.' };
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Cơ sở dữ liệu chưa sẵn sàng.' };

  return withFarmLock(cleanId, async () => {
    const now = options.now instanceof Date ? options.now : new Date();
    const nowIso = now.toISOString();
    const { user } = await ensureUserInitialized(cleanId, { username: options.username });
    if (user?.farm_yield_starch_active) {
      return {
        success: false,
        status: 409,
        error: 'ALREADY_ACTIVE',
        message: `${em('farm_yield_starch')} Bạn đã bật sẵn **Bột Tăng Sản Lượng (+30% LT & Linh Quả)** cho lần thu hoạch tới rồi!`,
      };
    }
    let deductedYieldStarch = false;
    if (!options.skipInventoryCheck) {
      const invRes = await adjustInventoryQtyAtomic(cleanId, 'farm_yield_starch', 'consumable', -1, null, { client: supabase });
      if (!invRes.ok) {
        if (invRes.error === 'INSUFFICIENT_QTY') {
          return { success: false, status: 400, error: 'NO_ITEM', message: `Bạn không có ${em('farm_yield_starch')} **Bột Tăng Sản Lượng**!` };
        }
        throw new Error(`Consume farm_yield_starch failed: ${invRes.error || 'UNKNOWN'}`);
      }
      deductedYieldStarch = true;
    }
    const { error: uErr } = await supabase.from('users').update({ farm_yield_starch_active: true, updated_at: nowIso }).eq('user_id', cleanId);
    if (uErr) {
      if (deductedYieldStarch) {
        await adjustInventoryQtyAtomic(cleanId, 'farm_yield_starch', 'consumable', 1, null, { client: supabase }).catch(() => {});
      }
      throw new Error(`Activate farm_yield_starch failed: ${uErr.message}`);
    }
    if (deductedYieldStarch) invalidateInventoryCache(cleanId);
    return {
      success: true,
      item_id: 'farm_yield_starch',
      message: `${em('farm_yield_starch')} Đã bật **Bột Tăng Sản Lượng**! Lần thu hoạch \`/farm\` kế tiếp nhận **+30% Linh Thạch & +30% Linh Quả**!`,
    };
  });
}

export async function runFarmAutoProtectAndAutomation(options = {}) {
  const db = options?.supabase || supabase;
  if (!db) return null;
  const now = options?.now instanceof Date ? options.now : new Date();
  const userIds = options?.userIds ?? null;
  const nowIso = now.toISOString();
  const scopedSet = Array.isArray(userIds) && userIds.length > 0 ? new Set(userIds) : null;

  // 1. Auto-Rescue (Bùa Bảo Vệ Nông Trại +2h, tối đa 1 lần/chu kỳ)
  let growQ = db.from('user_farm_plots').select('*').eq('status', 'growing').eq('protected_this_cycle', false);
  if (scopedSet) growQ = growQ.in('user_id', [...scopedSet]);
  const { data: protectCandidates } = await growQ;
  const nearWiltUsers = [...new Set((protectCandidates || [])
    .filter((r) => evaluateFarmAutoProtect(r, 1, now).shouldProtect)
    .map((r) => r.user_id))];

  for (const uid of nearWiltUsers) {
    const rescuedDm = await withFarmLock(uid, async () => {
      const { data: invRow } = await db
        .from('user_inventory')
        .select('quantity')
        .eq('user_id', uid)
        .eq('item_id', 'farm_protect_card')
        .maybeSingle();
      let qty = Number(invRow?.quantity || 0);
      if (qty <= 0) return null;

      const { data: plots } = await db
        .from('user_farm_plots')
        .select('*')
        .eq('user_id', uid)
        .eq('status', 'growing')
        .eq('protected_this_cycle', false);

      const rescued = [];
      let remainingQty = qty;
      for (const p of plots || []) {
        const res = evaluateFarmAutoProtect(p, remainingQty, now);
        if (!res.shouldProtect) continue;
        const invRes = await adjustInventoryQtyAtomic(uid, 'farm_protect_card', 'consumable', -1, null, { client: db });
        if (!invRes.ok) break;
        remainingQty = invRes.newQty;
        rescued.push({ slot_index: p.slot_index, seed: res.seed });
        const { error: pErr } = await db.from('user_farm_plots').update({
          last_cared_at: res.newLastCaredIso,
          protected_this_cycle: true,
          dm_wilt_stage: 0,
          updated_at: nowIso,
        }).eq('id', p.id);
        if (pErr) {
          await adjustInventoryQtyAtomic(uid, 'farm_protect_card', 'consumable', 1, null, { client: db }).catch(() => {});
          rescued.pop();
        }
      }
      if (rescued.length === 0) return null;
      invalidateInventoryCache(uid);

      return {
        success: true,
        has_notification: true,
        source: 'farm_protect',
        user_id: uid,
        dm_title: `${em('farm_protect_card')} BÙA BẢO VỆ NÔNG TRẠI ĐÃ CỨU ${rescued.length} Ô!`,
        dm_description: [
          ...rescued.map((r) => `• **Ô #${r.slot_index}:** ${r.seed.icon} **${r.seed.name}** đã được **gia hạn +2 giờ** trước khi héo!`),
          '',
          `${uiEm('ui_bulb_tip')} *Số Bùa Bảo Vệ còn lại: **${remainingQty}** (Tối đa 1 lần cứu / chu kỳ).*`,
        ].join('\n'),
        dm_color: '#10b981',
        remaining_users: Math.max(0, nearWiltUsers.length - 1),
      };
    });
    if (rescuedDm) return rescuedDm;
  }

  // 2. Auto-Protect Lò Luyện Đan (nhanh tay cứu +2h trước cháy nổ)
  const alchemyRescue = await runAlchemyAutoProtect({ now, userIds }).catch(() => null);
  if (alchemyRescue?.has_notification) return alchemyRescue;

  // 3. Thẻ Tự Động Chăm Farm 24h (auto-tưới -30p, auto-thu hoạch & tự trồng lại nếu bật /autofarm)
  let autoQ = db.from('users').select('user_id, linh_thach, farm_essence, farm_slots_unlocked, farm_auto_until, farm_yield_starch_active, autofarm_enabled, autofarm_seed_id, autofarm_egg_id').gt('farm_auto_until', nowIso);
  if (scopedSet) autoQ = autoQ.in('user_id', [...scopedSet]);
  const { data: autoUsers } = await autoQ;

  for (const au of autoUsers || []) {
    const autoDm = await withFarmLock(au.user_id, async () => {
      const { data: uRow, error: uErr } = await db
        .from('users')
        .select('user_id, linh_thach, farm_essence, farm_slots_unlocked, farm_auto_until, farm_yield_starch_active, autofarm_enabled, autofarm_seed_id, autofarm_egg_id')
        .eq('user_id', au.user_id)
        .maybeSingle();
      const autoUntilMs = uRow?.farm_auto_until ? new Date(uRow.farm_auto_until).getTime() : 0;
      if (uErr || !uRow || !(autoUntilMs > now.getTime())) {
        return null;
      }

      const { plots } = await loadAndSyncPlots(uRow.user_id, uRow.farm_slots_unlocked, now, db);
      const duePlots = plots.filter((p) => p.needs_care);
      const { wateredSlots } = await waterDuePlotsAndAdvance(duePlots, now, nowIso, db);

      const freshSnap = wateredSlots.length > 0
        ? await loadAndSyncPlots(uRow.user_id, uRow.farm_slots_unlocked, now, db)
        : { plots };
      const readyPlots = freshSnap.plots.filter((p) => p.computed_status === 'ready' && p.seed);
      let gainLt = 0;
      let gainEss = 0;
      let postHarvestBal = Number(uRow.linh_thach || 0);
      let autoCrossResetDrops = [];
      if (readyPlots.length > 0) {
        const hRes = await harvestReadyPlotsAndReset({
          userId: uRow.user_id,
          userRow: uRow,
          readyPlots,
          now,
          nowIso,
          trackQuest: false,
          db,
        });
        gainLt = hRes.gainLt;
        gainEss = hRes.gainEssence;
        postHarvestBal = Number(hRes.nextBal ?? (Number(uRow.linh_thach || 0) + gainLt));
        autoCrossResetDrops = hRes.crossResetDrops || [];
      }

      let replantedCount = 0;
      let replantCost = 0;
      if (readyPlots.length > 0 && uRow.autofarm_enabled) {
        let curBal = postHarvestBal;
        const replantIds = [];
        for (const rp of readyPlots) {
          const targetSeedId = rp.plot_type === 'linh_cac' ? uRow.autofarm_egg_id : uRow.autofarm_seed_id;
          const sMeta = targetSeedId ? resolveSeedQuery(targetSeedId) : null;
          if (!sMeta || (sMeta.plot_type === 'linh_cac') !== (rp.plot_type === 'linh_cac') || curBal < sMeta.cost_lt) continue;
          curBal -= sMeta.cost_lt;
          replantCost += sMeta.cost_lt;
          replantedCount += 1;
          replantIds.push({ id: rp.id, seed_id: sMeta.seed_id, cost_lt: sMeta.cost_lt });
        }
        if (replantIds.length > 0 && replantCost > 0) {
          const ltRes = await adjustUserLinhThachAtomic(uRow.user_id, -replantCost, { client: db });
          if (ltRes.ok) {
            const updResults = await Promise.all(replantIds.map(async (r) => {
              try {
                const res = await db.from('user_farm_plots').update({
                  seed_id: r.seed_id,
                  status: 'growing',
                  planted_at: nowIso,
                  last_cared_at: nowIso,
                  care_count: 0,
                  dm_care_notified: false,
                  dm_wilt_stage: 0,
                  protected_this_cycle: false,
                  pet_auto_rolled_cycle: null,
                  updated_at: nowIso,
                }).eq('id', r.id);
                return { item: r, error: res?.error || null };
              } catch (err) {
                return { item: r, error: err || new Error('REPLANT_UPDATE_EXCEPTION') };
              }
            }));
            const failedUpdates = updResults.filter((x) => x.error);
            if (failedUpdates.length > 0) {
              const refundLt = failedUpdates.reduce((sum, x) => sum + Number(x.item.cost_lt || 0), 0);
              if (refundLt > 0) {
                await adjustUserLinhThachAtomic(uRow.user_id, refundLt, { client: db }).catch(() => {});
              }
              replantedCount = Math.max(0, replantedCount - failedUpdates.length);
              replantCost = Math.max(0, replantCost - refundLt);
            }
          } else {
            replantedCount = 0;
            replantCost = 0;
          }
        }
      }

      if (wateredSlots.length === 0 && readyPlots.length === 0) return null;
      const lines = [];
      if (wateredSlots.length > 0) {
        lines.push(`• ${em('su_el_thuy')} **Đã tự tưới/cho ăn (-30p):** Ô ${wateredSlots.join(', ')}`);
      }
      if (readyPlots.length > 0) {
        const replantNote = replantedCount > 0 ? ` • Tự trồng lại **${replantedCount} ô** (-\`${replantCost}\` LT)` : ` *(Vào \`/farm\` để gieo vụ mới)*`;
        lines.push(`• ${farmEmoji('farm_essence')} **Đã tự thu hoạch (${readyPlots.length} ô):** **+${gainLt.toLocaleString('vi-VN')}** ${em('su_linhthach')} • **+${gainEss.toLocaleString('vi-VN')}** Linh Quả${replantNote}`);
        for (const cid of autoCrossResetDrops) {
          lines.push(`• ${em(cid)} **Cơ Duyên Cây Trồng 24h:** Nhặt được **+1 ${RESET_CARD_NAMES[cid] || cid}**!`);
        }
      }
      return {
        success: true,
        has_notification: true,
        source: 'farm_auto_card',
        user_id: uRow.user_id,
        dm_title: `${em('farm_auto_card')} QUẢN GIA NÔNG TRẠI TỰ ĐỘNG BÁO CÁO`,
        dm_description: lines.join('\n'),
        dm_color: '#10b981',
        remaining_users: 0,
      };
    });
    if (autoDm) return autoDm;
  }

  // 4. Linh Thú Tự Chăm Sóc (tưới nước -30p & chống héo) + Tự Thu Hoạch theo Thiện Cảm
  // (Tier 5..9: 25/35/45/60/75%, Chân Thần 10/10: 100%) khi user KHÔNG dùng Thẻ Tự Động 24h
  let petPlotQ = db
    .from('user_farm_plots')
    .select('*')
    .in('status', ['growing', 'ready'])
    .order('user_id', { ascending: true })
    .order('slot_index', { ascending: true });
  if (scopedSet) petPlotQ = petPlotQ.in('user_id', [...scopedSet]);
  const { data: candPlotRows } = await petPlotQ;

  const autoCardSet = new Set((autoUsers || []).map((x) => x.user_id));
  const petCandidateUserIds = new Set();
  for (const row of candPlotRows || []) {
    if (!row?.user_id || autoCardSet.has(row.user_id)) continue;
    const snap = computePlotSnapshot(row, now);
    const hasCareCand = snap.needs_care && row.pet_auto_rolled_cycle !== getPetCareCycleKey(row);
    const hasReadyCand = snap.computed_status === 'ready' && snap.mature_at_iso && row.pet_auto_rolled_cycle !== snap.mature_at_iso;
    if (hasCareCand || hasReadyCand) {
      petCandidateUserIds.add(row.user_id);
    }
  }

  for (const uid of petCandidateUserIds) {
    const petDm = await withFarmLock(uid, async () => {
      const { data: uRow } = await db
        .from('users')
        .select('user_id, linh_thach, farm_essence, farm_slots_unlocked, farm_auto_until, farm_yield_starch_active')
        .eq('user_id', uid)
        .maybeSingle();
      const autoUntilMs = uRow?.farm_auto_until ? new Date(uRow.farm_auto_until).getTime() : 0;
      if (!uRow || (Number.isFinite(autoUntilMs) && autoUntilMs > now.getTime())) return null;

      // Chặn Pet đang Trọng Thương (`injured`) hoặc đang đi Khám Phá (`exploring`) tự chăm/thu hoạch nông trại
      const bondInfo = await getActivePetBondBuffs(uid, { excludeExploring: true, client: db }).catch(() => null);
      if (
        !bondInfo?.hasPet
        || bondInfo.petStatus === 'exploring'
        || bondInfo.petStatus === 'injured'
        || Number(bondInfo?.buffs?.autoFarmChancePct || 0) <= 0
      ) return null;

      const { plots } = await loadAndSyncPlots(uid, uRow.farm_slots_unlocked, now, db);
      const dueUnrolled = plots.filter((p) => p.needs_care && p.pet_auto_rolled_cycle !== getPetCareCycleKey(p));
      let wateredSlots = [];
      let careChancePct = Number(bondInfo.buffs.autoFarmChancePct || 0);

      if (dueUnrolled.length > 0) {
        const careRoll = evaluatePetFarmAutoHarvestCycle({
          tier: bondInfo.tier,
          isEvolved: bondInfo.isEvolved,
          petType: bondInfo.petType,
          rolledAlready: false,
        });
        careChancePct = careRoll.chancePct;
        if (careRoll.success) {
          ({ wateredSlots } = await waterDuePlotsAndAdvance(dueUnrolled, now, nowIso, db));
        } else {
          await Promise.all(dueUnrolled.map((p) =>
            db.from('user_farm_plots').update({
              pet_auto_rolled_cycle: getPetCareCycleKey(p),
              updated_at: nowIso,
            }).eq('id', p.id),
          ));
        }
      }

      const freshSnap = wateredSlots.length > 0
        ? await loadAndSyncPlots(uid, uRow.farm_slots_unlocked, now, db)
        : { plots };
      const readyUnrolled = freshSnap.plots.filter((p) => p.computed_status === 'ready' && p.seed && p.mature_at_iso && p.pet_auto_rolled_cycle !== p.mature_at_iso);

      let harvestedRes = null;
      let companionGift = null;
      let harvestChancePct = Number(bondInfo.buffs.autoFarmChancePct || 0);

      if (readyUnrolled.length > 0) {
        const harvestRoll = evaluatePetFarmAutoHarvestCycle({
          tier: bondInfo.tier,
          isEvolved: bondInfo.isEvolved,
          petType: bondInfo.petType,
          rolledAlready: false,
        });
        harvestChancePct = harvestRoll.chancePct;
        if (harvestRoll.success) {
          harvestedRes = await harvestReadyPlotsAndReset({
            userId: uid,
            userRow: uRow,
            readyPlots: readyUnrolled,
            now,
            nowIso,
            trackQuest: true,
            db,
          });
          companionGift = bondInfo.petRow
            ? await rollPetCompanionReward({ userId: uid, pet: bondInfo.petRow, context: 'farm_harvest' }).catch(() => null)
            : null;
        } else {
          await Promise.all(readyUnrolled.map((p) =>
            db.from('user_farm_plots').update({
              pet_auto_rolled_cycle: p.mature_at_iso,
              updated_at: nowIso,
            }).eq('id', p.id),
          ));
        }
      }

      if (wateredSlots.length === 0 && !harvestedRes) return null;

      const lines = [];
      if (wateredSlots.length > 0) {
        lines.push(`• ${em('su_el_thuy')} **Tưới Nước / Cho Ăn Chống Héo (-30p):** **${bondInfo.petName}** *(Bậc ${bondInfo.tier}/${bondInfo.maxTier} • \`${careChancePct}%\`)* đã chăm **${wateredSlots.length} ô** (${wateredSlots.join(', ')})!`);
      }
      if (harvestedRes) {
        lines.push(`• **Tự Thu Hoạch (${bondInfo.petName} — Bậc ${bondInfo.tier}/${bondInfo.maxTier} • \`${harvestChancePct}%\`):** Đã thu **${readyUnrolled.length} ô** chín!`);
        lines.push(`• ${farmEmoji('farm_essence')} **Thu Về:** **+${harvestedRes.gainLt.toLocaleString('vi-VN')}** ${em('su_linhthach')} • **+${harvestedRes.gainEssence.toLocaleString('vi-VN')}** Linh Quả`);
        if (companionGift) {
          lines.push(`• ${em('bond_gift_box', em('su_gift'))} **Quà Đồng Hành Kèm Theo:** ${companionGift.summaryText}!`);
        }
        for (const cid of (harvestedRes.crossResetDrops || [])) {
          lines.push(`• ${em(cid)} **Cơ Duyên Cây Trồng 24h:** Nhặt được **+1 ${RESET_CARD_NAMES[cid] || cid}**!`);
        }
        lines.push(`• *Vào \`/farm\` để gieo vụ mới nhé!*`);
      }

      const dmTitle = wateredSlots.length > 0 && harvestedRes
        ? `${em('bond_auto_farm', em('farm_harvest'))} LINH THÚ ĐÃ TỰ CHĂM & THU HOẠCH FARM!`
        : harvestedRes
          ? `${em('bond_auto_farm', em('farm_harvest'))} LINH THÚ ĐÃ TỰ THU HOẠCH NÔNG TRẠI!`
          : `${em('su_el_thuy')} LINH THÚ ĐÃ TỰ CHĂM SÓC NÔNG TRẠI!`;

      return {
        success: true,
        has_notification: true,
        source: 'pet_bond_auto_farm',
        user_id: uid,
        dm_title: dmTitle,
        dm_description: lines.join('\n'),
        dm_color: '#ec4899',
        remaining_users: 0,
      };
    });
    if (petDm) return petDm;
  }

  return null;
}

/**
 * Lấy & đánh dấu lô thông báo DM nông trại kế tiếp (gom theo từng người chơi).
 */
export async function claimNextFarmDmNotification(options = {}) {
  const runTask = async () => {
    const db = options?.supabase || supabase;
    if (!db) return { success: false, status: 503, error: 'DB_UNAVAILABLE', has_notification: false };
    const now = options.now instanceof Date ? options.now : new Date();
    const nowIso = now.toISOString();
    const scopedUserIds = Array.isArray(options.userIds)
      ? options.userIds.map((id) => String(id || '').trim()).filter((id) => /^\d{17,20}$/.test(id))
      : null;

    if (now.getTime() - Date.now() > 5 * 60000 && (!scopedUserIds || scopedUserIds.length === 0)) {
      throw new Error('REFUSED_FUTURE_CLOCK_WITHOUT_USER_SCOPE');
    }

    const preHookDm = await runFarmAutoProtectAndAutomation({ now, userIds: scopedUserIds, supabase: db });
    if (preHookDm?.has_notification) {
      return preHookDm;
    }

    let query = db
      .from('user_farm_plots')
      .select('*')
      .eq('status', 'growing')
      .order('user_id', { ascending: true })
      .order('slot_index', { ascending: true });
    if (scopedUserIds && scopedUserIds.length > 0) {
      query = query.in('user_id', scopedUserIds);
    }

    const { data: growingRows, error } = await query;

    if (error) {
      return { success: false, status: 500, error: error.message, has_notification: false };
    }

    const transitionUsers = new Set();
    const candidateUsers = new Set();

    for (const row of growingRows || []) {
      const ev = evaluatePlotReminder(row, now);
      if (ev.transitionStatus && row.id) {
        transitionUsers.add(row.user_id);
      } else if (ev.alert) {
        candidateUsers.add(row.user_id);
      }
    }

    let syncedTransitions = 0;
    for (const tUid of transitionUsers) {
      syncedTransitions += await withFarmLock(tUid, async () => {
        const { data: userRows } = await db
          .from('user_farm_plots')
          .select('*')
          .eq('user_id', tUid)
          .eq('status', 'growing')
          .order('slot_index', { ascending: true });
        let count = 0;
        for (const r of userRows || []) {
          const ev = evaluatePlotReminder(r, now);
          if (ev.transitionStatus && r.id) {
            await db
              .from('user_farm_plots')
              .update({ status: ev.transitionStatus, updated_at: nowIso })
              .eq('id', r.id);
            count += 1;
          }
        }
        return count;
      });
    }

    const userIds = Array.from(candidateUsers);
    for (let idx = 0; idx < userIds.length; idx += 1) {
      const targetUid = userIds[idx];
      const claimed = await withFarmLock(targetUid, async () => {
        const { data: userRows } = await db
          .from('user_farm_plots')
          .select('*')
          .eq('user_id', targetUid)
          .eq('status', 'growing')
          .order('slot_index', { ascending: true });

        const freshAlerts = [];
        for (const r of userRows || []) {
          const ev = evaluatePlotReminder(r, now);
          if (ev.alert) freshAlerts.push(ev.alert);
        }
        if (freshAlerts.length === 0) return null;

        await Promise.all(
          freshAlerts.map((a) =>
            db
              .from('user_farm_plots')
              .update({
                dm_care_notified: a.next_dm_care_notified,
                dm_wilt_stage: a.next_dm_wilt_stage,
                updated_at: nowIso,
              })
              .eq('id', a.row_id),
          ),
        );

        return formatFarmDmPayload(targetUid, freshAlerts, Math.max(0, userIds.length - idx - 1));
      });

      if (claimed) return claimed;
    }

    const alchemyDm = await claimNextAlchemyDmNotification({
      now,
      ...(scopedUserIds && scopedUserIds.length > 0 ? { userIds: scopedUserIds } : {}),
    }).catch(() => null);
    if (alchemyDm?.has_notification) {
      return {
        ...alchemyDm,
        synced_transitions: syncedTransitions,
      };
    }

    return {
      success: true,
      has_notification: false,
      synced_transitions: syncedTransitions,
      remaining_users: 0,
    };
  };

  const nextRun = dmClaimQueue.then(runTask, runTask);
  dmClaimQueue = nextRun.catch(() => null);
  return nextRun;
}

export function normalizeAutofarmBoolInput(raw) {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw === 'boolean') return raw;
  const trimmed = String(raw).trim();
  if (!trimmed || /^\{[^{}]+\}$/.test(trimmed)) return undefined;
  const lower = trimmed.toLowerCase();
  if (lower === 'true') return true;
  if (lower === 'false') return false;
  return 'INVALID';
}

function normalizeAutofarmSlotInput(raw) {
  if (raw === undefined || raw === null) return undefined;
  const trimmed = String(raw).trim();
  if (!trimmed || /^\{[^{}]+\}$/.test(trimmed)) return undefined;
  const lower = trimmed.toLowerCase();
  if (lower === 'clear' || lower === 'none') return null;
  return trimmed;
}

export async function getAutoFarmSettings(userId, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  const db = opts?.supabase || supabase;
  if (!cleanId || !db) {
    return { success: false, title: 'Lỗi', description: 'Không thể tải cấu hình AutoFarm.' };
  }
  const { data: u, error } = await db
    .from('users')
    .select('farm_auto_until, autofarm_enabled, autofarm_seed_id, autofarm_egg_id')
    .eq('user_id', cleanId)
    .maybeSingle();
  if (error) {
    return {
      success: false,
      title: 'Lỗi tải cấu hình',
      description: 'Không thể tải cấu hình AutoFarm lúc này. Vui lòng thử lại sau.',
    };
  }
  const autoMs = u?.farm_auto_until ? new Date(u.farm_auto_until).getTime() : 0;
  const remainMs = Math.max(0, autoMs - Date.now());
  const enabled = Boolean(u?.autofarm_enabled);
  const seedMeta = u?.autofarm_seed_id ? resolveSeedQuery(u.autofarm_seed_id) : null;
  const eggMeta = u?.autofarm_egg_id ? resolveSeedQuery(u.autofarm_egg_id) : null;

  return {
    success: true,
    autofarm_enabled: enabled,
    autofarm_seed_id: u?.autofarm_seed_id || null,
    autofarm_egg_id: u?.autofarm_egg_id || null,
    auto_card_active: remainMs > 0,
    title: `${em('farm_auto_card')} Cài Đặt Tự Động Trồng Lại (/autofarm)`,
    description:
      `• **Thẻ Tự Động Chăm Farm 24h:** ${remainMs > 0 ? `Đang bật *(còn ${formatRemainShort(remainMs)})*` : 'Chưa kích hoạt *(dùng `/use` hoặc `/equip` thẻ 24h)*'}\n` +
      `• **Tự Trồng Lại Sau Thu Hoạch:** ${enabled ? 'Đang BẬT' : 'Đang TẮT'}\n` +
      `• **Giống Linh Điền Mặc Định:** ${seedMeta ? `${seedMeta.icon} **${seedMeta.name}**` : '*Chưa chọn*'}\n` +
      `• **Trứng Linh Các Mặc Định:** ${eggMeta ? `${eggMeta.icon} **${eggMeta.name}**` : '*Chưa chọn*'}\n\n` +
      `*Khi Thẻ 24h còn hạn và Tự Trồng Lại đang BẬT, Quản Gia sẽ tự động trừ LT mua đúng loại giống/trứng đã chọn để gieo lại ngay sau khi thu hoạch!*`,
  };
}

export async function updateAutoFarmSettings(userId, { enabled, seedId, eggId } = {}, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  const db = opts?.supabase || supabase;
  if (!cleanId || !db) {
    return { success: false, title: 'Lỗi', description: 'Không thể cập nhật AutoFarm.' };
  }
  const normEnabled = normalizeAutofarmBoolInput(enabled);
  if (normEnabled === 'INVALID') {
    return {
      success: false,
      title: 'Trạng thái không hợp lệ',
      description: 'Giá trị `trang_thai` chỉ nhận `true` (Bật) hoặc `false` (Tắt).',
    };
  }
  const cleanSeed = normalizeAutofarmSlotInput(seedId);
  const cleanEgg = normalizeAutofarmSlotInput(eggId);

  if (typeof normEnabled !== 'boolean' && cleanSeed === undefined && cleanEgg === undefined) {
    return getAutoFarmSettings(cleanId, opts);
  }

  return withFarmLock(cleanId, async () => {
    const patch = { updated_at: new Date().toISOString() };
    if (typeof normEnabled === 'boolean') patch.autofarm_enabled = normEnabled;
    if (cleanSeed !== undefined) {
      if (cleanSeed === null) {
        patch.autofarm_seed_id = null;
      } else {
        const s = resolveSeedQuery(cleanSeed);
        if (!s || s.plot_type === 'linh_cac') {
          return { success: false, title: 'Giống không hợp lệ', description: 'Vui lòng chọn Hạt Giống thuộc khu Linh Điền.' };
        }
        patch.autofarm_seed_id = s.seed_id;
      }
    }
    if (cleanEgg !== undefined) {
      if (cleanEgg === null) {
        patch.autofarm_egg_id = null;
      } else {
        const e = resolveSeedQuery(cleanEgg);
        if (!e || e.plot_type !== 'linh_cac') {
          return { success: false, title: 'Trứng không hợp lệ', description: 'Vui lòng chọn Trứng thuộc khu Linh Thú Các.' };
        }
        patch.autofarm_egg_id = e.seed_id;
      }
    }

    const { data: existingUser, error: existErr } = await db
      .from('users')
      .select('user_id')
      .eq('user_id', cleanId)
      .maybeSingle();
    if (existErr) {
      return { success: false, title: 'Lỗi lưu cấu hình', description: existErr.message };
    }
    if (!existingUser) {
      const initRes = await ensureUserInitializedWithClient(db, cleanId);
      if (!initRes?.user) {
        return {
          success: false,
          title: 'Lỗi khởi tạo hồ sơ',
          description: 'Không thể khởi tạo hồ sơ tu sĩ để lưu cấu hình AutoFarm.',
        };
      }
    }

    const { error } = await db.from('users').update(patch).eq('user_id', cleanId);
    if (error) return { success: false, title: 'Lỗi lưu cấu hình', description: error.message };
    return getAutoFarmSettings(cleanId, opts);
  });
}
