import {
  SEPAY_MAX_WEBHOOK_BYTES,
  SEPAY_MAX_INTERNAL_BODY_BYTES,
  parseContentLengthExceeds,
  readBoundedRequestBytes,
} from './sepayQrDO.js';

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
  LEGACY: ['legacy', 'tuf', 'render'],
  RENDER: ['render'],
  HYBRID: ['render', 'tuf', 'legacy'],
  AUTO: ['tuf', 'legacy', 'render'],
  GAMING_MODE: ['legacy', 'render'],
  LEGACY_ONLY: ['legacy', 'render'],
  RENDER_ONLY: ['render'],
};

export function buildHomeOnlyChain(mode = 'HYBRID') {
  const normalized = String(mode || 'HYBRID').toUpperCase();
  const baseChain = MODE_CHAINS[normalized] || MODE_CHAINS.HYBRID;
  return baseChain.filter((node) => node !== 'render');
}

export function buildRealmChain(mode = 'HYBRID') {
  return buildHomeOnlyChain(mode);
}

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
  '/api/info/',
  '/api/frames/bond-preview',
  '/api/shop/frame-preview/',
  '/api/explorer/',
  '/api/inv/',
  '/api/alchemy/',
  '/api/quanli/',
  '/api/fishing/',
  '/api/exchange/fish/',
  '/api/tournament/',
  '/api/team-tower/',
  '/api/tienhoa/',
  '/api/ai/',
  '/api/realm/',
  '/assets/',
];

export const SEPAY_DO_SINGLETON_NAME = 'sumi-sepay-v1';
export {
  SEPAY_MAX_WEBHOOK_BYTES,
  SEPAY_MAX_INTERNAL_BODY_BYTES,
  parseContentLengthExceeds,
  readBoundedRequestBytes,
};

export const AI_HOP_TIMEOUT_MS = 45_000;

export function resolveHopTimeoutMs(pathname = '', { isIdempotent = true, isLast = false } = {}) {
  const lower = String(pathname || '').toLowerCase();
  if (lower === '/api/ai' || lower.startsWith('/api/ai/') || lower === '/api/pet/chat/generate') {
    return AI_HOP_TIMEOUT_MS;
  }
  if (!isIdempotent) return 18000;
  return isLast || isHeavyHomeRoute(lower) ? 14000 : 10000;
}

const IDEMPOTENT_FAILOVER_STATUSES = new Set([502, 503, 521, 522, 523, 524, 530]);
const MUTATION_FAILOVER_STATUSES = new Set([521, 522, 523, 530]);
const fallbackEngineByEnv = new WeakMap();
const ROUTING_MODE_CACHE_TTL_MS = 60_000;
let cachedRoutingMode = null;

export function __resetRoutingModeCacheForTest() {
  cachedRoutingMode = null;
}

const EDGE_IMAGE_CACHE_PREFIXES = [
  '/api/bet/card/',
  '/api/battle/report/',
  '/api/vein/battle/',
  '/api/dungeon/boss-preview/',
  '/api/tournament/deck-card/',
  '/api/team-tower/card/',
  '/api/fishing/pond-card/',
];

const EDGE_IMAGE_CACHE_EXT_ONLY_PREFIXES = [
  '/api/wiki/item/',
  '/api/wiki/pet/',
  '/api/info/pet/',
  '/api/wiki/chart/',
  '/api/shop/frame-preview/',
];

export function isEdgeCacheableImageRoute(pathname = '') {
  const lower = String(pathname || '').toLowerCase();
  if (/\/(view|render-all)(?:\/|$)/i.test(lower)) {
    return false;
  }
  if (EDGE_IMAGE_CACHE_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
    return true;
  }
  if (
    EDGE_IMAGE_CACHE_EXT_ONLY_PREFIXES.some((prefix) => lower.startsWith(prefix))
    && /\.(webp|png)$/i.test(lower)
  ) {
    return true;
  }
  return false;
}

const EDGE_PREWARM_SOURCE_PREFIXES = [
  '/api/info/',
  '/api/battle/',
  '/api/vein/',
  '/api/team-tower/',
  '/api/tournament/',
  '/api/fishing/',
  '/api/exchange/fish/',
];

function isEdgePrewarmSourceRoute(lowerPath = '') {
  const lower = String(lowerPath || '').toLowerCase();
  if (lower === '/api/quest/tower' || lower.startsWith('/api/quest/tower/')) {
    return true;
  }
  return EDGE_PREWARM_SOURCE_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

function isTruthyEnvFlag(value) {
  if (value === true || value === 1) return true;
  if (typeof value !== 'string') return false;
  return /^(1|true|yes|on)$/i.test(value.trim());
}

function extractPrewarmableImageUrls(payload, maxCount = 3) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return [];
  const rawCandidates = [
    payload.image_url,
    payload.battle_image_url,
    payload.banner_image_url,
    payload.forms?.base?.image_url,
    payload.forms?.evo?.image_url,
    payload.forms?.hn?.image_url,
    payload.finalImageWebpUrl,
    payload.data?.image_url,
    payload.data?.battle_image_url,
    payload.data?.banner_image_url,
    payload.data?.forms?.base?.image_url,
    payload.data?.forms?.evo?.image_url,
    payload.data?.forms?.hn?.image_url,
    payload.data?.finalImageWebpUrl,
  ];
  const seen = new Set();
  const out = [];
  for (const raw of rawCandidates) {
    if (out.length >= maxCount) break;
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch {
      continue;
    }
    if (parsed.origin !== 'https://api.thodong.com') continue;
    const norm = normalizeRouterPathname(parsed.pathname);
    if (!norm.ok || !isEdgeCacheableImageRoute(norm.lower)) continue;
    const canonical = parsed.toString();
    if (seen.has(canonical)) continue;
    seen.add(canonical);
    out.push({
      canonical,
      normPathname: norm.pathname,
      search: parsed.search,
    });
  }
  return out;
}

async function prewarmEdgeImagesFromJsonResponse(clonedRes, { edgeCache, nodeKey, mode }) {
  if (!clonedRes || !edgeCache || !nodeKey || !NODES[nodeKey]) return;
  let json;
  try {
    json = await clonedRes.json();
  } catch {
    return;
  }
  const targets = extractPrewarmableImageUrls(json, 3);
  if (targets.length === 0) return;

  await Promise.allSettled(
    targets.map(async ({ canonical, normPathname, search }) => {
      const imgCacheKey = new Request(canonical, { method: 'GET' });
      try {
        const existing = await edgeCache.match(imgCacheKey);
        if (existing) {
          await existing.body?.cancel?.().catch(() => {});
          return;
        }
      } catch {
        // Ignore cache lookup failures and continue best-effort warming
      }

      const safeImgPath = encodeURI(normPathname).replace(/\?/g, '%3F').replace(/#/g, '%23');
      const upstreamImgUrl = `${NODES[nodeKey]}${safeImgPath}${search}`;
      let imgRes;
      try {
        imgRes = await fetchWithTimeout(upstreamImgUrl, { method: 'GET' }, 10_000);
      } catch {
        return;
      }
      const imgCt = String(imgRes.headers.get('content-type') || '').toLowerCase();
      const imgCc = String(imgRes.headers.get('cache-control') || '').trim();
      const imgVary = String(imgRes.headers.get('vary') || '');
      const hasSetCookie = Boolean(imgRes.headers.get('set-cookie'));
      if (
        imgRes.status !== 200
        || !imgCt.startsWith('image/')
        || hasSetCookie
        || /(?:^|,)\s*\*\s*(?:,|$)/.test(imgVary)
        || /\b(no-store|no-cache|private|max-age=0)\b/i.test(imgCc)
      ) {
        await imgRes.body?.cancel?.().catch(() => {});
        return;
      }
      try {
        const imgBytes = await imgRes.arrayBuffer();
        const warmHeaders = new Headers(imgRes.headers);
        warmHeaders.delete('content-encoding');
        warmHeaders.delete('transfer-encoding');
        warmHeaders.delete('set-cookie');
        warmHeaders.set('Content-Length', String(imgBytes.byteLength));
        warmHeaders.set('X-Sumi-Active-Node', nodeKey);
        warmHeaders.set('X-Sumi-Routing-Mode', mode);
        warmHeaders.set('Cache-Control', imgCc || 'public, max-age=180');
        warmHeaders.set('X-Sumi-Edge-Cache', 'MISS');
        await edgeCache.put(imgCacheKey, new Response(imgBytes, { status: 200, headers: warmHeaders }));
      } catch {
        // Pre-warm errors are strictly non-fatal
      }
    }),
  );
}

export function isHeavyHomeRoute(pathname = '') {
  const lower = String(pathname || '').toLowerCase();
  return HEAVY_HOME_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

export function resolveRouteChain(mode, pathname = '') {
  if (isSepayPath(pathname)) {
    return ['cloudflare-do'];
  }
  if (isRealmPath(pathname)) {
    return buildHomeOnlyChain(mode);
  }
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

      // Review Focus #3: never demote healthy primary on unverified failover or verified probeOk
      if (probeOk === true) {
        return { ok: true, applied: false, reason: 'PRIMARY_PROBE_HEALTHY', state: cloneState(state) };
      }
      if (probeOk !== false) {
        return {
          ok: true,
          applied: false,
          reason: reporter === 'render' ? 'RENDER_UNVERIFIED_FAILOVER_REJECTED' : 'UNVERIFIED_FAILOVER_REJECTED',
          state: cloneState(state),
        };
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

async function constantTimeSha256Equal(a, b) {
  const encoder = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(a)),
    crypto.subtle.digest('SHA-256', encoder.encode(b)),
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

async function verifyBearerSecret(request, expectedSecret) {
  const cleanExpected = String(expectedSecret || '').trim();
  if (!cleanExpected) return false;
  const auth = String(request.headers.get('Authorization') || '').trim();
  const match = /^Bearer\s+(.+)$/i.exec(auth);
  if (!match) return false;
  const provided = match[1].trim();
  if (!provided) return false;
  return constantTimeSha256Equal(provided, cleanExpected);
}

const ADMIN_INVALIDATE_MAX_BYTES = 64 * 1024;
const SPLIT_BRAIN_FENCE_MODES = new Set([
  'LEGACY',
  'TUF',
  'AUTO',
  'HYBRID',
  'GAMING_MODE',
  'LEGACY_ONLY',
]);

async function verifyInvalidateCacheRequestAuth(request, env) {
  const adminSecret = String(env?.ROUTER_ADMIN_SECRET || '').trim();
  const backendKey = String(env?.BACKEND_API_KEY || '').trim();
  const syncKeys = [
    String(env?.SYNC_API_KEY || '').trim(),
    String(env?.ADMIN_SYNC_SECRET || '').trim(),
    backendKey,
  ].filter(Boolean);

  // Fail closed when no Worker auth secret is configured
  if (!adminSecret && !backendKey && syncKeys.length === 0) {
    return false;
  }

  const authHeader = String(request?.headers?.get?.('Authorization') || '').trim();
  if (authHeader) {
    return verifyBearerSecret(request, adminSecret);
  }

  const providedApiKey = String(request?.headers?.get?.('x-api-key') || '').trim();
  if (providedApiKey && backendKey && await constantTimeSha256Equal(providedApiKey, backendKey)) {
    return true;
  }

  const providedSyncKey = String(request?.headers?.get?.('x-sync-key') || '').trim();
  if (providedSyncKey && syncKeys.length > 0) {
    for (const expected of syncKeys) {
      if (await constantTimeSha256Equal(providedSyncKey, expected)) {
        return true;
      }
    }
  }

  return false;
}

export async function verifyBackendApiKeyHeader(request, expectedKey) {
  const cleanExpected = String(expectedKey || '').trim();
  if (!cleanExpected) return false;
  const provided = String(request?.headers?.get?.('x-api-key') || '').trim();
  if (!provided) return false;
  return constantTimeSha256Equal(provided, cleanExpected);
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
  const headers = extraHeaders instanceof Headers
    ? new Headers(extraHeaders)
    : new Headers(extraHeaders || undefined);
  headers.set('Content-Type', 'application/json');
  return new Response(JSON.stringify(data), {
    status,
    headers,
  });
}

const DISCORD_OAUTH_CALLBACK_URI = 'https://api.thodong.com/api/auth/discord/callback';
const WIKI_ORIGIN = 'https://wiki.thodong.com';
export const REALM_ORIGIN = 'https://realm.thodong.com';
const OAUTH_STATE_TTL_MS = 600_000;
const SESSION_TTL_MS = 7 * 86400_000;
const OAUTH_FETCH_TIMEOUT_MS = 8000;
const MAX_EDGE_TOKEN_LENGTH = 4096;

export function isRealmDiscordPath(pathname = '') {
  const lower = String(pathname || '').toLowerCase();
  return lower === '/api/realm/discord' || lower.startsWith('/api/realm/discord/');
}

export function isRealmPath(pathname = '') {
  const lower = String(pathname || '').toLowerCase();
  return lower === '/api/realm' || lower.startsWith('/api/realm/');
}

export function isSepayPath(pathname = '') {
  const lower = String(pathname || '').toLowerCase();
  return lower === '/api/sepay' || lower.startsWith('/api/sepay/');
}

export function isSepayWebhookPath(pathname = '') {
  const lower = String(pathname || '').toLowerCase();
  return lower === '/api/sepay/webhook' || lower.startsWith('/api/sepay/webhook/');
}

export function normalizeRouterPathname(rawPathname = '/') {
  let decoded;
  try {
    decoded = decodeURIComponent(String(rawPathname || '/'));
  } catch {
    return { ok: false, error: 400 };
  }
  if (/[\u0000-\u001F\u007F\\]/.test(decoded)) {
    return { ok: false, error: 400 };
  }
  const collapsed = decoded.replace(/\/{2,}/g, '/');
  const segments = [];
  for (const seg of collapsed.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (segments.length > 0) segments.pop();
    } else {
      segments.push(seg);
    }
  }
  const pathname = `/${segments.join('/')}`;
  return { ok: true, pathname, lower: pathname.toLowerCase() };
}

export function isAllowedWikiCorsOrigin(origin) {
  const raw = String(origin || '').trim();
  if (!raw) return false;
  if (raw === WIKI_ORIGIN || raw === REALM_ORIGIN) return true;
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
    if (!/^\d+$/.test(parsed.port)) return false;
    const portNum = Number(parsed.port);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) return false;
  }
  return true;
}

export function applyWikiCorsHeaders(headersObj, request, { allowMethods = 'GET, OPTIONS', isPreflight = false } = {}) {
  const isHeadersInstance = headersObj && typeof headersObj.delete === 'function' && typeof headersObj.set === 'function';
  const target = isHeadersInstance ? headersObj : new Headers(headersObj || undefined);

  for (const k of [...target.keys()]) {
    if (k.toLowerCase().startsWith('access-control-')) {
      target.delete(k);
    }
  }

  const existingVary = String(target.get('Vary') || '');
  const varyTokens = existingVary
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  if (!varyTokens.some((t) => t.toLowerCase() === 'origin')) {
    varyTokens.push('Origin');
  }
  target.set('Vary', varyTokens.join(', '));

  const origin = String(request?.headers?.get?.('Origin') || '').trim();
  if (isAllowedWikiCorsOrigin(origin)) {
    target.set('Access-Control-Allow-Origin', origin);
    target.set('Access-Control-Allow-Credentials', 'true');
    target.set('Access-Control-Allow-Methods', allowMethods);
    target.set('Access-Control-Allow-Headers', 'Content-Type');
    if (isPreflight) {
      target.set('Access-Control-Max-Age', '600');
    }
  }

  if (!isHeadersInstance && headersObj && typeof headersObj === 'object') {
    for (const k of Object.keys(headersObj)) {
      if (k.toLowerCase().startsWith('access-control-') || k.toLowerCase() === 'vary') {
        delete headersObj[k];
      }
    }
    for (const [k, v] of target.entries()) {
      headersObj[k] = v;
    }
  }

  return target;
}

function isWikiMePath(pathname = '') {
  const lower = String(pathname || '').toLowerCase();
  return lower === '/api/wiki/me' || lower.startsWith('/api/wiki/me/');
}

function isDiscordAuthPath(pathname = '') {
  const lower = String(pathname || '').toLowerCase();
  return lower === '/api/auth/discord' || lower.startsWith('/api/auth/discord/');
}

function isLiveMetaPath(pathname = '') {
  return String(pathname || '').toLowerCase() === '/api/quanli/live-meta';
}

export function isWikiCorsPath(pathname = '') {
  return (
    isDiscordAuthPath(pathname)
    || isWikiMePath(pathname)
    || isLiveMetaPath(pathname)
    || isRealmPath(pathname)
  );
}

function stripIncomingWikiHeaders(headers, { stripAuthCredentials = false, stripSyncKey = false } = {}) {
  const clean = new Headers(headers);
  for (const key of [...clean.keys()]) {
    const lower = key.toLowerCase();
    if (lower.startsWith('x-sumi-wiki-')) {
      clean.delete(key);
    } else if (stripAuthCredentials && (lower === 'cookie' || lower === 'x-api-key')) {
      clean.delete(key);
    } else if (stripSyncKey && lower === 'x-sync-key') {
      clean.delete(key);
    }
  }
  return clean;
}

function stripLoneSurrogates(str) {
  const s = String(str ?? '');
  let out = '';
  for (let i = 0; i < s.length; i += 1) {
    const code = s.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = s.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += s[i] + s[i + 1];
        i += 1;
      }
    } else if (code < 0xdc00 || code > 0xdfff) {
      out += s[i];
    }
  }
  return out;
}

function sanitizeHeaderDisplayText(raw) {
  return stripLoneSurrogates(raw)
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim();
}

function sanitizeDiscordAvatarHash(raw) {
  const s = String(raw || '').trim();
  return /^[a-zA-Z0-9_-]{1,128}$/.test(s) ? s : '';
}

async function fetchWithTimeoutUsing(fetchImpl, url, init = {}, timeoutMs = OAUTH_FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export function isBotGhostRouterApiPath(pathname = '') {
  const lower = String(pathname || '').toLowerCase();
  if (!lower.startsWith('/api/')) return false;
  if (isRealmDiscordPath(lower)) return true;
  if (isSepayWebhookPath(lower)) return false;
  if (
    lower === '/api/wiki' || lower.startsWith('/api/wiki/')
    || lower === '/api/auth' || lower.startsWith('/api/auth/')
    || lower === '/api/admin' || lower.startsWith('/api/admin/')
    || lower === '/api/realm' || lower.startsWith('/api/realm/')
    || lower === '/api/quanli/live-meta'
    || lower.startsWith('/_router/')
    || lower === '/health'
  ) {
    return false;
  }
  return true;
}

function resolveRouterPathScopedImageUrl(pathname = '') {
  const cleanPath = String(pathname || '').trim();
  if (!/^\/api\/(bet|dungeon|stones)\b/i.test(cleanPath)) {
    return '';
  }
  if (/^\/api\/bet\b/i.test(cleanPath)) {
    return 'https://cdn.thodong.com/v1_9/banner_bet_arena.webp';
  }
  if (/^\/api\/dungeon\b/i.test(cleanPath)) {
    return 'https://cdn.thodong.com/v1_9/banner_dungeon_hall.webp';
  }
  if (/^\/api\/stones\b/i.test(cleanPath)) {
    return 'https://api.thodong.com/assets/stones/stone_c1.webp?v=1.6';
  }
  return '';
}

export function buildBotGhostSafeRouterErrorPayload({ error, mode = null, node = null, message, pathname = '' } = {}) {
  const msg = typeof message === 'string' && message.trim()
    ? message.trim()
    : 'Hệ thống đang đồng bộ dữ liệu Tiên Giới, vui lòng thử lại sau vài giây.';
  const scopedImageUrl = resolveRouterPathScopedImageUrl(pathname);
  return {
    ok: false,
    success: false,
    error: error || 'ROUTER_ERROR',
    mode,
    node,
    needs_update_ack: 'false',
    has_dark_hand: 'false',
    has_roles: 'false',
    add_role_csv: '',
    remove_role_csv: '',
    title: 'HỆ THỐNG ĐANG ĐỒNG BỘ DỮ LIỆU',
    description: msg,
    message: msg,
    view_title: 'HỆ THỐNG ĐANG ĐỒNG BỘ DỮ LIỆU',
    view_description: msg,
    embed_title: 'HỆ THỐNG ĐANG ĐỒNG BỘ DỮ LIỆU',
    embed: msg,
    error_title: 'Hệ Thống Đang Bận',
    error_message: msg,
    harvest_title: '',
    harvest_description: '',
    top_text: msg,
    body_text: msg,
    summary: msg,
    summary_text: msg,
    summary_pets: msg,
    summary_equipment: msg,
    summary_leaderboard: msg,
    filter_summary: '',
    user: { username: 'Tu Sĩ' },
    footer: 'Vui lòng thử lại sau vài giây',
    f1_name: '\u200b',
    f1_value: '\u200b',
    f2_name: '\u200b',
    f2_value: '\u200b',
    f3_name: '\u200b',
    f3_value: '\u200b',
    f4_name: '\u200b',
    f4_value: '\u200b',
    f5_name: '\u200b',
    f5_value: '\u200b',
    f6_name: '\u200b',
    f6_value: '\u200b',
    has_image: scopedImageUrl ? 'true' : 'false',
    image_url: scopedImageUrl,
    thumbnail_url: 'https://cdn.thodong.com/v1_9/banner_dungeon_hall.webp',
    map_image_url: '',
    evolved_image_url: '',
    battle_image_url: '',
    banner_image_url: '',
    web_log_url: '',
    webLogUrl: 'https://wiki.thodong.com/',
  };
}

export function buildInternalRouterErrorResponse(request, _err = null) {
  let rawPath = '';
  try {
    rawPath = new URL(request.url).pathname;
  } catch {
    rawPath = '';
  }
  const norm = normalizeRouterPathname(rawPath);
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (norm.ok && isWikiCorsPath(norm.lower)) {
    const allowMethods = (isDiscordAuthPath(norm.lower) || isRealmPath(norm.lower))
      ? 'GET, POST, OPTIONS'
      : 'GET, OPTIONS';
    applyWikiCorsHeaders(headers, request, { allowMethods });
    headers.set('Cache-Control', 'no-store');
  }
  const isSepayWebhookError = norm.ok ? isSepayWebhookPath(norm.lower) : isSepayWebhookPath(rawPath);
  if (isSepayWebhookError) {
    headers.set('Cache-Control', 'no-store');
    return new Response(JSON.stringify({ success: false }), {
      status: 500,
      headers,
    });
  }
  const isBotGhostPath = norm.ok && isBotGhostRouterApiPath(norm.lower);
  if (isBotGhostPath) {
    headers.set('Cache-Control', 'no-store');
  }
  const payload = isBotGhostPath
    ? buildBotGhostSafeRouterErrorPayload({
        error: 'INTERNAL_ROUTER_ERROR',
        mode: null,
        node: null,
        pathname: norm.ok ? norm.pathname : rawPath,
      })
    : { ok: false, error: 'INTERNAL_ROUTER_ERROR' };
  return new Response(JSON.stringify(payload), {
    status: 500,
    headers,
  });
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
  const token = `${payloadB64}.${sigB64}`;
  return token.length <= MAX_EDGE_TOKEN_LENGTH ? token : null;
}

async function verifyEdgeToken(token, secret, expectedTyp = null) {
  if (!token || typeof token !== 'string' || token.length > MAX_EDGE_TOKEN_LENGTH) return null;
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
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    if (expectedTyp && parsed.typ !== expectedTyp) return null;
    return parsed;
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
  const out = Object.create(null);
  if (!raw) return out;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    if (!name || Object.prototype.hasOwnProperty.call(out, name)) continue;
    const val = part.slice(idx + 1).trim();
    try {
      out[name] = decodeURIComponent(val);
    } catch {
      out[name] = val;
    }
  }
  return out;
}

function resolveReturnOrigin(rawOrigin) {
  const candidate = String(rawOrigin || '').trim();
  if (candidate && isAllowedWikiCorsOrigin(candidate)) {
    try {
      return new URL(candidate).origin;
    } catch {
      return WIKI_ORIGIN;
    }
  }
  return WIKI_ORIGIN;
}

export function sanitizeRelativeReturnTo(raw, baseOrigin = WIKI_ORIGIN) {
  const safeBaseOrigin = resolveReturnOrigin(baseOrigin);
  const defaultPath = safeBaseOrigin === WIKI_ORIGIN ? '/me/' : '/';
  const s = String(raw || '').trim();
  if (!s || s.length > 512) return defaultPath;
  if (/[\u0000-\u001F\u007F\\]/.test(s)) return defaultPath;
  try {
    const decoded = decodeURIComponent(s);
    if (/[\u0000-\u001F\u007F\\]/.test(decoded)) return defaultPath;
  } catch {
    return defaultPath;
  }
  if (s.startsWith('//')) return defaultPath;
  let parsed;
  try {
    parsed = new URL(s, safeBaseOrigin);
  } catch {
    return defaultPath;
  }
  if (!s.startsWith('/') && parsed.origin !== safeBaseOrigin) {
    return defaultPath;
  }
  if (parsed.origin !== safeBaseOrigin || parsed.username || parsed.password || /^\/\//.test(parsed.pathname)) {
    return defaultPath;
  }
  const out = `${parsed.pathname}${parsed.search}${parsed.hash}`;
  if (!out.startsWith('/') || out.startsWith('//') || out.length > 512) {
    return defaultPath;
  }
  return out;
}

function getTrimmedOAuthConfig(env) {
  const clientId = String(env?.DISCORD_CLIENT_ID || '').trim();
  const clientSecret = String(env?.DISCORD_CLIENT_SECRET || '').trim();
  const adminSecret = String(env?.ROUTER_ADMIN_SECRET || '').trim();
  return {
    clientId,
    clientSecret,
    adminSecret,
    configured: Boolean(clientId && clientSecret && adminSecret),
  };
}

async function readValidWikiSession(request, env) {
  const { adminSecret } = getTrimmedOAuthConfig(env);
  if (!adminSecret) return null;
  const cookies = parseCookies(request);
  const rawToken = cookies.sumi_wiki_session;
  if (!rawToken || rawToken.length > MAX_EDGE_TOKEN_LENGTH) return null;
  const payload = await verifyEdgeToken(rawToken, adminSecret, 'wiki_session');
  if (
    !payload
    || !/^\d{17,20}$/.test(String(payload.sub || ''))
    || !Number.isFinite(Number(payload.exp))
    || Number(payload.exp) <= Date.now()
  ) {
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

async function handleDiscordAuthRoute(request, url, env, normPath) {
  const corsHeaders = applyWikiCorsHeaders(new Headers(), request, { allowMethods: 'GET, POST, OPTIONS' });
  const oauthCfg = getTrimmedOAuthConfig(env);
  const isOAuthConfigured = oauthCfg.configured;
  const authCorsHeaders = (extra = {}) => {
    const h = new Headers(corsHeaders);
    for (const [k, v] of Object.entries(extra)) h.set(k, v);
    return h;
  };

  if (normPath.lower === '/api/auth/discord/session') {
    if (request.method !== 'GET') {
      return jsonResponse(
        { ok: false, error: 'METHOD_NOT_ALLOWED' },
        405,
        authCorsHeaders({ Allow: 'GET, OPTIONS', 'Cache-Control': 'no-store' }),
      );
    }
    const session = isOAuthConfigured ? await readValidWikiSession(request, env) : null;
    return jsonResponse(
      {
        ok: true,
        configured: isOAuthConfigured,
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
      authCorsHeaders({ 'Cache-Control': 'no-store' }),
    );
  }

  if (normPath.lower === '/api/auth/discord/login') {
    if (request.method !== 'GET') {
      return jsonResponse(
        { ok: false, error: 'METHOD_NOT_ALLOWED' },
        405,
        authCorsHeaders({ Allow: 'GET, OPTIONS', 'Cache-Control': 'no-store' }),
      );
    }
    const rawOriginParam = url.searchParams.has('return_origin')
      ? url.searchParams.get('return_origin')
      : url.searchParams.get('origin');
    const returnOrigin = resolveReturnOrigin(rawOriginParam);
    const defaultErrPath = returnOrigin === WIKI_ORIGIN ? '/me/' : '/';

    if (!isOAuthConfigured) {
      const accept = String(request.headers.get('Accept') || '');
      if (accept.includes('text/html')) {
        return new Response(null, {
          status: 302,
          headers: authCorsHeaders({
            Location: `${returnOrigin}${defaultErrPath}?auth_error=not_configured`,
            'Cache-Control': 'no-store',
          }),
        });
      }
      return jsonResponse(
        {
          ok: false,
          error: 'OAUTH_NOT_CONFIGURED',
          message: 'Discord OAuth2 chưa nạp đủ Worker Secrets (DISCORD_CLIENT_ID / DISCORD_CLIENT_SECRET / ROUTER_ADMIN_SECRET).',
        },
        503,
        authCorsHeaders({ 'Cache-Control': 'no-store' }),
      );
    }

    const returnTo = sanitizeRelativeReturnTo(url.searchParams.get('return_to'), returnOrigin);
    const stateToken = await signEdgeToken(
      {
        typ: 'oauth_state',
        nonce: crypto.randomUUID(),
        ts: Date.now(),
        return_to: returnTo,
        return_origin: returnOrigin,
      },
      oauthCfg.adminSecret,
    );
    if (!stateToken) {
      return jsonResponse(
        {
          ok: false,
          error: 'OAUTH_NOT_CONFIGURED',
          message: 'Discord OAuth2 chưa nạp đủ Worker Secrets (DISCORD_CLIENT_ID / DISCORD_CLIENT_SECRET / ROUTER_ADMIN_SECRET).',
        },
        503,
        authCorsHeaders({ 'Cache-Control': 'no-store' }),
      );
    }

    const authorizeUrl = new URL('https://discord.com/oauth2/authorize');
    authorizeUrl.searchParams.set('client_id', oauthCfg.clientId);
    authorizeUrl.searchParams.set('response_type', 'code');
    authorizeUrl.searchParams.set('redirect_uri', DISCORD_OAUTH_CALLBACK_URI);
    authorizeUrl.searchParams.set('scope', 'identify');
    authorizeUrl.searchParams.set('state', stateToken);

    const headers = authCorsHeaders({
      Location: authorizeUrl.toString(),
      'Cache-Control': 'no-store',
    });
    headers.append(
      'Set-Cookie',
      `sumi_oauth_state=${encodeURIComponent(stateToken)}; HttpOnly; Secure; SameSite=Lax; Path=/api/auth/discord; Max-Age=600`,
    );
    return new Response(null, { status: 302, headers });
  }

  if (normPath.lower === '/api/auth/discord/callback') {
    if (request.method !== 'GET') {
      return jsonResponse(
        { ok: false, error: 'METHOD_NOT_ALLOWED' },
        405,
        authCorsHeaders({ Allow: 'GET, OPTIONS', 'Cache-Control': 'no-store' }),
      );
    }
    let resolvedStateOrigin = WIKI_ORIGIN;
    const redirectError = (code) => {
      const errPath = resolvedStateOrigin === WIKI_ORIGIN ? '/me/' : '/';
      const headers = authCorsHeaders({
        Location: `${resolvedStateOrigin}${errPath}?auth_error=${encodeURIComponent(code)}`,
        'Cache-Control': 'no-store',
      });
      headers.append('Set-Cookie', clearOAuthStateCookieHeader());
      return new Response(null, { status: 302, headers });
    };

    if (!isOAuthConfigured) {
      return redirectError('not_configured');
    }
    const discordErr = String(url.searchParams.get('error') || '').trim();
    if (discordErr) {
      return redirectError(discordErr === 'access_denied' ? 'access_denied' : 'oauth_error');
    }

    const code = String(url.searchParams.get('code') || '').trim();
    const stateParam = String(url.searchParams.get('state') || '').trim();
    const cookies = parseCookies(request);
    const cookieState = String(cookies.sumi_oauth_state || '').trim();

    if (
      !code
      || !stateParam
      || !cookieState
      || stateParam.length > MAX_EDGE_TOKEN_LENGTH
      || stateParam !== cookieState
    ) {
      return redirectError('invalid_state');
    }

    const statePayload = await verifyEdgeToken(stateParam, oauthCfg.adminSecret, 'oauth_state');
    const ts = Number(statePayload?.ts);
    if (!statePayload || !Number.isFinite(ts) || Date.now() - ts > OAUTH_STATE_TTL_MS || Date.now() < ts - 30_000) {
      return redirectError('invalid_state');
    }
    resolvedStateOrigin = resolveReturnOrigin(statePayload.return_origin);

    const oauthFetch = env?.__OAUTH_FETCH || fetch;
    let tokenData;
    try {
      const tokenRes = await fetchWithTimeoutUsing(
        oauthFetch,
        'https://discord.com/api/oauth2/token',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            client_id: oauthCfg.clientId,
            client_secret: oauthCfg.clientSecret,
            grant_type: 'authorization_code',
            code,
            redirect_uri: DISCORD_OAUTH_CALLBACK_URI,
          }).toString(),
        },
        OAUTH_FETCH_TIMEOUT_MS,
      );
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
      const userRes = await fetchWithTimeoutUsing(
        oauthFetch,
        'https://discord.com/api/users/@me',
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${tokenData.access_token}` },
        },
        OAUTH_FETCH_TIMEOUT_MS,
      );
      if (!userRes.ok) {
        await userRes.body?.cancel?.().catch(() => {});
        return redirectError('user_fetch_failed');
      }
      user = await userRes.json();
    } catch {
      return redirectError('user_fetch_failed');
    }

    const discordUserId = String(user?.id || '').trim();
    if (!/^\d{17,20}$/.test(discordUserId)) {
      return redirectError('user_fetch_failed');
    }

    const safeUsername = sanitizeHeaderDisplayText(user.username || '');
    const safeGlobalName = sanitizeHeaderDisplayText(user.global_name || user.username || '') || null;
    const safeAvatar = sanitizeDiscordAvatarHash(user.avatar) || null;

    const sessionToken = await signEdgeToken(
      {
        typ: 'wiki_session',
        sub: discordUserId,
        username: safeUsername,
        global_name: safeGlobalName,
        avatar: safeAvatar,
        exp: Date.now() + SESSION_TTL_MS,
      },
      oauthCfg.adminSecret,
    );
    if (!sessionToken) {
      return redirectError('not_configured');
    }

    const safeReturnTo = sanitizeRelativeReturnTo(statePayload.return_to, resolvedStateOrigin);
    const headers = authCorsHeaders({
      Location: `${resolvedStateOrigin}${safeReturnTo}`,
      'Cache-Control': 'no-store',
    });
    headers.append(
      'Set-Cookie',
      `sumi_wiki_session=${encodeURIComponent(sessionToken)}; HttpOnly; Secure; SameSite=Lax; Domain=.thodong.com; Path=/; Max-Age=604800`,
    );
    headers.append('Set-Cookie', clearOAuthStateCookieHeader());
    return new Response(null, { status: 302, headers });
  }

  if (normPath.lower === '/api/auth/discord/logout') {
    if (request.method !== 'POST' && request.method !== 'GET') {
      return jsonResponse(
        { ok: false, error: 'METHOD_NOT_ALLOWED' },
        405,
        authCorsHeaders({ Allow: 'GET, POST, OPTIONS', 'Cache-Control': 'no-store' }),
      );
    }
    if (request.method === 'POST') {
      const headers = authCorsHeaders({
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      });
      headers.append('Set-Cookie', clearSessionCookieHeader());
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
    }
    const rawOriginParam = url.searchParams.has('return_origin')
      ? url.searchParams.get('return_origin')
      : url.searchParams.get('origin');
    const logoutOrigin = resolveReturnOrigin(rawOriginParam);
    const logoutPath = logoutOrigin === WIKI_ORIGIN ? '/me/' : '/';
    const headers = authCorsHeaders({
      Location: `${logoutOrigin}${logoutPath}`,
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

async function buildSignedEdgeAuthHeaders(request, session, signingSecret, { stripSyncKey = false } = {}) {
  const cleanHeaders = stripIncomingWikiHeaders(request.headers, {
    stripAuthCredentials: true,
    stripSyncKey,
  });
  const ts = String(Date.now());
  const sig = await signEdgeHmacHex(`${session.sub}:${ts}`, signingSecret);
  if (!sig) return null;

  const safeUsername = sanitizeHeaderDisplayText(session.username || '');
  const safeGlobalName = sanitizeHeaderDisplayText(session.global_name || session.username || '');
  const safeAvatar = sanitizeDiscordAvatarHash(session.avatar);

  cleanHeaders.set('x-sumi-wiki-user-id', String(session.sub));
  cleanHeaders.set('x-sumi-wiki-username', encodeURIComponent(safeUsername));
  cleanHeaders.set('x-sumi-wiki-global-name', encodeURIComponent(safeGlobalName));
  cleanHeaders.set('x-sumi-wiki-avatar', safeAvatar);
  cleanHeaders.set('x-sumi-wiki-auth-ts', ts);
  cleanHeaders.set('x-sumi-wiki-auth-sig', sig);
  return cleanHeaders;
}

function getRealmHubStub(env, hubKey = 'global') {
  const cleanHub = String(hubKey || 'global').trim().slice(0, 64) || 'global';
  if (env?.SUMI_REALM_HUB_DO && typeof env.SUMI_REALM_HUB_DO.idFromName === 'function') {
    const id = env.SUMI_REALM_HUB_DO.idFromName(cleanHub);
    return env.SUMI_REALM_HUB_DO.get(id);
  }
  if (env?.REALM_HUB && typeof env.REALM_HUB.fetch === 'function') {
    return env.REALM_HUB;
  }
  return null;
}

function getSepayQrStub(env) {
  if (env?.SUMI_SEPAY_QR_DO && typeof env.SUMI_SEPAY_QR_DO.idFromName === 'function') {
    const id = env.SUMI_SEPAY_QR_DO.idFromName(SEPAY_DO_SINGLETON_NAME);
    return env.SUMI_SEPAY_QR_DO.get(id);
  }
  if (env?.SEPAY_QR_DO && typeof env.SEPAY_QR_DO.fetch === 'function') {
    return env.SEPAY_QR_DO;
  }
  return null;
}

export async function handleRouterRequest(request, env = {}, ctx = undefined) {
  const url = new URL(request.url);
  const normPath = normalizeRouterPathname(url.pathname);
  if (!normPath.ok) {
    if (isSepayWebhookPath(url.pathname)) {
      return jsonResponse({ success: false }, 400, {
        'Cache-Control': 'no-store',
        'X-Sumi-Active-Node': 'cloudflare-do',
      });
    }
    return jsonResponse({ ok: false, error: 'INVALID_PATH' }, 400, { 'Cache-Control': 'no-store' });
  }

  const isAuthRoute = isDiscordAuthPath(normPath.lower);
  const isWikiMeRoute = isWikiMePath(normPath.lower);
  const isLiveMetaRoute = isLiveMetaPath(normPath.lower);
  const isRealmRoute = isRealmPath(normPath.lower);
  const isSepayRoute = isSepayPath(normPath.lower);
  const isSepayWebhookRoute = isSepayWebhookPath(normPath.lower);
  const isRealmDiscordRoute = isRealmDiscordPath(normPath.lower);
  const isRealmWebRoute = isRealmRoute && !isRealmDiscordRoute;
  const isRealmWsRoute = normPath.lower === '/api/realm/ws';
  const isWikiCors = isAuthRoute || isWikiMeRoute || isLiveMetaRoute || isRealmRoute;
  const corsAllowMethods = (isAuthRoute || isRealmRoute) ? 'GET, POST, OPTIONS' : 'GET, OPTIONS';

  if (request.method === 'OPTIONS' && isWikiCors) {
    return new Response(null, {
      status: 204,
      headers: applyWikiCorsHeaders(new Headers(), request, {
        allowMethods: corsAllowMethods,
        isPreflight: true,
      }),
    });
  }

  if (isAuthRoute) {
    const authRes = await handleDiscordAuthRoute(request, url, env, normPath);
    if (authRes) return authRes;
    const notFoundHeaders = applyWikiCorsHeaders(new Headers(), request, { allowMethods: corsAllowMethods });
    notFoundHeaders.set('Cache-Control', 'no-store');
    return jsonResponse({ ok: false, error: 'NOT_FOUND' }, 404, notFoundHeaders);
  }

  let forwardedHeaders = stripIncomingWikiHeaders(request.headers);

  // Native Cloudflare Durable Object routing for 100% of /api/sepay/* (ZERO home/Render proxy hops)
  if (isSepayRoute) {
    const sepayBaseHeaders = {
      'Cache-Control': 'no-store',
      'X-Sumi-Active-Node': 'cloudflare-do',
    };
    const safeSepayPath = encodeURI(normPath.pathname).replace(/\?/g, '%3F').replace(/#/g, '%23');

    if (isSepayWebhookRoute) {
      if (normPath.lower !== '/api/sepay/webhook') {
        return jsonResponse({ success: false }, 404, sepayBaseHeaders);
      }
      if (request.method !== 'POST') {
        return jsonResponse({ success: false }, 405, {
          ...sepayBaseHeaders,
          Allow: 'POST',
        });
      }
      let bodyRead;
      try {
        bodyRead = await readBoundedRequestBytes(request, SEPAY_MAX_WEBHOOK_BYTES);
      } catch {
        return jsonResponse({ success: false }, 400, sepayBaseHeaders);
      }
      if (!bodyRead.ok) {
        return jsonResponse({ success: false }, 413, sepayBaseHeaders);
      }
      const stub = getSepayQrStub(env);
      if (!stub) {
        return jsonResponse({ success: false }, 503, sepayBaseHeaders);
      }
      const doHeaders = new Headers(forwardedHeaders);
      doHeaders.delete('host');
      doHeaders.delete('content-length');
      try {
        const doRes = await stub.fetch(
          new Request(`https://do.internal${safeSepayPath}${url.search}`, {
            method: 'POST',
            headers: doHeaders,
            body: bodyRead.bytes,
          }),
        );
        const contentType = String(doRes.headers.get('content-type') || '').toLowerCase();
        if (!contentType.includes('application/json')) {
          await doRes.body?.cancel?.().catch(() => {});
          return jsonResponse(
            { success: false },
            doRes.status >= 400 ? doRes.status : 500,
            sepayBaseHeaders,
          );
        }
        const outHeaders = new Headers(doRes.headers);
        outHeaders.set('Cache-Control', 'no-store');
        outHeaders.set('X-Sumi-Active-Node', 'cloudflare-do');
        return new Response(doRes.body, { status: doRes.status, headers: outHeaders });
      } catch {
        return jsonResponse({ success: false }, 503, sepayBaseHeaders);
      }
    }

    // Internal /api/sepay/* endpoints: strictly fail-closed x-api-key (or Bearer ROUTER_ADMIN_SECRET on GET /api/sepay/health)
    const hasValidApiKey = await verifyBackendApiKeyHeader(request, env?.BACKEND_API_KEY);
    const isSepayHealthGet = request.method === 'GET' && normPath.lower === '/api/sepay/health';
    const hasValidAdminBearer = isSepayHealthGet
      ? await verifyBearerSecret(request, env?.ROUTER_ADMIN_SECRET)
      : false;
    if (!hasValidApiKey && !hasValidAdminBearer) {
      return jsonResponse(
        {
          ok: false,
          success: false,
          error: 'Unauthorized',
          message: 'Thiếu hoặc sai khóa xác thực x-api-key.',
        },
        401,
        sepayBaseHeaders,
      );
    }

    const stub = getSepayQrStub(env);
    if (!stub) {
      return jsonResponse(
        buildBotGhostSafeRouterErrorPayload({
          error: 'SEPAY_DO_UNAVAILABLE',
          mode: 'CLOUDFLARE_DO',
          node: 'cloudflare-do',
          pathname: normPath.pathname,
        }),
        503,
        sepayBaseHeaders,
      );
    }

    let internalBodyBytes = null;
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
      let bodyRead;
      try {
        bodyRead = await readBoundedRequestBytes(request, SEPAY_MAX_INTERNAL_BODY_BYTES);
      } catch {
        return jsonResponse(
          {
            ok: false,
            success: false,
            error: 'INVALID_JSON_BODY',
            message: 'Dữ liệu yêu cầu không hợp lệ.',
          },
          400,
          sepayBaseHeaders,
        );
      }
      if (!bodyRead.ok) {
        return jsonResponse(
          {
            ok: false,
            success: false,
            error: 'PAYLOAD_TOO_LARGE',
            message: 'Dữ liệu yêu cầu quá lớn (vượt giới hạn 128KB).',
          },
          413,
          sepayBaseHeaders,
        );
      }
      internalBodyBytes = bodyRead.bytes;
    }

    const doHeaders = new Headers(forwardedHeaders);
    doHeaders.delete('host');
    doHeaders.delete('content-length');
    doHeaders.delete('x-api-key');
    doHeaders.delete('authorization');
    doHeaders.delete('cookie');

    try {
      const doInit = { method: request.method, headers: doHeaders };
      if (internalBodyBytes !== null) {
        doInit.body = internalBodyBytes;
      }
      const doRes = await stub.fetch(
        new Request(`https://do.internal${safeSepayPath}${url.search}`, doInit),
      );
      const contentType = String(doRes.headers.get('content-type') || '').toLowerCase();
      if (doRes.status >= 400 && !contentType.includes('application/json')) {
        await doRes.body?.cancel?.().catch(() => {});
        return jsonResponse(
          buildBotGhostSafeRouterErrorPayload({
            error: 'SEPAY_DO_UNAVAILABLE',
            mode: 'CLOUDFLARE_DO',
            node: 'cloudflare-do',
            pathname: normPath.pathname,
          }),
          doRes.status,
          sepayBaseHeaders,
        );
      }
      const outHeaders = new Headers(doRes.headers);
      outHeaders.set('Cache-Control', 'no-store');
      outHeaders.set('X-Sumi-Active-Node', 'cloudflare-do');
      return new Response(doRes.body, { status: doRes.status, headers: outHeaders });
    } catch {
      return jsonResponse(
        buildBotGhostSafeRouterErrorPayload({
          error: 'SEPAY_DO_UNAVAILABLE',
          mode: 'CLOUDFLARE_DO',
          node: 'cloudflare-do',
          pathname: normPath.pathname,
        }),
        503,
        sepayBaseHeaders,
      );
    }
  }

  if (isWikiMeRoute) {
    const corsHeaders = applyWikiCorsHeaders(new Headers(), request, { allowMethods: 'GET, OPTIONS' });
    corsHeaders.set('Cache-Control', 'no-store');

    if (request.method !== 'GET') {
      return jsonResponse(
        { ok: false, error: 'METHOD_NOT_ALLOWED_READ_ONLY' },
        405,
        corsHeaders,
      );
    }

    const oauthCfg = getTrimmedOAuthConfig(env);
    const session = oauthCfg.configured ? await readValidWikiSession(request, env) : null;
    if (!session) {
      return jsonResponse(
        {
          ok: false,
          authenticated: false,
          configured: oauthCfg.configured,
          error: 'UNAUTHENTICATED',
        },
        401,
        corsHeaders,
      );
    }

    const cleanHeaders = await buildSignedEdgeAuthHeaders(request, session, oauthCfg.adminSecret);
    if (!cleanHeaders) {
      return jsonResponse(
        {
          ok: false,
          authenticated: false,
          configured: false,
          error: 'AUTH_SECRET_MISSING',
        },
        503,
        corsHeaders,
      );
    }
    forwardedHeaders = cleanHeaders;
  }

  if (isRealmWebRoute) {
    const realmCorsHeaders = applyWikiCorsHeaders(new Headers(), request, {
      allowMethods: isRealmWsRoute ? 'GET, OPTIONS' : 'GET, POST, OPTIONS',
    });
    realmCorsHeaders.set('Cache-Control', 'no-store');

    const incomingOrigin = String(request.headers.get('Origin') || '').trim();
    if (isRealmWsRoute && request.headers.has('Origin') && !isAllowedWikiCorsOrigin(incomingOrigin)) {
      return jsonResponse(
        { ok: false, error: 'FORBIDDEN_ORIGIN' },
        403,
        { Vary: 'Origin', 'Cache-Control': 'no-store' },
      );
    }

    if (isRealmWsRoute && request.method !== 'GET') {
      return jsonResponse(
        { ok: false, error: 'METHOD_NOT_ALLOWED' },
        405,
        new Headers([...realmCorsHeaders.entries(), ['Allow', 'GET, OPTIONS']]),
      );
    }
    if (!isRealmWsRoute && request.method !== 'GET' && request.method !== 'POST') {
      return jsonResponse(
        { ok: false, error: 'METHOD_NOT_ALLOWED' },
        405,
        new Headers([...realmCorsHeaders.entries(), ['Allow', 'GET, POST, OPTIONS']]),
      );
    }

    const oauthCfg = getTrimmedOAuthConfig(env);
    const session = oauthCfg.configured ? await readValidWikiSession(request, env) : null;
    if (!session) {
      return jsonResponse(
        {
          ok: false,
          authenticated: false,
          configured: oauthCfg.configured,
          error: 'UNAUTHENTICATED',
        },
        401,
        realmCorsHeaders,
      );
    }

    const edgeSigningSecret = String(env?.EDGE_AUTH_SECRET || '').trim() || oauthCfg.adminSecret;
    const cleanHeaders = await buildSignedEdgeAuthHeaders(request, session, edgeSigningSecret, {
      stripSyncKey: true,
    });
    if (!cleanHeaders) {
      return jsonResponse(
        {
          ok: false,
          authenticated: false,
          configured: false,
          error: 'AUTH_SECRET_MISSING',
        },
        503,
        realmCorsHeaders,
      );
    }

    if (isRealmWsRoute) {
      if (!isAllowedWikiCorsOrigin(incomingOrigin)) {
        return jsonResponse(
          { ok: false, error: 'FORBIDDEN_ORIGIN' },
          403,
          { Vary: 'Origin', 'Cache-Control': 'no-store' },
        );
      }
      if (String(request.headers.get('Upgrade') || '').toLowerCase() !== 'websocket') {
        return jsonResponse({ ok: false, error: 'UPGRADE_REQUIRED' }, 426, realmCorsHeaders);
      }
      const hubKey = url.searchParams.get('season_id') || url.searchParams.get('hub') || 'global';
      const stub = getRealmHubStub(env, hubKey);
      if (!stub) {
        return jsonResponse({ ok: false, error: 'REALM_HUB_UNAVAILABLE' }, 503, realmCorsHeaders);
      }
      return stub.fetch(new Request(request.url, { method: 'GET', headers: cleanHeaders }));
    }

    forwardedHeaders = cleanHeaders;
  }

  if (normPath.lower === '/_router/health') {
    const control = getControlClient(env);
    const mode = await resolveCurrentRoutingMode(env, control, { bypassCache: true });
    const chain = resolveRouteChain(mode, normPath.pathname);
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
    return jsonResponse(
      { ok: true, mode, activeNodeResolved, chain, nodes },
      200,
      { 'Cache-Control': 'no-store' },
    );
  }

  if (normPath.lower === '/_router/mode' && request.method === 'POST') {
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

  if (normPath.lower === '/_router/db-state' && request.method === 'GET') {
    const control = getControlClient(env);
    const state = await control.getDbState();
    return jsonResponse(state, 200, { 'Cache-Control': 'no-store' });
  }

  if (normPath.lower === '/_router/db-health' && request.method === 'GET') {
    const control = getControlClient(env);
    const [state, legacy, tuf, supa] = await Promise.all([
      control.getDbState(),
      probeDbSource('legacy', env),
      probeDbSource('tuf', env),
      probeDbSource('supa', env),
    ]);
    return jsonResponse(
      {
        ok: true,
        state,
        sources: { legacy, tuf, supa },
      },
      200,
      { 'Cache-Control': 'no-store' },
    );
  }

  if (
    (normPath.lower === '/_router/db-mode' || normPath.lower === '/_router/db-failover')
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
    const action = normPath.lower === '/_router/db-failover'
      ? 'reportFailover'
      : String(body.action || (body.mode || body.selectedMode ? 'setMode' : ''));

    let actionPayload = body;
    if (action === 'reportFailover') {
      const currentState = await control.getDbState();
      const failedSource = String(body.failedSource || currentState.activeWriter || 'legacy').toLowerCase();
      // Review Focus #3: verify from Cloudflare edge before accepting failover from ANY reporter (render/tuf/legacy)
      if (body.probeOk !== true) {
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

  if (normPath.lower === '/_router/realm-broadcast') {
    if (request.method !== 'POST') {
      return jsonResponse({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405, { Allow: 'POST' });
    }
    if (!(await verifyBearerSecret(request, env?.ROUTER_ADMIN_SECRET))) {
      return jsonResponse({ ok: false, error: 'UNAUTHORIZED' }, 401);
    }
    const parsedBody = await parseJsonObjectBody(request);
    if (!parsedBody.ok) {
      return jsonResponse({ ok: false, error: parsedBody.error }, 400);
    }
    const body = parsedBody.body;
    const hubKey = body.hub || body.season_id || 'global';
    const stub = getRealmHubStub(env, hubKey);
    if (!stub) {
      return jsonResponse({ ok: false, error: 'REALM_HUB_UNAVAILABLE' }, 503);
    }
    const channelKey = body.channelKey || body.channel || 'global';
    const payload = body.payload !== undefined ? body.payload : body;
    if (typeof stub.broadcastRealmEvent === 'function') {
      const result = await stub.broadcastRealmEvent(channelKey, payload);
      return jsonResponse(result, 200);
    }
    const hubRes = await stub.fetch('https://do.internal/broadcast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channelKey, payload }),
    });
    const hubJson = await hubRes.json().catch(() => ({ ok: hubRes.ok }));
    return jsonResponse(hubJson, hubRes.status || 200);
  }

  // Cache invalidation fan-out across all 3 nodes (with strict Worker secret verification + bounded body cap + fail-closed 401/413/502 + edge purgeUrls)
  if (normPath.lower === '/api/admin/invalidate-cache' && request.method === 'POST') {
    const noStoreHeaders = { 'Cache-Control': 'no-store' };
    if (!(await verifyInvalidateCacheRequestAuth(request, env))) {
      return jsonResponse({ ok: false, error: 'UNAUTHORIZED' }, 401, noStoreHeaders);
    }
    if (parseContentLengthExceeds(request, ADMIN_INVALIDATE_MAX_BYTES)) {
      return jsonResponse({ ok: false, error: 'PAYLOAD_TOO_LARGE' }, 413, noStoreHeaders);
    }
    let bodyRead;
    try {
      bodyRead = await readBoundedRequestBytes(request, ADMIN_INVALIDATE_MAX_BYTES);
    } catch {
      return jsonResponse({ ok: false, error: 'INVALID_BODY' }, 400, noStoreHeaders);
    }
    if (!bodyRead.ok) {
      return jsonResponse({ ok: false, error: 'PAYLOAD_TOO_LARGE' }, 413, noStoreHeaders);
    }
    const bodyText = new TextDecoder().decode(bodyRead.bytes);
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
          `${base}${normPath.pathname}${url.search}`,
          {
            method: 'POST',
            headers: forwardedHeaders,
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
      return jsonResponse({ ok: false, error: 'UNAUTHORIZED', fanOut: results }, unauthorizedResult.status, noStoreHeaders);
    }
    if (!results.some((r) => r.ok)) {
      return jsonResponse({ ok: false, error: 'INVALIDATE_FANOUT_FAILED', fanOut: results }, 502, noStoreHeaders);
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
    return jsonResponse(
      {
        ok: true,
        fanOut: results,
        ...(Array.isArray(parsedBody?.purgeUrls) ? { purgedCount } : {}),
      },
      200,
      noStoreHeaders,
    );
  }

  // Cloudflare Edge Image Cache for renderable GET card/report/preview routes
  const edgeCache = env?.__EDGE_CACHE || (typeof caches !== 'undefined' ? caches.default : null);
  const isEdgeCacheableImageRequest = Boolean(
    edgeCache
    && request.method === 'GET'
    && isEdgeCacheableImageRoute(normPath.lower),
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
  const chain = resolveRouteChain(mode, normPath.lower);
  const isIdempotent = ['GET', 'HEAD', 'OPTIONS'].includes(request.method);
  const failoverStatuses = isIdempotent ? IDEMPOTENT_FAILOVER_STATUSES : MUTATION_FAILOVER_STATUSES;
  const bodyBuf = ['GET', 'HEAD'].includes(request.method) ? null : await request.arrayBuffer();
  const safeNormPath = encodeURI(normPath.pathname).replace(/\?/g, '%3F').replace(/#/g, '%23');

  const isBotGhostApi = isBotGhostRouterApiPath(normPath.lower);

  if (isRealmRoute && chain.length === 0) {
    const unavailableHeaders = applyWikiCorsHeaders(new Headers(), request, { allowMethods: corsAllowMethods });
    unavailableHeaders.set('Cache-Control', 'no-store');
    const unavailablePayload = isBotGhostApi
      ? buildBotGhostSafeRouterErrorPayload({
          error: 'REALM_HOME_NODES_REQUIRED',
          mode,
          pathname: normPath.pathname,
        })
      : { ok: false, error: 'REALM_HOME_NODES_REQUIRED', mode };
    return jsonResponse(
      unavailablePayload,
      503,
      unavailableHeaders,
    );
  }

  for (let i = 0; i < chain.length; i += 1) {
    const nodeKey = chain[i];
    const targetUrl = `${NODES[nodeKey]}${safeNormPath}${url.search}`;
    const isLast = i === chain.length - 1;
    // Prevent split-brain mutations on Render when local home nodes (legacy/tuf) failed over
    // while activeWriter is still a home DB ('legacy' or 'tuf').
    if (!isIdempotent && nodeKey === 'render' && i > 0 && SPLIT_BRAIN_FENCE_MODES.has(mode)) {
      const dbState = await control.getDbState().catch(() => null);
      const activeWriter = String(dbState?.activeWriter || 'legacy').toLowerCase();
      if (activeWriter !== 'supa') {
        const fenceHeaders = new Headers({
          'X-Sumi-Active-Node': nodeKey,
          'X-Sumi-Routing-Mode': mode,
          'Cache-Control': 'no-store',
        });
        const fencePayload = isBotGhostApi
          ? buildBotGhostSafeRouterErrorPayload({
              error: 'ACTIVE_WRITER_UNREACHABLE',
              mode,
              node: nodeKey,
              pathname: normPath.pathname,
            })
          : { ok: false, error: 'ACTIVE_WRITER_UNREACHABLE', mode, node: nodeKey };
        return jsonResponse(fencePayload, 503, fenceHeaders);
      }
    }
    const hopTimeoutMs = resolveHopTimeoutMs(normPath.lower, { isIdempotent, isLast });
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
      if (!isLast && failoverStatuses.has(res.status)) {
        await res.body?.cancel?.().catch(() => {});
        continue;
      }
      const outHeaders = new Headers(res.headers);
      outHeaders.set('X-Sumi-Active-Node', nodeKey);
      outHeaders.set('X-Sumi-Routing-Mode', mode);
      if (normPath.lower.startsWith('/api/profile/') || normPath.lower.startsWith('/api/rank/')) {
        outHeaders.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        outHeaders.set('CDN-Cache-Control', 'no-store');
        outHeaders.set('Pragma', 'no-cache');
      }
      if (isWikiMeRoute || isLiveMetaRoute || isRealmRoute) {
        applyWikiCorsHeaders(outHeaders, request, { allowMethods: corsAllowMethods });
        if (isWikiMeRoute || isRealmRoute) {
          outHeaders.set('Cache-Control', 'no-store');
        }
      }
      const contentType = String(res.headers.get('content-type') || '').toLowerCase();
      if (
        isBotGhostApi
        && !isEdgeCacheableImageRoute(normPath.lower)
        && !/\.(webp|png|gif|jpe?g)$/i.test(normPath.lower)
        && !/\/view(?:\/|$)/i.test(normPath.lower)
        && res.status >= 400
        && !contentType.includes('application/json')
      ) {
        await res.body?.cancel?.().catch(() => {});
        const cleanErrHeaders = new Headers({
          'X-Sumi-Active-Node': nodeKey,
          'X-Sumi-Routing-Mode': mode,
          'Cache-Control': 'no-store',
        });
        const upstreamErrCode = (res.status === 504 || res.status === 524 || res.status === 522 || res.status === 408)
          ? 'UPSTREAM_GATEWAY_TIMEOUT'
          : (res.status === 502 || res.status === 520 || res.status === 521 || res.status === 523 || res.status === 525 || res.status === 526 || res.status === 530
            ? 'BAD_GATEWAY'
            : (res.status === 503
              ? 'SERVICE_UNAVAILABLE'
              : (res.status === 429
                ? 'RATE_LIMITED'
                : (res.status === 403
                  ? 'FORBIDDEN'
                  : (res.status === 404
                    ? 'NOT_FOUND'
                    : (res.status >= 500 ? 'UPSTREAM_INTERNAL_ERROR' : `UPSTREAM_HTTP_${res.status}`))))));
        return jsonResponse(
          buildBotGhostSafeRouterErrorPayload({
            error: upstreamErrCode,
            mode,
            node: nodeKey,
            pathname: normPath.pathname,
          }),
          res.status,
          cleanErrHeaders,
        );
      }
      if (isEdgeCacheableImageRequest && cacheKey && res.status === 200 && contentType.startsWith('image/')) {
        const upstreamCacheControl = String(res.headers.get('cache-control') || '').trim();
        const upstreamVary = String(res.headers.get('vary') || '');
        const hasSetCookie = Boolean(res.headers.get('set-cookie'));
        if (
          hasSetCookie
          || /(?:^|,)\s*\*\s*(?:,|$)/.test(upstreamVary)
          || /\b(no-store|no-cache|private|max-age=0)\b/i.test(upstreamCacheControl)
        ) {
          if (upstreamCacheControl) outHeaders.set('Cache-Control', upstreamCacheControl);
          outHeaders.set('X-Sumi-Edge-Cache', 'BYPASS');
          return new Response(res.body, { status: res.status, headers: outHeaders });
        }
        const bodyBytes = await res.arrayBuffer();
        outHeaders.delete('content-encoding');
        outHeaders.delete('transfer-encoding');
        outHeaders.delete('set-cookie');
        outHeaders.set('Content-Length', String(bodyBytes.byteLength));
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
      const clientRes = new Response(res.body, { status: res.status, headers: outHeaders });
      if (
        request.method !== 'HEAD'
        && res.status === 200
        && contentType.includes('application/json')
        && edgeCache
        && typeof edgeCache.match === 'function'
        && typeof edgeCache.put === 'function'
        && ctx
        && typeof ctx.waitUntil === 'function'
        && !isTruthyEnvFlag(env?.DISABLE_EDGE_PREWARM)
        && isEdgePrewarmSourceRoute(normPath.lower)
      ) {
        try {
          const clonedForPrewarm = clientRes.clone();
          ctx.waitUntil(
            prewarmEdgeImagesFromJsonResponse(clonedForPrewarm, {
              edgeCache,
              nodeKey,
              mode,
            }).catch(() => {}),
          );
        } catch {
          // Clone errors must never fail the client response
        }
      }
      return clientRes;
    } catch {
      if (isLast || !isIdempotent) {
        const errHeaders = new Headers();
        if (isWikiMeRoute || isLiveMetaRoute || isRealmRoute) {
          applyWikiCorsHeaders(errHeaders, request, { allowMethods: corsAllowMethods });
          if (isWikiMeRoute || isRealmRoute) errHeaders.set('Cache-Control', 'no-store');
        }
        if (isBotGhostApi) {
          errHeaders.set('Cache-Control', 'no-store');
        }
        const errCode = isLast ? 'ALL_NODES_UNREACHABLE' : 'UPSTREAM_TIMEOUT_NO_RETRY';
        const errPayload = isBotGhostApi
          ? buildBotGhostSafeRouterErrorPayload({
              error: errCode,
              mode,
              node: nodeKey,
              pathname: normPath.pathname,
            })
          : { ok: false, error: errCode, mode, node: nodeKey };
        return jsonResponse(errPayload, 504, errHeaders);
      }
    }
  }
  const gwHeaders = new Headers();
  if (isWikiMeRoute || isLiveMetaRoute || isRealmRoute) {
    applyWikiCorsHeaders(gwHeaders, request, { allowMethods: corsAllowMethods });
    if (isWikiMeRoute || isRealmRoute) gwHeaders.set('Cache-Control', 'no-store');
  }
  if (isBotGhostApi) {
    gwHeaders.set('Cache-Control', 'no-store');
    return jsonResponse(
      buildBotGhostSafeRouterErrorPayload({
        error: 'BAD_GATEWAY',
        mode,
        node: chain[chain.length - 1] || null,
        pathname: normPath.pathname,
      }),
      502,
      gwHeaders,
    );
  }
  return new Response('Bad Gateway', { status: 502, headers: gwHeaders });
}
