/**
 * src/services/realm/realmGatewayMiddleware.js
 * Express gateway middleware & isolated `/api/realm/*` + `/api/admin/migrate-realm-db` routes
 * for SuMi Ver 2.8 (« Vạn Giới Chinh Đồ »).
 *
 * Pre-Flight Rulings:
 * - Zero duplicate HMAC logic: `verifyRealmEdgeAuth` delegates directly to `verifyWikiEdgeAuthHeaders`.
 * - Strict `LEGACY <-> TUF` only: zero writes or connections to Cloud SUPA, zero Render execution.
 */

import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { resolveNodeRole } from '../../config/supabase.js';
import { verifySyncToken } from '../autoSyncService.js';
import { checkUpdateGate } from '../updateGateService.js';
import { verifyWikiEdgeAuthHeaders } from '../wikiMeService.js';
import {
  assertNeverSupaTarget,
  getRealmPgPool,
  withRealmTransaction,
} from './realmDbService.js';
import {
  placeCitadel,
  upgradeCitadel,
  buildCitadelTileFacility,
  demolishCitadelTileFacility,
  getSeasonStageState,
  buildSeasonStageTimeline,
  deriveCitadelNutritionFromState,
  evaluateCitadelUpgradeReadiness,
  getPlayerShieldState,
  breakNewbieShieldOnPvp,
  computeWaterSupplyRate,
  CITADEL_UPGRADE_COSTS,
  AGRICULTURE_BUILDING_BY_ID,
} from './realmCitadelService.js';
import {
  getSeasonAndDaylightState,
  computeOutpostProduction,
  settleOutpostUpkeepAndDecay,
  evaluateAutoConvoyDispatch,
} from './realmLogisticsEngine.js';
import {
  createMarch,
  settleArrivedOrBlockedMarches,
  computeMarchSupplyStatus,
  resolveReturnDestination,
  resupplyMarchAtFriendlyOutpost,
} from './realmMarchService.js';
import {
  resolveArmyClash,
  resolvePetVsArmySkirmish,
  PET_SKIRMISH_PROFILES,
} from './realmCombatEngine.js';
import {
  scanRadarAndEnqueueDm,
  scanOutpostRadarAndEnqueueDm,
  executeAutoDefensePolicy,
  applyVassalageConquest,
  triggerPetAutoRetreat,
  applyRealmPermadeathPg,
  executeRealPetPermadeath,
  resolveOutpostSupplyCutRaid,
} from './realmSiegeAndPetService.js';
import {
  computeOutpostHexes,
  getMaxOutpostsForCitadelLevel,
  getOutpostSpecs,
  dispatchFoundOutpostMarch,
  completeFoundOutpostOnArrival,
  upgradeOutpost,
  buildOutpostTileFacility,
  demolishOutpostTileFacility,
  canAccessOutpostResupply,
  dispatchOutpostConvoy,
  configureOutpostAutoConvoy,
  abandonOutpost,
  allocateUnitsIntoOutpostWithCap,
  allocateRawItemsIntoOutpostWithCap,
  creditCitadelUnits,
  resolveMiningCampHarvestBonus,
  validateAndDeductOutpostGarrison,
} from './realmOutpostService.js';
import { REALM_SYNC_TABLE_NAMES } from './realmSyncService.js';
import {
  DEFAULT_CITY_FAVORABILITY,
  computeRegionalDemandMultiplier,
  executeTradeAtRegionalCity,
  evaluateAutoTradeRule,
  signTradeCityAllianceOrContract,
  giftTradeCity,
} from './realmTradeService.js';
import {
  LABYRINTH_CHEST_COOLDOWN_MS,
  raidTempestLabyrinth,
  configureGateTownBoss,
  settleGateTownRevenue,
} from './realmLabyrinthService.js';
import {
  bridgeTriLinhToLinhThach,
  depositLinhThachToTriLinh,
  purchaseWebShopItem,
  consumeNonBridgeableTlFromMeta,
  getPlayerNonBridgeableTl,
  planInternalTriLinhDebit,
  unwrapPlayerMeta,
  getVnDateKeyFromMs,
  DEPOSIT_DAILY_CAP_TL,
  DEPOSIT_WEEKLY_CAP_TL,
} from './realmBridgeAndShopService.js';
import {
  claimOrHarvestResourceNode,
  getVnMondayWeekKey,
} from './realmMineService.js';
import {
  BIOMES_BY_ID,
  BUILDING_BY_ID,
  CITADEL_LEVELS,
  LABYRINTH_PRESET_BY_ID,
  OUTPOST_CONSTANTS,
  OUTPOST_SPECIALTIES,
  RAW_RESOURCE_BY_ID,
  REFINED_GOOD_BY_ID,
  UNIT_BY_ID,
} from '../../data/v28RealmCatalog.js';
import {
  PET_BY_TYPE,
  EQUIPMENT_BY_ID,
  DOMAIN_BY_ID,
  DIVINE_SENSE_BY_ID,
  DIVINE_REALM_BY_ID,
  V30_VAMPIRE_SIG_DOMAIN_BY_ID,
  isSignatureRelicItem,
  isVampireSignatureDomainItem,
} from '../../data/catalog.js';
import { computeCitadelHexes, getTile, hexDistance } from './realmWorldEngine.js';
import {
  REALM_PORTAL_URL,
  getRealmDiscordHubEmbed,
  drainRealmDmOutboxBatch,
} from './realmDiscordHubService.js';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_PROJECT_ROOT = path.resolve(__dirname, '../../..');

export const REALM_ORIGIN = 'https://realm.thodong.com';
export const WIKI_ORIGIN = 'https://wiki.thodong.com';

/**
 * Validates allowlisted browser origins for `realm.thodong.com` & `wiki.thodong.com` APIs.
 */
export function isAllowedExpressRealmCorsOrigin(origin) {
  const raw = String(origin || '').trim();
  if (!raw) return false;
  if (raw === REALM_ORIGIN || raw === WIKI_ORIGIN) return true;
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.origin !== raw || parsed.username || parsed.password) return false;
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  if (parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') return false;
  if (parsed.port !== '') {
    const portNum = Number(parsed.port);
    if (!/^\d+$/.test(parsed.port) || !Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      return false;
    }
  }
  return true;
}

/**
 * Applies strict credentialed CORS headers (`Vary: Origin`, no wildcard `*`) on Express responses.
 */
export function applyExpressRealmCors(
  req,
  res,
  { allowMethods = 'GET, POST, OPTIONS', isPreflight = false } = {},
) {
  for (const headerName of [
    'access-control-allow-origin',
    'access-control-allow-credentials',
    'access-control-allow-methods',
    'access-control-allow-headers',
    'access-control-max-age',
  ]) {
    res.removeHeader(headerName);
  }
  res.vary('Origin');
  const origin = String(req?.headers?.origin || '').trim();
  if (isAllowedExpressRealmCorsOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', allowMethods);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (isPreflight) {
      res.setHeader('Access-Control-Max-Age', '600');
    }
    return true;
  }
  return false;
}

/**
 * Constant-time HMAC-SHA256 verification for Cloudflare Edge `x-sumi-wiki-*` headers.
 * Delegates directly to `verifyWikiEdgeAuthHeaders` (no duplicate HMAC implementation).
 */
export function verifyRealmEdgeAuth(headers, secret, nowMs = Date.now()) {
  return verifyWikiEdgeAuthHeaders(headers, secret, nowMs);
}

function resolveEdgeSecret(activeEnv, deps) {
  if (deps.edgeSecret !== undefined && deps.edgeSecret !== null) {
    return String(deps.edgeSecret).trim();
  }
  const primary = String(activeEnv?.EDGE_AUTH_SECRET || '').trim();
  if (primary) return primary;
  return String(activeEnv?.ROUTER_ADMIN_SECRET || '').trim();
}

function isRenderRuntime(activeEnv) {
  const flag = String(activeEnv?.RENDER || '').trim().toLowerCase();
  if (flag === 'true' || flag === '1') return true;
  return resolveNodeRole(activeEnv) === 'render';
}

function validateRealmNodeRuntime(activeEnv, { renderStatus = 400 } = {}) {
  if (isRenderRuntime(activeEnv)) {
    return {
      ok: false,
      status: renderStatus,
      body: {
        ok: false,
        error: renderStatus === 503 ? 'REALM_UNAVAILABLE_ON_RENDER' : 'UNSUPPORTED_ON_RENDER',
        message: 'Vạn Giới Chinh Đồ chỉ vận hành trên LEGACY/TUF.',
      },
    };
  }
  const explicitRole = String(activeEnv?.NODE_ROLE || '').trim().toLowerCase();
  if (explicitRole) {
    if (/supa/i.test(explicitRole)) {
      return {
        ok: false,
        status: 403,
        body: { ok: false, error: 'SUPA_FORBIDDEN_FOR_REALM', nodeRole: explicitRole },
      };
    }
    if (explicitRole !== 'legacy' && explicitRole !== 'tuf') {
      return {
        ok: false,
        status: 503,
        body: { ok: false, error: 'INVALID_REALM_NODE_ROLE', nodeRole: explicitRole },
      };
    }
  }
  const nodeRole = resolveNodeRole(activeEnv);
  if (nodeRole !== 'legacy' && nodeRole !== 'tuf') {
    return {
      ok: false,
      status: 503,
      body: { ok: false, error: 'INVALID_REALM_NODE_ROLE', nodeRole },
    };
  }
  return { ok: true, nodeRole };
}

function validateLanTargetValue(val) {
  if (val === undefined || val === null) return;
  const raw = String(val).trim();
  if (!raw) return;
  assertNeverSupaTarget(raw);
  if (raw.toLowerCase() === 'render') {
    const err = new Error(`RENDER_FORBIDDEN_FOR_REALM: '${raw}' cannot participate in realm.*`);
    err.code = 'RENDER_FORBIDDEN_FOR_REALM';
    throw err;
  }
}

function validateLanSyncRequestTargets(req) {
  const candidates = [
    req.body?.originNode,
    req.body?.sourceNode,
    req.body?.source,
    req.body?.peerUrl,
    req.body?.target,
    req.query?.originNode,
    req.query?.source,
    req.headers['x-realm-origin-node'],
    req.headers['x-realm-peer-url'],
  ];
  for (const cand of candidates) {
    validateLanTargetValue(cand);
  }
}

function sendSyncTargetError(res, err) {
  const msg = err?.message || String(err);
  const code = err?.code === 'RENDER_FORBIDDEN_FOR_REALM'
    ? 'RENDER_FORBIDDEN_FOR_REALM'
    : 'SUPA_FORBIDDEN_FOR_REALM';
  return res.status(403).json({ ok: false, error: code, message: msg });
}

function requireSyncKeyMiddleware(verifySyncTokenFn, activeEnv) {
  return (req, res, next) => {
    const xSyncKey = req.headers['x-sync-key'] || '';
    const xApiKey = req.headers['x-api-key'] || '';
    if (!verifySyncTokenFn(xSyncKey, activeEnv) && !verifySyncTokenFn(xApiKey, activeEnv)) {
      return res.status(403).json(
        withBotGhostEnvelope(req, {
          ok: false,
          success: false,
          error: 'FORBIDDEN',
          message: 'Thiếu hoặc sai khóa đồng bộ x-sync-key.',
        }, {
          fallbackTitle: 'Lỗi Xác Thực Radar DM',
          color: '#ef4444',
        }),
      );
    }
    return next();
  };
}

function verifyOptionalBackendApiKey(req, activeEnv) {
  const configured = String(activeEnv?.BACKEND_API_KEY || '').trim();
  if (!configured) return true;
  const provided = String(req.headers['x-api-key'] || req.query?.api_key || '').trim();
  const a = Buffer.from(configured, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Verifies Cloudflare Edge `x-sumi-wiki-*` HMAC headers AND strict LEGACY<->TUF runtime isolation.
 * Returns `{ ok: true, auth, nodeRole }` or writes the HTTP error response and returns `{ ok: false }`.
 */
export function requireRealmEdgeUser(req, res, activeEnv, deps = {}) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');

  const edgeSecret = resolveEdgeSecret(activeEnv, deps);
  const edgeAuth = verifyRealmEdgeAuth(req.headers, edgeSecret);
  if (!edgeAuth.ok) {
    if (edgeAuth.error === 'SECRET_NOT_CONFIGURED') {
      res.status(503).json({
        ok: false,
        error: 'AUTH_SECRET_NOT_CONFIGURED',
        message: 'Thiếu cấu hình EDGE_AUTH_SECRET / ROUTER_ADMIN_SECRET.',
      });
      return { ok: false };
    }
    res.status(401).json({
      ok: false,
      error: 'UNAUTHORIZED',
      reason: edgeAuth.error,
    });
    return { ok: false };
  }

  const runtimeCheck = validateRealmNodeRuntime(activeEnv, { renderStatus: 503 });
  if (!runtimeCheck.ok) {
    res.status(runtimeCheck.status).json(runtimeCheck.body);
    return { ok: false };
  }

  return { ok: true, auth: edgeAuth, nodeRole: runtimeCheck.nodeRole };
}

const REALM_STATUS_403_CODES = new Set([
  'STAGE_LOCKED',
  'FACILITY_STAGE_LOCKED',
  'STAGE_LOCKED_FOR_DIPLOMACY',
  'LABYRINTH_STAGE_LOCKED',
  'PVP_LOOT_CANNOT_BRIDGE_LT',
  'STARTER_OR_DEPOSIT_TL_CANNOT_BRIDGE_LT',
  'DEPOSIT_DAILY_CAP_EXCEEDED',
  'DEPOSIT_WEEKLY_CAP_EXCEEDED',
  'SUPA_FORBIDDEN_FOR_REALM',
  'RENDER_FORBIDDEN_FOR_REALM',
  'BRIDGE_LOCKED_OPERATING_FLOOR_PENALTY',
  'WEEKLY_BRIDGE_CAP_REACHED',
  'BANNED_WEB_SHOP_ITEM',
  'WEB_SHOP_WEEKLY_LIMIT_EXCEEDED',
  'WEEKLY_SHOP_CAP_REACHED',
  'CHEST_ON_COOLDOWN',
  'CAPITAL_HEX_FORBIDDEN',
  'NEWBIE_SHIELD_ACTIVE',
  'VASSAL_REBELLION_LOCKED',
  'FARM_HARVEST_COOLDOWN',
  'BARRACKS_REQUIRED',
  'HOSPITAL_REQUIRED',
  'OUTPOST_BUILDING_FORBIDDEN',
  'OUTPOST_SPECIALTY_BUILDING_FORBIDDEN',
  'OUTPOST_RESUPPLY_FORBIDDEN',
  'OUTPOST_OUTBOUND_BLOCKED',
  'OUTPOST_NOT_OWNED',
  'OUTPOST_FRIENDLY_FIRE_FORBIDDEN',
]);

const REALM_STATUS_409_CODES = new Set([
  'TOO_CLOSE_TO_CITADEL',
  'PLAYER_ALREADY_HAS_CITADEL',
  'CITADEL_CONCURRENT_UPGRADE_CONFLICT',
  'FACILITY_SLOT_OCCUPIED',
  'FACILITY_SLOT_EMPTY',
  'EXPLORER_PET_BUSY',
  'PET_BUSY_IN_EXPLORER',
  'PET_ALREADY_DEPLOYED',
  'IDEMPOTENCY_KEY_CONFLICT',
  'SERIALIZATION_FAILURE',
  'CONFIRM_BREAK_SHIELD',
  'OUTPOST_TOO_CLOSE_TO_CITADEL',
  'OUTPOST_TOO_CLOSE_TO_OUTPOST',
  'OUTPOST_TOO_CLOSE_TO_TRADE_CITY',
  'OUTPOST_TOO_CLOSE_TO_CAPITAL',
  'OUTPOST_CAP_REACHED',
  'OUTPOST_ALREADY_RUINED',
]);

const REALM_STATUS_400_PREFIXES = [
  'INVALID_',
  'MISSING_',
  'UNKNOWN_',
  'INSUFFICIENT_',
  'OUTPOST_',
  'TILE_NOT_IN_OUTPOST_FOOTPRINT',
  'IN_NO_BASE_CORE',
  'NO_BASE_CORE_FORBIDDEN',
  'LV8_SPILLS_INTO_NO_BASE_CORE',
  'LV8_FOOTPRINT_BLOCKED',
  'WATER_HEX_FORBIDDEN',
  'CITADEL_OUT_OF_BOUNDS',
  'CITADEL_NOT_FOUND',
  'CITADEL_LEVEL_NOT_INCREASED',
  'TILE_NOT_IN_CITADEL_FOOTPRINT',
  'LABYRINTH_NOT_OPEN',
  'PLAYER_NOT_FOUND',
  'BRIDGE_AMOUNT_TOO_SMALL',
  'EXCEEDS_',
  'SEA_IMPASSABLE',
  'WATER_IMPASSABLE',
  'PATH_REQUIRED',
  'NEGOTIATION_OFFER_NOT_FOUND',
  'NO_MINE_AT_HEX',
  'TOO_FAR_TO_HARVEST',
  'NO_WORKERS_AVAILABLE',
  'WAGON_CAP_REACHED',
  'BOAT_CAP_REACHED',
  'RECRUIT_QUEUE_FULL',
  'REFINE_QUEUE_FULL',
  'INSUFFICIENT_CARGO_CAPACITY',
  'INSUFFICIENT_FREE_UNITS',
  'CANNOT_MARCH_ZERO_DISTANCE',
  'MARCH_NOT_FOUND',
  'MARCH_NOT_RECALLABLE',
  'MINE_ALREADY_HARVESTING',
  'TRAINING_CAP_REACHED',
  'PET_NOT_FOUND',
  'INVALID_PERMADEATH_PHRASE',
  'NO_WOUNDED_UNITS',
  'NOT_A_VASSAL',
  'BUILDING_MAX_LEVEL_REACHED',
];

const MAX_PRODUCTION_QUEUE = 5;
const RECRUIT_SEC_PER_UNIT = Object.freeze({
  worker: 15,
  infantry: 20,
  archer: 20,
  scout: 20,
  shield: 25,
  cavalry: 30,
  mage: 40,
  beast_tamer: 40,
  siege: 60,
  wagon: 180,
  boat: 360,
});
const FOOD_RAW_IDS = new Set([
  'raw_01_lua_gao',
  'raw_02_ngo_lua_mach',
  'raw_03_gia_suc',
  'raw_04_gia_cam',
  'raw_05_rau_xanh',
  'raw_06_ca_thuy_san',
]);
const FOOD_REF_IDS = new Set([
  'ref_01_luong_kho',
  'ref_02_thit_muoi',
  'ref_03_khau_phan',
  'ref_06_bot_mi_tinh',
  'ref_07_ca_muoi',
]);

function computeRecruitDurationSec(unitType, qty, barracksLevel = 0) {
  const baseSec = RECRUIT_SEC_PER_UNIT[unitType] || 20;
  const speedBonus = Math.min(0.30, Math.max(0, Number(barracksLevel || 0)) * 0.05);
  return Math.max(10, Math.round(baseSec * Math.max(1, qty) * (1 - speedBonus)));
}

function computeRefineDurationSec(good, qty, furnaceLevel = 0) {
  const basePerItem = Math.max(15, Math.round(Number(good?.refineMinutes || 5) * 3));
  const speedBonus = Math.min(0.50, Math.max(0, Number(furnaceLevel || 0)) * 0.10);
  return Math.max(15, Math.round(basePerItem * Math.max(1, qty) * (1 - speedBonus)));
}

function formatShortDurationVi(totalSec) {
  const sec = Math.max(0, Math.round(Number(totalSec) || 0));
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m < 60) return s > 0 ? `${m}p ${String(s).padStart(2, '0')}s` : `${m}p`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  return remM > 0 ? `${h}g ${String(remM).padStart(2, '0')}p` : `${h}g`;
}

function extractUnitsMapFromMarch(marchRow) {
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

function computeBusyResourcesFromMarches(activeMarchRows = []) {
  const busyUnits = {
    infantry: 0,
    cavalry: 0,
    archer: 0,
    shield: 0,
    mage: 0,
    beast_tamer: 0,
    scout: 0,
    siege: 0,
    worker: 0,
  };
  let busyWagons = 0;
  let busyBoats = 0;
  for (const m of activeMarchRows) {
    if (!m) continue;
    // Skip marches whose units were already physically deducted from origin (outpost garrison / found_outpost / convoy / evacuation)
    if (!m.cargo_json?.unitsDeductedFromSource && !m.from_outpost_id) {
      const uMap = extractUnitsMapFromMarch(m);
      for (const [ut, cnt] of Object.entries(uMap)) {
        busyUnits[ut] = (busyUnits[ut] || 0) + cnt;
      }
    }
    const carts = Math.max(0, Math.floor(Number(m.carts_count || 0)));
    busyWagons += carts;
    if (m.cargo_json?.useLinhChu) busyBoats += 1;
  }
  return { busyUnits, busyWagons, busyBoats };
}

function deriveLeadUnitFromMarchRow(marchRow) {
  if (marchRow?.cargo_json?.useLinhChu) return 'boat';
  const uMap = extractUnitsMapFromMarch(marchRow);
  const carts = Math.max(0, Math.floor(Number(marchRow?.carts_count || 0)));
  if (marchRow?.mission_type === 'trade' && carts > 0) return 'wagon';
  let bestKey = marchRow?.mission_type === 'harvest' ? 'worker' : 'infantry';
  let bestCount = 0;
  for (const [ut, cnt] of Object.entries(uMap)) {
    if (cnt > bestCount) {
      bestCount = cnt;
      bestKey = ut;
    }
  }
  return bestKey;
}

function computeDeterministicAmbush(marchId, combatEscortCount, qty) {
  const cleanQty = Math.max(0, Math.floor(Number(qty) || 0));
  const cleanEscort = Math.max(0, Math.floor(Number(combatEscortCount) || 0));
  const minSafeEscort = Math.max(5, Math.ceil(cleanQty / 5));
  if (cleanEscort >= minSafeEscort || cleanQty <= 0) {
    return { ambushed: false, lostQty: 0, ambushRiskPct: 0, minSafeEscort };
  }
  const ambushRiskPct = cleanEscort === 0
    ? 45
    : Math.max(15, Math.round(35 * (1 - cleanEscort / minSafeEscort)));
  const digest = crypto.createHash('sha256').update(String(marchId || 'caravan')).digest();
  const roll = digest[0] % 100;
  if (roll < ambushRiskPct) {
    const lostQty = Math.max(1, Math.floor(cleanQty * 0.25));
    return { ambushed: true, lostQty, ambushRiskPct, minSafeEscort };
  }
  return { ambushed: false, lostQty: 0, ambushRiskPct, minSafeEscort };
}

function interpolateMarchHex(m, nowMs) {
  const fromQ = Math.trunc(Number(m.from_q ?? m.cur_q ?? 0));
  const fromR = Math.trunc(Number(m.from_r ?? m.cur_r ?? 0));
  const toQ = Math.trunc(Number(m.to_q ?? fromQ));
  const toR = Math.trunc(Number(m.to_r ?? fromR));
  const startedMs = m.started_at ? Date.parse(m.started_at) : 0;
  const etaMs = m.eta_at ? Date.parse(m.eta_at) : 0;
  if (!Number.isFinite(startedMs) || !Number.isFinite(etaMs) || etaMs <= startedMs) {
    return { q: toQ, r: toR, progress: 1 };
  }
  const progress = Math.max(0, Math.min(1, (nowMs - startedMs) / (etaMs - startedMs)));
  return {
    q: Math.round(fromQ + (toQ - fromQ) * progress),
    r: Math.round(fromR + (toR - fromR) * progress),
    progress: Number(progress.toFixed(4)),
  };
}

function sanitizeRealmErrorMessageVi(code, rawMsg) {
  let text = String(rawMsg || '').trim();
  // Strip leading ALL_CAPS_CODE: prefix so user-facing toast never exposes raw error codes
  text = text.replace(/^[A-Z0-9_]{3,64}:\s*/, '').trim();

  // Never leak raw PostgreSQL / SQL / schema errors to end users
  if (
    /violates (foreign key|unique|check|not-null) constraint/i.test(text)
    || /duplicate key value|syntax error at or near|relation ".*" does not exist|column ".*" does not exist|invalid input syntax|null value in column|permission denied|deadlock detected|could not serialize/i.test(text)
  ) {
    return 'Dữ liệu thao tác không hợp lệ hoặc xung đột hệ thống, vui lòng thử lại sau.';
  }

  // Replace raw facility / building IDs with Vietnamese names
  text = text.replace(/\b((?:bld|agr)_[a-z0-9_]+)\b/gi, (match) => {
    const b = BUILDING_BY_ID[match] || AGRICULTURE_BUILDING_BY_ID[match];
    return b?.name || 'công trình';
  });

  // Replace raw English water tokens
  text = text
    .replace(/\((river)\)/gi, '(sông)')
    .replace(/\((lake)\)/gi, '(hồ)')
    .replace(/\((sea)\)/gi, '(biển)')
    .replace(/\((oasis)\)/gi, '(ốc đảo)')
    .replace(/\briver hex\b/gi, 'ô sông')
    .replace(/\blake hex\b/gi, 'ô hồ')
    .replace(/\bsea hex\b/gi, 'ô biển');

  // If message still looks primarily English (no Vietnamese diacritics) and matches known codes, use crisp Vietnamese
  const hasViChars = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(text);
  if (!hasViChars || !text) {
    const stageMatch = text.match(/Stage\s*(\d)/i);
    const stageNum = stageMatch ? stageMatch[1] : '';
    const FALLBACK_VI = {
      STAGE_LOCKED: stageNum ? `Tính năng này mở khóa tại Stage ${stageNum}.` : 'Tính năng này chưa mở khóa ở giai đoạn hiện tại.',
      FACILITY_STAGE_LOCKED: stageNum ? `Công trình này mở khóa tại Stage ${stageNum}.` : 'Công trình này chưa mở khóa ở giai đoạn hiện tại.',
      FACILITY_SLOT_EMPTY: 'Ô công trình này đang trống, không có công trình để gỡ.',
      STAGE_LOCKED_FOR_DIPLOMACY: 'Ngoại giao & Đồng Minh Thành Thương mở khóa tại Stage 2 (Ngày 4+).',
      STAGE_LOCKED_FOR_LABYRINTH: 'Cổ Tháp Mê Cung mở khóa tại Stage 2 (Ngày 4+).',
      LABYRINTH_STAGE_LOCKED: 'Cổ Tháp Mê Cung mở khóa tại Stage 2 (Ngày 4+).',
      INSUFFICIENT_UPGRADE_MATERIALS: 'Chưa đủ vật liệu tinh luyện trong kho để nâng cấp Thành Chính.',
      MISSING_PREREQUISITE_FACILITY: 'Chưa xây đủ công trình điều kiện để nâng cấp Thành Chính.',
      INSUFFICIENT_NUTRITION_RESONANCE: 'Chưa đạt yêu cầu Cộng Hưởng Dinh Dưỡng để nâng cấp Thành Chính.',
      INSUFFICIENT_CITADEL_STABILITY: 'Chỉ số Ổn Định Nội Thành chưa đạt yêu cầu để nâng cấp.',
      EXCEEDS_MAX_UNREST: 'Bất An nội thành quá cao — cần ổn định dân tâm trước khi nâng cấp.',
      INSUFFICIENT_CITY_FAVORABILITY: 'Thiện cảm Thành Thương chưa đủ 20 điểm để ký Đồng Minh. Hãy giao thương hoặc tặng lễ vật!',
      PET_NOT_OWNED_FOR_LABYRINTH: 'Linh Thú này không thuộc sở hữu của bạn.',
      PET_BUSY_CANNOT_GUARD_LABYRINTH: 'Linh Thú đang bận hành quân hoặc thám hiểm, chưa thể trấn giữ Mê Cung.',
      PET_DEAD_CANNOT_GUARD_LABYRINTH: 'Linh Thú đã tử trận, không thể trấn giữ Mê Cung.',
      INSUFFICIENT_TRI_LINH: 'Không đủ Tri Linh để thực hiện thao tác này.',
      INSUFFICIENT_PURE_TRI_LINH: 'Không đủ Tri Linh sạch khả dụng để quy đổi sang Linh Thạch Discord.',
      INSUFFICIENT_DISCORD_LINH_THACH: 'Không đủ Linh Thạch Discord để nạp sang Tri Linh.',
      WATER_IMPASSABLE_WITHOUT_BRIDGE_OR_BOAT: 'Không thể hành quân bộ qua sông/hồ nếu chưa có cầu, Linh Chu hoặc nước đóng băng mùa Đông.',
      SEA_IMPASSABLE_WITHOUT_LINH_CHU: 'Vùng biển không thể đi bộ qua kể cả mùa Đông — bắt buộc dùng Linh Chu.',
      NO_BASE_CORE_FORBIDDEN: 'Ô này nằm trong lõi cấm 250×250 quanh Vạn Giới Thiên Đô, không thể đặt Thành Chính.',
      LV8_SPILLS_INTO_NO_BASE_CORE: 'Vành ngoài Thành Lv.8 tại tọa độ này sẽ tràn vào lõi cấm 250×250 quanh Đế Đô.',
      LV8_FOOTPRINT_BLOCKED: 'Vành ngoài Thành Lv.8 tại tọa độ này chạm biên bản đồ, Đế Đô hoặc mặt nước.',
      WATER_HEX_FORBIDDEN: 'Không thể đặt Thành Chính trên ô sông, hồ hoặc biển.',
      CAPITAL_HEX_FORBIDDEN: 'Không thể đặt Thành Chính chồng lấn Vạn Giới Thiên Đô.',
      CITADEL_OUT_OF_BOUNDS: 'Tọa độ nằm ngoài phạm vi bản đồ.',
      TOO_CLOSE_TO_CITADEL: 'Quá gần Thành Chính khác (yêu cầu cách tối thiểu 12 ô).',
      PLAYER_ALREADY_HAS_CITADEL: 'Bạn đã đặt Thành Chính trong mùa giải này rồi.',
      CITADEL_NOT_FOUND: 'Bạn cần đặt Thành Chính trước khi thực hiện thao tác này.',
      PLAYER_NOT_FOUND: 'Không tìm thấy hồ sơ lãnh chúa trong mùa giải hiện tại.',
      TILE_NOT_IN_CITADEL_FOOTPRINT: 'Ô đã chọn nằm ngoài phạm vi lãnh thổ Thành Chính của bạn.',
      LABYRINTH_NOT_OPEN: 'Thị Trấn Cổng Mê Cung hiện chưa mở cửa.',
      NEWBIE_SHIELD_ACTIVE: 'Thành mục tiêu đang có Khiên Tân Thủ bảo hộ, chưa thể công thành!',
      CONFIRM_BREAK_SHIELD: 'Xuất quân công thành sẽ tự phá Khiên Tân Thủ của bạn! Hãy xác nhận trước khi xuất quân.',
      PV_SHIELD_CONFIRMATION_REQUIRED: 'Cần xác nhận tự phá Khiên Tân Thủ trước khi xuất quân PvP.',
      WEB_SHOP_WEEKLY_LIMIT_EXCEEDED: 'Vật phẩm này đã đạt giới hạn mua tối đa trong tuần.',
      WEEKLY_BRIDGE_CAP_REACHED: 'Bạn đã chạm trần quy đổi Linh Thạch tối đa trong tuần.',
      PVP_LOOT_CANNOT_BRIDGE_LT: 'Chiến lợi phẩm PvP chỉ dùng nội bộ Vạn Giới, không thể rút sang Linh Thạch Discord.',
      BRIDGE_LOCKED_OPERATING_FLOOR_PENALTY: 'Cầu quy đổi đang bị khóa 7 ngày do vi phạm ngưỡng Dự Phòng Vận Hành 70%.',
      BANNED_WEB_SHOP_ITEM: 'Vật phẩm này không được phép bán tại Thương Các Vạn Giới.',
      MISSING_IDEMPOTENCY_KEY: 'Thiếu mã xác thực giao dịch (idempotencyKey).',
      INVALID_DEPOSIT_LT_AMOUNT: 'Số Linh Thạch nạp phải từ 500 LT trở lên và chia hết cho 500.',
      INVALID_BRIDGE_TL_AMOUNT: 'Số Tri Linh quy đổi phải là số nguyên dương hợp lệ.',
      EXCEEDS_COMMANDER_TROOP_CAP: 'Quân số vượt quá sức chứa chỉ huy của Linh Thú dẫn quân.',
      EXCEEDS_COMMAND_RADIUS: 'Mục tiêu vượt quá tầm chỉ huy tối đa của đoàn quân.',
      INVALID_BIOME_ID: 'Vùng địa hình / Thành Thương không hợp lệ (0–20).',
      INVALID_COORDINATES: 'Tọa độ lục giác (q, r) không hợp lệ.',
      PET_BUSY_IN_EXPLORER: 'Linh Thú đang bận thám hiểm /explorer, không thể điều xuất trận.',
      PET_BUSY_IN_THUTRIEU: 'Linh Thú đang bị khóa trong phiên /thutrieu, không thể điều xuất trận.',
      PET_INJURED: 'Linh Thú đang bị thương, không thể điều xuất trận Vạn Giới Chinh Đồ.',
    };
    if (code && Object.hasOwn(FALLBACK_VI, code)) {
      return FALLBACK_VI[code];
    }
    if (!text) return 'Thao tác Vạn Giới thất bại.';
  }
  return text;
}

function mapRealmErrorToHttp(err) {
  if (Number.isInteger(err?.status) && err.status >= 400 && err.status < 600) {
    if (err.status >= 500) {
      return {
        status: err.status,
        error: 'REALM_INTERNAL_ERROR',
        message: 'Lỗi hệ thống Vạn Giới, vui lòng thử lại sau.',
      };
    }
    const code = String(err.code || 'REALM_ACTION_FAILED').trim();
    return {
      status: err.status,
      error: code,
      message: sanitizeRealmErrorMessageVi(code, err.message || 'Thao tác Vạn Giới thất bại.'),
    };
  }
  const code = String(err?.code || '').trim();
  const rawMsg = String(err?.message || 'Thao tác Vạn Giới thất bại.');
  // Real PostgreSQL 5-character SQLSTATE codes (e.g. 42P01, 42501, 22P02, 23505) must NEVER leak raw messages as HTTP 400 (Finding #7)
  if (code && /^[0-9A-Z]{5}$/.test(code)) {
    if (code === '40001') {
      return {
        status: 409,
        error: 'SERIALIZATION_FAILURE',
        message: 'Xung đột đồng bộ dữ liệu, vui lòng thử lại thao tác.',
      };
    }
    return {
      status: 500,
      error: 'REALM_INTERNAL_ERROR',
      message: 'Lỗi hệ thống Vạn Giới, vui lòng thử lại sau.',
    };
  }
  const msg = sanitizeRealmErrorMessageVi(code, rawMsg);
  if (code) {
    if (REALM_STATUS_403_CODES.has(code)) {
      return { status: 403, error: code, message: msg };
    }
    if (REALM_STATUS_409_CODES.has(code) || /CONFLICT|BUSY|TOO_CLOSE|ALREADY_HAS/i.test(code)) {
      return { status: 409, error: code, message: msg };
    }
    if (REALM_STATUS_400_PREFIXES.some((p) => code.startsWith(p))) {
      return { status: 400, error: code, message: msg };
    }
    if (/STAGE_LOCKED|FORBIDDEN|COOLDOWN/i.test(code)) {
      return { status: 403, error: code, message: msg };
    }
    if (code.startsWith('MISSING_REALM_PG_URL') || /UNAVAILABLE|ECONNREFUSED|TIMEOUT/i.test(code)) {
      return { status: 503, error: code, message: msg };
    }
    return { status: 400, error: code, message: msg };
  }
  if (/MISSING_REALM_PG_URL|ECONNREFUSED|ETIMEDOUT/i.test(rawMsg)) {
    return { status: 503, error: 'REALM_DB_UNAVAILABLE', message: 'Không thể kết nối cơ sở dữ liệu Vạn Giới lúc này.' };
  }
  return {
    status: 500,
    error: 'REALM_INTERNAL_ERROR',
    message: 'Lỗi hệ thống Vạn Giới, vui lòng thử lại sau.',
  };
}

function sendMappedRealmError(res, err) {
  const mapped = mapRealmErrorToHttp(err);
  if (mapped.status >= 500) {
    console.error('[RealmGateway] Route error:', err);
  }
  return res.status(mapped.status).json({
    ok: false,
    error: mapped.error,
    message: mapped.message,
    ...(err?.readiness ? { readiness: err.readiness } : {}),
  });
}

const FACILITY_TYPE_ALIASES = Object.freeze({
  security: 'security',
  an_ninh: 'security',
  bld_05_an_ninh: 'security',
  trade: 'trade',
  thuong_mai: 'trade',
  bld_06_thuong_mai: 'trade',
  entertainment: 'entertainment',
  giai_tri: 'entertainment',
  bld_07_giai_tri: 'entertainment',
  production: 'production',
  san_xuat: 'production',
  bld_08_san_xuat: 'production',
  tuong_thanh: 'tuong_thanh',
  bld_09_tuong_thanh: 'tuong_thanh',
  thap_trinh_sat: 'thap_trinh_sat',
  bld_10_thap_trinh_sat: 'thap_trinh_sat',
  benh_vien: 'benh_vien',
  bld_11_benh_vien: 'benh_vien',
  kho_ham_bang: 'kho_ham_bang',
  bld_12_kho_ham_bang: 'kho_ham_bang',
  gieng_nuoc: 'gieng_nuoc',
  bld_13_gieng_nuoc: 'gieng_nuoc',
  ben_song: 'ben_song',
  bld_14_ben_song: 'ben_song',
  trai_luyen_binh: 'trai_luyen_binh',
  bld_17_trai_luyen_binh: 'trai_luyen_binh',
  lo_tinh_luyen: 'lo_tinh_luyen',
  bld_18_lo_tinh_luyen: 'lo_tinh_luyen',
  ruong_lua: 'ruong_lua',
  agr_01_ruong_lua: 'ruong_lua',
  vuon_linh_qua: 'vuon_linh_qua',
  agr_02_vuon_linh_qua: 'vuon_linh_qua',
  trai_gia_suc: 'trai_gia_suc',
  agr_03_trai_gia_suc: 'trai_gia_suc',
});

function resolveFacilityType(body = {}) {
  const raw = String(body.facilityType ?? body.facilityId ?? body.buildingId ?? '').trim();
  const key = raw.toLowerCase();
  return Object.hasOwn(FACILITY_TYPE_ALIASES, key) ? FACILITY_TYPE_ALIASES[key] : raw;
}

function safeOptionalString(raw, maxLen = 128) {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return trimmed ? trimmed.slice(0, maxLen) : undefined;
}

function sanitizeCoordPair(raw) {
  if (Array.isArray(raw)) {
    return { q: raw[0], r: raw[1] };
  }
  if (!raw || typeof raw !== 'object') return raw;
  return { q: raw.q, r: raw.r };
}

function normalizeMarchDispatchPayload(body = {}) {
  let pathSteps;
  if (Array.isArray(body.path) && body.path.length > 0) {
    pathSteps = body.path.map(sanitizeCoordPair);
  } else if (body.origin && body.target) {
    pathSteps = [sanitizeCoordPair(body.origin), sanitizeCoordPair(body.target)];
  } else if (body.target) {
    pathSteps = [sanitizeCoordPair(body.target)];
  } else if (body.targetQ != null && body.targetR != null) {
    pathSteps = [{ q: body.targetQ, r: body.targetR }];
  }

  let units;
  if (Array.isArray(body.units)) {
    // Aggregate duplicate unitType entries cleanly so [{ infantry: 50 }, { infantry: 50 }] cannot bypass caps/garrison checks (Fix Round 2 #2)
    const summed = new Map();
    for (const u of body.units) {
      if (!u || typeof u !== 'object') continue;
      const ut = String(u.unitType ?? u.unit_type ?? u.type ?? '').trim();
      const cnt = Math.floor(Number(u.count ?? u.qty ?? 0) || 0);
      if (ut && cnt > 0) {
        summed.set(ut, (summed.get(ut) || 0) + cnt);
      }
    }
    units = [...summed.entries()].map(([unitType, count]) => ({ unitType, count }));
  } else if (body.units && typeof body.units === 'object') {
    // Aggregate whitespace-trimmed unitType keys cleanly so { "infantry": 50, " infantry ": 50 } cannot bypass free-unit checks (Fix Round 3 #1)
    const summed = new Map();
    for (const [rawUnitType, rawCount] of Object.entries(body.units)) {
      const ut = String(rawUnitType).trim();
      const cnt = Math.floor(Number(rawCount) || 0);
      if (ut && cnt > 0) {
        summed.set(ut, (summed.get(ut) || 0) + cnt);
      }
    }
    units = [...summed.entries()].map(([unitType, count]) => ({ unitType, count }));
  }

  const out = {
    ...(pathSteps !== undefined ? { path: pathSteps } : {}),
    ...(units !== undefined ? { units } : {}),
    useLinhChu: Boolean(body.useLinhChu ?? body.isRiverBoat),
    isRiverBoat: Boolean(body.isRiverBoat ?? body.useLinhChu),
    wagonsCount: body.wagonsCount ?? body.cartsCount ?? 0,
  };

  const marchType = safeOptionalString(body.missionType ?? body.mission_type ?? body.marchType, 64);
  if (marchType) out.marchType = marchType;
  if (body.targetQ !== undefined) out.targetQ = body.targetQ;
  if (body.targetR !== undefined) out.targetR = body.targetR;
  if (Array.isArray(body.petIds)) out.petIds = body.petIds.slice(0, 10);
  const foodTons = body.foodTons ?? body.cargo?.foodTons;
  const waterTons = body.waterTons ?? body.cargo?.waterTons;
  const tradeTons = body.tradeTons ?? body.cargo?.tradeTons;
  if (foodTons !== undefined) out.foodTons = foodTons;
  if (waterTons !== undefined) out.waterTons = waterTons;
  if (tradeTons !== undefined) out.tradeTons = tradeTons;

  const targetUserId = safeOptionalString(body.targetUserId, 32);
  if (targetUserId) out.targetUserId = targetUserId;
  const targetCitadelId = safeOptionalString(body.targetCitadelId, 128);
  if (targetCitadelId) out.targetCitadelId = targetCitadelId;
  const fromOutpostId = safeOptionalString(body.fromOutpostId ?? body.from_outpost_id, 128);
  if (fromOutpostId) out.fromOutpostId = fromOutpostId;
  const toOutpostId = safeOptionalString(body.toOutpostId ?? body.to_outpost_id, 128);
  if (toOutpostId) out.toOutpostId = toOutpostId;
  const seasonId = safeOptionalString(body.seasonId, 64);
  if (seasonId) out.seasonId = seasonId;
  const notes = safeOptionalString(body.notes, 256);
  if (notes) out.notes = notes;

  return out;
}

function buildAllowlistedAllianceOpts(body = {}) {
  const opts = {};
  const goodsId = body.goodsId ?? body.refinedItemId;
  if (goodsId !== undefined) opts.goodsId = String(goodsId).trim();
  if (body.qtyPerRun !== undefined) opts.qtyPerRun = body.qtyPerRun;
  if (body.count !== undefined) opts.count = body.count;
  if (body.autoEnabled !== undefined) opts.autoEnabled = Boolean(body.autoEnabled);
  const seasonId = safeOptionalString(body.seasonId, 64);
  if (seasonId) opts.seasonId = seasonId;
  return opts;
}

function isBotGhostQuery(req) {
  const bg = String(req?.query?.bg || '').trim().toLowerCase();
  return bg === '1' || bg === 'true';
}

function withBotGhostEnvelope(req, payload, { fallbackTitle = 'Vạn Giới Chinh Đồ', fallbackDesc = 'Không thể kết nối Cổng Chiến Lược lúc này.', color = '#ef4444' } = {}) {
  if (!isBotGhostQuery(req)) return payload;
  const title = String(payload?.title || fallbackTitle);
  const description = String(payload?.description || payload?.message || fallbackDesc);
  return {
    ...payload,
    needs_update_ack: payload?.needs_update_ack ?? 'false',
    portalUrl: payload?.portalUrl || REALM_PORTAL_URL,
    title,
    description,
    color: payload?.color || color,
    footer: payload?.footer || 'Vạn Giới Chinh Đồ • realm.thodong.com',
  };
}

function resolveIdempotencyKey(req) {
  return String(
    req.headers['x-idempotency-key']
    || req.body?.idempotencyKey
    || req.body?.idempotency_key
    || '',
  ).trim();
}

const PERMADEATH_PHRASE_NORM = 'xác nhận sinh tử';
const SEASON_FARM_MULT = Object.freeze({
  spring: 1.2,
  summer: 1.0,
  autumn: 1.1,
  winter: 0.7,
});

function normalizePermadeathPhrase(raw) {
  return String(raw || '')
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function appendBattleReport(metaObj, report) {
  const next = unwrapPlayerMeta(metaObj);
  const list = Array.isArray(next.battle_reports) ? [...next.battle_reports] : [];
  list.unshift(report);
  next.battle_reports = list.slice(0, 20);
  return next;
}

function buildDetailedBattleReport({
  id,
  type,
  kind = null,
  at,
  outcome,
  title,
  summary,
  targetName,
  q = null,
  r = null,
  attackerUnits = 0,
  defenderUnits = 0,
  attackerLosses = 0,
  defenderLosses = 0,
  woundedRecovered = 0,
  spoilsCapturedTl = 0,
  spoilsBurnedTl = 0,
  vassalized = false,
  stolenTl = 0,
  petName = null,
  petOutcome = null,
  extra = {},
}) {
  return {
    id,
    type,
    kind: kind || type,
    at,
    outcome,
    title,
    summary,
    targetName,
    q,
    r,
    targetCoords: q != null && r != null ? { q, r } : null,
    attackerUnits,
    defenderUnits,
    attackerLosses,
    defenderLosses,
    woundedRecovered,
    spoilsCapturedTl,
    spoilsBurnedTl,
    vassalized: Boolean(vassalized),
    stolenTl,
    petName,
    petOutcome,
    ...extra,
  };
}

function buildTilesMapFromFacilityRows(rows = []) {
  const tiles = {};
  for (const f of rows || []) {
    if (!f) continue;
    const fq = Number(f.q);
    const fr = Number(f.r);
    if (!Number.isFinite(fq) || !Number.isFinite(fr)) continue;
    const key = `${fq},${fr}`;
    const bid = String(f.building_id || f.buildingId || f.facilityId || '');
    const meta = BUILDING_BY_ID[bid] || AGRICULTURE_BUILDING_BY_ID[bid] || null;
    if (!tiles[key]) tiles[key] = [];
    tiles[key].push({
      slotIndex: Number(f.slot_index ?? f.slotIndex ?? 0),
      buildingId: bid,
      facilityId: bid,
      level: Math.max(1, Math.floor(Number(f.building_level ?? f.level ?? 1) || 1)),
      name: meta?.name || bid,
      codexId: meta?.codexId || null,
    });
  }
  for (const list of Object.values(tiles)) {
    list.sort((a, b) => a.slotIndex - b.slotIndex);
  }
  return tiles;
}

function appendExploredCorridorSegments(meta, segments = [], clearRadius = 7) {
  const base = (meta && typeof meta === 'object') ? { ...meta } : {};
  const existing = Array.isArray(base.explored_corridors) ? base.explored_corridors : [];
  const rad = Math.max(4, Math.min(12, Math.round(Number(clearRadius) || 7)));
  const map = new Map();
  const makeKey = (aQ, aR, bQ, bR) => (
    (aQ < bQ || (aQ === bQ && aR <= bR))
      ? `${aQ},${aR}-${bQ},${bR}`
      : `${bQ},${bR}-${aQ},${aR}`
  );
  for (const c of existing) {
    if (!Array.isArray(c) || c.length < 4) continue;
    const q1 = Math.trunc(Number(c[0]));
    const r1 = Math.trunc(Number(c[1]));
    const q2 = Math.trunc(Number(c[2]));
    const r2 = Math.trunc(Number(c[3]));
    const cr = Math.max(4, Math.min(12, Math.round(Number(c[4] ?? 7))));
    if (!Number.isFinite(q1) || !Number.isFinite(r1) || !Number.isFinite(q2) || !Number.isFinite(r2)) continue;
    const k = makeKey(q1, r1, q2, r2);
    const prev = map.get(k);
    if (!prev || cr > prev[4]) map.set(k, [q1, r1, q2, r2, cr]);
  }
  for (const seg of segments) {
    if (!Array.isArray(seg) || seg.length < 4) continue;
    const q1 = Math.trunc(Number(seg[0]));
    const r1 = Math.trunc(Number(seg[1]));
    const q2 = Math.trunc(Number(seg[2]));
    const r2 = Math.trunc(Number(seg[3]));
    if (!Number.isFinite(q1) || !Number.isFinite(r1) || !Number.isFinite(q2) || !Number.isFinite(r2)) continue;
    const k = makeKey(q1, r1, q2, r2);
    const prev = map.get(k);
    if (!prev || rad > prev[4]) map.set(k, [q1, r1, q2, r2, rad]);
  }
  const merged = [...map.values()];
  base.explored_corridors = merged.length > 600 ? merged.slice(merged.length - 600) : merged;
  return base;
}

function appendExploredCorridorsFromMarch(meta, marchRow, overrideTo = null) {
  if (!marchRow) return (meta && typeof meta === 'object') ? { ...meta } : {};
  const uMap = extractUnitsMapFromMarch(marchRow);
  const clearRadius = (marchRow.has_scout || marchRow.mission_type === 'scout' || (uMap.scout || 0) > 0) ? 9 : 7;
  const segments = [];
  if (overrideTo && Number.isFinite(Number(overrideTo.q)) && Number.isFinite(Number(overrideTo.r))) {
    segments.push([Number(marchRow.from_q), Number(marchRow.from_r), Number(overrideTo.q), Number(overrideTo.r)]);
  } else {
    const rp = Array.isArray(marchRow.cargo_json?.resolvedPath) ? marchRow.cargo_json.resolvedPath : null;
    if (rp && rp.length >= 2) {
      for (let i = 1; i < rp.length; i += 1) {
        const a = rp[i - 1];
        const b = rp[i];
        if (a && b) segments.push([Number(a.q), Number(a.r), Number(b.q), Number(b.r)]);
      }
    } else if (marchRow.from_q != null && marchRow.to_q != null) {
      segments.push([Number(marchRow.from_q), Number(marchRow.from_r), Number(marchRow.to_q), Number(marchRow.to_r)]);
    }
  }
  return appendExploredCorridorSegments(meta, segments, clearRadius);
}

function snapshotMarchSupplies(marchRow, atMs, seasonStartedAt = null) {
  const sup = computeMarchSupplyStatus(marchRow, atMs, {
    ...(seasonStartedAt ? { seasonStartedAt } : {}),
  });
  return {
    sup,
    cargoPatch: sup.isPetMarch
      ? {}
      : {
          foodTonsStart: sup.foodTonsLeft,
          foodCapTons: sup.foodCapTons,
          waterTonsStart: sup.waterTonsLeft,
          waterCapTons: sup.waterCapTons,
          suppliesStartedAt: new Date(atMs).toISOString(),
        },
  };
}

async function resolveAndDeductDepartureSupplies(tx, citadel, totalUnits, explicitCargo, nowIso) {
  const units = Math.max(0, Math.floor(Number(totalUnits || 0)));
  const foodCap = units;
  const waterCap = Number((units * 0.1).toFixed(2));
  if (!citadel || units <= 0) {
    return { carriedFoodTons: foodCap, carriedWaterTons: waterCap };
  }
  const curFood = Math.max(0, Math.floor(Number(citadel.food_stock ?? 0)));
  const curWater = Math.max(0, Math.floor(Number(citadel.water_stock ?? 0)));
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
  if ((deductFood > 0 || deductWater > 0) && typeof tx?.query === 'function') {
    await tx.query(
      `UPDATE realm.citadels
       SET food_stock = GREATEST(0, food_stock - $1),
           water_stock = GREATEST(0, water_stock - $2),
           updated_at = $3::timestamptz
       WHERE citadel_id = $4;`,
      [deductFood, deductWater, nowIso, citadel.citadel_id],
    );
  }
  return {
    carriedFoodTons: Number(loadedFood.toFixed(2)),
    carriedWaterTons: Number(loadedWater.toFixed(2)),
  };
}

async function resolveAndDeductOutpostDepartureSupplies(tx, outpost, totalUnits, explicitCargo, nowIso) {
  const units = Math.max(0, Math.floor(Number(totalUnits || 0)));
  const foodCap = units;
  const waterCap = Number((units * 0.1).toFixed(2));
  if (!outpost || units <= 0) {
    return { carriedFoodTons: foodCap, carriedWaterTons: waterCap };
  }
  const curFood = Math.max(0, Math.floor(Number(outpost.food_stock ?? 0)));
  const curWater = Math.max(0, Math.floor(Number(outpost.water_stock ?? 0)));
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
  if ((deductFood > 0 || deductWater > 0) && typeof tx?.query === 'function') {
    await tx.query(
      `UPDATE realm.outposts
       SET food_stock = GREATEST(0, food_stock - $1),
           water_stock = GREATEST(0, water_stock - $2),
           updated_at = $3::timestamptz
       WHERE outpost_id = $4;`,
      [deductFood, deductWater, nowIso, outpost.outpost_id],
    );
  }
  return {
    carriedFoodTons: Number(loadedFood.toFixed(2)),
    carriedWaterTons: Number(loadedWater.toFixed(2)),
  };
}

function scaleUnitsJsonForSurvivors(unitsJson = {}, survivingCombatCount = 0) {
  const uj = unitsJson && typeof unitsJson === 'object' ? { ...unitsJson } : {};
  const stacks = Array.isArray(uj.stacks) ? uj.stacks : [];
  if (stacks.length === 0) {
    return { ...uj, totalUnits: Math.max(0, Math.floor(Number(survivingCombatCount || 0))) };
  }
  const combatStacks = stacks.filter((s) => s && s.unitType !== 'worker' && Number(s.count || 0) > 0);
  const workerStacks = stacks.filter((s) => s && s.unitType === 'worker' && Number(s.count || 0) > 0);
  const totalCombat = combatStacks.reduce((sum, s) => sum + Math.floor(Number(s.count || 0)), 0);
  const targetCombat = Math.max(0, Math.min(totalCombat, Math.floor(Number(survivingCombatCount || 0))));
  const scaled = [];
  if (totalCombat > 0 && targetCombat > 0) {
    const ratio = targetCombat / totalCombat;
    let assigned = 0;
    const temp = combatStacks.map((s) => {
      const orig = Math.floor(Number(s.count || 0));
      const keep = Math.min(orig, Math.floor(orig * ratio));
      assigned += keep;
      return { ...s, count: keep, _orig: orig };
    });
    let rem = Math.max(0, targetCombat - assigned);
    for (const item of temp) {
      if (rem <= 0) break;
      if (item.count < item._orig) {
        item.count += 1;
        rem -= 1;
      }
    }
    for (const item of temp) {
      const { _orig, ...clean } = item;
      if (clean.count > 0) scaled.push(clean);
    }
  }
  for (const w of workerStacks) scaled.push({ ...w });
  const totalUnits = scaled.reduce((sum, s) => sum + Math.max(0, Math.floor(Number(s.count || 0))), 0);
  return { ...uj, stacks: scaled, totalUnits };
}

function computeFarmAndWaterYield(citadel, facilitiesList, seasonName, elapsedHours, seasonSeed) {
  const hours = Math.max(0, Math.min(24, Number(elapsedHours || 0)));
  if (!citadel || hours <= 0) {
    return { foodGain: 0, waterGain: 0, rawGains: {}, farmLevels: 0, wellLv: 0 };
  }
  let grainLv = 0;
  let fruitLv = 0;
  let livestockLv = 0;
  let wellLv = 0;
  for (const f of (facilitiesList || [])) {
    const bid = String(f?.building_id || f?.buildingId || f?.facilityId || '');
    const lv = Math.max(1, Math.floor(Number(f?.building_level ?? f?.level ?? 1) || 1));
    if (bid === 'agr_01_ruong_lua' || bid === 'ruong_lua') grainLv += lv;
    else if (bid === 'agr_02_vuon_linh_qua' || bid === 'vuon_linh_qua') fruitLv += lv;
    else if (bid === 'agr_03_trai_gia_suc' || bid === 'trai_gia_suc') livestockLv += lv;
    else if (bid === 'bld_13_gieng_nuoc' || bid === 'gieng_nuoc') wellLv += lv;
  }
  const tile = getTile(Number(citadel.center_q || 0), Number(citadel.center_r || 0), seasonSeed);
  const biomeId = Number(citadel.biome_id ?? tile?.biomeId ?? 1);
  const biome = BIOMES_BY_ID[biomeId] || BIOMES_BY_ID[1];
  const soilScore = Math.max(1, Number(biome.soilScore || 2));
  const soilMult = 0.5 + soilScore * 0.2;
  const seasonMult = SEASON_FARM_MULT[seasonName] || 1.0;

  const waterSupply = computeWaterSupplyRate(
    { ...tile, biomeId, soilScore },
    facilitiesList,
  );
  const waterRate = waterSupply.waterPerHour;

  const rawGains = {};
  const grainQty = grainLv > 0 ? Math.floor(grainLv * 18 * soilMult * seasonMult * hours) : 0;
  const vegQty = fruitLv > 0 ? Math.floor(fruitLv * 10 * soilMult * seasonMult * hours) : 0;
  const fruitQty = fruitLv > 0 ? Math.floor(fruitLv * 4 * soilMult * seasonMult * hours) : 0;
  const meatQty = livestockLv > 0 ? Math.floor(livestockLv * 16 * seasonMult * hours) : 0;
  if (grainQty > 0) rawGains.raw_01_lua_gao = grainQty;
  if (vegQty > 0) rawGains.raw_05_rau_xanh = vegQty;
  if (fruitQty > 0) rawGains.raw_07_linh_nhan_qua = fruitQty;
  if (meatQty > 0) rawGains.raw_03_gia_suc = meatQty;

  const foodGain = Math.floor((grainQty + vegQty + fruitQty + meatQty) * 0.85);
  const livestockWaterUse = Math.floor(livestockLv * 3 * hours);
  const waterGain = Math.max(0, Math.floor(waterRate * hours) - livestockWaterUse);
  return {
    foodGain,
    waterGain,
    rawGains,
    farmLevels: grainLv + fruitLv + livestockLv,
    wellLv,
    waterRate,
  };
}

function resolvePrimaryCombatGroup(unitsMap = {}, trainLv = 0, shieldBonusDef = 0) {
  let bestType = 'infantry';
  let bestCount = 0;
  let totalCombat = 0;
  let weightedAtk = 0;
  let weightedDef = 0;
  for (const [ut, rawCnt] of Object.entries(unitsMap || {})) {
    const cnt = Math.max(0, Math.floor(Number(rawCnt || 0)));
    if (cnt <= 0 || ut === 'worker') continue;
    const meta = UNIT_BY_ID[ut];
    if (!meta) continue;
    totalCombat += cnt;
    weightedAtk += meta.atk * cnt;
    weightedDef += meta.def * cnt;
    if (cnt > bestCount) {
      bestCount = cnt;
      bestType = ut;
    }
  }
  if (totalCombat <= 0) {
    return { type: 'infantry', count: 0, trainLv, atk: 0, def: shieldBonusDef, shieldBonusDef };
  }
  return {
    type: bestType,
    count: totalCombat,
    trainLv: Math.max(0, Math.min(10, Math.floor(Number(trainLv || 0)))),
    atk: weightedAtk / totalCombat,
    def: weightedDef / totalCombat,
    shieldBonusDef,
  };
}

function findRegionalTradeCityAtHex(q, r, gridSize = 900) {
  const scale = gridSize / 900;
  for (let bId = 0; bId <= 20; bId += 1) {
    const b = BIOMES_BY_ID[bId];
    if (!b) continue;
    const cx = Math.round(Number(b.cx || 450) * scale);
    const cy = Math.round(Number(b.cy || 450) * scale);
    const rad = bId === 0 ? 7 : 2;
    if (hexDistance(q, r, cx, cy) <= rad) return b;
  }
  return null;
}

async function findTargetCitadelAtHex(tx, seasonId, q, r, excludeUserId = null) {
  const res = await tx.query(
    `SELECT * FROM realm.citadels WHERE season_id = $1 AND ABS(center_q - $2) <= 3 AND ABS(center_r - $3) <= 3;`,
    [seasonId, q, r],
  );
  for (const row of (res?.rows || [])) {
    if (excludeUserId && String(row.user_id) === String(excludeUserId)) continue;
    const hexes = computeCitadelHexes(Number(row.center_q), Number(row.center_r), Number(row.level || 1));
    if (hexes.some((h) => h.q === q && h.r === r)) return row;
  }
  return null;
}

async function findOutpostAtHex(tx, seasonId, q, r) {
  const isTxClient = Boolean(tx && typeof tx.connect !== 'function' && typeof tx.release === 'function');
  const spName = 'sp_find_target_outpost';
  try {
    if (isTxClient) await tx.query(`SAVEPOINT ${spName};`);
    const res = await tx.query(
      `SELECT o.*,
              p.alliance_id AS owner_alliance_id,
              p.meta AS owner_meta,
              p.newbie_shield_until AS owner_newbie_shield_until,
              p.display_name AS owner_display_name
       FROM realm.outposts o
       LEFT JOIN realm.players p ON p.player_id = o.player_id
       WHERE o.season_id = $1 AND o.status <> 'ruined'
         AND ABS(o.center_q - $2) <= 2 AND ABS(o.center_r - $3) <= 2;`,
      [seasonId, q, r],
    );
    if (isTxClient) await tx.query(`RELEASE SAVEPOINT ${spName};`);
    for (const row of (res?.rows || [])) {
      const hexes = computeOutpostHexes(Number(row.center_q), Number(row.center_r), Number(row.level || 1));
      if (hexes.some((h) => h.q === q && h.r === r)) {
        const ownerMeta = unwrapPlayerMeta(row.owner_meta);
        return {
          ...row,
          _ownerPlayer: {
            player_id: row.player_id,
            user_id: row.user_id,
            alliance_id: row.owner_alliance_id ?? row.alliance_id ?? null,
            meta: ownerMeta,
            newbie_shield_until: row.owner_newbie_shield_until || null,
            display_name: row.owner_display_name || null,
          },
        };
      }
    }
  } catch {
    if (isTxClient) {
      await tx.query(`ROLLBACK TO SAVEPOINT ${spName};`).catch(() => {});
      await tx.query(`RELEASE SAVEPOINT ${spName};`).catch(() => {});
    }
    // Graceful fallback if realm.outposts table is not migrated yet
  }
  return null;
}

async function findTargetOutpostAtHex(tx, seasonId, q, r, excludeUserId = null, requesterPlayer = null) {
  const found = await findOutpostAtHex(tx, seasonId, q, r);
  if (!found) return null;
  if (excludeUserId && String(found.user_id) === String(excludeUserId)) return null;
  if (requesterPlayer && canAccessOutpostResupply(found, requesterPlayer, found._ownerPlayer)) {
    return null;
  }
  return found;
}

async function findFriendlyOutpostForMarch(tx, seasonId, marchRow, requesterPlayer) {
  if (!marchRow || !requesterPlayer) return null;
  const coordsToCheck = [];
  if (marchRow.to_q != null && marchRow.to_r != null) {
    coordsToCheck.push({ q: Math.trunc(Number(marchRow.to_q)), r: Math.trunc(Number(marchRow.to_r)) });
  }
  const rp = Array.isArray(marchRow.cargo_json?.resolvedPath) ? marchRow.cargo_json.resolvedPath : [];
  for (let i = rp.length - 1; i >= 1; i -= 1) {
    const pt = rp[i];
    if (pt && Number.isFinite(Number(pt.q)) && Number.isFinite(Number(pt.r))) {
      const pq = Math.trunc(Number(pt.q));
      const pr = Math.trunc(Number(pt.r));
      if (!coordsToCheck.some((c) => c.q === pq && c.r === pr)) {
        coordsToCheck.push({ q: pq, r: pr });
      }
    }
  }
  for (const pt of coordsToCheck.slice(0, 6)) {
    const op = await findOutpostAtHex(tx, seasonId, pt.q, pt.r);
    if (op && op.status === 'active' && canAccessOutpostResupply(op, requesterPlayer, op._ownerPlayer)) {
      return op;
    }
  }
  return null;
}

function mapPetRowToRealmSquadEntry(petRow, items = [], deployRow = null, busyPetIds = new Set(), lockedThuTrieuPetIds = new Set()) {
  const meta = PET_BY_TYPE[String(petRow.pet_type || '')] || null;
  const isHn = Boolean(petRow.is_hon_nguyen || meta?.is_hon_nguyen);
  const isEvo = Boolean(petRow.is_evolved);
  const isUnique = Boolean(petRow.is_unique || meta?.is_unique);
  const tier = isHn
    ? (isUnique ? 'Hồn Nguyên (Unique 1/1)' : 'Hồn Nguyên')
    : isEvo
      ? 'Chân Thần'
      : isUnique
        ? 'Tối Thượng'
        : 'Thần Thoại';
  const rarityKey = isHn ? 'hon_nguyen' : (isEvo ? 'chan_than' : (isUnique ? 'unique' : 'mythic'));
  const commanderCap = isHn ? 800 : (isEvo ? 700 : (isUnique ? 600 : 500));
  const profile = PET_SKIRMISH_PROFILES[rarityKey] || PET_SKIRMISH_PROFILES.mythic;
  const depStatus = deployRow?.status || 'idle';
  const status = depStatus === 'active' || depStatus === 'retreating'
    ? 'deployed'
    : (depStatus === 'dead' ? 'dead' : 'idle');
  return {
    pet_id: Number(petRow.pet_id ?? petRow.id),
    pet_type: String(petRow.pet_type || ''),
    name: String(petRow.pet_name || petRow.nickname || meta?.name || petRow.name || petRow.pet_type || 'Linh Thú'),
    tier,
    rarityKey,
    is_unique: isUnique,
    is_hon_nguyen: isHn,
    is_evolved: isEvo,
    commanderCap,
    wallet_lt: Math.max(0, Math.floor(Number(petRow.wallet_lt ?? petRow.pet_wallet_lt ?? 0))),
    status,
    deploymentStatus: depStatus,
    hp_pct: deployRow?.hp_pct != null ? Number(deployRow.hp_pct) : 100,
    atk: deployRow?.atk != null ? Number(deployRow.atk) : profile.atk,
    def: deployRow?.def != null ? Number(deployRow.def) : profile.def,
    cur_q: deployRow?.cur_q != null ? Number(deployRow.cur_q) : null,
    cur_r: deployRow?.cur_r != null ? Number(deployRow.cur_r) : null,
    busyInExplorer: busyPetIds.has(String(petRow.pet_id ?? petRow.id))
      || Boolean(petRow.busyInExplorer)
      || String(petRow.status || '').trim().toLowerCase() === 'exploring',
    busyInThuTrieu: lockedThuTrieuPetIds.has(String(petRow.pet_id ?? petRow.id))
      || Boolean(petRow.busyInThuTrieu),
    injured: Boolean(
      petRow.injured
      || String(petRow.status || '').trim().toLowerCase() === 'injured'
      || (deployRow?.hp_pct != null && Number(deployRow.hp_pct) > 0 && Number(deployRow.hp_pct) < 50 && depStatus === 'idle'),
    ),
    equippedItems: items.map((it) => {
      const idStr = String(it.item_id || it.entity_id || '');
      const eMeta = EQUIPMENT_BY_ID[idStr]
        || V30_VAMPIRE_SIG_DOMAIN_BY_ID[idStr]
        || DOMAIN_BY_ID[idStr]
        || DIVINE_SENSE_BY_ID[idStr]
        || DIVINE_REALM_BY_ID[idStr]
        || null;
      const isSigDomain = Boolean(
        it.is_signature_domain
        || eMeta?.is_signature_domain
        || isVampireSignatureDomainItem(idStr || it),
      );
      const isSig = Boolean(
        it.is_signature
        || eMeta?.is_signature
        || isSigDomain
        || isSignatureRelicItem(idStr || it),
      );
      return {
        item_id: idStr,
        name: String(it.name || eMeta?.item_name || eMeta?.name || idStr || 'Pháp Bảo'),
        category: String(it.category || it.entity_kind || eMeta?.item_type || eMeta?.category || (isSig ? 'signature' : 'weapon')),
        is_signature: isSig,
        ...(isSigDomain ? { is_signature_domain: true } : {}),
        is_unique: Boolean(it.is_unique || eMeta?.is_unique),
      };
    }),
  };
}

async function fetchUserPetsForRealmDefault(pool, userId, seasonId, safeQuery) {
  const uid = String(userId);
  const isTxClient = Boolean(
    pool
    && typeof pool.connect !== 'function'
    && typeof pool.release === 'function',
  );
  let spSeq = 0;
  const runTryQuery = async (sql, params) => {
    if (!pool || typeof pool.query !== 'function') {
      return { ok: false, rows: [] };
    }
    if (!isTxClient) {
      try {
        const res = await pool.query(sql, params);
        return { ok: true, rows: res?.rows || [] };
      } catch {
        return { ok: false, rows: [] };
      }
    }
    spSeq += 1;
    const spName = `sp_realm_pet_${spSeq}`;
    try {
      await pool.query(`SAVEPOINT ${spName};`);
      const res = await pool.query(sql, params);
      await pool.query(`RELEASE SAVEPOINT ${spName};`);
      return { ok: true, rows: res?.rows || [] };
    } catch {
      await pool.query(`ROLLBACK TO SAVEPOINT ${spName};`).catch(() => {});
      await pool.query(`RELEASE SAVEPOINT ${spName};`).catch(() => {});
      return { ok: false, rows: [] };
    }
  };

  const fetchLiveOrMockPets = async () => {
    const liveRes = await runTryQuery(
      `SELECT pet_id, pet_type, pet_name, pet_rarity, is_unique, is_evolved, is_hon_nguyen,
              wallet_lt, level, star, is_active, status
       FROM public.user_pets
       WHERE user_id = $1
         AND COALESCE(status, 'ready') <> 'dead'
         AND (
           is_hon_nguyen = TRUE
           OR is_evolved = TRUE
           OR is_unique = TRUE
           OR pet_rarity IN (
             'Thần Thoại', 'Tối Thượng', 'Tối Thượng Thần Thoại',
             'Tối Thượng Chân Thần', 'Chân Thần', 'Hồn Nguyên', 'mythic'
           )
         )
       ORDER BY is_hon_nguyen DESC, is_evolved DESC, is_unique DESC, is_active DESC, level DESC
       LIMIT 5;`,
      [uid],
    );
    if (liveRes.ok) return liveRes;
    const mockRes = await runTryQuery(
      `SELECT id, pet_type, nickname, rarity, is_unique, is_evolved, is_hon_nguyen, wallet_lt, level, stars
       FROM public.user_pets
       WHERE user_id = $1
         AND (rarity = 'mythic' OR is_unique = TRUE OR is_evolved = TRUE OR is_hon_nguyen = TRUE)
       ORDER BY is_hon_nguyen DESC, is_evolved DESC, is_unique DESC, level DESC
       LIMIT 5;`,
      [uid],
    );
    return mockRes.ok ? mockRes : (typeof safeQuery === 'function' ? { rows: [] } : { rows: [] });
  };

  const fetchLiveOrMockItems = async () => {
    const liveItems = await runTryQuery(
      `SELECT id, item_id, equipped_to_pet, slot, quantity, is_unique, is_evolved, signature_stage
       FROM public.user_pet_items
       WHERE user_id = $1;`,
      [uid],
    );
    if (liveItems.ok) return liveItems;
    const mockNamed = await runTryQuery(
      `SELECT id, item_id, name, category, equipped_to_pet, quantity, is_unique, is_signature
       FROM public.user_items
       WHERE user_id = $1 AND equipped_to_pet IS NOT NULL;`,
      [uid],
    );
    if (mockNamed.ok) return mockNamed;
    return runTryQuery(
      `SELECT id, item_id, equipped_to_pet, quantity, is_unique, is_signature
       FROM public.user_items
       WHERE user_id = $1 AND equipped_to_pet IS NOT NULL;`,
      [uid],
    );
  };

  const fetchLoadouts = () => runTryQuery(
    `SELECT slot_index, pet_id, pet_type, weapon_id, gem_id, soul_id, domain_id, sense_id, realm_id
     FROM public.user_loadouts
     WHERE user_id = $1;`,
    [uid],
  );
  const fetchDomains = () => runTryQuery(
    `SELECT id, entity_kind, entity_id, is_equipped, is_unique, quantity
     FROM public.user_domains
     WHERE user_id = $1;`,
    [uid],
  );
  const fetchDeploys = () => (seasonId
    ? runTryQuery(
        `SELECT * FROM realm.pet_deployments WHERE season_id = $1 AND user_id = $2;`,
        [seasonId, uid],
      )
    : Promise.resolve({ ok: true, rows: [] }));
  const fetchBusyExplorations = () => runTryQuery(
    `SELECT pet_id FROM public.explorer_expeditions WHERE user_id = $1 AND status = 'active';`,
    [uid],
  );
  const fetchLockedMinigames = () => runTryQuery(
    `SELECT active_mode, locked_pet_id, active_run_json FROM public.user_pet_minigames WHERE user_id = $1 LIMIT 1;`,
    [uid],
  );

  let petsRes;
  let itemsRes;
  let loadoutsRes;
  let domainsRes;
  let deployRes;
  let busyExpRes;
  let minigameRes;
  if (isTxClient) {
    petsRes = await fetchLiveOrMockPets();
    itemsRes = await fetchLiveOrMockItems();
    loadoutsRes = await fetchLoadouts();
    domainsRes = await fetchDomains();
    deployRes = await fetchDeploys();
    busyExpRes = await fetchBusyExplorations();
    minigameRes = await fetchLockedMinigames();
  } else {
    [petsRes, itemsRes, loadoutsRes, domainsRes, deployRes, busyExpRes, minigameRes] = await Promise.all([
      fetchLiveOrMockPets(),
      fetchLiveOrMockItems(),
      fetchLoadouts(),
      fetchDomains(),
      fetchDeploys(),
      fetchBusyExplorations(),
      fetchLockedMinigames(),
    ]);
  }
  const busyPetIds = new Set();
  for (const row of (busyExpRes?.rows || [])) {
    if (row?.pet_id != null) busyPetIds.add(String(row.pet_id));
  }
  const lockedThuTrieuPetIds = new Set();
  const lockingModes = new Set(['wave', 'van_du', 'ho_dao']);
  for (const mg of (minigameRes?.rows || [])) {
    const mode = String(mg?.active_mode || '').trim().toLowerCase();
    if (!lockingModes.has(mode)) continue;
    const lockedId = mg?.active_run_json?.locked_pet_id ?? mg?.locked_pet_id;
    if (lockedId != null && Number.isFinite(Number(lockedId)) && Number(lockedId) > 0) {
      lockedThuTrieuPetIds.add(String(lockedId));
    }
  }
  const deployByPetId = new Map();
  for (const d of (deployRes?.rows || [])) {
    deployByPetId.set(String(d.pet_id), d);
  }
  const allItems = itemsRes?.rows || [];
  const allLoadouts = loadoutsRes?.rows || [];
  const allDomains = domainsRes?.rows || [];
  const itemByItemId = new Map();
  for (const it of allItems) {
    if (it?.item_id && !itemByItemId.has(String(it.item_id))) {
      itemByItemId.set(String(it.item_id), it);
    }
  }
  const domainByEntityId = new Map();
  for (const dm of allDomains) {
    if (dm?.entity_id && !domainByEntityId.has(String(dm.entity_id))) {
      domainByEntityId.set(String(dm.entity_id), dm);
    }
  }

  return (petsRes?.rows || [])
    .map((p) => {
      const pidStr = String(p.pet_id ?? p.id);
      const pTypeStr = String(p.pet_type || '');
      const seenItemIds = new Set();
      const matchedItems = [];
      const pushUniqueItem = (entry) => {
        const key = String(entry?.item_id || entry?.entity_id || '').trim();
        if (!key || seenItemIds.has(key)) return;
        seenItemIds.add(key);
        matchedItems.push(entry);
      };

      for (const it of allItems) {
        const eq = String(it?.equipped_to_pet || '');
        if (eq && (eq === pidStr || (pTypeStr && eq === pTypeStr))) {
          pushUniqueItem(it);
        }
      }
      for (const lo of allLoadouts) {
        const matchPid = lo?.pet_id != null && String(lo.pet_id) === pidStr;
        const matchType = lo?.pet_id == null && pTypeStr && String(lo?.pet_type || '') === pTypeStr;
        if (!matchPid && !matchType) continue;
        for (const equipCol of ['weapon_id', 'gem_id', 'soul_id']) {
          const idVal = String(lo[equipCol] || '').trim();
          if (!idVal) continue;
          const row = itemByItemId.get(idVal);
          pushUniqueItem(row || { item_id: idVal, category: equipCol.replace('_id', '') });
        }
        for (const [domCol, kind] of [['domain_id', 'domain'], ['sense_id', 'sense'], ['realm_id', 'realm']]) {
          const idVal = String(lo[domCol] || '').trim();
          if (!idVal) continue;
          const row = domainByEntityId.get(idVal);
          pushUniqueItem(row
            ? { item_id: row.entity_id, category: row.entity_kind || kind, is_unique: row.is_unique }
            : { item_id: idVal, category: kind });
        }
      }
      if (p.is_active === true) {
        for (const dm of allDomains) {
          if (dm?.is_equipped === true && dm.entity_id) {
            pushUniqueItem({
              item_id: dm.entity_id,
              category: dm.entity_kind || 'domain',
              is_unique: dm.is_unique,
            });
          }
        }
      }
      return mapPetRowToRealmSquadEntry(p, matchedItems, deployByPetId.get(pidStr) || null, busyPetIds, lockedThuTrieuPetIds);
    })
    .filter((p) => p.status !== 'dead');
}

async function fetchDefaultRealmState(auth, nodeRole, pool, opts = {}) {
  const seasonRes = await pool.query(
    `SELECT season_id, name, seed, grid_size, capital_q, capital_r, capital_radius, no_base_half,
            current_stage, status, starts_at, ends_at, config_json, updated_at
     FROM realm.seasons
     WHERE status = 'active'
     ORDER BY starts_at DESC
     LIMIT 1;`,
  );
  const season = seasonRes?.rows?.[0] || null;
  let player = null;
  let citadel = null;
  if (season?.season_id) {
    const [playerRes, citadelRes] = await Promise.all([
      pool.query(
        `SELECT * FROM realm.players WHERE season_id = $1 AND user_id = $2 LIMIT 1;`,
        [season.season_id, auth.userId],
      ),
      pool.query(
        `SELECT * FROM realm.citadels WHERE season_id = $1 AND user_id = $2 ORDER BY placed_at ASC LIMIT 1;`,
        [season.season_id, auth.userId],
      ),
    ]);
    player = playerRes?.rows?.[0] || null;
    citadel = citadelRes?.rows?.[0] || null;
  }
  const worldOffsetMs = opts.sandboxMode
    ? Math.floor(Number(season?.config_json?.sandbox_world_offset_ms || 0))
    : 0;
  // C1: Single canonical clock — NEVER add worldOffsetMs twice when getNowMs() already includes it!
  const nowMs = typeof opts.getNowMs === 'function'
    ? Number(opts.getNowMs())
    : (Date.now() + worldOffsetMs);
  const dateKey = getVnDateKeyFromMs(nowMs);
  const weekKey = getVnMondayWeekKey(nowMs);
  const weekStartIso = new Date(Date.parse(`${weekKey}T00:00:00+07:00`)).toISOString();

  if (player) {
    player = { ...player, meta: unwrapPlayerMeta(player.meta) };
  }

  let economy;
  if (player) {
    const pMeta = unwrapPlayerMeta(player.meta);
    const pureTl = Math.max(0, Math.floor(Number(player.tri_linh || 0)));
    const nonBridgeableTl = Math.min(pureTl, getPlayerNonBridgeableTl(pMeta));

    let ledgerGrossTl = 0;
    let ledgerSpentTl = 0;
    const weeklyShopPurchases = {};
    try {
      const [grossRes, spentRes, shopRes] = await Promise.all([
        pool.query(
          `SELECT COALESCE(SUM(tl_delta), 0) AS weekly_gross_tl
           FROM realm.economy_ledger
           WHERE player_id = $1
             AND tl_delta > 0
             AND is_pvp_spoils = FALSE
             AND tx_type NOT IN ('starter_grant_tl', 'lt_deposit_to_tl')
             AND created_at >= $2::timestamptz;`,
          [player.player_id, weekStartIso],
        ),
        pool.query(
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
        ),
        pool.query(
          `SELECT meta->>'item_id' AS item_id,
                  COALESCE(SUM(GREATEST(0, COALESCE((meta->>'qty')::int, 1))), 0) AS bought_qty
           FROM realm.economy_ledger
           WHERE player_id = $1
             AND tx_type = 'web_shop_purchase'
             AND meta->>'week_key' = $2
           GROUP BY meta->>'item_id';`,
          [player.player_id, weekKey],
        ),
      ]);
      ledgerGrossTl = Math.max(0, Math.floor(Number(grossRes?.rows?.[0]?.weekly_gross_tl || 0)));
      ledgerSpentTl = Math.max(0, Math.floor(Number(spentRes?.rows?.[0]?.weekly_spent_tl || 0)));
      for (const row of (shopRes?.rows || [])) {
        if (row?.item_id) {
          weeklyShopPurchases[String(row.item_id)] = Math.max(0, Math.floor(Number(row.bought_qty || 0)));
        }
      }
    } catch {
      // Fallback safely to player.meta counters when optional ledger summary query is unavailable
    }

    const metaGrossValid = !pMeta.weekly_gross_week || pMeta.weekly_gross_week === weekKey;
    const metaGrossTl = metaGrossValid && pMeta.weekly_gross_tl != null
      ? Math.max(0, Math.floor(Number(pMeta.weekly_gross_tl)))
      : 0;
    const metaSpentValid = !pMeta.weekly_spent_week || pMeta.weekly_spent_week === weekKey;
    const metaSpentTl = metaSpentValid && pMeta.weekly_spent_tl != null
      ? Math.max(0, Math.floor(Number(pMeta.weekly_spent_tl)))
      : 0;

    const activitySealPassed = (
      Number(pMeta.discord_age_days ?? 0) >= 30
      && Number(pMeta.bot_age_days ?? 0) >= 14
      && Number(pMeta.active_days_this_week ?? 0) >= 4
    );

    economy = {
      tierId: String(player.econ_tier || 'casual').toLowerCase(),
      pureTl,
      nonBridgeableTl,
      bridgeablePureTl: Math.max(0, pureTl - nonBridgeableTl),
      pvpLootTl: Math.max(0, Math.floor(Number(player.pvp_spoils_tl || 0))),
      claimedWeekLt: player.weekly_lt_week && player.weekly_lt_week !== weekKey
        ? 0
        : Math.max(0, Math.floor(Number(player.weekly_lt_bridged || 0))),
      weeklyGrossTl: Math.max(ledgerGrossTl, metaGrossTl),
      weeklySpentTl: Math.max(ledgerSpentTl, metaSpentTl),
      activitySealPassed,
      depositDailyUsedTl: pMeta.deposit_day_key === dateKey ? Math.max(0, Math.floor(Number(pMeta.deposit_day_tl || 0))) : 0,
      depositDailyCapTl: DEPOSIT_DAILY_CAP_TL,
      depositWeeklyUsedTl: pMeta.deposit_week_key === weekKey ? Math.max(0, Math.floor(Number(pMeta.deposit_week_tl || 0))) : 0,
      depositWeeklyCapTl: DEPOSIT_WEEKLY_CAP_TL,
      starterGrantClaimed: Boolean(pMeta.starter_grant_v28_claimed),
      weeklyShopPurchases,
    };
  } else {
    economy = {
      tierId: 'casual',
      pureTl: 0,
      nonBridgeableTl: 0,
      bridgeablePureTl: 0,
      pvpLootTl: 0,
      claimedWeekLt: 0,
      weeklyGrossTl: 0,
      weeklySpentTl: 0,
      activitySealPassed: false,
      depositDailyUsedTl: 0,
      depositDailyCapTl: DEPOSIT_DAILY_CAP_TL,
      depositWeeklyUsedTl: 0,
      depositWeeklyCapTl: DEPOSIT_WEEKLY_CAP_TL,
      starterGrantClaimed: false,
      weeklyShopPurchases: {},
    };
  }

  const seasonState = getSeasonAndDaylightState(nowMs, {
    ...(season?.starts_at ? { seasonStartedAt: season.starts_at } : {}),
  });
  const stageTimeline = buildSeasonStageTimeline(season, nowMs);
  const currentStage = stageTimeline.currentStage;
  const worldClock = {
    timeOfDay: seasonState.isNight ? 'night' : 'day',
    isNight: Boolean(seasonState.isNight),
    season: seasonState.season,
    hourUtc7: seasonState.hourUtc7,
    dayInSeason: Math.max(1, Number(seasonState.dayInSeason || 0) + 1),
    serverNowMs: nowMs,
  };

  const shieldState = player ? getPlayerShieldState(player, nowMs) : { active: false, remainingMs: 0 };
  const newbieShieldRemainingMs = shieldState.active ? shieldState.remainingMs : 0;
  const myOwnerName = auth.globalName || auth.username || player?.display_name || player?.meta?.owner_name || null;

  if (player?.player_id && myOwnerName && (!player.display_name || player.meta?.owner_name !== myOwnerName)) {
    pool.query(
      `UPDATE realm.players
       SET display_name = $1::text,
           meta = COALESCE(meta, '{}'::jsonb) || jsonb_build_object('owner_name', $1::text),
           updated_at = NOW()
       WHERE player_id = $2;`,
      [String(myOwnerName).slice(0, 48), player.player_id],
    ).catch(() => {});
  }

  let otherCitadels = [];
  let facilities = [];
  let allSeasonTilesRows = [];
  let myOutpostRows = [];
  let otherOutpostRows = [];
  let allOutpostTileRows = [];
  let marches = [];
  let activeMarchRows = [];
  let pets = [];
  let labyrinthState = {
    lastChestClaimedAt: null,
    chestOnCooldown: false,
    nextChestAvailableAt: null,
    chestCooldownRemainingMs: 0,
    isOpen: false,
    pendingRevenueTl: 0,
  };
  let vassalsList = [];
  let vassalsCount = 0;
  let overlordName = null;
  let incomingHostileMarches = [];
  const recentEvents = [];
  const armyUnits = {
    infantry: 0,
    cavalry: 0,
    archer: 0,
    shield: 0,
    mage: 0,
    beast_tamer: 0,
    scout: 0,
    siege: 0,
    worker: 0,
  };
  const woundedUnits = {};
  if (season?.season_id) {
    const safeQuery = (sql, params) => Promise.resolve()
      .then(() => pool.query(sql, params))
      .catch(() => ({ rows: [] }));
    let [
      othersRes, facRes, allTilesRes, marchRes, armyRes, labRes, hostileRes, vassalsRes,
      myOutpostsRes, otherOutpostsRes, outpostTilesRes,
    ] = await Promise.all([
      safeQuery(
        `SELECT c.citadel_id, c.user_id, c.name, c.center_q, c.center_r, c.level,
                c.def_power, c.hp, c.max_hp, c.stability, c.biome_id, c.buildings_json,
                p.newbie_shield_until, p.display_name, p.meta->>'owner_name' AS meta_owner_name
         FROM realm.citadels c
         LEFT JOIN realm.players p ON p.player_id = c.player_id
         WHERE c.season_id = $1 AND c.user_id <> $2
         ORDER BY c.placed_at ASC
         LIMIT 200;`,
        [season.season_id, auth.userId],
      ),
      citadel?.citadel_id
        ? safeQuery(
            `SELECT q, r, slot_index, building_id, building_level
             FROM realm.citadel_tiles
             WHERE citadel_id = $1
             ORDER BY q ASC, r ASC, slot_index ASC;`,
            [citadel.citadel_id],
          )
        : Promise.resolve({ rows: [] }),
      safeQuery(
        `SELECT citadel_id, q, r, slot_index, building_id, building_level
         FROM realm.citadel_tiles
         WHERE season_id = $1
         ORDER BY citadel_id ASC, q ASC, r ASC, slot_index ASC;`,
        [season.season_id],
      ),
      player?.player_id
        ? safeQuery(
            `SELECT *
             FROM realm.marches
             WHERE season_id = $1 AND player_id = $2 AND status IN ('marching', 'returning', 'retreating', 'camping')
             ORDER BY started_at DESC
             LIMIT 30;`,
            [season.season_id, player.player_id],
          )
        : Promise.resolve({ rows: [] }),
      citadel?.citadel_id
        ? safeQuery(
            `SELECT unit_type, count, wounded, train_level
             FROM realm.army_units
             WHERE citadel_id = $1;`,
            [citadel.citadel_id],
          )
        : Promise.resolve({ rows: [] }),
      citadel?.citadel_id
        ? safeQuery(
            `SELECT * FROM realm.labyrinths WHERE citadel_id = $1 LIMIT 1;`,
            [citadel.citadel_id],
          )
        : Promise.resolve({ rows: [] }),
      player?.player_id && citadel?.citadel_id
        ? safeQuery(
            `SELECT *
             FROM realm.marches
             WHERE season_id = $1 AND player_id <> $2
               AND mission_type IN ('siege', 'pet_skirmish')
               AND status IN ('marching', 'retreating')
             ORDER BY eta_at ASC
             LIMIT 30;`,
            [season.season_id, player.player_id],
          )
        : Promise.resolve({ rows: [] }),
      player?.player_id
        ? safeQuery(
            `SELECT p.player_id, p.user_id, p.display_name, p.meta,
                    c.citadel_id, c.name AS citadel_name, c.center_q, c.center_r
             FROM realm.players p
             LEFT JOIN realm.citadels c ON c.player_id = p.player_id
             WHERE p.season_id = $1 AND p.vassal_lord_id = $2
             ORDER BY p.updated_at DESC;`,
            [season.season_id, player.player_id],
          )
        : Promise.resolve({ rows: [] }),
      safeQuery(
        `SELECT * FROM realm.outposts
         WHERE season_id = $1 AND user_id = $2
         ORDER BY created_at ASC
         LIMIT 20;`,
        [season.season_id, auth.userId],
      ),
      safeQuery(
        `SELECT o.*, p.alliance_id, p.display_name, p.meta->>'owner_name' AS meta_owner_name,
                p.meta->>'clan_id' AS meta_clan_id
         FROM realm.outposts o
         LEFT JOIN realm.players p ON p.player_id = o.player_id
         WHERE o.season_id = $1 AND o.user_id <> $2
         ORDER BY o.created_at ASC
         LIMIT 200;`,
        [season.season_id, auth.userId],
      ),
      safeQuery(
        `SELECT outpost_id, q, r, slot_index, building_id, building_level
         FROM realm.outpost_tiles
         WHERE season_id = $1
         ORDER BY outpost_id ASC, q ASC, r ASC, slot_index ASC;`,
        [season.season_id],
      ),
    ]);

    myOutpostRows = myOutpostsRes?.rows || [];
    otherOutpostRows = otherOutpostsRes?.rows || [];
    allOutpostTileRows = outpostTilesRes?.rows || [];

    allSeasonTilesRows = allTilesRes?.rows || [];
    const mapVassalRows = (rows) => (rows || []).map((vr) => {
      const vm = unwrapPlayerMeta(vr.meta);
      return {
        playerId: vr.player_id,
        userId: vr.user_id,
        ownerName: vr.display_name || vm.owner_name || vr.citadel_name || 'Chư Hầu',
        citadelName: vr.citadel_name || 'Thành Chư Hầu',
        q: vr.center_q != null ? Number(vr.center_q) : null,
        r: vr.center_r != null ? Number(vr.center_r) : null,
        tributePct: Math.max(15, Math.min(20, Number(vm.tribute_pct || 15))),
      };
    });
    vassalsList = mapVassalRows(vassalsRes?.rows);
    vassalsCount = vassalsList.length;

    const curRecruitQ = Array.isArray(citadel?.buildings_json?.recruit_queue)
      ? citadel.buildings_json.recruit_queue
      : [];
    const curRefineQ = Array.isArray(citadel?.buildings_json?.refine_queue)
      ? citadel.buildings_json.refine_queue
      : [];
    const rawActiveMarches = marchRes?.rows || [];
    const rawHostileMarches = hostileRes?.rows || [];
    const lastFarmAccrualMs = citadel?.buildings_json?.last_farm_accrual_at
      ? Date.parse(citadel.buildings_json.last_farm_accrual_at)
      : (citadel?.placed_at ? Date.parse(citadel.placed_at) : 0);
    const farmAccrualElapsedMs = Number.isFinite(lastFarmAccrualMs) && lastFarmAccrualMs > 0
      ? Math.max(0, nowMs - lastFarmAccrualMs)
      : 0;
    const hasFarmAccrualDue = Boolean(citadel?.citadel_id && farmAccrualElapsedMs >= 300_000);
    const hasMaturedRecruit = curRecruitQ.some((j) => j?.readyAt && Date.parse(j.readyAt) <= nowMs);
    const hasMaturedRefine = curRefineQ.some((j) => j?.readyAt && Date.parse(j.readyAt) <= nowMs);
    const AUTO_CONVOY_RETRY_COOLDOWN_MS = 10 * 60 * 1000;
    // Align strictly with dueRes (which settles only player_id = txPlayer.player_id active marches)
    // so foreign overdue hostile marches never trigger per-poll empty FOR UPDATE transactions.
    const hasOverdueMarch = rawActiveMarches.some(
      (m) => m?.eta_at
        && Date.parse(m.eta_at) <= nowMs
        && (!m.player_id || String(m.player_id) === String(player?.player_id || ''))
        && (!m.status || ['marching', 'returning', 'retreating', 'camping'].includes(String(m.status))),
    );

    const hasOutpostTickDue = (myOutpostRows || []).some((op) => {
      if (!op) return false;
      const lastAccMs = op.meta?.last_accrual_at ? Date.parse(op.meta.last_accrual_at) : (op.updated_at ? Date.parse(op.updated_at) : 0);
      const lastUpMs = op.last_upkeep_at ? Date.parse(op.last_upkeep_at) : 0;
      const dueAcc = op.status !== 'ruined' && Number.isFinite(lastAccMs) && lastAccMs > 0 && nowMs - lastAccMs >= 300_000;
      const dueUp = op.status !== 'ruined' && Number.isFinite(lastUpMs) && lastUpMs > 0 && nowMs - lastUpMs >= 86_400_000;
      const ruinedAtMs = op.ruined_at ? Date.parse(op.ruined_at) : (op.meta?.ruined_at ? Date.parse(op.meta.ruined_at) : (op.updated_at ? Date.parse(op.updated_at) : 0));
      const hasResidualGar = op.garrison_json && typeof op.garrison_json === 'object'
        && Object.values(op.garrison_json).some((v) => Math.floor(Number(v || 0)) > 0);
      const dueRuinClean = op.status === 'ruined' && (
        hasResidualGar
        || (Number.isFinite(ruinedAtMs) && ruinedAtMs > 0 && (nowMs - ruinedAtMs) >= OUTPOST_CONSTANTS.RUIN_CLEANUP_HOURS * 3_600_000)
      );
      const acCfg = op.auto_convoy_json && typeof op.auto_convoy_json === 'object' ? op.auto_convoy_json : null;
      const acIntervalH = OUTPOST_CONSTANTS.AUTO_CONVOY_INTERVALS_HOURS.includes(Math.floor(Number(acCfg?.intervalHours)))
        ? Math.floor(Number(acCfg.intervalHours))
        : 6;
      const acLastRunMs = acCfg?.lastRunAt ? Date.parse(acCfg.lastRunAt) : 0;
      const acLastCheckMs = acCfg?.lastCheckAt ? Date.parse(acCfg.lastCheckAt) : 0;
      const acIntervalDue = !Number.isFinite(acLastRunMs) || acLastRunMs <= 0 || (nowMs - acLastRunMs) >= acIntervalH * 3_600_000;
      const acRetryCooldownReady = !Number.isFinite(acLastCheckMs) || acLastCheckMs <= 0 || (nowMs - acLastCheckMs) >= AUTO_CONVOY_RETRY_COOLDOWN_MS;
      const dueAutoConvoy = Boolean(
        op.status === 'active'
        && acCfg?.enabled
        && currentStage >= OUTPOST_CONSTANTS.AUTO_CONVOY_MIN_STAGE
        && acIntervalDue
        && acRetryCooldownReady,
      );
      return dueAcc || dueUp || dueRuinClean || dueAutoConvoy;
    });

    if ((hasFarmAccrualDue || hasMaturedRecruit || hasMaturedRefine || hasOverdueMarch || hasOutpostTickDue) && player?.player_id && citadel?.citadel_id && typeof pool?.connect === 'function') {
      const nowIso = new Date(nowMs).toISOString();
      const deferredPermadeaths = [];
      try {
        await withRealmTransaction(async (tx) => {
          const [pLock, cLock] = await Promise.all([
            tx.query(`SELECT * FROM realm.players WHERE player_id = $1 LIMIT 1 FOR UPDATE;`, [player.player_id]),
            tx.query(`SELECT * FROM realm.citadels WHERE citadel_id = $1 LIMIT 1 FOR UPDATE;`, [citadel.citadel_id]),
          ]);
          const txPlayer = pLock?.rows?.[0];
          const txCitadel = cLock?.rows?.[0];
          if (!txPlayer || !txCitadel) return;

          const bJson = (txCitadel.buildings_json && typeof txCitadel.buildings_json === 'object')
            ? { ...txCitadel.buildings_json }
            : {};
          const inv = (txCitadel.inventory_json && typeof txCitadel.inventory_json === 'object')
            ? { ...txCitadel.inventory_json }
            : {};
          let foodStockVal = Math.max(0, Math.floor(Number(txCitadel.food_stock ?? 0)));
          let waterStockVal = Math.max(0, Math.floor(Number(txCitadel.water_stock ?? 0)));
          let citadelDirty = false;
          let playerTl = Math.max(0, Math.floor(Number(txPlayer.tri_linh || 0)));
          let playerPvpSpoils = Math.max(0, Math.floor(Number(txPlayer.pvp_spoils_tl || 0)));
          let pMeta = unwrapPlayerMeta(txPlayer.meta);
          let playerDirty = false;

          // 0. Passive Farm / Livestock / Well accrual
          if (hasFarmAccrualDue) {
            const elapsedH = farmAccrualElapsedMs / 3_600_000;
            const farmAcc = computeFarmAndWaterYield(txCitadel, facRes?.rows || [], seasonState.season, elapsedH, Number(season?.seed) || 202628);
            if (farmAcc.foodGain > 0 || farmAcc.waterGain > 0 || Object.keys(farmAcc.rawGains).length > 0) {
              foodStockVal = Math.min(50000, foodStockVal + farmAcc.foodGain);
              waterStockVal = Math.min(50000, waterStockVal + farmAcc.waterGain);
              for (const [rk, rv] of Object.entries(farmAcc.rawGains)) {
                inv[rk] = Math.max(0, Math.floor(Number(inv[rk] || 0))) + rv;
              }
              bJson.last_farm_accrual_at = nowIso;
              citadelDirty = true;
            } else if (!bJson.last_farm_accrual_at) {
              bJson.last_farm_accrual_at = nowIso;
              citadelDirty = true;
            }
          }

          // 0b. Phase 3.0B Outpost Lazy Production, Upkeep/Decay/Ruin Cleanup (with garrison evacuation!) & Stage 2+ Auto-Convoy
          if (hasOutpostTickDue && myOutpostRows.length > 0) {
            const opLockRes = await tx.query(
              `SELECT * FROM realm.outposts WHERE season_id = $1 AND user_id = $2 FOR UPDATE;`,
              [season.season_id, auth.userId],
            );
            for (const op of (opLockRes?.rows || [])) {
              const prevStatus = op.status;
              const opTiles = allOutpostTileRows.filter((t) => String(t.outpost_id) === String(op.outpost_id));
              const upRes = settleOutpostUpkeepAndDecay(op, { tri_linh: playerTl, pvp_spoils_tl: playerPvpSpoils }, nowMs);
              let opChanged = Boolean(upRes.upkeepChargedTl > 0 || upRes.status !== prevStatus);
              if (upRes.upkeepChargedTl > 0) {
                const takePvp = Math.min(playerPvpSpoils, upRes.upkeepChargedTl);
                playerPvpSpoils -= takePvp;
                playerTl = Math.max(0, playerTl - (upRes.upkeepChargedTl - takePvp));
                playerDirty = true;
              }
              if (upRes.evacuatedGarrison && Object.keys(upRes.evacuatedGarrison).length > 0) {
                await creditCitadelUnits(tx, txCitadel, txPlayer.player_id, season.season_id, upRes.evacuatedGarrison, nowIso);
                opChanged = true;
                recentEvents.push(`Tiền Đồn ${op.name} suy tàn thành phế tích — quân đồn trú đã rút an toàn về Thành Chính!`);
              }
              if (upRes.shouldCleanup) {
                await tx.query(`DELETE FROM realm.outpost_tiles WHERE outpost_id = $1;`, [op.outpost_id]);
                await tx.query(`DELETE FROM realm.outposts WHERE outpost_id = $1;`, [op.outpost_id]);
                recentEvents.push(`Phế tích Tiền Đồn ${op.name} đã tự dọn sạch sau 24 giờ.`);
                continue;
              }
              const lastAccMs = op.meta?.last_accrual_at ? Date.parse(op.meta.last_accrual_at) : (op.updated_at ? Date.parse(op.updated_at) : nowMs);
              const opElapsedH = Number.isFinite(lastAccMs) ? Math.max(0, Math.min(24, (nowMs - lastAccMs) / 3_600_000)) : 0;
              let opFood = Math.max(0, Math.floor(Number(op.food_stock || 0)));
              let opWater = Math.max(0, Math.floor(Number(op.water_stock || 0)));
              const opInv = { ...(op.inventory_json && typeof op.inventory_json === 'object' ? op.inventory_json : {}) };
              const opMeta = { ...(op.meta && typeof op.meta === 'object' ? op.meta : {}) };
              let rawCurTotal = Object.entries(opInv).filter(([k]) => k.startsWith('raw_')).reduce((s, [, v]) => s + Math.max(0, Math.floor(Number(v || 0))), 0);
              if (opElapsedH >= 0.08 && op.status !== 'ruined') {
                const prod = computeOutpostProduction(op, opTiles, seasonState, opElapsedH, { seasonSeed: Number(season?.seed) || 202628 });
                opFood = Math.max(0, Math.min(prod.foodCap, opFood - prod.spoilageLostFood + prod.foodGain));
                opWater = Math.max(0, Math.min(prod.waterCap, opWater + prod.waterGain));
                for (const [rk, rv] of Object.entries(prod.rawGains)) {
                  const room = Math.max(0, prod.rawCap - rawCurTotal);
                  const add = Math.min(room, rv);
                  if (add > 0) {
                    opInv[rk] = Math.max(0, Math.floor(Number(opInv[rk] || 0))) + add;
                    rawCurTotal += add;
                  }
                }
                opMeta.last_accrual_at = nowIso;
                opChanged = true;
              }
              if (opChanged) {
                await tx.query(
                  `UPDATE realm.outposts
                   SET status = $1, hp = $2, def_power = $3, food_stock = $4, water_stock = $5,
                       inventory_json = $6::jsonb, garrison_json = $7::jsonb, last_upkeep_at = $8::timestamptz,
                       ruined_at = $9::timestamptz, meta = $10::jsonb, updated_at = $11::timestamptz
                   WHERE outpost_id = $12;`,
                  [op.status, op.hp, op.def_power, opFood, opWater, JSON.stringify(opInv), JSON.stringify(op.garrison_json || {}), op.last_upkeep_at, op.ruined_at || null, JSON.stringify(opMeta), nowIso, op.outpost_id],
                );
              }

              // Stage 2+ Auto-Convoy evaluation respecting 25% source safety floor & configured direction (`to_citadel` vs `to_outpost`)
              const txAcCfg = op.auto_convoy_json && typeof op.auto_convoy_json === 'object' ? op.auto_convoy_json : null;
              const txAcIntervalH = OUTPOST_CONSTANTS.AUTO_CONVOY_INTERVALS_HOURS.includes(Math.floor(Number(txAcCfg?.intervalHours)))
                ? Math.floor(Number(txAcCfg.intervalHours))
                : 6;
              const txAcLastRunMs = txAcCfg?.lastRunAt ? Date.parse(txAcCfg.lastRunAt) : 0;
              const txAcLastCheckMs = txAcCfg?.lastCheckAt ? Date.parse(txAcCfg.lastCheckAt) : 0;
              const txAcIntervalDue = !Number.isFinite(txAcLastRunMs) || txAcLastRunMs <= 0 || (nowMs - txAcLastRunMs) >= txAcIntervalH * 3_600_000;
              const txAcCooldownReady = !Number.isFinite(txAcLastCheckMs) || txAcLastCheckMs <= 0 || (nowMs - txAcLastCheckMs) >= AUTO_CONVOY_RETRY_COOLDOWN_MS;
              if (op.status === 'active' && txAcCfg?.enabled && currentStage >= OUTPOST_CONSTANTS.AUTO_CONVOY_MIN_STAGE && txAcIntervalDue && txAcCooldownReady) {
                const specs = getOutpostSpecs(op.specialty, op.level, opTiles, { q: op.center_q, r: op.center_r });
                const acDir = String(op.auto_convoy_json?.direction || 'to_citadel');
                let acSourceStock;
                let acDestCaps;
                let acBusyMarchRows = null;
                if (acDir === 'to_outpost') {
                  const [citArmyRes, citBusyRes] = await Promise.all([
                    tx.query(`SELECT unit_type, count FROM realm.army_units WHERE citadel_id = $1;`, [txCitadel.citadel_id]),
                    tx.query(
                      `SELECT units_json, cargo_json, carts_count, from_outpost_id FROM realm.marches
                       WHERE season_id = $1 AND player_id = $2 AND status IN ('marching', 'returning', 'retreating', 'camping');`,
                      [season.season_id, txPlayer.player_id],
                    ),
                  ]);
                  acBusyMarchRows = citBusyRes?.rows || [];
                  const citFreeUnits = {};
                  const { busyUnits: citBusy } = computeBusyResourcesFromMarches(acBusyMarchRows);
                  for (const r of (citArmyRes?.rows || [])) {
                    citFreeUnits[r.unit_type] = Math.max(0, Math.floor(Number(r.count || 0)) - (citBusy[r.unit_type] || 0));
                  }
                  acSourceStock = {
                    food: foodStockVal,
                    water: waterStockVal,
                    capFood: Math.max(foodStockVal, 1000),
                    capWater: Math.max(waterStockVal, 1000),
                    capRaw: 0,
                    items: inv,
                    availableUnits: citFreeUnits,
                  };
                  acDestCaps = {
                    foodRoom: Math.max(0, specs.foodCap - opFood),
                    waterRoom: Math.max(0, specs.waterCap - opWater),
                    rawRoom: Math.max(0, specs.rawCap - rawCurTotal),
                  };
                } else {
                  acSourceStock = {
                    food: opFood,
                    water: opWater,
                    capFood: specs.foodCap,
                    capWater: specs.waterCap,
                    capRaw: specs.rawCap,
                    items: opInv,
                    availableUnits: op.garrison_json || {},
                  };
                  acDestCaps = {
                    foodRoom: Math.max(0, 50000 - foodStockVal),
                    waterRoom: Math.max(0, 50000 - waterStockVal),
                  };
                }
                const acEval = evaluateAutoConvoyDispatch(op, acSourceStock, acDestCaps, { stage: currentStage }, nowMs);
                if (acEval.shouldDispatch) {
                  let acBusyWagons = 0;
                  let acBusyBoats = 0;
                  if (acEval.payload.wagonsCount > 0 || acEval.payload.useLinhChu) {
                    const busyRows = acBusyMarchRows || (await tx.query(
                      `SELECT units_json, cargo_json, carts_count, from_outpost_id FROM realm.marches
                       WHERE season_id = $1 AND player_id = $2 AND status IN ('marching', 'returning', 'retreating', 'camping');`,
                      [season.season_id, txPlayer.player_id],
                    ))?.rows || [];
                    const busyVehicles = computeBusyResourcesFromMarches(busyRows);
                    acBusyWagons = busyVehicles.busyWagons;
                    acBusyBoats = busyVehicles.busyBoats;
                  }
                  const freeAcBoats = Math.max(0, Math.floor(Number(inv.boat || 0)) - acBusyBoats);
                  const freeAcWagons = Math.max(0, Math.floor(Number(inv.wagon || 0)) - acBusyWagons);
                  const acUseLinhChu = Boolean(acEval.payload.useLinhChu && currentStage >= 2 && freeAcBoats > 0);
                  const acWagonsCount = acUseLinhChu
                    ? 0
                    : Math.min(Math.max(0, Math.min(3, Math.floor(Number(acEval.payload.wagonsCount || 0)))), freeAcWagons);
                  const acTotalUnits = (acEval.payload.units || []).reduce((s, u) => s + Math.max(0, Math.floor(Number(u.count || 0))), 0);
                  const acItemCap = acUseLinhChu ? acTotalUnits * 5 : acTotalUnits + acWagonsCount * 100;
                  const cappedAcItems = {};
                  let remAcItemCap = Math.max(0, Math.floor(acItemCap));
                  let cappedAcItemTotal = 0;
                  for (const [ik, iqRaw] of Object.entries(acEval.payload.items || {})) {
                    if (remAcItemCap <= 0) break;
                    const iq = Math.max(0, Math.floor(Number(iqRaw || 0)));
                    if (iq <= 0) continue;
                    const take = Math.min(iq, remAcItemCap);
                    if (take > 0) {
                      cappedAcItems[ik] = take;
                      remAcItemCap -= take;
                      cappedAcItemTotal += take;
                    }
                  }
                  if (acEval.payload.food <= 0 && acEval.payload.water <= 0 && cappedAcItemTotal <= 0) {
                    const nextAc = {
                      ...op.auto_convoy_json,
                      lastCheckAt: nowIso,
                      lastSkipReason: 'INSUFFICIENT_CARGO_CAPACITY',
                    };
                    await tx.query(
                      `UPDATE realm.outposts SET auto_convoy_json = $1::jsonb, updated_at = $2::timestamptz WHERE outpost_id = $3;`,
                      [JSON.stringify(nextAc), nowIso, op.outpost_id],
                    );
                  } else {
                    const convoyParams = acDir === 'to_outpost'
                      ? {
                          seasonId: season.season_id,
                          toOutpostId: op.outpost_id,
                          food: acEval.payload.food,
                          water: acEval.payload.water,
                          items: cappedAcItems,
                          units: acEval.payload.units,
                          wagonsCount: acWagonsCount,
                          useLinhChu: acUseLinhChu,
                        }
                      : {
                          seasonId: season.season_id,
                          fromOutpostId: op.outpost_id,
                          food: acEval.payload.food,
                          water: acEval.payload.water,
                          items: cappedAcItems,
                          units: acEval.payload.units,
                          wagonsCount: acWagonsCount,
                          useLinhChu: acUseLinhChu,
                        };
                    const dispAc = await dispatchOutpostConvoy(tx, auth.userId, convoyParams, nowMs);
                    if (acDir === 'to_outpost' && dispAc?.transferred) {
                      // Sync local buffered Citadel stock so final flush never overwrites the debited convoy supplies & march rations!
                      const depF = Math.max(0, Math.floor(Number(dispAc.departureSupplies?.food || 0)));
                      const depW = Math.max(0, Math.floor(Number(dispAc.departureSupplies?.water || 0)));
                      foodStockVal = Math.max(0, foodStockVal - Math.max(0, Math.floor(Number(dispAc.transferred.food || 0))) - depF);
                      waterStockVal = Math.max(0, waterStockVal - Math.max(0, Math.floor(Number(dispAc.transferred.water || 0))) - depW);
                      for (const [ik, iq] of Object.entries(dispAc.transferred.items || {})) {
                        inv[ik] = Math.max(0, Math.floor(Number(inv[ik] || 0)) - Math.max(0, Math.floor(Number(iq || 0))));
                      }
                    }
                    const nextAc = { ...op.auto_convoy_json, lastRunAt: nowIso, lastCheckAt: nowIso };
                    await tx.query(
                      `UPDATE realm.outposts SET auto_convoy_json = $1::jsonb, updated_at = $2::timestamptz WHERE outpost_id = $3;`,
                      [JSON.stringify(nextAc), nowIso, op.outpost_id],
                    );
                  }
                } else {
                  // Stamp 10-minute retry cooldown so subsequent 5s polls do not spin empty FOR UPDATE transactions
                  const nextAc = {
                    ...op.auto_convoy_json,
                    lastCheckAt: nowIso,
                    lastSkipReason: acEval.reason || 'SKIPPED',
                  };
                  await tx.query(
                    `UPDATE realm.outposts SET auto_convoy_json = $1::jsonb, updated_at = $2::timestamptz WHERE outpost_id = $3;`,
                    [JSON.stringify(nextAc), nowIso, op.outpost_id],
                  );
                }
              }
            }
          }

          // 1. Settle matured recruit_queue
          const rq = Array.isArray(bJson.recruit_queue) ? bJson.recruit_queue : [];
          if (rq.length > 0) {
            const pendingRq = [];
            for (const job of rq) {
              const readyMs = job?.readyAt ? Date.parse(job.readyAt) : 0;
              if (Number.isFinite(readyMs) && readyMs <= nowMs) {
                const ut = String(job.unitType || '').trim();
                const qty = Math.max(1, Math.floor(Number(job.qty || 1)));
                if (ut === 'wagon' || ut === 'boat') {
                  inv[ut] = Math.min(3, Math.max(0, Math.floor(Number(inv[ut] || 0))) + qty);
                } else if (ut) {
                  await tx.query(
                    `INSERT INTO realm.army_units (
                       unit_stack_id, season_id, player_id, citadel_id, unit_type, count, wounded, train_level, updated_at
                     )
                     VALUES ($1, $2, $3, $4, $5, $6, 0, 0, $7::timestamptz)
                     ON CONFLICT (citadel_id, unit_type)
                     DO UPDATE SET count = realm.army_units.count + EXCLUDED.count, updated_at = EXCLUDED.updated_at;`,
                    [`stack_${txCitadel.citadel_id}_${ut}`, season.season_id, txPlayer.player_id, txCitadel.citadel_id, ut, qty, nowIso],
                  );
                }
                recentEvents.push(`Huấn luyện hoàn tất: +${qty} ${job.label || ut} đã nhập ngũ!`);
                citadelDirty = true;
              } else {
                pendingRq.push(job);
              }
            }
            if (pendingRq.length !== rq.length) {
              bJson.recruit_queue = pendingRq;
              citadelDirty = true;
            }
          }

          // 2. Settle matured refine_queue
          const fq = Array.isArray(bJson.refine_queue) ? bJson.refine_queue : [];
          if (fq.length > 0) {
            const pendingFq = [];
            for (const job of fq) {
              const readyMs = job?.readyAt ? Date.parse(job.readyAt) : 0;
              if (Number.isFinite(readyMs) && readyMs <= nowMs) {
                const refId = String(job.refinedItemId || '').trim();
                const qty = Math.max(1, Math.floor(Number(job.qty || 1)));
                if (refId) {
                  inv[refId] = Math.max(0, Math.floor(Number(inv[refId] || 0))) + qty;
                  if (FOOD_REF_IDS.has(refId)) foodStockVal += qty;
                  if (refId === 'ref_26_nuoc_sach_dong_binh') waterStockVal += qty;
                }
                recentEvents.push(`Lò Tinh Luyện hoàn tất: +${qty} ${job.itemName || refId} đã nhập Kho Thành!`);
                citadelDirty = true;
              } else {
                pendingFq.push(job);
              }
            }
            if (pendingFq.length !== fq.length) {
              bJson.refine_queue = pendingFq;
              citadelDirty = true;
            }
          }

          // 3. Settle overdue marches (harvest, trade caravan, siege, pet skirmish, returning, normal)
          const dueRes = await tx.query(
            `SELECT * FROM realm.marches
             WHERE season_id = $1 AND player_id = $2
               AND status IN ('marching', 'returning', 'retreating', 'camping')
               AND eta_at <= $3::timestamptz
             FOR UPDATE;`,
            [season.season_id, txPlayer.player_id, nowIso],
          );

          const creditTradeReturnToPlayer = async (tradeRet, marchIdForLedger) => {
            const grossEarned = Math.max(0, Math.floor(Number(tradeRet?.actualPureTl ?? tradeRet?.earnedPureTl ?? 0)));
            let tributePaid = 0;
            if (grossEarned > 0 && txPlayer.vassal_lord_id) {
              const tPct = Math.max(15, Math.min(20, Number(pMeta.tribute_pct || 15)));
              tributePaid = Math.floor((grossEarned * tPct) / 100);
              if (tributePaid > 0 && !String(txPlayer.vassal_lord_id).startsWith('npc_city_')) {
                await tx.query(
                  `UPDATE realm.players SET tri_linh = tri_linh + $1, updated_at = $2::timestamptz WHERE player_id = $3;`,
                  [tributePaid, nowIso, String(txPlayer.vassal_lord_id)],
                );
                await tx.query(
                  `INSERT INTO realm.economy_ledger (ledger_id, season_id, player_id, tx_type, tl_delta, lt_delta, is_pvp_spoils, meta, created_at)
                   VALUES ($1, $2, $3, 'vassal_tribute_income', $4, 0, FALSE, $5::jsonb, $6::timestamptz)
                   ON CONFLICT (ledger_id) DO NOTHING;`,
                  [`trib_${marchIdForLedger}`, season.season_id, String(txPlayer.vassal_lord_id), tributePaid, JSON.stringify({ from: txPlayer.player_id, tributePct: tPct }), nowIso],
                );
              }
            }
            const earned = Math.max(0, grossEarned - tributePaid);
            // A8: Increment trade city favorability +5 (capped at 100) on successful trade settlement
            if (tradeRet?.biomeId !== undefined && tradeRet?.biomeId !== null) {
              const bKey = String(tradeRet.biomeId);
              const favMap = { ...(pMeta.city_favorability || {}) };
              const prevFav = Object.hasOwn(favMap, bKey) && Number.isFinite(Number(favMap[bKey]))
                ? Math.floor(Number(favMap[bKey]))
                : DEFAULT_CITY_FAVORABILITY;
              favMap[bKey] = Math.min(100, prevFav + 5);
              pMeta.city_favorability = favMap;
              playerDirty = true;
            }
            if (earned > 0) {
              playerTl += earned;
              const prevGross = pMeta.weekly_gross_week === weekKey
                ? Math.max(0, Math.floor(Number(pMeta.weekly_gross_tl || 0)))
                : 0;
              pMeta.weekly_gross_week = weekKey;
              pMeta.weekly_gross_tl = prevGross + earned;
              playerDirty = true;
              await tx.query(
                `INSERT INTO realm.economy_ledger (ledger_id, season_id, player_id, tx_type, tl_delta, lt_delta, is_pvp_spoils, meta, created_at)
                 VALUES ($1, $2, $3, 'trade_caravan_settled', $4, 0, FALSE, $5::jsonb, $6::timestamptz)
                 ON CONFLICT (ledger_id) DO NOTHING;`,
                [
                  `caravan_${marchIdForLedger}`,
                  season.season_id,
                  txPlayer.player_id,
                  earned,
                  JSON.stringify({ ...tradeRet, tributePaid }),
                  nowIso,
                ],
              );
            }
            const tribTxt = tributePaid > 0 ? ` (cống nạp Chư Hầu -${tributePaid.toLocaleString('vi-VN')} TL)` : '';
            if (tradeRet?.ambushed) {
              const stolenVal = Math.max(0, Math.floor(Number(tradeRet.stolenTl || 0)));
              recentEvents.push(
                `Đoàn thương bị Sơn Tặc phục kích mất ${stolenVal.toLocaleString('vi-VN')} TL! Thực nhận ${earned.toLocaleString('vi-VN')} TL${tribTxt}.`,
              );
            } else {
              recentEvents.push(
                `Đoàn Thương từ ${tradeRet?.cityName || 'Thành Thương'} đã về Thành: +${earned.toLocaleString('vi-VN')} Tri Linh sạch (+5 Thiện Cảm)${tribTxt}!`,
              );
            }
          };

          // Unified Fix Round 2 helpers: conserve 100% of outpost-origin troops, supplies & loot across all return paths
          const depositReturnToDestination = async ({
            retDest,
            unitsMap = {},
            needsUnitCredit = false,
            addFood = 0,
            addWater = 0,
            addItems = {},
            foodRawHalfToFood = false,
          }) => {
            const cleanFood = Math.max(0, Math.floor(Number(addFood || 0)));
            const cleanWater = Math.max(0, Math.floor(Number(addWater || 0)));
            if (retDest?.targetType === 'outpost' && retDest?.outpostId) {
              const opLock = await tx.query(`SELECT * FROM realm.outposts WHERE outpost_id = $1 LIMIT 1 FOR UPDATE;`, [retDest.outpostId]);
              const destOp = opLock?.rows?.[0] || null;
              if (destOp && destOp.status !== 'ruined') {
                const specs = getOutpostSpecs(destOp.specialty, destOp.level);
                const rawAlloc = allocateRawItemsIntoOutpostWithCap(destOp.inventory_json || {}, addItems, specs.rawCap);
                const garAlloc = needsUnitCredit
                  ? allocateUnitsIntoOutpostWithCap(destOp.garrison_json || {}, unitsMap, specs.garrisonCap)
                  : { nextGarrison: destOp.garrison_json || {}, overflow: {} };
                const curF = Math.max(0, Math.floor(Number(destOp.food_stock || 0)));
                const curW = Math.max(0, Math.floor(Number(destOp.water_stock || 0)));
                const nextOpF = Math.min(specs.foodCap, curF + cleanFood);
                const nextOpW = Math.min(specs.waterCap, curW + cleanWater);
                const ovF = Math.max(0, (curF + cleanFood) - nextOpF);
                const ovW = Math.max(0, (curW + cleanWater) - nextOpW);
                await tx.query(
                  `UPDATE realm.outposts SET food_stock = $1, water_stock = $2, inventory_json = $3::jsonb, garrison_json = $4::jsonb, updated_at = $5::timestamptz WHERE outpost_id = $6;`,
                  [nextOpF, nextOpW, JSON.stringify(rawAlloc.nextInv), JSON.stringify(garAlloc.nextGarrison), nowIso, destOp.outpost_id],
                );
                if (ovF > 0 || ovW > 0 || Object.keys(rawAlloc.overflow).length > 0) {
                  foodStockVal = Math.min(50000, foodStockVal + ovF);
                  waterStockVal = Math.min(50000, waterStockVal + ovW);
                  for (const [ok, oq] of Object.entries(rawAlloc.overflow)) {
                    inv[ok] = Math.max(0, Math.floor(Number(inv[ok] || 0))) + oq;
                  }
                  citadelDirty = true;
                }
                if (needsUnitCredit && Object.keys(garAlloc.overflow).length > 0) {
                  await creditCitadelUnits(tx, txCitadel, txPlayer.player_id, season.season_id, garAlloc.overflow, nowIso);
                }
                return { landedAt: 'outpost', q: destOp.center_q, r: destOp.center_r, outpostName: destOp.name };
              }
            }
            if (cleanFood > 0 || cleanWater > 0 || Object.keys(addItems || {}).length > 0) {
              foodStockVal = Math.min(50000, foodStockVal + cleanFood);
              waterStockVal = Math.min(50000, waterStockVal + cleanWater);
              for (const [ik, iqRaw] of Object.entries(addItems || {})) {
                const iq = Math.max(0, Math.floor(Number(iqRaw || 0)));
                if (iq <= 0) continue;
                inv[ik] = Math.max(0, Math.floor(Number(inv[ik] || 0))) + iq;
                if (foodRawHalfToFood && FOOD_RAW_IDS.has(ik)) {
                  foodStockVal = Math.min(50000, foodStockVal + Math.floor(iq * 0.5));
                }
              }
              citadelDirty = true;
            }
            if (needsUnitCredit && Object.keys(unitsMap || {}).length > 0) {
              await creditCitadelUnits(tx, txCitadel, txPlayer.player_id, season.season_id, unitsMap, nowIso);
            }
            return { landedAt: 'citadel', q: txCitadel.center_q, r: txCitadel.center_r, outpostName: null };
          };

          const transitionMarchToReturning = async (mRow, retDest, { arriveIso: aIso, returnEtaIso, nextUnitsJson = null, nextCargo, nextRelayMeta = null }) => {
            const hasOutpostCols = 'to_outpost_id' in mRow && 'relay_meta' in mRow;
            const retToOpId = retDest?.targetType === 'outpost' ? retDest.outpostId : null;
            const resolvedRelay = nextRelayMeta
              || (mRow.relay_meta && typeof mRow.relay_meta === 'object' ? mRow.relay_meta : {});
            if (hasOutpostCols && nextUnitsJson) {
              await tx.query(
                `UPDATE realm.marches
                 SET status = 'returning', from_q = $1, from_r = $2, to_q = $3, to_r = $4, cur_q = $1, cur_r = $2,
                     to_outpost_id = $5, relay_meta = $6::jsonb, started_at = $7::timestamptz, eta_at = $8::timestamptz,
                     units_json = $9::jsonb, cargo_json = $10::jsonb, updated_at = $11::timestamptz
                 WHERE march_id = $12;`,
                [mRow.to_q, mRow.to_r, retDest.to_q, retDest.to_r, retToOpId, JSON.stringify(resolvedRelay), aIso, returnEtaIso, JSON.stringify(nextUnitsJson), JSON.stringify(nextCargo), nowIso, mRow.march_id],
              );
            } else if (hasOutpostCols) {
              await tx.query(
                `UPDATE realm.marches
                 SET status = 'returning', from_q = $1, from_r = $2, to_q = $3, to_r = $4, cur_q = $1, cur_r = $2,
                     to_outpost_id = $5, relay_meta = $6::jsonb, started_at = $7::timestamptz, eta_at = $8::timestamptz,
                     cargo_json = $9::jsonb, updated_at = $10::timestamptz
                 WHERE march_id = $11;`,
                [mRow.to_q, mRow.to_r, retDest.to_q, retDest.to_r, retToOpId, JSON.stringify(resolvedRelay), aIso, returnEtaIso, JSON.stringify(nextCargo), nowIso, mRow.march_id],
              );
            } else if (nextUnitsJson) {
              await tx.query(
                `UPDATE realm.marches
                 SET status = 'returning', from_q = $1, from_r = $2, to_q = $3, to_r = $4, cur_q = $1, cur_r = $2,
                     started_at = $5::timestamptz, eta_at = $6::timestamptz, units_json = $7::jsonb, cargo_json = $8::jsonb, updated_at = $9::timestamptz
                 WHERE march_id = $10;`,
                [mRow.to_q, mRow.to_r, retDest.to_q, retDest.to_r, aIso, returnEtaIso, JSON.stringify(nextUnitsJson), JSON.stringify(nextCargo), nowIso, mRow.march_id],
              );
            } else {
              await tx.query(
                `UPDATE realm.marches
                 SET status = 'returning', from_q = $1, from_r = $2, to_q = $3, to_r = $4, cur_q = $1, cur_r = $2,
                     started_at = $5::timestamptz, eta_at = $6::timestamptz, cargo_json = $7::jsonb, updated_at = $8::timestamptz
                 WHERE march_id = $9;`,
                [mRow.to_q, mRow.to_r, retDest.to_q, retDest.to_r, aIso, returnEtaIso, JSON.stringify(nextCargo), nowIso, mRow.march_id],
              );
            }
          };

          for (const m of (dueRes?.rows || [])) {
            const cargo = (m.cargo_json && typeof m.cargo_json === 'object') ? { ...m.cargo_json } : {};
            const startedMs = m.started_at ? Date.parse(m.started_at) : nowMs;
            const arriveMs = m.eta_at ? Date.parse(m.eta_at) : nowMs;
            const arriveIso = new Date(arriveMs).toISOString();
            const legMs = Math.max(15_000, Number(cargo.roundTripLegMs || (arriveMs - startedMs) || 60_000));
            const turnSnap = snapshotMarchSupplies(m, arriveMs, season?.starts_at || null);
            pMeta = appendExploredCorridorsFromMarch(pMeta, m);
            playerDirty = true;

            if (m.mission_type === 'found_outpost' && m.status === 'marching' && cargo.foundOutpost) {
              const spawned = await completeFoundOutpostOnArrival(tx, m, arriveMs, { userId: auth.userId });
              if (spawned?.spawned && spawned.outpost) {
                recentEvents.push(`Đoàn Khai Hoang đã dựng xong ${spawned.outpost.name} Lv.1 tại (${spawned.outpost.center_q}, ${spawned.outpost.center_r})!`);
              } else if (spawned?.collision) {
                // Re-sync local buffered balances/inventory/rations so final flush never overwrites the exact collision refund! (Finding #1)
                playerPvpSpoils += Math.max(0, Math.floor(Number(spawned.refundedPvpTl || 0)));
                playerTl += Math.max(0, Math.floor(Number(spawned.refundedPureTl || 0)));
                foodStockVal = Math.min(50000, foodStockVal + Math.max(0, Math.floor(Number(spawned.refundedFood || 0))));
                waterStockVal = Math.min(50000, waterStockVal + Math.max(0, Math.floor(Number(spawned.refundedWater || 0))));
                for (const [rk, rq] of Object.entries(spawned.refundedMaterials || {})) {
                  inv[rk] = Math.max(0, Math.floor(Number(inv[rk] || 0))) + Math.max(0, Math.floor(Number(rq || 0)));
                }
                recentEvents.push('Tọa độ Tiền Đồn đã có người lập trại trước hoặc quá gần thành/đồn khác — đã hoàn trả toàn bộ Tri Linh, vật liệu và Dân Công về Thành Chính!');
              }
            } else if ((m.mission_type === 'supply_convoy' || m.mission_type === 'garrison_transfer') && m.status === 'marching' && cargo.convoyPayload) {
              const cp = cargo.convoyPayload;
              const destOpId = cp.toOutpostId || m.to_outpost_id || null;
              const uMap = extractUnitsMapFromMarch(m);
              const hasOutpostCols = 'to_outpost_id' in m && 'relay_meta' in m;
              if (destOpId) {
                const opRes = await tx.query(`SELECT * FROM realm.outposts WHERE outpost_id = $1 LIMIT 1 FOR UPDATE;`, [destOpId]);
                const destOp = opRes?.rows?.[0] || null;
                if (destOp && destOp.status !== 'ruined') {
                  const specs = getOutpostSpecs(destOp.specialty, destOp.level);
                  const curF = Math.max(0, Math.floor(Number(destOp.food_stock || 0)));
                  const curW = Math.max(0, Math.floor(Number(destOp.water_stock || 0)));
                  const addF = Math.max(0, Math.floor(Number(cp.food || 0)));
                  const addW = Math.max(0, Math.floor(Number(cp.water || 0)));
                  const nextF = Math.min(specs.foodCap, curF + addF);
                  const nextW = Math.min(specs.waterCap, curW + addW);
                  const overflowF = Math.max(0, (curF + addF) - nextF);
                  const overflowW = Math.max(0, (curW + addW) - nextW);

                  // Enforce rawCap & garrisonCap strictly on arrival (Finding #2)
                  const rawAlloc = allocateRawItemsIntoOutpostWithCap(destOp.inventory_json || {}, cp.items || {}, specs.rawCap);
                  const garAlloc = cp.stayAtDestination
                    ? allocateUnitsIntoOutpostWithCap(destOp.garrison_json || {}, uMap, specs.garrisonCap)
                    : { nextGarrison: destOp.garrison_json || {}, stationed: {}, overflow: {} };

                  await tx.query(
                    `UPDATE realm.outposts SET food_stock = $1, water_stock = $2, inventory_json = $3::jsonb, garrison_json = $4::jsonb, updated_at = $5::timestamptz WHERE outpost_id = $6;`,
                    [nextF, nextW, JSON.stringify(rawAlloc.nextInv), JSON.stringify(garAlloc.nextGarrison), nowIso, destOp.outpost_id],
                  );

                  // Return any food/water/raw/troop overflow cleanly to Main Citadel (0 lost items/troops!)
                  if (overflowF > 0 || overflowW > 0 || Object.keys(rawAlloc.overflow).length > 0) {
                    foodStockVal = Math.min(50000, foodStockVal + overflowF);
                    waterStockVal = Math.min(50000, waterStockVal + overflowW);
                    for (const [ok, oq] of Object.entries(rawAlloc.overflow)) {
                      inv[ok] = Math.max(0, Math.floor(Number(inv[ok] || 0))) + oq;
                    }
                    citadelDirty = true;
                  }
                  if (cp.stayAtDestination && Object.keys(garAlloc.overflow).length > 0) {
                    await creditCitadelUnits(tx, txCitadel, txPlayer.player_id, season.season_id, garAlloc.overflow, nowIso);
                  }

                  if (cp.stayAtDestination) {
                    await tx.query(
                      `UPDATE realm.marches SET status = 'arrived', cur_q = $1, cur_r = $2, updated_at = $3::timestamptz WHERE march_id = $4;`,
                      [destOp.center_q, destOp.center_r, nowIso, m.march_id],
                    );
                    recentEvents.push(`Đoàn Điều Quân đã nhập đồn ${destOp.name}!`);
                  } else {
                    // Non-staying supply_convoy returns its crew cleanly to origin (Outpost or Main Citadel)
                    const retDest = m.from_outpost_id
                      ? await resolveReturnDestination(tx, m, { mainCitadel: txCitadel, forRecall: true })
                      : { rerouted: false, targetType: 'citadel', to_q: txCitadel.center_q, to_r: txCitadel.center_r };
                    const returnEtaMs = arriveMs + legMs;
                    if (nowMs >= returnEtaMs) {
                      if (retDest.targetType === 'outpost' && retDest.outpost) {
                        const origRes = await tx.query(`SELECT * FROM realm.outposts WHERE outpost_id = $1 LIMIT 1 FOR UPDATE;`, [retDest.outpostId]);
                        const origOp = origRes?.rows?.[0];
                        if (origOp && origOp.status !== 'ruined') {
                          const oSpecs = getOutpostSpecs(origOp.specialty, origOp.level);
                          const retGar = allocateUnitsIntoOutpostWithCap(origOp.garrison_json || {}, uMap, oSpecs.garrisonCap);
                          await tx.query(`UPDATE realm.outposts SET garrison_json = $1::jsonb, updated_at = $2::timestamptz WHERE outpost_id = $3;`, [JSON.stringify(retGar.nextGarrison), nowIso, origOp.outpost_id]);
                          if (Object.keys(retGar.overflow).length > 0) {
                            await creditCitadelUnits(tx, txCitadel, txPlayer.player_id, season.season_id, retGar.overflow, nowIso);
                          }
                        } else {
                          await creditCitadelUnits(tx, txCitadel, txPlayer.player_id, season.season_id, uMap, nowIso);
                        }
                      } else {
                        await creditCitadelUnits(tx, txCitadel, txPlayer.player_id, season.season_id, uMap, nowIso);
                      }
                      await tx.query(
                        `UPDATE realm.marches SET status = 'arrived', cur_q = $1, cur_r = $2, updated_at = $3::timestamptz WHERE march_id = $4;`,
                        [retDest.to_q, retDest.to_r, nowIso, m.march_id],
                      );
                    } else {
                      const retToOpId = retDest.targetType === 'outpost' ? retDest.outpostId : null;
                      const retCargo = { ...cargo, ...turnSnap.cargoPatch, convoyPayload: null, resolvedPath: [{ q: destOp.center_q, r: destOp.center_r }, { q: retDest.to_q, r: retDest.to_r }] };
                      if (hasOutpostCols) {
                        await tx.query(
                          `UPDATE realm.marches
                           SET status = 'returning', from_q = $1, from_r = $2, to_q = $3, to_r = $4, cur_q = $1, cur_r = $2,
                               to_outpost_id = $5, started_at = $6::timestamptz, eta_at = $7::timestamptz, cargo_json = $8::jsonb, updated_at = $9::timestamptz
                           WHERE march_id = $10;`,
                          [destOp.center_q, destOp.center_r, retDest.to_q, retDest.to_r, retToOpId, arriveIso, new Date(returnEtaMs).toISOString(), JSON.stringify(retCargo), nowIso, m.march_id],
                        );
                      } else {
                        await tx.query(
                          `UPDATE realm.marches
                           SET status = 'returning', from_q = $1, from_r = $2, to_q = $3, to_r = $4, cur_q = $1, cur_r = $2,
                               started_at = $5::timestamptz, eta_at = $6::timestamptz, cargo_json = $7::jsonb, updated_at = $8::timestamptz
                           WHERE march_id = $9;`,
                          [destOp.center_q, destOp.center_r, retDest.to_q, retDest.to_r, arriveIso, new Date(returnEtaMs).toISOString(), JSON.stringify(retCargo), nowIso, m.march_id],
                        );
                      }
                    }
                    recentEvents.push(`Đoàn Hậu Cần đã cập bến ${destOp.name}!`);
                  }
                } else {
                  // Destination outpost was razed mid-transit -> safely deliver supplies & troops to Main Citadel!
                  foodStockVal = Math.min(50000, foodStockVal + Math.max(0, Math.floor(Number(cp.food || 0))));
                  waterStockVal = Math.min(50000, waterStockVal + Math.max(0, Math.floor(Number(cp.water || 0))));
                  for (const [k, qAdd] of Object.entries(cp.items || {})) {
                    inv[k] = Math.max(0, Math.floor(Number(inv[k] || 0))) + Math.max(0, Math.floor(Number(qAdd || 0)));
                  }
                  if (cargo.unitsDeductedFromSource || m.from_outpost_id) {
                    await creditCitadelUnits(tx, txCitadel, txPlayer.player_id, season.season_id, uMap, nowIso);
                  }
                  citadelDirty = true;
                  await tx.query(
                    `UPDATE realm.marches SET status = 'arrived', cur_q = $1, cur_r = $2, updated_at = $3::timestamptz WHERE march_id = $4;`,
                    [txCitadel.center_q, txCitadel.center_r, nowIso, m.march_id],
                  );
                  recentEvents.push('Tiền Đồn đích đã bị phá hủy — đoàn tiếp tế tự động chuyển hướng an toàn về Thành Chính!');
                }
              } else {
                foodStockVal = Math.min(50000, foodStockVal + Math.max(0, Math.floor(Number(cp.food || 0))));
                waterStockVal = Math.min(50000, waterStockVal + Math.max(0, Math.floor(Number(cp.water || 0))));
                for (const [k, qAdd] of Object.entries(cp.items || {})) {
                  inv[k] = Math.max(0, Math.floor(Number(inv[k] || 0))) + Math.max(0, Math.floor(Number(qAdd || 0)));
                }
                citadelDirty = true;
                if (!cp.stayAtDestination && m.from_outpost_id) {
                  // Non-staying supply_convoy & Auto-Convoy (`to_citadel`) return crew cleanly back to origin Outpost!
                  const retDest = await resolveReturnDestination(tx, m, { mainCitadel: txCitadel, forRecall: true });
                  const returnEtaMs = arriveMs + legMs;
                  if (nowMs >= returnEtaMs || retDest.targetType !== 'outpost') {
                    const finalSnap = retDest.targetType !== 'outpost'
                      ? turnSnap
                      : snapshotMarchSupplies({ ...m, cargo_json: { ...cargo, ...turnSnap.cargoPatch } }, returnEtaMs, season?.starts_at || null);
                    const landed = await depositReturnToDestination({
                      retDest,
                      unitsMap: uMap,
                      needsUnitCredit: Boolean(cargo.unitsDeductedFromSource || m.from_outpost_id),
                      addFood: !finalSnap.sup.isPetMarch ? Math.floor(finalSnap.sup.foodTonsLeft || 0) : 0,
                      addWater: !finalSnap.sup.isPetMarch ? Math.floor(finalSnap.sup.waterTonsLeft || 0) : 0,
                    });
                    await tx.query(
                      `UPDATE realm.marches SET status = 'arrived', cur_q = $1, cur_r = $2, cargo_json = $3::jsonb, updated_at = $4::timestamptz WHERE march_id = $5;`,
                      [landed.q, landed.r, JSON.stringify({ ...cargo, ...finalSnap.cargoPatch, convoyPayload: null }), nowIso, m.march_id],
                    );
                    recentEvents.push(`Đoàn Tiếp Tế đã dỡ hàng về Thành Chính và trở về ${landed.outpostName || 'Thành Chính'} an toàn!`);
                  } else {
                    const retToOpId = retDest.outpostId;
                    const retCargo = {
                      ...cargo,
                      ...turnSnap.cargoPatch,
                      convoyPayload: null,
                      resolvedPath: [{ q: txCitadel.center_q, r: txCitadel.center_r }, { q: retDest.to_q, r: retDest.to_r }],
                    };
                    if (hasOutpostCols) {
                      await tx.query(
                        `UPDATE realm.marches
                         SET status = 'returning', from_q = $1, from_r = $2, to_q = $3, to_r = $4, cur_q = $1, cur_r = $2,
                             to_outpost_id = $5, started_at = $6::timestamptz, eta_at = $7::timestamptz, cargo_json = $8::jsonb, updated_at = $9::timestamptz
                         WHERE march_id = $10;`,
                        [txCitadel.center_q, txCitadel.center_r, retDest.to_q, retDest.to_r, retToOpId, arriveIso, new Date(returnEtaMs).toISOString(), JSON.stringify(retCargo), nowIso, m.march_id],
                      );
                    } else {
                      await tx.query(
                        `UPDATE realm.marches
                         SET status = 'returning', from_q = $1, from_r = $2, to_q = $3, to_r = $4, cur_q = $1, cur_r = $2,
                             started_at = $5::timestamptz, eta_at = $6::timestamptz, cargo_json = $7::jsonb, updated_at = $8::timestamptz
                         WHERE march_id = $9;`,
                        [txCitadel.center_q, txCitadel.center_r, retDest.to_q, retDest.to_r, arriveIso, new Date(returnEtaMs).toISOString(), JSON.stringify(retCargo), nowIso, m.march_id],
                      );
                    }
                    recentEvents.push('Đoàn Tiếp Tế từ Tiền Đồn đã dỡ hàng về Thành Chính và đang quay về Tiền Đồn!');
                  }
                } else {
                  if (cargo.unitsDeductedFromSource || m.from_outpost_id) {
                    await creditCitadelUnits(tx, txCitadel, txPlayer.player_id, season.season_id, uMap, nowIso);
                  }
                  if (!turnSnap.sup.isPetMarch && (turnSnap.sup.foodTonsLeft > 0 || turnSnap.sup.waterTonsLeft > 0)) {
                    foodStockVal = Math.min(50000, foodStockVal + Math.floor(turnSnap.sup.foodTonsLeft || 0));
                    waterStockVal = Math.min(50000, waterStockVal + Math.floor(turnSnap.sup.waterTonsLeft || 0));
                  }
                  await tx.query(
                    `UPDATE realm.marches SET status = 'arrived', cur_q = $1, cur_r = $2, updated_at = $3::timestamptz WHERE march_id = $4;`,
                    [txCitadel.center_q, txCitadel.center_r, nowIso, m.march_id],
                  );
                  recentEvents.push('Đoàn Tiếp Tế từ Tiền Đồn đã dỡ hàng an toàn về Thành Chính!');
                }
              }
            } else if (m.mission_type === 'harvest' && m.status === 'marching' && cargo.harvestTarget) {
              const ht = cargo.harvestTarget;
              const workers = Math.max(1, Math.floor(Number(ht.workers || 10)));
              const nodeId = `node_${season.season_id}_${ht.q}_${ht.r}`;
              const defaultRem = ht.isRareMine ? 500000 : 120000;
              await tx.query(
                `INSERT INTO realm.resource_nodes (
                   node_id, season_id, q, r, biome_id, node_kind, raw_id, remaining_qty, is_permanent, updated_at
                 )
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::timestamptz)
                 ON CONFLICT (season_id, q, r) DO NOTHING;`,
                [nodeId, season.season_id, ht.q, ht.r, ht.biomeId || 1, ht.isRareMine ? 'ancient_rare' : 'weekly_node', ht.rawId, defaultRem, !ht.isRareMine, arriveIso],
              );
              const harvestRes = await claimOrHarvestResourceNode(tx, auth.userId, ht.q, ht.r, workers, arriveMs, {
                seasonId: season.season_id,
                durationHours: 0.25,
                harvestPerWorkerPerHour: 8,
              });
              const qtyGain = Math.max(0, Math.floor(Number(harvestRes?.harvestedQty || 0)));
              const fCost = Math.min(foodStockVal, Math.max(2, Math.ceil(harvestRes?.consumedFood || 4)));
              const wCost = Math.min(waterStockVal, Math.max(2, Math.ceil(harvestRes?.consumedWater || 4)));
              if (!ht.fromOutpostId && !m.from_outpost_id) {
                foodStockVal = Math.max(0, foodStockVal - fCost);
                waterStockVal = Math.max(0, waterStockVal - wCost);
                citadelDirty = true;
              }

              const harvestedCargo = { rawId: ht.rawId, rawName: ht.rawName || ht.rawId, qty: qtyGain };
              const hasOriginOutpost = Boolean(ht.fromOutpostId || m.from_outpost_id);
              const retDest = hasOriginOutpost
                ? await resolveReturnDestination(tx, m, { mainCitadel: txCitadel, forRecall: true })
                : { rerouted: false, targetType: 'citadel', to_q: txCitadel.center_q, to_r: txCitadel.center_r };
              const returnLegMs = retDest.rerouted
                ? Math.max(15_000, Math.round(hexDistance(ht.q, ht.r, retDest.to_q, retDest.to_r) * Math.max(1, Number(m.pace_min_per_hex || 5)) * 60_000))
                : legMs;
              const returnEtaMs = arriveMs + returnLegMs;
              const hasOutpostCols = 'to_outpost_id' in m && 'relay_meta' in m;
              if (nowMs >= returnEtaMs) {
                const endSnap = snapshotMarchSupplies({ ...m, cargo_json: { ...cargo, ...turnSnap.cargoPatch } }, returnEtaMs, season?.starts_at || null);
                const uMap = extractUnitsMapFromMarch(m);
                if (retDest.targetType === 'outpost' && retDest.outpost) {
                  const opLock = await tx.query(`SELECT * FROM realm.outposts WHERE outpost_id = $1 LIMIT 1 FOR UPDATE;`, [retDest.outpostId]);
                  const destOp = opLock?.rows?.[0];
                  if (destOp && destOp.status !== 'ruined') {
                    const specs = getOutpostSpecs(destOp.specialty, destOp.level);
                    const rawAlloc = allocateRawItemsIntoOutpostWithCap(destOp.inventory_json || {}, { [ht.rawId]: qtyGain }, specs.rawCap);
                    const garAlloc = (cargo.unitsDeductedFromSource || m.from_outpost_id)
                      ? allocateUnitsIntoOutpostWithCap(destOp.garrison_json || {}, uMap, specs.garrisonCap)
                      : { nextGarrison: destOp.garrison_json || {}, overflow: {} };
                    const nextOpF = Math.min(specs.foodCap, Math.max(0, Math.floor(Number(destOp.food_stock || 0))) + Math.floor(endSnap.sup.foodTonsLeft || 0));
                    const nextOpW = Math.min(specs.waterCap, Math.max(0, Math.floor(Number(destOp.water_stock || 0))) + Math.floor(endSnap.sup.waterTonsLeft || 0));
                    await tx.query(
                      `UPDATE realm.outposts SET food_stock = $1, water_stock = $2, inventory_json = $3::jsonb, garrison_json = $4::jsonb, updated_at = $5::timestamptz WHERE outpost_id = $6;`,
                      [nextOpF, nextOpW, JSON.stringify(rawAlloc.nextInv), JSON.stringify(garAlloc.nextGarrison), nowIso, destOp.outpost_id],
                    );
                    if (Object.keys(rawAlloc.overflow).length > 0) {
                      for (const [ok, oq] of Object.entries(rawAlloc.overflow)) inv[ok] = Math.max(0, Math.floor(Number(inv[ok] || 0))) + oq;
                      citadelDirty = true;
                    }
                    if (Object.keys(garAlloc.overflow).length > 0) {
                      await creditCitadelUnits(tx, txCitadel, txPlayer.player_id, season.season_id, garAlloc.overflow, nowIso);
                    }
                    recentEvents.push(`Đoàn Dân Công đã mang +${qtyGain} ${harvestedCargo.rawName} về ${destOp.name}!`);
                  } else {
                    inv[ht.rawId] = Math.max(0, Math.floor(Number(inv[ht.rawId] || 0))) + qtyGain;
                    if (FOOD_RAW_IDS.has(ht.rawId)) foodStockVal += Math.floor(qtyGain * 0.5);
                    foodStockVal = Math.min(50000, foodStockVal + Math.floor(endSnap.sup.foodTonsLeft || 0));
                    waterStockVal = Math.min(50000, waterStockVal + Math.floor(endSnap.sup.waterTonsLeft || 0));
                    if (cargo.unitsDeductedFromSource || m.from_outpost_id) {
                      await creditCitadelUnits(tx, txCitadel, txPlayer.player_id, season.season_id, uMap, nowIso);
                    }
                    citadelDirty = true;
                    recentEvents.push(`Tiền Đồn xuất phát đã bị phá hủy — đoàn Dân Công chuyển +${qtyGain} ${harvestedCargo.rawName} an toàn về Kho Thành!`);
                  }
                } else {
                  inv[ht.rawId] = Math.max(0, Math.floor(Number(inv[ht.rawId] || 0))) + qtyGain;
                  if (FOOD_RAW_IDS.has(ht.rawId)) foodStockVal += Math.floor(qtyGain * 0.5);
                  foodStockVal = Math.min(50000, foodStockVal + Math.floor(endSnap.sup.foodTonsLeft || 0));
                  waterStockVal = Math.min(50000, waterStockVal + Math.floor(endSnap.sup.waterTonsLeft || 0));
                  if (cargo.unitsDeductedFromSource || m.from_outpost_id) {
                    await creditCitadelUnits(tx, txCitadel, txPlayer.player_id, season.season_id, uMap, nowIso);
                  }
                  citadelDirty = true;
                  recentEvents.push(`Đoàn Dân Công đã mang +${qtyGain} ${harvestedCargo.rawName} về Kho Thành!`);
                }
                await tx.query(
                  `UPDATE realm.marches
                   SET status = 'arrived', cur_q = $1, cur_r = $2, cargo_json = $3::jsonb, updated_at = $4::timestamptz
                   WHERE march_id = $5;`,
                  [retDest.to_q, retDest.to_r, JSON.stringify({ ...cargo, ...endSnap.cargoPatch, harvestedCargo }), nowIso, m.march_id],
                );
              } else {
                const nextCargo = {
                  ...cargo,
                  ...turnSnap.cargoPatch,
                  harvestedCargo,
                  resolvedPath: [{ q: ht.q, r: ht.r }, { q: retDest.to_q, r: retDest.to_r }],
                };
                const retToOpId = retDest.targetType === 'outpost' ? retDest.outpostId : null;
                const nextRelayMeta = {
                  ...(m.relay_meta && typeof m.relay_meta === 'object' ? m.relay_meta : {}),
                  ...(retDest.rerouted ? { reroutedFromOutpostId: retDest.clearedOutpostId, rerouteReason: retDest.reason, reroutedToCitadelId: txCitadel.citadel_id, reroutedAt: arriveIso } : {}),
                };
                if (hasOutpostCols) {
                  await tx.query(
                    `UPDATE realm.marches
                     SET status = 'returning', from_q = $1, from_r = $2, to_q = $3, to_r = $4, cur_q = $1, cur_r = $2,
                         to_outpost_id = $5, relay_meta = $6::jsonb, started_at = $7::timestamptz, eta_at = $8::timestamptz,
                         cargo_json = $9::jsonb, updated_at = $10::timestamptz
                     WHERE march_id = $11;`,
                    [ht.q, ht.r, retDest.to_q, retDest.to_r, retToOpId, JSON.stringify(nextRelayMeta), arriveIso, new Date(returnEtaMs).toISOString(), JSON.stringify(nextCargo), nowIso, m.march_id],
                  );
                } else {
                  await tx.query(
                    `UPDATE realm.marches
                     SET status = 'returning', from_q = $1, from_r = $2, to_q = $3, to_r = $4, cur_q = $1, cur_r = $2,
                         started_at = $5::timestamptz, eta_at = $6::timestamptz, cargo_json = $7::jsonb, updated_at = $8::timestamptz
                     WHERE march_id = $9;`,
                    [ht.q, ht.r, retDest.to_q, retDest.to_r, arriveIso, new Date(returnEtaMs).toISOString(), JSON.stringify(nextCargo), nowIso, m.march_id],
                  );
                }
                recentEvents.push(`Dân Công đã khai thác +${qtyGain} ${harvestedCargo.rawName} tại (${ht.q}, ${ht.r}) và đang gùi về ${retDest.targetType === 'outpost' ? (retDest.outpost?.name || 'Tiền Đồn') : 'Thành Chính'}!`);
              }
            } else if (m.mission_type === 'trade' && m.status === 'marching' && cargo.tradeOrder) {
              const to = cargo.tradeOrder;
              const ambush = computeDeterministicAmbush(m.march_id, Number(to.combatEscortCount || 0), Number(to.qty || 0));
              const soldQty = Math.max(0, Math.floor(Number(to.qty || 0)) - ambush.lostQty);
              const playerAlliances = pMeta.alliances || {};
              const isAllied = Boolean(playerAlliances[String(to.biomeId)]?.allied);
              const demand = computeRegionalDemandMultiplier(to.biomeId, to.refinedItemId, {
                isAllied,
                hasMerchantPass: Boolean(pMeta.has_merchant_pass),
                tradeBonusPct: Number(pMeta.trade_bonus_pct || 0),
              });
              const fullExpectedTl = Math.floor(demand.basePriceTl * demand.multiplier * Math.max(0, Math.floor(Number(to.qty || 0))));
              const actualPureTl = soldQty > 0 ? Math.floor(demand.basePriceTl * demand.multiplier * soldQty) : 0;
              const stolenTl = ambush.ambushed ? Math.max(0, fullExpectedTl - actualPureTl) : 0;
              const tradeReturn = {
                biomeId: to.biomeId,
                cityName: demand.cityName,
                refinedItemId: to.refinedItemId,
                itemName: demand.itemName,
                soldQty,
                lostQty: ambush.lostQty,
                ambushed: ambush.ambushed,
                stolenTl,
                actualPureTl,
                earnedPureTl: actualPureTl,
              };
              if (ambush.ambushed) {
                const ambushReport = buildDetailedBattleReport({
                  id: `br_ambush_${m.march_id}`,
                  type: 'bandit_ambush',
                  at: arriveIso,
                  outcome: 'ambushed',
                  title: `Sơn Tặc phục kích Đoàn Thương (${demand.cityName})`,
                  summary: `Đoàn thương bị Sơn Tặc phục kích mất ${stolenTl.toLocaleString('vi-VN')} TL (${ambush.lostQty} ${demand.itemName})! Thực nhận ${actualPureTl.toLocaleString('vi-VN')} TL.`,
                  targetName: demand.cityName,
                  q: Number(m.to_q),
                  r: Number(m.to_r),
                  attackerUnits: Number(to.combatEscortCount || 0),
                  stolenTl,
                  extra: {
                    lostQty: ambush.lostQty,
                    actualPureTl,
                    itemName: demand.itemName,
                  },
                });
                pMeta = appendBattleReport(pMeta, ambushReport);
                playerDirty = true;
              }
              const returnEtaMs = arriveMs + legMs;
              if (nowMs >= returnEtaMs) {
                await creditTradeReturnToPlayer(tradeReturn, m.march_id);
                const endSnap = snapshotMarchSupplies({ ...m, cargo_json: { ...cargo, ...turnSnap.cargoPatch } }, returnEtaMs, season?.starts_at || null);
                foodStockVal = Math.min(50000, foodStockVal + Math.floor(endSnap.sup.foodTonsLeft || 0));
                waterStockVal = Math.min(50000, waterStockVal + Math.floor(endSnap.sup.waterTonsLeft || 0));
                citadelDirty = true;
                await tx.query(
                  `UPDATE realm.marches
                   SET status = 'arrived', cur_q = $1, cur_r = $2, cargo_json = $3::jsonb, updated_at = $4::timestamptz
                   WHERE march_id = $5;`,
                  [txCitadel.center_q, txCitadel.center_r, JSON.stringify({ ...cargo, ...endSnap.cargoPatch, tradeReturn }), nowIso, m.march_id],
                );
              } else {
                const nextCargo = {
                  ...cargo,
                  ...turnSnap.cargoPatch,
                  tradeReturn,
                  resolvedPath: [{ q: m.to_q, r: m.to_r }, { q: txCitadel.center_q, r: txCitadel.center_r }],
                };
                await tx.query(
                  `UPDATE realm.marches
                   SET status = 'returning', from_q = $1, from_r = $2, to_q = $3, to_r = $4, cur_q = $1, cur_r = $2,
                       started_at = $5::timestamptz, eta_at = $6::timestamptz, cargo_json = $7::jsonb, updated_at = $8::timestamptz
                   WHERE march_id = $9;`,
                  [m.to_q, m.to_r, txCitadel.center_q, txCitadel.center_r, arriveIso, new Date(returnEtaMs).toISOString(), JSON.stringify(nextCargo), nowIso, m.march_id],
                );
                if (ambush.ambushed) {
                  recentEvents.push(
                    `Đoàn thương bị Sơn Tặc phục kích mất ${stolenTl.toLocaleString('vi-VN')} TL! Thực nhận ${actualPureTl.toLocaleString('vi-VN')} TL tại ${demand.cityName} và đang quay về Thành.`,
                  );
                } else {
                  recentEvents.push(`Đoàn Thương đã bán ${soldQty} ${demand.itemName} tại ${demand.cityName} (+${actualPureTl.toLocaleString('vi-VN')} TL) và đang áp tải tiền về Thành!`);
                }
              }
            } else if (m.mission_type === 'scout' && m.status === 'marching') {
              // A4: Scout reveals enemy citadel garrison & fog safely WITHOUT triggering siege combat!
              const targetCit = await findTargetCitadelAtHex(tx, season.season_id, Number(m.to_q), Number(m.to_r), auth.userId);
              const uTotal = Math.max(0, Math.floor(Number(m.units_json?.totalUnits || 0)));
              let scoutSummary = `Đội Trinh Sát đã khảo sát khu vực (${m.to_q}, ${m.to_r}) và mở rộng tầm nhìn.`;
              let targetLabel = `Tọa độ (${m.to_q}, ${m.to_r})`;
              let scoutedDefUnits = 0;
              if (targetCit) {
                targetLabel = targetCit.name || 'Thành Địch';
                const defArmyRes = await tx.query(
                  `SELECT unit_type, count FROM realm.army_units WHERE citadel_id = $1;`,
                  [targetCit.citadel_id],
                );
                const garrisonParts = [];
                for (const r of (defArmyRes?.rows || [])) {
                  const cnt = Math.max(0, Math.floor(Number(r.count || 0)));
                  if (cnt <= 0) continue;
                  scoutedDefUnits += cnt;
                  garrisonParts.push(`${UNIT_BY_ID[r.unit_type]?.name || r.unit_type}: ${cnt}`);
                }
                scoutSummary = `Trinh sát ${targetLabel} (Lv.${targetCit.level || 1}, DEF ${targetCit.def_power || 300}): phát hiện ${scoutedDefUnits} quân đồn trú${garrisonParts.length ? ` (${garrisonParts.slice(0, 4).join(', ')})` : ''}. Không xảy ra giao tranh.`;
              }
              const scoutReport = buildDetailedBattleReport({
                id: `br_scout_${m.march_id}`,
                type: 'scout',
                at: arriveIso,
                outcome: 'intel_gathered',
                title: `Báo Cáo Trinh Sát: ${targetLabel}`,
                summary: scoutSummary,
                targetName: targetLabel,
                q: Number(m.to_q),
                r: Number(m.to_r),
                attackerUnits: uTotal,
                defenderUnits: scoutedDefUnits,
              });
              pMeta = appendBattleReport(pMeta, scoutReport);
              playerDirty = true;
              const scoutRetDest = m.from_outpost_id
                ? await resolveReturnDestination(tx, m, { mainCitadel: txCitadel, forRecall: true })
                : { rerouted: false, targetType: 'citadel', to_q: txCitadel.center_q, to_r: txCitadel.center_r };
              const returnEtaMs = arriveMs + legMs;
              const scoutNeedsCredit = Boolean(cargo.unitsDeductedFromSource || m.from_outpost_id);
              if (nowMs >= returnEtaMs) {
                const endSnap = snapshotMarchSupplies({ ...m, cargo_json: { ...cargo, ...turnSnap.cargoPatch } }, returnEtaMs, season?.starts_at || null);
                const landed = await depositReturnToDestination({
                  retDest: scoutRetDest,
                  unitsMap: extractUnitsMapFromMarch(m),
                  needsUnitCredit: scoutNeedsCredit,
                  addFood: Math.floor(endSnap.sup.foodTonsLeft || 0),
                  addWater: Math.floor(endSnap.sup.waterTonsLeft || 0),
                });
                await tx.query(
                  `UPDATE realm.marches SET status = 'arrived', cur_q = $1, cur_r = $2, cargo_json = $3::jsonb, updated_at = $4::timestamptz WHERE march_id = $5;`,
                  [landed.q, landed.r, JSON.stringify({ ...cargo, ...endSnap.cargoPatch, scoutReport }), nowIso, m.march_id],
                );
                recentEvents.push(scoutSummary);
              } else {
                await transitionMarchToReturning(m, scoutRetDest, {
                  arriveIso,
                  returnEtaIso: new Date(returnEtaMs).toISOString(),
                  nextCargo: {
                    ...cargo,
                    ...turnSnap.cargoPatch,
                    scoutReport,
                    resolvedPath: [{ q: Number(m.to_q), r: Number(m.to_r) }, { q: scoutRetDest.to_q, r: scoutRetDest.to_r }],
                  },
                });
                recentEvents.push(`${scoutSummary} Đội Trinh Sát đang rút về ${scoutRetDest.targetType === 'outpost' ? (scoutRetDest.outpost?.name || 'Tiền Đồn') : 'Thành Chính'}!`);
              }
            } else if (m.mission_type === 'siege' && m.status === 'marching') {
              const targetCit = await findTargetCitadelAtHex(tx, season.season_id, Number(m.to_q), Number(m.to_r), auth.userId);
              const atkUnitsMap = extractUnitsMapFromMarch(m);
              const atkGroup = resolvePrimaryCombatGroup(atkUnitsMap, Number(txPlayer.army_train_lv || 0));
              const returnEtaMs = arriveMs + legMs;

              if (targetCit) {
                const [defPlayerRes, defArmyRes, defFacRes] = await Promise.all([
                  tx.query(`SELECT * FROM realm.players WHERE player_id = $1 LIMIT 1 FOR UPDATE;`, [targetCit.player_id]),
                  tx.query(`SELECT unit_type, count, wounded FROM realm.army_units WHERE citadel_id = $1;`, [targetCit.citadel_id]),
                  tx.query(`SELECT building_id, building_level FROM realm.citadel_tiles WHERE citadel_id = $1;`, [targetCit.citadel_id]),
                ]);
                const defPlayer = defPlayerRes?.rows?.[0] || null;
                await executeAutoDefensePolicy(tx, targetCit, m, { nowMs: arriveMs, seasonId: season.season_id });
                const defUnitsMap = {};
                for (const r of (defArmyRes?.rows || [])) {
                  defUnitsMap[r.unit_type] = Math.max(0, Math.floor(Number(r.count || 0)));
                }
                let wallLv = 0;
                let defHospLv = 0;
                for (const f of (defFacRes?.rows || [])) {
                  if (f.building_id === 'bld_09_tuong_thanh') wallLv += Math.max(1, Number(f.building_level || 1));
                  if (f.building_id === 'bld_11_benh_vien') defHospLv += Math.max(1, Number(f.building_level || 1));
                }
                const wallDefBonus = Math.round(((CITADEL_LEVELS[targetCit.level]?.def || 300) / 10) + wallLv * 12);
                const defGroup = resolvePrimaryCombatGroup(defUnitsMap, Number(defPlayer?.army_train_lv || 0), wallDefBonus);
                const clash = resolveArmyClash(atkGroup, defGroup, {
                  isCitadelDefense: true,
                  attackerNightFatigue: seasonState.isNight ? 0.15 : 0,
                });

                // Apply attacker casualties strictly to the march's actual origin (NEVER deduct outpost casualties from Main Citadel army_units! Fix Round 2 #3)
                const isOutpostOriginSiege = Boolean(cargo.unitsDeductedFromSource || m.from_outpost_id);
                if (!isOutpostOriginSiege && atkGroup.count > 0 && clash.attackerLosses > 0) {
                  const lossFrac = clash.attackerLosses / atkGroup.count;
                  const woundFrac = clash.attackerWounded / Math.max(1, clash.attackerLosses);
                  for (const [ut, cnt] of Object.entries(atkUnitsMap)) {
                    if (ut === 'worker' || cnt <= 0) continue;
                    const lost = Math.min(cnt, Math.round(cnt * lossFrac));
                    const wnd = Math.round(lost * woundFrac);
                    if (lost > 0) {
                      await tx.query(
                        `UPDATE realm.army_units
                         SET count = GREATEST(0, count - $1), wounded = wounded + $2, updated_at = $3::timestamptz
                         WHERE citadel_id = $4 AND unit_type = $5;`,
                        [lost, wnd, nowIso, txCitadel.citadel_id, ut],
                      );
                    }
                  }
                }
                const scaledCitSiegeUnitsJson = scaleUnitsJsonForSurvivors(m.units_json, clash.attackerSurvivors);
                // Apply defender casualties with Hospital recovery boost
                if (defGroup.count > 0 && clash.defenderLosses > 0) {
                  const defLossFrac = clash.defenderLosses / defGroup.count;
                  const hospBoost = Math.min(0.25, defHospLv * 0.05);
                  const defWoundRate = Math.min(0.75, clash.woundedRecoveryRate + hospBoost);
                  for (const [ut, cnt] of Object.entries(defUnitsMap)) {
                    if (ut === 'worker' || cnt <= 0) continue;
                    const lost = Math.min(cnt, Math.round(cnt * defLossFrac));
                    const wnd = Math.round(lost * defWoundRate);
                    if (lost > 0) {
                      await tx.query(
                        `UPDATE realm.army_units
                         SET count = GREATEST(0, count - $1), wounded = wounded + $2, updated_at = $3::timestamptz
                         WHERE citadel_id = $4 AND unit_type = $5;`,
                        [lost, wnd, nowIso, targetCit.citadel_id, ut],
                      );
                    }
                  }
                }

                let netSpoils = 0;
                let burnedSpoils = 0;
                let vassalized = false;
                let updatedDefMetaBase = defPlayer ? unwrapPlayerMeta(defPlayer.meta) : null;
                if (clash.attackerWon && defPlayer) {
                  const defPureTl = Math.max(0, Math.floor(Number(defPlayer.tri_linh || 0)));
                  const defNonBridge = getPlayerNonBridgeableTl(updatedDefMetaBase || {});
                  const lootable = Math.max(0, defPureTl - defNonBridge);
                  const rawLoot = Math.floor(lootable * 0.20);
                  burnedSpoils = Math.floor(rawLoot * 0.60);
                  netSpoils = Math.max(0, rawLoot - burnedSpoils);
                  if (rawLoot > 0) {
                    await tx.query(
                      `UPDATE realm.players SET tri_linh = GREATEST(0, tri_linh - $1), updated_at = $2::timestamptz WHERE player_id = $3;`,
                      [rawLoot, nowIso, defPlayer.player_id],
                    );
                    playerPvpSpoils += netSpoils;
                    playerDirty = true;
                    await tx.query(
                      `INSERT INTO realm.economy_ledger (ledger_id, season_id, player_id, tx_type, tl_delta, lt_delta, is_pvp_spoils, meta, created_at)
                       VALUES ($1, $2, $3, 'pvp_siege_spoils', $4, 0, TRUE, $5::jsonb, $6::timestamptz)
                       ON CONFLICT (ledger_id) DO NOTHING;`,
                      [`siege_${m.march_id}`, season.season_id, txPlayer.player_id, netSpoils, JSON.stringify({ rawLoot, burnedSpoils, targetCitadelId: targetCit.citadel_id }), nowIso],
                    );
                  }
                  const nextHp = Math.max(100, Math.floor(Number(targetCit.hp || 1000) * 0.45));
                  await tx.query(
                    `UPDATE realm.citadels SET hp = $1, stability = GREATEST(20, stability - 15), updated_at = $2::timestamptz WHERE citadel_id = $3;`,
                    [nextHp, nowIso, targetCit.citadel_id],
                  );
                  const vassalRes = await applyVassalageConquest(tx, txPlayer.player_id, defPlayer.player_id, {
                    nowMs: arriveMs,
                    seasonId: season.season_id,
                    tributePct: 15,
                  });
                  // A9: Preserve freshly persisted tribute_pct / vassalized_at / rebellion_eligible_at on defPlayer!
                  updatedDefMetaBase = unwrapPlayerMeta(vassalRes?.player?.meta || {
                    ...updatedDefMetaBase,
                    tribute_pct: vassalRes.tributePct,
                    vassalized_at: vassalRes.vassalizedAt,
                    rebellion_eligible_at: vassalRes.rebellionEligibleAt,
                  });
                  vassalized = true;
                }

                const targetLabel = defPlayer?.display_name || targetCit.name || 'Thành Địch';
                const summaryTxt = clash.attackerWon
                  ? `Công Thành ${targetLabel} THẮNG! Cướp +${netSpoils.toLocaleString('vi-VN')} TL PvP (đốt ${burnedSpoils.toLocaleString('vi-VN')} TL • 60%), thu phục làm Chư Hầu (cống nạp 15%)!`
                  : `Công Thành ${targetLabel} THẤT BẠI (tổn thất ${clash.attackerLosses} quân, thương binh ${clash.attackerWounded}). Quân còn lại đang rút về Thành!`;
                const report = buildDetailedBattleReport({
                  id: `br_${m.march_id}`,
                  type: 'siege',
                  kind: 'siege',
                  at: arriveIso,
                  outcome: clash.attackerWon ? 'victory' : 'defeat',
                  title: clash.attackerWon ? `Đại Thắng Công Thành: ${targetLabel}` : `Công Thành Thất Bại: ${targetLabel}`,
                  summary: summaryTxt,
                  targetName: targetLabel,
                  q: Number(targetCit.center_q),
                  r: Number(targetCit.center_r),
                  attackerUnits: atkGroup.count,
                  defenderUnits: defGroup.count,
                  attackerLosses: clash.attackerLosses,
                  defenderLosses: clash.defenderLosses,
                  woundedRecovered: clash.attackerWounded,
                  spoilsCapturedTl: netSpoils,
                  spoilsBurnedTl: burnedSpoils,
                  vassalized,
                  extra: {
                    attackerName: myOwnerName || txCitadel.name,
                    defenderName: targetLabel,
                    attackerWon: clash.attackerWon,
                    attackerWounded: clash.attackerWounded,
                    defenderWounded: clash.defenderWounded,
                    netSpoils,
                    burnedSpoils,
                  },
                });
                pMeta = appendBattleReport(pMeta, report);
                playerDirty = true;
                if (defPlayer) {
                  const defReport = buildDetailedBattleReport({
                    id: `br_def_${m.march_id}`,
                    type: 'siege',
                    kind: 'siege',
                    at: arriveIso,
                    outcome: clash.attackerWon ? 'defeat' : 'victory',
                    title: clash.attackerWon ? `Thất Thủ Trước ${myOwnerName || txCitadel.name}` : `Thủ Thành Thành Công Trước ${myOwnerName || txCitadel.name}`,
                    summary: clash.attackerWon
                      ? `${myOwnerName || txCitadel.name} đã phá thành! Tổn thất ${clash.defenderLosses} quân và trở thành Chư Hầu (cống nạp 15%).`
                      : `Đã đẩy lùi ${myOwnerName || txCitadel.name} (địch tổn thất ${clash.attackerLosses} quân, bên ta tổn thất ${clash.defenderLosses} quân).`,
                    targetName: myOwnerName || txCitadel.name,
                    q: Number(targetCit.center_q),
                    r: Number(targetCit.center_r),
                    attackerUnits: atkGroup.count,
                    defenderUnits: defGroup.count,
                    attackerLosses: clash.attackerLosses,
                    defenderLosses: clash.defenderLosses,
                    woundedRecovered: clash.defenderWounded,
                    spoilsCapturedTl: netSpoils,
                    spoilsBurnedTl: burnedSpoils,
                    vassalized,
                    extra: {
                      attackerName: myOwnerName || txCitadel.name,
                      defenderName: targetLabel,
                      attackerWon: clash.attackerWon,
                      attackerWounded: clash.attackerWounded,
                      defenderWounded: clash.defenderWounded,
                      netSpoils,
                      burnedSpoils,
                    },
                  });
                  const defNextMeta = appendBattleReport(updatedDefMetaBase, defReport);
                  await tx.query(
                    `UPDATE realm.players SET meta = $1::jsonb, updated_at = $2::timestamptz WHERE player_id = $3;`,
                    [JSON.stringify(defNextMeta), nowIso, defPlayer.player_id],
                  );
                }

                recentEvents.push(summaryTxt);

                const siegeRetDest = m.from_outpost_id
                  ? await resolveReturnDestination(tx, m, { mainCitadel: txCitadel, forRecall: true })
                  : { rerouted: false, targetType: 'citadel', to_q: txCitadel.center_q, to_r: txCitadel.center_r };

                if (nowMs >= returnEtaMs || clash.attackerSurvivors <= 0) {
                  const endSnap = snapshotMarchSupplies({ ...m, units_json: scaledCitSiegeUnitsJson, cargo_json: { ...cargo, ...turnSnap.cargoPatch } }, returnEtaMs, season?.starts_at || null);
                  let landedQ = txCitadel.center_q;
                  let landedR = txCitadel.center_r;
                  if (clash.attackerSurvivors > 0) {
                    const landed = await depositReturnToDestination({
                      retDest: siegeRetDest,
                      unitsMap: extractUnitsMapFromMarch({ units_json: scaledCitSiegeUnitsJson }),
                      needsUnitCredit: isOutpostOriginSiege,
                      addFood: Math.floor(endSnap.sup.foodTonsLeft || 0),
                      addWater: Math.floor(endSnap.sup.waterTonsLeft || 0),
                    });
                    landedQ = landed.q;
                    landedR = landed.r;
                  }
                  await tx.query(
                    `UPDATE realm.marches SET status = 'arrived', cur_q = $1, cur_r = $2, units_json = $3::jsonb, cargo_json = $4::jsonb, updated_at = $5::timestamptz WHERE march_id = $6;`,
                    [landedQ, landedR, JSON.stringify(scaledCitSiegeUnitsJson), JSON.stringify({ ...cargo, ...endSnap.cargoPatch, siegeReport: report }), nowIso, m.march_id],
                  );
                } else {
                  await transitionMarchToReturning(m, siegeRetDest, {
                    arriveIso,
                    returnEtaIso: new Date(returnEtaMs).toISOString(),
                    nextUnitsJson: scaledCitSiegeUnitsJson,
                    nextCargo: {
                      ...cargo,
                      ...turnSnap.cargoPatch,
                      siegeReport: report,
                      resolvedPath: [{ q: Number(m.to_q), r: Number(m.to_r) }, { q: siegeRetDest.to_q, r: siegeRetDest.to_r }],
                    },
                  });
                }
              } else {
                const tradeCity = findRegionalTradeCityAtHex(Number(m.to_q), Number(m.to_r), Number(season?.grid_size || 900));
                const targetOutpostAny = !tradeCity
                  ? await findOutpostAtHex(tx, season.season_id, Number(m.to_q), Number(m.to_r))
                  : null;
                const isFriendlyOutpost = Boolean(
                  targetOutpostAny && canAccessOutpostResupply(targetOutpostAny, txPlayer, targetOutpostAny._ownerPlayer),
                );
                const targetOutpost = targetOutpostAny && !isFriendlyOutpost ? targetOutpostAny : null;
                const hasOutpostCols = 'to_outpost_id' in m && 'relay_meta' in m;

                if (targetOutpost) {
                  const raidRes = await resolveOutpostSupplyCutRaid(tx, m, targetOutpost, {
                    nowMs: arriveMs,
                    seasonId: season.season_id,
                    attackerPlayer: txPlayer,
                  });
                  // Apply attacker casualties/wounded consistently (Finding #6)
                  const clash = raidRes.clash || { attackerLosses: 0, attackerWounded: 0, attackerSurvivors: atkGroup.count, defenderLosses: 0, defenderWounded: 0 };
                  if (!cargo.unitsDeductedFromSource && !m.from_outpost_id && atkGroup.count > 0 && clash.attackerLosses > 0) {
                    const lossFrac = clash.attackerLosses / atkGroup.count;
                    const woundFrac = clash.attackerWounded / Math.max(1, clash.attackerLosses);
                    for (const [ut, cnt] of Object.entries(atkUnitsMap)) {
                      if (ut === 'worker' || cnt <= 0) continue;
                      const lost = Math.min(cnt, Math.round(cnt * lossFrac));
                      const wnd = Math.round(lost * woundFrac);
                      if (lost > 0) {
                        await tx.query(
                          `UPDATE realm.army_units
                           SET count = GREATEST(0, count - $1), wounded = wounded + $2, updated_at = $3::timestamptz
                           WHERE citadel_id = $4 AND unit_type = $5;`,
                          [lost, wnd, nowIso, txCitadel.citadel_id, ut],
                        );
                      }
                    }
                  }
                  const scaledUnitsJson = scaleUnitsJsonForSurvivors(m.units_json, clash.attackerSurvivors);

                  const raidSummary = raidRes.attackerWon
                    ? `Đột kích Tiền Đồn ${targetOutpost.name} THẮNG! Cướp ${raidRes.loot.food} Lương, ${raidRes.loot.water} Nước (pvp_spoils • 0 TL • 0% Chư Hầu)${raidRes.razed ? ' và thiêu rụi thành Phế Tích!' : ` (hạ xuống Lv.${raidRes.newLevel})!`}`
                    : `Đột kích Tiền Đồn ${targetOutpost.name} THẤT BẠI (tổn thất ${clash.attackerLosses} quân, thương binh ${clash.attackerWounded})!`;
                  const atkRaidReport = buildDetailedBattleReport({
                    id: `br_op_${m.march_id}`,
                    type: 'outpost_raid',
                    kind: 'outpost_raid',
                    at: arriveIso,
                    outcome: raidRes.attackerWon ? 'victory' : 'defeat',
                    title: raidRes.attackerWon ? `Cắt Tiếp Tế Thành Công: ${targetOutpost.name}` : `Đột Kích Tiền Đồn Thất Bại: ${targetOutpost.name}`,
                    summary: raidSummary,
                    targetName: targetOutpost.name,
                    q: Number(targetOutpost.center_q),
                    r: Number(targetOutpost.center_r),
                    attackerUnits: atkGroup.count,
                    defenderUnits: Number(raidRes.defenderUnitsCount || 0),
                    attackerLosses: clash.attackerLosses,
                    defenderLosses: clash.defenderLosses,
                    woundedRecovered: clash.attackerWounded,
                    vassalized: false,
                    extra: { raid: raidRes },
                  });
                  pMeta = appendBattleReport(pMeta, atkRaidReport);
                  playerDirty = true;

                  // Persist Defender Battle Report on defender player (Finding #6)
                  const defPid = raidRes.defenderPlayerId || targetOutpost.player_id;
                  if (defPid) {
                    const defPRes = await tx.query(`SELECT player_id, meta FROM realm.players WHERE player_id = $1 LIMIT 1 FOR UPDATE;`, [defPid]);
                    const defPRow = defPRes?.rows?.[0];
                    if (defPRow) {
                      const defReport = buildDetailedBattleReport({
                        id: `br_def_op_${m.march_id}`,
                        type: 'outpost_raid',
                        kind: 'outpost_raid',
                        at: arriveIso,
                        outcome: raidRes.attackerWon ? 'defeat' : 'victory',
                        title: raidRes.attackerWon ? `Tiền Đồn ${targetOutpost.name} Bị Đột Kích` : `Thủ Tiền Đồn ${targetOutpost.name} Thành Công`,
                        summary: raidRes.attackerWon
                          ? `${myOwnerName || txCitadel.name} đã đột kích ${targetOutpost.name} (cướp ${raidRes.loot.food} Lương, ${raidRes.loot.water} Nước • 0 TL • 0% Chư Hầu)${raidRes.razed ? ' và phá thành Phế Tích!' : ` (hạ xuống Lv.${raidRes.newLevel}).`}`
                          : `Đã đẩy lùi ${myOwnerName || txCitadel.name} đột kích ${targetOutpost.name} (địch tổn thất ${clash.attackerLosses} quân).`,
                        targetName: myOwnerName || txCitadel.name,
                        q: Number(targetOutpost.center_q),
                        r: Number(targetOutpost.center_r),
                        attackerUnits: atkGroup.count,
                        defenderUnits: Number(raidRes.defenderUnitsCount || 0),
                        attackerLosses: clash.attackerLosses,
                        defenderLosses: clash.defenderLosses,
                        woundedRecovered: clash.defenderWounded,
                        vassalized: false,
                        extra: { raid: raidRes },
                      });
                      const nextDefMeta = appendBattleReport(unwrapPlayerMeta(defPRow.meta), defReport);
                      await tx.query(
                        `UPDATE realm.players SET meta = $1::jsonb, updated_at = $2::timestamptz WHERE player_id = $3;`,
                        [JSON.stringify(nextDefMeta), nowIso, defPRow.player_id],
                      );
                    }
                  }
                  recentEvents.push(raidSummary);

                  const retDest = m.from_outpost_id
                    ? await resolveReturnDestination(tx, m, { mainCitadel: txCitadel, forRecall: true })
                    : { rerouted: false, targetType: 'citadel', to_q: txCitadel.center_q, to_r: txCitadel.center_r };
                  const raidLootPayload = raidRes.attackerWon && clash.attackerSurvivors > 0 ? raidRes.loot : null;

                  if (clash.attackerSurvivors <= 0) {
                    await tx.query(
                      `UPDATE realm.marches SET status = 'arrived', cur_q = $1, cur_r = $2, units_json = $3::jsonb, cargo_json = $4::jsonb, updated_at = $5::timestamptz WHERE march_id = $6;`,
                      [targetOutpost.center_q, targetOutpost.center_r, JSON.stringify(scaledUnitsJson), JSON.stringify({ ...cargo, ...turnSnap.cargoPatch, siegeReport: atkRaidReport }), nowIso, m.march_id],
                    );
                  } else if (nowMs >= returnEtaMs) {
                    const endSnap = snapshotMarchSupplies({ ...m, units_json: scaledUnitsJson, cargo_json: { ...cargo, ...turnSnap.cargoPatch } }, returnEtaMs, season?.starts_at || null);
                    const survUnitsMap = extractUnitsMapFromMarch({ units_json: scaledUnitsJson });
                    const landed = await depositReturnToDestination({
                      retDest,
                      unitsMap: survUnitsMap,
                      needsUnitCredit: Boolean(cargo.unitsDeductedFromSource || m.from_outpost_id),
                      addFood: Math.max(0, Number(raidLootPayload?.food || 0)) + Math.floor(endSnap.sup.foodTonsLeft || 0),
                      addWater: Math.max(0, Number(raidLootPayload?.water || 0)) + Math.floor(endSnap.sup.waterTonsLeft || 0),
                      addItems: raidLootPayload?.raw || {},
                    });
                    await tx.query(
                      `UPDATE realm.marches SET status = 'arrived', cur_q = $1, cur_r = $2, units_json = $3::jsonb, cargo_json = $4::jsonb, updated_at = $5::timestamptz WHERE march_id = $6;`,
                      [landed.q, landed.r, JSON.stringify(scaledUnitsJson), JSON.stringify({ ...cargo, ...endSnap.cargoPatch, siegeReport: atkRaidReport }), nowIso, m.march_id],
                    );
                  } else {
                    const nextCargo = {
                      ...cargo,
                      ...turnSnap.cargoPatch,
                      ...(raidLootPayload ? { raidLoot: raidLootPayload } : {}),
                      siegeReport: atkRaidReport,
                      resolvedPath: [{ q: Number(m.to_q), r: Number(m.to_r) }, { q: retDest.to_q, r: retDest.to_r }],
                    };
                    await transitionMarchToReturning(m, retDest, {
                      arriveIso,
                      returnEtaIso: new Date(returnEtaMs).toISOString(),
                      nextUnitsJson: scaledUnitsJson,
                      nextCargo,
                    });
                  }
                } else if (targetOutpostAny && isFriendlyOutpost) {
                  // Target became Ally/Clan mid-march: strictly ZERO friendly-fire raid!
                  let abortTurnSnap = turnSnap;
                  if (targetOutpostAny.status === 'active') {
                    const resup = await resupplyMarchAtFriendlyOutpost(tx, m, targetOutpostAny, txPlayer, targetOutpostAny._ownerPlayer, arriveMs);
                    if (resup?.resupplied) {
                      Object.assign(cargo, m.cargo_json || {});
                      abortTurnSnap = snapshotMarchSupplies(m, arriveMs, season?.starts_at || null);
                    }
                  }
                  const abortRetDest = m.from_outpost_id
                    ? await resolveReturnDestination(tx, m, { mainCitadel: txCitadel, forRecall: true })
                    : { rerouted: false, targetType: 'citadel', to_q: txCitadel.center_q, to_r: txCitadel.center_r };
                  await transitionMarchToReturning(m, abortRetDest, {
                    arriveIso,
                    returnEtaIso: new Date(returnEtaMs).toISOString(),
                    nextCargo: {
                      ...cargo,
                      ...abortTurnSnap.cargoPatch,
                      resolvedPath: [{ q: Number(m.to_q), r: Number(m.to_r) }, { q: abortRetDest.to_q, r: abortRetDest.to_r }],
                    },
                  });
                  recentEvents.push(`Tiền Đồn ${targetOutpostAny.name} thuộc phe Đồng Minh/Gia Tộc — hủy đột kích và chuyển sang rút quân an toàn.`);
                } else if (tradeCity) {
                  const npcClash = resolveArmyClash(atkGroup, { type: 'shield', count: 450, atk: 150, def: 220, trainLv: 8 }, { isCitadelDefense: true });
                  const isOutpostOriginNpc = Boolean(cargo.unitsDeductedFromSource || m.from_outpost_id);
                  if (!isOutpostOriginNpc && atkGroup.count > 0 && npcClash.attackerLosses > 0) {
                    const lossFrac = npcClash.attackerLosses / atkGroup.count;
                    for (const [ut, cnt] of Object.entries(atkUnitsMap)) {
                      if (ut === 'worker' || cnt <= 0) continue;
                      const lost = Math.min(cnt, Math.round(cnt * lossFrac));
                      if (lost > 0) {
                        await tx.query(
                          `UPDATE realm.army_units SET count = GREATEST(0, count - $1), updated_at = $2::timestamptz WHERE citadel_id = $3 AND unit_type = $4;`,
                          [lost, nowIso, txCitadel.citadel_id, ut],
                        );
                      }
                    }
                  }
                  const scaledNpcUnitsJson = scaleUnitsJsonForSurvivors(m.units_json, npcClash.attackerSurvivors);
                  if (!npcClash.attackerWon) {
                    const npcVassal = await applyVassalageConquest(tx, `npc_city_${tradeCity.id}`, txPlayer.player_id, {
                      nowMs: arriveMs,
                      seasonId: season.season_id,
                      tributePct: 15,
                    });
                    pMeta = {
                      ...pMeta,
                      tribute_pct: npcVassal.tributePct,
                      vassalized_at: npcVassal.vassalizedAt,
                      rebellion_eligible_at: npcVassal.rebellionEligibleAt,
                    };
                    pMeta = appendBattleReport(pMeta, buildDetailedBattleReport({
                      id: `br_${m.march_id}`,
                      type: 'siege',
                      kind: 'npc_city_counter',
                      at: arriveIso,
                      outcome: 'defeat',
                      title: `Công Thành ${tradeCity.city} Thất Bại`,
                      summary: `Đánh ${tradeCity.city} thất bại! Tổn thất ${npcClash.attackerLosses} quân và bị ép làm Chư Hầu (cống nạp 15%).`,
                      targetName: tradeCity.city,
                      q: Number(m.to_q),
                      r: Number(m.to_r),
                      attackerUnits: atkGroup.count,
                      defenderUnits: 450,
                      attackerLosses: npcClash.attackerLosses,
                      vassalized: true,
                      extra: {
                        attackerName: myOwnerName || txCitadel.name,
                        defenderName: tradeCity.city,
                        attackerWon: false,
                      },
                    }));
                    playerDirty = true;
                    recentEvents.push(`Đánh ${tradeCity.city} thất bại! Thành Thương phản công ép bạn làm Chư Hầu (cống nạp 15%)!`);
                  }
                  const npcRetDest = m.from_outpost_id
                    ? await resolveReturnDestination(tx, m, { mainCitadel: txCitadel, forRecall: true })
                    : { rerouted: false, targetType: 'citadel', to_q: txCitadel.center_q, to_r: txCitadel.center_r };
                  let landedQ = npcRetDest.to_q;
                  let landedR = npcRetDest.to_r;
                  if (npcClash.attackerSurvivors > 0) {
                    const landed = await depositReturnToDestination({
                      retDest: npcRetDest,
                      unitsMap: extractUnitsMapFromMarch({ units_json: scaledNpcUnitsJson }),
                      needsUnitCredit: isOutpostOriginNpc,
                      addFood: Math.floor(turnSnap.sup.foodTonsLeft || 0),
                      addWater: Math.floor(turnSnap.sup.waterTonsLeft || 0),
                    });
                    landedQ = landed.q;
                    landedR = landed.r;
                  }
                  await tx.query(
                    `UPDATE realm.marches SET status = 'arrived', cur_q = $1, cur_r = $2, units_json = $3::jsonb, updated_at = $4::timestamptz WHERE march_id = $5;`,
                    [landedQ, landedR, JSON.stringify(scaledNpcUnitsJson), nowIso, m.march_id],
                  );
                } else {
                  const emptyRetDest = m.from_outpost_id
                    ? await resolveReturnDestination(tx, m, { mainCitadel: txCitadel, forRecall: true })
                    : { rerouted: false, targetType: 'citadel', to_q: txCitadel.center_q, to_r: txCitadel.center_r };
                  const landed = await depositReturnToDestination({
                    retDest: emptyRetDest,
                    unitsMap: extractUnitsMapFromMarch(m),
                    needsUnitCredit: Boolean(cargo.unitsDeductedFromSource || m.from_outpost_id),
                    addFood: Math.floor(turnSnap.sup.foodTonsLeft || 0),
                    addWater: Math.floor(turnSnap.sup.waterTonsLeft || 0),
                  });
                  await tx.query(
                    `UPDATE realm.marches SET status = 'arrived', cur_q = $1, cur_r = $2, updated_at = $3::timestamptz WHERE march_id = $4;`,
                    [landed.q, landed.r, nowIso, m.march_id],
                  );
                }
              }
            } else if (m.mission_type === 'pet_skirmish' && m.status === 'marching' && cargo.petDeployment) {
              const pd = cargo.petDeployment;
              const depRes = await tx.query(
                `SELECT * FROM realm.pet_deployments WHERE deployment_id = $1 LIMIT 1 FOR UPDATE;`,
                [pd.deploymentId],
              );
              const depRow = depRes?.rows?.[0];
              if (depRow && depRow.status !== 'dead') {
                const targetCit = await findTargetCitadelAtHex(tx, season.season_id, Number(m.to_q), Number(m.to_r), auth.userId);
                let enemyGroup = { type: 'infantry', count: 140, atk: 110, def: 110, trainLv: 2 };
                let killerName = 'Quái Thú Hoang Dã';
                if (targetCit) {
                  const defArmyRes = await tx.query(`SELECT unit_type, count FROM realm.army_units WHERE citadel_id = $1;`, [targetCit.citadel_id]);
                  const defMap = {};
                  for (const r of (defArmyRes?.rows || [])) defMap[r.unit_type] = Math.max(0, Math.floor(Number(r.count || 0)));
                  enemyGroup = resolvePrimaryCombatGroup(defMap, 3, 25);
                  if (enemyGroup.count < 80) enemyGroup = { ...enemyGroup, count: 160, atk: 120, def: 120 };
                  killerName = targetCit.name || 'Thành Địch';
                }
                const encAngles = Math.max(0, Math.floor(Number(pd.encirclementAngles || 0)));
                const skirmish = resolvePetVsArmySkirmish(depRow, enemyGroup, { encirclementAngles: encAngles });
                const isForceFatal = Boolean(pd.forceLethalTest);
                const finalHpPct = isForceFatal ? 0 : skirmish.remainingHpPct;
                const isLethal = isForceFatal || skirmish.isLethal;
                const shouldRetreat = !isLethal && (skirmish.shouldAutoRetreat || Boolean(pd.forceAutoRetreatTest));

                if (isLethal) {
                  // Phase 1 (Pure PG inside realmTx, ZERO JS withGlobalUserLock):
                  // Atomically transition pet_deployments -> 'dead', spawn Hero Shrine & enqueue DM outbox.
                  // Discord PostgREST permadeath runs AFTER realmTx commits to eliminate PG<->JS AB-BA deadlocks & partial commits!
                  const permDeploySnapshot = { ...depRow, hp_pct: 0, cur_q: Number(m.to_q), cur_r: Number(m.to_r) };
                  const permKillerInfo = { killerName, q: Number(m.to_q), r: Number(m.to_r), reason: 'pet_skirmish_defeat' };
                  const shrineResult = await applyRealmPermadeathPg(tx, {
                    userId: auth.userId,
                    seasonId: season.season_id,
                    petDeployRow: permDeploySnapshot,
                    killerInfo: permKillerInfo,
                    destroyedItemIds: [],
                    preservedSignatureIds: [],
                    refundedWalletLt: 0,
                  });
                  const reportId = `br_pet_${m.march_id}`;
                  const prelimSummary = `SINH TỬ: ${pd.petName} đã tử trận trước ${killerName} tại (${m.to_q}, ${m.to_r})! Đã dựng Đài Anh Linh (đang hoàn tất bảo toàn Cứu Cực & Ví Bé LT).`;
                  pMeta = appendBattleReport(pMeta, buildDetailedBattleReport({
                    id: reportId,
                    type: 'pet_skirmish',
                    kind: 'pet_permadeath',
                    at: arriveIso,
                    outcome: 'permadeath',
                    title: `Sinh Tử Linh Thú: ${pd.petName} Tử Trận`,
                    summary: prelimSummary,
                    targetName: killerName,
                    q: Number(m.to_q),
                    r: Number(m.to_r),
                    attackerUnits: 1,
                    defenderUnits: enemyGroup.count || 0,
                    defenderLosses: Math.max(0, Math.floor(Number(skirmish.enemyLosses || 0))),
                    petName: pd.petName,
                    petOutcome: 'permadeath',
                    extra: {
                      defenderName: killerName,
                      destroyedItems: [],
                      preservedSignatures: [],
                      refundedWalletLt: 0,
                      permadeathPending: true,
                    },
                  }));
                  playerDirty = true;
                  recentEvents.push(prelimSummary);
                  await tx.query(
                    `UPDATE realm.marches SET status = 'arrived', cur_q = $1, cur_r = $2, cargo_json = $3::jsonb, updated_at = $4::timestamptz WHERE march_id = $5;`,
                    [m.to_q, m.to_r, JSON.stringify({ ...cargo, petPermadeathPending: true, shrineResult }), nowIso, m.march_id],
                  );
                  deferredPermadeaths.push({
                    marchId: m.march_id,
                    reportId,
                    outboxId: shrineResult.outboxId,
                    depRow: permDeploySnapshot,
                    killerInfo: permKillerInfo,
                    pd,
                    killerName,
                    q: Number(m.to_q),
                    r: Number(m.to_r),
                    cargo,
                    shrineResult,
                  });
                } else if (shouldRetreat) {
                  const retreatHp = Math.min(25, Math.max(1, Math.round(finalHpPct || 20)));
                  const retreat = triggerPetAutoRetreat(
                    {
                      ...depRow,
                      hp_pct: retreatHp,
                      cur_q: Number(m.to_q),
                      cur_r: Number(m.to_r),
                      home_q: txCitadel.center_q,
                      home_r: txCitadel.center_r,
                      pet_train_lv: Number(txPlayer.pet_train_lv || 0),
                    },
                    arriveMs,
                    { pursuerCavalryLv: Number(pd.pursuerCavalryLv || 0) },
                  );
                  await tx.query(
                    `UPDATE realm.pet_deployments
                     SET status = 'retreating', hp_pct = $1, cur_q = $2, cur_r = $3, updated_at = $4::timestamptz
                     WHERE deployment_id = $5;`,
                    [retreatHp, retreat.disengageHex.q, retreat.disengageHex.r, nowIso, depRow.deployment_id],
                  );
                  await tx.query(
                    `UPDATE realm.marches
                     SET status = 'retreating', from_q = $1, from_r = $2, to_q = $3, to_r = $4, cur_q = $1, cur_r = $2,
                         pace_min_per_hex = $5, started_at = $6::timestamptz, eta_at = $7::timestamptz,
                         cargo_json = $8::jsonb, updated_at = $9::timestamptz
                     WHERE march_id = $10;`,
                    [
                      retreat.disengageHex.q,
                      retreat.disengageHex.r,
                      txCitadel.center_q,
                      txCitadel.center_r,
                      retreat.paceMinPerHex,
                      arriveIso,
                      retreat.etaAt,
                      JSON.stringify({ ...cargo, autoRetreat: retreat }),
                      nowIso,
                      m.march_id,
                    ],
                  );
                  const retreatSummary = `${pd.petName} chạm ${retreatHp}% HP khi giao tranh với ${killerName} → kích hoạt Tự Rút Lui 1 ô (${retreat.paceMinPerHex}p/ô, Kỵ Binh cần ~${retreat.cavalryCatchupHexes || 100} ô mới đuổi kịp)!`;
                  pMeta = appendBattleReport(pMeta, buildDetailedBattleReport({
                    id: `br_pet_${m.march_id}`,
                    type: 'pet_skirmish',
                    kind: 'pet_auto_retreat',
                    at: arriveIso,
                    outcome: 'auto_retreat',
                    title: `Linh Thú Tự Rút Lui: ${pd.petName}`,
                    summary: retreatSummary,
                    targetName: killerName,
                    q: Number(m.to_q),
                    r: Number(m.to_r),
                    attackerUnits: 1,
                    defenderUnits: enemyGroup.count || 0,
                    defenderLosses: Math.max(0, Math.floor(Number(skirmish.enemyLosses || 0))),
                    petName: pd.petName,
                    petOutcome: 'auto_retreat',
                    extra: {
                      remainingHpPct: retreatHp,
                      paceMinPerHex: retreat.paceMinPerHex,
                      cavalryCatchupHexes: retreat.cavalryCatchupHexes,
                    },
                  }));
                  playerDirty = true;
                  recentEvents.push(retreatSummary);
                } else {
                  const retEta = new Date(arriveMs + legMs).toISOString();
                  const remHp = Math.max(1, Math.round(finalHpPct));
                  await tx.query(
                    `UPDATE realm.pet_deployments SET hp_pct = $1, updated_at = $2::timestamptz WHERE deployment_id = $3;`,
                    [remHp, nowIso, depRow.deployment_id],
                  );
                  await tx.query(
                    `UPDATE realm.marches
                     SET status = 'returning', from_q = $1, from_r = $2, to_q = $3, to_r = $4, cur_q = $1, cur_r = $2,
                         started_at = $5::timestamptz, eta_at = $6::timestamptz, updated_at = $7::timestamptz
                     WHERE march_id = $8;`,
                    [m.to_q, m.to_r, txCitadel.center_q, txCitadel.center_r, arriveIso, retEta, nowIso, m.march_id],
                  );
                  const winSummary = `${pd.petName} giao tranh thắng lợi trước ${killerName} tại (${m.to_q}, ${m.to_r}) (còn ${remHp}% HP) và đang quay về Thành!`;
                  pMeta = appendBattleReport(pMeta, buildDetailedBattleReport({
                    id: `br_pet_${m.march_id}`,
                    type: 'pet_skirmish',
                    kind: 'pet_victory',
                    at: arriveIso,
                    outcome: 'victory',
                    title: `Chiến Thắng Linh Thú: ${pd.petName}`,
                    summary: winSummary,
                    targetName: killerName,
                    q: Number(m.to_q),
                    r: Number(m.to_r),
                    attackerUnits: 1,
                    defenderUnits: enemyGroup.count || 0,
                    defenderLosses: Math.max(0, Math.floor(Number(skirmish.enemyLosses || 0))),
                    petName: pd.petName,
                    petOutcome: 'victory',
                    extra: {
                      remainingHpPct: remHp,
                    },
                  }));
                  playerDirty = true;
                  recentEvents.push(winSummary);
                }
              } else {
                await tx.query(`UPDATE realm.marches SET status = 'arrived', updated_at = $1::timestamptz WHERE march_id = $2;`, [nowIso, m.march_id]);
              }
            } else if (m.status === 'returning' || m.status === 'retreating') {
              // Pinned Review Focus #3 & Finding #5: Live returning-march settlement with razed-outpost reroute AND active outpost delivery!
              const hasOutpostCols = 'to_outpost_id' in m && 'relay_meta' in m;
              const existingRelay = m.relay_meta && typeof m.relay_meta === 'object' ? { ...m.relay_meta } : {};
              const hasOutpostRef = Boolean(m.from_outpost_id || m.to_outpost_id || existingRelay.originOutpostId || cargo.fromOutpostId);
              const retDest = (hasOutpostRef && !existingRelay.reroutedToCitadelId)
                ? await resolveReturnDestination(tx, m, { mainCitadel: txCitadel })
                : { rerouted: false, targetType: 'citadel', citadelId: txCitadel.citadel_id, to_q: txCitadel.center_q, to_r: txCitadel.center_r };

              if (retDest.rerouted) {
                const pivotQ = Math.trunc(Number(m.to_q ?? m.cur_q ?? txCitadel.center_q));
                const pivotR = Math.trunc(Number(m.to_r ?? m.cur_r ?? txCitadel.center_r));
                const extraDist = hexDistance(pivotQ, pivotR, txCitadel.center_q, txCitadel.center_r);
                const pace = Number(m.pace_min_per_hex || 3.0) > 0 ? Number(m.pace_min_per_hex || 3.0) : 3.0;
                const rerouteEtaMs = arriveMs + Math.round(extraDist * pace * 60_000);
                const nextRelay = {
                  ...existingRelay,
                  reroutedFromOutpostId: retDest.clearedOutpostId,
                  rerouteReason: retDest.reason,
                  reroutedToCitadelId: txCitadel.citadel_id,
                  reroutedAt: arriveIso,
                };
                recentEvents.push('Tiền Đồn xuất phát đã bị thiêu rụi — đoàn quân tự động chuyển hướng an toàn về Thành Chính!');
                if (nowMs < rerouteEtaMs) {
                  const rerouteCargo = {
                    ...cargo,
                    ...turnSnap.cargoPatch,
                    resolvedPath: [{ q: pivotQ, r: pivotR }, { q: txCitadel.center_q, r: txCitadel.center_r }],
                  };
                  if (hasOutpostCols) {
                    await tx.query(
                      `UPDATE realm.marches
                       SET status = $1, from_q = $2, from_r = $3, to_q = $4, to_r = $5, cur_q = $2, cur_r = $3,
                           to_outpost_id = NULL, relay_meta = $6::jsonb, started_at = $7::timestamptz, eta_at = $8::timestamptz,
                           cargo_json = $9::jsonb, updated_at = $10::timestamptz
                       WHERE march_id = $11;`,
                      [m.status, pivotQ, pivotR, txCitadel.center_q, txCitadel.center_r, JSON.stringify(nextRelay), arriveIso, new Date(rerouteEtaMs).toISOString(), JSON.stringify(rerouteCargo), nowIso, m.march_id],
                    );
                  } else {
                    await tx.query(
                      `UPDATE realm.marches
                       SET status = $1, from_q = $2, from_r = $3, to_q = $4, to_r = $5, cur_q = $2, cur_r = $3,
                           started_at = $6::timestamptz, eta_at = $7::timestamptz, cargo_json = $8::jsonb, updated_at = $9::timestamptz
                       WHERE march_id = $10;`,
                      [m.status, pivotQ, pivotR, txCitadel.center_q, txCitadel.center_r, arriveIso, new Date(rerouteEtaMs).toISOString(), JSON.stringify(rerouteCargo), nowIso, m.march_id],
                    );
                  }
                  continue;
                }
                existingRelay.reroutedFromOutpostId = nextRelay.reroutedFromOutpostId;
                existingRelay.rerouteReason = nextRelay.rerouteReason;
                existingRelay.reroutedToCitadelId = txCitadel.citadel_id;
                existingRelay.reroutedAt = arriveIso;
                existingRelay.deliveredToCitadelAt = nowIso;
              }

              const retUnits = extractUnitsMapFromMarch(m);
              // Fix Round 2 #1: Credit units STRICTLY if deducted from origin (NEVER from reroutedToCitadelId on a Citadel-origin march!)
              const needsUnitCredit = Boolean(cargo.unitsDeductedFromSource || m.from_outpost_id);

              if (retDest.targetType === 'outpost' && retDest.outpost) {
                const opLock = await tx.query(`SELECT * FROM realm.outposts WHERE outpost_id = $1 LIMIT 1 FOR UPDATE;`, [retDest.outpostId]);
                const destOp = opLock?.rows?.[0] || null;
                if (destOp && destOp.status !== 'ruined') {
                  const specs = getOutpostSpecs(destOp.specialty, destOp.level);
                  let addOpFood = !turnSnap.sup.isPetMarch ? Math.floor(turnSnap.sup.foodTonsLeft || 0) : 0;
                  let addOpWater = !turnSnap.sup.isPetMarch ? Math.floor(turnSnap.sup.waterTonsLeft || 0) : 0;
                  const addOpItems = {};
                  if (cargo.convoyPayload && (cargo.convoyCancelledReturn || m.mission_type === 'supply_convoy' || m.mission_type === 'garrison_transfer')) {
                    const cp = cargo.convoyPayload;
                    addOpFood += Math.max(0, Math.floor(Number(cp.food || 0)));
                    addOpWater += Math.max(0, Math.floor(Number(cp.water || 0)));
                    for (const [ck, cq] of Object.entries(cp.items || {})) {
                      addOpItems[ck] = (addOpItems[ck] || 0) + Math.max(0, Math.floor(Number(cq || 0)));
                    }
                  }
                  if (cargo.harvestedCargo && Number(cargo.harvestedCargo.qty || 0) > 0) {
                    addOpItems[cargo.harvestedCargo.rawId] = (addOpItems[cargo.harvestedCargo.rawId] || 0) + Math.floor(Number(cargo.harvestedCargo.qty || 0));
                  }
                  if (cargo.raidLoot) {
                    addOpFood += Math.max(0, Math.floor(Number(cargo.raidLoot.food || 0)));
                    addOpWater += Math.max(0, Math.floor(Number(cargo.raidLoot.water || 0)));
                    for (const [rk, rq] of Object.entries(cargo.raidLoot.raw || {})) {
                      addOpItems[rk] = (addOpItems[rk] || 0) + Math.max(0, Math.floor(Number(rq || 0)));
                    }
                  }
                  if (cargo.wildForage?.qty > 0) {
                    addOpItems[cargo.wildForage.rawId] = (addOpItems[cargo.wildForage.rawId] || 0) + Math.floor(Number(cargo.wildForage.qty || 0));
                    addOpFood += Math.floor(Number(cargo.wildForage.qty || 0));
                  }
                  const rawAlloc = allocateRawItemsIntoOutpostWithCap(destOp.inventory_json || {}, addOpItems, specs.rawCap);
                  const garAlloc = needsUnitCredit
                    ? allocateUnitsIntoOutpostWithCap(destOp.garrison_json || {}, retUnits, specs.garrisonCap)
                    : { nextGarrison: destOp.garrison_json || {}, overflow: {} };
                  const nextOpF = Math.min(specs.foodCap, Math.max(0, Math.floor(Number(destOp.food_stock || 0))) + addOpFood);
                  const nextOpW = Math.min(specs.waterCap, Math.max(0, Math.floor(Number(destOp.water_stock || 0))) + addOpWater);
                  const ovF = Math.max(0, (Math.floor(Number(destOp.food_stock || 0)) + addOpFood) - nextOpF);
                  const ovW = Math.max(0, (Math.floor(Number(destOp.water_stock || 0)) + addOpWater) - nextOpW);
                  await tx.query(
                    `UPDATE realm.outposts SET food_stock = $1, water_stock = $2, inventory_json = $3::jsonb, garrison_json = $4::jsonb, updated_at = $5::timestamptz WHERE outpost_id = $6;`,
                    [nextOpF, nextOpW, JSON.stringify(rawAlloc.nextInv), JSON.stringify(garAlloc.nextGarrison), nowIso, destOp.outpost_id],
                  );
                  if (ovF > 0 || ovW > 0 || Object.keys(rawAlloc.overflow).length > 0) {
                    foodStockVal = Math.min(50000, foodStockVal + ovF);
                    waterStockVal = Math.min(50000, waterStockVal + ovW);
                    for (const [ok, oq] of Object.entries(rawAlloc.overflow)) inv[ok] = Math.max(0, Math.floor(Number(inv[ok] || 0))) + oq;
                    citadelDirty = true;
                  }
                  if (needsUnitCredit && Object.keys(garAlloc.overflow).length > 0) {
                    await creditCitadelUnits(tx, txCitadel, txPlayer.player_id, season.season_id, garAlloc.overflow, nowIso);
                  }
                  await tx.query(
                    `UPDATE realm.marches SET status = 'arrived', cur_q = $1, cur_r = $2, cargo_json = $3::jsonb, updated_at = $4::timestamptz WHERE march_id = $5;`,
                    [destOp.center_q, destOp.center_r, JSON.stringify({ ...cargo, ...turnSnap.cargoPatch }), nowIso, m.march_id],
                  );
                  recentEvents.push(`Đoàn quân đã trở về ${destOp.name} an toàn!`);
                  continue;
                }
              }

              // Main Citadel delivery (standard return, recalled founding/convoy refund, OR rerouted from razed outpost!)
              if (cargo.outpostEvacuation) {
                const ev = cargo.outpostEvacuation;
                foodStockVal = Math.min(50000, foodStockVal + Math.max(0, Math.floor(Number(ev.food || 0))));
                waterStockVal = Math.min(50000, waterStockVal + Math.max(0, Math.floor(Number(ev.water || 0))));
                for (const [ik, iq] of Object.entries(ev.items || {})) {
                  inv[ik] = Math.max(0, Math.floor(Number(inv[ik] || 0))) + Math.max(0, Math.floor(Number(iq || 0)));
                }
                citadelDirty = true;
                recentEvents.push('Quân đồn trú & vật tư từ Tiền Đồn phá dỡ đã về tới Thành Chính an toàn!');
              } else if (cargo.foundOutpost && (cargo.foundOutpostCancelled || m.mission_type === 'found_outpost')) {
                const fo = cargo.foundOutpost;
                const totalCost = Math.max(0, Math.floor(Number(fo.foundingCostTl ?? OUTPOST_CONSTANTS.FOUNDING_COST_TL)));
                const hasSplit = fo.pvpSpent != null || fo.pureSpent != null;
                const refPvp = hasSplit ? Math.max(0, Math.min(totalCost, Math.floor(Number(fo.pvpSpent || 0)))) : 0;
                const refPure = hasSplit ? Math.max(0, Math.floor(Number(fo.pureSpent ?? Math.max(0, totalCost - refPvp)))) : totalCost;
                playerPvpSpoils += refPvp;
                playerTl += refPure;
                playerDirty = true;
                for (const [mk, mq] of Object.entries(fo.materialsSpent || OUTPOST_CONSTANTS.FOUNDING_MATERIALS)) {
                  inv[mk] = Math.max(0, Math.floor(Number(inv[mk] || 0))) + Math.max(0, Math.floor(Number(mq || 0)));
                }
                citadelDirty = true;
                recentEvents.push('Đoàn Khai Hoang đã thu hồi về Thành Chính — hoàn trả toàn bộ Tri Linh, vật liệu và Dân Công!');
              } else if (cargo.convoyPayload && (cargo.convoyCancelledReturn || m.mission_type === 'supply_convoy' || m.mission_type === 'garrison_transfer')) {
                const cp = cargo.convoyPayload;
                foodStockVal = Math.min(50000, foodStockVal + Math.max(0, Math.floor(Number(cp.food || 0))));
                waterStockVal = Math.min(50000, waterStockVal + Math.max(0, Math.floor(Number(cp.water || 0))));
                for (const [ck, cq] of Object.entries(cp.items || {})) {
                  inv[ck] = Math.max(0, Math.floor(Number(inv[ck] || 0))) + Math.max(0, Math.floor(Number(cq || 0)));
                }
                citadelDirty = true;
                recentEvents.push('Đoàn Hậu Cần đã thu hồi an toàn và hoàn nhập toàn bộ lương thực, vật tư vào Kho Thành!');
              } else if (cargo.harvestedCargo && Number(cargo.harvestedCargo.qty || 0) > 0) {
                const hc = cargo.harvestedCargo;
                const qAdd = Math.max(0, Math.floor(Number(hc.qty || 0)));
                inv[hc.rawId] = Math.max(0, Math.floor(Number(inv[hc.rawId] || 0))) + qAdd;
                if (FOOD_RAW_IDS.has(hc.rawId)) foodStockVal += Math.floor(qAdd * 0.5);
                citadelDirty = true;
                recentEvents.push(`Đoàn Dân Công đã mang +${qAdd} ${hc.rawName || hc.rawId} về Kho Thành!`);
              } else if (cargo.raidLoot) {
                const rl = cargo.raidLoot;
                foodStockVal = Math.min(50000, foodStockVal + Math.max(0, Math.floor(Number(rl.food || 0))));
                waterStockVal = Math.min(50000, waterStockVal + Math.max(0, Math.floor(Number(rl.water || 0))));
                for (const [rk, rq] of Object.entries(rl.raw || {})) {
                  inv[rk] = Math.max(0, Math.floor(Number(inv[rk] || 0))) + Math.max(0, Math.floor(Number(rq || 0)));
                }
                citadelDirty = true;
                recentEvents.push(`Đoàn đột kích đã áp tải chiến lợi phẩm (${rl.food || 0} Lương, ${rl.water || 0} Nước • pvp_spoils) về Thành Chính!`);
              } else if (cargo.tradeReturn) {
                await creditTradeReturnToPlayer(cargo.tradeReturn, m.march_id);
              } else if (cargo.tradeCancelledReturn && cargo.tradeOrder) {
                const to = cargo.tradeOrder;
                const refQty = Math.max(0, Math.floor(Number(to.qty || 0)));
                if (refQty > 0 && to.refinedItemId) {
                  inv[to.refinedItemId] = Math.max(0, Math.floor(Number(inv[to.refinedItemId] || 0))) + refQty;
                  citadelDirty = true;
                }
                recentEvents.push(`Đoàn Thương rút lui an toàn, hoàn trả ${refQty} ${to.itemName || to.refinedItemId} vào Kho Thành!`);
              } else if (cargo.petDeployment?.deploymentId) {
                await tx.query(
                  `UPDATE realm.pet_deployments SET status = 'idle', cur_q = $1, cur_r = $2, updated_at = $3::timestamptz WHERE deployment_id = $4 AND status <> 'dead';`,
                  [txCitadel.center_q, txCitadel.center_r, nowIso, cargo.petDeployment.deploymentId],
                );
                recentEvents.push(`${cargo.petDeployment.petName || 'Linh Thú'} đã rút lui an toàn về Thành Chính!`);
              } else if (cargo.wildForage?.qty > 0) {
                const wf = cargo.wildForage;
                inv[wf.rawId] = Math.max(0, Math.floor(Number(inv[wf.rawId] || 0))) + wf.qty;
                foodStockVal += wf.qty;
                citadelDirty = true;
                recentEvents.push(`Đoàn quân đã hoàn tất trinh sát/săn thú và mang +${wf.qty} thịt thú hoang về Thành!`);
              } else {
                recentEvents.push('Đoàn quân đã trở về Thành Chính an toàn!');
              }
              if (needsUnitCredit && Object.keys(retUnits).length > 0 && !existingRelay.unitsCreditedAt) {
                await creditCitadelUnits(tx, txCitadel, txPlayer.player_id, season.season_id, retUnits, nowIso);
                existingRelay.unitsCreditedAt = nowIso;
              }
              if (!turnSnap.sup.isPetMarch && (turnSnap.sup.foodTonsLeft > 0 || turnSnap.sup.waterTonsLeft > 0)) {
                foodStockVal = Math.min(50000, foodStockVal + Math.floor(turnSnap.sup.foodTonsLeft || 0));
                waterStockVal = Math.min(50000, waterStockVal + Math.floor(turnSnap.sup.waterTonsLeft || 0));
                citadelDirty = true;
              }
              if (hasOutpostCols && (existingRelay.reroutedToCitadelId || existingRelay.unitsCreditedAt)) {
                await tx.query(
                  `UPDATE realm.marches
                   SET status = 'arrived', to_q = $1, to_r = $2, cur_q = $1, cur_r = $2, to_outpost_id = NULL,
                       relay_meta = $3::jsonb, cargo_json = $4::jsonb, updated_at = $5::timestamptz
                   WHERE march_id = $6;`,
                  [txCitadel.center_q, txCitadel.center_r, JSON.stringify(existingRelay), JSON.stringify({ ...cargo, ...turnSnap.cargoPatch }), nowIso, m.march_id],
                );
              } else {
                await tx.query(
                  `UPDATE realm.marches
                   SET status = 'arrived', cur_q = $1, cur_r = $2, cargo_json = $3::jsonb, updated_at = $4::timestamptz
                   WHERE march_id = $5;`,
                  [txCitadel.center_q, txCitadel.center_r, JSON.stringify({ ...cargo, ...turnSnap.cargoPatch }), nowIso, m.march_id],
                );
              }
            } else {
              // Check live Owner / Ally / Clan friendly outpost resupply on arrival or along path (Finding #4)
              const friendlyOp = await findFriendlyOutpostForMarch(tx, season.season_id, m, txPlayer);
              let resupTurnSnap = turnSnap;
              if (friendlyOp && Number(turnSnap.sup.survivingPct ?? 100) > 0) {
                const resup = await resupplyMarchAtFriendlyOutpost(tx, m, friendlyOp, txPlayer, friendlyOp._ownerPlayer, arriveMs);
                if (resup?.resupplied) {
                  Object.assign(cargo, m.cargo_json || {});
                  resupTurnSnap = snapshotMarchSupplies(m, arriveMs, season?.starts_at || null);
                  recentEvents.push(
                    `Đoàn quân đã ghé Tiền Đồn ${friendlyOp.name} tiếp tế +${Math.round(resup.foodTaken)} Lương, +${Math.round(resup.waterTaken)} Nước${resup.isAllyResupply ? ' (Đồng Minh/Gia Tộc)' : ''}!`,
                  );
                }
              }
              const preUnitsMap = extractUnitsMapFromMarch(m);
              const settled = await settleArrivedOrBlockedMarches(tx, m, nowMs, {
                ...(season?.starts_at ? { seasonStartedAt: season.starts_at } : {}),
              });
              const settledMarch = settled?.march || m;
              const survivingUnits = Math.max(
                0,
                Math.floor(Number(settled?.survivingUnits ?? settledMarch?.units_json?.totalUnits ?? 0)),
              );
              const starvedLosses = Math.max(0, Math.floor(Number(settled?.starvedLosses || 0)));
              const isOutpostOriginStd = Boolean(cargo.unitsDeductedFromSource || m.from_outpost_id);

              // Deduct real starvation/dehydration deaths from Main Citadel army_units when troops were not pre-deducted
              if (!isOutpostOriginStd && starvedLosses > 0) {
                const postUnitsMap = survivingUnits > 0 ? extractUnitsMapFromMarch(settledMarch) : {};
                for (const [ut, preCnt] of Object.entries(preUnitsMap)) {
                  const lost = Math.max(0, preCnt - Math.max(0, Math.floor(Number(postUnitsMap[ut] || 0))));
                  if (lost > 0) {
                    await tx.query(
                      `UPDATE realm.army_units SET count = GREATEST(0, count - $1), updated_at = $2::timestamptz WHERE citadel_id = $3 AND unit_type = $4;`,
                      [lost, nowIso, txCitadel.citadel_id, ut],
                    );
                  }
                }
              }

              if (settled?.status === 'starved_wiped' || survivingUnits <= 0) {
                recentEvents.push(`Đoàn quân tại (${settled?.cur_q ?? m.to_q}, ${settled?.cur_r ?? m.to_r}) đã cạn lương thực/nước và bị xóa sổ toàn bộ!`);
                continue;
              }
              if (settled?.status === 'repairing') {
                recentEvents.push(`Đoàn quân tại (${settled?.cur_q ?? m.cur_q}, ${settled?.cur_r ?? m.cur_r}) bị gãy trục xe, đang tạm dừng sửa chữa (+${settled.wheelRepairDelayMinutes || 15}p).`);
                continue;
              }

              const activeMarch = settledMarch;
              const activeCargo = (activeMarch.cargo_json && typeof activeMarch.cargo_json === 'object')
                ? { ...cargo, ...activeMarch.cargo_json }
                : cargo;
              const uTotal = Math.max(0, Math.floor(Number(activeMarch.units_json?.totalUnits ?? survivingUnits)));
              const retDest = activeMarch.from_outpost_id
                ? await resolveReturnDestination(tx, activeMarch, { mainCitadel: txCitadel, forRecall: true })
                : { rerouted: false, targetType: 'citadel', to_q: txCitadel.center_q, to_r: txCitadel.center_r };
              const returnEtaMs = arriveMs + legMs;
              const wildForage = friendlyOp
                ? null
                : { rawId: 'raw_03_gia_suc', qty: Math.min(12, Math.max(4, Math.floor(uTotal / 8))) };
              if (nowMs >= returnEtaMs) {
                const endSnap = snapshotMarchSupplies({ ...activeMarch, cargo_json: { ...activeCargo, ...resupTurnSnap.cargoPatch } }, returnEtaMs, season?.starts_at || null);
                const landed = await depositReturnToDestination({
                  retDest,
                  unitsMap: extractUnitsMapFromMarch(activeMarch),
                  needsUnitCredit: isOutpostOriginStd,
                  addFood: (wildForage?.qty || 0) + Math.floor(endSnap.sup.foodTonsLeft || 0),
                  addWater: Math.floor(endSnap.sup.waterTonsLeft || 0),
                  addItems: wildForage ? { [wildForage.rawId]: wildForage.qty } : {},
                });
                await tx.query(
                  `UPDATE realm.marches SET status = 'arrived', cur_q = $1, cur_r = $2, units_json = $3::jsonb, cargo_json = $4::jsonb, updated_at = $5::timestamptz WHERE march_id = $6;`,
                  [landed.q, landed.r, JSON.stringify(activeMarch.units_json || {}), JSON.stringify({ ...activeCargo, ...endSnap.cargoPatch }), nowIso, activeMarch.march_id],
                );
                if (wildForage) {
                  recentEvents.push(`Đoàn quân (${uTotal} lính) đã khảo sát (${activeMarch.to_q}, ${activeMarch.to_r}) & săn +${wildForage.qty} gia súc hoang về ${landed.outpostName || 'Thành Chính'}!`);
                }
              } else {
                const nextCargo = {
                  ...activeCargo,
                  ...resupTurnSnap.cargoPatch,
                  ...(wildForage ? { wildForage } : {}),
                  resolvedPath: [{ q: Number(activeMarch.to_q), r: Number(activeMarch.to_r) }, { q: retDest.to_q, r: retDest.to_r }],
                };
                await transitionMarchToReturning(activeMarch, retDest, {
                  arriveIso,
                  returnEtaIso: new Date(returnEtaMs).toISOString(),
                  nextUnitsJson: starvedLosses > 0 ? activeMarch.units_json : null,
                  nextCargo,
                });
                if (!friendlyOp) {
                  recentEvents.push(`Đoàn quân (${uTotal} lính) đã tới (${activeMarch.to_q}, ${activeMarch.to_r}) và đang quay về ${retDest.targetType === 'outpost' ? (retDest.outpost?.name || 'Tiền Đồn') : 'Thành Chính'}!`);
                }
              }
            }
          }

          if (citadelDirty) {
            await tx.query(
              `UPDATE realm.citadels
               SET buildings_json = $1::jsonb, inventory_json = $2::jsonb, food_stock = $3, water_stock = $4, updated_at = $5::timestamptz
               WHERE citadel_id = $6;`,
              [JSON.stringify(bJson), JSON.stringify(inv), foodStockVal, waterStockVal, nowIso, txCitadel.citadel_id],
            );
          }
          if (playerDirty) {
            await tx.query(
              `UPDATE realm.players
               SET tri_linh = $1, pvp_spoils_tl = $2, meta = $3::jsonb, updated_at = $4::timestamptz
               WHERE player_id = $5;`,
              [playerTl, playerPvpSpoils, JSON.stringify(pMeta), nowIso, txPlayer.player_id],
            );
          }
        }, { pool });

        // Phase 2 (Post-commit, ZERO PG locks held): finalize Discord public.* permadeath inside withGlobalUserLock,
        // then enrich the persisted march/outbox/battle report with finalized destroyed/preserved/refund totals.
        for (const item of deferredPermadeaths) {
          try {
            const permRes = await executeRealPetPermadeath(
              auth.userId,
              item.depRow,
              item.killerInfo,
              {
                seasonId: season.season_id,
                realmCommitted: true,
                ...(opts.publicDbAdapter ? { publicDb: opts.publicDbAdapter } : {}),
              },
            );
            const permSummary = `SINH TỬ: ${item.pd.petName} đã tử trận trước ${item.killerName} tại (${item.q}, ${item.r})! Đã dựng Đài Anh Linh (giữ Cứu Cực + ${Number(permRes.refundedWalletLt || 0).toLocaleString('vi-VN')} LT Ví Bé, mất Pháp Bảo thường/Chân Thần).`;
            recentEvents.push(permSummary);
            const finalizedPayload = {
              petId: Number(item.depRow.pet_id),
              petType: item.depRow.pet_type || null,
              killerId: item.killerInfo?.killerId || null,
              destroyedItemIds: permRes.destroyedItemIds || [],
              destroyedDomainIds: permRes.destroyedDomainIds || [],
              preservedSignatureIds: permRes.preservedSignatureIds || [],
              refundedWalletLt: permRes.refundedWalletLt || 0,
              shrineCoords: { q: item.q, r: item.r },
            };
            await withRealmTransaction(async (postTx) => {
              await postTx.query(
                `UPDATE realm.marches SET cargo_json = $1::jsonb, updated_at = $2::timestamptz WHERE march_id = $3;`,
                [JSON.stringify({ ...item.cargo, petPermadeath: permRes, shrineResult: item.shrineResult }), nowIso, item.marchId],
              );
              await postTx.query(
                `UPDATE realm.dm_outbox SET payload = $1::jsonb, updated_at = $2::timestamptz WHERE outbox_id = $3;`,
                [JSON.stringify(finalizedPayload), nowIso, item.outboxId],
              );
              const pRowRes = await postTx.query(
                `SELECT meta FROM realm.players WHERE player_id = $1 LIMIT 1 FOR UPDATE;`,
                [player.player_id],
              );
              const curMeta = unwrapPlayerMeta(pRowRes?.rows?.[0]?.meta);
              if (Array.isArray(curMeta.battleReports)) {
                curMeta.battleReports = curMeta.battleReports.map((br) => (
                  br && br.id === item.reportId
                    ? {
                        ...br,
                        summary: permSummary,
                        extra: {
                          ...(br.extra || {}),
                          destroyedItems: permRes.destroyedItemIds || [],
                          destroyedDomains: permRes.destroyedDomainIds || [],
                          preservedSignatures: permRes.preservedSignatureIds || [],
                          refundedWalletLt: permRes.refundedWalletLt || 0,
                          permadeathPending: false,
                        },
                      }
                    : br
                ));
                await postTx.query(
                  `UPDATE realm.players SET meta = $1::jsonb, updated_at = $2::timestamptz WHERE player_id = $3;`,
                  [JSON.stringify(curMeta), nowIso, player.player_id],
                );
              }
            }, { pool });
          } catch (permErr) {
            console.error(`[RealmPermadeath] Deferred post-commit execution failed for pet ${item.depRow?.pet_id}:`, permErr?.message || permErr);
          }
        }

        // Re-fetch updated player, citadel, active marches, army units, vassals, outposts, otherOutposts & outpostTiles after settlement (Minor #14)
        const [pRef, cRef, mRef, aRef, vRef, opRef, otherOpRef, opTilesRef] = await Promise.all([
          safeQuery(`SELECT * FROM realm.players WHERE player_id = $1 LIMIT 1;`, [player.player_id]),
          safeQuery(`SELECT * FROM realm.citadels WHERE citadel_id = $1 LIMIT 1;`, [citadel.citadel_id]),
          safeQuery(
            `SELECT *
             FROM realm.marches
             WHERE season_id = $1 AND player_id = $2 AND status IN ('marching', 'returning', 'retreating', 'camping')
             ORDER BY started_at DESC
             LIMIT 30;`,
            [season.season_id, player.player_id],
          ),
          safeQuery(`SELECT unit_type, count, wounded, train_level FROM realm.army_units WHERE citadel_id = $1;`, [citadel.citadel_id]),
          safeQuery(
            `SELECT p.player_id, p.user_id, p.display_name, p.meta,
                    c.citadel_id, c.name AS citadel_name, c.center_q, c.center_r
             FROM realm.players p
             LEFT JOIN realm.citadels c ON c.player_id = p.player_id
             WHERE p.season_id = $1 AND p.vassal_lord_id = $2
             ORDER BY p.updated_at DESC;`,
            [season.season_id, player.player_id],
          ),
          safeQuery(
            `SELECT * FROM realm.outposts WHERE season_id = $1 AND user_id = $2 ORDER BY created_at ASC LIMIT 20;`,
            [season.season_id, auth.userId],
          ),
          safeQuery(
            `SELECT o.*, p.alliance_id, p.display_name, p.meta->>'owner_name' AS meta_owner_name,
                    p.meta->>'clan_id' AS meta_clan_id
             FROM realm.outposts o
             LEFT JOIN realm.players p ON p.player_id = o.player_id
             WHERE o.season_id = $1 AND o.user_id <> $2
             ORDER BY o.created_at ASC
             LIMIT 200;`,
            [season.season_id, auth.userId],
          ),
          safeQuery(
            `SELECT outpost_id, q, r, slot_index, building_id, building_level
             FROM realm.outpost_tiles
             WHERE season_id = $1
             ORDER BY outpost_id ASC, q ASC, r ASC, slot_index ASC;`,
            [season.season_id],
          ),
        ]);
        if (Array.isArray(opRef?.rows)) myOutpostRows = opRef.rows;
        if (Array.isArray(otherOpRef?.rows)) otherOutpostRows = otherOpRef.rows;
        if (Array.isArray(opTilesRef?.rows)) allOutpostTileRows = opTilesRef.rows;
        if (pRef?.rows?.[0]) {
          player = { ...pRef.rows[0], meta: unwrapPlayerMeta(pRef.rows[0].meta) };
          const updatedTl = Math.max(0, Math.floor(Number(player.tri_linh || 0)));
          const updatedNonBridge = Math.min(updatedTl, getPlayerNonBridgeableTl(player.meta || {}));
          economy.pureTl = updatedTl;
          economy.nonBridgeableTl = updatedNonBridge;
          economy.bridgeablePureTl = Math.max(0, updatedTl - updatedNonBridge);
          economy.pvpLootTl = Math.max(0, Math.floor(Number(player.pvp_spoils_tl || 0)));
        }
        if (cRef?.rows?.[0]) citadel = cRef.rows[0];
        if (Array.isArray(vRef?.rows)) {
          vassalsList = mapVassalRows(vRef.rows);
          vassalsCount = vassalsList.length;
        }
        marchRes = mRef;
        armyRes = aRef;
      } catch (settleErr) {
        console.warn('[RealmGateway] Lazy settlement warning:', settleErr?.message || settleErr);
      }
    }

    // Resolve Overlord Name if player is a Vassal (A9)
    if (player?.vassal_lord_id) {
      const lordId = String(player.vassal_lord_id);
      if (lordId.startsWith('npc_city_')) {
        const bId = Number(lordId.replace('npc_city_', ''));
        overlordName = BIOMES_BY_ID[bId]?.city || 'Thành Thương';
      } else {
        const lordRes = await safeQuery(
          `SELECT p.display_name, p.meta, c.name AS citadel_name
           FROM realm.players p
           LEFT JOIN realm.citadels c ON c.player_id = p.player_id
           WHERE p.player_id = $1 LIMIT 1;`,
          [lordId],
        );
        const lordRow = lordRes?.rows?.[0];
        const lordMeta = unwrapPlayerMeta(lordRow?.meta);
        overlordName = lordRow?.display_name || lordMeta.owner_name || lordRow?.citadel_name || lordId;
      }
    }

    // Hydrate Labyrinth (including 7-day chest cooldown computed against canonical nowMs — A7) & Pets
    const labRow = labRes?.rows?.[0] || null;
    const pMetaHyd = unwrapPlayerMeta(player?.meta);
    const lastChestClaimedAt = pMetaHyd.last_labyrinth_chest_at || pMetaHyd.labyrinth_last_chest_at || null;
    const lastChestMs = lastChestClaimedAt ? Date.parse(lastChestClaimedAt) : NaN;
    const hasValidLastChest = Number.isFinite(lastChestMs) && lastChestMs > 0;
    const nextChestAvailableAt = hasValidLastChest
      ? new Date(lastChestMs + LABYRINTH_CHEST_COOLDOWN_MS).toISOString()
      : null;
    const chestCooldownRemainingMs = hasValidLastChest
      ? Math.max(0, (lastChestMs + LABYRINTH_CHEST_COOLDOWN_MS) - nowMs)
      : 0;
    const chestOnCooldown = chestCooldownRemainingMs > 0;
    if (labRow) {
      const preset = LABYRINTH_PRESET_BY_ID[labRow.preset_id] || null;
      const lastUpdMs = labRow.updated_at ? Date.parse(labRow.updated_at) : nowMs;
      const elapsedH = labRow.is_open && Number.isFinite(lastUpdMs)
        ? Math.max(0, Math.min(168, (nowMs - lastUpdMs) / 3_600_000))
        : 0;
      const vph = preset ? Math.floor(preset.npcVisitorsPerHour * (1 + (preset.floorDepth - 1) * 0.05)) : 6;
      const accrued = Math.floor(vph * Math.max(0, Number(labRow.entry_fee_tl || 0)) * elapsedH);
      labyrinthState = {
        labyrinth_id: labRow.labyrinth_id,
        presetId: labRow.preset_id,
        bossPetId: labRow.boss_pet_id != null ? Number(labRow.boss_pet_id) : null,
        entryFeeTl: Math.max(0, Number(labRow.entry_fee_tl || 0)),
        floorDepth: Number(labRow.floor_depth || 1),
        totalVisitors: Math.max(0, Number(labRow.total_visitors || 0)),
        isOpen: Boolean(labRow.is_open),
        pendingRevenueTl: Math.max(0, Math.floor(Number(labRow.revenue_tl || 0))) + accrued,
        lastChestClaimedAt,
        chestOnCooldown,
        nextChestAvailableAt,
        chestCooldownRemainingMs,
      };
    } else {
      labyrinthState = {
        lastChestClaimedAt,
        chestOnCooldown,
        nextChestAvailableAt,
        chestCooldownRemainingMs,
        isOpen: false,
        pendingRevenueTl: 0,
      };
    }

    if (typeof opts.fetchUserPetsForRealm === 'function') {
      try {
        pets = await opts.fetchUserPetsForRealm(auth.userId, season.season_id, pool);
      } catch {
        pets = [];
      }
    } else {
      pets = await fetchUserPetsForRealmDefault(pool, auth.userId, season.season_id, safeQuery);
    }

    // Incoming hostile marches within 144-hex Citadel radar OR 24/36-hex Outpost Watchtower radar (Fix Round 2 #5)
    if (citadel) {
      const myQ = Number(citadel.center_q);
      const myR = Number(citadel.center_r);
      const activeMyOps = (myOutpostRows || []).filter((op) => op && op.status !== 'ruined');
      const watchtowerOutpostIds = new Set(
        (allOutpostTileRows || [])
          .filter((t) => t && String(t.building_id || t.buildingId || '') === 'bld_10_thap_trinh_sat')
          .map((t) => String(t.outpost_id)),
      );
      incomingHostileMarches = (rawHostileMarches || [])
        .map((hm) => {
          const interp = interpolateMarchHex(hm, nowMs);
          const dNow = hexDistance(interp.q, interp.r, myQ, myR);
          const dDest = hexDistance(Number(hm.to_q), Number(hm.to_r), myQ, myR);
          let nearOutpost = false;
          let minOutpostDist = Infinity;
          for (const op of activeMyOps) {
            const odNow = hexDistance(interp.q, interp.r, Number(op.center_q), Number(op.center_r));
            const odDest = hexDistance(Number(hm.to_q), Number(hm.to_r), Number(op.center_q), Number(op.center_r));
            const opRadarRadius = watchtowerOutpostIds.has(String(op.outpost_id))
              ? OUTPOST_CONSTANTS.RADAR_WATCHTOWER_HEXES
              : OUTPOST_CONSTANTS.RADAR_BASE_HEXES;
            if (odDest <= 2 || odNow <= opRadarRadius) {
              nearOutpost = true;
              if (odNow < minOutpostDist) minOutpostDist = odNow;
            }
          }
          if (dDest > 3 && dNow > 144 && !nearOutpost) return null;
          const uMap = extractUnitsMapFromMarch(hm);
          const totalUnits = Object.values(uMap).reduce((s, n) => s + n, 0)
            || Math.max(0, Math.floor(Number(hm.units_json?.totalUnits || 0)));
          return {
            march_id: hm.march_id,
            missionType: hm.mission_type || 'siege',
            from: { q: Number(hm.from_q), r: Number(hm.from_r) },
            to: { q: Number(hm.to_q), r: Number(hm.to_r) },
            q: interp.q,
            r: interp.r,
            progress: interp.progress,
            status: hm.status,
            startedAt: hm.started_at || null,
            etaAt: hm.eta_at || null,
            fromOutpostId: hm.from_outpost_id || hm.relay_meta?.originOutpostId || null,
            toOutpostId: hm.to_outpost_id || hm.relay_meta?.destOutpostId || null,
            relayMeta: hm.relay_meta && typeof hm.relay_meta === 'object' ? hm.relay_meta : {},
            leadUnit: deriveLeadUnitFromMarchRow(hm),
            totalUnits,
            distHexes: nearOutpost ? Math.min(dNow, minOutpostDist) : dNow,
            isHostile: true,
          };
        })
        .filter(Boolean);
    }

    for (const row of (armyRes?.rows || [])) {
      const ut = String(row?.unit_type || '').trim();
      if (!ut) continue;
      armyUnits[ut] = Math.max(0, Math.floor(Number(row.count || 0)));
      const w = Math.max(0, Math.floor(Number(row.wounded || 0)));
      if (w > 0) woundedUnits[ut] = w;
    }

    const otherRows = othersRes?.rows || [];
    const missingNameUserIds = [...new Set(
      otherRows
        .filter((c) => c?.user_id && !c.display_name && !c.meta_owner_name)
        .map((c) => String(c.user_id)),
    )];
    const profileUsernameByUid = new Map();
    if (missingNameUserIds.length > 0) {
      const profRes = await safeQuery(
        `SELECT user_id, username FROM public.users WHERE user_id = ANY($1::text[]);`,
        [missingNameUserIds],
      );
      for (const pr of (profRes?.rows || [])) {
        if (pr?.user_id && pr?.username) {
          profileUsernameByUid.set(String(pr.user_id), String(pr.username));
        }
      }
    }

    const tilesByCitadelId = new Map();
    for (const row of allSeasonTilesRows) {
      if (!row?.citadel_id) continue;
      const cid = String(row.citadel_id);
      if (!tilesByCitadelId.has(cid)) tilesByCitadelId.set(cid, []);
      tilesByCitadelId.get(cid).push(row);
    }

    otherCitadels = otherRows.map((c) => {
      const resolvedOwner = c.display_name
        || c.meta_owner_name
        || (c.user_id ? profileUsernameByUid.get(String(c.user_id)) : null)
        || c.name
        || 'Lãnh Chúa';
      const resolvedLabel = c.display_name
        || c.meta_owner_name
        || (c.user_id ? profileUsernameByUid.get(String(c.user_id)) : null)
        || c.name
        || 'Thành Láng Giềng';
      const otherTileRows = tilesByCitadelId.get(String(c.citadel_id)) || [];
      const otherTilesMap = buildTilesMapFromFacilityRows(otherTileRows);
      const otherBuildingsJson = {
        ...((c.buildings_json && typeof c.buildings_json === 'object') ? c.buildings_json : {}),
        tiles: otherTilesMap,
      };
      return {
        citadel_id: c.citadel_id,
        user_id: c.user_id,
        center_q: Number(c.center_q),
        center_r: Number(c.center_r),
        level: Number(c.level || 1),
        biome_id: c.biome_id != null ? Number(c.biome_id) : null,
        def_power: Number(c.def_power ?? 0),
        hp: Number(c.hp ?? 1000),
        max_hp: Number(c.max_hp ?? 1000),
        stability: Number(c.stability ?? 100),
        newbie_shield_until: c.newbie_shield_until || null,
        name: c.name || 'Thành Chính',
        ownerName: resolvedOwner,
        ownerLabel: resolvedLabel,
        buildings_json: otherBuildingsJson,
        buildingsJson: otherBuildingsJson,
        facilities: otherTileRows.map((f) => ({
          q: Number(f.q),
          r: Number(f.r),
          slotIndex: Number(f.slot_index || 0),
          facilityId: f.building_id,
          buildingId: f.building_id,
          level: Number(f.building_level || 1),
        })),
      };
    });
    facilities = (facRes?.rows || []).map((f) => ({
      q: Number(f.q),
      r: Number(f.r),
      slotIndex: Number(f.slot_index || 0),
      facilityId: f.building_id,
      buildingId: f.building_id,
      level: Number(f.building_level || 1),
    }));
    activeMarchRows = marchRes?.rows || [];
    marches = activeMarchRows.map((m) => {
      const interp = interpolateMarchHex(m, nowMs);
      const uMap = extractUnitsMapFromMarch(m);
      const totalUnits = Object.values(uMap).reduce((s, n) => s + n, 0)
        || Math.max(0, Math.floor(Number(m.units_json?.totalUnits || 0)));
      const cargo = (m.cargo_json && typeof m.cargo_json === 'object') ? m.cargo_json : {};
      const supplies = computeMarchSupplyStatus(m, nowMs, {
        ...(season?.starts_at ? { seasonStartedAt: season.starts_at } : {}),
      });
      return {
        march_id: m.march_id,
        missionType: m.mission_type || 'march',
        from: { q: Number(m.from_q), r: Number(m.from_r) },
        to: { q: Number(m.to_q), r: Number(m.to_r) },
        q: interp.q,
        r: interp.r,
        progress: interp.progress,
        status: m.status,
        startedAt: m.started_at || null,
        etaAt: m.eta_at || null,
        fromOutpostId: m.from_outpost_id || m.relay_meta?.originOutpostId || null,
        toOutpostId: m.to_outpost_id || m.relay_meta?.destOutpostId || null,
        relayMeta: m.relay_meta && typeof m.relay_meta === 'object' ? m.relay_meta : {},
        leadUnit: deriveLeadUnitFromMarchRow(m),
        hasScout: Boolean(m.has_scout || (uMap.scout || 0) > 0 || m.mission_type === 'scout'),
        totalUnits,
        units: uMap,
        cartsCount: Math.max(0, Math.floor(Number(m.carts_count || 0))),
        isRiverBoat: Boolean(cargo.useLinhChu),
        harvestTarget: cargo.harvestTarget || null,
        harvestedCargo: cargo.harvestedCargo || null,
        tradeOrder: cargo.tradeOrder || null,
        tradeReturn: cargo.tradeReturn || null,
        supplies,
        isHostile: false,
      };
    });
    if (player?.player_id && (!Array.isArray(player?.meta?.explored_corridors) || player.meta.explored_corridors.length === 0)) {
      const pastRes = await safeQuery(
        `SELECT mission_type, from_q, from_r, to_q, to_r, has_scout, units_json, cargo_json
         FROM realm.marches
         WHERE season_id = $1 AND player_id = $2 AND status = 'arrived'
         ORDER BY updated_at DESC
         LIMIT 60;`,
        [season.season_id, player.player_id],
      );
      if (Array.isArray(pastRes?.rows) && pastRes.rows.length > 0) {
        let backfilledMeta = (player.meta && typeof player.meta === 'object') ? { ...player.meta } : {};
        for (const pm of pastRes.rows) {
          backfilledMeta = appendExploredCorridorsFromMarch(backfilledMeta, pm);
        }
        player = { ...player, meta: backfilledMeta };
      }
    }
  }

  const rawInv = (citadel?.inventory_json && typeof citadel.inventory_json === 'object') ? citadel.inventory_json : {};
  const rawStock = {};
  const refinedStock = {};
  let rawTotal = 0;
  let refinedTotal = 0;
  for (const [k, v] of Object.entries(rawInv)) {
    const qty = Math.max(0, Math.floor(Number(v || 0)));
    if (qty <= 0) continue;
    if (k.startsWith('raw_')) {
      rawStock[k] = qty;
      rawTotal += qty;
    } else if (k.startsWith('ref_')) {
      refinedStock[k] = qty;
      refinedTotal += qty;
    }
  }
  const warehouse = {
    items: { ...rawInv },
    raw: rawStock,
    refined: refinedStock,
    rawTotal,
    refinedTotal,
    wagons: Math.max(0, Math.floor(Number(rawInv.wagon || 0))),
    boats: Math.max(0, Math.floor(Number(rawInv.boat || 0))),
  };
  const armyTotalCount = Object.values(armyUnits).reduce((s, n) => s + Math.max(0, Number(n || 0)), 0);
  const foodStock = citadel ? Math.max(0, Math.floor(Number(citadel.food_stock ?? 0))) : 0;
  const waterStock = citadel ? Math.max(0, Math.floor(Number(citadel.water_stock ?? 0))) : 0;
  const lastHarvestMs = player?.meta?.last_harvest_at ? Date.parse(player.meta.last_harvest_at) : 0;
  const harvestCooldownMs = 180_000;
  const harvestCooldownRemainingMs = Number.isFinite(lastHarvestMs) && lastHarvestMs > 0
    ? Math.max(0, lastHarvestMs + harvestCooldownMs - nowMs)
    : 0;

  const lastFarmHarvestMs = player?.meta?.last_farm_harvest_at ? Date.parse(player.meta.last_farm_harvest_at) : 0;
  const farmHarvestCooldownRemainingMs = Number.isFinite(lastFarmHarvestMs) && lastFarmHarvestMs > 0
    ? Math.max(0, lastFarmHarvestMs + harvestCooldownMs - nowMs)
    : 0;

  const nutrition = deriveCitadelNutritionFromState(facilities, rawInv);
  const pMetaOut = unwrapPlayerMeta(player?.meta);
  const alliancesMap = {};
  if (pMetaOut.alliances && typeof pMetaOut.alliances === 'object') {
    for (const [bKey, val] of Object.entries(pMetaOut.alliances)) {
      if (val === true || val?.allied === true) alliancesMap[String(bKey)] = true;
    }
  }
  const rawCityFav = (pMetaOut.city_favorability && typeof pMetaOut.city_favorability === 'object')
    ? pMetaOut.city_favorability
    : {};
  const cityFavorability = {};
  for (let bId = 0; bId <= 20; bId += 1) {
    const key = String(bId);
    cityFavorability[key] = Object.hasOwn(rawCityFav, key) && Number.isFinite(Number(rawCityFav[key]))
      ? Math.max(0, Math.min(100, Math.floor(Number(rawCityFav[key]))))
      : DEFAULT_CITY_FAVORABILITY;
  }
  let commerceLevel = 0;
  for (const f of facilities) {
    if (f.buildingId === 'bld_06_thuong_mai' || f.facilityId === 'thuong_mai' || f.facilityId === 'trade') {
      commerceLevel += Math.max(1, Number(f.level || 1));
    }
  }
  const battleReports = Array.isArray(pMetaOut.battle_reports) ? pMetaOut.battle_reports.slice(0, 20) : [];
  const autoTradeRule = (pMetaOut.auto_trade_rule && typeof pMetaOut.auto_trade_rule === 'object')
    ? pMetaOut.auto_trade_rule
    : null;
  const autoTradeRules = (pMetaOut.auto_trade_rules && typeof pMetaOut.auto_trade_rules === 'object')
    ? { ...pMetaOut.auto_trade_rules }
    : {};
  const vassalState = {
    isVassal: Boolean(player?.vassal_lord_id),
    overlordId: player?.vassal_lord_id || null,
    overlordName: overlordName || null,
    vassalLordId: player?.vassal_lord_id || null,
    tributePct: player?.vassal_lord_id ? Math.max(15, Math.min(20, Number(pMetaOut.tribute_pct || 15))) : 0,
    vassalizedAt: pMetaOut.vassalized_at || null,
    rebellionEligibleAt: pMetaOut.rebellion_eligible_at || null,
    canRebel: Boolean(
      player?.vassal_lord_id
      && (!pMetaOut.rebellion_eligible_at || Date.parse(pMetaOut.rebellion_eligible_at) <= nowMs),
    ),
    vassalsCount,
    vassals: vassalsList,
  };
  const armyTrainLv = Math.max(0, Math.min(10, Math.floor(Number(player?.army_train_lv || 0))));
  const petTrainLv = Math.max(0, Math.min(10, Math.floor(Number(player?.pet_train_lv || 0))));

  let enrichedCitadel = null;
  let upgradeReadiness = null;
  let waterPerHour = 0;
  let waterSourceLabel = 'Mạch Đất';
  if (citadel) {
    const citLv = Math.max(1, Math.min(8, Math.floor(Number(citadel.level || 1))));
    const upgradeCostTl = citLv < 8 ? (CITADEL_UPGRADE_COSTS[citLv + 1] ?? null) : null;
    const myTilesMap = buildTilesMapFromFacilityRows(facilities);
    const mergedBuildingsJson = {
      ...((citadel.buildings_json && typeof citadel.buildings_json === 'object') ? citadel.buildings_json : {}),
      tiles: myTilesMap,
    };
    const centerTile = getTile(Number(citadel.center_q || 0), Number(citadel.center_r || 0), Number(season?.seed) || 202628);
    const biomeId = Number(citadel.biome_id ?? centerTile?.biomeId ?? 1);
    const waterSupply = computeWaterSupplyRate(
      { ...centerTile, biomeId, soilScore: BIOMES_BY_ID[biomeId]?.soilScore },
      facilities,
    );
    waterPerHour = waterSupply.waterPerHour;
    waterSourceLabel = waterSupply.waterSourceLabel;
    upgradeReadiness = evaluateCitadelUpgradeReadiness(
      {
        citadel: { ...citadel, level: citLv, foodGroups: nutrition.foodGroups, hasSpiritFruit: nutrition.hasSpiritFruit },
        player,
        facilities,
        inventory: rawInv,
        foodGroups: nutrition.foodGroups,
        hasSpiritFruit: nutrition.hasSpiritFruit,
      },
      stageTimeline,
      { nowMs },
    );
    enrichedCitadel = {
      ...citadel,
      ownerName: myOwnerName || citadel.name || 'Thành Chính',
      foodGroups: nutrition.foodGroups,
      hasSpiritFruit: nutrition.hasSpiritFruit,
      upgradeCostTl,
      upgradeReadiness,
      buildings_json: mergedBuildingsJson,
      buildingsJson: mergedBuildingsJson,
      waterPerHour,
      waterSourceLabel,
    };
  }

  const { busyUnits, busyWagons, busyBoats } = computeBusyResourcesFromMarches(activeMarchRows);
  const availableUnits = {};
  for (const [ut, owned] of Object.entries(armyUnits)) {
    availableUnits[ut] = Math.max(0, owned - Math.max(0, Number(busyUnits[ut] || 0)));
  }
  const recruitQueue = Array.isArray(citadel?.buildings_json?.recruit_queue)
    ? citadel.buildings_json.recruit_queue
    : [];
  const refineQueue = Array.isArray(citadel?.buildings_json?.refine_queue)
    ? citadel.buildings_json.refine_queue
    : [];
  const combinedMarches = [...marches, ...incomingHostileMarches];

  // Hydrate Phase 3.0B own outposts & visibleOutposts
  const outpostTilesById = new Map();
  for (const ot of allOutpostTileRows || []) {
    if (!ot?.outpost_id) continue;
    const oid = String(ot.outpost_id);
    if (!outpostTilesById.has(oid)) outpostTilesById.set(oid, []);
    outpostTilesById.get(oid).push(ot);
  }
  const outposts = (myOutpostRows || []).map((o) => {
    const oTiles = outpostTilesById.get(String(o.outpost_id)) || [];
    const oFacs = oTiles.map((f) => ({
      q: Number(f.q),
      r: Number(f.r),
      slotIndex: Number(f.slot_index || 0),
      buildingId: f.building_id,
      facilityId: f.building_id,
      level: Number(f.building_level || 1),
    }));
    const specs = getOutpostSpecs(o.specialty, Number(o.level || 1), oFacs, {
      q: Number(o.center_q),
      r: Number(o.center_r),
    });
    return {
      ...o,
      center_q: Number(o.center_q),
      center_r: Number(o.center_r),
      level: Number(o.level || 1),
      hp: Number(o.hp ?? specs.maxHp),
      max_hp: Number(o.max_hp ?? specs.maxHp),
      def_power: Number(o.def_power ?? specs.defPower),
      food_stock: Math.max(0, Math.floor(Number(o.food_stock || 0))),
      water_stock: Math.max(0, Math.floor(Number(o.water_stock || 0))),
      hexes: computeOutpostHexes(Number(o.center_q), Number(o.center_r), Number(o.level || 1)),
      facilities: oFacs,
      tiles: buildTilesMapFromFacilityRows(oTiles),
      specs,
      isInCore: specs.isInCore,
      upkeepTlPerDay: specs.upkeepTlPerDay,
      ruinCodexId: o.status === 'ruined' ? OUTPOST_CONSTANTS.RUIN_CODEX_ID : null,
      autoConvoy: o.auto_convoy_json && typeof o.auto_convoy_json === 'object' ? o.auto_convoy_json : { enabled: false },
    };
  });
  const visibleOutposts = (otherOutpostRows || []).map((o) => {
    const oTiles = outpostTilesById.get(String(o.outpost_id)) || [];
    const oFacs = oTiles.map((f) => ({
      q: Number(f.q),
      r: Number(f.r),
      slotIndex: Number(f.slot_index || 0),
      buildingId: f.building_id,
      facilityId: f.building_id,
      level: Number(f.building_level || 1),
    }));
    const specs = getOutpostSpecs(o.specialty, Number(o.level || 1), oFacs, {
      q: Number(o.center_q),
      r: Number(o.center_r),
    });
    const canResupply = Boolean(
      o.status === 'active'
      && player
      && canAccessOutpostResupply(o, player, {
        alliance_id: o.alliance_id || null,
        meta: { clan_id: o.meta_clan_id || null },
      }),
    );
    return {
      outpost_id: o.outpost_id,
      user_id: o.user_id,
      name: o.name || OUTPOST_SPECIALTIES[o.specialty]?.name || 'Tiền Đồn',
      ownerName: o.display_name || o.meta_owner_name || 'Lãnh Chúa',
      specialty: o.specialty,
      center_q: Number(o.center_q),
      center_r: Number(o.center_r),
      biome_id: o.biome_id != null ? Number(o.biome_id) : null,
      level: Number(o.level || 1),
      hp: Number(o.hp ?? specs.maxHp),
      max_hp: Number(o.max_hp ?? specs.maxHp),
      def_power: Number(o.def_power ?? specs.defPower),
      status: o.status || 'active',
      hexes: computeOutpostHexes(Number(o.center_q), Number(o.center_r), Number(o.level || 1)),
      facilities: oFacs,
      canResupply,
      ruinCodexId: o.status === 'ruined' ? OUTPOST_CONSTANTS.RUIN_CODEX_ID : null,
    };
  });
  const maxOutposts = getMaxOutpostsForCitadelLevel(citadel?.level || 1);

  return {
    ok: true,
    authenticated: true,
    nodeRole,
    discord: {
      id: auth.userId,
      username: auth.username || null,
      global_name: auth.globalName || null,
      avatar: auth.avatar || null,
    },
    season,
    currentStage,
    stageTimeline,
    upgradeReadiness,
    worldClock,
    player,
    citadel: enrichedCitadel,
    otherCitadels,
    outposts,
    visibleOutposts,
    maxOutposts,
    facilities,
    marches: combinedMarches,
    exploredCorridors: Array.isArray(pMetaOut.explored_corridors) ? pMetaOut.explored_corridors : [],
    incomingHostileMarches,
    pets,
    labyrinth: labyrinthState,
    alliances: alliancesMap,
    cityFavorability,
    autoTradeRule,
    autoTradeRules,
    commerceLevel,
    waterPerHour,
    waterSourceLabel,
    armyTrainLv,
    petTrainLv,
    vassalState,
    battleReports,
    armyUnits,
    busyUnits,
    availableUnits,
    busyWagons,
    busyBoats,
    woundedUnits,
    armyTotalCount,
    foodStock,
    waterStock,
    warehouse,
    recruitQueue,
    refineQueue,
    recentEvents,
    harvestCooldownRemainingMs,
    farmHarvestCooldownRemainingMs,
    newbieShieldRemainingMs,
    economy,
  };
}

/**
 * Mounts `/api/realm/*` CORS/HMAC gateway, `/api/realm/sync/*` LAN endpoints,
 * and `POST /api/admin/migrate-realm-db` on an Express application.
 */
export function mountRealmRoutes(app, deps = {}) {
  const getActiveEnv = () => deps.env || process.env;
  const verifySyncTokenFn = deps.verifySyncToken || verifySyncToken;
  const getPoolFn = deps.getRealmPgPool || getRealmPgPool;
  const projectRoot = deps.projectRoot || DEFAULT_PROJECT_ROOT;
  const resolveNowMs = (req = null) => (typeof deps.getNowMs === 'function' ? Number(deps.getNowMs(req)) : Date.now());
  const sandboxMode = Boolean(deps.sandboxMode);
  const stateFetchOpts = {
    sandboxMode,
    ...(typeof deps.getNowMs === 'function' ? { getNowMs: deps.getNowMs } : {}),
    ...(typeof deps.fetchUserPetsForRealm === 'function' ? { fetchUserPetsForRealm: deps.fetchUserPetsForRealm } : {}),
    ...(deps.publicDbAdapter ? { publicDbAdapter: deps.publicDbAdapter } : {}),
  };

  // Strict credentialed CORS & Cache-Control: no-store for all `/api/realm*` routes
  app.use('/api/realm', (req, res, next) => {
    const allowed = applyExpressRealmCors(req, res, {
      allowMethods: 'GET, POST, OPTIONS',
      isPreflight: req.method === 'OPTIONS',
    });
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') {
      if (allowed) res.setHeader('Access-Control-Max-Age', '600');
      return res.status(204).end();
    }
    return next();
  });

  app.all(['/api/realm/state', '/api/realm/me'], (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'OPTIONS') {
      return res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED' });
    }
    return next();
  });

  const services = {
    placeCitadel,
    upgradeCitadel,
    buildCitadelTileFacility,
    demolishCitadelTileFacility,
    dispatchFoundOutpostMarch,
    upgradeOutpost,
    buildOutpostTileFacility,
    demolishOutpostTileFacility,
    dispatchOutpostConvoy,
    configureOutpostAutoConvoy,
    abandonOutpost,
    createMarch,
    executeTradeAtRegionalCity,
    evaluateAutoTradeRule,
    signTradeCityAllianceOrContract,
    giftTradeCity,
    raidTempestLabyrinth,
    configureGateTownBoss,
    settleGateTownRevenue,
    bridgeTriLinhToLinhThach,
    depositLinhThachToTriLinh,
    purchaseWebShopItem,
    ...(deps.services || {}),
  };

  async function runRealmTx(nodeRole, activeEnv, fn, useMockService = false) {
    if (deps.tx) {
      return fn(deps.tx);
    }
    if (typeof deps.withRealmTransaction === 'function') {
      return deps.withRealmTransaction(fn, { nodeRole, env: activeEnv });
    }
    if (useMockService && !deps.pool) {
      return fn({});
    }
    const pool = deps.pool || getPoolFn(nodeRole, { env: activeEnv });
    return withRealmTransaction(fn, { pool });
  }

  function registerAuthenticatedPost(routePath, handler) {
    app.post(routePath, async (req, res) => {
      const activeEnv = getActiveEnv();
      const gate = requireRealmEdgeUser(req, res, activeEnv, deps);
      if (!gate.ok) return undefined;
      try {
        const result = await handler(req, gate, activeEnv);
        return res.status(200).json(result && typeof result === 'object' ? result : { ok: true });
      } catch (err) {
        return sendMappedRealmError(res, err);
      }
    });
  }

  app.get(['/api/realm/state', '/api/realm/me'], async (req, res) => {
    const activeEnv = getActiveEnv();
    const gate = requireRealmEdgeUser(req, res, activeEnv, deps);
    if (!gate.ok) return undefined;
    const { auth: edgeAuth, nodeRole } = gate;

    try {
      if (typeof deps.getRealmState === 'function') {
        const customState = await deps.getRealmState(edgeAuth, req);
        return res.status(customState?.status || 200).json(customState);
      }
      const pool = deps.pool || getPoolFn(nodeRole, { env: activeEnv });
      const payload = await fetchDefaultRealmState(edgeAuth, nodeRole, pool, stateFetchOpts);
      return res.status(200).json(payload);
    } catch (err) {
      console.error('[RealmGateway] /api/realm/state error:', err);
      return res.status(503).json({
        ok: false,
        degraded: true,
        error: 'REALM_DB_UNAVAILABLE',
        message: 'Không thể kết nối cơ sở dữ liệu Vạn Giới lúc này.',
      });
    }
  });

  // 11 Web Gameplay Routes (Ruling 11 — strict Edge HMAC + explicit allowlists + LEGACY<->TUF isolation)
  registerAuthenticatedPost('/api/realm/citadel/place', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const seasonId = safeOptionalString(body.seasonId, 64);
    const name = safeOptionalString(body.name, 48);
    const ownerName = safeOptionalString(gate.auth.globalName || gate.auth.username, 48);
    const useMock = Boolean(deps.services?.placeCitadel);
    const hasVirtualClock = typeof deps.getNowMs === 'function';
    const nowMs = hasVirtualClock ? resolveNowMs(req) : undefined;
    return runRealmTx(
      gate.nodeRole,
      activeEnv,
      (tx) => services.placeCitadel(tx, gate.auth.userId, body.q, body.r, {
        ...(seasonId ? { seasonId } : {}),
        ...(name ? { name } : {}),
        ...(ownerName ? { ownerName } : {}),
        ...(hasVirtualClock ? { nowMs } : {}),
      }),
      useMock,
    );
  });

  registerAuthenticatedPost('/api/realm/citadel/upgrade', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const seasonId = safeOptionalString(body.seasonId, 64);
    const useMock = Boolean(deps.services?.upgradeCitadel);
    const hasVirtualClock = typeof deps.getNowMs === 'function';
    const nowMs = hasVirtualClock ? resolveNowMs(req) : undefined;
    return runRealmTx(
      gate.nodeRole,
      activeEnv,
      (tx) => services.upgradeCitadel(tx, gate.auth.userId, {
        targetLevel: body.targetLevel,
        ...(seasonId ? { seasonId } : {}),
        ...(hasVirtualClock ? { nowMs } : {}),
        requireTriLinh: !useMock,
      }),
      useMock,
    );
  });

  registerAuthenticatedPost('/api/realm/citadel/facility', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const facilityType = resolveFacilityType(body);
    const seasonId = safeOptionalString(body.seasonId, 64);
    const useMock = Boolean(deps.services?.buildCitadelTileFacility);
    const hasVirtualClock = typeof deps.getNowMs === 'function';
    const nowMs = hasVirtualClock ? resolveNowMs(req) : undefined;
    return runRealmTx(
      gate.nodeRole,
      activeEnv,
      (tx) => services.buildCitadelTileFacility(
        tx,
        gate.auth.userId,
        body.q,
        body.r,
        facilityType,
        body.slotIndex,
        {
          ...(seasonId ? { seasonId } : {}),
          ...(body.replaceExisting || body.replace ? { replaceExisting: true } : {}),
          ...(hasVirtualClock ? { nowMs } : {}),
          requireTriLinh: !useMock,
        },
      ),
      useMock,
    );
  });

  registerAuthenticatedPost('/api/realm/citadel/facility/demolish', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const seasonId = safeOptionalString(body.seasonId, 64);
    const useMock = Boolean(deps.services?.demolishCitadelTileFacility);
    const hasVirtualClock = typeof deps.getNowMs === 'function';
    const nowMs = hasVirtualClock ? resolveNowMs(req) : undefined;
    return runRealmTx(
      gate.nodeRole,
      activeEnv,
      (tx) => services.demolishCitadelTileFacility(
        tx,
        gate.auth.userId,
        body.q,
        body.r,
        body.slotIndex ?? body.slot_index,
        {
          ...(seasonId ? { seasonId } : {}),
          ...(hasVirtualClock ? { nowMs } : {}),
          requireTriLinh: !useMock,
        },
      ),
      useMock,
    );
  });

  // Phase 3.0B Forward Outpost Routes (`Tiền Đồn & Đồn Điền Viễn Chinh`)
  registerAuthenticatedPost('/api/realm/outpost/found', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const seasonId = safeOptionalString(body.seasonId, 64);
    const name = safeOptionalString(body.name, 48);
    const useMock = Boolean(deps.services?.dispatchFoundOutpostMarch);
    const nowMs = resolveNowMs(req);
    return runRealmTx(
      gate.nodeRole,
      activeEnv,
      (tx) => services.dispatchFoundOutpostMarch(tx, gate.auth.userId, {
        q: body.q ?? body.targetQ ?? body.target?.q,
        r: body.r ?? body.targetR ?? body.target?.r,
        specialty: body.specialty,
        units: body.units,
        wagonsCount: body.wagonsCount ?? body.cartsCount ?? 0,
        useLinhChu: Boolean(body.useLinhChu),
        keepWorkersAtOutpost: body.keepWorkersAtOutpost !== false,
        ...(body.cargo && typeof body.cargo === 'object' ? { cargo: body.cargo } : {}),
        ...(seasonId ? { seasonId } : {}),
        ...(name ? { name } : {}),
      }, nowMs),
      useMock,
    );
  });

  registerAuthenticatedPost('/api/realm/outpost/upgrade', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const outpostId = safeOptionalString(body.outpostId ?? body.outpost_id, 128);
    const seasonId = safeOptionalString(body.seasonId, 64);
    const useMock = Boolean(deps.services?.upgradeOutpost);
    const nowMs = resolveNowMs(req);
    return runRealmTx(
      gate.nodeRole,
      activeEnv,
      (tx) => services.upgradeOutpost(tx, gate.auth.userId, outpostId, {
        ...(seasonId ? { seasonId } : {}),
        nowMs,
      }),
      useMock,
    );
  });

  registerAuthenticatedPost('/api/realm/outpost/build', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const outpostId = safeOptionalString(body.outpostId ?? body.outpost_id, 128);
    const buildingId = safeOptionalString(body.buildingId ?? body.building_id ?? body.facilityId ?? body.facilityType, 64);
    const seasonId = safeOptionalString(body.seasonId, 64);
    const useMock = Boolean(deps.services?.buildOutpostTileFacility);
    const nowMs = resolveNowMs(req);
    return runRealmTx(
      gate.nodeRole,
      activeEnv,
      (tx) => services.buildOutpostTileFacility(
        tx,
        gate.auth.userId,
        outpostId,
        body.q,
        body.r,
        buildingId,
        body.slotIndex ?? body.slot_index ?? 0,
        {
          ...(seasonId ? { seasonId } : {}),
          ...(body.replaceExisting || body.replace ? { replaceExisting: true } : {}),
          nowMs,
          requireTriLinh: !useMock,
        },
      ),
      useMock,
    );
  });

  registerAuthenticatedPost('/api/realm/outpost/facility/demolish', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const outpostId = safeOptionalString(body.outpostId ?? body.outpost_id, 128);
    const seasonId = safeOptionalString(body.seasonId, 64);
    const useMock = Boolean(deps.services?.demolishOutpostTileFacility);
    const nowMs = resolveNowMs(req);
    return runRealmTx(
      gate.nodeRole,
      activeEnv,
      (tx) => services.demolishOutpostTileFacility(
        tx,
        gate.auth.userId,
        outpostId,
        body.q,
        body.r,
        body.slotIndex ?? body.slot_index ?? 0,
        {
          ...(seasonId ? { seasonId } : {}),
          nowMs,
          requireTriLinh: !useMock,
        },
      ),
      useMock,
    );
  });

  registerAuthenticatedPost('/api/realm/outpost/convoy', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const seasonId = safeOptionalString(body.seasonId, 64);
    const fromOutpostId = safeOptionalString(body.fromOutpostId ?? body.from_outpost_id, 128);
    const toOutpostId = safeOptionalString(body.toOutpostId ?? body.to_outpost_id, 128);
    const missionType = safeOptionalString(body.missionType ?? body.mission_type, 32);
    const useMock = Boolean(deps.services?.dispatchOutpostConvoy);
    const nowMs = resolveNowMs(req);
    return runRealmTx(
      gate.nodeRole,
      activeEnv,
      (tx) => services.dispatchOutpostConvoy(tx, gate.auth.userId, {
        ...(seasonId ? { seasonId } : {}),
        ...(fromOutpostId ? { fromOutpostId } : {}),
        ...(toOutpostId ? { toOutpostId } : {}),
        ...(missionType ? { missionType } : {}),
        direction: safeOptionalString(body.direction, 32),
        food: body.food ?? body.foodQty ?? 0,
        water: body.water ?? body.waterQty ?? 0,
        items: body.items && typeof body.items === 'object' ? body.items : {},
        units: body.units,
        wagonsCount: body.wagonsCount ?? body.cartsCount ?? 0,
        useLinhChu: Boolean(body.useLinhChu),
        stayAtDestination: Boolean(body.stayAtDestination),
        ...(body.cargo && typeof body.cargo === 'object' ? { cargo: body.cargo } : {}),
      }, nowMs),
      useMock,
    );
  });

  registerAuthenticatedPost('/api/realm/outpost/auto-convoy', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const outpostId = safeOptionalString(body.outpostId ?? body.outpost_id, 128);
    const seasonId = safeOptionalString(body.seasonId, 64);
    const useMock = Boolean(deps.services?.configureOutpostAutoConvoy);
    const nowMs = resolveNowMs(req);
    return runRealmTx(
      gate.nodeRole,
      activeEnv,
      (tx) => services.configureOutpostAutoConvoy(
        tx,
        gate.auth.userId,
        outpostId,
        {
          enabled: Boolean(body.enabled),
          intervalHours: body.intervalHours ?? body.interval_hours ?? 6,
          safetyFloorPct: body.safetyFloorPct ?? body.safety_floor_pct ?? OUTPOST_CONSTANTS.AUTO_CONVOY_SAFETY_FLOOR_PCT,
          direction: safeOptionalString(body.direction, 32) || 'to_citadel',
          foodQty: body.foodQty ?? body.food ?? 0,
          waterQty: body.waterQty ?? body.water ?? 0,
          workersCount: body.workersCount ?? 5,
          ...(body.items !== undefined ? { items: body.items && typeof body.items === 'object' ? body.items : {} } : {}),
          ...(body.escortUnits !== undefined ? { escortUnits: body.escortUnits && typeof body.escortUnits === 'object' ? body.escortUnits : {} } : {}),
          ...(body.wagonsCount !== undefined ? { wagonsCount: body.wagonsCount } : {}),
          ...(body.useLinhChu !== undefined ? { useLinhChu: Boolean(body.useLinhChu) } : {}),
        },
        {
          ...(seasonId ? { seasonId } : {}),
          nowMs,
        },
      ),
      useMock,
    );
  });

  registerAuthenticatedPost('/api/realm/outpost/abandon', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const outpostId = safeOptionalString(body.outpostId ?? body.outpost_id, 128);
    const seasonId = safeOptionalString(body.seasonId, 64);
    const useMock = Boolean(deps.services?.abandonOutpost);
    const nowMs = resolveNowMs(req);
    return runRealmTx(
      gate.nodeRole,
      activeEnv,
      (tx) => services.abandonOutpost(tx, gate.auth.userId, outpostId, nowMs, {
        ...(seasonId ? { seasonId } : {}),
      }),
      useMock,
    );
  });

  registerAuthenticatedPost('/api/realm/citadel/farm-harvest', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const seasonId = safeOptionalString(body.seasonId, 64) || 'season_1';
    const nowMs = resolveNowMs(req);
    const nowIso = new Date(nowMs).toISOString();
    return runRealmTx(gate.nodeRole, activeEnv, async (tx) => {
      const [sRes, pRes, cRes] = await Promise.all([
        tx.query(`SELECT * FROM realm.seasons WHERE season_id = $1 LIMIT 1;`, [seasonId]),
        tx.query(`SELECT * FROM realm.players WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`, [seasonId, gate.auth.userId]),
        tx.query(`SELECT * FROM realm.citadels WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`, [seasonId, gate.auth.userId]),
      ]);
      const season = sRes?.rows?.[0];
      const player = pRes?.rows?.[0];
      const citadel = cRes?.rows?.[0];
      if (!player || !citadel) {
        const err = new Error('CITADEL_NOT_FOUND: Cần đặt Thành Chính trước khi thu hoạch nông trại.');
        err.code = 'CITADEL_NOT_FOUND';
        throw err;
      }
      const pMeta = unwrapPlayerMeta(player.meta);
      const lastMs = pMeta.last_farm_harvest_at ? Date.parse(pMeta.last_farm_harvest_at) : 0;
      if (Number.isFinite(lastMs) && lastMs > 0 && nowMs - lastMs < 180_000) {
        const remSec = Math.ceil((180_000 - (nowMs - lastMs)) / 1000);
        const err = new Error(`Nông trại đang phục hồi (còn ${remSec} giây).`);
        err.code = 'FARM_HARVEST_COOLDOWN';
        throw err;
      }
      const facRes = await tx.query(
        `SELECT building_id, building_level FROM realm.citadel_tiles WHERE citadel_id = $1;`,
        [citadel.citadel_id],
      );
      const seasonState = getSeasonAndDaylightState(nowMs, {
        ...(season?.starts_at ? { seasonStartedAt: season.starts_at } : {}),
      });
      const y = computeFarmAndWaterYield(citadel, facRes?.rows || [], seasonState.season, 1.0, Number(season?.seed) || 202628);
      const inv = (citadel.inventory_json && typeof citadel.inventory_json === 'object') ? { ...citadel.inventory_json } : {};
      for (const [rk, rv] of Object.entries(y.rawGains)) {
        inv[rk] = Math.max(0, Math.floor(Number(inv[rk] || 0))) + rv;
      }
      const baseFoodGain = Math.max(10, y.foodGain);
      const baseWaterGain = Math.max(10, y.waterGain);
      const nextFood = Math.min(50000, Math.max(0, Math.floor(Number(citadel.food_stock || 0))) + baseFoodGain);
      const nextWater = Math.min(50000, Math.max(0, Math.floor(Number(citadel.water_stock || 0))) + baseWaterGain);
      const bJson = (citadel.buildings_json && typeof citadel.buildings_json === 'object') ? { ...citadel.buildings_json } : {};
      bJson.last_farm_accrual_at = nowIso;
      pMeta.last_farm_harvest_at = nowIso;
      await tx.query(
        `UPDATE realm.citadels SET inventory_json = $1::jsonb, food_stock = $2, water_stock = $3, buildings_json = $4::jsonb, updated_at = $5::timestamptz WHERE citadel_id = $6;`,
        [JSON.stringify(inv), nextFood, nextWater, JSON.stringify(bJson), nowIso, citadel.citadel_id],
      );
      await tx.query(
        `UPDATE realm.players SET meta = $1::jsonb, updated_at = $2::timestamptz WHERE player_id = $3;`,
        [JSON.stringify(pMeta), nowIso, player.player_id],
      );
      const rawTxt = Object.entries(y.rawGains).map(([k, v]) => `+${v} ${RAW_RESOURCE_BY_ID[k]?.name || k}`).join(', ');
      return {
        ok: true,
        foodGain: baseFoodGain,
        waterGain: baseWaterGain,
        rawGains: y.rawGains,
        message: `Đã thu hoạch nông trại & mạch nước: +${baseFoodGain} Lương, +${baseWaterGain} Nước${rawTxt ? ` (${rawTxt})` : ''}!`,
      };
    });
  });

  registerAuthenticatedPost('/api/realm/army/train', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const target = String(body.target || 'army').trim().toLowerCase();
    if (target !== 'army' && target !== 'pet') {
      const err = new Error('INVALID_TRAINING_TARGET: Chỉ hỗ trợ target = army hoặc pet.');
      err.code = 'INVALID_TRAINING_TARGET';
      throw err;
    }
    const seasonId = safeOptionalString(body.seasonId, 64) || 'season_1';
    const nowMs = resolveNowMs(req);
    const nowIso = new Date(nowMs).toISOString();
    const weekKey = getVnMondayWeekKey(nowMs);
    return runRealmTx(gate.nodeRole, activeEnv, async (tx) => {
      const [sRes, pRes, cRes] = await Promise.all([
        tx.query(`SELECT * FROM realm.seasons WHERE season_id = $1 LIMIT 1;`, [seasonId]),
        tx.query(`SELECT * FROM realm.players WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`, [seasonId, gate.auth.userId]),
        tx.query(`SELECT * FROM realm.citadels WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`, [seasonId, gate.auth.userId]),
      ]);
      const season = sRes?.rows?.[0];
      const player = pRes?.rows?.[0];
      const citadel = cRes?.rows?.[0];
      if (!player || !citadel) {
        const err = new Error('CITADEL_NOT_FOUND: Cần đặt Thành Chính trước khi huấn luyện tinh nhuệ.');
        err.code = 'CITADEL_NOT_FOUND';
        throw err;
      }
      const stageState = season?.starts_at ? getSeasonStageState(season.starts_at, nowMs) : { stage: 1 };
      const currentStage = Math.max(Number(season?.current_stage || 1), Number(stageState.stage || 1));
      if (currentStage < 3) {
        const err = new Error('STAGE_LOCKED: Huấn Luyện Tinh Nhuệ Lv.1–10 mở khóa ở Stage 3 (Ngày 7+).');
        err.code = 'STAGE_LOCKED';
        throw err;
      }
      const facRes = await tx.query(
        `SELECT building_level FROM realm.citadel_tiles WHERE citadel_id = $1 AND building_id = 'bld_17_trai_luyen_binh' LIMIT 1;`,
        [citadel.citadel_id],
      );
      if (!facRes?.rows?.length) {
        const err = new Error('BARRACKS_REQUIRED: Cần xây Giáo Trường Tinh Nhuệ trong 4 ô Thành trước.');
        err.code = 'BARRACKS_REQUIRED';
        throw err;
      }
      const curLv = Math.max(0, Math.floor(Number(target === 'army' ? player.army_train_lv : player.pet_train_lv) || 0));
      if (curLv >= 10) {
        const err = new Error('TRAINING_CAP_REACHED: Đã đạt cấp Tinh Nhuệ tối đa Lv.10.');
        err.code = 'TRAINING_CAP_REACHED';
        throw err;
      }
      const nextLv = curLv + 1;
      const costTl = (target === 'army' ? 600 : 750) * nextLv;
      const debit = planInternalTriLinhDebit(player, costTl, {
        weekKey,
        reasonLabel: `nâng Huấn Luyện Tinh Nhuệ Lv.${nextLv}`,
      });
      const col = target === 'army' ? 'army_train_lv' : 'pet_train_lv';
      await tx.query(
        `UPDATE realm.players
         SET pvp_spoils_tl = pvp_spoils_tl - $1,
             tri_linh = tri_linh - $2,
             ${col} = $3,
             meta = $4::jsonb,
             updated_at = $5::timestamptz
         WHERE player_id = $6 AND pvp_spoils_tl >= $1 AND tri_linh >= $2;`,
        [debit.pvpSpent, debit.pureSpent, nextLv, JSON.stringify(debit.nextMeta), nowIso, player.player_id],
      );
      if (target === 'army') {
        await tx.query(
          `UPDATE realm.army_units SET train_level = $1, updated_at = $2::timestamptz WHERE citadel_id = $3;`,
          [nextLv, nowIso, citadel.citadel_id],
        );
      }
      await tx.query(
        `INSERT INTO realm.economy_ledger (ledger_id, season_id, player_id, tx_type, tl_delta, lt_delta, is_pvp_spoils, meta, created_at)
         VALUES ($1, $2, $3, 'elite_training', $4, 0, $5, $6::jsonb, $7::timestamptz);`,
        [
          `train_${player.player_id}_${target}_${nextLv}_${nowMs}`,
          seasonId,
          player.player_id,
          -costTl,
          debit.pvpSpent > 0 && debit.pureSpent === 0,
          JSON.stringify({ target, nextLv, pvpSpent: debit.pvpSpent, pureSpent: debit.pureSpent }),
          nowIso,
        ],
      );
      return {
        ok: true,
        target,
        level: nextLv,
        costTl,
        newTriLinh: debit.nextPureTl,
        newPvpSpoilsTl: debit.nextPvpTl,
        message: target === 'army'
          ? `Đã nâng Huấn Luyện Tinh Nhuệ Quân Đội lên Lv.${nextLv}/10 (-${costTl.toLocaleString('vi-VN')} TL)!`
          : `Đã nâng Huấn Luyện Tốc Rút Lui Linh Thú lên Lv.${nextLv}/10 (-${costTl.toLocaleString('vi-VN')} TL)!`,
      };
    });
  });

  registerAuthenticatedPost('/api/realm/army/heal', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const seasonId = safeOptionalString(body.seasonId, 64) || 'season_1';
    const nowMs = resolveNowMs(req);
    const nowIso = new Date(nowMs).toISOString();
    return runRealmTx(gate.nodeRole, activeEnv, async (tx) => {
      const [pRes, cRes] = await Promise.all([
        tx.query(`SELECT * FROM realm.players WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`, [seasonId, gate.auth.userId]),
        tx.query(`SELECT * FROM realm.citadels WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`, [seasonId, gate.auth.userId]),
      ]);
      const player = pRes?.rows?.[0];
      const citadel = cRes?.rows?.[0];
      if (!player || !citadel) {
        const err = new Error('CITADEL_NOT_FOUND: Không tìm thấy Thành Chính.');
        err.code = 'CITADEL_NOT_FOUND';
        throw err;
      }
      const hospRes = await tx.query(
        `SELECT building_level FROM realm.citadel_tiles WHERE citadel_id = $1 AND building_id = 'bld_11_benh_vien' LIMIT 1;`,
        [citadel.citadel_id],
      );
      if (!hospRes?.rows?.length) {
        const err = new Error('HOSPITAL_REQUIRED: Cần xây Y Quán Hồi Thương Binh trong 4 ô Thành để chữa trị.');
        err.code = 'HOSPITAL_REQUIRED';
        throw err;
      }
      const wRes = await tx.query(
        `SELECT unit_type, wounded FROM realm.army_units WHERE citadel_id = $1 AND wounded > 0;`,
        [citadel.citadel_id],
      );
      const totalWounded = (wRes?.rows || []).reduce((s, r) => s + Math.max(0, Math.floor(Number(r.wounded || 0))), 0);
      if (totalWounded <= 0) {
        const err = new Error('NO_WOUNDED_UNITS: Không có thương binh cần chữa trị.');
        err.code = 'NO_WOUNDED_UNITS';
        throw err;
      }
      const costTl = totalWounded * 12;
      const weekKey = getVnMondayWeekKey(nowMs);
      const debit = planInternalTriLinhDebit(player, costTl, {
        weekKey,
        reasonLabel: `chữa trị ${totalWounded} thương binh`,
      });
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
        `INSERT INTO realm.economy_ledger (ledger_id, season_id, player_id, tx_type, tl_delta, lt_delta, is_pvp_spoils, meta, created_at)
         VALUES ($1, $2, $3, 'army_heal', $4, 0, $5, $6::jsonb, $7::timestamptz);`,
        [
          `heal_${player.player_id}_${nowMs}_${crypto.randomUUID().slice(0, 6)}`,
          seasonId,
          player.player_id,
          -costTl,
          debit.pvpSpent > 0 && debit.pureSpent === 0,
          JSON.stringify({ totalWounded, pvpSpent: debit.pvpSpent, pureSpent: debit.pureSpent }),
          nowIso,
        ],
      );
      await tx.query(
        `UPDATE realm.army_units SET count = count + wounded, wounded = 0, updated_at = $1::timestamptz WHERE citadel_id = $2 AND wounded > 0;`,
        [nowIso, citadel.citadel_id],
      );
      return {
        ok: true,
        healedCount: totalWounded,
        costTl,
        pvpSpoilsSpentTl: debit.pvpSpent,
        pureTlSpentTl: debit.pureSpent,
        newTriLinh: debit.nextPureTl,
        newPvpSpoilsTl: debit.nextPvpTl,
        message: `Y Quán đã chữa khỏi +${totalWounded} thương binh trở lại hàng ngũ (-${costTl.toLocaleString('vi-VN')} TL)!`,
      };
    });
  });

  registerAuthenticatedPost('/api/realm/vassal/rebel', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const seasonId = safeOptionalString(body.seasonId, 64) || 'season_1';
    const nowMs = resolveNowMs(req);
    const nowIso = new Date(nowMs).toISOString();
    return runRealmTx(gate.nodeRole, activeEnv, async (tx) => {
      const pRes = await tx.query(
        `SELECT * FROM realm.players WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`,
        [seasonId, gate.auth.userId],
      );
      const player = pRes?.rows?.[0];
      if (!player || !player.vassal_lord_id) {
        const err = new Error('NOT_A_VASSAL: Bạn hiện không phải Chư Hầu của thế lực nào.');
        err.code = 'NOT_A_VASSAL';
        throw err;
      }
      const pMeta = unwrapPlayerMeta(player.meta);
      const eligMs = pMeta.rebellion_eligible_at ? Date.parse(pMeta.rebellion_eligible_at) : 0;
      if (Number.isFinite(eligMs) && eligMs > nowMs) {
        const remHours = Math.ceil((eligMs - nowMs) / 3_600_000);
        const err = new Error(`VASSAL_REBELLION_LOCKED: Chưa hết 5 ngày khóa Chư Hầu (còn ~${remHours} giờ).`);
        err.code = 'VASSAL_REBELLION_LOCKED';
        throw err;
      }
      delete pMeta.tribute_pct;
      delete pMeta.vassalized_at;
      delete pMeta.rebellion_eligible_at;
      await tx.query(
        `UPDATE realm.players SET vassal_lord_id = NULL, meta = $1::jsonb, updated_at = $2::timestamptz WHERE player_id = $3;`,
        [JSON.stringify(pMeta), nowIso, player.player_id],
      );
      return {
        ok: true,
        message: 'Đã khởi nghĩa thành công và chấm dứt thân phận Chư Hầu!',
      };
    });
  });

  registerAuthenticatedPost('/api/realm/pets/deploy', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const petId = Number(body.petId ?? body.pet_id);
    if (!Number.isInteger(petId) || petId <= 0) {
      const err = new Error('PET_NOT_FOUND: Mã Linh Thú không hợp lệ.');
      err.code = 'PET_NOT_FOUND';
      throw err;
    }
    if (normalizePermadeathPhrase(body.confirmedPhrase) !== PERMADEATH_PHRASE_NORM) {
      const err = new Error('INVALID_PERMADEATH_PHRASE: Phải nhập chính xác "XÁC NHẬN SINH TỬ" để điều Linh Thú xuất trận.');
      err.code = 'INVALID_PERMADEATH_PHRASE';
      throw err;
    }
    const seasonId = safeOptionalString(body.seasonId, 64) || 'season_1';
    const nowMs = resolveNowMs(req);
    const nowIso = new Date(nowMs).toISOString();
    return runRealmTx(gate.nodeRole, activeEnv, async (tx) => {
      const [sRes, pRes, cRes] = await Promise.all([
        tx.query(`SELECT * FROM realm.seasons WHERE season_id = $1 LIMIT 1;`, [seasonId]),
        tx.query(`SELECT * FROM realm.players WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`, [seasonId, gate.auth.userId]),
        tx.query(`SELECT * FROM realm.citadels WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`, [seasonId, gate.auth.userId]),
      ]);
      const season = sRes?.rows?.[0];
      const player = pRes?.rows?.[0];
      const citadel = cRes?.rows?.[0];
      if (!player || !citadel) {
        const err = new Error('CITADEL_NOT_FOUND: Cần đặt Thành Chính trước khi điều Linh Thú.');
        err.code = 'CITADEL_NOT_FOUND';
        throw err;
      }
      const stageState = season?.starts_at ? getSeasonStageState(season.starts_at, nowMs) : { stage: 1 };
      const currentStage = Math.max(Number(season?.current_stage || 1), Number(stageState.stage || 1));
      if (currentStage < 3) {
        const err = new Error('STAGE_LOCKED: Điều 5 Linh Thú độc lập ra trận mở khóa ở Stage 3 (Ngày 7+).');
        err.code = 'STAGE_LOCKED';
        throw err;
      }

      const safeQ = (sql, params) => Promise.resolve().then(() => tx.query(sql, params)).catch(() => ({ rows: [] }));
      const squad = typeof deps.fetchUserPetsForRealm === 'function'
        ? await deps.fetchUserPetsForRealm(gate.auth.userId, seasonId, deps.pool || tx)
        : await fetchUserPetsForRealmDefault(tx, gate.auth.userId, seasonId, safeQ);
      const petEntry = (squad || []).find((p) => Number(p.pet_id) === petId);
      if (!petEntry) {
        const err = new Error('PET_NOT_FOUND: Không tìm thấy Linh Thú hợp lệ trong đội hình 5 Pet.');
        err.code = 'PET_NOT_FOUND';
        throw err;
      }
      if (petEntry.status === 'deployed') {
        const err = new Error('PET_ALREADY_DEPLOYED: Linh Thú này đang hành quân ngoài bản đồ.');
        err.code = 'PET_ALREADY_DEPLOYED';
        throw err;
      }
      if (petEntry.busyInExplorer || String(petEntry.pet_status || '').trim().toLowerCase() === 'exploring') {
        const err = new Error('PET_BUSY_IN_EXPLORER: Linh Thú đang bận thám hiểm /explorer.');
        err.code = 'PET_BUSY_IN_EXPLORER';
        throw err;
      }
      if (petEntry.busyInThuTrieu) {
        const err = new Error('PET_BUSY_IN_THUTRIEU: Linh Thú đang bị khóa trong phiên /thutrieu.');
        err.code = 'PET_BUSY_IN_THUTRIEU';
        throw err;
      }
      if (petEntry.injured || String(petEntry.pet_status || '').trim().toLowerCase() === 'injured') {
        const err = new Error('PET_INJURED: Linh Thú đang bị thương, không thể xuất trận.');
        err.code = 'PET_INJURED';
        throw err;
      }

      const gridSize = Math.max(1, Math.floor(Number(season?.grid_size || 900)));
      const defaultTargetQ = Number(citadel.center_q) + 5 < gridSize
        ? Number(citadel.center_q) + 5
        : Math.max(0, Number(citadel.center_q) - 5);
      const rawTargetQ = body.target?.q ?? body.targetQ ?? defaultTargetQ;
      const rawTargetR = body.target?.r ?? body.targetR ?? citadel.center_r;
      const targetQ = (rawTargetQ === '' || rawTargetQ === null || typeof rawTargetQ === 'boolean') ? NaN : Number(rawTargetQ);
      const targetR = (rawTargetR === '' || rawTargetR === null || typeof rawTargetR === 'boolean') ? NaN : Number(rawTargetR);
      if (
        !Number.isFinite(targetQ)
        || !Number.isFinite(targetR)
        || !Number.isInteger(targetQ)
        || !Number.isInteger(targetR)
        || targetQ < 0
        || targetQ >= gridSize
        || targetR < 0
        || targetR >= gridSize
      ) {
        const err = new Error(`INVALID_COORDINATES: Tọa độ đích (${rawTargetQ}, ${rawTargetR}) phải là số nguyên nằm trong bản đồ [0, ${gridSize - 1}].`);
        err.code = 'INVALID_COORDINATES';
        throw err;
      }
      const dist = Math.max(1, hexDistance(Number(citadel.center_q), Number(citadel.center_r), targetQ, targetR));
      const petTrainLv = Math.max(0, Math.min(10, Math.floor(Number(player.pet_train_lv || 0))));
      const pace = Number((2.05 * (1 - 0.01 * petTrainLv)).toFixed(4));
      const etaMs = nowMs + Math.max(15_000, Math.round(dist * pace * 60_000));
      const etaIso = new Date(etaMs).toISOString();
      const deploymentId = `dep_${seasonId}_${petId}`;
      const marchId = `m_pet_${seasonId}_${petId}_${nowMs}`;
      const snapshotItems = Array.isArray(petEntry.equippedItems) ? petEntry.equippedItems : [];
      const snapshotDomains = snapshotItems
        .filter((it) => ['domain', 'sense', 'realm'].includes(String(it?.category || '').toLowerCase()))
        .map((it) => it.item_id)
        .filter(Boolean);

      await tx.query(
        `INSERT INTO realm.pet_deployments (
           deployment_id, season_id, player_id, user_id, pet_id, pet_type, rarity_key,
           deployment_mode, status, cur_q, cur_r, hp_pct, atk, def, auto_retreat_pct,
           loadout_snapshot, confirmed_permadeath, deployed_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'field', 'active', $8, $9, 100, $10, $11, 25, $12::jsonb, TRUE, $13::timestamptz, $13::timestamptz)
         ON CONFLICT (season_id, pet_id) DO UPDATE SET
           pet_type = EXCLUDED.pet_type,
           rarity_key = EXCLUDED.rarity_key,
           status = 'active',
           cur_q = EXCLUDED.cur_q,
           cur_r = EXCLUDED.cur_r,
           hp_pct = 100,
           atk = EXCLUDED.atk,
           def = EXCLUDED.def,
           loadout_snapshot = EXCLUDED.loadout_snapshot,
           confirmed_permadeath = TRUE,
           deployed_at = EXCLUDED.deployed_at,
           updated_at = EXCLUDED.updated_at;`,
        [
          deploymentId,
          seasonId,
          player.player_id,
          gate.auth.userId,
          petId,
          petEntry.pet_type || 'pet',
          petEntry.rarityKey || 'mythic',
          citadel.center_q,
          citadel.center_r,
          petEntry.atk || 160,
          petEntry.def || 170,
          JSON.stringify({ items: snapshotItems, domains: snapshotDomains, wallet_lt: petEntry.wallet_lt || 0 }),
          nowIso,
        ],
      );

      const cargoMeta = {
        roundTripLegMs: etaMs - nowMs,
        resolvedPath: [{ q: citadel.center_q, r: citadel.center_r }, { q: targetQ, r: targetR }],
        petDeployment: {
          deploymentId,
          petId,
          petName: petEntry.name,
          rarityKey: petEntry.rarityKey,
          encirclementAngles: sandboxMode ? Math.max(0, Math.floor(Number(body.encirclementAngles || 0))) : 0,
          pursuerCavalryLv: sandboxMode ? Math.max(0, Math.floor(Number(body.pursuerCavalryLv || 0))) : 0,
          forceAutoRetreatTest: sandboxMode && Boolean(body.forceAutoRetreatTest),
          forceLethalTest: sandboxMode && Boolean(body.forceLethalTest),
        },
      };

      await tx.query(
        `INSERT INTO realm.marches (
           march_id, season_id, player_id, citadel_id, mission_type, status,
           from_q, from_r, to_q, to_r, cur_q, cur_r, units_json, cargo_json,
           carts_count, has_scout, has_mage, pace_min_per_hex, started_at, eta_at, updated_at
         )
         VALUES ($1, $2, $3, $4, 'pet_skirmish', 'marching', $5, $6, $7, $8, $5, $6, $9::jsonb, $10::jsonb, 0, TRUE, FALSE, $11, $12::timestamptz, $13::timestamptz, $12::timestamptz);`,
        [
          marchId,
          seasonId,
          player.player_id,
          citadel.citadel_id,
          citadel.center_q,
          citadel.center_r,
          targetQ,
          targetR,
          JSON.stringify({ totalUnits: 1, stacks: [{ unitType: 'cavalry', count: 1 }] }),
          JSON.stringify(cargoMeta),
          pace,
          nowIso,
          etaIso,
        ],
      );

      return {
        ok: true,
        deploymentId,
        marchId,
        etaAt: etaIso,
        message: `Đã ký Khế Ước Sinh Tử & điều ${petEntry.name} xuất trận tới (${targetQ}, ${targetR})!`,
      };
    });
  });

  registerAuthenticatedPost('/api/realm/marches/dispatch', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const normalizedParams = normalizeMarchDispatchPayload(body);
    const useMock = Boolean(deps.services?.createMarch);
    if (useMock) {
      return runRealmTx(
        gate.nodeRole,
        activeEnv,
        (tx) => services.createMarch(tx, gate.auth.userId, normalizedParams),
        true,
      );
    }
    const seasonId = normalizedParams.seasonId || 'season_1';
    const nowMs = resolveNowMs(req);
    return runRealmTx(gate.nodeRole, activeEnv, async (tx) => {
      const pathArr = Array.isArray(normalizedParams.path) ? [...normalizedParams.path] : [];
      const [sRes, pRes, cRes] = await Promise.all([
        tx.query(`SELECT * FROM realm.seasons WHERE season_id = $1 LIMIT 1;`, [seasonId]),
        tx.query(`SELECT * FROM realm.players WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`, [seasonId, gate.auth.userId]),
        tx.query(`SELECT * FROM realm.citadels WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`, [seasonId, gate.auth.userId]),
      ]);
      const season = sRes?.rows?.[0];
      const attackerPlayer = pRes?.rows?.[0];
      const citadel = cRes?.rows?.[0];

      // Finding #5 + Fix Round 2 #4: Lock origin Outpost & anchor pathArr[0] BEFORE zero-distance validation!
      let originOutpost = null;
      if (normalizedParams.fromOutpostId) {
        const opRes = await tx.query(
          `SELECT * FROM realm.outposts WHERE outpost_id = $1 AND season_id = $2 LIMIT 1 FOR UPDATE;`,
          [normalizedParams.fromOutpostId, seasonId],
        );
        originOutpost = opRes?.rows?.[0] || null;
        if (!originOutpost) {
          const err = new Error('OUTPOST_NOT_FOUND: Không tìm thấy Tiền Đồn xuất phát.');
          err.code = 'OUTPOST_NOT_FOUND';
          throw err;
        }
        if (String(originOutpost.user_id) !== String(gate.auth.userId)) {
          const err = new Error('OUTPOST_NOT_OWNED: Bạn không sở hữu Tiền Đồn xuất phát này.');
          err.code = 'OUTPOST_NOT_OWNED';
          err.status = 403;
          throw err;
        }
        if (originOutpost.status !== 'active') {
          const err = new Error('OUTPOST_OUTBOUND_BLOCKED: Tiền Đồn đang suy tàn hoặc phế tích, không thể xuất quân.');
          err.code = 'OUTPOST_OUTBOUND_BLOCKED';
          err.status = 403;
          throw err;
        }
        if (pathArr.length >= 2) {
          pathArr[0] = { q: Number(originOutpost.center_q), r: Number(originOutpost.center_r) };
        } else if (pathArr.length === 1) {
          pathArr.unshift({ q: Number(originOutpost.center_q), r: Number(originOutpost.center_r) });
        }
      }

      if (pathArr.length >= 2) {
        const first = pathArr[0];
        const last = pathArr[pathArr.length - 1];
        if (hexDistance(Number(first.q), Number(first.r), Number(last.q), Number(last.r)) <= 0) {
          const err = new Error('CANNOT_MARCH_ZERO_DISTANCE: Điểm đến trùng với vị trí xuất phát.');
          err.code = 'CANNOT_MARCH_ZERO_DISTANCE';
          throw err;
        }
      }

      const lastPt = pathArr.length > 0 ? pathArr[pathArr.length - 1] : null;
      const targetCit = lastPt
        ? await findTargetCitadelAtHex(tx, seasonId, Number(lastPt.q), Number(lastPt.r), gate.auth.userId)
        : null;
      const targetOutpostAny = (!targetCit && lastPt)
        ? await findOutpostAtHex(tx, seasonId, Number(lastPt.q), Number(lastPt.r))
        : null;
      const isFriendlyTargetOutpost = Boolean(
        targetOutpostAny && attackerPlayer && canAccessOutpostResupply(targetOutpostAny, attackerPlayer, targetOutpostAny._ownerPlayer),
      );
      const targetEnemyOutpost = targetOutpostAny && !isFriendlyTargetOutpost ? targetOutpostAny : null;
      const requestedMissionType = String(normalizedParams.marchType || '').trim().toLowerCase();

      // Finding #4: Block explicit friendly-fire siege on Owner / Alliance / Clan outposts!
      if (isFriendlyTargetOutpost && requestedMissionType === 'siege') {
        const err = new Error('OUTPOST_FRIENDLY_FIRE_FORBIDDEN: Không thể tấn công Tiền Đồn của chính mình hoặc Đồng Minh / Gia Tộc!');
        err.code = 'OUTPOST_FRIENDLY_FIRE_FORBIDDEN';
        err.status = 403;
        throw err;
      }

      // A4 + Finding #4: Keep 'scout' as 'scout', NEVER rewrite friendly Ally/Clan outpost march to 'siege'!
      const effectiveMissionType = requestedMissionType === 'scout'
        ? 'scout'
        : isFriendlyTargetOutpost
          ? (requestedMissionType || 'march')
          : (requestedMissionType === 'siege' || targetCit || targetEnemyOutpost)
            ? 'siege'
            : (requestedMissionType || 'march');
      if (effectiveMissionType === 'siege') {
        const stageState = season?.starts_at ? getSeasonStageState(season.starts_at, nowMs) : { stage: 1 };
        const currentStage = Math.max(Number(season?.current_stage || 1), Number(stageState.stage || 1));
        if (currentStage < 3) {
          const err = new Error('Công Thành & Xâm Lược mở khóa ở Stage 3 (Ngày 7+).');
          err.code = 'STAGE_LOCKED';
          throw err;
        }
        if (targetCit) {
          const defPRes = await tx.query(`SELECT * FROM realm.players WHERE player_id = $1 LIMIT 1;`, [targetCit.player_id]);
          const defPlayer = defPRes?.rows?.[0];
          if (defPlayer && getPlayerShieldState(defPlayer, nowMs).active) {
            const err = new Error('Thành mục tiêu đang có Khiên Tân Thủ bảo hộ, chưa thể công thành!');
            err.code = 'NEWBIE_SHIELD_ACTIVE';
            err.status = 403;
            throw err;
          }
        }
        // Finding #6: Check defender 5-day Newbie Shield on enemy Outpost BEFORE creating march!
        if (targetEnemyOutpost) {
          const defPRes = await tx.query(`SELECT * FROM realm.players WHERE player_id = $1 LIMIT 1;`, [targetEnemyOutpost.player_id]);
          const defPlayer = defPRes?.rows?.[0] || targetEnemyOutpost._ownerPlayer || null;
          if (defPlayer && getPlayerShieldState(defPlayer, nowMs).active) {
            const err = new Error('Chủ Tiền Đồn đang được Khiên Tân Thủ 5 ngày bảo hộ, chưa thể tấn công!');
            err.code = 'NEWBIE_SHIELD_ACTIVE';
            err.status = 403;
            throw err;
          }
        }
        if (attackerPlayer && getPlayerShieldState(attackerPlayer, nowMs).active) {
          if (body.confirmBreakShield !== true) {
            const err = new Error('Xuất quân công thành sẽ tự phá Khiên Tân Thủ của bạn! Hãy xác nhận trước khi xuất quân.');
            err.code = 'CONFIRM_BREAK_SHIELD';
            err.status = 409;
            throw err;
          }
          await breakNewbieShieldOnPvp(tx, gate.auth.userId, {
            confirmed: true,
            nowMs,
            seasonId,
          });
        }
      }
      const nowIso = new Date(nowMs).toISOString();
      let unitsDeductedFromSource = false;
      let busyMarchesForVehicles = null;
      if (originOutpost) {
        // Fix Round 2 #2: Reuse aggregated validateAndDeductOutpostGarrison (prevents duplicate unitType exploit!)
        await validateAndDeductOutpostGarrison(tx, originOutpost, normalizedParams.units || [], nowIso);
        unitsDeductedFromSource = true;
      } else if (citadel) {
        const [aRes, mRes] = await Promise.all([
          tx.query(`SELECT unit_type, count FROM realm.army_units WHERE citadel_id = $1;`, [citadel.citadel_id]),
          tx.query(
            `SELECT * FROM realm.marches
             WHERE season_id = $1 AND player_id = $2 AND status IN ('marching', 'returning', 'retreating', 'camping');`,
            [seasonId, citadel.player_id],
          ),
        ]);
        busyMarchesForVehicles = mRes?.rows || [];
        const owned = {};
        for (const r of (aRes?.rows || [])) owned[r.unit_type] = Math.max(0, Math.floor(Number(r.count || 0)));
        const { busyUnits } = computeBusyResourcesFromMarches(busyMarchesForVehicles);
        for (const u of (normalizedParams.units || [])) {
          const free = Math.max(0, (owned[u.unitType] || 0) - (busyUnits[u.unitType] || 0));
          if (u.count > free) {
            const label = UNIT_BY_ID[u.unitType]?.name || u.unitType;
            const err = new Error(`INSUFFICIENT_FREE_UNITS: Chỉ còn ${free} ${label} đang rảnh tại Thành (yêu cầu ${u.count}).`);
            err.code = 'INSUFFICIENT_FREE_UNITS';
            throw err;
          }
        }
      }
      // Fix Round 2 #4: Enforce wagon & boat ownership/free-count checks for BOTH Citadel AND fromOutpostId dispatches!
      const reqWagons = Math.max(0, Math.floor(Number(normalizedParams.wagonsCount || 0)));
      if (citadel && ((!normalizedParams.useLinhChu && reqWagons > 0) || normalizedParams.useLinhChu)) {
        if (!busyMarchesForVehicles) {
          const mResV = await tx.query(
            `SELECT * FROM realm.marches
             WHERE season_id = $1 AND player_id = $2 AND status IN ('marching', 'returning', 'retreating', 'camping');`,
            [seasonId, citadel.player_id],
          );
          busyMarchesForVehicles = mResV?.rows || [];
        }
        const { busyWagons, busyBoats } = computeBusyResourcesFromMarches(busyMarchesForVehicles);
        const inv = citadel.inventory_json || {};
        if (!normalizedParams.useLinhChu && reqWagons > 0) {
          const freeWagons = Math.max(0, Math.floor(Number(inv.wagon || 0)) - busyWagons);
          if (reqWagons > freeWagons) {
            const err = new Error(`INSUFFICIENT_FREE_UNITS: Chỉ còn ${freeWagons} Xe Thồ đang rảnh tại Thành.`);
            err.code = 'INSUFFICIENT_FREE_UNITS';
            throw err;
          }
        }
        if (normalizedParams.useLinhChu) {
          const freeBoats = Math.max(0, Math.floor(Number(inv.boat || 0)) - busyBoats);
          if (freeBoats <= 0) {
            const err = new Error('INSUFFICIENT_FREE_UNITS: Không có Linh Chu đang rảnh tại bến.');
            err.code = 'INSUFFICIENT_FREE_UNITS';
            throw err;
          }
        }
      }
      const totalDispatchUnits = (normalizedParams.units || []).reduce((s, u) => s + Math.max(0, Number(u.count || 0)), 0);
      let resolvedCommanderCap = normalizedParams.commanderCap;
      if (resolvedCommanderCap == null && !normalizedParams.commanderPetType) {
        const safeQ = (sql, params) => Promise.resolve().then(() => tx.query(sql, params)).catch(() => ({ rows: [] }));
        const squad = typeof deps.fetchUserPetsForRealm === 'function'
          ? await deps.fetchUserPetsForRealm(gate.auth.userId, seasonId, deps.pool || tx)
          : await fetchUserPetsForRealmDefault(tx, gate.auth.userId, seasonId, safeQ);
        resolvedCommanderCap = Math.max(200, ...(squad || []).map((p) => Number(p?.commanderCap || 200)));
      }
      const depSupplies = originOutpost
        ? await resolveAndDeductOutpostDepartureSupplies(tx, originOutpost, totalDispatchUnits, body.cargo, nowIso)
        : await resolveAndDeductDepartureSupplies(tx, citadel, totalDispatchUnits, body.cargo, nowIso);
      const marchId = `m_${seasonId}_${gate.auth.userId}_${nowMs}_${crypto.randomUUID().slice(0, 6)}`;
      // Fix Round 2 #1: NEVER accept arbitrary unvalidated client `toOutpostId`; only bind to verified destination outpost!
      const verifiedDestOutpostId = targetOutpostAny && targetOutpostAny.status !== 'ruined'
        ? targetOutpostAny.outpost_id
        : null;
      const resolvedToOutpostId = isFriendlyTargetOutpost
        ? verifiedDestOutpostId
        : (normalizedParams.toOutpostId && verifiedDestOutpostId && normalizedParams.toOutpostId === verifiedDestOutpostId
          ? verifiedDestOutpostId
          : null);
      const { toOutpostId: _dropUntrustedToOutpost, ...sanitizedDispatchParams } = normalizedParams;
      const created = await services.createMarch(tx, gate.auth.userId, {
        ...sanitizedDispatchParams,
        path: pathArr,
        ...(resolvedCommanderCap != null ? { commanderCap: resolvedCommanderCap } : {}),
        ...(originOutpost ? { fromOutpostId: originOutpost.outpost_id, outpost: originOutpost } : {}),
        ...(resolvedToOutpostId ? { toOutpostId: resolvedToOutpostId } : {}),
        seasonId,
        marchId,
        missionType: effectiveMissionType,
        trainLevel: Number(attackerPlayer?.army_train_lv || 0),
        carriedFoodTons: depSupplies.carriedFoodTons,
        carriedWaterTons: depSupplies.carriedWaterTons,
        ...(unitsDeductedFromSource || isFriendlyTargetOutpost
          ? {
              extraCargoMeta: {
                ...(unitsDeductedFromSource ? { unitsDeductedFromSource: true, fromOutpostId: originOutpost.outpost_id } : {}),
                ...(isFriendlyTargetOutpost ? { friendlyResupplyOutpostId: targetOutpostAny.outpost_id } : {}),
              },
            }
          : {}),
      }, nowMs);
      if (effectiveMissionType === 'siege' && targetCit && created?.march) {
        await scanRadarAndEnqueueDm(tx, created.march, targetCit, nowMs, { seasonId });
      } else if (effectiveMissionType === 'siege' && targetEnemyOutpost && created?.march) {
        await scanOutpostRadarAndEnqueueDm(tx, created.march, targetEnemyOutpost, nowMs, { seasonId });
      }
      const etaMinutes = Number(
        created?.totalMinutes
        ?? created?.etaMinutes
        ?? (created?.march?.eta_at && created?.march?.started_at
          ? Math.max(0.25, (Date.parse(created.march.eta_at) - Date.parse(created.march.started_at)) / 60_000)
          : 1),
      );
      const driftedSteps = Number(created?.drift?.driftedSteps || 0);
      const extraHexes = Number(created?.drift?.extraHexes || 0);
      const resolvedPath = Array.isArray(created?.drift?.resolvedPath) ? created.drift.resolvedPath : null;
      const driftWarn = driftedSteps > 0
        ? ` Cảnh báo: thiếu Trinh Sát/Pháp Sư trong rừng rậm nên bị lạc ${driftedSteps} đoạn (+${extraHexes} ô)!`
        : '';
      const missionLabel = effectiveMissionType === 'scout'
        ? 'Trinh Sát'
        : effectiveMissionType === 'siege'
          ? 'Công Thành'
          : 'Hành Quân';
      return {
        ...created,
        ok: true,
        missionType: effectiveMissionType,
        etaMinutes: Number(etaMinutes.toFixed(2)),
        roundTripMinutes: Number((etaMinutes * 2).toFixed(2)),
        paceMinPerHex: Number(created?.paceMinPerHex || created?.march?.pace_min_per_hex || 3),
        driftedSteps,
        extraHexes,
        ...(resolvedPath ? { resolvedPath } : {}),
        message: `Đã xuất quân ${missionLabel} (${totalDispatchUnits} quân • dự kiến ${formatShortDurationVi(Math.round(etaMinutes * 60))}).${driftWarn}`,
      };
    });
  });

  registerAuthenticatedPost('/api/realm/marches/recall', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const marchId = safeOptionalString(body.marchId || body.march_id, 128);
    if (!marchId) {
      const err = new Error('MARCH_NOT_FOUND: Thiếu mã đoàn quân cần thu hồi.');
      err.code = 'MARCH_NOT_FOUND';
      throw err;
    }
    const seasonId = safeOptionalString(body.seasonId, 64) || 'season_1';
    const nowMs = resolveNowMs(req);
    const nowIso = new Date(nowMs).toISOString();

    return runRealmTx(gate.nodeRole, activeEnv, async (tx) => {
      const [pRes, cRes] = await Promise.all([
        tx.query(`SELECT * FROM realm.players WHERE season_id = $1 AND user_id = $2 LIMIT 1;`, [seasonId, gate.auth.userId]),
        tx.query(`SELECT * FROM realm.citadels WHERE season_id = $1 AND user_id = $2 LIMIT 1;`, [seasonId, gate.auth.userId]),
      ]);
      const player = pRes?.rows?.[0];
      const citadel = cRes?.rows?.[0];
      if (!player || !citadel) {
        const err = new Error('CITADEL_NOT_FOUND: Không tìm thấy Thành Chính.');
        err.code = 'CITADEL_NOT_FOUND';
        throw err;
      }
      const mRes = await tx.query(
        `SELECT * FROM realm.marches WHERE march_id = $1 AND player_id = $2 LIMIT 1 FOR UPDATE;`,
        [marchId, player.player_id],
      );
      const m = mRes?.rows?.[0];
      if (!m) {
        const err = new Error('MARCH_NOT_FOUND: Không tìm thấy đoàn quân này.');
        err.code = 'MARCH_NOT_FOUND';
        throw err;
      }
      if (m.status !== 'marching') {
        const err = new Error('MARCH_NOT_RECALLABLE: Đoàn quân này đã trên đường về hoặc đã hoàn tất.');
        err.code = 'MARCH_NOT_RECALLABLE';
        throw err;
      }
      const startedMs = m.started_at ? Date.parse(m.started_at) : nowMs;
      const etaMs = m.eta_at ? Date.parse(m.eta_at) : nowMs;
      const interp = interpolateMarchHex(m, nowMs);
      const elapsedMs = Math.max(10_000, Math.min(Math.max(10_000, etaMs - startedMs), Math.max(10_000, nowMs - startedMs)));
      const returnEtaIso = new Date(nowMs + elapsedMs).toISOString();
      const cargo = (m.cargo_json && typeof m.cargo_json === 'object') ? { ...m.cargo_json } : {};
      if (m.mission_type === 'trade' && cargo.tradeOrder && !cargo.tradeReturn) {
        cargo.tradeCancelledReturn = true;
      }
      if (m.mission_type === 'found_outpost' && cargo.foundOutpost) {
        cargo.foundOutpostCancelled = true;
      }
      if ((m.mission_type === 'supply_convoy' || m.mission_type === 'garrison_transfer') && cargo.convoyPayload) {
        cargo.convoyCancelledReturn = true;
      }
      const recallSnap = snapshotMarchSupplies(m, nowMs, null);
      Object.assign(cargo, recallSnap.cargoPatch);
      const recallDest = (m.from_outpost_id || m.relay_meta?.originOutpostId || cargo.fromOutpostId)
        ? await resolveReturnDestination(tx, m, { mainCitadel: citadel, forRecall: true })
        : { rerouted: false, targetType: 'citadel', to_q: citadel.center_q, to_r: citadel.center_r };
      const retToQ = Number(recallDest.to_q ?? citadel.center_q);
      const retToR = Number(recallDest.to_r ?? citadel.center_r);
      const pace = Number(m.pace_min_per_hex || 3.0) > 0 ? Number(m.pace_min_per_hex || 3.0) : 3.0;
      const distReturnMs = Math.max(10_000, Math.round(hexDistance(interp.q, interp.r, retToQ, retToR) * pace * 60_000));
      const finalReturnMs = (recallDest.rerouted || recallDest.targetType === 'outpost') ? distReturnMs : elapsedMs;
      const finalReturnEtaIso = new Date(nowMs + finalReturnMs).toISOString();
      cargo.resolvedPath = [{ q: interp.q, r: interp.r }, { q: retToQ, r: retToR }];

      const nextToOutpostId = recallDest.targetType === 'outpost' ? recallDest.outpostId : null;
      const nextRelayMeta = {
        ...(m.relay_meta && typeof m.relay_meta === 'object' ? m.relay_meta : {}),
        ...(recallDest.rerouted
          ? {
              reroutedFromOutpostId: recallDest.clearedOutpostId,
              rerouteReason: recallDest.reason,
              reroutedToCitadelId: citadel.citadel_id,
              reroutedAt: nowIso,
            }
          : {}),
      };
      const hasOutpostCols = 'to_outpost_id' in m && 'relay_meta' in m;

      const nextPlayerMeta = appendExploredCorridorsFromMarch(unwrapPlayerMeta(player.meta), m, { q: interp.q, r: interp.r });
      await tx.query(
        `UPDATE realm.players SET meta = $1::jsonb, updated_at = $2::timestamptz WHERE player_id = $3;`,
        [JSON.stringify(nextPlayerMeta), nowIso, player.player_id],
      );

      if (hasOutpostCols) {
        await tx.query(
          `UPDATE realm.marches
           SET status = 'returning', from_q = $1, from_r = $2, to_q = $3, to_r = $4, cur_q = $1, cur_r = $2,
               to_outpost_id = $5, relay_meta = $6::jsonb,
               started_at = $7::timestamptz, eta_at = $8::timestamptz, cargo_json = $9::jsonb, updated_at = $7::timestamptz
           WHERE march_id = $10;`,
          [interp.q, interp.r, retToQ, retToR, nextToOutpostId, JSON.stringify(nextRelayMeta), nowIso, finalReturnEtaIso, JSON.stringify(cargo), marchId],
        );
      } else {
        await tx.query(
          `UPDATE realm.marches
           SET status = 'returning', from_q = $1, from_r = $2, to_q = $3, to_r = $4, cur_q = $1, cur_r = $2,
               started_at = $5::timestamptz, eta_at = $6::timestamptz, cargo_json = $7::jsonb, updated_at = $5::timestamptz
           WHERE march_id = $8;`,
          [interp.q, interp.r, retToQ, retToR, nowIso, finalReturnEtaIso, JSON.stringify(cargo), marchId],
        );
      }
      const destLabel = recallDest.targetType === 'outpost'
        ? (recallDest.outpost?.name || 'Tiền Đồn')
        : (recallDest.rerouted ? 'Thành Chính (tự chuyển hướng do Tiền Đồn đã bị phá hủy)' : 'Thành Chính');
      return {
        ok: true,
        marchId,
        returnEtaAt: finalReturnEtaIso,
        returnTargetType: recallDest.targetType,
        toOutpostId: nextToOutpostId,
        reroutedToMainCitadel: Boolean(recallDest.rerouted),
        message: `Đã ra lệnh Thu Hồi đoàn quân về ${destLabel} (dự kiến ${formatShortDurationVi(finalReturnMs / 1000)})!`,
      };
    });
  });

  // Core Gameplay Loop Routes: Queued Recruit Troops/Wagons/Boats, Round-Trip Mine Harvest, Queued Refine, Round-Trip Trade Caravan
  registerAuthenticatedPost('/api/realm/army/recruit', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const unitType = String(body.unitType || body.unit_type || '').trim().toLowerCase();
    const qty = Math.floor(Number(body.qty ?? 10));
    if (!Number.isInteger(qty) || qty <= 0 || qty > 200) {
      const err = new Error('INVALID_RECRUIT_QTY: Số lượng chiêu mộ phải từ 1 đến 200.');
      err.code = 'INVALID_RECRUIT_QTY';
      throw err;
    }
    const isWagon = unitType === 'wagon';
    const isBoat = unitType === 'boat';
    const unitMeta = Object.hasOwn(UNIT_BY_ID, unitType) ? UNIT_BY_ID[unitType] : null;
    if (!isWagon && !isBoat && !unitMeta) {
      const err = new Error(`INVALID_UNIT_TYPE: Không tìm thấy binh chủng "${unitType}".`);
      err.code = 'INVALID_UNIT_TYPE';
      throw err;
    }
    const seasonId = safeOptionalString(body.seasonId, 64) || 'season_1';
    const nowMs = resolveNowMs(req);
    const nowIso = new Date(nowMs).toISOString();
    const weekKey = getVnMondayWeekKey(nowMs);

    return runRealmTx(gate.nodeRole, activeEnv, async (tx) => {
      const [sRes, pRes, cRes] = await Promise.all([
        tx.query(`SELECT * FROM realm.seasons WHERE season_id = $1 LIMIT 1;`, [seasonId]),
        tx.query(`SELECT * FROM realm.players WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`, [seasonId, gate.auth.userId]),
        tx.query(`SELECT * FROM realm.citadels WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`, [seasonId, gate.auth.userId]),
      ]);
      const season = sRes?.rows?.[0];
      const player = pRes?.rows?.[0];
      const citadel = cRes?.rows?.[0];
      if (!player || !citadel) {
        const err = new Error('CITADEL_NOT_FOUND: Bạn cần đặt Thành Chính trước khi chiêu mộ.');
        err.code = 'CITADEL_NOT_FOUND';
        throw err;
      }
      const stageState = season?.starts_at ? getSeasonStageState(season.starts_at, nowMs) : { stage: 1 };
      const currentStage = Math.max(Number(season?.current_stage || 1), Number(stageState.stage || 1));
      const reqStage = isBoat ? 2 : (isWagon ? 1 : Number(unitMeta.unlockStage || 1));
      if (currentStage < reqStage) {
        const err = new Error(`STAGE_LOCKED: Hạng mục này mở khóa ở Stage ${reqStage} (hiện tại Stage ${currentStage}).`);
        err.code = 'STAGE_LOCKED';
        throw err;
      }

      const bJson = (citadel.buildings_json && typeof citadel.buildings_json === 'object')
        ? { ...citadel.buildings_json }
        : {};
      const queue = Array.isArray(bJson.recruit_queue) ? [...bJson.recruit_queue] : [];
      if (queue.length >= MAX_PRODUCTION_QUEUE) {
        const err = new Error(`RECRUIT_QUEUE_FULL: Hàng đợi huấn luyện đã đầy (${MAX_PRODUCTION_QUEUE}/${MAX_PRODUCTION_QUEUE}). Hãy đợi hoàn tất bớt!`);
        err.code = 'RECRUIT_QUEUE_FULL';
        throw err;
      }

      const unitCostTl = isWagon ? 180 : (isBoat ? 450 : Number(unitMeta.costTl || 45));
      const totalCostTl = unitCostTl * qty;
      const debit = planInternalTriLinhDebit(player, totalCostTl, {
        weekKey,
        reasonLabel: `chiêu mộ ${qty} ${isWagon ? 'Xe Thồ' : (isBoat ? 'Linh Chu' : unitMeta.name)}`,
      });

      if (isWagon || isBoat) {
        const inv = citadel.inventory_json || {};
        const curQty = Math.max(0, Math.floor(Number(inv[unitType] || 0)));
        const queuedQty = queue
          .filter((j) => j.unitType === unitType)
          .reduce((s, j) => s + Math.max(0, Math.floor(Number(j.qty || 0))), 0);
        if (curQty + queuedQty + qty > 3) {
          const err = new Error(`${isWagon ? 'WAGON_CAP_REACHED' : 'BOAT_CAP_REACHED'}: Tối đa 3 ${isWagon ? 'Xe Thồ' : 'Linh Chu'} tại Thành (hiện có ${curQty} + đang đóng ${queuedQty}/3).`);
          err.code = isWagon ? 'WAGON_CAP_REACHED' : 'BOAT_CAP_REACHED';
          throw err;
        }
      }

      let barracksLevel = 0;
      try {
        const bRes = await tx.query(
          `SELECT COALESCE(SUM(building_level), 0) AS lv
           FROM realm.citadel_tiles
           WHERE citadel_id = $1 AND building_id IN ('trai_luyen_binh', 'bld_17_trai_luyen_binh');`,
          [citadel.citadel_id],
        );
        barracksLevel = Math.max(0, Math.floor(Number(bRes?.rows?.[0]?.lv || 0)));
      } catch {
        barracksLevel = 0;
      }

      const durationSec = computeRecruitDurationSec(unitType, qty, barracksLevel);
      const latestReadyMs = queue.reduce((mx, j) => {
        const rMs = j?.readyAt ? Date.parse(j.readyAt) : 0;
        return Number.isFinite(rMs) && rMs > mx ? rMs : mx;
      }, nowMs);
      const startedMs = Math.max(nowMs, latestReadyMs);
      const readyMs = startedMs + durationSec * 1000;
      const label = isWagon ? 'Xe Thồ Hậu Cần' : (isBoat ? 'Linh Chu Đường Thủy' : unitMeta.name);
      const job = {
        id: `rq_${crypto.randomUUID().slice(0, 10)}`,
        unitType,
        qty,
        label,
        startedAt: new Date(startedMs).toISOString(),
        readyAt: new Date(readyMs).toISOString(),
        durationSec,
      };
      queue.push(job);
      bJson.recruit_queue = queue;

      await tx.query(
        `UPDATE realm.citadels SET buildings_json = $1::jsonb, updated_at = $2::timestamptz WHERE citadel_id = $3;`,
        [JSON.stringify(bJson), nowIso, citadel.citadel_id],
      );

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
        `INSERT INTO realm.economy_ledger (ledger_id, season_id, player_id, tx_type, tl_delta, lt_delta, is_pvp_spoils, meta, created_at)
         VALUES ($1, $2, $3, 'army_recruit', $4, 0, $5, $6::jsonb, $7::timestamptz);`,
        [
          `rec_${crypto.randomUUID()}`,
          seasonId,
          player.player_id,
          -totalCostTl,
          debit.pvpSpent > 0 && debit.pureSpent === 0,
          JSON.stringify({ unitType, qty, durationSec, pvpSpent: debit.pvpSpent, pureSpent: debit.pureSpent }),
          nowIso,
        ],
      );

      return {
        ok: true,
        queued: true,
        job,
        unitType,
        qty,
        totalCostTl,
        newTriLinh: debit.nextPureTl,
        newPvpSpoilsTl: debit.nextPvpTl,
        message: `Đang huấn luyện / chế tạo +${qty} ${label} (-${totalCostTl.toLocaleString('vi-VN')} TL • Hoàn tất sau ${formatShortDurationVi(durationSec)})!`,
      };
    });
  });

  registerAuthenticatedPost('/api/realm/mine/harvest', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const q = Math.trunc(Number(body.q));
    const r = Math.trunc(Number(body.r));
    if (!Number.isFinite(q) || !Number.isFinite(r) || q < 0 || r < 0) {
      const err = new Error('INVALID_COORDINATES: Tọa độ ô khai thác không hợp lệ.');
      err.code = 'INVALID_COORDINATES';
      throw err;
    }
    const seasonId = safeOptionalString(body.seasonId, 64) || 'season_1';
    const nowMs = resolveNowMs(req);

    return runRealmTx(gate.nodeRole, activeEnv, async (tx) => {
      const [sRes, pRes, cRes] = await Promise.all([
        tx.query(`SELECT * FROM realm.seasons WHERE season_id = $1 LIMIT 1;`, [seasonId]),
        tx.query(`SELECT * FROM realm.players WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`, [seasonId, gate.auth.userId]),
        tx.query(`SELECT * FROM realm.citadels WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`, [seasonId, gate.auth.userId]),
      ]);
      const season = sRes?.rows?.[0];
      const player = pRes?.rows?.[0];
      const citadel = cRes?.rows?.[0];
      if (!player || !citadel) {
        const err = new Error('CITADEL_NOT_FOUND: Bạn cần đặt Thành Chính trước khi khai thác mỏ.');
        err.code = 'CITADEL_NOT_FOUND';
        throw err;
      }

      const worldCfg = { WORLD_GRID_SIZE: Number(season?.grid_size || 900) };
      const tile = getTile(q, r, season?.seed ?? 202628, worldCfg);
      if (!tile.hasMine) {
        const err = new Error(`NO_MINE_AT_HEX: Ô (${q}, ${r}) không có mỏ tài nguyên để khai thác.`);
        err.code = 'NO_MINE_AT_HEX';
        throw err;
      }

      // Finding #8: Support optional `fromOutpostId` (with Mining Camp -25% harvest time within <= 20 hexes!)
      const fromOutpostId = safeOptionalString(body.fromOutpostId ?? body.from_outpost_id, 128);
      let originOutpost = null;
      if (fromOutpostId) {
        const opRes = await tx.query(
          `SELECT * FROM realm.outposts WHERE outpost_id = $1 AND season_id = $2 LIMIT 1 FOR UPDATE;`,
          [fromOutpostId, seasonId],
        );
        originOutpost = opRes?.rows?.[0] || null;
        if (!originOutpost) {
          const err = new Error('OUTPOST_NOT_FOUND: Không tìm thấy Tiền Đồn xuất phát khai thác mỏ.');
          err.code = 'OUTPOST_NOT_FOUND';
          throw err;
        }
        if (String(originOutpost.user_id) !== String(gate.auth.userId)) {
          const err = new Error('OUTPOST_NOT_OWNED: Bạn không sở hữu Tiền Đồn này.');
          err.code = 'OUTPOST_NOT_OWNED';
          err.status = 403;
          throw err;
        }
        if (originOutpost.status !== 'active') {
          const err = new Error('OUTPOST_OUTBOUND_BLOCKED: Tiền Đồn không ở trạng thái hoạt động.');
          err.code = 'OUTPOST_OUTBOUND_BLOCKED';
          err.status = 403;
          throw err;
        }
      }

      const originQ = originOutpost ? Number(originOutpost.center_q) : Number(citadel.center_q);
      const originR = originOutpost ? Number(originOutpost.center_r) : Number(citadel.center_r);
      const dist = hexDistance(originQ, originR, q, r);
      if (dist <= 0) {
        const err = new Error('CANNOT_MARCH_ZERO_DISTANCE: Mỏ trùng tọa độ xuất phát.');
        err.code = 'CANNOT_MARCH_ZERO_DISTANCE';
        throw err;
      }
      if (dist > 24) {
        const err = new Error(`TOO_FAR_TO_HARVEST: Mỏ tại (${q}, ${r}) cách điểm xuất phát ${dist} ô (> 24 ô tầm Dân Công). Hãy khai thác mỏ gần hơn!`);
        err.code = 'TOO_FAR_TO_HARVEST';
        throw err;
      }

      const [aRes, mRes] = await Promise.all([
        tx.query(`SELECT unit_type, count FROM realm.army_units WHERE citadel_id = $1;`, [citadel.citadel_id]),
        tx.query(
          `SELECT *
           FROM realm.marches
           WHERE season_id = $1 AND player_id = $2 AND status IN ('marching', 'returning', 'retreating', 'camping');`,
          [seasonId, player.player_id],
        ),
      ]);
      const activeMarches = mRes?.rows || [];
      const dupMine = activeMarches.some(
        (m) => m.mission_type === 'harvest' && m.status === 'marching' && Number(m.to_q) === q && Number(m.to_r) === r,
      );
      if (dupMine) {
        const err = new Error(`MINE_ALREADY_HARVESTING: Đã có đoàn Dân Công đang hành quân tới mỏ (${q}, ${r}).`);
        err.code = 'MINE_ALREADY_HARVESTING';
        throw err;
      }

      const owned = {};
      if (originOutpost) {
        const gar = originOutpost.garrison_json && typeof originOutpost.garrison_json === 'object' ? originOutpost.garrison_json : {};
        for (const [ut, cnt] of Object.entries(gar)) owned[ut] = Math.max(0, Math.floor(Number(cnt || 0)));
      } else {
        for (const row of (aRes?.rows || [])) owned[row.unit_type] = Math.max(0, Math.floor(Number(row.count || 0)));
      }
      const { busyUnits, busyWagons } = computeBusyResourcesFromMarches(activeMarches);
      const freeWorkers = originOutpost
        ? Math.max(0, owned.worker || 0)
        : Math.max(0, (owned.worker || 0) - (busyUnits.worker || 0));
      if (freeWorkers <= 0) {
        const err = new Error('NO_WORKERS_AVAILABLE: Không còn Dân Công đang rảnh (đang đi mỏ hoặc chưa chiêu mộ).');
        err.code = 'NO_WORKERS_AVAILABLE';
        throw err;
      }

      const rawUnitsObj = (body.units && typeof body.units === 'object' && !Array.isArray(body.units))
        ? body.units
        : null;
      const reqWorkers = rawUnitsObj?.worker != null
        ? Math.floor(Number(rawUnitsObj.worker))
        : (body.workersCount != null ? Math.floor(Number(body.workersCount)) : freeWorkers);
      const workers = Math.max(1, Math.min(freeWorkers, Number.isFinite(reqWorkers) && reqWorkers > 0 ? reqWorkers : freeWorkers));

      const unitList = [{ unitType: 'worker', count: workers }];
      if (rawUnitsObj) {
        for (const [ut, rawCnt] of Object.entries(rawUnitsObj)) {
          if (ut === 'worker') continue;
          const cnt = Math.floor(Number(rawCnt || 0));
          if (cnt <= 0) continue;
          const free = originOutpost
            ? Math.max(0, owned[ut] || 0)
            : Math.max(0, (owned[ut] || 0) - (busyUnits[ut] || 0));
          if (cnt > free) {
            const err = new Error(`INSUFFICIENT_FREE_UNITS: Chỉ còn ${free} ${UNIT_BY_ID[ut]?.name || ut} rảnh.`);
            err.code = 'INSUFFICIENT_FREE_UNITS';
            throw err;
          }
          unitList.push({ unitType: ut, count: cnt });
        }
      }

      const reqWagons = originOutpost ? 0 : Math.max(0, Math.min(3, Math.floor(Number(body.wagonsCount || 0))));
      if (!originOutpost) {
        const freeWagons = Math.max(0, Math.floor(Number(citadel.inventory_json?.wagon || 0)) - busyWagons);
        if (reqWagons > freeWagons) {
          const err = new Error(`INSUFFICIENT_FREE_UNITS: Chỉ còn ${freeWagons} Xe Thồ đang rảnh tại Thành.`);
          err.code = 'INSUFFICIENT_FREE_UNITS';
          throw err;
        }
      }

      const nowIso = new Date(nowMs).toISOString();
      if (originOutpost) {
        const nextGar = { ...(originOutpost.garrison_json && typeof originOutpost.garrison_json === 'object' ? originOutpost.garrison_json : {}) };
        for (const u of unitList) {
          const left = Math.max(0, Math.floor(Number(nextGar[u.unitType] || 0)) - u.count);
          if (left > 0) nextGar[u.unitType] = left;
          else delete nextGar[u.unitType];
        }
        await tx.query(
          `UPDATE realm.outposts SET garrison_json = $1::jsonb, updated_at = $2::timestamptz WHERE outpost_id = $3;`,
          [JSON.stringify(nextGar), nowIso, originOutpost.outpost_id],
        );
      }

      const miningBonus = originOutpost
        ? resolveMiningCampHarvestBonus(originOutpost, { q, r })
        : { applies: false, timeReductionPct: 0 };
      const biome = BIOMES_BY_ID[tile.biomeId] || BIOMES_BY_ID[1];
      const rawId = biome.rawIds?.[0] || 'raw_16_khoang_tho_linh_thach';
      const rawMeta = RAW_RESOURCE_BY_ID[rawId];
      const rawName = rawMeta?.name || rawId;
      const marchId = `m_${seasonId}_${gate.auth.userId}_${nowMs}_${crypto.randomUUID().slice(0, 6)}`;

      const totalHarvestUnits = unitList.reduce((s, u) => s + Math.max(0, Number(u.count || 0)), 0);
      const depSupplies = originOutpost
        ? await resolveAndDeductOutpostDepartureSupplies(tx, originOutpost, totalHarvestUnits, body.cargo, nowIso)
        : await resolveAndDeductDepartureSupplies(tx, citadel, totalHarvestUnits, body.cargo, nowIso);
      const created = await services.createMarch(tx, gate.auth.userId, {
        seasonId,
        marchId,
        missionType: 'harvest',
        ...(originOutpost ? { fromOutpostId: originOutpost.outpost_id, outpost: originOutpost } : {}),
        path: [{ q: originQ, r: originR }, { q, r }],
        units: unitList,
        wagonsCount: reqWagons,
        hasBridge: true,
        carriedFoodTons: depSupplies.carriedFoodTons,
        carriedWaterTons: depSupplies.carriedWaterTons,
        extraCargoMeta: {
          ...(originOutpost ? { unitsDeductedFromSource: true, fromOutpostId: originOutpost.outpost_id } : {}),
          harvestTarget: {
            q,
            r,
            rawId,
            rawName,
            workers,
            isRareMine: Boolean(tile.isRareMine),
            biomeId: tile.biomeId,
            ...(originOutpost ? { fromOutpostId: originOutpost.outpost_id, miningCampBonus: miningBonus.applies } : {}),
          },
        },
      }, nowMs);

      const realEtaMinutes = Number(
        created?.totalMinutes
        ?? created?.etaMinutes
        ?? (created?.march?.eta_at && created?.march?.started_at
          ? Math.max(0.25, (Date.parse(created.march.eta_at) - Date.parse(created.march.started_at)) / 60_000)
          : Math.max(1, dist * 5)),
      );
      const legSec = Math.max(15, Math.round(realEtaMinutes * 60));
      return {
        ok: true,
        march: created.march,
        q,
        r,
        rawId,
        rawName,
        workersUsed: workers,
        fromOutpostId: originOutpost?.outpost_id || null,
        miningCampBonus: Boolean(miningBonus.applies),
        harvestTimeReductionPct: miningBonus.applies ? 25 : 0,
        etaAt: created.march.eta_at,
        etaMinutes: Number(realEtaMinutes.toFixed(2)),
        roundTripMinutes: Number((realEtaMinutes * 2).toFixed(2)),
        paceMinPerHex: Number(created.paceMinPerHex || created.march?.pace_min_per_hex || 5),
        travelMinutes: Number(realEtaMinutes.toFixed(2)),
        message: `Đã cử ${workers} Dân Công hành quân tới Mỏ ${rawName} (${q}, ${r})${miningBonus.applies ? ' [Trạm Khai Khoáng -25% thời gian]' : ''} — đi ${formatShortDurationVi(legSec)}, về ${formatShortDurationVi(legSec)}!`,
      };
    });
  });

  registerAuthenticatedPost('/api/realm/refine', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const refinedItemId = String(body.refinedItemId || body.itemId || '').trim();
    const qty = Math.floor(Number(body.qty ?? 10));
    if (!Number.isInteger(qty) || qty <= 0 || qty > 200) {
      const err = new Error('INVALID_REFINE_QTY: Số lượng tinh luyện phải từ 1 đến 200.');
      err.code = 'INVALID_REFINE_QTY';
      throw err;
    }
    const good = Object.hasOwn(REFINED_GOOD_BY_ID, refinedItemId) ? REFINED_GOOD_BY_ID[refinedItemId] : null;
    if (!good) {
      const err = new Error(`UNKNOWN_REFINED_GOOD: Không tìm thấy công thức tinh luyện "${refinedItemId}".`);
      err.code = 'UNKNOWN_REFINED_GOOD';
      throw err;
    }
    const rawMeta = RAW_RESOURCE_BY_ID[good.rawId];
    const seasonId = safeOptionalString(body.seasonId, 64) || 'season_1';
    const nowMs = resolveNowMs(req);
    const nowIso = new Date(nowMs).toISOString();
    const weekKey = getVnMondayWeekKey(nowMs);
    const feeTl = Math.max(1, Math.ceil(Number(good.basePriceTl || 30) * 0.12)) * qty;

    return runRealmTx(gate.nodeRole, activeEnv, async (tx) => {
      const [pRes, cRes] = await Promise.all([
        tx.query(`SELECT * FROM realm.players WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`, [seasonId, gate.auth.userId]),
        tx.query(`SELECT * FROM realm.citadels WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`, [seasonId, gate.auth.userId]),
      ]);
      const player = pRes?.rows?.[0];
      const citadel = cRes?.rows?.[0];
      if (!player || !citadel) {
        const err = new Error('CITADEL_NOT_FOUND: Bạn cần đặt Thành Chính trước khi tinh luyện.');
        err.code = 'CITADEL_NOT_FOUND';
        throw err;
      }
      const bJson = (citadel.buildings_json && typeof citadel.buildings_json === 'object')
        ? { ...citadel.buildings_json }
        : {};
      const queue = Array.isArray(bJson.refine_queue) ? [...bJson.refine_queue] : [];
      if (queue.length >= MAX_PRODUCTION_QUEUE) {
        const err = new Error(`REFINE_QUEUE_FULL: Lò Tinh Luyện đã đầy hàng đợi (${MAX_PRODUCTION_QUEUE}/${MAX_PRODUCTION_QUEUE}).`);
        err.code = 'REFINE_QUEUE_FULL';
        throw err;
      }

      const inv = { ...(citadel.inventory_json || {}) };
      const ownedRaw = Math.max(0, Math.floor(Number(inv[good.rawId] || 0)));
      if (ownedRaw < qty) {
        const err = new Error(`INSUFFICIENT_RAW_RESOURCE: Cần ${qty} ${rawMeta?.name || good.rawId}, kho đang có ${ownedRaw}. Hãy bấm vào Mỏ trên bản đồ để cử Dân Công khai thác!`);
        err.code = 'INSUFFICIENT_RAW_RESOURCE';
        throw err;
      }
      const debit = planInternalTriLinhDebit(player, feeTl, {
        weekKey,
        reasonLabel: `tinh luyện ${qty} ${good.name}`,
      });

      let furnaceLevel = 0;
      try {
        const fRes = await tx.query(
          `SELECT COALESCE(SUM(building_level), 0) AS lv
           FROM realm.citadel_tiles
           WHERE citadel_id = $1 AND building_id IN ('lo_tinh_luyen', 'bld_18_lo_tinh_luyen', 'production', 'san_xuat', 'bld_08_san_xuat');`,
          [citadel.citadel_id],
        );
        furnaceLevel = Math.max(0, Math.floor(Number(fRes?.rows?.[0]?.lv || 0)));
      } catch {
        furnaceLevel = 0;
      }

      const durationSec = computeRefineDurationSec(good, qty, furnaceLevel);
      const latestReadyMs = queue.reduce((mx, j) => {
        const rMs = j?.readyAt ? Date.parse(j.readyAt) : 0;
        return Number.isFinite(rMs) && rMs > mx ? rMs : mx;
      }, nowMs);
      const startedMs = Math.max(nowMs, latestReadyMs);
      const readyMs = startedMs + durationSec * 1000;
      const job = {
        id: `fq_${crypto.randomUUID().slice(0, 10)}`,
        refinedItemId: good.id,
        rawId: good.rawId,
        itemName: good.name,
        qty,
        startedAt: new Date(startedMs).toISOString(),
        readyAt: new Date(readyMs).toISOString(),
        durationSec,
      };
      queue.push(job);
      bJson.refine_queue = queue;

      // Deduct raw material upfront; refined product is credited ONLY when readyAt matures
      inv[good.rawId] = ownedRaw - qty;
      await tx.query(
        `UPDATE realm.citadels SET buildings_json = $1::jsonb, inventory_json = $2::jsonb, updated_at = $3::timestamptz WHERE citadel_id = $4;`,
        [JSON.stringify(bJson), JSON.stringify(inv), nowIso, citadel.citadel_id],
      );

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
        `INSERT INTO realm.economy_ledger (ledger_id, season_id, player_id, tx_type, tl_delta, lt_delta, is_pvp_spoils, meta, created_at)
         VALUES ($1, $2, $3, 'refine_goods', $4, 0, $5, $6::jsonb, $7::timestamptz);`,
        [
          `ref_${crypto.randomUUID()}`,
          seasonId,
          player.player_id,
          -feeTl,
          debit.pvpSpent > 0 && debit.pureSpent === 0,
          JSON.stringify({ refinedItemId: good.id, rawId: good.rawId, qty, durationSec, pvpSpent: debit.pvpSpent, pureSpent: debit.pureSpent }),
          nowIso,
        ],
      );

      return {
        ok: true,
        queued: true,
        job,
        refinedItemId: good.id,
        rawId: good.rawId,
        qty,
        feeTl,
        newTriLinh: debit.nextPureTl,
        newPvpSpoilsTl: debit.nextPvpTl,
        message: `Lò Tinh Luyện đang chế tác +${qty} ${good.name} (-${feeTl.toLocaleString('vi-VN')} TL • Hoàn tất sau ${formatShortDurationVi(durationSec)})!`,
      };
    });
  });

  registerAuthenticatedPost('/api/realm/trade/dispatch', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const bId = Number(body.biomeId);
    if (!Number.isInteger(bId) || !Object.hasOwn(BIOMES_BY_ID, bId)) {
      const err = new Error('INVALID_BIOME_ID: Thành Thương đích không hợp lệ (0..20).');
      err.code = 'INVALID_BIOME_ID';
      throw err;
    }
    const refinedItemId = String(body.refinedItemId || '').trim();
    const good = Object.hasOwn(REFINED_GOOD_BY_ID, refinedItemId) ? REFINED_GOOD_BY_ID[refinedItemId] : null;
    if (!good) {
      const err = new Error(`UNKNOWN_REFINED_GOOD: Không tìm thấy đặc sản "${refinedItemId}".`);
      err.code = 'UNKNOWN_REFINED_GOOD';
      throw err;
    }
    const qty = Math.floor(Number(body.qty || 0));
    if (!Number.isInteger(qty) || qty <= 0 || qty > 500) {
      const err = new Error('INVALID_TRADE_QTY: Số lượng giao thương phải từ 1 đến 500.');
      err.code = 'INVALID_TRADE_QTY';
      throw err;
    }
    const normalized = normalizeMarchDispatchPayload(body);
    const unitList = Array.isArray(normalized.units) ? normalized.units : [];
    const totalUnits = unitList.reduce((s, u) => s + u.count, 0);
    if (totalUnits <= 0) {
      const err = new Error('INVALID_MARCH_UNITS: Cần cử ít nhất 1 binh sĩ / dân công áp tải Đoàn Thương.');
      err.code = 'INVALID_MARCH_UNITS';
      throw err;
    }

    const seasonId = safeOptionalString(body.seasonId, 64) || 'season_1';
    const nowMs = resolveNowMs(req);
    const nowIso = new Date(nowMs).toISOString();

    return runRealmTx(gate.nodeRole, activeEnv, async (tx) => {
      const [sRes, pRes, cRes] = await Promise.all([
        tx.query(`SELECT * FROM realm.seasons WHERE season_id = $1 LIMIT 1;`, [seasonId]),
        tx.query(`SELECT * FROM realm.players WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`, [seasonId, gate.auth.userId]),
        tx.query(`SELECT * FROM realm.citadels WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`, [seasonId, gate.auth.userId]),
      ]);
      const season = sRes?.rows?.[0];
      const player = pRes?.rows?.[0];
      const citadel = cRes?.rows?.[0];
      if (!player || !citadel) {
        const err = new Error('CITADEL_NOT_FOUND: Bạn cần đặt Thành Chính trước khi cử Đoàn Thương.');
        err.code = 'CITADEL_NOT_FOUND';
        throw err;
      }

      const inv = { ...(citadel.inventory_json || {}) };
      const ownedGood = Math.max(0, Math.floor(Number(inv[refinedItemId] || 0)));
      if (ownedGood < qty) {
        const err = new Error(`INSUFFICIENT_TRADE_GOODS: Kho chỉ có ${ownedGood}/${qty} ${good.name}.`);
        err.code = 'INSUFFICIENT_TRADE_GOODS';
        throw err;
      }

      const [aRes, mRes] = await Promise.all([
        tx.query(`SELECT unit_type, count FROM realm.army_units WHERE citadel_id = $1;`, [citadel.citadel_id]),
        tx.query(
          `SELECT units_json, cargo_json, carts_count FROM realm.marches
           WHERE season_id = $1 AND player_id = $2 AND status IN ('marching', 'returning', 'retreating', 'camping');`,
          [seasonId, player.player_id],
        ),
      ]);
      const owned = {};
      for (const r of (aRes?.rows || [])) owned[r.unit_type] = Math.max(0, Math.floor(Number(r.count || 0)));
      const { busyUnits, busyWagons, busyBoats } = computeBusyResourcesFromMarches(mRes?.rows || []);

      for (const u of unitList) {
        const free = Math.max(0, (owned[u.unitType] || 0) - (busyUnits[u.unitType] || 0));
        if (u.count > free) {
          const err = new Error(`INSUFFICIENT_FREE_UNITS: Chỉ còn ${free} ${UNIT_BY_ID[u.unitType]?.name || u.unitType} đang rảnh tại Thành.`);
          err.code = 'INSUFFICIENT_FREE_UNITS';
          throw err;
        }
      }

      const useLinhChu = Boolean(normalized.useLinhChu);
      const wagonsCount = useLinhChu ? 0 : Math.max(0, Math.min(3, Math.floor(Number(normalized.wagonsCount || 0))));
      if (useLinhChu) {
        const stageState = season?.starts_at ? getSeasonStageState(season.starts_at, nowMs) : { stage: 1 };
        const currentStage = Math.max(Number(season?.current_stage || 1), Number(stageState.stage || 1));
        if (currentStage < 2) {
          const err = new Error('STAGE_LOCKED: Linh Chu Đường Thủy mở khóa ở Stage 2.');
          err.code = 'STAGE_LOCKED';
          throw err;
        }
        const freeBoats = Math.max(0, Math.floor(Number(inv.boat || 0)) - busyBoats);
        if (freeBoats <= 0) {
          const err = new Error('INSUFFICIENT_FREE_UNITS: Không có Linh Chu đang rảnh tại bến.');
          err.code = 'INSUFFICIENT_FREE_UNITS';
          throw err;
        }
      } else if (wagonsCount > 0) {
        const freeWagons = Math.max(0, Math.floor(Number(inv.wagon || 0)) - busyWagons);
        if (wagonsCount > freeWagons) {
          const err = new Error(`INSUFFICIENT_FREE_UNITS: Chỉ còn ${freeWagons} Xe Thồ đang rảnh tại Thành.`);
          err.code = 'INSUFFICIENT_FREE_UNITS';
          throw err;
        }
      }

      const tradeCap = useLinhChu ? totalUnits * 5 : totalUnits + wagonsCount * 100;
      if (qty > tradeCap) {
        const err = new Error(`INSUFFICIENT_CARGO_CAPACITY: Hàng ${qty} tấn vượt tải trọng Đoàn Thương (${tradeCap} tấn). Hãy thêm lính hoặc Xe Thồ!`);
        err.code = 'INSUFFICIENT_CARGO_CAPACITY';
        throw err;
      }

      const gridSize = Number(season?.grid_size || 900);
      const scale = gridSize / 900;
      const biome = BIOMES_BY_ID[bId];
      const destQ = Math.round(Number(biome.cx || 450) * scale);
      const destR = Math.round(Number(biome.cy || 450) * scale);

      const pMeta = unwrapPlayerMeta(player.meta);
      const isAllied = Boolean(pMeta.alliances?.[String(bId)]?.allied);
      const demand = computeRegionalDemandMultiplier(bId, refinedItemId, {
        isAllied,
        hasMerchantPass: Boolean(pMeta.has_merchant_pass),
        tradeBonusPct: Number(pMeta.trade_bonus_pct || 0),
      });
      const expectedPureTl = Math.floor(demand.basePriceTl * demand.multiplier * qty);
      const combatEscortCount = unitList
        .filter((u) => u.unitType !== 'worker')
        .reduce((s, u) => s + u.count, 0);
      const minSafeEscort = Math.max(5, Math.ceil(qty / 5));
      const ambushRiskPct = combatEscortCount >= minSafeEscort
        ? 0
        : (combatEscortCount === 0 ? 45 : Math.max(15, Math.round(35 * (1 - combatEscortCount / minSafeEscort))));

      // Deduct refined goods upfront (loaded onto caravan) + departure food/water supplies
      inv[refinedItemId] = ownedGood - qty;
      const curFoodAvail = Math.max(0, Math.floor(Number(citadel.food_stock || 0)));
      const curWaterAvail = Math.max(0, Math.floor(Number(citadel.water_stock || 0)));
      const tradeFoodCap = totalUnits;
      const tradeWaterCap = Number((totalUnits * 0.1).toFixed(2));
      const carriedFoodTons = Number(Math.min(curFoodAvail, body.cargo?.foodTons != null ? Math.max(0, Math.min(tradeFoodCap, Number(body.cargo.foodTons))) : tradeFoodCap).toFixed(2));
      const carriedWaterTons = Number(Math.min(curWaterAvail, body.cargo?.waterTons != null ? Math.max(0, Math.min(tradeWaterCap, Number(body.cargo.waterTons))) : tradeWaterCap).toFixed(2));
      const nextFood = Math.max(0, curFoodAvail - Math.floor(carriedFoodTons));
      const nextWater = Math.max(0, curWaterAvail - Math.floor(carriedWaterTons));
      await tx.query(
        `UPDATE realm.citadels SET inventory_json = $1::jsonb, food_stock = $2, water_stock = $3, updated_at = $4::timestamptz WHERE citadel_id = $5;`,
        [JSON.stringify(inv), nextFood, nextWater, nowIso, citadel.citadel_id],
      );

      const marchId = `m_${seasonId}_${gate.auth.userId}_${nowMs}_${crypto.randomUUID().slice(0, 6)}`;
      const created = await services.createMarch(tx, gate.auth.userId, {
        seasonId,
        marchId,
        missionType: 'trade',
        path: [{ q: citadel.center_q, r: citadel.center_r }, { q: destQ, r: destR }],
        units: unitList,
        wagonsCount,
        useLinhChu,
        hasBridge: !useLinhChu,
        carriedFoodTons,
        carriedWaterTons,
        extraCargoMeta: {
          tradeOrder: {
            biomeId: bId,
            cityName: demand.cityName,
            refinedItemId: good.id,
            itemName: good.name,
            qty,
            unitPriceTl: demand.unitPriceTl,
            multiplier: demand.multiplier,
            expectedPureTl,
            combatEscortCount,
            minSafeEscort,
            ambushRiskPct,
          },
        },
      }, nowMs);

      const realEtaMinutes = Number(
        created?.totalMinutes
        ?? created?.etaMinutes
        ?? (created?.march?.eta_at && created?.march?.started_at
          ? Math.max(0.25, (Date.parse(created.march.eta_at) - Date.parse(created.march.started_at)) / 60_000)
          : Math.max(1, hexDistance(Number(citadel.center_q), Number(citadel.center_r), destQ, destR) * 3)),
      );
      const legSec = Math.max(15, Math.round(realEtaMinutes * 60));
      return {
        ok: true,
        march: created.march,
        expectedPureTl,
        ambushRiskPct,
        etaAt: created.march.eta_at,
        etaMinutes: Number(realEtaMinutes.toFixed(2)),
        roundTripMinutes: Number((realEtaMinutes * 2).toFixed(2)),
        paceMinPerHex: Number(created.paceMinPerHex || created.march?.pace_min_per_hex || 3),
        travelMinutes: Number(realEtaMinutes.toFixed(2)),
        message: `Đã cử Đoàn Thương (${totalUnits} quân) chở ${qty} ${good.name} tới ${demand.cityName} — đi ${formatShortDurationVi(legSec)}, về ${formatShortDurationVi(legSec)} nhận +${expectedPureTl.toLocaleString('vi-VN')} TL sạch!`,
      };
    });
  });

  registerAuthenticatedPost('/api/realm/trade/sell', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const idempotencyKey = resolveIdempotencyKey(req);
    const seasonId = safeOptionalString(body.seasonId, 64);
    const useMock = Boolean(deps.services?.executeTradeAtRegionalCity);
    return runRealmTx(
      gate.nodeRole,
      activeEnv,
      (tx) => services.executeTradeAtRegionalCity(
        tx,
        gate.auth.userId,
        body.biomeId,
        body.refinedItemId,
        body.qty,
        {
          idempotencyKey: idempotencyKey || undefined,
          ...(seasonId ? { seasonId } : {}),
          deductInventory: true,
          requireInventory: true,
        },
      ),
      useMock,
    );
  });

  registerAuthenticatedPost('/api/realm/trade/auto-rule', async (req, gate, activeEnv) => {
    const body = req.body || {};
    let cleanBiomeId = null;
    if (body.biomeId !== undefined && body.biomeId !== null) {
      const isValidType = typeof body.biomeId === 'number' || (typeof body.biomeId === 'string' && body.biomeId.trim() !== '');
      const parsed = isValidType ? Number(body.biomeId) : NaN;
      if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > 20) {
        const err = new Error('INVALID_BIOME_ID: biomeId must be an integer between 0 and 20');
        err.code = 'INVALID_BIOME_ID';
        throw err;
      }
      cleanBiomeId = parsed;
    }
    const listing = {
      biomeId: cleanBiomeId,
      minMult: body.minMult ?? body.min_mult,
      maxMult: body.maxMult ?? body.max_mult,
      basePriceTl: body.basePriceTl ?? body.base_price_tl ?? body.unit_price_tl,
    };
    const probeMult = body.offerPriceMult ?? body.offer_price_mult ?? listing.minMult ?? listing.maxMult ?? 1.4;
    const evaluation = services.evaluateAutoTradeRule(listing, probeMult);
    const useMock = Boolean(deps.services?.evaluateAutoTradeRule && !deps.pool);
    const nowMs = resolveNowMs(req);
    const nowIso = new Date(nowMs).toISOString();
    const savedRule = {
      biomeId: cleanBiomeId,
      minMult: listing.minMult ?? null,
      maxMult: listing.maxMult ?? null,
      updatedAt: nowIso,
    };
    await runRealmTx(
      gate.nodeRole,
      activeEnv,
      async (tx) => {
        if (typeof tx?.query !== 'function') return;
        const pRes = await tx.query(
          `SELECT player_id, meta FROM realm.players WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1 FOR UPDATE;`,
          [gate.auth.userId],
        );
        const pRow = pRes?.rows?.[0];
        if (!pRow) return;
        const nextMeta = unwrapPlayerMeta(pRow.meta);
        nextMeta.auto_trade_rule = savedRule;
        if (cleanBiomeId !== null) {
          const rules = { ...(nextMeta.auto_trade_rules || {}) };
          rules[String(cleanBiomeId)] = savedRule;
          nextMeta.auto_trade_rules = rules;
        }
        await tx.query(
          `UPDATE realm.players SET meta = $1::jsonb, updated_at = $2::timestamptz WHERE player_id = $3;`,
          [JSON.stringify(nextMeta), nowIso, pRow.player_id],
        );
      },
      useMock,
    );
    return {
      ok: true,
      userId: gate.auth.userId,
      rule: savedRule,
      autoTradeRule: savedRule,
      evaluation,
      message: `Đã lưu quy tắc Auto-Trade [${savedRule.minMult ?? '—'}× – ${savedRule.maxMult ?? '—'}×]!`,
    };
  });

  registerAuthenticatedPost('/api/realm/trade/gift', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const seasonId = safeOptionalString(body.seasonId, 64);
    const nowMs = resolveNowMs(req);
    const useMock = Boolean(deps.services?.giftTradeCity);
    return runRealmTx(
      gate.nodeRole,
      activeEnv,
      (tx) => services.giftTradeCity(tx, gate.auth.userId, body.biomeId, {
        ...(seasonId ? { seasonId } : {}),
        nowMs,
      }),
      useMock,
    );
  });

  registerAuthenticatedPost('/api/realm/trade/alliance', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const allowlistedOpts = buildAllowlistedAllianceOpts(body);
    const useMock = Boolean(deps.services?.signTradeCityAllianceOrContract);
    return runRealmTx(
      gate.nodeRole,
      activeEnv,
      (tx) => services.signTradeCityAllianceOrContract(
        tx,
        gate.auth.userId,
        body.biomeId,
        body.contractType,
        {
          ...allowlistedOpts,
          ...(sandboxMode ? { nowMs: resolveNowMs(req) } : {}),
        },
      ),
      useMock,
    );
  });

  registerAuthenticatedPost('/api/realm/labyrinth/raid', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const seasonId = safeOptionalString(body.seasonId, 64);
    const presetId = safeOptionalString(body.presetId, 64);
    const safeLoadout = {
      ...(presetId ? { presetId } : {}),
      ...(Array.isArray(body.petIds) ? { petIds: body.petIds.slice(0, 10) } : {}),
      ...(Array.isArray(body.heroIds) ? { heroIds: body.heroIds.slice(0, 10) } : {}),
    };
    const safeOpts = {
      ...(seasonId ? { seasonId } : {}),
      ...(presetId ? { presetId } : {}),
    };
    const useMock = Boolean(deps.services?.raidTempestLabyrinth);
    return runRealmTx(
      gate.nodeRole,
      activeEnv,
      (tx) => services.raidTempestLabyrinth(tx, gate.auth.userId, safeLoadout, resolveNowMs(req), safeOpts),
      useMock,
    );
  });

  registerAuthenticatedPost('/api/realm/labyrinth/gate-town', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const op = String(body.action || body.mode || 'configure').trim().toLowerCase();
    const isSettle = op === 'settle';
    const seasonId = safeOptionalString(body.seasonId, 64);
    const presetId = safeOptionalString(body.presetId, 64);
    const serverNowMs = resolveNowMs(req);
    const useMock = isSettle
      ? Boolean(deps.services?.settleGateTownRevenue)
      : Boolean(deps.services?.configureGateTownBoss);
    return runRealmTx(
      gate.nodeRole,
      activeEnv,
      (tx) => (isSettle
        ? services.settleGateTownRevenue(tx, gate.auth.userId, serverNowMs, {
            ...(seasonId ? { seasonId } : {}),
          })
        : services.configureGateTownBoss(tx, gate.auth.userId, body.petId, body.entranceFeeTl, {
            ...(seasonId ? { seasonId } : {}),
            ...(presetId ? { presetId } : {}),
            ...(deps.publicDbAdapter ? { publicDbAdapter: deps.publicDbAdapter } : {}),
            ...(sandboxMode || typeof deps.getNowMs === 'function' ? { nowMs: serverNowMs } : {}),
            ...(sandboxMode ? { checkPublicExplorer: false, skipExplorerCheck: true } : {}),
          })),
      useMock,
    );
  });

  registerAuthenticatedPost('/api/realm/bridge/convert', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const idempotencyKey = resolveIdempotencyKey(req);
    const tlAmount = body.tlAmount ?? body.rawTlAmount;
    const seasonId = safeOptionalString(body.seasonId, 64);
    const hasCustomService = Boolean(deps.services?.bridgeTriLinhToLinhThach);
    const pool = deps.pool || (!hasCustomService ? getPoolFn(gate.nodeRole, { env: activeEnv }) : null);
    return services.bridgeTriLinhToLinhThach(gate.auth.userId, tlAmount, idempotencyKey, {
      ...(pool ? { pool } : {}),
      ...(body.usePvpLoot !== undefined ? { usePvpLoot: body.usePvpLoot } : {}),
      ...(body.source !== undefined ? { source: body.source } : {}),
      ...(seasonId ? { seasonId } : {}),
      ...(sandboxMode ? { nowMs: resolveNowMs(req) } : {}),
      ...(deps.bridgeExtraOpts || {}),
    });
  });

  registerAuthenticatedPost('/api/realm/bridge/deposit', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const idempotencyKey = resolveIdempotencyKey(req);
    const ltAmount = body.ltAmount ?? body.rawLtAmount;
    const seasonId = safeOptionalString(body.seasonId, 64);
    const hasCustomService = Boolean(deps.services?.depositLinhThachToTriLinh);
    const pool = deps.pool || (!hasCustomService ? getPoolFn(gate.nodeRole, { env: activeEnv }) : null);
    return services.depositLinhThachToTriLinh(gate.auth.userId, ltAmount, idempotencyKey, {
      ...(pool ? { pool } : {}),
      ...(seasonId ? { seasonId } : {}),
      ...(sandboxMode ? { nowMs: resolveNowMs(req) } : {}),
      ...(deps.bridgeExtraOpts || {}),
    });
  });

  registerAuthenticatedPost('/api/realm/shop/buy', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const idempotencyKey = resolveIdempotencyKey(req);
    const seasonId = safeOptionalString(body.seasonId, 64);
    const hasCustomService = Boolean(deps.services?.purchaseWebShopItem);
    const pool = deps.pool || (!hasCustomService ? getPoolFn(gate.nodeRole, { env: activeEnv }) : null);
    return services.purchaseWebShopItem(gate.auth.userId, body.itemId, idempotencyKey, {
      ...(pool ? { pool } : {}),
      qty: body.qty ?? 1,
      ...(seasonId ? { seasonId } : {}),
      ...(body.preferPureTlFirst !== undefined ? { preferPureTlFirst: Boolean(body.preferPureTlFirst) } : {}),
      ...(sandboxMode ? { nowMs: resolveNowMs(req) } : {}),
      ...(deps.bridgeExtraOpts || {}),
    });
  });

  // Discord `/chinhdo` Hub Endpoint (supports GET /:userId + POST body + `?bg=1` BotGhost envelope)
  async function handleDiscordHubRequest(req, res) {
    try {
      const activeEnv = getActiveEnv();
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');

      const runtimeCheck = validateRealmNodeRuntime(activeEnv, { renderStatus: 503 });
      if (!runtimeCheck.ok) {
        return res.status(runtimeCheck.status).json(
          withBotGhostEnvelope(req, runtimeCheck.body, {
            fallbackTitle: 'Vạn Giới Chinh Đồ Đang Bảo Trì',
            fallbackDesc: runtimeCheck.body?.message || 'Cổng Vạn Giới Chinh Đồ chỉ vận hành trên cụm LEGACY <-> TUF.',
            color: '#f59e0b',
          }),
        );
      }

      if (!verifyOptionalBackendApiKey(req, activeEnv)) {
        return res.status(401).json(
          withBotGhostEnvelope(req, {
            ok: false,
            success: false,
            error: 'UNAUTHORIZED',
            message: 'Thiếu hoặc sai khóa xác thực x-api-key.',
          }, {
            fallbackTitle: 'Lỗi Xác Thực Cổng Vạn Giới',
            fallbackDesc: 'Thiếu hoặc sai khóa xác thực nội bộ khi kết nối /chinhdo.',
            color: '#ef4444',
          }),
        );
      }

      const userId = String(req.params?.userId || req.body?.userId || req.body?.user_id || req.query?.userId || '').trim();
      if (!/^\d{17,20}$/.test(userId)) {
        return res.status(400).json(
          withBotGhostEnvelope(req, {
            ok: false,
            success: false,
            error: 'INVALID_USER_ID',
            message: 'Discord User ID phải là chuỗi số 17–20 chữ số.',
          }, {
            fallbackTitle: 'Không Xác Định Được Tài Khoản Discord',
            fallbackDesc: 'Discord User ID không hợp lệ để mở Cổng Vạn Giới Chinh Đồ.',
            color: '#ef4444',
          }),
        );
      }

      const isBotGhost = isBotGhostQuery(req);
      const checkGateFn = typeof deps.checkUpdateGate === 'function'
        ? deps.checkUpdateGate
        : (!deps.getRealmDiscordHubEmbed && deps.skipUpdateGate !== true ? checkUpdateGate : null);
      if (isBotGhost && deps.skipUpdateGate !== true && checkGateFn) {
        const ackGate = await checkGateFn(userId);
        if (ackGate?.blocked) {
          const p = ackGate.payload || {};
          return res.status(200).json({
            ok: true,
            success: true,
            needs_update_ack: 'true',
            update_title: p.update_title || p.title || '',
            update_description: p.update_description || p.description || '',
            portalUrl: REALM_PORTAL_URL,
            userId,
          });
        }
      }

      const pool = deps.pool || (!deps.getRealmDiscordHubEmbed ? getPoolFn(runtimeCheck.nodeRole, { env: activeEnv }) : null);
      const hubFn = deps.getRealmDiscordHubEmbed || getRealmDiscordHubEmbed;
      const hub = await hubFn(userId, { pool, nodeRole: runtimeCheck.nodeRole, env: activeEnv });
      const embed = hub?.embed || {};

      return res.status(200).json({
        ok: true,
        success: true,
        needs_update_ack: 'false',
        userId,
        portalUrl: hub?.portalUrl || REALM_PORTAL_URL,
        title: embed.title || 'Vạn Giới Chinh Đồ',
        description: embed.description || '',
        color: embed.color || '#0ea5e9',
        footer: embed.footer || '',
        summary: hub?.summary || null,
        embed,
      });
    } catch (err) {
      const mapped = mapRealmErrorToHttp(err);
      if (mapped.status >= 500) {
        console.error('[RealmGateway] /api/realm/discord/hub error:', err);
      }
      return res.status(mapped.status).json(
        withBotGhostEnvelope(req, {
          ok: false,
          success: false,
          error: mapped.error,
          message: mapped.message,
        }, {
          fallbackTitle: 'Vạn Giới Chinh Đồ Tạm Bận',
          fallbackDesc: mapped.message || 'Không thể tải dữ liệu Cổng Vạn Giới lúc này.',
          color: '#ef4444',
        }),
      );
    }
  }

  app.get('/api/realm/discord/hub/:userId', handleDiscordHubRequest);
  app.post('/api/realm/discord/hub', handleDiscordHubRequest);

  // BotGhost 2m Radar & Permadeath DM Poller
  app.post('/api/realm/discord/dm-poll', (req, res, next) => {
    const activeEnv = getActiveEnv();
    return requireSyncKeyMiddleware(verifySyncTokenFn, activeEnv)(req, res, next);
  }, async (req, res) => {
    try {
      const activeEnv = getActiveEnv();
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');

      const runtimeCheck = validateRealmNodeRuntime(activeEnv, { renderStatus: 503 });
      if (!runtimeCheck.ok) {
        return res.status(runtimeCheck.status).json(
          withBotGhostEnvelope(req, runtimeCheck.body, {
            fallbackTitle: 'Vạn Giới Radar DM Tạm Bảo Trì',
            color: '#f59e0b',
          }),
        );
      }

      const limit = req.body?.limit ?? req.query?.limit ?? 10;
      const pool = deps.pool || (!deps.drainRealmDmOutboxBatch ? getPoolFn(runtimeCheck.nodeRole, { env: activeEnv }) : null);
      const drainFn = deps.drainRealmDmOutboxBatch || drainRealmDmOutboxBatch;
      const batch = await drainFn({ limit, pool, nodeRole: runtimeCheck.nodeRole, env: activeEnv });
      const deliveries = Array.isArray(batch?.deliveries) ? batch.deliveries : [];
      const rawFirst = batch?.first_delivery || deliveries[0] || null;
      const first_delivery = rawFirst
        ? {
            id: String(rawFirst.id || rawFirst.outboxId || ''),
            user_id: String(rawFirst.user_id || rawFirst.userId || ''),
            kind: String(rawFirst.kind || 'RADAR_SIEGE_WARNING'),
            title: String(rawFirst.title || rawFirst.embed?.title || ''),
            description: String(rawFirst.description || rawFirst.embed?.description || ''),
            footer: String(rawFirst.footer || rawFirst.embed?.footer || ''),
            color: String(rawFirst.color || rawFirst.embed?.color || '#ef4444'),
          }
        : null;
      return res.status(200).json({
        ok: true,
        success: true,
        ...batch,
        deliveries,
        count: deliveries.length,
        deliveries_count: deliveries.length,
        first_delivery,
      });
    } catch (err) {
      const mapped = mapRealmErrorToHttp(err);
      if (mapped.status >= 500) {
        console.error('[RealmGateway] /api/realm/discord/dm-poll error:', err);
      }
      return res.status(mapped.status).json(
        withBotGhostEnvelope(req, {
          ok: false,
          success: false,
          error: mapped.error,
          message: mapped.message,
        }, {
          fallbackTitle: 'Lỗi Quét Cảnh Báo DM Vạn Giới',
          color: '#ef4444',
        }),
      );
    }
  });

  app.post('/api/admin/migrate-realm-db', async (req, res) => {
    const activeEnv = getActiveEnv();
    const xSyncKey = req.headers['x-sync-key'] || '';
    const xApiKey = req.headers['x-api-key'] || '';
    if (!verifySyncTokenFn(xSyncKey, activeEnv) && !verifySyncTokenFn(xApiKey, activeEnv)) {
      return res.status(403).json({
        ok: false,
        success: false,
        error: 'FORBIDDEN',
        message: 'Thiếu hoặc sai khóa đồng bộ x-sync-key.',
      });
    }

    if (isRenderRuntime(activeEnv)) {
      return res.status(400).json({ ok: false, error: 'UNSUPPORTED_ON_RENDER' });
    }

    const requestedTarget = req.body?.target;
    if (requestedTarget !== undefined && requestedTarget !== null && String(requestedTarget).trim() !== '') {
      try {
        assertNeverSupaTarget(requestedTarget);
      } catch (err) {
        return res.status(400).json({
          ok: false,
          error: 'SUPA_FORBIDDEN_FOR_REALM',
          message: err?.message || String(err),
        });
      }
      if (String(requestedTarget).trim().toLowerCase() === 'render') {
        return res.status(400).json({ ok: false, error: 'UNSUPPORTED_ON_RENDER' });
      }
    }

    const nodeRole = String(activeEnv?.NODE_ROLE || '').trim().toLowerCase();
    if (/supa/i.test(nodeRole)) {
      return res.status(400).json({ ok: false, error: 'SUPA_FORBIDDEN_FOR_REALM', nodeRole });
    }
    if (nodeRole !== 'legacy' && nodeRole !== 'tuf') {
      return res.status(400).json({ ok: false, error: 'INVALID_NODE_ROLE', nodeRole });
    }
    if (
      requestedTarget !== undefined
      && requestedTarget !== null
      && String(requestedTarget).trim() !== ''
      && String(requestedTarget).trim().toLowerCase() !== nodeRole
    ) {
      return res.status(400).json({
        ok: false,
        error: 'INVALID_MIGRATION_TARGET',
        target: requestedTarget,
        nodeRole,
      });
    }

    try {
      const args = ['--target', nodeRole, '--apply'];
      let out;
      let outV30 = null;
      if (typeof deps.runMigrationScript === 'function') {
        out = await deps.runMigrationScript({
          script: 'migrate_v2_8_realm_schema.mjs',
          args,
          nodeRole,
          projectRoot,
        });
        outV30 = await deps.runMigrationScript({
          script: 'migrate_v3_0_outposts_schema.mjs',
          args,
          nodeRole,
          projectRoot,
        });
      } else {
        const scriptPath = path.join(projectRoot, 'scripts', 'migrate_v2_8_realm_schema.mjs');
        out = await execFileAsync(process.execPath, [scriptPath, ...args], {
          cwd: projectRoot,
          timeout: 90_000,
          windowsHide: true,
        });
        const v30Path = path.join(projectRoot, 'scripts', 'migrate_v3_0_outposts_schema.mjs');
        outV30 = await execFileAsync(process.execPath, [v30Path, ...args], {
          cwd: projectRoot,
          timeout: 90_000,
          windowsHide: true,
        });
      }
      return res.status(200).json({
        ok: true,
        success: true,
        nodeRole,
        supaExcluded: true,
        migrateRealm: String(out?.stdout || '').trim(),
        migrateOutpostsV30: String(outV30?.stdout || '').trim(),
      });
    } catch (err) {
      console.error('[RealmGateway] /api/admin/migrate-realm-db error:', err);
      return res.status(500).json({
        ok: false,
        success: false,
        error: 'REALM_MIGRATION_FAILED',
        message: err?.message || String(err),
        stderr: String(err?.stderr || '').slice(-1000),
      });
    }
  });

  app.post('/api/realm/sync/deltas', (req, res, next) => {
    const activeEnv = getActiveEnv();
    return requireSyncKeyMiddleware(verifySyncTokenFn, activeEnv)(req, res, next);
  }, async (req, res) => {
    const activeEnv = getActiveEnv();
    const runtimeCheck = validateRealmNodeRuntime(activeEnv, { renderStatus: 400 });
    if (!runtimeCheck.ok) {
      return res.status(runtimeCheck.status).json(runtimeCheck.body);
    }
    try {
      validateLanSyncRequestTargets(req);
    } catch (err) {
      return sendSyncTargetError(res, err);
    }

    const deltas = req.body?.deltas;
    if (!Array.isArray(deltas)) {
      return res.status(400).json({ ok: false, error: 'INVALID_DELTAS' });
    }

    const originNode = String(
      req.body?.originNode || req.headers['x-realm-origin-node'] || 'peer',
    ).trim().toLowerCase() || 'peer';
    const nodeRole = runtimeCheck.nodeRole;

    const latestSeqRaw = req.body?.latestSeq;
    let latestSeq = null;
    if (latestSeqRaw !== undefined && latestSeqRaw !== null && latestSeqRaw !== '') {
      const parsedSeq = Number(latestSeqRaw);
      if (typeof latestSeqRaw === 'boolean' || !Number.isInteger(parsedSeq) || parsedSeq <= 0) {
        return res.status(400).json({ ok: false, error: 'INVALID_LATEST_SEQ' });
      }
      latestSeq = parsedSeq;
    }

    try {
      const pool = deps.pool || getPoolFn(nodeRole, { env: activeEnv });
      await withRealmTransaction(async (tx) => {
        if (deltas.length > 0) {
          await tx.query(
            'SELECT realm.rpc_realm_sync_apply($1::jsonb, false, $2::text) AS result;',
            [JSON.stringify(deltas), originNode],
          );
        }
        if (latestSeq !== null) {
          await tx.query(
            `INSERT INTO realm.realm_sync_state (id, node_name, last_applied_seq, last_synced_at)
             VALUES ('default', $1, $2::bigint, now())
             ON CONFLICT (id) DO UPDATE SET
               last_applied_seq = GREATEST(realm.realm_sync_state.last_applied_seq, EXCLUDED.last_applied_seq),
               last_synced_at = now();`,
            [nodeRole, latestSeq],
          );
        }
      }, { pool });

      return res.status(200).json({
        ok: true,
        applied: deltas.length,
        originNode,
        ...(latestSeq !== null ? { latestSeq } : {}),
      });
    } catch (err) {
      console.error('[RealmGateway] /api/realm/sync/deltas error:', err);
      return res.status(500).json({ ok: false, error: 'REALM_SYNC_DELTAS_FAILED', message: err?.message || String(err) });
    }
  });

  app.post('/api/realm/sync/pull', (req, res, next) => {
    const activeEnv = getActiveEnv();
    return requireSyncKeyMiddleware(verifySyncTokenFn, activeEnv)(req, res, next);
  }, async (req, res) => {
    const activeEnv = getActiveEnv();
    const runtimeCheck = validateRealmNodeRuntime(activeEnv, { renderStatus: 400 });
    if (!runtimeCheck.ok) {
      return res.status(runtimeCheck.status).json(runtimeCheck.body);
    }
    try {
      validateLanSyncRequestTargets(req);
    } catch (err) {
      return sendSyncTargetError(res, err);
    }

    const afterSeq = Math.max(0, Math.floor(Number(req.body?.afterSeq ?? req.body?.after_seq ?? 0) || 0));
    const limit = Math.max(1, Math.min(5000, Math.floor(Number(req.body?.limit ?? 500) || 500)));
    const nodeRole = runtimeCheck.nodeRole;

    try {
      const pool = deps.pool || getPoolFn(nodeRole, { env: activeEnv });
      const pullRes = await pool.query(
        'SELECT realm.rpc_realm_sync_pull($1::bigint, $2::integer) AS result;',
        [afterSeq, limit],
      );
      const payload = pullRes?.rows?.[0]?.result || pullRes?.rows?.[0] || {
        mode: 'deltas',
        minAvailableSeq: 0,
        latestSeq: 0,
        maxSeq: afterSeq,
        hasMore: false,
        deltas: [],
      };
      return res.status(200).json({ ok: true, ...payload });
    } catch (err) {
      console.error('[RealmGateway] /api/realm/sync/pull error:', err);
      return res.status(500).json({ ok: false, error: 'REALM_SYNC_PULL_FAILED', message: err?.message || String(err) });
    }
  });

  app.get('/api/realm/sync/snapshot', (req, res, next) => {
    const activeEnv = getActiveEnv();
    return requireSyncKeyMiddleware(verifySyncTokenFn, activeEnv)(req, res, next);
  }, async (req, res) => {
    const activeEnv = getActiveEnv();
    const runtimeCheck = validateRealmNodeRuntime(activeEnv, { renderStatus: 400 });
    if (!runtimeCheck.ok) {
      return res.status(runtimeCheck.status).json(runtimeCheck.body);
    }
    try {
      validateLanSyncRequestTargets(req);
    } catch (err) {
      return sendSyncTargetError(res, err);
    }

    const nodeRole = runtimeCheck.nodeRole;

    try {
      const pool = deps.pool || getPoolFn(nodeRole, { env: activeEnv });
      const result = await withRealmTransaction(async (tx) => {
        await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;');
        const seqRes = await tx.query(
          `SELECT COALESCE(
             (SELECT MAX(seq) FROM realm.realm_sync_log),
             (SELECT CASE WHEN is_called THEN last_value ELSE 0 END FROM realm.realm_sync_log_seq_seq),
             0
           )::bigint AS latest_seq;`,
        );
        const latestSeq = Math.max(0, Number(seqRes?.rows?.[0]?.latest_seq || 0));
        const snapshot = {};
        const isTxClient = Boolean(tx && typeof tx.connect !== 'function' && typeof tx.release === 'function');
        for (const tableName of REALM_SYNC_TABLE_NAMES) {
          const isOptionalV30 = tableName === 'outposts' || tableName === 'outpost_tiles';
          if (isOptionalV30 && isTxClient) {
            const sp = `sp_snap_${tableName}`;
            try {
              await tx.query(`SAVEPOINT ${sp};`);
              const tableRes = await tx.query(`SELECT * FROM realm."${tableName}";`);
              await tx.query(`RELEASE SAVEPOINT ${sp};`);
              snapshot[tableName] = Array.isArray(tableRes?.rows) ? tableRes.rows : [];
            } catch {
              await tx.query(`ROLLBACK TO SAVEPOINT ${sp};`).catch(() => {});
              await tx.query(`RELEASE SAVEPOINT ${sp};`).catch(() => {});
              snapshot[tableName] = [];
            }
          } else {
            const tableRes = await tx.query(`SELECT * FROM realm."${tableName}";`);
            snapshot[tableName] = Array.isArray(tableRes?.rows) ? tableRes.rows : [];
          }
        }
        return { latestSeq, snapshot };
      }, { pool });

      return res.status(200).json({
        ok: true,
        mode: 'snapshot',
        ...result,
      });
    } catch (err) {
      console.error('[RealmGateway] /api/realm/sync/snapshot error:', err);
      return res.status(500).json({ ok: false, error: 'REALM_SYNC_SNAPSHOT_FAILED', message: err?.message || String(err) });
    }
  });
}
