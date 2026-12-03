import { createClient } from '@supabase/supabase-js';
import WebSocket from 'ws';
import dotenv from 'dotenv';

dotenv.config();

if (typeof globalThis.WebSocket === 'undefined') {
  globalThis.WebSocket = WebSocket;
}

const TRANSIENT_STATUSES = new Set([502, 503, 521, 522, 523, 524, 530]);
const DEFAULT_PRIMARY_TIMEOUT_MS = Number(process.env.SUPABASE_PRIMARY_TIMEOUT_MS || 2500);
const DEFAULT_CIRCUIT_COOLDOWN_MS = Number(process.env.SUPABASE_CIRCUIT_COOLDOWN_MS || 15_000);

function normalizeBaseUrl(raw) {
  return String(raw || '').trim().replace(/\/+$/, '');
}

function extractSafeHost(rawUrl) {
  try {
    return new URL(normalizeBaseUrl(rawUrl)).host;
  } catch {
    return null;
  }
}

/**
 * Create a resilient fetch wrapper that routes primary traffic to local/LAN PostgREST
 * and automatically fails over to SUPABASE_FALLBACK_URL (e.g. https://supa.thodong.com)
 * if the primary host is unreachable or returns a 502/503/52x gateway error.
 */
export function createResilientSupabaseFetch({
  primaryUrl,
  fallbackUrl = '',
  timeoutMs = DEFAULT_PRIMARY_TIMEOUT_MS,
  cooldownMs = DEFAULT_CIRCUIT_COOLDOWN_MS,
  fetchImpl = globalThis.fetch,
  telemetry = null,
} = {}) {
  const primary = normalizeBaseUrl(primaryUrl);
  const fallback = normalizeBaseUrl(fallbackUrl);
  const hasFallback = Boolean(fallback && fallback !== primary);

  const recordResult = (targetBase, status, startedAt, errMsg = null) => {
    if (!telemetry) return;
    telemetry.activeHost = extractSafeHost(targetBase);
    telemetry.lastStatus = status;
    telemetry.lastLatencyMs = Math.max(0, Date.now() - startedAt);
    telemetry.lastCheckedAt = new Date().toISOString();
    telemetry.lastError = errMsg || null;
  };

  let fallbackUntil = 0;

  return async (input, init = {}) => {
    const rawUrl = typeof input === 'string' ? input : input?.url || String(input);
    const rewriteTo = (base) => (rawUrl.startsWith(primary) ? `${base}${rawUrl.slice(primary.length)}` : rawUrl);
    const t0 = Date.now();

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

    if (Date.now() < fallbackUntil) {
      const resp = await fetchImpl(rewriteTo(fallback), init);
      recordResult(fallback, resp.status, t0, resp.ok ? null : `HTTP_${resp.status}`);
      return resp;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error(`Primary Supabase timeout (${timeoutMs}ms)`)), timeoutMs);
    if (init.signal) {
      if (init.signal.aborted) controller.abort(init.signal.reason);
      else init.signal.addEventListener('abort', () => controller.abort(init.signal.reason), { once: true });
    }

    try {
      const resp = await fetchImpl(input, { ...init, signal: controller.signal });
      if (TRANSIENT_STATUSES.has(resp.status)) {
        fallbackUntil = Date.now() + cooldownMs;
        const fbResp = await fetchImpl(rewriteTo(fallback), init);
        recordResult(fallback, fbResp.status, t0, fbResp.ok ? null : `HTTP_${fbResp.status}`);
        return fbResp;
      }
      recordResult(primary, resp.status, t0, resp.ok ? null : `HTTP_${resp.status}`);
      return resp;
    } catch (err) {
      fallbackUntil = Date.now() + cooldownMs;
      const fbResp = await fetchImpl(rewriteTo(fallback), init);
      recordResult(fallback, fbResp.status, t0, fbResp.ok ? null : `HTTP_${fbResp.status}`);
      return fbResp;
    } finally {
      clearTimeout(timer);
    }
  };
}

const supabaseUrl = normalizeBaseUrl(process.env.SUPABASE_URL);
const supabaseFallbackUrl = normalizeBaseUrl(process.env.SUPABASE_FALLBACK_URL);
const supabaseKey = process.env.SUPABASE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';

const supabaseTelemetry = {
  primaryHost: extractSafeHost(supabaseUrl),
  fallbackHost: extractSafeHost(supabaseFallbackUrl),
  activeHost: extractSafeHost(supabaseUrl),
  isLocalOrLan: /^https?:\/\/(127\.0\.0\.1|localhost|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.|supa\.thodong\.com)/i.test(supabaseUrl),
  lastStatus: null,
  lastLatencyMs: null,
  lastCheckedAt: null,
  lastError: null,
};

export function getSupabaseHealthMeta() {
  return { ...supabaseTelemetry };
}

export let supabase = null;

if (supabaseUrl && supabaseKey && supabaseUrl.startsWith('http')) {
  try {
    const customFetch = createResilientSupabaseFetch({
      primaryUrl: supabaseUrl,
      fallbackUrl: supabaseFallbackUrl,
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
