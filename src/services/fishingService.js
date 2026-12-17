/**
 * src/services/fishingService.js
 * Hệ Thống Câu Cá « Tiên Hồ Thùy Điếu » (/cauca — SuMi Ver 2.2 Đợt 4):
 * - 7 Ngư Trường theo Cảnh Giới (Lv.1..100) + Cần Câu Bậc 1..6 + 4 Loại Mồi Câu
 * - 40 Loài Linh Ngư (28 Ngư Trường + 12 Đặc Sản 4 Mùa đồng bộ /quanli)
 * - 2 Bước Đọc Phao Chiến Thuật (85% tín hiệu thật / 15% nhử giả, cast_nonce TTL 60s chống replay)
 * - Linh Thú xuất trận (Bậc Thiện Cảm >= 5 hoặc hệ/tộc Thủy • Rồng • Hồ) có 15-30% lao xuống vớt cá sẩy
 * - 6 Thủy Quái Hải Vương Boss (1v1 simulateBattle an toàn 100% cho Pet, 0.6% Thẻ Tẩy Trần, 2.5% Khung Hải Vương)
 * - Ngư Lung Bát Quái 6h (2 lượt/ngày), Chợ Cá trần cứng 800 LT/ngày SAU BUFF (dư tự chuyển sang Ngư Phù)
 * - Tiên Trù 5 món ăn liên thông, Đút Cá tăng Thiện Cảm Pet (+10..+35đ), Bể Thủy Cung 6 ô (+1%/ô, 0% PvP)
 * Tuyệt đối KHÔNG dùng emoji Unicode Windows và KHÔNG dùng Map khóa cục bộ.
 */

import crypto from 'node:crypto';
import { supabase as defaultSupabase } from '../config/supabase.js';
import { withGlobalUserLock, parsePositiveSafeInt } from '../utils/userMutex.js';
import { adjustUserLinhThachAtomic, adjustUserFarmEssenceAtomic, adjustInventoryQtyAtomic } from '../utils/atomicLedger.js';
import { invalidateInventoryCache } from './inventoryService.js';
import { tryGrantResetCardDrop } from '../data/v23ResetDropCatalog.js';
import { clearLeaderboardCache } from './leaderboardService.js';
import {
  sanitizeUserId,
  ensureUserInitializedWithClient,
  pickCleanDisplayValue,
  computeRoleBuffTotalsFromList,
  getMaxRoleSlotsByLevel,
} from './profileService.js';
import { computeMarriageBuffs } from './marryService.js';
import { getUserBusyExplorationAssets } from './explorerService.js';
import {
  resolveEffectiveDiscontent,
  computeDiscontentPenaltyPct,
  isActivePetFrozenFromDiscontent,
} from './quanliService.js';
import { applyAllSourceLtBonus } from './petBondService.js';
import { getActiveWishMultipliers } from './wishTreeService.js';
import {
  PET_BOND_GIFT_DAILY_CAP,
  computeBondTierState,
  computeBondBuffsForTier,
  getBondFrameIdForPet,
} from '../data/v18PetBondCatalog.js';
import {
  PET_BY_TYPE,
  EQUIPMENT_BY_ID,
  DOMAIN_BY_ID,
  DIVINE_SENSE_BY_ID,
  DIVINE_REALM_BY_ID,
  FUYUMI_USER_ID,
  NHIEM_NHIEM_BOT_ID,
  PUBLIC_BASE_URL,
  publicAssetUrl,
} from '../data/catalog.js';
import {
  getCurrentQuanliSeason,
  PET_TASTE_BY_TYPE,
  resolvePetSpeciesTag,
} from '../data/v20ShopCatalog.js';
import {
  FISHING_DAILY_CASTS,
  FISHING_DAILY_TRAPS,
  FISHING_TRAP_DURATION_MS,
  FISHING_CAST_TTL_MS,
  FISHING_MARKET_DAILY_LT_HARD_CAP,
  AQUARIUM_MAX_SLOTS,
  FISHING_GOLDEN_HOURS_VN,
  FISHING_BANNER_FILE,
  FISHING_TENSION_ACTIONS,
  FISH_RARITY_META,
  FISHING_GROUNDS,
  FISHING_GROUND_BY_ID,
  FISHING_RODS,
  FISHING_ROD_BY_TIER,
  FISHING_ROD_BY_ID,
  FISHING_BAITS,
  FISHING_BAIT_BY_ID,
  FISH_CATALOG,
  FISH_BY_ID,
  SEA_BOSSES,
  SEA_BOSS_BY_ID,
  SEA_BOSS_BY_GROUND_ID,
  TIEN_TRU_DISHES,
  TIEN_TRU_DISH_BY_ID,
  buildSeaBossCombatantProfile,
  isFishingGoldenHour,
  getFishingGoldenHourInfo,
  computeAquariumBuffs,
} from '../data/v22FishingCatalog.js';
import { em, uiEm, petEmoji } from '../config/emojiHelper.js';
import { getVnDateKey } from './questService.js';
const FISH_RARITY_SORT_RANK = { sovereign: 5, mythic: 4, epic: 3, rare: 2, common: 1 };

function foldFishQueryText(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[«»`"'[\]()_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function resolveFishInput(raw, preferredIds = null) {
  let s = String(raw ?? '').trim();
  if (!s) return null;
  const emojiMatch = s.match(/<a?:([a-zA-Z0-9_]+):\d+>/) || s.match(/^:([a-zA-Z0-9_]+):$/);
  if (emojiMatch) s = emojiMatch[1];

  const lower = s.toLowerCase();
  if (FISH_BY_ID[lower]) return lower;
  if (FISH_BY_ID[`fish_${lower}`]) return `fish_${lower}`;

  const qFold = foldFishQueryText(s);
  if (!qFold) return null;

  let prefSet = new Set();
  if (preferredIds instanceof Set) {
    prefSet = preferredIds;
  } else if (Array.isArray(preferredIds)) {
    prefSet = new Set(preferredIds.filter(Boolean).map(String));
  } else if (preferredIds && typeof preferredIds === 'object') {
    prefSet = new Set(
      Object.entries(preferredIds)
        .filter(([, v]) => Number(typeof v === 'object' ? v?.qty : v) > 0)
        .map(([k]) => String(k)),
    );
  }

  const exactHits = FISH_CATALOG.filter((f) =>
    foldFishQueryText(f.name) === qFold
    || foldFishQueryText(f.fish_id) === qFold
    || foldFishQueryText(f.fish_id.replace(/^fish_/, '')) === qFold);
  if (exactHits.length === 1) return exactHits[0].fish_id;
  if (exactHits.length > 1) {
    const prefExact = exactHits.filter((f) => prefSet.has(f.fish_id));
    return (prefExact[0] || exactHits[0]).fish_id;
  }

  if (qFold.length < 2) return null;

  const partialHits = FISH_CATALOG.filter((f) =>
    foldFishQueryText(f.name).includes(qFold)
    || foldFishQueryText(f.fish_id.replace(/^fish_/, '')).includes(qFold));
  if (partialHits.length === 0) return null;

  const prefPartial = partialHits.filter((f) => prefSet.has(f.fish_id));
  if (prefPartial.length === 1) return prefPartial[0].fish_id;
  if (prefPartial.length > 1) {
    const prefPrefix = prefPartial.filter((f) => foldFishQueryText(f.name).startsWith(qFold));
    if (prefPrefix.length === 1) return prefPrefix[0].fish_id;
    return null;
  }

  if (partialHits.length === 1) return partialHits[0].fish_id;
  const prefixHits = partialHits.filter((f) => foldFishQueryText(f.name).startsWith(qFold));
  if (prefixHits.length === 1) return prefixHits[0].fish_id;
  return null;
}

import { compileCombatant } from './battleEngine/statsCompiler.js';
import { simulateBattle } from './battleEngine/battleService.js';

const VALID_REEL_ACTIONS = ['pull_hard', 'slack_line', 'steady_reel'];
const SPECIAL_BAIT_IDS = ['bait_ngu_sac', 'bait_dan_huong', 'bait_huyet_long'];
const UNIQUE_FORGE_RESET_CARD_MAX_STACK = 5;
const SEA_BOSS_CONSOLATION_NGU_PHU = 8;
const EXCLUDED_FISHING_RECORD_IDS = new Set([FUYUMI_USER_ID, NHIEM_NHIEM_BOT_ID]);

const BASE_RARITY_ROLL_WEIGHTS = {
  common: 52,
  rare: 30,
  epic: 14,
  mythic: 5,
  sovereign: 1.5,
};

function resolveDb(opts = {}) {
  return opts?.supabase !== undefined ? opts.supabase : defaultSupabase;
}

function resolveNow(opts = {}) {
  if (opts?.now instanceof Date && !Number.isNaN(opts.now.getTime())) {
    return opts.now;
  }
  if (opts?.now !== undefined && opts?.now !== null) {
    const parsed = new Date(opts.now);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

function resolveRng(opts = {}) {
  return typeof opts?.rng === 'function' ? opts.rng : Math.random;
}

export function parseJsonSafe(raw, fallback) {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }
  return raw;
}

export function formatDurationShortVi(ms) {
  const safe = Math.max(0, Number(ms) || 0);
  if (safe <= 0) return 'Sẵn sàng';
  const totalSec = Math.ceil(safe / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) return `${hours}h ${mins}p`;
  if (mins > 0) return `${mins}p ${secs}s`;
  return `${Math.max(1, secs)}s`;
}

export function validateFishingContext(userId, opts = {}, defaultTitle = 'TIÊN HỒ THÙY ĐIẾU') {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId || !/^[0-9]{15,22}$/.test(cleanId)) {
    const desc = 'Discord User ID không hợp lệ.';
    return {
      ok: false,
      errorResponse: {
        success: false,
        status: 400,
        error: 'INVALID_USER_ID',
        boss_encounter: false,
        cast_nonce: '',
        title: defaultTitle,
        description: desc,
        message: desc,
      },
    };
  }
  const db = resolveDb(opts);
  if (!db || typeof db.from !== 'function') {
    const desc = 'Hệ thống cơ sở dữ liệu chưa sẵn sàng.';
    return {
      ok: false,
      errorResponse: {
        success: false,
        status: 503,
        error: 'SUPABASE_NOT_CONFIGURED',
        boss_encounter: false,
        cast_nonce: '',
        title: defaultTitle,
        description: desc,
        message: desc,
      },
    };
  }
  const now = resolveNow(opts);
  const rng = resolveRng(opts);
  const todayKey = getVnDateKey(now);
  return { ok: true, cleanId, db, now, rng, todayKey };
}

function normalizeGroundId(raw) {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim().toLowerCase();
  if (!s) return null;
  if (FISHING_GROUND_BY_ID[s]) return s;
  if (/^[1-7]$/.test(s)) return `ground_${s}`;
  const m = s.match(/^(?:ho|pond|lake|ngu_truong)_?([1-7])$/);
  if (m) return `ground_${m[1]}`;
  return s;
}

function normalizeBaitId(raw) {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim().toLowerCase();
  if (!s) return null;
  if (FISHING_BAIT_BY_ID[s]) return s;
  const aliases = {
    free: 'bait_linh_thao',
    linh_thao: 'bait_linh_thao',
    ngu_sac: 'bait_ngu_sac',
    dan_huong: 'bait_dan_huong',
    huyet_long: 'bait_huyet_long',
  };
  return aliases[s] || s;
}

function normalizeReelAction(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (VALID_REEL_ACTIONS.includes(s)) return s;
  const aliases = {
    pull: 'pull_hard',
    hard: 'pull_hard',
    giat_manh: 'pull_hard',
    slack: 'slack_line',
    tha_day: 'slack_line',
    steady: 'steady_reel',
    reel: 'steady_reel',
    thu_deu: 'steady_reel',
  };
  return aliases[s] || '';
}

export function normalizeFishBag(rawBag) {
  const parsed = parseJsonSafe(rawBag, {});
  const bag = {};
  if (Array.isArray(parsed)) {
    for (const item of parsed) {
      if (!item) continue;
      const fid = typeof item === 'string' ? item : String(item.fish_id || item.id || '').trim();
      if (!fid || !FISH_BY_ID[fid]) continue;
      const addQty = Math.max(1, Math.floor(Number(item.qty ?? item.count ?? 1)));
      const addGolden = item.is_golden ? addQty : Math.max(0, Math.floor(Number(item.golden_qty || 0)));
      const w = Math.max(0, Number(item.weight_kg ?? item.best_weight_kg ?? item.max_weight_kg ?? 0));
      if (!bag[fid]) bag[fid] = { qty: 0, golden_qty: 0, best_weight_kg: 0 };
      bag[fid].qty += addQty;
      bag[fid].golden_qty = Math.min(bag[fid].qty, bag[fid].golden_qty + addGolden);
      bag[fid].best_weight_kg = Number(Math.max(bag[fid].best_weight_kg, w).toFixed(2));
    }
    return bag;
  }
  if (parsed && typeof parsed === 'object') {
    for (const [fid, val] of Object.entries(parsed)) {
      if (!FISH_BY_ID[fid]) continue;
      if (typeof val === 'number') {
        const q = Math.max(0, Math.floor(val));
        if (q > 0) {
          bag[fid] = { qty: q, golden_qty: 0, best_weight_kg: 0 };
        }
      } else if (val && typeof val === 'object') {
        const q = Math.max(0, Math.floor(Number(val.qty ?? val.count ?? 0)));
        if (q > 0) {
          const gq = Math.min(q, Math.max(0, Math.floor(Number(val.golden_qty || 0))));
          const bw = Math.max(0, Number(val.best_weight_kg ?? val.max_weight_kg ?? val.weight_kg ?? 0));
          bag[fid] = {
            qty: q,
            golden_qty: gq,
            best_weight_kg: Number(bw.toFixed(2)),
          };
        }
      }
    }
  }
  return bag;
}

export function serializeFishBag(bag) {
  const out = {};
  for (const [fid, entry] of Object.entries(bag || {})) {
    if (!FISH_BY_ID[fid] || !entry) continue;
    const qty = Math.max(0, Math.floor(Number(entry.qty || 0)));
    if (qty <= 0) continue;
    const goldenQty = Math.min(qty, Math.max(0, Math.floor(Number(entry.golden_qty || 0))));
    const bestW = Number(Math.max(0, Number(entry.best_weight_kg || 0)).toFixed(2));
    out[fid] = {
      qty,
      golden_qty: goldenQty,
      best_weight_kg: bestW,
    };
  }
  return out;
}

export function addFishToNormalizedBag(bag, fishId, weightKg, isGolden = false, addCount = 1) {
  if (!FISH_BY_ID[fishId] || addCount <= 0) return;
  if (!bag[fishId]) {
    bag[fishId] = { qty: 0, golden_qty: 0, best_weight_kg: 0 };
  }
  bag[fishId].qty += addCount;
  if (isGolden) {
    bag[fishId].golden_qty = Math.min(bag[fishId].qty, bag[fishId].golden_qty + addCount);
  }
  bag[fishId].best_weight_kg = Number(Math.max(bag[fishId].best_weight_kg || 0, Number(weightKg) || 0).toFixed(2));
}

export function removeFishFromNormalizedBag(bag, fishId, removeCount = 1, { preferNormalFirst = true } = {}) {
  const entry = bag[fishId];
  if (!entry || entry.qty < removeCount || removeCount <= 0) {
    return { removed: 0, goldenRemoved: 0, normalRemoved: 0 };
  }
  const normalOwned = Math.max(0, entry.qty - entry.golden_qty);
  let normalRemoved = 0;
  let goldenRemoved = 0;
  if (preferNormalFirst) {
    normalRemoved = Math.min(normalOwned, removeCount);
    goldenRemoved = removeCount - normalRemoved;
  } else {
    goldenRemoved = Math.min(entry.golden_qty, removeCount);
    normalRemoved = removeCount - goldenRemoved;
  }
  entry.qty -= removeCount;
  entry.golden_qty = Math.max(0, Math.min(entry.qty, entry.golden_qty - goldenRemoved));
  if (entry.qty <= 0) {
    delete bag[fishId];
  }
  return { removed: removeCount, goldenRemoved, normalRemoved };
}

function normalizeAquariumSlots(rawAquarium) {
  const parsed = parseJsonSafe(rawAquarium, []);
  if (!Array.isArray(parsed)) return [];
  const slots = new Array(AQUARIUM_MAX_SLOTS).fill(null);
  const seenSpecies = new Set();

  for (let i = 0; i < parsed.length && i < AQUARIUM_MAX_SLOTS; i += 1) {
    const raw = parsed[i];
    if (!raw) continue;
    const fid = typeof raw === 'string' ? raw.trim() : String(raw.fish_id || raw.id || '').trim();
    if (!fid || !FISH_BY_ID[fid] || seenSpecies.has(fid)) continue;
    const explicitSlot = typeof raw === 'object' && raw !== null && raw.slot_index !== undefined
      ? Math.max(1, Math.min(AQUARIUM_MAX_SLOTS, Math.floor(Number(raw.slot_index) || (i + 1)))) - 1
      : i;
    const targetIdx = slots[explicitSlot] === null ? explicitSlot : slots.findIndex((s) => s === null);
    if (targetIdx === -1) break;
    seenSpecies.add(fid);
    const meta = FISH_BY_ID[fid];
    slots[targetIdx] = {
      slot_index: targetIdx + 1,
      fish_id: fid,
      fish_name: meta.name,
      weight_kg: typeof raw === 'object' && raw !== null ? Number(Number(raw.weight_kg || 0).toFixed(2)) : 0,
      is_golden: Boolean(typeof raw === 'object' && raw !== null && raw.is_golden),
    };
  }

  let lastNonNull = slots.length - 1;
  while (lastNonNull >= 0 && slots[lastNonNull] === null) {
    lastNonNull -= 1;
  }
  return slots.slice(0, lastNonNull + 1);
}

export function getAquariumReservedFishSet(aquariumSlots) {
  const set = new Set();
  for (const entry of normalizeAquariumSlots(aquariumSlots)) {
    if (entry?.fish_id) set.add(entry.fish_id);
  }
  return set;
}

function normalizeDailyFishingCounters(profileRow, todayKey) {
  const sameCastDay = profileRow?.casts_date === todayKey;
  const sameMarketDay = profileRow?.market_lt_date === todayKey;
  return {
    castsDate: todayKey,
    castsUsed: sameCastDay ? Math.max(0, Math.floor(Number(profileRow?.casts_used || 0))) : 0,
    trapsUsed: sameCastDay ? Math.max(0, Math.floor(Number(profileRow?.traps_used || 0))) : 0,
    huyetLongBoughtToday: sameCastDay ? Math.max(0, Math.floor(Number(profileRow?.huyet_long_bought_today || 0))) : 0,
    marketLtDate: todayKey,
    marketLtToday: sameMarketDay
      ? Math.min(FISHING_MARKET_DAILY_LT_HARD_CAP, Math.max(0, Math.floor(Number(profileRow?.market_lt_today || 0))))
      : 0,
  };
}

function sanitizeActiveCastForClient(activeCast, nowMs) {
  const parsed = parseJsonSafe(activeCast, null);
  if (!parsed || typeof parsed !== 'object' || !parsed.cast_nonce) return null;
  const expiresAtMs = Number(parsed.expires_at_ms || 0);
  if (!Number.isFinite(expiresAtMs) || nowMs >= expiresAtMs) return null;
  const shownAction = FISHING_TENSION_ACTIONS[parsed.shown_tension] || FISHING_TENSION_ACTIONS.steady_reel;
  return {
    cast_nonce: String(parsed.cast_nonce),
    ground_id: String(parsed.ground_id || 'ground_1'),
    bait_id: String(parsed.bait_id || 'bait_linh_thao'),
    shown_tension: shownAction.action_id,
    shown_label: shownAction.label,
    cue_text: String(parsed.cue_text || shownAction.cue_true),
    golden_hour: Boolean(parsed.golden_hour),
    created_at_ms: Number(parsed.created_at_ms || nowMs),
    expires_at_ms: expiresAtMs,
    remaining_seconds: Math.max(1, Math.ceil((expiresAtMs - nowMs) / 1000)),
  };
}

function sanitizePendingBossForClient(pendingBoss) {
  const parsed = parseJsonSafe(pendingBoss, null);
  if (!parsed || typeof parsed !== 'object' || !parsed.boss_id) return null;
  const boss = SEA_BOSS_BY_ID[parsed.boss_id];
  if (!boss) return null;
  return {
    boss_id: boss.boss_id,
    boss_name: boss.name,
    ground_id: parsed.ground_id || boss.ground_id,
    element: boss.element,
    power_score: boss.power_score,
    hax_skill: boss.hax_skill,
    image_url: publicAssetUrl(boss.file),
    encountered_at: parsed.encountered_at || null,
  };
}

function normalizeActiveTraps(rawTraps, nowMs) {
  const parsed = parseJsonSafe(rawTraps, []);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((t) => t && typeof t === 'object')
    .slice(0, FISHING_DAILY_TRAPS)
    .map((t, idx) => {
      const startMs = t.started_at_ms !== undefined
        ? Number(t.started_at_ms)
        : (t.started_at ? new Date(t.started_at).getTime() : nowMs);
      const readyMs = t.ready_at_ms !== undefined
        ? Number(t.ready_at_ms)
        : (t.ready_at ? new Date(t.ready_at).getTime() : startMs + FISHING_TRAP_DURATION_MS);
      const groundId = FISHING_GROUND_BY_ID[t.ground_id] ? t.ground_id : 'ground_1';
      return {
        trap_id: String(t.trap_id || `trap_${idx + 1}_${startMs}`),
        trap_index: Number(t.trap_index ?? (idx + 1)),
        ground_id: groundId,
        ground_name: FISHING_GROUND_BY_ID[groundId]?.name || 'Nguyệt Ảnh Linh Trì',
        season_id: String(t.season_id || 'spring'),
        started_at: new Date(startMs).toISOString(),
        ready_at: new Date(readyMs).toISOString(),
        started_at_ms: startMs,
        ready_at_ms: readyMs,
        ready: nowMs >= readyMs,
        remaining_ms: Math.max(0, readyMs - nowMs),
      };
    });
}

export async function ensureUserAndFishingProfile(db, cleanId, opts = {}) {
  let user = null;
  if (opts.supabase !== undefined) {
    const { data: uRow, error: uErr } = await db
      .from('users')
      .select('*')
      .eq('user_id', cleanId)
      .maybeSingle();
    if (uErr) {
      const e = new Error(`Fishing read user failed: ${uErr.message}`);
      e.status = 503;
      throw e;
    }
    user = uRow;
  } else {
    const initRes = await ensureUserInitializedWithClient(db, cleanId, {
      username: pickCleanDisplayValue(opts.username, opts.fallbackUsername),
      avatarUrl: pickCleanDisplayValue(opts.avatarUrl),
    });
    user = initRes?.user || null;
  }

  if (!user) {
    return { user: null, profile: null, baitCounts: {}, dexRows: [] };
  }

  const [profRes, invRes, dexRes] = await Promise.all([
    db.from('user_fishing_profiles').select('*').eq('user_id', cleanId).maybeSingle(),
    db
      .from('user_inventory')
      .select('item_id, quantity')
      .eq('user_id', cleanId)
      .in('item_id', [...SPECIAL_BAIT_IDS, 'unique_forge_reset_card']),
    Promise.resolve()
      .then(() => {
        const tbl = db.from('user_fish_dex');
        return tbl ? tbl.select('*').eq('user_id', cleanId) : { data: [], error: null };
      })
      .catch(() => ({ data: [], error: null })),
  ]);

  if (profRes?.error) {
    const e = new Error(`Fishing read user_fishing_profiles failed: ${profRes.error.message}`);
    e.status = 503;
    throw e;
  }
  if (invRes?.error) {
    const e = new Error(`Fishing read user_inventory failed: ${invRes.error.message}`);
    e.status = 503;
    throw e;
  }

  let profile = profRes?.data || null;
  if (!profile) {
    const nowIso = resolveNow(opts).toISOString();
    const todayKey = getVnDateKey(resolveNow(opts));
    const defaultRow = {
      user_id: cleanId,
      rod_tier: 1,
      selected_ground_id: 'ground_1',
      selected_bait_id: 'bait_linh_thao',
      ngu_phu: 0,
      sea_boss_scales: 0,
      casts_date: todayKey,
      casts_used: 0,
      traps_used: 0,
      huyet_long_bought_today: 0,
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
    };
    const { data: insData, error: insErr } = await db
      .from('user_fishing_profiles')
      .upsert(defaultRow, { onConflict: 'user_id' })
      .select('*')
      .maybeSingle();
    if (insErr) {
      const e = new Error(`Fishing init user_fishing_profiles failed: ${insErr.message}`);
      e.status = 503;
      throw e;
    }
    profile = insData || defaultRow;
  }

  const baitCounts = {
    bait_linh_thao: FISHING_DAILY_CASTS,
    bait_ngu_sac: 0,
    bait_dan_huong: 0,
    bait_huyet_long: 0,
  };
  for (const row of invRes?.data || []) {
    const id = String(row?.item_id || '');
    if (SPECIAL_BAIT_IDS.includes(id)) {
      baitCounts[id] = Math.max(0, Math.floor(Number(row?.quantity || 0)));
    }
  }

  return {
    user,
    profile,
    baitCounts,
    dexRows: Array.isArray(dexRes?.data) ? dexRes.data : [],
  };
}

export async function updateFishingProfileRow(db, cleanId, patch) {
  const payload = {
    ...patch,
    updated_at: patch.updated_at || new Date().toISOString(),
  };
  const { data, error } = await db
    .from('user_fishing_profiles')
    .update(payload)
    .eq('user_id', cleanId)
    .select('*')
    .maybeSingle();
  if (error) {
    const e = new Error(`Fishing update user_fishing_profiles failed: ${error.message}`);
    e.status = 503;
    throw e;
  }
  return data || payload;
}

async function recordCaughtFishDexAndServerRecord(db, {
  cleanId,
  username,
  fishId,
  weightKg,
  isGolden,
  now,
  existingDexRows = null,
}) {
  const nowIso = now.toISOString();
  const safeWeight = Number(Math.max(0.01, Number(weightKg) || 0.1).toFixed(2));
  let isNewDexSpecies = false;
  let isNewServerRecord = false;

  // 1. Upsert user_fish_dex
  let curDex = null;
  if (Array.isArray(existingDexRows)) {
    curDex = existingDexRows.find((d) => String(d?.fish_id) === fishId) || null;
  } else {
    const { data: dRow, error: dReadErr } = await db
      .from('user_fish_dex')
      .select('*')
      .eq('user_id', cleanId)
      .eq('fish_id', fishId)
      .maybeSingle();
    if (dReadErr) {
      throw new Error(`Fishing read user_fish_dex failed: ${dReadErr.message}`);
    }
    curDex = dRow || null;
  }

  isNewDexSpecies = !curDex || Number(curDex.catch_count || 0) <= 0;
  const nextDexRow = {
    user_id: cleanId,
    fish_id: fishId,
    catch_count: Math.max(0, Math.floor(Number(curDex?.catch_count || 0))) + 1,
    best_weight_kg: Number(Math.max(Number(curDex?.best_weight_kg || 0), safeWeight).toFixed(2)),
    has_golden: Boolean(curDex?.has_golden || isGolden),
    first_caught_at: curDex?.first_caught_at || nowIso,
    updated_at: nowIso,
  };
  const { error: dexUpsertErr } = await db
    .from('user_fish_dex')
    .upsert(nextDexRow, { onConflict: 'user_id,fish_id' });
  if (dexUpsertErr) {
    throw new Error(`Fishing upsert user_fish_dex failed: ${dexUpsertErr.message}`);
  }

  // 2. Check & update server_fish_records if weight_kg > record_weight_kg
  if (!EXCLUDED_FISHING_RECORD_IDS.has(String(cleanId))) {
    const { data: recRow, error: recReadErr } = await db
      .from('server_fish_records')
      .select('*')
      .eq('fish_id', fishId)
      .maybeSingle();
    if (recReadErr) {
      throw new Error(`Fishing read server_fish_records failed: ${recReadErr.message}`);
    }
    const prevRecordWeight = Number(recRow?.record_weight_kg || 0);
    if (!recRow || safeWeight > prevRecordWeight) {
      const holderName = pickCleanDisplayValue(username) || `Tu Sĩ #${cleanId.slice(-4)}`;
      const { error: recUpsertErr } = await db
        .from('server_fish_records')
        .upsert({
          fish_id: fishId,
          holder_user_id: cleanId,
          holder_name: holderName,
          record_weight_kg: safeWeight,
          is_golden: Boolean(isGolden),
          set_at: nowIso,
        }, { onConflict: 'fish_id' });
      if (recUpsertErr) {
        throw new Error(`Fishing upsert server_fish_records failed: ${recUpsertErr.message}`);
      }
      isNewServerRecord = true;
      clearLeaderboardCache();
    }
  }

  return {
    isNewDexSpecies,
    isNewServerRecord,
    dexEntry: nextDexRow,
  };
}

function pickWeightedCandidate(candidates, rng) {
  const valid = candidates.filter((c) => c && c.weight > 0);
  if (valid.length === 0) return candidates[0]?.item || null;
  const totalWeight = valid.reduce((sum, c) => sum + c.weight, 0);
  let roll = rng() * totalWeight;
  for (const c of valid) {
    roll -= c.weight;
    if (roll <= 0) return c.item;
  }
  return valid[valid.length - 1].item;
}

export function rollFishFromGroundAndSeason({ groundId, seasonId, rodMeta, baitMeta, goldenHour, wishRareBonusPct = 0, rng }) {
  const groundFish = FISH_CATALOG.filter((f) => f.ground_id === groundId);
  const seasonalFish = FISH_CATALOG.filter((f) => f.season_id === seasonId);
  const pool = [...groundFish, ...seasonalFish];
  const safeWishRarePct = Math.max(0, Number(wishRareBonusPct || 0));
  const rareTierBonusMult = 1 + (safeWishRarePct / 100);
  const rareBonusMult = 1 + ((Number(rodMeta?.rare_bonus_pct || 0) + Number(baitMeta?.rare_bonus_pct || 0) + safeWishRarePct) / 100);
  const pearlBonusMult = 1 + (Number(baitMeta?.pearl_bonus_pct || 0) / 100);

  const weighted = pool.map((fish) => {
    let w = Number(BASE_RARITY_ROLL_WEIGHTS[fish.rarity_key] || 20);
    if (fish.is_seasonal) {
      w *= 0.85;
    }
    if (fish.rarity_key === 'rare') {
      w *= rareTierBonusMult;
    } else if (fish.rarity_key === 'epic') {
      w *= rareBonusMult;
    } else if (fish.rarity_key === 'mythic' || fish.rarity_key === 'sovereign') {
      w *= rareBonusMult * pearlBonusMult;
    }
    return { item: fish, weight: Math.max(0.1, w) };
  });

  const chosenFish = pickWeightedCandidate(weighted, rng) || groundFish[0] || FISH_CATALOG[0];
  const minKg = Math.max(0.1, Number(chosenFish.min_kg || 0.5));
  const maxKg = Math.max(minKg, Number(chosenFish.max_kg || minKg * 2));
  const rawKg = minKg + rng() * (maxKg - minKg);
  const weightBonusMult = 1
    + (goldenHour ? 0.15 : 0)
    + (Number(rodMeta?.weight_bonus_pct || 0) / 100)
    + (Number(baitMeta?.weight_bonus_pct || 0) / 100);
  const baseWeightKg = Number((rawKg * weightBonusMult).toFixed(2));

  return {
    fish: chosenFish,
    baseWeightKg,
  };
}

async function computeEffectiveAllSourceLt(cleanId, baseLt, db) {
  const safeBase = Math.max(0, Math.round(Number(baseLt) || 0));
  if (safeBase <= 0) return { finalLt: 0, bonusLt: 0, bonusPct: 0 };
  if (db === defaultSupabase) {
    return applyAllSourceLtBonus(cleanId, safeBase).catch(() => ({
      finalLt: safeBase,
      bonusLt: 0,
      bonusPct: 0,
    }));
  }
  const { data: activePet } = await db
    .from('user_pets')
    .select('pet_id, pet_type, is_evolved, affection_points, affection_tier, is_active')
    .eq('user_id', cleanId)
    .order('is_active', { ascending: false })
    .order('pet_id', { ascending: true })
    .limit(1)
    .maybeSingle();
  if (!activePet) return { finalLt: safeBase, bonusLt: 0, bonusPct: 0 };
  const tierState = computeBondTierState(activePet);
  const pct = Number(computeBondBuffsForTier(tierState.tier, activePet).allSourceLtPct || 0);
  const bonusLt = pct > 0 ? Math.round(safeBase * (pct / 100)) : 0;
  return {
    finalLt: safeBase + bonusLt,
    bonusLt,
    bonusPct: pct,
  };
}

function buildHubStatePayload({
  user,
  profile,
  baitCounts,
  dexRows,
  now,
  headlineNote = '',
}) {
  const nowMs = now.getTime();
  const todayKey = getVnDateKey(now);
  const daily = normalizeDailyFishingCounters(profile, todayKey);
  const rodTier = Math.max(1, Math.min(6, Math.floor(Number(profile.rod_tier || 1))));
  const rodMeta = FISHING_ROD_BY_TIER[rodTier] || FISHING_ROD_BY_TIER[1];
  const groundId = FISHING_GROUND_BY_ID[profile.selected_ground_id] ? profile.selected_ground_id : 'ground_1';
  const groundMeta = FISHING_GROUND_BY_ID[groundId];
  const baitId = FISHING_BAIT_BY_ID[profile.selected_bait_id] ? profile.selected_bait_id : 'bait_linh_thao';
  const baitMeta = FISHING_BAIT_BY_ID[baitId];

  const castsRemaining = Math.max(0, FISHING_DAILY_CASTS - daily.castsUsed);
  const trapsRemaining = Math.max(0, FISHING_DAILY_TRAPS - daily.trapsUsed);
  const goldenInfo = getFishingGoldenHourInfo(now);
  const currentSeason = getCurrentQuanliSeason(now);
  const aquariumSlots = normalizeAquariumSlots(profile.aquarium_slots_json);
  const rawAqBuffs = computeAquariumBuffs(aquariumSlots);
  const aquariumBuffs = {
    active_slots: rawAqBuffs.activeSlots,
    exp_pct: rawAqBuffs.expPct,
    luck_pct: rawAqBuffs.luckPct,
    seafood_shop_pct: rawAqBuffs.seafoodShopPct,
    pvp_stat_pct: 0,
  };

  const pendingBoss = sanitizePendingBossForClient(profile.pending_boss_json);
  const activeCast = sanitizeActiveCastForClient(profile.active_cast_json, nowMs);
  const activeTraps = normalizeActiveTraps(profile.active_traps_json, nowMs);
  const bagMap = normalizeFishBag(profile.fish_bag_json);
  const reservedSet = getAquariumReservedFishSet(aquariumSlots);

  const dexOwnedSet = new Set();
  for (const r of dexRows || []) {
    const fid = String(r?.fish_id || '').trim();
    if (fid && FISH_BY_ID[fid] && Number(r?.catch_count ?? 1) > 0) {
      dexOwnedSet.add(fid);
    }
  }
  const dexOwned = dexOwnedSet.size;
  const dexTotal = FISH_CATALOG.length;

  const bagEntries = Object.entries(bagMap).map(([fid, info]) => {
    const meta = FISH_BY_ID[fid];
    const inAquarium = reservedSet.has(fid) ? 1 : 0;
    return {
      fish_id: fid,
      name: meta?.name || fid,
      rarity: meta?.rarity || 'Phàm Phẩm',
      rarity_key: meta?.rarity_key || 'common',
      qty: info.qty,
      golden_qty: info.golden_qty,
      sellable_qty: Math.max(0, info.qty - inAquarium),
      reserved_in_aquarium: inAquarium > 0,
      best_weight_kg: info.best_weight_kg,
    };
  });
  const totalBagFishCount = bagEntries.reduce((sum, x) => sum + x.qty, 0);

  const bannerImageUrl = publicAssetUrl(FISHING_BANNER_FILE);
  const mainImageUrl = pendingBoss?.image_url || bannerImageUrl;
  const nguPhu = Math.max(0, Math.floor(Number(profile.ngu_phu || 0)));
  const seaBossScales = Math.max(0, Math.floor(Number(profile.sea_boss_scales || 0)));
  const baitOwnedQty = Number(baitCounts?.[baitId] || 0);
  const baitOwnedDisplay = baitId === 'bait_linh_thao'
    ? `Miễn phí (${castsRemaining}/${FISHING_DAILY_CASTS})`
    : baitOwnedQty > 0
      ? `Còn ${baitOwnedQty} viên`
      : `Còn 0 viên • tự đổi ${Number(baitMeta?.cost_farm_essence || 0)} Linh Quả/lượt`;

  const ownedBagSorted = [...bagEntries]
    .filter((x) => x.qty > 0)
    .sort((a, b) =>
      ((FISH_RARITY_SORT_RANK[b.rarity_key] || 1) - (FISH_RARITY_SORT_RANK[a.rarity_key] || 1))
      || (b.qty - a.qty)
      || String(a.name).localeCompare(String(b.name), 'vi'));
  const compactOwnedFishText = ownedBagSorted.length > 0
    ? `${ownedBagSorted.slice(0, 5).map((x) => `**${x.name}** (\`${x.fish_id}\`) ×${x.qty}`).join(' • ')}${ownedBagSorted.length > 5 ? ` *(+${ownedBagSorted.length - 5} loài)*` : ''}`
    : '*(Giỏ trống — bấm [Thả Câu] để câu ngay)*';

  const lines = [
    headlineNote ? `• **Diễn Biến:** ${headlineNote}` : '',
    `• ${em(rodMeta.emoji_key, em('su_sparkle'))} **Cần Câu Hiện Tại:** **Bậc ${rodTier}/6 — ${rodMeta.name}** *(+${rodMeta.weight_bonus_pct}% Nặng • +${rodMeta.boss_power_bonus_pct}% Lực Đấu Hải Vương)*`,
    `• **Ngư Trường & Mồi Câu:** **${groundMeta.name}** *(Lv.${groundMeta.min_level}+)* • ${em(baitMeta.emoji_key, em('su_sparkle'))} **${baitMeta.name}** *(${baitOwnedDisplay})*`,
    `• **Tinh Lực Câu Hôm Nay (UTC+7):**`,
    `\u00A0\u00A0↳ Câu tay: **${castsRemaining}/${FISHING_DAILY_CASTS}** lượt còn lại`,
    `\u00A0\u00A0↳ Ngư Lung 6h: **${trapsRemaining}/${FISHING_DAILY_TRAPS}** lượt đặt hôm nay *(Đang thả: ${activeTraps.length}/${FISHING_DAILY_TRAPS})*`,
    `• ${em('fish_token_ngu_phu', em('su_linhthach'))} **Tài Nguyên & Trần Chợ Cá:**`,
    `\u00A0\u00A0↳ Chợ Cá hôm nay: **${daily.marketLtToday.toLocaleString('vi-VN')}/${FISHING_MARKET_DAILY_LT_HARD_CAP.toLocaleString('vi-VN')}** ${em('su_linhthach')} *(dư tự chuyển sang Ngư Phù)*`,
    `\u00A0\u00A0↳ Ngư Phù: **${nguPhu.toLocaleString('vi-VN')}** • Vảy Hải Vương: **${seaBossScales.toLocaleString('vi-VN')}** • Giỏ cá: **${totalBagFishCount}** con`,
    `\u00A0\u00A0↳ Cá đang có: ${compactOwnedFishText}`,
    `• **Thời Tiết & Thủy Cung Tiên Phủ:**`,
    `\u00A0\u00A0↳ Đặc sản mùa (\`/quanli\`): **${currentSeason.name}** • Triều Cường Hoàng Đạo: **${goldenInfo.isActive ? `ĐANG MỞ (+15% Kg • x1.5 Boss, còn ${goldenInfo.remainingMinutes}p)` : `Tiếp theo lúc ${goldenInfo.nextHourLabel} (UTC+7)`}**`,
    `\u00A0\u00A0↳ Bể Thủy Cung (**${aquariumBuffs.active_slots}/${AQUARIUM_MAX_SLOTS}** ô): **+${aquariumBuffs.exp_pct}% EXP • +${aquariumBuffs.luck_pct}% Luck • +${aquariumBuffs.seafood_shop_pct}% Quán Hải Sản** *(0% PvP)*`,
    `\u00A0\u00A0↳ Ngư Phổ Sưu Tầm: **${dexOwned}/${dexTotal}** loài • Tổng câu: **${Number(profile.total_catches || 0).toLocaleString('vi-VN')}** *(Kỷ lục ${Number(profile.best_weight_kg || 0).toFixed(2)} kg • Hạ Boss ${Number(profile.total_boss_kills || 0)})*`,
    pendingBoss
      ? `• ${uiEm('ui_warn')} **CẢNH BÁO HẢI VƯƠNG:** **${pendingBoss.boss_name}** *(Hệ ${pendingBoss.element})* đang chặn mặt hồ! Hãy bấm **[Quyết Đấu Thuần Phục]** ngay!`
      : '',
    activeCast
      ? `• **Tín Hiệu Phao Đang Chờ (${activeCast.remaining_seconds}s):** *${activeCast.cue_text}*`
      : '',
  ].filter(Boolean);

  const description = lines.join('\n');
  const title = pendingBoss
    ? `${uiEm('ui_warn')} CẢNH BÁO THỦY QUÁI — ${pendingBoss.boss_name.toUpperCase()}`
    : `${em(rodMeta.emoji_key, em('su_sparkle'))} TIÊN HỒ THÙY ĐIẾU — SẢNH CÂU CÁ (/cauca)`;

  return {
    success: true,
    status: 200,
    user_id: user.user_id,
    username: user.username,
    title,
    description,
    message: description,
    color: pendingBoss ? '#ef4444' : (goldenInfo.isActive ? '#f59e0b' : '#0ea5e9'),
    banner_image_url: bannerImageUrl,
    image_url: mainImageUrl,
    rod_tier: rodTier,
    rod_id: rodMeta.rod_id,
    rod_name: rodMeta.name,
    selected_ground_id: groundId,
    selected_ground_name: groundMeta.name,
    selected_bait_id: baitId,
    selected_bait_name: baitMeta.name,
    casts_remaining: castsRemaining,
    casts_used: daily.castsUsed,
    casts_max: FISHING_DAILY_CASTS,
    traps_remaining: trapsRemaining,
    traps_used: daily.trapsUsed,
    traps_max: FISHING_DAILY_TRAPS,
    active_traps: activeTraps,
    market_lt_today: daily.marketLtToday,
    market_lt_cap: FISHING_MARKET_DAILY_LT_HARD_CAP,
    ngu_phu: nguPhu,
    sea_boss_scales: seaBossScales,
    baits: {
      bait_linh_thao: castsRemaining,
      bait_ngu_sac: Number(baitCounts?.bait_ngu_sac || 0),
      bait_dan_huong: Number(baitCounts?.bait_dan_huong || 0),
      bait_huyet_long: Number(baitCounts?.bait_huyet_long || 0),
      huyet_long_bought_today: daily.huyetLongBoughtToday,
    },
    golden_hour_active: goldenInfo.isActive,
    golden_hour_info: goldenInfo,
    current_season: {
      season_id: currentSeason.season_id,
      name: currentSeason.name,
      short_name: currentSeason.short_name,
    },
    aquarium_buffs: aquariumBuffs,
    aquarium_slots: aquariumSlots,
    pending_boss: pendingBoss,
    active_cast: activeCast,
    fish_bag: bagEntries,
    dex_owned: dexOwned,
    dex_total: dexTotal,
    total_catches: Math.max(0, Math.floor(Number(profile.total_catches || 0))),
    best_weight_kg: Number(Number(profile.best_weight_kg || 0).toFixed(2)),
    total_boss_kills: Math.max(0, Math.floor(Number(profile.total_boss_kills || 0))),
  };
}

/**
 * 1. GET /api/fishing/hub/:userId — Hub Tiên Hồ Thùy Điếu
 */
export async function getFishingHub(userId, opts = {}) {
  const ctx = validateFishingContext(userId, opts, 'TIÊN HỒ THÙY ĐIẾU');
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, now } = ctx;

  return withGlobalUserLock(cleanId, async () => {
    const { user, profile, baitCounts, dexRows } = await ensureUserAndFishingProfile(db, cleanId, opts);
    if (!user) {
      const desc = 'Không tìm thấy hồ sơ tu sĩ.';
      return { success: false, status: 404, error: 'USER_NOT_FOUND', title: 'TIÊN HỒ THÙY ĐIẾU', description: desc, message: desc };
    }

    // Tự động dọn phiên quăng cần đã quá hạn 60s
    const rawCast = parseJsonSafe(profile.active_cast_json, null);
    if (rawCast && Number(rawCast.expires_at_ms || 0) <= now.getTime()) {
      profile.active_cast_json = null;
      await updateFishingProfileRow(db, cleanId, { active_cast_json: null });
    }

    return buildHubStatePayload({ user, profile, baitCounts, dexRows, now });
  });
}

/**
 * GET /api/fishing/records — Kỷ Lục Đại Ngư Toàn Server
 */
export async function getFishingRecords(opts = {}) {
  const db = resolveDb(opts);
  if (!db || typeof db.from !== 'function') {
    return {
      success: false,
      status: 503,
      error: 'SUPABASE_NOT_CONFIGURED',
      title: 'KỶ LỤC ĐẠI NGƯ TOÀN SERVER',
      description: 'Hệ thống cơ sở dữ liệu chưa sẵn sàng.',
      message: 'Hệ thống cơ sở dữ liệu chưa sẵn sàng.',
    };
  }
  const limit = Math.max(1, Math.min(40, parsePositiveSafeInt(opts.limit, { min: 1, max: 40 }) || 15));
  const filterFishId = opts.fishId && FISH_BY_ID[String(opts.fishId).trim()] ? String(opts.fishId).trim() : null;

  let query = db.from('server_fish_records').select('*').order('record_weight_kg', { ascending: false });
  if (filterFishId) {
    query = query.eq('fish_id', filterFishId);
  } else {
    query = query.limit(Math.min(45, limit + 5));
  }

  const { data, error } = await query;
  if (error) {
    const e = new Error(`Fishing read server_fish_records failed: ${error.message}`);
    e.status = 503;
    throw e;
  }

  const filteredRows = (Array.isArray(data) ? data : [])
    .filter((row) => {
      const holderId = String(row?.holder_user_id || row?.user_id || '');
      return !EXCLUDED_FISHING_RECORD_IDS.has(holderId);
    })
    .slice(0, filterFishId ? 1 : limit);

  const records = filteredRows.map((row, idx) => {
    const fid = String(row.fish_id || '');
    const meta = FISH_BY_ID[fid] || {};
    const holderId = String(row.holder_user_id || row.user_id || '');
    const holderName = row.holder_name || row.username || (holderId ? `Tu Sĩ #${holderId.slice(-4)}` : 'Ẩn Danh');
    const weightKg = Number(Number(row.record_weight_kg || 0).toFixed(2));
    return {
      rank: idx + 1,
      fish_id: fid,
      fish_name: meta.name || fid,
      rarity: meta.rarity || 'Phàm Phẩm',
      holder_user_id: holderId,
      holder_name: holderName,
      record_weight_kg: weightKg,
      is_golden: Boolean(row.is_golden),
      set_at: row.set_at || null,
    };
  });

  const bannerUrl = publicAssetUrl(FISHING_BANNER_FILE);
  const lines = records.length > 0
    ? [
        `• ${em('fish_p7_thai_co_con_bang_au', em('su_winner_trophy'))} **Bảng Vàng Kỷ Lục Cân Nặng (${records.length} loài):**`,
        ...records.map(
          (r) => `\u00A0\u00A0↳ ${em(r.fish_id, em('su_sparkle'))} **${r.fish_name}:** **${r.record_weight_kg.toFixed(2)} kg**${r.is_golden ? ' *(Hoàng Kim)*' : ''} — **${r.holder_name}**`,
        ),
      ]
    : ['• Chưa có kỷ lục đại ngư nào được xác lập trên toàn máy chủ. Hãy dùng `/cauca` mở hàng ngay!'];

  const description = lines.join('\n');
  return {
    success: true,
    status: 200,
    title: `${em('rod_t6_hon_don', em('su_winner_trophy'))} KỶ LỤC ĐẠI NGƯ TOÀN SERVER (/cauca)`,
    description,
    message: description,
    banner_image_url: bannerUrl,
    image_url: bannerUrl,
    records,
  };
}

/**
 * 2. POST /api/fishing/gear — Chọn Ngư Trường (ground_1..ground_7) & Mồi Câu
 */
export async function selectFishingGear(userId, { groundId, baitId } = {}, opts = {}) {
  const ctx = validateFishingContext(userId, opts, 'TRANG BỊ CÂU CÁ');
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, now } = ctx;

  const normGroundId = normalizeGroundId(groundId);
  const normBaitId = normalizeBaitId(baitId);
  if (!normGroundId && !normBaitId) {
    return {
      success: false,
      status: 400,
      error: 'MISSING_GEAR_SELECTION',
      title: 'TRANG BỊ CÂU CÁ',
      description: 'Vui lòng chọn Ngư Trường hoặc Mồi Câu cần trang bị.',
      message: 'Vui lòng chọn Ngư Trường hoặc Mồi Câu cần trang bị.',
    };
  }

  return withGlobalUserLock(cleanId, async () => {
    const { user, profile, baitCounts, dexRows } = await ensureUserAndFishingProfile(db, cleanId, opts);
    if (!user) {
      const desc = 'Không tìm thấy hồ sơ tu sĩ.';
      return { success: false, status: 404, error: 'USER_NOT_FOUND', title: 'TRANG BỊ CÂU CÁ', description: desc, message: desc };
    }

    const userLevel = Math.max(1, Math.floor(Number(user.level || 1)));
    const rodTier = Math.max(1, Math.min(6, Math.floor(Number(profile.rod_tier || 1))));
    const patch = {};
    const notes = [];

    if (normGroundId) {
      const targetGround = FISHING_GROUND_BY_ID[normGroundId];
      if (!targetGround) {
        const desc = `Mã Ngư Trường \`${groundId}\` không tồn tại (hỗ trợ \`ground_1\` -> \`ground_7\`).`;
        return {
          success: false,
          status: 400,
          error: 'INVALID_GROUND',
          title: 'NGƯ TRƯỜNG KHÔNG HỢP LỆ',
          description: desc,
          message: desc,
        };
      }
      if (userLevel < targetGround.min_level) {
        const desc = `• **${targetGround.name}** yêu cầu đạt **Lv.${targetGround.min_level}** *(hiện tại: Lv.${userLevel})*.`;
        return {
          success: false,
          status: 200,
          error: 'GROUND_LEVEL_LOCKED',
          title: `${uiEm('ui_lock')} NGƯ TRƯỜNG CHƯA MỞ KHÓA`,
          description: desc,
          message: desc,
        };
      }
      if (rodTier < targetGround.min_rod_tier) {
        const reqRod = FISHING_ROD_BY_TIER[targetGround.min_rod_tier];
        const desc = `• **${targetGround.name}** đòi hỏi tối thiểu **Cần Bậc ${targetGround.min_rod_tier} (${reqRod?.name || ''})** *(hiện tại: Bậc ${rodTier})*.`;
        return {
          success: false,
          status: 200,
          error: 'GROUND_ROD_LOCKED',
          title: `${uiEm('ui_lock')} CẦN CÂU CHƯA ĐỦ BẬC`,
          description: desc,
          message: desc,
        };
      }
      patch.selected_ground_id = targetGround.ground_id;
      notes.push(`Chuyển sang **${targetGround.name}**`);
    }

    if (normBaitId) {
      const targetBait = FISHING_BAIT_BY_ID[normBaitId];
      if (!targetBait) {
        const desc = `Mã Mồi Câu \`${baitId}\` không hợp lệ.`;
        return {
          success: false,
          status: 400,
          error: 'INVALID_BAIT',
          title: 'MỒI CÂU KHÔNG HỢP LỆ',
          description: desc,
          message: desc,
        };
      }
      const ownedBaitQty = Math.max(0, Number(baitCounts[targetBait.bait_id] || 0));
      patch.selected_bait_id = targetBait.bait_id;
      if (!targetBait.is_free && ownedBaitQty <= 0 && Number(targetBait.cost_farm_essence || 0) > 0) {
        notes.push(`Ghim **${targetBait.name}** *(túi 0 — tự đổi -${targetBait.cost_farm_essence} Linh Quả/lượt khi thả câu)*`);
      } else {
        notes.push(`Lắp **${targetBait.name}**`);
      }
    }

    const updatedProfile = await updateFishingProfileRow(db, cleanId, patch);
    Object.assign(profile, updatedProfile);

    return buildHubStatePayload({
      user,
      profile,
      baitCounts,
      dexRows,
      now,
      headlineNote: `${uiEm('ui_check')} Đã cập nhật trang bị: ${notes.join(' • ')}.`,
    });
  });
}

/**
 * 3. POST /api/fishing/cast — Quăng Cần (15 lượt/ngày, kiểm tra Boss Hải Vương hoặc sinh cast_nonce TTL 60s)
 */
export async function castFishingLine(userId, opts = {}) {
  const ctx = validateFishingContext(userId, opts, 'QUĂNG CẦN THÙY ĐIẾU');
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, now, rng, todayKey } = ctx;

  return withGlobalUserLock(cleanId, async () => {
    const { user, profile, baitCounts } = await ensureUserAndFishingProfile(db, cleanId, opts);
    if (!user) {
      const desc = 'Không tìm thấy hồ sơ tu sĩ.';
      return {
        success: false,
        status: 404,
        error: 'USER_NOT_FOUND',
        boss_encounter: false,
        cast_nonce: '',
        title: 'QUĂNG CẦN THÙY ĐIẾU',
        description: desc,
        message: desc,
      };
    }

    const nowMs = now.getTime();
    const existingBoss = sanitizePendingBossForClient(profile.pending_boss_json);
    if (existingBoss) {
      const desc = `• **${existingBoss.boss_name}** đang khuấy động mặt nước! Hãy bấm **[Quyết Đấu Thuần Phục]** trước khi thả cần tiếp.`;
      return {
        success: false,
        status: 200,
        error: 'PENDING_SEA_BOSS',
        boss_encounter: true,
        cast_nonce: '',
        boss_id: existingBoss.boss_id,
        boss_name: existingBoss.boss_name,
        image_url: existingBoss.image_url,
        banner_image_url: existingBoss.image_url,
        pending_boss: existingBoss,
        color: '#ef4444',
        title: `${uiEm('ui_warn')} HẢI VƯƠNG ĐANG CHẶN MẶT HỒ — ${existingBoss.boss_name.toUpperCase()}`,
        description: desc,
        message: desc,
      };
    }

    const liveCast = sanitizeActiveCastForClient(profile.active_cast_json, nowMs);
    if (liveCast) {
      const desc = `• Bạn đang có phiên quăng cần chưa thu dây (**còn ${liveCast.remaining_seconds}s**):\n\u00A0\u00A0↳ *${liveCast.cue_text}*\n• Hãy chọn **[Giật Mạnh]**, **[Thả Dây]** hoặc **[Thu Đều]** ngay!`;
      return {
        success: false,
        status: 200,
        error: 'CAST_ALREADY_ACTIVE',
        boss_encounter: false,
        cast_nonce: liveCast.cast_nonce,
        active_cast: liveCast,
        banner_image_url: publicAssetUrl(FISHING_BANNER_FILE),
        image_url: publicAssetUrl(FISHING_BANNER_FILE),
        title: 'PHAO CÂU ĐANG ĐỘNG!',
        description: desc,
        message: desc,
      };
    }

    const daily = normalizeDailyFishingCounters(profile, todayKey);
    if (daily.castsUsed >= FISHING_DAILY_CASTS) {
      const desc = `• Bạn đã dùng hết **${FISHING_DAILY_CASTS}/${FISHING_DAILY_CASTS}** lượt quăng cần trong ngày (hồi phục lúc **00:00 UTC+7**).\n• Vẫn có thể đặt/thu **Ngư Lung 6h**, bán **Chợ Cá**, nấu **Tiên Trù** hoặc chăm **Bể Thủy Cung**!`;
      return {
        success: false,
        status: 200,
        error: 'DAILY_CAST_LIMIT_REACHED',
        boss_encounter: false,
        cast_nonce: '',
        casts_remaining: 0,
        casts_used: daily.castsUsed,
        title: `${uiEm('ui_clock_timer')} HẾT TINH LỰC CÂU HÔM NAY`,
        description: desc,
        message: desc,
      };
    }

    const userLevel = Math.max(1, Math.floor(Number(user.level || 1)));
    const rodTier = Math.max(1, Math.min(6, Math.floor(Number(profile.rod_tier || 1))));
    const rodMeta = FISHING_ROD_BY_TIER[rodTier] || FISHING_ROD_BY_TIER[1];

    const reqGroundId = opts.groundId ? normalizeGroundId(opts.groundId) : profile.selected_ground_id;
    const groundMeta = FISHING_GROUND_BY_ID[reqGroundId] || FISHING_GROUND_BY_ID.ground_1;
    if (userLevel < groundMeta.min_level || rodTier < groundMeta.min_rod_tier) {
      const desc = `• **${groundMeta.name}** yêu cầu **Lv.${groundMeta.min_level}+** và **Cần Bậc ${groundMeta.min_rod_tier}+**.`;
      return {
        success: false,
        status: 200,
        error: userLevel < groundMeta.min_level ? 'GROUND_LEVEL_LOCKED' : 'GROUND_ROD_LOCKED',
        boss_encounter: false,
        cast_nonce: '',
        title: `${uiEm('ui_lock')} CHƯA ĐỦ ĐIỀU KIỆN NGƯ TRƯỜNG`,
        description: desc,
        message: desc,
      };
    }

    const reqBaitId = opts.baitId ? normalizeBaitId(opts.baitId) : profile.selected_bait_id;
    const baitMeta = FISHING_BAIT_BY_ID[reqBaitId] || FISHING_BAIT_BY_ID.bait_linh_thao;
    let baitConsumedFrom = null; // 'inventory' | 'farm_essence'
    let autoExchangedEssenceCost = 0;
    let nextHuyetLongToday = daily.huyetLongBoughtToday;

    if (!baitMeta.is_free) {
      const ownedQty = Math.max(0, Number(baitCounts[baitMeta.bait_id] || 0));
      if (ownedQty > 0) {
        const deductRes = await adjustInventoryQtyAtomic(cleanId, baitMeta.bait_id, 'consumable', -1, null, { client: db });
        if (!deductRes.ok) {
          const desc = `• Không thể trừ 1× **${baitMeta.name}** (${deductRes.error || 'INSUFFICIENT_QTY'}). Hãy đổi mồi khác hoặc kiểm tra lại túi đồ! *(Chưa trừ lượt câu)*`;
          return {
            success: false,
            status: 200,
            error: 'OUT_OF_SELECTED_BAIT',
            boss_encounter: false,
            cast_nonce: '',
            casts_remaining: Math.max(0, FISHING_DAILY_CASTS - daily.castsUsed),
            casts_used: daily.castsUsed,
            title: `${uiEm('ui_cross')} KHÔNG ĐỦ MỒI CÂU`,
            description: desc,
            message: desc,
          };
        }
        baitCounts[baitMeta.bait_id] = deductRes.newQty;
        baitConsumedFrom = 'inventory';
        invalidateInventoryCache(cleanId);
      } else {
        // Túi còn 0 viên: tự động quy đổi bằng Linh Quả (users.farm_essence) — TUYỆT ĐỐI KHÔNG đụng Ngư Phù & KHÔNG hạ cấp về Mồi Linh Thảo!
        if (baitMeta.bait_id === 'bait_huyet_long' && daily.huyetLongBoughtToday + 1 > Number(baitMeta.daily_buy_limit || 2)) {
          const desc = `• **${baitMeta.name}** đã đạt trần **${baitMeta.daily_buy_limit}/${baitMeta.daily_buy_limit} viên/ngày** *(dùng chung \`/exchange\` & \`/cauca\`)* và túi hiện còn \`0\` viên!\n• Hãy chuyển sang loại mồi khác *(hoặc Mồi Trùn Linh Thảo)* trước khi thả câu. *(Chưa trừ lượt câu)*`;
          return {
            success: false,
            status: 200,
            error: 'DAILY_BAIT_LIMIT_REACHED',
            boss_encounter: false,
            cast_nonce: '',
            casts_remaining: Math.max(0, FISHING_DAILY_CASTS - daily.castsUsed),
            casts_used: daily.castsUsed,
            huyet_long_bought_today: daily.huyetLongBoughtToday,
            title: `${uiEm('ui_warn')} ĐẠT TRẦN MỒI HUYẾT LONG HÔM NAY`,
            description: desc,
            message: desc,
          };
        }

        const essCost = Math.max(0, Math.floor(Number(baitMeta.cost_farm_essence || 0)));
        const curEss = Math.max(0, Math.floor(Number(user.farm_essence || 0)));
        if (essCost <= 0 || curEss < essCost) {
          const desc = `• Túi hết **${baitMeta.name}** và không đủ **${essCost} Linh Quả** để tự đổi *(hiện có: **${curEss.toLocaleString('vi-VN')}** Linh Quả)*!\n• Hãy thu hoạch \`/farm\` để lấy thêm Linh Quả hoặc chuyển sang mồi khác trước khi thả câu. *(Chưa trừ lượt câu & giữ nguyên Ngư Phù)*`;
          return {
            success: false,
            status: 200,
            error: 'OUT_OF_SELECTED_BAIT',
            boss_encounter: false,
            cast_nonce: '',
            casts_remaining: Math.max(0, FISHING_DAILY_CASTS - daily.castsUsed),
            casts_used: daily.castsUsed,
            title: `${uiEm('ui_cross')} KHÔNG ĐỦ MỒI & LINH QUẢ`,
            description: desc,
            message: desc,
          };
        }

        const essDed = await adjustUserFarmEssenceAtomic(cleanId, -essCost, { client: db });
        if (!essDed.ok) {
          const availEss = Math.max(0, Math.floor(Number(essDed.newBalance ?? curEss)));
          const desc = `• Túi hết **${baitMeta.name}** và không đủ **${essCost} Linh Quả** để tự đổi *(hiện có: **${availEss.toLocaleString('vi-VN')}** Linh Quả)*!\n• Hãy thu hoạch \`/farm\` để lấy thêm Linh Quả hoặc chuyển sang mồi khác trước khi thả câu. *(Chưa trừ lượt câu & giữ nguyên Ngư Phù)*`;
          return {
            success: false,
            status: 200,
            error: 'OUT_OF_SELECTED_BAIT',
            boss_encounter: false,
            cast_nonce: '',
            casts_remaining: Math.max(0, FISHING_DAILY_CASTS - daily.castsUsed),
            casts_used: daily.castsUsed,
            title: `${uiEm('ui_cross')} KHÔNG ĐỦ MỒI & LINH QUẢ`,
            description: desc,
            message: desc,
          };
        }

        user.farm_essence = Number(essDed.newBalance ?? (curEss - essCost));
        autoExchangedEssenceCost = essCost;
        baitConsumedFrom = 'farm_essence';
        if (baitMeta.bait_id === 'bait_huyet_long') {
          nextHuyetLongToday = daily.huyetLongBoughtToday + 1;
        }
      }
    }

    const rollbackBaitConsumption = async () => {
      if (baitConsumedFrom === 'inventory') {
        await adjustInventoryQtyAtomic(cleanId, baitMeta.bait_id, 'consumable', 1, null, { client: db }).catch(() => {});
        invalidateInventoryCache(cleanId);
      } else if (baitConsumedFrom === 'farm_essence' && autoExchangedEssenceCost > 0) {
        await adjustUserFarmEssenceAtomic(cleanId, autoExchangedEssenceCost, { client: db }).catch(() => {});
      }
    };
    const autoExchangeSuffix = autoExchangedEssenceCost > 0
      ? ` *(Tự đổi -${autoExchangedEssenceCost} Linh Quả)*`
      : '';

    const nextCastsUsed = daily.castsUsed + 1;
    const castsRemaining = Math.max(0, FISHING_DAILY_CASTS - nextCastsUsed);
    const goldenHour = isFishingGoldenHour(now);
    const currentSeason = getCurrentQuanliSeason(now);

    // Kiểm tra đụng độ Thủy Quái Hải Vương (3-8% gốc × 1.5 Giờ Hoàng Đạo, hoặc 25-35% khi dùng Mồi Huyết Long)
    let bossChance = 0;
    let candidateBoss = SEA_BOSS_BY_ID[groundMeta.boss_id] || SEA_BOSS_BY_GROUND_ID[groundMeta.ground_id] || null;
    if (baitMeta.bait_id === 'bait_huyet_long') {
      const progress = Math.max(0, Math.min(1, (groundMeta.order - 1) / 6));
      bossChance = baitMeta.boss_chance_min + progress * (baitMeta.boss_chance_max - baitMeta.boss_chance_min);
      if (!candidateBoss) {
        candidateBoss = SEA_BOSSES[0];
      }
    } else if (candidateBoss && groundMeta.base_boss_chance > 0) {
      const rawChance = groundMeta.base_boss_chance + Number(baitMeta.boss_chance_add || 0);
      bossChance = Math.min(0.20, rawChance * (goldenHour ? 1.5 : 1.0));
    }

    const bossRoll = rng();
    if (candidateBoss && bossChance > 0 && bossRoll < bossChance) {
      const pendingBossRecord = {
        boss_id: candidateBoss.boss_id,
        boss_name: candidateBoss.name,
        ground_id: groundMeta.ground_id,
        bait_id: baitMeta.bait_id,
        encountered_at: now.toISOString(),
      };
      try {
        await updateFishingProfileRow(db, cleanId, {
          selected_ground_id: groundMeta.ground_id,
          selected_bait_id: baitMeta.bait_id,
          casts_date: todayKey,
          casts_used: nextCastsUsed,
          traps_used: daily.trapsUsed,
          huyet_long_bought_today: nextHuyetLongToday,
          active_cast_json: null,
          pending_boss_json: pendingBossRecord,
        });
      } catch (persistErr) {
        await rollbackBaitConsumption();
        throw persistErr;
      }

      const bossImageUrl = publicAssetUrl(candidateBoss.file);
      const alertLines = [
        `• ${uiEm('ui_warn')} Mặt hồ **${groundMeta.name}** cuộn sóng dữ dội — Đại Thủy Quái xuất hiện!${autoExchangeSuffix}`,
        `• **Thủy Quái Hải Vương:** **${candidateBoss.name}** *(Hệ ${candidateBoss.element} • Lực ~${candidateBoss.power_score.toLocaleString('vi-VN')})*`,
        `\u00A0\u00A0↳ Tuyệt kỹ HAX: **${candidateBoss.hax_skill}**`,
        `\u00A0\u00A0↳ Chiến lợi phẩm hạ gục: **Cá Vương Giả Hoàng Kim** + **${candidateBoss.scale_drop}× Vảy Hải Vương** + **+${candidateBoss.ngu_phu_bonus} Ngư Phù** + cơ hội rớt **Thẻ Tẩy Trần (0.6%)** & **Khung Hải Vương (2.5%)**!`,
        `• **An Toàn Tuyệt Đối:** Nếu chẳng may thất bại, Linh Thú của bạn **KHÔNG bị thương và KHÔNG tăng Khó Chịu**!`,
      ];
      const alertDesc = alertLines.join('\n');

      return {
        success: true,
        status: 200,
        boss_encounter: true,
        boss_id: candidateBoss.boss_id,
        boss_name: candidateBoss.name,
        element: candidateBoss.element,
        image_url: bossImageUrl,
        banner_image_url: bossImageUrl,
        color: '#ef4444',
        casts_remaining: castsRemaining,
        casts_used: nextCastsUsed,
        auto_exchanged_essence: autoExchangedEssenceCost,
        huyet_long_bought_today: nextHuyetLongToday,
        pending_boss: sanitizePendingBossForClient(pendingBossRecord),
        active_cast: null,
        title: `${uiEm('ui_warn')} THỦY QUÁI HẢI VƯƠNG XUẤT HIỆN — ${candidateBoss.name.toUpperCase()}`,
        description: alertDesc,
        message: alertDesc,
      };
    }

    // Pre-roll cá (4 loài Ngư Trường + 3 loài Mùa hiện tại) & tín hiệu phao (85% thật / 15% nhử giả)
    const wishMultipliers = await getActiveWishMultipliers(cleanId, { now, supabase: db }).catch(() => null);
    const rolled = rollFishFromGroundAndSeason({
      groundId: groundMeta.ground_id,
      seasonId: currentSeason.season_id,
      rodMeta,
      baitMeta,
      goldenHour,
      wishRareBonusPct: Number(wishMultipliers?.fishingRareBonusPct || 0),
      rng,
    });

    const trueTension = VALID_REEL_ACTIONS.includes(rolled.fish.preferred_tension)
      ? rolled.fish.preferred_tension
      : 'steady_reel';
    const isHonestCue = rng() < 0.85;
    let shownTension = trueTension;
    let cueText = FISHING_TENSION_ACTIONS[trueTension].cue_true;
    if (!isHonestCue) {
      const otherTensions = VALID_REEL_ACTIONS.filter((a) => a !== trueTension);
      shownTension = otherTensions[Math.floor(rng() * otherTensions.length)] || otherTensions[0];
      cueText = FISHING_TENSION_ACTIONS[shownTension].cue_feint;
    }

    const nonceBytes = Math.floor(rng() * 0xffffffff).toString(16).padStart(8, '0') + crypto.randomBytes(4).toString('hex');
    const expiresAtMs = nowMs + FISHING_CAST_TTL_MS;
    const activeCastRecord = {
      cast_nonce: nonceBytes,
      ground_id: groundMeta.ground_id,
      bait_id: baitMeta.bait_id,
      season_id: currentSeason.season_id,
      fish_id: rolled.fish.fish_id,
      base_weight_kg: rolled.baseWeightKg,
      true_tension: trueTension,
      shown_tension: shownTension,
      is_honest_cue: isHonestCue,
      cue_text: cueText,
      golden_hour: goldenHour,
      created_at_ms: nowMs,
      expires_at_ms: expiresAtMs,
    };

    try {
      await updateFishingProfileRow(db, cleanId, {
        selected_ground_id: groundMeta.ground_id,
        selected_bait_id: baitMeta.bait_id,
        casts_date: todayKey,
        casts_used: nextCastsUsed,
        traps_used: daily.trapsUsed,
        huyet_long_bought_today: nextHuyetLongToday,
        active_cast_json: activeCastRecord,
      });
    } catch (persistErr) {
      await rollbackBaitConsumption();
      throw persistErr;
    }

    const safeCast = sanitizeActiveCastForClient(activeCastRecord, nowMs);
    const bannerUrl = publicAssetUrl(FISHING_BANNER_FILE);
    const castLines = [
      `• **Ngư Trường:** **${groundMeta.name}** • Mồi: ${em(baitMeta.emoji_key, em('su_sparkle'))} **${baitMeta.name}**${autoExchangeSuffix}`,
      `• **Tín Hiệu Phao Câu (hạn kéo 60 giây):**`,
      `\u00A0\u00A0↳ *${cueText}*`,
      `• **Chọn Thế Kéo Phù Hợp:**`,
      `\u00A0\u00A0↳ **[Giật Mạnh]** khi dây căng rít cắm sâu • **[Thả Dây]** khi cá quẫy ngang sắc lẹm • **[Thu Đều]** khi phao xoay vòng êm!`,
      `\u00A0\u00A0↳ Tinh lực câu còn lại hôm nay: **${castsRemaining}/${FISHING_DAILY_CASTS}** lượt${goldenHour ? ' • **Đang trong Giờ Hoàng Đạo (+15% Kg)!**' : ''}`,
    ];
    const castDesc = castLines.join('\n');

    return {
      success: true,
      status: 200,
      boss_encounter: false,
      cast_nonce: nonceBytes,
      shown_tension: shownTension,
      cue_text: cueText,
      ttl_seconds: Math.round(FISHING_CAST_TTL_MS / 1000),
      casts_remaining: castsRemaining,
      casts_used: nextCastsUsed,
      auto_exchanged_essence: autoExchangedEssenceCost,
      huyet_long_bought_today: nextHuyetLongToday,
      active_cast: safeCast,
      banner_image_url: bannerUrl,
      image_url: bannerUrl,
      color: goldenHour ? '#f59e0b' : '#0ea5e9',
      title: `${em(rodMeta.emoji_key, em('su_sparkle'))} CÁ ĐÃ CẮN CÂU — ĐỌC PHAO THU CẦN!`,
      description: castDesc,
      message: castDesc,
    };
  });
}

/**
 * 4. POST /api/fishing/reel — Thu Cần ('pull_hard' | 'slack_line' | 'steady_reel')
 */
export async function reelFishingLine(userId, { action, castNonce } = {}, opts = {}) {
  const ctx = validateFishingContext(userId, opts, 'THU CẦN BẮT CÁ');
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, now, rng } = ctx;

  const normAction = normalizeReelAction(action);
  if (!normAction) {
    const desc = 'Vui lòng chọn 1 trong 3 thế kéo: `pull_hard` (Giật Mạnh), `slack_line` (Thả Dây), hoặc `steady_reel` (Thu Đều).';
    return {
      success: false,
      status: 400,
      error: 'INVALID_REEL_ACTION',
      title: 'THAO TÁC THU CẦN KHÔNG HỢP LỆ',
      description: desc,
      message: desc,
    };
  }

  return withGlobalUserLock(cleanId, async () => {
    const { user, profile, dexRows } = await ensureUserAndFishingProfile(db, cleanId, opts);
    if (!user) {
      const desc = 'Không tìm thấy hồ sơ tu sĩ.';
      return { success: false, status: 404, error: 'USER_NOT_FOUND', title: 'THU CẦN BẮT CÁ', description: desc, message: desc };
    }

    const rawCast = parseJsonSafe(profile.active_cast_json, null);
    if (!rawCast || !rawCast.cast_nonce) {
      const desc = '• Hiện không có dây câu nào dưới nước! Hãy bấm **[Quăng Cần]** trước.';
      return {
        success: false,
        status: 200,
        error: 'NO_ACTIVE_CAST',
        title: 'CHƯA CÓ PHIÊN QUĂNG CẦN',
        description: desc,
        message: desc,
      };
    }

    const nowMs = now.getTime();
    if (nowMs > Number(rawCast.expires_at_ms || 0)) {
      await updateFishingProfileRow(db, cleanId, { active_cast_json: null });
      const desc = '• Quá hạn **60 giây** chưa thu dây nên linh ngư đã rỉa sạch mồi rồi lặn mất!';
      return {
        success: false,
        status: 200,
        error: 'CAST_EXPIRED',
        title: `${uiEm('ui_clock_timer')} CÁ ĐÃ RỈA MỒI BƠI MẤT`,
        description: desc,
        message: desc,
      };
    }

    const cleanNonce = String(castNonce || '').trim();
    if (!cleanNonce || cleanNonce !== String(rawCast.cast_nonce)) {
      const desc = '• Mã phiên câu không hợp lệ hoặc bạn vừa bấm nhầm tin nhắn cũ.';
      return {
        success: false,
        status: 200,
        error: 'INVALID_CAST_NONCE',
        title: 'MÃ PHIÊN CÂU KHÔNG KHỚP',
        description: desc,
        message: desc,
      };
    }

    // withGlobalUserLock tuần tự hóa theo user: chỉ ghi 1 UPDATE duy nhất ở nhánh sẩy hoặc nhánh bắt trúng
    profile.active_cast_json = null;

    const fishMeta = FISH_BY_ID[rawCast.fish_id] || FISH_CATALOG[0];
    const rodTier = Math.max(1, Math.min(6, Math.floor(Number(profile.rod_tier || 1))));
    const rodMeta = FISHING_ROD_BY_TIER[rodTier] || FISHING_ROD_BY_TIER[1];
    const matchedTension = normAction === rawCast.true_tension;
    const chosenLabel = FISHING_TENSION_ACTIONS[normAction]?.label || normAction;
    const trueLabel = FISHING_TENSION_ACTIONS[rawCast.true_tension]?.label || rawCast.true_tension;

    let slipped = false;
    let petRescued = false;
    let rescuingPetName = null;
    let weightKg = Math.max(0.1, Number(rawCast.base_weight_kg || fishMeta.min_kg || 1.0));
    let isGolden = false;

    if (matchedTension) {
      const tensionWeightMult = 1.15 + rng() * 0.10; // +15% -> +25% bonus weight
      weightKg *= tensionWeightMult;
      const goldenChance = 0.14 + (rodTier - 1) * 0.015 + (rawCast.golden_hour ? 0.04 : 0);
      if (rng() < goldenChance) {
        isGolden = true;
        weightKg *= 1.25;
      }
    } else {
      const slipChance = Math.max(0.22, 0.48 - (rodTier - 1) * 0.03);
      if (rng() < slipChance) {
        slipped = true;
        // Kiểm tra Linh Thú Chính giải cứu: Bậc Thiện Cảm >= 5 HOẶC hệ/tộc Thủy • Rồng • Hồ -> 15-30% lao xuống vớt!
        const [{ data: activePet }, quanliRes] = await Promise.all([
          db
            .from('user_pets')
            .select('*')
            .eq('user_id', cleanId)
            .eq('is_active', true)
            .order('pet_id', { ascending: true })
            .limit(1)
            .maybeSingle(),
          Promise.resolve()
            .then(() => {
              const tbl = db.from('user_quanli_profiles');
              return tbl ? tbl.select('vacation_mode').eq('user_id', cleanId).maybeSingle() : { data: null, error: null };
            })
            .catch(() => ({ data: null, error: null })),
        ]);

        const quanliProfile = quanliRes?.data || null;
        const userLv = Math.max(1, Math.floor(Number(user.level || 1)));
        const petFrozen = activePet ? isActivePetFrozenFromDiscontent(activePet, quanliProfile) : false;
        const petDiscontent = activePet
          ? resolveEffectiveDiscontent(activePet.discontent || 0, activePet, userLv).effectiveDiscontent
          : 0;
        const isPetStriking = !petFrozen && petDiscontent >= 100;

        if (
          activePet
          && Boolean(activePet.is_active)
          && activePet.status !== 'exploring'
          && activePet.status !== 'injured'
          && !isPetStriking
        ) {
          const bondState = computeBondTierState(activePet);
          const catPet = PET_BY_TYPE[activePet.pet_type] || {};
          const speciesTag = resolvePetSpeciesTag(activePet);
          const element = String(activePet.element || catPet.element || '').trim();
          const isWaterDragonFox = element === 'Thủy' || ['aquatic_turtle', 'dragon', 'fox'].includes(speciesTag);
          if (bondState.tier >= 5 || isWaterDragonFox) {
            const rawRescue = 0.15
              + (isWaterDragonFox ? 0.05 : 0)
              + Math.min(0.10, bondState.tier * 0.01);
            const rescueChance = Math.max(0.15, Math.min(0.30, rawRescue));
            if (rng() < rescueChance) {
              slipped = false;
              petRescued = true;
              rescuingPetName = activePet.pet_name || catPet.pet_name || 'Linh Thú';
            }
          }
        }
      }
      if (!slipped && rng() < 0.025) {
        isGolden = true;
        weightKg *= 1.2;
      }
    }

    if (slipped) {
      await updateFishingProfileRow(db, cleanId, { active_cast_json: null });
      const bannerUrl = publicAssetUrl(FISHING_BANNER_FILE);
      const slipDesc = [
        `• Bạn chọn **[${chosenLabel}]**, nhưng **${fishMeta.name}** lại quẫy theo thế **[${trueLabel}]** khiến lưỡi câu tuột khỏi miệng cá!`,
        `\u00A0\u00A0↳ *Mẹo: Quan sát kỹ tín hiệu phao (85% thật) và đem theo Linh Thú Bậc 5+ hoặc hệ Thủy/Rồng/Hồ để có 15–30% vớt lại cá sẩy!*`,
      ].join('\n');
      return {
        success: true,
        status: 200,
        caught: false,
        slipped: true,
        pet_rescued: false,
        matched_tension: false,
        fish_id: fishMeta.fish_id,
        fish_name: fishMeta.name,
        banner_image_url: bannerUrl,
        image_url: bannerUrl,
        color: '#64748b',
        title: `${uiEm('ui_cross')} SẨY CÁ ĐÁNG TIẾC — ${fishMeta.name.toUpperCase()}`,
        description: slipDesc,
        message: slipDesc,
      };
    }

    const finalWeightKg = Number(Math.max(0.1, weightKg).toFixed(2));
    const bag = normalizeFishBag(profile.fish_bag_json);
    addFishToNormalizedBag(bag, fishMeta.fish_id, finalWeightKg, isGolden, 1);

    const nextTotalCatches = Math.max(0, Math.floor(Number(profile.total_catches || 0))) + 1;
    const nextBestWeightKg = Number(Math.max(Number(profile.best_weight_kg || 0), finalWeightKg).toFixed(2));

    await updateFishingProfileRow(db, cleanId, {
      fish_bag_json: serializeFishBag(bag),
      total_catches: nextTotalCatches,
      best_weight_kg: nextBestWeightKg,
      active_cast_json: null,
    });

    const dexRecord = await recordCaughtFishDexAndServerRecord(db, {
      cleanId,
      username: user.username,
      fishId: fishMeta.fish_id,
      weightKg: finalWeightKg,
      isGolden,
      now,
      existingDexRows: dexRows,
    });

    const fishImgUrl = publicAssetUrl(fishMeta.file);
    const goldenMult = FISH_RARITY_META[fishMeta.rarity_key]?.golden_mult || 2.0;
    const estLt = isGolden ? Math.round(fishMeta.base_lt * goldenMult) : fishMeta.base_lt;

    const resultLines = [
      `• ${em(fishMeta.emoji_key, em('su_sparkle'))} **Chiến Lợi Phẩm:** **${fishMeta.name}** *(${fishMeta.rarity})*${isGolden ? ` — ${em('su_winner_trophy')} **BIẾN DỊ HOÀNG KIM VƯƠNG GIẢ!**` : ''}`,
      `\u00A0\u00A0↳ Cân nặng: **${finalWeightKg.toFixed(2)} kg** • Định giá gốc: **~${estLt} LT** *(hoặc nấu Tiên Trù / thả Thủy Cung)*`,
      matchedTension
        ? `• ${uiEm('ui_check')} **Chuẩn Thế Kéo [${chosenLabel}]:** Cộng thưởng cân nặng & kích vận Hoàng Kim!`
        : (petRescued
            ? `• ${em('su_pet_paw')} **Cứu Nguy Thần Tốc:** Dây câu suýt tuột thì **${rescuingPetName}** phóng vút xuống hồ ngậm gọn con cá mang lên bờ!`
            : `• **Lệch Thế Kéo:** Chọn **[${chosenLabel}]** *(chuẩn là [${trueLabel}])* nhưng cần **${rodMeta.name}** vẫn giữ chắc con mồi!`),
      dexRecord.isNewDexSpecies ? `• ${em('su_sparkle')} **Mở Khóa Ngư Phổ Mới:** Đã ghi danh **${fishMeta.name}** vào Đồ Giám!` : '',
      dexRecord.isNewServerRecord ? `• ${em('su_winner_trophy')} **PHÁ KỶ LỤC TOÀN SERVER:** **${finalWeightKg.toFixed(2)} kg** đứng đầu bảng vàng loài **${fishMeta.name}**!` : '',
    ].filter(Boolean);

    const catchDesc = resultLines.join('\n');
    return {
      success: true,
      status: 200,
      caught: true,
      slipped: false,
      pet_rescued: petRescued,
      rescuing_pet_name: rescuingPetName,
      matched_tension: matchedTension,
      is_golden: isGolden,
      fish_id: fishMeta.fish_id,
      fish_name: fishMeta.name,
      rarity: fishMeta.rarity,
      rarity_key: fishMeta.rarity_key,
      weight_kg: finalWeightKg,
      is_new_dex: dexRecord.isNewDexSpecies,
      is_new_server_record: dexRecord.isNewServerRecord,
      total_catches: nextTotalCatches,
      best_weight_kg: nextBestWeightKg,
      banner_image_url: publicAssetUrl(FISHING_BANNER_FILE),
      image_url: fishImgUrl,
      color: isGolden ? '#f59e0b' : '#10b981',
      title: isGolden
        ? `${em('su_winner_trophy')} ĐẠI KỲ NGỘ — BẮT ĐƯỢC CÁ HOÀNG KIM VƯƠNG GIẢ!`
        : `${em(fishMeta.emoji_key, em('su_sparkle'))} THU CẦN THÀNH CÔNG — ${fishMeta.name.toUpperCase()}`,
      description: catchDesc,
      message: catchDesc,
    };
  });
}

export async function compileUserActivePetForSeaBoss(db, cleanId, user, rodMeta, now) {
  const [petsRes, itemsRes, domainsRes, phapTuongRes, rolesRes, quanliRes, busyExp] = await Promise.all([
    db.from('user_pets').select('*').eq('user_id', cleanId).order('is_active', { ascending: false }).order('pet_id', { ascending: true }),
    db.from('user_pet_items').select('*').eq('user_id', cleanId),
    Promise.resolve()
      .then(() => {
        const tbl = db.from('user_domains');
        return tbl ? tbl.select('*').eq('user_id', cleanId) : { data: [], error: null };
      })
      .catch(() => ({ data: [], error: null })),
    Promise.resolve()
      .then(() => {
        const tbl = db.from('user_pet_phap_tuong');
        return tbl ? tbl.select('*').eq('user_id', cleanId) : { data: [], error: null };
      })
      .catch(() => ({ data: [], error: null })),
    Promise.resolve()
      .then(() => {
        const tbl = db.from('user_roles');
        return tbl ? tbl.select('*').eq('user_id', cleanId) : { data: [], error: null };
      })
      .catch(() => ({ data: [], error: null })),
    Promise.resolve()
      .then(() => {
        const tbl = db.from('user_quanli_profiles');
        return tbl ? tbl.select('vacation_mode').eq('user_id', cleanId).maybeSingle() : { data: null, error: null };
      })
      .catch(() => ({ data: null, error: null })),
    db === defaultSupabase
      ? getUserBusyExplorationAssets(cleanId).catch(() => null)
      : Promise.resolve()
          .then(async () => {
            const tbl = db.from('explorer_expeditions');
            if (!tbl) return null;
            const expRes = await tbl.select('pet_id, pet_type, locked_equip_ids, locked_domain_ids').eq('user_id', cleanId).eq('status', 'active').maybeSingle();
            const expRow = expRes?.data || null;
            if (!expRow) return null;
            return {
              isExploring: true,
              busyPetId: expRow.pet_id != null ? String(expRow.pet_id) : null,
              busyPetType: expRow.pet_type ? String(expRow.pet_type) : null,
              busyEquipIds: new Set((Array.isArray(expRow.locked_equip_ids) ? expRow.locked_equip_ids : []).map(String)),
              busyDomainIds: new Set((Array.isArray(expRow.locked_domain_ids) ? expRow.locked_domain_ids : []).map(String)),
            };
          })
          .catch(() => null),
  ]);

  if (petsRes?.error) throw new Error(`SeaBoss read user_pets failed: ${petsRes.error.message}`);
  const pets = petsRes?.data || [];
  const activePet = pets.find((p) => p.is_active) || pets[0] || null;
  if (!activePet) {
    return { ok: false, error: 'NO_ACTIVE_PET', message: 'Bạn chưa có Linh Thú xuất trận! Hãy triệu hồi hoặc chọn Linh Thú tại `/linhthu` trước.' };
  }
  if (
    activePet.status === 'exploring'
    || (busyExp?.isExploring && busyExp.busyPetId != null && activePet.pet_id != null && String(busyExp.busyPetId) === String(activePet.pet_id))
  ) {
    return { ok: false, error: 'PET_BUSY_EXPLORING', message: `Linh Thú chính **${activePet.pet_name}** đang bận đi Thám Hiểm (\`/explorer\`)! Hãy đổi tạm sang Linh Thú rảnh khác trong \`/linhthu\` để nghênh chiến Hải Vương.` };
  }
  if (activePet.status === 'injured') {
    return { ok: false, error: 'PET_INJURED', message: `Linh Thú chính **${activePet.pet_name}** đang bị Trọng Thương! Hãy chữa trị hoặc đổi Linh Thú khác trước khi đấu Hải Vương.` };
  }

  const quanliProfile = quanliRes?.data || null;
  const userLv = Math.max(1, Math.floor(Number(user.level || 1)));
  const frozen = isActivePetFrozenFromDiscontent(activePet, quanliProfile);
  const resolvedD = resolveEffectiveDiscontent(activePet.discontent || 0, activePet, userLv);
  const penaltyPct = computeDiscontentPenaltyPct(activePet.discontent || 0, activePet, userLv, frozen);
  if (penaltyPct >= 100 && !frozen) {
    return { ok: false, error: 'PET_DISCONTENT_STRIKE', message: `Linh Thú chính **${activePet.pet_name}** đang Đình Công (100% Khó Chịu)! Hãy mở \`/quanli\` xoa dịu bé hoặc dùng Sashimi Linh Ngư rồi quay lại quyết đấu.` };
  }

  const allItems = (itemsRes?.data || []).filter((it) => it && Number(it.quantity ?? 1) > 0);
  const matchesActivePet = (it) => {
    if (it.equipped_to_pet == null) return false;
    const eqStr = String(it.equipped_to_pet).trim();
    if (!eqStr) return false;
    if (eqStr === String(activePet.pet_type)) return true;
    return activePet.pet_id != null && /^[0-9]+$/.test(eqStr) && Number(eqStr) === Number(activePet.pet_id);
  };
  const equippedItems = allItems.filter(
    (it) => Boolean(it.slot) || Boolean(it.is_equipped) || matchesActivePet(it),
  );
  const findSlotItem = (slotName) => {
    const slotMatches = equippedItems.filter(
      (it) => String(it.slot || EQUIPMENT_BY_ID[it.item_id]?.item_type || '').toLowerCase().trim() === slotName,
    );
    if (slotMatches.length === 0) return null;
    return slotMatches.find(matchesActivePet) || slotMatches[0];
  };

  const domRows = (Array.isArray(domainsRes?.data) ? domainsRes.data : []).filter(
    (d) => d && Number(d.quantity ?? 1) > 0,
  );
  const eqDom = domRows.find((d) => d.is_equipped && d.entity_kind === 'domain');
  const eqSense = domRows.find((d) => d.is_equipped && d.entity_kind === 'sense');
  const eqRealm = domRows.find((d) => d.is_equipped && d.entity_kind === 'realm');
  const busyDomainIds = busyExp?.isExploring && busyExp?.busyDomainIds instanceof Set
    ? busyExp.busyDomainIds
    : new Set();

  const maxRoleSlots = getMaxRoleSlotsByLevel(userLv);
  const activeRoles = (Array.isArray(rolesRes?.data) ? rolesRes.data : []).filter(
    (r) => r.is_equipped
      && (r.equipped_slot === null || r.equipped_slot === undefined || Number(r.equipped_slot) <= maxRoleSlots)
      && (r.is_permanent || !r.expires_at || new Date(r.expires_at).getTime() > now.getTime()),
  );
  const roleBuffs = computeRoleBuffTotalsFromList(activeRoles.map((r) => r.role_id), userLv);
  const marryBuffs = user.marry_user_id ? computeMarriageBuffs(user.marry_ring_id || 'ring_common', user.marry_date, now) : null;
  const bondTier = computeBondTierState(activePet).tier;
  const bondBuffs = computeBondBuffsForTier(bondTier, activePet);

  const ptRows = Array.isArray(phapTuongRes?.data) ? phapTuongRes.data : [];
  const activePhapTuong = ptRows.find(
    (pt) => pt && activePet.pet_id != null && pt.pet_id != null && String(pt.pet_id) === String(activePet.pet_id),
  ) || ptRows.find(
    (pt) => pt && pt.pet_type && String(pt.pet_type) === String(activePet.pet_type),
  ) || null;

  const mergeSeaBossDomainPiece = (row, catalogMap, fuyumiFallbackId) => {
    if (row) {
      const cat = catalogMap[row.entity_id] || null;
      return cat ? { ...cat, ...row } : { ...row };
    }
    if (fuyumiFallbackId && cleanId === FUYUMI_USER_ID && !busyDomainIds.has(fuyumiFallbackId)) {
      return catalogMap[fuyumiFallbackId] || null;
    }
    return null;
  };

  const profileObj = {
    user_id: cleanId,
    username: pickCleanDisplayValue(user.username) || 'Tu Sĩ',
    avatar_url: user.avatar_url || null,
    avatar_frame: user.avatar_frame || 'default',
    level: userLv,
    married: marryBuffs ? { ...marryBuffs, power_bonus_pct: Number(marryBuffs.total_power_bonus_pct || 0) } : null,
    role_pet_power_bonus_pct: Number(roleBuffs?.petPowerBonusPct || 0),
    pet_bond_power_bonus_pct: Number(bondBuffs?.petPowerPct || 0),
    quanli_profile: quanliProfile,
    user_domains: domRows,
    phap_tuong: activePhapTuong,
    pet: {
      ...activePet,
      phap_tuong: activePhapTuong,
      equipment: {
        weapon: findSlotItem('weapon'),
        gem: findSlotItem('gem'),
        soul: findSlotItem('soul'),
      },
    },
    domain_loadout: {
      domain: mergeSeaBossDomainPiece(eqDom, DOMAIN_BY_ID, 'domain_fuyumi_cuu_vi_hong_mong'),
      sense: mergeSeaBossDomainPiece(eqSense, DIVINE_SENSE_BY_ID, 'sense_fuyumi_thai_thuong_hong_ho'),
      realm: mergeSeaBossDomainPiece(eqRealm, DIVINE_REALM_BY_ID, 'realm_fuyumi_van_co_tuyet_diet'),
    },
  };

  const unit = await compileCombatant(profileObj, 'attacker', {
    preloadedBusyExp: busyExp,
    preloadedDiscontentState: {
      hasPet: true,
      rawDiscontent: resolvedD.effectiveDiscontent,
      isFrozen: frozen,
    },
  });

  const rodBonusPct = Math.max(0, Number(rodMeta?.boss_power_bonus_pct || 0));
  if (rodBonusPct > 0) {
    const mult = 1 + rodBonusPct / 100;
    unit.atk = Math.round(unit.atk * mult);
    unit.baseAtk = Math.round((unit.baseAtk || unit.atk) * mult);
    unit.def = Math.round(unit.def * mult);
    unit.baseDef = Math.round((unit.baseDef || unit.def) * mult);
    unit.spd = Math.round(unit.spd * mult);
    unit.baseSpd = Math.round((unit.baseSpd || unit.spd) * mult);
    const nextMaxHp = Math.round(unit.maxHp * mult);
    unit.initialMaxHp = unit.initialMaxHp !== undefined
      ? Math.round(unit.initialMaxHp * mult)
      : nextMaxHp;
    unit.maxHp = nextMaxHp;
    unit.currentHp = nextMaxHp;
    const nextComputedPower = unit.atk * 3 + unit.def * 2 + unit.spd * 2 + (Number(unit.level) || 1) * 50;
    unit.powerScore = Math.max(100, nextComputedPower, Math.round((Number(unit.powerScore) || nextComputedPower) * mult));
  }

  return { ok: true, unit, activePet };
}

async function compileSeaBossDefenderUnit(boss) {
  const rawProfile = buildSeaBossCombatantProfile(boss);
  const eqGrade = rawProfile.pet.enchant_grade || 'C';
  const wrapEquipId = (rawId, slot) => {
    if (!rawId) return null;
    if (typeof rawId === 'object') return rawId;
    const cat = EQUIPMENT_BY_ID[rawId];
    return cat ? { ...cat, item_id: rawId, slot, enchant_grade: eqGrade } : { item_id: rawId, slot, enchant_grade: eqGrade };
  };
  const enrichedProfile = {
    ...rawProfile,
    isBoss: true,
    pet: {
      ...rawProfile.pet,
      ignoreDiscontent: true,
      equipment: {
        weapon: wrapEquipId(rawProfile.pet.equipment?.weapon, 'weapon'),
        gem: wrapEquipId(rawProfile.pet.equipment?.gem, 'gem'),
        soul: wrapEquipId(rawProfile.pet.equipment?.soul, 'soul'),
      },
    },
  };
  const unit = await compileCombatant(enrichedProfile, 'defender', {
    ignoreDiscontent: true,
    skipExplorerCheck: true,
  });
  const bossCatalogHp = Math.floor(Number(boss?.stats?.hp || 0));
  if (bossCatalogHp > unit.maxHp) {
    unit.maxHp = bossCatalogHp;
    unit.initialMaxHp = bossCatalogHp;
    unit.currentHp = bossCatalogHp;
  }
  return unit;
}

/**
 * 5. POST /api/fishing/boss-fight — Quyết Đấu Thủy Quái Hải Vương (1v1 simulateBattle, thua an toàn 100%)
 */
export async function fightSeaBoss(userId, opts = {}) {
  const ctx = validateFishingContext(userId, opts, 'QUYẾT ĐẤU THỦY QUÁI HẢI VƯƠNG');
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, now, rng } = ctx;

  return withGlobalUserLock(cleanId, async () => {
    const { user, profile, dexRows } = await ensureUserAndFishingProfile(db, cleanId, opts);
    if (!user) {
      const desc = 'Không tìm thấy hồ sơ tu sĩ.';
      return { success: false, status: 404, error: 'USER_NOT_FOUND', title: 'QUYẾT ĐẤU THỦY QUÁI HẢI VƯƠNG', description: desc, message: desc };
    }

    const rawPending = parseJsonSafe(profile.pending_boss_json, null);
    const boss = rawPending?.boss_id ? SEA_BOSS_BY_ID[rawPending.boss_id] : null;
    if (!boss) {
      const desc = '• Mặt hồ hiện đang yên ả, chưa có Thủy Quái Hải Vương nào xuất hiện!';
      return {
        success: false,
        status: 200,
        error: 'NO_PENDING_SEA_BOSS',
        title: 'KHÔNG CÓ HẢI VƯƠNG ĐANG CHỜ',
        description: desc,
        message: desc,
      };
    }

    const rodTier = Math.max(1, Math.min(6, Math.floor(Number(profile.rod_tier || 1))));
    const rodMeta = FISHING_ROD_BY_TIER[rodTier] || FISHING_ROD_BY_TIER[1];

    const compiledPlayer = await compileUserActivePetForSeaBoss(db, cleanId, user, rodMeta, now);
    if (!compiledPlayer.ok) {
      const desc = `• ${compiledPlayer.message}`;
      return {
        success: false,
        status: 200,
        error: compiledPlayer.error,
        pending_boss: sanitizePendingBossForClient(rawPending),
        title: `${uiEm('ui_warn')} CHƯA THỂ XUẤT CHIẾN`,
        description: desc,
        message: desc,
      };
    }

    const bossUnit = await compileSeaBossDefenderUnit(boss);
    const battleSeed = opts.seed !== undefined
      ? opts.seed
      : Math.max(1, Math.floor(rng() * 2147483646));
    const isLiveDefaultDb = opts.supabase === undefined;

    const battleRes = await simulateBattle(compiledPlayer.unit, bossUnit, {
      mode: 'sea_boss',
      maxTurns: 60,
      defenderWinsOnTimeout: true,
      applyRewards: false,
      enforceCooldown: false,
      skipExplorerPetCheck: true,
      skipExplorerCheck: true,
      ignoreDiscontent: true,
      skipQuestTracking: true,
      skipClanWar: true,
      preRender: opts.preRender !== false && isLiveDefaultDb,
      preRenderMode: 'final_only',
      saveBattleLog: isLiveDefaultDb,
      seed: battleSeed,
    });

    const won = battleRes?.winnerRole === 'attacker'
      || String(battleRes?.winner?.id || '') === cleanId;

    const battleImageUrl = battleRes?.battleId
      ? `${PUBLIC_BASE_URL}/api/battle/report/${battleRes.battleId}.webp`
      : publicAssetUrl(boss.file);
    const battleLogUrl = battleRes?.battleId
      ? `${PUBLIC_BASE_URL}/api/battle/logs/${battleRes.battleId}/view`
      : '';

    // CRITICAL: Nếu thua TUYỆT ĐỐI KHÔNG làm chết, trọng thương hay tăng Khó Chịu cho Pet!
    if (!won) {
      const nextNguPhu = Math.max(0, Math.floor(Number(profile.ngu_phu || 0))) + SEA_BOSS_CONSOLATION_NGU_PHU;
      await updateFishingProfileRow(db, cleanId, {
        pending_boss_json: null,
        ngu_phu: nextNguPhu,
      });

      const loseLines = [
        `• **${boss.name}** khuấy động sóng thần lặn sâu xuống đáy hồ sau **${battleRes?.turnCount || 30} hiệp** giao tranh!`,
        `• **Bảo Hộ Tiên Hồ:** **${compiledPlayer.activePet.pet_name}** hoàn toàn bình an vô sự *(0% chấn thương • 0% tăng Khó Chịu)*!`,
        `• **Chiến Lợi Phẩm An Ủi:** Nhặt được **+${SEA_BOSS_CONSOLATION_NGU_PHU} Ngư Phù** rơi lại trên mặt nước *(Tổng: ${nextNguPhu.toLocaleString('vi-VN')} Ngư Phù)*.`,
        battleLogUrl ? `• **Nhật Ký Chiến Đấu (6h):** [Xem diễn biến chi tiết trên Web](${battleLogUrl})` : '',
      ].filter(Boolean);
      const loseDesc = loseLines.join('\n');

      return {
        success: true,
        status: 200,
        won: false,
        boss_id: boss.boss_id,
        boss_name: boss.name,
        pet_safe: true,
        ngu_phu_gained: SEA_BOSS_CONSOLATION_NGU_PHU,
        ngu_phu: nextNguPhu,
        battle_id: battleRes?.battleId || '',
        battle_image_url: battleImageUrl,
        battle_log_url: battleLogUrl,
        banner_image_url: publicAssetUrl(boss.file),
        image_url: battleImageUrl,
        color: '#f97316',
        title: `${em(boss.emoji_key, em('su_crossed_swords'))} HẢI VƯƠNG THOÁT ẨN — ${boss.name.toUpperCase()}`,
        description: loseDesc,
        message: loseDesc,
      };
    }

    // Chiến thắng Hải Vương! Xóa pending_boss_json & cập nhật hồ sơ câu cá TRƯỚC khi phát vật phẩm/khung hiếm
    const goldenFishMeta = FISH_BY_ID[boss.golden_fish_id] || FISH_BY_ID.fish_p7_thai_co_con_bang_au || FISH_CATALOG[FISH_CATALOG.length - 1];
    const sovereignWeightKg = Number(
      ((goldenFishMeta.max_kg * (0.92 + rng() * 0.25)) * (1 + rodMeta.weight_bonus_pct / 100)).toFixed(2),
    );

    const bag = normalizeFishBag(profile.fish_bag_json);
    addFishToNormalizedBag(bag, goldenFishMeta.fish_id, sovereignWeightKg, true, 1);

    const scalesGained = Math.max(1, Math.floor(Number(boss.scale_drop || 1)));
    const nguPhuGained = Math.max(10, Math.floor(Number(boss.ngu_phu_bonus || 40)));
    const nextBossKills = Math.max(0, Math.floor(Number(profile.total_boss_kills || 0))) + 1;
    const nextTotalCatches = Math.max(0, Math.floor(Number(profile.total_catches || 0))) + 1;
    const nextBestWeightKg = Number(Math.max(Number(profile.best_weight_kg || 0), sovereignWeightKg).toFixed(2));
    const nextScales = Math.max(0, Math.floor(Number(profile.sea_boss_scales || 0))) + scalesGained;
    const nextNguPhu = Math.max(0, Math.floor(Number(profile.ngu_phu || 0))) + nguPhuGained;

    await updateFishingProfileRow(db, cleanId, {
      pending_boss_json: null,
      fish_bag_json: serializeFishBag(bag),
      total_boss_kills: nextBossKills,
      total_catches: nextTotalCatches,
      best_weight_kg: nextBestWeightKg,
      sea_boss_scales: nextScales,
      ngu_phu: nextNguPhu,
    });

    // 0.6% rớt Thẻ Tẩy Trần Dung Luyện (maxStack: 10)
    let droppedResetCard = false;
    let resetCardCapped = false;
    if (rng() < Number(boss.reset_card_chance ?? 0.006)) {
      const cardRes = await adjustInventoryQtyAtomic(
        cleanId,
        'unique_forge_reset_card',
        'consumable',
        1,
        UNIQUE_FORGE_RESET_CARD_MAX_STACK,
        { client: db },
      );
      if (cardRes.ok) {
        droppedResetCard = true;
        invalidateInventoryCache(cleanId);
      } else if (cardRes.error === 'EXCEEDS_MAX_STACK') {
        resetCardCapped = true;
      } else {
        throw new Error(`SeaBoss grant unique_forge_reset_card failed: ${cardRes.error}`);
      }
    }

    // 2.5% rớt Khung Avatar Hải Vương Thùy Điếu (kiểm tra { error } bắt buộc!)
    let droppedFrame = false;
    if (rng() < Number(boss.frame_chance ?? 0.025)) {
      const frameId = boss.frame_reward_id || 'frame_hai_vuong_thuy_dieu';
      const { data: existingFrame, error: readFrameErr } = await db
        .from('user_frames')
        .select('frame_id')
        .eq('user_id', cleanId)
        .eq('frame_id', frameId)
        .maybeSingle();
      if (readFrameErr) {
        throw new Error(`SeaBoss check user_frames failed: ${readFrameErr.message}`);
      }
      const { error: upsertFrameErr } = await db
        .from('user_frames')
        .upsert(
          { user_id: cleanId, frame_id: frameId, purchased_at: now.toISOString() },
          { onConflict: 'user_id,frame_id' },
        );
      if (upsertFrameErr) {
        throw new Error(`SeaBoss upsert user_frames failed: ${upsertFrameErr.message}`);
      }
      droppedFrame = !existingFrame;
    }

    const crossDrop = await tryGrantResetCardDrop(db, cleanId, 'cauca_seaboss', {
      rng: typeof opts?.dropRng === 'function' ? opts.dropRng : rng,
      skipInvalidate: true,
    });
    if (crossDrop.granted) {
      invalidateInventoryCache(cleanId);
    }

    const dexRecord = await recordCaughtFishDexAndServerRecord(db, {
      cleanId,
      username: user.username,
      fishId: goldenFishMeta.fish_id,
      weightKg: sovereignWeightKg,
      isGolden: true,
      now,
      existingDexRows: dexRows,
    });

    clearLeaderboardCache();

    const winLines = [
      `• ${em('su_winner_trophy')} **${compiledPlayer.activePet.pet_name}** khuất phục hoàn toàn **${boss.name}** sau **${battleRes?.turnCount || 1} hiệp**!`,
      `• **Chiến Lợi Phẩm Hải Vương:**`,
      `\u00A0\u00A0↳ ${em(goldenFishMeta.emoji_key, em('su_sparkle'))} **1× ${goldenFishMeta.name} (Hoàng Kim Vương Giả • ${sovereignWeightKg.toFixed(2)} kg)**`,
      `\u00A0\u00A0↳ **+${scalesGained} Vảy Hải Vương** *(Tổng: ${nextScales})* • **+${nguPhuGained} Ngư Phù** *(Tổng: ${nextNguPhu.toLocaleString('vi-VN')})*`,
      droppedResetCard
        ? `• ${em('unique_forge_reset_card', em('su_sparkle'))} **ĐẠI CƠ DUYÊN (0.6%):** Rớt ngay **1× Thẻ Tẩy Trần Dung Luyện** (trị giá 95.000 LT) vào túi đồ!`
        : (resetCardCapped ? `• **Ghi Chú Túi Đồ:** Túi đã đầy **5/5 Thẻ Tẩy Trần Dung Luyện**.` : ''),
      droppedFrame
        ? `• ${em('su_winner_trophy')} **MỞ KHÓA NGOẠI TRANG HIẾM (2.5%):** Nhận vĩnh viễn **Khung Hải Vương Thùy Điếu (+12% EXP & +12% LT)** tại \`/frames\`!`
        : '',
      crossDrop.granted
        ? `• ${crossDrop.icon} **CƠ DUYÊN HẢI VƯƠNG:** Nhặt được **+1 ${crossDrop.name}**!`
        : (crossDrop.capped ? `• **Ghi Chú Túi Đồ:** Túi đã đầy **10/10 ${crossDrop.name || 'Thẻ Reset'}**.` : ''),
      dexRecord.isNewServerRecord
        ? `• ${em('su_winner_trophy')} **KỶ LỤC TOÀN SERVER MỚI:** **${sovereignWeightKg.toFixed(2)} kg** cho loài **${goldenFishMeta.name}**!`
        : '',
      battleLogUrl ? `• **Nhật Ký Chiến Đấu (6h):** [Xem diễn biến chi tiết trên Web](${battleLogUrl})` : '',
    ].filter(Boolean);

    const winDesc = winLines.join('\n');
    return {
      success: true,
      status: 200,
      won: true,
      boss_id: boss.boss_id,
      boss_name: boss.name,
      pet_safe: true,
      golden_fish: {
        fish_id: goldenFishMeta.fish_id,
        fish_name: goldenFishMeta.name,
        weight_kg: sovereignWeightKg,
        is_golden: true,
      },
      scales_gained: scalesGained,
      sea_boss_scales: nextScales,
      ngu_phu_gained: nguPhuGained,
      ngu_phu: nextNguPhu,
      dropped_reset_card: droppedResetCard,
      cross_reset_card_drop: crossDrop.granted ? crossDrop.itemId : null,
      cross_reset_card_capped: Boolean(crossDrop.capped),
      dropped_frame: droppedFrame,
      frame_id: droppedFrame ? 'frame_hai_vuong_thuy_dieu' : null,
      total_boss_kills: nextBossKills,
      battle_id: battleRes?.battleId || '',
      battle_image_url: battleImageUrl,
      battle_log_url: battleLogUrl,
      banner_image_url: publicAssetUrl(boss.file),
      image_url: battleImageUrl,
      color: '#eab308',
      title: `${em('su_winner_trophy')} THUẦN PHỤC HẢI VƯƠNG — ${boss.name.toUpperCase()}!`,
      description: winDesc,
      message: winDesc,
    };
  });
}

/**
 * 6. POST /api/fishing/traps — Quản lý Ngư Lung Bát Quái 6h ('place' | 'claim')
 */
export async function manageFishTraps(userId, { mode } = {}, opts = {}) {
  const ctx = validateFishingContext(userId, opts, 'NGƯ LUNG BÁT QUÁI');
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, now, rng, todayKey } = ctx;

  const cleanMode = String(mode || 'place').trim().toLowerCase();
  if (!['place', 'claim'].includes(cleanMode)) {
    const desc = 'Chế độ Ngư Lung không hợp lệ (chỉ hỗ trợ `place` hoặc `claim`).';
    return {
      success: false,
      status: 400,
      error: 'INVALID_TRAP_MODE',
      title: 'NGƯ LUNG BÁT QUÁI',
      description: desc,
      message: desc,
    };
  }

  return withGlobalUserLock(cleanId, async () => {
    const { user, profile, dexRows } = await ensureUserAndFishingProfile(db, cleanId, opts);
    if (!user) {
      const desc = 'Không tìm thấy hồ sơ tu sĩ.';
      return { success: false, status: 404, error: 'USER_NOT_FOUND', title: 'NGƯ LUNG BÁT QUÁI', description: desc, message: desc };
    }

    const nowMs = now.getTime();
    const daily = normalizeDailyFishingCounters(profile, todayKey);
    const activeTraps = normalizeActiveTraps(profile.active_traps_json, nowMs);
    const rodTier = Math.max(1, Math.min(6, Math.floor(Number(profile.rod_tier || 1))));
    const rodMeta = FISHING_ROD_BY_TIER[rodTier] || FISHING_ROD_BY_TIER[1];
    const currentSeason = getCurrentQuanliSeason(now);
    const bannerUrl = publicAssetUrl(FISHING_BANNER_FILE);

    if (cleanMode === 'place') {
      if (daily.trapsUsed >= FISHING_DAILY_TRAPS) {
        const desc = `• Bạn đã dùng hết **${FISHING_DAILY_TRAPS}/${FISHING_DAILY_TRAPS}** lượt đặt Ngư Lung hôm nay (reset lúc **00:00 UTC+7**).`;
        return {
          success: false,
          status: 200,
          error: 'DAILY_TRAP_LIMIT_REACHED',
          traps_remaining: 0,
          active_traps: activeTraps,
          title: `${em('fish_trap_ngu_lung', em('su_sparkle'))} ĐÃ ĐẶT ĐỦ NGƯ LUNG HÔM NAY`,
          description: desc,
          message: desc,
        };
      }
      if (activeTraps.length >= FISHING_DAILY_TRAPS) {
        const desc = `• Hiện đang có **${activeTraps.length}/${FISHING_DAILY_TRAPS}** Ngư Lung dưới nước! Hãy thu hoạch lồng đã đủ 6h trước khi đặt tiếp.`;
        return {
          success: false,
          status: 200,
          error: 'ACTIVE_TRAPS_FULL',
          traps_remaining: Math.max(0, FISHING_DAILY_TRAPS - daily.trapsUsed),
          active_traps: activeTraps,
          title: `${em('fish_trap_ngu_lung', em('su_sparkle'))} ĐẦY Ô NGƯ LUNG ĐANG THẢ`,
          description: desc,
          message: desc,
        };
      }

      const groundId = FISHING_GROUND_BY_ID[profile.selected_ground_id] ? profile.selected_ground_id : 'ground_1';
      const groundMeta = FISHING_GROUND_BY_ID[groundId];
      const readyMs = nowMs + FISHING_TRAP_DURATION_MS;
      const newTrap = {
        trap_id: `trap_${nowMs}_${activeTraps.length + 1}`,
        trap_index: activeTraps.length + 1,
        ground_id: groundId,
        ground_name: groundMeta.name,
        season_id: currentSeason.season_id,
        started_at: now.toISOString(),
        ready_at: new Date(readyMs).toISOString(),
        started_at_ms: nowMs,
        ready_at_ms: readyMs,
      };
      const nextTraps = [...activeTraps, newTrap];
      const nextTrapsUsed = daily.trapsUsed + 1;

      await updateFishingProfileRow(db, cleanId, {
        casts_date: todayKey,
        casts_used: daily.castsUsed,
        traps_used: nextTrapsUsed,
        huyet_long_bought_today: daily.huyetLongBoughtToday,
        active_traps_json: nextTraps,
      });

      const desc = [
        `• ${em('fish_trap_ngu_lung', em('su_sparkle'))} Đã thả **Ngư Lung Bát Quái #${newTrap.trap_index}** xuống **${groundMeta.name}**!`,
        `\u00A0\u00A0↳ Thời gian ủ mồi: **6 giờ** *(thu hoạch được 2–4 Linh Ngư tự động)*`,
        `\u00A0\u00A0↳ Lượt đặt Ngư Lung còn lại hôm nay: **${Math.max(0, FISHING_DAILY_TRAPS - nextTrapsUsed)}/${FISHING_DAILY_TRAPS}**`,
      ].join('\n');

      return {
        success: true,
        status: 200,
        mode: 'place',
        traps_remaining: Math.max(0, FISHING_DAILY_TRAPS - nextTrapsUsed),
        traps_used: nextTrapsUsed,
        active_traps: normalizeActiveTraps(nextTraps, nowMs),
        banner_image_url: bannerUrl,
        image_url: bannerUrl,
        title: `${em('fish_trap_ngu_lung', em('su_sparkle'))} ĐẶT NGƯ LUNG THÀNH CÔNG`,
        description: desc,
        message: desc,
      };
    }

    // mode === 'claim'
    const readyTraps = activeTraps.filter((t) => nowMs >= t.ready_at_ms);
    const pendingTraps = activeTraps.filter((t) => nowMs < t.ready_at_ms);
    if (readyTraps.length === 0) {
      const waitHint = pendingTraps.length > 0
        ? `Lồng gần nhất còn **${formatDurationShortVi(pendingTraps[0].remaining_ms)}** nữa mới đầy cá.`
        : 'Bạn chưa thả chiếc Ngư Lung nào dưới nước.';
      const desc = `• ${waitHint}`;
      return {
        success: false,
        status: 200,
        error: 'NO_READY_TRAPS',
        active_traps: pendingTraps,
        title: `${em('fish_trap_ngu_lung', em('su_sparkle'))} CHƯA CÓ NGƯ LUNG ĐỦ 6 GIỜ`,
        description: desc,
        message: desc,
      };
    }

    const bag = normalizeFishBag(profile.fish_bag_json);
    const wishTrapMultipliers = await getActiveWishMultipliers(cleanId, { now, supabase: db }).catch(() => null);
    const wishTrapRareBonusPct = Number(wishTrapMultipliers?.fishingRareBonusPct || 0);
    const caughtList = [];
    let nextTotalCatches = Math.max(0, Math.floor(Number(profile.total_catches || 0)));
    let nextBestWeightKg = Number(profile.best_weight_kg || 0);
    const workingDex = [...dexRows];

    for (const trap of readyTraps) {
      const fishCount = 2 + Math.floor(rng() * 3); // 2..4 con mỗi lồng 6h
      for (let i = 0; i < fishCount; i += 1) {
        const rolled = rollFishFromGroundAndSeason({
          groundId: trap.ground_id,
          seasonId: trap.season_id || currentSeason.season_id,
          rodMeta,
          baitMeta: FISHING_BAIT_BY_ID.bait_linh_thao,
          goldenHour: false,
          wishRareBonusPct: wishTrapRareBonusPct,
          rng,
        });
        const isGolden = rng() < 0.04;
        const wKg = Number((rolled.baseWeightKg * (isGolden ? 1.25 : 1.0)).toFixed(2));
        addFishToNormalizedBag(bag, rolled.fish.fish_id, wKg, isGolden, 1);
        nextTotalCatches += 1;
        nextBestWeightKg = Number(Math.max(nextBestWeightKg, wKg).toFixed(2));

        const dexRec = await recordCaughtFishDexAndServerRecord(db, {
          cleanId,
          username: user.username,
          fishId: rolled.fish.fish_id,
          weightKg: wKg,
          isGolden,
          now,
          existingDexRows: workingDex,
        });
        const idxInDex = workingDex.findIndex((d) => String(d?.fish_id) === rolled.fish.fish_id);
        if (idxInDex >= 0) workingDex[idxInDex] = dexRec.dexEntry;
        else workingDex.push(dexRec.dexEntry);

        caughtList.push({
          fish_id: rolled.fish.fish_id,
          fish_name: rolled.fish.name,
          rarity: rolled.fish.rarity,
          weight_kg: wKg,
          is_golden: isGolden,
        });
      }
    }

    const reindexedPending = pendingTraps.map((t, idx) => ({ ...t, trap_index: idx + 1 }));
    await updateFishingProfileRow(db, cleanId, {
      fish_bag_json: serializeFishBag(bag),
      active_traps_json: reindexedPending,
      total_catches: nextTotalCatches,
      best_weight_kg: nextBestWeightKg,
    });

    const claimLines = [
      `• ${em('fish_trap_ngu_lung', em('su_sparkle'))} Đã kéo **${readyTraps.length} Ngư Lung** thu về **${caughtList.length} Linh Ngư**:`,
      ...caughtList.map(
        (c) => `\u00A0\u00A0↳ ${em(c.fish_id, em('su_sparkle'))} **${c.fish_name}** *(${c.rarity} • ${c.weight_kg.toFixed(2)} kg${c.is_golden ? ' • Hoàng Kim' : ''})*`,
      ),
    ];
    const claimDesc = claimLines.join('\n');

    return {
      success: true,
      status: 200,
      mode: 'claim',
      claimed_traps: readyTraps.length,
      caught_fish: caughtList,
      active_traps: reindexedPending,
      total_catches: nextTotalCatches,
      best_weight_kg: nextBestWeightKg,
      banner_image_url: bannerUrl,
      image_url: bannerUrl,
      title: `${em('fish_trap_ngu_lung', em('su_sparkle'))} THU HOẠCH NGƯ LUNG BỘI THU!`,
      description: claimDesc,
      message: claimDesc,
    };
  });
}

/**
 * 7. POST /api/fishing/sell — Bán Cá tại Chợ Linh Ngư
 * CRITICAL ANTI-INFLATION: Nhân applyAllSourceLtBonus TRƯỚC, sau đó kẹp cứng 800 LT/ngày POST-BUFF HARD CAP!
 * Giá trị vượt trần tự động quy đổi sang Ngư Phù (ngu_phu). Bảo toàn cá đang trưng bày trong Bể Thủy Cung.
 */
export async function sellFishMarket(userId, { fishId, sellAll = false, qty = null } = {}, opts = {}) {
  const ctx = validateFishingContext(userId, opts, 'CHỢ LINH NGƯ TIÊN HỒ');
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, now, todayKey } = ctx;

  let requestedQty = null;
  if (!sellAll && qty !== null && qty !== undefined && String(qty).trim() !== '') {
    requestedQty = parsePositiveSafeInt(qty, { min: 1, max: 100000 });
    if (requestedQty === null) {
      const desc = 'Số lượng cá cần bán phải là số nguyên dương hợp lệ.';
      return {
        success: false,
        status: 400,
        error: 'INVALID_QUANTITY',
        title: 'CHỢ LINH NGƯ TIÊN HỒ',
        description: desc,
        message: desc,
      };
    }
  }

  return withGlobalUserLock(cleanId, async () => {
    const { user, profile } = await ensureUserAndFishingProfile(db, cleanId, opts);
    if (!user) {
      const desc = 'Không tìm thấy hồ sơ tu sĩ.';
      return { success: false, status: 404, error: 'USER_NOT_FOUND', title: 'CHỢ LINH NGƯ TIÊN HỒ', description: desc, message: desc };
    }

    const bag = normalizeFishBag(profile.fish_bag_json);
    const reservedSet = getAquariumReservedFishSet(profile.aquarium_slots_json);
    const daily = normalizeDailyFishingCounters(profile, todayKey);
    const marketLtToday = daily.marketLtToday;

    const toSellPlan = [];
    if (sellAll) {
      for (const [fid, info] of Object.entries(bag)) {
        const reserved = reservedSet.has(fid) ? 1 : 0;
        const sellable = Math.max(0, info.qty - reserved);
        if (sellable > 0) {
          toSellPlan.push({ fishId: fid, count: sellable });
        }
      }
    } else {
      const sellableIds = Object.entries(bag)
        .filter(([fid, info]) => (info?.qty || 0) - (reservedSet.has(fid) ? 1 : 0) > 0)
        .map(([fid]) => fid);
      const ownedIds = Object.entries(bag)
        .filter(([, info]) => (info?.qty || 0) > 0)
        .map(([fid]) => fid);
      const cleanFishId = resolveFishInput(fishId, sellableIds) || resolveFishInput(fishId, ownedIds) || '';
      if (!cleanFishId || !FISH_BY_ID[cleanFishId]) {
        const desc = 'Vui lòng chọn loài cá hợp lệ cần bán (mã `fish_id` hoặc tên cá tiếng Việt) hoặc chọn Bán Tất Cả.';
        return {
          success: false,
          status: 400,
          error: 'INVALID_FISH_ID',
          title: 'CHỢ LINH NGƯ TIÊN HỒ',
          description: desc,
          message: desc,
        };
      }
      const owned = bag[cleanFishId]?.qty || 0;
      const reserved = reservedSet.has(cleanFishId) ? 1 : 0;
      const sellable = Math.max(0, owned - reserved);
      if (sellable <= 0) {
        const msg = owned > 0 && reserved > 0
          ? `Cá **${FISH_BY_ID[cleanFishId].name}** duy nhất của bạn đang bơi trong **Bể Thủy Cung** (được khóa bảo vệ)! Hãy gỡ khỏi Bể Thủy Cung nếu thực sự muốn bán.`
          : `Bạn không có **${FISH_BY_ID[cleanFishId].name}** nào trong giỏ để bán.`;
        const desc = `• ${msg}`;
        return {
          success: false,
          status: 200,
          error: 'NO_SELLABLE_FISH',
          title: 'KHÔNG CÓ CÁ ĐỂ BÁN',
          description: desc,
          message: desc,
        };
      }
      const sellCnt = requestedQty !== null ? Math.min(sellable, requestedQty) : 1;
      toSellPlan.push({ fishId: cleanFishId, count: sellCnt });
    }

    if (toSellPlan.length === 0) {
      const desc = '• Bạn chưa có cá dư ngoài Bể Thủy Cung để bán tại Chợ Cá!';
      return {
        success: false,
        status: 200,
        error: 'NO_SELLABLE_FISH',
        title: 'GIỎ CÁ TRỐNG',
        description: desc,
        message: desc,
      };
    }

    let rawBaseLt = 0;
    let rawEquivalentNguPhu = 0;
    let totalSoldCount = 0;
    const soldDetails = [];

    for (const item of toSellPlan) {
      const meta = FISH_BY_ID[item.fishId];
      const rem = removeFishFromNormalizedBag(bag, item.fishId, item.count, { preferNormalFirst: true });
      if (rem.removed <= 0) continue;
      const goldenMult = FISH_RARITY_META[meta.rarity_key]?.golden_mult || 2.0;
      const ltFromNormal = rem.normalRemoved * meta.base_lt;
      const ltFromGolden = Math.round(rem.goldenRemoved * meta.base_lt * goldenMult);
      const npFromNormal = rem.normalRemoved * meta.base_ngu_phu;
      const npFromGolden = Math.round(rem.goldenRemoved * meta.base_ngu_phu * goldenMult);
      rawBaseLt += ltFromNormal + ltFromGolden;
      rawEquivalentNguPhu += npFromNormal + npFromGolden;
      totalSoldCount += rem.removed;
      soldDetails.push({
        fish_id: item.fishId,
        fish_name: meta.name,
        qty: rem.removed,
        golden_qty: rem.goldenRemoved,
      });
    }

    // 1. Nhân buff %LT toàn nguồn TRƯỚC
    const ltBonusRes = await computeEffectiveAllSourceLt(cleanId, rawBaseLt, db);
    const boostedLt = Math.max(0, Math.round(Number(ltBonusRes.finalLt || rawBaseLt)));

    // 2. Kẹp cứng trần 800 LT/ngày SAU BUFF (Post-Buff Hard Cap)
    const allowedLt = Math.max(0, Math.min(FISHING_MARKET_DAILY_LT_HARD_CAP - marketLtToday, boostedLt));
    const excessLt = Math.max(0, boostedLt - allowedLt);

    // 3. Cá vượt trần 800 LT/ngày tự động quy đổi sang Ngư Phù theo mốc base_ngu_phu
    let gainedNguPhu = 0;
    if (excessLt > 0 && boostedLt > 0) {
      const excessRatio = excessLt / boostedLt;
      gainedNguPhu = Math.max(
        1,
        Math.round(rawEquivalentNguPhu * excessRatio * (1 + (ltBonusRes.bonusPct || 0) / 100)),
      );
    }

    let newLtBalance = Number(user.linh_thach || 0);
    if (allowedLt > 0) {
      const creditRes = await adjustUserLinhThachAtomic(cleanId, allowedLt, { client: db });
      if (!creditRes.ok) {
        throw new Error(`Fishing market credit LT failed: ${creditRes.error || 'UNKNOWN'}`);
      }
      newLtBalance = Number(creditRes.newBalance ?? (newLtBalance + allowedLt));
    }

    const nextMarketLtToday = marketLtToday + allowedLt;
    const nextNguPhu = Math.max(0, Math.floor(Number(profile.ngu_phu || 0))) + gainedNguPhu;

    try {
      await updateFishingProfileRow(db, cleanId, {
        fish_bag_json: serializeFishBag(bag),
        market_lt_date: todayKey,
        market_lt_today: nextMarketLtToday,
        ngu_phu: nextNguPhu,
      });
    } catch (persistErr) {
      if (allowedLt > 0) {
        await adjustUserLinhThachAtomic(cleanId, -allowedLt, { client: db }).catch(() => {});
      }
      throw persistErr;
    }

    const bannerUrl = publicAssetUrl(FISHING_BANNER_FILE);
    const sellLines = [
      `• **Đã Bán Thành Công:** **${totalSoldCount}** con Linh Ngư *(cá trong Bể Thủy Cung được giữ an toàn)*`,
      `• **Doanh Thu Thu Về:**`,
      allowedLt > 0
        ? `\u00A0\u00A0↳ Linh Thạch thực nhận: **+${allowedLt.toLocaleString('vi-VN')}** ${em('su_linhthach')}${ltBonusRes.bonusPct > 0 ? ` *(đã gồm +${ltBonusRes.bonusPct}% Buff Thiện Cảm)*` : ''}`
        : `\u00A0\u00A0↳ Linh Thạch hôm nay đã chạm trần cứng **${FISHING_MARKET_DAILY_LT_HARD_CAP.toLocaleString('vi-VN')} LT/ngày**`,
      gainedNguPhu > 0
        ? `\u00A0\u00A0↳ Quy đổi phần vượt trần (**${excessLt.toLocaleString('vi-VN')} LT**): **+${gainedNguPhu.toLocaleString('vi-VN')}** ${em('fish_token_ngu_phu', em('su_sparkle'))} **Ngư Phù** *(Tổng: ${nextNguPhu.toLocaleString('vi-VN')})*`
        : '',
      `\u00A0\u00A0↳ Hạn mức Chợ Cá hôm nay: **${nextMarketLtToday.toLocaleString('vi-VN')}/${FISHING_MARKET_DAILY_LT_HARD_CAP.toLocaleString('vi-VN')} LT**`,
    ].filter(Boolean);

    const sellDesc = sellLines.join('\n');
    return {
      success: true,
      status: 200,
      sold_count: totalSoldCount,
      sold_items: soldDetails,
      raw_base_lt: rawBaseLt,
      boosted_lt: boostedLt,
      lt_gained: allowedLt,
      excess_lt_converted: excessLt,
      ngu_phu_gained: gainedNguPhu,
      ngu_phu: nextNguPhu,
      market_lt_today: nextMarketLtToday,
      market_lt_cap: FISHING_MARKET_DAILY_LT_HARD_CAP,
      linh_thach: newLtBalance,
      banner_image_url: bannerUrl,
      image_url: bannerUrl,
      title: `${em('fish_token_ngu_phu', em('su_linhthach'))} CHỢ LINH NGƯ — GIAO DỊCH HOÀN TẤT`,
      description: sellDesc,
      message: sellDesc,
    };
  });
}

/**
 * 8. POST /api/fishing/shop — Ngư Cụ Các (Nâng Cần Bậc 2..6 hoặc Đổi Mồi Câu)
 */
export async function fishingShopAction(userId, { action, targetId, qty = 1, paymentMethod = null } = {}, opts = {}) {
  const ctx = validateFishingContext(userId, opts, 'NGƯ CỤ CÁC TIÊN HỒ');
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, now, todayKey } = ctx;

  const cleanAction = String(action || '').trim().toLowerCase();
  const cleanTarget = String(targetId || '').trim().toLowerCase();
  const isRodUpgrade = cleanAction === 'upgrade_rod' || cleanTarget.startsWith('rod_');

  return withGlobalUserLock(cleanId, async () => {
    const { user, profile, baitCounts } = await ensureUserAndFishingProfile(db, cleanId, opts);
    if (!user) {
      const desc = 'Không tìm thấy hồ sơ tu sĩ.';
      return { success: false, status: 404, error: 'USER_NOT_FOUND', title: 'NGƯ CỤ CÁC TIÊN HỒ', description: desc, message: desc };
    }

    const daily = normalizeDailyFishingCounters(profile, todayKey);
    const currentRodTier = Math.max(1, Math.min(6, Math.floor(Number(profile.rod_tier || 1))));
    const curNguPhu = Math.max(0, Math.floor(Number(profile.ngu_phu || 0)));
    const curScales = Math.max(0, Math.floor(Number(profile.sea_boss_scales || 0)));

    if (isRodUpgrade) {
      if (currentRodTier >= 6) {
        const desc = '• Bạn đã sở hữu **Bậc 6/6 — Hỗn Độn Thần Điếu** tối thượng!';
        return {
          success: false,
          status: 200,
          error: 'MAX_ROD_TIER_REACHED',
          title: 'ĐÃ ĐẠT CẦN CÂU TỐI THƯỢNG',
          description: desc,
          message: desc,
        };
      }
      const desiredRod = cleanTarget
        ? FISHING_ROD_BY_ID[cleanTarget]
        : FISHING_ROD_BY_TIER[currentRodTier + 1];
      if (!desiredRod) {
        const desc = `Mã cần câu \`${targetId}\` không hợp lệ.`;
        return {
          success: false,
          status: 400,
          error: 'INVALID_ROD_ID',
          title: 'NGƯ CỤ CÁC',
          description: desc,
          message: desc,
        };
      }
      if (desiredRod.tier <= currentRodTier) {
        const desc = `• Cần câu hiện tại của bạn đã ở **Bậc ${currentRodTier}**!`;
        return {
          success: false,
          status: 200,
          error: 'ROD_ALREADY_OWNED',
          title: 'ĐÃ SỞ HỮU CẦN CÂU NÀY',
          description: desc,
          message: desc,
        };
      }
      if (desiredRod.tier !== currentRodTier + 1) {
        const nextStepRod = FISHING_ROD_BY_TIER[currentRodTier + 1];
        const desc = `• Vui lòng nâng cấp lên **Bậc ${currentRodTier + 1} — ${nextStepRod?.name}** trước khi rèn **${desiredRod.name}**!`;
        return {
          success: false,
          status: 200,
          error: 'MUST_UPGRADE_SEQUENTIALLY',
          title: 'CẦN NÂNG CẤP TUẦN TỰ',
          description: desc,
          message: desc,
        };
      }

      if (curNguPhu < desiredRod.cost_ngu_phu) {
        const desc = `• Rèn **${desiredRod.name}** cần **${desiredRod.cost_ngu_phu.toLocaleString('vi-VN')} Ngư Phù** *(hiện có: ${curNguPhu.toLocaleString('vi-VN')})*.`;
        return {
          success: false,
          status: 200,
          error: 'INSUFFICIENT_NGU_PHU',
          title: `${uiEm('ui_cross')} KHÔNG ĐỦ NGƯ PHÙ`,
          description: desc,
          message: desc,
        };
      }
      if (curScales < desiredRod.cost_boss_scales) {
        const desc = `• Rèn thần khí **${desiredRod.name}** cần **${desiredRod.cost_boss_scales}× Vảy Hải Vương** *(hiện có: ${curScales})*! Hãy săn Thủy Quái Hải Vương để thu thập thêm.`;
        return {
          success: false,
          status: 200,
          error: 'INSUFFICIENT_SEA_BOSS_SCALES',
          title: `${uiEm('ui_cross')} THIẾU VẢY HẢI VƯƠNG`,
          description: desc,
          message: desc,
        };
      }

      const nextNguPhu = curNguPhu - desiredRod.cost_ngu_phu;
      const nextScales = curScales - desiredRod.cost_boss_scales;
      await updateFishingProfileRow(db, cleanId, {
        rod_tier: desiredRod.tier,
        ngu_phu: nextNguPhu,
        sea_boss_scales: nextScales,
      });

      const rodImg = publicAssetUrl(desiredRod.file);
      const upgDesc = [
        `• ${em(desiredRod.emoji_key, em('su_sparkle'))} Chúc mừng! Đã rèn thành công **Bậc ${desiredRod.tier}/6 — ${desiredRod.name}**!`,
        `\u00A0\u00A0↳ Chỉ số mới: **+${desiredRod.weight_bonus_pct}% Cân Nặng • +${desiredRod.rare_bonus_pct}% Cá Hiếm • +${desiredRod.boss_power_bonus_pct}% Lực Đấu Hải Vương**`,
        `\u00A0\u00A0↳ Còn lại: **${nextNguPhu.toLocaleString('vi-VN')} Ngư Phù** • **${nextScales} Vảy Hải Vương**`,
      ].join('\n');

      return {
        success: true,
        status: 200,
        action: 'upgrade_rod',
        rod_tier: desiredRod.tier,
        rod_id: desiredRod.rod_id,
        rod_name: desiredRod.name,
        ngu_phu: nextNguPhu,
        sea_boss_scales: nextScales,
        banner_image_url: publicAssetUrl(FISHING_BANNER_FILE),
        image_url: rodImg,
        title: `${em(desiredRod.emoji_key, em('su_winner_trophy'))} ĐỘT PHÁ THẦN ĐIẾU — ${desiredRod.name.toUpperCase()}!`,
        description: upgDesc,
        message: upgDesc,
      };
    }

    // Đổi Mồi Câu (cả 3 mồi đặc biệt đều hỗ trợ farm_essence hoặc ngu_phu; bait_huyet_long tối đa 2/ngày dùng chung /exchange)
    const normBaitId = normalizeBaitId(cleanTarget);
    const bait = FISHING_BAIT_BY_ID[normBaitId];
    if (!bait) {
      const desc = 'Vật phẩm cần đổi tại Ngư Cụ Các không hợp lệ.';
      return {
        success: false,
        status: 400,
        error: 'INVALID_SHOP_TARGET',
        title: 'NGƯ CỤ CÁC',
        description: desc,
        message: desc,
      };
    }
    if (bait.is_free) {
      const desc = '• **Mồi Trùn Linh Thảo** được cấp miễn phí sẵn mỗi ngày, không cần mua!';
      return {
        success: false,
        status: 200,
        error: 'BAIT_IS_FREE_DAILY',
        title: 'MỒI MIỄN PHÍ HẰNG NGÀY',
        description: desc,
        message: desc,
      };
    }

    const buyQty = parsePositiveSafeInt(qty, { min: 1, max: 100 });
    if (buyQty === null) {
      const desc = 'Số lượng mồi cần đổi phải là số nguyên dương hợp lệ (1–100).';
      return {
        success: false,
        status: 400,
        error: 'INVALID_QUANTITY',
        title: 'NGƯ CỤ CÁC',
        description: desc,
        message: desc,
      };
    }

    if (bait.bait_id === 'bait_huyet_long' && daily.huyetLongBoughtToday + buyQty > bait.daily_buy_limit) {
      const leftToday = Math.max(0, bait.daily_buy_limit - daily.huyetLongBoughtToday);
      const desc = `• **${bait.name}** giới hạn đổi tối đa **${bait.daily_buy_limit} viên/ngày** *(hôm nay còn đổi được: ${leftToday} viên)*.`;
      return {
        success: false,
        status: 200,
        error: 'DAILY_BAIT_LIMIT_REACHED',
        huyet_long_remaining_today: leftToday,
        title: `${uiEm('ui_warn')} ĐẠT GIỚI HẠN MỒI HUYẾT LONG TRONG NGÀY`,
        description: desc,
        message: desc,
      };
    }

    const rawPayMethod = String(paymentMethod || '').trim().toLowerCase();
    const userEssence = Math.max(0, Math.floor(Number(user.farm_essence || 0)));
    let useEssence = false;

    if (Number(bait.cost_farm_essence || 0) > 0) {
      if (rawPayMethod === 'essence' || rawPayMethod === 'farm_essence' || cleanAction === 'buy_bait_essence') {
        useEssence = true;
      } else if (rawPayMethod === 'ngu_phu' || cleanAction === 'buy_bait_ngu_phu') {
        useEssence = false;
      } else {
        // Tự động ưu tiên tiền tệ người chơi đang đủ (ưu tiên Ngư Phù nếu đủ, nếu thiếu Ngư Phù mà đủ Linh Quả thì dùng Linh Quả)
        const totalNp = bait.cost_ngu_phu * buyQty;
        const totalEss = bait.cost_farm_essence * buyQty;
        useEssence = curNguPhu < totalNp && userEssence >= totalEss;
      }
    }

    let nextNguPhu = curNguPhu;
    let nextEssence = userEssence;
    let totalEssCost = 0;
    let spentText = '';

    if (useEssence) {
      totalEssCost = bait.cost_farm_essence * buyQty;
      if (userEssence < totalEssCost) {
        const desc = `• Đổi **${buyQty}× ${bait.name}** cần **${totalEssCost.toLocaleString('vi-VN')} Linh Quả** *(hiện có: ${userEssence.toLocaleString('vi-VN')})*.`;
        return {
          success: false,
          status: 200,
          error: 'INSUFFICIENT_FARM_ESSENCE',
          title: `${uiEm('ui_cross')} KHÔNG ĐỦ LINH QUẢ`,
          description: desc,
          message: desc,
        };
      }
      const essDebit = await adjustUserFarmEssenceAtomic(cleanId, -totalEssCost, { client: db });
      if (!essDebit?.ok) {
        const desc = `• Đổi **${buyQty}× ${bait.name}** cần **${totalEssCost.toLocaleString('vi-VN')} Linh Quả** *(hiện có: ${Number(essDebit?.newBalance ?? userEssence).toLocaleString('vi-VN')})*.`;
        return {
          success: false,
          status: 200,
          error: 'INSUFFICIENT_FARM_ESSENCE',
          title: `${uiEm('ui_cross')} KHÔNG ĐỦ LINH QUẢ`,
          description: desc,
          message: desc,
        };
      }
      nextEssence = Number(essDebit.newBalance ?? Math.max(0, userEssence - totalEssCost));
      spentText = `-${totalEssCost.toLocaleString('vi-VN')} Linh Quả`;
    } else {
      const totalNpCost = bait.cost_ngu_phu * buyQty;
      if (curNguPhu < totalNpCost) {
        const desc = `• Đổi **${buyQty}× ${bait.name}** cần **${totalNpCost.toLocaleString('vi-VN')} Ngư Phù** *(hiện có: ${curNguPhu.toLocaleString('vi-VN')})*.`;
        return {
          success: false,
          status: 200,
          error: 'INSUFFICIENT_NGU_PHU',
          title: `${uiEm('ui_cross')} KHÔNG ĐỦ NGƯ PHÙ`,
          description: desc,
          message: desc,
        };
      }
      nextNguPhu = curNguPhu - totalNpCost;
      spentText = `-${totalNpCost.toLocaleString('vi-VN')} Ngư Phù`;
    }

    const nextHuyetLongToday = bait.bait_id === 'bait_huyet_long'
      ? daily.huyetLongBoughtToday + buyQty
      : daily.huyetLongBoughtToday;

    const prevSelectedBaitId = profile.selected_bait_id || 'bait_linh_thao';
    try {
      await updateFishingProfileRow(db, cleanId, {
        ngu_phu: nextNguPhu,
        selected_bait_id: bait.bait_id,
        casts_date: todayKey,
        casts_used: daily.castsUsed,
        traps_used: daily.trapsUsed,
        huyet_long_bought_today: nextHuyetLongToday,
      });
    } catch (profErr) {
      if (useEssence && totalEssCost > 0) {
        try {
          await adjustUserFarmEssenceAtomic(cleanId, totalEssCost, { client: db });
        } catch {}
      }
      throw profErr;
    }

    const invGrant = await adjustInventoryQtyAtomic(cleanId, bait.bait_id, 'consumable', buyQty, 999, { client: db });
    if (!invGrant.ok) {
      try {
        await updateFishingProfileRow(db, cleanId, {
          ngu_phu: curNguPhu,
          selected_bait_id: prevSelectedBaitId,
          casts_date: todayKey,
          casts_used: daily.castsUsed,
          traps_used: daily.trapsUsed,
          huyet_long_bought_today: daily.huyetLongBoughtToday,
        });
      } catch {}
      if (useEssence && totalEssCost > 0) {
        try {
          await adjustUserFarmEssenceAtomic(cleanId, totalEssCost, { client: db });
        } catch {}
      }
      const desc = `• Không thể thêm mồi vào túi (${invGrant.error || 'UNKNOWN'}).`;
      return {
        success: false,
        status: 200,
        error: invGrant.error || 'INVENTORY_GRANT_FAILED',
        title: 'NGƯ CỤ CÁC',
        description: desc,
        message: desc,
      };
    }
    invalidateInventoryCache(cleanId);

    const newOwnedBait = Number(invGrant.newQty ?? ((baitCounts[bait.bait_id] || 0) + buyQty));
    const baitDesc = [
      `• ${em(bait.emoji_key, em('su_sparkle'))} Đã đổi & lắp sẵn **+${buyQty}× ${bait.name}** *(${spentText})*!`,
      `\u00A0\u00A0↳ Tồn kho hiện tại: **${newOwnedBait} viên** • Ngư Phù còn: **${nextNguPhu.toLocaleString('vi-VN')}**`,
    ].join('\n');

    return {
      success: true,
      status: 200,
      action: 'buy_bait',
      bait_id: bait.bait_id,
      bait_name: bait.name,
      qty_bought: buyQty,
      bait_owned: newOwnedBait,
      payment_currency: useEssence ? 'farm_essence' : 'ngu_phu',
      ngu_phu: nextNguPhu,
      farm_essence: nextEssence,
      huyet_long_bought_today: nextHuyetLongToday,
      banner_image_url: publicAssetUrl(FISHING_BANNER_FILE),
      image_url: publicAssetUrl(bait.file),
      title: `${em(bait.emoji_key, em('su_sparkle'))} NGƯ CỤ CÁC — ĐỔI MỒI THÀNH CÔNG`,
      description: baitDesc,
      message: baitDesc,
    };
  });
}

/**
 * 9. POST /api/fishing/cook — Tiên Trù Chế Biến 5 Món Ăn Từ Cá
 */
export async function cookTienTruDish(userId, { dishId } = {}, opts = {}) {
  const ctx = validateFishingContext(userId, opts, 'TIÊN TRÙ LINH THIỆN');
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db } = ctx;

  const cleanDishId = String(dishId || '').trim();
  const dish = TIEN_TRU_DISH_BY_ID[cleanDishId];
  if (!dish) {
    const desc = `Mã món ăn \`${dishId}\` không tồn tại trong thực đơn Tiên Trù.`;
    return {
      success: false,
      status: 400,
      error: 'INVALID_DISH_ID',
      title: 'TIÊN TRÙ LINH THIỆN',
      description: desc,
      message: desc,
    };
  }

  return withGlobalUserLock(cleanId, async () => {
    const { user, profile } = await ensureUserAndFishingProfile(db, cleanId, opts);
    if (!user) {
      const desc = 'Không tìm thấy hồ sơ tu sĩ.';
      return { success: false, status: 404, error: 'USER_NOT_FOUND', title: 'TIÊN TRÙ LINH THIỆN', description: desc, message: desc };
    }

    const bag = normalizeFishBag(profile.fish_bag_json);
    const reservedSet = getAquariumReservedFishSet(profile.aquarium_slots_json);
    const recipe = dish.recipe || {};
    const costNguPhu = Math.max(0, Math.floor(Number(recipe.cost_ngu_phu || 0)));
    const curNguPhu = Math.max(0, Math.floor(Number(profile.ngu_phu || 0)));

    if (curNguPhu < costNguPhu) {
      const desc = `• Chế biến **${dish.name}** cần **${costNguPhu} Ngư Phù** *(hiện có: ${curNguPhu})*.\n• Công thức: **${recipe.label}**.`;
      return {
        success: false,
        status: 200,
        error: 'INSUFFICIENT_NGU_PHU',
        title: `${uiEm('ui_cross')} THIẾU GIA VỊ NGƯ PHÙ`,
        description: desc,
        message: desc,
      };
    }

    const availMap = {};
    for (const [fid, info] of Object.entries(bag)) {
      const reserved = reservedSet.has(fid) ? 1 : 0;
      const avail = Math.max(0, info.qty - reserved);
      if (avail > 0) availMap[fid] = avail;
    }

    const consumePlan = [];
    for (const spec of recipe.specific_fish || []) {
      const needQty = Math.max(1, Math.floor(Number(spec.qty || 1)));
      const haveQty = availMap[spec.fish_id] || 0;
      if (haveQty < needQty) {
        const reqFishName = FISH_BY_ID[spec.fish_id]?.name || spec.fish_id;
        const desc = `• Món **${dish.name}** yêu cầu **${needQty}× ${reqFishName}** ngoài Bể Thủy Cung *(hiện có sẵn: ${haveQty})*.\n• Công thức: **${recipe.label}**.`;
        return {
          success: false,
          status: 200,
          error: 'INSUFFICIENT_FISH_INGREDIENT',
          title: `${uiEm('ui_cross')} THIẾU NGUYÊN LIỆU CÁ ĐẶC SẢN`,
          description: desc,
          message: desc,
        };
      }
      availMap[spec.fish_id] -= needQty;
      consumePlan.push({ fish_id: spec.fish_id, qty: needQty });
    }

    let remainingAny = Math.max(0, Math.floor(Number(recipe.any_fish_count || 0)));
    if (remainingAny > 0) {
      const minOrder = FISH_RARITY_META[recipe.min_rarity_key]?.weight_order || 1;
      const eligibleSpecies = Object.keys(availMap)
        .filter((fid) => {
          if ((availMap[fid] || 0) <= 0) return false;
          const fOrder = FISH_RARITY_META[FISH_BY_ID[fid]?.rarity_key]?.weight_order || 1;
          return fOrder >= minOrder;
        })
        .sort((a, b) => {
          const fa = FISH_BY_ID[a];
          const fb = FISH_BY_ID[b];
          const oa = FISH_RARITY_META[fa?.rarity_key]?.weight_order || 1;
          const ob = FISH_RARITY_META[fb?.rarity_key]?.weight_order || 1;
          return (oa - ob) || ((fa?.base_lt || 0) - (fb?.base_lt || 0));
        });

      for (const fid of eligibleSpecies) {
        if (remainingAny <= 0) break;
        const take = Math.min(availMap[fid], remainingAny);
        if (take > 0) {
          availMap[fid] -= take;
          remainingAny -= take;
          const existing = consumePlan.find((c) => c.fish_id === fid);
          if (existing) existing.qty += take;
          else consumePlan.push({ fish_id: fid, qty: take });
        }
      }

      if (remainingAny > 0) {
        const minLabel = FISH_RARITY_META[recipe.min_rarity_key]?.label || 'Phàm Phẩm';
        const desc = `• Chế biến **${dish.name}** cần **${recipe.label}** *(còn thiếu ${remainingAny} con bậc ${minLabel} trở lên ngoài Bể Thủy Cung)*.`;
        return {
          success: false,
          status: 200,
          error: 'INSUFFICIENT_FISH_INGREDIENT',
          title: `${uiEm('ui_cross')} CHƯA ĐỦ CÁ NGUYÊN LIỆU`,
          description: desc,
          message: desc,
        };
      }
    }

    // Cấp vật phẩm vào túi trước (nếu túi đầy max_stack sẽ dừng ngay mà chưa mất cá!)
    const grantRes = await adjustInventoryQtyAtomic(
      cleanId,
      dish.item_id,
      'consumable',
      1,
      dish.max_stack || 20,
      { client: db },
    );
    if (!grantRes.ok) {
      const stackMsg = grantRes.error === 'EXCEEDS_MAX_STACK'
        ? `Túi đồ của bạn đã đầy tối đa **${dish.max_stack || 20}× ${dish.name}**! Hãy dùng bớt qua \`/use\` trước khi nấu thêm.`
        : `Không thể thêm món ăn vào túi (${grantRes.error || 'UNKNOWN'}).`;
      const desc = `• ${stackMsg}`;
      return {
        success: false,
        status: 200,
        error: grantRes.error || 'COOK_GRANT_FAILED',
        title: `${uiEm('ui_warn')} KHÔNG THỂ CHẾ BIẾN`,
        description: desc,
        message: desc,
      };
    }

    for (const item of consumePlan) {
      removeFishFromNormalizedBag(bag, item.fish_id, item.qty, { preferNormalFirst: true });
    }
    const nextNguPhu = curNguPhu - costNguPhu;

    try {
      await updateFishingProfileRow(db, cleanId, {
        fish_bag_json: serializeFishBag(bag),
        ngu_phu: nextNguPhu,
      });
    } catch (persistErr) {
      await adjustInventoryQtyAtomic(cleanId, dish.item_id, 'consumable', -1, null, { client: db }).catch(() => {});
      throw persistErr;
    }

    invalidateInventoryCache(cleanId);

    const consumedSummary = consumePlan
      .map((c) => `${c.qty}× ${FISH_BY_ID[c.fish_id]?.name || c.fish_id}`)
      .join(', ');
    const dishImg = publicAssetUrl(dish.file);
    const cookLines = [
      `• ${em(dish.emoji_key, em('su_sparkle'))} Xuất lò thành công **1× ${dish.name}** *(Đang có trong túi: ${grantRes.newQty})*!`,
      `\u00A0\u00A0↳ Nguyên liệu đã dùng: **${consumedSummary}**${costNguPhu > 0 ? ` + **${costNguPhu} Ngư Phù**` : ''}`,
      `\u00A0\u00A0↳ Công dụng: ${dish.desc}`,
    ];
    const cookDesc = cookLines.join('\n');

    return {
      success: true,
      status: 200,
      dish_id: dish.dish_id,
      item_id: dish.item_id,
      dish_name: dish.name,
      new_inventory_qty: grantRes.newQty,
      consumed_fish: consumePlan,
      ngu_phu: nextNguPhu,
      banner_image_url: publicAssetUrl(FISHING_BANNER_FILE),
      image_url: dishImg,
      title: `${em(dish.emoji_key, em('su_sparkle'))} TIÊN TRÙ XUẤT LÒ — ${dish.name.toUpperCase()}`,
      description: cookDesc,
      message: cookDesc,
    };
  });
}

/**
 * 10. POST /api/fishing/gift-pet — Đút Cá Tươi Cho Linh Thú Chính (+10..+35 Thiện Cảm khớp khẩu vị, trần ngày an toàn)
 */
export async function giftFishToPet(userId, { fishId } = {}, opts = {}) {
  const ctx = validateFishingContext(userId, opts, 'ĐÚT CÁ CHO LINH THÚ');
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, now, todayKey } = ctx;

  const rawFishInput = String(fishId || '').trim();
  if (!rawFishInput) {
    const desc = `Mã loài cá \`${fishId || ''}\` không hợp lệ.`;
    return {
      success: false,
      status: 400,
      error: 'INVALID_FISH_ID',
      title: 'ĐÚT CÁ CHO LINH THÚ',
      description: desc,
      message: desc,
    };
  }

  return withGlobalUserLock(cleanId, async () => {
    const { user, profile } = await ensureUserAndFishingProfile(db, cleanId, opts);
    if (!user) {
      const desc = 'Không tìm thấy hồ sơ tu sĩ.';
      return { success: false, status: 404, error: 'USER_NOT_FOUND', title: 'ĐÚT CÁ CHO LINH THÚ', description: desc, message: desc };
    }

    const bag = normalizeFishBag(profile.fish_bag_json);
    const prevFishBagSerialized = serializeFishBag(normalizeFishBag(profile.fish_bag_json));
    const reservedSet = getAquariumReservedFishSet(profile.aquarium_slots_json);
    const availOwnedIds = Object.entries(bag)
      .filter(([fid, info]) => (info?.qty || 0) - (reservedSet.has(fid) ? 1 : 0) > 0)
      .map(([fid]) => fid);
    const allOwnedIds = Object.entries(bag)
      .filter(([, info]) => (info?.qty || 0) > 0)
      .map(([fid]) => fid);
    const cleanFishId = resolveFishInput(rawFishInput, availOwnedIds) || resolveFishInput(rawFishInput, allOwnedIds) || '';
    const fishMeta = cleanFishId ? FISH_BY_ID[cleanFishId] : null;
    if (!fishMeta) {
      const desc = `Mã hoặc tên loài cá \`${rawFishInput}\` không hợp lệ.`;
      return {
        success: false,
        status: 400,
        error: 'INVALID_FISH_ID',
        title: 'ĐÚT CÁ CHO LINH THÚ',
        description: desc,
        message: desc,
      };
    }
    const ownedQty = bag[cleanFishId]?.qty || 0;
    const reserved = reservedSet.has(cleanFishId) ? 1 : 0;
    const availQty = Math.max(0, ownedQty - reserved);
    if (availQty <= 0) {
      const msg = ownedQty > 0
        ? `Cá **${fishMeta.name}** duy nhất của bạn đang trưng bày trong **Bể Thủy Cung**!`
        : `Bạn không có **${fishMeta.name}** trong giỏ cá.`;
      const desc = `• ${msg}`;
      return {
        success: false,
        status: 200,
        error: 'INSUFFICIENT_FISH',
        title: `${uiEm('ui_cross')} KHÔNG ĐỦ CÁ TRONG GIỎ`,
        description: desc,
        message: desc,
      };
    }

    const [{ data: pets, error: petErr }, busyExp] = await Promise.all([
      db
        .from('user_pets')
        .select('*')
        .eq('user_id', cleanId)
        .order('is_active', { ascending: false })
        .order('pet_id', { ascending: true }),
      db === defaultSupabase ? getUserBusyExplorationAssets(cleanId).catch(() => null) : Promise.resolve(null),
    ]);
    if (petErr) throw new Error(`Fishing read user_pets failed: ${petErr.message}`);
    const activePet = (pets || []).find((p) => p.is_active) || (pets || [])[0] || null;
    if (!activePet) {
      const desc = '• Bạn chưa có Linh Thú nào để đút cá! Hãy triệu hồi Linh Thú qua `/roll loai:pet` trước.';
      return {
        success: false,
        status: 200,
        error: 'NO_ACTIVE_PET',
        title: 'CHƯA CÓ LINH THÚ CHÍNH',
        description: desc,
        message: desc,
      };
    }
    if (
    activePet.status === 'exploring'
    || (busyExp?.isExploring && busyExp.busyPetId != null && activePet.pet_id != null && String(busyExp.busyPetId) === String(activePet.pet_id))
  ) {
      const desc = `• **${activePet.pet_name}** đang đi Thám Hiểm (\`/explorer\`), hãy đợi bé trở về rồi đút cá nhé!`;
      return {
        success: false,
        status: 200,
        error: 'PET_BUSY_EXPLORING',
        title: 'LINH THÚ ĐANG THÁM HIỂM',
        description: desc,
        message: desc,
      };
    }
    if (activePet.status === 'injured') {
      const desc = `• **${activePet.pet_name}** đang bị Trọng Thương, hãy chữa trị trong \`/explorer\` trước khi đút cá!`;
      return {
        success: false,
        status: 200,
        error: 'PET_INJURED',
        title: 'LINH THÚ ĐANG TRỌNG THƯƠNG',
        description: desc,
        message: desc,
      };
    }

    const beforeBond = computeBondTierState(activePet);
    if (beforeBond.isMaxTier) {
      const desc = `• **${activePet.pet_name}** đã đạt tối đa **Bậc ${beforeBond.maxTier}/${beforeBond.maxTier} (${beforeBond.maxPoints.toLocaleString('vi-VN')} điểm)**!`;
      return {
        success: false,
        status: 200,
        error: 'MAX_BOND_REACHED',
        title: 'ĐÃ ĐẠT ĐỈNH THIỆN CẢM',
        description: desc,
        message: desc,
      };
    }

    const usedGiftToday = activePet.daily_gift_pts_date === todayKey
      ? Math.max(0, Math.floor(Number(activePet.daily_gift_pts_used || 0)))
      : 0;
    const capLeft = Math.max(0, PET_BOND_GIFT_DAILY_CAP - usedGiftToday);
    if (capLeft <= 0) {
      const desc = `• **${activePet.pet_name}** đã nhận đủ **${PET_BOND_GIFT_DAILY_CAP}/${PET_BOND_GIFT_DAILY_CAP} điểm** quà thường hôm nay (reset lúc **00:00 UTC+7**).`;
      return {
        success: false,
        status: 200,
        error: 'GIFT_DAILY_CAP_REACHED',
        title: `${uiEm('ui_warn')} ĐẠT TRẦN QUÀ TẶNG HÔM NAY`,
        description: desc,
        message: desc,
      };
    }

    const baseByRarity = {
      common: 10,
      rare: 14,
      epic: 18,
      mythic: 22,
      sovereign: 25,
    };
    const rawRarityBase = baseByRarity[fishMeta.rarity_key] || 10;
    const speciesTag = PET_TASTE_BY_TYPE[activePet.pet_type]?.species_tag || resolvePetSpeciesTag(activePet);
    const favShops = PET_TASTE_BY_TYPE[activePet.pet_type]?.favorite_shops || [];
    const matchesSpeciesTaste = Array.isArray(fishMeta.taste_tags) && fishMeta.taste_tags.includes(speciesTag);
    const lovesSeafood = favShops.includes('seafood_sushi');

    let rawAffection = rawRarityBase
      + (matchesSpeciesTaste ? 7 : 0)
      + (lovesSeafood ? 3 : 0);
    rawAffection = Math.max(10, Math.min(35, rawAffection));

    const maxRoom = Math.max(0, beforeBond.maxPoints - beforeBond.points);
    const gainedPoints = Math.max(1, Math.min(rawAffection, capLeft, maxRoom));
    const nextPoints = Math.min(beforeBond.maxPoints, beforeBond.points + gainedPoints);
    const nextGiftUsed = usedGiftToday + gainedPoints;

    removeFishFromNormalizedBag(bag, cleanFishId, 1, { preferNormalFirst: true });

    // Trừ cá trong giỏ TRƯỚC khi cộng Thiện Cảm để chống nhân bản điểm khi lỗi ghi giỏ cá
    await updateFishingProfileRow(db, cleanId, {
      fish_bag_json: serializeFishBag(bag),
    });

    let finalPointsSaved = nextPoints;
    let recomputedState = null;
    let unlockedBondFrameId = null;
    try {
      if (typeof db.rpc === 'function') {
        const { data: rpcPts, error: rpcErr } = await db.rpc('rpc_quanli_atomic_bond_add', {
          p_pet_id: activePet.pet_id,
          p_delta: gainedPoints,
          p_max_pts: beforeBond.maxPoints,
        });
        if (!rpcErr && rpcPts !== null && rpcPts !== undefined) {
          finalPointsSaved = Math.min(beforeBond.maxPoints, Number(rpcPts));
        } else if (rpcErr && !/function .* does not exist|not found/i.test(String(rpcErr.message || ''))) {
          throw new Error(`Fishing rpc_quanli_atomic_bond_add failed: ${rpcErr.message}`);
        }
      }

      recomputedState = computeBondTierState(activePet, finalPointsSaved);
      const petPatch = {
        affection_points: finalPointsSaved,
        affection_tier: recomputedState.tier,
        daily_gift_pts_date: todayKey,
        daily_gift_pts_used: nextGiftUsed,
      };

      if (recomputedState.tier >= 10 && (activePet.is_evolved || activePet.pet_type === 'cuu_vi_hong_ho') && !activePet.bond_frame_unlocked) {
        const fId = getBondFrameIdForPet(activePet.pet_type);
        if (fId) {
          const { error: fErr } = await db
            .from('user_frames')
            .upsert({ user_id: cleanId, frame_id: fId, purchased_at: now.toISOString() }, { onConflict: 'user_id,frame_id' });
          if (fErr) throw new Error(`Fishing unlock bond frame failed: ${fErr.message}`);
          petPatch.bond_frame_unlocked = true;
          unlockedBondFrameId = fId;
        }
      }

      const { error: updPetErr } = await db
        .from('user_pets')
        .update(petPatch)
        .eq('pet_id', activePet.pet_id);
      if (updPetErr) {
        throw new Error(`Fishing update user_pets affection failed: ${updPetErr.message}`);
      }
    } catch (petPersistErr) {
      try {
        await updateFishingProfileRow(db, cleanId, {
          fish_bag_json: prevFishBagSerialized,
        });
      } catch {}
      throw petPersistErr;
    }

    const tasteMatchLabel = matchesSpeciesTaste || lovesSeafood
      ? ' *(Hợp khẩu vị • Thưởng điểm tối đa!)*'
      : '';
    const giftLines = [
      `• ${petEmoji(activePet.pet_type, em('su_pet_paw'), Boolean(activePet.is_evolved), Boolean(activePet.is_hon_nguyen))} Đã đút **1× ${fishMeta.name}** cho **${activePet.pet_name}**: **+${gainedPoints} Thiện Cảm**${tasteMatchLabel}!`,
      `\u00A0\u00A0↳ Thiện cảm hiện tại: **Bậc ${recomputedState.tier}/${recomputedState.maxTier} (${finalPointsSaved.toLocaleString('vi-VN')}/${recomputedState.maxPoints.toLocaleString('vi-VN')} điểm)**`,
      `\u00A0\u00A0↳ Điểm quà thường hôm nay: **${nextGiftUsed}/${PET_BOND_GIFT_DAILY_CAP}**`,
      unlockedBondFrameId
        ? `• ${em('su_winner_trophy')} **ĐỘT PHÁ BẬC 10:** Đã mở khóa Viền Chân Thần **${unlockedBondFrameId}** tại \`/frames\`!`
        : '',
    ].filter(Boolean);

    const giftDesc = giftLines.join('\n');
    return {
      success: true,
      status: 200,
      fish_id: fishMeta.fish_id,
      fish_name: fishMeta.name,
      pet_id: activePet.pet_id,
      pet_name: activePet.pet_name,
      taste_matched: Boolean(matchesSpeciesTaste || lovesSeafood),
      gained_points: gainedPoints,
      raw_taste_points: rawAffection,
      affection_points: finalPointsSaved,
      affection_tier: recomputedState.tier,
      daily_gift_points_used: nextGiftUsed,
      daily_gift_points_max: PET_BOND_GIFT_DAILY_CAP,
      unlocked_bond_frame_id: unlockedBondFrameId,
      banner_image_url: publicAssetUrl(FISHING_BANNER_FILE),
      image_url: publicAssetUrl(fishMeta.file),
      title: `${em(fishMeta.emoji_key, em('su_pet_paw'))} ĐÚT CÁ TÂM GIAO — ${activePet.pet_name.toUpperCase()}`,
      description: giftDesc,
      message: giftDesc,
    };
  });
}

/**
 * 11. POST /api/fishing/aquarium — Quản lý Bể Thủy Cung 6 Ô (+1%/ô -> tối đa +6% EXP / +6% Luck / +6% Quán Hải Sản, 0% PvP)
 */
export async function manageAquarium(userId, { action, fishId, slotIndex } = {}, opts = {}) {
  const ctx = validateFishingContext(userId, opts, 'BỂ THỦY CUNG TIÊN PHỦ');
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db } = ctx;

  const cleanAction = String(action || 'place').trim().toLowerCase();
  if (!['place', 'add', 'equip', 'remove', 'unequip', 'clear', 'clear_all'].includes(cleanAction)) {
    const desc = 'Thao tác Bể Thủy Cung không hợp lệ (hỗ trợ `place`, `remove`, `clear_all`).';
    return {
      success: false,
      status: 400,
      error: 'INVALID_AQUARIUM_ACTION',
      title: 'BỂ THỦY CUNG TIÊN PHỦ',
      description: desc,
      message: desc,
    };
  }

  let parsedSlotZeroBased = null;
  if (slotIndex !== null && slotIndex !== undefined && String(slotIndex).trim() !== '') {
    const rawSlotInt = parsePositiveSafeInt(slotIndex, { min: 0, max: AQUARIUM_MAX_SLOTS });
    if (rawSlotInt === null) {
      const desc = `Vị trí ô Thủy Cung phải từ \`1\` đến \`${AQUARIUM_MAX_SLOTS}\`.`;
      return {
        success: false,
        status: 400,
        error: 'INVALID_AQUARIUM_SLOT',
        title: 'BỂ THỦY CUNG TIÊN PHỦ',
        description: desc,
        message: desc,
      };
    }
    parsedSlotZeroBased = rawSlotInt >= 1 ? rawSlotInt - 1 : 0;
  }

  return withGlobalUserLock(cleanId, async () => {
    const { user, profile } = await ensureUserAndFishingProfile(db, cleanId, opts);
    if (!user) {
      const desc = 'Không tìm thấy hồ sơ tu sĩ.';
      return { success: false, status: 404, error: 'USER_NOT_FOUND', title: 'BỂ THỦY CUNG TIÊN PHỦ', description: desc, message: desc };
    }

    const bag = normalizeFishBag(profile.fish_bag_json);
    const currentNormalized = normalizeAquariumSlots(profile.aquarium_slots_json);
    const slots = new Array(AQUARIUM_MAX_SLOTS).fill(null);
    for (let i = 0; i < currentNormalized.length && i < AQUARIUM_MAX_SLOTS; i += 1) {
      slots[i] = currentNormalized[i] || null;
    }

    let actionNote = '';

    if (cleanAction === 'clear_all') {
      for (let i = 0; i < AQUARIUM_MAX_SLOTS; i += 1) slots[i] = null;
      actionNote = 'Đã thu hồi toàn bộ cá trong Bể Thủy Cung về giỏ an toàn.';
    } else if (['remove', 'unequip', 'clear'].includes(cleanAction)) {
      const rawRemoveFish = String(fishId || '').trim();
      const aquariumFishIds = slots.filter(Boolean).map((s) => s.fish_id);
      const cleanFishId = rawRemoveFish ? (resolveFishInput(rawRemoveFish, aquariumFishIds) || rawRemoveFish) : '';
      let removedEntry = null;
      if (cleanFishId) {
        const idx = slots.findIndex((s) => s?.fish_id === cleanFishId);
        if (idx === -1) {
          const desc = '• Loài cá này hiện không có trong Bể Thủy Cung!';
          return {
            success: false,
            status: 200,
            error: 'FISH_NOT_IN_AQUARIUM',
            title: 'BỂ THỦY CUNG TIÊN PHỦ',
            description: desc,
            message: desc,
          };
        }
        removedEntry = slots[idx];
        slots[idx] = null;
      } else if (parsedSlotZeroBased !== null) {
        if (!slots[parsedSlotZeroBased]) {
          const desc = `• Ô Thủy Cung #${parsedSlotZeroBased + 1} hiện đang trống!`;
          return {
            success: false,
            status: 200,
            error: 'AQUARIUM_SLOT_EMPTY',
            title: 'BỂ THỦY CUNG TIÊN PHỦ',
            description: desc,
            message: desc,
          };
        }
        removedEntry = slots[parsedSlotZeroBased];
        slots[parsedSlotZeroBased] = null;
      } else {
        const desc = 'Vui lòng chọn loài cá hoặc số ô Thủy Cung cần thu hồi.';
        return {
          success: false,
          status: 400,
          error: 'MISSING_AQUARIUM_REMOVE_TARGET',
          title: 'BỂ THỦY CUNG TIÊN PHỦ',
          description: desc,
          message: desc,
        };
      }
      actionNote = `Đã đưa **${removedEntry.fish_name}** ra khỏi Bể Thủy Cung.`;
    } else {
      // place / add / equip
      const ownedFishIds = Object.entries(bag)
        .filter(([, info]) => (info?.qty || 0) > 0)
        .map(([fid]) => fid);
      const cleanFishId = resolveFishInput(fishId, ownedFishIds) || '';
      const fishMeta = cleanFishId ? FISH_BY_ID[cleanFishId] : null;
      if (!fishMeta) {
        const desc = `Mã hoặc tên loài cá \`${fishId || ''}\` không hợp lệ.`;
        return {
          success: false,
          status: 400,
          error: 'INVALID_FISH_ID',
          title: 'BỂ THỦY CUNG TIÊN PHỦ',
          description: desc,
          message: desc,
        };
      }
      const bagInfo = bag[cleanFishId];
      if (!bagInfo || bagInfo.qty <= 0) {
        const desc = `• Bạn cần có ít nhất **1× ${fishMeta.name}** trong giỏ cá để thả vào Bể Thủy Cung!`;
        return {
          success: false,
          status: 200,
          error: 'FISH_NOT_OWNED',
          title: `${uiEm('ui_cross')} CHƯA SỞ HỮU CÁ TRONG GIỎ`,
          description: desc,
          message: desc,
        };
      }

      const existingIdx = slots.findIndex((s) => s?.fish_id === cleanFishId);
      if (existingIdx !== -1 && (parsedSlotZeroBased === null || parsedSlotZeroBased !== existingIdx)) {
        const desc = `• **${fishMeta.name}** đã đang bơi ở **Ô #${existingIdx + 1}**! Bể Thủy Cung tối đa 6 ô yêu cầu **6 loài cá hoàn toàn khác nhau**.`;
        return {
          success: false,
          status: 200,
          error: 'DUPLICATE_AQUARIUM_SPECIES',
          title: `${uiEm('ui_warn')} TRÙNG LOÀI TRONG THỦY CUNG`,
          description: desc,
          message: desc,
        };
      }

      const targetIdx = parsedSlotZeroBased !== null
        ? parsedSlotZeroBased
        : slots.findIndex((s) => s === null);
      if (targetIdx === -1) {
        const desc = `• Toàn bộ **${AQUARIUM_MAX_SLOTS}/${AQUARIUM_MAX_SLOTS}** ô Bể Thủy Cung đã có cá! Hãy chọn \`slotIndex\` cụ thể (1–6) để thay thế hoặc gỡ bớt 1 ô trước.`;
        return {
          success: false,
          status: 200,
          error: 'AQUARIUM_FULL',
          title: `${uiEm('ui_warn')} BỂ THỦY CUNG ĐÃ ĐẦY 6/6 Ô`,
          description: desc,
          message: desc,
        };
      }

      slots[targetIdx] = {
        slot_index: targetIdx + 1,
        fish_id: fishMeta.fish_id,
        fish_name: fishMeta.name,
        weight_kg: Number(bagInfo.best_weight_kg || fishMeta.min_kg || 1.0),
        is_golden: bagInfo.golden_qty > 0,
      };
      actionNote = `Đã thả **${fishMeta.name}** vào **Ô Thủy Cung #${targetIdx + 1}**.`;
    }

    const compactSlots = slots.filter(Boolean).map((entry, idx) => ({
      ...entry,
      slot_index: idx + 1,
    }));

    await updateFishingProfileRow(db, cleanId, {
      aquarium_slots_json: compactSlots,
    });

    const rawBuffs = computeAquariumBuffs(compactSlots);
    const aquariumBuffs = {
      active_slots: rawBuffs.activeSlots,
      exp_pct: rawBuffs.expPct,
      luck_pct: rawBuffs.luckPct,
      seafood_shop_pct: rawBuffs.seafoodShopPct,
      pvp_stat_pct: 0,
    };

    const aqLines = [
      `• ${uiEm('ui_check')} ${actionNote}`,
      `• **Cộng Hưởng Bể Thủy Cung Hiện Tại (${aquariumBuffs.active_slots}/${AQUARIUM_MAX_SLOTS} loài):**`,
      `\u00A0\u00A0↳ EXP Chat/Voice: **+${aquariumBuffs.exp_pct}%** • Tổng Luck: **+${aquariumBuffs.luck_pct}%** • Doanh thu Quán Hải Sản: **+${aquariumBuffs.seafood_shop_pct}%** *(0% chỉ số PvP)*`,
      ...(compactSlots.length > 0
        ? compactSlots.map(
            (s) => `\u00A0\u00A0↳ Ô #${s.slot_index}: ${em(s.fish_id, em('su_sparkle'))} **${s.fish_name}** *(${Number(s.weight_kg || 0).toFixed(2)} kg${s.is_golden ? ' • Hoàng Kim' : ''})*`,
          )
        : ['\u00A0\u00A0↳ *Bể Thủy Cung hiện đang trống.*']),
    ];
    const aqDesc = aqLines.join('\n');
    const bannerUrl = publicAssetUrl(FISHING_BANNER_FILE);

    return {
      success: true,
      status: 200,
      aquarium_slots: compactSlots,
      aquarium_buffs: aquariumBuffs,
      banner_image_url: bannerUrl,
      image_url: bannerUrl,
      title: `${em('fish_p1_nguyet_anh_cam_ly', em('su_sparkle'))} BỂ THỦY CUNG TIÊN PHỦ (${aquariumBuffs.active_slots}/${AQUARIUM_MAX_SLOTS} Ô)`,
      description: aqDesc,
      message: aqDesc,
    };
  });
}

export { selectFishingGear as equipFishingLoadout };
