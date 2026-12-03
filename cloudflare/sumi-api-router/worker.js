const NODES = {
  tuf: 'https://tuf.thodong.com',
  legacy: 'https://legacy.thodong.com',
  render: 'https://sumi-profile-backend.onrender.com',
};

export const MODE_CHAINS = {
  HYBRID: ['render', 'tuf', 'legacy'],
  AUTO: ['tuf', 'legacy', 'render'],
  GAMING_MODE: ['legacy', 'render'],
  LEGACY_ONLY: ['legacy', 'render'],
  RENDER_ONLY: ['render'],
};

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

export function isHeavyHomeRoute(pathname = '') {
  return HEAVY_HOME_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

export function resolveRouteChain(mode, pathname = '') {
  const heavy = isHeavyHomeRoute(pathname);
  if (mode === 'HYBRID') {
    return heavy ? ['tuf', 'legacy', 'render'] : ['render', 'tuf', 'legacy'];
  }
  if ((mode === 'GAMING_MODE' || mode === 'LEGACY_ONLY') && !heavy) {
    return ['render', 'legacy'];
  }
  return MODE_CHAINS[mode] || MODE_CHAINS.HYBRID;
}

const FAILOVER_STATUSES = new Set([502, 503, 521, 522, 523, 524, 530]);

async function fetchWithTimeout(url, init, timeoutMs = 600) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function handleRouterRequest(request, env) {
  const url = new URL(request.url);
  const mode = (await env.SUMI_ROUTER_KV?.get('ROUTING_MODE', { cacheTtl: 30 })) || env.DEFAULT_MODE || 'HYBRID';
  const chain = resolveRouteChain(mode, url.pathname);

  if (url.pathname === '/_router/health') {
    const checks = await Promise.all(Object.entries(NODES).map(async ([k, base]) => {
      const t0 = Date.now();
      try {
        const r = await fetchWithTimeout(`${base}/health`, { method: 'GET' }, 1200);
        return [k, { ok: r.ok, status: r.status, ms: Date.now() - t0, version: r.headers.get('X-Node-Version') || null }];
      } catch (e) {
        return [k, { ok: false, error: e.message, ms: Date.now() - t0 }];
      }
    }));
    return new Response(JSON.stringify({ ok: true, mode, chain, nodes: Object.fromEntries(checks) }), {
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (url.pathname === '/_router/mode' && request.method === 'POST') {
    const auth = request.headers.get('Authorization') || '';
    if (!env.ROUTER_ADMIN_SECRET || auth !== `Bearer ${env.ROUTER_ADMIN_SECRET}`) {
      return new Response(JSON.stringify({ ok: false, error: 'UNAUTHORIZED' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    const body = await request.json().catch(() => ({}));
    const nextMode = String(body.mode || '').toUpperCase();
    if (!MODE_CHAINS[nextMode]) {
      return new Response(JSON.stringify({ ok: false, error: 'INVALID_MODE' }), { status: 400 });
    }
    await env.SUMI_ROUTER_KV?.put('ROUTING_MODE', nextMode);
    return new Response(JSON.stringify({ ok: true, mode: nextMode, chain: MODE_CHAINS[nextMode] }), {
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // Cache invalidation fan-out across all 3 nodes
  if (url.pathname === '/api/admin/invalidate-cache' && request.method === 'POST') {
    const bodyText = await request.text();
    const fanOut = await Promise.allSettled(Object.entries(NODES).map(async ([k, base]) => {
      const r = await fetchWithTimeout(`${base}${url.pathname}${url.search}`, {
        method: 'POST',
        headers: request.headers,
        body: bodyText,
      }, 3000);
      return { node: k, status: r.status, ok: r.ok };
    }));
    const results = fanOut.map((x) => (x.status === 'fulfilled' ? x.value : { ok: false, status: 502, error: x.reason?.message }));
    const allUnauthorized = results.length > 0 && results.every((r) => r.status === 401 || r.status === 403);
    if (allUnauthorized) {
      return new Response(JSON.stringify({ ok: false, error: 'UNAUTHORIZED', fanOut: results }), {
        status: results[0].status,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ ok: true, fanOut: results }), {
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // Active-Passive Single-Active-Node failover (never retry timed-out non-idempotent mutations)
  const isIdempotent = ['GET', 'HEAD', 'OPTIONS'].includes(request.method);
  const bodyBuf = ['GET', 'HEAD'].includes(request.method) ? null : await request.arrayBuffer();
  for (let i = 0; i < chain.length; i += 1) {
    const nodeKey = chain[i];
    const targetUrl = `${NODES[nodeKey]}${url.pathname}${url.search}`;
    const isLast = i === chain.length - 1;
    const hopTimeoutMs = isLast ? 14000 : (isIdempotent && !isHeavyHomeRoute(url.pathname) ? 3500 : 6500);
    try {
      const res = await fetchWithTimeout(targetUrl, {
        method: request.method,
        headers: request.headers,
        body: bodyBuf,
      }, hopTimeoutMs);
      if (!isLast && FAILOVER_STATUSES.has(res.status)) continue;
      const outHeaders = new Headers(res.headers);
      outHeaders.set('X-Sumi-Active-Node', nodeKey);
      outHeaders.set('X-Sumi-Routing-Mode', mode);
      return new Response(res.body, { status: res.status, headers: outHeaders });
    } catch {
      if (isLast || !isIdempotent) {
        return new Response(JSON.stringify({ ok: false, error: isLast ? 'ALL_NODES_UNREACHABLE' : 'UPSTREAM_TIMEOUT_NO_RETRY', mode, node: nodeKey }), {
          status: 504,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }
  }
  return new Response('Bad Gateway', { status: 502 });
}

export default {
  fetch: handleRouterRequest,
};
