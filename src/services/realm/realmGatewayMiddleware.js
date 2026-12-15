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
  getSeasonStageState,
} from './realmCitadelService.js';
import { getSeasonAndDaylightState } from './realmLogisticsEngine.js';
import { createMarch, settleArrivedOrBlockedMarches } from './realmMarchService.js';
import {
  computeRegionalDemandMultiplier,
  executeTradeAtRegionalCity,
  evaluateAutoTradeRule,
  signTradeCityAllianceOrContract,
} from './realmTradeService.js';
import {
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
  RAW_RESOURCE_BY_ID,
  REFINED_GOOD_BY_ID,
  UNIT_BY_ID,
} from '../../data/v28RealmCatalog.js';
import { getTile, hexDistance } from './realmWorldEngine.js';
import {
  REALM_PORTAL_URL,
  getRealmDiscordHubEmbed,
  drainRealmDmOutboxBatch,
} from './realmDiscordHubService.js';
import { REALM_SYNC_TABLES } from '../../../scripts/migrate_v2_8_realm_schema.mjs';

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
]);

const REALM_STATUS_409_CODES = new Set([
  'TOO_CLOSE_TO_CITADEL',
  'PLAYER_ALREADY_HAS_CITADEL',
  'CITADEL_CONCURRENT_UPGRADE_CONFLICT',
  'FACILITY_SLOT_OCCUPIED',
  'EXPLORER_PET_BUSY',
  'PET_BUSY_IN_EXPLORER',
  'PET_ALREADY_DEPLOYED',
  'IDEMPOTENCY_KEY_CONFLICT',
  'SERIALIZATION_FAILURE',
]);

const REALM_STATUS_400_PREFIXES = [
  'INVALID_',
  'MISSING_',
  'UNKNOWN_',
  'INSUFFICIENT_',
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
    const uMap = extractUnitsMapFromMarch(m);
    for (const [ut, cnt] of Object.entries(uMap)) {
      busyUnits[ut] = (busyUnits[ut] || 0) + cnt;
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

function mapRealmErrorToHttp(err) {
  if (Number.isInteger(err?.status) && err.status >= 400 && err.status < 600) {
    return {
      status: err.status,
      error: err.code || 'REALM_ACTION_FAILED',
      message: err.message || 'Thao tác Vạn Giới thất bại.',
    };
  }
  const code = String(err?.code || '').trim();
  const msg = String(err?.message || 'Thao tác Vạn Giới thất bại.');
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
  if (/MISSING_REALM_PG_URL|ECONNREFUSED|ETIMEDOUT/i.test(msg)) {
    return { status: 503, error: 'REALM_DB_UNAVAILABLE', message: 'Không thể kết nối cơ sở dữ liệu Vạn Giới lúc này.' };
  }
  return { status: 500, error: 'REALM_INTERNAL_ERROR', message: msg };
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
    units = body.units
      .filter((u) => u && typeof u === 'object')
      .map((u) => ({
        unitType: String(u.unitType ?? u.unit_type ?? u.type ?? '').trim(),
        count: Math.floor(Number(u.count ?? u.qty ?? 0) || 0),
      }))
      .filter((u) => u.unitType && u.count > 0);
  } else if (body.units && typeof body.units === 'object') {
    units = Object.entries(body.units)
      .map(([unitType, count]) => ({ unitType, count: Math.floor(Number(count) || 0) }))
      .filter((u) => u.count > 0);
  }

  const out = {
    ...(pathSteps !== undefined ? { path: pathSteps } : {}),
    ...(units !== undefined ? { units } : {}),
    useLinhChu: Boolean(body.useLinhChu ?? body.isRiverBoat),
    isRiverBoat: Boolean(body.isRiverBoat ?? body.useLinhChu),
    wagonsCount: body.wagonsCount ?? body.cartsCount ?? 0,
  };

  const marchType = safeOptionalString(body.marchType, 64);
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

async function fetchDefaultRealmState(auth, nodeRole, pool) {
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
  const nowMs = Date.now();
  const dateKey = getVnDateKeyFromMs(nowMs);
  const weekKey = getVnMondayWeekKey(nowMs);
  const weekStartIso = new Date(Date.parse(`${weekKey}T00:00:00+07:00`)).toISOString();

  let economy;
  if (player) {
    const pMeta = (player.meta && typeof player.meta === 'object') ? player.meta : {};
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
  const stageState = season?.starts_at
    ? getSeasonStageState(season.starts_at, nowMs)
    : { stage: 1 };
  const currentStage = Math.max(
    1,
    Math.min(4, Math.max(Number(season?.current_stage || 1), Number(stageState?.stage || 1))),
  );
  const worldClock = {
    timeOfDay: seasonState.isNight ? 'night' : 'day',
    isNight: Boolean(seasonState.isNight),
    season: seasonState.season,
    hourUtc7: seasonState.hourUtc7,
    dayInSeason: Math.max(1, Number(seasonState.dayInSeason || 0) + 1),
    serverNowMs: nowMs,
  };

  const shieldUntilMs = player?.newbie_shield_until ? Date.parse(player.newbie_shield_until) : 0;
  const newbieShieldRemainingMs = Number.isFinite(shieldUntilMs) && shieldUntilMs > nowMs
    ? shieldUntilMs - nowMs
    : 0;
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
  let marches = [];
  let activeMarchRows = [];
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
    let [othersRes, facRes, marchRes, armyRes] = await Promise.all([
      safeQuery(
        `SELECT c.citadel_id, c.user_id, c.name, c.center_q, c.center_r, c.level,
                c.def_power, c.hp, c.max_hp, c.stability, c.biome_id,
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
      player?.player_id
        ? safeQuery(
            `SELECT march_id, mission_type, from_q, from_r, to_q, to_r, cur_q, cur_r,
                    status, units_json, cargo_json, carts_count, pace_min_per_hex, started_at, eta_at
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
    ]);

    const curRecruitQ = Array.isArray(citadel?.buildings_json?.recruit_queue)
      ? citadel.buildings_json.recruit_queue
      : [];
    const curRefineQ = Array.isArray(citadel?.buildings_json?.refine_queue)
      ? citadel.buildings_json.refine_queue
      : [];
    const rawActiveMarches = marchRes?.rows || [];
    const hasMaturedRecruit = curRecruitQ.some((j) => j?.readyAt && Date.parse(j.readyAt) <= nowMs);
    const hasMaturedRefine = curRefineQ.some((j) => j?.readyAt && Date.parse(j.readyAt) <= nowMs);
    const hasOverdueMarch = rawActiveMarches.some((m) => m?.eta_at && Date.parse(m.eta_at) <= nowMs);

    if ((hasMaturedRecruit || hasMaturedRefine || hasOverdueMarch) && player?.player_id && citadel?.citadel_id && typeof pool?.connect === 'function') {
      const nowIso = new Date(nowMs).toISOString();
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
          const pMeta = (txPlayer.meta && typeof txPlayer.meta === 'object') ? { ...txPlayer.meta } : {};
          let playerDirty = false;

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

          // 3. Settle overdue marches (harvest, trade caravan, returning, normal)
          const dueRes = await tx.query(
            `SELECT * FROM realm.marches
             WHERE season_id = $1 AND player_id = $2
               AND status IN ('marching', 'returning', 'retreating', 'camping')
               AND eta_at <= $3::timestamptz
             FOR UPDATE;`,
            [season.season_id, txPlayer.player_id, nowIso],
          );

          const creditTradeReturnToPlayer = async (tradeRet, marchIdForLedger) => {
            const earned = Math.max(0, Math.floor(Number(tradeRet?.earnedPureTl || 0)));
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
                  JSON.stringify(tradeRet),
                  nowIso,
                ],
              );
            }
            const ambushTxt = tradeRet?.ambushed ? ` (bị sơn tặc cướp mất ${tradeRet.lostQty} hàng do thiếu hộ tống!)` : '';
            recentEvents.push(
              `Đoàn Thương từ ${tradeRet?.cityName || 'Thành Thương'} đã về Thành: +${earned.toLocaleString('vi-VN')} Tri Linh sạch${ambushTxt}!`,
            );
          };

          for (const m of (dueRes?.rows || [])) {
            const cargo = (m.cargo_json && typeof m.cargo_json === 'object') ? { ...m.cargo_json } : {};
            const startedMs = m.started_at ? Date.parse(m.started_at) : nowMs;
            const arriveMs = m.eta_at ? Date.parse(m.eta_at) : nowMs;
            const arriveIso = new Date(arriveMs).toISOString();
            const legMs = Math.max(15_000, Number(cargo.roundTripLegMs || (arriveMs - startedMs) || 60_000));

            if (m.mission_type === 'harvest' && m.status === 'marching' && cargo.harvestTarget) {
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
              foodStockVal = Math.max(0, foodStockVal - fCost);
              waterStockVal = Math.max(0, waterStockVal - wCost);
              citadelDirty = true;

              const harvestedCargo = { rawId: ht.rawId, rawName: ht.rawName || ht.rawId, qty: qtyGain };
              const returnEtaMs = arriveMs + legMs;
              if (nowMs >= returnEtaMs) {
                inv[ht.rawId] = Math.max(0, Math.floor(Number(inv[ht.rawId] || 0))) + qtyGain;
                if (FOOD_RAW_IDS.has(ht.rawId)) foodStockVal += Math.floor(qtyGain * 0.5);
                await tx.query(
                  `UPDATE realm.marches
                   SET status = 'arrived', cur_q = $1, cur_r = $2, cargo_json = $3::jsonb, updated_at = $4::timestamptz
                   WHERE march_id = $5;`,
                  [txCitadel.center_q, txCitadel.center_r, JSON.stringify({ ...cargo, harvestedCargo }), nowIso, m.march_id],
                );
                recentEvents.push(`Đoàn Dân Công đã mang +${qtyGain} ${harvestedCargo.rawName} về Kho Thành!`);
              } else {
                const nextCargo = {
                  ...cargo,
                  harvestedCargo,
                  resolvedPath: [{ q: ht.q, r: ht.r }, { q: txCitadel.center_q, r: txCitadel.center_r }],
                };
                await tx.query(
                  `UPDATE realm.marches
                   SET status = 'returning', from_q = $1, from_r = $2, to_q = $3, to_r = $4, cur_q = $1, cur_r = $2,
                       started_at = $5::timestamptz, eta_at = $6::timestamptz, cargo_json = $7::jsonb, updated_at = $8::timestamptz
                   WHERE march_id = $9;`,
                  [ht.q, ht.r, txCitadel.center_q, txCitadel.center_r, arriveIso, new Date(returnEtaMs).toISOString(), JSON.stringify(nextCargo), nowIso, m.march_id],
                );
                recentEvents.push(`Dân Công đã khai thác +${qtyGain} ${harvestedCargo.rawName} tại (${ht.q}, ${ht.r}) và đang gùi về Thành!`);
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
              const earnedPureTl = soldQty > 0 ? Math.floor(demand.basePriceTl * demand.multiplier * soldQty) : 0;
              const tradeReturn = {
                biomeId: to.biomeId,
                cityName: demand.cityName,
                refinedItemId: to.refinedItemId,
                itemName: demand.itemName,
                soldQty,
                lostQty: ambush.lostQty,
                ambushed: ambush.ambushed,
                earnedPureTl,
              };
              const returnEtaMs = arriveMs + legMs;
              if (nowMs >= returnEtaMs) {
                await creditTradeReturnToPlayer(tradeReturn, m.march_id);
                await tx.query(
                  `UPDATE realm.marches
                   SET status = 'arrived', cur_q = $1, cur_r = $2, cargo_json = $3::jsonb, updated_at = $4::timestamptz
                   WHERE march_id = $5;`,
                  [txCitadel.center_q, txCitadel.center_r, JSON.stringify({ ...cargo, tradeReturn }), nowIso, m.march_id],
                );
              } else {
                const nextCargo = {
                  ...cargo,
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
                const ambNote = ambush.ambushed ? ` (sơn tặc cướp ${ambush.lostQty} hàng!)` : '';
                recentEvents.push(`Đoàn Thương đã bán ${soldQty} ${demand.itemName} tại ${demand.cityName} (+${earnedPureTl.toLocaleString('vi-VN')} TL)${ambNote} và đang áp tải tiền về Thành!`);
              }
            } else if (m.status === 'returning') {
              if (cargo.harvestedCargo && Number(cargo.harvestedCargo.qty || 0) > 0) {
                const hc = cargo.harvestedCargo;
                const qAdd = Math.max(0, Math.floor(Number(hc.qty || 0)));
                inv[hc.rawId] = Math.max(0, Math.floor(Number(inv[hc.rawId] || 0))) + qAdd;
                if (FOOD_RAW_IDS.has(hc.rawId)) foodStockVal += Math.floor(qAdd * 0.5);
                citadelDirty = true;
                recentEvents.push(`Đoàn Dân Công đã mang +${qAdd} ${hc.rawName || hc.rawId} về Kho Thành!`);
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
              } else {
                recentEvents.push('Đoàn quân thu hồi đã trở về Thành Chính an toàn!');
              }
              await tx.query(
                `UPDATE realm.marches
                 SET status = 'arrived', cur_q = $1, cur_r = $2, updated_at = $3::timestamptz
                 WHERE march_id = $4;`,
                [txCitadel.center_q, txCitadel.center_r, nowIso, m.march_id],
              );
            } else {
              await settleArrivedOrBlockedMarches(tx, m, nowMs, {
                ...(season?.starts_at ? { seasonStartedAt: season.starts_at } : {}),
              });
              const uTotal = Math.max(0, Math.floor(Number(m.units_json?.totalUnits || 0)));
              recentEvents.push(`Đoàn quân (${uTotal} lính) đã tới điểm đến (${m.to_q}, ${m.to_r})!`);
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
               SET tri_linh = $1, meta = $2::jsonb, updated_at = $3::timestamptz
               WHERE player_id = $4;`,
              [playerTl, JSON.stringify(pMeta), nowIso, txPlayer.player_id],
            );
          }
        }, { pool });

        // Re-fetch updated player, citadel, active marches & army units after settlement
        const [pRef, cRef, mRef, aRef] = await Promise.all([
          safeQuery(`SELECT * FROM realm.players WHERE player_id = $1 LIMIT 1;`, [player.player_id]),
          safeQuery(`SELECT * FROM realm.citadels WHERE citadel_id = $1 LIMIT 1;`, [citadel.citadel_id]),
          safeQuery(
            `SELECT march_id, mission_type, from_q, from_r, to_q, to_r, cur_q, cur_r,
                    status, units_json, cargo_json, carts_count, pace_min_per_hex, started_at, eta_at
             FROM realm.marches
             WHERE season_id = $1 AND player_id = $2 AND status IN ('marching', 'returning', 'retreating', 'camping')
             ORDER BY started_at DESC
             LIMIT 30;`,
            [season.season_id, player.player_id],
          ),
          safeQuery(`SELECT unit_type, count, wounded, train_level FROM realm.army_units WHERE citadel_id = $1;`, [citadel.citadel_id]),
        ]);
        if (pRef?.rows?.[0]) {
          player = pRef.rows[0];
          const updatedTl = Math.max(0, Math.floor(Number(player.tri_linh || 0)));
          const updatedNonBridge = Math.min(updatedTl, getPlayerNonBridgeableTl(player.meta || {}));
          economy.pureTl = updatedTl;
          economy.nonBridgeableTl = updatedNonBridge;
          economy.bridgeablePureTl = Math.max(0, updatedTl - updatedNonBridge);
        }
        if (cRef?.rows?.[0]) citadel = cRef.rows[0];
        marchRes = mRef;
        armyRes = aRef;
      } catch (settleErr) {
        console.warn('[RealmGateway] Lazy settlement warning:', settleErr?.message || settleErr);
      }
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
        leadUnit: deriveLeadUnitFromMarchRow(m),
        totalUnits,
        units: uMap,
        cartsCount: Math.max(0, Math.floor(Number(m.carts_count || 0))),
        isRiverBoat: Boolean(cargo.useLinhChu),
        harvestTarget: cargo.harvestTarget || null,
        harvestedCargo: cargo.harvestedCargo || null,
        tradeOrder: cargo.tradeOrder || null,
        tradeReturn: cargo.tradeReturn || null,
        isHostile: false,
      };
    });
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

  const enrichedCitadel = citadel
    ? {
        ...citadel,
        ownerName: myOwnerName || citadel.name || 'Thành Chính',
      }
    : null;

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
    worldClock,
    player,
    citadel: enrichedCitadel,
    otherCitadels,
    facilities,
    marches,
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
    createMarch,
    executeTradeAtRegionalCity,
    evaluateAutoTradeRule,
    signTradeCityAllianceOrContract,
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
      const payload = await fetchDefaultRealmState(edgeAuth, nodeRole, pool);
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
    return runRealmTx(
      gate.nodeRole,
      activeEnv,
      (tx) => services.placeCitadel(tx, gate.auth.userId, body.q, body.r, {
        ...(seasonId ? { seasonId } : {}),
        ...(name ? { name } : {}),
        ...(ownerName ? { ownerName } : {}),
      }),
      useMock,
    );
  });

  registerAuthenticatedPost('/api/realm/citadel/upgrade', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const seasonId = safeOptionalString(body.seasonId, 64);
    const useMock = Boolean(deps.services?.upgradeCitadel);
    return runRealmTx(
      gate.nodeRole,
      activeEnv,
      (tx) => services.upgradeCitadel(tx, gate.auth.userId, {
        targetLevel: body.targetLevel,
        ...(seasonId ? { seasonId } : {}),
      }),
      useMock,
    );
  });

  registerAuthenticatedPost('/api/realm/citadel/facility', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const facilityType = resolveFacilityType(body);
    const seasonId = safeOptionalString(body.seasonId, 64);
    const useMock = Boolean(deps.services?.buildCitadelTileFacility);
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
        },
      ),
      useMock,
    );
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
    const nowMs = Date.now();
    return runRealmTx(gate.nodeRole, activeEnv, async (tx) => {
      const pathArr = Array.isArray(normalizedParams.path) ? normalizedParams.path : [];
      if (pathArr.length >= 2) {
        const first = pathArr[0];
        const last = pathArr[pathArr.length - 1];
        if (hexDistance(Number(first.q), Number(first.r), Number(last.q), Number(last.r)) <= 0) {
          const err = new Error('CANNOT_MARCH_ZERO_DISTANCE: Điểm đến trùng với vị trí xuất phát.');
          err.code = 'CANNOT_MARCH_ZERO_DISTANCE';
          throw err;
        }
      }
      const cRes = await tx.query(
        `SELECT * FROM realm.citadels WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`,
        [seasonId, gate.auth.userId],
      );
      const citadel = cRes?.rows?.[0];
      if (citadel) {
        const [aRes, mRes] = await Promise.all([
          tx.query(`SELECT unit_type, count FROM realm.army_units WHERE citadel_id = $1;`, [citadel.citadel_id]),
          tx.query(
            `SELECT units_json, cargo_json, carts_count FROM realm.marches
             WHERE season_id = $1 AND player_id = $2 AND status IN ('marching', 'returning', 'retreating', 'camping');`,
            [seasonId, citadel.player_id],
          ),
        ]);
        const owned = {};
        for (const r of (aRes?.rows || [])) owned[r.unit_type] = Math.max(0, Math.floor(Number(r.count || 0)));
        const { busyUnits, busyWagons, busyBoats } = computeBusyResourcesFromMarches(mRes?.rows || []);
        for (const u of (normalizedParams.units || [])) {
          const free = Math.max(0, (owned[u.unitType] || 0) - (busyUnits[u.unitType] || 0));
          if (u.count > free) {
            const label = UNIT_BY_ID[u.unitType]?.name || u.unitType;
            const err = new Error(`INSUFFICIENT_FREE_UNITS: Chỉ còn ${free} ${label} đang rảnh tại Thành (yêu cầu ${u.count}).`);
            err.code = 'INSUFFICIENT_FREE_UNITS';
            throw err;
          }
        }
        const inv = citadel.inventory_json || {};
        const reqWagons = Math.max(0, Math.floor(Number(normalizedParams.wagonsCount || 0)));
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
      const marchId = `m_${seasonId}_${gate.auth.userId}_${nowMs}_${crypto.randomUUID().slice(0, 6)}`;
      return services.createMarch(tx, gate.auth.userId, {
        ...normalizedParams,
        seasonId,
        marchId,
        missionType: normalizedParams.marchType || 'march',
      }, nowMs);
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
    const nowMs = Date.now();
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
      cargo.resolvedPath = [{ q: interp.q, r: interp.r }, { q: citadel.center_q, r: citadel.center_r }];

      await tx.query(
        `UPDATE realm.marches
         SET status = 'returning', from_q = $1, from_r = $2, to_q = $3, to_r = $4, cur_q = $1, cur_r = $2,
             started_at = $5::timestamptz, eta_at = $6::timestamptz, cargo_json = $7::jsonb, updated_at = $5::timestamptz
         WHERE march_id = $8;`,
        [interp.q, interp.r, citadel.center_q, citadel.center_r, nowIso, returnEtaIso, JSON.stringify(cargo), marchId],
      );
      return {
        ok: true,
        marchId,
        returnEtaAt: returnEtaIso,
        message: `Đã ra lệnh Thu Hồi đoàn quân về Thành Chính (dự kiến ${formatShortDurationVi(elapsedMs / 1000)})!`,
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
    const nowMs = Date.now();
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
      const curTl = Math.max(0, Math.floor(Number(player.tri_linh || 0)));
      if (curTl < totalCostTl) {
        const err = new Error(`INSUFFICIENT_TRI_LINH: Cần ${totalCostTl.toLocaleString('vi-VN')} Tri Linh, hiện có ${curTl.toLocaleString('vi-VN')} TL.`);
        err.code = 'INSUFFICIENT_TRI_LINH';
        throw err;
      }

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

      const nextTl = curTl - totalCostTl;
      const baseMeta = (player.meta && typeof player.meta === 'object') ? { ...player.meta } : {};
      const nextMeta = consumeNonBridgeableTlFromMeta(baseMeta, totalCostTl, nextTl);
      const prevWeekSpent = nextMeta.weekly_spent_week === weekKey ? Math.max(0, Math.floor(Number(nextMeta.weekly_spent_tl || 0))) : 0;
      nextMeta.weekly_spent_week = weekKey;
      nextMeta.weekly_spent_tl = prevWeekSpent + totalCostTl;

      await tx.query(
        `UPDATE realm.players SET tri_linh = $1, meta = $2::jsonb, updated_at = $3::timestamptz WHERE player_id = $4;`,
        [nextTl, JSON.stringify(nextMeta), nowIso, player.player_id],
      );
      await tx.query(
        `INSERT INTO realm.economy_ledger (ledger_id, season_id, player_id, tx_type, tl_delta, lt_delta, is_pvp_spoils, meta, created_at)
         VALUES ($1, $2, $3, 'army_recruit', $4, 0, FALSE, $5::jsonb, $6::timestamptz);`,
        [`rec_${crypto.randomUUID()}`, seasonId, player.player_id, -totalCostTl, JSON.stringify({ unitType, qty, durationSec }), nowIso],
      );

      return {
        ok: true,
        queued: true,
        job,
        unitType,
        qty,
        totalCostTl,
        newTriLinh: nextTl,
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
    const nowMs = Date.now();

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

      const dist = hexDistance(Number(citadel.center_q), Number(citadel.center_r), q, r);
      if (dist <= 0) {
        const err = new Error('CANNOT_MARCH_ZERO_DISTANCE: Mỏ trùng tọa độ Thành Chính.');
        err.code = 'CANNOT_MARCH_ZERO_DISTANCE';
        throw err;
      }
      if (dist > 24) {
        const err = new Error(`TOO_FAR_TO_HARVEST: Mỏ tại (${q}, ${r}) cách Thành ${dist} ô (> 24 ô tầm Dân Công). Hãy khai thác mỏ gần hơn!`);
        err.code = 'TOO_FAR_TO_HARVEST';
        throw err;
      }

      const [aRes, mRes] = await Promise.all([
        tx.query(`SELECT unit_type, count FROM realm.army_units WHERE citadel_id = $1;`, [citadel.citadel_id]),
        tx.query(
          `SELECT march_id, mission_type, to_q, to_r, status, units_json, cargo_json, carts_count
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
      for (const row of (aRes?.rows || [])) owned[row.unit_type] = Math.max(0, Math.floor(Number(row.count || 0)));
      const { busyUnits, busyWagons } = computeBusyResourcesFromMarches(activeMarches);
      const freeWorkers = Math.max(0, (owned.worker || 0) - (busyUnits.worker || 0));
      if (freeWorkers <= 0) {
        const err = new Error('NO_WORKERS_AVAILABLE: Không còn Dân Công đang rảnh tại Thành (đang đi mỏ hoặc chưa chiêu mộ).');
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
          const free = Math.max(0, (owned[ut] || 0) - (busyUnits[ut] || 0));
          if (cnt > free) {
            const err = new Error(`INSUFFICIENT_FREE_UNITS: Chỉ còn ${free} ${UNIT_BY_ID[ut]?.name || ut} rảnh tại Thành.`);
            err.code = 'INSUFFICIENT_FREE_UNITS';
            throw err;
          }
          unitList.push({ unitType: ut, count: cnt });
        }
      }

      const reqWagons = Math.max(0, Math.min(3, Math.floor(Number(body.wagonsCount || 0))));
      const freeWagons = Math.max(0, Math.floor(Number(citadel.inventory_json?.wagon || 0)) - busyWagons);
      if (reqWagons > freeWagons) {
        const err = new Error(`INSUFFICIENT_FREE_UNITS: Chỉ còn ${freeWagons} Xe Thồ đang rảnh tại Thành.`);
        err.code = 'INSUFFICIENT_FREE_UNITS';
        throw err;
      }

      const biome = BIOMES_BY_ID[tile.biomeId] || BIOMES_BY_ID[1];
      const rawId = biome.rawIds?.[0] || 'raw_16_khoang_tho_linh_thach';
      const rawMeta = RAW_RESOURCE_BY_ID[rawId];
      const rawName = rawMeta?.name || rawId;
      const marchId = `m_${seasonId}_${gate.auth.userId}_${nowMs}_${crypto.randomUUID().slice(0, 6)}`;

      const created = await services.createMarch(tx, gate.auth.userId, {
        seasonId,
        marchId,
        missionType: 'harvest',
        path: [{ q: citadel.center_q, r: citadel.center_r }, { q, r }],
        units: unitList,
        wagonsCount: reqWagons,
        hasBridge: true,
        extraCargoMeta: {
          harvestTarget: {
            q,
            r,
            rawId,
            rawName,
            workers,
            isRareMine: Boolean(tile.isRareMine),
            biomeId: tile.biomeId,
          },
        },
      }, nowMs);

      const legSec = Math.max(15, Math.round(Number(created.totalMinutes || 1) * 60));
      return {
        ok: true,
        march: created.march,
        q,
        r,
        rawId,
        rawName,
        workersUsed: workers,
        etaAt: created.march.eta_at,
        travelMinutes: created.totalMinutes,
        message: `Đã cử ${workers} Dân Công hành quân tới Mỏ ${rawName} (${q}, ${r}) — đi ${formatShortDurationVi(legSec)}, về ${formatShortDurationVi(legSec)} mới nhập Kho Thành!`,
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
    const nowMs = Date.now();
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
      const curTl = Math.max(0, Math.floor(Number(player.tri_linh || 0)));
      if (curTl < feeTl) {
        const err = new Error(`INSUFFICIENT_TRI_LINH: Phí lò tinh luyện cần ${feeTl.toLocaleString('vi-VN')} TL, hiện có ${curTl.toLocaleString('vi-VN')} TL.`);
        err.code = 'INSUFFICIENT_TRI_LINH';
        throw err;
      }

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

      const nextTl = curTl - feeTl;
      const baseMeta = (player.meta && typeof player.meta === 'object') ? { ...player.meta } : {};
      const nextMeta = consumeNonBridgeableTlFromMeta(baseMeta, feeTl, nextTl);
      const prevWeekSpent = nextMeta.weekly_spent_week === weekKey ? Math.max(0, Math.floor(Number(nextMeta.weekly_spent_tl || 0))) : 0;
      nextMeta.weekly_spent_week = weekKey;
      nextMeta.weekly_spent_tl = prevWeekSpent + feeTl;

      await tx.query(
        `UPDATE realm.players SET tri_linh = $1, meta = $2::jsonb, updated_at = $3::timestamptz WHERE player_id = $4;`,
        [nextTl, JSON.stringify(nextMeta), nowIso, player.player_id],
      );
      await tx.query(
        `INSERT INTO realm.economy_ledger (ledger_id, season_id, player_id, tx_type, tl_delta, lt_delta, is_pvp_spoils, meta, created_at)
         VALUES ($1, $2, $3, 'refine_goods', $4, 0, FALSE, $5::jsonb, $6::timestamptz);`,
        [`ref_${crypto.randomUUID()}`, seasonId, player.player_id, -feeTl, JSON.stringify({ refinedItemId: good.id, rawId: good.rawId, qty, durationSec }), nowIso],
      );

      return {
        ok: true,
        queued: true,
        job,
        refinedItemId: good.id,
        rawId: good.rawId,
        qty,
        feeTl,
        newTriLinh: nextTl,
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
    const nowMs = Date.now();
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

      const pMeta = (player.meta && typeof player.meta === 'object') ? player.meta : {};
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

      // Deduct refined goods upfront (loaded onto caravan) + trip food/water
      inv[refinedItemId] = ownedGood - qty;
      const fCost = Math.min(Math.floor(Number(citadel.food_stock || 0)), Math.max(2, Math.ceil(totalUnits * 0.05)));
      const wCost = Math.min(Math.floor(Number(citadel.water_stock || 0)), Math.max(2, Math.ceil(totalUnits * 0.05)));
      const nextFood = Math.max(0, Math.floor(Number(citadel.food_stock || 0)) - fCost);
      const nextWater = Math.max(0, Math.floor(Number(citadel.water_stock || 0)) - wCost);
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

      const legSec = Math.max(15, Math.round(Number(created.totalMinutes || 1) * 60));
      return {
        ok: true,
        march: created.march,
        expectedPureTl,
        ambushRiskPct,
        etaAt: created.march.eta_at,
        travelMinutes: created.totalMinutes,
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
    await runRealmTx(
      gate.nodeRole,
      activeEnv,
      async (tx) => {
        if (typeof tx?.query !== 'function' || cleanBiomeId === null) return;
        const pRes = await tx.query(
          `SELECT player_id, meta FROM realm.players WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1 FOR UPDATE;`,
          [gate.auth.userId],
        );
        const pRow = pRes?.rows?.[0];
        if (!pRow) return;
        const nextMeta = { ...(pRow.meta || {}) };
        const rules = { ...(nextMeta.auto_trade_rules || {}) };
        rules[String(cleanBiomeId)] = {
          biomeId: cleanBiomeId,
          minMult: listing.minMult,
          maxMult: listing.maxMult,
          updatedAt: new Date().toISOString(),
        };
        nextMeta.auto_trade_rules = rules;
        await tx.query(
          `UPDATE realm.players SET meta = $1::jsonb, updated_at = now() WHERE player_id = $2;`,
          [JSON.stringify(nextMeta), pRow.player_id],
        );
      },
      useMock,
    );
    return {
      ok: true,
      userId: gate.auth.userId,
      rule: {
        biomeId: cleanBiomeId,
        minMult: listing.minMult ?? null,
        maxMult: listing.maxMult ?? null,
      },
      evaluation,
    };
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
        allowlistedOpts,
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
      (tx) => services.raidTempestLabyrinth(tx, gate.auth.userId, safeLoadout, Date.now(), safeOpts),
      useMock,
    );
  });

  registerAuthenticatedPost('/api/realm/labyrinth/gate-town', async (req, gate, activeEnv) => {
    const body = req.body || {};
    const op = String(body.action || body.mode || 'configure').trim().toLowerCase();
    const isSettle = op === 'settle';
    const seasonId = safeOptionalString(body.seasonId, 64);
    const presetId = safeOptionalString(body.presetId, 64);
    const serverNowMs = Date.now();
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
      if (typeof deps.runMigrationScript === 'function') {
        out = await deps.runMigrationScript({
          script: 'migrate_v2_8_realm_schema.mjs',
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
      }
      return res.status(200).json({
        ok: true,
        success: true,
        nodeRole,
        supaExcluded: true,
        migrateRealm: String(out?.stdout || '').trim(),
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
        for (const { tableName } of REALM_SYNC_TABLES) {
          const tableRes = await tx.query(`SELECT * FROM realm."${tableName}";`);
          snapshot[tableName] = Array.isArray(tableRes?.rows) ? tableRes.rows : [];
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
