import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import express from 'express';

import { REALM_CONSTANTS } from '../../src/data/v28RealmCatalog.js';
import { V28_CHANGELOG, getUpdateAckBundle } from '../../src/data/changelogs.js';
import {
  STARTER_GRANT_TL,
  DEPOSIT_LT_PER_TL,
  DEPOSIT_MIN_LT,
  DEPOSIT_DAILY_CAP_TL,
  DEPOSIT_WEEKLY_CAP_TL,
  grantStarterTriLinhInTx,
  grantStarterTriLinhForV28,
  depositLinhThachToTriLinh,
  bridgeTriLinhToLinhThach,
  purchaseWebShopItem,
  consumeNonBridgeableTlFromMeta,
  getPlayerNonBridgeableTl,
  tryResolveOptionalRealmPool,
} from '../../src/services/realm/realmBridgeAndShopService.js';
import { placeCitadel } from '../../src/services/realm/realmCitadelService.js';
import { signTradeCityAllianceOrContract } from '../../src/services/realm/realmTradeService.js';
import { mountRealmRoutes } from '../../src/services/realm/realmGatewayMiddleware.js';
import {
  acknowledgeUpdate,
  __resetUpdateGateTestStore,
} from '../../src/services/updateGateService.js';
import {
  DEPOSIT_CONFIG,
  computeDepositPreview,
  computeProgressiveBridgePreview,
} from '../../sumi-realm/src/panels/bridgeShopPanel.js';

function createRealmPgMock({
  seasonId = 'season_1',
  failOnCommit = false,
} = {}) {
  const players = new Map();
  const citadels = [];
  const armyUnits = new Map();
  const ledger = new Map();
  const queries = [];

  function cloneRow(r) {
    return r ? JSON.parse(JSON.stringify(r)) : null;
  }

  function snapshotState() {
    return {
      players: Array.from(players.entries()).map(([k, v]) => [k, cloneRow(v)]),
      citadels: citadels.map(cloneRow),
      armyUnits: Array.from(armyUnits.entries()).map(([k, v]) => [k, cloneRow(v)]),
      ledger: Array.from(ledger.entries()).map(([k, v]) => [k, cloneRow(v)]),
    };
  }

  function restoreSnapshot(snap) {
    players.clear();
    for (const [k, v] of snap.players) players.set(k, v);
    citadels.length = 0;
    for (const c of snap.citadels) citadels.push(c);
    armyUnits.clear();
    for (const [k, v] of snap.armyUnits) armyUnits.set(k, v);
    ledger.clear();
    for (const [k, v] of snap.ledger) ledger.set(k, v);
  }

  function createClient() {
    let txSnap = null;
    let inTx = false;
    return {
      async query(rawSql, params = []) {
        const sql = String(rawSql).replace(/\s+/g, ' ').trim();
        queries.push({ sql, params });

        if (/^BEGIN\b/i.test(sql)) {
          inTx = true;
          txSnap = snapshotState();
          return { rows: [] };
        }
        if (/^COMMIT\b/i.test(sql)) {
          if (failOnCommit) {
            inTx = false;
            if (txSnap) restoreSnapshot(txSnap);
            throw new Error('SIMULATED_PG_COMMIT_FAILURE');
          }
          inTx = false;
          txSnap = null;
          return { rows: [] };
        }
        if (/^ROLLBACK\b/i.test(sql)) {
          inTx = false;
          if (txSnap) restoreSnapshot(txSnap);
          txSnap = null;
          return { rows: [] };
        }

        if (/FROM realm\.seasons/i.test(sql)) {
          return {
            rows: [{
              season_id: seasonId,
              name: 'Mùa 1: Vạn Giới Tranh Hùng',
              grid_size: 900,
              seed: 202628,
              capital_q: 450,
              capital_r: 450,
              capital_radius: 7,
              no_base_half: 125,
              current_stage: 1,
              status: 'active',
              starts_at: '2026-12-01T00:00:00.000Z',
              ends_at: '2027-01-30T00:00:00.000Z',
            }],
          };
        }

        if (/FROM realm\.citadels WHERE season_id = \$1 AND user_id = \$2/i.test(sql)) {
          const hit = citadels.find((c) => c.season_id === params[0] && c.user_id === params[1]);
          return { rows: hit ? [cloneRow(hit)] : [] };
        }
        if (/FROM realm\.citadels WHERE player_id = \$1/i.test(sql)) {
          const hit = citadels.find((c) => c.player_id === params[0]);
          return { rows: hit ? [cloneRow(hit)] : [] };
        }
        if (/FROM realm\.citadels WHERE season_id = \$1/i.test(sql)) {
          return { rows: citadels.filter((c) => c.season_id === params[0]).map(cloneRow) };
        }
        if (/FROM realm\.citadels WHERE citadel_id = \$1/i.test(sql)) {
          const hit = citadels.find((c) => c.citadel_id === params[0]);
          return { rows: hit ? [cloneRow(hit)] : [] };
        }

        if (/FROM realm\.players WHERE season_id = \$1 AND user_id = \$2/i.test(sql)) {
          const hit = Array.from(players.values()).find((p) => p.season_id === params[0] && p.user_id === params[1]);
          return { rows: hit ? [cloneRow(hit)] : [] };
        }
        if (/FROM realm\.players WHERE user_id = \$1/i.test(sql)) {
          const hit = Array.from(players.values()).find((p) => p.user_id === params[0]);
          return { rows: hit ? [cloneRow(hit)] : [] };
        }
        if (/INSERT INTO realm\.players/i.test(sql)) {
          const [playerId, sId, uId, secondOrShield, fifthMaybe] = params;
          if (!players.has(playerId)) {
            const hasShield = params.length >= 5;
            players.set(playerId, {
              player_id: playerId,
              season_id: sId,
              user_id: uId,
              tri_linh: 0,
              pvp_spoils_tl: 0,
              weekly_lt_bridged: 0,
              weekly_lt_week: null,
              econ_tier: 'casual',
              newbie_shield_until: hasShield ? secondOrShield : null,
              meta: {},
              created_at: hasShield ? fifthMaybe : secondOrShield,
              updated_at: hasShield ? fifthMaybe : secondOrShield,
            });
          }
          return { rows: [] };
        }
        if (/UPDATE realm\.players SET meta = \$1::jsonb, updated_at = \$2::timestamptz WHERE player_id = \$3/i.test(sql)) {
          const p = players.get(params[2]);
          if (!p) return { rows: [] };
          p.meta = JSON.parse(params[0]);
          p.updated_at = params[1];
          return { rows: [{ player_id: p.player_id }] };
        }
        if (/UPDATE realm\.players SET newbie_shield_until = COALESCE/i.test(sql)) {
          const p = players.get(params[2]);
          if (p) {
            p.newbie_shield_until = p.newbie_shield_until || params[0];
            p.updated_at = params[1];
            return { rows: [cloneRow(p)] };
          }
          return { rows: [] };
        }
        if (/UPDATE realm\.players SET tri_linh = tri_linh \+ \$1, meta = \$2::jsonb/i.test(sql)) {
          const [addTl, metaJson, updAt, pId] = params;
          const p = players.get(pId);
          if (!p) return { rows: [] };
          p.tri_linh = Number(p.tri_linh || 0) + Number(addTl);
          p.meta = JSON.parse(metaJson);
          p.updated_at = updAt;
          return { rows: [cloneRow(p)] };
        }
        if (/UPDATE realm\.players SET tri_linh = tri_linh - \$1, weekly_lt_bridged/i.test(sql)) {
          const [dedTl, wKey, addLt, metaJson, updAt, pId] = params;
          const p = players.get(pId);
          if (!p || Number(p.tri_linh || 0) < Number(dedTl)) return { rows: [] };
          p.tri_linh -= Number(dedTl);
          p.weekly_lt_bridged = (p.weekly_lt_week === wKey ? Number(p.weekly_lt_bridged || 0) : 0) + Number(addLt);
          p.weekly_lt_week = wKey;
          p.meta = JSON.parse(metaJson);
          p.updated_at = updAt;
          return { rows: [{ tri_linh: p.tri_linh, weekly_lt_bridged: p.weekly_lt_bridged }] };
        }
        if (/UPDATE realm\.players SET pvp_spoils_tl = pvp_spoils_tl - \$1, tri_linh = tri_linh - \$2, meta = \$3::jsonb/i.test(sql)) {
          const [pvpDed, pureDed, metaJson, updAt, pId] = params;
          const p = players.get(pId);
          if (!p || Number(p.pvp_spoils_tl || 0) < Number(pvpDed) || Number(p.tri_linh || 0) < Number(pureDed)) {
            return { rows: [] };
          }
          p.pvp_spoils_tl -= Number(pvpDed);
          p.tri_linh -= Number(pureDed);
          p.meta = JSON.parse(metaJson);
          p.updated_at = updAt;
          return { rows: [{ tri_linh: p.tri_linh, pvp_spoils_tl: p.pvp_spoils_tl, meta: cloneRow(p.meta) }] };
        }
        if (/UPDATE realm\.players SET tri_linh = tri_linh - \$1, meta = \$2::jsonb/i.test(sql)) {
          const [dedTl, metaJson, updAt, pId] = params;
          const p = players.get(pId);
          if (!p || Number(p.tri_linh || 0) < Number(dedTl)) return { rows: [] };
          p.tri_linh -= Number(dedTl);
          p.meta = JSON.parse(metaJson);
          p.updated_at = updAt;
          return { rows: [{ tri_linh: p.tri_linh }] };
        }

        if (/INSERT INTO realm\.citadels/i.test(sql)) {
          const row = {
            citadel_id: params[0],
            season_id: params[1],
            player_id: params[2],
            user_id: params[3],
            name: params[4],
            center_q: params[5],
            center_r: params[6],
            biome_id: params[7],
            level: 1,
            hp: 1000,
            max_hp: 1000,
            def_power: params[8],
            stability: 100,
            water_stock: 200,
            food_stock: 200,
            auto_defend: true,
            buildings_json: {},
            inventory_json: {},
            placed_at: params[9],
            updated_at: params[10],
          };
          citadels.push(row);
          return { rows: [cloneRow(row)] };
        }

        if (/INSERT INTO realm\.army_units/i.test(sql)) {
          const [stackId, sId, pId, citId, unitType, count, updAt] = params;
          const key = `${citId}:${unitType}`;
          const existing = armyUnits.get(key);
          if (existing) {
            if (/DO UPDATE SET count =/i.test(sql)) {
              existing.count += Number(count);
              existing.updated_at = updAt;
            }
          } else {
            armyUnits.set(key, {
              unit_stack_id: stackId,
              season_id: sId,
              player_id: pId,
              citadel_id: citId,
              unit_type: unitType,
              count: Number(count),
              wounded: 0,
              train_level: 0,
              updated_at: updAt,
            });
          }
          return { rows: [cloneRow(armyUnits.get(key))] };
        }

        if (/SELECT ledger_id, player_id, tx_type, meta FROM realm\.economy_ledger WHERE ledger_id = \$1/i.test(sql)) {
          const hit = ledger.get(params[0]);
          return { rows: hit ? [cloneRow(hit)] : [] };
        }
        if (/INSERT INTO realm\.economy_ledger/i.test(sql)) {
          const [ledgerId, sId, pId, txType, tlDelta, ...rest] = params;
          const hasFixedZeroLt = /VALUES \(\$1, \$2, \$3, \$4, \$5, 0, FALSE,/i.test(sql);
          const hasFixedZeroLtSingle = !hasFixedZeroLt && /VALUES \(\$1, \$2, \$3, '[^']+', \$4, 0, FALSE,/i.test(sql);
          let resolvedTxType = txType;
          let resolvedTlDelta = Number(tlDelta);
          let resolvedLtDelta = 0;
          let isPvp = false;
          let metaRaw = {};
          let createdAt = new Date().toISOString();

          if (sql.includes("'web_shop_purchase'")) {
            resolvedTxType = 'web_shop_purchase';
            resolvedTlDelta = Number(txType);
            isPvp = Boolean(tlDelta);
            metaRaw = rest[0];
            createdAt = rest[1] || createdAt;
          } else if (hasFixedZeroLtSingle) {
            resolvedTxType = /'([^']+)'/.exec(sql)?.[1] || 'unknown';
            resolvedTlDelta = Number(txType);
            metaRaw = tlDelta;
            createdAt = rest[0] || createdAt;
          } else if (hasFixedZeroLt) {
            metaRaw = rest[0];
            createdAt = rest[1] || createdAt;
          } else if (sql.includes(', 0, $5,')) {
            metaRaw = rest[0];
            createdAt = rest[1] || createdAt;
          } else if (sql.includes(', FALSE,')) {
            resolvedLtDelta = Number(rest[0] || 0);
            metaRaw = rest[1];
            createdAt = rest[2] || createdAt;
          } else {
            resolvedLtDelta = Number(rest[0] || 0);
            isPvp = Boolean(rest[1]);
            metaRaw = rest[2];
            createdAt = rest[3] || createdAt;
          }
          if (ledger.has(ledgerId)) return { rows: [] };
          ledger.set(ledgerId, {
            ledger_id: ledgerId,
            season_id: sId,
            player_id: pId,
            tx_type: resolvedTxType,
            tl_delta: resolvedTlDelta,
            lt_delta: resolvedLtDelta,
            is_pvp_spoils: isPvp,
            meta: typeof metaRaw === 'string' && metaRaw.startsWith('{') ? JSON.parse(metaRaw) : (metaRaw || {}),
            created_at: createdAt,
          });
          return { rows: [{ ledger_id: ledgerId }] };
        }

        if (/AS weekly_gross_tl/i.test(sql)) {
          const [pId, weekStartIso] = params;
          const startMs = Date.parse(weekStartIso);
          let sum = 0;
          for (const row of ledger.values()) {
            if (row.player_id !== pId) continue;
            if (row.tl_delta <= 0 || row.is_pvp_spoils) continue;
            if (row.tx_type === 'starter_grant_tl' || row.tx_type === 'lt_deposit_to_tl') continue;
            if (Date.parse(row.created_at) < startMs) continue;
            sum += row.tl_delta;
          }
          return { rows: [{ weekly_gross_tl: sum }] };
        }
        if (/AS weekly_spent_tl/i.test(sql)) {
          const [pId, weekStartIso] = params;
          const startMs = Date.parse(weekStartIso);
          let sum = 0;
          const excluded = new Set([
            'bridge_lt', 'bridge_lt_floor_penalty', 'bridge_convert',
            'bridge_tri_linh_to_lt', 'pvp_loot_transfer', 'pvp_loot_burn',
            'starter_grant_tl', 'lt_deposit_to_tl',
          ]);
          for (const row of ledger.values()) {
            if (row.player_id !== pId || row.tl_delta >= 0 || row.is_pvp_spoils) continue;
            if (excluded.has(row.tx_type)) continue;
            if (Date.parse(row.created_at) < startMs) continue;
            sum += row.tx_type === 'web_shop_purchase' && row.meta?.pureSpent != null
              ? Math.max(0, Number(row.meta.pureSpent))
              : Math.abs(row.tl_delta);
          }
          return { rows: [{ weekly_spent_tl: sum }] };
        }
        if (/AS deposit_daily_tl/i.test(sql)) {
          const [pId, dayStartIso, weekStartIso] = params;
          const dayMs = Date.parse(dayStartIso);
          const weekMs = Date.parse(weekStartIso);
          let daySum = 0;
          let weekSum = 0;
          for (const row of ledger.values()) {
            if (row.player_id !== pId || row.tx_type !== 'lt_deposit_to_tl' || row.tl_delta <= 0) continue;
            const cMs = Date.parse(row.created_at);
            if (cMs >= dayMs) daySum += row.tl_delta;
            if (cMs >= weekMs) weekSum += row.tl_delta;
          }
          return { rows: [{ deposit_daily_tl: daySum, deposit_weekly_tl: weekSum }] };
        }
        if (/GROUP BY meta->>'item_id'/i.test(sql)) {
          const [pId, wKey] = params;
          const byItem = new Map();
          for (const row of ledger.values()) {
            if (
              row.player_id === pId
              && row.tx_type === 'web_shop_purchase'
              && row.meta?.week_key === wKey
              && row.meta?.item_id
            ) {
              const id = String(row.meta.item_id);
              byItem.set(id, (byItem.get(id) || 0) + Number(row.meta.qty || 1));
            }
          }
          return {
            rows: Array.from(byItem.entries()).map(([item_id, bought_qty]) => ({ item_id, bought_qty })),
          };
        }
        if (/meta->>'item_id'/i.test(sql)) {
          const [pId, itemId, wKey] = params;
          let bought = 0;
          for (const row of ledger.values()) {
            if (
              row.player_id === pId
              && row.tx_type === 'web_shop_purchase'
              && row.meta?.item_id === itemId
              && row.meta?.week_key === wKey
            ) {
              bought += Number(row.meta.qty || 0);
            }
          }
          return { rows: [{ bought_qty: bought }] };
        }
        return { rows: [] };
      },
      release() {},
    };
  }

  return {
    pool: {
      async connect() {
        return createClient();
      },
      async query(sql, params) {
        const c = createClient();
        try {
          return await c.query(sql, params);
        } finally {
          c.release();
        }
      },
    },
    players,
    citadels,
    armyUnits,
    ledger,
    queries,
  };
}

function makeEdgeHmacHeaders(secret, userId) {
  const ts = String(Date.now());
  const sig = crypto.createHmac('sha256', secret).update(`${userId}:${ts}`).digest('hex');
  return {
    'Content-Type': 'application/json',
    'x-sumi-wiki-user-id': userId,
    'x-sumi-wiki-username': 'tester_realm',
    'x-sumi-wiki-global-name': 'Tester Realm',
    'x-sumi-wiki-avatar': 'av_01',
    'x-sumi-wiki-auth-ts': ts,
    'x-sumi-wiki-auth-sig': sig,
  };
}

async function createTestServer(app) {
  const server = http.createServer(app);
  await new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', (err) => (err ? reject(err) : resolve()));
  });
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  return {
    fetch: (p, opts) => fetch(`${base}${p}`, opts),
    close: () => new Promise((r) => {
      server.closeAllConnections?.();
      server.close(() => r());
    }),
  };
}

describe('SuMi Ver 2.8 — Task 13 Starter Grant (+10k TL, 20+20 Troops), Non-Bridgeable Lock & 1-Way LT Deposit', () => {
  it('1. Catalog & Changelog expose starter constants cleanly with ack_reward_lt === 25000 + 10k starter TL', () => {
    assert.equal(REALM_CONSTANTS.STARTER_GRANT_TL, 10000);
    assert.equal(REALM_CONSTANTS.STARTER_WORKERS_COUNT, 20);
    assert.equal(REALM_CONSTANTS.STARTER_INFANTRY_COUNT, 20);
    assert.equal(REALM_CONSTANTS.DEPOSIT_LT_PER_TL, 5);
    assert.equal(REALM_CONSTANTS.DEPOSIT_UNIT_LT, 10000);
    assert.equal(REALM_CONSTANTS.DEPOSIT_UNIT_TL, 2000);
    assert.equal(REALM_CONSTANTS.DEPOSIT_MIN_LT, 500);
    assert.equal(REALM_CONSTANTS.DEPOSIT_DAILY_CAP_TL, 2000);
    assert.equal(REALM_CONSTANTS.DEPOSIT_WEEKLY_CAP_TL, 10000);
    assert.equal(V28_CHANGELOG.ack_reward_lt, 25000);
    assert.equal(getUpdateAckBundle('2.8').linh_thach, 25000);
    assert.equal(getUpdateAckBundle('2.8').realm_starter_tl, 10000);
  });

  it('2. /updates v2.8 Ack grants +10.000 Tri Linh once; placeCitadel avoids double grant and seeds 20 worker + 20 infantry', async () => {
    const db = createRealmPgMock();
    const uid = '900000000000280101';
    const now = new Date('2026-12-15T10:00:00+07:00');
    __resetUpdateGateTestStore({
      [uid]: {
        level: 40,
        linh_thach: 50000,
        red_gold_crystals: 0,
        last_seen_update_version: '2.7',
        updated_at: now.toISOString(),
        last_active: now.toISOString(),
      },
    });
    try {
      const ack1 = await acknowledgeUpdate(uid, { version: '2.8', now, realmPool: db.pool });
      assert.equal(ack1.success, true);
      assert.equal(ack1.granted_lt, 25000);
      assert.equal(ack1.linh_thach, 75000);
      assert.equal(ack1.granted_realm_starter_tl, 10000);

      const player = db.players.get(`season_1:${uid}`);
      assert.equal(player.tri_linh, 10000);
      assert.equal(player.meta.non_bridgeable_tl, 10000);
      assert.equal(player.meta.starter_grant_v28_claimed, true);

      // Re-ack or concurrent call stays idempotent
      const ack2 = await acknowledgeUpdate(uid, { version: '2.8', now, realmPool: db.pool });
      assert.equal(ack2.already_acknowledged, true);
      assert.equal(ack2.granted_realm_starter_tl || 0, 0);

      // Placing Citadel after Ack must NOT double-grant 10k, while still seeding 20 worker + 20 infantry
      const client = await db.pool.connect();
      await client.query('BEGIN');
      const placed = await placeCitadel(client, uid, 296, 558, { seasonId: 'season_1', nowMs: now.getTime() });
      await client.query('COMMIT');

      assert.equal(db.players.get(`season_1:${uid}`).tri_linh, 10000);
      assert.equal(db.players.get(`season_1:${uid}`).meta.non_bridgeable_tl, 10000);
      const citId = placed.citadel_id;
      assert.equal(db.armyUnits.get(`${citId}:worker`)?.count, 20);
      assert.equal(db.armyUnits.get(`${citId}:infantry`)?.count, 20);
    } finally {
      __resetUpdateGateTestStore(null);
    }

    // Also verify direct placeCitadel without prior Ack grants starter 10k TL once + 20/20 garrison
    const db2 = createRealmPgMock();
    const uid2 = '900000000000280102';
    const c2 = await db2.pool.connect();
    await c2.query('BEGIN');
    const cit2 = await placeCitadel(c2, uid2, 300, 560, { seasonId: 'season_1' });
    await c2.query('COMMIT');
    const p2 = db2.players.get(`season_1:${uid2}`);
    assert.equal(p2.tri_linh, 10000);
    assert.equal(p2.meta.non_bridgeable_tl, 10000);
    assert.equal(db2.armyUnits.get(`${cit2.citadel_id}:worker`)?.count, 20);
    assert.equal(db2.armyUnits.get(`${cit2.citadel_id}:infantry`)?.count, 20);

    // Repeating grantStarterTriLinhForV28 for uid2 returns alreadyClaimed=true, 0 extra TL
    const extra = await grantStarterTriLinhForV28(uid2, { pool: db2.pool });
    assert.equal(extra.alreadyClaimed, true);
    assert.equal(extra.grantedTl, 0);
    assert.equal(db2.players.get(`season_1:${uid2}`).tri_linh, 10000);
  });

  it('3. non_bridgeable_tl locks starter & deposited TL from bridging to LT, excludes them from weekly_gross_tl, and spends FIFO on Shop/Alliance/Mercenaries', async () => {
    const db = createRealmPgMock();
    const uid = '900000000000280103';
    const nowMs = Date.parse('2026-12-15T12:00:00+07:00');
    await grantStarterTriLinhForV28(uid, { pool: db.pool, seasonId: 'season_1', nowMs });

    const p = db.players.get(`season_1:${uid}`);
    p.meta.discord_age_days = 120;
    p.meta.bot_age_days = 90;
    p.meta.active_days_this_week = 7;

    // Cannot bridge starter 10.000 TL back to Discord LT
    await assert.rejects(
      () => bridgeTriLinhToLinhThach(uid, 5000, 'idem-block-starter', {
        pool: db.pool,
        nowMs,
        creditPublicLt: async () => ({ ok: true }),
      }),
      /STARTER_OR_DEPOSIT_TL_CANNOT_BRIDGE_LT/,
    );

    // Earn 8.000 clean Tri Linh from Trade City -> tri_linh = 18.000, non_bridgeable_tl = 10.000
    const pLive = db.players.get(p.player_id);
    pLive.tri_linh += 8000;
    db.ledger.set('trade-earn-1', {
      ledger_id: 'trade-earn-1',
      season_id: 'season_1',
      player_id: p.player_id,
      tx_type: 'trade_sell',
      tl_delta: 8000,
      lt_delta: 0,
      is_pvp_spoils: false,
      meta: {},
      created_at: new Date(nowMs).toISOString(),
    });

    //weekly_gross_tl MUST be 8.000 (excluding starter_grant_tl 10.000!) -> 70% operating floor = 5.600 TL.
    // Remaining tri_linh after bridging 8.000 = 10.000 >= 5.600 -> zero penalty!
    await assert.rejects(
      () => bridgeTriLinhToLinhThach(uid, 9000, 'idem-exceed-earned', {
        pool: db.pool,
        nowMs,
        creditPublicLt: async () => ({ ok: true }),
      }),
      /STARTER_OR_DEPOSIT_TL_CANNOT_BRIDGE_LT/,
    );

    // Verify weekly_gross_tl SQL query excludes starter_grant_tl and lt_deposit_to_tl
    assert.ok(
      db.queries.some((q) => /AS weekly_gross_tl/i.test(q.sql) && /starter_grant_tl/i.test(q.sql) && /lt_deposit_to_tl/i.test(q.sql)),
      'weekly_gross_tl SQL must exclude starter_grant_tl and lt_deposit_to_tl',
    );

    // Spend 1.400 TL in Web Shop (enchant_stone) -> FIFO decrements non_bridgeable_tl from 10.000 to 8.600!
    const shopRes = await purchaseWebShopItem(uid, 'enchant_stone', 'idem-shop-fifo', {
      pool: db.pool,
      nowMs,
      grantPublicItem: async () => ({ ok: true }),
    });
    assert.equal(shopRes.ok, true);
    assert.equal(db.players.get(p.player_id).tri_linh, 16600);
    assert.equal(getPlayerNonBridgeableTl(db.players.get(p.player_id)), 8600);

    // Spend 3.000 TL on Alliance fee (Stage 2) + Mercenaries -> FIFO continues consuming non_bridgeable_tl first!
    db.players.get(p.player_id).meta.city_favorability = { 1: 40 };
    const txC = await db.pool.connect();
    await txC.query('BEGIN');
    await placeCitadel(txC, uid, 296, 558, { seasonId: 'season_1', nowMs });
    await signTradeCityAllianceOrContract(txC, uid, 1, 'alliance', {
      seasonStage: 2,
      allianceFeeTl: 2000,
      nowMs,
    });
    await signTradeCityAllianceOrContract(txC, uid, 1, 'hire_mercenaries', {
      seasonStage: 2,
      count: 10, // 85 * 0.9 * 10 = 765 TL
      nowMs,
    });
    await txC.query('COMMIT');

    const pAfter = db.players.get(p.player_id);
    assert.equal(pAfter.tri_linh, 16600 - 2000 - 765);
    assert.equal(getPlayerNonBridgeableTl(pAfter), 8600 - 2000 - 765);
    assert.equal(pAfter.tri_linh - getPlayerNonBridgeableTl(pAfter), 8000, 'Earned 8.000 clean TL stays 100% intact for bridging!');

    // Now bridge the full 8.000 earned clean TL!
    const bridgeOk = await bridgeTriLinhToLinhThach(uid, 8000, 'idem-bridge-earned', {
      pool: db.pool,
      nowMs,
      creditPublicLt: async () => ({ ok: true }),
    });
    assert.equal(bridgeOk.ok, true);
    assert.equal(bridgeOk.breachedOperatingFloor, false);
    assert.equal(db.players.get(p.player_id).tri_linh, 8600 - 2000 - 765);
  });

  it('4. 1-way depositLinhThachToTriLinh enforces 10k LT=2k TL, 500 multiple, UTC+7 daily 2k & weekly 10k caps, rollback & idempotency', async () => {
    const db = createRealmPgMock();
    const uid = '900000000000280104';
    const uidOther = '900000000000280199';
    let discordLt = 100_000;
    const refundedCalls = [];

    const debitPublicLt = async (u, amt) => {
      if (amt > discordLt) return { ok: false, error: 'INSUFFICIENT_LT' };
      discordLt -= amt;
      return { ok: true, newBalance: discordLt };
    };
    const refundPublicLt = async (_u, amt) => {
      discordLt += amt;
      refundedCalls.push(amt);
      return { ok: true, newBalance: discordLt };
    };

    // Validation errors
    await assert.rejects(
      () => depositLinhThachToTriLinh(uid, 0, 'dep-bad-0', { pool: db.pool, debitPublicLt }),
      /INVALID_DEPOSIT_LT_AMOUNT/,
    );
    await assert.rejects(
      () => depositLinhThachToTriLinh(uid, 250, 'dep-bad-small', { pool: db.pool, debitPublicLt }),
      /INVALID_DEPOSIT_LT_AMOUNT/,
    );
    await assert.rejects(
      () => depositLinhThachToTriLinh(uid, 750, 'dep-bad-mod', { pool: db.pool, debitPublicLt }),
      /INVALID_DEPOSIT_LT_AMOUNT/,
    );

    // Day 1..5 (Mon Dec 14 .. Fri Dec 18 UTC+7): 5 daily deposits of 10.000 LT -> +2.000 TL/day = 10.000 TL weekly cap
    const monMs = Date.parse('2026-12-14T23:55:00+07:00');
    const rMon = await depositLinhThachToTriLinh(uid, 10000, 'dep-mon-1', {
      pool: db.pool,
      nowMs: monMs,
      debitPublicLt,
      refundPublicLt,
    });
    assert.equal(rMon.tlCredited, 2000);
    assert.equal(rMon.ltSpent, 10000);
    assert.equal(rMon.newNonBridgeableTl, 2000);
    assert.equal(discordLt, 90_000);

    // Same VN day rejected (2.000 TL daily cap reached)
    await assert.rejects(
      () => depositLinhThachToTriLinh(uid, 500, 'dep-mon-over', { pool: db.pool, nowMs: monMs + 60_000, debitPublicLt }),
      /DEPOSIT_DAILY_CAP_EXCEEDED/,
    );

    // Idempotent replay with same key does not charge twice or trigger daily cap
    const replay = await depositLinhThachToTriLinh(uid, 10000, 'dep-mon-1', {
      pool: db.pool,
      nowMs: monMs,
      debitPublicLt,
    });
    assert.equal(replay.alreadyProcessed, true);
    assert.equal(discordLt, 90_000);

    // Cross-user idempotency collision rejected
    await assert.rejects(
      () => depositLinhThachToTriLinh(uidOther, 500, 'dep-mon-1', { pool: db.pool, nowMs: monMs, debitPublicLt }),
      /IDEMPOTENCY_KEY_CONFLICT/,
    );

    // 10 minutes later = 00:05 Tue Dec 15 UTC+7 -> daily cap resets cleanly! Deposit 10.000 LT -> Tue..Fri fills 10.000 TL week cap
    const tueMs = Date.parse('2026-12-15T00:05:00+07:00');
    for (let d = 0; d < 4; d += 1) {
      const dayMs = tueMs + d * 86_400_000;
      const res = await depositLinhThachToTriLinh(uid, 10000, `dep-week-d${d}`, {
        pool: db.pool,
        nowMs: dayMs,
        debitPublicLt,
      });
      assert.equal(res.tlCredited, 2000);
    }
    assert.equal(db.players.get(`season_1:${uid}`).tri_linh, 10_000);
    assert.equal(discordLt, 50_000);

    // Saturday Dec 19 UTC+7: new day, SAME week -> blocked by 10.000 TL weekly cap!
    const satMs = Date.parse('2026-12-19T12:00:00+07:00');
    await assert.rejects(
      () => depositLinhThachToTriLinh(uid, 500, 'dep-sat-week-cap', { pool: db.pool, nowMs: satMs, debitPublicLt }),
      /DEPOSIT_WEEKLY_CAP_EXCEEDED/,
    );

    // Next Monday Dec 21 UTC+7 -> weekly cap resets cleanly!
    const nextMonMs = Date.parse('2026-12-21T00:05:00+07:00');
    const rNextWeek = await depositLinhThachToTriLinh(uid, 500, 'dep-next-mon', {
      pool: db.pool,
      nowMs: nextMonMs,
      debitPublicLt,
    });
    assert.equal(rNextWeek.tlCredited, 100);
    assert.equal(rNextWeek.dailyUsedTlAfter, 100);
    assert.equal(rNextWeek.weeklyUsedTlAfter, 100);

    // Insufficient Discord LT -> PG transaction rolled back cleanly (0 TL added)
    discordLt = 400;
    const prevTl = db.players.get(`season_1:${uid}`).tri_linh;
    await assert.rejects(
      () => depositLinhThachToTriLinh(uid, 500, 'dep-insuff-lt', {
        pool: db.pool,
        nowMs: nextMonMs + 1000,
        debitPublicLt,
      }),
      /INSUFFICIENT_DISCORD_LINH_THACH/,
    );
    assert.equal(db.players.get(`season_1:${uid}`).tri_linh, prevTl);
    assert.equal(discordLt, 400);

    // PG Commit failure AFTER Public LT debit MUST trigger compensating refund!
    const failDb = createRealmPgMock({ failOnCommit: true });
    discordLt = 20_000;
    await assert.rejects(
      () => depositLinhThachToTriLinh(uid, 5000, 'dep-commit-fail', {
        pool: failDb.pool,
        nowMs: nextMonMs,
        debitPublicLt,
        refundPublicLt,
      }),
      /SIMULATED_PG_COMMIT_FAILURE/,
    );
    assert.deepEqual(refundedCalls, [5000]);
    assert.equal(discordLt, 20_000);
    assert.equal(failDb.ledger.size, 0);
  });

  it('5. Express POST /api/realm/bridge/deposit + GET /api/realm/state + bridgeShopPanel UI helpers', async () => {
    const EDGE_SECRET = 'task13-edge-secret';
    const uid = '757091869183311872';
    const db = createRealmPgMock();
    await grantStarterTriLinhForV28(uid, { pool: db.pool, seasonId: 'season_1' });

    const app = express();
    app.use(express.json());
    mountRealmRoutes(app, {
      env: { NODE_ROLE: 'legacy', EDGE_AUTH_SECRET: EDGE_SECRET },
      pool: db.pool,
      services: {
        depositLinhThachToTriLinh: (u, ltAmt, idemKey, deps) =>
          depositLinhThachToTriLinh(u, ltAmt, idemKey, {
            ...deps,
            debitPublicLt: async () => ({ ok: true }),
          }),
      },
    });
    const srv = await createTestServer(app);
    try {
      const headers = makeEdgeHmacHeaders(EDGE_SECRET, uid);

      // GET /api/realm/state includes enriched economy block with 10.000 starter nonBridgeableTl
      const stRes = await srv.fetch('/api/realm/state', { method: 'GET', headers });
      assert.equal(stRes.status, 200);
      const stJson = await stRes.json();
      assert.equal(stJson.economy.pureTl, 10000);
      assert.equal(stJson.economy.nonBridgeableTl, 10000);
      assert.equal(stJson.economy.bridgeablePureTl, 0);
      assert.equal(stJson.economy.starterGrantClaimed, true);
      assert.equal(stJson.economy.depositDailyCapTl, 2000);
      assert.equal(stJson.economy.depositWeeklyCapTl, 10000);

      // POST /api/realm/bridge/deposit ignores forged client caps & executes 10k LT -> 2k TL
      const depOk = await srv.fetch('/api/realm/bridge/deposit', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ltAmount: 10000,
          idempotencyKey: 'http-dep-1',
          dailyCapTl: 999999,
          pureTl: 9999999,
        }),
      });
      assert.equal(depOk.status, 200);
      const depJson = await depOk.json();
      assert.equal(depJson.tlCredited, 2000);
      assert.equal(depJson.newPureTl, 12000);
      assert.equal(depJson.newNonBridgeableTl, 12000);
      assert.equal(depJson.newBridgeablePureTl, 0);

      // Hitting daily cap returns HTTP 403 DEPOSIT_DAILY_CAP_EXCEEDED
      const depCap = await srv.fetch('/api/realm/bridge/deposit', {
        method: 'POST',
        headers,
        body: JSON.stringify({ ltAmount: 500, idempotencyKey: 'http-dep-over' }),
      });
      assert.equal(depCap.status, 403);
      assert.equal((await depCap.json()).error, 'DEPOSIT_DAILY_CAP_EXCEEDED');

      // Invalid amount (< 500 / non-multiple) returns HTTP 400
      const depBad = await srv.fetch('/api/realm/bridge/deposit', {
        method: 'POST',
        headers,
        body: JSON.stringify({ ltAmount: 333, idempotencyKey: 'http-dep-bad' }),
      });
      assert.equal(depBad.status, 400);
      assert.equal((await depBad.json()).error, 'INVALID_DEPOSIT_LT_AMOUNT');

      // Attempting to bridge locked TL returns HTTP 403 STARTER_OR_DEPOSIT_TL_CANNOT_BRIDGE_LT
      const brLocked = await srv.fetch('/api/realm/bridge/convert', {
        method: 'POST',
        headers,
        body: JSON.stringify({ tlAmount: 5000, idempotencyKey: 'http-br-locked' }),
      });
      assert.equal(brLocked.status, 403);
      assert.equal((await brLocked.json()).error, 'STARTER_OR_DEPOSIT_TL_CANNOT_BRIDGE_LT');
    } finally {
      await srv.close();
    }

    // Client preview helpers parity
    assert.equal(DEPOSIT_CONFIG.unitLt, 10000);
    assert.equal(DEPOSIT_CONFIG.unitTl, 2000);
    const depPrev = computeDepositPreview({ ltRequested: 5000, dailyUsedTl: 1000, weeklyUsedTl: 3000 });
    assert.equal(depPrev.canSubmit, true);
    assert.equal(depPrev.tlCredited, 1000);
    const depBlocked = computeDepositPreview({ ltRequested: 6000, dailyUsedTl: 1000, weeklyUsedTl: 3000 });
    assert.equal(depBlocked.canSubmit, false);
    assert.equal(depBlocked.exceedsCap, true);

    const brPrev = computeProgressiveBridgePreview({
      tlRequested: 50000,
      pureTl: 30000,
      nonBridgeableTl: 10000,
      tierId: 'casual',
      alreadyClaimedLt: 0,
      weeklyGrossTl: 20000,
      weeklySpentTl: 14000,
      activitySealPassed: true,
    });
    assert.equal(brPrev.bridgeablePureTl, 20000);
    assert.equal(brPrev.nonBridgeableTl, 10000);
    assert.equal(brPrev.operatingFloorBreach, false, 'Clamped reqTl must not trigger false operating floor breach');
    assert.ok(brPrev.ltOut > 0);
  });

  it('6. Review Fix Verification: zeroed economy for new user, populated weekly metrics, Realm DB failure isolation, anti-clone ineligible +10k TL, and NODE_ROLE loopback pool resolution', async () => {
    const EDGE_SECRET = 'task13-review-fix-secret';
    const uidNew = '900000000000280201';
    const uidActive = '900000000000280202';
    const db = createRealmPgMock();

    // Seed active player with earned TL + shop purchase + activity seal
    await grantStarterTriLinhForV28(uidActive, { pool: db.pool, seasonId: 'season_1' });
    const activeP = db.players.get(`season_1:${uidActive}`);
    activeP.tri_linh += 12000;
    activeP.meta.discord_age_days = 90;
    activeP.meta.bot_age_days = 45;
    activeP.meta.active_days_this_week = 5;
    db.ledger.set('rev-trade-1', {
      ledger_id: 'rev-trade-1',
      season_id: 'season_1',
      player_id: activeP.player_id,
      tx_type: 'trade_sell',
      tl_delta: 12000,
      lt_delta: 0,
      is_pvp_spoils: false,
      meta: {},
      created_at: new Date().toISOString(),
    });
    await purchaseWebShopItem(uidActive, 'enchant_stone', 'rev-shop-1', {
      pool: db.pool,
      grantPublicItem: async () => ({ ok: true }),
    });

    const app = express();
    app.use(express.json());
    mountRealmRoutes(app, {
      env: { NODE_ROLE: 'legacy', EDGE_AUTH_SECRET: EDGE_SECRET },
      pool: db.pool,
    });
    const srv = await createTestServer(app);
    try {
      // (a) Brand-new user (player === null) gets explicit zeroed economy (never guest demo fallback!)
      const resNew = await srv.fetch('/api/realm/state', {
        method: 'GET',
        headers: makeEdgeHmacHeaders(EDGE_SECRET, uidNew),
      });
      assert.equal(resNew.status, 200);
      const jNew = await resNew.json();
      assert.equal(jNew.player, null);
      assert.ok(jNew.economy && typeof jNew.economy === 'object');
      assert.equal(jNew.economy.pureTl, 0);
      assert.equal(jNew.economy.weeklyGrossTl, 0);
      assert.equal(jNew.economy.weeklySpentTl, 0);
      assert.equal(jNew.economy.activitySealPassed, false);
      assert.deepEqual(jNew.economy.weeklyShopPurchases, {});

      // (b) Existing player gets live weeklyGrossTl, weeklySpentTl, activitySealPassed, weeklyShopPurchases
      const resAct = await srv.fetch('/api/realm/state', {
        method: 'GET',
        headers: makeEdgeHmacHeaders(EDGE_SECRET, uidActive),
      });
      assert.equal(resAct.status, 200);
      const jAct = await resAct.json();
      assert.equal(jAct.economy.weeklyGrossTl, 12000);
      assert.equal(jAct.economy.weeklySpentTl, 1400);
      assert.equal(jAct.economy.activitySealPassed, true);
      assert.equal(jAct.economy.weeklyShopPurchases.enchant_stone, 1);
    } finally {
      await srv.close();
    }

    // (c) Realm DB error during acknowledgeUpdate MUST NOT block +25.000 LT Discord reward
    const uidFail = '900000000000280203';
    const uidLowLv = '900000000000280204';
    const now = new Date('2026-12-15T10:00:00+07:00');
    __resetUpdateGateTestStore({
      [uidFail]: {
        level: 40,
        linh_thach: 10000,
        red_gold_crystals: 0,
        last_seen_update_version: '2.7',
        updated_at: now.toISOString(),
        last_active: now.toISOString(),
      },
      [uidLowLv]: {
        level: 5,
        linh_thach: 500,
        red_gold_crystals: 0,
        last_seen_update_version: '2.7',
        updated_at: now.toISOString(),
        last_active: now.toISOString(),
      },
    });
    try {
      const ackErr = await acknowledgeUpdate(uidFail, {
        version: '2.8',
        now,
        grantRealmStarterFn: async () => {
          throw new Error('SIMULATED_REALM_PG_OFFLINE');
        },
      });
      assert.equal(ackErr.success, true);
      assert.equal(ackErr.granted_lt, 25000);
      assert.equal(ackErr.linh_thach, 35000);
      assert.equal(ackErr.granted_realm_starter_tl, 0);

      // (d) Anti-clone ineligible user (Lv < 15) gets granted_lt: 0 but still receives +10.000 starter TL
      const ackLow = await acknowledgeUpdate(uidLowLv, {
        version: '2.8',
        now,
        realmPool: db.pool,
      });
      assert.equal(ackLow.success, true);
      assert.equal(ackLow.gift_eligible, false);
      assert.equal(ackLow.granted_lt, 0);
      assert.equal(ackLow.granted_realm_starter_tl, 10000);
      assert.equal(db.players.get(`season_1:${uidLowLv}`)?.tri_linh, 10000);
    } finally {
      __resetUpdateGateTestStore(null);
    }

    // (e) tryResolveOptionalRealmPool accepts explicit NODE_ROLE=tuf/legacy (without PG_URL_*), rejects unset/test/supa
    assert.equal(tryResolveOptionalRealmPool({ env: { NODE_ENV: 'test', NODE_ROLE: 'tuf' } }), null);
    assert.equal(tryResolveOptionalRealmPool({ env: { NODE_ROLE: 'supa' } }), null);
    assert.equal(tryResolveOptionalRealmPool({ env: {} }), null);
    const resolvedPool = tryResolveOptionalRealmPool({ env: { NODE_ROLE: 'tuf' } });
    assert.ok(resolvedPool && typeof resolvedPool.connect === 'function');
  });
});
