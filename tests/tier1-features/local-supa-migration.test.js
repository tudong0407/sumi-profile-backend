import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { formatSqlLiteral } from '../../scripts/export_supabase_dump.mjs';
import { createResilientSupabaseFetch, getSupabaseHealthMeta } from '../../src/config/supabase.js';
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
});
