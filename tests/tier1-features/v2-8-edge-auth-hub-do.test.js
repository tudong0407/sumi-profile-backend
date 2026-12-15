import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';

import {
  REALM_ORIGIN,
  isRealmPath,
  buildRealmChain,
  isAllowedWikiCorsOrigin,
  isWikiCorsPath,
  isBotGhostRouterApiPath,
  resolveRouteChain,
  handleRouterRequest,
  createInMemoryControlState,
  __resetRoutingModeCacheForTest,
} from '../../cloudflare/sumi-api-router/routerCore.js';
import {
  SumiRealmHubDO,
  createRealmHubEngine,
} from '../../cloudflare/sumi-api-router/realmHubDO.js';
import {
  REALM_ORIGIN as EXPRESS_REALM_ORIGIN,
  isAllowedExpressRealmCorsOrigin,
  verifyRealmEdgeAuth,
  mountRealmRoutes,
} from '../../src/services/realm/realmGatewayMiddleware.js';
import { createTestServer } from '../helpers/testServer.js';

function extractCookies(res) {
  const rawList = typeof res.headers.getSetCookie === 'function'
    ? res.headers.getSetCookie()
    : [res.headers.get('set-cookie')].filter(Boolean);
  const byName = {};
  for (const headerVal of rawList) {
    const firstPart = String(headerVal || '').split(';')[0];
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx > 0) {
      byName[firstPart.slice(0, eqIdx).trim()] = firstPart.slice(eqIdx + 1).trim();
    }
  }
  return { rawList, byName };
}

function makeEdgeHmacHeaders({
  secret,
  userId = '757091869183311872',
  username = 'fuyumi_fox',
  globalName = 'Tiểu Thư Fuyumi',
  avatar = 'av_realm_01',
  ts = String(Date.now()),
} = {}) {
  const sig = crypto
    .createHmac('sha256', secret)
    .update(`${userId}:${ts}`)
    .digest('hex');
  return {
    'x-sumi-wiki-user-id': userId,
    'x-sumi-wiki-username': encodeURIComponent(username),
    'x-sumi-wiki-global-name': encodeURIComponent(globalName),
    'x-sumi-wiki-avatar': avatar,
    'x-sumi-wiki-auth-ts': ts,
    'x-sumi-wiki-auth-sig': sig,
  };
}

async function issueSessionCookie(env, originParam = '') {
  const loginUrl = originParam
    ? `https://api.thodong.com/api/auth/discord/login?origin=${encodeURIComponent(originParam)}`
    : 'https://api.thodong.com/api/auth/discord/login';
  const loginRes = await handleRouterRequest(new Request(loginUrl), env);
  assert.equal(loginRes.status, 302);
  const state = new URL(loginRes.headers.get('Location')).searchParams.get('state');
  const cbRes = await handleRouterRequest(
    new Request(`https://api.thodong.com/api/auth/discord/callback?code=code_realm_1&state=${encodeURIComponent(state)}`, {
      headers: { Cookie: `sumi_oauth_state=${state}` },
    }),
    env,
  );
  assert.equal(cbRes.status, 302);
  const cookies = extractCookies(cbRes);
  return { cbRes, sessionCookie: cookies.byName.sumi_wiki_session, setCookieList: cookies.rawList };
}

function makeFakeSqlStorage() {
  const events = [];
  const clientEvents = [];
  let nextId = 1;
  let nextClientId = 1;
  return {
    events,
    clientEvents,
    exec(sql, ...params) {
      const normalized = String(sql || '').trim();
      if (/^CREATE\s+(TABLE|INDEX)/i.test(normalized)) {
        return { toArray: () => [], one: () => null };
      }
      if (/^INSERT\s+INTO\s+realm_hub_client_events/i.test(normalized)) {
        const [channel_key, event_type, payload_json, created_at] = params;
        const row = {
          id: nextClientId++,
          channel_key,
          event_type,
          payload_json,
          created_at,
        };
        clientEvents.push(row);
        return { toArray: () => [{ id: row.id }], one: () => ({ id: row.id }) };
      }
      if (/^INSERT\s+INTO\s+realm_hub_events/i.test(normalized)) {
        const [channel_key, event_type, payload_json, created_at] = params;
        const row = {
          id: nextId++,
          channel_key,
          event_type,
          payload_json,
          created_at,
        };
        events.push(row);
        return { toArray: () => [{ id: row.id }], one: () => ({ id: row.id }) };
      }
      if (/^DELETE\s+FROM\s+realm_hub_client_events/i.test(normalized)) {
        const keepCount = Number(params[0] ?? 100);
        if (clientEvents.length > keepCount) {
          clientEvents.splice(0, clientEvents.length - keepCount);
        }
        return { toArray: () => [], one: () => null };
      }
      if (/^DELETE\s+FROM\s+realm_hub_events/i.test(normalized)) {
        const keepCount = Number(params[0] ?? 500);
        if (events.length > keepCount) {
          events.splice(0, events.length - keepCount);
        }
        return { toArray: () => [], one: () => null };
      }
      if (/^SELECT\s+COUNT\(\*\)/i.test(normalized)) {
        return { toArray: () => [{ count: events.length }], one: () => ({ count: events.length }) };
      }
      if (/^SELECT\s+\*\s+FROM\s+realm_hub_events/i.test(normalized) || /^SELECT\s+id,/i.test(normalized)) {
        let rows = [...events];
        if (/WHERE\s+channel_key\s*=\s*\?/i.test(normalized)) {
          const ch = params[0];
          rows = rows.filter((r) => r.channel_key === ch);
        }
        return { toArray: () => rows, one: () => rows[0] || null };
      }
      return { toArray: () => [], one: () => null };
    },
  };
}

function makeFakeSocket(id) {
  let attachment = null;
  const sent = [];
  const closed = [];
  return {
    id,
    readyState: 1,
    sent,
    closed,
    send(msg) {
      sent.push(String(msg));
    },
    close(code, reason) {
      this.readyState = 3;
      closed.push({ code, reason });
    },
    serializeAttachment(val) {
      attachment = JSON.parse(JSON.stringify(val));
    },
    deserializeAttachment() {
      return attachment ? JSON.parse(JSON.stringify(attachment)) : null;
    },
  };
}

describe('Task 2 — Cloudflare Edge Auth (realm.thodong.com), Routing Isolation & Discord OAuth return_origin', () => {
  const SECRET = 'task2-edge-test-secret-8899';

  it('1. Edge CORS, path classifiers, BotGhost exclusion & LEGACY<->TUF route chains exclude render', async () => {
    assert.equal(REALM_ORIGIN, 'https://realm.thodong.com');
    assert.equal(isAllowedWikiCorsOrigin('https://realm.thodong.com'), true);
    assert.equal(isAllowedWikiCorsOrigin('https://wiki.thodong.com'), true);
    assert.equal(isAllowedWikiCorsOrigin('http://localhost:5173'), true);
    assert.equal(isAllowedWikiCorsOrigin('https://evil.example.com'), false);

    assert.equal(isRealmPath('/api/realm'), true);
    assert.equal(isRealmPath('/api/realm/state'), true);
    assert.equal(isRealmPath('/api/realm/WS'), true);
    assert.equal(isRealmPath('/api/realm-other'), false);

    assert.equal(isWikiCorsPath('/api/realm/state'), true);
    assert.equal(isWikiCorsPath('/api/realm/ws'), true);

    // Pre-Flight Ruling 2: /api/realm* excluded from BotGhost envelope
    assert.equal(isBotGhostRouterApiPath('/api/realm/state'), false);
    assert.equal(isBotGhostRouterApiPath('/api/realm/ws'), false);
    assert.equal(isBotGhostRouterApiPath('/api/profile/1'), true);

    // Strict LEGACY <-> TUF only: never 'render'
    assert.deepEqual(buildRealmChain('HYBRID'), ['tuf', 'legacy']);
    assert.deepEqual(buildRealmChain('TUF'), ['tuf', 'legacy']);
    assert.deepEqual(buildRealmChain('LEGACY'), ['legacy', 'tuf']);
    assert.deepEqual(buildRealmChain('RENDER'), []);
    assert.equal(buildRealmChain('HYBRID').includes('render'), false);
    assert.deepEqual(resolveRouteChain('HYBRID', '/api/realm/state'), ['tuf', 'legacy']);
    assert.deepEqual(resolveRouteChain('LEGACY', '/api/realm/ws'), ['legacy', 'tuf']);
    assert.deepEqual(resolveRouteChain('RENDER', '/api/realm/state'), []);
  });

  it('2. Edge enforces CORS + 401/HMAC + zero render failover on /api/realm/* & preserves OAuth return_origin safely', async () => {
    const origFetch = globalThis.fetch;
    __resetRoutingModeCacheForTest();
    const control = createInMemoryControlState();
    await control.setRoutingMode('HYBRID');

    const env = {
      CONTROL_STATE: control,
      ROUTER_ADMIN_SECRET: SECRET,
      DISCORD_CLIENT_ID: '123456789012345678',
      DISCORD_CLIENT_SECRET: 'disc-secret-xyz',
      __OAUTH_FETCH: async (url) => {
        if (String(url).includes('/oauth2/token')) {
          return new Response(JSON.stringify({ access_token: 'tok_realm' }), { status: 200 });
        }
        return new Response(JSON.stringify({
          id: '757091869183311872',
          username: 'fuyumi_fox',
          global_name: 'Tiểu Thư Fuyumi',
          avatar: 'av_realm_01',
        }), { status: 200 });
      },
    };

    try {
      // Preflight OPTIONS for realm.thodong.com allows GET, POST, OPTIONS; evil.example.com omitted
      const okPre = await handleRouterRequest(
        new Request('https://api.thodong.com/api/realm/state', {
          method: 'OPTIONS',
          headers: { Origin: 'https://realm.thodong.com' },
        }),
        env,
      );
      assert.equal(okPre.status, 204);
      assert.equal(okPre.headers.get('Access-Control-Allow-Origin'), 'https://realm.thodong.com');
      assert.equal(okPre.headers.get('Access-Control-Allow-Credentials'), 'true');
      assert.equal(okPre.headers.get('Access-Control-Allow-Methods'), 'GET, POST, OPTIONS');

      const badPre = await handleRouterRequest(
        new Request('https://api.thodong.com/api/realm/state', {
          method: 'OPTIONS',
          headers: { Origin: 'https://evil.example.com' },
        }),
        env,
      );
      assert.equal(badPre.status, 204);
      assert.equal(badPre.headers.get('Access-Control-Allow-Origin'), null);

      // Unauthenticated GET /api/realm/state returns 401 with CORS header & zero BotGhost fields
      const unauthState = await handleRouterRequest(
        new Request('https://api.thodong.com/api/realm/state', {
          headers: { Origin: 'https://realm.thodong.com' },
        }),
        env,
      );
      assert.equal(unauthState.status, 401);
      assert.equal(unauthState.headers.get('Access-Control-Allow-Origin'), 'https://realm.thodong.com');
      assert.equal(unauthState.headers.get('Cache-Control'), 'no-store');
      const unauthJson = await unauthState.json();
      assert.equal(unauthJson.ok, false);
      assert.equal(unauthJson.error, 'UNAUTHENTICATED');
      assert.equal(unauthJson.needs_update_ack, undefined);

      // OAuth return_origin: valid realm.thodong.com preserved, invalid falls back to wiki.thodong.com
      const realmAuth = await issueSessionCookie(env, 'https://realm.thodong.com');
      assert.equal(realmAuth.cbRes.headers.get('Location'), 'https://realm.thodong.com/');
      assert.ok(realmAuth.setCookieList.some((c) => c.includes('Domain=.thodong.com')));

      const evilAuth = await issueSessionCookie(env, 'https://evil.example.com');
      assert.equal(evilAuth.cbRes.headers.get('Location'), 'https://wiki.thodong.com/me/');

      const defaultAuth = await issueSessionCookie(env, '');
      assert.equal(defaultAuth.cbRes.headers.get('Location'), 'https://wiki.thodong.com/me/');

      // Authenticated GET /api/realm/state & POST /api/realm/citadel/build sign HMAC, strip spoofed headers, and NEVER fail over to render
      const seenUpstream = [];
      let bothHomeDown = false;
      globalThis.fetch = async (url, init = {}) => {
        const u = String(url);
        seenUpstream.push({ url: u, method: init.method || 'GET', headers: new Headers(init.headers) });
        if (bothHomeDown) {
          return new Response('Tunnel down', { status: 530 });
        }
        return new Response(JSON.stringify({ ok: true, node: u }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      };

      const authedGet = await handleRouterRequest(
        new Request('https://api.thodong.com/api/realm/state', {
          headers: {
            Origin: 'https://realm.thodong.com',
            Cookie: `sumi_wiki_session=${realmAuth.sessionCookie}`,
            'x-sumi-wiki-user-id': '999999999999999999',
            'x-api-key': 'sneak-key',
            'x-sync-key': 'sneak-sync',
          },
        }),
        env,
      );
      assert.equal(authedGet.status, 200);
      assert.equal(authedGet.headers.get('Access-Control-Allow-Origin'), 'https://realm.thodong.com');
      assert.equal(authedGet.headers.get('Cache-Control'), 'no-store');
      assert.equal(seenUpstream[0].url, 'https://tuf.thodong.com/api/realm/state');
      assert.equal(seenUpstream[0].headers.get('x-sumi-wiki-user-id'), '757091869183311872');
      assert.equal(seenUpstream[0].headers.get('cookie'), null);
      assert.equal(seenUpstream[0].headers.get('x-api-key'), null);
      assert.equal(seenUpstream[0].headers.get('x-sync-key'), null);
      assert.equal(verifyRealmEdgeAuth(seenUpstream[0].headers, SECRET).ok, true);

      const authedPost = await handleRouterRequest(
        new Request('https://api.thodong.com/api/realm/citadel/build', {
          method: 'POST',
          headers: {
            Origin: 'https://realm.thodong.com',
            Cookie: `sumi_wiki_session=${realmAuth.sessionCookie}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ q: 296, r: 558 }),
        }),
        env,
      );
      assert.equal(authedPost.status, 200);
      assert.equal(authedPost.headers.get('Access-Control-Allow-Origin'), 'https://realm.thodong.com');
      assert.equal(verifyRealmEdgeAuth(seenUpstream[1].headers, SECRET).ok, true);

      // Both TUF & LEGACY return 530 in HYBRID mode -> MUST return 530 WITHOUT calling render!
      seenUpstream.length = 0;
      bothHomeDown = true;
      const homeDownRes = await handleRouterRequest(
        new Request('https://api.thodong.com/api/realm/state', {
          headers: {
            Origin: 'https://realm.thodong.com',
            Cookie: `sumi_wiki_session=${realmAuth.sessionCookie}`,
          },
        }),
        env,
      );
      assert.equal(homeDownRes.status, 530);
      assert.equal(homeDownRes.headers.get('Access-Control-Allow-Origin'), 'https://realm.thodong.com');
      assert.deepEqual(
        seenUpstream.map((x) => x.url),
        ['https://tuf.thodong.com/api/realm/state', 'https://legacy.thodong.com/api/realm/state'],
      );
      assert.equal(seenUpstream.some((x) => x.url.includes('onrender.com')), false);

      // Network timeout/throw on both home nodes -> 504 ALL_NODES_UNREACHABLE, still ZERO calls to render!
      seenUpstream.length = 0;
      globalThis.fetch = async (url) => {
        seenUpstream.push({ url: String(url) });
        throw new Error('ECONNREFUSED');
      };
      const allThrowRes = await handleRouterRequest(
        new Request('https://api.thodong.com/api/realm/state', {
          headers: {
            Origin: 'https://realm.thodong.com',
            Cookie: `sumi_wiki_session=${realmAuth.sessionCookie}`,
          },
        }),
        env,
      );
      assert.equal(allThrowRes.status, 504);
      assert.equal(allThrowRes.headers.get('Access-Control-Allow-Origin'), 'https://realm.thodong.com');
      assert.equal(seenUpstream.some((x) => x.url.includes('onrender.com')), false);

      // RENDER routing mode rejects /api/realm/* with 503 and NEVER calls render
      await control.setRoutingMode('RENDER');
      __resetRoutingModeCacheForTest();
      seenUpstream.length = 0;
      const renderModeRes = await handleRouterRequest(
        new Request('https://api.thodong.com/api/realm/state', {
          headers: {
            Origin: 'https://realm.thodong.com',
            Cookie: `sumi_wiki_session=${realmAuth.sessionCookie}`,
          },
        }),
        env,
      );
      assert.equal(renderModeRes.status, 503);
      assert.equal((await renderModeRes.json()).error, 'REALM_HOME_NODES_REQUIRED');
      assert.equal(renderModeRes.headers.get('Access-Control-Allow-Origin'), 'https://realm.thodong.com');
      assert.equal(seenUpstream.length, 0);
    } finally {
      __resetRoutingModeCacheForTest();
      globalThis.fetch = origFetch;
    }
  });

  it('3. Edge /api/realm/ws rejects rogue Origin (403), unauthenticated (401), and forwards valid WS upgrade to SUMI_REALM_HUB_DO', async () => {
    const control = createInMemoryControlState();
    const seenHubCalls = [];
    const env = {
      CONTROL_STATE: control,
      ROUTER_ADMIN_SECRET: SECRET,
      DISCORD_CLIENT_ID: '123456789012345678',
      DISCORD_CLIENT_SECRET: 'disc-secret-xyz',
      __OAUTH_FETCH: async (url) => {
        if (String(url).includes('/oauth2/token')) {
          return new Response(JSON.stringify({ access_token: 'tok_ws' }), { status: 200 });
        }
        return new Response(JSON.stringify({ id: '757091869183311872', username: 'fuyumi' }), { status: 200 });
      },
      SUMI_REALM_HUB_DO: {
        idFromName(name) {
          return `hub:${name}`;
        },
        get(id) {
          return {
            async fetch(req) {
              seenHubCalls.push({ id, url: req.url, headers: new Headers(req.headers) });
              return new Response(JSON.stringify({ ok: true, upgraded: true }), { status: 200 });
            },
          };
        },
      },
    };

    const { sessionCookie } = await issueSessionCookie(env, 'https://realm.thodong.com');

    const rogueWs = await handleRouterRequest(
      new Request('https://api.thodong.com/api/realm/ws?season_id=s1', {
        headers: {
          Upgrade: 'websocket',
          Origin: 'https://evil.example.com',
          Cookie: `sumi_wiki_session=${sessionCookie}`,
        },
      }),
      env,
    );
    assert.equal(rogueWs.status, 403);
    assert.equal(seenHubCalls.length, 0);

    const unauthWs = await handleRouterRequest(
      new Request('https://api.thodong.com/api/realm/ws?season_id=s1', {
        headers: {
          Upgrade: 'websocket',
          Origin: 'https://realm.thodong.com',
        },
      }),
      env,
    );
    assert.equal(unauthWs.status, 401);
    assert.equal(seenHubCalls.length, 0);

    const validWs = await handleRouterRequest(
      new Request('https://api.thodong.com/api/realm/ws?season_id=s1', {
        headers: {
          Upgrade: 'websocket',
          Origin: 'https://realm.thodong.com',
          Cookie: `sumi_wiki_session=${sessionCookie}`,
        },
      }),
      env,
    );
    assert.equal(validWs.status, 200);
    assert.equal(seenHubCalls.length, 1);
    assert.equal(seenHubCalls[0].id, 'hub:s1');
    assert.equal(verifyRealmEdgeAuth(seenHubCalls[0].headers, SECRET).userId, '757091869183311872');

    // /_router/realm-broadcast enforces Bearer auth (401/405) and dispatches to SUMI_REALM_HUB_DO
    const unauthBroadcast = await handleRouterRequest(
      new Request('https://api.thodong.com/_router/realm-broadcast', {
        method: 'POST',
        body: JSON.stringify({ channelKey: 'season:s1', payload: { type: 'tick' } }),
      }),
      env,
    );
    assert.equal(unauthBroadcast.status, 401);

    const getBroadcast = await handleRouterRequest(
      new Request('https://api.thodong.com/_router/realm-broadcast', {
        method: 'GET',
        headers: { Authorization: `Bearer ${SECRET}` },
      }),
      env,
    );
    assert.equal(getBroadcast.status, 405);

    const broadcasts = [];
    const broadcastEnv = {
      ...env,
      SUMI_REALM_HUB_DO: {
        idFromName: (name) => `hub:${name}`,
        get: (id) => ({
          broadcastRealmEvent: async (channelKey, payload) => {
            broadcasts.push({ id, channelKey, payload });
            return { ok: true, id: 1, channelKey, deliveredCount: 2 };
          },
        }),
      },
    };
    const okBroadcast = await handleRouterRequest(
      new Request('https://api.thodong.com/_router/realm-broadcast', {
        method: 'POST',
        headers: { Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ season_id: 's1', channelKey: 'season:s1', payload: { type: 'stage_advance' } }),
      }),
      broadcastEnv,
    );
    assert.equal(okBroadcast.status, 200);
    assert.equal(broadcasts.length, 1);
    assert.equal(broadcasts[0].id, 'hub:s1');
    assert.equal(broadcasts[0].channelKey, 'season:s1');
  });
});

describe('Task 2 — Express realmGatewayMiddleware & server.js /api/realm/* + /api/admin/migrate-realm-db', () => {
  const SECRET = 'express-realm-secret-5566';
  const SYNC_KEY = 'express-sync-secret-7788';

  it('4. verifyRealmEdgeAuth enforces timingSafeEqual HMAC, rejects spoofed userId, bad sig & expired ts', () => {
    assert.equal(EXPRESS_REALM_ORIGIN, 'https://realm.thodong.com');
    assert.equal(isAllowedExpressRealmCorsOrigin('https://realm.thodong.com'), true);
    assert.equal(isAllowedExpressRealmCorsOrigin('https://wiki.thodong.com'), true);
    assert.equal(isAllowedExpressRealmCorsOrigin('http://127.0.0.1:3000'), true);
    assert.equal(isAllowedExpressRealmCorsOrigin('https://evil.example.com'), false);

    const nowMs = 1_796_000_000_000;
    const headers = makeEdgeHmacHeaders({ secret: SECRET, ts: String(nowMs - 5000) });
    const okRes = verifyRealmEdgeAuth(headers, SECRET, nowMs);
    assert.equal(okRes.ok, true);
    assert.equal(okRes.userId, '757091869183311872');

    // Spoofed user ID with original sig must fail
    const spoofed = verifyRealmEdgeAuth({ ...headers, 'x-sumi-wiki-user-id': '887916221239025695' }, SECRET, nowMs);
    assert.equal(spoofed.ok, false);
    assert.equal(spoofed.error, 'SIGNATURE_MISMATCH');

    // Bad sig must fail
    const badSig = verifyRealmEdgeAuth({ ...headers, 'x-sumi-wiki-auth-sig': 'a'.repeat(64) }, SECRET, nowMs);
    assert.equal(badSig.ok, false);

    // Expired timestamp must fail
    const expiredTs = String(nowMs - 180_000);
    const expiredHeaders = makeEdgeHmacHeaders({ secret: SECRET, ts: expiredTs });
    assert.equal(verifyRealmEdgeAuth(expiredHeaders, SECRET, nowMs).error, 'EXPIRED_AUTH_TS');

    // Unconfigured secret fails closed
    assert.equal(verifyRealmEdgeAuth(headers, '', nowMs).error, 'SECRET_NOT_CONFIGURED');
  });

  it('5. mountRealmRoutes enforces 401/503 on /api/realm/state, 403 on /api/realm/sync/* & /api/admin/migrate-realm-db, and blocks SUPA/RENDER', async () => {
    const app = express();
    app.use(express.json());

    const ranMigrations = [];
    const appliedDeltas = [];
    const seenSql = [];
    const mockPool = {
      async query(sql, params) {
        const s = String(sql);
        seenSql.push(s.trim());
        if (/FROM realm\.seasons/i.test(s)) {
          return { rows: [{ season_id: 's1', name: 'Mùa 1', status: 'active', grid_size: 900 }] };
        }
        if (/FROM realm\.players/i.test(s)) {
          return { rows: [{ player_id: 'p1', user_id: params[1], tri_linh: 1200 }] };
        }
        if (/FROM realm\.citadels/i.test(s)) {
          return { rows: [{ citadel_id: 'c1', center_q: 296, center_r: 558, level: 2 }] };
        }
        if (/rpc_realm_sync_apply/i.test(s)) {
          appliedDeltas.push(JSON.parse(params[0]));
          return { rows: [{ result: { ok: true, applied: 1 } }] };
        }
        if (/rpc_realm_sync_pull/i.test(s)) {
          return {
            rows: [{
              result: {
                mode: 'deltas',
                minAvailableSeq: 1,
                latestSeq: 15,
                maxSeq: 15,
                hasMore: false,
                deltas: [{ seq: 15, table_name: 'seasons', op: 'U' }],
              },
            }],
          };
        }
        if (/MAX\(seq\)/i.test(s)) {
          return { rows: [{ latest_seq: 15 }] };
        }
        if (/FROM realm\./i.test(s)) {
          return { rows: [] };
        }
        return { rows: [] };
      },
    };

    const testEnv = {
      NODE_ROLE: 'legacy',
      EDGE_AUTH_SECRET: SECRET,
      ADMIN_SYNC_SECRET: SYNC_KEY,
    };

    mountRealmRoutes(app, {
      env: testEnv,
      pool: mockPool,
      runMigrationScript: async (opts) => {
        ranMigrations.push(opts);
        return { stdout: 'MIGRATE_OK', stderr: '' };
      },
    });

    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // Missing auth on /api/realm/state -> 401 + strict CORS
      const unauthRes = await fetch(`${baseUrl}/api/realm/state`, {
        headers: { Origin: 'https://realm.thodong.com' },
      });
      assert.equal(unauthRes.status, 401);
      assert.equal(unauthRes.headers.get('access-control-allow-origin'), 'https://realm.thodong.com');
      assert.equal(unauthRes.headers.get('cache-control'), 'no-store');

      // Valid HMAC auth on /api/realm/state -> 200
      const validRes = await fetch(`${baseUrl}/api/realm/state`, {
        headers: {
          Origin: 'https://realm.thodong.com',
          ...makeEdgeHmacHeaders({ secret: SECRET }),
        },
      });
      assert.equal(validRes.status, 200);
      const validJson = await validRes.json();
      assert.equal(validJson.ok, true);
      assert.equal(validJson.season.season_id, 's1');
      assert.equal(validJson.player.player_id, 'p1');
      assert.equal(validJson.citadel.citadel_id, 'c1');

      // Missing x-sync-key -> 403 on sync & migrate endpoints
      for (const [method, endpoint] of [
        ['POST', '/api/admin/migrate-realm-db'],
        ['POST', '/api/realm/sync/deltas'],
        ['POST', '/api/realm/sync/pull'],
        ['GET', '/api/realm/sync/snapshot'],
      ]) {
        const forbidden = await fetch(`${baseUrl}${endpoint}`, {
          method,
          headers: method === 'POST' ? { 'Content-Type': 'application/json' } : {},
          ...(method === 'POST' ? { body: '{}' } : {}),
        });
        assert.equal(forbidden.status, 403, `${method} ${endpoint} without x-sync-key must return 403`);
      }

      // Rejects SUPA source on /api/realm/sync/deltas & /api/admin/migrate-realm-db
      const supaSync = await fetch(`${baseUrl}/api/realm/sync/deltas`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-sync-key': SYNC_KEY },
        body: JSON.stringify({ originNode: 'supa', deltas: [] }),
      });
      assert.equal(supaSync.status, 403);
      assert.equal((await supaSync.json()).error, 'SUPA_FORBIDDEN_FOR_REALM');

      // Valid LAN sync deltas / pull / snapshot
      const okDeltas = await fetch(`${baseUrl}/api/realm/sync/deltas`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-sync-key': SYNC_KEY },
        body: JSON.stringify({
          originNode: 'tuf',
          latestSeq: 15,
          deltas: [{ seq: 15, table_name: 'seasons', op: 'U', pk_json: { season_id: 's1' }, row_json: { status: 'active' } }],
        }),
      });
      assert.equal(okDeltas.status, 200);
      assert.equal(appliedDeltas.length, 1);

      const okPull = await fetch(`${baseUrl}/api/realm/sync/pull`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-sync-key': SYNC_KEY },
        body: JSON.stringify({ afterSeq: 10, originNode: 'tuf' }),
      });
      assert.equal(okPull.status, 200);
      assert.equal((await okPull.json()).latestSeq, 15);

      const okSnap = await fetch(`${baseUrl}/api/realm/sync/snapshot?originNode=tuf`, {
        headers: { 'x-sync-key': SYNC_KEY },
      });
      assert.equal(okSnap.status, 200);
      const snapJson = await okSnap.json();
      assert.equal(snapJson.mode, 'snapshot');
      assert.equal(Object.keys(snapJson.snapshot).length, 13);
      assert.ok(
        seenSql.some((q) => /SET\s+TRANSACTION\s+ISOLATION\s+LEVEL\s+REPEATABLE\s+READ\s+READ\s+ONLY/i.test(q)),
        'Snapshot transaction must run under REPEATABLE READ READ ONLY',
      );

      // Boolean latestSeq rejected 400
      const boolSeq = await fetch(`${baseUrl}/api/realm/sync/deltas`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-sync-key': SYNC_KEY },
        body: JSON.stringify({ originNode: 'tuf', latestSeq: true, deltas: [] }),
      });
      assert.equal(boolSeq.status, 400);
      assert.equal((await boolSeq.json()).error, 'INVALID_LATEST_SEQ');

      // Valid /api/admin/migrate-realm-db executes migrate_v2_8_realm_schema.mjs --target legacy --apply
      const okMigrate = await fetch(`${baseUrl}/api/admin/migrate-realm-db`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-sync-key': SYNC_KEY },
        body: '{}',
      });
      assert.equal(okMigrate.status, 200);
      assert.deepEqual(ranMigrations[0].args, ['--target', 'legacy', '--apply']);

      // /api/admin/migrate-realm-db rejects target=supa, RENDER, and /api/realm/me allows GET / rejects POST
      const supaMigrate = await fetch(`${baseUrl}/api/admin/migrate-realm-db`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-sync-key': SYNC_KEY },
        body: JSON.stringify({ target: 'supa' }),
      });
      assert.equal(supaMigrate.status, 400);
      assert.equal((await supaMigrate.json()).error, 'SUPA_FORBIDDEN_FOR_REALM');

      testEnv.RENDER = '1';
      const renderMigrate = await fetch(`${baseUrl}/api/admin/migrate-realm-db`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-sync-key': SYNC_KEY },
        body: '{}',
      });
      assert.equal(renderMigrate.status, 400);
      assert.equal((await renderMigrate.json()).error, 'UNSUPPORTED_ON_RENDER');
      delete testEnv.RENDER;

      const realmMeGet = await fetch(`${baseUrl}/api/realm/me`, {
        headers: {
          Origin: 'https://realm.thodong.com',
          ...makeEdgeHmacHeaders({ secret: SECRET }),
        },
      });
      assert.equal(realmMeGet.status, 200);
      assert.equal((await realmMeGet.json()).player.player_id, 'p1');

      const realmStatePost = await fetch(`${baseUrl}/api/realm/state`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...makeEdgeHmacHeaders({ secret: SECRET }) },
        body: '{}',
      });
      assert.equal(realmStatePost.status, 405);
    } finally {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(() => resolve()));
    }
  });

  it('5a-owner. GET /api/realm/state enriches ownerName on citadel and otherCitadels, and POST /citadel/place forwards ownerName', async () => {
    const app = express();
    app.use(express.json());
    let capturedPlaceOpts = null;
    const fakePool = {
      async query(sql) {
        const s = String(sql);
        if (s.includes('FROM realm.seasons')) {
          return { rows: [{ season_id: 'season_1', seed: 202628, current_stage: 1, status: 'active', starts_at: new Date().toISOString() }] };
        }
        if (s.includes('FROM realm.players')) {
          return { rows: [{ player_id: 'season_1:757091869183311872', user_id: '757091869183311872', tri_linh: 10000, meta: { owner_name: 'Fuyumi' } }] };
        }
        if (s.includes('c.user_id <> $2')) {
          return {
            rows: [
              { citadel_id: 'cit_other', user_id: '111111111111111111', name: 'Thành Láng Giềng', center_q: 265, center_r: 545, level: 2, def_power: 375, hp: 1225, max_hp: 1225, stability: 100, biome_id: 1, newbie_shield_until: null, display_name: null, meta_owner_name: 'Hắc Long' },
              { citadel_id: 'cit_felix', user_id: '1311778045991850019', name: 'Thành Chính', center_q: 277, center_r: 458, level: 3, def_power: 465, hp: 1450, max_hp: 1450, stability: 100, biome_id: 5, newbie_shield_until: null, display_name: null, meta_owner_name: null },
            ],
          };
        }
        if (s.includes('FROM public.users')) {
          return { rows: [{ user_id: '1311778045991850019', username: 'felix.tws' }] };
        }
        if (s.includes('FROM realm.army_units')) {
          return { rows: [{ unit_type: 'infantry', count: 20, wounded: 0 }, { unit_type: 'worker', count: 20, wounded: 0 }] };
        }
        if (s.includes('FROM realm.citadels')) {
          return { rows: [{ citadel_id: 'cit_me', user_id: '757091869183311872', name: 'Thành Chính', center_q: 203, center_r: 552, level: 3, def_power: 465, hp: 1450, max_hp: 1450, food_stock: 200, water_stock: 200, inventory_json: { raw_10_hoa_tien_tra_mang: 40, wagon: 1 } }] };
        }
        return { rows: [] };
      },
    };
    mountRealmRoutes(app, {
      env: { NODE_ROLE: 'tuf', EDGE_AUTH_SECRET: SECRET },
      pool: fakePool,
      services: {
        placeCitadel: async (_tx, _uid, q, r, opts) => {
          capturedPlaceOpts = opts;
          return { ok: true, center_q: q, center_r: r, ownerName: opts?.ownerName };
        },
      },
    });

    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    try {
      const headers = makeEdgeHmacHeaders({ secret: SECRET, userId: '757091869183311872', username: 'fuyumi', globalName: 'Fuyumi' });
      const stRes = await fetch(`${baseUrl}/api/realm/state`, { headers });
      assert.equal(stRes.status, 200);
      const stBody = await stRes.json();
      assert.equal(stBody.citadel.ownerName, 'Fuyumi');
      assert.equal(stBody.otherCitadels.length, 2);
      assert.equal(stBody.otherCitadels[0].ownerName, 'Hắc Long');
      assert.equal(stBody.otherCitadels[1].ownerName, 'felix.tws');
      assert.equal(stBody.armyUnits.infantry, 20);
      assert.equal(stBody.armyUnits.worker, 20);
      assert.equal(stBody.armyTotalCount, 40);
      assert.equal(stBody.foodStock, 200);
      assert.equal(stBody.waterStock, 200);
      assert.equal(stBody.warehouse.raw.raw_10_hoa_tien_tra_mang, 40);
      assert.equal(stBody.warehouse.wagons, 1);

      const plRes = await fetch(`${baseUrl}/api/realm/citadel/place`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ q: 203, r: 552 }),
      });
      assert.equal(plRes.status, 200);
      assert.equal(capturedPlaceOpts?.ownerName, 'Fuyumi');
    } finally {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(() => resolve()));
    }
  });

  it('5b. Express 4 /api/realm/sync/* catches synchronous getRealmPgPool throws and blocks NODE_ROLE render/supa', async () => {
    const app = express();
    app.use(express.json());
    const testEnv = {
      NODE_ROLE: 'legacy',
      ADMIN_SYNC_SECRET: SYNC_KEY,
    };
    let poolCalls = 0;
    mountRealmRoutes(app, {
      env: testEnv,
      getRealmPgPool: () => {
        poolCalls += 1;
        throw new Error('MISSING_REALM_PG_URL_FOR_LEGACY');
      },
    });

    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    try {
      // Synchronous throw inside getRealmPgPool must return clean 500 JSON (no Express 4 unhandled rejection)
      const deltasErr = await fetch(`${baseUrl}/api/realm/sync/deltas`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-sync-key': SYNC_KEY },
        body: JSON.stringify({ originNode: 'tuf', deltas: [] }),
      });
      assert.equal(deltasErr.status, 500);
      assert.equal((await deltasErr.json()).error, 'REALM_SYNC_DELTAS_FAILED');

      const pullErr = await fetch(`${baseUrl}/api/realm/sync/pull`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-sync-key': SYNC_KEY },
        body: JSON.stringify({ afterSeq: 0 }),
      });
      assert.equal(pullErr.status, 500);
      assert.equal((await pullErr.json()).error, 'REALM_SYNC_PULL_FAILED');

      const snapErr = await fetch(`${baseUrl}/api/realm/sync/snapshot`, {
        headers: { 'x-sync-key': SYNC_KEY },
      });
      assert.equal(snapErr.status, 500);
      assert.equal((await snapErr.json()).error, 'REALM_SYNC_SNAPSHOT_FAILED');
      assert.equal(poolCalls, 3);

      // NODE_ROLE = 'render' and 'supa' rejected before touching getRealmPgPool
      for (const [badRole, expectedStatus, expectedErr] of [
        ['render', 400, 'UNSUPPORTED_ON_RENDER'],
        ['supa', 403, 'SUPA_FORBIDDEN_FOR_REALM'],
      ]) {
        testEnv.NODE_ROLE = badRole;
        const rDeltas = await fetch(`${baseUrl}/api/realm/sync/deltas`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-sync-key': SYNC_KEY },
          body: JSON.stringify({ deltas: [] }),
        });
        assert.equal(rDeltas.status, expectedStatus);
        assert.equal((await rDeltas.json()).error, expectedErr);

        const rPull = await fetch(`${baseUrl}/api/realm/sync/pull`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-sync-key': SYNC_KEY },
          body: '{}',
        });
        assert.equal(rPull.status, expectedStatus);

        const rSnap = await fetch(`${baseUrl}/api/realm/sync/snapshot`, {
          headers: { 'x-sync-key': SYNC_KEY },
        });
        assert.equal(rSnap.status, expectedStatus);
      }
      assert.equal(poolCalls, 3);
    } finally {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(() => resolve()));
    }
  });

  it('6. Live Express server.js mounts /api/realm/* without wildcard ACAO:* or BotGhost padding', async () => {
    const origRouterSecret = process.env.ROUTER_ADMIN_SECRET;
    const origEdgeSecret = process.env.EDGE_AUTH_SECRET;
    delete process.env.ROUTER_ADMIN_SECRET;
    delete process.env.EDGE_AUTH_SECRET;

    const testServer = await createTestServer();
    try {
      const preflight = await testServer.fetch('/api/realm/state', {
        method: 'OPTIONS',
        headers: { Origin: 'https://realm.thodong.com' },
      });
      assert.equal(preflight.status, 204);
      assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://realm.thodong.com');

      // Fail closed 503 when auth secret is unconfigured
      const unconfigured = await testServer.fetch('/api/realm/state', {
        headers: { Origin: 'https://evil.example.com' },
      });
      assert.equal(unconfigured.status, 503);
      assert.equal(unconfigured.headers.get('access-control-allow-origin'), null);
      const unconfBody = await unconfigured.json();
      assert.equal(unconfBody.ok, false);
      assert.equal(unconfBody.error, 'AUTH_SECRET_NOT_CONFIGURED');
      assert.equal(unconfBody.needs_update_ack, undefined);

      // Configured secret -> unauthenticated / spoofed request returns 401 without ACAO:* or BotGhost padding
      process.env.ROUTER_ADMIN_SECRET = 'live-server-test-secret';
      const evilUnauth = await testServer.fetch('/api/realm/state', {
        headers: {
          Origin: 'https://evil.example.com',
          'x-sumi-wiki-user-id': '757091869183311872',
          'x-sumi-wiki-auth-sig': '0'.repeat(64),
        },
      });
      assert.equal(evilUnauth.status, 401);
      assert.equal(evilUnauth.headers.get('access-control-allow-origin'), null);
      const errBody = await evilUnauth.json();
      assert.equal(errBody.ok, false);
      assert.equal(errBody.error, 'UNAUTHORIZED');
      assert.equal(errBody.needs_update_ack, undefined);

      const realmUnauth = await testServer.fetch('/api/realm/state', {
        headers: { Origin: 'https://realm.thodong.com' },
      });
      assert.equal(realmUnauth.status, 401);
      assert.equal(realmUnauth.headers.get('access-control-allow-origin'), 'https://realm.thodong.com');
      assert.equal(realmUnauth.headers.get('access-control-allow-credentials'), 'true');

      const syncForbidden = await testServer.fetch('/api/realm/sync/deltas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      assert.equal(syncForbidden.status, 403);
      assert.equal((await syncForbidden.json()).needs_update_ack, undefined);

      const migForbidden = await testServer.fetch('/api/admin/migrate-realm-db', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      assert.equal(migForbidden.status, 403);
    } finally {
      if (origRouterSecret === undefined) delete process.env.ROUTER_ADMIN_SECRET;
      else process.env.ROUTER_ADMIN_SECRET = origRouterSecret;
      if (origEdgeSecret === undefined) delete process.env.EDGE_AUTH_SECRET;
      else process.env.EDGE_AUTH_SECRET = origEdgeSecret;
      await testServer.close();
    }
  });
});

describe('Task 2 — SumiRealmHubDO WebSocket Hibernation, SQLite Persistence & Wrangler Binding', () => {
  it('7. SumiRealmHubDO enforces Origin/channel/payload security, isolates server events & survives Hibernation', async () => {
    const sql = makeFakeSqlStorage();
    const accepted = [];
    const sock1Client = makeFakeSocket('c1');
    const sock1Server = makeFakeSocket('s1');
    const sock2Client = makeFakeSocket('c2');
    const sock2Server = makeFakeSocket('s2');
    let pairCount = 0;

    const ctx = {
      storage: { sql },
      blockConcurrencyWhile: async (fn) => fn(),
      acceptWebSocket: (ws) => accepted.push(ws),
      getWebSockets: () => accepted.filter((s) => s.readyState === 1),
    };
    const env = {
      __WEBSOCKET_PAIR: () => {
        pairCount += 1;
        return pairCount === 1 ? [sock1Client, sock1Server] : [sock2Client, sock2Server];
      },
    };

    const hub = new SumiRealmHubDO(ctx, env);

    // Rogue WebSocket Origin AND missing WebSocket Origin both rejected 403 on direct SumiRealmHubDO.fetch()
    const rogueRes = await hub.fetch(
      new Request('https://api.thodong.com/api/realm/ws', {
        headers: { Upgrade: 'websocket', Origin: 'https://evil.example.com' },
      }),
    );
    assert.equal(rogueRes.status, 403);

    const missingOriginWs = await hub.fetch(
      new Request('https://api.thodong.com/api/realm/ws', {
        headers: { Upgrade: 'websocket' },
      }),
    );
    assert.equal(missingOriginWs.status, 403);
    assert.equal((await missingOriginWs.json()).error, 'FORBIDDEN_ORIGIN');

    // Internal POST /broadcast without Origin still succeeds (200)
    const internalBroadcast = await hub.fetch(
      new Request('https://do.internal/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channelKey: 'season:s1', payload: { type: 'stage_advance', stage: 1 } }),
      }),
    );
    assert.equal(internalBroadcast.status, 200);
    assert.ok(sql.events.some((ev) => ev.channel_key === 'season:s1' && ev.event_type === 'stage_advance'));

    // Wildcard '*' or unauthorized user:<otherId> on handshake rejected 403
    const wildcardInit = await hub.fetch(
      new Request('https://api.thodong.com/api/realm/ws?channel=*', {
        headers: { Upgrade: 'websocket', Origin: 'https://realm.thodong.com', 'x-sumi-wiki-user-id': '757091869183311872' },
      }),
    );
    assert.equal(wildcardInit.status, 403);
    assert.equal((await wildcardInit.json()).error, 'FORBIDDEN_CHANNEL');

    const crossUserInit = await hub.fetch(
      new Request('https://api.thodong.com/api/realm/ws?channel=user:887916221239025695', {
        headers: { Upgrade: 'websocket', Origin: 'https://realm.thodong.com', 'x-sumi-wiki-user-id': '757091869183311872' },
      }),
    );
    assert.equal(crossUserInit.status, 403);

    // Connect 2 authenticated sockets directly via SumiRealmHubDO.fetch()
    const wsRes1 = await hub.fetch(
      new Request('https://api.thodong.com/api/realm/ws?channel=global', {
        headers: {
          Upgrade: 'websocket',
          Origin: 'https://realm.thodong.com',
          'x-sumi-wiki-user-id': '757091869183311872',
        },
      }),
    );
    assert.equal(wsRes1.status, 101);
    assert.equal(wsRes1.webSocket, sock1Client);

    const wsRes2 = await hub.fetch(
      new Request('https://api.thodong.com/api/realm/ws?channel=season:s1', {
        headers: {
          Upgrade: 'websocket',
          Origin: 'https://realm.thodong.com',
          'x-sumi-wiki-user-id': '887916221239025695',
        },
      }),
    );
    assert.equal(wsRes2.status, 101);

    // Rejects wildcard '*' & cross-user subscribe, allows own user:<selfId>
    await hub.webSocketMessage(sock1Server, JSON.stringify({ type: 'subscribe', channel: '*' }));
    assert.equal(JSON.parse(sock1Server.sent.at(-1)).code, 'FORBIDDEN_CHANNEL');

    await hub.webSocketMessage(sock1Server, JSON.stringify({ type: 'subscribe', channel: 'user:887916221239025695' }));
    assert.equal(JSON.parse(sock1Server.sent.at(-1)).code, 'FORBIDDEN_CHANNEL');

    await hub.webSocketMessage(sock1Server, JSON.stringify({ type: 'subscribe', channel: 'user:757091869183311872' }));
    assert.equal(JSON.parse(sock1Server.sent.at(-1)).type, 'subscribed');
    assert.ok(JSON.parse(sock1Server.sent.at(-1)).channels.includes('user:757091869183311872'));

    // Unauthenticated socket rejected from alliance:*
    const unauthSock = makeFakeSocket('unauth');
    unauthSock.serializeAttachment({ userId: null, channels: ['global'] });
    await hub.webSocketMessage(unauthSock, JSON.stringify({ type: 'subscribe', channel: 'alliance:99' }));
    assert.equal(JSON.parse(unauthSock.sent.at(-1)).code, 'FORBIDDEN_CHANNEL');

    // Oversized frame (> 16384 bytes) rejected with PAYLOAD_TOO_LARGE
    await hub.webSocketMessage(sock1Server, JSON.stringify({ type: 'client_chat', text: 'x'.repeat(17_000) }));
    assert.equal(JSON.parse(sock1Server.sent.at(-1)).code, 'PAYLOAD_TOO_LARGE');

    // Unsubscribed target channel rejected with FORBIDDEN_CHANNEL
    await hub.webSocketMessage(sock1Server, JSON.stringify({ type: 'client_ping', channelKey: 'season:s1' }));
    assert.equal(JSON.parse(sock1Server.sent.at(-1)).code, 'FORBIDDEN_CHANNEL');

    // Subscribe to season:s1, test ping -> pong & valid client message
    await hub.webSocketMessage(sock1Server, JSON.stringify({ type: 'ping' }));
    assert.equal(JSON.parse(sock1Server.sent.at(-1)).type, 'pong');

    await hub.webSocketMessage(sock1Server, JSON.stringify({ type: 'subscribe', channel: 'season:s1' }));
    assert.equal(JSON.parse(sock1Server.sent.at(-1)).type, 'subscribed');

    // Client attempting to spoof server-authoritative type 'stage_advance' gets wrapped as 'client_event', source:'client',
    // stamped with authenticated senderUserId, and stored in isolated clientEvents (never touching/evicting sql.events)
    const serverEventsCountBefore = sql.events.length;
    await hub.webSocketMessage(
      sock1Server,
      JSON.stringify({
        type: 'stage_advance',
        channelKey: 'season:s1',
        payload: { stage: 4, senderUserId: '999999999999999999' },
      }),
    );
    assert.equal(sql.events.length, serverEventsCountBefore, 'Client frame must NOT pollute server realm_hub_events');
    assert.equal(sql.clientEvents.length, 1);
    const wrappedEvt = JSON.parse(sock2Server.sent.at(-1));
    assert.equal(wrappedEvt.type, 'client_event');
    assert.equal(wrappedEvt.source, 'client');
    assert.equal(wrappedEvt.payload.requestedType, 'stage_advance');
    assert.equal(wrappedEvt.payload.senderUserId, '757091869183311872');
    assert.equal(wrappedEvt.payload.source, 'client');

    // Safe allowlisted client type 'march_ping' works and preserves senderUserId
    await hub.webSocketMessage(
      sock1Server,
      JSON.stringify({ type: 'march_ping', channelKey: 'season:s1', payload: { q: 450, r: 450 } }),
    );
    const pingEvt = JSON.parse(sock2Server.sent.at(-1));
    assert.equal(pingEvt.type, 'march_ping');
    assert.equal(pingEvt.source, 'client');
    assert.equal(pingEvt.payload.senderUserId, '757091869183311872');

    // Post-hibernation recovery: fresh SumiRealmHubDO instance with empty WeakMap restores subscriptions via deserializeAttachment()
    const hubAfterWake = new SumiRealmHubDO(ctx, env);
    const beforeWakeSock2 = sock2Server.sent.length;
    const unsubBroadcast = await hubAfterWake.broadcastRealmEvent('alliance:99', { type: 'rally_alert', power: 50000 });
    assert.equal(unsubBroadcast.ok, true);
    assert.equal(unsubBroadcast.deliveredCount, 0);
    assert.equal(sock2Server.sent.length, beforeWakeSock2);

    const wakeBroadcast = await hubAfterWake.broadcastRealmEvent('season:s1', { type: 'radar_warning', etaSec: 60 });
    assert.equal(wakeBroadcast.ok, true);
    assert.equal(wakeBroadcast.deliveredCount, 2);
    assert.equal(JSON.parse(sock1Server.sent.at(-1)).type, 'radar_warning');
    assert.equal(JSON.parse(sock2Server.sent.at(-1)).type, 'radar_warning');
    assert.equal(JSON.parse(sock2Server.sent.at(-1)).source, 'server');

    // Hibernation webSocketClose closes readyState === 2 (CLOSING) AND normalizes reserved close codes (1005/1006)
    const sockClosing = makeFakeSocket('closing');
    sockClosing.readyState = 2;
    await hubAfterWake.webSocketClose(sockClosing, 1005, '', false);
    assert.equal(sockClosing.readyState, 3);
    assert.equal(sockClosing.closed[0].code, 1000);

    await hubAfterWake.webSocketClose(sock2Server, 1005, '', false);
    await hubAfterWake.webSocketError(sock1Server, new Error('simulated reset'));
    assert.equal(sock1Server.readyState, 3);

    // Ensure direct createRealmHubEngine export stays functional
    const engineDirect = createRealmHubEngine(sql, { getWebSockets: () => [] });
    const directRes = await engineDirect.broadcastRealmEvent('global', { type: 'heartbeat' });
    assert.equal(directRes.ok, true);
  });

  it('8. wrangler.toml & worker.js declare SUMI_REALM_HUB_DO with v2 SQLite migration', () => {
    const wranglerToml = fs.readFileSync(path.resolve('cloudflare/sumi-api-router/wrangler.toml'), 'utf8');
    assert.match(wranglerToml, /name\s*=\s*"SUMI_REALM_HUB_DO"/);
    assert.match(wranglerToml, /class_name\s*=\s*"SumiRealmHubDO"/);
    assert.match(wranglerToml, /tag\s*=\s*"v2"/);
    assert.match(wranglerToml, /new_sqlite_classes\s*=\s*\["SumiRealmHubDO"\]/);

    const workerSrc = fs.readFileSync(path.resolve('cloudflare/sumi-api-router/worker.js'), 'utf8');
    assert.match(workerSrc, /export\s+class\s+SumiRealmHubDO\s+extends\s+DurableObject/);
    assert.match(workerSrc, /from\s+'\.\/realmHubDO\.js'/);
  });
});
