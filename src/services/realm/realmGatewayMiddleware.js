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
import { createMarch } from './realmMarchService.js';
import {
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
  getPlayerNonBridgeableTl,
  getVnDateKeyFromMs,
  DEPOSIT_DAILY_CAP_TL,
  DEPOSIT_WEEKLY_CAP_TL,
} from './realmBridgeAndShopService.js';
import { getVnMondayWeekKey } from './realmMineService.js';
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
];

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
  const myOwnerName = auth.globalName || auth.username || player?.meta?.owner_name || null;

  let otherCitadels = [];
  let facilities = [];
  let marches = [];
  if (season?.season_id) {
    const safeQuery = (sql, params) => Promise.resolve()
      .then(() => pool.query(sql, params))
      .catch(() => ({ rows: [] }));
    const [othersRes, facRes, marchRes] = await Promise.all([
      safeQuery(
        `SELECT c.citadel_id, c.user_id, c.name, c.center_q, c.center_r, c.level,
                c.def_power, c.hp, c.max_hp, c.stability, c.biome_id,
                p.newbie_shield_until, p.meta->>'owner_name' AS meta_owner_name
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
            `SELECT march_id, from_q, from_r, to_q, to_r, cur_q, cur_r, status, units_json, eta_at
             FROM realm.marches
             WHERE season_id = $1 AND player_id = $2 AND status IN ('marching', 'retreating', 'camping')
             ORDER BY started_at DESC
             LIMIT 30;`,
            [season.season_id, player.player_id],
          )
        : Promise.resolve({ rows: [] }),
    ]);

    const otherRows = othersRes?.rows || [];
    const missingNameUserIds = [...new Set(
      otherRows
        .filter((c) => c?.user_id && !c.meta_owner_name)
        .map((c) => String(c.user_id)),
    )];
    const profileUsernameByUid = new Map();
    if (missingNameUserIds.length > 0) {
      const profRes = await safeQuery(
        `SELECT user_id, username FROM public.profiles WHERE user_id = ANY($1::text[]);`,
        [missingNameUserIds],
      );
      for (const pr of (profRes?.rows || [])) {
        if (pr?.user_id && pr?.username) {
          profileUsernameByUid.set(String(pr.user_id), String(pr.username));
        }
      }
    }

    otherCitadels = otherRows.map((c) => {
      const resolvedOwner = c.meta_owner_name
        || (c.user_id ? profileUsernameByUid.get(String(c.user_id)) : null)
        || c.name
        || 'Lãnh Chúa';
      const resolvedLabel = c.meta_owner_name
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
    marches = (marchRes?.rows || []).map((m) => ({
      march_id: m.march_id,
      from: { q: Number(m.from_q), r: Number(m.from_r) },
      to: { q: Number(m.to_q), r: Number(m.to_r) },
      q: Number(m.cur_q ?? m.from_q),
      r: Number(m.cur_r ?? m.from_r),
      status: m.status,
      leadUnit: 'infantry',
      isHostile: false,
    }));
  }

  const enrichedCitadel = citadel
    ? {
        ...citadel,
        ownerName: myOwnerName || citadel.name || 'Thành Chính',
      }
    : null;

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
    return runRealmTx(
      gate.nodeRole,
      activeEnv,
      (tx) => services.createMarch(tx, gate.auth.userId, normalizedParams),
      useMock,
    );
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
