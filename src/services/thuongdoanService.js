/**
 * src/services/thuongdoanService.js
 * SuMi Ver 3.0 — /thuongdoan (« Vân Hải Tiên Chu Thương Đoàn »)
 *
 * Core Invariants:
 *  - Strictly locked to Lv.45+ (THUONGDOAN_UNLOCK_LEVEL = 45; rejects Lv. <= 44 with `yêu cầu Lv.45+`).
 *  - 4 Ship Tiers: cumulative CapEx 55k -> 105k -> 160k -> 220k LT; OpEx 7,500 -> 9,375 LT/24h.
 *  - Incremental CapEx upgrade charges ONLY `tier[N+1].capexTotal - tier[N].capexTotal` atomically.
 *  - Single active 24h cycle at a time (mutex-serialized via withGlobalUserLock + state guard).
 *  - 3 Trade Routes across the 9 Continents + owned Pet Captain assignment (synergy bounded within 1.250x cap).
 *  - 1 mid-voyage event spawns after >= 4h (2–3 tactical choices); unhandled offline events NEVER damage CapEx
 *    and ALWAYS settle `grossPayout >= opexPaid + Math.round(expectedBaseNet * 0.65)` (100% principal safety).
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
  THUONGDOAN_UNLOCK_LEVEL,
  HEAVY_MODE_MAX_MULT,
  HEAVY_CYCLE_DURATION_HOURS,
  HEAVY_CYCLE_DURATION_MS,
  HEAVY_EVENT_SPAWN_DELAY_HOURS,
  HEAVY_EVENT_SPAWN_DELAY_MS,
  V30_HEAVY_EMOJI_FALLBACKS,
  THUONGDOAN_SHIP_TIERS,
  THUONGDOAN_SHIP_BY_TIER,
  THUONGDOAN_ROUTES,
  THUONGDOAN_ROUTE_BY_ID,
  THUONGDOAN_EVENTS,
  THUONGDOAN_EVENT_BY_ID,
  toValidNowDate,
  foldViActionKey,
  resolveThuongdoanRouteId,
  resolveThuongdoanEventChoice,
  checkCaptainRouteSynergy,
  getHeavyUpgradeQuote,
  computeHeavyModeInternalMultiplier,
  rollHeavyEvent,
  evaluateEventChoiceFactor,
  resolveHeavyCycleSettlement,
} from '../data/v30HeavyModesCatalog.js';

let supabase = _supabase;
let mockExplicitlySet = false;

export function __setSupabaseMockForThuongdoan(mockClient) {
  if (mockClient === undefined) {
    supabase = _supabase;
    mockExplicitlySet = false;
  } else {
    supabase = mockClient;
    mockExplicitlySet = true;
  }
}

export function __resetThuongdoanTestStore() {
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
    console.error(`[ThuongDoan] LT settlement failed (${actionLabel}):`, uid, rawErr || 'UNKNOWN');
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
      console.error(`[ThuongDoan] CRITICAL rollback attempt ${attempt} failed (${actionLabel}):`, uid, delta, lastErr);
    } catch (rbErr) {
      lastErr = rbErr?.message || String(rbErr);
      console.error(`[ThuongDoan] CRITICAL rollback attempt ${attempt} threw (${actionLabel}):`, uid, delta, lastErr);
    }
  }
  console.error(`[ThuongDoan] CRITICAL REFUND EXHAUSTED — manual reconciliation needed (${actionLabel}):`, uid, delta, lastErr);
  return { ok: false, error: lastErr };
}

async function verifyThuongdoanNotCommitted(db, uid, { isNew = false, prevUpdatedAt = null, expectedNextUpdatedAt = null } = {}) {
  try {
    const { data: row, error } = await db
      .from('user_thuongdoan_state')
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

async function shouldRestoreThuongdoanAfterPayoutFailure(db, uid, prevBalance, payoutDelta, creditRes) {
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

function buildEmptyThuongdoanState(uid, nowIso) {
  return {
    user_id: uid,
    ship_tier: 0,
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

function normalizeThuongdoanState(row, uid, nowIso) {
  if (!row || typeof row !== 'object') {
    return {
      state: buildEmptyThuongdoanState(uid, nowIso),
      isNew: true,
      needsPersist: true,
      prevUpdatedAt: null,
      prevRow: null,
    };
  }
  return {
    state: {
      user_id: uid,
      ship_tier: Math.min(4, Math.max(0, Math.floor(Number(row.ship_tier || 0)))),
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
  color = '#d97706',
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
        description: '• Discord User ID không hợp lệ để vào bến Vân Hải Tiên Chu.',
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
    title: `${uiEm('ui_warn')} THƯƠNG ĐOÀN CHƯA MỞ KHÓA`,
    description: [
      `• **Vân Hải Tiên Chu Thương Đoàn (/thuongdoan)** yêu cầu **Lv.${THUONGDOAN_UNLOCK_LEVEL}+** để xuất bến.`,
      `\u00A0\u00A0↳ Cảnh giới hiện tại của bạn là **Lv.${userLevel}** *(cần thêm **${Math.max(1, THUONGDOAN_UNLOCK_LEVEL - userLevel)} cấp** nữa)*.`,
    ].join('\n'),
    color: '#ef4444',
    extra: {
      required_level: THUONGDOAN_UNLOCK_LEVEL,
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
      readyToClaim: false,
      remainingToEventMs: 0,
      remainingToClaimMs: 0,
    };
  }
  const startedMs = Date.parse(activeCycle.started_at);
  const eventSpawnsMs = Date.parse(activeCycle.event_spawns_at);
  const endsMs = Date.parse(activeCycle.ends_at);
  const safeEndsMs = Number.isFinite(endsMs) ? endsMs : (Number.isFinite(startedMs) ? startedMs + HEAVY_CYCLE_DURATION_MS : nowMs);
  const safeEventMs = Number.isFinite(eventSpawnsMs) ? eventSpawnsMs : (Number.isFinite(startedMs) ? startedMs + HEAVY_EVENT_SPAWN_DELAY_MS : nowMs);

  const eventResolved = Boolean(activeCycle.event_resolved);
  const readyToClaim = nowMs >= safeEndsMs;
  const eventSpawned = nowMs >= safeEventMs;
  const eventWindowOpen = eventSpawned && !eventResolved && !readyToClaim;

  let phase = 'sailing';
  if (readyToClaim) phase = 'ready_to_claim';
  else if (eventWindowOpen) phase = 'event_pending';
  else if (eventResolved) phase = 'event_resolved';

  return {
    active: true,
    phase,
    eventSpawned,
    eventResolved,
    eventWindowOpen,
    readyToClaim,
    remainingToEventMs: Math.max(0, safeEventMs - nowMs),
    remainingToClaimMs: Math.max(0, safeEndsMs - nowMs),
  };
}

function buildThuongdoanComponents(state, cycleStatus, userBalance) {
  const quote = getHeavyUpgradeQuote('thuongdoan', state.ship_tier);
  const canUpgrade = !quote.isMaxTier && userBalance >= quote.incrementalCost;

  if (!cycleStatus.active) {
    const canDispatch = state.ship_tier >= 1 && userBalance >= (THUONGDOAN_SHIP_BY_TIER[state.ship_tier]?.opexPerCycle || 0);
    return [
      {
        type: 1,
        components: THUONGDOAN_ROUTES.map((r) => ({
          type: 2,
          style: 1,
          custom_id: `thuongdoan_dispatch_${r.id}`,
          label: `${r.name} (${r.riskLabel})`,
          disabled: !canDispatch,
        })),
      },
      {
        type: 1,
        components: [
          {
            type: 2,
            style: canUpgrade ? 3 : 2,
            custom_id: 'thuongdoan_upgrade',
            label: quote.isMaxTier
              ? 'Tiên Chu Đã Đạt Cấp Tối Đa (4/4)'
              : `${state.ship_tier === 0 ? 'Đóng Tiên Chu Cấp 1' : `Nâng Cấp Tiên Chu ${quote.nextTier}`} (${quote.incrementalCost.toLocaleString('vi-VN')} LT)`,
            disabled: !canUpgrade,
          },
        ],
      },
    ];
  }

  const rows = [];
  if (cycleStatus.eventWindowOpen) {
    const ev = THUONGDOAN_EVENT_BY_ID[state.active_cycle?.event_id] || THUONGDOAN_EVENTS[0];
    rows.push({
      type: 1,
      components: ev.choices.map((c, idx) => ({
        type: 2,
        style: idx === 0 ? 1 : 2,
        custom_id: `thuongdoan_event_${c.id}`,
        label: c.name,
        disabled: false,
      })),
    });
  }

  rows.push({
    type: 1,
    components: [
      {
        type: 2,
        style: cycleStatus.readyToClaim ? 3 : 2,
        custom_id: 'thuongdoan_claim',
        label: cycleStatus.readyToClaim
          ? 'Cập Bến & Nhận Hàng (24/24g)'
          : `Đang Ra Khơi (Còn ${formatDurationShortVi(cycleStatus.remainingToClaimMs)})`,
        disabled: !cycleStatus.readyToClaim,
      },
      {
        type: 2,
        style: canUpgrade ? 3 : 2,
        custom_id: 'thuongdoan_upgrade',
        label: quote.isMaxTier
          ? 'Tiên Chu Tối Đa (4/4)'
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
 * Deterministic 7-cycle (7-day) simulator for /thuongdoan using the exact settlement engine.
 * External `roleLtMultiplier` is intentionally ignored (0.00% effect).
 */
export function simulateThuongdoanWeek({
  shipTier = 1,
  routeId = 'bach_ho_thuong_lo',
  hasCaptainSynergy = false,
  optimalRate = 1.0,
  unhandledRate = 0.0,
  rng = Math.random,
} = {}) {
  const safeTier = Math.min(4, Math.max(1, Math.floor(Number(shipTier) || 1)));
  const tierMeta = THUONGDOAN_SHIP_BY_TIER[safeTier] || THUONGDOAN_SHIP_TIERS[0];
  const route = THUONGDOAN_ROUTE_BY_ID[routeId] || THUONGDOAN_ROUTES[1];

  let totalOpex = 0;
  let totalGrossLt = 0;
  let totalNetLt = 0;

  for (let day = 0; day < 7; day += 1) {
    const ev = rollHeavyEvent('thuongdoan', rng);
    const isUnhandled = unhandledRate > 0 && rng() < unhandledRate;
    let eventResolved = true;
    let eventFactor = 1.0;

    if (isUnhandled) {
      eventResolved = false;
      eventFactor = null;
    } else {
      const choice = rng() < optimalRate ? ev.choices[0] : ev.choices[1];
      eventFactor = evaluateEventChoiceFactor(choice, rng);
    }

    const res = resolveHeavyCycleSettlement({
      mode: 'thuongdoan',
      tier: safeTier,
      opexPaid: tierMeta.opexPerCycle,
      spread: route.spread,
      eventResolved,
      eventFactor,
      hasCaptainSynergy,
      rng,
    });

    totalOpex += res.opexPaid;
    totalGrossLt += res.grossPayout;
    totalNetLt += res.netProfit;
  }

  return {
    shipTier: safeTier,
    internalMultiplier: computeHeavyModeInternalMultiplier({ mode: 'thuongdoan', tier: safeTier }).multiplier,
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

async function resolveCaptainPetForUser(db, uid, captainPetIdInput, routeId) {
  const cleanPetInput = captainPetIdInput !== undefined && captainPetIdInput !== null
    ? String(captainPetIdInput).trim()
    : '';

  if (cleanPetInput) {
    const { data: pets, error } = await db
      .from('user_pets')
      .select('pet_id, pet_type, pet_name, element, level, is_active')
      .eq('user_id', uid)
      .order('level', { ascending: false });
    if (error) throw new Error(error.message || 'USER_PETS_QUERY_FAILED');

    const foldedInput = foldViActionKey(cleanPetInput);
    const matched = (Array.isArray(pets) ? pets : []).find((p) => (
      String(p.pet_id ?? '') === cleanPetInput
      || String(p.pet_type ?? '') === cleanPetInput
      || (foldedInput && foldViActionKey(p.pet_type) === foldedInput)
    ));

    if (!matched) {
      return { ok: false, error: 'PET_NOT_OWNED' };
    }

    const hasSynergy = checkCaptainRouteSynergy(matched.element, routeId);
    return {
      ok: true,
      captain: {
        pet_id: String(matched.pet_id ?? matched.pet_type ?? ''),
        pet_type: matched.pet_type || null,
        pet_name: String(matched.pet_name || matched.pet_type || 'Linh Thú Thuyền Trưởng'),
        element: matched.element || null,
        level: Math.max(1, Math.floor(Number(matched.level || 1))),
        has_route_synergy: hasSynergy,
        is_guild_default: false,
      },
    };
  }

  // No explicit captainPetId -> prefer active highest-level pet, else highest-level owned pet, else Guild Navigator
  let selectedPet = null;
  try {
    const { data: activePet } = await db
      .from('user_pets')
      .select('pet_id, pet_type, pet_name, element, level, is_active')
      .eq('user_id', uid)
      .eq('is_active', true)
      .order('level', { ascending: false })
      .limit(1)
      .maybeSingle();
    selectedPet = activePet || null;

    if (!selectedPet) {
      const { data: topPet } = await db
        .from('user_pets')
        .select('pet_id, pet_type, pet_name, element, level, is_active')
        .eq('user_id', uid)
        .order('level', { ascending: false })
        .limit(1)
        .maybeSingle();
      selectedPet = topPet || null;
    }
  } catch {
    selectedPet = null;
  }

  if (selectedPet) {
    return {
      ok: true,
      captain: {
        pet_id: String(selectedPet.pet_id ?? selectedPet.pet_type ?? ''),
        pet_type: selectedPet.pet_type || null,
        pet_name: String(selectedPet.pet_name || selectedPet.pet_type || 'Linh Thú Thuyền Trưởng'),
        element: selectedPet.element || null,
        level: Math.max(1, Math.floor(Number(selectedPet.level || 1))),
        has_route_synergy: checkCaptainRouteSynergy(selectedPet.element, routeId),
        is_guild_default: false,
      },
    };
  }

  return {
    ok: true,
    captain: {
      pet_id: null,
      pet_type: null,
      pet_name: 'Thuyền Phó Thương Hội',
      element: null,
      level: 1,
      has_route_synergy: false,
      is_guild_default: true,
    },
  };
}

async function fetchThuongdoanState(db, uid, nowIso) {
  const { data: row, error } = await db
    .from('user_thuongdoan_state')
    .select('*')
    .eq('user_id', uid)
    .maybeSingle();
  if (error) throw new Error(error.message || 'THUONGDOAN_STATE_QUERY_FAILED');
  return normalizeThuongdoanState(row, uid, nowIso);
}

async function commitThuongdoanStateCas(db, state, { isNew = false, prevUpdatedAt = null, nowIso } = {}) {
  const nextUpdatedAt = computeNextCasUpdatedAt(prevUpdatedAt, nowIso);
  const payload = {
    user_id: state.user_id,
    ship_tier: state.ship_tier,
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
      .from('user_thuongdoan_state')
      .insert(payload);
    if (error) {
      if (isUniqueConflictError(error)) {
        return { ok: false, conflict: true, payload: null };
      }
      throw new Error(error.message || 'THUONGDOAN_STATE_INSERT_FAILED');
    }
    return { ok: true, conflict: false, payload };
  }

  let updQuery = db
    .from('user_thuongdoan_state')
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
  if (error) throw new Error(error.message || 'THUONGDOAN_STATE_UPDATE_FAILED');
  if (attachedSelect && (!Array.isArray(rows) || rows.length === 0)) {
    return { ok: false, conflict: true, payload: null };
  }
  return { ok: true, conflict: false, payload };
}

async function restoreThuongdoanStateSafe(db, uid, { isNew = false, prevRow = null, committedUpdatedAt = null } = {}, actionLabel = 'restore') {
  try {
    if (isNew) {
      const tbl = db.from('user_thuongdoan_state');
      if (tbl && typeof tbl.delete === 'function') {
        let delQuery = tbl.delete().eq('user_id', uid);
        if (committedUpdatedAt !== null && committedUpdatedAt !== undefined) {
          delQuery = delQuery.eq('updated_at', committedUpdatedAt);
        }
        const { error: delErr } = await delQuery;
        if (delErr) {
          console.error(`[ThuongDoan] CRITICAL state delete rollback failed (${actionLabel}):`, uid, delErr.message || delErr);
        }
      }
      return;
    }
    if (!prevRow) return;
    const restorePayload = {
      ship_tier: prevRow.ship_tier,
      capex_invested: prevRow.capex_invested,
      active_cycle: prevRow.active_cycle ?? null,
      lifetime_cycles: prevRow.lifetime_cycles ?? 0,
      lifetime_opex_paid: prevRow.lifetime_opex_paid ?? 0,
      lifetime_gross_lt: prevRow.lifetime_gross_lt ?? 0,
      lifetime_net_lt: prevRow.lifetime_net_lt ?? 0,
      ...(prevRow.updated_at !== undefined && prevRow.updated_at !== null ? { updated_at: prevRow.updated_at } : {}),
    };
    let updQuery = db
      .from('user_thuongdoan_state')
      .update(restorePayload)
      .eq('user_id', uid);
    if (committedUpdatedAt !== null && committedUpdatedAt !== undefined) {
      updQuery = updQuery.eq('updated_at', committedUpdatedAt);
    }
    const { error: updErr } = await updQuery;
    if (updErr) {
      console.error(`[ThuongDoan] CRITICAL state restore rollback failed (${actionLabel}):`, uid, updErr.message || updErr);
    }
  } catch (rbErr) {
    console.error(`[ThuongDoan] CRITICAL state restore rollback threw (${actionLabel}):`, uid, rbErr?.message || rbErr);
  }
}

// =========================================================================
// PUBLIC SERVICE METHODS (ALL SERIALIZED VIA withGlobalUserLock)
// =========================================================================

export async function getThuongdoanHub(userId, opts = {}) {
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
      description: '• Cơ sở dữ liệu chưa sẵn sàng cho bến Vân Hải Tiên Chu.',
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
    if (!Number.isFinite(Number(user.level)) || Number(user.level) < THUONGDOAN_UNLOCK_LEVEL) {
      return buildLevelLockedErr(Number.isFinite(Number(user.level)) ? Number(user.level) : 1);
    }

    let { state, isNew, prevUpdatedAt, needsPersist } = await fetchThuongdoanState(db, uid, nowIso);
    if (needsPersist) {
      const casRes = await commitThuongdoanStateCas(db, state, { isNew, prevUpdatedAt, nowIso });
      if (casRes.conflict) {
        ({ state } = await fetchThuongdoanState(db, uid, nowIso));
      } else {
        state = { ...state, updated_at: casRes.payload.updated_at };
      }
    }

    const shipMeta = state.ship_tier >= 1 ? THUONGDOAN_SHIP_BY_TIER[state.ship_tier] : null;
    const quote = getHeavyUpgradeQuote('thuongdoan', state.ship_tier);
    const cycleStatus = computeCycleStatus(state.active_cycle, nowMs);
    const ltEm = em('su_linhthach', '[LT]');
    const shipIcon = v30Em(shipMeta ? shipMeta.emoji_key : 'td_phi_thuyen_t1');

    const lines = [
      `• ${shipIcon} **Tiên Chu Hiện Tại:** ${shipMeta ? `**${shipMeta.name}** *(Cấp **${shipMeta.tier}/4** • Hệ số **${shipMeta.displayMult}**)*` : '**Chưa Đóng Tiên Chu** *(Cấp 0/4 — cần 55.000 LT đóng Cấp 1)*'}`,
      `\u00A0\u00A0↳ **Vốn CapEx đã đầu tư:** **${state.capex_invested.toLocaleString('vi-VN')}** ${ltEm} ${quote.isMaxTier ? '*(Đã đạt cấp tối đa — trần 1.250x • 0% %LT Role ngoài)*' : `*(Nâng Cấp ${quote.nextTier}: **${quote.incrementalCost.toLocaleString('vi-VN')}** ${ltEm} chênh lệch)*`}`,
    ];

    if (shipMeta) {
      lines.push(
        `\u00A0\u00A0↳ **Vận hành (OpEx):** **${shipMeta.opexPerCycle.toLocaleString('vi-VN')} LT / chuyến 24g** *(Lãi dự kiến **~${shipMeta.expectedDailyNet.toLocaleString('vi-VN')} LT/chuyến** • **~${shipMeta.expectedWeeklyNet.toLocaleString('vi-VN')} LT/tuần**)*`,
      );
    }

    if (cycleStatus.active && state.active_cycle) {
      const cyc = state.active_cycle;
      const route = THUONGDOAN_ROUTE_BY_ID[cyc.route_id] || THUONGDOAN_ROUTES[0];
      const ev = THUONGDOAN_EVENT_BY_ID[cyc.event_id] || THUONGDOAN_EVENTS[0];
      lines.push(
        `• ${v30Em('td_hai_do_cuu_chau')} **Chuyến Ra Khơi Hiện Tại:** **${route.name}** *(Cấp ${cyc.cycle_tier} • Vốn OpEx **${Number(cyc.opex_paid || 0).toLocaleString('vi-VN')}** ${ltEm})*`,
        `\u00A0\u00A0↳ **Thuyền Trưởng:** **${cyc.captain_pet?.pet_name || 'Thuyền Phó Thương Hội'}**${cyc.captain_pet?.has_route_synergy ? ' *(Tương sinh tuyến đường)*' : ''}`,
      );
      if (cycleStatus.readyToClaim) {
        lines.push(
          `• ${uiEm('ui_check')} **Trạng Thái:** Đã hoàn tất 24 giờ — sẵn sàng **Cập Bến & Nhận Hàng** *(Bảo toàn 100% vốn OpEx & CapEx)*!`,
        );
      } else if (cycleStatus.eventWindowOpen) {
        lines.push(
          `• ${v30Em(ev.emoji_key)} **Sự Kiện Hải Trình Đang Diễn Ra:** **${ev.name}** *(Còn **${formatDurationShortVi(cycleStatus.remainingToClaimMs)}** cập bến)*`,
          `\u00A0\u00A0↳ *${ev.hint}*`,
        );
      } else if (cycleStatus.eventResolved) {
        lines.push(
          `• ${uiEm('ui_check')} **Sự Kiện Đã Xử Lý:** **${ev.name}** — Còn **${formatDurationShortVi(cycleStatus.remainingToClaimMs)}** đến giờ cập bến.`,
        );
      } else {
        lines.push(
          `• ${uiEm('ui_clock_timer')} **Tiến Độ Hải Trình:** Sự kiện xuất hiện sau **${formatDurationShortVi(cycleStatus.remainingToEventMs)}** • Cập bến sau **${formatDurationShortVi(cycleStatus.remainingToClaimMs)}**.`,
        );
      }
    } else {
      lines.push(
        `• ${v30Em('td_hai_do_cuu_chau')} **3 Tuyến Thương Lộ Cửu Châu:**`,
        `\u00A0\u00A0↳ ${THUONGDOAN_ROUTES.map((r) => `**${r.name}** *(${r.riskLabel} • hợp ${r.affinityLabel})*`).join(' • ')}`,
      );
    }

    lines.push(
      `• ${em('su_shield_def', '[Bao Toan]')} **Bảo Toàn Vốn 100%:** Bận offline nhiều ngày không bao giờ mất OpEx hay hạ cấp Tiên Chu *(số dư: **${user.linh_thach.toLocaleString('vi-VN')}** ${ltEm})*.`,
    );

    return buildDiscordResult({
      success: true,
      status: 200,
      title: `${shipIcon} VÂN HẢI TIÊN CHU THƯƠNG ĐOÀN — /THUONGDOAN`,
      description: lines.join('\n'),
      color: '#d97706',
      footer: `Mở khóa Lv.${THUONGDOAN_UNLOCK_LEVEL}+ • Trần nội bộ ${HEAVY_MODE_MAX_MULT.toFixed(3)}x • 0% Role %LT • Bảo toàn 100% vốn`,
      components: buildThuongdoanComponents(state, cycleStatus, user.linh_thach),
      extra: {
        user_id: uid,
        unlock_level: THUONGDOAN_UNLOCK_LEVEL,
        ship_tier: state.ship_tier,
        capex_invested: state.capex_invested,
        internal_multiplier: shipMeta ? shipMeta.multiplier : 1.0,
        upgrade_quote: quote,
        cycle_status: cycleStatus,
        routes: THUONGDOAN_ROUTES,
        linh_thach: user.linh_thach,
        state,
      },
    });
  });
}

export async function upgradeThuongdoanShip(userId, opts = {}) {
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
      description: '• Cơ sở dữ liệu chưa sẵn sàng để nâng cấp Tiên Chu.',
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
    if (!Number.isFinite(Number(user.level)) || Number(user.level) < THUONGDOAN_UNLOCK_LEVEL) {
      return buildLevelLockedErr(Number.isFinite(Number(user.level)) ? Number(user.level) : 1);
    }

    const { state, isNew, prevUpdatedAt } = await fetchThuongdoanState(db, uid, nowIso);
    const quote = getHeavyUpgradeQuote('thuongdoan', state.ship_tier);
    const ltEm = em('su_linhthach', '[LT]');

    if (quote.isMaxTier || !quote.nextMeta) {
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'MAX_SHIP_TIER',
        title: `${uiEm('ui_check')} TIÊN CHU ĐÃ ĐẠT CẤP TỐI ĐA (4/4)`,
        description: `• **${THUONGDOAN_SHIP_BY_TIER[4].name}** đã đạt đỉnh cao tối đa **1.250x** — không thể nâng thêm.`,
        color: '#f59e0b',
        extra: { user_id: uid, ship_tier: state.ship_tier, capex_invested: state.capex_invested },
      });
    }

    const charge = quote.incrementalCost;
    if (user.linh_thach < charge) {
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'INSUFFICIENT_LT',
        title: `${uiEm('ui_cross')} CHƯA ĐỦ LINH THẠCH ĐỂ NÂNG CẤP TIÊN CHU`,
        description: [
          `• Cần **${charge.toLocaleString('vi-VN')}** ${ltEm} *(phần chênh lệch CapEx)* để lên **${quote.nextMeta.name}** *(Cấp ${quote.nextTier}/4)*.`,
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
      reason: 'thuongdoan_capex_upgrade',
    });
    if (!debitRes?.ok) {
      const { isInsuff, safeCode } = normalizeLedgerSettlementError(debitRes, uid, 'upgrade');
      return buildDiscordResult({
        success: false,
        status: isInsuff ? 400 : 500,
        error: safeCode,
        title: `${uiEm('ui_cross')} KHÔNG THỂ KHẤU TRỪ VỐN ĐÓNG THUYỀN`,
        description: isInsuff
          ? `• Số dư Linh Thạch không đủ **${charge.toLocaleString('vi-VN')}** ${ltEm}.`
          : '• Không thể khấu trừ Linh Thạch lúc này. Vui lòng thử lại sau ít giây.',
        color: '#ef4444',
      });
    }

    const nextState = {
      ...state,
      ship_tier: quote.nextTier,
      capex_invested: quote.nextCapexTotal,
      updated_at: nowIso,
    };

    const expectedNextUpdatedAt = computeNextCasUpdatedAt(prevUpdatedAt, nowIso);
    let casRes;
    try {
      casRes = await commitThuongdoanStateCas(db, nextState, { isNew, prevUpdatedAt, nowIso });
    } catch (persistErr) {
      if (isAmbiguousNetworkError(persistErr)) {
        const verification = await verifyThuongdoanNotCommitted(db, uid, { isNew, prevUpdatedAt, expectedNextUpdatedAt });
        if (verification.confirmedNotCommitted) {
          await rollbackLinhThachSafe(db, uid, charge, 'thuongdoan_capex_rollback', 'upgrade_verified_uncommitted');
        } else {
          console.error(
            '[ThuongDoan] CRITICAL ambiguous post-debit CAS error — skipping blind LT refund to prevent free CapEx:',
            uid,
            charge,
            verification.confirmedCommitted ? 'CONFIRMED_COMMITTED' : 'AMBIGUOUS',
            persistErr?.message || persistErr,
          );
        }
      } else {
        await rollbackLinhThachSafe(db, uid, charge, 'thuongdoan_capex_rollback', 'upgrade');
      }
      throw persistErr;
    }
    if (casRes.conflict) {
      const rb = await rollbackLinhThachSafe(db, uid, charge, 'thuongdoan_capex_conflict_rollback', 'upgrade_conflict');
      if (!rb.ok) {
        return buildDiscordResult({
          success: false,
          status: 500,
          error: 'LT_ROLLBACK_FAILED',
          title: `${uiEm('ui_warn')} LỖI HOÀN TRẢ LINH THẠCH`,
          description: '• Xảy ra xung đột nâng cấp Tiên Chu và hệ thống chưa thể tự hoàn Linh Thạch. Vui lòng liên hệ BQT để đối soát.',
          color: '#ef4444',
        });
      }
      return buildConcurrentConflictResult();
    }
    nextState.updated_at = casRes.payload.updated_at;

    const newBalance = Number.isFinite(debitRes.newBalance) ? debitRes.newBalance : (user.linh_thach - charge);
    const cycleStatus = computeCycleStatus(nextState.active_cycle, nowMs);
    const shipIcon = v30Em(quote.nextMeta.emoji_key);

    const lines = [
      `• ${shipIcon} Đã ${state.ship_tier === 0 ? 'hạ thủy' : 'nâng cấp'} **${quote.nextMeta.name}** *(Cấp **${quote.nextTier}/4** • Hệ số **${quote.nextMeta.displayMult}**)* thành công!`,
      `\u00A0\u00A0↳ Chi phí chênh lệch: **-${charge.toLocaleString('vi-VN')}** ${ltEm} • Tổng CapEx vĩnh viễn: **${quote.nextCapexTotal.toLocaleString('vi-VN')}** ${ltEm}`,
      `• ${v30Em('td_kien_hang_si')} **Thông Số Mới:** OpEx **${quote.nextMeta.opexPerCycle.toLocaleString('vi-VN')} LT/chuyến 24g** -> Lãi dự kiến **~${quote.nextMeta.expectedDailyNet.toLocaleString('vi-VN')} LT/chuyến** *(**~${quote.nextMeta.expectedWeeklyNet.toLocaleString('vi-VN')} LT/tuần**)*.`,
      `\u00A0\u00A0↳ Số dư còn lại: **${newBalance.toLocaleString('vi-VN')}** ${ltEm}${cycleStatus.active ? ' *(Chuyến hiện tại giữ nguyên thông số lúc xuất bến; Cấp mới áp dụng từ chuyến kế tiếp)*' : ''}`,
    ];

    return buildDiscordResult({
      success: true,
      status: 200,
      title: `${shipIcon} NÂNG CẤP TIÊN CHU THÀNH CÔNG — CẤP ${quote.nextTier}/4`,
      description: lines.join('\n'),
      color: '#10b981',
      components: buildThuongdoanComponents(nextState, cycleStatus, newBalance),
      extra: {
        user_id: uid,
        previous_tier: state.ship_tier,
        new_tier: quote.nextTier,
        ship: quote.nextMeta,
        capex_charged: charge,
        capex_invested: quote.nextCapexTotal,
        internal_multiplier: quote.nextMeta.multiplier,
        linh_thach: newBalance,
        state: nextState,
      },
    });
  });
}

export async function dispatchThuongdoanVoyage(userId, payload = {}, opts = {}) {
  const idCheck = validateUserIdOrErr(userId);
  if (!idCheck.ok) return idCheck.response;
  const { uid } = idCheck;

  const routeId = resolveThuongdoanRouteId(payload?.routeId ?? payload?.route_id);
  if (!routeId) {
    return buildDiscordResult({
      success: false,
      status: 400,
      error: 'INVALID_ROUTE',
      title: `${uiEm('ui_cross')} TUYẾN THƯƠNG LỘ KHÔNG HỢP LỆ`,
      description: '• Vui lòng chọn 1 trong 3 tuyến: `thanh_long_hai_dao` (**Thanh Long Hải Đạo**), `bach_ho_thuong_lo` (**Bạch Hổ Thương Lộ**), hoặc `chu_tuoc_van_khung` (**Chu Tước Vân Khung**).',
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
      description: '• Cơ sở dữ liệu chưa sẵn sàng để xuất bến.',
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
    if (!Number.isFinite(Number(user.level)) || Number(user.level) < THUONGDOAN_UNLOCK_LEVEL) {
      return buildLevelLockedErr(Number.isFinite(Number(user.level)) ? Number(user.level) : 1);
    }

    const { state, isNew, prevUpdatedAt } = await fetchThuongdoanState(db, uid, nowIso);
    const ltEm = em('su_linhthach', '[LT]');

    if (state.ship_tier < 1) {
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'SHIP_NOT_BUILT',
        title: `${uiEm('ui_warn')} CHƯA ĐÓNG TIÊN CHU CẤP 1`,
        description: [
          `• Bạn cần đầu tư **55.000** ${ltEm} CapEx để đóng **Linh Chu Mộc Lan (Cấp 1)** trước khi ra khơi.`,
          '\u00A0\u00A0↳ Hãy bấm nút **Đóng Tiên Chu Cấp 1** hoặc gọi `/thuongdoan` nâng cấp trước nhé.',
        ].join('\n'),
        color: '#f59e0b',
        extra: { user_id: uid, required_capex: 55_000 },
      });
    }

    if (state.active_cycle) {
      const cycleStatus = computeCycleStatus(state.active_cycle, nowMs);
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'CYCLE_ALREADY_ACTIVE',
        title: `${uiEm('ui_clock_timer')} ĐANG CÓ CHUYẾN THƯƠNG ĐOÀN HOẠT ĐỘNG`,
        description: [
          '• Mỗi thương đoàn chỉ vận hành **1 chuyến 24 giờ** tại một thời điểm.',
          cycleStatus.readyToClaim
            ? '\u00A0\u00A0↳ Chuyến hiện tại đã hoàn tất — hãy **Cập Bến & Nhận Hàng** trước khi xuất chuyến mới!'
            : `\u00A0\u00A0↳ Chuyến hiện tại còn **${formatDurationShortVi(cycleStatus.remainingToClaimMs)}** nữa sẽ cập bến.`,
        ].join('\n'),
        color: '#f59e0b',
        extra: { user_id: uid, cycle_status: cycleStatus },
      });
    }

    const captainRes = await resolveCaptainPetForUser(
      db,
      uid,
      payload?.captainPetId ?? payload?.captain_pet_id,
      routeId,
    );
    if (!captainRes.ok) {
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'PET_NOT_OWNED',
        title: `${uiEm('ui_cross')} KHÔNG SỞ HỮU LINH THÚ THUYỀN TRƯỞNG`,
        description: '• Bạn không sở hữu Linh Thú được chỉ định làm Thuyền Trưởng. Hãy chọn Linh Thú trong kho hoặc để trống để hệ thống chọn thú đồng hành.',
        color: '#ef4444',
      });
    }

    const shipMeta = THUONGDOAN_SHIP_BY_TIER[state.ship_tier];
    const route = THUONGDOAN_ROUTE_BY_ID[routeId];
    const opex = shipMeta.opexPerCycle;

    if (user.linh_thach < opex) {
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'INSUFFICIENT_LT',
        title: `${uiEm('ui_cross')} CHƯA ĐỦ LINH THẠCH NHẬP HÀNG (OPEX)`,
        description: [
          `• Chuyến **${shipMeta.name} (Cấp ${shipMeta.tier})** cần **${opex.toLocaleString('vi-VN')}** ${ltEm} vốn hàng hóa (OpEx).`,
          `\u00A0\u00A0↳ Hiện có: **${user.linh_thach.toLocaleString('vi-VN')}** ${ltEm} *(vốn OpEx được hoàn trả 100% cùng lợi nhuận sau 24 giờ)*.`,
        ].join('\n'),
        color: '#ef4444',
        extra: { user_id: uid, required_opex: opex, current_lt: user.linh_thach },
      });
    }

    const debitRes = await adjustUserLinhThachAtomic(uid, -opex, {
      client: db,
      reason: 'thuongdoan_opex',
    });
    if (!debitRes?.ok) {
      const { isInsuff, safeCode } = normalizeLedgerSettlementError(debitRes, uid, 'dispatch');
      return buildDiscordResult({
        success: false,
        status: isInsuff ? 400 : 500,
        error: safeCode,
        title: `${uiEm('ui_cross')} LỖI KHẤU TRỪ VỐN HÀNG HÓA`,
        description: isInsuff
          ? `• Số dư Linh Thạch không đủ **${opex.toLocaleString('vi-VN')}** ${ltEm}.`
          : '• Không thể khấu trừ vốn OpEx lúc này. Vui lòng thử lại sau ít giây.',
        color: '#ef4444',
      });
    }

    const rolledEvent = rollHeavyEvent('thuongdoan', rng);
    const eventSpawnsAt = new Date(nowMs + HEAVY_EVENT_SPAWN_DELAY_MS).toISOString();
    const endsAt = new Date(nowMs + HEAVY_CYCLE_DURATION_MS).toISOString();

    const activeCycle = {
      cycle_tier: shipMeta.tier,
      tier_multiplier: shipMeta.multiplier,
      opex_paid: opex,
      expected_base_net: shipMeta.expectedDailyNet,
      route_id: route.id,
      route_spread: route.spread,
      captain_pet: captainRes.captain,
      started_at: nowIso,
      event_spawns_at: eventSpawnsAt,
      ends_at: endsAt,
      event_id: rolledEvent.id,
      event_resolved: false,
      event_choice: null,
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
      casRes = await commitThuongdoanStateCas(db, nextState, { isNew, prevUpdatedAt, nowIso });
    } catch (persistErr) {
      if (isAmbiguousNetworkError(persistErr)) {
        const verification = await verifyThuongdoanNotCommitted(db, uid, { isNew, prevUpdatedAt, expectedNextUpdatedAt });
        if (verification.confirmedNotCommitted) {
          await rollbackLinhThachSafe(db, uid, opex, 'thuongdoan_opex_rollback', 'dispatch_verified_uncommitted');
        } else {
          console.error(
            '[ThuongDoan] CRITICAL ambiguous post-debit CAS error — skipping blind OpEx refund to prevent free voyage:',
            uid,
            opex,
            verification.confirmedCommitted ? 'CONFIRMED_COMMITTED' : 'AMBIGUOUS',
            persistErr?.message || persistErr,
          );
        }
      } else {
        await rollbackLinhThachSafe(db, uid, opex, 'thuongdoan_opex_rollback', 'dispatch');
      }
      throw persistErr;
    }
    if (casRes.conflict) {
      const rb = await rollbackLinhThachSafe(db, uid, opex, 'thuongdoan_opex_conflict_rollback', 'dispatch_conflict');
      if (!rb.ok) {
        return buildDiscordResult({
          success: false,
          status: 500,
          error: 'LT_ROLLBACK_FAILED',
          title: `${uiEm('ui_warn')} LỖI HOÀN TRẢ VỐN OPEX`,
          description: '• Xảy ra xung đột xuất bến và hệ thống chưa thể tự hoàn vốn OpEx. Vui lòng liên hệ BQT để đối soát.',
          color: '#ef4444',
        });
      }
      return buildConcurrentConflictResult();
    }
    nextState.updated_at = casRes.payload.updated_at;

    const newBalance = Number.isFinite(debitRes.newBalance) ? debitRes.newBalance : (user.linh_thach - opex);
    const cycleStatus = computeCycleStatus(activeCycle, nowMs);
    const shipIcon = v30Em(shipMeta.emoji_key);

    const lines = [
      `• ${shipIcon} **${shipMeta.name} (Cấp ${shipMeta.tier})** đã giương buồm tiến vào **${route.name}** *(${route.region})*!`,
      `\u00A0\u00A0↳ **Thuyền Trưởng:** **${captainRes.captain.pet_name}**${captainRes.captain.has_route_synergy ? ' *(Tương sinh tuyến: giảm biến động & tăng đệm bảo hộ sự kiện)*' : ''}`,
      `• ${v30Em('td_kien_hang_si')} **Vốn Hàng Hóa (OpEx):** **-${opex.toLocaleString('vi-VN')}** ${ltEm} *(Số dư còn **${newBalance.toLocaleString('vi-VN')}** ${ltEm})*`,
      `\u00A0\u00A0↳ **Thời gian hải trình:** **${HEAVY_CYCLE_DURATION_HOURS} giờ** • Sự kiện giữa chuyến xuất hiện sau **${HEAVY_EVENT_SPAWN_DELAY_HOURS} giờ**`,
      `• ${em('su_shield_def', '[Bao Toan]')} **Bảo Toàn Vốn 100%:** Kể cả khi bận quên xử lý sự kiện, vốn **${opex.toLocaleString('vi-VN')}** ${ltEm} + tối thiểu **65%** lãi chuẩn vẫn hoàn về nguyên vẹn.`,
    ];

    return buildDiscordResult({
      success: true,
      status: 200,
      title: `${shipIcon} XUẤT BẾN THƯƠNG ĐOÀN THÀNH CÔNG`,
      description: lines.join('\n'),
      color: '#d97706',
      components: buildThuongdoanComponents(nextState, cycleStatus, newBalance),
      extra: {
        user_id: uid,
        route,
        ship: shipMeta,
        opex_paid: opex,
        captain_pet: captainRes.captain,
        active_cycle: activeCycle,
        linh_thach: newBalance,
        state: nextState,
      },
    });
  });
}

export async function resolveThuongdoanEvent(userId, payload = {}, opts = {}) {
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
      description: '• Cơ sở dữ liệu chưa sẵn sàng để xử lý sự kiện thương đoàn.',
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
    if (!Number.isFinite(Number(user.level)) || Number(user.level) < THUONGDOAN_UNLOCK_LEVEL) {
      return buildLevelLockedErr(Number.isFinite(Number(user.level)) ? Number(user.level) : 1);
    }

    const { state, isNew, prevUpdatedAt } = await fetchThuongdoanState(db, uid, nowIso);
    if (!state.active_cycle) {
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'NO_ACTIVE_CYCLE',
        title: `${uiEm('ui_warn')} KHÔNG CÓ CHUYẾN THƯƠNG ĐOÀN ĐANG CHẠY`,
        description: '• Bạn hiện không có chuyến tiên chu nào ngoài khơi để xử lý sự kiện.',
        color: '#f59e0b',
      });
    }

    const cycleStatus = computeCycleStatus(state.active_cycle, nowMs);
    if (cycleStatus.eventResolved) {
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'EVENT_ALREADY_RESOLVED',
        title: `${uiEm('ui_check')} SỰ KIỆN CHUYẾN NÀY ĐÃ ĐƯỢC XỬ LÝ`,
        description: `• Bạn đã giải quyết sự kiện giữa chuyến rồi — còn **${formatDurationShortVi(cycleStatus.remainingToClaimMs)}** đến giờ cập bến.`,
        color: '#f59e0b',
      });
    }

    if (cycleStatus.readyToClaim) {
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'EVENT_WINDOW_CLOSED',
        title: `${uiEm('ui_check')} HẢI TRÌNH 24 GIỜ ĐÃ KẾT THÚC`,
        description: [
          '• Tiên chu đã về đến bến sau 24 giờ — cửa sổ sự kiện giữa chuyến đã khép lại.',
          '\u00A0\u00A0↳ Hãy bấm **Cập Bến & Nhận Hàng** để nhận đủ 100% vốn OpEx + lợi nhuận bảo hộ!',
        ].join('\n'),
        color: '#f59e0b',
      });
    }

    if (!cycleStatus.eventSpawned) {
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'EVENT_NOT_SPAWNED',
        title: `${uiEm('ui_clock_timer')} CHƯA ĐẾN GIỜ XUẤT HIỆN SỰ KIỆN`,
        description: [
          `• Sự kiện giữa chuyến chỉ xuất hiện sau **${HEAVY_EVENT_SPAWN_DELAY_HOURS} giờ** kể từ lúc xuất bến.`,
          `\u00A0\u00A0↳ Vui lòng quay lại sau **${formatDurationShortVi(cycleStatus.remainingToEventMs)}** nữa nhé.`,
        ].join('\n'),
        color: '#f59e0b',
        extra: { remaining_ms: cycleStatus.remainingToEventMs },
      });
    }

    const ev = THUONGDOAN_EVENT_BY_ID[state.active_cycle.event_id] || THUONGDOAN_EVENTS[0];
    const choiceMeta = resolveThuongdoanEventChoice(ev.id, payload?.choice ?? payload?.action);
    if (!choiceMeta) {
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'INVALID_CHOICE',
        title: `${uiEm('ui_cross')} LỰA CHỌN SỰ KIỆN KHÔNG HỢP LỆ`,
        description: [
          `• Sự kiện **${ev.name}** chấp nhận 1 trong 3 phương án:`,
          `\u00A0\u00A0↳ ${ev.choices.map((c, idx) => `\`${c.id}\` (**${idx + 1}. ${c.name}**)`).join(' • ')}`,
        ].join('\n'),
        color: '#ef4444',
      });
    }

    const resolvedFactor = evaluateEventChoiceFactor(choiceMeta, rng);
    const updatedCycle = {
      ...state.active_cycle,
      event_resolved: true,
      event_choice: choiceMeta.id,
      event_quality: choiceMeta.quality,
      event_factor: resolvedFactor,
      event_resolved_at: nowIso,
    };

    const nextState = {
      ...state,
      active_cycle: updatedCycle,
      updated_at: nowIso,
    };
    const casRes = await commitThuongdoanStateCas(db, nextState, { isNew, prevUpdatedAt, nowIso });
    if (casRes.conflict) {
      return buildConcurrentConflictResult();
    }
    nextState.updated_at = casRes.payload.updated_at;

    const nextCycleStatus = computeCycleStatus(updatedCycle, nowMs);
    const evIcon = v30Em(ev.emoji_key);

    const lines = [
      `• ${evIcon} **${ev.name}** -> Chọn **${choiceMeta.name}** *(**${choiceMeta.label}** • Hệ số sự kiện **${Math.round(resolvedFactor * 100)}%**)*.`,
      `\u00A0\u00A0↳ Thuyền trưởng **${updatedCycle.captain_pet?.pet_name || 'Thuyền Phó Thương Hội'}** tiếp tục giữ hải trình — còn **${formatDurationShortVi(nextCycleStatus.remainingToClaimMs)}** đến giờ cập bến.`,
    ];

    return buildDiscordResult({
      success: true,
      status: 200,
      title: `${evIcon} XỬ LÝ SỰ KIỆN THƯƠNG ĐOÀN THÀNH CÔNG`,
      description: lines.join('\n'),
      color: choiceMeta.quality === 'optimal' ? '#10b981' : '#d97706',
      components: buildThuongdoanComponents(nextState, nextCycleStatus, user.linh_thach),
      extra: {
        user_id: uid,
        event: ev,
        choice: choiceMeta,
        event_quality: choiceMeta.quality,
        event_factor: resolvedFactor,
        active_cycle: updatedCycle,
        state: nextState,
      },
    });
  });
}

export async function claimThuongdoanVoyage(userId, opts = {}) {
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
      description: '• Cơ sở dữ liệu chưa sẵn sàng để quyết toán thương đoàn.',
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
    if (!Number.isFinite(Number(user.level)) || Number(user.level) < THUONGDOAN_UNLOCK_LEVEL) {
      return buildLevelLockedErr(Number.isFinite(Number(user.level)) ? Number(user.level) : 1);
    }

    const { state, isNew, prevUpdatedAt, prevRow } = await fetchThuongdoanState(db, uid, nowIso);
    if (!state.active_cycle) {
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'NO_ACTIVE_CYCLE',
        title: `${uiEm('ui_warn')} CHƯA CÓ CHUYẾN HÀNG ĐỂ NHẬN`,
        description: '• Bạn hiện không có chuyến thương đoàn nào đang chờ cập bến.',
        color: '#f59e0b',
      });
    }

    const cycleStatus = computeCycleStatus(state.active_cycle, nowMs);
    if (!cycleStatus.readyToClaim) {
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'CYCLE_NOT_READY',
        title: `${uiEm('ui_clock_timer')} TIÊN CHU CHƯA CẬP BẾN`,
        description: [
          `• Hải trình 24 giờ vẫn đang tiếp diễn — còn **${formatDurationShortVi(cycleStatus.remainingToClaimMs)}** nữa mới cập bến.`,
          cycleStatus.eventWindowOpen
            ? '\u00A0\u00A0↳ Đừng quên xử lý **Sự Kiện Hải Trình** đang diễn ra để giữ trọn 100% biên lợi nhuận!'
            : '\u00A0\u00A0↳ Vui lòng quay lại sau khi đủ 24 giờ để quyết toán nhé.',
        ].join('\n'),
        color: '#f59e0b',
        extra: { user_id: uid, remaining_ms: cycleStatus.remainingToClaimMs },
      });
    }

    const cyc = state.active_cycle;
    const route = THUONGDOAN_ROUTE_BY_ID[cyc.route_id] || THUONGDOAN_ROUTES[0];
    const settlement = resolveHeavyCycleSettlement({
      mode: 'thuongdoan',
      tier: cyc.cycle_tier || state.ship_tier || 1,
      opexPaid: cyc.opex_paid,
      spread: cyc.route_spread ?? route.spread,
      eventResolved: Boolean(cyc.event_resolved),
      eventFactor: cyc.event_factor,
      hasCaptainSynergy: Boolean(cyc.captain_pet?.has_route_synergy),
      rng,
    });

    // Write-Ahead Optimistic CAS: commit state transition BEFORE crediting LT (zero double-mint on conflict!)
    // CapEx ship_tier and capex_invested are STRICTLY preserved (100% principal safety!)
    const nextState = {
      ...state,
      ship_tier: state.ship_tier,
      capex_invested: state.capex_invested,
      active_cycle: null,
      lifetime_cycles: state.lifetime_cycles + 1,
      lifetime_opex_paid: state.lifetime_opex_paid + settlement.opexPaid,
      lifetime_gross_lt: state.lifetime_gross_lt + settlement.grossPayout,
      lifetime_net_lt: state.lifetime_net_lt + settlement.netProfit,
      updated_at: nowIso,
    };

    const casRes = await commitThuongdoanStateCas(db, nextState, { isNew, prevUpdatedAt, nowIso });
    if (casRes.conflict) {
      return buildConcurrentConflictResult();
    }
    nextState.updated_at = casRes.payload.updated_at;

    let creditRes;
    try {
      creditRes = await adjustUserLinhThachAtomic(uid, settlement.grossPayout, {
        client: db,
        reason: 'thuongdoan_claim',
      });
    } catch (creditErr) {
      creditRes = { ok: false, error: creditErr?.message || 'LT_SETTLEMENT_FAILED' };
    }
    if (!creditRes?.ok) {
      const safeToRestore = await shouldRestoreThuongdoanAfterPayoutFailure(
        db,
        uid,
        user.linh_thach,
        settlement.grossPayout,
        creditRes,
      );
      if (safeToRestore) {
        await restoreThuongdoanStateSafe(
          db,
          uid,
          { isNew, prevRow, committedUpdatedAt: casRes.payload.updated_at },
          'claim',
        );
      } else {
        console.error(
          '[ThuongDoan] CRITICAL ambiguous payout timeout/error after CAS commit — NOT restoring active_cycle to prevent double-mint:',
          uid,
          settlement.grossPayout,
          creditRes?.error || 'UNKNOWN',
        );
      }
      const { safeCode } = normalizeLedgerSettlementError(creditRes, uid, 'claim');
      return buildDiscordResult({
        success: false,
        status: 500,
        error: safeCode,
        title: `${uiEm('ui_warn')} LỖI QUYẾT TOÁN LINH THẠCH`,
        description: safeToRestore
          ? '• Không thể cộng Linh Thạch quyết toán lúc này. Chuyến hàng của bạn vẫn được giữ nguyên để nhận lại.'
          : '• Kết nối quyết toán bị gián đoạn sau khi chốt chuyến. Vui lòng kiểm tra số dư Linh Thạch trước khi thao tác tiếp.',
        color: '#ef4444',
      });
    }

    const newBalance = Number.isFinite(creditRes.newBalance) ? creditRes.newBalance : (user.linh_thach + settlement.grossPayout);
    const ltEm = em('su_linhthach', '[LT]');
    const shipMeta = THUONGDOAN_SHIP_BY_TIER[settlement.tier] || THUONGDOAN_SHIP_TIERS[0];
    const shipIcon = v30Em(shipMeta.emoji_key);
    const idleStatus = computeCycleStatus(null, nowMs);

    const lines = [
      `• ${shipIcon} **${shipMeta.name} (Cấp ${settlement.tier})** đã cập bến từ **${route.name}** an toàn!`,
      `\u00A0\u00A0↳ **Thuyền Trưởng:** **${cyc.captain_pet?.pet_name || 'Thuyền Phó Thương Hội'}** • **Sự kiện:** ${settlement.eventResolved ? 'Đã xử lý' : 'Chưa xử lý (kích hoạt bảo hộ 100% vốn)'}`,
      `• ${v30Em('td_kien_hang_si')} **Tổng Quyết Toán:** **+${settlement.grossPayout.toLocaleString('vi-VN')}** ${ltEm}`,
      `\u00A0\u00A0↳ Hoàn vốn OpEx: **+${settlement.opexPaid.toLocaleString('vi-VN')}** ${ltEm} • Lãi ròng: **+${settlement.netProfit.toLocaleString('vi-VN')}** ${ltEm} *(Hệ số **${settlement.displayMult}** • 0% Role %LT)*`,
      `• ${em('su_shield_def', '[Bao Toan]')} **Tài Sản Cố Định:** Tiên Chu giữ nguyên **Cấp ${nextState.ship_tier}/4** *(Số dư mới: **${newBalance.toLocaleString('vi-VN')}** ${ltEm})*.`,
    ];

    return buildDiscordResult({
      success: true,
      status: 200,
      title: `${shipIcon} CẬP BẾN THƯƠNG ĐOÀN — QUYẾT TOÁN THÀNH CÔNG`,
      description: lines.join('\n'),
      color: '#10b981',
      footer: `Hoàn vốn 100% OpEx • Trần ${HEAVY_MODE_MAX_MULT.toFixed(3)}x • 0% Role %LT`,
      components: buildThuongdoanComponents(nextState, idleStatus, newBalance),
      extra: {
        user_id: uid,
        route,
        ship_tier: nextState.ship_tier,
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
