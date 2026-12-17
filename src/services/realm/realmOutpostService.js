/**
 * src/services/realm/realmOutpostService.js
 * SuMi Ver 3.0 Phase 3.0B (« Tiền Đồn & Đồn Điền Viễn Chinh ») core backend service:
 * - Max Outposts by Main Citadel Level (Lv.1-2: 1, Lv.3-4: 2, Lv.5-6: 3, Lv.7-8: 4)
 * - 3 Specialties (`farm_estate`, `supply_fort`, `mining_camp`) with 4 slots/hex & allowlists
 * - 250x250 core placement allowed outside Imperial Capital (`r > 10`) with `+30%` TL upkeep
 * - Real `found_outpost` march (`>= 10` workers, `1,200 TL + 10 ref_19 + 10 ref_21`) -> spawns on arrival
 * - Lv.1 -> Lv.3 upgrades (`1 -> 3` hexes, `4 -> 12` slots), Ally/Clan resupply,
 *   manual `supply_convoy` / `garrison_transfer`, Stage 2+ `Auto-Convoy` config,
 *   and `40%` material refund + troop evacuation on abandon/dismantle.
 *
 * Rules:
 * - Zero top-level emojiHelper or raw Unicode pictograph emojis.
 * - Strictly isolated `realm.*` schema (LEGACY <-> TUF only; zero Cloud SUPA access).
 */

import crypto from 'node:crypto';
import {
  BIOMES,
  BIOMES_BY_ID,
  BUILDING_BY_ID,
  OUTPOST_CONSTANTS,
  OUTPOST_LEVELS,
  OUTPOST_MAX_BY_CITADEL_LEVEL,
  OUTPOST_SPECIALTIES,
  REFINED_GOOD_BY_ID,
} from '../../data/v28RealmCatalog.js';
import {
  CITADEL_CUBE_OFFSETS,
  computeCitadelHexes,
  cubeToOddR,
  getTile,
  hexDistance,
  isImperialCapitalHex,
  isInsideNoBaseCore,
  oddRToCube,
} from './realmWorldEngine.js';
import {
  computeCargoCompartments,
  makeRealmError,
  resolveFogVisibilityMap,
  resolveWorldContext,
  toEpochMs,
} from './realmLogisticsEngine.js';
import {
  AGRICULTURE_BUILDING_BY_ID,
  getSeasonStageState,
} from './realmCitadelService.js';
import { planInternalTriLinhDebit } from './realmBridgeAndShopService.js';
import { getVnMondayWeekKey } from './realmMineService.js';
import {
  canPlayerAccessOutpostResupply,
  computeMarchSupplyStatus,
  createMarch,
} from './realmMarchService.js';

const OUTPOST_BUILDING_ALIASES = Object.freeze({
  ruong_lua: 'agr_01_ruong_lua',
  agr_01_ruong_lua: 'agr_01_ruong_lua',
  vuon_linh_qua: 'agr_02_vuon_linh_qua',
  agr_02_vuon_linh_qua: 'agr_02_vuon_linh_qua',
  trai_gia_suc: 'agr_03_trai_gia_suc',
  agr_03_trai_gia_suc: 'agr_03_trai_gia_suc',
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
  an_ninh: 'bld_05_an_ninh',
  security: 'bld_05_an_ninh',
  bld_05_an_ninh: 'bld_05_an_ninh',
  thuong_mai: 'bld_06_thuong_mai',
  trade: 'bld_06_thuong_mai',
  bld_06_thuong_mai: 'bld_06_thuong_mai',
  giai_tri: 'bld_07_giai_tri',
  entertainment: 'bld_07_giai_tri',
  bld_07_giai_tri: 'bld_07_giai_tri',
  san_xuat: 'bld_08_san_xuat',
  production: 'bld_08_san_xuat',
  bld_08_san_xuat: 'bld_08_san_xuat',
  cong_me_cung: 'bld_15_cong_me_cung',
  bld_15_cong_me_cung: 'bld_15_cong_me_cung',
  vong_tay_hoi_sinh: 'bld_16_vong_tay_hoi_sinh',
  bld_16_vong_tay_hoi_sinh: 'bld_16_vong_tay_hoi_sinh',
  trai_luyen_binh: 'bld_17_trai_luyen_binh',
  bld_17_trai_luyen_binh: 'bld_17_trai_luyen_binh',
  lo_tinh_luyen: 'bld_18_lo_tinh_luyen',
  bld_18_lo_tinh_luyen: 'bld_18_lo_tinh_luyen',
});

const FORBIDDEN_BUILDING_SET = new Set(OUTPOST_CONSTANTS.FORBIDDEN_BUILDINGS);

function isPgTx(tx) {
  return Boolean(tx && typeof tx.query === 'function');
}

function parseStrictInt(val) {
  if (typeof val === 'number') return Number.isInteger(val) ? val : null;
  if (typeof val === 'string' && val.trim() !== '') {
    const n = Number(val);
    return Number.isInteger(n) ? n : null;
  }
  return null;
}

export function normalizeOutpostBuildingId(raw) {
  const key = String(raw ?? '').trim().toLowerCase();
  if (!key) return null;
  return Object.hasOwn(OUTPOST_BUILDING_ALIASES, key) ? OUTPOST_BUILDING_ALIASES[key] : String(raw).trim();
}

/**
 * Computes the deterministic 1..3 hex footprint for an Outpost at Lv.1..3.
 */
export function computeOutpostHexes(cq, cr, level = 1) {
  const lv = Math.max(1, Math.min(3, Math.floor(Number(level) || 1)));
  const count = OUTPOST_LEVELS[lv]?.hexes || 1;
  const base = oddRToCube(cq, cr);
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const off = CITADEL_CUBE_OFFSETS[i];
    const [q, r] = cubeToOddR(base[0] + off[0], base[2] + off[2]);
    out.push({ q, r });
  }
  return out;
}

/**
 * Returns maximum allowed Outposts for a Main Citadel level (1..8 -> 1..4).
 */
export function getMaxOutpostsForCitadelLevel(citadelLevel = 1) {
  const lv = Math.max(1, Math.min(8, Math.floor(Number(citadelLevel || 1) || 1)));
  return OUTPOST_MAX_BY_CITADEL_LEVEL[lv] ?? 1;
}

/**
 * Computes effective Outpost stats combining level, specialty buffs, facilities, and core surcharge.
 */
export function getOutpostSpecs(specialty, level = 1, facilities = [], opts = {}) {
  const specKey = String(specialty || 'farm_estate').trim();
  const spec = OUTPOST_SPECIALTIES[specKey] || OUTPOST_SPECIALTIES.farm_estate;
  const lv = Math.max(1, Math.min(3, Math.floor(Number(level || 1) || 1)));
  const lvMeta = OUTPOST_LEVELS[lv] || OUTPOST_LEVELS[1];

  let wallLv = 0;
  let hasWatchtower = false;
  for (const f of Array.isArray(facilities) ? facilities : []) {
    if (!f) continue;
    const bid = normalizeOutpostBuildingId(f.building_id ?? f.buildingId ?? f.facilityId);
    const bLv = Math.max(1, Math.floor(Number(f.building_level ?? f.level ?? 1) || 1));
    if (bid === 'bld_09_tuong_thanh') wallLv += bLv;
    if (bid === 'bld_10_thap_trinh_sat') hasWatchtower = true;
  }

  const isInCore = opts.isInCore !== undefined
    ? Boolean(opts.isInCore)
    : (opts.q != null && opts.r != null ? isInsideNoBaseCore(Number(opts.q), Number(opts.r), opts.cfg || {}) : false);

  const garrisonCap = spec.id === 'supply_fort' ? lvMeta.fortGarrisonCap : lvMeta.garrisonCap;
  const rawCap = spec.id === 'mining_camp' ? lvMeta.campRawCap : lvMeta.rawCap;
  const baseDefPower = Math.round(lvMeta.def * Number(spec.wallDefMult || 1));
  const defPower = baseDefPower + wallLv * 12;
  const upkeepTlPerDay = Math.round(
    lvMeta.upkeepTlPerDay * (isInCore ? (1 + OUTPOST_CONSTANTS.CORE_UPKEEP_SURCHARGE_PCT / 100) : 1),
  );

  return {
    specialty: spec.id,
    specialtyName: spec.name,
    codexId: spec.codexId,
    level: lv,
    hexesCount: lvMeta.hexes,
    totalSlots: lvMeta.slots,
    garrisonCap,
    foodCap: lvMeta.foodCap,
    waterCap: lvMeta.waterCap,
    rawCap,
    baseDefPower,
    defPower,
    maxHp: lvMeta.hp,
    isInCore,
    upkeepSurchargePct: isInCore ? OUTPOST_CONSTANTS.CORE_UPKEEP_SURCHARGE_PCT : 0,
    upkeepTlPerDay,
    hasWatchtower,
    visionRadius: hasWatchtower ? spec.watchtowerVisionRadius : spec.visionRadius,
    radarRadius: hasWatchtower ? OUTPOST_CONSTANTS.RADAR_WATCHTOWER_HEXES : OUTPOST_CONSTANTS.RADAR_BASE_HEXES,
    foodWaterYieldMult: spec.foodWaterYieldMult,
    spoilageReductionPct: spec.spoilageReductionPct,
    nightFatiguePct: spec.nightFatiguePct,
    nightCampDefBonusPct: spec.nightCampDefBonusPct,
    mineHarvestRadius: spec.mineHarvestRadius,
    mineHarvestTimeReductionPct: spec.mineHarvestTimeReductionPct,
    allowedBuildings: spec.allowedBuildings,
  };
}

/**
 * Checks whether a building ID or alias is permitted inside an Outpost of the given specialty.
 * Strictly blocks Refinery, Labyrinth, LT Bridge, Elite Academy, Civic Life, and Citadel keeps.
 */
export function isBuildingAllowedInOutpost(specialty, buildingIdOrAlias) {
  const spec = OUTPOST_SPECIALTIES[String(specialty || '').trim()];
  if (!spec) return false;
  const normalized = normalizeOutpostBuildingId(buildingIdOrAlias);
  if (!normalized) return false;
  if (FORBIDDEN_BUILDING_SET.has(normalized)) return false;
  if (/recruit|lt_bridge|bridge|labyrinth|refinery|elite_academy/i.test(normalized)) return false;
  return spec.allowedBuildings.includes(normalized);
}

/**
 * Evaluates Mining Camp `-25%` mine harvest time & local deposit eligibility within `<= 20` hexes.
 */
export function resolveMiningCampHarvestBonus(outpost, mineCoord) {
  if (!outpost || outpost.status !== 'active' || outpost.specialty !== 'mining_camp' || !mineCoord) {
    return { applies: false, timeMultiplier: 1.0, timeReductionPct: 0, depositToOutpostId: null };
  }
  const oq = parseStrictInt(outpost.center_q ?? outpost.q);
  const or = parseStrictInt(outpost.center_r ?? outpost.r);
  const mq = parseStrictInt(mineCoord.q);
  const mr = parseStrictInt(mineCoord.r);
  if (oq === null || or === null || mq === null || mr === null) {
    return { applies: false, timeMultiplier: 1.0, timeReductionPct: 0, depositToOutpostId: null };
  }
  const dist = hexDistance(oq, or, mq, mr);
  if (dist > OUTPOST_CONSTANTS.MINING_CAMP_HARVEST_RADIUS) {
    return { applies: false, timeMultiplier: 1.0, timeReductionPct: 0, depositToOutpostId: null, distHexes: dist };
  }
  const specs = getOutpostSpecs('mining_camp', outpost.level || 1);
  return {
    applies: true,
    timeMultiplier: 1 - (OUTPOST_CONSTANTS.MINING_CAMP_HARVEST_TIME_REDUCTION_PCT / 100),
    timeReductionPct: OUTPOST_CONSTANTS.MINING_CAMP_HARVEST_TIME_REDUCTION_PCT,
    depositToOutpostId: outpost.outpost_id,
    rawWarehouseCap: specs.rawCap,
    distHexes: dist,
  };
}

function collectMockCitadels(tx, opts) {
  const seen = new Set();
  const out = [];
  const pools = [
    ...(opts?.citadel ? [opts.citadel] : []),
    ...(Array.isArray(opts?.existingCitadels) ? opts.existingCitadels : []),
    ...(tx?.citadel ? [tx.citadel] : []),
    ...(Array.isArray(tx?.citadels) ? tx.citadels : []),
    ...(Array.isArray(tx?.existingCitadels) ? tx.existingCitadels : []),
  ];
  for (const c of pools) {
    if (!c) continue;
    const key = c.citadel_id || `${c.center_q},${c.center_r}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
}

function collectMockOutposts(tx, opts) {
  const seen = new Set();
  const out = [];
  const pools = [
    ...(Array.isArray(opts?.existingOutposts) ? opts.existingOutposts : []),
    ...(Array.isArray(tx?.outposts) ? tx.outposts : []),
  ];
  for (const o of pools) {
    if (!o) continue;
    const key = o.outpost_id || `${o.center_q},${o.center_r}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(o);
  }
  return out;
}

/**
 * Validates all Phase 3.0B Forward Outpost placement rules synchronously:
 * - Valid specialty (`farm_estate | supply_fort | mining_camp`)
 * - Bounds & revealed (`fog === 2`)
 * - Non-water, non-mine, outside Imperial Capital (`hexDistance > 10`)
 * - Allowed inside `250x250` central core (`r > 10`) with `+30%` Tri Linh upkeep
 * - Spacing `>= 4` hexes from Citadels, Regional Trade Cities, and other Outposts
 * - Citadel level outpost count cap (`1 -> 4`), including in-flight `found_outpost` marches
 */
export function validateOutpostPlacement(tx, userId, q, r, specialty, opts = {}) {
  const uid = String(userId ?? '').trim();
  const specKey = String(specialty ?? '').trim();
  if (!Object.hasOwn(OUTPOST_SPECIALTIES, specKey)) {
    throw makeRealmError('INVALID_OUTPOST_SPECIALTY', `Chuyên hóa '${specialty}' không hợp lệ (farm_estate | supply_fort | mining_camp).`);
  }

  const iq = parseStrictInt(q);
  const ir = parseStrictInt(r);
  if (iq === null || ir === null) {
    throw makeRealmError('INVALID_COORDINATES', 'Tọa độ Tiền Đồn (q, r) phải là số nguyên hợp lệ.');
  }

  const { gridSize, scale, seasonSeed, cfg } = resolveWorldContext(opts, tx?.season || null);
  if (iq < 0 || iq >= gridSize || ir < 0 || ir >= gridSize) {
    throw makeRealmError('OUTPOST_OUT_OF_BOUNDS', `Tọa độ (${iq}, ${ir}) nằm ngoài bản đồ [0, ${gridSize - 1}].`);
  }

  // Fog of war check: must be revealed (fog === 2)
  let resolvedFog = opts.fog !== undefined ? Number(opts.fog) : (opts.fogLevel !== undefined ? Number(opts.fogLevel) : null);
  if (resolvedFog === null && opts.viewerState) {
    const vis = resolveFogVisibilityMap(opts.viewerState, [{ q: iq, r: ir }], opts);
    resolvedFog = Number(vis?.[0]?.layer ?? 0);
  }
  if (opts.requireRevealed !== false && resolvedFog !== 2) {
    throw makeRealmError('OUTPOST_TILE_NOT_REVEALED', `Ô (${iq}, ${ir}) chưa mở tầm nhìn rõ (fog === 2), không thể lập Tiền Đồn.`);
  }

  // Imperial Capital radius guard: strictly > 10 from capital center (450, 450)
  const capQ = cfg.CAPITAL_Q ?? Math.floor(gridSize / 2);
  const capR = cfg.CAPITAL_R ?? Math.floor(gridSize / 2);
  const capDist = hexDistance(iq, ir, capQ, capR);
  if (isImperialCapitalHex(iq, ir, cfg) || capDist <= OUTPOST_CONSTANTS.MIN_CAPITAL_CENTER_DISTANCE) {
    throw makeRealmError(
      'OUTPOST_TOO_CLOSE_TO_CAPITAL',
      `Tiền Đồn phải cách tâm Vạn Giới Thiên Đô > ${OUTPOST_CONSTANTS.MIN_CAPITAL_CENTER_DISTANCE} ô (hiện cách ${capDist} ô).`,
    );
  }

  // Terrain check: non-water, non-mine
  const tile = typeof opts.tileResolver === 'function'
    ? opts.tileResolver(iq, ir)
    : getTile(iq, ir, seasonSeed, cfg);
  if (tile?.water) {
    throw makeRealmError('OUTPOST_WATER_HEX_FORBIDDEN', `Không thể lập Tiền Đồn trên ô nước (${tile.water}).`);
  }
  if (tile?.hasMine) {
    throw makeRealmError('OUTPOST_MINE_HEX_FORBIDDEN', `Không thể lập Tiền Đồn đè lên ô Mỏ Tài Nguyên (${iq}, ${ir}).`);
  }

  // Spacing >= 4 from Regional Trade Cities (Biomes 1..20)
  for (let bId = 1; bId <= 20; bId += 1) {
    const b = BIOMES[bId];
    if (!b) continue;
    const cx = Math.round(b.cx * scale);
    const cy = Math.round(b.cy * scale);
    if (hexDistance(iq, ir, cx, cy) < OUTPOST_CONSTANTS.MIN_SPACING_HEXES) {
      throw makeRealmError(
        'OUTPOST_TOO_CLOSE_TO_TRADE_CITY',
        `Tiền Đồn phải cách Thành Thương ${b.city} tối thiểu ${OUTPOST_CONSTANTS.MIN_SPACING_HEXES} ô.`,
      );
    }
  }

  // Spacing >= 4 from all existing Citadels
  const allCitadels = collectMockCitadels(tx, opts);
  for (const c of allCitadels) {
    const cq = parseStrictInt(c.center_q ?? c.q);
    const cr = parseStrictInt(c.center_r ?? c.r);
    if (cq === null || cr === null) continue;
    if (hexDistance(iq, ir, cq, cr) < OUTPOST_CONSTANTS.MIN_SPACING_HEXES) {
      throw makeRealmError(
        'OUTPOST_TOO_CLOSE_TO_CITADEL',
        `Tiền Đồn phải cách Thành Chính tối thiểu ${OUTPOST_CONSTANTS.MIN_SPACING_HEXES} ô.`,
      );
    }
    const citHexes = computeCitadelHexes(cq, cr, Number(c.level || 1));
    if (citHexes.some((h) => hexDistance(iq, ir, h.q, h.r) < OUTPOST_CONSTANTS.MIN_SPACING_HEXES)) {
      throw makeRealmError(
        'OUTPOST_TOO_CLOSE_TO_CITADEL',
        `Tiền Đồn phải cách vành ngoài Thành Chính tối thiểu ${OUTPOST_CONSTANTS.MIN_SPACING_HEXES} ô.`,
      );
    }
  }

  // Spacing >= 4 from all existing Outposts (full Lv.1..3 footprints!)
  const allOutposts = collectMockOutposts(tx, opts);
  for (const o of allOutposts) {
    if (!o || o.outpost_id === opts.ignoreOutpostId) continue;
    const oq = parseStrictInt(o.center_q ?? o.q);
    const or = parseStrictInt(o.center_r ?? o.r);
    if (oq === null || or === null) continue;
    const opHexes = computeOutpostHexes(oq, or, Number(o.level || 1));
    if (opHexes.some((oh) => hexDistance(iq, ir, oh.q, oh.r) < OUTPOST_CONSTANTS.MIN_SPACING_HEXES)) {
      throw makeRealmError(
        'OUTPOST_TOO_CLOSE_TO_OUTPOST',
        `Tiền Đồn phải cách Tiền Đồn khác tối thiểu ${OUTPOST_CONSTANTS.MIN_SPACING_HEXES} ô.`,
      );
    }
  }

  // Outpost cap by Main Citadel Level (includes player's existing active/decaying outposts + in-flight found_outpost marches)
  const ownerCitadel = opts.citadel || allCitadels.find((c) => String(c.user_id) === uid) || null;
  if (ownerCitadel && opts.skipCapCheck !== true) {
    const maxOutposts = getMaxOutpostsForCitadelLevel(ownerCitadel.level || 1);
    const ownedCount = allOutposts.filter(
      (o) => String(o.user_id) === uid && o.status !== 'ruined',
    ).length;
    const rawMarches = Array.isArray(opts.inFlightFoundMarches)
      ? opts.inFlightFoundMarches
      : (Array.isArray(tx?.marches) ? tx.marches : []);
    const inFlightCount = rawMarches.filter(
      (m) => m
        && m.mission_type === 'found_outpost'
        && m.status === 'marching'
        && (String(m.player_id || '').endsWith(`:${uid}`) || String(m.user_id || '') === uid || String(m.citadel_id || '') === String(ownerCitadel.citadel_id || '')),
    ).length;
    if (ownedCount + inFlightCount >= maxOutposts) {
      throw makeRealmError(
        'OUTPOST_CAP_REACHED',
        `Thành Chính Lv.${ownerCitadel.level || 1} chỉ được sở hữu tối đa ${maxOutposts} Tiền Đồn (hiện có ${ownedCount} + ${inFlightCount} đoàn đang lập trại).`,
      );
    }
  }

  const isInCore = isInsideNoBaseCore(iq, ir, cfg);
  const specs = getOutpostSpecs(specKey, 1, [], { isInCore, cfg });

  return {
    valid: true,
    q: iq,
    r: ir,
    biomeId: Number(tile?.biomeId ?? 1),
    specialty: specKey,
    isInCore,
    upkeepSurchargePct: specs.upkeepSurchargePct,
    upkeepTlPerDay: specs.upkeepTlPerDay,
    specs,
  };
}

async function resolvePlayerAndCitadel(tx, uid, seasonId, { forUpdate = false } = {}) {
  if (isPgTx(tx)) {
    const lock = forUpdate ? ' FOR UPDATE' : '';
    const [pRes, cRes] = await Promise.all([
      tx.query(`SELECT * FROM realm.players WHERE season_id = $1 AND user_id = $2 LIMIT 1${lock};`, [seasonId, uid]),
      tx.query(`SELECT * FROM realm.citadels WHERE season_id = $1 AND user_id = $2 ORDER BY placed_at ASC LIMIT 1${lock};`, [seasonId, uid]),
    ]);
    return { player: pRes?.rows?.[0] || null, citadel: cRes?.rows?.[0] || null };
  }
  const player = (tx?.player && String(tx.player.user_id) === uid)
    ? tx.player
    : (Array.isArray(tx?.players) ? tx.players.find((p) => p && String(p.user_id) === uid) : null);
  const citadel = (tx?.citadel && String(tx.citadel.user_id) === uid)
    ? tx.citadel
    : (Array.isArray(tx?.citadels) ? tx.citadels.find((c) => c && String(c.user_id) === uid) : null)
      || (Array.isArray(tx?.existingCitadels) ? tx.existingCitadels.find((c) => c && String(c.user_id) === uid) : null);
  return { player, citadel };
}

function normalizeUnitsInput(rawUnits) {
  if (Array.isArray(rawUnits)) {
    return rawUnits
      .filter((u) => u && typeof u === 'object')
      .map((u) => ({
        unitType: String(u.unitType ?? u.unit_type ?? u.type ?? '').trim(),
        count: Math.max(0, Math.floor(Number(u.count ?? u.qty ?? 0) || 0)),
      }))
      .filter((u) => u.unitType && u.count > 0);
  }
  if (rawUnits && typeof rawUnits === 'object') {
    return Object.entries(rawUnits)
      .map(([unitType, count]) => ({ unitType, count: Math.max(0, Math.floor(Number(count) || 0)) }))
      .filter((u) => u.count > 0);
  }
  return [];
}

function aggregateUnitList(unitList = []) {
  const out = {};
  for (const u of unitList) {
    if (!u?.unitType) continue;
    const cnt = Math.max(0, Math.floor(Number(u.count || 0)));
    if (cnt > 0) out[u.unitType] = (out[u.unitType] || 0) + cnt;
  }
  return out;
}

function extractUnitCountsFromMarch(marchRow) {
  const out = {};
  const uj = marchRow?.units_json;
  if (!uj || typeof uj !== 'object') return out;
  if (Array.isArray(uj.stacks)) {
    for (const st of uj.stacks) {
      const ut = String(st?.unitType || st?.unit_type || '').trim();
      const cnt = Math.max(0, Math.floor(Number(st?.count || 0)));
      if (ut && cnt > 0) out[ut] = (out[ut] || 0) + cnt;
    }
  } else if (uj.units && typeof uj.units === 'object') {
    for (const [ut, rawCnt] of Object.entries(uj.units)) {
      const cnt = Math.max(0, Math.floor(Number(rawCnt || 0)));
      if (ut && cnt > 0) out[ut] = (out[ut] || 0) + cnt;
    }
  }
  return out;
}

function computeBusyUnitsNotDeducted(activeMarches = []) {
  const busy = {};
  for (const m of activeMarches || []) {
    if (!m) continue;
    if (m.cargo_json?.unitsDeductedFromSource || m.from_outpost_id) continue;
    const uMap = extractUnitCountsFromMarch(m);
    for (const [ut, cnt] of Object.entries(uMap)) {
      busy[ut] = (busy[ut] || 0) + cnt;
    }
  }
  return busy;
}

/**
 * Enforces `garrisonCap` when stationing troops into an Outpost; excess troops are returned in `overflow`.
 */
export function allocateUnitsIntoOutpostWithCap(curGarrison = {}, incomingMap = {}, garrisonCap = 100) {
  const nextGarrison = {};
  let curTotal = 0;
  for (const [ut, rawCnt] of Object.entries(curGarrison && typeof curGarrison === 'object' ? curGarrison : {})) {
    const n = Math.max(0, Math.floor(Number(rawCnt || 0)));
    if (ut && n > 0) {
      nextGarrison[ut] = n;
      curTotal += n;
    }
  }
  const stationed = {};
  const overflow = {};
  let room = Math.max(0, Math.floor(Number(garrisonCap || 0)) - curTotal);
  for (const [ut, rawCnt] of Object.entries(incomingMap && typeof incomingMap === 'object' ? incomingMap : {})) {
    const n = Math.max(0, Math.floor(Number(rawCnt || 0)));
    if (!ut || n <= 0) continue;
    const accept = Math.min(room, n);
    const excess = n - accept;
    if (accept > 0) {
      nextGarrison[ut] = (nextGarrison[ut] || 0) + accept;
      stationed[ut] = accept;
      room -= accept;
    }
    if (excess > 0) {
      overflow[ut] = excess;
    }
  }
  return { nextGarrison, stationed, overflow };
}

/**
 * Enforces `rawCap` on all `raw_*` items deposited into an Outpost warehouse; excess items are returned in `overflow`.
 */
export function allocateRawItemsIntoOutpostWithCap(curInv = {}, incomingItems = {}, rawCap = 300) {
  const nextInv = {};
  let curRawTotal = 0;
  for (const [k, rawQty] of Object.entries(curInv && typeof curInv === 'object' ? curInv : {})) {
    const n = Math.max(0, Math.floor(Number(rawQty || 0)));
    if (n <= 0) continue;
    nextInv[k] = n;
    if (k.startsWith('raw_')) curRawTotal += n;
  }
  const deposited = {};
  const overflow = {};
  let rawRoom = Math.max(0, Math.floor(Number(rawCap || 0)) - curRawTotal);
  for (const [k, rawQty] of Object.entries(incomingItems && typeof incomingItems === 'object' ? incomingItems : {})) {
    const n = Math.max(0, Math.floor(Number(rawQty || 0)));
    if (!k || n <= 0) continue;
    if (k.startsWith('raw_')) {
      const accept = Math.min(rawRoom, n);
      const excess = n - accept;
      if (accept > 0) {
        nextInv[k] = (nextInv[k] || 0) + accept;
        deposited[k] = accept;
        rawRoom -= accept;
      }
      if (excess > 0) overflow[k] = excess;
    } else {
      nextInv[k] = (nextInv[k] || 0) + n;
      deposited[k] = n;
    }
  }
  return { nextInv, deposited, overflow };
}

/**
 * Credits units atomically into Main Citadel `realm.army_units` (PG or mock tx).
 */
export async function creditCitadelUnits(tx, citadel, playerId, seasonId, unitMap = {}, nowIso = new Date().toISOString()) {
  if (!citadel || !unitMap || typeof unitMap !== 'object') return;
  const entries = Object.entries(unitMap)
    .map(([ut, cnt]) => [String(ut || '').trim(), Math.max(0, Math.floor(Number(cnt || 0)))])
    .filter(([ut, cnt]) => ut && cnt > 0);
  if (entries.length === 0) return;

  if (isPgTx(tx)) {
    const pid = String(playerId || citadel.player_id || `${seasonId}:${citadel.user_id || ''}`);
    for (const [ut, cnt] of entries) {
      await tx.query(
        `INSERT INTO realm.army_units (
           unit_stack_id, season_id, player_id, citadel_id, unit_type, count, wounded, train_level, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, 0, 0, $7::timestamptz)
         ON CONFLICT (citadel_id, unit_type)
         DO UPDATE SET count = realm.army_units.count + EXCLUDED.count, updated_at = EXCLUDED.updated_at;`,
        [`stack_${citadel.citadel_id}_${ut}`, seasonId, pid, citadel.citadel_id, ut, cnt, nowIso],
      );
    }
  } else if (Array.isArray(tx?.armyUnits)) {
    for (const [ut, cnt] of entries) {
      const existing = tx.armyUnits.find(
        (a) => a && String(a.citadel_id) === String(citadel.citadel_id) && String(a.unit_type) === ut,
      );
      if (existing) existing.count = Math.max(0, Math.floor(Number(existing.count || 0))) + cnt;
      else tx.armyUnits.push({ citadel_id: citadel.citadel_id, unit_type: ut, count: cnt, wounded: 0 });
    }
  }
}

async function validateAndDeductCitadelUnits(tx, citadel, player, seasonId, unitList, nowIso) {
  const needed = aggregateUnitList(unitList);
  const neededEntries = Object.entries(needed);
  if (neededEntries.length === 0) return false;

  if (isPgTx(tx)) {
    const [aRes, mRes] = await Promise.all([
      tx.query(`SELECT unit_type, count FROM realm.army_units WHERE citadel_id = $1 FOR UPDATE;`, [citadel.citadel_id]),
      tx.query(
        `SELECT units_json, cargo_json, from_outpost_id
         FROM realm.marches
         WHERE season_id = $1 AND player_id = $2 AND status IN ('marching', 'returning', 'retreating', 'camping');`,
        [seasonId, player.player_id],
      ),
    ]);
    const owned = {};
    for (const r of (aRes?.rows || [])) owned[r.unit_type] = Math.max(0, Math.floor(Number(r.count || 0)));
    const busy = computeBusyUnitsNotDeducted(mRes?.rows || []);
    for (const [ut, reqCnt] of neededEntries) {
      const free = Math.max(0, (owned[ut] || 0) - (busy[ut] || 0));
      if (reqCnt > free) {
        throw makeRealmError(
          'INSUFFICIENT_FREE_UNITS',
          `Không đủ binh lực rảnh tại Thành Chính: cần ${reqCnt} ${ut}, hiện có ${free}.`,
        );
      }
    }
    for (const [ut, reqCnt] of neededEntries) {
      await tx.query(
        `UPDATE realm.army_units
         SET count = GREATEST(0, count - $1), updated_at = $2::timestamptz
         WHERE citadel_id = $3 AND unit_type = $4;`,
        [reqCnt, nowIso, citadel.citadel_id, ut],
      );
    }
    return true;
  }

  if (Array.isArray(tx?.armyUnits)) {
    const owned = {};
    for (const row of tx.armyUnits) {
      if (!row || (row.citadel_id != null && String(row.citadel_id) !== String(citadel.citadel_id))) continue;
      owned[row.unit_type] = (owned[row.unit_type] || 0) + Math.max(0, Math.floor(Number(row.count || 0)));
    }
    const activeMarches = Array.isArray(tx?.marches)
      ? tx.marches.filter((m) => m && ['marching', 'returning', 'retreating', 'camping'].includes(m.status))
      : [];
    const busy = computeBusyUnitsNotDeducted(activeMarches);
    for (const [ut, reqCnt] of neededEntries) {
      const free = Math.max(0, (owned[ut] || 0) - (busy[ut] || 0));
      if (reqCnt > free) {
        throw makeRealmError(
          'INSUFFICIENT_FREE_UNITS',
          `Không đủ binh lực rảnh tại Thành Chính: cần ${reqCnt} ${ut}, hiện có ${free}.`,
        );
      }
    }
    for (const [ut, reqCnt] of neededEntries) {
      const row = tx.armyUnits.find(
        (a) => a && (a.citadel_id == null || String(a.citadel_id) === String(citadel.citadel_id)) && String(a.unit_type) === ut,
      );
      if (row) row.count = Math.max(0, Math.floor(Number(row.count || 0)) - reqCnt);
    }
    return true;
  }
  return false;
}

export async function validateAndDeductOutpostGarrison(tx, outpost, unitList, nowIso) {
  const needed = aggregateUnitList(unitList);
  const neededEntries = Object.entries(needed);
  if (neededEntries.length === 0) return false;

  const gar = { ...(outpost.garrison_json && typeof outpost.garrison_json === 'object' ? outpost.garrison_json : {}) };
  for (const [ut, reqCnt] of neededEntries) {
    const have = Math.max(0, Math.floor(Number(gar[ut] || 0)));
    if (reqCnt > have) {
      throw makeRealmError(
        'INSUFFICIENT_OUTPOST_GARRISON',
        `Tiền Đồn ${outpost.name || outpost.outpost_id} chỉ còn ${have} ${ut} đồn trú (yêu cầu ${reqCnt}).`,
      );
    }
  }
  for (const [ut, reqCnt] of neededEntries) {
    const nextCnt = Math.max(0, Math.floor(Number(gar[ut] || 0)) - reqCnt);
    if (nextCnt > 0) gar[ut] = nextCnt;
    else delete gar[ut];
  }
  if (isPgTx(tx)) {
    await tx.query(
      `UPDATE realm.outposts SET garrison_json = $1::jsonb, updated_at = $2::timestamptz WHERE outpost_id = $3;`,
      [JSON.stringify(gar), nowIso, outpost.outpost_id],
    );
  }
  outpost.garrison_json = gar;
  return true;
}

function interpolateMarchCoordForVision(m, nowMs) {
  const fromQ = Math.trunc(Number(m.from_q ?? m.cur_q ?? 0));
  const fromR = Math.trunc(Number(m.from_r ?? m.cur_r ?? 0));
  const toQ = Math.trunc(Number(m.to_q ?? fromQ));
  const toR = Math.trunc(Number(m.to_r ?? fromR));
  const sMs = m.started_at ? Date.parse(m.started_at) : 0;
  const eMs = m.eta_at ? Date.parse(m.eta_at) : 0;
  if (!Number.isFinite(sMs) || !Number.isFinite(eMs) || eMs <= sMs) return { q: toQ, r: toR };
  const p = Math.max(0, Math.min(1, (nowMs - sMs) / (eMs - sMs)));
  return { q: Math.round(fromQ + (toQ - fromQ) * p), r: Math.round(fromR + (toR - fromR) * p) };
}

async function resolveCurrentStageForOutpost(tx, seasonId, now, opts = {}) {
  if (opts.seasonStage != null && Number.isFinite(Number(opts.seasonStage))) {
    return Math.max(1, Math.floor(Number(opts.seasonStage)));
  }
  let seasonRow = opts.seasonRow || opts.season || tx?.season || null;
  if (!seasonRow && isPgTx(tx)) {
    const sRes = await tx.query(`SELECT * FROM realm.seasons WHERE season_id = $1 LIMIT 1;`, [seasonId]);
    seasonRow = sRes?.rows?.[0] || null;
  }
  const autoStage = seasonRow?.starts_at ? getSeasonStageState(seasonRow.starts_at, now).stage : 1;
  return Math.max(Number(seasonRow?.current_stage || 1), autoStage);
}

async function validateOutpostVehiclesAndStage(tx, citadel, player, seasonId, params, now, opts = {}) {
  const useLinhChu = Boolean(params.useLinhChu);
  const reqWagons = useLinhChu
    ? 0
    : Math.max(0, Math.min(3, Math.floor(Number(params.wagonsCount ?? params.cartsCount ?? 0) || 0)));
  if (!useLinhChu && reqWagons === 0) {
    return { useLinhChu: false, wagonsCount: 0 };
  }

  if (useLinhChu) {
    const currentStage = await resolveCurrentStageForOutpost(tx, seasonId, now, {
      seasonStage: params.seasonStage,
      seasonRow: opts.seasonRow,
      season: params.season,
    });
    if (currentStage < 2) {
      throw makeRealmError('STAGE_LOCKED', 'Linh Chu Đường Thủy mở khóa ở Stage 2.');
    }
  }

  let activeMarches = Array.isArray(opts.activeMarches) ? opts.activeMarches : null;
  if (!activeMarches) {
    if (isPgTx(tx)) {
      const mRes = await tx.query(
        `SELECT carts_count, cargo_json
         FROM realm.marches
         WHERE season_id = $1 AND player_id = $2 AND status IN ('marching', 'returning', 'retreating', 'camping');`,
        [seasonId, player.player_id],
      );
      activeMarches = mRes?.rows || [];
    } else {
      activeMarches = Array.isArray(tx?.marches)
        ? tx.marches.filter(
            (m) => m
              && ['marching', 'returning', 'retreating', 'camping'].includes(m.status)
              && (!m.player_id || !player?.player_id || String(m.player_id) === String(player.player_id)),
          )
        : [];
    }
  }

  let busyWagons = 0;
  let busyBoats = 0;
  for (const m of activeMarches) {
    if (!m) continue;
    if (m.status && !['marching', 'returning', 'retreating', 'camping'].includes(m.status)) continue;
    if (m.player_id && player?.player_id && String(m.player_id) !== String(player.player_id)) continue;
    busyWagons += Math.max(0, Math.floor(Number(m.carts_count || 0)));
    if (m.cargo_json?.useLinhChu) busyBoats += 1;
  }

  const citInv = citadel?.inventory_json && typeof citadel.inventory_json === 'object' ? citadel.inventory_json : {};
  if (useLinhChu) {
    const freeBoats = Math.max(0, Math.floor(Number(citInv.boat || 0)) - busyBoats);
    if (freeBoats <= 0) {
      throw makeRealmError('INSUFFICIENT_FREE_UNITS', 'Không có Linh Chu đang rảnh tại bến.');
    }
    return { useLinhChu: true, wagonsCount: 0 };
  }

  const freeWagons = Math.max(0, Math.floor(Number(citInv.wagon || 0)) - busyWagons);
  if (reqWagons > freeWagons) {
    throw makeRealmError('INSUFFICIENT_FREE_UNITS', `Chỉ còn ${freeWagons} Xe Thồ đang rảnh tại Thành.`);
  }
  return { useLinhChu: false, wagonsCount: reqWagons };
}

function planDepartureSuppliesFromStock(availFood, availWater, totalUnits, explicitCargo = null) {
  const units = Math.max(0, Math.floor(Number(totalUnits || 0)));
  const foodCap = units;
  const waterCap = Number((units * 0.1).toFixed(2));
  const curFood = Math.max(0, Math.floor(Number(availFood ?? 0)));
  const curWater = Math.max(0, Math.floor(Number(availWater ?? 0)));
  if (units <= 0) {
    return { carriedFoodTons: 0, carriedWaterTons: 0, deductFood: 0, deductWater: 0 };
  }
  const reqFood = explicitCargo?.foodTons !== undefined && explicitCargo?.foodTons !== null && Number.isFinite(Number(explicitCargo.foodTons))
    ? Math.max(0, Math.min(foodCap, Number(explicitCargo.foodTons)))
    : Math.min(foodCap, curFood);
  const reqWater = explicitCargo?.waterTons !== undefined && explicitCargo?.waterTons !== null && Number.isFinite(Number(explicitCargo.waterTons))
    ? Math.max(0, Math.min(waterCap, Number(explicitCargo.waterTons)))
    : Math.min(waterCap, curWater);
  const loadedFood = Math.min(curFood, Math.max(0, reqFood));
  const loadedWater = Math.min(curWater, Math.max(0, reqWater));
  const deductFood = Math.min(curFood, Math.floor(loadedFood));
  const deductWater = Math.min(curWater, Math.floor(loadedWater));
  return {
    carriedFoodTons: Number(loadedFood.toFixed(2)),
    carriedWaterTons: Number(loadedWater.toFixed(2)),
    deductFood,
    deductWater,
  };
}

function computeRemainingCarriedSuppliesOnArrival(marchRow, now, opts = {}) {
  const cargo = marchRow?.cargo_json && typeof marchRow.cargo_json === 'object' ? marchRow.cargo_json : {};
  const hasStartFood = cargo.foodTonsStart !== undefined && cargo.foodTonsStart !== null && Number.isFinite(Number(cargo.foodTonsStart));
  const hasStartWater = cargo.waterTonsStart !== undefined && cargo.waterTonsStart !== null && Number.isFinite(Number(cargo.waterTonsStart));
  const startFoodFloor = hasStartFood ? Math.max(0, Math.floor(Number(cargo.foodTonsStart))) : 0;
  const startWaterFloor = hasStartWater ? Math.max(0, Math.floor(Number(cargo.waterTonsStart))) : 0;
  if (startFoodFloor <= 0 && startWaterFloor <= 0) {
    return { food: 0, water: 0 };
  }
  const sup = computeMarchSupplyStatus(marchRow, now, opts);
  const food = startFoodFloor > 0
    ? Math.min(startFoodFloor, Math.max(0, Math.floor(Number(sup.foodTonsLeft || 0))))
    : 0;
  const water = startWaterFloor > 0
    ? Math.min(startWaterFloor, Math.max(0, Math.floor(Number(sup.waterTonsLeft || 0))))
    : 0;
  return { food, water };
}

/**
 * Dispatches a real `found_outpost` march carrying `>= 10` Workers + `1,200 TL + 10 ref_19 + 10 ref_21`.
 * Outpost spawns ONLY upon arrival (`completeFoundOutpostOnArrival`).
 */
export async function dispatchFoundOutpostMarch(tx, userId, params = {}, nowMs = Date.now()) {
  const uid = String(userId ?? '').trim();
  const now = toEpochMs(nowMs, Date.now());
  const nowIso = new Date(now).toISOString();
  const seasonId = String(params.seasonId || tx?.season?.season_id || 'season_1');
  const weekKey = getVnMondayWeekKey(now);

  const { player, citadel } = await resolvePlayerAndCitadel(tx, uid, seasonId, { forUpdate: true });
  if (!player || !citadel) {
    throw makeRealmError('CITADEL_NOT_FOUND', 'Bạn cần đặt Thành Chính trước khi cử Đoàn Khai Hoang lập Tiền Đồn.');
  }

  let existingCitadels = [];
  let existingOutposts = [];
  let inFlightFoundMarches = [];
  let allOutpostTiles = [];
  let activePlayerMarches = [];
  let citWatchtowers = [];
  let seasonRow = params.season || tx?.season || null;
  if (isPgTx(tx)) {
    const [sRes, allCitRes, allOpRes, flRes, opTilesRes, citWtRes] = await Promise.all([
      seasonRow ? Promise.resolve({ rows: [seasonRow] }) : tx.query(`SELECT * FROM realm.seasons WHERE season_id = $1 LIMIT 1;`, [seasonId]),
      tx.query(`SELECT citadel_id, user_id, center_q, center_r, level FROM realm.citadels WHERE season_id = $1;`, [seasonId]),
      tx.query(`SELECT outpost_id, user_id, center_q, center_r, level, specialty, status FROM realm.outposts WHERE season_id = $1;`, [seasonId]),
      tx.query(
        `SELECT march_id, player_id, citadel_id, mission_type, status, from_q, from_r, to_q, to_r, cur_q, cur_r, started_at, eta_at, has_scout, has_mage, units_json, carts_count, cargo_json
         FROM realm.marches
         WHERE season_id = $1 AND player_id = $2 AND status IN ('marching', 'returning', 'retreating', 'camping');`,
        [seasonId, player.player_id],
      ),
      tx.query(`SELECT outpost_id, building_id, building_level FROM realm.outpost_tiles WHERE season_id = $1;`, [seasonId]),
      tx.query(`SELECT q, r, building_id FROM realm.citadel_tiles WHERE citadel_id = $1 AND building_id = 'bld_10_thap_trinh_sat';`, [citadel.citadel_id]),
    ]);
    seasonRow = sRes?.rows?.[0] || seasonRow;
    existingCitadels = allCitRes?.rows || [];
    existingOutposts = allOpRes?.rows || [];
    activePlayerMarches = flRes?.rows || [];
    inFlightFoundMarches = activePlayerMarches.filter((m) => m.mission_type === 'found_outpost' && m.status === 'marching');
    allOutpostTiles = opTilesRes?.rows || [];
    citWatchtowers = (citWtRes?.rows || []).map((w) => ({ q: Number(w.q), r: Number(w.r), visionRadius: 10 }));
  } else {
    existingCitadels = collectMockCitadels(tx, params);
    existingOutposts = collectMockOutposts(tx, params);
    activePlayerMarches = Array.isArray(tx?.marches) ? tx.marches : [];
    inFlightFoundMarches = activePlayerMarches;
    allOutpostTiles = Array.isArray(tx?.outpostTiles) ? tx.outpostTiles : [];
  }

  const targetQ = params.q ?? params.targetQ ?? params.target?.q;
  const targetR = params.r ?? params.targetR ?? params.target?.r;
  const specialty = String(params.specialty || 'farm_estate').trim();

  // Compute authoritative server Fog-of-War on PG (NEVER trust client params.fog on PG!)
  let resolvedFog = isPgTx(tx) ? undefined : (params.fog ?? params.fogLevel);
  if (resolvedFog === undefined && params.requireRevealed !== false) {
    const tilesByOpId = new Map();
    for (const ot of allOutpostTiles) {
      if (!ot?.outpost_id) continue;
      const k = String(ot.outpost_id);
      if (!tilesByOpId.has(k)) tilesByOpId.set(k, []);
      tilesByOpId.get(k).push(ot);
    }
    const myOutposts = existingOutposts
      .filter((o) => String(o.user_id) === uid && o.status !== 'ruined')
      .map((o) => ({
        ...o,
        facilities: tilesByOpId.get(String(o.outpost_id)) || (Array.isArray(o.facilities) ? o.facilities : []),
      }));
    const mobileVis = activePlayerMarches
      .filter((m) => m && ['marching', 'returning', 'retreating', 'camping'].includes(m.status))
      .map((m) => {
        const pos = interpolateMarchCoordForVision(m, now);
        const uMap = extractUnitCountsFromMarch(m);
        return {
          q: pos.q,
          r: pos.r,
          hasScout: Boolean(m.has_scout || (uMap.scout || 0) > 0 || m.mission_type === 'scout'),
          hasMage: Boolean(m.has_mage || (uMap.mage || 0) > 0),
        };
      });
    const corridors = Array.isArray(player?.meta?.explored_corridors) ? player.meta.explored_corridors : [];
    const vis = resolveFogVisibilityMap(
      {
        citadels: [citadel],
        outposts: myOutposts,
        watchtowers: citWatchtowers,
        marches: mobileVis,
        exploredCorridors: corridors,
      },
      [{ q: Number(targetQ), r: Number(targetR) }],
      { season: seasonRow, nowMs: now, isNight: false },
    );
    resolvedFog = Number(vis?.[0]?.layer ?? 0);
  }

  const placement = validateOutpostPlacement(tx, uid, targetQ, targetR, specialty, {
    ...params,
    season: seasonRow,
    citadel,
    existingCitadels,
    existingOutposts,
    inFlightFoundMarches,
    fog: resolvedFog,
  });

  // Validate >= 10 Workers
  const unitList = normalizeUnitsInput(params.units);
  const workerCount = unitList
    .filter((u) => u.unitType === 'worker')
    .reduce((sum, u) => sum + u.count, 0);
  if (workerCount < OUTPOST_CONSTANTS.MIN_FOUNDING_WORKERS) {
    throw makeRealmError(
      'OUTPOST_MIN_WORKERS_REQUIRED',
      `Đoàn Lập Tiền Đồn cần tối thiểu ${OUTPOST_CONSTANTS.MIN_FOUNDING_WORKERS} Dân Công (hiện chọn ${workerCount}).`,
    );
  }

  // Validate materials (10 ref_19 + 10 ref_21) + 1,200 TL BEFORE any mutation
  const inv = { ...(citadel.inventory_json && typeof citadel.inventory_json === 'object' ? citadel.inventory_json : {}) };
  for (const [matId, reqQty] of Object.entries(OUTPOST_CONSTANTS.FOUNDING_MATERIALS)) {
    const owned = Math.max(0, Math.floor(Number(inv[matId] || 0)));
    if (owned < reqQty) {
      const matName = REFINED_GOOD_BY_ID[matId]?.name || matId;
      throw makeRealmError(
        'INSUFFICIENT_OUTPOST_MATERIALS',
        `Thiếu vật liệu lập Tiền Đồn: cần ${reqQty} ${matName}, kho Thành Chính đang có ${owned}.`,
      );
    }
  }

  // Validate vehicles (owned free wagon / boat + Stage 2 for Linh Chu) BEFORE mutating any resources
  const vehicles = await validateOutpostVehiclesAndStage(tx, citadel, player, seasonId, params, now, {
    seasonRow,
    activeMarches: activePlayerMarches,
  });

  const debit = planInternalTriLinhDebit(player, OUTPOST_CONSTANTS.FOUNDING_COST_TL, {
    weekKey,
    reasonLabel: 'lập Tiền Đồn Viễn Chinh',
  });

  // Validate & deduct free troops atomically from Main Citadel BEFORE mutating resources/march (Finding #2)
  const unitsDeducted = await validateAndDeductCitadelUnits(tx, citadel, player, seasonId, unitList, nowIso);

  // Plan & deduct real departure food/water supplies from Main Citadel (never mint free supplies!)
  const totalDispatchUnits = unitList.reduce((sum, u) => sum + u.count, 0);
  const depSupplies = planDepartureSuppliesFromStock(
    citadel.food_stock,
    citadel.water_stock,
    totalDispatchUnits,
    params.cargo,
  );

  // Deduct materials & Tri Linh atomically
  for (const [matId, reqQty] of Object.entries(OUTPOST_CONSTANTS.FOUNDING_MATERIALS)) {
    inv[matId] = Math.max(0, Math.floor(Number(inv[matId] || 0))) - reqQty;
  }

  if (isPgTx(tx)) {
    await tx.query(
      `UPDATE realm.players
       SET pvp_spoils_tl = pvp_spoils_tl - $1,
           tri_linh = tri_linh - $2,
           meta = $3::jsonb,
           updated_at = $4::timestamptz
       WHERE player_id = $5 AND pvp_spoils_tl >= $1 AND tri_linh >= $2;`,
      [debit.pvpSpent, debit.pureSpent, JSON.stringify(debit.nextMeta), nowIso, player.player_id],
    );
    await tx.query(
      `UPDATE realm.citadels SET inventory_json = $1::jsonb, updated_at = $2::timestamptz WHERE citadel_id = $3;`,
      [JSON.stringify(inv), nowIso, citadel.citadel_id],
    );
    if (depSupplies.deductFood > 0 || depSupplies.deductWater > 0) {
      await tx.query(
        `UPDATE realm.citadels
         SET food_stock = GREATEST(0, food_stock - $1),
             water_stock = GREATEST(0, water_stock - $2),
             updated_at = $3::timestamptz
         WHERE citadel_id = $4;`,
        [depSupplies.deductFood, depSupplies.deductWater, nowIso, citadel.citadel_id],
      );
    }
    await tx.query(
      `INSERT INTO realm.economy_ledger (ledger_id, season_id, player_id, tx_type, tl_delta, lt_delta, is_pvp_spoils, meta, created_at)
       VALUES ($1, $2, $3, 'outpost_founding', $4, 0, $5, $6::jsonb, $7::timestamptz);`,
      [
        `opf_${crypto.randomUUID()}`,
        seasonId,
        player.player_id,
        -OUTPOST_CONSTANTS.FOUNDING_COST_TL,
        debit.pvpSpent > 0 && debit.pureSpent === 0,
        JSON.stringify({ specialty, q: placement.q, r: placement.r, isInCore: placement.isInCore }),
        nowIso,
      ],
    );
  } else {
    player.pvp_spoils_tl = debit.nextPvpTl;
    player.tri_linh = debit.nextPureTl;
    player.meta = debit.nextMeta;
    citadel.inventory_json = inv;
    citadel.food_stock = Math.max(0, Math.floor(Number(citadel.food_stock || 0)) - depSupplies.deductFood);
    citadel.water_stock = Math.max(0, Math.floor(Number(citadel.water_stock || 0)) - depSupplies.deductWater);
  }

  const outpostName = String(params.name || OUTPOST_SPECIALTIES[specialty].name).trim().slice(0, 48);
  const marchId = String(params.marchId || `m_found_${seasonId}_${uid}_${now}_${crypto.randomUUID().slice(0, 6)}`);
  const originQ = Math.trunc(Number(citadel.center_q));
  const originR = Math.trunc(Number(citadel.center_r));

  const created = await createMarch(tx, uid, {
    seasonId,
    season: seasonRow,
    citadelId: citadel.citadel_id,
    playerId: player.player_id,
    marchId,
    missionType: 'found_outpost',
    path: [{ q: originQ, r: originR }, { q: placement.q, r: placement.r }],
    units: unitList,
    wagonsCount: vehicles.wagonsCount,
    hasBridge: params.hasBridge !== false,
    useLinhChu: vehicles.useLinhChu,
    carriedFoodTons: depSupplies.carriedFoodTons,
    carriedWaterTons: depSupplies.carriedWaterTons,
    commanderCap: params.commanderCap ?? 800,
    tileResolver: params.tileResolver,
    extraCargoMeta: {
      unitsDeductedFromSource: unitsDeducted,
      foundOutpost: {
        name: outpostName,
        specialty,
        targetQ: placement.q,
        targetR: placement.r,
        biomeId: placement.biomeId,
        isInCore: placement.isInCore,
        upkeepTlPerDay: placement.upkeepTlPerDay,
        foundingCostTl: OUTPOST_CONSTANTS.FOUNDING_COST_TL,
        pvpSpent: debit.pvpSpent,
        pureSpent: debit.pureSpent,
        materialsSpent: { ...OUTPOST_CONSTANTS.FOUNDING_MATERIALS },
        keepWorkersAtOutpost: params.keepWorkersAtOutpost !== false,
      },
    },
  }, now);

  return {
    ok: true,
    spawned: false,
    march: created.march,
    etaAt: created.march.eta_at,
    etaMinutes: created.etaMinutes,
    isInCore: placement.isInCore,
    upkeepTlPerDay: placement.upkeepTlPerDay,
    costTl: OUTPOST_CONSTANTS.FOUNDING_COST_TL,
    materialsDeducted: { ...OUTPOST_CONSTANTS.FOUNDING_MATERIALS },
    message: `Đã cử Đoàn Khai Hoang (${workerCount} Dân Công) hành quân tới (${placement.q}, ${placement.r}) lập ${OUTPOST_SPECIALTIES[specialty].name}!`,
  };
}

/**
 * Spawns the Lv.1 Outpost when a `found_outpost` march arrives at its destination hex.
 */
export async function completeFoundOutpostOnArrival(tx, marchRow, nowMs = Date.now(), opts = {}) {
  const now = toEpochMs(nowMs, Date.now());
  const nowIso = new Date(now).toISOString();
  const cargo = marchRow?.cargo_json && typeof marchRow.cargo_json === 'object' ? marchRow.cargo_json : {};
  const meta = cargo.foundOutpost;
  if (!meta) {
    throw makeRealmError('INVALID_FOUND_OUTPOST_MARCH', 'March does not carry foundOutpost metadata');
  }

  const seasonId = String(marchRow.season_id || 'season_1');
  const playerId = String(marchRow.player_id || '');
  const uid = String(opts.userId || (playerId.includes(':') ? playerId.split(':')[1] : playerId));
  const specialty = Object.hasOwn(OUTPOST_SPECIALTIES, meta.specialty) ? meta.specialty : 'farm_estate';
  const targetQ = Math.trunc(Number(meta.targetQ ?? marchRow.to_q));
  const targetR = Math.trunc(Number(meta.targetR ?? marchRow.to_r));

  // Guard against arrival race collision (same hex OR spacing < MIN_SPACING_HEXES against ALL active outposts & citadels in the season)
  const minSpacing = OUTPOST_CONSTANTS.MIN_SPACING_HEXES;
  let collidedOutpost = null;
  let collisionReason = 'OUTPOST_TILE_OCCUPIED_ON_ARRIVAL';
  let seasonOutposts = [];
  let seasonCitadels = [];
  if (isPgTx(tx)) {
    const [opRes, citRes] = await Promise.all([
      tx.query(
        `SELECT outpost_id, center_q, center_r, level, status
         FROM realm.outposts
         WHERE season_id = $1;`,
        [seasonId],
      ),
      tx.query(
        `SELECT citadel_id, center_q, center_r, level
         FROM realm.citadels
         WHERE season_id = $1;`,
        [seasonId],
      ),
    ]);
    seasonOutposts = opRes?.rows || [];
    seasonCitadels = citRes?.rows || [];
  } else {
    seasonOutposts = collectMockOutposts(tx, opts);
    seasonCitadels = collectMockCitadels(tx, opts);
  }

  for (const o of seasonOutposts) {
    if (!o) continue;
    const oq = parseStrictInt(o.center_q ?? o.q);
    const or = parseStrictInt(o.center_r ?? o.r);
    if (oq === null || or === null) continue;
    const opHexes = computeOutpostHexes(oq, or, Number(o.level || 1));
    if (o.status === 'ruined') {
      if (opHexes.some((oh) => oh.q === targetQ && oh.r === targetR)) {
        collidedOutpost = o;
        collisionReason = 'OUTPOST_TILE_OCCUPIED_ON_ARRIVAL';
        break;
      }
      continue;
    }
    if (opHexes.some((oh) => hexDistance(targetQ, targetR, oh.q, oh.r) < minSpacing)) {
      collidedOutpost = o;
      collisionReason = (oq === targetQ && or === targetR)
        ? 'OUTPOST_TILE_OCCUPIED_ON_ARRIVAL'
        : 'OUTPOST_TOO_CLOSE_TO_OUTPOST_ON_ARRIVAL';
      break;
    }
  }
  if (!collidedOutpost) {
    for (const c of seasonCitadels) {
      if (!c) continue;
      const cq = parseStrictInt(c.center_q ?? c.q);
      const cr = parseStrictInt(c.center_r ?? c.r);
      if (cq === null || cr === null) continue;
      const citHexes = computeCitadelHexes(cq, cr, Number(c.level || 1));
      if (
        hexDistance(targetQ, targetR, cq, cr) < minSpacing
        || citHexes.some((ch) => hexDistance(targetQ, targetR, ch.q, ch.r) < minSpacing)
      ) {
        collidedOutpost = c;
        collisionReason = 'OUTPOST_TOO_CLOSE_TO_CITADEL_ON_ARRIVAL';
        break;
      }
    }
  }

  const remCarried = computeRemainingCarriedSuppliesOnArrival(marchRow, now, opts);

  if (collidedOutpost) {
    const refundTl = Math.max(0, Math.floor(Number(meta.foundingCostTl ?? OUTPOST_CONSTANTS.FOUNDING_COST_TL)));
    const hasBucketBreakdown = meta.pvpSpent != null || meta.pureSpent != null;
    const refundPvpTl = hasBucketBreakdown
      ? Math.max(0, Math.min(refundTl, Math.floor(Number(meta.pvpSpent || 0))))
      : 0;
    const refundPureTl = hasBucketBreakdown
      ? Math.max(0, Math.floor(Number(meta.pureSpent ?? Math.max(0, refundTl - refundPvpTl))))
      : refundTl;
    const refundMats = meta.materialsSpent && typeof meta.materialsSpent === 'object'
      ? meta.materialsSpent
      : OUTPOST_CONSTANTS.FOUNDING_MATERIALS;
    const marchUnits = extractUnitCountsFromMarch(marchRow);
    const { player, citadel } = await resolvePlayerAndCitadel(tx, uid, seasonId, { forUpdate: true });
    if (isPgTx(tx)) {
      if (player && (refundPvpTl > 0 || refundPureTl > 0)) {
        await tx.query(
          `UPDATE realm.players
           SET pvp_spoils_tl = pvp_spoils_tl + $1,
               tri_linh = tri_linh + $2,
               updated_at = $3::timestamptz
           WHERE player_id = $4;`,
          [refundPvpTl, refundPureTl, nowIso, player.player_id],
        );
      }
      if (citadel) {
        const nextInv = { ...(citadel.inventory_json && typeof citadel.inventory_json === 'object' ? citadel.inventory_json : {}) };
        for (const [k, qAdd] of Object.entries(refundMats)) {
          nextInv[k] = Math.max(0, Math.floor(Number(nextInv[k] || 0))) + Math.max(0, Math.floor(Number(qAdd || 0)));
        }
        await tx.query(
          `UPDATE realm.citadels SET inventory_json = $1::jsonb, updated_at = $2::timestamptz WHERE citadel_id = $3;`,
          [JSON.stringify(nextInv), nowIso, citadel.citadel_id],
        );
        if (remCarried.food > 0 || remCarried.water > 0) {
          await tx.query(
            `UPDATE realm.citadels
             SET food_stock = LEAST(50000, food_stock + $1),
                 water_stock = LEAST(50000, water_stock + $2),
                 updated_at = $3::timestamptz
             WHERE citadel_id = $4;`,
            [remCarried.food, remCarried.water, nowIso, citadel.citadel_id],
          );
        }
        if (cargo.unitsDeductedFromSource && Object.keys(marchUnits).length > 0) {
          await creditCitadelUnits(tx, citadel, playerId, seasonId, marchUnits, nowIso);
        }
      }
      if (marchRow.march_id) {
        await tx.query(
          `UPDATE realm.marches SET status = 'arrived', updated_at = $1::timestamptz WHERE march_id = $2;`,
          [nowIso, marchRow.march_id],
        );
      }
    } else {
      if (player) {
        if (refundPvpTl > 0) player.pvp_spoils_tl = Math.max(0, Math.floor(Number(player.pvp_spoils_tl || 0))) + refundPvpTl;
        if (refundPureTl > 0) player.tri_linh = Math.max(0, Math.floor(Number(player.tri_linh || 0))) + refundPureTl;
      }
      if (citadel) {
        citadel.inventory_json = { ...(citadel.inventory_json || {}) };
        for (const [k, qAdd] of Object.entries(refundMats)) {
          citadel.inventory_json[k] = Math.max(0, Math.floor(Number(citadel.inventory_json[k] || 0))) + Math.max(0, Math.floor(Number(qAdd || 0)));
        }
        if (remCarried.food > 0) citadel.food_stock = Math.min(50000, Math.max(0, Math.floor(Number(citadel.food_stock || 0))) + remCarried.food);
        if (remCarried.water > 0) citadel.water_stock = Math.min(50000, Math.max(0, Math.floor(Number(citadel.water_stock || 0))) + remCarried.water);
        if (cargo.unitsDeductedFromSource && Object.keys(marchUnits).length > 0) {
          await creditCitadelUnits(tx, citadel, playerId, seasonId, marchUnits, nowIso);
        }
      }
      if (marchRow) marchRow.status = 'arrived';
    }
    return {
      ok: false,
      spawned: false,
      collision: true,
      refunded: true,
      refundedTl: refundPvpTl + refundPureTl,
      refundedPvpTl: refundPvpTl,
      refundedPureTl: refundPureTl,
      refundedMaterials: { ...refundMats },
      refundedFood: remCarried.food,
      refundedWater: remCarried.water,
      refundedUnits: cargo.unitsDeductedFromSource ? { ...marchUnits } : {},
      reason: collisionReason,
    };
  }

  const specs = getOutpostSpecs(specialty, 1, [], { isInCore: Boolean(meta.isInCore), q: targetQ, r: targetR });

  const incomingUnits = extractUnitCountsFromMarch(marchRow);
  const allocation = meta.keepWorkersAtOutpost !== false
    ? allocateUnitsIntoOutpostWithCap({}, incomingUnits, specs.garrisonCap)
    : { nextGarrison: {}, stationed: {}, overflow: incomingUnits };
  const garrisonMap = allocation.nextGarrison;
  const overflowUnits = allocation.overflow;

  const outpostId = String(opts.outpostId || `op_${seasonId}_${uid}_${targetQ}_${targetR}_${now}`);
  const outpostRow = {
    outpost_id: outpostId,
    season_id: seasonId,
    player_id: playerId,
    user_id: uid,
    name: String(meta.name || specs.specialtyName).slice(0, 48),
    specialty,
    center_q: targetQ,
    center_r: targetR,
    biome_id: Number(meta.biomeId ?? 1),
    level: 1,
    hp: specs.maxHp,
    max_hp: specs.maxHp,
    def_power: specs.defPower,
    food_stock: Math.min(specs.foodCap, remCarried.food),
    water_stock: Math.min(specs.waterCap, remCarried.water),
    inventory_json: {},
    garrison_json: garrisonMap,
    auto_convoy_json: { enabled: false, intervalHours: 6, safetyFloorPct: OUTPOST_CONSTANTS.AUTO_CONVOY_SAFETY_FLOOR_PCT },
    status: 'active',
    last_upkeep_at: nowIso,
    ruined_at: null,
    meta: {
      is_in_core: specs.isInCore,
      upkeep_tl_per_day: specs.upkeepTlPerDay,
      last_accrual_at: nowIso,
    },
    created_at: nowIso,
    updated_at: nowIso,
  };

  let savedOutpost = outpostRow;
  if (isPgTx(tx)) {
    const insRes = await tx.query(
      `INSERT INTO realm.outposts (
         outpost_id, season_id, player_id, user_id, name, specialty,
         center_q, center_r, biome_id, level, hp, max_hp, def_power,
         food_stock, water_stock, inventory_json, garrison_json, auto_convoy_json,
         status, last_upkeep_at, meta, created_at, updated_at
       )
       VALUES (
         $1, $2, $3, $4, $5, $6,
         $7, $8, $9, 1, $10, $11, $12,
         $13, $14, $15::jsonb, $16::jsonb, $17::jsonb,
         'active', $18::timestamptz, $19::jsonb, $18::timestamptz, $18::timestamptz
       )
       RETURNING *;`,
      [
        outpostRow.outpost_id,
        outpostRow.season_id,
        outpostRow.player_id,
        outpostRow.user_id,
        outpostRow.name,
        outpostRow.specialty,
        outpostRow.center_q,
        outpostRow.center_r,
        outpostRow.biome_id,
        outpostRow.hp,
        outpostRow.max_hp,
        outpostRow.def_power,
        outpostRow.food_stock,
        outpostRow.water_stock,
        JSON.stringify(outpostRow.inventory_json),
        JSON.stringify(outpostRow.garrison_json),
        JSON.stringify(outpostRow.auto_convoy_json),
        nowIso,
        JSON.stringify(outpostRow.meta),
      ],
    );
    savedOutpost = insRes?.rows?.[0] || outpostRow;

    // Conserve troops: only deduct from army_units on arrival if NOT already deducted at dispatch,
    // and return any garrisonCap overflow (or unkept workers) safely back to Main Citadel!
    if (!cargo.unitsDeductedFromSource && marchRow.citadel_id && Object.keys(garrisonMap).length > 0) {
      for (const [ut, cnt] of Object.entries(garrisonMap)) {
        await tx.query(
          `UPDATE realm.army_units
           SET count = GREATEST(0, count - $1), updated_at = $2::timestamptz
           WHERE citadel_id = $3 AND unit_type = $4;`,
          [cnt, nowIso, marchRow.citadel_id, ut],
        );
      }
    } else if (cargo.unitsDeductedFromSource && Object.keys(overflowUnits).length > 0) {
      const { citadel: ownerCit } = await resolvePlayerAndCitadel(tx, uid, seasonId);
      if (ownerCit) {
        await creditCitadelUnits(tx, ownerCit, playerId, seasonId, overflowUnits, nowIso);
      }
    }
    if (marchRow.march_id) {
      await tx.query(
        `UPDATE realm.marches
         SET status = 'arrived', cur_q = $1, cur_r = $2, to_outpost_id = $3, updated_at = $4::timestamptz
         WHERE march_id = $5;`,
        [targetQ, targetR, savedOutpost.outpost_id, nowIso, marchRow.march_id],
      );
    }
  } else {
    if (Array.isArray(tx?.outposts)) tx.outposts.push(savedOutpost);
    if (cargo.unitsDeductedFromSource && Object.keys(overflowUnits).length > 0) {
      const { citadel: ownerCit } = await resolvePlayerAndCitadel(tx, uid, seasonId);
      if (ownerCit) {
        await creditCitadelUnits(tx, ownerCit, playerId, seasonId, overflowUnits, nowIso);
      }
    }
    if (marchRow) {
      marchRow.status = 'arrived';
      marchRow.cur_q = targetQ;
      marchRow.cur_r = targetR;
      marchRow.to_outpost_id = savedOutpost.outpost_id;
      marchRow.updated_at = nowIso;
    }
  }

  return {
    ok: true,
    spawned: true,
    outpost: savedOutpost,
    hexes: computeOutpostHexes(targetQ, targetR, 1),
    specs,
  };
}

async function resolveOutpostForOwner(tx, uid, outpostId, { forUpdate = false } = {}) {
  const oid = String(outpostId ?? '').trim();
  if (!oid) throw makeRealmError('OUTPOST_NOT_FOUND', 'Thiếu mã Tiền Đồn (outpostId).');
  if (isPgTx(tx)) {
    const lock = forUpdate ? ' FOR UPDATE' : '';
    const res = await tx.query(
      `SELECT * FROM realm.outposts WHERE outpost_id = $1 AND user_id = $2 LIMIT 1${lock};`,
      [oid, uid],
    );
    const row = res?.rows?.[0] || null;
    if (!row) throw makeRealmError('OUTPOST_NOT_FOUND', `Không tìm thấy Tiền Đồn '${oid}'.`);
    return row;
  }
  const list = Array.isArray(tx?.outposts) ? tx.outposts : [];
  const row = list.find((o) => o && String(o.outpost_id) === oid && String(o.user_id) === uid) || null;
  if (!row) throw makeRealmError('OUTPOST_NOT_FOUND', `Không tìm thấy Tiền Đồn '${oid}'.`);
  return row;
}

/**
 * Upgrades an active Outpost from Lv.1 -> Lv.2 (Stage 2) or Lv.2 -> Lv.3 (Stage 3).
 * Deducts Tri Linh and required refined materials atomically from outpost + main Citadel stock.
 */
export async function upgradeOutpost(tx, userId, outpostId, opts = {}) {
  const uid = String(userId ?? '').trim();
  const now = toEpochMs(opts.nowMs, Date.now());
  const nowIso = new Date(now).toISOString();
  const weekKey = getVnMondayWeekKey(now);

  const outpost = await resolveOutpostForOwner(tx, uid, outpostId, { forUpdate: true });
  if (outpost.status !== 'active') {
    throw makeRealmError('OUTPOST_NOT_ACTIVE', 'Chỉ Tiền Đồn đang hoạt động mới có thể nâng cấp.');
  }

  const curLv = Math.max(1, Math.min(3, Math.floor(Number(outpost.level || 1))));
  if (curLv >= 3) {
    throw makeRealmError('OUTPOST_MAX_LEVEL_REACHED', 'Tiền Đồn đã đạt cấp tối đa Lv.3 (3 ô / 12 slot).');
  }
  const targetLv = curLv + 1;
  const lvReq = OUTPOST_LEVELS[targetLv];
  const seasonId = String(outpost.season_id || opts.seasonId || 'season_1');

  let currentStage = opts.seasonStage != null ? Math.floor(Number(opts.seasonStage)) : null;
  if (currentStage === null) {
    let seasonRow = opts.season || tx?.season || null;
    if (!seasonRow && isPgTx(tx)) {
      const sRes = await tx.query(`SELECT * FROM realm.seasons WHERE season_id = $1 LIMIT 1;`, [seasonId]);
      seasonRow = sRes?.rows?.[0] || null;
    }
    const autoStage = seasonRow?.starts_at ? getSeasonStageState(seasonRow.starts_at, now).stage : 1;
    currentStage = Math.max(Number(seasonRow?.current_stage || 1), autoStage);
  }
  if (currentStage < lvReq.minStage) {
    throw makeRealmError(
      'STAGE_LOCKED',
      `Nâng Tiền Đồn lên Lv.${targetLv} mở khóa tại Stage ${lvReq.minStage} (hiện tại Stage ${currentStage}).`,
    );
  }

  // Validate new footprint hexes are on land, non-mine, outside Imperial Capital (r > 10),
  // and do NOT overlap Regional Trade Cities, Citadels, or other Outposts (Finding #11)
  const { gridSize, scale, seasonSeed, cfg } = resolveWorldContext(opts, tx?.season || null);
  const capQ = cfg.CAPITAL_Q ?? Math.floor(gridSize / 2);
  const capR = cfg.CAPITAL_R ?? Math.floor(gridSize / 2);
  let otherCitadelsForUpgrade = [];
  let otherOutpostsForUpgrade = [];
  if (isPgTx(tx)) {
    const [cAllRes, oAllRes] = await Promise.all([
      tx.query(`SELECT citadel_id, center_q, center_r, level FROM realm.citadels WHERE season_id = $1;`, [seasonId]),
      tx.query(`SELECT outpost_id, center_q, center_r, level FROM realm.outposts WHERE season_id = $1 AND outpost_id <> $2;`, [seasonId, outpost.outpost_id]),
    ]);
    otherCitadelsForUpgrade = cAllRes?.rows || [];
    otherOutpostsForUpgrade = oAllRes?.rows || [];
  } else {
    otherCitadelsForUpgrade = collectMockCitadels(tx, opts);
    otherOutpostsForUpgrade = collectMockOutposts(tx, opts).filter((o) => o && String(o.outpost_id) !== String(outpost.outpost_id));
  }

  const nextHexes = computeOutpostHexes(Number(outpost.center_q), Number(outpost.center_r), targetLv);
  for (const h of nextHexes) {
    if (h.q < 0 || h.q >= gridSize || h.r < 0 || h.r >= gridSize) {
      throw makeRealmError('OUTPOST_OUT_OF_BOUNDS', `Ô mở rộng (${h.q}, ${h.r}) vượt biên bản đồ.`);
    }
    const capDist = hexDistance(h.q, h.r, capQ, capR);
    if (isImperialCapitalHex(h.q, h.r, cfg) || capDist <= OUTPOST_CONSTANTS.MIN_CAPITAL_CENTER_DISTANCE) {
      throw makeRealmError('OUTPOST_TOO_CLOSE_TO_CAPITAL', `Ô mở rộng (${h.q}, ${h.r}) cách tâm Đế Đô <= ${OUTPOST_CONSTANTS.MIN_CAPITAL_CENTER_DISTANCE} ô.`);
    }
    const tile = typeof opts.tileResolver === 'function' ? opts.tileResolver(h.q, h.r) : getTile(h.q, h.r, seasonSeed, cfg);
    if (tile?.water) {
      throw makeRealmError('OUTPOST_WATER_HEX_FORBIDDEN', `Ô mở rộng (${h.q}, ${h.r}) chạm mặt nước (${tile.water}).`);
    }
    if (tile?.hasMine) {
      throw makeRealmError('OUTPOST_MINE_HEX_FORBIDDEN', `Ô mở rộng (${h.q}, ${h.r}) chồng lấn ô Mỏ Tài Nguyên.`);
    }
    for (let bId = 1; bId <= 20; bId += 1) {
      const b = BIOMES[bId];
      if (!b) continue;
      const cx = Math.round(b.cx * scale);
      const cy = Math.round(b.cy * scale);
      if (hexDistance(h.q, h.r, cx, cy) <= 2) {
        throw makeRealmError('OUTPOST_TOO_CLOSE_TO_TRADE_CITY', `Ô mở rộng (${h.q}, ${h.r}) chồng lấn Thành Thương ${b.city}.`);
      }
    }
    for (const c of otherCitadelsForUpgrade) {
      const cq = parseStrictInt(c.center_q ?? c.q);
      const cr = parseStrictInt(c.center_r ?? c.r);
      if (cq === null || cr === null) continue;
      const citHexes = computeCitadelHexes(cq, cr, Number(c.level || 1));
      if (citHexes.some((ch) => ch.q === h.q && ch.r === h.r)) {
        throw makeRealmError('OUTPOST_TOO_CLOSE_TO_CITADEL', `Ô mở rộng (${h.q}, ${h.r}) chồng lấn lãnh thổ Thành Chính.`);
      }
    }
    for (const o of otherOutpostsForUpgrade) {
      const oq = parseStrictInt(o.center_q ?? o.q);
      const or = parseStrictInt(o.center_r ?? o.r);
      if (oq === null || or === null) continue;
      const opHexes = computeOutpostHexes(oq, or, Number(o.level || 1));
      if (opHexes.some((oh) => oh.q === h.q && oh.r === h.r)) {
        throw makeRealmError('OUTPOST_TOO_CLOSE_TO_OUTPOST', `Ô mở rộng (${h.q}, ${h.r}) chồng lấn Tiền Đồn khác.`);
      }
    }
  }

  const { player, citadel } = await resolvePlayerAndCitadel(tx, uid, seasonId, { forUpdate: true });
  if (!player || !citadel) {
    throw makeRealmError('CITADEL_NOT_FOUND', 'Không tìm thấy Thành Chính hoặc hồ sơ lãnh chúa.');
  }

  // Check materials across Outpost inventory + Main Citadel inventory atomically BEFORE deducting
  const opInv = { ...(outpost.inventory_json && typeof outpost.inventory_json === 'object' ? outpost.inventory_json : {}) };
  const citInv = { ...(citadel.inventory_json && typeof citadel.inventory_json === 'object' ? citadel.inventory_json : {}) };
  const deductPlan = [];
  for (const [matId, reqQty] of Object.entries(lvReq.materials || {})) {
    const opHave = Math.max(0, Math.floor(Number(opInv[matId] || 0)));
    const citHave = Math.max(0, Math.floor(Number(citInv[matId] || 0)));
    if (opHave + citHave < reqQty) {
      const matName = REFINED_GOOD_BY_ID[matId]?.name || matId;
      throw makeRealmError(
        'INSUFFICIENT_OUTPOST_MATERIALS',
        `Thiếu vật liệu nâng Tiền Đồn Lv.${targetLv}: cần ${reqQty} ${matName}, hiện có ${opHave + citHave}.`,
      );
    }
    const fromOp = Math.min(opHave, reqQty);
    const fromCit = reqQty - fromOp;
    deductPlan.push({ matId, fromOp, fromCit });
  }

  const debit = planInternalTriLinhDebit(player, lvReq.upgradeCostTl, {
    weekKey,
    reasonLabel: `nâng Tiền Đồn lên Lv.${targetLv}`,
  });

  for (const d of deductPlan) {
    if (d.fromOp > 0) opInv[d.matId] = Math.max(0, Math.floor(Number(opInv[d.matId] || 0))) - d.fromOp;
    if (d.fromCit > 0) citInv[d.matId] = Math.max(0, Math.floor(Number(citInv[d.matId] || 0))) - d.fromCit;
  }

  let facilities = [];
  if (isPgTx(tx)) {
    const fRes = await tx.query(`SELECT building_id, building_level FROM realm.outpost_tiles WHERE outpost_id = $1;`, [outpost.outpost_id]);
    facilities = fRes?.rows || [];
  } else if (Array.isArray(tx?.outpostTiles)) {
    facilities = tx.outpostTiles.filter((t) => t && String(t.outpost_id) === String(outpost.outpost_id));
  }

  const nextSpecs = getOutpostSpecs(outpost.specialty, targetLv, facilities, {
    q: outpost.center_q,
    r: outpost.center_r,
    cfg,
  });

  if (isPgTx(tx)) {
    await tx.query(
      `UPDATE realm.players
       SET pvp_spoils_tl = pvp_spoils_tl - $1,
           tri_linh = tri_linh - $2,
           meta = $3::jsonb,
           updated_at = $4::timestamptz
       WHERE player_id = $5 AND pvp_spoils_tl >= $1 AND tri_linh >= $2;`,
      [debit.pvpSpent, debit.pureSpent, JSON.stringify(debit.nextMeta), nowIso, player.player_id],
    );
    await tx.query(
      `UPDATE realm.citadels SET inventory_json = $1::jsonb, updated_at = $2::timestamptz WHERE citadel_id = $3;`,
      [JSON.stringify(citInv), nowIso, citadel.citadel_id],
    );
    const updOp = await tx.query(
      `UPDATE realm.outposts
       SET level = $1,
           hp = $2,
           max_hp = $2,
           def_power = $3,
           inventory_json = $4::jsonb,
           updated_at = $5::timestamptz
       WHERE outpost_id = $6
       RETURNING *;`,
      [targetLv, nextSpecs.maxHp, nextSpecs.defPower, JSON.stringify(opInv), nowIso, outpost.outpost_id],
    );
    await tx.query(
      `INSERT INTO realm.economy_ledger (ledger_id, season_id, player_id, tx_type, tl_delta, lt_delta, is_pvp_spoils, meta, created_at)
       VALUES ($1, $2, $3, 'outpost_upgrade', $4, 0, $5, $6::jsonb, $7::timestamptz);`,
      [
        `opu_${crypto.randomUUID()}`,
        seasonId,
        player.player_id,
        -lvReq.upgradeCostTl,
        debit.pvpSpent > 0 && debit.pureSpent === 0,
        JSON.stringify({ outpostId: outpost.outpost_id, targetLv }),
        nowIso,
      ],
    );
    const saved = updOp?.rows?.[0] || { ...outpost, level: targetLv, hp: nextSpecs.maxHp, max_hp: nextSpecs.maxHp, def_power: nextSpecs.defPower, inventory_json: opInv };
    return { ok: true, outpost: saved, hexes: nextHexes, specs: nextSpecs, costTl: lvReq.upgradeCostTl };
  }

  player.pvp_spoils_tl = debit.nextPvpTl;
  player.tri_linh = debit.nextPureTl;
  player.meta = debit.nextMeta;
  citadel.inventory_json = citInv;
  outpost.level = targetLv;
  outpost.hp = nextSpecs.maxHp;
  outpost.max_hp = nextSpecs.maxHp;
  outpost.def_power = nextSpecs.defPower;
  outpost.inventory_json = opInv;
  outpost.updated_at = nowIso;

  return {
    ok: true,
    outpost,
    hexes: nextHexes,
    specs: nextSpecs,
    costTl: lvReq.upgradeCostTl,
    message: `Đã nâng cấp ${outpost.name} lên Lv.${targetLv} (${nextHexes.length} ô / ${nextSpecs.totalSlots} slot)!`,
  };
}

/**
 * Builds or upgrades a specialty-allowed facility in one of an Outpost's 4 slots/hex.
 * Rejects forbidden buildings (Refinery, Labyrinth, Elite Academy, LT Bridge, Civic Life)
 * and buildings outside the outpost's specialty allowlist.
 */
export async function buildOutpostTileFacility(tx, userId, outpostId, q, r, buildingIdOrAlias, slotIndex = 0, opts = {}) {
  const uid = String(userId ?? '').trim();
  const now = toEpochMs(opts.nowMs, Date.now());
  const nowIso = new Date(now).toISOString();
  const weekKey = getVnMondayWeekKey(now);

  const outpost = await resolveOutpostForOwner(tx, uid, outpostId, { forUpdate: true });
  if (outpost.status !== 'active') {
    throw makeRealmError('OUTPOST_NOT_ACTIVE', 'Chỉ Tiền Đồn đang hoạt động mới có thể xây dựng.');
  }

  const iq = parseStrictInt(q);
  const ir = parseStrictInt(r);
  const slot = parseStrictInt(slotIndex);
  if (iq === null || ir === null) {
    throw makeRealmError('INVALID_COORDINATES', 'Tọa độ ô xây dựng trong Tiền Đồn không hợp lệ.');
  }
  if (slot === null || slot < 0 || slot >= OUTPOST_CONSTANTS.SLOTS_PER_HEX) {
    throw makeRealmError('INVALID_SLOT_INDEX', `slotIndex phải nằm trong [0, ${OUTPOST_CONSTANTS.SLOTS_PER_HEX - 1}].`);
  }

  const footprint = computeOutpostHexes(Number(outpost.center_q), Number(outpost.center_r), Number(outpost.level || 1));
  if (!footprint.some((h) => h.q === iq && h.r === ir)) {
    throw makeRealmError('TILE_NOT_IN_OUTPOST_FOOTPRINT', `Ô (${iq}, ${ir}) không nằm trong lãnh thổ Tiền Đồn.`);
  }

  const normalizedId = normalizeOutpostBuildingId(buildingIdOrAlias);
  if (!normalizedId || FORBIDDEN_BUILDING_SET.has(normalizedId)) {
    throw makeRealmError(
      'OUTPOST_BUILDING_FORBIDDEN',
      `Công trình '${buildingIdOrAlias}' bị cấm xây trong Tiền Đồn (chỉ xây tại Thành Chính).`,
    );
  }
  if (!isBuildingAllowedInOutpost(outpost.specialty, normalizedId)) {
    throw makeRealmError(
      'OUTPOST_SPECIALTY_BUILDING_FORBIDDEN',
      `Chuyên hóa '${OUTPOST_SPECIALTIES[outpost.specialty]?.name || outpost.specialty}' không hỗ trợ xây '${normalizedId}'.`,
    );
  }

  const bMeta = BUILDING_BY_ID[normalizedId] || AGRICULTURE_BUILDING_BY_ID[normalizedId];
  if (!bMeta) {
    throw makeRealmError('UNKNOWN_BUILDING_ID', `Không tìm thấy công trình '${normalizedId}'.`);
  }

  const seasonId = String(outpost.season_id || opts.seasonId || 'season_1');
  let currentStage = opts.seasonStage != null ? Math.floor(Number(opts.seasonStage)) : null;
  if (currentStage === null) {
    let seasonRow = opts.season || tx?.season || null;
    if (!seasonRow && isPgTx(tx)) {
      const sRes = await tx.query(`SELECT * FROM realm.seasons WHERE season_id = $1 LIMIT 1;`, [seasonId]);
      seasonRow = sRes?.rows?.[0] || null;
    }
    const autoStage = seasonRow?.starts_at ? getSeasonStageState(seasonRow.starts_at, now).stage : 1;
    currentStage = Math.max(Number(seasonRow?.current_stage || 1), autoStage);
  }
  if (currentStage < Number(bMeta.unlockStage || 1)) {
    throw makeRealmError(
      'FACILITY_STAGE_LOCKED',
      `Công trình ${bMeta.name} mở khóa ở Stage ${bMeta.unlockStage} (hiện tại Stage ${currentStage}).`,
    );
  }

  const tileKey = `${outpost.outpost_id}:${iq},${ir}:${slot}`;
  const maxLv = Math.max(1, Number(bMeta.maxLevel || 10));

  // Validate slot occupancy & max building level BEFORE debiting Tri Linh (Finding #11)!
  let existingTile = null;
  if (isPgTx(tx)) {
    const exRes = await tx.query(
      `SELECT * FROM realm.outpost_tiles WHERE outpost_id = $1 AND q = $2 AND r = $3 AND slot_index = $4 LIMIT 1 FOR UPDATE;`,
      [outpost.outpost_id, iq, ir, slot],
    );
    existingTile = exRes?.rows?.[0] || null;
  } else {
    if (!Array.isArray(tx.outpostTiles)) tx.outpostTiles = [];
    existingTile = tx.outpostTiles.find(
      (t) => t && String(t.outpost_id) === String(outpost.outpost_id) && Number(t.q) === iq && Number(t.r) === ir && Number(t.slot_index) === slot,
    ) || null;
  }

  const isDifferentExisting = Boolean(existingTile && existingTile.building_id && existingTile.building_id !== normalizedId);
  if (isDifferentExisting && opts.replaceExisting !== true) {
    throw makeRealmError('FACILITY_SLOT_OCCUPIED', `Slot #${slot} tại (${iq}, ${ir}) đã có công trình khác.`);
  }
  const currentBuildingLv = existingTile ? Math.max(1, Math.floor(Number(existingTile.building_level || 1))) : 0;
  if (!isDifferentExisting && existingTile && currentBuildingLv >= maxLv) {
    throw makeRealmError('BUILDING_MAX_LEVEL_REACHED', `Công trình ${bMeta.name} tại slot #${slot} đã đạt cấp tối đa Lv.${maxLv}.`);
  }
  const nextLv = isDifferentExisting ? 1 : (existingTile ? Math.min(maxLv, currentBuildingLv + 1) : 1);

  const baseCostTl = Math.max(0, Math.floor(Number(bMeta.baseCostTl || 350)));
  const buildCostTl = Math.max(0, Math.round(baseCostTl * nextLv));
  let demolishCostTl = 0;
  let replacedBuildingId = null;
  let replacedBuildingName = null;
  let replacedBuildingLevel = 0;
  if (isDifferentExisting && opts.replaceExisting === true) {
    const oldMeta = BUILDING_BY_ID[existingTile.building_id] || AGRICULTURE_BUILDING_BY_ID[existingTile.building_id] || null;
    demolishCostTl = Math.max(100, Math.round(Number(oldMeta?.baseCostTl || 350) * 0.25 * currentBuildingLv));
    replacedBuildingId = existingTile.building_id;
    replacedBuildingName = oldMeta?.name || existingTile.building_id;
    replacedBuildingLevel = currentBuildingLv;
  }
  const costTl = buildCostTl + demolishCostTl;
  const ledgerTxType = replacedBuildingId ? 'outpost_facility_rebuild' : 'outpost_build';
  const reasonLabel = replacedBuildingId
    ? `gỡ ${replacedBuildingName} & xây lại ${bMeta.name} tại Tiền Đồn`
    : `xây ${bMeta.name} tại Tiền Đồn`;
  if (opts.requireTriLinh !== false && costTl > 0) {
    const { player } = await resolvePlayerAndCitadel(tx, uid, seasonId, { forUpdate: true });
    if (!player) throw makeRealmError('PLAYER_NOT_FOUND', 'Không tìm thấy hồ sơ lãnh chúa.');
    const debit = planInternalTriLinhDebit(player, costTl, {
      weekKey,
      reasonLabel,
    });
    if (isPgTx(tx)) {
      const updP = await tx.query(
        `UPDATE realm.players
         SET pvp_spoils_tl = pvp_spoils_tl - $1,
             tri_linh = tri_linh - $2,
             meta = $3::jsonb,
             updated_at = $4::timestamptz
         WHERE player_id = $5 AND pvp_spoils_tl >= $1 AND tri_linh >= $2
         RETURNING tri_linh, pvp_spoils_tl;`,
        [debit.pvpSpent, debit.pureSpent, JSON.stringify(debit.nextMeta), nowIso, player.player_id],
      );
      if (updP && typeof updP.rowCount === 'number' && updP.rowCount === 0) {
        throw makeRealmError('INSUFFICIENT_TRI_LINH', `Không đủ Tri Linh để ${reasonLabel}.`);
      }
      await tx.query(
        `INSERT INTO realm.economy_ledger (ledger_id, season_id, player_id, tx_type, tl_delta, lt_delta, is_pvp_spoils, meta, created_at)
         VALUES ($1, $2, $3, $4, $5, 0, $6, $7::jsonb, $8::timestamptz);`,
        [
          `opb_${crypto.randomUUID()}`,
          seasonId,
          player.player_id,
          ledgerTxType,
          -costTl,
          debit.pvpSpent > 0 && debit.pureSpent === 0,
          JSON.stringify({
            outpostId: outpost.outpost_id,
            buildingId: normalizedId,
            q: iq,
            r: ir,
            slotIndex: slot,
            nextLv,
            buildCostTl,
            demolishCostTl,
            ...(replacedBuildingId ? { replacedBuildingId, replacedBuildingLevel } : {}),
          }),
          nowIso,
        ],
      );
    } else {
      player.pvp_spoils_tl = debit.nextPvpTl;
      player.tri_linh = debit.nextPureTl;
      player.meta = debit.nextMeta;
    }
  }

  const tileRow = {
    tile_key: tileKey,
    season_id: seasonId,
    outpost_id: outpost.outpost_id,
    q: iq,
    r: ir,
    slot_index: slot,
    building_id: normalizedId,
    building_level: nextLv,
    updated_at: nowIso,
  };

  const needsDefRecalc = normalizedId === 'bld_09_tuong_thanh' || replacedBuildingId === 'bld_09_tuong_thanh';
  if (isPgTx(tx)) {
    await tx.query(
      `INSERT INTO realm.outpost_tiles (tile_key, season_id, outpost_id, q, r, slot_index, building_id, building_level, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz)
       ON CONFLICT (season_id, outpost_id, q, r, slot_index)
       DO UPDATE SET building_id = EXCLUDED.building_id, building_level = EXCLUDED.building_level, updated_at = EXCLUDED.updated_at;`,
      [tileKey, seasonId, outpost.outpost_id, iq, ir, slot, normalizedId, nextLv, nowIso],
    );
    if (needsDefRecalc) {
      const fRes = await tx.query(`SELECT building_id, building_level FROM realm.outpost_tiles WHERE outpost_id = $1;`, [outpost.outpost_id]);
      const specs = getOutpostSpecs(outpost.specialty, outpost.level, fRes?.rows || [], { q: outpost.center_q, r: outpost.center_r });
      await tx.query(
        `UPDATE realm.outposts SET def_power = $1, updated_at = $2::timestamptz WHERE outpost_id = $3;`,
        [specs.defPower, nowIso, outpost.outpost_id],
      );
    }
  } else {
    if (existingTile) {
      existingTile.building_id = normalizedId;
      existingTile.building_level = nextLv;
      existingTile.updated_at = nowIso;
    } else {
      tx.outpostTiles.push(tileRow);
    }
    if (needsDefRecalc) {
      const myTiles = tx.outpostTiles.filter((t) => String(t.outpost_id) === String(outpost.outpost_id));
      const specs = getOutpostSpecs(outpost.specialty, outpost.level, myTiles, { q: outpost.center_q, r: outpost.center_r });
      outpost.def_power = specs.defPower;
    }
  }

  return {
    ok: true,
    tile: tileRow,
    buildingId: normalizedId,
    buildingName: bMeta.name,
    buildingLevel: tileRow.building_level,
    costTl,
    buildCostTl,
    demolishCostTl,
    ...(replacedBuildingId ? { replacedBuildingId, replacedBuildingName, replacedBuildingLevel } : {}),
    message: replacedBuildingId
      ? `Đã gỡ ${replacedBuildingName} Lv.${replacedBuildingLevel} (-${demolishCostTl.toLocaleString('vi-VN')} TL) & xây lại ${bMeta.name} Lv.${nextLv} tại ${outpost.name} Ô ${slot + 1} (Tổng -${costTl.toLocaleString('vi-VN')} TL)!`
      : `Đã xây ${bMeta.name} Lv.${tileRow.building_level} tại ${outpost.name} (${iq}, ${ir}) (-${costTl.toLocaleString('vi-VN')} TL)!`,
  };
}

/**
 * Demolishes an existing facility in one of an active Outpost's 4 slots/hex.
 * Charges a non-refundable Tri Linh demolition fee (25% of baseCost * level, min 100 TL).
 */
export async function demolishOutpostTileFacility(tx, userId, outpostId, q, r, slotIndex = 0, opts = {}) {
  const uid = String(userId ?? '').trim();
  const now = toEpochMs(opts.nowMs, Date.now());
  const nowIso = new Date(now).toISOString();
  const weekKey = getVnMondayWeekKey(now);

  const outpost = await resolveOutpostForOwner(tx, uid, outpostId, { forUpdate: true });
  if (outpost.status !== 'active') {
    throw makeRealmError('OUTPOST_NOT_ACTIVE', 'Chỉ Tiền Đồn đang hoạt động mới có thể gỡ công trình.');
  }

  const iq = parseStrictInt(q);
  const ir = parseStrictInt(r);
  const slot = parseStrictInt(slotIndex);
  if (iq === null || ir === null) {
    throw makeRealmError('INVALID_COORDINATES', 'Tọa độ ô công trình Tiền Đồn không hợp lệ.');
  }
  if (slot === null || slot < 0 || slot >= OUTPOST_CONSTANTS.SLOTS_PER_HEX) {
    throw makeRealmError('INVALID_SLOT_INDEX', `slotIndex phải nằm trong [0, ${OUTPOST_CONSTANTS.SLOTS_PER_HEX - 1}].`);
  }

  const footprint = computeOutpostHexes(Number(outpost.center_q), Number(outpost.center_r), Number(outpost.level || 1));
  if (!footprint.some((h) => h.q === iq && h.r === ir)) {
    throw makeRealmError('TILE_NOT_IN_OUTPOST_FOOTPRINT', `Ô (${iq}, ${ir}) không nằm trong lãnh thổ Tiền Đồn.`);
  }

  const seasonId = String(outpost.season_id || opts.seasonId || 'season_1');
  let existingTile = null;
  if (isPgTx(tx)) {
    const exRes = await tx.query(
      `SELECT * FROM realm.outpost_tiles WHERE outpost_id = $1 AND q = $2 AND r = $3 AND slot_index = $4 LIMIT 1 FOR UPDATE;`,
      [outpost.outpost_id, iq, ir, slot],
    );
    existingTile = exRes?.rows?.[0] || null;
  } else {
    if (!Array.isArray(tx.outpostTiles)) tx.outpostTiles = [];
    existingTile = tx.outpostTiles.find(
      (t) => t && String(t.outpost_id) === String(outpost.outpost_id) && Number(t.q) === iq && Number(t.r) === ir && Number(t.slot_index) === slot,
    ) || null;
  }

  if (!existingTile || !existingTile.building_id) {
    throw makeRealmError('FACILITY_SLOT_EMPTY', `Ô ${slot + 1} tại (${iq}, ${ir}) đang trống, không có công trình để gỡ.`);
  }

  const oldBuildingId = String(existingTile.building_id);
  const oldLevel = Math.max(1, Math.floor(Number(existingTile.building_level || 1)));
  const oldMeta = BUILDING_BY_ID[oldBuildingId] || AGRICULTURE_BUILDING_BY_ID[oldBuildingId] || null;
  const oldName = oldMeta?.name || oldBuildingId;
  const costTl = Math.max(100, Math.round(Number(oldMeta?.baseCostTl || 350) * 0.25 * oldLevel));

  if (opts.requireTriLinh !== false && costTl > 0) {
    const { player } = await resolvePlayerAndCitadel(tx, uid, seasonId, { forUpdate: true });
    if (!player) throw makeRealmError('PLAYER_NOT_FOUND', 'Không tìm thấy hồ sơ lãnh chúa.');
    const debit = planInternalTriLinhDebit(player, costTl, {
      weekKey,
      reasonLabel: `gỡ ${oldName} tại Tiền Đồn`,
    });
    if (isPgTx(tx)) {
      const updP = await tx.query(
        `UPDATE realm.players
         SET pvp_spoils_tl = pvp_spoils_tl - $1,
             tri_linh = tri_linh - $2,
             meta = $3::jsonb,
             updated_at = $4::timestamptz
         WHERE player_id = $5 AND pvp_spoils_tl >= $1 AND tri_linh >= $2
         RETURNING tri_linh, pvp_spoils_tl;`,
        [debit.pvpSpent, debit.pureSpent, JSON.stringify(debit.nextMeta), nowIso, player.player_id],
      );
      if (updP && typeof updP.rowCount === 'number' && updP.rowCount === 0) {
        throw makeRealmError('INSUFFICIENT_TRI_LINH', `Không đủ Tri Linh để gỡ ${oldName} tại Tiền Đồn.`);
      }
      await tx.query(
        `INSERT INTO realm.economy_ledger (ledger_id, season_id, player_id, tx_type, tl_delta, lt_delta, is_pvp_spoils, meta, created_at)
         VALUES ($1, $2, $3, 'outpost_facility_demolish', $4, 0, $5, $6::jsonb, $7::timestamptz);`,
        [
          `opd_${crypto.randomUUID()}`,
          seasonId,
          player.player_id,
          -costTl,
          debit.pvpSpent > 0 && debit.pureSpent === 0,
          JSON.stringify({ outpostId: outpost.outpost_id, removedBuildingId: oldBuildingId, removedBuildingLevel: oldLevel, q: iq, r: ir, slotIndex: slot }),
          nowIso,
        ],
      );
    } else {
      player.pvp_spoils_tl = debit.nextPvpTl;
      player.tri_linh = debit.nextPureTl;
      player.meta = debit.nextMeta;
    }
  }

  if (isPgTx(tx)) {
    await tx.query(
      `DELETE FROM realm.outpost_tiles WHERE outpost_id = $1 AND q = $2 AND r = $3 AND slot_index = $4;`,
      [outpost.outpost_id, iq, ir, slot],
    );
    if (oldBuildingId === 'bld_09_tuong_thanh') {
      const fRes = await tx.query(`SELECT building_id, building_level FROM realm.outpost_tiles WHERE outpost_id = $1;`, [outpost.outpost_id]);
      const specs = getOutpostSpecs(outpost.specialty, outpost.level, fRes?.rows || [], { q: outpost.center_q, r: outpost.center_r });
      await tx.query(
        `UPDATE realm.outposts SET def_power = $1, updated_at = $2::timestamptz WHERE outpost_id = $3;`,
        [specs.defPower, nowIso, outpost.outpost_id],
      );
    }
  } else {
    const idx = tx.outpostTiles.findIndex(
      (t) => t && String(t.outpost_id) === String(outpost.outpost_id) && Number(t.q) === iq && Number(t.r) === ir && Number(t.slot_index) === slot,
    );
    if (idx >= 0) tx.outpostTiles.splice(idx, 1);
    if (oldBuildingId === 'bld_09_tuong_thanh') {
      const myTiles = tx.outpostTiles.filter((t) => String(t.outpost_id) === String(outpost.outpost_id));
      const specs = getOutpostSpecs(outpost.specialty, outpost.level, myTiles, { q: outpost.center_q, r: outpost.center_r });
      outpost.def_power = specs.defPower;
    }
  }

  return {
    ok: true,
    outpostId: outpost.outpost_id,
    q: iq,
    r: ir,
    slotIndex: slot,
    removedBuildingId: oldBuildingId,
    removedBuildingName: oldName,
    removedBuildingLevel: oldLevel,
    costTl,
    message: `Đã gỡ ${oldName} Lv.${oldLevel} tại ${outpost.name} Ô ${slot + 1} (${iq}, ${ir}) (-${costTl.toLocaleString('vi-VN')} TL)!`,
  };
}

/**
 * Checks Owner / Alliance / Clan authorization to resupply Food/Water at an active Outpost.
 */
export function canAccessOutpostResupply(outpost, requesterPlayer, ownerPlayer = null) {
  return canPlayerAccessOutpostResupply(outpost, requesterPlayer, ownerPlayer);
}

/**
 * Resupplies Food & Water from an active friendly Outpost's local warehouse for Owner or Ally/Clan troops.
 */
export async function resupplyUnitsAtOutpost(tx, outpost, requesterPlayer, ownerPlayer = null, opts = {}) {
  if (!outpost || outpost.status !== 'active') {
    throw makeRealmError('OUTPOST_NOT_ACTIVE', 'Tiền Đồn không ở trạng thái hoạt động, không thể tiếp tế.');
  }
  if (!canAccessOutpostResupply(outpost, requesterPlayer, ownerPlayer)) {
    throw makeRealmError('OUTPOST_RESUPPLY_FORBIDDEN', 'Bạn không có quyền tiếp tế tại Tiền Đồn này.');
  }
  const nowIso = new Date(toEpochMs(opts.nowMs, Date.now())).toISOString();
  const availFood = Math.max(0, Math.floor(Number(outpost.food_stock || 0)));
  const availWater = Math.max(0, Math.floor(Number(outpost.water_stock || 0)));
  const neededFood = Math.max(0, Math.floor(Number(opts.neededFood ?? 0)));
  const neededWater = Math.max(0, Math.floor(Number(opts.neededWater ?? 0)));

  const foodTaken = Math.min(availFood, neededFood);
  const waterTaken = Math.min(availWater, neededWater);
  const remainingFoodStock = availFood - foodTaken;
  const remainingWaterStock = availWater - waterTaken;
  const isAllyResupply = String(requesterPlayer?.user_id || '') !== String(outpost.user_id || '');

  if (isPgTx(tx)) {
    await tx.query(
      `UPDATE realm.outposts
       SET food_stock = GREATEST(0, food_stock - $1),
           water_stock = GREATEST(0, water_stock - $2),
           updated_at = $3::timestamptz
       WHERE outpost_id = $4;`,
      [foodTaken, waterTaken, nowIso, outpost.outpost_id],
    );
  }
  outpost.food_stock = remainingFoodStock;
  outpost.water_stock = remainingWaterStock;
  outpost.updated_at = nowIso;

  return {
    resupplied: foodTaken > 0 || waterTaken > 0,
    isAllyResupply,
    foodTaken,
    waterTaken,
    remainingFoodStock,
    remainingWaterStock,
  };
}

/**
 * Dispatches a manual `supply_convoy` or `garrison_transfer` march between Main Citadel and Outpost (or Outpost <-> Outpost).
 */
export async function dispatchOutpostConvoy(tx, userId, params = {}, nowMs = Date.now()) {
  const uid = String(userId ?? '').trim();
  const now = toEpochMs(nowMs, Date.now());
  const nowIso = new Date(now).toISOString();
  const seasonId = String(params.seasonId || tx?.season?.season_id || 'season_1');
  const { player, citadel } = await resolvePlayerAndCitadel(tx, uid, seasonId, { forUpdate: true });
  if (!player || !citadel) {
    throw makeRealmError('CITADEL_NOT_FOUND', 'Cần có Thành Chính để điều phối đoàn tiếp tế Tiền Đồn.');
  }

  const fromOutpostId = params.fromOutpostId ?? params.from_outpost_id ?? null;
  const toOutpostId = params.toOutpostId ?? params.to_outpost_id ?? null;
  const missionType = String(params.missionType || 'supply_convoy') === 'garrison_transfer'
    ? 'garrison_transfer'
    : 'supply_convoy';

  if (fromOutpostId && toOutpostId && String(fromOutpostId).trim() === String(toOutpostId).trim()) {
    throw makeRealmError('INVALID_CONVOY_ROUTE', 'Tiền Đồn xuất phát và Tiền Đồn đích không thể trùng nhau.');
  }

  let fromOutpost = null;
  let toOutpost = null;
  if (fromOutpostId) {
    fromOutpost = await resolveOutpostForOwner(tx, uid, fromOutpostId, { forUpdate: true });
    if (fromOutpost.status !== 'active') {
      throw makeRealmError('OUTPOST_OUTBOUND_BLOCKED', 'Tiền Đồn xuất phát đang suy tàn hoặc phế tích, không thể xuất đoàn.');
    }
  }
  if (toOutpostId) {
    toOutpost = await resolveOutpostForOwner(tx, uid, toOutpostId, { forUpdate: true });
    if (toOutpost.status === 'ruined') {
      throw makeRealmError('OUTPOST_NOT_ACTIVE', 'Tiền Đồn đích đã thành phế tích.');
    }
  }
  if (!fromOutpost && !toOutpost) {
    throw makeRealmError('INVALID_CONVOY_ROUTE', 'Đoàn tiếp tế cần chỉ định ít nhất fromOutpostId hoặc toOutpostId.');
  }

  const originCoord = fromOutpost
    ? { q: Math.trunc(Number(fromOutpost.center_q)), r: Math.trunc(Number(fromOutpost.center_r)) }
    : { q: Math.trunc(Number(citadel.center_q)), r: Math.trunc(Number(citadel.center_r)) };
  const destCoord = toOutpost
    ? { q: Math.trunc(Number(toOutpost.center_q)), r: Math.trunc(Number(toOutpost.center_r)) }
    : { q: Math.trunc(Number(citadel.center_q)), r: Math.trunc(Number(citadel.center_r)) };

  const unitList = normalizeUnitsInput(params.units);
  if (unitList.length === 0) {
    throw makeRealmError('INVALID_MARCH_UNITS', 'Cần cử ít nhất 1 binh sĩ hoặc Dân Công cho đoàn tiếp tế.');
  }

  // Validate vehicles (owned free wagon / boat + Stage 2 for Linh Chu) BEFORE mutating any resources
  const vehicles = await validateOutpostVehiclesAndStage(tx, citadel, player, seasonId, params, now);

  const foodQty = Math.max(0, Math.floor(Number(params.food ?? params.foodQty ?? 0)));
  const waterQty = Math.max(0, Math.floor(Number(params.water ?? params.waterQty ?? 0)));
  const rawItems = params.items && typeof params.items === 'object' ? params.items : {};
  const transferItems = {};

  // Preview cargo & validate cargo capacity BEFORE mutating troops or warehouses
  const sourceEntity = fromOutpost || citadel;
  const srcFood = Math.max(0, Math.floor(Number(sourceEntity.food_stock || 0)));
  const srcWater = Math.max(0, Math.floor(Number(sourceEntity.water_stock || 0)));
  const srcInv = { ...(sourceEntity.inventory_json && typeof sourceEntity.inventory_json === 'object' ? sourceEntity.inventory_json : {}) };

  const actualFood = Math.min(srcFood, foodQty);
  const actualWater = Math.min(srcWater, waterQty);
  const goodsList = [];
  for (const [itemId, qRaw] of Object.entries(rawItems)) {
    const need = Math.max(0, Math.floor(Number(qRaw || 0)));
    if (need <= 0) continue;
    const have = Math.max(0, Math.floor(Number(srcInv[itemId] || 0)));
    const take = Math.min(have, need);
    if (take > 0) {
      srcInv[itemId] = have - take;
      transferItems[itemId] = take;
      goodsList.push({ id: itemId, qty: take });
    }
  }

  const totalDispatchUnits = unitList.reduce((sum, u) => sum + u.count, 0);
  const preLogistics = computeCargoCompartments(
    totalDispatchUnits,
    goodsList,
    vehicles.wagonsCount,
    vehicles.useLinhChu,
  );
  if (preLogistics.overloaded) {
    throw makeRealmError(
      'INSUFFICIENT_CARGO_CAPACITY',
      `Hàng hóa (${preLogistics.totalGoodsTons} tấn) vượt tải trọng đoàn tiếp tế (${preLogistics.goodsCapacityTons} tấn). Hãy thêm Dân Công/binh sĩ, Xe Thồ hoặc Linh Chu!`,
    );
  }

  // Validate & deduct convoy troops atomically from origin (Outpost garrison or Main Citadel army_units) (Finding #2)
  const unitsDeducted = fromOutpost
    ? await validateAndDeductOutpostGarrison(tx, fromOutpost, unitList, nowIso)
    : await validateAndDeductCitadelUnits(tx, citadel, player, seasonId, unitList, nowIso);

  // Deduct real departure march rations from REMAINING source stock after cargo transfer (never mint free supplies!)
  const remSrcFood = Math.max(0, srcFood - actualFood);
  const remSrcWater = Math.max(0, srcWater - actualWater);
  const depSupplies = planDepartureSuppliesFromStock(remSrcFood, remSrcWater, totalDispatchUnits, params.cargo);
  const totalDeductFood = actualFood + depSupplies.deductFood;
  const totalDeductWater = actualWater + depSupplies.deductWater;

  if (isPgTx(tx)) {
    if (fromOutpost) {
      await tx.query(
        `UPDATE realm.outposts
         SET food_stock = GREATEST(0, food_stock - $1),
             water_stock = GREATEST(0, water_stock - $2),
             inventory_json = $3::jsonb,
             updated_at = $4::timestamptz
         WHERE outpost_id = $5;`,
        [totalDeductFood, totalDeductWater, JSON.stringify(srcInv), nowIso, fromOutpost.outpost_id],
      );
    } else {
      await tx.query(
        `UPDATE realm.citadels
         SET food_stock = GREATEST(0, food_stock - $1),
             water_stock = GREATEST(0, water_stock - $2),
             inventory_json = $3::jsonb,
             updated_at = $4::timestamptz
         WHERE citadel_id = $5;`,
        [totalDeductFood, totalDeductWater, JSON.stringify(srcInv), nowIso, citadel.citadel_id],
      );
    }
  } else {
    sourceEntity.food_stock = Math.max(0, srcFood - totalDeductFood);
    sourceEntity.water_stock = Math.max(0, srcWater - totalDeductWater);
    sourceEntity.inventory_json = srcInv;
  }

  const marchId = String(params.marchId || `m_convoy_${seasonId}_${uid}_${now}_${crypto.randomUUID().slice(0, 6)}`);
  const created = await createMarch(tx, uid, {
    seasonId,
    citadelId: citadel.citadel_id,
    playerId: player.player_id,
    marchId,
    missionType,
    fromOutpostId: fromOutpost?.outpost_id || null,
    toOutpostId: toOutpost?.outpost_id || null,
    path: [originCoord, destCoord],
    units: unitList,
    goodsList,
    wagonsCount: vehicles.wagonsCount,
    useLinhChu: vehicles.useLinhChu,
    carriedFoodTons: depSupplies.carriedFoodTons,
    carriedWaterTons: depSupplies.carriedWaterTons,
    hasBridge: params.hasBridge !== false,
    commanderCap: params.commanderCap ?? 800,
    tileResolver: params.tileResolver,
    extraCargoMeta: {
      unitsDeductedFromSource: unitsDeducted,
      convoyPayload: {
        food: actualFood,
        water: actualWater,
        items: transferItems,
        fromOutpostId: fromOutpost?.outpost_id || null,
        toOutpostId: toOutpost?.outpost_id || null,
        stayAtDestination: missionType === 'garrison_transfer' || Boolean(params.stayAtDestination),
      },
    },
  }, now);

  return {
    ok: true,
    march: created.march,
    etaAt: created.march.eta_at,
    etaMinutes: created.etaMinutes,
    transferred: { food: actualFood, water: actualWater, items: transferItems },
    departureSupplies: { food: depSupplies.deductFood, water: depSupplies.deductWater },
    message: `Đã cử đoàn ${missionType === 'garrison_transfer' ? 'Điều Quân Tiền Đồn' : 'Tiếp Tế Hậu Cần'} xuất phát!`,
  };
}

/**
 * Configures Stage 2+ Outpost `Auto-Convoy` (interval 6/12/24h, >= 25% source safety floor).
 */
export async function configureOutpostAutoConvoy(tx, userId, outpostId, config = {}, opts = {}) {
  const uid = String(userId ?? '').trim();
  const now = toEpochMs(opts.nowMs, Date.now());
  const nowIso = new Date(now).toISOString();

  const outpost = await resolveOutpostForOwner(tx, uid, outpostId, { forUpdate: true });
  if (outpost.status !== 'active') {
    throw makeRealmError('OUTPOST_NOT_ACTIVE', 'Chỉ Tiền Đồn đang hoạt động mới cấu hình được Tuyến Tiếp Tế Tự Động.');
  }

  const seasonId = String(outpost.season_id || opts.seasonId || 'season_1');
  let currentStage = opts.seasonStage != null ? Math.floor(Number(opts.seasonStage)) : null;
  if (currentStage === null) {
    let seasonRow = opts.season || tx?.season || null;
    if (!seasonRow && isPgTx(tx)) {
      const sRes = await tx.query(`SELECT * FROM realm.seasons WHERE season_id = $1 LIMIT 1;`, [seasonId]);
      seasonRow = sRes?.rows?.[0] || null;
    }
    const autoStage = seasonRow?.starts_at ? getSeasonStageState(seasonRow.starts_at, now).stage : 1;
    currentStage = Math.max(Number(seasonRow?.current_stage || 1), autoStage);
  }
  const enabled = Boolean(config.enabled);
  if (enabled && currentStage < OUTPOST_CONSTANTS.AUTO_CONVOY_MIN_STAGE) {
    throw makeRealmError('STAGE_LOCKED', 'Tuyến Tiếp Tế Tự Động (Auto-Convoy) mở khóa ở Stage 2.');
  }

  const rawInterval = Math.floor(Number(config.intervalHours ?? 6));
  const intervalHours = OUTPOST_CONSTANTS.AUTO_CONVOY_INTERVALS_HOURS.includes(rawInterval) ? rawInterval : 6;
  const safetyFloorPct = Math.max(
    OUTPOST_CONSTANTS.AUTO_CONVOY_SAFETY_FLOOR_PCT,
    Math.min(90, Math.floor(Number(config.safetyFloorPct ?? OUTPOST_CONSTANTS.AUTO_CONVOY_SAFETY_FLOOR_PCT))),
  );

  const existingAc = outpost.auto_convoy_json && typeof outpost.auto_convoy_json === 'object'
    ? outpost.auto_convoy_json
    : {};
  const preservedItems = existingAc.items && typeof existingAc.items === 'object' && !Array.isArray(existingAc.items)
    ? { ...existingAc.items }
    : {};
  const preservedEscortUnits = existingAc.escortUnits && typeof existingAc.escortUnits === 'object' && !Array.isArray(existingAc.escortUnits)
    ? { ...existingAc.escortUnits }
    : {};

  const nextAutoConvoy = {
    enabled,
    intervalHours,
    safetyFloorPct,
    direction: String(config.direction || 'to_citadel'),
    foodQty: Math.max(0, Math.floor(Number(config.foodQty ?? config.food ?? 0))),
    waterQty: Math.max(0, Math.floor(Number(config.waterQty ?? config.water ?? 0))),
    items: config.items !== undefined
      ? (config.items && typeof config.items === 'object' && !Array.isArray(config.items) ? { ...config.items } : {})
      : preservedItems,
    workersCount: Math.max(0, Math.floor(Number(config.workersCount ?? 5))),
    escortUnits: config.escortUnits !== undefined
      ? (config.escortUnits && typeof config.escortUnits === 'object' && !Array.isArray(config.escortUnits) ? { ...config.escortUnits } : {})
      : preservedEscortUnits,
    wagonsCount: config.wagonsCount !== undefined
      ? Math.max(0, Math.min(3, Math.floor(Number(config.wagonsCount || 0))))
      : Math.max(0, Math.min(3, Math.floor(Number(existingAc.wagonsCount ?? 0)))),
    useLinhChu: config.useLinhChu !== undefined
      ? Boolean(config.useLinhChu)
      : Boolean(existingAc.useLinhChu),
    lastRunAt: existingAc.lastRunAt || null,
    updatedAt: nowIso,
  };

  if (isPgTx(tx)) {
    await tx.query(
      `UPDATE realm.outposts SET auto_convoy_json = $1::jsonb, updated_at = $2::timestamptz WHERE outpost_id = $3;`,
      [JSON.stringify(nextAutoConvoy), nowIso, outpost.outpost_id],
    );
  }
  outpost.auto_convoy_json = nextAutoConvoy;
  outpost.updated_at = nowIso;

  return {
    ok: true,
    outpostId: outpost.outpost_id,
    autoConvoy: nextAutoConvoy,
    message: enabled
      ? `Đã bật Tuyến Tiếp Tế Tự Động (chu kỳ ${intervalHours}g, giữ lại tối thiểu ${safetyFloorPct}% kho gốc)!`
      : 'Đã tắt Tuyến Tiếp Tế Tự Động.',
  };
}

/**
 * Dismantles / abandons an Outpost:
 * - Refunds `40%` of cumulative construction materials (Lv.1..current level) directly to Main Citadel.
 * - Dispatches surviving garrison troops & remaining supplies back to Main Citadel via real returning march.
 * - Deletes the Outpost and its `outpost_tiles`, freeing the hex cleanly.
 */
export async function abandonOutpost(tx, userId, outpostId, nowMs = Date.now(), opts = {}) {
  const uid = String(userId ?? '').trim();
  const now = toEpochMs(nowMs, Date.now());
  const nowIso = new Date(now).toISOString();

  const outpost = await resolveOutpostForOwner(tx, uid, outpostId, { forUpdate: true });
  if (outpost.status === 'ruined') {
    throw makeRealmError(
      'OUTPOST_ALREADY_RUINED',
      'Tiền Đồn đã là phế tích (đang chờ tự dọn dẹp sau 24 giờ), không thể phá dỡ để thu hồi vật liệu.',
    );
  }
  const seasonId = String(outpost.season_id || opts.seasonId || 'season_1');
  const { player, citadel } = await resolvePlayerAndCitadel(tx, uid, seasonId, { forUpdate: true });
  if (!citadel) {
    throw makeRealmError('CITADEL_NOT_FOUND', 'Không tìm thấy Thành Chính để tiếp nhận vật liệu & quân rút lui.');
  }

  // Compute cumulative construction materials invested across Lv.1..outpost.level and refund 40%
  const lv = Math.max(1, Math.min(3, Math.floor(Number(outpost.level || 1))));
  const invested = {};
  for (let i = 1; i <= lv; i += 1) {
    const mats = OUTPOST_LEVELS[i]?.materials || {};
    for (const [matId, qty] of Object.entries(mats)) {
      invested[matId] = (invested[matId] || 0) + Math.max(0, Math.floor(Number(qty || 0)));
    }
  }
  const refundedMaterials = {};
  const citInv = { ...(citadel.inventory_json && typeof citadel.inventory_json === 'object' ? citadel.inventory_json : {}) };
  for (const [matId, totalQty] of Object.entries(invested)) {
    const refundQty = Math.floor(totalQty * OUTPOST_CONSTANTS.DISMANTLE_REFUND_RATIO);
    if (refundQty > 0) {
      refundedMaterials[matId] = refundQty;
      citInv[matId] = Math.max(0, Math.floor(Number(citInv[matId] || 0))) + refundQty;
    }
  }

  // Gather surviving garrison & remaining outpost supplies
  const garrisonMap = outpost.garrison_json && typeof outpost.garrison_json === 'object' ? outpost.garrison_json : {};
  const evacUnits = Object.entries(garrisonMap)
    .map(([unitType, cnt]) => ({ unitType, count: Math.max(0, Math.floor(Number(cnt || 0))) }))
    .filter((u) => u.count > 0);

  const remFood = Math.max(0, Math.floor(Number(outpost.food_stock || 0)));
  const remWater = Math.max(0, Math.floor(Number(outpost.water_stock || 0)));
  const remItems = {};
  const evacGoods = [];
  for (const [itemId, qty] of Object.entries(outpost.inventory_json && typeof outpost.inventory_json === 'object' ? outpost.inventory_json : {})) {
    const n = Math.max(0, Math.floor(Number(qty || 0)));
    if (n > 0) {
      remItems[itemId] = n;
      evacGoods.push({ id: itemId, qty: n });
    }
  }

  // Delete outpost & tiles FIRST (or inside same TX), then credit refund & dispatch evacuation march
  if (isPgTx(tx)) {
    await tx.query(`DELETE FROM realm.outpost_tiles WHERE outpost_id = $1;`, [outpost.outpost_id]);
    await tx.query(`DELETE FROM realm.outposts WHERE outpost_id = $1;`, [outpost.outpost_id]);
    await tx.query(
      `UPDATE realm.citadels SET inventory_json = $1::jsonb, updated_at = $2::timestamptz WHERE citadel_id = $3;`,
      [JSON.stringify(citInv), nowIso, citadel.citadel_id],
    );
  } else {
    if (Array.isArray(tx?.outpostTiles)) {
      tx.outpostTiles = tx.outpostTiles.filter((t) => String(t?.outpost_id) !== String(outpost.outpost_id));
    }
    if (Array.isArray(tx?.outposts)) {
      tx.outposts = tx.outposts.filter((o) => String(o?.outpost_id) !== String(outpost.outpost_id));
    }
    citadel.inventory_json = citInv;
  }

  let evacuationMarch = null;
  if (evacUnits.length > 0) {
    const marchRes = await createMarch(tx, uid, {
      seasonId,
      citadelId: citadel.citadel_id,
      playerId: player?.player_id || `${seasonId}:${uid}`,
      marchId: `m_evac_${outpost.outpost_id}_${now}`,
      missionType: 'garrison_transfer',
      skipOriginStatusCheck: true,
      path: [
        { q: Math.trunc(Number(outpost.center_q)), r: Math.trunc(Number(outpost.center_r)) },
        { q: Math.trunc(Number(citadel.center_q)), r: Math.trunc(Number(citadel.center_r)) },
      ],
      units: evacUnits,
      goodsList: evacGoods,
      carriedFoodTons: 0,
      carriedWaterTons: 0,
      hasBridge: true,
      commanderCap: 800,
      tileResolver: opts.tileResolver,
      extraCargoMeta: {
        unitsDeductedFromSource: true,
        outpostEvacuation: {
          abandonedOutpostId: outpost.outpost_id,
          food: remFood,
          water: remWater,
          items: remItems,
        },
      },
      relayMeta: {
        abandonedOutpostId: outpost.outpost_id,
        reroutedToCitadelId: citadel.citadel_id,
      },
    }, now);
    evacuationMarch = marchRes.march;
    evacuationMarch.status = 'returning';
    if (isPgTx(tx) && evacuationMarch.march_id) {
      await tx.query(
        `UPDATE realm.marches SET status = 'returning', updated_at = $1::timestamptz WHERE march_id = $2;`,
        [nowIso, evacuationMarch.march_id],
      );
    }
  } else if (remFood > 0 || remWater > 0 || Object.keys(remItems).length > 0) {
    // No garrison troops left: salvage leftover items directly back to Main Citadel
    for (const [itemId, n] of Object.entries(remItems)) {
      citInv[itemId] = Math.max(0, Math.floor(Number(citInv[itemId] || 0))) + n;
    }
    if (isPgTx(tx)) {
      await tx.query(
        `UPDATE realm.citadels
         SET food_stock = LEAST(50000, food_stock + $1),
             water_stock = LEAST(50000, water_stock + $2),
             inventory_json = $3::jsonb,
             updated_at = $4::timestamptz
         WHERE citadel_id = $5;`,
        [remFood, remWater, JSON.stringify(citInv), nowIso, citadel.citadel_id],
      );
    } else {
      citadel.food_stock = Math.min(50000, Math.max(0, Math.floor(Number(citadel.food_stock || 0))) + remFood);
      citadel.water_stock = Math.min(50000, Math.max(0, Math.floor(Number(citadel.water_stock || 0))) + remWater);
      citadel.inventory_json = citInv;
    }
  }

  return {
    ok: true,
    abandonedOutpostId: outpost.outpost_id,
    refundedMaterials,
    evacuatedSupplies: { food: remFood, water: remWater, items: remItems },
    evacuationMarch,
    message: `Đã phá dỡ ${outpost.name}, thu hồi 40% vật liệu xây dựng${evacuationMarch ? ' và điều quân đồn trú rút về Thành Chính' : ''}!`,
  };
}
