/**
 * src/services/antiCloneService.js
 * SuMi Ver 2.7 — 4-Layer Anti-Clone Security Radar & /tangqua Freeze Engine:
 * - Pure Discord Snowflake age extraction (`DISCORD_EPOCH = 1420070400000n`) with strict input guard.
 * - 4-rule clone cluster risk scorer:
 *   1. Sync bursts: same-window < 15s /daily or /tangqua across >= 2 distinct days (+30 pts)
 *   2. One-way drain: >= 60% of sender's earned/gifted LT funneled to 1 recipient (+30 pts)
 *   3. 48h relay triangle: A -> B -> C within 48h (+25 pts)
 *   4. Sync /bet wagers within < 60s between linked accounts (+20 pts)
 * - Auto-freezes `/tangqua` ONLY (`is_frozen = true`, `status = 'frozen'`) when `risk_score >= 70`.
 * - NEVER auto-bans! Fuyumi (`757091869183311872`) is strictly exempt.
 * - Pre-DDL safe: gracefully ignores missing `anti_clone_flags` table on unmigrated nodes.
 */

import crypto from 'node:crypto';
import { supabase as _supabase } from '../config/supabase.js';
import { FUYUMI_USER_ID } from '../data/catalog.js';
import { sanitizeUserId } from './profileService.js';
import { em, uiEm } from '../config/emojiHelper.js';

let supabase = _supabase;
let memFlagsStore = null;

export const DISCORD_EPOCH = 1420070400000n;
export const FUYUMI_EXEMPT_USER_ID = String(FUYUMI_USER_ID || '757091869183311872');
export const ANTI_CLONE_FREEZE_THRESHOLD = 70;
export const ANTI_CLONE_SYNC_BURST_WINDOW_MS = 15_000;
export const ANTI_CLONE_SYNC_BURST_MIN_DAYS = 2;
export const ANTI_CLONE_DRAIN_MIN_RATIO = 0.60;
export const ANTI_CLONE_DRAIN_MIN_LT = 500;
export const ANTI_CLONE_RELAY_TRIANGLE_WINDOW_MS = 48 * 3600_000;
export const ANTI_CLONE_SYNC_BET_WINDOW_MS = 60_000;

export const ANTI_CLONE_RULE_WEIGHTS = Object.freeze({
  SYNC_BURST_2_DAYS: 30,
  ONE_WAY_DRAIN_60PCT: 30,
  RELAY_TRIANGLE_48H: 25,
  SYNC_BET_WAGERS_60S: 20,
});

export function __setSupabaseMockForAntiClone(mockClient) {
  supabase = mockClient === undefined ? _supabase : mockClient;
}

export function __resetAntiCloneTestStore(seedFlags = null) {
  if (seedFlags === null) {
    memFlagsStore = null;
    supabase = _supabase;
    return;
  }
  supabase = null;
  memFlagsStore = new Map();
  const list = Array.isArray(seedFlags) ? seedFlags : Object.values(seedFlags || {});
  for (const row of list) {
    if (!row || !row.cluster_key) continue;
    memFlagsStore.set(String(row.cluster_key), {
      cluster_key: String(row.cluster_key),
      anchor_user_id: String(row.anchor_user_id || ''),
      member_user_ids: Array.isArray(row.member_user_ids) ? row.member_user_ids.map(String) : [],
      risk_score: Math.max(0, Math.floor(Number(row.risk_score || 0))),
      reasons: Array.isArray(row.reasons) ? [...row.reasons] : [],
      status: String(row.status || (row.is_frozen ? 'frozen' : 'flagged')),
      is_frozen: Boolean(row.is_frozen),
      details: row.details && typeof row.details === 'object' ? { ...row.details } : {},
      created_at: row.created_at || new Date().toISOString(),
      updated_at: row.updated_at || new Date().toISOString(),
      resolved_at: row.resolved_at || null,
      resolved_by: row.resolved_by || null,
    });
  }
}

export function __getAntiCloneTestStore() {
  return memFlagsStore ? [...memFlagsStore.values()] : [];
}

function isMissingTableError(err) {
  if (!err) return false;
  const code = String(err.code || '').trim().toUpperCase();
  if (code === '42P01' || code === 'PGRST205') return true;
  const msg = String(err.message || err || '');
  return /relation .* does not exist|could not find the table .* in the schema cache|no such table|table .* does not exist/i.test(msg);
}

function getVnDateKeyFromMs(ms) {
  return new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);
}

function parseTsMs(raw) {
  if (raw instanceof Date) {
    const t = raw.getTime();
    return Number.isFinite(t) ? t : null;
  }
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const t = Date.parse(raw.trim());
    return Number.isFinite(t) ? t : null;
  }
  return null;
}

/**
 * Extracts UTC creation timestamp (ms) from a Discord Snowflake ID.
 * Strictly guards invalid / non-numeric IDs — returns null if unsafe.
 */
export function getDiscordSnowflakeCreatedAtMs(userId) {
  const clean = sanitizeUserId(userId);
  if (!clean || !/^\d{17,22}$/.test(clean)) return null;
  try {
    const idBig = BigInt(clean);
    if (idBig <= 0n) return null;
    const ms = Number((idBig >> 22n) + DISCORD_EPOCH);
    if (!Number.isFinite(ms) || ms < Number(DISCORD_EPOCH)) return null;
    return ms;
  } catch {
    return null;
  }
}

/**
 * Computes age in days of a Discord Snowflake account relative to `now`.
 * Returns null if `userId` is not a valid Discord Snowflake.
 */
export function getDiscordSnowflakeAgeDays(userId, now = new Date()) {
  const createdMs = getDiscordSnowflakeCreatedAtMs(userId);
  if (createdMs === null) return null;
  const nowMs = parseTsMs(now) ?? Date.now();
  return (nowMs - createdMs) / 86_400_000;
}

export function isFuyumiExempt(userId) {
  const clean = sanitizeUserId(userId);
  return Boolean(clean && clean === FUYUMI_EXEMPT_USER_ID);
}

function makePairKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function buildClusterKey(sortedMembers, anchorId) {
  if (sortedMembers.length <= 4) {
    return `ac:${sortedMembers.join('_')}`;
  }
  const digest = crypto.createHash('sha256').update(sortedMembers.join(',')).digest('hex').slice(0, 12);
  return `ac:${anchorId}_${digest}`;
}

/**
 * Pure 4-rule clone cluster evaluator.
 * Input datasets:
 *  - giftLogs: [{ sender_id, receiver_id, gift_type, amount, gift_date, created_at }]
 *  - dailyEvents: [{ user_id, timestamp | created_at | last_daily, day_key }]
 *  - betWagers: [{ user_id, round_id, side, amount, created_at }]
 *  - usersById: Map or plain object keyed by user_id -> { level, linh_thach, earned_lt, total_earned_lt, last_daily }
 */
export function evaluateCloneClusters({
  giftLogs = [],
  dailyEvents = [],
  betWagers = [],
  usersById = {},
  minDrainLt = ANTI_CLONE_DRAIN_MIN_LT,
  now = new Date(),
} = {}) {
  const userMap = new Map();
  if (usersById instanceof Map) {
    for (const [k, v] of usersById.entries()) {
      const uid = sanitizeUserId(k);
      if (uid) userMap.set(uid, v || {});
    }
  } else if (usersById && typeof usersById === 'object') {
    for (const [k, v] of Object.entries(usersById)) {
      const uid = sanitizeUserId(k);
      if (uid) userMap.set(uid, v || {});
    }
  }

  const normalizedGifts = [];
  for (const g of (Array.isArray(giftLogs) ? giftLogs : [])) {
    const sender = sanitizeUserId(g?.sender_id);
    const receiver = sanitizeUserId(g?.receiver_id);
    if (!sender || !receiver || sender === receiver) continue;
    if (isFuyumiExempt(sender) || isFuyumiExempt(receiver)) continue;
    const ts = parseTsMs(g?.created_at ?? g?.timestamp)
      ?? (typeof g?.gift_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(g.gift_date)
        ? Date.parse(`${g.gift_date}T05:00:00.000Z`)
        : null);
    const dayKey = (typeof g?.gift_date === 'string' && g.gift_date.trim())
      ? g.gift_date.trim()
      : (ts !== null ? getVnDateKeyFromMs(ts) : null);
    normalizedGifts.push({
      sender_id: sender,
      receiver_id: receiver,
      gift_type: String(g?.gift_type || 'linh_thach').trim().toLowerCase(),
      amount: Math.max(0, Number(g?.amount || 0)),
      gift_date: dayKey,
      ts,
    });
  }

  const normalizedDaily = [];
  for (const ev of (Array.isArray(dailyEvents) ? dailyEvents : [])) {
    const uid = sanitizeUserId(ev?.user_id);
    if (!uid || isFuyumiExempt(uid)) continue;
    const ts = parseTsMs(ev?.timestamp ?? ev?.created_at ?? ev?.last_daily);
    if (ts === null) continue;
    const dayKey = (typeof ev?.day_key === 'string' && ev.day_key.trim())
      ? ev.day_key.trim()
      : getVnDateKeyFromMs(ts);
    normalizedDaily.push({ user_id: uid, ts, day_key: dayKey, source: 'daily' });
  }
  // Supplement daily events from usersById.last_daily if not already included
  if (normalizedDaily.length === 0) {
    for (const [uid, u] of userMap.entries()) {
      if (isFuyumiExempt(uid)) continue;
      const ts = parseTsMs(u?.last_daily);
      if (ts === null) continue;
      normalizedDaily.push({ user_id: uid, ts, day_key: getVnDateKeyFromMs(ts), source: 'daily' });
    }
  }

  const normalizedBets = [];
  for (const b of (Array.isArray(betWagers) ? betWagers : [])) {
    const uid = sanitizeUserId(b?.user_id);
    if (!uid || isFuyumiExempt(uid)) continue;
    const ts = parseTsMs(b?.created_at ?? b?.timestamp);
    if (ts === null) continue;
    normalizedBets.push({
      user_id: uid,
      round_id: b?.round_id ?? null,
      side: b?.side ?? null,
      amount: Math.max(0, Number(b?.amount || 0)),
      ts,
    });
  }

  // Union-Find helper
  const parent = new Map();
  const find = (x) => {
    if (!parent.has(x)) parent.set(x, x);
    let root = x;
    while (parent.get(root) !== root) root = parent.get(root);
    let cur = x;
    while (parent.get(cur) !== root) {
      const next = parent.get(cur);
      parent.set(cur, root);
      cur = next;
    }
    return root;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) {
      if (ra < rb) parent.set(rb, ra);
      else parent.set(ra, rb);
    }
  };

  // Track which pairs have gift links (for Rule 4 "linked accounts")
  const giftLinkedPairs = new Set();
  const ltIncomingByUser = new Map();
  const ltOutgoingBySender = new Map();
  const ltPairTotals = new Map(); // `${sender}->${receiver}` -> sum

  for (const g of normalizedGifts) {
    giftLinkedPairs.add(makePairKey(g.sender_id, g.receiver_id));
    if (g.gift_type === 'linh_thach' && g.amount > 0) {
      ltIncomingByUser.set(g.receiver_id, (ltIncomingByUser.get(g.receiver_id) || 0) + g.amount);
      if (!ltOutgoingBySender.has(g.sender_id)) ltOutgoingBySender.set(g.sender_id, new Map());
      const recMap = ltOutgoingBySender.get(g.sender_id);
      recMap.set(g.receiver_id, (recMap.get(g.receiver_id) || 0) + g.amount);
      const dirKey = `${g.sender_id}->${g.receiver_id}`;
      ltPairTotals.set(dirKey, (ltPairTotals.get(dirKey) || 0) + g.amount);
    }
  }

  const ruleHits = []; // { code, points, members: [..], evidence }

  // =========================================================================
  // RULE 1: Sync bursts (< 15s /daily or /tangqua across >= 2 distinct days) (+30 pts)
  // =========================================================================
  const syncPairDays = new Map(); // pairKey -> Set<dayKey>
  const syncPairEvidence = new Map(); // pairKey -> Array

  const recordSyncWindow = (eventsByDay, kindLabel) => {
    for (const [dayKey, list] of eventsByDay.entries()) {
      list.sort((a, b) => a.ts - b.ts);
      for (let i = 0; i < list.length; i += 1) {
        for (let j = i + 1; j < list.length; j += 1) {
          const diff = list[j].ts - list[i].ts;
          if (diff >= ANTI_CLONE_SYNC_BURST_WINDOW_MS) break;
          if (list[i].user_id === list[j].user_id) continue;
          const pk = makePairKey(list[i].user_id, list[j].user_id);
          if (!syncPairDays.has(pk)) syncPairDays.set(pk, new Set());
          syncPairDays.get(pk).add(dayKey);
          if (!syncPairEvidence.has(pk)) syncPairEvidence.set(pk, []);
          if (syncPairEvidence.get(pk).length < 6) {
            syncPairEvidence.get(pk).push({ day: dayKey, kind: kindLabel, delta_ms: diff });
          }
        }
      }
    }
  };

  const dailyByDay = new Map();
  for (const ev of normalizedDaily) {
    if (!dailyByDay.has(ev.day_key)) dailyByDay.set(ev.day_key, []);
    dailyByDay.get(ev.day_key).push(ev);
  }
  recordSyncWindow(dailyByDay, 'daily');

  const tangquaByDay = new Map();
  for (const g of normalizedGifts) {
    if (g.ts === null || !g.gift_date) continue;
    if (!tangquaByDay.has(g.gift_date)) tangquaByDay.set(g.gift_date, []);
    tangquaByDay.get(g.gift_date).push({ user_id: g.sender_id, ts: g.ts, day_key: g.gift_date });
  }
  recordSyncWindow(tangquaByDay, 'tangqua');

  for (const [pk, daysSet] of syncPairDays.entries()) {
    if (daysSet.size >= ANTI_CLONE_SYNC_BURST_MIN_DAYS) {
      const [u1, u2] = pk.split('|');
      union(u1, u2);
      ruleHits.push({
        code: 'SYNC_BURST_2_DAYS',
        points: ANTI_CLONE_RULE_WEIGHTS.SYNC_BURST_2_DAYS,
        members: [u1, u2],
        evidence: {
          pair: [u1, u2],
          distinct_days: daysSet.size,
          samples: syncPairEvidence.get(pk) || [],
        },
      });
    }
  }

  // =========================================================================
  // RULE 2: One-way drain (>= 60% of sender's earned/gifted LT to 1 recipient) (+30 pts)
  // =========================================================================
  for (const [senderId, recMap] of ltOutgoingBySender.entries()) {
    let totalSent = 0;
    let topRecipient = null;
    let topAmount = 0;
    for (const [recId, amt] of recMap.entries()) {
      totalSent += amt;
      if (amt > topAmount) {
        topAmount = amt;
        topRecipient = recId;
      }
    }
    if (!topRecipient || topAmount < minDrainLt) continue;
    const uMeta = userMap.get(senderId);
    const explicitEarned = Number(uMeta?.earned_lt ?? uMeta?.total_earned_lt);
    let denom = totalSent;
    if (Number.isFinite(explicitEarned) && explicitEarned > 0) {
      denom = Math.max(totalSent, explicitEarned);
    } else if (uMeta && Number.isFinite(Number(uMeta.linh_thach))) {
      denom = Math.max(totalSent, totalSent + Math.max(0, Number(uMeta.linh_thach)));
    }
    const drainRatio = denom > 0 ? (topAmount / denom) : 0;
    const reverseSent = ltPairTotals.get(`${topRecipient}->${senderId}`) || 0;
    const isOneWay = reverseSent <= topAmount * 0.15;
    if (drainRatio >= ANTI_CLONE_DRAIN_MIN_RATIO && isOneWay) {
      union(senderId, topRecipient);
      ruleHits.push({
        code: 'ONE_WAY_DRAIN_60PCT',
        points: ANTI_CLONE_RULE_WEIGHTS.ONE_WAY_DRAIN_60PCT,
        members: [senderId, topRecipient],
        evidence: {
          sender_id: senderId,
          receiver_id: topRecipient,
          funneled_lt: topAmount,
          denominator_lt: denom,
          drain_ratio: Number(drainRatio.toFixed(4)),
          reverse_lt: reverseSent,
        },
      });
    }
  }

  // =========================================================================
  // RULE 3: 48h relay triangle (A -> B -> C within 48h) (+25 pts)
  // =========================================================================
  const ltTimedGifts = normalizedGifts
    .filter((g) => g.gift_type === 'linh_thach' && g.amount > 0 && g.ts !== null)
    .sort((a, b) => a.ts - b.ts);
  const incomingByReceiver = new Map();
  for (const g of ltTimedGifts) {
    if (!incomingByReceiver.has(g.receiver_id)) incomingByReceiver.set(g.receiver_id, []);
    incomingByReceiver.get(g.receiver_id).push(g);
  }

  const seenTriangles = new Set();
  for (const legBC of ltTimedGifts) {
    const incomingToB = incomingByReceiver.get(legBC.sender_id);
    if (!incomingToB) continue;
    for (const legAB of incomingToB) {
      const deltaMs = legBC.ts - legAB.ts;
      if (deltaMs < 0) continue;
      if (deltaMs > ANTI_CLONE_RELAY_TRIANGLE_WINDOW_MS) continue;
      const a = legAB.sender_id;
      const b = legAB.receiver_id;
      const c = legBC.receiver_id;
      if (a === b || b === c || a === c) continue;
      const triKey = `${a}->${b}->${c}`;
      if (seenTriangles.has(triKey)) continue;
      seenTriangles.add(triKey);
      union(a, b);
      union(b, c);
      ruleHits.push({
        code: 'RELAY_TRIANGLE_48H',
        points: ANTI_CLONE_RULE_WEIGHTS.RELAY_TRIANGLE_48H,
        members: [a, b, c],
        evidence: {
          path: [a, b, c],
          amount_ab: legAB.amount,
          amount_bc: legBC.amount,
          delay_hours: Number((deltaMs / 3600_000).toFixed(2)),
        },
      });
    }
  }

  // =========================================================================
  // RULE 4: Sync /bet wagers within < 60s between linked accounts (+20 pts)
  // =========================================================================
  const isLinkedPair = (u1, u2) => {
    const pk = makePairKey(u1, u2);
    if (giftLinkedPairs.has(pk)) return true;
    if (parent.has(u1) && parent.has(u2) && find(u1) === find(u2)) return true;
    return false;
  };

  const sortedBets = [...normalizedBets].sort((a, b) => a.ts - b.ts);
  const seenSyncBetPairs = new Set();
  for (let i = 0; i < sortedBets.length; i += 1) {
    for (let j = i + 1; j < sortedBets.length; j += 1) {
      const diff = sortedBets[j].ts - sortedBets[i].ts;
      if (diff >= ANTI_CLONE_SYNC_BET_WINDOW_MS) break;
      const u1 = sortedBets[i].user_id;
      const u2 = sortedBets[j].user_id;
      if (u1 === u2) continue;
      if (!isLinkedPair(u1, u2)) continue;
      const pk = makePairKey(u1, u2);
      if (seenSyncBetPairs.has(pk)) continue;
      seenSyncBetPairs.add(pk);
      union(u1, u2);
      ruleHits.push({
        code: 'SYNC_BET_WAGERS_60S',
        points: ANTI_CLONE_RULE_WEIGHTS.SYNC_BET_WAGERS_60S,
        members: [u1, u2],
        evidence: {
          pair: [u1, u2],
          round_ids: [sortedBets[i].round_id, sortedBets[j].round_id],
          delta_ms: diff,
        },
      });
    }
  }

  // Group all ruleHits by final Union-Find root
  const clusterMap = new Map();
  for (const hit of ruleHits) {
    const root = find(hit.members[0]);
    if (!clusterMap.has(root)) {
      clusterMap.set(root, {
        members: new Set(),
        rulesByCode: new Map(),
      });
    }
    const entry = clusterMap.get(root);
    for (const m of hit.members) {
      entry.members.add(m);
    }
    if (!entry.rulesByCode.has(hit.code)) {
      entry.rulesByCode.set(hit.code, {
        code: hit.code,
        points: hit.points,
        evidences: [],
      });
    }
    if (entry.rulesByCode.get(hit.code).evidences.length < 10) {
      entry.rulesByCode.get(hit.code).evidences.push(hit.evidence);
    }
  }

  const nowIso = (now instanceof Date ? now : new Date()).toISOString();
  const clusters = [];

  for (const { members, rulesByCode } of clusterMap.values()) {
    const sortedMembers = [...members].sort();
    if (sortedMembers.length < 2) continue;

    let riskScore = 0;
    const reasons = [];
    const details = { rules: {} };
    for (const rule of rulesByCode.values()) {
      riskScore += rule.points;
      reasons.push(`${rule.code} (+${rule.points})`);
      details.rules[rule.code] = {
        points: rule.points,
        count: rule.evidences.length,
        samples: rule.evidences,
      };
    }

    // Star-farm calibration: multiple distinct one-way drain feeders funneling into the same recipient
    // (1 feeder -> +0 preserving 2-account pair = 60 flagged; 2 feeders -> +20; 3+ feeders -> +40..+45)
    const drainRule = rulesByCode.get('ONE_WAY_DRAIN_60PCT');
    if (drainRule && drainRule.evidences.length >= 2) {
      const feedersByRecipient = new Map();
      for (const ev of drainRule.evidences) {
        if (!ev?.receiver_id || !ev?.sender_id) continue;
        if (!feedersByRecipient.has(ev.receiver_id)) feedersByRecipient.set(ev.receiver_id, new Set());
        feedersByRecipient.get(ev.receiver_id).add(ev.sender_id);
      }
      let maxFeeders = 0;
      let starRecipient = null;
      for (const [recId, sendersSet] of feedersByRecipient.entries()) {
        if (sendersSet.size > maxFeeders) {
          maxFeeders = sendersSet.size;
          starRecipient = recId;
        }
      }
      if (maxFeeders >= 2) {
        const starBonus = Math.min(45, (maxFeeders - 1) * 20);
        riskScore += starBonus;
        reasons.push(`STAR_FARM_FUNNEL_${maxFeeders}_FEEDERS (+${starBonus})`);
        details.rules.STAR_FARM_FUNNEL = {
          points: starBonus,
          recipient_id: starRecipient,
          distinct_feeders: maxFeeders,
        };
      }
    }

    let anchorUserId = sortedMembers[0];
    let bestInflow = -1;
    for (const m of sortedMembers) {
      const inflow = ltIncomingByUser.get(m) || 0;
      if (inflow > bestInflow) {
        bestInflow = inflow;
        anchorUserId = m;
      }
    }

    const isFrozen = riskScore >= ANTI_CLONE_FREEZE_THRESHOLD;
    const clusterKey = buildClusterKey(sortedMembers, anchorUserId);

    clusters.push({
      cluster_key: clusterKey,
      anchor_user_id: anchorUserId,
      member_user_ids: sortedMembers,
      risk_score: riskScore,
      reasons,
      status: isFrozen ? 'frozen' : 'flagged',
      is_frozen: isFrozen,
      details,
      updated_at: nowIso,
    });
  }

  clusters.sort((a, b) => b.risk_score - a.risk_score || a.cluster_key.localeCompare(b.cluster_key));
  return clusters;
}

function getClient(options = {}) {
  if (options.supabase !== undefined) return options.supabase;
  return supabase;
}

function rowContainsUser(row, cleanId) {
  if (!row) return false;
  if (String(row.anchor_user_id || '') === cleanId) return true;
  const members = Array.isArray(row.member_user_ids)
    ? row.member_user_ids
    : (typeof row.member_user_ids === 'string'
      ? (() => { try { return JSON.parse(row.member_user_ids); } catch { return []; } })()
      : []);
  return members.map(String).includes(cleanId);
}

/**
 * Checks if a user is currently frozen for `/tangqua` by `anti_clone_flags`.
 * Gracefully returns `{ frozen: false }` if the table does not exist yet (pre-DDL).
 */
export async function isUserTangquaFrozen(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId || isFuyumiExempt(cleanId)) {
    return { frozen: false, flag: null };
  }

  const db = getClient(options);
  if (!db) {
    if (!memFlagsStore) return { frozen: false, flag: null };
    for (const row of memFlagsStore.values()) {
      if (row.is_frozen === true && rowContainsUser(row, cleanId)) {
        return { frozen: true, flag: row };
      }
    }
    return { frozen: false, flag: null };
  }

  try {
    const pageSize = 1000;
    for (let offset = 0; offset < 50000; offset += pageSize) {
      const tbl = db.from('anti_clone_flags');
      if (!tbl) return { frozen: false, flag: null };
      let q = tbl
        .select('cluster_key, anchor_user_id, member_user_ids, risk_score, reasons, status, is_frozen, updated_at')
        .eq('is_frozen', true);
      let usedRange = false;
      if (typeof q?.range === 'function') {
        q = q.range(offset, offset + pageSize - 1);
        usedRange = true;
      }
      const { data, error } = await q;
      if (error) {
        if (isMissingTableError(error)) return { frozen: false, flag: null };
        console.error('[AntiClone] isUserTangquaFrozen DB error (failing closed):', error.message);
        return { frozen: true, flag: null, error: 'ANTI_CLONE_CHECK_FAILED', failClosed: true };
      }
      const rows = Array.isArray(data) ? data : [];
      const hit = rows.find((row) => row.is_frozen === true && rowContainsUser(row, cleanId)) || null;
      if (hit) {
        return { frozen: true, flag: hit };
      }
      if (!usedRange || rows.length < pageSize) break;
    }
    return { frozen: false, flag: null };
  } catch (err) {
    if (isMissingTableError(err)) return { frozen: false, flag: null };
    console.error('[AntiClone] isUserTangquaFrozen exception (failing closed):', err?.message || err);
    return { frozen: true, flag: null, error: 'ANTI_CLONE_CHECK_FAILED', failClosed: true };
  }
}

/**
 * Scans recent gifting, daily & bet activity, computes clone cluster risk scores,
 * and upserts flags into `anti_clone_flags` (auto-freezing `/tangqua` at risk_score >= 70).
 */
export async function scanCloneClusters(options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const nowIso = now.toISOString();
  const lookbackDays = Math.max(1, Math.min(90, Math.floor(Number(options.lookbackDays || 14))));
  const sinceIso = new Date(now.getTime() - lookbackDays * 86_400_000).toISOString();
  const sinceDateKey = getVnDateKeyFromMs(now.getTime() - lookbackDays * 86_400_000);
  const db = getClient(options);

  let giftLogs = Array.isArray(options.giftLogs) ? options.giftLogs : null;
  let dailyEvents = Array.isArray(options.dailyEvents) ? options.dailyEvents : null;
  let betWagers = Array.isArray(options.betWagers) ? options.betWagers : null;
  let usersById = options.usersById || null;

  if (db && (giftLogs === null || betWagers === null || usersById === null)) {
    const safeFetch = async (fn) => {
      try {
        const res = await fn();
        if (res?.error) {
          if (isMissingTableError(res.error)) return [];
          console.warn('[AntiClone] scan fetch warning:', res.error.message);
          return [];
        }
        return Array.isArray(res?.data) ? res.data : [];
      } catch (err) {
        if (!isMissingTableError(err)) console.warn('[AntiClone] scan fetch exception:', err?.message || err);
        return [];
      }
    };

    const fetchPaginated = async (buildQuery, maxRows = 50000) => {
      const allRows = [];
      const pageSize = 1000;
      for (let offset = 0; offset < maxRows; offset += pageSize) {
        let usedRange = false;
        const rows = await safeFetch(() => {
          let q = buildQuery();
          if (q && typeof q.range === 'function') {
            usedRange = true;
            q = q.range(offset, offset + pageSize - 1);
          }
          return q;
        });
        for (const r of rows) allRows.push(r);
        if (!usedRange || rows.length < pageSize) break;
      }
      return allRows;
    };

    const [fetchedGifts, fetchedBets] = await Promise.all([
      giftLogs === null
        ? fetchPaginated(() => {
            let q = db.from('gift_logs').select('sender_id, receiver_id, gift_type, amount, gift_date, created_at').gte('gift_date', sinceDateKey);
            if (q && typeof q.order === 'function') q = q.order('created_at', { ascending: true });
            return q;
          })
        : Promise.resolve(giftLogs),
      betWagers === null
        ? fetchPaginated(() => {
            let q = db.from('bet_wagers').select('user_id, round_id, side, amount, created_at').gte('created_at', sinceIso);
            if (q && typeof q.order === 'function') q = q.order('created_at', { ascending: true });
            return q;
          })
        : Promise.resolve(betWagers),
    ]);

    if (giftLogs === null) giftLogs = fetchedGifts;
    if (betWagers === null) betWagers = fetchedBets;
    if (usersById === null) {
      usersById = {};
      const participantIds = new Set();
      for (const g of (giftLogs || [])) {
        if (g?.sender_id) participantIds.add(String(g.sender_id));
        if (g?.receiver_id) participantIds.add(String(g.receiver_id));
      }
      for (const b of (betWagers || [])) {
        if (b?.user_id) participantIds.add(String(b.user_id));
      }
      const userCols = 'user_id, level, linh_thach, last_daily, last_chat_exp_at, voice_joined_at, created_at, updated_at';
      const idList = [...participantIds];
      for (let i = 0; i < idList.length; i += 500) {
        const chunk = idList.slice(i, i + 500);
        const rows = await safeFetch(() => {
          const baseQ = db.from('users').select(userCols);
          return typeof baseQ?.in === 'function' ? baseQ.in('user_id', chunk) : baseQ;
        });
        for (const u of rows) {
          if (u?.user_id) usersById[String(u.user_id)] = u;
        }
      }
      const pageSize = 1000;
      for (let offset = 0; offset < 50000; offset += pageSize) {
        let usedRange = false;
        const rows = await safeFetch(() => {
          const baseQ = db.from('users').select(userCols);
          const filteredQ = typeof baseQ?.gte === 'function' ? baseQ.gte('last_daily', sinceIso) : baseQ;
          if (typeof filteredQ?.range === 'function') {
            usedRange = true;
            return filteredQ.range(offset, offset + pageSize - 1);
          }
          return filteredQ;
        });
        for (const u of rows) {
          if (u?.user_id) usersById[String(u.user_id)] = u;
        }
        if (!usedRange || rows.length < pageSize) break;
      }
    }
  }

  const detected = evaluateCloneClusters({
    giftLogs: giftLogs || [],
    dailyEvents: dailyEvents || [],
    betWagers: betWagers || [],
    usersById: usersById || {},
    minDrainLt: options.minDrainLt ?? ANTI_CLONE_DRAIN_MIN_LT,
    now,
  });

  const persist = options.dryRun !== true;
  const persistedFlags = [];
  let persistError = null;

  if (persist) {
    if (!db) {
      if (!memFlagsStore) memFlagsStore = new Map();
      for (const cluster of detected) {
        const existing = memFlagsStore.get(cluster.cluster_key);
        if (existing && !options.forceReopen && ['cleared', 'dismissed'].includes(existing.status)) {
          persistedFlags.push(existing);
          continue;
        }
        const record = {
          ...cluster,
          created_at: existing?.created_at || nowIso,
          updated_at: nowIso,
          resolved_at: existing?.resolved_at || null,
          resolved_by: existing?.resolved_by || null,
        };
        memFlagsStore.set(cluster.cluster_key, record);
        persistedFlags.push(record);
      }
    } else {
      let existingByKey = new Map();
      try {
        const { data: exRows, error: exErr } = await db
          .from('anti_clone_flags')
          .select('cluster_key, status, is_frozen, created_at, resolved_at, resolved_by');
        if (exErr) {
          if (isMissingTableError(exErr)) {
            persistError = 'TABLE_NOT_MIGRATED';
          } else {
            throw exErr;
          }
        } else {
          for (const r of (exRows || [])) existingByKey.set(String(r.cluster_key), r);
        }
      } catch (err) {
        if (isMissingTableError(err)) persistError = 'TABLE_NOT_MIGRATED';
        else throw err;
      }

      if (!persistError) {
        for (const cluster of detected) {
          const existing = existingByKey.get(cluster.cluster_key);
          if (existing && !options.forceReopen && ['cleared', 'dismissed'].includes(existing.status)) {
            persistedFlags.push(existing);
            continue;
          }
          const upsertRow = {
            cluster_key: cluster.cluster_key,
            anchor_user_id: cluster.anchor_user_id,
            member_user_ids: cluster.member_user_ids,
            risk_score: cluster.risk_score,
            reasons: cluster.reasons,
            status: cluster.status,
            is_frozen: cluster.is_frozen,
            details: cluster.details,
            updated_at: nowIso,
          };
          const { error: upErr } = await db
            .from('anti_clone_flags')
            .upsert(upsertRow, { onConflict: 'cluster_key' });
          if (upErr) {
            if (isMissingTableError(upErr)) {
              persistError = 'TABLE_NOT_MIGRATED';
              break;
            }
            throw new Error(`Upsert anti_clone_flags failed: ${upErr.message}`);
          }
          persistedFlags.push(upsertRow);
        }
      }
    }
  }

  const finalFlags = persist && !persistError ? persistedFlags : detected;
  const frozenCount = finalFlags.filter((f) => f.is_frozen === true).length;
  const flaggedCount = finalFlags.length;

  return {
    success: true,
    status: 200,
    lookback_days: lookbackDays,
    freeze_threshold: ANTI_CLONE_FREEZE_THRESHOLD,
    scanned_clusters: finalFlags.length,
    flagged_count: flaggedCount,
    frozen_count: frozenCount,
    persisted: Boolean(persist && !persistError),
    ...(persistError ? { persist_warning: persistError } : {}),
    flags: finalFlags,
    title: `${uiEm('ui_shield')} QUÉT CỤM ANTI-CLONE HOÀN TẤT`,
    message: `${em('su_sparkle')} Quét xong **${finalFlags.length}** cụm nghi vấn *(tự khóa \`/tangqua\` ở mốc >= ${ANTI_CLONE_FREEZE_THRESHOLD}đ: **${frozenCount}** cụm)*!`,
  };
}

export async function listAntiCloneFlags(options = {}) {
  const db = getClient(options);
  const statusFilter = String(options.status || '').trim().toLowerCase();
  const frozenOnly = Boolean(options.frozenOnly === true || String(options.frozenOnly).toLowerCase() === 'true');
  const minScore = Math.max(0, Number(options.minScore || 0));
  const limit = Math.max(1, Math.min(200, Math.floor(Number(options.limit || 50))));

  let rows = [];
  if (!db) {
    rows = memFlagsStore ? [...memFlagsStore.values()] : [];
  } else {
    try {
      const { data, error } = await db
        .from('anti_clone_flags')
        .select('*')
        .order('risk_score', { ascending: false })
        .limit(limit);
      if (error) {
        if (isMissingTableError(error)) {
          return {
            success: true,
            status: 200,
            total: 0,
            flags: [],
            warning: 'TABLE_NOT_MIGRATED',
            title: `${uiEm('ui_shield')} DANH SÁCH ANTI-CLONE FLAGS`,
            message: 'Bảng `anti_clone_flags` chưa được khởi tạo (0 cờ).',
          };
        }
        throw new Error(`List anti_clone_flags failed: ${error.message}`);
      }
      rows = Array.isArray(data) ? data : [];
    } catch (err) {
      if (isMissingTableError(err)) {
        return {
          success: true,
          status: 200,
          total: 0,
          flags: [],
          warning: 'TABLE_NOT_MIGRATED',
          title: `${uiEm('ui_shield')} DANH SÁCH ANTI-CLONE FLAGS`,
          message: 'Bảng `anti_clone_flags` chưa được khởi tạo (0 cờ).',
        };
      }
      throw err;
    }
  }

  const filtered = rows
    .filter((r) => {
      if (!statusFilter || statusFilter === 'all') return true;
      const st = String(r.status || '').toLowerCase();
      if (statusFilter === 'resolved') return ['cleared', 'dismissed', 'confirmed_clone'].includes(st);
      return st === statusFilter;
    })
    .filter((r) => (!frozenOnly || r.is_frozen === true))
    .filter((r) => Number(r.risk_score || 0) >= minScore)
    .sort((a, b) => Number(b.risk_score || 0) - Number(a.risk_score || 0))
    .slice(0, limit);

  return {
    success: true,
    status: 200,
    total: filtered.length,
    frozen_count: filtered.filter((r) => r.is_frozen === true).length,
    flags: filtered,
    title: `${uiEm('ui_shield')} DANH SÁCH ANTI-CLONE FLAGS (${filtered.length})`,
    message: `• Hiện có **${filtered.length}** cụm Anti-Clone *(đang khóa \`/tangqua\`: **${filtered.filter((r) => r.is_frozen === true).length}** cụm)*.`,
  };
}

export async function resolveAntiCloneFlag(clusterKey, { action = 'unfreeze', resolvedBy = 'admin', note = '' } = {}, options = {}) {
  const cleanKey = String(clusterKey || '').trim();
  if (!cleanKey) {
    return {
      success: false,
      status: 400,
      error: 'MISSING_CLUSTER_KEY',
      message: 'Thiếu mã `cluster_key` cần xử lý.',
    };
  }

  const normAction = String(action || 'unfreeze').trim().toLowerCase();
  const isUnfreeze = ['unfreeze', 'clear', 'dismiss', 'release', 'approve'].includes(normAction);
  const isFreeze = ['freeze', 'confirm', 'lock'].includes(normAction);
  if (!isUnfreeze && !isFreeze) {
    return {
      success: false,
      status: 400,
      error: 'INVALID_RESOLVE_ACTION',
      message: 'Hành động xử lý không hợp lệ — chỉ hỗ trợ `unfreeze`, `clear`, `dismiss`, `freeze` hoặc `confirm`.',
    };
  }

  const nextFrozen = isFreeze;
  const nextStatus = isFreeze
    ? (normAction === 'confirm' ? 'confirmed_clone' : 'frozen')
    : (normAction === 'dismiss' ? 'dismissed' : 'cleared');
  const nowIso = (options.now instanceof Date ? options.now : new Date()).toISOString();
  const cleanResolver = String(resolvedBy || 'admin').trim() || 'admin';
  const cleanNote = String(note || '').trim().slice(0, 500);
  const db = getClient(options);

  if (!db) {
    if (!memFlagsStore || !memFlagsStore.has(cleanKey)) {
      return {
        success: false,
        status: 404,
        error: 'FLAG_NOT_FOUND',
        message: `Không tìm thấy cụm Anti-Clone \`${cleanKey}\`.`,
      };
    }
    const existing = memFlagsStore.get(cleanKey);
    const updated = {
      ...existing,
      status: nextStatus,
      is_frozen: nextFrozen,
      resolved_at: nowIso,
      resolved_by: cleanResolver,
      updated_at: nowIso,
      details: {
        ...(existing.details || {}),
        resolution: { action: normAction, resolved_by: cleanResolver, note: cleanNote, resolved_at: nowIso },
      },
    };
    memFlagsStore.set(cleanKey, updated);
    return {
      success: true,
      status: 200,
      flag: updated,
      title: `${uiEm('ui_shield')} ĐÃ CẬP NHẬT CỜ ANTI-CLONE`,
      message: `• Cụm \`${cleanKey}\` đã chuyển sang trạng thái **${nextStatus}** *(is_frozen: \`${nextFrozen}\`)* bởi **${cleanResolver}**.`,
    };
  }

  const { data: existing, error: selErr } = await db
    .from('anti_clone_flags')
    .select('*')
    .eq('cluster_key', cleanKey)
    .maybeSingle();
  if (selErr) {
    if (isMissingTableError(selErr)) {
      return {
        success: false,
        status: 503,
        error: 'TABLE_NOT_MIGRATED',
        message: 'Bảng `anti_clone_flags` chưa được khởi tạo trên node này.',
      };
    }
    throw new Error(`Lookup anti_clone_flags failed: ${selErr.message}`);
  }
  if (!existing) {
    return {
      success: false,
      status: 404,
      error: 'FLAG_NOT_FOUND',
      message: `Không tìm thấy cụm Anti-Clone \`${cleanKey}\`.`,
    };
  }

  const nextDetails = {
    ...(existing.details && typeof existing.details === 'object' ? existing.details : {}),
    resolution: { action: normAction, resolved_by: cleanResolver, note: cleanNote, resolved_at: nowIso },
  };
  const { data: updatedRows, error: updErr } = await db
    .from('anti_clone_flags')
    .update({
      status: nextStatus,
      is_frozen: nextFrozen,
      resolved_at: nowIso,
      resolved_by: cleanResolver,
      updated_at: nowIso,
      details: nextDetails,
    })
    .eq('cluster_key', cleanKey)
    .select('*');
  if (updErr) {
    throw new Error(`Resolve anti_clone_flags failed: ${updErr.message}`);
  }
  const updated = Array.isArray(updatedRows) ? updatedRows[0] : (updatedRows || {
    ...existing,
    status: nextStatus,
    is_frozen: nextFrozen,
    resolved_at: nowIso,
    resolved_by: cleanResolver,
    updated_at: nowIso,
    details: nextDetails,
  });

  return {
    success: true,
    status: 200,
    flag: updated,
    title: `${uiEm('ui_shield')} ĐÃ CẬP NHẬT CỜ ANTI-CLONE`,
    message: `• Cụm \`${cleanKey}\` đã chuyển sang trạng thái **${nextStatus}** *(is_frozen: \`${nextFrozen}\`)* bởi **${cleanResolver}**.`,
  };
}
