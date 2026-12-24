/**
 * src/services/santhuService.js
 * SuMi Ver 3.1 — `/santhu` Active 24/7 Pet PvE Service
 *
 * Part 1 (Task 2):
 *  - Hub view (`getSanthuHub`) — embed-first (<1.2s, R2 CDN thumbnails, zero Canvas lag)
 *  - Zone & Tier Hunt loop (`runSanthuHunt`) — 10 Elemental Zones x 3 Tiers (`100/130/150 LT`),
 *    4h Địa Mạch rotation (`+25% Ma Hồn Tinh`), 220 Thuần Linh Thú pools, Soft-Decay (`0%` external Role `%LT`)
 *  - Đồ Giám Ma Thú (`getSanthuCodex`) — `+1%..+15%` PvE efficiency + Titles, strictly `0%` PvP
 *
 * Part 2 (Task 3):
 *  - Alpha Đột Kích Anti-Macro (`resolveAlphaAmbush`) — `Phá Chiêu / Phản Kích / Né Tránh`,
 *    triggers every `12–15` hunts (`6–8` with Hương Dụ), `1.5x` LT + `2x MHT` + `+3` Bond,
 *    `3` consecutive misses or `<1200ms` robotic click -> soft `+8s` CD (NEVER bans/freezes account)
 *  - Bond Gain (`+1` hunt / `+3` Alpha, hard cap `+25/ngày`, `+40/ngày` with Hương Dụ)
 *  - `Lò Hồn Tinh` (`craftSoulFurnace`) — weekly caps (`3` Reset Tháp, `1` Linh Nguyên thường, `5` Vé Cầu Trấn),
 *    explicitly FORBIDS `linh_nguyen_hon_nguyen`
 *  - Hương Dụ (`buySanthuLure` — `1.500 LT / 20 fights`) & Lệnh Truy Nã (`acceptSanthuBounty` — `3.500 / 7.500 LT`, `<=3/ngày`)
 */

import { supabase as _supabase } from '../config/supabase.js';
import { withGlobalUserLock, parsePositiveSafeInt } from '../utils/userMutex.js';
import {
  adjustUserLinhThachAtomic,
  adjustInventoryQtyAtomic,
  adjustUserSignatureTicketsAtomic,
} from '../utils/atomicLedger.js';
import { sanitizeUserId } from './profileService.js';
import { grantCombatBondPoints } from './petBondService.js';
import { em, uiEm, elementEmoji, petEmoji } from '../config/emojiHelper.js';
import { PET_BY_TYPE, publicAssetUrl } from '../data/catalog.js';
import { RUNTIME_CONFIG_SCHEMA, getRuntimeConfig } from './runtimeConfigService.js';
import {
  ELEMENTS_10,
  getElementalAdvantage,
  getElementalMultiplier,
} from './battleEngine/elementalMatrix.js';
import {
  getVnDateKey,
  getVnWeekKey,
  computeDecayMultiplier,
  applySoftDecayLt,
  consumeActivePveFightAtomic,
  getActivePveDailyCount,
} from './activePveDecayService.js';

// Ver 3.3 Linh Khí Luân Chuyển expands freshCap beyond 20; Ver 3.1 uses fixed base 20.
function computeDailyFreshFightCap() {
  return { freshCap: 20, bonusCap: 0, distinctCount: 0, unlocked: false };
}
import { computeBondTierState } from '../data/v18PetBondCatalog.js';
import {
  SANTHU_MODE_KEY,
  SANTHU_ZONES,
  SANTHU_ZONE_LIST,
  SANTHU_TIERS,
  SANTHU_ITEMS,
  SANTHU_ALPHA_BOSSES,
  SANTHU_ALPHA_ACTIONS,
  SANTHU_ALPHA_ACTION_LIST,
  SANTHU_ALPHA_CONFIG,
  SANTHU_PURE_PET_POOL,
  SANTHU_VEIN_MHT_BONUS_PCT,
  SANTHU_FURNACE_RECIPES,
  SANTHU_FURNACE_RECIPE_ALIASES,
  FORBIDDEN_FURNACE_ITEMS,
  getActiveVeinZone,
  getVeinWindowInfo,
  resolveSanthuZoneKey,
  computeSanthuCodexBonus,
} from '../data/santhuCatalog.js';

let supabase = _supabase;
let mockExplicitlySet = false;

export function __setSupabaseMockForSanthu(mockClient) {
  if (mockClient === undefined) {
    supabase = _supabase;
    mockExplicitlySet = false;
  } else {
    supabase = mockClient;
    mockExplicitlySet = true;
  }
}

export function __resetSanthuTestStore() {
  supabase = _supabase;
  mockExplicitlySet = false;
}

function getDb(opts = {}) {
  if (mockExplicitlySet) {
    if (opts?.supabase && opts.supabase !== _supabase) return opts.supabase;
    return supabase;
  }
  if (opts && opts.supabase !== undefined) return opts.supabase;
  return supabase;
}

function resolveRng(opts = {}) {
  return typeof opts?.rng === 'function' ? opts.rng : Math.random;
}

function resolveNowMs(opts = {}) {
  if (opts?.nowMs instanceof Date) {
    const t = opts.nowMs.getTime();
    return Number.isFinite(t) ? t : Date.now();
  }
  if (opts?.nowMs !== undefined && opts?.nowMs !== null) {
    const n = Number(opts.nowMs);
    if (Number.isFinite(n)) return n;
  }
  return Date.now();
}

function readRuntimeSanthuCfg() {
  if (!RUNTIME_CONFIG_SCHEMA || !RUNTIME_CONFIG_SCHEMA.santhu) return null;
  try {
    return getRuntimeConfig('santhu');
  } catch {
    return null;
  }
}

function resolveTierBaseLt(tierNum, runtimeCfg) {
  const def = SANTHU_TIERS[tierNum] || SANTHU_TIERS[1];
  if (!runtimeCfg) return def.baseLt;
  if (tierNum === 1 && Number.isFinite(Number(runtimeCfg.tier1Lt))) return Number(runtimeCfg.tier1Lt);
  if (tierNum === 2 && Number.isFinite(Number(runtimeCfg.tier2Lt))) return Number(runtimeCfg.tier2Lt);
  if (tierNum === 3 && Number.isFinite(Number(runtimeCfg.tier3Lt))) return Number(runtimeCfg.tier3Lt);
  return def.baseLt;
}

function resolveVeinBonusPct(runtimeCfg) {
  if (runtimeCfg && Number.isFinite(Number(runtimeCfg.veinBonusPct))) {
    return Math.max(0, Number(runtimeCfg.veinBonusPct));
  }
  return SANTHU_VEIN_MHT_BONUS_PCT;
}

function rollAlphaThreshold(hasLure, rng = Math.random, runtimeCfg = null) {
  let minH = hasLure ? SANTHU_ALPHA_CONFIG.lureMinHunts : SANTHU_ALPHA_CONFIG.normalMinHunts;
  let maxH = hasLure ? SANTHU_ALPHA_CONFIG.lureMaxHunts : SANTHU_ALPHA_CONFIG.normalMaxHunts;
  if (!hasLure && runtimeCfg) {
    if (Number.isFinite(Number(runtimeCfg.alphaMinFights))) minH = Math.max(1, Math.floor(Number(runtimeCfg.alphaMinFights)));
    if (Number.isFinite(Number(runtimeCfg.alphaMaxFights))) maxH = Math.max(minH, Math.floor(Number(runtimeCfg.alphaMaxFights)));
  }
  const span = Math.max(1, maxH - minH + 1);
  const r = Math.min(0.999999, Math.max(0, Number(rng()) || 0));
  return minH + Math.floor(r * span);
}

function resolveAlphaActionId(raw) {
  if (raw === undefined || raw === null) return null;
  const s = String(raw).trim().toLowerCase();
  if (!s) return null;
  if (SANTHU_ALPHA_ACTIONS[s]) return s;
  const folded = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/[\s-]+/g, '_');
  if (folded === 'pha_chieu' || folded.includes('phachieu') || folded.includes('pha_chieu') || folded === 'break') {
    return 'pha_chieu';
  }
  if (folded === 'phan_kich' || folded.includes('phankich') || folded.includes('phan_kich') || folded === 'counter') {
    return 'phan_kich';
  }
  if (folded === 'ne_tranh' || folded.includes('netranh') || folded.includes('ne_tranh') || folded === 'dodge') {
    return 'ne_tranh';
  }
  return null;
}

function parseAlphaPendingCounter(raw) {
  if (raw === undefined || raw === null) {
    return { action: null, lureActive: false, decayMult: null, veinActive: null };
  }
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    const action = resolveAlphaActionId(raw.action ?? raw.counter ?? raw.id);
    const rawDecay = raw.decay_mult ?? raw.decayMult;
    const dm = rawDecay !== undefined && rawDecay !== null ? Number(rawDecay) : NaN;
    const va = raw.vein_active ?? raw.veinActive;
    return {
      action,
      lureActive: Boolean(raw.lure_active ?? raw.lureActive),
      decayMult: Number.isFinite(dm) && dm > 0 ? dm : null,
      veinActive: typeof va === 'boolean' ? va : null,
    };
  }
  const s = String(raw).trim();
  if (!s) return { action: null, lureActive: false, decayMult: null, veinActive: null };
  if (s.startsWith('{')) {
    try {
      const parsed = JSON.parse(s);
      const action = resolveAlphaActionId(parsed?.action ?? parsed?.counter ?? parsed?.id);
      const rawDecay = parsed?.decay_mult ?? parsed?.decayMult;
      const dm = rawDecay !== undefined && rawDecay !== null ? Number(rawDecay) : NaN;
      const va = parsed?.vein_active ?? parsed?.veinActive;
      return {
        action,
        lureActive: Boolean(parsed?.lure_active ?? parsed?.lureActive),
        decayMult: Number.isFinite(dm) && dm > 0 ? dm : null,
        veinActive: typeof va === 'boolean' ? va : null,
      };
    } catch {
      return { action: null, lureActive: false, decayMult: null, veinActive: null };
    }
  }
  if (s.endsWith('|lure')) {
    const base = s.slice(0, -5);
    return { action: resolveAlphaActionId(base) || base, lureActive: true, decayMult: null, veinActive: null };
  }
  return { action: resolveAlphaActionId(s) || s, lureActive: false, decayMult: null, veinActive: null };
}

function serializeAlphaPendingCounter(actionId, lureActive = false, meta = null) {
  const clean = resolveAlphaActionId(actionId);
  if (!clean) return null;
  if (meta && (meta.decayMult !== undefined || meta.veinActive !== undefined)) {
    const payload = {
      action: clean,
      lure_active: Boolean(lureActive),
    };
    const dm = Number(meta.decayMult);
    if (meta.decayMult !== null && meta.decayMult !== undefined && Number.isFinite(dm) && dm > 0) {
      payload.decay_mult = dm;
    }
    if (typeof meta.veinActive === 'boolean') {
      payload.vein_active = meta.veinActive;
    }
    return JSON.stringify(payload);
  }
  return lureActive ? `${clean}|lure` : clean;
}

function isUniqueConflictError(err) {
  if (!err) return false;
  const code = String(err.code || '').trim();
  if (code === '23505') return true;
  return /duplicate key|unique constraint|23505/i.test(String(err.message || ''));
}

function computeNextCasUpdatedAt(prevUpdatedAt, nowMs) {
  const nowIso = new Date(nowMs).toISOString();
  const prevMs = prevUpdatedAt ? Date.parse(prevUpdatedAt) : NaN;
  if (Number.isFinite(prevMs) && (!Number.isFinite(nowMs) || nowMs <= prevMs)) {
    return new Date(prevMs + 1).toISOString();
  }
  if (prevUpdatedAt && String(nowIso) === String(prevUpdatedAt)) {
    return new Date((Number.isFinite(nowMs) ? nowMs : Date.now()) + 1).toISOString();
  }
  return nowIso;
}

const SAFE_PRECOMMIT_LEDGER_ERRORS = new Set([
  'INSUFFICIENT_LT',
  'USER_NOT_FOUND',
  'INVALID_INPUT',
  'DB_UNAVAILABLE',
  'CONCURRENT_BALANCE_MODIFICATION',
  'LT_SETTLEMENT_FAILED',
]);

function isAmbiguousNetworkError(errOrMsg) {
  const raw = typeof errOrMsg === 'string'
    ? errOrMsg
    : `${errOrMsg?.code || ''} ${errOrMsg?.message || ''} ${errOrMsg?.details || ''}`;
  return /timeout|timed out|etimedout|econnreset|econnrefused|epipe|08006|08001|57p01|524|504|502|503|fetch failed|network|socket hang up|aborted/i.test(raw);
}

async function shouldRestoreSanthuAfterPayoutFailure(db, uid, prevBalance, payoutDelta, ltRes) {
  const rawErr = String(ltRes?.error || '').trim();
  if (isAmbiguousNetworkError(rawErr)) return false;
  if (SAFE_PRECOMMIT_LEDGER_ERRORS.has(rawErr)) return true;
  try {
    const { data: row, error } = await db
      .from('users')
      .select('linh_thach')
      .eq('user_id', uid)
      .maybeSingle();
    if (error || !row) return false;
    const liveBal = Number(row.linh_thach);
    if (!Number.isFinite(liveBal)) return false;
    if (payoutDelta > 0 && liveBal >= prevBalance + payoutDelta) return false;
    if (payoutDelta < 0 && liveBal <= prevBalance + payoutDelta) return false;
    return true;
  } catch {
    return false;
  }
}

function buildSanthuDbPayload(state, updatedAt) {
  return {
    user_id: state.user_id,
    ma_hon_tinh: Math.max(0, Math.floor(Number(state.ma_hon_tinh || 0))),
    selected_zone: state.selected_zone,
    selected_tier: state.selected_tier,
    hunts_since_alpha: Math.max(0, Math.floor(Number(state.hunts_since_alpha || 0))),
    next_alpha_threshold: Math.max(1, Math.floor(Number(state.next_alpha_threshold || SANTHU_ALPHA_CONFIG.normalMinHunts))),
    alpha_pending_counter: state.alpha_pending_counter ?? null,
    alpha_pending_zone: state.alpha_pending_zone ?? null,
    alpha_pending_tier: state.alpha_pending_tier ?? null,
    alpha_pending_boss_id: state.alpha_pending_boss_id ?? null,
    alpha_issued_at_ms: state.alpha_issued_at_ms ?? null,
    macro_strike_count: Math.max(0, Math.floor(Number(state.macro_strike_count || 0))),
    soft_cd_until_ms: Math.max(0, Math.floor(Number(state.soft_cd_until_ms || 0))),
    lure_zone: state.lure_zone ?? null,
    lure_charges: Math.max(0, Math.floor(Number(state.lure_charges || 0))),
    daily_date: state.daily_date ?? null,
    bond_pts_today: Math.max(0, Math.floor(Number(state.bond_pts_today || 0))),
    bounties_today: Math.max(0, Math.floor(Number(state.bounties_today || 0))),
    active_bounty: state.active_bounty ?? null,
    furnace_week_key: state.furnace_week_key ?? null,
    furnace_weekly_counts: state.furnace_weekly_counts ?? {},
    unlocked_titles: state.unlocked_titles ?? [],
    lifetime_hunts: Math.max(0, Math.floor(Number(state.lifetime_hunts || 0))),
    lifetime_alpha_wins: Math.max(0, Math.floor(Number(state.lifetime_alpha_wins || 0))),
    lifetime_lt: Math.max(0, Math.floor(Number(state.lifetime_lt || 0))),
    lifetime_mht: Math.max(0, Math.floor(Number(state.lifetime_mht || 0))),
    ...(updatedAt !== undefined ? { updated_at: updatedAt } : {}),
  };
}

function buildSanthuConcurrentConflictResponse() {
  const conflictMsg = 'Thao tác Săn Thú vừa được xử lý ở tiến trình khác — vui lòng thử lại!';
  return buildSanthuResponse({
    success: false,
    status: 409,
    error: 'CONCURRENT_STATE_CONFLICT',
    title: `${uiEm('ui_warn', '[!]')} XUNG ĐỘT DỮ LIỆU ĐỒNG THỜI`,
    description: `• ${conflictMsg}`,
    color: '#f59e0b',
    extra: {
      message: conflictMsg,
    },
  });
}

function santhuEm(key, fallback = '*') {
  return em(key, fallback);
}

function formatDurationShortVi(ms) {
  const safeMs = Math.max(0, Math.floor(Number(ms) || 0));
  const totalSec = Math.floor(safeMs / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}g ${String(m).padStart(2, '0')}p`;
  if (m > 0) return `${m}p ${String(s).padStart(2, '0')}s`;
  return `${Math.max(1, s)}s`;
}

function parseJsonArray(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function parseJsonObject(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return { ...raw };
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

function buildDefaultSanthuState(userId, nowMs, rng = Math.random, runtimeCfg = null) {
  const todayKey = getVnDateKey(nowMs);
  const weekKey = getVnWeekKey(nowMs);
  const activeVein = getActiveVeinZone(nowMs);
  return {
    user_id: userId,
    ma_hon_tinh: 0,
    selected_zone: activeVein,
    selected_tier: 1,
    hunts_since_alpha: 0,
    next_alpha_threshold: rollAlphaThreshold(false, rng, runtimeCfg),
    alpha_pending_counter: null,
    alpha_pending_zone: null,
    alpha_pending_tier: null,
    alpha_pending_boss_id: null,
    alpha_issued_at_ms: null,
    macro_strike_count: 0,
    soft_cd_until_ms: 0,
    lure_zone: null,
    lure_charges: 0,
    daily_date: todayKey,
    bond_pts_today: 0,
    bounties_today: 0,
    active_bounty: null,
    furnace_week_key: weekKey,
    furnace_weekly_counts: {},
    unlocked_titles: [],
    lifetime_hunts: 0,
    lifetime_alpha_wins: 0,
    lifetime_lt: 0,
    lifetime_mht: 0,
    updated_at: new Date(nowMs).toISOString(),
  };
}

function normalizeSanthuState(row, userId, nowMs, rng = Math.random, runtimeCfg = null) {
  const todayKey = getVnDateKey(nowMs);
  const weekKey = getVnWeekKey(nowMs);
  if (!row || typeof row !== 'object') {
    return buildDefaultSanthuState(userId, nowMs, rng, runtimeCfg);
  }
  const sameDay = String(row.daily_date || '') === todayKey;
  const sameWeek = String(row.furnace_week_key || '') === weekKey;
  const zoneKey = SANTHU_ZONES[row.selected_zone] ? row.selected_zone : getActiveVeinZone(nowMs);
  const tierNum = [1, 2, 3].includes(Number(row.selected_tier)) ? Number(row.selected_tier) : 1;

  const rawPending = row.alpha_pending_counter;
  let normalizedPendingCounter = null;
  if (rawPending !== undefined && rawPending !== null) {
    if (typeof rawPending === 'object' && !Array.isArray(rawPending)) {
      const parsed = parseAlphaPendingCounter(rawPending);
      normalizedPendingCounter = serializeAlphaPendingCounter(parsed.action, parsed.lureActive, {
        decayMult: parsed.decayMult,
        veinActive: parsed.veinActive,
      });
    } else {
      const str = String(rawPending).trim();
      normalizedPendingCounter = str || null;
    }
  }

  return {
    user_id: userId,
    ma_hon_tinh: Math.max(0, Math.floor(Number(row.ma_hon_tinh || 0))),
    selected_zone: zoneKey,
    selected_tier: tierNum,
    hunts_since_alpha: Math.max(0, Math.floor(Number(row.hunts_since_alpha || 0))),
    next_alpha_threshold: Math.max(1, Math.floor(Number(row.next_alpha_threshold || SANTHU_ALPHA_CONFIG.normalMinHunts))),
    alpha_pending_counter: normalizedPendingCounter,
    alpha_pending_zone: row.alpha_pending_zone && SANTHU_ZONES[row.alpha_pending_zone] ? row.alpha_pending_zone : null,
    alpha_pending_tier: row.alpha_pending_tier ? Number(row.alpha_pending_tier) : null,
    alpha_pending_boss_id: row.alpha_pending_boss_id ? String(row.alpha_pending_boss_id) : null,
    alpha_issued_at_ms: row.alpha_issued_at_ms !== null && row.alpha_issued_at_ms !== undefined
      ? Number(row.alpha_issued_at_ms)
      : null,
    macro_strike_count: Math.max(0, Math.floor(Number(row.macro_strike_count || 0))),
    soft_cd_until_ms: Math.max(0, Math.floor(Number(row.soft_cd_until_ms || 0))),
    lure_zone: row.lure_zone && SANTHU_ZONES[row.lure_zone] ? row.lure_zone : null,
    lure_charges: Math.max(0, Math.floor(Number(row.lure_charges || 0))),
    daily_date: todayKey,
    bond_pts_today: sameDay ? Math.max(0, Math.floor(Number(row.bond_pts_today || 0))) : 0,
    bounties_today: sameDay ? Math.max(0, Math.floor(Number(row.bounties_today || 0))) : 0,
    active_bounty: row.active_bounty && typeof row.active_bounty === 'object' ? { ...row.active_bounty } : null,
    furnace_week_key: weekKey,
    furnace_weekly_counts: sameWeek ? parseJsonObject(row.furnace_weekly_counts) : {},
    unlocked_titles: parseJsonArray(row.unlocked_titles),
    lifetime_hunts: Math.max(0, Math.floor(Number(row.lifetime_hunts || 0))),
    lifetime_alpha_wins: Math.max(0, Math.floor(Number(row.lifetime_alpha_wins || 0))),
    lifetime_lt: Math.max(0, Math.floor(Number(row.lifetime_lt || 0))),
    lifetime_mht: Math.max(0, Math.floor(Number(row.lifetime_mht || 0))),
    updated_at: row.updated_at || new Date(nowMs).toISOString(),
  };
}

function buildSanthuResponse({
  success = true,
  status = 200,
  error = null,
  title,
  description,
  color = '#6366f1',
  footer = 'SuMi Family • Ver 3.1 Săn Thú 24/7',
  thumbnailUrl = null,
  components = [],
  componentsMeta = {},
  extra = {},
}) {
  const cleanTitle = String(title || '').trim();
  const cleanDesc = String(description || '').trim();
  const embed = {
    title: cleanTitle,
    description: cleanDesc,
    color,
    ...(thumbnailUrl ? { thumbnail: { url: thumbnailUrl } } : {}),
    ...(footer ? { footer: { text: footer } } : {}),
  };
  return {
    ok: Boolean(success),
    success: Boolean(success),
    status,
    ...(error ? { error } : {}),
    title: cleanTitle,
    description: cleanDesc,
    message: cleanDesc,
    color,
    footer,
    thumbnail_url: thumbnailUrl || '',
    embed,
    embeds: [embed],
    components,
    components_meta: componentsMeta,
    external_role_lt_bonus_pct: 0,
    ...extra,
  };
}

async function fetchUserAndActivePetForSanthu(db, userId) {
  const { data: user, error: uErr } = await db
    .from('users')
    .select('user_id, username, linh_thach, level, signature_tickets')
    .eq('user_id', userId)
    .maybeSingle();

  if (uErr || !user) return { user: null, pet: null, allPets: [], error: uErr || null };

  const { data: pets } = await db
    .from('user_pets')
    .select('*')
    .eq('user_id', userId);

  const list = (Array.isArray(pets) ? pets : []).filter((p) => p && Number(p.quantity ?? 1) > 0);
  const activePet = list.find((p) => p && p.is_active) || list[0] || null;
  return { user, pet: activePet, allPets: list, error: null };
}

async function loadSanthuAssistBonusesSafe() {
  // Ver 3.3 Linh Khí Luân Chuyển assist slots are not active yet in Ver 3.1.
  return { materialDropPct: 0, ltPct: 0, codexPct: 0, damagePct: 0 };
}

async function loadSanthuStateWithMeta(db, userId, nowMs, rng = Math.random, runtimeCfg = null) {
  const { data, error } = await db
    .from('santhu_user_state')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    throw new Error(error.message || 'SANTHU_STATE_QUERY_FAILED');
  }
  const state = normalizeSanthuState(data, userId, nowMs, rng, runtimeCfg);
  return {
    state,
    isNew: !data,
    prevUpdatedAt: data ? (data.updated_at ?? null) : null,
    prevRow: data ? { ...data } : null,
  };
}

async function loadSanthuState(db, userId, nowMs, rng = Math.random, runtimeCfg = null) {
  const { state } = await loadSanthuStateWithMeta(db, userId, nowMs, rng, runtimeCfg);
  return state;
}

async function saveSanthuState(db, state, nowMs, { isNew = false, prevUpdatedAt = null } = {}) {
  const nextUpdatedAt = computeNextCasUpdatedAt(prevUpdatedAt, nowMs);
  const payload = buildSanthuDbPayload(state, nextUpdatedAt);

  if (isNew) {
    const { error } = await db
      .from('santhu_user_state')
      .insert(payload);
    if (error) {
      if (isUniqueConflictError(error)) {
        return { ok: false, conflict: true, payload: null };
      }
      throw new Error(error.message || 'SANTHU_STATE_INSERT_FAILED');
    }
    return { ok: true, conflict: false, payload };
  }

  let updQuery = db
    .from('santhu_user_state')
    .update(payload)
    .eq('user_id', state.user_id);

  if (prevUpdatedAt === null || prevUpdatedAt === undefined) {
    if (typeof updQuery.is === 'function') {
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
    throw new Error(error.message || 'SANTHU_STATE_UPDATE_FAILED');
  }
  if (attachedSelect && (!Array.isArray(rows) || rows.length === 0)) {
    return { ok: false, conflict: true, payload: null };
  }
  return { ok: true, conflict: false, payload };
}

async function restoreSanthuStateSafe(
  db,
  uid,
  { isNew = false, prevRow = null, committedUpdatedAt = null } = {},
  actionLabel = 'restore',
) {
  try {
    if (isNew) {
      const tbl = db.from('santhu_user_state');
      if (tbl && typeof tbl.delete === 'function') {
        let delQuery = tbl.delete().eq('user_id', uid);
        if (committedUpdatedAt !== null && committedUpdatedAt !== undefined) {
          delQuery = delQuery.eq('updated_at', committedUpdatedAt);
        }
        const { error: delErr } = await delQuery;
        if (delErr) {
          console.error(`[SanThu] CRITICAL state delete rollback failed (${actionLabel}):`, uid, delErr.message || delErr);
        }
      }
      return;
    }
    if (!prevRow) return;
    const restorePayload = buildSanthuDbPayload(
      prevRow,
      prevRow.updated_at !== undefined && prevRow.updated_at !== null ? prevRow.updated_at : undefined,
    );
    let updQuery = db
      .from('santhu_user_state')
      .update(restorePayload)
      .eq('user_id', uid);
    if (committedUpdatedAt !== null && committedUpdatedAt !== undefined) {
      updQuery = updQuery.eq('updated_at', committedUpdatedAt);
    }
    const { error: updErr } = await updQuery;
    if (updErr) {
      console.error(`[SanThu] CRITICAL state restore rollback failed (${actionLabel}):`, uid, updErr.message || updErr);
    }
  } catch (rbErr) {
    console.error(`[SanThu] CRITICAL state restore rollback threw (${actionLabel}):`, uid, rbErr?.message || rbErr);
  }
}

async function loadCodexRows(db, userId) {
  const { data } = await db
    .from('santhu_codex_progress')
    .select('*')
    .eq('user_id', userId);
  return Array.isArray(data) ? data : [];
}

function summarizeCodexRows(rows = []) {
  const byZone = new Map();
  for (const r of rows) {
    if (r && r.zone_key && SANTHU_ZONES[r.zone_key]) {
      byZone.set(r.zone_key, {
        zone_key: r.zone_key,
        kills: Math.max(0, Math.floor(Number(r.kills || 0))),
        alpha_kills: Math.max(0, Math.floor(Number(r.alpha_kills || 0))),
        codex_points: Math.max(0, Math.floor(Number(r.codex_points || 0))),
        discovered_species: parseJsonArray(r.discovered_species),
      });
    }
  }
  let totalKills = 0;
  let totalAlphaKills = 0;
  let totalCodexPoints = 0;
  const discoveredAll = new Set();

  const zones = ELEMENTS_10.map((el) => {
    const entry = byZone.get(el) || {
      zone_key: el,
      kills: 0,
      alpha_kills: 0,
      codex_points: 0,
      discovered_species: [],
    };
    totalKills += entry.kills;
    totalAlphaKills += entry.alpha_kills;
    totalCodexPoints += entry.codex_points;
    for (const sp of entry.discovered_species) discoveredAll.add(sp);
    return {
      ...entry,
      zoneName: SANTHU_ZONES[el].name,
      elementLabel: SANTHU_ZONES[el].elementLabel,
      poolSize: SANTHU_ZONES[el].mobCount,
    };
  });

  const bonus = computeSanthuCodexBonus(totalCodexPoints);
  return {
    zones,
    byZone,
    totalKills,
    totalAlphaKills,
    totalCodexPoints,
    discoveredSpeciesCount: discoveredAll.size,
    totalPureSpecies: SANTHU_PURE_PET_POOL.length,
    ...bonus,
  };
}

function resolvePetElementLabel(pet) {
  if (!pet) return 'Kim';
  const meta = PET_BY_TYPE[pet.pet_type];
  return pet.element || meta?.element || 'Kim';
}

function describeElementMatchup(petElem, zoneElem) {
  const adv = getElementalAdvantage(petElem, zoneElem);
  const mult = getElementalMultiplier(petElem, zoneElem);
  if (mult >= 1.2) {
    return { mult, label: `Khắc chế thuận (${mult.toFixed(2)}x ST)`, favorable: true, adv };
  }
  if (mult < 1.0) {
    return { mult, label: `Bị khắc nhẹ (${mult.toFixed(2)}x ST)`, favorable: false, adv };
  }
  return { mult, label: `Cân bằng (${mult.toFixed(2)}x ST)`, favorable: false, adv };
}

function pickMobFromZone(zone, rng = Math.random) {
  const pool = zone?.purePetPool?.length ? zone.purePetPool : SANTHU_PURE_PET_POOL;
  const r = Math.min(0.999999, Math.max(0, Number(rng()) || 0));
  return pool[Math.floor(r * pool.length)] || pool[0];
}

async function awardSanthuBond(db, userId, pet, allowedBond, nowMs) {
  if (!pet || allowedBond <= 0) return { gainedPoints: 0 };
  try {
    const res = await grantCombatBondPoints(userId, 'santhu', allowedBond, {
      now: new Date(nowMs),
      client: db,
      petId: pet.pet_id,
    });
    return { gainedPoints: Math.max(0, Math.floor(Number(res?.gainedPoints || 0))), detail: res };
  } catch (err) {
    console.warn('[SanThu] grantCombatBondPoints warning:', err?.message || err);
    return { gainedPoints: 0 };
  }
}

function advanceActiveBounty(activeBounty, { addKills = 0, addAlpha = 0 } = {}) {
  if (!activeBounty || activeBounty.completed) {
    return { nextBounty: activeBounty || null, completedNow: false, rewardMht: 0, rewardCodexPoints: 0 };
  }
  const updated = {
    ...activeBounty,
    currentKills: Math.max(0, Number(activeBounty.currentKills || 0)) + Math.max(0, addKills),
    currentAlpha: Math.max(0, Number(activeBounty.currentAlpha || 0)) + Math.max(0, addAlpha),
  };
  const killsMet = updated.currentKills >= Math.max(0, Number(updated.targetKills || 0));
  const alphaMet = updated.currentAlpha >= Math.max(0, Number(updated.targetAlpha || 0));
  if (killsMet && alphaMet) {
    return {
      nextBounty: null,
      completedNow: true,
      completedBounty: { ...updated, completed: true },
      rewardMht: Math.max(0, Number(updated.rewardMht || 0)),
      rewardCodexPoints: Math.max(0, Number(updated.rewardCodexPoints || 0)),
    };
  }
  return { nextBounty: updated, completedNow: false, rewardMht: 0, rewardCodexPoints: 0 };
}

function buildHubComponentsMeta(state, veinInfo, fightsToday, nextDecay) {
  return {
    selected_zone: state.selected_zone,
    selected_tier: state.selected_tier,
    active_vein_zone: veinInfo.zoneKey,
    alpha_pending: Boolean(state.alpha_pending_counter),
    alpha_actions: SANTHU_ALPHA_ACTION_LIST.map((a) => ({ id: a.id, label: a.label })),
    fights_today: fightsToday,
    next_decay_tier: nextDecay.tier,
    next_decay_pct: Math.round(nextDecay.mult * 100),
    lure_charges: state.lure_charges,
    has_active_bounty: Boolean(state.active_bounty),
  };
}

/**
 * GET Hub payload for `/santhu`.
 * Embed-first (<1.2s, R2 thumbnail URL, zero Canvas generation).
 */
export async function getSanthuHub(userId, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return buildSanthuResponse({
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      title: `${uiEm('ui_warn', '[!]')} THIẾU ĐỊNH DANH TU SĨ`,
      description: '• Không xác định được `userId` hợp lệ để mở Bảng Săn Thú.',
      color: '#ef4444',
    });
  }

  const db = getDb(opts);
  if (!db) {
    return buildSanthuResponse({
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      title: `${uiEm('ui_warn', '[!]')} HỆ THỐNG ĐANG ĐỒNG BỘ`,
      description: '• Cơ sở dữ liệu tạm thời chưa sẵn sàng, vui lòng thử lại sau ít giây.',
      color: '#ef4444',
    });
  }

  const nowMs = resolveNowMs(opts);
  const rng = resolveRng(opts);
  const runtimeCfg = readRuntimeSanthuCfg();

  const { user, pet, allPets } = await fetchUserAndActivePetForSanthu(db, cleanId);
  if (!user) {
    return buildSanthuResponse({
      success: false,
      status: 404,
      error: 'USER_NOT_FOUND',
      title: `${uiEm('ui_warn', '[!]')} CHƯA KHỞI TẠO HỒ SƠ TU TIÊN`,
      description: '• Đạo hữu vui lòng mở `/profile` hoặc nhận Linh Thú khởi đầu trước khi vào `/santhu`.',
      color: '#f59e0b',
    });
  }

  const [state, codexRows, fightsToday, assistBonuses] = await Promise.all([
    loadSanthuState(db, cleanId, nowMs, rng, runtimeCfg),
    loadCodexRows(db, cleanId),
    getActivePveDailyCount(cleanId, SANTHU_MODE_KEY, { nowMs, supabase: db }),
    loadSanthuAssistBonusesSafe(db, cleanId, user, pet, allPets),
  ]);

  const rotationCap = computeDailyFreshFightCap(allPets);
  const decayCfgWithCap = { ...runtimeCfg, freshCap: rotationCap.freshCap };
  const assistMaterialDropPct = Math.min(0.12, Math.max(0, Number(assistBonuses?.materialDropPct || 0)));

  const veinInfo = getVeinWindowInfo(nowMs);
  const veinBonusPct = resolveVeinBonusPct(runtimeCfg);
  const codex = summarizeCodexRows(codexRows);
  const nextDecay = computeDecayMultiplier(fightsToday + 1, decayCfgWithCap);
  const selectedZone = SANTHU_ZONES[state.selected_zone] || veinInfo.zone;
  const selectedTier = SANTHU_TIERS[state.selected_tier] || SANTHU_TIERS[1];
  const petElemLabel = resolvePetElementLabel(pet);
  const matchup = describeElementMatchup(petElemLabel, selectedZone.elementLabel);
  const { lureActive: pendingAlphaLure } = parseAlphaPendingCounter(state.alpha_pending_counter);
  const bondDailyCap = (state.lure_charges > 0 || pendingAlphaLure)
    ? SANTHU_ALPHA_CONFIG.lureDailyBondCap
    : SANTHU_ALPHA_CONFIG.baseDailyBondCap;

  const lines = [
    `• **Địa Mạch 4 Giờ (+${veinBonusPct}% Ma Hồn Tinh):** ${elementEmoji(veinInfo.zone.elementLabel, '*')} **${veinInfo.zone.name}** *(đổi sau ${formatDurationShortVi(veinInfo.remainingMs)})*`,
    `• **Khu Vực Đang Chọn:** ${elementEmoji(selectedZone.elementLabel, '*')} **${selectedZone.name}** • **${selectedTier.name}**`,
    `\u00A0\u00A0↳ Tương khắc Pet chính (${pet ? `${petEmoji(pet.pet_type, '*')} ${pet.pet_name}` : 'Chưa chọn Pet'} • Hệ ${petElemLabel}): **${matchup.label}**`,
    `• **Soft-Decay Hôm Nay:** Trận #${fightsToday + 1} -> **${Math.round(nextDecay.mult * 100)}% LT** *(Tầng ${nextDecay.tier} • Trần tươi mới Luân Chuyển: **${rotationCap.freshCap}/${rotationCap.maxFreshCap}** trận • 0% Role %LT • sàn 15%)*`,
    ...(assistMaterialDropPct > 0 ? [`• **Ô Trợ Chiến Thuần Linh Thú:** **+${(assistMaterialDropPct * 100).toFixed(1)}% Ma Hồn Tinh** *(tối đa 12% • 0% LT thô • 0% PvP)*`] : []),
    `• **Kho Ma Hồn Tinh:** ${santhuEm('ma_hon_tinh', '*')} **${state.ma_hon_tinh.toLocaleString('en-US')} MHT** • Linh Thạch: **${Number(user.linh_thach || 0).toLocaleString('en-US')} LT**`,
    `• **Thiện Cảm Săn Thú Hôm Nay:** **${state.bond_pts_today}/${bondDailyCap}** điểm • Truy Nã: **${state.bounties_today}/${SANTHU_ITEMS.santhu_bounty.dailyMax}** lệnh`,
    `• **Đồ Giám Ma Thú:** Cấp **${codex.level}/${codex.maxLevel}** (+**${codex.pveEfficiencyBonusPct}%** hiệu suất PvE • **0%** PvP • ${codex.discoveredSpeciesCount}/${codex.totalPureSpecies} loài)`,
  ];

  if (state.lure_charges > 0) {
    const lureZoneName = state.lure_zone && SANTHU_ZONES[state.lure_zone] ? SANTHU_ZONES[state.lure_zone].name : selectedZone.name;
    lines.push(`• **Hương Dụ Đang Cháy:** ${santhuEm('santhu_lure', '*')} Còn **${state.lure_charges}** trận tại **${lureZoneName}** *(Alpha 6–8 trận • trần Bond +40/ngày)*`);
  }
  if (state.active_bounty) {
    const b = state.active_bounty;
    lines.push(`• **Lệnh Truy Nã Đang Chạy:** ${santhuEm('santhu_bounty', '*')} **${b.name}** (${b.currentKills}/${b.targetKills} diệt${b.targetAlpha ? ` • ${b.currentAlpha}/${b.targetAlpha} Alpha` : ''})`);
  }
  if (state.alpha_pending_counter) {
    const boss = SANTHU_ALPHA_BOSSES[state.alpha_pending_boss_id] || selectedZone.alphaBoss;
    lines.push(`• **Cảnh Báo Alpha Đột Kích:** ${santhuEm('santhu_omen', '[!]')} **${boss.name}** đang chặn đường! Hãy chọn đúng chiêu phản xạ trước khi săn tiếp.`);
  }

  return buildSanthuResponse({
    success: true,
    status: 200,
    title: `${santhuEm('ma_hon_tinh', '*')} BẢNG SĂN THÚ 24/7 — ${selectedZone.name.toUpperCase()}`,
    description: lines.join('\n'),
    color: selectedZone.color,
    thumbnailUrl: selectedZone.thumbnailUrl,
    componentsMeta: buildHubComponentsMeta(state, veinInfo, fightsToday, nextDecay),
    extra: {
      hub: {
        userId: cleanId,
        activeVeinZone: veinInfo.zoneKey,
        veinRemainingMs: veinInfo.remainingMs,
        veinBonusPct,
        selectedZone: selectedZone.key,
        selectedTier: selectedTier.tier,
        fightsToday,
        freshCap: rotationCap.freshCap,
        rotation: {
          ...rotationCap,
          fightsToday,
          remainingFreshFights: Math.max(0, rotationCap.freshCap - fightsToday),
        },
        assistMaterialDropPct,
        nextDecay,
        maHonTinh: state.ma_hon_tinh,
        linhThach: Number(user.linh_thach || 0),
        lureZone: state.lure_zone,
        lureCharges: state.lure_charges,
        bondPtsToday: state.bond_pts_today,
        bondDailyCap,
        bountiesToday: state.bounties_today,
        activeBounty: state.active_bounty,
        alphaPending: Boolean(state.alpha_pending_counter),
        elementMatchup: matchup,
        codex: {
          level: codex.level,
          totalCodexPoints: codex.totalCodexPoints,
          pveEfficiencyBonusPct: codex.pveEfficiencyBonusPct,
          pvpBonusPct: 0,
          discoveredSpeciesCount: codex.discoveredSpeciesCount,
        },
        zones: SANTHU_ZONE_LIST.map((z) => ({
          key: z.key,
          name: z.name,
          element: z.elementLabel,
          isActiveVein: z.key === veinInfo.zoneKey,
          mobCount: z.mobCount,
        })),
      },
    },
  });
}

/**
 * Executes a single `/santhu` hunt inside one of the 10 Elemental Zones x 3 Tiers.
 * Enforces Soft-Decay (atomic CAS counter), 0% external Role %LT, 4h Địa Mạch +25% MHT,
 * Bond +1 (capped +25/+40/day), Alpha Đột Kích trigger cadence (12-15 / 6-8 with Hương Dụ),
 * active Bounty progress, and Đồ Giám Ma Thú progress.
 */
export async function runSanthuHunt(userId, params = {}, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return buildSanthuResponse({
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      title: `${uiEm('ui_warn', '[!]')} THIẾU ĐỊNH DANH TU SĨ`,
      description: '• Không xác định được `userId` hợp lệ để đi Săn Thú.',
      color: '#ef4444',
    });
  }

  const db = getDb(opts);
  if (!db) {
    return buildSanthuResponse({
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      title: `${uiEm('ui_warn', '[!]')} HỆ THỐNG ĐANG ĐỒNG BỘ`,
      description: '• Cơ sở dữ liệu tạm thời chưa sẵn sàng.',
      color: '#ef4444',
    });
  }

  return withGlobalUserLock(cleanId, async () => {
    const nowMs = resolveNowMs(opts);
    const rng = resolveRng(opts);
    const runtimeCfg = readRuntimeSanthuCfg();

    const { user, pet, allPets } = await fetchUserAndActivePetForSanthu(db, cleanId);
    if (!user) {
      return buildSanthuResponse({
        success: false,
        status: 404,
        error: 'USER_NOT_FOUND',
        title: `${uiEm('ui_warn', '[!]')} CHƯA KHỞI TẠO HỒ SƠ TU TIÊN`,
        description: '• Đạo hữu chưa có hồ sơ tu tiên.',
        color: '#f59e0b',
      });
    }
    if (!pet) {
      return buildSanthuResponse({
        success: false,
        status: 400,
        error: 'NO_ACTIVE_PET',
        title: `${uiEm('ui_warn', '[!]')} CHƯA CÓ LINH THÚ XUẤT TRẬN`,
        description: '• Đạo hữu cần sở hữu và kích hoạt ít nhất 1 Linh Thú trước khi vào `/santhu`.',
        color: '#f59e0b',
      });
    }
    const petStatus = String(pet.status || '').toLowerCase();
    if (Number(pet.quantity ?? 1) <= 0 || petStatus === 'dead') {
      return buildSanthuResponse({
        success: false,
        status: 400,
        error: 'NO_ACTIVE_PET',
        title: `${uiEm('ui_warn', '[!]')} LINH THÚ KHÔNG SẴN SÀNG`,
        description: '• Linh Thú chính không còn khả dụng, hãy đổi Linh Thú khác để tiếp tục săn.',
        color: '#f59e0b',
      });
    }
    if (petStatus === 'injured') {
      return buildSanthuResponse({
        success: false,
        status: 400,
        error: 'PET_INJURED',
        title: `${uiEm('ui_warn', '[!]')} LINH THÚ ĐANG TRỌNG THƯƠNG`,
        description: '• Linh Thú chính đang trọng thương, hãy hồi phục hoặc đổi Linh Thú khác để tiếp tục săn.',
        color: '#f59e0b',
      });
    }
    if (petStatus === 'exploring') {
      return buildSanthuResponse({
        success: false,
        status: 400,
        error: 'PET_EXPLORING',
        title: `${uiEm('ui_warn', '[!]')} LINH THÚ ĐANG ĐI KHÁM PHÁ`,
        description: '• Linh Thú chính đang làm nhiệm vụ Khám Phá (`/explorer`) — hãy chờ hoàn tất hoặc đổi Linh Thú khác để đi săn.',
        color: '#f59e0b',
      });
    }

    const { state, isNew, prevUpdatedAt, prevRow } = await loadSanthuStateWithMeta(db, cleanId, nowMs, rng, runtimeCfg);

    // Block hunt if an Alpha Ambush is pending resolution
    if (state.alpha_pending_counter) {
      const boss = SANTHU_ALPHA_BOSSES[state.alpha_pending_boss_id] || SANTHU_ZONES[state.selected_zone].alphaBoss;
      return buildSanthuResponse({
        success: false,
        status: 409,
        error: 'ALPHA_PENDING',
        title: `${santhuEm('santhu_omen', '[!]')} ALPHA MA VƯƠNG ĐANG CHẶN ĐƯỜNG`,
        description: `• **${boss.name}** đang đột kích! Hãy phản ứng bằng **Phá Chiêu / Phản Kích / Né Tránh** trước khi tiếp tục đi săn.`,
        color: '#dc2626',
        thumbnailUrl: boss.thumbnailUrl,
        componentsMeta: {
          alpha_pending: true,
          alpha_boss_id: boss.id,
          alpha_actions: SANTHU_ALPHA_ACTION_LIST.map((a) => ({ id: a.id, label: a.label })),
        },
      });
    }

    // Check anti-macro soft cooldown (NEVER bans/freezes account)
    if (state.soft_cd_until_ms > nowMs) {
      const waitSec = Math.max(1, Math.ceil((state.soft_cd_until_ms - nowMs) / 1000));
      return buildSanthuResponse({
        success: false,
        status: 429,
        error: 'SOFT_COOLDOWN_ACTIVE',
        title: `${uiEm('ui_clock_timer', '[CD]')} ĐANG HỒI KHÍ NHẸ`,
        description: `• Hệ thống phát hiện thao tác bất thường — vui lòng nghỉ **${waitSec}s** rồi tiếp tục săn bình thường.`,
        color: '#f59e0b',
        extra: { retryAfterMs: state.soft_cd_until_ms - nowMs, retryAfterSec: waitSec },
      });
    }

    // Resolve zone & tier
    let zoneKey = state.selected_zone;
    if (params?.zoneKey !== undefined && params?.zoneKey !== null && String(params.zoneKey).trim() !== '') {
      const parsedZone = resolveSanthuZoneKey(params.zoneKey);
      if (!parsedZone) {
        return buildSanthuResponse({
          success: false,
          status: 400,
          error: 'INVALID_ZONE',
          title: `${uiEm('ui_warn', '[!]')} KHU VỰC KHÔNG HỢP LỆ`,
          description: `• Vui lòng chọn 1 trong 10 khu vực nguyên tố: ${ELEMENTS_10.join(', ')}.`,
          color: '#ef4444',
        });
      }
      zoneKey = parsedZone;
    }

    let tierNum = state.selected_tier || 1;
    if (params?.tier !== undefined && params?.tier !== null && String(params.tier).trim() !== '') {
      const parsedTier = Number(params.tier);
      if (![1, 2, 3].includes(parsedTier)) {
        return buildSanthuResponse({
          success: false,
          status: 400,
          error: 'INVALID_TIER',
          title: `${uiEm('ui_warn', '[!]')} TẦNG SĂN KHÔNG HỢP LỆ`,
          description: '• Tầng săn chỉ nhận giá trị `1`, `2`, hoặc `3`.',
          color: '#ef4444',
        });
      }
      tierNum = parsedTier;
    }

    const zone = SANTHU_ZONES[zoneKey];
    const tierDef = SANTHU_TIERS[tierNum];
    const veinInfo = getVeinWindowInfo(nowMs);
    const isActiveVein = veinInfo.zoneKey === zone.key;
    const veinBonusPct = resolveVeinBonusPct(runtimeCfg);
    const rotationCap = computeDailyFreshFightCap(allPets);
    const decayCfgWithCap = { ...runtimeCfg, freshCap: rotationCap.freshCap };

    // Read current daily fight count before state CAS so 409 CAS conflict NEVER burns a fresh fight slot!
    const [fightsTodayBefore, codexRows, assistBonuses] = await Promise.all([
      getActivePveDailyCount(cleanId, SANTHU_MODE_KEY, { nowMs, supabase: db }),
      loadCodexRows(db, cleanId),
      loadSanthuAssistBonusesSafe(db, cleanId, user, pet, allPets),
    ]);
    const previewFightIndex = Math.max(1, Number(fightsTodayBefore || 0) + 1);
    const previewDecay = computeDecayMultiplier(previewFightIndex, decayCfgWithCap);
    const codexBefore = summarizeCodexRows(codexRows);
    const assistMaterialDropPct = Math.min(0.12, Math.max(0, Number(assistBonuses?.materialDropPct || 0)));

    // Pick wild Thuần Linh Thú from this zone's pool
    const enemyMob = pickMobFromZone(zone, rng);
    const petElemLabel = resolvePetElementLabel(pet);
    const matchup = describeElementMatchup(petElemLabel, zone.elementLabel);

    // Payout preview (finalized against atomic fightIndex immediately after state CAS succeeds)
    const baseLt = resolveTierBaseLt(tierNum, runtimeCfg);
    let ltEarned = applySoftDecayLt(baseLt, previewFightIndex, {
      externalRoleLtPct: opts.externalRoleLtPct || 0,
      cfg: runtimeCfg,
      freshCap: rotationCap.freshCap,
    });

    // Ma Hồn Tinh calculation: baseMht x (+25% if active 4h Địa Mạch) x (1 + Đồ Giám PvE % / 100) x (1 + Assist materialDropPct <= 12%)
    const baseMht = tierDef.baseMht;
    const veinMult = isActiveVein ? (1 + veinBonusPct / 100) : 1;
    const codexMult = 1 + (codexBefore.pveEfficiencyBonusPct / 100);
    const assistMatMult = 1 + assistMaterialDropPct;
    const mhtEarned = Math.max(1, Math.round(baseMht * veinMult * codexMult * assistMatMult));

    // Hương Dụ active state & Bond +1 gain (+25/day normal, +40/day with Hương Dụ)
    const usedLure = state.lure_charges > 0;
    const nextLureCharges = usedLure ? state.lure_charges - 1 : 0;
    const nextLureZone = nextLureCharges > 0 ? state.lure_zone : null;
    const bondDailyCap = usedLure
      ? SANTHU_ALPHA_CONFIG.lureDailyBondCap
      : SANTHU_ALPHA_CONFIG.baseDailyBondCap;
    const allowedBond = Math.min(
      SANTHU_ALPHA_CONFIG.normalBondGain,
      Math.max(0, bondDailyCap - state.bond_pts_today),
    );
    const plannedBondGain = pet ? allowedBond : 0;

    // Active Bounty kill progress
    const bountyStep = advanceActiveBounty(state.active_bounty, { addKills: 1 });
    const bonusBountyMht = bountyStep.completedNow ? bountyStep.rewardMht : 0;
    const bonusBountyCodex = bountyStep.completedNow ? bountyStep.rewardCodexPoints : 0;

    // Prepare Đồ Giám progress for this zone
    const prevZoneCodex = codexBefore.byZone.get(zone.key) || {
      zone_key: zone.key,
      kills: 0,
      alpha_kills: 0,
      codex_points: 0,
      discovered_species: [],
    };
    const nextDiscovered = prevZoneCodex.discovered_species.includes(enemyMob.pet_type)
      ? prevZoneCodex.discovered_species
      : [...prevZoneCodex.discovered_species, enemyMob.pet_type];
    const codexGainTotal = tierDef.codexPoints + bonusBountyCodex;
    const nextZoneCodex = {
      user_id: cleanId,
      zone_key: zone.key,
      kills: prevZoneCodex.kills + 1,
      alpha_kills: prevZoneCodex.alpha_kills,
      codex_points: prevZoneCodex.codex_points + codexGainTotal,
      discovered_species: nextDiscovered,
      updated_at: new Date(nowMs).toISOString(),
    };

    const newTotalCodexPoints = codexBefore.totalCodexPoints + codexGainTotal;
    const codexAfter = computeSanthuCodexBonus(newTotalCodexPoints);

    // Alpha Đột Kích cadence check (12-15 hunts normally, 6-8 hunts with Hương Dụ)
    let huntsSinceAlpha = state.hunts_since_alpha + 1;
    let nextAlphaThreshold = state.next_alpha_threshold;
    let alphaTriggered = false;
    let alphaEvent = null;
    let alphaPendingCounter = null;
    let alphaPendingZone = null;
    let alphaPendingTier = null;
    let alphaPendingBossId = null;
    let alphaIssuedAtMs = null;

    if (huntsSinceAlpha >= nextAlphaThreshold) {
      alphaTriggered = true;
      const actIdx = Math.floor(Math.min(0.999999, Math.max(0, Number(rng()) || 0)) * SANTHU_ALPHA_ACTION_LIST.length);
      const chosenAction = SANTHU_ALPHA_ACTION_LIST[actIdx] || SANTHU_ALPHA_ACTION_LIST[0];
      const boss = zone.alphaBoss;
      // Preserve usedLure flag + lock spawn-time decay_mult & vein_active so midnight/vein delay cannot inflate Alpha rewards!
      alphaPendingCounter = serializeAlphaPendingCounter(chosenAction.id, usedLure, {
        decayMult: previewDecay.mult,
        veinActive: isActiveVein,
      });
      alphaPendingZone = zone.key;
      alphaPendingTier = tierNum;
      alphaPendingBossId = boss.id;
      alphaIssuedAtMs = nowMs;
      huntsSinceAlpha = 0;
      nextAlphaThreshold = rollAlphaThreshold(nextLureCharges > 0, rng, runtimeCfg);
      // Strictly omit requiredAction from wire payload (zero answer leak!)
      alphaEvent = {
        boss,
        omenText: chosenAction.omenText,
        issuedAtMs: nowMs,
        lureActive: usedLure,
        actions: SANTHU_ALPHA_ACTION_LIST.map((a) => ({ id: a.id, label: a.label })),
      };
    }

    const totalMhtGain = mhtEarned + bonusBountyMht;
    const nextState = {
      ...state,
      selected_zone: zone.key,
      selected_tier: tierNum,
      ma_hon_tinh: state.ma_hon_tinh + totalMhtGain,
      hunts_since_alpha: huntsSinceAlpha,
      next_alpha_threshold: nextAlphaThreshold,
      alpha_pending_counter: alphaPendingCounter,
      alpha_pending_zone: alphaPendingZone,
      alpha_pending_tier: alphaPendingTier,
      alpha_pending_boss_id: alphaPendingBossId,
      alpha_issued_at_ms: alphaIssuedAtMs,
      lure_zone: nextLureZone,
      lure_charges: nextLureCharges,
      bond_pts_today: state.bond_pts_today + plannedBondGain,
      active_bounty: bountyStep.nextBounty,
      unlocked_titles: codexAfter.unlockedTitles,
      lifetime_hunts: state.lifetime_hunts + 1,
      lifetime_lt: state.lifetime_lt + ltEarned,
      lifetime_mht: state.lifetime_mht + totalMhtGain,
    };

    // Commit state via strict cross-node optimistic CAS BEFORE incrementing daily fight counter & settling LT/Bond/Codex
    const casRes = await saveSanthuState(db, nextState, nowMs, { isNew, prevUpdatedAt });
    if (!casRes.ok || casRes.conflict) {
      return buildSanthuConcurrentConflictResponse();
    }
    const committedUpdatedAt = casRes.payload?.updated_at ?? null;

    // Atomic Soft-Decay counter increment AFTER state CAS wins (409 conflicts burn 0 fresh fights!)
    const decay = await consumeActivePveFightAtomic(cleanId, SANTHU_MODE_KEY, {
      nowMs,
      supabase: db,
      cfg: runtimeCfg,
      freshCap: rotationCap.freshCap,
    });
    ltEarned = applySoftDecayLt(baseLt, decay.fightIndex, {
      externalRoleLtPct: opts.externalRoleLtPct || 0,
      cfg: runtimeCfg,
      freshCap: rotationCap.freshCap,
    });

    // Settle LT atomically (rollback state safely if LT adjustment deterministically fails)
    const prevLtBalance = Number(user.linh_thach || 0);
    const ltRes = await adjustUserLinhThachAtomic(cleanId, ltEarned, { client: db });
    if (!ltRes.ok) {
      const canRestore = await shouldRestoreSanthuAfterPayoutFailure(db, cleanId, prevLtBalance, ltEarned, ltRes);
      if (canRestore) {
        await restoreSanthuStateSafe(db, cleanId, { isNew, prevRow, committedUpdatedAt }, 'runSanthuHunt:lt_failed');
      }
      return buildSanthuResponse({
        success: false,
        status: 500,
        error: ltRes.error || 'LT_SETTLEMENT_FAILED',
        title: `${uiEm('ui_warn', '[!]')} CHƯA THỂ QUYẾT TOÁN LINH THẠCH`,
        description: '• Giao dịch cộng Linh Thạch tạm thời gián đoạn, vui lòng thử lại.',
        color: '#ef4444',
      });
    }

    const bondAward = await awardSanthuBond(db, cleanId, pet, allowedBond, nowMs);
    const bondGained = bondAward.gainedPoints;
    const nextBondPtsToday = state.bond_pts_today + bondGained;
    if (bondGained !== plannedBondGain) {
      nextState.bond_pts_today = nextBondPtsToday;
      await saveSanthuState(db, nextState, nowMs, { isNew: false, prevUpdatedAt: committedUpdatedAt }).catch(() => {});
    }

    const { error: codexErr } = await db
      .from('santhu_codex_progress')
      .upsert(nextZoneCodex, { onConflict: 'user_id,zone_key' });
    if (codexErr) {
      throw new Error(codexErr.message || 'SANTHU_CODEX_SAVE_FAILED');
    }

    const enemyThumb = alphaTriggered ? alphaEvent.boss.thumbnailUrl : publicAssetUrl(enemyMob.image_file);
    const descLines = [
      `• **Khu Vực:** ${elementEmoji(zone.elementLabel, '*')} **${zone.name}** • **${tierDef.name}**${isActiveVein ? ` *(Địa Mạch +${veinBonusPct}% MHT!)*` : ''}`,
      `• **Mục Tiêu Hạ Gục:** ${petEmoji(enemyMob.pet_type, '*')} **${enemyMob.pet_name}** *(Hệ ${enemyMob.element})*`,
      `\u00A0\u00A0↳ Tương khắc: **${matchup.label}** • Hiệu suất Đồ Giám PvE: **+${codexBefore.pveEfficiencyBonusPct}%** *(0% PvP)*`,
      `• **Chiến Lợi Phẩm (Trận #${decay.fightIndex} • Tầng Decay ${decay.tier} — ${Math.round(decay.mult * 100)}%):**`,
      `\u00A0\u00A0↳ Linh Thạch: **+${ltEarned.toLocaleString('en-US')} LT** *(0% Role %LT • Tổng ví: ${Number(ltRes.newBalance ?? 0).toLocaleString('en-US')} LT)*`,
      `\u00A0\u00A0↳ Ma Hồn Tinh: ${santhuEm('ma_hon_tinh', '*')} **+${mhtEarned} MHT** *(Tổng kho: ${nextState.ma_hon_tinh.toLocaleString('en-US')} MHT)*`,
      `\u00A0\u00A0↳ Thiện Cảm Linh Thú: **+${bondGained}** *(Hôm nay: ${nextBondPtsToday}/${bondDailyCap})*`,
      `\u00A0\u00A0↳ Đồ Giám Ma Thú: **+${codexGainTotal} điểm** *(Cấp ${codexAfter.level}/${codexAfter.maxLevel} • +${codexAfter.pveEfficiencyBonusPct}% PvE)*`,
    ];

    if (bountyStep.completedNow) {
      descLines.push(`• **Hoàn Thành Truy Nã:** ${santhuEm('santhu_bounty', '*')} Nhận thưởng **+${bonusBountyMht} MHT** & **+${bonusBountyCodex} điểm Đồ Giám**!`);
    }
    if (alphaTriggered) {
      descLines.push(`• **ALPHA ĐỘT KÍCH:** ${santhuEm('santhu_omen', '[!]')} **${alphaEvent.boss.name}** xuất hiện! ${alphaEvent.omenText}`);
      descLines.push(`\u00A0\u00A0↳ Chọn nhanh đúng 1 trong 3 chiêu: **Phá Chiêu** • **Phản Kích** • **Né Tránh** *(Thắng nhận 1.5x LT + 2x MHT + 3 Bond!)*`);
    }

    return buildSanthuResponse({
      success: true,
      status: 200,
      title: alphaTriggered
        ? `${santhuEm('santhu_omen', '[!]')} ALPHA ĐỘT KÍCH — ${alphaEvent.boss.name.toUpperCase()}`
        : `${elementEmoji(zone.elementLabel, '*')} SĂN THÚ THÀNH CÔNG — ${enemyMob.pet_name.toUpperCase()}`,
      description: descLines.join('\n'),
      color: alphaTriggered ? '#dc2626' : zone.color,
      thumbnailUrl: enemyThumb,
      componentsMeta: buildHubComponentsMeta(nextState, veinInfo, decay.fightIndex, computeDecayMultiplier(decay.fightIndex + 1, decayCfgWithCap)),
      extra: {
        enemy: enemyMob,
        zone: { key: zone.key, name: zone.name, element: zone.elementLabel },
        tier: tierNum,
        matchup,
        alphaTriggered,
        alphaEvent,
        bountyCompleted: bountyStep.completedNow,
        rewards: {
          fightIndex: decay.fightIndex,
          freshCap: rotationCap.freshCap,
          decayTier: decay.tier,
          decayMult: decay.mult,
          dateKey: decay.dateKey,
          baseLt,
          ltEarned,
          newLtBalance: ltRes.newBalance,
          baseMht,
          isActiveVein,
          veinBonusPct: isActiveVein ? veinBonusPct : 0,
          codexPveBonusPct: codexBefore.pveEfficiencyBonusPct,
          assistMaterialDropPct,
          pvpBonusPct: 0,
          mhtEarned,
          bountyBonusMht: bonusBountyMht,
          totalMht: nextState.ma_hon_tinh,
          bondGained,
          bondPtsToday: nextBondPtsToday,
          bondDailyCap,
          codexPointsGained: codexGainTotal,
          totalCodexPoints: newTotalCodexPoints,
          codexLevel: codexAfter.level,
        },
      },
    });
  });
}

/**
 * Resolves a pending Alpha Đột Kích anti-macro ambush (`Phá Chiêu / Phản Kích / Né Tránh`).
 *  - Correct counter at human speed (>=1200ms): 1.5x LT burst + 2x MHT + +3 Bond (within daily cap) + Codex alpha kill
 *  - Robotic click (<1200ms) OR 3 consecutive misses: soft +8s cooldown ONLY (NEVER bans/freezes account!)
 */
export async function resolveAlphaAmbush(userId, { action, responseMs } = {}, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return buildSanthuResponse({
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      title: `${uiEm('ui_warn', '[!]')} THIẾU ĐỊNH DANH TU SĨ`,
      description: '• Không xác định được `userId` hợp lệ.',
      color: '#ef4444',
    });
  }

  const canonicalAction = resolveAlphaActionId(action);
  if (!canonicalAction) {
    return buildSanthuResponse({
      success: false,
      status: 400,
      error: 'INVALID_ALPHA_ACTION',
      title: `${uiEm('ui_warn', '[!]')} CHIÊU PHẢN XẠ KHÔNG HỢP LỆ`,
      description: '• Vui lòng chọn một trong 3 chiêu: `pha_chieu`, `phan_kich`, hoặc `ne_tranh`.',
      color: '#ef4444',
    });
  }

  const db = getDb(opts);
  if (!db) {
    return buildSanthuResponse({
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      title: `${uiEm('ui_warn', '[!]')} HỆ THỐNG ĐANG ĐỒNG BỘ`,
      description: '• Cơ sở dữ liệu tạm thời chưa sẵn sàng.',
      color: '#ef4444',
    });
  }

  return withGlobalUserLock(cleanId, async () => {
    const nowMs = resolveNowMs(opts);
    const rng = resolveRng(opts);
    const runtimeCfg = readRuntimeSanthuCfg();

    const { user, pet, allPets } = await fetchUserAndActivePetForSanthu(db, cleanId);
    if (!user) {
      return buildSanthuResponse({
        success: false,
        status: 404,
        error: 'USER_NOT_FOUND',
        title: `${uiEm('ui_warn', '[!]')} CHƯA KHỞI TẠO HỒ SƠ TU TIÊN`,
        description: '• Đạo hữu chưa có hồ sơ tu tiên.',
        color: '#f59e0b',
      });
    }

    const { state, isNew, prevUpdatedAt, prevRow } = await loadSanthuStateWithMeta(db, cleanId, nowMs, rng, runtimeCfg);
    if (!state.alpha_pending_counter) {
      return buildSanthuResponse({
        success: false,
        status: 400,
        error: 'NO_ALPHA_PENDING',
        title: `${uiEm('ui_warn', '[!]')} KHÔNG CÓ ALPHA ĐỘT KÍCH`,
        description: '• Hiện không có Alpha Ma Vương nào đang chặn đường đạo hữu.',
        color: '#f59e0b',
      });
    }

    const pendingZone = SANTHU_ZONES[state.alpha_pending_zone] || SANTHU_ZONES[state.selected_zone];
    const pendingTier = SANTHU_TIERS[state.alpha_pending_tier] || SANTHU_TIERS[1];
    const boss = SANTHU_ALPHA_BOSSES[state.alpha_pending_boss_id] || pendingZone.alphaBoss;
    const {
      action: expectedAction,
      lureActive: alphaLureActive,
      decayMult: spawnDecayMult,
      veinActive: spawnVeinActive,
    } = parseAlphaPendingCounter(state.alpha_pending_counter);
    if (!expectedAction) {
      return buildSanthuResponse({
        success: false,
        status: 400,
        error: 'NO_ALPHA_PENDING',
        title: `${uiEm('ui_warn', '[!]')} KHÔNG CÓ ALPHA ĐỘT KÍCH`,
        description: '• Hiện không có Alpha Ma Vương nào đang chặn đường đạo hữu.',
        color: '#f59e0b',
      });
    }

    const hasExplicitMs = responseMs !== undefined && responseMs !== null && Number.isFinite(Number(responseMs)) && Number(responseMs) >= 0;
    const serverElapsedMs = state.alpha_issued_at_ms !== null && state.alpha_issued_at_ms !== undefined
      ? Math.max(0, nowMs - Number(state.alpha_issued_at_ms))
      : null;
    const effectiveResponseMs = hasExplicitMs && serverElapsedMs !== null
      ? Math.min(Number(responseMs), serverElapsedMs)
      : (hasExplicitMs ? Number(responseMs) : (serverElapsedMs ?? SANTHU_ALPHA_CONFIG.roboticClickMs));

    const isRobotic = effectiveResponseMs < SANTHU_ALPHA_CONFIG.roboticClickMs;
    const actionMatched = canonicalAction === expectedAction;

    // 1. Robotic click (<1200ms) -> soft +8s cooldown, 0 reward, never ban/freeze
    if (isRobotic) {
      const nextStrikes = state.macro_strike_count + 1;
      const nextCdUntil = nowMs + SANTHU_ALPHA_CONFIG.softCooldownMs;
      const nextState = {
        ...state,
        alpha_pending_counter: null,
        alpha_pending_zone: null,
        alpha_pending_tier: null,
        alpha_pending_boss_id: null,
        alpha_issued_at_ms: null,
        macro_strike_count: nextStrikes,
        soft_cd_until_ms: nextCdUntil,
      };
      const casRes = await saveSanthuState(db, nextState, nowMs, { isNew, prevUpdatedAt });
      if (!casRes.ok || casRes.conflict) {
        return buildSanthuConcurrentConflictResponse();
      }

      return buildSanthuResponse({
        success: true,
        status: 200,
        title: `${uiEm('ui_clock_timer', '[CD]')} PHẢN XẠ QUÁ NHANH — HỒI KHÍ NHẸ 8S`,
        description: [
          `• **${boss.name}** đã kịp thoát đi do thao tác phản xạ quá nhanh (**${effectiveResponseMs}ms** < ${SANTHU_ALPHA_CONFIG.roboticClickMs}ms).`,
          `• Áp dụng hồi khí nhẹ **+8s** *(không khóa hay phạt tài khoản)*. Sau 8s đạo hữu tiếp tục săn bình thường.`,
        ].join('\n'),
        color: '#f59e0b',
        thumbnailUrl: boss.thumbnailUrl,
        extra: {
          alphaResult: {
            victory: false,
            isRobotic: true,
            responseMs: effectiveResponseMs,
            expectedAction,
            submittedAction: canonicalAction,
            ltEarned: 0,
            mhtEarned: 0,
            bondGained: 0,
            macroStrikeCount: nextStrikes,
            softCooldownApplied: true,
            softCooldownMs: SANTHU_ALPHA_CONFIG.softCooldownMs,
            accountBanned: false,
            accountFrozen: false,
          },
        },
      });
    }

    // 2. Wrong counter at human speed -> increment strike; 3rd consecutive miss adds soft +8s cooldown
    if (!actionMatched) {
      const nextStrikes = state.macro_strike_count + 1;
      const triggerSoftCd = nextStrikes >= SANTHU_ALPHA_CONFIG.macroStrikeThreshold;
      const nextCdUntil = triggerSoftCd ? nowMs + SANTHU_ALPHA_CONFIG.softCooldownMs : state.soft_cd_until_ms;
      const nextState = {
        ...state,
        alpha_pending_counter: null,
        alpha_pending_zone: null,
        alpha_pending_tier: null,
        alpha_pending_boss_id: null,
        alpha_issued_at_ms: null,
        macro_strike_count: triggerSoftCd ? 0 : nextStrikes,
        soft_cd_until_ms: nextCdUntil,
      };
      const casRes = await saveSanthuState(db, nextState, nowMs, { isNew, prevUpdatedAt });
      if (!casRes.ok || casRes.conflict) {
        return buildSanthuConcurrentConflictResponse();
      }

      const expectedLabel = SANTHU_ALPHA_ACTIONS[expectedAction]?.label || expectedAction;
      return buildSanthuResponse({
        success: true,
        status: 200,
        title: `${uiEm('ui_warn', '[!]')} ĐỌC SAI CHIÊU ALPHA — ${boss.name.toUpperCase()} RÚT LUI`,
        description: [
          `• Chiêu chuẩn để khắc chế là **${expectedLabel}**.`,
          triggerSoftCd
            ? `• Sai liên tiếp **3/3** lần — áp dụng hồi khí nhẹ **+8s** *(không khóa tài khoản)*.`
            : `• Số lần sai liên tiếp: **${nextStrikes}/${SANTHU_ALPHA_CONFIG.macroStrikeThreshold}** *(3 lần liên tiếp mới áp dụng hồi khí nhẹ +8s)*.`,
        ].join('\n'),
        color: '#f59e0b',
        thumbnailUrl: boss.thumbnailUrl,
        extra: {
          alphaResult: {
            victory: false,
            isRobotic: false,
            responseMs: effectiveResponseMs,
            expectedAction,
            submittedAction: canonicalAction,
            ltEarned: 0,
            mhtEarned: 0,
            bondGained: 0,
            macroStrikeCount: triggerSoftCd ? 0 : nextStrikes,
            softCooldownApplied: triggerSoftCd,
            softCooldownMs: triggerSoftCd ? SANTHU_ALPHA_CONFIG.softCooldownMs : 0,
            accountBanned: false,
            accountFrozen: false,
          },
        },
      });
    }

    // 3. Victory! Correct counter at human speed -> 1.5x LT burst + 2x MHT + +3 Bond + Codex Alpha Kill
    const [fightsToday, codexRows, assistBonuses] = await Promise.all([
      getActivePveDailyCount(cleanId, SANTHU_MODE_KEY, { nowMs, supabase: db }).then((n) => Math.max(1, n)),
      loadCodexRows(db, cleanId),
      loadSanthuAssistBonusesSafe(db, cleanId, user, pet, allPets),
    ]);
    const veinInfo = getVeinWindowInfo(nowMs);
    const isActiveVein = spawnVeinActive !== null ? spawnVeinActive : (veinInfo.zoneKey === pendingZone.key);
    const veinBonusPct = resolveVeinBonusPct(runtimeCfg);
    const codexBefore = summarizeCodexRows(codexRows);
    const rotationCap = computeDailyFreshFightCap(allPets);
    const decayCfgWithCap = { ...runtimeCfg, freshCap: rotationCap.freshCap };
    const assistMaterialDropPct = Math.min(0.12, Math.max(0, Number(assistBonuses?.materialDropPct || 0)));

    const baseLt = resolveTierBaseLt(pendingTier.tier, runtimeCfg);
    const decayedNormalLt = spawnDecayMult !== null
      ? Math.max(1, Math.round(baseLt * spawnDecayMult))
      : applySoftDecayLt(baseLt, fightsToday, { cfg: runtimeCfg, freshCap: rotationCap.freshCap });
    const ltEarned = Math.max(1, Math.round(decayedNormalLt * SANTHU_ALPHA_CONFIG.ltBurstMult));

    const veinMult = isActiveVein ? (1 + veinBonusPct / 100) : 1;
    const codexMult = 1 + (codexBefore.pveEfficiencyBonusPct / 100);
    const assistMatMult = 1 + assistMaterialDropPct;
    const mhtEarned = Math.max(2, Math.round(pendingTier.baseMht * veinMult * codexMult * assistMatMult * SANTHU_ALPHA_CONFIG.mhtMult));

    // Bond +3 capped by daily limit (+25/day normal, +40/day with Hương Dụ or lure-triggered Alpha)
    const bondDailyCap = (state.lure_charges > 0 || alphaLureActive)
      ? SANTHU_ALPHA_CONFIG.lureDailyBondCap
      : SANTHU_ALPHA_CONFIG.baseDailyBondCap;
    const allowedBond = Math.min(
      SANTHU_ALPHA_CONFIG.alphaBondGain,
      Math.max(0, bondDailyCap - state.bond_pts_today),
    );
    const plannedBondGain = pet ? allowedBond : 0;

    // Advance active Bounty alpha kill if any
    const bountyStep = advanceActiveBounty(state.active_bounty, { addAlpha: 1 });
    const bonusBountyMht = bountyStep.completedNow ? bountyStep.rewardMht : 0;
    const bonusBountyCodex = bountyStep.completedNow ? bountyStep.rewardCodexPoints : 0;

    // Prepare Đồ Giám alpha_kills + codex_points
    const prevZoneCodex = codexBefore.byZone.get(pendingZone.key) || {
      zone_key: pendingZone.key,
      kills: 0,
      alpha_kills: 0,
      codex_points: 0,
      discovered_species: [],
    };
    const codexGainTotal = SANTHU_ALPHA_CONFIG.alphaCodexPoints + bonusBountyCodex;
    const codexAfter = computeSanthuCodexBonus(codexBefore.totalCodexPoints + codexGainTotal);
    const totalMhtGain = mhtEarned + bonusBountyMht;

    const nextState = {
      ...state,
      ma_hon_tinh: state.ma_hon_tinh + totalMhtGain,
      alpha_pending_counter: null,
      alpha_pending_zone: null,
      alpha_pending_tier: null,
      alpha_pending_boss_id: null,
      alpha_issued_at_ms: null,
      macro_strike_count: 0,
      bond_pts_today: state.bond_pts_today + plannedBondGain,
      active_bounty: bountyStep.nextBounty,
      unlocked_titles: codexAfter.unlockedTitles,
      lifetime_alpha_wins: state.lifetime_alpha_wins + 1,
      lifetime_lt: state.lifetime_lt + ltEarned,
      lifetime_mht: state.lifetime_mht + totalMhtGain,
    };

    // Claim/clear alpha_pending_counter via strict optimistic CAS BEFORE settling LT/Bond/Codex
    const casRes = await saveSanthuState(db, nextState, nowMs, { isNew, prevUpdatedAt });
    if (!casRes.ok || casRes.conflict) {
      return buildSanthuConcurrentConflictResponse();
    }
    const committedUpdatedAt = casRes.payload?.updated_at ?? null;

    const prevLtBalance = Number(user.linh_thach || 0);
    const ltRes = await adjustUserLinhThachAtomic(cleanId, ltEarned, { client: db });
    if (!ltRes.ok) {
      const canRestore = await shouldRestoreSanthuAfterPayoutFailure(db, cleanId, prevLtBalance, ltEarned, ltRes);
      if (canRestore) {
        await restoreSanthuStateSafe(db, cleanId, { isNew, prevRow, committedUpdatedAt }, 'resolveAlphaAmbush:lt_failed');
      }
      return buildSanthuResponse({
        success: false,
        status: 500,
        error: ltRes.error || 'LT_SETTLEMENT_FAILED',
        title: `${uiEm('ui_warn', '[!]')} CHƯA THỂ QUYẾT TOÁN THƯỞNG ALPHA`,
        description: '• Giao dịch cộng Linh Thạch tạm thời gián đoạn, vui lòng thử lại.',
        color: '#ef4444',
      });
    }

    const bondAward = await awardSanthuBond(db, cleanId, pet, allowedBond, nowMs);
    const bondGained = bondAward.gainedPoints;
    const nextBondPtsToday = state.bond_pts_today + bondGained;
    if (bondGained !== plannedBondGain) {
      nextState.bond_pts_today = nextBondPtsToday;
      await saveSanthuState(db, nextState, nowMs, { isNew: false, prevUpdatedAt: committedUpdatedAt }).catch(() => {});
    }

    const { error: codexErr } = await db
      .from('santhu_codex_progress')
      .upsert({
        user_id: cleanId,
        zone_key: pendingZone.key,
        kills: prevZoneCodex.kills,
        alpha_kills: prevZoneCodex.alpha_kills + 1,
        codex_points: prevZoneCodex.codex_points + codexGainTotal,
        discovered_species: prevZoneCodex.discovered_species,
        updated_at: new Date(nowMs).toISOString(),
      }, { onConflict: 'user_id,zone_key' });
    if (codexErr) {
      throw new Error(codexErr.message || 'SANTHU_CODEX_SAVE_FAILED');
    }

    return buildSanthuResponse({
      success: true,
      status: 200,
      title: `${santhuEm(boss.emojiKey, '*')} HẠ GỤC ALPHA — ${boss.name.toUpperCase()}`,
      description: [
        `• Phản xạ chuẩn **${SANTHU_ALPHA_ACTIONS[canonicalAction].label}** trong **${effectiveResponseMs}ms** — đánh bại **${boss.name}**!`,
        `• **Thưởng Bùng Nổ Alpha (1.5x LT • 2x Ma Hồn Tinh):**`,
        `\u00A0\u00A0↳ Linh Thạch: **+${ltEarned.toLocaleString('en-US')} LT** *(0% Role %LT • Tổng ví: ${Number(ltRes.newBalance ?? 0).toLocaleString('en-US')} LT)*`,
        `\u00A0\u00A0↳ Ma Hồn Tinh: ${santhuEm('ma_hon_tinh', '*')} **+${mhtEarned} MHT** *(Tổng kho: ${nextState.ma_hon_tinh.toLocaleString('en-US')} MHT)*`,
        `\u00A0\u00A0↳ Thiện Cảm Linh Thú: **+${bondGained}** *(Hôm nay: ${nextBondPtsToday}/${bondDailyCap})*`,
        `\u00A0\u00A0↳ Đồ Giám Ma Thú: **+${codexGainTotal} điểm** *(+1 Alpha Kill)*`,
        ...(bountyStep.completedNow
          ? [`• **Hoàn Thành Truy Nã:** ${santhuEm('santhu_bounty', '*')} Nhận thưởng **+${bonusBountyMht} MHT** & **+${bonusBountyCodex} điểm Đồ Giám**!`]
          : []),
      ].join('\n'),
      color: '#10b981',
      thumbnailUrl: boss.thumbnailUrl,
      componentsMeta: buildHubComponentsMeta(nextState, veinInfo, fightsToday, computeDecayMultiplier(fightsToday + 1, decayCfgWithCap)),
      extra: {
        alphaResult: {
          victory: true,
          isRobotic: false,
          responseMs: effectiveResponseMs,
          expectedAction,
          submittedAction: canonicalAction,
          boss,
          ltEarned,
          mhtEarned,
          bountyBonusMht: bonusBountyMht,
          bondGained,
          bondPtsToday: nextBondPtsToday,
          bondDailyCap,
          codexPointsGained: codexGainTotal,
          macroStrikeCount: 0,
          softCooldownApplied: false,
          softCooldownMs: 0,
          accountBanned: false,
          accountFrozen: false,
        },
      },
    });
  });
}

/**
 * Lò Hồn Tinh — Exchange Ma Hồn Tinh for weekly-capped progression items.
 * Weekly caps (VN Monday 00:00 reset):
 *  - `tower_reset_card`: 3 / tuần
 *  - `linh_nguyen_*` (thường): 1 / tuần (shared cap group `linh_nguyen_normal`)
 *  - `ve_cau_tran`: 5 / tuần (credits `users.signature_tickets`)
 * EXPLICITLY FORBIDS `linh_nguyen_hon_nguyen`!
 */
export async function craftSoulFurnace(userId, { recipeId, qty = 1 } = {}, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return buildSanthuResponse({
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      title: `${uiEm('ui_warn', '[!]')} THIẾU ĐỊNH DANH TU SĨ`,
      description: '• Không xác định được `userId` hợp lệ.',
      color: '#ef4444',
    });
  }

  const rawRecipe = String(recipeId || '').trim().toLowerCase();
  if (
    !rawRecipe ||
    FORBIDDEN_FURNACE_ITEMS.includes(rawRecipe) ||
    rawRecipe.includes('hon_nguyen')
  ) {
    const isForbidden = FORBIDDEN_FURNACE_ITEMS.includes(rawRecipe) || rawRecipe.includes('hon_nguyen');
    return buildSanthuResponse({
      success: false,
      status: 400,
      error: isForbidden ? 'FORBIDDEN_FURNACE_RECIPE' : 'INVALID_FURNACE_RECIPE',
      title: `${uiEm('ui_warn', '[!]')} ${isForbidden ? 'CÔNG THỨC BỊ CẤM TẠI LÒ HỒN TINH' : 'CÔNG THỨC KHÔNG HỢP LỆ'}`,
      description: isForbidden
        ? '• Lò Hồn Tinh **tuyệt đối không cho phép** chế tác `linh_nguyen_hon_nguyen`.'
        : '• Công thức hợp lệ: `tower_reset_card` (3/tuần), `linh_nguyen_than_thoai` / `linh_nguyen_tien` (1/tuần), `ve_cau_tran` (5/tuần).',
      color: '#ef4444',
    });
  }

  const canonicalId = SANTHU_FURNACE_RECIPE_ALIASES[rawRecipe] || rawRecipe;
  const recipe = SANTHU_FURNACE_RECIPES[canonicalId];
  if (!recipe || FORBIDDEN_FURNACE_ITEMS.includes(recipe.itemId)) {
    return buildSanthuResponse({
      success: false,
      status: 400,
      error: 'INVALID_FURNACE_RECIPE',
      title: `${uiEm('ui_warn', '[!]')} CÔNG THỨC KHÔNG TỒN TẠI`,
      description: '• Công thức Lò Hồn Tinh không tồn tại hoặc không được hỗ trợ.',
      color: '#ef4444',
    });
  }

  const safeQty = parsePositiveSafeInt(qty, { min: 1, max: 10 });
  if (!safeQty) {
    return buildSanthuResponse({
      success: false,
      status: 400,
      error: 'INVALID_QUANTITY',
      title: `${uiEm('ui_warn', '[!]')} SỐ LƯỢNG KHÔNG HỢP LỆ`,
      description: '• Số lượng đổi tại Lò Hồn Tinh phải là số nguyên dương hợp lệ.',
      color: '#ef4444',
    });
  }

  const db = getDb(opts);
  if (!db) {
    return buildSanthuResponse({
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      title: `${uiEm('ui_warn', '[!]')} HỆ THỐNG ĐANG ĐỒNG BỘ`,
      description: '• Cơ sở dữ liệu tạm thời chưa sẵn sàng.',
      color: '#ef4444',
    });
  }

  return withGlobalUserLock(cleanId, async () => {
    const nowMs = resolveNowMs(opts);
    const rng = resolveRng(opts);
    const runtimeCfg = readRuntimeSanthuCfg();

    const { user } = await fetchUserAndActivePetForSanthu(db, cleanId);
    if (!user) {
      return buildSanthuResponse({
        success: false,
        status: 404,
        error: 'USER_NOT_FOUND',
        title: `${uiEm('ui_warn', '[!]')} CHƯA KHỞI TẠO HỒ SƠ TU TIÊN`,
        description: '• Đạo hữu chưa có hồ sơ tu tiên.',
        color: '#f59e0b',
      });
    }

    const { state, isNew, prevUpdatedAt, prevRow } = await loadSanthuStateWithMeta(db, cleanId, nowMs, rng, runtimeCfg);
    const usedThisWeek = Math.max(0, Math.floor(Number(state.furnace_weekly_counts?.[recipe.capGroup] || 0)));
    const remainingThisWeek = Math.max(0, recipe.weeklyCap - usedThisWeek);

    if (usedThisWeek + safeQty > recipe.weeklyCap) {
      return buildSanthuResponse({
        success: false,
        status: 400,
        error: 'FURNACE_WEEKLY_CAP_EXCEEDED',
        title: `${uiEm('ui_warn', '[!]')} ĐẠT TRẦN ĐỔI TUẦN LÒ HỒN TINH`,
        description: `• **${recipe.name}** giới hạn **${recipe.weeklyCap}/tuần** *(đã đổi ${usedThisWeek}/${recipe.weeklyCap}, còn lại ${remainingThisWeek})*.`,
        color: '#f59e0b',
        extra: { usedThisWeek, weeklyCap: recipe.weeklyCap, remainingThisWeek },
      });
    }

    const totalCostMht = recipe.costMht * safeQty;
    if (state.ma_hon_tinh < totalCostMht) {
      return buildSanthuResponse({
        success: false,
        status: 400,
        error: 'INSUFFICIENT_MA_HON_TINH',
        title: `${uiEm('ui_warn', '[!]')} KHÔNG ĐỦ MA HỒN TINH`,
        description: `• Cần ${santhuEm('ma_hon_tinh', '*')} **${totalCostMht.toLocaleString('en-US')} MHT** (hiện có **${state.ma_hon_tinh.toLocaleString('en-US')} MHT**).`,
        color: '#f59e0b',
        extra: { requiredMht: totalCostMht, currentMht: state.ma_hon_tinh },
      });
    }

    // Write-ahead deduct MHT & increment weekly count via strict CAS BEFORE granting item
    const nextCounts = {
      ...state.furnace_weekly_counts,
      [recipe.capGroup]: usedThisWeek + safeQty,
    };
    const nextState = {
      ...state,
      ma_hon_tinh: state.ma_hon_tinh - totalCostMht,
      furnace_weekly_counts: nextCounts,
    };
    const casRes = await saveSanthuState(db, nextState, nowMs, { isNew, prevUpdatedAt });
    if (!casRes.ok || casRes.conflict) {
      return buildSanthuConcurrentConflictResponse();
    }
    const committedUpdatedAt = casRes.payload?.updated_at ?? null;

    let grantRes;
    if (recipe.rewardType === 'signature_ticket') {
      grantRes = await adjustUserSignatureTicketsAtomic(cleanId, safeQty, { client: db });
    } else {
      grantRes = await adjustInventoryQtyAtomic(
        cleanId,
        recipe.itemId,
        recipe.itemCategory || 'consumable',
        safeQty,
        recipe.maxStack ?? null,
        { client: db },
      );
    }

    if (!grantRes?.ok) {
      const ambiguousGrantErr = isAmbiguousNetworkError(grantRes?.error);
      if (!ambiguousGrantErr) {
        // Rollback state safely ONLY on deterministic pre-commit grant failure (e.g. MAX_STACK_EXCEEDED)
        await restoreSanthuStateSafe(db, cleanId, { isNew, prevRow, committedUpdatedAt }, 'craftSoulFurnace:grant_failed');
      } else {
        console.error('[SanThu] Skipping blind furnace rollback on ambiguous network error:', cleanId, grantRes?.error);
      }
      return buildSanthuResponse({
        success: false,
        status: ambiguousGrantErr ? 500 : 400,
        error: grantRes?.error || 'FURNACE_GRANT_FAILED',
        title: `${uiEm('ui_warn', '[!]')} KHÔNG THỂ NHẬN VẬT PHẨM LÒ HỒN TINH`,
        description: grantRes?.error === 'MAX_STACK_EXCEEDED'
          ? `• Túi đã đầy giới hạn trữ **${recipe.name}** (tối đa ${recipe.maxStack}). Ma Hồn Tinh đã được giữ nguyên.`
          : (ambiguousGrantErr
            ? '• Giao dịch Lò Hồn Tinh gặp gián đoạn mạng; vui lòng kiểm tra túi đồ trước khi thử lại.'
            : '• Không thể trao vật phẩm lúc này — Ma Hồn Tinh đã được hoàn lại nguyên vẹn.'),
        color: '#ef4444',
      });
    }

    return buildSanthuResponse({
      success: true,
      status: 200,
      title: `${santhuEm('ma_hon_tinh', '*')} TINH LUYỆN LÒ HỒN TINH THÀNH CÔNG`,
      description: [
        `• Nhận **+${safeQty}x ${recipe.name}**`,
        `\u00A0\u00A0↳ Tiêu hao: ${santhuEm('ma_hon_tinh', '*')} **-${totalCostMht.toLocaleString('en-US')} MHT** *(Còn lại: ${nextState.ma_hon_tinh.toLocaleString('en-US')} MHT)*`,
        `\u00A0\u00A0↳ Hạn mức tuần (${state.furnace_week_key}): **${usedThisWeek + safeQty}/${recipe.weeklyCap}**`,
      ].join('\n'),
      color: '#10b981',
      extra: {
        furnace: {
          recipeId: recipe.id,
          itemId: recipe.itemId,
          qty: safeQty,
          costMht: totalCostMht,
          remainingMht: nextState.ma_hon_tinh,
          usedThisWeek: usedThisWeek + safeQty,
          weeklyCap: recipe.weeklyCap,
          weekKey: state.furnace_week_key,
          newItemQty: grantRes.newQty ?? grantRes.newBalance ?? safeQty,
        },
      },
    });
  });
}

/**
 * Hương Dụ Thú Linh — 1,500 LT for 20 hunts (Alpha cadence 6-8 hunts + daily Bond cap +40/day).
 */
export async function buySanthuLure(userId, { zoneKey } = {}, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return buildSanthuResponse({
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      title: `${uiEm('ui_warn', '[!]')} THIẾU ĐỊNH DANH TU SĨ`,
      description: '• Không xác định được `userId` hợp lệ.',
      color: '#ef4444',
    });
  }

  const db = getDb(opts);
  if (!db) {
    return buildSanthuResponse({
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      title: `${uiEm('ui_warn', '[!]')} HỆ THỐNG ĐANG ĐỒNG BỘ`,
      description: '• Cơ sở dữ liệu tạm thời chưa sẵn sàng.',
      color: '#ef4444',
    });
  }

  return withGlobalUserLock(cleanId, async () => {
    const nowMs = resolveNowMs(opts);
    const rng = resolveRng(opts);
    const runtimeCfg = readRuntimeSanthuCfg();

    const { user } = await fetchUserAndActivePetForSanthu(db, cleanId);
    if (!user) {
      return buildSanthuResponse({
        success: false,
        status: 404,
        error: 'USER_NOT_FOUND',
        title: `${uiEm('ui_warn', '[!]')} CHƯA KHỞI TẠO HỒ SƠ TU TIÊN`,
        description: '• Đạo hữu chưa có hồ sơ tu tiên.',
        color: '#f59e0b',
      });
    }

    const { state, isNew, prevUpdatedAt, prevRow } = await loadSanthuStateWithMeta(db, cleanId, nowMs, rng, runtimeCfg);
    let targetZoneKey = state.selected_zone;
    if (zoneKey !== undefined && zoneKey !== null && String(zoneKey).trim() !== '') {
      const parsed = resolveSanthuZoneKey(zoneKey);
      if (!parsed) {
        return buildSanthuResponse({
          success: false,
          status: 400,
          error: 'INVALID_ZONE',
          title: `${uiEm('ui_warn', '[!]')} KHU VỰC KHÔNG HỢP LỆ`,
          description: `• Vui lòng chọn 1 trong 10 khu nguyên tố hợp lệ.`,
          color: '#ef4444',
        });
      }
      targetZoneKey = parsed;
    }

    const lureCfg = SANTHU_ITEMS.santhu_lure;
    const prevLtBalance = Number(user.linh_thach || 0);
    if (prevLtBalance < lureCfg.costLt) {
      return buildSanthuResponse({
        success: false,
        status: 400,
        error: 'INSUFFICIENT_LT',
        title: `${uiEm('ui_warn', '[!]')} KHÔNG ĐỦ LINH THẠCH MUA HƯƠNG DỤ`,
        description: `• Cần **${lureCfg.costLt.toLocaleString('en-US')} LT** để đốt **${lureCfg.name}** (${lureCfg.charges} trận).`,
        color: '#f59e0b',
      });
    }

    // Debit LT atomically FIRST before writing state so concurrent state updates can NEVER yield free Lure!
    const debit = await adjustUserLinhThachAtomic(cleanId, -lureCfg.costLt, { client: db });
    if (!debit.ok) {
      return buildSanthuResponse({
        success: false,
        status: 400,
        error: debit.error || 'INSUFFICIENT_LT',
        title: `${uiEm('ui_warn', '[!]')} KHÔNG ĐỦ LINH THẠCH MUA HƯƠNG DỤ`,
        description: `• Cần **${lureCfg.costLt.toLocaleString('en-US')} LT** để đốt **${lureCfg.name}** (${lureCfg.charges} trận).`,
        color: '#f59e0b',
      });
    }

    const nextCharges = state.lure_charges + lureCfg.charges;
    const rolledLureThreshold = rollAlphaThreshold(true, rng, runtimeCfg);
    const nextState = {
      ...state,
      selected_zone: targetZoneKey,
      lure_zone: targetZoneKey,
      lure_charges: nextCharges,
      next_alpha_threshold: Math.min(state.next_alpha_threshold, rolledLureThreshold),
    };

    let casRes;
    try {
      casRes = await saveSanthuState(db, nextState, nowMs, { isNew, prevUpdatedAt });
    } catch (saveErr) {
      if (!isAmbiguousNetworkError(saveErr)) {
        await adjustUserLinhThachAtomic(cleanId, lureCfg.costLt, { client: db }).catch(() => {});
      }
      throw saveErr;
    }
    if (!casRes.ok || casRes.conflict) {
      await adjustUserLinhThachAtomic(cleanId, lureCfg.costLt, { client: db }).catch(() => {});
      return buildSanthuConcurrentConflictResponse();
    }

    const zone = SANTHU_ZONES[targetZoneKey];
    return buildSanthuResponse({
      success: true,
      status: 200,
      title: `${santhuEm('santhu_lure', '*')} ĐỐT HƯƠNG DỤ THÚ LINH THÀNH CÔNG`,
      description: [
        `• Đã kích hoạt **${lureCfg.name}** tại ${elementEmoji(zone.elementLabel, '*')} **${zone.name}**!`,
        `\u00A0\u00A0↳ Chi phí: **-${lureCfg.costLt.toLocaleString('en-US')} LT** *(Còn lại: ${Number(debit.newBalance ?? 0).toLocaleString('en-US')} LT)*`,
        `\u00A0\u00A0↳ Hiệu lực: **${nextCharges} trận** *(Alpha xuất hiện sau 6–8 trận • Trần Thiện Cảm +40/ngày)*`,
      ].join('\n'),
      color: zone.color,
      thumbnailUrl: zone.thumbnailUrl,
      extra: {
        lure: {
          zoneKey: targetZoneKey,
          costLt: lureCfg.costLt,
          chargesAdded: lureCfg.charges,
          charges: nextCharges,
          newLtBalance: debit.newBalance,
          dailyBondCap: lureCfg.dailyBondCap,
        },
      },
    });
  });
}

/**
 * Lệnh Truy Nã Ma Thú — LT sink (`3,500 LT` normal / `7,500 LT` elite, `<= 3/ngày`).
 */
export async function acceptSanthuBounty(userId, { tier = 'normal' } = {}, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return buildSanthuResponse({
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      title: `${uiEm('ui_warn', '[!]')} THIẾU ĐỊNH DANH TU SĨ`,
      description: '• Không xác định được `userId` hợp lệ.',
      color: '#ef4444',
    });
  }

  const tierKey = String(tier || 'normal').trim().toLowerCase();
  const bountyCfg = SANTHU_ITEMS.santhu_bounty;
  const tierDef = bountyCfg.tiers[tierKey];
  if (!tierDef) {
    return buildSanthuResponse({
      success: false,
      status: 400,
      error: 'INVALID_BOUNTY_TIER',
      title: `${uiEm('ui_warn', '[!]')} HẠNG TRUY NÃ KHÔNG HỢP LỆ`,
      description: '• Hạng Truy Nã chỉ nhận `normal` (3.500 LT) hoặc `elite` (7.500 LT).',
      color: '#ef4444',
    });
  }

  const db = getDb(opts);
  if (!db) {
    return buildSanthuResponse({
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      title: `${uiEm('ui_warn', '[!]')} HỆ THỐNG ĐANG ĐỒNG BỘ`,
      description: '• Cơ sở dữ liệu tạm thời chưa sẵn sàng.',
      color: '#ef4444',
    });
  }

  return withGlobalUserLock(cleanId, async () => {
    const nowMs = resolveNowMs(opts);
    const rng = resolveRng(opts);
    const runtimeCfg = readRuntimeSanthuCfg();

    const { user } = await fetchUserAndActivePetForSanthu(db, cleanId);
    if (!user) {
      return buildSanthuResponse({
        success: false,
        status: 404,
        error: 'USER_NOT_FOUND',
        title: `${uiEm('ui_warn', '[!]')} CHƯA KHỞI TẠO HỒ SƠ TU TIÊN`,
        description: '• Đạo hữu chưa có hồ sơ tu tiên.',
        color: '#f59e0b',
      });
    }

    const { state, isNew, prevUpdatedAt, prevRow } = await loadSanthuStateWithMeta(db, cleanId, nowMs, rng, runtimeCfg);
    if (state.bounties_today >= bountyCfg.dailyMax) {
      return buildSanthuResponse({
        success: false,
        status: 400,
        error: 'BOUNTY_DAILY_CAP_EXCEEDED',
        title: `${uiEm('ui_warn', '[!]')} ĐÃ ĐẠT GIỚI HẠN TRUY NÃ HÔM NAY`,
        description: `• Mỗi ngày nhận tối đa **${bountyCfg.dailyMax} Lệnh Truy Nã** *(hôm nay đã nhận ${state.bounties_today}/${bountyCfg.dailyMax})*.`,
        color: '#f59e0b',
      });
    }
    if (state.active_bounty && !state.active_bounty.completed) {
      return buildSanthuResponse({
        success: false,
        status: 409,
        error: 'BOUNTY_ALREADY_ACTIVE',
        title: `${uiEm('ui_warn', '[!]')} ĐANG CÓ LỆNH TRUY NÃ CHƯA XONG`,
        description: `• Đạo hữu hãy hoàn tất **${state.active_bounty.name}** hiện tại trước khi nhận lệnh mới.`,
        color: '#f59e0b',
      });
    }

    const prevLtBalance = Number(user.linh_thach || 0);
    if (prevLtBalance < tierDef.costLt) {
      return buildSanthuResponse({
        success: false,
        status: 400,
        error: 'INSUFFICIENT_LT',
        title: `${uiEm('ui_warn', '[!]')} KHÔNG ĐỦ LINH THẠCH NHẬN TRUY NÃ`,
        description: `• Cần **${tierDef.costLt.toLocaleString('en-US')} LT** để nhận **${tierDef.name}**.`,
        color: '#f59e0b',
      });
    }

    // Debit LT atomically FIRST before writing state so concurrent state updates can NEVER yield free Elite Bounty!
    const debit = await adjustUserLinhThachAtomic(cleanId, -tierDef.costLt, { client: db });
    if (!debit.ok) {
      return buildSanthuResponse({
        success: false,
        status: 400,
        error: debit.error || 'INSUFFICIENT_LT',
        title: `${uiEm('ui_warn', '[!]')} KHÔNG ĐỦ LINH THẠCH NHẬN TRUY NÃ`,
        description: `• Cần **${tierDef.costLt.toLocaleString('en-US')} LT** để nhận **${tierDef.name}**.`,
        color: '#f59e0b',
      });
    }

    const activeBounty = {
      tier: tierDef.id,
      name: tierDef.name,
      zoneKey: state.selected_zone,
      targetKills: tierDef.targetKills,
      currentKills: 0,
      targetAlpha: tierDef.targetAlpha,
      currentAlpha: 0,
      rewardMht: tierDef.rewardMht,
      rewardCodexPoints: tierDef.rewardCodexPoints,
      acceptedAtMs: nowMs,
      completed: false,
    };

    const nextState = {
      ...state,
      bounties_today: state.bounties_today + 1,
      active_bounty: activeBounty,
    };

    let casRes;
    try {
      casRes = await saveSanthuState(db, nextState, nowMs, { isNew, prevUpdatedAt });
    } catch (saveErr) {
      if (!isAmbiguousNetworkError(saveErr)) {
        await adjustUserLinhThachAtomic(cleanId, tierDef.costLt, { client: db }).catch(() => {});
      }
      throw saveErr;
    }
    if (!casRes.ok || casRes.conflict) {
      await adjustUserLinhThachAtomic(cleanId, tierDef.costLt, { client: db }).catch(() => {});
      return buildSanthuConcurrentConflictResponse();
    }

    const bountyZoneThumb = SANTHU_ZONES[state.selected_zone]?.thumbnailUrl || null;
    return buildSanthuResponse({
      success: true,
      status: 200,
      title: `${santhuEm('santhu_bounty', '*')} NHẬN ${tierDef.name.toUpperCase()} THÀNH CÔNG`,
      description: [
        `• Chi phí: **-${tierDef.costLt.toLocaleString('en-US')} LT** *(Còn lại: ${Number(debit.newBalance ?? 0).toLocaleString('en-US')} LT)*`,
        `• **Mục Tiêu Hoàn Thành:** Hạ **${tierDef.targetKills}** Ma Thú${tierDef.targetAlpha > 0 ? ` + **${tierDef.targetAlpha}** Alpha Ma Vương` : ''}`,
        `\u00A0\u00A0↳ Thưởng hoàn tất: ${santhuEm('ma_hon_tinh', '*')} **+${tierDef.rewardMht} MHT** • **+${tierDef.rewardCodexPoints} điểm Đồ Giám**`,
        `\u00A0\u00A0↳ Lượt Truy Nã hôm nay: **${nextState.bounties_today}/${bountyCfg.dailyMax}**`,
      ].join('\n'),
      color: tierDef.id === 'elite' ? '#dc2626' : '#d97706',
      thumbnailUrl: bountyZoneThumb,
      extra: {
        bounty: {
          ...activeBounty,
          costLt: tierDef.costLt,
          bountiesToday: nextState.bounties_today,
          dailyMax: bountyCfg.dailyMax,
          newLtBalance: debit.newBalance,
        },
      },
    });
  });
}

/**
 * GET Đồ Giám Ma Thú (`V3.1-A A2`) progress across all 10 elemental zones.
 * Strictly PvE-only efficiency (+1%..+15%) + milestone Titles (`0%` PvP).
 */
export async function getSanthuCodex(userId, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return buildSanthuResponse({
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      title: `${uiEm('ui_warn', '[!]')} THIẾU ĐỊNH DANH TU SĨ`,
      description: '• Không xác định được `userId` hợp lệ để xem Đồ Giám Ma Thú.',
      color: '#ef4444',
    });
  }

  const db = getDb(opts);
  if (!db) {
    return buildSanthuResponse({
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      title: `${uiEm('ui_warn', '[!]')} HỆ THỐNG ĐANG ĐỒNG BỘ`,
      description: '• Cơ sở dữ liệu tạm thời chưa sẵn sàng.',
      color: '#ef4444',
    });
  }

  const rows = await loadCodexRows(db, cleanId);
  const codex = summarizeCodexRows(rows);

  const lines = [
    `• **Tổng Tiến Độ Đồ Giám:** Cấp **${codex.level}/${codex.maxLevel}** (${codex.totalCodexPoints.toLocaleString('en-US')} điểm • ${codex.progressPct}%)`,
    `\u00A0\u00A0↳ Hiệu suất PvE Săn Thú: **+${codex.pveEfficiencyBonusPct}%** *(Trần +15% • PvP: **0%**)*`,
    `\u00A0\u00A0↳ Loài Thuần Linh Thú đã ghi nhận: **${codex.discoveredSpeciesCount}/${codex.totalPureSpecies}** • Tổng hạ gục: **${codex.totalKills}** *(Alpha: ${codex.totalAlphaKills})*`,
    `• **Danh Hiệu Mở Khóa:** ${codex.unlockedTitles.length > 0 ? codex.unlockedTitles.map((t) => `\`${t}\``).join(' • ') : '*Chưa mở khóa (đạt Cấp 3)*'}`,
    `• **Chi Tiết 10 Khu Nguyên Tố:**`,
    ...codex.zones.map(
      (z) => `\u00A0\u00A0↳ ${elementEmoji(z.elementLabel, '*')} **${z.zoneName}:** ${z.kills} diệt • ${z.discovered_species.length}/${z.poolSize} loài • ${z.codex_points}đ`,
    ),
  ];

  return buildSanthuResponse({
    success: true,
    status: 200,
    title: `${santhuEm('ma_hon_tinh', '*')} ĐỒ GIÁM MA THÚ — V3.1-A`,
    description: lines.join('\n'),
    color: '#8b5cf6',
    thumbnailUrl: SANTHU_ZONES[getActiveVeinZone(resolveNowMs(opts))].thumbnailUrl,
    componentsMeta: {
      codex_level: codex.level,
      pve_bonus_pct: codex.pveEfficiencyBonusPct,
      pvp_bonus_pct: 0,
    },
    extra: { codex },
  });
}
