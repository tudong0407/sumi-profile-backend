/**
 * src/services/realm/realmBridgeAndShopService.js
 * Progressive Tri Linh -> Linh Thach Bridge (`60k/120k/180k/225k` weekly caps,
 * `1.25 -> 1.65 -> 2.05 -> 2.50` tiered brackets), 60% PvP spoils burn (cannot bridge),
 * Activity Seal (-65% cap if missing >=30d Discord / >=14d Bot / >=4 active days),
 * 70% Operating Floor penalty (`10 TL = 1 LT`, 35% reserve burn, -2 Citadel Lv, 7d lock),
 * Web Shop (strictly zero Dao Tinh / Hong Mong Tinh / Than Thach / Cuu Cuc),
 * and atomic cross-schema execution with `withGlobalUserLock` + DB idempotency + rollback.
 */

import pg from 'pg';
import {
  BRIDGE_BRACKETS,
  CITADEL_LEVELS,
  ECONOMY_TIERS,
  REALM_CONSTANTS,
  WEB_SHOP_ITEM_BY_ID,
} from '../../data/v28RealmCatalog.js';
import { resolveNodeRole } from '../../config/supabase.js';
import {
  adjustInventoryQtyAtomic,
  adjustUserLinhThachAtomic,
} from '../../utils/atomicLedger.js';
import { withGlobalUserLock } from '../../utils/userMutex.js';
import {
  getRealmPgPool,
  resolveRealmPgUrl,
  withRealmTransaction,
} from './realmDbService.js';
import { makeRealmError, toEpochMs } from './realmLogisticsEngine.js';
import { getVnMondayWeekKey } from './realmMineService.js';

export const OPERATING_FLOOR_RATIO = 0.70;
export const OPERATING_FLOOR_PENALTY_RATE = 10;
export const OPERATING_FLOOR_RESERVE_BURN_RATIO = 0.35;
export const BRIDGE_LOCK_DAYS = 7;
export const PVP_LOOT_BURN_RATIO = 0.60;

export const STARTER_GRANT_TL = REALM_CONSTANTS.STARTER_GRANT_TL;
export const DEPOSIT_LT_PER_TL = REALM_CONSTANTS.DEPOSIT_LT_PER_TL;
export const DEPOSIT_MIN_LT = REALM_CONSTANTS.DEPOSIT_MIN_LT;
export const DEPOSIT_DAILY_CAP_TL = REALM_CONSTANTS.DEPOSIT_DAILY_CAP_TL;
export const DEPOSIT_WEEKLY_CAP_TL = REALM_CONSTANTS.DEPOSIT_WEEKLY_CAP_TL;
export const STARTER_TX_TYPE = 'starter_grant_tl';
export const DEPOSIT_TX_TYPE = 'lt_deposit_to_tl';

const UTC7_OFFSET_MS = 7 * 3600 * 1000;
const MS_PER_DAY = 86_400_000;
const BANNED_WEB_SHOP_PATTERN = /dao_tinh|hong_mong_tinh|hong_mong|than_thach|cuu_cuc|signature|^sig_/i;
const BRIDGE_TX_TYPES = new Set(['bridge_lt', 'bridge_lt_floor_penalty']);
const SHOP_TX_TYPE = 'web_shop_purchase';

function isPgPoolLike(obj) {
  if (!obj || typeof obj !== 'object') return false;
  if (obj instanceof pg.Pool) return true;
  if (obj instanceof pg.Client) return false;
  if (typeof obj.release === 'function') return false;
  return typeof obj.connect === 'function' && (
    typeof obj.totalCount === 'number'
    || typeof obj.idleCount === 'number'
    || typeof obj.waitingCount === 'number'
    || typeof obj.release !== 'function'
  );
}

function isPgTx(tx) {
  return Boolean(tx && typeof tx.query === 'function' && !isPgPoolLike(tx));
}

function assertNotPoolPassedAsTx(tx, label = 'deps.realmTx') {
  if (isPgPoolLike(tx)) {
    throw makeRealmError('REALM_POOL_PASSED_AS_TX', `pg.Pool cannot be passed as ${label}; pass it as deps.pool`);
  }
}

function validateManagedRealmTx(deps, txLabel = 'deps.realmTx') {
  if (!deps?.realmTx) return;
  assertNotPoolPassedAsTx(deps.realmTx, txLabel);
  if (!isPgTx(deps.realmTx)) {
    throw makeRealmError('INVALID_REALM_TX', `${txLabel} must be a valid PG transaction client`);
  }
  if (typeof deps.onRealmRollback !== 'function' && deps.allowManagedRealmTx !== true) {
    throw makeRealmError(
      'UNMANAGED_REALM_TX_FORBIDDEN',
      'pass deps.pool or provide deps.onRealmRollback hook for cross-schema atomicity',
    );
  }
}

function assertLedgerConflict(dupRow, allowedTxTypes, expectedPlayerId, cleanUid, cleanIdemKey) {
  if (!dupRow) return;
  const typeMatch = typeof allowedTxTypes === 'string'
    ? dupRow.tx_type === allowedTxTypes
    : allowedTxTypes.has(dupRow.tx_type);
  if (!typeMatch) {
    throw makeRealmError('IDEMPOTENCY_KEY_CONFLICT', `idempotencyKey '${cleanIdemKey}' belongs to tx_type '${dupRow.tx_type}'`);
  }
  if (expectedPlayerId && dupRow.player_id && dupRow.player_id !== expectedPlayerId) {
    throw makeRealmError('IDEMPOTENCY_KEY_CONFLICT', `idempotencyKey '${cleanIdemKey}' belongs to another player`);
  }
  if (!expectedPlayerId && dupRow.meta?.user_id && String(dupRow.meta.user_id) !== cleanUid) {
    throw makeRealmError('IDEMPOTENCY_KEY_CONFLICT', `idempotencyKey '${cleanIdemKey}' belongs to another user`);
  }
}

export function getVnDateKeyFromMs(nowMs = Date.now()) {
  const ms = toEpochMs(nowMs, Date.now());
  return new Date(ms + UTC7_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Defensively unwraps any legacy nested `meta.nextMeta` wrapper objects created before patch A1,
 * returning a clean flat object without `nextMeta`/`prevLocked`/`consumedFromLocked`/`nextLocked` wrappers.
 */
export function unwrapPlayerMeta(rawMeta) {
  if (!rawMeta || typeof rawMeta !== 'object' || Array.isArray(rawMeta)) return {};
  let cur = rawMeta;
  const outerPatches = [];
  let depth = 0;
  while (
    cur
    && typeof cur === 'object'
    && !Array.isArray(cur)
    && cur.nextMeta
    && typeof cur.nextMeta === 'object'
    && !Array.isArray(cur.nextMeta)
    && (
      Object.hasOwn(cur, 'prevLocked')
      || Object.hasOwn(cur, 'consumedFromLocked')
      || Object.hasOwn(cur, 'nextLocked')
    )
    && depth < 32
  ) {
    const patch = {};
    for (const [k, v] of Object.entries(cur)) {
      if (k === 'nextMeta' || k === 'prevLocked' || k === 'consumedFromLocked' || k === 'nextLocked') continue;
      patch[k] = v;
    }
    outerPatches.push(patch);
    cur = cur.nextMeta;
    depth += 1;
  }
  const flat = (cur && typeof cur === 'object' && !Array.isArray(cur)) ? { ...cur } : {};
  for (let i = outerPatches.length - 1; i >= 0; i -= 1) {
    Object.assign(flat, outerPatches[i]);
  }
  delete flat.nextMeta;
  delete flat.prevLocked;
  delete flat.consumedFromLocked;
  delete flat.nextLocked;
  return flat;
}

/**
 * Extracts locked non-bridgeable capital (`starter_grant_tl` + `lt_deposit_to_tl`) from player or meta.
 */
export function getPlayerNonBridgeableTl(playerOrMeta) {
  const rawMeta = playerOrMeta && typeof playerOrMeta === 'object'
    ? (playerOrMeta.meta && typeof playerOrMeta.meta === 'object' ? playerOrMeta.meta : playerOrMeta)
    : {};
  const meta = unwrapPlayerMeta(rawMeta);
  return Math.max(0, Math.floor(Number(meta?.non_bridgeable_tl || 0) || 0));
}

/**
 * FIFO-decrements `meta.non_bridgeable_tl` when pure `tri_linh` is spent internally inside Realm,
 * and clamps against `maxRemainingTriLinh` so `non_bridgeable_tl <= tri_linh` always holds.
 */
export function consumeNonBridgeableTlFromMeta(meta, spentPureTl = 0, maxRemainingTriLinh = null) {
  const baseMeta = unwrapPlayerMeta(meta);
  const prevLocked = getPlayerNonBridgeableTl(baseMeta);
  const spend = Math.max(0, Math.floor(Number(spentPureTl) || 0));
  const consumedFromLocked = Math.min(prevLocked, spend);
  let nextLocked = prevLocked - consumedFromLocked;
  if (maxRemainingTriLinh !== null && maxRemainingTriLinh !== undefined) {
    nextLocked = Math.min(nextLocked, Math.max(0, Math.floor(Number(maxRemainingTriLinh) || 0)));
  }
  const hasKey = Object.hasOwn(baseMeta, 'non_bridgeable_tl');
  const nextMeta = (hasKey || nextLocked > 0 || consumedFromLocked > 0)
    ? { ...baseMeta, non_bridgeable_tl: nextLocked }
    : { ...baseMeta };
  return { nextMeta, prevLocked, consumedFromLocked, nextLocked };
}

/**
 * Plans an internal Realm Tri Linh debit across `pvp_spoils_tl` + `tri_linh`:
 * - Checks total spendable balance (`pvp_spoils_tl + tri_linh >= costTl`).
 * - Consumes non-bridgeable PvP spoils FIRST, then `tri_linh` (FIFO-consuming locked `non_bridgeable_tl`
 *   before touching clean bridgeable `pure_tl`).
 * - ALWAYS returns a flat `nextMeta` (never wrapped in `{ nextMeta }`).
 */
export function planInternalTriLinhDebit(player, rawCostTl, { weekKey = null, reasonLabel = 'thao tác này' } = {}) {
  const costTl = Math.max(0, Math.floor(Number(rawCostTl) || 0));
  const curPureTl = Math.max(0, Math.floor(Number(player?.tri_linh || 0)));
  const curPvpTl = Math.max(0, Math.floor(Number(player?.pvp_spoils_tl || 0)));
  const totalAvailableTl = curPureTl + curPvpTl;
  if (totalAvailableTl < costTl) {
    throw makeRealmError(
      'INSUFFICIENT_TRI_LINH',
      `Không đủ Tri Linh để ${reasonLabel}: cần ${costTl.toLocaleString('vi-VN')} TL, hiện có ${totalAvailableTl.toLocaleString('vi-VN')} TL.`,
    );
  }
  const pvpSpent = Math.min(curPvpTl, costTl);
  const pureSpent = costTl - pvpSpent;
  const nextPvpTl = curPvpTl - pvpSpent;
  const nextPureTl = curPureTl - pureSpent;

  const baseMeta = unwrapPlayerMeta(player?.meta);
  const { nextMeta, prevLocked, consumedFromLocked, nextLocked } = consumeNonBridgeableTlFromMeta(
    baseMeta,
    pureSpent,
    nextPureTl,
  );
  if (weekKey && pureSpent > 0) {
    const prevSpent = nextMeta.weekly_spent_week === weekKey
      ? Math.max(0, Math.floor(Number(nextMeta.weekly_spent_tl || 0)))
      : 0;
    nextMeta.weekly_spent_week = weekKey;
    nextMeta.weekly_spent_tl = prevSpent + pureSpent;
  }
  return {
    costTl,
    pvpSpent,
    pureSpent,
    nextPvpTl,
    nextPureTl,
    totalRemainingTl: nextPureTl + nextPvpTl,
    nextMeta,
    prevLocked,
    consumedFromLocked,
    nextLocked,
  };
}

function parseStrictPositiveSafeInt(raw, errorCode, label) {
  const isValidType = typeof raw === 'number' || (typeof raw === 'string' && raw.trim() !== '');
  const n = isValidType ? Number(raw) : NaN;
  if (!Number.isSafeInteger(n) || n <= 0) {
    throw makeRealmError(errorCode, `${label} '${raw}' must be a positive safe integer`);
  }
  return n;
}

async function checkIdempotencySeen(store, key) {
  if (!store) return false;
  if (typeof store.has === 'function') return Boolean(await store.has(key));
  if (typeof store.get === 'function') return Boolean(await store.get(key));
  return false;
}

async function commitIdempotencyKey(store, key) {
  if (!store) return;
  if (typeof store.add === 'function') {
    await store.add(key);
  } else if (typeof store.set === 'function') {
    await store.set(key, true);
  }
}

async function rollbackIdempotencyKey(store, key) {
  if (!store) return;
  if (typeof store.delete === 'function') {
    await store.delete(key);
  } else if (typeof store.remove === 'function') {
    await store.remove(key);
  }
}

async function runCheckedRollback(label, fn, err) {
  try {
    const res = await fn();
    if (res && typeof res === 'object' && res.ok === false) {
      err.rollbackErrors = [
        ...(Array.isArray(err.rollbackErrors) ? err.rollbackErrors : []),
        { step: label, message: res.error || 'ROLLBACK_FAILED' },
      ];
    }
  } catch (rbErr) {
    err.rollbackErrors = [
      ...(Array.isArray(err.rollbackErrors) ? err.rollbackErrors : []),
      { step: label, message: rbErr?.message || String(rbErr) },
    ];
  }
}

/**
 * Computes progressive Linh Thach payout across the 4 tiered brackets (`1.25 -> 1.65 -> 2.05 -> 2.50`)
 * starting at `alreadyClaimedLt` up to `tierCapLt` using exact integer basis-100 math.
 */
export function computeProgressiveBridgePayout(tlRequested, alreadyClaimedLt = 0, tierCapLt = 120_000) {
  const reqTl = Math.max(0, Math.floor(Number(tlRequested) || 0));
  const cap = Math.max(0, Math.floor(Number(tierCapLt) || 0));
  const claimed = Math.max(0, Math.min(cap, Math.floor(Number(alreadyClaimedLt) || 0)));

  let tlRemain = reqTl;
  let ltOut = 0;
  let tlConsumed = 0;
  let cumShare = 0;
  let prevBoundary = 0;
  const breakdown = [];

  for (let i = 0; i < BRIDGE_BRACKETS.length; i += 1) {
    const bracket = BRIDGE_BRACKETS[i];
    cumShare += bracket.share;
    const isLast = i === BRIDGE_BRACKETS.length - 1;
    const bracketEnd = isLast ? cap : Math.round(cap * cumShare);
    const bracketStart = prevBoundary;
    prevBoundary = bracketEnd;

    if (claimed >= bracketEnd || tlRemain <= 0) {
      continue;
    }

    const cursor = Math.max(claimed, bracketStart);
    const availLt = Math.max(0, bracketEnd - cursor);
    if (availLt <= 0) continue;

    const ratePct = Math.round(bracket.rate * 100);
    const affordLt = Math.floor((tlRemain * 100) / ratePct);
    const takeLt = Math.min(availLt, affordLt);
    if (takeLt <= 0) break;

    const tlCost = Math.ceil((takeLt * ratePct) / 100);
    ltOut += takeLt;
    tlConsumed += tlCost;
    tlRemain -= tlCost;

    breakdown.push({
      bracketIndex: i,
      rate: bracket.rate,
      fromLt: cursor,
      toLt: cursor + takeLt,
      ltOut: takeLt,
      tlConsumed: tlCost,
    });
  }

  return {
    ltOut,
    tlConsumed,
    tlUnspent: Math.max(0, reqTl - tlConsumed),
    alreadyClaimedLt: claimed,
    tierCapLt: cap,
    remainingCapLtAfter: Math.max(0, cap - claimed - ltOut),
    breakdown,
  };
}

/**
 * Burns 60% of raw PvP loot, returning 40% non-bridgeable PvP spoils (`canBridgeToLt: false`).
 */
export function applyPvpLootBurn(rawLootTl) {
  const isValidType = typeof rawLootTl === 'number' || (typeof rawLootTl === 'string' && rawLootTl.trim() !== '');
  const amount = isValidType ? Number(rawLootTl) : NaN;
  if (!Number.isSafeInteger(amount) || amount < 0) {
    throw makeRealmError('INVALID_PVP_LOOT_AMOUNT', `rawLootTl '${rawLootTl}' must be a non-negative integer`);
  }
  const retainedPvpLootTl = Math.floor(amount * (1 - PVP_LOOT_BURN_RATIO));
  const burnedTl = amount - retainedPvpLootTl;
  return {
    rawLootTl: amount,
    retainedPvpLootTl,
    burnedTl,
    burnRate: PVP_LOOT_BURN_RATIO,
    canBridgeToLt: false,
    allowedUsage: ['army_upkeep', 'web_shop'],
  };
}

async function fetchPgPlayerAndBridgeLock(tx, cleanUid, deps, weekKey) {
  const seasonId = deps.seasonId ? String(deps.seasonId) : null;
  const pRes = seasonId
    ? await tx.query(
        `SELECT * FROM realm.players WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`,
        [seasonId, cleanUid],
      )
    : await tx.query(
        `SELECT * FROM realm.players WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1 FOR UPDATE;`,
        [cleanUid],
      );
  const player = pRes?.rows?.[0];
  if (!player) {
    throw makeRealmError('PLAYER_NOT_FOUND', `player for user '${cleanUid}' not found`);
  }
  const citRes = await tx.query(
    `SELECT citadel_id, level FROM realm.citadels WHERE player_id = $1 ORDER BY placed_at ASC LIMIT 1 FOR UPDATE;`,
    [player.player_id],
  );
  const citadel = citRes?.rows?.[0] || null;

  const weekStartIso = new Date(Date.parse(`${weekKey}T00:00:00+07:00`)).toISOString();
  const grossRes = await tx.query(
    `SELECT COALESCE(SUM(tl_delta), 0) AS weekly_gross_tl
     FROM realm.economy_ledger
     WHERE player_id = $1
       AND tl_delta > 0
       AND is_pvp_spoils = FALSE
       AND tx_type NOT IN ('starter_grant_tl', 'lt_deposit_to_tl')
       AND created_at >= $2::timestamptz;`,
    [player.player_id, weekStartIso],
  );
  const ledgerGrossTl = Math.max(0, Math.floor(Number(grossRes?.rows?.[0]?.weekly_gross_tl || 0)));

  const spentRes = await tx.query(
    `SELECT COALESCE(SUM(
       CASE
         WHEN tx_type = 'web_shop_purchase' AND (meta ? 'pureSpent')
           THEN GREATEST(0, COALESCE((meta->>'pureSpent')::bigint, 0))
         ELSE ABS(tl_delta)
       END
     ), 0) AS weekly_spent_tl
     FROM realm.economy_ledger
     WHERE player_id = $1
       AND tl_delta < 0
       AND tx_type NOT IN ('bridge_lt', 'bridge_lt_floor_penalty', 'bridge_convert', 'bridge_tri_linh_to_lt', 'pvp_loot_transfer', 'pvp_loot_burn', 'starter_grant_tl', 'lt_deposit_to_tl')
       AND is_pvp_spoils = FALSE
       AND created_at >= $2::timestamptz;`,
    [player.player_id, weekStartIso],
  );
  const ledgerSpentTl = Math.max(0, Math.floor(Number(spentRes?.rows?.[0]?.weekly_spent_tl || 0)));

  const meta = unwrapPlayerMeta(player.meta);
  const metaGrossValid = !meta.weekly_gross_week || meta.weekly_gross_week === weekKey;
  const metaGrossTl = metaGrossValid && meta.weekly_gross_tl != null
    ? Math.max(0, Math.floor(Number(meta.weekly_gross_tl)))
    : 0;
  const weeklyGrossTl = (ledgerGrossTl > 0 || (metaGrossValid && meta.weekly_gross_tl != null))
    ? Math.max(ledgerGrossTl, metaGrossTl)
    : null;

  const metaSpentValid = !meta.weekly_spent_week || meta.weekly_spent_week === weekKey;
  const metaSpentTl = metaSpentValid && meta.weekly_spent_tl != null
    ? Math.max(0, Math.floor(Number(meta.weekly_spent_tl)))
    : 0;
  const weeklySpentTl = Math.max(ledgerSpentTl, metaSpentTl);
  const rawPureTl = Math.max(0, Math.floor(Number(player.tri_linh || 0)));
  const nonBridgeableTl = Math.min(rawPureTl, getPlayerNonBridgeableTl(meta));

  return {
    player,
    citadel,
    state: {
      idempotencySeen: false,
      tier: player.econ_tier || 'casual',
      pureTl: rawPureTl,
      nonBridgeableTl,
      bridgeablePureTl: Math.max(0, rawPureTl - nonBridgeableTl),
      pvpLootTl: Number(player.pvp_spoils_tl || 0),
      weeklyGrossTl,
      weeklySpentTl,
      floorReserveRequiredTl: meta.floor_reserve_required_tl ?? null,
      claimedWeekLt: Number(player.weekly_lt_bridged || 0),
      weeklyLtWeek: player.weekly_lt_week || null,
      citadelLevel: citadel ? Number(citadel.level || 1) : 1,
      discordAgeDays: Number(meta.discord_age_days ?? 0),
      botAgeDays: Number(meta.bot_age_days ?? 0),
      activeDaysThisWeek: Number(meta.active_days_this_week ?? 0),
      bridgeLockedUntil: meta.bridge_locked_until || null,
    },
  };
}

/**
 * Bridges Pure Tri Linh (`tri_linh`) to Discord Linh Thach inside `withGlobalUserLock`,
 * enforcing PvP loot ban, Activity Seal (-65% cap), 70% Operating Floor penalty,
 * DB-level `idempotencyKey` deduplication, and atomic cross-schema compensating rollback.
 */
export async function bridgeTriLinhToLinhThach(userId, rawTlAmount, idempotencyKey, deps = {}) {
  const cleanUid = String(userId ?? '').trim();
  if (!cleanUid) {
    throw makeRealmError('INVALID_USER_ID', 'userId is required');
  }
  const tlAmount = parseStrictPositiveSafeInt(rawTlAmount, 'INVALID_BRIDGE_TL_AMOUNT', 'rawTlAmount');
  const cleanIdemKey = String(idempotencyKey ?? '').trim();
  if (!cleanIdemKey) {
    throw makeRealmError('MISSING_IDEMPOTENCY_KEY', 'idempotencyKey is required');
  }

  if (deps?.usePvpLoot === true || deps?.source === 'pvp_spoils' || deps?.source === 'pvpLootTl') {
    throw makeRealmError('PVP_LOOT_CANNOT_BRIDGE_LT', 'PvP spoils cannot be bridged to Linh Thach');
  }

  validateManagedRealmTx(deps, 'deps.realmTx');

  const lockFn = deps?.withGlobalUserLock || withGlobalUserLock;
  return lockFn(cleanUid, async () => {
    const nowMs = toEpochMs(deps?.nowMs, Date.now());
    const nowIso = new Date(nowMs).toISOString();
    const weekKey = getVnMondayWeekKey(nowMs);

    if (await checkIdempotencySeen(deps?.idempotencyStore, cleanIdemKey)) {
      return {
        ok: true,
        alreadyProcessed: true,
        idempotencyKey: cleanIdemKey,
        userId: cleanUid,
        ltOut: 0,
        tlConsumed: 0,
      };
    }

    const executeInsideRealm = async (pgTx, onPublicCredited = null) => {
      let pgMeta = null;
      let state;
      if (pgTx && typeof deps?.debitRealmTl !== 'function') {
        pgMeta = await fetchPgPlayerAndBridgeLock(pgTx, cleanUid, deps, weekKey);
      }

      if (pgTx) {
        const dupRes = await pgTx.query(
          `SELECT ledger_id, player_id, tx_type, meta FROM realm.economy_ledger WHERE ledger_id = $1 LIMIT 1;`,
          [cleanIdemKey],
        );
        const dupRow = dupRes?.rows?.[0];
        if (dupRow) {
          assertLedgerConflict(dupRow, BRIDGE_TX_TYPES, pgMeta?.player?.player_id || null, cleanUid, cleanIdemKey);
          return {
            ok: true,
            alreadyProcessed: true,
            idempotencyKey: cleanIdemKey,
            userId: cleanUid,
            ltOut: 0,
            tlConsumed: 0,
          };
        }
      }

      if (typeof deps?.fetchUserState === 'function') {
        state = await deps.fetchUserState(cleanUid, { weekKey, nowMs, idempotencyKey: cleanIdemKey });
      } else if (pgMeta) {
        state = pgMeta.state;
      } else if (pgTx) {
        pgMeta = await fetchPgPlayerAndBridgeLock(pgTx, cleanUid, deps, weekKey);
        state = pgMeta.state;
      } else {
        throw makeRealmError('BRIDGE_DEPS_REQUIRED', 'fetchUserState or PG realmTx/pool is required');
      }

      if (!state) {
        throw makeRealmError('PLAYER_NOT_FOUND', `player state for '${cleanUid}' not found`);
      }
      if (state.idempotencySeen === true) {
        return {
          ok: true,
          alreadyProcessed: true,
          idempotencyKey: cleanIdemKey,
          userId: cleanUid,
          ltOut: 0,
          tlConsumed: 0,
        };
      }

      const bridgeLockedUntilMs = toEpochMs(state.bridgeLockedUntil, 0);
      if (bridgeLockedUntilMs && bridgeLockedUntilMs > nowMs) {
        throw makeRealmError(
          'BRIDGE_LOCKED_OPERATING_FLOOR_PENALTY',
          `bridge locked until ${new Date(bridgeLockedUntilMs).toISOString()}`,
        );
      }

      const tierKey = String(state.tier || state.econ_tier || 'casual').toLowerCase();
      const tierMeta = Object.hasOwn(ECONOMY_TIERS, tierKey) ? ECONOMY_TIERS[tierKey] : ECONOMY_TIERS.casual;
      const baseTierCapLt = Math.max(0, Math.floor(Number(state.tierCapLt ?? tierMeta.weeklyCapLt ?? tierMeta.cap ?? 60_000)));

      const isNewWeek = Boolean(state.weeklyLtWeek && state.weeklyLtWeek !== weekKey);
      const alreadyClaimedLt = isNewWeek
        ? 0
        : Math.max(0, Math.floor(Number(state.claimedWeekLt ?? state.weekly_lt_bridged ?? 0) || 0));

      const discordAgeDays = Number(state.discordAgeDays ?? 0);
      const botAgeDays = Number(state.botAgeDays ?? 0);
      const activeDaysThisWeek = Number(state.activeDaysThisWeek ?? 0);
      const activitySealPassed = discordAgeDays >= 30 && botAgeDays >= 14 && activeDaysThisWeek >= 4;
      const effectiveCapLt = activitySealPassed ? baseTierCapLt : Math.floor(baseTierCapLt * 0.35);

      const pureTl = Math.max(0, Math.floor(Number(state.pureTl ?? state.tri_linh ?? 0) || 0));
      const pvpLootTl = Math.max(0, Math.floor(Number(state.pvpLootTl ?? state.pvp_spoils_tl ?? 0) || 0));
      const nonBridgeableTl = Math.min(
        pureTl,
        Math.max(0, Math.floor(Number(state.nonBridgeableTl ?? state.non_bridgeable_tl ?? 0) || 0)),
      );
      const bridgeablePureTl = Math.max(0, pureTl - nonBridgeableTl);

      if (tlAmount > bridgeablePureTl) {
        if (pureTl === 0 && pvpLootTl >= tlAmount) {
          throw makeRealmError('PVP_LOOT_CANNOT_BRIDGE_LT', 'PvP spoils cannot be bridged to Linh Thach');
        }
        if (tlAmount <= pureTl && nonBridgeableTl > 0) {
          throw makeRealmError(
            'STARTER_OR_DEPOSIT_TL_CANNOT_BRIDGE_LT',
            `Vốn Khai Quốc & LT đã nạp (${nonBridgeableTl.toLocaleString('vi-VN')} TL) không thể rút ngược về Linh Thạch Discord — tối đa có thể rút: ${bridgeablePureTl.toLocaleString('vi-VN')} TL.`,
          );
        }
        throw makeRealmError(
          'INSUFFICIENT_PURE_TRI_LINH',
          `need ${tlAmount} bridgeable pure Tri Linh, have ${bridgeablePureTl}`,
        );
      }

      const remainingCapLt = Math.max(0, effectiveCapLt - alreadyClaimedLt);
      if (remainingCapLt <= 0) {
        throw makeRealmError('WEEKLY_BRIDGE_CAP_REACHED', `weekly bridge cap ${effectiveCapLt} LT reached`);
      }

      const weeklySpentTl = Math.max(0, Math.floor(Number(state.weeklySpentTl ?? state.weekly_spent_tl ?? 0) || 0));
      const floorReserveRequiredTl = state.floorReserveRequiredTl != null
        ? Math.max(0, Math.floor(Number(state.floorReserveRequiredTl)))
        : (state.weeklyGrossTl != null
          ? Math.max(0, Math.floor(Number(state.weeklyGrossTl) * OPERATING_FLOOR_RATIO) - weeklySpentTl)
          : 0);

      const breachedOperatingFloor = floorReserveRequiredTl > 0 && (pureTl - tlAmount) < floorReserveRequiredTl;

      let ltOut;
      let tlConsumed;
      let reserveBurnedTl = 0;
      let citadelLevelDelta = 0;
      let bridgeLockedUntil = null;

      if (breachedOperatingFloor) {
        if (tlAmount < OPERATING_FLOOR_PENALTY_RATE) {
          throw makeRealmError(
            'BRIDGE_AMOUNT_TOO_SMALL_FOR_PENALTY_RATE',
            `Operating floor collapse rate (${OPERATING_FLOOR_PENALTY_RATE} TL = 1 LT) requires at least ${OPERATING_FLOOR_PENALTY_RATE} Tri Linh`,
          );
        }
        ltOut = Math.min(remainingCapLt, Math.floor(tlAmount / OPERATING_FLOOR_PENALTY_RATE));
        tlConsumed = Math.min(tlAmount, ltOut * OPERATING_FLOOR_PENALTY_RATE);
        const remainingReserveAfterWithdraw = Math.max(0, pureTl - tlConsumed);
        reserveBurnedTl = Math.floor(remainingReserveAfterWithdraw * OPERATING_FLOOR_RESERVE_BURN_RATIO);
        const currentCitLv = Math.max(1, Math.min(8, Math.floor(Number(state.citadelLevel ?? pgMeta?.citadel?.level ?? 1))));
        const nextCitLv = Math.max(1, currentCitLv - 2);
        citadelLevelDelta = nextCitLv - currentCitLv;
        bridgeLockedUntil = new Date(nowMs + BRIDGE_LOCK_DAYS * MS_PER_DAY).toISOString();
      } else {
        const payout = computeProgressiveBridgePayout(tlAmount, alreadyClaimedLt, effectiveCapLt);
        ltOut = payout.ltOut;
        tlConsumed = payout.tlConsumed;
        if (ltOut <= 0 || tlConsumed <= 0) {
          throw makeRealmError('BRIDGE_AMOUNT_TOO_SMALL', 'requested Tri Linh produces 0 LT');
        }
      }

      const totalTlDeducted = tlConsumed + reserveBurnedTl;
      const debitPayload = {
        userId: cleanUid,
        idempotencyKey: cleanIdemKey,
        tlConsumed,
        reserveBurnedTl,
        totalTlDeducted,
        ltOut,
        weekKey,
        breachedOperatingFloor,
        citadelLevelDelta,
        bridgeLockedUntil,
      };

      let realmDebited = false;
      if (typeof deps?.debitRealmTl === 'function') {
        await deps.debitRealmTl(debitPayload);
        realmDebited = true;
      } else if (pgTx && pgMeta) {
        const ledgerRes = await pgTx.query(
          `INSERT INTO realm.economy_ledger (
             ledger_id, season_id, player_id, tx_type, tl_delta, lt_delta, is_pvp_spoils, meta, created_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, FALSE, $7::jsonb, $8::timestamptz)
           ON CONFLICT (ledger_id) DO NOTHING
           RETURNING ledger_id;`,
          [
            cleanIdemKey,
            pgMeta.player.season_id,
            pgMeta.player.player_id,
            breachedOperatingFloor ? 'bridge_lt_floor_penalty' : 'bridge_lt',
            -totalTlDeducted,
            ltOut,
            JSON.stringify({ user_id: cleanUid, weekKey, breachedOperatingFloor, reserveBurnedTl, citadelLevelDelta }),
            nowIso,
          ],
        );
        if (!ledgerRes?.rows?.length) {
          const conflictRes = await pgTx.query(
            `SELECT ledger_id, player_id, tx_type, meta FROM realm.economy_ledger WHERE ledger_id = $1 LIMIT 1;`,
            [cleanIdemKey],
          );
          assertLedgerConflict(conflictRes?.rows?.[0], BRIDGE_TX_TYPES, pgMeta.player.player_id, cleanUid, cleanIdemKey);
          return {
            ok: true,
            alreadyProcessed: true,
            idempotencyKey: cleanIdemKey,
            userId: cleanUid,
            ltOut: 0,
            tlConsumed: 0,
          };
        }

        const remainingTriLinh = Math.max(0, Number(pgMeta.player.tri_linh || 0) - totalTlDeducted);
        const clampedMeta = consumeNonBridgeableTlFromMeta(pgMeta.player.meta, 0, remainingTriLinh).nextMeta;
        const nextMeta = {
          ...clampedMeta,
          ...(bridgeLockedUntil ? { bridge_locked_until: bridgeLockedUntil } : {}),
        };
        const updPlayer = await pgTx.query(
          `UPDATE realm.players
           SET tri_linh = tri_linh - $1,
               weekly_lt_bridged = (CASE WHEN weekly_lt_week = $2 THEN weekly_lt_bridged ELSE 0 END) + $3,
               weekly_lt_week = $2,
               meta = $4::jsonb,
               updated_at = $5::timestamptz
           WHERE player_id = $6 AND tri_linh >= $1
           RETURNING tri_linh, weekly_lt_bridged;`,
          [totalTlDeducted, weekKey, ltOut, JSON.stringify(nextMeta), nowIso, pgMeta.player.player_id],
        );
        if (!updPlayer?.rows?.length) {
          throw makeRealmError('INSUFFICIENT_PURE_TRI_LINH', 'concurrent Tri Linh debit failed');
        }

        if (breachedOperatingFloor && citadelLevelDelta < 0 && pgMeta.citadel?.citadel_id) {
          const nextLv = Math.max(1, Math.min(8, Math.floor(Number(pgMeta.citadel.level || 1)) + citadelLevelDelta));
          const nextDefPower = Object.hasOwn(CITADEL_LEVELS, nextLv) ? (CITADEL_LEVELS[nextLv]?.def ?? 300) : 300;
          await pgTx.query(
            `UPDATE realm.citadels
             SET level = $1,
                 def_power = $2,
                 updated_at = $3::timestamptz
             WHERE citadel_id = $4;`,
            [nextLv, nextDefPower, nowIso, pgMeta.citadel.citadel_id],
          );
        }
        realmDebited = true;
      }

      try {
        if (ltOut > 0) {
          if (typeof deps?.creditPublicLt === 'function') {
            const creditRes = await deps.creditPublicLt(cleanUid, ltOut, {
              idempotencyKey: cleanIdemKey,
              tlConsumed,
              breachedOperatingFloor,
            });
            if (creditRes && typeof creditRes === 'object' && creditRes.ok === false) {
              throw makeRealmError('PUBLIC_LT_CREDIT_FAILED', creditRes.error || 'creditPublicLt failed');
            }
          } else if (typeof deps?.adjustUserLinhThachAtomic === 'function') {
            const creditRes = await deps.adjustUserLinhThachAtomic(cleanUid, ltOut, { client: deps?.supabase });
            if (!creditRes?.ok) {
              throw makeRealmError('PUBLIC_LT_CREDIT_FAILED', creditRes?.error || 'adjustUserLinhThachAtomic failed');
            }
          } else {
            const creditRes = await adjustUserLinhThachAtomic(cleanUid, ltOut, { client: deps?.supabase });
            if (!creditRes?.ok) {
              throw makeRealmError('PUBLIC_LT_CREDIT_FAILED', creditRes?.error || 'adjustUserLinhThachAtomic failed');
            }
          }
          if (typeof onPublicCredited === 'function') {
            onPublicCredited(ltOut);
          }
        }
      } catch (err) {
        if (realmDebited && typeof deps?.refundRealmTl === 'function') {
          await runCheckedRollback(`refundRealmTl:${cleanIdemKey}`, () => deps.refundRealmTl(debitPayload), err);
        }
        throw err;
      }

      return {
        ok: true,
        alreadyProcessed: false,
        idempotencyKey: cleanIdemKey,
        userId: cleanUid,
        tier: tierKey,
        activitySealPassed,
        baseTierCapLt,
        effectiveCapLt,
        alreadyClaimedLt,
        claimedWeekLtAfter: alreadyClaimedLt + ltOut,
        ltOut,
        tlConsumed,
        reserveBurnedTl,
        totalTlDeducted,
        floorReserveRequiredTl,
        breachedOperatingFloor,
        citadelLevelDelta,
        bridgeLockedUntil,
        weekKey,
      };
    };

    const reversePublicLt = async (ltToReverse, targetErr) => {
      if (ltToReverse <= 0) return;
      await runCheckedRollback(
        `reversePublicLtAfterCommitError:${cleanIdemKey}`,
        () => (typeof deps.creditPublicLt === 'function'
          ? deps.creditPublicLt(cleanUid, -ltToReverse, { rollbackOf: cleanIdemKey })
          : typeof deps.adjustUserLinhThachAtomic === 'function'
            ? deps.adjustUserLinhThachAtomic(cleanUid, -ltToReverse, { client: deps?.supabase })
            : adjustUserLinhThachAtomic(cleanUid, -ltToReverse, { client: deps?.supabase })),
        targetErr,
      );
    };

    let result;
    let rolledBack = false;
    let deferIdemCommit = false;
    if (isPgTx(deps?.realmTx)) {
      let publicCreditedLt = 0;
      const compensatePublic = async (err = new Error('MANAGED_REALM_TX_ROLLED_BACK')) => {
        rolledBack = true;
        if (publicCreditedLt > 0) {
          const amt = publicCreditedLt;
          publicCreditedLt = 0;
          await reversePublicLt(amt, err);
        }
        if (!result?.alreadyProcessed) {
          await rollbackIdempotencyKey(deps?.idempotencyStore, cleanIdemKey);
        }
      };
      if (typeof deps.onRealmRollback === 'function') {
        deps.onRealmRollback(compensatePublic);
      }
      if (typeof deps.onRealmCommit === 'function') {
        deferIdemCommit = true;
        deps.onRealmCommit(async () => {
          if (!rolledBack && !result?.alreadyProcessed) {
            await commitIdempotencyKey(deps?.idempotencyStore, cleanIdemKey);
          }
        });
      }
      try {
        result = await executeInsideRealm(deps.realmTx, (lt) => {
          publicCreditedLt += Number(lt || 0);
        });
      } catch (err) {
        await compensatePublic(err);
        throw err;
      }
    } else if (deps?.pool) {
      let publicCreditedLt = 0;
      try {
        result = await withRealmTransaction(
          (txClient) => executeInsideRealm(txClient, (lt) => {
            publicCreditedLt += Number(lt || 0);
          }),
          { pool: deps.pool },
        );
      } catch (err) {
        await reversePublicLt(publicCreditedLt, err);
        throw err;
      }
    } else {
      result = await executeInsideRealm(null);
    }

    if (!rolledBack && !deferIdemCommit && !result?.alreadyProcessed) {
      await commitIdempotencyKey(deps?.idempotencyStore, cleanIdemKey);
    }
    return result;
  });
}

export function tryResolveOptionalRealmPool(deps = {}) {
  if (deps?.pool) return deps.pool;
  const env = deps?.env || process.env;
  if (String(env.NODE_ENV || '').trim().toLowerCase() === 'test' && !deps?.allowInTest) {
    return null;
  }
  const explicitNodeRole = String(deps?.nodeRole || env.NODE_ROLE || '').trim().toLowerCase();
  let role = explicitNodeRole;
  if (!role) {
    try {
      role = String(resolveNodeRole(env) || '').trim().toLowerCase();
    } catch {
      return null;
    }
  }
  if (role !== 'legacy' && role !== 'tuf') return null;

  const hasExplicitPgEnv = Boolean(
    String(env.PG_URL_TUF || '').trim()
    || String(env.LOCAL_TUF_PG_URL || '').trim()
    || String(env.PG_URL_LEGACY || '').trim()
    || String(env.LOCAL_LEGACY_PG_URL || '').trim()
    || String(env.LOCAL_PG_URL || '').trim()
    || /^postgres(?:ql)?:\/\//i.test(String(env.DB_URL_TUF || '').trim())
    || /^postgres(?:ql)?:\/\//i.test(String(env.DB_URL_LEGACY || '').trim())
    || /^postgres(?:ql)?:\/\//i.test(String(env.DATABASE_URL || '').trim()),
  );
  const hasExplicitLocalNodeRole = explicitNodeRole === 'legacy' || explicitNodeRole === 'tuf';
  if (!hasExplicitPgEnv && !hasExplicitLocalNodeRole) return null;

  try {
    resolveRealmPgUrl(role, { env });
    return getRealmPgPool(role, { env });
  } catch {
    return null;
  }
}

async function ensurePlayerRowPg(tx, cleanUid, deps, nowIso) {
  let seasonId = deps?.seasonId ? String(deps.seasonId) : null;
  if (!seasonId) {
    const sRes = await tx.query(
      `SELECT season_id FROM realm.seasons WHERE status = 'active' ORDER BY starts_at DESC LIMIT 1;`,
    );
    seasonId = sRes?.rows?.[0]?.season_id || null;
  }

  let playerRes = seasonId
    ? await tx.query(
        `SELECT * FROM realm.players WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`,
        [seasonId, cleanUid],
      )
    : await tx.query(
        `SELECT * FROM realm.players WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1 FOR UPDATE;`,
        [cleanUid],
      );
  let player = playerRes?.rows?.[0] || null;
  if (player) {
    return { player, seasonId: String(player.season_id || seasonId || 'season_1') };
  }

  if (!seasonId) {
    return { player: null, seasonId: null };
  }

  const candidateId = `${seasonId}:${cleanUid}`;
  await tx.query(
    `INSERT INTO realm.players (player_id, season_id, user_id, meta, created_at, updated_at)
     VALUES ($1, $2, $3, '{}'::jsonb, $4::timestamptz, $4::timestamptz)
     ON CONFLICT DO NOTHING;`,
    [candidateId, seasonId, cleanUid, nowIso],
  );
  playerRes = await tx.query(
    `SELECT * FROM realm.players WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`,
    [seasonId, cleanUid],
  );
  player = playerRes?.rows?.[0] || null;
  return { player, seasonId };
}

/**
 * Idempotently grants `+10.000 Tri Linh` starter capital inside an active PG or mock Realm tx,
 * locking the full `10.000 TL` in `meta.non_bridgeable_tl` so it cannot withdraw back to Discord LT.
 */
export async function grantStarterTriLinhInTx(tx, userId, opts = {}) {
  const cleanUid = String(userId ?? '').trim();
  if (!cleanUid) {
    throw makeRealmError('INVALID_USER_ID', 'userId is required');
  }
  const nowMs = toEpochMs(opts.nowMs, Date.now());
  const nowIso = new Date(nowMs).toISOString();
  const starterAmount = STARTER_GRANT_TL;

  if (isPgTx(tx)) {
    let player = opts.playerRow || null;
    let seasonId = String(player?.season_id || opts.seasonId || '');
    if (!player) {
      const resolved = await ensurePlayerRowPg(tx, cleanUid, opts, nowIso);
      player = resolved.player;
      seasonId = String(resolved.seasonId || seasonId || '');
    }
    if (!player) {
      return { ok: true, granted: false, alreadyClaimed: false, grantedTl: 0, skipped: 'NO_ACTIVE_SEASON' };
    }
    seasonId = String(player.season_id || seasonId || 'season_1');
    const curMeta = unwrapPlayerMeta(player.meta);
    if (curMeta.starter_grant_v28_claimed === true) {
      return {
        ok: true,
        alreadyClaimed: true,
        granted: false,
        grantedTl: 0,
        seasonId,
        player,
      };
    }

    const ledgerId = `starter_v28:${seasonId}:${cleanUid}`;
    const ledgerIns = await tx.query(
      `INSERT INTO realm.economy_ledger (
         ledger_id, season_id, player_id, tx_type, tl_delta, lt_delta, is_pvp_spoils, meta, created_at
       )
       VALUES ($1, $2, $3, $4, $5, 0, FALSE, $6::jsonb, $7::timestamptz)
       ON CONFLICT (ledger_id) DO NOTHING
       RETURNING ledger_id;`,
      [
        ledgerId,
        seasonId,
        player.player_id,
        STARTER_TX_TYPE,
        starterAmount,
        JSON.stringify({ user_id: cleanUid, source: opts.source || 'v2_8_starter', non_bridgeable: true }),
        nowIso,
      ],
    );
    if (!ledgerIns?.rows?.length) {
      return {
        ok: true,
        alreadyClaimed: true,
        granted: false,
        grantedTl: 0,
        seasonId,
        player,
      };
    }

    const nextLocked = getPlayerNonBridgeableTl(curMeta) + starterAmount;
    const nextMeta = {
      ...curMeta,
      starter_grant_v28_claimed: true,
      starter_grant_v28_at: nowIso,
      non_bridgeable_tl: nextLocked,
    };
    const updRes = await tx.query(
      `UPDATE realm.players
       SET tri_linh = tri_linh + $1,
           meta = $2::jsonb,
           updated_at = $3::timestamptz
       WHERE player_id = $4
       RETURNING *;`,
      [starterAmount, JSON.stringify(nextMeta), nowIso, player.player_id],
    );
    const updatedPlayer = updRes?.rows?.[0] || {
      ...player,
      tri_linh: Number(player.tri_linh || 0) + starterAmount,
      meta: nextMeta,
      updated_at: nowIso,
    };
    return {
      ok: true,
      alreadyClaimed: false,
      granted: true,
      grantedTl: starterAmount,
      nonBridgeableTl: nextLocked,
      seasonId,
      player: updatedPlayer,
    };
  }

  const player = opts.playerRow
    || tx?.player
    || (Array.isArray(tx?.players) ? tx.players.find((p) => p && String(p.user_id) === cleanUid) : null);
  if (!player) {
    return { ok: true, granted: false, alreadyClaimed: false, grantedTl: 0, skipped: 'PLAYER_NOT_FOUND' };
  }
  const curMeta = player.meta && typeof player.meta === 'object' ? player.meta : {};
  const seasonId = String(player.season_id || opts.seasonId || 'season_1');
  if (curMeta.starter_grant_v28_claimed === true) {
    return { ok: true, alreadyClaimed: true, granted: false, grantedTl: 0, seasonId, player };
  }

  const nextLocked = getPlayerNonBridgeableTl(curMeta) + starterAmount;
  player.tri_linh = Math.max(0, Math.floor(Number(player.tri_linh || 0))) + starterAmount;
  player.meta = {
    ...curMeta,
    starter_grant_v28_claimed: true,
    starter_grant_v28_at: nowIso,
    non_bridgeable_tl: nextLocked,
  };
  player.updated_at = nowIso;

  const mockLedger = Array.isArray(tx?.economyLedger)
    ? tx.economyLedger
    : (Array.isArray(tx?.economy_ledger) ? tx.economy_ledger : null);
  if (mockLedger) {
    mockLedger.push({
      ledger_id: `starter_v28:${seasonId}:${cleanUid}`,
      season_id: seasonId,
      player_id: player.player_id || `${seasonId}:${cleanUid}`,
      tx_type: STARTER_TX_TYPE,
      tl_delta: starterAmount,
      lt_delta: 0,
      is_pvp_spoils: false,
      meta: { user_id: cleanUid, source: opts.source || 'v2_8_starter', non_bridgeable: true },
      created_at: nowIso,
    });
  }

  return {
    ok: true,
    alreadyClaimed: false,
    granted: true,
    grantedTl: starterAmount,
    nonBridgeableTl: nextLocked,
    seasonId,
    player,
  };
}

/**
 * Grants the one-time Ver 2.8 `+10.000 Tri Linh` starter capital outside of an existing Realm tx
 * (e.g. immediately upon `/updates v2.8` acknowledgement), degrading safely if Realm DB is unconfigured.
 */
export async function grantStarterTriLinhForV28(userId, deps = {}) {
  const cleanUid = String(userId ?? '').trim();
  if (!cleanUid) {
    throw makeRealmError('INVALID_USER_ID', 'userId is required');
  }
  assertNotPoolPassedAsTx(deps?.realmTx, 'deps.realmTx');
  const lockFn = deps?.withGlobalUserLock || withGlobalUserLock;

  return lockFn(cleanUid, async () => {
    if (isPgTx(deps?.realmTx)) {
      return grantStarterTriLinhInTx(deps.realmTx, cleanUid, deps);
    }
    if (deps?.tx && !isPgPoolLike(deps.tx)) {
      return grantStarterTriLinhInTx(deps.tx, cleanUid, deps);
    }

    const pool = tryResolveOptionalRealmPool(deps);
    if (!pool) {
      return { ok: true, granted: false, alreadyClaimed: false, grantedTl: 0, skipped: 'REALM_DB_NOT_CONFIGURED' };
    }

    try {
      return await withRealmTransaction(
        (txClient) => grantStarterTriLinhInTx(txClient, cleanUid, deps),
        { pool },
      );
    } catch (err) {
      if (deps?.pool || deps?.throwOnError) {
        throw err;
      }
      return {
        ok: false,
        granted: false,
        alreadyClaimed: false,
        grantedTl: 0,
        skipped: 'REALM_DB_UNAVAILABLE',
        error: err?.message || String(err),
      };
    }
  });
}

/**
 * One-way Discord `Linh Thạch -> Tri Linh` top-up (`10.000 LT = 2.000 TL`, min `500 LT`, multiple of `500`),
 * enforcing UTC+7 `2.000 TL/ngày` and `10.000 TL/tuần` caps, locking deposited Tri Linh inside
 * `meta.non_bridgeable_tl` (cannot withdraw back to Discord LT), and preserving cross-schema atomicity.
 */
export async function depositLinhThachToTriLinh(userId, rawLtAmount, idempotencyKey, deps = {}) {
  const cleanUid = String(userId ?? '').trim();
  if (!cleanUid) {
    throw makeRealmError('INVALID_USER_ID', 'userId is required');
  }
  const ltAmount = parseStrictPositiveSafeInt(rawLtAmount, 'INVALID_DEPOSIT_LT_AMOUNT', 'rawLtAmount');
  if (ltAmount < DEPOSIT_MIN_LT || ltAmount % DEPOSIT_MIN_LT !== 0) {
    throw makeRealmError(
      'INVALID_DEPOSIT_LT_AMOUNT',
      `rawLtAmount '${rawLtAmount}' must be >= ${DEPOSIT_MIN_LT} and a multiple of ${DEPOSIT_MIN_LT} LT (5 LT = 1 TL)`,
    );
  }
  const cleanIdemKey = String(idempotencyKey ?? '').trim();
  if (!cleanIdemKey) {
    throw makeRealmError('MISSING_IDEMPOTENCY_KEY', 'idempotencyKey is required');
  }
  validateManagedRealmTx(deps, 'deps.realmTx');

  const tlCredited = Math.floor(ltAmount / DEPOSIT_LT_PER_TL);
  const lockFn = deps?.withGlobalUserLock || withGlobalUserLock;

  return lockFn(cleanUid, async () => {
    const nowMs = toEpochMs(deps?.nowMs, Date.now());
    const nowIso = new Date(nowMs).toISOString();
    const dateKey = getVnDateKeyFromMs(nowMs);
    const weekKey = getVnMondayWeekKey(nowMs);
    const dayStartIso = new Date(Date.parse(`${dateKey}T00:00:00+07:00`)).toISOString();
    const weekStartIso = new Date(Date.parse(`${weekKey}T00:00:00+07:00`)).toISOString();

    if (await checkIdempotencySeen(deps?.idempotencyStore, cleanIdemKey)) {
      return {
        ok: true,
        alreadyProcessed: true,
        idempotencyKey: cleanIdemKey,
        userId: cleanUid,
        ltSpent: 0,
        tlCredited: 0,
      };
    }

    const executeDeposit = async (pgTx, onPublicDebited = null) => {
      let pgPlayer = null;
      let pgDailyLedgerTl = 0;
      let pgWeeklyLedgerTl = 0;

      if (pgTx && typeof deps?.creditRealmDeposit !== 'function') {
        const resolved = await ensurePlayerRowPg(pgTx, cleanUid, deps, nowIso);
        pgPlayer = resolved.player;
        if (!pgPlayer) {
          throw makeRealmError('PLAYER_NOT_FOUND', `player for user '${cleanUid}' not found`);
        }
      }

      if (pgTx) {
        const dupRes = await pgTx.query(
          `SELECT ledger_id, player_id, tx_type, meta FROM realm.economy_ledger WHERE ledger_id = $1 LIMIT 1;`,
          [cleanIdemKey],
        );
        const dupRow = dupRes?.rows?.[0];
        if (dupRow) {
          assertLedgerConflict(dupRow, DEPOSIT_TX_TYPE, pgPlayer?.player_id || null, cleanUid, cleanIdemKey);
          return {
            ok: true,
            alreadyProcessed: true,
            idempotencyKey: cleanIdemKey,
            userId: cleanUid,
            ltSpent: 0,
            tlCredited: 0,
          };
        }
      }

      let state;
      if (typeof deps?.fetchUserState === 'function') {
        state = await deps.fetchUserState(cleanUid, { dateKey, weekKey, nowMs, idempotencyKey: cleanIdemKey });
      } else if (pgTx && pgPlayer) {
        const capRes = await pgTx.query(
          `SELECT
             COALESCE(SUM(tl_delta) FILTER (WHERE created_at >= $2::timestamptz), 0) AS deposit_daily_tl,
             COALESCE(SUM(tl_delta) FILTER (WHERE created_at >= $3::timestamptz), 0) AS deposit_weekly_tl
           FROM realm.economy_ledger
           WHERE player_id = $1
             AND tx_type = 'lt_deposit_to_tl'
             AND tl_delta > 0
             AND created_at >= $3::timestamptz;`,
          [pgPlayer.player_id, dayStartIso, weekStartIso],
        );
        pgDailyLedgerTl = Math.max(0, Math.floor(Number(capRes?.rows?.[0]?.deposit_daily_tl || 0)));
        pgWeeklyLedgerTl = Math.max(0, Math.floor(Number(capRes?.rows?.[0]?.deposit_weekly_tl || 0)));
        const meta = unwrapPlayerMeta(pgPlayer.meta);
        const metaDailyTl = meta.deposit_day_key === dateKey
          ? Math.max(0, Math.floor(Number(meta.deposit_day_tl || 0)))
          : 0;
        const metaWeeklyTl = meta.deposit_week_key === weekKey
          ? Math.max(0, Math.floor(Number(meta.deposit_week_tl || 0)))
          : 0;
        state = {
          idempotencySeen: false,
          pureTl: Math.max(0, Math.floor(Number(pgPlayer.tri_linh || 0))),
          nonBridgeableTl: getPlayerNonBridgeableTl(meta),
          dailyDepositedTl: Math.max(pgDailyLedgerTl, metaDailyTl),
          weeklyDepositedTl: Math.max(pgWeeklyLedgerTl, metaWeeklyTl),
          depositDateKey: dateKey,
          depositWeekKey: weekKey,
        };
      } else {
        throw makeRealmError('DEPOSIT_DEPS_REQUIRED', 'fetchUserState or PG realmTx/pool is required');
      }

      if (!state) {
        throw makeRealmError('PLAYER_NOT_FOUND', `player state for '${cleanUid}' not found`);
      }
      if (state.idempotencySeen === true) {
        return {
          ok: true,
          alreadyProcessed: true,
          idempotencyKey: cleanIdemKey,
          userId: cleanUid,
          ltSpent: 0,
          tlCredited: 0,
        };
      }

      const isSameDay = !state.depositDateKey || state.depositDateKey === dateKey;
      const isSameWeek = !state.depositWeekKey || state.depositWeekKey === weekKey;
      const dailyUsedTl = isSameDay
        ? Math.max(0, Math.floor(Number(state.dailyDepositedTl ?? 0) || 0))
        : 0;
      const weeklyUsedTl = isSameWeek
        ? Math.max(0, Math.floor(Number(state.weeklyDepositedTl ?? 0) || 0))
        : 0;

      if (dailyUsedTl + tlCredited > DEPOSIT_DAILY_CAP_TL) {
        throw makeRealmError(
          'DEPOSIT_DAILY_CAP_EXCEEDED',
          `Vượt trần nạp Tri Linh ngày (${dailyUsedTl} + ${tlCredited} > ${DEPOSIT_DAILY_CAP_TL} TL/ngày)`,
        );
      }
      if (weeklyUsedTl + tlCredited > DEPOSIT_WEEKLY_CAP_TL) {
        throw makeRealmError(
          'DEPOSIT_WEEKLY_CAP_EXCEEDED',
          `Vượt trần nạp Tri Linh tuần (${weeklyUsedTl} + ${tlCredited} > ${DEPOSIT_WEEKLY_CAP_TL} TL/tuần)`,
        );
      }

      const prevPureTl = Math.max(0, Math.floor(Number(state.pureTl ?? state.tri_linh ?? 0) || 0));
      const prevNonBridgeableTl = Math.min(
        prevPureTl,
        Math.max(0, Math.floor(Number(state.nonBridgeableTl ?? 0) || 0)),
      );
      const dailyUsedAfter = dailyUsedTl + tlCredited;
      const weeklyUsedAfter = weeklyUsedTl + tlCredited;
      let newPureTl = prevPureTl + tlCredited;
      let newNonBridgeableTl = prevNonBridgeableTl + tlCredited;

      const creditPayload = {
        userId: cleanUid,
        idempotencyKey: cleanIdemKey,
        ltSpent: ltAmount,
        tlCredited,
        dateKey,
        weekKey,
        dailyUsedAfter,
        weeklyUsedAfter,
      };

      let realmCredited = false;
      if (typeof deps?.creditRealmDeposit === 'function') {
        const resCredit = await deps.creditRealmDeposit(creditPayload);
        if (resCredit && typeof resCredit === 'object') {
          if (resCredit.tri_linh != null) newPureTl = Number(resCredit.tri_linh);
          if (resCredit.nonBridgeableTl != null) newNonBridgeableTl = Number(resCredit.nonBridgeableTl);
        }
        realmCredited = true;
      } else if (pgTx && pgPlayer) {
        const ledgerIns = await pgTx.query(
          `INSERT INTO realm.economy_ledger (
             ledger_id, season_id, player_id, tx_type, tl_delta, lt_delta, is_pvp_spoils, meta, created_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, FALSE, $7::jsonb, $8::timestamptz)
           ON CONFLICT (ledger_id) DO NOTHING
           RETURNING ledger_id;`,
          [
            cleanIdemKey,
            pgPlayer.season_id,
            pgPlayer.player_id,
            DEPOSIT_TX_TYPE,
            tlCredited,
            -ltAmount,
            JSON.stringify({
              user_id: cleanUid,
              date_key: dateKey,
              week_key: weekKey,
              lt_spent: ltAmount,
              tl_credited: tlCredited,
              rate_lt_per_tl: DEPOSIT_LT_PER_TL,
              non_bridgeable: true,
            }),
            nowIso,
          ],
        );
        if (!ledgerIns?.rows?.length) {
          const conflictRes = await pgTx.query(
            `SELECT ledger_id, player_id, tx_type, meta FROM realm.economy_ledger WHERE ledger_id = $1 LIMIT 1;`,
            [cleanIdemKey],
          );
          assertLedgerConflict(conflictRes?.rows?.[0], DEPOSIT_TX_TYPE, pgPlayer.player_id, cleanUid, cleanIdemKey);
          return {
            ok: true,
            alreadyProcessed: true,
            idempotencyKey: cleanIdemKey,
            userId: cleanUid,
            ltSpent: 0,
            tlCredited: 0,
          };
        }

        const nextMeta = {
          ...unwrapPlayerMeta(pgPlayer.meta),
          non_bridgeable_tl: newNonBridgeableTl,
          deposit_day_key: dateKey,
          deposit_day_tl: dailyUsedAfter,
          deposit_week_key: weekKey,
          deposit_week_tl: weeklyUsedAfter,
        };
        const updRes = await pgTx.query(
          `UPDATE realm.players
           SET tri_linh = tri_linh + $1,
               meta = $2::jsonb,
               updated_at = $3::timestamptz
           WHERE player_id = $4
           RETURNING tri_linh, meta;`,
          [tlCredited, JSON.stringify(nextMeta), nowIso, pgPlayer.player_id],
        );
        if (updRes?.rows?.[0]) {
          newPureTl = Math.max(0, Math.floor(Number(updRes.rows[0].tri_linh ?? newPureTl)));
          newNonBridgeableTl = getPlayerNonBridgeableTl(updRes.rows[0].meta ?? nextMeta);
        }
        realmCredited = true;
      }

      try {
        if (typeof deps?.debitPublicLt === 'function') {
          const debitRes = await deps.debitPublicLt(cleanUid, ltAmount, {
            idempotencyKey: cleanIdemKey,
            tlCredited,
            dateKey,
            weekKey,
          });
          if (debitRes && typeof debitRes === 'object' && debitRes.ok === false) {
            const errCode = /INSUFFICIENT/i.test(String(debitRes.error || ''))
              ? 'INSUFFICIENT_DISCORD_LINH_THACH'
              : 'PUBLIC_LT_DEBIT_FAILED';
            throw makeRealmError(errCode, debitRes.error || 'debitPublicLt failed');
          }
        } else if (typeof deps?.adjustUserLinhThachAtomic === 'function') {
          const ltRes = await deps.adjustUserLinhThachAtomic(cleanUid, -ltAmount, { client: deps?.supabase });
          if (!ltRes?.ok) {
            const errCode = /INSUFFICIENT/i.test(String(ltRes?.error || ''))
              ? 'INSUFFICIENT_DISCORD_LINH_THACH'
              : 'PUBLIC_LT_DEBIT_FAILED';
            throw makeRealmError(errCode, ltRes?.error || 'adjustUserLinhThachAtomic failed');
          }
        } else {
          const ltRes = await adjustUserLinhThachAtomic(cleanUid, -ltAmount, { client: deps?.supabase });
          if (!ltRes?.ok) {
            const errCode = /INSUFFICIENT/i.test(String(ltRes?.error || ''))
              ? 'INSUFFICIENT_DISCORD_LINH_THACH'
              : 'PUBLIC_LT_DEBIT_FAILED';
            throw makeRealmError(errCode, ltRes?.error || 'adjustUserLinhThachAtomic failed');
          }
        }
        if (typeof onPublicDebited === 'function') {
          onPublicDebited(ltAmount);
        }
      } catch (err) {
        if (realmCredited && typeof deps?.refundRealmDeposit === 'function') {
          await runCheckedRollback(`refundRealmDeposit:${cleanIdemKey}`, () => deps.refundRealmDeposit(creditPayload), err);
        }
        throw err;
      }

      return {
        ok: true,
        alreadyProcessed: false,
        idempotencyKey: cleanIdemKey,
        userId: cleanUid,
        ltSpent: ltAmount,
        tlCredited,
        nonBridgeableTlAdded: tlCredited,
        newPureTl,
        newNonBridgeableTl,
        newBridgeablePureTl: Math.max(0, newPureTl - newNonBridgeableTl),
        dailyUsedTlAfter: dailyUsedAfter,
        dailyCapTl: DEPOSIT_DAILY_CAP_TL,
        weeklyUsedTlAfter: weeklyUsedAfter,
        weeklyCapTl: DEPOSIT_WEEKLY_CAP_TL,
        dateKey,
        weekKey,
      };
    };

    const reversePublicLtDebit = async (ltToRefund, targetErr) => {
      if (ltToRefund <= 0) return;
      await runCheckedRollback(
        `refundPublicLtAfterDepositRollback:${cleanIdemKey}`,
        () => (typeof deps.refundPublicLt === 'function'
          ? deps.refundPublicLt(cleanUid, ltToRefund, { rollbackOf: cleanIdemKey })
          : typeof deps.debitPublicLt === 'function'
            ? deps.debitPublicLt(cleanUid, -ltToRefund, { rollbackOf: cleanIdemKey })
            : typeof deps.adjustUserLinhThachAtomic === 'function'
              ? deps.adjustUserLinhThachAtomic(cleanUid, ltToRefund, { client: deps?.supabase })
              : adjustUserLinhThachAtomic(cleanUid, ltToRefund, { client: deps?.supabase })),
        targetErr,
      );
    };

    let result;
    let rolledBack = false;
    let deferIdemCommit = false;
    if (isPgTx(deps?.realmTx)) {
      let publicDebitedLt = 0;
      const compensatePublic = async (err = new Error('MANAGED_REALM_TX_ROLLED_BACK')) => {
        rolledBack = true;
        if (publicDebitedLt > 0) {
          const amt = publicDebitedLt;
          publicDebitedLt = 0;
          await reversePublicLtDebit(amt, err);
        }
        if (!result?.alreadyProcessed) {
          await rollbackIdempotencyKey(deps?.idempotencyStore, cleanIdemKey);
        }
      };
      if (typeof deps.onRealmRollback === 'function') {
        deps.onRealmRollback(compensatePublic);
      }
      if (typeof deps.onRealmCommit === 'function') {
        deferIdemCommit = true;
        deps.onRealmCommit(async () => {
          if (!rolledBack && !result?.alreadyProcessed) {
            await commitIdempotencyKey(deps?.idempotencyStore, cleanIdemKey);
          }
        });
      }
      try {
        result = await executeDeposit(deps.realmTx, (lt) => {
          publicDebitedLt += Number(lt || 0);
        });
      } catch (err) {
        await compensatePublic(err);
        throw err;
      }
    } else if (deps?.pool) {
      let publicDebitedLt = 0;
      try {
        result = await withRealmTransaction(
          (txClient) => executeDeposit(txClient, (lt) => {
            publicDebitedLt += Number(lt || 0);
          }),
          { pool: deps.pool },
        );
      } catch (err) {
        await reversePublicLtDebit(publicDebitedLt, err);
        throw err;
      }
    } else {
      result = await executeDeposit(null);
    }

    if (!rolledBack && !deferIdemCommit && !result?.alreadyProcessed) {
      await commitIdempotencyKey(deps?.idempotencyStore, cleanIdemKey);
    }
    return result;
  });
}

/**
 * Purchases an item from the Ver 2.8 Web Shop (`WEB_SHOP_ITEMS`), strictly banning
 * Dao Tinh / Hong Mong Tinh / Than Thach / Cuu Cuc items, enforcing weekly caps,
 * spending `pvpLootTl` first then `pureTl`, granting via `adjustInventoryQtyAtomic`,
 * and executing compensating rollback if the public grant fails.
 */
export async function purchaseWebShopItem(userId, itemId, idempotencyKey, deps = {}) {
  const cleanUid = String(userId ?? '').trim();
  if (!cleanUid) {
    throw makeRealmError('INVALID_USER_ID', 'userId is required');
  }
  const cleanItemId = String(itemId ?? '').trim();
  if (!cleanItemId) {
    throw makeRealmError('INVALID_WEB_SHOP_ITEM', 'itemId is required');
  }
  if (BANNED_WEB_SHOP_PATTERN.test(cleanItemId)) {
    throw makeRealmError(
      'BANNED_WEB_SHOP_ITEM',
      `item '${itemId}' is permanently banned from the Ver 2.8 Web Shop`,
    );
  }
  const item = Object.hasOwn(WEB_SHOP_ITEM_BY_ID, cleanItemId) ? WEB_SHOP_ITEM_BY_ID[cleanItemId] : null;
  if (!item) {
    throw makeRealmError('UNKNOWN_WEB_SHOP_ITEM', `item '${cleanItemId}' is not in WEB_SHOP_ITEMS`);
  }

  const cleanIdemKey = String(idempotencyKey ?? '').trim();
  if (!cleanIdemKey) {
    throw makeRealmError('MISSING_IDEMPOTENCY_KEY', 'idempotencyKey is required');
  }
  const qty = parseStrictPositiveSafeInt(deps?.qty ?? 1, 'INVALID_SHOP_QTY', 'qty');

  validateManagedRealmTx(deps, 'deps.realmTx');

  const lockFn = deps?.withGlobalUserLock || withGlobalUserLock;
  return lockFn(cleanUid, async () => {
    const nowMs = toEpochMs(deps?.nowMs, Date.now());
    const nowIso = new Date(nowMs).toISOString();
    const weekKey = getVnMondayWeekKey(nowMs);

    if (await checkIdempotencySeen(deps?.idempotencyStore, cleanIdemKey)) {
      return {
        ok: true,
        alreadyProcessed: true,
        idempotencyKey: cleanIdemKey,
        userId: cleanUid,
        itemId: item.itemId,
        qty: 0,
        totalCostTl: 0,
      };
    }

    const executePurchase = async (pgTx, onPublicGranted = null) => {
      let pgPlayer = null;
      if (pgTx && typeof deps?.debitRealmTl !== 'function') {
        const seasonId = deps.seasonId ? String(deps.seasonId) : null;
        const pRes = seasonId
          ? await pgTx.query(
              `SELECT * FROM realm.players WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`,
              [seasonId, cleanUid],
            )
          : await pgTx.query(
              `SELECT * FROM realm.players WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1 FOR UPDATE;`,
              [cleanUid],
            );
        pgPlayer = pRes?.rows?.[0] || null;
        if (!pgPlayer) {
          throw makeRealmError('PLAYER_NOT_FOUND', `player for user '${cleanUid}' not found`);
        }
      }

      if (pgTx) {
        const dupRes = await pgTx.query(
          `SELECT ledger_id, player_id, tx_type, meta FROM realm.economy_ledger WHERE ledger_id = $1 LIMIT 1;`,
          [cleanIdemKey],
        );
        const dupRow = dupRes?.rows?.[0];
        if (dupRow) {
          assertLedgerConflict(dupRow, SHOP_TX_TYPE, pgPlayer?.player_id || null, cleanUid, cleanIdemKey);
          return {
            ok: true,
            alreadyProcessed: true,
            idempotencyKey: cleanIdemKey,
            userId: cleanUid,
            itemId: item.itemId,
            qty: 0,
            totalCostTl: 0,
          };
        }
      }

      let state;
      if (typeof deps?.fetchUserState === 'function') {
        state = await deps.fetchUserState(cleanUid, { weekKey, itemId: cleanItemId, nowMs, idempotencyKey: cleanIdemKey });
      } else if (pgTx && pgPlayer) {
        const wkRes = await pgTx.query(
          `SELECT COALESCE(SUM((meta->>'qty')::integer), 0) AS bought_qty
           FROM realm.economy_ledger
           WHERE player_id = $1
             AND tx_type = 'web_shop_purchase'
             AND meta->>'item_id' = $2
             AND meta->>'week_key' = $3;`,
          [pgPlayer.player_id, item.itemId, weekKey],
        );
        state = {
          idempotencySeen: false,
          pureTl: Number(pgPlayer.tri_linh || 0),
          nonBridgeableTl: getPlayerNonBridgeableTl(pgPlayer.meta),
          pvpLootTl: Number(pgPlayer.pvp_spoils_tl || 0),
          weeklyShopPurchases: {
            [item.itemId]: Number(wkRes?.rows?.[0]?.bought_qty || 0),
          },
        };
      } else {
        throw makeRealmError('WEB_SHOP_DEPS_REQUIRED', 'fetchUserState or PG realmTx/pool is required');
      }

      if (!state) {
        throw makeRealmError('PLAYER_NOT_FOUND', `player state for '${cleanUid}' not found`);
      }
      if (state.idempotencySeen === true) {
        return {
          ok: true,
          alreadyProcessed: true,
          idempotencyKey: cleanIdemKey,
          userId: cleanUid,
          itemId: item.itemId,
          qty: 0,
          totalCostTl: 0,
        };
      }

      const isNewShopWeek = Boolean(state.weeklyShopWeek && state.weeklyShopWeek !== weekKey);
      const rawBought = state.weeklyShopPurchases && Object.hasOwn(state.weeklyShopPurchases, item.itemId)
        ? state.weeklyShopPurchases[item.itemId]
        : 0;
      const weeklyBought = isNewShopWeek
        ? 0
        : Math.max(0, Math.floor(Number(rawBought ?? 0) || 0));
      if (item.weeklyLimit > 0 && weeklyBought + qty > item.weeklyLimit) {
        throw makeRealmError(
          'WEB_SHOP_WEEKLY_LIMIT_EXCEEDED',
          `item '${item.itemId}' weekly limit ${item.weeklyLimit} exceeded (${weeklyBought} + ${qty})`,
        );
      }

      const totalCostTl = item.priceTl * qty;
      const pvpLootTl = Math.max(0, Math.floor(Number(state.pvpLootTl ?? state.pvp_spoils_tl ?? 0) || 0));
      const pureTl = Math.max(0, Math.floor(Number(state.pureTl ?? state.tri_linh ?? 0) || 0));

      if (pvpLootTl + pureTl < totalCostTl) {
        throw makeRealmError(
          'INSUFFICIENT_TRI_LINH',
          `need ${totalCostTl} Tri Linh for ${qty}x ${item.itemId}, have ${pvpLootTl + pureTl}`,
        );
      }

      let pvpSpent;
      let pureSpent;
      if (deps?.preferPureTlFirst) {
        pureSpent = Math.min(pureTl, totalCostTl);
        pvpSpent = totalCostTl - pureSpent;
      } else {
        pvpSpent = Math.min(pvpLootTl, totalCostTl);
        pureSpent = totalCostTl - pvpSpent;
      }

      const debitPayload = {
        userId: cleanUid,
        idempotencyKey: cleanIdemKey,
        itemId: item.itemId,
        category: item.category,
        qty,
        totalCostTl,
        pvpSpent,
        pureSpent,
        weekKey,
      };

      let realmDebited = false;
      if (typeof deps?.debitRealmTl === 'function') {
        await deps.debitRealmTl(debitPayload);
        realmDebited = true;
      } else if (pgTx && pgPlayer) {
        const ledgerIns = await pgTx.query(
          `INSERT INTO realm.economy_ledger (
             ledger_id, season_id, player_id, tx_type, tl_delta, lt_delta, is_pvp_spoils, meta, created_at
           )
           VALUES ($1, $2, $3, 'web_shop_purchase', $4, 0, $5, $6::jsonb, $7::timestamptz)
           ON CONFLICT (ledger_id) DO NOTHING
           RETURNING ledger_id;`,
          [
            cleanIdemKey,
            pgPlayer.season_id,
            pgPlayer.player_id,
            -totalCostTl,
            pvpSpent > 0 && pureSpent === 0,
            JSON.stringify({ user_id: cleanUid, item_id: item.itemId, category: item.category, qty, week_key: weekKey, pvpSpent, pureSpent }),
            nowIso,
          ],
        );
        if (!ledgerIns?.rows?.length) {
          const conflictRes = await pgTx.query(
            `SELECT ledger_id, player_id, tx_type, meta FROM realm.economy_ledger WHERE ledger_id = $1 LIMIT 1;`,
            [cleanIdemKey],
          );
          assertLedgerConflict(conflictRes?.rows?.[0], SHOP_TX_TYPE, pgPlayer.player_id, cleanUid, cleanIdemKey);
          return {
            ok: true,
            alreadyProcessed: true,
            idempotencyKey: cleanIdemKey,
            userId: cleanUid,
            itemId: item.itemId,
            qty: 0,
            totalCostTl: 0,
          };
        }
        const remainingPureTl = Math.max(0, Number(pgPlayer.tri_linh || 0) - pureSpent);
        const { nextMeta: nextShopMeta } = consumeNonBridgeableTlFromMeta(
          pgPlayer.meta,
          pureSpent,
          remainingPureTl,
        );
        const updRes = await pgTx.query(
          `UPDATE realm.players
           SET pvp_spoils_tl = pvp_spoils_tl - $1,
               tri_linh = tri_linh - $2,
               meta = $3::jsonb,
               updated_at = $4::timestamptz
           WHERE player_id = $5 AND pvp_spoils_tl >= $1 AND tri_linh >= $2
           RETURNING tri_linh, pvp_spoils_tl, meta;`,
          [pvpSpent, pureSpent, JSON.stringify(nextShopMeta), nowIso, pgPlayer.player_id],
        );
        if (!updRes?.rows?.length) {
          throw makeRealmError('INSUFFICIENT_TRI_LINH', 'concurrent shop debit failed');
        }
        realmDebited = true;
      }

      try {
        if (typeof deps?.grantPublicItem === 'function') {
          const grantRes = await deps.grantPublicItem(cleanUid, item, qty, { idempotencyKey: cleanIdemKey });
          if (grantRes && typeof grantRes === 'object' && grantRes.ok === false) {
            throw makeRealmError('PUBLIC_ITEM_GRANT_FAILED', grantRes.error || 'grantPublicItem failed');
          }
          if (typeof onPublicGranted === 'function') onPublicGranted(true);
        } else if (typeof deps?.grantShopItem === 'function') {
          const grantRes = await deps.grantShopItem(cleanUid, item.itemId, qty, { idempotencyKey: cleanIdemKey, item });
          if (grantRes && typeof grantRes === 'object' && grantRes.ok === false) {
            throw makeRealmError('PUBLIC_ITEM_GRANT_FAILED', grantRes.error || 'grantShopItem failed');
          }
          if (typeof onPublicGranted === 'function') onPublicGranted(true);
        } else {
          const invRes = await adjustInventoryQtyAtomic(
            cleanUid,
            item.itemId,
            item.category || 'consumable',
            qty,
            null,
            { client: deps?.supabase },
          );
          if (!invRes?.ok) {
            throw makeRealmError('PUBLIC_ITEM_GRANT_FAILED', invRes?.error || 'adjustInventoryQtyAtomic failed');
          }
          if (typeof onPublicGranted === 'function') onPublicGranted(true);
        }
      } catch (err) {
        if (realmDebited && typeof deps?.refundRealmTl === 'function') {
          await runCheckedRollback(`refundShopRealmTl:${cleanIdemKey}`, () => deps.refundRealmTl(debitPayload), err);
        }
        throw err;
      }

      return {
        ok: true,
        alreadyProcessed: false,
        idempotencyKey: cleanIdemKey,
        userId: cleanUid,
        itemId: item.itemId,
        category: item.category,
        qty,
        totalCostTl,
        pvpSpoilsSpentTl: pvpSpent,
        pureTlSpentTl: pureSpent,
        weeklyBoughtAfter: weeklyBought + qty,
        weeklyLimit: item.weeklyLimit,
        weekKey,
      };
    };

    const reverseShopPublic = async (targetErr) => {
      await runCheckedRollback(
        `reverseShopPublicGrant:${cleanIdemKey}`,
        () => (typeof deps.refundPublicItem === 'function'
          ? deps.refundPublicItem(cleanUid, item, qty, { rollbackOf: cleanIdemKey })
          : adjustInventoryQtyAtomic(cleanUid, item.itemId, item.category || 'consumable', -qty, null, { client: deps?.supabase })),
        targetErr,
      );
    };

    let result;
    let rolledBack = false;
    let deferIdemCommit = false;
    if (isPgTx(deps?.realmTx)) {
      let grantedPublicItem = false;
      const compensatePublic = async (err = new Error('MANAGED_REALM_TX_ROLLED_BACK')) => {
        rolledBack = true;
        if (grantedPublicItem) {
          grantedPublicItem = false;
          await reverseShopPublic(err);
        }
        if (!result?.alreadyProcessed) {
          await rollbackIdempotencyKey(deps?.idempotencyStore, cleanIdemKey);
        }
      };
      if (typeof deps.onRealmRollback === 'function') {
        deps.onRealmRollback(compensatePublic);
      }
      if (typeof deps.onRealmCommit === 'function') {
        deferIdemCommit = true;
        deps.onRealmCommit(async () => {
          if (!rolledBack && !result?.alreadyProcessed) {
            await commitIdempotencyKey(deps?.idempotencyStore, cleanIdemKey);
          }
        });
      }
      try {
        result = await executePurchase(deps.realmTx, () => {
          grantedPublicItem = true;
        });
      } catch (err) {
        await compensatePublic(err);
        throw err;
      }
    } else if (deps?.pool) {
      let grantedPublicItem = false;
      try {
        result = await withRealmTransaction(
          (txClient) => executePurchase(txClient, () => {
            grantedPublicItem = true;
          }),
          { pool: deps.pool },
        );
      } catch (err) {
        if (grantedPublicItem) {
          await reverseShopPublic(err);
        }
        throw err;
      }
    } else {
      result = await executePurchase(null);
    }

    if (!rolledBack && !deferIdemCommit && !result?.alreadyProcessed) {
      await commitIdempotencyKey(deps?.idempotencyStore, cleanIdemKey);
    }
    return result;
  });
}
