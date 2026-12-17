/**
 * src/services/tulongService.js
 * SuMi Ver 3.0 — /tulong (« Long Mạch Tụ Linh Đại Trận » — 100% Private PvE)
 *
 * Core Invariants:
 *  - Strictly locked to Lv.75+ (TULONG_UNLOCK_LEVEL = 75; rejects Lv. <= 74 with `yêu cầu Lv.75+`).
 *  - 100% personal PvE crystal extraction array (zero PvP robbery or sabotage).
 *  - 4 Array Tiers: cumulative CapEx 65k -> 120k -> 185k -> 250k LT; OpEx 7,300 -> 9,125 LT/24h.
 *  - Incremental CapEx upgrade charges ONLY `tier[N+1].capexTotal - tier[N].capexTotal` atomically.
 *  - Single active 24h cycle at a time (mutex-serialized via withGlobalUserLock + state guard).
 *  - 3 Underground Veins (*Huyền Băng Mạch, Xích Hỏa Mạch, Hỗn Độn Tủy Mạch*) + 1 subterranean tremor event
 *    spawning after >= 4h (`stabilize`); unhandled offline events NEVER damage CapEx and ALWAYS settle
 *    `grossPayout >= opexPaid + Math.round(expectedBaseNet * 0.65)` (100% principal safety).
 *  - Hard internal progression cap HEAVY_MODE_MAX_MULT = 1.250 (+25.0% exact); 0.00% external %LT Role leakage.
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
import { em, uiEm } from '../config/emojiHelper.js';
import {
  TULONG_UNLOCK_LEVEL,
  HEAVY_MODE_MAX_MULT,
  HEAVY_CYCLE_DURATION_HOURS,
  HEAVY_CYCLE_DURATION_MS,
  HEAVY_EVENT_SPAWN_DELAY_HOURS,
  HEAVY_EVENT_SPAWN_DELAY_MS,
  V30_HEAVY_EMOJI_FALLBACKS,
  TULONG_ARRAY_TIERS,
  TULONG_ARRAY_BY_TIER,
  TULONG_VEINS,
  TULONG_VEIN_BY_ID,
  TULONG_EVENTS,
  TULONG_EVENT_BY_ID,
  toValidNowDate,
  resolveTulongVeinId,
  resolveTulongEventAction,
  getHeavyUpgradeQuote,
  computeHeavyModeInternalMultiplier,
  rollHeavyEvent,
  evaluateEventChoiceFactor,
  resolveHeavyCycleSettlement,
} from '../data/v30HeavyModesCatalog.js';

let supabase = _supabase;
let mockExplicitlySet = false;

export function __setSupabaseMockForTulong(mockClient) {
  if (mockClient === undefined) {
    supabase = _supabase;
    mockExplicitlySet = false;
  } else {
    supabase = mockClient;
    mockExplicitlySet = true;
  }
}

export function __resetTulongTestStore() {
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
  const fallbackKey = V30_HEAVY_EMOJI_FALLBACKS[key];
  const fallbackTag = fallbackKey ? em(fallbackKey, asciiFallback) : asciiFallback;
  return em(key, fallbackTag);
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

const SAFE_LEDGER_ERROR_CODES = new Set([
  'INSUFFICIENT_LT',
  'USER_NOT_FOUND',
  'CONCURRENT_BALANCE_MODIFICATION',
  'DB_UNAVAILABLE',
]);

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

function normalizeLedgerSettlementError(res, uid, actionLabel) {
  const rawErr = String(res?.error || '').trim();
  const isInsuff = rawErr === 'INSUFFICIENT_LT';
  if (!isInsuff) {
    console.error(`[TuLong] LT settlement failed (${actionLabel}):`, uid, rawErr || 'UNKNOWN');
  }
  const safeCode = SAFE_LEDGER_ERROR_CODES.has(rawErr) ? rawErr : 'LT_SETTLEMENT_FAILED';
  return { isInsuff, safeCode };
}

async function rollbackLinhThachSafe(db, uid, delta, reason, actionLabel) {
  let lastErr = 'UNKNOWN';
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const rbRes = await adjustUserLinhThachAtomic(uid, delta, { client: db, reason });
      if (rbRes?.ok) {
        return { ok: true, error: null, newBalance: rbRes.newBalance ?? null };
      }
      lastErr = rbRes?.error || 'UNKNOWN';
      console.error(`[TuLong] CRITICAL rollback attempt ${attempt} failed (${actionLabel}):`, uid, delta, lastErr);
    } catch (rbErr) {
      lastErr = rbErr?.message || String(rbErr);
      console.error(`[TuLong] CRITICAL rollback attempt ${attempt} threw (${actionLabel}):`, uid, delta, lastErr);
    }
  }
  console.error(`[TuLong] CRITICAL REFUND EXHAUSTED — manual reconciliation needed (${actionLabel}):`, uid, delta, lastErr);
  return { ok: false, error: lastErr };
}

async function verifyTulongNotCommitted(db, uid, { isNew = false, prevUpdatedAt = null, expectedNextUpdatedAt = null } = {}) {
  try {
    const { data: row, error } = await db
      .from('user_tulong_state')
      .select('updated_at')
      .eq('user_id', uid)
      .maybeSingle();
    if (error) return { confirmedNotCommitted: false, confirmedCommitted: false };
    if (isNew) {
      if (!row) return { confirmedNotCommitted: true, confirmedCommitted: false };
      if (expectedNextUpdatedAt && row.updated_at === expectedNextUpdatedAt) {
        return { confirmedNotCommitted: false, confirmedCommitted: true };
      }
      return { confirmedNotCommitted: false, confirmedCommitted: false };
    }
    if (row && expectedNextUpdatedAt && row.updated_at === expectedNextUpdatedAt) {
      return { confirmedNotCommitted: false, confirmedCommitted: true };
    }
    if (row && row.updated_at === prevUpdatedAt) {
      return { confirmedNotCommitted: true, confirmedCommitted: false };
    }
    return { confirmedNotCommitted: false, confirmedCommitted: false };
  } catch {
    return { confirmedNotCommitted: false, confirmedCommitted: false };
  }
}

async function shouldRestoreTulongAfterPayoutFailure(db, uid, prevBalance, payoutDelta, creditRes) {
  const rawErr = String(creditRes?.error || '').trim();
  if (isAmbiguousNetworkError(rawErr)) {
    return false;
  }
  if (SAFE_PRECOMMIT_LEDGER_ERRORS.has(rawErr)) {
    return true;
  }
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

function parseActiveCycle(raw) {
  let obj = raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      obj = JSON.parse(raw);
    } catch {
      obj = null;
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  if (!obj.started_at || !obj.ends_at) return null;
  return obj;
}

function buildEmptyTulongState(uid, nowIso) {
  return {
    user_id: uid,
    array_tier: 0,
    capex_invested: 0,
    active_cycle: null,
    lifetime_cycles: 0,
    lifetime_opex_paid: 0,
    lifetime_gross_lt: 0,
    lifetime_net_lt: 0,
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

function normalizeTulongState(row, uid, nowIso) {
  if (!row || typeof row !== 'object') {
    return {
      state: buildEmptyTulongState(uid, nowIso),
      isNew: true,
      needsPersist: true,
      prevUpdatedAt: null,
      prevRow: null,
    };
  }
  return {
    state: {
      user_id: uid,
      array_tier: Math.min(4, Math.max(0, Math.floor(Number(row.array_tier || 0)))),
      capex_invested: Math.max(0, Math.floor(Number(row.capex_invested || 0))),
      active_cycle: parseActiveCycle(row.active_cycle),
      lifetime_cycles: Math.max(0, Math.floor(Number(row.lifetime_cycles || 0))),
      lifetime_opex_paid: Math.max(0, Math.floor(Number(row.lifetime_opex_paid || 0))),
      lifetime_gross_lt: Math.max(0, Math.floor(Number(row.lifetime_gross_lt || 0))),
      lifetime_net_lt: Math.max(0, Math.floor(Number(row.lifetime_net_lt || 0))),
      updated_at: row.updated_at || nowIso,
    },
    isNew: false,
    needsPersist: false,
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
  color = '#0ea5e9',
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
    pve_protected: true,
    external_role_lt_bonus_pct: 0,
    ...extra,
  };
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
        description: '• Discord User ID không hợp lệ để vào mật thất Tụ Long Đại Trận.',
        color: '#ef4444',
      }),
    };
  }
  return { ok: true, uid };
}

function buildLevelLockedErr(userLevel) {
  return buildDiscordResult({
    success: false,
    status: 403,
    error: 'LEVEL_LOCKED',
    title: `${uiEm('ui_warn')} TỤ LONG ĐẠI TRẬN CHƯA MỞ KHÓA`,
    description: [
      `• **Long Mạch Tụ Linh Đại Trận (/tulong)** yêu cầu **Lv.${TULONG_UNLOCK_LEVEL}+** để khai mạch.`,
      `\u00A0\u00A0↳ Cảnh giới hiện tại của bạn là **Lv.${userLevel}** *(cần thêm **${Math.max(1, TULONG_UNLOCK_LEVEL - userLevel)} cấp** nữa)*.`,
    ].join('\n'),
    color: '#ef4444',
    extra: {
      required_level: TULONG_UNLOCK_LEVEL,
      current_level: userLevel,
    },
  });
}

function computeCycleStatus(activeCycle, nowMs) {
  if (!activeCycle) {
    return {
      active: false,
      phase: 'idle',
      eventSpawned: false,
      eventResolved: false,
      eventWindowOpen: false,
      readyToHarvest: false,
      remainingToEventMs: 0,
      remainingToHarvestMs: 0,
    };
  }
  const startedMs = Date.parse(activeCycle.started_at);
  const eventSpawnsMs = Date.parse(activeCycle.event_spawns_at);
  const endsMs = Date.parse(activeCycle.ends_at);
  const safeEndsMs = Number.isFinite(endsMs) ? endsMs : (Number.isFinite(startedMs) ? startedMs + HEAVY_CYCLE_DURATION_MS : nowMs);
  const safeEventMs = Number.isFinite(eventSpawnsMs) ? eventSpawnsMs : (Number.isFinite(startedMs) ? startedMs + HEAVY_EVENT_SPAWN_DELAY_MS : nowMs);

  const eventResolved = Boolean(activeCycle.event_resolved);
  const readyToHarvest = nowMs >= safeEndsMs;
  const eventSpawned = nowMs >= safeEventMs;
  const eventWindowOpen = eventSpawned && !eventResolved && !readyToHarvest;

  let phase = 'extracting';
  if (readyToHarvest) phase = 'ready_to_harvest';
  else if (eventWindowOpen) phase = 'tremor_pending';
  else if (eventResolved) phase = 'stabilized';

  return {
    active: true,
    phase,
    eventSpawned,
    eventResolved,
    eventWindowOpen,
    readyToHarvest,
    remainingToEventMs: Math.max(0, safeEventMs - nowMs),
    remainingToHarvestMs: Math.max(0, safeEndsMs - nowMs),
  };
}

function buildTulongComponents(state, cycleStatus, userBalance) {
  const quote = getHeavyUpgradeQuote('tulong', state.array_tier);
  const canUpgrade = !quote.isMaxTier && userBalance >= quote.incrementalCost;

  if (!cycleStatus.active) {
    const canActivate = state.array_tier >= 1 && userBalance >= (TULONG_ARRAY_BY_TIER[state.array_tier]?.opexPerCycle || 0);
    return [
      {
        type: 1,
        components: TULONG_VEINS.map((v) => ({
          type: 2,
          style: 1,
          custom_id: `tulong_activate_${v.id}`,
          label: `${v.name} (${v.riskLabel})`,
          disabled: !canActivate,
        })),
      },
      {
        type: 1,
        components: [
          {
            type: 2,
            style: canUpgrade ? 3 : 2,
            custom_id: 'tulong_upgrade',
            label: quote.isMaxTier
              ? 'Đại Trận Đã Đạt Cấp Tối Đa (4/4)'
              : `${state.array_tier === 0 ? 'Lập Đại Trận Cấp 1' : `Nâng Đại Trận Cấp ${quote.nextTier}`} (${quote.incrementalCost.toLocaleString('vi-VN')} LT)`,
            disabled: !canUpgrade,
          },
        ],
      },
    ];
  }

  const rows = [];
  if (cycleStatus.eventWindowOpen) {
    const ev = TULONG_EVENT_BY_ID[state.active_cycle?.event_id] || TULONG_EVENTS[0];
    rows.push({
      type: 1,
      components: ev.actions.map((a, idx) => ({
        type: 2,
        style: idx === 0 ? 1 : 2,
        custom_id: `tulong_stabilize_${a.id}`,
        label: a.name,
        disabled: false,
      })),
    });
  }

  rows.push({
    type: 1,
    components: [
      {
        type: 2,
        style: cycleStatus.readyToHarvest ? 3 : 2,
        custom_id: 'tulong_harvest',
        label: cycleStatus.readyToHarvest
          ? 'Thu Hoạch Long Tinh (24/24g)'
          : `Đang Tụ Linh (Còn ${formatDurationShortVi(cycleStatus.remainingToHarvestMs)})`,
        disabled: !cycleStatus.readyToHarvest,
      },
      {
        type: 2,
        style: canUpgrade ? 3 : 2,
        custom_id: 'tulong_upgrade',
        label: quote.isMaxTier
          ? 'Đại Trận Tối Đa (4/4)'
          : `Nâng Cấp Cấp ${quote.nextTier} (${quote.incrementalCost.toLocaleString('vi-VN')} LT)`,
        disabled: !canUpgrade,
      },
    ],
  });
  return rows;
}

// =========================================================================
// PURE WEEKLY SIMULATOR (SHARED BY LIVE ENGINE & MONTE CARLO TESTS)
// =========================================================================

/**
 * Deterministic 7-cycle (7-day) simulator for /tulong using the exact settlement engine.
 * External `roleLtMultiplier` is intentionally ignored (0.00% effect).
 */
export function simulateTulongWeek({
  arrayTier = 1,
  veinId = 'xich_hoa_mach',
  optimalRate = 1.0,
  unhandledRate = 0.0,
  rng = Math.random,
} = {}) {
  const safeTier = Math.min(4, Math.max(1, Math.floor(Number(arrayTier) || 1)));
  const tierMeta = TULONG_ARRAY_BY_TIER[safeTier] || TULONG_ARRAY_TIERS[0];
  const vein = TULONG_VEIN_BY_ID[veinId] || TULONG_VEINS[1];

  let totalOpex = 0;
  let totalGrossLt = 0;
  let totalNetLt = 0;

  for (let day = 0; day < 7; day += 1) {
    const ev = rollHeavyEvent('tulong', rng);
    const isUnhandled = unhandledRate > 0 && rng() < unhandledRate;
    let eventResolved = true;
    let eventFactor = 1.0;

    if (isUnhandled) {
      eventResolved = false;
      eventFactor = null;
    } else {
      const action = rng() < optimalRate ? ev.actions[0] : ev.actions[1];
      eventFactor = evaluateEventChoiceFactor(action, rng);
    }

    const res = resolveHeavyCycleSettlement({
      mode: 'tulong',
      tier: safeTier,
      opexPaid: tierMeta.opexPerCycle,
      spread: vein.spread,
      eventResolved,
      eventFactor,
      hasCaptainSynergy: false,
      rng,
    });

    totalOpex += res.opexPaid;
    totalGrossLt += res.grossPayout;
    totalNetLt += res.netProfit;
  }

  return {
    arrayTier: safeTier,
    internalMultiplier: computeHeavyModeInternalMultiplier({ mode: 'tulong', tier: safeTier }).multiplier,
    totalOpex,
    totalGrossLt,
    totalNetLt,
    externalRoleLtBonusPct: 0,
  };
}

// =========================================================================
// DB HELPERS
// =========================================================================

async function fetchUserProfile(db, uid, opts = {}) {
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

  const rawLevel = Number(user.level);
  const safeLevel = Number.isFinite(rawLevel) && rawLevel >= 1 ? Math.floor(rawLevel) : 1;
  const rawLt = Number(user.linh_thach);
  const safeLt = Number.isFinite(rawLt) && rawLt >= 0 ? Math.floor(rawLt) : 0;

  return {
    user_id: uid,
    username: String(user.username || `Tu Sĩ ${uid.slice(-4)}`),
    level: safeLevel,
    linh_thach: safeLt,
  };
}

async function fetchTulongState(db, uid, nowIso) {
  const { data: row, error } = await db
    .from('user_tulong_state')
    .select('*')
    .eq('user_id', uid)
    .maybeSingle();
  if (error) throw new Error(error.message || 'TULONG_STATE_QUERY_FAILED');
  return normalizeTulongState(row, uid, nowIso);
}

async function commitTulongStateCas(db, state, { isNew = false, prevUpdatedAt = null, nowIso } = {}) {
  const nextUpdatedAt = computeNextCasUpdatedAt(prevUpdatedAt, nowIso);
  const payload = {
    user_id: state.user_id,
    array_tier: state.array_tier,
    capex_invested: state.capex_invested,
    active_cycle: state.active_cycle,
    lifetime_cycles: state.lifetime_cycles,
    lifetime_opex_paid: state.lifetime_opex_paid,
    lifetime_gross_lt: state.lifetime_gross_lt,
    lifetime_net_lt: state.lifetime_net_lt,
    updated_at: nextUpdatedAt,
  };

  if (isNew) {
    const { error } = await db
      .from('user_tulong_state')
      .insert(payload);
    if (error) {
      if (isUniqueConflictError(error)) {
        return { ok: false, conflict: true, payload: null };
      }
      throw new Error(error.message || 'TULONG_STATE_INSERT_FAILED');
    }
    return { ok: true, conflict: false, payload };
  }

  let updQuery = db
    .from('user_tulong_state')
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
  if (error) throw new Error(error.message || 'TULONG_STATE_UPDATE_FAILED');
  if (attachedSelect && (!Array.isArray(rows) || rows.length === 0)) {
    return { ok: false, conflict: true, payload: null };
  }
  return { ok: true, conflict: false, payload };
}

async function restoreTulongStateSafe(db, uid, { isNew = false, prevRow = null, committedUpdatedAt = null } = {}, actionLabel = 'restore') {
  try {
    if (isNew) {
      const tbl = db.from('user_tulong_state');
      if (tbl && typeof tbl.delete === 'function') {
        let delQuery = tbl.delete().eq('user_id', uid);
        if (committedUpdatedAt !== null && committedUpdatedAt !== undefined) {
          delQuery = delQuery.eq('updated_at', committedUpdatedAt);
        }
        const { error: delErr } = await delQuery;
        if (delErr) {
          console.error(`[TuLong] CRITICAL state delete rollback failed (${actionLabel}):`, uid, delErr.message || delErr);
        }
      }
      return;
    }
    if (!prevRow) return;
    const restorePayload = {
      array_tier: prevRow.array_tier,
      capex_invested: prevRow.capex_invested,
      active_cycle: prevRow.active_cycle ?? null,
      lifetime_cycles: prevRow.lifetime_cycles ?? 0,
      lifetime_opex_paid: prevRow.lifetime_opex_paid ?? 0,
      lifetime_gross_lt: prevRow.lifetime_gross_lt ?? 0,
      lifetime_net_lt: prevRow.lifetime_net_lt ?? 0,
      ...(prevRow.updated_at !== undefined && prevRow.updated_at !== null ? { updated_at: prevRow.updated_at } : {}),
    };
    let updQuery = db
      .from('user_tulong_state')
      .update(restorePayload)
      .eq('user_id', uid);
    if (committedUpdatedAt !== null && committedUpdatedAt !== undefined) {
      updQuery = updQuery.eq('updated_at', committedUpdatedAt);
    }
    const { error: updErr } = await updQuery;
    if (updErr) {
      console.error(`[TuLong] CRITICAL state restore rollback failed (${actionLabel}):`, uid, updErr.message || updErr);
    }
  } catch (rbErr) {
    console.error(`[TuLong] CRITICAL state restore rollback threw (${actionLabel}):`, uid, rbErr?.message || rbErr);
  }
}

// =========================================================================
// PUBLIC SERVICE METHODS (ALL SERIALIZED VIA withGlobalUserLock)
// =========================================================================

export async function getTulongHub(userId, opts = {}) {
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
      description: '• Cơ sở dữ liệu chưa sẵn sàng cho Long Mạch Tụ Linh Đại Trận.',
      color: '#ef4444',
    });
  }

  const now = toValidNowDate(opts.now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();

  return withGlobalUserLock(uid, async () => {
    const user = await fetchUserProfile(db, uid, opts);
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
    if (!Number.isFinite(Number(user.level)) || Number(user.level) < TULONG_UNLOCK_LEVEL) {
      return buildLevelLockedErr(Number.isFinite(Number(user.level)) ? Number(user.level) : 1);
    }

    let { state, isNew, prevUpdatedAt, needsPersist } = await fetchTulongState(db, uid, nowIso);
    if (needsPersist) {
      const casRes = await commitTulongStateCas(db, state, { isNew, prevUpdatedAt, nowIso });
      if (casRes.conflict) {
        ({ state } = await fetchTulongState(db, uid, nowIso));
      } else {
        state = { ...state, updated_at: casRes.payload.updated_at };
      }
    }

    const arrayMeta = state.array_tier >= 1 ? TULONG_ARRAY_BY_TIER[state.array_tier] : null;
    const quote = getHeavyUpgradeQuote('tulong', state.array_tier);
    const cycleStatus = computeCycleStatus(state.active_cycle, nowMs);
    const ltEm = em('su_linhthach', '[LT]');
    const arrayIcon = v30Em(arrayMeta ? arrayMeta.emoji_key : 'tl_tran_ban_bat_quai');

    const lines = [
      `• ${arrayIcon} **Đại Trận Hiện Tại:** ${arrayMeta ? `**${arrayMeta.name}** *(Cấp **${arrayMeta.tier}/4** • Hệ số **${arrayMeta.displayMult}** • 100% PvE Cá Nhân)*` : '**Chưa Lập Tụ Linh Đại Trận** *(Cấp 0/4 — cần 65.000 LT lập Cấp 1)*'}`,
      `\u00A0\u00A0↳ **Vốn CapEx đã đầu tư:** **${state.capex_invested.toLocaleString('vi-VN')}** ${ltEm} ${quote.isMaxTier ? '*(Đã đạt cấp tối đa — trần 1.250x • 0% %LT Role ngoài)*' : `*(Nâng Cấp ${quote.nextTier}: **${quote.incrementalCost.toLocaleString('vi-VN')}** ${ltEm} chênh lệch)*`}`,
    ];

    if (arrayMeta) {
      lines.push(
        `\u00A0\u00A0↳ **Linh Thạch Mồi (OpEx):** **${arrayMeta.opexPerCycle.toLocaleString('vi-VN')} LT / mẻ 24g** *(Lãi dự kiến **~${arrayMeta.expectedDailyNet.toLocaleString('vi-VN')} LT/mẻ** • **~${arrayMeta.expectedWeeklyNet.toLocaleString('vi-VN')} LT/tuần**)*`,
      );
    }

    if (cycleStatus.active && state.active_cycle) {
      const cyc = state.active_cycle;
      const vein = TULONG_VEIN_BY_ID[cyc.vein_id] || TULONG_VEINS[0];
      const ev = TULONG_EVENT_BY_ID[cyc.event_id] || TULONG_EVENTS[0];
      lines.push(
        `• ${v30Em('tl_tran_ky')} **Mẻ Khai Mạch Hiện Tại:** **${vein.name}** *(Cấp ${cyc.cycle_tier} • Mồi OpEx **${Number(cyc.opex_paid || 0).toLocaleString('vi-VN')}** ${ltEm})*`,
      );
      if (cycleStatus.readyToHarvest) {
        lines.push(
          `• ${uiEm('ui_check')} **Trạng Thái:** Đã đủ 24 giờ kết tinh — sẵn sàng **Thu Hoạch Long Tinh** *(Bảo toàn 100% vốn OpEx & CapEx)*!`,
        );
      } else if (cycleStatus.eventWindowOpen) {
        lines.push(
          `• ${v30Em(ev.emoji_key)} **Địa Chấn Long Mạch Đang Diễn Ra:** **${ev.name}** *(Còn **${formatDurationShortVi(cycleStatus.remainingToHarvestMs)}** thu hoạch)*`,
          `\u00A0\u00A0↳ *${ev.hint}*`,
        );
      } else if (cycleStatus.eventResolved) {
        lines.push(
          `• ${uiEm('ui_check')} **Long Mạch Đã Ổn Định:** **${ev.name}** — Còn **${formatDurationShortVi(cycleStatus.remainingToHarvestMs)}** đến giờ thu hoạch.`,
        );
      } else {
        lines.push(
          `• ${uiEm('ui_clock_timer')} **Tiến Độ Tụ Linh:** Biến động mạch xuất hiện sau **${formatDurationShortVi(cycleStatus.remainingToEventMs)}** • Thu hoạch sau **${formatDurationShortVi(cycleStatus.remainingToHarvestMs)}**.`,
        );
      }
    } else {
      lines.push(
        `• ${v30Em('tl_tran_ky')} **3 Long Mạch Cá Nhân (0% Cướp PvP):**`,
        `\u00A0\u00A0↳ ${TULONG_VEINS.map((v) => `**${v.name}** *(${v.riskLabel})*`).join(' • ')}`,
      );
    }

    lines.push(
      `• ${em('su_shield_def', '[Bao Toan]')} **Bảo Toàn Vốn 100% (PvE Riêng Tư):** Quên ổn định mạch không bao giờ mất mồi OpEx hay hạ cấp Đại Trận *(số dư: **${user.linh_thach.toLocaleString('vi-VN')}** ${ltEm})*.`,
    );

    return buildDiscordResult({
      success: true,
      status: 200,
      title: `${arrayIcon} LONG MẠCH TỤ LINH ĐẠI TRẬN — /TULONG`,
      description: lines.join('\n'),
      color: '#0ea5e9',
      footer: `Mở khóa Lv.${TULONG_UNLOCK_LEVEL}+ • 100% PvE Cá Nhân • Trần ${HEAVY_MODE_MAX_MULT.toFixed(3)}x • 0% Role %LT`,
      components: buildTulongComponents(state, cycleStatus, user.linh_thach),
      extra: {
        user_id: uid,
        unlock_level: TULONG_UNLOCK_LEVEL,
        array_tier: state.array_tier,
        capex_invested: state.capex_invested,
        internal_multiplier: arrayMeta ? arrayMeta.multiplier : 1.0,
        upgrade_quote: quote,
        cycle_status: cycleStatus,
        veins: TULONG_VEINS,
        linh_thach: user.linh_thach,
        state,
      },
    });
  });
}

export async function upgradeTulongArray(userId, opts = {}) {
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
      description: '• Cơ sở dữ liệu chưa sẵn sàng để nâng cấp Tụ Linh Đại Trận.',
      color: '#ef4444',
    });
  }

  const now = toValidNowDate(opts.now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();

  return withGlobalUserLock(uid, async () => {
    const user = await fetchUserProfile(db, uid, opts);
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
    if (!Number.isFinite(Number(user.level)) || Number(user.level) < TULONG_UNLOCK_LEVEL) {
      return buildLevelLockedErr(Number.isFinite(Number(user.level)) ? Number(user.level) : 1);
    }

    const { state, isNew, prevUpdatedAt } = await fetchTulongState(db, uid, nowIso);
    const quote = getHeavyUpgradeQuote('tulong', state.array_tier);
    const ltEm = em('su_linhthach', '[LT]');

    if (quote.isMaxTier || !quote.nextMeta) {
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'MAX_ARRAY_TIER',
        title: `${uiEm('ui_check')} ĐẠI TRẬN ĐÃ ĐẠT CẤP TỐI ĐA (4/4)`,
        description: `• **${TULONG_ARRAY_BY_TIER[4].name}** đã đạt đỉnh cao tối đa **1.250x** — không thể nâng thêm.`,
        color: '#f59e0b',
        extra: { user_id: uid, array_tier: state.array_tier, capex_invested: state.capex_invested },
      });
    }

    const charge = quote.incrementalCost;
    if (user.linh_thach < charge) {
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'INSUFFICIENT_LT',
        title: `${uiEm('ui_cross')} CHƯA ĐỦ LINH THẠCH NÂNG CẤP ĐẠI TRẬN`,
        description: [
          `• Cần **${charge.toLocaleString('vi-VN')}** ${ltEm} *(phần chênh lệch CapEx)* để lập **${quote.nextMeta.name}** *(Cấp ${quote.nextTier}/4)*.`,
          `\u00A0\u00A0↳ Số dư hiện có: **${user.linh_thach.toLocaleString('vi-VN')}** ${ltEm} *(còn thiếu **${(charge - user.linh_thach).toLocaleString('vi-VN')}** ${ltEm})*.`,
        ].join('\n'),
        color: '#ef4444',
        extra: {
          user_id: uid,
          required_lt: charge,
          current_lt: user.linh_thach,
          next_tier: quote.nextTier,
        },
      });
    }

    const debitRes = await adjustUserLinhThachAtomic(uid, -charge, {
      client: db,
      reason: 'tulong_capex_upgrade',
    });
    if (!debitRes?.ok) {
      const { isInsuff, safeCode } = normalizeLedgerSettlementError(debitRes, uid, 'upgrade');
      return buildDiscordResult({
        success: false,
        status: isInsuff ? 400 : 500,
        error: safeCode,
        title: `${uiEm('ui_cross')} KHÔNG THỂ KHẤU TRỪ VỐN LẬP TRẬN`,
        description: isInsuff
          ? `• Số dư Linh Thạch không đủ **${charge.toLocaleString('vi-VN')}** ${ltEm}.`
          : '• Không thể khấu trừ Linh Thạch lúc này. Vui lòng thử lại sau ít giây.',
        color: '#ef4444',
      });
    }

    const nextState = {
      ...state,
      array_tier: quote.nextTier,
      capex_invested: quote.nextCapexTotal,
      updated_at: nowIso,
    };

    const expectedNextUpdatedAt = computeNextCasUpdatedAt(prevUpdatedAt, nowIso);
    let casRes;
    try {
      casRes = await commitTulongStateCas(db, nextState, { isNew, prevUpdatedAt, nowIso });
    } catch (persistErr) {
      if (isAmbiguousNetworkError(persistErr)) {
        const verification = await verifyTulongNotCommitted(db, uid, { isNew, prevUpdatedAt, expectedNextUpdatedAt });
        if (verification.confirmedNotCommitted) {
          await rollbackLinhThachSafe(db, uid, charge, 'tulong_capex_rollback', 'upgrade_verified_uncommitted');
        } else {
          console.error(
            '[TuLong] CRITICAL ambiguous post-debit CAS error — skipping blind LT refund to prevent free CapEx:',
            uid,
            charge,
            verification.confirmedCommitted ? 'CONFIRMED_COMMITTED' : 'AMBIGUOUS',
            persistErr?.message || persistErr,
          );
        }
      } else {
        await rollbackLinhThachSafe(db, uid, charge, 'tulong_capex_rollback', 'upgrade');
      }
      throw persistErr;
    }
    if (casRes.conflict) {
      const rb = await rollbackLinhThachSafe(db, uid, charge, 'tulong_capex_conflict_rollback', 'upgrade_conflict');
      if (!rb.ok) {
        return buildDiscordResult({
          success: false,
          status: 500,
          error: 'LT_ROLLBACK_FAILED',
          title: `${uiEm('ui_warn')} LỖI HOÀN TRẢ LINH THẠCH`,
          description: '• Xảy ra xung đột nâng cấp Đại Trận và hệ thống chưa thể tự hoàn Linh Thạch. Vui lòng liên hệ BQT để đối soát.',
          color: '#ef4444',
        });
      }
      return buildConcurrentConflictResult();
    }
    nextState.updated_at = casRes.payload.updated_at;

    const newBalance = Number.isFinite(debitRes.newBalance) ? debitRes.newBalance : (user.linh_thach - charge);
    const cycleStatus = computeCycleStatus(nextState.active_cycle, nowMs);
    const arrayIcon = v30Em(quote.nextMeta.emoji_key);

    const lines = [
      `• ${arrayIcon} Đã ${state.array_tier === 0 ? 'khai lập' : 'nâng cấp'} **${quote.nextMeta.name}** *(Cấp **${quote.nextTier}/4** • Hệ số **${quote.nextMeta.displayMult}**)* thành công!`,
      `\u00A0\u00A0↳ Chi phí chênh lệch: **-${charge.toLocaleString('vi-VN')}** ${ltEm} • Tổng CapEx vĩnh viễn: **${quote.nextCapexTotal.toLocaleString('vi-VN')}** ${ltEm}`,
      `• ${v30Em('tl_linh_thach_moi')} **Thông Số Mới:** Mồi OpEx **${quote.nextMeta.opexPerCycle.toLocaleString('vi-VN')} LT/mẻ 24g** -> Lãi dự kiến **~${quote.nextMeta.expectedDailyNet.toLocaleString('vi-VN')} LT/mẻ** *(**~${quote.nextMeta.expectedWeeklyNet.toLocaleString('vi-VN')} LT/tuần**)*.`,
      `\u00A0\u00A0↳ Số dư còn lại: **${newBalance.toLocaleString('vi-VN')}** ${ltEm}${cycleStatus.active ? ' *(Mẻ hiện tại giữ nguyên thông số lúc khai mạch; Cấp mới áp dụng từ mẻ kế tiếp)*' : ''}`,
    ];

    return buildDiscordResult({
      success: true,
      status: 200,
      title: `${arrayIcon} NÂNG CẤP TỤ LINH ĐẠI TRẬN THÀNH CÔNG — CẤP ${quote.nextTier}/4`,
      description: lines.join('\n'),
      color: '#10b981',
      components: buildTulongComponents(nextState, cycleStatus, newBalance),
      extra: {
        user_id: uid,
        previous_tier: state.array_tier,
        new_tier: quote.nextTier,
        array: quote.nextMeta,
        capex_charged: charge,
        capex_invested: quote.nextCapexTotal,
        internal_multiplier: quote.nextMeta.multiplier,
        linh_thach: newBalance,
        state: nextState,
      },
    });
  });
}

export async function activateTulongArray(userId, payload = {}, opts = {}) {
  const idCheck = validateUserIdOrErr(userId);
  if (!idCheck.ok) return idCheck.response;
  const { uid } = idCheck;

  const veinId = resolveTulongVeinId(payload?.veinId ?? payload?.vein_id);
  if (!veinId) {
    return buildDiscordResult({
      success: false,
      status: 400,
      error: 'INVALID_VEIN',
      title: `${uiEm('ui_cross')} LONG MẠCH KHÔNG HỢP LỆ`,
      description: '• Vui lòng chọn 1 trong 3 long mạch: `huyen_bang_mach` (**Huyền Băng Mạch**), `xich_hoa_mach` (**Xích Hỏa Mạch**), hoặc `hon_don_tuy_mach` (**Hỗn Độn Tủy Mạch**).',
      color: '#ef4444',
    });
  }

  const db = getDb({ ...opts, supabase: payload?.supabase ?? opts?.supabase });
  if (!db) {
    return buildDiscordResult({
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      title: `${uiEm('ui_warn')} HỆ THỐNG ĐANG BẢO TRÌ`,
      description: '• Cơ sở dữ liệu chưa sẵn sàng để khởi động Đại Trận.',
      color: '#ef4444',
    });
  }

  const now = toValidNowDate(payload?.now ?? opts.now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const rng = resolveRng({ rng: payload?.rng ?? opts.rng });

  return withGlobalUserLock(uid, async () => {
    const user = await fetchUserProfile(db, uid, opts);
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
    if (!Number.isFinite(Number(user.level)) || Number(user.level) < TULONG_UNLOCK_LEVEL) {
      return buildLevelLockedErr(Number.isFinite(Number(user.level)) ? Number(user.level) : 1);
    }

    const { state, isNew, prevUpdatedAt } = await fetchTulongState(db, uid, nowIso);
    const ltEm = em('su_linhthach', '[LT]');

    if (state.array_tier < 1) {
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'ARRAY_NOT_BUILT',
        title: `${uiEm('ui_warn')} CHƯA LẬP TỤ LINH ĐẠI TRẬN CẤP 1`,
        description: [
          `• Bạn cần đầu tư **65.000** ${ltEm} CapEx để lập **Tụ Linh Trận Sơ Khai (Cấp 1)** trước khi khai mạch.`,
          '\u00A0\u00A0↳ Hãy bấm nút **Lập Đại Trận Cấp 1** hoặc gọi `/tulong` nâng cấp trước nhé.',
        ].join('\n'),
        color: '#f59e0b',
        extra: { user_id: uid, required_capex: 65_000 },
      });
    }

    if (state.active_cycle) {
      const cycleStatus = computeCycleStatus(state.active_cycle, nowMs);
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'CYCLE_ALREADY_ACTIVE',
        title: `${uiEm('ui_clock_timer')} ĐẠI TRẬN ĐANG VẬN HÀNH`,
        description: [
          '• Mỗi tu sĩ chỉ vận hành **1 mẻ tụ linh 24 giờ** tại một thời điểm.',
          cycleStatus.readyToHarvest
            ? '\u00A0\u00A0↳ Mẻ hiện tại đã kết tinh xong — hãy **Thu Hoạch Long Tinh** trước khi khởi động mẻ mới!'
            : `\u00A0\u00A0↳ Mẻ hiện tại còn **${formatDurationShortVi(cycleStatus.remainingToHarvestMs)}** nữa sẽ hoàn tất.`,
        ].join('\n'),
        color: '#f59e0b',
        extra: { user_id: uid, cycle_status: cycleStatus },
      });
    }

    const arrayMeta = TULONG_ARRAY_BY_TIER[state.array_tier];
    const vein = TULONG_VEIN_BY_ID[veinId];
    const opex = arrayMeta.opexPerCycle;

    if (user.linh_thach < opex) {
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'INSUFFICIENT_LT',
        title: `${uiEm('ui_cross')} CHƯA ĐỦ LINH THẠCH MỒI (OPEX)`,
        description: [
          `• Mẻ **${arrayMeta.name} (Cấp ${arrayMeta.tier})** cần **${opex.toLocaleString('vi-VN')}** ${ltEm} Linh Thạch mồi (OpEx).`,
          `\u00A0\u00A0↳ Hiện có: **${user.linh_thach.toLocaleString('vi-VN')}** ${ltEm} *(mồi OpEx được hoàn trả 100% cùng tinh thể sau 24 giờ)*.`,
        ].join('\n'),
        color: '#ef4444',
        extra: { user_id: uid, required_opex: opex, current_lt: user.linh_thach },
      });
    }

    const debitRes = await adjustUserLinhThachAtomic(uid, -opex, {
      client: db,
      reason: 'tulong_opex',
    });
    if (!debitRes?.ok) {
      const { isInsuff, safeCode } = normalizeLedgerSettlementError(debitRes, uid, 'activate');
      return buildDiscordResult({
        success: false,
        status: isInsuff ? 400 : 500,
        error: safeCode,
        title: `${uiEm('ui_cross')} LỖI ĐẶT LINH THẠCH MỒI`,
        description: isInsuff
          ? `• Số dư Linh Thạch không đủ **${opex.toLocaleString('vi-VN')}** ${ltEm}.`
          : '• Không thể khấu trừ Linh Thạch mồi lúc này. Vui lòng thử lại sau ít giây.',
        color: '#ef4444',
      });
    }

    const rolledEvent = rollHeavyEvent('tulong', rng);
    const eventSpawnsAt = new Date(nowMs + HEAVY_EVENT_SPAWN_DELAY_MS).toISOString();
    const endsAt = new Date(nowMs + HEAVY_CYCLE_DURATION_MS).toISOString();

    const activeCycle = {
      cycle_tier: arrayMeta.tier,
      tier_multiplier: arrayMeta.multiplier,
      opex_paid: opex,
      expected_base_net: arrayMeta.expectedDailyNet,
      vein_id: vein.id,
      vein_spread: vein.spread,
      pve_protected: true,
      started_at: nowIso,
      event_spawns_at: eventSpawnsAt,
      ends_at: endsAt,
      event_id: rolledEvent.id,
      event_resolved: false,
      event_action: null,
      event_quality: null,
      event_factor: null,
      event_resolved_at: null,
    };

    const nextState = {
      ...state,
      active_cycle: activeCycle,
      updated_at: nowIso,
    };

    const expectedNextUpdatedAt = computeNextCasUpdatedAt(prevUpdatedAt, nowIso);
    let casRes;
    try {
      casRes = await commitTulongStateCas(db, nextState, { isNew, prevUpdatedAt, nowIso });
    } catch (persistErr) {
      if (isAmbiguousNetworkError(persistErr)) {
        const verification = await verifyTulongNotCommitted(db, uid, { isNew, prevUpdatedAt, expectedNextUpdatedAt });
        if (verification.confirmedNotCommitted) {
          await rollbackLinhThachSafe(db, uid, opex, 'tulong_opex_rollback', 'activate_verified_uncommitted');
        } else {
          console.error(
            '[TuLong] CRITICAL ambiguous post-debit CAS error — skipping blind OpEx refund to prevent free cycle:',
            uid,
            opex,
            verification.confirmedCommitted ? 'CONFIRMED_COMMITTED' : 'AMBIGUOUS',
            persistErr?.message || persistErr,
          );
        }
      } else {
        await rollbackLinhThachSafe(db, uid, opex, 'tulong_opex_rollback', 'activate');
      }
      throw persistErr;
    }
    if (casRes.conflict) {
      const rb = await rollbackLinhThachSafe(db, uid, opex, 'tulong_opex_conflict_rollback', 'activate_conflict');
      if (!rb.ok) {
        return buildDiscordResult({
          success: false,
          status: 500,
          error: 'LT_ROLLBACK_FAILED',
          title: `${uiEm('ui_warn')} LỖI HOÀN TRẢ LINH THẠCH MỒI`,
          description: '• Xảy ra xung đột khai mạch và hệ thống chưa thể tự hoàn Linh Thạch mồi. Vui lòng liên hệ BQT để đối soát.',
          color: '#ef4444',
        });
      }
      return buildConcurrentConflictResult();
    }
    nextState.updated_at = casRes.payload.updated_at;

    const newBalance = Number.isFinite(debitRes.newBalance) ? debitRes.newBalance : (user.linh_thach - opex);
    const cycleStatus = computeCycleStatus(activeCycle, nowMs);
    const arrayIcon = v30Em(arrayMeta.emoji_key);

    const lines = [
      `• ${arrayIcon} **${arrayMeta.name} (Cấp ${arrayMeta.tier})** đã kích hoạt trên **${vein.name}** *(${vein.depth})*!`,
      `• ${v30Em('tl_linh_thach_moi')} **Linh Thạch Mồi (OpEx):** **-${opex.toLocaleString('vi-VN')}** ${ltEm} *(Số dư còn **${newBalance.toLocaleString('vi-VN')}** ${ltEm})*`,
      `\u00A0\u00A0↳ **Thời gian kết tinh:** **${HEAVY_CYCLE_DURATION_HOURS} giờ** • Địa chấn long mạch xuất hiện sau **${HEAVY_EVENT_SPAWN_DELAY_HOURS} giờ**`,
      `• ${em('su_shield_def', '[Bao Toan]')} **100% PvE Riêng Tư & Bảo Toàn Vốn:** Không ai có thể cướp mạch; quên ổn định mạch vẫn hoàn đủ **${opex.toLocaleString('vi-VN')}** ${ltEm} + tối thiểu **65%** lãi chuẩn.`,
    ];

    return buildDiscordResult({
      success: true,
      status: 200,
      title: `${arrayIcon} KHAI MẠCH TỤ LINH THÀNH CÔNG`,
      description: lines.join('\n'),
      color: '#0ea5e9',
      components: buildTulongComponents(nextState, cycleStatus, newBalance),
      extra: {
        user_id: uid,
        vein,
        array: arrayMeta,
        opex_paid: opex,
        active_cycle: activeCycle,
        linh_thach: newBalance,
        state: nextState,
      },
    });
  });
}

export async function stabilizeTulongArray(userId, payload = {}, opts = {}) {
  const idCheck = validateUserIdOrErr(userId);
  if (!idCheck.ok) return idCheck.response;
  const { uid } = idCheck;

  const db = getDb({ ...opts, supabase: payload?.supabase ?? opts?.supabase });
  if (!db) {
    return buildDiscordResult({
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      title: `${uiEm('ui_warn')} HỆ THỐNG ĐANG BẢO TRÌ`,
      description: '• Cơ sở dữ liệu chưa sẵn sàng để ổn định long mạch.',
      color: '#ef4444',
    });
  }

  const now = toValidNowDate(payload?.now ?? opts.now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const rng = resolveRng({ rng: payload?.rng ?? opts.rng });

  return withGlobalUserLock(uid, async () => {
    const user = await fetchUserProfile(db, uid, opts);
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
    if (!Number.isFinite(Number(user.level)) || Number(user.level) < TULONG_UNLOCK_LEVEL) {
      return buildLevelLockedErr(Number.isFinite(Number(user.level)) ? Number(user.level) : 1);
    }

    const { state, isNew, prevUpdatedAt } = await fetchTulongState(db, uid, nowIso);
    if (!state.active_cycle) {
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'NO_ACTIVE_CYCLE',
        title: `${uiEm('ui_warn')} KHÔNG CÓ ĐẠI TRẬN ĐANG VẬN HÀNH`,
        description: '• Bạn hiện không có mẻ tụ linh nào cần ổn định.',
        color: '#f59e0b',
      });
    }

    const cycleStatus = computeCycleStatus(state.active_cycle, nowMs);
    if (cycleStatus.eventResolved) {
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'EVENT_ALREADY_RESOLVED',
        title: `${uiEm('ui_check')} ĐỊA CHẤN MẺ NÀY ĐÃ ĐƯỢC ỔN ĐỊNH`,
        description: `• Long mạch đã ổn định trở lại — còn **${formatDurationShortVi(cycleStatus.remainingToHarvestMs)}** đến giờ thu hoạch.`,
        color: '#f59e0b',
      });
    }

    if (cycleStatus.readyToHarvest) {
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'EVENT_WINDOW_CLOSED',
        title: `${uiEm('ui_check')} MẺ TỤ LINH 24 GIỜ ĐÃ KẾT TINH XONG`,
        description: [
          '• Chu kỳ 24 giờ đã hoàn tất — cửa sổ ổn định địa chấn giữa mẻ đã khép lại.',
          '\u00A0\u00A0↳ Hãy bấm **Thu Hoạch Long Tinh** để nhận đủ 100% mồi OpEx + lợi nhuận bảo hộ!',
        ].join('\n'),
        color: '#f59e0b',
      });
    }

    if (!cycleStatus.eventSpawned) {
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'EVENT_NOT_SPAWNED',
        title: `${uiEm('ui_clock_timer')} CHƯA CÓ BIẾN ĐỘNG LONG MẠCH`,
        description: [
          `• Biến động long mạch chỉ xuất hiện sau **${HEAVY_EVENT_SPAWN_DELAY_HOURS} giờ** kể từ lúc khai mạch.`,
          `\u00A0\u00A0↳ Vui lòng quay lại sau **${formatDurationShortVi(cycleStatus.remainingToEventMs)}** nữa nhé.`,
        ].join('\n'),
        color: '#f59e0b',
        extra: { remaining_ms: cycleStatus.remainingToEventMs },
      });
    }

    const ev = TULONG_EVENT_BY_ID[state.active_cycle.event_id] || TULONG_EVENTS[0];
    const actionMeta = resolveTulongEventAction(ev.id, payload?.action ?? payload?.choice);
    if (!actionMeta) {
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'INVALID_ACTION',
        title: `${uiEm('ui_cross')} PHÁP QUYẾT ỔN ĐỊNH KHÔNG HỢP LỆ`,
        description: [
          `• Biến động **${ev.name}** chấp nhận 1 trong 3 pháp quyết:`,
          `\u00A0\u00A0↳ ${ev.actions.map((a, idx) => `\`${a.id}\` (**${idx + 1}. ${a.name}**)`).join(' • ')}`,
        ].join('\n'),
        color: '#ef4444',
      });
    }

    const resolvedFactor = evaluateEventChoiceFactor(actionMeta, rng);
    const updatedCycle = {
      ...state.active_cycle,
      event_resolved: true,
      event_action: actionMeta.id,
      event_quality: actionMeta.quality,
      event_factor: resolvedFactor,
      event_resolved_at: nowIso,
    };

    const nextState = {
      ...state,
      active_cycle: updatedCycle,
      updated_at: nowIso,
    };
    const casRes = await commitTulongStateCas(db, nextState, { isNew, prevUpdatedAt, nowIso });
    if (casRes.conflict) {
      return buildConcurrentConflictResult();
    }
    nextState.updated_at = casRes.payload.updated_at;

    const nextCycleStatus = computeCycleStatus(updatedCycle, nowMs);
    const evIcon = v30Em(ev.emoji_key);

    const lines = [
      `• ${evIcon} **${ev.name}** -> Thi triển **${actionMeta.name}** *(**${actionMeta.label}** • Hiệu suất mạch **${Math.round(resolvedFactor * 100)}%**)*.`,
      `\u00A0\u00A0↳ Đại trận tiếp tục kết tinh ổn định — còn **${formatDurationShortVi(nextCycleStatus.remainingToHarvestMs)}** đến giờ thu hoạch.`,
    ];

    return buildDiscordResult({
      success: true,
      status: 200,
      title: `${evIcon} ỔN ĐỊNH LONG MẠCH THÀNH CÔNG`,
      description: lines.join('\n'),
      color: actionMeta.quality === 'optimal' ? '#10b981' : '#0ea5e9',
      components: buildTulongComponents(nextState, nextCycleStatus, user.linh_thach),
      extra: {
        user_id: uid,
        event: ev,
        action: actionMeta,
        event_quality: actionMeta.quality,
        event_factor: resolvedFactor,
        active_cycle: updatedCycle,
        state: nextState,
      },
    });
  });
}

export async function harvestTulongArray(userId, opts = {}) {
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
      description: '• Cơ sở dữ liệu chưa sẵn sàng để thu hoạch Long Tinh.',
      color: '#ef4444',
    });
  }

  const now = toValidNowDate(opts.now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const rng = resolveRng(opts);

  return withGlobalUserLock(uid, async () => {
    const user = await fetchUserProfile(db, uid, opts);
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
    if (!Number.isFinite(Number(user.level)) || Number(user.level) < TULONG_UNLOCK_LEVEL) {
      return buildLevelLockedErr(Number.isFinite(Number(user.level)) ? Number(user.level) : 1);
    }

    const { state, isNew, prevUpdatedAt, prevRow } = await fetchTulongState(db, uid, nowIso);
    if (!state.active_cycle) {
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'NO_ACTIVE_CYCLE',
        title: `${uiEm('ui_warn')} CHƯA CÓ MẺ LONG TINH ĐỂ THU HOẠCH`,
        description: '• Bạn hiện không có mẻ tụ linh nào đang chờ thu hoạch.',
        color: '#f59e0b',
      });
    }

    const cycleStatus = computeCycleStatus(state.active_cycle, nowMs);
    if (!cycleStatus.readyToHarvest) {
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'CYCLE_NOT_READY',
        title: `${uiEm('ui_clock_timer')} LONG TINH CHƯA KẾT TINH XONG`,
        description: [
          `• Chu kỳ kết tinh 24 giờ vẫn đang vận hành — còn **${formatDurationShortVi(cycleStatus.remainingToHarvestMs)}** nữa mới thu hoạch được.`,
          cycleStatus.eventWindowOpen
            ? '\u00A0\u00A0↳ Đừng quên ổn định **Địa Chấn Long Mạch** đang diễn ra để giữ trọn 100% biên lợi nhuận!'
            : '\u00A0\u00A0↳ Vui lòng quay lại sau khi đủ 24 giờ để thu hoạch nhé.',
        ].join('\n'),
        color: '#f59e0b',
        extra: { user_id: uid, remaining_ms: cycleStatus.remainingToHarvestMs },
      });
    }

    const cyc = state.active_cycle;
    const vein = TULONG_VEIN_BY_ID[cyc.vein_id] || TULONG_VEINS[0];
    const settlement = resolveHeavyCycleSettlement({
      mode: 'tulong',
      tier: cyc.cycle_tier || state.array_tier || 1,
      opexPaid: cyc.opex_paid,
      spread: cyc.vein_spread ?? vein.spread,
      eventResolved: Boolean(cyc.event_resolved),
      eventFactor: cyc.event_factor,
      hasCaptainSynergy: false,
      rng,
    });

    // Write-Ahead Optimistic CAS: commit state transition BEFORE crediting LT (zero double-mint on conflict!)
    // CapEx array_tier and capex_invested are STRICTLY preserved (100% principal safety!)
    const nextState = {
      ...state,
      array_tier: state.array_tier,
      capex_invested: state.capex_invested,
      active_cycle: null,
      lifetime_cycles: state.lifetime_cycles + 1,
      lifetime_opex_paid: state.lifetime_opex_paid + settlement.opexPaid,
      lifetime_gross_lt: state.lifetime_gross_lt + settlement.grossPayout,
      lifetime_net_lt: state.lifetime_net_lt + settlement.netProfit,
      updated_at: nowIso,
    };

    const casRes = await commitTulongStateCas(db, nextState, { isNew, prevUpdatedAt, nowIso });
    if (casRes.conflict) {
      return buildConcurrentConflictResult();
    }
    nextState.updated_at = casRes.payload.updated_at;

    let creditRes;
    try {
      creditRes = await adjustUserLinhThachAtomic(uid, settlement.grossPayout, {
        client: db,
        reason: 'tulong_harvest',
      });
    } catch (creditErr) {
      creditRes = { ok: false, error: creditErr?.message || 'LT_SETTLEMENT_FAILED' };
    }
    if (!creditRes?.ok) {
      const safeToRestore = await shouldRestoreTulongAfterPayoutFailure(
        db,
        uid,
        user.linh_thach,
        settlement.grossPayout,
        creditRes,
      );
      if (safeToRestore) {
        await restoreTulongStateSafe(
          db,
          uid,
          { isNew, prevRow, committedUpdatedAt: casRes.payload.updated_at },
          'harvest',
        );
      } else {
        console.error(
          '[TuLong] CRITICAL ambiguous payout timeout/error after CAS commit — NOT restoring active_cycle to prevent double-mint:',
          uid,
          settlement.grossPayout,
          creditRes?.error || 'UNKNOWN',
        );
      }
      const { safeCode } = normalizeLedgerSettlementError(creditRes, uid, 'harvest');
      return buildDiscordResult({
        success: false,
        status: 500,
        error: safeCode,
        title: `${uiEm('ui_warn')} LỖI THU HOẠCH LINH THẠCH`,
        description: safeToRestore
          ? '• Không thể cộng Linh Thạch thu hoạch lúc này. Mẻ tinh thể của bạn vẫn được giữ nguyên để thu lại.'
          : '• Kết nối thu hoạch bị gián đoạn sau khi chốt mẻ. Vui lòng kiểm tra số dư Linh Thạch trước khi thao tác tiếp.',
        color: '#ef4444',
      });
    }

    const newBalance = Number.isFinite(creditRes.newBalance) ? creditRes.newBalance : (user.linh_thach + settlement.grossPayout);
    const ltEm = em('su_linhthach', '[LT]');
    const arrayMeta = TULONG_ARRAY_BY_TIER[settlement.tier] || TULONG_ARRAY_TIERS[0];
    const arrayIcon = v30Em(arrayMeta.emoji_key);
    const idleStatus = computeCycleStatus(null, nowMs);

    const lines = [
      `• ${arrayIcon} **${arrayMeta.name} (Cấp ${settlement.tier})** đã kết tinh hoàn tất từ **${vein.name}** *(100% PvE Cá Nhân)*!`,
      `\u00A0\u00A0↳ **Trạng thái mạch:** ${settlement.eventResolved ? 'Đã ổn định địa chấn' : 'Chưa xử lý (kích hoạt bảo hộ 100% vốn)'}`,
      `• ${v30Em('tl_nguyen_khoi_cuc_pham')} **Tổng Thu Hoạch:** **+${settlement.grossPayout.toLocaleString('vi-VN')}** ${ltEm}`,
      `\u00A0\u00A0↳ Hoàn mồi OpEx: **+${settlement.opexPaid.toLocaleString('vi-VN')}** ${ltEm} • Lãi ròng: **+${settlement.netProfit.toLocaleString('vi-VN')}** ${ltEm} *(Hệ số **${settlement.displayMult}** • 0% Role %LT)*`,
      `• ${em('su_shield_def', '[Bao Toan]')} **Đại Trận Cố Định:** Giữ nguyên **Cấp ${nextState.array_tier}/4** *(Số dư mới: **${newBalance.toLocaleString('vi-VN')}** ${ltEm})*.`,
    ];

    return buildDiscordResult({
      success: true,
      status: 200,
      title: `${arrayIcon} THU HOẠCH LONG MẠCH THÀNH CÔNG`,
      description: lines.join('\n'),
      color: '#10b981',
      footer: `100% PvE Cá Nhân • Hoàn mồi 100% OpEx • Trần ${HEAVY_MODE_MAX_MULT.toFixed(3)}x • 0% Role %LT`,
      components: buildTulongComponents(nextState, idleStatus, newBalance),
      extra: {
        user_id: uid,
        vein,
        array_tier: nextState.array_tier,
        capex_invested: nextState.capex_invested,
        opex_paid: settlement.opexPaid,
        expected_base_net: settlement.expectedBaseNet,
        guaranteed_min_net: settlement.guaranteedMinNet,
        net_profit: settlement.netProfit,
        gross_payout: settlement.grossPayout,
        event_resolved: settlement.eventResolved,
        principal_protected: settlement.principalProtected,
        internal_multiplier: settlement.internalMultiplier,
        linh_thach: newBalance,
        state: nextState,
      },
    });
  });
}
