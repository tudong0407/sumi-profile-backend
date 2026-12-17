import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import {
  shouldAllowWriteRequest,
  createPostgrestProxyServer,
  setMaintenanceMode,
} from '../../scripts/postgrest_proxy.mjs';
import {
  EXCLUDED_SYNC_TABLE_SET,
  SECONDARY_UNIQUE_COLS_BY_TABLE,
  PARTIAL_UNIQUE_INDEXES_BY_TABLE,
  tableHasSecondaryOrPartialUnique,
  deduplicateSyncChanges,
  chunkSyncChangesByByteBudget,
  filterStaleRemoteChanges,
  planCrashTailRevertAndReplay,
  createLocalPgStore,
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

test('deduplicateSyncChanges keeps I -> D -> I final insert on non-unique tables and preserves composite PK order independence', () => {
  const out = deduplicateSyncChanges([
    { seq: 10, table_name: 'user_frames', op: 'I', pk_json: { user_id: '5', frame_id: 'gold' }, row_json: { source: 'shop' } },
    { seq: 11, table_name: 'user_frames', op: 'D', pk_json: { frame_id: 'gold', user_id: '5' }, row_json: null },
    { seq: 12, table_name: 'user_frames', op: 'I', pk_json: { user_id: '5', frame_id: 'gold' }, row_json: { source: 'event' } },
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].op, 'I');
  assert.equal(out[0].row_json.source, 'event');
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
  let remoteActiveWriter = 'tuf';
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
      return {
        activeWriter: remoteActiveWriter,
        writerEpoch: remoteActiveWriter === 'legacy' ? 3 : 1,
        syncLock: null,
      };
    },
  });
  await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
  const port = proxy.address().port;

  try {
    // 1. Wrong activeWriter rejects POST with 503 NOT_ACTIVE_WRITER even after live DO confirmation
    const blocked = await fetch(`http://127.0.0.1:${port}/rest/v1/users`, {
      method: 'POST',
      headers: { apikey: 'proxy_secret_key', 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: '1' }),
    });
    assert.equal(blocked.status, 503);
    const blockedJson = await blocked.json();
    assert.equal(blockedJson.error, 'NOT_ACTIVE_WRITER');
    assert.equal(refreshed, 1);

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
    remoteActiveWriter = 'legacy';
    const okCtrl = await fetch(`http://127.0.0.1:${port}/_sync/control`, {
      method: 'POST',
      headers: { apikey: 'proxy_secret_key', 'Content-Type': 'application/json' },
      body: JSON.stringify({ maintenanceSyncing: false, refreshDbState: true }),
    });
    assert.equal(okCtrl.status, 200);
    assert.equal(refreshed, 2);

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
    supabaseKey: 'test_supa_key',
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

test('Final Review Critical #1 (JS): TUF->SUPA sends p_record_log + tufMirroredToSupa watermark, Ledger Minor #18, and TUF_UNMIRRORED_TAIL_UNREACHABLE', async () => {
  // 1. TUF mirror to SUPA passes p_record_log=true, p_origin_node='tuf', and sets tufMirroredToSupa watermark
  const tufState = { last_push_seq: { supa: 40 }, meta: {} };
  const tufRows = [
    { seq: 41, table_name: 'users', op: 'U', pk_json: { user_id: '1' }, row_json: { exp: 999 }, origin_node: 'tuf' },
  ];
  const supaPushPayloads = [];
  const watermarkPayloads = [];

  const tufStore = {
    async acquireAdvisoryLock() { return true; },
    async releaseAdvisoryLock() {},
    async readSyncState() { return JSON.parse(JSON.stringify(tufState)); },
    async updateSyncState(patch) {
      if (patch.last_push_seq) tufState.last_push_seq = { ...tufState.last_push_seq, ...patch.last_push_seq };
    },
    async pullLocalChanges(afterSeq) {
      return { rows: tufRows.filter((r) => r.seq > afterSeq), headSeq: 41, sequences: {} };
    },
    async close() {},
  };

  const tufRes = await runImmediateMirror({
    nodeRole: 'tuf',
    controlState: { selectedMode: 'LEGACY', activeWriter: 'tuf', effectiveSource: 'tuf' },
    targetUrls: { supa: 'https://supa.example.co' },
    supabaseKey: 'k',
    routerUrl: 'https://api.thodong.com',
    routerAdminSecret: 'r',
    localStore: tufStore,
    fetchImpl: async (url, init = {}) => {
      const body = JSON.parse(init.body);
      if (url.includes('/_router/db-mode')) {
        watermarkPayloads.push(body);
        return new Response(JSON.stringify({ ok: true, state: { syncWatermarks: body.syncWatermarks } }), { status: 200 });
      }
      supaPushPayloads.push(body);
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    },
  });
  assert.equal(tufRes.ok, true);
  assert.equal(supaPushPayloads.length, 1);
  assert.equal(supaPushPayloads[0].p_record_log, true);
  assert.equal(supaPushPayloads[0].p_origin_node, 'tuf');
  assert.equal(watermarkPayloads[0].syncWatermarks.tuf, 41);
  assert.equal(watermarkPayloads[0].syncWatermarks.tufMirroredToSupa, 41);

  // When TUF -> SUPA fails, tufMirroredToSupa is NOT advanced
  const tufRowsFail = [
    ...tufRows,
    { seq: 42, table_name: 'users', op: 'U', pk_json: { user_id: '1' }, row_json: { exp: 1001 }, origin_node: 'tuf' },
  ];
  const watermarkOnFail = [];
  const tufFailRes = await runImmediateMirror({
    nodeRole: 'tuf',
    controlState: { selectedMode: 'LEGACY', activeWriter: 'tuf', effectiveSource: 'tuf' },
    targetUrls: { supa: 'https://supa.example.co' },
    supabaseKey: 'k',
    routerUrl: 'https://api.thodong.com',
    routerAdminSecret: 'r',
    localStore: {
      ...tufStore,
      async pullLocalChanges(afterSeq) {
        return { rows: tufRowsFail.filter((r) => r.seq > afterSeq), headSeq: 42, sequences: {} };
      },
    },
    fetchImpl: async (url, init = {}) => {
      const body = JSON.parse(init.body);
      if (url.includes('/_router/db-mode')) {
        watermarkOnFail.push(body);
        return new Response(JSON.stringify({ ok: true, state: { syncWatermarks: body.syncWatermarks } }), { status: 200 });
      }
      return new Response('down', { status: 503 });
    },
  });
  assert.equal(tufFailRes.ok, false);
  assert.equal(watermarkOnFail[0].syncWatermarks.tuf, 42);
  assert.equal(watermarkOnFail[0].syncWatermarks.tufMirroredToSupa, undefined);

  // 2. Ledger Minor #18: remoteActiveWriter='supa' but 'supa' omitted from targets -> fail keeping maintenance locked
  const maintMissingTarget = [];
  const missingRes = await runLegacyStartupCatchup({
    targets: { tuf: 'http://tuf.local:5435' },
    supabaseKey: 'k',
    routerUrl: 'https://api.thodong.com',
    routerAdminSecret: 'r',
    localStore: {
      async acquireAdvisoryLock() { return true; },
      async releaseAdvisoryLock() {},
      async readSyncState() { return { last_push_seq: {}, meta: {} }; },
    },
    fetchImpl: async (url) => {
      if (url.endsWith('/_router/db-state')) {
        return new Response(JSON.stringify({ selectedMode: 'LEGACY', activeWriter: 'supa', effectiveSource: 'supa' }), { status: 200 });
      }
      if (url.endsWith('/_router/db-mode')) {
        return new Response(JSON.stringify({ ok: true, state: { selectedMode: 'LEGACY', activeWriter: 'supa' } }), { status: 200 });
      }
      return new Response(JSON.stringify({ rows: [], maxSeq: 0, headSeq: 0, hasMore: false, sequences: {} }), { status: 200 });
    },
    onMaintenanceMode: async (f) => { maintMissingTarget.push(f); },
  });
  assert.equal(missingRes.ok, false);
  assert.equal(missingRes.keepMaintenanceLocked, true);
  assert.match(missingRes.error, /AUTHORITATIVE_WRITER_SUPA_PULL_FAILED/);
  assert.deepEqual(maintMissingTarget, [true]);

  // 3. Defense-in-depth: TUF offline while SUPA is activeWriter & tufMirroredToSupa < tufWatermark -> block with TUF_UNMIRRORED_TAIL_UNREACHABLE
  const maintBlocked = [];
  const blockedRes = await runLegacyStartupCatchup({
    targets: { tuf: 'http://tuf.local:5435', supa: 'https://supa.cloud' },
    supabaseKey: 'k',
    routerUrl: 'https://api.thodong.com',
    routerAdminSecret: 'r',
    localStore: {
      async acquireAdvisoryLock() { return true; },
      async releaseAdvisoryLock() {},
      async readSyncState() { return { last_push_seq: { tuf: 10, supa: 10 }, meta: { remote_cursors: { tuf: 50, supa: 20 } } }; },
    },
    fetchImpl: async (url) => {
      if (url.endsWith('/_router/db-state')) {
        return new Response(
          JSON.stringify({
            selectedMode: 'LEGACY',
            activeWriter: 'supa',
            effectiveSource: 'supa',
            syncWatermarks: { legacy: 10, tuf: 60, supa: 20, tufMirroredToSupa: 55 },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/_router/db-mode')) {
        return new Response(
          JSON.stringify({
            ok: true,
            state: {
              selectedMode: 'LEGACY',
              activeWriter: 'supa',
              syncWatermarks: { legacy: 10, tuf: 60, supa: 20, tufMirroredToSupa: 55 },
            },
          }),
          { status: 200 },
        );
      }
      if (url.startsWith('http://tuf.local:5435')) throw new Error('TUF_OFFLINE');
      return new Response(JSON.stringify({ rows: [], maxSeq: 20, headSeq: 20, hasMore: false, sequences: {} }), { status: 200 });
    },
    onMaintenanceMode: async (f) => { maintBlocked.push(f); },
  });
  assert.equal(blockedRes.ok, false);
  assert.equal(blockedRes.error, 'TUF_UNMIRRORED_TAIL_UNREACHABLE');
  assert.equal(blockedRes.keepMaintenanceLocked, true);
  assert.deepEqual(maintBlocked, [true]);

  // When tufMirroredToSupa >= tufWatermark, Legacy catches up cleanly from SUPA even with TUF offline
  const maintOk = [];
  const okCatchup = await runLegacyStartupCatchup({
    targets: { tuf: 'http://tuf.local:5435', supa: 'https://supa.cloud' },
    supabaseKey: 'k',
    routerUrl: 'https://api.thodong.com',
    routerAdminSecret: 'r',
    localStore: {
      async acquireAdvisoryLock() { return true; },
      async releaseAdvisoryLock() {},
      async readSyncState() { return { last_push_seq: { tuf: 10, supa: 10 }, meta: { remote_cursors: { tuf: 50, supa: 20 } } }; },
      async pullLocalChanges() { return { rows: [], headSeq: 10, sequences: {} }; },
      async applyLocalSync() { return { ok: true }; },
      async updateSyncState() {},
    },
    fetchImpl: async (url) => {
      if (url.endsWith('/_router/db-state')) {
        return new Response(
          JSON.stringify({
            selectedMode: 'LEGACY',
            activeWriter: 'supa',
            effectiveSource: 'supa',
            syncWatermarks: { legacy: 10, tuf: 60, supa: 25, tufMirroredToSupa: 60 },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/_router/db-mode')) {
        return new Response(JSON.stringify({ ok: true, state: { selectedMode: 'LEGACY', activeWriter: 'legacy' } }), { status: 200 });
      }
      if (url.startsWith('http://tuf.local:5435')) throw new Error('TUF_OFFLINE');
      return new Response(JSON.stringify({ rows: [], maxSeq: 25, headSeq: 25, hasMore: false, sequences: {} }), { status: 200 });
    },
    onMaintenanceMode: async (f) => { maintOk.push(f); },
  });
  assert.equal(okCatchup.ok, true);
  assert.deepEqual(maintOk, [true, false]);
});

test('Final Review Critical #2 & Important #4: postgrest_proxy single-flight throttled DO refresh, epoch monotonicity, and isolated default state', async () => {
  const upstream = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  const upPort = upstream.address().port;

  let proxyA;
  let proxyB;
  let proxyTuf;
  let proxyBlocked;
  try {
    // 1. Two proxy instances without initialState MUST NOT share defaultRuntimeState
    proxyA = createPostgrestProxyServer({ expectedKey: 'k', upstreamHost: '127.0.0.1', upstreamPort: upPort, nodeRole: 'legacy' });
    proxyB = createPostgrestProxyServer({ expectedKey: 'k', upstreamHost: '127.0.0.1', upstreamPort: upPort, nodeRole: 'legacy' });
    setMaintenanceMode(true, proxyA);
    assert.equal(proxyA.getRuntimeState().maintenanceSyncing, true);
    assert.equal(proxyB.getRuntimeState().maintenanceSyncing, false);

    // 2. writerEpoch monotonicity & updatedAt tie-breaker
    proxyB.setControlState({
      activeWriter: 'tuf',
      effectiveSource: 'tuf',
      writerEpoch: 5,
      updatedAt: '2026-12-03T12:00:10.000Z',
    });
    // Lower epoch rejected
    proxyB.setControlState({
      activeWriter: 'legacy',
      effectiveSource: 'legacy',
      writerEpoch: 4,
      updatedAt: '2026-12-03T12:05:00.000Z',
    });
    assert.equal(proxyB.getRuntimeState().activeWriter, 'tuf');
    assert.equal(proxyB.getRuntimeState().writerEpoch, 5);
    // Same epoch with older updatedAt rejected
    proxyB.setControlState({
      activeWriter: 'legacy',
      effectiveSource: 'legacy',
      writerEpoch: 5,
      updatedAt: '2026-12-03T11:59:59.000Z',
    });
    assert.equal(proxyB.getRuntimeState().activeWriter, 'tuf');

    // 3. Single-flight refresh allows concurrent TUF failover writes instead of bouncing with 503
    let tufRefreshCalls = 0;
    let clockMs = 1000;
    proxyTuf = createPostgrestProxyServer({
      expectedKey: 'k',
      upstreamHost: '127.0.0.1',
      upstreamPort: upPort,
      nodeRole: 'tuf',
      initialState: { activeWriter: 'legacy', writerEpoch: 1, maintenanceSyncing: false },
      now: () => clockMs,
      onStateRefreshRequested: async () => {
        tufRefreshCalls += 1;
        await new Promise((r) => setTimeout(r, 25));
        return { activeWriter: 'tuf', effectiveSource: 'tuf', writerEpoch: 2, syncLock: null };
      },
    });
    await new Promise((r) => proxyTuf.listen(0, '127.0.0.1', r));
    const tufPort = proxyTuf.address().port;

    // 4. Throttled refresh (at most 1 per 500ms) when DO confirms still NOT active writer
    let legacyRefreshCalls = 0;
    proxyBlocked = createPostgrestProxyServer({
      expectedKey: 'k',
      upstreamHost: '127.0.0.1',
      upstreamPort: upPort,
      nodeRole: 'legacy',
      initialState: { activeWriter: 'tuf', writerEpoch: 2, maintenanceSyncing: false },
      now: () => clockMs,
      onStateRefreshRequested: async () => {
        legacyRefreshCalls += 1;
        return { activeWriter: 'tuf', effectiveSource: 'tuf', writerEpoch: 2, syncLock: null };
      },
    });
    await new Promise((r) => proxyBlocked.listen(0, '127.0.0.1', r));
    const blockedPort = proxyBlocked.address().port;

    const [w1, w2] = await Promise.all([
      fetch(`http://127.0.0.1:${tufPort}/rest/v1/users`, {
        method: 'POST',
        headers: { apikey: 'k', 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: '1' }),
      }),
      fetch(`http://127.0.0.1:${tufPort}/rest/v1/users`, {
        method: 'POST',
        headers: { apikey: 'k', 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: '2' }),
      }),
    ]);
    assert.equal(w1.status, 201);
    assert.equal(w2.status, 201);
    assert.equal(tufRefreshCalls, 1);

    // Burst of blocked requests within <500ms triggers only 1 refresh
    const b1 = await fetch(`http://127.0.0.1:${blockedPort}/rest/v1/users`, {
      method: 'POST',
      headers: { apikey: 'k', 'Content-Type': 'application/json' },
      body: '{}',
    });
    clockMs += 100;
    const b2 = await fetch(`http://127.0.0.1:${blockedPort}/rest/v1/users`, {
      method: 'POST',
      headers: { apikey: 'k', 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(b1.status, 503);
    assert.equal(b2.status, 503);
    assert.equal(legacyRefreshCalls, 1);

    clockMs += 600;
    const b3 = await fetch(`http://127.0.0.1:${blockedPort}/rest/v1/users`, {
      method: 'POST',
      headers: { apikey: 'k', 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(b3.status, 503);
    assert.equal(legacyRefreshCalls, 2);
  } finally {
    proxyA?.closeAllConnections?.();
    proxyB?.closeAllConnections?.();
    proxyTuf?.closeAllConnections?.();
    proxyBlocked?.closeAllConnections?.();
    upstream.closeAllConnections?.();
    proxyA?.close();
    proxyB?.close();
    proxyTuf?.close();
    proxyBlocked?.close();
    upstream.close();
  }
});

test('Final Review Critical #3 & Important #1 & #6: cross-source seq re-indexing, handoff tail pull before unlock, and peer reinstall cursor reset', async () => {
  // 1. Critical #3 + Important #1: cross-source high-TUF/low-SUPA seq re-indexing + handoff tail window ordering
  const callTimeline = [];
  const appliedBatches = [];
  const crossPushPayloads = [];
  const localState = {
    last_push_seq: { tuf: 100, supa: 100 },
    meta: { remote_cursors: { tuf: 499, supa: 11 } },
  };
  let tufPullCalls = 0;

  const mockStore = {
    async acquireAdvisoryLock() { return true; },
    async releaseAdvisoryLock() {},
    async readSyncState() { return JSON.parse(JSON.stringify(localState)); },
    async updateSyncState(patch) {
      if (patch.last_push_seq) localState.last_push_seq = { ...localState.last_push_seq, ...patch.last_push_seq };
      if (patch.meta) localState.meta = { ...localState.meta, ...patch.meta };
    },
    async pullLocalChanges() { return { rows: [], headSeq: 100, sequences: {} }; },
    async applyLocalSync(arg) {
      callTimeline.push(`applyLocalSync:${arg.changes.length}`);
      appliedBatches.push(arg);
      return { ok: true };
    },
    async close() {},
  };

  const res = await runLegacyStartupCatchup({
    targets: { tuf: 'http://tuf.local:5435', supa: 'https://supa.cloud' },
    tufAdminUrl: 'https://tuf-admin.local',
    supabaseKey: 'k',
    routerUrl: 'https://api.thodong.com',
    routerAdminSecret: 'r',
    localStore: mockStore,
    onMaintenanceMode: async (flag) => {
      callTimeline.push(`maintenance:${flag}`);
    },
    fetchImpl: async (url, init = {}) => {
      const body = init.body ? JSON.parse(init.body) : {};
      if (url.endsWith('/_router/db-state')) {
        return new Response(JSON.stringify({ selectedMode: 'LEGACY', activeWriter: 'tuf', effectiveSource: 'tuf' }), { status: 200 });
      }
      if (url.endsWith('/_router/db-mode')) {
        callTimeline.push(`db-mode:${body.action}`);
        return new Response(
          JSON.stringify({
            ok: true,
            state: {
              selectedMode: 'LEGACY',
              activeWriter: body.action === 'releaseLock' ? 'legacy' : 'tuf',
              effectiveSource: body.action === 'releaseLock' ? 'legacy' : 'tuf',
              writerEpoch: body.action === 'releaseLock' ? 3 : 2,
            },
          }),
          { status: 200 },
        );
      }
      if (url === 'https://tuf-admin.local/api/admin/db-state-refresh') {
        callTimeline.push('tufAdminRefresh');
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.startsWith('http://tuf.local:5435/rest/v1/rpc/rpc_sumi_sync_pull')) {
        tufPullCalls += 1;
        callTimeline.push(`tufPull:${body.p_after_seq}`);
        if (tufPullCalls === 1) {
          return new Response(
            JSON.stringify({
              rows: [
                {
                  seq: 500,
                  table_name: 'user_shop_staff',
                  op: 'D',
                  pk_json: { shop_id: 1, slot_pos: 1 },
                  row_json: null,
                  created_at: '2026-12-03T10:00:01.000Z',
                },
              ],
              maxSeq: 500,
              headSeq: 500,
              hasMore: false,
              sequences: {},
            }),
            { status: 200 },
          );
        }
        // Tail pull straggler written right before TUF got fenced
        return new Response(
          JSON.stringify({
            rows: [
              {
                seq: 501,
                table_name: 'users',
                op: 'U',
                pk_json: { user_id: 'u1' },
                row_json: { user_id: 'u1', exp: 888 },
                created_at: '2026-12-03T10:06:00.000Z',
              },
            ],
            maxSeq: 501,
            headSeq: 501,
            hasMore: false,
            sequences: { user_pets_pet_id_seq: 1999 },
          }),
          { status: 200 },
        );
      }
      if (url.startsWith('https://supa.cloud/rest/v1/rpc/rpc_sumi_sync_pull')) {
        callTimeline.push(`supaPull:${body.p_after_seq}`);
        if (body.p_after_seq < 12) {
          return new Response(
            JSON.stringify({
              rows: [
                {
                  seq: 12,
                  table_name: 'user_shop_staff',
                  op: 'I',
                  pk_json: { shop_id: 1, slot_pos: 2 },
                  row_json: { shop_id: 1, slot_pos: 2, pet_id: 99 },
                  created_at: '2026-12-03T10:05:00.000Z',
                },
              ],
              maxSeq: 12,
              headSeq: 12,
              hasMore: false,
              sequences: {},
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ rows: [], maxSeq: 12, headSeq: 12, hasMore: false, sequences: {} }), { status: 200 });
      }
      if (url.includes('/rest/v1/rpc/rpc_sumi_sync_apply')) {
        crossPushPayloads.push({ url, body });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    },
  });

  assert.equal(res.ok, true);
  // Critical #3: Bulk apply re-indexes seq monotonically 1..N (D before I regardless of raw seq 500 vs 12)
  assert.deepEqual(
    appliedBatches[0].changes.map((c) => ({ op: c.op, seq: c.seq })),
    [
      { op: 'D', seq: 1 },
      { op: 'I', seq: 2 },
    ],
  );
  // Cross-converge also re-indexes seq monotonically 1..M
  assert.ok(crossPushPayloads.length >= 2);
  for (const push of crossPushPayloads) {
    assert.deepEqual(push.body.p_changes.map((c) => c.seq), push.body.p_changes.map((_, idx) => idx + 1));
  }

  // Important #1: Tail straggler applied and maintenance=false ONLY happens AFTER tail apply
  assert.equal(appliedBatches.length, 2);
  assert.equal(appliedBatches[1].changes[0].seq, 1);
  assert.equal(appliedBatches[1].changes[0].row_json.exp, 888);
  assert.equal(appliedBatches[1].sequences.user_pets_pet_id_seq, 1999);
  assert.equal(localState.meta.remote_cursors.tuf, 501);
  assert.equal(localState.meta.remote_cursors.supa, 12);

  const releaseIdx = callTimeline.indexOf('db-mode:releaseLock');
  const notifyIdx = callTimeline.indexOf('tufAdminRefresh');
  const tailPullIdx = callTimeline.indexOf('tufPull:500');
  const tailApplyIdx = callTimeline.lastIndexOf('applyLocalSync:1');
  const unlockIdx = callTimeline.indexOf('maintenance:false');
  assert.ok(releaseIdx !== -1 && notifyIdx > releaseIdx && tailPullIdx > notifyIdx && tailApplyIdx > tailPullIdx && unlockIdx > tailApplyIdx);

  // 2. Important #6 (JS): When peer headSeq < afterSeq (peer DB reinstalled), pullAllRemoteChanges resets afterSeq to 0
  const pullSeqArgs = [];
  const resetState = { last_push_seq: { tuf: 10 }, meta: { remote_cursors: { tuf: 500 } } };
  const appliedAfterReset = [];
  const resetRes = await runLegacyStartupCatchup({
    targets: { tuf: 'http://tuf.local:5435' },
    supabaseKey: 'k',
    routerUrl: 'https://api.thodong.com',
    routerAdminSecret: 'r',
    localStore: {
      async acquireAdvisoryLock() { return true; },
      async releaseAdvisoryLock() {},
      async readSyncState() { return JSON.parse(JSON.stringify(resetState)); },
      async updateSyncState(patch) {
        if (patch.last_push_seq) resetState.last_push_seq = { ...resetState.last_push_seq, ...patch.last_push_seq };
        if (patch.meta) resetState.meta = { ...resetState.meta, ...patch.meta };
      },
      async pullLocalChanges() { return { rows: [], headSeq: 10, sequences: {} }; },
      async applyLocalSync(arg) { appliedAfterReset.push(arg); return { ok: true }; },
    },
    fetchImpl: async (url, init = {}) => {
      const body = init.body ? JSON.parse(init.body) : {};
      if (url.endsWith('/_router/db-state')) {
        return new Response(JSON.stringify({ selectedMode: 'LEGACY', activeWriter: 'tuf', effectiveSource: 'tuf' }), { status: 200 });
      }
      if (url.endsWith('/_router/db-mode')) {
        return new Response(JSON.stringify({ ok: true, state: { selectedMode: 'LEGACY', activeWriter: 'legacy' } }), { status: 200 });
      }
      if (url.includes('rpc_sumi_sync_pull')) {
        pullSeqArgs.push(body.p_after_seq);
        if (body.p_after_seq === 500) {
          return new Response(JSON.stringify({ rows: [], maxSeq: 500, headSeq: 12, hasMore: false, sequences: {} }), { status: 200 });
        }
        if (body.p_after_seq === 0) {
          return new Response(
            JSON.stringify({
              rows: [{ seq: 12, table_name: 'users', op: 'U', pk_json: { user_id: '1' }, row_json: { exp: 444 } }],
              maxSeq: 12,
              headSeq: 12,
              hasMore: false,
              sequences: {},
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ rows: [], maxSeq: 12, headSeq: 12, hasMore: false, sequences: {} }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    },
  });
  assert.equal(resetRes.ok, true);
  assert.equal(pullSeqArgs[0], 500);
  assert.equal(pullSeqArgs[1], 0);
  assert.equal(appliedAfterReset[0].changes[0].row_json.exp, 444);
  assert.equal(resetState.meta.remote_cursors.tuf, 12);

  // 3. Important #6 (PS1): setup_legacy_local_supa.ps1 gates [6b/7] afterSeq probe on fresh Cloud export
  const ps1Text = fs.readFileSync('scripts/setup_legacy_local_supa.ps1', 'utf8');
  assert.match(ps1Text, /\$ExportedFreshCloud\s*=\s*\$false/);
  assert.match(ps1Text, /SUMI_EXPORTED_FRESH_CLOUD/);
  assert.match(ps1Text, /last_push_seq\?\.supa/);
});

test('Task 2: SECONDARY_UNIQUE_COLS_BY_TABLE & PARTIAL_UNIQUE_INDEXES_BY_TABLE split unconditional vs partial uniques, deduplicateSyncChanges preserves D->I and firstVacateSeq ordering, and TUF->SUPA enriches origin_seq/created_at', async () => {
  // 1. Unconditional vs partial-unique tables registered separately
  assert.equal(SECONDARY_UNIQUE_COLS_BY_TABLE.explorer_expeditions, undefined);
  assert.equal(SECONDARY_UNIQUE_COLS_BY_TABLE.user_roles, undefined);
  assert.equal(SECONDARY_UNIQUE_COLS_BY_TABLE.user_pets, undefined);
  assert.equal(SECONDARY_UNIQUE_COLS_BY_TABLE.user_pet_items, undefined);
  assert.deepEqual(SECONDARY_UNIQUE_COLS_BY_TABLE.user_domains, [['user_id', 'entity_kind', 'entity_id']]);

  assert.deepEqual(PARTIAL_UNIQUE_INDEXES_BY_TABLE.explorer_expeditions.map((r) => r.cols), [['user_id']]);
  assert.equal(PARTIAL_UNIQUE_INDEXES_BY_TABLE.explorer_expeditions[0].matches({ status: 'active' }), true);
  assert.equal(PARTIAL_UNIQUE_INDEXES_BY_TABLE.explorer_expeditions[0].matches({ status: 'claimed' }), false);

  assert.deepEqual(PARTIAL_UNIQUE_INDEXES_BY_TABLE.user_domains.map((r) => r.cols), [
    ['user_id', 'entity_kind'],
    ['entity_kind', 'entity_id'],
    ['user_id', 'entity_id'],
  ]);
  assert.equal(PARTIAL_UNIQUE_INDEXES_BY_TABLE.user_domains[0].matches({ is_equipped: true }), true);
  assert.equal(PARTIAL_UNIQUE_INDEXES_BY_TABLE.user_domains[0].matches({ is_equipped: false }), false);
  assert.equal(PARTIAL_UNIQUE_INDEXES_BY_TABLE.user_domains[1].matches({ is_unique: true }), true);
  assert.equal(PARTIAL_UNIQUE_INDEXES_BY_TABLE.user_domains[1].matches({ is_unique: false }), false);
  assert.equal(PARTIAL_UNIQUE_INDEXES_BY_TABLE.user_domains[2].matches({ is_signature_domain: true, entity_id: 'dom_x' }), true);
  assert.equal(PARTIAL_UNIQUE_INDEXES_BY_TABLE.user_domains[2].matches({ is_signature_domain: false, entity_id: 'sig_domain_nu_so' }), true);
  assert.equal(PARTIAL_UNIQUE_INDEXES_BY_TABLE.user_domains[2].matches({ is_signature_domain: false, entity_id: 'domain_mythic_1' }), false);

  assert.deepEqual(PARTIAL_UNIQUE_INDEXES_BY_TABLE.user_pets.map((r) => r.cols), [['pet_type']]);
  assert.equal(PARTIAL_UNIQUE_INDEXES_BY_TABLE.user_pets[0].matches({ is_unique: true }), true);
  assert.equal(PARTIAL_UNIQUE_INDEXES_BY_TABLE.user_pets[0].matches({ is_unique: false }), false);

  assert.deepEqual(PARTIAL_UNIQUE_INDEXES_BY_TABLE.user_pet_items.map((r) => r.cols), [['item_id'], ['user_id', 'item_id']]);
  assert.equal(PARTIAL_UNIQUE_INDEXES_BY_TABLE.user_pet_items[0].matches({ is_unique: true }), true);
  assert.equal(PARTIAL_UNIQUE_INDEXES_BY_TABLE.user_pet_items[0].matches({ is_unique: false }), false);
  assert.equal(PARTIAL_UNIQUE_INDEXES_BY_TABLE.user_pet_items[1].matches({ item_id: 'sig_weapon_cuu_vi_hong_ho' }), true);
  assert.equal(PARTIAL_UNIQUE_INDEXES_BY_TABLE.user_pet_items[1].matches({ item_id: 'weapon_unique_1' }), false);

  assert.deepEqual(PARTIAL_UNIQUE_INDEXES_BY_TABLE.user_roles.map((r) => r.cols), [['user_id', 'equipped_slot']]);
  assert.equal(PARTIAL_UNIQUE_INDEXES_BY_TABLE.user_roles[0].matches({ equipped_slot: 1 }), true);
  assert.equal(PARTIAL_UNIQUE_INDEXES_BY_TABLE.user_roles[0].matches({ equipped_slot: null }), false);

  assert.equal(tableHasSecondaryOrPartialUnique('user_shop_staff'), true);
  assert.equal(tableHasSecondaryOrPartialUnique('explorer_expeditions'), true);
  assert.equal(tableHasSecondaryOrPartialUnique('users'), false);

  // 2. D -> I on unique table keeps BOTH D and I in chronological order
  const dThenI = deduplicateSyncChanges([
    { seq: 10, table_name: 'user_shop_staff', op: 'D', pk_json: { shop_id: 5, slot_pos: 1 }, row_json: null },
    { seq: 11, table_name: 'user_shop_staff', op: 'I', pk_json: { shop_id: 5, slot_pos: 2 }, row_json: { pet_id: 11 } },
    { seq: 12, table_name: 'user_shop_staff', op: 'I', pk_json: { shop_id: 5, slot_pos: 1 }, row_json: { pet_id: 22 } },
  ]);
  assert.equal(dThenI.length, 3);
  assert.deepEqual(
    dThenI.map((r) => `${r.op}:${r.pk_json.slot_pos}`),
    ['D:1', 'I:2', 'I:1'],
  );

  // 3. firstVacateSeq keeps vacating row ordered BEFORE subsequent slot-claiming row even after later non-vacating updates
  const vacateOrdered = deduplicateSyncChanges([
    { seq: 101, table_name: 'user_domains', op: 'U', pk_json: { id: 'dom-old' }, row_json: { id: 'dom-old', user_id: 'u1', entity_kind: 'domain', is_equipped: false } },
    { seq: 102, table_name: 'user_domains', op: 'I', pk_json: { id: 'dom-new' }, row_json: { id: 'dom-new', user_id: 'u1', entity_kind: 'domain', is_equipped: true } },
    { seq: 103, table_name: 'user_domains', op: 'U', pk_json: { id: 'dom-old' }, row_json: { id: 'dom-old', user_id: 'u1', entity_kind: 'domain', quantity: 2 } },
  ]);
  assert.equal(vacateOrdered.length, 2);
  assert.deepEqual(
    vacateOrdered.map((r) => r.pk_json.id),
    ['dom-old', 'dom-new'],
  );
  assert.equal(vacateOrdered[0].row_json.quantity, 2);

  // 4. TUF -> SUPA push enriches origin_node, origin_seq, and preserves created_at
  const tufState = { last_push_seq: { supa: 0 }, meta: {} };
  const tufRows = [
    { seq: 77, table_name: 'users', op: 'U', pk_json: { user_id: '1' }, row_json: { exp: 50 }, created_at: '2026-12-04T08:00:00.000Z' },
  ];
  const pushed = [];
  await runImmediateMirror({
    nodeRole: 'tuf',
    controlState: { selectedMode: 'TUF', activeWriter: 'tuf', effectiveSource: 'tuf' },
    targetUrls: { supa: 'https://supa.example.co' },
    supabaseKey: 'k',
    routerAdminSecret: '',
    localStore: {
      async acquireAdvisoryLock() { return true; },
      async releaseAdvisoryLock() {},
      async readSyncState() { return JSON.parse(JSON.stringify(tufState)); },
      async updateSyncState(p) { if (p.last_push_seq) tufState.last_push_seq = { ...tufState.last_push_seq, ...p.last_push_seq }; },
      async pullLocalChanges(afterSeq) { return { rows: tufRows.filter((r) => r.seq > afterSeq), headSeq: 77, sequences: {} }; },
    },
    fetchImpl: async (_url, init) => {
      pushed.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    },
  });
  assert.equal(pushed[0].p_changes[0].origin_node, 'tuf');
  assert.equal(pushed[0].p_changes[0].origin_seq, 77);
  assert.equal(pushed[0].p_changes[0].created_at, '2026-12-04T08:00:00.000Z');
});

test('planCrashTailRevertAndReplay respects partial unique predicates and avoids false-positive reverts on inactive/unequipped/claimed rows', () => {
  const plan = planCrashTailRevertAndReplay({
    legacyTailChanges: [
      // Non-colliding rows (predicate is false)
      {
        seq: 10,
        table_name: 'user_pets',
        op: 'U',
        pk_json: { pet_id: 101 },
        row_json: { pet_id: 101, user_id: 'u1', pet_type: 'fox_common', is_active: false, is_unique: false },
      },
      {
        seq: 11,
        table_name: 'user_domains',
        op: 'U',
        pk_json: { id: 'dom-old' },
        row_json: { id: 'dom-old', user_id: 'u1', entity_kind: 'domain', entity_id: 'd_old', is_equipped: false, is_unique: false },
      },
      {
        seq: 12,
        table_name: 'explorer_expeditions',
        op: 'U',
        pk_json: { expedition_id: 201 },
        row_json: { expedition_id: 201, user_id: 'u1', status: 'claimed' },
      },
      {
        seq: 13,
        table_name: 'user_roles',
        op: 'U',
        pk_json: { id: 'role-old' },
        row_json: { id: 'role-old', user_id: 'u1', role_id: 'r1', equipped_slot: null },
      },
      // Genuine partial-unique collisions (predicate is true on both local tail and remote)
      {
        seq: 14,
        table_name: 'user_domains',
        op: 'U',
        pk_json: { id: 'dom-conflict' },
        row_json: { id: 'dom-conflict', user_id: 'u1', entity_kind: 'domain', entity_id: 'd_conflict', is_equipped: true, is_unique: false },
      },
      {
        seq: 15,
        table_name: 'explorer_expeditions',
        op: 'U',
        pk_json: { expedition_id: 202 },
        row_json: { expedition_id: 202, user_id: 'u1', status: 'active' },
      },
    ],
    remoteChanges: [
      {
        seq: 50,
        table_name: 'user_pets',
        op: 'I',
        pk_json: { pet_id: 901 },
        row_json: { pet_id: 901, user_id: 'u1', pet_type: 'dragon_common', is_active: true, is_unique: false },
      },
      {
        seq: 51,
        table_name: 'user_domains',
        op: 'I',
        pk_json: { id: 'dom-remote' },
        row_json: { id: 'dom-remote', user_id: 'u1', entity_kind: 'domain', entity_id: 'd_remote', is_equipped: true, is_unique: false },
      },
      {
        seq: 52,
        table_name: 'explorer_expeditions',
        op: 'I',
        pk_json: { expedition_id: 902 },
        row_json: { expedition_id: 902, user_id: 'u1', status: 'active' },
      },
      {
        seq: 53,
        table_name: 'user_roles',
        op: 'I',
        pk_json: { id: 'role-remote' },
        row_json: { id: 'role-remote', user_id: 'u1', role_id: 'r1', equipped_slot: 1 },
      },
    ],
  });

  assert.deepEqual(plan.revertLocalTailPks, []);
});

test('B-I1, B-I2, B-I5, B-I7, B-C3, B-M1, B-M5, B-M6: safe U replay, mythic owner index, firstVacateSeq re-claim reset, reindexed push, advisory pool release, crossConverge & pagination', async () => {
  // 1. B-I1: Pre-crash rows with lastOp === U on partial-unique tables are NOT deleted; hadInsert === true ARE deleted
  const bI1Plan = planCrashTailRevertAndReplay({
    legacyTailChanges: [
      { seq: 1, table_name: 'user_domains', op: 'U', pk_json: { id: 'dom-pre' }, row_json: { id: 'dom-pre', user_id: 'u1', entity_kind: 'domain', entity_id: 'd1', is_equipped: true } },
      { seq: 2, table_name: 'user_roles', op: 'U', pk_json: { id: 10 }, row_json: { id: 10, user_id: 'u1', equipped_slot: 1 } },
      { seq: 3, table_name: 'explorer_expeditions', op: 'U', pk_json: { expedition_id: 'exp-pre' }, row_json: { expedition_id: 'exp-pre', user_id: 'u1', status: 'active' } },
      { seq: 4, table_name: 'user_pets', op: 'U', pk_json: { pet_id: 500 }, row_json: { pet_id: 500, pet_type: 'uniq_fox', is_unique: true } },
      { seq: 5, table_name: 'user_domains', op: 'I', pk_json: { id: 'dom-new-crash' }, row_json: { id: 'dom-new-crash', user_id: 'u1', entity_kind: 'domain', entity_id: 'd_new', is_equipped: true } },
      { seq: 6, table_name: 'user_domains', op: 'U', pk_json: { id: 'dom-new-crash' }, row_json: { id: 'dom-new-crash', user_id: 'u1', entity_kind: 'domain', entity_id: 'd_new', is_equipped: true } },
    ],
    remoteChanges: [
      { seq: 10, table_name: 'user_domains', op: 'I', pk_json: { id: 'dom-rem' }, row_json: { id: 'dom-rem', user_id: 'u1', entity_kind: 'domain', entity_id: 'd2', is_equipped: true } },
      { seq: 11, table_name: 'user_roles', op: 'I', pk_json: { id: 20 }, row_json: { id: 20, user_id: 'u1', equipped_slot: 1 } },
      { seq: 12, table_name: 'explorer_expeditions', op: 'I', pk_json: { expedition_id: 'exp-rem' }, row_json: { expedition_id: 'exp-rem', user_id: 'u1', status: 'active' } },
      { seq: 13, table_name: 'user_pets', op: 'I', pk_json: { pet_id: 501 }, row_json: { pet_id: 501, pet_type: 'uniq_fox', is_unique: true } },
    ],
  });
  assert.deepEqual(bI1Plan.revertLocalTailPks, [
    { table_name: 'user_domains', pk_json: { id: 'dom-new-crash' }, op: 'I' },
  ]);

  // 2. B-I2: PARTIAL_UNIQUE_INDEXES_BY_TABLE.user_pet_items covers all 9 mythic owner item_ids
  const mythicIds = [
    'weapon_mythic_1', 'weapon_mythic_2', 'weapon_mythic_3',
    'gem_mythic_1', 'gem_mythic_2', 'gem_mythic_3',
    'soul_mythic_1', 'soul_mythic_2', 'soul_mythic_3',
  ];
  for (const itemId of mythicIds) {
    assert.equal(PARTIAL_UNIQUE_INDEXES_BY_TABLE.user_pet_items[0].matches({ item_id: itemId, is_unique: false }), true);
  }
  assert.equal(PARTIAL_UNIQUE_INDEXES_BY_TABLE.user_pet_items[0].matches({ item_id: 'weapon_common_1', is_unique: false }), false);

  // 3. B-I5: deduplicateSyncChanges clears sticky firstVacateSeq when row re-claims slot
  const reclaimOrdered = deduplicateSyncChanges([
    { seq: 101, table_name: 'user_domains', op: 'U', pk_json: { id: 'dom-A' }, row_json: { id: 'dom-A', user_id: 'u1', entity_kind: 'domain', is_equipped: false } },
    { seq: 102, table_name: 'user_domains', op: 'U', pk_json: { id: 'dom-B' }, row_json: { id: 'dom-B', user_id: 'u1', entity_kind: 'domain', is_equipped: false } },
    { seq: 103, table_name: 'user_domains', op: 'U', pk_json: { id: 'dom-A' }, row_json: { id: 'dom-A', user_id: 'u1', entity_kind: 'domain', is_equipped: true } },
  ]);
  assert.deepEqual(reclaimOrdered.map((r) => r.pk_json.id), ['dom-B', 'dom-A']);

  const slotReclaimOrdered = deduplicateSyncChanges([
    { seq: 201, table_name: 'user_roles', op: 'U', pk_json: { id: 'r-A' }, row_json: { id: 'r-A', equipped_slot: null } },
    { seq: 202, table_name: 'user_roles', op: 'U', pk_json: { id: 'r-B' }, row_json: { id: 'r-B', equipped_slot: null } },
    { seq: 203, table_name: 'user_roles', op: 'U', pk_json: { id: 'r-A' }, row_json: { id: 'r-A', equipped_slot: 1 } },
  ]);
  assert.deepEqual(slotReclaimOrdered.map((r) => r.pk_json.id), ['r-B', 'r-A']);

  // 4. B-C3 & B-M6: pushPendingToTargets reindexes p_changes seq 1..N so firstVacateSeq order survives RPC ORDER BY seq ASC, while preserving origin_seq & created_at
  const pushState = { last_push_seq: { supa: 100 }, meta: {} };
  const pushRawRows = [
    { seq: 101, table_name: 'user_domains', op: 'U', pk_json: { id: 'dom-old' }, row_json: { id: 'dom-old', user_id: 'u1', entity_kind: 'domain', is_equipped: false }, created_at: '2026-12-04T09:00:00.000Z' },
    { seq: 102, table_name: 'user_domains', op: 'I', pk_json: { id: 'dom-new' }, row_json: { id: 'dom-new', user_id: 'u1', entity_kind: 'domain', is_equipped: true }, created_at: '2026-12-04T09:00:01.000Z' },
    { seq: 103, table_name: 'user_domains', op: 'U', pk_json: { id: 'dom-old' }, row_json: { id: 'dom-old', user_id: 'u1', entity_kind: 'domain', quantity: 2 }, created_at: '2026-12-04T09:00:02.000Z' },
  ];
  const pushedPayloads = [];
  const pushRes = await runImmediateMirror({
    nodeRole: 'tuf',
    controlState: { selectedMode: 'TUF', activeWriter: 'tuf', effectiveSource: 'tuf' },
    targetUrls: { supa: 'https://supa.example.co' },
    supabaseKey: 'k',
    routerAdminSecret: '',
    localStore: {
      async acquireAdvisoryLock() { return true; },
      async releaseAdvisoryLock() {},
      async readSyncState() { return JSON.parse(JSON.stringify(pushState)); },
      async updateSyncState(p) { if (p.last_push_seq) pushState.last_push_seq = { ...pushState.last_push_seq, ...p.last_push_seq }; },
      async pullLocalChanges(afterSeq) { return { rows: pushRawRows.filter((r) => r.seq > afterSeq), headSeq: 103, sequences: {} }; },
    },
    fetchImpl: async (_url, init) => {
      pushedPayloads.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    },
  });
  assert.equal(pushRes.ok, true);
  assert.deepEqual(
    pushedPayloads[0].p_changes.map((c) => ({ id: c.pk_json.id, seq: c.seq, origin_seq: c.origin_seq })),
    [
      { id: 'dom-old', seq: 1, origin_seq: 103 },
      { id: 'dom-new', seq: 2, origin_seq: 102 },
    ],
  );
  assert.equal(pushState.last_push_seq.supa, 103);

  // 5. B-I7: acquireAdvisoryLock & releaseAdvisoryLock pass error to client.release(err) on query failure
  const releaseArgs = [];
  let queryStep = 0;
  const fakePool = {
    async connect() {
      return {
        async query(sql) {
          queryStep += 1;
          if (sql.includes('pg_try_advisory_lock') && queryStep === 1) {
            throw new Error('ACQUIRE_DB_DROP');
          }
          if (sql.includes('pg_try_advisory_lock')) {
            return { rows: [{ locked: true }] };
          }
          if (sql.includes('pg_advisory_unlock')) {
            throw new Error('UNLOCK_DB_DROP');
          }
          return { rows: [] };
        },
        release(arg) {
          releaseArgs.push(arg || null);
        },
      };
    },
  };
  const pgStore = createLocalPgStore({ localPgUrl: 'postgresql://postgres@127.0.0.1:5432/sumi', nodeName: 'legacy', pool: fakePool });
  await assert.rejects(() => pgStore.acquireAdvisoryLock(), /ACQUIRE_DB_DROP/);
  assert.ok(releaseArgs[0] instanceof Error && releaseArgs[0].message === 'ACQUIRE_DB_DROP');
  assert.equal(await pgStore.acquireAdvisoryLock(), true);
  await assert.rejects(() => pgStore.releaseAdvisoryLock(), /UNLOCK_DB_DROP/);
  assert.ok(releaseArgs[1] instanceof Error && releaseArgs[1].message === 'UNLOCK_DB_DROP');

  // 6. B-M1 & B-M5: UTC timestamp normalization + (origin_node, origin_seq) tie-break, crossConverge skips origin_node,
  // non-finite last_push_seq guard, paginated localTailPull, and remote_cursors persisted on empty cursor reset
  const crossApplies = [];
  const paginatedCalls = [];
  const mixedState = {
    last_push_seq: { tuf: 'corrupt', supa: 10 },
    meta: { remote_cursors: { tuf: 50, supa: 50 } },
  };
  const catchupRes = await runLegacyStartupCatchup({
    targets: { tuf: 'http://tuf.local:5435', supa: 'https://supa.cloud' },
    tufAdminUrl: '',
    supabaseKey: 'k',
    routerUrl: 'https://api.thodong.com',
    routerAdminSecret: 'r',
    localStore: {
      async acquireAdvisoryLock() { return true; },
      async releaseAdvisoryLock() {},
      async readSyncState() { return JSON.parse(JSON.stringify(mixedState)); },
      async updateSyncState(p) {
        if (p.last_push_seq) mixedState.last_push_seq = { ...mixedState.last_push_seq, ...p.last_push_seq };
        if (p.meta) mixedState.meta = { ...mixedState.meta, ...p.meta };
      },
      async pullLocalChanges(afterSeq, limit) {
        paginatedCalls.push({ afterSeq, limit });
        if (limit === 1) return { rows: [], headSeq: 12, sequences: {} };
        if (afterSeq === 10) {
          return {
            rows: [{ seq: 11, table_name: 'users', op: 'U', pk_json: { user_id: 'u_tail' }, row_json: { exp: 1 } }],
            maxSeq: 11,
            headSeq: 12,
            hasMore: true,
            sequences: {},
          };
        }
        return {
          rows: [{ seq: 12, table_name: 'user_pets', op: 'I', pk_json: { pet_id: 9999 }, row_json: { pet_id: 9999, user_id: 'u_tail' } }],
          maxSeq: 12,
          headSeq: 12,
          hasMore: false,
          sequences: {},
        };
      },
      async applyLocalSync() { return { ok: true }; },
    },
    fetchImpl: async (url, init = {}) => {
      const body = init.body ? JSON.parse(init.body) : {};
      if (url.endsWith('/_router/db-state')) {
        return new Response(JSON.stringify({ selectedMode: 'LEGACY', activeWriter: 'tuf', effectiveSource: 'tuf' }), { status: 200 });
      }
      if (url.endsWith('/_router/db-mode')) {
        return new Response(JSON.stringify({ ok: true, state: { selectedMode: 'LEGACY', activeWriter: 'legacy' } }), { status: 200 });
      }
      if (url.startsWith('http://tuf.local:5435/rest/v1/rpc/rpc_sumi_sync_pull')) {
        return new Response(
          JSON.stringify({
            rows: [
              // Identical UTC instant formatted in +07:00 vs Z: 17:00:00+07:00 === 10:00:00Z!
              // Ties broken by origin_node ('supa' < 'tuf'), so 'tuf' wins!
              { seq: 51, origin_node: 'tuf', origin_seq: 51, table_name: 'users', op: 'U', pk_json: { user_id: 'u1' }, row_json: { exp: 222 }, created_at: '2026-12-03T17:00:00.000+07:00' },
              // Row originated on 'supa' and mirrored onto 'tuf' -> must NOT be pushed back to 'supa'
              { seq: 52, origin_node: 'supa', origin_seq: 51, table_name: 'users', op: 'U', pk_json: { user_id: 'u2' }, row_json: { exp: 333 }, created_at: '2026-12-03T10:01:00.000Z' },
            ],
            maxSeq: 52,
            headSeq: 52,
            hasMore: false,
            sequences: {},
          }),
          { status: 200 },
        );
      }
      if (url.startsWith('https://supa.cloud/rest/v1/rpc/rpc_sumi_sync_pull')) {
        if (body.p_after_seq === 50) {
          return new Response(
            JSON.stringify({
              rows: [
                { seq: 51, origin_node: 'supa', origin_seq: 51, table_name: 'users', op: 'U', pk_json: { user_id: 'u1' }, row_json: { exp: 111 }, created_at: '2026-12-03T10:00:00.000Z' },
              ],
              maxSeq: 51,
              headSeq: 51,
              hasMore: false,
              sequences: {},
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ rows: [], maxSeq: 51, headSeq: 51, hasMore: false, sequences: {} }), { status: 200 });
      }
      if (url.includes('/rest/v1/rpc/rpc_sumi_sync_apply')) {
        crossApplies.push({ url, body });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    },
  });
  assert.equal(catchupRes.ok, true);
  // Paginated localTailPull fetched page 1 (afterSeq=10) AND page 2 (afterSeq=11) with safe 500-row cap
  assert.ok(paginatedCalls.some((c) => c.afterSeq === 10 && c.limit === 500));
  assert.ok(paginatedCalls.some((c) => c.afterSeq === 11 && c.limit === 500));
  // u2 had origin_node: 'supa' so crossConvergePeers must NOT echo u2 back to supa!
  const supaCross = crossApplies.find((p) => p.url.startsWith('https://supa.cloud'));
  assert.ok(supaCross);
  assert.deepEqual(supaCross.body.p_changes.map((c) => c.pk_json.user_id), ['u1']);
  assert.equal(supaCross.body.p_changes[0].row_json.exp, 222);

  // Empty cursor reset when activeWriter=legacy & allRemoteRows=[] still persists reset remote_cursors
  const resetMetaState = { last_push_seq: { tuf: 10 }, meta: { remote_cursors: { tuf: 500 } } };
  await runLegacyStartupCatchup({
    targets: { tuf: 'http://tuf.local:5435' },
    tufAdminUrl: '',
    supabaseKey: 'k',
    routerUrl: 'https://api.thodong.com',
    routerAdminSecret: 'r',
    localStore: {
      async acquireAdvisoryLock() { return true; },
      async releaseAdvisoryLock() {},
      async readSyncState() { return JSON.parse(JSON.stringify(resetMetaState)); },
      async updateSyncState(p) {
        if (p.last_push_seq) resetMetaState.last_push_seq = { ...resetMetaState.last_push_seq, ...p.last_push_seq };
        if (p.meta) resetMetaState.meta = { ...resetMetaState.meta, ...p.meta };
      },
      async pullLocalChanges() { return { rows: [], headSeq: 10, sequences: {} }; },
    },
    fetchImpl: async (url) => {
      if (url.endsWith('/_router/db-state')) {
        return new Response(JSON.stringify({ selectedMode: 'LEGACY', activeWriter: 'legacy', effectiveSource: 'legacy' }), { status: 200 });
      }
      if (url.endsWith('/_router/db-mode')) {
        return new Response(JSON.stringify({ ok: true, state: { selectedMode: 'LEGACY', activeWriter: 'legacy' } }), { status: 200 });
      }
      return new Response(JSON.stringify({ rows: [], maxSeq: 0, headSeq: 0, hasMore: false, sequences: {} }), { status: 200 });
    },
  });
  assert.equal(resetMetaState.meta.remote_cursors.tuf, 0);
});

test('Ver 2.5 Sync Hardening: excludes ephemeral battle_logs and chunks changes by UTF-8 byte budget', () => {
  assert.equal(EXCLUDED_SYNC_TABLE_SET.has('battle_logs'), true);
  assert.equal(EXCLUDED_SYNC_TABLE_SET.has('ai_chat_messages'), true);
  assert.ok(SECONDARY_UNIQUE_COLS_BY_TABLE.user_linh_nguyen_ledger);
  assert.ok(
    PARTIAL_UNIQUE_INDEXES_BY_TABLE.user_pet_items.some((r) => r.matches({ item_id: 'sig_weapon_cuu_vi_hong_ho' })),
  );

  const mixed = [
    { seq: 1, table_name: 'battle_logs', op: 'I', pk_json: { battle_id: 'b1' }, row_json: { payload: 'x'.repeat(10_000) } },
    { seq: 2, table_name: 'users', op: 'U', pk_json: { user_id: 'u1' }, row_json: { linh_thach: 999 } },
    { seq: 3, table_name: 'ai_chat_messages', op: 'I', pk_json: { id: 1 }, row_json: { text: 'hi' } },
  ];
  const deduped = deduplicateSyncChanges(mixed);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].table_name, 'users');

  const planned = planCrashTailRevertAndReplay({ legacyTailChanges: mixed, remoteChanges: mixed });
  assert.equal(planned.revertLocalTailPks.length, 0);
  assert.equal(planned.applyRemoteChanges.length, 1);
  assert.equal(planned.applyRemoteChanges[0].table_name, 'users');

  const bigRows = Array.from({ length: 6 }, (_, idx) => ({
    seq: idx + 1,
    table_name: 'users',
    op: 'U',
    pk_json: { user_id: `u${idx}` },
    row_json: { blob: 'a'.repeat(2500) },
  }));
  const chunks = chunkSyncChangesByByteBudget(bigRows, { maxItems: 100, maxBytes: 6000 });
  assert.equal(chunks.length, 3);
  assert.equal(chunks.flat().length, 6);

  // Created-then-deleted synthetic user in same window prunes dead child upserts
  const deletedUserBatch = [
    { seq: 1, table_name: 'users', op: 'I', pk_json: { user_id: 'u_dead' }, row_json: { user_id: 'u_dead' } },
    { seq: 2, table_name: 'user_pets', op: 'I', pk_json: { id: 99 }, row_json: { id: 99, user_id: 'u_dead' } },
    { seq: 3, table_name: 'users', op: 'D', pk_json: { user_id: 'u_dead' }, row_json: null },
    { seq: 4, table_name: 'user_pets', op: 'I', pk_json: { id: 100 }, row_json: { id: 100, user_id: 'u_alive' } },
  ];
  const pruned = deduplicateSyncChanges(deletedUserBatch);
  assert.equal(pruned.some((r) => r.table_name === 'user_pets' && r.row_json?.user_id === 'u_dead'), false);
  assert.equal(pruned.some((r) => r.table_name === 'user_pets' && r.row_json?.user_id === 'u_alive'), true);

  // Multi-chunk safety puts parent users ahead of child user_pets across chunks
  const parentChildRows = [
    { seq: 1, table_name: 'user_pets', op: 'I', pk_json: { id: 1 }, row_json: { user_id: 'u_p', blob: 'x'.repeat(2500) } },
    { seq: 2, table_name: 'user_pets', op: 'I', pk_json: { id: 2 }, row_json: { user_id: 'u_p', blob: 'x'.repeat(2500) } },
    { seq: 3, table_name: 'users', op: 'I', pk_json: { user_id: 'u_p' }, row_json: { user_id: 'u_p', blob: 'x'.repeat(2500) } },
  ];
  const orderedChunks = chunkSyncChangesByByteBudget(parentChildRows, { maxItems: 100, maxBytes: 5500 });
  assert.ok(orderedChunks.length >= 2);
  assert.equal(orderedChunks[0][0].table_name, 'users');
});

test('Ver 2.5 Catch-Up Safety: blocks stale-replay overwrites and preserves non-colliding stuck-push backlog inserts', async () => {
  // 1. Stale Dec 8 remote log row MUST NOT overwrite newer Dec 9 Legacy row
  const localLatest = new Map([
    ['users::[["user_id","u_felix"]]', { maxSeq: 138488, maxCreatedAt: '2026-12-09T11:47:24.000Z' }],
    ['user_inventory::[["id",150]]', { maxSeq: 143323, maxCreatedAt: '2026-12-09T12:59:41.000Z' }],
  ]);
  const staleCheck = filterStaleRemoteChanges(
    [
      { seq: 5998, table_name: 'users', op: 'U', pk_json: { user_id: 'u_felix' }, row_json: { linh_thach: 33406 }, created_at: '2026-12-08T14:50:22.000Z' },
      { seq: 8466, table_name: 'user_inventory', op: 'U', pk_json: { id: 150 }, row_json: { quantity: 89 }, created_at: '2026-12-08T16:02:34.000Z' },
      { seq: 9700, table_name: 'users', op: 'U', pk_json: { user_id: 'u_felix' }, row_json: { linh_thach: 37000 }, created_at: '2026-12-09T13:30:00.000Z' },
      { seq: 9701, table_name: 'users', op: 'U', pk_json: { user_id: 'u_other' }, row_json: { linh_thach: 500 }, created_at: '2026-12-08T16:00:00.000Z' },
    ],
    localLatest,
    { lastCleanSyncedSeq: 138500 },
  );
  assert.equal(staleCheck.droppedStaleCount, 2);
  assert.equal(staleCheck.kept.length, 2);
  assert.equal(staleCheck.kept[0].row_json.linh_thach, 37000);
  assert.equal(staleCheck.kept[1].pk_json.user_id, 'u_other');

  // 2. Stuck-push backlog (> 2 min span) MUST NOT delete non-colliding Legacy inserts (e.g. Pháp Tướng),
  //    MUST still revert PK-colliding inserts, and MUST emit preservedBacklogChanges for forward sync!
  const backlogTail = [
    { seq: 140001, table_name: 'user_pet_phap_tuong', op: 'I', pk_json: { user_id: 'u1', pet_id: 4346 }, row_json: { user_id: 'u1', pet_id: 4346, branch_key: 'b1' }, created_at: '2026-12-09T11:50:00.000Z' },
    { seq: 140002, table_name: 'user_inventory', op: 'I', pk_json: { id: 2555 }, row_json: { id: 2555, user_id: 'u1', item_id: 'dungeon_reset_card' }, created_at: '2026-12-09T12:44:05.000Z' },
    { seq: 140003, table_name: 'user_roles', op: 'I', pk_json: { id: 1593 }, row_json: { id: 1593, user_id: 'u2', role_id: 'r1' }, created_at: '2026-12-09T12:37:11.000Z' },
  ];
  const failoverRemote = [
    { seq: 9001, table_name: 'user_inventory', op: 'I', pk_json: { id: 2555 }, row_json: { id: 2555, user_id: 'u2', item_id: 'unique_forge_reset_card' }, created_at: '2026-12-09T13:41:13.000Z' },
  ];
  const backlogPlan = planCrashTailRevertAndReplay({ legacyTailChanges: backlogTail, remoteChanges: failoverRemote });
  assert.equal(backlogPlan.isStuckPushBacklog, true);
  // Only the PK-colliding #2555 is reverted; Pháp Tướng #4346 and Role #1593 are PRESERVED!
  assert.deepEqual(backlogPlan.revertLocalTailPks, [
    { table_name: 'user_inventory', pk_json: { id: 2555 }, op: 'I' },
  ]);
  assert.deepEqual(
    backlogPlan.preservedBacklogChanges.map((c) => c.table_name).sort(),
    ['user_pet_phap_tuong', 'user_roles'],
  );

  // 3. End-to-end runLegacyStartupCatchup drops stale remote rows AND forwards preserved backlog to peers
  const appliedLocal = [];
  const pushedToPeers = [];
  const stateObj = { last_push_seq: { tuf: 138490, supa: 138490 }, meta: { remote_cursors: { tuf: 5900, supa: 8400 } } };
  const res = await runLegacyStartupCatchup({
    targets: { tuf: 'http://tuf.local:5435' },
    tufAdminUrl: '',
    supabaseKey: 'k',
    routerUrl: 'https://api.thodong.com',
    routerAdminSecret: 'r',
    localStore: {
      async acquireAdvisoryLock() { return true; },
      async releaseAdvisoryLock() {},
      async readSyncState() { return JSON.parse(JSON.stringify(stateObj)); },
      async updateSyncState(p) {
        if (p.last_push_seq) stateObj.last_push_seq = { ...stateObj.last_push_seq, ...p.last_push_seq };
        if (p.meta) stateObj.meta = { ...stateObj.meta, ...p.meta };
      },
      async pullLocalChanges(afterSeq) {
        return {
          rows: backlogTail.filter((r) => r.seq > afterSeq),
          headSeq: 140003,
          hasMore: false,
          sequences: { user_roles_id_seq: 1593 },
        };
      },
      async getLatestLocalChangeTimes() {
        return new Map([
          ['users::[["user_id","u_felix"]]', { maxSeq: 138488, maxCreatedAt: '2026-12-09T11:47:24.000Z' }],
        ]);
      },
      async applyLocalSync(payload) {
        appliedLocal.push(payload);
        return { ok: true, reverted: payload.revertDeletes.length, upserted: payload.changes.length };
      },
    },
    fetchImpl: async (url, init = {}) => {
      const body = init.body ? JSON.parse(init.body) : {};
      if (url.endsWith('/_router/db-state')) {
        return new Response(JSON.stringify({ selectedMode: 'LEGACY', activeWriter: 'tuf', effectiveSource: 'tuf' }), { status: 200 });
      }
      if (url.endsWith('/_router/db-mode')) {
        return new Response(JSON.stringify({ ok: true, state: { selectedMode: 'LEGACY', activeWriter: 'legacy' } }), { status: 200 });
      }
      if (url.includes('/rpc/rpc_sumi_sync_pull')) {
        if (body.p_after_seq === 5900) {
          return new Response(JSON.stringify({
            rows: [
              // Stale Dec 8 row for u_felix -> must be dropped!
              { seq: 5998, table_name: 'users', op: 'U', pk_json: { user_id: 'u_felix' }, row_json: { linh_thach: 33406 }, origin_node: 'tuf', created_at: '2026-12-08T14:50:22.000Z' },
              // Real failover row colliding with #2555 -> must be applied!
              { seq: 7400, table_name: 'user_inventory', op: 'I', pk_json: { id: 2555 }, row_json: { id: 2555, user_id: 'u2', item_id: 'unique_forge_reset_card' }, origin_node: 'tuf', created_at: '2026-12-09T13:41:13.000Z' },
            ],
            maxSeq: 7400,
            headSeq: 7400,
            hasMore: false,
            sequences: {},
          }), { status: 200 });
        }
        return new Response(JSON.stringify({ rows: [], maxSeq: 7400, headSeq: 7400, hasMore: false, sequences: {} }), { status: 200 });
      }
      if (url.includes('/rpc/rpc_sumi_sync_apply')) {
        pushedToPeers.push(body);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    },
  });
  assert.equal(res.ok, true);
  assert.equal(res.droppedStaleCount, 1);
  assert.equal(res.revertedTailCount, 1);
  assert.equal(res.preservedBacklogCount, 2);
  // Stale u_felix row was NEVER applied locally
  assert.equal(appliedLocal.flatMap((a) => a.changes).some((c) => c.table_name === 'users'), false);
  // Preserved Pháp Tướng & VIP Role were pushed forward to TUF!
  assert.deepEqual(
    pushedToPeers.flatMap((p) => p.p_changes).map((c) => c.table_name).sort(),
    ['user_pet_phap_tuong', 'user_roles'],
  );
});
