/**
 * src/services/truytinhService.js
 * SuMi Ver 3.0 — /truytinh (« Quan Tinh Trích Nguyệt »)
 *
 * Core Invariants:
 *  - Unlock Lv.1+, 0 LT initial capital.
 *  - 8 active turns/day rotating Kính Tinh Bàn (live omen -> counter-action: 1.20x / 1.00x / 0.85x).
 *  - 1 passive Bình Lưu Ly collecting starlight dew up to 12h (claimable anytime >= 1h, proportional).
 *  - Nhị Thập Bát Tú Đồ Giám (28 Constellations, 4 quadrants x 7) contributing smoothly to 1.000..1.350x.
 *  - Hard internal multiplier cap DAILY_MODE_MAX_MULT = 1.350; 0.00% external %LT Discord Role bonus leakage.
 *  - Tool upgrades consume ONLY Tinh Huy (0 LT spent).
 *  - UTC+7 (Asia/Ho_Chi_Minh) daily reset & atomic LT settlement via withGlobalUserLock + adjustUserLinhThachAtomic.
 *  - Zero raw Windows Unicode pictographs; flush `•` & single-level `\u00A0\u00A0↳` Discord embed guardrail.
 */

import { supabase as _supabase } from '../config/supabase.js';
import { withGlobalUserLock } from '../utils/userMutex.js';
import { adjustUserLinhThachAtomic } from '../utils/atomicLedger.js';
import {
  sanitizeUserId,
  ensureUserInitializedWithClient,
  pickCleanDisplayValue,
} from './profileService.js';
import { em, uiEm, tierEmoji } from '../config/emojiHelper.js';
import {
  DAILY_MODE_UNLOCK_LEVEL,
  DAILY_MODE_INITIAL_CAPITAL_LT,
  DAILY_MODE_MAX_MULT,
  V30_DAILY_EMOJI_FALLBACKS,
  DAILY_RARITY_META,
  TRUYTINH_DAILY_TURNS,
  TRUYTINH_JAR_CAP_HOURS,
  TRUYTINH_JAR_MIN_CLAIM_HOURS,
  TRUYTINH_JAR_LT_PER_HOUR,
  TRUYTINH_JAR_TINH_HUY_PER_HOUR,
  TRUYTINH_FIRST_DISCOVERY_TINH_HUY,
  TRUYTINH_RARITY_PAYOUTS,
  TRUYTINH_QUADRANTS,
  TRUYTINH_QUADRANT_BY_ID,
  TRUYTINH_OMENS,
  TRUYTINH_OMEN_BY_ID,
  TRUYTINH_ACTIONS,
  TRUYTINH_ACTION_BY_ID,
  TRUYTINH_TOOL_TIERS,
  TRUYTINH_TOOL_BY_TIER,
  TRUYTINH_CONSTELLATIONS,
  TRUYTINH_CONSTELLATION_BY_ID,
  TRUYTINH_CONSTELLATIONS_BY_RARITY,
  toValidNowDate,
  getVnDateKey,
  resolveTruytinhActionId,
  resolveTruytinhActionResonance,
  rollRarityKey,
  computeDailyModeInternalMultiplier,
} from '../data/v30DailyModesCatalog.js';

let supabase = _supabase;
let mockExplicitlySet = false;

export function __setSupabaseMockForTruytinh(mockClient) {
  if (mockClient === undefined) {
    supabase = _supabase;
    mockExplicitlySet = false;
  } else {
    supabase = mockClient;
    mockExplicitlySet = true;
  }
}

export function __resetTruytinhTestStore() {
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

function v30Em(key, asciiFallback = '*') {
  const fallbackKey = V30_DAILY_EMOJI_FALLBACKS[key];
  const fallbackTag = fallbackKey ? em(fallbackKey, asciiFallback) : asciiFallback;
  return em(key, fallbackTag);
}

const SAFE_LEDGER_ERROR_CODES = new Set([
  'INSUFFICIENT_LT',
  'USER_NOT_FOUND',
  'CONCURRENT_BALANCE_MODIFICATION',
  'DB_UNAVAILABLE',
]);

function normalizeLedgerSettlementError(res, uid, actionLabel) {
  const rawErr = String(res?.error || '').trim();
  console.error(`[TruyTinh] LT settlement failed (${actionLabel}):`, uid, rawErr || 'UNKNOWN');
  return SAFE_LEDGER_ERROR_CODES.has(rawErr) ? rawErr : 'LT_SETTLEMENT_FAILED';
}

function formatDurationShortVi(ms) {
  const safeMs = Math.max(0, Math.floor(Number(ms) || 0));
  const totalSec = Math.floor(safeMs / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  if (h > 0) return `${h}g ${String(m).padStart(2, '0')}p`;
  if (m > 0) return `${m}p`;
  return `${Math.max(1, totalSec)}s`;
}

function parseCodexArray(raw) {
  let arr = raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      arr = JSON.parse(raw);
    } catch {
      arr = [];
    }
  }
  if (!Array.isArray(arr)) return [];
  const valid = [];
  const seen = new Set();
  for (const id of arr) {
    const clean = String(id || '').trim();
    if (clean && TRUYTINH_CONSTELLATION_BY_ID[clean] && !seen.has(clean)) {
      seen.add(clean);
      valid.push(clean);
    }
  }
  return valid;
}

function rollNextOmen(rng = Math.random) {
  const idx = Math.floor(Math.min(0.999999999, Math.max(0, Number(rng()) || 0)) * TRUYTINH_OMENS.length);
  return TRUYTINH_OMENS[idx] || TRUYTINH_OMENS[0];
}

function buildEmptyTruytinhState(uid, todayKey, nowIso, rng = Math.random) {
  return {
    user_id: uid,
    tool_tier: 1,
    tinh_huy: 0,
    daily_date: todayKey,
    turns_used_today: 0,
    current_omen: rollNextOmen(rng).id,
    jar_started_at: nowIso,
    jar_claims_today: 0,
    codex_unlocked: [],
    lifetime_lt: 0,
    lifetime_turns: 0,
    updated_at: nowIso,
  };
}

function isUniqueConflictError(err) {
  if (!err) return false;
  const code = String(err.code || '').trim();
  if (code === '23505') return true;
  return /duplicate key|unique constraint|23505/i.test(String(err.message || ''));
}

function computeNextCasUpdatedAt(prevUpdatedAt, nowIso) {
  const nowMs = Date.parse(nowIso);
  const prevMs = prevUpdatedAt ? Date.parse(prevUpdatedAt) : NaN;
  if (Number.isFinite(prevMs) && (!Number.isFinite(nowMs) || nowMs <= prevMs)) {
    return new Date(prevMs + 1).toISOString();
  }
  const candidate = Number.isFinite(nowMs) ? nowIso : new Date().toISOString();
  if (prevUpdatedAt && String(candidate) === String(prevUpdatedAt)) {
    return new Date((Number.isFinite(nowMs) ? nowMs : Date.now()) + 1).toISOString();
  }
  return candidate;
}

function normalizeTruytinhState(row, uid, todayKey, nowIso, rng = Math.random) {
  if (!row || typeof row !== 'object') {
    return {
      state: buildEmptyTruytinhState(uid, todayKey, nowIso, rng),
      isNew: true,
      needsPersist: true,
      prevUpdatedAt: null,
      prevRow: null,
    };
  }
  const sameDay = String(row.daily_date || '') === todayKey;
  const rawOmen = String(row.current_omen || '').trim();
  const safeOmen = TRUYTINH_OMEN_BY_ID[rawOmen] ? rawOmen : rollNextOmen(rng).id;
  const jarStartedMs = Date.parse(row.jar_started_at);
  const jarStartedAt = Number.isFinite(jarStartedMs) ? new Date(jarStartedMs).toISOString() : nowIso;

  const state = {
    user_id: uid,
    tool_tier: Math.min(5, Math.max(1, Math.floor(Number(row.tool_tier || 1)))),
    tinh_huy: Math.max(0, Math.floor(Number(row.tinh_huy || 0))),
    daily_date: todayKey,
    turns_used_today: sameDay ? Math.max(0, Math.floor(Number(row.turns_used_today || 0))) : 0,
    current_omen: safeOmen,
    jar_started_at: jarStartedAt,
    jar_claims_today: sameDay ? Math.max(0, Math.floor(Number(row.jar_claims_today || 0))) : 0,
    codex_unlocked: parseCodexArray(row.codex_unlocked),
    lifetime_lt: Math.max(0, Math.floor(Number(row.lifetime_lt || 0))),
    lifetime_turns: Math.max(0, Math.floor(Number(row.lifetime_turns || 0))),
    updated_at: row.updated_at || nowIso,
  };

  return {
    state,
    isNew: false,
    needsPersist: !sameDay || !TRUYTINH_OMEN_BY_ID[rawOmen] || !Number.isFinite(jarStartedMs),
    prevUpdatedAt: row.updated_at ?? null,
    prevRow: { ...row },
  };
}

function buildConcurrentConflictResult() {
  const conflictMsg = 'Thao tác vừa được xử lý ở tiến trình khác — vui lòng thử lại!';
  return buildDiscordResult({
    success: false,
    status: 409,
    error: 'CONCURRENT_STATE_CONFLICT',
    title: `${uiEm('ui_warn')} XUNG ĐỘT DỮ LIỆU ĐỒNG THỜI`,
    description: `• ${conflictMsg}`,
    color: '#f59e0b',
    extra: {
      ok: false,
      message: conflictMsg,
    },
  });
}

function buildDiscordResult({
  success = true,
  status = 200,
  error = null,
  title,
  description,
  color = '#6366f1',
  footer = '',
  components = [],
  extra = {},
}) {
  const cleanTitle = String(title || '').trim();
  const cleanDesc = String(description || '').trim();
  const embed = {
    title: cleanTitle,
    description: cleanDesc,
    color,
    ...(footer ? { footer: { text: footer } } : {}),
  };
  return {
    success,
    status,
    ...(error ? { error } : {}),
    title: cleanTitle,
    description: cleanDesc,
    message: cleanDesc,
    color,
    content: '',
    embeds: [embed],
    components,
    external_role_lt_bonus_pct: 0,
    ...extra,
  };
}

function buildTruytinhComponents(state, jarStatus) {
  const turnsLeft = Math.max(0, TRUYTINH_DAILY_TURNS - state.turns_used_today);
  const nextTier = TRUYTINH_TOOL_BY_TIER[state.tool_tier + 1] || null;
  const canUpgrade = Boolean(nextTier && state.tinh_huy >= nextTier.cost_tinh_huy);

  return [
    {
      type: 1,
      components: TRUYTINH_ACTIONS.map((a) => ({
        type: 2,
        style: a.id === TRUYTINH_OMEN_BY_ID[state.current_omen]?.optimal_action ? 1 : 2,
        custom_id: `truytinh_act_${a.id}`,
        label: `${a.short_name} (${turnsLeft}/${TRUYTINH_DAILY_TURNS})`,
        disabled: turnsLeft <= 0,
      })),
    },
    {
      type: 1,
      components: [
        {
          type: 2,
          style: jarStatus.ready ? 3 : 2,
          custom_id: 'truytinh_claim_jar',
          label: jarStatus.ready
            ? `Thu Bình Lưu Ly (${jarStatus.hoursCapped.toFixed(1)}g/12g)`
            : `Bình Lưu Ly (${jarStatus.hoursCapped.toFixed(1)}g/12g)`,
          disabled: !jarStatus.ready,
        },
        {
          type: 2,
          style: canUpgrade ? 3 : 2,
          custom_id: 'truytinh_upgrade_tool',
          label: nextTier
            ? `Nâng Kính Bậc ${nextTier.tier} (${nextTier.cost_tinh_huy} Tinh Huy)`
            : 'Kính Tinh Bàn Tối Đa (Bậc 5)',
          disabled: !canUpgrade,
        },
      ],
    },
  ];
}

function computeJarStatus(state, nowMs, internalMult) {
  const startedMs = Date.parse(state.jar_started_at);
  const elapsedMs = Number.isFinite(startedMs) ? Math.max(0, nowMs - startedMs) : 0;
  const elapsedHoursRaw = elapsedMs / 3_600_000;
  const hoursCapped = Math.min(TRUYTINH_JAR_CAP_HOURS, Math.max(0, elapsedHoursRaw));
  const ready = elapsedHoursRaw >= TRUYTINH_JAR_MIN_CLAIM_HOURS;
  const remainingToMinMs = ready ? 0 : Math.max(0, TRUYTINH_JAR_MIN_CLAIM_HOURS * 3_600_000 - elapsedMs);
  const remainingToFullMs = Math.max(0, TRUYTINH_JAR_CAP_HOURS * 3_600_000 - elapsedMs);
  const preview = resolveTruytinhJarReward({
    elapsedHours: hoursCapped,
    internalMultOverride: internalMult,
  });

  return {
    elapsedMs,
    elapsedHoursRaw,
    hoursCapped,
    ready,
    isFull: elapsedHoursRaw >= TRUYTINH_JAR_CAP_HOURS,
    remainingToMinMs,
    remainingToFullMs,
    previewLt: ready ? preview.ltGained : 0,
    previewTinhHuy: ready ? preview.tinhHuyGained : 0,
  };
}

// =========================================================================
// PURE PROGRESSION & REWARD ENGINE (SHARED BY LIVE SERVICE & MONTE CARLO)
// =========================================================================

export function computeTruytinhInternalMultiplier({
  toolTier = 1,
  codexCount = 0,
  playerLevel = 1,
  petLevel = 1,
} = {}) {
  return computeDailyModeInternalMultiplier({
    mode: 'truytinh',
    tier: toolTier,
    codexCount,
    playerLevel,
    petLevel,
  });
}

export function resolveTruytinhTurnReward({
  omenId = 'sao_bang',
  actionId = 'thu_tinh_vong',
  toolTier = 1,
  codexCount = 0,
  playerLevel = 1,
  petLevel = 1,
  unlockedSet = null,
  rng = Math.random,
} = {}) {
  const multInfo = computeTruytinhInternalMultiplier({ toolTier, codexCount, playerLevel, petLevel });
  const resonance = resolveTruytinhActionResonance(omenId, actionId);
  const rarityKey = rollRarityKey(rng);
  const pool = TRUYTINH_CONSTELLATIONS_BY_RARITY[rarityKey] || TRUYTINH_CONSTELLATIONS_BY_RARITY.common;
  const pickIdx = Math.floor(Math.min(0.999999999, Math.max(0, Number(rng()) || 0)) * pool.length);
  const constellation = pool[pickIdx] || TRUYTINH_CONSTELLATIONS[0];
  const payout = TRUYTINH_RARITY_PAYOUTS[rarityKey] || TRUYTINH_RARITY_PAYOUTS.common;
  const toolMeta = TRUYTINH_TOOL_BY_TIER[Math.min(5, Math.max(1, Math.floor(Number(toolTier) || 1)))] || TRUYTINH_TOOL_TIERS[0];

  // Uniform shimmer jitter in [0.95, 1.05] (exact mean = 1.00)
  const jitter = 0.95 + (Math.min(0.999999999, Math.max(0, Number(rng()) || 0)) * 0.1);
  const ltGained = Math.max(1, Math.round(payout.baseLt * resonance.multiplier * jitter * multInfo.multiplier));

  const isNewDiscovery = unlockedSet instanceof Set ? !unlockedSet.has(constellation.id) : false;
  const discoveryBonusTinhHuy = isNewDiscovery ? TRUYTINH_FIRST_DISCOVERY_TINH_HUY : 0;
  const tinhHuyGained = payout.tinhHuy + resonance.tinhHuyBonus + toolMeta.tinh_huy_bonus + discoveryBonusTinhHuy;

  return {
    constellation,
    rarityKey,
    rarityLabel: DAILY_RARITY_META[rarityKey]?.label || 'Phàm Phẩm',
    resonance,
    internalMultiplier: multInfo.multiplier,
    internalBreakdown: multInfo.breakdown,
    ltGained,
    tinhHuyGained,
    isNewDiscovery,
    discoveryBonusTinhHuy,
    externalRoleLtBonusPct: 0,
  };
}

export function resolveTruytinhJarReward({
  elapsedHours = 0,
  toolTier = 1,
  codexCount = 0,
  playerLevel = 1,
  petLevel = 1,
  internalMultOverride = null,
} = {}) {
  const safeHours = Math.min(TRUYTINH_JAR_CAP_HOURS, Math.max(0, Number(elapsedHours) || 0));
  const multInfo = internalMultOverride !== null
    ? { multiplier: Math.min(DAILY_MODE_MAX_MULT, Math.max(1.0, Number(internalMultOverride) || 1.0)), breakdown: null }
    : computeTruytinhInternalMultiplier({ toolTier, codexCount, playerLevel, petLevel });

  if (safeHours < TRUYTINH_JAR_MIN_CLAIM_HOURS) {
    return {
      hoursClaimed: 0,
      ltGained: 0,
      tinhHuyGained: 0,
      internalMultiplier: multInfo.multiplier,
      externalRoleLtBonusPct: 0,
    };
  }

  const ltGained = Math.max(1, Math.round(safeHours * TRUYTINH_JAR_LT_PER_HOUR * multInfo.multiplier));
  const tinhHuyGained = Math.max(1, Math.floor(safeHours * TRUYTINH_JAR_TINH_HUY_PER_HOUR));

  return {
    hoursClaimed: Number(safeHours.toFixed(2)),
    ltGained,
    tinhHuyGained,
    internalMultiplier: multInfo.multiplier,
    externalRoleLtBonusPct: 0,
  };
}

/**
 * Deterministic 7-day weekly simulator using the exact live turn & jar payout engine.
 * External `roleLtMultiplier` is intentionally ignored (0.00% effect).
 */
export function simulateTruytinhWeek({
  playerLevel = 1,
  petLevel = 1,
  toolTier = 1,
  codexCount = 0,
  optimalRate = 1.0,
  jarClaimsPerDay = 2,
  jarHoursPerClaim = TRUYTINH_JAR_CAP_HOURS,
  rng = Math.random,
} = {}) {
  let activeLt = 0;
  let passiveLt = 0;
  let tinhHuy = 0;

  for (let day = 0; day < 7; day += 1) {
    for (let turn = 0; turn < TRUYTINH_DAILY_TURNS; turn += 1) {
      const omen = rollNextOmen(rng);
      const skillRoll = rng();
      const actionId = skillRoll < optimalRate ? omen.optimal_action : omen.neutral_action;
      const res = resolveTruytinhTurnReward({
        omenId: omen.id,
        actionId,
        toolTier,
        codexCount,
        playerLevel,
        petLevel,
        rng,
      });
      activeLt += res.ltGained;
      tinhHuy += res.tinhHuyGained;
    }

    for (let c = 0; c < jarClaimsPerDay; c += 1) {
      const jar = resolveTruytinhJarReward({
        elapsedHours: jarHoursPerClaim,
        toolTier,
        codexCount,
        playerLevel,
        petLevel,
      });
      passiveLt += jar.ltGained;
      tinhHuy += jar.tinhHuyGained;
    }
  }

  return {
    totalLt: activeLt + passiveLt,
    activeLt,
    passiveLt,
    tinhHuy,
    internalMultiplier: computeTruytinhInternalMultiplier({ toolTier, codexCount, playerLevel, petLevel }).multiplier,
    externalRoleLtBonusPct: 0,
  };
}

// =========================================================================
// DB HELPERS
// =========================================================================

async function fetchUserAndPetLevel(db, uid, opts = {}) {
  let { data: user, error: userErr } = await db
    .from('users')
    .select('user_id, username, level, linh_thach')
    .eq('user_id', uid)
    .maybeSingle();
  if (userErr) throw new Error(userErr.message || 'USER_QUERY_FAILED');

  if (!user) {
    try {
      const initRes = await ensureUserInitializedWithClient(db, uid, {
        username: pickCleanDisplayValue(opts.username, opts.fallbackUsername),
      });
      user = initRes?.user || null;
    } catch {
      user = null;
    }
  }
  if (!user) return null;

  let petLevel = 1;
  try {
    const { data: activePet } = await db
      .from('user_pets')
      .select('level')
      .eq('user_id', uid)
      .eq('is_active', true)
      .order('level', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (activePet && Number.isFinite(Number(activePet.level))) {
      petLevel = Math.max(1, Math.floor(Number(activePet.level)));
    }
  } catch {
    petLevel = 1;
  }

  return {
    user_id: uid,
    username: String(user.username || `Tu Sĩ ${uid.slice(-4)}`),
    level: Math.max(DAILY_MODE_UNLOCK_LEVEL, Math.floor(Number(user.level || 1))),
    linh_thach: Math.max(0, Math.floor(Number(user.linh_thach || 0))),
    petLevel,
  };
}

async function fetchTruytinhState(db, uid, todayKey, nowIso, rng = Math.random) {
  const { data: row, error } = await db
    .from('user_truytinh_state')
    .select('*')
    .eq('user_id', uid)
    .maybeSingle();
  if (error) throw new Error(error.message || 'TRUYTINH_STATE_QUERY_FAILED');
  return normalizeTruytinhState(row, uid, todayKey, nowIso, rng);
}

const SAFE_PRECOMMIT_LEDGER_ERRORS = new Set([
  'INSUFFICIENT_LT',
  'USER_NOT_FOUND',
  'INVALID_INPUT',
  'DB_UNAVAILABLE',
  'CONCURRENT_BALANCE_MODIFICATION',
]);

function isAmbiguousNetworkError(errOrMsg) {
  const raw = typeof errOrMsg === 'string'
    ? errOrMsg
    : `${errOrMsg?.code || ''} ${errOrMsg?.message || ''} ${errOrMsg?.details || ''}`;
  return /timeout|timed out|etimedout|econnreset|econnrefused|epipe|08006|08001|57p01|524|504|502|503|fetch failed|network|socket hang up|aborted/i.test(raw);
}

async function shouldRestoreTruytinhAfterPayoutFailure(db, uid, prevBalance, payoutDelta, ltRes) {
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
    if (liveBal >= prevBalance + payoutDelta) return false;
    return true;
  } catch {
    return false;
  }
}

async function commitTruytinhStateCas(db, state, { isNew = false, prevUpdatedAt = null, nowIso } = {}) {
  const nextUpdatedAt = computeNextCasUpdatedAt(prevUpdatedAt, nowIso);
  const payload = {
    user_id: state.user_id,
    tool_tier: state.tool_tier,
    tinh_huy: state.tinh_huy,
    daily_date: state.daily_date,
    turns_used_today: state.turns_used_today,
    current_omen: state.current_omen,
    jar_started_at: state.jar_started_at,
    jar_claims_today: state.jar_claims_today,
    codex_unlocked: state.codex_unlocked,
    lifetime_lt: state.lifetime_lt,
    lifetime_turns: state.lifetime_turns,
    updated_at: nextUpdatedAt,
  };

  if (isNew) {
    const { error } = await db
      .from('user_truytinh_state')
      .insert(payload);
    if (error) {
      if (isUniqueConflictError(error)) {
        return { ok: false, conflict: true, payload: null };
      }
      throw new Error(error.message || 'TRUYTINH_STATE_INSERT_FAILED');
    }
    return { ok: true, conflict: false, payload };
  }

  let updQuery = db
    .from('user_truytinh_state')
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
  if (error) throw new Error(error.message || 'TRUYTINH_STATE_UPDATE_FAILED');
  if (attachedSelect && (!Array.isArray(rows) || rows.length === 0)) {
    return { ok: false, conflict: true, payload: null };
  }
  return { ok: true, conflict: false, payload };
}

async function restoreTruytinhStateSafe(db, uid, { isNew = false, prevRow = null, committedUpdatedAt = null } = {}, actionLabel = 'restore') {
  try {
    if (isNew) {
      const tbl = db.from('user_truytinh_state');
      if (tbl && typeof tbl.delete === 'function') {
        let delQuery = tbl.delete().eq('user_id', uid);
        if (committedUpdatedAt !== null && committedUpdatedAt !== undefined) {
          delQuery = delQuery.eq('updated_at', committedUpdatedAt);
        }
        const { error: delErr } = await delQuery;
        if (delErr) {
          console.error(`[TruyTinh] CRITICAL state delete rollback failed (${actionLabel}):`, uid, delErr.message || delErr);
        }
      }
      return;
    }
    if (!prevRow) return;
    const restorePayload = {
      tool_tier: prevRow.tool_tier,
      tinh_huy: prevRow.tinh_huy ?? 0,
      daily_date: prevRow.daily_date ?? null,
      turns_used_today: prevRow.turns_used_today ?? 0,
      current_omen: prevRow.current_omen,
      jar_started_at: prevRow.jar_started_at,
      jar_claims_today: prevRow.jar_claims_today ?? 0,
      codex_unlocked: prevRow.codex_unlocked ?? [],
      lifetime_lt: prevRow.lifetime_lt ?? 0,
      lifetime_turns: prevRow.lifetime_turns ?? 0,
      ...(prevRow.updated_at !== undefined && prevRow.updated_at !== null ? { updated_at: prevRow.updated_at } : {}),
    };
    let updQuery = db
      .from('user_truytinh_state')
      .update(restorePayload)
      .eq('user_id', uid);
    if (committedUpdatedAt !== null && committedUpdatedAt !== undefined) {
      updQuery = updQuery.eq('updated_at', committedUpdatedAt);
    }
    const { error: updErr } = await updQuery;
    if (updErr) {
      console.error(`[TruyTinh] CRITICAL state restore rollback failed (${actionLabel}):`, uid, updErr.message || updErr);
    }
  } catch (rbErr) {
    console.error(`[TruyTinh] CRITICAL state restore rollback threw (${actionLabel}):`, uid, rbErr?.message || rbErr);
  }
}

function validateUserIdOrErr(userId) {
  const uid = sanitizeUserId(userId);
  if (!uid || !/^[0-9]{17,20}$/.test(uid)) {
    return {
      ok: false,
      response: buildDiscordResult({
        success: false,
        status: 400,
        error: 'INVALID_USER_ID',
        title: `${uiEm('ui_cross')} ID NGƯỜI DÙNG KHÔNG HỢP LỆ`,
        description: '• Discord User ID không hợp lệ để mở đài Quan Tinh.',
        color: '#ef4444',
      }),
    };
  }
  return { ok: true, uid };
}

// =========================================================================
// PUBLIC SERVICE METHODS
// =========================================================================

export async function getTruytinhHub(userId, opts = {}) {
  const idCheck = validateUserIdOrErr(userId);
  if (!idCheck.ok) return idCheck.response;
  const { uid } = idCheck;

  const db = getDb(opts);
  if (!db) {
    return buildDiscordResult({
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      title: `${uiEm('ui_warn')} HỆ THỐNG ĐANG BẢO TRÌ`,
      description: '• Cơ sở dữ liệu chưa sẵn sàng cho đài Quan Tinh.',
      color: '#ef4444',
    });
  }

  const now = toValidNowDate(opts.now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const todayKey = getVnDateKey(now);
  const rng = resolveRng(opts);

  return withGlobalUserLock(uid, async () => {
    const user = await fetchUserAndPetLevel(db, uid, opts);
    if (!user) {
      return buildDiscordResult({
        success: false,
        status: 404,
        error: 'USER_NOT_FOUND',
        title: `${uiEm('ui_cross')} KHÔNG TÌM THẤY HỒ SƠ TU SĨ`,
        description: '• Không thể khởi tạo hoặc đọc hồ sơ người chơi.',
        color: '#ef4444',
      });
    }

    let { state, isNew, prevUpdatedAt, needsPersist } = await fetchTruytinhState(db, uid, todayKey, nowIso, rng);
    if (needsPersist) {
      const casRes = await commitTruytinhStateCas(db, state, { isNew, prevUpdatedAt, nowIso });
      if (casRes.conflict) {
        ({ state } = await fetchTruytinhState(db, uid, todayKey, nowIso, rng));
      } else {
        state = { ...state, updated_at: casRes.payload.updated_at };
      }
    }

    const multInfo = computeTruytinhInternalMultiplier({
      toolTier: state.tool_tier,
      codexCount: state.codex_unlocked.length,
      playerLevel: user.level,
      petLevel: user.petLevel,
    });
    const toolMeta = TRUYTINH_TOOL_BY_TIER[state.tool_tier];
    const nextTier = TRUYTINH_TOOL_BY_TIER[state.tool_tier + 1] || null;
    const omen = TRUYTINH_OMEN_BY_ID[state.current_omen] || TRUYTINH_OMENS[0];
    const jarStatus = computeJarStatus(state, nowMs, multInfo.multiplier);
    const turnsRemaining = Math.max(0, TRUYTINH_DAILY_TURNS - state.turns_used_today);
    const ltEm = em('su_linhthach', '[LT]');

    const quadProgress = TRUYTINH_QUADRANTS.map((q) => {
      const unlockedInQuad = state.codex_unlocked.filter((id) => TRUYTINH_CONSTELLATION_BY_ID[id]?.quadrant === q.id).length;
      return `${q.name.split(' ').slice(-2).join(' ')} ${unlockedInQuad}/7`;
    }).join(' • ');

    const lines = [
      `• ${v30Em('tt_kinh_tinh_ban')} **Kính Tinh Bàn:** **${toolMeta.name}** *(Bậc ${state.tool_tier}/5 • Mở từ Lv.${DAILY_MODE_UNLOCK_LEVEL} • Vốn ${DAILY_MODE_INITIAL_CAPITAL_LT} LT)*`,
      `\u00A0\u00A0↳ **Hệ số nội bộ:** **${multInfo.multiplier.toFixed(3)}x** *(Trần cứng ${DAILY_MODE_MAX_MULT.toFixed(3)}x • Bỏ qua 100% %LT Role ngoài)*`,
      `\u00A0\u00A0↳ **Tinh Huy hiện có:** **${state.tinh_huy.toLocaleString('vi-VN')}** ${v30Em('tt_tinh_huy')} ${nextTier ? `*(Cần **${nextTier.cost_tinh_huy.toLocaleString('vi-VN')}** Tinh Huy lên Bậc ${nextTier.tier} — 0 LT)*` : '*(Đã đạt Bậc tối đa)*'}`,
      `• ${v30Em(omen.emoji_key)} **Thiên Tượng Hiện Tại:** **${omen.name}** *(Lượt hôm nay: **${turnsRemaining}/${TRUYTINH_DAILY_TURNS}**)*`,
      `\u00A0\u00A0↳ *${omen.hint}*`,
      `• ${v30Em('tt_binh_luu_ly')} **Bình Lưu Ly Thu Tinh:** **${jarStatus.hoursCapped.toFixed(1)}/${TRUYTINH_JAR_CAP_HOURS} giờ** ${jarStatus.ready ? `${uiEm('ui_check')} **Sẵn sàng thu** *(+${jarStatus.previewLt.toLocaleString('vi-VN')} ${ltEm} • +${jarStatus.previewTinhHuy} Tinh Huy)*` : `${uiEm('ui_clock_timer')} *Còn ${formatDurationShortVi(jarStatus.remainingToMinMs)} để thu tối thiểu 1g*`}`,
      `• ${em('su_wiki_scroll', '[Do Giam]')} **Nhị Thập Bát Tú Đồ Giám:** **${state.codex_unlocked.length}/28** tinh tú *(Mốc thưởng: ${multInfo.milestonesReached}/4)*`,
      `\u00A0\u00A0↳ ${quadProgress}`,
      `• ${uiEm('ui_bulb_tip')} **Reset ngày:** 00:00 UTC+7 *(Linh Thạch hiện có: **${user.linh_thach.toLocaleString('vi-VN')}** ${ltEm})*`,
    ];

    return buildDiscordResult({
      success: true,
      status: 200,
      title: `${v30Em('tt_kinh_tinh_ban')} QUAN TINH TRÍCH NGUYỆT — /TRUYTINH`,
      description: lines.join('\n'),
      color: '#6366f1',
      footer: `Ngày ${todayKey} (UTC+7) • Trần nội bộ ${DAILY_MODE_MAX_MULT.toFixed(3)}x • 0% Role %LT`,
      components: buildTruytinhComponents(state, jarStatus),
      extra: {
        user_id: uid,
        day_key: todayKey,
        internal_multiplier: multInfo.multiplier,
        internal_breakdown: multInfo.breakdown,
        current_omen: omen,
        jar: jarStatus,
        linh_thach: user.linh_thach,
        state: {
          ...state,
          turns_remaining: turnsRemaining,
          codex_count: state.codex_unlocked.length,
          codex_total: TRUYTINH_CONSTELLATIONS.length,
        },
      },
    });
  });
}

export async function observeTruytinh(userId, actionInput, opts = {}) {
  const idCheck = validateUserIdOrErr(userId);
  if (!idCheck.ok) return idCheck.response;
  const { uid } = idCheck;

  const actionId = resolveTruytinhActionId(actionInput);
  if (!actionId) {
    return buildDiscordResult({
      success: false,
      status: 400,
      error: 'INVALID_ACTION',
      title: `${uiEm('ui_cross')} ĐỘNG TÁC QUAN TINH KHÔNG HỢP LỆ`,
      description: '• Vui lòng chọn một trong 3 động tác: `thu_tinh_vong` (**Thu Tinh Võng**), `ngung_nguyet_kinh` (**Ngưng Nguyệt Kính**), hoặc `dan_thien_khi` (**Dẫn Thiên Khí**).',
      color: '#ef4444',
    });
  }

  const db = getDb(opts);
  if (!db) {
    return buildDiscordResult({
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      title: `${uiEm('ui_warn')} HỆ THỐNG ĐANG BẢO TRÌ`,
      description: '• Cơ sở dữ liệu chưa sẵn sàng cho đài Quan Tinh.',
      color: '#ef4444',
    });
  }

  const now = toValidNowDate(opts.now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const todayKey = getVnDateKey(now);
  const rng = resolveRng(opts);

  return withGlobalUserLock(uid, async () => {
    const user = await fetchUserAndPetLevel(db, uid, opts);
    if (!user) {
      return buildDiscordResult({
        success: false,
        status: 404,
        error: 'USER_NOT_FOUND',
        title: `${uiEm('ui_cross')} KHÔNG TÌM THẤY HỒ SƠ TU SĨ`,
        description: '• Không thể tìm thấy tài khoản tu sĩ để quan tinh.',
        color: '#ef4444',
      });
    }

    const { state, isNew, prevUpdatedAt, prevRow } = await fetchTruytinhState(db, uid, todayKey, nowIso, rng);
    if (state.turns_used_today >= TRUYTINH_DAILY_TURNS) {
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'DAILY_TURNS_EXHAUSTED',
        title: `${uiEm('ui_clock_timer')} ĐÃ HẾT LƯỢT QUAN TINH HÔM NAY (${TRUYTINH_DAILY_TURNS}/${TRUYTINH_DAILY_TURNS})`,
        description: [
          `• Bạn đã dùng hết **${TRUYTINH_DAILY_TURNS}/${TRUYTINH_DAILY_TURNS}** lượt xoay Kính Tinh Bàn hôm nay.`,
          '\u00A0\u00A0↳ Lượt mới tự động làm mới vào **00:00 UTC+7** — đừng quên thu **Bình Lưu Ly** mỗi 12 giờ!',
        ].join('\n'),
        color: '#f59e0b',
        extra: {
          user_id: uid,
          day_key: todayKey,
          turns_remaining: 0,
        },
      });
    }

    const activeOmen = TRUYTINH_OMEN_BY_ID[state.current_omen] || TRUYTINH_OMENS[0];
    const unlockedSet = new Set(state.codex_unlocked);
    const reward = resolveTruytinhTurnReward({
      omenId: activeOmen.id,
      actionId,
      toolTier: state.tool_tier,
      codexCount: state.codex_unlocked.length,
      playerLevel: user.level,
      petLevel: user.petLevel,
      unlockedSet,
      rng,
    });

    // Write-Ahead Optimistic CAS: commit state transition BEFORE crediting LT (zero double-mint on conflict!)
    const nextOmen = rollNextOmen(rng);
    const nextCodex = reward.isNewDiscovery
      ? [...state.codex_unlocked, reward.constellation.id]
      : [...state.codex_unlocked];

    const nextState = {
      ...state,
      tinh_huy: state.tinh_huy + reward.tinhHuyGained,
      turns_used_today: state.turns_used_today + 1,
      current_omen: nextOmen.id,
      codex_unlocked: nextCodex,
      lifetime_lt: state.lifetime_lt + reward.ltGained,
      lifetime_turns: state.lifetime_turns + 1,
      updated_at: nowIso,
    };

    const casRes = await commitTruytinhStateCas(db, nextState, { isNew, prevUpdatedAt, nowIso });
    if (casRes.conflict) {
      return buildConcurrentConflictResult();
    }
    nextState.updated_at = casRes.payload.updated_at;

    let ltRes;
    try {
      ltRes = await adjustUserLinhThachAtomic(uid, reward.ltGained, {
        client: db,
        reason: 'truytinh_reward',
      });
    } catch (ltErr) {
      ltRes = { ok: false, error: ltErr?.message || 'LT_SETTLEMENT_FAILED' };
    }
    if (!ltRes?.ok) {
      const safeToRestore = await shouldRestoreTruytinhAfterPayoutFailure(
        db,
        uid,
        user.linh_thach,
        reward.ltGained,
        ltRes,
      );
      if (safeToRestore) {
        await restoreTruytinhStateSafe(
          db,
          uid,
          { isNew, prevRow, committedUpdatedAt: casRes.payload.updated_at },
          'observe',
        );
      } else {
        console.error(
          '[TruyTinh] CRITICAL ambiguous payout timeout/error after CAS commit — NOT restoring turns to prevent double-mint:',
          uid,
          reward.ltGained,
          ltRes?.error || 'UNKNOWN',
        );
      }
      const safeCode = normalizeLedgerSettlementError(ltRes, uid, 'observe');
      return buildDiscordResult({
        success: false,
        status: 500,
        error: safeCode,
        title: `${uiEm('ui_warn')} LỖI KẾT TOÁN LINH THẠCH`,
        description: safeToRestore
          ? '• Không thể cộng Linh Thạch lúc này. Lượt quan tinh của bạn vẫn được giữ nguyên.'
          : '• Kết nối cộng Linh Thạch bị gián đoạn sau khi chốt lượt. Vui lòng kiểm tra số dư trước khi tiếp tục.',
        color: '#ef4444',
      });
    }

    const newBalance = Number.isFinite(ltRes.newBalance) ? ltRes.newBalance : (user.linh_thach + reward.ltGained);
    const actionMeta = TRUYTINH_ACTION_BY_ID[actionId];
    const quadMeta = TRUYTINH_QUADRANT_BY_ID[reward.constellation.quadrant];
    const turnsRemaining = Math.max(0, TRUYTINH_DAILY_TURNS - nextState.turns_used_today);
    const nextMultInfo = computeTruytinhInternalMultiplier({
      toolTier: nextState.tool_tier,
      codexCount: nextState.codex_unlocked.length,
      playerLevel: user.level,
      petLevel: user.petLevel,
    });
    const jarStatus = computeJarStatus(nextState, nowMs, nextMultInfo.multiplier);
    const ltEm = em('su_linhthach', '[LT]');

    const lines = [
      `• ${v30Em(activeOmen.emoji_key)} **Thiên Tượng:** **${activeOmen.name}** -> **${actionMeta.name}** *(**${reward.resonance.label}** • **${reward.resonance.multiplier.toFixed(2)}x**)*`,
      `• ${tierEmoji(reward.rarityKey)} **Tinh Tú Bắt Được:** **« ${reward.constellation.name} »** *(${reward.rarityLabel} • ${quadMeta?.name || ''})*${reward.isNewDiscovery ? ` ${uiEm('ui_sparkle')} **MỚI (+${reward.discoveryBonusTinhHuy} Tinh Huy)!**` : ''}`,
      `• ${ltEm} **Thu Hoạch Lượt Này:** **+${reward.ltGained.toLocaleString('vi-VN')} LT** & **+${reward.tinhHuyGained} Tinh Huy** ${v30Em('tt_tinh_huy')}`,
      `\u00A0\u00A0↳ Hệ số nội bộ: **${reward.internalMultiplier.toFixed(3)}x** *(Số dư: **${newBalance.toLocaleString('vi-VN')}** ${ltEm} • Tinh Huy: **${nextState.tinh_huy.toLocaleString('vi-VN')}**)*`,
      `• ${v30Em(nextOmen.emoji_key)} **Thiên Tượng Tiếp Theo:** **${nextOmen.name}** *(Còn **${turnsRemaining}/${TRUYTINH_DAILY_TURNS}** lượt • Đồ Giám **${nextState.codex_unlocked.length}/28**)*`,
    ];

    return buildDiscordResult({
      success: true,
      status: 200,
      title: `${v30Em('tt_kinh_tinh_ban')} QUAN TINH THÀNH CÔNG — ${reward.constellation.name.toUpperCase()}`,
      description: lines.join('\n'),
      color: reward.resonance.quality === 'optimal' ? '#10b981' : (reward.resonance.quality === 'neutral' ? '#6366f1' : '#f59e0b'),
      footer: `Còn ${turnsRemaining}/${TRUYTINH_DAILY_TURNS} lượt • Hệ số ${reward.internalMultiplier.toFixed(3)}x (trần ${DAILY_MODE_MAX_MULT.toFixed(3)}x)`,
      components: buildTruytinhComponents(nextState, jarStatus),
      extra: {
        user_id: uid,
        day_key: todayKey,
        omen: activeOmen,
        action: actionMeta,
        resonance: reward.resonance,
        constellation: reward.constellation,
        is_new_discovery: reward.isNewDiscovery,
        lt_gained: reward.ltGained,
        tinh_huy_gained: reward.tinhHuyGained,
        linh_thach: newBalance,
        internal_multiplier: reward.internalMultiplier,
        next_omen: nextOmen,
        state: {
          ...nextState,
          turns_remaining: turnsRemaining,
          codex_count: nextState.codex_unlocked.length,
        },
      },
    });
  });
}

export async function claimTruytinhJar(userId, opts = {}) {
  const idCheck = validateUserIdOrErr(userId);
  if (!idCheck.ok) return idCheck.response;
  const { uid } = idCheck;

  const db = getDb(opts);
  if (!db) {
    return buildDiscordResult({
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      title: `${uiEm('ui_warn')} HỆ THỐNG ĐANG BẢO TRÌ`,
      description: '• Cơ sở dữ liệu chưa sẵn sàng cho Bình Lưu Ly.',
      color: '#ef4444',
    });
  }

  const now = toValidNowDate(opts.now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const todayKey = getVnDateKey(now);
  const rng = resolveRng(opts);

  return withGlobalUserLock(uid, async () => {
    const user = await fetchUserAndPetLevel(db, uid, opts);
    if (!user) {
      return buildDiscordResult({
        success: false,
        status: 404,
        error: 'USER_NOT_FOUND',
        title: `${uiEm('ui_cross')} KHÔNG TÌM THẤY HỒ SƠ TU SĨ`,
        description: '• Không thể tìm thấy tài khoản tu sĩ.',
        color: '#ef4444',
      });
    }

    const { state, isNew, prevUpdatedAt, prevRow } = await fetchTruytinhState(db, uid, todayKey, nowIso, rng);
    const multInfo = computeTruytinhInternalMultiplier({
      toolTier: state.tool_tier,
      codexCount: state.codex_unlocked.length,
      playerLevel: user.level,
      petLevel: user.petLevel,
    });
    const jarStatus = computeJarStatus(state, nowMs, multInfo.multiplier);

    if (!jarStatus.ready) {
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'JAR_NOT_READY',
        title: `${uiEm('ui_clock_timer')} BÌNH LƯU LY CHƯA ĐỦ 1 GIỜ TỤ TINH`,
        description: [
          `• Bình Lưu Ly hiện mới tụ được **${jarStatus.hoursCapped.toFixed(2)}/${TRUYTINH_JAR_CAP_HOURS} giờ** ánh sao.`,
          `\u00A0\u00A0↳ Vui lòng đợi thêm **${formatDurationShortVi(jarStatus.remainingToMinMs)}** để đủ mốc tối thiểu **1 giờ** *(tối đa 12 giờ/lần thu)*.`,
        ].join('\n'),
        color: '#f59e0b',
        extra: {
          user_id: uid,
          remaining_ms: jarStatus.remainingToMinMs,
          elapsed_hours: Number(jarStatus.hoursCapped.toFixed(2)),
        },
      });
    }

    const jarReward = resolveTruytinhJarReward({
      elapsedHours: jarStatus.hoursCapped,
      toolTier: state.tool_tier,
      codexCount: state.codex_unlocked.length,
      playerLevel: user.level,
      petLevel: user.petLevel,
    });

    // Write-Ahead Optimistic CAS: commit jar reset BEFORE crediting LT (zero double-mint on conflict!)
    const nextState = {
      ...state,
      tinh_huy: state.tinh_huy + jarReward.tinhHuyGained,
      jar_started_at: nowIso,
      jar_claims_today: state.jar_claims_today + 1,
      lifetime_lt: state.lifetime_lt + jarReward.ltGained,
      updated_at: nowIso,
    };

    const casRes = await commitTruytinhStateCas(db, nextState, { isNew, prevUpdatedAt, nowIso });
    if (casRes.conflict) {
      return buildConcurrentConflictResult();
    }
    nextState.updated_at = casRes.payload.updated_at;

    let ltRes;
    try {
      ltRes = await adjustUserLinhThachAtomic(uid, jarReward.ltGained, {
        client: db,
        reason: 'truytinh_reward',
      });
    } catch (ltErr) {
      ltRes = { ok: false, error: ltErr?.message || 'LT_SETTLEMENT_FAILED' };
    }
    if (!ltRes?.ok) {
      const safeToRestore = await shouldRestoreTruytinhAfterPayoutFailure(
        db,
        uid,
        user.linh_thach,
        jarReward.ltGained,
        ltRes,
      );
      if (safeToRestore) {
        await restoreTruytinhStateSafe(
          db,
          uid,
          { isNew, prevRow, committedUpdatedAt: casRes.payload.updated_at },
          'claimJar',
        );
      } else {
        console.error(
          '[TruyTinh] CRITICAL ambiguous jar payout timeout/error after CAS commit — NOT restoring jar to prevent double-mint:',
          uid,
          jarReward.ltGained,
          ltRes?.error || 'UNKNOWN',
        );
      }
      const safeCode = normalizeLedgerSettlementError(ltRes, uid, 'claimJar');
      return buildDiscordResult({
        success: false,
        status: 500,
        error: safeCode,
        title: `${uiEm('ui_warn')} LỖI KẾT TOÁN LINH THẠCH`,
        description: safeToRestore
          ? '• Không thể cộng Linh Thạch từ Bình Lưu Ly lúc này. Tinh lộ của bạn vẫn còn nguyên.'
          : '• Kết nối cộng Linh Thạch bị gián đoạn sau khi chắt lọc Bình Lưu Ly. Vui lòng kiểm tra số dư trước khi tiếp tục.',
        color: '#ef4444',
      });
    }

    const newBalance = Number.isFinite(ltRes.newBalance) ? ltRes.newBalance : (user.linh_thach + jarReward.ltGained);
    const nextJarStatus = computeJarStatus(nextState, nowMs, multInfo.multiplier);
    const ltEm = em('su_linhthach', '[LT]');

    const lines = [
      `• ${v30Em('tt_binh_luu_ly')} Đã chắt lọc **${jarReward.hoursClaimed} giờ** tinh lộ từ **Bình Lưu Ly** *(trần tích trữ 12 giờ)*!`,
      `\u00A0\u00A0↳ Nhận **+${jarReward.ltGained.toLocaleString('vi-VN')}** ${ltEm} & **+${jarReward.tinhHuyGained} Tinh Huy** ${v30Em('tt_tinh_huy')}`,
      `• ${em('su_realm_star', '*')} **Trạng Thái Mới:** Bình Lưu Ly đã bắt đầu tụ lại từ **0.0/12 giờ** *(Hệ số nội bộ **${jarReward.internalMultiplier.toFixed(3)}x**)*.`,
      `\u00A0\u00A0↳ Số dư: **${newBalance.toLocaleString('vi-VN')}** ${ltEm} • Tinh Huy: **${nextState.tinh_huy.toLocaleString('vi-VN')}**`,
    ];

    return buildDiscordResult({
      success: true,
      status: 200,
      title: `${v30Em('tt_binh_luu_ly')} THU HOẠCH BÌNH LƯU LY THÀNH CÔNG`,
      description: lines.join('\n'),
      color: '#10b981',
      components: buildTruytinhComponents(nextState, nextJarStatus),
      extra: {
        user_id: uid,
        day_key: todayKey,
        hours_claimed: jarReward.hoursClaimed,
        lt_gained: jarReward.ltGained,
        tinh_huy_gained: jarReward.tinhHuyGained,
        linh_thach: newBalance,
        internal_multiplier: jarReward.internalMultiplier,
        state: nextState,
      },
    });
  });
}

export async function upgradeTruytinhTool(userId, opts = {}) {
  const idCheck = validateUserIdOrErr(userId);
  if (!idCheck.ok) return idCheck.response;
  const { uid } = idCheck;

  const db = getDb(opts);
  if (!db) {
    return buildDiscordResult({
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      title: `${uiEm('ui_warn')} HỆ THỐNG ĐANG BẢO TRÌ`,
      description: '• Cơ sở dữ liệu chưa sẵn sàng để nâng cấp Kính Tinh Bàn.',
      color: '#ef4444',
    });
  }

  const now = toValidNowDate(opts.now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const todayKey = getVnDateKey(now);
  const rng = resolveRng(opts);

  return withGlobalUserLock(uid, async () => {
    const user = await fetchUserAndPetLevel(db, uid, opts);
    if (!user) {
      return buildDiscordResult({
        success: false,
        status: 404,
        error: 'USER_NOT_FOUND',
        title: `${uiEm('ui_cross')} KHÔNG TÌM THẤY HỒ SƠ TU SĨ`,
        description: '• Không thể tìm thấy tài khoản tu sĩ.',
        color: '#ef4444',
      });
    }

    const { state, isNew, prevUpdatedAt } = await fetchTruytinhState(db, uid, todayKey, nowIso, rng);
    const nextTier = TRUYTINH_TOOL_BY_TIER[state.tool_tier + 1] || null;
    if (!nextTier) {
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'MAX_TOOL_TIER',
        title: `${uiEm('ui_check')} KÍNH TINH BÀN ĐÃ ĐẠT BẬC TỐI ĐA (5/5)`,
        description: `• **${TRUYTINH_TOOL_BY_TIER[5].name}** đã đạt đỉnh cao tối đa — giữ nguyên toàn bộ Tinh Huy dư!`,
        color: '#f59e0b',
        extra: { user_id: uid, tool_tier: state.tool_tier, cost_lt: 0 },
      });
    }

    if (state.tinh_huy < nextTier.cost_tinh_huy) {
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'INSUFFICIENT_TINH_HUY',
        title: `${uiEm('ui_cross')} CHƯA ĐỦ TINH HUY ĐỂ NÂNG KÍNH`,
        description: [
          `• Cần **${nextTier.cost_tinh_huy.toLocaleString('vi-VN')} Tinh Huy** ${v30Em('tt_tinh_huy')} để rèn **${nextTier.name}** *(Bậc ${nextTier.tier}/5)*.`,
          `\u00A0\u00A0↳ Hiện có: **${state.tinh_huy.toLocaleString('vi-VN')} Tinh Huy** *(Nâng cấp hoàn toàn **0 LT**, chỉ tốn Tinh Huy)*.`,
        ].join('\n'),
        color: '#ef4444',
        extra: {
          user_id: uid,
          current_tinh_huy: state.tinh_huy,
          required_tinh_huy: nextTier.cost_tinh_huy,
          cost_lt: 0,
        },
      });
    }

    // Strictly consumes ONLY Tinh Huy (0 LT touched!) via Optimistic CAS
    const nextState = {
      ...state,
      tool_tier: nextTier.tier,
      tinh_huy: state.tinh_huy - nextTier.cost_tinh_huy,
      updated_at: nowIso,
    };
    const casRes = await commitTruytinhStateCas(db, nextState, { isNew, prevUpdatedAt, nowIso });
    if (casRes.conflict) {
      return buildConcurrentConflictResult();
    }
    nextState.updated_at = casRes.payload.updated_at;

    const nextMultInfo = computeTruytinhInternalMultiplier({
      toolTier: nextState.tool_tier,
      codexCount: nextState.codex_unlocked.length,
      playerLevel: user.level,
      petLevel: user.petLevel,
    });
    const jarStatus = computeJarStatus(nextState, nowMs, nextMultInfo.multiplier);

    const lines = [
      `• ${v30Em('tt_kinh_tinh_ban')} Đã tôi luyện **${nextTier.name}** *(Bậc **${nextTier.tier}/5**)* thành công!`,
      `\u00A0\u00A0↳ Chi phí: **-${nextTier.cost_tinh_huy.toLocaleString('vi-VN')} Tinh Huy** • **0 LT** *(Còn **${nextState.tinh_huy.toLocaleString('vi-VN')}** Tinh Huy)*`,
      `• ${em('su_sparkle', '*')} **Hiệu Lực Mới:** Hệ số nội bộ đạt **${nextMultInfo.multiplier.toFixed(3)}x** *(+${nextTier.tinh_huy_bonus} Tinh Huy mỗi lượt quan tinh)*.`,
    ];

    return buildDiscordResult({
      success: true,
      status: 200,
      title: `${v30Em('tt_kinh_tinh_ban')} NÂNG CẤP KÍNH TINH BÀN THÀNH CÔNG`,
      description: lines.join('\n'),
      color: '#10b981',
      components: buildTruytinhComponents(nextState, jarStatus),
      extra: {
        user_id: uid,
        new_tier: nextTier.tier,
        tool: nextTier,
        cost_tinh_huy: nextTier.cost_tinh_huy,
        cost_lt: 0,
        tinh_huy_remaining: nextState.tinh_huy,
        internal_multiplier: nextMultInfo.multiplier,
        state: nextState,
      },
    });
  });
}
