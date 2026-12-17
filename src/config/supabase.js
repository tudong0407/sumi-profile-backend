import os from 'node:os';
import { createClient } from '@supabase/supabase-js';
import WebSocket from 'ws';
import dotenv from 'dotenv';

dotenv.config();

if (typeof globalThis.WebSocket === 'undefined') {
  globalThis.WebSocket = WebSocket;
}

const TRANSIENT_STATUSES = new Set([502, 503, 521, 522, 523, 524, 530]);
const VALID_MODES = new Set(['LEGACY', 'TUF', 'SUPA']);
const VALID_SOURCES = new Set(['legacy', 'tuf', 'supa']);
const DEFAULT_SOURCE_CHAINS = {
  LEGACY: ['legacy', 'tuf', 'supa'],
  TUF: ['tuf', 'supa'],
  SUPA: ['supa'],
};

const DEFAULT_PRIMARY_TIMEOUT_MS = Number(process.env.SUPABASE_PRIMARY_TIMEOUT_MS || 4500);
const DEFAULT_CLOUD_TIMEOUT_MS = Number(process.env.SUPABASE_CLOUD_TIMEOUT_MS || 8000);
const DEFAULT_CIRCUIT_COOLDOWN_MS = Number(process.env.SUPABASE_CIRCUIT_COOLDOWN_MS || 5_000);
const DEFAULT_DB_STATE_POLL_MS = Number(process.env.DB_STATE_POLL_INTERVAL_MS || 10_000);
const DEFAULT_STATE_FETCH_TIMEOUT_MS = Number(process.env.DB_STATE_FETCH_TIMEOUT_MS || 1800);
const DEFAULT_FAILOVER_DEBOUNCE_MS = Number(process.env.DB_FAILOVER_DEBOUNCE_MS || 3000);
const DEFAULT_CLOUD_SUPA_URL = 'https://lfvtysacdoadtvskqgkt.supabase.co';
const DEFAULT_ROUTER_URL = 'https://api.thodong.com';

export function normalizeBaseUrl(raw) {
  return String(raw || '').trim().replace(/\/+$/, '');
}

function extractSafeHost(rawUrl) {
  try {
    return new URL(normalizeBaseUrl(rawUrl)).host;
  } catch {
    return null;
  }
}

const SUBNET_CACHE_TTL_MS = 60_000;
const LAN_DISCOVERY_CACHE_TTL_MS = 5 * 60_000;
const LAN_DISCOVERY_NEGATIVE_TTL_MS = 30_000;
const LAN_DISCOVERY_PROBE_TIMEOUT_MS = 900;
const DEFAULT_LEGACY_LAN_CANDIDATES = Object.freeze([
  'http://192.168.1.4:5435',
  'http://DESKTOP-30VCHTH.local:5435',
]);
let cachedSubnetPrefixes = null;
let cachedSubnetAt = 0;
let discoveredLegacyLan = null;
let inFlightLegacyLanDiscovery = null;

export function __resetSubnetCacheForTest() {
  cachedSubnetPrefixes = null;
  cachedSubnetAt = 0;
}

export function __resetLanDiscoveryCacheForTest() {
  discoveredLegacyLan = null;
  inFlightLegacyLanDiscovery = null;
}

function isIpv41921681Url(rawUrl) {
  try {
    const hostname = new URL(normalizeBaseUrl(rawUrl)).hostname.replace(/^\[|\]$/g, '');
    const octets = parseIpv4Octets(hostname);
    return Boolean(octets && octets[0] === 192 && octets[1] === 168 && octets[2] === 1);
  } catch {
    return false;
  }
}

function getLegacyLanDiscoveryCandidates(failedPrimaryUrl, customCandidates = null) {
  const cleanFailed = normalizeBaseUrl(failedPrimaryUrl).toLowerCase();
  const envRaw = String(process.env.DB_URL_LEGACY_LAN_CANDIDATES || '').trim();
  const envList = envRaw ? envRaw.split(',').map((s) => normalizeBaseUrl(s)).filter(Boolean) : [];
  const sourceList = Array.isArray(customCandidates)
    ? customCandidates
    : [...envList, ...DEFAULT_LEGACY_LAN_CANDIDATES];
  const seen = new Set();
  const out = [];
  for (const raw of sourceList) {
    const clean = normalizeBaseUrl(raw);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (key === cleanFailed || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

async function probeSingleLegacyLanCandidate(candidateBase, fetchImpl, timeoutMs, externalSignal = null) {
  const controller = new AbortController();
  let timer = null;
  const onExternalAbort = () => controller.abort(externalSignal?.reason || new Error('LAN discovery cancelled'));
  if (externalSignal) {
    if (externalSignal.aborted) return null;
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timeoutPromise = new Promise((resolve) => {
    timer = setTimeout(() => {
      controller.abort(new Error(`LAN discovery timeout (${timeoutMs}ms)`));
      resolve(null);
    }, timeoutMs);
    timer.unref?.();
  });

  const probePromise = (async () => {
    try {
      const resp = await fetchImpl(`${candidateBase}/health`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!resp || !resp.ok) {
        await resp?.body?.cancel?.().catch(() => {});
        return null;
      }
      const data = await resp.json().catch(() => null);
      if (data && typeof data === 'object' && !Array.isArray(data) && data.ok === true) {
        const svc = String(data.service || '').trim().toLowerCase();
        const role = String(data.nodeRole || '').trim().toLowerCase();
        if ((!svc || svc === 'sumi-local-postgrest') && (!role || role === 'legacy')) {
          return candidateBase;
        }
      }
      return null;
    } catch {
      return null;
    }
  })();

  try {
    return await Promise.race([probePromise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

async function probeFirstHealthyLegacyLanCandidate(candList, fetchImpl, timeoutMs) {
  if (!Array.isArray(candList) || candList.length === 0) return null;
  const raceController = new AbortController();
  let settled = false;
  let remaining = candList.length;

  return new Promise((resolve) => {
    const finish = (winner) => {
      if (settled) return;
      settled = true;
      if (winner) {
        raceController.abort(new Error('LAN discovery winner found'));
      }
      resolve(winner);
    };

    for (const cand of candList) {
      probeSingleLegacyLanCandidate(cand, fetchImpl, timeoutMs, raceController.signal)
        .then((res) => {
          if (typeof res === 'string' && res.length > 0) {
            finish(res);
            return;
          }
          remaining -= 1;
          if (remaining <= 0) finish(null);
        })
        .catch(() => {
          remaining -= 1;
          if (remaining <= 0) finish(null);
        });
    }
  });
}

export async function discoverLegacyLanEndpoint({
  failedPrimaryUrl,
  fetchImpl = globalThis.fetch,
  timeoutMs = LAN_DISCOVERY_PROBE_TIMEOUT_MS,
  now = () => Date.now(),
  candidates = null,
} = {}) {
  const cleanFailed = normalizeBaseUrl(failedPrimaryUrl);
  if (!cleanFailed) return null;
  const nowMs = now();
  if (
    discoveredLegacyLan
    && nowMs < discoveredLegacyLan.expiresAt
    && discoveredLegacyLan.originalPrimary === cleanFailed
  ) {
    return discoveredLegacyLan.url;
  }

  const useSharedInFlight = fetchImpl === globalThis.fetch && candidates === null;
  if (useSharedInFlight && inFlightLegacyLanDiscovery) {
    return inFlightLegacyLanDiscovery;
  }

  const candList = getLegacyLanDiscoveryCandidates(cleanFailed, candidates);
  if (candList.length === 0) return null;

  const runProbe = async () => {
    const foundUrl = await probeFirstHealthyLegacyLanCandidate(candList, fetchImpl, timeoutMs);
    const finishMs = now();
    discoveredLegacyLan = {
      url: foundUrl,
      originalPrimary: cleanFailed,
      expiresAt: finishMs + (foundUrl ? LAN_DISCOVERY_CACHE_TTL_MS : LAN_DISCOVERY_NEGATIVE_TTL_MS),
    };
    return foundUrl;
  };

  let promiseRef = null;
  promiseRef = runProbe().finally(() => {
    if (useSharedInFlight && inFlightLegacyLanDiscovery === promiseRef) {
      inFlightLegacyLanDiscovery = null;
    }
  });
  if (useSharedInFlight) {
    inFlightLegacyLanDiscovery = promiseRef;
  }
  return promiseRef;
}

function parseIpv4Octets(host) {
  const m = String(host || '').match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return null;
  const octets = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  if (octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) return null;
  return octets;
}

function isPrivateRfc1918Ipv4(octets) {
  if (!octets) return false;
  const [a, b] = octets;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

function octetsToInt32(octets) {
  return ((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0;
}

function parseSubnetMaskInt(entry) {
  if (entry && typeof entry.cidr === 'string') {
    const m = entry.cidr.trim().match(/\/(\d{1,2})$/);
    if (m) {
      const prefixLen = Number(m[1]);
      if (Number.isInteger(prefixLen) && prefixLen >= 1 && prefixLen <= 32) {
        return (0xffffffff << (32 - prefixLen)) >>> 0;
      }
    }
  }
  if (entry && typeof entry.netmask === 'string') {
    const maskOctets = parseIpv4Octets(entry.netmask.trim());
    if (maskOctets) {
      const maskInt = octetsToInt32(maskOctets);
      if (maskInt > 0) return maskInt;
    }
  }
  return 0xffffff00; // Default /24 when cidr/netmask omitted
}

function isPrivateRfc1918Url(rawUrl) {
  try {
    const hostname = new URL(normalizeBaseUrl(rawUrl)).hostname.replace(/^\[|\]$/g, '');
    const octets = parseIpv4Octets(hostname);
    return Boolean(octets && octets[0] !== 127 && isPrivateRfc1918Ipv4(octets));
  } catch {
    return false;
  }
}

function collectLocalIpv4Subnets(ifacesObj) {
  const subnets = [];
  const seen = new Set();
  if (!ifacesObj || typeof ifacesObj !== 'object') return subnets;
  for (const entries of Object.values(ifacesObj)) {
    if (!Array.isArray(entries)) continue;
    for (const entry of entries) {
      if (!entry || entry.internal) continue;
      if (entry.family !== 'IPv4' && entry.family !== 4) continue;
      const octets = parseIpv4Octets(entry.address);
      if (!octets || octets[0] === 0 || octets[0] === 127 || (octets[0] === 169 && octets[1] === 254)) continue;
      const ipInt = octetsToInt32(octets);
      const maskInt = parseSubnetMaskInt(entry);
      const networkInt = (ipInt & maskInt) >>> 0;
      const dedupKey = `${networkInt}/${maskInt}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);
      subnets.push({ networkInt, maskInt });
    }
  }
  return subnets;
}

/**
 * Checks whether a URL targeting a private RFC1918 LAN IPv4 shares a subnet
 * with a non-internal local interface (honoring CIDR/netmask, defaulting to /24).
 * Loopback and public hostnames always return true.
 */
export function isLanUrlReachableOnLocalSubnet(rawUrl, { nowMs = Date.now(), interfaces = null } = {}) {
  const clean = normalizeBaseUrl(rawUrl);
  if (!clean) return false;
  let hostname = '';
  try {
    hostname = new URL(clean).hostname.replace(/^\[|\]$/g, '').toLowerCase();
  } catch {
    return false;
  }
  if (!hostname || hostname === 'localhost' || hostname === '::1') {
    return true;
  }
  const octets = parseIpv4Octets(hostname);
  if (!octets) {
    return true;
  }
  if (octets[0] === 127 || !isPrivateRfc1918Ipv4(octets)) {
    return true;
  }

  let subnets;
  if (interfaces !== null && interfaces !== undefined) {
    subnets = collectLocalIpv4Subnets(interfaces);
  } else {
    if (!cachedSubnetPrefixes || nowMs < cachedSubnetAt || nowMs - cachedSubnetAt >= SUBNET_CACHE_TTL_MS) {
      cachedSubnetPrefixes = collectLocalIpv4Subnets(os.networkInterfaces());
      cachedSubnetAt = nowMs;
    }
    subnets = cachedSubnetPrefixes;
  }

  const targetInt = octetsToInt32(octets);
  return subnets.some((s) => ((targetInt & s.maskInt) >>> 0) === s.networkInt);
}

export function resolveNodeRole(env = process.env) {
  const explicit = String(env?.NODE_ROLE || '').trim().toLowerCase();
  if (explicit === 'legacy' || explicit === 'tuf' || explicit === 'render') {
    return explicit;
  }
  const renderFlag = String(env?.RENDER || '').trim().toLowerCase();
  if (renderFlag === 'true' || renderFlag === '1') {
    return 'render';
  }
  const supaUrl = normalizeBaseUrl(env?.SUPABASE_URL);
  if (/^https?:\/\/192\.168\./i.test(supaUrl)) {
    return 'tuf';
  }
  if (/^https?:\/\/supa\.thodong\.com/i.test(supaUrl)) {
    return 'render';
  }
  return 'legacy';
}

export function getDbNodeUrlMap(env = process.env) {
  const role = resolveNodeRole(env);
  const rawSupaUrl = normalizeBaseUrl(env?.SUPABASE_URL);
  const rawSupaFallback = normalizeBaseUrl(env?.SUPABASE_FALLBACK_URL);
  const isSupaCo = /\.supabase\.co/i.test(rawSupaUrl);

  const legacyPrimary =
    normalizeBaseUrl(env?.DB_URL_LEGACY) ||
    (role === 'legacy'
      ? (rawSupaUrl && !isSupaCo ? rawSupaUrl : 'http://127.0.0.1:5435')
      : role === 'tuf'
        ? (rawSupaUrl && /^https?:\/\/192\.168\./i.test(rawSupaUrl) ? rawSupaUrl : 'http://192.168.1.91:5435')
        : 'https://supa.thodong.com');

  const legacyFallback =
    env?.DB_URL_LEGACY_FALLBACK !== undefined
      ? normalizeBaseUrl(env.DB_URL_LEGACY_FALLBACK)
      : (role === 'render' || role === 'legacy'
          ? ''
          : (rawSupaFallback || 'https://supa.thodong.com'));

  const tufPrimary =
    normalizeBaseUrl(env?.DB_URL_TUF) ||
    (role === 'tuf' ? 'http://127.0.0.1:5435' : 'https://tuf-supa.thodong.com');

  const tufFallback =
    env?.DB_URL_TUF_FALLBACK !== undefined
      ? normalizeBaseUrl(env.DB_URL_TUF_FALLBACK)
      : (role === 'render' || role === 'tuf' ? '' : 'https://tuf-supa.thodong.com');

  const supaPrimary =
    normalizeBaseUrl(env?.DB_URL_SUPA || env?.SUPABASE_CLOUD_URL) ||
    (isSupaCo ? rawSupaUrl : DEFAULT_CLOUD_SUPA_URL);

  return {
    DB_URL_LEGACY: legacyPrimary,
    DB_URL_LEGACY_FALLBACK: legacyFallback,
    DB_URL_TUF: tufPrimary,
    DB_URL_TUF_FALLBACK: tufFallback,
    DB_URL_SUPA: supaPrimary,
  };
}

function createDefaultControlState(nowMs = Date.now()) {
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

function normalizeControlState(raw, nowMs = Date.now()) {
  const base = createDefaultControlState(nowMs);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;

  const rawMode = String(raw.selectedMode || '').trim().toUpperCase();
  const selectedMode = VALID_MODES.has(rawMode) ? rawMode : base.selectedMode;
  const modeDefaultSource = selectedMode.toLowerCase();

  const rawWriter = String(raw.activeWriter || '').trim().toLowerCase();
  const activeWriter = VALID_SOURCES.has(rawWriter) ? rawWriter : modeDefaultSource;

  const rawEffective = String(raw.effectiveSource || '').trim().toLowerCase();
  const effectiveSource = VALID_SOURCES.has(rawEffective) ? rawEffective : activeWriter;

  const parsedEpoch = Number(raw.writerEpoch);
  const writerEpoch = Number.isFinite(parsedEpoch) && parsedEpoch >= 1
    ? Math.floor(parsedEpoch)
    : base.writerEpoch;

  let syncLock = null;
  if (raw.syncLock && typeof raw.syncLock === 'object' && !Array.isArray(raw.syncLock)) {
    const owner = String(raw.syncLock.owner || 'legacy').trim().toLowerCase();
    const expMs = raw.syncLock.expiresAt ? Date.parse(raw.syncLock.expiresAt) : NaN;
    if (!Number.isFinite(expMs) || nowMs < expMs) {
      syncLock = {
        owner: VALID_SOURCES.has(owner) ? owner : 'legacy',
        reason: String(raw.syncLock.reason || 'CATCHUP_IN_PROGRESS'),
        startedAt: raw.syncLock.startedAt || new Date(nowMs).toISOString(),
        expiresAt: raw.syncLock.expiresAt || null,
      };
    }
  }

  const wm = raw.syncWatermarks && typeof raw.syncWatermarks === 'object' ? raw.syncWatermarks : {};
  const readWm = (val) => (val !== null && val !== undefined && val !== '' && typeof val !== 'boolean' && Number.isFinite(Number(val)) && Number(val) >= 0 ? Number(val) : 0);
  const syncWatermarks = {
    legacy: readWm(wm.legacy),
    tuf: readWm(wm.tuf),
    supa: readWm(wm.supa),
    tufMirroredToSupa: readWm(wm.tufMirroredToSupa),
  };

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

function readUrlsFromNodeMap(nodeUrlMap) {
  const map = nodeUrlMap && typeof nodeUrlMap === 'object' ? nodeUrlMap : getDbNodeUrlMap();
  const pickPrimaryAndFallback = (envKey, envFbKey, objKey, objFbKey) => {
    const objVal = map[objKey];
    let primary = normalizeBaseUrl(map[envKey]);
    let fallback = normalizeBaseUrl(map[envFbKey]);

    if (!primary) {
      if (typeof objVal === 'string') {
        primary = normalizeBaseUrl(objVal);
      } else if (Array.isArray(objVal)) {
        primary = normalizeBaseUrl(objVal[0]);
        if (!fallback) fallback = normalizeBaseUrl(objVal[1]);
      } else if (objVal && typeof objVal === 'object') {
        primary = normalizeBaseUrl(objVal.primary || objVal.url);
        if (!fallback) fallback = normalizeBaseUrl(objVal.fallback);
      }
    }
    if (!fallback && typeof map[objFbKey] === 'string') {
      fallback = normalizeBaseUrl(map[objFbKey]);
    }
    return { primary, fallback };
  };

  return {
    legacy: pickPrimaryAndFallback('DB_URL_LEGACY', 'DB_URL_LEGACY_FALLBACK', 'legacy', 'legacyFallback'),
    tuf: pickPrimaryAndFallback('DB_URL_TUF', 'DB_URL_TUF_FALLBACK', 'tuf', 'tufFallback'),
    supa: pickPrimaryAndFallback('DB_URL_SUPA', '', 'supa', 'supaFallback'),
  };
}

/**
 * Resolve ordered endpoint hops `{ source, url, isFallback }` from control state + per-node URL map.
 */
export function getDbEndpointChain(state = {}, nodeUrlMap = null, { nowMs = Date.now(), interfaces = null } = {}) {
  const normalized = normalizeControlState(state, nowMs);
  const baseChain = [...(DEFAULT_SOURCE_CHAINS[normalized.selectedMode] || DEFAULT_SOURCE_CHAINS.LEGACY)];

  let sources = baseChain;
  if (normalized.syncLock?.owner === 'legacy') {
    sources = sources.filter((src) => src !== 'legacy');
  } else if (normalized.syncLock?.owner && VALID_SOURCES.has(normalized.syncLock.owner)) {
    sources = sources.filter((src) => src !== normalized.syncLock.owner);
  }

  // After failover (e.g. selectedMode=LEGACY while activeWriter/effectiveSource=tuf), start at the live writer
  const anchor = VALID_SOURCES.has(normalized.effectiveSource)
    ? normalized.effectiveSource
    : normalized.activeWriter;
  const anchorIdx = sources.indexOf(anchor);
  if (anchorIdx > 0) {
    sources = sources.slice(anchorIdx);
  }

  if (sources.length === 0) {
    sources = ['supa'];
  }

  const urls = readUrlsFromNodeMap(nodeUrlMap);
  const endpoints = [];
  const seenUrls = new Set();

  const addEndpoint = (source, rawUrl, isFallback) => {
    const clean = normalizeBaseUrl(rawUrl);
    if (!clean || seenUrls.has(clean)) return;
    seenUrls.add(clean);
    endpoints.push({ source, url: clean, isFallback });
  };

  for (const src of sources) {
    const entry = urls[src];
    if (!entry) continue;
    const cleanPrimary = normalizeBaseUrl(entry.primary);
    const cleanFallback = normalizeBaseUrl(entry.fallback);
    const hasFallback = Boolean(cleanFallback && cleanFallback !== cleanPrimary);
    const skipUnreachableLan =
      Boolean(cleanPrimary) &&
      hasFallback &&
      isLanUrlReachableOnLocalSubnet(cleanPrimary, { nowMs, interfaces }) === false;
    if (!skipUnreachableLan) {
      let effectivePrimary = cleanPrimary;
      if (
        src === 'legacy'
        && discoveredLegacyLan?.url
        && nowMs < discoveredLegacyLan.expiresAt
        && discoveredLegacyLan.originalPrimary === cleanPrimary
        && isLanUrlReachableOnLocalSubnet(cleanPrimary, { nowMs, interfaces }) !== false
        && isLanUrlReachableOnLocalSubnet(discoveredLegacyLan.url, { nowMs, interfaces }) !== false
      ) {
        effectivePrimary = discoveredLegacyLan.url;
      }
      addEndpoint(src, effectivePrimary, false);
    }
    if (cleanFallback) {
      addEndpoint(src, cleanFallback, true);
    }
  }

  return endpoints;
}

// Shared runtime control-plane cache
let cachedControlState = null;
let lastControlFetchAt = 0;
let inFlightControlFetch = null;
let controlPollTimer = null;
let controlFetchSeq = 0;
let lastAppliedFetchSeq = 0;
const failoverReportCooldownBySource = new Map();
const stateUpdateListeners = new Set();
const sharedCooldownUntilByUrl = new Map();

function syncTelemetryControlMeta(state) {
  if (!state) return;
  supabaseTelemetry.selectedMode = state.selectedMode;
  supabaseTelemetry.effectiveSource = state.effectiveSource;
  supabaseTelemetry.activeWriter = state.activeWriter;
  supabaseTelemetry.writerEpoch = state.writerEpoch;
  supabaseTelemetry.syncLock = state.syncLock ? { ...state.syncLock } : null;
  supabaseTelemetry.syncWatermarks = state.syncWatermarks
    ? { ...state.syncWatermarks }
    : { legacy: 0, tuf: 0, supa: 0, tufMirroredToSupa: 0 };
  supabaseTelemetry.stateUpdatedAt = state.updatedAt || null;
}

function applyCachedControlState(nextRaw, nowMs = Date.now(), { force = false } = {}) {
  const next = normalizeControlState(nextRaw, nowMs);
  if (cachedControlState) {
    if (next.writerEpoch < cachedControlState.writerEpoch) {
      return cachedControlState;
    }
    if (!force && next.writerEpoch === cachedControlState.writerEpoch) {
      const nextMs = Date.parse(next.updatedAt);
      const currMs = Date.parse(cachedControlState.updatedAt);
      if (Number.isFinite(nextMs) && Number.isFinite(currMs) ? nextMs < currMs : next.updatedAt < cachedControlState.updatedAt) {
        return cachedControlState;
      }
    }
    if (
      next.activeWriter !== cachedControlState.activeWriter ||
      next.effectiveSource !== cachedControlState.effectiveSource ||
      next.selectedMode !== cachedControlState.selectedMode ||
      Boolean(cachedControlState.syncLock) !== Boolean(next.syncLock) ||
      cachedControlState.syncLock?.owner !== next.syncLock?.owner
    ) {
      sharedCooldownUntilByUrl.clear();
    }
  }
  cachedControlState = next;
  lastControlFetchAt = nowMs;
  syncTelemetryControlMeta(next);
  for (const listener of stateUpdateListeners) {
    try {
      listener({ ...next });
    } catch {
      // Non-fatal listener guard
    }
  }
  return cachedControlState;
}

export function onDbControlStateChange(listener) {
  if (typeof listener !== 'function') return () => {};
  stateUpdateListeners.add(listener);
  return () => stateUpdateListeners.delete(listener);
}

export function getDbControlState() {
  if (!cachedControlState) {
    return createDefaultControlState();
  }
  return {
    ...cachedControlState,
    syncLock: cachedControlState.syncLock ? { ...cachedControlState.syncLock } : null,
    syncWatermarks: { ...cachedControlState.syncWatermarks },
  };
}

export async function refreshDbControlState(force = false, options = {}) {
  const nowFn = typeof options.now === 'function' ? options.now : () => Date.now();
  const nowMs = nowFn();
  const ttlMs = Number(options.ttlMs ?? DEFAULT_DB_STATE_POLL_MS);

  if (options.state && typeof options.state === 'object' && !Array.isArray(options.state)) {
    lastAppliedFetchSeq = ++controlFetchSeq;
    return applyCachedControlState(options.state, nowMs, { force });
  }

  if (!force && cachedControlState && nowMs - lastControlFetchAt < ttlMs) {
    return getDbControlState();
  }

  if (!force && inFlightControlFetch && !options.fetchImpl) {
    return inFlightControlFetch;
  }

  const routerUrl = normalizeBaseUrl(
    options.routerUrl || process.env.ROUTER_URL || process.env.SUMI_ROUTER_URL || DEFAULT_ROUTER_URL,
  );
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const timeoutMs = Number(options.timeoutMs ?? DEFAULT_STATE_FETCH_TIMEOUT_MS);
  const myFetchSeq = ++controlFetchSeq;

  const runFetch = async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error(`db-state timeout (${timeoutMs}ms)`)), timeoutMs);
    timer.unref?.();
    try {
      const resp = await fetchImpl(`${routerUrl}/_router/db-state`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!resp.ok) {
        await resp.body?.cancel?.().catch(() => {});
        return getDbControlState();
      }
      const data = await resp.json();
      const payload = data?.state && typeof data.state === 'object' ? data.state : data;
      if (myFetchSeq < lastAppliedFetchSeq) {
        return getDbControlState();
      }
      lastAppliedFetchSeq = myFetchSeq;
      return applyCachedControlState(payload, nowFn(), { force });
    } catch {
      return getDbControlState();
    } finally {
      clearTimeout(timer);
      if (inFlightControlFetch === promiseRef) {
        inFlightControlFetch = null;
      }
    }
  };

  let promiseRef = null;
  promiseRef = runFetch();
  if (!options.fetchImpl) {
    inFlightControlFetch = promiseRef;
  }
  return promiseRef;
}

export async function reportDbFailover({
  failedSource,
  fallbackSource = undefined,
  reporter = resolveNodeRole(),
  routerUrl = normalizeBaseUrl(process.env.ROUTER_URL || process.env.SUMI_ROUTER_URL || DEFAULT_ROUTER_URL),
  routerAdminSecret = String(process.env.ROUTER_ADMIN_SECRET || '').trim(),
  fetchImpl = globalThis.fetch,
  debounceMs = DEFAULT_FAILOVER_DEBOUNCE_MS,
  now = () => Date.now(),
} = {}) {
  const cleanReporter = String(reporter || '').trim().toLowerCase();
  const cleanFailed = String(failedSource || '').trim().toLowerCase();
  if (!VALID_SOURCES.has(cleanFailed)) {
    return { ok: false, skipped: true, reason: 'INVALID_FAILED_SOURCE' };
  }
  // Never report global demotion from Render US edge
  if (cleanReporter === 'render') {
    return { ok: false, skipped: true, reason: 'RENDER_NEVER_DEMOTES_GLOBAL' };
  }
  if (!routerAdminSecret) {
    return { ok: false, skipped: true, reason: 'MISSING_ROUTER_ADMIN_SECRET' };
  }

  const nowMs = now();
  const lastAt = failoverReportCooldownBySource.get(cleanFailed) || 0;
  if (nowMs - lastAt < debounceMs) {
    return { ok: false, debounced: true, reason: 'DEBOUNCED' };
  }
  failoverReportCooldownBySource.set(cleanFailed, nowMs);

  const body = {
    action: 'reportFailover',
    reporter: cleanReporter,
    failedSource: cleanFailed,
    probeOk: false,
  };
  if (fallbackSource && VALID_SOURCES.has(String(fallbackSource).toLowerCase())) {
    body.fallbackSource = String(fallbackSource).toLowerCase();
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  timer.unref?.();
  try {
    const resp = await fetchImpl(`${normalizeBaseUrl(routerUrl)}/_router/db-mode`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${routerAdminSecret}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const json = await resp.json().catch(() => ({}));
    if (resp.ok && json?.state) {
      applyCachedControlState(json.state, now(), { force: true });
    }
    return { ok: resp.ok, status: resp.status, ...json };
  } catch (err) {
    return { ok: false, error: err?.message || 'REPORT_FAILOVER_FAILED' };
  } finally {
    clearTimeout(timer);
  }
}

export function startDbControlStatePoller({
  intervalMs = DEFAULT_DB_STATE_POLL_MS,
  onStateUpdate = null,
} = {}) {
  if (typeof onStateUpdate === 'function') {
    onDbControlStateChange(onStateUpdate);
  }
  if (
    controlPollTimer ||
    process.env.VERCEL ||
    process.env.DISABLE_BG_SYNC === '1' ||
    process.env.NODE_ENV === 'test' ||
    process.env.DISABLE_DB_CONTROL_PLANE === '1'
  ) {
    return controlPollTimer;
  }

  refreshDbControlState(true).catch(() => null);
  controlPollTimer = setInterval(() => {
    refreshDbControlState(true).catch(() => null);
  }, intervalMs);
  controlPollTimer.unref?.();
  return controlPollTimer;
}

export function stopDbControlStatePoller() {
  if (controlPollTimer) {
    clearInterval(controlPollTimer);
    controlPollTimer = null;
  }
}

export function __resetDbControlPlaneForTests() {
  stopDbControlStatePoller();
  __resetSubnetCacheForTest();
  __resetLanDiscoveryCacheForTest();
  cachedControlState = null;
  lastControlFetchAt = 0;
  inFlightControlFetch = null;
  controlFetchSeq = 0;
  lastAppliedFetchSeq = 0;
  failoverReportCooldownBySource.clear();
  sharedCooldownUntilByUrl.clear();
  stateUpdateListeners.clear();
}

/**
 * Create a resilient fetch wrapper supporting both:
 *  - Static primary/fallback URL mode (`primaryUrl`, `fallbackUrl`)
 *  - Dynamic Control-Plane endpoint chain mode (`dynamic: true` / `getEndpoints`)
 */
export function createResilientSupabaseFetch({
  primaryUrl = '',
  fallbackUrl = '',
  baseUrl = '',
  dynamic = false,
  getEndpoints = null,
  getState = null,
  refreshState = null,
  reportFailover = null,
  nodeUrlMap = null,
  nodeRole = resolveNodeRole(),
  interfaces = null,
  timeoutMs = DEFAULT_PRIMARY_TIMEOUT_MS,
  cloudTimeoutMs = DEFAULT_CLOUD_TIMEOUT_MS,
  cooldownMs = DEFAULT_CIRCUIT_COOLDOWN_MS,
  lanDiscoveryTimeoutMs = LAN_DISCOVERY_PROBE_TIMEOUT_MS,
  lanDiscoveryCandidates = null,
  fetchImpl = globalThis.fetch,
  telemetry = null,
  cooldownMap = null,
  now = () => Date.now(),
} = {}) {
  const primary = normalizeBaseUrl(primaryUrl);
  const fallback = normalizeBaseUrl(fallbackUrl);
  const basePrefix = normalizeBaseUrl(baseUrl || primary);
  const isDynamic = Boolean(dynamic || typeof getEndpoints === 'function');
  const cooldownUntilByUrl = cooldownMap || (isDynamic ? sharedCooldownUntilByUrl : new Map());

  const recordResult = (targetBase, status, startedAt, errMsg = null, source = null) => {
    if (!telemetry) return;
    telemetry.activeHost = extractSafeHost(targetBase);
    if (source) telemetry.activeSource = source;
    telemetry.isLocalOrLan = /^https?:\/\/(127\.0\.0\.1|localhost|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.|[^/]+\.local(?::\d+)?(?:\/|$)|supa\.thodong\.com|tuf-supa\.thodong\.com)/i.test(
      targetBase,
    );
    telemetry.lastStatus = status;
    telemetry.lastLatencyMs = Math.max(0, now() - startedAt);
    telemetry.lastCheckedAt = new Date(now()).toISOString();
    telemetry.lastError = errMsg || null;
  };

  const rewriteTo = (rawUrl, targetBase) => {
    if (basePrefix && rawUrl.startsWith(basePrefix)) {
      return `${targetBase}${rawUrl.slice(basePrefix.length)}`;
    }
    try {
      const parsed = new URL(rawUrl);
      return `${targetBase}${parsed.pathname}${parsed.search}`;
    } catch {
      return rawUrl;
    }
  };

  if (!isDynamic) {
    const hasFallback = Boolean(fallback && fallback !== primary);
    let fallbackUntil = 0;

    const fetchFallbackWithTimeout = async (rawUrl, init, t0) => {
      const fbController = new AbortController();
      const fbTimeoutMs = Math.max(timeoutMs, cloudTimeoutMs);
      const fbTimer = setTimeout(
        () => fbController.abort(new Error(`Fallback Supabase timeout (${fbTimeoutMs}ms)`)),
        fbTimeoutMs,
      );
      fbTimer.unref?.();
      const onCallerAbort = () => fbController.abort(init.signal.reason);
      if (init.signal) {
        if (init.signal.aborted) fbController.abort(init.signal.reason);
        else init.signal.addEventListener('abort', onCallerAbort, { once: true });
      }
      try {
        const fbResp = await fetchImpl(rewriteTo(rawUrl, fallback), { ...init, signal: fbController.signal });
        recordResult(fallback, fbResp.status, t0, fbResp.ok ? null : `HTTP_${fbResp.status}`);
        return fbResp;
      } catch (fbErr) {
        recordResult(fallback, 0, t0, fbErr?.message || 'NETWORK_ERROR');
        throw fbErr;
      } finally {
        clearTimeout(fbTimer);
        init.signal?.removeEventListener?.('abort', onCallerAbort);
      }
    };

    return async (input, init = {}) => {
      const rawUrl = typeof input === 'string' ? input : input?.url || String(input);
      const t0 = now();

      if (!hasFallback) {
        try {
          const resp = await fetchImpl(input, init);
          recordResult(primary, resp.status, t0, resp.ok ? null : `HTTP_${resp.status}`);
          return resp;
        } catch (err) {
          recordResult(primary, 0, t0, err?.message || 'NETWORK_ERROR');
          throw err;
        }
      }

      if (now() < fallbackUntil) {
        return fetchFallbackWithTimeout(rawUrl, init, t0);
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(new Error(`Primary Supabase timeout (${timeoutMs}ms)`)), timeoutMs);
      timer.unref?.();
      const onCallerAbort = () => controller.abort(init.signal.reason);
      if (init.signal) {
        if (init.signal.aborted) controller.abort(init.signal.reason);
        else init.signal.addEventListener('abort', onCallerAbort, { once: true });
      }

      try {
        const resp = await fetchImpl(input, { ...init, signal: controller.signal });
        if (TRANSIENT_STATUSES.has(resp.status)) {
          await resp.body?.cancel?.().catch(() => {});
          fallbackUntil = now() + cooldownMs;
          return fetchFallbackWithTimeout(rawUrl, init, t0);
        }
        recordResult(primary, resp.status, t0, resp.ok ? null : `HTTP_${resp.status}`);
        return resp;
      } catch (err) {
        if (init?.signal?.aborted) {
          recordResult(primary, 0, t0, err?.message || 'ABORTED');
          throw err;
        }
        fallbackUntil = now() + cooldownMs;
        return fetchFallbackWithTimeout(rawUrl, init, t0);
      } finally {
        clearTimeout(timer);
        init.signal?.removeEventListener?.('abort', onCallerAbort);
      }
    };
  }

  // Dynamic multi-hop control-plane fetch
  return async (input, init = {}) => {
    const rawUrl = typeof input === 'string' ? input : input?.url || String(input);
    const t0 = now();
    const rawMethod = init?.method
      || (typeof input === 'object' && input !== null && typeof input.method === 'string' ? input.method : 'GET');
    const upperMethod = String(rawMethod || 'GET').trim().toUpperCase();
    const isWriteRequest = !['GET', 'HEAD', 'OPTIONS'].includes(upperMethod);

    const refreshFn = refreshState || refreshDbControlState;
    const stateFn = getState || getDbControlState;
    const reportFn = reportFailover || reportDbFailover;
    const canRefreshRemotely = Boolean(refreshState || !getState);

    if (
      !getState &&
      process.env.VERCEL &&
      process.env.DISABLE_DB_CONTROL_PLANE !== '1' &&
      process.env.NODE_ENV !== 'test'
    ) {
      await refreshFn(false).catch(() => null);
    }

    const state = stateFn();
    let currentState = state;
    let stateRefreshedInCall = false;

    const refreshCurrentState = async (forceRefresh = true) => {
      if (stateRefreshedInCall && !forceRefresh) return currentState;
      stateRefreshedInCall = true;
      if (!canRefreshRemotely) {
        currentState = stateFn() || currentState;
        return currentState;
      }
      let refreshTimer = null;
      try {
        const refreshed = await Promise.race([
          Promise.resolve(refreshFn(true)).catch(() => null),
          new Promise((resolve) => {
            refreshTimer = setTimeout(() => resolve(null), 1500);
            refreshTimer.unref?.();
          }),
        ]);
        if (refreshed && typeof refreshed === 'object' && typeof refreshed.activeWriter === 'string') {
          currentState = refreshed;
        } else {
          const latest = stateFn();
          if (latest && typeof latest === 'object') currentState = latest;
        }
      } catch {
        // Non-fatal guard
      } finally {
        if (refreshTimer) clearTimeout(refreshTimer);
      }
      return currentState;
    };

    const resolvedMap = typeof nodeUrlMap === 'function' ? nodeUrlMap() : (nodeUrlMap || getDbNodeUrlMap());
    const allHops = typeof getEndpoints === 'function'
      ? getEndpoints(state, resolvedMap)
      : getDbEndpointChain(state, resolvedMap, { nowMs: now(), interfaces });

    if (!Array.isArray(allHops) || allHops.length === 0) {
      return fetchImpl(input, init);
    }

    const currentMs = now();
    const activeHops = allHops.filter((h) => (cooldownUntilByUrl.get(h.url) || 0) <= currentMs);
    const candidateHops = activeHops.length > 0 ? activeHops : allHops;

    const fencedSources = new Set();
    let lastError = null;

    const awaitFailoverReportSafely = async (failedSource, fallbackSource) => {
      let reportTimer = null;
      try {
        const reportPromise = Promise.resolve(
          reportFn({
            failedSource,
            fallbackSource,
            reporter: nodeRole,
          }),
        ).catch(() => null);
        const timeoutPromise = new Promise((resolve) => {
          reportTimer = setTimeout(() => resolve(null), 1500);
          reportTimer.unref?.();
        });
        const reportRes = await Promise.race([reportPromise, timeoutPromise]);
        if (reportRes && typeof reportRes === 'object' && reportRes.state && typeof reportRes.state === 'object') {
          currentState = reportRes.state;
        }
      } catch {
        // Non-fatal guard so failover report never blocks next hop
      } finally {
        if (reportTimer) clearTimeout(reportTimer);
      }
    };

    for (let i = 0; i < candidateHops.length; i += 1) {
      const hop = candidateHops[i];
      if (fencedSources.has(hop.source)) continue;

      // Client-side write-fence for managed Cloud SUPA (which lacks postgrest_proxy.mjs):
      // NEVER execute a state-mutating write on 'supa' while global activeWriter !== 'supa'.
      if (isWriteRequest && hop.source === 'supa') {
        if (String(currentState?.activeWriter || '').toLowerCase() !== 'supa') {
          await refreshCurrentState(false);
        }
        const liveWriter = String(currentState?.activeWriter || '').toLowerCase();
        if (liveWriter && liveWriter !== 'supa') {
          const fencedBody = JSON.stringify({
            code: 'PGRST_WRITE_FENCED',
            error: 'NOT_ACTIVE_WRITER',
            message: `Cloud SUPA write-fenced while activeWriter is '${liveWriter}'.`,
          });
          const fencedResp = new Response(fencedBody, {
            status: 503,
            headers: {
              'Content-Type': 'application/json',
              'x-sumi-write-fenced': '1',
            },
          });
          recordResult(hop.url, 503, t0, 'HTTP_503_SUPA_WRITE_FENCED', hop.source);
          return fencedResp;
        }
      }

      const targetUrl = rewriteTo(rawUrl, hop.url);
      const isLast = i === candidateHops.length - 1;
      const hopTimeout = hop.source === 'supa' ? Math.max(timeoutMs, cloudTimeoutMs) : timeoutMs;

      const controller = new AbortController();
      const timer = setTimeout(
        () => controller.abort(new Error(`Supabase hop timeout (${hop.source}, ${hopTimeout}ms)`)),
        hopTimeout,
      );
      timer.unref?.();
      let onCallerAbort = null;
      if (init.signal) {
        if (init.signal.aborted) {
          controller.abort(init.signal.reason);
        } else {
          onCallerAbort = () => controller.abort(init.signal.reason);
          init.signal.addEventListener('abort', onCallerAbort, { once: true });
        }
      }

      let hasMoreHopsForSameSource = candidateHops
        .slice(i + 1)
        .some((nextHop) => nextHop.source === hop.source && !fencedSources.has(nextHop.source));

      try {
        const resp = await fetchImpl(targetUrl, { ...init, signal: controller.signal });
        if (!TRANSIENT_STATUSES.has(resp.status)) {
          recordResult(hop.url, resp.status, t0, resp.ok ? null : `HTTP_${resp.status}`, hop.source);
          return resp;
        }

        const writeFenced = resp.status === 503 && resp.headers?.get('x-sumi-write-fenced') === '1';

        if (writeFenced) {
          // A write-fenced node is healthy for reads — do NOT poison cooldownUntilByUrl.
          await refreshCurrentState(true);
          const hasDifferentNextSource = candidateHops.slice(i + 1).some((n) => n.source !== hop.source);
          if (isLast || !hasDifferentNextSource) {
            recordResult(hop.url, resp.status, t0, `HTTP_${resp.status}`, hop.source);
            return resp;
          }
          await resp.body?.cancel?.().catch(() => {});
          fencedSources.add(hop.source);
          lastError = new Error(`Supabase hop ${hop.source} write-fenced (HTTP_${resp.status})`);
          continue;
        }

        cooldownUntilByUrl.set(hop.url, now() + cooldownMs);

        if (!isLast) {
          await resp.body?.cancel?.().catch(() => {});
          lastError = new Error(`Supabase hop ${hop.source} failed with HTTP_${resp.status}`);
          if (!hasMoreHopsForSameSource && hop.source === currentState.activeWriter && nodeRole !== 'render') {
            const nextDiff = candidateHops.slice(i + 1).find((n) => n.source !== hop.source);
            await awaitFailoverReportSafely(hop.source, nextDiff?.source);
          }
          continue;
        }

        recordResult(hop.url, resp.status, t0, `HTTP_${resp.status}`, hop.source);
        return resp;
      } catch (err) {
        lastError = err;
        const callerAborted = Boolean(init?.signal?.aborted);
        if (!callerAborted) {
          if (isPrivateRfc1918Url(hop.url)) {
            cachedSubnetPrefixes = null;
            cachedSubnetAt = 0;
          }
          cooldownUntilByUrl.set(hop.url, now() + cooldownMs);

          if (hop.source === 'legacy') {
            if (discoveredLegacyLan?.url && discoveredLegacyLan.url === hop.url) {
              discoveredLegacyLan = null;
            } else if (
              isIpv41921681Url(hop.url)
              && isLanUrlReachableOnLocalSubnet(hop.url, { nowMs: now(), interfaces })
            ) {
              const discoveredUrl = await discoverLegacyLanEndpoint({
                failedPrimaryUrl: hop.url,
                fetchImpl,
                timeoutMs: lanDiscoveryTimeoutMs,
                now,
                candidates: lanDiscoveryCandidates,
              });
              if (
                discoveredUrl
                && (cooldownUntilByUrl.get(discoveredUrl) || 0) <= now()
                && !candidateHops.some((h) => h.url === discoveredUrl)
              ) {
                candidateHops.splice(i + 1, 0, {
                  source: 'legacy',
                  url: discoveredUrl,
                  isFallback: false,
                });
                hasMoreHopsForSameSource = true;
              }
            }
          }

          if (!hasMoreHopsForSameSource && hop.source === currentState.activeWriter && nodeRole !== 'render') {
            const nextDiff = candidateHops.slice(i + 1).find((n) => n.source !== hop.source);
            await awaitFailoverReportSafely(hop.source, nextDiff?.source);
          }
        }

        const isNowLast = i === candidateHops.length - 1;
        if (callerAborted || isNowLast) {
          recordResult(hop.url, 0, t0, err?.message || 'NETWORK_ERROR', hop.source);
          throw err;
        }
      } finally {
        clearTimeout(timer);
        if (init.signal && onCallerAbort) {
          init.signal.removeEventListener('abort', onCallerAbort);
        }
      }
    }

    throw lastError || new Error('ALL_SUPABASE_ENDPOINTS_FAILED');
  };
}

const initialNodeUrlMap = getDbNodeUrlMap(process.env);
const supabaseUrl = normalizeBaseUrl(process.env.SUPABASE_URL) || initialNodeUrlMap.DB_URL_LEGACY || initialNodeUrlMap.DB_URL_SUPA;
const supabaseFallbackUrl = normalizeBaseUrl(process.env.SUPABASE_FALLBACK_URL) || initialNodeUrlMap.DB_URL_LEGACY_FALLBACK;
const supabaseKey = process.env.SUPABASE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';

const initialNodeRole = resolveNodeRole();
const supabaseTelemetry = {
  primaryHost: extractSafeHost(supabaseUrl),
  fallbackHost: extractSafeHost(supabaseFallbackUrl),
  activeHost: extractSafeHost(supabaseUrl),
  activeSource: initialNodeRole === 'render'
    ? 'supa'
    : (initialNodeRole === 'tuf' && /^https?:\/\/(127\.0\.0\.1|localhost)/i.test(supabaseUrl)
        ? 'tuf'
        : (/\.supabase\.co/i.test(supabaseUrl) ? 'supa' : 'legacy')),
  nodeRole: initialNodeRole,
  isLocalOrLan: /^https?:\/\/(127\.0\.0\.1|localhost|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.|supa\.thodong\.com|tuf-supa\.thodong\.com)/i.test(supabaseUrl),
  selectedMode: 'LEGACY',
  effectiveSource: 'legacy',
  activeWriter: 'legacy',
  writerEpoch: 1,
  syncLock: null,
  syncWatermarks: { legacy: 0, tuf: 0, supa: 0, tufMirroredToSupa: 0 },
  stateUpdatedAt: null,
  lastStatus: null,
  lastLatencyMs: null,
  lastCheckedAt: null,
  lastError: null,
};

export function getSupabaseHealthMeta() {
  return {
    ...supabaseTelemetry,
    syncLock: supabaseTelemetry.syncLock ? { ...supabaseTelemetry.syncLock } : null,
    syncWatermarks: { ...supabaseTelemetry.syncWatermarks },
  };
}

export let supabase = null;

if (supabaseUrl && supabaseKey && supabaseUrl.startsWith('http')) {
  try {
    const customFetch = createResilientSupabaseFetch({
      baseUrl: supabaseUrl,
      dynamic: true,
      nodeUrlMap: () => getDbNodeUrlMap(process.env),
      nodeRole: resolveNodeRole(process.env),
      telemetry: supabaseTelemetry,
    });
    supabase = createClient(supabaseUrl, supabaseKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
      global: {
        fetch: customFetch,
      },
      realtime: {
        transport: WebSocket,
      },
    });
    const suffix = supabaseFallbackUrl ? ` (fallback: ${supabaseFallbackUrl})` : '';
    console.log(`[Supabase] Initialized client successfully for: ${supabaseUrl}${suffix}`);
  } catch (err) {
    console.warn('[Supabase] Failed to initialize client:', err.message);
    supabase = null;
  }
} else {
  console.log('[Supabase] No valid credentials provided. Running in standalone / mock fallback mode.');
}

export default supabase;
