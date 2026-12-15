/**
 * src/services/realm/realmMineService.js
 * Resource node harvesting (0 ATK/DEF workers, 1.25x food & water consumption, >=0 remaining_qty clamp),
 * Monday 00:00 UTC+7 idempotent permanent mine resets, and deterministic seeded respawning of
 * depleted Ancient Rare Mines (Biomes 16, 18, 20) & Wildlife outside Citadel auras.
 */

import {
  REALM_CONSTANTS,
  CITADEL_LEVELS,
  BIOMES_BY_ID,
  UNIT_BY_ID,
} from '../../data/v28RealmCatalog.js';
import {
  hexDistance,
  isImperialCapitalHex,
  getTile,
  hash2,
} from './realmWorldEngine.js';

const UTC7_OFFSET_MS = 7 * 3600_000;
const ANCIENT_MINE_BIOMES = Object.freeze([16, 18, 20]);
const WILDLIFE_RAW_IDS = Object.freeze([
  'raw_03_gia_suc',
  'raw_04_gia_cam',
  'raw_06_ca_thuy_san',
]);

function parseStrictInt(val) {
  if (typeof val === 'number') return Number.isInteger(val) ? val : null;
  if (typeof val === 'string' && val.trim() !== '') {
    const n = Number(val);
    return Number.isInteger(n) ? n : null;
  }
  return null;
}

function toMs(val, fallback = null) {
  if (val === undefined || val === null || val === '') return fallback;
  if (typeof val === 'number') return Number.isFinite(val) ? val : fallback;
  if (val instanceof Date) {
    const t = val.getTime();
    return Number.isFinite(t) ? t : fallback;
  }
  const parsed = Date.parse(String(val));
  return Number.isFinite(parsed) ? parsed : fallback;
}

function isPgTx(tx) {
  return Boolean(tx && typeof tx.query === 'function');
}

function normalizeSeedInt(seasonSeed) {
  if (typeof seasonSeed === 'number' && Number.isFinite(seasonSeed)) {
    return Math.trunc(seasonSeed) | 0;
  }
  const str = String(seasonSeed ?? 20261214);
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h | 0;
}

function parseOccupiedSet(occupiedCoords, existingNodes = []) {
  const set = new Set();
  const addCoord = (q, r) => {
    const iq = Math.trunc(Number(q));
    const ir = Math.trunc(Number(r));
    if (Number.isFinite(iq) && Number.isFinite(ir)) {
      set.add(`${iq},${ir}`);
    }
  };

  if (occupiedCoords) {
    for (const item of occupiedCoords) {
      if (typeof item === 'string') {
        const parts = item.split(',').map((s) => Number(s.trim()));
        if (parts.length >= 2) addCoord(parts[0], parts[1]);
      } else if (Array.isArray(item) && item.length >= 2) {
        addCoord(item[0], item[1]);
      } else if (item && typeof item === 'object') {
        addCoord(item.q, item.r);
      }
    }
  }

  for (const n of existingNodes || []) {
    if (n) addCoord(n.q, n.r);
  }
  return set;
}

function isOutsideAllCitadelAuras(q, r, citadels = []) {
  for (const c of citadels || []) {
    if (!c) continue;
    const lv = Math.max(1, Math.min(8, Math.floor(Number(c.level || 1))));
    const aura = Number(c.aura_radius ?? CITADEL_LEVELS[lv]?.aura ?? 8);
    const cq = Math.trunc(Number(c.center_q));
    const cr = Math.trunc(Number(c.center_r));
    if (hexDistance(q, r, cq, cr) < aura + 2) {
      return false;
    }
  }
  return true;
}

function findDeterministicLandTile({
  targetBiomes,
  seasonSeed,
  seedInt,
  gridSize,
  cfg,
  citadels,
  occupiedSet,
  salt,
}) {
  const scale = gridSize / REALM_CONSTANTS.WORLD_GRID_SIZE;
  const maxAttempts = 1200;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    let q;
    let r;

    if (attempt < 900) {
      const bIdx = Math.floor(hash2(attempt, salt + 11, seedInt) * targetBiomes.length);
      const biome = BIOMES_BY_ID[targetBiomes[bIdx]] || BIOMES_BY_ID[1];
      const cx = Math.round(biome.cx * scale);
      const cy = Math.round(biome.cy * scale);
      const span = Math.min(Math.floor(gridSize * 0.45), 14 + Math.floor(attempt / 6) * 4);
      const dq = Math.round((hash2(attempt, salt + 23, seedInt) * 2 - 1) * span);
      const dr = Math.round((hash2(attempt, salt + 37, seedInt) * 2 - 1) * span);
      q = cx + dq;
      r = cy + dr;
    } else {
      q = Math.floor(hash2(attempt, salt + 59, seedInt) * gridSize);
      r = Math.floor(hash2(attempt, salt + 71, seedInt) * gridSize);
    }

    if (q < 0 || q >= gridSize || r < 0 || r >= gridSize) continue;
    if (occupiedSet.has(`${q},${r}`)) continue;
    if (isImperialCapitalHex(q, r, cfg)) continue;

    const tile = getTile(q, r, seasonSeed, cfg);
    if (tile.water || tile.road || tile.biomeId === 0) continue;
    if (!targetBiomes.includes(tile.biomeId)) continue;
    if (!isOutsideAllCitadelAuras(q, r, citadels)) continue;

    return tile;
  }

  return null;
}

/**
 * Returns the ISO date string (`YYYY-MM-DD`) of the Monday 00:00 (UTC+7) week containing `nowMs`.
 */
export function getVnMondayWeekKey(nowMs = Date.now()) {
  const ms = toMs(nowMs, Date.now());
  const vnDate = new Date(ms + UTC7_OFFSET_MS);
  const day = vnDate.getUTCDay(); // 0=Sun .. 6=Sat
  const daysSinceMonday = (day + 6) % 7;
  const mondayVnMs = Date.UTC(
    vnDate.getUTCFullYear(),
    vnDate.getUTCMonth(),
    vnDate.getUTCDate() - daysSinceMonday,
  );
  return new Date(mondayVnMs).toISOString().slice(0, 10);
}

/**
 * Harvests a resource node using mining workers (0 ATK/DEF, 1.25x regular food & water consumption),
 * clamping harvested quantity so `remaining_qty` never becomes negative.
 */
export async function claimOrHarvestResourceNode(tx, userId, q, r, workersCount, nowMs = Date.now(), opts = {}) {
  const workers = parseStrictInt(workersCount);
  if (workers === null || workers <= 0 || workers !== Number(workersCount)) {
    const err = new Error(`INVALID_WORKERS_COUNT: workersCount '${workersCount}' must be a positive integer`);
    err.code = 'INVALID_WORKERS_COUNT';
    throw err;
  }

  const iq = parseStrictInt(q);
  const ir = parseStrictInt(r);
  if (iq === null || ir === null) {
    const err = new Error('INVALID_COORDINATES: q and r must be finite integers');
    err.code = 'INVALID_COORDINATES';
    throw err;
  }

  const uid = String(userId);
  const seasonId = String(opts.seasonId || 'season_1');
  const now = toMs(nowMs, Date.now());
  const nowIso = new Date(now).toISOString();
  const durationHours = Number.isFinite(Number(opts.durationHours)) && Number(opts.durationHours) > 0
    ? Number(opts.durationHours)
    : 1;

  const workerMeta = UNIT_BY_ID.worker;
  const workerStats = { atk: workerMeta.atk, def: workerMeta.def };
  const consumedFood = Number((workers * workerMeta.foodPerHour * durationHours).toFixed(4));
  const consumedWater = Number((workers * workerMeta.waterPerHour * durationHours).toFixed(4));

  let node = null;
  if (isPgTx(tx)) {
    const nodeRes = await tx.query(
      `SELECT *
       FROM realm.resource_nodes
       WHERE season_id = $1 AND q = $2 AND r = $3
       LIMIT 1
       FOR UPDATE;`,
      [seasonId, iq, ir],
    );
    node = nodeRes?.rows?.[0] || null;
  } else if (tx?.node && Number(tx.node.q) === iq && Number(tx.node.r) === ir) {
    node = tx.node;
  } else if (Array.isArray(tx?.nodes)) {
    node = tx.nodes.find((n) => n && Number(n.q) === iq && Number(n.r) === ir) || null;
  } else if (tx?.nodes instanceof Map) {
    node = tx.nodes.get(`${iq},${ir}`) || null;
  }

  if (!node) {
    const err = new Error(`RESOURCE_NODE_NOT_FOUND: no resource node at (${iq}, ${ir})`);
    err.code = 'RESOURCE_NODE_NOT_FOUND';
    throw err;
  }

  const harvestPerWorkerPerHour = Number.isFinite(Number(opts.harvestPerWorkerPerHour)) && Number(opts.harvestPerWorkerPerHour) > 0
    ? Number(opts.harvestPerWorkerPerHour)
    : 25;
  const requestedQty = opts.requestedQty !== undefined && opts.requestedQty !== null
    ? Math.max(0, Math.floor(Number(opts.requestedQty)))
    : Math.floor(workers * harvestPerWorkerPerHour * durationHours);

  const currentRemaining = Math.max(0, Math.floor(Number(node.remaining_qty ?? 0)));
  const harvestedQty = Math.min(currentRemaining, requestedQty);
  const remainingQty = Math.max(0, currentRemaining - harvestedQty);
  const depleted = remainingQty === 0;
  const isPermanent = Boolean(node.is_permanent);

  if (currentRemaining === 0 || harvestedQty === 0) {
    return {
      node_id: node.node_id,
      q: iq,
      r: ir,
      raw_id: node.raw_id,
      node_kind: node.node_kind,
      is_permanent: isPermanent,
      workersCount: workers,
      workerStats,
      consumedFood: 0,
      consumedWater: 0,
      harvestedQty: 0,
      remaining_qty: currentRemaining,
      depleted: currentRemaining === 0,
      node,
    };
  }

  // Deduct from Citadel food/water stocks when opts.citadel or opts.deductFromCitadel === true is supplied (unless opts.deductFromCitadel === false)
  if ((opts.citadel || opts.deductFromCitadel === true) && opts.deductFromCitadel !== false) {
    let citadel = opts.citadel || null;
    if (!citadel) {
      if (isPgTx(tx)) {
        const citRes = await tx.query(
          `SELECT * FROM realm.citadels WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`,
          [seasonId, uid],
        );
        citadel = citRes?.rows?.[0] || null;
      } else if (tx?.citadel && String(tx.citadel.user_id) === uid) {
        citadel = tx.citadel;
      } else if (Array.isArray(tx?.citadels)) {
        citadel = tx.citadels.find((c) => String(c.user_id) === uid) || null;
      }
    }

    if (!citadel) {
      const err = new Error(`CITADEL_NOT_FOUND: cannot deduct worker food/water without citadel for user '${uid}'`);
      err.code = 'CITADEL_NOT_FOUND';
      throw err;
    }

    if (isPgTx(tx) && citadel.citadel_id) {
      const foodCost = Math.ceil(consumedFood);
      const waterCost = Math.ceil(consumedWater);
      const updCit = await tx.query(
        `UPDATE realm.citadels
         SET food_stock = food_stock - $1,
             water_stock = water_stock - $2,
             updated_at = $3::timestamptz
         WHERE citadel_id = $4 AND food_stock >= $1 AND water_stock >= $2
         RETURNING *;`,
        [foodCost, waterCost, nowIso, citadel.citadel_id],
      );
      if (!updCit?.rows?.length) {
        const freshRes = await tx.query(
          `SELECT food_stock, water_stock FROM realm.citadels WHERE citadel_id = $1 FOR UPDATE;`,
          [citadel.citadel_id],
        );
        const freshCit = freshRes?.rows?.[0] || null;
        if (!freshCit) {
          const err = new Error(`CITADEL_NOT_FOUND: citadel '${citadel.citadel_id}' not found`);
          err.code = 'CITADEL_NOT_FOUND';
          throw err;
        }
        const dbFood = Number(freshCit.food_stock ?? 0);
        const dbWater = Number(freshCit.water_stock ?? 0);
        if (dbFood < foodCost) {
          const err = new Error(`INSUFFICIENT_FOOD_FOR_WORKERS: need ${foodCost} food, have ${dbFood}`);
          err.code = 'INSUFFICIENT_FOOD_FOR_WORKERS';
          throw err;
        }
        if (dbWater < waterCost) {
          const err = new Error(`INSUFFICIENT_WATER_FOR_WORKERS: need ${waterCost} water, have ${dbWater}`);
          err.code = 'INSUFFICIENT_WATER_FOR_WORKERS';
          throw err;
        }
        const err = new Error('INSUFFICIENT_FOOD_FOR_WORKERS');
        err.code = 'INSUFFICIENT_FOOD_FOR_WORKERS';
        throw err;
      }
      citadel.food_stock = Number(updCit.rows[0].food_stock);
      citadel.water_stock = Number(updCit.rows[0].water_stock);
    } else {
      const curFood = Number(citadel.food_stock ?? 0);
      const curWater = Number(citadel.water_stock ?? 0);
      if (curFood < consumedFood) {
        const err = new Error(`INSUFFICIENT_FOOD_FOR_WORKERS: need ${consumedFood} food, have ${curFood}`);
        err.code = 'INSUFFICIENT_FOOD_FOR_WORKERS';
        throw err;
      }
      if (curWater < consumedWater) {
        const err = new Error(`INSUFFICIENT_WATER_FOR_WORKERS: need ${consumedWater} water, have ${curWater}`);
        err.code = 'INSUFFICIENT_WATER_FOR_WORKERS';
        throw err;
      }
      citadel.food_stock = Number((curFood - consumedFood).toFixed(4));
      citadel.water_stock = Number((curWater - consumedWater).toFixed(4));
    }
  }

  const nextRespawnAt = !isPermanent && depleted
    ? (node.respawn_at || nowIso)
    : (node.respawn_at || null);

  let updatedNode;
  if (isPgTx(tx)) {
    let ownerPlayerId = opts.playerId || node.owner_player_id || null;
    if (!ownerPlayerId && opts.claimOwner) {
      const pRes = await tx.query(
        `SELECT player_id FROM realm.players WHERE season_id = $1 AND user_id = $2 LIMIT 1;`,
        [seasonId, uid],
      );
      ownerPlayerId = pRes?.rows?.[0]?.player_id || null;
    }
    const updRes = await tx.query(
      `UPDATE realm.resource_nodes
       SET remaining_qty = GREATEST(0, remaining_qty - $1),
           owner_player_id = $2,
           respawn_at = $3::timestamptz,
           updated_at = $4::timestamptz
       WHERE node_id = $5
       RETURNING *;`,
      [harvestedQty, ownerPlayerId, nextRespawnAt, nowIso, node.node_id],
    );
    updatedNode = updRes?.rows?.[0] || {
      ...node,
      remaining_qty: remainingQty,
      owner_player_id: ownerPlayerId,
      respawn_at: nextRespawnAt,
      updated_at: nowIso,
    };
  } else {
    node.remaining_qty = remainingQty;
    if (opts.playerId) node.owner_player_id = opts.playerId;
    else if (opts.claimOwner) node.owner_player_id = `${seasonId}:${uid}`;
    node.respawn_at = nextRespawnAt;
    node.updated_at = nowIso;
    updatedNode = node;
  }

  const finalRemainingQty = updatedNode?.remaining_qty != null
    ? Math.max(0, Math.floor(Number(updatedNode.remaining_qty)))
    : remainingQty;

  return {
    node_id: updatedNode.node_id,
    q: iq,
    r: ir,
    raw_id: updatedNode.raw_id,
    node_kind: updatedNode.node_kind,
    is_permanent: isPermanent,
    workersCount: workers,
    workerStats,
    consumedFood,
    consumedWater,
    harvestedQty,
    remaining_qty: finalRemainingQty,
    depleted: finalRemainingQty === 0,
    node: updatedNode,
  };
}

/**
 * Resets permanent regular mines every Monday 00:00 UTC+7 idempotently per weekKey.
 * NEVER resets non-permanent Ancient Rare Mines (`is_permanent = false`).
 */
export async function runMondayMineReset(tx, nowMs = Date.now(), opts = {}) {
  const now = toMs(nowMs, Date.now());
  const nowIso = new Date(now).toISOString();
  const weekKey = getVnMondayWeekKey(now);
  const defaultPermanentQty = Math.max(0, Math.floor(Number(opts.defaultPermanentQty ?? 1000)));

  if (isPgTx(tx)) {
    const seasonRes = opts.seasonId
      ? await tx.query(`SELECT season_id, config_json FROM realm.seasons WHERE season_id = $1 LIMIT 1 FOR UPDATE;`, [String(opts.seasonId)])
      : await tx.query(`SELECT season_id, config_json FROM realm.seasons WHERE status = 'active' ORDER BY starts_at DESC LIMIT 1 FOR UPDATE;`);
    const season = seasonRes?.rows?.[0] || null;
    const seasonId = opts.seasonId ? String(opts.seasonId) : (season?.season_id || null);

    if (!seasonId) {
      return {
        ok: true,
        skipped: true,
        reason: 'NO_ACTIVE_SEASON',
        weekKey,
        resetCount: 0,
      };
    }

    if (season?.config_json?.lastMineResetWeekKey === weekKey) {
      return {
        ok: true,
        skipped: true,
        reason: 'ALREADY_RESET_THIS_WEEK',
        weekKey,
        resetCount: 0,
      };
    }

    const resetRes = await tx.query(
      `UPDATE realm.resource_nodes
       SET remaining_qty = $1, updated_at = $2::timestamptz
       WHERE is_permanent = TRUE AND season_id = $3
       RETURNING node_id;`,
      [defaultPermanentQty, nowIso, seasonId],
    );
    const resetCount = Array.isArray(resetRes?.rows)
      ? resetRes.rows.length
      : Number(resetRes?.rowCount || 0);

    if (season?.season_id) {
      await tx.query(
        `UPDATE realm.seasons
         SET config_json = COALESCE(config_json, '{}'::jsonb) || jsonb_build_object('lastMineResetWeekKey', $1::text),
             updated_at = $2::timestamptz
         WHERE season_id = $3;`,
        [weekKey, nowIso, season.season_id],
      );
    }

    return {
      ok: true,
      skipped: false,
      weekKey,
      resetCount,
    };
  }

  if (tx?.lastMineResetWeekKey === weekKey) {
    return {
      ok: true,
      skipped: true,
      reason: 'ALREADY_RESET_THIS_WEEK',
      weekKey,
      resetCount: 0,
    };
  }

  const nodes = Array.isArray(tx?.nodes) ? tx.nodes : Array.isArray(opts.nodes) ? opts.nodes : [];
  let resetCount = 0;
  for (const node of nodes) {
    if (!node || node.is_permanent !== true) continue;
    const cap = Math.max(0, Math.floor(Number(node.max_qty ?? defaultPermanentQty)));
    node.remaining_qty = cap;
    node.updated_at = nowIso;
    resetCount += 1;
  }

  if (tx && typeof tx === 'object') {
    tx.lastMineResetWeekKey = weekKey;
  }

  return {
    ok: true,
    skipped: false,
    weekKey,
    resetCount,
  };
}

/**
 * Deterministically respawns depleted Ancient Rare Mines (Biomes 16, 18, 20) and Wildlife
 * outside every Citadel's (aura_radius + 2), avoiding water, capital, roads, and occupiedCoords.
 */
export async function respawnDepletedAncientMinesAndWildlife(tx, seasonSeed = undefined, nowMs = Date.now(), opts = {}) {
  const now = toMs(nowMs, Date.now());
  const nowIso = new Date(now).toISOString();
  const seasonId = String(opts.seasonId || 'season_1');

  let seasonRow = null;
  let nodes = [];
  let citadels = [];

  if (isPgTx(tx)) {
    const sRes = await tx.query(`SELECT * FROM realm.seasons WHERE season_id = $1 FOR UPDATE;`, [seasonId]);
    seasonRow = opts.season || sRes?.rows?.[0] || null;
    const nRes = await tx.query(`SELECT * FROM realm.resource_nodes WHERE season_id = $1;`, [seasonId]);
    nodes = Array.isArray(nRes?.rows) ? nRes.rows : [];
    const cRes = await tx.query(`SELECT citadel_id, center_q, center_r, level FROM realm.citadels WHERE season_id = $1;`, [seasonId]);
    citadels = Array.isArray(cRes?.rows) ? cRes.rows : [];
  } else {
    seasonRow = opts.season || tx?.season || null;
    nodes = Array.isArray(tx?.nodes) ? tx.nodes : Array.isArray(opts.nodes) ? opts.nodes : [];
    citadels = [
      ...(tx?.citadel ? [tx.citadel] : []),
      ...(Array.isArray(tx?.citadels) ? tx.citadels : []),
      ...(Array.isArray(tx?.existingCitadels) ? tx.existingCitadels : []),
      ...(Array.isArray(opts.citadels) ? opts.citadels : []),
    ];
  }

  const gridSize = Math.max(
    REALM_CONSTANTS.WORLD_GRID_SIZE,
    Math.floor(Number(opts.gridSize ?? seasonRow?.grid_size ?? REALM_CONSTANTS.WORLD_GRID_SIZE) || REALM_CONSTANTS.WORLD_GRID_SIZE),
  );
  const capQ = opts.capitalQ ?? seasonRow?.capital_q;
  const capR = opts.capitalR ?? seasonRow?.capital_r;
  const capRad = opts.capitalHexRadius ?? seasonRow?.capital_radius;
  const noBaseHalf = opts.noBaseHalf ?? seasonRow?.no_base_half;
  const cfg = {
    WORLD_GRID_SIZE: gridSize,
    ...(capQ != null ? { CAPITAL_Q: Math.floor(Number(capQ)) } : {}),
    ...(capR != null ? { CAPITAL_R: Math.floor(Number(capR)) } : {}),
    ...(capRad != null ? { CAPITAL_HEX_RADIUS: Math.floor(Number(capRad)) } : {}),
    ...(noBaseHalf != null ? { NO_BASE_HALF: Math.floor(Number(noBaseHalf)) } : {}),
  };
  const effectiveSeed = (seasonSeed !== undefined && seasonSeed !== null && seasonSeed !== '')
    ? seasonSeed
    : (opts.seasonSeed ?? seasonRow?.seed ?? 20261214);
  const seedInt = normalizeSeedInt(effectiveSeed);

  const occupiedSet = parseOccupiedSet(opts.occupiedCoords, nodes);

  const depletedAncient = nodes.filter(
    (n) => n && n.is_permanent === false && Number(n.remaining_qty ?? 0) <= 0 && n.node_kind !== 'wildlife',
  );
  const depletedWildlife = nodes.filter(
    (n) => n && n.node_kind === 'wildlife' && Number(n.remaining_qty ?? 0) <= 0,
  );
  const activeWildlifeCount = nodes.filter(
    (n) => n && n.node_kind === 'wildlife' && Number(n.remaining_qty ?? 0) > 0,
  ).length;

  const minWildlifeCount = opts.minWildlifeCount !== undefined && opts.minWildlifeCount !== null
    ? Math.max(0, Math.floor(Number(opts.minWildlifeCount)))
    : 2;
  const wildlifeNeeded = opts.wildlifeCount !== undefined && opts.wildlifeCount !== null
    ? Math.max(0, Math.floor(Number(opts.wildlifeCount)))
    : Math.max(depletedWildlife.length, Math.max(0, minWildlifeCount - activeWildlifeCount));

  const ancientCount = opts.depletedAncientCount !== undefined && opts.depletedAncientCount !== null
    ? Math.max(0, Math.floor(Number(opts.depletedAncientCount)))
    : depletedAncient.length;

  const ancientBiomes = Array.isArray(opts.allowedAncientBiomes) && opts.allowedAncientBiomes.length > 0
    ? opts.allowedAncientBiomes
    : ANCIENT_MINE_BIOMES;
  const landBiomes = Array.from({ length: 20 }, (_, i) => i + 1);

  const spawnedAncientMines = [];
  const spawnedWildlife = [];

  for (let i = 0; i < ancientCount; i += 1) {
    const salt = (Math.trunc(now / 1000) | 0) + i * 97 + 101;
    const tile = findDeterministicLandTile({
      targetBiomes: ancientBiomes,
      seasonSeed: effectiveSeed,
      seedInt,
      gridSize,
      cfg,
      citadels,
      occupiedSet,
      salt,
    });
    if (!tile) continue;

    occupiedSet.add(`${tile.q},${tile.r}`);
    const biome = BIOMES_BY_ID[tile.biomeId];
    const rawId = biome?.rawIds?.[0] || 'raw_16_khoang_tho_linh_thach';
    spawnedAncientMines.push({
      node_id: `anc_${seasonId}_${tile.q}_${tile.r}_${now}_${i}`,
      season_id: seasonId,
      q: tile.q,
      r: tile.r,
      biome_id: tile.biomeId,
      node_kind: 'ancient_mine',
      raw_id: rawId,
      remaining_qty: 2500,
      owner_player_id: null,
      is_permanent: false,
      respawn_at: null,
      updated_at: nowIso,
    });
  }

  for (let i = 0; i < wildlifeNeeded; i += 1) {
    const salt = (Math.trunc(now / 1000) | 0) + i * 131 + 5003;
    const tile = findDeterministicLandTile({
      targetBiomes: landBiomes,
      seasonSeed: effectiveSeed,
      seedInt,
      gridSize,
      cfg,
      citadels,
      occupiedSet,
      salt,
    });
    if (!tile) continue;

    occupiedSet.add(`${tile.q},${tile.r}`);
    const rawIdx = Math.floor(hash2(tile.q, tile.r, seedInt + i) * WILDLIFE_RAW_IDS.length);
    const rawId = WILDLIFE_RAW_IDS[rawIdx] || WILDLIFE_RAW_IDS[0];
    spawnedWildlife.push({
      node_id: `wild_${seasonId}_${tile.q}_${tile.r}_${now}_${i}`,
      season_id: seasonId,
      q: tile.q,
      r: tile.r,
      biome_id: tile.biomeId,
      node_kind: 'wildlife',
      raw_id: rawId,
      remaining_qty: 300,
      owner_player_id: null,
      is_permanent: false,
      respawn_at: null,
      updated_at: nowIso,
    });
  }

  const removedDepletedIds = [
    ...depletedAncient.slice(0, spawnedAncientMines.length).map((n) => n.node_id),
    ...depletedWildlife.slice(0, spawnedWildlife.length).map((n) => n.node_id),
  ].filter(Boolean);

  const spawnedNodes = [...spawnedAncientMines, ...spawnedWildlife];

  if (isPgTx(tx)) {
    if (removedDepletedIds.length > 0) {
      await tx.query(
        `DELETE FROM realm.resource_nodes WHERE node_id = ANY($1::text[]);`,
        [removedDepletedIds],
      );
    }
    for (const node of spawnedNodes) {
      await tx.query(
        `INSERT INTO realm.resource_nodes (
           node_id, season_id, q, r, biome_id, node_kind, raw_id,
           remaining_qty, owner_player_id, is_permanent, respawn_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::timestamptz)
         ON CONFLICT (season_id, q, r) DO NOTHING;`,
        [
          node.node_id,
          node.season_id,
          node.q,
          node.r,
          node.biome_id,
          node.node_kind,
          node.raw_id,
          node.remaining_qty,
          node.owner_player_id,
          node.is_permanent,
          node.respawn_at,
          node.updated_at,
        ],
      );
    }
  } else if (Array.isArray(tx?.nodes)) {
    if (removedDepletedIds.length > 0) {
      const removedSet = new Set(removedDepletedIds);
      tx.nodes = tx.nodes.filter((n) => !removedSet.has(n?.node_id));
    }
    tx.nodes.push(...spawnedNodes);
  }

  return {
    ok: true,
    seasonSeed: effectiveSeed,
    spawnedAncientMines,
    spawnedWildlife,
    removedDepletedIds,
    spawnedNodes,
  };
}
