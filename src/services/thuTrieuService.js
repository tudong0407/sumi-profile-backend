/**
 * src/services/thuTrieuService.js
 * SuMi Ver 2.6 — Tổ Hợp 4 Minigame Linh Thú (`/thutrieu`):
 * - Shared Quota & Cooldown: 10 plays/day (reset 00:00 UTC+7), 90m CD started immediately on play start
 * - Active Pet Guards (`NO_ACTIVE_PET`, `PET_BUSY_EXPLORING`, `PET_INJURED`, `PET_DISCONTENT_STRIKE`)
 *   & Cross-System Busy-Pet Lock (`getLockedThuTrieuPetId` -> `PET_BUSY_THUTRIEU`)
 * - Mode 1 « Thú Triều Sinh Tồn »: Endless 5-wave chunk survival (`strike` | `guard` | `burst` | `retreat`),
 *   soft-normalized PowerScore scaling W5..W35+, 75% defeat safety floor (>= 320 LT), Weekly ISO Wave Leaderboard
 * - Mode 2 « Ấp Linh Đản & Dưỡng Ấu Thú »: 5-step egg care (`qi` | `herb` | `groom`), +45 LT pref bonus,
 *   25% apex +2 progress, 16 Ấu Linh Codex (+0.5% each, cap +5.0% Động Phủ LT), tier-scaled chest (0% Hồn Nguyên LN)
 * - Mode 3 « Vân Du Tầm Bảo »: 3-step encounters (`safe` | `risk` | `bloodline`), Species/Elf/Fuyumi critical choice
 * - Mode 4 « Hộ Đạo Trấn Mạch »: 25m async vein defense (`380–560 LT` + 12% bonus drop)
 * - Shared Completion Synergy: Zero-before-credit + compensating rollback, `-18%` Trọc Khí vent & `+10%` 2h Động Phủ buff,
 *   `-3` Pet discontent & `+12` Pet bond points.
 *
 * Quy chuẩn bắt buộc:
 * - TUYỆT ĐỐI KHÔNG dùng private Lock Map (chỉ dùng `withGlobalUserLock`).
 * - TUYỆT ĐỐI KHÔNG chứa raw Unicode emoji trong mọi chuỗi hiển thị Bot/Embed.
 * - Đúng chuẩn Discord Embed Formatting Guardrail: đầu mục cấp 1 dùng `• **...**`, mục con 1 cấp `\u00A0\u00A0↳ ...`.
 */

import { supabase as _supabase } from '../config/supabase.js';
import { trackQuestActivity } from './questService.js';
import {
  AU_LINH_CODEX_CAP_PCT,
  AU_LINH_CODEX_SPECIES,
  AU_LINH_BY_ID,
  VAN_DU_ENCOUNTERS,
  VAN_DU_BY_ID,
  THU_TRIEU_WAVE_CONFIG,
  computeAuLinhCodexBonusPct,
  doesPetMatchVanDuBloodline,
  getWaveSurvivalLtReward,
  normalizeAuLinhId,
} from '../data/v26DongPhuCatalog.js';
import {
  FUYUMI_USER_ID,
  PET_BY_TYPE,
  ALL_PET_EVOLUTIONS,
  ALL_V20_HON_NGUYEN_BY_PET,
  ALL_CONSUMABLE_BY_ID,
  LINH_NGUYEN_BY_ID,
} from '../data/catalog.js';
import {
  PET_SPECIES_BY_TYPE,
  SPECIES_LABELS_VI,
  resolvePetSpeciesTag,
  resolvePetBudgetTierKey,
} from '../data/v20ShopCatalog.js';
import { grantInventoryItemCapped } from '../data/v23ResetDropCatalog.js';
import { computeBondTierState } from '../data/v18PetBondCatalog.js';
import { compileCombatant } from './battleEngine/statsCompiler.js';
import { ventTrocKhiFromMinigame } from './dongPhuService.js';
import { sanitizeUserId } from './profileService.js';
import { invalidateInventoryCache } from './inventoryService.js';
import { adjustUserLinhThachAtomic } from '../utils/atomicLedger.js';
import { withGlobalUserLock } from '../utils/userMutex.js';
import {
  em,
  uiEm,
  petEmoji,
  itemEmoji,
  elementEmoji,
  tierEmoji,
  linhNguyenEmoji,
} from '../config/emojiHelper.js';

let supabase = _supabase;
let mockExplicitlySet = false;

export function __setSupabaseMockForThuTrieu(mockClient) {
  if (mockClient === undefined) {
    supabase = _supabase;
    mockExplicitlySet = false;
  } else {
    supabase = mockClient;
    mockExplicitlySet = true;
  }
}

export function __resetThuTrieuTestStore() {
  supabase = _supabase;
  mockExplicitlySet = false;
}

function getDb(opts = {}) {
  if (opts && opts.supabase !== undefined) {
    if (opts.supabase !== null) return opts.supabase;
    return mockExplicitlySet ? supabase : null;
  }
  return supabase;
}

const VN_UTC_OFFSET_MS = 7 * 3600_000;
const LOCKING_MODES = new Set(['wave', 'van_du', 'ho_dao']);
const AU_LINH_ELEMENTS_8 = Object.freeze(['Kim', 'Mộc', 'Thủy', 'Hỏa', 'Thổ', 'Lôi', 'Quang', 'Ám']);
const EGG_CARE_ACTIONS = Object.freeze(['qi', 'herb', 'groom']);

const EGG_CARE_LABELS_VI = Object.freeze({
  qi: 'Truyền Linh Khí',
  herb: 'Đút Linh Thảo',
  groom: 'Chải Chuốt Ôn Dưỡng',
});

const ACTIVE_MODE_LABELS_VI = Object.freeze({
  wave: 'Thú Triều Sinh Tồn',
  van_du: 'Vân Du Tầm Bảo',
  ho_dao: 'Hộ Đạo Trấn Mạch',
});

export const THU_TRIEU_CONSTANTS = Object.freeze({
  PLAYS_PER_DAY: THU_TRIEU_WAVE_CONFIG.PLAYS_PER_DAY, // 10
  COOLDOWN_MINUTES: THU_TRIEU_WAVE_CONFIG.COOLDOWN_MINUTES, // 90
  HO_DAO_DURATION_MINUTES: THU_TRIEU_WAVE_CONFIG.HO_DAO_DURATION_MINUTES, // 25
  EGG_STEPS_TO_HATCH: THU_TRIEU_WAVE_CONFIG.EGG_STEPS_TO_HATCH, // 5
  APEX_DOUBLE_PROGRESS_CHANCE: THU_TRIEU_WAVE_CONFIG.APEX_DOUBLE_PROGRESS_CHANCE, // 0.25
  VAN_DU_TOTAL_STEPS: THU_TRIEU_WAVE_CONFIG.VAN_DU_TOTAL_STEPS, // 3
  WAVE_STEP_SIZE: THU_TRIEU_WAVE_CONFIG.WAVE_STEP_SIZE, // 5
  MAX_WAVE_BONUS_DROPS: 2,
  DEFEAT_LT_RATIO: THU_TRIEU_WAVE_CONFIG.DEFEAT_LT_RATIO, // 0.75
  DEFEAT_MIN_LT: THU_TRIEU_WAVE_CONFIG.DEFEAT_MIN_LT, // 320
  EGG_PREF_BONUS_LT: 45,
  EGG_DUPLICATE_HATCH_BONUS_LT: 110,
  COMPLETION_VENT_PCT: THU_TRIEU_WAVE_CONFIG.COMPLETION_VENT_TROC_KHI_PCT, // 18
  COMPLETION_BUFF_HOURS: THU_TRIEU_WAVE_CONFIG.COMPLETION_DP_BUFF_HOURS, // 2
  COMPLETION_BUFF_LT_PCT: THU_TRIEU_WAVE_CONFIG.COMPLETION_DP_BUFF_LT_PCT, // 0.10
  COMPLETION_DISCONTENT_REDUCE: THU_TRIEU_WAVE_CONFIG.COMPLETION_PET_DISCONTENT_REDUCE, // 3
  COMPLETION_BOND_ADD: THU_TRIEU_WAVE_CONFIG.COMPLETION_PET_BOND_ADD, // 12
});

const EGG_BASE_LT_BY_TIER = Object.freeze({
  common: 380,
  rare: 400,
  epic: 420,
  mythic: 440,
  unique_supreme: 460,
  evolved_supreme: 480,
  hon_nguyen: 500,
});

const HO_DAO_BASE_LT_BY_TIER = Object.freeze({
  common: 380,
  rare: 400,
  epic: 420,
  mythic: 445,
  unique_supreme: 470,
  evolved_supreme: 495,
  hon_nguyen: 520,
});

const WAVE_TIER_BASELINE_SCORE = Object.freeze({
  common: 100,
  rare: 135,
  epic: 175,
  mythic: 230,
  unique_supreme: 290,
  evolved_supreme: 370,
  hon_nguyen: 470,
});

function freezePool(items) {
  return Object.freeze(items.map((x) => Object.freeze({ ...x })));
}

/**
 * Tier-Scaled Egg Hatch Rare Chest Pools:
 * STRICT HARD LOCK: 0% `linh_nguyen_hon_nguyen` across all tiers!
 */
export const EGG_RARE_CHEST_POOLS = Object.freeze({
  low: freezePool([
    { item_id: 'pet_star_stone', qty: 2, weight: 0.45 },
    { item_id: 'enchant_stone', qty: 1, weight: 0.35 },
    { item_id: 'potion_dp_calm_minor', qty: 1, weight: 0.20 },
  ]),
  mythic: freezePool([
    { item_id: 'enchant_stone', qty: 2, weight: 0.35 },
    { item_id: 've_cau_tran', qty: 1, weight: 0.30 },
    { item_id: 'potion_dp_calm_major', qty: 1, weight: 0.20 },
    { item_id: 'pet_bond_card', qty: 1, weight: 0.10 },
    { item_id: 'linh_nguyen_than_thoai', qty: 1, weight: 0.05 },
  ]),
  unique_supreme: freezePool([
    { item_id: 'enchant_stone', qty: 2, weight: 0.35 },
    { item_id: 've_cau_tran', qty: 1, weight: 0.30 },
    { item_id: 'potion_dp_calm_major', qty: 1, weight: 0.20 },
    { item_id: 'pet_bond_card', qty: 1, weight: 0.10 },
    { item_id: 'linh_nguyen_doc_nhat', qty: 1, weight: 0.05 },
  ]),
  apex: freezePool([
    { item_id: 've_cau_tran', qty: 2, weight: 0.36 },
    { item_id: 'pet_bond_card', qty: 1, weight: 0.25 },
    { item_id: 'potion_dp_calm_major', qty: 1, weight: 0.22 },
    { item_id: 'linh_nguyen_doc_nhat', qty: 1, weight: 0.155 },
    { item_id: 'linh_nguyen_chan_than', qty: 1, weight: 0.015 },
  ]),
});

const VAN_DU_BONUS_DROP_POOL = freezePool([
  { item_id: 'food_yield_tea', qty: 1, weight: 0.40 },
  { item_id: 'potion_dp_calm_minor', qty: 1, weight: 0.40 },
  { item_id: 'gacha_ticket_domain', qty: 1, weight: 0.20 },
]);

const HO_DAO_BONUS_DROP_POOL = freezePool([
  { item_id: 'potion_dp_calm_minor', qty: 1, weight: 0.60 },
  { item_id: 'pet_star_stone', qty: 1, weight: 0.40 },
]);

const EXACT_ELEMENT_COUNTERS = Object.freeze({
  Kim: Object.freeze(['Mộc']),
  Mộc: Object.freeze(['Thổ']),
  Thổ: Object.freeze(['Thủy']),
  Thủy: Object.freeze(['Hỏa']),
  Hỏa: Object.freeze(['Kim']),
  Lôi: Object.freeze(['Thủy', 'Kim']),
  Quang: Object.freeze(['Ám']),
  Ám: Object.freeze(['Quang']),
  'Hư Không': Object.freeze(['Quang', 'Lôi']),
});

export function doesElementCounterBoss(petElement, bossElement) {
  const pEl = String(petElement || '').trim();
  const bEl = String(bossElement || '').trim();
  if (!pEl || !bEl) return false;
  if (pEl === 'Hỗn Độn') return true;
  const beats = EXACT_ELEMENT_COUNTERS[pEl];
  return Array.isArray(beats) && beats.includes(bEl);
}

/**
 * Checks whether a Pet matches a Vân Du encounter's bloodline (`species_tag` / `elf` / Fuyumi sovereign fox).
 */
export function doesPetMatchEncounterBloodline(encounter, pet) {
  if (!encounter || !pet) return false;
  const petType = String(pet.pet_type || '').trim();
  const catPet = PET_BY_TYPE[petType] || null;
  const isFuyumiSovereign = Boolean(
    petType === 'cuu_vi_hong_ho'
    || pet.is_exclusive_fuyumi
    || catPet?.is_exclusive_fuyumi,
  );
  if (isFuyumiSovereign) {
    const encTag = String(encounter.species_tag || '').trim().toLowerCase();
    if (encTag === 'fox' || encTag === 'elf' || encounter.is_elf) return true;
  }

  const isElfPet = Boolean(
    pet.is_elf === true
    || catPet?.is_elf === true
    || String(pet.species_tag || catPet?.species_tag || '').trim().toLowerCase() === 'elf'
    || /_elf$/i.test(petType),
  );
  const resolvedTag = isElfPet
    ? 'elf'
    : (
      String(pet.species_tag || catPet?.species_tag || '').trim()
      || PET_SPECIES_BY_TYPE[petType]
      || resolvePetSpeciesTag({ ...(catPet || {}), ...pet })
    );
  return doesPetMatchVanDuBloodline(
    encounter,
    { ...(catPet || {}), ...pet, is_elf: isElfPet },
    resolvedTag,
  );
}

function toNowDate(rawNow) {
  if (rawNow instanceof Date && Number.isFinite(rawNow.getTime())) return rawNow;
  if (typeof rawNow === 'number' || typeof rawNow === 'string') {
    const d = new Date(rawNow);
    if (Number.isFinite(d.getTime())) return d;
  }
  return new Date();
}

function getVnDateKeyLocal(date = new Date()) {
  return new Date(date.getTime() + VN_UTC_OFFSET_MS).toISOString().slice(0, 10);
}

export function getVnIsoWeekKey(date = new Date()) {
  const d0 = toNowDate(date);
  const vn = new Date(d0.getTime() + VN_UTC_OFFSET_MS);
  const d = new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d - yearStart) / 86_400_000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function randomInt(min, max, rng = Math.random) {
  const lo = Math.ceil(min);
  const hi = Math.floor(max);
  return Math.floor(rng() * (hi - lo + 1)) + lo;
}

function rollWeightedDrop(pool, rng = Math.random) {
  if (!Array.isArray(pool) || pool.length === 0) return null;
  const total = pool.reduce((s, d) => s + Math.max(0, Number(d.weight || 0)), 0);
  if (total <= 0) return pool[0];
  let r = rng() * total;
  for (const entry of pool) {
    const w = Math.max(0, Number(entry.weight || 0));
    if (w <= 0) continue;
    if (r < w) return entry;
    r -= w;
  }
  return pool[pool.length - 1];
}

function formatDurationRemainingVi(diffMs) {
  const totalSec = Math.max(1, Math.ceil(Math.max(0, diffMs) / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const remM = mins % 60;
    return remM > 0 ? `${hrs}g ${remM}p` : `${hrs}g`;
  }
  if (mins > 0 && secs > 0) return `${mins}p ${secs}s`;
  if (mins > 0) return `${mins}p`;
  return `${secs}s`;
}

function resolvePetDisplayName(pet) {
  if (!pet) return 'Linh Thú';
  const pt = String(pet.pet_type || '').trim();
  if (pet.is_hon_nguyen && ALL_V20_HON_NGUYEN_BY_PET[pt]?.hon_nguyen_name) {
    return ALL_V20_HON_NGUYEN_BY_PET[pt].hon_nguyen_name;
  }
  if (pet.is_evolved && ALL_PET_EVOLUTIONS[pt]?.evolved_name) {
    return ALL_PET_EVOLUTIONS[pt].evolved_name;
  }
  return pet.pet_name || PET_BY_TYPE[pt]?.pet_name || pt || 'Linh Thú';
}

function resolvePetElement(pet) {
  if (!pet || typeof pet !== 'object') return 'Thổ';
  if (pet.element && String(pet.element).trim()) return String(pet.element).trim();
  const pt = String(pet.pet_type || '').trim();
  return String(
    (pet.is_hon_nguyen && ALL_V20_HON_NGUYEN_BY_PET[pt]?.element)
    || (pet.is_evolved && ALL_PET_EVOLUTIONS[pt]?.element)
    || PET_BY_TYPE[pt]?.element
    || 'Thổ',
  ).trim();
}

function resolvePetIcon(pet) {
  if (!pet) return em('su_pet_paw');
  return petEmoji(
    pet.pet_type,
    em('su_pet_paw'),
    Boolean(pet.is_evolved),
    Boolean(pet.is_hon_nguyen || pet.hon_nguyen_at),
  );
}

function formatRewardItemLabel(itemId, qty = 1) {
  const id = String(itemId || '').trim();
  const lnMeta = LINH_NGUYEN_BY_ID[id];
  if (lnMeta) {
    return `${linhNguyenEmoji(id)} **${lnMeta.name_vi}** ×${qty}`;
  }
  const meta = ALL_CONSUMABLE_BY_ID[id];
  const name = meta?.name || id;
  const icon = itemEmoji(id, em(id, em('su_chest')));
  return `${icon} **${name}** ×${qty}`;
}

function thuTrieuError(status, error, title, linesOrMsg, extra = {}) {
  const desc = Array.isArray(linesOrMsg) ? linesOrMsg.join('\n') : String(linesOrMsg || '');
  return {
    success: false,
    status,
    error,
    title,
    description: desc,
    message: desc,
    color: '#ef4444',
    ...extra,
  };
}

function buildDefaultMinigameRow(uid, nowIso) {
  return {
    user_id: uid,
    play_date_vn: null,
    plays_today: 0,
    next_available_at: null,
    active_mode: null,
    locked_pet_id: null,
    active_run_json: null,
    egg_progress: 0,
    egg_hatched_total: 0,
    au_linh_codex_json: [],
    wave_week_key: null,
    highest_wave_week: 0,
    highest_wave_week_at: null,
    highest_wave_alltime: 0,
    total_minigame_clears: 0,
    total_earned_lt: 0,
    updated_at: nowIso,
  };
}

function normalizeAuLinhCodexEntries(rawList) {
  const arr = Array.isArray(rawList) ? rawList : [];
  const byId = new Map();
  for (const item of arr) {
    if (!item) continue;
    const rawId = typeof item === 'object' ? (item.species_id || item.id) : item;
    const id = normalizeAuLinhId(rawId);
    if (!id) continue;
    const prev = byId.get(id);
    const count = Math.max(1, Math.floor(Number(item?.count ?? 1)));
    const stars = Math.max(1, Math.min(5, Math.floor(Number(item?.stars ?? count))));
    if (prev) {
      prev.count += count;
      prev.stars = Math.min(5, Math.max(prev.stars, prev.count));
    } else {
      byId.set(id, {
        species_id: id,
        count,
        stars,
        ...(item?.unlocked_at ? { unlocked_at: item.unlocked_at } : {}),
        ...(item?.last_hatched_at ? { last_hatched_at: item.last_hatched_at } : {}),
      });
    }
  }
  return [...byId.values()];
}

function sanitizeMinigameDbRow(row, nowIso) {
  return {
    user_id: String(row.user_id),
    play_date_vn: row.play_date_vn || null,
    plays_today: Math.max(0, Math.floor(Number(row.plays_today || 0))),
    next_available_at: row.next_available_at || null,
    active_mode: row.active_mode || null,
    locked_pet_id: row.locked_pet_id !== null && row.locked_pet_id !== undefined
      ? Number(row.locked_pet_id)
      : null,
    active_run_json: row.active_run_json ? JSON.parse(JSON.stringify(row.active_run_json)) : null,
    egg_progress: Math.max(0, Math.min(5, Math.floor(Number(row.egg_progress || 0)))),
    egg_hatched_total: Math.max(0, Math.floor(Number(row.egg_hatched_total || 0))),
    au_linh_codex_json: normalizeAuLinhCodexEntries(row.au_linh_codex_json),
    wave_week_key: row.wave_week_key || null,
    highest_wave_week: Math.max(0, Math.floor(Number(row.highest_wave_week || 0))),
    highest_wave_week_at: row.highest_wave_week_at || null,
    highest_wave_alltime: Math.max(0, Math.floor(Number(row.highest_wave_alltime || 0))),
    total_minigame_clears: Math.max(0, Math.floor(Number(row.total_minigame_clears || 0))),
    total_earned_lt: Math.max(0, Math.floor(Number(row.total_earned_lt || 0))),
    updated_at: nowIso,
  };
}

function computeNextCasUpdatedAt(prevUpdatedAt, nowIso) {
  const nowMs = Date.parse(nowIso);
  const prevMs = prevUpdatedAt ? Date.parse(prevUpdatedAt) : NaN;
  const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  if (Number.isFinite(prevMs) && safeNowMs <= prevMs) {
    return new Date(prevMs + 1).toISOString();
  }
  return new Date(safeNowMs).toISOString();
}

function isAmbiguousNetworkError(errOrMsg) {
  const raw = typeof errOrMsg === 'string'
    ? errOrMsg
    : `${errOrMsg?.code || ''} ${errOrMsg?.message || ''} ${errOrMsg?.details || ''}`;
  return /timeout|timed out|etimedout|econnreset|econnrefused|epipe|08006|08001|57p01|524|504|502|503|fetch failed|network|socket hang up|aborted/i.test(raw);
}

async function fetchOrInitMinigameRow(db, uid, nowIso) {
  const { data, error } = await db
    .from('user_pet_minigames')
    .select('*')
    .eq('user_id', uid)
    .maybeSingle();
  if (error) throw new Error(error.message || 'THU_TRIEU_READ_FAILED');
  if (data) {
    const merged = {
      ...buildDefaultMinigameRow(uid, nowIso),
      ...data,
      updated_at: Object.prototype.hasOwnProperty.call(data, 'updated_at') ? data.updated_at : null,
      play_date_vn: data.play_date_vn ?? data.plays_date_key ?? null,
      egg_hatched_total: Number(data.egg_hatched_total ?? data.total_eggs_hatched ?? 0),
      au_linh_codex_json: normalizeAuLinhCodexEntries(data.au_linh_codex_json),
    };
    return merged;
  }
  const fresh = sanitizeMinigameDbRow(buildDefaultMinigameRow(uid, nowIso), nowIso);
  const { error: upErr } = await db
    .from('user_pet_minigames')
    .upsert(fresh, { onConflict: 'user_id' });
  if (upErr) throw new Error(upErr.message || 'THU_TRIEU_INIT_FAILED');
  return fresh;
}

async function persistMinigameRow(db, row, nowIso) {
  const payload = sanitizeMinigameDbRow(row, nowIso);
  const { error } = await db
    .from('user_pet_minigames')
    .upsert(payload, { onConflict: 'user_id' });
  if (error) {
    return { ok: false, error: error.message || 'THU_TRIEU_SAVE_FAILED', row: payload };
  }
  return { ok: true, error: null, row: payload };
}

async function commitMinigameRowCas(db, row, { prevUpdatedAt = null, hasPrevUpdatedAtKey = true, nowIso } = {}) {
  const nextUpdatedAt = computeNextCasUpdatedAt(prevUpdatedAt, nowIso);
  const payload = sanitizeMinigameDbRow(row, nextUpdatedAt);
  let updQuery = db
    .from('user_pet_minigames')
    .update(payload)
    .eq('user_id', payload.user_id);

  if (prevUpdatedAt === null || prevUpdatedAt === undefined) {
    if (hasPrevUpdatedAtKey && typeof updQuery.is === 'function') {
      updQuery = updQuery.is('updated_at', null);
    }
  } else {
    updQuery = updQuery.eq('updated_at', prevUpdatedAt);
  }
  let attachedSelect = false;
  if (typeof updQuery.select === 'function') {
    updQuery = updQuery.select('user_id');
    attachedSelect = true;
  }

  const { data: rows, error } = await updQuery;
  if (error) {
    return { ok: false, conflict: false, error: error.message || 'THU_TRIEU_SAVE_FAILED', row: payload };
  }
  if (attachedSelect && (!Array.isArray(rows) || rows.length === 0)) {
    return { ok: false, conflict: true, error: 'CONCURRENT_STATE_CONFLICT', row: null };
  }
  return { ok: true, conflict: false, error: null, row: payload };
}

async function restoreMinigameRowSafe(db, prevRowSnapshot, committedUpdatedAt) {
  try {
    if (!prevRowSnapshot || !prevRowSnapshot.user_id) return false;
    let updQuery = db
      .from('user_pet_minigames')
      .update(prevRowSnapshot)
      .eq('user_id', prevRowSnapshot.user_id);
    if (committedUpdatedAt !== null && committedUpdatedAt !== undefined) {
      updQuery = updQuery.eq('updated_at', committedUpdatedAt);
    }
    const { error } = await updQuery;
    if (error) {
      console.error('[ThuTrieu] CRITICAL rollback failed:', prevRowSnapshot.user_id, error.message || error);
      return false;
    }
    return true;
  } catch (err) {
    console.error('[ThuTrieu] CRITICAL rollback exception:', prevRowSnapshot?.user_id, err?.message || err);
    return false;
  }
}

function extractEggNest(row) {
  const fromJson = row?.active_run_json?.egg_nest;
  if (fromJson && typeof fromJson === 'object' && fromJson.egg_element) {
    return {
      egg_element: String(fromJson.egg_element),
      egg_tier_key: String(fromJson.egg_tier_key || 'common'),
      egg_pref_action: EGG_CARE_ACTIONS.includes(fromJson.egg_pref_action) ? fromJson.egg_pref_action : 'qi',
      bound_pet_id: fromJson.bound_pet_id !== undefined && fromJson.bound_pet_id !== null
        ? Number(fromJson.bound_pet_id)
        : null,
      bound_pet_element: fromJson.bound_pet_element ? String(fromJson.bound_pet_element) : null,
    };
  }
  if (row?.egg_element) {
    return {
      egg_element: String(row.egg_element),
      egg_tier_key: String(row.egg_tier_key || 'common'),
      egg_pref_action: EGG_CARE_ACTIONS.includes(row.egg_pref_action) ? row.egg_pref_action : 'qi',
      bound_pet_id: row.bound_pet_id !== undefined && row.bound_pet_id !== null ? Number(row.bound_pet_id) : null,
      bound_pet_element: row.bound_pet_element ? String(row.bound_pet_element) : null,
    };
  }
  return null;
}

function buildClearedActiveRunJson(eggNest) {
  if (eggNest && eggNest.egg_element) {
    return { egg_nest: { ...eggNest } };
  }
  return null;
}

function pickEggElementForPet(activePet, codexEntries = [], rng = Math.random) {
  const rawEl = resolvePetElement(activePet);
  if (AU_LINH_ELEMENTS_8.includes(rawEl)) return rawEl;

  // 'Hỗn Độn' / 'Hư Không' maps to one of the 8 elements, preferring elements with unowned Ấu Linh species
  const ownedSet = new Set((codexEntries || []).map((e) => e.species_id));
  const unownedElements = AU_LINH_ELEMENTS_8.filter((el) =>
    AU_LINH_CODEX_SPECIES.some((sp) => sp.element === el && !ownedSet.has(sp.species_id)));
  const pool = unownedElements.length > 0 ? unownedElements : AU_LINH_ELEMENTS_8;
  return pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))];
}

function rotateEggPrefAction(prevAction, rng = Math.random) {
  const candidates = EGG_CARE_ACTIONS.filter((a) => a !== prevAction);
  if (candidates.length === 0) return 'qi';
  return candidates[Math.min(candidates.length - 1, Math.floor(rng() * candidates.length))];
}

function isEggNestValidForActivePet(existing, activePet) {
  if (!existing || !AU_LINH_ELEMENTS_8.includes(existing.egg_element)) return false;
  if (!activePet) return true;
  const rawPetEl = resolvePetElement(activePet);
  if (existing.bound_pet_id !== null) {
    if (String(existing.bound_pet_id) !== String(activePet.pet_id)) return false;
    if (existing.bound_pet_element && existing.bound_pet_element !== rawPetEl) return false;
    if (AU_LINH_ELEMENTS_8.includes(rawPetEl) && existing.egg_element !== rawPetEl) return false;
    return true;
  }
  if (AU_LINH_ELEMENTS_8.includes(rawPetEl)) {
    return existing.egg_element === rawPetEl;
  }
  return !existing.bound_pet_element || existing.bound_pet_element === rawPetEl;
}

function ensureEggNestForPet(row, activePet, rng = Math.random) {
  const existing = extractEggNest(row);
  if (Number(row.egg_progress || 0) > 0 && existing && AU_LINH_ELEMENTS_8.includes(existing.egg_element)) {
    return { nest: existing, shouldPersist: false };
  }
  const boundPid = activePet?.pet_id !== undefined && activePet?.pet_id !== null ? Number(activePet.pet_id) : null;
  const boundPetEl = activePet ? resolvePetElement(activePet) : null;
  const curTierKey = activePet ? resolvePetBudgetTierKey(activePet) : (existing?.egg_tier_key || 'common');

  if (existing && Number(row.egg_progress || 0) === 0 && isEggNestValidForActivePet(existing, activePet)) {
    const nest = {
      egg_element: existing.egg_element,
      egg_tier_key: curTierKey,
      egg_pref_action: existing.egg_pref_action,
      bound_pet_id: boundPid,
      bound_pet_element: boundPetEl,
    };
    const shouldPersist = Boolean(
      activePet && (existing.bound_pet_id !== boundPid || existing.egg_tier_key !== curTierKey),
    );
    return { nest, shouldPersist };
  }

  const pref = existing?.egg_pref_action || EGG_CARE_ACTIONS[Math.min(2, Math.floor(rng() * EGG_CARE_ACTIONS.length))];
  return {
    nest: {
      egg_element: activePet ? pickEggElementForPet(activePet, row.au_linh_codex_json, rng) : 'Thổ',
      egg_tier_key: curTierKey,
      egg_pref_action: pref,
      bound_pet_id: boundPid,
      bound_pet_element: boundPetEl,
    },
    shouldPersist: Boolean(activePet),
  };
}

async function fetchUserAndPetsContext(db, uid) {
  const [{ data: userRow, error: uErr }, { data: pets, error: pErr }, expRes] = await Promise.all([
    db.from('users').select('user_id, username, level, linh_thach').eq('user_id', uid).maybeSingle(),
    db.from('user_pets').select('*').eq('user_id', uid).order('pet_id', { ascending: true }),
    Promise.resolve()
      .then(() => db.from('explorer_expeditions').select('pet_id, status').eq('user_id', uid))
      .catch(() => ({ data: [] })),
  ]);
  if (uErr) throw new Error(uErr.message || 'USER_READ_FAILED');
  if (pErr) throw new Error(pErr.message || 'PETS_READ_FAILED');

  const petList = Array.isArray(pets) ? pets : [];
  const activePet = petList.find((p) => Boolean(p.is_active)) || null;

  const activeExplorerPetIds = new Set(
    (expRes?.data || [])
      .filter((e) => String(e?.status || '').toLowerCase() === 'active')
      .map((e) => String(e.pet_id)),
  );

  return {
    userRow: userRow || null,
    activePet,
    allPets: petList,
    activeExplorerPetIds,
  };
}

function validateActivePetReady(activePet, activeExplorerPetIds) {
  if (!activePet) {
    return thuTrieuError(
      400,
      'NO_ACTIVE_PET',
      `${uiEm('ui_warn')} CHƯA CÓ LINH THÚ XUẤT CHIẾN`,
      [
        `• **Yêu Cầu Linh Thú:** Bạn chưa trang bị Linh Thú chính để tham gia \`/thutrieu\`.`,
        `• **Hướng Dẫn:** Dùng \`/roll loai:pet\` hoặc \`/linhthu hanh_dong:active\` để chọn Linh Thú đồng hành trước!`,
      ],
    );
  }
  const st = String(activePet.status || 'ready').trim().toLowerCase();
  const petName = resolvePetDisplayName(activePet);
  if (st === 'exploring' || activeExplorerPetIds?.has(String(activePet.pet_id))) {
    return thuTrieuError(
      400,
      'PET_BUSY_EXPLORING',
      `${em('thutrieu_vandu')} LINH THÚ ĐANG ĐI THÁM HIỂM`,
      [
        `• **Linh Thú Đang Bận:** ${resolvePetIcon(activePet)} **${petName}** hiện đang thực hiện chuyến Khám Phá Bản Đồ (\`/explorer\`).`,
        `• **Hướng Dẫn:** Hãy hoàn tất chuyến thám hiểm hoặc đổi Linh Thú xuất chiến khác tại \`/linhthu\`!`,
      ],
    );
  }
  if (st === 'injured') {
    return thuTrieuError(
      400,
      'PET_INJURED',
      `${uiEm('ui_heal_band')} LINH THÚ ĐANG TRỌNG THƯƠNG`,
      [
        `• **Trạng Thái Trọng Thương:** ${resolvePetIcon(activePet)} **${petName}** chưa hồi phục sau tai nạn thám hiểm.`,
        `• **Hướng Dẫn:** Dùng **Cửu Chuyển Hoàn Hồn Lộ** tại \`/explorer\` để chữa trị cho bé trước!`,
      ],
    );
  }
  const discontent = Number(activePet.discontent || 0);
  if (discontent >= 100) {
    return thuTrieuError(
      400,
      'PET_DISCONTENT_STRIKE',
      `${uiEm('ui_warn')} LINH THÚ ĐANG ĐÌNH CÔNG (100% KHÓ CHỊU)`,
      [
        `• **Tâm Trạng Đình Công:** ${resolvePetIcon(activePet)} **${petName}** đang đạt \`${discontent}% Khó Chịu\` và từ chối xuất chiến.`,
        `• **Hướng Dẫn:** Mở \`/quanli\` dùng **Bồi Thường Khẩn** hoặc cấp tiêu vặt để làm dịu tâm trạng bé nhé!`,
      ],
    );
  }
  return null;
}

function validateNewPlayQuotaAndCooldown(row, now) {
  const nowMs = now.getTime();
  const todayVn = getVnDateKeyLocal(now);
  const playsToday = row.play_date_vn === todayVn ? Math.max(0, Math.floor(Number(row.plays_today || 0))) : 0;

  if (playsToday >= THU_TRIEU_CONSTANTS.PLAYS_PER_DAY) {
    return {
      err: thuTrieuError(
        400,
        'DAILY_QUOTA_REACHED',
        `${uiEm('ui_warn')} ĐÃ HẾT LƯỢT THÚ TRIỀU HÔM NAY`,
        [
          `• **Lượt Chơi Hằng Ngày:** Đã dùng **\`${playsToday}/${THU_TRIEU_CONSTANTS.PLAYS_PER_DAY}\`** lượt trong ngày **${todayVn}** *(UTC+7)*.`,
          `• **Đặt Lại Lượt:** Hạn mức làm mới vào lúc **00:00 UTC+7** mỗi ngày!`,
        ],
        { plays_today: playsToday, plays_max: THU_TRIEU_CONSTANTS.PLAYS_PER_DAY, play_date_vn: todayVn },
      ),
      todayVn,
      playsToday,
    };
  }

  const nextMs = row.next_available_at ? Date.parse(row.next_available_at) : NaN;
  if (Number.isFinite(nextMs) && nextMs > nowMs) {
    const diffMs = nextMs - nowMs;
    const remSec = Math.max(1, Math.ceil(diffMs / 1000));
    const remMin = Math.max(1, Math.ceil(diffMs / 60_000));
    return {
      err: thuTrieuError(
        400,
        'COOLDOWN_ACTIVE',
        `${uiEm('ui_warn')} LINH THÚ ĐANG NGHỈ HỒI SỨC`,
        [
          `• **Thời Gian Hồi Chiêu:** Còn **${formatDurationRemainingVi(diffMs)}** mới có thể bắt đầu lượt \`/thutrieu\` tiếp theo.`,
          `• **Tiến Độ Hôm Nay:** Đã chơi **\`${playsToday}/${THU_TRIEU_CONSTANTS.PLAYS_PER_DAY}\`** lượt *(Hồi chiêu \`${THU_TRIEU_CONSTANTS.COOLDOWN_MINUTES} phút\` tính từ lúc mở lượt)*.`,
        ],
        {
          next_available_at: row.next_available_at,
          remaining_seconds: remSec,
          remaining_minutes: remMin,
          plays_today: playsToday,
        },
      ),
      todayVn,
      playsToday,
    };
  }

  return { err: null, todayVn, playsToday };
}

function buildActiveRunConflictError(activeMode) {
  const label = ACTIVE_MODE_LABELS_VI[activeMode] || activeMode;
  return thuTrieuError(
    400,
    'ACTIVE_RUN_IN_PROGRESS',
    `${uiEm('ui_warn')} ĐANG CÓ LƯỢT CHƠI CHƯA HOÀN TẤT`,
    [
      `• **Chế Độ Đang Diễn Ra:** Bạn đang dở lượt **« ${label} »** (\`${activeMode}\`).`,
      `• **Hướng Dẫn:** Hãy hoàn tất hoặc thu hoạch chế độ hiện tại tại \`/thutrieu\` trước khi chuyển sang trò khác!`,
    ],
    { active_mode: activeMode },
  );
}

function isMissingOptionalMinigameTableError(err) {
  if (!err) return false;
  const code = String(err.code || '').trim().toUpperCase();
  if (code === '42P01' || code === 'PGRST205') return true;
  const msg = String(err.message || err || '');
  return /relation .* does not exist|could not find the table .* in the schema cache|no such table|table .* (?:does not exist|not found|missing)|(?:missing|unknown|unsupported) .* table/i.test(msg);
}

/**
 * Review Focus #4: Cross-mode Busy-Pet Lock reader consumed by:
 * - `explorerService.js` (`startExpedition`)
 * - `inventoryService.js` (`dismantleTarget`)
 * - `phapTuongService.js` (`evaluateFodderPetSafetyLock` / `ascendThaiSoPhapTuong`)
 * - `evolutionService.js` (`craftEvoCrystal`)
 * - `uniqueForgeService.js` (`loadForgeUserAndLocks` / `executeUniqueForge`)
 *
 * Returns `Number(row.active_run_json?.locked_pet_id) || null` when `row?.active_mode` is `'wave'`, `'van_du'`, or `'ho_dao'`.
 * When `opts.failClosed === true`, throws on real PostgREST/DB errors instead of silently treating a locked pet as unlocked.
 */
export async function getLockedThuTrieuPetId(userId, opts = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) return null;
  const db = getDb(opts);
  if (!db || typeof db.from !== 'function') return null;
  const failClosed = Boolean(opts && opts.failClosed);
  try {
    const tbl = db.from('user_pet_minigames');
    if (!tbl || typeof tbl.select !== 'function') return null;
    const { data, error } = await tbl
      .select('active_mode, locked_pet_id, active_run_json')
      .eq('user_id', uid)
      .maybeSingle();
    if (error) {
      if (isMissingOptionalMinigameTableError(error)) return null;
      if (failClosed) {
        throw new Error(`Fail-closed DB query error on user_pet_minigames: ${error.message || String(error)}`);
      }
      return null;
    }
    if (!data) return null;
    const mode = String(data.active_mode || '').trim().toLowerCase();
    if (!LOCKING_MODES.has(mode)) return null;
    const pid = Number(data.active_run_json?.locked_pet_id ?? data.locked_pet_id);
    return Number.isFinite(pid) && pid > 0 ? pid : null;
  } catch (err) {
    if (isMissingOptionalMinigameTableError(err)) return null;
    if (failClosed) {
      throw (err instanceof Error ? err : new Error(`Fail-closed DB query error on user_pet_minigames: ${String(err)}`));
    }
    return null;
  }
}

/**
 * Computes soft-normalized combat rating (`power_score`) for Mode 1 Wave Survival
 * derived from `compileCombatant`, Pet Tier (`common..hon_nguyen`), Level, Stars, Equipment & Pháp Tướng:
 * - Lv.1 1★ Common Pet (~128–135) easily clears Wave 5 (`360 LT`) and reaches Wave 6–10 with tactical card choices.
 * - Mythic -> Unique -> Chân Thần -> Hồn Nguyên (~380 -> 480 -> 630 -> 760–860+) scale smoothly into Endless Wave 25–35+!
 */
export async function computeSoftNormalizedWavePower(db, userRow, activePet) {
  if (!activePet) return 120;
  const tierKey = resolvePetBudgetTierKey(activePet);
  const isFuyumiFox = activePet.pet_type === 'cuu_vi_hong_ho' || Boolean(activePet.is_exclusive_fuyumi);
  const tierBase = isFuyumiFox ? 560 : (WAVE_TIER_BASELINE_SCORE[tierKey] || 100);
  const level = Math.max(1, Number(activePet.level || 1));
  const star = Math.max(1, Number(activePet.star || 1));

  let equipMap = {};
  let ptRow = null;
  if (db) {
    const [itemsRes, ptRes] = await Promise.all([
      Promise.resolve()
        .then(() => db.from('user_pet_items').select('*').eq('user_id', String(userRow?.user_id || activePet.user_id || '')))
        .catch(() => ({ data: [] })),
      Promise.resolve()
        .then(() => db.from('user_pet_phap_tuong').select('*').eq('user_id', String(userRow?.user_id || activePet.user_id || '')))
        .catch(() => ({ data: [] })),
    ]);
    for (const it of (itemsRes?.data || [])) {
      const eqTarget = String(it.equipped_to_pet ?? '');
      const slot = String(it.slot || '').toLowerCase();
      if (
        ['weapon', 'gem', 'soul'].includes(slot)
        && (!eqTarget || eqTarget === String(activePet.pet_id) || eqTarget === String(activePet.pet_type))
      ) {
        equipMap[slot] = it;
      }
    }
    ptRow = (ptRes?.data || []).find((r) => String(r.pet_id) === String(activePet.pet_id)) || null;
  }

  let compiled = null;
  try {
    compiled = await compileCombatant(
      {
        user_id: String(userRow?.user_id || activePet.user_id || 'player'),
        username: userRow?.username || 'Tu Sĩ',
        level: Number(userRow?.level || 1),
        pet: {
          ...activePet,
          equipment: equipMap,
          ...(ptRow ? { phap_tuong: ptRow } : {}),
        },
        equipment: equipMap,
      },
      'attacker',
      { skipExplorerCheck: true },
    );
  } catch {
    compiled = null;
  }

  const atk = Number(compiled?.atk || activePet.atk || PET_BY_TYPE[activePet.pet_type]?.base_atk || 140);
  const def = Number(compiled?.def || activePet.def || PET_BY_TYPE[activePet.pet_type]?.base_def || 120);
  const spd = Number(compiled?.spd || activePet.spd || PET_BY_TYPE[activePet.pet_type]?.base_spd || 110);
  const maxHp = Number(compiled?.maxHp || (def * 5 + level * 40 + 800));
  const ptPct = Number(ptRow?.power_pct || 0);
  const rawStatScore = atk * 3 + def * 2.2 + spd * 2 + maxHp * 0.2 + ptPct * 1.5 + Number(activePet.power_score || 0) * 0.35;

  const levelBonus = Math.min(110, (level - 1) * 1.1);
  const starBonus = Math.min(63, (star - 1) * 7);
  const statLogBonus = Math.round(28 * Math.log10(Math.max(10, rawStatScore / 100)));

  return Math.max(115, Math.round(tierBase + levelBonus + starBonus + statLogBonus));
}

function getWaveChunkDifficulty(targetWave) {
  const w = Math.max(5, Math.floor(Number(targetWave) || 5));
  if (w <= 5) return { reqScore: 115, baseDmg: 34 };
  if (w <= 10) return { reqScore: 205, baseDmg: 46 };
  if (w <= 15) return { reqScore: 330, baseDmg: 54 };
  if (w <= 20) return { reqScore: 460, baseDmg: 62 };
  if (w <= 25) return { reqScore: 590, baseDmg: 70 };
  if (w <= 30) return { reqScore: 710, baseDmg: 78 };
  const stepsBeyond30 = Math.floor((w - 30) / 5);
  return {
    reqScore: 710 + stepsBeyond30 * 125,
    baseDmg: 78 + stepsBeyond30 * 14,
  };
}

function pickWaveBossForMilestone(wave, prevBossId = '', rng = Math.random) {
  const templates = THU_TRIEU_WAVE_CONFIG.BOSS_TEMPLATES;
  const pool = templates.filter((b) => b.boss_id !== prevBossId);
  const chosen = pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))] || templates[0];
  return {
    wave,
    boss_id: chosen.boss_id,
    name: chosen.name,
    element: chosen.element,
    trait: chosen.trait_label,
    trait_key: chosen.trait_key,
    trait_desc: chosen.trait_desc,
    favored_action: chosen.favored_action,
  };
}

function getWaveBonusDropChance(clearedWave) {
  if (clearedWave < 15) return 0;
  if (clearedWave === 15) return 0.12;
  if (clearedWave === 20) return 0.20;
  return 0.30; // W25+ -> 30%
}

/**
 * Shared Completion Synergy (`completeMinigameTurn`):
 * - Zero-before-credit: persists cleared/updated `user_pet_minigames` row BEFORE crediting LT!
 * - Compensating rollback: if `adjustUserLinhThachAtomic` fails, restores `prevRowSnapshot` intact!
 * - Grants rolled bonus items via `grantInventoryItemCapped`.
 * - Reduces `targetPet.discontent` by `-3` (`>= 0`) and adds `+12` `affection_points` (`bond_points`).
 * - Calls `ventTrocKhiFromMinigame(uid, { ventPct: 18, buffHours: 2, now, supabase: db })`.
 */
export async function completeMinigameTurn({
  db,
  uid,
  prevRowSnapshot,
  nextRow,
  earnedLt,
  drops = [],
  targetPet = null,
  now,
}) {
  const nowIso = now.toISOString();
  const safeLt = Math.max(0, Math.floor(Number(earnedLt) || 0));

  nextRow.total_minigame_clears = Math.max(0, Math.floor(Number(nextRow.total_minigame_clears || 0))) + 1;
  nextRow.total_earned_lt = Math.max(0, Math.floor(Number(nextRow.total_earned_lt || 0))) + safeLt;

  // Step 1: Write-Ahead Optimistic CAS commits minigame row FIRST before crediting any LT or items!
  const hasPrevUpdatedAtKey = Boolean(prevRowSnapshot && Object.prototype.hasOwnProperty.call(prevRowSnapshot, 'updated_at'));
  const prevUpdatedAt = prevRowSnapshot?.updated_at ?? null;
  const saveRes = await commitMinigameRowCas(db, nextRow, { prevUpdatedAt, hasPrevUpdatedAtKey, nowIso });
  if (!saveRes.ok) {
    if (saveRes.conflict) {
      return {
        ok: false,
        errorRes: thuTrieuError(
          409,
          'CONCURRENT_STATE_CONFLICT',
          `${uiEm('ui_clock_timer')} PHIÊN THÚ TRIỀU ĐANG CẬP NHẬT`,
          '• Trạng thái Thú Triều vừa thay đổi ở phiên khác. Vui lòng thử lại sau giây lát!',
        ),
      };
    }
    console.error('[ThuTrieu] commitMinigameRowCas failed:', saveRes.error);
    return {
      ok: false,
      errorRes: thuTrieuError(
        500,
        'MINIGAME_SAVE_FAILED',
        `${uiEm('ui_warn')} LỖI LƯU TRẠNG THÁI THÚ TRIỀU`,
        '• **Hệ Thống Tạm Gián Đoạn:** Chưa thể ghi nhận kết quả lượt chơi lúc này. Toàn bộ trạng thái được giữ nguyên, đạo hữu vui lòng thử lại sau giây lát!',
      ),
    };
  }
  const committedUpdatedAt = saveRes.row?.updated_at ?? null;

  // Step 2: Credit flat LT via atomic ledger; on non-ambiguous failure -> compensating CAS rollback of user_pet_minigames!
  let newBalance = null;
  if (safeLt > 0) {
    let ltRes = null;
    try {
      ltRes = await adjustUserLinhThachAtomic(uid, safeLt, { client: db });
    } catch (err) {
      console.error('[ThuTrieu] adjustUserLinhThachAtomic failed:', err?.message || err);
      if (!isAmbiguousNetworkError(err)) {
        await restoreMinigameRowSafe(db, prevRowSnapshot, committedUpdatedAt);
      } else {
        console.error('[ThuTrieu] CRITICAL ambiguous LT timeout after CAS commit — NOT reverting minigame row:', uid, safeLt);
      }
      return {
        ok: false,
        errorRes: thuTrieuError(
          500,
          'MINIGAME_LT_CREDIT_FAILED',
          `${uiEm('ui_warn')} LỖI CỘNG THƯỞNG LINH THẠCH`,
          '• **Đã Hoàn Tác An Toàn:** Gặp lỗi kết nối khi chuyển Linh Thạch, phiên chơi của bạn đã được khôi phục nguyên vẹn!',
        ),
      };
    }
    if (!ltRes?.ok) {
      if (!isAmbiguousNetworkError(ltRes?.error)) {
        await restoreMinigameRowSafe(db, prevRowSnapshot, committedUpdatedAt);
      } else {
        console.error('[ThuTrieu] CRITICAL ambiguous LT error after CAS commit — NOT reverting minigame row:', uid, safeLt, ltRes?.error);
      }
      return {
        ok: false,
        errorRes: thuTrieuError(
          500,
          ltRes?.error || 'MINIGAME_LT_CREDIT_FAILED',
          `${uiEm('ui_warn')} LỖI CỘNG THƯỞNG LINH THẠCH`,
          `• **Đã Hoàn Tác An Toàn:** Không thể cộng Linh Thạch lúc này, phiên chơi của bạn đã được khôi phục nguyên vẹn!`,
        ),
      };
    }
    newBalance = ltRes.newBalance ?? null;
  }

  // Step 3: Grant bonus drops / hatch chest items via grantInventoryItemCapped (defensive post-credit guard)
  const grantedDrops = [];
  let anyInvGranted = false;
  for (const drop of drops) {
    if (!drop?.item_id || Number(drop.qty || 0) <= 0) continue;
    try {
      const gRes = await grantInventoryItemCapped(db, uid, drop.item_id, Number(drop.qty));
      if (gRes && gRes.ok === false) {
        console.warn(
          `[thuTrieuService] Post-credit grantInventoryItemCapped returned error for uid=${uid} item=${drop.item_id}:`,
          gRes.error || 'GRANT_FAILED',
        );
        grantedDrops.push({
          item_id: drop.item_id,
          requested_qty: Number(drop.qty),
          granted_qty: 0,
          capped: Boolean(gRes?.capped),
          failed: true,
        });
        continue;
      }
      const grantedQty = Math.max(0, Number(gRes?.grantedQty || 0));
      if (grantedQty > 0) anyInvGranted = true;
      grantedDrops.push({
        item_id: drop.item_id,
        requested_qty: Number(drop.qty),
        granted_qty: grantedQty,
        capped: Boolean(gRes?.capped),
      });
    } catch (dropErr) {
      console.warn(
        `[thuTrieuService] Post-credit grantInventoryItemCapped failed for uid=${uid} item=${drop.item_id}:`,
        dropErr?.message || dropErr,
      );
      grantedDrops.push({
        item_id: drop.item_id,
        requested_qty: Number(drop.qty),
        granted_qty: 0,
        capped: false,
        failed: true,
      });
    }
  }
  if (anyInvGranted) {
    try {
      invalidateInventoryCache(uid);
    } catch (cacheErr) {
      console.warn('[thuTrieuService] invalidateInventoryCache failed:', cacheErr?.message || cacheErr);
    }
  }

  // Step 4: Pet companionship reward (-3 discontent, +12 bond points) (defensive post-credit guard)
  const fallbackDisc = targetPet ? Math.max(0, Math.min(100, Number(targetPet.discontent || 0))) : null;
  const fallbackPts = targetPet ? Math.max(0, Number(targetPet.affection_points || 0)) : null;
  const fallbackTier = targetPet ? computeBondTierState(targetPet).tier : null;
  let petSynergy = {
    pet_id: null,
    discontent_before: fallbackDisc,
    discontent_after: fallbackDisc,
    discontent_reduced: 0,
    bond_points_added: 0,
    affection_points: fallbackPts,
    bond_points: fallbackPts,
    affection_tier: fallbackTier,
  };
  if (targetPet && targetPet.pet_id !== undefined && targetPet.pet_id !== null) {
    try {
      const curDisc = Math.max(0, Math.min(100, Number(targetPet.discontent || 0)));
      const nextDisc = Math.max(0, curDisc - THU_TRIEU_CONSTANTS.COMPLETION_DISCONTENT_REDUCE);
      const curBondState = computeBondTierState(targetPet);
      const curPts = Math.max(0, Number(targetPet.affection_points || 0));
      const nextPts = Math.min(curBondState.maxPoints, curPts + THU_TRIEU_CONSTANTS.COMPLETION_BOND_ADD);
      const nextTierState = computeBondTierState(targetPet, nextPts);

      const petUpdRes = await db
        .from('user_pets')
        .update({
          discontent: nextDisc,
          affection_points: nextPts,
          affection_tier: nextTierState.tier,
        })
        .eq('pet_id', targetPet.pet_id);

      if (petUpdRes?.error) {
        console.warn(
          `[thuTrieuService] Post-credit user_pets.update returned error for uid=${uid} pet_id=${targetPet.pet_id}:`,
          petUpdRes.error?.message || petUpdRes.error,
        );
        petSynergy = {
          ...petSynergy,
          failed: true,
        };
      } else {
        petSynergy = {
          pet_id: targetPet.pet_id,
          discontent_before: curDisc,
          discontent_after: nextDisc,
          discontent_reduced: curDisc - nextDisc,
          bond_points_added: nextPts - curPts,
          affection_points: nextPts,
          bond_points: nextPts,
          affection_tier: nextTierState.tier,
        };
      }
    } catch (petErr) {
      console.warn(
        `[thuTrieuService] Post-credit user_pets.update threw for uid=${uid} pet_id=${targetPet.pet_id}:`,
        petErr?.message || petErr,
      );
      petSynergy = {
        ...petSynergy,
        failed: true,
      };
    }
  }

  // Step 5: Động Phủ synergy (-18% Trọc Khí vent + +2h +10% LT speed buff, capped 6h) (defensive post-credit guard)
  let dongPhuSynergy = null;
  try {
    const ventRes = await ventTrocKhiFromMinigame(uid, {
      ventPct: THU_TRIEU_CONSTANTS.COMPLETION_VENT_PCT,
      buffHours: THU_TRIEU_CONSTANTS.COMPLETION_BUFF_HOURS,
      now,
      supabase: db,
    });
    if (ventRes?.success) {
      dongPhuSynergy = {
        prev_troc_khi_pct: ventRes.prev_troc_khi_pct,
        troc_khi_pct: ventRes.troc_khi_pct,
        vented_pct: ventRes.vented_pct,
        minigame_buff_until: ventRes.minigame_buff_until,
      };
    } else if (ventRes?.error) {
      console.warn(
        `[thuTrieuService] Post-credit ventTrocKhiFromMinigame non-success for uid=${uid}:`,
        ventRes.error,
      );
    }
  } catch (ventErr) {
    console.warn(
      `[thuTrieuService] Post-credit ventTrocKhiFromMinigame threw for uid=${uid}:`,
      ventErr?.message || ventErr,
    );
  }

  await trackQuestActivity(uid, { minigameDelta: 1, now }).catch(() => {});

  return {
    ok: true,
    savedRow: saveRes.row,
    newBalance,
    grantedDrops,
    petSynergy,
    dongPhuSynergy,
  };
}

function formatSynergySubLines(synergy, targetPet) {
  const lines = [];
  if (synergy.dongPhuSynergy) {
    const dp = synergy.dongPhuSynergy;
    lines.push(
      `\u00A0\u00A0↳ ${em('dp_troc_khi')} **Tịnh Hóa Động Phủ:** Xả **-18% Trọc Khí** (\`${Number(dp.prev_troc_khi_pct || 0).toFixed(1)}%\` → **\`${Number(dp.troc_khi_pct || 0).toFixed(1)}%\`**) & kích hoạt **+10% Linh Thạch Động Phủ** trong **2 giờ**`,
    );
  }
  if (targetPet && synergy.petSynergy?.pet_id !== null) {
    const ps = synergy.petSynergy;
    lines.push(
      `\u00A0\u00A0↳ ${resolvePetIcon(targetPet)} **Tâm Giao Linh Thú:** **+${ps.bond_points_added} Điểm Thiện Cảm** & giảm **-${ps.discontent_reduced}% Khó Chịu** *(còn \`${ps.discontent_after}%\`)*`,
    );
  }
  if (lines.length === 0) {
    lines.push(
      `\u00A0\u00A0↳ ${em('su_sparkle')} **Bảo Toàn Thưởng Chính:** Đã chốt Linh Thạch vào ví; cộng hưởng phụ Động Phủ / Linh Thú tạm hoãn nhịp này`,
    );
  }
  return lines;
}

export function getThuTrieuCatalogSummary() {
  return {
    success: true,
    status: 200,
    constants: THU_TRIEU_CONSTANTS,
    wave_config: {
      checkpoints: THU_TRIEU_WAVE_CONFIG.WAVE_CHECKPOINTS,
      lt_reward_by_wave: THU_TRIEU_WAVE_CONFIG.LT_REWARD_BY_WAVE,
      defeat_lt_ratio: THU_TRIEU_WAVE_CONFIG.DEFEAT_LT_RATIO,
      defeat_min_lt: THU_TRIEU_WAVE_CONFIG.DEFEAT_MIN_LT,
      boss_templates: THU_TRIEU_WAVE_CONFIG.BOSS_TEMPLATES,
    },
    au_linh_codex: {
      cap_pct: AU_LINH_CODEX_CAP_PCT,
      total_species: AU_LINH_CODEX_SPECIES.length,
      species: AU_LINH_CODEX_SPECIES,
    },
    egg_rare_chest_pools: EGG_RARE_CHEST_POOLS,
    van_du_encounters_count: VAN_DU_ENCOUNTERS.length,
  };
}

export async function getThuTrieuHub(userId, opts = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) {
    return thuTrieuError(400, 'INVALID_USER_ID', `${uiEm('ui_warn')} LỖI ĐỊNH DANH`, 'ID người dùng không hợp lệ.');
  }
  const db = getDb(opts);
  if (!db) {
    return thuTrieuError(503, 'DB_UNAVAILABLE', `${uiEm('ui_warn')} HỆ THỐNG TẠM BẬN`, 'Cơ sở dữ liệu chưa sẵn sàng.');
  }

  const now = toNowDate(opts.now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;

  return withGlobalUserLock(uid, async () => {
    const [{ userRow, activePet }, row] = await Promise.all([
      fetchUserAndPetsContext(db, uid),
      fetchOrInitMinigameRow(db, uid, nowIso),
    ]);
    if (!userRow) {
      return thuTrieuError(404, 'USER_NOT_FOUND', `${uiEm('ui_warn')} CHƯA CÓ HỒ SƠ`, 'Không tìm thấy hồ sơ tu sĩ.');
    }

    const todayVn = getVnDateKeyLocal(now);
    const weekKey = getVnIsoWeekKey(now);
    const playsToday = row.play_date_vn === todayVn ? Math.max(0, Number(row.plays_today || 0)) : 0;
    const playsRemaining = Math.max(0, THU_TRIEU_CONSTANTS.PLAYS_PER_DAY - playsToday);

    const nextMs = row.next_available_at ? Date.parse(row.next_available_at) : NaN;
    const cdRemainingMs = Number.isFinite(nextMs) && nextMs > nowMs ? nextMs - nowMs : 0;

    // Ensure visible egg_pref_action & egg_element remain stable at 0/5 unless activePet actually changed
    const { nest: eggNest, shouldPersist: shouldPersistEggNest } = ensureEggNestForPet(row, activePet, rng);
    if (shouldPersistEggNest && activePet) {
      row.active_run_json = row.active_mode
        ? { ...(row.active_run_json || {}), egg_nest: eggNest }
        : { egg_nest: eggNest };
      await persistMinigameRow(db, row, nowIso);
    }

    const codexEntries = normalizeAuLinhCodexEntries(row.au_linh_codex_json);
    const auLinhBonusPct = Number((computeAuLinhCodexBonusPct(codexEntries) * 100).toFixed(1));
    const weeklyBest = row.wave_week_key === weekKey ? Number(row.highest_wave_week || 0) : 0;
    const alltimeBest = Number(row.highest_wave_alltime || 0);

    const petLine = activePet
      ? `• **Linh Thú Đồng Hành:** ${resolvePetIcon(activePet)} **${resolvePetDisplayName(activePet)}** • ${elementEmoji(resolvePetElement(activePet))} **${resolvePetElement(activePet)}** *(Lv.${activePet.level || 1} • ${activePet.star || 1}★ • Khó Chịu \`${Number(activePet.discontent || 0)}%\`)*`
      : `• **Linh Thú Đồng Hành:** *Chưa chọn Linh Thú xuất chiến — hãy dùng \`/linhthu\` trước khi chơi!*`;

    const quotaStatus = cdRemainingMs > 0
      ? `Hồi sức còn **${formatDurationRemainingVi(cdRemainingMs)}**`
      : (playsRemaining > 0 ? `${uiEm('ui_check')} **Sẵn sàng khai cuộc**` : 'Đã hết lượt hôm nay');

    const activeModeLine = row.active_mode
      ? `• **Phiên Đang Mở:** **« ${ACTIVE_MODE_LABELS_VI[row.active_mode] || row.active_mode} »** *(Linh Thú khóa: \`#${row.active_run_json?.locked_pet_id ?? row.locked_pet_id}\`)*`
      : `• **Trạng Thái Phiên:** Chưa có phiên khóa — tự do chọn **1 trong 4 chế độ** bên dưới`;

    const lines = [
      petLine,
      `• **Hạn Mức & Hồi Sức (${todayVn} UTC+7):** Đã chơi **\`${playsToday}/${THU_TRIEU_CONSTANTS.PLAYS_PER_DAY}\`** lượt • ${quotaStatus}`,
      activeModeLine,
      `• **4 Chế Độ Du Ngoạn Linh Thú** *(Mỗi lượt hoàn tất xả \`-18% Trọc Khí\` & buff \`+10% LT Động Phủ\` 2h)*:`,
      `\u00A0\u00A0↳ ${em('thutrieu_wave')} **1. Thú Triều Sinh Tồn:** Vượt chặng 5 đợt bất tận (\`360–600 LT\` + vật phẩm mốc W15+) • Kỷ lục tuần \`${weekKey}\`: **Đợt ${weeklyBest}** *(Mọi thời đại: **Đợt ${alltimeBest}**)*`,
      `\u00A0\u00A0↳ ${em('thutrieu_egg')} **2. Ấp Linh Đản & Dưỡng Ấu Thú:** Tiến độ ổ trứng **\`${row.egg_progress}/5\`** *(Hệ **${eggNest.egg_element}** đang thích: **${EGG_CARE_LABELS_VI[eggNest.egg_pref_action]}** \`+45 LT\`)*`,
      `\u00A0\u00A0↳ ${em('thutrieu_vandu')} **3. Vân Du Tầm Bảo:** Hành trình 3 bước kỳ ngộ (\`380–570 LT\`), kích hoạt **Huyết Mạch Tộc Thú / Tinh Linh Elf** tất thắng tối đa`,
      `\u00A0\u00A0↳ ${em('thutrieu_hodao')} **4. Hộ Đạo Trấn Mạch:** Phái Linh Thú trấn mạch **25 phút** rảnh tay (\`380–560 LT\` + \`12%\` rơi linh dược / đá sao)`,
      `• **Sổ Ấu Linh Cộng Hưởng Động Phủ:** Đã mở **\`${codexEntries.length}/${AU_LINH_CODEX_SPECIES.length}\`** loài • Tăng vĩnh viễn **\`+${auLinhBonusPct}% / +5.0%\`** tốc độ Linh Thạch \`/dongphu\` *(Đã ấp nở: \`${row.egg_hatched_total}\` trứng)*`,
    ];

    const desc = lines.join('\n');
    return {
      success: true,
      status: 200,
      user_id: uid,
      play_date_vn: todayVn,
      plays_date_key: todayVn,
      plays_today: playsToday,
      plays_remaining: playsRemaining,
      plays_max: THU_TRIEU_CONSTANTS.PLAYS_PER_DAY,
      next_available_at: row.next_available_at,
      cooldown_remaining_seconds: Math.ceil(cdRemainingMs / 1000),
      active_mode: row.active_mode,
      locked_pet_id: row.active_mode ? (Number(row.active_run_json?.locked_pet_id ?? row.locked_pet_id) || null) : null,
      active_run: row.active_mode ? row.active_run_json : null,
      egg: {
        egg_progress: Number(row.egg_progress || 0),
        egg_steps_to_hatch: 5,
        egg_hatched_total: Number(row.egg_hatched_total || 0),
        total_eggs_hatched: Number(row.egg_hatched_total || 0),
        ...eggNest,
      },
      au_linh_codex: {
        unlocked_count: codexEntries.length,
        total_species: AU_LINH_CODEX_SPECIES.length,
        bonus_lt_pct: auLinhBonusPct,
        entries: codexEntries,
      },
      wave_records: {
        wave_week_key: weekKey,
        highest_wave_week: weeklyBest,
        highest_wave_alltime: alltimeBest,
      },
      title: `${em('thutrieu_wave')} ĐÀI THÚ TRIỀU & DU NGOẠN LINH THÚ`,
      description: desc,
      message: desc,
      color: '#f59e0b',
    };
  });
}

// ============================================================================
// MODE 1 — « THÚ TRIỀU SINH TỒN » (Endless Wave Survival)
// ============================================================================

function formatWaveActiveEmbed(run, { headerNote = '', resumed = false } = {}) {
  const boss = run.next_boss;
  const counterActive = doesElementCounterBoss(run.pet_element, boss.element);
  const lt = em('su_linhthach');
  const lines = [];
  if (headerNote) lines.push(`• **Diễn Biến Chặng Trước:** ${headerNote}`);
  lines.push(
    `• **Chiến Thú Xuất Trận${resumed ? ' (Tiếp Tục Phiên)' : ''}:** ${petEmoji(run.pet_type, em('su_pet_paw'), Boolean(run.is_evolved), Boolean(run.is_hon_nguyen))} **${run.pet_name}** • ${elementEmoji(run.pet_element)} **${run.pet_element}** *(Chiến Lực Chuẩn Hóa: \`${run.power_score}\`)*`,
    `• **Trạng Thái Sinh Tồn:** Đã vượt **Đợt ${run.current_wave}** • Sinh Lực **\`${run.hp_pct}%\`** • Nộ Khí **\`${run.rage_pct}%\`** • Tích lũy **${run.accumulated_lt.toLocaleString('vi-VN')}** ${lt}`,
    `• **Thú Vương Chặng Kế (Đợt ${run.current_wave + 1}–${boss.wave}):** ${elementEmoji(boss.element)} **${boss.name}** *(Hệ **${boss.element}** • Đặc tính: **${boss.trait}**)*`,
    `\u00A0\u00A0↳ ${boss.trait_desc}${counterActive ? ' — **Hệ của bạn đang KHẮC CHẾ Thú Vương (-35% sát thương khi Công Phá)!**' : ''}`,
    `• **Chọn Thẻ Chiến Thuật Vượt Chặng:**`,
    `\u00A0\u00A0↳ **Công Phá (\`strike\`):** \`+25%\` Uy Lực & \`+25 Nộ\`${counterActive ? ' • **Khắc hệ: -35% sát thương nhận!**' : ''}`,
    `\u00A0\u00A0↳ **Thủ Vững (\`guard\`):** Giảm \`-45%\` sát thương nhận & tích \`+35 Nộ\``,
    `\u00A0\u00A0↳ **Bộc Phát (\`burst\`):** Tiêu \`50 Nộ\` *(hiện có \`${run.rage_pct}\`)*, hồi ngay \`+35% HP\` trước giao tranh & giảm \`-30%\` sát thương nhận`,
    ...(run.current_wave >= 5
      ? [`\u00A0\u00A0↳ **Rút Lui Bảo Toàn (\`retreat\`):** Kết thúc ngay và nhận trọn **100% (${run.accumulated_lt.toLocaleString('vi-VN')} LT)** + vật phẩm đã nhặt!`]
      : []),
  );
  return lines.join('\n');
}

export async function startWaveSurvival(userId, opts = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) return thuTrieuError(400, 'INVALID_USER_ID', `${uiEm('ui_warn')} LỖI ĐỊNH DANH`, 'ID người dùng không hợp lệ.');
  const db = getDb(opts);
  if (!db) return thuTrieuError(503, 'DB_UNAVAILABLE', `${uiEm('ui_warn')} HỆ THỐNG TẠM BẬN`, 'Cơ sở dữ liệu chưa sẵn sàng.');

  const now = toNowDate(opts.now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;

  return withGlobalUserLock(uid, async () => {
    const [{ userRow, activePet, activeExplorerPetIds }, row] = await Promise.all([
      fetchUserAndPetsContext(db, uid),
      fetchOrInitMinigameRow(db, uid, nowIso),
    ]);
    if (!userRow) return thuTrieuError(404, 'USER_NOT_FOUND', `${uiEm('ui_warn')} CHƯA CÓ HỒ SƠ`, 'Không tìm thấy hồ sơ tu sĩ.');

    if (row.active_mode === 'wave' && row.active_run_json) {
      const desc = formatWaveActiveEmbed(row.active_run_json, { resumed: true });
      return {
        success: true,
        status: 200,
        resumed: true,
        reused_active_session: true,
        active_mode: 'wave',
        locked_pet_id: Number(row.active_run_json.locked_pet_id ?? row.locked_pet_id),
        run: row.active_run_json,
        title: `${em('thutrieu_wave')} THÚ TRIỀU SINH TỒN — ĐỢT ${row.active_run_json.current_wave}`,
        description: desc,
        message: desc,
        color: '#f59e0b',
      };
    }
    if (row.active_mode) {
      return buildActiveRunConflictError(row.active_mode);
    }

    const petErr = validateActivePetReady(activePet, activeExplorerPetIds);
    if (petErr) return petErr;

    const { err: quotaErr, todayVn, playsToday } = validateNewPlayQuotaAndCooldown(row, now);
    if (quotaErr) return quotaErr;

    const powerScore = await computeSoftNormalizedWavePower(db, userRow, activePet);
    const petElement = resolvePetElement(activePet);
    const petTier = resolvePetBudgetTierKey(activePet);
    const petName = resolvePetDisplayName(activePet);
    const nextBoss = pickWaveBossForMilestone(5, '', rng);
    const eggNest = extractEggNest(row);

    const runState = {
      mode: 'wave',
      locked_pet_id: Number(activePet.pet_id),
      pet_type: activePet.pet_type,
      pet_name: petName,
      pet_element: petElement,
      pet_tier: petTier,
      is_evolved: Boolean(activePet.is_evolved),
      is_hon_nguyen: Boolean(activePet.is_hon_nguyen || activePet.hon_nguyen_at),
      power_score: powerScore,
      current_wave: 0,
      hp_pct: 100,
      rage_pct: 30,
      next_boss: nextBoss,
      accumulated_lt: 0,
      drops: [],
      started_at: nowIso,
      ...(eggNest ? { egg_nest: eggNest } : {}),
    };

    const nextAvailableIso = new Date(nowMs + THU_TRIEU_CONSTANTS.COOLDOWN_MINUTES * 60_000).toISOString();
    row.play_date_vn = todayVn;
    row.plays_today = playsToday + 1;
    row.next_available_at = nextAvailableIso;
    row.active_mode = 'wave';
    row.locked_pet_id = Number(activePet.pet_id);
    row.active_run_json = runState;

    const saveRes = await persistMinigameRow(db, row, nowIso);
    if (!saveRes.ok) {
      return thuTrieuError(500, 'WAVE_START_SAVE_FAILED', `${uiEm('ui_warn')} LỖI KHỞI TẠO`, saveRes.error);
    }

    const desc = formatWaveActiveEmbed(runState);
    return {
      success: true,
      status: 200,
      resumed: false,
      active_mode: 'wave',
      locked_pet_id: Number(activePet.pet_id),
      plays_today: row.plays_today,
      next_available_at: nextAvailableIso,
      run: runState,
      title: `${em('thutrieu_wave')} THÚ TRIỀU SINH TỒN — KHAI CHIẾN ĐỢT 1–5`,
      description: desc,
      message: desc,
      color: '#f59e0b',
    };
  });
}

function updateWaveRecordsInPlace(row, reachedWave, now) {
  const weekKey = getVnIsoWeekKey(now);
  const nowIso = now.toISOString();
  const prevWeekBest = row.wave_week_key === weekKey ? Math.max(0, Number(row.highest_wave_week || 0)) : 0;
  let isNewWeeklyBest = false;

  if (row.wave_week_key !== weekKey) {
    row.wave_week_key = weekKey;
    row.highest_wave_week = reachedWave;
    row.highest_wave_week_at = reachedWave > 0 ? nowIso : null;
    isNewWeeklyBest = reachedWave > 0;
  } else if (reachedWave > prevWeekBest) {
    row.highest_wave_week = reachedWave;
    row.highest_wave_week_at = nowIso;
    isNewWeeklyBest = true;
  }

  let isNewAlltimeBest = false;
  if (reachedWave > Math.max(0, Number(row.highest_wave_alltime || 0))) {
    row.highest_wave_alltime = reachedWave;
    isNewAlltimeBest = true;
  }

  return { weekKey, isNewWeeklyBest, isNewAlltimeBest };
}

export async function actWaveSurvival(userId, rawAction, opts = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) return thuTrieuError(400, 'INVALID_USER_ID', `${uiEm('ui_warn')} LỖI ĐỊNH DANH`, 'ID người dùng không hợp lệ.');
  const db = getDb(opts);
  if (!db) return thuTrieuError(503, 'DB_UNAVAILABLE', `${uiEm('ui_warn')} HỆ THỐNG TẠM BẬN`, 'Cơ sở dữ liệu chưa sẵn sàng.');

  const action = String(rawAction || '').trim().toLowerCase();
  if (!['strike', 'guard', 'burst', 'retreat'].includes(action)) {
    return thuTrieuError(
      400,
      'INVALID_WAVE_ACTION',
      `${uiEm('ui_warn')} THẺ CHIẾN THUẬT KHÔNG HỢP LỆ`,
      'Chỉ chấp nhận một trong 4 hành động: `strike` (Công Phá), `guard` (Thủ Vững), `burst` (Bộc Phát), hoặc `retreat` (Rút Lui).',
    );
  }

  const now = toNowDate(opts.now);
  const nowIso = now.toISOString();
  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;

  return withGlobalUserLock(uid, async () => {
    const [{ allPets, activePet }, row] = await Promise.all([
      fetchUserAndPetsContext(db, uid),
      fetchOrInitMinigameRow(db, uid, nowIso),
    ]);

    if (!row.active_mode) {
      return thuTrieuError(
        400,
        'NO_ACTIVE_RUN',
        `${uiEm('ui_warn')} CHƯA CÓ PHIÊN THÚ TRIỀU`,
        'Hiện không có phiên **Thú Triều Sinh Tồn** nào đang mở. Hãy bắt đầu lượt mới tại `/thutrieu`!',
      );
    }
    if (row.active_mode !== 'wave') {
      return buildActiveRunConflictError(row.active_mode);
    }

    const prevSnapshot = sanitizeMinigameDbRow(row, row.updated_at ?? null);
    const run = {
      ...(row.active_run_json || {}),
      drops: Array.isArray(row.active_run_json?.drops) ? [...row.active_run_json.drops] : [],
    };
    const lockedPet = allPets.find((p) => String(p.pet_id) === String(run.locked_pet_id)) || activePet || null;
    const curWave = Math.max(0, Math.floor(Number(run.current_wave || 0)));

    // Branch 1: Voluntary Retreat (allowed once current_wave >= 5)
    if (action === 'retreat') {
      if (curWave < 5) {
        return thuTrieuError(
          400,
          'RETREAT_REQUIRES_WAVE_5',
          `${uiEm('ui_warn')} CHƯA ĐẠT MỐC RÚT LUI`,
          'Bạn cần vượt qua tối thiểu **Đợt 5** trước khi có thể **Rút Lui Bảo Toàn**!',
          { current_wave: curWave },
        );
      }

      const earnedLt = Math.max(0, Math.floor(Number(run.accumulated_lt || getWaveSurvivalLtReward(curWave))));
      const eggNest = extractEggNest(row);
      const nextRow = {
        ...row,
        active_mode: null,
        locked_pet_id: null,
        active_run_json: buildClearedActiveRunJson(eggNest),
      };
      const rec = updateWaveRecordsInPlace(nextRow, curWave, now);

      const syn = await completeMinigameTurn({
        db,
        uid,
        prevRowSnapshot: prevSnapshot,
        nextRow,
        earnedLt,
        drops: run.drops,
        targetPet: lockedPet,
        now,
      });
      if (!syn.ok) return syn.errorRes;

      const lt = em('su_linhthach');
      const dropsTxt = run.drops.length > 0
        ? ` • Chiến lợi phẩm: ${run.drops.map((d) => formatRewardItemLabel(d.item_id, d.qty)).join(' + ')}`
        : '';
      const lines = [
        `• **Chiến Thú Khải Hoàn:** ${petEmoji(run.pet_type, em('su_pet_paw'), Boolean(run.is_evolved), Boolean(run.is_hon_nguyen))} **${run.pet_name}** đã rút lui an toàn ở **Đợt ${curWave}** *(HP còn \`${run.hp_pct}%\`)*`,
        `• **Thưởng Thú Triều (100% Bảo Toàn):** **+${earnedLt.toLocaleString('vi-VN')}** ${lt}${dropsTxt}`,
        `• **Kỷ Lục Tuần (${rec.weekKey}):** **Đợt ${nextRow.highest_wave_week}**${rec.isNewWeeklyBest ? ' *(Kỷ lục tuần mới!)*' : ''} • Mọi thời đại: **Đợt ${nextRow.highest_wave_alltime}**`,
        `• **Cộng Hưởng Động Phủ & Linh Thú:**`,
        ...formatSynergySubLines(syn, lockedPet),
      ];
      const desc = lines.join('\n');

      return {
        success: true,
        status: 200,
        finished: true,
        outcome: 'retreat',
        reached_wave: curWave,
        earned_lt: earnedLt,
        bonus_drops: syn.grantedDrops,
        new_balance: syn.newBalance,
        wave_records: {
          wave_week_key: rec.weekKey,
          highest_wave_week: nextRow.highest_wave_week,
          highest_wave_alltime: nextRow.highest_wave_alltime,
        },
        dong_phu_synergy: syn.dongPhuSynergy,
        pet_synergy: syn.petSynergy,
        title: `${em('thutrieu_wave')} KHẢI HOÀN THÚ TRIỀU — VƯỢT ĐỢT ${curWave}`,
        description: desc,
        message: desc,
        color: '#10b981',
      };
    }

    // Branch 2: Combat Card ('strike' | 'guard' | 'burst')
    let hpPct = Math.max(1, Math.min(100, Number(run.hp_pct || 100)));
    let ragePct = Math.max(0, Math.min(100, Number(run.rage_pct || 0)));

    if (action === 'burst' && ragePct < 50) {
      return thuTrieuError(
        400,
        'INSUFFICIENT_RAGE',
        `${uiEm('ui_warn')} CHƯA ĐỦ NỘ KHÍ BỘC PHÁT`,
        [
          `• **Nộ Khí Hiện Tại:** **\`${ragePct}/50\`** *(cần tối thiểu \`50 Nộ\` để thi triển **Bộc Phát**).*`,
          `• **Gợi Ý:** Chọn **Công Phá (\`+25 Nộ\`)** hoặc **Thủ Vững (\`+35 Nộ\`)** để tích đủ nộ khí trước nhé!`,
        ],
        { rage_pct: ragePct, required_rage_pct: 50, current_wave: curWave },
      );
    }

    const nextWave = curWave + THU_TRIEU_CONSTANTS.WAVE_STEP_SIZE; // +5
    const boss = run.next_boss || pickWaveBossForMilestone(nextWave, '', rng);
    const { reqScore, baseDmg } = getWaveChunkDifficulty(nextWave);
    const powerScore = Math.max(100, Number(run.power_score || 125));
    const hasCounter = doesElementCounterBoss(run.pet_element, boss.element);

    let effectivePower = powerScore;
    let actionDmgMult = 1.0;
    let healedPct = 0;

    if (action === 'strike') {
      effectivePower = powerScore * 1.25;
      actionDmgMult = hasCounter ? 0.65 : 1.0;
      ragePct = Math.min(100, ragePct + 25);
    } else if (action === 'guard') {
      effectivePower = powerScore * 0.95;
      actionDmgMult = 0.55;
      ragePct = Math.min(100, ragePct + 35);
    } else if (action === 'burst') {
      ragePct = Math.max(0, ragePct - 50);
      const prevHp = hpPct;
      hpPct = Math.min(100, hpPct + 35);
      healedPct = hpPct - prevHp;
      effectivePower = powerScore * 1.35;
      actionDmgMult = 0.70;
    }

    if (boss.favored_action && boss.favored_action === action) {
      actionDmgMult *= 0.90;
    }

    const pressureRatio = reqScore / Math.max(50, effectivePower);
    const scaledRawDmg = Math.min(220, Math.max(5, baseDmg * Math.pow(pressureRatio, 1.35)));
    const chunkDamage = Math.max(4, Math.round(scaledRawDmg * actionDmgMult));
    const hpAfter = hpPct - chunkDamage;

    // Sub-branch 2A: Defeated mid-chunk (`hpAfter <= 0`) -> auto-finish with 75% safety floor (>= 550 LT)!
    if (hpAfter <= 0) {
      const frac = Math.max(0, Math.min(0.999, hpPct / Math.max(1, chunkDamage)));
      const partialWaves = Math.max(1, Math.min(4, Math.floor(frac * 4) + 1));
      const reachedWave = curWave + partialWaves;
      const milestoneLt = Math.max(0, Number(run.accumulated_lt || getWaveSurvivalLtReward(curWave)));
      const earnedLt = Math.max(
        THU_TRIEU_CONSTANTS.DEFEAT_MIN_LT, // 550
        Math.floor(milestoneLt * THU_TRIEU_CONSTANTS.DEFEAT_LT_RATIO), // floor(milestoneLt * 0.75)
      );

      const eggNest = extractEggNest(row);
      const nextRow = {
        ...row,
        active_mode: null,
        locked_pet_id: null,
        active_run_json: buildClearedActiveRunJson(eggNest),
      };
      const rec = updateWaveRecordsInPlace(nextRow, reachedWave, now);

      const syn = await completeMinigameTurn({
        db,
        uid,
        prevRowSnapshot: prevSnapshot,
        nextRow,
        earnedLt,
        drops: run.drops,
        targetPet: lockedPet,
        now,
      });
      if (!syn.ok) return syn.errorRes;

      const lt = em('su_linhthach');
      const dropsTxt = run.drops.length > 0
        ? ` • Chiến lợi phẩm giữ lại: ${run.drops.map((d) => formatRewardItemLabel(d.item_id, d.qty)).join(' + ')}`
        : '';
      const lines = [
        `• **Kết Quả Sinh Tồn:** ${petEmoji(run.pet_type, em('su_pet_paw'), Boolean(run.is_evolved), Boolean(run.is_hon_nguyen))} **${run.pet_name}** kiệt sức tại **Đợt ${reachedWave}** trước uy áp của **${boss.name}** *(Sát thương chặng \`-${chunkDamage}% HP\`)*`,
        `• **Bảo Hiểm Hộ Thân (75% • Sàn 320 LT):** Nhận **+${earnedLt.toLocaleString('vi-VN')}** ${lt}${dropsTxt}`,
        `• **Kỷ Lục Tuần (${rec.weekKey}):** **Đợt ${nextRow.highest_wave_week}**${rec.isNewWeeklyBest ? ' *(Kỷ lục tuần mới!)*' : ''} • Mọi thời đại: **Đợt ${nextRow.highest_wave_alltime}**`,
        `• **Cộng Hưởng Động Phủ & Linh Thú:**`,
        ...formatSynergySubLines(syn, lockedPet),
      ];
      const desc = lines.join('\n');

      return {
        success: true,
        status: 200,
        finished: true,
        outcome: 'defeat',
        reached_wave: reachedWave,
        cleared_wave: curWave,
        earned_lt: earnedLt,
        bonus_drops: syn.grantedDrops,
        new_balance: syn.newBalance,
        wave_records: {
          wave_week_key: rec.weekKey,
          highest_wave_week: nextRow.highest_wave_week,
          highest_wave_alltime: nextRow.highest_wave_alltime,
        },
        dong_phu_synergy: syn.dongPhuSynergy,
        pet_synergy: syn.petSynergy,
        title: `${em('thutrieu_wave')} KẾT THÚC THÚ TRIỀU — DỪNG BƯỚC TẠI ĐỢT ${reachedWave}`,
        description: desc,
        message: desc,
        color: '#f59e0b',
      };
    }

    // Sub-branch 2B: Cleared 5-wave chunk (`nextWave`)!
    const nextAccumulatedLt = getWaveSurvivalLtReward(nextWave); // 360..600 capped
    let newlyDropped = null;
    const dropChance = getWaveBonusDropChance(nextWave);
    if (dropChance > 0 && run.drops.length < THU_TRIEU_CONSTANTS.MAX_WAVE_BONUS_DROPS && rng() < dropChance) {
      const rolled = rollWeightedDrop(THU_TRIEU_WAVE_CONFIG.BONUS_DROP_POOL, rng);
      if (rolled) {
        newlyDropped = { item_id: rolled.item_id, qty: Number(rolled.qty || 1) };
        run.drops.push(newlyDropped);
      }
    }

    const upcomingBoss = pickWaveBossForMilestone(nextWave + 5, boss.boss_id, rng);
    const updatedRun = {
      ...run,
      current_wave: nextWave,
      hp_pct: hpAfter,
      rage_pct: ragePct,
      accumulated_lt: nextAccumulatedLt,
      next_boss: upcomingBoss,
      drops: run.drops,
    };

    row.active_run_json = updatedRun;
    const saveRes = await persistMinigameRow(db, row, nowIso);
    if (!saveRes.ok) {
      return thuTrieuError(500, 'WAVE_STEP_SAVE_FAILED', `${uiEm('ui_warn')} LỖI CẬP NHẬT CHẶNG`, saveRes.error);
    }

    const healNote = healedPct > 0 ? `Hồi \`+${healedPct}% HP\`, ` : '';
    const dropNote = newlyDropped ? ` • Nhặt thêm ${formatRewardItemLabel(newlyDropped.item_id, newlyDropped.qty)}!` : '';
    const headerNote = `Đánh bại **${boss.name}** ở **Đợt ${nextWave}** *(${healNote}nhận \`-${chunkDamage}% HP\`, tích lũy **${nextAccumulatedLt.toLocaleString('vi-VN')} LT**)*${dropNote}`;
    const desc = formatWaveActiveEmbed(updatedRun, { headerNote });

    return {
      success: true,
      status: 200,
      finished: false,
      cleared_wave: nextWave,
      chunk_damage_pct: chunkDamage,
      healed_pct: healedPct,
      newly_dropped: newlyDropped,
      run: updatedRun,
      title: `${em('thutrieu_wave')} VƯỢT QUA ĐỢT ${nextWave} — TIẾN VÀO ĐỢT ${nextWave + 1}–${nextWave + 5}`,
      description: desc,
      message: desc,
      color: '#10b981',
    };
  });
}

export async function getThuTrieuLeaderboard(userId = null, opts = {}) {
  const db = getDb(opts);
  if (!db) {
    return thuTrieuError(503, 'DB_UNAVAILABLE', `${uiEm('ui_warn')} HỆ THỐNG TẠM BẬN`, 'Cơ sở dữ liệu chưa sẵn sàng.');
  }
  const now = toNowDate(opts.now);
  const weekKey = getVnIsoWeekKey(now);
  const cleanCallerId = userId ? sanitizeUserId(userId) : null;

  const [topRes, callerRes] = await Promise.all([
    db
      .from('user_pet_minigames')
      .select('user_id, wave_week_key, highest_wave_week, highest_wave_week_at, highest_wave_alltime')
      .eq('wave_week_key', weekKey)
      .gt('highest_wave_week', 0)
      .order('highest_wave_week', { ascending: false })
      .order('highest_wave_week_at', { ascending: true })
      .limit(10),
    cleanCallerId
      ? db
          .from('user_pet_minigames')
          .select('user_id, wave_week_key, highest_wave_week, highest_wave_week_at, highest_wave_alltime')
          .eq('user_id', cleanCallerId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  if (topRes?.error) {
    console.error('[ThuTrieu] getThuTrieuLeaderboard query error:', topRes.error);
    return thuTrieuError(
      500,
      'LEADERBOARD_QUERY_FAILED',
      `${uiEm('ui_warn')} LỖI BẢNG XẾP HẠNG`,
      'Hệ thống dữ liệu tạm gián đoạn, chưa thể tải Bảng Xếp Hạng Thú Triều lúc này. Đạo hữu vui lòng thử lại sau giây lát!',
    );
  }

  const rawRows = Array.isArray(topRes?.data) ? topRes.data : [];
  const topIds = rawRows.map((r) => String(r.user_id)).filter(Boolean);
  const nameByUid = new Map();
  if (topIds.length > 0) {
    const { data: uRows } = await db.from('users').select('user_id, username').in('user_id', topIds);
    for (const u of (uRows || [])) {
      nameByUid.set(String(u.user_id), u.username || `Tu Sĩ #${String(u.user_id).slice(-4)}`);
    }
  }

  const leaderboard = rawRows.map((r, idx) => ({
    rank: idx + 1,
    user_id: String(r.user_id),
    username: nameByUid.get(String(r.user_id)) || `Tu Sĩ #${String(r.user_id).slice(-4)}`,
    highest_wave_week: Number(r.highest_wave_week || 0),
    highest_wave_alltime: Number(r.highest_wave_alltime || 0),
    highest_wave_week_at: r.highest_wave_week_at || null,
  }));

  const cRow = callerRes?.data || null;
  const callerWeekly = cRow?.wave_week_key === weekKey ? Number(cRow.highest_wave_week || 0) : 0;
  const callerAlltime = Number(cRow?.highest_wave_alltime || 0);
  const callerRankHit = cleanCallerId ? leaderboard.find((e) => e.user_id === cleanCallerId) : null;

  const lines = [
    `• **Mùa Giải Tuần Hiện Tại (UTC+7):** **\`${weekKey}\`** *(Đặt lại 00:00 Thứ Hai hằng tuần)*`,
    `• **Top 10 Đạo Hữu Trấn Áp Thú Triều:**`,
  ];
  if (leaderboard.length === 0) {
    lines.push(`\u00A0\u00A0↳ *Chưa có đạo hữu nào ghi danh tuần \`${weekKey}\` — hãy mở \`/thutrieu\` khai chiến đầu tiên!*`);
  } else {
    for (const entry of leaderboard) {
      lines.push(
        `\u00A0\u00A0↳ **#${entry.rank}** **${entry.username}** (<@${entry.user_id}>) — **Đợt ${entry.highest_wave_week}** *(Đỉnh cao: Đợt ${entry.highest_wave_alltime})*`,
      );
    }
  }
  if (cleanCallerId) {
    lines.push(
      `• **Thành Tích Của Bạn:** Tuần này **Đợt ${callerWeekly}**${callerRankHit ? ` *(Hạng #${callerRankHit.rank})*` : ''} • Kỷ lục mọi thời đại: **Đợt ${callerAlltime}**`,
    );
  }

  const desc = lines.join('\n');
  return {
    success: true,
    status: 200,
    wave_week_key: weekKey,
    leaderboard,
    caller: {
      user_id: cleanCallerId,
      weekly_best: callerWeekly,
      alltime_best: callerAlltime,
      weekly_rank: callerRankHit ? callerRankHit.rank : null,
    },
    title: `${em('thutrieu_wave')} BẢNG XẾP HẠNG THÚ TRIỀU SINH TỒN (${weekKey})`,
    description: desc,
    message: desc,
    color: '#f59e0b',
  };
}

// ============================================================================
// MODE 2 — « ẤP LINH ĐẢN & DƯỠNG ẤU THÚ » (Egg Hatchery & 16 Ấu Linh Codex)
// ============================================================================

function normalizeCareAction(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return 'qi';
  if (['qi', 'truyen_khi', 'linh_khi', '1'].includes(s)) return 'qi';
  if (['herb', 'linh_thao', 'thao_duoc', '2'].includes(s)) return 'herb';
  if (['groom', 'chai_chuot', 'on_duong', '3'].includes(s)) return 'groom';
  return null;
}

function getEggChestPoolForTier(tierKey) {
  if (tierKey === 'evolved_supreme' || tierKey === 'hon_nguyen') return EGG_RARE_CHEST_POOLS.apex;
  if (tierKey === 'unique_supreme') return EGG_RARE_CHEST_POOLS.unique_supreme;
  if (tierKey === 'mythic') return EGG_RARE_CHEST_POOLS.mythic;
  return EGG_RARE_CHEST_POOLS.low;
}

export async function careLinhDanEgg(userId, rawCareAction = 'qi', opts = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) return thuTrieuError(400, 'INVALID_USER_ID', `${uiEm('ui_warn')} LỖI ĐỊNH DANH`, 'ID người dùng không hợp lệ.');
  const db = getDb(opts);
  if (!db) return thuTrieuError(503, 'DB_UNAVAILABLE', `${uiEm('ui_warn')} HỆ THỐNG TẠM BẬN`, 'Cơ sở dữ liệu chưa sẵn sàng.');

  const careAction = normalizeCareAction(rawCareAction);
  if (!careAction) {
    return thuTrieuError(
      400,
      'INVALID_CARE_ACTION',
      `${uiEm('ui_warn')} THAO TÁC ẤP TRỨNG KHÔNG HỢP LỆ`,
      'Chỉ chấp nhận một trong 3 thao tác: `qi` (Truyền Linh Khí), `herb` (Đút Linh Thảo), hoặc `groom` (Chải Chuốt Ôn Dưỡng).',
    );
  }

  const now = toNowDate(opts.now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;

  return withGlobalUserLock(uid, async () => {
    const [{ userRow, activePet, activeExplorerPetIds }, row] = await Promise.all([
      fetchUserAndPetsContext(db, uid),
      fetchOrInitMinigameRow(db, uid, nowIso),
    ]);
    if (!userRow) return thuTrieuError(404, 'USER_NOT_FOUND', `${uiEm('ui_warn')} CHƯA CÓ HỒ SƠ`, 'Không tìm thấy hồ sơ tu sĩ.');

    if (row.active_mode) {
      return buildActiveRunConflictError(row.active_mode);
    }

    const petErr = validateActivePetReady(activePet, activeExplorerPetIds);
    if (petErr) return petErr;

    const { err: quotaErr, todayVn, playsToday } = validateNewPlayQuotaAndCooldown(row, now);
    if (quotaErr) return quotaErr;

    const prevSnapshot = sanitizeMinigameDbRow(row, row.updated_at ?? null);
    const codexEntries = normalizeAuLinhCodexEntries(row.au_linh_codex_json);
    const { nest: nestBefore } = ensureEggNestForPet(row, activePet, rng);

    const eggElement = nestBefore.egg_element;
    const eggTierKey = nestBefore.egg_tier_key || resolvePetBudgetTierKey(activePet);
    const usedPrefAction = nestBefore.egg_pref_action;
    const preferredMatched = careAction === usedPrefAction;

    const baseLt = EGG_BASE_LT_BY_TIER[eggTierKey] || EGG_BASE_LT_BY_TIER.common;
    const prefBonusLt = preferredMatched ? THU_TRIEU_CONSTANTS.EGG_PREF_BONUS_LT : 0;

    const isApexEgg = eggTierKey === 'evolved_supreme' || eggTierKey === 'hon_nguyen';
    const stepGain = (isApexEgg && rng() < THU_TRIEU_CONSTANTS.APEX_DOUBLE_PROGRESS_CHANCE) ? 2 : 1;
    const curProgress = Math.max(0, Math.min(5, Math.floor(Number(row.egg_progress || 0))));
    const rawNextProgress = Math.min(THU_TRIEU_CONSTANTS.EGG_STEPS_TO_HATCH, curProgress + stepGain);
    const hatched = rawNextProgress >= THU_TRIEU_CONSTANTS.EGG_STEPS_TO_HATCH;
    const nextPrefAction = rotateEggPrefAction(usedPrefAction, rng);

    let earnedLt = baseLt + prefBonusLt;
    let hatchResult = null;
    const chestDrops = [];
    let nextProgress = rawNextProgress;
    let nextHatchedTotal = Math.max(0, Math.floor(Number(row.egg_hatched_total || 0)));
    const boundPetId = Number(activePet.pet_id);
    const boundPetElement = resolvePetElement(activePet);
    let nextNest = {
      egg_element: eggElement,
      egg_tier_key: eggTierKey,
      egg_pref_action: nextPrefAction,
      bound_pet_id: boundPetId,
      bound_pet_element: boundPetElement,
    };

    if (hatched) {
      nextProgress = 0;
      nextHatchedTotal += 1;

      const matchingSpecies = AU_LINH_CODEX_SPECIES.filter((sp) => sp.element === eggElement);
      const ownedById = new Map(codexEntries.map((e) => [e.species_id, e]));
      const unownedCandidates = matchingSpecies.filter((sp) => !ownedById.has(sp.species_id));
      const pickPool = unownedCandidates.length > 0 ? unownedCandidates : matchingSpecies;
      const rolledSpecies = pickPool[Math.min(pickPool.length - 1, Math.floor(rng() * pickPool.length))]
        || AU_LINH_CODEX_SPECIES[0];

      const existingEntry = ownedById.get(rolledSpecies.species_id);
      let isNewSpecies = false;
      let duplicateBonusLt = 0;
      let speciesEntry;

      if (!existingEntry) {
        isNewSpecies = true;
        speciesEntry = {
          species_id: rolledSpecies.species_id,
          count: 1,
          stars: 1,
          unlocked_at: nowIso,
          last_hatched_at: nowIso,
        };
        codexEntries.push(speciesEntry);
      } else {
        duplicateBonusLt = THU_TRIEU_CONSTANTS.EGG_DUPLICATE_HATCH_BONUS_LT; // +180 LT
        earnedLt += duplicateBonusLt;
        existingEntry.count = Math.max(1, Number(existingEntry.count || 1)) + 1;
        existingEntry.stars = Math.min(5, Math.max(1, Number(existingEntry.stars || 1)) + 1);
        existingEntry.last_hatched_at = nowIso;
        speciesEntry = { ...existingEntry };
      }

      const chestPool = getEggChestPoolForTier(eggTierKey);
      const rolledChest = rollWeightedDrop(chestPool, rng);
      if (rolledChest && rolledChest.item_id !== 'linh_nguyen_hon_nguyen') {
        chestDrops.push({ item_id: rolledChest.item_id, qty: Number(rolledChest.qty || 1) });
      }

      // Bind fresh nest for the next egg cycle
      nextNest = {
        egg_element: pickEggElementForPet(activePet, codexEntries, rng),
        egg_tier_key: resolvePetBudgetTierKey(activePet),
        egg_pref_action: nextPrefAction,
        bound_pet_id: boundPetId,
        bound_pet_element: boundPetElement,
      };

      const totalCodexBonusPct = Number((computeAuLinhCodexBonusPct(codexEntries) * 100).toFixed(1));
      hatchResult = {
        species: rolledSpecies,
        is_new_species: isNewSpecies,
        species_count: speciesEntry.count,
        species_stars: speciesEntry.stars,
        duplicate_bonus_lt: duplicateBonusLt,
        chest_item: chestDrops[0] || null,
        au_linh_unlocked_count: codexEntries.length,
        au_linh_bonus_pct: totalCodexBonusPct,
      };
    }

    const nextAvailableIso = new Date(nowMs + THU_TRIEU_CONSTANTS.COOLDOWN_MINUTES * 60_000).toISOString();
    const nextRow = {
      ...row,
      play_date_vn: todayVn,
      plays_today: playsToday + 1,
      next_available_at: nextAvailableIso,
      active_mode: null,
      locked_pet_id: null,
      active_run_json: { egg_nest: nextNest },
      egg_progress: nextProgress,
      egg_hatched_total: nextHatchedTotal,
      au_linh_codex_json: codexEntries,
    };

    const syn = await completeMinigameTurn({
      db,
      uid,
      prevRowSnapshot: prevSnapshot,
      nextRow,
      earnedLt,
      drops: chestDrops,
      targetPet: activePet,
      now,
    });
    if (!syn.ok) return syn.errorRes;

    const lt = em('su_linhthach');
    const lines = [
      `• **Chăm Sóc Linh Đản (${EGG_CARE_LABELS_VI[careAction]}):** ${resolvePetIcon(activePet)} **${resolvePetDisplayName(activePet)}** đã truyền sinh cơ vào ổ trứng hệ ${elementEmoji(eggElement)} **${eggElement}**${preferredMatched ? ' *(Trúng sở thích `+45 LT`!)*' : ''}${stepGain === 2 ? ' *(Cộng hưởng Đỉnh Cấp `+2/5` tiến độ!)*' : ''}`,
      `• **Thưởng Dưỡng Đản:** **+${earnedLt.toLocaleString('vi-VN')}** ${lt} • Tiến độ ổ trứng: **\`${hatched ? '5/5 (ĐÃ NỞ!)' : `${nextProgress}/5`}\`** *(Lượt kế trứng thích: **${EGG_CARE_LABELS_VI[nextPrefAction]}**)*`,
    ];

    if (hatched && hatchResult) {
      const sp = hatchResult.species;
      lines.push(`• **Linh Đản Phá Vỏ — Ấu Linh Xuất Thế:**`);
      if (hatchResult.is_new_species) {
        lines.push(
          `\u00A0\u00A0↳ ${em(sp.emoji_key)} **Mở Khóa Sổ Ấu Linh Mới:** **${sp.name}** *(Hệ ${sp.element})* — Tăng vĩnh viễn **+0.5% LT Động Phủ** *(Tổng Sổ: **+${hatchResult.au_linh_bonus_pct}% / +5.0%**, \`${hatchResult.au_linh_unlocked_count}/16\` loài)*`,
        );
      } else {
        lines.push(
          `\u00A0\u00A0↳ ${em(sp.emoji_key)} **Ấu Linh Thăng Sao:** **${sp.name}** đạt **${hatchResult.species_stars}★** *(Lần nở thứ \`${hatchResult.species_count}\` • Thưởng trùng **+${hatchResult.duplicate_bonus_lt} LT** đã gộp)*`,
        );
      }
      if (hatchResult.chest_item) {
        lines.push(
          `\u00A0\u00A0↳ ${em('su_chest')} **Rương Báu Phá Đản:** Nhận ${formatRewardItemLabel(hatchResult.chest_item.item_id, hatchResult.chest_item.qty)}`,
        );
      }
    }

    lines.push(
      `• **Cộng Hưởng Động Phủ & Linh Thú:**`,
      ...formatSynergySubLines(syn, activePet),
    );
    const desc = lines.join('\n');

    return {
      success: true,
      status: 200,
      hatched,
      care_action: careAction,
      preferred_action_used: usedPrefAction,
      preferred_matched: preferredMatched,
      step_gain: stepGain,
      egg_progress: nextProgress,
      egg_hatched_total: nextHatchedTotal,
      total_eggs_hatched: nextHatchedTotal,
      egg_element: nextNest.egg_element,
      egg_tier_key: nextNest.egg_tier_key,
      next_egg_pref_action: nextPrefAction,
      earned_lt: earnedLt,
      hatch_result: hatchResult,
      bonus_drops: syn.grantedDrops,
      new_balance: syn.newBalance,
      plays_today: nextRow.plays_today,
      next_available_at: nextAvailableIso,
      dong_phu_synergy: syn.dongPhuSynergy,
      pet_synergy: syn.petSynergy,
      title: hatched
        ? `${em('thutrieu_egg')} LINH ĐẢN PHÁ VỎ — ẤU LINH XUẤT THẾ!`
        : `${em('thutrieu_egg')} ẤP LINH ĐẢN & DƯỠNG ẤU THÚ (${nextProgress}/5)`,
      description: desc,
      message: desc,
      color: '#10b981',
    };
  });
}

// ============================================================================
// MODE 3 — « VÂN DU TẦM BẢO » (3-Step Bloodline Adventure)
// ============================================================================

function drawThreeDistinctEncounters(requestedIds = null, rng = Math.random) {
  if (Array.isArray(requestedIds) && requestedIds.length === 3) {
    const valid = requestedIds.map((id) => VAN_DU_BY_ID[String(id)]).filter(Boolean);
    if (valid.length === 3) return valid.map((e) => e.encounter_id);
  }
  const pool = [...VAN_DU_ENCOUNTERS];
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, 3).map((e) => e.encounter_id);
}

function formatVanDuStepEmbed(run, activeOrLockedPet, { prevStepSummary = '', resumed = false } = {}) {
  const stepNum = run.step_index + 1;
  const enc = VAN_DU_BY_ID[run.encounter_ids[run.step_index]];
  const bloodlineMatched = doesPetMatchEncounterBloodline(enc, activeOrLockedPet || { pet_type: run.pet_type });
  const lt = em('su_linhthach');

  const lines = [];
  if (prevStepSummary) lines.push(`• **Kết Quả Bước Trước:** ${prevStepSummary}`);
  lines.push(
    `• **Hành Trình Vân Du${resumed ? ' (Tiếp Tục)' : ''}:** Bước **\`${stepNum}/${run.total_steps}\`** cùng ${petEmoji(run.pet_type, em('su_pet_paw'), Boolean(run.is_evolved), Boolean(run.is_hon_nguyen))} **${run.pet_name}** *(Tích lũy: **${run.accumulated_lt.toLocaleString('vi-VN')}** ${lt})*`,
    `• **Kỳ Ngộ « ${enc.title} »:** ${enc.prompt}`,
    `• **3 Hướng Tầm Bảo Khả Dụng:**`,
    `\u00A0\u00A0↳ **1. Thận Trọng (\`safe\`):** **${enc.choices.safe.label}** — Chắc chắn thu \`130–150 LT\``,
    `\u00A0\u00A0↳ **2. Mạo Hiểm (\`risk\`):** **${enc.choices.risk.label}** — \`60%\` đại thắng \`165–185 LT\`, \`40%\` sượt nhẹ \`115–130 LT\``,
    bloodlineMatched
      ? `\u00A0\u00A0↳ ${uiEm('ui_check')} **3. Huyết Mạch ${enc.bloodline_label} (\`bloodline\` — ĐÃ KHỚP!):** **${enc.choices.bloodline.label}** — Tất thắng bạo kích **\`175–190 LT\`**!`
      : `\u00A0\u00A0↳ ${uiEm('ui_lock')} **3. Huyết Mạch ${enc.bloodline_label} (\`bloodline\` — Khóa):** Yêu cầu Linh Thú thuộc **${enc.bloodline_label}**`,
  );
  return lines.join('\n');
}

export async function startVanDu(userId, opts = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) return thuTrieuError(400, 'INVALID_USER_ID', `${uiEm('ui_warn')} LỖI ĐỊNH DANH`, 'ID người dùng không hợp lệ.');
  const db = getDb(opts);
  if (!db) return thuTrieuError(503, 'DB_UNAVAILABLE', `${uiEm('ui_warn')} HỆ THỐNG TẠM BẬN`, 'Cơ sở dữ liệu chưa sẵn sàng.');

  const now = toNowDate(opts.now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;

  return withGlobalUserLock(uid, async () => {
    const [{ userRow, activePet, allPets, activeExplorerPetIds }, row] = await Promise.all([
      fetchUserAndPetsContext(db, uid),
      fetchOrInitMinigameRow(db, uid, nowIso),
    ]);
    if (!userRow) return thuTrieuError(404, 'USER_NOT_FOUND', `${uiEm('ui_warn')} CHƯA CÓ HỒ SƠ`, 'Không tìm thấy hồ sơ tu sĩ.');

    if (row.active_mode === 'van_du' && row.active_run_json) {
      const lockedPet = allPets.find((p) => String(p.pet_id) === String(row.active_run_json.locked_pet_id)) || activePet;
      const desc = formatVanDuStepEmbed(row.active_run_json, lockedPet, { resumed: true });
      return {
        success: true,
        status: 200,
        resumed: true,
        reused_active_session: true,
        active_mode: 'van_du',
        locked_pet_id: Number(row.active_run_json.locked_pet_id ?? row.locked_pet_id),
        run: row.active_run_json,
        title: `${em('thutrieu_vandu')} VÂN DU TẦM BẢO — BƯỚC ${row.active_run_json.step_index + 1}/3`,
        description: desc,
        message: desc,
        color: '#38bdf8',
      };
    }
    if (row.active_mode) {
      return buildActiveRunConflictError(row.active_mode);
    }

    const petErr = validateActivePetReady(activePet, activeExplorerPetIds);
    if (petErr) return petErr;

    const { err: quotaErr, todayVn, playsToday } = validateNewPlayQuotaAndCooldown(row, now);
    if (quotaErr) return quotaErr;

    const encounterIds = drawThreeDistinctEncounters(opts.encounterIds, rng);
    const eggNest = extractEggNest(row);
    const runState = {
      mode: 'van_du',
      locked_pet_id: Number(activePet.pet_id),
      pet_type: activePet.pet_type,
      pet_name: resolvePetDisplayName(activePet),
      pet_element: resolvePetElement(activePet),
      is_evolved: Boolean(activePet.is_evolved),
      is_hon_nguyen: Boolean(activePet.is_hon_nguyen || activePet.hon_nguyen_at),
      step_index: 0,
      total_steps: THU_TRIEU_CONSTANTS.VAN_DU_TOTAL_STEPS,
      encounter_ids: encounterIds,
      step_history: [],
      accumulated_lt: 0,
      started_at: nowIso,
      ...(eggNest ? { egg_nest: eggNest } : {}),
    };

    const nextAvailableIso = new Date(nowMs + THU_TRIEU_CONSTANTS.COOLDOWN_MINUTES * 60_000).toISOString();
    row.play_date_vn = todayVn;
    row.plays_today = playsToday + 1;
    row.next_available_at = nextAvailableIso;
    row.active_mode = 'van_du';
    row.locked_pet_id = Number(activePet.pet_id);
    row.active_run_json = runState;

    const saveRes = await persistMinigameRow(db, row, nowIso);
    if (!saveRes.ok) {
      return thuTrieuError(500, 'VANDU_START_SAVE_FAILED', `${uiEm('ui_warn')} LỖI KHỞI HÀNH VÂN DU`, saveRes.error);
    }

    const desc = formatVanDuStepEmbed(runState, activePet);
    return {
      success: true,
      status: 200,
      resumed: false,
      active_mode: 'van_du',
      locked_pet_id: Number(activePet.pet_id),
      plays_today: row.plays_today,
      next_available_at: nextAvailableIso,
      run: runState,
      title: `${em('thutrieu_vandu')} VÂN DU TẦM BẢO — BƯỚC 1/3`,
      description: desc,
      message: desc,
      color: '#38bdf8',
    };
  });
}

export async function chooseVanDuStep(userId, rawChoiceKey, opts = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) return thuTrieuError(400, 'INVALID_USER_ID', `${uiEm('ui_warn')} LỖI ĐỊNH DANH`, 'ID người dùng không hợp lệ.');
  const db = getDb(opts);
  if (!db) return thuTrieuError(503, 'DB_UNAVAILABLE', `${uiEm('ui_warn')} HỆ THỐNG TẠM BẬN`, 'Cơ sở dữ liệu chưa sẵn sàng.');

  const choiceKey = String(rawChoiceKey || '').trim().toLowerCase();
  if (!['safe', 'risk', 'bloodline'].includes(choiceKey)) {
    return thuTrieuError(
      400,
      'INVALID_VAN_DU_CHOICE',
      `${uiEm('ui_warn')} LỰA CHỌN KHÔNG HỢP LỆ`,
      'Chỉ chấp nhận một trong 3 lựa chọn: `safe` (Thận Trọng), `risk` (Mạo Hiểm), hoặc `bloodline` (Huyết Mạch).',
    );
  }

  const now = toNowDate(opts.now);
  const nowIso = now.toISOString();
  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;

  return withGlobalUserLock(uid, async () => {
    const [{ allPets, activePet }, row] = await Promise.all([
      fetchUserAndPetsContext(db, uid),
      fetchOrInitMinigameRow(db, uid, nowIso),
    ]);

    if (!row.active_mode) {
      return thuTrieuError(
        400,
        'NO_ACTIVE_RUN',
        `${uiEm('ui_warn')} CHƯA CÓ HÀNH TRÌNH VÂN DU`,
        'Hiện không có chuyến **Vân Du Tầm Bảo** nào đang diễn ra. Hãy bắt đầu chuyến mới tại `/thutrieu`!',
      );
    }
    if (row.active_mode !== 'van_du') {
      return buildActiveRunConflictError(row.active_mode);
    }

    const prevSnapshot = sanitizeMinigameDbRow(row, row.updated_at ?? null);
    const run = {
      ...(row.active_run_json || {}),
      step_history: Array.isArray(row.active_run_json?.step_history) ? [...row.active_run_json.step_history] : [],
    };
    const stepIdx = Math.max(0, Math.floor(Number(run.step_index || 0)));
    const enc = VAN_DU_BY_ID[run.encounter_ids?.[stepIdx]] || VAN_DU_ENCOUNTERS[0];
    const lockedPet = allPets.find((p) => String(p.pet_id) === String(run.locked_pet_id)) || activePet || { pet_type: run.pet_type };

    if (choiceKey === 'bloodline' && !doesPetMatchEncounterBloodline(enc, lockedPet)) {
      const petTag = SPECIES_LABELS_VI[resolvePetSpeciesTag(lockedPet)] || 'Khác Tộc';
      return thuTrieuError(
        400,
        'BLOODLINE_NOT_MATCHED',
        `${uiEm('ui_lock')} HUYẾT MẠCH KHÔNG TƯƠNG HỢP`,
        [
          `• **Yêu Cầu Kỳ Ngộ « ${enc.title} »:** Chỉ mở lối tắt Huyết Mạch cho Linh Thú thuộc **${enc.bloodline_label}**.`,
          `• **Linh Thú Hiện Tại:** **${run.pet_name}** *(${/_elf$/i.test(String(lockedPet.pet_type || '')) ? 'Tinh Linh (Elf)' : petTag})* — hãy chọn **Thận Trọng (\`safe\`)** hoặc **Mạo Hiểm (\`risk\`)** ở bước này!`,
        ],
        { step_index: stepIdx, required_bloodline: enc.species_tag },
      );
    }

    let stepLt = 0;
    let outcomeTag = 'steady';
    if (choiceKey === 'bloodline') {
      stepLt = randomInt(175, 190, rng);
      outcomeTag = 'bloodline_crit';
    } else if (choiceKey === 'safe') {
      stepLt = randomInt(130, 150, rng);
      outcomeTag = 'safe_steady';
    } else {
      if (rng() < 0.60) {
        stepLt = randomInt(165, 185, rng);
        outcomeTag = 'risk_great';
      } else {
        stepLt = randomInt(115, 130, rng);
        outcomeTag = 'risk_scrape';
      }
    }

    const choiceMeta = enc.choices[choiceKey];
    run.step_history.push({
      step: stepIdx + 1,
      encounter_id: enc.encounter_id,
      title: enc.title,
      choice: choiceKey,
      choice_label: choiceMeta?.label || choiceKey,
      outcome: outcomeTag,
      lt: stepLt,
    });
    run.accumulated_lt = Math.max(0, Number(run.accumulated_lt || 0)) + stepLt;

    const nextStepIdx = stepIdx + 1;

    // Steps 1/3 -> 2/3 or 2/3 -> 3/3 (continue run)
    if (nextStepIdx < run.total_steps) {
      run.step_index = nextStepIdx;
      row.active_run_json = run;
      const saveRes = await persistMinigameRow(db, row, nowIso);
      if (!saveRes.ok) {
        return thuTrieuError(500, 'VANDU_STEP_SAVE_FAILED', `${uiEm('ui_warn')} LỖI LƯU BƯỚC VÂN DU`, saveRes.error);
      }

      const prevStepSummary = `Tại **${enc.title}**, chọn **${choiceMeta?.label || choiceKey}** thu về **+${stepLt} LT**`;
      const desc = formatVanDuStepEmbed(run, lockedPet, { prevStepSummary });
      return {
        success: true,
        status: 200,
        finished: false,
        step_completed: stepIdx + 1,
        step_lt: stepLt,
        step_outcome: outcomeTag,
        run,
        title: `${em('thutrieu_vandu')} VÂN DU TẦM BẢO — BƯỚC ${nextStepIdx + 1}/3`,
        description: desc,
        message: desc,
        color: '#38bdf8',
      };
    }

    // Step 3/3 Completed -> clamp total 380..570 LT + 15% bonus drop + Động Phủ synergy!
    const earnedLt = Math.max(380, Math.min(570, Math.floor(run.accumulated_lt)));
    const drops = [];
    if (rng() < 0.15) {
      const rolled = rollWeightedDrop(VAN_DU_BONUS_DROP_POOL, rng);
      if (rolled) drops.push({ item_id: rolled.item_id, qty: Number(rolled.qty || 1) });
    }

    const eggNest = extractEggNest(row);
    const nextRow = {
      ...row,
      active_mode: null,
      locked_pet_id: null,
      active_run_json: buildClearedActiveRunJson(eggNest),
    };

    const syn = await completeMinigameTurn({
      db,
      uid,
      prevRowSnapshot: prevSnapshot,
      nextRow,
      earnedLt,
      drops,
      targetPet: lockedPet?.pet_id !== undefined ? lockedPet : activePet,
      now,
    });
    if (!syn.ok) return syn.errorRes;

    const lt = em('su_linhthach');
    const dropsTxt = drops.length > 0
      ? ` • Kỳ bảo nhặt thêm: ${drops.map((d) => formatRewardItemLabel(d.item_id, d.qty)).join(' + ')}`
      : '';
    const lines = [
      `• **Hoàn Tất Vân Du (3/3 Kỳ Ngộ):** ${petEmoji(run.pet_type, em('su_pet_paw'), Boolean(run.is_evolved), Boolean(run.is_hon_nguyen))} **${run.pet_name}** đã khép lại chuyến du ngoạn mỹ mãn!`,
      ...run.step_history.map(
        (h) => `\u00A0\u00A0↳ **Bước ${h.step} (${h.title}):** **${h.choice_label}** → **+${h.lt}** ${lt}`,
      ),
      `• **Tổng Thu Hoạch Vân Du:** **+${earnedLt.toLocaleString('vi-VN')}** ${lt}${dropsTxt}`,
      `• **Cộng Hưởng Động Phủ & Linh Thú:**`,
      ...formatSynergySubLines(syn, lockedPet?.pet_id !== undefined ? lockedPet : activePet),
    ];
    const desc = lines.join('\n');

    return {
      success: true,
      status: 200,
      finished: true,
      step_completed: 3,
      step_lt: stepLt,
      step_outcome: outcomeTag,
      earned_lt: earnedLt,
      step_history: run.step_history,
      bonus_drops: syn.grantedDrops,
      new_balance: syn.newBalance,
      dong_phu_synergy: syn.dongPhuSynergy,
      pet_synergy: syn.petSynergy,
      title: `${em('thutrieu_vandu')} HOÀN TẤT VÂN DU TẦM BẢO (3/3)`,
      description: desc,
      message: desc,
      color: '#10b981',
    };
  });
}

// ============================================================================
// MODE 4 — « HỘ ĐẠO TRẤN MẠCH » (25-Minute Async Vein Defense)
// ============================================================================

export async function startHoDao(userId, opts = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) return thuTrieuError(400, 'INVALID_USER_ID', `${uiEm('ui_warn')} LỖI ĐỊNH DANH`, 'ID người dùng không hợp lệ.');
  const db = getDb(opts);
  if (!db) return thuTrieuError(503, 'DB_UNAVAILABLE', `${uiEm('ui_warn')} HỆ THỐNG TẠM BẬN`, 'Cơ sở dữ liệu chưa sẵn sàng.');

  const now = toNowDate(opts.now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();

  return withGlobalUserLock(uid, async () => {
    const [{ userRow, activePet, activeExplorerPetIds }, row] = await Promise.all([
      fetchUserAndPetsContext(db, uid),
      fetchOrInitMinigameRow(db, uid, nowIso),
    ]);
    if (!userRow) return thuTrieuError(404, 'USER_NOT_FOUND', `${uiEm('ui_warn')} CHƯA CÓ HỒ SƠ`, 'Không tìm thấy hồ sơ tu sĩ.');

    if (row.active_mode === 'ho_dao' && row.active_run_json) {
      const run = row.active_run_json;
      const endsMs = Date.parse(run.ends_at);
      const remMs = Number.isFinite(endsMs) ? Math.max(0, endsMs - nowMs) : 0;
      const ready = remMs <= 0;
      const desc = [
        `• **Linh Thú Đang Trấn Mạch:** ${petEmoji(run.pet_type, em('su_pet_paw'), Boolean(run.is_evolved), Boolean(run.is_hon_nguyen))} **${run.pet_name}** *(\`#${run.locked_pet_id}\`)*`,
        ready
          ? `• **Tiến Độ Hộ Đạo:** ${uiEm('ui_check')} **ĐÃ HOÀN TẤT 25 PHÚT** — hãy bấm **Thu Hoạch Hộ Đạo** để nhận \`380–560 LT\` & tịnh hóa Động Phủ!`
          : `• **Tiến Độ Hộ Đạo:** Còn **${formatDurationRemainingVi(remMs)}** nữa sẽ hoàn mãn trấn mạch.`,
      ].join('\n');
      return {
        success: true,
        status: 200,
        resumed: true,
        reused_active_session: true,
        ready_to_harvest: ready,
        active_mode: 'ho_dao',
        locked_pet_id: Number(run.locked_pet_id ?? row.locked_pet_id),
        ends_at: run.ends_at,
        remaining_seconds: Math.ceil(remMs / 1000),
        run,
        title: `${em('thutrieu_hodao')} HỘ ĐẠO TRẤN MẠCH — ĐANG TRẤN GIỮ`,
        description: desc,
        message: desc,
        color: '#f59e0b',
      };
    }
    if (row.active_mode) {
      return buildActiveRunConflictError(row.active_mode);
    }

    const petErr = validateActivePetReady(activePet, activeExplorerPetIds);
    if (petErr) return petErr;

    const { err: quotaErr, todayVn, playsToday } = validateNewPlayQuotaAndCooldown(row, now);
    if (quotaErr) return quotaErr;

    const powerScore = await computeSoftNormalizedWavePower(db, userRow, activePet);
    const petTier = resolvePetBudgetTierKey(activePet);
    const endsAtIso = new Date(nowMs + THU_TRIEU_CONSTANTS.HO_DAO_DURATION_MINUTES * 60_000).toISOString();
    const nextAvailableIso = new Date(nowMs + THU_TRIEU_CONSTANTS.COOLDOWN_MINUTES * 60_000).toISOString();
    const eggNest = extractEggNest(row);

    const runState = {
      mode: 'ho_dao',
      locked_pet_id: Number(activePet.pet_id),
      pet_type: activePet.pet_type,
      pet_name: resolvePetDisplayName(activePet),
      pet_element: resolvePetElement(activePet),
      pet_tier: petTier,
      is_evolved: Boolean(activePet.is_evolved),
      is_hon_nguyen: Boolean(activePet.is_hon_nguyen || activePet.hon_nguyen_at),
      power_score: powerScore,
      started_at: nowIso,
      ends_at: endsAtIso,
      ...(eggNest ? { egg_nest: eggNest } : {}),
    };

    row.play_date_vn = todayVn;
    row.plays_today = playsToday + 1;
    row.next_available_at = nextAvailableIso;
    row.active_mode = 'ho_dao';
    row.locked_pet_id = Number(activePet.pet_id);
    row.active_run_json = runState;

    const saveRes = await persistMinigameRow(db, row, nowIso);
    if (!saveRes.ok) {
      return thuTrieuError(500, 'HODAO_START_SAVE_FAILED', `${uiEm('ui_warn')} LỖI KHỞI ĐỘNG HỘ ĐẠO`, saveRes.error);
    }

    const desc = [
      `• **Phái Thú Trấn Mạch:** ${resolvePetIcon(activePet)} **${runState.pet_name}** *(\`#${activePet.pet_id}\`)* đã tọa trấn long mạch **25 phút**!`,
      `• **Thời Gian Hoàn Mãn:** Sau **25 phút** *(Hồi chiêu \`90 phút\` đã tính ngay từ lúc xuất phát nên không bị thiệt thời gian chờ)*`,
      `• **Phúc Báo Dự Kiến:** **\`380–560 LT\`** + \`12%\` rơi Thanh Tâm Tán / Tinh Thạch Nâng Sao + xả **\`-18% Trọc Khí\`** & buff **\`+10% LT Động Phủ\`**!`,
    ].join('\n');

    return {
      success: true,
      status: 200,
      resumed: false,
      active_mode: 'ho_dao',
      locked_pet_id: Number(activePet.pet_id),
      ends_at: endsAtIso,
      plays_today: row.plays_today,
      next_available_at: nextAvailableIso,
      run: runState,
      title: `${em('thutrieu_hodao')} KHỞI ĐỘNG HỘ ĐẠO TRẤN MẠCH (25 PHÚT)`,
      description: desc,
      message: desc,
      color: '#10b981',
    };
  });
}

export async function harvestHoDao(userId, opts = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) return thuTrieuError(400, 'INVALID_USER_ID', `${uiEm('ui_warn')} LỖI ĐỊNH DANH`, 'ID người dùng không hợp lệ.');
  const db = getDb(opts);
  if (!db) return thuTrieuError(503, 'DB_UNAVAILABLE', `${uiEm('ui_warn')} HỆ THỐNG TẠM BẬN`, 'Cơ sở dữ liệu chưa sẵn sàng.');

  const now = toNowDate(opts.now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;

  return withGlobalUserLock(uid, async () => {
    const [{ allPets, activePet }, row] = await Promise.all([
      fetchUserAndPetsContext(db, uid),
      fetchOrInitMinigameRow(db, uid, nowIso),
    ]);

    if (!row.active_mode) {
      return thuTrieuError(
        400,
        'NO_ACTIVE_RUN',
        `${uiEm('ui_warn')} CHƯA CÓ PHIÊN HỘ ĐẠO`,
        'Hiện không có Linh Thú nào đang trấn mạch **Hộ Đạo**. Hãy phát lệnh trấn mạch mới tại `/thutrieu`!',
      );
    }
    if (row.active_mode !== 'ho_dao') {
      return buildActiveRunConflictError(row.active_mode);
    }

    const prevSnapshot = sanitizeMinigameDbRow(row, row.updated_at ?? null);
    const run = row.active_run_json || {};
    const endsAtMs = run.ends_at ? Date.parse(run.ends_at) : nowMs;

    if (Number.isFinite(endsAtMs) && nowMs < endsAtMs) {
      const diffMs = endsAtMs - nowMs;
      const remSec = Math.max(1, Math.ceil(diffMs / 1000));
      const remMin = Math.max(1, Math.ceil(diffMs / 60_000));
      return thuTrieuError(
        400,
        'HO_DAO_NOT_READY',
        `${em('thutrieu_hodao')} LINH THÚ ĐANG TRẤN MẠCH CHƯA ĐỦ GIỜ`,
        [
          `• **Linh Thú Đang Hộ Pháp:** **${run.pet_name || 'Linh Thú'}** vẫn đang ổn định địa mạch.`,
          `• **Thời Gian Còn Lại:** **${formatDurationRemainingVi(diffMs)}** *(đủ \`25 phút\` mới có thể thu hoạch trọn vẹn linh thạch)*.`,
        ],
        {
          ends_at: run.ends_at,
          remaining_seconds: remSec,
          remaining_minutes: remMin,
          locked_pet_id: Number(run.locked_pet_id ?? row.locked_pet_id),
        },
      );
    }

    const lockedPet = allPets.find((p) => String(p.pet_id) === String(run.locked_pet_id)) || activePet || null;
    const tierKey = run.pet_tier || (lockedPet ? resolvePetBudgetTierKey(lockedPet) : 'common');
    const tierBase = HO_DAO_BASE_LT_BY_TIER[tierKey] || HO_DAO_BASE_LT_BY_TIER.common;
    const softPower = Math.max(115, Number(run.power_score || 130));
    const cpBonus = Math.min(35, Math.floor(Math.max(0, softPower - 115) / 20));
    const jitter = randomInt(0, 12, rng);
    const earnedLt = Math.max(380, Math.min(560, tierBase + cpBonus + jitter));

    const drops = [];
    if (rng() < 0.12) {
      const rolled = rollWeightedDrop(HO_DAO_BONUS_DROP_POOL, rng);
      if (rolled) drops.push({ item_id: rolled.item_id, qty: Number(rolled.qty || 1) });
    }

    const eggNest = extractEggNest(row);
    const nextRow = {
      ...row,
      active_mode: null,
      locked_pet_id: null,
      active_run_json: buildClearedActiveRunJson(eggNest),
    };

    const syn = await completeMinigameTurn({
      db,
      uid,
      prevRowSnapshot: prevSnapshot,
      nextRow,
      earnedLt,
      drops,
      targetPet: lockedPet,
      now,
    });
    if (!syn.ok) return syn.errorRes;

    const lt = em('su_linhthach');
    const dropsTxt = drops.length > 0
      ? ` • Linh vật địa mạch: ${drops.map((d) => formatRewardItemLabel(d.item_id, d.qty)).join(' + ')}`
      : '';
    const lines = [
      `• **Hoàn Mãn Hộ Đạo (25 Phút):** ${petEmoji(run.pet_type, em('su_pet_paw'), Boolean(run.is_evolved), Boolean(run.is_hon_nguyen))} **${run.pet_name || 'Linh Thú'}** đã trấn giữ long mạch thành công!`,
      `• **Phúc Báo Long Mạch:** **+${earnedLt.toLocaleString('vi-VN')}** ${lt}${dropsTxt}`,
      `• **Cộng Hưởng Động Phủ & Linh Thú:**`,
      ...formatSynergySubLines(syn, lockedPet),
    ];
    const desc = lines.join('\n');

    return {
      success: true,
      status: 200,
      finished: true,
      earned_lt: earnedLt,
      bonus_drops: syn.grantedDrops,
      new_balance: syn.newBalance,
      dong_phu_synergy: syn.dongPhuSynergy,
      pet_synergy: syn.petSynergy,
      title: `${em('thutrieu_hodao')} THU HOẠCH HỘ ĐẠO TRẤN MẠCH THÀNH CÔNG`,
      description: desc,
      message: desc,
      color: '#10b981',
    };
  });
}
