import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import {
  shouldAllowWriteRequest,
  createPostgrestProxyServer,
  setMaintenanceMode,
} from '../../scripts/postgrest_proxy.mjs';
import {
  deduplicateSyncChanges,
  planCrashTailRevertAndReplay,
  runImmediateMirror,
  runInstantOrPeriodicSync,
  runLegacyStartupCatchup,
  pruneOldSyncLogs,
  scheduleImmediateMirror,
  stopDbSyncLoops,
} from '../../src/services/dbSyncService.js';

test('postgrest_proxy write-fencing blocks non-internal writes during syncLock or wrong activeWriter (Review Focus #4)', () => {
  assert.equal(shouldAllowWriteRequest('GET', {}, { activeWriter: 'tuf', maintenanceSyncing: false }, 'legacy'), true);
  assert.equal(shouldAllowWriteRequest('POST', {}, { activeWriter: 'tuf', maintenanceSyncing: false }, 'legacy'), false);
  assert.equal(shouldAllowWriteRequest('PATCH', {}, { activeWriter: 'legacy', maintenanceSyncing: true }, 'legacy'), false);
  assert.equal(shouldAllowWriteRequest('POST', { 'x-sumi-sync-internal': '1' }, { activeWriter: 'tuf', maintenanceSyncing: true }, 'legacy'), true);
  assert.equal(
    shouldAllowWriteRequest('DELETE', {}, { activeWriter: 'legacy', maintenanceSyncing: false, syncLock: { owner: 'legacy' } }, 'legacy'),
    false,
  );
});

test('deduplicateSyncChanges compacts repeated updates on same PK and preserves later DELETE', () => {
  const out = deduplicateSyncChanges([
    { seq: 1, table_name: 'users', op: 'U', pk_json: { user_id: '1' }, row_json: { exp: 10 } },
    { seq: 2, table_name: 'users', op: 'U', pk_json: { user_id: '1' }, row_json: { exp: 20 } },
    { seq: 3, table_name: 'user_inventory', op: 'I', pk_json: { user_id: '1', item_id: 'a' }, row_json: { qty: 1 } },
    { seq: 4, table_name: 'user_inventory', op: 'D', pk_json: { user_id: '1', item_id: 'a' }, row_json: null },
  ]);
  assert.equal(out.length, 2);
  assert.equal(out[0].row_json.exp, 20);
  assert.equal(out[1].op, 'D');
});

test('deduplicateSyncChanges keeps I -> D -> I final insert and preserves composite PK order independence', () => {
  const out = deduplicateSyncChanges([
    { seq: 10, table_name: 'user_shop_staff', op: 'I', pk_json: { shop_id: 5, slot_pos: 1 }, row_json: { pet_id: 11 } },
    { seq: 11, table_name: 'user_shop_staff', op: 'D', pk_json: { slot_pos: 1, shop_id: 5 }, row_json: null },
    { seq: 12, table_name: 'user_shop_staff', op: 'I', pk_json: { shop_id: 5, slot_pos: 1 }, row_json: { pet_id: 22 } },
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].op, 'I');
  assert.equal(out[0].row_json.pet_id, 22);
});

test('planCrashTailRevertAndReplay identifies un-synced Legacy crash tail rows to revert before replay (Review Focus #1)', () => {
  const plan = planCrashTailRevertAndReplay({
    legacyTailChanges: [{ seq: 105, table_name: 'user_pets', op: 'I', pk_json: { pet_id: 1900 } }],
    remoteChanges: [{ seq: 88, table_name: 'user_pets', op: 'I', pk_json: { pet_id: 1900 }, row_json: { user_id: '2', pet_id: 1900 } }],
  });
  assert.deepEqual(plan.revertLocalTailPks, [{ table_name: 'user_pets', pk_json: { pet_id: 1900 }, op: 'I' }]);
  assert.equal(plan.applyRemoteChanges.length, 1);
});

test('planCrashTailRevertAndReplay catches I -> U in crash tail and skips I -> D already deleted locally', () => {
  const plan = planCrashTailRevertAndReplay({
    legacyTailChanges: [
      { seq: 101, table_name: 'user_pets', op: 'I', pk_json: { pet_id: 1901 }, row_json: { exp: 1 } },
      { seq: 102, table_name: 'user_pets', op: 'U', pk_json: { pet_id: 1901 }, row_json: { exp: 99 } },
      { seq: 103, table_name: 'user_inventory', op: 'I', pk_json: { user_id: '1', item_id: 'tmp' } },
      { seq: 104, table_name: 'user_inventory', op: 'D', pk_json: { user_id: '1', item_id: 'tmp' } },
      { seq: 105, table_name: 'users', op: 'U', pk_json: { user_id: '1' }, row_json: { exp: 50 } },
    ],
    remoteChanges: [
      { seq: 50, table_name: 'users', op: 'U', pk_json: { user_id: '1' }, row_json: { exp: 10 } },
    ],
  });
  assert.deepEqual(plan.revertLocalTailPks, [{ table_name: 'user_pets', pk_json: { pet_id: 1901 }, op: 'I' }]);
  assert.equal(plan.applyRemoteChanges.length, 1);
  assert.equal(plan.applyRemoteChanges[0].row_json.exp, 10);
});

test('planCrashTailRevertAndReplay detects secondary UNIQUE collision (user_shop_staff.pet_id) on crash-tail U', () => {
  const plan = planCrashTailRevertAndReplay({
    legacyTailChanges: [
      {
        seq: 200,
        table_name: 'user_shop_staff',
        op: 'U',
        pk_json: { shop_id: 5, slot_pos: 1 },
        row_json: { shop_id: 5, slot_pos: 1, pet_id: 777 },
      },
    ],
    remoteChanges: [
      {
        seq: 110,
        table_name: 'user_shop_staff',
        op: 'I',
        pk_json: { shop_id: 5, slot_pos: 2 },
        row_json: { shop_id: 5, slot_pos: 2, pet_id: 777 },
      },
    ],
  });
  assert.deepEqual(plan.revertLocalTailPks, [{ table_name: 'user_shop_staff', pk_json: { shop_id: 5, slot_pos: 1 }, op: 'U' }]);
  assert.equal(plan.applyRemoteChanges.length, 1);
});

test('postgrest_proxy HTTP server enforces 503 fencing, POST /_sync/control auth, and onWriteCommitted callback', async () => {
  const committed = [];
  let refreshed = 0;
  const upstream = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      if (req.url.includes('fail500')) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'err' }));
        return;
      }
      res.writeHead(req.method === 'POST' ? 201 : 200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  const upPort = upstream.address().port;

  const proxy = createPostgrestProxyServer({
    expectedKey: 'proxy_secret_key',
    upstreamHost: '127.0.0.1',
    upstreamPort: upPort,
    nodeRole: 'legacy',
    initialState: { activeWriter: 'tuf', maintenanceSyncing: false },
    onWriteCommitted: (evt) => committed.push(evt),
    onStateRefreshRequested: async () => {
      refreshed += 1;
      return { activeWriter: 'legacy', writerEpoch: 3, syncLock: null };
    },
  });
  await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
  const port = proxy.address().port;

  try {
    // 1. Wrong activeWriter rejects POST with 503 NOT_ACTIVE_WRITER
    const blocked = await fetch(`http://127.0.0.1:${port}/rest/v1/users`, {
      method: 'POST',
      headers: { apikey: 'proxy_secret_key', 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: '1' }),
    });
    assert.equal(blocked.status, 503);
    const blockedJson = await blocked.json();
    assert.equal(blockedJson.error, 'NOT_ACTIVE_WRITER');

    // 2. Internal bypass header succeeds even during wrong activeWriter
    const internalRes = await fetch(`http://127.0.0.1:${port}/rest/v1/rpc/rpc_sumi_sync_apply`, {
      method: 'POST',
      headers: {
        apikey: 'proxy_secret_key',
        'x-sumi-sync-internal': '1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    assert.equal(internalRes.status, 201);
    assert.equal(committed.length, 0);

    // 3. /_sync/control rejects unauthorized callers (401)
    const unauthCtrl = await fetch(`http://127.0.0.1:${port}/_sync/control`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ maintenanceSyncing: true }),
    });
    assert.equal(unauthCtrl.status, 401);

    // 4. /_sync/control reloads state -> activeWriter becomes legacy
    const okCtrl = await fetch(`http://127.0.0.1:${port}/_sync/control`, {
      method: 'POST',
      headers: { apikey: 'proxy_secret_key', 'Content-Type': 'application/json' },
      body: JSON.stringify({ maintenanceSyncing: false, refreshDbState: true }),
    });
    assert.equal(okCtrl.status, 200);
    assert.equal(refreshed, 1);

    // 5. Now normal write succeeds and invokes onWriteCommitted; failed 500 write does NOT invoke it
    const okWrite = await fetch(`http://127.0.0.1:${port}/rest/v1/users`, {
      method: 'POST',
      headers: { apikey: 'proxy_secret_key', 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: '1' }),
    });
    assert.equal(okWrite.status, 201);
    assert.equal(committed.length, 1);

    const errWrite = await fetch(`http://127.0.0.1:${port}/rest/v1/fail500`, {
      method: 'POST',
      headers: { apikey: 'proxy_secret_key', 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(errWrite.status, 500);
    assert.equal(committed.length, 1);

    // 6. Enable maintenanceSyncing -> returns 503 LEGACY_SYNC_IN_PROGRESS
    setMaintenanceMode(true, proxy);
    const maintWrite = await fetch(`http://127.0.0.1:${port}/rest/v1/users`, {
      method: 'PATCH',
      headers: { apikey: 'proxy_secret_key', 'Content-Type': 'application/json' },
      body: JSON.stringify({ exp: 5 }),
    });
    assert.equal(maintWrite.status, 503);
    const maintJson = await maintWrite.json();
    assert.equal(maintJson.error, 'LEGACY_SYNC_IN_PROGRESS');
  } finally {
    proxy.close();
    upstream.close();
  }
});

test('runImmediateMirror & runInstantOrPeriodicSync push compacted deltas + sequences and advance watermarks', async () => {
  const localState = {
    last_push_seq: { tuf: 10, supa: 10 },
    meta: {},
  };
  const localRows = [
    { seq: 11, table_name: 'users', op: 'U', pk_json: { user_id: '1' }, row_json: { exp: 100 }, origin_node: 'legacy' },
    { seq: 12, table_name: 'users', op: 'U', pk_json: { user_id: '1' }, row_json: { exp: 200 }, origin_node: 'legacy' },
    { seq: 13, table_name: 'user_pets', op: 'I', pk_json: { pet_id: 50 }, row_json: { pet_id: 50, user_id: '1' }, origin_node: 'legacy' },
  ];
  const appliedBatches = [];
  const watermarkCalls = [];

  const mockStore = {
    async acquireAdvisoryLock() { return true; },
    async releaseAdvisoryLock() {},
    async readSyncState() { return { ...localState, last_push_seq: { ...localState.last_push_seq } }; },
    async updateSyncState(patch) {
      if (patch.last_push_seq) localState.last_push_seq = { ...localState.last_push_seq, ...patch.last_push_seq };
    },
    async pullLocalChanges(afterSeq) {
      return {
        rows: localRows.filter((r) => r.seq > afterSeq),
        headSeq: 13,
        sequences: { user_pets_pet_id_seq: 50 },
      };
    },
    async close() {},
  };

  const mockFetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : {};
    if (url.includes('/_router/db-mode')) {
      watermarkCalls.push(body);
      return new Response(JSON.stringify({ ok: true, state: { syncWatermarks: body.syncWatermarks } }), { status: 200 });
    }
    appliedBatches.push({ url, headers: init.headers, body });
    return new Response(JSON.stringify({ ok: true, upserted: body.p_changes.length }), { status: 200 });
  };

  const res = await runImmediateMirror({
    nodeRole: 'legacy',
    controlState: { selectedMode: 'LEGACY', activeWriter: 'legacy', effectiveSource: 'legacy' },
    targetUrls: {
      tuf: 'http://192.168.1.50:5435',
      supa: 'https://supa.example.co',
    },
    supabaseKey: 'test_supa_key',
    routerUrl: 'https://api.thodong.com',
    routerAdminSecret: 'router_secret',
    localStore: mockStore,
    fetchImpl: mockFetch,
  });

  assert.equal(res.ok, true);
  assert.equal(appliedBatches.length, 2);
  // Verify compacted batch: 3 raw rows compacted to 2 (users seq 12 + user_pets seq 13)
  assert.equal(appliedBatches[0].body.p_changes.length, 2);
  assert.equal(appliedBatches[0].body.p_changes[0].row_json.exp, 200);
  assert.equal(appliedBatches[0].body.p_sequences.user_pets_pet_id_seq, 50);
  assert.equal(appliedBatches[0].headers['x-sumi-sync-internal'], '1');
  assert.equal(localState.last_push_seq.tuf, 13);
  assert.equal(localState.last_push_seq.supa, 13);
  assert.equal(watermarkCalls.length, 1);
  assert.equal(watermarkCalls[0].action, 'updateWatermarks');
  assert.equal(watermarkCalls[0].syncWatermarks.legacy, 13);

  // When activeWriter !== nodeRole, periodic sync skips pushing
  const skipped = await runInstantOrPeriodicSync({
    nodeRole: 'legacy',
    controlState: { selectedMode: 'TUF', activeWriter: 'tuf', effectiveSource: 'tuf' },
    localStore: mockStore,
    fetchImpl: mockFetch,
  });
  assert.equal(skipped.skipped, true);
  assert.equal(skipped.reason, 'NOT_ACTIVE_WRITER');
});

test('runLegacyStartupCatchup locks DO, pulls TUF+SUPA chronologically, reverts crash tail, applies, and restores Legacy writer', async () => {
  const routerActions = [];
  const maintenanceHistory = [];
  const appliedLocal = [];
  const localState = {
    last_push_seq: { tuf: 100, supa: 100 },
    meta: { remote_cursors: { tuf: 50, supa: 20 } },
  };
  const localTailRows = [
    { seq: 105, table_name: 'user_pets', op: 'I', pk_json: { pet_id: 1900 }, row_json: { pet_id: 1900, user_id: 'bad' } },
  ];

  const mockStore = {
    async readSyncState() { return JSON.parse(JSON.stringify(localState)); },
    async updateSyncState(patch) {
      if (patch.last_push_seq) localState.last_push_seq = { ...localState.last_push_seq, ...patch.last_push_seq };
      if (patch.meta) localState.meta = { ...localState.meta, ...patch.meta };
    },
    async pullLocalChanges(afterSeq) {
      return {
        rows: localTailRows.filter((r) => r.seq > afterSeq),
        headSeq: 105,
        sequences: { user_pets_pet_id_seq: 1900 },
      };
    },
    async applyLocalSync({ changes, sequences, revertDeletes }) {
      appliedLocal.push({ changes, sequences, revertDeletes });
      return { ok: true, reverted: revertDeletes.length, upserted: changes.length, deleted: 0 };
    },
    async close() {},
  };

  const mockFetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : {};
    if (url.endsWith('/_router/db-state')) {
      return new Response(
        JSON.stringify({
          selectedMode: 'LEGACY',
          activeWriter: 'tuf',
          effectiveSource: 'tuf',
          writerEpoch: 2,
          syncLock: null,
        }),
        { status: 200 },
      );
    }
    if (url.endsWith('/_router/db-mode')) {
      routerActions.push(body);
      return new Response(
        JSON.stringify({
          ok: true,
          state: {
            selectedMode: 'LEGACY',
            activeWriter: body.action === 'releaseLock' ? 'legacy' : 'tuf',
            effectiveSource: body.action === 'releaseLock' ? 'legacy' : 'tuf',
            writerEpoch: body.action === 'releaseLock' ? 3 : 2,
            syncLock: body.action === 'acquireLock' ? { owner: 'legacy' } : null,
          },
        }),
        { status: 200 },
      );
    }
    if (url.startsWith('http://tuf.local:5435/rest/v1/rpc/rpc_sumi_sync_pull')) {
      return new Response(
        JSON.stringify({
          rows: [
            {
              seq: 51,
              table_name: 'user_pets',
              op: 'I',
              pk_json: { pet_id: 1900 },
              row_json: { pet_id: 1900, user_id: 'good_tuf' },
              origin_node: 'tuf',
              created_at: '2026-12-03T10:00:05.000Z',
            },
            {
              seq: 52,
              table_name: 'users',
              op: 'U',
              pk_json: { user_id: '1' },
              row_json: { user_id: '1', exp: 500 },
              origin_node: 'tuf',
              created_at: '2026-12-03T10:00:06.000Z',
            },
          ],
          maxSeq: 52,
          headSeq: 52,
          hasMore: false,
          sequences: { user_pets_pet_id_seq: 1900 },
        }),
        { status: 200 },
      );
    }
    if (url.startsWith('https://supa.cloud/rest/v1/rpc/rpc_sumi_sync_pull')) {
      return new Response(
        JSON.stringify({
          rows: [
            {
              seq: 21,
              table_name: 'users',
              op: 'U',
              pk_json: { user_id: '1' },
              row_json: { user_id: '1', exp: 750 },
              origin_node: 'supa',
              created_at: '2026-12-03T10:05:00.000Z',
            },
          ],
          maxSeq: 21,
          headSeq: 21,
          hasMore: false,
          sequences: { user_pets_pet_id_seq: 1902 },
        }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };

  const res = await runLegacyStartupCatchup({
    targets: { tuf: 'http://tuf.local:5435', supa: 'https://supa.cloud' },
    supabaseKey: 'test_supa_key',
    routerUrl: 'https://api.thodong.com',
    routerAdminSecret: 'router_secret',
    localStore: mockStore,
    fetchImpl: mockFetch,
    onMaintenanceMode: async (flag) => {
      maintenanceHistory.push(flag);
    },
  });

  assert.equal(res.ok, true);
  assert.deepEqual(maintenanceHistory, [true, false]);
  assert.equal(routerActions[0].action, 'acquireLock');
  assert.equal(routerActions[0].owner, 'legacy');
  const releaseCall = routerActions.find((a) => a.action === 'releaseLock');
  assert.ok(releaseCall);
  assert.equal(releaseCall.nextActiveWriter, 'legacy');

  assert.equal(appliedLocal.length, 1);
  assert.deepEqual(appliedLocal[0].revertDeletes, [{ table_name: 'user_pets', pk_json: { pet_id: 1900 }, op: 'I' }]);
  // Users seq 52 (tuf, 10:00:06Z) superseded by seq 21 (supa, 10:05:00Z -> exp 750)!
  const appliedUser = appliedLocal[0].changes.find((c) => c.table_name === 'users');
  assert.equal(appliedUser.row_json.exp, 750);
  assert.equal(appliedLocal[0].sequences.user_pets_pet_id_seq, 1902);
  assert.equal(localState.meta.remote_cursors.tuf, 52);
  assert.equal(localState.meta.remote_cursors.supa, 21);
  assert.equal(localState.last_push_seq.tuf, 105);
});

test('runLegacyStartupCatchup preserves unsent Legacy writes when activeWriter stayed legacy and remoteChanges is empty', async () => {
  const appliedLocal = [];
  const pushedRemote = [];
  const localState = {
    last_push_seq: { tuf: 100, supa: 100 },
    meta: { remote_cursors: { tuf: 50, supa: 20 } },
  };
  const mockStore = {
    async acquireAdvisoryLock() { return true; },
    async releaseAdvisoryLock() {},
    async readSyncState() { return JSON.parse(JSON.stringify(localState)); },
    async updateSyncState(patch) {
      if (patch.last_push_seq) localState.last_push_seq = { ...localState.last_push_seq, ...patch.last_push_seq };
      if (patch.meta) localState.meta = { ...localState.meta, ...patch.meta };
    },
    async pullLocalChanges(afterSeq) {
      const all = [{ seq: 101, table_name: 'users', op: 'U', pk_json: { user_id: '1' }, row_json: { exp: 999 } }];
      return { rows: all.filter((r) => r.seq > afterSeq), headSeq: 101, sequences: {} };
    },
    async applyLocalSync(arg) {
      appliedLocal.push(arg);
      return { ok: true };
    },
    async close() {},
  };

  const mockFetch = async (url, init = {}) => {
    if (url.endsWith('/_router/db-state')) {
      return new Response(JSON.stringify({ selectedMode: 'LEGACY', activeWriter: 'legacy', effectiveSource: 'legacy' }), { status: 200 });
    }
    if (url.endsWith('/_router/db-mode')) {
      return new Response(JSON.stringify({ ok: true, state: { selectedMode: 'LEGACY', activeWriter: 'legacy' } }), { status: 200 });
    }
    if (url.includes('rpc_sumi_sync_pull')) {
      return new Response(JSON.stringify({ rows: [], maxSeq: 50, headSeq: 50, hasMore: false, sequences: {} }), { status: 200 });
    }
    if (url.includes('rpc_sumi_sync_apply')) {
      pushedRemote.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    return new Response('{}', { status: 200 });
  };

  const res = await runLegacyStartupCatchup({
    targets: { tuf: 'http://tuf.local:5435' },
    supabaseKey: 'k',
    routerUrl: 'https://api.thodong.com',
    routerAdminSecret: 'r',
    localStore: mockStore,
    fetchImpl: mockFetch,
  });

  assert.equal(res.ok, true);
  assert.equal(appliedLocal.length, 0);
  assert.equal(pushedRemote.length, 1);
  assert.equal(pushedRemote[0].p_changes[0].row_json.exp, 999);
});

test('pruneOldSyncLogs only deletes synced rows older than 7 days or beyond 50,000 rows', async () => {
  const queries = [];
  const mockStore = {
    async readSyncState() {
      return { last_push_seq: { tuf: 60_000, supa: 55_000 } };
    },
    async pullLocalChanges() {
      return { rows: [], headSeq: 60_000, sequences: {} };
    },
    async pruneSyncLog({ safeCutoffSeq, maxAgeDays, maxRows }) {
      queries.push({ safeCutoffSeq, maxAgeDays, maxRows });
      return { deletedCount: 5000 };
    },
  };

  const res = await pruneOldSyncLogs({ localStore: mockStore });
  assert.equal(res.ok, true);
  assert.equal(res.deletedCount, 5000);
  assert.equal(queries[0].safeCutoffSeq, 55_000);
  assert.equal(queries[0].maxAgeDays, 7);
  assert.equal(queries[0].maxRows, 50_000);

  // Important 1: missing expected target ('supa' absent while 'tuf' is 60000) clamps safeCutoffSeq to 0
  const queries2 = [];
  const partialStore = {
    async readSyncState() {
      return { last_push_seq: { tuf: 60_000 } };
    },
    async pruneSyncLog(arg) {
      queries2.push(arg);
      return { deletedCount: 10 };
    },
  };
  const partialRes = await pruneOldSyncLogs({ localStore: partialStore, nodeRole: 'legacy' });
  assert.equal(partialRes.ok, true);
  assert.equal(partialRes.deletedCount, 0);
  assert.equal(partialRes.safeCutoffSeq, 0);
  assert.equal(queries2.length, 0);
});

test('Fix Round 1 (Critical 1): catchup fails and keeps maintenance locked when authoritative writer (supa) pull fails even if peer (tuf) succeeds', async () => {
  const routerActions = [];
  const maintenanceHistory = [];
  const mockStore = {
    async acquireAdvisoryLock() { return true; },
    async releaseAdvisoryLock() {},
    async readSyncState() { return { last_push_seq: { tuf: 10, supa: 10 }, meta: {} }; },
    async updateSyncState() { throw new Error('Should not updateSyncState when authoritative pull fails'); },
    async pullLocalChanges() { return { rows: [], headSeq: 10, sequences: {} }; },
    async applyLocalSync() { throw new Error('Should not applyLocalSync'); },
  };

  const mockFetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : {};
    if (url.endsWith('/_router/db-state')) {
      return new Response(JSON.stringify({ selectedMode: 'LEGACY', activeWriter: 'supa', effectiveSource: 'supa' }), { status: 200 });
    }
    if (url.endsWith('/_router/db-mode')) {
      routerActions.push(body);
      return new Response(JSON.stringify({ ok: true, state: { selectedMode: 'LEGACY', activeWriter: 'supa' } }), { status: 200 });
    }
    if (url.startsWith('http://tuf.local:5435')) {
      return new Response(JSON.stringify({ rows: [], maxSeq: 0, headSeq: 0, hasMore: false, sequences: {} }), { status: 200 });
    }
    if (url.startsWith('https://supa.cloud')) {
      return new Response(JSON.stringify({ error: 'UPSTREAM_503' }), { status: 503 });
    }
    return new Response('{}', { status: 200 });
  };

  const res = await runLegacyStartupCatchup({
    targets: { tuf: 'http://tuf.local:5435', supa: 'https://supa.cloud' },
    supabaseKey: 'k',
    routerUrl: 'https://api.thodong.com',
    routerAdminSecret: 'r',
    localStore: mockStore,
    fetchImpl: mockFetch,
    onMaintenanceMode: async (flag) => { maintenanceHistory.push(flag); },
  });

  assert.equal(res.ok, false);
  assert.equal(res.restoredWriter, false);
  assert.equal(res.keepMaintenanceLocked, true);
  assert.match(res.error, /AUTHORITATIVE_WRITER_SUPA_PULL_FAILED/);
  assert.deepEqual(maintenanceHistory, [true]);
  const releaseCall = routerActions.find((a) => a.action === 'releaseLock');
  assert.ok(releaseCall);
  assert.equal(releaseCall.nextActiveWriter, undefined);
});

test('Fix Round 1 (Critical 2): catchup bumps last_push_seq across ALL targets including errored peer (tuf) after crash-tail revert', async () => {
  const localState = {
    last_push_seq: { tuf: 100, supa: 100 },
    meta: { remote_cursors: { tuf: 50, supa: 20 } },
  };
  const mockStore = {
    async acquireAdvisoryLock() { return true; },
    async releaseAdvisoryLock() {},
    async readSyncState() { return JSON.parse(JSON.stringify(localState)); },
    async updateSyncState(patch) {
      if (patch.last_push_seq) localState.last_push_seq = { ...localState.last_push_seq, ...patch.last_push_seq };
      if (patch.meta) localState.meta = { ...localState.meta, ...patch.meta };
    },
    async pullLocalChanges(afterSeq) {
      const tail = [{ seq: 105, table_name: 'user_pets', op: 'I', pk_json: { pet_id: 1900 } }];
      return { rows: tail.filter((r) => r.seq > afterSeq), headSeq: 105, sequences: {} };
    },
    async applyLocalSync() { return { ok: true }; },
  };

  const mockFetch = async (url) => {
    if (url.endsWith('/_router/db-state')) {
      return new Response(JSON.stringify({ selectedMode: 'LEGACY', activeWriter: 'supa', effectiveSource: 'supa' }), { status: 200 });
    }
    if (url.endsWith('/_router/db-mode')) {
      return new Response(JSON.stringify({ ok: true, state: { selectedMode: 'LEGACY', activeWriter: 'legacy' } }), { status: 200 });
    }
    if (url.startsWith('http://tuf.local:5435')) {
      throw new Error('TUF_TEMPORARILY_OFFLINE');
    }
    if (url.startsWith('https://supa.cloud')) {
      return new Response(
        JSON.stringify({
          rows: [{ seq: 21, table_name: 'user_pets', op: 'I', pk_json: { pet_id: 1900 }, row_json: { pet_id: 1900, user_id: 'supa_ok' } }],
          maxSeq: 21,
          headSeq: 21,
          hasMore: false,
          sequences: { user_pets_pet_id_seq: 1900 },
        }),
        { status: 200 },
      );
    }
    return new Response('{}', { status: 200 });
  };

  const res = await runLegacyStartupCatchup({
    targets: { tuf: 'http://tuf.local:5435', supa: 'https://supa.cloud' },
    supabaseKey: 'k',
    routerUrl: 'https://api.thodong.com',
    routerAdminSecret: 'r',
    localStore: mockStore,
    fetchImpl: mockFetch,
  });

  assert.equal(res.ok, true);
  assert.equal(localState.last_push_seq.supa, 105);
  assert.equal(localState.last_push_seq.tuf, 105);
});

test('Fix Round 1 (Critical 3): catchup releases DO syncLock on offlineFallback early return when all targets unreachable', async () => {
  const routerActions = [];
  const maintenanceHistory = [];
  let lockReleasedPg = false;
  const mockStore = {
    async acquireAdvisoryLock() { return true; },
    async releaseAdvisoryLock() { lockReleasedPg = true; },
    async readSyncState() { return { last_push_seq: {}, meta: {} }; },
  };
  const mockFetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : {};
    if (url.endsWith('/_router/db-state')) {
      return new Response(JSON.stringify({ selectedMode: 'LEGACY', activeWriter: 'legacy', effectiveSource: 'legacy' }), { status: 200 });
    }
    if (url.endsWith('/_router/db-mode')) {
      routerActions.push(body);
      return new Response(JSON.stringify({ ok: true, state: { selectedMode: 'LEGACY', activeWriter: 'legacy', syncLock: null } }), { status: 200 });
    }
    throw new Error('OFFLINE');
  };

  const res = await runLegacyStartupCatchup({
    targets: { tuf: 'http://tuf.local:5435', supa: 'https://supa.cloud' },
    supabaseKey: 'k',
    routerUrl: 'https://api.thodong.com',
    routerAdminSecret: 'r',
    localStore: mockStore,
    fetchImpl: mockFetch,
    onMaintenanceMode: async (flag) => { maintenanceHistory.push(flag); },
  });

  assert.equal(res.ok, true);
  assert.equal(res.offlineFallback, true);
  assert.equal(lockReleasedPg, true);
  assert.deepEqual(maintenanceHistory, [true, false]);
  assert.equal(routerActions[0].action, 'acquireLock');
  assert.equal(routerActions[1].action, 'releaseLock');
  assert.equal(routerActions[1].owner, 'legacy');
  assert.equal(routerActions[1].nextActiveWriter, undefined);
});

test('Fix Round 1 (Important 2 & 3): catchup respects PG advisory lock and fails cleanly on non-409 acquireLock or releaseLock errors', async () => {
  // 1. PG advisory lock busy returns busy without calling onMaintenanceMode or DO
  let routerCalled = false;
  let maintCalled = false;
  const busyRes = await runLegacyStartupCatchup({
    targets: { tuf: 'http://tuf.local:5435' },
    supabaseKey: 'k',
    localStore: {
      async acquireAdvisoryLock() { return false; },
      async releaseAdvisoryLock() {},
    },
    fetchImpl: async () => {
      routerCalled = true;
      return new Response('{}', { status: 200 });
    },
    onMaintenanceMode: async () => { maintCalled = true; },
  });
  assert.equal(busyRes.ok, false);
  assert.equal(busyRes.busy, true);
  assert.equal(busyRes.error, 'PG_ADVISORY_LOCK_BUSY');
  assert.equal(routerCalled, false);
  assert.equal(maintCalled, false);

  // 2. Non-409 acquireLock failure (e.g. 500) aborts catchup and keeps maintenance locked
  const maintHistoryAcq = [];
  const acqFailRes = await runLegacyStartupCatchup({
    targets: { tuf: 'http://tuf.local:5435' },
    supabaseKey: 'k',
    routerUrl: 'https://api.thodong.com',
    routerAdminSecret: 'r',
    localStore: { async acquireAdvisoryLock() { return true; }, async releaseAdvisoryLock() {} },
    fetchImpl: async (url) => {
      if (url.endsWith('/_router/db-state')) {
        return new Response(JSON.stringify({ selectedMode: 'LEGACY', activeWriter: 'legacy' }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: false, error: 'DO_INTERNAL_ERROR' }), { status: 500 });
    },
    onMaintenanceMode: async (f) => { maintHistoryAcq.push(f); },
  });
  assert.equal(acqFailRes.ok, false);
  assert.equal(acqFailRes.restoredWriter, false);
  assert.equal(acqFailRes.keepMaintenanceLocked, true);
  assert.deepEqual(maintHistoryAcq, [true]);

  // 3. releaseLock failure aborts with ok: false and restoredWriter: false
  const maintHistoryRel = [];
  let modeCalls = 0;
  const relFailRes = await runLegacyStartupCatchup({
    targets: { tuf: 'http://tuf.local:5435' },
    supabaseKey: 'k',
    routerUrl: 'https://api.thodong.com',
    routerAdminSecret: 'r',
    localStore: {
      async acquireAdvisoryLock() { return true; },
      async releaseAdvisoryLock() {},
      async readSyncState() { return { last_push_seq: { tuf: 5 }, meta: {} }; },
      async pullLocalChanges() { return { rows: [], headSeq: 5, sequences: {} }; },
      async updateSyncState() {},
    },
    fetchImpl: async (url) => {
      if (url.endsWith('/_router/db-state')) {
        return new Response(JSON.stringify({ selectedMode: 'LEGACY', activeWriter: 'legacy' }), { status: 200 });
      }
      if (url.endsWith('/_router/db-mode')) {
        modeCalls += 1;
        if (modeCalls === 1) {
          return new Response(JSON.stringify({ ok: true, state: { selectedMode: 'LEGACY', activeWriter: 'legacy' } }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: false, error: 'RELEASE_FAILED_500' }), { status: 500 });
      }
      return new Response(JSON.stringify({ rows: [], maxSeq: 0, headSeq: 0, hasMore: false, sequences: {} }), { status: 200 });
    },
    onMaintenanceMode: async (f) => { maintHistoryRel.push(f); },
  });
  assert.equal(relFailRes.ok, false);
  assert.equal(relFailRes.restoredWriter, false);
  assert.equal(relFailRes.keepMaintenanceLocked, true);
  assert.deepEqual(maintHistoryRel, [true]);
});

test('server.js /api/admin/db-* routes fail closed without valid secret, reject non-legacy catchup, and accept Bearer/x-sync-key/x-api-key', async () => {
  process.env.DISABLE_BG_SYNC = '1';
  const prevApiKey = process.env.BACKEND_API_KEY;
  const prevRouterSecret = process.env.ROUTER_ADMIN_SECRET;
  const prevSyncSecret = process.env.ADMIN_SYNC_SECRET;
  const prevSyncApiKey = process.env.SYNC_API_KEY;
  const prevSupaKey = process.env.SUPABASE_KEY;
  const prevNodeRole = process.env.NODE_ROLE;

  delete process.env.BACKEND_API_KEY;
  delete process.env.ROUTER_ADMIN_SECRET;
  delete process.env.ADMIN_SYNC_SECRET;
  delete process.env.SYNC_API_KEY;
  delete process.env.SUPABASE_KEY;

  const { default: app } = await import('../../src/server.js');
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;

  try {
    // Fail-closed when NO secret env vars are set (both empty and non-empty Authorization/headers)
    const failClosed = await fetch(`http://127.0.0.1:${port}/api/admin/db-state-refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(failClosed.status, 401);

    const failClosedWithBearer = await fetch(`http://127.0.0.1:${port}/api/admin/db-state-refresh`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer some-token',
        'x-api-key': 'some-token',
        'x-sync-key': 'some-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    assert.equal(failClosedWithBearer.status, 401);

    process.env.BACKEND_API_KEY = 'admin_api_key_test';
    process.env.ROUTER_ADMIN_SECRET = 'router_secret_test';
    process.env.SUPABASE_KEY = 'supa_key_test';
    const expectedSyncKey = crypto.createHash('sha256').update('sumi-sync:supa_key_test').digest('hex');

    // Wrong key -> 401
    const wrongRes = await fetch(`http://127.0.0.1:${port}/api/admin/db-state-refresh`, {
      method: 'POST',
      headers: { Authorization: 'Bearer wrong', 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(wrongRes.status, 401);

    // Bearer ROUTER_ADMIN_SECRET -> 200 and applies pushed state cleanly
    const pushedState = {
      selectedMode: 'TUF',
      effectiveSource: 'tuf',
      activeWriter: 'tuf',
      writerEpoch: 9,
      syncLock: null,
      syncWatermarks: { legacy: 10, tuf: 20, supa: 15 },
      updatedAt: new Date().toISOString(),
    };
    const bearerRes = await fetch(`http://127.0.0.1:${port}/api/admin/db-state-refresh`, {
      method: 'POST',
      headers: { Authorization: 'Bearer router_secret_test', 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: pushedState }),
    });
    assert.equal(bearerRes.status, 200);
    const bearerJson = await bearerRes.json();
    assert.equal(bearerJson.ok, true);
    assert.equal(bearerJson.state.activeWriter, 'tuf');

    // x-sync-key accepted on /api/admin/db-state-refresh & x-api-key accepted
    const syncKeyRes = await fetch(`http://127.0.0.1:${port}/api/admin/db-state-refresh`, {
      method: 'POST',
      headers: { 'x-sync-key': expectedSyncKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: pushedState }),
    });
    assert.equal(syncKeyRes.status, 200);

    const apiKeyRes = await fetch(`http://127.0.0.1:${port}/api/admin/db-state-refresh`, {
      method: 'POST',
      headers: { 'x-api-key': 'admin_api_key_test', 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: pushedState }),
    });
    assert.equal(apiKeyRes.status, 200);

    // /api/admin/db-sync-now and /api/admin/db-catchup also fail closed without valid secret
    const unauthSyncNow = await fetch(`http://127.0.0.1:${port}/api/admin/db-sync-now`, { method: 'POST' });
    assert.equal(unauthSyncNow.status, 401);
    const unauthCatchup = await fetch(`http://127.0.0.1:${port}/api/admin/db-catchup`, { method: 'POST' });
    assert.equal(unauthCatchup.status, 401);

    // Important 2: POST /api/admin/db-catchup rejects non-legacy roles with 400
    process.env.NODE_ROLE = 'tuf';
    const tufCatchupRes = await fetch(`http://127.0.0.1:${port}/api/admin/db-catchup`, {
      method: 'POST',
      headers: { 'x-api-key': 'admin_api_key_test', 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(tufCatchupRes.status, 400);
    const tufCatchupJson = await tufCatchupRes.json();
    assert.equal(tufCatchupJson.error, 'CATCHUP_REQUIRES_LEGACY_ROLE');

    // /health exposes safe db & db_sync telemetry without leaking secrets
    const healthRes = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(healthRes.status, 200);
    const healthText = await healthRes.text();
    assert.equal(healthText.includes('supa_key_test'), false);
    assert.equal(healthText.includes('router_secret_test'), false);
    const healthJson = JSON.parse(healthText);
    assert.ok(healthJson.db && 'activeWriter' in healthJson.db);
    assert.ok(healthJson.db_sync && 'nodeRole' in healthJson.db_sync);
  } finally {
    stopDbSyncLoops();
    if (prevApiKey === undefined) delete process.env.BACKEND_API_KEY;
    else process.env.BACKEND_API_KEY = prevApiKey;
    if (prevRouterSecret === undefined) delete process.env.ROUTER_ADMIN_SECRET;
    else process.env.ROUTER_ADMIN_SECRET = prevRouterSecret;
    if (prevSyncSecret === undefined) delete process.env.ADMIN_SYNC_SECRET;
    else process.env.ADMIN_SYNC_SECRET = prevSyncSecret;
    if (prevSyncApiKey === undefined) delete process.env.SYNC_API_KEY;
    else process.env.SYNC_API_KEY = prevSyncApiKey;
    if (prevSupaKey === undefined) delete process.env.SUPABASE_KEY;
    else process.env.SUPABASE_KEY = prevSupaKey;
    if (prevNodeRole === undefined) delete process.env.NODE_ROLE;
    else process.env.NODE_ROLE = prevNodeRole;
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
});

test('scheduleImmediateMirror debounces rapid local writes into a single async run without hanging process', async () => {
  stopDbSyncLoops();
  let runs = 0;
  await new Promise((resolve) => {
    const opts = {
      debounceMs: 30,
      runFn: async () => {
        runs += 1;
        if (runs === 1) resolve();
        return { ok: true };
      },
    };
    scheduleImmediateMirror(opts);
    scheduleImmediateMirror(opts);
    scheduleImmediateMirror(opts);
  });
  assert.equal(runs, 1);
  stopDbSyncLoops();
});
