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

const IDEMPOTENT_FAILOVER_STATUSES = new Set([502, 503, 521, 522, 523, 524, 530]);
const MUTATION_FAILOVER_STATUSES = new Set([521, 522, 523, 530]);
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
  if (!EDGE_IMAGE_CACHE_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return false;
  }
  if (/\/(view|render-all)(?:\/|$)/i.test(pathname)) {
    return false;
  }
  return true;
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

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export async function resolveCurrentRoutingMode(env, control, { bypassCache = false, nowMs = Date.now() } = {}) {
  if (!bypassCache && cachedRoutingMode && nowMs < cachedRoutingMode.expiresAt) {
    return cachedRoutingMode.mode;
  }
  let doMode = null;
  let doFailed = false;
  try {
    doMode = await control.getRoutingMode();
  } catch {
    doFailed = true;
    doMode = null;
  }
  let resolved;
  if (doMode?.explicit && doMode.mode && MODE_CHAINS[doMode.mode]) {
    resolved = doMode.mode;
  } else {
    let kvMode = null;
    let kvFailed = false;
    try {
      kvMode = await env?.SUMI_ROUTER_KV?.get('ROUTING_MODE', { cacheTtl: 30 });
    } catch {
      kvFailed = true;
      kvMode = null;
    }
    const fallbackRaw = kvMode || ((doFailed || kvFailed) ? cachedRoutingMode?.mode : null) || env?.DEFAULT_MODE || 'HYBRID';
    const candidate = String(fallbackRaw).toUpperCase();
    resolved = MODE_CHAINS[candidate] ? candidate : 'HYBRID';
  }
  cachedRoutingMode = { mode: resolved, expiresAt: nowMs + ROUTING_MODE_CACHE_TTL_MS };
  return resolved;
}

export async function handleRouterRequest(request, env = {}, ctx = undefined) {
  const url = new URL(request.url);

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
    const authHeader = String(request.headers.get('Authorization') || '').trim();
    if (env?.ROUTER_ADMIN_SECRET && /^Bearer\s+/i.test(authHeader)) {
      if (!(await verifyBearerSecret(request, env.ROUTER_ADMIN_SECRET))) {
        return jsonResponse({ ok: false, error: 'UNAUTHORIZED' }, 401);
      }
    }
    const bodyText = await request.text();
    let parsedBody = null;
    if (bodyText && bodyText.trim()) {
      try {
        parsedBody = JSON.parse(bodyText);
      } catch {
        parsedBody = null;
      }
    }
    const nodeEntries = Object.entries(NODES);
    const fanOut = await Promise.allSettled(
      nodeEntries.map(async ([k, base]) => {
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
    const results = fanOut.map((x, idx) =>
      (x.status === 'fulfilled'
        ? x.value
        : { node: nodeEntries[idx][0], ok: false, status: 502, error: x.reason?.message }),
    );
    const unauthorizedResult = results.find((r) => r.status === 401 || r.status === 403);
    if (unauthorizedResult) {
      return jsonResponse({ ok: false, error: 'UNAUTHORIZED', fanOut: results }, unauthorizedResult.status);
    }
    if (!results.some((r) => r.ok)) {
      return jsonResponse({ ok: false, error: 'INVALIDATE_FANOUT_FAILED', fanOut: results }, 502);
    }
    const edgeCacheForPurge = env?.__EDGE_CACHE || (typeof caches !== 'undefined' ? caches.default : null);
    let purgedCount = 0;
    if (edgeCacheForPurge && typeof edgeCacheForPurge.delete === 'function' && Array.isArray(parsedBody?.purgeUrls)) {
      const purgeReqs = [];
      for (const rawUrl of parsedBody.purgeUrls) {
        if (typeof rawUrl !== 'string') continue;
        const trimmed = rawUrl.trim();
        if (!trimmed) continue;
        try {
          let resolvedUrl = null;
          if (trimmed.startsWith('/')) {
            resolvedUrl = new URL(trimmed, url.origin).toString();
          } else if (/^https?:\/\//i.test(trimmed)) {
            resolvedUrl = new URL(trimmed).toString();
          }
          if (resolvedUrl) {
            purgeReqs.push(new Request(resolvedUrl, { method: 'GET' }));
          }
        } catch {
          // ignore malformed purge URL
        }
      }
      if (purgeReqs.length > 0) {
        const purgeRes = await Promise.allSettled(purgeReqs.map((req) => edgeCacheForPurge.delete(req)));
        purgedCount = purgeRes.filter((r) => r.status === 'fulfilled' && r.value).length;
      }
    }
    return jsonResponse({
      ok: true,
      fanOut: results,
      ...(Array.isArray(parsedBody?.purgeUrls) ? { purgedCount } : {}),
    });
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
  const failoverStatuses = isIdempotent ? IDEMPOTENT_FAILOVER_STATUSES : MUTATION_FAILOVER_STATUSES;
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
          headers: request.headers,
          body: bodyBuf,
        },
        hopTimeoutMs,
      );
      if (!isLast && failoverStatuses.has(res.status)) {
        await res.body?.cancel?.().catch(() => {});
        continue;
      }
      const outHeaders = new Headers(res.headers);
      outHeaders.set('X-Sumi-Active-Node', nodeKey);
      outHeaders.set('X-Sumi-Routing-Mode', mode);
      const contentType = String(res.headers.get('content-type') || '').toLowerCase();
      if (isEdgeCacheableImageRequest && cacheKey && res.status === 200 && contentType.startsWith('image/')) {
        const upstreamCacheControl = String(res.headers.get('cache-control') || '').trim();
        if (/\b(no-store|no-cache|private|max-age=0)\b/i.test(upstreamCacheControl)) {
          outHeaders.set('Cache-Control', upstreamCacheControl);
          outHeaders.set('X-Sumi-Edge-Cache', 'BYPASS');
          return new Response(res.body, { status: res.status, headers: outHeaders });
        }
        const bodyBytes = await res.arrayBuffer();
        outHeaders.set('Cache-Control', upstreamCacheControl || 'public, max-age=180');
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
        return jsonResponse(
          { ok: false, error: isLast ? 'ALL_NODES_UNREACHABLE' : 'UPSTREAM_TIMEOUT_NO_RETRY', mode, node: nodeKey },
          504,
        );
      }
    }
  }
  return new Response('Bad Gateway', { status: 502 });
}
