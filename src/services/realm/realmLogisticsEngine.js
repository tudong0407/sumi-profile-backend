/**
 * src/services/realm/realmLogisticsEngine.js
 * Movement paces, Lv.10 Elite Training (+-10% cap for 9 units & Pet Speed),
 * Biome 5/6 forest zig-zag drift (+-60 deg cube rotation), UTC+7 Day/Night & 4-Season cycle,
 * 3-compartment cargo logistics (Food / Water / Goods + Xe Tho / Linh Chu),
 * and 3-layer Fog of War visibility resolver.
 */

import {
  REALM_CONSTANTS,
  CITADEL_LEVELS,
  BIOMES,
  BIOMES_BY_ID,
  UNIT_BY_ID,
} from '../../data/v28RealmCatalog.js';
import {
  oddRToCube,
  cubeToOddR,
  hexDistance,
  isRoadHex,
  isWaterFeature,
  isImperialCapitalHex,
  computeBiomeId,
  getTile,
  hash2,
} from './realmWorldEngine.js';

const MS_PER_DAY = 86_400_000;
const UTC7_OFFSET_MS = 7 * 3_600_000;
const VALID_SEASONS = new Set(['spring', 'summer', 'autumn', 'winter']);

const CUBE_UNIT_DIRS = Object.freeze([
  Object.freeze([1, -1, 0]),
  Object.freeze([1, 0, -1]),
  Object.freeze([0, 1, -1]),
  Object.freeze([-1, 1, 0]),
  Object.freeze([-1, 0, 1]),
  Object.freeze([0, -1, 1]),
]);

export const TROOP_BASE_PACE_MIN_PER_HEX = Object.freeze({
  ...Object.fromEntries(Object.entries(UNIT_BY_ID).map(([id, u]) => [id, u.basePaceMin])),
  pet: 2.05,
});

export const EDIBLE_REFINED_GOOD_IDS = Object.freeze(new Set([
  'ref_01_luong_kho',
  'ref_02_thit_muoi',
  'ref_thit_muoi',
  'ref_03_khau_phan',
  'ref_04_tiec_dac_san',
  'ref_06_bot_mi_tinh',
  'ref_07_ca_muoi',
  'ref_14_ruou_linh_qua',
  'ref_15_mang_ngoc',
]));

const EDIBLE_ID_PATTERN = /thit|luong|gao|rau|ca_|khau_phan|banh(?!_xe|\s+xe)/i;

/**
 * Creates an Error carrying a machine-readable `.code`.
 */
export function makeRealmError(code, message) {
  const err = new Error(`${code}: ${message}`);
  err.code = code;
  return err;
}

/**
 * Parses a timestamp number, Date, or ISO string into epoch milliseconds.
 */
export function toEpochMs(val, fallback = null) {
  if (val === undefined || val === null || val === '') return fallback;
  if (typeof val === 'number') return Number.isFinite(val) ? val : fallback;
  if (val instanceof Date) {
    const t = val.getTime();
    return Number.isFinite(t) ? t : fallback;
  }
  const parsed = Date.parse(String(val));
  return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * Normalizes `[q, r]` or `{ q, r }` hex coordinates into `{ q, r }`.
 */
export function normalizeHexCoord(step) {
  let rawQ;
  let rawR;
  if (Array.isArray(step) && step.length >= 2) {
    [rawQ, rawR] = step;
  } else if (step && typeof step === 'object') {
    rawQ = step.q ?? step.center_q ?? step.cur_q;
    rawR = step.r ?? step.center_r ?? step.cur_r;
  } else {
    throw makeRealmError('INVALID_HEX_COORD', 'coordinate must be [q, r] or { q, r }');
  }
  const q = Number(rawQ);
  const r = Number(rawR);
  if (!Number.isFinite(q) || !Number.isFinite(r)) {
    throw makeRealmError('INVALID_HEX_COORD', `non-finite coordinate (${rawQ}, ${rawR})`);
  }
  return {
    q: Math.trunc(q),
    r: Math.trunc(r),
    ...(step && !Array.isArray(step) && step.road !== undefined ? { road: Boolean(step.road) } : {}),
    ...(step && !Array.isArray(step) && step.onRoad !== undefined ? { onRoad: Boolean(step.onRoad) } : {}),
  };
}

/**
 * Resolves world grid configuration and seed from options and optional season record.
 */
export function resolveWorldContext(opts = {}, seasonRow = null) {
  const season = seasonRow || opts?.season || {};
  const gridSize = Math.max(
    REALM_CONSTANTS.WORLD_GRID_SIZE,
    Math.floor(Number(opts.gridSize ?? season.grid_size ?? REALM_CONSTANTS.WORLD_GRID_SIZE) || REALM_CONSTANTS.WORLD_GRID_SIZE),
  );
  const cfg = { WORLD_GRID_SIZE: gridSize };
  const capQ = opts.capitalQ ?? season.capital_q;
  const capR = opts.capitalR ?? season.capital_r;
  const capRad = opts.capitalHexRadius ?? season.capital_radius;
  const noBaseHalf = opts.noBaseHalf ?? season.no_base_half;
  if (capQ !== undefined && capQ !== null) cfg.CAPITAL_Q = Math.floor(Number(capQ));
  if (capR !== undefined && capR !== null) cfg.CAPITAL_R = Math.floor(Number(capR));
  if (capRad !== undefined && capRad !== null) cfg.CAPITAL_HEX_RADIUS = Math.floor(Number(capRad));
  if (noBaseHalf !== undefined && noBaseHalf !== null) cfg.NO_BASE_HALF = Math.floor(Number(noBaseHalf));
  return {
    gridSize,
    scale: gridSize / REALM_CONSTANTS.WORLD_GRID_SIZE,
    seasonSeed: opts.seasonSeed ?? opts.seed ?? season.seed ?? 20261214,
    cfg,
  };
}

function normalizeSeedInt(seedVal) {
  if (typeof seedVal === 'number' && Number.isFinite(seedVal)) {
    return Math.trunc(seedVal) | 0;
  }
  const str = String(seedVal ?? 20261214);
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h | 0;
}

function closestUnitCubeDirection(fromCube, toCube) {
  const dx = toCube[0] - fromCube[0];
  const dy = toCube[1] - fromCube[1];
  const dz = toCube[2] - fromCube[2];
  if (dx === 0 && dy === 0 && dz === 0) return CUBE_UNIT_DIRS[0];
  let bestDir = CUBE_UNIT_DIRS[0];
  let bestDot = -Infinity;
  for (const dir of CUBE_UNIT_DIRS) {
    const dot = dir[0] * dx + dir[1] * dy + dir[2] * dz;
    if (dot > bestDot) {
      bestDot = dot;
      bestDir = dir;
    }
  }
  return bestDir;
}

function rotateCubeVector60(dir, sign) {
  return sign >= 0
    ? [-dir[2], -dir[0], -dir[1]]
    : [-dir[1], -dir[2], -dir[0]];
}

function isStepDetourPassable(q, r, gridSize, seasonSeed, cfg, allowRivers) {
  if (q < 0 || q >= gridSize || r < 0 || r >= gridSize) return false;
  const water = isWaterFeature(q, r, seasonSeed, cfg);
  if (water === 'sea') return false;
  if (!allowRivers && (water === 'river' || water === 'lake')) return false;
  return true;
}

function pickForestDetourHex(steps, index, seedInt, gridSize, seasonSeed, cfg, opts) {
  const cur = steps[index];
  const curCube = oddRToCube(cur.q, cur.r);
  const heading = index > 0
    ? closestUnitCubeDirection(oddRToCube(steps[index - 1].q, steps[index - 1].r), curCube)
    : (steps[index + 1]
      ? closestUnitCubeDirection(curCube, oddRToCube(steps[index + 1].q, steps[index + 1].r))
      : CUBE_UNIT_DIRS[0]);

  const sign = opts.forceSign != null
    ? (Number(opts.forceSign) >= 0 ? 1 : -1)
    : (hash2(cur.q + 17, cur.r + 31, seedInt) < 0.5 ? 1 : -1);
  const allowRivers = Boolean(opts.useLinhChu || opts.riversFrozenPassable);

  const candidateVecs = [
    { vec: rotateCubeVector60(heading, sign), angleDeg: sign * 60 },
    { vec: rotateCubeVector60(heading, -sign), angleDeg: -sign * 60 },
    ...CUBE_UNIT_DIRS.map((vec) => ({ vec, angleDeg: 'fallback' })),
  ];

  for (const candidate of candidateVecs) {
    const [dq, dr] = cubeToOddR(curCube[0] + candidate.vec[0], curCube[2] + candidate.vec[2]);
    if (isStepDetourPassable(dq, dr, gridSize, seasonSeed, cfg, allowRivers)) {
      return { q: dq, r: dr, angleDeg: candidate.angleDeg };
    }
  }
  return null;
}

/**
 * Returns the exact base pace (minutes per hex) for any Realm troop class or `'pet'`.
 */
export function getTroopBasePaceMinPerHex(unitType) {
  const key = String(unitType ?? '').trim();
  if (!key || !Object.hasOwn(TROOP_BASE_PACE_MIN_PER_HEX, key)) {
    throw makeRealmError('UNKNOWN_UNIT_TYPE', `'${unitType}' is not a valid Realm troop type or 'pet'`);
  }
  return TROOP_BASE_PACE_MIN_PER_HEX[key];
}

/**
 * Applies Lv.0..10 Elite Training (hard-clamped at Lv.10 = +-10%) for troops or Pet Speed.
 */
export function applyEliteTrainingLv10(unitTypeOrPet, trainLv = 0) {
  const unitType = String(unitTypeOrPet ?? '').trim();
  const basePaceMinPerHex = getTroopBasePaceMinPerHex(unitType);
  const rawLv = Number(trainLv);
  const level = Number.isFinite(rawLv) ? Math.max(0, Math.min(10, Math.floor(rawLv))) : 0;
  const paceMinPerHex = Number((basePaceMinPerHex * (1 - 0.01 * level)).toFixed(4));

  if (unitType === 'pet') {
    return {
      unitType: 'pet',
      level,
      basePaceMinPerHex,
      paceMinPerHex,
      atkMult: 1,
      defMult: 1,
      foodMult: 1,
      waterMult: 1,
    };
  }

  return {
    unitType,
    level,
    basePaceMinPerHex,
    paceMinPerHex,
    atkMult: Number((1 + 0.01 * level).toFixed(4)),
    defMult: Number((1 + 0.01 * level).toFixed(4)),
    foodMult: Number((1 - 0.01 * level).toFixed(4)),
    waterMult: Number((1 - 0.01 * level).toFixed(4)),
  };
}

function roundCubeCoords(fx, fy, fz) {
  let rx = Math.round(fx);
  let ry = Math.round(fy);
  let rz = Math.round(fz);
  const dx = Math.abs(rx - fx);
  const dy = Math.abs(ry - fy);
  const dz = Math.abs(rz - fz);
  if (dx > dy && dx > dz) rx = -ry - rz;
  else if (dy > dz) ry = -rx - rz;
  else rz = -rx - ry;
  return [rx, ry, rz];
}

function expandHexSegment(a, b, maxSamples = 64) {
  const dist = hexDistance(a.q, a.r, b.q, b.r);
  if (dist <= 1) return [a, b];
  const [ax, ay, az] = oddRToCube(a.q, a.r);
  const [bx, by, bz] = oddRToCube(b.q, b.r);
  const sampleCount = Math.min(dist, Math.max(4, maxSamples));
  const out = [{ q: a.q, r: a.r }];
  let prevQ = a.q;
  let prevR = a.r;
  for (let i = 1; i < sampleCount; i += 1) {
    const t = i / sampleCount;
    const [cx, , cz] = roundCubeCoords(
      ax + (bx - ax) * t + 1e-6,
      ay + (by - ay) * t + 1e-6,
      az + (bz - az) * t - 2e-6,
    );
    const [hq, hr] = cubeToOddR(cx, cz);
    if (hq !== prevQ || hr !== prevR) {
      out.push({ q: hq, r: hr });
      prevQ = hq;
      prevR = hr;
    }
  }
  if (prevQ !== b.q || prevR !== b.r) {
    out.push({ q: b.q, r: b.r });
  }
  return out;
}

/**
 * Evaluates forest zig-zag drift (+-60 deg) in Biome 5 (Elf Forest, requires Scout)
 * and Biome 6 (Fox Illusion Forest, requires Mage or Scout) off Quan Đạo roads.
 */
export function resolveForestDriftPath(hexPath, opts = {}) {
  const rawSteps = Array.isArray(hexPath) ? hexPath.map(normalizeHexCoord) : [];
  if (rawSteps.length === 0) {
    return {
      driftedSteps: 0,
      extraHexes: 0,
      extraEtaMinutes: 0,
      foodPenaltyMult: 1,
      waterPenaltyMult: 1,
      baseHexDistance: 0,
      totalHexDistance: 0,
      resolvedPath: [],
      driftEvents: [],
    };
  }

  const isSparseTwoPointLong = (
    rawSteps.length === 2
    && hexDistance(rawSteps[0].q, rawSteps[0].r, rawSteps[1].q, rawSteps[1].r) >= 4
  );
  const steps = isSparseTwoPointLong
    ? expandHexSegment(rawSteps[0], rawSteps[1], 64)
    : rawSteps;

  const { gridSize, seasonSeed, cfg } = resolveWorldContext(opts);
  const seedInt = normalizeSeedInt(seasonSeed);
  const respectRoads = opts.respectRoads !== false;
  const hasScout = Boolean(opts.hasScout);
  const hasMage = Boolean(opts.hasMage);
  const interval = Math.max(3, Math.min(4, Math.floor(Number(opts.driftInterval ?? opts.interval ?? 3) || 3)));
  const paceMinPerHex = Number(opts.paceMinPerHex) > 0 ? Number(opts.paceMinPerHex) : 3.0;

  const resolvedPath = [];
  const driftEvents = [];
  const unguidedForestStepIndices = [];
  let unguidedStreak = 0;
  let driftedSteps = 0;
  let extraHexes = 0;
  let baseHexDistance = 0;

  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i];
    if (i > 0) {
      baseHexDistance += hexDistance(steps[i - 1].q, steps[i - 1].r, step.q, step.r);
    }
    resolvedPath.push({ q: step.q, r: step.r });

    const onRoad = respectRoads && (step.road === true || step.onRoad === true || isRoadHex(step.q, step.r, cfg));
    const stepBiomeId = opts.biomeId != null
      ? Math.trunc(Number(opts.biomeId))
      : computeBiomeId(step.q, step.r, seasonSeed, cfg);

    const isUnguidedForest = !onRoad && (
      (stepBiomeId === 5 && !hasScout) ||
      (stepBiomeId === 6 && !hasScout && !hasMage)
    );

    if (!isUnguidedForest) {
      unguidedStreak = 0;
      continue;
    }

    unguidedForestStepIndices.push({ index: i, stepBiomeId, resolvedIdx: resolvedPath.length - 1 });
    unguidedStreak += 1;
    if (unguidedStreak < interval) continue;
    unguidedStreak = 0;

    const roll = typeof opts.forceRoll === 'function'
      ? Number(opts.forceRoll(i, step.q, step.r))
      : hash2(step.q, step.r, seedInt);
    if (!(roll < 0.30)) continue;

    const detour = pickForestDetourHex(steps, i, seedInt, gridSize, seasonSeed, cfg, opts);
    if (!detour) continue;

    resolvedPath.push({ q: detour.q, r: detour.r, isDetour: true, angleDeg: detour.angleDeg, biomeId: stepBiomeId });
    resolvedPath.push({ q: step.q, r: step.r, isDetourReturn: true });
    driftedSteps += 1;
    extraHexes += 2;
    driftEvents.push({
      stepIndex: i,
      from: { q: step.q, r: step.r },
      detour: { q: detour.q, r: detour.r },
      angleDeg: detour.angleDeg,
      biomeId: stepBiomeId,
    });
  }

  // For expanded sparse 2-endpoint forest marches (>= 4 hexes through unguided Biome 5/6 off-road),
  // guarantee at least 1 deterministic +-60° detour when >= 3 unguided forest hexes were crossed
  // and no explicit forceRoll override suppressed it.
  if (
    isSparseTwoPointLong
    && driftedSteps === 0
    && unguidedForestStepIndices.length >= 3
    && typeof opts.forceRoll !== 'function'
  ) {
    const midCandidate = unguidedForestStepIndices[Math.floor(unguidedForestStepIndices.length / 2)];
    const midStep = steps[midCandidate.index];
    const detour = pickForestDetourHex(steps, midCandidate.index, seedInt, gridSize, seasonSeed, cfg, opts);
    if (detour) {
      const insertAt = midCandidate.resolvedIdx + 1;
      resolvedPath.splice(
        insertAt,
        0,
        { q: detour.q, r: detour.r, isDetour: true, angleDeg: detour.angleDeg, biomeId: midCandidate.stepBiomeId },
        { q: midStep.q, r: midStep.r, isDetourReturn: true },
      );
      driftedSteps = 1;
      extraHexes = 2;
      driftEvents.push({
        stepIndex: midCandidate.index,
        from: { q: midStep.q, r: midStep.r },
        detour: { q: detour.q, r: detour.r },
        angleDeg: detour.angleDeg,
        biomeId: midCandidate.stepBiomeId,
      });
    }
  }

  // Keep compact 2-point resolvedPath for non-drifting sparse marches; preserve full multi-waypoint path on drift
  const finalResolvedPath = (isSparseTwoPointLong && driftedSteps === 0)
    ? rawSteps.map((s) => ({ q: s.q, r: s.r }))
    : resolvedPath;

  const extraEtaMinutes = Number((extraHexes * paceMinPerHex).toFixed(4));
  const penaltyFrac = driftedSteps > 0
    ? Math.min(0.45, Math.max(0.05 * driftedSteps, extraHexes / Math.max(1, baseHexDistance)))
    : 0;
  const foodPenaltyMult = Number((1 + penaltyFrac).toFixed(4));

  return {
    driftedSteps,
    extraHexes,
    extraEtaMinutes,
    foodPenaltyMult,
    waterPenaltyMult: foodPenaltyMult,
    baseHexDistance,
    totalHexDistance: baseHexDistance + extraHexes,
    resolvedPath: finalResolvedPath,
    driftEvents,
  };
}

export const computeForestDriftPath = resolveForestDriftPath;

/**
 * Resolves real UTC+7 Day/Night (06:00-18:00 day) and the 4-season cycle (3-4 days/season across 60 days).
 */
export function getSeasonAndDaylightState(nowMs = Date.now(), opts = {}) {
  const ms = toEpochMs(nowMs, Date.now());
  const utc7Date = new Date(ms + UTC7_OFFSET_MS);
  const hourUtc7 = utc7Date.getUTCHours();
  const isDay = hourUtc7 >= 6 && hourUtc7 < 18;
  const isNight = !isDay;

  const seasonStartMs = toEpochMs(opts.seasonStartedAt, 0) ?? 0;
  const dayInSeason = Math.max(0, Math.floor((ms - seasonStartMs) / MS_PER_DAY));
  const cycleDay = dayInSeason % 15;

  let season = cycleDay <= 3
    ? 'spring'
    : cycleDay <= 7
      ? 'summer'
      : cycleDay <= 11
        ? 'autumn'
        : 'winter';

  if (opts.seasonOverride !== undefined && opts.seasonOverride !== null && opts.seasonOverride !== '') {
    const override = String(opts.seasonOverride).trim().toLowerCase();
    if (!VALID_SEASONS.has(override)) {
      throw makeRealmError('INVALID_SEASON_OVERRIDE', `'${opts.seasonOverride}' must be spring | summer | autumn | winter`);
    }
    season = override;
  }

  const isWinter = season === 'winter';
  const cropYieldMult = isWinter ? 0 : season === 'spring' ? 1.15 : season === 'summer' ? 1.0 : 1.25;
  const foodSpoilageMult = isWinter ? 0.3 : season === 'summer' ? 1.35 : season === 'spring' ? 1.0 : 0.9;
  const waterDrainMult = season === 'summer' ? 1.2 : 1.0;
  const winterWarmthFoodMult = isWinter ? 1.25 : 1.0;

  return {
    season,
    dayInSeason,
    cycleDay,
    hourUtc7,
    isDay,
    isNight,
    daylightPhase: isDay ? 'day' : 'night',
    campDefBonusPct: isNight ? 25 : 0,
    unCampedFatiguePct: isNight ? 20 : 0,
    nightVisionPenaltyPct: isNight ? 35 : 0,
    riversFrozenPassable: isWinter,
    seaPassableOnFoot: false,
    cropYieldMult,
    foodSpoilageMult,
    waterDrainMult,
    winterWarmthFoodMult,
  };
}

/**
 * Resolves tons and edibility for one cargo manifest item.
 */
export function resolveGoodsItemMetrics(item) {
  if (!item || typeof item !== 'object') {
    return { id: '', tons: 0, edible: false, potableWater: false };
  }
  const id = String(item.id ?? item.item_id ?? item.goods_id ?? item.name ?? '').trim();
  let tons;
  if (item.tons !== undefined && item.tons !== null && Number.isFinite(Number(item.tons))) {
    tons = Math.max(0, Number(item.tons));
  } else {
    const qty = Math.max(0, Number(item.qty ?? item.quantity ?? item.amount ?? 0) || 0);
    const unitTons = Math.max(0, Number(item.unitTons ?? item.tonsPerUnit ?? 1) || 0);
    tons = qty * unitTons;
  }
  const edible = item.edible === true || EDIBLE_REFINED_GOOD_IDS.has(id) || EDIBLE_ID_PATTERN.test(id);
  const potableWater = item.potableWater === true || id === 'ref_26_nuoc_sach_dong_binh';
  return { id, tons, edible, potableWater };
}

/**
 * Aggregates total goods tons, edible tons, and potable water tons across a cargo manifest.
 */
export function summarizeGoodsList(goodsList = []) {
  let totalGoodsTons = 0;
  let edibleGoodsTons = 0;
  let potableWaterTons = 0;
  for (const item of Array.isArray(goodsList) ? goodsList : []) {
    const metrics = resolveGoodsItemMetrics(item);
    totalGoodsTons += metrics.tons;
    if (metrics.edible) edibleGoodsTons += metrics.tons;
    if (metrics.potableWater) potableWaterTons += metrics.tons;
  }
  return {
    totalGoodsTons: Number(totalGoodsTons.toFixed(4)),
    edibleGoodsTons: Number(edibleGoodsTons.toFixed(4)),
    potableWaterTons: Number(potableWaterTons.toFixed(4)),
  };
}

/**
 * Computes strictly separated 3-compartment logistics (Food, Water, Trade Goods)
 * with Xe Thồ wagons (0..3, +100t & -3% speed/wagon) or Linh Chu boats (5x cargo, 2x speed).
 */
export function computeCargoCompartments(unitsCount, goodsList = [], wagonsCount = 0, isRiverBoat = false, opts = {}) {
  const units = Math.max(0, Math.floor(Number(unitsCount) || 0));
  const scale = units / 100;
  const boat = Boolean(isRiverBoat);
  const capacityMult = Number(opts.cargoCapacityMult) > 0 ? Number(opts.cargoCapacityMult) : 1;

  const foodDaysCapacity = Math.max(0, 3 + (Number(opts.preservationBonusDays) || 0));
  const baseFoodTons = Number(units.toFixed(4));
  const waterDaysCapacity = 2;
  const baseWaterTons = Number((units * 0.1).toFixed(4));
  const baseGoodsCapacityTons = Number((100 * scale).toFixed(4));

  const wagonCount = boat ? 0 : Math.min(3, Math.max(0, Math.floor(Number(wagonsCount) || 0)));
  const goodsCapacityTons = boat
    ? Number((baseGoodsCapacityTons * 5 * capacityMult).toFixed(4))
    : Number(((baseGoodsCapacityTons + wagonCount * 100) * capacityMult).toFixed(4));

  const { totalGoodsTons, edibleGoodsTons, potableWaterTons } = summarizeGoodsList(goodsList);

  const speedPenaltyPct = boat ? 0 : wagonCount * 3;
  const speedMultiplier = boat ? 2.0 : Number((1 - speedPenaltyPct / 100).toFixed(4));
  const requiredWagons = boat
    ? 0
    : Math.min(3, Math.max(0, Math.ceil(Math.max(0, totalGoodsTons - baseGoodsCapacityTons) / 100)));
  const overloaded = totalGoodsTons > goodsCapacityTons;
  const stoneRoadWheelBreakChance = (!boat && wagonCount > 0 && !opts.onQuanDao && !opts.isDesertCamel)
    ? 0.15
    : 0;

  return {
    unitsCount: units,
    foodDaysCapacity,
    baseFoodTons,
    waterDaysCapacity,
    baseWaterTons,
    baseGoodsCapacityTons,
    goodsCapacityTons,
    totalGoodsTons,
    edibleGoodsTons,
    potableWaterTons,
    isRiverBoat: boat,
    wagonCount,
    requiredWagons,
    overloaded,
    speedPenaltyPct,
    speedMultiplier,
    stoneRoadWheelBreakChance,
    wheelRepairMinutes: 15,
  };
}

function normalizeExploredSet(raw) {
  const out = new Set();
  if (!raw) return out;
  if (raw instanceof Set || Array.isArray(raw)) {
    for (const entry of raw) {
      if (typeof entry === 'string') out.add(entry.trim());
      else if (Array.isArray(entry) && entry.length >= 2) out.add(`${Math.trunc(entry[0])},${Math.trunc(entry[1])}`);
      else if (entry && typeof entry === 'object') out.add(`${Math.trunc(entry.q)},${Math.trunc(entry.r)}`);
    }
    return out;
  }
  if (typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw)) {
      if (v) out.add(k.trim());
    }
  }
  return out;
}

function parseFiniteCoordInt(val) {
  if (val === undefined || val === null || val === '' || typeof val === 'boolean') return null;
  const num = Number(val);
  return Number.isFinite(num) ? Math.trunc(num) : null;
}

function collectViewerVisionSources(viewerState = {}) {
  const fixedSources = [];
  const citadels = [
    ...(viewerState.citadel ? [viewerState.citadel] : []),
    ...(Array.isArray(viewerState.citadels) ? viewerState.citadels : []),
  ];
  for (const c of citadels) {
    if (!c) continue;
    const q = parseFiniteCoordInt(c.center_q ?? c.q);
    const r = parseFiniteCoordInt(c.center_r ?? c.r);
    if (q === null || r === null) continue;
    const lv = Math.max(1, Math.min(8, Math.floor(Number(c.level || 1) || 1)));
    const rawRadius = Number(c.aura_radius ?? CITADEL_LEVELS[lv]?.aura ?? 8);
    fixedSources.push({
      q,
      r,
      radius: Number.isFinite(rawRadius) && rawRadius >= 0 ? rawRadius : 8,
    });
  }

  for (const w of Array.isArray(viewerState.watchtowers) ? viewerState.watchtowers : []) {
    if (!w) continue;
    const q = parseFiniteCoordInt(w.q);
    const r = parseFiniteCoordInt(w.r);
    if (q === null || r === null) continue;
    const rawRadius = Number(w.visionRadius ?? w.vision_radius ?? 10);
    fixedSources.push({
      q,
      r,
      radius: Number.isFinite(rawRadius) && rawRadius >= 0 ? rawRadius : 10,
    });
  }

  const unitSources = [];
  const mobiles = [
    ...(Array.isArray(viewerState.marches) ? viewerState.marches : []),
    ...(Array.isArray(viewerState.scouts) ? viewerState.scouts : []),
    ...(Array.isArray(viewerState.units) ? viewerState.units : []),
  ];
  for (const m of mobiles) {
    if (!m) continue;
    const q = parseFiniteCoordInt(m.cur_q ?? m.q);
    const r = parseFiniteCoordInt(m.cur_r ?? m.r);
    if (q === null || r === null) continue;
    const unitKind = String(m.unitType ?? m.unit_type ?? m.type ?? '');
    const rawBaseVision = Number(m.baseVision ?? m.visionRadius ?? 4);
    unitSources.push({
      q,
      r,
      baseVision: Number.isFinite(rawBaseVision) && rawBaseVision > 0 ? rawBaseVision : 4,
      scoutBonus: (m.hasScout || m.has_scout || unitKind === 'scout') ? 2 : 0,
      hasMage: Boolean(m.hasMage || m.has_mage || unitKind === 'mage'),
    });
  }

  return { fixedSources, unitSources };
}

function isAlwaysVisibleLandmark(q, r, scale, cfg) {
  if (isImperialCapitalHex(q, r, cfg) || isRoadHex(q, r, cfg)) return true;
  for (let i = 1; i <= 20; i += 1) {
    const b = BIOMES[i];
    if (!b) continue;
    const cx = Math.round(b.cx * scale);
    const cy = Math.round(b.cy * scale);
    if (hexDistance(q, r, cx, cy) <= 2) return true;
  }
  return false;
}

function isWithinViewerLiveVision(q, r, tileBiomeId, isNight, sources) {
  for (const src of sources.fixedSources) {
    if (hexDistance(q, r, src.q, src.r) <= src.radius) return true;
  }
  for (const unit of sources.unitSources) {
    const biomeMod = tileBiomeId === 1 ? 2 : (tileBiomeId === 6 && !unit.hasMage ? -2 : 0);
    const rawVision = unit.baseVision + unit.scoutBonus + biomeMod;
    const adjusted = isNight && tileBiomeId !== 15 ? rawVision * 0.65 : rawVision;
    const effectiveRadius = Math.max(1, Math.round(adjusted));
    if (hexDistance(q, r, unit.q, unit.r) <= effectiveRadius) return true;
  }
  return false;
}

function distToSegmentSq2D(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return (px - x1) * (px - x1) + (py - y1) * (py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return (px - cx) * (px - cx) + (py - cy) * (py - cy);
}

/**
 * Checks whether `(q, r)` lies within any permanently cleared passed-through march corridor.
 * Supports `[fromQ, fromR, toQ, toR, radius]` tuples or `{ fromQ, fromR, toQ, toR, radius }` objects.
 */
export function isHexInExploredCorridors(q, r, corridors = []) {
  if (!Array.isArray(corridors) || corridors.length === 0) return false;
  const pq = Number(q);
  const pr = Number(r);
  if (!Number.isFinite(pq) || !Number.isFinite(pr)) return false;
  for (let i = 0; i < corridors.length; i += 1) {
    const c = corridors[i];
    if (!c) continue;
    let q1;
    let r1;
    let q2;
    let r2;
    let rad;
    if (Array.isArray(c) && c.length >= 4) {
      q1 = Number(c[0]);
      r1 = Number(c[1]);
      q2 = Number(c[2]);
      r2 = Number(c[3]);
      rad = Number(c[4] ?? 7);
    } else if (typeof c === 'object') {
      q1 = Number(c.fromQ ?? c.q1);
      r1 = Number(c.fromR ?? c.r1);
      q2 = Number(c.toQ ?? c.q2);
      r2 = Number(c.toR ?? c.r2);
      rad = Number(c.radius ?? c.rad ?? 7);
    } else {
      continue;
    }
    if (!Number.isFinite(q1) || !Number.isFinite(r1) || !Number.isFinite(q2) || !Number.isFinite(r2)) continue;
    const safeRad = Number.isFinite(rad) && rad > 0 ? rad : 7;
    const minQ = q1 < q2 ? q1 : q2;
    const maxQ = q1 > q2 ? q1 : q2;
    const minR = r1 < r2 ? r1 : r2;
    const maxR = r1 > r2 ? r1 : r2;
    if (pq < minQ - safeRad || pq > maxQ + safeRad || pr < minR - safeRad || pr > maxR + safeRad) continue;
    if (distToSegmentSq2D(pq, pr, q1, r1, q2, r2) <= safeRad * safeRad) return true;
  }
  return false;
}

/**
 * Resolves 3-layer Fog of War visibility (`0` mist silhouette, `1` explored terrain, `2` live vision)
 * keeping Capital, 20 Regional Trade Cities, Quan Đạo roads, and passed-through corridors permanently Layer 2.
 */
export function resolveFogVisibilityMap(viewerState = {}, tiles = [], opts = {}) {
  const { scale, seasonSeed, cfg } = resolveWorldContext(opts);
  const exploredSet = normalizeExploredSet(viewerState?.exploredSet ?? viewerState?.explored);
  const exploredCorridors = Array.isArray(viewerState?.exploredCorridors) ? viewerState.exploredCorridors : [];
  const sources = collectViewerVisionSources(viewerState);
  const isNight = opts.isNight !== undefined
    ? Boolean(opts.isNight)
    : getSeasonAndDaylightState(opts.nowMs ?? Date.now(), opts).isNight;

  const entries = [];
  for (const rawTile of Array.isArray(tiles) ? tiles : []) {
    const { q, r } = normalizeHexCoord(rawTile);
    const key = `${q},${r}`;
    const rawExplicitBiome = !Array.isArray(rawTile) ? rawTile?.biomeId : null;
    const explicitBiome = (
      rawExplicitBiome !== undefined &&
      rawExplicitBiome !== null &&
      rawExplicitBiome !== '' &&
      typeof rawExplicitBiome !== 'boolean' &&
      Number.isFinite(Number(rawExplicitBiome))
    )
      ? Math.trunc(Number(rawExplicitBiome))
      : null;
    const biomeId = explicitBiome !== null ? explicitBiome : computeBiomeId(q, r, seasonSeed, cfg);

    if (
      isAlwaysVisibleLandmark(q, r, scale, cfg) ||
      isHexInExploredCorridors(q, r, exploredCorridors) ||
      isWithinViewerLiveVision(q, r, biomeId, isNight, sources)
    ) {
      const fullTile = (!Array.isArray(rawTile) && rawTile?.water !== undefined)
        ? rawTile
        : getTile(q, r, seasonSeed, cfg);
      entries.push({
        key,
        q,
        r,
        layer: 2,
        revealedDetails: true,
        liveUnitsVisible: true,
        biomeId,
        water: fullTile.water ?? null,
        road: Boolean(fullTile.road),
        hasMine: Boolean(fullTile.hasMine),
        isRareMine: Boolean(fullTile.isRareMine),
        soil: BIOMES_BY_ID[biomeId]?.soil || null,
      });
      continue;
    }

    if (exploredSet.has(key)) {
      const staticTile = (!Array.isArray(rawTile) && rawTile?.water !== undefined)
        ? rawTile
        : getTile(q, r, seasonSeed, cfg);
      entries.push({
        key,
        q,
        r,
        layer: 1,
        revealedDetails: true,
        liveUnitsVisible: false,
        biomeId,
        water: staticTile.water ?? null,
        road: Boolean(staticTile.road),
        soil: BIOMES_BY_ID[biomeId]?.soil || null,
      });
      continue;
    }

    entries.push({
      key,
      q,
      r,
      layer: 0,
      revealedDetails: false,
      liveUnitsVisible: false,
      biomeId,
    });
  }

  if (opts.asMap === true) {
    return new Map(entries.map((item) => [item.key, item]));
  }
  return entries;
}
