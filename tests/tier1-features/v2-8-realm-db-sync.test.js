import test from 'node:test';
import assert from 'node:assert/strict';

import {
  REALM_CONSTANTS,
  BIOMES_BY_ID,
  RAW_RESOURCES,
  REFINED_GOODS,
  UNITS_CATALOG,
  BUILDINGS_CATALOG,
  LABYRINTH_BOSS_PRESETS,
  ECONOMY_TIERS,
  WEB_SHOP_ITEMS,
} from '../../src/data/v28RealmCatalog.js';
import {
  oddRToCube,
  cubeToOddR,
  hexDistance,
  isInsideNoBaseCore,
  isImperialCapitalHex,
  getTile,
  computeCitadelHexes,
} from '../../src/services/realm/realmWorldEngine.js';
import {
  getRealmPgPool,
  withRealmTransaction,
  assertNeverSupaTarget,
  closeRealmPgPools,
} from '../../src/services/realm/realmDbService.js';
import {
  mirrorRealmDeltaToPeer,
  pruneRealmSyncLog6h,
  catchupRealmPeerOrSnapshot,
} from '../../src/services/realm/realmSyncService.js';
import {
  REALM_SYNC_TABLES,
  buildV28RealmSchemaStatements,
  runMigration,
} from '../../scripts/migrate_v2_8_realm_schema.mjs';

test('v2.8 catalog & world geometry enforce 900x900, 169-hex circular capital & 250x250 no-base core', () => {
  assert.equal(REALM_CONSTANTS.WORLD_GRID_SIZE, 900);
  assert.equal(REALM_CONSTANTS.CAPITAL_Q, 450);
  assert.equal(REALM_CONSTANTS.CAPITAL_R, 450);
  assert.equal(REALM_CONSTANTS.CAPITAL_HEX_RADIUS, 7);
  assert.equal(REALM_CONSTANTS.NO_BASE_HALF, 125);
  assert.equal(REALM_CONSTANTS.MIN_CITADEL_SPACING, 12);
  assert.equal(REALM_CONSTANTS.STAGE_INTERVAL_DAYS, 4);
  assert.equal(REALM_CONSTANTS.NEWBIE_SHIELD_DAYS, 5);
  assert.equal(REALM_CONSTANTS.SYNC_RETENTION_HOURS, 6);
  assert.equal(REALM_CONSTANTS.SEASON_DAYS, 60);

  assert.equal(Object.keys(BIOMES_BY_ID).length, 21);
  assert.equal(RAW_RESOURCES.length, 22);
  assert.equal(REFINED_GOODS.length, 44);
  assert.equal(UNITS_CATALOG.length, 9);
  assert.equal(BUILDINGS_CATALOG.length, 18);
  assert.ok(Array.isArray(LABYRINTH_BOSS_PRESETS) && LABYRINTH_BOSS_PRESETS.length >= 1);

  assert.equal(ECONOMY_TIERS.casual.cap, 60000);
  assert.equal(ECONOMY_TIERS.midgame.cap, 120000);
  assert.equal(ECONOMY_TIERS.hardcore.cap, 180000);
  assert.equal(ECONOMY_TIERS.endgame.cap, 225000);

  assert.ok(WEB_SHOP_ITEMS.length >= 4);
  assert.equal(WEB_SHOP_ITEMS.some((it) => /dao_tinh|hong_mong|than_thach|cuu_cuc/i.test(it.id)), false);
  assert.equal(
    WEB_SHOP_ITEMS.some((it) => /dao_tinh|hong_mong|than_thach|cuu_cuc|đạo tinh|hồng mông|thần thạch|cứu cực|\(tt\)/i.test(`${it.id} ${it.name} ${it.description || ''}`)),
    false,
  );

  // Unit base paces verbatim
  const pacesByKey = Object.fromEntries(UNITS_CATALOG.map((u) => [u.id, u.basePaceMin]));
  assert.deepEqual(pacesByKey, {
    infantry: 3.0,
    cavalry: 2.0,
    archer: 3.0,
    shield: 5.0,
    mage: 5.0,
    beast_tamer: 5.0,
    scout: 2.5,
    siege: 5.0,
    worker: 5.0,
  });

  // Circular hexagon Imperial Capital of radius 7 -> 169 hexes
  let capHexes = 0;
  for (let r = 440; r <= 460; r++) {
    for (let q = 440; q <= 460; q++) {
      if (isImperialCapitalHex(q, r)) capHexes++;
    }
  }
  assert.equal(capHexes, 169);

  // 250x250 No-Base Core Zone boundary
  assert.equal(isInsideNoBaseCore(325, 325), true);
  assert.equal(isInsideNoBaseCore(575, 575), true);
  assert.equal(isInsideNoBaseCore(324, 450), false);
  assert.equal(isInsideNoBaseCore(576, 450), false);
  assert.equal(isInsideNoBaseCore(296, 558), false);

  // Citadel Lv.1..8 exact hex footprints: 1,5,7,10,13,15,17,19
  const expectedCounts = [1, 5, 7, 10, 13, 15, 17, 19];
  for (let lv = 1; lv <= 8; lv++) {
    const hexes = computeCitadelHexes(296, 558, lv);
    assert.equal(hexes.length, expectedCounts[lv - 1], `Lv.${lv} citadel count`);
    const uniqueKeys = new Set(hexes.map((h) => `${h.q},${h.r}`));
    assert.equal(uniqueKeys.size, expectedCounts[lv - 1], `Lv.${lv} unique hexes`);
  }

  // odd-r <-> cube round-trip
  for (const [q, r] of [[0, 0], [296, 558], [299, 457], [450, 450], [451, 451]]) {
    const [x, y, z] = oddRToCube(q, r);
    assert.equal(x + y + z, 0);
    const [rq, rr] = cubeToOddR(x, z);
    assert.equal(rq, q);
    assert.equal(rr, r);
  }
  assert.equal(hexDistance(450, 450, 457, 450), 7);

  // Deterministic procedural getTile + configurable 1200+ world size
  const tCap = getTile(450, 450, 20261214);
  assert.equal(tCap.biomeId, 0);
  const tAgain = getTile(450, 450, 20261214);
  assert.deepEqual(tCap, tAgain);

  const tScaled = getTile(600, 600, 20261214, { WORLD_GRID_SIZE: 1200, CAPITAL_Q: 600, CAPITAL_R: 600 });
  assert.equal(tScaled.biomeId, 0);
});

test('realm DB sync forbids SUPA, prunes at 6h, and triggers LAN snapshot catch-up when >6h gap', async () => {
  assert.throws(() => assertNeverSupaTarget('supa'), /SUPA_FORBIDDEN_FOR_REALM/);
  assert.throws(() => assertNeverSupaTarget('SUPA'), /SUPA_FORBIDDEN_FOR_REALM/);
  assert.throws(() => assertNeverSupaTarget('all'), /SUPA_FORBIDDEN_FOR_REALM/);
  assert.throws(() => assertNeverSupaTarget('https://lfvtysacdoadtvskqgkt.supabase.co'), /SUPA_FORBIDDEN_FOR_REALM/);
  assert.throws(() => assertNeverSupaTarget('https://supa.example.co'), /SUPA_FORBIDDEN_FOR_REALM/);
  assert.doesNotThrow(() => assertNeverSupaTarget('legacy'));
  assert.doesNotThrow(() => assertNeverSupaTarget('tuf'));
  assert.doesNotThrow(() => assertNeverSupaTarget('http://192.168.1.91:3000'));

  const calls = [];
  const mockPool = {
    query: async (sql, params) => {
      calls.push({ sql, params });
      if (/DELETE FROM realm\.realm_sync_log/i.test(sql)) return { rowCount: 12 };
      if (/MAX\(seq\)/i.test(sql)) return { rows: [{ max_seq: 100 }] };
      if (/snapshot_cutoff/i.test(sql)) return { rows: [{ ok: true }] };
      return { rows: [] };
    },
  };

  const pruned = await pruneRealmSyncLog6h(mockPool, Date.UTC(2026, 11, 14, 12, 0, 0));
  assert.equal(pruned.retentionHours, 6);
  assert.equal(pruned.deletedCount, 12);
  assert.equal(pruned.cutoffIso, new Date(Date.UTC(2026, 11, 14, 6, 0, 0)).toISOString());

  const res = await catchupRealmPeerOrSnapshot(mockPool, async () => ({
    mode: 'snapshot',
    minAvailableSeq: 250,
    latestSeq: 900,
    snapshot: { 'realm.seasons': [], 'realm.citadels': [] },
  }));
  assert.equal(res.usedSnapshot, true);
  assert.equal(res.appliedSeq, 900);
  assert.ok(calls.some((c) => /^BEGIN$/i.test(c.sql.trim())));
  assert.ok(calls.some((c) => /^COMMIT$/i.test(c.sql.trim())));
});

test('realmDbService pool, transaction rollback, and mirrorRealmDeltaToPeer LAN isolation', async () => {
  assert.throws(() => getRealmPgPool('supa'), /SUPA_FORBIDDEN_FOR_REALM/);

  const pool = getRealmPgPool('legacy', {
    pgUrl: 'postgresql://postgres@127.0.0.1:5432/sumi',
  });
  assert.ok(pool && typeof pool.connect === 'function');
  await closeRealmPgPools();

  // Rollback on error using mock client pool
  const txSql = [];
  const mockClientPool = {
    async connect() {
      return {
        async query(sql) {
          txSql.push(sql.trim());
          return { rows: [] };
        },
        release() {},
      };
    },
  };
  await assert.rejects(
    () =>
      withRealmTransaction(async () => {
        throw new Error('BOOM');
      }, { pool: mockClientPool }),
    /BOOM/,
  );
  assert.deepEqual(txSql, ['BEGIN', 'ROLLBACK']);

  // mirrorRealmDeltaToPeer rejects SUPA URL
  await assert.rejects(
    () =>
      mirrorRealmDeltaToPeer({
        pool: { query: async () => ({ rows: [] }) },
        peerClient: { baseUrl: 'https://lfvtysacdoadtvskqgkt.supabase.co' },
        syncKey: 'secret',
      }),
    /SUPA_FORBIDDEN_FOR_REALM/,
  );

  // mirrorRealmDeltaToPeer pushes un-mirrored rows to LAN peer /api/realm/sync/deltas
  const pushedPayloads = [];
  const stateUpdates = [];
  const mirrorPool = {
    async query(sql, params) {
      if (/FROM realm\.realm_sync_state/i.test(sql)) {
        return { rows: [{ last_peer_push_seq: 10, node_name: 'legacy' }] };
      }
      if (/FROM realm\.realm_sync_log/i.test(sql)) {
        return {
          rows: [
            { seq: 11, table_name: 'seasons', op: 'I', pk_json: { season_id: 's1' }, row_json: { season_id: 's1' } },
            { seq: 12, table_name: 'players', op: 'I', pk_json: { player_id: 'p1' }, row_json: { player_id: 'p1' } },
          ],
        };
      }
      if (/UPDATE realm\.realm_sync_state/i.test(sql)) {
        stateUpdates.push(params);
        return { rowCount: 1 };
      }
      return { rows: [] };
    },
  };
  const mirrorRes = await mirrorRealmDeltaToPeer({
    pool: mirrorPool,
    peerClient: {
      baseUrl: 'http://192.168.1.91:3000',
      async postDeltas(payload, headers) {
        pushedPayloads.push({ payload, headers });
        return { ok: true, applied: payload.deltas.length };
      },
    },
    syncKey: 'lan_sync_key',
  });
  assert.equal(mirrorRes.ok, true);
  assert.equal(mirrorRes.pushedCount, 2);
  assert.equal(mirrorRes.latestSeq, 12);
  assert.equal(pushedPayloads[0].headers['x-sync-key'], 'lan_sync_key');
  assert.equal(stateUpdates[0][0], 12);

  // Incremental delta catchup when minAvailableSeq <= localSeq + 1
  const incSql = [];
  const incPool = {
    async query(sql, params) {
      incSql.push({ sql, params });
      if (/MAX\(seq\)/i.test(sql)) return { rows: [{ max_seq: 100 }] };
      return { rows: [] };
    },
  };
  const incRes = await catchupRealmPeerOrSnapshot(incPool, async (afterSeq) => {
    assert.equal(afterSeq, 100);
    return {
      mode: 'deltas',
      minAvailableSeq: 90,
      latestSeq: 105,
      deltas: [{ seq: 101, table_name: 'citadels', op: 'U', pk_json: { citadel_id: 'c1' }, row_json: { level: 2 } }],
    };
  });
  assert.equal(incRes.usedSnapshot, false);
  assert.equal(incRes.appliedSeq, 105);
  assert.equal(incRes.appliedCount, 1);
  assert.ok(incSql.some((q) => /rpc_realm_sync_apply/i.test(q.sql)));
});

test('migrate_v2_8_realm_schema enforces isolated realm.* schema and rejects --target supa or all', async () => {
  assert.equal(REALM_SYNC_TABLES.length, 13);

  const stmts = buildV28RealmSchemaStatements('legacy');
  const fullSql = stmts.join('\n');
  assert.match(fullSql, /CREATE SCHEMA IF NOT EXISTS realm;/i);
  assert.match(fullSql, /CREATE TABLE IF NOT EXISTS realm\.realm_sync_state/i);
  assert.match(fullSql, /CREATE TABLE IF NOT EXISTS realm\.realm_sync_log/i);
  assert.match(fullSql, /CREATE OR REPLACE FUNCTION realm\.fn_realm_capture_sync_change\(\)/i);
  assert.match(fullSql, /trg_realm_sync_capture/i);
  assert.equal(/public\.sumi_sync_log/i.test(fullSql), false);

  for (const t of REALM_SYNC_TABLES) {
    assert.match(fullSql, new RegExp(`CREATE TABLE IF NOT EXISTS realm\\.${t.tableName}\\b`, 'i'));
  }

  await assert.rejects(() => runMigration(['--target', 'supa', '--dry-run']), /SUPA_FORBIDDEN_FOR_REALM/);
  await assert.rejects(() => runMigration(['--target', 'all', '--dry-run']), /SUPA_FORBIDDEN_FOR_REALM/);

  const dry = await runMigration(['--target', 'both', '--dry-run']);
  assert.equal(dry.mode, 'dry-run');
  assert.equal(dry.supaExcluded, true);
  assert.deepEqual(dry.targets, ['legacy', 'tuf']);
  assert.ok(dry.statementCount > 15);
});

test('Fix Round 1 (#1): uses state_seq (not max_seq) for pull cursor and triggers snapshot on peer DB reset (latestSeq < localSeq)', async () => {
  // Case A: Active-active node with local max_seq=500 but peer cursor state_seq=10; peer pruned <=250
  const callsA = [];
  const poolA = {
    async query(sql, params) {
      callsA.push({ sql, params });
      if (/MAX\(seq\)/i.test(sql)) return { rows: [{ max_seq: 500, state_seq: 10 }] };
      if (/snapshot_cutoff/i.test(sql)) return { rows: [{ ok: true }] };
      return { rows: [] };
    },
  };
  let seenAfterSeqA = null;
  const resA = await catchupRealmPeerOrSnapshot(poolA, async (afterSeq) => {
    seenAfterSeqA = afterSeq;
    return {
      mode: 'deltas',
      minAvailableSeq: 251,
      latestSeq: 400,
      snapshot: { 'realm.seasons': [{ season_id: 's1' }] },
    };
  });
  assert.equal(seenAfterSeqA, 10);
  assert.equal(resA.usedSnapshot, true);
  assert.equal(resA.appliedSeq, 400);

  // Case B: Peer DB reset (latestSeq=50 < localSeq=400) triggers snapshot and resets state_seq to 50
  const callsB = [];
  const poolB = {
    async query(sql, params) {
      callsB.push({ sql, params });
      if (/MAX\(seq\)/i.test(sql)) return { rows: [{ max_seq: 400, state_seq: 400 }] };
      if (/snapshot_cutoff/i.test(sql)) return { rows: [{ ok: true }] };
      return { rows: [] };
    },
  };
  const resB = await catchupRealmPeerOrSnapshot(poolB, async (afterSeq) => {
    assert.equal(afterSeq, 400);
    return {
      mode: 'deltas',
      minAvailableSeq: 1,
      latestSeq: 50,
      deltas: [],
      snapshot: { 'realm.seasons': [{ season_id: 's_reset' }] },
    };
  });
  assert.equal(resB.usedSnapshot, true);
  assert.equal(resB.appliedSeq, 50);
  const stateUpdateB = callsB.find((c) => /INSERT INTO realm\.realm_sync_state/i.test(c.sql));
  assert.ok(stateUpdateB);
  assert.equal(stateUpdateB.params[1], 50);
  assert.equal(/GREATEST\(realm\.realm_sync_state\.last_applied_seq/i.test(stateUpdateB.sql), false);
});

test('Fix Round 1 (#2): paginates incremental pulls while hasMore=true and never over-advances cursor past maxSeq', async () => {
  const seenCursors = [];
  const appliedPayloads = [];
  const stateUpdates = [];
  const pagedPool = {
    async query(sql, params) {
      if (/MAX\(seq\)/i.test(sql)) return { rows: [{ max_seq: 100, state_seq: 100 }] };
      if (/rpc_realm_sync_apply/i.test(sql)) {
        appliedPayloads.push(JSON.parse(params[0]));
        return { rows: [{ result: { ok: true } }] };
      }
      if (/INSERT INTO realm\.realm_sync_state/i.test(sql)) {
        stateUpdates.push(params);
        return { rows: [] };
      }
      return { rows: [] };
    },
  };

  const pagedRes = await catchupRealmPeerOrSnapshot(pagedPool, async (cursor) => {
    seenCursors.push(cursor);
    if (cursor === 100) {
      return {
        mode: 'deltas',
        minAvailableSeq: 50,
        maxSeq: 300,
        latestSeq: 550,
        hasMore: true,
        deltas: [
          { seq: 101, table_name: 'seasons', op: 'I', pk_json: { season_id: 's1' }, row_json: { season_id: 's1' } },
          { seq: 300, table_name: 'players', op: 'I', pk_json: { player_id: 'p1' }, row_json: { player_id: 'p1' } },
        ],
      };
    }
    assert.equal(cursor, 300);
    return {
      mode: 'deltas',
      minAvailableSeq: 50,
      maxSeq: 550,
      latestSeq: 550,
      hasMore: false,
      deltas: [
        { seq: 301, table_name: 'citadels', op: 'I', pk_json: { citadel_id: 'c1' }, row_json: { citadel_id: 'c1' } },
        { seq: 550, table_name: 'citadels', op: 'U', pk_json: { citadel_id: 'c1' }, row_json: { level: 2 } },
      ],
    };
  });

  assert.deepEqual(seenCursors, [100, 300]);
  assert.equal(pagedRes.usedSnapshot, false);
  assert.equal(pagedRes.appliedCount, 4);
  assert.equal(pagedRes.appliedSeq, 550);
  assert.equal(appliedPayloads.flat().length, 4);
  assert.equal(stateUpdates[0][1], 550);

  // When maxPages stops while hasMore=true, appliedSeq MUST stay at maxSeq (300), not latestSeq (900)
  const cappedStateUpdates = [];
  const cappedPool = {
    async query(sql, params) {
      if (/MAX\(seq\)/i.test(sql)) return { rows: [{ max_seq: 100, state_seq: 100 }] };
      if (/INSERT INTO realm\.realm_sync_state/i.test(sql)) {
        cappedStateUpdates.push(params);
      }
      return { rows: [] };
    },
  };
  const cappedRes = await catchupRealmPeerOrSnapshot(
    cappedPool,
    async () => ({
      mode: 'deltas',
      minAvailableSeq: 50,
      maxSeq: 300,
      latestSeq: 900,
      hasMore: true,
      deltas: [{ seq: 300, table_name: 'seasons', op: 'U', pk_json: { season_id: 's1' }, row_json: { status: 'active' } }],
    }),
    { maxPages: 1 },
  );
  assert.equal(cappedRes.appliedSeq, 300);
  assert.equal(cappedRes.hasMore, true);
  assert.equal(cappedStateUpdates[0][1], 300);

  // Stagnant pagination with hasMore=true fails cleanly
  await assert.rejects(
    () =>
      catchupRealmPeerOrSnapshot(cappedPool, async () => ({
        mode: 'deltas',
        minAvailableSeq: 50,
        maxSeq: 100,
        latestSeq: 900,
        hasMore: true,
        deltas: [],
      })),
    /REALM_DELTA_PAGINATION_STALLED/,
  );
});

test('Fix Round 1 (#3): rejects MISSING_REALM_SNAPSHOT_PAYLOAD before transaction when snapshot is missing or empty', async () => {
  for (const badSnapshot of [undefined, null, {}]) {
    const txCalls = [];
    const pool = {
      async query(sql) {
        txCalls.push(sql.trim());
        if (/MAX\(seq\)/i.test(sql)) return { rows: [{ max_seq: 10, state_seq: 10 }] };
        return { rows: [] };
      },
    };
    await assert.rejects(
      () =>
        catchupRealmPeerOrSnapshot(pool, async () => ({
          mode: 'snapshot',
          minAvailableSeq: 250,
          latestSeq: 900,
          snapshot: badSnapshot,
        })),
      /MISSING_REALM_SNAPSHOT_PAYLOAD/,
    );
    assert.equal(txCalls.some((s) => /^BEGIN$/i.test(s)), false);
    assert.equal(txCalls.some((s) => /rpc_realm_apply_snapshot/i.test(s)), false);
    assert.equal(txCalls.some((s) => /INSERT\s+INTO\s+realm\.realm_sync_state/i.test(s)), false);
  }
});
