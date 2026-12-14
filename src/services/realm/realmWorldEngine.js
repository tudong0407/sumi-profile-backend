/**
 * src/services/realm/realmWorldEngine.js
 * Deterministic 900x900+ procedural hex world geometry, terrain, rivers,
 * Quan Đạo trade roads, 169-hex circular Imperial Capital, 250x250 No-Base Core Zone,
 * and Lv.1..8 symmetric multi-hex Player Citadel footprint engine.
 */

import {
  REALM_CONSTANTS,
  CITADEL_LEVELS,
  BIOMES,
  TRADE_ROADS,
} from '../../data/v28RealmCatalog.js';

const DEFAULT_WORLD_SEED = 0x20260208;

export const CITADEL_LEVEL_COUNTS = Object.freeze({
  1: CITADEL_LEVELS[1].hexes,
  2: CITADEL_LEVELS[2].hexes,
  3: CITADEL_LEVELS[3].hexes,
  4: CITADEL_LEVELS[4].hexes,
  5: CITADEL_LEVELS[5].hexes,
  6: CITADEL_LEVELS[6].hexes,
  7: CITADEL_LEVELS[7].hexes,
  8: CITADEL_LEVELS[8].hexes,
});

export const CITADEL_CUBE_OFFSETS = Object.freeze([
  Object.freeze([0, 0, 0]),
  Object.freeze([1, 0, -1]),
  Object.freeze([0, 1, -1]),
  Object.freeze([0, -1, 1]),
  Object.freeze([-1, 0, 1]),
  Object.freeze([1, -1, 0]),
  Object.freeze([-1, 1, 0]),
  Object.freeze([1, 1, -2]),
  Object.freeze([1, -2, 1]),
  Object.freeze([-2, 1, 1]),
  Object.freeze([-1, -1, 2]),
  Object.freeze([2, -1, -1]),
  Object.freeze([-1, 2, -1]),
  Object.freeze([2, -2, 0]),
  Object.freeze([-2, 2, 0]),
  Object.freeze([2, 0, -2]),
  Object.freeze([-2, 0, 2]),
  Object.freeze([0, 2, -2]),
  Object.freeze([0, -2, 2]),
]);

function finiteIntOr(val, fallback) {
  if (val === null || val === undefined || val === '') return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? Math.floor(n) : fallback;
}

function resolveWorldCfg(cfg = {}) {
  const gridSize = Math.max(
    900,
    finiteIntOr(cfg?.WORLD_GRID_SIZE ?? cfg?.gridSize, REALM_CONSTANTS.WORLD_GRID_SIZE),
  );
  const defaultCap = Math.floor(gridSize / 2);
  const capQ = finiteIntOr(cfg?.CAPITAL_Q ?? cfg?.capitalQ, defaultCap);
  const capR = finiteIntOr(cfg?.CAPITAL_R ?? cfg?.capitalR, defaultCap);
  const capRad = Math.max(
    1,
    finiteIntOr(cfg?.CAPITAL_HEX_RADIUS ?? cfg?.capitalHexRadius, REALM_CONSTANTS.CAPITAL_HEX_RADIUS),
  );
  const noBaseHalf = Math.max(
    1,
    finiteIntOr(cfg?.NO_BASE_HALF ?? cfg?.noBaseHalf, REALM_CONSTANTS.NO_BASE_HALF),
  );
  return {
    gridSize,
    scale: gridSize / REALM_CONSTANTS.WORLD_GRID_SIZE,
    capQ,
    capR,
    capRad,
    noBaseHalf,
  };
}

function normalizeSeed(seasonSeed) {
  if (seasonSeed === undefined || seasonSeed === null || seasonSeed === '') {
    return DEFAULT_WORLD_SEED;
  }
  if (typeof seasonSeed === 'number' && Number.isFinite(seasonSeed)) {
    return (Math.trunc(seasonSeed) ^ DEFAULT_WORLD_SEED) | 0;
  }
  const str = String(seasonSeed);
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h | 0;
}

/**
 * Deterministic 2D hash returning a float in [0, 1).
 */
export function hash2(x, y, seed = DEFAULT_WORLD_SEED) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ (seed | 0);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Smooth bilinear value noise over deterministic hash2.
 */
export function smoothNoise(x, y, seed = DEFAULT_WORLD_SEED) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const n00 = hash2(ix, iy, seed);
  const n10 = hash2(ix + 1, iy, seed);
  const n01 = hash2(ix, iy + 1, seed);
  const n11 = hash2(ix + 1, iy + 1, seed);
  return (n00 * (1 - u) + n10 * u) * (1 - v) + (n01 * (1 - u) + n11 * u) * v;
}

/**
 * Converts pointy-top odd-r offset hex (q, r) to cube coordinates [x, y, z].
 */
export function oddRToCube(q, r) {
  const iq = Math.trunc(q);
  const ir = Math.trunc(r);
  const x = iq - ((ir - (ir & 1)) >> 1);
  const z = ir;
  return [x, -x - z, z];
}

/**
 * Converts cube coordinates (x, z) back to pointy-top odd-r offset [q, r].
 */
export function cubeToOddR(x, z) {
  const ix = Math.trunc(x);
  const iz = Math.trunc(z);
  return [ix + ((iz - (iz & 1)) >> 1), iz];
}

/**
 * Exact hex grid distance between two odd-r coordinates.
 */
export function hexDistance(q1, r1, q2, r2) {
  const [x1, y1, z1] = oddRToCube(q1, r1);
  const [x2, y2, z2] = oddRToCube(q2, r2);
  return Math.max(Math.abs(x1 - x2), Math.abs(y1 - y2), Math.abs(z1 - z2));
}

/**
 * True if (q, r) lies inside the 169-hex circular hexagon of Vạn Giới Thiên Đô (radius 7).
 */
export function isImperialCapitalHex(q, r, cfg = {}) {
  const { capQ, capR, capRad } = resolveWorldCfg(cfg);
  return hexDistance(q, r, capQ, capR) <= capRad;
}

/**
 * True if (q, r) lies inside the central 250x250 No-Base Core Zone around Imperial Capital.
 */
export function isInsideNoBaseCore(q, r, cfg = {}) {
  const { capQ, capR, noBaseHalf } = resolveWorldCfg(cfg);
  return Math.abs(q - capQ) <= noBaseHalf && Math.abs(r - capR) <= noBaseHalf;
}

/**
 * Computes the symmetric multi-hex footprint [{ q, r }] for a Player Citadel at Lv.1..8.
 */
export function computeCitadelHexes(cq, cr, level = 1) {
  const lv = Math.max(1, Math.min(8, Math.floor(Number(level) || 1)));
  const count = CITADEL_LEVEL_COUNTS[lv] || 1;
  const base = oddRToCube(cq, cr);
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const off = CITADEL_CUBE_OFFSETS[i];
    const [q, r] = cubeToOddR(base[0] + off[0], base[2] + off[2]);
    out.push({ q, r });
  }
  return out;
}

function distToSegmentSq(px, py, x1, y1, x2, y2) {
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
 * True if hex (q, r) sits on any of the 6 Imperial Quan Đạo trade corridors or spurs.
 */
export function isRoadHex(q, r, cfg = {}) {
  const { scale } = resolveWorldCfg(cfg);
  const nq = q / scale;
  const nr = r / scale;
  for (let i = 0; i < TRADE_ROADS.length; i += 1) {
    const poly = TRADE_ROADS[i];
    for (let j = 0; j < poly.length - 1; j += 1) {
      const a = poly[j];
      const b = poly[j + 1];
      if (distToSegmentSq(nq, nr, a[0], a[1], b[0], b[1]) <= 1.35) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Returns water feature type ('sea' | 'lake' | 'river' | 'oasis' | null) for (q, r).
 */
export function isWaterFeature(q, r, seasonSeed = DEFAULT_WORLD_SEED, cfg = {}) {
  const { scale } = resolveWorldCfg(cfg);
  const seed = normalizeSeed(seasonSeed);
  const nq = q / scale;
  const nr = r / scale;

  if (nq > 842 + Math.sin(nr * 0.028) * 16) return 'sea';

  const ldx = (nq - 603) * 0.92;
  const ldy = (nr - 414) * 1.1;
  const ldist = Math.hypot(ldx, ldy);
  if (ldist < 26 && ldist > 8.5) return 'lake';

  if (nr >= 152 && nr <= 579) {
    let rx;
    if (nr < 501) {
      const t = (nr - 152) / 349;
      rx = 443 - t * 54 + Math.sin(nr * 0.042) * 15;
    } else {
      const t = (nr - 501) / 79;
      rx = 389 + t * 158 + Math.sin(nr * 0.052) * 11;
    }
    if (Math.abs(nq - rx) < 2.2) return 'river';
  }

  if (nq >= 515 && nq <= 851) {
    const ry = 540 + Math.sin(nq * 0.036) * 18;
    if (Math.abs(nr - ry) < 2.3) return 'river';
  }

  if (nr >= 343 && nr <= 855) {
    const rx2 = 342 - (nr - 343) * 0.06 + Math.cos(nr * 0.04) * 13;
    if (Math.abs(nq - rx2) < 1.85) return 'river';
  }

  if (nq < 293 && nr > 647) {
    if (
      hash2(Math.floor(nq / 12), Math.floor(nr / 12), seed) > 0.91 &&
      Math.hypot((nq % 12) - 6, (nr % 12) - 6) < 2.4
    ) {
      return 'oasis';
    }
  }

  return null;
}

/**
 * Computes deterministic biome ID (0..20) via circular Imperial Capital,
 * Thiên Đạo Bàn Cổ Đỉnh buffer ring (20), and domain-warped Voronoi across biomes 1..19.
 */
export function computeBiomeId(q, r, seasonSeed = DEFAULT_WORLD_SEED, cfg = {}) {
  const { scale, capQ, capR } = resolveWorldCfg(cfg);
  if (isImperialCapitalHex(q, r, cfg)) {
    return 0;
  }
  const seed = normalizeSeed(seasonSeed);
  const nq = q / scale;
  const nr = r / scale;
  const nCapQ = capQ / scale;
  const nCapR = capR / scale;

  const dCap = Math.hypot(nq - nCapQ, nr - nCapR);
  if (dCap <= 30 + smoothNoise(nq * 0.08, nr * 0.08, seed) * 6) {
    return 20;
  }

  const wx = nq + (smoothNoise(nq * 0.025, nr * 0.025, seed) - 0.5) * 44;
  const wy = nr + (smoothNoise(nq * 0.025 + 31.7, nr * 0.025 + 17.3, seed) - 0.5) * 44;
  let bestId = 1;
  let bestDist = Infinity;
  for (let i = 1; i <= 19; i += 1) {
    const b = BIOMES[i];
    const d = (wx - b.cx) * (wx - b.cx) + (wy - b.cy) * (wy - b.cy);
    if (d < bestDist) {
      bestDist = d;
      bestId = i;
    }
  }
  return bestId;
}

/**
 * Generates deterministic terrain tile descriptor for hex (q, r) at seasonSeed.
 */
export function getTile(q, r, seasonSeed = DEFAULT_WORLD_SEED, cfg = {}) {
  const iq = Math.trunc(q);
  const ir = Math.trunc(r);
  const seed = normalizeSeed(seasonSeed);
  const biomeId = computeBiomeId(iq, ir, seasonSeed, cfg);
  const water = isWaterFeature(iq, ir, seasonSeed, cfg);
  const road = isRoadHex(iq, ir, cfg);
  const h = hash2(iq, ir, seed);
  const hasMine = biomeId !== 0 && !water && !road && h > 0.972;
  const isRareMine =
    hasMine && (biomeId === 16 || biomeId === 20 || biomeId === 18 || biomeId === 4 || h > 0.992);

  return {
    q: iq,
    r: ir,
    biomeId,
    water,
    road,
    hasMine,
    isRareMine,
    variant: h,
  };
}
