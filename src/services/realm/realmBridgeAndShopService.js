/**
 * src/services/realm/realmBridgeAndShopService.js
 * Progressive Tri Linh -> Linh Thach Bridge (`60k/120k/180k/225k` weekly caps,
 * `1.25 -> 1.65 -> 2.05 -> 2.50` tiered brackets), 60% PvP spoils burn (cannot bridge),
 * Activity Seal (-65% cap if missing >=30d Discord / >=14d Bot / >=4 active days),
 * 70% Operating Floor penalty (`10 TL = 1 LT`, 35% reserve burn, -2 Citadel Lv, 7d lock),
 * Web Shop (strictly zero Dao Tinh / Hong Mong Tinh / Than Thach / Cuu Cuc),
 * and atomic cross-schema execution with `withGlobalUserLock` + DB idempotency + rollback.
 */

import {
  BRIDGE_BRACKETS,
  CITADEL_LEVELS,
  ECONOMY_TIERS,
  WEB_SHOP_ITEM_BY_ID,
} from '../../data/v28RealmCatalog.js';
import {
  adjustInventoryQtyAtomic,
  adjustUserLinhThachAtomic,
} from '../../utils/atomicLedger.js';
import { withGlobalUserLock } from '../../utils/userMutex.js';
import { withRealmTransaction } from './realmDbService.js';
import { makeRealmError, toEpochMs } from './realmLogisticsEngine.js';
import { getVnMondayWeekKey } from './realmMineService.js';

export const OPERATING_FLOOR_RATIO = 0.70;
export const OPERATING_FLOOR_PENALTY_RATE = 10;
export const OPERATING_FLOOR_RESERVE_BURN_RATIO = 0.35;
export const BRIDGE_LOCK_DAYS = 7;
export const PVP_LOOT_BURN_RATIO = 0.60;

const MS_PER_DAY = 86_400_000;
const BANNED_WEB_SHOP_PATTERN = /dao_tinh|hong_mong_tinh|hong_mong|than_thach|cuu_cuc|signature|^sig_/i;

function isPgTx(tx) {
  return Boolean(tx && typeof tx.query === 'function');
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

async function fetchPgPlayerAndBridgeLock(tx, cleanUid, deps) {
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
  const meta = player.meta || {};
  return {
    player,
    citadel,
    state: {
      idempotencySeen: false,
      tier: player.econ_tier || 'casual',
      pureTl: Number(player.tri_linh || 0),
      pvpLootTl: Number(player.pvp_spoils_tl || 0),
      weeklyGrossTl: meta.weekly_gross_tl ?? null,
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
      if (pgTx) {
        const dupRes = await pgTx.query(
          `SELECT ledger_id FROM realm.economy_ledger WHERE ledger_id = $1 LIMIT 1;`,
          [cleanIdemKey],
        );
        if (dupRes?.rows?.length) {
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

      let pgMeta = null;
      let state;
      if (pgTx && typeof deps?.debitRealmTl !== 'function') {
        pgMeta = await fetchPgPlayerAndBridgeLock(pgTx, cleanUid, deps);
      }
      if (typeof deps?.fetchUserState === 'function') {
        state = await deps.fetchUserState(cleanUid, { weekKey, nowMs, idempotencyKey: cleanIdemKey });
      } else if (pgMeta) {
        state = pgMeta.state;
      } else if (pgTx) {
        pgMeta = await fetchPgPlayerAndBridgeLock(pgTx, cleanUid, deps);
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
      const tierMeta = ECONOMY_TIERS[tierKey] || ECONOMY_TIERS.casual;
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

      if (tlAmount > pureTl) {
        if (pureTl === 0 && pvpLootTl >= tlAmount) {
          throw makeRealmError('PVP_LOOT_CANNOT_BRIDGE_LT', 'PvP spoils cannot be bridged to Linh Thach');
        }
        throw makeRealmError(
          'INSUFFICIENT_PURE_TRI_LINH',
          `need ${tlAmount} pure Tri Linh, have ${pureTl}`,
        );
      }

      const remainingCapLt = Math.max(0, effectiveCapLt - alreadyClaimedLt);
      if (remainingCapLt <= 0) {
        throw makeRealmError('WEEKLY_BRIDGE_CAP_REACHED', `weekly bridge cap ${effectiveCapLt} LT reached`);
      }

      const floorReserveRequiredTl = state.floorReserveRequiredTl != null
        ? Math.max(0, Math.floor(Number(state.floorReserveRequiredTl)))
        : (state.weeklyGrossTl != null ? Math.floor(Number(state.weeklyGrossTl) * OPERATING_FLOOR_RATIO) : 0);

      const breachedOperatingFloor = floorReserveRequiredTl > 0 && (pureTl - tlAmount) < floorReserveRequiredTl;

      let ltOut;
      let tlConsumed;
      let reserveBurnedTl = 0;
      let citadelLevelDelta = 0;
      let bridgeLockedUntil = null;

      if (breachedOperatingFloor) {
        ltOut = Math.min(remainingCapLt, Math.floor(tlAmount / OPERATING_FLOOR_PENALTY_RATE));
        tlConsumed = tlAmount;
        const remainingReserveAfterWithdraw = Math.max(0, pureTl - tlConsumed);
        reserveBurnedTl = Math.floor(remainingReserveAfterWithdraw * OPERATING_FLOOR_RESERVE_BURN_RATIO);
        citadelLevelDelta = -2;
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
            JSON.stringify({ weekKey, breachedOperatingFloor, reserveBurnedTl, citadelLevelDelta }),
            nowIso,
          ],
        );
        if (!ledgerRes?.rows?.length) {
          return {
            ok: true,
            alreadyProcessed: true,
            idempotencyKey: cleanIdemKey,
            userId: cleanUid,
            ltOut: 0,
            tlConsumed: 0,
          };
        }

        const nextMeta = {
          ...(pgMeta.player.meta || {}),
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
          const nextDefPower = CITADEL_LEVELS[nextLv]?.def ?? 300;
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

      await commitIdempotencyKey(deps?.idempotencyStore, cleanIdemKey);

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
        breachedOperatingFloor,
        citadelLevelDelta,
        bridgeLockedUntil,
        weekKey,
      };
    };

    if (isPgTx(deps?.realmTx)) {
      return executeInsideRealm(deps.realmTx);
    }
    if (deps?.pool) {
      let publicCreditedLt = 0;
      try {
        return await withRealmTransaction(
          (txClient) => executeInsideRealm(txClient, (lt) => {
            publicCreditedLt += Number(lt || 0);
          }),
          { pool: deps.pool },
        );
      } catch (err) {
        if (publicCreditedLt > 0) {
          await runCheckedRollback(
            `reversePublicLtAfterCommitError:${cleanIdemKey}`,
            () => (typeof deps.creditPublicLt === 'function'
              ? deps.creditPublicLt(cleanUid, -publicCreditedLt, { rollbackOf: cleanIdemKey })
              : adjustUserLinhThachAtomic(cleanUid, -publicCreditedLt, { client: deps?.supabase })),
            err,
          );
        }
        throw err;
      }
    }

    return executeInsideRealm(null);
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
  if (!cleanItemId || BANNED_WEB_SHOP_PATTERN.test(cleanItemId)) {
    throw makeRealmError(
      'BANNED_WEB_SHOP_ITEM',
      `item '${itemId}' is permanently banned from the Ver 2.8 Web Shop`,
    );
  }
  const item = WEB_SHOP_ITEM_BY_ID[cleanItemId];
  if (!item) {
    throw makeRealmError('UNKNOWN_WEB_SHOP_ITEM', `item '${cleanItemId}' is not in WEB_SHOP_ITEMS`);
  }

  const cleanIdemKey = String(idempotencyKey ?? '').trim();
  if (!cleanIdemKey) {
    throw makeRealmError('MISSING_IDEMPOTENCY_KEY', 'idempotencyKey is required');
  }
  const qty = parseStrictPositiveSafeInt(deps?.qty ?? 1, 'INVALID_SHOP_QTY', 'qty');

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
      if (pgTx) {
        const dupRes = await pgTx.query(
          `SELECT ledger_id FROM realm.economy_ledger WHERE ledger_id = $1 LIMIT 1;`,
          [cleanIdemKey],
        );
        if (dupRes?.rows?.length) {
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
      const weeklyBought = isNewShopWeek
        ? 0
        : Math.max(0, Math.floor(Number(state.weeklyShopPurchases?.[item.itemId] ?? 0) || 0));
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

      const pvpSpent = deps?.preferPureTlFirst ? 0 : Math.min(pvpLootTl, totalCostTl);
      const pureSpent = totalCostTl - pvpSpent;
      if (pureSpent > pureTl) {
        throw makeRealmError('INSUFFICIENT_TRI_LINH', `need ${pureSpent} pure Tri Linh, have ${pureTl}`);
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
            JSON.stringify({ item_id: item.itemId, category: item.category, qty, week_key: weekKey, pvpSpent, pureSpent }),
            nowIso,
          ],
        );
        if (!ledgerIns?.rows?.length) {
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
        const updRes = await pgTx.query(
          `UPDATE realm.players
           SET pvp_spoils_tl = pvp_spoils_tl - $1,
               tri_linh = tri_linh - $2,
               updated_at = $3::timestamptz
           WHERE player_id = $4 AND pvp_spoils_tl >= $1 AND tri_linh >= $2
           RETURNING tri_linh, pvp_spoils_tl;`,
          [pvpSpent, pureSpent, nowIso, pgPlayer.player_id],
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

      await commitIdempotencyKey(deps?.idempotencyStore, cleanIdemKey);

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

    if (isPgTx(deps?.realmTx)) {
      return executePurchase(deps.realmTx);
    }
    if (deps?.pool) {
      let grantedPublicItem = false;
      try {
        return await withRealmTransaction(
          (txClient) => executePurchase(txClient, () => {
            grantedPublicItem = true;
          }),
          { pool: deps.pool },
        );
      } catch (err) {
        if (grantedPublicItem) {
          await runCheckedRollback(
            `reverseShopPublicGrant:${cleanIdemKey}`,
            () => (typeof deps.refundPublicItem === 'function'
              ? deps.refundPublicItem(cleanUid, item, qty, { rollbackOf: cleanIdemKey })
              : adjustInventoryQtyAtomic(cleanUid, item.itemId, item.category || 'consumable', -qty, null, { client: deps?.supabase })),
            err,
          );
        }
        throw err;
      }
    }

    return executePurchase(null);
  });
}
