/**
 * src/services/realm/realmGatewayMiddleware.js
 * Express gateway middleware & isolated `/api/realm/*` + `/api/admin/migrate-realm-db` routes
 * for SuMi Ver 2.8 (« Vạn Giới Chinh Đồ »).
 *
 * Pre-Flight Rulings:
 * - Zero duplicate HMAC logic: `verifyRealmEdgeAuth` delegates directly to `verifyWikiEdgeAuthHeaders`.
 * - Strict `LEGACY <-> TUF` only: zero writes or connections to Cloud SUPA, zero Render execution.
 */

import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { resolveNodeRole } from '../../config/supabase.js';
import { verifySyncToken } from '../autoSyncService.js';
import { verifyWikiEdgeAuthHeaders } from '../wikiMeService.js';
import {
  assertNeverSupaTarget,
  getRealmPgPool,
  withRealmTransaction,
} from './realmDbService.js';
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
    const token = req.headers['x-sync-key'] || req.headers['x-api-key'] || '';
    if (!verifySyncTokenFn(token, activeEnv)) {
      return res.status(403).json({
        ok: false,
        success: false,
        error: 'FORBIDDEN',
        message: 'Thiếu hoặc sai khóa đồng bộ x-sync-key.',
      });
    }
    return next();
  };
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
    player,
    citadel,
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

  app.get(['/api/realm/state', '/api/realm/me'], async (req, res) => {
    const activeEnv = getActiveEnv();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');

    const edgeSecret = resolveEdgeSecret(activeEnv, deps);
    const edgeAuth = verifyRealmEdgeAuth(req.headers, edgeSecret);
    if (!edgeAuth.ok) {
      if (edgeAuth.error === 'SECRET_NOT_CONFIGURED') {
        return res.status(503).json({
          ok: false,
          error: 'AUTH_SECRET_NOT_CONFIGURED',
          message: 'Thiếu cấu hình EDGE_AUTH_SECRET / ROUTER_ADMIN_SECRET.',
        });
      }
      return res.status(401).json({
        ok: false,
        error: 'UNAUTHORIZED',
        reason: edgeAuth.error,
      });
    }

    const runtimeCheck = validateRealmNodeRuntime(activeEnv, { renderStatus: 503 });
    if (!runtimeCheck.ok) {
      return res.status(runtimeCheck.status).json(runtimeCheck.body);
    }
    const nodeRole = runtimeCheck.nodeRole;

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

  app.post('/api/admin/migrate-realm-db', async (req, res) => {
    const activeEnv = getActiveEnv();
    const token = req.headers['x-sync-key'] || req.headers['x-api-key'] || '';
    if (!verifySyncTokenFn(token, activeEnv)) {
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
