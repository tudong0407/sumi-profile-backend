/**
 * sumi-realm/src/authClient.js
 * Pure ESM Discord OAuth2 session & authenticated credentialed API client
 * for https://realm.thodong.com -> https://api.thodong.com.
 *
 * Strictly self-contained for Cloudflare Pages deployment (no imports outside sumi-realm/).
 */

export const DEFAULT_API_BASE = 'https://api.thodong.com';

/**
 * Structured API error carrying HTTP status, backend error code, and parsed response payload.
 */
export class RealmApiError extends Error {
  constructor(message, { status = 0, code = 'REALM_API_ERROR', payload = null } = {}) {
    super(message || code || 'Realm API request failed');
    this.name = 'RealmApiError';
    this.status = Number(status) || 0;
    this.code = String(code || 'REALM_API_ERROR');
    this.payload = payload ?? null;
  }
}

function normalizeOrigin(rawOrigin, fallback = 'https://realm.thodong.com') {
  const candidate = String(rawOrigin || '').trim();
  if (!candidate) return fallback;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return fallback;
    return parsed.origin;
  } catch {
    return fallback;
  }
}

function sanitizeReturnTo(rawReturnTo) {
  const raw = String(rawReturnTo || '/').trim();
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return '/';
  return raw;
}

/**
 * Resolves the active API base URL (opts.apiBase > window.__SUMI_REALM_API_BASE__ > DEFAULT_API_BASE).
 */
export function resolveApiBase(opts = {}) {
  const winBase = typeof globalThis !== 'undefined' && globalThis.window
    ? globalThis.window.__SUMI_REALM_API_BASE__
    : '';
  const raw = String(opts.apiBase ?? winBase ?? DEFAULT_API_BASE).trim() || DEFAULT_API_BASE;
  const trimmed = raw.replace(/\/+$/, '');
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new RealmApiError(`Invalid API base URL: ${raw}`, {
      status: 400,
      code: 'INVALID_API_BASE',
      payload: { apiBase: raw },
    });
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new RealmApiError(`Unsupported API base protocol: ${parsed.protocol}`, {
      status: 400,
      code: 'INVALID_API_BASE',
      payload: { apiBase: raw },
    });
  }
  return trimmed;
}

function validateApiPath(path) {
  const raw = String(path || '').trim();
  if (!raw.startsWith('/api/') || raw.startsWith('//') || raw.includes('://')) {
    throw new RealmApiError(`API path must start with '/api/': ${raw}`, {
      status: 400,
      code: 'INVALID_API_PATH',
      payload: { path },
    });
  }
  return raw;
}

function resolveFetchImpl(opts = {}) {
  const fn = opts.fetchImpl || (typeof globalThis !== 'undefined' ? globalThis.fetch : null);
  if (typeof fn !== 'function') {
    throw new RealmApiError('Fetch implementation is unavailable', {
      status: 0,
      code: 'FETCH_UNAVAILABLE',
    });
  }
  return fn;
}

async function parseResponsePayload(res) {
  const rawText = typeof res?.text === 'function' ? await res.text() : '';
  if (!rawText) return null;
  try {
    return JSON.parse(rawText);
  } catch {
    return { rawText };
  }
}

/**
 * Builds the Discord OAuth2 login redirect URL with explicit return_origin and return_to parameters.
 */
export function buildDiscordLoginUrl(opts = {}) {
  const apiBase = resolveApiBase(opts);
  const winLoc = typeof globalThis !== 'undefined' && globalThis.window ? globalThis.window.location : null;
  const returnOrigin = normalizeOrigin(opts.returnOrigin ?? opts.locationOrigin ?? winLoc?.origin);
  const defaultReturnTo = winLoc ? `${winLoc.pathname || '/'}${winLoc.search || ''}` : '/';
  const returnTo = sanitizeReturnTo(opts.returnTo ?? defaultReturnTo);

  const params = new URLSearchParams();
  params.set('return_origin', returnOrigin);
  params.set('return_to', returnTo);
  return `${apiBase}/api/auth/discord/login?${params.toString()}`;
}

/**
 * Fetches and normalizes the current Discord OAuth2 session via credentialed GET.
 */
export async function fetchRealmSession(opts = {}) {
  const apiBase = resolveApiBase(opts);
  const fetchImpl = resolveFetchImpl(opts);

  try {
    const res = await fetchImpl(`${apiBase}/api/auth/discord/session`, {
      method: 'GET',
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        ...(opts.headers || {}),
      },
      ...(opts.signal ? { signal: opts.signal } : {}),
    });
    const payload = await parseResponsePayload(res);

    if (!res.ok) {
      return {
        ok: false,
        configured: payload?.configured !== undefined ? Boolean(payload.configured) : res.status !== 503,
        authenticated: false,
        user: null,
        error: String(payload?.error || `HTTP_${res.status}`),
        status: res.status,
      };
    }

    const hasUser = Boolean(payload?.authenticated && payload?.user?.id);
    return {
      ok: Boolean(payload?.ok ?? true),
      configured: Boolean(payload?.configured),
      authenticated: hasUser,
      user: hasUser
        ? {
            id: String(payload.user.id),
            username: String(payload.user.username || ''),
            global_name: payload.user.global_name ?? null,
            avatar: payload.user.avatar ?? null,
          }
        : null,
      error: payload?.error ?? null,
    };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      authenticated: false,
      user: null,
      error: String(err?.message || 'NETWORK_ERROR'),
    };
  }
}

/**
 * Logs out the current Discord OAuth2 session cookie via credentialed POST.
 */
export async function logoutRealmSession(opts = {}) {
  const apiBase = resolveApiBase(opts);
  const fetchImpl = resolveFetchImpl(opts);
  const res = await fetchImpl(`${apiBase}/api/auth/discord/logout`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      ...(opts.headers || {}),
    },
    ...(opts.signal ? { signal: opts.signal } : {}),
  });
  const payload = await parseResponsePayload(res);
  if (!res.ok) {
    const code = String(payload?.error || payload?.code || `HTTP_${res.status}`);
    throw new RealmApiError(String(payload?.message || code), {
      status: res.status,
      code,
      payload,
    });
  }
  return payload || { ok: true };
}

/**
 * Executes a credentialed GET request against `/api/*` and throws RealmApiError on non-2xx.
 */
export async function apiGet(path, opts = {}) {
  const cleanPath = validateApiPath(path);
  const apiBase = resolveApiBase(opts);
  const fetchImpl = resolveFetchImpl(opts);

  const res = await fetchImpl(`${apiBase}${cleanPath}`, {
    method: 'GET',
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      ...(opts.headers || {}),
    },
    ...(opts.signal ? { signal: opts.signal } : {}),
  });
  const payload = await parseResponsePayload(res);
  if (!res.ok) {
    const code = String(payload?.error || payload?.code || `HTTP_${res.status}`);
    throw new RealmApiError(String(payload?.message || code), {
      status: res.status,
      code,
      payload,
    });
  }
  return payload;
}

/**
 * Executes a credentialed JSON POST request against `/api/*`, forwarding optional
 * idempotencyKey safely in the JSON body (compatible with strict Content-Type CORS).
 */
export async function apiPost(path, body = {}, opts = {}) {
  const cleanPath = validateApiPath(path);
  const apiBase = resolveApiBase(opts);
  const fetchImpl = resolveFetchImpl(opts);

  const payloadBody = body && typeof body === 'object' && !Array.isArray(body)
    ? { ...body }
    : { value: body };
  if (opts.idempotencyKey && payloadBody.idempotencyKey === undefined) {
    payloadBody.idempotencyKey = String(opts.idempotencyKey);
  }

  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...(opts.headers || {}),
  };
  if (opts.sendIdempotencyHeader === true && opts.idempotencyKey) {
    headers['X-Idempotency-Key'] = String(opts.idempotencyKey);
  }

  const res = await fetchImpl(`${apiBase}${cleanPath}`, {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify(payloadBody),
    ...(opts.signal ? { signal: opts.signal } : {}),
  });
  const payload = await parseResponsePayload(res);
  if (!res.ok) {
    const code = String(payload?.error || payload?.code || `HTTP_${res.status}`);
    throw new RealmApiError(String(payload?.message || code), {
      status: res.status,
      code,
      payload,
    });
  }
  return payload;
}
