import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  MODE_CHAINS,
  SEPAY_DO_SINGLETON_NAME,
  SEPAY_MAX_WEBHOOK_BYTES,
  SEPAY_MAX_INTERNAL_BODY_BYTES,
  resolveRouteChain,
  resolveCurrentRoutingMode,
  handleRouterRequest,
  createInMemoryControlState,
  isEdgeCacheableImageRoute,
  isHeavyHomeRoute,
  isSepayPath,
  isSepayWebhookPath,
  isBotGhostRouterApiPath,
  buildInternalRouterErrorResponse,
  __resetRoutingModeCacheForTest,
} from '../../cloudflare/sumi-api-router/routerCore.js';
import {
  SumiSepayQrDO,
  SEPAY_MAX_WEBHOOK_BYTES as DO_MAX_WEBHOOK_BYTES,
  SEPAY_MAX_INTERNAL_BODY_BYTES as DO_MAX_INTERNAL_BODY_BYTES,
  parseContentLengthExceeds,
  readBoundedRequestBytes,
} from '../../cloudflare/sumi-api-router/sepayQrDO.js';

test('resolveRouteChain routes both heavy & light traffic locally for TUF/LEGACY/RENDER modes', () => {
  assert.deepEqual(MODE_CHAINS.TUF, ['tuf', 'legacy', 'render']);
  assert.deepEqual(MODE_CHAINS.LEGACY, ['legacy', 'tuf', 'render']);
  assert.deepEqual(MODE_CHAINS.RENDER, ['render']);

  assert.deepEqual(resolveRouteChain('TUF', '/api/profile/1'), ['tuf', 'legacy', 'render']);
  assert.deepEqual(resolveRouteChain('TUF', '/api/daily'), ['tuf', 'legacy', 'render']);
  assert.deepEqual(resolveRouteChain('LEGACY', '/api/daily'), ['legacy', 'tuf', 'render']);
  assert.deepEqual(resolveRouteChain('LEGACY', '/api/profile/1'), ['legacy', 'tuf', 'render']);
  assert.deepEqual(resolveRouteChain('RENDER', '/api/profile/1'), ['render']);
  assert.deepEqual(resolveRouteChain('RENDER', '/api/daily'), ['render']);

  // Backward-compatible legacy modes preserved
  assert.deepEqual(resolveRouteChain('HYBRID', '/api/daily'), ['render', 'tuf', 'legacy']);
  assert.deepEqual(resolveRouteChain('HYBRID', '/api/profile/1'), ['tuf', 'legacy', 'render']);
  assert.deepEqual(resolveRouteChain('AUTO', '/api/daily'), ['tuf', 'legacy', 'render']);
  assert.deepEqual(resolveRouteChain('GAMING_MODE', '/api/daily'), ['render', 'legacy']);
  assert.deepEqual(resolveRouteChain('GAMING_MODE', '/api/profile/1'), ['legacy', 'render']);
  assert.deepEqual(resolveRouteChain('LEGACY_ONLY', '/api/daily'), ['render', 'legacy']);
  assert.deepEqual(resolveRouteChain('RENDER_ONLY', '/api/profile/1'), ['render']);
});

test('Control state rejects lone Render failover report when primary probe succeeds (Review Focus #3)', async () => {
  const store = createInMemoryControlState();
  const initial = await store.getDbState();
  assert.equal(initial.selectedMode, 'LEGACY');
  assert.equal(initial.effectiveSource, 'legacy');
  assert.equal(initial.activeWriter, 'legacy');
  assert.equal(initial.writerEpoch, 1);

  const state1 = await store.reportFailover({ reporter: 'render', failedSource: 'legacy', probeOk: true });
  assert.equal(state1.activeWriter, 'legacy');
  assert.equal(state1.writerEpoch, 1);

  const stateUnverifiedRender = await store.reportFailover({ reporter: 'render', failedSource: 'legacy' });
  assert.equal(stateUnverifiedRender.activeWriter, 'legacy');
  assert.equal(stateUnverifiedRender.writerEpoch, 1);

  const state2 = await store.reportFailover({ reporter: 'tuf', failedSource: 'legacy', probeOk: false });
  assert.equal(state2.activeWriter, 'tuf');
  assert.equal(state2.effectiveSource, 'tuf');
  assert.equal(state2.writerEpoch, 2);

  // Stale failover report for already-demoted legacy must be idempotent
  const state3 = await store.reportFailover({ reporter: 'tuf', failedSource: 'legacy', probeOk: false });
  assert.equal(state3.activeWriter, 'tuf');
  assert.equal(state3.writerEpoch, 2);
});

test('Control state lock lifecycle caps TTL at 45s, expires stale locks, and restores writer on catchup completion', async () => {
  let fakeNow = Date.parse('2026-12-03T16:00:00.000Z');
  const store = createInMemoryControlState(undefined, { now: () => fakeNow });

  await store.reportFailover({ reporter: 'tuf', failedSource: 'legacy', probeOk: false });
  const locked = await store.acquireLock({ owner: 'legacy', reason: 'CATCHUP_IN_PROGRESS', ttlMs: 120_000 });
  assert.equal(locked.ok, true);
  assert.equal(locked.state.syncLock.owner, 'legacy');
  assert.equal(Date.parse(locked.state.syncLock.expiresAt) - fakeNow, 45_000);

  // Another owner cannot steal active lock
  const conflict = await store.acquireLock({ owner: 'tuf', reason: 'OTHER' });
  assert.equal(conflict.ok, false);
  assert.equal(conflict.error, 'SYNC_LOCK_HELD');

  // While legacy catchup lock is active, setMode('LEGACY') keeps activeWriter pinned to tuf
  const pinned = await store.setMode({ mode: 'LEGACY' });
  assert.equal(pinned.state.selectedMode, 'LEGACY');
  assert.equal(pinned.state.activeWriter, 'tuf');

  // Release lock with restoreWriter restores legacy and bumps writerEpoch
  const released = await store.releaseLock({
    owner: 'legacy',
    restoreWriter: 'legacy',
    syncWatermarks: { legacy: 150, tuf: 150 },
  });
  assert.equal(released.ok, true);
  assert.equal(released.state.syncLock, null);
  assert.equal(released.state.activeWriter, 'legacy');
  assert.equal(released.state.effectiveSource, 'legacy');
  assert.equal(released.state.writerEpoch, 3);
  assert.deepEqual(released.state.syncWatermarks, { legacy: 150, tuf: 150, supa: 0, tufMirroredToSupa: 0 });

  // Expired lock auto-clears after 45s
  await store.acquireLock({ owner: 'legacy', reason: 'CATCHUP_IN_PROGRESS', ttlMs: 45_000 });
  fakeNow += 46_000;
  const afterExpiry = await store.getDbState();
  assert.equal(afterExpiry.syncLock, null);
});

test('GET /_router/health resolves activeNodeResolved across fallback chain and classifies offline nodes', async () => {
  const origFetch = globalThis.fetch;
  const control = createInMemoryControlState();
  await control.setRoutingMode('TUF');
  const env = { CONTROL_STATE: control };

  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.startsWith('https://tuf.thodong.com')) {
      return new Response('Tunnel down', { status: 530 });
    }
    if (u.startsWith('https://legacy.thodong.com')) {
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'X-Node-Version': 'abc1234' },
      });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };

  try {
    const res = await handleRouterRequest(new Request('https://api.thodong.com/_router/health'), env);
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.ok, true);
    assert.equal(json.mode, 'TUF');
    assert.deepEqual(json.chain, ['tuf', 'legacy', 'render']);
    assert.equal(json.activeNodeResolved, 'legacy');
    assert.equal(json.nodes.tuf.ok, false);
    assert.equal(json.nodes.tuf.status, 530);
    assert.equal(json.nodes.tuf.warnReason, 'MAY_TAT_KHONG_PHAN_HOI');
    assert.equal(json.nodes.legacy.ok, true);
    assert.equal(json.nodes.legacy.version, 'abc1234');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('POST /_router/mode enforces Bearer auth and accepts TUF/LEGACY/RENDER modes', async () => {
  const control = createInMemoryControlState();
  const env = { CONTROL_STATE: control, ROUTER_ADMIN_SECRET: 'super-secret-token' };

  const unauth = await handleRouterRequest(
    new Request('https://api.thodong.com/_router/mode', {
      method: 'POST',
      body: JSON.stringify({ mode: 'TUF' }),
    }),
    env,
  );
  assert.equal(unauth.status, 401);

  const badMode = await handleRouterRequest(
    new Request('https://api.thodong.com/_router/mode', {
      method: 'POST',
      headers: { Authorization: 'Bearer super-secret-token' },
      body: JSON.stringify({ mode: 'UNKNOWN_MODE' }),
    }),
    env,
  );
  assert.equal(badMode.status, 400);

  for (const mode of ['TUF', 'LEGACY', 'RENDER']) {
    const okRes = await handleRouterRequest(
      new Request('https://api.thodong.com/_router/mode', {
        method: 'POST',
        headers: { Authorization: 'Bearer super-secret-token' },
        body: JSON.stringify({ mode }),
      }),
      env,
    );
    assert.equal(okRes.status, 200);
    const body = await okRes.json();
    assert.equal(body.ok, true);
    assert.equal(body.mode, mode);
    assert.deepEqual(body.chain, MODE_CHAINS[mode]);
  }
});

test('GET /_router/db-state and /_router/db-health probe all 3 DBs without exposing secrets', async () => {
  const origFetch = globalThis.fetch;
  const control = createInMemoryControlState();
  const env = {
    CONTROL_STATE: control,
    ROUTER_ADMIN_SECRET: 'admin-secret-999',
    SUPABASE_HEALTH_APIKEY: 'sb-health-secret-xyz',
    SUPABASE_KEY: 'sb-service-secret-abc',
  };

  const seenAuthHeaders = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    seenAuthHeaders.push({ url: u, apikey: init.headers?.apikey || init.headers?.get?.('apikey') || null });
    if (u === 'https://supa.thodong.com/health') {
      return new Response('Tunnel error', { status: 530 });
    }
    if (u.startsWith('https://supa.thodong.com/rest/v1/users')) {
      return new Response('Tunnel error', { status: 530 });
    }
    if (u === 'https://tuf-supa.thodong.com/health') {
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    if (u.startsWith('https://tuf-supa.thodong.com/rest/v1/users')) {
      return new Response('Postgres stopped', { status: 503 });
    }
    if (u.startsWith('https://lfvtysacdoadtvskqgkt.supabase.co/rest/v1/users')) {
      return new Response(JSON.stringify([{ user_id: '1' }]), { status: 200 });
    }
    return new Response('Not Found', { status: 404 });
  };

  try {
    const stateRes = await handleRouterRequest(new Request('https://api.thodong.com/_router/db-state'), env);
    assert.equal(stateRes.status, 200);
    const stateJson = await stateRes.json();
    assert.equal(stateJson.selectedMode, 'LEGACY');
    assert.equal(stateJson.activeWriter, 'legacy');
    assert.ok('syncWatermarks' in stateJson);

    const healthRes = await handleRouterRequest(new Request('https://api.thodong.com/_router/db-health'), env);
    assert.equal(healthRes.status, 200);
    const rawHealthText = await healthRes.text();
    assert.equal(rawHealthText.includes('sb-health-secret-xyz'), false);
    assert.equal(rawHealthText.includes('sb-service-secret-abc'), false);
    assert.equal(rawHealthText.includes('admin-secret-999'), false);

    const healthJson = JSON.parse(rawHealthText);
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.sources.legacy.ok, false);
    assert.equal(healthJson.sources.legacy.status, 530);
    assert.equal(healthJson.sources.legacy.warnReason, 'MAY_TAT_KHONG_PHAN_HOI');

    assert.equal(healthJson.sources.tuf.ok, false);
    assert.equal(healthJson.sources.tuf.status, 503);
    assert.equal(healthJson.sources.tuf.warnReason, 'POSTGRES_OFF');

    assert.equal(healthJson.sources.supa.ok, true);
    assert.equal(healthJson.sources.supa.status, 200);
    assert.equal(healthJson.sources.supa.warnReason, null);

    // Ensure SUPABASE_HEALTH_APIKEY was sent to REST probes
    const supaRestCall = seenAuthHeaders.find((c) => c.url.includes('lfvtysacdoadtvskqgkt.supabase.co'));
    assert.equal(supaRestCall?.apikey, 'sb-health-secret-xyz');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('POST /_router/db-mode and /_router/db-failover verify auth, Cloudflare edge probe, and fan-out via waitUntil', async () => {
  const origFetch = globalThis.fetch;
  const control = createInMemoryControlState();
  const env = {
    CONTROL_STATE: control,
    ROUTER_ADMIN_SECRET: 'admin-secret-999',
    SUPABASE_HEALTH_APIKEY: 'sb-health-secret-xyz',
  };

  const fanoutTargets = [];
  const bgPromises = [];
  const ctx = {
    waitUntil(p) {
      bgPromises.push(p);
    },
  };

  let legacyHealthy = true;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith('https://supa.thodong.com/')) {
      return legacyHealthy ? new Response('{"ok":true}', { status: 200 }) : new Response('down', { status: 530 });
    }
    if (u.endsWith('/api/admin/db-state-refresh') && init.method === 'POST') {
      fanoutTargets.push(u);
      return new Response('{"ok":true}', { status: 200 });
    }
    return new Response('{"ok":true}', { status: 200 });
  };

  try {
    // Fail-closed auth on /_router/db-mode and /_router/db-failover
    const unauthMode = await handleRouterRequest(
      new Request('https://api.thodong.com/_router/db-mode', {
        method: 'POST',
        body: JSON.stringify({ action: 'setMode', mode: 'TUF' }),
      }),
      env,
      ctx,
    );
    assert.equal(unauthMode.status, 401);

    const unauthFailover = await handleRouterRequest(
      new Request('https://api.thodong.com/_router/db-failover', {
        method: 'POST',
        body: JSON.stringify({ reporter: 'render', failedSource: 'legacy' }),
      }),
      env,
      ctx,
    );
    assert.equal(unauthFailover.status, 401);

    // Lone Render failover rejected when Cloudflare edge probe confirms Legacy is healthy
    const rejectedRender = await handleRouterRequest(
      new Request('https://api.thodong.com/_router/db-failover', {
        method: 'POST',
        headers: { Authorization: 'Bearer admin-secret-999' },
        body: JSON.stringify({ reporter: 'render', failedSource: 'legacy' }),
      }),
      env,
      ctx,
    );
    assert.equal(rejectedRender.status, 200);
    const rejectedJson = await rejectedRender.json();
    assert.equal(rejectedJson.state.activeWriter, 'legacy');
    assert.equal(rejectedJson.state.writerEpoch, 1);

    // When Cloudflare edge probe confirms Legacy is down, Render failover is accepted
    legacyHealthy = false;
    const acceptedRender = await handleRouterRequest(
      new Request('https://api.thodong.com/_router/db-failover', {
        method: 'POST',
        headers: { Authorization: 'Bearer admin-secret-999' },
        body: JSON.stringify({ reporter: 'render', failedSource: 'legacy' }),
      }),
      env,
      ctx,
    );
    assert.equal(acceptedRender.status, 200);
    const acceptedJson = await acceptedRender.json();
    assert.equal(acceptedJson.state.activeWriter, 'tuf');
    assert.equal(acceptedJson.state.writerEpoch, 2);

    // setMode fans out /api/admin/db-state-refresh across all 3 NODES via ctx.waitUntil
    fanoutTargets.length = 0;
    const setSupa = await handleRouterRequest(
      new Request('https://api.thodong.com/_router/db-mode', {
        method: 'POST',
        headers: { Authorization: 'Bearer admin-secret-999' },
        body: JSON.stringify({ action: 'setMode', mode: 'SUPA' }),
      }),
      env,
      ctx,
    );
    assert.equal(setSupa.status, 200);
    const setSupaJson = await setSupa.json();
    assert.equal(setSupaJson.ok, true);
    assert.equal(setSupaJson.state.selectedMode, 'SUPA');
    assert.equal(setSupaJson.state.activeWriter, 'supa');

    await Promise.all(bgPromises);
    assert.equal(fanoutTargets.includes('https://tuf.thodong.com/api/admin/db-state-refresh'), true);
    assert.equal(fanoutTargets.includes('https://legacy.thodong.com/api/admin/db-state-refresh'), true);
    assert.equal(fanoutTargets.includes('https://sumi-profile-backend.onrender.com/api/admin/db-state-refresh'), true);

    // acquireLock, conflict 409, updateWatermarks, and releaseLock over HTTP /_router/db-mode
    const lockRes = await handleRouterRequest(
      new Request('https://api.thodong.com/_router/db-mode', {
        method: 'POST',
        headers: { Authorization: 'Bearer admin-secret-999' },
        body: JSON.stringify({ action: 'acquireLock', owner: 'legacy', reason: 'BOOT_CATCHUP' }),
      }),
      env,
      ctx,
    );
    assert.equal(lockRes.status, 200);
    const lockConflict = await handleRouterRequest(
      new Request('https://api.thodong.com/_router/db-mode', {
        method: 'POST',
        headers: { Authorization: 'Bearer admin-secret-999' },
        body: JSON.stringify({ action: 'acquireLock', owner: 'tuf' }),
      }),
      env,
      ctx,
    );
    assert.equal(lockConflict.status, 409);

    const wmRes = await handleRouterRequest(
      new Request('https://api.thodong.com/_router/db-mode', {
        method: 'POST',
        headers: { Authorization: 'Bearer admin-secret-999' },
        body: JSON.stringify({ action: 'updateWatermarks', syncWatermarks: { legacy: 420, tuf: 420 } }),
      }),
      env,
      ctx,
    );
    assert.equal(wmRes.status, 200);
    const wmJson = await wmRes.json();
    assert.equal(wmJson.state.syncWatermarks.legacy, 420);

    const relRes = await handleRouterRequest(
      new Request('https://api.thodong.com/_router/db-mode', {
        method: 'POST',
        headers: { Authorization: 'Bearer admin-secret-999' },
        body: JSON.stringify({ action: 'releaseLock', owner: 'legacy', restoreWriter: 'legacy' }),
      }),
      env,
      ctx,
    );
    assert.equal(relRes.status, 200);
    const relJson = await relRes.json();
    assert.equal(relJson.state.syncLock, null);
    assert.equal(relJson.state.activeWriter, 'legacy');
  } finally {
    await Promise.allSettled(bgPromises);
    globalThis.fetch = origFetch;
  }
});

test('GET /_router/db-health marks timeout and 502 as MAY_TAT_KHONG_PHAN_HOI', async () => {
  const origFetch = globalThis.fetch;
  const control = createInMemoryControlState();
  const env = { CONTROL_STATE: control, SUPABASE_HEALTH_APIKEY: 'secret-k' };

  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.startsWith('https://supa.thodong.com/')) {
      const err = new Error('The operation was aborted');
      err.name = 'AbortError';
      throw err;
    }
    if (u.startsWith('https://tuf-supa.thodong.com/')) {
      return new Response('Bad Gateway', { status: 502 });
    }
    return new Response('[]', { status: 200 });
  };

  try {
    const res = await handleRouterRequest(new Request('https://api.thodong.com/_router/db-health'), env);
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.sources.legacy.ok, false);
    assert.equal(json.sources.legacy.warnReason, 'MAY_TAT_KHONG_PHAN_HOI');
    assert.equal(json.sources.tuf.ok, false);
    assert.equal(json.sources.tuf.status, 502);
    assert.equal(json.sources.tuf.warnReason, 'MAY_TAT_KHONG_PHAN_HOI');
    assert.equal(json.sources.supa.ok, true);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('SUMI_CONTROL_DO binding is invoked via idFromName("global") and routes TUF/LEGACY/RENDER proxy traffic cleanly', async () => {
  const origFetch = globalThis.fetch;
  __resetRoutingModeCacheForTest();
  const doEngine = createInMemoryControlState();
  await doEngine.setRoutingMode('LEGACY');

  let seenDoName = null;
  const env = {
    SUMI_CONTROL_DO: {
      idFromName(name) {
        seenDoName = name;
        return `id:${name}`;
      },
      get() {
        return doEngine;
      },
    },
  };

  const upstreamUrls = [];
  globalThis.fetch = async (url) => {
    upstreamUrls.push(String(url));
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };

  try {
    // Light route /api/daily in LEGACY mode must hit legacy.thodong.com directly (not render)
    const res = await handleRouterRequest(new Request('https://api.thodong.com/api/daily'), env);
    assert.equal(res.status, 200);
    assert.equal(seenDoName, 'global');
    assert.equal(res.headers.get('X-Sumi-Active-Node'), 'legacy');
    assert.equal(res.headers.get('X-Sumi-Routing-Mode'), 'LEGACY');
    assert.equal(upstreamUrls[0], 'https://legacy.thodong.com/api/daily');

    // TUF mode fails over 530 from tuf.thodong.com to legacy.thodong.com even on light route /api/daily
    await doEngine.setRoutingMode('TUF');
    __resetRoutingModeCacheForTest();
    upstreamUrls.length = 0;
    globalThis.fetch = async (url) => {
      const u = String(url);
      upstreamUrls.push(u);
      if (u.startsWith('https://tuf.thodong.com')) {
        return new Response('down', { status: 530 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };
    const tufRes = await handleRouterRequest(new Request('https://api.thodong.com/api/daily'), env);
    assert.equal(tufRes.status, 200);
    assert.equal(tufRes.headers.get('X-Sumi-Active-Node'), 'legacy');
    assert.deepEqual(upstreamUrls, ['https://tuf.thodong.com/api/daily', 'https://legacy.thodong.com/api/daily']);

    // RENDER mode routes only to render without falling back to tuf or legacy
    await doEngine.setRoutingMode('RENDER');
    __resetRoutingModeCacheForTest();
    upstreamUrls.length = 0;
    globalThis.fetch = async (url) => {
      upstreamUrls.push(String(url));
      return new Response('Render busy', { status: 503 });
    };
    const renderRes = await handleRouterRequest(new Request('https://api.thodong.com/api/profile/1'), env);
    assert.equal(renderRes.status, 503);
    assert.equal(renderRes.headers.get('X-Sumi-Active-Node'), 'render');
    assert.deepEqual(upstreamUrls, ['https://sumi-profile-backend.onrender.com/api/profile/1']);
  } finally {
    __resetRoutingModeCacheForTest();
    globalThis.fetch = origFetch;
  }
});

test('Finding 1: unauthenticated POST /_router/db-mode, POST /_router/mode, and GET /_router/db-health skip routing mode DO/KV lookup', async () => {
  const origFetch = globalThis.fetch;
  let routingModeCalls = 0;
  let dbStateCalls = 0;
  let kvGetCalls = 0;
  let doGetCalls = 0;
  const baseControl = createInMemoryControlState();

  const spyStub = {
    getDbState: async () => {
      dbStateCalls += 1;
      return baseControl.getDbState();
    },
    getRoutingMode: async () => {
      routingModeCalls += 1;
      return baseControl.getRoutingMode();
    },
    setRoutingMode: (m) => baseControl.setRoutingMode(m),
    applyDbAction: (a, p) => baseControl.applyDbAction(a, p),
  };

  const env = {
    ROUTER_ADMIN_SECRET: 'secret-1',
    SUMI_CONTROL_DO: {
      idFromName: (n) => n,
      get: () => {
        doGetCalls += 1;
        return spyStub;
      },
    },
    SUMI_ROUTER_KV: {
      get: async () => {
        kvGetCalls += 1;
        return 'TUF';
      },
      put: async () => {},
    },
  };

  globalThis.fetch = async () => new Response('{"ok":true}', { status: 200 });
  try {
    const unauthDbMode = await handleRouterRequest(
      new Request('https://api.thodong.com/_router/db-mode', {
        method: 'POST',
        body: JSON.stringify({ action: 'setMode', mode: 'TUF' }),
      }),
      env,
    );
    assert.equal(unauthDbMode.status, 401);

    const unauthMode = await handleRouterRequest(
      new Request('https://api.thodong.com/_router/mode', {
        method: 'POST',
        body: JSON.stringify({ mode: 'TUF' }),
      }),
      env,
    );
    assert.equal(unauthMode.status, 401);
    assert.equal(doGetCalls, 0);
    assert.equal(routingModeCalls, 0);
    assert.equal(dbStateCalls, 0);
    assert.equal(kvGetCalls, 0);

    const dbHealth = await handleRouterRequest(new Request('https://api.thodong.com/_router/db-health'), env);
    assert.equal(dbHealth.status, 200);
    assert.equal(routingModeCalls, 0);
    assert.equal(kvGetCalls, 0);
    assert.equal(dbStateCalls, 1);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Finding 2: releaseLock rejects omitted or mismatched owner without force=true', async () => {
  const store = createInMemoryControlState();
  await store.acquireLock({ owner: 'legacy', reason: 'CATCHUP_IN_PROGRESS' });

  const omittedOwner = await store.releaseLock({});
  assert.equal(omittedOwner.ok, false);
  assert.equal(omittedOwner.status, 409);
  assert.equal(omittedOwner.error, 'SYNC_LOCK_OWNER_MISMATCH');
  assert.equal(omittedOwner.state.syncLock?.owner, 'legacy');

  const wrongOwner = await store.releaseLock({ owner: 'tuf' });
  assert.equal(wrongOwner.ok, false);
  assert.equal(wrongOwner.status, 409);
  assert.equal(wrongOwner.state.syncLock?.owner, 'legacy');

  const forced = await store.releaseLock({ force: true });
  assert.equal(forced.ok, true);
  assert.equal(forced.state.syncLock, null);

  await store.acquireLock({ owner: 'legacy', reason: 'CATCHUP_IN_PROGRESS' });
  const matched = await store.releaseLock({ owner: 'legacy' });
  assert.equal(matched.ok, true);
  assert.equal(matched.state.syncLock, null);
});

test('Finding 3: watermark updates ignore null, empty string, and booleans without coercing to 0 or 1', async () => {
  const store = createInMemoryControlState();
  await store.updateWatermarks({ syncWatermarks: { legacy: 250, tuf: 240, supa: 200 } });

  const afterInvalid = await store.updateWatermarks({
    syncWatermarks: { tuf: null, supa: '', legacy: true, tufMirroredToSupa: -5 },
  });
  assert.equal(afterInvalid.ok, true);
  assert.deepEqual(afterInvalid.state.syncWatermarks, { legacy: 250, tuf: 240, supa: 200, tufMirroredToSupa: 0 });

  const afterRelease = await store.releaseLock({
    syncWatermarks: { tuf: false, supa: '   ', legacy: null, tufMirroredToSupa: '   ' },
  });
  assert.equal(afterRelease.ok, true);
  assert.deepEqual(afterRelease.state.syncWatermarks, { legacy: 250, tuf: 240, supa: 200, tufMirroredToSupa: 0 });

  const afterValid = await store.updateWatermarks({
    syncWatermarks: { tuf: '260', supa: 0, tufMirroredToSupa: 255 },
  });
  assert.deepEqual(afterValid.state.syncWatermarks, { legacy: 250, tuf: 260, supa: 0, tufMirroredToSupa: 255 });
});

test('Finding 4: non-object JSON bodies (null, [], primitives) return 400 instead of 500 TypeError', async () => {
  const env = { CONTROL_STATE: createInMemoryControlState(), ROUTER_ADMIN_SECRET: 'secret-1' };
  for (const endpoint of ['/_router/mode', '/_router/db-mode', '/_router/db-failover']) {
    for (const rawBody of ['null', '[]', '123', '"hello"', '{bad-json']) {
      const res = await handleRouterRequest(
        new Request(`https://api.thodong.com${endpoint}`, {
          method: 'POST',
          headers: { Authorization: 'Bearer secret-1', 'Content-Type': 'application/json' },
          body: rawBody,
        }),
        env,
      );
      assert.equal(res.status, 400, `${endpoint} with body ${rawBody} should return 400`);
      const json = await res.json();
      assert.equal(json.ok, false);
    }
  }
});

test('Finding 5: reportFailover rejects fallbackSource targeting a lock-holding source', async () => {
  const store = createInMemoryControlState();
  await store.reportFailover({ reporter: 'tuf', failedSource: 'legacy', probeOk: false });
  await store.acquireLock({ owner: 'legacy', reason: 'CATCHUP_IN_PROGRESS' });

  const res = await store.reportFailoverWithMeta({
    reporter: 'tuf',
    failedSource: 'tuf',
    probeOk: false,
    fallbackSource: 'legacy',
  });
  assert.equal(res.applied, true);
  assert.equal(res.state.activeWriter, 'supa');
  assert.equal(res.state.effectiveSource, 'supa');
  assert.equal(res.state.syncLock?.owner, 'legacy');
});

test('Final Review Critical #2: acquireLock moves activeWriter & effectiveSource off lock owner and increments writerEpoch', async () => {
  const store = createInMemoryControlState();
  const initial = await store.getDbState();
  assert.equal(initial.activeWriter, 'legacy');
  assert.equal(initial.writerEpoch, 1);

  const lockLegacy = await store.acquireLock({ owner: 'legacy', reason: 'CATCHUP_IN_PROGRESS' });
  assert.equal(lockLegacy.ok, true);
  assert.equal(lockLegacy.state.syncLock?.owner, 'legacy');
  assert.equal(lockLegacy.state.activeWriter, 'tuf');
  assert.equal(lockLegacy.state.effectiveSource, 'tuf');
  assert.equal(lockLegacy.state.writerEpoch, 2);

  await store.releaseLock({ owner: 'legacy', force: true });
  await store.setMode({ mode: 'TUF' });
  const tufBefore = await store.getDbState();
  assert.equal(tufBefore.activeWriter, 'tuf');

  const lockTuf = await store.acquireLock({ owner: 'tuf', reason: 'TUF_MAINTENANCE' });
  assert.equal(lockTuf.ok, true);
  assert.equal(lockTuf.state.activeWriter, 'supa');
  assert.equal(lockTuf.state.effectiveSource, 'supa');
  assert.equal(lockTuf.state.writerEpoch, tufBefore.writerEpoch + 1);
});

test('Final Review Important #3: routerCore cancels all non-returned fetch Response bodies across probes, fan-out, health, invalidate-cache, and failover', async () => {
  const origFetch = globalThis.fetch;
  const control = createInMemoryControlState();
  await control.setRoutingMode('TUF');
  const env = {
    CONTROL_STATE: control,
    ROUTER_ADMIN_SECRET: 'secret-body-cancel',
    SUPABASE_HEALTH_APIKEY: 'health-key',
  };

  const tracked = [];
  const makeTrackedResponse = (label, bodyStr, status = 200) => {
    let cancelled = false;
    const res = new Response(bodyStr, { status });
    const origBody = res.body;
    const origCancel = origBody.cancel.bind(origBody);
    Object.defineProperty(res, 'body', {
      value: {
        cancel: async (...args) => {
          cancelled = true;
          return origCancel(...args);
        },
        getReader: origBody.getReader.bind(origBody),
        locked: origBody.locked,
      },
    });
    tracked.push({ label, get cancelled() { return cancelled; } });
    return res;
  };

  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/_router/') || u.includes('/api/admin/db-state-refresh')) {
      return makeTrackedResponse(`fanout:${u}`, '{"ok":true}', 200);
    }
    if (u.includes('supa.thodong.com') || u.includes('tuf-supa.thodong.com') || u.includes('supabase.co')) {
      return makeTrackedResponse(`probe:${u}`, '{"ok":true}', 200);
    }
    if (u.endsWith('/health')) {
      return makeTrackedResponse(`health:${u}`, '{"ok":true}', 200);
    }
    if (u.includes('/api/admin/invalidate-cache')) {
      return makeTrackedResponse(`invalidate:${u}`, '{"ok":true}', 200);
    }
    if (u.startsWith('https://tuf.thodong.com')) {
      return makeTrackedResponse(`failover530:${u}`, 'Tunnel down', 530);
    }
    return makeTrackedResponse(`final200:${u}`, '{"ok":true}', 200);
  };

  try {
    await handleRouterRequest(new Request('https://api.thodong.com/_router/db-health'), env);
    await handleRouterRequest(new Request('https://api.thodong.com/_router/health'), env);
    await handleRouterRequest(
      new Request('https://api.thodong.com/_router/db-mode', {
        method: 'POST',
        headers: { Authorization: 'Bearer secret-body-cancel' },
        body: JSON.stringify({ action: 'setMode', mode: 'TUF' }),
      }),
      env,
    );
    await handleRouterRequest(
      new Request('https://api.thodong.com/api/admin/invalidate-cache', {
        method: 'POST',
        headers: { Authorization: 'Bearer secret-body-cancel' },
        body: '{}',
      }),
      env,
    );
    const proxyRes = await handleRouterRequest(new Request('https://api.thodong.com/api/daily'), env);
    assert.equal(proxyRes.status, 200);

    const nonReturned = tracked.filter((t) => !t.label.startsWith('final200:'));
    assert.ok(nonReturned.length >= 10);
    for (const item of nonReturned) {
      assert.equal(item.cancelled, true, `Expected Response.body.cancel() to be called for ${item.label}`);
    }
    const returned = tracked.find((t) => t.label.startsWith('final200:'));
    assert.equal(returned.cancelled, false, 'Returned upstream Response body must NOT be cancelled');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Task 1: 60s routing mode cache hits on consecutive requests, expires after 60000ms, invalidates on POST /_router/mode, and bypasses on /_router/health', async () => {
  const origFetch = globalThis.fetch;
  __resetRoutingModeCacheForTest();
  const baseControl = createInMemoryControlState();
  await baseControl.setRoutingMode('TUF');

  let getRoutingModeCalls = 0;
  const spyControl = {
    getDbState: () => baseControl.getDbState(),
    getRoutingMode: async () => {
      getRoutingModeCalls += 1;
      return baseControl.getRoutingMode();
    },
    setRoutingMode: (m) => baseControl.setRoutingMode(m),
    applyDbAction: (a, p) => baseControl.applyDbAction(a, p),
  };
  const env = {
    CONTROL_STATE: spyControl,
    ROUTER_ADMIN_SECRET: 'cache-secret',
  };

  globalThis.fetch = async () => new Response('{"ok":true}', { status: 200 });

  try {
    // Two consecutive proxy requests call control.getRoutingMode() only ONCE
    const r1 = await handleRouterRequest(new Request('https://api.thodong.com/api/daily'), env);
    const r2 = await handleRouterRequest(new Request('https://api.thodong.com/api/daily'), env);
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    assert.equal(r1.headers.get('X-Sumi-Routing-Mode'), 'TUF');
    assert.equal(r2.headers.get('X-Sumi-Routing-Mode'), 'TUF');
    assert.equal(getRoutingModeCalls, 1);

    // /_router/health bypasses cache and calls getRoutingMode() fresh
    await baseControl.setRoutingMode('LEGACY');
    const hRes = await handleRouterRequest(new Request('https://api.thodong.com/_router/health'), env);
    assert.equal(hRes.status, 200);
    const hJson = await hRes.json();
    assert.equal(hJson.mode, 'LEGACY');
    assert.equal(getRoutingModeCalls, 2);

    // Next proxy request uses refreshed LEGACY cache without extra DO call
    const r3 = await handleRouterRequest(new Request('https://api.thodong.com/api/daily'), env);
    assert.equal(r3.headers.get('X-Sumi-Routing-Mode'), 'LEGACY');
    assert.equal(getRoutingModeCalls, 2);

    // POST /_router/mode invalidates cache immediately
    const setRes = await handleRouterRequest(
      new Request('https://api.thodong.com/_router/mode', {
        method: 'POST',
        headers: { Authorization: 'Bearer cache-secret' },
        body: JSON.stringify({ mode: 'RENDER' }),
      }),
      env,
    );
    assert.equal(setRes.status, 200);
    const r4 = await handleRouterRequest(new Request('https://api.thodong.com/api/daily'), env);
    assert.equal(r4.headers.get('X-Sumi-Routing-Mode'), 'RENDER');
    assert.equal(getRoutingModeCalls, 3);

    // Direct TTL expiry check with nowMs (60_000ms TTL)
    __resetRoutingModeCacheForTest();
    getRoutingModeCalls = 0;
    const m1 = await resolveCurrentRoutingMode(env, spyControl, { nowMs: 10_000 });
    const m2 = await resolveCurrentRoutingMode(env, spyControl, { nowMs: 69_999 });
    const m3 = await resolveCurrentRoutingMode(env, spyControl, { nowMs: 70_000 });
    assert.equal(m1, 'RENDER');
    assert.equal(m2, 'RENDER');
    assert.equal(m3, 'RENDER');
    assert.equal(getRoutingModeCalls, 2);
  } finally {
    __resetRoutingModeCacheForTest();
    globalThis.fetch = origFetch;
  }
});

test('Task 1: Edge Image Cache caches 200 image/* GET routes (MISS -> HIT) and skips non-image / non-200 / POST / unmatched routes', async () => {
  const origFetch = globalThis.fetch;
  __resetRoutingModeCacheForTest();
  const control = createInMemoryControlState();
  await control.setRoutingMode('TUF');

  const cacheStore = new Map();
  let matchCalls = 0;
  let putCalls = 0;
  const mockEdgeCache = {
    match: async (req) => {
      matchCalls += 1;
      const key = typeof req === 'string' ? req : req.url;
      const stored = cacheStore.get(key);
      return stored ? stored.clone() : undefined;
    },
    put: async (req, res) => {
      putCalls += 1;
      const key = typeof req === 'string' ? req : req.url;
      cacheStore.set(key, res.clone());
    },
  };

  const bgPromises = [];
  const ctx = {
    waitUntil(p) {
      bgPromises.push(p);
    },
  };
  const env = { CONTROL_STATE: control, __EDGE_CACHE: mockEdgeCache };

  let upstreamCalls = 0;
  const sampleWebp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x01, 0x02, 0x03, 0x04]);
  globalThis.fetch = async (url) => {
    upstreamCalls += 1;
    const u = String(url);
    if (u.includes('/api/bet/card/json')) {
      return new Response('{"err":"bad"}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (u.includes('/api/bet/card/missing')) {
      return new Response(sampleWebp, { status: 404, headers: { 'Content-Type': 'image/webp' } });
    }
    return new Response(sampleWebp, { status: 200, headers: { 'Content-Type': 'image/webp' } });
  };

  try {
    // 1. All 4 cacheable prefixes: test MISS -> HIT without calling upstream fetch on HIT
    for (const path of [
      '/api/bet/card/123.webp',
      '/api/battle/report/rep1.webp',
      '/api/vein/battle/vein1.webp',
      '/api/dungeon/boss-preview/run1.webp',
    ]) {
      const beforeUpstream = upstreamCalls;
      const resMiss = await handleRouterRequest(new Request(`https://api.thodong.com${path}`), env, ctx);
      assert.equal(resMiss.status, 200);
      assert.equal(resMiss.headers.get('X-Sumi-Edge-Cache'), 'MISS');
      assert.equal(resMiss.headers.get('Cache-Control'), 'public, max-age=180');
      assert.equal(resMiss.headers.get('X-Sumi-Active-Node'), 'tuf');
      assert.equal(resMiss.headers.get('X-Sumi-Routing-Mode'), 'TUF');
      assert.equal(resMiss.headers.get('Content-Type'), 'image/webp');
      assert.deepEqual(new Uint8Array(await resMiss.arrayBuffer()), sampleWebp);
      assert.equal(upstreamCalls, beforeUpstream + 1);

      await Promise.all(bgPromises);

      const resHit = await handleRouterRequest(new Request(`https://api.thodong.com${path}`), env, ctx);
      assert.equal(resHit.status, 200);
      assert.equal(resHit.headers.get('X-Sumi-Edge-Cache'), 'HIT');
      assert.equal(resHit.headers.get('Content-Type'), 'image/webp');
      assert.deepEqual(new Uint8Array(await resHit.arrayBuffer()), sampleWebp);
      assert.equal(upstreamCalls, beforeUpstream + 1, `Cache HIT for ${path} must not call upstream fetch`);
    }

    const putsAfterHits = putCalls;
    const matchesBeforeSkips = matchCalls;

    // 2. Non-image 200 response must NOT be cached
    const jsonRes = await handleRouterRequest(new Request('https://api.thodong.com/api/bet/card/json'), env, ctx);
    assert.equal(jsonRes.status, 200);
    assert.equal(jsonRes.headers.get('X-Sumi-Edge-Cache'), null);
    await Promise.all(bgPromises);
    assert.equal(putCalls, putsAfterHits);

    // 3. Non-200 image response must NOT be cached
    const notFoundRes = await handleRouterRequest(new Request('https://api.thodong.com/api/bet/card/missing'), env, ctx);
    assert.equal(notFoundRes.status, 404);
    assert.equal(notFoundRes.headers.get('X-Sumi-Edge-Cache'), null);
    await Promise.all(bgPromises);
    assert.equal(putCalls, putsAfterHits);

    // 4. POST request on image route must bypass Edge Cache completely
    const matchesBeforePost = matchCalls;
    const postRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/bet/card/123.webp', { method: 'POST', body: '{}' }),
      env,
      ctx,
    );
    assert.equal(postRes.status, 200);
    assert.equal(matchCalls, matchesBeforePost);
    await Promise.all(bgPromises);
    assert.equal(putCalls, putsAfterHits);

    // 5. Unmatched route returning image/webp must bypass Edge Cache completely
    const matchesBeforeDaily = matchCalls;
    const otherRes = await handleRouterRequest(new Request('https://api.thodong.com/api/daily'), env, ctx);
    assert.equal(otherRes.status, 200);
    assert.equal(matchCalls, matchesBeforeDaily);
    assert.equal(putCalls, putsAfterHits);
    assert.ok(matchesBeforeSkips >= 8);
  } finally {
    await Promise.allSettled(bgPromises);
    __resetRoutingModeCacheForTest();
    globalThis.fetch = origFetch;
  }
});

test('Wave 1 Audit A-C1 & A-I2: Edge cache bypasses Cache-Control no-cache/no-store/private/max-age=0, preserves upstream Cache-Control, and excludes /view & /render-all', async () => {
  const origFetch = globalThis.fetch;
  __resetRoutingModeCacheForTest();
  const control = createInMemoryControlState();
  await control.setRoutingMode('TUF');

  const cacheStore = new Map();
  let matchCalls = 0;
  let putCalls = 0;
  const mockEdgeCache = {
    match: async (req) => {
      matchCalls += 1;
      const key = typeof req === 'string' ? req : req.url;
      const stored = cacheStore.get(key);
      return stored ? stored.clone() : undefined;
    },
    put: async (req, res) => {
      putCalls += 1;
      const key = typeof req === 'string' ? req : req.url;
      cacheStore.set(key, res.clone());
    },
  };
  const env = { CONTROL_STATE: control, __EDGE_CACHE: mockEdgeCache };
  const sampleWebp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x01, 0x02, 0x03, 0x04]);

  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/api/bet/card/uncacheable-nocache.webp')) {
      return new Response(sampleWebp, { status: 200, headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'no-cache' } });
    }
    if (u.includes('/api/bet/card/uncacheable-nostore.webp')) {
      return new Response(sampleWebp, { status: 200, headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'no-store' } });
    }
    if (u.includes('/api/bet/card/uncacheable-private.webp')) {
      return new Response(sampleWebp, { status: 200, headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'private, max-age=60' } });
    }
    if (u.includes('/api/bet/card/uncacheable-zero.webp')) {
      return new Response(sampleWebp, { status: 200, headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=0' } });
    }
    if (u.includes('/api/bet/card/custom-ttl.webp')) {
      return new Response(sampleWebp, { status: 200, headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=42' } });
    }
    if (u.includes('/api/vein/battle/v1/view')) {
      return new Response('<html>log</html>', { status: 200, headers: { 'Content-Type': 'text/html' } });
    }
    return new Response(sampleWebp, { status: 200, headers: { 'Content-Type': 'image/webp' } });
  };

  try {
    for (const [path, expectedCc] of [
      ['/api/bet/card/uncacheable-nocache.webp', 'no-cache'],
      ['/api/bet/card/uncacheable-nostore.webp', 'no-store'],
      ['/api/bet/card/uncacheable-private.webp', 'private, max-age=60'],
      ['/api/bet/card/uncacheable-zero.webp', 'public, max-age=0'],
    ]) {
      const res = await handleRouterRequest(new Request(`https://api.thodong.com${path}`), env);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('X-Sumi-Edge-Cache'), 'BYPASS');
      assert.equal(res.headers.get('Cache-Control'), expectedCc);
      assert.equal(putCalls, 0, `Must NOT put ${path} (${expectedCc}) into edgeCache`);
    }

    // Preserves explicit upstream public max-age instead of overwriting with 180
    const customRes = await handleRouterRequest(new Request('https://api.thodong.com/api/bet/card/custom-ttl.webp'), env);
    assert.equal(customRes.status, 200);
    assert.equal(customRes.headers.get('X-Sumi-Edge-Cache'), 'MISS');
    assert.equal(customRes.headers.get('Cache-Control'), 'public, max-age=42');
    assert.equal(putCalls, 1);

    // /view must NOT be treated as edge cacheable image route
    const matchesBeforeView = matchCalls;
    const viewRes = await handleRouterRequest(new Request('https://api.thodong.com/api/vein/battle/v1/view'), env);
    assert.equal(viewRes.status, 200);
    assert.equal(viewRes.headers.get('X-Sumi-Edge-Cache'), null);
    assert.equal(matchCalls, matchesBeforeView);
  } finally {
    __resetRoutingModeCacheForTest();
    globalThis.fetch = origFetch;
  }
});

test('Wave 1 Audit A-C2: POST /api/admin/invalidate-cache fails closed on partial-offline 401/403, returns 502 if all nodes fail, and purges only when authorized', async () => {
  const origFetch = globalThis.fetch;
  const deletedUrls = [];
  const mockEdgeCache = {
    match: async () => undefined,
    put: async () => {},
    delete: async (req) => {
      deletedUrls.push(typeof req === 'string' ? req : req.url);
      return true;
    },
  };
  const env = { ROUTER_ADMIN_SECRET: 'adm-secret', __EDGE_CACHE: mockEdgeCache };

  try {
    // Completely unauthenticated headerless POST -> 401 BEFORE any upstream fan-out
    let headerlessFetchCount = 0;
    globalThis.fetch = async () => {
      headerlessFetchCount += 1;
      return new Response('{"ok":true}', { status: 200 });
    };
    const rHeaderless401 = await handleRouterRequest(new Request('https://api.thodong.com/api/admin/invalidate-cache', {
      method: 'POST',
      body: JSON.stringify({ purgeUrls: ['https://api.thodong.com/api/bet/card/99.webp'] }),
    }), env);
    assert.equal(rHeaderless401.status, 401);
    assert.equal(headerlessFetchCount, 0);
    assert.equal(deletedUrls.length, 0);

    // Partial offline: tuf returns 401, legacy/render return 530/502 -> MUST fail 401 and NOT purge
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.startsWith('https://tuf.thodong.com')) return new Response('Unauthorized', { status: 401 });
      if (u.startsWith('https://legacy.thodong.com')) return new Response('Tunnel down', { status: 530 });
      return new Response('Bad Gateway', { status: 502 });
    };
    const rPartial401 = await handleRouterRequest(new Request('https://api.thodong.com/api/admin/invalidate-cache', {
      method: 'POST',
      headers: { 'x-api-key': 'bad-key' },
      body: JSON.stringify({ purgeUrls: ['https://api.thodong.com/api/bet/card/99.webp'] }),
    }), env);
    assert.equal(rPartial401.status, 401);
    const jPartial401 = await rPartial401.json();
    assert.equal(jPartial401.ok, false);
    assert.equal(jPartial401.error, 'UNAUTHORIZED');
    assert.equal(deletedUrls.length, 0);

    // All nodes unreachable (530/502) -> MUST return 502, NOT 200
    globalThis.fetch = async () => new Response('Down', { status: 530 });
    const rAllDown = await handleRouterRequest(new Request('https://api.thodong.com/api/admin/invalidate-cache', {
      method: 'POST',
      headers: { Authorization: 'Bearer adm-secret' },
      body: JSON.stringify({ purgeUrls: ['https://api.thodong.com/api/bet/card/99.webp'] }),
    }), env);
    assert.equal(rAllDown.status, 502);
    const jAllDown = await rAllDown.json();
    assert.equal(jAllDown.ok, false);
    assert.equal(deletedUrls.length, 0);

    // Authorized partial offline (tuf 200, legacy 530, render 200) -> 200 & purges valid URLs safely
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.startsWith('https://legacy.thodong.com')) return new Response('Down', { status: 530 });
      return new Response('{"ok":true}', { status: 200 });
    };
    const rOk = await handleRouterRequest(new Request('https://api.thodong.com/api/admin/invalidate-cache', {
      method: 'POST',
      headers: { Authorization: 'Bearer adm-secret', 'x-api-key': 'good-key' },
      body: JSON.stringify({ purgeUrls: ['https://api.thodong.com/api/bet/card/99.webp', 'not-a-valid-url'] }),
    }), env);
    assert.equal(rOk.status, 200);
    const jOk = await rOk.json();
    assert.equal(jOk.ok, true);
    assert.deepEqual(deletedUrls, ['https://api.thodong.com/api/bet/card/99.webp']);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Wave 1 Audit A-I2: Non-idempotent POST does not failover on 502/503/524, retries 530, and resolveCurrentRoutingMode survives DO/KV failure', async () => {
  const origFetch = globalThis.fetch;
  __resetRoutingModeCacheForTest();
  const control = createInMemoryControlState();
  await control.setRoutingMode('TUF');
  const env = { CONTROL_STATE: control, DEFAULT_MODE: 'LEGACY' };

  try {
    // POST 502 -> must NOT fail over to legacy
    const calledNodes502 = [];
    globalThis.fetch = async (url) => {
      calledNodes502.push(String(url));
      return new Response('Bad Gateway', { status: 502 });
    };
    const rPost502 = await handleRouterRequest(new Request('https://api.thodong.com/api/shop/buy', {
      method: 'POST',
      body: '{}',
    }), env);
    assert.equal(rPost502.status, 502);
    assert.equal(calledNodes502.length, 1);

    // POST 503 & 524 -> must NOT fail over
    for (const st of [503, 524]) {
      let calls = 0;
      globalThis.fetch = async () => {
        calls += 1;
        return new Response('Err', { status: st });
      };
      const rPost = await handleRouterRequest(new Request('https://api.thodong.com/api/shop/buy', {
        method: 'POST',
        body: '{}',
      }), env);
      assert.equal(rPost.status, st);
      assert.equal(calls, 1, `POST must not fail over on ${st}`);
    }

    // POST 530 (connection never reached origin) -> safe to fail over
    const calledNodes530 = [];
    globalThis.fetch = async (url) => {
      calledNodes530.push(String(url));
      if (String(url).startsWith('https://tuf.thodong.com')) return new Response('Tunnel down', { status: 530 });
      return new Response('{"ok":true}', { status: 200 });
    };
    const rPost530 = await handleRouterRequest(new Request('https://api.thodong.com/api/shop/buy', {
      method: 'POST',
      body: '{}',
    }), env);
    assert.equal(rPost530.status, 200);
    assert.equal(calledNodes530.length, 2);

    // DO & KV throwing -> falls back to cachedRoutingMode?.mode || env?.DEFAULT_MODE || 'HYBRID'
    __resetRoutingModeCacheForTest();
    const brokenControl = {
      getRoutingMode: async () => { throw new Error('DO down'); },
    };
    const brokenEnv = {
      DEFAULT_MODE: 'LEGACY',
      SUMI_ROUTER_KV: {
        get: async () => { throw new Error('KV down'); },
      },
    };
    const fallbackMode = await resolveCurrentRoutingMode(brokenEnv, brokenControl, { nowMs: 1000 });
    assert.equal(fallbackMode, 'LEGACY');
  } finally {
    __resetRoutingModeCacheForTest();
    globalThis.fetch = origFetch;
  }
});

test('Hotfix: BotGhost API rewrites ANY >=400 non-JSON upstream error (520/525/526/403/404/408/429) to clean BotGhost JSON while leaving image and /view routes untouched', async () => {
  const origFetch = globalThis.fetch;
  __resetRoutingModeCacheForTest();
  const control = createInMemoryControlState();
  await control.setRoutingMode('RENDER');
  const env = { CONTROL_STATE: control };

  try {
    for (const status of [403, 404, 408, 429, 500, 520, 525, 526]) {
      globalThis.fetch = async () => new Response(`<html>CF Error ${status}</html>`, {
        status,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Encoding': 'gzip',
          'Content-Length': '4321',
          'Transfer-Encoding': 'chunked',
        },
      });
      const res = await handleRouterRequest(
        new Request('https://api.thodong.com/api/info/ho_ly', { method: 'GET' }),
        env,
      );
      assert.equal(res.status, status);
      assert.equal(res.headers.get('content-type'), 'application/json');
      assert.equal(res.headers.get('cache-control'), 'no-store');
      assert.equal(res.headers.get('content-encoding'), null);
      assert.equal(res.headers.get('content-length'), null);
      assert.equal(res.headers.get('transfer-encoding'), null);
      const json = await res.json();
      assert.equal(json.ok, false);
      assert.equal(json.success, false);
      assert.ok(json.title && json.description && json.message && json.summary_text && json.f1_name);
    }

    // Image routes ending in .webp must NOT be rewritten to JSON on 404
    globalThis.fetch = async () => new Response('<html>Not Found</html>', {
      status: 404,
      headers: { 'Content-Type': 'text/html' },
    });
    const img404 = await handleRouterRequest(
      new Request('https://api.thodong.com/api/info/pet/unknown.webp', { method: 'GET' }),
      env,
    );
    assert.equal(img404.status, 404);
    assert.equal(img404.headers.get('content-type'), 'text/html');

    // /view battle log HTML page must NOT be rewritten to JSON on 404
    const view404 = await handleRouterRequest(
      new Request('https://api.thodong.com/api/vein/battle/expired123/view', { method: 'GET' }),
      env,
    );
    assert.equal(view404.status, 404);
    assert.equal(view404.headers.get('content-type'), 'text/html');
  } finally {
    __resetRoutingModeCacheForTest();
    globalThis.fetch = origFetch;
  }
});

test('Hotfix: POST /_router/db-failover requires Cloudflare Edge probe verification for reporter=tuf and reporter=legacy', async () => {
  const origFetch = globalThis.fetch;
  const control = createInMemoryControlState();
  const env = {
    CONTROL_STATE: control,
    ROUTER_ADMIN_SECRET: 'edge-probe-secret',
    SUPABASE_HEALTH_APIKEY: 'health-key',
  };

  let legacyEdgeHealthy = true;
  let probeHits = 0;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.startsWith('https://supa.thodong.com/')) {
      probeHits += 1;
      return legacyEdgeHealthy
        ? new Response('{"ok":true}', { status: 200 })
        : new Response('Tunnel down', { status: 530 });
    }
    return new Response('{"ok":true}', { status: 200 });
  };

  try {
    // TUF reports Legacy failed (even with probeOk: false in body) -> Edge probe confirms Legacy healthy -> REJECTED!
    const tufRejected = await handleRouterRequest(
      new Request('https://api.thodong.com/_router/db-failover', {
        method: 'POST',
        headers: { Authorization: 'Bearer edge-probe-secret' },
        body: JSON.stringify({ reporter: 'tuf', failedSource: 'legacy', probeOk: false }),
      }),
      env,
    );
    assert.equal(tufRejected.status, 200);
    const tufRejectedJson = await tufRejected.json();
    assert.equal(tufRejectedJson.applied, false);
    assert.equal(tufRejectedJson.reason, 'PRIMARY_PROBE_HEALTHY');
    assert.equal(tufRejectedJson.state.activeWriter, 'legacy');
    assert.equal(tufRejectedJson.state.writerEpoch, 1);
    assert.ok(probeHits >= 1, 'Edge probe must be invoked for reporter=tuf');

    // Legacy reporter also verified by Edge probe
    const beforeLegacyHits = probeHits;
    const legacyRejected = await handleRouterRequest(
      new Request('https://api.thodong.com/_router/db-failover', {
        method: 'POST',
        headers: { Authorization: 'Bearer edge-probe-secret' },
        body: JSON.stringify({ reporter: 'legacy', failedSource: 'legacy', probeOk: false }),
      }),
      env,
    );
    assert.equal(legacyRejected.status, 200);
    const legacyRejectedJson = await legacyRejected.json();
    assert.equal(legacyRejectedJson.applied, false);
    assert.equal(legacyRejectedJson.state.activeWriter, 'legacy');
    assert.ok(probeHits > beforeLegacyHits, 'Edge probe must be invoked for reporter=legacy');

    // Direct ControlStateEngine call with reporter='tuf' and omitted probeOk must also be rejected (defense-in-depth)
    const unverifiedTufDirect = await control.reportFailoverWithMeta({
      reporter: 'tuf',
      failedSource: 'legacy',
    });
    assert.equal(unverifiedTufDirect.applied, false);
    assert.equal(unverifiedTufDirect.reason, 'UNVERIFIED_FAILOVER_REJECTED');
    assert.equal(unverifiedTufDirect.state.activeWriter, 'legacy');

    // Once Edge probe confirms Legacy is actually down, TUF failover succeeds
    legacyEdgeHealthy = false;
    const tufAccepted = await handleRouterRequest(
      new Request('https://api.thodong.com/_router/db-failover', {
        method: 'POST',
        headers: { Authorization: 'Bearer edge-probe-secret' },
        body: JSON.stringify({ reporter: 'tuf', failedSource: 'legacy', probeOk: false }),
      }),
      env,
    );
    assert.equal(tufAccepted.status, 200);
    const tufAcceptedJson = await tufAccepted.json();
    assert.equal(tufAcceptedJson.applied, true);
    assert.equal(tufAcceptedJson.state.activeWriter, 'tuf');
    assert.equal(tufAcceptedJson.state.writerEpoch, 2);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Hotfix: /api/info/ is heavy home route, extended image routes require .webp/.png, and US Edge pre-warm caches up to 3 image URLs', async () => {
  const origFetch = globalThis.fetch;
  __resetRoutingModeCacheForTest();

  // 1. /api/info/ is in HEAVY_HOME_PREFIXES -> HYBRID routes to ['tuf', 'legacy', 'render']
  assert.deepEqual(resolveRouteChain('HYBRID', '/api/info/ho_ly'), ['tuf', 'legacy', 'render']);

  // 2. Extended isEdgeCacheableImageRoute matches ONLY .webp/.png and NEVER JSON endpoints
  assert.equal(isEdgeCacheableImageRoute('/api/wiki/item/weapon_1.webp'), true);
  assert.equal(isEdgeCacheableImageRoute('/api/wiki/item/weapon_1.png'), true);
  assert.equal(isEdgeCacheableImageRoute('/api/wiki/item/weapon_1'), false);
  assert.equal(isEdgeCacheableImageRoute('/api/wiki/pet/ho_ly.webp'), true);
  assert.equal(isEdgeCacheableImageRoute('/api/wiki/pet/ho_ly'), false);
  assert.equal(isEdgeCacheableImageRoute('/api/info/pet/cuu_vi_hong_ho.webp'), true);
  assert.equal(isEdgeCacheableImageRoute('/api/info/pet/cuu_vi_hong_ho.json'), false);
  assert.equal(isEdgeCacheableImageRoute('/api/info/pet/cuu_vi_hong_ho'), false);
  assert.equal(isEdgeCacheableImageRoute('/api/wiki/chart/elements.webp'), true);
  assert.equal(isEdgeCacheableImageRoute('/api/wiki/chart/elements'), false);
  assert.equal(isEdgeCacheableImageRoute('/api/shop/frame-preview/frame1.png'), true);
  assert.equal(isEdgeCacheableImageRoute('/api/shop/frame-preview/frame1'), false);

  // 3. US Edge Pre-Warm on 200 application/json /api/info/* warms up to 3 URLs into edgeCache and skips no-cache / DISABLE_EDGE_PREWARM
  const control = createInMemoryControlState();
  await control.setRoutingMode('TUF');
  const cacheStore = new Map();
  const mockEdgeCache = {
    match: async (req) => {
      const key = typeof req === 'string' ? req : req.url;
      const stored = cacheStore.get(key);
      return stored ? stored.clone() : undefined;
    },
    put: async (req, res) => {
      const key = typeof req === 'string' ? req : req.url;
      cacheStore.set(key, res.clone());
    },
  };
  const bgPromises = [];
  const ctx = { waitUntil: (p) => bgPromises.push(p) };
  const sampleWebp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x09, 0x08, 0x07, 0x06]);
  const fetchedUrls = [];

  globalThis.fetch = async (url) => {
    const u = String(url);
    fetchedUrls.push(u);
    if (u.includes('/api/info/cuu_vi_hong_ho')) {
      return new Response(
        JSON.stringify({
          success: true,
          image_url: 'https://api.thodong.com/api/info/pet/cuu_vi_hong_ho.webp?form=base&own=none&rc=1',
          forms: {
            base: { image_url: 'https://api.thodong.com/api/info/pet/cuu_vi_hong_ho.webp?form=base&own=none&rc=1' },
            evo: { image_url: 'https://api.thodong.com/api/info/pet/cuu_vi_hong_ho.webp?form=evo&own=none&rc=1' },
            hn: { image_url: 'https://api.thodong.com/api/info/pet/cuu_vi_hong_ho.webp?form=hn&rc=1' },
          },
          battle_image_url: 'https://api.thodong.com/api/vein/battle/extra4.webp',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } },
      );
    }
    if (u.includes('/api/battle/simulate')) {
      return new Response(
        JSON.stringify({
          success: true,
          battleId: 'b_prewarm_1',
          finalImageWebpUrl: 'https://api.thodong.com/api/battle/report/b_prewarm_1/4.webp?rc=2',
          reportImageUrl: 'https://api.thodong.com/api/battle/report/b_prewarm_1.png?rc=2',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } },
      );
    }
    if (u.includes('/api/info/nocache_pet')) {
      return new Response(
        JSON.stringify({
          success: true,
          image_url: 'https://api.thodong.com/api/info/pet/nocache_pet.webp?form=base&own=none&rc=1',
          forms: {
            base: { image_url: 'https://api.thodong.com/api/info/pet/nocache_pet.webp?form=base&own=none&rc=1' },
            evo: { image_url: 'https://api.thodong.com/api/info/pet/nocache_pet.webp?form=evo&own=none&rc=1' },
            hn: { image_url: 'https://api.thodong.com/api/info/pet/nocache_pet.webp?form=hn&rc=1' },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } },
      );
    }
    if (u.includes('form=hn')) {
      // Unverified unique image returns no-cache -> MUST NOT be stored in edgeCache
      return new Response(sampleWebp, {
        status: 200,
        headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'no-cache, max-age=0, must-revalidate' },
      });
    }
    return new Response(sampleWebp, {
      status: 200,
      headers: {
        'Content-Type': 'image/webp',
        'Cache-Control': 'public, max-age=1800',
        'Content-Encoding': 'gzip',
        'Transfer-Encoding': 'chunked',
      },
    });
  };

  try {
    const env = { CONTROL_STATE: control, __EDGE_CACHE: mockEdgeCache };
    const infoRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/info/cuu_vi_hong_ho', { method: 'GET' }),
      env,
      ctx,
    );
    assert.equal(infoRes.status, 200);
    const infoJson = await infoRes.json();
    assert.equal(infoJson.success, true);

    await Promise.all(bgPromises);
    // Max 3 distinct URLs fetched from active node 'tuf': base, battle_image_url, evo (hn was 4th candidate -> capped at 3)
    const warmFetches = fetchedUrls.filter((u) => !u.includes('/api/info/cuu_vi_hong_ho'));
    assert.equal(warmFetches.length, 3);
    assert.equal(cacheStore.size, 3);
    assert.equal(
      cacheStore.has('https://api.thodong.com/api/info/pet/cuu_vi_hong_ho.webp?form=base&own=none&rc=1'),
      true,
    );
    assert.equal(
      cacheStore.has('https://api.thodong.com/api/info/pet/cuu_vi_hong_ho.webp?form=evo&own=none&rc=1'),
      true,
    );

    // Subsequent GET to warmed image URL is an instant Edge Cache HIT with 0 upstream fetches and clean headers!
    const beforeHitFetches = fetchedUrls.length;
    const warmedHit = await handleRouterRequest(
      new Request('https://api.thodong.com/api/info/pet/cuu_vi_hong_ho.webp?form=evo&own=none&rc=1'),
      env,
      ctx,
    );
    assert.equal(warmedHit.status, 200);
    assert.equal(warmedHit.headers.get('X-Sumi-Edge-Cache'), 'HIT');
    assert.equal(warmedHit.headers.get('content-encoding'), null);
    assert.equal(warmedHit.headers.get('transfer-encoding'), null);
    assert.equal(warmedHit.headers.get('content-length'), String(sampleWebp.byteLength));
    assert.equal(fetchedUrls.length, beforeHitFetches);

    // Unverified form=hn within the 3-URL budget returns no-cache -> fetched but MUST NOT be cached
    cacheStore.clear();
    bgPromises.length = 0;
    fetchedUrls.length = 0;
    const ncRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/info/nocache_pet', { method: 'GET' }),
      env,
      ctx,
    );
    assert.equal(ncRes.status, 200);
    await Promise.all(bgPromises);
    assert.equal(fetchedUrls.some((u) => u.includes('form=hn')), true);
    assert.equal(cacheStore.has('https://api.thodong.com/api/info/pet/nocache_pet.webp?form=hn&rc=1'), false);
    assert.equal(cacheStore.size, 2);

    // POST /api/battle/simulate warms finalImageWebpUrl into edgeCache (even with DISABLE_EDGE_PREWARM='0')
    cacheStore.clear();
    bgPromises.length = 0;
    fetchedUrls.length = 0;
    const battleRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/battle/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ attackerId: '1', defenderId: '2' }),
      }),
      { CONTROL_STATE: control, __EDGE_CACHE: mockEdgeCache, DISABLE_EDGE_PREWARM: '0' },
      ctx,
    );
    assert.equal(battleRes.status, 200);
    await Promise.all(bgPromises);
    assert.equal(
      cacheStore.has('https://api.thodong.com/api/battle/report/b_prewarm_1/4.webp?rc=2'),
      true,
    );
    assert.equal(
      cacheStore.has('https://api.thodong.com/api/battle/report/b_prewarm_1.png?rc=2'),
      false,
      'Must not waste origin CPU warming unused .png reportImageUrl when finalImageWebpUrl is warmed',
    );

    // DISABLE_EDGE_PREWARM=1 disables background pre-warming completely
    cacheStore.clear();
    bgPromises.length = 0;
    fetchedUrls.length = 0;
    const disabledRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/info/cuu_vi_hong_ho', { method: 'GET' }),
      { CONTROL_STATE: control, __EDGE_CACHE: mockEdgeCache, DISABLE_EDGE_PREWARM: '1' },
      ctx,
    );
    assert.equal(disabledRes.status, 200);
    await Promise.all(bgPromises);
    assert.equal(fetchedUrls.length, 1);
    assert.equal(cacheStore.size, 0);
  } finally {
    await Promise.allSettled(bgPromises);
    __resetRoutingModeCacheForTest();
    globalThis.fetch = origFetch;
  }
});

test('Hotfix: /api/profile/ & /api/rank/ force no-store & CDN-Cache-Control: no-store even if upstream returned public max-age', async () => {
  const origFetch = globalThis.fetch;
  __resetRoutingModeCacheForTest();
  const control = createInMemoryControlState();
  await control.setRoutingMode('TUF');
  const env = { CONTROL_STATE: control };
  const sampleWebp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x01, 0x02, 0x03, 0x04]);

  globalThis.fetch = async () => new Response(sampleWebp, {
    status: 200,
    headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=30' },
  });

  try {
    for (const url of [
      'https://api.thodong.com/api/profile/941676836142874694.webp',
      'https://api.thodong.com/api/rank/941676836142874694.webp',
    ]) {
      const res = await handleRouterRequest(new Request(url), env);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('Cache-Control'), 'no-store, no-cache, must-revalidate, max-age=0');
      assert.equal(res.headers.get('CDN-Cache-Control'), 'no-store');
      assert.equal(res.headers.get('Pragma'), 'no-cache');
    }
  } finally {
    __resetRoutingModeCacheForTest();
    globalThis.fetch = origFetch;
  }
});

test('Ver 2.3 Track 5: /api/ai/ is heavy home route and receives 45,000 ms hop timeout on /api/ai/mention', async () => {
  const origFetch = globalThis.fetch;
  const origSetTimeout = globalThis.setTimeout;
  __resetRoutingModeCacheForTest();
  const control = createInMemoryControlState();
  await control.setRoutingMode('TUF');
  const env = { CONTROL_STATE: control };

  assert.deepEqual(resolveRouteChain('HYBRID', '/api/ai/mention'), ['tuf', 'legacy', 'render']);

  const recordedTimeouts = [];
  globalThis.setTimeout = (fn, ms, ...args) => {
    recordedTimeouts.push(ms);
    return origSetTimeout(fn, ms, ...args);
  };
  globalThis.fetch = async () => new Response(
    JSON.stringify({ success: true, reply: 'ok' }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );

  try {
    const res = await handleRouterRequest(
      new Request('https://api.thodong.com/api/ai/mention', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: '123', message: 'hi' }),
      }),
      env,
    );
    assert.equal(res.status, 200);
    assert.ok(
      recordedTimeouts.includes(45_000),
      `Expected /api/ai/mention hop timeout to be 45000ms, saw timeouts: ${JSON.stringify(recordedTimeouts)}`,
    );
  } finally {
    globalThis.setTimeout = origSetTimeout;
    __resetRoutingModeCacheForTest();
    globalThis.fetch = origFetch;
  }
});

test('Split-brain guard: LEGACY mode fails over 530 to tuf first and fences POST mutations from Render while activeWriter !== supa', async () => {
  const origFetch = globalThis.fetch;
  __resetRoutingModeCacheForTest();
  const control = createInMemoryControlState();
  await control.setRoutingMode('LEGACY');
  const env = { CONTROL_STATE: control };

  const upstreamUrls = [];
  let tufDown = false;
  globalThis.fetch = async (url) => {
    const u = String(url);
    upstreamUrls.push(u);
    if (u.startsWith('https://legacy.thodong.com')) {
      return new Response('Legacy tunnel down', { status: 530 });
    }
    if (u.startsWith('https://tuf.thodong.com')) {
      return tufDown
        ? new Response('TUF tunnel down', { status: 530 })
        : new Response(JSON.stringify({ success: true, node: 'tuf' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
    }
    return new Response(JSON.stringify({ success: true, node: 'render' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  try {
    // 1. LEGACY 530 fails over to tuf.thodong.com (not render)
    const r1 = await handleRouterRequest(
      new Request('https://api.thodong.com/api/explorer/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: '887916221239025695' }),
      }),
      env,
    );
    assert.equal(r1.status, 200);
    assert.equal(r1.headers.get('X-Sumi-Active-Node'), 'tuf');
    assert.deepEqual(upstreamUrls, [
      'https://legacy.thodong.com/api/explorer/claim',
      'https://tuf.thodong.com/api/explorer/claim',
    ]);

    // 2. Both legacy & tuf 530 on POST mutation while activeWriter === 'legacy' -> MUST fence render hop (return 503 BotGhost-safe JSON)
    tufDown = true;
    upstreamUrls.length = 0;
    const r2 = await handleRouterRequest(
      new Request('https://api.thodong.com/api/explorer/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: '887916221239025695' }),
      }),
      env,
    );
    assert.equal(r2.status, 503);
    assert.equal(upstreamUrls.some((u) => u.includes('onrender.com')), false);
    const j2 = await r2.json();
    assert.equal(j2.ok, false);
    assert.equal(j2.error, 'ACTIVE_WRITER_UNREACHABLE');
    assert.equal(typeof j2.title, 'string');
    assert.equal(typeof j2.description, 'string');

    // 3. GET read requests still allowed to fall back to render even when activeWriter === 'legacy'
    upstreamUrls.length = 0;
    const r3 = await handleRouterRequest(new Request('https://api.thodong.com/api/daily'), env);
    assert.equal(r3.status, 200);
    assert.equal(r3.headers.get('X-Sumi-Active-Node'), 'render');

    // 4. When activeWriter === 'supa', POST mutation fallback to render IS allowed
    await control.setMode({ mode: 'SUPA' });
    upstreamUrls.length = 0;
    const r4 = await handleRouterRequest(
      new Request('https://api.thodong.com/api/explorer/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: '887916221239025695' }),
      }),
      env,
    );
    assert.equal(r4.status, 200);
    assert.equal(r4.headers.get('X-Sumi-Active-Node'), 'render');
  } finally {
    __resetRoutingModeCacheForTest();
    globalThis.fetch = origFetch;
  }
});

function createSepayDoSqliteCtx() {
  const db = new DatabaseSync(':memory:');
  let alarmMs = null;
  const waitUntilPromises = [];
  let blockConcurrencyCalls = 0;

  const sql = {
    exec(query, ...params) {
      const stmt = db.prepare(query);
      const trimmed = String(query).trim();
      const returnsRows = /^(?:SELECT|PRAGMA|WITH|EXPLAIN)\b/i.test(trimmed) || /\bRETURNING\b/i.test(trimmed);
      if (returnsRows) {
        const rows = stmt.all(...params).map((r) => ({ ...r }));
        return {
          toArray: () => rows,
          one: () => {
            if (rows.length !== 1) throw new Error(`Expected 1 row, got ${rows.length}`);
            return rows[0];
          },
          [Symbol.iterator]: () => rows[Symbol.iterator](),
        };
      }
      stmt.run(...params);
      return {
        toArray: () => [],
        one: () => {
          throw new Error('Query returned no rows');
        },
        [Symbol.iterator]: () => [][Symbol.iterator](),
      };
    },
  };

  const storage = {
    sql,
    transactionSync(fn) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = fn();
        db.exec('COMMIT');
        return result;
      } catch (err) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // ignore rollback error
        }
        throw err;
      }
    },
    async setAlarm(tsMs) {
      alarmMs = tsMs;
    },
    async getAlarm() {
      return alarmMs;
    },
    async deleteAlarm() {
      alarmMs = null;
    },
  };

  const ctx = {
    storage,
    blockConcurrencyWhile(fn) {
      blockConcurrencyCalls += 1;
      return Promise.resolve().then(() => fn());
    },
    waitUntil(promise) {
      waitUntilPromises.push(promise);
    },
  };

  return {
    db,
    ctx,
    storage,
    waitUntilPromises,
    getAlarm: () => alarmMs,
    getBlockConcurrencyCalls: () => blockConcurrencyCalls,
    async flushWaitUntil() {
      while (waitUntilPromises.length > 0) {
        const pending = waitUntilPromises.splice(0, waitUntilPromises.length);
        await Promise.allSettled(pending);
      }
    },
  };
}

function signSepayWebhookHmac(rawBytes, timestampSec, secret) {
  const buf = Buffer.from(rawBytes);
  const hex = crypto
    .createHmac('sha256', secret)
    .update(`${timestampSec}.`)
    .update(buf)
    .digest('hex');
  return `sha256=${hex}`;
}

test('CF-2: /api/sepay/* routes natively to SumiSepayQrDO on Cloudflare Edge with fail-closed auth, pure webhook errors, zero upstream hops, and alarm lifecycle', async () => {
  const TEST_BACKEND_KEY = 'sumi_cf2_backend_api_key_secret';
  const TEST_ADMIN_SECRET = 'sumi_cf2_router_admin_secret';
  const TEST_WEBHOOK_SECRET = 'whsec_cf2_router_e2e_secret';
  const TEST_ACCOUNT = '0987659943';
  const TEST_BOTGHOST_URL = 'https://api.botghost.com/webhook/1026096141273661450/sepay_sync';
  const TEST_BOTGHOST_KEY = 'bg_cf2_trigger_key_secret';

  // 1. Static checks: wrangler.toml, worker.js, server.js gate, and zero node:* / cloudflare:workers leaks
  const wranglerToml = fs.readFileSync(path.resolve('cloudflare/sumi-api-router/wrangler.toml'), 'utf8');
  assert.match(wranglerToml, /name\s*=\s*"SUMI_SEPAY_QR_DO"/);
  assert.match(wranglerToml, /class_name\s*=\s*"SumiSepayQrDO"/);
  assert.match(wranglerToml, /tag\s*=\s*"v3"/);
  assert.match(wranglerToml, /new_sqlite_classes\s*=\s*\["SumiSepayQrDO"\]/);
  assert.match(wranglerToml, /\[observability\.traces\]\s*[\r\n]+\s*enabled\s*=\s*true/);

  const workerSrc = fs.readFileSync(path.resolve('cloudflare/sumi-api-router/worker.js'), 'utf8');
  assert.match(workerSrc, /export\s+class\s+SumiSepayQrDO\s+extends\s+DurableObject/);
  assert.match(workerSrc, /from\s+'\.\/sepayQrDO\.js'/);

  for (const cfFile of ['sepayQrDO.js', 'routerCore.js', 'sepayQrEdgeEngine.js', 'sepayQrEdgePayloads.js']) {
    const src = fs.readFileSync(path.resolve('cloudflare/sumi-api-router', cfFile), 'utf8');
    assert.equal(/from\s+['"]node:/.test(src), false, `${cfFile} must not import node:*`);
    assert.equal(/from\s+['"]cloudflare:workers['"]/.test(src), false, `${cfFile} must not import cloudflare:workers`);
  }
  assert.equal(/from\s+['"]node:/.test(workerSrc), false, 'worker.js must not import node:*');

  const serverSrc = fs.readFileSync(path.resolve('src/server.js'), 'utf8');
  assert.match(
    serverSrc,
    /SEPAY_ENABLE_LOCAL_LOOPS[\s\S]{0,120}startSePayQrBackgroundLoops\(\)/,
    'src/server.js must gate startSePayQrBackgroundLoops() behind SEPAY_ENABLE_LOCAL_LOOPS === 1',
  );

  // 2. Path classification & route chain across ALL routing modes
  assert.equal(SEPAY_DO_SINGLETON_NAME, 'sumi-sepay-v1');
  assert.equal(SEPAY_MAX_WEBHOOK_BYTES, 256 * 1024);
  assert.equal(isSepayPath('/api/sepay'), true);
  assert.equal(isSepayPath('/api/sepay/webhook'), true);
  assert.equal(isSepayPath('/api/sepay/orders'), true);
  assert.equal(isSepayPath('/api/sepay-other'), false);
  assert.equal(isSepayWebhookPath('/api/sepay/webhook'), true);
  assert.equal(isSepayWebhookPath('/api/sepay/webhook/extra'), true);
  assert.equal(isSepayWebhookPath('/api/sepay/orders'), false);
  assert.equal(isHeavyHomeRoute('/api/sepay/orders'), false);

  assert.equal(isBotGhostRouterApiPath('/api/sepay/webhook'), false);
  assert.equal(isBotGhostRouterApiPath('/api/sepay/webhook/test'), false);
  assert.equal(isBotGhostRouterApiPath('/api/sepay/orders'), true);
  assert.equal(isBotGhostRouterApiPath('/api/sepay/discord-jobs/claim'), true);

  const allModes = ['HYBRID', 'GAMING_MODE', 'LEGACY_ONLY', 'LEGACY', 'TUF', 'AUTO', 'RENDER', 'RENDER_ONLY'];
  for (const mode of allModes) {
    for (const sepayPath of ['/api/sepay/webhook', '/api/sepay/orders']) {
      assert.deepEqual(
        resolveRouteChain(mode, sepayPath),
        ['cloudflare-do'],
        `Mode ${mode} must route ${sepayPath} strictly to ['cloudflare-do']`,
      );
    }
  }

  // 3. Set up real node:sqlite-backed SumiSepayQrDO + DO namespace binding + BotGhost fetch capture
  let fakeNowMs = Date.UTC(2026, 11, 16, 15, 0, 0);
  const botghostCalls = [];
  let botghostNextStatus = 200;
  const doSqlite = createSepayDoSqliteCtx();
  const doEnv = {
    SEPAY_BANK_CODE: 'MBBank',
    SEPAY_ACCOUNT_NUMBER: TEST_ACCOUNT,
    SEPAY_ACCOUNT_NAME: 'Lê Văn Kiệt',
    SEPAY_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
    SEPAY_WEBHOOK_AUTH_MODE: 'hmac',
    SEPAY_QR_TTL_MINUTES: '30',
    SEPAY_BOTGHOST_WEBHOOK_URL: TEST_BOTGHOST_URL,
    SEPAY_BOTGHOST_WEBHOOK_KEY: TEST_BOTGHOST_KEY,
    SEPAY_MODE: 'sandbox',
  };
  const doInstance = new SumiSepayQrDO(doSqlite.ctx, doEnv, {
    nowFn: () => fakeNowMs,
    fetchImpl: async (url, init) => {
      botghostCalls.push({
        url: String(url),
        method: init?.method,
        headers: init?.headers || {},
        body: init?.body ? JSON.parse(String(init.body)) : null,
      });
      return new Response(JSON.stringify({ ok: botghostNextStatus < 400 }), {
        status: botghostNextStatus,
        headers: { 'Content-Type': 'application/json' },
      });
    },
    logger: { log() {}, info() {}, warn() {}, error() {} },
  });
  // Allow blockConcurrencyWhile schema initialization microtask to settle
  await Promise.resolve();
  assert.equal(doSqlite.getBlockConcurrencyCalls(), 1, 'DO constructor must initialize schema inside blockConcurrencyWhile');

  const idFromNameCalls = [];
  const doNamespace = {
    idFromName(name) {
      idFromNameCalls.push(name);
      return { name };
    },
    get(_id) {
      return doInstance;
    },
  };

  const origFetch = globalThis.fetch;
  __resetRoutingModeCacheForTest();
  const control = createInMemoryControlState();
  const upstreamFetchCalls = [];
  globalThis.fetch = async (url, _init) => {
    upstreamFetchCalls.push(String(url));
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };

  try {
    // Even in RENDER_ONLY mode, /api/sepay/* MUST NEVER hit upstream home or Render nodes
    await control.setRoutingMode('RENDER_ONLY');
    const routerEnv = {
      CONTROL_STATE: control,
      BACKEND_API_KEY: TEST_BACKEND_KEY,
      ROUTER_ADMIN_SECRET: TEST_ADMIN_SECRET,
      SUMI_SEPAY_QR_DO: doNamespace,
    };

    // 4. Fail-closed auth checks on internal /api/sepay/* endpoints
    const missingKeyRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/sepay/orders?bg=1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ so_tien: '50k', channel_id: '111111111111111111' }),
      }),
      routerEnv,
    );
    assert.equal(missingKeyRes.status, 401, 'Missing x-api-key must return 401 even with ?bg=1');
    assert.equal(missingKeyRes.headers.get('Cache-Control'), 'no-store');

    const wrongKeyRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/sepay/orders?bg=1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': 'wrong_key' },
        body: JSON.stringify({ so_tien: '50k', channel_id: '111111111111111111' }),
      }),
      routerEnv,
    );
    assert.equal(wrongKeyRes.status, 401, 'Wrong x-api-key must return 401 even with ?bg=1');

    const unsetEnvKeyRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/sepay/orders?bg=1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_BACKEND_KEY },
        body: JSON.stringify({ so_tien: '50k', channel_id: '111111111111111111' }),
      }),
      { ...routerEnv, BACKEND_API_KEY: '' },
    );
    assert.equal(unsetEnvKeyRes.status, 401, 'Unset BACKEND_API_KEY must fail-closed with 401');

    // Bearer admin secret must NOT unlock POST /api/sepay/orders
    const bearerOrdersRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/sepay/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TEST_ADMIN_SECRET}` },
        body: JSON.stringify({ so_tien: '50k', channel_id: '111111111111111111' }),
      }),
      routerEnv,
    );
    assert.equal(bearerOrdersRes.status, 401);

    // GET /api/sepay/health rejects unauth, accepts either x-api-key OR Bearer ROUTER_ADMIN_SECRET
    const healthUnauth = await handleRouterRequest(new Request('https://api.thodong.com/api/sepay/health'), routerEnv);
    assert.equal(healthUnauth.status, 401);

    const healthBearer = await handleRouterRequest(
      new Request('https://api.thodong.com/api/sepay/health', {
        headers: { Authorization: `Bearer ${TEST_ADMIN_SECRET}` },
      }),
      routerEnv,
    );
    assert.equal(healthBearer.status, 200);
    assert.equal(healthBearer.headers.get('X-Sumi-Active-Node'), 'cloudflare-do');
    assert.equal(healthBearer.headers.get('Cache-Control'), 'no-store');
    const healthBearerJson = await healthBearer.json();
    assert.equal(healthBearerJson.ok, true);
    assert.equal(healthBearerJson.runtime, 'cloudflare-do');
    assert.equal(healthBearerJson.pendingOrders, 0);

    // 5. Webhook security & pure { success: false } contract
    const assertPureWebhookFalse = async (res, expectedStatus) => {
      assert.equal(res.status, expectedStatus);
      assert.equal(res.headers.get('Cache-Control'), 'no-store');
      assert.match(String(res.headers.get('Content-Type') || ''), /application\/json/i);
      const body = await res.json();
      assert.deepEqual(body, { success: false });
      assert.deepEqual(Object.keys(body), ['success']);
    };

    // 5a. GET /api/sepay/webhook -> 405 { success: false } + Allow: POST
    const getWhRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/sepay/webhook', { method: 'GET' }),
      routerEnv,
    );
    assert.equal(getWhRes.headers.get('Allow'), 'POST');
    await assertPureWebhookFalse(getWhRes, 405);

    // 5b. Content-Length > 256KB -> 413 { success: false }
    const clBigRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/sepay/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': String(SEPAY_MAX_WEBHOOK_BYTES + 1) },
        body: '{}',
      }),
      routerEnv,
    );
    await assertPureWebhookFalse(clBigRes, 413);

    // 5c. Raw payload > 256KB -> 413 { success: false }
    const rawBigPayload = 'x'.repeat(SEPAY_MAX_WEBHOOK_BYTES + 16);
    const rawBigRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/sepay/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: rawBigPayload,
      }),
      routerEnv,
    );
    await assertPureWebhookFalse(rawBigRes, 413);

    // 5d. Missing DO binding -> 503 pure { success: false } on webhook & BotGhost-safe 503 on /api/sepay/orders
    const noDoEnv = { CONTROL_STATE: control, BACKEND_API_KEY: TEST_BACKEND_KEY };
    const noDoWhRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/sepay/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      }),
      noDoEnv,
    );
    await assertPureWebhookFalse(noDoWhRes, 503);

    const noDoOrdRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/sepay/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_BACKEND_KEY },
        body: JSON.stringify({ so_tien: '50k', channel_id: '111111111111111111' }),
      }),
      noDoEnv,
    );
    assert.equal(noDoOrdRes.status, 503);
    assert.equal(noDoOrdRes.headers.get('Cache-Control'), 'no-store');
    const noDoOrdJson = await noDoOrdRes.json();
    assert.equal(noDoOrdJson.ok, false);
    assert.equal(noDoOrdJson.error, 'SEPAY_DO_UNAVAILABLE');
    assert.equal(typeof noDoOrdJson.title, 'string');

    // 5e. Non-JSON & thrown DO errors -> pure { success: false } on webhook, BotGhost-safe JSON on orders
    const badDoEnv = {
      ...noDoEnv,
      SEPAY_QR_DO: {
        async fetch() {
          return new Response('<html>DO Crash</html>', { status: 502, headers: { 'Content-Type': 'text/html' } });
        },
      },
    };
    const badDoRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/sepay/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      }),
      badDoEnv,
    );
    await assertPureWebhookFalse(badDoRes, 502);

    const badDoOrdRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/sepay/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_BACKEND_KEY },
        body: JSON.stringify({ so_tien: '50k' }),
      }),
      badDoEnv,
    );
    assert.equal(badDoOrdRes.status, 502);
    const badDoOrdJson = await badDoOrdRes.json();
    assert.equal(badDoOrdJson.ok, false);
    assert.equal(badDoOrdJson.error, 'SEPAY_DO_UNAVAILABLE');
    assert.equal(typeof badDoOrdJson.title, 'string');

    const throwingDoEnv = {
      ...noDoEnv,
      SEPAY_QR_DO: {
        async fetch() {
          throw new Error('DO_ISOLATE_RESET');
        },
      },
    };
    const throwWhRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/sepay/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      }),
      throwingDoEnv,
    );
    await assertPureWebhookFalse(throwWhRes, 503);

    const throwOrdRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/sepay/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_BACKEND_KEY },
        body: JSON.stringify({ so_tien: '50k' }),
      }),
      throwingDoEnv,
    );
    assert.equal(throwOrdRes.status, 503);
    assert.equal((await throwOrdRes.json()).error, 'SEPAY_DO_UNAVAILABLE');

    // 5f. Invalid HMAC -> 401, signed malformed JSON -> 400, extra webhook subpath -> 404 (all pure { success: false })
    const badHmacRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/sepay/webhook', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-SePay-Timestamp': String(Math.floor(fakeNowMs / 1000)),
          'X-SePay-Signature': 'sha256=' + '0'.repeat(64),
        },
        body: JSON.stringify({ id: 9001, transferType: 'in', transferAmount: 50000 }),
      }),
      routerEnv,
    );
    await assertPureWebhookFalse(badHmacRes, 401);

    const badJsonBytes = new TextEncoder().encode('{not-valid-json');
    const badJsonTs = Math.floor(fakeNowMs / 1000);
    const badJsonWhRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/sepay/webhook', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-SePay-Timestamp': String(badJsonTs),
          'X-SePay-Signature': signSepayWebhookHmac(badJsonBytes, badJsonTs, TEST_WEBHOOK_SECRET),
        },
        body: badJsonBytes,
      }),
      routerEnv,
    );
    await assertPureWebhookFalse(badJsonWhRes, 400);

    const extraPathWhRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/sepay/webhook/extra', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      }),
      routerEnv,
    );
    await assertPureWebhookFalse(extraPathWhRes, 404);

    // 5g. Internal router error on /api/sepay/webhook -> 500 pure { success: false }
    const intErrRes = buildInternalRouterErrorResponse(
      new Request('https://api.thodong.com/api/sepay/webhook', { method: 'POST' }),
      new Error('boom'),
    );
    await assertPureWebhookFalse(intErrRes, 500);

    // 5h. Oversized internal body (> 128KB) -> 413
    const bigInternalRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/sepay/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_BACKEND_KEY },
        body: JSON.stringify({ so_tien: '50k', note: 'a'.repeat(130 * 1024) }),
      }),
      routerEnv,
    );
    assert.equal(bigInternalRes.status, 413);
    const bigInternalJson = await bigInternalRes.json();
    assert.equal(bigInternalJson.ok, false);
    assert.equal(bigInternalJson.error, 'PAYLOAD_TOO_LARGE');

    // 6. Full HTTP end-to-end roundtrip through handleRouterRequest -> real node:sqlite SumiSepayQrDO
    // 6a. Validation error: ?bg=1 returns 200 { ok: false }, non-bg returns 400 { ok: false }
    const badBgRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/sepay/orders?bg=1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_BACKEND_KEY },
        body: JSON.stringify({ so_tien: 'invalid_amt', channel_id: '111111111111111111' }),
      }),
      routerEnv,
    );
    assert.equal(badBgRes.status, 200);
    assert.equal((await badBgRes.json()).ok, false);

    const badRawRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/sepay/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_BACKEND_KEY },
        body: JSON.stringify({ so_tien: 'invalid_amt', channel_id: '111111111111111111' }),
      }),
      routerEnv,
    );
    assert.equal(badRawRes.status, 400);
    assert.equal((await badRawRes.json()).ok, false);

    // 6b. POST /api/sepay/orders?bg=1 (shorthand 50k)
    const createRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/sepay/orders?bg=1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_BACKEND_KEY },
        body: JSON.stringify({
          so_tien: '50k',
          channel_id: '111111111111111111',
          guild_id: '1026096141273661450',
          staff_id: '757091869183311872',
          staff_name: 'Fuyumi',
          note: 'Đơn test CF Edge',
        }),
      }),
      routerEnv,
    );
    assert.equal(createRes.status, 200);
    assert.equal(createRes.headers.get('X-Sumi-Active-Node'), 'cloudflare-do');
    assert.equal(createRes.headers.get('Cache-Control'), 'no-store');
    const created = await createRes.json();
    assert.equal(created.ok, true);
    assert.equal(created.amount, 50_000);
    assert.equal(created.account_last4, '****9943');
    assert.match(created.order_code, /^SDCK[0-9]{16}$/);
    assert.ok(created.qr_url.includes('https://vietqr.app/img'));
    const orderCode = created.order_code;

    // 6c. PATCH /api/sepay/orders/:code/message?bg=1
    const bindRes = await handleRouterRequest(
      new Request(`https://api.thodong.com/api/sepay/orders/${orderCode}/message?bg=1`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_BACKEND_KEY },
        body: JSON.stringify({
          channel_id: '111111111111111111',
          message_id: '222222222222222222',
        }),
      }),
      routerEnv,
    );
    assert.equal(bindRes.status, 200);
    const bound = await bindRes.json();
    assert.equal(bound.ok, true);
    assert.equal(bound.success, true);
    assert.equal(bound.message_id, '222222222222222222');

    // 6d. Exact raw-byte HMAC-SHA256 signed POST /api/sepay/webhook (50_000)
    const webhookRawStr = JSON.stringify({
      id: 99001,
      gateway: 'MBBank',
      transactionDate: '2026-12-16 22:05:00',
      accountNumber: TEST_ACCOUNT,
      code: orderCode,
      content: `Chuyển khoản ✨ ${orderCode}`,
      transferType: 'in',
      transferAmount: 50_000,
      referenceCode: 'FT261216CF2',
    });
    const webhookRawBytes = new TextEncoder().encode(webhookRawStr);
    const tsSec = Math.floor(fakeNowMs / 1000);
    const sig = signSepayWebhookHmac(webhookRawBytes, tsSec, TEST_WEBHOOK_SECRET);

    const whRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/sepay/webhook', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-SePay-Timestamp': String(tsSec),
          'X-SePay-Signature': sig,
        },
        body: webhookRawBytes,
      }),
      routerEnv,
    );
    assert.equal(whRes.status, 200);
    assert.equal(whRes.headers.get('X-Sumi-Active-Node'), 'cloudflare-do');
    assert.equal(whRes.headers.get('Cache-Control'), 'no-store');
    const whBody = await whRes.json();
    assert.deepEqual(whBody, { success: true });
    assert.deepEqual(Object.keys(whBody), ['success']);
    assert.ok(doSqlite.waitUntilPromises.length >= 1, 'Webhook trigger must be scheduled via ctx.waitUntil');
    await doSqlite.flushWaitUntil();

    assert.equal(botghostCalls.length, 1);
    assert.equal(botghostCalls[0].url, TEST_BOTGHOST_URL);
    assert.equal(botghostCalls[0].headers.Authorization, TEST_BOTGHOST_KEY);
    assert.ok(Array.isArray(botghostCalls[0].body?.variables));
    assert.equal(
      botghostCalls[0].body.variables.find((v) => v.name === 'order_code')?.value,
      orderCode,
    );
    assert.equal(
      botghostCalls[0].body.variables.find((v) => v.name === 'event_type')?.value,
      'paid',
    );

    // 6e. POST /api/sepay/discord-jobs/claim?bg=1
    const claimRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/sepay/discord-jobs/claim?bg=1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_BACKEND_KEY },
        body: '{}',
      }),
      routerEnv,
    );
    assert.equal(claimRes.status, 200);
    const claimed = await claimRes.json();
    assert.equal(claimed.ok, true);
    assert.equal(claimed.has_job, 'true');
    assert.equal(claimed.has_edit, 'true');
    assert.equal(claimed.has_channel_notice, 'true');
    assert.equal(claimed.has_accounting_log, 'true');
    assert.equal(claimed.edit_payload_json.includes('vietqr.app'), false, 'Paid edit payload must omit VietQR URL');
    assert.equal(claimed.edit_payload_json.includes(TEST_ACCOUNT), false, 'Paid edit payload must never leak full account');
    assert.equal(JSON.parse(claimed.edit_payload_json).flags, 32768);
    assert.equal(JSON.parse(claimed.channel_notice_payload_json).flags, 32768);
    assert.equal(JSON.parse(claimed.accounting_payload_json).flags, 32768);

    // 6f. POST /api/sepay/discord-jobs/:jobId/ack?bg=1
    const ackRes = await handleRouterRequest(
      new Request(`https://api.thodong.com/api/sepay/discord-jobs/${encodeURIComponent(claimed.job_id)}/ack?bg=1`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_BACKEND_KEY },
        body: JSON.stringify({ ok: 'true' }),
      }),
      routerEnv,
    );
    assert.equal(ackRes.status, 200);
    const acked = await ackRes.json();
    assert.equal(acked.ok, true);
    assert.equal(acked.status, 'done');

    // 6g. GET /api/sepay/orders/:code -> status 'paid', zero full account leak
    const statusRes = await handleRouterRequest(
      new Request(`https://api.thodong.com/api/sepay/orders/${orderCode}`, {
        method: 'GET',
        headers: { 'x-api-key': TEST_BACKEND_KEY },
      }),
      routerEnv,
    );
    assert.equal(statusRes.status, 200);
    const statusJson = await statusRes.json();
    assert.equal(statusJson.ok, true);
    assert.equal(statusJson.status, 'paid');
    assert.equal(statusJson.amount_due, 0);
    assert.equal(JSON.stringify(statusJson).includes(TEST_ACCOUNT), false);

    // 6h. GET /api/sepay/health via x-api-key
    const healthRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/sepay/health', {
        method: 'GET',
        headers: { 'x-api-key': TEST_BACKEND_KEY },
      }),
      routerEnv,
    );
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.runtime, 'cloudflare-do');
    assert.equal(healthJson.pendingOrders, 0);
    assert.equal(healthJson.pendingOutbox, 0);
    assert.equal(healthJson.mode, 'sandbox');

    // 7. DO alarm() test: create + bind a second order, advance clock > 30m, BotGhost returns 500 -> alarm resolves cleanly
    const create2Res = await handleRouterRequest(
      new Request('https://api.thodong.com/api/sepay/orders?bg=1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_BACKEND_KEY },
        body: JSON.stringify({
          so_tien: '25k',
          channel_id: '111111111111111111',
          staff_id: '757091869183311872',
        }),
      }),
      routerEnv,
    );
    const order2 = await create2Res.json();
    assert.equal(order2.ok, true);

    const bind2Res = await handleRouterRequest(
      new Request(`https://api.thodong.com/api/sepay/orders/${order2.order_code}/message?bg=1`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_BACKEND_KEY },
        body: JSON.stringify({
          channel_id: '111111111111111111',
          message_id: '333333333333333333',
        }),
      }),
      routerEnv,
    );
    assert.equal((await bind2Res.json()).ok, true);

    fakeNowMs += 31 * 60 * 1000;
    botghostNextStatus = 500;
    const prevTriggerCount = botghostCalls.length;
    const alarmResult = await doInstance.alarm();
    assert.equal(alarmResult.expiredCount, 1);
    assert.equal(botghostCalls.length, prevTriggerCount + 1, 'alarm() must attempt BotGhost trigger for expired order');
    assert.equal(
      botghostCalls[botghostCalls.length - 1].body.variables.find((v) => v.name === 'event_type')?.value,
      'expired',
    );

    const status2Res = await handleRouterRequest(
      new Request(`https://api.thodong.com/api/sepay/orders/${order2.order_code}`, {
        method: 'GET',
        headers: { 'x-api-key': TEST_BACKEND_KEY },
      }),
      routerEnv,
    );
    const status2Json = await status2Res.json();
    assert.equal(status2Json.status, 'expired');

    // Verify ZERO upstream proxy fetches ever occurred and DO singleton name was always used
    assert.equal(upstreamFetchCalls.length, 0, 'Must NEVER proxy /api/sepay/* to tuf/legacy/render');
    assert.ok(idFromNameCalls.length > 0 && idFromNameCalls.every((n) => n === SEPAY_DO_SINGLETON_NAME));
  } finally {
    __resetRoutingModeCacheForTest();
    globalThis.fetch = origFetch;
  }
});

test('Final Fix Wave (Item 1, 5C, 5D, 5E): streaming body caps, early webhook/* 404, Apikey pass-through, webhook-before-bind race, malformed JSON ?bg=1, percent-encoded jobId, and trigger concurrency cap', async () => {
  const TEST_BACKEND_KEY = 'sumi_ffw_backend_api_key_secret';
  const TEST_WEBHOOK_SECRET = 'whsec_ffw_hmac_secret';
  const TEST_WEBHOOK_API_KEY = 'sepay_ffw_apikey_secret_12345';
  const TEST_ACCOUNT = '0987659943';
  const TEST_BOTGHOST_URL = 'https://api.botghost.com/webhook/1026096141273661450/sepay_sync';
  const TEST_BOTGHOST_KEY = 'bg_ffw_trigger_key_secret';

  // Shared constants & parseContentLengthExceeds contract
  assert.equal(SEPAY_MAX_WEBHOOK_BYTES, DO_MAX_WEBHOOK_BYTES);
  assert.equal(SEPAY_MAX_INTERNAL_BODY_BYTES, DO_MAX_INTERNAL_BODY_BYTES);
  assert.equal(parseContentLengthExceeds(String(SEPAY_MAX_WEBHOOK_BYTES), SEPAY_MAX_WEBHOOK_BYTES), false);
  assert.equal(parseContentLengthExceeds(String(SEPAY_MAX_WEBHOOK_BYTES + 1), SEPAY_MAX_WEBHOOK_BYTES), true);
  assert.equal(parseContentLengthExceeds(null, SEPAY_MAX_WEBHOOK_BYTES), false);
  assert.equal(parseContentLengthExceeds('not-a-number', SEPAY_MAX_WEBHOOK_BYTES), false);

  const makeTrackedChunkStream = (chunkCount, chunkBytes) => {
    let pulledChunks = 0;
    let cancelled = false;
    const chunkPayload = new Uint8Array(chunkBytes);
    chunkPayload.fill(0x61); // 'a'
    const stream = new ReadableStream(
      {
        pull(controller) {
          if (pulledChunks >= chunkCount) {
            controller.close();
            return;
          }
          pulledChunks += 1;
          controller.enqueue(chunkPayload.slice());
        },
        cancel() {
          cancelled = true;
        },
      },
      new CountQueuingStrategy({ highWaterMark: 0 }),
    );
    return {
      stream,
      getPulledChunks: () => pulledChunks,
      isCancelled: () => cancelled,
    };
  };

  let fakeNowMs = Date.UTC(2026, 11, 16, 15, 0, 0);
  const botghostCalls = [];
  const doSqlite = createSepayDoSqliteCtx();
  const doInstance = new SumiSepayQrDO(
    doSqlite.ctx,
    {
      SEPAY_BANK_CODE: 'MBBank',
      SEPAY_ACCOUNT_NUMBER: TEST_ACCOUNT,
      SEPAY_ACCOUNT_NAME: 'Lê Văn Kiệt',
      SEPAY_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
      SEPAY_WEBHOOK_AUTH_MODE: 'hmac',
      SEPAY_QR_TTL_MINUTES: '30',
      SEPAY_BOTGHOST_WEBHOOK_URL: TEST_BOTGHOST_URL,
      SEPAY_BOTGHOST_WEBHOOK_KEY: TEST_BOTGHOST_KEY,
      SEPAY_MODE: 'sandbox',
    },
    {
      nowFn: () => fakeNowMs,
      fetchImpl: async (url, init) => {
        botghostCalls.push({
          url: String(url),
          headers: init?.headers || {},
          body: init?.body ? JSON.parse(String(init.body)) : null,
        });
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
      logger: { log() {}, info() {}, warn() {}, error() {} },
    },
  );
  await Promise.resolve();

  let doFetchCalls = 0;
  const spyDoStub = {
    async fetch(req) {
      doFetchCalls += 1;
      return doInstance.fetch(req);
    },
  };

  const control = createInMemoryControlState();
  const routerEnv = {
    CONTROL_STATE: control,
    BACKEND_API_KEY: TEST_BACKEND_KEY,
    SUMI_SEPAY_QR_DO: {
      idFromName: (name) => ({ name }),
      get: () => spyDoStub,
    },
  };

  // Direct unit check on readBoundedRequestBytes with ReadableStream abort
  const directTracked = makeTrackedChunkStream(12, 32 * 1024); // 384 KB total
  const directReq = new Request('https://api.thodong.com/api/sepay/webhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: directTracked.stream,
    duplex: 'half',
  });
  const directRead = await readBoundedRequestBytes(directReq, 100 * 1024);
  assert.deepEqual(directRead, { ok: false, tooLarge: true });
  assert.equal(directTracked.isCancelled(), true, 'readBoundedRequestBytes must cancel stream on overflow');
  assert.ok(directTracked.getPulledChunks() < 12, `Expected early abort, pulled ${directTracked.getPulledChunks()}/12 chunks`);

  // E2E #1: Chunked ReadableStream (NO Content-Length) > 256 KB to POST /api/sepay/webhook -> early abort + 413 pure { success: false }
  const whStream = makeTrackedChunkStream(12, 64 * 1024); // 768 KB total
  const whChunkedReq = new Request('https://api.thodong.com/api/sepay/webhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: whStream.stream,
    duplex: 'half',
  });
  assert.equal(whChunkedReq.headers.get('content-length'), null);
  const wh413Res = await handleRouterRequest(whChunkedReq, routerEnv);
  assert.equal(wh413Res.status, 413);
  assert.equal(wh413Res.headers.get('Cache-Control'), 'no-store');
  const wh413Body = await wh413Res.json();
  assert.deepEqual(wh413Body, { success: false });
  assert.deepEqual(Object.keys(wh413Body), ['success']);
  assert.equal(whStream.isCancelled(), true, 'Oversized chunked webhook stream must be cancelled early');
  assert.ok(whStream.getPulledChunks() < 12, `Webhook stream must stop before reading all 12 chunks, read ${whStream.getPulledChunks()}`);
  assert.equal(doFetchCalls, 0, 'Oversized webhook must not invoke DO');

  // E2E #2: Chunked ReadableStream (NO Content-Length) > 128 KB to POST /api/sepay/orders -> early abort + 413
  const ordStream = makeTrackedChunkStream(10, 32 * 1024); // 320 KB total
  const ordChunkedReq = new Request('https://api.thodong.com/api/sepay/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_BACKEND_KEY },
    body: ordStream.stream,
    duplex: 'half',
  });
  assert.equal(ordChunkedReq.headers.get('content-length'), null);
  const ord413Res = await handleRouterRequest(ordChunkedReq, routerEnv);
  assert.equal(ord413Res.status, 413);
  assert.equal(ord413Res.headers.get('Cache-Control'), 'no-store');
  const ord413Body = await ord413Res.json();
  assert.equal(ord413Body.ok, false);
  assert.equal(ord413Body.error, 'PAYLOAD_TOO_LARGE');
  assert.equal(ordStream.isCancelled(), true, 'Oversized chunked internal stream must be cancelled early');
  assert.ok(ordStream.getPulledChunks() < 10, `Internal stream must stop before reading all 10 chunks, read ${ordStream.getPulledChunks()}`);
  assert.equal(doFetchCalls, 0, 'Oversized internal body must not invoke DO');

  // Also verify DO-level streaming cap directly (if DO receives chunked >256KB / >128KB directly)
  const doDirectWhStream = makeTrackedChunkStream(10, 64 * 1024);
  const doDirectWhRes = await doInstance.fetch(
    new Request('https://do.internal/api/sepay/webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: doDirectWhStream.stream,
      duplex: 'half',
    }),
  );
  assert.equal(doDirectWhRes.status, 413);
  assert.deepEqual(await doDirectWhRes.json(), { success: false });
  assert.equal(doDirectWhStream.isCancelled(), true);
  assert.ok(doDirectWhStream.getPulledChunks() < 10);

  // E2E #3: GET and POST on /api/sepay/webhook/extra -> both return 404 pure { success: false } without invoking DO stub
  doFetchCalls = 0;
  for (const method of ['GET', 'POST']) {
    const extraTracked = method === 'POST' ? makeTrackedChunkStream(3, 1024) : null;
    const reqInit = method === 'POST'
      ? { method, headers: { 'Content-Type': 'application/json' }, body: extraTracked.stream, duplex: 'half' }
      : { method };
    const extraRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/sepay/webhook/extra', reqInit),
      routerEnv,
    );
    assert.equal(extraRes.status, 404, `${method} /api/sepay/webhook/extra must return 404`);
    assert.equal(extraRes.headers.get('Cache-Control'), 'no-store');
    const extraBody = await extraRes.json();
    assert.deepEqual(extraBody, { success: false });
    assert.deepEqual(Object.keys(extraBody), ['success']);
    if (extraTracked) {
      assert.equal(extraTracked.getPulledChunks(), 0, 'Early 404 on /api/sepay/webhook/extra must not read body');
    }
  }
  assert.equal(doFetchCalls, 0, 'GET/POST /api/sepay/webhook/extra must NOT wake SumiSepayQrDO');

  // E2E #4: Authorization: Apikey <key> mode pass-through from handleRouterRequest -> SumiSepayQrDO
  const apikeySqlite = createSepayDoSqliteCtx();
  const apikeyDo = new SumiSepayQrDO(
    apikeySqlite.ctx,
    {
      SEPAY_BANK_CODE: 'MBBank',
      SEPAY_ACCOUNT_NUMBER: TEST_ACCOUNT,
      SEPAY_ACCOUNT_NAME: 'Lê Văn Kiệt',
      SEPAY_WEBHOOK_API_KEY: TEST_WEBHOOK_API_KEY,
      SEPAY_WEBHOOK_AUTH_MODE: 'apikey',
      SEPAY_QR_TTL_MINUTES: '30',
      SEPAY_BOTGHOST_WEBHOOK_URL: TEST_BOTGHOST_URL,
      SEPAY_BOTGHOST_WEBHOOK_KEY: TEST_BOTGHOST_KEY,
      SEPAY_MODE: 'sandbox',
    },
    {
      nowFn: () => fakeNowMs,
      fetchImpl: async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
      logger: { log() {}, info() {}, warn() {}, error() {} },
    },
  );
  await Promise.resolve();
  const apikeyRouterEnv = {
    CONTROL_STATE: control,
    BACKEND_API_KEY: TEST_BACKEND_KEY,
    SUMI_SEPAY_QR_DO: {
      idFromName: (name) => ({ name }),
      get: () => apikeyDo,
    },
  };
  const apikeyOrderRes = await handleRouterRequest(
    new Request('https://api.thodong.com/api/sepay/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_BACKEND_KEY },
      body: JSON.stringify({ so_tien: '30k', channel_id: '111111111111111111', staff_id: '757091869183311872' }),
    }),
    apikeyRouterEnv,
  );
  const apikeyOrder = await apikeyOrderRes.json();
  assert.equal(apikeyOrder.ok, true);

  const badApikeyRes = await handleRouterRequest(
    new Request('https://api.thodong.com/api/sepay/webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Apikey wrong_key' },
      body: JSON.stringify({
        id: 77001,
        gateway: 'MBBank',
        transactionDate: '2026-12-16 22:02:00',
        accountNumber: TEST_ACCOUNT,
        code: apikeyOrder.order_code,
        transferType: 'in',
        transferAmount: 30_000,
      }),
    }),
    apikeyRouterEnv,
  );
  assert.equal(badApikeyRes.status, 401);
  assert.deepEqual(await badApikeyRes.json(), { success: false });

  const goodApikeyRes = await handleRouterRequest(
    new Request('https://api.thodong.com/api/sepay/webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Apikey ${TEST_WEBHOOK_API_KEY}` },
      body: JSON.stringify({
        id: 77002,
        gateway: 'MBBank',
        transactionDate: '2026-12-16 22:02:00',
        accountNumber: TEST_ACCOUNT,
        code: apikeyOrder.order_code,
        transferType: 'in',
        transferAmount: 30_000,
      }),
    }),
    apikeyRouterEnv,
  );
  assert.equal(goodApikeyRes.status, 200);
  assert.deepEqual(await goodApikeyRes.json(), { success: true });
  await apikeySqlite.flushWaitUntil();

  // E2E #5: Webhook-before-bind race through handleRouterRequest -> PATCH schedules ctx.waitUntil edit-only trigger
  const raceCreateRes = await handleRouterRequest(
    new Request('https://api.thodong.com/api/sepay/orders?bg=1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_BACKEND_KEY },
      body: JSON.stringify({
        so_tien: '80k',
        channel_id: '111111111111111111',
        staff_id: '757091869183311872',
      }),
    }),
    routerEnv,
  );
  const raceOrder = await raceCreateRes.json();
  assert.equal(raceOrder.ok, true);

  const raceWhBytes = new TextEncoder().encode(JSON.stringify({
    id: 88001,
    gateway: 'MBBank',
    transactionDate: '2026-12-16 22:03:00',
    accountNumber: TEST_ACCOUNT,
    code: raceOrder.order_code,
    transferType: 'in',
    transferAmount: 80_000,
    referenceCode: 'FT_RACE_ROUTER',
  }));
  const raceTs = Math.floor(fakeNowMs / 1000);
  const raceWhRes = await handleRouterRequest(
    new Request('https://api.thodong.com/api/sepay/webhook', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-SePay-Timestamp': String(raceTs),
        'X-SePay-Signature': signSepayWebhookHmac(raceWhBytes, raceTs, TEST_WEBHOOK_SECRET),
      },
      body: raceWhBytes,
    }),
    routerEnv,
  );
  assert.equal(raceWhRes.status, 200);
  assert.deepEqual(await raceWhRes.json(), { success: true });
  await doSqlite.flushWaitUntil();

  // Claim & ack initial paid job (message_id still null -> has_edit='false')
  const raceClaim1 = await (await handleRouterRequest(
    new Request('https://api.thodong.com/api/sepay/discord-jobs/claim?bg=1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_BACKEND_KEY },
      body: '{}',
    }),
    routerEnv,
  )).json();
  assert.equal(raceClaim1.has_job, 'true');
  assert.equal(raceClaim1.has_edit, 'false');
  assert.equal(raceClaim1.has_channel_notice, 'true');
  assert.equal(raceClaim1.has_accounting_log, 'true');

  await handleRouterRequest(
    new Request(`https://api.thodong.com/api/sepay/discord-jobs/${encodeURIComponent(raceClaim1.job_id)}/ack?bg=1`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_BACKEND_KEY },
      body: JSON.stringify({ ok: true }),
    }),
    routerEnv,
  );

  // Now bind message via router PATCH -> must schedule ctx.waitUntil edit-only trigger!
  const callsBeforeBind = botghostCalls.length;
  const raceBindRes = await handleRouterRequest(
    new Request(`https://api.thodong.com/api/sepay/orders/${raceOrder.order_code}/message?bg=1`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_BACKEND_KEY },
      body: JSON.stringify({
        channel_id: '111111111111111111',
        message_id: '777888999000111222',
      }),
    }),
    routerEnv,
  );
  assert.equal(raceBindRes.status, 200);
  const raceBindJson = await raceBindRes.json();
  assert.equal(raceBindJson.ok, true);
  assert.equal(raceBindJson.triggered_edit, true);
  assert.ok(doSqlite.waitUntilPromises.length >= 1, 'PATCH bind after payment must schedule edit-only trigger via ctx.waitUntil');
  await doSqlite.flushWaitUntil();
  assert.equal(botghostCalls.length, callsBeforeBind + 1);
  const expectedEditJobId = `editbind_paid_${raceOrder.order_code}_777888999000111222`;
  assert.equal(
    botghostCalls[botghostCalls.length - 1].body.variables.find((v) => v.name === 'job_id')?.value,
    expectedEditJobId,
  );

  const raceClaim2 = await (await handleRouterRequest(
    new Request('https://api.thodong.com/api/sepay/discord-jobs/claim?bg=1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_BACKEND_KEY },
      body: '{}',
    }),
    routerEnv,
  )).json();
  assert.equal(raceClaim2.job_id, expectedEditJobId);
  assert.equal(raceClaim2.has_edit, 'true');
  assert.equal(raceClaim2.has_channel_notice, 'false');
  assert.equal(raceClaim2.has_accounting_log, 'false');

  // E2E #6: Malformed JSON on POST /api/sepay/orders?bg=1 returns 200 { ok: false } (and non-bg returns 400)
  const badJsonBgRes = await handleRouterRequest(
    new Request('https://api.thodong.com/api/sepay/orders?bg=1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_BACKEND_KEY },
      body: '{not-valid-json',
    }),
    routerEnv,
  );
  assert.equal(badJsonBgRes.status, 200);
  const badJsonBgBody = await badJsonBgRes.json();
  assert.equal(badJsonBgBody.ok, false);
  assert.equal(badJsonBgBody.error, 'INVALID_JSON_BODY');

  const badJsonRawRes = await handleRouterRequest(
    new Request('https://api.thodong.com/api/sepay/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_BACKEND_KEY },
      body: '{not-valid-json',
    }),
    routerEnv,
  );
  assert.equal(badJsonRawRes.status, 400);
  assert.equal((await badJsonRawRes.json()).ok, false);

  // E2E #7: Percent-encoded :jobId (job%20with%23hash%25pct) roundtrip through router -> DO
  const specialJobId = 'job with#hash%pct';
  const rowIso = new Date(fakeNowMs).toISOString();
  doSqlite.storage.sql.exec(
    `INSERT INTO sepay_discord_outbox (
      job_id, order_code, event_type, channel_id, message_id, accounting_channel_id,
      edit_payload_json, channel_notice_payload_json, accounting_payload_json,
      status, attempts, trigger_attempts, last_error, claimable_at_ms, next_retry_at, next_retry_at_ms,
      created_at, created_at_ms, updated_at, updated_at_ms
    ) VALUES (?, ?, 'paid', '111111111111111111', NULL, '1528273401938972744', NULL, NULL, '{"embeds":[]}', 'claimed', 1, 0, NULL, ?, ?, ?, ?, ?, ?, ?)`,
    specialJobId,
    raceOrder.order_code,
    fakeNowMs,
    rowIso,
    fakeNowMs,
    rowIso,
    fakeNowMs,
    rowIso,
    fakeNowMs,
  );
  const encodedAckRes = await handleRouterRequest(
    new Request('https://api.thodong.com/api/sepay/discord-jobs/job%20with%23hash%25pct/ack?bg=1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_BACKEND_KEY },
      body: JSON.stringify({ ok: true }),
    }),
    routerEnv,
  );
  assert.equal(encodedAckRes.status, 200);
  const encodedAckBody = await encodedAckRes.json();
  assert.equal(encodedAckBody.ok, true);
  assert.equal(encodedAckBody.job_id, specialJobId);
  assert.equal(encodedAckBody.status, 'done');
  const specialDbRow = doSqlite.storage.sql
    .exec('SELECT status FROM sepay_discord_outbox WHERE job_id = ?', specialJobId)
    .one();
  assert.equal(specialDbRow.status, 'done');

  // 5D: dispatchTriggers concurrency cap <= 4 when given 10 triggers
  let inFlight = 0;
  let maxInFlight = 0;
  const concSqlite = createSepayDoSqliteCtx();
  const concDo = new SumiSepayQrDO(
    concSqlite.ctx,
    {
      SEPAY_BANK_CODE: 'MBBank',
      SEPAY_ACCOUNT_NUMBER: TEST_ACCOUNT,
      SEPAY_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
      SEPAY_BOTGHOST_WEBHOOK_URL: TEST_BOTGHOST_URL,
      SEPAY_BOTGHOST_WEBHOOK_KEY: TEST_BOTGHOST_KEY,
    },
    {
      fetchImpl: async () => {
        inFlight += 1;
        if (inFlight > maxInFlight) maxInFlight = inFlight;
        await new Promise((r) => setTimeout(r, 15));
        inFlight -= 1;
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
      logger: { log() {}, info() {}, warn() {}, error() {} },
    },
  );
  await Promise.resolve();
  const tenTriggers = Array.from({ length: 10 }, (_, idx) => ({
    job_id: `job_${idx}`,
    order_code: 'SDCK2612160000000001',
    event_type: 'paid',
  }));
  const concResults = await concDo.dispatchTriggers(tenTriggers, { awaitAll: true });
  assert.equal(concResults.length, 10);
  assert.ok(maxInFlight <= 4, `Expected dispatchTriggers max concurrency <= 4, observed ${maxInFlight}`);
  assert.ok(maxInFlight >= 2, `Expected parallel dispatch (concurrency >= 2), observed ${maxInFlight}`);
});

test('Ver 3.0 Security Hardening: /_router/* no-store, /api/admin/invalidate-cache secret verification + 64KB cap, and split-brain fence across AUTO/HYBRID/GAMING_MODE/LEGACY_ONLY', async () => {
  const origFetch = globalThis.fetch;
  __resetRoutingModeCacheForTest();
  const control = createInMemoryControlState();
  await control.setRoutingMode('TUF');
  const env = {
    CONTROL_STATE: control,
    ROUTER_ADMIN_SECRET: 'adm-secret-v30',
    BACKEND_API_KEY: 'backend-key-v30',
    SYNC_API_KEY: 'sync-key-v30',
  };

  try {
    // 1. /_router/{health,db-state,db-health} emit Cache-Control: no-store
    globalThis.fetch = async () => new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'X-Node-Version': '3.0-abc1234' },
    });
    const healthRes = await handleRouterRequest(new Request('https://api.thodong.com/_router/health'), env);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('Cache-Control'), 'no-store');
    const healthJson = await healthRes.json();
    assert.equal(healthJson.nodes.tuf.version, '3.0-abc1234');

    const dbStateRes = await handleRouterRequest(new Request('https://api.thodong.com/_router/db-state'), env);
    assert.equal(dbStateRes.status, 200);
    assert.equal(dbStateRes.headers.get('Cache-Control'), 'no-store');

    const dbHealthRes = await handleRouterRequest(new Request('https://api.thodong.com/_router/db-health'), env);
    assert.equal(dbHealthRes.status, 200);
    assert.equal(dbHealthRes.headers.get('Cache-Control'), 'no-store');

    // 2. /api/admin/invalidate-cache verifies x-api-key / x-sync-key against Worker secrets BEFORE fan-out & caps body at 64KB
    let fanoutCalls = 0;
    globalThis.fetch = async () => {
      fanoutCalls += 1;
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };

    const badApiKeyRes = await handleRouterRequest(new Request('https://api.thodong.com/api/admin/invalidate-cache', {
      method: 'POST',
      headers: { 'x-api-key': 'wrong-key' },
      body: JSON.stringify({ purgeUrls: [] }),
    }), env);
    assert.equal(badApiKeyRes.status, 401);
    assert.equal(fanoutCalls, 0, 'Wrong x-api-key must NOT fan out to upstream nodes');

    const badSyncKeyRes = await handleRouterRequest(new Request('https://api.thodong.com/api/admin/invalidate-cache', {
      method: 'POST',
      headers: { 'x-sync-key': 'wrong-sync-key' },
      body: JSON.stringify({ purgeUrls: [] }),
    }), env);
    assert.equal(badSyncKeyRes.status, 401);
    assert.equal(fanoutCalls, 0, 'Wrong x-sync-key must NOT fan out to upstream nodes');

    const noSecretsEnv = { CONTROL_STATE: control };
    const failClosedRes = await handleRouterRequest(new Request('https://api.thodong.com/api/admin/invalidate-cache', {
      method: 'POST',
      headers: { 'x-api-key': 'any-key' },
      body: '{}',
    }), noSecretsEnv);
    assert.equal(failClosedRes.status, 401, 'Missing Worker secrets must fail closed with 401');
    assert.equal(fanoutCalls, 0);

    const oversizedBody = JSON.stringify({ pad: 'A'.repeat(70 * 1024) });
    const tooLargeRes = await handleRouterRequest(new Request('https://api.thodong.com/api/admin/invalidate-cache', {
      method: 'POST',
      headers: { 'x-api-key': 'backend-key-v30' },
      body: oversizedBody,
    }), env);
    assert.equal(tooLargeRes.status, 413, 'Oversized >64KB invalidate-cache payload must return 413');
    assert.equal(fanoutCalls, 0);

    const okSyncKeyRes = await handleRouterRequest(new Request('https://api.thodong.com/api/admin/invalidate-cache', {
      method: 'POST',
      headers: { 'x-sync-key': 'sync-key-v30' },
      body: JSON.stringify({ purgeUrls: [] }),
    }), env);
    assert.equal(okSyncKeyRes.status, 200);
    assert.equal(okSyncKeyRes.headers.get('Cache-Control'), 'no-store');
    assert.equal(fanoutCalls, 3, 'Valid x-sync-key must fan out to all 3 nodes');

    // 3. Split-brain mutation fence covers AUTO, HYBRID (heavy home route), GAMING_MODE (heavy), and LEGACY_ONLY (heavy)
    for (const mode of ['AUTO', 'HYBRID', 'GAMING_MODE', 'LEGACY_ONLY']) {
      __resetRoutingModeCacheForTest();
      const modeControl = createInMemoryControlState({
        selectedMode: 'LEGACY',
        effectiveSource: 'legacy',
        activeWriter: 'legacy',
      });
      const modeEnv = {
        CONTROL_STATE: modeControl,
        DEFAULT_MODE: mode,
      };
      const hitUrls = [];
      globalThis.fetch = async (url) => {
        const u = String(url);
        hitUrls.push(u);
        if (u.startsWith('https://tuf.thodong.com') || u.startsWith('https://legacy.thodong.com')) {
          return new Response('Tunnel down', { status: 530 });
        }
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      };

      // Use a heavy home mutation route so HYBRID/GAMING_MODE/LEGACY_ONLY start on home nodes then fail over toward render
      const fencedRes = await handleRouterRequest(
        new Request('https://api.thodong.com/api/explorer/claim', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: '887916221239025695' }),
        }),
        modeEnv,
      );
      assert.equal(fencedRes.status, 503, `Mode ${mode} must fence Render failover mutation with 503`);
      assert.equal(hitUrls.some((u) => u.includes('onrender.com')), false, `Mode ${mode} must NOT forward fenced mutation to Render`);
      const fencedJson = await fencedRes.json();
      assert.equal(fencedJson.error, 'ACTIVE_WRITER_UNREACHABLE', `Mode ${mode} must report ACTIVE_WRITER_UNREACHABLE`);
    }
  } finally {
    globalThis.fetch = origFetch;
    __resetRoutingModeCacheForTest();
  }
});
