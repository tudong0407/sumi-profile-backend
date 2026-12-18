/**
 * src/services/economyService.js
 * Hệ thống Kinh Tế Linh Thạch:
 * - /daily: Điểm danh nhận 40–60 Linh Thạch + Streak 7 ngày (theo ngày UTC+7).
 * - /doiqua: Phế Tu Vi Đổi Linh Bảo (1.000 EXP -> 100 LT), CHO PHÉP TỤT CẤP đến tối thiểu Lv.1, 0 EXP.
 * - /roll: Gacha Pháp Bảo / Linh Thú / Role (135 Linh Thạch/lượt, 1.200/10 lượt; Lãnh Địa 150/1.350 LT).
 */

import { supabase as _supabase } from '../config/supabase.js';
let supabase = _supabase;
export function __setSupabaseMockForEconomy(mockClient) {
  supabase = mockClient === undefined ? _supabase : mockClient;
}
import {
  EQUIPMENT_CATALOG,
  EQUIPMENT_BY_ID,
  PET_CATALOG,
  PET_BY_TYPE,
  LEVEL_ROLE_MILESTONES,
  MYTHIC_UNIQUE_ITEM_IDS,
  MYTHIC_UNIQUE_PET_TYPES,
  DOMAIN_CATALOG,
  DIVINE_SENSE_CATALOG,
  DIVINE_REALM_CATALOG,
  MYTHIC_UNIQUE_DOMAIN_IDS,
  MYTHIC_UNIQUE_SENSE_IDS,
  MYTHIC_UNIQUE_REALM_IDS,
  CHITON_ROLES,
  GACHA_ROLE_CATALOG,
  ROLE_GACHA_DURATION_TIERS,
  ROLE_SUPREME_DURATION_TIERS,
  MAX_ROLE_ACCUMULATED_DAYS,
  ROLE_PERM_DUP_REFUND_LT,
  computeRoleDurationWithCap,
  getClanLevelConfig,
  rollDefaultEnchantGrade,
  computeCosmeticBuffTotals,
} from '../data/catalog.js';
import {
  getEffectiveLuckAndFortune,
  consumeLuckCharges,
  formatLuckSummaryLines,
  computeDailyStreakLuckPct,
} from './luckAndFortuneService.js';
import { getActivePetBondBuffs } from './petBondService.js';
import {
  em,
  uiEm,
  tierEmoji,
  roleTierEmoji,
  roleIconEmoji,
  itemEmoji,
  petEmoji,
  realmEmoji,
  gradeEmoji,
  domainEmoji,
  senseEmoji,
  realmEmojiById,
} from '../config/emojiHelper.js';
import {
  sanitizeUserId,
  getRealmByLevel,
  getExpForNextLevel,
  getMaxRoleSlotsByLevel,
  ensureUserInitialized,
  ensureUserInitializedWithClient,
  pickCleanDisplayValue,
  ROLE_PERKS_MAP,
  computeRoleBuffTotals,
  computeRoleBuffTotalsFromList,
  sanitizeRolePerkForDb,
} from './profileService.js';
import { invalidateUniqueItemCard } from './staticAssetCacheService.js';
import { invalidateUniqueOwnersMapCache } from './wikiService.js';
import { getGachaDismantleValue, invalidateInventoryCache } from './inventoryService.js';
import { DOMAIN_DISMANTLE_VALUES } from './domainService.js';
import { trackQuestActivity } from './questService.js';
import { getRuntimeConfig } from './runtimeConfigService.js';
import { withGlobalUserLock, isUserLocked, parsePositiveSafeInt } from '../utils/userMutex.js';
import { adjustUserLinhThachAtomic, adjustInventoryQtyAtomic } from '../utils/atomicLedger.js';
import {
  rollSignatureGacha,
  getEffectiveSignaturePricing,
  SIGNATURE_LT_PER_TICKET,
  SIGNATURE_LT_10X_COST,
} from './signatureRelicService.js';
import {
  isFuyumiExempt,
  getDiscordSnowflakeAgeDays,
  isUserTangquaFrozen,
} from './antiCloneService.js';
import { getQuanliWeekKey } from '../data/v20ShopCatalog.js';
import { pickWeightedUniquePet } from '../utils/uniquePetRollHelper.js';

export const DEFAULT_AUTOSELL_CONFIG = {
  common: false,
  rare: false,
  epic: false,
  keep_new: false,
};

export const MYTHIC_PITY_THRESHOLD = 450;
export const PITY_UNIQUE_CHANCE = 0.025;
export const PITY_ENABLED_POOLS = ['pet', 'equipment', 'domain'];

export function normalizePityState(raw) {
  let obj = raw;
  if (typeof raw === 'string') {
    try { obj = JSON.parse(raw); } catch { obj = {}; }
  }
  if (!obj || typeof obj !== 'object') obj = {};
  return {
    pet: Math.max(0, Math.floor(Number(obj.pet) || 0)),
    equipment: Math.max(0, Math.floor(Number(obj.equipment) || 0)),
    domain: Math.max(0, Math.floor(Number(obj.domain) || 0)),
  };
}

export function advanceMythicPityStep(pityObj, pool, naturalRarityKey, rng = Math.random) {
  const nextPity = normalizePityState(pityObj);
  if (!PITY_ENABLED_POOLS.includes(pool)) {
    return { nextPity, rarityKey: naturalRarityKey, pityTriggered: false, wantUnique: null };
  }
  const gachaCfg = getRuntimeConfig('gacha');
  const pityThreshold = Number(gachaCfg.pityThreshold ?? MYTHIC_PITY_THRESHOLD);
  const pityUniqueChance = Number(gachaCfg.pityUniqueChance ?? PITY_UNIQUE_CHANCE);
  nextPity[pool] += 1;
  if (nextPity[pool] >= pityThreshold) {
    nextPity[pool] = 0;
    const wantUnique = rng() < pityUniqueChance;
    return { nextPity, rarityKey: 'mythic', pityTriggered: true, wantUnique };
  }
  if (naturalRarityKey === 'mythic' || naturalRarityKey === 'supreme') {
    nextPity[pool] = 0;
  }
  return { nextPity, rarityKey: naturalRarityKey, pityTriggered: false, wantUnique: null };
}

export function normalizeAutoSellConfig(raw) {
  if (typeof raw === 'string') {
    const preset = raw.trim().toLowerCase();
    if (!preset || preset === 'default' || /^\{[^{}"]+\}$/.test(preset)) {
      return { ...DEFAULT_AUTOSELL_CONFIG };
    }
    if (preset === 'off' || preset === 'none' || preset === 'tat') {
      return { common: false, rare: false, epic: false, keep_new: false };
    }
    if (preset === 'common' || preset === 'pham' || preset === 'pham_pham') {
      return { common: true, rare: false, epic: false, keep_new: false };
    }
    if (preset === 'rare' || preset === 'common_rare' || preset === 'linh' || preset === 'linh_pham') {
      return { common: true, rare: true, epic: false, keep_new: false };
    }
    if (preset === 'epic' || preset === 'common_rare_epic' || preset === 'tien' || preset === 'tien_pham' || preset === 'all') {
      return { common: true, rare: true, epic: true, keep_new: false };
    }
    if (preset === 'keep_new' || preset === 'giu_mon_moi') {
      return { common: true, rare: true, epic: true, keep_new: true };
    }
  }
  let obj = raw;
  if (typeof raw === 'string') {
    try { obj = JSON.parse(raw); } catch { obj = {}; }
  }
  if (!obj || typeof obj !== 'object') obj = {};
  return {
    common: Boolean(obj.common),
    rare: Boolean(obj.rare),
    epic: Boolean(obj.epic),
    keep_new: Boolean(obj.keep_new),
  };
}

function parseAutoSellToggle(val) {
  if (val === undefined || val === null) return undefined;
  if (typeof val === 'boolean') return val;
  const s = String(val).trim().toLowerCase();
  if (!s || /^\{[^{}"]+\}$/.test(s)) return undefined;
  if (['yes', 'true', '1', 'on', 'bat', 'bật', 'co', 'có'].includes(s)) return true;
  if (['no', 'false', '0', 'off', 'tat', 'tắt', 'khong', 'không'].includes(s)) return false;
  return undefined;
}

function formatAutoSellStatusLines(cfg) {
  const badge = (on) => (on ? `${uiEm('ui_toggle_on')} **BẬT** *(Tự bán)*` : `${uiEm('ui_toggle_off')} **TẮT** *(Giữ lại)*`);
  return [
    `• ${tierEmoji('common')} **Phàm Phẩm** (\`pham_pham\`): ${badge(cfg.common)}`,
    `• ${tierEmoji('rare')} **Linh Phẩm** (\`linh_pham\`): ${badge(cfg.rare)}`,
    `• ${tierEmoji('epic')} **Tiên Phẩm** (\`tien_pham\`): ${badge(cfg.epic)}`,
    `• ${tierEmoji('mythic')} **Thần Thoại:** ${uiEm('ui_lock')} **Luôn Bảo Vệ** *(Không bao giờ tự bán)*`,
    `• ${em('su_sparkle')} **Giữ Món Mới (\`giu_mon_moi\`):** ${cfg.keep_new ? `${uiEm('ui_toggle_on')} **BẬT** *(Giữ bản đầu tiên chưa sở hữu, chỉ bán khi trùng)*` : `${uiEm('ui_toggle_off')} **TẮT** *(Bán ngay cả khi chưa sở hữu)*`}`,
  ].join('\n');
}

export async function getAutoSellConfig(userId, options = {}) {
  return updateAutoSellConfig(userId, { ...options, viewOnly: true });
}

export async function updateAutoSellConfig(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  }
  return withLock(cleanId, async () => {
    if (!supabase) {
      return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Supabase chưa sẵn sàng.' };
    }
    const { user } = await ensureUserInitialized(cleanId, {
      username: pickCleanDisplayValue(options.username, options.fallbackUsername),
      avatarUrl: pickCleanDisplayValue(options.avatarUrl),
    });
    if (!user) return { success: false, status: 500, error: 'USER_INIT_FAILED', message: 'Không thể khởi tạo hồ sơ.' };

    const cur = normalizeAutoSellConfig(user.autosell_config);
    const pCommon = parseAutoSellToggle(options.common ?? options.pham_pham ?? options.phampham);
    const pRare = parseAutoSellToggle(options.rare ?? options.linh_pham ?? options.linhpham);
    const pEpic = parseAutoSellToggle(options.epic ?? options.tien_pham ?? options.tienpham);
    const pKeepNew = parseAutoSellToggle(options.keep_new ?? options.keepNew ?? options.giu_mon_moi ?? options.giumonmoi);

    const hasChange = !options.viewOnly && (
      pCommon !== undefined || pRare !== undefined || pEpic !== undefined || pKeepNew !== undefined
    );

    const next = hasChange
      ? {
          common: pCommon !== undefined ? pCommon : cur.common,
          rare: pRare !== undefined ? pRare : cur.rare,
          epic: pEpic !== undefined ? pEpic : cur.epic,
          keep_new: pKeepNew !== undefined ? pKeepNew : cur.keep_new,
        }
      : cur;

    if (hasChange) {
      const { error } = await supabase
        .from('users')
        .update({ autosell_config: next, updated_at: new Date().toISOString() })
        .eq('user_id', cleanId);
      if (error) throw new Error(`AutoSell update failed: ${error.message}`);
    }

    return {
      success: true,
      mode: hasChange ? 'updated' : 'view',
      config: next,
      title: `${em('su_gacha_dice')} CẤU HÌNH TỰ ĐỘNG BÁN KHI /ROLL`,
      description: [
        hasChange
          ? 'Đã cập nhật quy tắc **AutoSell** áp dụng tự động cho cả **4 bể `/roll`** *(Pháp Bảo • Linh Thú • Linh Vực • Role)*:'
          : 'Trạng thái **AutoSell** hiện tại của bạn khi quay `/roll` *(chỉ giữ bậc Thần Thoại & tự kế thừa Tư Chất cao hơn trước khi bán)*:',
        '',
        formatAutoSellStatusLines(next),
        '',
        `${uiEm('ui_bulb_tip')} *Cách đổi nhanh:* \`/autosell pham_pham:Bật linh_pham:Bật giu_mon_moi:Tắt\``,
      ].join('\n'),
      message: `${hasChange ? 'Đã cập nhật' : 'Trạng thái'} AutoSell: Phàm=${next.common ? 'BẬT' : 'TẮT'} • Linh=${next.rare ? 'BẬT' : 'TẮT'} • Tiên=${next.epic ? 'BẬT' : 'TẮT'} • Giữ món mới=${next.keep_new ? 'BẬT' : 'TẮT'}`,
      footer: '',
    };
  });
}

export const DAILY_BASE_MIN = 110;
export const DAILY_BASE_MAX = 160;
export const DAILY_STREAK_LT_STEP_DAYS = 10;
export const DAILY_STREAK_LT_STEP_PCT = 5;
export const DAILY_STREAK_LT_MAX_PCT = 200;

export function computeDailyLongStreakLtPct(streak = 0) {
  const s = Math.max(0, Number(streak) || 0);
  const maxPct = Number(getRuntimeConfig('economy_misc').dailyLongStreakCapPct ?? DAILY_STREAK_LT_MAX_PCT);
  return Math.min(maxPct, Math.floor(s / DAILY_STREAK_LT_STEP_DAYS) * DAILY_STREAK_LT_STEP_PCT);
}
export const DOIQUA_EXP_UNIT = 1000;
export const DOIQUA_LINH_THACH_PER_UNIT = 100;
export const ROLL_SINGLE_COST = 135;
export const ROLL_TEN_COST = 1200;
export const DOMAIN_SINGLE_COST = 150;
export const DOMAIN_TEN_COST = 1350;

export const DARK_HAND_WINDOW_MS = 7000;
export const DARK_HAND_GRACE_MS = 500;
export const DARK_HAND_SPAM_INTERVAL_MS = 3500;

export function getDarkHandConfig() {
  const cfg = getRuntimeConfig('gacha');
  return {
    spamIntervalMs: Number(cfg.darkHandSpamIntervalMs ?? DARK_HAND_SPAM_INTERVAL_MS),
    windowMs: Number(cfg.darkHandWindowMs ?? DARK_HAND_WINDOW_MS),
    graceMs: Number(cfg.darkHandGraceMs ?? DARK_HAND_GRACE_MS),
    baseProb: Number(cfg.darkHandBaseProb ?? 0.35),
    stepProb: Number(cfg.darkHandStepProb ?? 0.125),
    maxProb: Number(cfg.darkHandMaxProb ?? 0.6),
  };
}

const rollSpamTracker = new Map();
const darkHandEscrow = new Map();
const darkHandClaimCache = new Map(); // escrowId -> { userId, promise }

export function __resetRollSpamTracker() {
  rollSpamTracker.clear();
  for (const entry of darkHandEscrow.values()) {
    if (entry?.timerId) clearTimeout(entry.timerId);
  }
  darkHandEscrow.clear();
  for (const item of darkHandClaimCache.values()) {
    if (item?.timerId) clearTimeout(item.timerId);
  }
  darkHandClaimCache.clear();
}

async function chargeDarkHandForfeit(entry) {
  if (!supabase || !entry) return;
  if (entry.escrowedFullyPaid) return;
  const cleanId = entry.userId;
  await withLock(cleanId, async () => {
    const { data: user } = await supabase
      .from('users')
      .select('user_id, level, linh_thach')
      .eq('user_id', cleanId)
      .maybeSingle();
    if (!user) return;
    const pool = entry.pool || 'equipment';
    const count = Number(entry.count) === 10 ? 10 : 1;
    const ticketId = pool === 'pet'
      ? 'gacha_ticket_pet'
      : pool === 'equipment'
        ? 'gacha_ticket_equip'
        : pool === 'domain'
          ? 'gacha_ticket_domain'
          : null;
    if (entry.escrowedTicketCount && Number(entry.escrowedTicketCount) >= count) {
      return;
    }
    if (entry.useTicket && ticketId && !entry.escrowedLt) {
      const { data: invTicket } = await supabase
        .from('user_inventory')
        .select('quantity')
        .eq('user_id', cleanId)
        .eq('item_id', ticketId)
        .maybeSingle();
      if (Number(invTicket?.quantity || 0) >= count) {
        const tkRes = await adjustInventoryQtyAtomic(cleanId, ticketId, 'consumable', -count);
        if (tkRes.ok) {
          invalidateInventoryCache(cleanId);
          return;
        }
      }
    }
    const gachaCfg = getRuntimeConfig('gacha');
    const roleBuffs = await computeRoleBuffTotals(cleanId, Number(user.level) || 1);
    const gachaDiscountPct = Number(roleBuffs?.gachaDiscountPct || 0);
    const baseSingleCost = pool === 'domain'
      ? Number(gachaCfg.domainSingleCost ?? DOMAIN_SINGLE_COST)
      : Number(gachaCfg.rollSingleCost ?? ROLL_SINGLE_COST);
    const baseTenCost = pool === 'domain'
      ? Number(gachaCfg.domainTenCost ?? DOMAIN_TEN_COST)
      : Number(gachaCfg.rollTenCost ?? ROLL_TEN_COST);
    const baseCost = count === 10 ? baseTenCost : baseSingleCost;
    const cost = gachaDiscountPct > 0
      ? Math.max(1, Math.round(baseCost * (1 - gachaDiscountPct / 100)))
      : baseCost;
    const currentBal = Math.max(0, Number(user.linh_thach || 0));
    const forfeitCharge = Math.min(currentBal, cost);
    const remainingCharge = Math.max(0, forfeitCharge - Number(entry.escrowedLt || 0));
    if (remainingCharge > 0) {
      await adjustUserLinhThachAtomic(cleanId, -remainingCharge);
    }
  });
}

async function revokeDarkHandRollLoot(entry) {
  if (!supabase || !entry) return;
  const uid = entry.userId;
  const deductLt = Number(entry.autoSellLinhThach || 0) + Number(entry.refundLinhThach || 0);
  if (deductLt > 0) {
    const { data: u } = await supabase.from('users').select('linh_thach').eq('user_id', uid).maybeSingle();
    if (u) {
      const actualDeduct = Math.min(Math.max(0, Number(u.linh_thach || 0)), deductLt);
      if (actualDeduct > 0) {
        await adjustUserLinhThachAtomic(uid, -actualDeduct);
      }
    }
  }
  if (Number(entry.bonusStarStones || 0) > 0) {
    const { data: st } = await supabase.from('user_inventory').select('id, quantity').eq('user_id', uid).eq('item_id', 'pet_star_stone').maybeSingle();
    if (st) {
      const actualStoneDeduct = Math.min(Math.max(0, Number(st.quantity || 0)), Number(entry.bonusStarStones));
      if (actualStoneDeduct > 0) {
        await adjustInventoryQtyAtomic(uid, 'pet_star_stone', 'consumable', -actualStoneDeduct);
      }
    }
  }
  for (const r of entry.results || []) {
    if ((r.kind === 'new_item' || r.kind === 'duplicate_item') && r.item_id) {
      const { data: row } = await supabase.from('user_pet_items').select('id, quantity, equipped_to_pet').eq('user_id', uid).eq('item_id', r.item_id).maybeSingle();
      if (row) {
        if (r.kind === 'new_item' && !row.equipped_to_pet) {
          await supabase.from('user_pet_items').delete().eq('id', row.id);
        } else if (Number(row.quantity || 1) > 1) {
          await supabase.from('user_pet_items').update({ quantity: Number(row.quantity) - 1 }).eq('id', row.id);
        }
      }
    } else if ((r.kind === 'new_pet' || r.kind === 'duplicate_pet') && r.pet_type) {
      const { data: row } = await supabase.from('user_pets').select('pet_id, quantity, is_active').eq('user_id', uid).eq('pet_type', r.pet_type).maybeSingle();
      if (row) {
        if (r.kind === 'new_pet' && !row.is_active) {
          await supabase.from('user_pets').delete().eq('pet_id', row.pet_id);
        } else if (Number(row.quantity || 1) > 1) {
          await supabase.from('user_pets').update({ quantity: Number(row.quantity) - 1 }).eq('pet_id', row.pet_id);
        }
      }
    } else if ((r.kind === 'new_domain' || r.kind === 'duplicate_domain') && (r.entity_id || r.domain_id)) {
      const domId = r.entity_id || r.domain_id;
      let domQuery = supabase.from('user_domains').select('id, quantity, is_equipped').eq('user_id', uid).eq('entity_id', domId);
      if (r.entity_kind) domQuery = domQuery.eq('entity_kind', r.entity_kind);
      const { data: row } = await domQuery.maybeSingle();
      if (row) {
        if (r.kind === 'new_domain' && !row.is_equipped) {
          await supabase.from('user_domains').delete().eq('id', row.id);
        } else if (Number(row.quantity || 1) > 1) {
          await supabase.from('user_domains').update({ quantity: Number(row.quantity) - 1 }).eq('id', row.id);
        }
      }
    }
  }
  invalidateInventoryCache(uid);
}

export async function claimDarkHandRoll(userId, escrowId) {
  const cleanId = sanitizeUserId(userId);
  const key = String(escrowId || '').trim();
  const cachedClaim = darkHandClaimCache.get(key);
  if (cachedClaim && cachedClaim.userId === cleanId) {
    return cachedClaim.promise;
  }

  const entry = darkHandEscrow.get(key);
  if (!entry || entry.userId !== cleanId) {
    return {
      success: false,
      title: `${em('dark_hand_curse')} Quá Muộn!`,
      description: 'Tay Hắc Ám đã nuốt chửng chiến lợi phẩm lượt roll này hoặc phiên đã hết hạn.',
    };
  }
  if (entry.timerId) {
    clearTimeout(entry.timerId);
    entry.timerId = null;
  }
  if (Date.now() > entry.expiresAtMs) {
    darkHandEscrow.delete(key);
    if (entry.mode === 'intercept' && !entry.forfeited) {
      entry.forfeited = true;
      await chargeDarkHandForfeit(entry).catch(() => {});
    }
    return {
      success: false,
      title: `${em('dark_hand_curse')} Hết 7 Giây!`,
      description: 'Bạn đã bấm chậm tay — toàn bộ chiến lợi phẩm lượt roll này đã bị Tay Hắc Ám cướp mất!',
    };
  }
  entry.claimed = true;
  darkHandEscrow.delete(key);

  let cacheTimer = null;
  let shouldCachePromise = true;
  const clearClaimCache = () => {
    shouldCachePromise = false;
    if (cacheTimer) {
      clearTimeout(cacheTimer);
      cacheTimer = null;
    }
    darkHandClaimCache.delete(key);
  };

  const refundEscrowIfNeeded = async (alreadyRefunded = false) => {
    const hasEscrow = Boolean(entry.escrowedFullyPaid || Number(entry.escrowedLt || 0) > 0 || Number(entry.escrowedTicketCount || 0) > 0);
    if (!supabase || !hasEscrow || alreadyRefunded || entry.escrowRefunded) return;
    entry.escrowRefunded = true;
    await withLock(cleanId, async () => {
      if (entry.escrowedTicketId && Number(entry.escrowedTicketCount || 0) > 0) {
        await adjustInventoryQtyAtomic(cleanId, entry.escrowedTicketId, 'consumable', Number(entry.escrowedTicketCount));
        invalidateInventoryCache(cleanId);
      } else if (Number(entry.escrowedLt || 0) > 0) {
        await adjustUserLinhThachAtomic(cleanId, Number(entry.escrowedLt));
      }
    }, { priority: true }).catch((rbErr) => {
      console.error('[DarkHand] Escrow refund failed:', rbErr);
    });
  };

  const claimPromise = (async () => {
    if (entry.mode === 'intercept') {
      const hasEscrow = Boolean(entry.escrowedFullyPaid || Number(entry.escrowedLt || 0) > 0 || Number(entry.escrowedTicketCount || 0) > 0);
      let rollRes = null;
      let rollThrew = false;
      try {
        rollRes = await rollGacha(cleanId, {
          ...(entry.rollOptions || {}),
          pool: entry.pool,
          count: entry.count,
          useTicket: entry.useTicket,
          skipDarkHand: true,
          priorityLock: true,
          escrowedPayment: hasEscrow ? {
            paidWith: entry.escrowedTicketId || 'linh_thach',
            cost: Number(entry.escrowedCost || entry.escrowedLt || 0),
            escrowedLt: Number(entry.escrowedLt || 0),
            escrowedTicketId: entry.escrowedTicketId || null,
            escrowedTicketCount: Number(entry.escrowedTicketCount || 0),
            fullyPaid: Boolean(entry.escrowedFullyPaid),
          } : null,
        });
      } catch (err) {
        console.error('[DarkHand] claimDarkHandRoll rollGacha error:', err);
        rollThrew = true;
      }
      if (rollThrew || !rollRes?.success) {
        await refundEscrowIfNeeded(Boolean(rollRes?.escrow_refunded));
        clearClaimCache();
        const safeErrMsg = rollThrew
          ? 'Hệ thống dữ liệu đang đồng bộ hoặc bận tạm thời — chi phí lượt quay đã được hoàn trả an toàn!'
          : (rollRes?.message || 'Không thể thực hiện lượt quay — chi phí đã được hoàn trả an toàn.');
        return {
          success: false,
          title: `${uiEm('ui_warn')} Đẩy Lùi Tay Hắc Ám — Chưa Thể Quay`,
          description: safeErrMsg,
          message: safeErrMsg,
          has_roles: 'false',
          add_role_csv: '',
        };
      }
      const roleNote = rollRes.has_roles === 'true'
        ? '\n• *Nếu Discord chưa tự gắn Role mới, dùng `/roles` để trang bị ngay.*'
        : '';
      return {
        success: true,
        title: `${uiEm('ui_check')} Đẩy Lùi Tay Hắc Ám Thành Công!`,
        description: `${rollRes.message}${roleNote}\n• *Mẹo: Đợi >3.5 giây giữa các lần \`/roll\` để tránh kích hoạt Tay Hắc Ám.*`,
        message: `${rollRes.message}${roleNote}`,
        has_roles: rollRes.has_roles || 'false',
        add_role_csv: rollRes.add_role_csv || '',
      };
    }
    return {
      success: true,
      title: `${uiEm('ui_check')} Đẩy Lùi Tay Hắc Ám Thành Công!`,
      description: `• Bạn đã kịp thời bảo vệ toàn bộ chiến lợi phẩm của lượt quay \`${entry.count}×\`!\n• *Mẹo: Hãy đợi >3.5 giây giữa các lần \`/roll\` để tránh kích hoạt Tay Hắc Ám.*`,
    };
  })().catch(async (unexpectedErr) => {
    console.error('[DarkHand] Unexpected claimPromise rejection:', unexpectedErr);
    await refundEscrowIfNeeded(false);
    clearClaimCache();
    return {
      success: false,
      title: `${uiEm('ui_warn')} Đẩy Lùi Tay Hắc Ám — Chưa Thể Quay`,
      description: 'Hệ thống dữ liệu đang đồng bộ hoặc bận tạm thời — chi phí lượt quay đã được hoàn trả an toàn!',
      message: 'Hệ thống dữ liệu đang đồng bộ hoặc bận tạm thời — chi phí lượt quay đã được hoàn trả an toàn!',
      has_roles: 'false',
      add_role_csv: '',
    };
  });

  if (shouldCachePromise) {
    cacheTimer = setTimeout(() => {
      darkHandClaimCache.delete(key);
    }, 15000);
    cacheTimer.unref?.();
    darkHandClaimCache.set(key, { userId: cleanId, promise: claimPromise, timerId: cacheTimer });
  }

  return claimPromise;
}
export const GIFT_MAX_LT_PER_DAY = 10000;
export const GIFT_TAX_RATE = 0.15;
export const GIFT_MAX_ITEMS_PER_DAY = 5;
export const GIFT_MIN_SENDER_LEVEL = 30;
export const GIFT_RECEIVER_DAILY_LT_CAP = 10000;
export const GIFT_RECEIVER_WEEKLY_LT_CAP = 50000;
export const GIFT_PAIR_WEEKLY_LT_CAP = 15000;
export const GIFT_MIN_BOT_ACCOUNT_AGE_DAYS = 14;
export const GIFT_MIN_DISCORD_SNOWFLAKE_AGE_DAYS = 30;
export const GIFT_MAX_INACTIVE_DAYS = 7;
export const GIFT_RELAY_LOCK_HOURS = 24;
export const GIFT_ALLOWED_ITEMS = new Set(['gacha_ticket_equip', 'gacha_ticket_pet', 'pet_star_stone']);

export function getDailyLtGiftLimitByLevel(level) {
  const lvl = Math.max(0, Math.floor(Number(level) || 0));
  if (lvl < GIFT_MIN_SENDER_LEVEL) return 0;
  return GIFT_MAX_LT_PER_DAY;
}

export async function __runWithUserLockForTest(userId, fn, opts = {}) {
  return withLock(sanitizeUserId(userId), fn, opts);
}

async function withLock(userId, fn, opts = {}) {
  return withGlobalUserLock(userId || 'global', fn, opts);
}

function getVnDateKey(date = new Date()) {
  const vnTime = new Date(date.getTime() + 7 * 3600 * 1000);
  return vnTime.toISOString().slice(0, 10);
}

function getPrevVnDateKey(date = new Date()) {
  return getVnDateKey(new Date(date.getTime() - 24 * 3600 * 1000));
}

function randomInt(min, max, rng = Math.random) {
  return Math.floor(rng() * (max - min + 1)) + min;
}

/**
 * Tính tổng EXP tích lũy từ Lv.1 0 EXP đến trạng thái (level, exp)
 */
export function computeTotalAccumulatedExp(level, exp) {
  const lvl = Math.max(1, Number(level) || 1);
  let total = Math.max(0, Number(exp) || 0);
  for (let l = 1; l < lvl; l += 1) {
    total += getExpForNextLevel(l);
  }
  return total;
}

/**
 * Quy đổi ngược tổng EXP tích lũy thành (level, exp) mới (dừng tối thiểu ở Lv.1, 0 EXP)
 */
export function decomposeTotalExp(totalExp) {
  let remaining = Math.max(0, Math.floor(Number(totalExp) || 0));
  let level = 1;
  while (level < 100) {
    const needed = getExpForNextLevel(level);
    if (remaining >= needed) {
      remaining -= needed;
      level += 1;
    } else {
      break;
    }
  }
  if (level >= 100) {
    level = 100;
    remaining = Math.min(500000, remaining);
  }
  return {
    level,
    exp: remaining,
    nextLevelExp: getExpForNextLevel(level),
    realm: getRealmByLevel(level),
    maxRoleSlots: getMaxRoleSlotsByLevel(level),
  };
}

/**
 * Điểm danh hàng ngày (/daily)
 */
export async function claimDaily(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  }

  return withLock(cleanId, async () => {
    const now = options.now instanceof Date ? options.now : new Date();
    const rng = typeof options.rng === 'function' ? options.rng : Math.random;
    const username = pickCleanDisplayValue(options.username, options.fallbackUsername);
    const avatarUrl = pickCleanDisplayValue(options.avatarUrl);

    if (!supabase) {
      return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Supabase chưa sẵn sàng.' };
    }

    const { user } = await ensureUserInitialized(cleanId, { username, avatarUrl });
    if (!user) return { success: false, status: 500, error: 'USER_INIT_FAILED', message: 'Không thể khởi tạo hồ sơ.' };
    const todayKey = getVnDateKey(now);
    const yesterdayKey = getPrevVnDateKey(now);
    const lastKey = user.last_daily ? getVnDateKey(new Date(user.last_daily)) : null;

    if (lastKey === todayKey) {
      const luckNow = await getEffectiveLuckAndFortune(cleanId, now).catch(() => null);
      const luckSummary = luckNow ? `\n${formatLuckSummaryLines(luckNow, { compact: true })}` : '';
      return {
        success: true,
        already_claimed: true,
        streak: user.streak || 1,
        reward: 0,
        linh_thach: Number(user.linh_thach || 0),
        luck_info: luckNow,
        message: `${em('su_linhthach')} Hôm nay đạo hữu đã điểm danh rồi! Chuỗi hiện tại: **${user.streak || 1} ngày**.${luckSummary}`,
      };
    }

    const newStreak = lastKey === yesterdayKey ? (Number(user.streak || 0) + 1) : 1;
    const cycleDay = ((newStreak - 1) % 7) + 1;
    const econCfg = getRuntimeConfig('economy_misc');
    const dailyMin = Number(econCfg.dailyBaseMin ?? DAILY_BASE_MIN);
    const dailyMax = Math.max(dailyMin, Number(econCfg.dailyBaseMax ?? DAILY_BASE_MAX));
    const baseReward = randomInt(dailyMin, dailyMax, rng);
    const cycleBonusPct = cycleDay === 7 ? 0.5 : (cycleDay - 1) * 0.05;
    const longStreakLtPct = computeDailyLongStreakLtPct(newStreak);
    const streakLuckPct = computeDailyStreakLuckPct({ streak: newStreak, last_daily: now.toISOString() }, now);
    let clanBonusPct = 0;
    if (user.clan_id) {
      const { data: clanRow } = await supabase.from('clans').select('clan_level').eq('clan_id', user.clan_id).maybeSingle();
      if (clanRow) clanBonusPct = getClanLevelConfig(clanRow.clan_level).ltBonusPct;
    }
    const roleBuffs = await computeRoleBuffTotals(cleanId, Number(user.level) || 1);
    const roleDailyLtPct = Number(roleBuffs?.dailyLtBonusPct || 0);
    const cosmeticBuffs = computeCosmeticBuffTotals(user.avatar_frame, user.background_url);
    const cosmeticLtPct = Number(cosmeticBuffs.dailyJobLtPct ?? cosmeticBuffs.ltPct ?? 0);
    const fortuneInfo = await getEffectiveLuckAndFortune(cleanId, now);
    const fortuneLtPct = Number(fortuneInfo?.fortuneLtPct || 0);
    const bondInfo = await getActivePetBondBuffs(cleanId).catch(() => null);
    const bondLtPct = Number(bondInfo?.buffs?.allSourceLtPct || 0);
    const totalMult = Math.max(
      0.5,
      1 + cycleBonusPct + longStreakLtPct / 100 + clanBonusPct / 100 + roleDailyLtPct / 100 + cosmeticLtPct / 100 + fortuneLtPct / 100 + bondLtPct / 100,
    );
    const reward = Math.round(baseReward * totalMult);
    const nowIso = now.toISOString();
    const ltRes = await adjustUserLinhThachAtomic(cleanId, reward);
    if (!ltRes.ok) throw new Error(`Daily LT update failed: ${ltRes.error}`);
    const newBalance = ltRes.newBalance !== null ? Number(ltRes.newBalance) : (Number(user.linh_thach || 0) + reward);

    const { error } = await supabase
      .from('users')
      .update({
        streak: newStreak,
        last_daily: nowIso,
        updated_at: nowIso,
      })
      .eq('user_id', cleanId);

    if (error) throw new Error(`Daily update failed: ${error.message}`);

    const updatedLuckInfo = await getEffectiveLuckAndFortune(cleanId, now).catch(() => fortuneInfo);
    const noteParts = [];
    if (longStreakLtPct > 0) noteParts.push(`+${longStreakLtPct}% Chuỗi ${newStreak}d`);
    if (streakLuckPct > 0) noteParts.push(`+${streakLuckPct}% Luck Chuỗi`);
    if (roleDailyLtPct > 0) noteParts.push(`+${roleDailyLtPct}% Buff Role`);
    if (cosmeticLtPct > 0) noteParts.push(`+${cosmeticLtPct}% Viền/Nền`);
    const roleNote = noteParts.length > 0 ? ` *(${noteParts.join(' • ')})*` : '';
    const luckLine = updatedLuckInfo ? `\n${formatLuckSummaryLines(updatedLuckInfo, { compact: true })}` : '';
    return {
      success: true,
      already_claimed: false,
      streak: newStreak,
      cycle_day: cycleDay,
      base_reward: baseReward,
      long_streak_lt_pct: longStreakLtPct,
      streak_luck_pct: streakLuckPct,
      role_bonus_pct: roleDailyLtPct,
      cosmetic_bonus_pct: cosmeticLtPct,
      reward,
      linh_thach: newBalance,
      luck_info: updatedLuckInfo,
      message: `${em('su_sparkle')} Điểm danh ngày thứ **${newStreak}** (Chuỗi ${cycleDay}/7) thành công! Nhận **+${reward}** ${em('su_linhthach')} **Linh Thạch**${roleNote} (Số dư: **${newBalance.toLocaleString('vi-VN')}**).${luckLine}`,
    };
  });
}

/**
 * Phế Tu Vi Đổi Linh Bảo (/doiqua): 1.000 EXP -> 100 LT (CHO PHÉP TỤT CẤP)
 */
export async function convertExpToLinhThach(userId, amountExp, options = {}) {
  const doiquaErr = (status, error, message, extra = {}) => ({
    success: false,
    status,
    error,
    title: `${uiEm('ui_warn')} PHẾ TU VI CHƯA THÀNH CÔNG`,
    color: '#ef4444',
    description: message,
    message,
    ...extra,
  });

  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return doiquaErr(400, 'INVALID_USER_ID', 'ID người dùng không hợp lệ.');
  }

  const parsedAmount = parsePositiveSafeInt(amountExp, { min: DOIQUA_EXP_UNIT });
  if (parsedAmount === null || parsedAmount % DOIQUA_EXP_UNIT !== 0) {
    return doiquaErr(
      400,
      'INVALID_EXP_AMOUNT',
      `Số EXP muốn phế phải là bội số nguyên dương của **${DOIQUA_EXP_UNIT.toLocaleString('vi-VN')}** (ví dụ: 1000, 2000, 5000).`,
    );
  }

  return withLock(cleanId, async () => {
    if (!supabase) {
      return doiquaErr(503, 'DB_UNAVAILABLE', 'Supabase chưa sẵn sàng.');
    }

    const { user } = await ensureUserInitialized(cleanId, {
      username: pickCleanDisplayValue(options.username, options.fallbackUsername),
      avatarUrl: pickCleanDisplayValue(options.avatarUrl),
    });
    if (!user) return doiquaErr(500, 'USER_INIT_FAILED', 'Không thể khởi tạo hồ sơ.');

    const oldLevel = Number(user.level || 1);
    const oldExp = Number(user.exp || 0);
    const oldMaxRoleSlots = Number(user.max_role_slots || getMaxRoleSlotsByLevel(oldLevel));
    const totalAvailable = computeTotalAccumulatedExp(oldLevel, oldExp);

    const ltPerUnit = Number(getRuntimeConfig('economy_misc').doiquaLtPer1000Exp ?? DOIQUA_LINH_THACH_PER_UNIT);
    if (parsedAmount > totalAvailable) {
      const maxConvertible = Math.floor(totalAvailable / DOIQUA_EXP_UNIT) * DOIQUA_EXP_UNIT;
      return doiquaErr(
        400,
        'INSUFFICIENT_EXP',
        `Tu vi tích lũy không đủ! Bạn chỉ có thể phế tối đa **${maxConvertible.toLocaleString('vi-VN')} EXP** (đổi được **${(maxConvertible / DOIQUA_EXP_UNIT) * ltPerUnit} Linh Thạch**).`,
        {
          total_available_exp: totalAvailable,
          max_convertible_exp: maxConvertible,
        },
      );
    }

    const afterTotal = totalAvailable - parsedAmount;
    const nextState = decomposeTotalExp(afterTotal);
    const gainedLinhThach = (parsedAmount / DOIQUA_EXP_UNIT) * ltPerUnit;
    const demoted = nextState.level < oldLevel;

    const revokedRoleIds = [];
    const revokedSlotRoleIds = [];
    let excessList = [];
    const restoreExcessRoles = async () => {
      for (const r of excessList) {
        try {
          await supabase
            .from('user_roles')
            .update({ is_equipped: true, equipped_slot: r.equipped_slot })
            .eq('id', r.id);
        } catch {
          // ignore best-effort slot restore error
        }
      }
    };

    if (demoted) {
      for (const m of LEVEL_ROLE_MILESTONES) {
        if (m.level <= oldLevel && m.level > nextState.level) {
          revokedRoleIds.push(m.roleId);
        }
      }
      const { data: excessRoles, error: excessErr } = await supabase
        .from('user_roles')
        .select('id, role_id, equipped_slot')
        .eq('user_id', cleanId)
        .eq('is_equipped', true)
        .gt('equipped_slot', nextState.maxRoleSlots);
      if (excessErr) {
        console.error('[Economy] Convert EXP excess roles query failed:', excessErr);
        return doiquaErr(500, 'DOIQUA_ROLE_QUERY_FAILED', 'Hệ thống dữ liệu đang bận tạm thời, đạo hữu vui lòng thử lại sau ít giây nhé!');
      }
      excessList = excessRoles || [];
      if (excessList.length > 0) {
        const { error: excessUpErr } = await supabase
          .from('user_roles')
          .update({ is_equipped: false, equipped_slot: null })
          .in('id', excessList.map((r) => r.id));
        if (excessUpErr) {
          console.error('[Economy] Convert EXP excess roles revoke failed:', excessUpErr);
          return doiquaErr(500, 'DOIQUA_ROLE_REVOKE_FAILED', 'Hệ thống dữ liệu đang bận tạm thời, đạo hữu vui lòng thử lại sau ít giây nhé!');
        }
        for (const r of excessList) {
          const rid = String(r.role_id || '').trim();
          if (rid) {
            revokedSlotRoleIds.push(rid);
            if (!revokedRoleIds.includes(rid)) revokedRoleIds.push(rid);
          }
        }
      }
    }

    const { error } = await supabase
      .from('users')
      .update({
        level: nextState.level,
        exp: nextState.exp,
        max_role_slots: nextState.maxRoleSlots,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', cleanId);

    if (error) {
      console.error('[Economy] Convert EXP user update failed:', error);
      if (excessList.length > 0) await restoreExcessRoles();
      return doiquaErr(500, 'DOIQUA_USER_UPDATE_FAILED', 'Hệ thống dữ liệu đang bận tạm thời, đạo hữu vui lòng thử lại sau ít giây nhé!');
    }

    let ltRes = null;
    try {
      ltRes = await adjustUserLinhThachAtomic(cleanId, gainedLinhThach, { client: supabase });
    } catch (ltErr) {
      console.error('[Economy] Convert EXP LT credit threw:', ltErr);
      ltRes = { ok: false, error: ltErr?.message || 'LT_CREDIT_THREW' };
    }

    if (!ltRes?.ok) {
      console.error('[Economy] Convert EXP LT credit failed, restoring level/exp:', ltRes?.error);
      try {
        await supabase
          .from('users')
          .update({
            level: oldLevel,
            exp: oldExp,
            max_role_slots: oldMaxRoleSlots,
            updated_at: new Date().toISOString(),
          })
          .eq('user_id', cleanId);
      } catch (rbErr) {
        console.error('[Economy] Convert EXP user rollback failed:', rbErr);
      }
      if (excessList.length > 0) await restoreExcessRoles();
      return doiquaErr(
        500,
        'DOIQUA_LT_CREDIT_FAILED',
        'Hệ thống dữ liệu đang đồng bộ hoặc bận tạm thời — đã khôi phục nguyên vẹn Cấp Độ & Tu Vi của đạo hữu!',
      );
    }

    invalidateInventoryCache(cleanId);

    const newBalance = ltRes.newBalance !== null ? Number(ltRes.newBalance) : (Number(user.linh_thach || 0) + gainedLinhThach);
    const successMsg = demoted
      ? `${em('su_level_up')} Phế **${parsedAmount.toLocaleString('vi-VN')} EXP** (Tụt cấp **Lv.${oldLevel} → Lv.${nextState.level}** • ${realmEmoji(nextState.level)} ${nextState.realm}), thu về **+${gainedLinhThach}** ${em('su_linhthach')} **Linh Thạch**!`
      : `${em('su_linhthach')} Phế **${parsedAmount.toLocaleString('vi-VN')} EXP** thành công (Lv.${nextState.level} • ${nextState.exp.toLocaleString('vi-VN')} EXP), thu về **+${gainedLinhThach}** ${em('su_linhthach')} **Linh Thạch**!`;

    return {
      success: true,
      title: `${em('su_sparkle')} PHẾ TU VI ĐỔI LINH THẠCH THÀNH CÔNG`,
      color: '#10b981',
      description: successMsg,
      spent_exp: parsedAmount,
      linh_thach_gained: gainedLinhThach,
      linh_thach: newBalance,
      demoted,
      old_level: oldLevel,
      new_level: nextState.level,
      old_exp: oldExp,
      new_exp: nextState.exp,
      next_level_exp: nextState.nextLevelExp,
      new_realm: nextState.realm,
      revoked_slot_role_ids: revokedSlotRoleIds,
      revoked_level_role_ids: revokedRoleIds,
      revoked_level_role_first: revokedRoleIds[0] || '',
      revoked_level_role_csv: revokedRoleIds.join(','),
      message: successMsg,
    };
  });
}

export const ROLL_FIXED_UNIQUE_PCT = 0.015;
export const ROLL_BASE_NON_UNIQUE_MYTHIC_PCT = 0.57;

function rollRarityByRate(rng = Math.random, luckMult = 1) {
  return rollRarityWithUniqueSplit(rng, luckMult).rarityKey;
}

export function pickDomainEntityKind(rng = Math.random) {
  const gachaCfg = getRuntimeConfig('gacha');
  const d = Math.max(0, Number(gachaCfg.domainSplitDomain ?? 0.34));
  const s = Math.max(0, Number(gachaCfg.domainSplitSense ?? 0.33));
  const rl = Math.max(0, Number(gachaCfg.domainSplitRealm ?? 0.33));
  const total = Math.max(1e-9, d + s + rl);
  const subRoll = rng();
  if (subRoll < d / total) return 'domain';
  if (subRoll < (d + s) / total) return 'sense';
  return 'realm';
}

export function rollRarityWithUniqueSplit(rng = Math.random, luckMult = 1) {
  const safeMult = Math.max(0.5, Number(luckMult) || 1);
  const gachaCfg = getRuntimeConfig('gacha');
  // 0.015% Tối Thượng Độc Nhất CỐ ĐỊNH 100%, MIỄN NHIỄM với mọi nguồn Luck
  const uniqueCut = Number(gachaCfg.fixedUniquePct ?? ROLL_FIXED_UNIQUE_PCT);
  const mythicCut = uniqueCut + Number(gachaCfg.nonUniqueMythicBasePct ?? ROLL_BASE_NON_UNIQUE_MYTHIC_PCT) * safeMult;
  const epicCap = Number(gachaCfg.epicLuckCap ?? 1.5);
  const epicBase = Number(gachaCfg.epicBasePct ?? 14.0);
  const epicCut = mythicCut + epicBase * Math.min(epicCap, Math.max(0.85, safeMult));
  const rareCut = epicCut + Number(gachaCfg.rarePct ?? 25.0);
  const r = rng() * 100;
  if (r < uniqueCut) return { rarityKey: 'mythic', naturalWantUnique: true };
  if (r < mythicCut) return { rarityKey: 'mythic', naturalWantUnique: false };
  if (r < epicCut) return { rarityKey: 'epic', naturalWantUnique: null };
  if (r < rareCut) return { rarityKey: 'rare', naturalWantUnique: null };
  return { rarityKey: 'common', naturalWantUnique: null };
}

function rollRoleDurationTier(rng = Math.random) {
  const r = rng() * 100;
  let acc = 0;
  for (const tier of ROLE_GACHA_DURATION_TIERS) {
    acc += Number(tier.pct || 0);
    if (r < acc) return tier;
  }
  return ROLE_GACHA_DURATION_TIERS[ROLE_GACHA_DURATION_TIERS.length - 1];
}

export function rollRoleSupremeDurationTier(rng = Math.random) {
  const r = rng() * 100;
  let acc = 0;
  for (const tier of ROLE_SUPREME_DURATION_TIERS) {
    acc += Number(tier.pct || 0);
    if (r < acc) return tier;
  }
  return ROLE_SUPREME_DURATION_TIERS[ROLE_SUPREME_DURATION_TIERS.length - 1];
}

/**
 * Quay Gacha Pháp Bảo / Linh Thú (/roll)
 */
export async function rollGacha(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  }

  const rawPool = String(options.pool || '').trim().toLowerCase();
  const pool = rawPool === 'pet'
    ? 'pet'
    : rawPool === 'role'
      ? 'role'
      : rawPool === 'domain'
        ? 'domain'
        : 'equipment';
  let count = 1;
  if (options.count !== undefined) {
    const isBlankCount = typeof options.count === 'string'
      && (options.count.trim() === '' || /^\{[^{}"]+\}$/.test(options.count.trim()));
    if (!isBlankCount) {
      const parsedCount = parsePositiveSafeInt(options.count);
      if (parsedCount !== 1 && parsedCount !== 10) {
        return {
          success: false,
          status: 400,
          error: 'INVALID_ROLL_COUNT',
          pool,
          count: 0,
          cost: 0,
          linh_thach: 0,
          linh_thach_fmt: '0',
          refund_linh_thach: 0,
          bonus_star_stones: 0,
          has_roles: 'false',
          add_role_csv: '',
          results: [],
          summary_results: '• Số lượt quay chỉ hỗ trợ 1 hoặc 10 lượt.',
          message: 'Số lượt quay chỉ hỗ trợ **1** hoặc **10** lượt!',
        };
      }
      count = parsedCount;
    }
  }
  const rawUseTicket = String(options.useTicket ?? '').trim().toLowerCase();
  const useTicket = (rawUseTicket === '' || rawUseTicket.startsWith('{option_'))
    ? true
    : (options.useTicket === true || rawUseTicket === 'true' || rawUseTicket === '1');
  const ticketOnly = Boolean(options.ticketOnly);
  const rng = typeof options.rng === 'function' ? options.rng : Math.random;

  if (useTicket && ticketOnly && pool === 'role') {
    return {
      success: false,
      status: 400,
      error: 'TICKET_NOT_SUPPORTED_FOR_POOL',
      pool,
      count,
      cost: 0,
      linh_thach: 0,
      linh_thach_fmt: '0',
      refund_linh_thach: 0,
      bonus_star_stones: 0,
      has_roles: 'false',
      add_role_csv: '',
      results: [],
      summary_results: '• Bể Role không hỗ trợ quay bằng Vé Gacha.',
      message: 'Bể **Role Quyền Năng** không hỗ trợ quay bằng Vé Gacha!',
    };
  }

  const gachaCfg = getRuntimeConfig('gacha');
  const pityMax = Number(gachaCfg.pityThreshold ?? MYTHIC_PITY_THRESHOLD);
  const uniqueExhaustLt = Number(gachaCfg.uniqueExhaustLt ?? 300);
  const skipDarkHand = typeof options.skipDarkHand === 'string'
    ? ['true', '1', 'yes'].includes(options.skipDarkHand.trim().toLowerCase())
    : Boolean(options.skipDarkHand);

  if (!skipDarkHand) {
    const dhCfg = getDarkHandConfig();
    const arrivalMs = Date.now();
    const prevSpam = rollSpamTracker.get(cleanId);
    const hasInFlightRoll = isUserLocked(cleanId);
    let spamStreak = 0;
    let triggerProb = 0;
    if ((prevSpam && arrivalMs - prevSpam.lastArrivalMs <= dhCfg.spamIntervalMs) || hasInFlightRoll) {
      spamStreak = (prevSpam?.spamStreak || 0) + 1;
      triggerProb = Math.min(dhCfg.maxProb, dhCfg.baseProb + (spamStreak - 1) * dhCfg.stepProb);
    }
    rollSpamTracker.set(cleanId, { lastArrivalMs: arrivalMs, spamStreak });

    if (triggerProb > 0 && rng() < triggerProb) {
      let escrowedLt = 0;
      let escrowedCost = 0;
      let escrowedTicketId = null;
      let escrowedTicketCount = 0;
      let escrowedFullyPaid = false;

      if (supabase) {
        const preRes = await withLock(cleanId, async () => {
          const tkId = pool === 'pet'
            ? 'gacha_ticket_pet'
            : pool === 'equipment'
              ? 'gacha_ticket_equip'
              : pool === 'domain'
                ? 'gacha_ticket_domain'
                : null;
          const dhNow = new Date();
          const [dhInitRes, dhRolesRes, dhTicketRes] = await Promise.all([
            ensureUserInitialized(cleanId, {
              username: pickCleanDisplayValue(options.username, options.fallbackUsername),
              avatarUrl: pickCleanDisplayValue(options.avatarUrl),
            }),
            Promise.resolve(
              supabase
                .from('user_roles')
                .select('role_id, is_permanent, expires_at, equipped_slot')
                .eq('user_id', cleanId)
                .eq('is_equipped', true),
            ).catch(() => ({ data: [] })),
            useTicket && tkId
              ? supabase
                  .from('user_inventory')
                  .select('quantity')
                  .eq('user_id', cleanId)
                  .eq('item_id', tkId)
                  .maybeSingle()
              : Promise.resolve({ data: null, error: null }),
          ]);
          const dhUser = dhInitRes?.user;
          if (!dhUser) return null;
          if (useTicket && tkId) {
            const invTk = dhTicketRes?.data;
            if (Number(invTk?.quantity || 0) >= count) {
              const tkDed = await adjustInventoryQtyAtomic(cleanId, tkId, 'consumable', -count);
              if (tkDed.ok) {
                invalidateInventoryCache(cleanId);
                escrowedTicketId = tkId;
                escrowedTicketCount = count;
                escrowedFullyPaid = true;
                return null;
              }
            }
            if (ticketOnly) {
              return {
                success: false,
                status: 400,
                error: 'INSUFFICIENT_TICKETS',
                pool,
                count,
                paid_with: tkId,
                cost: 0,
                refund_linh_thach: 0,
                bonus_star_stones: 0,
                has_roles: 'false',
                add_role_csv: '',
                results: [],
                summary_results: '• Không đủ Vé Gacha.',
                message: 'Không đủ Vé Gacha cho lượt quay này!',
              };
            }
          }

          const dhLevel = Number(dhUser.level) || 1;
          const dhMaxSlots = getMaxRoleSlotsByLevel(dhLevel);
          const dhActiveRoleIds = [];
          for (const r of dhRolesRes?.data || []) {
            if (r.equipped_slot !== null && r.equipped_slot !== undefined && Number(r.equipped_slot) > dhMaxSlots) {
              continue;
            }
            if (r.is_permanent || !r.expires_at || new Date(r.expires_at) > dhNow) {
              dhActiveRoleIds.push(r.role_id);
            }
          }
          const roleBuffs = computeRoleBuffTotalsFromList(dhActiveRoleIds, dhLevel);
          const gachaDiscountPct = Number(roleBuffs?.gachaDiscountPct || 0);
          const baseSingleCost = pool === 'domain'
            ? Number(gachaCfg.domainSingleCost ?? DOMAIN_SINGLE_COST)
            : Number(gachaCfg.rollSingleCost ?? ROLL_SINGLE_COST);
          const baseTenCost = pool === 'domain'
            ? Number(gachaCfg.domainTenCost ?? DOMAIN_TEN_COST)
            : Number(gachaCfg.rollTenCost ?? ROLL_TEN_COST);
          const baseCost = count === 10 ? baseTenCost : baseSingleCost;
          const cost = gachaDiscountPct > 0
            ? Math.max(1, Math.round(baseCost * (1 - gachaDiscountPct / 100)))
            : baseCost;
          const currentBal = Math.max(0, Number(dhUser.linh_thach || 0));
          const escrowCharge = Math.min(currentBal, cost);
          escrowedCost = cost;
          if (escrowCharge > 0) {
            const ltEsc = await adjustUserLinhThachAtomic(cleanId, -escrowCharge);
            if (ltEsc.ok) {
              escrowedLt = escrowCharge;
              if (escrowCharge >= cost) escrowedFullyPaid = true;
            }
          }
          return null;
        }, { priority: true });
        if (preRes) return preRes;
      }

      const escrowStartMs = Date.now();
      const expiresAtMs = escrowStartMs + dhCfg.windowMs + dhCfg.graceMs;
      const expiresUnix = Math.ceil((escrowStartMs + dhCfg.windowMs) / 1000);
      const darkHandEscrowId = `dh_${cleanId}_${escrowStartMs}_${Math.random().toString(36).slice(2, 6)}`;
      const entry = {
        mode: 'intercept',
        userId: cleanId,
        expiresAtMs,
        claimed: false,
        forfeited: false,
        pool,
        count,
        useTicket,
        ticketOnly,
        escrowedLt,
        escrowedCost,
        escrowedTicketId,
        escrowedTicketCount,
        escrowedFullyPaid,
        triggerProb,
        rollOptions: {
          username: options.username,
          fallbackUsername: options.fallbackUsername,
          avatarUrl: options.avatarUrl,
          autosellOverride: options.autosellOverride,
          ticketOnly,
        },
        timerId: null,
      };
      const timer = setTimeout(() => {
        const cur = darkHandEscrow.get(darkHandEscrowId);
        if (!cur || cur.claimed || cur.forfeited) {
          darkHandEscrow.delete(darkHandEscrowId);
          return;
        }
        cur.forfeited = true;
        darkHandEscrow.delete(darkHandEscrowId);
        void chargeDarkHandForfeit(cur).catch(() => {});
      }, dhCfg.windowMs + dhCfg.graceMs + 200);
      timer.unref?.();
      entry.timerId = timer;
      darkHandEscrow.set(darkHandEscrowId, entry);

      const windowSec = Math.round(dhCfg.windowMs / 1000);
      const alertDesc = `${em('dark_hand_curse')} **Tay Hắc Ám (${Math.round(triggerProb * 100)}%) đã chặn lượt quay \`${count}×\` vì spam liên tiếp!**\n• Bấm nút đỏ ngay trong **${windowSec} giây** *(cố định ${windowSec}s ngay từ lúc hiện)* để đẩy lùi Tay Hắc Ám và nhận toàn bộ chiến lợi phẩm!\n• *Quá ${windowSec} giây, Tay Hắc Ám sẽ nuốt chửng chi phí lượt quay này.*`;

      return {
        success: true,
        pool,
        count,
        paid_with: 'escrow',
        cost: 0,
        gacha_discount_pct: 0,
        refund_linh_thach: 0,
        autosell_count: 0,
        autosell_linh_thach: 0,
        bonus_star_stones: 0,
        pity_current: 0,
        pity_max: pityMax,
        pity_triggered: false,
        linh_thach: 0,
        linh_thach_fmt: '0',
        add_role_ids: [],
        add_role_csv: '',
        has_roles: 'false',
        dark_hand_triggered: true,
        has_dark_hand: 'true',
        dark_hand_escrow_id: darkHandEscrowId,
        dark_hand_expires_unix: expiresUnix,
        dark_hand_alert_desc: alertDesc,
        results: [],
        summary_results: `• ${em('dark_hand_curse')} Lượt quay đang bị Tay Hắc Ám giữ lại — bấm nút đỏ trong **${windowSec} giây**!`,
        message: alertDesc,
        footer: '',
      };
    }
  }

  return withLock(cleanId, async () => {
    if (!supabase) {
      return {
        success: false,
        status: 503,
        error: 'DB_UNAVAILABLE',
        pool,
        count,
        cost: 0,
        linh_thach: 0,
        linh_thach_fmt: '0',
        refund_linh_thach: 0,
        bonus_star_stones: 0,
        has_roles: 'false',
        add_role_csv: '',
        summary_results: '• Dịch vụ cơ sở dữ liệu tạm thời chưa sẵn sàng.',
        message: 'Supabase chưa sẵn sàng.',
      };
    }

    const ticketId = pool === 'pet'
      ? 'gacha_ticket_pet'
      : pool === 'equipment'
        ? 'gacha_ticket_equip'
        : pool === 'domain'
          ? 'gacha_ticket_domain'
          : null;
    const escrowedPayment = options.escrowedPayment || null;
    const shouldLookupTicket = !escrowedPayment?.fullyPaid && useTicket && Boolean(ticketId);
    const readNow = new Date();

    const [initRes, equippedRolesRes, ticketLookupRes, fortuneInfo] = await Promise.all([
      supabase === _supabase
        ? ensureUserInitialized(cleanId, {
            username: pickCleanDisplayValue(options.username, options.fallbackUsername),
            avatarUrl: pickCleanDisplayValue(options.avatarUrl),
          })
        : ensureUserInitializedWithClient(supabase, cleanId, {
            username: pickCleanDisplayValue(options.username, options.fallbackUsername),
            avatarUrl: pickCleanDisplayValue(options.avatarUrl),
          }),
      Promise.resolve(
        supabase
          .from('user_roles')
          .select('role_id, is_permanent, expires_at, equipped_slot')
          .eq('user_id', cleanId)
          .eq('is_equipped', true),
      ).catch(() => ({ data: [] })),
      shouldLookupTicket
        ? supabase
            .from('user_inventory')
            .select('quantity')
            .eq('user_id', cleanId)
            .eq('item_id', ticketId)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      options.fortuneInfo !== undefined
        ? Promise.resolve(options.fortuneInfo)
        : (supabase === _supabase
            ? getEffectiveLuckAndFortune(cleanId, readNow)
            : Promise.resolve({ potionCharges: 0, nonPotionLuckPct: 0, fortuneLuckPct: 0 })),
    ]);
    const { user } = initRes || {};
    if (!user) {
      return {
        success: false,
        status: 500,
        error: 'USER_INIT_FAILED',
        pool,
        count,
        cost: 0,
        linh_thach: 0,
        linh_thach_fmt: '0',
        refund_linh_thach: 0,
        bonus_star_stones: 0,
        has_roles: 'false',
        add_role_csv: '',
        summary_results: '• Không thể khởi tạo hồ sơ tu sĩ.',
        message: 'Không thể khởi tạo hồ sơ.',
      };
    }

    const gachaCfg = getRuntimeConfig('gacha');
    const userLevel = Number(user.level) || 1;
    const maxRoleSlots = getMaxRoleSlotsByLevel(userLevel);
    const activeEquippedRoleIds = [];
    for (const r of equippedRolesRes?.data || []) {
      if (r.equipped_slot !== null && r.equipped_slot !== undefined && Number(r.equipped_slot) > maxRoleSlots) {
        continue;
      }
      if (r.is_permanent || !r.expires_at || new Date(r.expires_at) > readNow) {
        activeEquippedRoleIds.push(r.role_id);
      }
    }
    const roleBuffs = computeRoleBuffTotalsFromList(activeEquippedRoleIds, userLevel);
    const gachaDiscountPct = Number(roleBuffs?.gachaDiscountPct || 0);
    const baseSingleCost = pool === 'domain'
      ? Number(gachaCfg.domainSingleCost ?? DOMAIN_SINGLE_COST)
      : Number(gachaCfg.rollSingleCost ?? ROLL_SINGLE_COST);
    const baseTenCost = pool === 'domain'
      ? Number(gachaCfg.domainTenCost ?? DOMAIN_TEN_COST)
      : Number(gachaCfg.rollTenCost ?? ROLL_TEN_COST);
    const baseCost = count === 10 ? baseTenCost : baseSingleCost;
    let paidWith = 'linh_thach';
    let cost = gachaDiscountPct > 0
      ? Math.max(1, Math.round(baseCost * (1 - gachaDiscountPct / 100)))
      : baseCost;

    let usedTicket = false;
    let remainingCost = 0;
    let alreadyEscrowedLt = 0;
    const preDeductBalance = Number(user.linh_thach || 0);

    if (escrowedPayment?.fullyPaid) {
      paidWith = escrowedPayment.paidWith || 'linh_thach';
      cost = paidWith === 'linh_thach' ? Number(escrowedPayment.cost ?? cost) : 0;
    } else if (useTicket && ticketId) {
      const { data: invTicket, error: tkReadErr } = ticketLookupRes || {};
      if (tkReadErr) {
        console.error('[Gacha] Ticket lookup failed:', tkReadErr);
        return {
          success: false,
          status: 500,
          error: 'TICKET_LOOKUP_FAILED',
          pool,
          count,
          cost: 0,
          linh_thach: preDeductBalance,
          linh_thach_fmt: preDeductBalance.toLocaleString('vi-VN'),
          refund_linh_thach: 0,
          bonus_star_stones: 0,
          has_roles: 'false',
          add_role_ids: [],
          add_role_csv: '',
          results: [],
          summary_results: '• Hệ thống dữ liệu đang bận tạm thời, chưa trừ vé hay Linh Thạch.',
          message: 'Hệ thống dữ liệu đang đồng bộ hoặc bận tạm thời, đạo hữu vui lòng thử lại sau ít giây nhé!',
        };
      }
      let ticketCharged = false;
      if (Number(invTicket?.quantity || 0) >= count) {
        const tkRes = await adjustInventoryQtyAtomic(cleanId, ticketId, 'consumable', -count, null, { client: supabase });
        if (tkRes.ok) {
          paidWith = ticketId;
          cost = 0;
          ticketCharged = true;
          usedTicket = true;
          invalidateInventoryCache(cleanId);
        }
      }
      if (!ticketCharged && ticketOnly) {
        const availTk = Number(invTicket?.quantity || 0);
        return {
          success: false,
          status: 400,
          error: 'INSUFFICIENT_TICKETS',
          pool,
          count,
          paid_with: ticketId,
          cost: 0,
          required: count,
          available: availTk,
          refund_linh_thach: 0,
          bonus_star_stones: 0,
          has_roles: 'false',
          add_role_ids: [],
          add_role_csv: '',
          results: [],
          summary_results: `• Không đủ Vé Gacha (${availTk}/${count}).`,
          message: `Không đủ Vé Gacha! Cần **${count}** vé, hiện có **${availTk}** vé.`,
        };
      }
    }

    if (paidWith === 'linh_thach' && !escrowedPayment?.fullyPaid) {
      alreadyEscrowedLt = Number(escrowedPayment?.escrowedLt || 0);
      remainingCost = Math.max(0, cost - alreadyEscrowedLt);
      const currentBal = Number(user.linh_thach || 0);
      const ltRes = remainingCost === 0
        ? { ok: true, newBalance: currentBal }
        : (currentBal >= remainingCost ? await adjustUserLinhThachAtomic(cleanId, -remainingCost, { client: supabase }) : { ok: false, newBalance: currentBal });
      if (!ltRes.ok) {
        if (alreadyEscrowedLt > 0) {
          await adjustUserLinhThachAtomic(cleanId, alreadyEscrowedLt, { client: supabase }).catch(() => {});
        }
        const bal = Number(ltRes.newBalance ?? currentBal) + alreadyEscrowedLt;
        return {
          success: false,
          status: 400,
          error: 'INSUFFICIENT_LINH_THACH',
          escrow_refunded: alreadyEscrowedLt > 0,
          pool,
          count,
          paid_with: paidWith,
          cost,
          required: cost,
          balance: bal,
          linh_thach: bal,
          linh_thach_fmt: bal.toLocaleString('vi-VN'),
          refund_linh_thach: 0,
          bonus_star_stones: 0,
          has_roles: 'false',
          add_role_ids: [],
          add_role_csv: '',
          results: [],
          summary_results: '• Chưa thể triệu hồi (không đủ Linh Thạch).',
          message: `${em('su_linhthach')} Không đủ Linh Thạch để triệu hồi! Cần **${cost.toLocaleString('vi-VN')} Linh Thạch** (hiện có **${bal.toLocaleString('vi-VN')}**).\n• *Mẹo tân thủ: Dùng \`/daily\` điểm danh, chat/voice tích EXP rồi \`/doiqua\`, hoặc làm \`/nhiemvu\` để nhận Linh Thạch & Vé Gacha!*`,
        };
      }
      user.linh_thach = ltRes.newBalance !== null ? Number(ltRes.newBalance) : (currentBal - remainingCost);
    }

    const standardPets = PET_CATALOG.filter((p) => !p.is_exclusive_fuyumi && !p.is_hon_nguyen_only);
    const autoSellCfg = normalizeAutoSellConfig(options.autosellOverride !== undefined ? options.autosellOverride : user.autosell_config);
    const shouldAutoSellRarity = (rk) => {
      const key = String(rk || '').toLowerCase();
      if (key === 'mythic' || key === 'supreme' || key === 'unique_supreme' || key === 'evolved_supreme' || key === 'hon_nguyen') return false;
      return Boolean(autoSellCfg[key]);
    };
    const initialPityState = normalizePityState(user.gacha_pity);
    let pityState = normalizePityState(user.gacha_pity);
    let anyPityTriggered = false;
    const results = [];
    const addedDiscordRoleIds = new Set();
    let refundLinhThach = 0;
    let bonusStarStones = 0;
    let autoSellCount = 0;
    let autoSellLinhThach = 0;
    let finalBalance = Number(user.linh_thach || 0);
    let potionConsume = { chargesUsed: 0, luckPctApplied: 0, remainingCharges: 0, potionName: null };
    const batchRollbacks = [];

    try {
      potionConsume = Number(fortuneInfo?.potionCharges || 0) > 0
        ? await consumeLuckCharges(cleanId, count)
        : { chargesUsed: 0, luckPctApplied: 0, remainingCharges: 0, potionName: null };

      for (let i = 0; i < count; i += 1) {
        const stepLuckPct = (i < Number(potionConsume.chargesUsed || 0) ? Number(potionConsume.luckPctApplied || 0) : 0)
          + Number(fortuneInfo?.nonPotionLuckPct ?? fortuneInfo?.fortuneLuckPct ?? 0);
        const stepLuckMult = Math.max(0.5, 1 + stepLuckPct / 100);
        const naturalRoll = rollRarityWithUniqueSplit(rng, stepLuckMult);
        const prevPityVal = PITY_ENABLED_POOLS.includes(pool) ? Number(pityState[pool] || 0) : 0;
        const pityStep = advanceMythicPityStep(pityState, pool, naturalRoll.rarityKey, rng);
        pityState = pityStep.nextPity;
        const rarityKey = pityStep.rarityKey;
        const isPityRoll = pityStep.pityTriggered;
        let wantUnique = isPityRoll ? pityStep.wantUnique : naturalRoll.naturalWantUnique;
        if (!isPityRoll && !naturalRoll.naturalWantUnique && naturalRoll.rarityKey === 'mythic' && prevPityVal > 0 && PITY_ENABLED_POOLS.includes(pool)) {
          const pityUniqueChance = Number(gachaCfg.pityUniqueChance ?? PITY_UNIQUE_CHANCE);
          const compProb = ((prevPityVal + 1) / pityMax) * pityUniqueChance;
          if (rng() < compProb) {
            wantUnique = true;
          }
        }
        if (isPityRoll) anyPityTriggered = true;

        if (pool === 'role') {
          const isSupremeHit = wantUnique === true && Array.isArray(CHITON_ROLES) && CHITON_ROLES.length > 0;
          let roleCandidates = isSupremeHit
            ? CHITON_ROLES
            : GACHA_ROLE_CATALOG.filter((r) => r.rarity_key === rarityKey);
          if (roleCandidates.length === 0) roleCandidates = GACHA_ROLE_CATALOG;
          const picked = roleCandidates[Math.floor(rng() * roleCandidates.length)];
          const durTier = picked.rarity_key === 'supreme'
            ? rollRoleSupremeDurationTier(rng)
            : rollRoleDurationTier(rng);
          const roleEmojiStr = roleIconEmoji(
            picked.role_id,
            roleTierEmoji(picked.rarity_key, tierEmoji(picked.rarity_key)),
          );
          const nowDate = new Date();

          const { data: userRoles, error: roleReadErr } = await supabase
            .from('user_roles')
            .select('*')
            .eq('user_id', cleanId);
          if (roleReadErr) throw new Error(`Đọc Role thất bại: ${roleReadErr.message}`);
          const existing = (userRoles || []).find((r) => r.role_id === picked.role_id);

          if (!durTier.isPermanent && shouldAutoSellRarity(picked.rarity_key) && (existing || !autoSellCfg.keep_new)) {
            const sellLt = getGachaDismantleValue('role', picked.rarity_key, {
              isPermanent: Boolean(durTier.isPermanent),
              remDays: durTier.days || 7,
            });
            autoSellCount += 1;
            autoSellLinhThach += sellLt;
            results.push({
              kind: 'autosell_role',
              emoji: roleEmojiStr,
              role_id: picked.role_id,
              name: `${picked.name} (${durTier.label})`,
              rarity: `${roleTierEmoji(picked.rarity_key, tierEmoji(picked.rarity_key))} ${picked.rarity}`.trim(),
              rarity_key: picked.rarity_key,
              is_unique: false,
              is_permanent: Boolean(durTier.isPermanent),
              duration_days: durTier.isPermanent ? null : (durTier.days || null),
              duration: durTier.key,
              sell_lt: sellLt,
            });
            continue;
          }

          if (existing?.is_permanent) {
            const dupRefund = Number(ROLE_PERM_DUP_REFUND_LT[picked.rarity_key] ?? 15);
            const dupStone = picked.rarity_key === 'supreme'
              ? 5
              : picked.rarity_key === 'mythic'
                ? 3
                : picked.rarity_key === 'epic'
                  ? 2
                  : picked.rarity_key === 'rare'
                    ? 1
                    : 0;
            refundLinhThach += dupRefund;
            bonusStarStones += dupStone;
            results.push({
              kind: 'duplicate_role_refund',
              emoji: roleEmojiStr,
              role_id: picked.role_id,
              name: `${picked.name} (${durTier.label})`,
              rarity: `${roleTierEmoji(picked.rarity_key, tierEmoji(picked.rarity_key))} ${picked.rarity}`.trim(),
              rarity_key: picked.rarity_key,
              is_unique: false,
              is_permanent: Boolean(durTier.isPermanent),
              duration_days: durTier.isPermanent ? null : (durTier.days || null),
              duration: durTier.key,
              refund_linh_thach: dupRefund,
              bonus_star_stones: dupStone,
            });
          } else {
            const isPermanent = Boolean(durTier.isPermanent);
            let expiresAt = null;
            let overflowDays = 0;
            let overflowLt = 0;
            if (!isPermanent) {
              const capRes = computeRoleDurationWithCap({
                existingExpiresAt: existing?.expires_at ?? null,
                addedDays: durTier.days,
                rarityKey: picked.rarity_key,
                nowMs: nowDate.getTime(),
              });
              expiresAt = capRes.expiresAt;
              overflowDays = capRes.overflowDays;
              overflowLt = capRes.overflowLt;
              if (overflowLt > 0) {
                refundLinhThach += overflowLt;
              }
            }

            const perk = ROLE_PERKS_MAP[picked.role_id] || picked.perk || `${em('su_sparkle')} Quyền Năng Tiên Giới`;
            const dbPerk = sanitizeRolePerkForDb(perk);
            const maxSlots = getMaxRoleSlotsByLevel(user.level || 1);
            const usedSlots = new Set((userRoles || [])
              .filter((r) => r.is_equipped && r.equipped_slot && Number(r.equipped_slot) <= maxSlots && (r.is_permanent || !r.expires_at || new Date(r.expires_at) > nowDate))
              .map((r) => Number(r.equipped_slot)));

            let isEquipped = Boolean(existing?.is_equipped);
            let equippedSlot = existing?.equipped_slot || null;
            if (!isEquipped || !equippedSlot || Number(equippedSlot) > maxSlots) {
              isEquipped = false;
              equippedSlot = null;
              for (let s = 1; s <= maxSlots; s += 1) {
                if (!usedSlots.has(s)) {
                  isEquipped = true;
                  equippedSlot = s;
                  break;
                }
              }
            }

            if (existing) {
              const prevRoleId = existing.id;
              const prevRoleSnap = {
                role_name: existing.role_name,
                role_perk: existing.role_perk,
                is_permanent: Boolean(existing.is_permanent),
                expires_at: existing.expires_at ?? null,
                is_equipped: Boolean(existing.is_equipped),
                equipped_slot: existing.equipped_slot ?? null,
              };
              const { error: roleWriteErr } = await supabase
                .from('user_roles')
                .update({
                  role_name: picked.name,
                  role_perk: dbPerk,
                  is_permanent: isPermanent,
                  expires_at: expiresAt,
                  is_equipped: isEquipped,
                  equipped_slot: equippedSlot,
                })
                .eq('id', existing.id);
              if (roleWriteErr) {
                console.error('[Gacha] user_roles update failed:', roleWriteErr);
                throw new Error(`Lưu Role thất bại: ${roleWriteErr.message}`);
              }
              batchRollbacks.push(async () => {
                await supabase.from('user_roles').update(prevRoleSnap).eq('id', prevRoleId);
              });
            } else {
              const insRoleId = picked.role_id;
              const { error: roleWriteErr } = await supabase.from('user_roles').insert({
                user_id: cleanId,
                role_id: picked.role_id,
                role_name: picked.name,
                role_perk: dbPerk,
                is_permanent: isPermanent,
                expires_at: expiresAt,
                is_equipped: isEquipped,
                equipped_slot: equippedSlot,
                source: 'gacha',
                paid_price: 0,
              });
              if (roleWriteErr) {
                console.error('[Gacha] user_roles insert failed:', roleWriteErr);
                throw new Error(`Lưu Role thất bại: ${roleWriteErr.message}`);
              }
              batchRollbacks.push(async () => {
                await supabase.from('user_roles').delete().eq('user_id', cleanId).eq('role_id', insRoleId);
              });
            }

            if (isEquipped) {
              addedDiscordRoleIds.add(picked.role_id);
            }

            const kind = existing && isPermanent
              ? 'upgrade_permanent'
              : existing
                ? 'stack_role'
                : 'new_role';

            results.push({
              kind,
              emoji: roleEmojiStr,
              role_id: picked.role_id,
              name: `${picked.name} (${durTier.label})`,
              rarity: `${roleTierEmoji(picked.rarity_key, tierEmoji(picked.rarity_key))} ${picked.rarity}`.trim(),
              rarity_key: picked.rarity_key,
              is_unique: false,
              duration: durTier.key,
              is_permanent: isPermanent,
              duration_days: isPermanent ? null : (durTier.days || null),
              expires_at: expiresAt,
              equipped: isEquipped,
              ...(overflowLt > 0
                ? {
                    overflow_days: Number(overflowDays.toFixed(2)),
                    overflow_lt: overflowLt,
                    extra_note: `Trần ${MAX_ROLE_ACCUMULATED_DAYS} ngày → quy đổi dư ${Math.round(overflowDays)} ngày thành +${overflowLt.toLocaleString('vi-VN')} LT`,
                  }
                : {}),
            });
          }
          continue;
        }

        if (pool === 'equipment') {
          let candidates = EQUIPMENT_CATALOG.filter((it) =>
            !it.is_exclusive_fuyumi
            && !it.is_hon_nguyen_only
            && !it.is_signature
            && !it.is_retired_fuyumi_legacy
            && Number(it.drop_rate ?? 0) > 0
            && it.rarity_key === rarityKey);
          let exhaustionCompLt = 0;
          let availUniques = [];
          const takenSet = new Set();
          if (rarityKey === 'mythic') {
            const { data: ownedMythics, error: ownedMythicErr } = await supabase
              .from('user_pet_items')
              .select('item_id')
              .eq('is_unique', true)
              .in('item_id', [...MYTHIC_UNIQUE_ITEM_IDS]);
            if (ownedMythicErr) throw new Error(`Item unique query failed: ${ownedMythicErr.message}`);
            for (const r of ownedMythics || []) takenSet.add(r.item_id);
            candidates = candidates.filter((c) => !(c.is_unique && takenSet.has(c.item_id)));
            const nonUniques = candidates.filter((c) => !c.is_unique);
            availUniques = candidates.filter((c) => c.is_unique);
            if (wantUnique === true) {
              if (availUniques.length > 0) {
                candidates = availUniques;
              } else if (nonUniques.length > 0) {
                candidates = nonUniques;
                exhaustionCompLt = uniqueExhaustLt;
                refundLinhThach += uniqueExhaustLt;
              }
            } else if (nonUniques.length > 0) {
              candidates = nonUniques;
            }
            if (candidates.length === 0) {
              refundLinhThach += uniqueExhaustLt;
              bonusStarStones += 5;
              results.push({
                kind: 'refund',
                emoji: tierEmoji('mythic'),
                rarity: 'Thần Thoại',
                rarity_key: 'mythic',
                is_unique: false,
                name: 'Thần Thoại Độc Nhất Đã Hết — Hoàn Quà Bồi Thường',
                compensation: `+${uniqueExhaustLt} Linh Thạch & +5 Tinh Thạch Nâng Sao`,
              });
              continue;
            }
          }

          const ENCHANT_GRADE_RANK = { D: 0, C: 1, B: 2, A: 3, S: 4 };
          let picked = candidates[Math.floor(rng() * candidates.length)];
          const rolledGrade = rollDefaultEnchantGrade(rng);
          const { data: ownItem, error: ownItemErr } = await supabase
            .from('user_pet_items')
            .select('id, quantity, enchant_grade')
            .eq('user_id', cleanId)
            .eq('item_id', picked.item_id)
            .maybeSingle();
          if (ownItemErr) throw new Error(`Item lookup failed: ${ownItemErr.message}`);

          if (!picked.is_signature && picked.rarity_key !== 'cuu_cuc' && shouldAutoSellRarity(picked.rarity_key) && (ownItem || !autoSellCfg.keep_new)) {
            let prevGrade = null;
            let upgradedGrade = false;
            if (ownItem) {
              prevGrade = String(ownItem.enchant_grade || 'D').toUpperCase();
              upgradedGrade = (ENCHANT_GRADE_RANK[rolledGrade] ?? 0) > (ENCHANT_GRADE_RANK[prevGrade] ?? 0);
              if (upgradedGrade) {
                const ownItemId = ownItem.id;
                const oldGrade = prevGrade;
                const { error: ugErr } = await supabase
                  .from('user_pet_items')
                  .update({ enchant_grade: rolledGrade })
                  .eq('id', ownItem.id);
                if (ugErr) throw new Error(`Item autosell grade upgrade failed: ${ugErr.message}`);
                batchRollbacks.push(async () => {
                  await supabase.from('user_pet_items').update({ enchant_grade: oldGrade }).eq('id', ownItemId);
                });
              }
            }
            const sellLt = getGachaDismantleValue('item', picked.rarity_key);
            autoSellCount += 1;
            autoSellLinhThach += sellLt;
            results.push({
              kind: 'autosell_item',
              emoji: itemEmoji(picked.item_id, tierEmoji(picked.rarity_key)),
              grade_emoji: gradeEmoji(rolledGrade),
              enchant_grade: rolledGrade,
              prev_grade: prevGrade,
              grade_upgraded: upgradedGrade,
              item_id: picked.item_id,
              name: picked.item_name,
              rarity: `${tierEmoji(picked.display_rarity_key || picked.rarity_key)} ${picked.rarity}`.trim(),
              rarity_key: picked.rarity_key,
              is_unique: Boolean(picked.is_unique),
              slot: picked.item_type,
              sell_lt: sellLt,
            });
            continue;
          }

          if (ownItem) {
            const ownItemId = ownItem.id;
            const prevQty = Math.max(1, Number(ownItem.quantity) || 1);
            const nextQty = prevQty + 1;
            const prevGrade = String(ownItem.enchant_grade || 'D').toUpperCase();
            const upgradedGrade = (ENCHANT_GRADE_RANK[rolledGrade] ?? 0) > (ENCHANT_GRADE_RANK[prevGrade] ?? 0);
            const bestGrade = upgradedGrade ? rolledGrade : prevGrade;

            const { error: dupItemErr } = await supabase
              .from('user_pet_items')
              .update({
                quantity: nextQty,
                ...(upgradedGrade ? { enchant_grade: bestGrade } : {}),
              })
              .eq('id', ownItem.id);
            if (dupItemErr) throw new Error(`Item duplicate update failed: ${dupItemErr.message}`);
            batchRollbacks.push(async () => {
              await supabase
                .from('user_pet_items')
                .update({
                  quantity: prevQty,
                  ...(upgradedGrade ? { enchant_grade: prevGrade } : {}),
                })
                .eq('id', ownItemId);
            });

            results.push({
              kind: 'duplicate_item',
              emoji: itemEmoji(picked.item_id, tierEmoji(picked.display_rarity_key || picked.rarity_key)),
              grade_emoji: gradeEmoji(bestGrade),
              enchant_grade: bestGrade,
              rolled_grade: rolledGrade,
              prev_grade: prevGrade,
              grade_upgraded: upgradedGrade,
              quantity: nextQty,
              item_id: picked.item_id,
              name: picked.item_name,
              rarity: `${tierEmoji(picked.display_rarity_key || picked.rarity_key)} ${picked.rarity}`.trim(),
              rarity_key: picked.rarity_key,
              is_unique: Boolean(picked.is_unique),
              slot: picked.item_type,
            });
          } else {
            const { error: insertItemErr } = await supabase.from('user_pet_items').insert({
              user_id: cleanId,
              item_id: picked.item_id,
              equipped_to_pet: null,
              slot: null,
              source: 'gacha',
              paid_price: 0,
              enchant_grade: rolledGrade,
              enchant_pity: 0,
              quantity: 1,
              is_unique: Boolean(picked.is_unique),
            });
            if (!insertItemErr) {
              const insItemId = picked.item_id;
              batchRollbacks.push(async () => {
                await supabase.from('user_pet_items').delete().eq('user_id', cleanId).eq('item_id', insItemId);
              });
            } else if (String(insertItemErr.code) === '23505') {
              let uniqueRecovered = false;
              if (picked.is_unique) {
                takenSet.add(picked.item_id);
                for (let attempt = 0; attempt < 3; attempt += 1) {
                  const remUniq = availUniques.filter((c) => !takenSet.has(c.item_id));
                  if (remUniq.length === 0) break;
                  const alt = remUniq[Math.floor(rng() * remUniq.length)];
                  takenSet.add(alt.item_id);
                  const { error: retryErr } = await supabase.from('user_pet_items').insert({
                    user_id: cleanId,
                    item_id: alt.item_id,
                    equipped_to_pet: null,
                    slot: null,
                    source: 'gacha',
                    paid_price: 0,
                    enchant_grade: rolledGrade,
                    enchant_pity: 0,
                    quantity: 1,
                    is_unique: true,
                  });
                  if (!retryErr) {
                    const insAltId = alt.item_id;
                    batchRollbacks.push(async () => {
                      await supabase.from('user_pet_items').delete().eq('user_id', cleanId).eq('item_id', insAltId);
                    });
                    picked = alt;
                    uniqueRecovered = true;
                    break;
                  }
                  if (String(retryErr.code) !== '23505') {
                    throw new Error(`Item unique retry insert failed: ${retryErr.message}`);
                  }
                }
              }
              if (!uniqueRecovered) {
                const fallbackPool = EQUIPMENT_CATALOG.filter((it) =>
              !it.is_exclusive_fuyumi
              && !it.is_hon_nguyen_only
              && !it.is_signature
              && !it.is_retired_fuyumi_legacy
              && Number(it.drop_rate ?? 0) > 0
              && it.rarity_key === 'mythic'
              && !it.is_unique);
                if (picked.is_unique && fallbackPool.length > 0) {
                  picked = fallbackPool[Math.floor(rng() * fallbackPool.length)];
                  refundLinhThach += uniqueExhaustLt;
                  exhaustionCompLt += uniqueExhaustLt;
                  const { data: exFb, error: exFbReadErr } = await supabase
                    .from('user_pet_items')
                    .select('id, quantity, enchant_grade')
                    .eq('user_id', cleanId)
                    .eq('item_id', picked.item_id)
                    .maybeSingle();
                  if (exFbReadErr) throw new Error(`Item 23505 fallback lookup failed: ${exFbReadErr.message}`);
                  if (exFb) {
                    const fbId = exFb.id;
                    const fbPrevQty = Math.max(1, Number(exFb.quantity || 1));
                    const { error: exFbUpErr } = await supabase.from('user_pet_items').update({ quantity: fbPrevQty + 1 }).eq('id', exFb.id);
                    if (exFbUpErr) throw new Error(`Item 23505 fallback update failed: ${exFbUpErr.message}`);
                    batchRollbacks.push(async () => {
                      await supabase.from('user_pet_items').update({ quantity: fbPrevQty }).eq('id', fbId);
                    });
                  } else {
                    const fbItemId = picked.item_id;
                    const { error: exFbInsErr } = await supabase.from('user_pet_items').insert({
                      user_id: cleanId,
                      item_id: picked.item_id,
                      equipped_to_pet: null,
                      slot: null,
                      source: 'gacha',
                      paid_price: 0,
                      enchant_grade: rolledGrade,
                      enchant_pity: 0,
                      quantity: 1,
                      is_unique: false,
                    });
                    if (exFbInsErr) throw new Error(`Item 23505 fallback insert failed: ${exFbInsErr.message}`);
                    batchRollbacks.push(async () => {
                      await supabase.from('user_pet_items').delete().eq('user_id', cleanId).eq('item_id', fbItemId);
                    });
                  }
                } else {
                  const { data: exOwn, error: exOwnReadErr } = await supabase
                    .from('user_pet_items')
                    .select('id, quantity')
                    .eq('user_id', cleanId)
                    .eq('item_id', picked.item_id)
                    .maybeSingle();
                  if (exOwnReadErr) throw new Error(`Item 23505 own lookup failed: ${exOwnReadErr.message}`);
                  if (exOwn) {
                    const ownId = exOwn.id;
                    const ownPrevQty = Math.max(1, Number(exOwn.quantity || 1));
                    const { error: exOwnUpErr } = await supabase.from('user_pet_items').update({ quantity: ownPrevQty + 1 }).eq('id', exOwn.id);
                    if (exOwnUpErr) throw new Error(`Item 23505 own update failed: ${exOwnUpErr.message}`);
                    batchRollbacks.push(async () => {
                      await supabase.from('user_pet_items').update({ quantity: ownPrevQty }).eq('id', ownId);
                    });
                  }
                }
              }
            } else {
              throw new Error(`Item insert failed: ${insertItemErr.message}`);
            }
            if (picked.is_unique || MYTHIC_UNIQUE_ITEM_IDS.has(picked.item_id)) {
              invalidateUniqueItemCard(picked.item_id);
            }
            results.push({
              kind: 'new_item',
              emoji: itemEmoji(picked.item_id, tierEmoji(picked.display_rarity_key || picked.rarity_key)),
              grade_emoji: gradeEmoji(rolledGrade),
              enchant_grade: rolledGrade,
              quantity: 1,
              item_id: picked.item_id,
              name: picked.item_name,
              rarity: `${tierEmoji(picked.display_rarity_key || picked.rarity_key)} ${picked.rarity}`.trim(),
              rarity_key: picked.rarity_key,
              is_unique: Boolean(picked.is_unique),
              slot: picked.item_type,
              ...(exhaustionCompLt > 0 ? { extra_note: `+${exhaustionCompLt} LT hết Độc Nhất` } : {}),
            });
          }
        } else if (pool === 'domain') {
          const resolveDomainSubPool = async (kind) => {
            const kPool = kind === 'domain' ? DOMAIN_CATALOG : kind === 'sense' ? DIVINE_SENSE_CATALOG : DIVINE_REALM_CATALOG;
            const kUniqueSet = kind === 'domain' ? MYTHIC_UNIQUE_DOMAIN_IDS : kind === 'sense' ? MYTHIC_UNIQUE_SENSE_IDS : MYTHIC_UNIQUE_REALM_IDS;
            let kCands = kPool.filter((x) => !x.is_exclusive_fuyumi && !x.is_hon_nguyen_only && !x.is_signature_domain && !x.is_signature && x.rarity_key === rarityKey);
            const kTaken = new Set();
            let kAvailUniq = [];
            if (rarityKey === 'mythic') {
              const { data: takenRows, error: takenErr } = await supabase
                .from('user_domains')
                .select('entity_id')
                .eq('entity_kind', kind)
                .eq('is_unique', true)
                .in('entity_id', [...kUniqueSet]);
              if (takenErr) throw new Error(`Domain unique query failed: ${takenErr.message}`);
              for (const r of takenRows || []) kTaken.add(r.entity_id);
              kCands = kCands.filter((c) => !(c.is_unique && kTaken.has(c.id)));
              kAvailUniq = kCands.filter((c) => c.is_unique);
            }
            return { entityKind: kind, fullPool: kPool, uniqueSet: kUniqueSet, candidates: kCands, takenSet: kTaken, availUniques: kAvailUniq };
          };

          let subState = await resolveDomainSubPool(pickDomainEntityKind(rng));
          if (rarityKey === 'mythic' && wantUnique === true && subState.availUniques.length === 0) {
            const altStates = [];
            for (const altKind of ['domain', 'sense', 'realm']) {
              if (altKind === subState.entityKind) continue;
              const altState = await resolveDomainSubPool(altKind);
              if (altState.availUniques.length > 0) altStates.push(altState);
            }
            if (altStates.length > 0) {
              subState = altStates[Math.floor(rng() * altStates.length)];
            }
          }

          const { entityKind, fullPool, takenSet } = subState;
          let { candidates, availUniques } = subState;
          let exhaustionCompLt = 0;
          if (rarityKey === 'mythic') {
            const nonUniques = candidates.filter((c) => !c.is_unique);
            if (wantUnique === true) {
              if (availUniques.length > 0) {
                candidates = availUniques;
              } else if (nonUniques.length > 0) {
                candidates = nonUniques;
                exhaustionCompLt = uniqueExhaustLt;
                refundLinhThach += uniqueExhaustLt;
              }
            } else if (nonUniques.length > 0) {
              candidates = nonUniques;
            }
            if (candidates.length === 0) {
              refundLinhThach += uniqueExhaustLt;
              bonusStarStones += 5;
              results.push({
                kind: 'refund',
                emoji: tierEmoji('mythic'),
                rarity: 'Thần Thoại',
                rarity_key: 'mythic',
                is_unique: false,
                name: 'Linh Vực Thần Thoại Độc Nhất Đã Hết — Hoàn Quà Bồi Thường',
                compensation: `+${uniqueExhaustLt} Linh Thạch & +5 Tinh Thạch Nâng Sao`,
              });
              continue;
            }
          }

          let picked = candidates[Math.floor(rng() * candidates.length)];
          const dIcon = entityKind === 'domain'
            ? domainEmoji(picked.id, tierEmoji(picked.rarity_key))
            : entityKind === 'sense'
              ? senseEmoji(picked.id, tierEmoji(picked.rarity_key))
              : realmEmojiById(picked.id, tierEmoji(picked.rarity_key));

          const { data: ownDomain, error: ownDomErr } = await supabase
            .from('user_domains')
            .select('id, quantity')
            .eq('user_id', cleanId)
            .eq('entity_kind', entityKind)
            .eq('entity_id', picked.id)
            .maybeSingle();
          if (ownDomErr) throw new Error(`Domain lookup failed: ${ownDomErr.message}`);

          if (shouldAutoSellRarity(picked.rarity_key) && (ownDomain || !autoSellCfg.keep_new)) {
            const sellLt = DOMAIN_DISMANTLE_VALUES[picked.rarity_key] || 6;
            autoSellCount += 1;
            autoSellLinhThach += sellLt;
            results.push({
              kind: 'autosell_domain',
              emoji: dIcon,
              entity_kind: entityKind,
              entity_id: picked.id,
              name: picked.name,
              rarity: `${tierEmoji(picked.rarity_key)} ${picked.rarity}`.trim(),
              rarity_key: picked.rarity_key,
              is_unique: Boolean(picked.is_unique),
              sell_lt: sellLt,
            });
            continue;
          }

          if (ownDomain) {
            const ownDomId = ownDomain.id;
            const prevDomQty = Math.max(1, Number(ownDomain.quantity) || 1);
            const nextQty = prevDomQty + 1;
            const { error: dupDomErr } = await supabase
              .from('user_domains')
              .update({ quantity: nextQty, updated_at: new Date().toISOString() })
              .eq('id', ownDomain.id);
            if (dupDomErr) throw new Error(`Domain duplicate update failed: ${dupDomErr.message}`);
            batchRollbacks.push(async () => {
              await supabase
                .from('user_domains')
                .update({ quantity: prevDomQty, updated_at: new Date().toISOString() })
                .eq('id', ownDomId);
            });
            results.push({
              kind: 'duplicate_domain',
              emoji: dIcon,
              quantity: nextQty,
              entity_kind: entityKind,
              entity_id: picked.id,
              name: picked.name,
              rarity: `${tierEmoji(picked.display_rarity_key || picked.rarity_key)} ${picked.rarity}`.trim(),
              rarity_key: picked.rarity_key,
              is_unique: Boolean(picked.is_unique),
            });
          } else {
            const { error: insertDomErr } = await supabase.from('user_domains').insert({
              user_id: cleanId,
              entity_kind: entityKind,
              entity_id: picked.id,
              quantity: 1,
              is_equipped: false,
              is_unique: Boolean(picked.is_unique),
              source: 'gacha',
            });
            if (!insertDomErr) {
              const insKind = entityKind;
              const insDomId = picked.id;
              batchRollbacks.push(async () => {
                await supabase
                  .from('user_domains')
                  .delete()
                  .eq('user_id', cleanId)
                  .eq('entity_kind', insKind)
                  .eq('entity_id', insDomId);
              });
            } else if (String(insertDomErr.code) === '23505') {
              let uniqueRecovered = false;
              if (picked.is_unique) {
                takenSet.add(picked.id);
                for (let attempt = 0; attempt < 3; attempt += 1) {
                  const remUniq = availUniques.filter((c) => !takenSet.has(c.id));
                  if (remUniq.length === 0) break;
                  const alt = remUniq[Math.floor(rng() * remUniq.length)];
                  takenSet.add(alt.id);
                  const { error: retryErr } = await supabase.from('user_domains').insert({
                    user_id: cleanId,
                    entity_kind: entityKind,
                    entity_id: alt.id,
                    quantity: 1,
                    is_equipped: false,
                    is_unique: true,
                    source: 'gacha',
                  });
                  if (!retryErr) {
                    const insKind = entityKind;
                    const insAltId = alt.id;
                    batchRollbacks.push(async () => {
                      await supabase
                        .from('user_domains')
                        .delete()
                        .eq('user_id', cleanId)
                        .eq('entity_kind', insKind)
                        .eq('entity_id', insAltId);
                    });
                    picked = alt;
                    uniqueRecovered = true;
                    break;
                  }
                  if (String(retryErr.code) !== '23505') {
                    throw new Error(`Domain unique retry insert failed: ${retryErr.message}`);
                  }
                }
              }
              if (!uniqueRecovered) {
                const fallbackPool = fullPool.filter((x) => !x.is_exclusive_fuyumi && !x.is_hon_nguyen_only && !x.is_signature_domain && !x.is_signature && x.rarity_key === 'mythic' && !x.is_unique);
                if (picked.is_unique && fallbackPool.length > 0) {
                  picked = fallbackPool[Math.floor(rng() * fallbackPool.length)];
                  refundLinhThach += uniqueExhaustLt;
                  exhaustionCompLt += uniqueExhaustLt;
                  const { data: exFb, error: exFbReadErr } = await supabase
                    .from('user_domains')
                    .select('id, quantity')
                    .eq('user_id', cleanId)
                    .eq('entity_kind', entityKind)
                    .eq('entity_id', picked.id)
                    .maybeSingle();
                  if (exFbReadErr) throw new Error(`Domain 23505 fallback lookup failed: ${exFbReadErr.message}`);
                  if (exFb) {
                    const fbId = exFb.id;
                    const fbPrevQty = Math.max(1, Number(exFb.quantity || 1));
                    const { error: exFbUpErr } = await supabase.from('user_domains').update({ quantity: fbPrevQty + 1, updated_at: new Date().toISOString() }).eq('id', exFb.id);
                    if (exFbUpErr) throw new Error(`Domain 23505 fallback update failed: ${exFbUpErr.message}`);
                    batchRollbacks.push(async () => {
                      await supabase.from('user_domains').update({ quantity: fbPrevQty, updated_at: new Date().toISOString() }).eq('id', fbId);
                    });
                  } else {
                    const fbKind = entityKind;
                    const fbDomId = picked.id;
                    const { error: exFbInsErr } = await supabase.from('user_domains').insert({
                      user_id: cleanId,
                      entity_kind: entityKind,
                      entity_id: picked.id,
                      quantity: 1,
                      is_equipped: false,
                      is_unique: false,
                      source: 'gacha',
                    });
                    if (exFbInsErr) throw new Error(`Domain 23505 fallback insert failed: ${exFbInsErr.message}`);
                    batchRollbacks.push(async () => {
                      await supabase
                        .from('user_domains')
                        .delete()
                        .eq('user_id', cleanId)
                        .eq('entity_kind', fbKind)
                        .eq('entity_id', fbDomId);
                    });
                  }
                } else {
                  const { data: exOwn, error: exOwnReadErr } = await supabase
                    .from('user_domains')
                    .select('id, quantity')
                    .eq('user_id', cleanId)
                    .eq('entity_kind', entityKind)
                    .eq('entity_id', picked.id)
                    .maybeSingle();
                  if (exOwnReadErr) throw new Error(`Domain 23505 own lookup failed: ${exOwnReadErr.message}`);
                  if (exOwn) {
                    const ownId = exOwn.id;
                    const ownPrevQty = Math.max(1, Number(exOwn.quantity || 1));
                    const { error: exOwnUpErr } = await supabase.from('user_domains').update({ quantity: ownPrevQty + 1, updated_at: new Date().toISOString() }).eq('id', exOwn.id);
                    if (exOwnUpErr) throw new Error(`Domain 23505 own update failed: ${exOwnUpErr.message}`);
                    batchRollbacks.push(async () => {
                      await supabase.from('user_domains').update({ quantity: ownPrevQty, updated_at: new Date().toISOString() }).eq('id', ownId);
                    });
                  }
                }
              }
            } else {
              throw new Error(`Domain insert failed: ${insertDomErr.message}`);
            }
            const finalDomIcon = entityKind === 'domain'
              ? domainEmoji(picked.id, tierEmoji(picked.rarity_key))
              : entityKind === 'sense'
                ? senseEmoji(picked.id, tierEmoji(picked.rarity_key))
                : realmEmojiById(picked.id, tierEmoji(picked.rarity_key));
            if (picked.is_unique) invalidateUniqueOwnersMapCache();
            results.push({
              kind: 'new_domain',
              emoji: finalDomIcon,
              quantity: 1,
              entity_kind: entityKind,
              entity_id: picked.id,
              name: picked.name,
              rarity: `${tierEmoji(picked.display_rarity_key || picked.rarity_key)} ${picked.rarity}`.trim(),
              rarity_key: picked.rarity_key,
              is_unique: Boolean(picked.is_unique),
              ...(exhaustionCompLt > 0 ? { extra_note: `+${exhaustionCompLt} LT hết Độc Nhất` } : {}),
            });
          }
        } else {
          const ENCHANT_GRADE_RANK = { D: 0, C: 1, B: 2, A: 3, S: 4 };
          let candidates = standardPets.filter((p) => p.rarity_key === rarityKey);
          let exhaustionCompLt = 0;
          let availUniques = [];
          const takenPets = new Set();
          if (rarityKey === 'mythic') {
            const { data: ownedUniquePets, error: ownedUniquePetsErr } = await supabase
              .from('user_pets')
              .select('pet_type')
              .eq('is_unique', true)
              .in('pet_type', [...MYTHIC_UNIQUE_PET_TYPES]);
            if (ownedUniquePetsErr) throw new Error(`Pet unique query failed: ${ownedUniquePetsErr.message}`);
            for (const r of ownedUniquePets || []) takenPets.add(r.pet_type);
            candidates = candidates.filter((p) => !(p.is_unique && takenPets.has(p.pet_type)));
            const nonUniques = candidates.filter((p) => !p.is_unique);
            availUniques = candidates.filter((p) => p.is_unique);
            if (wantUnique === true) {
              if (availUniques.length > 0) {
                candidates = availUniques;
              } else if (nonUniques.length > 0) {
                candidates = nonUniques;
                exhaustionCompLt = uniqueExhaustLt;
                refundLinhThach += uniqueExhaustLt;
              }
            } else if (nonUniques.length > 0) {
              candidates = nonUniques;
            }
            if (candidates.length === 0) {
              refundLinhThach += uniqueExhaustLt;
              bonusStarStones += 5;
              results.push({
                kind: 'refund',
                emoji: tierEmoji('mythic'),
                rarity: 'Thần Thoại',
                rarity_key: 'mythic',
                is_unique: false,
                name: 'Linh Thú Thần Thoại Độc Nhất Đã Hết — Hoàn Quà Bồi Thường',
                compensation: `+${uniqueExhaustLt} Linh Thạch & +5 Tinh Thạch Nâng Sao`,
              });
              continue;
            }
          }
          let picked = (rarityKey === 'mythic' && wantUnique === true && availUniques.length > 0 && candidates === availUniques)
            ? pickWeightedUniquePet(candidates, rng)
            : candidates[Math.floor(rng() * candidates.length)];
          const rolledGrade = rollDefaultEnchantGrade(rng);
          const { data: ownPet, error: ownPetErr } = await supabase
            .from('user_pets')
            .select('pet_id, quantity, enchant_grade')
            .eq('user_id', cleanId)
            .eq('pet_type', picked.pet_type)
            .maybeSingle();
          if (ownPetErr) throw new Error(`Pet lookup failed: ${ownPetErr.message}`);

          if (shouldAutoSellRarity(picked.rarity_key) && (ownPet || !autoSellCfg.keep_new)) {
            let prevGrade = null;
            let upgradedGrade = false;
            if (ownPet) {
              prevGrade = String(ownPet.enchant_grade || 'D').toUpperCase();
              upgradedGrade = (ENCHANT_GRADE_RANK[rolledGrade] ?? 0) > (ENCHANT_GRADE_RANK[prevGrade] ?? 0);
              if (upgradedGrade) {
                const ownPetId = ownPet.pet_id;
                const oldGrade = prevGrade;
                const { error: ugPetErr } = await supabase
                  .from('user_pets')
                  .update({ enchant_grade: rolledGrade })
                  .eq('pet_id', ownPet.pet_id);
                if (ugPetErr) throw new Error(`Pet autosell grade upgrade failed: ${ugPetErr.message}`);
                batchRollbacks.push(async () => {
                  await supabase.from('user_pets').update({ enchant_grade: oldGrade }).eq('pet_id', ownPetId);
                });
              }
            }
            const sellLt = getGachaDismantleValue('pet', picked.rarity_key);
            autoSellCount += 1;
            autoSellLinhThach += sellLt;
            results.push({
              kind: 'autosell_pet',
              emoji: petEmoji(picked.pet_type, tierEmoji(picked.rarity_key)),
              grade_emoji: gradeEmoji(rolledGrade),
              enchant_grade: rolledGrade,
              prev_grade: prevGrade,
              grade_upgraded: upgradedGrade,
              pet_type: picked.pet_type,
              name: picked.pet_name,
              rarity: `${tierEmoji(picked.rarity_key)} ${picked.rarity}`.trim(),
              rarity_key: picked.rarity_key,
              is_unique: Boolean(picked.is_unique),
              element: picked.element,
              sell_lt: sellLt,
            });
            continue;
          }

          if (ownPet) {
            const ownPetId = ownPet.pet_id;
            const prevQty = Math.max(1, Number(ownPet.quantity) || 1);
            const nextQty = prevQty + 1;
            const prevGrade = String(ownPet.enchant_grade || 'D').toUpperCase();
            const upgradedGrade = (ENCHANT_GRADE_RANK[rolledGrade] ?? 0) > (ENCHANT_GRADE_RANK[prevGrade] ?? 0);
            const bestGrade = upgradedGrade ? rolledGrade : prevGrade;

            const { error: dupPetErr } = await supabase
              .from('user_pets')
              .update({
                quantity: nextQty,
                ...(upgradedGrade ? { enchant_grade: bestGrade } : {}),
              })
              .eq('pet_id', ownPet.pet_id);
            if (dupPetErr) throw new Error(`Pet duplicate update failed: ${dupPetErr.message}`);
            batchRollbacks.push(async () => {
              await supabase
                .from('user_pets')
                .update({
                  quantity: prevQty,
                  ...(upgradedGrade ? { enchant_grade: prevGrade } : {}),
                })
                .eq('pet_id', ownPetId);
            });

            results.push({
              kind: 'duplicate_pet',
              emoji: petEmoji(picked.pet_type, tierEmoji(picked.display_rarity_key || picked.rarity_key)),
              grade_emoji: gradeEmoji(bestGrade),
              enchant_grade: bestGrade,
              rolled_grade: rolledGrade,
              prev_grade: prevGrade,
              grade_upgraded: upgradedGrade,
              quantity: nextQty,
              pet_type: picked.pet_type,
              name: picked.pet_name,
              rarity: `${tierEmoji(picked.display_rarity_key || picked.rarity_key)} ${picked.rarity}`.trim(),
              rarity_key: picked.rarity_key,
              is_unique: Boolean(picked.is_unique),
              element: picked.element,
            });
          } else {
            const { error: insertPetErr } = await supabase.from('user_pets').insert({
              user_id: cleanId,
              pet_name: picked.pet_name,
              pet_type: picked.pet_type,
              pet_rarity: picked.rarity,
              element: picked.element,
              hax_skill: picked.hax_skill,
              hax_description: picked.hax_description,
              level: 1,
              star: 1,
              atk: picked.base_atk,
              def: picked.base_def,
              spd: picked.base_spd,
              is_active: false,
              is_unique: Boolean(picked.is_unique),
              source: 'gacha',
              paid_price: 0,
              enchant_grade: rolledGrade,
              enchant_pity: 0,
              quantity: 1,
            });
            if (!insertPetErr) {
              const insPetType = picked.pet_type;
              batchRollbacks.push(async () => {
                await supabase.from('user_pets').delete().eq('user_id', cleanId).eq('pet_type', insPetType);
              });
            } else if (String(insertPetErr.code) === '23505') {
              let uniqueRecovered = false;
              if (picked.is_unique) {
                takenPets.add(picked.pet_type);
                for (let attempt = 0; attempt < 3; attempt += 1) {
                  const remUniq = availUniques.filter((p) => !takenPets.has(p.pet_type));
                  if (remUniq.length === 0) break;
                  const alt = pickWeightedUniquePet(remUniq, rng);
                  takenPets.add(alt.pet_type);
                  const { error: retryErr } = await supabase.from('user_pets').insert({
                    user_id: cleanId,
                    pet_name: alt.pet_name,
                    pet_type: alt.pet_type,
                    pet_rarity: alt.rarity,
                    element: alt.element,
                    hax_skill: alt.hax_skill,
                    hax_description: alt.hax_description,
                    level: 1,
                    star: 1,
                    atk: alt.base_atk,
                    def: alt.base_def,
                    spd: alt.base_spd,
                    is_active: false,
                    is_unique: true,
                    source: 'gacha',
                    paid_price: 0,
                    enchant_grade: rolledGrade,
                    enchant_pity: 0,
                    quantity: 1,
                  });
                  if (!retryErr) {
                    const insAltType = alt.pet_type;
                    batchRollbacks.push(async () => {
                      await supabase.from('user_pets').delete().eq('user_id', cleanId).eq('pet_type', insAltType);
                    });
                    picked = alt;
                    uniqueRecovered = true;
                    break;
                  }
                  if (String(retryErr.code) !== '23505') {
                    throw new Error(`Pet unique retry insert failed: ${retryErr.message}`);
                  }
                }
              }
              if (!uniqueRecovered) {
                const fallbackPool = standardPets.filter((p) => p.rarity_key === 'mythic' && !p.is_unique);
                if (picked.is_unique && fallbackPool.length > 0) {
                  picked = fallbackPool[Math.floor(rng() * fallbackPool.length)];
                  refundLinhThach += uniqueExhaustLt;
                  exhaustionCompLt += uniqueExhaustLt;
                  const { data: exFb, error: exFbReadErr } = await supabase
                    .from('user_pets')
                    .select('pet_id, quantity')
                    .eq('user_id', cleanId)
                    .eq('pet_type', picked.pet_type)
                    .maybeSingle();
                  if (exFbReadErr) throw new Error(`Pet 23505 fallback lookup failed: ${exFbReadErr.message}`);
                  if (exFb) {
                    const fbPetId = exFb.pet_id;
                    const fbPrevQty = Math.max(1, Number(exFb.quantity || 1));
                    const { error: exFbUpErr } = await supabase.from('user_pets').update({ quantity: fbPrevQty + 1 }).eq('pet_id', exFb.pet_id);
                    if (exFbUpErr) throw new Error(`Pet 23505 fallback update failed: ${exFbUpErr.message}`);
                    batchRollbacks.push(async () => {
                      await supabase.from('user_pets').update({ quantity: fbPrevQty }).eq('pet_id', fbPetId);
                    });
                  } else {
                    const fbPetType = picked.pet_type;
                    const { error: exFbInsErr } = await supabase.from('user_pets').insert({
                      user_id: cleanId,
                      pet_name: picked.pet_name,
                      pet_type: picked.pet_type,
                      pet_rarity: picked.rarity,
                      element: picked.element,
                      hax_skill: picked.hax_skill,
                      hax_description: picked.hax_description,
                      level: 1,
                      star: 1,
                      atk: picked.base_atk,
                      def: picked.base_def,
                      spd: picked.base_spd,
                      is_active: false,
                      is_unique: false,
                      source: 'gacha',
                      paid_price: 0,
                      enchant_grade: rolledGrade,
                      enchant_pity: 0,
                      quantity: 1,
                    });
                    if (exFbInsErr) throw new Error(`Pet 23505 fallback insert failed: ${exFbInsErr.message}`);
                    batchRollbacks.push(async () => {
                      await supabase.from('user_pets').delete().eq('user_id', cleanId).eq('pet_type', fbPetType);
                    });
                  }
                } else {
                  const { data: exOwn, error: exOwnReadErr } = await supabase
                    .from('user_pets')
                    .select('pet_id, quantity')
                    .eq('user_id', cleanId)
                    .eq('pet_type', picked.pet_type)
                    .maybeSingle();
                  if (exOwnReadErr) throw new Error(`Pet 23505 own lookup failed: ${exOwnReadErr.message}`);
                  if (exOwn) {
                    const ownPetId = exOwn.pet_id;
                    const ownPrevQty = Math.max(1, Number(exOwn.quantity || 1));
                    const { error: exOwnUpErr } = await supabase.from('user_pets').update({ quantity: ownPrevQty + 1 }).eq('pet_id', exOwn.pet_id);
                    if (exOwnUpErr) throw new Error(`Pet 23505 own update failed: ${exOwnUpErr.message}`);
                    batchRollbacks.push(async () => {
                      await supabase.from('user_pets').update({ quantity: ownPrevQty }).eq('pet_id', ownPetId);
                    });
                  }
                }
              }
            } else {
              throw new Error(`Pet insert failed: ${insertPetErr.message}`);
            }
            if (picked.is_unique) invalidateUniqueOwnersMapCache();
            results.push({
              kind: 'new_pet',
              emoji: petEmoji(picked.pet_type, tierEmoji(picked.display_rarity_key || picked.rarity_key)),
              grade_emoji: gradeEmoji(rolledGrade),
              enchant_grade: rolledGrade,
              quantity: 1,
              pet_type: picked.pet_type,
              name: picked.pet_name,
              rarity: `${tierEmoji(picked.display_rarity_key || picked.rarity_key)} ${picked.rarity}`.trim(),
              rarity_key: picked.rarity_key,
              is_unique: Boolean(picked.is_unique),
              element: picked.element,
              ...(exhaustionCompLt > 0 ? { extra_note: `+${exhaustionCompLt} LT hết Độc Nhất` } : {}),
            });
          }
        }
      }

      const totalBonusLt = refundLinhThach + autoSellLinhThach;
      const nowIso = new Date().toISOString();
      if (totalBonusLt > 0) {
        const bonusRes = await adjustUserLinhThachAtomic(cleanId, totalBonusLt, { client: supabase });
        if (!bonusRes.ok) throw new Error(`Gacha bonus LT credit failed: ${bonusRes.error}`);
        batchRollbacks.push(async () => {
          await adjustUserLinhThachAtomic(cleanId, -totalBonusLt, { client: supabase });
        });
        finalBalance = bonusRes.newBalance !== null ? Number(bonusRes.newBalance) : (finalBalance + totalBonusLt);
      }
      if (PITY_ENABLED_POOLS.includes(pool)) {
        const { error: pityErr } = await supabase
          .from('users')
          .update({ gacha_pity: pityState, updated_at: nowIso })
          .eq('user_id', cleanId);
        if (pityErr) throw new Error(`Gacha pity update failed: ${pityErr.message}`);
        batchRollbacks.push(async () => {
          await supabase
            .from('users')
            .update({ gacha_pity: initialPityState, updated_at: new Date().toISOString() })
            .eq('user_id', cleanId);
        });
      }
      if (bonusStarStones > 0) {
        const stoneRes = await adjustInventoryQtyAtomic(cleanId, 'pet_star_stone', 'consumable', bonusStarStones, null, { client: supabase });
        if (!stoneRes.ok) throw new Error(`Gacha star stone grant failed: ${stoneRes.error}`);
      }
      invalidateInventoryCache(cleanId);
    } catch (batchErr) {
      console.error('[Gacha] Mid-batch failure, rolling back:', batchErr);
      for (let rbIdx = batchRollbacks.length - 1; rbIdx >= 0; rbIdx -= 1) {
        try {
          await batchRollbacks[rbIdx]();
        } catch (rbErr) {
          console.error('[Gacha] Batch rollback step error:', rbErr);
        }
      }

      const totalLtToRefund = remainingCost + (!escrowedPayment?.fullyPaid ? alreadyEscrowedLt : 0);
      let restoredBalance = preDeductBalance + (!escrowedPayment?.fullyPaid ? alreadyEscrowedLt : 0);
      if (totalLtToRefund > 0) {
        try {
          const rfRes = await adjustUserLinhThachAtomic(cleanId, totalLtToRefund, { client: supabase });
          if (rfRes?.ok && rfRes.newBalance !== null) {
            restoredBalance = Number(rfRes.newBalance);
          }
        } catch (ltRbErr) {
          console.error('[Gacha] Failed to refund Linh Thach on rollback:', ltRbErr);
        }
      }
      if (usedTicket && ticketId) {
        try {
          await adjustInventoryQtyAtomic(cleanId, ticketId, 'consumable', count, null, { client: supabase });
        } catch (tkRbErr) {
          console.error('[Gacha] Failed to refund Gacha tickets on rollback:', tkRbErr);
        }
      }
      if (Number(potionConsume?.chargesUsed || 0) > 0) {
        try {
          const { data: lbRow } = await supabase
            .from('user_luck_buffs')
            .select('remaining_charges')
            .eq('user_id', cleanId)
            .maybeSingle();
          const curRem = lbRow ? Number(lbRow.remaining_charges || 0) : Number(potionConsume.remainingCharges || 0);
          await supabase
            .from('user_luck_buffs')
            .update({
              remaining_charges: Math.max(0, curRem + Number(potionConsume.chargesUsed)),
              updated_at: new Date().toISOString(),
            })
            .eq('user_id', cleanId);
        } catch (lbRbErr) {
          console.error('[Gacha] Failed to restore luck charges on rollback:', lbRbErr);
        }
      }
      invalidateInventoryCache(cleanId);

      const safeRollbackMsg = 'Hệ thống dữ liệu đang đồng bộ hoặc bận tạm thời — đã khôi phục nguyên vẹn toàn bộ chi phí lượt quay, đạo hữu vui lòng thử lại sau ít giây nhé!';
      return {
        success: false,
        status: 500,
        error: 'GACHA_BATCH_FAILED',
        escrow_refunded: !escrowedPayment?.fullyPaid && alreadyEscrowedLt > 0,
        pool,
        count,
        paid_with: paidWith,
        cost: 0,
        linh_thach: restoredBalance,
        linh_thach_fmt: restoredBalance.toLocaleString('vi-VN'),
        refund_linh_thach: 0,
        bonus_star_stones: 0,
        has_roles: 'false',
        add_role_ids: [],
        add_role_csv: '',
        dark_hand_triggered: false,
        has_dark_hand: 'false',
        results: [],
        summary_results: '• Đã hoàn trả nguyên vẹn chi phí lượt quay do hệ thống bận tạm thời.',
        message: safeRollbackMsg,
        description: safeRollbackMsg,
      };
    }

    const kindLabelMap = {
      new_item: 'Mới',
      new_pet: 'Mới',
      new_domain: 'Mới',
      new_role: 'Mới (Đeo/Lưu Túi)',
      stack_role: 'Cộng Dồn Ngày',
      upgrade_permanent: 'Thăng Hoa Vĩnh Viễn!',
      duplicate_item: 'Cộng Dồn Số Lượng',
      duplicate_pet: 'Cộng Dồn Số Lượng',
      duplicate_domain: 'Cộng Dồn Số Lượng',
      duplicate_role_refund: 'Đã Vĩnh Viễn (Hoàn Quà)',
      refund: 'Bồi thường',
    };
    const resultLines = results.map((r) => {
      if (r.kind === 'autosell_item' || r.kind === 'autosell_pet' || r.kind === 'autosell_domain' || r.kind === 'autosell_role') {
        const upgNote = r.grade_upgraded ? ` *(Kế thừa ${r.prev_grade} → ${r.enchant_grade}!)*` : '';
        return `• ${r.emoji || em('su_sparkle')}${r.grade_emoji ? ` ${r.grade_emoji}` : ''} **${r.name}** (${r.rarity}) — ${uiEm('ui_coin_gold')} **[+${r.sell_lt} LT]**${upgNote}`;
      }
      if (r.kind === 'duplicate_domain') {
        return `• ${r.emoji || em('su_realm_star')} **${r.name}** (${r.rarity}) — Trùng +1 (Kho: **×${r.quantity}**)`;
      }
      if (r.kind === 'duplicate_item' || r.kind === 'duplicate_pet') {
        const gradeNote = r.grade_upgraded
          ? ` • **Kế thừa Tư Chất ${r.prev_grade} → ${r.enchant_grade}!**`
          : ` • Giữ Tư Chất ${r.enchant_grade}`;
        return `• ${r.emoji || em('su_sparkle')}${r.grade_emoji ? ` ${r.grade_emoji}` : ''} **${r.name}** (${r.rarity}) — Trùng +1 (Kho: **×${r.quantity}**)${gradeNote}`;
      }
      return `• ${r.emoji || em('su_sparkle')}${r.grade_emoji ? ` ${r.grade_emoji}` : ''} **${r.name}** (${r.rarity}) — ${kindLabelMap[r.kind] || r.kind}${r.extra_note ? ` *(${r.extra_note})*` : ''}`;
    });
    const summaryResults = (() => {
      if (!resultLines.length) return '• Không có kết quả triệu hồi.';
      const safeLines = [];
      let totalLen = 0;
      for (const line of resultLines) {
        if (totalLen + line.length + 1 > 3500) break;
        safeLines.push(line);
        totalLen += line.length + 1;
      }
      return safeLines.join('\n');
    })();

    const roleIdsList = [...addedDiscordRoleIds];
    const poolLabel = pool === 'pet' ? 'Linh Thú' : pool === 'role' ? 'Role Quyền Năng' : pool === 'domain' ? 'Linh Vực • Thần Thức • Thần Cảnh' : 'Pháp Bảo';
    const costLabel = paidWith === 'linh_thach'
      ? `\`${cost}\` ${em('su_linhthach')}`
      : `\`${count}\` Vé Gacha (\`0\` ${em('su_linhthach')})`;
    const pityCur = PITY_ENABLED_POOLS.includes(pool) ? pityState[pool] : null;
    const pityLine = PITY_ENABLED_POOLS.includes(pool)
      ? `${em('su_realm_star')} **Pity Thần Thoại (${poolLabel})**: \`${pityCur}/${pityMax}\`${anyPityTriggered ? ` — ${em('su_sparkle')} **KÍCH HOẠT BẢO HIỂM THẦN THOẠI ${pityMax}!**` : ''}`
      : null;
    const footerNote = roleIdsList.length > 0
      ? `${em('su_sparkle')} Đã gắn **${roleIdsList.length} Role** vào hồ sơ Discord.`
      : null;
    const dupHeaderLine = (pool === 'role' || refundLinhThach > 0 || bonusStarStones > 0)
      ? `${em('pet_star_stone')} **Hoàn trả trùng lặp**: \`+${refundLinhThach}\` Linh Thạch • \`+${bonusStarStones}\` Tinh Thạch Sao`
      : null;
    const autoSellHeaderLine = autoSellCount > 0
      ? `${uiEm('ui_coin_gold')} **AutoSell tự bán (\`/autosell\`)**: \`${autoSellCount}\` món → **+${autoSellLinhThach.toLocaleString('vi-VN')}** ${em('su_linhthach')} **Linh Thạch**`
      : null;
    const luckLine = fortuneInfo ? formatLuckSummaryLines(fortuneInfo, { compact: true }) : null;

    const fullMessage = [
      `${em('su_gacha_dice')} **Bể quay**: \`${poolLabel}\` (\`${count}\` lượt • Chi phí ${costLabel})`,
      `${em('su_linhthach')} **Số dư còn lại**: \`${finalBalance.toLocaleString('vi-VN')}\` Linh Thạch`,
      pityLine,
      luckLine,
      dupHeaderLine,
      autoSellHeaderLine,
      `${em('su_sparkle')} **Kết quả**:`,
      summaryResults,
      footerNote,
    ].filter(Boolean).join('\n');

    if (supabase === _supabase) {
      void trackQuestActivity(cleanId, { rollDelta: count });
    }

    return {
      success: true,
      pool,
      count,
      paid_with: paidWith,
      cost,
      gacha_discount_pct: gachaDiscountPct,
      refund_linh_thach: refundLinhThach,
      autosell_count: autoSellCount,
      autosell_linh_thach: autoSellLinhThach,
      bonus_star_stones: bonusStarStones,
      pity_current: pityCur,
      pity_max: pityMax,
      pity_triggered: anyPityTriggered,
      gacha_pity: pityState,
      linh_thach: finalBalance,
      linh_thach_fmt: finalBalance.toLocaleString('vi-VN'),
      add_role_ids: roleIdsList,
      add_role_csv: roleIdsList.join(','),
      has_roles: roleIdsList.length > 0 ? 'true' : 'false',
      dark_hand_triggered: false,
      has_dark_hand: 'false',
      dark_hand_escrow_id: '',
      dark_hand_expires_unix: 0,
      dark_hand_alert_desc: '',
      results,
      summary_results: summaryResults,
      message: fullMessage,
      footer: '',
    };
  }, { priority: Boolean(options.priorityLock) });
}

export const AUTO_ROLL_SURCHARGE_RATE = 0.10;
const AUTO_ROLL_COOLDOWN_MS = 15_000;
const autoRollCooldowns = new Map();

export function clearAutoRollCooldownForTest() {
  autoRollCooldowns.clear();
}

export function normalizeAutoRollPool(raw) {
  const s = String(raw || 'equipment').trim().toLowerCase();
  if (['pet', 'linh_thu', 'linhthu'].includes(s)) return 'pet';
  if (['domain', 'linh_vuc', 'linhvuc', 'lanh_dia'].includes(s)) return 'domain';
  if (['role', 'quyen_nang'].includes(s)) return 'role';
  if (['signature', 'cuu_cuc', 'cuucuc', 'quaytran', 'tran', 'tran_bao', 'signature_gacha', 'chuyen_vu'].includes(s)) return 'signature';
  return 'equipment';
}

function normalizeAutoRollTarget(raw, pool = 'equipment') {
  const s = String(raw || '').trim().toLowerCase();
  if (!s || /^\{[^{}"]+\}$/.test(s)) {
    return pool === 'signature' ? 'cuu_cuc' : 'mythic';
  }
  if (['cuu_cuc', 'cuucuc', 'signature', 'tran', 'tran_bao', 'quaytran'].includes(s)) return 'cuu_cuc';
  if (['epic', 'tien_pham'].includes(s)) return 'epic';
  if (['supreme', 'chi_ton', 'chiton'].includes(s)) return 'supreme';
  if (['unique', 'doc_nhat'].includes(s)) return 'unique';
  if (['permanent_role', 'vinh_vien', 'role_vinh_vien'].includes(s)) return 'permanent_role';
  return 'mythic';
}

function normalizeAutoRollMax(raw) {
  if (raw === undefined) return 350;
  if (typeof raw === 'string' && (raw.trim() === '' || /^\{[^{}"]+\}$/.test(raw.trim()))) {
    return 350;
  }
  const n = parsePositiveSafeInt(raw);
  if (n === null) return null;
  if ([100, 350, 500, 1000].includes(n)) return n;
  return 350;
}

function isAutoRollResultHit(item, target) {
  if (!item) return false;
  if (target === 'permanent_role') {
    if (String(item.kind || '').startsWith('autosell')) return false;
    return Boolean(item.is_permanent);
  }
  const rk = String(item.rarity_key || '').toLowerCase();
  const isSignature = rk === 'cuu_cuc' || item.kind === 'signature_relic' || item.kind === 'signature_domain' || Boolean(item.is_signature_domain);
  const isUniqueItem = Boolean(item.is_unique);
  if (target === 'cuu_cuc') return isSignature;
  if (target === 'supreme') return rk === 'supreme';
  if (target === 'epic') return isSignature || isUniqueItem || ['epic', 'mythic', 'unique', 'unique_supreme', 'evolved_supreme', 'supreme', 'hon_nguyen'].includes(rk);
  if (target === 'mythic') return isSignature || isUniqueItem || ['mythic', 'unique', 'unique_supreme', 'evolved_supreme', 'supreme', 'hon_nguyen'].includes(rk);
  if (target === 'unique') return isSignature || isUniqueItem || ['unique', 'unique_supreme', 'evolved_supreme', 'supreme', 'hon_nguyen'].includes(rk);
  return false;
}

async function countLiveUnownedUnique(_cleanId, pool) {
  if (!supabase) return 0;
  if (pool === 'equipment') {
    const uniqueIds = [...(MYTHIC_UNIQUE_ITEM_IDS || [])];
    const { data } = await supabase.from('user_pet_items').select('item_id').eq('is_unique', true).in('item_id', uniqueIds);
    const owned = new Set((data || []).map((r) => r.item_id));
    return uniqueIds.filter((id) => !owned.has(id)).length;
  }
  if (pool === 'pet') {
    const uniqueTypes = [...(MYTHIC_UNIQUE_PET_TYPES || [])];
    const { data } = await supabase.from('user_pets').select('pet_type').eq('is_unique', true).in('pet_type', uniqueTypes);
    const owned = new Set((data || []).map((r) => r.pet_type));
    return uniqueTypes.filter((t) => !owned.has(t)).length;
  }
  if (pool === 'domain') {
    const uniqueDom = [
      ...(MYTHIC_UNIQUE_DOMAIN_IDS || []),
      ...(MYTHIC_UNIQUE_SENSE_IDS || []),
      ...(MYTHIC_UNIQUE_REALM_IDS || []),
    ];
    const { data } = await supabase.from('user_domains').select('entity_id').eq('is_unique', true).in('entity_id', uniqueDom);
    const owned = new Set((data || []).map((r) => r.entity_id));
    return uniqueDom.filter((id) => !owned.has(id)).length;
  }
  return 0;
}

export async function autoRollGacha(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return { success: false, status: 400, total_lt_spent: 0, rolls_executed: 0, message: 'ID người dùng không hợp lệ.' };
  }

  return withLock(cleanId, async () => {
    const pool = normalizeAutoRollPool(options.pool);
    const target = normalizeAutoRollTarget(options.target, pool);
    const isSignaturePool = pool === 'signature';
    const maxRolls = normalizeAutoRollMax(options.maxRolls);
    if (maxRolls === null) {
      return {
        success: false,
        status: 400,
        error: 'INVALID_MAX_ROLLS',
        total_lt_spent: 0,
        rolls_executed: 0,
        message: 'Giới hạn số lượt Auto-Roll phải là số nguyên dương hợp lệ!',
      };
    }

    let reserveLt = 0;
    if (options.reserveLt !== undefined) {
      const isBlankReserve = typeof options.reserveLt === 'string'
        && (options.reserveLt.trim() === '' || /^\{[^{}"]+\}$/.test(options.reserveLt.trim()));
      if (!isBlankReserve) {
        const parsedReserve = parsePositiveSafeInt(options.reserveLt, { min: 0 });
        if (parsedReserve === null) {
          return {
            success: false,
            status: 400,
            error: 'INVALID_RESERVE_LT',
            total_lt_spent: 0,
            rolls_executed: 0,
            message: 'Số Linh Thạch giữ lại phải là số nguyên không âm hợp lệ!',
          };
        }
        reserveLt = parsedReserve;
      }
    }

    if (target === 'permanent_role' && pool !== 'role') {
      const invalidTargetMsg = `Mục tiêu **Role Vĩnh Viễn** (\`permanent_role\`) chỉ áp dụng cho bể **Role Quyền Năng** (\`be_quay: role\`)! Đạo hữu đang chọn bể \`${pool}\` — vui lòng đổi \`muc_tieu\` sang \`epic\`, \`mythic\`, \`unique\` hoặc chuyển \`be_quay\` sang \`role\`.`;
      return {
        success: false,
        status: 400,
        error: 'INVALID_TARGET_FOR_POOL',
        pool,
        target,
        target_hit: false,
        rolls_executed: 0,
        base_lt_spent: 0,
        surcharge_lt: 0,
        total_lt_spent: 0,
        title: `${uiEm('ui_warn')} MỤC TIÊU KHÔNG HỢP LỆ CHO BỂ QUAY`,
        description: invalidTargetMsg,
        message: invalidTargetMsg,
      };
    }

    const useTicket = Boolean(options.useTicket === true || String(options.useTicket).toLowerCase() === 'true');
    if (pool === 'role' && useTicket) {
      return {
        success: false,
        status: 400,
        error: 'TICKET_NOT_SUPPORTED_FOR_POOL',
        pool,
        target,
        target_hit: false,
        rolls_executed: 0,
        base_lt_spent: 0,
        surcharge_lt: 0,
        total_lt_spent: 0,
        message: 'Bể **Role Quyền Năng** không có Vé Gacha — vui lòng chọn `dung_ve: Tắt` để Auto-Roll bằng Linh Thạch!',
      };
    }

    const rawPreset = String(options.autosellPreset || 'default').trim().toLowerCase();
    const autosellPreset = (!rawPreset || rawPreset === 'default' || /^\{[^{}"]+\}$/.test(rawPreset)) ? 'default' : rawPreset;
    const autosellOverrideVal = autosellPreset !== 'default' ? normalizeAutoSellConfig(autosellPreset) : undefined;

    const nowMs = options.now ? new Date(options.now).getTime() : Date.now();
    if (!options.skipCooldown) {
      const lastMs = autoRollCooldowns.get(cleanId) || 0;
      const remMs = AUTO_ROLL_COOLDOWN_MS - (nowMs - lastMs);
      if (remMs > 0) {
        return {
          success: false,
          status: 429,
          total_lt_spent: 0,
          rolls_executed: 0,
          message: `Auto-Roll đang hồi chiêu — vui lòng chờ **${Math.ceil(remMs / 1000)}s** nữa.`,
        };
      }
    }

    const testCtx = options.testCtx || null;

    if (target === 'unique' && !isSignaturePool) {
      const unowned = testCtx?.countUnownedUnique
        ? await testCtx.countUnownedUnique()
        : await countLiveUnownedUnique(cleanId, pool);
      if (unowned <= 0) {
        return {
          success: false,
          status: 400,
          pool,
          target,
          target_hit: false,
          rolls_executed: 0,
          base_lt_spent: 0,
          surcharge_lt: 0,
          total_lt_spent: 0,
          message: pool === 'role'
            ? `Bể gacha \`${pool}\` không có mục tiêu **Độc Nhất**, nên Auto-Roll đã dừng ngay (0 LT).`
            : `Toàn bộ vật phẩm **Độc Nhất** trong bể gacha \`${pool}\` trên toàn máy chủ đã được sở hữu hết (cạn suất toàn cục), nên Auto-Roll đã dừng ngay (0 LT).`,
        };
      }
    }

    if (!options.skipCooldown) {
      autoRollCooldowns.set(cleanId, nowMs);
    }

    let gachaDiscountPct = isSignaturePool
      ? 0
      : (testCtx?.gachaDiscountPct !== undefined
        ? Math.max(0, Number(testCtx.gachaDiscountPct) || 0)
        : Math.max(0, Number(options.gachaDiscountPct) || 0));

    const getBalance = testCtx?.getBalance || (async () => {
      const { user } = supabase === _supabase
        ? await ensureUserInitialized(cleanId, { username: options.username, avatarUrl: options.avatarUrl })
        : await ensureUserInitializedWithClient(supabase, cleanId, { username: options.username, avatarUrl: options.avatarUrl });
      if (!isSignaturePool && supabase && user && testCtx?.gachaDiscountPct === undefined && options.gachaDiscountPct === undefined) {
        if (supabase === _supabase) {
          const roleBuffs = await computeRoleBuffTotals(cleanId, Number(user.level) || 1).catch(() => null);
          gachaDiscountPct = Math.max(0, Number(roleBuffs?.gachaDiscountPct || 0));
        } else {
          const { data: eqRoles } = await supabase
            .from('user_roles')
            .select('role_id, is_permanent, expires_at, equipped_slot')
            .eq('user_id', cleanId)
            .eq('is_equipped', true);
          const roleBuffs = computeRoleBuffTotalsFromList((eqRoles || []).map((r) => r.role_id), Number(user.level) || 1);
          gachaDiscountPct = Math.max(0, Number(roleBuffs?.gachaDiscountPct || 0));
        }
      }
      return Number(user?.linh_thach || 0);
    });

    const sigWishlistOpt = options.wishlistPet ?? options.wishlist_pet ?? options.signature_wishlist ?? options.petType ?? options.pet_type;
    const runBatch = testCtx?.runBatch || (isSignaturePool
      ? ((batchCount) => rollSignatureGacha(cleanId, {
          count: batchCount,
          payWith: useTicket ? 'tickets' : 'lt',
          wishlistPet: sigWishlistOpt,
          rng: options.rng,
        }))
      : ((batchCount) => rollGacha(cleanId, {
          pool,
          count: batchCount,
          useTicket,
          ticketOnly: useTicket,
          skipDarkHand: true,
          autosellOverride: autosellOverrideVal,
          rng: options.rng,
          fortuneInfo: options.fortuneInfo,
          username: options.username,
          fallbackUsername: options.fallbackUsername,
          avatarUrl: options.avatarUrl,
        })));

    const gachaCfg = getRuntimeConfig('gacha');
    const sigPricing = getEffectiveSignaturePricing();
    const effectiveSurchargeRate = Number.isFinite(Number(gachaCfg.autoRollSurchargeRate))
      ? Number(gachaCfg.autoRollSurchargeRate)
      : AUTO_ROLL_SURCHARGE_RATE;
    const singleCost = isSignaturePool
      ? sigPricing.ltPerTicket
      : (pool === 'domain'
        ? Number(gachaCfg.domainSingleCost ?? DOMAIN_SINGLE_COST)
        : Number(gachaCfg.rollSingleCost ?? ROLL_SINGLE_COST));
    const tenCost = isSignaturePool
      ? sigPricing.lt10xCost
      : (pool === 'domain'
        ? Number(gachaCfg.domainTenCost ?? DOMAIN_TEN_COST)
        : Number(gachaCfg.rollTenCost ?? ROLL_TEN_COST));

    const rawMaxWallMs = Number(options.maxWallMs || 11500);
    const maxWallMs = Math.max(1000, Number.isFinite(rawMaxWallMs) ? rawMaxWallMs : 11500);
    const clockFn = typeof options.clockMs === 'function' ? options.clockMs : () => Date.now();
    const loopStartMs = clockFn();
    const abortSignal = options.signal || null;

    let rollsExecuted = 0;
    let baseLtSpent = 0;
    let accruedSurcharge = 0;
    let ticketsSpent = 0;
    let refundLt = 0;
    let autosellLt = 0;
    let targetHit = false;
    let stoppedCode = null;
    let stopReason = `Đạt giới hạn ${maxRolls} lượt`;
    let finalBalance = await getBalance();
    let lastSignaturePity = null;
    let lastSignatureFate = null;
    let lastWishlistPet = null;
    let cuuCucDrops = 0;
    const hitItems = [];
    const roleIdSet = new Set();

    const EXPECTED_USER_STOP_ERRORS = new Set([
      'INSUFFICIENT_TICKETS',
      'INSUFFICIENT_SIGNATURE_TICKETS',
      'INSUFFICIENT_LINH_THACH',
      'INSUFFICIENT_LT',
      'WISHLIST_PET_REQUIRED',
      'MISSING_WISHLIST_PET',
      'INVALID_WISHLIST_PET',
      'EXCLUSIVE_PET_NOT_ROLLABLE',
      'WISHLIST_PET_ALL_R5',
      'ALL_PUBLIC_SIGNATURES_MAXED_R5',
    ]);

    while (rollsExecuted < maxRolls) {
      if (abortSignal?.aborted) {
        stoppedCode = 'aborted';
        stopReason = `Đã dừng sớm sau ${rollsExecuted}/${maxRolls} lượt do kết nối đã đóng (vật phẩm đã lưu an toàn)`;
        break;
      }
      if (rollsExecuted > 0 && (clockFn() - loopStartMs) >= maxWallMs) {
        stoppedCode = 'time_budget';
        stopReason = `Tạm dừng an toàn sau ${rollsExecuted}/${maxRolls} lượt để tránh trễ mạng (hãy bấm Auto-Roll tiếp)`;
        break;
      }

      const remaining = maxRolls - rollsExecuted;
      const applyDiscount = (rawLt) => (
        (!isSignaturePool && gachaDiscountPct > 0)
          ? Math.max(1, Math.round(rawLt * (1 - gachaDiscountPct / 100)))
          : rawLt
      );
      const discountedTenCost = applyDiscount(tenCost);
      const discountedSingleCost = applyDiscount(singleCost);
      const canAffordBatch = (batchLt, alreadyDiscounted = false) => {
        const effectiveBatchLt = alreadyDiscounted ? batchLt : applyDiscount(batchLt);
        const nextTotalBase = baseLtSpent + effectiveBatchLt;
        const nextAccruedSurcharge = nextTotalBase > 0 ? Math.ceil(nextTotalBase * effectiveSurchargeRate) : 0;
        return (finalBalance - reserveLt) >= (effectiveBatchLt + nextAccruedSurcharge);
      };

      let batchCount = remaining >= 10 ? 10 : 1;
      if (!useTicket && batchCount === 10 && !canAffordBatch(discountedTenCost, true) && canAffordBatch(discountedSingleCost, true)) {
        batchCount = 1;
      }
      const estBatchLt = useTicket ? 0 : (batchCount === 10 ? discountedTenCost : discountedSingleCost);

      if (!useTicket && !canAffordBatch(estBatchLt, true)) {
        stopReason = reserveLt > 0
          ? `Đạt ngưỡng giữ lại ${reserveLt.toLocaleString('vi-VN')} LT`
          : 'Không đủ Linh Thạch cho lượt kế tiếp';
        break;
      }

      let batchRes = null;
      let batchThrew = false;
      try {
        batchRes = await runBatch(batchCount);
        const isTicketShort = batchRes?.error === 'INSUFFICIENT_TICKETS' || batchRes?.error === 'INSUFFICIENT_SIGNATURE_TICKETS';
        if (!batchRes?.success && useTicket && batchCount === 10 && isTicketShort) {
          batchCount = 1;
          batchRes = await runBatch(1);
        }
      } catch (batchErr) {
        console.error('[AutoRoll] runBatch error:', batchErr);
        batchThrew = true;
      }

      const isSystemBatchFailure = batchThrew || (
        !batchRes?.success
        && !EXPECTED_USER_STOP_ERRORS.has(String(batchRes?.error || ''))
      );

      if (isSystemBatchFailure) {
        if (rollsExecuted === 0) {
          const zeroRollErrMsg = 'Hệ thống dữ liệu đang đồng bộ hoặc bận tạm thời (0 lượt đã quay, chưa trừ Linh Thạch). Đạo hữu vui lòng thử lại sau ít giây nhé!';
          return {
            success: false,
            status: Number(batchRes?.status) || 500,
            error: batchRes?.error || 'AUTOROLL_BATCH_FAILED',
            pool,
            target,
            target_hit: false,
            rolls_executed: 0,
            base_lt_spent: 0,
            surcharge_lt: 0,
            total_lt_spent: 0,
            linh_thach: finalBalance,
            linh_thach_fmt: Number(finalBalance || 0).toLocaleString('vi-VN'),
            has_roles: 'false',
            add_role_ids: [],
            add_role_csv: '',
            title: `${uiEm('ui_warn')} TẠM DỪNG AUTO-ROLL`,
            description: zeroRollErrMsg,
            message: zeroRollErrMsg,
          };
        }
        stoppedCode = 'batch_error';
        stopReason = `Tạm dừng an toàn sau ${rollsExecuted}/${maxRolls} lượt do hệ thống bận tạm thời (vật phẩm các lượt trước đã lưu nguyên vẹn)`;
        break;
      }

      if (!batchRes?.success) {
        const isTicketShort = batchRes?.error === 'INSUFFICIENT_TICKETS' || batchRes?.error === 'INSUFFICIENT_SIGNATURE_TICKETS';
        if (rollsExecuted === 0) {
          const stopZeroMsg = isTicketShort
            ? (isSignaturePool ? 'Không đủ Vé Cầu Trấn để bắt đầu Auto-Roll!' : 'Không đủ Vé Gacha để bắt đầu Auto-Roll!')
            : (batchRes?.message || 'Không đủ Linh Thạch để bắt đầu Auto-Roll!');
          return {
            success: false,
            status: Number(batchRes?.status) || 400,
            error: batchRes?.error || 'INSUFFICIENT_FUNDS',
            pool,
            target,
            target_hit: false,
            rolls_executed: 0,
            base_lt_spent: 0,
            surcharge_lt: 0,
            total_lt_spent: 0,
            linh_thach: finalBalance,
            linh_thach_fmt: Number(finalBalance || 0).toLocaleString('vi-VN'),
            has_roles: 'false',
            add_role_ids: [],
            add_role_csv: '',
            title: `${uiEm('ui_warn')} CHƯA THỂ AUTO-ROLL`,
            description: stopZeroMsg,
            message: stopZeroMsg,
          };
        }
        stopReason = isTicketShort
          ? (isSignaturePool ? 'Đã dùng hết Vé Cầu Trấn' : 'Đã dùng hết Vé Gacha')
          : (batchRes?.message || 'Dừng sớm');
        break;
      }

      if (!isSignaturePool && batchRes.gacha_discount_pct !== undefined && batchRes.gacha_discount_pct !== null) {
        gachaDiscountPct = Math.max(0, Number(batchRes.gacha_discount_pct) || 0);
      }

      const actualRolls = Number(batchRes.rolls_executed ?? batchCount);
      rollsExecuted += Number.isFinite(actualRolls) && actualRolls > 0 ? actualRolls : batchCount;
      if (batchRes.paid_with === 'linh_thach' || batchRes.paid_with === 'lt') {
        const spent = batchRes.paid_with === 'lt'
          ? Number(batchRes.spent_lt ?? batchRes.cost ?? 0)
          : Number(batchRes.cost || 0);
        baseLtSpent += Math.max(0, spent);
        accruedSurcharge = baseLtSpent > 0 ? Math.ceil(baseLtSpent * effectiveSurchargeRate) : 0;
      }
      ticketsSpent += Number(batchRes.spent_tickets || 0);
      refundLt += Number(batchRes.refund_linh_thach ?? batchRes.refunded_lt ?? 0);
      autosellLt += Number(batchRes.autosell_linh_thach || 0);
      if (batchRes.linh_thach !== undefined) {
        finalBalance = Number(batchRes.linh_thach);
      }
      if (batchRes.signature_pity !== undefined) lastSignaturePity = Number(batchRes.signature_pity);
      if (batchRes.signature_fate_points !== undefined) lastSignatureFate = Number(batchRes.signature_fate_points);
      if (batchRes.wishlist_pet_type) lastWishlistPet = String(batchRes.wishlist_pet_type);
      cuuCucDrops += Number(batchRes.cuu_cuc_drops || 0);

      for (const rid of (batchRes.add_role_ids || [])) {
        if (rid) roleIdSet.add(String(rid));
      }

      const matched = (batchRes.results || []).filter((item) => isAutoRollResultHit(item, target));
      if (matched.length > 0) {
        targetHit = true;
        hitItems.push(...matched);
        stopReason = `Đã trúng mục tiêu (${target})`;
        break;
      }

      if (isSignaturePool && (batchRes.stopped_early || batchRes.is_wishlist_all_r5 || batchRes.is_all_public_maxed)) {
        stopReason = batchRes.is_all_public_maxed
          ? 'Toàn bộ Trấn Bảo Cứu Cực công khai đã đạt R5 MAX — Auto-Roll tự dừng'
          : 'Pet Tâm Nguyện đã đạt 3/3 Trấn Bảo R5 MAX — Auto-Roll tự dừng';
        break;
      }

      if (rollsExecuted < maxRolls) {
        if (abortSignal?.aborted) {
          stoppedCode = 'aborted';
          stopReason = `Đã dừng sớm sau ${rollsExecuted}/${maxRolls} lượt do kết nối đã đóng (vật phẩm đã lưu an toàn)`;
          break;
        }
        if ((clockFn() - loopStartMs) >= maxWallMs) {
          stoppedCode = 'time_budget';
          stopReason = `Tạm dừng an toàn sau ${rollsExecuted}/${maxRolls} lượt để tránh trễ mạng (hãy bấm Auto-Roll tiếp)`;
          break;
        }
      }

      if (target === 'unique' && !isSignaturePool) {
        const hadUniqueExhaustRefund = (batchRes.results || []).some(
          (r) => r.kind === 'refund' || (typeof r.extra_note === 'string' && r.extra_note.includes('hết Độc Nhất')),
        );
        if (hadUniqueExhaustRefund) {
          const liveRemaining = testCtx?.countUnownedUnique
            ? await testCtx.countUnownedUnique()
            : await countLiveUnownedUnique(cleanId, pool);
          if (liveRemaining <= 0) {
            stopReason = 'Kho Độc Nhất toàn server đã hết — Auto-Roll tự dừng';
            break;
          }
        }
      }
    }

    const surchargeLt = accruedSurcharge;
    if (surchargeLt > 0) {
      if (testCtx?.deductFee) {
        finalBalance = await testCtx.deductFee(surchargeLt);
      } else if (supabase) {
        const feeRes = await adjustUserLinhThachAtomic(cleanId, -surchargeLt, { client: supabase });
        if (!feeRes.ok) {
          console.error('[AutoRoll] Surcharge deduction failed:', feeRes.error);
          throw new Error('Không thể quyết toán phụ phí Auto-Roll tạm thời.');
        }
        if (feeRes.newBalance !== null) {
          finalBalance = Number(feeRes.newBalance);
        }
      }
    }

    const totalLtSpent = baseLtSpent + surchargeLt;
    const roleIdsList = [...roleIdSet];
    const hitNames = hitItems.slice(0, 5).map((h) => h.name || h.item_name || h.pet_name || h.domain_name || h.role_name || target).join(', ');
    const surchargePctLabel = Math.round(effectiveSurchargeRate * 100);
    const poolLabel = isSignaturePool ? 'ĐÀI QUAY TRẤN — BỂ TỔNG ROLL' : pool.toUpperCase();
    const title = `${em('su_sparkle')} KẾT QUẢ AUTO-ROLL (${poolLabel})`;
    const partialCompletion = stoppedCode === 'time_budget' || stoppedCode === 'batch_error' || (stoppedCode === 'aborted' && rollsExecuted > 0);
    const descLines = [
      `• **Trạng thái:** ${targetHit ? `TRÚNG MỤC TIÊU: **${hitNames}**` : stopReason}`,
      `• **Số lượt đã quay:** \`${rollsExecuted}/${maxRolls}\` lượt${partialCompletion ? ' *(hoàn thành một phần)*' : ''}`,
      `• **Chi phí quay:** \`${baseLtSpent.toLocaleString('vi-VN')} LT\` + **Phụ phí Auto-Roll (+${surchargePctLabel}%):** \`${surchargeLt.toLocaleString('vi-VN')} LT\` = **Tổng:** \`${totalLtSpent.toLocaleString('vi-VN')} LT\``,
      ...(ticketsSpent > 0 ? [`• **Vé đã dùng:** \`${ticketsSpent.toLocaleString('vi-VN')} ${isSignaturePool ? 'Vé Cầu Trấn' : 'Vé Gacha'}\` *(0% phụ phí LT)*`] : []),
      ...(isSignaturePool && lastSignaturePity !== null
        ? [`• **Đài Quay Trấn:** Pity \`${lastSignaturePity.toLocaleString('vi-VN')}/9.580\` • **Ấn Định Mệnh:** \`${lastSignatureFate ?? 0}/1\`${lastWishlistPet ? ` • **Tâm Nguyện:** \`${lastWishlistPet}\`` : ''}`]
        : []),
      `• **Tự bán rác / Hoàn trùng:** \`+${(autosellLt + refundLt).toLocaleString('vi-VN')} LT\``,
      `• **Số dư còn lại:** \`${Number(finalBalance || 0).toLocaleString('vi-VN')} LT\``,
    ];

    return {
      success: true,
      status: 200,
      pool,
      target,
      target_hit: targetHit,
      stop_reason: stopReason,
      stopped_reason: stoppedCode,
      partial_completion: partialCompletion,
      rolls_executed: rollsExecuted,
      base_lt_spent: baseLtSpent,
      surcharge_rate: effectiveSurchargeRate,
      surcharge_lt: surchargeLt,
      total_lt_spent: totalLtSpent,
      tickets_spent: ticketsSpent,
      autosell_lt: autosellLt,
      refund_lt: refundLt,
      linh_thach: finalBalance,
      linh_thach_fmt: Number(finalBalance || 0).toLocaleString('vi-VN'),
      ...(isSignaturePool ? {
        signature_pity: lastSignaturePity,
        signature_fate_points: lastSignatureFate,
        wishlist_pet_type: lastWishlistPet,
        cuu_cuc_drops: cuuCucDrops,
      } : {}),
      add_role_ids: roleIdsList,
      add_role_csv: roleIdsList.join(','),
      has_roles: roleIdsList.length > 0 ? 'true' : 'false',
      title,
      description: descLines.join('\n'),
      message: descLines.join('\n'),
    };
  });
}

function normalizeGiftType(rawType) {
  const s = String(rawType || '').trim().toLowerCase();
  if (s === 'linh_thach' || s === 'lt' || s === 'linhthach') return 'linh_thach';
  if (s === 'gacha_ticket_equip' || s === 've_phap_bao' || s === 'ticket_equip') return 'gacha_ticket_equip';
  if (s === 'gacha_ticket_pet' || s === 've_linh_thu' || s === 'ticket_pet') return 'gacha_ticket_pet';
  if (s === 'pet_star_stone' || s === 'tinh_thach_sao' || s === 'star_stone') return 'pet_star_stone';
  return '';
}

const GIFT_LABELS = {
  linh_thach: 'Linh Thạch',
  gacha_ticket_equip: 'Vé Rèn Pháp Bảo',
  gacha_ticket_pet: 'Vé Triệu Hồi Linh Thú',
  pet_star_stone: 'Tinh Thạch Nâng Sao',
};

/**
 * Tặng Linh Thạch hoặc Vật Phẩm cho đạo hữu khác (/tangqua)
 * - Yêu cầu người gửi đạt tối thiểu Lv.30, tuổi bot >= 14d, Snowflake >= 30d, hoạt động <= 7d
 * - Giới hạn Linh Thạch: người gửi 10.000 LT/ngày UTC+7 (thuế 15%), người nhận 10k/ngày & 50k/tuần, cặp 15k/tuần
 * - Giới hạn Vật Phẩm: 5 món/ngày UTC+7 (0% thuế)
 */
export async function sendGift(senderId, receiverId, rawGiftType, rawAmount, options = {}) {
  const giftErr = (status, error, message, extra = {}) => ({
    success: false,
    status,
    error,
    title: `${uiEm('ui_warn')} TẶNG QUÀ CHƯA THÀNH CÔNG`,
    color: '#ef4444',
    description: message,
    message,
    ...extra,
  });

  const cleanSender = sanitizeUserId(senderId);
  const cleanReceiver = sanitizeUserId(receiverId);
  if (!cleanSender || !cleanReceiver) {
    return giftErr(400, 'INVALID_USER_ID', 'ID người gửi hoặc người nhận không hợp lệ.');
  }
  if (cleanSender === cleanReceiver) {
    return giftErr(400, 'SELF_GIFT_FORBIDDEN', 'Không thể tự tặng quà cho chính mình!');
  }

  const giftType = normalizeGiftType(rawGiftType);
  if (!giftType) {
    return giftErr(
      400,
      'INVALID_GIFT_TYPE',
      'Loại quà không hợp lệ! Chỉ hỗ trợ `linh_thach`, `gacha_ticket_equip`, `gacha_ticket_pet`, `pet_star_stone`.',
    );
  }

  const amount = parsePositiveSafeInt(rawAmount);
  if (amount === null) {
    return giftErr(400, 'INVALID_AMOUNT', 'Số lượng quà tặng phải là số nguyên dương lớn hơn 0.');
  }

  return withGlobalUserLock([cleanSender, cleanReceiver], async () => {
    if (!supabase) {
      return giftErr(503, 'DB_UNAVAILABLE', 'Supabase chưa sẵn sàng.');
    }

    const now = options.now instanceof Date ? options.now : new Date();
    const nowMs = now.getTime();
    const giftDate = getVnDateKey(now);
    const weekStartDate = getQuanliWeekKey(now);
    const isFuyumiSender = isFuyumiExempt(cleanSender);
    const isFuyumiReceiver = isFuyumiExempt(cleanReceiver);
    const isFuyumiExemptTransfer = isFuyumiSender || isFuyumiReceiver;

    let preSyncSender = null;
    if (!isFuyumiExemptTransfer) {
      const { data: preRow } = await supabase
        .from('users')
        .select('*')
        .eq('user_id', cleanSender)
        .maybeSingle();
      if (preRow) preSyncSender = preRow;
    }

    const initUser = (uid, meta) => (
      supabase === _supabase
        ? ensureUserInitialized(uid, meta)
        : ensureUserInitializedWithClient(supabase, uid, meta)
    );

    const [{ user: sender }, { user: receiver }] = await Promise.all([
      initUser(cleanSender, {
        username: pickCleanDisplayValue(options.senderName, options.fallbackSenderName),
        avatarUrl: pickCleanDisplayValue(options.senderAvatar),
      }),
      initUser(cleanReceiver, {
        username: pickCleanDisplayValue(options.receiverName, options.fallbackReceiverName),
        avatarUrl: pickCleanDisplayValue(options.receiverAvatar),
      }),
    ]);

    if (!sender || !receiver) {
      return giftErr(500, 'USER_INIT_FAILED', 'Không thể khởi tạo hồ sơ tu sĩ.');
    }

    const econCfg = getRuntimeConfig('economy_misc');
    const giftMinLevel = Number(econCfg.giftMinLevel ?? GIFT_MIN_SENDER_LEVEL);
    const giftTaxRate = Number(econCfg.giftTaxRate ?? GIFT_TAX_RATE);
    const giftDailyItemCap = Number(econCfg.giftDailyItemCap ?? GIFT_MAX_ITEMS_PER_DAY);
    const giftReceiverDailyLtCap = Number(econCfg.giftReceiverDailyLtCap ?? GIFT_RECEIVER_DAILY_LT_CAP);
    const giftReceiverWeeklyLtCap = Number(econCfg.giftReceiverWeeklyLtCap ?? GIFT_RECEIVER_WEEKLY_LT_CAP);
    const giftPairWeeklyLtCap = Number(econCfg.giftPairWeeklyLtCap ?? GIFT_PAIR_WEEKLY_LT_CAP);
    const giftReceiverItemCap = Number(econCfg.giftReceiverDailyItemCap ?? 5);

    // Layer 4: Anti-clone cluster freeze check (gracefully ignored if table is pre-DDL; Fuyumi exempt)
    if (!isFuyumiExemptTransfer) {
      const [senderFreeze, receiverFreeze] = await Promise.all([
        isUserTangquaFrozen(cleanSender, { supabase }),
        isUserTangquaFrozen(cleanReceiver, { supabase }),
      ]);
      if (senderFreeze?.frozen) {
        return giftErr(
          403,
          'ANTI_CLONE_SENDER_FROZEN',
          'Tài khoản gửi hiện đang bị **tạm khóa quyền `/tangqua`** do cảnh báo bảo mật Anti-Clone. Vui lòng liên hệ Quản Trị Viên để xác minh!',
          { cluster_key: senderFreeze.flag?.cluster_key || null },
        );
      }
      if (receiverFreeze?.frozen) {
        return giftErr(
          403,
          'ANTI_CLONE_RECEIVER_FROZEN',
          'Tài khoản nhận hiện đang bị **tạm khóa quyền `/tangqua`** do cảnh báo bảo mật Anti-Clone. Vui lòng liên hệ Quản Trị Viên để xác minh!',
          { cluster_key: receiverFreeze.flag?.cluster_key || null },
        );
      }
    }

    // Layer 1: Sender real-account gates (Lv >= 30, bot age >= 14d, Discord Snowflake >= 30d, active <= 7d)
    if (!isFuyumiExemptTransfer) {
      if (Number(sender.level || 1) < giftMinLevel) {
        return giftErr(
          400,
          'LEVEL_TOO_LOW',
          `Cần đạt tối thiểu **Lv.${giftMinLevel}** (hiện Lv.${Number(sender.level || 1)}) mới có thể sử dụng \`/tangqua\`!`,
          {
            required_level: giftMinLevel,
            current_level: Number(sender.level || 1),
          },
        );
      }

      const snowflakeAgeDays = getDiscordSnowflakeAgeDays(cleanSender, now);
      if (snowflakeAgeDays === null || snowflakeAgeDays < GIFT_MIN_DISCORD_SNOWFLAKE_AGE_DAYS) {
        return giftErr(
          400,
          'DISCORD_ACCOUNT_TOO_NEW',
          `Tài khoản Discord cần đạt tối thiểu **${GIFT_MIN_DISCORD_SNOWFLAKE_AGE_DAYS} ngày tuổi** mới có thể gửi \`/tangqua\`!`,
          {
            required_discord_age_days: GIFT_MIN_DISCORD_SNOWFLAKE_AGE_DAYS,
            discord_age_days: snowflakeAgeDays === null ? null : Math.floor(snowflakeAgeDays),
          },
        );
      }

      const ageSource = preSyncSender || sender;
      const createdCandidates = [ageSource.created_at, ageSource.first_seen_at, ageSource.last_daily, ageSource.updated_at]
        .map((v) => (v ? Date.parse(v) : NaN))
        .filter((ms) => Number.isFinite(ms));
      const earliestMs = createdCandidates.length > 0 ? Math.min(...createdCandidates) : NaN;
      const botAgeDays = Number.isFinite(earliestMs) ? (nowMs - earliestMs) / 86_400_000 : -1;
      if (!Number.isFinite(botAgeDays) || botAgeDays < GIFT_MIN_BOT_ACCOUNT_AGE_DAYS) {
        return giftErr(
          400,
          'ACCOUNT_TOO_NEW',
          `Hồ sơ Tu Tiên cần tối thiểu **${GIFT_MIN_BOT_ACCOUNT_AGE_DAYS} ngày hoạt động** mới có thể gửi \`/tangqua\`!`,
          {
            required_bot_age_days: GIFT_MIN_BOT_ACCOUNT_AGE_DAYS,
            bot_age_days: Number.isFinite(botAgeDays) ? Math.max(0, Math.floor(botAgeDays)) : 0,
          },
        );
      }

      const activitySource = preSyncSender || sender;
      const activityCandidates = [
        activitySource.last_active,
        activitySource.last_active_at,
        activitySource.last_chat_exp_at,
        activitySource.voice_joined_at,
        activitySource.last_daily,
        activitySource.updated_at,
      ]
        .map((v) => (v ? Date.parse(v) : NaN))
        .filter((ms) => Number.isFinite(ms));
      const latestActiveMs = activityCandidates.length > 0 ? Math.max(...activityCandidates) : NaN;
      const inactiveDays = Number.isFinite(latestActiveMs) ? (nowMs - latestActiveMs) / 86_400_000 : Infinity;
      if (!Number.isFinite(inactiveDays) || inactiveDays > GIFT_MAX_INACTIVE_DAYS) {
        return giftErr(
          400,
          'SENDER_INACTIVE',
          `Tài khoản gửi cần có hoạt động trong **${GIFT_MAX_INACTIVE_DAYS} ngày gần nhất** mới có thể dùng \`/tangqua\`!`,
          {
            max_inactive_days: GIFT_MAX_INACTIVE_DAYS,
            inactive_days: Number.isFinite(inactiveDays) ? Math.floor(inactiveDays) : null,
          },
        );
      }
    }

    const [
      { data: senderWeekLogs, error: logErr },
      { data: receiverWeekLogs, error: recvLogErr },
      { data: senderRecentRecvLogs, error: relayLogErr },
    ] = await Promise.all([
      supabase
        .from('gift_logs')
        .select('sender_id, receiver_id, gift_type, amount, gift_date, created_at')
        .eq('sender_id', cleanSender)
        .gte('gift_date', weekStartDate),
      supabase
        .from('gift_logs')
        .select('sender_id, receiver_id, gift_type, amount, gift_date, created_at')
        .eq('receiver_id', cleanReceiver)
        .gte('gift_date', weekStartDate),
      supabase
        .from('gift_logs')
        .select('sender_id, receiver_id, gift_type, amount, gift_date, created_at')
        .eq('receiver_id', cleanSender)
        .eq('gift_type', 'linh_thach')
        .gte('gift_date', getPrevVnDateKey(now)),
    ]);
    if (logErr || recvLogErr || relayLogErr) {
      console.error('[Economy] Gift logs query failed:', logErr || recvLogErr || relayLogErr);
      return giftErr(500, 'GIFT_LOGS_QUERY_FAILED', 'Hệ thống dữ liệu đang bận tạm thời, đạo hữu vui lòng thử lại sau ít giây nhé!');
    }

    const todayLogs = (senderWeekLogs || []).filter((l) => l.gift_date === giftDate);
    const receiverLogs = (receiverWeekLogs || []).filter((l) => l.gift_date === giftDate);

    if (giftType === 'linh_thach') {
      const senderLevel = Number(sender.level || 1);
      const dailyLtLimit = isFuyumiExemptTransfer ? Number.MAX_SAFE_INTEGER : getDailyLtGiftLimitByLevel(senderLevel);
      const sentLtToday = todayLogs
        .filter((l) => l.gift_type === 'linh_thach')
        .reduce((sum, l) => sum + Number(l.amount || 0), 0);

      // Layer 3: 24h Relay Lock (received LT via /tangqua within 24h -> cannot re-send LT)
      if (!isFuyumiExemptTransfer) {
        const relayWindowMs = GIFT_RELAY_LOCK_HOURS * 3600_000;
        let latestRecvMs = null;
        for (const rLog of (senderRecentRecvLogs || [])) {
          if (rLog.gift_type !== 'linh_thach' || Number(rLog.amount || 0) <= 0) continue;
          const ts = rLog.created_at ? Date.parse(rLog.created_at) : NaN;
          if (Number.isFinite(ts)) {
            if (nowMs - ts < relayWindowMs && nowMs - ts >= 0) {
              if (latestRecvMs === null || ts > latestRecvMs) latestRecvMs = ts;
            }
          } else if (rLog.gift_date === giftDate) {
            latestRecvMs = nowMs;
          }
        }
        if (latestRecvMs !== null) {
          const remMs = Math.max(60_000, relayWindowMs - Math.max(0, nowMs - latestRecvMs));
          const remHours = Math.ceil(remMs / 3600_000);
          return giftErr(
            400,
            'RELAY_LOCK_24H',
            `Tài khoản vừa nhận Linh Thạch qua \`/tangqua\` trong vòng **${GIFT_RELAY_LOCK_HOURS} giờ** qua — khóa chuyển tiếp còn khoảng **${remHours} giờ** để bảo vệ kinh tế!`,
            {
              relay_lock_hours: GIFT_RELAY_LOCK_HOURS,
              remaining_ms: remMs,
            },
          );
        }

        if (sentLtToday + amount > dailyLtLimit) {
          const remaining = Math.max(0, dailyLtLimit - sentLtToday);
          return giftErr(
            400,
            'DAILY_LT_GIFT_LIMIT',
            `Vượt hạn mức tặng Linh Thạch hôm nay! Đã gửi **${sentLtToday.toLocaleString('vi-VN')}/${dailyLtLimit.toLocaleString('vi-VN')}**, còn lại **${remaining.toLocaleString('vi-VN')}** ${em('su_linhthach')}.`,
            {
              sent_today: sentLtToday,
              daily_limit: dailyLtLimit,
              remaining,
            },
          );
        }

        const receivedLtToday = receiverLogs
          .filter((l) => l.gift_type === 'linh_thach')
          .reduce((sum, l) => sum + Number(l.amount || 0), 0);
        if (receivedLtToday + amount > giftReceiverDailyLtCap) {
          const recvRem = Math.max(0, giftReceiverDailyLtCap - receivedLtToday);
          return giftErr(
            400,
            'RECEIVER_DAILY_LT_GIFT_LIMIT',
            `Người nhận đã đạt hạn mức nhận Linh Thạch trong ngày (**${receivedLtToday.toLocaleString('vi-VN')}/${giftReceiverDailyLtCap.toLocaleString('vi-VN')} LT**, còn nhận được **${recvRem.toLocaleString('vi-VN')} LT**)!`,
            {
              received_today: receivedLtToday,
              daily_limit: giftReceiverDailyLtCap,
              remaining: recvRem,
            },
          );
        }

        const receivedLtThisWeek = (receiverWeekLogs || [])
          .filter((l) => l.gift_type === 'linh_thach')
          .reduce((sum, l) => sum + Number(l.amount || 0), 0);
        if (receivedLtThisWeek + amount > giftReceiverWeeklyLtCap) {
          const recvWeekRem = Math.max(0, giftReceiverWeeklyLtCap - receivedLtThisWeek);
          return giftErr(
            400,
            'RECEIVER_WEEKLY_LT_GIFT_LIMIT',
            `Người nhận đã đạt hạn mức nhận Linh Thạch trong tuần (**${receivedLtThisWeek.toLocaleString('vi-VN')}/${giftReceiverWeeklyLtCap.toLocaleString('vi-VN')} LT**, còn nhận được **${recvWeekRem.toLocaleString('vi-VN')} LT**)!`,
            {
              received_week: receivedLtThisWeek,
              weekly_limit: giftReceiverWeeklyLtCap,
              remaining: recvWeekRem,
            },
          );
        }

        const pairLtThisWeek = (senderWeekLogs || [])
          .filter((l) => l.gift_type === 'linh_thach' && String(l.receiver_id || '') === cleanReceiver)
          .reduce((sum, l) => sum + Number(l.amount || 0), 0);
        if (pairLtThisWeek + amount > giftPairWeeklyLtCap) {
          const pairRem = Math.max(0, giftPairWeeklyLtCap - pairLtThisWeek);
          return giftErr(
            400,
            'PAIR_WEEKLY_LT_GIFT_LIMIT',
            `Vượt hạn mức chuyển Linh Thạch giữa cùng cặp tài khoản trong tuần (**${pairLtThisWeek.toLocaleString('vi-VN')}/${giftPairWeeklyLtCap.toLocaleString('vi-VN')} LT**, còn lại **${pairRem.toLocaleString('vi-VN')} LT**)!`,
            {
              pair_week: pairLtThisWeek,
              pair_weekly_limit: giftPairWeeklyLtCap,
              remaining: pairRem,
            },
          );
        }
      }

      const taxAmount = Math.max(1, Math.ceil(amount * giftTaxRate));
      const netReceived = amount - taxAmount;
      if (netReceived <= 0) {
        return giftErr(
          400,
          'GIFT_AMOUNT_TOO_SMALL',
          'Số Linh Thạch tặng phải lớn hơn mức thuế tối thiểu (tối thiểu 2 LT)!',
        );
      }

      const senderBal = Number(sender.linh_thach || 0);
      if (senderBal < amount) {
        return giftErr(
          400,
          'INSUFFICIENT_LINH_THACH',
          `Không đủ Linh Thạch để tặng! Cần **${amount.toLocaleString('vi-VN')}**, hiện có **${senderBal.toLocaleString('vi-VN')}** ${em('su_linhthach')}.`,
          {
            required: amount,
            balance: senderBal,
          },
        );
      }

      const senderDedRes = await adjustUserLinhThachAtomic(cleanSender, -amount, { client: supabase });
      if (!senderDedRes.ok) {
        const curBal = Number(senderDedRes.newBalance ?? senderBal);
        return giftErr(
          400,
          'INSUFFICIENT_LINH_THACH',
          `Không đủ Linh Thạch để tặng! Cần **${amount.toLocaleString('vi-VN')}**, hiện có **${curBal.toLocaleString('vi-VN')}** ${em('su_linhthach')}.`,
          {
            required: amount,
            balance: curBal,
          },
        );
      }
      const recvAddRes = await adjustUserLinhThachAtomic(cleanReceiver, netReceived, { client: supabase });
      if (!recvAddRes.ok) {
        await adjustUserLinhThachAtomic(cleanSender, amount, { client: supabase }).catch(() => {});
        console.error('[Economy] Gift receiver credit failed:', recvAddRes.error);
        return giftErr(500, 'GIFT_RECEIVER_CREDIT_FAILED', 'Hệ thống dữ liệu đang đồng bộ hoặc bận tạm thời — đã hoàn lại nguyên vẹn Linh Thạch!');
      }
      const newSenderBal = senderDedRes.newBalance !== null ? Number(senderDedRes.newBalance) : (senderBal - amount);
      const newReceiverBal = recvAddRes.newBalance !== null ? Number(recvAddRes.newBalance) : (Number(receiver.linh_thach || 0) + netReceived);

      const { error: giftLogErr } = await supabase.from('gift_logs').insert({
        sender_id: cleanSender,
        receiver_id: cleanReceiver,
        gift_type: 'linh_thach',
        amount,
        tax_amount: taxAmount,
        gift_date: giftDate,
        created_at: now.toISOString(),
      });
      if (giftLogErr) {
        const revRes = await adjustUserLinhThachAtomic(cleanReceiver, -netReceived, { client: supabase }).catch((e) => ({ ok: false, error: e?.message || 'EXCEPTION' }));
        if (revRes?.ok) {
          await adjustUserLinhThachAtomic(cleanSender, amount, { client: supabase }).catch(() => {});
        } else {
          console.error('[Economy] Gift log failed AND receiver debit rollback failed — withholding sender refund to prevent LT dupe:', {
            cleanSender,
            cleanReceiver,
            amount,
            netReceived,
            revErr: revRes?.error,
          });
        }
        console.error('[Economy] Gift log insert failed:', giftLogErr);
        return giftErr(
          500,
          'GIFT_LOG_INSERT_FAILED',
          revRes?.ok
            ? 'Hệ thống dữ liệu đang đồng bộ hoặc bận tạm thời — đã hoàn lại nguyên vẹn Linh Thạch!'
            : 'Hệ thống dữ liệu đang đồng bộ khi ghi nhận quà tặng — giao dịch đang chờ đối soát, vui lòng báo BQT nếu cần hỗ trợ!',
        );
      }

      const limitText = isFuyumiExemptTransfer
        ? 'Miễn giới hạn'
        : `\`${(sentLtToday + amount).toLocaleString('vi-VN')}/${dailyLtLimit.toLocaleString('vi-VN')}\``;
      const ltSuccessMsg = `${em('su_sparkle')} **${sender.username}** đã tặng **${amount.toLocaleString('vi-VN')}** ${em('su_linhthach')} **Linh Thạch** cho **${receiver.username}**!\n• Thuế chuyển giao Tiên Giới (${Math.round(giftTaxRate * 100)}%): **-${taxAmount.toLocaleString('vi-VN')}** • Thực nhận: **+${netReceived.toLocaleString('vi-VN')}** ${em('su_linhthach')}\n• Số dư còn lại: **${newSenderBal.toLocaleString('vi-VN')}** • Hạn mức ngày: ${limitText}`;

      return {
        success: true,
        title: `${uiEm('ui_gift_box')} TẶNG QUÀ THÀNH CÔNG`,
        color: '#10b981',
        description: ltSuccessMsg,
        gift_type: 'linh_thach',
        amount,
        tax_amount: taxAmount,
        received_amount: netReceived,
        sender_balance: newSenderBal,
        receiver_balance: newReceiverBal,
        sent_today: sentLtToday + amount,
        daily_limit: isFuyumiExemptTransfer ? null : dailyLtLimit,
        fuyumi_exempt: isFuyumiExemptTransfer,
        message: ltSuccessMsg,
      };
    }

    const sentItemsToday = todayLogs
      .filter((l) => l.gift_type !== 'linh_thach')
      .reduce((sum, l) => sum + Number(l.amount || 0), 0);

    if (!isFuyumiExemptTransfer && sentItemsToday + amount > giftDailyItemCap) {
      const remaining = Math.max(0, giftDailyItemCap - sentItemsToday);
      return giftErr(
        400,
        'DAILY_ITEM_GIFT_LIMIT',
        `Vượt hạn mức tặng Vật Phẩm hôm nay! Đã tặng **${sentItemsToday}/${giftDailyItemCap}** món, còn lại **${remaining}** lượt.`,
        {
          sent_today: sentItemsToday,
          daily_limit: giftDailyItemCap,
          remaining,
        },
      );
    }

    const receivedItemsToday = receiverLogs
      .filter((l) => l.gift_type !== 'linh_thach')
      .reduce((sum, l) => sum + Number(l.amount || 0), 0);

    if (!isFuyumiExemptTransfer && receivedItemsToday + amount > giftReceiverItemCap) {
      const recvRem = Math.max(0, giftReceiverItemCap - receivedItemsToday);
      return giftErr(
        400,
        'RECEIVER_DAILY_ITEM_GIFT_LIMIT',
        `Người nhận đã đạt hạn mức nhận Vật Phẩm hôm nay (**${receivedItemsToday}/${giftReceiverItemCap}** món, còn nhận được **${recvRem}**)!`,
        {
          received_today: receivedItemsToday,
          daily_limit: giftReceiverItemCap,
          remaining: recvRem,
        },
      );
    }

    const { data: senderInv } = await supabase
      .from('user_inventory')
      .select('quantity')
      .eq('user_id', cleanSender)
      .eq('item_id', giftType)
      .maybeSingle();
    const senderQty = Number(senderInv?.quantity || 0);
    if (senderQty < amount) {
      return giftErr(
        400,
        'INSUFFICIENT_ITEM',
        `Trong túi không đủ **${GIFT_LABELS[giftType]}**! Cần **${amount}**, hiện có **${senderQty}**.`,
        {
          required: amount,
          available: senderQty,
        },
      );
    }

    const senderInvRes = await adjustInventoryQtyAtomic(cleanSender, giftType, 'consumable', -amount, null, { client: supabase });
    if (!senderInvRes.ok) {
      const avail = Number(senderInvRes.newQty ?? senderQty);
      return giftErr(
        400,
        'INSUFFICIENT_ITEM',
        `Trong túi không đủ **${GIFT_LABELS[giftType]}**! Cần **${amount}**, hiện có **${avail}**.`,
        {
          required: amount,
          available: avail,
        },
      );
    }
    const recvInvRes = await adjustInventoryQtyAtomic(cleanReceiver, giftType, 'consumable', amount, null, { client: supabase });
    if (!recvInvRes.ok) {
      await adjustInventoryQtyAtomic(cleanSender, giftType, 'consumable', amount, null, { client: supabase }).catch(() => {});
      console.error('[Economy] Gift receiver item credit failed:', recvInvRes.error);
      return giftErr(500, 'GIFT_RECEIVER_ITEM_FAILED', 'Hệ thống dữ liệu đang đồng bộ hoặc bận tạm thời — đã hoàn lại vật phẩm vào túi!');
    }
    const { error: giftItemLogErr } = await supabase.from('gift_logs').insert({
      sender_id: cleanSender,
      receiver_id: cleanReceiver,
      gift_type: giftType,
      amount,
      tax_amount: 0,
      gift_date: giftDate,
      created_at: now.toISOString(),
    });
    if (giftItemLogErr) {
      const revItemRes = await adjustInventoryQtyAtomic(cleanReceiver, giftType, 'consumable', -amount, null, { client: supabase })
        .catch((e) => ({ ok: false, error: e?.message || 'EXCEPTION' }));
      if (revItemRes?.ok) {
        await adjustInventoryQtyAtomic(cleanSender, giftType, 'consumable', amount, null, { client: supabase }).catch(() => {});
        console.error('[Economy] Gift item log insert failed (rolled back cleanly):', giftItemLogErr);
        return giftErr(500, 'GIFT_ITEM_LOG_FAILED', 'Hệ thống dữ liệu đang đồng bộ hoặc bận tạm thời — đã hoàn lại vật phẩm vào túi!');
      }
      console.error('[Economy] Gift item log insert failed AND receiver debit rollback failed — withholding sender refund to prevent duplication:', {
        giftItemLogErr,
        revItemRes,
        cleanSender,
        cleanReceiver,
        giftType,
        amount,
      });
      return giftErr(500, 'GIFT_ITEM_LOG_FAILED', 'Hệ thống ghi nhật ký tặng quà tạm thời gặp lỗi — vật phẩm đã chuyển tới người nhận và không bị hoàn trùng.');
    }
    const nextSenderQty = senderInvRes.newQty;
    const nextReceiverQty = recvInvRes.newQty;
    invalidateInventoryCache(cleanSender);
    invalidateInventoryCache(cleanReceiver);

    const itemSuccessMsg = `${em('su_sparkle')} **${sender.username}** đã tặng **×${amount} ${GIFT_LABELS[giftType]}** cho **${receiver.username}**!\n• Trong túi còn lại: **${nextSenderQty}** • Hạn mức vật phẩm ngày: \`${sentItemsToday + amount}/${giftDailyItemCap}\``;

    return {
      success: true,
      title: `${uiEm('ui_gift_box')} TẶNG QUÀ THÀNH CÔNG`,
      color: '#10b981',
      description: itemSuccessMsg,
      gift_type: giftType,
      item_name: GIFT_LABELS[giftType],
      amount,
      tax_amount: 0,
      received_amount: amount,
      sender_qty: nextSenderQty,
      receiver_qty: nextReceiverQty,
      sent_today: sentItemsToday + amount,
      daily_limit: giftDailyItemCap,
      message: itemSuccessMsg,
    };
  });
}

/**
 * Quét và thu hồi Role thuê hết hạn (dùng cho Cron Job 12 phút trong BotGhost):
 * - Mỗi lượt xử lý trọn bộ role hết hạn của 1 thành viên đầu tiên để BotGhost chạy `role_remove` chính xác trên Discord.
 * - Các thành viên kế tiếp sẽ được thu hồi ở các chu kỳ cron tiếp theo mà không bị sót role trên Discord.
 */
export async function cleanupExpiredRoles(options = {}) {
  if (!supabase) {
    return {
      success: false,
      status: 503,
      has_expired: 'false',
      expired_count: 0,
      target_user_id: '',
      remove_role_csv: '',
      error: 'DB_UNAVAILABLE',
      message: 'Supabase chưa sẵn sàng.',
    };
  }

  const now = options.now instanceof Date ? options.now : new Date();
  const nowIso = now.toISOString();

  const { data: expiredRows, error } = await supabase
    .from('user_roles')
    .select('id, user_id, role_id, role_name, expires_at')
    .eq('is_permanent', false)
    .not('expires_at', 'is', null)
    .lt('expires_at', nowIso)
    .order('expires_at', { ascending: true });

  if (error) throw new Error(`Cleanup expired roles query failed: ${error.message}`);

  if (!expiredRows || expiredRows.length === 0) {
    return {
      success: true,
      has_expired: 'false',
      expired_count: 0,
      remaining_users: 0,
      target_user_id: '',
      remove_role_ids: [],
      remove_role_csv: '',
      message: 'Không có Role hết hạn cần thu hồi.',
    };
  }

  const grouped = new Map();
  for (const row of expiredRows) {
    if (!grouped.has(row.user_id)) grouped.set(row.user_id, []);
    grouped.get(row.user_id).push(row);
  }

  const [targetUserId, targetRows] = grouped.entries().next().value;
  const rowIds = targetRows.map((r) => r.id).filter(Boolean);
  const removeRoleIds = [...new Set(targetRows.map((r) => String(r.role_id || '').trim()).filter(Boolean))];

  if (rowIds.length > 0) {
    const { error: delErr } = await supabase.from('user_roles').delete().in('id', rowIds);
    if (delErr) throw new Error(`Delete expired roles failed: ${delErr.message}`);
  }

  return {
    success: true,
    has_expired: removeRoleIds.length > 0 ? 'true' : 'false',
    expired_count: removeRoleIds.length,
    cleaned_rows: rowIds.length,
    remaining_users: Math.max(0, grouped.size - 1),
    target_user_id: String(targetUserId),
    remove_role_ids: removeRoleIds,
    remove_role_csv: removeRoleIds.join(','),
    message: `Đã thu hồi ${removeRoleIds.length} Role hết hạn của ${targetUserId}.`,
  };
}
