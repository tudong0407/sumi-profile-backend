/**
 * scripts/postgrest_proxy.mjs
 * Lightweight Supabase-compatible /rest/v1/* reverse proxy on Legacy & TUF (port 5435)
 * forwarding with loopback keepAlive (127.0.0.1/localhost/::1) and keepAlive: false for remote hosts (+ 1x safe retry) to PostgREST (127.0.0.1:5436) while enforcing:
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

export function isLoopbackHost(host = '') {
  const clean = String(host || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  return clean === '127.0.0.1' || clean === 'localhost' || clean === '::1';
}

export const UPSTREAM_AGENT_OPTIONS = Object.freeze({
  keepAlive: false,
  maxSockets: 64,
});

export const LOOPBACK_UPSTREAM_AGENT_OPTIONS = Object.freeze({
  keepAlive: true,
  keepAliveMsecs: 5000,
  maxSockets: 64,
  maxFreeSockets: 16,
});

export function getUpstreamAgentOptions(host = UPSTREAM_HOST) {
  return isLoopbackHost(host) ? LOOPBACK_UPSTREAM_AGENT_OPTIONS : UPSTREAM_AGENT_OPTIONS;
}

const defaultUpstreamAgent = new http.Agent(UPSTREAM_AGENT_OPTIONS);
const loopbackUpstreamAgent = new http.Agent(LOOPBACK_UPSTREAM_AGENT_OPTIONS);

export function resolveUpstreamAgentForHost(host = UPSTREAM_HOST) {
  return isLoopbackHost(host) ? loopbackUpstreamAgent : defaultUpstreamAgent;
}

const DEFAULT_MAX_PROXY_BODY_BYTES = 16 * 1024 * 1024;

export function isRetryableUpstreamSocketError(err) {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  if (code === 'ECONNRESET' || code === 'EPIPE' || code === 'ECONNABORTED') {
    return true;
  }
  const msg = String(err.message || '');
  return /socket hang up|econnreset|read econnreset|write epipe/i.test(msg);
}

export function bufferProxyRequestBody(req, maxBytes = DEFAULT_MAX_PROXY_BODY_BYTES) {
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
      resolve(chunks.length > 0 ? Buffer.concat(chunks, total) : Buffer.alloc(0));
    });
    req.on('error', reject);
  });
}

export function forwardBufferedPostgrestRequest({
  upstreamHost = UPSTREAM_HOST,
  upstreamPort = UPSTREAM_PORT,
  upstreamPath = '/',
  method = 'GET',
  headers = {},
  bodyBuffer = Buffer.alloc(0),
  agent = undefined,
  maxRetries = 1,
  res,
  onWriteCommitted = null,
  isWriteRequest = undefined,
  isInternalSync = false,
  onRetry = null,
} = {}) {
  const effectiveAgent = agent === undefined ? resolveUpstreamAgentForHost(upstreamHost) : agent;
  const upperMethod = String(method || 'GET').trim().toUpperCase();
  const effectiveIsWrite = typeof isWriteRequest === 'boolean'
    ? (isWriteRequest || WRITE_METHODS.has(upperMethod))
    : WRITE_METHODS.has(upperMethod);

  const reqHeaders = {};
  for (const [k, v] of Object.entries(headers || {})) {
    const lower = String(k).toLowerCase();
    if (lower === 'transfer-encoding' || lower === 'connection') continue;
    reqHeaders[k] = v;
  }
  delete reqHeaders['transfer-encoding'];
  delete reqHeaders['connection'];

  const safeBodyBuffer = Buffer.isBuffer(bodyBuffer)
    ? bodyBuffer
    : (bodyBuffer ? Buffer.from(bodyBuffer) : Buffer.alloc(0));
  const bodyLen = safeBodyBuffer.length;
  if (bodyLen > 0 || effectiveIsWrite) {
    for (const k of Object.keys(reqHeaders)) {
      if (String(k).toLowerCase() === 'content-length') delete reqHeaders[k];
    }
    reqHeaders['content-length'] = String(bodyLen);
  }

  const attemptForward = (attempt) => {
    let responseReceived = false;
    let trackedSocket = null;
    let initialSocketBytesWritten = 0;
    const proxyReq = http.request(
      {
        hostname: upstreamHost,
        port: upstreamPort,
        path: upstreamPath,
        method: upperMethod,
        headers: reqHeaders,
        agent: effectiveAgent,
      },
      (proxyRes) => {
        responseReceived = true;
        const statusCode = proxyRes.statusCode || 502;
        proxyRes.on('error', (err) => {
          if (!res.headersSent) {
            res.writeHead(502, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ message: `PostgREST upstream stream error: ${err?.message || 'UNKNOWN'}` }));
          } else if (!res.writableEnded) {
            if (typeof res.destroy === 'function') {
              res.destroy();
            } else {
              res.end?.();
            }
          }
        });
        proxyRes.on('aborted', () => {
          if (!res.writableEnded) {
            if (typeof res.destroy === 'function') {
              res.destroy();
            } else {
              res.end?.();
            }
          }
        });
        if (!res.headersSent) {
          res.writeHead(statusCode, proxyRes.headers);
        }
        proxyRes.pipe(res);

        if (effectiveIsWrite && !isInternalSync && statusCode >= 200 && statusCode < 300 && typeof onWriteCommitted === 'function') {
          proxyRes.on('end', () => {
            if (proxyRes.aborted || !proxyRes.complete) return;
            Promise.resolve(onWriteCommitted({ method: upperMethod, path: upstreamPath, statusCode })).catch(() => null);
          });
        }
      },
    );

    if (proxyReq.socket) {
      trackedSocket = proxyReq.socket;
      initialSocketBytesWritten = Number(proxyReq.socket.bytesWritten || 0);
    }

    proxyReq.on('socket', (sock) => {
      trackedSocket = sock;
      initialSocketBytesWritten = Number(sock?.bytesWritten || 0);
    });

    proxyReq.on('error', (err) => {
      const currentBytesWritten = Math.max(
        Number(proxyReq.socket?.bytesWritten || 0),
        Number(trackedSocket?.bytesWritten || 0),
      );
      const bytesWritten = Math.max(0, currentBytesWritten - initialSocketBytesWritten);
      const canRetrySafe = !effectiveIsWrite || bytesWritten === 0;
      if (!responseReceived && !res.headersSent && attempt < maxRetries && canRetrySafe && isRetryableUpstreamSocketError(err)) {
        if (typeof onRetry === 'function') {
          try { onRetry({ attempt: attempt + 1, error: err, method: upperMethod, path: upstreamPath, bytesWritten }); } catch {}
        }
        attemptForward(attempt + 1);
        return;
      }
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: `PostgREST upstream unavailable: ${err.message}` }));
      } else {
        res.destroy?.();
      }
    });

    if (bodyLen > 0) {
      proxyReq.end(safeBodyBuffer);
    } else {
      proxyReq.end();
    }
  };

  attemptForward(0);
}

const defaultRuntimeState = {
  selectedMode: 'LEGACY',
  effectiveSource: 'legacy',
  activeWriter: 'legacy',
  writerEpoch: 1,
  syncLock: null,
  maintenanceSyncing: false,
  updatedAt: null,
};

function cloneRuntimeState(src = defaultRuntimeState) {
  return {
    selectedMode: String(src?.selectedMode || 'LEGACY').toUpperCase(),
    effectiveSource: String(src?.effectiveSource || 'legacy').toLowerCase(),
    activeWriter: String(src?.activeWriter || 'legacy').toLowerCase(),
    writerEpoch: Number.isFinite(Number(src?.writerEpoch)) && Number(src.writerEpoch) >= 1
      ? Math.floor(Number(src.writerEpoch))
      : 1,
    syncLock: src?.syncLock && typeof src.syncLock === 'object' ? { ...src.syncLock } : null,
    maintenanceSyncing: Boolean(src?.maintenanceSyncing),
    updatedAt: typeof src?.updatedAt === 'string' && src.updatedAt ? src.updatedAt : null,
  };
}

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
  return cloneRuntimeState(defaultRuntimeState);
}

export function getProxyRuntimeState(serverInstance = null) {
  if (serverInstance && typeof serverInstance.getRuntimeState === 'function') {
    return serverInstance.getRuntimeState();
  }
  return cloneRuntimeState(defaultRuntimeState);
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
  if (!patch || typeof patch !== 'object') return false;

  const hasEpoch =
    patch.writerEpoch !== undefined &&
    patch.writerEpoch !== null &&
    patch.writerEpoch !== '' &&
    typeof patch.writerEpoch !== 'boolean' &&
    Number.isFinite(Number(patch.writerEpoch));

  if (hasEpoch) {
    const patchEpoch = Math.floor(Number(patch.writerEpoch));
    const currEpoch = Number(targetState.writerEpoch || 0);
    if (patchEpoch < currEpoch) {
      return false;
    }
    if (
      patchEpoch === currEpoch &&
      typeof patch.updatedAt === 'string' &&
      patch.updatedAt &&
      typeof targetState.updatedAt === 'string' &&
      targetState.updatedAt
    ) {
      const patchMs = Date.parse(patch.updatedAt);
      const currMs = Date.parse(targetState.updatedAt);
      if (Number.isFinite(patchMs) && Number.isFinite(currMs) && patchMs < currMs) {
        return false;
      }
    }
    if (patchEpoch >= 1) {
      targetState.writerEpoch = patchEpoch;
    }
  }

  if (typeof patch.selectedMode === 'string' && patch.selectedMode) {
    targetState.selectedMode = patch.selectedMode.toUpperCase();
  }
  if (typeof patch.effectiveSource === 'string' && patch.effectiveSource) {
    targetState.effectiveSource = patch.effectiveSource.toLowerCase();
  }
  if (typeof patch.activeWriter === 'string' && patch.activeWriter) {
    targetState.activeWriter = patch.activeWriter.toLowerCase();
  }
  if ('syncLock' in patch) {
    targetState.syncLock = patch.syncLock && typeof patch.syncLock === 'object' ? { ...patch.syncLock } : null;
  }
  if (typeof patch.updatedAt === 'string' && patch.updatedAt) {
    targetState.updatedAt = patch.updatedAt;
  }
  return true;
}

export function createPostgrestProxyServer({
  expectedKey = process.env.SUPABASE_KEY || '',
  upstreamHost = UPSTREAM_HOST,
  upstreamPort = UPSTREAM_PORT,
  nodeRole = resolveNodeRole(),
  initialState = null,
  onWriteCommitted = null,
  onStateRefreshRequested = null,
  now = () => Date.now(),
  stateRefreshThrottleMs = 500,
  activeStateStaleMs = Number(process.env.POSTGREST_ACTIVE_STATE_STALE_MS || 15_000),
} = {}) {
  const cleanRole = String(nodeRole || 'legacy').trim().toLowerCase();
  const nowFn = typeof now === 'function' ? now : () => Date.now();
  const refreshThrottleMs =
    Number.isFinite(Number(stateRefreshThrottleMs)) && Number(stateRefreshThrottleMs) >= 0
      ? Number(stateRefreshThrottleMs)
      : 500;
  const activeStaleMs =
    Number.isFinite(Number(activeStateStaleMs)) && Number(activeStateStaleMs) >= 0
      ? Number(activeStateStaleMs)
      : 15_000;
  const runtimeState = cloneRuntimeState(
    initialState && typeof initialState === 'object' ? initialState : defaultRuntimeState,
  );
  let inFlightStateRefresh = null;
  let lastStateRefreshAt = -Infinity;

  const refreshRuntimeStateLive = async ({
    bypassThrottle = false,
    throwOnError = false,
    throttleMs = refreshThrottleMs,
  } = {}) => {
    if (typeof onStateRefreshRequested !== 'function') return null;
    if (inFlightStateRefresh && !bypassThrottle) {
      return inFlightStateRefresh;
    }
    const nowMs = nowFn();
    const effectiveThrottleMs =
      Number.isFinite(Number(throttleMs)) && Number(throttleMs) >= 0
        ? Number(throttleMs)
        : refreshThrottleMs;
    if (!bypassThrottle && nowMs - lastStateRefreshAt < effectiveThrottleMs) {
      return null;
    }
    lastStateRefreshAt = nowMs;
    const run = Promise.resolve()
      .then(() => onStateRefreshRequested())
      .then((refreshed) => {
        if (refreshed && typeof refreshed === 'object') {
          applyControlStatePatch(runtimeState, refreshed);
        }
        return refreshed;
      })
      .finally(() => {
        lastStateRefreshAt = nowFn();
        if (inFlightStateRefresh === run) {
          inFlightStateRefresh = null;
        }
      });
    inFlightStateRefresh = run;
    if (throwOnError) return run;
    return run.catch(() => null);
  };

  const serverUpstreamAgent = resolveUpstreamAgentForHost(upstreamHost);

  const server = http.createServer(async (req, res) => {
    const reqUrl = String(req.url || '/');
    const upperMethod = String(req.method || 'GET').trim().toUpperCase();

    if (upperMethod === 'GET' && (reqUrl === '/health' || reqUrl === '/_health')) {
      if (
        typeof onStateRefreshRequested === 'function' &&
        nowFn() - lastStateRefreshAt >= activeStaleMs
      ) {
        void refreshRuntimeStateLive({ throttleMs: activeStaleMs });
      }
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
          if (applyControlStatePatch(runtimeState, body.state)) {
            lastStateRefreshAt = nowFn();
          }
        }
        if (body.refreshDbState || body.reloadDbState) {
          const refreshed = onStateRefreshRequested
            ? await refreshRuntimeStateLive({ bypassThrottle: true, throwOnError: true })
            : await refreshDbControlState(true);
          if (!onStateRefreshRequested && refreshed && typeof refreshed === 'object') {
            applyControlStatePatch(runtimeState, refreshed);
          }
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, state: cloneRuntimeState(runtimeState) }));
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

    const isInternalSync = isInternalSyncHeaderPresent(req.headers);
    const isWriteRequest = WRITE_METHODS.has(upperMethod);
    let fenceReason = getWriteFenceBlockReason(upperMethod, req.headers, runtimeState, cleanRole);
    const canRefreshLive =
      !runtimeState.maintenanceSyncing &&
      !isLockActiveForNode(runtimeState.syncLock, cleanRole) &&
      typeof onStateRefreshRequested === 'function';
    const isStaleActiveWrite =
      !fenceReason &&
      isWriteRequest &&
      !isInternalSync &&
      nowFn() - lastStateRefreshAt >= activeStaleMs;
    if (canRefreshLive && (fenceReason?.code === 'NOT_ACTIVE_WRITER' || isStaleActiveWrite)) {
      await refreshRuntimeStateLive({
        throttleMs: isStaleActiveWrite ? activeStaleMs : refreshThrottleMs,
      });
      fenceReason = getWriteFenceBlockReason(upperMethod, req.headers, runtimeState, cleanRole);
    }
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

    const upstreamPath = rewriteSupabaseRestPath(reqUrl);
    const headers = { ...req.headers, host: `${upstreamHost}:${upstreamPort}` };
    // Strip cloud Supabase JWT / internal / hop-by-hop headers before forwarding to PostgREST
    delete headers['authorization'];
    delete headers['apikey'];
    delete headers['x-sumi-sync-internal'];
    delete headers['connection'];
    delete headers['transfer-encoding'];

    let bodyBuffer;
    try {
      bodyBuffer = await bufferProxyRequestBody(req);
    } catch (err) {
      if (!res.headersSent) {
        const status = err?.status || 400;
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: err?.message || 'REQUEST_BODY_ERROR' }));
      }
      return;
    }

    forwardBufferedPostgrestRequest({
      upstreamHost,
      upstreamPort,
      upstreamPath,
      method: upperMethod,
      headers,
      bodyBuffer,
      agent: serverUpstreamAgent,
      maxRetries: 1,
      res,
      onWriteCommitted,
      isWriteRequest,
      isInternalSync,
    });
  });

  server.upstreamAgent = serverUpstreamAgent;

  server.setMaintenanceMode = (flag) => {
    runtimeState.maintenanceSyncing = Boolean(flag);
    return cloneRuntimeState(runtimeState);
  };
  server.setControlState = (nextState) => {
    if (applyControlStatePatch(runtimeState, nextState)) {
      lastStateRefreshAt = nowFn();
    }
    return cloneRuntimeState(runtimeState);
  };
  server.getRuntimeState = () => cloneRuntimeState(runtimeState);

  return server;
}

export function isProxySyncLoopsDisabled(env = process.env) {
  return String(env?.DISABLE_PROXY_SYNC_LOOPS || '').trim() === '1';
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
  const disableProxySyncLoops = isProxySyncLoopsDisabled();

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
      if (disableProxySyncLoops) {
        console.log('[PostgREST Proxy] Sync loops delegated to backend (DISABLE_PROXY_SYNC_LOOPS=1)');
      } else {
        startDbSyncLoops({ nodeRole });
      }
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
    loopbackUpstreamAgent.destroy();
    defaultUpstreamAgent.destroy();
    server.close(() => process.exit(0));
  };
  process.once('SIGTERM', gracefulShutdown);
  process.once('SIGINT', gracefulShutdown);
}
