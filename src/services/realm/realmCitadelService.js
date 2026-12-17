/**
 * src/services/realm/realmCitadelService.js
 * Player Citadel placement (Lv.1-8 circular/diamond hex footprints, 250x250 No-Base Core guard,
 * 12-hex spacing across odd-r parity), 3-day stage gates, 5-day personal Newbie Shield,
 * realistic Lv.2..8 Citadel upgrade requirements, 4-slot/hex Civic Life facilities,
 * Civic Unrest, Water Supply Rate, and Nutrition Resonance.
 */

import crypto from 'node:crypto';
import {
  REALM_CONSTANTS,
  CITADEL_LEVELS,
  CITADEL_UPGRADE_REQUIREMENTS,
  STAGE_ROADMAP_DEFS,
  BIOMES_BY_ID,
  BUILDING_BY_ID,
  REFINED_GOOD_BY_ID,
} from '../../data/v28RealmCatalog.js';
import {
  computeCitadelHexes,
  isInsideNoBaseCore,
  isImperialCapitalHex,
  hexDistance,
  getTile,
} from './realmWorldEngine.js';
import {
  grantStarterTriLinhInTx,
  planInternalTriLinhDebit,
  unwrapPlayerMeta,
} from './realmBridgeAndShopService.js';
import { getVnMondayWeekKey } from './realmMineService.js';

const MS_PER_DAY = 86_400_000;

export const CITADEL_UPGRADE_COSTS = Object.freeze({
  2: CITADEL_UPGRADE_REQUIREMENTS[2].triLinh,
  3: CITADEL_UPGRADE_REQUIREMENTS[3].triLinh,
  4: CITADEL_UPGRADE_REQUIREMENTS[4].triLinh,
  5: CITADEL_UPGRADE_REQUIREMENTS[5].triLinh,
  6: CITADEL_UPGRADE_REQUIREMENTS[6].triLinh,
  7: CITADEL_UPGRADE_REQUIREMENTS[7].triLinh,
  8: CITADEL_UPGRADE_REQUIREMENTS[8].triLinh,
});

export function computeCitadelUpgradeMaterials(currentLevel, targetLevel) {
  const fromLv = Math.max(1, Math.min(8, Math.floor(Number(currentLevel || 1))));
  const toLv = Math.max(fromLv, Math.min(8, Math.floor(Number(targetLevel || fromLv))));
  const totals = {};
  for (let lv = fromLv + 1; lv <= toLv; lv += 1) {
    const mats = CITADEL_UPGRADE_REQUIREMENTS[lv]?.materials || {};
    for (const [itemId, qty] of Object.entries(mats)) {
      const n = Math.max(0, Math.floor(Number(qty || 0)));
      if (n > 0) totals[itemId] = (totals[itemId] || 0) + n;
    }
  }
  return totals;
}

export function computeCitadelUpgradeCostTl(currentLevel, targetLevel) {
  const fromLv = Math.max(1, Math.min(8, Math.floor(Number(currentLevel || 1))));
  const toLv = Math.max(fromLv, Math.min(8, Math.floor(Number(targetLevel || fromLv))));
  let total = 0;
  for (let lv = fromLv + 1; lv <= toLv; lv += 1) {
    total += Number(CITADEL_UPGRADE_COSTS[lv] || 0);
  }
  return total;
}

const AGRICULTURE_BUILDING_BY_ID = Object.freeze({
  agr_01_ruong_lua: Object.freeze({
    id: 'agr_01_ruong_lua',
    codexId: 'vg_raw_01_lua_gao',
    name: 'Linh Điền Ruộng Lúa',
    sub: 'Nông Nghiệp',
    unlockStage: 1,
    maxLevel: 10,
    baseCostTl: 320,
  }),
  agr_02_vuon_linh_qua: Object.freeze({
    id: 'agr_02_vuon_linh_qua',
    codexId: 'vg_raw_07_linh_nhan_qua',
    name: 'Vườn Rau & Linh Quả',
    sub: 'Nông Nghiệp',
    unlockStage: 1,
    maxLevel: 10,
    baseCostTl: 380,
  }),
  agr_03_trai_gia_suc: Object.freeze({
    id: 'agr_03_trai_gia_suc',
    codexId: 'vg_raw_03_gia_suc',
    name: 'Trại Chăn Nuôi Gia Súc',
    sub: 'Chăn Nuôi',
    unlockStage: 1,
    maxLevel: 10,
    baseCostTl: 420,
  }),
});

export { AGRICULTURE_BUILDING_BY_ID };

const FACILITY_BUILDING_MAP = Object.freeze({
  security: 'bld_05_an_ninh',
  trade: 'bld_06_thuong_mai',
  entertainment: 'bld_07_giai_tri',
  production: 'bld_08_san_xuat',
  tuong_thanh: 'bld_09_tuong_thanh',
  thap_trinh_sat: 'bld_10_thap_trinh_sat',
  benh_vien: 'bld_11_benh_vien',
  kho_ham_bang: 'bld_12_kho_ham_bang',
  gieng_nuoc: 'bld_13_gieng_nuoc',
  ben_song: 'bld_14_ben_song',
  trai_luyen_binh: 'bld_17_trai_luyen_binh',
  lo_tinh_luyen: 'bld_18_lo_tinh_luyen',
  ruong_lua: 'agr_01_ruong_lua',
  vuon_linh_qua: 'agr_02_vuon_linh_qua',
  trai_gia_suc: 'agr_03_trai_gia_suc',
});

const BUILDING_TO_FACILITY = Object.freeze({
  bld_05_an_ninh: 'security',
  bld_06_thuong_mai: 'trade',
  bld_07_giai_tri: 'entertainment',
  bld_08_san_xuat: 'production',
  bld_09_tuong_thanh: 'tuong_thanh',
  bld_10_thap_trinh_sat: 'thap_trinh_sat',
  bld_11_benh_vien: 'benh_vien',
  bld_12_kho_ham_bang: 'kho_ham_bang',
  bld_13_gieng_nuoc: 'gieng_nuoc',
  bld_14_ben_song: 'ben_song',
  bld_17_trai_luyen_binh: 'trai_luyen_binh',
  bld_18_lo_tinh_luyen: 'lo_tinh_luyen',
  agr_01_ruong_lua: 'ruong_lua',
  agr_02_vuon_linh_qua: 'vuon_linh_qua',
  agr_03_trai_gia_suc: 'trai_gia_suc',
});

const BUILDING_ID_ALIASES = Object.freeze({
  security: 'bld_05_an_ninh',
  an_ninh: 'bld_05_an_ninh',
  bld_05_an_ninh: 'bld_05_an_ninh',
  trade: 'bld_06_thuong_mai',
  thuong_mai: 'bld_06_thuong_mai',
  bld_06_thuong_mai: 'bld_06_thuong_mai',
  entertainment: 'bld_07_giai_tri',
  giai_tri: 'bld_07_giai_tri',
  bld_07_giai_tri: 'bld_07_giai_tri',
  production: 'bld_08_san_xuat',
  san_xuat: 'bld_08_san_xuat',
  bld_08_san_xuat: 'bld_08_san_xuat',
  tuong_thanh: 'bld_09_tuong_thanh',
  bld_09_tuong_thanh: 'bld_09_tuong_thanh',
  thap_trinh_sat: 'bld_10_thap_trinh_sat',
  bld_10_thap_trinh_sat: 'bld_10_thap_trinh_sat',
  benh_vien: 'bld_11_benh_vien',
  bld_11_benh_vien: 'bld_11_benh_vien',
  kho_ham_bang: 'bld_12_kho_ham_bang',
  bld_12_kho_ham_bang: 'bld_12_kho_ham_bang',
  gieng_nuoc: 'bld_13_gieng_nuoc',
  well: 'bld_13_gieng_nuoc',
  bld_13_gieng_nuoc: 'bld_13_gieng_nuoc',
  ben_song: 'bld_14_ben_song',
  bld_14_ben_song: 'bld_14_ben_song',
  trai_luyen_binh: 'bld_17_trai_luyen_binh',
  bld_17_trai_luyen_binh: 'bld_17_trai_luyen_binh',
  lo_tinh_luyen: 'bld_18_lo_tinh_luyen',
  bld_18_lo_tinh_luyen: 'bld_18_lo_tinh_luyen',
  ruong_lua: 'agr_01_ruong_lua',
  farm_grain: 'agr_01_ruong_lua',
  agr_01_ruong_lua: 'agr_01_ruong_lua',
  vuon_linh_qua: 'agr_02_vuon_linh_qua',
  farm_fruit: 'agr_02_vuon_linh_qua',
  agr_02_vuon_linh_qua: 'agr_02_vuon_linh_qua',
  trai_gia_suc: 'agr_03_trai_gia_suc',
  ranch_livestock: 'agr_03_trai_gia_suc',
  agr_03_trai_gia_suc: 'agr_03_trai_gia_suc',
});

function normalizeBuildingIdForReadiness(entry) {
  if (!entry) return null;
  if (typeof entry === 'string') {
    const k = entry.trim().toLowerCase();
    return Object.hasOwn(BUILDING_ID_ALIASES, k) ? BUILDING_ID_ALIASES[k] : entry.trim();
  }
  const candidates = [
    entry.building_id,
    entry.buildingId,
    entry.facilityId,
    entry.facilityKey,
    entry.facilityType,
    entry.slot_role,
    entry.slotRole,
    entry.role,
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    const key = String(raw).trim().toLowerCase();
    if (Object.hasOwn(BUILDING_ID_ALIASES, key)) return BUILDING_ID_ALIASES[key];
  }
  return null;
}

function collectCitadelFacilitiesForReadiness(citadel, explicitFacilities = null) {
  const list = [];
  const seenKey = new Set();
  const push = (item, fallbackQ = null, fallbackR = null) => {
    if (!item || typeof item !== 'object') return;
    const bId = normalizeBuildingIdForReadiness(item);
    if (!bId) return;
    const lv = Math.max(0, Math.floor(Number(item.building_level ?? item.buildingLevel ?? item.level ?? 1) || 0));
    if (lv <= 0) return;
    const q = item.q ?? fallbackQ;
    const r = item.r ?? fallbackR;
    const slot = item.slot_index ?? item.slotIndex ?? item.slot;
    if (q != null && r != null && slot != null) {
      const k = `${q},${r}:${slot}`;
      if (seenKey.has(k)) return;
      seenKey.add(k);
    }
    list.push({
      building_id: bId,
      buildingId: bId,
      slot_role: BUILDING_TO_FACILITY[bId] || item.slot_role || item.slotRole || null,
      building_level: lv,
      level: lv,
    });
  };
  if (Array.isArray(explicitFacilities)) {
    for (const f of explicitFacilities) push(f);
  }
  const tilesObj = citadel?.buildings_json?.tiles || citadel?.buildingsJson?.tiles || null;
  if (tilesObj && typeof tilesObj === 'object') {
    for (const [coordKey, arr] of Object.entries(tilesObj)) {
      if (!Array.isArray(arr)) continue;
      const parts = String(coordKey).split(',');
      const fq = parts.length === 2 ? Number(parts[0]) : null;
      const fr = parts.length === 2 ? Number(parts[1]) : null;
      for (const f of arr) push(f, fq, fr);
    }
  }
  return list;
}

export function deriveNutritionForReadiness(facilities, inventory = {}, explicit = {}) {
  let hasGrain = false;
  let hasVeg = false;
  let hasProtein = false;
  let hasSpiritFruit = false;

  for (const f of facilities || []) {
    const bId = normalizeBuildingIdForReadiness(f);
    if (bId === 'agr_01_ruong_lua') hasGrain = true;
    if (bId === 'agr_02_vuon_linh_qua') {
      hasVeg = true;
      hasSpiritFruit = true;
    }
    if (bId === 'agr_03_trai_gia_suc') hasProtein = true;
  }

  if (
    Number(inventory.raw_01_lua_gao || 0) > 0
    || Number(inventory.raw_02_ngo_lua_mach || 0) > 0
    || Number(inventory.ref_01_luong_kho || 0) > 0
    || Number(inventory.ref_06_bot_mi_tinh || 0) > 0
  ) {
    hasGrain = true;
  }
  if (
    Number(inventory.raw_05_rau_xanh || 0) > 0
    || Number(inventory.raw_07_linh_nhan_qua || 0) > 0
    || Number(inventory.ref_03_khau_phan || 0) > 0
  ) {
    hasVeg = true;
  }
  if (
    Number(inventory.raw_03_gia_suc || 0) > 0
    || Number(inventory.raw_04_gia_cam || 0) > 0
    || Number(inventory.raw_06_ca_thuy_san || 0) > 0
    || Number(inventory.ref_02_thit_muoi || 0) > 0
    || Number(inventory.ref_07_ca_muoi || 0) > 0
  ) {
    hasProtein = true;
  }
  if (Number(inventory.raw_07_linh_nhan_qua || 0) > 0 || Number(inventory.ref_14_ruou_linh_qua || 0) > 0) {
    hasSpiritFruit = true;
  }

  const derivedGroups = (hasGrain ? 1 : 0) + (hasVeg ? 1 : 0) + (hasProtein ? 1 : 0);
  const foodGroups = explicit.foodGroups != null
    ? Math.max(0, Math.min(3, Math.floor(Number(explicit.foodGroups))))
    : derivedGroups;
  const resolvedFruit = explicit.hasSpiritFruit != null
    ? Boolean(explicit.hasSpiritFruit)
    : hasSpiritFruit;

  return { foodGroups, hasSpiritFruit: resolvedFruit };
}

export const deriveCitadelNutritionFromState = deriveNutritionForReadiness;

const CITADEL_STAGE_GATE_BY_LEVEL = Object.freeze({
  1: 1,
  2: CITADEL_UPGRADE_REQUIREMENTS[2].minStage,
  3: CITADEL_UPGRADE_REQUIREMENTS[3].minStage,
  4: CITADEL_UPGRADE_REQUIREMENTS[4].minStage,
  5: CITADEL_UPGRADE_REQUIREMENTS[5].minStage,
  6: CITADEL_UPGRADE_REQUIREMENTS[6].minStage,
  7: CITADEL_UPGRADE_REQUIREMENTS[7].minStage,
  8: CITADEL_UPGRADE_REQUIREMENTS[8].minStage,
});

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

function resolveWorldCfgFromOpts(opts = {}, tx = null) {
  const season = tx?.season || opts?.season || {};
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
    seasonSeed: opts.seasonSeed ?? season.seed ?? 20261214,
    cfg,
  };
}

function hydrateCitadelRow(row) {
  if (!row) return null;
  const level = Math.max(1, Math.min(8, Math.floor(Number(row.level || 1))));
  const lvMeta = CITADEL_LEVELS[level];
  const centerQ = Math.trunc(Number(row.center_q));
  const centerR = Math.trunc(Number(row.center_r));
  return {
    ...row,
    level,
    center_q: centerQ,
    center_r: centerR,
    hexes: computeCitadelHexes(centerQ, centerR, level),
    def_power: row.def_power != null ? Number(row.def_power) : lvMeta.def,
    aura_radius: lvMeta.aura,
    garrison_cap: lvMeta.garrison,
  };
}

function assertFootprintValid(cq, cr, level, seasonSeed, cfg, gridSize) {
  const hexes = computeCitadelHexes(cq, cr, level);
  for (const h of hexes) {
    if (isInsideNoBaseCore(h.q, h.r, cfg)) {
      const err = new Error(
        `LV8_SPILLS_INTO_NO_BASE_CORE: citadel Lv.${level} at (${cq}, ${cr}) spills hex (${h.q}, ${h.r}) into 250x250 core`,
      );
      err.code = 'LV8_SPILLS_INTO_NO_BASE_CORE';
      throw err;
    }
    if (h.q < 0 || h.q >= gridSize || h.r < 0 || h.r >= gridSize) {
      const err = new Error(
        `LV8_FOOTPRINT_BLOCKED: citadel Lv.${level} hex (${h.q}, ${h.r}) is out of bounds [0, ${gridSize - 1}]`,
      );
      err.code = 'LV8_FOOTPRINT_BLOCKED';
      throw err;
    }
    if (isImperialCapitalHex(h.q, h.r, cfg)) {
      const err = new Error(
        `LV8_FOOTPRINT_BLOCKED: citadel Lv.${level} hex (${h.q}, ${h.r}) overlaps Imperial Capital`,
      );
      err.code = 'LV8_FOOTPRINT_BLOCKED';
      throw err;
    }
    const tile = getTile(h.q, h.r, seasonSeed, cfg);
    if (tile.water) {
      const err = new Error(
        `LV8_FOOTPRINT_BLOCKED: citadel Lv.${level} hex (${h.q}, ${h.r}) overlaps water (${tile.water})`,
      );
      err.code = 'LV8_FOOTPRINT_BLOCKED';
      throw err;
    }
  }
}

function findMockCitadel(tx, userId, citadelId = null) {
  const uid = String(userId);
  if (citadelId) {
    if (tx?.citadel && String(tx.citadel.citadel_id) === String(citadelId)) return tx.citadel;
    const pool = [
      ...(Array.isArray(tx?.citadels) ? tx.citadels : []),
      ...(Array.isArray(tx?.existingCitadels) ? tx.existingCitadels : []),
    ];
    return pool.find((c) => String(c.citadel_id) === String(citadelId)) || null;
  }
  if (tx?.citadel && String(tx.citadel.user_id) === uid) return tx.citadel;
  const pool = [
    ...(Array.isArray(tx?.citadels) ? tx.citadels : []),
    ...(Array.isArray(tx?.existingCitadels) ? tx.existingCitadels : []),
  ];
  return pool.find((c) => String(c.user_id) === uid) || null;
}

async function resolveSeasonRow(tx, seasonId, opts = {}, { forUpdate = false } = {}) {
  if (isPgTx(tx) && seasonId && (forUpdate || !opts?.season)) {
    const lockClause = forUpdate ? ' FOR UPDATE' : '';
    const sRes = await tx.query(`SELECT * FROM realm.seasons WHERE season_id = $1${lockClause};`, [String(seasonId)]);
    return opts?.season || sRes?.rows?.[0] || null;
  }
  if (opts?.season) return opts.season;
  return tx?.season || null;
}

async function resolveCitadelForUser(tx, uid, opts = {}, { forUpdate = false } = {}) {
  if (isPgTx(tx)) {
    const lockClause = forUpdate ? ' FOR UPDATE' : '';
    const citRes = opts.citadelId
      ? await tx.query(`SELECT * FROM realm.citadels WHERE citadel_id = $1 AND user_id = $2 LIMIT 1${lockClause};`, [String(opts.citadelId), uid])
      : opts.seasonId
        ? await tx.query(`SELECT * FROM realm.citadels WHERE season_id = $1 AND user_id = $2 LIMIT 1${lockClause};`, [String(opts.seasonId), uid])
        : await tx.query(`SELECT * FROM realm.citadels WHERE user_id = $1 ORDER BY placed_at DESC LIMIT 1${lockClause};`, [uid]);
    return citRes?.rows?.[0] || null;
  }
  return findMockCitadel(tx, uid, opts.citadelId || null);
}

function findMockPlayer(tx, userId) {
  const uid = String(userId);
  if (tx?.player && String(tx.player.user_id) === uid) return tx.player;
  if (Array.isArray(tx?.players)) {
    return tx.players.find((p) => String(p.user_id) === uid) || null;
  }
  return null;
}

/**
 * Computes the automatic 3-day season stage (1..4) and feature unlocks for a 60-day season.
 */
export function getSeasonStageState(seasonStartedAt, nowMs = Date.now()) {
  const startMs = toMs(seasonStartedAt);
  if (startMs === null) {
    throw new Error('INVALID_SEASON_START_TIMESTAMP');
  }
  const now = toMs(nowMs, Date.now());
  const elapsedMs = Math.max(0, now - startMs);
  const elapsedDays = elapsedMs / MS_PER_DAY;
  const intervalDays = REALM_CONSTANTS.STAGE_INTERVAL_DAYS;
  const intervalMs = intervalDays * MS_PER_DAY;
  const seasonDays = REALM_CONSTANTS.SEASON_DAYS;

  const stage = Math.min(4, Math.max(1, Math.floor(elapsedDays / intervalDays) + 1));
  const dayOfSeason = Math.min(seasonDays, Math.floor(elapsedDays) + 1);
  const nextStageInDays = stage >= 4
    ? 0
    : Math.max(0, Number((stage * intervalDays - elapsedDays).toFixed(6)));
  const nextStageUnlockMs = stage >= 4 ? null : startMs + stage * intervalMs;
  const nextStageCountdownSec = stage >= 4
    ? 0
    : Math.max(0, Math.ceil((nextStageUnlockMs - now) / 1000));
  const nextStageUnlockAt = nextStageUnlockMs !== null
    ? new Date(nextStageUnlockMs).toISOString()
    : null;

  const stageUnlockDates = {
    1: new Date(startMs).toISOString(),
    2: new Date(startMs + 1 * intervalMs).toISOString(),
    3: new Date(startMs + 2 * intervalMs).toISOString(),
    4: new Date(startMs + 3 * intervalMs).toISOString(),
  };

  const citadelMaxLevel = stage === 1 ? 3 : stage === 2 ? 5 : stage === 3 ? 7 : 8;

  return {
    stage,
    intervalDays,
    startsAt: new Date(startMs).toISOString(),
    evaluatedAtMs: now,
    nowMs: now,
    elapsedDays,
    dayOfSeason,
    seasonDays,
    nextStageInDays,
    nextStageCountdownSec,
    nextStageUnlockAt,
    stageUnlockDates,
    unlocks: {
      citadelMaxLevel,
      labyrinth: stage >= 2,
      tradeContracts: stage >= 2,
      autoTrade: stage >= 2,
      siegeAndPet: stage >= 3,
      eliteTraining: stage >= 3,
      capitalAndTide: stage >= 4,
    },
  };
}

/**
 * Builds the hydrated 4-Stage roadmap timeline (3 days / 72h per stage) for UI & readiness evaluation.
 */
export function buildSeasonStageTimeline(seasonRow = null, nowMs = Date.now()) {
  const now = toMs(nowMs, Date.now());
  const intervalDays = REALM_CONSTANTS.STAGE_INTERVAL_DAYS;
  const intervalMs = intervalDays * MS_PER_DAY;
  const startMs = toMs(seasonRow?.starts_at ?? seasonRow?.startsAt, null);
  const computed = startMs !== null ? getSeasonStageState(startMs, now) : null;
  const explicitStage = seasonRow?.current_stage != null
    ? Math.floor(Number(seasonRow.current_stage))
    : (seasonRow?.currentStage != null ? Math.floor(Number(seasonRow.currentStage)) : 1);
  const currentStage = Math.max(
    1,
    Math.min(4, Math.max(Number.isFinite(explicitStage) ? explicitStage : 1, computed?.stage || 1)),
  );
  const dayOfSeason = computed ? computed.dayOfSeason : Math.max(1, (currentStage - 1) * intervalDays + 1);
  const nextStage = currentStage < 4 ? currentStage + 1 : null;

  const stageUnlockDates = computed
    ? { ...computed.stageUnlockDates }
    : {
        1: null,
        2: null,
        3: null,
        4: null,
      };

  let nextStageUnlockAt = null;
  let nextStageCountdownSec = 0;
  if (nextStage !== null && startMs !== null) {
    const unlockMs = startMs + (nextStage - 1) * intervalMs;
    nextStageUnlockAt = new Date(unlockMs).toISOString();
    nextStageCountdownSec = Math.max(0, Math.ceil((unlockMs - now) / 1000));
  }

  const stages = STAGE_ROADMAP_DEFS.map((def) => {
    const unlockAt = stageUnlockDates[def.stage] || null;
    const unlockMs = unlockAt ? Date.parse(unlockAt) : null;
    const countdownSec = def.stage <= currentStage || unlockMs === null
      ? 0
      : Math.max(0, Math.ceil((unlockMs - now) / 1000));
    return {
      stage: def.stage,
      title: def.title,
      shortTitle: def.shortTitle,
      daysLabel: def.daysLabel,
      citadelMaxLevel: def.citadelMaxLevel,
      summary: def.summary,
      unlockAt,
      countdownSec,
      unlocked: def.stage <= currentStage,
      isCurrent: def.stage === currentStage,
    };
  });

  return {
    stage: currentStage,
    currentStage,
    intervalDays,
    dayOfSeason,
    seasonDays: REALM_CONSTANTS.SEASON_DAYS,
    startsAt: startMs !== null ? new Date(startMs).toISOString() : null,
    evaluatedAtMs: now,
    nowMs: now,
    nextStage,
    nextStageCountdownSec,
    nextStageUnlockAt,
    stageUnlockDates,
    stages,
  };
}

function resolveStageInfoForReadiness(seasonStageState, nowMs = Date.now()) {
  if (typeof seasonStageState === 'number') {
    const st = Math.max(1, Math.min(4, Math.floor(seasonStageState) || 1));
    return { currentStage: st, nextStageCountdownSec: 0, nextStageUnlockAt: null, stageUnlockDates: {} };
  }
  if (!seasonStageState || typeof seasonStageState !== 'object') {
    return { currentStage: 1, nextStageCountdownSec: 0, nextStageUnlockAt: null, stageUnlockDates: {} };
  }
  const hasPreEvaluatedStage = (
    seasonStageState.nextStageCountdownSec !== undefined
    || seasonStageState.nextStageInDays !== undefined
    || Array.isArray(seasonStageState.stages)
    || seasonStageState.evaluatedAtMs !== undefined
    || (seasonStageState.stage !== undefined && !seasonStageState.starts_at)
  );
  if (!hasPreEvaluatedStage && (seasonStageState.starts_at || seasonStageState.startsAt)) {
    const tl = buildSeasonStageTimeline(
      seasonStageState,
      seasonStageState.nowMs ?? seasonStageState.evaluatedAtMs ?? nowMs,
    );
    return {
      currentStage: tl.currentStage,
      nextStageCountdownSec: tl.nextStageCountdownSec,
      nextStageUnlockAt: tl.nextStageUnlockAt,
      stageUnlockDates: tl.stageUnlockDates || {},
    };
  }
  const currentStage = Math.max(
    1,
    Math.min(4, Math.floor(Number(seasonStageState.currentStage ?? seasonStageState.stage ?? 1) || 1)),
  );
  const nextStageUnlockAt = seasonStageState.nextStageUnlockAt || null;
  const nextStageCountdownSec = seasonStageState.nextStageCountdownSec != null
    ? Math.max(0, Math.ceil(Number(seasonStageState.nextStageCountdownSec) || 0))
    : (seasonStageState.nextStageInDays != null
        ? Math.max(0, Math.ceil(Number(seasonStageState.nextStageInDays) * 86_400))
        : 0);
  return {
    currentStage,
    nextStageCountdownSec,
    nextStageUnlockAt,
    stageUnlockDates: seasonStageState.stageUnlockDates || {},
  };
}

/**
 * Evaluates Phase 3.0A realistic Citadel upgrade readiness ONLY for `targetLevel = currentLevel + 1`
 * (or an explicit `opts.targetLevel` when validating a multi-level upgrade step).
 * Existing Lv.3 Citadels are NEVER downgraded and only check Lv.4 requirements!
 */
export function evaluateCitadelUpgradeReadiness(playerState = {}, seasonStageState = null, opts = {}) {
  const hasAnchoredNow = (
    opts.nowMs != null
    || seasonStageState?.nowMs != null
    || seasonStageState?.evaluatedAtMs != null
  );
  const now = toMs(
    opts.nowMs ?? seasonStageState?.nowMs ?? seasonStageState?.evaluatedAtMs,
    Date.now(),
  );
  const citadel = playerState?.citadel && typeof playerState.citadel === 'object'
    ? playerState.citadel
    : playerState;
  const player = playerState?.player && typeof playerState.player === 'object'
    ? playerState.player
    : null;
  const currentLevel = Math.max(1, Math.min(8, Math.floor(Number(citadel?.level ?? playerState?.currentLevel ?? 1) || 1)));
  const stageInfo = resolveStageInfoForReadiness(seasonStageState, now);

  if (currentLevel >= 8) {
    return {
      canUpgrade: false,
      currentLevel: 8,
      targetLevel: null,
      nextStageCountdownSec: stageInfo.nextStageCountdownSec,
      nextStageUnlockAt: stageInfo.nextStageUnlockAt,
      checks: [],
    };
  }

  const requestedTarget = opts.targetLevel != null
    ? Math.max(currentLevel + 1, Math.min(8, Math.floor(Number(opts.targetLevel))))
    : currentLevel + 1;
  const req = CITADEL_UPGRADE_REQUIREMENTS[requestedTarget];
  if (!req) {
    return {
      canUpgrade: false,
      currentLevel,
      targetLevel: null,
      nextStageCountdownSec: stageInfo.nextStageCountdownSec,
      nextStageUnlockAt: stageInfo.nextStageUnlockAt,
      checks: [],
    };
  }

  const requiredTriLinh = requestedTarget > currentLevel + 1
    ? computeCitadelUpgradeCostTl(currentLevel, requestedTarget)
    : req.triLinh;
  const requiredMaterials = requestedTarget > currentLevel + 1
    ? computeCitadelUpgradeMaterials(currentLevel, requestedTarget)
    : req.materials;

  const mergedInventory = {
    ...(citadel?.inventory_json && typeof citadel.inventory_json === 'object' ? citadel.inventory_json : {}),
    ...(playerState?.warehouse?.items && typeof playerState.warehouse.items === 'object' ? playerState.warehouse.items : {}),
    ...(playerState?.warehouse?.refined && typeof playerState.warehouse.refined === 'object' ? playerState.warehouse.refined : {}),
    ...(playerState?.inventory && typeof playerState.inventory === 'object' ? playerState.inventory : {}),
    ...(playerState?.inventory_json && typeof playerState.inventory_json === 'object' ? playerState.inventory_json : {}),
  };

  const facilities = collectCitadelFacilitiesForReadiness(
    citadel,
    playerState?.facilities ?? playerState?.citadel_tiles ?? null,
  );
  const facCountById = new Map();
  for (const f of facilities) {
    facCountById.set(f.building_id, (facCountById.get(f.building_id) || 0) + 1);
  }

  const pureTl = Number(
    playerState?.triLinh
    ?? player?.tri_linh
    ?? playerState?.economy?.pureTl
    ?? 0,
  );
  const pvpTl = Number(
    playerState?.pvpSpoilsTl
    ?? player?.pvp_spoils_tl
    ?? playerState?.economy?.pvpLootTl
    ?? 0,
  );
  const availableTriLinh = Math.max(0, Math.floor((Number.isFinite(pureTl) ? pureTl : 0) + (Number.isFinite(pvpTl) ? pvpTl : 0)));

  const nutrition = deriveNutritionForReadiness(facilities, mergedInventory, {
    foodGroups: playerState?.foodGroups ?? playerState?.nutritionGroups ?? citadel?.foodGroups ?? null,
    hasSpiritFruit: playerState?.hasSpiritFruit ?? citadel?.hasSpiritFruit ?? null,
  });
  const nutritionRes = evaluateNutritionResonance(nutrition.foodGroups, nutrition.hasSpiritFruit);
  const computedCivic = settleCivicUnrest(
    { level: currentLevel, nutritionUnrestReduction: nutritionRes.unrestReductionPct },
    facilities,
    now,
  );

  let stability = computedCivic.stability;
  let unrest = computedCivic.unrest;
  if (playerState?.stability != null) {
    stability = Math.max(0, Math.min(100, Math.round(Number(playerState.stability))));
    unrest = playerState?.unrest != null
      ? Math.max(0, Math.min(100, Math.round(Number(playerState.unrest))))
      : Math.max(0, Math.min(100, 100 - stability));
  } else if (playerState?.unrest != null) {
    unrest = Math.max(0, Math.min(100, Math.round(Number(playerState.unrest))));
    stability = Math.max(0, Math.min(100, 100 - unrest));
  }
  const hasSecurityChaosPenalty = playerState?.hasSecurityChaosPenalty !== undefined
    ? Boolean(playerState.hasSecurityChaosPenalty)
    : ((facCountById.get('bld_05_an_ninh') || 0) === 0 || unrest >= 60);

  // Target-stage unlock timestamp & countdown
  let reqStageUnlockAt = stageInfo.nextStageUnlockAt;
  let reqStageCountdownSec = stageInfo.nextStageCountdownSec;
  if (stageInfo.currentStage < req.minStage) {
    if (req.minStage === stageInfo.currentStage + 1 && !hasAnchoredNow && stageInfo.nextStageCountdownSec > 0) {
      reqStageUnlockAt = stageInfo.nextStageUnlockAt || stageInfo.stageUnlockDates?.[req.minStage] || null;
      reqStageCountdownSec = stageInfo.nextStageCountdownSec;
    } else {
      const specificIso = stageInfo.stageUnlockDates?.[req.minStage] || null;
      if (specificIso) {
        const targetMs = Date.parse(specificIso);
        if (Number.isFinite(targetMs)) {
          reqStageUnlockAt = specificIso;
          reqStageCountdownSec = Math.max(0, Math.ceil((targetMs - now) / 1000));
        }
      }
    }
  }

  const checks = [];

  // 1. Stage gate
  const stageMet = stageInfo.currentStage >= req.minStage;
  checks.push({
    key: 'stage',
    category: 'stage',
    label: `Giai đoạn mùa giải (Stage ${req.minStage})`,
    current: stageInfo.currentStage,
    required: req.minStage,
    met: stageMet,
    ...(!stageMet && reqStageUnlockAt ? { unlockAt: reqStageUnlockAt, countdownSec: reqStageCountdownSec } : {}),
  });

  // 2. Tri Linh
  checks.push({
    key: 'tri_linh',
    category: 'tri_linh',
    label: 'Tri Linh (TL)',
    current: availableTriLinh,
    required: requiredTriLinh,
    met: availableTriLinh >= requiredTriLinh,
  });

  // 3. Refined Materials
  for (const [itemId, reqQty] of Object.entries(requiredMaterials || {})) {
    const owned = Math.max(0, Math.floor(Number(mergedInventory[itemId] || 0)));
    const met = owned >= reqQty;
    const itemName = REFINED_GOOD_BY_ID[itemId]?.name || itemId;
    checks.push({
      key: `material:${itemId}`,
      category: 'material',
      label: itemName,
      current: owned,
      required: reqQty,
      met,
      ...(!met ? { missingItemId: itemId } : {}),
    });
  }

  // 4. Prerequisite Facilities (anyOf groups first, then exact required facilities)
  // For single-step targetLevel === currentLevel + 1 (normal & existing Lv.3 -> Lv.4),
  // ONLY checks req for targetLevel. For multi-step jumps (e.g. Lv.1 -> Lv.4), checks
  // the union across every traversed level so intermediate gates cannot be bypassed.
  const anyGroupsToCheck = [];
  const seenAnyKeys = new Set();
  const requiredFacIdsToCheck = [];
  const seenFacIds = new Set();
  for (let lv = currentLevel + 1; lv <= requestedTarget; lv += 1) {
    const stepReq = CITADEL_UPGRADE_REQUIREMENTS[lv];
    if (!stepReq) continue;
    for (const group of stepReq.requiredAnyFacilities || []) {
      if (!seenAnyKeys.has(group.key)) {
        seenAnyKeys.add(group.key);
        anyGroupsToCheck.push(group);
      }
    }
    for (const bId of stepReq.requiredFacilities || []) {
      if (!seenFacIds.has(bId)) {
        seenFacIds.add(bId);
        requiredFacIdsToCheck.push(bId);
      }
    }
  }

  for (const group of anyGroupsToCheck) {
    let matchedCount = 0;
    for (const bId of group.buildingIds || []) {
      matchedCount += facCountById.get(bId) || 0;
    }
    const minCount = Math.max(1, Number(group.minCount || 1));
    const met = matchedCount >= minCount;
    checks.push({
      key: `facility:${group.key}`,
      category: 'facility',
      label: group.label,
      current: matchedCount,
      required: minCount,
      met,
      ...(!met && group.buildingIds?.[0] ? { missingBuildingId: group.buildingIds[0] } : {}),
    });
  }

  for (const bId of requiredFacIdsToCheck) {
    const builtCount = facCountById.get(bId) || 0;
    const met = builtCount >= 1;
    const bMeta = BUILDING_BY_ID[bId] || AGRICULTURE_BUILDING_BY_ID[bId];
    checks.push({
      key: `facility:${bId}`,
      category: 'facility',
      label: bMeta?.name || bId,
      current: builtCount,
      required: 1,
      met,
      ...(!met ? { missingBuildingId: bId } : {}),
    });
  }

  // 5. Nutrition Groups & Spirit Fruit
  if (req.minNutritionGroups > 0) {
    const met = nutrition.foodGroups >= req.minNutritionGroups;
    checks.push({
      key: 'nutrition_groups',
      category: 'nutrition',
      label: 'Nhóm Dinh Dưỡng',
      current: nutrition.foodGroups,
      required: req.minNutritionGroups,
      met,
    });
  }
  if (req.requireFruit) {
    const met = Boolean(nutrition.hasSpiritFruit);
    checks.push({
      key: 'nutrition_fruit',
      category: 'nutrition',
      label: 'Cộng Hưởng Linh Quả',
      current: met ? 1 : 0,
      required: 1,
      met,
      ...(!met ? { missingBuildingId: 'agr_02_vuon_linh_qua' } : {}),
    });
  }

  // 6. Stability
  if (req.minStability > 0) {
    checks.push({
      key: 'stability',
      category: 'stability',
      label: 'Ổn Định Nội Thành',
      current: stability,
      required: req.minStability,
      met: stability >= req.minStability,
    });
  }

  // 7. Max Unrest / Zero Critical Unrest (Lv.8)
  if (req.maxUnrestLevel !== null && req.maxUnrestLevel !== undefined) {
    const met = unrest <= req.maxUnrestLevel && !hasSecurityChaosPenalty;
    checks.push({
      key: 'unrest',
      category: 'unrest',
      label: 'Không Bất An Nghiêm Trọng',
      current: unrest,
      required: req.maxUnrestLevel,
      met,
    });
  }

  const canUpgrade = checks.every((c) => c.met);

  return {
    canUpgrade,
    currentLevel,
    targetLevel: requestedTarget,
    nextStageCountdownSec: reqStageCountdownSec,
    nextStageUnlockAt: reqStageUnlockAt,
    checks,
  };
}

/**
 * Evaluates a player's 5-day personal Newbie Shield status, respecting early PvP breaks.
 */
export function getPlayerShieldState(playerRow, nowMs = Date.now()) {
  const now = toMs(nowMs, Date.now());
  const cleanMeta = unwrapPlayerMeta(playerRow?.meta);
  const brokenEarly = Boolean(
    playerRow?.newbie_shield_broken || cleanMeta.newbie_shield_broken,
  );
  const expiresAtMs = toMs(playerRow?.newbie_shield_until, 0) || 0;
  const remainingMs = brokenEarly ? 0 : Math.max(0, expiresAtMs - now);
  const active = !brokenEarly && remainingMs > 0;
  return {
    active,
    brokenEarly,
    expiresAtMs,
    remainingMs,
  };
}

/**
 * Breaks a player's personal Newbie Shield early when initiating PvP.
 * Requires explicit `{ confirmed: true }`.
 */
export async function breakNewbieShieldOnPvp(tx, userId, { confirmed = false, nowMs = Date.now(), seasonId = null } = {}) {
  if (confirmed !== true) {
    const err = new Error('PV_SHIELD_CONFIRMATION_REQUIRED: breaking Newbie Shield requires { confirmed: true }');
    err.code = 'PV_SHIELD_CONFIRMATION_REQUIRED';
    throw err;
  }
  const now = toMs(nowMs, Date.now());
  const nowIso = new Date(now).toISOString();
  const uid = String(userId);

  if (isPgTx(tx)) {
    const findRes = seasonId
      ? await tx.query(
          `SELECT player_id, season_id, user_id, newbie_shield_until, meta
           FROM realm.players
           WHERE season_id = $1 AND user_id = $2
           LIMIT 1;`,
          [String(seasonId), uid],
        )
      : await tx.query(
          `SELECT player_id, season_id, user_id, newbie_shield_until, meta
           FROM realm.players
           WHERE user_id = $1
           ORDER BY created_at DESC
           LIMIT 1;`,
          [uid],
        );
    const existing = findRes?.rows?.[0];
    if (!existing) {
      const err = new Error(`PLAYER_NOT_FOUND: user '${uid}' has no realm.players row`);
      err.code = 'PLAYER_NOT_FOUND';
      throw err;
    }
    const nextShieldMeta = {
      ...unwrapPlayerMeta(existing.meta),
      newbie_shield_broken: true,
      newbie_shield_broken_at: nowIso,
    };
    const updRes = await tx.query(
      `UPDATE realm.players
       SET newbie_shield_until = $2::timestamptz,
           meta = $1::jsonb,
           updated_at = $2::timestamptz
       WHERE player_id = $3
       RETURNING *;`,
      [JSON.stringify(nextShieldMeta), nowIso, existing.player_id],
    );
    const updated = updRes?.rows?.[0] || {
      ...existing,
      newbie_shield_until: nowIso,
      meta: nextShieldMeta,
    };
    return {
      userId: uid,
      brokenEarly: true,
      shield: getPlayerShieldState(updated, now),
      player: updated,
    };
  }

  let player = findMockPlayer(tx, uid);
  if (!player) {
    player = {
      user_id: uid,
      newbie_shield_until: null,
      meta: {},
    };
    if (Array.isArray(tx?.players)) {
      tx.players.push(player);
    } else if (tx && typeof tx === 'object') {
      tx.player = player;
    }
  }
  player.newbie_shield_broken = true;
  player.newbie_shield_until = nowIso;
  player.meta = {
    ...unwrapPlayerMeta(player.meta),
    newbie_shield_broken: true,
    newbie_shield_broken_at: nowIso,
  };
  player.updated_at = nowIso;

  return {
    userId: uid,
    brokenEarly: true,
    shield: getPlayerShieldState(player, now),
    player,
  };
}

/**
 * Places a player's Lv.1 Citadel after enforcing bounds, 250x250 No-Base Core (including Lv.8 spill),
 * Capital, Water, and >=12-hex spacing across odd-r row parity, and grants a 5-day Newbie Shield.
 */
export async function placeCitadel(tx, userId, q, r, opts = {}) {
  const cq = parseStrictInt(q);
  const cr = parseStrictInt(r);
  if (cq === null || cr === null) {
    const err = new Error('INVALID_COORDINATES: q and r must be finite integers');
    err.code = 'INVALID_COORDINATES';
    throw err;
  }

  const uid = String(userId);
  const seasonId = String(opts.seasonId || 'season_1');
  const now = toMs(opts.nowMs, Date.now());
  const nowIso = new Date(now).toISOString();
  const seasonRow = await resolveSeasonRow(tx, seasonId, opts, { forUpdate: true });
  const { gridSize, seasonSeed, cfg } = resolveWorldCfgFromOpts(opts, { season: seasonRow });

  if (cq < 0 || cq >= gridSize || cr < 0 || cr >= gridSize) {
    const err = new Error(`CITADEL_OUT_OF_BOUNDS: (${cq}, ${cr}) outside [0, ${gridSize - 1}]`);
    err.code = 'CITADEL_OUT_OF_BOUNDS';
    throw err;
  }

  // Check 250x250 No-Base Core BEFORE Imperial Capital so (450, 450) consistently throws NO_BASE_CORE_FORBIDDEN
  if (isInsideNoBaseCore(cq, cr, cfg)) {
    const err = new Error(`NO_BASE_CORE_FORBIDDEN: (${cq}, ${cr}) lies inside central 250x250 No-Base Core`);
    err.code = 'NO_BASE_CORE_FORBIDDEN';
    throw err;
  }

  if (isImperialCapitalHex(cq, cr, cfg)) {
    const err = new Error(`CAPITAL_HEX_FORBIDDEN: (${cq}, ${cr}) overlaps Imperial Capital`);
    err.code = 'CAPITAL_HEX_FORBIDDEN';
    throw err;
  }

  const centerTile = getTile(cq, cr, seasonSeed, cfg);
  if (centerTile.water) {
    const err = new Error(`WATER_HEX_FORBIDDEN: (${cq}, ${cr}) is water (${centerTile.water})`);
    err.code = 'WATER_HEX_FORBIDDEN';
    throw err;
  }

  // Review Focus #3: verify all 19 future Lv.8 outer bastion hexes stay outside 250x250, in bounds, non-water, non-capital
  assertFootprintValid(cq, cr, 8, seasonSeed, cfg, gridSize);

  let existingCitadels = [];
  if (isPgTx(tx)) {
    const citRes = await tx.query(
      `SELECT citadel_id, user_id, center_q, center_r, level
       FROM realm.citadels
       WHERE season_id = $1;`,
      [seasonId],
    );
    existingCitadels = Array.isArray(citRes?.rows) ? citRes.rows : [];
  } else {
    existingCitadels = [
      ...(Array.isArray(opts.existingCitadels) ? opts.existingCitadels : []),
      ...(Array.isArray(tx?.existingCitadels) ? tx.existingCitadels : []),
      ...(Array.isArray(tx?.citadels) ? tx.citadels : []),
      ...(tx?.citadel ? [tx.citadel] : []),
    ];
  }

  for (const other of existingCitadels) {
    if (!other) continue;
    if (String(other.user_id) === uid && !opts.allowMultiple) {
      const err = new Error(`PLAYER_ALREADY_HAS_CITADEL: user '${uid}' already placed a citadel`);
      err.code = 'PLAYER_ALREADY_HAS_CITADEL';
      throw err;
    }
    const dist = hexDistance(cq, cr, Number(other.center_q), Number(other.center_r));
    if (dist < REALM_CONSTANTS.MIN_CITADEL_SPACING) {
      const err = new Error(
        `TOO_CLOSE_TO_CITADEL: (${cq}, ${cr}) is distance ${dist} (< ${REALM_CONSTANTS.MIN_CITADEL_SPACING}) from (${other.center_q}, ${other.center_r})`,
      );
      err.code = 'TOO_CLOSE_TO_CITADEL';
      throw err;
    }
  }

  const shieldUntilMs = now + REALM_CONSTANTS.NEWBIE_SHIELD_DAYS * MS_PER_DAY;
  const shieldUntilIso = new Date(shieldUntilMs).toISOString();
  const lv1 = CITADEL_LEVELS[1];
  const hexes = computeCitadelHexes(cq, cr, 1);

  let playerId = String(opts.playerId || `${seasonId}:${uid}`);
  const citadelId = String(opts.citadelId || `cit_${seasonId}_${uid}`);
  const cleanOwnerName = typeof opts.ownerName === 'string'
    ? opts.ownerName.trim().slice(0, 48)
    : '';
  const explicitName = typeof opts.name === 'string' ? opts.name.trim().slice(0, 48) : '';
  const citadelName = explicitName || (cleanOwnerName ? `Thành ${cleanOwnerName}`.slice(0, 48) : 'Thành Chính');

  let playerRow;
  let citadelRow;

  if (isPgTx(tx)) {
    const existingPlayerRes = await tx.query(
      `SELECT player_id, season_id, user_id, newbie_shield_until, meta
       FROM realm.players
       WHERE season_id = $1 AND user_id = $2
       LIMIT 1;`,
      [seasonId, uid],
    );
    const existingPlayer = existingPlayerRes?.rows?.[0] || null;
    if (existingPlayer?.player_id) {
      playerId = existingPlayer.player_id;
    } else {
      await tx.query(
        `INSERT INTO realm.players (player_id, season_id, user_id, newbie_shield_until, meta, created_at, updated_at)
         VALUES ($1, $2, $3, $4::timestamptz, '{}'::jsonb, $5::timestamptz, $5::timestamptz)
         ON CONFLICT (player_id) DO NOTHING;`,
        [playerId, seasonId, uid, shieldUntilIso, nowIso],
      );
    }

    const updPlayerRes = cleanOwnerName
      ? await tx.query(
          `UPDATE realm.players
           SET newbie_shield_until = COALESCE(newbie_shield_until, $1::timestamptz),
               display_name = $4::text,
               meta = COALESCE(meta, '{}'::jsonb) || jsonb_build_object('owner_name', $4::text),
               updated_at = $2::timestamptz
           WHERE player_id = $3
           RETURNING *;`,
          [shieldUntilIso, nowIso, playerId, cleanOwnerName],
        )
      : await tx.query(
          `UPDATE realm.players
           SET newbie_shield_until = COALESCE(newbie_shield_until, $1::timestamptz),
               updated_at = $2::timestamptz
           WHERE player_id = $3
           RETURNING *;`,
          [shieldUntilIso, nowIso, playerId],
        );
    playerRow = updPlayerRes?.rows?.[0] || existingPlayer || {
      player_id: playerId,
      season_id: seasonId,
      user_id: uid,
      newbie_shield_until: shieldUntilIso,
      meta: cleanOwnerName ? { owner_name: cleanOwnerName } : {},
    };

    const insertCitRes = await tx.query(
      `INSERT INTO realm.citadels (
         citadel_id, season_id, player_id, user_id, name,
         center_q, center_r, biome_id, level, hp, max_hp,
         def_power, stability, water_stock, food_stock, auto_defend,
         buildings_json, inventory_json, placed_at, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1, 1000, 1000, $9, 100, 200, 200, TRUE, jsonb_build_object('last_farm_accrual_at', $10::text), '{}'::jsonb, $10::timestamptz, $11::timestamptz)
       RETURNING *;`,
      [
        citadelId,
        seasonId,
        playerId,
        uid,
        citadelName,
        cq,
        cr,
        centerTile.biomeId,
        lv1.def,
        nowIso,
        nowIso,
      ],
    );
    citadelRow = insertCitRes?.rows?.[0];

    const resolvedCitId = citadelRow?.citadel_id || citadelId;
    const starterWorkers = Math.max(0, Math.floor(Number(REALM_CONSTANTS.STARTER_WORKERS_COUNT ?? 20)));
    const starterInfantry = Math.max(0, Math.floor(Number(REALM_CONSTANTS.STARTER_INFANTRY_COUNT ?? 20)));
    const starterStacks = [
      { unitType: 'worker', count: starterWorkers },
      { unitType: 'infantry', count: starterInfantry },
    ];
    for (const stack of starterStacks) {
      if (stack.count <= 0) continue;
      await tx.query(
        `INSERT INTO realm.army_units (
           unit_stack_id, season_id, player_id, citadel_id, unit_type, count, wounded, train_level, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, 0, 0, $7::timestamptz)
         ON CONFLICT (citadel_id, unit_type) DO NOTHING;`,
        [`stack_${resolvedCitId}_${stack.unitType}`, seasonId, playerId, resolvedCitId, stack.unitType, stack.count, nowIso],
      );
    }

    const starterRes = await grantStarterTriLinhInTx(tx, uid, {
      seasonId,
      nowMs: now,
      playerRow,
      source: 'place_citadel_lv1',
    });
    if (starterRes?.player) {
      playerRow = starterRes.player;
    }
  } else {
    playerRow = findMockPlayer(tx, uid);
    if (!playerRow) {
      playerRow = {
        player_id: playerId,
        season_id: seasonId,
        user_id: uid,
        tri_linh: 0,
        newbie_shield_until: shieldUntilIso,
        meta: {},
        created_at: nowIso,
        updated_at: nowIso,
      };
      if (Array.isArray(tx?.players)) {
        tx.players.push(playerRow);
      } else if (tx && typeof tx === 'object') {
        tx.player = playerRow;
      }
    } else if (!playerRow.newbie_shield_until) {
      playerRow.newbie_shield_until = shieldUntilIso;
      playerRow.updated_at = nowIso;
    }
    if (cleanOwnerName) {
      playerRow.meta = { ...(playerRow.meta || {}), owner_name: cleanOwnerName };
    }

    citadelRow = {
      citadel_id: citadelId,
      season_id: seasonId,
      player_id: playerRow.player_id || playerId,
      user_id: uid,
      name: citadelName,
      center_q: cq,
      center_r: cr,
      biome_id: centerTile.biomeId,
      level: 1,
      hp: 1000,
      max_hp: 1000,
      def_power: lv1.def,
      stability: 100,
      water_stock: 200,
      food_stock: 200,
      auto_defend: true,
      buildings_json: { last_farm_accrual_at: nowIso },
      inventory_json: {},
      placed_at: nowIso,
      updated_at: nowIso,
    };
    if (Array.isArray(tx?.citadels)) {
      tx.citadels.push(citadelRow);
    } else if (tx && typeof tx === 'object' && tx.existingCitadels === undefined) {
      tx.citadel = citadelRow;
    }

    const mockArmyList = Array.isArray(tx?.armyUnits)
      ? tx.armyUnits
      : (Array.isArray(tx?.army_units) ? tx.army_units : null);
    if (mockArmyList) {
      const targetCitId = citadelRow.citadel_id;
      const starterStacks = [
        { unitType: 'worker', count: Math.max(0, Math.floor(Number(REALM_CONSTANTS.STARTER_WORKERS_COUNT ?? 20))) },
        { unitType: 'infantry', count: Math.max(0, Math.floor(Number(REALM_CONSTANTS.STARTER_INFANTRY_COUNT ?? 20))) },
      ];
      for (const stack of starterStacks) {
        if (stack.count <= 0) continue;
        const hasStack = mockArmyList.some((u) => u && u.citadel_id === targetCitId && u.unit_type === stack.unitType);
        if (!hasStack) {
          mockArmyList.push({
            unit_stack_id: `stack_${targetCitId}_${stack.unitType}`,
            season_id: seasonId,
            player_id: playerRow.player_id || playerId,
            citadel_id: targetCitId,
            unit_type: stack.unitType,
            count: stack.count,
            wounded: 0,
            train_level: 0,
            updated_at: nowIso,
          });
        }
      }
    }

    await grantStarterTriLinhInTx(tx, uid, {
      seasonId,
      nowMs: now,
      playerRow,
      source: 'place_citadel_lv1',
    });
  }

  const effectiveShieldUntil = playerRow?.newbie_shield_until || shieldUntilIso;
  const shield = getPlayerShieldState(
    { ...playerRow, newbie_shield_until: effectiveShieldUntil },
    now,
  );

  return {
    ...citadelRow,
    citadel_id: citadelRow?.citadel_id || citadelId,
    player_id: citadelRow?.player_id || playerId,
    user_id: uid,
    ...(cleanOwnerName ? { ownerName: cleanOwnerName } : {}),
    center_q: cq,
    center_r: cr,
    level: 1,
    hexes,
    def_power: lv1.def,
    aura_radius: lv1.aura,
    garrison_cap: lv1.garrison,
    biome_id: centerTile.biomeId,
    newbie_shield_until: effectiveShieldUntil,
    shield,
  };
}

/**
 * Upgrades a player's Citadel to Lv.2..8 after enforcing 3-day stage gates, footprint safety,
 * and Phase 3.0A realistic upgrade requirements (atomically deducting Tri Linh + ref_* materials).
 */
export async function upgradeCitadel(tx, userId, targetLevelOrOpts = {}) {
  const opts = typeof targetLevelOrOpts === 'object' && targetLevelOrOpts !== null
    ? targetLevelOrOpts
    : { targetLevel: targetLevelOrOpts };
  const uid = String(userId);
  const now = toMs(opts.nowMs, Date.now());
  const nowIso = new Date(now).toISOString();

  const citadel = await resolveCitadelForUser(tx, uid, opts, { forUpdate: true });
  if (!citadel) {
    const err = new Error(`CITADEL_NOT_FOUND: no citadel found for user '${uid}'`);
    err.code = 'CITADEL_NOT_FOUND';
    throw err;
  }

  const seasonRow = await resolveSeasonRow(tx, citadel.season_id || opts.seasonId, opts);

  const currentLevel = Math.max(1, Math.min(8, Math.floor(Number(citadel.level || 1))));
  const rawTarget = opts.targetLevel !== undefined && opts.targetLevel !== null
    ? Math.trunc(Number(opts.targetLevel))
    : currentLevel + 1;

  if (!Number.isInteger(rawTarget) || rawTarget < 1 || rawTarget > 8) {
    const err = new Error(`INVALID_CITADEL_LEVEL: target level '${rawTarget}' must be between 1 and 8`);
    err.code = 'INVALID_CITADEL_LEVEL';
    throw err;
  }
  if (rawTarget <= currentLevel) {
    const err = new Error(`CITADEL_LEVEL_NOT_INCREASED: target Lv.${rawTarget} must exceed current Lv.${currentLevel}`);
    err.code = 'CITADEL_LEVEL_NOT_INCREASED';
    throw err;
  }

  let seasonStage = null;
  let resolvedStageState = null;
  if (opts.seasonStage !== undefined && opts.seasonStage !== null) {
    seasonStage = Math.floor(Number(opts.seasonStage));
    resolvedStageState = { stage: seasonStage };
  } else if (opts.currentStage !== undefined && opts.currentStage !== null) {
    seasonStage = Math.floor(Number(opts.currentStage));
    resolvedStageState = { stage: seasonStage };
  } else if (opts.seasonStartedAt !== undefined && opts.seasonStartedAt !== null) {
    resolvedStageState = getSeasonStageState(opts.seasonStartedAt, now);
    seasonStage = resolvedStageState.stage;
  } else if (tx?.seasonStage !== undefined && tx?.seasonStage !== null) {
    seasonStage = Math.floor(Number(tx.seasonStage));
    resolvedStageState = { stage: seasonStage };
  } else {
    resolvedStageState = buildSeasonStageTimeline(seasonRow, now);
    seasonStage = resolvedStageState.currentStage;
  }

  const requiredStage = CITADEL_STAGE_GATE_BY_LEVEL[rawTarget];
  if (seasonStage < requiredStage) {
    const err = new Error(
      `STAGE_LOCKED: Citadel Lv.${rawTarget} requires Stage ${requiredStage} (current Stage ${seasonStage})`,
    );
    err.code = 'STAGE_LOCKED';
    throw err;
  }

  const { gridSize, seasonSeed, cfg } = resolveWorldCfgFromOpts(opts, { season: seasonRow });
  assertFootprintValid(citadel.center_q, citadel.center_r, rawTarget, seasonSeed, cfg, gridSize);

  const seasonId = String(citadel.season_id || opts.seasonId || 'season_1');
  let playerRow = null;
  let citadelFacilities = [];

  if (isPgTx(tx)) {
    const pRes = citadel.player_id
      ? await tx.query(`SELECT * FROM realm.players WHERE player_id = $1 LIMIT 1 FOR UPDATE;`, [String(citadel.player_id)])
      : await tx.query(`SELECT * FROM realm.players WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`, [seasonId, uid]);
    playerRow = pRes?.rows?.[0] || null;

    const facRes = await tx.query(
      `SELECT q, r, slot_index, slot_role, building_id, building_level
       FROM realm.citadel_tiles
       WHERE citadel_id = $1;`,
      [citadel.citadel_id],
    );
    citadelFacilities = Array.isArray(facRes?.rows) ? facRes.rows : [];
  } else {
    playerRow = findMockPlayer(tx, uid);
    citadelFacilities = Array.isArray(opts.facilities)
      ? opts.facilities
      : Array.isArray(tx?.facilities)
        ? tx.facilities
        : Array.isArray(tx?.citadel_tiles)
          ? tx.citadel_tiles
          : [];
  }

  const costTl = computeCitadelUpgradeCostTl(currentLevel, rawTarget);
  const requiredMaterials = computeCitadelUpgradeMaterials(currentLevel, rawTarget);

  if (opts.chargeTriLinh !== false && !playerRow && opts.requireTriLinh === true) {
    const err = new Error(`PLAYER_NOT_FOUND: Không tìm thấy hồ sơ người chơi để nâng cấp Thành.`);
    err.code = 'PLAYER_NOT_FOUND';
    throw err;
  }

  const readiness = evaluateCitadelUpgradeReadiness(
    {
      citadel,
      player: playerRow || (opts.chargeTriLinh === false ? { tri_linh: costTl, pvp_spoils_tl: 0 } : null),
      facilities: citadelFacilities,
      ...(opts.stability !== undefined ? { stability: opts.stability } : {}),
      ...(opts.unrest !== undefined ? { unrest: opts.unrest } : {}),
      ...(opts.foodGroups !== undefined ? { foodGroups: opts.foodGroups } : {}),
      ...(opts.hasSpiritFruit !== undefined ? { hasSpiritFruit: opts.hasSpiritFruit } : {}),
    },
    resolvedStageState,
    { targetLevel: rawTarget, nowMs: now },
  );

  if (!readiness.canUpgrade) {
    const failed = readiness.checks.find((c) => !c.met);
    let errCode = 'CITADEL_UPGRADE_REQUIREMENTS_NOT_MET';
    let errMsg = `Chưa đủ điều kiện nâng cấp Thành Chính lên Lv.${rawTarget}.`;
    if (failed?.category === 'stage') {
      errCode = 'STAGE_LOCKED';
      errMsg = `STAGE_LOCKED: Nâng cấp Thành Chính Lv.${rawTarget} yêu cầu Stage ${failed.required} (hiện tại Stage ${failed.current}).`;
    } else if (failed?.category === 'tri_linh') {
      errCode = 'INSUFFICIENT_TRI_LINH';
      errMsg = `INSUFFICIENT_TRI_LINH: Cần ${Number(failed.required).toLocaleString('vi-VN')} TL để nâng Thành Lv.${rawTarget} (hiện có ${Number(failed.current).toLocaleString('vi-VN')} TL).`;
    } else if (failed?.category === 'material') {
      errCode = 'INSUFFICIENT_UPGRADE_MATERIALS';
      errMsg = `INSUFFICIENT_UPGRADE_MATERIALS: Thiếu ${failed.label} để nâng Thành Lv.${rawTarget} (có ${failed.current}/${failed.required}).`;
    } else if (failed?.category === 'facility') {
      errCode = 'MISSING_PREREQUISITE_FACILITY';
      errMsg = `MISSING_PREREQUISITE_FACILITY: Cần xây ít nhất ${failed.required} ${failed.label} trước khi nâng Thành Lv.${rawTarget}.`;
    } else if (failed?.category === 'nutrition') {
      errCode = 'INSUFFICIENT_NUTRITION_RESONANCE';
      errMsg = failed.key === 'nutrition_fruit'
        ? `INSUFFICIENT_NUTRITION_RESONANCE: Thành Lv.${rawTarget} yêu cầu Cộng Hưởng Linh Quả (xây Vườn Rau & Linh Quả hoặc tích trữ Linh Nhân Quả).`
        : `INSUFFICIENT_NUTRITION_RESONANCE: Thành Lv.${rawTarget} yêu cầu ${failed.required} nhóm dinh dưỡng (hiện có ${failed.current}/${failed.required}).`;
    } else if (failed?.category === 'stability') {
      errCode = 'INSUFFICIENT_CITADEL_STABILITY';
      errMsg = `INSUFFICIENT_CITADEL_STABILITY: Thành Lv.${rawTarget} yêu cầu Ổn Định tối thiểu ${failed.required}% (hiện tại ${failed.current}%).`;
    } else if (failed?.category === 'unrest') {
      errCode = 'EXCEEDS_MAX_UNREST';
      errMsg = `EXCEEDS_MAX_UNREST: Thành Lv.${rawTarget} yêu cầu không có Bất An nghiêm trọng (Bất An hiện tại ${failed.current}%, tối đa ${failed.required}%).`;
    }
    const err = new Error(errMsg);
    err.code = errCode;
    err.readiness = readiness;
    throw err;
  }

  const lvMeta = CITADEL_LEVELS[rawTarget];
  const hexes = computeCitadelHexes(citadel.center_q, citadel.center_r, rawTarget);
  const prevMaxHp = Number(citadel.max_hp || 1000);
  const nextMaxHp = Math.max(prevMaxHp, lvMeta.def * 3 + 100);
  const maxHpDelta = Math.max(0, nextMaxHp - prevMaxHp);
  const nextHp = citadel.hp != null
    ? Math.min(nextMaxHp, Math.max(0, Number(citadel.hp) + maxHpDelta))
    : nextMaxHp;

  const weekKey = getVnMondayWeekKey(now);
  let newTriLinh = null;
  let newPvpSpoilsTl = null;

  // Prepare atomic refined-material deduction from citadel.inventory_json
  const prevInv = (citadel.inventory_json && typeof citadel.inventory_json === 'object')
    ? { ...citadel.inventory_json }
    : {};
  const nextInv = { ...prevInv };
  const materialsConsumed = {};
  for (const [itemId, reqQty] of Object.entries(requiredMaterials)) {
    const owned = Math.max(0, Math.floor(Number(nextInv[itemId] || 0)));
    nextInv[itemId] = Math.max(0, owned - reqQty);
    materialsConsumed[itemId] = reqQty;
  }

  if (costTl > 0 && opts.chargeTriLinh !== false) {
    if (isPgTx(tx)) {
      if (playerRow && (playerRow.tri_linh !== undefined || opts.requireTriLinh === true)) {
        const debit = planInternalTriLinhDebit(playerRow, costTl, {
          weekKey,
          reasonLabel: `nâng cấp Thành Chính lên Lv.${rawTarget}`,
        });
        const updP = await tx.query(
          `UPDATE realm.players
           SET pvp_spoils_tl = pvp_spoils_tl - $1,
               tri_linh = tri_linh - $2,
               meta = $3::jsonb,
               updated_at = $4::timestamptz
           WHERE player_id = $5 AND pvp_spoils_tl >= $1 AND tri_linh >= $2
           RETURNING tri_linh, pvp_spoils_tl;`,
          [debit.pvpSpent, debit.pureSpent, JSON.stringify(debit.nextMeta), nowIso, playerRow.player_id],
        );
        if (!updP?.rows?.length) {
          const err = new Error(`INSUFFICIENT_TRI_LINH: Không đủ Tri Linh để nâng cấp Thành Chính lên Lv.${rawTarget}.`);
          err.code = 'INSUFFICIENT_TRI_LINH';
          throw err;
        }
        newTriLinh = Number(updP.rows[0].tri_linh ?? debit.nextPureTl);
        newPvpSpoilsTl = Number(updP.rows[0].pvp_spoils_tl ?? debit.nextPvpTl);
        await tx.query(
          `INSERT INTO realm.economy_ledger (
             ledger_id, season_id, player_id, tx_type, tl_delta, lt_delta, is_pvp_spoils, meta, created_at
           )
           VALUES ($1, $2, $3, 'citadel_upgrade', $4, 0, $5, $6::jsonb, $7::timestamptz);`,
          [
            `cit_upg_${citadel.citadel_id}_lv${rawTarget}_${now}_${crypto.randomUUID().slice(0, 6)}`,
            seasonId,
            playerRow.player_id,
            -costTl,
            debit.pvpSpent > 0 && debit.pureSpent === 0,
            JSON.stringify({
              fromLevel: currentLevel,
              toLevel: rawTarget,
              pvpSpent: debit.pvpSpent,
              pureSpent: debit.pureSpent,
              materialsConsumed,
            }),
            nowIso,
          ],
        );
      }
    } else if (playerRow && (playerRow.tri_linh !== undefined || opts.requireTriLinh === true)) {
      const debit = planInternalTriLinhDebit(playerRow, costTl, {
        weekKey,
        reasonLabel: `nâng cấp Thành Chính lên Lv.${rawTarget}`,
      });
      playerRow.tri_linh = debit.nextPureTl;
      if (playerRow.pvp_spoils_tl !== undefined || debit.pvpSpent > 0) {
        playerRow.pvp_spoils_tl = debit.nextPvpTl;
      }
      playerRow.meta = debit.nextMeta;
      playerRow.updated_at = nowIso;
      newTriLinh = debit.nextPureTl;
      newPvpSpoilsTl = debit.nextPvpTl;
    }
  }

  let updatedRow;
  if (isPgTx(tx)) {
    const updRes = await tx.query(
      `UPDATE realm.citadels
       SET level = $1, def_power = $2, max_hp = $3, hp = $4, inventory_json = $5::jsonb, updated_at = $6::timestamptz
       WHERE citadel_id = $7 AND level < $1
       RETURNING *;`,
      [rawTarget, lvMeta.def, nextMaxHp, nextHp, JSON.stringify(nextInv), nowIso, citadel.citadel_id],
    );
    if (!updRes?.rows?.length) {
      const err = new Error(`CITADEL_CONCURRENT_UPGRADE_CONFLICT: citadel '${citadel.citadel_id}' already at or above Lv.${rawTarget}`);
      err.code = 'CITADEL_CONCURRENT_UPGRADE_CONFLICT';
      throw err;
    }
    updatedRow = updRes.rows[0];
  } else {
    citadel.level = rawTarget;
    citadel.def_power = lvMeta.def;
    citadel.max_hp = nextMaxHp;
    citadel.hp = nextHp;
    citadel.inventory_json = nextInv;
    citadel.hexes = hexes;
    citadel.aura_radius = lvMeta.aura;
    citadel.garrison_cap = lvMeta.garrison;
    citadel.updated_at = nowIso;
    updatedRow = citadel;
  }

  return {
    ...updatedRow,
    ok: true,
    level: rawTarget,
    hexes,
    def_power: lvMeta.def,
    aura_radius: lvMeta.aura,
    garrison_cap: lvMeta.garrison,
    costTl,
    materialsConsumed,
    upgradeCostTl: rawTarget < 8 ? CITADEL_UPGRADE_COSTS[rawTarget + 1] : null,
    ...(newTriLinh !== null ? { newTriLinh, newPvpSpoilsTl } : {}),
    message: `Đã nâng cấp Thành Chính lên Lv.${rawTarget} (${hexes.length} ô lãnh thổ${costTl > 0 ? ` • -${costTl.toLocaleString('vi-VN')} TL` : ''})!`,
  };
}

export function computeFacilityDemolishCostTl(baseCostTl, currentLevel = 1) {
  const base = Math.max(0, Math.floor(Number(baseCostTl || 400)));
  const lv = Math.max(1, Math.min(10, Math.floor(Number(currentLevel || 1))));
  return Math.max(100, Math.round(base * 0.25 * lv));
}

/**
 * Builds, upgrades, or (when `opts.replaceExisting === true`) demolishes & rebuilds
 * one of the 4 facilities (slots 0..3) on an owned Citadel hex.
 */
export async function buildCitadelTileFacility(tx, userId, q, r, facilityType, slotIndex, opts = {}) {
  const buildingId = FACILITY_BUILDING_MAP[facilityType];
  if (!buildingId) {
    const err = new Error(
      `INVALID_FACILITY_TYPE: '${facilityType}' must be one of security | trade | entertainment | production`,
    );
    err.code = 'INVALID_FACILITY_TYPE';
    throw err;
  }

  const isValidSlotType = typeof slotIndex === 'number' || (typeof slotIndex === 'string' && slotIndex.trim() !== '');
  const slot = isValidSlotType ? Number(slotIndex) : NaN;
  if (!Number.isInteger(slot) || slot < 0 || slot > 3) {
    const err = new Error(`INVALID_FACILITY_SLOT_INDEX: slotIndex '${slotIndex}' must be an integer 0..3`);
    err.code = 'INVALID_FACILITY_SLOT_INDEX';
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
  const now = toMs(opts.nowMs, Date.now());
  const nowIso = new Date(now).toISOString();

  const citadel = await resolveCitadelForUser(tx, uid, opts);

  if (!citadel) {
    const err = new Error(`CITADEL_NOT_FOUND: no citadel found for user '${uid}'`);
    err.code = 'CITADEL_NOT_FOUND';
    throw err;
  }

  const buildingMeta = BUILDING_BY_ID[buildingId] || AGRICULTURE_BUILDING_BY_ID[buildingId];
  const hydrated = hydrateCitadelRow(citadel);
  const seasonId = String(hydrated.season_id || opts.seasonId || 'season_1');
  let explicitStage = null;
  if (opts.seasonStage !== undefined && opts.seasonStage !== null) {
    explicitStage = Math.floor(Number(opts.seasonStage));
  } else if (opts.currentStage !== undefined && opts.currentStage !== null) {
    explicitStage = Math.floor(Number(opts.currentStage));
  } else if (opts.seasonStartedAt !== undefined && opts.seasonStartedAt !== null) {
    explicitStage = getSeasonStageState(opts.seasonStartedAt, now).stage;
  } else if (tx?.seasonStage !== undefined && tx?.seasonStage !== null) {
    explicitStage = Math.floor(Number(tx.seasonStage));
  } else if (opts.season || tx?.season) {
    const s = opts.season || tx.season;
    const exp = s.current_stage != null ? Math.floor(Number(s.current_stage)) : 1;
    const elp = s.starts_at != null ? getSeasonStageState(s.starts_at, now).stage : 1;
    explicitStage = Math.max(exp, elp);
  } else if (isPgTx(tx)) {
    let sRes = await tx.query(
      `SELECT current_stage, starts_at FROM realm.seasons WHERE season_id = $1 LIMIT 1;`,
      [seasonId],
    );
    let sRow = sRes?.rows?.[0] || null;
    if (!sRow) {
      sRes = await tx.query(
        `SELECT current_stage, starts_at FROM realm.seasons WHERE status = 'active' ORDER BY starts_at DESC LIMIT 1;`,
      );
      sRow = sRes?.rows?.[0] || null;
    }
    const exp = sRow?.current_stage != null ? Math.floor(Number(sRow.current_stage)) : 1;
    const elp = sRow?.starts_at != null ? getSeasonStageState(sRow.starts_at, now).stage : 1;
    explicitStage = Math.max(exp, elp);
  }

  if (explicitStage !== null && explicitStage < buildingMeta.unlockStage) {
    const err = new Error(
      `FACILITY_STAGE_LOCKED: '${facilityType}' (${buildingId}) unlocks in Stage ${buildingMeta.unlockStage}`,
    );
    err.code = 'FACILITY_STAGE_LOCKED';
    throw err;
  }

  const inFootprint = hydrated.hexes.some((h) => h.q === iq && h.r === ir);
  if (!inFootprint) {
    const err = new Error(
      `TILE_NOT_IN_CITADEL_FOOTPRINT: hex (${iq}, ${ir}) is outside Lv.${hydrated.level} footprint`,
    );
    err.code = 'TILE_NOT_IN_CITADEL_FOOTPRINT';
    throw err;
  }

  const maxLv = buildingMeta.maxLevel || 10;
  const isCore = iq === hydrated.center_q && ir === hydrated.center_r;
  const tileKey = `${hydrated.citadel_id}:${iq}:${ir}:slot${slot}`;

  // Inspect existing slot occupancy BEFORE debiting Tri Linh
  let existingRow = null;
  const mockTargetArr = !isPgTx(tx)
    ? (Array.isArray(tx?.facilities) ? tx.facilities : (Array.isArray(tx?.citadel_tiles) ? tx.citadel_tiles : null))
    : null;
  if (isPgTx(tx)) {
    const exRes = await tx.query(
      `SELECT * FROM realm.citadel_tiles WHERE tile_key = $1 LIMIT 1 FOR UPDATE;`,
      [tileKey],
    );
    existingRow = exRes?.rows?.[0] || null;
  } else if (mockTargetArr) {
    existingRow = mockTargetArr.find((item) => (
      item && (
        item.tile_key === tileKey
        || (Number(item.q) === iq && Number(item.r) === ir && Number(item.slot_index ?? item.slotIndex) === slot)
      )
    )) || null;
  }

  const existingBuildingId = existingRow ? String(existingRow.building_id || existingRow.buildingId || '') : '';
  const existingBuildingLv = existingRow ? Math.max(1, Math.floor(Number(existingRow.building_level ?? existingRow.buildingLevel ?? existingRow.level ?? 1) || 1)) : 0;
  const isDifferentExisting = Boolean(existingBuildingId && existingBuildingId !== buildingId);
  const isSameExisting = Boolean(existingBuildingId && existingBuildingId === buildingId);

  if (isDifferentExisting && opts.replaceExisting !== true) {
    const oldMeta = BUILDING_BY_ID[existingBuildingId] || AGRICULTURE_BUILDING_BY_ID[existingBuildingId] || null;
    const err = new Error(
      `FACILITY_SLOT_OCCUPIED: Ô ${slot + 1} (${iq}, ${ir}) đã có ${oldMeta?.name || existingBuildingId} Lv.${existingBuildingLv}. Chọn Gỡ hoặc Gỡ & Xây Lại để thay thế.`,
    );
    err.code = 'FACILITY_SLOT_OCCUPIED';
    throw err;
  }

  if (isSameExisting && existingBuildingLv >= maxLv) {
    const err = new Error(`BUILDING_MAX_LEVEL_REACHED: ${buildingMeta.name} tại Ô ${slot + 1} đã đạt cấp tối đa Lv.${maxLv}.`);
    err.code = 'BUILDING_MAX_LEVEL_REACHED';
    throw err;
  }
  const buildingLevel = isDifferentExisting
    ? 1
    : (isSameExisting ? Math.min(maxLv, existingBuildingLv + 1) : 1);

  const baseCostTl = Math.max(0, Math.floor(Number(buildingMeta.baseCostTl ?? 400)));
  const buildCostTl = Math.max(0, Math.round(baseCostTl * buildingLevel));
  let demolishCostTl = 0;
  let replacedBuildingId = null;
  let replacedBuildingName = null;
  let replacedBuildingLevel = 0;

  if (isDifferentExisting && opts.replaceExisting === true) {
    const oldMeta = BUILDING_BY_ID[existingBuildingId] || AGRICULTURE_BUILDING_BY_ID[existingBuildingId] || null;
    demolishCostTl = computeFacilityDemolishCostTl(oldMeta?.baseCostTl ?? 400, existingBuildingLv);
    replacedBuildingId = existingBuildingId;
    replacedBuildingName = oldMeta?.name || existingBuildingId;
    replacedBuildingLevel = existingBuildingLv;
  }

  const costTl = buildCostTl + demolishCostTl;
  const weekKey = getVnMondayWeekKey(now);
  let newTriLinh = null;
  let newPvpSpoilsTl = null;
  const ledgerTxType = replacedBuildingId ? 'citadel_facility_rebuild' : 'citadel_facility_build';
  const reasonLabel = replacedBuildingId
    ? `gỡ ${replacedBuildingName} & xây lại ${buildingMeta.name}`
    : isSameExisting
      ? `nâng cấp ${buildingMeta.name} lên Lv.${buildingLevel}`
      : `xây dựng ${buildingMeta.name}`;

  if (costTl > 0 && opts.chargeTriLinh !== false) {
    if (isPgTx(tx)) {
      const pRes = hydrated.player_id
        ? await tx.query(`SELECT * FROM realm.players WHERE player_id = $1 LIMIT 1 FOR UPDATE;`, [String(hydrated.player_id)])
        : await tx.query(`SELECT * FROM realm.players WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`, [seasonId, uid]);
      const playerRow = pRes?.rows?.[0] || null;
      if (!playerRow && opts.requireTriLinh === true) {
        const err = new Error('PLAYER_NOT_FOUND: Không tìm thấy hồ sơ người chơi để xây công trình.');
        err.code = 'PLAYER_NOT_FOUND';
        throw err;
      }
      if (playerRow && (playerRow.tri_linh !== undefined || opts.requireTriLinh === true)) {
        const debit = planInternalTriLinhDebit(playerRow, costTl, {
          weekKey,
          reasonLabel,
        });
        const updP = await tx.query(
          `UPDATE realm.players
           SET pvp_spoils_tl = pvp_spoils_tl - $1,
               tri_linh = tri_linh - $2,
               meta = $3::jsonb,
               updated_at = $4::timestamptz
           WHERE player_id = $5 AND pvp_spoils_tl >= $1 AND tri_linh >= $2
           RETURNING tri_linh, pvp_spoils_tl;`,
          [debit.pvpSpent, debit.pureSpent, JSON.stringify(debit.nextMeta), nowIso, playerRow.player_id],
        );
        if (!updP?.rows?.length) {
          const err = new Error(`INSUFFICIENT_TRI_LINH: Không đủ Tri Linh để ${reasonLabel}.`);
          err.code = 'INSUFFICIENT_TRI_LINH';
          throw err;
        }
        newTriLinh = Number(updP.rows[0].tri_linh ?? debit.nextPureTl);
        newPvpSpoilsTl = Number(updP.rows[0].pvp_spoils_tl ?? debit.nextPvpTl);
        await tx.query(
          `INSERT INTO realm.economy_ledger (
             ledger_id, season_id, player_id, tx_type, tl_delta, lt_delta, is_pvp_spoils, meta, created_at
           )
           VALUES ($1, $2, $3, $4, $5, 0, $6, $7::jsonb, $8::timestamptz);`,
          [
            `fac_${hydrated.citadel_id}_${iq}_${ir}_s${slot}_${now}_${crypto.randomUUID().slice(0, 6)}`,
            seasonId,
            playerRow.player_id,
            ledgerTxType,
            -costTl,
            debit.pvpSpent > 0 && debit.pureSpent === 0,
            JSON.stringify({
              buildingId,
              facilityType,
              q: iq,
              r: ir,
              slotIndex: slot,
              buildingLevel,
              buildCostTl,
              demolishCostTl,
              ...(replacedBuildingId ? { replacedBuildingId, replacedBuildingLevel } : {}),
              pvpSpent: debit.pvpSpent,
              pureSpent: debit.pureSpent,
            }),
            nowIso,
          ],
        );
      }
    } else {
      const playerRow = findMockPlayer(tx, uid);
      if (playerRow && (playerRow.tri_linh !== undefined || opts.requireTriLinh === true)) {
        const debit = planInternalTriLinhDebit(playerRow, costTl, {
          weekKey,
          reasonLabel,
        });
        playerRow.tri_linh = debit.nextPureTl;
        if (playerRow.pvp_spoils_tl !== undefined || debit.pvpSpent > 0) {
          playerRow.pvp_spoils_tl = debit.nextPvpTl;
        }
        playerRow.meta = debit.nextMeta;
        playerRow.updated_at = nowIso;
        newTriLinh = debit.nextPureTl;
        newPvpSpoilsTl = debit.nextPvpTl;
      }
    }
  }

  const actionMsg = replacedBuildingId
    ? `Đã gỡ ${replacedBuildingName} Lv.${replacedBuildingLevel} (-${demolishCostTl.toLocaleString('vi-VN')} TL) & xây lại ${buildingMeta.name} Lv.${buildingLevel} tại Ô ${slot + 1} (${iq}, ${ir}) (-${buildCostTl.toLocaleString('vi-VN')} TL • Tổng -${costTl.toLocaleString('vi-VN')} TL)!`
    : isSameExisting
      ? `Đã nâng cấp ${buildingMeta.name} lên Lv.${buildingLevel} tại Ô ${slot + 1} (${iq}, ${ir})${costTl > 0 ? ` (-${costTl.toLocaleString('vi-VN')} TL)` : ''}!`
      : `Đã xây dựng ${buildingMeta.name} Lv.${buildingLevel} tại Ô ${slot + 1} (${iq}, ${ir})${costTl > 0 ? ` (-${costTl.toLocaleString('vi-VN')} TL)` : ''}!`;

  if (isPgTx(tx)) {
    const res = await tx.query(
      `INSERT INTO realm.citadel_tiles (
         tile_key, season_id, citadel_id, q, r, slot_index, slot_role,
         building_id, building_level, is_core, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::timestamptz)
       ON CONFLICT (tile_key) DO UPDATE SET
         slot_index = EXCLUDED.slot_index,
         slot_role = EXCLUDED.slot_role,
         building_id = EXCLUDED.building_id,
         building_level = EXCLUDED.building_level,
         is_core = EXCLUDED.is_core,
         updated_at = EXCLUDED.updated_at
       RETURNING *;`,
      [tileKey, seasonId, hydrated.citadel_id, iq, ir, slot, facilityType, buildingId, buildingLevel, isCore, nowIso],
    );
    const row = res?.rows?.[0] || {};
    return {
      ...row,
      ok: true,
      tile_key: row.tile_key || tileKey,
      q: iq,
      r: ir,
      slotIndex: slot,
      slot_index: slot,
      slotRole: facilityType,
      slot_role: facilityType,
      buildingId,
      building_id: buildingId,
      buildingName: buildingMeta.name,
      buildingLevel,
      building_level: buildingLevel,
      costTl,
      buildCostTl,
      demolishCostTl,
      ...(replacedBuildingId ? { replacedBuildingId, replacedBuildingName, replacedBuildingLevel } : {}),
      ...(newTriLinh !== null ? { newTriLinh, newPvpSpoilsTl } : {}),
      message: actionMsg,
    };
  }

  const record = {
    ok: true,
    tile_key: tileKey,
    season_id: seasonId,
    citadel_id: hydrated.citadel_id,
    q: iq,
    r: ir,
    slotIndex: slot,
    slot_index: slot,
    slotRole: facilityType,
    slot_role: facilityType,
    buildingId,
    building_id: buildingId,
    buildingName: buildingMeta.name,
    buildingLevel,
    building_level: buildingLevel,
    is_core: isCore,
    costTl,
    buildCostTl,
    demolishCostTl,
    ...(replacedBuildingId ? { replacedBuildingId, replacedBuildingName, replacedBuildingLevel } : {}),
    ...(newTriLinh !== null ? { newTriLinh, newPvpSpoilsTl } : {}),
    message: actionMsg,
    updated_at: nowIso,
  };

  if (mockTargetArr) {
    const idx = mockTargetArr.findIndex((item) => (
      item && (
        item.tile_key === tileKey
        || (Number(item.q) === iq && Number(item.r) === ir && Number(item.slot_index ?? item.slotIndex) === slot)
      )
    ));
    if (idx >= 0) mockTargetArr[idx] = record;
    else mockTargetArr.push(record);
  }

  return record;
}

/**
 * Demolishes an existing facility in one of a Citadel hex's 4 slots (0..3).
 * Charges a non-refundable Tri Linh demolition fee (25% of baseCost * level, min 100 TL).
 */
export async function demolishCitadelTileFacility(tx, userId, q, r, slotIndex, opts = {}) {
  const isValidSlotType = typeof slotIndex === 'number' || (typeof slotIndex === 'string' && slotIndex.trim() !== '');
  const slot = isValidSlotType ? Number(slotIndex) : NaN;
  if (!Number.isInteger(slot) || slot < 0 || slot > 3) {
    const err = new Error(`INVALID_FACILITY_SLOT_INDEX: slotIndex '${slotIndex}' must be an integer 0..3`);
    err.code = 'INVALID_FACILITY_SLOT_INDEX';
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
  const now = toMs(opts.nowMs, Date.now());
  const nowIso = new Date(now).toISOString();

  const citadel = await resolveCitadelForUser(tx, uid, opts, { forUpdate: true });
  if (!citadel) {
    const err = new Error(`CITADEL_NOT_FOUND: no citadel found for user '${uid}'`);
    err.code = 'CITADEL_NOT_FOUND';
    throw err;
  }

  const hydrated = hydrateCitadelRow(citadel);
  const inFootprint = hydrated.hexes.some((h) => h.q === iq && h.r === ir);
  if (!inFootprint) {
    const err = new Error(
      `TILE_NOT_IN_CITADEL_FOOTPRINT: hex (${iq}, ${ir}) is outside Lv.${hydrated.level} footprint`,
    );
    err.code = 'TILE_NOT_IN_CITADEL_FOOTPRINT';
    throw err;
  }

  const seasonId = String(hydrated.season_id || opts.seasonId || 'season_1');
  const tileKey = `${hydrated.citadel_id}:${iq}:${ir}:slot${slot}`;
  const mockTargetArr = !isPgTx(tx)
    ? (Array.isArray(tx?.facilities) ? tx.facilities : (Array.isArray(tx?.citadel_tiles) ? tx.citadel_tiles : null))
    : null;

  let existingRow = null;
  if (isPgTx(tx)) {
    const exRes = await tx.query(
      `SELECT * FROM realm.citadel_tiles WHERE tile_key = $1 LIMIT 1 FOR UPDATE;`,
      [tileKey],
    );
    existingRow = exRes?.rows?.[0] || null;
  } else if (mockTargetArr) {
    existingRow = mockTargetArr.find((item) => (
      item && (
        item.tile_key === tileKey
        || (Number(item.q) === iq && Number(item.r) === ir && Number(item.slot_index ?? item.slotIndex) === slot)
      )
    )) || null;
  }

  if (!existingRow || !(existingRow.building_id || existingRow.buildingId)) {
    const err = new Error(`FACILITY_SLOT_EMPTY: Ô ${slot + 1} tại (${iq}, ${ir}) đang trống, không có công trình để gỡ.`);
    err.code = 'FACILITY_SLOT_EMPTY';
    throw err;
  }

  const oldBuildingId = String(existingRow.building_id || existingRow.buildingId);
  const oldLevel = Math.max(1, Math.floor(Number(existingRow.building_level ?? existingRow.buildingLevel ?? existingRow.level ?? 1) || 1));
  const oldMeta = BUILDING_BY_ID[oldBuildingId] || AGRICULTURE_BUILDING_BY_ID[oldBuildingId] || null;
  const oldName = oldMeta?.name || oldBuildingId;
  const costTl = computeFacilityDemolishCostTl(oldMeta?.baseCostTl ?? 400, oldLevel);
  const weekKey = getVnMondayWeekKey(now);
  let newTriLinh = null;
  let newPvpSpoilsTl = null;

  if (costTl > 0 && opts.chargeTriLinh !== false) {
    if (isPgTx(tx)) {
      const pRes = hydrated.player_id
        ? await tx.query(`SELECT * FROM realm.players WHERE player_id = $1 LIMIT 1 FOR UPDATE;`, [String(hydrated.player_id)])
        : await tx.query(`SELECT * FROM realm.players WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`, [seasonId, uid]);
      const playerRow = pRes?.rows?.[0] || null;
      if (!playerRow && opts.requireTriLinh === true) {
        const err = new Error('PLAYER_NOT_FOUND: Không tìm thấy hồ sơ người chơi để gỡ công trình.');
        err.code = 'PLAYER_NOT_FOUND';
        throw err;
      }
      if (playerRow && (playerRow.tri_linh !== undefined || opts.requireTriLinh === true)) {
        const debit = planInternalTriLinhDebit(playerRow, costTl, {
          weekKey,
          reasonLabel: `gỡ công trình ${oldName}`,
        });
        const updP = await tx.query(
          `UPDATE realm.players
           SET pvp_spoils_tl = pvp_spoils_tl - $1,
               tri_linh = tri_linh - $2,
               meta = $3::jsonb,
               updated_at = $4::timestamptz
           WHERE player_id = $5 AND pvp_spoils_tl >= $1 AND tri_linh >= $2
           RETURNING tri_linh, pvp_spoils_tl;`,
          [debit.pvpSpent, debit.pureSpent, JSON.stringify(debit.nextMeta), nowIso, playerRow.player_id],
        );
        if (!updP?.rows?.length) {
          const err = new Error(`INSUFFICIENT_TRI_LINH: Không đủ Tri Linh để gỡ ${oldName}.`);
          err.code = 'INSUFFICIENT_TRI_LINH';
          throw err;
        }
        newTriLinh = Number(updP.rows[0].tri_linh ?? debit.nextPureTl);
        newPvpSpoilsTl = Number(updP.rows[0].pvp_spoils_tl ?? debit.nextPvpTl);
        await tx.query(
          `INSERT INTO realm.economy_ledger (
             ledger_id, season_id, player_id, tx_type, tl_delta, lt_delta, is_pvp_spoils, meta, created_at
           )
           VALUES ($1, $2, $3, 'citadel_facility_demolish', $4, 0, $5, $6::jsonb, $7::timestamptz);`,
          [
            `fdem_${hydrated.citadel_id}_${iq}_${ir}_s${slot}_${now}_${crypto.randomUUID().slice(0, 6)}`,
            seasonId,
            playerRow.player_id,
            -costTl,
            debit.pvpSpent > 0 && debit.pureSpent === 0,
            JSON.stringify({ removedBuildingId: oldBuildingId, removedBuildingLevel: oldLevel, q: iq, r: ir, slotIndex: slot, pvpSpent: debit.pvpSpent, pureSpent: debit.pureSpent }),
            nowIso,
          ],
        );
      }
    } else {
      const playerRow = findMockPlayer(tx, uid);
      if (playerRow && (playerRow.tri_linh !== undefined || opts.requireTriLinh === true)) {
        const debit = planInternalTriLinhDebit(playerRow, costTl, {
          weekKey,
          reasonLabel: `gỡ công trình ${oldName}`,
        });
        playerRow.tri_linh = debit.nextPureTl;
        if (playerRow.pvp_spoils_tl !== undefined || debit.pvpSpent > 0) {
          playerRow.pvp_spoils_tl = debit.nextPvpTl;
        }
        playerRow.meta = debit.nextMeta;
        playerRow.updated_at = nowIso;
        newTriLinh = debit.nextPureTl;
        newPvpSpoilsTl = debit.nextPvpTl;
      }
    }
  }

  if (isPgTx(tx)) {
    await tx.query(`DELETE FROM realm.citadel_tiles WHERE tile_key = $1;`, [tileKey]);
    // Clean any legacy buildings_json.tiles entry if present
    const bJson = citadel.buildings_json && typeof citadel.buildings_json === 'object'
      ? { ...citadel.buildings_json }
      : null;
    const coordKey = `${iq},${ir}`;
    if (bJson?.tiles && Array.isArray(bJson.tiles[coordKey])) {
      const filtered = bJson.tiles[coordKey].filter((entry) => Number(entry?.slotIndex ?? entry?.slot_index ?? entry?.slot) !== slot);
      const nextTiles = { ...bJson.tiles };
      if (filtered.length > 0) nextTiles[coordKey] = filtered;
      else delete nextTiles[coordKey];
      bJson.tiles = nextTiles;
      await tx.query(
        `UPDATE realm.citadels SET buildings_json = $1::jsonb, updated_at = $2::timestamptz WHERE citadel_id = $3;`,
        [JSON.stringify(bJson), nowIso, hydrated.citadel_id],
      );
    }
  } else if (mockTargetArr) {
    const idx = mockTargetArr.findIndex((item) => (
      item && (
        item.tile_key === tileKey
        || (Number(item.q) === iq && Number(item.r) === ir && Number(item.slot_index ?? item.slotIndex) === slot)
      )
    ));
    if (idx >= 0) mockTargetArr.splice(idx, 1);
  }

  return {
    ok: true,
    tile_key: tileKey,
    q: iq,
    r: ir,
    slotIndex: slot,
    slot_index: slot,
    removedBuildingId: oldBuildingId,
    removedBuildingName: oldName,
    removedBuildingLevel: oldLevel,
    costTl,
    ...(newTriLinh !== null ? { newTriLinh, newPvpSpoilsTl } : {}),
    message: `Đã gỡ ${oldName} Lv.${oldLevel} tại Ô ${slot + 1} (${iq}, ${ir}) (-${costTl.toLocaleString('vi-VN')} TL)!`,
  };
}

/**
 * Computes Civic Unrest (0..100), Stability (100 - unrest), Trade Margin Bonus, and Garrison Morale modifier.
 */
export function settleCivicUnrest(citadelRow, facilities = [], _nowMs = Date.now()) {
  const level = Math.max(1, Math.min(8, Math.floor(Number(citadelRow?.level || 1))));
  const levelPressure = 10 + (level - 1) * 5;

  let secLv = 0;
  let entLv = 0;
  let prodLv = 0;
  let tradeLv = 0;

  for (const f of facilities || []) {
    if (!f) continue;
    const role = f.slotRole || f.slot_role || f.facilityType || BUILDING_TO_FACILITY[f.buildingId || f.building_id];
    const lv = Math.max(0, Math.floor(Number(f.buildingLevel ?? f.building_level ?? f.level ?? 1) || 0));
    if (role === 'security') secLv += lv;
    else if (role === 'entertainment') entLv += lv;
    else if (role === 'production') prodLv += lv;
    else if (role === 'trade') tradeLv += lv;
  }

  const nutritionReduction = Number(
    citadelRow?.nutritionUnrestReduction ?? citadelRow?.nutrition_unrest_reduction ?? 0,
  ) || 0;
  const rawUnrest = levelPressure + prodLv * 2 - secLv * 6 - entLv * 5 - nutritionReduction;
  const unrest = Math.max(0, Math.min(100, Math.round(rawUnrest)));
  const stability = 100 - unrest;
  const tradeMarginBonusPct = Math.min(25, tradeLv * 2.5);
  const hasSecurityChaosPenalty = secLv === 0 || unrest >= 60;
  const penaltyRaw = -Math.min(30, Math.round(unrest * 0.35));
  const garrisonMoraleModPct = hasSecurityChaosPenalty
    ? (penaltyRaw === 0 ? 0 : penaltyRaw)
    : (unrest <= 15 ? 10 : 0);

  return {
    unrest,
    stability,
    tradeMarginBonusPct,
    garrisonMoraleModPct,
    hasSecurityChaosPenalty,
  };
}

/**
 * Evaluates Nutrition Resonance bonuses across 3 food groups + optional Spirit Fruit (Linh Quả).
 */
export function evaluateNutritionResonance(foodGroupsPresent, hasSpiritFruit = false) {
  let groupCount = 0;
  if (typeof foodGroupsPresent === 'number') {
    groupCount = Math.max(0, Math.floor(foodGroupsPresent));
  } else if (typeof foodGroupsPresent === 'string') {
    groupCount = foodGroupsPresent.trim() ? 1 : 0;
  } else if (foodGroupsPresent && typeof foodGroupsPresent[Symbol.iterator] === 'function') {
    const uniq = new Set();
    for (const g of foodGroupsPresent) {
      const clean = String(g ?? '').trim().toLowerCase();
      if (clean) uniq.add(clean);
    }
    groupCount = uniq.size;
  }

  const hasFruit = Boolean(hasSpiritFruit);
  if (groupCount <= 1) {
    return {
      groupCount,
      hasSpiritFruit: hasFruit,
      recoveryBonusPct: 0,
      growthBonusPct: 0,
      moraleBonusPct: 0,
      unrestReductionPct: 0,
    };
  }
  if (groupCount === 2) {
    return {
      groupCount,
      hasSpiritFruit: hasFruit,
      recoveryBonusPct: 10,
      growthBonusPct: 0,
      moraleBonusPct: 5,
      unrestReductionPct: 0,
    };
  }
  if (!hasFruit) {
    return {
      groupCount,
      hasSpiritFruit: false,
      recoveryBonusPct: 10,
      growthBonusPct: 10,
      moraleBonusPct: 8,
      unrestReductionPct: 5,
    };
  }
  return {
    groupCount,
    hasSpiritFruit: true,
    recoveryBonusPct: 10,
    growthBonusPct: 20,
    moraleBonusPct: 10,
    unrestReductionPct: 15,
  };
}

/**
 * Computes additive hourly water supply rate and steadiness:
 * `waterPerHour = naturalTileWaterPerHour + wellBonusPerHour + riverDockBonusPerHour`.
 * Giếng Mạch Ngầm NEVER overwrites natural river/fertile soil water!
 */
export function computeWaterSupplyRate(tile, facilities = []) {
  const water = tile?.water || null;
  const biomeId = Number(tile?.biomeId ?? tile?.biome_id ?? 1);
  const soilScore = Number(tile?.soilScore ?? BIOMES_BY_ID[biomeId]?.soilScore ?? 1);

  let naturalTileWaterPerHour;
  let baseSourceKind;
  let baseLabel;
  let baseSteady;

  if (water === 'river' || water === 'lake') {
    naturalTileWaterPerHour = 120;
    baseSourceKind = water;
    baseLabel = water === 'river' ? 'Sông' : 'Hồ';
    baseSteady = false;
  } else if (water === 'oasis') {
    naturalTileWaterPerHour = 80;
    baseSourceKind = 'oasis';
    baseLabel = 'Ốc Đảo';
    baseSteady = false;
  } else {
    naturalTileWaterPerHour = soilScore >= 4 ? 25 : (soilScore >= 2 ? 12 : 5);
    baseSourceKind = 'ambient';
    baseLabel = 'Mạch Đất';
    baseSteady = true;
  }

  let wellBonusPerHour = 0;
  let riverDockBonusPerHour = 0;
  const isRiverOrLakeBiome = (
    water === 'river'
    || water === 'lake'
    || biomeId === 8
    || biomeId === 9
    || biomeId === 14
    || Boolean(tile?.nearWater)
  );

  for (const f of facilities || []) {
    if (!f) continue;
    const bid = String(f.buildingId || f.building_id || f.facilityId || '');
    const role = String(f.slotRole || f.slot_role || f.facilityType || '');
    const lv = Math.max(0, Math.floor(Number(f.buildingLevel ?? f.building_level ?? f.level ?? 1) || 0));
    if (lv <= 0) continue;
    if (bid === 'bld_13_gieng_nuoc' || bid === 'gieng_nuoc' || role === 'well' || role === 'gieng_nuoc') {
      wellBonusPerHour += 15 + 5 * (lv - 1);
    } else if (bid === 'bld_14_ben_song' || bid === 'ben_song' || role === 'ben_song') {
      if (isRiverOrLakeBiome) {
        riverDockBonusPerHour += 15 * lv;
      }
    }
  }

  const waterPerHour = naturalTileWaterPerHour + wellBonusPerHour + riverDockBonusPerHour;
  const labelParts = [baseLabel];
  if (wellBonusPerHour > 0) labelParts.push('Giếng Ngầm');
  if (riverDockBonusPerHour > 0) labelParts.push('Bến Sông');
  const waterSourceLabel = labelParts.join(' + ');

  const sourceKind = water ? baseSourceKind : (wellBonusPerHour > 0 ? 'well' : 'ambient');
  const steady = wellBonusPerHour > 0 ? true : baseSteady;

  return {
    sourceKind,
    unitsPerHour: waterPerHour,
    waterPerHour,
    naturalTileWaterPerHour,
    wellBonusPerHour,
    riverDockBonusPerHour,
    waterSourceLabel,
    steady,
  };
}
