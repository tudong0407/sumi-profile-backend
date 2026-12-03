/**
 * scripts/postgrest_proxy.mjs
 * Lightweight Supabase-compatible /rest/v1/* reverse proxy on Legacy & TUF (port 5435)
 * forwarding with keep-alive to PostgREST (127.0.0.1:5436) while enforcing:
 *  - constant-time apikey / Bearer auth against SUPABASE_KEY
 *  - write-fencing (503 NOT_ACTIVE_WRITER / 503 LEGACY_SYNC_IN_PROGRESS)
 *  - POST /_sync/control for maintenance mode & control-state reload
 *  - onWriteCommitted hook -> instant debounced mirror + startup catchup on Legacy
 */
import crypto from 'node:crypto';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import 'dotenv/config';
import {
  resolveNodeRole,
  getDbControlState,
  refreshDbControlState,
  startDbControlStatePoller,
  stopDbControlStatePoller,
} from '../src/config/supabase.js';
import {
  scheduleImmediateMirror,
  runLegacyStartupCatchup,
  startDbSyncLoops,
  stopDbSyncLoops,
} from '../src/services/dbSyncService.js';

const PROXY_HOST = process.env.POSTGREST_PROXY_HOST || '0.0.0.0';
const PROXY_PORT = Number(process.env.POSTGREST_PROXY_PORT || 5435);
const UPSTREAM_HOST = process.env.POSTGREST_UPSTREAM_HOST || '127.0.0.1';
const UPSTREAM_PORT = Number(process.env.POSTGREST_UPSTREAM_PORT || 5436);
const READ_ONLY_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const WRITE_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

const keepAliveAgent = new http.Agent({
  keepAlive: true,
  keepAliveMsecs: 30_000,
  maxSockets: 64,
});

const defaultRuntimeState = {
  selectedMode: 'LEGACY',
  effectiveSource: 'legacy',
  activeWriter: 'legacy',
  writerEpoch: 1,
  syncLock: null,
  maintenanceSyncing: false,
};

function getHeaderCaseInsensitive(headers = {}, targetName = '') {
  if (!headers || typeof headers !== 'object') return '';
  const lower = String(targetName).toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (String(k).toLowerCase() === lower) {
      return Array.isArray(v) ? String(v[0] ?? '') : String(v ?? '');
    }
  }
  return '';
}

function isInternalSyncHeaderPresent(headers = {}) {
  const val = getHeaderCaseInsensitive(headers, 'x-sumi-sync-internal').trim().toLowerCase();
  return val === '1' || val === 'true';
}

function isLockActiveForNode(syncLock, cleanNodeRole, nowMs = Date.now()) {
  if (!syncLock || typeof syncLock !== 'object') return false;
  const owner = String(syncLock.owner || '').trim().toLowerCase();
  if (!owner || owner !== cleanNodeRole) return false;
  if (syncLock.expiresAt) {
    const expMs = Date.parse(syncLock.expiresAt);
    if (Number.isFinite(expMs) && nowMs >= expMs) return false;
  }
  return true;
}

export function extractSupabaseBearerOrApiKey(headers = {}) {
  const apiKey = String(getHeaderCaseInsensitive(headers, 'apikey')).trim();
  const auth = String(getHeaderCaseInsensitive(headers, 'authorization')).trim();
  const bearer = /^Bearer\s+(.+)$/i.test(auth) ? auth.replace(/^Bearer\s+/i, '').trim() : '';
  return { apiKey, bearer };
}

export function isAuthorizedPostgrestRequest(headers = {}, expectedKey = process.env.SUPABASE_KEY || '') {
  const cleanExpected = String(expectedKey || '').trim();
  if (!cleanExpected) return false;
  const expectedBuf = Buffer.from(cleanExpected, 'utf8');
  const { apiKey, bearer } = extractSupabaseBearerOrApiKey(headers);
  const candidates = [apiKey, bearer].filter(Boolean);
  if (candidates.length === 0) return false;
  return candidates.some((cand) => {
    const buf = Buffer.from(cand, 'utf8');
    return buf.length === expectedBuf.length && crypto.timingSafeEqual(buf, expectedBuf);
  });
}

export function rewriteSupabaseRestPath(urlPath = '/') {
  if (urlPath === '/rest/v1' || urlPath === '/rest/v1/') return '/';
  if (urlPath.startsWith('/rest/v1/')) return urlPath.slice('/rest/v1'.length);
  if (urlPath.startsWith('/rest/v1?')) return `/${urlPath.slice('/rest/v1'.length)}`;
  return urlPath;
}

/**
 * Pure write-fencing predicate (Review Focus #4).
 * Returns null if allowed, or { code, message } when write is fenced.
 */
export function getWriteFenceBlockReason(
  method = 'GET',
  headers = {},
  runtimeState = defaultRuntimeState,
  nodeRole = resolveNodeRole(),
) {
  const upperMethod = String(method || 'GET').trim().toUpperCase();
  if (READ_ONLY_METHODS.has(upperMethod)) return null;
  if (isInternalSyncHeaderPresent(headers)) return null;

  const cleanRole = String(nodeRole || 'legacy').trim().toLowerCase();
  const state = runtimeState && typeof runtimeState === 'object' ? runtimeState : {};

  if (state.maintenanceSyncing === true) {
    return {
      code: 'LEGACY_SYNC_IN_PROGRESS',
      message: 'Node DB dang dong bo delta, tam chan lenh ghi ben ngoai.',
    };
  }

  if (isLockActiveForNode(state.syncLock, cleanRole)) {
    return {
      code: 'LEGACY_SYNC_IN_PROGRESS',
      message: `Node ${cleanRole} dang giu syncLock (${state.syncLock.reason || 'CATCHUP_IN_PROGRESS'}).`,
    };
  }

  const activeWriter = String(state.activeWriter || '').trim().toLowerCase();
  if (activeWriter && activeWriter !== cleanRole) {
    return {
      code: 'NOT_ACTIVE_WRITER',
      message: `Node ${cleanRole} khong phai activeWriter (hien tai: ${activeWriter}).`,
    };
  }

  return null;
}

export function shouldAllowWriteRequest(
  method = 'GET',
  headers = {},
  runtimeState = defaultRuntimeState,
  nodeRole = resolveNodeRole(),
) {
  return getWriteFenceBlockReason(method, headers, runtimeState, nodeRole) === null;
}

export function setMaintenanceMode(flag, serverInstance = null) {
  const next = Boolean(flag);
  if (serverInstance && typeof serverInstance.setMaintenanceMode === 'function') {
    return serverInstance.setMaintenanceMode(next);
  }
  defaultRuntimeState.maintenanceSyncing = next;
  return { ...defaultRuntimeState };
}

export function getProxyRuntimeState(serverInstance = null) {
  if (serverInstance && typeof serverInstance.getRuntimeState === 'function') {
    return serverInstance.getRuntimeState();
  }
  return { ...defaultRuntimeState };
}

function readJsonBody(req, maxBytes = 65_536) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error('PAYLOAD_TOO_LARGE'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(Object.assign(new Error('INVALID_JSON_OBJECT'), { status: 400 }));
          return;
        }
        resolve(parsed);
      } catch {
        reject(Object.assign(new Error('INVALID_JSON_BODY'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function applyControlStatePatch(targetState, patch = {}) {
  if (!patch || typeof patch !== 'object') return;
  if (typeof patch.selectedMode === 'string' && patch.selectedMode) {
    targetState.selectedMode = patch.selectedMode.toUpperCase();
  }
  if (typeof patch.effectiveSource === 'string' && patch.effectiveSource) {
    targetState.effectiveSource = patch.effectiveSource.toLowerCase();
  }
  if (typeof patch.activeWriter === 'string' && patch.activeWriter) {
    targetState.activeWriter = patch.activeWriter.toLowerCase();
  }
  if (Number.isFinite(Number(patch.writerEpoch)) && Number(patch.writerEpoch) >= 1) {
    targetState.writerEpoch = Math.floor(Number(patch.writerEpoch));
  }
  if ('syncLock' in patch) {
    targetState.syncLock = patch.syncLock ? { ...patch.syncLock } : null;
  }
}

export function createPostgrestProxyServer({
  expectedKey = process.env.SUPABASE_KEY || '',
  upstreamHost = UPSTREAM_HOST,
  upstreamPort = UPSTREAM_PORT,
  nodeRole = resolveNodeRole(),
  initialState = null,
  onWriteCommitted = null,
  onStateRefreshRequested = null,
} = {}) {
  const cleanRole = String(nodeRole || 'legacy').trim().toLowerCase();
  const runtimeState = initialState && typeof initialState === 'object'
    ? {
        selectedMode: initialState.selectedMode || 'LEGACY',
        effectiveSource: initialState.effectiveSource || 'legacy',
        activeWriter: initialState.activeWriter || 'legacy',
        writerEpoch: Number(initialState.writerEpoch || 1),
        syncLock: initialState.syncLock ? { ...initialState.syncLock } : null,
        maintenanceSyncing: Boolean(initialState.maintenanceSyncing),
      }
    : defaultRuntimeState;

  const server = http.createServer(async (req, res) => {
    const reqUrl = String(req.url || '/');
    const upperMethod = String(req.method || 'GET').trim().toUpperCase();

    if (upperMethod === 'GET' && (reqUrl === '/health' || reqUrl === '/_health')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          service: 'sumi-local-postgrest',
          nodeRole: cleanRole,
          selectedMode: runtimeState.selectedMode,
          effectiveSource: runtimeState.effectiveSource,
          activeWriter: runtimeState.activeWriter,
          writerEpoch: runtimeState.writerEpoch,
          maintenanceSyncing: Boolean(runtimeState.maintenanceSyncing),
          syncLock: runtimeState.syncLock ? { ...runtimeState.syncLock } : null,
          uptime: process.uptime(),
        }),
      );
      return;
    }

    if (upperMethod === 'POST' && (reqUrl === '/_sync/control' || reqUrl.startsWith('/_sync/control?'))) {
      if (!isAuthorizedPostgrestRequest(req.headers, expectedKey)) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, message: 'Invalid or missing Supabase apikey / Bearer token' }));
        return;
      }
      try {
        const body = await readJsonBody(req);
        if (typeof body.maintenanceSyncing === 'boolean') {
          runtimeState.maintenanceSyncing = body.maintenanceSyncing;
        }
        if (body.state && typeof body.state === 'object') {
          applyControlStatePatch(runtimeState, body.state);
        }
        if (body.refreshDbState || body.reloadDbState) {
          const refreshed = onStateRefreshRequested
            ? await onStateRefreshRequested()
            : await refreshDbControlState(true);
          if (refreshed && typeof refreshed === 'object') {
            applyControlStatePatch(runtimeState, refreshed);
          }
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, state: { ...runtimeState } }));
      } catch (err) {
        const status = err?.status || 400;
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: err?.message || 'CONTROL_REQUEST_FAILED' }));
      }
      return;
    }

    if (!isAuthorizedPostgrestRequest(req.headers, expectedKey)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Invalid or missing Supabase apikey / Bearer token' }));
      return;
    }

    const fenceReason = getWriteFenceBlockReason(upperMethod, req.headers, runtimeState, cleanRole);
    if (fenceReason) {
      res.writeHead(503, {
        'Content-Type': 'application/json',
        'X-Sumi-Write-Fenced': '1',
      });
      res.end(
        JSON.stringify({
          ok: false,
          error: fenceReason.code,
          message: fenceReason.message,
          nodeRole: cleanRole,
          activeWriter: runtimeState.activeWriter,
          maintenanceSyncing: Boolean(runtimeState.maintenanceSyncing),
        }),
      );
      return;
    }

    const isInternalSync = isInternalSyncHeaderPresent(req.headers);
    const isWriteRequest = WRITE_METHODS.has(upperMethod);
    const upstreamPath = rewriteSupabaseRestPath(reqUrl);
    const headers = { ...req.headers, host: `${upstreamHost}:${upstreamPort}` };
    // Strip cloud Supabase JWT / internal headers before forwarding to PostgREST
    delete headers['authorization'];
    delete headers['apikey'];
    delete headers['x-sumi-sync-internal'];

    const proxyReq = http.request(
      {
        hostname: upstreamHost,
        port: upstreamPort,
        path: upstreamPath,
        method: upperMethod,
        headers,
        agent: keepAliveAgent,
      },
      (proxyRes) => {
        const statusCode = proxyRes.statusCode || 502;
        res.writeHead(statusCode, proxyRes.headers);
        proxyRes.pipe(res);

        if (isWriteRequest && !isInternalSync && statusCode >= 200 && statusCode < 300 && typeof onWriteCommitted === 'function') {
          proxyRes.on('end', () => {
            Promise.resolve(onWriteCommitted({ method: upperMethod, path: upstreamPath, statusCode })).catch(() => null);
          });
        }
      },
    );

    proxyReq.on('error', (err) => {
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: `PostgREST upstream unavailable: ${err.message}` }));
      }
    });

    req.pipe(proxyReq);
  });

  server.setMaintenanceMode = (flag) => {
    runtimeState.maintenanceSyncing = Boolean(flag);
    return { ...runtimeState };
  };
  server.setControlState = (nextState) => {
    applyControlStatePatch(runtimeState, nextState);
    return { ...runtimeState };
  };
  server.getRuntimeState = () => ({ ...runtimeState });

  return server;
}

const isCli = (() => {
  if (!process.argv[1]) return false;
  const argPath = path.resolve(process.argv[1]);
  const selfPath = fileURLToPath(import.meta.url);
  return process.platform === 'win32'
    ? argPath.toLowerCase() === selfPath.toLowerCase()
    : argPath === selfPath;
})();

if (isCli) {
  const key = String(process.env.SUPABASE_KEY || '').trim();
  if (!key) {
    console.error('[PostgREST Proxy] FATAL: SUPABASE_KEY is required in .env (fail-closed).');
    process.exit(1);
  }

  const nodeRole = resolveNodeRole();
  const initialControl = getDbControlState();
  const bootWithMaintenance = nodeRole === 'legacy' && process.env.DISABLE_STARTUP_CATCHUP !== '1';

  const server = createPostgrestProxyServer({
    expectedKey: key,
    nodeRole,
    initialState: {
      ...initialControl,
      maintenanceSyncing: bootWithMaintenance,
    },
    onWriteCommitted: () => {
      scheduleImmediateMirror({
        nodeRole,
        controlState: server.getRuntimeState(),
      });
    },
    onStateRefreshRequested: async () => refreshDbControlState(true),
  });

  const runStartupSequence = async () => {
    const startBackgroundLoops = () => {
      startDbControlStatePoller({
        onStateUpdate: (nextState) => server.setControlState(nextState),
      });
      startDbSyncLoops({ nodeRole });
    };

    if (!bootWithMaintenance) {
      await refreshDbControlState(true).then((s) => server.setControlState(s)).catch(() => null);
      startBackgroundLoops();
      return;
    }

    const attemptCatchup = async () => {
      const res = await runLegacyStartupCatchup({
        onMaintenanceMode: (flag) => server.setMaintenanceMode(flag),
      });
      if (res.ok || res.skipped) {
        server.setMaintenanceMode(false);
        await refreshDbControlState(true).then((s) => server.setControlState(s)).catch(() => null);
        startBackgroundLoops();
        console.log('[PostgREST Proxy] Legacy startup catch-up completed; writes unlocked.');
        return;
      }
      console.warn('[PostgREST Proxy] Legacy catch-up locked/failed, retrying in 10s:', res.error);
      setTimeout(() => {
        attemptCatchup().catch(() => null);
      }, 10_000).unref?.();
    };

    await attemptCatchup();
  };

  server.listen(PROXY_PORT, PROXY_HOST, () => {
    console.log(
      `[PostgREST Proxy] Listening on http://${PROXY_HOST}:${PROXY_PORT} -> http://${UPSTREAM_HOST}:${UPSTREAM_PORT} (role=${nodeRole}, maintenance=${bootWithMaintenance})`,
    );
    runStartupSequence().catch((err) => {
      console.error('[PostgREST Proxy] Startup sync error:', err?.message || err);
    });
  });

  const gracefulShutdown = () => {
    stopDbControlStatePoller();
    stopDbSyncLoops();
    server.close(() => process.exit(0));
  };
  process.once('SIGTERM', gracefulShutdown);
  process.once('SIGINT', gracefulShutdown);
}
