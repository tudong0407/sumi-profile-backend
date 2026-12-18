/**
 * src/services/activePveDecayService.js
 * SuMi Ver 3.1 — Shared Active PvE Soft-Decay Engine
 *
 * Core Invariants:
 *  - Tier 1: fights   1..20  -> 100% (1.00)
 *  - Tier 2: fights  21..50  ->  60% (0.60)
 *  - Tier 3: fights  51..100 ->  30% (0.30)
 *  - Tier 4: fights 101+     ->  15% (0.15) permanent floor (ZERO hard daily lockout)
 *  - 0% external Role %LT bonus across ALL 4 tiers
 *  - Reset at 00:00 UTC+7 (VN date key YYYY-MM-DD)
 *  - Atomic daily counter increment (PostgreSQL RPC ON CONFLICT DO UPDATE + CAS fallback)
 */

import { supabase as _supabase } from '../config/supabase.js';
import { RUNTIME_CONFIG_SCHEMA, getRuntimeConfig } from './runtimeConfigService.js';

export const ACTIVE_PVE_EXTERNAL_ROLE_LT_FACTOR = 0;
export const ACTIVE_PVE_VN_OFFSET_MS = 7 * 60 * 60 * 1000;

export const DEFAULT_DECAY_TIERS = Object.freeze([
  Object.freeze({ tier: 1, minFight: 1, maxFight: 20, mult: 1.0, label: 'Tươi Mới (100%)' }),
  Object.freeze({ tier: 2, minFight: 21, maxFight: 50, mult: 0.6, label: 'Ổn Định (60%)' }),
  Object.freeze({ tier: 3, minFight: 51, maxFight: 100, mult: 0.3, label: 'Hao Mòn (30%)' }),
  Object.freeze({ tier: 4, minFight: 101, maxFight: Number.POSITIVE_INFINITY, mult: 0.15, label: 'Sàn Vĩnh Viễn (15%)' }),
]);

let supabase = _supabase;
let mockExplicitlySet = false;
const fallbackSerialQueues = new Map();
const warnedMissingRpcs = new Set();

export function __setSupabaseMockForDecay(mockClient) {
  if (mockClient === undefined) {
    supabase = _supabase;
    mockExplicitlySet = false;
  } else {
    supabase = mockClient;
    mockExplicitlySet = true;
  }
}

export function __resetDecayTestStore() {
  supabase = _supabase;
  mockExplicitlySet = false;
  fallbackSerialQueues.clear();
  warnedMissingRpcs.clear();
}

function getDb(opts = {}) {
  if (mockExplicitlySet) {
    if (opts?.supabase && opts.supabase !== _supabase) return opts.supabase;
    return supabase;
  }
  if (opts && opts.supabase !== undefined) return opts.supabase;
  return supabase;
}

function toTimestampMs(nowMs) {
  if (nowMs instanceof Date) {
    const t = nowMs.getTime();
    return Number.isFinite(t) ? t : Date.now();
  }
  if (nowMs === undefined || nowMs === null) return Date.now();
  const n = Number(nowMs);
  return Number.isFinite(n) ? n : Date.now();
}

/**
 * Returns Vietnam local date key ('YYYY-MM-DD') in UTC+7.
 * @param {number|Date} [nowMs]
 * @returns {string}
 */
export function getVnDateKey(nowMs = Date.now()) {
  const vnDate = new Date(toTimestampMs(nowMs) + ACTIVE_PVE_VN_OFFSET_MS);
  return vnDate.toISOString().slice(0, 10);
}

/**
 * Returns ISO-8601 week key ('YYYY-Www') anchored in Vietnam UTC+7 (Monday 00:00 VN reset).
 * @param {number|Date} [nowMs]
 * @returns {string}
 */
export function getVnWeekKey(nowMs = Date.now()) {
  const vn = new Date(toTimestampMs(nowMs) + ACTIVE_PVE_VN_OFFSET_MS);
  const utcDayDate = new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate()));
  const dayNum = utcDayDate.getUTCDay() || 7; // Mon=1 .. Sun=7
  utcDayDate.setUTCDate(utcDayDate.getUTCDate() + 4 - dayNum); // Nearest Thursday
  const yearStart = new Date(Date.UTC(utcDayDate.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((utcDayDate - yearStart) / 86400000) + 1) / 7);
  return `${utcDayDate.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function readRuntimeSanthuDecayCfg() {
  if (!RUNTIME_CONFIG_SCHEMA || !RUNTIME_CONFIG_SCHEMA.santhu) return null;
  try {
    return getRuntimeConfig('santhu');
  } catch {
    return null;
  }
}

export function resolveDecayMults(cfg = null) {
  const source = cfg && typeof cfg === 'object' ? cfg : readRuntimeSanthuDecayCfg();
  const rawMults = Array.isArray(source?.decayMults) ? source.decayMults : null;
  if (rawMults && rawMults.length === 4) {
    const parsed = rawMults.map((v, i) => {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 && n <= 2 ? n : DEFAULT_DECAY_TIERS[i].mult;
    });
    return parsed;
  }
  return [1.0, 0.6, 0.3, 0.15];
}

/**
 * Computes Soft-Decay multiplier and tier info for a 1-based daily fight index.
 * @param {number} fightIndex1Based
 * @param {object} [cfg]
 * @returns {{ tier: 1|2|3|4, mult: number, remainingInTier: number }}
 */
export function computeDecayMultiplier(fightIndex1Based, cfg = null) {
  const idx = Math.max(1, Math.floor(Number(fightIndex1Based) || 1));
  const [m1, m2, m3, m4] = resolveDecayMults(cfg);
  const t1Max = Math.max(1, Math.floor(Number(cfg?.tier1MaxFights ?? 20) || 20));
  const t2Max = Math.max(t1Max + 1, Math.floor(Number(cfg?.tier2MaxFights ?? 50) || 50));
  const t3Max = Math.max(t2Max + 1, Math.floor(Number(cfg?.tier3MaxFights ?? 100) || 100));

  if (idx <= t1Max) {
    return { tier: 1, mult: m1, remainingInTier: t1Max - idx };
  }
  if (idx <= t2Max) {
    return { tier: 2, mult: m2, remainingInTier: t2Max - idx };
  }
  if (idx <= t3Max) {
    return { tier: 3, mult: m3, remainingInTier: t3Max - idx };
  }
  return { tier: 4, mult: m4, remainingInTier: Number.POSITIVE_INFINITY };
}

/**
 * Applies Soft-Decay multiplier to base LT payout.
 * Strictly enforces 0% external Role %LT bonus across ALL 4 tiers.
 * @param {number} baseLt
 * @param {number} fightIndex1Based
 * @param {{ externalRoleLtPct?: number, cfg?: object }} [opts]
 * @returns {number}
 */
export function applySoftDecayLt(baseLt, fightIndex1Based, opts = {}) {
  const safeBase = Math.max(0, Number(baseLt) || 0);
  const { mult } = computeDecayMultiplier(fightIndex1Based, opts?.cfg || null);
  // External Role %LT is intentionally ignored (ACTIVE_PVE_EXTERNAL_ROLE_LT_FACTOR === 0)
  return Math.max(0, Math.round(safeBase * mult));
}

function isMissingRpcError(error) {
  if (!error) return false;
  const code = String(error.code || '').trim().toUpperCase();
  if (code === 'PGRST202' || code === '42883') return true;
  const msg = `${error.message || ''} ${error.details || ''} ${error.hint || ''}`;
  return /could not find the function|unknown mock rpc/i.test(msg);
}

function isUniqueConflictError(error) {
  if (!error) return false;
  if (String(error.code || '').trim() === '23505') return true;
  return /duplicate key|unique constraint|23505/i.test(String(error.message || ''));
}

async function runFallbackSerial(key, fn) {
  const prev = fallbackSerialQueues.get(key) || Promise.resolve();
  const next = prev.then(fn, fn);
  const tracked = next.finally(() => {
    if (fallbackSerialQueues.get(key) === tracked) {
      fallbackSerialQueues.delete(key);
    }
  });
  fallbackSerialQueues.set(key, tracked);
  return next;
}

/**
 * Reads the current daily fight count without mutating state.
 * @param {string} userId
 * @param {string} modeKey
 * @param {{ nowMs?: number|Date, supabase?: any }} [opts]
 * @returns {Promise<number>}
 */
export async function getActivePveDailyCount(userId, modeKey, opts = {}) {
  const cleanUid = String(userId || '').trim();
  const cleanMode = String(modeKey || 'santhu').trim().toLowerCase() || 'santhu';
  if (!cleanUid) return 0;

  const dateKey = getVnDateKey(opts.nowMs);
  const db = getDb(opts);
  if (!db) return 0;

  const { data, error } = await db
    .from('user_active_pve_daily')
    .select('fights_today')
    .eq('user_id', cleanUid)
    .eq('mode_key', cleanMode)
    .eq('vn_date', dateKey)
    .maybeSingle();

  if (error || !data) return 0;
  return Math.max(0, Math.floor(Number(data.fights_today || 0)));
}

/**
 * Atomically increments the user's daily active PvE fight counter for (userId, modeKey, vnDate)
 * and returns the 1-based fightIndex plus exact Soft-Decay tier/multiplier.
 *
 * Concurrency guarantee (Review Focus #1):
 *  - Primary: PostgreSQL `rpc_consume_active_pve_fight` executing atomic
 *    `INSERT ... ON CONFLICT (user_id, mode_key, vn_date) DO UPDATE SET fights_today = fights_today + 1 RETURNING fights_today`.
 *  - Fallback (mock/unmigrated DB): In-process queue + optimistic CAS retry loop on `fights_today`.
 *  - VN midnight boundary: `vn_date` is part of the composite PK, so `23:59:59` and `00:00:00` UTC+7
 *    hit disjoint rows and can never race on a shared reset flag.
 *
 * @param {string} userId
 * @param {string} modeKey
 * @param {{ nowMs?: number|Date, supabase?: any, cfg?: object }} [opts]
 * @returns {Promise<{ fightIndex: number, tier: 1|2|3|4, mult: number, remainingInTier: number, dateKey: string }>}
 */
export async function consumeActivePveFightAtomic(userId, modeKey = 'santhu', opts = {}) {
  const cleanUid = String(userId || '').trim();
  const cleanMode = String(modeKey || 'santhu').trim().toLowerCase() || 'santhu';
  if (!cleanUid) {
    throw new Error('INVALID_USER_ID');
  }

  const dateKey = getVnDateKey(opts.nowMs);
  const db = getDb(opts);
  if (!db) {
    throw new Error('DB_UNAVAILABLE');
  }

  // Primary atomic SQL RPC path (safe across TUF/Legacy/Supabase concurrent nodes)
  if (typeof db.rpc === 'function') {
    const { data, error } = await db.rpc('rpc_consume_active_pve_fight', {
      p_user_id: cleanUid,
      p_mode_key: cleanMode,
      p_vn_date: dateKey,
    });
    if (!error) {
      const row = Array.isArray(data) ? data[0] : data;
      const fightIndex = Math.max(1, Math.floor(Number(row?.fights_today ?? row ?? 1)));
      const decay = computeDecayMultiplier(fightIndex, opts?.cfg || null);
      return { fightIndex, ...decay, dateKey };
    }
    if (!isMissingRpcError(error)) {
      throw new Error(error.message || 'RPC_CONSUME_ACTIVE_PVE_FIGHT_FAILED');
    }
    if (!warnedMissingRpcs.has('rpc_consume_active_pve_fight')) {
      warnedMissingRpcs.add('rpc_consume_active_pve_fight');
      console.warn('[activePveDecayService] Missing RPC rpc_consume_active_pve_fight; using CAS fallback.');
    }
  }

  // Fallback atomic CAS path (serialized per key + optimistic compare-and-swap on fights_today)
  const serialKey = `${cleanUid}:${cleanMode}:${dateKey}`;
  return runFallbackSerial(serialKey, async () => {
    const MAX_ATTEMPTS = 8;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      const { data: existing, error: readErr } = await db
        .from('user_active_pve_daily')
        .select('fights_today')
        .eq('user_id', cleanUid)
        .eq('mode_key', cleanMode)
        .eq('vn_date', dateKey)
        .maybeSingle();

      if (readErr) {
        throw new Error(readErr.message || 'ACTIVE_PVE_READ_ERROR');
      }

      if (!existing) {
        const { data: inserted, error: insErr } = await db
          .from('user_active_pve_daily')
          .insert({
            user_id: cleanUid,
            mode_key: cleanMode,
            vn_date: dateKey,
            fights_today: 1,
            updated_at: new Date().toISOString(),
          })
          .select('fights_today')
          .maybeSingle();

        if (!insErr && inserted) {
          const fightIndex = Math.max(1, Math.floor(Number(inserted.fights_today || 1)));
          const decay = computeDecayMultiplier(fightIndex, opts?.cfg || null);
          return { fightIndex, ...decay, dateKey };
        }
        if (isUniqueConflictError(insErr)) {
          continue; // Another caller created the row concurrently — retry via CAS update
        }
        throw new Error(insErr?.message || 'ACTIVE_PVE_INSERT_ERROR');
      }

      const cur = Math.max(0, Math.floor(Number(existing.fights_today || 0)));
      const next = cur + 1;
      const { data: updated, error: updErr } = await db
        .from('user_active_pve_daily')
        .update({
          fights_today: next,
          updated_at: new Date().toISOString(),
        })
        .eq('user_id', cleanUid)
        .eq('mode_key', cleanMode)
        .eq('vn_date', dateKey)
        .eq('fights_today', cur)
        .select('fights_today');

      if (updErr) {
        throw new Error(updErr.message || 'ACTIVE_PVE_UPDATE_ERROR');
      }
      if (Array.isArray(updated) && updated.length > 0) {
        const fightIndex = Math.max(1, Math.floor(Number(updated[0].fights_today || next)));
        const decay = computeDecayMultiplier(fightIndex, opts?.cfg || null);
        return { fightIndex, ...decay, dateKey };
      }
      // CAS miss -> retry
    }
    throw new Error('ACTIVE_PVE_CAS_CONFLICT');
  });
}
