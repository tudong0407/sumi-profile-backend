const NODES = {
  tuf: 'https://tuf.thodong.com',
  legacy: 'https://legacy.thodong.com',
  render: 'https://sumi-profile-backend.onrender.com',
};

export const MODE_CHAINS = {
  AUTO: ['tuf', 'legacy', 'render'],
  GAMING_MODE: ['legacy', 'render'],
  LEGACY_ONLY: ['legacy', 'render'],
  RENDER_ONLY: ['render'],
};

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
  const mode = (await env.SUMI_ROUTER_KV?.get('ROUTING_MODE')) || env.DEFAULT_MODE || 'AUTO';
  const chain = MODE_CHAINS[mode] || MODE_CHAINS.AUTO;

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
    if (env.ROUTER_ADMIN_SECRET && auth !== `Bearer ${env.ROUTER_ADMIN_SECRET}`) {
      return new Response(JSON.stringify({ ok: false, error: 'UNAUTHORIZED' }), { status: 401 });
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
      }, 2000);
      return { node: k, status: r.status, ok: r.ok };
    }));
    return new Response(JSON.stringify({ ok: true, fanOut: fanOut.map((x) => (x.status === 'fulfilled' ? x.value : { ok: false, error: x.reason?.message })) }), {
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // Active-Passive Single-Active-Node failover
  const bodyBuf = ['GET', 'HEAD'].includes(request.method) ? null : await request.arrayBuffer();
  for (let i = 0; i < chain.length; i += 1) {
    const nodeKey = chain[i];
    const targetUrl = `${NODES[nodeKey]}${url.pathname}${url.search}`;
    try {
      const isLast = i === chain.length - 1;
      const res = await fetchWithTimeout(targetUrl, {
        method: request.method,
        headers: request.headers,
        body: bodyBuf,
      }, isLast ? 8000 : 600);
      if (!isLast && FAILOVER_STATUSES.has(res.status)) continue;
      const outHeaders = new Headers(res.headers);
      outHeaders.set('X-Sumi-Active-Node', nodeKey);
      outHeaders.set('X-Sumi-Routing-Mode', mode);
      return new Response(res.body, { status: res.status, headers: outHeaders });
    } catch {
      if (i === chain.length - 1) {
        return new Response(JSON.stringify({ ok: false, error: 'ALL_NODES_UNREACHABLE', mode }), {
          status: 502,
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
