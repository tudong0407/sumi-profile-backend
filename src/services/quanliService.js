/**
 * src/services/quanliService.js
 * Hệ Sinh Thái /quanli — Phố Thương Mại Tiên Giới, Server NPC Spawn, Ví Tiêu Vặt & Độ Khó Chịu (Ver 2.0):
 * - 100% Lazy Catch-Up SHA-256 (vnHourEpoch, zero setInterval) + PostgreSQL FOR UPDATE RPC + Test Store in-memory.
 * - Hybrid Pool: Chi tiêu Pet đốt 100%, khách VIP người chơi thật vào shop_market_hourly_pool (chia >= 10, trần +20%/d/quán, cấm self-visit).
 * - Active-Pet-Only Discontent (0..100%): +34%/d khi 0 LT, phạt 40:-10% / 60:-30% / 80:-60% / 90:-80% / 100:Strike,
 *   Newbie Shield (<Lv.15 hoặc common trần 50%), Emergency Relief (1x min: 100->65%), Vacation freeze, Bench Decay -5%/h.
 * - Ví khóa locked_pet_wallet_lt luôn trừ TRƯỚC wallet_lt & cấm rút mọi hình thức; hoàn wallet_lt khi phân rã / chết / hiến tế.
 * - Đủ 6 tính năng Tier B (Nhân viên quán, Tiếp tế /farm & /luyendan 24h, 5 Quà Mang Về Non-P2W, Sổ Khách Quý + 3 Khung + 4 Danh Hiệu,
 *   Social /marry /giatoc /top /nhiemvu, Đổi Quán giữ 70% + Xu Hướng Tuần).
 * Tuyệt đối KHÔNG dùng emoji Unicode Windows.
 */

import crypto from 'node:crypto';
import { supabase as _supabase } from '../config/supabase.js';
let supabase = _supabase;
let roleBuffLoaderForQuanli = null;
export function __setRoleBuffLoaderForQuanli(loader) {
  roleBuffLoaderForQuanli = typeof loader === 'function' ? loader : null;
}
import { withGlobalUserLock, parsePositiveSafeInt } from '../utils/userMutex.js';
import { adjustUserLinhThachAtomic, adjustUserFarmEssenceAtomic, adjustInventoryQtyAtomic } from '../utils/atomicLedger.js';
import { tryGrantResetCardDrop } from '../data/v23ResetDropCatalog.js';

import {
  PET_CATALOG,
  PET_BY_TYPE,
  RARITY_TIERS,
  AVATAR_FRAME_BY_ID,
  PUBLIC_BASE_URL,
  publicAssetUrl,
  getHonNguyenPortraitUrl,
  ROLE_QUANLI_LT_CAP_PCT,
} from '../data/catalog.js';
import {
  V20_SHOPS,
  V20_SHOP_BY_ID,
  V20_SEASONS,
  V20_SEASON_BY_ID,
  V20_SHOP_RANKS,
  V20_SHOP_RANK_BY_NUM,
  QUANLI_SLOT_UNLOCKS,
  QUANLI_AXIS_META,
  QUANLI_SUPPLY_BY_TIER,
  QUANLI_SOUVENIRS,
  QUANLI_SOUVENIR_BY_ID,
  GUESTBOOK_ENTRIES,
  V20_MERCHANT_TITLES,
  V20_MERCHANT_FRAME_MILESTONES,
  RENOVATION_KEEP_RATIO,
  RENOVATION_COOLDOWN_HOURS,
  getCurrentQuanliSeason,
  getQuanliWeekKey,
  getQuanliVnDateKey,
  getShopRankInfo,
  computeShopDailyDecayPct,
  computeShopCapVipTipBonusPct,
  computeShopCapVipSpawnBonusPct,
  computeShopCapStaffTrainingBonusPct,
  computeShopSwitchCostLt,
  normalizeRankProbs,
  getShopAxisUpgradeCost,
  getShopSlotUnlockCost,
  computeShopEconomyMetrics,
  getActivePetShopIncomeMult,
  computePetDailyBudget,
  resolvePetBudgetTierKey,
  DISCONTENT_PENALTY_THRESHOLDS,
  NEWBIE_SHIELD_MAX_LEVEL,
  NEWBIE_SHIELD_CAP_DISCONTENT,
  getPetShopAffinity,
  PET_TASTE_BY_TYPE,
  PET_SPECIES_BY_TYPE,
  SPECIES_LABELS_VI,
  getWeeklyHotTrend,
  MAINTENANCE_AUTO_TRIGGER_PCT,
  computeShopMaintenanceEffects,
  computeShopMaintenanceCostLt,
} from '../data/v20ShopCatalog.js';
import { em, uiEm, petEmoji, tierEmoji } from '../config/emojiHelper.js';
import {
  sanitizeUserId,
  ensureUserInitialized,
  pickCleanDisplayValue,
  getUserActiveRoleBuffTotals,
} from './profileService.js';
import { getRuntimeConfig } from './runtimeConfigService.js';
import { trackQuestActivity, __getQuestTestState } from './questService.js';
import { recordClanWarScore } from './clanService.js';
import { computeBondTierState } from '../data/v18PetBondCatalog.js';
import { AQUARIUM_MAX_SLOTS, FISH_BY_ID, FISH_RARITY_META, computeAquariumBuffs } from '../data/v22FishingCatalog.js';

const VN_OFFSET_MS = 7 * 3600000;
const HOUR_MS = 3600000;
const DAY_MS = 86400000;
const GRACE_WITHDRAW_MS = 10 * 60 * 1000;
const EMERGENCY_DEPOSIT_DELAY_MS = 24 * 3600000;
const EMERGENCY_WEEKLY_COOLDOWN_MS = 7 * 86400000;
const RENOVATION_COOLDOWN_MS = RENOVATION_COOLDOWN_HOURS * HOUR_MS;
const BENCH_DECAY_PCT_PER_HOUR = 5;
const FUYUMI_USER_ID = '757091869183311872';

export const QUANLI_DAILY_ACTIVE_SHIFTS = 6;
export const QUANLI_SHIFT_COOLDOWN_MS = 30 * 60 * 1000;
export const QUANLI_SHIFT_NONCE_TTL_MS = 10 * 60 * 1000;
export const QUANLI_FESTIVAL_PROMO_ESSENCE_COST = 15;
export const QUANLI_SHIFT_MAX_STACK_MS = 6 * HOUR_MS;
export const QUANLI_SHIFT_BUFF_DURATION_MS = 3 * HOUR_MS;
export const QUANLI_SEA_SUPPLY_DURATION_MS = 24 * HOUR_MS;
export const QUANLI_SEA_SUPPLY_MAX_STACK_MS = 48 * HOUR_MS;

export const FOOD_AND_SEAFOOD_SHOP_IDS = new Set([
  'seafood_sushi',
  'bbq_meat',
  'hotpot_herbal',
  'milk_tea',
  'ice_cream',
  'fruit_market',
  'flower_tea',
  'night_bazaar',
]);

const BUDGET_TIER_RANK = {
  common: 1,
  rare: 2,
  epic: 3,
  mythic: 4,
  unique_supreme: 5,
  evolved_supreme: 6,
  hon_nguyen: 7,
};

let dungeonInvalidateHook = null;
export function registerDungeonCacheInvalidator(fn) {
  dungeonInvalidateHook = typeof fn === 'function' ? fn : null;
}

async function invalidateDungeonCacheSafe(userId) {
  if (dungeonInvalidateHook) {
    try {
      dungeonInvalidateHook(userId);
      return;
    } catch {
      // ignore
    }
  }
  try {
    const mod = await import('./dungeonService.js');
    mod?.invalidateDungeonProfileCache?.(userId);
  } catch {
    // ignore circular load errors during bootstrap
  }
}

async function withQuanliLock(userId, fn) {
  return withGlobalUserLock(String(userId || 'global'), fn);
}

// =========================================================================
// IN-MEMORY TEST STORE (khi supabase === null trong unit test)
// =========================================================================
let nextMemShopId = 1;
let nextMemPetId = 1001;

const memQuanliStore = {
  users: new Map(),
  profiles: new Map(),
  pets: new Map(),
  shops: new Map(),
  staff: new Map(),
  inventory: new Map(),
  frames: new Map(),
  pools: new Map(),
  clans: new Map(),
  fishingProfiles: new Map(),
  questCalls: [],
  manualQuestCalls: [],
  clanWarCalls: [],
};

let questActivityTracker = trackQuestActivity;

export function __setTrackQuestActivityForQuanli(fn) {
  questActivityTracker = typeof fn === 'function' ? fn : trackQuestActivity;
}

async function recordManualQuanliQuestActivity(uid, action, now, options = {}) {
  const dayKey = getQuanliVnDateKey(now);
  if (!supabase) {
    memQuanliStore.manualQuestCalls.push({ userId: uid, action, dayKey, quanliDelta: 1 });
  }
  const tracker = typeof options?.trackQuestActivity === 'function'
    ? options.trackQuestActivity
    : questActivityTracker;
  const shouldInvokeDefault = Boolean(supabase) || __getQuestTestState(uid) !== null;
  if (tracker !== trackQuestActivity || shouldInvokeDefault) {
    try {
      await tracker(uid, { quanliDelta: 1, now });
    } catch {}
  }
}

function makeDefaultProfile(userId) {
  return {
    user_id: String(userId),
    locked_pet_wallet_lt: 0,
    vacation_mode: false,
    vacation_started_at: null,
    peak_active_pet_id: null,
    peak_active_rarity_key: null,
    peak_active_date: null,
    last_quanli_bond_date: null,
    guestbook_json: {},
    unlocked_merchant_titles: [],
    merchant_score: 0,
    free_switch_used: false,
    selected_slot_index: 1,
    auto_maintain: false,
    active_shifts_date: null,
    active_shifts_used: 0,
    free_promo_date: null,
    last_shift_at: null,
    active_shift_nonce_json: null,
    active_boost_until: null,
    active_boost_lt_pct: 0,
    active_boost_rep_pct: 0,
    active_promo_until: null,
    active_boost_visitors_pct: 0,
    active_boost_vip_pct: 0,
    active_guestbook_2x_until: null,
    sea_supply_until: null,
  };
}

export function __resetQuanliTestStore(seedUsers = null) {
  supabase = seedUsers !== null ? null : _supabase;
  memQuanliStore.users.clear();
  memQuanliStore.profiles.clear();
  memQuanliStore.pets.clear();
  memQuanliStore.shops.clear();
  memQuanliStore.staff.clear();
  memQuanliStore.inventory.clear();
  memQuanliStore.frames.clear();
  memQuanliStore.pools.clear();
  memQuanliStore.clans.clear();
  memQuanliStore.fishingProfiles.clear();
  memQuanliStore.questCalls.length = 0;
  memQuanliStore.manualQuestCalls.length = 0;
  memQuanliStore.clanWarCalls.length = 0;
  questActivityTracker = trackQuestActivity;
  nextMemShopId = 1;
  nextMemPetId = 1001;

  if (seedUsers && typeof seedUsers === 'object') {
    for (const [uid, data] of Object.entries(seedUsers)) {
      if (uid === '__clans' && data && typeof data === 'object') {
        for (const [cid, clanObj] of Object.entries(data)) {
          memQuanliStore.clans.set(String(cid), { clan_id: String(cid), clan_treasury: 0, ...clanObj });
        }
        continue;
      }
      if (uid === '__pools' && data && typeof data === 'object') {
        for (const [pk, poolObj] of Object.entries(data)) {
          memQuanliStore.pools.set(String(pk), { ...poolObj });
        }
        continue;
      }
      __seedQuanliTestUser(uid, data);
    }
  }
}

export function __seedQuanliTestUser(userId, data = {}) {
  const uid = String(userId);
  memQuanliStore.users.set(uid, {
    user_id: uid,
    username: data.username || `TuSi_${uid.slice(-4)}`,
    level: Number(data.level ?? 25),
    linh_thach: Number(data.linh_thach ?? data.coins ?? 50000),
    farm_essence: Number(data.farm_essence ?? 500),
    red_gold_crystals: Number(data.red_gold_crystals ?? 0),
    marry_user_id: data.marry_user_id || null,
    clan_id: data.clan_id || null,
    avatar_frame: data.avatar_frame || 'default',
    ...(data.user || {}),
  });

  memQuanliStore.profiles.set(uid, {
    ...makeDefaultProfile(uid),
    ...(data.profile || {}),
  });

  const seededPets = Array.isArray(data.pets)
    ? data.pets.map((p) => {
        const meta = PET_BY_TYPE[p.pet_type] || {};
        return {
          pet_id: Number(p.pet_id || nextMemPetId++),
          user_id: uid,
          pet_type: p.pet_type || 'hoa_linh_tieu_ho',
          pet_name: p.pet_name || meta.pet_name || 'Linh Thú',
          rarity_key: p.rarity_key || meta.rarity_key || 'common',
          element: p.element || meta.element || 'Hỏa',
          is_unique: Boolean(p.is_unique ?? meta.is_unique),
          is_evolved: Boolean(p.is_evolved),
          is_hon_nguyen: Boolean(p.is_hon_nguyen || p.hon_nguyen_at),
          is_kemonomimi: Boolean(p.is_kemonomimi ?? meta.is_kemonomimi),
          is_elf: Boolean(p.is_elf ?? meta.is_elf),
          is_angel: Boolean(p.is_angel ?? meta.is_angel),
          is_vampire: Boolean(p.is_vampire ?? meta.is_vampire),
          hon_nguyen_at: p.hon_nguyen_at || null,
          level: Number(p.level ?? 1),
          star: Number(p.star ?? 1),
          status: p.status || 'ready',
          is_active: Boolean(p.is_active),
          base_power: Number(p.base_power ?? p.power ?? meta.base_power ?? 1000),
          power: Number(p.power ?? p.base_power ?? meta.base_power ?? 1000),
          power_score: Number(p.power_score ?? p.power ?? meta.base_power ?? 1000),
          affection_points: Number(p.affection_points ?? 0),
          affection_tier: Number(p.affection_tier ?? 0),
          discontent: Number(p.discontent ?? 0),
          wallet_lt: Number(p.wallet_lt ?? 0),
          grace_free_lt: Number(p.grace_free_lt ?? 0),
          auto_allowance_mode: p.auto_allowance_mode || 'off',
          auto_allowance_daily: Number(p.auto_allowance_daily ?? 0),
          auto_allowance_last_date: p.auto_allowance_last_date || null,
          last_deposit_at: p.last_deposit_at || null,
          last_withdraw_at: p.last_withdraw_at || null,
          total_spent_lt: Number(p.total_spent_lt ?? 0),
          last_shopping_settled_at: p.last_shopping_settled_at || null,
          last_shop_summary: p.last_shop_summary || {},
          daily_shop_bond_date: p.daily_shop_bond_date || null,
          daily_shop_bond_pts: Number(p.daily_shop_bond_pts ?? 0),
          active_souvenir_buffs: Array.isArray(p.active_souvenir_buffs) ? p.active_souvenir_buffs : [],
          ...p,
        };
      })
    : [];
  memQuanliStore.pets.set(uid, seededPets);

  const seededShops = Array.isArray(data.shops)
    ? data.shops.map((s) => ({
        shop_id: Number(s.shop_id || nextMemShopId++),
        user_id: uid,
        slot_index: Number(s.slot_index || 1),
        shop_type: s.shop_type || 'milk_tea',
        eff_level: Number(s.eff_level ?? 1),
        rep_level: Number(s.rep_level ?? 1),
        cap_level: Number(s.cap_level ?? 1),
        pending_lt: Number(s.pending_lt ?? 0),
        pending_visits_count: Number(s.pending_visits_count ?? 0),
        total_earned_lt: Number(s.total_earned_lt ?? 0),
        total_visits: Number(s.total_visits ?? 0),
        supply_tier: Number(s.supply_tier ?? 0),
        supply_expires_at: s.supply_expires_at || null,
        recent_visits: Array.isArray(s.recent_visits) ? s.recent_visits : [],
        last_switched_at: s.last_switched_at || null,
        last_settled_at: s.last_settled_at || new Date().toISOString(),
        last_claimed_at: s.last_claimed_at || null,
        condition_pct: Number(s.condition_pct ?? 100),
        last_maintained_at: s.last_maintained_at || new Date().toISOString(),
        ...s,
      }))
    : [];
  memQuanliStore.shops.set(uid, seededShops);

  if (Array.isArray(data.staff)) {
    for (const st of data.staff) {
      memQuanliStore.staff.set(`${st.shop_id}:${st.slot_pos}`, { ...st });
    }
  }
  memQuanliStore.inventory.set(uid, { ...(data.inventory || {}) });
  memQuanliStore.frames.set(uid, new Set(Array.isArray(data.frames) ? data.frames : []));
  if (data.fishing_profile || data.fish_bag || data.aquarium_slots) {
    memQuanliStore.fishingProfiles.set(uid, {
      user_id: uid,
      fish_bag_json: { ...(data.fish_bag || data.fishing_profile?.fish_bag_json || {}) },
      aquarium_slots_json: Array.isArray(data.aquarium_slots)
        ? [...data.aquarium_slots]
        : Array.isArray(data.fishing_profile?.aquarium_slots_json)
          ? [...data.fishing_profile.aquarium_slots_json]
          : [],
      ...(data.fishing_profile || {}),
    });
  }
}

export function __getQuanliTestState(userId = null) {
  if (!userId) {
    return {
      users: Object.fromEntries(memQuanliStore.users.entries()),
      profiles: Object.fromEntries(memQuanliStore.profiles.entries()),
      pools: Object.fromEntries(memQuanliStore.pools.entries()),
      questCalls: [...memQuanliStore.questCalls],
      manualQuestCalls: [...memQuanliStore.manualQuestCalls],
      clanWarCalls: [...memQuanliStore.clanWarCalls],
    };
  }
  const uid = String(userId);
  const shops = memQuanliStore.shops.get(uid) || [];
  const shopIds = new Set(shops.map((s) => Number(s.shop_id)));
  const staffList = [];
  for (const st of memQuanliStore.staff.values()) {
    if (shopIds.has(Number(st.shop_id))) staffList.push({ ...st });
  }
  return {
    user: memQuanliStore.users.get(uid) || null,
    profile: memQuanliStore.profiles.get(uid) || null,
    pets: memQuanliStore.pets.get(uid) || [],
    shops,
    staff: staffList,
    inventory: memQuanliStore.inventory.get(uid) || {},
    fishing_profile: memQuanliStore.fishingProfiles.get(uid) || null,
    frames: Array.from(memQuanliStore.frames.get(uid) || []),
    pools: Object.fromEntries(memQuanliStore.pools.entries()),
    questCalls: [...memQuanliStore.questCalls],
    manualQuestCalls: [...memQuanliStore.manualQuestCalls],
    clanWarCalls: [...memQuanliStore.clanWarCalls],
  };
}

export function __setSupabaseMockForQuanli(mockClient) {
  supabase = mockClient;
}

export function __isQuanliTestMode() {
  return !supabase;
}

// =========================================================================
// DETERMINISTIC SHA-256 PRNG & EPOCH HELPERS
// =========================================================================
export function getVnHourEpoch(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now);
  return Math.floor((d.getTime() + VN_OFFSET_MS) / HOUR_MS);
}

export function deterministicFloat(seed) {
  const buf = crypto.createHash('sha256').update(String(seed)).digest();
  const hi = buf.readUInt32BE(0);
  const lo = buf.readUInt16BE(4);
  const combined = hi * 65536 + lo;
  return combined / 281474976710656; // 2^48
}

export function deterministicInt(seed, min, max) {
  const lo = Math.floor(min);
  const hi = Math.floor(max);
  if (hi <= lo) return lo;
  return lo + Math.floor(deterministicFloat(seed) * (hi - lo + 1));
}

function getShopCfgSafe() {
  try {
    return getRuntimeConfig('shop_street');
  } catch {
    return {
      seasonOverride: 'auto',
      slotUnlockCosts: [1000, 2500, 5000, 8000],
      upgradeCostMult: 1.0,
      totalLevelBonusMax: 0.25,
      totalLevelBonusExponent: 1.0,
      rankSpawnWeights: { rank_1: 1, rank_2: 1, rank_3: 1, rank_4: 1, rank_5: 1 },
      discontentDailyGain: 34,
      kemoBudgetMult: 1.25,
      kemoShopTipMult: 1.35,
      vipDailyCapPct: 0.2,
    };
  }
}

// =========================================================================
// DISCONTENT & POWER PENALTY PURE HELPERS
// =========================================================================
export function computeDiscontentPenaltyPct(rawDiscontent, pet = null, userLevel = 100, isFrozen = false) {
  if (isFrozen) return 0;
  let d = Math.min(100, Math.max(0, Number(rawDiscontent) || 0));
  if ((Number(userLevel) || 1) < NEWBIE_SHIELD_MAX_LEVEL) {
    d = Math.min(NEWBIE_SHIELD_CAP_DISCONTENT, d);
  }
  for (const tier of DISCONTENT_PENALTY_THRESHOLDS) {
    if (d >= tier.minDiscontent) return tier.penaltyPct;
  }
  return 0;
}

export function resolveEffectiveDiscontent(rawDiscontent, pet = null, userLevel = 100) {
  const d = Math.min(100, Math.max(0, Math.round(Number(rawDiscontent) || 0)));
  const isNewbieShielded = (Number(userLevel) || 1) < NEWBIE_SHIELD_MAX_LEVEL;
  return {
    effectiveDiscontent: isNewbieShielded ? Math.min(NEWBIE_SHIELD_CAP_DISCONTENT, d) : d,
    rawDiscontent: d,
    isNewbieShielded,
  };
}

export function isActivePetFrozenFromDiscontent(pet, profile = null) {
  const status = String(pet?.status || 'ready').toLowerCase();
  if (status === 'exploring' || status === 'injured') return true;
  if (profile?.vacation_mode) return true;
  return false;
}

// =========================================================================
// LOW-LEVEL DB / MEM STORE ACCESSORS
// =========================================================================
async function loadUserRow(userId) {
  const uid = String(userId);
  if (!supabase) return memQuanliStore.users.get(uid) || null;
  const { data } = await supabase
    .from('users')
    .select('user_id, username, level, linh_thach, farm_essence, red_gold_crystals, marry_user_id, clan_id, avatar_frame')
    .eq('user_id', uid)
    .maybeSingle();
  return data || null;
}

async function ensureAndLoadProfile(userId) {
  const uid = String(userId);
  if (!supabase) {
    let p = memQuanliStore.profiles.get(uid);
    if (!p) {
      p = makeDefaultProfile(uid);
      memQuanliStore.profiles.set(uid, p);
    }
    return p;
  }
  const { data: existing } = await supabase.from('user_quanli_profiles').select('*').eq('user_id', uid).maybeSingle();
  if (existing) return existing;
  await supabase.from('user_quanli_profiles').upsert({ user_id: uid }, { onConflict: 'user_id', ignoreDuplicates: true });
  const { data } = await supabase.from('user_quanli_profiles').select('*').eq('user_id', uid).maybeSingle();
  return data || makeDefaultProfile(uid);
}

async function updateProfileFields(userId, patch) {
  const uid = String(userId);
  if (!supabase) {
    const p = await ensureAndLoadProfile(uid);
    Object.assign(p, patch);
    return p;
  }
  const { error } = await supabase.from('user_quanli_profiles').update({ ...patch, updated_at: new Date().toISOString() }).eq('user_id', uid);
  return error ? { error } : patch;
}

async function loadUserPets(userId) {
  const uid = String(userId);
  if (!supabase) return [...(memQuanliStore.pets.get(uid) || [])];
  const { data } = await supabase
    .from('user_pets')
    .select('*')
    .eq('user_id', uid)
    .order('is_active', { ascending: false })
    .order('pet_id', { ascending: true });
  return data || [];
}

async function loadUserShops(userId) {
  const uid = String(userId);
  if (!supabase) {
    return [...(memQuanliStore.shops.get(uid) || [])].sort((a, b) => Number(a.slot_index) - Number(b.slot_index));
  }
  const { data } = await supabase
    .from('user_shops')
    .select('*')
    .eq('user_id', uid)
    .order('slot_index', { ascending: true });
  return data || [];
}

async function loadShopStaffMap(shops = [], pets = []) {
  const petById = new Map(pets.map((p) => [Number(p.pet_id), p]));
  const shopIds = shops.map((s) => Number(s.shop_id)).filter((id) => id > 0);
  const byShopId = new Map();
  for (const id of shopIds) byShopId.set(id, []);

  if (shopIds.length === 0) return byShopId;

  let rows = [];
  if (!supabase) {
    for (const st of memQuanliStore.staff.values()) {
      if (byShopId.has(Number(st.shop_id))) rows.push({ ...st });
    }
  } else {
    const { data } = await supabase
      .from('user_shop_staff')
      .select('shop_id, slot_pos, pet_id, assigned_at')
      .in('shop_id', shopIds)
      .order('slot_pos', { ascending: true });
    rows = data || [];
  }

  for (const r of rows) {
    const sid = Number(r.shop_id);
    if (!byShopId.has(sid)) byShopId.set(sid, []);
    byShopId.get(sid).push({
      ...r,
      pet: petById.get(Number(r.pet_id)) || null,
    });
  }
  for (const list of byShopId.values()) {
    list.sort((a, b) => Number(a.slot_pos) - Number(b.slot_pos));
  }
  return byShopId;
}

// =========================================================================
// GUESTBOOK & TITLE / AVATAR FRAME PROGRESSION
// =========================================================================
export function summarizeGuestbookProgress(guestbookJson = {}) {
  const gb = guestbookJson && typeof guestbookJson === 'object' ? guestbookJson : {};
  let uniqueKemoCount = 0;
  let totalVipVisits = 0;
  let totalVipTips = 0;
  let fuyumiVisits = 0;
  let honNguyenSeenCount = 0;

  for (const entry of GUESTBOOK_ENTRIES) {
    const rec = gb[entry.pet_type];
    const visits = typeof rec === 'number' ? rec : Number(rec?.visits || 0);
    const tips = typeof rec === 'object' && rec ? Number(rec.tip_lt || rec.tips || 0) : 0;
    if (visits > 0) {
      uniqueKemoCount += 1;
      totalVipVisits += visits;
      totalVipTips += tips;
      if (entry.is_fuyumi) fuyumiVisits += visits;
      if (rec?.seen_hon_nguyen) honNguyenSeenCount += 1;
    }
  }

  const fuyumiVisited = fuyumiVisits > 0;
  let permanentRepBonusPct = 0;
  for (const t of V20_MERCHANT_TITLES) {
    if (uniqueKemoCount >= t.milestone_unique || (t.id === 'hoang_gia_ngu_quan_chu' && fuyumiVisited)) {
      permanentRepBonusPct = Math.max(permanentRepBonusPct, t.dt_bonus_pct);
    }
  }

  return {
    unique_count: uniqueKemoCount,
    total_guestbook_slots: GUESTBOOK_ENTRIES.length,
    hon_nguyen_seen_count: honNguyenSeenCount,
    total_vip_visits: totalVipVisits,
    total_vip_tips: totalVipTips,
    fuyumi_visited: fuyumiVisited,
    fuyumi_visits: fuyumiVisits,
    permanent_rep_bonus_pct: permanentRepBonusPct,
  };
}

async function syncGuestbookRewards(userId, guestbookJson, currentTitles = []) {
  const uid = String(userId);
  const summary = summarizeGuestbookProgress(guestbookJson);
  const titleSet = new Set(Array.isArray(currentTitles) ? currentTitles : []);
  const newlyUnlockedTitles = [];
  const newlyUnlockedFrames = [];

  for (const t of V20_MERCHANT_TITLES) {
    const unlocked = summary.unique_count >= t.milestone_unique
      || (t.id === 'hoang_gia_ngu_quan_chu' && summary.fuyumi_visited);
    if (unlocked && !titleSet.has(t.id)) {
      titleSet.add(t.id);
      newlyUnlockedTitles.push(t);
    }
  }

  const nextTitles = Array.from(titleSet);
  if (newlyUnlockedTitles.length > 0) {
    await updateProfileFields(uid, { unlocked_merchant_titles: nextTitles });
  }

  for (const mf of V20_MERCHANT_FRAME_MILESTONES) {
    const unlocked = summary.unique_count >= mf.milestone_unique
      || (mf.allow_fuyumi_cameo && summary.fuyumi_visited);
    if (!unlocked) continue;
    if (!supabase) {
      const fSet = memQuanliStore.frames.get(uid) || new Set();
      if (!fSet.has(mf.frame_id)) {
        fSet.add(mf.frame_id);
        memQuanliStore.frames.set(uid, fSet);
        newlyUnlockedFrames.push(mf);
      }
    } else {
      const { data: existing } = await supabase
        .from('user_frames')
        .select('frame_id')
        .eq('user_id', uid)
        .eq('frame_id', mf.frame_id)
        .maybeSingle();
      if (!existing) {
        await supabase.from('user_frames').upsert({
          user_id: uid,
          frame_id: mf.frame_id,
          purchased_at: new Date().toISOString(),
        }, { onConflict: 'user_id,frame_id' });
        newlyUnlockedFrames.push(mf);
      }
    }
  }

  return {
    summary,
    unlocked_merchant_titles: nextTitles,
    newly_unlocked_titles: newlyUnlockedTitles,
    newly_unlocked_frames: newlyUnlockedFrames,
  };
}

// =========================================================================
// STAFF BUFF CALCULATION & AUTO-UNASSIGN
// =========================================================================
export function computeShopStaffBuffs(shopMeta, staffEntries = []) {
  if (!shopMeta || !Array.isArray(staffEntries) || staffEntries.length === 0) {
    return { effBonusPct: 0, repBonusPct: 0, vipChanceAddPct: 0, slots: [] };
  }
  let effBonusPct = 0;
  let repBonusPct = 0;
  let vipChanceAddPct = 0;
  const slots = [];

  for (const st of staffEntries.slice(0, 2)) {
    const pet = st?.pet;
    if (!pet) continue;
    const catMeta = PET_BY_TYPE[pet.pet_type] || {};
    const species = PET_SPECIES_BY_TYPE[pet.pet_type] || 'fox';
    const element = String(pet.element || catMeta.element || '');
    const isKemo = Boolean(
      pet.is_kemonomimi || catMeta.is_kemonomimi
      || pet.is_elf || catMeta.is_elf
      || pet.is_angel || catMeta.is_angel
      || pet.is_vampire || catMeta.is_vampire
      || pet.rarity_key === 'supreme' || catMeta.rarity_key === 'supreme',
    );
    const tierKey = resolvePetBudgetTierKey(pet);

    const elemMatch = Array.isArray(shopMeta.strong_elements) && shopMeta.strong_elements.includes(element);
    const speciesMatch = (
      (shopMeta.strong_all_kemo && isKemo)
      || (Array.isArray(shopMeta.strong_species) && shopMeta.strong_species.includes(species))
    );
    const rarityPct = (tierKey === 'unique_supreme' || tierKey === 'evolved_supreme' || tierKey === 'hon_nguyen')
      ? 5
      : tierKey === 'mythic'
        ? 3
        : tierKey === 'epic'
          ? 2
          : 0;
    const slotPct = Math.min(25, (elemMatch ? 10 : 0) + (speciesMatch ? 10 : 0) + rarityPct);
    const vipAdd = isKemo ? 5 : 0;

    effBonusPct += slotPct;
    repBonusPct += slotPct;
    vipChanceAddPct += vipAdd;
    slots.push({
      slot_pos: Number(st.slot_pos),
      pet_id: Number(pet.pet_id),
      pet_name: pet.pet_name,
      pet_type: pet.pet_type,
      bonus_pct: slotPct,
      vip_add_pct: vipAdd,
    });
  }

  return { effBonusPct, repBonusPct, vipChanceAddPct, slots };
}

export async function unassignPetFromStaffIfNeeded(userId, petId) {
  const cleanPetId = Number(petId || 0);
  if (!cleanPetId) return false;

  if (!supabase) {
    let removed = false;
    for (const [k, v] of memQuanliStore.staff.entries()) {
      if (Number(v.pet_id) === cleanPetId) {
        memQuanliStore.staff.delete(k);
        removed = true;
      }
    }
    return removed;
  }

  const { data } = await supabase
    .from('user_shop_staff')
    .select('shop_id, slot_pos')
    .eq('pet_id', cleanPetId)
    .maybeSingle();
  if (!data) return false;
  await supabase.from('user_shop_staff').delete().eq('pet_id', cleanPetId);
  return true;
}

export async function assertPetNotStaffBeforeDismantle(userId, petId) {
  const cleanPetId = Number(petId || 0);
  if (!cleanPetId) return { blocked: false };

  if (!supabase) {
    for (const st of memQuanliStore.staff.values()) {
      if (Number(st.pet_id) === cleanPetId) {
        return {
          blocked: true,
          shop_id: Number(st.shop_id),
          slot_pos: Number(st.slot_pos),
          message: `Linh Thú \`#${cleanPetId}\` đang làm Nhân Viên trong quán \`/quanli\`! Hãy tháo khỏi quầy (\`/quanli\`) trước khi phân rã hoặc hiến tế.`,
        };
      }
    }
    return { blocked: false };
  }

  const { data } = await supabase
    .from('user_shop_staff')
    .select('shop_id, slot_pos')
    .eq('pet_id', cleanPetId)
    .maybeSingle();
  if (data) {
    return {
      blocked: true,
      shop_id: Number(data.shop_id),
      slot_pos: Number(data.slot_pos),
      message: `Linh Thú \`#${cleanPetId}\` đang làm Nhân Viên trong quán \`/quanli\`! Hãy tháo khỏi quầy (\`/quanli\`) trước khi phân rã hoặc hiến tế.`,
    };
  }
  return { blocked: false };
}

// =========================================================================
// DETERMINISTIC SERVER NPC SPAWN + HYBRID POOL LAZY CATCH-UP
// =========================================================================
const NON_FUYUMI_KEMO_PETS = PET_CATALOG.filter(
  (p) => Boolean(p.is_kemonomimi || p.is_elf || p.is_angel || p.is_vampire) && p.pet_type !== 'cuu_vi_hong_ho',
);
const FUYUMI_PET_META = PET_BY_TYPE.cuu_vi_hong_ho;

const PETS_BY_SPAWN_BUCKET = {
  common: PET_CATALOG.filter((p) => p.rarity_key === 'common'),
  rare: PET_CATALOG.filter((p) => p.rarity_key === 'rare'),
  epic: PET_CATALOG.filter((p) => p.rarity_key === 'epic'),
  mythic: PET_CATALOG.filter((p) => p.rarity_key === 'mythic' && !p.is_unique && !p.is_kemonomimi && !p.is_elf && !p.is_angel && !p.is_vampire),
  unique_supreme: PET_CATALOG.filter((p) => Boolean(p.is_unique) && !p.is_kemonomimi && !p.is_elf && !p.is_angel && !p.is_vampire),
  kemo_vip: NON_FUYUMI_KEMO_PETS,
  hon_nguyen_vip: NON_FUYUMI_KEMO_PETS,
};

function pickWeightedPet(pool, shopMeta, seasonId, seedStr, guestbookJson = null, unseenBoostMult = 1) {
  if (!Array.isArray(pool) || pool.length === 0) return PET_CATALOG[0];
  let totalW = 0;
  const weights = pool.map((p) => {
    let w = getPetShopAffinity(p, shopMeta, seasonId).spawn_weight;
    if (unseenBoostMult > 1 && guestbookJson && typeof guestbookJson === 'object') {
      const rec = guestbookJson[p.pet_type];
      const visits = typeof rec === 'number' ? rec : Number(rec?.visits || 0);
      if (visits <= 0) {
        w *= unseenBoostMult;
      }
    }
    totalW += w;
    return w;
  });
  let cursor = deterministicFloat(seedStr) * (totalW || 1);
  for (let i = 0; i < pool.length; i += 1) {
    cursor -= weights[i];
    if (cursor <= 0) return pool[i];
  }
  return pool[pool.length - 1];
}

function rollVisitorBucket(probs, rankInfo, extraVipPct, seedStr, guestbook2x = false) {
  const fuyumiThreshold = (rankInfo.fuyumi_cameo_pct || 0) * (guestbook2x ? 2 : 1);
  const r100 = deterministicFloat(`${seedStr}:bucket`) * 100;
  if (fuyumiThreshold > 0 && r100 < fuyumiThreshold) {
    return 'fuyumi_cameo';
  }
  // Extra VIP chance converts part of common/rare tail into kemo_vip cleanly
  const adj = { ...probs };
  const gbBoostShift = guestbook2x ? (Number(adj.kemo_vip || 0) + Number(adj.hon_nguyen_vip || 0)) : 0;
  const totalShiftReq = Math.max(0, Number(extraVipPct || 0)) + gbBoostShift;
  if (totalShiftReq > 0) {
    const shift = Math.min(adj.common + adj.rare, totalShiftReq);
    const takeCommon = Math.min(adj.common, shift);
    adj.common -= takeCommon;
    const takeRare = Math.min(adj.rare, shift - takeCommon);
    adj.rare -= takeRare;
    adj.kemo_vip += takeCommon + takeRare;
  }
  let acc = 0;
  for (const key of ['hon_nguyen_vip', 'kemo_vip', 'unique_supreme', 'mythic', 'epic', 'rare', 'common']) {
    acc += Number(adj[key] || 0);
    if (r100 < acc) return key;
  }
  return 'common';
}

async function fetchHourlyPoolMap(hourEpochs, shopTypes) {
  const map = new Map();
  if (!hourEpochs.length || !shopTypes.length) return map;
  if (!supabase) {
    for (const h of hourEpochs) {
      for (const st of shopTypes) {
        const k = `${h}:${st}`;
        if (memQuanliStore.pools.has(k)) map.set(k, memQuanliStore.pools.get(k));
      }
    }
    return map;
  }
  const minH = Math.min(...hourEpochs);
  const maxH = Math.max(...hourEpochs);
  const { data } = await supabase
    .from('shop_market_hourly_pool')
    .select('*')
    .in('shop_type', shopTypes)
    .gte('hour_epoch', minH)
    .lte('hour_epoch', maxH);
  for (const row of data || []) {
    map.set(`${row.hour_epoch}:${row.shop_type}`, row);
  }
  return map;
}

async function loadUserFishingProfileSafe(userId) {
  const uid = String(userId || '');
  if (!uid) return null;
  if (!supabase) {
    return memQuanliStore.fishingProfiles.get(uid) || null;
  }
  try {
    const { data } = await supabase
      .from('user_fishing_profiles')
      .select('user_id, fish_bag_json, aquarium_slots_json')
      .eq('user_id', uid)
      .maybeSingle();
    return data || null;
  } catch {
    return null;
  }
}

async function loadUserAquariumBuffsSafe(userId) {
  const fp = await loadUserFishingProfileSafe(userId);
  return computeAquariumBuffs(fp?.aquarium_slots_json || []);
}

async function loadUserQuanliRoleLtPctSafe(userId, { userLevel = null, now = new Date() } = {}) {
  if (roleBuffLoaderForQuanli) {
    try {
      const custom = await roleBuffLoaderForQuanli(userId, { userLevel, now });
      return Math.min(ROLE_QUANLI_LT_CAP_PCT, Math.max(0, Number(custom?.quanliLtBonusPct ?? custom ?? 0)));
    } catch {
      return 0;
    }
  }
  if (!supabase) return 0;
  try {
    const buffs = await getUserActiveRoleBuffTotals(userId, { db: supabase, now, userLevel });
    return Math.min(ROLE_QUANLI_LT_CAP_PCT, Math.max(0, Number(buffs?.quanliLtBonusPct || 0)));
  } catch {
    return 0;
  }
}

export function simulateShopWindowDeterministic(shop, context = {}) {
  const {
    userId,
    now,
    activePet,
    staffEntries = [],
    guestbookSummary,
    shopCfg: rawShopCfg,
    poolMap = new Map(),
    profile = null,
    aquariumBuffs = null,
  } = context;
  const shopCfg = rawShopCfg || getShopCfgSafe();
  const shopMeta = V20_SHOP_BY_ID[shop.shop_type] || V20_SHOPS[0];
  const isHnActive = resolvePetBudgetTierKey(activePet || {}) === 'hon_nguyen';
  const metrics = computeShopEconomyMetrics(shop, { cfg: shopCfg, isHonNguyenActive: isHnActive });
  const activePetMult = getActivePetShopIncomeMult(activePet);
  const staffBuff = computeShopStaffBuffs(shopMeta, staffEntries);

  const lastSettledMs = shop.last_settled_at ? new Date(shop.last_settled_at).getTime() : now.getTime();
  const capMs = metrics.capHours * HOUR_MS;
  const effectiveElapsedMs = Math.min(capMs, Math.max(0, now.getTime() - lastSettledMs));
  if (effectiveElapsedMs <= 1000) {
    return {
      delta_lt: 0,
      delta_visits: 0,
      recent_visits: Array.isArray(shop.recent_visits) ? shop.recent_visits : [],
      guestbook_patch: {},
      merchant_delta: 0,
      hours_settled: 0,
      metrics,
      staffBuff,
    };
  }

  const startMs = Math.max(lastSettledMs, now.getTime() - capMs);
  const startEpoch = getVnHourEpoch(new Date(startMs));
  const endEpoch = getVnHourEpoch(now);

  const supplyActive = Number(shop.supply_tier || 0) > 0
    && shop.supply_expires_at
    && new Date(shop.supply_expires_at).getTime() > now.getTime();
  const supplyMeta = supplyActive ? QUANLI_SUPPLY_BY_TIER[Number(shop.supply_tier)] : null;
  const weeklyTrend = getWeeklyHotTrend(now);
  const isTrendShop = weeklyTrend.boosted_shops.includes(shop.shop_type);

  const maintEff = computeShopMaintenanceEffects(shop.condition_pct ?? 100);

  // Wave 4 Active Shifts, Sea Supply 24h & Aquarium Seafood Shop Synergy
  const boostUntilMs = profile?.active_boost_until ? new Date(profile.active_boost_until).getTime() : 0;
  const boostLtPctCfg = Math.max(0, Number(profile?.active_boost_lt_pct || 30));
  const boostRepPctCfg = Math.max(0, Number(profile?.active_boost_rep_pct || 0));
  const promoUntilMs = profile?.active_promo_until ? new Date(profile.active_promo_until).getTime() : 0;
  const promoVisitorsPctCfg = Math.max(0, Number(profile?.active_boost_visitors_pct || 35));
  const promoVipPctCfg = Math.max(0, Number(profile?.active_boost_vip_pct || 10));
  const guestbook2xUntilMs = profile?.active_guestbook_2x_until ? new Date(profile.active_guestbook_2x_until).getTime() : 0;
  const seaSupplyUntilMs = profile?.sea_supply_until ? new Date(profile.sea_supply_until).getTime() : 0;
  const isFoodOrSeafoodShop = FOOD_AND_SEAFOOD_SHOP_IDS.has(shop.shop_type);
  const seaSupplyLtPctCfg = 25 + (isFoodOrSeafoodShop ? 8 : 0);
  const aqSeafoodPct = shop.shop_type === 'seafood_sushi'
    ? Math.min(6, Math.max(0, Number(aquariumBuffs?.seafoodShopPct || 0)))
    : 0;

  const effMult = 1 + (staffBuff.effBonusPct || 0) / 100 + (isTrendShop ? 0.1 : 0);
  const repMult = (
    1
    + (staffBuff.repBonusPct || 0) / 100
    + (Number(supplyMeta?.dt_bonus_pct || 0) / 100)
    + (Number(guestbookSummary?.permanent_rep_bonus_pct || 0) / 100)
  ) * Math.max(0.1, 1 - Number(maintEff.repPenaltyPct || 0) / 100);
  const roleQuanliLtPct = Math.min(ROLE_QUANLI_LT_CAP_PCT, Math.max(0, Number(context.roleQuanliLtPct || 0)));
  const ltMult = (
    1
    + (Number(supplyMeta?.lt_bonus_pct || 0) / 100)
    + (isTrendShop ? (weeklyTrend.bonus_pct / 100) : 0)
    + (roleQuanliLtPct / 100)
  ) * (1 + Number(maintEff.ltBonusPct || 0) / 100) * (1 + aqSeafoodPct / 100);
  const extraVipPct = (staffBuff.vipChanceAddPct || 0)
    + (Number(supplyMeta?.vip_bonus_pct || 0) * 0.25)
    + (isTrendShop ? 3 : 0)
    + Number(maintEff.vipBonusPct || 0)
    + computeShopCapVipSpawnBonusPct(metrics.cap);

  const normProbs = normalizeRankProbs(metrics.rankInfo.probs, metrics.rankInfo.rank, shopCfg);
  const baseHourlyLt = (metrics.baseDailyLt / 24) * activePetMult * repMult * ltMult;
  const vipHourlyCapLt = (metrics.baseDailyLt / 24) * activePetMult * Math.max(0, Number(shopCfg.vipDailyCapPct ?? 0.2));
  const kemoTipMult = Math.max(1.0, Number(shopCfg.kemoShopTipMult ?? 1.35));
  const existingGuestbook = profile?.guestbook_json || null;

  let totalDeltaLt = 0;
  let totalDeltaVisits = 0;
  const newVipVisits = [];
  const guestbookPatch = {};

  for (let h = startEpoch; h <= endEpoch; h += 1) {
    const hStartMs = h * HOUR_MS - VN_OFFSET_MS;
    const hEndMs = hStartMs + HOUR_MS;
    const segStartMs = Math.max(startMs, hStartMs);
    const segEndMs = Math.min(now.getTime(), hEndMs);
    const overlapMs = Math.max(0, segEndMs - segStartMs);
    const hourFrac = overlapMs / HOUR_MS;
    if (hourFrac <= 0) continue;

    const boostFrac = boostUntilMs > segStartMs
      ? Math.min(1, Math.max(0, (Math.min(segEndMs, boostUntilMs) - segStartMs) / overlapMs))
      : 0;
    const promoFrac = promoUntilMs > segStartMs
      ? Math.min(1, Math.max(0, (Math.min(segEndMs, promoUntilMs) - segStartMs) / overlapMs))
      : 0;
    const seaSupplyFrac = seaSupplyUntilMs > segStartMs
      ? Math.min(1, Math.max(0, (Math.min(segEndMs, seaSupplyUntilMs) - segStartMs) / overlapMs))
      : 0;
    const gb2xActive = guestbook2xUntilMs > segStartMs;

    const effMultHour = effMult * (1 + (promoVisitorsPctCfg / 100) * promoFrac);
    const wave4LtMultHour = (1 + (boostLtPctCfg / 100) * boostFrac)
      * (1 + (boostRepPctCfg / 100) * boostFrac)
      * (1 + (seaSupplyLtPctCfg / 100) * seaSupplyFrac);
    const extraVipPctHour = extraVipPct
      + promoVipPctCfg * promoFrac
      + (25 * 0.25) * seaSupplyFrac;

    const hourDate = new Date(hStartMs + 1800000);
    const season = getCurrentQuanliSeason(hourDate, shopCfg?.seasonOverride);
    const seasonMult = Number(shopMeta.seasons?.[season.season_id] || 1.0);
    const seedPrefix = `quanli:${userId}:${shop.shop_id}:${shop.shop_type}:${h}`;

    // Fractional accumulator for deterministic visitor count
    const canGuaranteeVip = Boolean(supplyMeta?.guarantee_vip && effectiveElapsedMs >= HOUR_MS);
    const expectedVisitors = (metrics.visitorsPerDay / 24) * effMultHour * hourFrac;
    const wholeVisits = Math.floor(expectedVisitors);
    const remChance = expectedVisitors - wholeVisits;
    const rawVisitsThisHour = wholeVisits + (deterministicFloat(`${seedPrefix}:vfrac`) < remChance ? 1 : 0);
    const visitsThisHour = (canGuaranteeVip && h === endEpoch && newVipVisits.length === 0)
      ? Math.max(1, rawVisitsThisHour)
      : rawVisitsThisHour;

    // Core NPC baseline income proportional to hour fraction & seasonal taste
    let hourLt = baseHourlyLt * wave4LtMultHour * seasonMult * hourFrac;

    // Roll individual visitor events for VIP guestbook & recent ring-buffer
    let vipCount = 0;
    for (let v = 0; v < visitsThisHour; v += 1) {
      totalDeltaVisits += 1;
      const vSeed = `${seedPrefix}:v${v}`;
      let bucket = rollVisitorBucket(normProbs, metrics.rankInfo, extraVipPctHour, vSeed, gb2xActive);
      if (canGuaranteeVip && v === 0 && h === endEpoch && vipCount === 0 && bucket !== 'fuyumi_cameo') {
        bucket = 'kemo_vip';
      }
      const isFuyumi = bucket === 'fuyumi_cameo';
      const isVip = isFuyumi || bucket === 'kemo_vip' || bucket === 'hon_nguyen_vip';
      if (isVip && vipCount < metrics.maxVipSlots) {
        vipCount += 1;
        const petMeta = isFuyumi
          ? FUYUMI_PET_META
          : pickWeightedPet(
              PETS_BY_SPAWN_BUCKET[bucket] || NON_FUYUMI_KEMO_PETS,
              shopMeta,
              season.season_id,
              vSeed,
              existingGuestbook,
              gb2xActive ? 2.0 : 1.0,
            );
        const isHnVisit = bucket === 'hon_nguyen_vip' || isFuyumi;
        const tipMult = isFuyumi ? 2.5 : isHnVisit ? 1.75 : kemoTipMult;
        const capVipTipMult = 1 + computeShopCapVipTipBonusPct(metrics.cap) / 100;
        const tipLt = Math.round(metrics.avgTicket * 0.35 * activePetMult * tipMult * capVipTipMult * wave4LtMultHour);
        hourLt += Math.round(tipLt * 0.25);

        newVipVisits.push({
          pet_type: petMeta.pet_type,
          pet_name: petMeta.pet_name,
          is_vip: true,
          is_hon_nguyen: isHnVisit,
          is_fuyumi: isFuyumi,
          tip_lt: tipLt,
          shop_type: shop.shop_type,
          season: season.season_id,
          hour_epoch: h,
          visited_at: hourDate.toISOString(),
        });

        const curGb = guestbookPatch[petMeta.pet_type] || {
          visits_delta: 0,
          tip_delta: 0,
          is_fuyumi: isFuyumi,
          seen_hon_nguyen: isHnVisit,
          last_visit_at: hourDate.toISOString(),
        };
        curGb.visits_delta += 1;
        curGb.tip_delta += tipLt;
        curGb.seen_hon_nguyen = Boolean(curGb.seen_hon_nguyen || isHnVisit);
        curGb.last_visit_at = hourDate.toISOString();
        guestbookPatch[petMeta.pet_type] = curGb;
      }
    }

    // Hybrid Pool VIP share: Math.max(10, active_shop_count) divisor & strict +20%/day/shop cap
    const pool = poolMap.get(`${h}:${shop.shop_type}`);
    if (pool && Number(pool.real_pet_spend_lt || 0) > 0) {
      const divisor = Math.max(10, Number(pool.active_shop_count || 1));
      const poolShareLt = Math.floor(Number(pool.real_pet_spend_lt) / divisor);
      const boundedVipLt = Math.min(Math.round(vipHourlyCapLt * hourFrac), poolShareLt);
      hourLt += boundedVipLt;
      if (Array.isArray(pool.top_vip_visitors) && pool.top_vip_visitors.length > 0) {
        const realVisitor = pool.top_vip_visitors.find((rv) => String(rv.visitor_user_id || '') !== String(userId));
        if (realVisitor && newVipVisits.length < metrics.maxVipSlots) {
          newVipVisits.push({
            ...realVisitor,
            is_real_player_vip: true,
            hour_epoch: h,
          });
        }
      }
    }

    totalDeltaLt += Math.round(hourLt);
  }

  const prevRecent = Array.isArray(shop.recent_visits) ? shop.recent_visits : [];
  const mergedRecent = [...newVipVisits.reverse(), ...prevRecent].slice(0, 20);
  const merchantDelta = Math.max(0, Math.floor(totalDeltaLt / 50) + totalDeltaVisits);

  return {
    delta_lt: Math.max(0, totalDeltaLt),
    delta_visits: Math.max(0, totalDeltaVisits),
    recent_visits: mergedRecent,
    guestbook_patch: guestbookPatch,
    merchant_delta: merchantDelta,
    hours_settled: Number((effectiveElapsedMs / HOUR_MS).toFixed(2)),
    metrics,
    staffBuff,
  };
}

/**
 * Settle tất cả quán đang mở của user trước khi upgrade / switch / assignStaff (Anti-Retroactive Upgrade #12)
 * hoặc trước khi hiển thị / thu hoạch.
 */
export async function settleUserShopsLazy(userId, now = new Date(), opts = {}) {
  const uid = String(userId);
  const profile = opts.profile || await ensureAndLoadProfile(uid);
  const pets = opts.pets || await loadUserPets(uid);
  const shops = opts.shops || await loadUserShops(uid);
  if (!shops.length) {
    return { shops: [], totalDeltaLt: 0, settledShops: [] };
  }

  const targetShopIds = opts.shopId ? new Set([Number(opts.shopId)]) : null;
  const activePet = pets.find((p) => p.is_active) || pets[0] || null;
  const [staffByShop, aquariumBuffs, roleQuanliLtPct] = await Promise.all([
    loadShopStaffMap(shops, pets),
    opts.aquariumBuffs ? Promise.resolve(opts.aquariumBuffs) : loadUserAquariumBuffsSafe(uid),
    opts.roleQuanliLtPct !== undefined
      ? Promise.resolve(Math.min(ROLE_QUANLI_LT_CAP_PCT, Math.max(0, Number(opts.roleQuanliLtPct || 0))))
      : loadUserQuanliRoleLtPctSafe(uid, { userLevel: opts.userLevel ?? null, now }),
  ]);
  const shopCfg = getShopCfgSafe();
  const guestbookSummary = summarizeGuestbookProgress(profile.guestbook_json);

  // Vacation mode freezes shop generation cleanly and advances last_settled_at in parallel
  const nowIso = now.toISOString();
  if (profile.vacation_mode) {
    const vacUpdates = [];
    const vacTargets = [];
    for (const s of shops) {
      if (targetShopIds && !targetShopIds.has(Number(s.shop_id))) continue;
      vacTargets.push(s);
      if (supabase && opts.persist !== false) {
        vacUpdates.push(
          supabase.from('user_shops').update({ last_settled_at: nowIso }).eq('shop_id', s.shop_id),
        );
      }
    }
    if (vacUpdates.length > 0) {
      const vacResults = await Promise.all(vacUpdates);
      const vacErr = vacResults.find((r) => r?.error)?.error;
      if (vacErr) throw vacErr;
    }
    for (const s of vacTargets) s.last_settled_at = nowIso;
    return { shops, totalDeltaLt: 0, settledShops: [], staffByShop, frozenByVacation: true };
  }

  // Fetch hourly pools across window
  const allEpochs = new Set();
  const shopTypes = [...new Set(shops.map((s) => s.shop_type))];
  for (const s of shops) {
    const startE = getVnHourEpoch(new Date(s.last_settled_at ? new Date(s.last_settled_at).getTime() : now.getTime()));
    const endE = getVnHourEpoch(now);
    const boundedStart = Math.max(startE, endE - 40);
    for (let e = boundedStart; e <= endE; e += 1) allEpochs.add(e);
  }
  const poolMap = await fetchHourlyPoolMap([...allEpochs], shopTypes);

  const shouldPersist = opts.persist !== false;
  const userRow = (shouldPersist && profile.auto_maintain) ? await loadUserRow(uid) : null;
  let remainingWalletBal = Number(userRow?.linh_thach || 0);
  let totalFromWallet = 0;

  let totalDeltaLt = 0;
  const settledResults = [];
  const shopPlans = [];
  let mergedGuestbook = profile.guestbook_json;
  let hasGuestbookChanges = false;
  let totalMerchantDelta = 0;

  for (const s of shops) {
    if (targetShopIds && !targetShopIds.has(Number(s.shop_id))) continue;
    const prevSettledMs = s.last_settled_at ? new Date(s.last_settled_at).getTime() : now.getTime();
    const rawElapsedHours = Math.max(0, (now.getTime() - prevSettledMs) / HOUR_MS);
    const prevCond = Math.max(0, Math.min(100, Number(s.condition_pct ?? 100)));
    const dailyDecayPct = computeShopDailyDecayPct(s.cap_level);
    const decayAmt = rawElapsedHours * (dailyDecayPct / 24);
    const preMaintainCond = Math.max(0, Number((prevCond - decayAmt).toFixed(2)));
    const preMaintainMaintainedAt = s.last_maintained_at || nowIso;
    let nextCond = preMaintainCond;
    let nextMaintainedAt = preMaintainMaintainedAt;

    const sim = simulateShopWindowDeterministic(s, {
      userId: uid,
      now,
      activePet,
      staffEntries: staffByShop.get(Number(s.shop_id)) || [],
      guestbookSummary,
      shopCfg,
      poolMap,
      profile,
      aquariumBuffs,
      roleQuanliLtPct,
    });
    totalDeltaLt += sim.delta_lt;
    settledResults.push({ shop: s, sim });

    const preMaintainPendingLt = Number(s.pending_lt || 0) + sim.delta_lt;
    let nextPendingLt = preMaintainPendingLt;
    const nextPendingVisits = Number(s.pending_visits_count || 0) + sim.delta_visits;
    let maintainApplied = false;
    let fromWallet = 0;

    if (shouldPersist && profile.auto_maintain && nextCond < MAINTENANCE_AUTO_TRIGGER_PCT) {
      const fee = computeShopMaintenanceCostLt(s, sim.metrics, nextCond);
      if (fee > 0 && nextPendingLt + remainingWalletBal >= fee) {
        const fromPending = Math.min(nextPendingLt, fee);
        fromWallet = fee - fromPending;
        nextPendingLt -= fromPending;
        if (fromWallet > 0 && userRow) {
          remainingWalletBal -= fromWallet;
          totalFromWallet += fromWallet;
        }
        nextCond = 100;
        nextMaintainedAt = nowIso;
        maintainApplied = true;
      }
    }

    const condChanged = Math.abs(nextCond - prevCond) >= 0.01;
    if (shouldPersist && (sim.delta_lt > 0 || sim.delta_visits > 0 || sim.hours_settled > 0 || condChanged)) {
      if (Object.keys(sim.guestbook_patch).length > 0) {
        hasGuestbookChanges = true;
        mergedGuestbook = mergeGuestbookJson(mergedGuestbook, sim.guestbook_patch);
      }
      totalMerchantDelta += Number(sim.merchant_delta || 0);

      const basePayload = {
        pending_lt: nextPendingLt,
        pending_visits_count: nextPendingVisits,
        recent_visits: sim.recent_visits,
        last_settled_at: nowIso,
        condition_pct: nextCond,
        last_maintained_at: nextMaintainedAt,
      };
      shopPlans.push({
        s,
        sim,
        basePayload,
        maintainApplied,
        fromWallet,
        nextPendingLt,
        preMaintainPendingLt,
        prevCond,
        preMaintainCond,
        nextCond,
        nextMaintainedAt,
        preMaintainMaintainedAt,
        nextPendingVisits,
      });
    }
  }

  if (shouldPersist) {
    let chargedWalletLt = 0;
    if (totalFromWallet > 0 && userRow) {
      if (!supabase) {
        userRow.linh_thach = Math.max(0, Number(userRow.linh_thach || 0) - totalFromWallet);
        chargedWalletLt = totalFromWallet;
      } else {
        const ltRes = await adjustUserLinhThachAtomic(uid, -totalFromWallet, { client: supabase });
        if (ltRes?.ok) {
          chargedWalletLt = totalFromWallet;
          userRow.linh_thach = Number(ltRes.newBalance ?? Math.max(0, Number(userRow.linh_thach || 0) - totalFromWallet));
        } else {
          for (const plan of shopPlans) {
            if (plan.fromWallet > 0) {
              plan.maintainApplied = false;
              plan.nextPendingLt = plan.preMaintainPendingLt;
              plan.nextCond = plan.preMaintainCond;
              plan.nextMaintainedAt = plan.preMaintainMaintainedAt;
              plan.basePayload.pending_lt = plan.preMaintainPendingLt;
              plan.basePayload.condition_pct = plan.preMaintainCond;
              plan.basePayload.last_maintained_at = plan.preMaintainMaintainedAt;
            }
          }
        }
      }
    }

    const shopWriteOps = [];
    const appliedPlans = [];
    for (const plan of shopPlans) {
      const condChanged = Math.abs(plan.nextCond - plan.prevCond) >= 0.01;
      if (!(plan.sim.delta_lt > 0 || plan.sim.delta_visits > 0 || plan.sim.hours_settled > 0 || condChanged)) {
        continue;
      }
      appliedPlans.push(plan);
      if (supabase) {
        shopWriteOps.push(
          supabase
            .from('user_shops')
            .update(plan.basePayload)
            .eq('shop_id', plan.s.shop_id),
        );
      }
    }

    const nextMerchantScore = Number(profile.merchant_score || 0) + totalMerchantDelta;
    if (hasGuestbookChanges || totalMerchantDelta > 0) {
      if (supabase) {
        const profilePatch = { merchant_score: nextMerchantScore };
        if (hasGuestbookChanges) profilePatch.guestbook_json = mergedGuestbook;
        shopWriteOps.push(updateProfileFields(uid, profilePatch));
      } else {
        if (hasGuestbookChanges) profile.guestbook_json = mergedGuestbook;
        if (totalMerchantDelta > 0) profile.merchant_score = nextMerchantScore;
      }
    }
    if (shopWriteOps.length > 0) {
      const writeResults = await Promise.all(shopWriteOps);
      const firstErr = writeResults.find((r) => r?.error)?.error;
      if (firstErr) {
        if (chargedWalletLt > 0 && supabase) {
          await adjustUserLinhThachAtomic(uid, chargedWalletLt, { client: supabase }).catch(() => {});
        }
        throw firstErr;
      }
      if (hasGuestbookChanges) profile.guestbook_json = mergedGuestbook;
      if (totalMerchantDelta > 0) profile.merchant_score = nextMerchantScore;
    }
    for (const plan of appliedPlans) {
      plan.s.pending_lt = plan.nextPendingLt;
      plan.s.pending_visits_count = plan.nextPendingVisits;
      plan.s.recent_visits = plan.sim.recent_visits;
      plan.s.last_settled_at = nowIso;
      plan.s.condition_pct = plan.nextCond;
      plan.s.last_maintained_at = plan.nextMaintainedAt;
    }
  }

  return {
    shops,
    totalDeltaLt,
    settledResults,
    staffByShop,
    frozenByVacation: false,
    latestUserLinhThach: userRow ? Number(userRow.linh_thach) : null,
  };
}

function mergeGuestbookJson(curJson = {}, patch = {}) {
  const next = { ...(curJson && typeof curJson === 'object' ? curJson : {}) };
  for (const [k, v] of Object.entries(patch || {})) {
    const prevObj = next[k] && typeof next[k] === 'object' ? next[k] : { visits: Number(next[k] || 0), tip_lt: 0 };
    next[k] = {
      ...prevObj,
      ...v,
      visits: Number(prevObj.visits || 0) + Number(v.visits_delta || v.visits || 0),
      tip_lt: Number(prevObj.tip_lt || 0) + Number(v.tip_delta || v.tip_lt || 0),
      seen_hon_nguyen: Boolean(prevObj.seen_hon_nguyen || v.seen_hon_nguyen),
    };
    delete next[k].visits_delta;
    delete next[k].tip_delta;
  }
  return next;
}

function applyGuestbookPatchInMem(profile, patch) {
  profile.guestbook_json = mergeGuestbookJson(profile.guestbook_json, patch);
}

// =========================================================================
// SHOP ACTIONS: CLAIM, UNLOCK, UPGRADE, RENOVATE, STAFF, SUPPLY
// =========================================================================
export async function claimShopRevenue(userId, shopOrSlot = null, options = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) return { success: false, status: 200, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };

  return withQuanliLock(uid, async () => {
    const now = options.now instanceof Date ? options.now : new Date();
    const user = await loadUserRow(uid);
    if (!user) return { success: false, status: 200, error: 'USER_NOT_FOUND', message: 'Không tìm thấy hồ sơ tu sĩ.' };
    const profile = await ensureAndLoadProfile(uid);
    const pets = await loadUserPets(uid);
    const shops = await loadUserShops(uid);
    if (!shops.length) {
      return { success: false, status: 200, error: 'NO_SHOPS', message: 'Bạn chưa mở quán nào trong `/quanli`!' };
    }
    if (profile.vacation_mode) {
      return {
        success: false,
        status: 200,
        error: 'VACATION_MODE_ACTIVE',
        message: 'Phố Thương Mại đang bật **Chế Độ Nghỉ Ngơi** — hãy tắt nghỉ phép trước khi chốt ca trực!',
      };
    }

    const targets = shopOrSlot
      ? shops.filter((s) => Number(s.shop_id) === Number(shopOrSlot) || Number(s.slot_index) === Number(shopOrSlot))
      : shops;
    if (!targets.length) {
      return { success: false, status: 200, error: 'SHOP_NOT_FOUND', message: 'Không tìm thấy ô quán yêu cầu.' };
    }

    // Settle wear (condition_pct) + auto_maintain + accrued window BEFORE claiming so direct claim never bypasses shop wear
    const targetShopIds = targets.map((s) => Number(s.shop_id));
    const settled = await settleUserShopsLazy(uid, now, {
      profile,
      pets,
      shops,
      targetShopIds,
      userLevel: user?.level,
      roleQuanliLtPct: options.roleQuanliLtPct,
      persist: true,
    });
    if (settled?.latestUserLinhThach !== null && settled?.latestUserLinhThach !== undefined) {
      user.linh_thach = Number(settled.latestUserLinhThach);
    }

    const activePet = pets.find((p) => p.is_active) || pets[0] || null;
    const [staffByShop, aquariumBuffs, roleQuanliLtPct] = await Promise.all([
      settled?.staffByShop ? Promise.resolve(settled.staffByShop) : loadShopStaffMap(targets, pets),
      loadUserAquariumBuffsSafe(uid),
      options.roleQuanliLtPct !== undefined
        ? Promise.resolve(Math.min(ROLE_QUANLI_LT_CAP_PCT, Math.max(0, Number(options.roleQuanliLtPct || 0))))
        : loadUserQuanliRoleLtPctSafe(uid, { userLevel: user?.level, now }),
    ]);
    const shopCfg = getShopCfgSafe();
    const guestbookSummary = summarizeGuestbookProgress(profile.guestbook_json);

    // Pool lookup
    const epochs = new Set();
    for (const s of targets) {
      const startE = getVnHourEpoch(new Date(s.last_settled_at || now));
      const endE = getVnHourEpoch(now);
      for (let e = Math.max(startE, endE - 40); e <= endE; e += 1) epochs.add(e);
    }
    const poolMap = await fetchHourlyPoolMap([...epochs], targets.map((s) => s.shop_type));

    let totalClaimedLt = 0;
    let totalClaimedVisits = 0;
    let staffRewardNotes = [];
    const nowIso = now.toISOString();

    for (const s of targets) {
      const staffEntries = staffByShop.get(Number(s.shop_id)) || [];
      const sim = profile.vacation_mode
        ? { delta_lt: 0, delta_visits: 0, recent_visits: s.recent_visits || [], guestbook_patch: {}, merchant_delta: 0 }
        : simulateShopWindowDeterministic(s, {
            userId: uid,
            now,
            activePet,
            staffEntries,
            guestbookSummary,
            shopCfg,
            poolMap,
            profile,
            aquariumBuffs,
            roleQuanliLtPct,
          });

      if (!supabase) {
        const claimedLt = Number(s.pending_lt || 0) + sim.delta_lt;
        const claimedVisits = Number(s.pending_visits_count || 0) + sim.delta_visits;
        user.linh_thach = Number(user.linh_thach || 0) + claimedLt;
        s.pending_lt = 0;
        s.pending_visits_count = 0;
        s.total_earned_lt = Number(s.total_earned_lt || 0) + claimedLt;
        s.total_visits = Number(s.total_visits || 0) + claimedVisits;
        s.recent_visits = sim.recent_visits;
        s.last_settled_at = nowIso;
        s.last_claimed_at = nowIso;
        profile.merchant_score = Number(profile.merchant_score || 0) + sim.merchant_delta;
        applyGuestbookPatchInMem(profile, sim.guestbook_patch);
        totalClaimedLt += claimedLt;
        s._claimed_lt_this_call = claimedLt;
        totalClaimedVisits += claimedVisits;
      } else {
        const expectedIso = s.last_settled_at ? new Date(s.last_settled_at).toISOString() : nowIso;
        const { data: rpcRes, error: rpcErr } = await supabase.rpc('rpc_quanli_claim_shop', {
          p_user_id: uid,
          p_shop_id: Number(s.shop_id),
          p_expected_settled_at: expectedIso,
          p_new_settled_at: nowIso,
          p_delta_lt: sim.delta_lt,
          p_delta_visits: sim.delta_visits,
          p_recent_visits: sim.recent_visits,
          p_merchant_delta: sim.merchant_delta,
          p_guestbook_patch: sim.guestbook_patch,
        });
        if (rpcErr || !rpcRes?.ok) {
          return {
            success: false,
            status: 200,
            error: rpcRes?.error || 'CLAIM_CONFLICT',
            message: 'Dữ liệu quán vừa được cập nhật, vui lòng thử thu hoạch lại!',
          };
        }
        totalClaimedLt += Number(rpcRes.claimed_lt || 0);
        s._claimed_lt_this_call = Number(rpcRes.claimed_lt || 0);
        totalClaimedVisits += Number(rpcRes.claimed_visits || 0);
        profile.guestbook_json = rpcRes.guestbook_json || profile.guestbook_json;
        profile.merchant_score = Number(rpcRes.merchant_score ?? profile.merchant_score ?? 0);
        user.linh_thach = Number(rpcRes.new_user_linh_thach ?? user.linh_thach);
      }
    }

    // Passive EXP (+80..200) & gentle bond (+5..15) for Staff per shop when claiming >= 100 LT (Tier B #1)
    const staffRewardedIds = new Set();
    for (const s of targets) {
      const claimedThisShop = Number(s._claimed_lt_this_call || 0);
      if (claimedThisShop < 100) continue;
      const capTrainingMult = 1 + computeShopCapStaffTrainingBonusPct(s.cap_level) / 100;
      const shopStaff = staffByShop.get(Number(s.shop_id)) || [];
      for (const st of shopStaff) {
        const sp = st.pet;
        if (!sp || staffRewardedIds.has(Number(sp.pet_id))) continue;
        staffRewardedIds.add(Number(sp.pet_id));
        const hourEp = getVnHourEpoch(now);
        const baseBondDelta = deterministicInt(`staff_bond:${uid}:${sp.pet_id}:${hourEp}`, 5, 15);
        const baseExpDelta = deterministicInt(`staff_exp:${uid}:${sp.pet_id}:${hourEp}`, 80, 200);
        const bondDelta = Math.round(baseBondDelta * capTrainingMult);
        const expDelta = Math.round(baseExpDelta * capTrainingMult);
        await atomicAddPetBondPoints(sp.pet_id, bondDelta, 12000, uid);
        await atomicAddPetExp(sp.pet_id, expDelta, uid);
        staffRewardNotes.push(`${sp.pet_name} (+${expDelta} EXP • +${bondDelta} Thiện Cảm)`);
      }
    }

    const gbRewards = await syncGuestbookRewards(uid, profile.guestbook_json, profile.unlocked_merchant_titles);
    if (totalClaimedLt > 0) {
      await recordManualQuanliQuestActivity(uid, 'claim_shop_revenue', now, options);
    }

    return {
      success: true,
      status: 200,
      claimed_lt: totalClaimedLt,
      claimed_visits: totalClaimedVisits,
      user_linh_thach: Number(user.linh_thach || 0),
      merchant_score: Number(profile.merchant_score || 0),
      newly_unlocked_titles: gbRewards.newly_unlocked_titles,
      newly_unlocked_frames: gbRewards.newly_unlocked_frames,
      staff_notes: staffRewardNotes,
      message: [
        `${em('shop_milk_tea', em('su_linhthach'))} **THU HOẠCH PHỐ THƯƠNG MẠI!**`,
        `• **Doanh thu thu về:** **+${totalClaimedLt.toLocaleString('vi-VN')}** ${em('su_linhthach')} • **Tổng khách:** **+${totalClaimedVisits}** lượt`,
        `• **Ví chính hiện tại:** **${Number(user.linh_thach || 0).toLocaleString('vi-VN')}** ${em('su_linhthach')}`,
        staffRewardNotes.length ? `• **Nhân viên quán thưởng:** ${staffRewardNotes.join(', ')}` : null,
        gbRewards.newly_unlocked_titles.length ? `• **Danh hiệu mới:** ${gbRewards.newly_unlocked_titles.map((t) => t.name).join(', ')}` : null,
        gbRewards.newly_unlocked_frames.length ? `• **Khung Avatar mới:** ${gbRewards.newly_unlocked_frames.map((f) => f.name).join(', ')}` : null,
      ].filter(Boolean).join('\n'),
    };
  });
}

export async function unlockShopSlot(userId, slotIndex = null, chosenShopType = null, options = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) return { success: false, status: 200, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };

  return withQuanliLock(uid, async () => {
    const now = options.now instanceof Date ? options.now : new Date();
    const user = await loadUserRow(uid);
    if (!user) return { success: false, status: 200, error: 'USER_NOT_FOUND', message: 'Không tìm thấy hồ sơ.' };
    await ensureAndLoadProfile(uid);
    const shops = await loadUserShops(uid);

    const nextSlot = slotIndex ? Number(slotIndex) : shops.length + 1;
    const spec = getShopSlotUnlockCost(nextSlot, getShopCfgSafe());
    if (!spec) {
      return { success: false, status: 200, error: 'MAX_SLOTS_REACHED', message: 'Bạn đã mở tối đa 4/4 Ô Quán!' };
    }
    if (shops.some((s) => Number(s.slot_index) === spec.slot_index)) {
      return { success: false, status: 200, error: 'SLOT_ALREADY_UNLOCKED', message: `Ô Quán #${spec.slot_index} đã được mở trước đó!` };
    }
    if (Number(user.level || 1) < spec.min_level) {
      return {
        success: false,
        status: 200,
        error: 'LEVEL_GATE',
        required_level: spec.min_level,
        message: `Mở **${spec.label}** yêu cầu tu sĩ đạt tối thiểu **Lv.${spec.min_level}** *(hiện tại: Lv.${user.level || 1})*.`,
      };
    }

    const ownedTypes = new Set(shops.map((s) => s.shop_type));
    const fallbackShop = V20_SHOPS.find((s) => !ownedTypes.has(s.shop_id));
    const shopType = chosenShopType && V20_SHOP_BY_ID[chosenShopType] && !ownedTypes.has(chosenShopType)
      ? chosenShopType
      : (fallbackShop?.shop_id || 'milk_tea');
    if (chosenShopType && ownedTypes.has(chosenShopType)) {
      return { success: false, status: 200, error: 'DUPLICATE_SHOP_TYPE', message: `Bạn đã sở hữu quán \`${chosenShopType}\` ở một ô khác rồi!` };
    }

    if (Number(user.linh_thach || 0) < spec.cost_lt) {
      return {
        success: false,
        status: 200,
        error: 'INSUFFICIENT_LT',
        required_lt: spec.cost_lt,
        message: `Cần **${spec.cost_lt.toLocaleString('vi-VN')} LT** để khai trương **${spec.label}** *(hiện có: ${Number(user.linh_thach || 0).toLocaleString('vi-VN')} LT)*.`,
      };
    }

    const nowIso = now.toISOString();
    const newShopRow = {
      user_id: uid,
      slot_index: spec.slot_index,
      shop_type: shopType,
      eff_level: 1,
      rep_level: 1,
      cap_level: 1,
      pending_lt: 0,
      pending_visits_count: 0,
      total_earned_lt: 0,
      total_visits: 0,
      supply_tier: 0,
      supply_expires_at: null,
      recent_visits: [],
      last_switched_at: null,
      last_settled_at: nowIso,
      last_claimed_at: null,
    };

    if (!supabase) {
      user.linh_thach = Number(user.linh_thach || 0) - spec.cost_lt;
      const inserted = { shop_id: nextMemShopId++, ...newShopRow };
      const list = memQuanliStore.shops.get(uid) || [];
      list.push(inserted);
      memQuanliStore.shops.set(uid, list);
      return {
        success: true,
        status: 200,
        shop: inserted,
        cost_lt: spec.cost_lt,
        user_linh_thach: user.linh_thach,
        message: `${em(V20_SHOP_BY_ID[shopType]?.emoji_key, em('su_sparkle'))} Khai trương thành công **${V20_SHOP_BY_ID[shopType]?.name || shopType}** tại **${spec.label}** (-**${spec.cost_lt.toLocaleString('vi-VN')} LT**)!`,
      };
    }

    const ltRes = await adjustUserLinhThachAtomic(uid, -spec.cost_lt);
    if (!ltRes.ok) {
      return { success: false, status: 200, error: 'UNLOCK_SHOP_FAILED', message: 'Không thể trừ Linh Thạch khi khai trương ô quán.' };
    }
    const nextBal = ltRes.newBalance !== null ? Number(ltRes.newBalance) : (Number(user.linh_thach || 0) - spec.cost_lt);
    const { data: inserted, error: insErr } = await supabase.from('user_shops').insert(newShopRow).select('*').single();
    if (insErr) {
      await adjustUserLinhThachAtomic(uid, spec.cost_lt).catch(() => {});
      return { success: false, status: 200, error: 'UNLOCK_SHOP_FAILED', message: 'Không thể khai trương ô quán mới.' };
    }
    return {
      success: true,
      status: 200,
      shop: inserted,
      cost_lt: spec.cost_lt,
      user_linh_thach: nextBal,
      message: `${em(V20_SHOP_BY_ID[shopType]?.emoji_key, em('su_sparkle'))} Khai trương thành công **${V20_SHOP_BY_ID[shopType]?.name || shopType}** tại **${spec.label}** (-**${spec.cost_lt.toLocaleString('vi-VN')} LT**)!`,
    };
  });
}

export function stripVnForQuanli(raw) {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[\s_-]+/g, ' ')
    .trim();
}

function cleanPetMatchText(raw) {
  return stripVnForQuanli(String(raw ?? '').replace(/[«»"'`]/g, ' '));
}

/**
 * Resolve an owned pet flexibly from numeric pet_id (#4531 / UID: 4531), pet_type, or Vietnamese pet_name.
 */
export function resolveUserPet(pets = [], petRef = '', { preferNonActive = false } = {}) {
  const list = Array.isArray(pets) ? pets : [];
  const raw = String(petRef ?? '').trim();
  if (!raw || list.length === 0) return null;

  const numMatch = raw.match(/^(?:#|uid\s*:?|id\s*:?)?\s*(\d+)$/i);
  if (numMatch) {
    const targetId = Number(numMatch[1]);
    const exactId = list.find((p) => Number(p.pet_id) === targetId);
    if (exactId) return exactId;
  }

  const rawLower = raw.toLowerCase();
  const qNorm = cleanPetMatchText(raw);
  if (!qNorm) return null;

  const sortCandidates = (arr) => [...arr].sort((a, b) => {
    const activeScoreA = preferNonActive ? (a.is_active ? 0 : 1) : (a.is_active ? 1 : 0);
    const activeScoreB = preferNonActive ? (b.is_active ? 0 : 1) : (b.is_active ? 1 : 0);
    if (activeScoreB !== activeScoreA) return activeScoreB - activeScoreA;
    return Number(b.level || 1) - Number(a.level || 1);
  });

  const exactMatches = list.filter((p) => {
    const pType = String(p.pet_type || '').trim().toLowerCase();
    const pName = cleanPetMatchText(p.pet_name || '');
    const catName = cleanPetMatchText(PET_BY_TYPE[p.pet_type]?.name || '');
    return pType === rawLower
      || stripVnForQuanli(pType) === qNorm
      || (pName && pName === qNorm)
      || (catName && catName === qNorm);
  });
  if (exactMatches.length > 0) return sortCandidates(exactMatches)[0];

  const partialMatches = list.filter((p) => {
    const pTypeNorm = stripVnForQuanli(p.pet_type || '');
    const pName = cleanPetMatchText(p.pet_name || '');
    const catName = cleanPetMatchText(PET_BY_TYPE[p.pet_type]?.name || '');
    return (pTypeNorm && pTypeNorm.includes(qNorm))
      || (pName && pName.includes(qNorm))
      || (catName && catName.includes(qNorm));
  });
  if (partialMatches.length > 0) return sortCandidates(partialMatches)[0];

  return null;
}

function formatAvailablePetsHint(pets = [], { excludeActive = false } = {}) {
  const candidates = (Array.isArray(pets) ? pets : []).filter((p) => (!excludeActive || !p.is_active));
  if (candidates.length === 0) return '';
  const sample = candidates.slice(0, 5).map((p) => {
    const name = p.pet_name || PET_BY_TYPE[p.pet_type]?.name || p.pet_type;
    return `\`${p.pet_type}\` (**${name}** • Lv.${Number(p.level || 1)} • \`#${p.pet_id}\`)`;
  });
  return ` Pet hợp lệ của bạn: ${sample.join(', ')}`;
}

export function normalizeQuanliAction(raw) {
  const s = stripVnForQuanli(raw);
  if (!s) return '';
  if (['bao duong', 'baoduong', 'maintain', 'sua quan', 'repair'].includes(s)) return 'maintain';
  if (['bao duong tat ca', 'maintain all', 'maintain_all'].includes(s)) return 'maintain_all';
  if (['tu dong bao duong', 'bat tat tu dong bao duong', 'auto maintain', 'auto maintain toggle'].includes(s)) return 'auto_maintain_toggle';
  if (['nang cap', 'nangcap', 'upgrade', 'upgrade axis'].includes(s)) return 'upgrade';
  if (['doi quan', 'doi loai quan', 'cai tao', 'renovate', 'switch shop'].includes(s)) return 'renovate';
  if (['nhap hang', 'nhap nguyen lieu', 'supply', 'supply shop'].includes(s)) return 'supply';
  if (['xep nhan vien', 'xep nv', 'assign staff'].includes(s)) return 'assign_staff';
  if (['rut nhan vien', 'rut nv', 'unassign staff'].includes(s)) return 'unassign_staff';
  if (['xoa diu', 'boi thuong', 'relief', 'emergency relief'].includes(s)) return 'relief';
  if (['nap', 'nap vi', 'nap vi be', 'deposit', 'deposit wallet'].includes(s)) return 'deposit';
  if (['rut', 'rut vi', 'rut vi be', 'withdraw'].includes(s)) return 'withdraw';
  if (['tieu vat', 'tien tieu vat', 'allowance', 'toggle allowance'].includes(s)) return 'allowance';
  if (['nhat ky', 'nhat ky mua sam', 'logs', 'wallet logs', 'shopping logs'].includes(s)) return 'logs';
  if (['thu doanh thu', 'claim', 'claim all'].includes(s)) return s === 'claim' ? 'claim' : 'claim_all';
  if (['mo khoa', 'mo o quan', 'unlock', 'unlock slot'].includes(s)) return 'unlock_slot';
  if (['nghi phep', 'vacation', 'vacation toggle'].includes(s)) return 'vacation_toggle';
  if (['dung bep', 'pha che', 'chef', 'ql shift chef', 'start chef'].includes(s)) return 'shift_chef';
  if (['tiep khach', 'tiep don khach quy', 'vip', 'ql shift vip tea', 'start vip'].includes(s)) return 'shift_vip';
  if (['quang ba', 'quang ba le hoi', 'festival', 'ql shift festival drum', 'promo'].includes(s)) return 'shift_festival';
  if (['shift start', 'bat dau ca truc'].includes(s)) return 'shift_start';
  if (['shift resolve', 'chot ca truc'].includes(s)) return 'shift_resolve';
  if (['tiep te tien ngu', 'hop tiep te tien ngu', 'sea supply'].includes(s)) return 'sea_supply';
  return String(raw ?? '').trim().toLowerCase();
}

export function normalizeUpgradeAxis(raw) {
  const s = stripVnForQuanli(raw);
  if (['1', 'eff', 'hieu suat', 'hieusuat', 'e'].includes(s)) return 'eff';
  if (['2', 'rep', 'danh tieng', 'danhtieng', 'r'].includes(s)) return 'rep';
  if (['3', 'cap', 'scale', 'suc chua', 'succhua', 'c'].includes(s)) return 'cap';
  return String(raw ?? '').trim().toLowerCase();
}

export function normalizeShopTypeInput(raw) {
  const rawStr = String(raw ?? '').trim();
  if (!rawStr) return '';
  if (V20_SHOP_BY_ID[rawStr]) return rawStr;
  const s = stripVnForQuanli(rawStr);
  if (/^\d+$/.test(s)) {
    const idx = Number(s);
    const byOrder = V20_SHOPS.find((sh) => sh.order === idx);
    if (byOrder) return byOrder.shop_id;
  }
  const aliasMap = {
    'shop milk tea': 'milk_tea',
    'tra sua': 'milk_tea',
    'shop bbq': 'bbq_meat',
    'nuong bbq': 'bbq_meat',
    'thit nuong': 'bbq_meat',
    'shop onsen': 'hot_spring',
    'suoi nong': 'hot_spring',
    'shop grooming': 'fur_grooming',
    'chai long': 'fur_grooming',
    'shop ice cream': 'ice_cream',
    'kem tuyet': 'ice_cream',
    'shop nails': 'nail_salon',
    'lam nails': 'nail_salon',
  };
  if (aliasMap[s]) return aliasMap[s];
  const byId = V20_SHOPS.find((sh) => stripVnForQuanli(sh.shop_id) === s || stripVnForQuanli(sh.emoji_key) === s);
  if (byId) return byId.shop_id;
  const exactName = V20_SHOPS.find((sh) => stripVnForQuanli(sh.short_name) === s || stripVnForQuanli(sh.name) === s);
  if (exactName) return exactName.shop_id;
  const partial = V20_SHOPS.find((sh) => stripVnForQuanli(sh.name).includes(s) || stripVnForQuanli(sh.short_name).includes(s));
  return partial ? partial.shop_id : rawStr;
}

export function normalizeAllowanceMode(raw) {
  const s = stripVnForQuanli(raw);
  if (['0', 'off', 'tat', 'ngung'].includes(s)) return 'off';
  if (['1', 'min', 'toi thieu', 'toithieu', 'it'].includes(s)) return 'min';
  if (['2', 'cp', 'vua du', 'vuadu', 'can bang', 'canbang'].includes(s)) return 'cp';
  if (['3', 'max', 'toi da', 'toida', 'het muc'].includes(s)) return 'max';
  return String(raw ?? 'off').trim().toLowerCase();
}

export async function upgradeShopAxis(userId, shopOrSlot, axisKey = 'eff', steps = 1, options = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) return { success: false, status: 200, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  const normAxis = normalizeUpgradeAxis(axisKey);
  const axisMeta = QUANLI_AXIS_META[normAxis];
  if (!axisMeta) return { success: false, status: 200, error: 'INVALID_AXIS', message: 'Mục nâng cấp không hợp lệ (Hãy nhập: Hiệu suất, Danh tiếng hoặc Sức chứa).' };
  const parsedSteps = parsePositiveSafeInt(steps, { min: 1, max: 10 });
  if (!parsedSteps) {
    return { success: false, status: 400, error: 'INVALID_STEPS', message: 'Số cấp nâng phải là số nguyên từ 1 đến 10.' };
  }

  return withQuanliLock(uid, async () => {
    const now = options.now instanceof Date ? options.now : new Date();
    const user = await loadUserRow(uid);
    if (!user) return { success: false, status: 200, error: 'USER_NOT_FOUND', message: 'Không tìm thấy hồ sơ.' };
    const profile = await ensureAndLoadProfile(uid);
    const pets = await loadUserPets(uid);
    const shops = await loadUserShops(uid);
    const shop = shops.find((s) => Number(s.shop_id) === Number(shopOrSlot) || Number(s.slot_index) === Number(shopOrSlot)) || shops[0];
    if (!shop) return { success: false, status: 200, error: 'SHOP_NOT_FOUND', message: 'Bạn chưa sở hữu quán nào.' };

    // Anti-retroactive upgrade (#12): settle elapsed hours BEFORE changing shop level!
    await settleUserShopsLazy(uid, now, { profile, pets, shops, shopId: shop.shop_id, persist: true });

    const curLv = Math.min(10, Math.max(1, Number(shop[axisMeta.field] || 1)));
    if (curLv >= 10) {
      return { success: false, status: 200, error: 'MAX_AXIS_LEVEL', message: `**${axisMeta.name}** đã đạt cấp tối đa **Lv.10/10**!` };
    }

    const reqSteps = Math.min(10 - curLv, parsedSteps);
    const shopCfg = getShopCfgSafe();
    let totalCost = 0;
    for (let i = 0; i < reqSteps; i += 1) {
      totalCost += getShopAxisUpgradeCost(curLv + i, shopCfg) || 0;
    }

    if (Number(user.linh_thach || 0) < totalCost) {
      return {
        success: false,
        status: 200,
        error: 'INSUFFICIENT_LT',
        required_lt: totalCost,
        message: `Cần **${totalCost.toLocaleString('vi-VN')} LT** để nâng **${axisMeta.name}** lên **Lv.${curLv + reqSteps}** *(hiện có: ${Number(user.linh_thach || 0).toLocaleString('vi-VN')} LT)*.`,
      };
    }

    const newLv = curLv + reqSteps;
    let resolvedNextBal = Number(user.linh_thach || 0) - totalCost;

    if (!supabase) {
      user.linh_thach = resolvedNextBal;
      shop[axisMeta.field] = newLv;
    } else {
      const ltRes = await adjustUserLinhThachAtomic(uid, -totalCost, { client: supabase });
      if (!ltRes.ok) return { success: false, status: 200, error: 'UPGRADE_SHOP_FAILED', message: 'Không thể trừ Linh Thạch khi nâng cấp quán.' };
      const { error: sErr } = await supabase.from('user_shops').update({ [axisMeta.field]: newLv }).eq('shop_id', shop.shop_id);
      if (sErr) {
        await adjustUserLinhThachAtomic(uid, totalCost, { client: supabase }).catch(() => {});
        return { success: false, status: 200, error: 'UPGRADE_SHOP_FAILED', message: 'Không thể cập nhật cấp độ quán.' };
      }
      shop[axisMeta.field] = newLv;
      resolvedNextBal = Number(ltRes.newBalance ?? resolvedNextBal);
    }

    const shopName = V20_SHOP_BY_ID[shop.shop_type]?.name || shop.shop_type;
    return {
      success: true,
      status: 200,
      shop_id: shop.shop_id,
      axis: axisMeta.key,
      old_level: curLv,
      new_level: newLv,
      cost_lt: totalCost,
      user_linh_thach: resolvedNextBal,
      message: `${em(V20_SHOP_BY_ID[shop.shop_type]?.emoji_key, em('su_level_up'))} Nâng cấp **${shopName}** — **${axisMeta.name}**: \`Lv.${curLv}\` -> \`Lv.${newLv}\` (-**${totalCost.toLocaleString('vi-VN')} LT**).`,
    };
  });
}

export async function switchShopType(userId, shopOrSlot, newShopType, options = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) return { success: false, status: 200, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  const normShopId = normalizeShopTypeInput(newShopType);
  const targetMeta = V20_SHOP_BY_ID[normShopId];
  if (!targetMeta) return { success: false, status: 200, error: 'INVALID_SHOP_TYPE', message: 'Loại quán mới không hợp lệ.' };

  return withQuanliLock(uid, async () => {
    const now = options.now instanceof Date ? options.now : new Date();
    const user = await loadUserRow(uid);
    if (!user) return { success: false, status: 200, error: 'USER_NOT_FOUND', message: 'Không tìm thấy hồ sơ.' };
    const profile = await ensureAndLoadProfile(uid);
    const pets = await loadUserPets(uid);
    const shops = await loadUserShops(uid);
    const shop = shops.find((s) => Number(s.shop_id) === Number(shopOrSlot) || Number(s.slot_index) === Number(shopOrSlot)) || shops[0];
    if (!shop) return { success: false, status: 200, error: 'SHOP_NOT_FOUND', message: 'Không tìm thấy ô quán.' };

    if (shop.shop_type === targetMeta.shop_id) {
      return { success: false, status: 200, error: 'SAME_SHOP_TYPE', message: 'Ô quán này đang kinh doanh đúng loại hình đó rồi!' };
    }
    if (shops.some((s) => Number(s.shop_id) !== Number(shop.shop_id) && s.shop_type === targetMeta.shop_id)) {
      return { success: false, status: 200, error: 'DUPLICATE_SHOP_TYPE', message: `Bạn đã có quán **${targetMeta.name}** ở một ô khác!` };
    }

    const lastSwMs = shop.last_switched_at ? new Date(shop.last_switched_at).getTime() : 0;
    if (lastSwMs > 0 && now.getTime() - lastSwMs < RENOVATION_COOLDOWN_MS) {
      const remHrs = Math.ceil((RENOVATION_COOLDOWN_MS - (now.getTime() - lastSwMs)) / HOUR_MS);
      return {
        success: false,
        status: 200,
        error: 'RENOVATION_COOLDOWN',
        remaining_hours: remHrs,
        message: `Ô Quán #${shop.slot_index} cần chờ thêm **${remHrs} giờ** nữa mới có thể cải tạo lại *(cooldown 72h)*!`,
      };
    }

    // Settle elapsed hours BEFORE renovating
    await settleUserShopsLazy(uid, now, { profile, pets, shops, shopId: shop.shop_id, persist: true });

    const isFreeFirst = !profile.free_switch_used;
    const costLt = computeShopSwitchCostLt(shop, isFreeFirst);

    if (Number(user.linh_thach || 0) < costLt) {
      return {
        success: false,
        status: 200,
        error: 'INSUFFICIENT_LT',
        required_lt: costLt,
        message: `Cải tạo sang **${targetMeta.name}** cần **${costLt.toLocaleString('vi-VN')} LT** *(giữ 70% cấp 3 trục)*.`,
      };
    }

    const nextEff = Math.max(1, Math.floor(Number(shop.eff_level || 1) * RENOVATION_KEEP_RATIO));
    const nextRep = Math.max(1, Math.floor(Number(shop.rep_level || 1) * RENOVATION_KEEP_RATIO));
    const nextCap = Math.max(1, Math.floor(Number(shop.cap_level || 1) * RENOVATION_KEEP_RATIO));
    const nextBal = Number(user.linh_thach || 0) - costLt;
    const nowIso = now.toISOString();

    if (!supabase) {
      user.linh_thach = nextBal;
      shop.shop_type = targetMeta.shop_id;
      shop.eff_level = nextEff;
      shop.rep_level = nextRep;
      shop.cap_level = nextCap;
      shop.last_switched_at = nowIso;
      profile.free_switch_used = true;
    } else {
      if (costLt > 0) {
        const ltRes = await adjustUserLinhThachAtomic(uid, -costLt);
        if (!ltRes.ok) return { success: false, status: 200, error: 'SWITCH_SHOP_FAILED', message: 'Không thể trừ Linh Thạch khi cải tạo quán.' };
      }
      const { error: sErr } = await supabase.from('user_shops').update({
        shop_type: targetMeta.shop_id,
        eff_level: nextEff,
        rep_level: nextRep,
        cap_level: nextCap,
        last_switched_at: nowIso,
      }).eq('shop_id', shop.shop_id);
      if (sErr) {
        if (costLt > 0) {
          await adjustUserLinhThachAtomic(uid, costLt).catch(() => {});
        }
        return { success: false, status: 200, error: 'SWITCH_SHOP_FAILED', message: 'Không thể cập nhật loại quán mới.' };
      }
      await updateProfileFields(uid, { free_switch_used: true });
      shop.shop_type = targetMeta.shop_id;
      shop.eff_level = nextEff;
      shop.rep_level = nextRep;
      shop.cap_level = nextCap;
    }

    return {
      success: true,
      status: 200,
      shop_id: shop.shop_id,
      new_shop_type: targetMeta.shop_id,
      free_used: isFreeFirst,
      cost_lt: costLt,
      levels: { eff: nextEff, rep: nextRep, cap: nextCap },
      message: `${em(targetMeta.emoji_key, em('su_sparkle'))} Đã cải tạo Ô #${shop.slot_index} thành **${targetMeta.name}** (${isFreeFirst ? 'Miễn phí lần đầu' : `-${costLt.toLocaleString('vi-VN')} LT`}) • Cấp giữ lại (70%): E\`${nextEff}\` R\`${nextRep}\` C\`${nextCap}\`.`,
    };
  });
}

export async function assignShopStaff(userId, shopOrSlot, petId, slotPos = 1, options = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) return { success: false, status: 200, error: 'INVALID_USER_ID', message: 'ID không hợp lệ.' };
  const pos = Number(slotPos) === 2 ? 2 : 1;

  return withQuanliLock(uid, async () => {
    const now = options.now instanceof Date ? options.now : new Date();
    const profile = await ensureAndLoadProfile(uid);
    const pets = await loadUserPets(uid);
    const shops = await loadUserShops(uid);
    const shop = shops.find((s) => Number(s.shop_id) === Number(shopOrSlot) || Number(s.slot_index) === Number(shopOrSlot)) || shops[0];
    if (!shop) return { success: false, status: 200, error: 'SHOP_NOT_FOUND', message: 'Không tìm thấy ô quán.' };

    const rankInfo = getShopRankInfo(shop.eff_level, shop.rep_level, shop.cap_level);
    if (pos === 2 && rankInfo.rank < 3) {
      return { success: false, status: 200, error: 'STAFF_SLOT_2_LOCKED', message: 'Vị trí Nhân Viên #2 chỉ mở khi quán đạt **Hạng III — Tiên Phủ Danh Tiếng** trở lên!' };
    }

    const pet = resolveUserPet(pets, petId, { preferNonActive: true });
    if (!pet) {
      return {
        success: false,
        status: 200,
        error: 'PET_NOT_FOUND',
        message: `Không tìm thấy Linh Thú khớp \`${String(petId ?? '').trim()}\`.${formatAvailablePetsHint(pets, { excludeActive: true })}`,
      };
    }
    if (pet.is_active) return { success: false, status: 200, error: 'CANNOT_STAFF_ACTIVE_PET', message: 'Không thể xếp Pet Chính đang xuất trận làm Nhân Viên Quán!' };
    if (String(pet.status || 'ready') !== 'ready') return { success: false, status: 200, error: 'PET_BUSY', message: 'Linh Thú đang bận đi `/explorer` hoặc bị trọng thương!' };
    if (Number(pet.level || 1) < 15) return { success: false, status: 200, error: 'PET_LEVEL_TOO_LOW', message: 'Nhân Viên Quán yêu cầu Linh Thú đạt **Lv.15+**!' };

    // Anti-retroactive settle before staff assignment
    await settleUserShopsLazy(uid, now, { profile, pets, shops, shopId: shop.shop_id, persist: true });

    const nowIso = now.toISOString();
    if (!supabase) {
      for (const [k, st] of memQuanliStore.staff.entries()) {
        if (Number(st.pet_id) === Number(pet.pet_id)) {
          return { success: false, status: 200, error: 'PET_ALREADY_STAFF', message: `Linh Thú **${pet.pet_name}** đang đứng quầy khác rồi!` };
        }
        if (k === `${shop.shop_id}:${pos}`) memQuanliStore.staff.delete(k);
      }
      memQuanliStore.staff.set(`${shop.shop_id}:${pos}`, {
        shop_id: Number(shop.shop_id),
        slot_pos: pos,
        pet_id: Number(pet.pet_id),
        assigned_at: nowIso,
      });
    } else {
      const { data: dup } = await supabase.from('user_shop_staff').select('shop_id').eq('pet_id', Number(pet.pet_id)).maybeSingle();
      if (dup) return { success: false, status: 200, error: 'PET_ALREADY_STAFF', message: `Linh Thú **${pet.pet_name}** đang đứng quầy khác rồi!` };
      await supabase.from('user_shop_staff').upsert({
        shop_id: Number(shop.shop_id),
        slot_pos: pos,
        pet_id: Number(pet.pet_id),
        assigned_at: nowIso,
      }, { onConflict: 'shop_id,slot_pos' });
    }

    const shopMeta = V20_SHOP_BY_ID[shop.shop_type] || V20_SHOPS[0];
    const sb = computeShopStaffBuffs(shopMeta, [{ slot_pos: pos, pet }]);
    return {
      success: true,
      status: 200,
      shop_id: shop.shop_id,
      slot_pos: pos,
      pet_id: pet.pet_id,
      bonus_pct: sb.slots[0]?.bonus_pct || 0,
      message: `${petEmoji(pet.pet_type, em('su_pet_paw'), { isEvolved: Boolean(pet.is_evolved), isHonNguyen: Boolean(pet.is_hon_nguyen || pet.hon_nguyen_at) })} Đã phân công **${pet.pet_name}** (\`#${pet.pet_id}\`) vào **Quầy #${pos}** của **${shopMeta.name}** (+${sb.slots[0]?.bonus_pct || 0}% Hiệu Suất & Danh Tiếng)!`,
    };
  });
}

export async function supplyShop(userId, shopOrSlot, tier = 1, paymentMethod = 'essence', options = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) return { success: false, status: 200, error: 'INVALID_USER_ID', message: 'ID không hợp lệ.' };
  const supplyMeta = QUANLI_SUPPLY_BY_TIER[Number(tier)];
  if (!supplyMeta) return { success: false, status: 200, error: 'INVALID_SUPPLY_TIER', message: 'Gói tiếp tế không hợp lệ (1..3).' };

  return withQuanliLock(uid, async () => {
    const now = options.now instanceof Date ? options.now : new Date();
    const user = await loadUserRow(uid);
    if (!user) return { success: false, status: 200, error: 'USER_NOT_FOUND', message: 'Không tìm thấy hồ sơ.' };
    const profile = await ensureAndLoadProfile(uid);
    const pets = await loadUserPets(uid);
    const shops = await loadUserShops(uid);
    const shop = shops.find((s) => Number(s.shop_id) === Number(shopOrSlot) || Number(s.slot_index) === Number(shopOrSlot)) || shops[0];
    if (!shop) return { success: false, status: 200, error: 'SHOP_NOT_FOUND', message: 'Không tìm thấy ô quán.' };

    const cleanPayMethod = String(paymentMethod ?? '').trim().toLowerCase();
    let payOpt = supplyMeta.options.find((o) => o.id === cleanPayMethod) || null;
    if (!payOpt && Number(supplyMeta.tier) === 2 && (cleanPayMethod === '' || cleanPayMethod === 'essence' || cleanPayMethod === 'auto')) {
      let ownedPill1 = 0;
      if (!supabase) {
        const inv = memQuanliStore.inventory.get(uid) || {};
        ownedPill1 = Number(inv.pill_ess_1 || 0);
      } else {
        const { data: pillRow } = await supabase
          .from('user_inventory')
          .select('quantity')
          .eq('user_id', uid)
          .eq('item_id', 'pill_ess_1')
          .maybeSingle();
        ownedPill1 = Number(pillRow?.quantity || 0);
      }
      const targetOptId = ownedPill1 >= 1 ? 'pill_ess_1' : 'essence_120';
      payOpt = supplyMeta.options.find((o) => o.id === targetOptId) || supplyMeta.options[0];
    } else if (!payOpt) {
      payOpt = supplyMeta.options[0];
    }
    if (!payOpt) return { success: false, status: 200, error: 'INVALID_SUPPLY_PAYMENT', message: 'Phương thức tiếp tế không hợp lệ.' };

    if (payOpt.essence > 0 && Number(user.farm_essence || 0) < payOpt.essence) {
      return { success: false, status: 200, error: 'INSUFFICIENT_ESSENCE', message: `Cần **${payOpt.essence} Linh Quả** để tiếp tế **${supplyMeta.name}**!` };
    }
    if (payOpt.item_id) {
      if (!supabase) {
        const inv = memQuanliStore.inventory.get(uid) || {};
        if (Number(inv[payOpt.item_id] || 0) < payOpt.item_qty) {
          return { success: false, status: 200, error: 'INSUFFICIENT_PILL', message: `Cần **${payOpt.label}** để tiếp tế **${supplyMeta.name}**!` };
        }
      } else {
        const { data: inv } = await supabase
          .from('user_inventory')
          .select('quantity')
          .eq('user_id', uid)
          .eq('item_id', payOpt.item_id)
          .maybeSingle();
        if (Number(inv?.quantity || 0) < payOpt.item_qty) {
          return { success: false, status: 200, error: 'INSUFFICIENT_PILL', message: `Cần **${payOpt.label}** để tiếp tế **${supplyMeta.name}**!` };
        }
      }
    }

    await settleUserShopsLazy(uid, now, { profile, pets, shops, shopId: shop.shop_id, persist: true });

    const expIso = new Date(now.getTime() + supplyMeta.duration_hours * HOUR_MS).toISOString();
    if (!supabase) {
      if (payOpt.essence > 0) user.farm_essence = Number(user.farm_essence || 0) - payOpt.essence;
      if (payOpt.item_id) {
        const inv = memQuanliStore.inventory.get(uid) || {};
        inv[payOpt.item_id] = Math.max(0, Number(inv[payOpt.item_id] || 0) - payOpt.item_qty);
        memQuanliStore.inventory.set(uid, inv);
      }
      shop.supply_tier = supplyMeta.tier;
      shop.supply_expires_at = expIso;
    } else {
      let deductedEssence = 0;
      let deductedItem = false;
      if (payOpt.essence > 0) {
        const essRes = await adjustUserFarmEssenceAtomic(uid, -payOpt.essence, { client: supabase });
        if (!essRes?.ok) return { success: false, status: 200, error: 'SUPPLY_SHOP_FAILED', message: 'Không thể trừ Linh Quả khi tiếp tế.' };
        deductedEssence = payOpt.essence;
        if (essRes.newBalance !== null && essRes.newBalance !== undefined) {
          user.farm_essence = Number(essRes.newBalance);
        }
      }
      if (payOpt.item_id) {
        const invRes = await adjustInventoryQtyAtomic(uid, payOpt.item_id, 'consumable', -payOpt.item_qty, { client: supabase });
        if (!invRes.ok) {
          if (deductedEssence > 0) {
            await adjustUserFarmEssenceAtomic(uid, deductedEssence, { client: supabase }).catch(() => {});
          }
          return { success: false, status: 200, error: 'SUPPLY_SHOP_FAILED', message: 'Không thể trừ đan dược khi tiếp tế.' };
        }
        deductedItem = true;
      }
      const { error: sErr } = await supabase.from('user_shops').update({ supply_tier: supplyMeta.tier, supply_expires_at: expIso }).eq('shop_id', shop.shop_id);
      if (sErr) {
        if (deductedEssence > 0) {
          await adjustUserFarmEssenceAtomic(uid, deductedEssence, { client: supabase }).catch(() => {});
        }
        if (deductedItem && payOpt.item_id) {
          await adjustInventoryQtyAtomic(uid, payOpt.item_id, 'consumable', payOpt.item_qty, { client: supabase }).catch(() => {});
        }
        return { success: false, status: 200, error: 'SUPPLY_SHOP_FAILED', message: 'Không thể kích hoạt tiếp tế cho quán.' };
      }
      shop.supply_tier = supplyMeta.tier;
      shop.supply_expires_at = expIso;
    }

    await recordManualQuanliQuestActivity(uid, 'supply_shop', now, options);

    return {
      success: true,
      status: 200,
      shop_id: shop.shop_id,
      supply_tier: supplyMeta.tier,
      supply_expires_at: expIso,
      message: `${em('shop_supply_crate', em('su_sprout'))} Đã kích hoạt **${supplyMeta.name}** (${payOpt.label}) cho **${V20_SHOP_BY_ID[shop.shop_type]?.name || shop.shop_type}** trong **24 giờ**!`,
    };
  });
}

// =========================================================================
// PET WALLET, AUTO-ALLOWANCE, LOCKED WALLET, DISCONTENT & HYBRID POOL SETTLE
// =========================================================================
async function atomicAddPetBondPoints(petId, delta, maxPts = 12000, userId = null) {
  const cleanDelta = Math.max(0, Math.floor(Number(delta) || 0));
  if (!cleanDelta || !petId) return null;
  if (!supabase) {
    if (userId) {
      const p = (memQuanliStore.pets.get(String(userId)) || []).find((x) => Number(x.pet_id) === Number(petId));
      if (p) {
        p.affection_points = Math.min(maxPts, Number(p.affection_points || 0) + cleanDelta);
        return p.affection_points;
      }
    }
    return null;
  }
  if (typeof supabase.rpc === 'function') {
    const { data, error } = await supabase.rpc('rpc_quanli_atomic_bond_add', {
      p_pet_id: Number(petId),
      p_delta: cleanDelta,
      p_max_pts: maxPts,
    });
    if (!error && data !== null && data !== undefined) {
      return Number(data);
    }
  }
  const { data: pRow } = await supabase
    .from('user_pets')
    .select('pet_id, affection_points')
    .eq('pet_id', Number(petId))
    .maybeSingle();
  if (!pRow) return null;
  const nextPts = Math.min(maxPts, Math.max(0, Math.floor(Number(pRow.affection_points || 0))) + cleanDelta);
  await supabase.from('user_pets').update({ affection_points: nextPts }).eq('pet_id', Number(petId));
  return nextPts;
}

async function atomicAddPetExp(petId, expDelta, userId = null) {
  const cleanExp = Math.max(0, Math.floor(Number(expDelta) || 0));
  if (!cleanExp || !petId) return null;
  if (!supabase) {
    if (userId) {
      const p = (memQuanliStore.pets.get(String(userId)) || []).find((x) => Number(x.pet_id) === Number(petId));
      if (p) {
        let lv = Math.max(1, Number(p.level || 1));
        let curExp = Math.max(0, Number(p.exp || 0)) + cleanExp;
        while (lv < 100 && curExp >= lv * 100) {
          curExp -= lv * 100;
          lv += 1;
        }
        p.level = lv;
        p.exp = curExp;
        return { level: lv, exp: curExp };
      }
    }
    return null;
  }
  const { data: pRow, error: readErr } = await supabase
    .from('user_pets')
    .select('pet_id, level, exp')
    .eq('pet_id', Number(petId))
    .maybeSingle();
  if (readErr || !pRow) return null;
  let lv = Math.max(1, Number(pRow.level || 1));
  let curExp = Math.max(0, Number(pRow.exp || 0)) + cleanExp;
  while (lv < 100 && curExp >= lv * 100) {
    curExp -= lv * 100;
    lv += 1;
  }
  await supabase.from('user_pets').update({ level: lv, exp: curExp }).eq('pet_id', Number(petId));
  return { level: lv, exp: curExp };
}

export async function grantLockedPetWalletLt(userId, amountLt, options = {}) {
  const uid = sanitizeUserId(userId);
  const delta = Math.max(0, Math.floor(Number(amountLt) || 0));
  if (!uid || delta <= 0) return { success: false, locked_pet_wallet_lt: 0 };

  const exec = async () => {
    if (!supabase) {
      const p = await ensureAndLoadProfile(uid);
      p.locked_pet_wallet_lt = Number(p.locked_pet_wallet_lt || 0) + delta;
      return { success: true, locked_pet_wallet_lt: p.locked_pet_wallet_lt };
    }
    const p = await ensureAndLoadProfile(uid);
    const next = Number(p.locked_pet_wallet_lt || 0) + delta;
    const { error } = await supabase
      .from('user_quanli_profiles')
      .update({ locked_pet_wallet_lt: next, updated_at: new Date().toISOString() })
      .eq('user_id', uid);
    if (error) {
      return { success: false, error: 'LOCKED_WALLET_GRANT_FAILED', locked_pet_wallet_lt: Number(p.locked_pet_wallet_lt || 0) };
    }
    return { success: true, locked_pet_wallet_lt: next };
  };
  return options.skipLock ? exec() : withQuanliLock(uid, exec);
}

export async function depositPetWallet(userId, amountLt, petId = null, options = {}) {
  const uid = sanitizeUserId(userId);
  const amt = parsePositiveSafeInt(amountLt);
  if (!uid || amt === null) {
    return { success: false, status: 400, error: 'INVALID_AMOUNT', message: 'Số Linh Thạch nạp ví bé phải là số nguyên dương hợp lệ.' };
  }

  return withQuanliLock(uid, async () => {
    const now = options.now instanceof Date ? options.now : new Date();
    const user = await loadUserRow(uid);
    if (!user) return { success: false, status: 200, error: 'USER_NOT_FOUND', message: 'Không tìm thấy hồ sơ.' };
    const pets = await loadUserPets(uid);
    const trimmedPetId = String(petId ?? '').trim();
    const pet = trimmedPetId
      ? resolveUserPet(pets, trimmedPetId)
      : (pets.find((p) => p.is_active) || pets[0]);
    if (!pet) return { success: false, status: 200, error: 'PET_NOT_FOUND', message: trimmedPetId ? `Không tìm thấy Linh Thú khớp \`${trimmedPetId}\`.` : 'Bạn chưa sở hữu Linh Thú nào!' };

    if (!supabase) {
      if (Number(user.linh_thach || 0) < amt) {
        return { success: false, status: 200, error: 'INSUFFICIENT_USER_LT', message: `Không đủ Linh Thạch (${Number(user.linh_thach || 0).toLocaleString('vi-VN')} < ${amt.toLocaleString('vi-VN')}).` };
      }
      const prevDepMs = pet.last_deposit_at ? new Date(pet.last_deposit_at).getTime() : 0;
      const inGrace = prevDepMs > 0 && (now.getTime() - prevDepMs) <= GRACE_WITHDRAW_MS;
      user.linh_thach = Number(user.linh_thach || 0) - amt;
      pet.wallet_lt = Number(pet.wallet_lt || 0) + amt;
      pet.grace_free_lt = inGrace ? (Number(pet.grace_free_lt || 0) + amt) : amt;
      pet.last_deposit_at = now.toISOString();
      pet.wallet_deposited_at = pet.last_deposit_at;
      await invalidateDungeonCacheSafe(uid);
      await recordManualQuanliQuestActivity(uid, 'deposit_pet_wallet', now, options);
      return {
        success: true,
        status: 200,
        pet_id: pet.pet_id,
        pet_name: pet.pet_name,
        amount_lt: amt,
        user_linh_thach: user.linh_thach,
        pet_wallet_lt: pet.wallet_lt,
        grace_free_lt: pet.grace_free_lt,
        message: `${em('pet_wallet_pouch', em('su_linhthach'))} Đã nạp **+${amt.toLocaleString('vi-VN')} LT** vào ví tiêu vặt của **${pet.pet_name}** (Số dư ví bé: **${pet.wallet_lt.toLocaleString('vi-VN')} LT**).`,
      };
    }

    const { data: rpcRes, error: rpcErr } = await supabase.rpc('rpc_quanli_deposit_pet_wallet', {
      p_user_id: uid,
      p_pet_id: Number(pet.pet_id),
      p_amount_lt: amt,
      p_mode: 'deposit',
    });
    if (rpcErr || !rpcRes?.ok) {
      return {
        success: false,
        status: 200,
        error: rpcRes?.error || 'DEPOSIT_FAILED',
        message: rpcRes?.error === 'INSUFFICIENT_USER_LT'
          ? 'Số dư Linh Thạch ví chính không đủ!'
          : 'Không thể nạp ví tiêu vặt lúc này.',
      };
    }

    // Sync wallet_deposited_at alongside last_deposit_at for Guard 1 maturity check (best-effort if pre-migration)
    try {
      await supabase
        .from('user_pets')
        .update({ wallet_deposited_at: now.toISOString() })
        .eq('user_id', uid)
        .eq('pet_id', Number(pet.pet_id));
    } catch {
      // ignore if column not yet migrated; DB trigger also syncs last_deposit_at -> wallet_deposited_at
    }

    await invalidateDungeonCacheSafe(uid);
    await recordManualQuanliQuestActivity(uid, 'deposit_pet_wallet', now, options);
    return {
      success: true,
      status: 200,
      pet_id: pet.pet_id,
      pet_name: pet.pet_name,
      amount_lt: amt,
      user_linh_thach: Number(rpcRes.user_linh_thach || 0),
      pet_wallet_lt: Number(rpcRes.pet_wallet_lt || 0),
      grace_free_lt: Number(rpcRes.grace_free_lt ?? 0),
      message: `${em('pet_wallet_pouch', em('su_linhthach'))} Đã nạp **+${amt.toLocaleString('vi-VN')} LT** vào ví tiêu vặt của **${pet.pet_name}** (Số dư ví bé: **${Number(rpcRes.pet_wallet_lt || 0).toLocaleString('vi-VN')} LT**).`,
    };
  });
}

export async function withdrawPetWallet(userId, amountLt, petId = null, options = {}) {
  const uid = sanitizeUserId(userId);
  const amt = parsePositiveSafeInt(amountLt);
  if (!uid || amt === null) {
    return { success: false, status: 400, error: 'INVALID_AMOUNT', message: 'Số Linh Thạch rút phải là số nguyên dương hợp lệ.' };
  }

  return withQuanliLock(uid, async () => {
    const now = options.now instanceof Date ? options.now : new Date();
    const user = await loadUserRow(uid);
    if (!user) return { success: false, status: 200, error: 'USER_NOT_FOUND', message: 'Không tìm thấy hồ sơ.' };
    const profile = await ensureAndLoadProfile(uid);
    const pets = await loadUserPets(uid);
    const trimmedPetId = String(petId ?? '').trim();
    const pet = trimmedPetId
      ? resolveUserPet(pets, trimmedPetId)
      : (pets.find((p) => p.is_active) || pets[0]);
    if (!pet) return { success: false, status: 200, error: 'PET_NOT_FOUND', message: trimmedPetId ? `Không tìm thấy Linh Thú khớp \`${trimmedPetId}\`.` : 'Không tìm thấy Linh Thú.' };

    // locked_pet_wallet_lt is STRICTLY non-withdrawable — NEVER touches it
    const walletLt = Number(pet.wallet_lt || 0);
    if (walletLt < amt) {
      const locked = Number(profile.locked_pet_wallet_lt || 0);
      return {
        success: false,
        status: 200,
        error: locked > 0 ? 'LOCKED_WALLET_NON_WITHDRAWABLE' : 'INSUFFICIENT_PET_WALLET',
        message: locked > 0
          ? `Quỹ tiêu vặt sự kiện (**${locked.toLocaleString('vi-VN')} LT**) chỉ dùng cho Linh Thú đi dạo phố, KHÔNG thể rút về ví chính! Ví cá nhân của bé chỉ có **${walletLt.toLocaleString('vi-VN')} LT**.`
          : `Ví riêng của bé chỉ có **${walletLt.toLocaleString('vi-VN')} LT**, không đủ để rút **${amt.toLocaleString('vi-VN')} LT**!`,
      };
    }

    const lastDepMs = pet.last_deposit_at ? new Date(pet.last_deposit_at).getTime() : 0;
    const inGraceWindow = lastDepMs > 0 && (now.getTime() - lastDepMs) <= GRACE_WITHDRAW_MS;
    const graceFreeLt = Math.max(0, Number(pet.grace_free_lt ?? 0));
    const isGraceFree = inGraceWindow && graceFreeLt >= amt;
    if (inGraceWindow && !isGraceFree && !options.bypass24hDelay) {
      return {
        success: false,
        status: 200,
        error: 'GRACE_FREE_LIMIT_EXCEEDED',
        grace_free_lt: graceFreeLt,
        message: `Trong 10 phút hoàn miễn phí chỉ rút tối đa số vừa nạp (**${graceFreeLt.toLocaleString('vi-VN')} LT**)! Phần số dư cũ cần chờ đủ **24 giờ** và áp dụng quy tắc rút khẩn (-5% thuế).`,
      };
    }
    const mode = isGraceFree ? 'withdraw_free' : 'withdraw_emergency';

    if (!isGraceFree) {
      if (lastDepMs > 0 && (now.getTime() - lastDepMs) < EMERGENCY_DEPOSIT_DELAY_MS && !options.bypass24hDelay) {
        const remHrs = Math.ceil((EMERGENCY_DEPOSIT_DELAY_MS - (now.getTime() - lastDepMs)) / HOUR_MS);
        return {
          success: false,
          status: 200,
          error: 'EMERGENCY_WITHDRAW_24H_DELAY',
          remaining_hours: remHrs,
          message: `Đã qua 10 phút hoàn miễn phí. Rút khẩn cấp yêu cầu chờ đủ **24 giờ** sau lần nạp gần nhất *(còn ${remHrs} giờ)*!`,
        };
      }
      const lastWdMs = pet.last_withdraw_at ? new Date(pet.last_withdraw_at).getTime() : 0;
      if (lastWdMs > 0 && (now.getTime() - lastWdMs) < EMERGENCY_WEEKLY_COOLDOWN_MS) {
        const remDays = Math.ceil((EMERGENCY_WEEKLY_COOLDOWN_MS - (now.getTime() - lastWdMs)) / DAY_MS);
        return {
          success: false,
          status: 200,
          error: 'EMERGENCY_WITHDRAW_WEEKLY_LIMIT',
          remaining_days: remDays,
          message: `Mỗi Linh Thú chỉ được rút khẩn tối đa **1 lần/tuần** *(còn ${remDays} ngày)*!`,
        };
      }
      const budget = computePetDailyBudget(pet, null, getShopCfgSafe());
      if (walletLt - amt < budget.min) {
        return {
          success: false,
          status: 200,
          error: 'KEEP_MIN_ALLOWANCE',
          required_min_lt: budget.min,
          message: `Rút khẩn cấp bắt buộc phải giữ lại trong ví bé tối thiểu **1 ngày tiêu vặt (${budget.min.toLocaleString('vi-VN')} LT)**!`,
        };
      }
    }

    if (!supabase) {
      const fee = mode === 'withdraw_emergency' ? Math.min(amt, Math.max(1, Math.floor(amt * 0.05))) : 0;
      const net = amt - fee;
      pet.wallet_lt = walletLt - amt;
      user.linh_thach = Number(user.linh_thach || 0) + net;
      if (mode === 'withdraw_free') {
        pet.grace_free_lt = Math.max(0, graceFreeLt - amt);
      } else {
        pet.grace_free_lt = Math.min(graceFreeLt, pet.wallet_lt);
        pet.last_withdraw_at = now.toISOString();
      }
      await invalidateDungeonCacheSafe(uid);
      return {
        success: true,
        status: 200,
        mode,
        amount_lt: amt,
        fee_lt: fee,
        net_lt: net,
        pet_wallet_lt: pet.wallet_lt,
        grace_free_lt: pet.grace_free_lt,
        locked_pet_wallet_lt: Number(profile.locked_pet_wallet_lt || 0),
        user_linh_thach: user.linh_thach,
        message: `${em('pet_wallet_pouch', em('su_linhthach'))} Rút ${isGraceFree ? 'nhầm miễn phí' : 'khẩn cấp (-5% thuế)'} thành công **+${net.toLocaleString('vi-VN')} LT** về ví chính *(phí: ${fee.toLocaleString('vi-VN')} LT)*.`,
      };
    }

    const { data: rpcRes, error: rpcErr } = await supabase.rpc('rpc_quanli_deposit_pet_wallet', {
      p_user_id: uid,
      p_pet_id: Number(pet.pet_id),
      p_amount_lt: amt,
      p_mode: mode,
    });
    if (rpcErr || !rpcRes?.ok) {
      return { success: false, status: 200, error: rpcRes?.error || 'WITHDRAW_FAILED', message: 'Không thể rút ví tiêu vặt.' };
    }
    await invalidateDungeonCacheSafe(uid);
    return {
      success: true,
      status: 200,
      mode,
      amount_lt: Number(rpcRes.amount_lt || amt),
      fee_lt: Number(rpcRes.fee_lt || 0),
      net_lt: Number(rpcRes.net_lt || amt),
      pet_wallet_lt: Number(rpcRes.pet_wallet_lt || 0),
      grace_free_lt: Number(rpcRes.grace_free_lt ?? 0),
      locked_pet_wallet_lt: Number(profile.locked_pet_wallet_lt || 0),
      user_linh_thach: Number(rpcRes.user_linh_thach || 0),
      message: `${em('pet_wallet_pouch', em('su_linhthach'))} Rút ${isGraceFree ? 'nhầm miễn phí' : 'khẩn cấp (-5% thuế)'} thành công **+${Number(rpcRes.net_lt || amt).toLocaleString('vi-VN')} LT** về ví chính *(phí: ${Number(rpcRes.fee_lt || 0).toLocaleString('vi-VN')} LT)*.`,
    };
  });
}

export async function emergencyReliefDiscontent(userId, petId = null, options = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) return { success: false, status: 200, error: 'INVALID_USER_ID', message: 'ID không hợp lệ.' };

  return withQuanliLock(uid, async () => {
    const user = await loadUserRow(uid);
    if (!user) return { success: false, status: 200, error: 'USER_NOT_FOUND', message: 'Không tìm thấy hồ sơ.' };
    const profile = await ensureAndLoadProfile(uid);
    const pets = await loadUserPets(uid);
    const trimmedPetId = String(petId ?? '').trim();
    const pet = trimmedPetId
      ? resolveUserPet(pets, trimmedPetId)
      : (pets.find((p) => p.is_active) || pets[0]);
    if (!pet) return { success: false, status: 200, error: 'PET_NOT_FOUND', message: trimmedPetId ? `Không tìm thấy Linh Thú khớp \`${trimmedPetId}\`.` : 'Không tìm thấy Linh Thú.' };

    const curDiscontent = Math.min(100, Math.max(0, Number(pet.discontent || 0)));
    if (curDiscontent <= 65) {
      return { success: false, status: 200, error: 'NO_RELIEF_NEEDED', message: `Độ Khó Chịu của **${pet.pet_name}** hiện là \`${curDiscontent}%\` (<= 65%), chưa cần Bồi Thường Khẩn.` };
    }

    const budget = getEffectiveBudgetWithPeakGuard(pet, profile, getQuanliVnDateKey(options.now || new Date()));
    const reliefCost = budget.min;
    if (Number(user.linh_thach || 0) < reliefCost) {
      return {
        success: false,
        status: 200,
        error: 'INSUFFICIENT_LT',
        required_lt: reliefCost,
        message: `Bồi Thường Khẩn cho **${pet.pet_name}** cần **${reliefCost.toLocaleString('vi-VN')} LT** *(1x ngân sách ngày tối thiểu)*!`,
      };
    }

    const nextDiscontent = curDiscontent >= 100 ? 65 : Math.min(65, Math.max(0, curDiscontent - 35));
    const nextBal = Number(user.linh_thach || 0) - reliefCost;
    const nowIso = (options.now instanceof Date ? options.now : new Date()).toISOString();

    if (!supabase) {
      user.linh_thach = nextBal;
      pet.discontent = nextDiscontent;
    } else {
      const ltRes = await adjustUserLinhThachAtomic(uid, -reliefCost);
      if (!ltRes.ok) return { success: false, status: 200, error: 'RELIEF_FAILED', message: 'Không thể trừ Linh Thạch khi bồi thường khẩn.' };
      const { error: pErr } = await supabase.from('user_pets').update({ discontent: nextDiscontent }).eq('pet_id', pet.pet_id);
      if (pErr) {
        await adjustUserLinhThachAtomic(uid, reliefCost).catch(() => {});
        return { success: false, status: 200, error: 'RELIEF_FAILED', message: 'Không thể cập nhật Độ Khó Chịu.' };
      }
      pet.discontent = nextDiscontent;
    }
    await invalidateDungeonCacheSafe(uid);

    return {
      success: true,
      status: 200,
      pet_id: pet.pet_id,
      cost_lt: reliefCost,
      old_discontent: curDiscontent,
      new_discontent: nextDiscontent,
      user_linh_thach: nextBal,
      message: `${em('pet_wallet_pouch', em('su_sparkle'))} Đã Bồi Thường Khẩn **-${reliefCost.toLocaleString('vi-VN')} LT**! Độ Khó Chịu của **${pet.pet_name}** hạ ngay từ \`${curDiscontent}%\` -> \`${nextDiscontent}%\` (được phép xuất chiến lại!).`,
    };
  });
}

export function getEffectiveBudgetWithPeakGuard(pet, profile, dateKey) {
  const cfg = getShopCfgSafe();
  const baseBudget = computePetDailyBudget(pet, null, cfg);
  if (!profile || profile.peak_active_date !== dateKey || !profile.peak_active_rarity_key) {
    return baseBudget;
  }
  const curRank = BUDGET_TIER_RANK[baseBudget.tier_key] || 1;
  const peakRank = BUDGET_TIER_RANK[profile.peak_active_rarity_key] || 1;
  if (peakRank <= curRank) return baseBudget;

  // Peak rarity swap guard: enforce the higher tier's min/max floor
  const peakKey = String(profile.peak_active_rarity_key || 'common');
  const peakBaseRarity = ['common', 'rare', 'epic', 'mythic', 'hon_nguyen'].includes(peakKey) ? peakKey : 'mythic';
  const petMeta = pet?.pet_type ? (PET_BY_TYPE[pet.pet_type] || {}) : {};
  const syntheticPeakPet = {
    pet_type: pet?.pet_type,
    rarity_key: peakBaseRarity,
    is_unique: peakKey === 'unique_supreme',
    is_evolved: peakKey === 'evolved_supreme',
    is_hon_nguyen: peakKey === 'hon_nguyen',
    hon_nguyen_at: peakKey === 'hon_nguyen' ? '2026-01-01' : null,
    is_kemonomimi: Boolean(pet?.is_kemonomimi ?? petMeta.is_kemonomimi),
    is_elf: Boolean(pet?.is_elf ?? petMeta.is_elf),
    is_angel: Boolean(pet?.is_angel ?? petMeta.is_angel),
    is_vampire: Boolean(pet?.is_vampire ?? petMeta.is_vampire),
    base_power: Number(pet?.base_power || pet?.power_score || 0),
    power_score: Number(pet?.power_score || pet?.base_power || 0),
  };
  const peakBudget = computePetDailyBudget(syntheticPeakPet, null, cfg);
  return {
    ...baseBudget,
    min: Math.max(baseBudget.min, peakBudget.min),
    max: Math.max(baseBudget.max, peakBudget.max),
    target: Math.max(baseBudget.target, peakBudget.target),
    spoiled_threshold: Math.max(baseBudget.spoiled_threshold, peakBudget.spoiled_threshold),
    peak_guarded: true,
    peak_rarity_key: profile.peak_active_rarity_key,
  };
}

async function updatePeakActiveRarityForDate(uid, profile, pet, dateKey) {
  if (!pet || !profile) return profile;
  const tierKey = resolvePetBudgetTierKey(pet);
  const curRank = BUDGET_TIER_RANK[tierKey] || 1;
  const prevRank = profile.peak_active_date === dateKey
    ? (BUDGET_TIER_RANK[profile.peak_active_rarity_key] || 0)
    : 0;
  if (profile.peak_active_date !== dateKey || curRank > prevRank) {
    const patch = {
      peak_active_pet_id: Number(pet.pet_id),
      peak_active_rarity_key: curRank >= prevRank ? tierKey : profile.peak_active_rarity_key,
      peak_active_date: dateKey,
    };
    await updateProfileFields(uid, patch);
    Object.assign(profile, patch);
  }
  return profile;
}

function rollSouvenirItem(seedStr) {
  const totalW = QUANLI_SOUVENIRS.reduce((acc, s) => acc + s.weight, 0);
  let cursor = deterministicFloat(seedStr) * totalW;
  for (const s of QUANLI_SOUVENIRS) {
    cursor -= s.weight;
    if (cursor <= 0) return s;
  }
  return QUANLI_SOUVENIRS[0];
}

function listVnDateKeysBetween(startDate, endDate, maxDays = 14) {
  const keys = [];
  const startKey = getQuanliVnDateKey(startDate);
  const endKey = getQuanliVnDateKey(endDate);
  if (startKey >= endKey) return keys;
  const [sy, sm, sd] = startKey.split('-').map(Number);
  const [ey, emM, ed] = endKey.split('-').map(Number);
  let curMs = Date.UTC(sy, sm - 1, sd);
  const endMs = Date.UTC(ey, emM - 1, ed);
  while (curMs < endMs && keys.length < maxDays) {
    const d = new Date(curMs);
    keys.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`);
    curMs += DAY_MS;
  }
  return keys;
}

async function pickRealVipTargetShop(uid, userRow, activePet, seasonId) {
  const taste = PET_TASTE_BY_TYPE[activePet?.pet_type];
  const candidateShopTypes = taste?.favorite_shops?.length ? taste.favorite_shops : ['milk_tea'];
  const pickedType = candidateShopTypes[0];

  let targetShop = null;
  let socialTag = null;
  let tipMult = 1.0;

  if (!supabase) {
    // Never allow self-visit: visitorUserId !== shopOwnerId
    for (const [ownerId, sList] of memQuanliStore.shops.entries()) {
      if (String(ownerId) === String(uid)) continue;
      for (const s of sList) {
        if (!targetShop || candidateShopTypes.includes(s.shop_type)) {
          const ownerIsSpouse = userRow?.marry_user_id && String(userRow.marry_user_id) === String(ownerId);
          const ownerUser = memQuanliStore.users.get(String(ownerId));
          const ownerSameClan = userRow?.clan_id && ownerUser?.clan_id === userRow.clan_id;
          if (ownerIsSpouse) {
            targetShop = s;
            socialTag = 'marry';
            tipMult = 1.2;
            break;
          }
          if (ownerSameClan && socialTag !== 'marry') {
            targetShop = s;
            socialTag = 'clan';
          } else if (!targetShop) {
            targetShop = s;
          }
        }
      }
      if (socialTag === 'marry') break;
    }
  } else {
    // Check spouse shops first (x4 weight +20% tip)
    if (userRow?.marry_user_id && String(userRow.marry_user_id) !== String(uid)) {
      const { data: spShops } = await supabase
        .from('user_shops')
        .select('*')
        .eq('user_id', String(userRow.marry_user_id))
        .limit(4);
      if (spShops?.length) {
        targetShop = spShops.find((s) => candidateShopTypes.includes(s.shop_type)) || spShops[0];
        socialTag = 'marry';
        tipMult = 1.2;
      }
    }
    if (!targetShop) {
      const { data: pubShops } = await supabase
        .from('user_shops')
        .select('*')
        .neq('user_id', uid)
        .in('shop_type', candidateShopTypes)
        .limit(6);
      if (pubShops?.length) {
        targetShop = pubShops[0];
      }
    }
  }

  return {
    shopType: targetShop?.shop_type || pickedType,
    shopOwnerId: targetShop?.user_id || null,
    socialTag,
    tipMult,
    seasonId,
  };
}

/**
 * Settle chi tiêu, ví khóa, độ khó chịu, auto-allowance, Daily Spoiled Bonus & quà mang về cho Pet Chính.
 */
export async function settleActivePetShoppingAndDiscontent(userId, options = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) return null;

  const runSettle = async () => {
    const now = options.now instanceof Date ? options.now : new Date();
    const [user, profile, pets] = await Promise.all([
      options.user !== undefined ? options.user : loadUserRow(uid),
      options.profile || ensureAndLoadProfile(uid),
      options.pets || loadUserPets(uid),
    ]);
    if (!user) return null;
    const pet = options.targetPetId
      ? pets.find((p) => Number(p.pet_id) === Number(options.targetPetId)) || null
      : (pets.find((p) => p.is_active) || null);
    if (!pet) return null;

    const todayKey = getQuanliVnDateKey(now);
    await updatePeakActiveRarityForDate(uid, profile, pet, todayKey);

    const hadNullClock = !pet.last_shopping_settled_at;
    const lastSettledDate = pet.last_shopping_settled_at ? new Date(pet.last_shopping_settled_at) : now;
    const dayKeysToSettle = Array.isArray(options.forceDayKeys)
      ? options.forceDayKeys
      : listVnDateKeysBetween(lastSettledDate, now);

    const isFrozen = isActivePetFrozenFromDiscontent(pet, profile);
    if (isFrozen) {
      if (hadNullClock || dayKeysToSettle.length > 0 || options.forceAdvanceFrozen) {
        const nowIso = now.toISOString();
        if (!supabase) {
          pet.last_shopping_settled_at = nowIso;
        } else {
          const { error: frozenClockErr } = await supabase
            .from('user_pets')
            .update({ last_shopping_settled_at: nowIso })
            .eq('pet_id', pet.pet_id);
          if (frozenClockErr) throw frozenClockErr;
          pet.last_shopping_settled_at = nowIso;
        }
      }
      return {
        settled: false,
        frozen: true,
        pet_id: pet.pet_id,
        discontent: Number(pet.discontent || 0),
        days_settled: 0,
      };
    }

    if (dayKeysToSettle.length === 0) {
      if (hadNullClock) {
        const nowIso = now.toISOString();
        if (!supabase) {
          pet.last_shopping_settled_at = nowIso;
        } else {
          await supabase.from('user_pets').update({ last_shopping_settled_at: nowIso }).eq('pet_id', pet.pet_id);
          pet.last_shopping_settled_at = nowIso;
        }
      }
      return {
        settled: false,
        frozen: false,
        pet_id: pet.pet_id,
        discontent: Number(pet.discontent || 0),
        days_settled: 0,
      };
    }

    const shopCfg = getShopCfgSafe();
    const dailyGain = Math.max(1, Number(shopCfg.discontentDailyGain ?? 34));
    const currentHourEpoch = getVnHourEpoch(now);
    const season = getCurrentQuanliSeason(now, shopCfg.seasonOverride);

    let settledDays = 0;
    let totalSpentAll = 0;
    let totalCashbackAll = 0;
    let lastSummary = pet.last_shop_summary || {};
    const grantedSouvenirs = [];

    for (const dayKey of dayKeysToSettle) {
      const budget = getEffectiveBudgetWithPeakGuard(pet, profile, dayKey);
      const mode = String(pet.auto_allowance_mode || 'off');

      // 1. Auto-allowance top-up before pet leaves for street
      if (mode !== 'off' && pet.auto_allowance_last_date !== dayKey) {
        const desiredFund = mode === 'max' ? budget.max : mode === 'cp' ? budget.target : budget.min;
        const currentTotalSpendable = Number(profile.locked_pet_wallet_lt || 0) + Number(pet.wallet_lt || 0);
        const topUpNeed = Math.max(0, desiredFund - currentTotalSpendable);
        let userLt = Number(user.linh_thach || 0);
        if (supabase && topUpNeed > 0) {
          const freshUser = await loadUserRow(uid);
          if (freshUser && freshUser.linh_thach !== undefined && freshUser.linh_thach !== null) {
            userLt = Number(freshUser.linh_thach || 0);
            user.linh_thach = userLt;
          }
        }
        let topUpAmt = Math.min(topUpNeed, Math.max(0, userLt));
        let appliedTopUp = 0;
        if (topUpAmt > 0) {
          if (supabase) {
            let debitRes = await adjustUserLinhThachAtomic(uid, -topUpAmt, { client: supabase });
            if (!debitRes?.ok && debitRes?.error === 'INSUFFICIENT_LT' && Number(debitRes?.newBalance || 0) > 0) {
              const retryAmt = Math.min(topUpNeed, Math.max(0, Number(debitRes.newBalance)));
              if (retryAmt > 0) {
                topUpAmt = retryAmt;
                debitRes = await adjustUserLinhThachAtomic(uid, -topUpAmt, { client: supabase });
              }
            }
            if (debitRes?.ok) {
              const nextPetWallet = Number(pet.wallet_lt || 0) + topUpAmt;
              const { error: petUpdErr } = await supabase
                .from('user_pets')
                .update({
                  wallet_lt: nextPetWallet,
                  auto_allowance_last_date: dayKey,
                })
                .eq('pet_id', pet.pet_id);
              if (petUpdErr) {
                await adjustUserLinhThachAtomic(uid, topUpAmt, { client: supabase }).catch(() => {});
              } else {
                user.linh_thach = Number(debitRes.newBalance ?? Math.max(0, userLt - topUpAmt));
                pet.wallet_lt = nextPetWallet;
                pet.auto_allowance_last_date = dayKey;
                appliedTopUp = topUpAmt;
              }
            } else {
              if (debitRes?.newBalance !== null && debitRes?.newBalance !== undefined) {
                user.linh_thach = Number(debitRes.newBalance);
              }
              await supabase.from('user_pets').update({ auto_allowance_last_date: dayKey }).eq('pet_id', pet.pet_id);
              pet.auto_allowance_last_date = dayKey;
            }
          } else {
            user.linh_thach = userLt - topUpAmt;
            pet.wallet_lt = Number(pet.wallet_lt || 0) + topUpAmt;
            pet.auto_allowance_last_date = dayKey;
            appliedTopUp = topUpAmt;
          }
          if (appliedTopUp > 0) {
            // Non-soft-lock quest tracking hook (Tier B #5)
            if (!supabase) {
              memQuanliStore.questCalls.push({ userId: uid, dayKey, quanliDelta: 1, topUpAmt: appliedTopUp });
            }
            const autoTracker = typeof options?.trackQuestActivity === 'function'
              ? options.trackQuestActivity
              : questActivityTracker;
            if (autoTracker !== trackQuestActivity || Boolean(supabase) || __getQuestTestState(uid) !== null) {
              try {
                await autoTracker(uid, { quanliDelta: 1, now });
              } catch {}
            }
          }
        } else if (supabase) {
          await supabase.from('user_pets').update({ auto_allowance_last_date: dayKey }).eq('pet_id', pet.pet_id);
          pet.auto_allowance_last_date = dayKey;
        } else {
          pet.auto_allowance_last_date = dayKey;
        }
      }

      // 2. Spend priority: locked_pet_wallet_lt ALWAYS before user_pets.wallet_lt
      const curLocked = Number(profile.locked_pet_wallet_lt || 0);
      const curWallet = Number(pet.wallet_lt || 0);
      const spendCap = mode === 'min'
        ? Math.min(budget.min, curLocked + curWallet)
        : Math.min(budget.max, curLocked + curWallet);

      const spendLocked = Math.min(curLocked, spendCap);
      const spendWallet = Math.max(0, spendCap - spendLocked);
      const paidTotal = spendLocked + spendWallet;

      // 3. Discontent transitions
      let nextDiscontent = Number(pet.discontent || 0);
      if (paidTotal >= budget.max) {
        nextDiscontent = Math.max(0, nextDiscontent - 35);
      } else if (paidTotal >= budget.min) {
        nextDiscontent = Math.max(0, nextDiscontent - 20);
      } else if (paidTotal <= 0) {
        nextDiscontent = Math.min(100, nextDiscontent + dailyGain);
      } else {
        const deficitRatio = Math.max(0, Math.min(1, (budget.min - paidTotal) / Math.max(1, budget.min)));
        const gain = Math.max(5, Math.ceil(dailyGain * deficitRatio));
        nextDiscontent = Math.min(100, nextDiscontent + gain);
      }

      // Newbie shield (<Lv.15 or common caps at 50%)
      const resD = resolveEffectiveDiscontent(nextDiscontent, pet, user.level);
      nextDiscontent = resD.effectiveDiscontent;

      // 4. Daily Spoiled Bonus (paid > min -> +300..+600 bond once/day/account & 12%..20% cashback capped at 20% * max)
      let bondDelta = 0;
      let cashbackLt = 0;
      let souvenirPayload = null;
      if (paidTotal > budget.min) {
        const spoilRatio = budget.max > budget.min
          ? Math.min(1, Math.max(0, (paidTotal - budget.min) / (budget.max - budget.min)))
          : 1;
        if (profile.last_quanli_bond_date !== dayKey) {
          bondDelta = Math.round(300 + 300 * spoilRatio);
          profile.last_quanli_bond_date = dayKey;
        }
        const cashbackRate = 0.12 + 0.08 * spoilRatio;
        const maxCashbackCap = Math.floor(budget.max * 0.2);
        cashbackLt = Math.min(maxCashbackCap, Math.floor(paidTotal * cashbackRate));

        // Roll Non-P2W Souvenir when paid >= max (once per day)
        if (paidTotal >= budget.max) {
          const souv = rollSouvenirItem(`souvenir:${uid}:${pet.pet_id}:${dayKey}`);
          grantedSouvenirs.push(souv);
          if (souv.effect_kind === 'exp_buff') {
            souvenirPayload = {
              id: souv.id,
              name: souv.name,
              exp_pct: souv.exp_pct,
              granted_at: now.toISOString(),
              expires_at: new Date(now.getTime() + souv.duration_hours * HOUR_MS).toISOString(),
            };
          } else if (souv.effect_kind === 'job_explorer_boost' || souv.effect_kind === 'vein_fatigue_reduce') {
            souvenirPayload = {
              id: souv.id,
              name: souv.name,
              discount_pct: souv.discount_pct || 0,
              fatigue_reduce_pct: souv.fatigue_reduce_pct || 0,
              uses_left: 1,
              granted_at: now.toISOString(),
              expires_at: new Date(now.getTime() + souv.duration_hours * HOUR_MS).toISOString(),
            };
          } else if (souv.effect_kind === 'instant_essence_stone') {
            const essGain = deterministicInt(`souv_ess:${uid}:${dayKey}`, souv.essence_min, souv.essence_max);
            if (supabase) {
              const essRes = await adjustUserFarmEssenceAtomic(uid, essGain, { client: supabase });
              if (essRes?.ok && essRes.newBalance !== null && essRes.newBalance !== undefined) {
                user.farm_essence = Number(essRes.newBalance);
              }
            } else {
              user.farm_essence = Number(user.farm_essence || 0) + essGain;
            }
          } else if (souv.effect_kind === 'bond_and_clan_exp') {
            bondDelta += Number(souv.bond_bonus || 60);
            if (user.clan_id && supabase) {
              const { data: clanRow } = await supabase.from('clans').select('total_exp').eq('clan_id', user.clan_id).maybeSingle();
              if (clanRow) {
                await supabase.from('clans').update({ total_exp: Number(clanRow.total_exp || 0) + Number(souv.clan_exp || 150) }).eq('clan_id', user.clan_id);
              }
            } else if (user.clan_id && memQuanliStore.clans.has(String(user.clan_id))) {
              const c = memQuanliStore.clans.get(String(user.clan_id));
              c.total_exp = Number(c.total_exp || 0) + Number(souv.clan_exp || 150);
            }
          }
        }
      }

      // 5. Real VIP Hybrid Pool visit & Social hooks (/marry & /giatoc)
      const vipDest = await pickRealVipTargetShop(uid, user, pet, season.season_id);
      let poolVipEntry = {};
      if (paidTotal > 0) {
        poolVipEntry = {
          visitor_user_id: uid,
          pet_type: pet.pet_type,
          pet_name: pet.pet_name,
          spent_lt: paidTotal,
          social_tag: vipDest.socialTag,
          day_key: dayKey,
        };
        if (user.clan_id) {
          const treasuryCut = Math.max(1, Math.floor(paidTotal * 0.05));
          if (!supabase) {
            const c = memQuanliStore.clans.get(String(user.clan_id));
            if (c) c.clan_treasury = Number(c.clan_treasury || 0) + treasuryCut;
            memQuanliStore.clanWarCalls.push({ clanId: user.clan_id, points: 10 });
          } else {
            const { data: clanRow } = await supabase.from('clans').select('clan_treasury').eq('clan_id', user.clan_id).maybeSingle();
            if (clanRow) {
              await supabase.from('clans').update({ clan_treasury: Number(clanRow.clan_treasury || 0) + treasuryCut }).eq('clan_id', user.clan_id);
            }
            await recordClanWarScore(user.clan_id, 10).catch(() => {});
          }
        }
      }

      const settledTimestamp = new Date(now.getTime() - (dayKeysToSettle.length - 1 - settledDays) * 1000).toISOString();
      const summaryJson = {
        date: dayKey,
        shop_type: vipDest.shopType,
        shop_name: V20_SHOP_BY_ID[vipDest.shopType]?.name || vipDest.shopType,
        spent_locked: spendLocked,
        spent_wallet: spendWallet,
        spent_total: paidTotal,
        cashback_lt: cashbackLt,
        bond_delta: bondDelta,
        discontent_after: nextDiscontent,
        souvenir: grantedSouvenirs[grantedSouvenirs.length - 1]?.id || null,
        social_tag: vipDest.socialTag,
      };

      const validExistingBuffs = (Array.isArray(pet.active_souvenir_buffs) ? pet.active_souvenir_buffs : [])
        .filter((b) => (!b.expires_at || new Date(b.expires_at).getTime() > now.getTime()) && (b.uses_left === undefined || b.uses_left > 0));
      const nextSouvenirArr = souvenirPayload ? [...validExistingBuffs, souvenirPayload] : validExistingBuffs;

      if (!supabase) {
        user.linh_thach = Number(user.linh_thach || 0) + cashbackLt;
        profile.locked_pet_wallet_lt = Math.max(0, curLocked - spendLocked);
        pet.wallet_lt = Math.max(0, curWallet - spendWallet);
        pet.grace_free_lt = Math.min(Number(pet.grace_free_lt || 0), pet.wallet_lt);
        pet.discontent = nextDiscontent;
        pet.total_spent_lt = Number(pet.total_spent_lt || 0) + paidTotal;
        pet.last_shopping_settled_at = settledTimestamp;
        pet.last_shop_summary = summaryJson;
        pet.daily_shop_bond_date = bondDelta > 0 ? todayKey : pet.daily_shop_bond_date;
        pet.daily_shop_bond_pts = bondDelta > 0 ? bondDelta : pet.daily_shop_bond_pts;
        pet.affection_points = Math.min(12000, Number(pet.affection_points || 0) + bondDelta);
        pet.active_souvenir_buffs = nextSouvenirArr;
        if (paidTotal > 0) {
          const pk = `${currentHourEpoch}:${vipDest.shopType}`;
          const existingPool = memQuanliStore.pools.get(pk) || {
            hour_epoch: currentHourEpoch,
            shop_type: vipDest.shopType,
            real_pet_visits: 0,
            real_pet_spend_lt: 0,
            active_shop_count: 1,
            top_vip_visitors: [],
          };
          existingPool.real_pet_visits += 1;
          existingPool.real_pet_spend_lt += paidTotal;
          existingPool.top_vip_visitors = [poolVipEntry, ...(existingPool.top_vip_visitors || [])].slice(0, 12);
          memQuanliStore.pools.set(pk, existingPool);
        }
      } else {
        const { data: rpcRes, error: rpcErr } = await supabase.rpc('rpc_quanli_settle_pet_shopping', {
          p_user_id: uid,
          p_pet_id: Number(pet.pet_id),
          p_spend_locked: spendLocked,
          p_spend_wallet: spendWallet,
          p_cashback_lt: cashbackLt,
          p_bond_delta: bondDelta,
          p_bond_date: bondDelta > 0 ? todayKey : null,
          p_new_discontent: nextDiscontent,
          p_settled_at: settledTimestamp,
          p_summary_json: summaryJson,
          p_souvenir_json: nextSouvenirArr,
          p_pool_hour: paidTotal > 0 ? currentHourEpoch : null,
          p_pool_shop_type: paidTotal > 0 ? vipDest.shopType : null,
          p_pool_vip_entry: paidTotal > 0 ? poolVipEntry : null,
        });
        if (rpcErr || !rpcRes?.ok) {
          throw new Error(`rpc_quanli_settle_pet_shopping failed: ${rpcErr?.message || rpcRes?.error || 'UNKNOWN'}`);
        }
        user.linh_thach = Number(rpcRes.user_linh_thach ?? user.linh_thach);
        profile.locked_pet_wallet_lt = Number(rpcRes.locked_pet_wallet_lt ?? profile.locked_pet_wallet_lt);
        pet.wallet_lt = Number(rpcRes.pet_wallet_lt ?? pet.wallet_lt);
        pet.discontent = Number(rpcRes.discontent ?? nextDiscontent);
        pet.affection_points = Number(rpcRes.affection_points ?? pet.affection_points);
        pet.last_shopping_settled_at = rpcRes.last_shopping_settled_at || settledTimestamp;
        pet.last_shop_summary = summaryJson;
        pet.active_souvenir_buffs = rpcRes.active_souvenir_buffs || nextSouvenirArr;
        if (bondDelta > 0) {
          await updateProfileFields(uid, { last_quanli_bond_date: profile.last_quanli_bond_date });
        }
      }

      settledDays += 1;
      totalSpentAll += paidTotal;
      totalCashbackAll += cashbackLt;
      lastSummary = summaryJson;
    }

    await invalidateDungeonCacheSafe(uid);
    return {
      settled: true,
      frozen: false,
      pet_id: pet.pet_id,
      days_settled: settledDays,
      spent_lt: totalSpentAll,
      cashback_lt: totalCashbackAll,
      discontent: Number(pet.discontent || 0),
      wallet_lt: Number(pet.wallet_lt || 0),
      locked_pet_wallet_lt: Number(profile.locked_pet_wallet_lt || 0),
      souvenirs: grantedSouvenirs,
      last_summary: lastSummary,
    };
  };

  return options.skipLock ? runSettle() : withQuanliLock(uid, runSettle);
}

/**
 * Bench Decay (-5%/giờ) cho pet không xuất trận khi lắp lại làm Pet Chính (Hook #11).
 */
export async function settleInactivePetBenchDecay(userId, petRow, now = new Date()) {
  const uid = sanitizeUserId(userId);
  if (!uid || !petRow) return petRow;
  const curDiscontent = Math.max(0, Number(petRow.discontent || 0));
  if (curDiscontent <= 0) {
    if (!petRow.last_shopping_settled_at) {
      petRow.last_shopping_settled_at = now.toISOString();
      if (supabase) {
        await supabase.from('user_pets').update({ last_shopping_settled_at: petRow.last_shopping_settled_at }).eq('pet_id', petRow.pet_id);
      }
    }
    return petRow;
  }

  const profile = await ensureAndLoadProfile(uid);
  if (profile?.vacation_mode || String(petRow.status || 'ready') !== 'ready') {
    return petRow;
  }

  const lastMs = petRow.last_shopping_settled_at ? new Date(petRow.last_shopping_settled_at).getTime() : now.getTime();
  const elapsedHours = Math.max(0, Math.floor((now.getTime() - lastMs) / HOUR_MS));
  if (elapsedHours <= 0) return petRow;

  const decay = elapsedHours * BENCH_DECAY_PCT_PER_HOUR;
  const nextDiscontent = Math.max(0, curDiscontent - decay);
  const nowIso = now.toISOString();

  if (!supabase) {
    petRow.discontent = nextDiscontent;
    petRow.last_shopping_settled_at = nowIso;
  } else {
    await supabase
      .from('user_pets')
      .update({ discontent: nextDiscontent, last_shopping_settled_at: nowIso })
      .eq('pet_id', petRow.pet_id);
    petRow.discontent = nextDiscontent;
    petRow.last_shopping_settled_at = nowIso;
  }
  return petRow;
}

/**
 * Gọi ở 3 đường đổi pet (setActivePet / switchLoadout / saveExplorerLoadout) & nâng cấp/tiến hóa (#2).
 */
export async function onActivePetOrPowerChanged(userId, options = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) return null;
  const now = options.now instanceof Date ? options.now : new Date();
  const dateKey = getQuanliVnDateKey(now);

  const exec = async () => {
    await settleUserShopsLazy(uid, now, { persist: true });
    if (options.newActivePetId) {
      await unassignPetFromStaffIfNeeded(uid, options.newActivePetId);
    }
    if (!options.skipOutgoingSettle) {
      await settleActivePetShoppingAndDiscontent(uid, {
        now,
        skipLock: true,
        targetPetId: options.previousActivePetId || null,
      });
    }
    const profile = await ensureAndLoadProfile(uid);
    const pets = await loadUserPets(uid);
    const active = (options.newActivePetId ? pets.find((p) => Number(p.pet_id) === Number(options.newActivePetId)) : null)
      || pets.find((p) => p.is_active)
      || null;
    if (active) {
      await settleInactivePetBenchDecay(uid, active, now);
      await updatePeakActiveRarityForDate(uid, profile, active, dateKey);
    }
    await invalidateDungeonCacheSafe(uid);
    return active;
  };

  return options.skipLock ? exec() : withQuanliLock(uid, exec);
}

/**
 * Hoàn ví tiêu vặt riêng (wallet_lt, TUYỆT ĐỐI KHÔNG hoàn locked_pet_wallet_lt) về users.linh_thach
 * trước khi xóa pet khi chết (/explorer), phân rã (/dismantle), hoặc hiến tế tiến hóa (#6).
 */
export async function refundPetWalletBeforeDelete(userId, petOrId, options = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid || !petOrId) return { refunded_lt: 0 };

  let petRow = typeof petOrId === 'object' ? petOrId : null;
  const petId = Number(typeof petOrId === 'object' ? petOrId.pet_id : petOrId);
  if (!petId) return { refunded_lt: 0 };

  const exec = async () => {
    if (!supabase) {
      const user = memQuanliStore.users.get(uid);
      const pets = memQuanliStore.pets.get(uid) || [];
      if (!petRow) petRow = pets.find((p) => Number(p.pet_id) === petId) || null;
      const refund = Math.max(0, Math.floor(Number(petRow?.wallet_lt || 0)));
      if (refund > 0 && user && petRow) {
        user.linh_thach = Number(user.linh_thach || 0) + refund;
        petRow.wallet_lt = 0;
      }
      return { refunded_lt: refund, pet_id: petId };
    }

    if (!petRow || petRow.wallet_lt === undefined) {
      const { data, error } = await supabase
        .from('user_pets')
        .select('pet_id, wallet_lt')
        .eq('pet_id', petId)
        .eq('user_id', uid)
        .maybeSingle();
      if (error) throw error;
      petRow = data;
    }
    const refund = Math.max(0, Math.floor(Number(petRow?.wallet_lt || 0)));
    if (refund <= 0) return { refunded_lt: 0, pet_id: petId };

    const { error: pErr } = await supabase
      .from('user_pets')
      .update({ wallet_lt: 0, grace_free_lt: 0 })
      .eq('pet_id', petId)
      .eq('user_id', uid);
    if (pErr) throw pErr;
    const ltRes = await adjustUserLinhThachAtomic(uid, refund, { client: supabase });
    if (!ltRes?.ok) {
      try {
        await supabase.from('user_pets').update({ wallet_lt: refund }).eq('pet_id', petId).eq('user_id', uid);
      } catch {}
      throw new Error(ltRes?.error || 'REFUND_PET_WALLET_FAILED');
    }
    if (typeof petRow === 'object' && petRow) petRow.wallet_lt = 0;
    return { refunded_lt: refund, pet_id: petId };
  };
  return options.skipLock ? exec() : withQuanliLock(uid, exec);
}

// =========================================================================
// STATE QUERIES FOR STATSCOMPILER, /PET HUB, /BUFF, /JOB, /EXPLORER, /LINHMACH
// =========================================================================
export function formatAllowanceModeVi(mode = 'off') {
  const key = String(mode || 'off').trim().toLowerCase();
  if (key === 'max') return 'Tối đa';
  if (key === 'cp') return 'Vừa đủ';
  if (key === 'min') return 'Tối thiểu';
  return 'Tắt';
}

export async function getSettledActivePetDiscontentState(userId, options = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) {
    return getActivePetDiscontentState(uid, options);
  }
  if (!supabase && !memQuanliStore.pets.has(uid) && !memQuanliStore.users.has(uid)) {
    return null;
  }
  const now = options.now instanceof Date ? options.now : new Date();
  const run = async () => {
    if (!options.skipSettle) {
      await settleActivePetShoppingAndDiscontent(uid, { now, skipLock: true }).catch((err) => {
        console.error('[Quanli] lazy settle in /pet failed:', err?.message || err);
      });
    }
    return getActivePetDiscontentState(uid, { now });
  };
  return options.skipLock ? run() : withQuanliLock(uid, run);
}

export async function getActivePetDiscontentState(userId, options = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) {
    return { hasPet: false, discontent: 0, penaltyPct: 0, isStrike: false, isFrozen: false, lockedWalletLt: 0, walletLt: 0 };
  }
  const [user, profile, pets] = await Promise.all([
    options.user !== undefined ? options.user : loadUserRow(uid),
    options.profile || ensureAndLoadProfile(uid),
    options.pets || loadUserPets(uid),
  ]);
  const pet = pets.find((p) => p.is_active) || null;
  if (!pet) {
    return {
      hasPet: false,
      discontent: 0,
      penaltyPct: 0,
      isStrike: false,
      isFrozen: false,
      lockedWalletLt: Number(profile.locked_pet_wallet_lt || 0),
      walletLt: 0,
    };
  }

  const frozen = isActivePetFrozenFromDiscontent(pet, profile);
  const resD = resolveEffectiveDiscontent(pet.discontent, pet, user?.level || 1);
  const penaltyPct = computeDiscontentPenaltyPct(pet.discontent, pet, user?.level || 1, frozen);
  const todayKey = getQuanliVnDateKey(options.now || new Date());
  const budget = getEffectiveBudgetWithPeakGuard(pet, profile, todayKey);

  return {
    hasPet: true,
    pet,
    discontent: resD.effectiveDiscontent,
    rawDiscontent: resD.rawDiscontent,
    isNewbieShielded: resD.isNewbieShielded,
    penaltyPct,
    isStrike: penaltyPct >= 100 && !frozen,
    isFrozen: frozen,
    vacationMode: Boolean(profile.vacation_mode),
    lockedWalletLt: Number(profile.locked_pet_wallet_lt || 0),
    walletLt: Number(pet.wallet_lt || 0),
    autoAllowanceMode: pet.auto_allowance_mode || 'off',
    budget,
  };
}

export async function getActiveSouvenirBuffsForUser(userId, now = new Date()) {
  const uid = sanitizeUserId(userId);
  if (!uid) return { expPct: 0, activeBuffs: [] };
  const pets = await loadUserPets(uid);
  const activePet = pets.find((p) => p.is_active) || pets[0];
  if (!activePet || !Array.isArray(activePet.active_souvenir_buffs)) {
    return { expPct: 0, activeBuffs: [] };
  }
  const nowMs = now.getTime();
  const valid = activePet.active_souvenir_buffs.filter((b) => {
    const notExpired = !b.expires_at || new Date(b.expires_at).getTime() > nowMs;
    const hasUses = b.uses_left === undefined || Number(b.uses_left) > 0;
    return notExpired && hasUses;
  });
  const teaBuff = valid.find((b) => b.id === 'souvenir_milk_tea');
  const snowBuff = valid.find((b) => b.id === 'souvenir_snow_cream');
  const onsenBuff = valid.find((b) => b.id === 'souvenir_onsen_charm');

  return {
    pet_id: activePet.pet_id,
    expPct: teaBuff ? Number(teaBuff.exp_pct || 8) : 0,
    teaBuff: teaBuff || null,
    snowCreamBuff: snowBuff || null,
    onsenCharmBuff: onsenBuff || null,
    activeBuffs: valid,
  };
}

export async function consumeSouvenirBuff(userId, souvenirId, now = new Date(), options = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) return null;
  const exec = async () => {
    const pets = await loadUserPets(uid);
    const activePet = pets.find((p) => p.is_active) || pets[0];
    if (!activePet || !Array.isArray(activePet.active_souvenir_buffs)) return null;

    const nowMs = now.getTime();
    let consumed = null;
    const nextList = [];
    for (const b of activePet.active_souvenir_buffs) {
      if (b.expires_at && new Date(b.expires_at).getTime() <= nowMs) continue;
      if (!consumed && b.id === souvenirId && (b.uses_left === undefined || Number(b.uses_left) > 0)) {
        consumed = { ...b };
        const rem = b.uses_left === undefined ? 0 : Math.max(0, Number(b.uses_left) - 1);
        if (rem > 0) nextList.push({ ...b, uses_left: rem });
        continue;
      }
      nextList.push(b);
    }
    if (!consumed) return null;

    if (!supabase) {
      activePet.active_souvenir_buffs = nextList;
    } else {
      const { error } = await supabase.from('user_pets').update({ active_souvenir_buffs: nextList }).eq('pet_id', activePet.pet_id);
      if (error) throw error;
      activePet.active_souvenir_buffs = nextList;
    }
    return consumed;
  };
  return options.skipLock ? exec() : withQuanliLock(uid, exec);
}

export async function getQuanliLeaderboardRows(excludedIds = new Set()) {
  if (!supabase) {
    const rows = [];
    for (const [uid, prof] of memQuanliStore.profiles.entries()) {
      if (excludedIds.has(uid)) continue;
      const u = memQuanliStore.users.get(uid);
      rows.push({
        user_id: uid,
        username: u?.username || uid,
        level: u?.level || 1,
        merchant_score: Number(prof.merchant_score || 0),
        unlocked_merchant_titles: prof.unlocked_merchant_titles || [],
      });
    }
    return rows.sort((a, b) => b.merchant_score - a.merchant_score);
  }

  const { data } = await supabase
    .from('user_quanli_profiles')
    .select('user_id, merchant_score, unlocked_merchant_titles')
    .order('merchant_score', { ascending: false })
    .limit(40);
  const filtered = (data || []).filter((r) => !excludedIds.has(String(r.user_id)));
  if (!filtered.length) return [];

  const { data: uRows } = await supabase
    .from('users')
    .select('user_id, username, level, avatar_url')
    .in('user_id', filtered.map((r) => r.user_id));
  const uMap = new Map((uRows || []).map((u) => [String(u.user_id), u]));

  return filtered.map((r) => {
    const u = uMap.get(String(r.user_id)) || {};
    return {
      user_id: r.user_id,
      username: u.username || `Tu Sĩ #${String(r.user_id).slice(-4)}`,
      level: Number(u.level || 1),
      avatar_url: u.avatar_url || null,
      merchant_score: Number(r.merchant_score || 0),
      unlocked_merchant_titles: Array.isArray(r.unlocked_merchant_titles) ? r.unlocked_merchant_titles : [],
    };
  });
}

// =========================================================================
// DISCORD COMMAND FORMATTERS & REST API HANDLERS (/quanli, /pet/allowance, Admin)
// =========================================================================
function formatSeasonIcon(seasonId) {
  return em(`quanli_${seasonId}`, em('su_sparkle'));
}

export async function getQuanliHub(userId, options = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) return { success: false, status: 200, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };

  const runHub = async () => {
    const now = options.now instanceof Date ? options.now : new Date();
    const [user, profile, pets, shops] = await Promise.all([
      supabase
        ? ensureUserInitialized(uid, {
            username: pickCleanDisplayValue(options.username, options.fallbackUsername),
            avatarUrl: pickCleanDisplayValue(options.avatarUrl),
          }).then((r) => r?.user || loadUserRow(uid))
        : loadUserRow(uid),
      ensureAndLoadProfile(uid),
      loadUserPets(uid),
      loadUserShops(uid),
    ]);
    if (!user) return { success: false, status: 200, error: 'USER_NOT_FOUND', message: 'Không tìm thấy hồ sơ tu sĩ.' };

    // Lazy catch-up for shops and active pet (sequential inside lock)
    let staffByShop = null;
    if (!options.skipSettle) {
      const shopSettleRes = shops.length > 0
        ? await settleUserShopsLazy(uid, now, { profile, pets, shops, userLevel: user?.level, persist: true })
        : null;
      if (shopSettleRes?.latestUserLinhThach !== null && shopSettleRes?.latestUserLinhThach !== undefined) {
        user.linh_thach = Number(shopSettleRes.latestUserLinhThach);
      }
      await settleActivePetShoppingAndDiscontent(uid, { now, user, profile, pets, skipLock: true }).catch(() => {});
      if (shopSettleRes?.staffByShop) {
        staffByShop = shopSettleRes.staffByShop;
      }
    }
    if (!staffByShop) {
      staffByShop = await loadShopStaffMap(shops, pets);
    }
    return { user, profile, pets, shops, staffByShop, now };
  };

  const ctx = options.skipSettle ? await runHub() : await withQuanliLock(uid, runHub);
  if (!ctx?.user) return ctx;
  const { user, profile, pets, shops, staffByShop, now } = ctx;
  const shopCfg = getShopCfgSafe();
  const season = getCurrentQuanliSeason(now, shopCfg.seasonOverride);
  const weeklyTrend = getWeeklyHotTrend(now);
  const gbSummary = summarizeGuestbookProgress(profile.guestbook_json);
  const activePet = pets.find((p) => p.is_active) || null;
  const [activeState, aquariumBuffs] = await Promise.all([
    getActivePetDiscontentState(uid, { now, user, profile, pets }),
    loadUserAquariumBuffsSafe(uid),
  ]);

  const nowMs = now.getTime();
  const todayKey = getQuanliVnDateKey(now);
  const shiftsUsedToday = profile.active_shifts_date === todayKey
    ? Math.max(0, Number(profile.active_shifts_used || 0))
    : 0;
  const lastShiftMs = profile.last_shift_at ? new Date(profile.last_shift_at).getTime() : 0;
  const shiftCooldownRemMs = lastShiftMs > 0
    ? Math.max(0, QUANLI_SHIFT_COOLDOWN_MS - (nowMs - lastShiftMs))
    : 0;
  const chefBoostRemMs = profile.active_boost_until
    ? Math.max(0, new Date(profile.active_boost_until).getTime() - nowMs)
    : 0;
  const promoBoostRemMs = profile.active_promo_until
    ? Math.max(0, new Date(profile.active_promo_until).getTime() - nowMs)
    : 0;
  const gb2xRemMs = profile.active_guestbook_2x_until
    ? Math.max(0, new Date(profile.active_guestbook_2x_until).getTime() - nowMs)
    : 0;
  const seaSupplyRemMs = profile.sea_supply_until
    ? Math.max(0, new Date(profile.sea_supply_until).getTime() - nowMs)
    : 0;
  const freePromoAvailable = profile.free_promo_date !== todayKey;

  const fmtRemShort = (ms) => {
    const mins = Math.max(1, Math.ceil(ms / 60000));
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return h > 0 ? `${h}h${m > 0 ? ` ${m}p` : ''}` : `${m}p`;
  };

  const totalPendingLt = shops.reduce((acc, s) => acc + Number(s.pending_lt || 0), 0);
  const shopCards = shops.map((s) => {
    const meta = V20_SHOP_BY_ID[s.shop_type] || V20_SHOPS[0];
    const m = computeShopEconomyMetrics(s, { cfg: shopCfg, isHonNguyenActive: resolvePetBudgetTierKey(activePet || {}) === 'hon_nguyen' });
    const sb = computeShopStaffBuffs(meta, staffByShop.get(Number(s.shop_id)) || []);
    const sMult = Number(meta.seasons?.[season.season_id] || 1.0);
    const condPct = Math.max(0, Math.min(100, Number(s.condition_pct ?? 100)));
    const maintEff = computeShopMaintenanceEffects(condPct);
    const maintCostLt = computeShopMaintenanceCostLt(s, m, condPct);
    const aqPct = s.shop_type === 'seafood_sushi' ? Number(aquariumBuffs?.seafoodShopPct || 0) : 0;
    return {
      shop_id: Number(s.shop_id),
      slot_index: Number(s.slot_index),
      shop_type: s.shop_type,
      name: meta.name,
      emoji_key: meta.emoji_key,
      eff_level: Number(s.eff_level),
      rep_level: Number(s.rep_level),
      cap_level: Number(s.cap_level),
      rank: m.rankInfo.rank,
      rank_name: m.rankInfo.name,
      base_daily_lt: m.baseDailyLt,
      base_hourly_lt: m.baseHourlyLt,
      income_scale: m.incomeScale,
      pending_lt: Number(s.pending_lt || 0),
      pending_visits_count: Number(s.pending_visits_count || 0),
      total_earned_lt: Number(s.total_earned_lt || 0),
      season_mult: sMult,
      staff_bonus_pct: sb.effBonusPct,
      staff_slots: sb.slots,
      supply_tier: Number(s.supply_tier || 0),
      supply_active: Boolean(Number(s.supply_tier || 0) > 0 && s.supply_expires_at && new Date(s.supply_expires_at).getTime() > now.getTime()),
      aquarium_bonus_pct: aqPct,
      condition_pct: condPct,
      condition_label: maintEff.labelVi,
      condition_tier: maintEff.tier,
      maintain_cost_lt: maintCostLt,
    };
  });

  const indent1 = '\u00A0\u00A0↳';
  const shopLines = shopCards.length > 0
    ? shopCards.map((sc) => [
        `• ${em(sc.emoji_key, em('su_linhthach'))} **Ô #${sc.slot_index}: ${sc.name}** *(${sc.rank_name})* • Độ bền: \`${Math.round(sc.condition_pct)}%\` *(${sc.condition_label})*`,
        `${indent1} Hiệu suất \`${sc.eff_level}\` • Danh tiếng \`${sc.rep_level}\` • Sức chứa \`${sc.cap_level}\` • Mùa: \`×${sc.season_mult.toFixed(2)}\`${sc.aquarium_bonus_pct > 0 ? ` • Thủy Cung: \`+${sc.aquarium_bonus_pct}%\`` : ''} • Chờ thu: **${sc.pending_lt.toLocaleString('vi-VN')} LT** (${sc.pending_visits_count} lượt)`,
      ].join('\n'))
    : ['• *Bạn chưa khai trương quán nào! Dùng nút **Mở Khóa Ô Quán** (Lv.5 • 1.000 LT) để khởi nghiệp.*'];

  const shiftBuffBadges = [
    chefBoostRemMs > 0 ? `${em('ql_shift_chef')} Bếp Trưởng \`+${Number(profile.active_boost_lt_pct || 30)}% LT/h\` *(${fmtRemShort(chefBoostRemMs)})*` : null,
    promoBoostRemMs > 0 ? `${em('ql_shift_festival_drum')} Lễ Hội \`+${Number(profile.active_boost_visitors_pct || 35)}% Khách & +${Number(profile.active_boost_vip_pct || 10)}% VIP\` *(${fmtRemShort(promoBoostRemMs)})*` : null,
    gb2xRemMs > 0 ? `${em('ql_shift_vip_tea')} Khách Quý \`2× Sổ VIP\` *(${fmtRemShort(gb2xRemMs)})*` : null,
    seaSupplyRemMs > 0 ? `${em('dish_tien_ngu_supply_box')} Tiếp Tế Tiên Ngư \`+25% LT & VIP (+8% Ẩm Thực)\` *(${fmtRemShort(seaSupplyRemMs)})*` : null,
  ].filter(Boolean);

  const shiftStatusText = shiftsUsedToday >= QUANLI_DAILY_ACTIVE_SHIFTS
    ? `Đã dùng hết \`${shiftsUsedToday}/${QUANLI_DAILY_ACTIVE_SHIFTS}\` ca hôm nay`
    : shiftCooldownRemMs > 0
      ? `Đã trực \`${shiftsUsedToday}/${QUANLI_DAILY_ACTIVE_SHIFTS}\` ca • Hồi chiêu còn \`${fmtRemShort(shiftCooldownRemMs)}\``
      : `Sẵn sàng trực (\`${shiftsUsedToday}/${QUANLI_DAILY_ACTIVE_SHIFTS}\` ca hôm nay • Quảng bá đầu ngày: **${freePromoAvailable ? 'Miễn phí' : '15 Linh Quả'}**)`;

  const nextSlotSpec = shops.length < 4 ? getShopSlotUnlockCost(shops.length + 1, shopCfg) : null;
  const activeIsHn = Boolean(activeState.hasPet && (activeState.pet.is_hon_nguyen || activeState.pet.hon_nguyen_at));
  const activeHnPortraitUrl = activeIsHn ? getHonNguyenPortraitUrl(activeState.pet.pet_type) : null;
  const activeLines = activeState.hasPet
    ? [
        `• **Pet Chính:** ${petEmoji(activeState.pet.pet_type, em('su_pet_paw'), { isEvolved: Boolean(activeState.pet.is_evolved), isHonNguyen: activeIsHn })} **${activeState.pet.pet_name}** — Độ Khó Chịu: \`${activeState.discontent}%\`${activeState.penaltyPct > 0 ? ` *(Phạt -${activeState.penaltyPct}%)*` : ''}`,
        `${indent1} Ví Bé: **${activeState.walletLt.toLocaleString('vi-VN')} LT** • Quỹ Khóa V2.0: **${activeState.lockedWalletLt.toLocaleString('vi-VN')} LT** • Mức ngày: \`${activeState.budget.min.toLocaleString('vi-VN')}–${activeState.budget.max.toLocaleString('vi-VN')} LT\` • Tự động: **${formatAllowanceModeVi(activeState.autoAllowanceMode)}**`,
      ]
    : ['• *Chưa chọn Linh Thú Chính (`/active`).*'];

  const description = [
    `• **Tu Sĩ:** **${user.username}** *(Lv.${user.level})* • **Ví Chính:** **${Number(user.linh_thach || 0).toLocaleString('vi-VN')}** ${em('su_linhthach')} • **Linh Quả:** **${Number(user.farm_essence || 0).toLocaleString('vi-VN')}**`,
    `• **Mùa Phố Hiện Tại:** ${formatSeasonIcon(season.season_id)} **${season.name}** • **Xu Hướng:** ${weeklyTrend.name}`,
    `• **Thương Hội:** Điểm **${Number(profile.merchant_score || 0).toLocaleString('vi-VN')}** • Sổ Khách Quý: \`${gbSummary.unique_count}/${gbSummary.total_guestbook_slots}\` *(+${gbSummary.permanent_rep_bonus_pct}% Danh Tiếng)* • **Tự Động Bảo Dưỡng:** ${profile.auto_maintain ? '**BẬT**' : 'Tắt'}${profile.vacation_mode ? ' • **CHẾ ĐỘ NGHỈ NGƠI ĐANG BẬT**' : ''}`,
    `• **Ca Trực Chủ Quán:** ${shiftStatusText}`,
    ...(shiftBuffBadges.length > 0 ? [`${indent1} ${shiftBuffBadges.join(' • ')}`] : []),
    '',
    `**PHỐ THƯƠNG MẠI (${shops.length}/4 Ô • Chờ thu ${totalPendingLt.toLocaleString('vi-VN')} LT)**`,
    ...shopLines,
    ...(nextSlotSpec ? [`• **Mở khóa tiếp theo:** Ô #${nextSlotSpec.slot_index} (Lv.${nextSlotSpec.min_level}+ • ${nextSlotSpec.cost_lt.toLocaleString('vi-VN')} LT)`] : []),
    '',
    '**LINH THÚ & VÍ TIÊU VẶT**',
    ...activeLines,
    '• *Chọn thao tác tiếng Việt hoặc bấm Ca Trực Chủ Quán (Đứng Bếp / Tiếp Khách / Quảng Bá) bên dưới.*',
  ].join('\n').slice(0, 3950);

  return {
    success: true,
    status: 200,
    user_id: uid,
    username: user.username,
    season,
    weekly_trend: weeklyTrend,
    vacation_mode: Boolean(profile.vacation_mode),
    auto_maintain: Boolean(profile.auto_maintain),
    locked_pet_wallet_lt: Number(profile.locked_pet_wallet_lt || 0),
    merchant_score: Number(profile.merchant_score || 0),
    unlocked_merchant_titles: profile.unlocked_merchant_titles || [],
    guestbook_summary: gbSummary,
    total_pending_lt: totalPendingLt,
    shops: shopCards,
    aquarium_buffs: aquariumBuffs,
    active_shifts: {
      used: shiftsUsedToday,
      limit: QUANLI_DAILY_ACTIVE_SHIFTS,
      remaining: Math.max(0, QUANLI_DAILY_ACTIVE_SHIFTS - shiftsUsedToday),
      cooldown_remaining_ms: shiftCooldownRemMs,
      can_shift: shops.length > 0 && shiftsUsedToday < QUANLI_DAILY_ACTIVE_SHIFTS && shiftCooldownRemMs <= 0,
      free_promo_available: freePromoAvailable,
      active_boost_until: profile.active_boost_until || null,
      active_boost_lt_pct: chefBoostRemMs > 0 ? Number(profile.active_boost_lt_pct || 30) : 0,
      active_promo_until: profile.active_promo_until || null,
      active_boost_visitors_pct: promoBoostRemMs > 0 ? Number(profile.active_boost_visitors_pct || 35) : 0,
      active_boost_vip_pct: promoBoostRemMs > 0 ? Number(profile.active_boost_vip_pct || 10) : 0,
      active_guestbook_2x_until: profile.active_guestbook_2x_until || null,
      sea_supply_until: profile.sea_supply_until || null,
    },
    active_pet_state: activeState.hasPet ? {
      pet_id: activeState.pet.pet_id,
      pet_name: activeState.pet.pet_name,
      discontent: activeState.discontent,
      penalty_pct: activeState.penaltyPct,
      is_strike: activeState.isStrike,
      wallet_lt: activeState.walletLt,
      locked_wallet_lt: activeState.lockedWalletLt,
      auto_allowance_mode: activeState.autoAllowanceMode,
      budget: activeState.budget,
    } : null,
    banner_url: publicAssetUrl(`assets/${season.banner_file}`),
    ...(activeHnPortraitUrl ? { thumbnail_url: activeHnPortraitUrl, author_icon_url: activeHnPortraitUrl } : {}),
    title: `${em('shop_milk_tea', em('su_sparkle'))} PHỐ THƯƠNG MẠI TIÊN GIỚI — /quanli`,
    description,
    message: description,
    footer: '',
  };
}

export async function maintainShop(userId, shopOrSlot = null, options = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) return { success: false, status: 200, error: 'INVALID_USER_ID', message: 'ID không hợp lệ.' };

  return withQuanliLock(uid, async () => {
    const now = options.now instanceof Date ? options.now : new Date();
    const nowIso = now.toISOString();
    const user = await loadUserRow(uid);
    const profile = await ensureAndLoadProfile(uid);
    const pets = await loadUserPets(uid);
    const shops = await loadUserShops(uid);
    if (!user || !shops.length) {
      return { success: false, status: 200, error: 'NO_SHOPS', message: 'Bạn chưa có quán nào để bảo dưỡng.' };
    }

    await settleUserShopsLazy(uid, now, { profile, pets, shops, persist: true });

    const reqTarget = String(shopOrSlot ?? '').trim();
    const targetShops = reqTarget
      ? shops.filter((s) => String(s.slot_index) === reqTarget || String(s.shop_id) === reqTarget || s.shop_type === reqTarget)
      : shops;
    if (!targetShops.length) {
      return { success: false, status: 200, error: 'SHOP_NOT_FOUND', message: 'Không tìm thấy quán cần bảo dưỡng.' };
    }

    const activePet = pets.find((p) => p.is_active) || pets[0] || null;
    const isHn = resolvePetBudgetTierKey(activePet || {}) === 'hon_nguyen';
    const shopCfg = getShopCfgSafe();
    const needRepair = targetShops.filter((s) => Number(s.condition_pct ?? 100) < 99.5);
    if (!needRepair.length) {
      return {
        success: true,
        status: 200,
        maintained_count: 0,
        cost_lt: 0,
        message: `${em('su_sparkle')} Tất cả quán được chọn đều đang ở trạng thái **100% Khang Trang**, chưa cần bảo dưỡng!`,
      };
    }

    let totalCost = 0;
    const details = [];
    for (const s of needRepair) {
      const m = computeShopEconomyMetrics(s, { cfg: shopCfg, isHonNguyenActive: isHn });
      const cost = computeShopMaintenanceCostLt(s, m, s.condition_pct);
      totalCost += cost;
      details.push({ shop: s, cost });
    }

    const bal = Number(user.linh_thach || 0);
    if (bal < totalCost) {
      return {
        success: false,
        status: 200,
        error: 'INSUFFICIENT_FUNDS',
        cost_lt: totalCost,
        message: `Cần **${totalCost.toLocaleString('vi-VN')} LT** để bảo dưỡng ${needRepair.length} quán *(Hiện có: ${bal.toLocaleString('vi-VN')} LT)*!`,
      };
    }

    const nextBal = bal - totalCost;
    let resolvedBal = nextBal;
    if (!supabase) {
      user.linh_thach = nextBal;
      for (const { shop: s } of details) {
        s.condition_pct = 100;
        s.last_maintained_at = nowIso;
      }
    } else {
      const ltRes = await adjustUserLinhThachAtomic(uid, -totalCost, { client: supabase });
      if (!ltRes.ok) {
        return { success: false, status: 200, error: 'INSUFFICIENT_FUNDS', cost_lt: totalCost, message: 'Không đủ Linh Thạch để bảo dưỡng.' };
      }
      resolvedBal = Number(ltRes.newBalance ?? nextBal);
      for (let idx = 0; idx < details.length; idx += 1) {
        const { shop: s } = details[idx];
        const { error: mErr } = await supabase
          .from('user_shops')
          .update({ condition_pct: 100, last_maintained_at: nowIso })
          .eq('shop_id', s.shop_id);
        if (mErr) {
          await adjustUserLinhThachAtomic(uid, totalCost, { client: supabase }).catch(() => {});
          for (let j = 0; j < idx; j += 1) {
            const prevShop = details[j].shop;
            try {
              await supabase
                .from('user_shops')
                .update({
                  condition_pct: prevShop.condition_pct ?? 100,
                  last_maintained_at: prevShop.last_maintained_at || nowIso,
                })
                .eq('shop_id', prevShop.shop_id);
            } catch {}
          }
          return {
            success: false,
            status: 500,
            error: 'MAINTAIN_SHOP_FAILED',
            message: 'Lỗi cập nhật trạng thái bảo dưỡng quán, đã hoàn lại Linh Thạch.',
          };
        }
      }
      for (const { shop: s } of details) {
        s.condition_pct = 100;
        s.last_maintained_at = nowIso;
      }
    }

    await recordManualQuanliQuestActivity(uid, 'maintain_shop', now, options);

    return {
      success: true,
      status: 200,
      maintained_count: details.length,
      cost_lt: totalCost,
      linh_thach: resolvedBal,
      message: `${em('su_enchant_anvil', em('su_sparkle'))} Đã **Bảo Dưỡng ${details.length} quán** về **100% Khang Trang** (+3% LT & +5% Khách Quý)!\n• Chi phí: **-${totalCost.toLocaleString('vi-VN')} LT** *(Còn **${resolvedBal.toLocaleString('vi-VN')} LT**)*`,
    };
  });
}

export async function toggleAutoMaintain(userId, nextVal = undefined, options = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) return { success: false, status: 200, error: 'INVALID_USER_ID', message: 'ID không hợp lệ.' };

  return withQuanliLock(uid, async () => {
    const profile = await ensureAndLoadProfile(uid);
    const val = nextVal !== undefined ? Boolean(nextVal) : !Boolean(profile.auto_maintain);
    await updateProfileFields(uid, { auto_maintain: val });
    profile.auto_maintain = val;
    return {
      success: true,
      status: 200,
      auto_maintain: val,
      message: val
        ? `${em('su_sparkle')} Đã **BẬT Tự Động Bảo Dưỡng Quán**: Khi Độ Bền dưới \`70%\`, hệ thống tự trích từ Doanh Thu chờ thu / Ví để sửa về **100%**.`
        : `${em('ui_warn')} Đã **TẮT Tự Động Bảo Dưỡng Quán**: Bạn cần tự bấm Bảo Dưỡng thủ công khi quán xuống cấp.`,
    };
  });
}

export async function performQuanliAction(userId, payload = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) return { success: false, status: 200, error: 'INVALID_USER_ID', message: 'ID không hợp lệ.' };
  const action = normalizeQuanliAction(payload.action || payload.hanh_dong || '');
  const shopTarget = payload.shop_id ?? payload.slot_index ?? null;

  switch (action) {
    case 'claim':
    case 'claim_all':
      return claimShopRevenue(uid, action === 'claim_all' ? null : shopTarget, payload);
    case 'unlock_slot':
    case 'unlock':
      return unlockShopSlot(uid, payload.slot_index, payload.shop_type, payload);
    case 'upgrade':
    case 'upgrade_axis': {
      const rawSteps = (payload.steps !== undefined && payload.steps !== null && payload.steps !== '') ? payload.steps : 1;
      return upgradeShopAxis(uid, shopTarget, payload.axis || 'eff', rawSteps, payload);
    }
    case 'renovate':
    case 'switch_shop':
      return switchShopType(uid, shopTarget, payload.new_shop_type || payload.shop_type, payload);
    case 'assign_staff':
      return assignShopStaff(uid, shopTarget, payload.pet_id, payload.slot_pos || 1, payload);
    case 'unassign_staff': {
      return withQuanliLock(uid, async () => {
        const now = payload.now instanceof Date ? payload.now : new Date();
        await settleUserShopsLazy(uid, now, { persist: true });
        const pets = await loadUserPets(uid);
        const targetPet = resolveUserPet(pets, payload.pet_id, { preferNonActive: true });
        const resolvedId = targetPet ? targetPet.pet_id : payload.pet_id;
        const removed = await unassignPetFromStaffIfNeeded(uid, resolvedId);
        if (!removed) {
          return {
            success: false,
            status: 200,
            error: 'STAFF_NOT_FOUND',
            message: `Không tìm thấy Nhân Viên Quán khớp \`${String(payload.pet_id ?? '').trim()}\`.${formatAvailablePetsHint(pets, { excludeActive: true })}`,
          };
        }
        const label = targetPet ? `**${targetPet.pet_name || targetPet.pet_type}** (\`#${targetPet.pet_id}\`)` : `\`#${resolvedId}\``;
        return { success: true, status: 200, message: `${em('su_pet_paw')} Đã rút Nhân Viên Quán ${label} về kho.` };
      });
    }
    case 'supply':
    case 'supply_shop':
      return supplyShop(uid, shopTarget, payload.tier || 1, payload.payment_method || 'essence', payload);
    case 'maintain':
    case 'maintain_all':
      return maintainShop(uid, action === 'maintain_all' ? null : shopTarget, payload);
    case 'auto_maintain_toggle':
    case 'auto_maintain':
      return toggleAutoMaintain(uid, payload.auto_maintain, payload);
    case 'relief':
    case 'emergency_relief':
      return emergencyReliefDiscontent(uid, payload.pet_id, payload);
    case 'deposit':
    case 'deposit_wallet':
      return depositPetWallet(uid, payload.amount_lt ?? payload.amount, payload.pet_id, payload);
    case 'withdraw':
      return withdrawPetWallet(uid, payload.amount_lt ?? payload.amount, payload.pet_id, payload);
    case 'allowance':
    case 'toggle_allowance':
      return togglePetAllowance(uid, payload.mode ?? payload.allowance_mode ?? payload.axis ?? 'off', payload.pet_id, payload);
    case 'logs':
    case 'wallet_logs':
    case 'shopping_logs':
      return getPetShoppingLogs(uid, payload);
    case 'vacation_toggle':
    case 'vacation': {
      return withQuanliLock(uid, async () => {
        const now = payload.now instanceof Date ? payload.now : new Date();
        const profile = await ensureAndLoadProfile(uid);
        const pets = await loadUserPets(uid);
        const shops = await loadUserShops(uid);
        const nextVal = payload.vacation_mode !== undefined ? Boolean(payload.vacation_mode) : !Boolean(profile.vacation_mode);
        if (!profile.vacation_mode) {
          await settleUserShopsLazy(uid, now, { profile, pets, shops, persist: true });
          await settleActivePetShoppingAndDiscontent(uid, { now, profile, pets, skipLock: true });
        } else if (!nextVal) {
          // Turning Vacation OFF: advance last_settled_at & last_shopping_settled_at to now while vacation_mode is still true
          // so the vacation window is skipped cleanly (no retroactive wallet wipe, 100% Strike, or shop wear decay).
          await settleUserShopsLazy(uid, now, { profile, pets, shops, persist: true });
          const vacStartMs = profile.vacation_started_at ? new Date(profile.vacation_started_at).getTime() : null;
          const forceAdvanceFrozen = vacStartMs === null || !Number.isFinite(vacStartMs) || now.getTime() > vacStartMs;
          await settleActivePetShoppingAndDiscontent(uid, {
            now,
            profile,
            pets,
            skipLock: true,
            forceAdvanceFrozen,
          });
        }
        const patch = {
          vacation_mode: nextVal,
          vacation_started_at: nextVal ? now.toISOString() : null,
        };
        await updateProfileFields(uid, patch);
        Object.assign(profile, patch);
        return {
          success: true,
          status: 200,
          vacation_mode: nextVal,
          message: nextVal
            ? `${em('shop_onsen', em('su_sparkle'))} Đã **BẬT Chế Độ Nghỉ Ngơi**: Quán Thương Mại & Ví Bé tạm đóng băng (0 lỗ, 0 Độ Khó Chịu).`
            : `${em('shop_milk_tea', em('su_sparkle'))} Đã **TẮT Chế Độ Nghỉ Ngơi**: Phố Thương Mại & Ví Bé hoạt động trở lại!`,
        };
      });
    }
    case 'shift_chef':
      return startQuanliActiveShift(uid, 'chef', payload);
    case 'shift_vip':
      return startQuanliActiveShift(uid, 'vip', payload);
    case 'shift_festival':
      return startQuanliActiveShift(uid, 'festival', payload);
    case 'shift_start':
      return startQuanliActiveShift(uid, payload.shift_type || payload.shiftType || 'chef', payload);
    case 'shift_resolve':
      return resolveQuanliActiveShift(uid, payload.choice_index ?? payload.choiceIndex ?? 0, payload);
    case 'sea_supply':
      return activateQuanliSeaSupplyBox(uid, payload);
    default:
      return {
        success: false,
        status: 200,
        error: 'UNKNOWN_QUANLI_ACTION',
        message: `Hành động \`${action || 'empty'}\` không được hỗ trợ.`,
      };
  }
}

// =========================================================================
// VER 2.2 WAVE 4 — « CA TRỰC VÀNG CHỦ QUÁN » & HỘP TIẾP TẾ TIÊN NGƯ 24H
// =========================================================================
const QUANLI_CHEF_SCENARIO_BANK = {
  spring: [
    {
      id: 'chef_spring_1',
      prompt: 'Tiết Xuân hoa đào nở rộ, đoàn khách Hồ Tộc và Linh Điệp ghé quán gọi món thanh tao thoảng hương hoa sớm.',
      right: 'Ủ lửa văn hỏa ấm dịu, điểm cánh đào xuân & mật linh thảo giữ trọn hương thanh.',
      wrongs: [
        'Thúc đại hỏa cháy khét cùng ớt dung nham cay nồng át sạch hương hoa.',
        'Đổ đá hàn băng cực lạnh làm đông cứng nước cốt trà hoa.',
      ],
    },
    {
      id: 'chef_spring_2',
      prompt: 'Khách Kỳ Lân Mùa Xuân muốn thưởng thức điểm tâm tinh khiết bổ dưỡng linh lực.',
      right: 'Hấp cách thủy sương mai cùng lá sen non & linh quả tươi vừa hái.',
      wrongs: [
        'Chiên ngập mỡ thú béo ngậy khói mù mịt khắp sảnh.',
        'Muối mặn chát qua đêm không sơ chế nguyên liệu.',
      ],
    },
  ],
  summer: [
    {
      id: 'chef_summer_1',
      prompt: 'Trưa Hạ oi ả bên kênh đào Tinh Hà, thực khách Miêu Tộc & Thủy Tộc khát khao món giải nhiệt mát lạnh.',
      right: 'Ướp tinh thể băng tuyết vừa độ kèm thạch linh quả thanh mát sảng khoái.',
      wrongs: [
        'Đun sôi sùng sục lẩu cay đặc quánh giữa trưa nắng gắt.',
        'Nướng than hồng khô khốc không một giọt nước chấm.',
      ],
    },
    {
      id: 'chef_summer_2',
      prompt: 'Buổi tối Mùa Hạ tấp nập Chợ Đêm, khách Long Tộc muốn nhắm hải sản tươi ngọt nguyên vị.',
      right: 'Áp chảo lửa lớn cực nhanh khóa nước ngọt hoặc thái lát ướp đá pha lê tinh khiết.',
      wrongs: [
        'Hầm nhừ nát suốt 4 canh giờ làm bay hết vị tươi biển cả.',
        'Trộn đường mạch nha ngọt gắt lên cá sống.',
      ],
    },
  ],
  autumn: [
    {
      id: 'chef_autumn_1',
      prompt: 'Đêm Thu gió heo may se lạnh dưới trăng rằm, khách Hổ Tộc & Lang Tộc gọi mâm nướng thơm lừng.',
      right: 'Quết mật quế hoa Mùa Thu, nướng đều trên than linh mộc cho vỏ vàng giòn mọng nước.',
      wrongs: [
        'Ngâm nước đá lạnh buốt làm mỡ đông cứng khó nuốt.',
        'Bỏ sống nguyên tảng chưa kịp nhóm bếp than.',
      ],
    },
    {
      id: 'chef_autumn_2',
      prompt: 'Khách Phượng Tộc thưởng nguyệt Mùa Thu muốn dùng trà bánh ấm áp hậu vị ngọt dịu.',
      right: 'Châm nước suối sôi 90 độ ủ trà nguyệt quế kèm bánh linh quả nướng mới ra lò.',
      wrongs: [
        'Pha bằng nước lã nguội ngắt khiến lá trà không mở hương.',
        'Đổ giấm chua gắt vào ấm trà ngọc bích.',
      ],
    },
  ],
  winter: [
    {
      id: 'chef_winter_1',
      prompt: 'Tuyết trắng phủ kín mái hiên Mùa Đông, khách Huyền Quy & Cự Hùng cần nồi lẩu dược thiện giữ ấm kinh mạch.',
      right: 'Ninh xương linh thú lửa nhỏ nhiều giờ cùng sâm kỷ tử, giữ nồi sôi liu riu nóng hổi tại bàn.',
      wrongs: [
        'Bưng kem đá bào lạnh buốt răng ra giữa trời tuyết rơi.',
        'Tắt bếp sớm để nước lẩu nguội lạnh đóng váng.',
      ],
    },
    {
      id: 'chef_winter_2',
      prompt: 'Đoàn khách đường xa ghé quán tránh bão tuyết Mùa Đông, tay chân tê cóng.',
      right: 'Dâng canh gừng linh thảo ấm nóng khai vị rồi nướng thịt trên bếp hồng rực lửa.',
      wrongs: [
        'Mở toang cửa sổ đón gió bấc và dọn gỏi lạnh.',
        'Pha trà đá bạc hà tê buốt cổ họng.',
      ],
    },
  ],
};

const QUANLI_VIP_SCENARIO_BANK = [
  {
    id: 'vip_tea_1',
    prompt: 'Một vị Khách Quý Thú Nhân ghé quán lúc đông nghịt người, hơi nhíu mày vì bàn quen cạnh cửa sổ vừa có người ngồi.',
    right: 'Lịch thiệp mời lên nhã gian yên tĩnh tầng lầu, dâng trước chén trà hoa ấm miễn phí trong lúc chuẩn bị bàn đẹp.',
    wrongs: [
      'Để mặc khách đứng chờ ngoài cửa gió lùa không một lời hỏi han.',
      'Đuổi thẳng bàn khách cũ đang dùng bữa đứng dậy nhường chỗ.',
    ],
  },
  {
    id: 'vip_tea_2',
    prompt: 'Khách Quý Hồn Nguyên lần đầu dạo Phố Thương Mại đang phân vân chưa biết chọn đặc sản nào hợp khẩu vị.',
    right: 'Tinh tế hỏi han hệ nguyên tố & sở thích của khách để gợi ý đúng món tủ theo mùa kèm phần dùng thử nhỏ.',
    wrongs: [
      'Ép khách mua toàn bộ món đắt nhất thực đơn bất kể khẩu vị.',
      'Trả lời qua loa bảo khách tự đọc bảng gỗ treo tường.',
    ],
  },
  {
    id: 'vip_tea_3',
    prompt: 'Tiểu Linh Thú đi cùng vị Khách Quý vô tình làm đổ chén trà ra khăn trải bàn lụa.',
    right: 'Nhẹ nhàng trấn an khách không sao, nhanh tay thay khăn lụa sạch và tặng bé Linh Thú một viên kẹo linh quả.',
    wrongs: [
      'Lớn tiếng trách mắng làm tiểu Linh Thú hoảng sợ giữa quán.',
      'Đòi phạt gấp mười lần giá trị chiếc khăn ngay tại bàn.',
    ],
  },
];

function normalizeShiftTypeInput(raw) {
  const s = stripVnForQuanli(raw);
  if (['chef', 'ql shift chef', 'dung bep', 'pha che', 'cook'].includes(s)) return 'chef';
  if (['vip', 'ql shift vip tea', 'tiep khach', 'tiep don khach quy', 'vip tea'].includes(s)) return 'vip';
  if (['festival', 'ql shift festival drum', 'quang ba', 'quang ba le hoi', 'promo'].includes(s)) return 'festival';
  return '';
}

function getQuanliAquariumReservedSet(aquariumSlotsRaw) {
  let list = aquariumSlotsRaw;
  if (typeof list === 'string') {
    try {
      list = JSON.parse(list);
    } catch {
      list = [];
    }
  }
  const reserved = new Set();
  if (!Array.isArray(list)) return reserved;
  for (const entry of list) {
    if (!entry) continue;
    const fid = typeof entry === 'string'
      ? entry.trim()
      : String(entry.fish_id || entry.id || '').trim();
    if (!fid || !FISH_BY_ID[fid] || reserved.has(fid)) continue;
    reserved.add(fid);
    if (reserved.size >= AQUARIUM_MAX_SLOTS) break;
  }
  return reserved;
}

function countBagTotalFish(fishBagJson, aquariumSlotsJson = null) {
  let bagObj = fishBagJson;
  if (typeof bagObj === 'string') {
    try {
      bagObj = JSON.parse(bagObj);
    } catch {
      bagObj = null;
    }
  }
  if (!bagObj || typeof bagObj !== 'object') return 0;
  const reservedSet = getQuanliAquariumReservedSet(aquariumSlotsJson);
  let total = 0;
  for (const [fid, val] of Object.entries(bagObj)) {
    if (!FISH_BY_ID[fid]) continue;
    const rawQty = typeof val === 'number' ? val : Number(val?.qty ?? val?.count ?? 0);
    if (!Number.isFinite(rawQty) || rawQty <= 0) continue;
    const qty = Math.floor(rawQty);
    const reserved = reservedSet.has(fid) ? 1 : 0;
    const availQty = Math.max(0, qty - reserved);
    if (availQty > 0) total += availQty;
  }
  return total;
}

async function consumeOneFreshFishForShift(userId, preferredFishId = null) {
  const uid = String(userId);
  const fp = await loadUserFishingProfileSafe(uid);
  let parsedBag = fp?.fish_bag_json;
  if (typeof parsedBag === 'string') {
    try {
      parsedBag = JSON.parse(parsedBag);
    } catch {
      parsedBag = {};
    }
  }
  const bag = parsedBag && typeof parsedBag === 'object' ? structuredClone(parsedBag) : {};
  const reservedSet = getQuanliAquariumReservedSet(fp?.aquarium_slots_json);

  const entries = Object.entries(bag)
    .map(([fid, rawVal]) => {
      const meta = FISH_BY_ID[fid] || null;
      const qty = typeof rawVal === 'number'
        ? Math.floor(rawVal)
        : Math.floor(Number(rawVal?.qty ?? rawVal?.count ?? 0));
      const goldenQty = typeof rawVal === 'object' && rawVal !== null
        ? Math.max(0, Math.min(Math.max(0, qty), Math.floor(Number(rawVal.golden_qty || 0))))
        : 0;
      const reserved = reservedSet.has(fid) ? 1 : 0;
      const availQty = Math.max(0, qty - reserved);
      const normalQty = Math.max(0, qty - goldenQty);
      return { fid, rawVal, qty, goldenQty, normalQty, availQty, meta };
    })
    .filter((e) => Boolean(FISH_BY_ID[e.fid]) && e.availQty > 0);

  if (entries.length === 0) return { ok: false, error: 'NO_FRESH_FISH' };

  let picked = null;
  if (preferredFishId) {
    const cleanPref = String(preferredFishId).trim();
    picked = entries.find((e) => e.fid === cleanPref) || null;
    if (!picked) return { ok: false, error: 'PREFERRED_FISH_NOT_FOUND' };
  } else {
    entries.sort((a, b) => {
      const aHasNormal = a.normalQty > 0 ? 0 : 1;
      const bHasNormal = b.normalQty > 0 ? 0 : 1;
      if (aHasNormal !== bHasNormal) return aHasNormal - bHasNormal;
      const wA = FISH_RARITY_META[a.meta?.rarity_key]?.weight_order ?? 1;
      const wB = FISH_RARITY_META[b.meta?.rarity_key]?.weight_order ?? 1;
      if (wA !== wB) return wA - wB;
      return b.availQty - a.availQty;
    });
    picked = entries[0];
  }

  const nextQty = picked.qty - 1;
  if (nextQty <= 0) {
    delete bag[picked.fid];
  } else if (typeof picked.rawVal === 'object' && picked.rawVal !== null) {
    bag[picked.fid] = {
      ...picked.rawVal,
      ...(picked.rawVal.qty !== undefined ? { qty: nextQty } : {}),
      ...(picked.rawVal.count !== undefined ? { count: nextQty } : {}),
      ...(picked.rawVal.golden_qty !== undefined
        ? { golden_qty: Math.max(0, Math.min(nextQty, picked.goldenQty)) }
        : {}),
    };
  } else {
    bag[picked.fid] = nextQty;
  }

  if (!supabase) {
    const rec = memQuanliStore.fishingProfiles.get(uid) || { user_id: uid, aquarium_slots_json: [] };
    rec.fish_bag_json = bag;
    memQuanliStore.fishingProfiles.set(uid, rec);
  } else {
    const { error } = await supabase
      .from('user_fishing_profiles')
      .update({ fish_bag_json: bag, updated_at: new Date().toISOString() })
      .eq('user_id', uid);
    if (error) return { ok: false, error: 'FISH_BAG_UPDATE_FAILED' };
  }

  return {
    ok: true,
    fish_id: picked.fid,
    fish_name: picked.meta?.name || picked.fid,
    remaining_total: countBagTotalFish(bag, fp?.aquarium_slots_json),
  };
}

function buildTwoStepShiftScenario(shiftType, seasonId, rngFn) {
  const bank = shiftType === 'chef'
    ? (QUANLI_CHEF_SCENARIO_BANK[seasonId] || QUANLI_CHEF_SCENARIO_BANK.spring)
    : QUANLI_VIP_SCENARIO_BANK;
  const tpl = bank[Math.floor(rngFn() * bank.length) % bank.length];
  const correctIdx = Math.min(2, Math.max(0, Math.floor(rngFn() * 3)));
  const wrongOrder = rngFn() < 0.5 ? [tpl.wrongs[0], tpl.wrongs[1]] : [tpl.wrongs[1], tpl.wrongs[0]];
  const choices = [];
  let wCursor = 0;
  for (let i = 0; i < 3; i += 1) {
    if (i === correctIdx) choices.push(tpl.right);
    else choices.push(wrongOrder[wCursor++]);
  }
  return {
    nonce: crypto.randomBytes(8).toString('hex'),
    shift_type: shiftType,
    scenario_id: tpl.id,
    prompt_text: tpl.prompt,
    choices,
    correctIdx,
  };
}

function grantMemQuanliInventory(uid, itemId, maxStack) {
  const inv = memQuanliStore.inventory.get(uid) || {};
  const cur = Math.max(0, Number(inv[itemId] || 0));
  if (cur >= maxStack) {
    return { grantedQty: 0, newQty: cur, capped: true };
  }
  const nextQty = cur + 1;
  inv[itemId] = nextQty;
  memQuanliStore.inventory.set(uid, inv);
  return { grantedQty: 1, newQty: nextQty, capped: false };
}

async function rollQuanliActiveShiftCrossDrop(uid, opts = {}) {
  const rng = typeof opts?.dropRng === 'function'
    ? opts.dropRng
    : (typeof opts?.rng === 'function' ? opts.rng : Math.random);
  return tryGrantResetCardDrop(supabase || null, uid, 'life_skill', {
    rng,
    grantInMemory: !supabase
      ? (iid, ms) => grantMemQuanliInventory(uid, iid, ms)
      : undefined,
  });
}

async function executeFestivalPromoShiftUnlocked(uid, user, profile, pets, shops, now, todayKey, shiftsUsedToday, opts = {}) {
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const isFreeToday = profile.free_promo_date !== todayKey;
  const essenceCost = isFreeToday ? 0 : QUANLI_FESTIVAL_PROMO_ESSENCE_COST;

  if (essenceCost > 0 && Number(user.farm_essence || 0) < essenceCost) {
    return {
      success: false,
      status: 200,
      error: 'INSUFFICIENT_ESSENCE',
      required_essence: essenceCost,
      farm_essence: Number(user.farm_essence || 0),
      message: `Lượt Quảng Bá miễn phí hôm nay đã dùng! Từ lần thứ 2 cần **${essenceCost} Linh Quả** (\`/farm\`) *(hiện có: **${Number(user.farm_essence || 0)} Linh Quả**)*!`,
    };
  }

  await settleUserShopsLazy(uid, now, { profile, pets, shops, persist: true });

  const prevPromoMs = profile.active_promo_until ? new Date(profile.active_promo_until).getTime() : 0;
  const basePromoMs = prevPromoMs > nowMs ? prevPromoMs : nowMs;
  const nextPromoMs = Math.min(nowMs + QUANLI_SHIFT_MAX_STACK_MS, basePromoMs + QUANLI_SHIFT_BUFF_DURATION_MS);
  const nextPromoIso = new Date(nextPromoMs).toISOString();
  const nextShiftsUsed = shiftsUsedToday + 1;

  const profilePatch = {
    active_shifts_date: todayKey,
    active_shifts_used: nextShiftsUsed,
    free_promo_date: todayKey,
    last_shift_at: nowIso,
    active_shift_nonce_json: null,
    active_promo_until: nextPromoIso,
    active_boost_visitors_pct: 35,
    active_boost_vip_pct: 10,
  };

  if (!supabase) {
    if (essenceCost > 0) {
      user.farm_essence = Math.max(0, Number(user.farm_essence || 0) - essenceCost);
    }
    Object.assign(profile, profilePatch);
  } else {
    if (essenceCost > 0) {
      const nextEss = Math.max(0, Number(user.farm_essence || 0) - essenceCost);
      const { data: essData, error: essErr } = await supabase
        .from('users')
        .update({ farm_essence: nextEss, updated_at: nowIso })
        .eq('user_id', uid)
        .gte('farm_essence', essenceCost)
        .select('user_id, farm_essence')
        .maybeSingle();
      if (essErr || !essData) {
        return {
          success: false,
          status: 200,
          error: 'INSUFFICIENT_ESSENCE',
          required_essence: essenceCost,
          message: `Không thể trừ **${essenceCost} Linh Quả** để Quảng Bá Lễ Hội lúc này.`,
        };
      }
      user.farm_essence = Number(essData.farm_essence ?? nextEss);
    }
    const updRes = await updateProfileFields(uid, profilePatch);
    if (updRes?.error) {
      if (essenceCost > 0) {
        try {
          await supabase
            .from('users')
            .update({ farm_essence: Number(user.farm_essence || 0) + essenceCost, updated_at: nowIso })
            .eq('user_id', uid);
        } catch {}
      }
      return {
        success: false,
        status: 500,
        error: 'SHIFT_SAVE_FAILED',
        message: 'Không thể lưu trạng thái Quảng Bá Lễ Hội lúc này.',
      };
    }
    Object.assign(profile, profilePatch);
  }

  const crossDrop = await rollQuanliActiveShiftCrossDrop(uid, opts);
  await recordManualQuanliQuestActivity(uid, 'resolve_active_shift', now, opts);
  const totalDurHours = Number(((nextPromoMs - nowMs) / HOUR_MS).toFixed(1));
  const msg = [
    `${em('ql_shift_festival_drum', em('su_sparkle'))} **QUẢNG BÁ LỄ HỘI PHỐ THÀNH CÔNG!**`,
    `• **Hiệu ứng kích hoạt:** **+35% Lượng Khách & +10% Tỉ Lệ VIP** cho toàn bộ quán *(hiệu lực **${totalDurHours}h**, tối đa cộng dồn 6h)*`,
    `• **Chi phí:** ${isFreeToday ? '**Miễn phí lượt đầu trong ngày**' : `**-${essenceCost} Linh Quả** *(còn ${Number(user.farm_essence || 0).toLocaleString('vi-VN')} Linh Quả)*`}`,
    `• **Ca trực hôm nay:** \`${nextShiftsUsed}/${QUANLI_DAILY_ACTIVE_SHIFTS}\` *(hồi chiêu ca kế tiếp: 30 phút)*`,
    crossDrop.granted ? `• ${crossDrop.icon} **KỲ NGỘ CA TRỰC:** Nhặt được **+1 ${crossDrop.name}**!` : (crossDrop.capped ? `• *Túi đã đầy 10/10 thẻ Reset chéo vừa rơi.*` : ''),
  ].filter(Boolean).join('\n');

  return {
    success: true,
    status: 200,
    shift_type: 'festival',
    step: 'resolved',
    instant: true,
    resolved: true,
    is_correct: true,
    free_promo_used: isFreeToday,
    cost_essence: essenceCost,
    farm_essence: Number(user.farm_essence || 0),
    shifts_used: nextShiftsUsed,
    shifts_remaining: Math.max(0, QUANLI_DAILY_ACTIVE_SHIFTS - nextShiftsUsed),
    active_promo_until: nextPromoIso,
    active_boost_visitors_pct: 35,
    active_boost_vip_pct: 10,
    cross_reset_card_drop: crossDrop.granted ? crossDrop.itemId : null,
    cross_reset_card_capped: Boolean(crossDrop.capped),
    thumbnail_url: publicAssetUrl('assets/cdn_webp/ql_shift_festival_drum.webp'),
    title: `${em('ql_shift_festival_drum', em('su_sparkle'))} CA TRỰC CHỦ QUÁN — QUẢNG BÁ LỄ HỘI PHỐ`,
    description: msg,
    message: msg,
  };
}

export async function startQuanliActiveShift(userId, shiftType = 'chef', opts = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) return { success: false, status: 200, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  const normType = normalizeShiftTypeInput(shiftType);
  if (!normType) {
    return {
      success: false,
      status: 400,
      error: 'INVALID_SHIFT_TYPE',
      message: 'Loại ca trực chỉ nhận: `chef` (Đứng Bếp), `vip` (Tiếp Đón Khách Quý), hoặc `festival` (Quảng Bá Lễ Hội).',
    };
  }

  return withQuanliLock(uid, async () => {
    const now = opts.now instanceof Date ? opts.now : new Date();
    const nowMs = now.getTime();
    const todayKey = getQuanliVnDateKey(now);
    const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;

    const [user, profile, pets, shops] = await Promise.all([
      loadUserRow(uid),
      ensureAndLoadProfile(uid),
      loadUserPets(uid),
      loadUserShops(uid),
    ]);
    if (!user) return { success: false, status: 200, error: 'USER_NOT_FOUND', message: 'Không tìm thấy hồ sơ tu sĩ.' };
    if (!shops.length) {
      return {
        success: false,
        status: 200,
        error: 'NO_SHOPS',
        message: 'Bạn cần mở ít nhất **1 Ô Quán** trong `/quanli` trước khi vào Ca Trực Chủ Quán!',
      };
    }
    if (profile.vacation_mode) {
      return {
        success: false,
        status: 200,
        error: 'VACATION_MODE_ACTIVE',
        message: 'Phố Thương Mại đang bật **Chế Độ Nghỉ Ngơi** — hãy tắt nghỉ phép trước khi vào ca trực!',
      };
    }

    const shiftsUsedToday = profile.active_shifts_date === todayKey
      ? Math.max(0, Number(profile.active_shifts_used || 0))
      : 0;
    if (shiftsUsedToday >= QUANLI_DAILY_ACTIVE_SHIFTS) {
      return {
        success: false,
        status: 200,
        error: 'DAILY_SHIFT_LIMIT_REACHED',
        shifts_used: shiftsUsedToday,
        daily_limit: QUANLI_DAILY_ACTIVE_SHIFTS,
        message: `Hôm nay bạn đã hoàn thành đủ **${QUANLI_DAILY_ACTIVE_SHIFTS}/${QUANLI_DAILY_ACTIVE_SHIFTS} Ca Trực Chủ Quán**! Hãy nghỉ ngơi và quay lại sau \`00:00 UTC+7\` nhé.`,
      };
    }

    const lastShiftMs = profile.last_shift_at ? new Date(profile.last_shift_at).getTime() : 0;
    if (lastShiftMs > 0 && nowMs - lastShiftMs < QUANLI_SHIFT_COOLDOWN_MS) {
      const remMs = QUANLI_SHIFT_COOLDOWN_MS - (nowMs - lastShiftMs);
      const remMin = Math.max(1, Math.ceil(remMs / 60000));
      return {
        success: false,
        status: 200,
        error: 'SHIFT_COOLDOWN_ACTIVE',
        cooldown_remaining_ms: remMs,
        cooldown_remaining_min: remMin,
        message: `Bạn vừa kết thúc ca trực gần đây — cần nghỉ ngơi thêm **${remMin} phút** trước khi bắt đầu ca tiếp theo!`,
      };
    }

    if (normType === 'festival') {
      return executeFestivalPromoShiftUnlocked(uid, user, profile, pets, shops, now, todayKey, shiftsUsedToday, opts);
    }

    const season = getCurrentQuanliSeason(now, getShopCfgSafe().seasonOverride);
    const existingPending = profile.active_shift_nonce_json && typeof profile.active_shift_nonce_json === 'object'
      ? profile.active_shift_nonce_json
      : null;
    const existingValid = existingPending
      && existingPending.expires_at
      && new Date(existingPending.expires_at).getTime() > nowMs;

    const cachedByType = existingValid && existingPending.scenarios && typeof existingPending.scenarios === 'object'
      ? existingPending.scenarios
      : {};

    let activeScenario = cachedByType[normType] || null;
    let expiresIso = existingValid ? existingPending.expires_at : new Date(nowMs + QUANLI_SHIFT_NONCE_TTL_MS).toISOString();
    if (!activeScenario) {
      activeScenario = buildTwoStepShiftScenario(normType, season.season_id, rng);
      const nextNonceObj = {
        ...activeScenario,
        expires_at: expiresIso,
        created_at: now.toISOString(),
        scenarios: {
          ...cachedByType,
          [normType]: activeScenario,
        },
      };
      const updRes = await updateProfileFields(uid, { active_shift_nonce_json: nextNonceObj });
      if (updRes?.error) {
        return {
          success: false,
          status: 500,
          error: 'SHIFT_START_SAVE_FAILED',
          message: 'Không thể khởi tạo phiên Ca Trực Chủ Quán lúc này.',
        };
      }
      profile.active_shift_nonce_json = nextNonceObj;
    } else if (existingPending.shift_type !== normType) {
      const switchedObj = {
        ...activeScenario,
        expires_at: expiresIso,
        created_at: existingPending.created_at || now.toISOString(),
        scenarios: cachedByType,
      };
      const updRes = await updateProfileFields(uid, { active_shift_nonce_json: switchedObj });
      if (updRes?.error) {
        return {
          success: false,
          status: 500,
          error: 'SHIFT_START_SAVE_FAILED',
          message: 'Không thể chuyển phiên Ca Trực Chủ Quán lúc này.',
        };
      }
      profile.active_shift_nonce_json = switchedObj;
    }

    const fp = normType === 'chef' ? await loadUserFishingProfileSafe(uid) : null;
    const freshFishCount = normType === 'chef'
      ? countBagTotalFish(fp?.fish_bag_json, fp?.aquarium_slots_json)
      : 0;
    const iconKey = normType === 'chef' ? 'ql_shift_chef' : 'ql_shift_vip_tea';
    const labelVi = normType === 'chef' ? 'ĐỨNG BẾP / PHA CHẾ' : 'TIẾP ĐÓN KHÁCH QUÝ';
    const indent1 = '\u00A0\u00A0↳';

    const choiceLines = activeScenario.choices.map((c, idx) => `• **Phương án ${idx + 1}:** ${c}`);
    const desc = [
      `• **Tình huống (${season.short_name}):** ${activeScenario.prompt_text}`,
      '',
      ...choiceLines,
      '',
      normType === 'chef'
        ? `• **Nguyên liệu tươi (\`/cauca\`):** Đang có **${freshFishCount} con cá** trong giỏ *(tùy chọn kèm 1 Cá Tươi để nhân **1.5×** thưởng Linh Thạch nóng!)*`
        : `• **Phần thưởng chọn chuẩn:** **200–600 LT** Tiền Tip + **+20đ Thiện Cảm** cho Nhân Viên Quán + **3h ×2 tỉ lệ mở Sổ Khách Quý**`,
      `${indent1} *Chọn phương án 1 / 2 / 3 bên dưới trong vòng 10 phút (tải lại không đổi đề).*`,
    ].join('\n');

    return {
      success: true,
      status: 200,
      step: 'choose',
      resolved: false,
      shift_type: normType,
      nonce: activeScenario.nonce,
      scenario_id: activeScenario.scenario_id,
      prompt_text: activeScenario.prompt_text,
      choices: activeScenario.choices,
      expires_at: expiresIso,
      fresh_fish_count: freshFishCount,
      can_use_fresh_fish: freshFishCount > 0,
      shifts_used: shiftsUsedToday,
      shifts_remaining: Math.max(0, QUANLI_DAILY_ACTIVE_SHIFTS - shiftsUsedToday),
      thumbnail_url: publicAssetUrl(`assets/cdn_webp/${iconKey}.webp`),
      title: `${em(iconKey, em('su_sparkle'))} CA TRỰC CHỦ QUÁN — ${labelVi}`,
      description: desc,
      message: desc,
    };
  });
}

export async function resolveQuanliActiveShift(userId, choiceIndex = 0, opts = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) return { success: false, status: 200, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };

  return withQuanliLock(uid, async () => {
    const now = opts.now instanceof Date ? opts.now : new Date();
    const nowMs = now.getTime();
    const nowIso = now.toISOString();
    const todayKey = getQuanliVnDateKey(now);

    const [user, profile, pets, shops] = await Promise.all([
      loadUserRow(uid),
      ensureAndLoadProfile(uid),
      loadUserPets(uid),
      loadUserShops(uid),
    ]);
    if (!user) return { success: false, status: 200, error: 'USER_NOT_FOUND', message: 'Không tìm thấy hồ sơ tu sĩ.' };
    if (!shops.length) {
      return { success: false, status: 200, error: 'NO_SHOPS', message: 'Bạn chưa mở quán nào trong `/quanli`!' };
    }
    if (profile.vacation_mode) {
      return {
        success: false,
        status: 200,
        error: 'VACATION_MODE_ACTIVE',
        message: 'Phố Thương Mại đang bật **Chế Độ Nghỉ Ngơi** — hãy tắt nghỉ phép trước khi chốt ca trực!',
      };
    }

    const shiftsUsedToday = profile.active_shifts_date === todayKey
      ? Math.max(0, Number(profile.active_shifts_used || 0))
      : 0;
    if (shiftsUsedToday >= QUANLI_DAILY_ACTIVE_SHIFTS) {
      return {
        success: false,
        status: 200,
        error: 'DAILY_SHIFT_LIMIT_REACHED',
        shifts_used: shiftsUsedToday,
        daily_limit: QUANLI_DAILY_ACTIVE_SHIFTS,
        message: `Hôm nay bạn đã dùng hết **${QUANLI_DAILY_ACTIVE_SHIFTS}/${QUANLI_DAILY_ACTIVE_SHIFTS} Ca Trực Chủ Quán**!`,
      };
    }

    const lastShiftMs = profile.last_shift_at ? new Date(profile.last_shift_at).getTime() : 0;
    if (lastShiftMs > 0 && nowMs - lastShiftMs < QUANLI_SHIFT_COOLDOWN_MS) {
      const remMs = QUANLI_SHIFT_COOLDOWN_MS - (nowMs - lastShiftMs);
      return {
        success: false,
        status: 200,
        error: 'SHIFT_COOLDOWN_ACTIVE',
        cooldown_remaining_ms: remMs,
        cooldown_remaining_min: Math.max(1, Math.ceil(remMs / 60000)),
        message: `Cần chờ thêm **${Math.max(1, Math.ceil(remMs / 60000))} phút** hồi chiêu trước ca trực tiếp theo!`,
      };
    }

    const explicitFestival = normalizeShiftTypeInput(opts.shiftType || opts.shift_type || '') === 'festival';
    if (explicitFestival) {
      return executeFestivalPromoShiftUnlocked(uid, user, profile, pets, shops, now, todayKey, shiftsUsedToday, opts);
    }

    const pending = profile.active_shift_nonce_json && typeof profile.active_shift_nonce_json === 'object'
      ? profile.active_shift_nonce_json
      : null;
    if (!pending || !pending.expires_at || new Date(pending.expires_at).getTime() <= nowMs) {
      return {
        success: false,
        status: 200,
        error: 'SHIFT_EXPIRED_OR_NOT_STARTED',
        message: 'Phiên ca trực chưa mở hoặc đã quá hạn 10 phút — hãy bấm chọn lại Ca Trực để nhận tình huống mới!',
      };
    }
    if (opts.nonce && String(opts.nonce).trim() !== String(pending.nonce)) {
      return {
        success: false,
        status: 200,
        error: 'INVALID_SHIFT_NONCE',
        message: 'Mã phiên ca trực không khớp hoặc đã được xử lý trước đó!',
      };
    }

    const parsedIdx = Number(choiceIndex);
    if (!Number.isInteger(parsedIdx) || parsedIdx < 0 || parsedIdx > 2) {
      return {
        success: false,
        status: 400,
        error: 'INVALID_CHOICE_INDEX',
        message: 'Lựa chọn phương án phải là `0`, `1`, hoặc `2`.',
      };
    }

    const shiftType = pending.shift_type === 'vip' ? 'vip' : 'chef';
    const wantFreshFish = shiftType === 'chef' && Boolean(opts.useFreshFish ?? opts.use_fresh_fish);
    const preferredFishId = opts.fishId || opts.fish_id || null;
    if (wantFreshFish) {
      const fpCheck = await loadUserFishingProfileSafe(uid);
      if (countBagTotalFish(fpCheck?.fish_bag_json, fpCheck?.aquarium_slots_json) <= 0) {
        return {
          success: false,
          status: 200,
          error: 'NO_FRESH_FISH',
          message: 'Giỏ cá `/cauca` hiện không còn cá dư ngoài Bể Thủy Cung, không thể dùng tùy chọn Cá Tươi `1.5×`! Hãy câu thêm cá trước hoặc chọn nấu thường.',
        };
      }
      if (preferredFishId) {
        const cleanPref = String(preferredFishId).trim();
        if (!FISH_BY_ID[cleanPref]) {
          return {
            success: false,
            status: 200,
            error: 'PREFERRED_FISH_NOT_FOUND',
            message: `Loài cá \`${cleanPref}\` không hợp lệ để đưa vào Ca Trực Bếp Trưởng!`,
          };
        }
        let parsedCheckBag = fpCheck?.fish_bag_json;
        if (typeof parsedCheckBag === 'string') {
          try { parsedCheckBag = JSON.parse(parsedCheckBag); } catch { parsedCheckBag = {}; }
        }
        const rawPref = parsedCheckBag?.[cleanPref];
        const prefQty = typeof rawPref === 'number' ? Math.floor(rawPref) : Math.floor(Number(rawPref?.qty ?? rawPref?.count ?? 0));
        const prefReserved = getQuanliAquariumReservedSet(fpCheck?.aquarium_slots_json).has(cleanPref) ? 1 : 0;
        if (Math.max(0, prefQty - prefReserved) <= 0) {
          return {
            success: false,
            status: 200,
            error: 'PREFERRED_FISH_NOT_FOUND',
            message: `Bạn không còn cá **${FISH_BY_ID[cleanPref].name}** khả dụng ngoài Bể Thủy Cung để dùng cho Ca Trực!`,
          };
        }
      }
    }

    await settleUserShopsLazy(uid, now, { profile, pets, shops, persist: true });

    const shopCfg = getShopCfgSafe();
    const activePet = pets.find((p) => p.is_active) || pets[0] || null;
    const isHn = resolvePetBudgetTierKey(activePet || {}) === 'hon_nguyen';
    const totalShopRanks = shops.reduce((sum, s) => {
      const m = computeShopEconomyMetrics(s, { cfg: shopCfg, isHonNguyenActive: isHn });
      return sum + Number(m.rankInfo.rank || 1);
    }, 0);
    const rankFrac = Math.min(1, Math.max(0, (Math.max(1, totalShopRanks) - 1) / 19));

    const isCorrect = parsedIdx === Number(pending.correctIdx);
    const nextShiftsUsed = shiftsUsedToday + 1;

    const prevProfileSnapshot = {
      active_shifts_date: profile.active_shifts_date ?? null,
      active_shifts_used: Number(profile.active_shifts_used || 0),
      last_shift_at: profile.last_shift_at ?? null,
      active_shift_nonce_json: profile.active_shift_nonce_json ?? null,
      active_boost_until: profile.active_boost_until ?? null,
      active_boost_lt_pct: Number(profile.active_boost_lt_pct || 0),
      active_guestbook_2x_until: profile.active_guestbook_2x_until ?? null,
    };

    const profilePatch = {
      active_shifts_date: todayKey,
      active_shifts_used: nextShiftsUsed,
      last_shift_at: nowIso,
      active_shift_nonce_json: null,
    };

    if (isCorrect) {
      if (shiftType === 'chef') {
        const prevBoostMs = profile.active_boost_until ? new Date(profile.active_boost_until).getTime() : 0;
        const baseBoostMs = prevBoostMs > nowMs ? prevBoostMs : nowMs;
        const nextBoostMs = Math.min(nowMs + QUANLI_SHIFT_MAX_STACK_MS, baseBoostMs + QUANLI_SHIFT_BUFF_DURATION_MS);
        profilePatch.active_boost_until = new Date(nextBoostMs).toISOString();
        profilePatch.active_boost_lt_pct = 30;
      } else {
        const prevGbMs = profile.active_guestbook_2x_until ? new Date(profile.active_guestbook_2x_until).getTime() : 0;
        const baseGbMs = prevGbMs > nowMs ? prevGbMs : nowMs;
        const nextGbMs = Math.min(nowMs + QUANLI_SHIFT_MAX_STACK_MS, baseGbMs + QUANLI_SHIFT_BUFF_DURATION_MS);
        profilePatch.active_guestbook_2x_until = new Date(nextGbMs).toISOString();
      }
    }

    // Chốt profilePatch TRƯỚC khi trừ cá / cộng Thiện Cảm / cộng LT
    const updRes = await updateProfileFields(uid, profilePatch);
    if (updRes?.error) {
      return {
        success: false,
        status: 500,
        error: 'SHIFT_RESOLVE_FAILED',
        message: 'Không thể chốt kết quả Ca Trực lúc này.',
      };
    }
    Object.assign(profile, profilePatch);

    let consumedFish = null;
    if (wantFreshFish) {
      const fishRes = await consumeOneFreshFishForShift(uid, preferredFishId);
      if (!fishRes.ok) {
        await updateProfileFields(uid, prevProfileSnapshot);
        Object.assign(profile, prevProfileSnapshot);
        const errMsg = fishRes.error === 'PREFERRED_FISH_NOT_FOUND'
          ? 'Không tìm thấy loài cá tươi đã chọn ngoài Bể Thủy Cung để dùng trong Ca Trực!'
          : 'Giỏ cá `/cauca` không còn cá khả dụng ngoài Bể Thủy Cung để nhận thưởng `1.5×`!';
        return {
          success: false,
          status: 200,
          error: fishRes.error || 'NO_FRESH_FISH',
          message: errMsg,
        };
      }
      consumedFish = fishRes;
    }

    let rewardLt = 0;
    const staffBondPets = [];
    if (isCorrect) {
      if (shiftType === 'chef') {
        const baseChefLt = Math.min(450, Math.max(150, Math.round(150 + 300 * rankFrac)));
        rewardLt = consumedFish ? Math.round(baseChefLt * 1.5) : baseChefLt;
      } else {
        rewardLt = Math.min(600, Math.max(200, Math.round(200 + 400 * rankFrac)));

        const staffByShop = await loadShopStaffMap(shops, pets);
        const rewardedPetIds = new Set();
        for (const list of staffByShop.values()) {
          for (const st of list) {
            const sp = st?.pet;
            if (!sp || rewardedPetIds.has(Number(sp.pet_id))) continue;
            rewardedPetIds.add(Number(sp.pet_id));
            const bs = computeBondTierState(sp);
            const newPtsRaw = await atomicAddPetBondPoints(sp.pet_id, 20, bs.maxPoints, uid);
            const resolvedPts = newPtsRaw !== null && newPtsRaw !== undefined
              ? Math.min(bs.maxPoints, Number(newPtsRaw))
              : Math.min(bs.maxPoints, Number(sp.affection_points || 0) + 20);
            const nextBs = computeBondTierState(sp, resolvedPts);
            sp.affection_points = resolvedPts;
            if (nextBs.tier > Number(sp.affection_tier || 0)) {
              sp.affection_tier = nextBs.tier;
              if (!supabase) {
                const memP = (memQuanliStore.pets.get(String(uid)) || []).find((x) => Number(x.pet_id) === Number(sp.pet_id));
                if (memP) memP.affection_tier = nextBs.tier;
              } else {
                try {
                  await supabase.from('user_pets').update({ affection_tier: nextBs.tier }).eq('pet_id', Number(sp.pet_id));
                } catch {}
              }
            }
            staffBondPets.push(sp.pet_name || sp.pet_type);
          }
        }
      }
    }

    let nextUserLt = Number(user.linh_thach || 0);
    if (!supabase) {
      if (rewardLt > 0) {
        user.linh_thach = nextUserLt + rewardLt;
        nextUserLt = user.linh_thach;
      }
    } else if (rewardLt > 0) {
      const ltRes = await adjustUserLinhThachAtomic(uid, rewardLt, { client: supabase });
      if (ltRes?.ok) {
        nextUserLt = ltRes.newBalance !== null && ltRes.newBalance !== undefined
          ? Number(ltRes.newBalance)
          : nextUserLt + rewardLt;
        user.linh_thach = nextUserLt;
      } else {
        rewardLt = 0;
      }
    }

    const crossDrop = isCorrect ? await rollQuanliActiveShiftCrossDrop(uid, opts) : null;
    await recordManualQuanliQuestActivity(uid, 'resolve_active_shift', now, opts);

    const iconKey = shiftType === 'chef' ? 'ql_shift_chef' : 'ql_shift_vip_tea';
    const rightChoiceText = pending.choices?.[pending.correctIdx] || '';
    const msgLines = isCorrect
      ? [
          `${em(iconKey, em('su_sparkle'))} **XỬ LÝ XUẤT SẮC — HOÀN THÀNH CA TRỰC!**`,
          `• **Thưởng nóng:** **+${rewardLt.toLocaleString('vi-VN')}** ${em('su_linhthach')}${consumedFish ? ` *(đã nhân **1.5×** nhờ Cá Tươi **${consumedFish.fish_name}**)*` : ''}`,
          shiftType === 'chef'
            ? `• **Buff kích hoạt:** **Nhiệt Huyết Bếp Trưởng (+30% LT/h)** trong **3 giờ** *(tối đa cộng dồn 6h)*`
            : `• **Buff kích hoạt:** **2× Tỉ Lệ Mở Sổ Khách Quý** trong **3 giờ**${staffBondPets.length ? ` • **+20đ Thiện Cảm** cho Nhân Viên: ${staffBondPets.join(', ')}` : ''}`,
          `• **Ca trực hôm nay:** \`${nextShiftsUsed}/${QUANLI_DAILY_ACTIVE_SHIFTS}\` *(hồi chiêu ca kế tiếp: 30 phút)*`,
          crossDrop?.granted ? `• ${crossDrop.icon} **KỲ NGỘ CA TRỰC:** Nhặt được **+1 ${crossDrop.name}**!` : (crossDrop?.capped ? `• *Túi đã đầy 10/10 thẻ Reset chéo vừa rơi.*` : null),
        ].filter(Boolean)
      : [
          `${em('ui_warn', em(iconKey))} **CHƯA TRÚNG Ý KHÁCH — KẾT THÚC CA TRỰC**`,
          `• Đáp án chuẩn cho tình huống vừa rồi: *${rightChoiceText}*`,
          consumedFish ? `• *(Đã dùng 1× **${consumedFish.fish_name}** nhưng món chưa đạt chuẩn nên không nhận thưởng nóng)*` : null,
          `• **Ca trực hôm nay:** \`${nextShiftsUsed}/${QUANLI_DAILY_ACTIVE_SHIFTS}\` *(hồi chiêu ca kế tiếp: 30 phút)*`,
        ].filter(Boolean);

    const msg = msgLines.join('\n');
    return {
      success: true,
      status: 200,
      step: 'resolved',
      resolved: true,
      shift_type: shiftType,
      choice_index: parsedIdx,
      correct_index: Number(pending.correctIdx),
      is_correct: isCorrect,
      reward_lt: rewardLt,
      user_linh_thach: nextUserLt,
      used_fresh_fish: Boolean(consumedFish),
      consumed_fish: consumedFish,
      staff_bond_pets: staffBondPets,
      shifts_used: nextShiftsUsed,
      shifts_remaining: Math.max(0, QUANLI_DAILY_ACTIVE_SHIFTS - nextShiftsUsed),
      active_boost_until: profile.active_boost_until || null,
      active_guestbook_2x_until: profile.active_guestbook_2x_until || null,
      cross_reset_card_drop: crossDrop?.granted ? crossDrop.itemId : null,
      cross_reset_card_capped: Boolean(crossDrop?.capped),
      thumbnail_url: publicAssetUrl(`assets/cdn_webp/${iconKey}.webp`),
      title: `${em(iconKey, em('su_sparkle'))} KẾT QUẢ CA TRỰC — ${shiftType === 'chef' ? 'ĐỨNG BẾP' : 'TIẾP ĐÓN KHÁCH QUÝ'}`,
      description: msg,
      message: msg,
    };
  });
}

export async function activateQuanliSeaSupplyBox(userId, opts = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) return { success: false, status: 200, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };

  return withQuanliLock(uid, async () => {
    const now = opts.now instanceof Date ? opts.now : new Date();
    const nowMs = now.getTime();
    const [user, profile, pets, shops] = await Promise.all([
      loadUserRow(uid),
      ensureAndLoadProfile(uid),
      loadUserPets(uid),
      loadUserShops(uid),
    ]);
    if (!user) return { success: false, status: 200, error: 'USER_NOT_FOUND', message: 'Không tìm thấy hồ sơ tu sĩ.' };

    const skipInv = Boolean(opts.skipInventoryDeduct);
    if (!skipInv) {
      if (!supabase) {
        const inv = memQuanliStore.inventory.get(uid) || {};
        if (Number(inv.dish_tien_ngu_supply_box || 0) < 1) {
          return {
            success: false,
            status: 200,
            error: 'NO_SEA_SUPPLY_BOX',
            message: `Bạn chưa có ${em('dish_tien_ngu_supply_box')} **Hộp Tiếp Tế Tiên Ngư 24h** trong túi! Hãy chế biến tại Tiên Trù \`/cauca\` trước nhé.`,
          };
        }
        inv.dish_tien_ngu_supply_box = Math.max(0, Number(inv.dish_tien_ngu_supply_box || 0) - 1);
        memQuanliStore.inventory.set(uid, inv);
      } else {
        const invRes = await adjustInventoryQtyAtomic(uid, 'dish_tien_ngu_supply_box', 'consumable', -1, null, { client: supabase });
        if (!invRes.ok) {
          return {
            success: false,
            status: 200,
            error: 'NO_SEA_SUPPLY_BOX',
            message: `Bạn chưa có ${em('dish_tien_ngu_supply_box')} **Hộp Tiếp Tế Tiên Ngư 24h** trong túi! Hãy chế biến tại Tiên Trù \`/cauca\` trước nhé.`,
          };
        }
      }
    }

    if (shops.length > 0) {
      await settleUserShopsLazy(uid, now, { profile, pets, shops, persist: true });
    }

    const prevSeaMs = profile.sea_supply_until ? new Date(profile.sea_supply_until).getTime() : 0;
    const baseSeaMs = prevSeaMs > nowMs ? prevSeaMs : nowMs;
    const nextSeaMs = Math.min(nowMs + QUANLI_SEA_SUPPLY_MAX_STACK_MS, baseSeaMs + QUANLI_SEA_SUPPLY_DURATION_MS);
    const seaSupplyUntilIso = new Date(nextSeaMs).toISOString();

    const updRes = await updateProfileFields(uid, { sea_supply_until: seaSupplyUntilIso });
    if (updRes?.error) {
      if (!skipInv && supabase) {
        await adjustInventoryQtyAtomic(uid, 'dish_tien_ngu_supply_box', 'consumable', 1, null, { client: supabase }).catch(() => {});
      }
      return {
        success: false,
        status: 500,
        error: 'SEA_SUPPLY_SAVE_FAILED',
        message: 'Không thể kích hoạt Hộp Tiếp Tế Tiên Ngư 24h lúc này.',
      };
    }
    profile.sea_supply_until = seaSupplyUntilIso;

    if (supabase && !skipInv) {
      import('./inventoryService.js').then((m) => m.invalidateInventoryCache?.(uid)).catch(() => {});
    }

    const totalHrs = Number(((nextSeaMs - nowMs) / HOUR_MS).toFixed(1));
    const msg = [
      `${em('dish_tien_ngu_supply_box', em('su_sparkle'))} **ĐÃ MỞ GÓI TIẾP TẾ TIÊN NGƯ 24H!**`,
      `• **Hiệu ứng toàn phố:** **+25% Doanh Thu LT & +25% Tỉ Lệ VIP** cho mọi quán đang mở`,
      `• **Ưu đãi Ẩm Thực & Hải Sản:** Cộng thêm **+8% LT** *(tổng **+33% LT**)* cho Quán Hải Sản, Thịt Nướng, Lẩu Dược, Trà Sữa, Kem Tuyết, Linh Quả, Trà Hoa & Chợ Đêm!`,
      `• **Thời hạn hiệu lực:** Còn **${totalHrs} giờ** *(cộng dồn tối đa 48h)*`,
    ].join('\n');

    return {
      success: true,
      status: 200,
      item_id: 'dish_tien_ngu_supply_box',
      sea_supply_until: seaSupplyUntilIso,
      duration_hours: totalHrs,
      thumbnail_url: publicAssetUrl('assets/items/dish_tien_ngu_supply_box.webp'),
      title: `${em('dish_tien_ngu_supply_box', em('su_sparkle'))} TIẾP TẾ TIÊN NGƯ 24H — /QUANLI`,
      description: msg,
      message: msg,
    };
  });
}

export async function getQuanliLogs(userId, options = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) return { success: false, status: 200, error: 'INVALID_USER_ID', message: 'ID không hợp lệ.' };
  const profile = await ensureAndLoadProfile(uid);
  const shops = await loadUserShops(uid);
  const gbSummary = summarizeGuestbookProgress(profile.guestbook_json);

  const recentLines = [];
  for (const s of shops) {
    const shopName = V20_SHOP_BY_ID[s.shop_type]?.short_name || s.shop_type;
    for (const v of (Array.isArray(s.recent_visits) ? s.recent_visits : []).slice(0, 6)) {
      const tag = v.is_fuyumi ? '[CAMEO FUYUMI]' : v.is_hon_nguyen ? '[HỒN NGUYÊN VIP]' : v.is_real_player_vip ? '[KHÁCH THẬT]' : '[VIP]';
      recentLines.push(`• **${shopName}** — ${tag} **${v.pet_name || v.pet_type}** (+**${Number(v.tip_lt || v.spent_lt || 0).toLocaleString('vi-VN')} LT**)`);
    }
  }

  const titleNameMap = new Map(V20_MERCHANT_TITLES.map((t) => [t.id, t.name]));
  const unlockedTitleNames = (Array.isArray(profile.unlocked_merchant_titles) ? profile.unlocked_merchant_titles : [])
    .map((tid) => titleNameMap.get(tid) || tid);
  const description = [
    `• **Sổ Khách Quý:** \`${gbSummary.unique_count}/${gbSummary.total_guestbook_slots}\` • **Lượt VIP:** ${gbSummary.total_vip_visits} • **Tip VIP:** ${gbSummary.total_vip_tips.toLocaleString('vi-VN')} LT`,
    `• **Danh Hiệu Thương Hội đã mở:** ${unlockedTitleNames.length ? unlockedTitleNames.join(', ') : 'Chưa mở'}`,
    '',
    '**LƯỢT KHÁCH NỔI BẬT GẦN ĐÂY**',
    ...(recentLines.length ? recentLines.slice(0, 15) : ['• *Chưa có lượt khách VIP nổi bật nào được ghi nhận.*']),
  ].join('\n');

  return {
    success: true,
    status: 200,
    user_id: uid,
    guestbook_summary: gbSummary,
    guestbook_json: profile.guestbook_json || {},
    unlocked_merchant_titles: profile.unlocked_merchant_titles || [],
    recent_visits: recentLines,
    title: `${em('shop_guestbook', em('su_wiki_scroll'))} SỔ KHÁCH QUÝ & NHẬT KÝ QUÁN`,
    description,
    message: description,
  };
}

export async function getQuanliWiki(options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const season = getCurrentQuanliSeason(now);
  const trend = getWeeklyHotTrend(now);
  const indent1 = '\u00A0\u00A0↳';

  const shopLines = V20_SHOPS.map((s) =>
    `• ${em(s.emoji_key, em('su_sparkle'))} **${s.name}** (\`${s.shop_id}\`) • Mùa này: \`×${Number(s.seasons[season.season_id]).toFixed(2)}\`\n${indent1} Hợp gu: ${s.strong_desc} | Kỵ: ${s.weak_desc}`,
  );
  const description = [
    `• **Mùa Hiện Tại:** **${season.name}** *(xoay mỗi 00:00 Thứ Hai UTC+7)*`,
    `• **Xu Hướng Tuần:** **${trend.name}** — ${trend.desc}`,
    `• **Chuỗi Mùa (28 ngày/năm):** Xuân -> Hạ -> Thu -> Đông (7 ngày/mùa)`,
    '',
    '**CẨM NANG 12 QUÁN PHỐ THƯƠNG MẠI**',
    ...shopLines,
  ].join('\n').slice(0, 3950);

  return {
    success: true,
    status: 200,
    season,
    weekly_trend: trend,
    shops: V20_SHOPS,
    ranks: V20_SHOP_RANKS,
    species_labels: SPECIES_LABELS_VI,
    title: `${em('su_wiki_scroll')} CẨM NANG /QUANLI — PHỐ THƯƠNG MẠI TIÊN GIỚI`,
    description,
    message: description,
  };
}

export async function togglePetAllowance(userId, mode = 'off', petId = null, options = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) return { success: false, status: 200, error: 'INVALID_USER_ID', message: 'ID không hợp lệ.' };
  const cleanMode = normalizeAllowanceMode(mode);
  if (!['off', 'min', 'max', 'cp'].includes(cleanMode)) {
    return { success: false, status: 200, error: 'INVALID_ALLOWANCE_MODE', message: 'Chế độ tự động chỉ nhận: `Tắt`, `Tối thiểu`, `Vừa đủ`, hoặc `Tối đa`.' };
  }

  return withQuanliLock(uid, async () => {
    const pets = await loadUserPets(uid);
    const trimmedPetId = String(petId ?? '').trim();
    const pet = trimmedPetId
      ? resolveUserPet(pets, trimmedPetId)
      : (pets.find((p) => p.is_active) || pets[0]);
    if (!pet) return { success: false, status: 200, error: 'PET_NOT_FOUND', message: trimmedPetId ? `Không tìm thấy Linh Thú khớp \`${trimmedPetId}\`.` : 'Không tìm thấy Linh Thú.' };

    const budget = computePetDailyBudget(pet, null, getShopCfgSafe());
    const dailyVal = cleanMode === 'max' ? budget.max : cleanMode === 'cp' ? budget.target : cleanMode === 'min' ? budget.min : 0;

    if (!supabase) {
      pet.auto_allowance_mode = cleanMode;
      pet.auto_allowance_daily = dailyVal;
    } else {
      await supabase
        .from('user_pets')
        .update({ auto_allowance_mode: cleanMode, auto_allowance_daily: dailyVal })
        .eq('pet_id', pet.pet_id);
      pet.auto_allowance_mode = cleanMode;
      pet.auto_allowance_daily = dailyVal;
    }

    return {
      success: true,
      status: 200,
      pet_id: pet.pet_id,
      auto_allowance_mode: cleanMode,
      auto_allowance_daily: dailyVal,
      message: `${em('pet_wallet_pouch', em('su_linhthach'))} Đã đặt Tự Động Cấp Ví Tiêu Vặt cho **${pet.pet_name}**: **${formatAllowanceModeVi(cleanMode)}** (${dailyVal > 0 ? `${dailyVal.toLocaleString('vi-VN')} LT/ngày` : 'Tắt'}).`,
    };
  });
}

function formatVnDateTimeShort(isoOrDate) {
  if (!isoOrDate) return '';
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return '';
  const vn = new Date(d.getTime() + VN_OFFSET_MS);
  const dd = String(vn.getUTCDate()).padStart(2, '0');
  const mm = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const hh = String(vn.getUTCHours()).padStart(2, '0');
  const mi = String(vn.getUTCMinutes()).padStart(2, '0');
  return `${dd}/${mm} ${hh}:${mi}`;
}

export async function getPetShoppingLogs(userId, options = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) return { success: false, status: 200, error: 'INVALID_USER_ID', message: 'ID không hợp lệ.' };
  const profile = await ensureAndLoadProfile(uid);
  const pets = await loadUserPets(uid);
  const pet = pets.find((p) => p.is_active) || pets[0] || null;
  if (!pet) {
    const isVacationNoPet = Boolean(profile?.vacation_mode);
    return {
      success: true,
      status: 200,
      user_id: uid,
      has_pet: false,
      shopping_paused: isVacationNoPet,
      pause_reason: isVacationNoPet ? 'vacation_mode' : null,
      vacation_started_at: isVacationNoPet ? (profile?.vacation_started_at || null) : null,
      message: 'Chưa có Linh Thú nào để xem nhật ký dạo phố.',
    };
  }
  const activeState = await getActivePetDiscontentState(uid, options);
  const summary = pet.last_shop_summary || {};
  const petStatus = String(pet.status || 'ready').toLowerCase();
  const isVacation = Boolean(profile?.vacation_mode);
  const vacationStartedAt = isVacation ? (profile?.vacation_started_at || null) : null;
  let pauseReason = null;
  if (isVacation) {
    pauseReason = 'vacation_mode';
  } else if (petStatus === 'exploring') {
    pauseReason = 'exploring';
  } else if (petStatus === 'injured') {
    pauseReason = 'injured';
  }
  const shoppingPaused = pauseReason !== null;

  let statusLine;
  if (pauseReason === 'vacation_mode') {
    const startedLabel = formatVnDateTimeShort(vacationStartedAt);
    const sinceText = startedLabel ? ` từ \`${startedLabel}\`` : '';
    statusLine = `• **Trạng Thái Dạo Phố:** ${uiEm('ui_warn')} **Đang tạm dừng** *(Chế độ Nghỉ Phép${sinceText} — 0 lỗ, 0 Độ Khó Chịu)*`;
  } else if (pauseReason === 'exploring') {
    statusLine = `• **Trạng Thái Dạo Phố:** ${uiEm('ui_warn')} **Đang tạm dừng** *(Linh Thú đang đi Thám Hiểm \`/explorer\` — tạm đóng băng Độ Khó Chịu)*`;
  } else if (pauseReason === 'injured') {
    statusLine = `• **Trạng Thái Dạo Phố:** ${uiEm('ui_warn')} **Đang tạm dừng** *(Linh Thú đang Bị Thương — tạm đóng băng dạo phố & Độ Khó Chịu)*`;
  } else {
    statusLine = `• **Trạng Thái Dạo Phố:** ${uiEm('ui_check')} **Đang hoạt động** *(Tự động dạo phố & chốt ngân sách hằng ngày)*`;
  }

  const indent1 = '\u00A0\u00A0↳';
  const logPetIsHn = Boolean(pet.is_hon_nguyen || pet.hon_nguyen_at);
  const logHnPortraitUrl = logPetIsHn ? getHonNguyenPortraitUrl(pet.pet_type) : null;
  const desc = [
    `• ${petEmoji(pet.pet_type, em('su_pet_paw'), { isEvolved: Boolean(pet.is_evolved), isHonNguyen: logPetIsHn })} **Linh Thú:** **${pet.pet_name}** — Độ Khó Chịu: \`${activeState.discontent}%\``,
    `${indent1} Ví Bé: **${Number(pet.wallet_lt || 0).toLocaleString('vi-VN')} LT** • Quỹ Khóa V2.0: **${Number(profile.locked_pet_wallet_lt || 0).toLocaleString('vi-VN')} LT** • Tổng đã tiêu: **${Number(pet.total_spent_lt || 0).toLocaleString('vi-VN')} LT**`,
    statusLine,
    summary?.date
      ? `• **Chuyến gần nhất (${summary.date}):** Ghé **${summary.shop_name || summary.shop_type}** • Tiêu **${Number(summary.spent_total || 0).toLocaleString('vi-VN')} LT** *(Hoàn ${Number(summary.cashback_lt || 0).toLocaleString('vi-VN')} LT • +${summary.bond_delta || 0} Bond)*`
      : '• **Chuyến gần nhất:** *Chưa có giao dịch dạo phố nào.*',
  ].join('\n');

  return {
    success: true,
    status: 200,
    user_id: uid,
    has_pet: true,
    pet_id: pet.pet_id,
    discontent: activeState.discontent,
    penalty_pct: activeState.penaltyPct,
    wallet_lt: Number(pet.wallet_lt || 0),
    locked_pet_wallet_lt: Number(profile.locked_pet_wallet_lt || 0),
    total_spent_lt: Number(pet.total_spent_lt || 0),
    shopping_paused: shoppingPaused,
    pause_reason: pauseReason,
    vacation_started_at: vacationStartedAt,
    last_shop_summary: summary,
    active_souvenir_buffs: pet.active_souvenir_buffs || [],
    ...(logHnPortraitUrl ? { thumbnail_url: logHnPortraitUrl, author_icon_url: logHnPortraitUrl } : {}),
    description: desc,
    message: desc,
  };
}

export { getPetShoppingLogs as getPetShoppingLog };

// =========================================================================
// FU-ADMIN SYNC ENDPOINTS (/api/admin/quanli/*)
// =========================================================================
export async function getAdminQuanliOverview(options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const season = getCurrentQuanliSeason(now);
  const trend = getWeeklyHotTrend(now);

  if (!supabase) {
    let totalShops = 0;
    let totalLockedLt = 0;
    for (const sList of memQuanliStore.shops.values()) totalShops += sList.length;
    for (const p of memQuanliStore.profiles.values()) totalLockedLt += Number(p.locked_pet_wallet_lt || 0);
    return {
      ok: true,
      success: true,
      status: 200,
      season,
      weekly_trend: trend,
      total_profiles: memQuanliStore.profiles.size,
      total_shops: totalShops,
      total_locked_pet_wallet_lt: totalLockedLt,
      top_merchants: await getQuanliLeaderboardRows(new Set()),
    };
  }

  const [{ count: profileCount }, { count: shopCount }, { data: topRows }] = await Promise.all([
    supabase.from('user_quanli_profiles').select('user_id', { count: 'exact', head: true }),
    supabase.from('user_shops').select('shop_id', { count: 'exact', head: true }),
    supabase.from('user_quanli_profiles').select('user_id, merchant_score, locked_pet_wallet_lt, vacation_mode').order('merchant_score', { ascending: false }).limit(20),
  ]);

  return {
    ok: true,
    success: true,
    status: 200,
    season,
    weekly_trend: trend,
    total_profiles: Number(profileCount || 0),
    total_shops: Number(shopCount || 0),
    top_merchants: topRows || [],
  };
}

export async function adminUpdateQuanliUser(userId, body = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) return { ok: false, success: false, status: 400, error: 'INVALID_USER_ID', message: 'Invalid user ID' };

  return withQuanliLock(uid, async () => {
    const now = body.now instanceof Date ? body.now : new Date();
    const profile = await ensureAndLoadProfile(uid);
    const pets = await loadUserPets(uid);
    const activePet = pets.find((p) => p.is_active) || pets[0] || null;
    const patch = {};

    if (body.add_locked_pet_wallet_lt !== undefined) {
      patch.locked_pet_wallet_lt = Math.max(0, Number(profile.locked_pet_wallet_lt || 0) + Math.floor(Number(body.add_locked_pet_wallet_lt) || 0));
    }
    if (body.locked_pet_wallet_lt !== undefined) {
      patch.locked_pet_wallet_lt = Math.max(0, Math.floor(Number(body.locked_pet_wallet_lt) || 0));
    }
    if (body.vacation_mode !== undefined) {
      const nextVacation = Boolean(body.vacation_mode);
      const prevVacation = Boolean(profile.vacation_mode);
      if (prevVacation !== nextVacation) {
        const shops = await loadUserShops(uid);
        if (!prevVacation && nextVacation) {
          await settleUserShopsLazy(uid, now, { profile, pets, shops, persist: true });
          await settleActivePetShoppingAndDiscontent(uid, { now, profile, pets, skipLock: true });
        } else if (prevVacation && !nextVacation) {
          await settleUserShopsLazy(uid, now, { profile, pets, shops, persist: true });
          await settleActivePetShoppingAndDiscontent(uid, { now, profile, pets, skipLock: true, forceAdvanceFrozen: true });
          const nowIso = now.toISOString();
          if (activePet && activePet.last_shopping_settled_at !== nowIso) {
            if (supabase) {
              const { error: petClockErr } = await supabase
                .from('user_pets')
                .update({ last_shopping_settled_at: nowIso })
                .eq('pet_id', activePet.pet_id);
              if (petClockErr) throw petClockErr;
            }
            activePet.last_shopping_settled_at = nowIso;
          }
        }
        patch.vacation_started_at = nextVacation ? now.toISOString() : null;
      }
      patch.vacation_mode = nextVacation;
    }
    if (Object.keys(patch).length > 0) {
      await updateProfileFields(uid, patch);
      Object.assign(profile, patch);
    }

    if (activePet && (body.discontent !== undefined || body.wallet_lt !== undefined)) {
      const petPatch = {};
      if (body.discontent !== undefined) {
        petPatch.discontent = Math.min(100, Math.max(0, Math.floor(Number(body.discontent) || 0)));
      }
      if (body.wallet_lt !== undefined) {
        petPatch.wallet_lt = Math.max(0, Math.floor(Number(body.wallet_lt) || 0));
      }
      if (!supabase) {
        Object.assign(activePet, petPatch);
      } else {
        await supabase.from('user_pets').update(petPatch).eq('pet_id', activePet.pet_id);
        Object.assign(activePet, petPatch);
      }
    }

    await invalidateDungeonCacheSafe(uid);
    return {
      ok: true,
      success: true,
      status: 200,
      user_id: uid,
      profile,
      active_pet: activePet ? { pet_id: activePet.pet_id, discontent: activePet.discontent, wallet_lt: activePet.wallet_lt } : null,
      shops: await loadUserShops(uid),
    };
  });
}

export { getCurrentQuanliSeason, getQuanliWeekKey, getQuanliVnDateKey, PET_TASTE_BY_TYPE, PET_SPECIES_BY_TYPE, GUESTBOOK_ENTRIES };
