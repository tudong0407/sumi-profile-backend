import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { formatSqlLiteral } from '../../scripts/export_supabase_dump.mjs';
import {
  createResilientSupabaseFetch,
  getSupabaseHealthMeta,
  getDbEndpointChain,
  refreshDbControlState,
  reportDbFailover,
  resolveNodeRole,
  getDbNodeUrlMap,
  isLanUrlReachableOnLocalSubnet,
  __resetSubnetCacheForTest,
  __resetDbControlPlaneForTests,
} from '../../src/config/supabase.js';
import {
  isAuthorizedPostgrestRequest,
  rewriteSupabaseRestPath,
  createPostgrestProxyServer,
  isProxySyncLoopsDisabled,
} from '../../scripts/postgrest_proxy.mjs';

test('formatSqlLiteral formats scalar, jsonb, array, uuid, and timestamptz safely', () => {
  assert.equal(formatSqlLiteral(null, 'text'), 'NULL');
  assert.equal(formatSqlLiteral(true, 'bool'), 'TRUE');
  assert.equal(formatSqlLiteral("O'Brien", 'text'), "'O''Brien'");
  assert.equal(formatSqlLiteral({ hp: 100, note: "a'b" }, 'jsonb'), `'{"hp":100,"note":"a''b"}'::jsonb`);
  assert.equal(formatSqlLiteral(['a', "b'c"], '_text'), "ARRAY['a', 'b''c']::text[]");
  assert.equal(formatSqlLiteral([], '_text'), 'ARRAY[]::text[]');
  assert.equal(formatSqlLiteral(new Date('2026-12-03T00:00:00.000Z'), 'timestamptz'), "'2026-12-03T00:00:00.000Z'::timestamptz");
});

test('createResilientSupabaseFetch uses primary when healthy and fails over to fallback on network error', async () => {
  const calls = [];
  const fakeFetch = async (url) => {
    calls.push(url);
    if (url.startsWith('http://192.168.1.99:5435')) {
      throw new Error('ECONNREFUSED');
    }
    return new Response(JSON.stringify([{ ok: true }]), { status: 200 });
  };

  const f = createResilientSupabaseFetch({
    primaryUrl: 'http://192.168.1.99:5435',
    fallbackUrl: 'https://supa.thodong.com',
    timeoutMs: 300,
    cooldownMs: 5000,
    fetchImpl: fakeFetch,
  });

  const r1 = await f('http://192.168.1.99:5435/rest/v1/users?select=user_id');
  assert.equal(r1.status, 200);
  // Second call immediately uses fallback during cooldown without hitting primary again
  const r2 = await f('http://192.168.1.99:5435/rest/v1/pets');
  assert.equal(r2.status, 200);
  assert.deepEqual(calls, [
    'http://192.168.1.99:5435/rest/v1/users?select=user_id',
    'https://supa.thodong.com/rest/v1/users?select=user_id',
    'https://supa.thodong.com/rest/v1/pets',
  ]);
});

test('createResilientSupabaseFetch does NOT fail over on client 4xx responses', async () => {
  const calls = [];
  const fakeFetch = async (url) => {
    calls.push(url);
    return new Response('bad request', { status: 400 });
  };
  const f = createResilientSupabaseFetch({
    primaryUrl: 'http://127.0.0.1:5435',
    fallbackUrl: 'https://supa.thodong.com',
    fetchImpl: fakeFetch,
  });
  const res = await f('http://127.0.0.1:5435/rest/v1/users');
  assert.equal(res.status, 400);
  assert.equal(calls.length, 1);
});

test('postgrest_proxy auth & /rest/v1/ path rewrite work fail-closed end-to-end', async () => {
  assert.equal(rewriteSupabaseRestPath('/rest/v1/users?select=id'), '/users?select=id');
  assert.equal(rewriteSupabaseRestPath('/rest/v1/rpc/rpc_quanli_claim_shop'), '/rpc/rpc_quanli_claim_shop');
  assert.equal(isAuthorizedPostgrestRequest({}, 'secret123'), false);
  assert.equal(isAuthorizedPostgrestRequest({ apikey: 'wrong' }, 'secret123'), false);
  assert.equal(isAuthorizedPostgrestRequest({ apikey: 'secret123' }, ''), false);
  assert.equal(isAuthorizedPostgrestRequest({ authorization: 'Bearer secret123' }, 'secret123'), true);

  // Spin up mock PostgREST upstream + proxy server on ephemeral ports
  const seenPaths = [];
  const upstream = http.createServer((req, res) => {
    seenPaths.push({ url: req.url, auth: req.headers.authorization || null, apikey: req.headers.apikey || null });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify([{ user_id: '757091869183311872' }]));
  });
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  const upPort = upstream.address().port;

  const proxy = createPostgrestProxyServer({
    expectedKey: 'test_supa_key',
    upstreamHost: '127.0.0.1',
    upstreamPort: upPort,
  });
  await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
  const proxyPort = proxy.address().port;

  try {
    const health = await fetch(`http://127.0.0.1:${proxyPort}/health`);
    assert.equal(health.status, 200);

    const unauth = await fetch(`http://127.0.0.1:${proxyPort}/rest/v1/users`);
    assert.equal(unauth.status, 401);

    const ok = await fetch(`http://127.0.0.1:${proxyPort}/rest/v1/users?limit=1`, {
      headers: { apikey: 'test_supa_key', Authorization: 'Bearer test_supa_key' },
    });
    assert.equal(ok.status, 200);
    const data = await ok.json();
    assert.equal(data[0].user_id, '757091869183311872');
    assert.deepEqual(seenPaths[0], { url: '/users?limit=1', auth: null, apikey: null });
  } finally {
    proxy.close();
    upstream.close();
  }
});

test('createResilientSupabaseFetch records telemetry & getSupabaseHealthMeta exposes safe host info', async () => {
  const telemetry = { activeHost: null, lastStatus: null, lastLatencyMs: null, lastCheckedAt: null, lastError: null };
  const f = createResilientSupabaseFetch({
    primaryUrl: 'http://192.168.1.91:5435',
    fallbackUrl: 'https://supa.thodong.com',
    telemetry,
    fetchImpl: async (url) => {
      if (url.startsWith('http://192.168.1.91:5435')) return new Response('unavailable', { status: 503 });
      return new Response('[]', { status: 200 });
    },
  });
  const r = await f('http://192.168.1.91:5435/rest/v1/users');
  assert.equal(r.status, 200);
  assert.equal(telemetry.activeHost, 'supa.thodong.com');
  assert.equal(telemetry.lastStatus, 200);
  assert.equal(typeof telemetry.lastLatencyMs, 'number');

  const meta = getSupabaseHealthMeta();
  assert.ok('primaryHost' in meta && 'isLocalOrLan' in meta);
  assert.equal(meta.supabaseKey, undefined);
  assert.equal(meta.routerAdminSecret, undefined);
});

test('getDbEndpointChain maps LEGACY/TUF/SUPA modes, excludes legacy during syncLock, and routes via per-node env map', () => {
  const nodeMap = {
    DB_URL_LEGACY: 'http://192.168.1.91:5435',
    DB_URL_LEGACY_FALLBACK: 'https://supa.thodong.com',
    DB_URL_TUF: 'http://127.0.0.1:5435',
    DB_URL_TUF_FALLBACK: 'https://tuf-supa.thodong.com',
    DB_URL_SUPA: 'https://lfvtysacdoadtvskqgkt.supabase.co',
  };

  const onLanInterfaces = {
    WiFi: [{ family: 'IPv4', internal: false, address: '192.168.1.50' }],
  };
  const legacyChain = getDbEndpointChain(
    { selectedMode: 'LEGACY', activeWriter: 'legacy' },
    nodeMap,
    { interfaces: onLanInterfaces },
  );
  assert.deepEqual(
    legacyChain.map((e) => `${e.source}:${e.url}`),
    [
      'legacy:http://192.168.1.91:5435',
      'legacy:https://supa.thodong.com',
      'tuf:http://127.0.0.1:5435',
      'tuf:https://tuf-supa.thodong.com',
      'supa:https://lfvtysacdoadtvskqgkt.supabase.co',
    ],
  );

  // When off-subnet (e.g. WiFi 172.16.29.x), unreachable LAN IPv4 is skipped immediately if fallback exists
  const offLanChain = getDbEndpointChain(
    { selectedMode: 'LEGACY', activeWriter: 'legacy' },
    nodeMap,
    { interfaces: { WiFi: [{ family: 'IPv4', internal: false, address: '172.16.29.247' }] } },
  );
  assert.deepEqual(
    offLanChain.map((e) => `${e.source}:${e.url}`),
    [
      'legacy:https://supa.thodong.com',
      'tuf:http://127.0.0.1:5435',
      'tuf:https://tuf-supa.thodong.com',
      'supa:https://lfvtysacdoadtvskqgkt.supabase.co',
    ],
  );

  // When Legacy holds syncLock, 'legacy' is filtered out
  const lockedChain = getDbEndpointChain(
    { selectedMode: 'LEGACY', activeWriter: 'legacy', syncLock: { owner: 'legacy', reason: 'CATCHUP_IN_PROGRESS' } },
    nodeMap,
  );
  assert.equal(lockedChain.some((e) => e.source === 'legacy'), false);
  assert.deepEqual(lockedChain.map((e) => e.source), ['tuf', 'tuf', 'supa']);

  // After failover (effectiveSource=tuf), traffic jumps straight to tuf -> supa
  const failoverChain = getDbEndpointChain(
    { selectedMode: 'LEGACY', effectiveSource: 'tuf', activeWriter: 'tuf' },
    nodeMap,
  );
  assert.deepEqual(failoverChain.map((e) => e.source), ['tuf', 'tuf', 'supa']);

  const tufChain = getDbEndpointChain({ selectedMode: 'TUF' }, nodeMap);
  assert.deepEqual(tufChain.map((e) => e.source), ['tuf', 'tuf', 'supa']);

  const supaChain = getDbEndpointChain({ selectedMode: 'SUPA' }, nodeMap);
  assert.deepEqual(supaChain.map((e) => `${e.source}:${e.url}`), ['supa:https://lfvtysacdoadtvskqgkt.supabase.co']);

  assert.equal(resolveNodeRole({ NODE_ROLE: 'tuf' }), 'tuf');
  assert.equal(resolveNodeRole({ RENDER: 'true' }), 'render');
  const renderMap = getDbNodeUrlMap({ NODE_ROLE: 'render' });
  assert.equal(renderMap.DB_URL_LEGACY, 'https://supa.thodong.com');
  assert.equal(renderMap.DB_URL_TUF, 'https://tuf-supa.thodong.com');
});

test('createResilientSupabaseFetch dynamic failover obeys Render block, 3s debounce, and write-fencing 503 skip', async () => {
  __resetDbControlPlaneForTests();
  const nodeMap = {
    DB_URL_LEGACY: 'http://192.168.1.91:5435',
    DB_URL_LEGACY_FALLBACK: 'https://supa.thodong.com',
    DB_URL_TUF: 'http://127.0.0.1:5435',
    DB_URL_SUPA: 'https://lfvtysacdoadtvskqgkt.supabase.co',
  };

  // 1. Render MUST NEVER report global failover
  let renderFetchCalls = 0;
  const renderReportRes = await reportDbFailover({
    failedSource: 'legacy',
    reporter: 'render',
    routerAdminSecret: 'secret',
    fetchImpl: async () => {
      renderFetchCalls += 1;
      return new Response('{}', { status: 200 });
    },
  });
  assert.equal(renderReportRes.skipped, true);
  assert.equal(renderFetchCalls, 0);

  // 2. Write-fenced 503 on legacy skips legacy fallback tunnel, triggers refreshState, and switches to tuf
  const calls = [];
  let refreshedCount = 0;
  let clock = 10_000;
  const dynFetch = createResilientSupabaseFetch({
    baseUrl: 'http://192.168.1.91:5435',
    dynamic: true,
    nodeUrlMap: nodeMap,
    nodeRole: 'tuf',
    interfaces: { WiFi: [{ family: 'IPv4', internal: false, address: '192.168.1.50' }] },
    getState: () => ({ selectedMode: 'LEGACY', effectiveSource: 'legacy', activeWriter: 'legacy' }),
    refreshState: async () => {
      refreshedCount += 1;
      return { selectedMode: 'LEGACY', effectiveSource: 'tuf', activeWriter: 'tuf' };
    },
    cooldownMap: new Map(),
    now: () => clock,
    fetchImpl: async (url) => {
      calls.push(url);
      if (url.startsWith('http://192.168.1.91:5435')) {
        return new Response(JSON.stringify({ error: 'NOT_ACTIVE_WRITER' }), {
          status: 503,
          headers: { 'X-Sumi-Write-Fenced': '1' },
        });
      }
      return new Response(JSON.stringify([{ ok: true }]), { status: 200 });
    },
  });

  const resp = await dynFetch('http://192.168.1.91:5435/rest/v1/users', { method: 'POST' });
  assert.equal(resp.status, 200);
  assert.equal(refreshedCount, 1);
  // Notice https://supa.thodong.com was skipped because 192.168.1.91:5435 returned X-Sumi-Write-Fenced: 1!
  assert.deepEqual(calls, [
    'http://192.168.1.91:5435/rest/v1/users',
    'http://127.0.0.1:5435/rest/v1/users',
  ]);

  // 3. TUF physical failover report debounces 3000ms and sends POST /_router/db-mode
  const modePosts = [];
  const tufReport1 = await reportDbFailover({
    failedSource: 'legacy',
    fallbackSource: 'tuf',
    reporter: 'tuf',
    routerUrl: 'https://api.thodong.com',
    routerAdminSecret: 'router_secret',
    debounceMs: 3000,
    now: () => 20_000,
    fetchImpl: async (url, init) => {
      modePosts.push({ url, headers: init.headers, body: JSON.parse(init.body) });
      return new Response(
        JSON.stringify({ ok: true, state: { selectedMode: 'LEGACY', activeWriter: 'tuf', effectiveSource: 'tuf', writerEpoch: 2 } }),
        { status: 200 },
      );
    },
  });
  assert.equal(tufReport1.ok, true);
  assert.equal(modePosts.length, 1);
  assert.equal(modePosts[0].body.action, 'reportFailover');
  assert.equal(modePosts[0].body.reporter, 'tuf');

  const tufReportDebounced = await reportDbFailover({
    failedSource: 'legacy',
    reporter: 'tuf',
    routerAdminSecret: 'router_secret',
    debounceMs: 3000,
    now: () => 21_500,
    fetchImpl: async () => {
      throw new Error('Should be debounced');
    },
  });
  assert.equal(tufReportDebounced.debounced, true);

  // 4. refreshDbControlState ignores lower writerEpoch stale push
  const fresh = await refreshDbControlState(true, {
    state: { selectedMode: 'LEGACY', activeWriter: 'tuf', effectiveSource: 'tuf', writerEpoch: 5 },
  });
  assert.equal(fresh.writerEpoch, 5);
  const stale = await refreshDbControlState(true, {
    state: { selectedMode: 'LEGACY', activeWriter: 'legacy', effectiveSource: 'legacy', writerEpoch: 3 },
  });
  assert.equal(stale.writerEpoch, 5);
  __resetDbControlPlaneForTests();
});

test('Final Review Critical #2: dynamic failover awaits reportFailover BEFORE attempting next hop (even if report fails)', async () => {
  __resetDbControlPlaneForTests();
  const events = [];
  const nodeMap = {
    DB_URL_LEGACY: 'http://192.168.1.91:5435',
    DB_URL_TUF: 'http://127.0.0.1:5435',
    DB_URL_SUPA: 'https://lfvtysacdoadtvskqgkt.supabase.co',
  };

  const dynFetch = createResilientSupabaseFetch({
    baseUrl: 'http://192.168.1.91:5435',
    dynamic: true,
    nodeUrlMap: nodeMap,
    nodeRole: 'tuf',
    interfaces: { WiFi: [{ family: 'IPv4', internal: false, address: '192.168.1.50' }] },
    getState: () => ({ selectedMode: 'LEGACY', effectiveSource: 'legacy', activeWriter: 'legacy' }),
    cooldownMap: new Map(),
    reportFailover: async () => {
      events.push('report_start');
      await new Promise((r) => setTimeout(r, 25));
      events.push('report_done');
      return { ok: true };
    },
    fetchImpl: async (url) => {
      events.push(`fetch:${url}`);
      if (url.startsWith('http://192.168.1.91:5435')) {
        return new Response('down', { status: 503 });
      }
      return new Response(JSON.stringify([{ ok: true }]), { status: 200 });
    },
  });

  const resp = await dynFetch('http://192.168.1.91:5435/rest/v1/users', { method: 'POST' });
  assert.equal(resp.status, 200);
  assert.deepEqual(events, [
    'fetch:http://192.168.1.91:5435/rest/v1/users',
    'report_start',
    'report_done',
    'fetch:http://127.0.0.1:5435/rest/v1/users',
  ]);

  // Report error must NOT block failover to next hop
  const dynErr = createResilientSupabaseFetch({
    baseUrl: 'http://192.168.1.91:5435',
    dynamic: true,
    nodeUrlMap: nodeMap,
    nodeRole: 'tuf',
    getState: () => ({ selectedMode: 'LEGACY', effectiveSource: 'legacy', activeWriter: 'legacy' }),
    cooldownMap: new Map(),
    reportFailover: async () => {
      throw new Error('ROUTER_TEMPORARILY_DOWN');
    },
    fetchImpl: async (url) => {
      if (url.startsWith('http://192.168.1.91:5435')) throw new Error('ECONNREFUSED');
      return new Response('[]', { status: 200 });
    },
  });
  const resp2 = await dynErr('http://192.168.1.91:5435/rest/v1/users', { method: 'POST' });
  assert.equal(resp2.status, 200);
  __resetDbControlPlaneForTests();
});

test('Final Review Important #5: force refreshDbControlState bypasses stale inFlight fetch, skips cooldown on caller abort, and clears cooldown on syncLock flip', async () => {
  __resetDbControlPlaneForTests();
  const origFetch = globalThis.fetch;

  let resolveSlowFetch;
  let fetchCount = 0;
  globalThis.fetch = async (_url, init = {}) => {
    fetchCount += 1;
    if (fetchCount === 1) {
      return new Promise((resolve, reject) => {
        const finish = () => resolve(
          new Response(
            JSON.stringify({ selectedMode: 'LEGACY', activeWriter: 'legacy', effectiveSource: 'legacy', writerEpoch: 2, updatedAt: '2026-12-03T10:00:00.000Z' }),
            { status: 200 },
          ),
        );
        resolveSlowFetch = finish;
        if (init?.signal?.aborted) {
          reject(init.signal.reason || new Error('Aborted'));
          return;
        }
        init?.signal?.addEventListener('abort', () => reject(init.signal.reason || new Error('Aborted')), { once: true });
      });
    }
    return new Response(
      JSON.stringify({ selectedMode: 'LEGACY', activeWriter: 'tuf', effectiveSource: 'tuf', writerEpoch: 2, updatedAt: '2026-12-03T10:00:01.000Z' }),
      { status: 200 },
    );
  };

  try {
    const slowPromise = refreshDbControlState(false, { routerUrl: 'https://router.test', timeoutMs: 250 });
    await new Promise((r) => setTimeout(r, 5));
    // Forced refresh MUST NOT coalesce onto slow pre-existing in-flight fetch
    const forcedResult = await refreshDbControlState(true, { routerUrl: 'https://router.test', timeoutMs: 250 });
    assert.equal(fetchCount, 2);
    assert.equal(forcedResult.activeWriter, 'tuf');

    // Late resolution of older in-flight fetch MUST NOT overwrite forced state (even with same epoch!)
    resolveSlowFetch?.();
    const slowResult = await slowPromise;
    assert.equal(slowResult.activeWriter, 'tuf');
  } finally {
    resolveSlowFetch?.();
    globalThis.fetch = origFetch;
  }

  // 2. Caller AbortSignal abort must NOT poison cooldownUntilByUrl
  let clock = 1000;
  const cooldownMap = new Map();
  const seenUrls = [];
  const fAbort = createResilientSupabaseFetch({
    baseUrl: 'http://192.168.1.91:5435',
    dynamic: true,
    nodeUrlMap: {
      DB_URL_LEGACY: 'http://192.168.1.91:5435',
      DB_URL_TUF: 'http://127.0.0.1:5435',
    },
    nodeRole: 'legacy',
    getState: () => ({ selectedMode: 'LEGACY', activeWriter: 'legacy', effectiveSource: 'legacy' }),
    cooldownMap,
    now: () => clock,
    fetchImpl: async (url, init) => {
      seenUrls.push(url);
      if (init?.signal?.aborted) {
        const e = new Error('Caller aborted');
        e.name = 'AbortError';
        throw e;
      }
      return new Response('[]', { status: 200 });
    },
  });

  const ac = new AbortController();
  ac.abort();
  await assert.rejects(() => fAbort('http://192.168.1.91:5435/rest/v1/users', { signal: ac.signal }));
  assert.equal(cooldownMap.size, 0, 'Caller-aborted fetch must not set endpoint cooldown');

  const okAfterAbort = await fAbort('http://192.168.1.91:5435/rest/v1/users');
  assert.equal(okAfterAbort.status, 200);
  assert.equal(seenUrls[seenUrls.length - 1], 'http://192.168.1.91:5435/rest/v1/users');

  // 3. sharedCooldownUntilByUrl clears when Boolean(syncLock) flips even if activeWriter/effectiveSource/selectedMode stay identical
  __resetDbControlPlaneForTests();
  await refreshDbControlState(true, {
    state: {
      selectedMode: 'LEGACY',
      activeWriter: 'tuf',
      effectiveSource: 'tuf',
      writerEpoch: 3,
      syncLock: { owner: 'legacy', reason: 'CATCHUP' },
    },
  });
  let hitUrlCalls = 0;
  const sharedDynFetch = createResilientSupabaseFetch({
    baseUrl: 'http://192.168.1.91:5435',
    dynamic: true,
    nodeUrlMap: {
      DB_URL_LEGACY: 'http://192.168.1.91:5435',
      DB_URL_TUF: 'http://127.0.0.1:5435',
      DB_URL_SUPA: 'https://supa.example.co',
    },
    nodeRole: 'tuf',
    cooldownMs: 30_000,
    now: () => clock,
    fetchImpl: async (url) => {
      hitUrlCalls += 1;
      if (url.startsWith('http://127.0.0.1:5435')) {
        return hitUrlCalls === 1 ? new Response('busy', { status: 503 }) : new Response('[]', { status: 200 });
      }
      return new Response('[]', { status: 200 });
    },
  });
  // First call puts http://127.0.0.1:5435 into sharedCooldownUntilByUrl for 30s
  await sharedDynFetch('http://192.168.1.91:5435/rest/v1/users');
  // Now syncLock clears while selectedMode/activeWriter/effectiveSource remain LEGACY/tuf/tuf
  await refreshDbControlState(true, {
    state: {
      selectedMode: 'LEGACY',
      activeWriter: 'tuf',
      effectiveSource: 'tuf',
      writerEpoch: 3,
      syncLock: null,
      updatedAt: new Date(Date.now() + 1000).toISOString(),
    },
  });
  const secondCalls = [];
  const sharedDynFetch2 = createResilientSupabaseFetch({
    baseUrl: 'http://192.168.1.91:5435',
    dynamic: true,
    nodeUrlMap: {
      DB_URL_LEGACY: 'http://192.168.1.91:5435',
      DB_URL_TUF: 'http://127.0.0.1:5435',
      DB_URL_SUPA: 'https://supa.example.co',
    },
    nodeRole: 'tuf',
    cooldownMs: 30_000,
    now: () => clock,
    fetchImpl: async (url) => {
      secondCalls.push(url);
      return new Response('[]', { status: 200 });
    },
  });
  await sharedDynFetch2('http://192.168.1.91:5435/rest/v1/users');
  assert.equal(secondCalls[0], 'http://127.0.0.1:5435/rest/v1/users');
  __resetDbControlPlaneForTests();
});

test('Task 2: Smart Subnet DB routing skips unreachable LAN IPv4 (192.168.1.91) when fallback exists & Legacy clears DB_URL_LEGACY_FALLBACK', async () => {
  const fs = await import('node:fs');
  __resetSubnetCacheForTest();

  const offLanIfaces = {
    WiFi: [{ family: 'IPv4', internal: false, address: '172.16.29.247' }],
    Loopback: [{ family: 'IPv4', internal: true, address: '127.0.0.1' }],
  };
  const onLanIfaces = {
    Ethernet: [{ family: 'IPv4', internal: false, address: '192.168.1.55' }],
  };

  // Loopback & public cloud URLs are never filtered out
  assert.equal(isLanUrlReachableOnLocalSubnet('http://127.0.0.1:5435', { interfaces: offLanIfaces }), true);
  assert.equal(isLanUrlReachableOnLocalSubnet('http://localhost:5435', { interfaces: offLanIfaces }), true);
  assert.equal(isLanUrlReachableOnLocalSubnet('http://[::1]:5435', { interfaces: offLanIfaces }), true);
  assert.equal(isLanUrlReachableOnLocalSubnet('https://supa.thodong.com', { interfaces: offLanIfaces }), true);
  assert.equal(isLanUrlReachableOnLocalSubnet('https://lfvtysacdoadtvskqgkt.supabase.co', { interfaces: offLanIfaces }), true);

  // RFC1918 LAN IPv4 checks /24 prefix against non-internal IPv4 addresses
  assert.equal(isLanUrlReachableOnLocalSubnet('http://192.168.1.91:5435', { interfaces: offLanIfaces }), false);
  assert.equal(isLanUrlReachableOnLocalSubnet('http://192.168.1.91:5435', { interfaces: onLanIfaces }), true);
  assert.equal(isLanUrlReachableOnLocalSubnet('http://10.0.0.5:5435', { interfaces: offLanIfaces }), false);
  assert.equal(isLanUrlReachableOnLocalSubnet('http://172.16.29.10:5435', { interfaces: offLanIfaces }), true);
  assert.equal(isLanUrlReachableOnLocalSubnet('http://172.16.30.10:5435', { interfaces: offLanIfaces }), false);

  // If NO fallback exists, primary LAN hop is NOT dropped
  const noFallbackChain = getDbEndpointChain(
    { selectedMode: 'LEGACY', activeWriter: 'legacy' },
    { DB_URL_LEGACY: 'http://192.168.1.91:5435', DB_URL_SUPA: 'https://supa.example.co' },
    { interfaces: offLanIfaces },
  );
  assert.equal(noFallbackChain[0].url, 'http://192.168.1.91:5435');

  // Legacy role defaults DB_URL_LEGACY_FALLBACK to '' (preventing self-hairpin through supa.thodong.com)
  const legacyDefaultMap = getDbNodeUrlMap({ NODE_ROLE: 'legacy', SUPABASE_FALLBACK_URL: 'https://supa.thodong.com' });
  assert.equal(legacyDefaultMap.DB_URL_LEGACY_FALLBACK, '');
  const legacyExplicitMap = getDbNodeUrlMap({ NODE_ROLE: 'legacy', DB_URL_LEGACY_FALLBACK: 'https://custom-fb.thodong.com' });
  assert.equal(legacyExplicitMap.DB_URL_LEGACY_FALLBACK, 'https://custom-fb.thodong.com');
  const tufMap = getDbNodeUrlMap({ NODE_ROLE: 'tuf' });
  assert.equal(tufMap.DB_URL_LEGACY_FALLBACK, 'https://supa.thodong.com');

  // Single sync loop owner guards
  assert.equal(isProxySyncLoopsDisabled({ DISABLE_PROXY_SYNC_LOOPS: '1' }), true);
  assert.equal(isProxySyncLoopsDisabled({ DISABLE_PROXY_SYNC_LOOPS: '0' }), false);
  assert.equal(isProxySyncLoopsDisabled({}), false);

  const proxySrc = fs.readFileSync('scripts/postgrest_proxy.mjs', 'utf8');
  assert.match(proxySrc, /DISABLE_PROXY_SYNC_LOOPS/);
  assert.match(proxySrc, /\[PostgREST Proxy\] Sync loops delegated to backend \(DISABLE_PROXY_SYNC_LOOPS=1\)/);

  const serverSrc = fs.readFileSync('src/server.js', 'utf8');
  assert.match(serverSrc, /DISABLE_BACKEND_SYNC_LOOPS/);

  const ps1Src = fs.readFileSync('scripts/setup_legacy_local_supa.ps1', 'utf8');
  assert.match(ps1Src, /'DB_URL_LEGACY_FALLBACK'\s*=\s*''/);
  assert.match(ps1Src, /'DISABLE_PROXY_SYNC_LOOPS'\s*=\s*'1'/);

  __resetSubnetCacheForTest();
});
