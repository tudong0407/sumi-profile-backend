/**
 * src/services/questService.js
 * Hệ thống Nhiệm Vụ Ngày xoay vòng & Tháp Thí Luyện 500 Tầng (/nhiemvu):
 * - 5 Nhiệm Vụ Hàng Ngày (UTC+7): 2 cố định (/daily, 150 EXP) + 3 xoay vòng ngẫu nhiên từ Pool 10 hoạt động.
 *   Thưởng +10% (17/22/28... LT + mốc 5/5: +130 LT + 1 Vé Pháp Bảo + 1 Tinh Thạch + 1 Đá Khắc Ấn).
 * - 3 Hợp Đồng Tuần (Reset Thứ Hai 00:00 UTC+7).
 * - Tháp Thí Luyện PvE 500 Tầng: đường cong lực chiến 1k → ~225k, Chân Thần + Ultimate (thử lửa F150, F200+ 20–60%, Boss F400+ 100%), Linh Vực F45+, Thần Thức F90+, Thần Cảnh F160+, random ±8% (Boss 0.96–1.08x).
 */

import { supabase as _supabase } from '../config/supabase.js';
import { withGlobalUserLock } from '../utils/userMutex.js';
import { adjustUserLinhThachAtomic, adjustInventoryQtyAtomic } from '../utils/atomicLedger.js';
let supabase = _supabase;
import {
  PET_CATALOG,
  PET_BY_TYPE,
  EQUIPMENT_CATALOG,
  EQUIPMENT_BY_ID,
  DOMAIN_CATALOG,
  DOMAIN_BY_ID,
  DIVINE_SENSE_CATALOG,
  DIVINE_SENSE_BY_ID,
  DIVINE_REALM_CATALOG,
  DIVINE_REALM_BY_ID,
  ALL_PET_EVOLUTIONS,
  ALL_V20_HON_NGUYEN_BY_PET,
  WEEKLY_CONTRACTS_CONFIG,
  computeCosmeticBuffTotals,
  resolveItemMaxStack,
} from '../data/catalog.js';
import {
  rollCrossModeResetCard,
  grantInventoryItemCapped,
  tryGrantResetCardDrop,
  RESET_CARD_NAMES,
} from '../data/v23ResetDropCatalog.js';
import {
  resolveFixedTowerSpec,
  getSoloTowerFloorPreview,
} from '../data/v22TowerCatalog.js';
import { invalidateInventoryCache } from './inventoryService.js';
import { em, uiEm } from '../config/emojiHelper.js';
import { sanitizeUserId, ensureUserInitialized, pickCleanDisplayValue } from './profileService.js';
import { compileCombatant } from './battleEngine/statsCompiler.js';
import { simulateBattle } from './battleEngine/battleService.js';
import { doesDomainMatchElement } from './battleEngine/setBonusEngine.js';
import { getEffectiveLuckAndFortune } from './luckAndFortuneService.js';
import { getActivePetBondBuffs, applyAllSourceLtBonus, grantCombatBondPoints } from './petBondService.js';
import { getRuntimeConfig } from './runtimeConfigService.js';
import { getActivePetDiscontentState } from './quanliService.js';

export const DAILY_QUEST_EXP_TARGET = 150;
export const DAILY_QUEST_WINS_TARGET = 3;
export const DAILY_QUEST_BATTLE_TARGET = DAILY_QUEST_WINS_TARGET;
export const DAILY_QUEST_JOBS_TARGET = 2;
export const DAILY_QUEST_ACTIVITY_TARGET = 1;
export const DAILY_QUEST_REWARD_LT = 400;
export const WEEKLY_CONTRACT_BONUS_LT = WEEKLY_CONTRACTS_CONFIG.bonus.rewardLt;
export const TOWER_RESET_DAILY_USE_CAP = 15;
export const ACTIVE_MINIGAME_QUEST_COMMANDS = Object.freeze(['coinflip', 'bet', 'thutrieu']);
export const PRUNED_MINIGAME_COMMANDS = Object.freeze(['dothach', 'blackjack', 'slots', 'crash']);

export const FIXED_DAILY_QUESTS = {
  daily: { id: 'daily', name: 'Điểm danh /daily hôm nay', target: 1, rewardLt: 70 },
  exp: { id: 'exp', name: `Tích lũy ${DAILY_QUEST_EXP_TARGET} EXP Chat/Voice`, target: DAILY_QUEST_EXP_TARGET, rewardLt: 85 },
};

export const ROTATING_DAILY_QUEST_POOL = [
  { id: 'wins', name: `Chiến thắng ${DAILY_QUEST_WINS_TARGET} trận /battle hoặc Tháp`, target: DAILY_QUEST_WINS_TARGET, rewardLt: 100 },
  { id: 'tower', name: 'Khiêu chiến 2 lượt Tháp Thí Luyện', target: 2, rewardLt: 95 },
  { id: 'jobs', name: `Hoàn thành ${DAILY_QUEST_JOBS_TARGET} ca Làm Việc (/job)`, target: DAILY_QUEST_JOBS_TARGET, rewardLt: 85 },
  { id: 'roll', name: 'Triệu hồi /roll ít nhất 1 lượt', target: 1, rewardLt: 80 },
  { id: 'farm', name: 'Trồng hoặc chăm sóc /farm 1 lần', target: 1, rewardLt: 85 },
  { id: 'minigame', name: 'Chơi 2 lượt /coinflip, /bet hoặc /thutrieu', target: 2, rewardLt: 85 },
  { id: 'explorer', name: 'Khởi hành hoặc nhận quà /explorer 1 lần', target: 1, rewardLt: 95 },
  { id: 'craft', name: 'Thực hiện 1 lần /enchant hoặc /dismantle', target: 1, rewardLt: 85 },
  { id: 'shop', name: 'Mua 1 vật phẩm tại /shop (hoặc Shop Ngày)', target: 1, rewardLt: 80 },
  { id: 'battles', name: 'Tham gia 3 trận /battle bất kỳ', target: 3, rewardLt: 90 },
  { id: 'quanli', name: 'Quản lý Phố Thương Mại hoặc cấp Ví Pet (/quanli)', target: 1, rewardLt: 95 },
];

export const ALL_DAILY_QUESTS_BY_ID = Object.fromEntries([
  ...Object.values(FIXED_DAILY_QUESTS).map((q) => [q.id, q]),
  ...ROTATING_DAILY_QUEST_POOL.map((q) => [q.id, q]),
]);

export const DAILY_QUESTS_CONFIG = {
  q1: { id: 'daily', col: 'daily_claimed_q1', ...FIXED_DAILY_QUESTS.daily },
  q2: { id: 'exp', col: 'daily_claimed_q2', ...FIXED_DAILY_QUESTS.exp },
  q3: { id: 'wins', col: 'daily_claimed_q3', ...ROTATING_DAILY_QUEST_POOL[0] },
  q4: { id: 'jobs', col: 'daily_claimed_q4', ...ROTATING_DAILY_QUEST_POOL[2] },
  q5: { id: 'activity', col: 'daily_claimed_q5', name: 'Chăm sóc /farm hoặc chơi 1 lượt /coinflip, /bet, /thutrieu', target: 1, rewardLt: 85 },
  q6: { id: 'roll', col: 'daily_claimed_q6', ...ROTATING_DAILY_QUEST_POOL[3] },
  q7: { id: 'craft', col: 'daily_claimed_q7', ...ROTATING_DAILY_QUEST_POOL[4] },
};

export function selectDailyQuestIds(userId, dateKey) {
  const str = `${String(userId || '')}:${String(dateKey || '')}:v19`;
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const nextRand = () => {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    return h / 4294967296;
  };
  const pool = ROTATING_DAILY_QUEST_POOL.map((q) => q.id);
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(nextRand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return ['daily', 'exp', pool[0], pool[1], pool[2], pool[3], pool[4]];
}

export const TOWER_MAX_FLOOR = 1000;
export const TOWER_F1000_TITLE = 'Thiên Đạo Vô Cực';
export const TOWER_HON_NGUYEN_CLAIM_KEY_BY_FLOOR = Object.freeze({
  500: 'hon_nguyen_tower500_claimed',
  750: 'tower_750_hn',
  1000: 'tower_1000_hn',
});
export const TOWER_FORGE_RESET_CLAIM_KEY_BY_FLOOR = Object.freeze({
  650: 'tower_650_forge_reset',
  900: 'tower_900_forge_reset',
});
export const TOWER_DAILY_ATTEMPTS_LIMIT = 5;
export const TOWER_WIN_BONUS_LT = 10;
export const TOWER_LOSS_PENALTY_LT = 5;
export const TOWER_COOLDOWN_MS = 6000;
const FUYUMI_USER_ID = '757091869183311872';
export const TOWER_FUYUMI_CAMEO_MIN_FLOOR = 150;
export const TOWER_FUYUMI_CAMEO_CHANCE = 0.01;
let _fuyumiCameoMetaCache = null;

const towerCooldowns = new Map();

function checkTowerCooldown(userId, nowMs = Date.now()) {
  const uid = String(userId || '').trim();
  if (!uid) return { blocked: false, waitSeconds: 0 };
  const lastAt = towerCooldowns.get(uid) || 0;
  const elapsed = nowMs - lastAt;
  if (lastAt > 0 && elapsed < TOWER_COOLDOWN_MS) {
    return { blocked: true, waitSeconds: Math.max(1, Math.ceil((TOWER_COOLDOWN_MS - elapsed) / 1000)) };
  }
  return { blocked: false, waitSeconds: 0 };
}

function markTowerCooldown(userId, nowMs = Date.now()) {
  const uid = String(userId || '').trim();
  if (!uid) return;
  towerCooldowns.set(uid, nowMs);
  if (towerCooldowns.size > 500) {
    const cutoff = nowMs - TOWER_COOLDOWN_MS * 2;
    for (const [k, ts] of towerCooldowns.entries()) {
      if (ts < cutoff) towerCooldowns.delete(k);
    }
  }
}

export function computeTowerFloorRewardLt(floor) {
  const f = Math.max(1, Number(floor) || 1);
  if (f >= 501) {
    const clamped = Math.min(TOWER_MAX_FLOOR, f);
    const baseLt = Math.round(1500 + ((clamped - 501) / 499) * 3000);
    const mult = clamped % 10 === 0 ? 2.0 : (clamped % 5 === 0 ? 1.5 : 1.0);
    const v23Lt = Math.round(Math.round(baseLt * mult) * 1.15);
    return clamped >= 600 ? Math.round(v23Lt * 0.9) : v23Lt;
  }
  const isBoss = f % 5 === 0;
  const towerWinLt = Number(getRuntimeConfig('economy_misc').towerWinLt ?? TOWER_WIN_BONUS_LT);
  const baseLt = (20 + Math.floor(f * 2)) * (isBoss ? 2 : 1) + towerWinLt;
  const bossDecadeMult = f % 10 === 0 ? 1.10 : 1;
  const legacyFloorLt = Math.round(baseLt * 1.15 * bossDecadeMult);
  return f >= 500 ? Math.round(legacyFloorLt * 1.15) : legacyFloorLt;
}

function buildV22Milestones() {
  const out = {};
  for (let f = 550; f <= 1000; f += 50) {
    const step = Math.floor((f - 550) / 50);
    const totalTickets = 10 + step;
    const petTickets = Math.ceil(totalTickets / 2);
    const equipTickets = Math.floor(totalTickets / 2);
    const isHundred = f % 100 === 0;
    const is250 = f % 250 === 0;
    const absoluteStones = (isHundred ? 1 : 0) + (is250 ? 2 : 0);
    out[f] = {
      lt: 0,
      chaosShards: 2,
      enchantStones: Math.min(60, 25 + step * 4),
      tickets: totalTickets,
      petTickets,
      equipTickets,
      ...(isHundred ? { evoCrystals: 1, farmAutoCards: 2 } : {}),
      ...(absoluteStones > 0 ? { absoluteStones } : {}),
      ...(is250 ? { honNguyenDaoTinh: 1 } : {}),
      ...(TOWER_FORGE_RESET_CLAIM_KEY_BY_FLOOR[f] ? { forgeResetCards: 1 } : {}),
      ...(f === 1000 ? { awardTitle: TOWER_F1000_TITLE } : {}),
    };
  }
  return out;
}

export const TOWER_MILESTONE_BONUSES = {
  50: { lt: 575, enchantStones: 5, tickets: 0 },
  100: { lt: 1150, enchantStones: 10, tickets: 1, chaosShards: 2 },
  150: { lt: 2300, enchantStones: 15, tickets: 2 },
  200: { lt: 4600, enchantStones: 22, tickets: 3, chaosShards: 2 },
  250: { lt: 6325, enchantStones: 28, tickets: 4 },
  300: { lt: 8050, enchantStones: 35, tickets: 5, chaosShards: 2 },
  350: { lt: 9775, enchantStones: 40, tickets: 6 },
  400: { lt: 12075, enchantStones: 46, tickets: 7, chaosShards: 2, evoCrystals: 1 },
  450: { lt: 14375, enchantStones: 52, tickets: 8 },
  500: { lt: 17250, enchantStones: 60, tickets: 10, absoluteStones: 1, chaosShards: 2, honNguyenDaoTinh: 1 },
  ...buildV22Milestones(),
};

const TOWER_BOSS_NAMES = [
  'Thạch Khôi Lỗi Thủ Vệ',
  'Hắc Phong Lang Vương',
  'Xích Diễm Hỏa Sư',
  'Huyền Thủy Giao Long',
  'Cửu U Ma Viên',
  'Thái Cổ Lôi Ưng',
];

const PUBLIC_TOWER_PETS_BY_RARITY = {
  common: PET_CATALOG.filter((p) => !p.is_exclusive_fuyumi && p.rarity_key === 'common'),
  rare: PET_CATALOG.filter((p) => !p.is_exclusive_fuyumi && p.rarity_key === 'rare'),
  epic: PET_CATALOG.filter((p) => !p.is_exclusive_fuyumi && p.rarity_key === 'epic'),
  mythic: PET_CATALOG.filter((p) => !p.is_exclusive_fuyumi && p.rarity_key === 'mythic'),
  mythic_free: PET_CATALOG.filter((p) => !p.is_exclusive_fuyumi && p.rarity_key === 'mythic' && !p.is_unique),
  mythic_unique: PET_CATALOG.filter((p) => !p.is_exclusive_fuyumi && p.rarity_key === 'mythic' && p.is_unique),
  mythic_unique_evo: PET_CATALOG.filter((p) => !p.is_exclusive_fuyumi && p.rarity_key === 'mythic' && p.is_unique && Boolean(ALL_PET_EVOLUTIONS[p.pet_type])),
};

const TOWER_EQUIP_BY_TIER_SLOT = {
  common: {
    weapon: EQUIPMENT_CATALOG.filter((e) => !e.is_exclusive_fuyumi && e.rarity_key === 'common' && e.item_type === 'weapon'),
    gem: EQUIPMENT_CATALOG.filter((e) => !e.is_exclusive_fuyumi && e.rarity_key === 'common' && e.item_type === 'gem'),
    soul: EQUIPMENT_CATALOG.filter((e) => !e.is_exclusive_fuyumi && e.rarity_key === 'common' && e.item_type === 'soul'),
  },
  rare: {
    weapon: EQUIPMENT_CATALOG.filter((e) => !e.is_exclusive_fuyumi && e.rarity_key === 'rare' && e.item_type === 'weapon'),
    gem: EQUIPMENT_CATALOG.filter((e) => !e.is_exclusive_fuyumi && e.rarity_key === 'rare' && e.item_type === 'gem'),
    soul: EQUIPMENT_CATALOG.filter((e) => !e.is_exclusive_fuyumi && e.rarity_key === 'rare' && e.item_type === 'soul'),
  },
  epic: {
    weapon: EQUIPMENT_CATALOG.filter((e) => !e.is_exclusive_fuyumi && e.rarity_key === 'epic' && e.item_type === 'weapon'),
    gem: EQUIPMENT_CATALOG.filter((e) => !e.is_exclusive_fuyumi && e.rarity_key === 'epic' && e.item_type === 'gem'),
    soul: EQUIPMENT_CATALOG.filter((e) => !e.is_exclusive_fuyumi && e.rarity_key === 'epic' && e.item_type === 'soul'),
  },
  mythic: {
    weapon: EQUIPMENT_CATALOG.filter((e) => !e.is_exclusive_fuyumi && e.rarity_key === 'mythic' && e.item_type === 'weapon'),
    gem: EQUIPMENT_CATALOG.filter((e) => !e.is_exclusive_fuyumi && e.rarity_key === 'mythic' && e.item_type === 'gem'),
    soul: EQUIPMENT_CATALOG.filter((e) => !e.is_exclusive_fuyumi && e.rarity_key === 'mythic' && e.item_type === 'soul'),
  },
  mythic_free: {
    weapon: EQUIPMENT_CATALOG.filter((e) => !e.is_exclusive_fuyumi && e.rarity_key === 'mythic' && !e.is_unique && e.item_type === 'weapon'),
    gem: EQUIPMENT_CATALOG.filter((e) => !e.is_exclusive_fuyumi && e.rarity_key === 'mythic' && !e.is_unique && e.item_type === 'gem'),
    soul: EQUIPMENT_CATALOG.filter((e) => !e.is_exclusive_fuyumi && e.rarity_key === 'mythic' && !e.is_unique && e.item_type === 'soul'),
  },
  mythic_unique: {
    weapon: EQUIPMENT_CATALOG.filter((e) => !e.is_exclusive_fuyumi && e.rarity_key === 'mythic' && e.is_unique && e.item_type === 'weapon'),
    gem: EQUIPMENT_CATALOG.filter((e) => !e.is_exclusive_fuyumi && e.rarity_key === 'mythic' && e.is_unique && e.item_type === 'gem'),
    soul: EQUIPMENT_CATALOG.filter((e) => !e.is_exclusive_fuyumi && e.rarity_key === 'mythic' && e.is_unique && e.item_type === 'soul'),
  },
};

const TOWER_DOMAIN_POOLS = {
  common: DOMAIN_CATALOG.filter((d) => !d.is_exclusive_fuyumi && d.rarity_key === 'common'),
  rare: DOMAIN_CATALOG.filter((d) => !d.is_exclusive_fuyumi && d.rarity_key === 'rare'),
  epic: DOMAIN_CATALOG.filter((d) => !d.is_exclusive_fuyumi && d.rarity_key === 'epic'),
  mythic: DOMAIN_CATALOG.filter((d) => !d.is_exclusive_fuyumi && d.rarity_key === 'mythic'),
  mythic_free: DOMAIN_CATALOG.filter((d) => !d.is_exclusive_fuyumi && d.rarity_key === 'mythic' && !d.is_unique),
  mythic_unique: DOMAIN_CATALOG.filter((d) => !d.is_exclusive_fuyumi && d.rarity_key === 'mythic' && d.is_unique),
};

const TOWER_SENSE_POOLS = {
  public: DIVINE_SENSE_CATALOG.filter((s) => !s.is_exclusive_fuyumi),
  mythic: DIVINE_SENSE_CATALOG.filter((s) => !s.is_exclusive_fuyumi && s.rarity_key === 'mythic'),
};

const TOWER_REALM_POOLS = {
  public: DIVINE_REALM_CATALOG.filter((r) => !r.is_exclusive_fuyumi),
  mythic: DIVINE_REALM_CATALOG.filter((r) => !r.is_exclusive_fuyumi && r.rarity_key === 'mythic'),
};

let _memQuestStore = null;

export function __setSupabaseMockForQuest(mockClient) {
  supabase = mockClient === undefined ? _supabase : mockClient;
}

function grantMemQuestInventory(userId, itemId, delta, maxStack = null) {
  const uid = String(userId);
  const inv = _memQuestStore.inventory.get(uid) || {};
  const cur = Math.max(0, Number(inv[itemId] || 0));
  if (delta > 0 && maxStack !== null && maxStack !== undefined) {
    const cap = Math.max(1, Math.floor(Number(maxStack)));
    const room = Math.max(0, cap - cur);
    const applyDelta = Math.min(delta, room);
    const nextQty = cur + applyDelta;
    inv[itemId] = nextQty;
    _memQuestStore.inventory.set(uid, inv);
    return { grantedQty: applyDelta, newQty: nextQty, capped: applyDelta < delta };
  }
  const nextQty = Math.max(0, cur + delta);
  inv[itemId] = nextQty;
  _memQuestStore.inventory.set(uid, inv);
  return { grantedQty: delta > 0 ? delta : 0, newQty: nextQty, capped: false };
}

export function __resetQuestTestStore(seed = null) {
  if (!seed) {
    supabase = _supabase;
    _memQuestStore = null;
    return;
  }
  supabase = null;
  _memQuestStore = {
    users: new Map(Object.entries(seed.users || {})),
    quests: new Map(Object.entries(seed.quests || {})),
    inventory: new Map(Object.entries(seed.inventory || {})),
    pityClaims: new Map(Object.entries(seed.pityClaims || {})),
    profiles: new Map(Object.entries(seed.profiles || {})),
    pets: new Map(Object.entries(seed.pets || {})),
  };
}

export function __getQuestTestState(userId) {
  if (!_memQuestStore) return null;
  const uid = String(userId);
  return {
    user: _memQuestStore.users.get(uid) || null,
    quest: _memQuestStore.quests.get(uid) || null,
    inventory: _memQuestStore.inventory.get(uid) || {},
    pityClaims: _memQuestStore.pityClaims.get(uid) || { hon_nguyen_tower500_claimed: false },
  };
}

async function withQuestLock(userId, fn) {
  return withGlobalUserLock(userId || 'global', fn);
}

export function getVnDateKey(date = new Date()) {
  const vnTime = new Date(date.getTime() + 7 * 3600 * 1000);
  return vnTime.toISOString().slice(0, 10);
}

/**
 * Khóa tuần theo Thứ Hai 00:00 UTC+7 (YYYY-MM-DD của ngày Thứ Hai trong tuần đó)
 */
export function getVnWeekKey(date = new Date()) {
  const vnMs = date.getTime() + 7 * 3600 * 1000;
  const vnDate = new Date(vnMs);
  const diffToMonday = (vnDate.getUTCDay() + 6) % 7;
  const monday = new Date(vnMs - diffToMonday * 86400000);
  return monday.toISOString().slice(0, 10);
}

export async function addInventoryItem(userId, itemId, category, delta, opts = {}) {
  const maxStack = opts.maxStack !== undefined ? opts.maxStack : resolveItemMaxStack(itemId);
  if (_memQuestStore) {
    return grantMemQuestInventory(userId, itemId, delta, maxStack).newQty;
  }
  const db = opts.client || supabase;
  if (delta > 0 && maxStack !== null && maxStack !== undefined) {
    const capRes = await grantInventoryItemCapped(db, userId, itemId, delta, {
      category: category || 'consumable',
      maxStack,
    });
    if (!capRes.ok) {
      throw new Error(`[QuestService:addInventoryItem:${itemId}] ${capRes.error || 'UNKNOWN'}`);
    }
    invalidateInventoryCache(userId);
    return capRes.newQty;
  }
  const res = await adjustInventoryQtyAtomic(userId, itemId, category || 'consumable', delta, maxStack ?? null, { client: db });
  if (!res.ok) {
    throw new Error(`[QuestService:addInventoryItem:${itemId}] ${res.error || 'UNKNOWN'}`);
  }
  invalidateInventoryCache(userId);
  return res.newQty;
}

async function loadNormalizedQuestRow(cleanId, now = new Date(), db = supabase) {
  const todayKey = getVnDateKey(now);
  const weekKey = getVnWeekKey(now);
  let row = null;
  if (_memQuestStore) {
    row = _memQuestStore.quests.get(cleanId) || null;
  } else {
    const { data } = await (db || supabase)
      .from('user_quests')
      .select('*')
      .eq('user_id', cleanId)
      .maybeSingle();
    row = data || null;
  }

  const sameQuestDay = row?.quest_date === todayKey;
  const sameJobDay = row?.job_date === todayKey;
  const sameTowerDay = row?.tower_attempts_date === todayKey;
  const sameTowerResetDay = row?.tower_resets_date === todayKey;
  const sameWeek = row?.weekly_week_key === weekKey;

  const activeIds = (sameQuestDay && Array.isArray(row?.daily_quest_ids) && row.daily_quest_ids.length >= 5)
    ? row.daily_quest_ids.map((x) => String(x))
    : selectDailyQuestIds(cleanId, todayKey);
  const rawJson = (row?.daily_progress && typeof row.daily_progress === 'object')
    ? row.daily_progress
    : {};
  const rawProg = sameQuestDay ? rawJson : {};
  const fallbackResetUsed = rawJson._tower_resets_date === todayKey ? Number(rawJson._tower_resets_used_today || 0) : 0;
  const towerResetsUsedToday = sameTowerResetDay
    ? Math.max(Number(row?.tower_resets_used_today || 0), fallbackResetUsed)
    : fallbackResetUsed;

  return {
    exists: Boolean(row),
    quest_date: todayKey,
    daily_claimed_at: sameQuestDay ? row?.daily_claimed_at || null : null,
    daily_quest_ids: activeIds,
    daily_progress: {
      tower: Number(rawProg.tower || 0),
      roll: Number(rawProg.roll || 0),
      farm: Number(rawProg.farm || 0),
      minigame: Number(rawProg.minigame || 0),
      explorer: Number(rawProg.explorer || 0),
      craft: Number(rawProg.craft || 0),
      shop: Number(rawProg.shop || 0),
      quanli: Number(rawProg.quanli || 0),
    },
    chat_exp_today: sameQuestDay ? Number(row?.chat_exp_today || 0) : 0,
    battles_today: sameQuestDay ? Number(row?.battles_today || 0) : 0,
    wins_today: sameQuestDay ? Number(row?.wins_today || 0) : 0,
    farm_or_mg_today: sameQuestDay ? Number(row?.farm_or_mg_today || 0) : 0,
    jobs_today: sameJobDay ? Number(row?.jobs_today || 0) : 0,
    daily_claimed_q1: sameQuestDay ? Boolean(row?.daily_claimed_q1) : false,
    daily_claimed_q2: sameQuestDay ? Boolean(row?.daily_claimed_q2) : false,
    daily_claimed_q3: sameQuestDay ? Boolean(row?.daily_claimed_q3) : false,
    daily_claimed_q4: sameQuestDay ? Boolean(row?.daily_claimed_q4) : false,
    daily_claimed_q5: sameQuestDay ? Boolean(row?.daily_claimed_q5) : false,
    daily_claimed_q6: sameQuestDay ? Boolean(row?.daily_claimed_q6) : false,
    daily_claimed_q7: sameQuestDay ? Boolean(row?.daily_claimed_q7) : false,
    tower_floor: Number(row?.tower_floor || 0),
    tower_attempts_date: todayKey,
    tower_attempts_today: sameTowerDay ? Number(row?.tower_attempts_today || 0) : 0,
    tower_resets_date: todayKey,
    tower_resets_used_today: Math.max(0, Math.floor(towerResetsUsedToday || 0)),
    weekly_week_key: weekKey,
    weekly_jobs_done: sameWeek ? Number(row?.weekly_jobs_done || 0) : 0,
    weekly_battle_wins: sameWeek ? Number(row?.weekly_battle_wins || 0) : 0,
    weekly_exp_earned: sameWeek ? Number(row?.weekly_exp_earned || 0) : 0,
    weekly_dungeon_explorer_done: sameWeek ? Number(row?.weekly_dungeon_explorer_done || 0) : 0,
    weekly_quanli_done: sameWeek ? Number(rawJson._weekly_quanli_done ?? row?.weekly_quanli_done ?? 0) : 0,
    weekly_claimed_jobs: sameWeek ? Boolean(row?.weekly_claimed_jobs) : false,
    weekly_claimed_wins: sameWeek ? Boolean(row?.weekly_claimed_wins) : false,
    weekly_claimed_exp: sameWeek ? Boolean(row?.weekly_claimed_exp) : false,
    weekly_claimed_dungeon_explorer: sameWeek ? Boolean(row?.weekly_claimed_dungeon_explorer) : false,
    weekly_claimed_quanli: sameWeek ? Boolean(rawJson._weekly_claimed_quanli ?? row?.weekly_claimed_quanli) : false,
    weekly_bonus_claimed: sameWeek ? Boolean(row?.weekly_bonus_claimed) : false,
    _tower_claims: (rawJson._tower_claims && typeof rawJson._tower_claims === 'object') ? { ...rawJson._tower_claims } : {},
    _unlocked_titles: Array.isArray(rawJson._unlocked_titles) ? [...rawJson._unlocked_titles] : [],
    _pvp_guard: (rawJson._pvp_guard && typeof rawJson._pvp_guard === 'object' && rawJson._pvp_guard.date === todayKey)
      ? {
          date: todayKey,
          atk_targets: (rawJson._pvp_guard.atk_targets && typeof rawJson._pvp_guard.atk_targets === 'object') ? { ...rawJson._pvp_guard.atk_targets } : {},
          def_wins: Math.max(0, Math.trunc(Number(rawJson._pvp_guard.def_wins || 0))),
          def_from: (rawJson._pvp_guard.def_from && typeof rawJson._pvp_guard.def_from === 'object') ? { ...rawJson._pvp_guard.def_from } : {},
        }
      : null,
  };
}

function isMissingTowerResetColumnError(err) {
  if (!err) return false;
  const code = String(err.code || '').trim().toUpperCase();
  if (code === '42703' || code === 'PGRST204') return true;
  const msg = String(err.message || err || '');
  return /tower_resets_(?:used_today|date)|column .* does not exist|could not find the .* column/i.test(msg);
}

async function upsertQuestRowSafe(payload, client = supabase) {
  const db = client || supabase;
  const res = await db.from('user_quests').upsert(payload, { onConflict: 'user_id' });
  if (res?.error && isMissingTowerResetColumnError(res.error)) {
    const fallbackPayload = { ...payload };
    delete fallbackPayload.tower_resets_used_today;
    delete fallbackPayload.tower_resets_date;
    return await db.from('user_quests').upsert(fallbackPayload, { onConflict: 'user_id' });
  }
  return res;
}

function buildQuestUpsertPayload(cleanId, state, overrides = {}, nowIso = new Date().toISOString()) {
  const cleanOverrides = { ...overrides };
  const nextWeeklyQuanliDone = Number(cleanOverrides.weekly_quanli_done ?? state.weekly_quanli_done ?? 0);
  const nextWeeklyClaimedQuanli = Boolean(cleanOverrides.weekly_claimed_quanli ?? state.weekly_claimed_quanli ?? false);
  const nextTowerResetsDate = cleanOverrides.tower_resets_date ?? state.tower_resets_date ?? state.quest_date;
  const nextTowerResetsUsed = Math.max(0, Math.floor(Number(cleanOverrides.tower_resets_used_today ?? state.tower_resets_used_today ?? 0)));
  const nextTowerClaims = (cleanOverrides._tower_claims && typeof cleanOverrides._tower_claims === 'object')
    ? cleanOverrides._tower_claims
    : (state._tower_claims || {});
  const nextUnlockedTitles = Array.isArray(cleanOverrides._unlocked_titles)
    ? cleanOverrides._unlocked_titles
    : (state._unlocked_titles || []);
  const nextPvpGuard = cleanOverrides._pvp_guard !== undefined
    ? cleanOverrides._pvp_guard
    : (state._pvp_guard || null);
  delete cleanOverrides.weekly_quanli_done;
  delete cleanOverrides.weekly_claimed_quanli;
  delete cleanOverrides._tower_claims;
  delete cleanOverrides._unlocked_titles;
  delete cleanOverrides._pvp_guard;
  const baseProg = cleanOverrides.daily_progress || state.daily_progress || {};
  cleanOverrides.daily_progress = {
    ...baseProg,
    _weekly_quanli_done: nextWeeklyQuanliDone,
    _weekly_claimed_quanli: nextWeeklyClaimedQuanli,
    _tower_resets_date: nextTowerResetsDate,
    _tower_resets_used_today: nextTowerResetsUsed,
    _tower_claims: nextTowerClaims,
    _unlocked_titles: nextUnlockedTitles,
    ...(nextPvpGuard ? { _pvp_guard: nextPvpGuard } : {}),
  };

  return {
    user_id: cleanId,
    quest_date: state.quest_date,
    daily_claimed_at: state.daily_claimed_at,
    daily_quest_ids: state.daily_quest_ids,
    daily_progress: cleanOverrides.daily_progress,
    chat_exp_today: state.chat_exp_today,
    battles_today: state.battles_today,
    wins_today: state.wins_today,
    farm_or_mg_today: state.farm_or_mg_today,
    daily_claimed_q1: state.daily_claimed_q1,
    daily_claimed_q2: state.daily_claimed_q2,
    daily_claimed_q3: state.daily_claimed_q3,
    daily_claimed_q4: state.daily_claimed_q4,
    daily_claimed_q5: state.daily_claimed_q5,
    daily_claimed_q6: state.daily_claimed_q6,
    daily_claimed_q7: state.daily_claimed_q7,
    tower_floor: state.tower_floor,
    tower_attempts_date: state.tower_attempts_date,
    tower_attempts_today: state.tower_attempts_today,
    tower_resets_date: nextTowerResetsDate,
    tower_resets_used_today: nextTowerResetsUsed,
    weekly_week_key: state.weekly_week_key,
    weekly_jobs_done: state.weekly_jobs_done,
    weekly_battle_wins: state.weekly_battle_wins,
    weekly_exp_earned: state.weekly_exp_earned,
    weekly_dungeon_explorer_done: state.weekly_dungeon_explorer_done,
    weekly_claimed_jobs: state.weekly_claimed_jobs,
    weekly_claimed_wins: state.weekly_claimed_wins,
    weekly_claimed_exp: state.weekly_claimed_exp,
    weekly_claimed_dungeon_explorer: state.weekly_claimed_dungeon_explorer,
    weekly_bonus_claimed: state.weekly_bonus_claimed,
    updated_at: nowIso,
    ...cleanOverrides,
  };
}

function resolveDailyQuestProgress(qid, state, dailyDone) {
  switch (qid) {
    case 'daily': return dailyDone ? 1 : 0;
    case 'exp': return Number(state.chat_exp_today || 0);
    case 'wins': return Number(state.wins_today || 0);
    case 'jobs': return Number(state.jobs_today || 0);
    case 'battles': return Number(state.battles_today || 0);
    case 'activity': return Number(state.farm_or_mg_today || 0);
    default: return Number(state.daily_progress?.[qid] || 0);
  }
}

/**
 * Ghi nhận tiến độ nhiệm vụ hàng ngày & Hợp Đồng Tuần (non-blocking).
 */
export async function trackQuestActivity(
  userId,
  {
    expDelta = 0,
    battleDelta = 0,
    winDelta = 0,
    jobDelta = 0,
    activityDelta = 0,
    towerDelta = 0,
    rollDelta = 0,
    farmDelta = 0,
    minigameDelta = 0,
    explorerDelta = 0,
    craftDelta = 0,
    shopDelta = 0,
    quanliDelta = 0,
    now = new Date(),
  } = {},
) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId || !/^[0-9]{15,22}$/.test(cleanId) || (!supabase && !_memQuestStore)) return null;

  try {
    return await withQuestLock(cleanId, async () => {
      const state = await loadNormalizedQuestRow(cleanId, now);
      const addExp = Math.max(0, Number(expDelta) || 0);
      const addBat = Math.max(0, Number(battleDelta) || 0);
      const addWin = Math.max(0, Number(winDelta) || 0);
      const addJob = Math.max(0, Number(jobDelta) || 0);
      const addAct = Math.max(0, Number(activityDelta) || 0);
      const addQuanli = Math.max(0, Number(quanliDelta) || 0);

      const nextProg = {
        tower: state.daily_progress.tower + Math.max(0, Number(towerDelta) || 0),
        roll: state.daily_progress.roll + Math.max(0, Number(rollDelta) || 0),
        farm: state.daily_progress.farm + Math.max(0, Number(farmDelta) || 0),
        minigame: state.daily_progress.minigame + Math.max(0, Number(minigameDelta) || 0),
        explorer: state.daily_progress.explorer + Math.max(0, Number(explorerDelta) || 0),
        craft: state.daily_progress.craft + Math.max(0, Number(craftDelta) || 0),
        shop: state.daily_progress.shop + Math.max(0, Number(shopDelta) || 0),
        quanli: state.daily_progress.quanli + addQuanli,
      };

      const nextExp = state.chat_exp_today + addExp;
      const nextBattles = state.battles_today + addBat;
      const nextWins = state.wins_today + addWin;
      const nextAct = state.farm_or_mg_today + addAct + Math.max(0, Number(farmDelta) || 0) + Math.max(0, Number(minigameDelta) || 0);
      const nextWeeklyExp = state.weekly_exp_earned + addExp;
      const nextWeeklyWins = state.weekly_battle_wins + addWin;
      const nextWeeklyJobs = state.weekly_jobs_done + addJob;
      const nextWeeklyDungeonExp = state.weekly_dungeon_explorer_done + Math.max(0, Number(explorerDelta) || 0);
      const nextWeeklyQuanli = state.weekly_quanli_done + addQuanli;
      const nowIso = now.toISOString();

      const payload = buildQuestUpsertPayload(cleanId, state, {
        daily_progress: nextProg,
        chat_exp_today: nextExp,
        battles_today: nextBattles,
        wins_today: nextWins,
        farm_or_mg_today: nextAct,
        weekly_jobs_done: nextWeeklyJobs,
        weekly_battle_wins: nextWeeklyWins,
        weekly_exp_earned: nextWeeklyExp,
        weekly_dungeon_explorer_done: nextWeeklyDungeonExp,
        weekly_quanli_done: nextWeeklyQuanli,
      }, nowIso);

      if (_memQuestStore) {
        _memQuestStore.quests.set(cleanId, payload);
      } else {
        await upsertQuestRowSafe(payload);
      }

      return {
        daily_progress: nextProg,
        chat_exp_today: nextExp,
        battles_today: nextBattles,
        wins_today: nextWins,
        farm_or_mg_today: nextAct,
        weekly_jobs_done: nextWeeklyJobs,
        weekly_battle_wins: nextWeeklyWins,
        weekly_exp_earned: nextWeeklyExp,
        weekly_dungeon_explorer_done: nextWeeklyDungeonExp,
        weekly_quanli_done: nextWeeklyQuanli,
      };
    });
  } catch {
    return null;
  }
}

export async function getQuestStatus(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  const errEmbedTitle = `${uiEm('ui_warn')} BẢNG NHIỆM VỤ TẠM GIÁN ĐOẠN`;
  if (!cleanId) {
    return { success: false, status: 400, error: 'INVALID_USER_ID', embed_title: errEmbedTitle, message: 'ID người dùng không hợp lệ.' };
  }
  if (!supabase && !_memQuestStore) {
    return { success: false, status: 503, error: 'DB_UNAVAILABLE', embed_title: errEmbedTitle, message: 'Supabase chưa sẵn sàng.' };
  }

  const now = options.now instanceof Date ? options.now : new Date();
  let user = null;
  let state;
  let ownedResetCards = 0;
  let ownedEnchantStones = 0;

  if (_memQuestStore) {
    user = _memQuestStore.users.get(cleanId) || { user_id: cleanId, username: `TuSi_${cleanId.slice(-4)}`, linh_thach: 0, last_daily: null };
    state = await loadNormalizedQuestRow(cleanId, now);
    const inv = _memQuestStore.inventory.get(cleanId) || {};
    ownedResetCards = Number(inv.tower_reset_card || 0);
    ownedEnchantStones = Number(inv.enchant_stone || 0);
  } else {
    const initRes = await ensureUserInitialized(cleanId, {
      username: pickCleanDisplayValue(options.username, options.fallbackUsername),
      avatarUrl: pickCleanDisplayValue(options.avatarUrl),
    });
    user = initRes?.user;
    if (!user) {
      return { success: false, status: 500, error: 'USER_INIT_FAILED', embed_title: errEmbedTitle, message: 'Không thể khởi tạo hồ sơ.' };
    }

    const [st, resetCardRes, stoneRes] = await Promise.all([
      loadNormalizedQuestRow(cleanId, now),
      supabase.from('user_inventory').select('quantity').eq('user_id', cleanId).eq('item_id', 'tower_reset_card').maybeSingle(),
      supabase.from('user_inventory').select('quantity').eq('user_id', cleanId).eq('item_id', 'enchant_stone').maybeSingle(),
    ]);
    state = st;
    ownedResetCards = Number(resetCardRes?.data?.quantity || 0);
    ownedEnchantStones = Number(stoneRes?.data?.quantity || 0);
  }
  const dailyDone = Boolean(user.last_daily && getVnDateKey(new Date(user.last_daily)) === state.quest_date);
  const claimedCols = ['daily_claimed_q1', 'daily_claimed_q2', 'daily_claimed_q3', 'daily_claimed_q4', 'daily_claimed_q5', 'daily_claimed_q6', 'daily_claimed_q7'];
  const quests = state.daily_quest_ids.map((qid, idx) => {
    const meta = ALL_DAILY_QUESTS_BY_ID[qid] || FIXED_DAILY_QUESTS.daily;
    const rawProg = resolveDailyQuestProgress(qid, state, dailyDone);
    const done = rawProg >= meta.target;
    const colKey = claimedCols[idx] || 'daily_claimed_q7';
    return {
      id: qid,
      slot_index: idx + 1,
      col: colKey,
      is_fixed: idx < 2,
      name: meta.name,
      progress: Math.min(rawProg, meta.target),
      target: meta.target,
      done,
      claimed: Boolean(state[colKey]) || Boolean(state.daily_claimed_at),
      reward_lt: meta.rewardLt,
    };
  });
  const allCompleted = quests.every((q) => q.done);
  const alreadyClaimed = Boolean(state.daily_claimed_at);
  const canClaimDaily = quests.some((q) => q.done && !q.claimed) || (allCompleted && !alreadyClaimed);

  const weeklyContracts = [
    {
      id: 'jobs',
      label: WEEKLY_CONTRACTS_CONFIG.jobs.label,
      progress: Math.min(state.weekly_jobs_done, WEEKLY_CONTRACTS_CONFIG.jobs.target),
      target: WEEKLY_CONTRACTS_CONFIG.jobs.target,
      done: state.weekly_jobs_done >= WEEKLY_CONTRACTS_CONFIG.jobs.target,
      claimed: state.weekly_claimed_jobs,
      rewardLt: WEEKLY_CONTRACTS_CONFIG.jobs.rewardLt,
      rewardStones: WEEKLY_CONTRACTS_CONFIG.jobs.rewardStones,
    },
    {
      id: 'wins',
      label: WEEKLY_CONTRACTS_CONFIG.wins.label,
      progress: Math.min(state.weekly_battle_wins, WEEKLY_CONTRACTS_CONFIG.wins.target),
      target: WEEKLY_CONTRACTS_CONFIG.wins.target,
      done: state.weekly_battle_wins >= WEEKLY_CONTRACTS_CONFIG.wins.target,
      claimed: state.weekly_claimed_wins,
      rewardLt: WEEKLY_CONTRACTS_CONFIG.wins.rewardLt,
      rewardStones: WEEKLY_CONTRACTS_CONFIG.wins.rewardStones,
    },
    {
      id: 'exp',
      label: WEEKLY_CONTRACTS_CONFIG.exp.label,
      progress: Math.min(state.weekly_exp_earned, WEEKLY_CONTRACTS_CONFIG.exp.target),
      target: WEEKLY_CONTRACTS_CONFIG.exp.target,
      done: state.weekly_exp_earned >= WEEKLY_CONTRACTS_CONFIG.exp.target,
      claimed: state.weekly_claimed_exp,
      rewardLt: WEEKLY_CONTRACTS_CONFIG.exp.rewardLt,
      rewardStones: WEEKLY_CONTRACTS_CONFIG.exp.rewardStones,
    },
    {
      id: 'dungeon_explorer',
      label: WEEKLY_CONTRACTS_CONFIG.dungeon_explorer.label,
      progress: Math.min(state.weekly_dungeon_explorer_done, WEEKLY_CONTRACTS_CONFIG.dungeon_explorer.target),
      target: WEEKLY_CONTRACTS_CONFIG.dungeon_explorer.target,
      done: state.weekly_dungeon_explorer_done >= WEEKLY_CONTRACTS_CONFIG.dungeon_explorer.target,
      claimed: state.weekly_claimed_dungeon_explorer,
      rewardLt: WEEKLY_CONTRACTS_CONFIG.dungeon_explorer.rewardLt,
      rewardStones: WEEKLY_CONTRACTS_CONFIG.dungeon_explorer.rewardStones,
    },
    {
      id: 'quanli',
      label: WEEKLY_CONTRACTS_CONFIG.quanli.label,
      progress: Math.min(state.weekly_quanli_done, WEEKLY_CONTRACTS_CONFIG.quanli.target),
      target: WEEKLY_CONTRACTS_CONFIG.quanli.target,
      done: state.weekly_quanli_done >= WEEKLY_CONTRACTS_CONFIG.quanli.target,
      claimed: state.weekly_claimed_quanli,
      rewardLt: WEEKLY_CONTRACTS_CONFIG.quanli.rewardLt,
      rewardStones: WEEKLY_CONTRACTS_CONFIG.quanli.rewardStones,
    },
  ];
  const weeklyAllDone = weeklyContracts.every((c) => c.done);
  const weeklyClaimable = weeklyContracts.some((c) => c.done && !c.claimed) || (weeklyAllDone && !state.weekly_bonus_claimed);

  const rawTab = String(options.tab || 'daily').trim().toLowerCase();
  const normalizedTab = rawTab === 'tower_view' ? 'tower' : rawTab;
  const activeTab = ['daily', 'weekly', 'tower', 'all'].includes(normalizedTab) ? normalizedTab : 'daily';

  const nowDate = new Date();
  const vnMs = nowDate.getTime() + 7 * 3600 * 1000;
  const dailyRemMs = 86400000 - (vnMs % 86400000);
  const dailyH = Math.floor(dailyRemMs / 3600000);
  const dailyM = Math.floor((dailyRemMs % 3600000) / 60000);
  const dailyResetIn = `${dailyH}G ${String(dailyM).padStart(2, '0')}P`;

  const vnDateObj = new Date(vnMs);
  const utcDay = vnDateObj.getUTCDay();
  const daysUntilMon = utcDay === 0 ? 1 : (8 - utcDay);
  const weeklyRemMs = (daysUntilMon - 1) * 86400000 + dailyRemMs;
  const weekD = Math.floor(weeklyRemMs / 86400000);
  const weekH = Math.floor((weeklyRemMs % 86400000) / 3600000);
  const weekM = Math.floor((weeklyRemMs % 3600000) / 60000);
  const weeklyResetIn = `${weekD}N ${weekH}G ${String(weekM).padStart(2, '0')}P`;

  const mark = (done, claimed = false) => (claimed ? `${em('su_medal_role')}` : done ? `${uiEm('ui_check')}` : `[ ]`);
  const towerMaxed = state.tower_floor >= TOWER_MAX_FLOOR;
  const nextFloor = Math.min(TOWER_MAX_FLOOR, state.tower_floor + 1);
  const towerNextPreview = (!towerMaxed && nextFloor >= 501 && nextFloor <= TOWER_MAX_FLOOR)
    ? getSoloTowerFloorPreview(nextFloor)
    : null;
  const bandStart = Math.floor((nextFloor - 1) / 100) * 100 + 1;
  const bandEnd = Math.min(TOWER_MAX_FLOOR, bandStart + 99);
  const nextTierName = towerMaxed
    ? 'Hồn Nguyên Chung Cực (951–1000)'
    : towerNextPreview
      ? towerNextPreview.band_label
      : nextFloor < 100
        ? 'Luyện Tháp Sơ Đỉnh (1–99)'
        : `Thần Cảnh Tầng ${bandStart}–${bandEnd}`;

  const dailyLines = [
    `**1. Nhiệm Vụ Hàng Ngày (${state.quest_date} • Làm mới sau \`${dailyResetIn}\`)**`,
    ...quests.map((q, idx) =>
      `${idx + 1}. ${mark(q.done, q.claimed)} **${q.name}**\n> \`▸ Thưởng:\` \`+${q.reward_lt}\` ${em('su_linhthach')}  •  \`▸ Tiến độ:\` \`[${q.progress}/${q.target}]\`${q.claimed ? ' — *Đã nhận*' : q.done ? ' — *Sẵn sàng nhận!*' : ''}`,
    ),
    `• **Thưởng Hoàn Tất 7/7:** \`+${DAILY_QUEST_REWARD_LT}\` ${em('su_linhthach')} • \`+1\` ${em('gacha_ticket_equip')} • \`+1\` ${em('pet_star_stone')} • \`+1\` ${em('enchant_stone')}`,
    alreadyClaimed
      ? `${em('su_sparkle')} **Trạng thái Ngày:** Đã nhận trọn bộ thưởng hôm nay!`
      : canClaimDaily
        ? `${em('su_sparkle')} **Trạng thái Ngày:** Đã hoàn tất! Bấm **Nhận Thưởng Ngày** ngay.`
        : '',
  ].filter(Boolean);

  const weeklyLines = [
    `**2. Hợp Đồng Tuần (Tuần từ ${state.weekly_week_key} • Reset T2 00:00 • Còn \`${weeklyResetIn}\`)**`,
    ...weeklyContracts.map((c, idx) =>
      `${idx + 1}. ${mark(c.done, c.claimed)} **${c.label}**\n> \`▸ Thưởng:\` \`+${c.rewardLt}\` ${em('su_linhthach')} • \`+${c.rewardStones}\` ${em('enchant_stone')}  •  \`▸ Tiến độ:\` \`[${c.progress.toLocaleString('vi-VN')}/${c.target.toLocaleString('vi-VN')}]\`${c.claimed ? ' — *Đã nhận*' : c.done ? ' — *Sẵn sàng nhận!*' : ''}`,
    ),
    `${mark(weeklyAllDone, state.weekly_bonus_claimed)} **Thưởng Hoàn Tất 5/5:** \`+${WEEKLY_CONTRACTS_CONFIG.bonus.rewardLt}\` ${em('su_linhthach')} • \`+${WEEKLY_CONTRACTS_CONFIG.bonus.rewardStones}\` ${em('enchant_stone')}` + (weeklyClaimable ? ' → Bấm **Nhận Thưởng Tuần**!' : ''),
  ];

  const econCfg = getRuntimeConfig('economy_misc');
  const towerDailyAttempts = Number(econCfg.towerDailyAttempts ?? TOWER_DAILY_ATTEMPTS_LIMIT);
  const towerLossLt = Number(econCfg.towerLossLt ?? TOWER_LOSS_PENALTY_LT);
  const nextFloorRewardLt = computeTowerFloorRewardLt(nextFloor);
  const towerLines = [
    `**Tháp Thí Luyện ${TOWER_MAX_FLOOR} Tầng (${nextTierName})**`,
    `${em('su_arena')} **Tầng đã vượt:** \`Tầng ${state.tower_floor}/${TOWER_MAX_FLOOR}\` • **Lượt hôm nay:** \`${state.tower_attempts_today}/${towerDailyAttempts}\``,
    towerMaxed
      ? `${em('su_winner_trophy')} **Trạng thái:** Đã chinh phục toàn bộ **Tầng ${TOWER_MAX_FLOOR}/${TOWER_MAX_FLOOR}**!`
      : `> \`▸ Thưởng tầng ${nextFloor}:\` Win \`+${nextFloorRewardLt.toLocaleString('vi-VN')} LT\` • Lose \`-${towerLossLt} LT\``,
    `> \`▸ Tài nguyên:\` \`${ownedResetCards}/15\` ${em('tower_reset_card')} Thẻ Reset • \`${ownedEnchantStones}\` ${em('enchant_stone')} Đá Khắc Ấn`,
    ...(towerNextPreview
      ? (() => {
          const nextPetName = String(towerNextPreview.pet_name || '');
          const nextPetTierBadge = (!nextPetName.includes('Chân Thần') && !nextPetName.includes('Hồn Nguyên'))
            ? (towerNextPreview.is_hon_nguyen ? ' *(Hồn Nguyên)*' : ' *(Chân Thần)*')
            : '';
          const nextWeaponName = String(towerNextPreview.weapon_name || '');
          const nextWeaponTierBadge = (towerNextPreview.weapon_evolved && !nextWeaponName.includes('Chân Thần'))
            ? ' *(Chân Thần)*'
            : '';
          return [
            `• **Soi Thủ Tháp Tầng ${nextFloor}** (${towerNextPreview.archetype_name} • ~${towerNextPreview.target_power_fmt} Lực):`,
            `\u00A0\u00A0↳ **Linh Thú:** ${nextPetName}${nextPetTierBadge} • Hệ **${towerNextPreview.element}**`,
            `\u00A0\u00A0↳ **Vũ Khí & Linh Vực:** ${nextWeaponName}${nextWeaponTierBadge} • ${towerNextPreview.domain_name}`,
            `\u00A0\u00A0↳ **Mẹo Khắc Chế:** ${towerNextPreview.counter_tip}`,
          ];
        })()
      : []),
    !towerMaxed ? `• Dùng \`/nhiemvu hanh_dong:tower\` để khiêu chiến **Tầng ${nextFloor}**!` : '',
    state.tower_attempts_today > 0 ? `• Bấm **Hồi Lượt Tháp** hoặc dùng \`/nhiemvu hanh_dong:reset\` để tiêu **1 Thẻ Reset Tháp** hồi ngay \`${towerDailyAttempts}/${towerDailyAttempts}\` lượt.` : '',
  ].filter(Boolean);
  const towerText = towerLines.join('\n');

  const SEP = '────────────────────────';
  const lines = activeTab === 'weekly'
    ? weeklyLines
    : activeTab === 'tower'
      ? towerLines
      : activeTab === 'all'
        ? [...dailyLines, SEP, ...weeklyLines, SEP, ...towerLines]
        : [...dailyLines, SEP, ...weeklyLines];

  const embedTitle = activeTab === 'weekly'
    ? `${em('su_wiki_scroll')} HỢP ĐỒNG TUẦN — ${user.username}`
    : activeTab === 'tower'
      ? `${em('su_arena')} THÁP THÍ LUYỆN ${TOWER_MAX_FLOOR} TẦNG — ${user.username}`
      : `${em('su_wiki_scroll')} BẢNG NHIỆM VỤ & HỢP ĐỒNG — ${user.username}`;

  return {
    success: true,
    user_id: cleanId,
    username: user.username,
    tab: activeTab,
    embed_title: embedTitle,
    quest_date: state.quest_date,
    week_key: state.weekly_week_key,
    daily_reset_in: dailyResetIn,
    weekly_reset_in: weeklyResetIn,
    quests,
    all_completed: allCompleted,
    already_claimed: alreadyClaimed,
    can_claim: canClaimDaily,
    weekly_contracts: weeklyContracts,
    weekly_bonus_claimed: state.weekly_bonus_claimed,
    weekly_can_claim: weeklyClaimable,
    tower_floor: state.tower_floor,
    tower_max_floor: TOWER_MAX_FLOOR,
    tower_attempts_used: state.tower_attempts_today,
    tower_attempts_limit: towerDailyAttempts,
    tower_reset_cards: ownedResetCards,
    enchant_stones: ownedEnchantStones,
    tower_next_preview: towerNextPreview,
    tower_summary: towerText,
    tower_text: towerText,
    message: lines.join('\n'),
    footer: '',
  };
}

export async function claimDailyQuests(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Supabase chưa sẵn sàng.' };

  return withQuestLock(cleanId, async () => {
    const now = options.now instanceof Date ? options.now : new Date();
    const { user } = await ensureUserInitialized(cleanId, {
      username: pickCleanDisplayValue(options.username, options.fallbackUsername),
      avatarUrl: pickCleanDisplayValue(options.avatarUrl),
    });
    if (!user) return { success: false, status: 500, error: 'USER_INIT_FAILED', message: 'Không thể khởi tạo hồ sơ.' };

    const state = await loadNormalizedQuestRow(cleanId, now);
    const dailyDone = Boolean(user.last_daily && getVnDateKey(new Date(user.last_daily)) === state.quest_date);
    const claimedCols = ['daily_claimed_q1', 'daily_claimed_q2', 'daily_claimed_q3', 'daily_claimed_q4', 'daily_claimed_q5', 'daily_claimed_q6', 'daily_claimed_q7'];

    const nextFlags = {
      daily_claimed_q1: state.daily_claimed_q1,
      daily_claimed_q2: state.daily_claimed_q2,
      daily_claimed_q3: state.daily_claimed_q3,
      daily_claimed_q4: state.daily_claimed_q4,
      daily_claimed_q5: state.daily_claimed_q5,
      daily_claimed_q6: state.daily_claimed_q6,
      daily_claimed_q7: state.daily_claimed_q7,
    };

    let rewardLt = 0;
    const claimedNames = [];
    let completedCount = 0;
    const incompleteSummary = [];

    for (let idx = 0; idx < state.daily_quest_ids.length; idx += 1) {
      const qid = state.daily_quest_ids[idx];
      const meta = ALL_DAILY_QUESTS_BY_ID[qid] || FIXED_DAILY_QUESTS.daily;
      const col = claimedCols[idx] || 'daily_claimed_q7';
      const prog = resolveDailyQuestProgress(qid, state, dailyDone);
      const isDone = prog >= meta.target;
      if (isDone) completedCount += 1;
      else incompleteSummary.push(`${meta.name} (${Math.min(prog, meta.target)}/${meta.target})`);

      if (isDone && !nextFlags[col]) {
        nextFlags[col] = true;
        rewardLt += meta.rewardLt;
        claimedNames.push(`${meta.name} (+${meta.rewardLt} LT)`);
      }
    }

    const allDone = completedCount === state.daily_quest_ids.length;
    let claimedBonus = false;
    if (allDone && !state.daily_claimed_at) {
      claimedBonus = true;
      rewardLt += DAILY_QUEST_REWARD_LT;
    }

    if (claimedNames.length === 0 && !claimedBonus) {
      if (allDone && state.daily_claimed_at) {
        return {
          success: false,
          status: 400,
          error: 'ALREADY_CLAIMED',
          message: `${em('su_sparkle')} Bạn đã nhận trọn bộ thưởng Nhiệm Vụ Hàng Ngày hôm nay rồi!`,
        };
      }
      return {
        success: false,
        status: 400,
        error: 'QUESTS_INCOMPLETE',
        message: `Chưa có nhiệm vụ ngày mới nào hoàn thành để nhận thưởng! Còn thiếu: ${incompleteSummary.slice(0, 3).join(' • ')}.`,
      };
    }

    const nowIso = now.toISOString();
    rewardLt = (await applyAllSourceLtBonus(cleanId, rewardLt)).finalLt;
    let newBal = Number(user.linh_thach || 0) + rewardLt;

    const { error: qUpErr } = await upsertQuestRowSafe(
      buildQuestUpsertPayload(cleanId, state, {
        ...nextFlags,
        daily_claimed_at: claimedBonus ? nowIso : state.daily_claimed_at,
      }, nowIso),
    );
    if (qUpErr) {
      throw new Error(`[QuestService:claimDailyQuests:write] ${qUpErr.message || JSON.stringify(qUpErr)}`);
    }

    if (rewardLt > 0) {
      const ltRes = await adjustUserLinhThachAtomic(cleanId, rewardLt, { client: supabase });
      if (!ltRes.ok) {
        throw new Error(`[QuestService:claimDailyQuests:lt] ${ltRes.error || 'UNKNOWN'}`);
      }
      if (ltRes.newBalance !== null) newBal = ltRes.newBalance;
    }

    if (claimedBonus) {
      await Promise.all([
        addInventoryItem(cleanId, 'gacha_ticket_equip', 'consumable', 1),
        addInventoryItem(cleanId, 'pet_star_stone', 'consumable', 1),
        addInventoryItem(cleanId, 'enchant_stone', 'consumable', 1),
      ]);
      invalidateInventoryCache(cleanId);
    }
    await grantCombatBondPoints(cleanId, 'tower_vein', 3, { now }).catch(() => null);

    const totalDailyQuests = state.daily_quest_ids.length;
    const summaryLines = [
      claimedBonus
        ? `${em('su_winner_trophy')} **HOÀN TẤT ${totalDailyQuests}/${totalDailyQuests} NHIỆM VỤ HÀNG NGÀY!**`
        : `${em('su_sparkle')} **NHẬN THƯỞNG NHIỆM VỤ HÀNG NGÀY**`,
      ...claimedNames.map((n) => `• ${uiEm('ui_check')} ${n}`),
      claimedBonus
        ? `• ${em('su_winner_trophy')} **Thưởng Tổng ${totalDailyQuests}/${totalDailyQuests}:** **+${DAILY_QUEST_REWARD_LT}** ${em('su_linhthach')} • **+1** ${em('gacha_ticket_equip')} • **+1** ${em('pet_star_stone')} • **+1** ${em('enchant_stone')}`
        : null,
      `• **Tổng Linh Thạch Nhận:** **+${rewardLt.toLocaleString('vi-VN')}** ${em('su_linhthach')} • **Số dư:** **${newBal.toLocaleString('vi-VN')} LT**`,
    ].filter(Boolean);

    return {
      success: true,
      claimed_quests: claimedNames,
      claimed_bonus: claimedBonus,
      reward_linh_thach: rewardLt,
      linh_thach: newBal,
      message: summaryLines.join('\n'),
      footer: '',
    };
  });
}

function pickRandomFrom(arr, rng = Math.random) {
  if (!arr || !arr.length) return null;
  return arr[Math.floor(rng() * arr.length)];
}

function pickWeightedCount(dist, rng = Math.random) {
  const r = rng();
  let acc = 0;
  for (const row of dist) {
    acc += row.w;
    if (r < acc) return row.count;
  }
  return dist[dist.length - 1].count;
}

function pickMatchedEquip(pool, element, matchProb, rng = Math.random) {
  if (!pool || !pool.length) return null;
  if (element && rng() < matchProb) {
    const matched = pool.filter((item) => item.element === element);
    if (matched.length) return pickRandomFrom(matched, rng);
  }
  return pickRandomFrom(pool, rng);
}

function pickMatchedDomain(pool, element, matchProb, rng = Math.random) {
  if (!pool || !pool.length) return null;
  if (element && rng() < matchProb) {
    const matched = pool.filter((dom) => doesDomainMatchElement(dom, element));
    if (matched.length) return pickRandomFrom(matched, rng);
  }
  return pickRandomFrom(pool, rng);
}

export async function buildFixedTowerGuardian(floor) {
  const spec = resolveFixedTowerSpec(floor);
  const petMeta = PET_BY_TYPE[spec.pet.pet_type];
  const weaponMeta = EQUIPMENT_BY_ID[spec.weapon.item_id];
  const gemMeta = EQUIPMENT_BY_ID[spec.gem.item_id];
  const soulMeta = EQUIPMENT_BY_ID[spec.soul.item_id];
  const domainObj = DOMAIN_BY_ID[spec.domain.domain_id] || null;
  const senseObj = DIVINE_SENSE_BY_ID[spec.sense.sense_id] || null;
  const realmObj = DIVINE_REALM_BY_ID[spec.realm.realm_id] || null;
  const evoMeta = ALL_PET_EVOLUTIONS[petMeta.pet_type] || null;
  const hnMeta = spec.pet.is_hon_nguyen ? (ALL_V20_HON_NGUYEN_BY_PET[petMeta.pet_type] || null) : null;

  const displayName = spec.is_final_boss
    ? `Đại Đế Thiên Đạo • Tầng ${spec.floor}`
    : spec.pet.is_hon_nguyen && spec.is_boss
      ? `Boss Hồn Nguyên Tầng ${spec.floor}`
      : spec.is_boss
        ? `Boss Tầng ${spec.floor} • ${spec.archetype.name}`
        : `Hộ Tháp Tầng ${spec.floor} • ${spec.archetype.name}`;

  const displayPetName = spec.is_final_boss
    ? `[ĐẠI ĐẾ] ${spec.pet.pet_name}`
    : spec.is_boss
      ? `[BOSS] ${spec.pet.pet_name}`
      : spec.pet.pet_name;

  const equipObj = {
    weapon: weaponMeta ? { ...weaponMeta, slot: 'weapon', enchant_grade: 'S', is_evolved: spec.weapon.is_evolved } : null,
    gem: gemMeta ? { ...gemMeta, slot: 'gem', enchant_grade: 'S' } : null,
    soul: soulMeta ? { ...soulMeta, slot: 'soul', enchant_grade: 'S' } : null,
  };

  const makeNpcProfile = (statScale) => ({
    user_id: `tower_guardian_${spec.floor}`,
    username: displayName,
    avatar_url: 'assets/default_avatar.png',
    avatar_frame: spec.pet.is_hon_nguyen ? 'amethyst_celestial' : 'frame_v17_09_celestial_lotus',
    level: spec.level,
    domain_loadout: { domain: domainObj, sense: senseObj, realm: realmObj },
    pet: {
      pet_type: petMeta.pet_type,
      pet_name: displayPetName,
      rarity: spec.pet.is_hon_nguyen ? 'Tối Thượng Hồn Nguyên' : 'Tối Thượng Chân Thần',
      rarity_key: spec.pet.is_hon_nguyen ? 'hon_nguyen' : petMeta.rarity_key,
      element: petMeta.element,
      level: spec.level,
      star: spec.star,
      enchant_grade: 'S',
      is_evolved: true,
      evo_stats_applied: true,
      is_hon_nguyen: spec.pet.is_hon_nguyen,
      hn_stats_applied: spec.pet.is_hon_nguyen,
      base_atk: Math.max(0, Math.round(petMeta.base_atk * statScale)),
      base_def: Math.max(0, Math.round(petMeta.base_def * statScale)),
      base_spd: Math.max(0, Math.round(petMeta.base_spd * statScale)),
      bonus_atk: 0,
      bonus_def: 0,
      bonus_spd: 0,
      hax_skill: petMeta.hax_skill,
      hax_description: petMeta.hax_description,
      equipment: {
        weapon: equipObj.weapon ? { ...equipObj.weapon } : null,
        gem: equipObj.gem ? { ...equipObj.gem } : null,
        soul: equipObj.soul ? { ...equipObj.soul } : null,
      },
    },
  });

  const baseProbeScale = Math.max(1, spec.target_power / Math.max(1, (petMeta.base_power || 3000) * 1.8));
  const [equipBaseline, probeCombatant] = await Promise.all([
    compileCombatant(makeNpcProfile(0), 'defender', { ignoreDiscontent: true }),
    compileCombatant(makeNpcProfile(baseProbeScale), 'defender', { ignoreDiscontent: true }),
  ]);
  const deltaPower = Math.max(1, probeCombatant.powerScore - equipBaseline.powerScore);
  const calibratedScale = Math.max(1, baseProbeScale * ((spec.target_power - equipBaseline.powerScore) / deltaPower));
  const combatant = await compileCombatant(makeNpcProfile(calibratedScale), 'defender', { ignoreDiscontent: true });

  if (spec.is_boss) {
    combatant.critRate = Math.max(combatant.critRate, spec.is_final_boss ? 0.25 : 0.16);
  }
  combatant.towerMeta = {
    floor: spec.floor,
    isFixed: true,
    isBoss: spec.is_boss,
    isDecadeBoss: spec.is_decade_boss,
    isMilestoneBoss: spec.is_milestone_boss,
    isFinalBoss: spec.is_final_boss,
    band: spec.band_label,
    bandId: spec.band_id,
    bandLabel: spec.band_label,
    targetPower: spec.target_power,
    archetype: spec.archetype.name,
    archetypeId: spec.archetype.id,
    archetypeName: spec.archetype.name,
    counterElements: spec.archetype.counter_elements,
    avoidElements: spec.archetype.avoid_elements,
    counterTip: spec.archetype.counter_tip,
    weaponId: spec.weapon.item_id,
    weaponName: spec.weapon.item_name,
    weaponEvolved: spec.weapon.is_evolved,
    gemId: spec.gem.item_id,
    gemName: spec.gem.item_name,
    soulId: spec.soul.item_id,
    soulName: spec.soul.item_name,
    domainId: spec.domain.domain_id,
    domainName: spec.domain.name,
    senseId: spec.sense.sense_id,
    senseName: spec.sense.name,
    realmId: spec.realm.realm_id,
    realmName: spec.realm.name,
    enchantGrade: 'S',
    hasDomain: Boolean(domainObj),
    isEvolved: true,
    isHonNguyen: Boolean(spec.pet.is_hon_nguyen),
    ultimateName: combatant.ultimateDef?.name || evoMeta?.ultimate?.name || null,
    genesisSkillName: hnMeta ? (combatant.genesisSkill?.name || null) : null,
  };
  return combatant;
}

export async function buildTowerGuardian(floor, rng = Math.random) {
  const f = Math.min(TOWER_MAX_FLOOR, Math.max(1, Number(floor) || 1));
  if (f >= 501) {
    return buildFixedTowerGuardian(f);
  }
  const isBoss = f % 5 === 0;
  const isMilestoneBoss = Boolean(TOWER_MILESTONE_BONUSES[f]);
  const bossTitle = TOWER_BOSS_NAMES[(f - 1) % TOWER_BOSS_NAMES.length];

  // Level & Star tăng mượt từ F1 -> F500 (F50=25, F100=50, F150=70, F300=100, F500=125 để không phồng HP quá trần Lv.100)
  const level = f <= 50
    ? Math.max(1, Math.round(1 + (f - 1) * (24 / 49)))
    : f <= 150
      ? Math.round(25 + (f - 50) * (45 / 100))
      : f <= 300
        ? Math.round(70 + (f - 150) * (30 / 150))
        : Math.round(100 + (f - 300) * (25 / 200));
  const star = Math.min(10, Math.max(1, 1 + Math.floor((f - 1) / 38)));

  // Hạng Khắc Ấn: D (1-39) -> C (40-79) -> B (80-179) -> A (180-299) -> S (300-500)
  let enchantGrade = 'D';
  if (f < 40) {
    enchantGrade = 'D';
  } else if (f < 80) {
    enchantGrade = (isBoss && f >= 60 && rng() < 0.35) ? 'B' : 'C';
  } else if (f < 180) {
    enchantGrade = (isBoss && f >= 140 && rng() < 0.35) ? 'A' : 'B';
  } else if (f < 300) {
    enchantGrade = (isBoss && f >= 250 && rng() < 0.40) ? 'S' : 'A';
  } else {
    enchantGrade = (f >= 340 || isBoss || rng() < 0.70) ? 'S' : 'A';
  }

  // Chân Thần + Ultimate: Boss F150 thử lửa 100%, F200-299 (20%->40%), F300-399 (40%->60%), F400+ Boss 100% / thường 60%->85%
  let evolvedPetChance = 0;
  if (f === 150) {
    evolvedPetChance = 1.0;
  } else if (f >= 200 && f < 300) {
    evolvedPetChance = 0.20 + ((f - 200) / 99) * 0.20;
  } else if (f >= 300 && f < 400) {
    evolvedPetChance = 0.40 + ((f - 300) / 99) * 0.20;
  } else if (f >= 400) {
    evolvedPetChance = isBoss ? 1.0 : (0.60 + ((f - 400) / 100) * 0.25);
  }

  const isEvolvedPet = rng() < evolvedPetChance;
  const mythicPetChance = f < 15 ? 0 : Math.min(1, 0.15 + ((f - 15) / 45) * 0.85);
  const uniquePetChance = f < 100 ? 0 : Math.min(1, 0.15 + ((f - 100) / 250) * 0.85);

  let pickedPet = null;
  if (isEvolvedPet && PUBLIC_TOWER_PETS_BY_RARITY.mythic_unique_evo.length > 0) {
    pickedPet = pickRandomFrom(PUBLIC_TOWER_PETS_BY_RARITY.mythic_unique_evo, rng);
  } else if (rng() < mythicPetChance) {
    const useUnique = f >= 100 && rng() < uniquePetChance;
    const pool = useUnique ? PUBLIC_TOWER_PETS_BY_RARITY.mythic_unique : PUBLIC_TOWER_PETS_BY_RARITY.mythic_free;
    pickedPet = pickRandomFrom(pool, rng) || pickRandomFrom(PUBLIC_TOWER_PETS_BY_RARITY.mythic, rng);
  } else {
    const r = rng();
    let petTier = 'common';
    if (f <= 8) petTier = 'common';
    else if (f <= 25) petTier = r < 0.55 ? 'common' : 'rare';
    else if (f <= 45) petTier = r < 0.60 ? 'rare' : 'epic';
    else petTier = r < 0.25 ? 'rare' : 'epic';
    pickedPet = pickRandomFrom(PUBLIC_TOWER_PETS_BY_RARITY[petTier], rng) || PUBLIC_TOWER_PETS_BY_RARITY.common[0];
  }

  // 4 Slot trang bị mở sớm (F3/F10/F20) + Linh Vực (F45+) + Thần Thức (F90+) + Thần Cảnh (F160+)
  const unlockedSlots = [];
  if (f >= 3) unlockedSlots.push('weapon');
  if (f >= 10) unlockedSlots.push('gem');
  if (f >= 20) unlockedSlots.push('soul');
  if (f >= 45) unlockedSlots.push('domain');

  const equipMythicChance = f < 35 ? 0 : Math.min(1, 0.25 + ((f - 35) / 40) * 0.75);
  const equipUniqueChance = f < 90 ? 0 : Math.min(1, 0.12 + ((f - 90) / 210) * 0.88);

  let mythicSlotCount = 0;
  if (unlockedSlots.length > 0 && equipMythicChance > 0 && rng() < equipMythicChance) {
    let dist;
    if (f < 60) dist = [{ count: 4, w: 0.05 }, { count: 3, w: 0.15 }, { count: 2, w: 0.35 }, { count: 1, w: 0.45 }];
    else if (f < 100) dist = [{ count: 4, w: 0.15 }, { count: 3, w: 0.30 }, { count: 2, w: 0.35 }, { count: 1, w: 0.20 }];
    else if (f < 200) dist = [{ count: 4, w: 0.25 }, { count: 3, w: 0.35 }, { count: 2, w: 0.30 }, { count: 1, w: 0.10 }];
    else if (f < 300) dist = [{ count: 4, w: 0.45 }, { count: 3, w: 0.35 }, { count: 2, w: 0.20 }, { count: 1, w: 0.00 }];
    else dist = [{ count: 4, w: 0.75 }, { count: 3, w: 0.25 }, { count: 2, w: 0.00 }, { count: 1, w: 0.00 }];

    if (isBoss && f >= 80) {
      dist = dist.map((d, idx) => (idx === 0 ? { ...d, w: d.w + 0.20 } : d));
      const totalW = dist.reduce((s, d) => s + d.w, 0);
      dist = dist.map((d) => ({ ...d, w: d.w / totalW }));
    }
    mythicSlotCount = Math.min(unlockedSlots.length, pickWeightedCount(dist, rng));
  }

  const shuffledSlots = [...unlockedSlots];
  for (let i = shuffledSlots.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [shuffledSlots[i], shuffledSlots[j]] = [shuffledSlots[j], shuffledSlots[i]];
  }
  const mythicSlotSet = new Set(shuffledSlots.slice(0, mythicSlotCount));

  let matchProb = 0.20;
  if (f >= 300) matchProb = isBoss ? 1.0 : 0.90;
  else if (f >= 160) matchProb = isBoss ? 0.95 : 0.80;
  else if (f >= 80) matchProb = isBoss ? 0.85 : 0.65;
  else if (f >= 40) matchProb = isBoss ? 0.65 : 0.40;
  else if (isBoss) matchProb = 0.35;

  const fallbackGearTier = f <= 20 ? 'common' : f <= 49 ? 'rare' : 'epic';
  const pickSlotItem = (slotName) => {
    if (!unlockedSlots.includes(slotName)) return null;
    if (mythicSlotSet.has(slotName)) {
      const useUni = f >= 90 && rng() < equipUniqueChance;
      const pool = useUni ? TOWER_EQUIP_BY_TIER_SLOT.mythic_unique[slotName] : TOWER_EQUIP_BY_TIER_SLOT.mythic_free[slotName];
      const picked = pickMatchedEquip(pool, pickedPet.element, matchProb, rng)
        || pickRandomFrom(TOWER_EQUIP_BY_TIER_SLOT.mythic[slotName], rng);
      return picked ? { ...picked, slot: slotName, enchant_grade: enchantGrade } : null;
    }
    const picked = pickMatchedEquip(TOWER_EQUIP_BY_TIER_SLOT[fallbackGearTier][slotName], pickedPet.element, matchProb, rng)
      || TOWER_EQUIP_BY_TIER_SLOT.common[slotName][0];
    return picked ? { ...picked, slot: slotName, enchant_grade: enchantGrade } : null;
  };

  const equipObj = {
    weapon: pickSlotItem('weapon'),
    gem: pickSlotItem('gem'),
    soul: pickSlotItem('soul'),
  };

  let pickedDomain = null;
  let pickedSense = null;
  let pickedRealm = null;
  if (unlockedSlots.includes('domain')) {
    if (mythicSlotSet.has('domain')) {
      const useUni = f >= 90 && rng() < equipUniqueChance;
      const dPool = useUni ? TOWER_DOMAIN_POOLS.mythic_unique : TOWER_DOMAIN_POOLS.mythic_free;
      pickedDomain = pickMatchedDomain(dPool, pickedPet.element, matchProb, rng) || pickRandomFrom(TOWER_DOMAIN_POOLS.mythic, rng);
    } else {
      pickedDomain = pickMatchedDomain(TOWER_DOMAIN_POOLS[fallbackGearTier] || TOWER_DOMAIN_POOLS.rare, pickedPet.element, matchProb, rng);
    }
    if (f >= 90) {
      pickedSense = pickRandomFrom(f >= 180 ? TOWER_SENSE_POOLS.mythic : TOWER_SENSE_POOLS.public, rng);
    }
    if (f >= 160) {
      pickedRealm = pickRandomFrom(f >= 260 ? TOWER_REALM_POOLS.mythic : TOWER_REALM_POOLS.public, rng);
    }
  }

  // Đường cong lực chiến chuẩn Ver 1.7.1: F1~1k -> F50~19k -> F80~32k -> F150~55k -> F300~115k -> F500~200k-215k
  let baseCurve;
  if (f <= 5) {
    baseCurve = 0.72 + (f - 1) * 0.12;
  } else if (f <= 50) {
    baseCurve = 1.20 + Math.pow((f - 5) / 45, 1.05) * 1.15;
  } else if (f <= 100) {
    baseCurve = 2.35 + Math.pow((f - 50) / 50, 1.0) * 2.15;
  } else if (f <= 250) {
    baseCurve = 4.50 + Math.pow((f - 100) / 150, 1.02) * 5.20;
  } else {
    baseCurve = 9.70 + Math.pow((f - 250) / 250, 1.05) * 11.10;
  }

  // Siết randomVariance về ±8% (0.92..1.08x), riêng Boss là 0.96..1.08x để tránh câu may né Boss
  const randomVariance = isBoss ? (0.96 + rng() * 0.12) : (0.92 + rng() * 0.16);
  const bossMult = isMilestoneBoss ? 1.12 : (isBoss ? 1.07 : 1.0);
  const statScale = baseCurve * randomVariance * bossMult;

  const baseAtk = Math.round(pickedPet.base_atk * statScale);
  const baseDef = Math.round(pickedPet.base_def * statScale);
  const baseSpd = Math.round(pickedPet.base_spd * statScale);

  const evoMeta = isEvolvedPet ? ALL_PET_EVOLUTIONS[pickedPet.pet_type] : null;
  const npcProfile = {
    user_id: `tower_guardian_${f}`,
    username: isBoss ? `Boss Tầng ${f} • ${bossTitle}` : `Hộ Tháp Tầng ${f}`,
    avatar_url: 'assets/default_avatar.png',
    avatar_frame: evoMeta ? 'frame_v17_09_celestial_lotus' : pickedPet.rarity_key === 'mythic' ? 'crimson_phoenix' : pickedPet.rarity_key === 'epic' ? 'amethyst_celestial' : 'default',
    level,
    domain_loadout: pickedDomain ? { domain: pickedDomain, sense: pickedSense, realm: pickedRealm } : null,
    pet: {
      pet_type: pickedPet.pet_type,
      pet_name: isBoss ? `[BOSS] ${pickedPet.pet_name}` : pickedPet.pet_name,
      rarity: pickedPet.rarity,
      rarity_key: pickedPet.rarity_key,
      element: pickedPet.element,
      level,
      star,
      enchant_grade: enchantGrade,
      is_evolved: Boolean(evoMeta),
      evo_stats_applied: Boolean(evoMeta),
      base_atk: baseAtk,
      base_def: baseDef,
      base_spd: baseSpd,
      bonus_atk: 0,
      bonus_def: 0,
      bonus_spd: 0,
      hax_skill: pickedPet.hax_skill,
      hax_description: pickedPet.hax_description,
      equipment: equipObj,
    },
  };

  const combatant = await compileCombatant(npcProfile, 'defender', { ignoreDiscontent: true });
  if (isBoss) {
    combatant.critRate = Math.max(combatant.critRate, 0.14);
  }
  combatant.towerMeta = {
    floor: f,
    randomVariance: Number(randomVariance.toFixed(3)),
    mythicSlotCount,
    enchantGrade,
    hasDomain: Boolean(pickedDomain),
    isEvolved: Boolean(evoMeta),
    ultimateName: evoMeta?.ultimate?.name || null,
  };
  return combatant;
}

export function shouldSpawnFuyumiTowerCameo(floor, rng = Math.random) {
  const f = Number(floor) || 0;
  if (f < TOWER_FUYUMI_CAMEO_MIN_FLOOR || f > 500) return false;
  if (f % 5 === 0) return false;
  const chance = Number(getRuntimeConfig('economy_misc').towerFuyumiCameoChance ?? TOWER_FUYUMI_CAMEO_CHANCE);
  return rng() < chance;
}

export async function buildFuyumiTowerCameoGuardian(floor) {
  const f = Math.min(TOWER_MAX_FLOOR, Math.max(1, Number(floor) || 151));
  const now = Date.now();
  if (!_fuyumiCameoMetaCache || now >= _fuyumiCameoMetaCache.expiresAt) {
    const liveFuyumi = await compileCombatant(FUYUMI_USER_ID, 'defender', { ignoreDiscontent: true }).catch(() => null);
    _fuyumiCameoMetaCache = {
      avatarUrl: liveFuyumi?.avatarUrl || 'assets/default_avatar.png',
      avatarFrame: liveFuyumi?.avatarFrame || 'frame_v17_09_celestial_lotus',
      expiresAt: now + 5 * 60 * 1000,
    };
  }

  const fuyumiPet = PET_CATALOG.find((p) => p.pet_type === 'cuu_vi_hong_ho') || PET_CATALOG[0];
  const weapon = EQUIPMENT_CATALOG.find((e) => e.item_id === 'weapon_mythic_1') || null;
  const gem = EQUIPMENT_CATALOG.find((e) => e.item_id === 'gem_mythic_3') || null;
  const soul = EQUIPMENT_CATALOG.find((e) => e.item_id === 'soul_mythic_1') || null;
  const domain = DOMAIN_CATALOG.find((d) => d.domain_id === 'domain_fuyumi_cuu_vi_hong_mong') || null;
  const sense = DIVINE_SENSE_CATALOG.find((s) => s.sense_id === 'sense_fuyumi_thai_thuong_hong_ho') || null;
  const realm = DIVINE_REALM_CATALOG.find((r) => r.realm_id === 'realm_fuyumi_van_co_tuyet_diet') || null;

  const cameoProfile = {
    user_id: `tower_fuyumi_cameo_${f}`,
    username: 'Fuyumi',
    avatar_url: _fuyumiCameoMetaCache.avatarUrl,
    avatar_frame: _fuyumiCameoMetaCache.avatarFrame,
    level: 100,
    domain_loadout: { domain, sense, realm },
    pet: {
      pet_type: 'cuu_vi_hong_ho',
      pet_name: 'Hồng Mông Đế Nữ',
      rarity: fuyumiPet?.rarity || 'Tối Thượng Thần Thoại',
      rarity_key: fuyumiPet?.rarity_key || 'mythic',
      element: fuyumiPet?.element || 'Hỗn Độn',
      level: 100,
      star: 10,
      enchant_grade: 'S',
      is_evolved: true,
      evo_stats_applied: true,
      base_atk: fuyumiPet?.base_atk || 1000,
      base_def: fuyumiPet?.base_def || 900,
      base_spd: fuyumiPet?.base_spd || 900,
      bonus_atk: 0,
      bonus_def: 0,
      bonus_spd: 0,
      hax_skill: fuyumiPet?.hax_skill,
      hax_description: fuyumiPet?.hax_description,
      equipment: {
        weapon: weapon ? { ...weapon, enchant_grade: 'S' } : null,
        gem: gem ? { ...gem, enchant_grade: 'S' } : null,
        soul: soul ? { ...soul, enchant_grade: 'S' } : null,
      },
    },
  };

  const combatant = await compileCombatant(cameoProfile, 'defender', { ignoreDiscontent: true });
  combatant.id = `tower_fuyumi_cameo_${f}`;
  combatant.name = 'Fuyumi';
  combatant.petName = 'Hồng Mông Đế Nữ';
  combatant.atk = Math.max(combatant.atk || 0, 706126);
  combatant.def = Math.max(combatant.def || 0, 706030);
  combatant.spd = Math.max(combatant.spd || 0, 695388);
  combatant.baseAtk = combatant.atk;
  combatant.baseDef = combatant.def;
  combatant.baseSpd = combatant.spd;
  combatant.maxHp = Math.max(combatant.maxHp || 0, 3664525);
  combatant.currentHp = combatant.maxHp;
  combatant.powerScore = Math.max(combatant.powerScore || 0, 67038453);
  combatant.critRate = Math.max(combatant.critRate || 0, 0.35);
  combatant.towerMeta = {
    floor: f,
    isFuyumiCameo: true,
    isEvolved: true,
    enchantGrade: 'S',
    hasDomain: true,
  };
  return combatant;
}

async function readTowerPityClaims(cleanId) {
  if (_memQuestStore) {
    return _memQuestStore.pityClaims.get(cleanId) || { hon_nguyen_tower500_claimed: false };
  }
  const { data: pityRow, error: pityReadErr } = await supabase
    .from('v20_pity_claims')
    .select('*')
    .eq('user_id', cleanId)
    .maybeSingle();
  if (pityReadErr) {
    throw new Error(`[QuestService:challengeTower:readPity] ${pityReadErr.message || JSON.stringify(pityReadErr)}`);
  }
  return pityRow || {};
}

function isTowerClaimMarked(pityRow, state, claimKey) {
  if (!claimKey) return false;
  if (pityRow && Boolean(pityRow[claimKey])) return true;
  if (Array.isArray(pityRow?.claimed_keys) && pityRow.claimed_keys.includes(claimKey)) return true;
  if (pityRow?.tower_claims && Boolean(pityRow.tower_claims[claimKey])) return true;
  if (pityRow?.extra_claims && Boolean(pityRow.extra_claims[claimKey])) return true;
  if (pityRow?.claim_key === claimKey) return true;
  if (state?._tower_claims && Boolean(state._tower_claims[claimKey])) return true;
  return false;
}

async function markTowerPityClaimsBeforeGrant(cleanId, claimKeysToMark = [], existingPityRow = {}, state, questOverrides = {}, nowIso) {
  if (!claimKeysToMark.length) return;
  if (_memQuestStore) {
    const prev = _memQuestStore.pityClaims.get(cleanId) || {};
    const patch = { ...prev };
    const nextKeys = new Set(Array.isArray(prev.claimed_keys) ? prev.claimed_keys : []);
    for (const k of claimKeysToMark) {
      patch[k] = true;
      nextKeys.add(k);
    }
    patch.claimed_keys = Array.from(nextKeys);
    _memQuestStore.pityClaims.set(cleanId, patch);
    return;
  }

  const upsertPatch = { user_id: cleanId, updated_at: nowIso };
  for (const k of claimKeysToMark) {
    upsertPatch[k] = true;
  }
  if (existingPityRow && typeof existingPityRow.tower_claims === 'object' && existingPityRow.tower_claims !== null) {
    upsertPatch.tower_claims = {
      ...existingPityRow.tower_claims,
      ...Object.fromEntries(claimKeysToMark.map((k) => [k, true])),
    };
  }

  const { error: pityUpErr } = await supabase
    .from('v20_pity_claims')
    .upsert(upsertPatch, { onConflict: 'user_id' });

  if (pityUpErr) {
    const missingCol = pityUpErr.code === '42703'
      || pityUpErr.code === 'PGRST204'
      || /column .* does not exist|schema cache/i.test(String(pityUpErr.message || ''));
    if (!missingCol) {
      throw new Error(`[QuestService:challengeTower:upsertPity] ${pityUpErr.message || JSON.stringify(pityUpErr)}`);
    }
    const basePatch = { user_id: cleanId, updated_at: nowIso };
    if (claimKeysToMark.includes('hon_nguyen_tower500_claimed')) {
      basePatch.hon_nguyen_tower500_claimed = true;
    }
    const { error: baseErr } = await supabase
      .from('v20_pity_claims')
      .upsert(basePatch, { onConflict: 'user_id' });
    if (baseErr) {
      throw new Error(`[QuestService:challengeTower:upsertPity] ${baseErr.message || JSON.stringify(baseErr)}`);
    }
    const nextTowerClaims = {
      ...(state._tower_claims || {}),
      ...Object.fromEntries(claimKeysToMark.map((k) => [k, true])),
    };
    state._tower_claims = nextTowerClaims;
    questOverrides._tower_claims = nextTowerClaims;
  }
}

export async function challengeTower(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  if (!supabase && !_memQuestStore) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Supabase chưa sẵn sàng.' };

  return withQuestLock(cleanId, async () => {
    const now = options.now instanceof Date ? options.now : new Date();
    let user = null;
    let activePetRow = null;

    if (_memQuestStore) {
      user = _memQuestStore.users.get(cleanId) || {
        user_id: cleanId,
        username: pickCleanDisplayValue(options.username, options.fallbackUsername) || `TuSi_${cleanId.slice(-4)}`,
        linh_thach: 0,
        custom_title: 'Tân Thủ Nhập Đạo',
      };
      _memQuestStore.users.set(cleanId, user);
      const memPets = _memQuestStore.pets.get(cleanId);
      if (Array.isArray(memPets)) {
        activePetRow = memPets.find((p) => p?.is_active) || memPets[0] || null;
      } else if (memPets && typeof memPets === 'object') {
        activePetRow = memPets;
      }
    } else {
      const initRes = await ensureUserInitialized(cleanId, {
        username: pickCleanDisplayValue(options.username, options.fallbackUsername),
        avatarUrl: pickCleanDisplayValue(options.avatarUrl),
      });
      user = initRes?.user;
      if (!user) return { success: false, status: 500, error: 'USER_INIT_FAILED', message: 'Không thể khởi tạo hồ sơ.' };

      const { data: petData } = await supabase
        .from('user_pets')
        .select('pet_name, status')
        .eq('user_id', cleanId)
        .eq('is_active', true)
        .maybeSingle();
      activePetRow = petData || null;
    }
    if (activePetRow?.status === 'exploring') {
      return {
        success: false,
        status: 400,
        error: 'PET_BUSY_EXPLORING',
        message: `${uiEm('ui_compass_dir')} Linh Thú chính **${activePetRow.pet_name}** đang đi **Khám Phá Bản Đồ** (\`/explorer\`), tạm khóa leo Tháp Thí Luyện! Hãy đổi sang Linh Thú phụ khác bằng \`/linhthu\` để tiếp tục leo tháp.`,
      };
    }
    if (activePetRow?.status === 'injured') {
      return {
        success: false,
        status: 400,
        error: 'PET_INJURED',
        message: `${uiEm('ui_heal_band')} Linh Thú chính **${activePetRow.pet_name}** đang bị **Trọng Thương** — hãy dùng **Cửu Chuyển Hoàn Hồn Lộ** trong \`/explorer\` hoặc đổi Linh Thú khác.`,
      };
    }

    // Chặn 100% Đình Công TRƯỚC khi trừ lượt / cooldown / chìa khóa Tháp
    const discState = !_memQuestStore ? await getActivePetDiscontentState(cleanId, { now }).catch(() => null) : null;
    if (discState?.isStrike) {
      return {
        success: false,
        status: 400,
        error: 'PET_DISCONTENT_STRIKE',
        discontent: discState.discontent,
        message: `${em('pet_wallet_pouch', uiEm('ui_warn'))} Linh Thú chính **${discState.pet?.pet_name || 'Linh Thú'}** đang **Đình Công (100% Khó Chịu)**! Hãy mở \`/quanli\` dùng **Bồi Thường Khẩn** để hạ \`100% -> 65%\` rồi mới leo Tháp.`,
      };
    }

    const state = await loadNormalizedQuestRow(cleanId, now);
    if (state.tower_floor >= TOWER_MAX_FLOOR) {
      return {
        success: false,
        status: 400,
        error: 'TOWER_MAXED',
        message: `${em('su_winner_trophy')} Chúc mừng đạo hữu đã chinh phục đỉnh cao **Tầng ${TOWER_MAX_FLOOR}/${TOWER_MAX_FLOOR}** của Tháp Thí Luyện!`,
      };
    }

    const econCfg = getRuntimeConfig('economy_misc');
    const towerDailyAttempts = Number(econCfg.towerDailyAttempts ?? TOWER_DAILY_ATTEMPTS_LIMIT);
    const towerWinLt = Number(econCfg.towerWinLt ?? TOWER_WIN_BONUS_LT);
    const towerLossLt = Number(econCfg.towerLossLt ?? TOWER_LOSS_PENALTY_LT);
    if (state.tower_attempts_today >= towerDailyAttempts) {
      return {
        success: false,
        status: 400,
        error: 'TOWER_LIMIT_REACHED',
        message: `Hôm nay đã dùng hết **${towerDailyAttempts}/${towerDailyAttempts}** lượt khiêu chiến Tháp Thí Luyện. Hãy quay lại vào ngày mai (UTC+7)!`,
      };
    }

    if (options.enforceCooldown !== false) {
      const cd = checkTowerCooldown(cleanId, now.getTime());
      if (cd.blocked) {
        return {
          success: false,
          status: 200,
          error: 'TOWER_COOLDOWN',
          cooldown_seconds: cd.waitSeconds,
          message: `${em('su_arena')} Linh Thú vừa giao chiến tại Tháp Thí Luyện! Vui lòng nghỉ **${cd.waitSeconds} giây** rồi hãy khiêu chiến tầng tiếp theo.`,
        };
      }
      markTowerCooldown(cleanId, now.getTime());
    }

    const targetFloor = state.tower_floor + 1;
    const isBoss = targetFloor % 5 === 0;
    const isFixedFloor = targetFloor >= 501;
    const milestone = TOWER_MILESTONE_BONUSES[targetFloor] || null;
    const rngFn = typeof options.rng === 'function' ? options.rng : Math.random;
    const cameoRng = typeof options.cameoRng === 'function' ? options.cameoRng : Math.random;
    const isFuyumiCameo = options.forceFuyumiCameo === true
      || (options.disableFuyumiCameo !== true && shouldSpawnFuyumiTowerCameo(targetFloor, cameoRng));
    const guardian = isFuyumiCameo
      ? await buildFuyumiTowerCameoGuardian(targetFloor)
      : await buildTowerGuardian(targetFloor, rngFn);
    const attackerInput = options.attackerProfile
      || (_memQuestStore ? _memQuestStore.profiles.get(cleanId) : null)
      || cleanId;
    const battleRes = await simulateBattle(attackerInput, guardian, {
      mode: 'tower',
      battleKind: 'tower',
      maxTurns: 60,
      defenderWinsOnTimeout: true,
      preRender: options.preRender !== false,
      preRenderMode: 'final_only',
      skipQuestTracking: true,
      seed: options.seed,
    });
    if (battleRes && battleRes.success === false) {
      return battleRes;
    }

    const rawWon = battleRes.winner?.id === cleanId
      || (attackerInput?.user_id && battleRes.winner?.id === attackerInput.user_id)
      || battleRes.winnerRole === 'attacker';
    const won = isFuyumiCameo ? true : rawWon;
    const nextFloor = won ? targetFloor : state.tower_floor;
    const nextAttempts = state.tower_attempts_today + 1;
    const nextBattles = state.battles_today + 1;
    const nextWins = state.wins_today + (won ? 1 : 0);
    const nextWeeklyWins = state.weekly_battle_wins + (won ? 1 : 0);
    const nextProg = {
      ...state.daily_progress,
      tower: state.daily_progress.tower + 1,
    };

    let rewardLt = 0;
    let rewardStarStones = 0;
    let rewardEnchantStones = 0;
    let rewardPetTickets = 0;
    let rewardEquipTickets = 0;
    let rewardTickets = 0;
    let rewardAbsoluteStones = 0;
    let rewardChaosShards = 0;
    let rewardEvoCrystals = 0;
    let rewardChanThanBinhManh = 0;
    let rewardFarmAutoCards = 0;
    let rewardForgeResetCards = 0;
    let rewardHonNguyenDaoTinh = 0;
    let rewardCrossResetCard = null;
    let rewardCrossResetCardGranted = null;
    let rewardCrossResetCardCapped = false;
    let awardedTitle = null;

    const hnClaimKey = TOWER_HON_NGUYEN_CLAIM_KEY_BY_FLOOR[targetFloor] || null;
    const forgeResetClaimKey = TOWER_FORGE_RESET_CLAIM_KEY_BY_FLOOR[targetFloor] || null;
    const needsPityCheck = Boolean(won && (hnClaimKey || forgeResetClaimKey));
    const pityRow = needsPityCheck ? await readTowerPityClaims(cleanId) : {};
    const claimKeysToMark = [];

    if (won) {
      const cosmeticBuffs = computeCosmeticBuffTotals(user.avatar_frame, user.background_url);
      const fortuneInfo = !_memQuestStore ? await getEffectiveLuckAndFortune(cleanId).catch(() => null) : null;
      const baseFloorLt = computeTowerFloorRewardLt(targetFloor);
      if (isFixedFloor) {
        const bondRes = !_memQuestStore
          ? await applyAllSourceLtBonus(cleanId, baseFloorLt).catch(() => ({ finalLt: baseFloorLt, bonusPct: 0 }))
          : { finalLt: baseFloorLt, bonusPct: 0 };
        const extraLtPct = Number(cosmeticBuffs.ltPct || 0) + Number(fortuneInfo?.fortuneLtPct || 0);
        rewardLt = extraLtPct === 0
          ? bondRes.finalLt
          : Math.round(baseFloorLt * Math.max(0.5, 1 + (extraLtPct + Number(bondRes.bonusPct || 0)) / 100));
      } else {
        const bondInfo = !_memQuestStore ? await getActivePetBondBuffs(cleanId).catch(() => null) : null;
        const bondLtPct = Number(bondInfo?.buffs?.allSourceLtPct || 0);
        rewardLt = Math.round(baseFloorLt * Math.max(0.5, 1 + (Number(cosmeticBuffs.ltPct || 0) + Number(fortuneInfo?.fortuneLtPct || 0) + bondLtPct) / 100));
      }

      if (isBoss) {
        rewardStarStones += 1;
        rewardEnchantStones += 1;
      }
      if (targetFloor % 10 === 0) {
        rewardPetTickets += 1;
      }
      if (milestone) {
        rewardLt += Number(milestone.lt || 0);
        rewardEnchantStones += Number(milestone.enchantStones || 0);
        if (milestone.petTickets !== undefined || milestone.equipTickets !== undefined) {
          rewardPetTickets += Number(milestone.petTickets || 0);
          rewardEquipTickets += Number(milestone.equipTickets || 0);
        } else {
          rewardPetTickets += Number(milestone.tickets || 0);
        }
        rewardAbsoluteStones += Number(milestone.absoluteStones || 0);
        rewardChaosShards += Number(milestone.chaosShards || 0);
        rewardEvoCrystals += Number(milestone.evoCrystals || 0);
        rewardFarmAutoCards += Number(milestone.farmAutoCards || 0);
      }

      if (isFixedFloor && targetFloor % 10 === 0) {
        rewardChanThanBinhManh += 1;
        const autoRoll = rngFn();
        const forgeRoll = rngFn();
        if (autoRoll < 0.05) rewardFarmAutoCards += 1;
        if (forgeRoll < 0.008) rewardForgeResetCards += 1;
      }
      if (targetFloor >= 500 && targetFloor % 10 === 0) {
        const dropRng = typeof options?.dropRng === 'function' ? options.dropRng : rngFn;
        rewardCrossResetCard = rollCrossModeResetCard('solo_tower_boss', dropRng);
      }

      if (hnClaimKey && milestone?.honNguyenDaoTinh > 0 && !isTowerClaimMarked(pityRow, state, hnClaimKey)) {
        rewardHonNguyenDaoTinh = Number(milestone.honNguyenDaoTinh || 1);
        claimKeysToMark.push(hnClaimKey);
      }
      if (forgeResetClaimKey && milestone?.forgeResetCards > 0 && !isTowerClaimMarked(pityRow, state, forgeResetClaimKey)) {
        rewardForgeResetCards += Number(milestone.forgeResetCards || 1);
        claimKeysToMark.push(forgeResetClaimKey);
      }

      rewardTickets = rewardPetTickets + rewardEquipTickets;
    }

    const nowIso = now.toISOString();
    const currentBal = Number(user.linh_thach || 0);
    let newBal = won ? currentBal + rewardLt : Math.max(0, currentBal - towerLossLt);
    let actualLtDelta = newBal - currentBal;

    const nextUnlockedTitles = [...(state._unlocked_titles || [])];
    const shouldUpdateActiveTitle = Boolean(won && targetFloor === TOWER_MAX_FLOOR && String(cleanId) !== FUYUMI_USER_ID);
    if (won && targetFloor === TOWER_MAX_FLOOR) {
      awardedTitle = `« ${TOWER_F1000_TITLE} »`;
      const prevTitle = String(user?.custom_title || '').trim();
      if (prevTitle && !nextUnlockedTitles.includes(prevTitle)) {
        nextUnlockedTitles.push(prevTitle);
      }
      if (!nextUnlockedTitles.includes(TOWER_F1000_TITLE)) {
        nextUnlockedTitles.push(TOWER_F1000_TITLE);
      }
    }

    const questOverrides = {
      daily_progress: nextProg,
      battles_today: nextBattles,
      wins_today: nextWins,
      tower_floor: nextFloor,
      tower_attempts_today: nextAttempts,
      weekly_battle_wins: nextWeeklyWins,
      _tower_claims: { ...(state._tower_claims || {}) },
      _unlocked_titles: nextUnlockedTitles,
    };

    // Guard 1-time milestone claims in v20_pity_claims BEFORE mutating user_quests, LT, title, or inventory items
    if (claimKeysToMark.length > 0) {
      await markTowerPityClaimsBeforeGrant(cleanId, claimKeysToMark, pityRow, state, questOverrides, nowIso);
    }

    if (_memQuestStore) {
      const payload = buildQuestUpsertPayload(cleanId, state, questOverrides, nowIso);
      _memQuestStore.quests.set(cleanId, payload);
      if (won && rewardLt > 0) {
        user.linh_thach = currentBal + rewardLt;
        newBal = user.linh_thach;
        actualLtDelta = rewardLt;
      } else if (!won && towerLossLt > 0) {
        const lossAmt = Math.min(currentBal, towerLossLt);
        user.linh_thach = currentBal - lossAmt;
        newBal = user.linh_thach;
        actualLtDelta = -lossAmt;
      }
      if (shouldUpdateActiveTitle) {
        user.custom_title = TOWER_F1000_TITLE;
      }
      _memQuestStore.users.set(cleanId, user);
    } else {
      const { error: qUpErr } = await upsertQuestRowSafe(
        buildQuestUpsertPayload(cleanId, state, questOverrides, nowIso),
      );
      if (qUpErr) {
        throw new Error(`[QuestService:challengeTower:write] ${qUpErr.message || JSON.stringify(qUpErr)}`);
      }

      if (won && rewardLt > 0) {
        const ltRes = await adjustUserLinhThachAtomic(cleanId, rewardLt, { client: supabase });
        if (!ltRes.ok) {
          throw new Error(`[QuestService:challengeTower:lt] ${ltRes.error || 'UNKNOWN'}`);
        }
        if (ltRes.newBalance !== null) newBal = ltRes.newBalance;
        actualLtDelta = rewardLt;
      } else if (!won && towerLossLt > 0) {
        const initialLoss = Math.min(currentBal, towerLossLt);
        if (initialLoss > 0) {
          let ltRes = await adjustUserLinhThachAtomic(cleanId, -initialLoss, { client: supabase });
          if (!ltRes.ok && ltRes.error === 'INSUFFICIENT_LT') {
            const clampLoss = Math.min(Number(ltRes.newBalance ?? 0), towerLossLt);
            if (clampLoss > 0) {
              ltRes = await adjustUserLinhThachAtomic(cleanId, -clampLoss, { client: supabase });
              actualLtDelta = ltRes.ok ? -clampLoss : 0;
            } else {
              actualLtDelta = 0;
              ltRes = { ok: true, newBalance: Number(ltRes.newBalance ?? 0) };
            }
          } else if (ltRes.ok) {
            actualLtDelta = -initialLoss;
          }
          if (!ltRes.ok) {
            throw new Error(`[QuestService:challengeTower:ltLoss] ${ltRes.error || 'UNKNOWN'}`);
          }
          if (ltRes.newBalance !== null) newBal = ltRes.newBalance;
        } else {
          actualLtDelta = 0;
          newBal = currentBal;
        }
      }

      if (shouldUpdateActiveTitle) {
        const { error: titleErr } = await supabase
          .from('users')
          .update({ custom_title: TOWER_F1000_TITLE, updated_at: nowIso })
          .eq('user_id', cleanId);
        if (titleErr) {
          throw new Error(`[QuestService:challengeTower:title] ${titleErr.message || JSON.stringify(titleErr)}`);
        }
      }
    }

    const itemTasks = [];
    if (rewardStarStones > 0) {
      itemTasks.push(addInventoryItem(cleanId, 'pet_star_stone', 'consumable', rewardStarStones));
    }
    if (rewardEnchantStones > 0) {
      itemTasks.push(addInventoryItem(cleanId, 'enchant_stone', 'consumable', rewardEnchantStones));
    }
    if (rewardPetTickets > 0) {
      itemTasks.push(addInventoryItem(cleanId, 'gacha_ticket_pet', 'consumable', rewardPetTickets));
    }
    if (rewardEquipTickets > 0) {
      itemTasks.push(addInventoryItem(cleanId, 'gacha_ticket_equip', 'consumable', rewardEquipTickets));
    }
    if (rewardAbsoluteStones > 0) {
      itemTasks.push(addInventoryItem(cleanId, 'enchant_stone_absolute', 'consumable', rewardAbsoluteStones));
    }
    if (rewardChaosShards > 0) {
      itemTasks.push(addInventoryItem(cleanId, 'chaos_essence_shard', 'consumable', rewardChaosShards));
    }
    if (rewardEvoCrystals > 0) {
      itemTasks.push(addInventoryItem(cleanId, 'evo_crystal', 'consumable', rewardEvoCrystals));
    }
    if (rewardChanThanBinhManh > 0) {
      itemTasks.push(addInventoryItem(cleanId, 'chan_than_binh_manh', 'consumable', rewardChanThanBinhManh));
    }
    if (rewardFarmAutoCards > 0) {
      itemTasks.push(addInventoryItem(cleanId, 'farm_auto_card', 'consumable', rewardFarmAutoCards));
    }
    if (rewardForgeResetCards > 0) {
      itemTasks.push(addInventoryItem(cleanId, 'unique_forge_reset_card', 'consumable', rewardForgeResetCards));
    }
    if (rewardHonNguyenDaoTinh > 0) {
      itemTasks.push(addInventoryItem(cleanId, 'hon_nguyen_dao_tinh', 'consumable', rewardHonNguyenDaoTinh));
    }
    if (rewardCrossResetCard) {
      itemTasks.push((async () => {
        const dropRes = await tryGrantResetCardDrop(_memQuestStore ? null : supabase, cleanId, 'solo_tower_boss', {
          forcedItemId: rewardCrossResetCard,
          skipInvalidate: true,
          grantInMemory: _memQuestStore
            ? (iid, ms) => grantMemQuestInventory(cleanId, iid, 1, ms)
            : undefined,
        });
        if (dropRes.granted) rewardCrossResetCardGranted = dropRes.itemId;
        if (dropRes.capped) rewardCrossResetCardCapped = true;
      })());
    }
    if (itemTasks.length > 0) {
      await Promise.all(itemTasks);
      if (!_memQuestStore) invalidateInventoryCache(cleanId);
    }
    if (!_memQuestStore) {
      await grantCombatBondPoints(cleanId, 'tower_vein', 3, { now }).catch(() => null);
    }

    const rewardSummary = [
      rewardLt > 0
        ? `+${rewardLt.toLocaleString('vi-VN')} ${em('su_linhthach')}${!isFixedFloor ? ` *(gồm +${towerWinLt} LT thắng trận)*` : ''}`
        : '',
      rewardStarStones > 0 ? `+${rewardStarStones} ${em('pet_star_stone')}` : '',
      rewardEnchantStones > 0 ? `+${rewardEnchantStones} ${em('enchant_stone')}` : '',
      rewardPetTickets > 0 ? `+${rewardPetTickets} ${em('gacha_ticket_pet')}` : '',
      rewardEquipTickets > 0 ? `+${rewardEquipTickets} ${em('gacha_ticket_equip')}` : '',
      rewardAbsoluteStones > 0 ? `+${rewardAbsoluteStones} ${em('enchant_stone_absolute')}` : '',
      rewardChaosShards > 0 ? `+${rewardChaosShards} ${em('chaos_essence_shard')} **Mảnh Tinh Hoa Hỗn Độn**` : '',
      rewardEvoCrystals > 0 ? `+${rewardEvoCrystals} ${em('evo_crystal')} **Hồng Mông Tiến Hóa Tinh**` : '',
      rewardChanThanBinhManh > 0 ? `+${rewardChanThanBinhManh} ${em('chan_than_binh_manh', em('chaos_essence_shard'))} **Mảnh Chân Thần Binh Tinh**` : '',
      rewardFarmAutoCards > 0 ? `+${rewardFarmAutoCards} ${em('farm_auto_card', uiEm('ui_clock_timer'))} **Thẻ Tự Động Chăm Farm**` : '',
      rewardForgeResetCards > 0 ? `+${rewardForgeResetCards} ${em('unique_forge_reset_card', em('su_sparkle'))} **Thẻ Tẩy Trần Dung Luyện**` : '',
      rewardHonNguyenDaoTinh > 0 ? `+${rewardHonNguyenDaoTinh} ${em('hon_nguyen_dao_tinh', em('su_tier_honnguyen'))} **Hồn Nguyên Đạo Tinh**` : '',
      rewardCrossResetCardGranted ? `+1 ${em(rewardCrossResetCardGranted)} **${RESET_CARD_NAMES[rewardCrossResetCardGranted] || rewardCrossResetCardGranted}**` : '',
      rewardCrossResetCardCapped ? '*Túi đã đầy 10/10 thẻ Reset chéo vừa rơi*' : '',
      awardedTitle ? `Danh hiệu **${awardedTitle}**` : '',
    ].filter(Boolean).join(' • ');

    const rawPetName = String(guardian.petName || '');
    const hasPrefix = rawPetName.startsWith('[BOSS]') || rawPetName.startsWith('[ĐẠI ĐẾ]');
    const tierBadge = guardian.isHonNguyen && !rawPetName.includes('Hồn Nguyên')
      ? ' *(Hồn Nguyên)*'
      : guardian.isEvolved && !rawPetName.includes('Chân Thần')
        ? ' *(Chân Thần)*'
        : '';
    const guardianDisplayName = `${isBoss && !hasPrefix ? '[BOSS] ' : ''}${rawPetName}${tierBadge}`;

    return {
      success: true,
      won,
      floor: targetFloor,
      is_boss: isBoss,
      is_milestone: Boolean(milestone),
      is_fixed_floor: isFixedFloor,
      is_fuyumi_cameo: isFuyumiCameo,
      new_tower_floor: nextFloor,
      attempts_used: nextAttempts,
      attempts_limit: towerDailyAttempts,
      reward_linh_thach: won ? rewardLt : actualLtDelta,
      reward_star_stones: rewardStarStones,
      reward_enchant_stones: rewardEnchantStones,
      reward_tickets: rewardTickets,
      reward_pet_tickets: rewardPetTickets,
      reward_equip_tickets: rewardEquipTickets,
      reward_absolute_stones: rewardAbsoluteStones,
      reward_chaos_shards: rewardChaosShards,
      reward_evo_crystals: rewardEvoCrystals,
      reward_chan_than_binh_manh: rewardChanThanBinhManh,
      reward_farm_auto_cards: rewardFarmAutoCards,
      reward_unique_forge_reset_cards: rewardForgeResetCards,
      reward_hon_nguyen_dao_tinh: rewardHonNguyenDaoTinh,
      reward_cross_reset_card: rewardCrossResetCardGranted,
      reward_cross_reset_card_capped: rewardCrossResetCardCapped,
      awarded_title: awardedTitle,
      unlocked_title: awardedTitle,
      linh_thach: newBal,
      battle_id: battleRes.battleId,
      webLogUrl: battleRes.webLogUrl,
      image_url: battleRes.finalImageWebpUrl || battleRes.reportImageUrl,
      message: isFuyumiCameo
        ? `${em('su_winner_trophy')} **KỲ NGỘ THÁP TẦNG ${targetFloor} — HÓA THÂN FUYUMI!**\n• Bạn bất ngờ chạm trán **Fuyumi** (\`${Number(guardian.powerScore || 67038453).toLocaleString('vi-VN')}\` Lực • **${guardian.petName}** • Full S & 3 Lãnh Địa Độc Nhất)!\n• Sau **${battleRes.turnCount} hiệp** giao lưu, **Fuyumi** mỉm cười nương tay và **tính thắng cho bạn vượt Tầng ${targetFloor}**!\n• **Phần thưởng:** ${rewardSummary}\n• Tiến độ Tháp: \`Tầng ${nextFloor}/${TOWER_MAX_FLOOR}\` • Lượt hôm nay: \`${nextAttempts}/${towerDailyAttempts}\``
        : won
          ? `${em('su_winner_trophy')} **VƯỢT THÁP TẦNG ${targetFloor} THÀNH CÔNG!**${milestone ? ` *(CHINH PHỤC MỐC TẦNG ${targetFloor}!)*` : isBoss ? ' *(Hạ gục Yêu Vương Boss!)*' : ''}\n• Giao chiến với **${guardianDisplayName}** (Hệ ${guardian.element} • Lv.${guardian.level}) thắng sau **${battleRes.turnCount} hiệp**.\n• **Phần thưởng:** ${rewardSummary}\n• Tiến độ Tháp: \`Tầng ${nextFloor}/${TOWER_MAX_FLOOR}\` • Lượt hôm nay: \`${nextAttempts}/${towerDailyAttempts}\``
          : `${em('su_arena')} **KHIÊU CHIẾN THÁP TẦNG ${targetFloor} THẤT BẠI!**\n• **${guardianDisplayName}** (Hệ ${guardian.element} • Lv.${guardian.level}) quá mạnh sau **${battleRes.turnCount} hiệp**.\n• Phạt thất bại: **${actualLtDelta} ${em('su_linhthach')} Linh Thạch** *(Ví còn: ${newBal.toLocaleString('vi-VN')} LT)*.\n• Hãy nâng cấp Linh Thú (\`/linhthu\`), Khắc Ấn (\`/enchant\`) hoặc mặc thêm Pháp Bảo (\`/equip\`) rồi thử lại!\n• Lượt hôm nay: \`${nextAttempts}/${towerDailyAttempts}\``,
      footer: '',
    };
  });
}

export async function claimWeeklyQuests(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  const db = options.supabase !== undefined ? options.supabase : supabase;
  if (!db && !_memQuestStore) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Supabase chưa sẵn sàng.' };

  return withQuestLock(cleanId, async () => {
    const now = options.now instanceof Date ? options.now : new Date();
    let user = null;
    if (_memQuestStore) {
      user = _memQuestStore.users.get(cleanId) || { user_id: cleanId, username: `TuSi_${cleanId.slice(-4)}`, linh_thach: 0 };
      _memQuestStore.users.set(cleanId, user);
    } else if (db !== _supabase) {
      const { data: uRow } = await db
        .from('users')
        .select('user_id, username, linh_thach')
        .eq('user_id', cleanId)
        .maybeSingle();
      user = uRow || { user_id: cleanId, username: `TuSi_${cleanId.slice(-4)}`, linh_thach: 0 };
    } else {
      const initRes = await ensureUserInitialized(cleanId, {
        username: pickCleanDisplayValue(options.username, options.fallbackUsername),
        avatarUrl: pickCleanDisplayValue(options.avatarUrl),
      });
      user = initRes?.user || null;
    }
    if (!user) return { success: false, status: 500, error: 'USER_INIT_FAILED', message: 'Không thể khởi tạo hồ sơ.' };

    const state = await loadNormalizedQuestRow(cleanId, now, db);
    const jobsDone = state.weekly_jobs_done >= WEEKLY_CONTRACTS_CONFIG.jobs.target;
    const winsDone = state.weekly_battle_wins >= WEEKLY_CONTRACTS_CONFIG.wins.target;
    const expDone = state.weekly_exp_earned >= WEEKLY_CONTRACTS_CONFIG.exp.target;
    const dungeonDone = state.weekly_dungeon_explorer_done >= WEEKLY_CONTRACTS_CONFIG.dungeon_explorer.target;
    const quanliDone = state.weekly_quanli_done >= WEEKLY_CONTRACTS_CONFIG.quanli.target;
    const allDone = jobsDone && winsDone && expDone && dungeonDone && quanliDone;

    let totalLt = 0;
    let totalStones = 0;
    const claimedLabels = [];

    let nextClaimedJobs = state.weekly_claimed_jobs;
    let nextClaimedWins = state.weekly_claimed_wins;
    let nextClaimedExp = state.weekly_claimed_exp;
    let nextClaimedDungeon = state.weekly_claimed_dungeon_explorer;
    let nextClaimedQuanli = state.weekly_claimed_quanli;
    let nextBonusClaimed = state.weekly_bonus_claimed;

    if (jobsDone && !nextClaimedJobs) {
      nextClaimedJobs = true;
      totalLt += WEEKLY_CONTRACTS_CONFIG.jobs.rewardLt;
      totalStones += WEEKLY_CONTRACTS_CONFIG.jobs.rewardStones;
      claimedLabels.push(WEEKLY_CONTRACTS_CONFIG.jobs.label);
    }
    if (winsDone && !nextClaimedWins) {
      nextClaimedWins = true;
      totalLt += WEEKLY_CONTRACTS_CONFIG.wins.rewardLt;
      totalStones += WEEKLY_CONTRACTS_CONFIG.wins.rewardStones;
      claimedLabels.push(WEEKLY_CONTRACTS_CONFIG.wins.label);
    }
    if (expDone && !nextClaimedExp) {
      nextClaimedExp = true;
      totalLt += WEEKLY_CONTRACTS_CONFIG.exp.rewardLt;
      totalStones += WEEKLY_CONTRACTS_CONFIG.exp.rewardStones;
      claimedLabels.push(WEEKLY_CONTRACTS_CONFIG.exp.label);
    }
    if (dungeonDone && !nextClaimedDungeon) {
      nextClaimedDungeon = true;
      totalLt += WEEKLY_CONTRACTS_CONFIG.dungeon_explorer.rewardLt;
      totalStones += WEEKLY_CONTRACTS_CONFIG.dungeon_explorer.rewardStones;
      claimedLabels.push(WEEKLY_CONTRACTS_CONFIG.dungeon_explorer.label);
    }
    if (quanliDone && !nextClaimedQuanli) {
      nextClaimedQuanli = true;
      totalLt += WEEKLY_CONTRACTS_CONFIG.quanli.rewardLt;
      totalStones += WEEKLY_CONTRACTS_CONFIG.quanli.rewardStones;
      claimedLabels.push(WEEKLY_CONTRACTS_CONFIG.quanli.label);
    }
    let claimedFullBonus = false;
    if (allDone && !nextBonusClaimed) {
      claimedFullBonus = true;
      nextBonusClaimed = true;
      totalLt += WEEKLY_CONTRACTS_CONFIG.bonus.rewardLt;
      totalStones += WEEKLY_CONTRACTS_CONFIG.bonus.rewardStones;
      claimedLabels.push(WEEKLY_CONTRACTS_CONFIG.bonus.label);
    }

    if (claimedLabels.length === 0) {
      if (nextClaimedJobs && nextClaimedWins && nextClaimedExp && nextClaimedDungeon && nextClaimedQuanli && nextBonusClaimed) {
        return {
          success: false,
          status: 400,
          error: 'WEEKLY_ALREADY_CLAIMED',
          message: `${em('su_sparkle')} Bạn đã nhận trọn bộ thưởng **Hợp Đồng Tuần (${state.weekly_week_key})** rồi! Chờ Thứ Hai \`00:00 UTC+7\` nhé.`,
        };
      }
      return {
        success: false,
        status: 400,
        error: 'WEEKLY_NOT_READY',
        message: [
          `Chưa có Hợp Đồng Tuần mới nào đủ điều kiện nhận thưởng!`,
          `• Làm việc: \`${state.weekly_jobs_done}/${WEEKLY_CONTRACTS_CONFIG.jobs.target}\` ${nextClaimedJobs ? '(Đã nhận)' : ''}`,
          `• Thắng trận: \`${state.weekly_battle_wins}/${WEEKLY_CONTRACTS_CONFIG.wins.target}\` ${nextClaimedWins ? '(Đã nhận)' : ''}`,
          `• EXP Tuần: \`${state.weekly_exp_earned.toLocaleString('vi-VN')}/${WEEKLY_CONTRACTS_CONFIG.exp.target.toLocaleString('vi-VN')}\` ${nextClaimedExp ? '(Đã nhận)' : ''}`,
          `• Bí Cảnh / Thám Hiểm: \`${state.weekly_dungeon_explorer_done}/${WEEKLY_CONTRACTS_CONFIG.dungeon_explorer.target}\` ${nextClaimedDungeon ? '(Đã nhận)' : ''}`,
          `• Phố Thương Mại (/quanli): \`${state.weekly_quanli_done}/${WEEKLY_CONTRACTS_CONFIG.quanli.target}\` ${nextClaimedQuanli ? '(Đã nhận)' : ''}`,
        ].join('\n'),
      };
    }

    const nowIso = now.toISOString();
    if (!_memQuestStore && db === _supabase) {
      totalLt = (await applyAllSourceLtBonus(cleanId, totalLt).catch(() => ({ finalLt: totalLt }))).finalLt;
    }
    let newBal = Number(user.linh_thach || 0) + totalLt;

    const weeklyUpsertPayload = buildQuestUpsertPayload(cleanId, state, {
      weekly_claimed_jobs: nextClaimedJobs,
      weekly_claimed_wins: nextClaimedWins,
      weekly_claimed_exp: nextClaimedExp,
      weekly_claimed_dungeon_explorer: nextClaimedDungeon,
      weekly_claimed_quanli: nextClaimedQuanli,
      weekly_bonus_claimed: nextBonusClaimed,
    }, nowIso);

    if (_memQuestStore) {
      _memQuestStore.quests.set(cleanId, weeklyUpsertPayload);
      user.linh_thach = newBal;
      _memQuestStore.users.set(cleanId, user);
    } else {
      const { error: wUpErr } = await upsertQuestRowSafe(weeklyUpsertPayload, db);
      if (wUpErr) {
        throw new Error(`[QuestService:claimWeeklyQuests:write] ${wUpErr.message || JSON.stringify(wUpErr)}`);
      }

      if (totalLt > 0) {
        const ltRes = await adjustUserLinhThachAtomic(cleanId, totalLt, { client: db });
        if (!ltRes.ok) {
          throw new Error(`[QuestService:claimWeeklyQuests:lt] ${ltRes.error || 'UNKNOWN'}`);
        }
        if (ltRes.newBalance !== null) newBal = ltRes.newBalance;
      }
    }
    if (totalStones > 0) {
      await addInventoryItem(cleanId, 'enchant_stone', 'consumable', totalStones, { client: db });
    }

    let crossDropRes = null;
    if (claimedFullBonus) {
      const dropRng = typeof options.rng === 'function' ? options.rng : Math.random;
      crossDropRes = await tryGrantResetCardDrop(_memQuestStore ? null : db, cleanId, 'weekly_contract', {
        rng: dropRng,
        grantInMemory: _memQuestStore
          ? (iid, ms) => grantMemQuestInventory(cleanId, iid, 1, ms)
          : undefined,
      });
    }

    const extraDropLines = [];
    if (crossDropRes?.granted) {
      extraDropLines.push(`• ${crossDropRes.icon} **Thưởng Hoàn Thành 5/5 Hợp Đồng Tuần:** **+1 ${crossDropRes.name}**!`);
    } else if (crossDropRes?.capped) {
      extraDropLines.push(`• *Túi đã đầy 10/10 thẻ Reset chéo vừa rơi.*`);
    }

    return {
      success: true,
      week_key: state.weekly_week_key,
      claimed_contracts: claimedLabels,
      reward_linh_thach: totalLt,
      reward_enchant_stones: totalStones,
      reward_cross_reset_card: crossDropRes?.granted ? crossDropRes.itemId : null,
      reward_cross_reset_card_capped: Boolean(crossDropRes?.capped),
      linh_thach: newBal,
      linh_thach_fmt: newBal.toLocaleString('vi-VN'),
      message: [
        `${em('su_winner_trophy')} **NHẬN THƯỞNG HỢP ĐỒNG TUẦN THÀNH CÔNG!**`,
        ...claimedLabels.map((lbl) => `• ${uiEm('ui_check')} ${lbl}`),
        `• Tổng nhận: **+${totalLt.toLocaleString('vi-VN')}** ${em('su_linhthach')} **Linh Thạch** • **+${totalStones}** ${em('enchant_stone')} **Đá Khắc Ấn**`,
        ...extraDropLines,
        `• Số dư hiện tại: **${newBal.toLocaleString('vi-VN')} Linh Thạch**`,
      ].join('\n'),
    };
  });
}

export async function resetTowerAttempts(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  if (!supabase && !_memQuestStore) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Supabase chưa sẵn sàng.' };

  return withQuestLock(cleanId, async () => {
    const now = options.now instanceof Date ? options.now : new Date();
    if (!_memQuestStore) {
      const { user } = await ensureUserInitialized(cleanId, {
        username: pickCleanDisplayValue(options.username, options.fallbackUsername),
        avatarUrl: pickCleanDisplayValue(options.avatarUrl),
      });
      if (!user) return { success: false, status: 500, error: 'USER_INIT_FAILED', message: 'Không thể khởi tạo hồ sơ.' };
    }

    const towerDailyAttempts = Number(getRuntimeConfig('economy_misc').towerDailyAttempts ?? TOWER_DAILY_ATTEMPTS_LIMIT);
    const state = await loadNormalizedQuestRow(cleanId, now);
    if (state.tower_floor >= TOWER_MAX_FLOOR) {
      return {
        success: false,
        status: 400,
        error: 'TOWER_MAXED',
        message: `${em('su_winner_trophy')} Bạn đã chinh phục đỉnh cao **Tầng ${TOWER_MAX_FLOOR}/${TOWER_MAX_FLOOR}** của Tháp Thí Luyện, không cần dùng Thẻ Làm Mới Lượt Tháp *(chưa tiêu hao thẻ)*!`,
      };
    }
    const resetsUsedToday = Math.max(0, Math.floor(Number(state.tower_resets_used_today || 0)));
    if (resetsUsedToday >= TOWER_RESET_DAILY_USE_CAP) {
      return {
        success: false,
        status: 400,
        error: 'TOWER_RESET_DAILY_LIMIT_REACHED',
        resets_used_today: resetsUsedToday,
        resets_daily_limit: TOWER_RESET_DAILY_USE_CAP,
        message: `${em('tower_reset_card')} Bạn đã dùng tối đa **${resetsUsedToday}/${TOWER_RESET_DAILY_USE_CAP} Thẻ Reset Lượt Đi Tháp** hôm nay *(chưa tiêu hao thẻ — mở lại lúc 00:00 UTC+7)*!`,
      };
    }
    if (state.tower_attempts_today <= 0) {
      return {
        success: false,
        status: 400,
        error: 'TOWER_ATTEMPTS_FULL',
        message: `${em('tower_reset_card')} Lượt đi Tháp hôm nay của bạn đang đầy **${towerDailyAttempts}/${towerDailyAttempts}**, không cần reset *(chưa tiêu hao thẻ)*!`,
      };
    }

    const nextResetsUsed = resetsUsedToday + 1;
    let remainingCards = 0;
    if (_memQuestStore) {
      const inv = _memQuestStore.inventory.get(cleanId) || {};
      const curCards = Number(inv.tower_reset_card || 0);
      if (curCards < 1) {
        return {
          success: false,
          status: 400,
          error: 'NO_TOWER_RESET_CARD',
          message: `${em('tower_reset_card')} Bạn chưa có **Thẻ Reset Lượt Đi Tháp** trong túi đồ! Hãy mua ở \`/shop\` (**5.000 LT**), \`/shop_ngay\` (**4.000 LT**), \`/bet\` (**2.000 Chip**) hoặc \`/exchange\` (**650 Tinh Hoa** — dùng tối đa **15 thẻ/ngày**).`,
        };
      }
      remainingCards = await addInventoryItem(cleanId, 'tower_reset_card', 'consumable', -1);
      towerCooldowns.delete(cleanId);
      const existing = _memQuestStore.quests.get(cleanId) || {};
      _memQuestStore.quests.set(
        cleanId,
        buildQuestUpsertPayload(
          cleanId,
          { ...state, ...existing },
          {
            tower_attempts_today: 0,
            tower_resets_used_today: nextResetsUsed,
            tower_resets_date: state.tower_resets_date,
          },
          now.toISOString(),
        ),
      );
    } else {
      const cardDed = await adjustInventoryQtyAtomic(cleanId, 'tower_reset_card', 'consumable', -1, null, { client: supabase });
      if (!cardDed.ok) {
        if (cardDed.error === 'INSUFFICIENT_QTY') {
          return {
            success: false,
            status: 400,
            error: 'NO_TOWER_RESET_CARD',
            message: `${em('tower_reset_card')} Bạn chưa có **Thẻ Reset Lượt Đi Tháp** trong túi đồ! Hãy mua ở \`/shop\` (**5.000 LT**), \`/shop_ngay\` (**4.000 LT**), \`/bet\` (**2.000 Chip**) hoặc \`/exchange\` (**650 Tinh Hoa** — dùng tối đa **15 thẻ/ngày**).`,
          };
        }
        throw new Error(`[QuestService:resetTowerAttempts:card] ${cardDed.error || 'UNKNOWN'}`);
      }

      const nowIso = now.toISOString();
      towerCooldowns.delete(cleanId);
      const { error: resetErr } = await upsertQuestRowSafe(
        buildQuestUpsertPayload(
          cleanId,
          state,
          {
            tower_attempts_today: 0,
            tower_resets_used_today: nextResetsUsed,
            tower_resets_date: state.tower_resets_date,
          },
          nowIso,
        ),
      );
      if (resetErr) {
        await adjustInventoryQtyAtomic(cleanId, 'tower_reset_card', 'consumable', 1, null, { client: supabase }).catch(() => {});
        throw new Error(`[QuestService:resetTowerAttempts:upsert] ${resetErr.message || JSON.stringify(resetErr)}`);
      }
      remainingCards = cardDed.newQty;
      invalidateInventoryCache(cleanId);
    }

    return {
      success: true,
      attempts_used: 0,
      attempts_limit: towerDailyAttempts,
      resets_used_today: nextResetsUsed,
      resets_daily_limit: TOWER_RESET_DAILY_USE_CAP,
      remaining_cards: remainingCards,
      message: `${em('tower_reset_card')} Đã tiêu **1 Thẻ Reset Lượt Đi Tháp**!\n• Lượt khiêu chiến Tháp hôm nay đã hồi đầy **0/${towerDailyAttempts}** *(sẵn sàng đánh tiếp ${towerDailyAttempts} lượt)*.\n• Đã dùng hôm nay: **${nextResetsUsed}/${TOWER_RESET_DAILY_USE_CAP}** thẻ • Thẻ còn lại trong túi: **${remainingCards}/15**`,
      footer: '',
    };
  });
}

export async function claimTower500VeteranBonus(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  }
  if (!supabase && !_memQuestStore) {
    return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Supabase chưa sẵn sàng.' };
  }

  return withQuestLock(cleanId, async () => {
    const now = options.now instanceof Date ? options.now : new Date();
    const nowIso = now.toISOString();

    let towerFloor = 0;
    let alreadyClaimed = false;
    if (_memQuestStore) {
      towerFloor = Number(_memQuestStore.quests.get(cleanId)?.tower_floor || 0);
      alreadyClaimed = Boolean(_memQuestStore.pityClaims.get(cleanId)?.hon_nguyen_tower500_claimed);
    } else {
      const [qRes, pRes] = await Promise.all([
        supabase.from('user_quests').select('tower_floor').eq('user_id', cleanId).maybeSingle(),
        supabase.from('v20_pity_claims').select('hon_nguyen_tower500_claimed').eq('user_id', cleanId).maybeSingle(),
      ]);
      if (qRes?.error) {
        throw new Error(`[QuestService:claimTower500VeteranBonus:quests] ${qRes.error.message || JSON.stringify(qRes.error)}`);
      }
      if (pRes?.error) {
        throw new Error(`[QuestService:claimTower500VeteranBonus:pity] ${pRes.error.message || JSON.stringify(pRes.error)}`);
      }
      towerFloor = Number(qRes?.data?.tower_floor || 0);
      alreadyClaimed = Boolean(pRes?.data?.hon_nguyen_tower500_claimed);
    }

    if (towerFloor < 500) {
      return {
        success: false,
        status: 200,
        error: 'TOWER_NOT_CLEARED_500',
        tower_floor: towerFloor,
        title: `${uiEm('ui_warn')} CHƯA ĐỦ ĐIỀU KIỆN NHẬN QUÀ TẦNG 500`,
        description: `Bạn cần chinh phục **Tầng 500/500** của Tháp Thí Luyện mới có thể nhận **Hồn Nguyên Đạo Tinh** *(Hiện tại: **Tầng ${towerFloor}**)*!`,
        message: `Chưa vượt Tháp Tầng 500 (hiện Tầng ${towerFloor}).`,
      };
    }

    if (alreadyClaimed) {
      return {
        success: false,
        status: 200,
        error: 'ALREADY_CLAIMED',
        tower_floor: towerFloor,
        title: `${uiEm('ui_warn')} ĐÃ NHẬN QUÀ THÁP TẦNG 500`,
        description: `Bạn đã nhận **1 ${em('hon_nguyen_dao_tinh', em('su_tier_honnguyen'))} Hồn Nguyên Đạo Tinh** mốc Tháp Tầng 500 trước đó rồi!`,
        message: 'Đã nhận quà Tháp Tầng 500 trước đó rồi.',
      };
    }

    if (_memQuestStore) {
      const prev = _memQuestStore.pityClaims.get(cleanId) || {};
      _memQuestStore.pityClaims.set(cleanId, { ...prev, hon_nguyen_tower500_claimed: true });
    } else {
      const { error: claimUpErr } = await supabase
        .from('v20_pity_claims')
        .upsert({ user_id: cleanId, hon_nguyen_tower500_claimed: true, updated_at: nowIso }, { onConflict: 'user_id' });
      if (claimUpErr) {
        throw new Error(`[QuestService:claimTower500VeteranBonus:upsert] ${claimUpErr.message || JSON.stringify(claimUpErr)}`);
      }
    }
    const nextQty = await addInventoryItem(cleanId, 'hon_nguyen_dao_tinh', 'consumable', 1);
    if (!_memQuestStore) {
      invalidateInventoryCache(cleanId);
    }

    const msg = `Chúc mừng Đạo Hữu kỳ cựu! Bạn đã nhận thành công **+1 ${em('hon_nguyen_dao_tinh', em('su_tier_honnguyen'))} Hồn Nguyên Đạo Tinh** *(Tổng hiện có: \`${nextQty}\`)*!`;
    return {
      success: true,
      status: 200,
      claimed: true,
      reward_hon_nguyen_dao_tinh: 1,
      hon_nguyen_dao_tinh: nextQty,
      title: `${em('hon_nguyen_dao_tinh', em('su_tier_honnguyen'))} NHẬN QUÀ THÁP TẦNG 500 THÀNH CÔNG!`,
      description: msg,
      message: msg,
      color: '#ec4899',
    };
  });
}
