/**
 * src/services/realm/realmTradeService.js
 * Regional Trade City pricing (1.4x-1.7x high-demand goods, Biome 16 1.7x food,
 * Imperial Capital tax & Biome 8 Coastal +10% negotiation bonus), strict Pure Tri Linh
 * payout (`tri_linh`), Auto-Trade price band evaluation, 4h manual negotiation timeout
 * with prestige/favorability penalties, and Trade City Alliances / Contracts / Mercenaries.
 */

import crypto from 'node:crypto';
import pg from 'pg';
import {
  BIOMES_BY_ID,
  REFINED_GOOD_BY_ID,
} from '../../data/v28RealmCatalog.js';
import { getSeasonStageState } from './realmCitadelService.js';
import {
  consumeNonBridgeableTlFromMeta,
  planInternalTriLinhDebit,
  unwrapPlayerMeta,
} from './realmBridgeAndShopService.js';
import { getVnMondayWeekKey } from './realmMineService.js';
import {
  makeRealmError,
  toEpochMs,
} from './realmLogisticsEngine.js';

export const NEGOTIATION_TIMEOUT_MS = 4 * 3_600_000;
export const TRADE_ALLIANCE_MIN_STAGE = 2;
export const DEFAULT_ALLIANCE_FAVORABILITY_MIN = 20;
export const DEFAULT_CITY_FAVORABILITY = 15;
export const TRADE_GIFT_COST_TL = 300;
export const TRADE_GIFT_FAVORABILITY_GAIN = 5;
export const TRADE_CARAVAN_FAVORABILITY_GAIN = 5;

const VALID_NEGOTIATION_ACTIONS = new Set(['accept', 'reject', 'counter', 'wait_expired']);
const VALID_DIPLOMACY_TYPES = new Set(['alliance', 'long_term_contract', 'hire_mercenaries']);

const MERCENARY_QUALITY_BY_BIOME = Object.freeze({
  19: { tier: 'elite', qualityMult: 1.35, unitType: 'infantry', unitCostTl: 65 },
  20: { tier: 'elite', qualityMult: 1.35, unitType: 'shield', unitCostTl: 80 },
  1: { tier: 'veteran', qualityMult: 1.25, unitType: 'cavalry', unitCostTl: 85 },
  2: { tier: 'veteran', qualityMult: 1.25, unitType: 'shield', unitCostTl: 72 },
  18: { tier: 'veteran', qualityMult: 1.25, unitType: 'mage', unitCostTl: 95 },
  0: { tier: 'elite', qualityMult: 1.30, unitType: 'siege', unitCostTl: 120 },
});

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

function assertNotPoolPassedAsTx(tx) {
  if (isPgPoolLike(tx)) {
    throw makeRealmError('REALM_POOL_PASSED_AS_TX', 'pg.Pool cannot be passed as tx; pass a transaction client');
  }
}

function parseStrictBiomeId(rawBiomeId) {
  const isValidType = typeof rawBiomeId === 'number' || (typeof rawBiomeId === 'string' && rawBiomeId.trim() !== '');
  const id = isValidType ? Number(rawBiomeId) : NaN;
  if (!Number.isInteger(id) || !Object.hasOwn(BIOMES_BY_ID, id)) {
    throw makeRealmError('INVALID_BIOME_ID', `biomeId '${rawBiomeId}' must be an integer 0..20`);
  }
  return id;
}

function parseStrictPositiveInt(rawVal, errorCode, label) {
  const isValidType = typeof rawVal === 'number' || (typeof rawVal === 'string' && rawVal.trim() !== '');
  const num = isValidType ? Number(rawVal) : NaN;
  if (!Number.isSafeInteger(num) || num <= 0) {
    throw makeRealmError(errorCode, `${label} '${rawVal}' must be a positive safe integer`);
  }
  return num;
}

function normalizeLabel(raw) {
  return String(raw || '')
    .normalize('NFC')
    .replace(/\([^)]*\)/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function matchBiomeDemand(biomeId, biome, good) {
  const demands = Array.isArray(biome?.demands) ? biome.demands : [];
  const normGoodName = normalizeLabel(good.name);
  let matched = false;
  let explicit17x = false;

  if (biomeId === 0 && good.tier >= 3 && good.id !== 'ref_44_dong_tien_tri_linh') {
    matched = true;
  }

  for (const rawDemand of demands) {
    const rawStr = String(rawDemand || '');
    const normDemand = normalizeLabel(rawStr);
    if (!normDemand) continue;
    const isMatch = (
      normGoodName === normDemand
      || good.id === rawStr.trim()
      || (normDemand.length >= 6 && normGoodName.startsWith(normDemand))
    );
    if (isMatch) {
      matched = true;
      if (/1\.7x/i.test(rawStr)) {
        explicit17x = true;
      }
    }
  }

  return { isHighDemand: matched, explicit17x };
}

function findMockPlayer(tx, userId) {
  const uid = String(userId);
  if (tx?.player && String(tx.player.user_id) === uid) return tx.player;
  if (Array.isArray(tx?.players)) {
    return tx.players.find((p) => p && (String(p.user_id) === uid || String(p.player_id) === uid)) || null;
  }
  return null;
}

async function resolvePlayerForUpdatePg(tx, uid, opts = {}) {
  const seasonId = opts.seasonId ? String(opts.seasonId) : null;
  const res = seasonId
    ? await tx.query(
        `SELECT * FROM realm.players WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`,
        [seasonId, uid],
      )
    : await tx.query(
        `SELECT * FROM realm.players WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1 FOR UPDATE;`,
        [uid],
      );
  const player = res?.rows?.[0] || null;
  if (!player) {
    throw makeRealmError('PLAYER_NOT_FOUND', `player for user '${uid}' not found`);
  }
  return player;
}

async function resolveExplicitSeasonStage(tx, opts = {}, nowMs = Date.now()) {
  if (opts.seasonStage !== undefined && opts.seasonStage !== null) {
    return Math.floor(Number(opts.seasonStage));
  }
  if (opts.currentStage !== undefined && opts.currentStage !== null) {
    return Math.floor(Number(opts.currentStage));
  }
  if (opts.seasonStartedAt !== undefined && opts.seasonStartedAt !== null) {
    return getSeasonStageState(opts.seasonStartedAt, nowMs).stage;
  }
  if (tx?.seasonStage !== undefined && tx?.seasonStage !== null) {
    return Math.floor(Number(tx.seasonStage));
  }
  const mockSeason = opts.season || tx?.season || null;
  if (mockSeason) {
    const exp = mockSeason.current_stage != null ? Math.floor(Number(mockSeason.current_stage)) : 1;
    const elp = mockSeason.starts_at != null ? getSeasonStageState(mockSeason.starts_at, nowMs).stage : 1;
    return Math.max(exp, elp);
  }
  if (isPgTx(tx)) {
    const sRes = opts.seasonId
      ? await tx.query(
          `SELECT current_stage, starts_at FROM realm.seasons WHERE season_id = $1 LIMIT 1;`,
          [String(opts.seasonId)],
        )
      : await tx.query(
          `SELECT current_stage, starts_at FROM realm.seasons WHERE status = 'active' ORDER BY starts_at DESC LIMIT 1;`,
        );
    const sRow = sRes?.rows?.[0];
    if (sRow) {
      const exp = sRow.current_stage != null ? Math.floor(Number(sRow.current_stage)) : 1;
      const elp = sRow.starts_at != null ? getSeasonStageState(sRow.starts_at, nowMs).stage : 1;
      return Math.max(exp, elp);
    }
  }
  return null;
}

/**
 * Computes regional trade city sale multiplier for a refined good (`1.4x-1.7x` for demanded goods,
 * `1.0x-1.15x` base, plus Biome 8 Coastal +10% negotiation bonus, civic bonus, and Capital tax/alliance rules).
 */
export function computeRegionalDemandMultiplier(biomeId, refinedItemId, opts = {}) {
  const bId = parseStrictBiomeId(biomeId);
  const biome = BIOMES_BY_ID[bId];
  const itemKey = String(refinedItemId ?? '').trim();
  const good = Object.hasOwn(REFINED_GOOD_BY_ID, itemKey) ? REFINED_GOOD_BY_ID[itemKey] : null;
  if (!good) {
    throw makeRealmError('UNKNOWN_REFINED_GOOD', `refinedItemId '${refinedItemId}' is not in REFINED_GOOD_BY_ID`);
  }

  const { isHighDemand, explicit17x } = matchBiomeDemand(bId, biome, good);
  let baseDemandMult;
  if (isHighDemand) {
    if (explicit17x) {
      baseDemandMult = 1.7;
    } else if (bId === 0) {
      baseDemandMult = good.tier >= 4 ? 1.7 : good.tier === 3 ? 1.55 : 1.5;
    } else {
      baseDemandMult = good.tier >= 4 ? 1.65 : good.tier === 3 ? 1.58 : good.tier === 2 ? 1.5 : 1.45;
      if (bId === 10 && good.sub === 'Xa Xỉ') {
        baseDemandMult = Math.min(1.7, Number((baseDemandMult + 0.15).toFixed(4)));
      }
    }
  } else {
    baseDemandMult = good.tier >= 3 ? 1.15 : good.tier === 2 ? 1.08 : 1.0;
    if (bId === 10 && good.sub === 'Xa Xỉ') {
      baseDemandMult = Math.min(1.15, Number((baseDemandMult + 0.07).toFixed(4)));
    }
  }

  const tradeFacilityBonus = Math.min(
    10,
    Math.max(0, Number(opts.tradeBonusPct ?? opts.tradeFacilityBonusPct ?? 0) || 0),
  );
  const coastalBonus = bId === 8 ? 10 : 0;
  const negotiationBonusPct = Number((tradeFacilityBonus + coastalBonus).toFixed(4));
  const isAllied = Boolean(opts.isAllied);
  const hasMerchantPass = Boolean(opts.hasMerchantPass);
  const allianceBonusPct = isAllied ? 8 : 0;
  const bonusMult = 1 + (negotiationBonusPct + allianceBonusPct) / 100;

  let taxRate = 0;
  if (bId === 0) {
    taxRate = (isAllied || hasMerchantPass) ? 0.03 : 0.12;
  } else if (!isAllied && opts.taxRate != null) {
    taxRate = Math.max(0, Math.min(0.5, Number(opts.taxRate) || 0));
  }

  const multiplier = Number((baseDemandMult * bonusMult * (1 - taxRate)).toFixed(4));
  const unitPriceTl = Math.max(1, Math.round(good.basePriceTl * multiplier));

  return {
    biomeId: bId,
    biomeName: biome.name,
    cityName: biome.city,
    refinedItemId: good.id,
    itemName: good.name,
    basePriceTl: good.basePriceTl,
    isHighDemand,
    baseDemandMult,
    tradeFacilityBonusPct: tradeFacilityBonus,
    coastalBonusPct: coastalBonus,
    negotiationBonusPct,
    allianceBonusPct,
    taxRate,
    multiplier,
    unitPriceTl,
  };
}

/**
 * Sells refined goods at a Regional Trade City (or Imperial Capital), crediting pure `tri_linh`
 * (never `pvp_spoils_tl`) with optional PG `FOR UPDATE` locking and `economy_ledger` logging.
 */
export async function executeTradeAtRegionalCity(tx, userId, biomeId, refinedItemId, qty, opts = {}) {
  assertNotPoolPassedAsTx(tx);
  const cleanUid = String(userId ?? '').trim();
  if (!cleanUid) {
    throw makeRealmError('INVALID_USER_ID', 'userId is required');
  }
  const bId = parseStrictBiomeId(biomeId);
  const cleanQty = parseStrictPositiveInt(qty, 'INVALID_TRADE_QTY', 'qty');
  const nowMs = toEpochMs(opts.nowMs, Date.now());
  const nowIso = new Date(nowMs).toISOString();
  const idempotencyKey = opts.idempotencyKey ? String(opts.idempotencyKey).trim() : null;

  let player = null;
  let seasonId = String(opts.seasonId || 'season_1');

  if (isPgTx(tx)) {
    player = await resolvePlayerForUpdatePg(tx, cleanUid, opts);
    seasonId = String(player.season_id || seasonId);
  } else {
    player = findMockPlayer(tx, cleanUid);
    if (player?.season_id) seasonId = String(player.season_id);
  }

  const cleanMeta = unwrapPlayerMeta(player?.meta);
  const playerAlliances = cleanMeta.alliances || {};
  const isAllied = opts.isAllied ?? (Object.hasOwn(playerAlliances, String(bId)) && Boolean(playerAlliances[String(bId)]?.allied));
  const hasMerchantPass = opts.hasMerchantPass ?? Boolean(cleanMeta.has_merchant_pass);
  const tradeBonusPct = opts.tradeBonusPct ?? Number(cleanMeta.trade_bonus_pct || 0);

  const demand = computeRegionalDemandMultiplier(bId, refinedItemId, {
    ...opts,
    isAllied,
    hasMerchantPass,
    tradeBonusPct,
  });
  const pureTlEarned = Math.floor(demand.basePriceTl * demand.multiplier * cleanQty);

  const buildAlreadyProcessedResult = () => ({
    ok: true,
    alreadyProcessed: true,
    userId: cleanUid,
    biomeId: bId,
    cityName: demand.cityName,
    refinedItemId: demand.refinedItemId,
    qty: 0,
    demandMultiplier: demand.multiplier,
    isHighDemand: demand.isHighDemand,
    unitPriceTl: demand.unitPriceTl,
    pureTlEarned: 0,
    tlBucket: 'tri_linh',
    isPvpSpoils: false,
    newTriLinh: Number(player.tri_linh || 0),
  });

  if (isPgTx(tx) && idempotencyKey) {
    const dupCheck = await tx.query(
      `SELECT ledger_id, player_id, tx_type FROM realm.economy_ledger WHERE ledger_id = $1 LIMIT 1;`,
      [idempotencyKey],
    );
    const dupRow = dupCheck?.rows?.[0];
    if (dupRow) {
      if (dupRow.player_id !== player.player_id || dupRow.tx_type !== 'regional_trade') {
        throw makeRealmError('IDEMPOTENCY_KEY_CONFLICT', `idempotencyKey '${idempotencyKey}' already belongs to another player or tx_type`);
      }
      return buildAlreadyProcessedResult();
    }
  }

  let pgCitadel = null;
  let pgNextInv = null;
  if (opts.deductInventory === true || opts.requireInventory === true) {
    if (isPgTx(tx)) {
      const citRes = opts.citadelId
        ? await tx.query(
            `SELECT citadel_id, inventory_json FROM realm.citadels WHERE citadel_id = $1 AND user_id = $2 FOR UPDATE;`,
            [String(opts.citadelId), cleanUid],
          )
        : await tx.query(
            `SELECT citadel_id, inventory_json FROM realm.citadels WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`,
            [seasonId, cleanUid],
          );
      pgCitadel = citRes?.rows?.[0] || null;
      if (!pgCitadel) {
        throw makeRealmError('CITADEL_NOT_FOUND', `no citadel found for user '${cleanUid}'`);
      }
      const inv = { ...(pgCitadel.inventory_json || {}) };
      const available = Math.max(0, Math.floor(Number(Object.hasOwn(inv, demand.refinedItemId) ? inv[demand.refinedItemId] : 0)));
      if (available < cleanQty) {
        throw makeRealmError(
          'INSUFFICIENT_TRADE_GOODS',
          `need ${cleanQty} of ${demand.refinedItemId}, have ${available}`,
        );
      }
      inv[demand.refinedItemId] = available - cleanQty;
      pgNextInv = inv;
    } else {
      const cit = opts.citadel || tx?.citadel || null;
      if (!cit || !cit.inventory_json) {
        throw makeRealmError('INSUFFICIENT_TRADE_GOODS', `no inventory available for ${demand.refinedItemId}`);
      }
      const available = Math.max(0, Math.floor(Number(Object.hasOwn(cit.inventory_json, demand.refinedItemId) ? cit.inventory_json[demand.refinedItemId] : 0)));
      if (available < cleanQty) {
        throw makeRealmError(
          'INSUFFICIENT_TRADE_GOODS',
          `need ${cleanQty} of ${demand.refinedItemId}, have ${available}`,
        );
      }
      cit.inventory_json[demand.refinedItemId] = available - cleanQty;
    }
  }

  if (isPgTx(tx) && idempotencyKey) {
    const ledgerIns = await tx.query(
      `INSERT INTO realm.economy_ledger (
         ledger_id, season_id, player_id, tx_type, tl_delta, lt_delta, is_pvp_spoils, meta, created_at
       )
       VALUES ($1, $2, $3, 'regional_trade', $4, 0, FALSE, $5::jsonb, $6::timestamptz)
       ON CONFLICT (ledger_id) DO NOTHING
       RETURNING ledger_id;`,
      [
        idempotencyKey,
        seasonId,
        player.player_id,
        pureTlEarned,
        JSON.stringify({ biomeId: bId, refinedItemId: demand.refinedItemId, qty: cleanQty, multiplier: demand.multiplier }),
        nowIso,
      ],
    );
    if (!ledgerIns?.rows?.length) {
      const conflictRes = await tx.query(
        `SELECT ledger_id, player_id, tx_type FROM realm.economy_ledger WHERE ledger_id = $1 LIMIT 1;`,
        [idempotencyKey],
      );
      const conflictRow = conflictRes?.rows?.[0];
      if (conflictRow && (conflictRow.player_id !== player.player_id || conflictRow.tx_type !== 'regional_trade')) {
        throw makeRealmError('IDEMPOTENCY_KEY_CONFLICT', `idempotencyKey '${idempotencyKey}' already belongs to another player or tx_type`);
      }
      return buildAlreadyProcessedResult();
    }
  }

  if (isPgTx(tx) && pgCitadel && pgNextInv) {
    await tx.query(
      `UPDATE realm.citadels SET inventory_json = $1::jsonb, updated_at = $2::timestamptz WHERE citadel_id = $3;`,
      [JSON.stringify(pgNextInv), nowIso, pgCitadel.citadel_id],
    );
  }

  let newTriLinh;
  let newFavorability = null;
  if (isPgTx(tx)) {
    const nextMeta = unwrapPlayerMeta(player.meta);
    const favMap = { ...(nextMeta.city_favorability || nextMeta.favorability || {}) };
    const prevFav = Object.hasOwn(favMap, String(bId)) && Number.isFinite(Number(favMap[String(bId)]))
      ? Math.floor(Number(favMap[String(bId)]))
      : DEFAULT_CITY_FAVORABILITY;
    newFavorability = Math.min(100, prevFav + TRADE_CARAVAN_FAVORABILITY_GAIN);
    favMap[String(bId)] = newFavorability;
    nextMeta.city_favorability = favMap;

    const updRes = await tx.query(
      `UPDATE realm.players
       SET tri_linh = tri_linh + $1,
           meta = $2::jsonb,
           updated_at = $3::timestamptz
       WHERE player_id = $4
       RETURNING tri_linh;`,
      [pureTlEarned, JSON.stringify(nextMeta), nowIso, player.player_id],
    );
    newTriLinh = Number(updRes?.rows?.[0]?.tri_linh ?? (Number(player.tri_linh || 0) + pureTlEarned));

    if (!idempotencyKey) {
      const ledgerId = `trade_${seasonId}_${player.player_id}_${crypto.randomUUID()}`;
      await tx.query(
        `INSERT INTO realm.economy_ledger (
           ledger_id, season_id, player_id, tx_type, tl_delta, lt_delta, is_pvp_spoils, meta, created_at
         )
         VALUES ($1, $2, $3, 'regional_trade', $4, 0, FALSE, $5::jsonb, $6::timestamptz)
         ON CONFLICT (ledger_id) DO NOTHING;`,
        [
          ledgerId,
          seasonId,
          player.player_id,
          pureTlEarned,
          JSON.stringify({ biomeId: bId, refinedItemId: demand.refinedItemId, qty: cleanQty, multiplier: demand.multiplier }),
          nowIso,
        ],
      );
    }
  } else {
    if (player) {
      player.tri_linh = Number(player.tri_linh || 0) + pureTlEarned;
      const nextMeta = unwrapPlayerMeta(player.meta);
      const favMap = { ...(nextMeta.city_favorability || nextMeta.favorability || {}) };
      const prevFav = Object.hasOwn(favMap, String(bId)) && Number.isFinite(Number(favMap[String(bId)]))
        ? Math.floor(Number(favMap[String(bId)]))
        : DEFAULT_CITY_FAVORABILITY;
      newFavorability = Math.min(100, prevFav + TRADE_CARAVAN_FAVORABILITY_GAIN);
      favMap[String(bId)] = newFavorability;
      nextMeta.city_favorability = favMap;
      player.meta = nextMeta;
      player.updated_at = nowIso;
      newTriLinh = player.tri_linh;
    } else {
      newTriLinh = pureTlEarned;
    }
    if (Array.isArray(tx?.economyLedger)) {
      tx.economyLedger.push({
        tx_type: 'regional_trade',
        user_id: cleanUid,
        tl_delta: pureTlEarned,
        lt_delta: 0,
        is_pvp_spoils: false,
        biome_id: bId,
        refined_item_id: demand.refinedItemId,
        qty: cleanQty,
        created_at: nowIso,
      });
    }
  }

  return {
    ok: true,
    alreadyProcessed: false,
    userId: cleanUid,
    biomeId: bId,
    cityName: demand.cityName,
    refinedItemId: demand.refinedItemId,
    qty: cleanQty,
    demandMultiplier: demand.multiplier,
    isHighDemand: demand.isHighDemand,
    unitPriceTl: demand.unitPriceTl,
    pureTlEarned,
    tlBucket: 'tri_linh',
    isPvpSpoils: false,
    newTriLinh,
    ...(newFavorability !== null ? { favorability: newFavorability } : {}),
  };
}

/**
 * Evaluates an incoming offer multiplier (and optional unit price bounds) against an Auto-Trade rule.
 */
export function evaluateAutoTradeRule(listing = {}, offerPriceMult) {
  const isValidOfferType = typeof offerPriceMult === 'number' || (typeof offerPriceMult === 'string' && offerPriceMult.trim() !== '');
  const mult = isValidOfferType ? Number(offerPriceMult) : NaN;
  if (!Number.isFinite(mult) || mult <= 0) {
    throw makeRealmError('INVALID_OFFER_PRICE_MULT', `offerPriceMult '${offerPriceMult}' must be a finite positive number`);
  }

  const rawMin = listing?.minMult ?? listing?.min_mult;
  const rawMax = listing?.maxMult ?? listing?.max_mult;
  const minMult = rawMin !== undefined && rawMin !== null ? Number(rawMin) : null;
  const maxMult = rawMax !== undefined && rawMax !== null ? Number(rawMax) : null;
  if (minMult !== null && (!Number.isFinite(minMult) || minMult <= 0)) {
    throw makeRealmError('INVALID_AUTO_TRADE_RULE', `minMult '${rawMin}' must be a finite positive number`);
  }
  if (maxMult !== null && (!Number.isFinite(maxMult) || maxMult <= 0)) {
    throw makeRealmError('INVALID_AUTO_TRADE_RULE', `maxMult '${rawMax}' must be a finite positive number`);
  }
  if (minMult !== null && maxMult !== null && minMult > maxMult) {
    throw makeRealmError('INVALID_AUTO_TRADE_RULE', `minMult (${minMult}) cannot exceed maxMult (${maxMult})`);
  }

  if (minMult !== null && mult < minMult) {
    return {
      accepted: false,
      reason: 'BELOW_MIN_MULT',
      offerPriceMult: mult,
      minMult,
      maxMult,
    };
  }
  if (maxMult !== null && mult > maxMult) {
    return {
      accepted: false,
      reason: 'ABOVE_MAX_MULT',
      offerPriceMult: mult,
      minMult,
      maxMult,
    };
  }

  const basePrice = Number(listing?.basePriceTl ?? listing?.base_price_tl ?? listing?.unit_price_tl ?? 0);
  const offerUnitPrice = basePrice > 0 ? Math.round(basePrice * mult) : null;
  const minUnit = listing?.minUnitPriceTl != null ? Number(listing.minUnitPriceTl) : null;
  const maxUnit = listing?.maxUnitPriceTl != null ? Number(listing.maxUnitPriceTl) : null;

  if (offerUnitPrice !== null && minUnit !== null && offerUnitPrice < minUnit) {
    return {
      accepted: false,
      reason: 'BELOW_MIN_UNIT_PRICE',
      offerPriceMult: mult,
      offerUnitPrice,
      minMult,
      maxMult,
    };
  }
  if (offerUnitPrice !== null && maxUnit !== null && offerUnitPrice > maxUnit) {
    return {
      accepted: false,
      reason: 'ABOVE_MAX_UNIT_PRICE',
      offerPriceMult: mult,
      offerUnitPrice,
      minMult,
      maxMult,
    };
  }

  return {
    accepted: true,
    reason: 'WITHIN_AUTO_TRADE_BAND',
    offerPriceMult: mult,
    ...(offerUnitPrice !== null ? { offerUnitPrice } : {}),
    minMult,
    maxMult,
  };
}

function findMockOffer(tx, offerId, opts = {}) {
  if (opts.offer && String(opts.offer.listing_id || opts.offer.offer_id || offerId) === String(offerId)) {
    return opts.offer;
  }
  if (tx?.offer && String(tx.offer.listing_id || tx.offer.offer_id || offerId) === String(offerId)) {
    return tx.offer;
  }
  const pools = [tx?.offers, tx?.tradeListings, tx?.trade_listings];
  for (const list of pools) {
    if (!Array.isArray(list)) continue;
    const hit = list.find((o) => o && String(o.listing_id || o.offer_id) === String(offerId));
    if (hit) return hit;
  }
  return null;
}

/**
 * Resolves a manual trade negotiation within the 4-hour response window.
 * Expired offers (either `action === 'wait_expired'` or `nowMs > expiresAt`) cause the trader
 * to walk away and reduce Trade Prestige and City Favorability (`prestigeDelta < 0`, `favorabilityDelta < 0`).
 */
export async function resolveManualNegotiation(tx, offerId, action, nowMs = Date.now(), opts = {}) {
  assertNotPoolPassedAsTx(tx);
  const cleanOfferId = String(offerId ?? '').trim();
  if (!cleanOfferId) {
    throw makeRealmError('INVALID_OFFER_ID', 'offerId is required');
  }
  const normalizedAction = String(action ?? '').trim().toLowerCase();
  if (!VALID_NEGOTIATION_ACTIONS.has(normalizedAction)) {
    throw makeRealmError(
      'INVALID_NEGOTIATION_ACTION',
      `action '${action}' must be accept | reject | counter | wait_expired`,
    );
  }

  const now = toEpochMs(nowMs, Date.now());
  const nowIso = new Date(now).toISOString();

  let offer = null;
  if (isPgTx(tx)) {
    const res = await tx.query(
      `SELECT * FROM realm.trade_listings WHERE listing_id = $1 LIMIT 1 FOR UPDATE;`,
      [cleanOfferId],
    );
    offer = res?.rows?.[0] || null;
    if (!offer && opts.requireExisting !== false) {
      throw makeRealmError('NEGOTIATION_OFFER_NOT_FOUND', `trade listing '${cleanOfferId}' not found`);
    }
  } else {
    offer = findMockOffer(tx, cleanOfferId, opts);
    if (!offer && opts.requireExisting === true) {
      throw makeRealmError('NEGOTIATION_OFFER_NOT_FOUND', `trade listing '${cleanOfferId}' not found`);
    }
  }

  if (offer && (offer.status === 'expired' || offer.status === 'accepted' || offer.status === 'rejected')) {
    return {
      ok: true,
      alreadyResolved: true,
      offerId: cleanOfferId,
      status: offer.status,
      expired: offer.status === 'expired',
      prestigeDelta: 0,
      favorabilityDelta: 0,
      offer,
    };
  }

  const createdMs = toEpochMs(offer?.created_at ?? opts.createdAt, null);
  const explicitExpiresMs = toEpochMs(
    offer?.expires_at ?? opts.expiresAt ?? (createdMs !== null ? createdMs + NEGOTIATION_TIMEOUT_MS : null),
    null,
  );
  const isTimedOut = normalizedAction === 'wait_expired' || (explicitExpiresMs !== null && now > explicitExpiresMs);

  let status;
  let prestigeDelta = 0;
  let favorabilityDelta = 0;
  let nextExpiresAt = offer?.expires_at || null;
  let updatedUnitPriceTl = Number(offer?.unit_price_tl || opts.unitPriceTl || 0);

  if (isTimedOut) {
    status = 'expired';
    prestigeDelta = -5;
    favorabilityDelta = -10;
  } else if (normalizedAction === 'accept') {
    status = 'accepted';
    prestigeDelta = 2;
    favorabilityDelta = 5;
  } else if (normalizedAction === 'reject') {
    status = 'rejected';
    prestigeDelta = 0;
    favorabilityDelta = -2;
  } else {
    status = 'countered';
    nextExpiresAt = new Date(now + NEGOTIATION_TIMEOUT_MS).toISOString();
    if (opts.counterPriceTl != null) {
      updatedUnitPriceTl = parseStrictPositiveInt(opts.counterPriceTl, 'INVALID_COUNTER_PRICE', 'counterPriceTl');
    } else if (opts.counterMult != null && updatedUnitPriceTl > 0) {
      const cm = Number(opts.counterMult);
      if (!Number.isFinite(cm) || cm <= 0) {
        throw makeRealmError('INVALID_COUNTER_MULT', 'counterMult must be positive');
      }
      updatedUnitPriceTl = Math.max(1, Math.round(updatedUnitPriceTl * cm));
    }
  }

  const targetBiomeId = offer?.biome_id ?? opts.biomeId ?? 0;

  if (isPgTx(tx) && offer) {
    const updListing = await tx.query(
      `UPDATE realm.trade_listings
       SET status = $1,
           unit_price_tl = COALESCE(NULLIF($2, 0), unit_price_tl),
           expires_at = COALESCE($3::timestamptz, expires_at),
           updated_at = $4::timestamptz
       WHERE listing_id = $5
       RETURNING *;`,
      [status, updatedUnitPriceTl, nextExpiresAt, nowIso, cleanOfferId],
    );
    offer = updListing?.rows?.[0] || { ...offer, status };

    const sellerId = offer.seller_player_id || opts.playerId;
    if (sellerId && (prestigeDelta !== 0 || favorabilityDelta !== 0)) {
      const pRes = await tx.query(
        `SELECT player_id, meta FROM realm.players WHERE player_id = $1 LIMIT 1 FOR UPDATE;`,
        [String(sellerId)],
      );
      const pRow = pRes?.rows?.[0];
      if (pRow) {
        const meta = unwrapPlayerMeta(pRow.meta);
        const favMap = { ...(meta.city_favorability || meta.favorability || {}) };
        meta.trade_prestige = Number(meta.trade_prestige || 0) + prestigeDelta;
        const baseFav = Object.hasOwn(favMap, String(targetBiomeId)) ? Number(favMap[String(targetBiomeId)]) : DEFAULT_CITY_FAVORABILITY;
        favMap[String(targetBiomeId)] = Math.max(0, Math.min(100, baseFav + favorabilityDelta));
        meta.city_favorability = favMap;
        await tx.query(
          `UPDATE realm.players SET meta = $1::jsonb, updated_at = $2::timestamptz WHERE player_id = $3;`,
          [JSON.stringify(meta), nowIso, pRow.player_id],
        );
      }
    }
  } else if (offer && typeof offer === 'object') {
    offer.status = status;
    if (updatedUnitPriceTl > 0) offer.unit_price_tl = updatedUnitPriceTl;
    if (nextExpiresAt) offer.expires_at = nextExpiresAt;
    offer.updated_at = nowIso;

    const player = opts.userId ? findMockPlayer(tx, opts.userId) : (tx?.player || null);
    if (player && (prestigeDelta !== 0 || favorabilityDelta !== 0)) {
      player.meta = unwrapPlayerMeta(player.meta);
      const favMap = { ...(player.meta.city_favorability || player.meta.favorability || {}) };
      player.meta.trade_prestige = Number(player.meta.trade_prestige || 0) + prestigeDelta;
      const baseFav = Object.hasOwn(favMap, String(targetBiomeId)) ? Number(favMap[String(targetBiomeId)]) : DEFAULT_CITY_FAVORABILITY;
      favMap[String(targetBiomeId)] = Math.max(0, Math.min(100, baseFav + favorabilityDelta));
      player.meta.city_favorability = favMap;
    }
  }

  return {
    ok: true,
    offerId: cleanOfferId,
    status,
    expired: status === 'expired',
    traderWalkedAway: status === 'expired',
    prestigeDelta,
    favorabilityDelta,
    expiresAt: nextExpiresAt,
    unitPriceTl: updatedUnitPriceTl,
    windowMs: NEGOTIATION_TIMEOUT_MS,
    offer,
  };
}

/**
 * Signs a Trade City Alliance (`'alliance'`), inserts an automated Long-Term Trade Contract
 * (`'long_term_contract'`), or hires regional mercenaries (`'hire_mercenaries'`).
 */
export async function signTradeCityAllianceOrContract(tx, userId, biomeId, contractType, opts = {}) {
  assertNotPoolPassedAsTx(tx);
  const cleanUid = String(userId ?? '').trim();
  if (!cleanUid) {
    throw makeRealmError('INVALID_USER_ID', 'userId is required');
  }
  const bId = parseStrictBiomeId(biomeId);
  const type = String(contractType ?? '').trim().toLowerCase();
  if (!VALID_DIPLOMACY_TYPES.has(type)) {
    throw makeRealmError(
      'INVALID_DIPLOMACY_CONTRACT_TYPE',
      `contractType '${contractType}' must be alliance | long_term_contract | hire_mercenaries`,
    );
  }

  const now = toEpochMs(opts.nowMs, Date.now());
  const nowIso = new Date(now).toISOString();

  let player = null;
  let seasonId = String(opts.seasonId || 'season_1');
  if (isPgTx(tx)) {
    player = await resolvePlayerForUpdatePg(tx, cleanUid, opts);
    seasonId = String(player.season_id || seasonId);
  } else {
    player = findMockPlayer(tx, cleanUid);
    if (player?.season_id) seasonId = String(player.season_id);
  }

  const stage = await resolveExplicitSeasonStage(tx, { ...opts, seasonId }, now);

  if ((type === 'alliance' || type === 'long_term_contract') && ((stage !== null && stage < TRADE_ALLIANCE_MIN_STAGE) || (isPgTx(tx) && stage === null))) {
    throw makeRealmError(
      'STAGE_LOCKED_FOR_DIPLOMACY',
      `${type} unlocks in Stage ${TRADE_ALLIANCE_MIN_STAGE} (current Stage ${stage ?? 1})`,
    );
  }

  const biome = BIOMES_BY_ID[bId];

  if (type === 'alliance') {
    const cleanPlayerMeta = unwrapPlayerMeta(player?.meta);
    const favMap = cleanPlayerMeta.city_favorability || cleanPlayerMeta.favorability || {};
    const rawFav = opts.favorability !== undefined && opts.favorability !== null
      ? opts.favorability
      : (Object.hasOwn(favMap, String(bId)) ? favMap[String(bId)] : DEFAULT_CITY_FAVORABILITY);
    const currentFavorability = Number(rawFav);
    let feeTl = 0;
    if (opts.allianceFeeTl !== undefined && opts.allianceFeeTl !== null) {
      const isValidFeeType = typeof opts.allianceFeeTl === 'number'
        || (typeof opts.allianceFeeTl === 'string' && opts.allianceFeeTl.trim() !== '');
      const parsedFee = isValidFeeType ? Number(opts.allianceFeeTl) : NaN;
      if (!Number.isFinite(parsedFee) || parsedFee < 0) {
        throw makeRealmError('INVALID_ALLIANCE_FEE', `allianceFeeTl '${opts.allianceFeeTl}' must be >= 0`);
      }
      feeTl = Math.floor(parsedFee);
    }

    if (!Number.isFinite(currentFavorability) || (currentFavorability < DEFAULT_ALLIANCE_FAVORABILITY_MIN && feeTl <= 0)) {
      throw makeRealmError(
        'INSUFFICIENT_CITY_FAVORABILITY',
        `Thiện cảm với ${biome.city} hiện là ${currentFavorability}/${DEFAULT_ALLIANCE_FAVORABILITY_MIN} (chưa đủ để ký Đồng Minh — hãy giao thương hoặc tặng lễ vật +5 Thiện Cảm).`,
      );
    }

    const nextMeta = { ...cleanPlayerMeta };
    const alliances = { ...(nextMeta.alliances || {}) };
    alliances[String(bId)] = {
      biomeId: bId,
      cityName: biome.city,
      allied: true,
      bonusPct: 8,
      taxDiscount: true,
      eliteMercenariesUnlocked: true,
      signedAt: nowIso,
    };
    nextMeta.alliances = alliances;

    if (isPgTx(tx)) {
      if (feeTl > 0) {
        const debit = planInternalTriLinhDebit({ ...player, meta: nextMeta }, feeTl, {
          reasonLabel: `ký Đồng Minh với ${biome.city}`,
        });
        const upd = await tx.query(
          `UPDATE realm.players
           SET pvp_spoils_tl = pvp_spoils_tl - $1,
               tri_linh = tri_linh - $2,
               meta = $3::jsonb,
               updated_at = $4::timestamptz
           WHERE player_id = $5 AND pvp_spoils_tl >= $1 AND tri_linh >= $2
           RETURNING tri_linh, pvp_spoils_tl;`,
          [debit.pvpSpent, debit.pureSpent, JSON.stringify(debit.nextMeta), nowIso, player.player_id],
        );
        if (!upd?.rows?.length) {
          throw makeRealmError('INSUFFICIENT_TRI_LINH', `Không đủ Tri Linh để trả phí Đồng Minh ${feeTl.toLocaleString('vi-VN')} TL.`);
        }
      } else {
        await tx.query(
          `UPDATE realm.players SET meta = $1::jsonb, updated_at = $2::timestamptz WHERE player_id = $3;`,
          [JSON.stringify(nextMeta), nowIso, player.player_id],
        );
      }
    } else if (player) {
      if (feeTl > 0) {
        const debit = planInternalTriLinhDebit({ ...player, meta: nextMeta }, feeTl, {
          reasonLabel: `ký Đồng Minh với ${biome.city}`,
        });
        player.tri_linh = debit.nextPureTl;
        if (player.pvp_spoils_tl !== undefined || debit.pvpSpent > 0) {
          player.pvp_spoils_tl = debit.nextPvpTl;
        }
        player.meta = debit.nextMeta;
      } else {
        player.meta = nextMeta;
      }
      player.updated_at = nowIso;
    }

    return {
      ok: true,
      contractType: 'alliance',
      userId: cleanUid,
      biomeId: bId,
      cityName: biome.city,
      allied: true,
      taxDiscount: true,
      bonusPct: 8,
      eliteMercenariesUnlocked: true,
      feeTl,
      message: `Đã ký Hiệp Ước Đồng Minh với ${biome.city} (+8% giá bán đặc sản & giảm 10% phí thuê lính)!`,
    };
  }

  if (type === 'long_term_contract') {
    const goodsId = String(opts.goodsId ?? opts.refinedItemId ?? '').trim();
    if (!Object.hasOwn(REFINED_GOOD_BY_ID, goodsId)) {
      throw makeRealmError('UNKNOWN_REFINED_GOOD', `goodsId '${goodsId}' must be in REFINED_GOOD_BY_ID`);
    }
    const qtyPerRun = parseStrictPositiveInt(opts.qtyPerRun ?? 10, 'INVALID_CONTRACT_QTY', 'qtyPerRun');
    const playerAlliances = player?.meta?.alliances || {};
    const isAllied = Object.hasOwn(playerAlliances, String(bId)) && Boolean(playerAlliances[String(bId)]?.allied);
    const computed = computeRegionalDemandMultiplier(bId, goodsId, { isAllied });
    const priceMult = opts.priceMult != null ? Number(opts.priceMult) : computed.multiplier;
    if (!Number.isFinite(priceMult) || priceMult <= 0) {
      throw makeRealmError('INVALID_PRICE_MULT', 'priceMult must be positive');
    }

    const rawInterval = opts.intervalMs !== undefined && opts.intervalMs !== null ? opts.intervalMs : 3_600_000;
    const intervalMs = typeof rawInterval === 'number' || (typeof rawInterval === 'string' && rawInterval.trim() !== '')
      ? Number(rawInterval)
      : NaN;
    if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
      throw makeRealmError('INVALID_CONTRACT_INTERVAL_MS', `intervalMs '${rawInterval}' must be a finite positive number`);
    }

    const contractId = String(opts.contractId || `ctr_${seasonId}_${cleanUid}_${bId}_${crypto.randomUUID().slice(0, 8)}`);
    const nextRunAt = new Date(now + intervalMs).toISOString();
    let citadelId = opts.citadelId || tx?.citadel?.citadel_id || null;

    if (isPgTx(tx)) {
      if (!citadelId) {
        const citRes = await tx.query(
          `SELECT citadel_id FROM realm.citadels WHERE season_id = $1 AND user_id = $2 ORDER BY placed_at ASC LIMIT 1;`,
          [seasonId, cleanUid],
        );
        citadelId = citRes?.rows?.[0]?.citadel_id || null;
      } else {
        const citRes = await tx.query(
          `SELECT citadel_id FROM realm.citadels WHERE citadel_id = $1 AND user_id = $2 LIMIT 1;`,
          [String(citadelId), cleanUid],
        );
        citadelId = citRes?.rows?.[0]?.citadel_id || null;
      }
      if (!citadelId) {
        throw makeRealmError('CITADEL_NOT_FOUND', `no citadel found for user '${cleanUid}'`);
      }
      const ins = await tx.query(
        `INSERT INTO realm.trade_contracts (
           contract_id, season_id, player_id, citadel_id, dest_biome_id, goods_id,
           qty_per_run, price_mult, auto_enabled, next_run_at, status, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::timestamptz, 'active', $11::timestamptz)
         RETURNING *;`,
        [
          contractId,
          seasonId,
          player.player_id,
          citadelId,
          bId,
          goodsId,
          qtyPerRun,
          priceMult,
          opts.autoEnabled !== false,
          nextRunAt,
          nowIso,
        ],
      );
      const contractRow = ins?.rows?.[0] || null;
      return {
        ok: true,
        contractType: 'long_term_contract',
        contract: contractRow,
      };
    }

    const contractRow = {
      contract_id: contractId,
      season_id: seasonId,
      player_id: player?.player_id || `${seasonId}:${cleanUid}`,
      citadel_id: citadelId || `cit_${seasonId}_${cleanUid}`,
      dest_biome_id: bId,
      goods_id: goodsId,
      qty_per_run: qtyPerRun,
      price_mult: priceMult,
      auto_enabled: opts.autoEnabled !== false,
      next_run_at: nextRunAt,
      status: 'active',
      updated_at: nowIso,
    };
    if (Array.isArray(tx?.tradeContracts)) tx.tradeContracts.push(contractRow);
    else if (Array.isArray(tx?.trade_contracts)) tx.trade_contracts.push(contractRow);

    return {
      ok: true,
      contractType: 'long_term_contract',
      contract: contractRow,
    };
  }

  // 'hire_mercenaries': regional mercenary quality scales by faction/biome
  const count = parseStrictPositiveInt(opts.count ?? 10, 'INVALID_MERCENARY_COUNT', 'count');
  const mercCfg = Object.hasOwn(MERCENARY_QUALITY_BY_BIOME, bId)
    ? MERCENARY_QUALITY_BY_BIOME[bId]
    : {
        tier: 'standard',
        qualityMult: 1.0,
        unitType: 'infantry',
        unitCostTl: 55,
      };
  const playerAlliances = player?.meta?.alliances || {};
  const isAllied = Boolean(opts.isAllied ?? (Object.hasOwn(playerAlliances, String(bId)) && playerAlliances[String(bId)]?.allied));
  const allianceDiscount = isAllied ? 0.90 : 1.0;
  const costTl = Math.floor(count * mercCfg.unitCostTl * allianceDiscount);

  let citadelId = opts.citadelId || tx?.citadel?.citadel_id || null;
  let armyUnitStack = null;

  if (isPgTx(tx)) {
    if (!citadelId) {
      const citRes = await tx.query(
        `SELECT citadel_id FROM realm.citadels WHERE season_id = $1 AND user_id = $2 ORDER BY placed_at ASC LIMIT 1 FOR UPDATE;`,
        [seasonId, cleanUid],
      );
      citadelId = citRes?.rows?.[0]?.citadel_id || null;
    } else {
      const citRes = await tx.query(
        `SELECT citadel_id FROM realm.citadels WHERE citadel_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`,
        [String(citadelId), cleanUid],
      );
      citadelId = citRes?.rows?.[0]?.citadel_id || null;
    }
    if (!citadelId) {
      throw makeRealmError('CITADEL_NOT_FOUND', `no citadel found for user '${cleanUid}'`);
    }

    if (opts.deductCost !== false) {
      const debit = planInternalTriLinhDebit(player, costTl, {
        weekKey: getVnMondayWeekKey(now),
        reasonLabel: `thuê ${count} lính đánh thuê tại ${biome.city}`,
      });
      const upd = await tx.query(
        `UPDATE realm.players
         SET pvp_spoils_tl = pvp_spoils_tl - $1,
             tri_linh = tri_linh - $2,
             meta = $3::jsonb,
             updated_at = $4::timestamptz
         WHERE player_id = $5 AND pvp_spoils_tl >= $1 AND tri_linh >= $2
         RETURNING tri_linh, pvp_spoils_tl;`,
        [debit.pvpSpent, debit.pureSpent, JSON.stringify(debit.nextMeta), nowIso, player.player_id],
      );
      if (!upd?.rows?.length) {
        throw makeRealmError('INSUFFICIENT_TRI_LINH', `Không đủ Tri Linh để thuê ${count} lính đánh thuê (${costTl.toLocaleString('vi-VN')} TL).`);
      }
      await tx.query(
        `INSERT INTO realm.economy_ledger (
           ledger_id, season_id, player_id, tx_type, tl_delta, lt_delta, is_pvp_spoils, meta, created_at
         )
         VALUES ($1, $2, $3, 'hire_mercenaries', $4, 0, $5, $6::jsonb, $7::timestamptz);`,
        [
          `merc_${seasonId}_${player.player_id}_${crypto.randomUUID()}`,
          seasonId,
          player.player_id,
          -costTl,
          debit.pvpSpent > 0 && debit.pureSpent === 0,
          JSON.stringify({ biomeId: bId, tier: mercCfg.tier, unitType: mercCfg.unitType, count, citadelId, pvpSpent: debit.pvpSpent, pureSpent: debit.pureSpent }),
          nowIso,
        ],
      );
    }

    const unitStackId = `stack_${citadelId}_${mercCfg.unitType}`;
    const armyRes = await tx.query(
      `INSERT INTO realm.army_units (
         unit_stack_id, season_id, player_id, citadel_id, unit_type, count, wounded, train_level, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, 0, 0, $7::timestamptz)
       ON CONFLICT (citadel_id, unit_type) DO UPDATE SET
         count = realm.army_units.count + EXCLUDED.count,
         updated_at = EXCLUDED.updated_at
       RETURNING *;`,
      [unitStackId, seasonId, player.player_id, citadelId, mercCfg.unitType, count, nowIso],
    );
    armyUnitStack = armyRes?.rows?.[0] || {
      unit_stack_id: unitStackId,
      season_id: seasonId,
      player_id: player.player_id,
      citadel_id: citadelId,
      unit_type: mercCfg.unitType,
      count,
      wounded: 0,
      train_level: 0,
      updated_at: nowIso,
    };
  } else {
    if (opts.deductCost !== false && player && (player.tri_linh != null || player.pvp_spoils_tl != null)) {
      const debit = planInternalTriLinhDebit(player, costTl, {
        weekKey: getVnMondayWeekKey(now),
        reasonLabel: `thuê ${count} lính đánh thuê tại ${biome.city}`,
      });
      player.tri_linh = debit.nextPureTl;
      if (player.pvp_spoils_tl !== undefined || debit.pvpSpent > 0) {
        player.pvp_spoils_tl = debit.nextPvpTl;
      }
      player.meta = debit.nextMeta;
      player.updated_at = nowIso;
    }
    const armyList = Array.isArray(tx?.armyUnits) ? tx.armyUnits : (Array.isArray(tx?.army_units) ? tx.army_units : null);
    if (armyList) {
      const targetCitId = String(citadelId || `cit_${seasonId}_${cleanUid}`);
      const existingStack = armyList.find((u) => u && u.unit_type === mercCfg.unitType && (!u.citadel_id || u.citadel_id === targetCitId));
      if (existingStack) {
        existingStack.count = Number(existingStack.count || 0) + count;
        existingStack.updated_at = nowIso;
        armyUnitStack = existingStack;
      } else {
        armyUnitStack = {
          unit_stack_id: `stack_${targetCitId}_${mercCfg.unitType}`,
          season_id: seasonId,
          player_id: player?.player_id || `${seasonId}:${cleanUid}`,
          citadel_id: targetCitId,
          unit_type: mercCfg.unitType,
          count,
          wounded: 0,
          train_level: 0,
          updated_at: nowIso,
        };
        armyList.push(armyUnitStack);
      }
    }
  }

  return {
    ok: true,
    contractType: 'hire_mercenaries',
    userId: cleanUid,
    biomeId: bId,
    cityName: biome.city,
    faction: biome.faction,
    mercenaryTier: mercCfg.tier,
    qualityMult: mercCfg.qualityMult,
    unitType: mercCfg.unitType,
    count,
    costTl,
    isAllied,
    citadelId,
    armyUnitStack,
    message: `Đã thuê ${count} lính đánh thuê tại ${biome.city} (-${costTl.toLocaleString('vi-VN')} TL)!`,
  };
}

/**
 * Sends a diplomatic gift (300 TL) to a Regional Trade City (0..20), increasing favorability by +5 (capped at 100).
 * Consumes PvP spoils + locked Tri Linh first before clean pure Tri Linh.
 */
export async function giftTradeCity(tx, userId, biomeId, opts = {}) {
  assertNotPoolPassedAsTx(tx);
  const cleanUid = String(userId ?? '').trim();
  if (!cleanUid) {
    throw makeRealmError('INVALID_USER_ID', 'userId is required');
  }
  const bId = parseStrictBiomeId(biomeId);
  const biome = BIOMES_BY_ID[bId];
  const now = toEpochMs(opts.nowMs, Date.now());
  const nowIso = new Date(now).toISOString();
  const weekKey = getVnMondayWeekKey(now);
  const costTl = TRADE_GIFT_COST_TL;

  let player = null;
  let seasonId = String(opts.seasonId || 'season_1');
  if (isPgTx(tx)) {
    player = await resolvePlayerForUpdatePg(tx, cleanUid, opts);
    seasonId = String(player.season_id || seasonId);
  } else {
    player = findMockPlayer(tx, cleanUid);
    if (!player) {
      throw makeRealmError('PLAYER_NOT_FOUND', `Không tìm thấy hồ sơ người chơi.`);
    }
    if (player.season_id) seasonId = String(player.season_id);
  }

  const debit = planInternalTriLinhDebit(player, costTl, {
    weekKey,
    reasonLabel: `tặng lễ vật cho ${biome.city}`,
  });
  const nextMeta = { ...debit.nextMeta };
  const favMap = { ...(nextMeta.city_favorability || nextMeta.favorability || {}) };
  const prevFav = Object.hasOwn(favMap, String(bId)) && Number.isFinite(Number(favMap[String(bId)]))
    ? Math.floor(Number(favMap[String(bId)]))
    : DEFAULT_CITY_FAVORABILITY;
  const favorability = Math.min(100, prevFav + TRADE_GIFT_FAVORABILITY_GAIN);
  favMap[String(bId)] = favorability;
  nextMeta.city_favorability = favMap;

  let triLinh = debit.nextPureTl;
  let pvpSpoilsTl = debit.nextPvpTl;
  if (isPgTx(tx)) {
    const upd = await tx.query(
      `UPDATE realm.players
       SET pvp_spoils_tl = pvp_spoils_tl - $1,
           tri_linh = tri_linh - $2,
           meta = $3::jsonb,
           updated_at = $4::timestamptz
       WHERE player_id = $5 AND pvp_spoils_tl >= $1 AND tri_linh >= $2
       RETURNING tri_linh, pvp_spoils_tl;`,
      [debit.pvpSpent, debit.pureSpent, JSON.stringify(nextMeta), nowIso, player.player_id],
    );
    if (!upd?.rows?.length) {
      throw makeRealmError('INSUFFICIENT_TRI_LINH', `Không đủ Tri Linh để tặng lễ vật cho ${biome.city}.`);
    }
    triLinh = Number(upd.rows[0].tri_linh ?? debit.nextPureTl);
    pvpSpoilsTl = Number(upd.rows[0].pvp_spoils_tl ?? debit.nextPvpTl);
    await tx.query(
      `INSERT INTO realm.economy_ledger (
         ledger_id, season_id, player_id, tx_type, tl_delta, lt_delta, is_pvp_spoils, meta, created_at
       )
       VALUES ($1, $2, $3, 'trade_city_gift', $4, 0, $5, $6::jsonb, $7::timestamptz);`,
      [
        `gift_${seasonId}_${player.player_id}_${bId}_${now}_${crypto.randomUUID().slice(0, 6)}`,
        seasonId,
        player.player_id,
        -costTl,
        debit.pvpSpent > 0 && debit.pureSpent === 0,
        JSON.stringify({ biomeId: bId, cityName: biome.city, favorability, pvpSpent: debit.pvpSpent, pureSpent: debit.pureSpent }),
        nowIso,
      ],
    );
  } else {
    player.tri_linh = debit.nextPureTl;
    if (player.pvp_spoils_tl !== undefined || debit.pvpSpent > 0) {
      player.pvp_spoils_tl = debit.nextPvpTl;
    }
    player.meta = nextMeta;
    player.updated_at = nowIso;
  }

  return {
    ok: true,
    biomeId: bId,
    cityName: biome.city,
    favorability,
    costTl,
    triLinh,
    pvpSpoilsTl,
    message: `Đã tặng lễ vật cho ${biome.city}: +${TRADE_GIFT_FAVORABILITY_GAIN} Thiện Cảm (${favorability}/20 • -${costTl.toLocaleString('vi-VN')} TL)!`,
  };
}
