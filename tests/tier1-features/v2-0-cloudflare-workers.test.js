import test from 'node:test';
import assert from 'node:assert/strict';
import { R2_LIMITS, checkAndTripBreaker } from '../../cloudflare/sumi-r2-guard/worker.js';
import { handleRouterRequest, __resetRoutingModeCacheForTest } from '../../cloudflare/sumi-api-router/routerCore.js';
import { PUBLIC_BASE_URL, ENABLE_R2_CDN, ASSET_CDN_BASE_URL } from '../../src/data/catalog.js';
import { V19_CDN_BASE } from '../../src/data/v19DungeonCatalog.js';
import { TEA_POT_IMAGE_URL, TEA_CHEERS_IMAGE_URL } from '../../src/services/teaHouseService.js';
import { INCENSE_IMAGE_URL } from '../../src/services/luckAndFortuneService.js';

test('sumi-r2-guard trips breaker at 8M Class B and calls custom domain disable', async () => {
  const calls = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url, method: init?.method, body: init?.body });
    return new Response(JSON.stringify({ success: true }), { status: 200 });
  };
  try {
    const okRes = await checkAndTripBreaker({ CF_API_TOKEN: 't' }, { classA: 100, classB: 1000, storageBytes: 1000 });
    assert.equal(okRes.tripped, false);
    assert.equal(calls.length, 0);

    const tripRes = await checkAndTripBreaker(
      { CF_API_TOKEN: 't', DISCORD_ALERT_WEBHOOK: 'https://discord.test/wh' },
      { classA: 100, classB: R2_LIMITS.CLASS_B_MAX, storageBytes: 1000 },
    );
    assert.equal(tripRes.tripped, true);
    assert.equal(tripRes.domain, 'cdn.thodong.com');
    assert.equal(calls.length, 2);
    assert.ok(calls[0].url.includes('/domains/custom/cdn.thodong.com'));
    assert.ok(calls[0].body.includes('"enabled":false'));
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('sumi-api-router fails over 530 from tuf.thodong.com to legacy.thodong.com and handles GAMING_MODE + fan-out', async () => {
  const origFetch = globalThis.fetch;
  __resetRoutingModeCacheForTest();
  const kvStore = new Map([['ROUTING_MODE', 'AUTO']]);
  const env = {
    ROUTER_ADMIN_SECRET: 'test-secret',
    SUMI_ROUTER_KV: {
      get: async (k) => kvStore.get(k),
      put: async (k, v) => kvStore.set(k, v),
    },
  };
  globalThis.fetch = async (url) => {
    if (String(url).startsWith('https://tuf.thodong.com')) {
      return new Response('Tunnel down', { status: 530 });
    }
    if (String(url).startsWith('https://legacy.thodong.com')) {
      return new Response(JSON.stringify({ ok: true, node: 'legacy' }), { status: 200 });
    }
    return new Response(JSON.stringify({ ok: true, node: 'render' }), { status: 200 });
  };
  try {
    const r1 = await handleRouterRequest(new Request('https://api.thodong.com/health'), env);
    assert.equal(r1.status, 200);
    assert.equal(r1.headers.get('X-Sumi-Active-Node'), 'legacy');

    // Fail-closed auth checks on /_router/mode
    const rUnauth = await handleRouterRequest(new Request('https://api.thodong.com/_router/mode', {
      method: 'POST',
      body: JSON.stringify({ mode: 'GAMING_MODE' }),
    }), env);
    assert.equal(rUnauth.status, 401);
    const rNoSecretEnv = await handleRouterRequest(new Request('https://api.thodong.com/_router/mode', {
      method: 'POST',
      headers: { Authorization: 'Bearer test-secret' },
      body: JSON.stringify({ mode: 'GAMING_MODE' }),
    }), { SUMI_ROUTER_KV: env.SUMI_ROUTER_KV });
    assert.equal(rNoSecretEnv.status, 401);

    const rMode = await handleRouterRequest(new Request('https://api.thodong.com/_router/mode', {
      method: 'POST',
      headers: { Authorization: 'Bearer test-secret' },
      body: JSON.stringify({ mode: 'GAMING_MODE' }),
    }), env);
    assert.equal(rMode.status, 200);
    assert.equal(kvStore.get('ROUTING_MODE'), 'GAMING_MODE');

    // Non-idempotent POST timeout must NOT retry next node
    let postCalls = 0;
    globalThis.fetch = async () => {
      postCalls += 1;
      throw new Error('AbortError');
    };
    const rPostTimeout = await handleRouterRequest(new Request('https://api.thodong.com/api/shop/buy', {
      method: 'POST',
      body: '{}',
    }), env);
    assert.equal(rPostTimeout.status, 504);
    assert.equal(postCalls, 1);

    globalThis.fetch = async () => new Response(JSON.stringify({ ok: true }), { status: 200 });
    const rFan = await handleRouterRequest(new Request('https://api.thodong.com/api/admin/invalidate-cache', {
      method: 'POST',
      body: '{}',
    }), env);
    const fanJson = await rFan.json();
    assert.equal(fanJson.ok, true);
    assert.equal(fanJson.fanOut.length, 3);

    // Important #3: failover 530 and fan-out responses cancel unused bodies
    const cancelLog = [];
    const wrapCancel = (label, res) => {
      const origBody = res.body;
      const origCancel = origBody.cancel.bind(origBody);
      Object.defineProperty(res, 'body', {
        value: {
          cancel: async () => {
            cancelLog.push(label);
            return origCancel();
          },
          getReader: origBody.getReader.bind(origBody),
        },
      });
      return res;
    };
    globalThis.fetch = async (url) => {
      if (String(url).startsWith('https://tuf.thodong.com')) {
        return wrapCancel('tuf-530', new Response('down', { status: 530 }));
      }
      return wrapCancel('legacy-200', new Response('{"ok":true}', { status: 200 }));
    };
    await kvStore.set('ROUTING_MODE', 'TUF');
    __resetRoutingModeCacheForTest();
    const rFailover = await handleRouterRequest(new Request('https://api.thodong.com/health'), env);
    assert.equal(rFailover.status, 200);
    assert.equal(cancelLog.includes('tuf-530'), true);
    assert.equal(cancelLog.includes('legacy-200'), false);
  } finally {
    __resetRoutingModeCacheForTest();
    globalThis.fetch = origFetch;
  }
});

test('Task 1: Backend PUBLIC_BASE_URL, ENABLE_R2_CDN defaults, and static asset URLs point to thodong.com', () => {
  if (!process.env.PUBLIC_BASE_URL) {
    assert.equal(PUBLIC_BASE_URL, 'https://api.thodong.com');
  }
  if (process.env.ENABLE_R2_CDN === undefined) {
    assert.equal(ENABLE_R2_CDN, true);
    assert.equal(ASSET_CDN_BASE_URL, 'https://cdn.thodong.com');
  }
  assert.equal(V19_CDN_BASE, 'https://cdn.thodong.com/v1_9');
  assert.equal(TEA_POT_IMAGE_URL, 'https://cdn.thodong.com/v1_7_1_mini/tea_ceremony_pot.webp?v=3');
  assert.equal(TEA_CHEERS_IMAGE_URL, 'https://cdn.thodong.com/v1_7_1_mini/tea_cup_cheers.webp?v=3');
  assert.equal(INCENSE_IMAGE_URL, 'https://cdn.thodong.com/v1_7_1_mini/spirit_incense_burner.webp?v=3');
});
