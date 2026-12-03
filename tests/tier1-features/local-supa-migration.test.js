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
  __resetDbControlPlaneForTests,
} from '../../src/config/supabase.js';
import {
  isAuthorizedPostgrestRequest,
  rewriteSupabaseRestPath,
  createPostgrestProxyServer,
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

  const legacyChain = getDbEndpointChain({ selectedMode: 'LEGACY', activeWriter: 'legacy' }, nodeMap);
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
