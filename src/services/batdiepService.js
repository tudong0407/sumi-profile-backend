/**
 * src/services/batdiepService.js
 * SuMi Ver 3.0 — /batdiep (« Bách Hoa Bộ Điệp »)
 *
 * Core Invariants:
 *  - Unlock Lv.1+, 0 LT initial capital.
 *  - 12 active turns/day across 4 Real Seasons (`xuan`, `ha`, `thu`, `dong` — 7-day SuMi cycle synced UTC+7).
 *  - Butterfly wing rhythm (`dau_nhuy` | `luon_gio` | `an_suong`) -> Net counter-action (`vot_nhe` | `don_gio` | `chieu_huong`: 1.20x / 1.00x / 0.85x).
 *  - 2 passive Chuông Gió slots accumulating spirit nectar every 6h (cap 6h/slot, claimable anytime >= 1h).
 *  - Bách Trùng Điệp Phổ (40 Butterflies — 10/season) contributing smoothly to 1.000..1.350x.
 *  - Hard internal multiplier cap DAILY_MODE_MAX_MULT = 1.350; 0.00% external %LT Discord Role bonus leakage.
 *  - Net upgrades consume ONLY Phấn Tiên (0 LT spent).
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
  BATDIEP_DAILY_TURNS,
  BATDIEP_CHIME_SLOTS,
  BATDIEP_CHIME_CAP_HOURS,
  BATDIEP_CHIME_MIN_CLAIM_HOURS,
  BATDIEP_CHIME_LT_PER_HOUR,
  BATDIEP_CHIME_PHAN_TIEN_PER_HOUR,
  BATDIEP_FIRST_DISCOVERY_PHAN_TIEN,
  BATDIEP_RARITY_PAYOUTS,
  BATDIEP_SEASONS,
  BATDIEP_SEASON_BY_ID,
  BATDIEP_RHYTHMS,
  BATDIEP_RHYTHM_BY_ID,
  BATDIEP_ACTIONS,
  BATDIEP_ACTION_BY_ID,
  BATDIEP_NET_TIERS,
  BATDIEP_NET_BY_TIER,
  BATDIEP_BUTTERFLIES,
  BATDIEP_BUTTERFLY_BY_ID,
  BATDIEP_BUTTERFLIES_BY_SEASON_RARITY,
  toValidNowDate,
  getVnDateKey,
  getCurrentBatdiepSeason,
  resolveBatdiepActionId,
  resolveBatdiepActionResonance,
  rollRarityKey,
  computeDailyModeInternalMultiplier,
} from '../data/v30DailyModesCatalog.js';

let supabase = _supabase;
let mockExplicitlySet = false;

export function __setSupabaseMockForBatdiep(mockClient) {
  if (mockClient === undefined) {
    supabase = _supabase;
    mockExplicitlySet = false;
  } else {
    supabase = mockClient;
    mockExplicitlySet = true;
  }
}

export function __resetBatdiepTestStore() {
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
  console.error(`[BatDiep] LT settlement failed (${actionLabel}):`, uid, rawErr || 'UNKNOWN');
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
    if (clean && BATDIEP_BUTTERFLY_BY_ID[clean] && !seen.has(clean)) {
      seen.add(clean);
      valid.push(clean);
    }
  }
  return valid;
}

function rollNextRhythm(rng = Math.random) {
  const idx = Math.floor(Math.min(0.999999999, Math.max(0, Number(rng()) || 0)) * BATDIEP_RHYTHMS.length);
  return BATDIEP_RHYTHMS[idx] || BATDIEP_RHYTHMS[0];
}

function buildEmptyBatdiepState(uid, todayKey, nowIso, rng = Math.random) {
  return {
    user_id: uid,
    net_tier: 1,
    phan_tien: 0,
    daily_date: todayKey,
    turns_used_today: 0,
    current_rhythm: rollNextRhythm(rng).id,
    chime_1_started_at: nowIso,
    chime_2_started_at: nowIso,
    chime_claims_today: 0,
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

function normalizeBatdiepState(row, uid, todayKey, nowIso, rng = Math.random) {
  if (!row || typeof row !== 'object') {
    return {
      state: buildEmptyBatdiepState(uid, todayKey, nowIso, rng),
      isNew: true,
      needsPersist: true,
      prevUpdatedAt: null,
      prevRow: null,
    };
  }
  const sameDay = String(row.daily_date || '') === todayKey;
  const rawRhythm = String(row.current_rhythm || '').trim();
  const safeRhythm = BATDIEP_RHYTHM_BY_ID[rawRhythm] ? rawRhythm : rollNextRhythm(rng).id;
  const c1Ms = Date.parse(row.chime_1_started_at);
  const c2Ms = Date.parse(row.chime_2_started_at);
  const chime1At = Number.isFinite(c1Ms) ? new Date(c1Ms).toISOString() : nowIso;
  const chime2At = Number.isFinite(c2Ms) ? new Date(c2Ms).toISOString() : nowIso;

  const state = {
    user_id: uid,
    net_tier: Math.min(5, Math.max(1, Math.floor(Number(row.net_tier || 1)))),
    phan_tien: Math.max(0, Math.floor(Number(row.phan_tien || 0))),
    daily_date: todayKey,
    turns_used_today: sameDay ? Math.max(0, Math.floor(Number(row.turns_used_today || 0))) : 0,
    current_rhythm: safeRhythm,
    chime_1_started_at: chime1At,
    chime_2_started_at: chime2At,
    chime_claims_today: sameDay ? Math.max(0, Math.floor(Number(row.chime_claims_today || 0))) : 0,
    codex_unlocked: parseCodexArray(row.codex_unlocked),
    lifetime_lt: Math.max(0, Math.floor(Number(row.lifetime_lt || 0))),
    lifetime_turns: Math.max(0, Math.floor(Number(row.lifetime_turns || 0))),
    updated_at: row.updated_at || nowIso,
  };

  return {
    state,
    isNew: false,
    needsPersist: !sameDay || !BATDIEP_RHYTHM_BY_ID[rawRhythm] || !Number.isFinite(c1Ms) || !Number.isFinite(c2Ms),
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
  color = '#ec4899',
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

function computeChimeSlotsStatus(state, nowMs, internalMult) {
  const timestamps = [state.chime_1_started_at, state.chime_2_started_at];
  const slots = timestamps.map((ts, idx) => {
    const startedMs = Date.parse(ts);
    const elapsedMs = Number.isFinite(startedMs) ? Math.max(0, nowMs - startedMs) : 0;
    const elapsedHoursRaw = elapsedMs / 3_600_000;
    const hoursCapped = Math.min(BATDIEP_CHIME_CAP_HOURS, Math.max(0, elapsedHoursRaw));
    const ready = elapsedHoursRaw >= BATDIEP_CHIME_MIN_CLAIM_HOURS;
    const remainingToMinMs = ready ? 0 : Math.max(0, BATDIEP_CHIME_MIN_CLAIM_HOURS * 3_600_000 - elapsedMs);
    const singlePreview = resolveBatdiepChimeReward({
      elapsedHoursList: [hoursCapped],
      internalMultOverride: internalMult,
    });
    return {
      slot: idx + 1,
      elapsedMs,
      elapsedHoursRaw,
      hoursCapped,
      ready,
      isFull: elapsedHoursRaw >= BATDIEP_CHIME_CAP_HOURS,
      remainingToMinMs,
      previewLt: ready ? singlePreview.ltGained : 0,
      previewPhanTien: ready ? singlePreview.phanTienGained : 0,
    };
  });

  const readySlots = slots.filter((s) => s.ready);
  const totalPreview = resolveBatdiepChimeReward({
    elapsedHoursList: readySlots.map((s) => s.hoursCapped),
    internalMultOverride: internalMult,
  });

  return {
    slots,
    readyCount: readySlots.length,
    anyReady: readySlots.length > 0,
    minRemainingMs: readySlots.length > 0
      ? 0
      : Math.min(...slots.map((s) => s.remainingToMinMs)),
    totalPreviewLt: totalPreview.ltGained,
    totalPreviewPhanTien: totalPreview.phanTienGained,
  };
}

function buildBatdiepComponents(state, chimeStatus) {
  const turnsLeft = Math.max(0, BATDIEP_DAILY_TURNS - state.turns_used_today);
  const nextTier = BATDIEP_NET_BY_TIER[state.net_tier + 1] || null;
  const canUpgrade = Boolean(nextTier && state.phan_tien >= nextTier.cost_phan_tien);

  return [
    {
      type: 1,
      components: BATDIEP_ACTIONS.map((a) => ({
        type: 2,
        style: a.id === BATDIEP_RHYTHM_BY_ID[state.current_rhythm]?.optimal_action ? 1 : 2,
        custom_id: `batdiep_act_${a.id}`,
        label: `${a.short_name} (${turnsLeft}/${BATDIEP_DAILY_TURNS})`,
        disabled: turnsLeft <= 0,
      })),
    },
    {
      type: 1,
      components: [
        {
          type: 2,
          style: chimeStatus.anyReady ? 3 : 2,
          custom_id: 'batdiep_claim_chime',
          label: chimeStatus.anyReady
            ? `Thu Chuông Gió (${chimeStatus.readyCount}/${BATDIEP_CHIME_SLOTS} sẵn sàng)`
            : `Chuông Gió (0/${BATDIEP_CHIME_SLOTS} sẵn sàng)`,
          disabled: !chimeStatus.anyReady,
        },
        {
          type: 2,
          style: canUpgrade ? 3 : 2,
          custom_id: 'batdiep_upgrade_net',
          label: nextTier
            ? `Nâng Vợt Bậc ${nextTier.tier} (${nextTier.cost_phan_tien} Phấn Tiên)`
            : 'Vợt Tơ Tiên Tối Đa (Bậc 5)',
          disabled: !canUpgrade,
        },
      ],
    },
  ];
}

// =========================================================================
// PURE PROGRESSION & REWARD ENGINE (SHARED BY LIVE SERVICE & MONTE CARLO)
// =========================================================================

export function computeBatdiepInternalMultiplier({
  netTier = 1,
  codexCount = 0,
  playerLevel = 1,
  petLevel = 1,
} = {}) {
  return computeDailyModeInternalMultiplier({
    mode: 'batdiep',
    tier: netTier,
    codexCount,
    playerLevel,
    petLevel,
  });
}

export function resolveBatdiepTurnReward({
  seasonId = 'xuan',
  rhythmId = 'dau_nhuy',
  actionId = 'vot_nhe',
  netTier = 1,
  codexCount = 0,
  playerLevel = 1,
  petLevel = 1,
  unlockedSet = null,
  rng = Math.random,
} = {}) {
  const season = BATDIEP_SEASON_BY_ID[seasonId] || BATDIEP_SEASONS[0];
  const multInfo = computeBatdiepInternalMultiplier({ netTier, codexCount, playerLevel, petLevel });
  const resonance = resolveBatdiepActionResonance(rhythmId, actionId);
  const rarityKey = rollRarityKey(rng);
  const pool = BATDIEP_BUTTERFLIES_BY_SEASON_RARITY[season.id]?.[rarityKey]
    || BATDIEP_BUTTERFLIES_BY_SEASON_RARITY.xuan.common;
  const pickIdx = Math.floor(Math.min(0.999999999, Math.max(0, Number(rng()) || 0)) * pool.length);
  const butterfly = pool[pickIdx] || BATDIEP_BUTTERFLIES.find((b) => b.season === season.id) || BATDIEP_BUTTERFLIES[0];
  const payout = BATDIEP_RARITY_PAYOUTS[rarityKey] || BATDIEP_RARITY_PAYOUTS.common;
  const netMeta = BATDIEP_NET_BY_TIER[Math.min(5, Math.max(1, Math.floor(Number(netTier) || 1)))] || BATDIEP_NET_TIERS[0];

  // Uniform wing-shimmer jitter in [0.95, 1.05] (exact mean = 1.00)
  const jitter = 0.95 + (Math.min(0.999999999, Math.max(0, Number(rng()) || 0)) * 0.1);
  const ltGained = Math.max(1, Math.round(payout.baseLt * resonance.multiplier * jitter * multInfo.multiplier));

  const isNewDiscovery = unlockedSet instanceof Set ? !unlockedSet.has(butterfly.id) : false;
  const discoveryBonusPhanTien = isNewDiscovery ? BATDIEP_FIRST_DISCOVERY_PHAN_TIEN : 0;
  const phanTienGained = payout.phanTien + resonance.phanTienBonus + netMeta.phan_tien_bonus + discoveryBonusPhanTien;

  return {
    season,
    butterfly,
    rarityKey,
    rarityLabel: DAILY_RARITY_META[rarityKey]?.label || 'Phàm Phẩm',
    resonance,
    internalMultiplier: multInfo.multiplier,
    internalBreakdown: multInfo.breakdown,
    ltGained,
    phanTienGained,
    isNewDiscovery,
    discoveryBonusPhanTien,
    externalRoleLtBonusPct: 0,
  };
}

export function resolveBatdiepChimeReward({
  elapsedHoursList = [],
  netTier = 1,
  codexCount = 0,
  playerLevel = 1,
  petLevel = 1,
  internalMultOverride = null,
} = {}) {
  const multInfo = internalMultOverride !== null
    ? { multiplier: Math.min(DAILY_MODE_MAX_MULT, Math.max(1.0, Number(internalMultOverride) || 1.0)) }
    : computeBatdiepInternalMultiplier({ netTier, codexCount, playerLevel, petLevel });

  const safeList = (Array.isArray(elapsedHoursList) ? elapsedHoursList : [])
    .map((h) => Math.min(BATDIEP_CHIME_CAP_HOURS, Math.max(0, Number(h) || 0)))
    .filter((h) => h >= BATDIEP_CHIME_MIN_CLAIM_HOURS);

  if (safeList.length === 0) {
    return {
      claimedCount: 0,
      totalHoursClaimed: 0,
      ltGained: 0,
      phanTienGained: 0,
      internalMultiplier: multInfo.multiplier,
      externalRoleLtBonusPct: 0,
    };
  }

  let totalHours = 0;
  let totalLt = 0;
  let totalPhanTien = 0;
  for (const h of safeList) {
    totalHours += h;
    totalLt += Math.max(1, Math.round(h * BATDIEP_CHIME_LT_PER_HOUR * multInfo.multiplier));
    totalPhanTien += Math.max(1, Math.floor(h * BATDIEP_CHIME_PHAN_TIEN_PER_HOUR));
  }

  return {
    claimedCount: safeList.length,
    totalHoursClaimed: Number(totalHours.toFixed(2)),
    ltGained: totalLt,
    phanTienGained: totalPhanTien,
    internalMultiplier: multInfo.multiplier,
    externalRoleLtBonusPct: 0,
  };
}

/**
 * Deterministic 7-day weekly simulator using the exact live catch & chime payout engine.
 * External `roleLtMultiplier` is intentionally ignored (0.00% effect).
 */
export function simulateBatdiepWeek({
  playerLevel = 1,
  petLevel = 1,
  netTier = 1,
  codexCount = 0,
  seasonId = 'xuan',
  optimalRate = 1.0,
  chimeCyclesPerDay = 4,
  chimeHoursPerCycle = BATDIEP_CHIME_CAP_HOURS,
  rng = Math.random,
} = {}) {
  let activeLt = 0;
  let passiveLt = 0;
  let phanTien = 0;

  for (let day = 0; day < 7; day += 1) {
    for (let turn = 0; turn < BATDIEP_DAILY_TURNS; turn += 1) {
      const rhythm = rollNextRhythm(rng);
      const skillRoll = rng();
      const actionId = skillRoll < optimalRate ? rhythm.optimal_action : rhythm.neutral_action;
      const res = resolveBatdiepTurnReward({
        seasonId,
        rhythmId: rhythm.id,
        actionId,
        netTier,
        codexCount,
        playerLevel,
        petLevel,
        rng,
      });
      activeLt += res.ltGained;
      phanTien += res.phanTienGained;
    }

    for (let c = 0; c < chimeCyclesPerDay; c += 1) {
      const chime = resolveBatdiepChimeReward({
        elapsedHoursList: [chimeHoursPerCycle, chimeHoursPerCycle],
        netTier,
        codexCount,
        playerLevel,
        petLevel,
      });
      passiveLt += chime.ltGained;
      phanTien += chime.phanTienGained;
    }
  }

  return {
    totalLt: activeLt + passiveLt,
    activeLt,
    passiveLt,
    phanTien,
    internalMultiplier: computeBatdiepInternalMultiplier({ netTier, codexCount, playerLevel, petLevel }).multiplier,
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

async function fetchBatdiepState(db, uid, todayKey, nowIso, rng = Math.random) {
  const { data: row, error } = await db
    .from('user_batdiep_state')
    .select('*')
    .eq('user_id', uid)
    .maybeSingle();
  if (error) throw new Error(error.message || 'BATDIEP_STATE_QUERY_FAILED');
  return normalizeBatdiepState(row, uid, todayKey, nowIso, rng);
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

async function shouldRestoreBatdiepAfterPayoutFailure(db, uid, prevBalance, payoutDelta, ltRes) {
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

async function commitBatdiepStateCas(db, state, { isNew = false, prevUpdatedAt = null, nowIso } = {}) {
  const nextUpdatedAt = computeNextCasUpdatedAt(prevUpdatedAt, nowIso);
  const payload = {
    user_id: state.user_id,
    net_tier: state.net_tier,
    phan_tien: state.phan_tien,
    daily_date: state.daily_date,
    turns_used_today: state.turns_used_today,
    current_rhythm: state.current_rhythm,
    chime_1_started_at: state.chime_1_started_at,
    chime_2_started_at: state.chime_2_started_at,
    chime_claims_today: state.chime_claims_today,
    codex_unlocked: state.codex_unlocked,
    lifetime_lt: state.lifetime_lt,
    lifetime_turns: state.lifetime_turns,
    updated_at: nextUpdatedAt,
  };

  if (isNew) {
    const { error } = await db
      .from('user_batdiep_state')
      .insert(payload);
    if (error) {
      if (isUniqueConflictError(error)) {
        return { ok: false, conflict: true, payload: null };
      }
      throw new Error(error.message || 'BATDIEP_STATE_INSERT_FAILED');
    }
    return { ok: true, conflict: false, payload };
  }

  let updQuery = db
    .from('user_batdiep_state')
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
  if (error) throw new Error(error.message || 'BATDIEP_STATE_UPDATE_FAILED');
  if (attachedSelect && (!Array.isArray(rows) || rows.length === 0)) {
    return { ok: false, conflict: true, payload: null };
  }
  return { ok: true, conflict: false, payload };
}

async function restoreBatdiepStateSafe(db, uid, { isNew = false, prevRow = null, committedUpdatedAt = null } = {}, actionLabel = 'restore') {
  try {
    if (isNew) {
      const tbl = db.from('user_batdiep_state');
      if (tbl && typeof tbl.delete === 'function') {
        let delQuery = tbl.delete().eq('user_id', uid);
        if (committedUpdatedAt !== null && committedUpdatedAt !== undefined) {
          delQuery = delQuery.eq('updated_at', committedUpdatedAt);
        }
        const { error: delErr } = await delQuery;
        if (delErr) {
          console.error(`[BatDiep] CRITICAL state delete rollback failed (${actionLabel}):`, uid, delErr.message || delErr);
        }
      }
      return;
    }
    if (!prevRow) return;
    const restorePayload = {
      net_tier: prevRow.net_tier,
      phan_tien: prevRow.phan_tien ?? 0,
      daily_date: prevRow.daily_date ?? null,
      turns_used_today: prevRow.turns_used_today ?? 0,
      current_rhythm: prevRow.current_rhythm,
      chime_1_started_at: prevRow.chime_1_started_at,
      chime_2_started_at: prevRow.chime_2_started_at,
      chime_claims_today: prevRow.chime_claims_today ?? 0,
      codex_unlocked: prevRow.codex_unlocked ?? [],
      lifetime_lt: prevRow.lifetime_lt ?? 0,
      lifetime_turns: prevRow.lifetime_turns ?? 0,
      ...(prevRow.updated_at !== undefined && prevRow.updated_at !== null ? { updated_at: prevRow.updated_at } : {}),
    };
    let updQuery = db
      .from('user_batdiep_state')
      .update(restorePayload)
      .eq('user_id', uid);
    if (committedUpdatedAt !== null && committedUpdatedAt !== undefined) {
      updQuery = updQuery.eq('updated_at', committedUpdatedAt);
    }
    const { error: updErr } = await updQuery;
    if (updErr) {
      console.error(`[BatDiep] CRITICAL state restore rollback failed (${actionLabel}):`, uid, updErr.message || updErr);
    }
  } catch (rbErr) {
    console.error(`[BatDiep] CRITICAL state restore rollback threw (${actionLabel}):`, uid, rbErr?.message || rbErr);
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
        description: '• Discord User ID không hợp lệ để vào Vườn Bách Hoa.',
        color: '#ef4444',
      }),
    };
  }
  return { ok: true, uid };
}

// =========================================================================
// PUBLIC SERVICE METHODS
// =========================================================================

export async function getBatdiepHub(userId, opts = {}) {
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
      description: '• Cơ sở dữ liệu chưa sẵn sàng cho Vườn Bách Hoa.',
      color: '#ef4444',
    });
  }

  const now = toValidNowDate(opts.now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const todayKey = getVnDateKey(now);
  const rng = resolveRng(opts);
  const season = getCurrentBatdiepSeason(now, opts.seasonOverride);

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

    let { state, isNew, prevUpdatedAt, needsPersist } = await fetchBatdiepState(db, uid, todayKey, nowIso, rng);
    if (needsPersist) {
      const casRes = await commitBatdiepStateCas(db, state, { isNew, prevUpdatedAt, nowIso });
      if (casRes.conflict) {
        ({ state } = await fetchBatdiepState(db, uid, todayKey, nowIso, rng));
      } else {
        state = { ...state, updated_at: casRes.payload.updated_at };
      }
    }

    const multInfo = computeBatdiepInternalMultiplier({
      netTier: state.net_tier,
      codexCount: state.codex_unlocked.length,
      playerLevel: user.level,
      petLevel: user.petLevel,
    });
    const netMeta = BATDIEP_NET_BY_TIER[state.net_tier];
    const nextTier = BATDIEP_NET_BY_TIER[state.net_tier + 1] || null;
    const rhythm = BATDIEP_RHYTHM_BY_ID[state.current_rhythm] || BATDIEP_RHYTHMS[0];
    const chimeStatus = computeChimeSlotsStatus(state, nowMs, multInfo.multiplier);
    const turnsRemaining = Math.max(0, BATDIEP_DAILY_TURNS - state.turns_used_today);
    const ltEm = em('su_linhthach', '[LT]');

    const seasonProgress = BATDIEP_SEASONS.map((s) => {
      const cnt = state.codex_unlocked.filter((id) => BATDIEP_BUTTERFLY_BY_ID[id]?.season === s.id).length;
      return `${s.short_name.replace('Mùa ', '')} ${cnt}/10`;
    }).join(' • ');

    const chimeSummary = chimeStatus.slots
      .map((s) => `Chuông #${s.slot}: **${s.hoursCapped.toFixed(1)}/${BATDIEP_CHIME_CAP_HOURS}g**${s.ready ? ' (Sẵn sàng)' : ''}`)
      .join(' • ');

    const lines = [
      `• ${v30Em('bd_vot_to_tien')} **Vợt Tơ Tiên:** **${netMeta.name}** *(Bậc ${state.net_tier}/5 • Mở từ Lv.${DAILY_MODE_UNLOCK_LEVEL} • Vốn ${DAILY_MODE_INITIAL_CAPITAL_LT} LT)*`,
      `\u00A0\u00A0↳ **Hệ số nội bộ:** **${multInfo.multiplier.toFixed(3)}x** *(Trần cứng ${DAILY_MODE_MAX_MULT.toFixed(3)}x • Bỏ qua 100% %LT Role ngoài)*`,
      `\u00A0\u00A0↳ **Phấn Tiên hiện có:** **${state.phan_tien.toLocaleString('vi-VN')}** ${v30Em('bd_phan_tien')} ${nextTier ? `*(Cần **${nextTier.cost_phan_tien.toLocaleString('vi-VN')}** Phấn Tiên lên Bậc ${nextTier.tier} — 0 LT)*` : '*(Đã đạt Bậc tối đa)*'}`,
      `• ${v30Em(season.emoji_key)} **Mùa Hoa Hiện Tại:** **${season.name}** *(${season.short_name} • Lượt hôm nay: **${turnsRemaining}/${BATDIEP_DAILY_TURNS}**)*`,
      `\u00A0\u00A0↳ **Nhịp Cánh Linh Điệp:** **${rhythm.name}** — *${rhythm.hint}*`,
      `• ${v30Em('bd_chuong_gio')} **Song Chuông Gió Dẫn Điệp (2 Ô • Trần 6g/Ô):** ${chimeStatus.anyReady ? `${uiEm('ui_check')} **+${chimeStatus.totalPreviewLt.toLocaleString('vi-VN')}** ${ltEm} & **+${chimeStatus.totalPreviewPhanTien} Phấn Tiên**` : `${uiEm('ui_clock_timer')} *Còn ${formatDurationShortVi(chimeStatus.minRemainingMs)}*`}`,
      `\u00A0\u00A0↳ ${chimeSummary}`,
      `• ${em('su_wiki_scroll', '[Diep Pho]')} **Bách Trùng Điệp Phổ:** **${state.codex_unlocked.length}/40** linh điệp *(Mốc thưởng: ${multInfo.milestonesReached}/4)*`,
      `\u00A0\u00A0↳ ${seasonProgress}`,
      `• ${uiEm('ui_bulb_tip')} **Reset ngày:** 00:00 UTC+7 *(Linh Thạch hiện có: **${user.linh_thach.toLocaleString('vi-VN')}** ${ltEm})*`,
    ];

    return buildDiscordResult({
      success: true,
      status: 200,
      title: `${v30Em(season.emoji_key)} BÁCH HOA BỘ ĐIỆP — /BATDIEP`,
      description: lines.join('\n'),
      color: season.color || '#ec4899',
      footer: `Ngày ${todayKey} (UTC+7) • ${season.short_name} • Trần nội bộ ${DAILY_MODE_MAX_MULT.toFixed(3)}x • 0% Role %LT`,
      components: buildBatdiepComponents(state, chimeStatus),
      extra: {
        user_id: uid,
        day_key: todayKey,
        season,
        current_rhythm: rhythm,
        internal_multiplier: multInfo.multiplier,
        internal_breakdown: multInfo.breakdown,
        chimes: chimeStatus,
        linh_thach: user.linh_thach,
        state: {
          ...state,
          turns_remaining: turnsRemaining,
          codex_count: state.codex_unlocked.length,
          codex_total: BATDIEP_BUTTERFLIES.length,
        },
      },
    });
  });
}

export async function catchBatdiep(userId, actionInput, opts = {}) {
  const idCheck = validateUserIdOrErr(userId);
  if (!idCheck.ok) return idCheck.response;
  const { uid } = idCheck;

  const actionId = resolveBatdiepActionId(actionInput);
  if (!actionId) {
    return buildDiscordResult({
      success: false,
      status: 400,
      error: 'INVALID_ACTION',
      title: `${uiEm('ui_cross')} ĐỘNG TÁC BẮT ĐIỆP KHÔNG HỢP LỆ`,
      description: '• Vui lòng chọn một trong 3 động tác: `vot_nhe` (**Vợt Nhẹ**), `don_gio` (**Đón Gió**), hoặc `chieu_huong` (**Chiếu Hương**).',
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
      description: '• Cơ sở dữ liệu chưa sẵn sàng cho Vườn Bách Hoa.',
      color: '#ef4444',
    });
  }

  const now = toValidNowDate(opts.now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const todayKey = getVnDateKey(now);
  const rng = resolveRng(opts);
  const season = getCurrentBatdiepSeason(now, opts.seasonOverride);

  return withGlobalUserLock(uid, async () => {
    const user = await fetchUserAndPetLevel(db, uid, opts);
    if (!user) {
      return buildDiscordResult({
        success: false,
        status: 404,
        error: 'USER_NOT_FOUND',
        title: `${uiEm('ui_cross')} KHÔNG TÌM THẤY HỒ SƠ TU SĨ`,
        description: '• Không thể tìm thấy tài khoản tu sĩ để bắt điệp.',
        color: '#ef4444',
      });
    }

    const { state, isNew, prevUpdatedAt, prevRow } = await fetchBatdiepState(db, uid, todayKey, nowIso, rng);
    if (state.turns_used_today >= BATDIEP_DAILY_TURNS) {
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'DAILY_TURNS_EXHAUSTED',
        title: `${uiEm('ui_clock_timer')} ĐÃ HẾT LƯỢT BẮT ĐIỆP HÔM NAY (${BATDIEP_DAILY_TURNS}/${BATDIEP_DAILY_TURNS})`,
        description: [
          `• Bạn đã dùng hết **${BATDIEP_DAILY_TURNS}/${BATDIEP_DAILY_TURNS}** lượt vung Vợt Tơ Tiên hôm nay.`,
          '\u00A0\u00A0↳ Lượt mới tự động làm mới vào **00:00 UTC+7** — đừng quên thu **2 Chuông Gió** mỗi 6 giờ!',
        ].join('\n'),
        color: '#f59e0b',
        extra: {
          user_id: uid,
          day_key: todayKey,
          turns_remaining: 0,
        },
      });
    }

    const activeRhythm = BATDIEP_RHYTHM_BY_ID[state.current_rhythm] || BATDIEP_RHYTHMS[0];
    const unlockedSet = new Set(state.codex_unlocked);
    const reward = resolveBatdiepTurnReward({
      seasonId: season.id,
      rhythmId: activeRhythm.id,
      actionId,
      netTier: state.net_tier,
      codexCount: state.codex_unlocked.length,
      playerLevel: user.level,
      petLevel: user.petLevel,
      unlockedSet,
      rng,
    });

    // Write-Ahead Optimistic CAS: commit state transition BEFORE crediting LT (zero double-mint on conflict!)
    const nextRhythm = rollNextRhythm(rng);
    const nextCodex = reward.isNewDiscovery
      ? [...state.codex_unlocked, reward.butterfly.id]
      : [...state.codex_unlocked];

    const nextState = {
      ...state,
      phan_tien: state.phan_tien + reward.phanTienGained,
      turns_used_today: state.turns_used_today + 1,
      current_rhythm: nextRhythm.id,
      codex_unlocked: nextCodex,
      lifetime_lt: state.lifetime_lt + reward.ltGained,
      lifetime_turns: state.lifetime_turns + 1,
      updated_at: nowIso,
    };

    const casRes = await commitBatdiepStateCas(db, nextState, { isNew, prevUpdatedAt, nowIso });
    if (casRes.conflict) {
      return buildConcurrentConflictResult();
    }
    nextState.updated_at = casRes.payload.updated_at;

    let ltRes;
    try {
      ltRes = await adjustUserLinhThachAtomic(uid, reward.ltGained, {
        client: db,
        reason: 'batdiep_reward',
      });
    } catch (ltErr) {
      ltRes = { ok: false, error: ltErr?.message || 'LT_SETTLEMENT_FAILED' };
    }
    if (!ltRes?.ok) {
      const safeToRestore = await shouldRestoreBatdiepAfterPayoutFailure(
        db,
        uid,
        user.linh_thach,
        reward.ltGained,
        ltRes,
      );
      if (safeToRestore) {
        await restoreBatdiepStateSafe(
          db,
          uid,
          { isNew, prevRow, committedUpdatedAt: casRes.payload.updated_at },
          'catch',
        );
      } else {
        console.error(
          '[BatDiep] CRITICAL ambiguous payout timeout/error after CAS commit — NOT restoring turns to prevent double-mint:',
          uid,
          reward.ltGained,
          ltRes?.error || 'UNKNOWN',
        );
      }
      const safeCode = normalizeLedgerSettlementError(ltRes, uid, 'catch');
      return buildDiscordResult({
        success: false,
        status: 500,
        error: safeCode,
        title: `${uiEm('ui_warn')} LỖI KẾT TOÁN LINH THẠCH`,
        description: safeToRestore
          ? '• Không thể cộng Linh Thạch lúc này. Lượt bắt điệp của bạn vẫn được giữ nguyên.'
          : '• Kết nối cộng Linh Thạch bị gián đoạn sau khi chốt lượt. Vui lòng kiểm tra số dư trước khi tiếp tục.',
        color: '#ef4444',
      });
    }

    const newBalance = Number.isFinite(ltRes.newBalance) ? ltRes.newBalance : (user.linh_thach + reward.ltGained);
    const actionMeta = BATDIEP_ACTION_BY_ID[actionId];
    const turnsRemaining = Math.max(0, BATDIEP_DAILY_TURNS - nextState.turns_used_today);
    const nextMultInfo = computeBatdiepInternalMultiplier({
      netTier: nextState.net_tier,
      codexCount: nextState.codex_unlocked.length,
      playerLevel: user.level,
      petLevel: user.petLevel,
    });
    const chimeStatus = computeChimeSlotsStatus(nextState, nowMs, nextMultInfo.multiplier);
    const ltEm = em('su_linhthach', '[LT]');

    const lines = [
      `• ${v30Em(season.emoji_key)} **Nhịp Cánh (${season.short_name}):** **${activeRhythm.name}** -> **${actionMeta.name}** *(**${reward.resonance.label}** • **${reward.resonance.multiplier.toFixed(2)}x**)*`,
      `• ${tierEmoji(reward.rarityKey)} **Linh Điệp Gặp Gỡ:** **« ${reward.butterfly.name} »** *(${reward.rarityLabel} • Chiết Linh Mật & thả về vườn hoa)*${reward.isNewDiscovery ? ` ${uiEm('ui_sparkle')} **MỚI (+${reward.discoveryBonusPhanTien} Phấn Tiên)!**` : ''}`,
      `• ${v30Em('bd_linh_mat')} **Thu Hoạch Linh Mật:** **+${reward.ltGained.toLocaleString('vi-VN')}** ${ltEm} & **+${reward.phanTienGained} Phấn Tiên** ${v30Em('bd_phan_tien')}`,
      `\u00A0\u00A0↳ Hệ số nội bộ: **${reward.internalMultiplier.toFixed(3)}x** *(Số dư: **${newBalance.toLocaleString('vi-VN')}** ${ltEm} • Phấn Tiên: **${nextState.phan_tien.toLocaleString('vi-VN')}**)*`,
      `• ${v30Em('bd_vot_to_tien')} **Nhịp Cánh Tiếp Theo:** **${nextRhythm.name}** *(Còn **${turnsRemaining}/${BATDIEP_DAILY_TURNS}** lượt • Điệp Phổ **${nextState.codex_unlocked.length}/40**)*`,
    ];

    return buildDiscordResult({
      success: true,
      status: 200,
      title: `${v30Em(season.emoji_key)} CHIẾT LINH MẬT THÀNH CÔNG — ${reward.butterfly.name.toUpperCase()}`,
      description: lines.join('\n'),
      color: reward.resonance.quality === 'optimal' ? '#10b981' : (reward.resonance.quality === 'neutral' ? '#ec4899' : '#f59e0b'),
      footer: `Còn ${turnsRemaining}/${BATDIEP_DAILY_TURNS} lượt • ${season.short_name} • Hệ số ${reward.internalMultiplier.toFixed(3)}x`,
      components: buildBatdiepComponents(nextState, chimeStatus),
      extra: {
        user_id: uid,
        day_key: todayKey,
        season,
        rhythm: activeRhythm,
        action: actionMeta,
        resonance: reward.resonance,
        butterfly: reward.butterfly,
        is_new_discovery: reward.isNewDiscovery,
        lt_gained: reward.ltGained,
        phan_tien_gained: reward.phanTienGained,
        linh_thach: newBalance,
        internal_multiplier: reward.internalMultiplier,
        next_rhythm: nextRhythm,
        state: {
          ...nextState,
          turns_remaining: turnsRemaining,
          codex_count: nextState.codex_unlocked.length,
        },
      },
    });
  });
}

export async function claimBatdiepChime(userId, opts = {}) {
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
      description: '• Cơ sở dữ liệu chưa sẵn sàng cho Chuông Gió.',
      color: '#ef4444',
    });
  }

  const now = toValidNowDate(opts.now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const todayKey = getVnDateKey(now);
  const rng = resolveRng(opts);
  const rawSlot = String(opts.slot ?? 'all').trim().toLowerCase();
  const targetSlots = rawSlot === '1' ? [1] : (rawSlot === '2' ? [2] : [1, 2]);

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

    const { state, isNew, prevUpdatedAt, prevRow } = await fetchBatdiepState(db, uid, todayKey, nowIso, rng);
    const multInfo = computeBatdiepInternalMultiplier({
      netTier: state.net_tier,
      codexCount: state.codex_unlocked.length,
      playerLevel: user.level,
      petLevel: user.petLevel,
    });
    const chimeStatus = computeChimeSlotsStatus(state, nowMs, multInfo.multiplier);
    const readySelected = chimeStatus.slots.filter((s) => targetSlots.includes(s.slot) && s.ready);

    if (readySelected.length === 0) {
      const waitMs = Math.min(
        ...chimeStatus.slots.filter((s) => targetSlots.includes(s.slot)).map((s) => s.remainingToMinMs),
      );
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'CHIME_NOT_READY',
        title: `${uiEm('ui_clock_timer')} CHUÔNG GIÓ CHƯA ĐỦ 1 GIỜ TỤ MẬT`,
        description: [
          '• Các ô Chuông Gió được chọn chưa tích đủ mốc tối thiểu **1 giờ** linh mật.',
          `\u00A0\u00A0↳ Vui lòng đợi thêm **${formatDurationShortVi(waitMs)}** *(mỗi Chuông tích tối đa 6 giờ)*.`,
        ].join('\n'),
        color: '#f59e0b',
        extra: {
          user_id: uid,
          remaining_ms: waitMs,
        },
      });
    }

    const chimeReward = resolveBatdiepChimeReward({
      elapsedHoursList: readySelected.map((s) => s.hoursCapped),
      netTier: state.net_tier,
      codexCount: state.codex_unlocked.length,
      playerLevel: user.level,
      petLevel: user.petLevel,
    });

    // Write-Ahead Optimistic CAS: commit chime reset BEFORE crediting LT (zero double-mint on conflict!)
    const claimedSlotNums = readySelected.map((s) => s.slot);
    const nextState = {
      ...state,
      phan_tien: state.phan_tien + chimeReward.phanTienGained,
      chime_1_started_at: claimedSlotNums.includes(1) ? nowIso : state.chime_1_started_at,
      chime_2_started_at: claimedSlotNums.includes(2) ? nowIso : state.chime_2_started_at,
      chime_claims_today: state.chime_claims_today + claimedSlotNums.length,
      lifetime_lt: state.lifetime_lt + chimeReward.ltGained,
      updated_at: nowIso,
    };

    const casRes = await commitBatdiepStateCas(db, nextState, { isNew, prevUpdatedAt, nowIso });
    if (casRes.conflict) {
      return buildConcurrentConflictResult();
    }
    nextState.updated_at = casRes.payload.updated_at;

    let ltRes;
    try {
      ltRes = await adjustUserLinhThachAtomic(uid, chimeReward.ltGained, {
        client: db,
        reason: 'batdiep_reward',
      });
    } catch (ltErr) {
      ltRes = { ok: false, error: ltErr?.message || 'LT_SETTLEMENT_FAILED' };
    }
    if (!ltRes?.ok) {
      const safeToRestore = await shouldRestoreBatdiepAfterPayoutFailure(
        db,
        uid,
        user.linh_thach,
        chimeReward.ltGained,
        ltRes,
      );
      if (safeToRestore) {
        await restoreBatdiepStateSafe(
          db,
          uid,
          { isNew, prevRow, committedUpdatedAt: casRes.payload.updated_at },
          'claimChime',
        );
      } else {
        console.error(
          '[BatDiep] CRITICAL ambiguous chime payout timeout/error after CAS commit — NOT restoring chime to prevent double-mint:',
          uid,
          chimeReward.ltGained,
          ltRes?.error || 'UNKNOWN',
        );
      }
      const safeCode = normalizeLedgerSettlementError(ltRes, uid, 'claimChime');
      return buildDiscordResult({
        success: false,
        status: 500,
        error: safeCode,
        title: `${uiEm('ui_warn')} LỖI KẾT TOÁN LINH THẠCH`,
        description: safeToRestore
          ? '• Không thể cộng Linh Thạch từ Chuông Gió lúc này. Linh mật vẫn còn nguyên trong chuông.'
          : '• Kết nối cộng Linh Thạch bị gián đoạn sau khi thu Chuông Gió. Vui lòng kiểm tra số dư trước khi tiếp tục.',
        color: '#ef4444',
      });
    }

    const newBalance = Number.isFinite(ltRes.newBalance) ? ltRes.newBalance : (user.linh_thach + chimeReward.ltGained);
    const nextChimeStatus = computeChimeSlotsStatus(nextState, nowMs, multInfo.multiplier);
    const ltEm = em('su_linhthach', '[LT]');

    const lines = [
      `• ${v30Em('bd_chuong_gio')} Đã thu hoạch **${claimedSlotNums.length} Chuông Gió** *(Ô ${claimedSlotNums.join(' & ')} • Tổng **${chimeReward.totalHoursClaimed} giờ** linh mật)*!`,
      `\u00A0\u00A0↳ Nhận **+${chimeReward.ltGained.toLocaleString('vi-VN')}** ${ltEm} & **+${chimeReward.phanTienGained} Phấn Tiên** ${v30Em('bd_phan_tien')}`,
      `• ${v30Em('bd_linh_mat')} **Hệ Số Nội Bộ:** **${chimeReward.internalMultiplier.toFixed(3)}x** *(Số dư: **${newBalance.toLocaleString('vi-VN')}** ${ltEm} • Phấn Tiên: **${nextState.phan_tien.toLocaleString('vi-VN')}**)*`,
    ];

    return buildDiscordResult({
      success: true,
      status: 200,
      title: `${v30Em('bd_chuong_gio')} THU CHUÔNG GIÓ DẪN ĐIỆP THÀNH CÔNG`,
      description: lines.join('\n'),
      color: '#10b981',
      components: buildBatdiepComponents(nextState, nextChimeStatus),
      extra: {
        user_id: uid,
        day_key: todayKey,
        chimes_claimed: claimedSlotNums,
        total_hours_claimed: chimeReward.totalHoursClaimed,
        lt_gained: chimeReward.ltGained,
        phan_tien_gained: chimeReward.phanTienGained,
        linh_thach: newBalance,
        internal_multiplier: chimeReward.internalMultiplier,
        state: nextState,
      },
    });
  });
}

export async function upgradeBatdiepNet(userId, opts = {}) {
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
      description: '• Cơ sở dữ liệu chưa sẵn sàng để nâng cấp Vợt Tơ Tiên.',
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

    const { state, isNew, prevUpdatedAt } = await fetchBatdiepState(db, uid, todayKey, nowIso, rng);
    const nextTier = BATDIEP_NET_BY_TIER[state.net_tier + 1] || null;
    if (!nextTier) {
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'MAX_NET_TIER',
        title: `${uiEm('ui_check')} VỢT TƠ TIÊN ĐÃ ĐẠT BẬC TỐI ĐA (5/5)`,
        description: `• **${BATDIEP_NET_BY_TIER[5].name}** đã đạt đỉnh cao tối đa — giữ nguyên toàn bộ Phấn Tiên dư!`,
        color: '#f59e0b',
        extra: { user_id: uid, net_tier: state.net_tier, cost_lt: 0 },
      });
    }

    if (state.phan_tien < nextTier.cost_phan_tien) {
      return buildDiscordResult({
        success: false,
        status: 400,
        error: 'INSUFFICIENT_PHAN_TIEN',
        title: `${uiEm('ui_cross')} CHƯA ĐỦ PHẤN TIÊN ĐỂ NÂNG VỢT`,
        description: [
          `• Cần **${nextTier.cost_phan_tien.toLocaleString('vi-VN')} Phấn Tiên** ${v30Em('bd_phan_tien')} để dệt **${nextTier.name}** *(Bậc ${nextTier.tier}/5)*.`,
          `\u00A0\u00A0↳ Hiện có: **${state.phan_tien.toLocaleString('vi-VN')} Phấn Tiên** *(Nâng cấp hoàn toàn **0 LT**, chỉ tốn Phấn Tiên)*.`,
        ].join('\n'),
        color: '#ef4444',
        extra: {
          user_id: uid,
          current_phan_tien: state.phan_tien,
          required_phan_tien: nextTier.cost_phan_tien,
          cost_lt: 0,
        },
      });
    }

    // Strictly consumes ONLY Phấn Tiên (0 LT touched!) via Optimistic CAS
    const nextState = {
      ...state,
      net_tier: nextTier.tier,
      phan_tien: state.phan_tien - nextTier.cost_phan_tien,
      updated_at: nowIso,
    };
    const casRes = await commitBatdiepStateCas(db, nextState, { isNew, prevUpdatedAt, nowIso });
    if (casRes.conflict) {
      return buildConcurrentConflictResult();
    }
    nextState.updated_at = casRes.payload.updated_at;

    const nextMultInfo = computeBatdiepInternalMultiplier({
      netTier: nextState.net_tier,
      codexCount: nextState.codex_unlocked.length,
      playerLevel: user.level,
      petLevel: user.petLevel,
    });
    const chimeStatus = computeChimeSlotsStatus(nextState, nowMs, nextMultInfo.multiplier);

    const lines = [
      `• ${v30Em('bd_vot_to_tien')} Đã dệt thành công **${nextTier.name}** *(Bậc **${nextTier.tier}/5**)*!`,
      `\u00A0\u00A0↳ Chi phí: **-${nextTier.cost_phan_tien.toLocaleString('vi-VN')} Phấn Tiên** • **0 LT** *(Còn **${nextState.phan_tien.toLocaleString('vi-VN')}** Phấn Tiên)*`,
      `• ${em('su_sparkle', '*')} **Hiệu Lực Mới:** Hệ số nội bộ đạt **${nextMultInfo.multiplier.toFixed(3)}x** *(+${nextTier.phan_tien_bonus} Phấn Tiên mỗi lượt bắt điệp)*.`,
    ];

    return buildDiscordResult({
      success: true,
      status: 200,
      title: `${v30Em('bd_vot_to_tien')} NÂNG CẤP VỢT TƠ TIÊN THÀNH CÔNG`,
      description: lines.join('\n'),
      color: '#10b981',
      components: buildBatdiepComponents(nextState, chimeStatus),
      extra: {
        user_id: uid,
        new_tier: nextTier.tier,
        net: nextTier,
        cost_phan_tien: nextTier.cost_phan_tien,
        cost_lt: 0,
        phan_tien_remaining: nextState.phan_tien,
        internal_multiplier: nextMultInfo.multiplier,
        state: nextState,
      },
    });
  });
}
