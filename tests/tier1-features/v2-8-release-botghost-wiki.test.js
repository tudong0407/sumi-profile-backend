import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import {
  LATEST_VERSION,
  CURRENT_UPDATE_VERSION,
  V28_CHANGELOG,
  V27_CHANGELOG,
  CHANGELOGS,
  CHANGELOG_LIST,
  getChangelogPayload,
  getUpdateAckBundle,
} from '../../src/data/changelogs.js';
import {
  AI_KNOWLEDGE_SLICES,
  SLICE_MATCH_RULES,
  selectRelevantKnowledgeSlices,
} from '../../src/data/aiKnowledgeBase.js';
import {
  REALM_PORTAL_URL,
  formatRadarWarningDmEmbed,
  getRealmDiscordHubEmbed,
  drainRealmDmOutboxBatch,
} from '../../src/services/realm/realmDiscordHubService.js';
import { mountRealmRoutes } from '../../src/services/realm/realmGatewayMiddleware.js';
import {
  isRealmPath,
  isBotGhostRouterApiPath,
  resolveRouteChain,
  handleRouterRequest,
  createInMemoryControlState,
  __resetRoutingModeCacheForTest,
} from '../../cloudflare/sumi-api-router/routerCore.js';
import {
  REALM_ALERT_TIMER_ID,
  ACK_BTN_V28_LABEL,
  ACK_DONE_TITLE_V28,
  buildChinhDoV28Command,
  buildRealmAlert2mTimerEvent,
  buildUpdatesV28Command,
  patchCommandV27ToV28AckLabels,
  buildV28BotGhostPlan,
  loadOfflineInventorySnapshot,
  executeV28ReleaseDeploy,
} from '../../scripts/deploy_v2_8_release_botghost.mjs';
import { validateGraph, validateRegexSafety } from '../../scripts/ga_builder_lib.mjs';
import { assertStrictBotGhostGraph } from '../../scripts/deploy_v2_2_wave5_botghost.mjs';
import { buildCommandsCatalog } from '../../scripts/wiki_v2_2_commands_catalog.mjs';
import { buildPortalDatasets, WIKI_METADATA } from '../../scripts/wiki_v2_1_portal_data.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');

async function createCustomAppServer(app) {
  const server = http.createServer(app);
  await new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', (err) => (err ? reject(err) : resolve()));
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    fetch: (reqPath, options = {}) => fetch(`${baseUrl}${reqPath.startsWith('/') ? '' : '/'}${reqPath}`, options),
    close: async () => {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

const FORBIDDEN_UNICODE_RE = /\p{Extended_Pictographic}|\uFE0F/u;

function makeEdgeHmacHeaders({
  secret,
  userId = '757091869183311872',
  username = 'fuyumi_fox',
  globalName = 'Tieu Thu Fuyumi',
  avatar = 'av_realm_01',
  ts = String(Date.now()),
} = {}) {
  const sig = crypto
    .createHmac('sha256', secret)
    .update(`${userId}:${ts}`)
    .digest('hex');
  return {
    'Content-Type': 'application/json',
    'x-sumi-wiki-user-id': userId,
    'x-sumi-wiki-username': encodeURIComponent(username),
    'x-sumi-wiki-global-name': encodeURIComponent(globalName),
    'x-sumi-wiki-avatar': avatar,
    'x-sumi-wiki-auth-ts': ts,
    'x-sumi-wiki-auth-sig': sig,
  };
}

function assertDiscordEmbedFormattingGuardrail(text, contextLabel = 'embed') {
  const str = String(text || '');
  assert.equal(
    FORBIDDEN_UNICODE_RE.test(str),
    false,
    `${contextLabel} must not contain raw Unicode pictograph emojis`,
  );
  assert.equal(
    /\u00A0{4}↳/u.test(str),
    false,
    `${contextLabel} must NOT use 2-level nested \\u00A0\\u00A0\\u00A0\\u00A0↳ indentation`,
  );
  const lines = str.split('\n');
  for (const line of lines) {
    if (/^\s*↳/.test(line) && !line.startsWith('\u00A0\u00A0↳')) {
      assert.fail(`${contextLabel} child line must start with exact single-level \\u00A0\\u00A0↳: ${JSON.stringify(line)}`);
    }
  }
}

describe('Task 10 — Ver 2.8 /chinhdo Discord Hub, Express /api/realm/* Routes, 2m DM Poller & Wiki/KB', () => {
  it('1. Verbatim plan gate: v2.8 changelog + /chinhdo Discord Hub + DM outbox batch + BotGhost dry-run plan', async () => {
    assert.equal(LATEST_VERSION, '2.8');
    assert.equal(CURRENT_UPDATE_VERSION, '2.8');

    const hubRes = await getRealmDiscordHubEmbed('757091869183311872', {
      fetchSummary: async () => ({
        seasonName: 'Mua 1: Van Gioi Tranh Hung',
        stage: 2,
        dayIndex: 6,
        daysRemaining: 10,
        citadel: { level: 4, q: 210, r: 220, name: 'Thanh Ho Thanh' },
        pureTl: 42500,
        pvpSpoilsTl: 3200,
        weeklyBridgedLt: 18000,
        weeklyCapLt: 120000,
        activeMarchesCount: 2,
        pendingWarningsCount: 1,
        shieldActive: false,
      }),
    });
    assert.equal(hubRes.ok, true);
    assert.equal(hubRes.portalUrl, REALM_PORTAL_URL);
    assert.ok(hubRes.embed.title.includes('Vạn Giới Chinh Đồ'));
    assert.ok(hubRes.embed.description.includes('https://realm.thodong.com'));
    assertDiscordEmbedFormattingGuardrail(hubRes.embed.title, 'hub.title');
    assertDiscordEmbedFormattingGuardrail(hubRes.embed.description, 'hub.description');

    const pollRes = await drainRealmDmOutboxBatch({
      claimPending: async () => [
        { id: 'dm_1', user_id: '757091869183311872', kind: 'RADAR_SIEGE_WARNING', payload: { attackerName: 'Dich', etaSec: 3600, q: 210, r: 220, distHexes: 90 } },
        { id: 'dm_2', user_id: '757091869183311872', kind: 'PET_PERMADEATH', payload: { petName: 'Ho Linh', refundedWalletLt: 5000, q: 410, r: 440 } },
        { id: 'dm_3', user_id: '757091869183311872', kind: 'NEWBIE_SHIELD_EXPIRED', payload: { q: 210, r: 220 } },
        { id: 'dm_4', user_id: '757091869183311872', kind: 'VASSAL_DEMAND', payload: { overlordName: 'Cuong Gia', tributePct: 12 } },
      ],
    });
    assert.equal(pollRes.deliveries.length, 4);
    assert.equal(pollRes.count, 4);
    for (const d of pollRes.deliveries) {
      assert.ok(d.embed?.title && d.embed?.description);
      assertDiscordEmbedFormattingGuardrail(d.embed.title, `dm.${d.kind}.title`);
      assertDiscordEmbedFormattingGuardrail(d.embed.description, `dm.${d.kind}.description`);
    }

    const plan = buildV28BotGhostPlan();
    assert.equal(plan.ok, true);
    assert.equal(plan.validationErrors.length, 0);
    assert.ok(plan.commands.some((c) => c.name === 'chinhdo'));
    assert.ok(plan.commands.some((c) => c.name === 'updates'));
    assert.ok(plan.timers.some((t) => t.name === REALM_ALERT_TIMER_ID && t.timer_id === 'sumirealmalert2m'));
  });

  it('2. realmDiscordHubService supports PostgreSQL queries via pool and atomic FOR UPDATE SKIP LOCKED outbox drain', async () => {
    const queries = [];
    const fakePool = {
      async query(sql, params) {
        queries.push({ sql: String(sql), params });
        if (/FROM realm\.seasons/i.test(sql)) {
          return {
            rows: [{
              season_id: 'season_1',
              name: 'Khởi Nguyên Vạn Giới',
              current_stage: 3,
              status: 'active',
              starts_at: new Date(Date.now() - 9 * 86_400_000).toISOString(),
              ends_at: new Date(Date.now() + 7 * 86_400_000).toISOString(),
            }],
          };
        }
        if (/FROM realm\.players/i.test(sql)) {
          return {
            rows: [{
              player_id: 'season_1:757091869183311872',
              user_id: '757091869183311872',
              tri_linh: 88000,
              pvp_spoils_tl: 4500,
              weekly_lt_bridged: 15000,
              econ_tier: 'midgame',
              newbie_shield_until: new Date(Date.now() + 36 * 3_600_000).toISOString(),
            }],
          };
        }
        if (/FROM realm\.citadels/i.test(sql)) {
          return {
            rows: [{
              citadel_id: 'cit_1',
              name: 'Hồ Tiên Thành',
              level: 5,
              center_q: 260,
              center_r: 580,
              hp: 1950,
              max_hp: 2200,
            }],
          };
        }
        if (/COUNT\(\*\)/i.test(sql) && /FROM realm\.dm_outbox/i.test(sql)) {
          return { rows: [{ cnt: 2 }] };
        }
        if (/COUNT\(\*\)/i.test(sql) && /FROM realm\.marches/i.test(sql)) {
          return { rows: [{ cnt: 3 }] };
        }
        if (/FOR UPDATE SKIP LOCKED/i.test(sql) && /UPDATE realm\.dm_outbox/i.test(sql)) {
          return {
            rows: [{
              outbox_id: 'dm_pg_1',
              user_id: '757091869183311872',
              event_type: 'radar_hostile_march',
              payload: { distHexes: 122, targetCoords: { q: 260, r: 580 }, etaMinutes: 45 },
              created_at: new Date().toISOString(),
            }],
          };
        }
        return { rows: [] };
      },
    };

    const pgHub = await getRealmDiscordHubEmbed('757091869183311872', { pool: fakePool });
    assert.equal(pgHub.ok, true);
    assert.equal(pgHub.summary.stage, 3);
    assert.equal(pgHub.summary.citadel.level, 5);
    assert.ok(pgHub.embed.description.includes('260, 580'));
    assertDiscordEmbedFormattingGuardrail(pgHub.embed.description, 'pg.hub.description');

    const pgDrain = await drainRealmDmOutboxBatch({ pool: fakePool, limit: 99 });
    assert.equal(pgDrain.count, 1);
    assert.equal(pgDrain.deliveries[0].id, 'dm_pg_1');
    assert.equal(pgDrain.deliveries[0].kind, 'radar_hostile_march');
    const claimQuery = queries.find((q) => /FOR UPDATE SKIP LOCKED/i.test(q.sql));
    assert.ok(claimQuery, 'Must execute atomic FOR UPDATE SKIP LOCKED SQL');
    assert.equal(claimQuery.params[0], 25, 'Limit must clamp to <= 25 for Discord DM pacing');
  });

  it('3. Express realmGatewayMiddleware mounts all 11 gameplay routes + Discord Hub + 2m DM poller with Auth/Runtime/Error guards', async () => {
    const EDGE_SECRET = 'task10-express-edge-secret';
    const SYNC_KEY = 'task10-sync-secret';
    let currentEnv = {
      NODE_ROLE: 'legacy',
      EDGE_AUTH_SECRET: EDGE_SECRET,
      ADMIN_SYNC_SECRET: SYNC_KEY,
    };

    const calls = [];
    const customServices = {
      placeCitadel: async (_tx, userId, q, r) => {
        calls.push({ route: 'citadel/place', userId, q, r });
        if (q === 450 && r === 450) {
          const err = new Error('NO_BASE_CORE_FORBIDDEN: inside 250x250 core');
          err.code = 'NO_BASE_CORE_FORBIDDEN';
          throw err;
        }
        if (q === 215 && r === 225) {
          const err = new Error('TOO_CLOSE_TO_CITADEL');
          err.code = 'TOO_CLOSE_TO_CITADEL';
          throw err;
        }
        return { ok: true, citadel: { center_q: q, center_r: r, level: 1 } };
      },
      upgradeCitadel: async (_tx, userId, opts) => {
        calls.push({ route: 'citadel/upgrade', userId, opts });
        if (Number(opts?.targetLevel) >= 8) {
          const err = new Error('STAGE_LOCKED');
          err.code = 'STAGE_LOCKED';
          throw err;
        }
        return { ok: true, level: opts?.targetLevel || 2 };
      },
      buildCitadelTileFacility: async (_tx, userId, q, r, facilityType, slotIndex) => {
        calls.push({ route: 'citadel/facility', userId, q, r, facilityType, slotIndex });
        return { ok: true, facilityType, slotIndex };
      },
      createMarch: async (_tx, userId, params) => {
        calls.push({ route: 'marches/dispatch', userId, params });
        return { ok: true, march: { march_id: 'm_test_1', path: params.path, units: params.units } };
      },
      executeTradeAtRegionalCity: async (_tx, userId, biomeId, refinedItemId, qty, opts) => {
        calls.push({ route: 'trade/sell', userId, biomeId, refinedItemId, qty, opts });
        return { ok: true, pureTlEarned: 3500, tlBucket: 'tri_linh' };
      },
      evaluateAutoTradeRule: (listing, offerMult) => {
        calls.push({ route: 'trade/auto-rule', listing, offerMult });
        if (Number(listing?.minMult) > Number(listing?.maxMult)) {
          const err = new Error('INVALID_AUTO_TRADE_RULE');
          err.code = 'INVALID_AUTO_TRADE_RULE';
          throw err;
        }
        return { accepted: true, unitPriceTl: 1200 };
      },
      signTradeCityAllianceOrContract: async (_tx, userId, biomeId, contractType, opts) => {
        calls.push({ route: 'trade/alliance', userId, biomeId, contractType, opts });
        return { ok: true, biomeId, contractType };
      },
      raidTempestLabyrinth: async (_tx, userId, loadout) => {
        calls.push({ route: 'labyrinth/raid', userId, loadout });
        if (loadout?.forceCooldown) {
          const err = new Error('CHEST_ON_COOLDOWN');
          err.code = 'CHEST_ON_COOLDOWN';
          throw err;
        }
        return { ok: true, pureTlReward: 4200 };
      },
      configureGateTownBoss: async (_tx, userId, petId, feeTl) => {
        calls.push({ route: 'labyrinth/gate-configure', userId, petId, feeTl });
        if (Number(petId) === 999) {
          const err = new Error('EXPLORER_PET_BUSY');
          err.code = 'EXPLORER_PET_BUSY';
          throw err;
        }
        return { ok: true, isOpen: true, petId, entranceFeeTl: feeTl };
      },
      settleGateTownRevenue: async (_tx, userId) => {
        calls.push({ route: 'labyrinth/gate-settle', userId });
        return { ok: true, settled: true, pureTlEarned: 1850 };
      },
      bridgeTriLinhToLinhThach: async (userId, tlAmount, idempotencyKey, deps) => {
        calls.push({ route: 'bridge/convert', userId, tlAmount, idempotencyKey, deps });
        if (deps?.usePvpLoot) {
          const err = new Error('PVP_LOOT_CANNOT_BRIDGE_LT');
          err.code = 'PVP_LOOT_CANNOT_BRIDGE_LT';
          throw err;
        }
        return { ok: true, tlConsumed: tlAmount, ltOut: Math.floor(tlAmount / 1.25), floorReserveRequiredTl: deps.floorReserveRequiredTl };
      },
      purchaseWebShopItem: async (userId, itemId, idempotencyKey, deps) => {
        calls.push({ route: 'shop/buy', userId, itemId, idempotencyKey, deps });
        if (String(itemId).includes('dao_tinh')) {
          const err = new Error('BANNED_WEB_SHOP_ITEM');
          err.code = 'BANNED_WEB_SHOP_ITEM';
          throw err;
        }
        return { ok: true, itemId, qty: deps?.qty || 1 };
      },
    };

    const app = express();
    app.use(express.json());
    mountRealmRoutes(app, {
      get env() {
        return currentEnv;
      },
      services: customServices,
      getRealmDiscordHubEmbed: async (uid) => ({
        ok: true,
        userId: uid,
        portalUrl: REALM_PORTAL_URL,
        embed: {
          title: 'Vạn Giới Chinh Đồ — Thành Chính',
          description: '• **Cổng Chiến Lược Web:** https://realm.thodong.com',
          color: '#0ea5e9',
          footer: 'SuMi Ver 2.8',
        },
      }),
      drainRealmDmOutboxBatch: async ({ limit }) => ({
        ok: true,
        count: 1,
        deliveries_count: 1,
        deliveries: [{ id: 'dm_1', userId: '757091869183311872', kind: 'RADAR_SIEGE_WARNING', content: 'Cảnh báo', embed: { title: 'Cảnh Báo', description: 'Địch tiến quân' } }],
        limitUsed: limit,
      }),
    });

    const srv = await createCustomAppServer(app);
    try {
      const headers = makeEdgeHmacHeaders({ secret: EDGE_SECRET });

      // 401 when missing Edge HMAC
      const unauth = await srv.fetch('/api/realm/citadel/place', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: 100, r: 100 }),
      });
      assert.equal(unauth.status, 401);

      // 400 / 409 / 403 domain error mappings + happy paths across all 11 gameplay endpoints
      const coreErr = await srv.fetch('/api/realm/citadel/place', {
        method: 'POST',
        headers,
        body: JSON.stringify({ q: 450, r: 450 }),
      });
      assert.equal(coreErr.status, 400);
      assert.equal((await coreErr.json()).error, 'NO_BASE_CORE_FORBIDDEN');

      const closeErr = await srv.fetch('/api/realm/citadel/place', {
        method: 'POST',
        headers,
        body: JSON.stringify({ q: 215, r: 225 }),
      });
      assert.equal(closeErr.status, 409);

      const placeOk = await srv.fetch('/api/realm/citadel/place', {
        method: 'POST',
        headers,
        body: JSON.stringify({ q: 120, r: 140 }),
      });
      assert.equal(placeOk.status, 200);

      const upgLock = await srv.fetch('/api/realm/citadel/upgrade', {
        method: 'POST',
        headers,
        body: JSON.stringify({ targetLevel: 8 }),
      });
      assert.equal(upgLock.status, 403);

      const upgOk = await srv.fetch('/api/realm/citadel/upgrade', {
        method: 'POST',
        headers,
        body: JSON.stringify({ targetLevel: 3 }),
      });
      assert.equal(upgOk.status, 200);

      const facOk = await srv.fetch('/api/realm/citadel/facility', {
        method: 'POST',
        headers,
        body: JSON.stringify({ q: 120, r: 140, slotIndex: 2, facilityId: 'an_ninh' }),
      });
      assert.equal(facOk.status, 200);
      assert.equal((await facOk.json()).facilityType, 'security');

      const marchOk = await srv.fetch('/api/realm/marches/dispatch', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          origin: { q: 120, r: 140 },
          target: { q: 124, r: 142 },
          units: { infantry: 40, cavalry: 20 },
          isRiverBoat: false,
        }),
      });
      assert.equal(marchOk.status, 200);
      const marchJson = await marchOk.json();
      assert.equal(marchJson.march.path.length, 2);
      assert.equal(marchJson.march.units.length, 2);

      const tradeOk = await srv.fetch('/api/realm/trade/sell', {
        method: 'POST',
        headers: { ...headers, 'x-idempotency-key': 'idem_trade_1' },
        body: JSON.stringify({ biomeId: 1, refinedItemId: 'silk_refined', qty: 4 }),
      });
      assert.equal(tradeOk.status, 200);

      const autoRuleOk = await srv.fetch('/api/realm/trade/auto-rule', {
        method: 'POST',
        headers,
        body: JSON.stringify({ biomeId: 1, minMult: 1.4, maxMult: 1.7 }),
      });
      assert.equal(autoRuleOk.status, 200);

      const allianceOk = await srv.fetch('/api/realm/trade/alliance', {
        method: 'POST',
        headers,
        body: JSON.stringify({ biomeId: 1, contractType: 'alliance' }),
      });
      assert.equal(allianceOk.status, 200);

      const raidCool = await srv.fetch('/api/realm/labyrinth/raid', {
        method: 'POST',
        headers,
        body: JSON.stringify({ presetId: 'slime_king', forceCooldown: true }),
      });
      assert.equal(raidCool.status, 403);

      const gateBusy = await srv.fetch('/api/realm/labyrinth/gate-town', {
        method: 'POST',
        headers,
        body: JSON.stringify({ mode: 'configure', petId: 999, entranceFeeTl: 500 }),
      });
      assert.equal(gateBusy.status, 409);

      const gateSettle = await srv.fetch('/api/realm/labyrinth/gate-town', {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'settle' }),
      });
      assert.equal(gateSettle.status, 200);
      assert.equal((await gateSettle.json()).settled, true);

      const bridgeOk = await srv.fetch('/api/realm/bridge/convert', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          tlAmount: 12500,
          weeklyGrossTl: 100000,
          weeklySpentTl: 25000,
          idempotencyKey: 'idem_bridge_1',
        }),
      });
      assert.equal(bridgeOk.status, 200);
      const bridgeJson = await bridgeOk.json();
      assert.equal(bridgeJson.floorReserveRequiredTl, 45000, '70% of 100k minus 25k spent = 45,000');

      const shopBan = await srv.fetch('/api/realm/shop/buy', {
        method: 'POST',
        headers,
        body: JSON.stringify({ itemId: 'hon_nguyen_dao_tinh', idempotencyKey: 'idem_shop_1' }),
      });
      assert.equal(shopBan.status, 403);

      const shopOk = await srv.fetch('/api/realm/shop/buy', {
        method: 'POST',
        headers,
        body: JSON.stringify({ itemId: 'web_reset_tower', qty: 1, idempotencyKey: 'idem_shop_2' }),
      });
      assert.equal(shopOk.status, 200);

      // Discord Hub GET + POST & snowflake validation
      const badHub = await srv.fetch('/api/realm/discord/hub/not-a-snowflake');
      assert.equal(badHub.status, 400);

      const okHub = await srv.fetch('/api/realm/discord/hub/757091869183311872?bg=1');
      assert.equal(okHub.status, 200);
      const hubJson = await okHub.json();
      assert.equal(hubJson.ok, true);
      assert.ok(hubJson.title.includes('Vạn Giới Chinh Đồ'));
      assert.equal(hubJson.portalUrl, REALM_PORTAL_URL);

      const okHubPost = await srv.fetch('/api/realm/discord/hub', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: '757091869183311872' }),
      });
      assert.equal(okHubPost.status, 200);

      // DM Poll: 403 without x-sync-key, 200 with valid x-sync-key
      const pollNoKey = await srv.fetch('/api/realm/discord/dm-poll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ limit: 5 }),
      });
      assert.equal(pollNoKey.status, 403);

      const pollOk = await srv.fetch('/api/realm/discord/dm-poll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-sync-key': SYNC_KEY },
        body: JSON.stringify({ limit: 5 }),
      });
      assert.equal(pollOk.status, 200);
      assert.equal((await pollOk.json()).deliveries.length, 1);

      // Render 503 & SUPA 403 guards across web + discord routes
      currentEnv = { NODE_ROLE: 'render', RENDER: 'true', EDGE_AUTH_SECRET: EDGE_SECRET, ADMIN_SYNC_SECRET: SYNC_KEY };
      const renderRes = await srv.fetch('/api/realm/citadel/place', {
        method: 'POST',
        headers,
        body: JSON.stringify({ q: 120, r: 140 }),
      });
      assert.equal(renderRes.status, 503);

      currentEnv = { NODE_ROLE: 'supa', EDGE_AUTH_SECRET: EDGE_SECRET, ADMIN_SYNC_SECRET: SYNC_KEY };
      const supaRes = await srv.fetch('/api/realm/discord/dm-poll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-sync-key': SYNC_KEY },
        body: JSON.stringify({ limit: 5 }),
      });
      assert.equal(supaRes.status, 403);
    } finally {
      await srv.close();
    }
  });

  it('4. routerCore.js allows /api/realm/discord/* BotGhost compatibility while keeping web /api/realm/* isolated & zero Render failover', async () => {
    assert.equal(isRealmPath('/api/realm/discord/hub/757091869183311872'), true);
    assert.equal(isRealmPath('/api/realm/discord/dm-poll'), true);
    assert.equal(isBotGhostRouterApiPath('/api/realm/discord/hub/757091869183311872'), true);
    assert.equal(isBotGhostRouterApiPath('/api/realm/discord/dm-poll'), true);
    assert.equal(isBotGhostRouterApiPath('/api/realm/state'), false);
    assert.equal(isBotGhostRouterApiPath('/api/realm/citadel/place'), false);
    assert.equal(isBotGhostRouterApiPath('/api/realm/ws'), false);

    assert.deepEqual(resolveRouteChain('HYBRID', '/api/realm/discord/hub/757091869183311872'), ['tuf', 'legacy']);
    assert.deepEqual(resolveRouteChain('RENDER', '/api/realm/discord/dm-poll'), []);

    const origFetch = globalThis.fetch;
    __resetRoutingModeCacheForTest();
    const control = createInMemoryControlState();
    await control.setRoutingMode('HYBRID');

    const env = {
      CONTROL_STATE: control,
      ROUTER_ADMIN_SECRET: 'router-test-secret',
      DISCORD_CLIENT_ID: '123456789012345678',
      DISCORD_CLIENT_SECRET: 'disc-secret',
    };

    const seenTargets = [];
    globalThis.fetch = async (url, init) => {
      const urlStr = String(url);
      seenTargets.push({ url: urlStr, headers: new Headers(init?.headers || {}) });
      if (urlStr.includes('/api/realm/discord/hub/')) {
        return new Response(JSON.stringify({ ok: true, title: 'Vạn Giới Chinh Đồ' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error('upstream down');
    };

    try {
      // BotGhost request to /api/realm/discord/hub/* works without browser session cookie and preserves x-api-key
      const hubRes = await handleRouterRequest(
        new Request('https://api.thodong.com/api/realm/discord/hub/757091869183311872?bg=1', {
          method: 'GET',
          headers: { 'x-api-key': 'bg-secret' },
        }),
        env,
      );
      assert.equal(hubRes.status, 200);
      assert.equal(seenTargets.some((t) => t.url.includes('onrender.com')), false, 'Must NEVER route realm discord endpoints to Render');
      assert.equal(seenTargets[0].headers.get('x-api-key'), 'bg-secret');

      // Web gameplay route without browser cookie STILL returns 401 UNAUTHENTICATED cleanly
      const webRes = await handleRouterRequest(
        new Request('https://api.thodong.com/api/realm/citadel/place', {
          method: 'POST',
          headers: { Origin: 'https://realm.thodong.com', 'Content-Type': 'application/json' },
          body: JSON.stringify({ q: 120, r: 120 }),
        }),
        env,
      );
      assert.equal(webRes.status, 401);
      const webJson = await webRes.json();
      assert.equal(webJson.error, 'UNAUTHENTICATED');
      assert.equal(webJson.needs_update_ack, undefined);

      // When /api/realm/discord/dm-poll fails all home nodes, router returns BotGhost safe error envelope (and never hits render)
      const pollErrRes = await handleRouterRequest(
        new Request('https://api.thodong.com/api/realm/discord/dm-poll', {
          method: 'POST',
          headers: { 'x-sync-key': 'sync-k', 'Content-Type': 'application/json' },
          body: JSON.stringify({ limit: 10 }),
        }),
        env,
      );
      assert.equal(pollErrRes.status, 504);
      const pollErrJson = await pollErrRes.json();
      assert.equal(pollErrJson.needs_update_ack, 'false');
      assert.ok(typeof pollErrJson.title === 'string' && pollErrJson.title.length > 0);
      assert.equal(seenTargets.some((t) => t.url.includes('onrender.com')), false);
    } finally {
      globalThis.fetch = origFetch;
      __resetRoutingModeCacheForTest();
    }
  });

  it('5. BotGhost v2.8 /chinhdo, sumirealmalert2m 2m timer, /updates (22 vers) & Ack sweep pass strict validation & --offline-dry-run', () => {
    assert.equal(REALM_ALERT_TIMER_ID, 'sumirealmalert2m');
    assert.ok(ACK_BTN_V28_LABEL.includes('Dải Lụa Cầu Phúc'));
    assert.ok(ACK_DONE_TITLE_V28.includes('v2.8'));

    const { inventory } = loadOfflineInventorySnapshot();
    const chinhDo = buildChinhDoV28Command();
    assert.equal(chinhDo.name, 'chinhdo');
    assert.equal(chinhDo.kind, 'slash');
    const cdJson = JSON.stringify(chinhDo.elements);
    assert.ok(cdJson.includes('/api/realm/discord/hub/{user_id}?bg=1'));
    assert.ok(cdJson.includes('https://realm.thodong.com'));
    assert.ok(cdJson.includes('needs_update_ack'));
    assert.equal(chinhDo.elements.some((el) => el.type === 'advMessageButton' && el.data?.data?.style === 'LINK'), true);
    assert.equal(
      chinhDo.elements
        .filter((el) => el.type === 'advMessageButton' && el.data?.data?.style !== 'LINK')
        .every((el) => el.data?.data?.who_can_press === 'user'),
      true,
    );

    const timer = buildRealmAlert2mTimerEvent();
    assert.equal(timer.name, REALM_ALERT_TIMER_ID);
    assert.equal(timer.timer_id, 'sumirealmalert2m');
    assert.equal(timer.event_type, 'timedEvent');
    const timerJson = JSON.stringify(timer.elements);
    assert.ok(timerJson.includes('/api/realm/discord/dm-poll'));
    assert.equal(timer.elements.some((el) => el.data?.data?.type === 'wait_action'), true);
    assert.equal(timer.elements.some((el) => el.data?.data?.loop_over === 'while'), false);

    const updates = buildUpdatesV28Command();
    const verSel = updates.elements.find((e) => e.id === 'sel_upds_ver');
    assert.equal(verSel?.data?.data?.basic_options?.length, 22);
    assert.equal(verSel?.data?.data?.basic_options?.[0]?.value, '2.8');
    assert.ok(updates.elements.some((e) => e.id === 'upds_btn_wiki_0'));

    // Ack sweep v2.7 -> v2.8 is idempotent and does not touch prices
    const sampleRaw = [
      { id: 'n1', data: { title: 'ĐÃ XÁC NHẬN CẬP NHẬT v2.7 (+2x Dải Lụa Cầu Phúc Miễn Phí)', fee: '2.7 LT' } },
      { id: 'n2', data: { label: 'Xác Nhận Đã Đọc & Nhận Quà v2.7', url: 'https://cdn.thodong.com/x.webp?v=2.7' } },
    ];
    const swept1 = patchCommandV27ToV28AckLabels(sampleRaw);
    assert.equal(swept1.patchedStrings, 2);
    assert.equal(swept1[0].data.fee, '2.7 LT');
    assert.equal(swept1[1].data.url, 'https://cdn.thodong.com/x.webp?v=2.7');
    const swept2 = patchCommandV27ToV28AckLabels(swept1);
    assert.equal(swept2.patchedStrings, 0);

    const plan = buildV28BotGhostPlan(inventory);
    assert.equal(plan.ok, true);
    assert.deepEqual(plan.validationErrors, []);
    for (const item of [...plan.commands, ...plan.timers]) {
      assert.deepEqual(validateGraph(item.elements), []);
      assertStrictBotGhostGraph(item.elements, item.name);
      for (const el of item.elements) {
        if (el.type === 'conditionChild' && (el.data?.data?.type === 'matches_pattern' || el.data?.data?.type === 'not_matches_pattern')) {
          const val = String(el.data.data.comparison_value || '');
          assert.ok(val.length <= 500);
          assert.equal(/\{[0-9,]+\}/.test(val), false);
          assert.deepEqual(validateRegexSafety(val), []);
        }
      }
    }

    const dryRun = executeV28ReleaseDeploy({ apply: false });
    assert.equal(dryRun.ok, true);
    assert.equal(dryRun.mode, 'offline-dry-run');
  });

  it('6. V28_CHANGELOG, aiKnowledgeBase (v28_van_gioi_chinh_do <= 1800 chars), and Web Wiki reflect Ver 2.8 with 0 Unicode emojis', () => {
    assert.equal(V28_CHANGELOG.version, '2.8');
    assert.equal(V27_CHANGELOG.version, '2.7');
    assert.ok(CHANGELOGS.some((c) => c.version === '2.8'));
    assert.ok(CHANGELOG_LIST.some((c) => c.version === '2.8'));
    assert.equal(V28_CHANGELOG.ack_reward_lt, 0);
    const ackBundle = getUpdateAckBundle('2.8');
    assert.equal(ackBundle.linh_thach, 0);
    assert.ok(ackBundle.items.some((i) => i.item_id === 'wish_silk_ribbon' && i.quantity === 2));

    const logP1 = getChangelogPayload('2.8', 1);
    assert.equal(logP1.success, true);
    assert.equal(logP1.total_pages, 3);
    for (let p = 1; p <= 3; p += 1) {
      const pl = getChangelogPayload('2.8', p);
      assertDiscordEmbedFormattingGuardrail(pl.title, `V28_CHANGELOG.page${p}.title`);
      assertDiscordEmbedFormattingGuardrail(pl.description, `V28_CHANGELOG.page${p}.description`);
    }

    const kbSlice = AI_KNOWLEDGE_SLICES.v28_van_gioi_chinh_do;
    assert.equal(typeof kbSlice, 'string');
    assert.ok(kbSlice.length > 100 && kbSlice.length <= 1800, `Expected <= 1800 chars, got ${kbSlice.length}`);
    assert.equal(FORBIDDEN_UNICODE_RE.test(kbSlice), false);
    assert.ok(kbSlice.includes('realm.thodong.com'));
    assert.ok(kbSlice.includes('/chinhdo'));
    assert.equal(/f850|0\.0065|45%|55%|anti[_-]?clone threshold/i.test(kbSlice), false, 'Must never leak private formulas');
    assert.ok(AI_KNOWLEDGE_SLICES.core.includes('v2.8'));
    assert.ok(AI_KNOWLEDGE_SLICES.core.includes('https://realm.thodong.com'));
    assert.ok(Array.isArray(SLICE_MATCH_RULES.v28_van_gioi_chinh_do) && SLICE_MATCH_RULES.v28_van_gioi_chinh_do.length >= 6);

    const rag = selectRelevantKnowledgeSlices('van gioi chinh do /chinhdo tri linh me cung slime');
    assert.ok(rag.keys.includes('v28_van_gioi_chinh_do'));
    assert.ok(rag.charCount <= 1800);

    // Wiki commands & guides & built JSON files
    const cmdCat = buildCommandsCatalog();
    const chinhDoCmd = cmdCat.commands.find((c) => c.id === 'chinhdo' || c.name === '/chinhdo');
    assert.ok(chinhDoCmd, 'commands catalog must include /chinhdo');
    assert.equal(FORBIDDEN_UNICODE_RE.test(JSON.stringify(chinhDoCmd)), false);
    assert.ok(chinhDoCmd.kpi && Array.isArray(chinhDoCmd.pitfalls) && Array.isArray(chinhDoCmd.quick_steps));

    assert.equal(WIKI_METADATA.version, '2.8');
    const r2Manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'config', 'r2_manifest.json'), 'utf8'));
    const portalData = buildPortalDatasets(
      (cand) => {
        const clean = String(cand || '').replace(/^\/+/, '');
        const key = clean.startsWith('assets/') ? clean : `assets/${clean}`;
        return `https://cdn.thodong.com/${r2Manifest[key] || key.replace(/^assets\//, '')}`;
      },
      r2Manifest,
    );
    const realmGuide = portalData.guidesData.categories.find((g) => g.id === 'van-gioi-chinh-do');
    assert.ok(realmGuide, 'guidesData must include van-gioi-chinh-do');
    assert.equal(FORBIDDEN_UNICODE_RE.test(JSON.stringify(realmGuide)), false);
    assert.equal(portalData.changelogsData.latest_version, '2.8');

    // Built sumi-wiki/ artifacts verification
    const builtCommands = JSON.parse(fs.readFileSync(path.join(ROOT, 'sumi-wiki', 'data', 'commands.json'), 'utf8'));
    const builtGuides = JSON.parse(fs.readFileSync(path.join(ROOT, 'sumi-wiki', 'data', 'guides.json'), 'utf8'));
    const builtChangelogs = JSON.parse(fs.readFileSync(path.join(ROOT, 'sumi-wiki', 'data', 'changelogs.json'), 'utf8'));
    assert.ok(builtCommands.commands.some((c) => c.id === 'chinhdo'));
    assert.ok(builtGuides.categories.some((g) => g.id === 'van-gioi-chinh-do'));
    assert.equal(builtChangelogs.latest_version, '2.8');
  });
});
