export const NODES = {
  tuf: 'https://tuf.thodong.com',
  legacy: 'https://legacy.thodong.com',
  render: 'https://sumi-profile-backend.onrender.com',
};

export const DB_HEALTH_SOURCES = {
  legacy: {
    healthUrl: 'https://supa.thodong.com/health',
    restUrl: 'https://supa.thodong.com/rest/v1/users?select=user_id&limit=1',
  },
  tuf: {
    healthUrl: 'https://tuf-supa.thodong.com/health',
    restUrl: 'https://tuf-supa.thodong.com/rest/v1/users?select=user_id&limit=1',
  },
  supa: {
    healthUrl: null,
    restUrl: 'https://lfvtysacdoadtvskqgkt.supabase.co/rest/v1/users?select=user_id&limit=1',
  },
};

export const MODE_CHAINS = {
  TUF: ['tuf', 'legacy', 'render'],
  LEGACY: ['legacy', 'render'],
  RENDER: ['render'],
  HYBRID: ['render', 'tuf', 'legacy'],
  AUTO: ['tuf', 'legacy', 'render'],
  GAMING_MODE: ['legacy', 'render'],
  LEGACY_ONLY: ['legacy', 'render'],
  RENDER_ONLY: ['render'],
};

export const DB_SOURCE_CHAINS = {
  LEGACY: ['legacy', 'tuf', 'supa'],
  TUF: ['tuf', 'supa'],
  SUPA: ['supa'],
};

const VALID_DB_SOURCES = new Set(['legacy', 'tuf', 'supa']);
const VALID_WATERMARK_KEYS = ['legacy', 'tuf', 'supa', 'tufMirroredToSupa'];
const MAX_LOCK_TTL_MS = 45_000;
const DB_PROBE_TIMEOUT_MS = 1800;

const HEAVY_HOME_PREFIXES = [
  '/api/profile/',
  '/api/rank/',
  '/api/battle',
  '/battle/',
  '/api/vein/',
  '/api/bet/card/',
  '/api/dungeon/boss-preview/',
  '/dungeon/boss-loadout/',
  '/api/wiki/pet/',
  '/api/wiki/item/',
  '/api/wiki/domain/',
  '/api/wiki/chart/',
  '/api/frames/bond-preview',
  '/api/shop/frame-preview/',
  '/api/explorer/map',
  '/assets/',
];

const FAILOVER_STATUSES = new Set([502, 503, 521, 522, 523, 524, 530]);
const fallbackEngineByEnv = new WeakMap();
const ROUTING_MODE_CACHE_TTL_MS = 5000;
let cachedRoutingMode = null;

export function __resetRoutingModeCacheForTest() {
  cachedRoutingMode = null;
}

const EDGE_IMAGE_CACHE_PREFIXES = [
  '/api/bet/card/',
  '/api/battle/report/',
  '/api/vein/battle/',
  '/api/dungeon/boss-preview/',
];

function isEdgeCacheableImageRoute(pathname = '') {
  return EDGE_IMAGE_CACHE_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

export function isHeavyHomeRoute(pathname = '') {
  return HEAVY_HOME_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

export function resolveRouteChain(mode, pathname = '') {
  const normalized = String(mode || 'HYBRID').toUpperCase();
  if (normalized === 'TUF' || normalized === 'LEGACY' || normalized === 'RENDER') {
    return [...MODE_CHAINS[normalized]];
  }
  const heavy = isHeavyHomeRoute(pathname);
  if (normalized === 'HYBRID') {
    return heavy ? ['tuf', 'legacy', 'render'] : ['render', 'tuf', 'legacy'];
  }
  if ((normalized === 'GAMING_MODE' || normalized === 'LEGACY_ONLY') && !heavy) {
    return ['render', 'legacy'];
  }
  return [...(MODE_CHAINS[normalized] || MODE_CHAINS.HYBRID)];
}

export function createDefaultControlState(nowMs = Date.now()) {
  return {
    selectedMode: 'LEGACY',
    effectiveSource: 'legacy',
    activeWriter: 'legacy',
    writerEpoch: 1,
    syncLock: null,
    syncWatermarks: {
      legacy: 0,
      tuf: 0,
      supa: 0,
      tufMirroredToSupa: 0,
    },
    updatedAt: new Date(nowMs).toISOString(),
  };
}

function cloneState(state) {
  return {
    selectedMode: state.selectedMode,
    effectiveSource: state.effectiveSource,
    activeWriter: state.activeWriter,
    writerEpoch: state.writerEpoch,
    syncLock: state.syncLock ? { ...state.syncLock } : null,
    syncWatermarks: {
      legacy: Number(state.syncWatermarks?.legacy || 0),
      tuf: Number(state.syncWatermarks?.tuf || 0),
      supa: Number(state.syncWatermarks?.supa || 0),
      tufMirroredToSupa: Number(state.syncWatermarks?.tufMirroredToSupa || 0),
    },
    updatedAt: state.updatedAt,
  };
}

function parseNonNegativeWatermark(rawVal) {
  if (typeof rawVal === 'number') {
    return Number.isFinite(rawVal) && rawVal >= 0 ? rawVal : null;
  }
  if (typeof rawVal === 'string') {
    const trimmed = rawVal.trim();
    if (!trimmed) return null;
    const num = Number(trimmed);
    return Number.isFinite(num) && num >= 0 ? num : null;
  }
  return null;
}

function applyWatermarkUpdates(targetWatermarks, wmInput) {
  if (!wmInput || typeof wmInput !== 'object' || Array.isArray(wmInput)) {
    return false;
  }
  for (const key of VALID_WATERMARK_KEYS) {
    const parsed = parseNonNegativeWatermark(wmInput[key]);
    if (parsed !== null) {
      targetWatermarks[key] = parsed;
    }
  }
  return true;
}

function asPlainObject(val) {
  return val && typeof val === 'object' && !Array.isArray(val) ? val : {};
}

export async function parseJsonObjectBody(request) {
  let rawText;
  try {
    rawText = await request.text();
  } catch {
    return { ok: false, error: 'INVALID_JSON_BODY' };
  }
  if (!rawText || !rawText.trim()) {
    return { ok: true, body: {} };
  }
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'INVALID_JSON_BODY' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'INVALID_JSON_BODY' };
  }
  return { ok: true, body: parsed };
}

function normalizeControlState(raw, nowMs = Date.now()) {
  const base = createDefaultControlState(nowMs);
  if (!raw || typeof raw !== 'object') return base;
  const selectedMode = DB_SOURCE_CHAINS[String(raw.selectedMode || '').toUpperCase()]
    ? String(raw.selectedMode).toUpperCase()
    : base.selectedMode;
  const effectiveSource = VALID_DB_SOURCES.has(String(raw.effectiveSource || '').toLowerCase())
    ? String(raw.effectiveSource).toLowerCase()
    : base.effectiveSource;
  const activeWriter = VALID_DB_SOURCES.has(String(raw.activeWriter || '').toLowerCase())
    ? String(raw.activeWriter).toLowerCase()
    : base.activeWriter;
  const writerEpoch = Number.isFinite(Number(raw.writerEpoch)) && Number(raw.writerEpoch) >= 1
    ? Math.floor(Number(raw.writerEpoch))
    : base.writerEpoch;
  const syncLock = raw.syncLock && typeof raw.syncLock === 'object'
    ? {
        owner: String(raw.syncLock.owner || 'legacy').toLowerCase(),
        reason: String(raw.syncLock.reason || 'CATCHUP_IN_PROGRESS'),
        startedAt: raw.syncLock.startedAt || new Date(nowMs).toISOString(),
        expiresAt: raw.syncLock.expiresAt || new Date(nowMs + MAX_LOCK_TTL_MS).toISOString(),
      }
    : null;
  const syncWatermarks = { ...base.syncWatermarks };
  applyWatermarkUpdates(syncWatermarks, raw.syncWatermarks);
  return {
    selectedMode,
    effectiveSource,
    activeWriter,
    writerEpoch,
    syncLock,
    syncWatermarks,
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : base.updatedAt,
  };
}

export function createControlStateEngine(storageAdapter, options = {}) {
  const nowFn = typeof options.now === 'function' ? options.now : () => Date.now();
  let queue = Promise.resolve();

  function serialize(fn) {
    const run = queue.then(fn, fn);
    queue = run.catch(() => {});
    return run;
  }

  async function loadState() {
    const nowMs = nowFn();
    const raw = await storageAdapter.get('db_control_state');
    const state = normalizeControlState(raw, nowMs);
    let dirty = !raw;
    if (state.syncLock?.expiresAt) {
      const expMs = Date.parse(state.syncLock.expiresAt);
      if (Number.isFinite(expMs) && nowMs >= expMs) {
        state.syncLock = null;
        state.updatedAt = new Date(nowMs).toISOString();
        dirty = true;
      }
    }
    if (dirty) {
      await storageAdapter.put('db_control_state', state);
    }
    return state;
  }

  async function saveState(state) {
    await storageAdapter.put('db_control_state', state);
    return cloneState(state);
  }

  async function getDbState() {
    return serialize(async () => cloneState(await loadState()));
  }

  async function getRoutingMode() {
    return serialize(async () => {
      const stored = await storageAdapter.get('routing_mode');
      const mode = typeof stored === 'string'
        ? stored.toUpperCase()
        : (stored && typeof stored.mode === 'string' ? stored.mode.toUpperCase() : null);
      if (mode && MODE_CHAINS[mode]) {
        return { mode, explicit: true };
      }
      return { mode: null, explicit: false };
    });
  }

  async function setRoutingMode(mode) {
    return serialize(async () => {
      const nextMode = String(mode || '').toUpperCase();
      if (!MODE_CHAINS[nextMode]) {
        return { ok: false, status: 400, error: 'INVALID_MODE' };
      }
      await storageAdapter.put('routing_mode', {
        mode: nextMode,
        updatedAt: new Date(nowFn()).toISOString(),
      });
      return { ok: true, mode: nextMode, chain: resolveRouteChain(nextMode, '/health') };
    });
  }

  async function setMode(rawPayload = {}) {
    const payload = asPlainObject(rawPayload);
    return serialize(async () => {
      const state = await loadState();
      const nextMode = String(payload.mode ?? payload.selectedMode ?? '').toUpperCase();
      if (!DB_SOURCE_CHAINS[nextMode]) {
        return { ok: false, status: 400, error: 'INVALID_DB_MODE', state: cloneState(state) };
      }
      const nowIso = new Date(nowFn()).toISOString();
      const targetSource = nextMode.toLowerCase();

      // Keep writes pinned off legacy while legacy catch-up lock is active
      if (nextMode === 'LEGACY' && state.syncLock?.owner === 'legacy') {
        state.selectedMode = 'LEGACY';
        if (state.activeWriter === 'legacy') {
          state.activeWriter = 'tuf';
          state.effectiveSource = 'tuf';
          state.writerEpoch += 1;
        }
        state.updatedAt = nowIso;
        return { ok: true, state: await saveState(state) };
      }

      const writerChanged = targetSource !== state.activeWriter;
      state.selectedMode = nextMode;
      state.activeWriter = targetSource;
      state.effectiveSource = targetSource;
      if (writerChanged) {
        state.writerEpoch += 1;
      }
      state.updatedAt = nowIso;
      return { ok: true, state: await saveState(state) };
    });
  }

  async function reportFailoverWithMeta(rawPayload = {}) {
    const payload = asPlainObject(rawPayload);
    return serialize(async () => {
      const state = await loadState();
      const reporter = String(payload.reporter || '').toLowerCase();
      const failedSource = String(payload.failedSource || state.activeWriter || '').toLowerCase();
      const probeOk = payload.probeOk;

      // Review Focus #3: never demote healthy primary on lone Render timeout or verified probeOk
      if (probeOk === true) {
        return { ok: true, applied: false, reason: 'PRIMARY_PROBE_HEALTHY', state: cloneState(state) };
      }
      if (reporter === 'render' && probeOk !== false) {
        return { ok: true, applied: false, reason: 'RENDER_UNVERIFIED_FAILOVER_REJECTED', state: cloneState(state) };
      }
      if (!VALID_DB_SOURCES.has(failedSource) || failedSource !== state.activeWriter) {
        return { ok: true, applied: false, reason: 'STALE_OR_NON_ACTIVE_SOURCE', state: cloneState(state) };
      }

      const lockedOwner = state.syncLock?.owner || null;
      const chain = DB_SOURCE_CHAINS[state.selectedMode] || DB_SOURCE_CHAINS.LEGACY;
      const idx = chain.indexOf(failedSource);
      const afterFailed = idx >= 0 ? chain.slice(idx + 1) : [];
      const defaultIdx = DB_SOURCE_CHAINS.LEGACY.indexOf(failedSource);
      const defaultAfter = defaultIdx >= 0 ? DB_SOURCE_CHAINS.LEGACY.slice(defaultIdx + 1) : [];
      let nextSource = afterFailed.find((s) => s !== lockedOwner)
        || defaultAfter.find((s) => s !== lockedOwner)
        || null;

      const requestedFallback = String(payload.fallbackSource || payload.targetSource || '').toLowerCase();
      if (
        VALID_DB_SOURCES.has(requestedFallback)
        && requestedFallback !== failedSource
        && requestedFallback !== lockedOwner
        && (chain.includes(requestedFallback) || state.selectedMode === 'LEGACY')
      ) {
        nextSource = requestedFallback;
      }

      if (!nextSource) {
        return { ok: true, applied: false, reason: 'NO_FALLBACK_AVAILABLE', state: cloneState(state) };
      }

      state.activeWriter = nextSource;
      state.effectiveSource = nextSource;
      state.writerEpoch += 1;
      state.updatedAt = new Date(nowFn()).toISOString();
      return { ok: true, applied: true, reason: 'FAILOVER_APPLIED', state: await saveState(state) };
    });
  }

  async function reportFailover(payload = {}) {
    const res = await reportFailoverWithMeta(payload);
    return res.state;
  }

  async function acquireLock(rawPayload = {}) {
    const payload = asPlainObject(rawPayload);
    return serialize(async () => {
      const state = await loadState();
      const owner = String(payload.owner || 'legacy').toLowerCase();
      if (!VALID_DB_SOURCES.has(owner)) {
        return { ok: false, status: 400, error: 'INVALID_LOCK_OWNER', state: cloneState(state) };
      }
      if (state.syncLock && state.syncLock.owner !== owner) {
        return { ok: false, status: 409, error: 'SYNC_LOCK_HELD', state: cloneState(state) };
      }
      const nowMs = nowFn();
      const rawTtl = Number(payload.ttlMs);
      const ttlMs = Number.isFinite(rawTtl) && rawTtl > 0
        ? Math.min(rawTtl, MAX_LOCK_TTL_MS)
        : MAX_LOCK_TTL_MS;
      state.syncLock = {
        owner,
        reason: String(payload.reason || 'CATCHUP_IN_PROGRESS'),
        startedAt: state.syncLock?.startedAt || new Date(nowMs).toISOString(),
        expiresAt: new Date(nowMs + ttlMs).toISOString(),
      };
      if (state.activeWriter === owner) {
        const nextWriter = owner === 'legacy' ? 'tuf' : 'supa';
        state.activeWriter = nextWriter;
        state.effectiveSource = nextWriter;
        state.writerEpoch += 1;
      } else if (state.effectiveSource === owner) {
        state.effectiveSource = state.activeWriter;
      }
      state.updatedAt = new Date(nowMs).toISOString();
      return { ok: true, state: await saveState(state) };
    });
  }

  async function releaseLock(rawPayload = {}) {
    const payload = asPlainObject(rawPayload);
    return serialize(async () => {
      const state = await loadState();
      const owner = typeof payload.owner === 'string' && payload.owner.trim()
        ? payload.owner.trim().toLowerCase()
        : null;
      const isForced = payload.force === true;
      if (state.syncLock && !isForced && (!owner || state.syncLock.owner !== owner)) {
        return { ok: false, status: 409, error: 'SYNC_LOCK_OWNER_MISMATCH', state: cloneState(state) };
      }
      state.syncLock = null;

      const restoreWriter = String(
        payload.restoreWriter ?? payload.nextActiveWriter ?? payload.restoreSource ?? '',
      ).toLowerCase();
      if (VALID_DB_SOURCES.has(restoreWriter)) {
        if (restoreWriter !== state.activeWriter) {
          state.writerEpoch += 1;
        }
        state.activeWriter = restoreWriter;
        const explicitEffective = String(payload.nextEffectiveSource || '').toLowerCase();
        state.effectiveSource = VALID_DB_SOURCES.has(explicitEffective) ? explicitEffective : restoreWriter;
      }

      const wmInput = payload.syncWatermarks || payload.watermarks;
      if (wmInput !== undefined) {
        applyWatermarkUpdates(state.syncWatermarks, wmInput);
      }

      state.updatedAt = new Date(nowFn()).toISOString();
      return { ok: true, state: await saveState(state) };
    });
  }

  async function updateWatermarks(rawPayload = {}) {
    const payload = asPlainObject(rawPayload);
    return serialize(async () => {
      const state = await loadState();
      const wmInput = payload.syncWatermarks ?? payload.watermarks ?? payload;
      if (!applyWatermarkUpdates(state.syncWatermarks, wmInput)) {
        return { ok: false, status: 400, error: 'INVALID_WATERMARKS', state: cloneState(state) };
      }
      state.updatedAt = new Date(nowFn()).toISOString();
      return { ok: true, state: await saveState(state) };
    });
  }

  async function applyDbAction(action, payload = {}) {
    switch (action) {
      case 'setMode':
        return setMode(payload);
      case 'reportFailover':
        return reportFailoverWithMeta(payload);
      case 'acquireLock':
        return acquireLock(payload);
      case 'releaseLock':
        return releaseLock(payload);
      case 'updateWatermarks':
        return updateWatermarks(payload);
      default:
        return { ok: false, status: 400, error: 'INVALID_ACTION', state: await getDbState() };
    }
  }

  return {
    getDbState,
    getRoutingMode,
    setRoutingMode,
    setMode,
    reportFailover,
    reportFailoverWithMeta,
    acquireLock,
    releaseLock,
    updateWatermarks,
    applyDbAction,
  };
}

export function createInMemoryControlState(initialState = undefined, options = {}) {
  const map = new Map();
  if (initialState && typeof initialState === 'object') {
    const nowMs = typeof options.now === 'function' ? options.now() : Date.now();
    map.set('db_control_state', normalizeControlState(initialState, nowMs));
  }
  return createControlStateEngine(
    {
      get: async (k) => map.get(k) ?? null,
      put: async (k, v) => {
        map.set(k, v);
      },
    },
    options,
  );
}

function getControlClient(env) {
  if (env?.SUMI_CONTROL_DO && typeof env.SUMI_CONTROL_DO.idFromName === 'function') {
    const stub = env.SUMI_CONTROL_DO.get(env.SUMI_CONTROL_DO.idFromName('global'));
    if (typeof stub.getDbState === 'function') {
      return stub;
    }
    if (typeof stub.fetch === 'function') {
      return {
        getDbState: async () => (await stub.fetch('https://do.internal/db-state')).json(),
        getRoutingMode: async () => (await stub.fetch('https://do.internal/routing-mode')).json(),
        setRoutingMode: async (mode) => (
          await stub.fetch('https://do.internal/routing-mode', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ mode }),
          })
        ).json(),
        applyDbAction: async (action, payload) => (
          await stub.fetch('https://do.internal/db-action', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action, payload }),
          })
        ).json(),
      };
    }
  }

  if (env?.CONTROL_STATE && typeof env.CONTROL_STATE.getDbState === 'function') {
    return env.CONTROL_STATE;
  }

  if (env && typeof env === 'object') {
    const cached = fallbackEngineByEnv.get(env);
    if (cached) return cached;

    if (env.SUMI_ROUTER_KV && typeof env.SUMI_ROUTER_KV.get === 'function') {
      const kvEngine = createControlStateEngine({
        get: async (k) => {
          const kvKey = k === 'routing_mode' ? 'ROUTING_MODE' : 'DB_CONTROL_STATE';
          const val = await env.SUMI_ROUTER_KV.get(kvKey, kvKey === 'ROUTING_MODE' ? { cacheTtl: 30 } : undefined);
          if (!val) return null;
          if (kvKey === 'ROUTING_MODE') return { mode: String(val).toUpperCase() };
          try {
            return typeof val === 'string' ? JSON.parse(val) : val;
          } catch {
            return null;
          }
        },
        put: async (k, v) => {
          if (typeof env.SUMI_ROUTER_KV.put !== 'function') return;
          if (k === 'routing_mode') {
            await env.SUMI_ROUTER_KV.put('ROUTING_MODE', v?.mode || String(v));
          } else {
            await env.SUMI_ROUTER_KV.put('DB_CONTROL_STATE', JSON.stringify(v));
          }
        },
      });
      fallbackEngineByEnv.set(env, kvEngine);
      return kvEngine;
    }

    const memEngine = createInMemoryControlState();
    fallbackEngineByEnv.set(env, memEngine);
    return memEngine;
  }

  return createInMemoryControlState();
}

async function verifyBearerSecret(request, expectedSecret) {
  const cleanExpected = String(expectedSecret || '').trim();
  if (!cleanExpected) return false;
  const auth = String(request.headers.get('Authorization') || '').trim();
  const match = /^Bearer\s+(.+)$/i.exec(auth);
  if (!match) return false;
  const provided = match[1].trim();
  const encoder = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(provided)),
    crypto.subtle.digest('SHA-256', encoder.encode(cleanExpected)),
  ]);
  if (typeof crypto.subtle.timingSafeEqual === 'function') {
    return crypto.subtle.timingSafeEqual(hashA, hashB);
  }
  const bytesA = new Uint8Array(hashA);
  const bytesB = new Uint8Array(hashB);
  let diff = 0;
  for (let i = 0; i < bytesA.length; i += 1) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

function classifyHttpWarnReason(status, networkOrTimeout = false, isDb = false) {
  if (status === 503) return isDb ? 'POSTGRES_OFF' : 'SERVICE_UNAVAILABLE';
  if (networkOrTimeout || status === 0 || status === 530 || status === 502 || (status >= 520 && status <= 529)) {
    return 'MAY_TAT_KHONG_PHAN_HOI';
  }
  if (status >= 400) return `HTTP_${status}`;
  return null;
}

async function fetchWithTimeout(url, init, timeoutMs = 600) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function safeTimedProbe(url, headers = {}, timeoutMs = DB_PROBE_TIMEOUT_MS) {
  const t0 = Date.now();
  try {
    const res = await fetchWithTimeout(url, { method: 'GET', headers }, timeoutMs);
    await res.body?.cancel?.().catch(() => {});
    return { ok: res.ok, status: res.status, ms: Date.now() - t0, networkOrTimeout: false };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      ms: Date.now() - t0,
      networkOrTimeout: true,
      reason: err?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERROR',
    };
  }
}

export async function probeDbSource(sourceKey, env = {}, timeoutMs = DB_PROBE_TIMEOUT_MS) {
  const cfg = DB_HEALTH_SOURCES[sourceKey];
  if (!cfg) {
    return { ok: false, status: 400, ms: 0, warnReason: 'INVALID_SOURCE' };
  }
  const dbKey = String(env.SUPABASE_HEALTH_APIKEY || env.SUPABASE_KEY || '').trim();
  const restHeaders = dbKey ? { apikey: dbKey, Authorization: `Bearer ${dbKey}` } : {};
  const t0 = Date.now();

  if (cfg.healthUrl) {
    const probes = [safeTimedProbe(cfg.healthUrl, {}, timeoutMs)];
    if (dbKey) {
      probes.push(safeTimedProbe(cfg.restUrl, restHeaders, timeoutMs));
    }
    const [healthRes, restRes] = await Promise.all(probes);
    const totalMs = Math.max(healthRes.ms, restRes?.ms || 0, Date.now() - t0);
    if (!healthRes.ok) {
      return {
        ok: false,
        status: healthRes.status,
        ms: totalMs,
        warnReason: classifyHttpWarnReason(healthRes.status, healthRes.networkOrTimeout, true),
      };
    }
    if (restRes && !restRes.ok) {
      return {
        ok: false,
        status: restRes.status,
        ms: totalMs,
        warnReason: classifyHttpWarnReason(restRes.status, restRes.networkOrTimeout, true),
      };
    }
    return {
      ok: true,
      status: restRes ? restRes.status : healthRes.status,
      ms: totalMs,
      warnReason: null,
    };
  }

  const restRes = await safeTimedProbe(cfg.restUrl, restHeaders, timeoutMs);
  return {
    ok: restRes.ok,
    status: restRes.status,
    ms: restRes.ms,
    warnReason: restRes.ok ? null : classifyHttpWarnReason(restRes.status, restRes.networkOrTimeout, true),
  };
}

function fanOutDbStateRefresh(env, state) {
  const payload = JSON.stringify({ source: 'sumi-api-router', state });
  const headers = { 'Content-Type': 'application/json' };
  if (env?.BACKEND_API_KEY) headers['x-api-key'] = env.BACKEND_API_KEY;
  if (env?.SYNC_API_KEY) headers['x-sync-key'] = env.SYNC_API_KEY;
  if (env?.ROUTER_ADMIN_SECRET) headers.Authorization = `Bearer ${env.ROUTER_ADMIN_SECRET}`;

  return Promise.allSettled(
    Object.values(NODES).map(async (base) => {
      const res = await fetchWithTimeout(`${base}/api/admin/db-state-refresh`, {
        method: 'POST',
        headers,
        body: payload,
      }, 1500);
      await res.body?.cancel?.().catch(() => {});
      return res;
    }),
  );
}

function scheduleFanOut(env, ctx, state) {
  if (env?.DISABLE_FANOUT) return null;
  const promise = fanOutDbStateRefresh(env, state);
  if (ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(promise);
    return null;
  }
  return promise;
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...extraHeaders },
  });
}

const DISCORD_OAUTH_CALLBACK_URI = 'https://api.thodong.com/api/auth/discord/callback';
const WIKI_ORIGIN = 'https://wiki.thodong.com';
const OAUTH_STATE_TTL_MS = 600_000;
const SESSION_TTL_MS = 7 * 86400_000;

function isAllowedWikiCorsOrigin(origin) {
  if (!origin) return false;
  if (origin === WIKI_ORIGIN) return true;
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
}

function buildWikiCorsHeaders(request) {
  const origin = String(request?.headers?.get?.('Origin') || '').trim();
  if (!isAllowedWikiCorsOrigin(origin)) {
    return {};
  }
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin',
  };
}

function isWikiMePath(pathname = '') {
  return pathname === '/api/wiki/me' || pathname.startsWith('/api/wiki/me/');
}

function isWikiCorsPath(pathname = '') {
  return (
    pathname.startsWith('/api/auth/discord/')
    || isWikiMePath(pathname)
    || pathname === '/api/quanli/live-meta'
  );
}

function bytesToBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64url) {
  const norm = String(b64url || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = norm.length % 4 === 0 ? '' : '='.repeat(4 - (norm.length % 4));
  const bin = atob(norm + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function importEdgeHmacKey(secret, usages) {
  const cleanSecret = String(secret || '').trim();
  if (!cleanSecret) return null;
  const encoder = new TextEncoder();
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(cleanSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    usages,
  );
}

async function signEdgeToken(payload, secret) {
  const key = await importEdgeHmacKey(secret, ['sign']);
  if (!key) return null;
  const encoder = new TextEncoder();
  const payloadB64 = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const sigBuf = await crypto.subtle.sign('HMAC', key, encoder.encode(payloadB64));
  const sigB64 = bytesToBase64Url(new Uint8Array(sigBuf));
  return `${payloadB64}.${sigB64}`;
}

async function verifyEdgeToken(token, secret) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [payloadB64, sigB64] = parts;
  const key = await importEdgeHmacKey(secret, ['verify']);
  if (!key) return null;
  try {
    const encoder = new TextEncoder();
    const sigBytes = base64UrlToBytes(sigB64);
    const ok = await crypto.subtle.verify('HMAC', key, sigBytes, encoder.encode(payloadB64));
    if (!ok) return null;
    const payloadBytes = base64UrlToBytes(payloadB64);
    const decoded = new TextDecoder().decode(payloadBytes);
    const parsed = JSON.parse(decoded);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

async function signEdgeHmacHex(message, secret) {
  const key = await importEdgeHmacKey(secret, ['sign']);
  if (!key) return null;
  const encoder = new TextEncoder();
  const sigBuf = await crypto.subtle.sign('HMAC', key, encoder.encode(String(message || '')));
  const bytes = new Uint8Array(sigBuf);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function parseCookies(request) {
  const raw = String(request?.headers?.get?.('Cookie') || '');
  const out = {};
  if (!raw) return out;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!name) continue;
    try {
      out[name] = decodeURIComponent(val);
    } catch {
      out[name] = val;
    }
  }
  return out;
}

function sanitizeRelativeReturnTo(raw) {
  const s = String(raw || '').trim();
  if (/^\/(?!\/)[^\r\n\\]*$/.test(s)) return s;
  return '/me/';
}

async function readValidWikiSession(request, env) {
  const cookies = parseCookies(request);
  const rawToken = cookies.sumi_wiki_session;
  if (!rawToken) return null;
  const payload = await verifyEdgeToken(rawToken, env?.ROUTER_ADMIN_SECRET);
  if (!payload || !payload.sub || !Number.isFinite(Number(payload.exp)) || Number(payload.exp) <= Date.now()) {
    return null;
  }
  return payload;
}

function clearSessionCookieHeader() {
  return 'sumi_wiki_session=; HttpOnly; Secure; SameSite=Lax; Domain=.thodong.com; Path=/; Max-Age=0';
}

function clearOAuthStateCookieHeader() {
  return 'sumi_oauth_state=; HttpOnly; Secure; SameSite=Lax; Path=/api/auth/discord; Max-Age=0';
}

async function handleDiscordAuthRoute(request, url, env) {
  const corsHeaders = buildWikiCorsHeaders(request);
  const isOAuthConfigured = Boolean(
    env?.DISCORD_CLIENT_ID && env?.DISCORD_CLIENT_SECRET && env?.ROUTER_ADMIN_SECRET,
  );
  const isClientConfigured = Boolean(env?.DISCORD_CLIENT_ID && env?.DISCORD_CLIENT_SECRET);

  if (url.pathname === '/api/auth/discord/session' && request.method === 'GET') {
    const session = await readValidWikiSession(request, env);
    return jsonResponse(
      {
        ok: true,
        configured: isClientConfigured,
        authenticated: Boolean(session),
        user: session
          ? {
              id: session.sub,
              username: session.username,
              global_name: session.global_name || null,
              avatar: session.avatar || null,
            }
          : null,
      },
      200,
      { ...corsHeaders, 'Cache-Control': 'no-store' },
    );
  }

  if (url.pathname === '/api/auth/discord/login' && request.method === 'GET') {
    if (!isOAuthConfigured) {
      const accept = String(request.headers.get('Accept') || '');
      if (accept.includes('text/html')) {
        return new Response(null, {
          status: 302,
          headers: {
            Location: `${WIKI_ORIGIN}/me/?auth_error=not_configured`,
            'Cache-Control': 'no-store',
          },
        });
      }
      return jsonResponse(
        {
          ok: false,
          error: 'OAUTH_NOT_CONFIGURED',
          message: 'Discord OAuth2 chưa nạp Worker Secrets (DISCORD_CLIENT_ID / DISCORD_CLIENT_SECRET).',
        },
        503,
        { ...corsHeaders, 'Cache-Control': 'no-store' },
      );
    }

    const returnTo = sanitizeRelativeReturnTo(url.searchParams.get('return_to'));
    const stateToken = await signEdgeToken(
      { nonce: crypto.randomUUID(), ts: Date.now(), return_to: returnTo },
      env.ROUTER_ADMIN_SECRET,
    );
    const authorizeUrl = new URL('https://discord.com/oauth2/authorize');
    authorizeUrl.searchParams.set('client_id', String(env.DISCORD_CLIENT_ID));
    authorizeUrl.searchParams.set('response_type', 'code');
    authorizeUrl.searchParams.set('redirect_uri', DISCORD_OAUTH_CALLBACK_URI);
    authorizeUrl.searchParams.set('scope', 'identify');
    authorizeUrl.searchParams.set('state', stateToken);

    const headers = new Headers({
      Location: authorizeUrl.toString(),
      'Cache-Control': 'no-store',
    });
    headers.append(
      'Set-Cookie',
      `sumi_oauth_state=${encodeURIComponent(stateToken)}; HttpOnly; Secure; SameSite=Lax; Path=/api/auth/discord; Max-Age=600`,
    );
    return new Response(null, { status: 302, headers });
  }

  if (url.pathname === '/api/auth/discord/callback' && request.method === 'GET') {
    const redirectError = (code) => {
      const headers = new Headers({
        Location: `${WIKI_ORIGIN}/me/?auth_error=${encodeURIComponent(code)}`,
        'Cache-Control': 'no-store',
      });
      headers.append('Set-Cookie', clearOAuthStateCookieHeader());
      return new Response(null, { status: 302, headers });
    };

    if (!isOAuthConfigured) {
      return redirectError('not_configured');
    }
    if (url.searchParams.get('error')) {
      return redirectError('access_denied');
    }

    const code = String(url.searchParams.get('code') || '').trim();
    const stateParam = String(url.searchParams.get('state') || '').trim();
    const cookies = parseCookies(request);
    const cookieState = String(cookies.sumi_oauth_state || '').trim();

    if (!code || !stateParam || !cookieState || stateParam !== cookieState) {
      return redirectError('invalid_state');
    }

    const statePayload = await verifyEdgeToken(stateParam, env.ROUTER_ADMIN_SECRET);
    const ts = Number(statePayload?.ts);
    if (!statePayload || !Number.isFinite(ts) || Date.now() - ts > OAUTH_STATE_TTL_MS || Date.now() < ts - 30_000) {
      return redirectError('invalid_state');
    }

    const oauthFetch = env?.__OAUTH_FETCH || fetch;
    let tokenData;
    try {
      const tokenRes = await oauthFetch('https://discord.com/api/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: String(env.DISCORD_CLIENT_ID),
          client_secret: String(env.DISCORD_CLIENT_SECRET),
          grant_type: 'authorization_code',
          code,
          redirect_uri: DISCORD_OAUTH_CALLBACK_URI,
        }).toString(),
      });
      if (!tokenRes.ok) {
        await tokenRes.body?.cancel?.().catch(() => {});
        return redirectError('token_exchange_failed');
      }
      tokenData = await tokenRes.json();
    } catch {
      return redirectError('token_exchange_failed');
    }

    if (!tokenData?.access_token) {
      return redirectError('token_exchange_failed');
    }

    let user;
    try {
      const userRes = await oauthFetch('https://discord.com/api/users/@me', {
        method: 'GET',
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      if (!userRes.ok) {
        await userRes.body?.cancel?.().catch(() => {});
        return redirectError('user_fetch_failed');
      }
      user = await userRes.json();
    } catch {
      return redirectError('user_fetch_failed');
    }

    if (!user?.id) {
      return redirectError('user_fetch_failed');
    }

    const sessionToken = await signEdgeToken(
      {
        sub: String(user.id),
        username: String(user.username || ''),
        global_name: user.global_name || user.username || null,
        avatar: user.avatar || null,
        exp: Date.now() + SESSION_TTL_MS,
      },
      env.ROUTER_ADMIN_SECRET,
    );

    const safeReturnTo = sanitizeRelativeReturnTo(statePayload.return_to);
    const headers = new Headers({
      Location: `${WIKI_ORIGIN}${safeReturnTo}`,
      'Cache-Control': 'no-store',
    });
    headers.append(
      'Set-Cookie',
      `sumi_wiki_session=${encodeURIComponent(sessionToken)}; HttpOnly; Secure; SameSite=Lax; Domain=.thodong.com; Path=/; Max-Age=604800`,
    );
    headers.append('Set-Cookie', clearOAuthStateCookieHeader());
    return new Response(null, { status: 302, headers });
  }

  if (url.pathname === '/api/auth/discord/logout' && (request.method === 'POST' || request.method === 'GET')) {
    if (request.method === 'POST') {
      const headers = new Headers({
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        ...corsHeaders,
      });
      headers.append('Set-Cookie', clearSessionCookieHeader());
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
    }
    const headers = new Headers({
      Location: `${WIKI_ORIGIN}/me/`,
      'Cache-Control': 'no-store',
    });
    headers.append('Set-Cookie', clearSessionCookieHeader());
    return new Response(null, { status: 302, headers });
  }

  return null;
}

export async function resolveCurrentRoutingMode(env, control, { bypassCache = false, nowMs = Date.now() } = {}) {
  if (!bypassCache && cachedRoutingMode && nowMs < cachedRoutingMode.expiresAt) {
    return cachedRoutingMode.mode;
  }
  const doMode = await control.getRoutingMode();
  let resolved;
  if (doMode?.explicit && doMode.mode && MODE_CHAINS[doMode.mode]) {
    resolved = doMode.mode;
  } else {
    const kvMode = await env?.SUMI_ROUTER_KV?.get('ROUTING_MODE', { cacheTtl: 30 });
    const candidate = String(kvMode || env?.DEFAULT_MODE || 'HYBRID').toUpperCase();
    resolved = MODE_CHAINS[candidate] ? candidate : 'HYBRID';
  }
  cachedRoutingMode = { mode: resolved, expiresAt: nowMs + ROUTING_MODE_CACHE_TTL_MS };
  return resolved;
}

export async function handleRouterRequest(request, env = {}, ctx = undefined) {
  const url = new URL(request.url);

  if (request.method === 'OPTIONS' && isWikiCorsPath(url.pathname)) {
    return new Response(null, {
      status: 204,
      headers: buildWikiCorsHeaders(request),
    });
  }

  if (url.pathname.startsWith('/api/auth/discord/')) {
    const authRes = await handleDiscordAuthRoute(request, url, env);
    if (authRes) return authRes;
    return jsonResponse(
      { ok: false, error: 'NOT_FOUND' },
      404,
      { ...buildWikiCorsHeaders(request), 'Cache-Control': 'no-store' },
    );
  }

  const isWikiMeRoute = isWikiMePath(url.pathname);
  const isLiveMetaRoute = url.pathname === '/api/quanli/live-meta';
  let forwardedHeaders = request.headers;

  if (isWikiMeRoute) {
    const corsHeaders = buildWikiCorsHeaders(request);
    if (request.method !== 'GET') {
      return jsonResponse(
        { ok: false, error: 'METHOD_NOT_ALLOWED_READ_ONLY' },
        405,
        { ...corsHeaders, 'Cache-Control': 'no-store' },
      );
    }

    const session = await readValidWikiSession(request, env);
    if (!session) {
      return jsonResponse(
        {
          ok: false,
          authenticated: false,
          configured: Boolean(env?.DISCORD_CLIENT_ID && env?.DISCORD_CLIENT_SECRET),
          error: 'UNAUTHENTICATED',
        },
        401,
        { ...corsHeaders, 'Cache-Control': 'no-store' },
      );
    }

    const cleanHeaders = new Headers(request.headers);
    for (const key of [...cleanHeaders.keys()]) {
      if (key.toLowerCase().startsWith('x-sumi-wiki-')) {
        cleanHeaders.delete(key);
      }
    }

    const ts = String(Date.now());
    const sig = await signEdgeHmacHex(`${session.sub}:${ts}`, env?.ROUTER_ADMIN_SECRET);
    if (!sig) {
      return jsonResponse(
        {
          ok: false,
          authenticated: false,
          configured: false,
          error: 'AUTH_SECRET_MISSING',
        },
        503,
        { ...corsHeaders, 'Cache-Control': 'no-store' },
      );
    }

    cleanHeaders.set('x-sumi-wiki-user-id', String(session.sub));
    cleanHeaders.set('x-sumi-wiki-username', encodeURIComponent(String(session.username || '')));
    cleanHeaders.set(
      'x-sumi-wiki-global-name',
      encodeURIComponent(String(session.global_name || session.username || '')),
    );
    cleanHeaders.set('x-sumi-wiki-avatar', String(session.avatar || ''));
    cleanHeaders.set('x-sumi-wiki-auth-ts', ts);
    cleanHeaders.set('x-sumi-wiki-auth-sig', sig);
    forwardedHeaders = cleanHeaders;
  }

  if (url.pathname === '/_router/health') {
    const control = getControlClient(env);
    const mode = await resolveCurrentRoutingMode(env, control, { bypassCache: true });
    const chain = resolveRouteChain(mode, url.pathname);
    const checks = await Promise.all(
      Object.entries(NODES).map(async ([k, base]) => {
        const t0 = Date.now();
        try {
          const r = await fetchWithTimeout(`${base}/health`, { method: 'GET' }, 1200);
          await r.body?.cancel?.().catch(() => {});
          const warnReason = r.ok ? null : classifyHttpWarnReason(r.status, false, false);
          return [
            k,
            {
              ok: r.ok,
              status: r.status,
              ms: Date.now() - t0,
              version: r.headers.get('X-Node-Version') || null,
              warnReason,
            },
          ];
        } catch (e) {
          return [
            k,
            {
              ok: false,
              status: 0,
              ms: Date.now() - t0,
              warnReason: 'MAY_TAT_KHONG_PHAN_HOI',
              reason: e?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERROR',
              error: e.message,
            },
          ];
        }
      }),
    );
    const nodes = Object.fromEntries(checks);
    const activeNodeResolved = chain.find((nodeKey) => nodes[nodeKey]?.ok) || null;
    return jsonResponse({ ok: true, mode, activeNodeResolved, chain, nodes });
  }

  if (url.pathname === '/_router/mode' && request.method === 'POST') {
    if (!(await verifyBearerSecret(request, env?.ROUTER_ADMIN_SECRET))) {
      return jsonResponse({ ok: false, error: 'UNAUTHORIZED' }, 401);
    }
    const parsedBody = await parseJsonObjectBody(request);
    if (!parsedBody.ok) {
      return jsonResponse({ ok: false, error: parsedBody.error }, 400);
    }
    const body = parsedBody.body;
    const control = getControlClient(env);
    const res = await control.setRoutingMode(body.mode);
    if (!res.ok) {
      return jsonResponse({ ok: false, error: res.error || 'INVALID_MODE' }, res.status || 400);
    }
    cachedRoutingMode = null;
    if (env?.SUMI_ROUTER_KV && typeof env.SUMI_ROUTER_KV.put === 'function') {
      await env.SUMI_ROUTER_KV.put('ROUTING_MODE', res.mode);
    }
    return jsonResponse({ ok: true, mode: res.mode, chain: MODE_CHAINS[res.mode] });
  }

  if (url.pathname === '/_router/db-state' && request.method === 'GET') {
    const control = getControlClient(env);
    const state = await control.getDbState();
    return jsonResponse(state);
  }

  if (url.pathname === '/_router/db-health' && request.method === 'GET') {
    const control = getControlClient(env);
    const [state, legacy, tuf, supa] = await Promise.all([
      control.getDbState(),
      probeDbSource('legacy', env),
      probeDbSource('tuf', env),
      probeDbSource('supa', env),
    ]);
    return jsonResponse({
      ok: true,
      state,
      sources: { legacy, tuf, supa },
    });
  }

  if (
    (url.pathname === '/_router/db-mode' || url.pathname === '/_router/db-failover')
    && request.method === 'POST'
  ) {
    if (!(await verifyBearerSecret(request, env?.ROUTER_ADMIN_SECRET))) {
      return jsonResponse({ ok: false, error: 'UNAUTHORIZED' }, 401);
    }
    const parsedBody = await parseJsonObjectBody(request);
    if (!parsedBody.ok) {
      return jsonResponse({ ok: false, error: parsedBody.error }, 400);
    }
    const body = parsedBody.body;
    const control = getControlClient(env);
    const action = url.pathname === '/_router/db-failover'
      ? 'reportFailover'
      : String(body.action || (body.mode || body.selectedMode ? 'setMode' : ''));

    let actionPayload = body;
    if (action === 'reportFailover') {
      const reporter = String(body.reporter || '').toLowerCase();
      const currentState = await control.getDbState();
      const failedSource = String(body.failedSource || currentState.activeWriter || 'legacy').toLowerCase();
      // Review Focus #3: verify from Cloudflare edge before accepting Render failover
      if ((reporter === 'render' || !reporter) && body.probeOk !== true) {
        const edgeProbe = await probeDbSource(failedSource, env);
        actionPayload = { ...body, failedSource, probeOk: edgeProbe.ok };
      }
    }

    const res = await control.applyDbAction(action, actionPayload);
    if (!res.ok) {
      return jsonResponse(
        { ok: false, error: res.error || 'DB_CONTROL_ACTION_FAILED', state: res.state },
        res.status || 400,
      );
    }

    const shouldFanOut = action !== 'updateWatermarks' && (action !== 'reportFailover' || res.applied);
    if (shouldFanOut) {
      const pendingFanOut = scheduleFanOut(env, ctx, res.state);
      if (pendingFanOut) {
        await pendingFanOut;
      }
    }

    return jsonResponse({
      ok: true,
      ...(res.applied !== undefined ? { applied: res.applied, reason: res.reason } : {}),
      state: res.state,
    });
  }

  // Cache invalidation fan-out across all 3 nodes
  if (url.pathname === '/api/admin/invalidate-cache' && request.method === 'POST') {
    const bodyText = await request.text();
    const fanOut = await Promise.allSettled(
      Object.entries(NODES).map(async ([k, base]) => {
        const r = await fetchWithTimeout(
          `${base}${url.pathname}${url.search}`,
          {
            method: 'POST',
            headers: request.headers,
            body: bodyText,
          },
          3000,
        );
        await r.body?.cancel?.().catch(() => {});
        return { node: k, status: r.status, ok: r.ok };
      }),
    );
    const results = fanOut.map((x) =>
      (x.status === 'fulfilled' ? x.value : { ok: false, status: 502, error: x.reason?.message }),
    );
    const allUnauthorized = results.length > 0 && results.every((r) => r.status === 401 || r.status === 403);
    if (allUnauthorized) {
      return jsonResponse({ ok: false, error: 'UNAUTHORIZED', fanOut: results }, results[0].status);
    }
    return jsonResponse({ ok: true, fanOut: results });
  }

  // Cloudflare Edge Image Cache for renderable GET card/report/preview routes
  const edgeCache = env?.__EDGE_CACHE || (typeof caches !== 'undefined' ? caches.default : null);
  const isEdgeCacheableImageRequest = Boolean(
    edgeCache
    && request.method === 'GET'
    && isEdgeCacheableImageRoute(url.pathname),
  );
  const cacheKey = isEdgeCacheableImageRequest ? new Request(url.toString(), { method: 'GET' }) : null;
  if (isEdgeCacheableImageRequest && cacheKey) {
    try {
      const hit = await edgeCache.match(cacheKey);
      if (hit) {
        const hitHeaders = new Headers(hit.headers);
        hitHeaders.set('X-Sumi-Edge-Cache', 'HIT');
        return new Response(hit.body, { status: hit.status, headers: hitHeaders });
      }
    } catch {
      // Cache lookup errors must never fail origin forwarding
    }
  }

  // Active-Passive Single-Active-Node failover (never retry timed-out non-idempotent mutations)
  const control = getControlClient(env);
  const mode = await resolveCurrentRoutingMode(env, control);
  const chain = resolveRouteChain(mode, url.pathname);
  const isIdempotent = ['GET', 'HEAD', 'OPTIONS'].includes(request.method);
  const bodyBuf = ['GET', 'HEAD'].includes(request.method) ? null : await request.arrayBuffer();
  for (let i = 0; i < chain.length; i += 1) {
    const nodeKey = chain[i];
    const targetUrl = `${NODES[nodeKey]}${url.pathname}${url.search}`;
    const isLast = i === chain.length - 1;
    const hopTimeoutMs = isLast ? 14000 : (isIdempotent && !isHeavyHomeRoute(url.pathname) ? 3500 : 6500);
    try {
      const res = await fetchWithTimeout(
        targetUrl,
        {
          method: request.method,
          headers: forwardedHeaders,
          body: bodyBuf,
        },
        hopTimeoutMs,
      );
      if (!isLast && FAILOVER_STATUSES.has(res.status)) {
        await res.body?.cancel?.().catch(() => {});
        continue;
      }
      const outHeaders = new Headers(res.headers);
      outHeaders.set('X-Sumi-Active-Node', nodeKey);
      outHeaders.set('X-Sumi-Routing-Mode', mode);
      if (isWikiMeRoute || isLiveMetaRoute) {
        for (const [hk, hv] of Object.entries(buildWikiCorsHeaders(request))) {
          outHeaders.set(hk, hv);
        }
        if (isWikiMeRoute) {
          outHeaders.set('Cache-Control', 'no-store');
        }
      }
      const contentType = String(res.headers.get('content-type') || '').toLowerCase();
      if (isEdgeCacheableImageRequest && cacheKey && res.status === 200 && contentType.startsWith('image/')) {
        const bodyBytes = await res.arrayBuffer();
        outHeaders.set('Cache-Control', 'public, max-age=180');
        outHeaders.set('X-Sumi-Edge-Cache', 'MISS');
        const toStore = new Response(bodyBytes.slice(0), {
          status: res.status,
          headers: new Headers(outHeaders),
        });
        const putPromise = Promise.resolve(edgeCache.put(cacheKey, toStore)).catch(() => {});
        if (ctx && typeof ctx.waitUntil === 'function') {
          ctx.waitUntil(putPromise);
        } else {
          await putPromise;
        }
        return new Response(bodyBytes, { status: res.status, headers: outHeaders });
      }
      return new Response(res.body, { status: res.status, headers: outHeaders });
    } catch {
      if (isLast || !isIdempotent) {
        const errExtraHeaders = (isWikiMeRoute || isLiveMetaRoute)
          ? {
              ...buildWikiCorsHeaders(request),
              ...(isWikiMeRoute ? { 'Cache-Control': 'no-store' } : {}),
            }
          : {};
        return jsonResponse(
          { ok: false, error: isLast ? 'ALL_NODES_UNREACHABLE' : 'UPSTREAM_TIMEOUT_NO_RETRY', mode, node: nodeKey },
          504,
          errExtraHeaders,
        );
      }
    }
  }
  const gwHeaders = (isWikiMeRoute || isLiveMetaRoute)
    ? {
        ...buildWikiCorsHeaders(request),
        ...(isWikiMeRoute ? { 'Cache-Control': 'no-store' } : {}),
      }
    : {};
  return new Response('Bad Gateway', { status: 502, headers: gwHeaders });
}
