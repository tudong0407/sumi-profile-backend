/**
 * src/services/realm/realmMarchService.js
 * Commander troop caps (200..800), locked-formation stacks (<=100 troops + 1 General/hex),
 * command radius enforcement (12 General / 15 Strategist / 24 Marshal),
 * timestamp-based Army Marches (Sea/River/Winter passability, Forest Drift, Quan Dao, Linh Chu),
 * and deterministic offline lazy settlement (stone-road wheel repair & non-negative starvation).
 */

import { PET_BY_TYPE } from '../../data/catalog.js';
import {
  hexDistance,
  isRoadHex,
  getTile,
} from './realmWorldEngine.js';
import {
  makeRealmError,
  toEpochMs,
  normalizeHexCoord,
  resolveWorldContext,
  applyEliteTrainingLv10,
  resolveForestDriftPath,
  getSeasonAndDaylightState,
  resolveGoodsItemMetrics,
  summarizeGoodsList,
  computeCargoCompartments,
  computeMiningCampHarvestDuration,
} from './realmLogisticsEngine.js';

export const MAX_UNITS_PER_HEX = 100;
export const GENERAL_RADIUS = 12;
export const STRATEGIST_RADIUS = 15;
export const MARSHAL_RADIUS = 24;

const MS_PER_HOUR = 3_600_000;
const MS_PER_MINUTE = 60_000;

const COMMANDER_CAP_BY_RARITY = Object.freeze({
  common: 200,
  linh_pham: 200,
  pham_pham: 200,
  rare: 300,
  linh_thu: 300,
  epic: 400,
  tien_pham: 400,
  mythic: 500,
  than_thoai: 500,
  unique: 600,
  unique_supreme: 600,
  toi_thuong: 600,
  supreme: 600,
  chan_than: 700,
  evolved: 700,
  evolved_supreme: 700,
  hon_nguyen: 800,
  mythic_supreme: 800,
});

/**
 * Helper: checks whether `requesterPlayer` (Owner, Alliance member, or Clan member)
 * is authorized to resupply Food/Water at `outpost`.
 */
export function canPlayerAccessOutpostResupply(outpost, requesterPlayer, ownerPlayer = null) {
  if (!outpost || !requesterPlayer) return false;
  const reqUid = String(requesterPlayer.user_id ?? requesterPlayer.userId ?? '').trim();
  const reqPid = String(requesterPlayer.player_id ?? requesterPlayer.playerId ?? '').trim();
  const opUid = String(outpost.user_id ?? '').trim();
  const opPid = String(outpost.player_id ?? '').trim();
  if ((reqUid && opUid && reqUid === opUid) || (reqPid && opPid && reqPid === opPid)) {
    return true;
  }
  const reqAlly = String(requesterPlayer.alliance_id ?? requesterPlayer.allianceId ?? '').trim();
  const ownAlly = String(ownerPlayer?.alliance_id ?? outpost.alliance_id ?? '').trim();
  if (reqAlly && ownAlly && reqAlly === ownAlly) return true;

  const reqClan = String(requesterPlayer.clan_id ?? requesterPlayer.meta?.clan_id ?? '').trim();
  const ownClan = String(
    ownerPlayer?.clan_id ?? ownerPlayer?.meta?.clan_id ?? outpost.clan_id ?? outpost.meta?.clan_id ?? '',
  ).trim();
  if (reqClan && ownClan && reqClan === ownClan) return true;

  const allowList = outpost.meta?.allied_user_ids;
  if (reqUid && Array.isArray(allowList) && allowList.map(String).includes(reqUid)) {
    return true;
  }
  return false;
}

async function lookupOutpostById(tx, outpostId, opts = {}) {
  if (!outpostId) return null;
  const oid = String(outpostId);
  if (opts?.outpostById && typeof opts.outpostById === 'object' && Object.hasOwn(opts.outpostById, oid)) {
    return opts.outpostById[oid] || null;
  }
  if (opts?.outpost && String(opts.outpost.outpost_id) === oid) return opts.outpost;
  if (Array.isArray(opts?.outposts)) {
    const found = opts.outposts.find((o) => o && String(o.outpost_id) === oid);
    if (found) return found;
  }
  if (isPgTx(tx)) {
    const res = await tx.query(`SELECT * FROM realm.outposts WHERE outpost_id = $1 LIMIT 1;`, [oid]);
    return res?.rows?.[0] || null;
  }
  if (Array.isArray(tx?.outposts)) {
    return tx.outposts.find((o) => o && String(o.outpost_id) === oid) || null;
  }
  return null;
}

async function lookupMainCitadelForMarch(tx, marchRow, opts = {}) {
  if (opts?.mainCitadel) return opts.mainCitadel;
  const citId = marchRow?.citadel_id ? String(marchRow.citadel_id) : null;
  const playerId = marchRow?.player_id ? String(marchRow.player_id) : null;
  const seasonId = marchRow?.season_id ? String(marchRow.season_id) : 'season_1';
  if (isPgTx(tx)) {
    if (citId) {
      const r = await tx.query(`SELECT * FROM realm.citadels WHERE citadel_id = $1 LIMIT 1;`, [citId]);
      if (r?.rows?.[0]) return r.rows[0];
    }
    if (playerId) {
      const r = await tx.query(
        `SELECT * FROM realm.citadels WHERE season_id = $1 AND player_id = $2 ORDER BY placed_at ASC LIMIT 1;`,
        [seasonId, playerId],
      );
      if (r?.rows?.[0]) return r.rows[0];
    }
    return null;
  }
  if (tx?.citadel && (!citId || String(tx.citadel.citadel_id) === citId)) return tx.citadel;
  const list = Array.isArray(tx?.citadels) ? tx.citadels : [];
  if (citId) {
    const byId = list.find((c) => c && String(c.citadel_id) === citId);
    if (byId) return byId;
  }
  if (playerId) {
    const byPlayer = list.find((c) => c && String(c.player_id) === playerId);
    if (byPlayer) return byPlayer;
  }
  return tx?.citadel || list[0] || null;
}

/**
 * Resolves the safe return destination for a returning/retreating march.
 * Pinned Review Focus #3: if `from_outpost_id` / `to_outpost_id` is `'ruined'` or deleted,
 * automatically reroutes to the owner's Main Citadel (`0` stranded troops!).
 */
export async function resolveReturnDestination(tx, marchRow, opts = {}) {
  const isOutboundRecall = Boolean(opts?.forRecall || marchRow?.status === 'marching');
  const alreadyReroutedCitId = marchRow?.relay_meta?.reroutedToCitadelId || null;
  const targetOutpostId = alreadyReroutedCitId
    ? null
    : (isOutboundRecall
      ? (
          marchRow?.from_outpost_id
          || marchRow?.relay_meta?.originOutpostId
          || marchRow?.cargo_json?.fromOutpostId
          || null
        )
      : (
          marchRow?.from_outpost_id
          || marchRow?.relay_meta?.originOutpostId
          || marchRow?.cargo_json?.fromOutpostId
          || marchRow?.to_outpost_id
          || null
        ));
  if (!targetOutpostId) {
    const mainCit = await lookupMainCitadelForMarch(tx, marchRow, opts);
    if (mainCit && (isOutboundRecall || alreadyReroutedCitId)) {
      return {
        rerouted: false,
        targetType: 'citadel',
        citadelId: mainCit.citadel_id,
        to_q: Math.trunc(Number(mainCit.center_q)),
        to_r: Math.trunc(Number(mainCit.center_r)),
        citadel: mainCit,
      };
    }
    return {
      rerouted: false,
      targetType: 'citadel',
      citadelId: mainCit?.citadel_id || marchRow?.citadel_id || null,
      to_q: Math.trunc(Number(mainCit?.center_q ?? marchRow?.to_q ?? 0)),
      to_r: Math.trunc(Number(mainCit?.center_r ?? marchRow?.to_r ?? 0)),
      ...(mainCit ? { citadel: mainCit } : {}),
    };
  }
  const outpost = await lookupOutpostById(tx, targetOutpostId, opts);
  if (outpost && outpost.status !== 'ruined') {
    return {
      rerouted: false,
      targetType: 'outpost',
      outpostId: outpost.outpost_id,
      to_q: Math.trunc(Number(outpost.center_q)),
      to_r: Math.trunc(Number(outpost.center_r)),
      outpost,
    };
  }
  const mainCitadel = await lookupMainCitadelForMarch(tx, marchRow, opts);
  if (!mainCitadel) {
    return {
      rerouted: false,
      targetType: 'citadel',
      citadelId: marchRow?.citadel_id || null,
      to_q: Math.trunc(Number(marchRow?.to_q ?? 0)),
      to_r: Math.trunc(Number(marchRow?.to_r ?? 0)),
    };
  }
  return {
    rerouted: true,
    reason: outpost ? 'ORIGIN_OUTPOST_RUINED' : 'ORIGIN_OUTPOST_DELETED',
    targetType: 'citadel',
    citadelId: mainCitadel.citadel_id,
    to_q: Math.trunc(Number(mainCitadel.center_q)),
    to_r: Math.trunc(Number(mainCitadel.center_r)),
    clearedOutpostId: String(targetOutpostId),
    citadel: mainCitadel,
  };
}

/**
 * Resupplies Food & Water onto an in-transit or stationed march from a friendly (Owner / Ally / Clan)
 * active Outpost's local warehouse stock.
 */
export async function resupplyMarchAtFriendlyOutpost(
  tx,
  marchRow,
  outpost,
  requesterPlayer,
  ownerPlayer = null,
  nowMs = Date.now(),
) {
  if (!outpost || outpost.status !== 'active') {
    throw makeRealmError('OUTPOST_NOT_ACTIVE', 'Tiền Đồn không ở trạng thái hoạt động, không thể tiếp tế.');
  }
  if (!canPlayerAccessOutpostResupply(outpost, requesterPlayer, ownerPlayer)) {
    throw makeRealmError('OUTPOST_RESUPPLY_FORBIDDEN', 'Chỉ chủ sở hữu hoặc thành viên Đồng Minh / Gia Tộc mới được tiếp tế tại Tiền Đồn này.');
  }
  const now = toEpochMs(nowMs, Date.now());
  const nowIso = new Date(now).toISOString();
  const sup = computeMarchSupplyStatus(marchRow, now);
  if (sup.isPetMarch) {
    return {
      resupplied: false,
      isAllyResupply: String(requesterPlayer?.user_id || '') !== String(outpost.user_id || ''),
      foodTaken: 0,
      waterTaken: 0,
      remainingFoodStock: Math.max(0, Math.floor(Number(outpost.food_stock || 0))),
      remainingWaterStock: Math.max(0, Math.floor(Number(outpost.water_stock || 0))),
      march: marchRow,
    };
  }

  const availFood = Math.max(0, Number(outpost.food_stock || 0));
  const availWater = Math.max(0, Number(outpost.water_stock || 0));
  const foodDeficit = Math.max(0, Number((sup.foodCapTons - sup.foodTonsLeft).toFixed(4)));
  const waterDeficit = Math.max(0, Number((sup.waterCapTons - sup.waterTonsLeft).toFixed(4)));

  const foodTaken = Number(Math.min(availFood, foodDeficit).toFixed(4));
  const waterTaken = Number(Math.min(availWater, waterDeficit).toFixed(4));

  const nextFoodStock = Number(Math.max(0, availFood - foodTaken).toFixed(4));
  const nextWaterStock = Number(Math.max(0, availWater - waterTaken).toFixed(4));
  const newFoodTons = Number(Math.min(sup.foodCapTons, sup.foodTonsLeft + foodTaken).toFixed(4));
  const newWaterTons = Number(Math.min(sup.waterCapTons, sup.waterTonsLeft + waterTaken).toFixed(4));
  const newFoodDays = sup.foodCapTons > 0 ? Number((3 * (newFoodTons / sup.foodCapTons)).toFixed(4)) : 0;
  const newWaterDays = sup.waterCapTons > 0 ? Number((2 * (newWaterTons / sup.waterCapTons)).toFixed(4)) : 0;

  const isAllyResupply = String(requesterPlayer?.user_id || '') !== String(outpost.user_id || '');
  const nextCargo = {
    ...(marchRow?.cargo_json && typeof marchRow.cargo_json === 'object' ? marchRow.cargo_json : {}),
    foodCapTons: sup.foodCapTons,
    waterCapTons: sup.waterCapTons,
    foodTonsStart: newFoodTons,
    waterTonsStart: newWaterTons,
    foodDaysLeft: newFoodDays,
    waterDaysLeft: newWaterDays,
    suppliesStartedAt: nowIso,
    lastResuppliedAt: nowIso,
    lastResuppliedOutpostId: outpost.outpost_id,
  };
  const nextRelay = {
    ...(marchRow?.relay_meta && typeof marchRow.relay_meta === 'object' ? marchRow.relay_meta : {}),
    lastResupply: {
      outpostId: outpost.outpost_id,
      foodTaken,
      waterTaken,
      isAllyResupply,
      at: nowIso,
    },
  };

  if (isPgTx(tx)) {
    await tx.query(
      `UPDATE realm.outposts
       SET food_stock = GREATEST(0, food_stock - $1),
           water_stock = GREATEST(0, water_stock - $2),
           updated_at = $3::timestamptz
       WHERE outpost_id = $4;`,
      [Math.ceil(foodTaken), Math.ceil(waterTaken), nowIso, outpost.outpost_id],
    );
    if (marchRow?.march_id) {
      await tx.query(
        `UPDATE realm.marches
         SET cargo_json = $1::jsonb, relay_meta = $2::jsonb, updated_at = $3::timestamptz
         WHERE march_id = $4;`,
        [JSON.stringify(nextCargo), JSON.stringify(nextRelay), nowIso, marchRow.march_id],
      );
    }
  }
  outpost.food_stock = nextFoodStock;
  outpost.water_stock = nextWaterStock;
  outpost.updated_at = nowIso;
  if (marchRow && typeof marchRow === 'object') {
    marchRow.cargo_json = nextCargo;
    marchRow.relay_meta = nextRelay;
    marchRow.updated_at = nowIso;
  }

  return {
    resupplied: foodTaken > 0 || waterTaken > 0,
    isAllyResupply,
    foodTaken,
    waterTaken,
    remainingFoodStock: nextFoodStock,
    remainingWaterStock: nextWaterStock,
    march: marchRow,
  };
}

function isPgTx(tx) {
  return Boolean(tx && typeof tx.query === 'function');
}

async function resolveSeasonRow(tx, seasonId, params = {}) {
  if (params?.season) return params.season;
  if (isPgTx(tx) && seasonId) {
    const res = await tx.query(
      `SELECT * FROM realm.seasons WHERE season_id = $1 LIMIT 1;`,
      [String(seasonId)],
    );
    if (res?.rows?.[0]) return res.rows[0];
  }
  return tx?.season || null;
}

function resolveSegmentBiomeTimeMult(tile, stacks, wagonCount) {
  if (!tile) return 1;
  if (tile.road) return 0.65; // Quan Dao -35% travel time

  const hasCavalry = stacks.some((s) => s.unitType === 'cavalry' && s.count > 0);
  const hasShield = stacks.some((s) => s.unitType === 'shield' && s.count > 0);

  switch (tile.biomeId) {
    case 1:
      return 1 / 1.2; // +20% speed
    case 2:
      return 1 / 0.75; // -25% speed
    case 3:
      return 1 / 0.65; // -35% speed
    case 5:
      return (hasCavalry || wagonCount > 0) ? (1 / 0.7) : 1; // Cav & Wagons -30%
    case 7:
      return 1 / 1.15; // +15% speed
    case 11:
      return (hasShield || wagonCount > 0) ? (1 / 0.6) : 1; // Wagons & Shield -40%
    case 12:
      return hasCavalry ? (1 / 1.1) : 1; // Cav +10%
    default:
      return 1;
  }
}

function assertCommandRadiusWithinLimit(originRaw, pathSteps, limit, roleLabel) {
  if (!originRaw) return;
  const origin = normalizeHexCoord(originRaw);
  for (const step of pathSteps) {
    const dist = hexDistance(origin.q, origin.r, step.q, step.r);
    if (dist > limit) {
      throw makeRealmError(
        'EXCEEDS_COMMAND_RADIUS',
        `hex (${step.q}, ${step.r}) is distance ${dist} (> ${limit} ${roleLabel} limit) from (${origin.q}, ${origin.r})`,
      );
    }
  }
}

function buildLockedFormationStacks(rawUnits, rawExplicitStacks, defaultTrainLevel, commanderCap) {
  const isExplicitStacks = Array.isArray(rawExplicitStacks);
  const sourceList = isExplicitStacks ? rawExplicitStacks : rawUnits;
  if (!Array.isArray(sourceList) || sourceList.length === 0) {
    throw makeRealmError('INVALID_MARCH_UNITS', 'march requires at least one unit entry');
  }

  let totalUnits = 0;
  const normalizedEntries = [];

  for (const entry of sourceList) {
    if (!entry || typeof entry !== 'object') continue;
    const unitType = String(entry.unitType ?? entry.unit_type ?? entry.type ?? '').trim();
    const count = Math.floor(Number(entry.count ?? entry.qty ?? 0));
    if (!Number.isFinite(count) || count <= 0) continue;

    if (isExplicitStacks && count > MAX_UNITS_PER_HEX) {
      throw makeRealmError(
        'EXCEEDS_HEX_STACK_CAP',
        `explicit stack (${unitType}: ${count}) exceeds MAX_UNITS_PER_HEX (${MAX_UNITS_PER_HEX})`,
      );
    }

    const trained = applyEliteTrainingLv10(unitType, entry.trainLevel ?? entry.train_level ?? defaultTrainLevel);
    totalUnits += count;
    normalizedEntries.push({
      unitType: trained.unitType,
      count,
      trainLevel: trained.level,
      paceMinPerHex: trained.paceMinPerHex,
      foodMult: trained.foodMult,
      waterMult: trained.waterMult,
      generalId: entry.generalId || null,
    });
  }

  if (totalUnits <= 0) {
    throw makeRealmError('INVALID_MARCH_UNITS', 'march total troop count must be greater than 0');
  }

  if (totalUnits > commanderCap) {
    throw makeRealmError(
      'EXCEEDS_COMMANDER_TROOP_CAP',
      `total troops ${totalUnits} exceeds commander cap ${commanderCap}`,
    );
  }

  const stacks = [];
  let stackIndex = 0;
  for (const entry of normalizedEntries) {
    let remaining = entry.count;
    while (remaining > 0) {
      const chunk = Math.min(MAX_UNITS_PER_HEX, remaining);
      stacks.push({
        stackIndex,
        unitType: entry.unitType,
        count: chunk,
        generalSlot: 1,
        generalId: entry.generalId,
        trainLevel: entry.trainLevel,
        paceMinPerHex: entry.paceMinPerHex,
        foodMult: entry.foodMult,
        waterMult: entry.waterMult,
        formationLocked: true,
      });
      remaining -= chunk;
      stackIndex += 1;
    }
  }

  return { stacks, totalUnits };
}

function validatePathWaterPassability(pathSteps, seasonState, opts, worldCtx) {
  const useLinhChu = Boolean(opts.useLinhChu);
  const hasBridge = Boolean(opts.hasBridge);
  const tileFn = typeof opts.tileResolver === 'function'
    ? opts.tileResolver
    : (q, r) => getTile(q, r, worldCtx.seasonSeed, worldCtx.cfg);

  const tiles = [];
  for (const step of pathSteps) {
    const tile = tileFn(step.q, step.r);
    if (tile?.water === 'sea' && !useLinhChu) {
      throw makeRealmError(
        'SEA_IMPASSABLE_WITHOUT_LINH_CHU',
        `sea hex (${step.q}, ${step.r}) is impassable without Linh Chu (even in winter)`,
      );
    }
    if ((tile?.water === 'river' || tile?.water === 'lake') && !useLinhChu && !hasBridge && !seasonState.riversFrozenPassable) {
      throw makeRealmError(
        'WATER_IMPASSABLE_WITHOUT_BRIDGE_OR_BOAT',
        `${tile.water} hex (${step.q}, ${step.r}) requires bridge, Linh Chu, or winter freeze`,
      );
    }
    tiles.push(tile);
  }
  return tiles;
}

/**
 * Resolves commander troop capacity (200..800) from a Pet type ID, Pet row, or rarity key.
 */
export function getCommanderTroopCap(petTypeOrRarity) {
  if (petTypeOrRarity && typeof petTypeOrRarity === 'object') {
    if (petTypeOrRarity.is_hon_nguyen || petTypeOrRarity.hon_nguyen) return 800;
    if (petTypeOrRarity.is_evolved || petTypeOrRarity.evolved) return 700;
    const objKey = String(
      petTypeOrRarity.display_rarity_key ||
      petTypeOrRarity.rarity_key ||
      petTypeOrRarity.pet_type ||
      '',
    ).trim().toLowerCase();
    if (Object.hasOwn(COMMANDER_CAP_BY_RARITY, objKey)) {
      return COMMANDER_CAP_BY_RARITY[objKey];
    }
    if (petTypeOrRarity.pet_type) {
      return getCommanderTroopCap(petTypeOrRarity.pet_type);
    }
    return 200;
  }

  const rawKey = String(petTypeOrRarity ?? '').trim();
  if (!rawKey) return 200;

  const petMeta = PET_BY_TYPE[rawKey];
  const resolvedKey = String(
    petMeta?.display_rarity_key || petMeta?.rarity_key || rawKey,
  ).trim().toLowerCase();

  return COMMANDER_CAP_BY_RARITY[resolvedKey] ?? 200;
}

/**
 * Validates terrain, commander caps, 100/hex stack locking, command radii, forest drift,
 * and 3-compartment cargo logistics, then creates a timestamp-based march.
 */
export async function createMarch(tx, userId, params = {}, nowMs = Date.now()) {
  const uid = String(userId);
  const now = toEpochMs(nowMs, Date.now());
  const nowIso = new Date(now).toISOString();
  const seasonId = String(params.seasonId || tx?.season?.season_id || 'season_1');

  if (!Array.isArray(params.path) || params.path.length === 0) {
    throw makeRealmError('INVALID_MARCH_PATH', 'params.path must be a non-empty array of hex coordinates');
  }
  const normalizedPath = params.path.map(normalizeHexCoord);

  const seasonRow = await resolveSeasonRow(tx, seasonId, params);
  const worldCtx = resolveWorldContext(params, seasonRow);

  const seasonState = getSeasonAndDaylightState(now, {
    ...params,
    seasonStartedAt: params.seasonStartedAt ?? seasonRow?.starts_at,
  });

  validatePathWaterPassability(normalizedPath, seasonState, params, worldCtx);

  let commanderCap;
  if (params.commanderCap !== undefined && params.commanderCap !== null) {
    const emptyOrBool = typeof params.commanderCap === 'boolean' || String(params.commanderCap).trim() === '';
    const parsedCap = emptyOrBool ? NaN : Number(params.commanderCap);
    const flooredCap = Number.isFinite(parsedCap) ? Math.floor(parsedCap) : NaN;
    if (!Number.isFinite(flooredCap) || flooredCap <= 0) {
      throw makeRealmError('INVALID_COMMANDER_CAP', `commanderCap '${params.commanderCap}' must be a positive finite integer`);
    }
    commanderCap = flooredCap;
  } else {
    commanderCap = getCommanderTroopCap(params.commanderPetType ?? params.commanderRarity ?? 'common');
  }

  const rawUnits = params.units ?? tx?.units ?? [];
  const { stacks, totalUnits } = buildLockedFormationStacks(
    rawUnits,
    params.stacks,
    params.trainLevel ?? 0,
    commanderCap,
  );

  const generalLimit = params.isStrategist ? STRATEGIST_RADIUS : GENERAL_RADIUS;
  assertCommandRadiusWithinLimit(params.generalOrigin, normalizedPath, generalLimit, params.isStrategist ? 'strategist' : 'general');
  assertCommandRadiusWithinLimit(params.marshalOrigin, normalizedPath, MARSHAL_RADIUS, 'marshal');

  const hasScout = Boolean(params.hasScout || params.has_scout || stacks.some((s) => s.unitType === 'scout'));
  const hasMage = Boolean(params.hasMage || params.has_mage || stacks.some((s) => s.unitType === 'mage'));

  const bottleneckPace = stacks.reduce((maxPace, s) => Math.max(maxPace, s.paceMinPerHex), 0);
  const onQuanDaoAll = normalizedPath.every((s) => isRoadHex(s.q, s.r, worldCtx.cfg));
  const useLinhChu = Boolean(params.useLinhChu);
  const rawGoodsList = Array.isArray(params.goodsList) ? params.goodsList : [];

  const logistics = computeCargoCompartments(
    totalUnits,
    rawGoodsList,
    params.wagonsCount ?? params.cartsCount ?? 0,
    useLinhChu,
    { ...params, onQuanDao: onQuanDaoAll },
  );

  const landSpeedMult = useLinhChu ? 1.0 : logistics.speedMultiplier;
  const drift = resolveForestDriftPath(normalizedPath, {
    ...params,
    season: seasonRow ?? params.season,
    gridSize: worldCtx.gridSize,
    seasonSeed: worldCtx.seasonSeed,
    capitalQ: worldCtx.cfg.CAPITAL_Q,
    capitalR: worldCtx.cfg.CAPITAL_R,
    capitalHexRadius: worldCtx.cfg.CAPITAL_HEX_RADIUS,
    noBaseHalf: worldCtx.cfg.NO_BASE_HALF,
    hasScout,
    hasMage,
    useLinhChu,
    riversFrozenPassable: seasonState.riversFrozenPassable,
    paceMinPerHex: bottleneckPace / Math.max(0.1, landSpeedMult),
  });

  const resolvedPath = drift.resolvedPath;
  const tileFn = typeof params.tileResolver === 'function'
    ? params.tileResolver
    : (q, r) => getTile(q, r, worldCtx.seasonSeed, worldCtx.cfg);

  let totalMinutes = 0;
  let totalHexes = 0;
  for (let i = 1; i < resolvedPath.length; i += 1) {
    const prev = resolvedPath[i - 1];
    const curr = resolvedPath[i];
    const dist = hexDistance(prev.q, prev.r, curr.q, curr.r);
    if (dist <= 0) continue;
    const tile = tileFn(curr.q, curr.r);
    let segSpeedMult = useLinhChu ? 1.0 : logistics.speedMultiplier;
    let segTimeMult = 1;

    if (useLinhChu && tile?.water) {
      segSpeedMult = tile.biomeId === 14 ? 2.0 * 1.3 : 2.0;
    } else {
      segTimeMult = resolveSegmentBiomeTimeMult(tile, stacks, logistics.wagonCount);
    }
    const segPace = (bottleneckPace / Math.max(0.1, segSpeedMult)) * segTimeMult;
    totalMinutes += dist * segPace;
    totalHexes += dist;
  }

  const startStep = resolvedPath[0];
  const endStep = resolvedPath[resolvedPath.length - 1];
  const missionType = String(params.missionType || 'march');
  const fromOutpostId = params.fromOutpostId ?? params.from_outpost_id ?? null;
  const toOutpostId = params.toOutpostId ?? params.to_outpost_id ?? null;
  const rawRelayMeta = params.relayMeta ?? params.relay_meta ?? null;

  let originOutpost = null;
  if (fromOutpostId && params.skipOriginStatusCheck !== true) {
    originOutpost = await lookupOutpostById(tx, fromOutpostId, params);
    if (!originOutpost) {
      throw makeRealmError('OUTPOST_NOT_FOUND', `Không tìm thấy Tiền Đồn xuất phát '${fromOutpostId}'.`);
    }
    if (originOutpost.user_id != null && String(originOutpost.user_id) !== uid) {
      throw makeRealmError('OUTPOST_NOT_OWNED', 'Bạn không sở hữu Tiền Đồn xuất phát này.');
    }
    if (originOutpost.status !== 'active') {
      throw makeRealmError(
        'OUTPOST_OUTBOUND_BLOCKED',
        `Tiền Đồn '${originOutpost.outpost_id}' đang ở trạng thái '${originOutpost.status}', không thể xuất quân.`,
      );
    }
  }

  const miningCampHarvestBonus = Boolean(
    missionType === 'harvest'
    && originOutpost?.specialty === 'mining_camp'
    && originOutpost?.status === 'active'
    && hexDistance(Number(originOutpost.center_q), Number(originOutpost.center_r), endStep.q, endStep.r) <= 20,
  );
  if (miningCampHarvestBonus && totalMinutes > 0) {
    totalMinutes = computeMiningCampHarvestDuration(totalMinutes, originOutpost, endStep);
  }

  const wheelBroken = Boolean(
    logistics.stoneRoadWheelBreakChance > 0 && (params.wheelBroken === true || params.triggerWheelBreak === true),
  );
  if (wheelBroken) {
    totalMinutes += logistics.wheelRepairMinutes;
  }

  const avgFoodMult = Number(
    (stacks.reduce((acc, s) => acc + s.foodMult * s.count, 0) / totalUnits).toFixed(4),
  );
  const avgWaterMult = Number(
    (stacks.reduce((acc, s) => acc + s.waterMult * s.count, 0) / totalUnits).toFixed(4),
  );

  const startTile = tileFn(resolvedPath[0].q, resolvedPath[0].r);
  const fallbackSpeedMult = (useLinhChu && startTile?.water)
    ? (startTile.biomeId === 14 ? 2.0 * 1.3 : 2.0)
    : landSpeedMult;
  const effectivePace = totalHexes > 0
    ? Number((totalMinutes / totalHexes).toFixed(4))
    : Number((bottleneckPace / Math.max(0.1, fallbackSpeedMult)).toFixed(4));

  const etaIso = new Date(now + Math.round(totalMinutes * MS_PER_MINUTE)).toISOString();
  const marchId = String(params.marchId || `m_${seasonId}_${uid}_${now}`);
  const relayMeta = {
    ...(rawRelayMeta && typeof rawRelayMeta === 'object' ? rawRelayMeta : {}),
    ...(fromOutpostId ? { originOutpostId: String(fromOutpostId) } : {}),
    ...(toOutpostId ? { destOutpostId: String(toOutpostId) } : {}),
    ...(miningCampHarvestBonus ? { miningCampHarvestBonus: true, harvestTimeReductionPct: 25 } : {}),
  };
  const hasRelayColumns = Boolean(fromOutpostId || toOutpostId || Object.keys(relayMeta).length > 0);
  let citadelId = params.citadelId || tx?.citadel?.citadel_id || null;
  let resolvedPlayerId = params.playerId || tx?.citadel?.player_id || null;

  if (!citadelId && Array.isArray(tx?.citadels)) {
    const foundCit = tx.citadels.find((c) => c && String(c.user_id) === uid);
    citadelId = foundCit?.citadel_id || null;
    if (!resolvedPlayerId) resolvedPlayerId = foundCit?.player_id || null;
  }
  if (!citadelId && isPgTx(tx)) {
    const citRes = await tx.query(
      `SELECT citadel_id, player_id FROM realm.citadels WHERE season_id = $1 AND user_id = $2 LIMIT 1;`,
      [seasonId, uid],
    );
    citadelId = citRes?.rows?.[0]?.citadel_id || null;
    if (!resolvedPlayerId) resolvedPlayerId = citRes?.rows?.[0]?.player_id || null;
  }
  citadelId = String(citadelId || `cit_${seasonId}_${uid}`);
  const playerId = String(resolvedPlayerId || `${seasonId}:${uid}`);

  const unitsJson = {
    stacks,
    totalUnits,
    commanderPetType: params.commanderPetType || null,
    commanderCap,
    avgFoodMult,
    avgWaterMult,
  };

  const extraCargoMeta = (params.extraCargoMeta && typeof params.extraCargoMeta === 'object')
    ? params.extraCargoMeta
    : {};
  const endTile = tileFn(endStep.q, endStep.r);
  const foodCapTons = Number(logistics.baseFoodTons.toFixed(4));
  const waterCapTons = Number(logistics.baseWaterTons.toFixed(4));
  const hasExplicitFood = params.carriedFoodTons !== undefined && params.carriedFoodTons !== null && Number.isFinite(Number(params.carriedFoodTons));
  const hasExplicitWater = params.carriedWaterTons !== undefined && params.carriedWaterTons !== null && Number.isFinite(Number(params.carriedWaterTons));
  const foodTonsStart = hasExplicitFood
    ? Number(Math.max(0, Math.min(foodCapTons, Number(params.carriedFoodTons))).toFixed(4))
    : foodCapTons;
  const waterTonsStart = hasExplicitWater
    ? Number(Math.max(0, Math.min(waterCapTons, Number(params.carriedWaterTons))).toFixed(4))
    : waterCapTons;
  const initialFoodDaysLeft = hasExplicitFood
    ? (foodCapTons > 0 ? Number((logistics.foodDaysCapacity * (foodTonsStart / foodCapTons)).toFixed(4)) : 0)
    : logistics.foodDaysCapacity;
  const initialWaterDaysLeft = hasExplicitWater
    ? (waterCapTons > 0 ? Number((logistics.waterDaysCapacity * (waterTonsStart / waterCapTons)).toFixed(4)) : 0)
    : logistics.waterDaysCapacity;
  const cargoJson = {
    ...extraCargoMeta,
    roundTripLegMs: Number(extraCargoMeta.roundTripLegMs || Math.max(15_000, Math.round(totalMinutes * MS_PER_MINUTE))),
    foodDaysLeft: initialFoodDaysLeft,
    waterDaysLeft: initialWaterDaysLeft,
    foodTonsStart,
    foodCapTons,
    waterTonsStart,
    waterCapTons,
    suppliesStartedAt: params.suppliesStartedAt || nowIso,
    targetBiomeId: Number(endTile?.biomeId ?? 1),
    goodsList: rawGoodsList.map((g) => ({ ...g })),
    totalGoodsTons: logistics.totalGoodsTons,
    edibleGoodsTons: logistics.edibleGoodsTons,
    eatTradeGoodsIfStarving: Boolean(params.eatTradeGoodsIfStarving),
    useLinhChu,
    resolvedPath,
    driftedSteps: drift.driftedSteps,
    extraHexes: drift.extraHexes,
    wheelBroken,
    wheelRepairApplied: wheelBroken,
    wheelRepairMinutesApplied: wheelBroken ? logistics.wheelRepairMinutes : 0,
    lastSettledAt: nowIso,
  };

  let marchRow;
  if (isPgTx(tx)) {
    const insSql = hasRelayColumns
      ? `INSERT INTO realm.marches (
           march_id, season_id, player_id, citadel_id, mission_type, status,
           from_q, from_r, to_q, to_r, cur_q, cur_r,
           units_json, cargo_json, carts_count, has_scout, has_mage,
           pace_min_per_hex, started_at, eta_at, updated_at,
           from_outpost_id, to_outpost_id, relay_meta
         )
         VALUES (
           $1, $2, $3, $4, $5, 'marching',
           $6, $7, $8, $9, $10, $11,
           $12::jsonb, $13::jsonb, $14, $15, $16,
           $17, $18::timestamptz, $19::timestamptz, $20::timestamptz,
           $21, $22, $23::jsonb
         )
         RETURNING *;`
      : `INSERT INTO realm.marches (
           march_id, season_id, player_id, citadel_id, mission_type, status,
           from_q, from_r, to_q, to_r, cur_q, cur_r,
           units_json, cargo_json, carts_count, has_scout, has_mage,
           pace_min_per_hex, started_at, eta_at, updated_at
         )
         VALUES (
           $1, $2, $3, $4, $5, 'marching',
           $6, $7, $8, $9, $10, $11,
           $12::jsonb, $13::jsonb, $14, $15, $16,
           $17, $18::timestamptz, $19::timestamptz, $20::timestamptz
         )
         RETURNING *;`;
    const insParams = [
      marchId,
      seasonId,
      playerId,
      citadelId,
      missionType,
      startStep.q,
      startStep.r,
      endStep.q,
      endStep.r,
      startStep.q,
      startStep.r,
      JSON.stringify(unitsJson),
      JSON.stringify(cargoJson),
      logistics.wagonCount,
      hasScout,
      hasMage,
      effectivePace,
      nowIso,
      etaIso,
      nowIso,
      ...(hasRelayColumns ? [fromOutpostId ? String(fromOutpostId) : null, toOutpostId ? String(toOutpostId) : null, JSON.stringify(relayMeta)] : []),
    ];
    const insRes = await tx.query(insSql, insParams);
    marchRow = insRes?.rows?.[0] || {
      march_id: marchId,
      season_id: seasonId,
      player_id: playerId,
      citadel_id: citadelId,
      mission_type: missionType,
      status: 'marching',
      from_q: startStep.q,
      from_r: startStep.r,
      to_q: endStep.q,
      to_r: endStep.r,
      cur_q: startStep.q,
      cur_r: startStep.r,
      units_json: unitsJson,
      cargo_json: cargoJson,
      carts_count: logistics.wagonCount,
      has_scout: hasScout,
      has_mage: hasMage,
      pace_min_per_hex: effectivePace,
      started_at: nowIso,
      eta_at: etaIso,
      updated_at: nowIso,
      from_outpost_id: fromOutpostId ? String(fromOutpostId) : null,
      to_outpost_id: toOutpostId ? String(toOutpostId) : null,
      relay_meta: relayMeta,
    };
  } else {
    marchRow = {
      march_id: marchId,
      season_id: seasonId,
      player_id: playerId,
      citadel_id: citadelId,
      mission_type: missionType,
      status: 'marching',
      from_q: startStep.q,
      from_r: startStep.r,
      to_q: endStep.q,
      to_r: endStep.r,
      cur_q: startStep.q,
      cur_r: startStep.r,
      units_json: unitsJson,
      cargo_json: cargoJson,
      carts_count: logistics.wagonCount,
      has_scout: hasScout,
      has_mage: hasMage,
      pace_min_per_hex: effectivePace,
      started_at: nowIso,
      eta_at: etaIso,
      updated_at: nowIso,
      from_outpost_id: fromOutpostId ? String(fromOutpostId) : null,
      to_outpost_id: toOutpostId ? String(toOutpostId) : null,
      relay_meta: relayMeta,
    };
    if (Array.isArray(tx?.marches)) {
      tx.marches.push(marchRow);
    }
  }

  const roundedTotalMinutes = Number(totalMinutes.toFixed(2));
  return {
    march: marchRow,
    stacks,
    logistics,
    seasonState,
    drift,
    totalHexes,
    paceMinPerHex: effectivePace,
    totalMinutes: roundedTotalMinutes,
    etaMinutes: roundedTotalMinutes,
    roundTripMinutes: Number((roundedTotalMinutes * 2).toFixed(2)),
  };
}

function consumeEdibleCargoForStarvation(goodsList, neededFoodDays, initialUnits) {
  if (neededFoodDays <= 0 || initialUnits <= 0 || goodsList.length === 0) {
    return { coveredFoodDays: 0, consumedTons: 0 };
  }
  // 100 units carry 100 tons for 3 days => 1 army-day requires (units / 3) tons
  const tonsPerDay = Math.max(0.0001, initialUnits / 3);
  const neededTons = neededFoodDays * tonsPerDay;
  let remainingNeed = neededTons;
  let consumedTons = 0;

  for (const item of goodsList) {
    if (remainingNeed <= 0) break;
    const metrics = resolveGoodsItemMetrics(item);
    if (!metrics.edible || metrics.tons <= 0) continue;

    const takeTons = Math.min(metrics.tons, remainingNeed);
    if (item.tons !== undefined && item.tons !== null && Number.isFinite(Number(item.tons))) {
      item.tons = Math.max(0, Number((metrics.tons - takeTons).toFixed(4)));
    } else {
      const unitTons = Math.max(0.0001, Number(item.unitTons ?? item.tonsPerUnit ?? 1) || 1);
      const curQty = Math.max(0, Number(item.qty ?? item.quantity ?? item.amount ?? 0) || 0);
      const nextQty = Math.max(0, Number((curQty - takeTons / unitTons).toFixed(4)));
      if (item.qty !== undefined) item.qty = nextQty;
      else if (item.quantity !== undefined) item.quantity = nextQty;
      else if (item.amount !== undefined) item.amount = nextQty;
    }
    consumedTons += takeTons;
    remainingNeed -= takeTons;
  }

  return {
    coveredFoodDays: consumedTons / tonsPerDay,
    consumedTons: Number(consumedTons.toFixed(4)),
  };
}

function resolveCurrentMarchCoordinates(marchRow, resolvedPath, progress) {
  const clamped = Math.max(0, Math.min(1, Number(progress) || 0));
  if (clamped >= 1 && marchRow.to_q !== undefined && marchRow.to_r !== undefined) {
    return { cur_q: Math.trunc(Number(marchRow.to_q)), cur_r: Math.trunc(Number(marchRow.to_r)) };
  }
  if (clamped <= 0 && marchRow.from_q !== undefined && marchRow.from_r !== undefined) {
    return { cur_q: Math.trunc(Number(marchRow.from_q)), cur_r: Math.trunc(Number(marchRow.from_r)) };
  }
  if (Array.isArray(resolvedPath) && resolvedPath.length >= 2) {
    const scaled = clamped * (resolvedPath.length - 1);
    const idx0 = Math.min(resolvedPath.length - 1, Math.max(0, Math.floor(scaled)));
    const idx1 = Math.min(resolvedPath.length - 1, idx0 + 1);
    const p0 = resolvedPath[idx0];
    const p1 = resolvedPath[idx1];
    if (p0 && p1) {
      const t = scaled - idx0;
      return {
        cur_q: Math.round(Number(p0.q) + (Number(p1.q) - Number(p0.q)) * t),
        cur_r: Math.round(Number(p0.r) + (Number(p1.r) - Number(p0.r)) * t),
      };
    }
  } else if (Array.isArray(resolvedPath) && resolvedPath.length === 1 && resolvedPath[0]) {
    return { cur_q: Math.trunc(Number(resolvedPath[0].q)), cur_r: Math.trunc(Number(resolvedPath[0].r)) };
  }
  if (
    marchRow.from_q !== undefined && marchRow.from_r !== undefined
    && marchRow.to_q !== undefined && marchRow.to_r !== undefined
  ) {
    return {
      cur_q: Math.round(Number(marchRow.from_q) + (Number(marchRow.to_q) - Number(marchRow.from_q)) * clamped),
      cur_r: Math.round(Number(marchRow.from_r) + (Number(marchRow.to_r) - Number(marchRow.from_r)) * clamped),
    };
  }
  return {
    cur_q: Math.trunc(Number(marchRow.cur_q ?? marchRow.from_q ?? 0) || 0),
    cur_r: Math.trunc(Number(marchRow.cur_r ?? marchRow.from_r ?? 0) || 0),
  };
}

function scaleStacksProportionally(stacks, survivingUnits) {
  if (!Array.isArray(stacks) || stacks.length === 0) return [];
  const origCounts = stacks.map((s) => Math.max(0, Math.floor(Number(s.count) || 0)));
  const totalBefore = origCounts.reduce((sum, c) => sum + c, 0);
  const target = Math.max(0, Math.min(totalBefore, Math.floor(Number(survivingUnits) || 0)));
  if (totalBefore <= 0 || target <= 0) {
    return stacks.map((s) => ({ ...s, count: 0 }));
  }

  const ratio = target / totalBefore;
  let assigned = 0;
  const items = stacks.map((s, idx) => {
    const orig = origCounts[idx];
    const cap = Math.min(orig, MAX_UNITS_PER_HEX);
    const exact = orig * ratio;
    const base = Math.min(cap, Math.floor(exact));
    assigned += base;
    return {
      idx,
      orig,
      cap,
      count: base,
      frac: exact - Math.floor(exact),
    };
  });

  let remaining = target - assigned;
  const order = [...items].sort((a, b) => (b.frac - a.frac) || (a.idx - b.idx));
  for (const entry of order) {
    if (remaining <= 0) break;
    if (entry.count < entry.cap) {
      entry.count += 1;
      remaining -= 1;
    }
  }
  while (remaining > 0) {
    let progressed = false;
    for (const entry of order) {
      if (remaining <= 0) break;
      if (entry.count < entry.cap) {
        entry.count += 1;
        remaining -= 1;
        progressed = true;
      }
    }
    if (!progressed) break;
  }

  return stacks.map((s, idx) => ({ ...s, count: items[idx].count }));
}

/**
 * Deterministic offline lazy settlement for in-flight, starved, or wheel-broken marches.
 * Clamps all unit counts and food/water compartments strictly >= 0.
 */
export async function settleArrivedOrBlockedMarches(tx, marchRow, nowMs = Date.now(), opts = {}) {
  const row = marchRow || {};
  const now = toEpochMs(nowMs, Date.now());
  const nowIso = new Date(now).toISOString();
  const seasonState = getSeasonAndDaylightState(now, opts);

  const unitsJson = row.units_json && typeof row.units_json === 'object' ? { ...row.units_json } : {};
  const cargoJson = row.cargo_json && typeof row.cargo_json === 'object' ? { ...row.cargo_json } : {};

  const initialUnits = Math.max(
    0,
    Math.floor(
      Number(
        unitsJson.totalUnits ??
        row.unit_count ??
        (Array.isArray(unitsJson.stacks) ? unitsJson.stacks.reduce((s, st) => s + (Number(st.count) || 0), 0) : 0),
      ) || 0,
    ),
  );

  let foodDaysLeft = Math.max(0, Number(cargoJson.foodDaysLeft ?? row.food_days_left ?? 0) || 0);
  let waterDaysLeft = Math.max(0, Number(cargoJson.waterDaysLeft ?? row.water_days_left ?? 0) || 0);
  const rawGoods = Array.isArray(cargoJson.goodsList) ? cargoJson.goodsList : (row.goods_list ?? []);
  const goodsList = Array.isArray(rawGoods) ? rawGoods.map((g) => ({ ...g })) : [];
  const rawEta = row.eta_at ?? row.arrive_at;

  if (row.status === 'arrived' || row.status === 'starved_wiped') {
    return {
      march_id: row.march_id || null,
      status: row.status,
      arrived: row.status === 'arrived',
      cur_q: Math.trunc(Number(row.cur_q ?? row.to_q ?? row.from_q ?? 0) || 0),
      cur_r: Math.trunc(Number(row.cur_r ?? row.to_r ?? row.from_r ?? 0) || 0),
      eta_at: rawEta ? new Date(toEpochMs(rawEta, now)).toISOString() : nowIso,
      initialUnits,
      survivingUnits: initialUnits,
      starvedLosses: 0,
      foodDaysLeft,
      waterDaysLeft,
      consumedEdibleTons: 0,
      wheelRepairDelayMinutes: 0,
      goodsList,
      march: row,
    };
  }

  const eatTradeGoods = Boolean(cargoJson.eatTradeGoodsIfStarving ?? row.eat_trade_goods_if_starving);

  const startedMs = toEpochMs(row.started_at ?? row.departed_at, now);
  let etaMs = toEpochMs(rawEta, now);
  const wheelBroken = Boolean(opts.wheelBroken || row.wheelBroken || cargoJson.wheelBroken);
  const needsWheelDelay = wheelBroken && !cargoJson.wheelRepairApplied;
  const wheelRepairDelayMinutes = needsWheelDelay ? 15 : 0;
  if (needsWheelDelay) {
    etaMs += wheelRepairDelayMinutes * MS_PER_MINUTE;
  }

  const drainFromMs = toEpochMs(cargoJson.lastSettledAt ?? row.last_settled_at, startedMs);
  const isClockSkewedBackwards = now < drainFromMs;
  const drainUntilMs = Math.max(drainFromMs, Math.min(now, Math.max(drainFromMs, etaMs)));

  const foodDrainMult = Math.max(0.1, Number(unitsJson.avgFoodMult ?? 1) * seasonState.winterWarmthFoodMult);
  const waterDrainMult = Math.max(0.1, Number(unitsJson.avgWaterMult ?? 1) * seasonState.waterDrainMult);

  let starvedFoodHours = 0;
  let starvedWaterHours = 0;
  const hasExplicitStarved =
    (row.elapsed_hours_starved !== undefined && row.elapsed_hours_starved !== null) ||
    (row.elapsed_hours_dehydrated !== undefined && row.elapsed_hours_dehydrated !== null);

  if (hasExplicitStarved) {
    const explicitFoodStarved = Math.max(0, Number(row.elapsed_hours_starved ?? 0) || 0);
    const explicitWaterStarved = Math.max(0, Number(row.elapsed_hours_dehydrated ?? row.elapsed_hours_starved ?? 0) || 0);
    starvedFoodHours = foodDaysLeft <= 0 ? explicitFoodStarved : 0;
    starvedWaterHours = waterDaysLeft <= 0 ? explicitWaterStarved : 0;
  } else {
    const elapsedHours = Math.max(0, (drainUntilMs - drainFromMs) / MS_PER_HOUR);
    const neededFoodDays = (elapsedHours / 24) * foodDrainMult;
    const neededWaterDays = (elapsedHours / 24) * waterDrainMult;

    if (foodDaysLeft >= neededFoodDays) {
      foodDaysLeft -= neededFoodDays;
    } else {
      starvedFoodHours = ((neededFoodDays - foodDaysLeft) / foodDrainMult) * 24;
      foodDaysLeft = 0;
    }

    if (waterDaysLeft >= neededWaterDays) {
      waterDaysLeft -= neededWaterDays;
    } else {
      starvedWaterHours = ((neededWaterDays - waterDaysLeft) / waterDrainMult) * 24;
      waterDaysLeft = 0;
    }
  }

  let consumedEdibleTons = 0;
  if (starvedFoodHours > 0 && eatTradeGoods) {
    const neededFoodDays = (starvedFoodHours / 24) * foodDrainMult;
    const eaten = consumeEdibleCargoForStarvation(goodsList, neededFoodDays, initialUnits);
    consumedEdibleTons = eaten.consumedTons;
    const uncoveredDays = Math.max(0, neededFoodDays - eaten.coveredFoodDays);
    starvedFoodHours = (uncoveredDays / foodDrainMult) * 24;
  }

  const foodAttritionRate = starvedFoodHours * 0.01;
  const waterAttritionRate = starvedWaterHours * 0.02;
  const totalAttritionRate = Math.min(1, Math.max(0, foodAttritionRate + waterAttritionRate));
  const starvedLosses = Math.min(initialUnits, Math.floor(initialUnits * totalAttritionRate));
  const survivingUnits = Math.max(0, initialUnits - starvedLosses);

  foodDaysLeft = Math.max(0, foodDaysLeft);
  waterDaysLeft = Math.max(0, waterDaysLeft);

  const effectiveNowMs = Math.max(now, drainFromMs);
  const durationMs = Math.max(0, etaMs - startedMs);
  const progress = durationMs === 0 ? 1 : Math.max(0, Math.min(1, (effectiveNowMs - startedMs) / durationMs));
  let { cur_q, cur_r } = (isClockSkewedBackwards && row.cur_q != null && row.cur_r != null)
    ? { cur_q: Math.trunc(Number(row.cur_q)), cur_r: Math.trunc(Number(row.cur_r)) }
    : resolveCurrentMarchCoordinates(row, cargoJson.resolvedPath, progress);
  let arrived = survivingUnits > 0 && effectiveNowMs >= etaMs;

  let status = row.status || 'marching';
  if (survivingUnits === 0) status = 'starved_wiped';
  else if (arrived) status = 'arrived';
  else if (needsWheelDelay) status = 'repairing';
  else status = row.status === 'retreating'
    ? 'retreating'
    : (row.status === 'returning' ? 'returning' : 'marching');

  let finalToQ = row.to_q;
  let finalToR = row.to_r;
  let finalToOutpostId = row.to_outpost_id ?? null;
  let nextRelayMeta = row.relay_meta && typeof row.relay_meta === 'object' ? { ...row.relay_meta } : {};
  let reroutedToMainCitadel = Boolean(nextRelayMeta.reroutedToCitadelId);
  let deliveredTo = null;
  let deliveredToCitadelId = null;
  let finalStartedAtIso = row.started_at || nowIso;
  let finalResolvedPath = cargoJson.resolvedPath;
  let relayColumnsUpdated = false;

  const isReturningOrRetreating = row.status === 'returning' || row.status === 'retreating';
  const hasOriginOrDestOutpostRef = Boolean(
    row.to_outpost_id
    || row.from_outpost_id
    || nextRelayMeta.originOutpostId
    || cargoJson.fromOutpostId,
  );

  // Pinned Review Focus #3: If returning/retreating march targets an origin outpost that was razed ('ruined') or deleted,
  // automatically reroute troops & cargo to the owner's Main Citadel with ZERO stranded troops!
  if (survivingUnits > 0 && isReturningOrRetreating && hasOriginOrDestOutpostRef && !nextRelayMeta.reroutedToCitadelId) {
    const dest = await resolveReturnDestination(tx, row, opts);
    if (dest.rerouted && dest.citadel) {
      reroutedToMainCitadel = true;
      relayColumnsUpdated = true;
      const pivotQ = cur_q;
      const pivotR = cur_r;
      const extraDist = hexDistance(pivotQ, pivotR, dest.to_q, dest.to_r);
      const pace = Number(row.pace_min_per_hex || 3.0) > 0 ? Number(row.pace_min_per_hex || 3.0) : 3.0;
      const rerouteStartMs = effectiveNowMs >= etaMs ? etaMs : effectiveNowMs;
      const rerouteEtaMs = rerouteStartMs + Math.round(extraDist * pace * MS_PER_MINUTE);

      finalToQ = dest.to_q;
      finalToR = dest.to_r;
      finalToOutpostId = null;
      finalStartedAtIso = new Date(rerouteStartMs).toISOString();
      etaMs = rerouteEtaMs;
      finalResolvedPath = [{ q: pivotQ, r: pivotR }, { q: dest.to_q, r: dest.to_r }];
      nextRelayMeta = {
        ...nextRelayMeta,
        reroutedFromOutpostId: dest.clearedOutpostId,
        rerouteReason: dest.reason,
        reroutedToCitadelId: dest.citadelId,
        reroutedAt: new Date(rerouteStartMs).toISOString(),
      };

      if (effectiveNowMs >= rerouteEtaMs) {
        arrived = true;
        status = 'arrived';
        cur_q = dest.to_q;
        cur_r = dest.to_r;
      } else {
        arrived = false;
        status = row.status === 'retreating' ? 'retreating' : 'returning';
      }
    }
  }

  const etaIso = new Date(etaMs).toISOString();
  const lastSettledAtIso = new Date(drainUntilMs).toISOString();
  const effectiveUpdatedAtIso = new Date(effectiveNowMs).toISOString();
  const { totalGoodsTons, edibleGoodsTons } = summarizeGoodsList(goodsList);
  const nextUnitsJson = {
    ...unitsJson,
    totalUnits: survivingUnits,
    ...(Array.isArray(unitsJson.stacks) ? { stacks: scaleStacksProportionally(unitsJson.stacks, survivingUnits) } : {}),
  };

  // Deliver surviving troops & cargo safely into Main Citadel when a rerouted returning march arrives (idempotent!)
  if (
    arrived
    && survivingUnits > 0
    && reroutedToMainCitadel
    && nextRelayMeta.reroutedToCitadelId
    && !nextRelayMeta.deliveredToCitadelAt
  ) {
    const mainCit = await lookupMainCitadelForMarch(
      tx,
      { ...row, citadel_id: nextRelayMeta.reroutedToCitadelId },
      opts,
    );
    if (mainCit) {
      deliveredTo = 'citadel';
      deliveredToCitadelId = mainCit.citadel_id;
      cur_q = Math.trunc(Number(mainCit.center_q));
      cur_r = Math.trunc(Number(mainCit.center_r));
      nextRelayMeta.deliveredToCitadelAt = effectiveUpdatedAtIso;
      relayColumnsUpdated = true;

      const unitTotals = {};
      if (Array.isArray(nextUnitsJson.stacks) && nextUnitsJson.stacks.length > 0) {
        for (const st of nextUnitsJson.stacks) {
          const ut = String(st?.unitType || st?.unit_type || '').trim();
          const cnt = Math.max(0, Math.floor(Number(st?.count || 0)));
          if (ut && cnt > 0) unitTotals[ut] = (unitTotals[ut] || 0) + cnt;
        }
      } else if (survivingUnits > 0) {
        unitTotals.infantry = survivingUnits;
      }

      if (isPgTx(tx)) {
        for (const [ut, cnt] of Object.entries(unitTotals)) {
          await tx.query(
            `INSERT INTO realm.army_units (
               unit_stack_id, season_id, player_id, citadel_id, unit_type, count, wounded, train_level, updated_at
             )
             VALUES ($1, $2, $3, $4, $5, $6, 0, 0, $7::timestamptz)
             ON CONFLICT (citadel_id, unit_type)
             DO UPDATE SET count = realm.army_units.count + EXCLUDED.count, updated_at = EXCLUDED.updated_at;`,
            [`stack_${mainCit.citadel_id}_${ut}`, String(row.season_id || 'season_1'), String(row.player_id || mainCit.player_id), mainCit.citadel_id, ut, cnt, effectiveUpdatedAtIso],
          );
        }
        if (goodsList.length > 0) {
          const invNext = { ...(mainCit.inventory_json && typeof mainCit.inventory_json === 'object' ? mainCit.inventory_json : {}) };
          for (const g of goodsList) {
            const id = String(g?.id || g?.item_id || '').trim();
            const qAdd = Math.max(0, Math.floor(Number(g?.qty ?? g?.quantity ?? g?.amount ?? g?.tons ?? 0)));
            if (id && qAdd > 0) invNext[id] = Math.max(0, Math.floor(Number(invNext[id] || 0))) + qAdd;
          }
          await tx.query(
            `UPDATE realm.citadels SET inventory_json = $1::jsonb, updated_at = $2::timestamptz WHERE citadel_id = $3;`,
            [JSON.stringify(invNext), effectiveUpdatedAtIso, mainCit.citadel_id],
          );
        }
      } else {
        if (Array.isArray(tx?.armyUnits)) {
          for (const [ut, cnt] of Object.entries(unitTotals)) {
            const existing = tx.armyUnits.find(
              (a) => a && String(a.citadel_id) === String(mainCit.citadel_id) && String(a.unit_type) === ut,
            );
            if (existing) existing.count = Math.max(0, Math.floor(Number(existing.count || 0))) + cnt;
            else tx.armyUnits.push({ citadel_id: mainCit.citadel_id, unit_type: ut, count: cnt, wounded: 0 });
          }
        }
        if (goodsList.length > 0) {
          mainCit.inventory_json = {
            ...(mainCit.inventory_json && typeof mainCit.inventory_json === 'object' ? mainCit.inventory_json : {}),
          };
          for (const g of goodsList) {
            const id = String(g?.id || g?.item_id || '').trim();
            const qAdd = Math.max(0, Math.floor(Number(g?.qty ?? g?.quantity ?? g?.amount ?? g?.tons ?? 0)));
            if (id && qAdd > 0) {
              mainCit.inventory_json[id] = Math.max(0, Math.floor(Number(mainCit.inventory_json[id] || 0))) + qAdd;
            }
          }
        }
      }
    }
  }

  const nextCargoJson = {
    ...cargoJson,
    ...(finalResolvedPath ? { resolvedPath: finalResolvedPath } : {}),
    foodDaysLeft,
    waterDaysLeft,
    goodsList,
    totalGoodsTons,
    edibleGoodsTons,
    eatTradeGoodsIfStarving: eatTradeGoods,
    wheelBroken,
    wheelRepairApplied: wheelBroken ? true : Boolean(cargoJson.wheelRepairApplied),
    lastSettledAt: lastSettledAtIso,
  };

  let updatedRow = {
    ...row,
    status,
    to_q: finalToQ,
    to_r: finalToR,
    cur_q,
    cur_r,
    started_at: finalStartedAtIso,
    eta_at: etaIso,
    units_json: nextUnitsJson,
    cargo_json: nextCargoJson,
    ...(finalToOutpostId !== undefined ? { to_outpost_id: finalToOutpostId } : {}),
    ...(Object.keys(nextRelayMeta).length > 0 || row.relay_meta ? { relay_meta: nextRelayMeta } : {}),
    updated_at: effectiveUpdatedAtIso,
    ...('arrive_at' in row ? { arrive_at: etaIso } : {}),
    ...('unit_count' in row ? { unit_count: survivingUnits } : {}),
    ...('food_days_left' in row ? { food_days_left: foodDaysLeft } : {}),
    ...('water_days_left' in row ? { water_days_left: waterDaysLeft } : {}),
    ...('goods_list' in row ? { goods_list: goodsList } : {}),
  };
  delete updatedRow.elapsed_hours_starved;
  delete updatedRow.elapsed_hours_dehydrated;

  if (isPgTx(tx) && row.march_id) {
    const updSql = relayColumnsUpdated
      ? `UPDATE realm.marches
         SET status = $1,
             cur_q = $2,
             cur_r = $3,
             units_json = $4::jsonb,
             cargo_json = $5::jsonb,
             eta_at = $6::timestamptz,
             updated_at = $8::timestamptz,
             to_q = $9,
             to_r = $10,
             to_outpost_id = $11,
             relay_meta = $12::jsonb,
             started_at = $13::timestamptz
         WHERE march_id = $7
         RETURNING *;`
      : `UPDATE realm.marches
         SET status = $1,
             cur_q = $2,
             cur_r = $3,
             units_json = $4::jsonb,
             cargo_json = $5::jsonb,
             eta_at = $6::timestamptz,
             updated_at = $8::timestamptz
         WHERE march_id = $7
         RETURNING *;`;
    const updParams = [
      status,
      cur_q,
      cur_r,
      JSON.stringify(nextUnitsJson),
      JSON.stringify(nextCargoJson),
      etaIso,
      row.march_id,
      effectiveUpdatedAtIso,
      ...(relayColumnsUpdated ? [finalToQ, finalToR, finalToOutpostId, JSON.stringify(nextRelayMeta), finalStartedAtIso] : []),
    ];
    const updRes = await tx.query(updSql, updParams);
    if (updRes?.rows?.[0]) updatedRow = updRes.rows[0];
  } else if (Array.isArray(tx?.marches) && row.march_id) {
    const idx = tx.marches.findIndex((m) => m?.march_id === row.march_id);
    if (idx >= 0) tx.marches[idx] = updatedRow;
  }

  return {
    march_id: row.march_id || null,
    status,
    arrived,
    cur_q,
    cur_r,
    eta_at: etaIso,
    initialUnits,
    survivingUnits,
    starvedLosses,
    foodDaysLeft,
    waterDaysLeft,
    consumedEdibleTons,
    wheelRepairDelayMinutes,
    goodsList,
    reroutedToMainCitadel,
    ...(deliveredTo ? { deliveredTo, deliveredToCitadelId } : {}),
    strandedUnits: 0,
    march: updatedRow,
  };
}

/**
 * Computes real-time remaining Food/Water tons, ration hours left, and exact EST Survival Hours
 * (including -1%/h starvation & -2%/h dehydration attrition) for any active march.
 */
export function computeMarchSupplyStatus(marchRow, nowMs = Date.now(), opts = {}) {
  const row = marchRow || {};
  const now = toEpochMs(nowMs, Date.now());
  const missionType = String(row.mission_type || row.missionType || 'march');
  if (missionType === 'pet_skirmish') {
    return {
      isPetMarch: true,
      totalUnits: 1,
      foodTonsLeft: 0,
      foodTonsStart: 0,
      foodCapTons: 0,
      waterTonsLeft: 0,
      waterTonsStart: 0,
      waterCapTons: 0,
      edibleGoodsTons: 0,
      eatTradeGoods: false,
      foodHoursLeft: null,
      waterHoursLeft: null,
      rationHoursLeft: null,
      survivalHoursLeft: null,
      foodBurnPerHour: 0,
      waterBurnPerHour: 0,
      suppliesStartedAt: row.started_at || row.startedAt || new Date(now).toISOString(),
      tripRemainingHours: Math.max(0, (toEpochMs(row.eta_at ?? row.etaAt, now) - now) / MS_PER_HOUR),
      willRunOutBeforeEta: false,
      isStarving: false,
      isDehydrated: false,
      survivingPct: 100,
    };
  }

  const unitsJson = (row.units_json && typeof row.units_json === 'object') ? row.units_json : {};
  const cargo = (row.cargo_json && typeof row.cargo_json === 'object') ? row.cargo_json : {};
  const stacks = Array.isArray(unitsJson.stacks) ? unitsJson.stacks : [];
  const totalUnits = Math.max(
    0,
    Math.floor(
      Number(
        unitsJson.totalUnits
        ?? row.totalUnits
        ?? row.unit_count
        ?? stacks.reduce((s, st) => s + Math.max(0, Number(st?.count || 0)), 0),
      ) || 0,
    ),
  );

  const seasonState = getSeasonAndDaylightState(now, opts);
  const foodCapTons = Number((Number(cargo.foodCapTons ?? totalUnits) || 0).toFixed(2));
  const waterCapTons = Number((Number(cargo.waterCapTons ?? (totalUnits * 0.1)) || 0).toFixed(2));
  const defaultFoodFrac = Math.max(0, Math.min(1, Number(cargo.foodDaysLeft ?? 3) / 3));
  const defaultWaterFrac = Math.max(0, Math.min(1, Number(cargo.waterDaysLeft ?? 2) / 2));
  const foodTonsStart = Number((
    cargo.foodTonsStart !== undefined && cargo.foodTonsStart !== null
      ? Math.max(0, Number(cargo.foodTonsStart) || 0)
      : foodCapTons * defaultFoodFrac
  ).toFixed(2));
  const waterTonsStart = Number((
    cargo.waterTonsStart !== undefined && cargo.waterTonsStart !== null
      ? Math.max(0, Number(cargo.waterTonsStart) || 0)
      : waterCapTons * defaultWaterFrac
  ).toFixed(2));

  const suppliesStartedMs = toEpochMs(cargo.suppliesStartedAt ?? row.started_at ?? row.startedAt, now);
  const avgFoodMult = Math.max(0.5, Number(unitsJson.avgFoodMult ?? 1) || 1);
  const avgWaterMult = Math.max(0.5, Number(unitsJson.avgWaterMult ?? 1) || 1);
  const targetBiomeId = Math.trunc(Number(cargo.targetBiomeId ?? row.targetBiomeId ?? 1) || 1);
  const biomeFoodMult = targetBiomeId === 3 ? 1.25 : 1.0;
  const biomeWaterMult = targetBiomeId === 10 ? 2.5 : (targetBiomeId === 4 ? 2.0 : 1.0);
  const workerCount = stacks
    .filter((s) => String(s?.unitType || s?.unit_type) === 'worker')
    .reduce((acc, s) => acc + Math.max(0, Number(s?.count || 0)), 0);
  const workerMult = totalUnits > 0 ? (1 + 0.25 * (workerCount / totalUnits)) : 1;

  const foodDrainMult = Math.max(0.1, avgFoodMult * seasonState.winterWarmthFoodMult * biomeFoodMult * workerMult);
  const waterDrainMult = Math.max(0.1, avgWaterMult * seasonState.waterDrainMult * biomeWaterMult * workerMult);
  const foodBurnPerHourRaw = totalUnits > 0 ? (totalUnits / 72) * foodDrainMult : 0;
  const waterBurnPerHourRaw = totalUnits > 0 ? ((totalUnits * 0.1) / 48) * waterDrainMult : 0;
  const foodBurnPerHour = Number(foodBurnPerHourRaw.toFixed(4));
  const waterBurnPerHour = Number(waterBurnPerHourRaw.toFixed(4));

  const elapsedHours = Math.max(0, (now - suppliesStartedMs) / MS_PER_HOUR);
  const edibleGoodsTons = Math.max(0, Number(cargo.edibleGoodsTons || 0) || 0);
  const eatTradeGoods = Boolean(cargo.eatTradeGoodsIfStarving);

  const rawFoodLeft = foodTonsStart - elapsedHours * foodBurnPerHourRaw;
  const foodTonsLeft = Number(Math.max(0, rawFoodLeft).toFixed(2));
  const backupEdibleLeft = rawFoodLeft >= 0
    ? edibleGoodsTons
    : Math.max(0, Number((edibleGoodsTons + rawFoodLeft).toFixed(2)));
  const waterTonsLeft = Number(Math.max(0, waterTonsStart - elapsedHours * waterBurnPerHourRaw).toFixed(2));

  const effectiveFoodPool = foodTonsLeft + (eatTradeGoods ? backupEdibleLeft : 0);
  const totalInitialFoodPool = foodTonsStart + (eatTradeGoods ? edibleGoodsTons : 0);
  const foodHoursLeft = foodBurnPerHourRaw > 0 ? Number((effectiveFoodPool / foodBurnPerHourRaw).toFixed(2)) : 999;
  const waterHoursLeft = waterBurnPerHourRaw > 0 ? Number((waterTonsLeft / waterBurnPerHourRaw).toFixed(2)) : 999;
  const rationHoursLeft = Number(Math.min(foodHoursLeft, waterHoursLeft).toFixed(2));

  const starvedHoursSoFar = (foodBurnPerHourRaw > 0 && effectiveFoodPool <= 0.0001)
    ? Math.max(0, elapsedHours - totalInitialFoodPool / foodBurnPerHourRaw)
    : 0;
  const dehydratedHoursSoFar = (waterBurnPerHourRaw > 0 && waterTonsLeft <= 0.0001)
    ? Math.max(0, elapsedHours - waterTonsStart / waterBurnPerHourRaw)
    : 0;
  const accruedAttrition = Math.min(1, starvedHoursSoFar * 0.01 + dehydratedHoursSoFar * 0.02);
  const remLife = Math.max(0, 1 - accruedAttrition);

  let survivalHoursLeft = 0;
  if (remLife > 0) {
    const fH = foodHoursLeft;
    const wH = waterHoursLeft;
    const minH = Math.min(fH, wH);
    const maxH = Math.max(fH, wH);
    const span = maxH - minH;
    const singleRate = wH < fH ? 0.02 : 0.01;
    if (span * singleRate >= remLife) {
      survivalHoursLeft = minH + remLife / singleRate;
    } else {
      const remAfterB = remLife - span * singleRate;
      survivalHoursLeft = maxH + remAfterB / 0.03;
    }
  }
  survivalHoursLeft = Number(Math.max(0, survivalHoursLeft).toFixed(2));

  const etaMs = toEpochMs(row.eta_at ?? row.etaAt, now);
  const tripRemainingHours = Number(Math.max(0, (etaMs - now) / MS_PER_HOUR).toFixed(2));
  const isStarving = totalUnits > 0 && effectiveFoodPool <= 0.001;
  const isDehydrated = totalUnits > 0 && waterTonsLeft <= 0.001;
  const willRunOutBeforeEta = totalUnits > 0 && rationHoursLeft < tripRemainingHours;

  return {
    isPetMarch: false,
    totalUnits,
    foodTonsLeft,
    foodTonsStart,
    foodCapTons,
    waterTonsLeft,
    waterTonsStart,
    waterCapTons,
    edibleGoodsTons: Number(backupEdibleLeft.toFixed(2)),
    eatTradeGoods,
    foodHoursLeft,
    waterHoursLeft,
    rationHoursLeft,
    survivalHoursLeft,
    foodBurnPerHour,
    waterBurnPerHour,
    suppliesStartedAt: new Date(suppliesStartedMs).toISOString(),
    tripRemainingHours,
    willRunOutBeforeEta,
    isStarving,
    isDehydrated,
    survivingPct: Math.round(remLife * 100),
  };
}
