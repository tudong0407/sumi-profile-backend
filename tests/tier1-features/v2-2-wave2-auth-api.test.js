import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  handleRouterRequest,
  createInMemoryControlState,
  __resetRoutingModeCacheForTest,
  normalizeRouterPathname,
  sanitizeRelativeReturnTo,
  applyWikiCorsHeaders,
  isAllowedWikiCorsOrigin,
  buildInternalRouterErrorResponse,
} from '../../cloudflare/sumi-api-router/routerCore.js';
import {
  getQuanliLiveMeta,
  verifyWikiEdgeAuthHeaders,
  getWikiMeSnapshot,
} from '../../src/services/wikiMeService.js';
import {
  getCurrentQuanliSeason,
  getQuanliWeekKey,
  getWeeklyHotTrend,
  V20_WEEKLY_HOT_TRENDS,
  resolvePetBudgetTierKey,
  getActivePetShopIncomeMult,
} from '../../src/data/v20ShopCatalog.js';
import {
  verifyWikiManifestParity,
  verifyLiveWikiPagesDeployment,
} from '../../scripts/sync_discord_and_wiki.mjs';
import {
  PET_CATALOG,
  EQUIPMENT_CATALOG,
  DOMAIN_CATALOG,
  DIVINE_SENSE_CATALOG,
  DIVINE_REALM_CATALOG,
  AVATAR_FRAMES,
  GACHA_ROLE_CATALOG,
  V20_WEAPON_EVOLUTIONS,
} from '../../src/data/catalog.js';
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

function makeReadOnlySpySupabase(tables = {}, options = {}) {
  const throwMutation = (method) => () => {
    throw new Error(`READ_ONLY_VIOLATION: .${method}() MUST NOT be called in getWikiMeSnapshot`);
  };
  const tableErrors = options.errors || {};

  return {
    rpc: throwMutation('rpc'),
    from(tableName) {
      const state = {
        filters: [],
        inFilters: [],
        gteFilters: [],
        lteFilters: [],
        orderCol: null,
        orderAsc: true,
        singleMode: null,
      };
      const execute = () => {
        if (tableErrors[tableName]) {
          return { data: null, error: tableErrors[tableName] };
        }
        let rows = Array.isArray(tables[tableName]) ? tables[tableName].map((r) => ({ ...r })) : [];
        for (const [col, val] of state.filters) {
          rows = rows.filter((r) => String(r[col]) === String(val));
        }
        for (const [col, vals] of state.inFilters) {
          const allowed = new Set((vals || []).map((v) => String(v)));
          rows = rows.filter((r) => allowed.has(String(r[col])));
        }
        for (const [col, val] of state.gteFilters) {
          rows = rows.filter((r) => Number(r[col]) >= Number(val));
        }
        for (const [col, val] of state.lteFilters) {
          rows = rows.filter((r) => Number(r[col]) <= Number(val));
        }
        if (state.orderCol) {
          rows.sort((a, b) => {
            const av = a[state.orderCol] ?? 0;
            const bv = b[state.orderCol] ?? 0;
            if (av === bv) return 0;
            return (av > bv ? 1 : -1) * (state.orderAsc ? 1 : -1);
          });
        }
        if (state.singleMode === 'maybeSingle') {
          return { data: rows[0] || null, error: null };
        }
        if (state.singleMode === 'single') {
          return rows[0] ? { data: rows[0], error: null } : { data: null, error: { message: 'Row not found' } };
        }
        return { data: rows, error: null };
      };

      const chain = {
        select() {
          return chain;
        },
        eq(col, val) {
          state.filters.push([col, val]);
          return chain;
        },
        in(col, vals) {
          state.inFilters.push([col, vals]);
          return chain;
        },
        gte(col, val) {
          state.gteFilters.push([col, val]);
          return chain;
        },
        lte(col, val) {
          state.lteFilters.push([col, val]);
          return chain;
        },
        order(col, opts = {}) {
          state.orderCol = col;
          state.orderAsc = opts?.ascending !== false;
          return chain;
        },
        limit(n) {
          return {
            ...chain,
            then: (onFulfilled, onRejected) => {
              const res = execute();
              if (Array.isArray(res.data)) res.data = res.data.slice(0, n);
              return Promise.resolve(res).then(onFulfilled, onRejected);
            },
          };
        },
        maybeSingle() {
          state.singleMode = 'maybeSingle';
          return Promise.resolve(execute());
        },
        single() {
          state.singleMode = 'single';
          return Promise.resolve(execute());
        },
        insert: throwMutation('insert'),
        update: throwMutation('update'),
        upsert: throwMutation('upsert'),
        delete: throwMutation('delete'),
        then(onFulfilled, onRejected) {
          return Promise.resolve(execute()).then(onFulfilled, onRejected);
        },
      };
      return chain;
    },
  };
}

describe('Wave 2 Task 1 — Edge Discord OAuth2 + Read-Only /api/wiki/me & /api/quanli/live-meta', () => {
  const SECRET = 'wave2-test-router-admin-secret-9988';

  it('1. Edge OAuth2 session & login handle unconfigured secrets safely with CORS & no-store', async () => {
    const envUnconfigured = { CONTROL_STATE: createInMemoryControlState() };

    const sessRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/auth/discord/session', {
        headers: { Origin: 'https://wiki.thodong.com' },
      }),
      envUnconfigured,
    );
    assert.equal(sessRes.status, 200);
    assert.equal(sessRes.headers.get('Access-Control-Allow-Origin'), 'https://wiki.thodong.com');
    assert.equal(sessRes.headers.get('Access-Control-Allow-Credentials'), 'true');
    assert.equal(sessRes.headers.get('Cache-Control'), 'no-store');
    assert.deepEqual(await sessRes.json(), {
      ok: true,
      configured: false,
      authenticated: false,
      user: null,
    });

    const loginJsonRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/auth/discord/login', {
        headers: { Origin: 'http://localhost:8788', Accept: 'application/json' },
      }),
      envUnconfigured,
    );
    assert.equal(loginJsonRes.status, 503);
    assert.equal(loginJsonRes.headers.get('Access-Control-Allow-Origin'), 'http://localhost:8788');
    assert.equal(loginJsonRes.headers.get('Cache-Control'), 'no-store');
    const loginErr = await loginJsonRes.json();
    assert.equal(loginErr.ok, false);
    assert.equal(loginErr.error, 'OAUTH_NOT_CONFIGURED');

    const loginHtmlRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/auth/discord/login', {
        headers: { Accept: 'text/html,application/xhtml+xml' },
      }),
      envUnconfigured,
    );
    assert.equal(loginHtmlRes.status, 302);
    assert.equal(
      loginHtmlRes.headers.get('Location'),
      'https://wiki.thodong.com/me/?auth_error=not_configured',
    );
  });

  it('2. Edge OAuth2 full flow: login -> callback -> session -> /api/wiki/me edge gate -> logout', async () => {
    const origFetch = globalThis.fetch;
    __resetRoutingModeCacheForTest();
    const control = createInMemoryControlState();
    await control.setRoutingMode('LEGACY');

    let seenTokenBody = null;
    const oauthFetch = async (url, init = {}) => {
      const u = String(url);
      if (u === 'https://discord.com/api/oauth2/token') {
        seenTokenBody = String(init.body || '');
        return new Response(JSON.stringify({ access_token: 'disc_tok_123', token_type: 'Bearer' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (u === 'https://discord.com/api/users/@me') {
        assert.equal(init.headers?.Authorization || init.headers?.get?.('Authorization'), 'Bearer disc_tok_123');
        return new Response(JSON.stringify({
          id: '757091869183311872',
          username: 'fuyumi_fox',
          global_name: 'Tiểu Thư Fuyumi 🌸',
          avatar: 'av_hash_999',
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('Unexpected OAuth URL', { status: 500 });
    };

    const env = {
      CONTROL_STATE: control,
      ROUTER_ADMIN_SECRET: SECRET,
      DISCORD_CLIENT_ID: '123456789012345678',
      DISCORD_CLIENT_SECRET: 'disc-client-secret-xyz',
      __OAUTH_FETCH: oauthFetch,
    };

    // 2a. OPTIONS preflight returns 204 with CORS for allowlist, omits ACAO for evil origin
    for (const path of ['/api/auth/discord/session', '/api/wiki/me', '/api/wiki/me/summary', '/api/quanli/live-meta']) {
      const okPre = await handleRouterRequest(
        new Request(`https://api.thodong.com${path}`, {
          method: 'OPTIONS',
          headers: { Origin: 'http://127.0.0.1:4173' },
        }),
        env,
      );
      assert.equal(okPre.status, 204);
      assert.equal(okPre.headers.get('Access-Control-Allow-Origin'), 'http://127.0.0.1:4173');
      assert.equal(okPre.headers.get('Access-Control-Allow-Credentials'), 'true');
      assert.equal(okPre.headers.get('Vary'), 'Origin');

      const badPre = await handleRouterRequest(
        new Request(`https://api.thodong.com${path}`, {
          method: 'OPTIONS',
          headers: { Origin: 'https://evil.example' },
        }),
        env,
      );
      assert.equal(badPre.status, 204);
      assert.equal(badPre.headers.get('Access-Control-Allow-Origin'), null);
    }

    // 2b. Login signs state cookie & sanitizes unsafe return_to
    const badReturnLogin = await handleRouterRequest(
      new Request('https://api.thodong.com/api/auth/discord/login?return_to=//evil.com/phish'),
      env,
    );
    assert.equal(badReturnLogin.status, 302);
    const badLoc = new URL(badReturnLogin.headers.get('Location'));
    assert.equal(badLoc.origin, 'https://discord.com');
    assert.equal(badLoc.pathname, '/oauth2/authorize');
    assert.equal(badLoc.searchParams.get('client_id'), '123456789012345678');
    assert.equal(badLoc.searchParams.get('redirect_uri'), 'https://api.thodong.com/api/auth/discord/callback');
    assert.equal(badLoc.searchParams.get('scope'), 'identify');
    const stateFromAuth = badLoc.searchParams.get('state');
    const loginCookies = extractCookies(badReturnLogin);
    assert.equal(loginCookies.byName.sumi_oauth_state, stateFromAuth);
    assert.ok(loginCookies.rawList[0].includes('HttpOnly'));
    assert.ok(loginCookies.rawList[0].includes('Secure'));
    assert.ok(loginCookies.rawList[0].includes('SameSite=Lax'));
    assert.ok(loginCookies.rawList[0].includes('Path=/api/auth/discord'));

    // Valid relative return_to
    const goodLogin = await handleRouterRequest(
      new Request('https://api.thodong.com/api/auth/discord/login?return_to=/me/?tab=quanli'),
      env,
    );
    const goodLoc = new URL(goodLogin.headers.get('Location'));
    const goodState = goodLoc.searchParams.get('state');

    // 2c. Callback access_denied & tampered state rejections
    const deniedRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/auth/discord/callback?error=access_denied'),
      env,
    );
    assert.equal(deniedRes.status, 302);
    assert.equal(deniedRes.headers.get('Location'), 'https://wiki.thodong.com/me/?auth_error=access_denied');

    const tamperedStateRes = await handleRouterRequest(
      new Request(`https://api.thodong.com/api/auth/discord/callback?code=abc&state=${encodeURIComponent(goodState)}x`, {
        headers: { Cookie: `sumi_oauth_state=${goodState}` },
      }),
      env,
    );
    assert.equal(tamperedStateRes.status, 302);
    assert.equal(tamperedStateRes.headers.get('Location'), 'https://wiki.thodong.com/me/?auth_error=invalid_state');

    // 2d. Valid callback exchanges code and sets signed sumi_wiki_session cookie
    const cbRes = await handleRouterRequest(
      new Request(`https://api.thodong.com/api/auth/discord/callback?code=auth_code_777&state=${encodeURIComponent(goodState)}`, {
        headers: { Cookie: `sumi_oauth_state=${goodState}` },
      }),
      env,
    );
    assert.equal(cbRes.status, 302);
    assert.equal(cbRes.headers.get('Location'), 'https://wiki.thodong.com/me/?tab=quanli');
    assert.ok(seenTokenBody.includes('grant_type=authorization_code'));
    assert.ok(seenTokenBody.includes('code=auth_code_777'));
    const cbCookies = extractCookies(cbRes);
    const sessionCookie = cbCookies.byName.sumi_wiki_session;
    assert.ok(sessionCookie);
    const sessionSetCookieStr = cbCookies.rawList.find((c) => c.startsWith('sumi_wiki_session='));
    assert.ok(sessionSetCookieStr.includes('HttpOnly'));
    assert.ok(sessionSetCookieStr.includes('Secure'));
    assert.ok(sessionSetCookieStr.includes('SameSite=Lax'));
    assert.ok(sessionSetCookieStr.includes('Domain=.thodong.com'));
    assert.ok(sessionSetCookieStr.includes('Max-Age=604800'));

    // 2e. Session endpoint verifies cookie & returns Discord user
    const sessAuthRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/auth/discord/session', {
        headers: {
          Origin: 'https://wiki.thodong.com',
          Cookie: `sumi_wiki_session=${sessionCookie}`,
        },
      }),
      env,
    );
    assert.equal(sessAuthRes.status, 200);
    const sessJson = await sessAuthRes.json();
    assert.equal(sessJson.ok, true);
    assert.equal(sessJson.configured, true);
    assert.equal(sessJson.authenticated, true);
    assert.deepEqual(sessJson.user, {
      id: '757091869183311872',
      username: 'fuyumi_fox',
      global_name: 'Tiểu Thư Fuyumi 🌸',
      avatar: 'av_hash_999',
    });

    // 2f. /api/wiki/me strict Read-Only Edge Gate
    const postReject = await handleRouterRequest(
      new Request('https://api.thodong.com/api/wiki/me', {
        method: 'POST',
        headers: {
          Origin: 'https://wiki.thodong.com',
          Cookie: `sumi_wiki_session=${sessionCookie}`,
        },
        body: '{}',
      }),
      env,
    );
    assert.equal(postReject.status, 405);
    assert.equal((await postReject.json()).error, 'METHOD_NOT_ALLOWED_READ_ONLY');
    assert.equal(postReject.headers.get('Access-Control-Allow-Origin'), 'https://wiki.thodong.com');

    // Missing/tampered cookie rejected 401 even with spoofed headers
    const unauthMe = await handleRouterRequest(
      new Request('https://api.thodong.com/api/wiki/me', {
        headers: {
          Origin: 'https://wiki.thodong.com',
          'x-sumi-wiki-user-id': '999999999999999999',
          'x-sumi-wiki-auth-sig': 'deadbeef',
        },
      }),
      env,
    );
    assert.equal(unauthMe.status, 401);
    const unauthJson = await unauthMe.json();
    assert.equal(unauthJson.error, 'UNAUTHENTICATED');
    assert.equal(unauthJson.configured, true);
    assert.equal(unauthMe.headers.get('Access-Control-Allow-Origin'), 'https://wiki.thodong.com');

    // Valid cookie strips spoofed x-sumi-wiki-* headers & forwards verified HMAC headers
    let capturedUpstreamHeaders = null;
    globalThis.fetch = async (url, init = {}) => {
      capturedUpstreamHeaders = new Headers(init.headers);
      return new Response(JSON.stringify({ ok: true, from: String(url) }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    try {
      const meRes = await handleRouterRequest(
        new Request('https://api.thodong.com/api/wiki/me', {
          headers: {
            Origin: 'https://wiki.thodong.com',
            Cookie: `sumi_wiki_session=${sessionCookie}`,
            'x-sumi-wiki-user-id': '111111111111111111',
            'x-sumi-wiki-evil': 'spoofed',
          },
        }),
        env,
      );
      assert.equal(meRes.status, 200);
      assert.equal(meRes.headers.get('Access-Control-Allow-Origin'), 'https://wiki.thodong.com');
      assert.equal(meRes.headers.get('Access-Control-Allow-Credentials'), 'true');
      assert.equal(meRes.headers.get('Cache-Control'), 'no-store');
      assert.equal(capturedUpstreamHeaders.get('x-sumi-wiki-evil'), null);
      assert.equal(capturedUpstreamHeaders.get('x-sumi-wiki-user-id'), '757091869183311872');

      const verified = verifyWikiEdgeAuthHeaders(capturedUpstreamHeaders, SECRET);
      assert.equal(verified.ok, true);
      assert.equal(verified.userId, '757091869183311872');
      assert.equal(verified.username, 'fuyumi_fox');
      assert.equal(verified.globalName, 'Tiểu Thư Fuyumi 🌸');
      assert.equal(verified.avatar, 'av_hash_999');

      // GET /api/quanli/live-meta gets CORS headers at edge
      const metaRes = await handleRouterRequest(
        new Request('https://api.thodong.com/api/quanli/live-meta', {
          headers: { Origin: 'https://wiki.thodong.com' },
        }),
        env,
      );
      assert.equal(metaRes.status, 200);
      assert.equal(metaRes.headers.get('Access-Control-Allow-Origin'), 'https://wiki.thodong.com');
      assert.equal(metaRes.headers.get('Access-Control-Allow-Credentials'), 'true');
    } finally {
      globalThis.fetch = origFetch;
      __resetRoutingModeCacheForTest();
    }

    // 2g. Logout clears cookie on POST and GET
    const logoutPost = await handleRouterRequest(
      new Request('https://api.thodong.com/api/auth/discord/logout', {
        method: 'POST',
        headers: { Origin: 'https://wiki.thodong.com' },
      }),
      env,
    );
    assert.equal(logoutPost.status, 200);
    assert.equal((await logoutPost.json()).ok, true);
    assert.equal(logoutPost.headers.get('Access-Control-Allow-Origin'), 'https://wiki.thodong.com');
    assert.ok((logoutPost.headers.get('Set-Cookie') || '').includes('Max-Age=0'));

    const logoutGet = await handleRouterRequest(
      new Request('https://api.thodong.com/api/auth/discord/logout'),
      env,
    );
    assert.equal(logoutGet.status, 302);
    assert.equal(logoutGet.headers.get('Location'), 'https://wiki.thodong.com/me/');
    assert.ok((logoutGet.headers.get('Set-Cookie') || '').includes('Max-Age=0'));
  });

  it('3. wikiMeService.getQuanliLiveMeta() syncs season, weekKey, trend, and future Monday countdown', () => {
    const sampleNow = new Date('2026-12-09T10:30:00.000Z');
    const meta = getQuanliLiveMeta(sampleNow);
    const expectedSeason = getCurrentQuanliSeason(sampleNow);
    const expectedTrend = getWeeklyHotTrend(sampleNow);

    assert.equal(meta.ok, true);
    assert.equal(meta.week_key, getQuanliWeekKey(sampleNow));
    assert.equal(meta.season.season_id, expectedSeason.season_id);
    assert.equal(meta.weekly_hot_trend.id, expectedTrend.id);
    assert.ok(meta.next_monday_ms > sampleNow.getTime());
    assert.equal(meta.countdown_ms, meta.next_monday_ms - sampleNow.getTime());
    assert.ok(meta.countdown_ms > 0 && meta.countdown_ms <= 7 * 86400_000);
  });

  it('4. verifyWikiEdgeAuthHeaders validates HMAC, rejects expired ts, wrong secret, and invalid userId', () => {
    const nowMs = 1_796_000_000_000;
    const userId = '757091869183311872';
    const tsStr = String(nowMs - 30_000);
    const sig = crypto.createHmac('sha256', SECRET).update(`${userId}:${tsStr}`).digest('hex');

    const valid = verifyWikiEdgeAuthHeaders({
      'x-sumi-wiki-user-id': userId,
      'x-sumi-wiki-username': 'fuyumi',
      'x-sumi-wiki-global-name': encodeURIComponent('Tiểu Thư Hồ Ly'),
      'x-sumi-wiki-avatar': 'abc123',
      'x-sumi-wiki-auth-ts': tsStr,
      'x-sumi-wiki-auth-sig': sig,
    }, SECRET, nowMs);
    assert.equal(valid.ok, true);
    assert.equal(valid.globalName, 'Tiểu Thư Hồ Ly');

    const expired = verifyWikiEdgeAuthHeaders({
      'x-sumi-wiki-user-id': userId,
      'x-sumi-wiki-auth-ts': String(nowMs - 150_000),
      'x-sumi-wiki-auth-sig': crypto.createHmac('sha256', SECRET).update(`${userId}:${nowMs - 150_000}`).digest('hex'),
    }, SECRET, nowMs);
    assert.equal(expired.ok, false);

    const wrongSecret = verifyWikiEdgeAuthHeaders({
      'x-sumi-wiki-user-id': userId,
      'x-sumi-wiki-auth-ts': tsStr,
      'x-sumi-wiki-auth-sig': sig,
    }, 'wrong-secret', nowMs);
    assert.equal(wrongSecret.ok, false);

    const badUserId = verifyWikiEdgeAuthHeaders({
      'x-sumi-wiki-user-id': 'not-a-snowflake',
      'x-sumi-wiki-auth-ts': tsStr,
      'x-sumi-wiki-auth-sig': crypto.createHmac('sha256', SECRET).update(`not-a-snowflake:${tsStr}`).digest('hex'),
    }, SECRET, nowMs);
    assert.equal(badUserId.ok, false);
  });

  it('5. getWikiMeSnapshot is 100% read-only (spy throws on any write) and computes farm/alchemy/explorer/quanli/alerts/codex/tower_advisor', async () => {
    const uid = '757091869183311872';
    const now = new Date('2026-12-09T12:00:00.000Z');
    const nowMs = now.getTime();

    const spySb = makeReadOnlySpySupabase({
      users: [{
        user_id: uid,
        username: 'Fuyumi',
        level: 100,
        exp: 999999,
        linh_thach: 250000,
        farm_essence: 1200,
        red_gold_crystals: 15,
        farm_auto_until: new Date(nowMs + 3600_000).toISOString(),
        active_loadout_slot: 1,
        avatar_frame: 'jade_lotus',
      }],
      user_quests: [{
        user_id: uid,
        tower_floor: 500,
      }],
      user_pets: [
        {
          pet_id: 101,
          user_id: uid,
          pet_type: 'cuu_vi_hong_ho',
          pet_name: 'Cửu Vĩ Hồng Hồ',
          element: 'Hỗn Độn',
          rarity_key: 'supreme',
          level: 100,
          star: 10,
          power_score: 6000000,
          is_active: true,
          is_evolved: true,
          is_hon_nguyen: true,
          discontent: 75,
          wallet_lt: 12000,
          grace_free_lt: 4000,
          last_deposit_at: new Date(nowMs - 2 * 60000).toISOString(),
          affection_points: 18000,
          affection_tier: 10,
          status: 'ready',
        },
        {
          pet_id: 102,
          user_id: uid,
          pet_type: 'hoa_thach_nham_nham',
          pet_name: 'Hóa Thạch Nham Nham Thú',
          element: 'Thổ',
          rarity_key: 'common',
          level: 40,
          star: 5,
          power_score: 25000,
          is_active: false,
          is_evolved: false,
          is_hon_nguyen: false,
          discontent: 0,
          wallet_lt: 0,
          status: 'ready',
        },
      ],
      user_pet_items: [
        { id: 1, user_id: uid, item_id: 'weapon_mythic_1', is_evolved: true, enchant_grade: 'S', level: 10, equipped_to_pet: 'cuu_vi_hong_ho', slot: 'weapon' },
        { id: 2, user_id: uid, item_id: 'gem_mythic_1', is_evolved: false, enchant_grade: 'A', level: 8, equipped_to_pet: 'cuu_vi_hong_ho', slot: 'gem' },
        { id: 3, user_id: uid, item_id: 'soul_mythic_1', is_evolved: false, enchant_grade: 'B', level: 5, equipped_to_pet: 'cuu_vi_hong_ho', slot: 'soul' },
        { id: 4, user_id: uid, item_id: 'weapon_mythic_1', is_evolved: false, enchant_grade: 'C', level: 3, equipped_to_pet: null, slot: 'weapon' },
      ],
      user_domains: [
        { id: 1, user_id: uid, entity_kind: 'domain', entity_id: 'domain_mythic_1', is_equipped: true },
        { id: 2, user_id: uid, entity_kind: 'sense', entity_id: 'sense_mythic_1', is_equipped: true },
        { id: 3, user_id: uid, entity_kind: 'realm', entity_id: 'realm_mythic_1', is_equipped: true },
      ],
      user_roles: [
        { id: 1, user_id: uid, role_id: '1573185998857183253', is_permanent: true },
      ],
      user_inventory: [
        { user_id: uid, item_id: 'hon_nguyen_dao_tinh', quantity: 2 },
      ],
      user_loadouts: [
        { user_id: uid, slot_index: 1, pet_id: 101, weapon_id: 'weapon_mythic_1', gem_id: 'gem_mythic_1', soul_id: 'soul_mythic_1' },
      ],
      user_farm_plots: [
        // Ready plot (planted 10h ago, growth_hours=6)
        {
          user_id: uid,
          slot_index: 1,
          plot_type: 'linh_dien',
          seed_id: 'seed_linh_thao',
          status: 'growing',
          planted_at: new Date(nowMs - 10 * 3600000).toISOString(),
          last_cared_at: new Date(nowMs - 1 * 3600000).toISOString(),
          care_count: 1,
        },
        // Needs care plot (seed_tien_thao care_interval=4h, last cared 4.5h ago)
        {
          user_id: uid,
          slot_index: 2,
          plot_type: 'linh_dien',
          seed_id: 'seed_tien_thao',
          status: 'growing',
          planted_at: new Date(nowMs - 5 * 3600000).toISOString(),
          last_cared_at: new Date(nowMs - 4.5 * 3600000).toISOString(),
          care_count: 0,
        },
        // Wilted plot
        {
          user_id: uid,
          slot_index: 3,
          plot_type: 'linh_cac',
          seed_id: 'egg_linh_thu',
          status: 'wilted',
          planted_at: new Date(nowMs - 12 * 3600000).toISOString(),
          last_cared_at: new Date(nowMs - 10 * 3600000).toISOString(),
          care_count: 0,
        },
      ],
      explorer_expeditions: [
        {
          id: 901,
          user_id: uid,
          map_id: 'map_1',
          pet_id: 102,
          pet_type: 'hoa_thach_nham_nham',
          duration_hours: 2,
          status: 'active',
          started_at: new Date(nowMs - 3 * 3600000).toISOString(),
          ends_at: new Date(nowMs - 1 * 3600000).toISOString(),
        },
      ],
      user_alchemy_profiles: [{
        user_id: uid,
        furnace_level: 5,
        slot2_unlocked: true,
        total_batches_completed: 40,
        daily_date: '2026-12-09',
        batches_today: 2,
      }],
      user_alchemy_furnaces: [
        {
          user_id: uid,
          slot_index: 1,
          status: 'brewing',
          recipe_id: 'recipe_tinh_hoa_1',
          started_at: new Date(nowMs - 2 * 3600000).toISOString(),
          ready_at: new Date(nowMs - 10 * 60000).toISOString(),
          burn_at: new Date(nowMs + 5 * 60000).toISOString(),
          protected_this_cycle: false,
        },
      ],
      user_quanli_profiles: [{
        user_id: uid,
        locked_pet_wallet_lt: 5000,
        vacation_mode: false,
        merchant_score: 4200,
        guestbook_json: { cuu_vi_hong_ho: { visits: 2, tip_lt: 900, seen_hon_nguyen: true } },
      }],
      user_shops: [{
        shop_id: 55,
        user_id: uid,
        slot_index: 1,
        shop_type: 'milk_tea',
        eff_level: 5,
        rep_level: 5,
        cap_level: 1, // cap_hours = 8 * 1.5 (Hon Nguyen) = 12h
        pending_lt: 100,
        condition_pct: 55,
        last_settled_at: new Date(nowMs - 11.5 * 3600000).toISOString(), // 11.5h >= 90% of 12h & decays condition <= 50
        supply_tier: 2,
        supply_expires_at: new Date(nowMs - 3600000).toISOString(), // expired
        recent_visits: [{ pet_name: 'Hồng Hồ', tip_lt: 120 }],
      }],
      user_shop_staff: [{
        shop_id: 55,
        slot_pos: 1,
        pet_id: 102,
      }],
      user_frames: [
        { user_id: uid, frame_id: 'jade_lotus' },
      ],
    });

    const snap = await getWikiMeSnapshot(
      uid,
      { username: 'fuyumi_fox', globalName: 'Tiểu Thư Fuyumi', avatar: 'av1' },
      { supabase: spySb, now },
    );

    assert.equal(snap.ok, true);
    assert.equal(snap.profile.user_id, uid);
    assert.equal(snap.profile.level, 100);
    assert.equal(snap.farm.summary.ready, 1);
    assert.equal(snap.farm.summary.needs_care, 1);
    assert.equal(snap.farm.summary.wilted, 1);

    assert.equal(snap.alchemy.furnaces.length, 1);
    assert.equal(snap.alchemy.furnaces[0].computed_status, 'ready');
    assert.equal(snap.alchemy.furnaces[0].nearing_explode, true);
    assert.equal(snap.alchemy.furnaces[0].protected_this_cycle, false);

    assert.equal(snap.explorer.active_expeditions.length, 1);
    assert.equal(snap.explorer.active_expeditions[0].progress_pct, 100);
    assert.equal(snap.explorer.active_expeditions[0].completed, true);

    assert.equal(snap.quanli.shops.length, 1);
    const shop = snap.quanli.shops[0];
    assert.ok(shop.projected_stored_lt > 100);
    assert.ok(shop.condition_pct <= 50);
    assert.equal(shop.cap_hours, 12);
    assert.equal(shop.elapsed_hours, 11.5);
    assert.equal(shop.supply_tier, 2);
    assert.equal(shop.staff.length, 1);
    assert.equal(snap.quanli.pet_wallet_lt, 12000);
    assert.equal(snap.quanli.grace_free_lt, 4000);
    assert.ok(snap.quanli.grace_expires_at);
    assert.equal(snap.quanli.vacation_mode, false);
    assert.equal(snap.quanli.merchant_score, 4200);
    assert.equal(snap.profile.tower_floor, 500);
    assert.ok(snap.profile.power_score >= 6000000);
    assert.equal(snap.farm.auto_farm_active, true);
    assert.ok(snap.farm.farm_auto_until);

    // Alerts cover Farm, Alchemy, Explorer, Quanli (condition <= 50, expired supply, >= 90% cap), Pet discontent >= 70
    const systems = new Set(snap.alerts.map((a) => a.system));
    assert.ok(systems.has('farm'));
    assert.ok(systems.has('alchemy'));
    assert.ok(systems.has('explorer'));
    assert.ok(systems.has('quanli'));
    assert.ok(systems.has('pet'));

    // Codex totals match catalog totals cleanly
    assert.equal(snap.codex.owned.pets.cuu_vi_hong_ho.owned, true);
    assert.equal(snap.codex.owned.pets.cuu_vi_hong_ho.is_hon_nguyen, true);
    assert.equal(snap.codex.owned.equipment.weapon_mythic_1.best_grade, 'S');
    assert.equal(snap.codex.owned.equipment.weapon_mythic_1.is_evolved, true);
    assert.equal(snap.codex.owned.equipment.weapon_mythic_1.quantity, 2);
    assert.equal(snap.codex.owned.equipment.weapon_mythic_1.max_level, undefined);
    assert.equal(snap.codex.owned.domains.domain_mythic_1.owned, true);
    assert.equal(snap.codex.owned.domains.sense_mythic_1.owned, true);
    assert.equal(snap.codex.owned.domains.realm_mythic_1.owned, true);
    assert.deepEqual(snap.codex.owned.frames, ['default', 'jade_lotus']);
    assert.deepEqual(snap.codex.owned.roles, ['1573185998857183253']);

    assert.equal(snap.codex.index_stats.pets.total, PET_CATALOG.length);
    assert.equal(snap.codex.index_stats.pets.owned, 2);
    assert.equal(snap.codex.index_stats.equipment.total, EQUIPMENT_CATALOG.length);
    assert.equal(snap.codex.index_stats.equipment.owned, 3);
    assert.equal(
      snap.codex.index_stats.domains.total,
      DOMAIN_CATALOG.length + DIVINE_SENSE_CATALOG.length + DIVINE_REALM_CATALOG.length,
    );
    assert.equal(snap.codex.index_stats.domains.owned, 3);
    assert.equal(snap.codex.index_stats.frames.total, AVATAR_FRAMES.length);
    assert.equal(snap.codex.index_stats.roles.total, GACHA_ROLE_CATALOG.length);

    // Tower F501-F1000 Advisor has 6 archetypes with matched owned assets
    assert.equal(snap.tower_advisor.archetypes.length, 6);
    for (const arch of snap.tower_advisor.archetypes) {
      assert.ok(arch.name);
      assert.ok(Array.isArray(arch.counter_elements) && arch.counter_elements.length > 0);
      assert.ok(arch.recommended.pet);
      assert.ok(arch.recommended.weapon || arch.recommended.gem || arch.recommended.soul);
    }
  });
});

describe('Wave 2 Task 1 — Express backend /api/quanli/live-meta & /api/wiki/me routes', () => {
  let testServer;
  const origRouterSecret = process.env.ROUTER_ADMIN_SECRET;
  const origApiKey = process.env.BACKEND_API_KEY;

  before(async () => {
    process.env.ROUTER_ADMIN_SECRET = 'express-test-router-secret';
    process.env.BACKEND_API_KEY = 'express-test-api-key';
    testServer = await createTestServer();
  });

  after(async () => {
    process.env.ROUTER_ADMIN_SECRET = origRouterSecret;
    process.env.BACKEND_API_KEY = origApiKey;
    if (testServer) await testServer.close();
  });

  it('GET /api/quanli/live-meta returns 200 public meta & /api/wiki/me rejects spoofed headers (401) and POST (405)', async () => {
    const metaRes = await testServer.fetch('/api/quanli/live-meta');
    assert.equal(metaRes.status, 200);
    assert.equal(metaRes.headers.get('cache-control'), 'public, max-age=30');
    const metaJson = await metaRes.json();
    assert.equal(metaJson.ok, true);
    assert.ok(metaJson.season?.season_id);
    assert.ok(metaJson.countdown_ms > 0);

    const postMe = await testServer.fetch('/api/wiki/me', { method: 'POST', body: '{}' });
    assert.equal(postMe.status, 405);

    const spoofMe = await testServer.fetch('/api/wiki/me', {
      headers: {
        'x-sumi-wiki-user-id': '757091869183311872',
        'x-sumi-wiki-auth-ts': String(Date.now()),
        'x-sumi-wiki-auth-sig': '0'.repeat(64),
      },
    });
    assert.equal(spoofMe.status, 401);

    // Valid HMAC-signed edge headers succeed (200) with Cache-Control: no-store
    const tsStr = String(Date.now());
    const validSig = crypto
      .createHmac('sha256', process.env.ROUTER_ADMIN_SECRET)
      .update(`757091869183311872:${tsStr}`)
      .digest('hex');
    const authedMe = await testServer.fetch('/api/wiki/me', {
      headers: {
        'x-sumi-wiki-user-id': '757091869183311872',
        'x-sumi-wiki-username': 'fuyumi',
        'x-sumi-wiki-global-name': encodeURIComponent('Tiểu Thư Fuyumi'),
        'x-sumi-wiki-auth-ts': tsStr,
        'x-sumi-wiki-auth-sig': validSig,
      },
    });
    assert.equal(authedMe.status, 200);
    assert.equal(authedMe.headers.get('cache-control'), 'no-store');
    const authedJson = await authedMe.json();
    assert.equal(authedJson.ok, true);
    assert.equal(authedJson.read_only, true);
    assert.equal(authedJson.discord.global_name, 'Tiểu Thư Fuyumi');

    // Valid x-api-key + user_id fallback works for internal smoke tests
    const apiKeyMe = await testServer.fetch('/api/wiki/me?user_id=757091869183311872', {
      headers: { 'x-api-key': process.env.BACKEND_API_KEY },
    });
    assert.equal(apiKeyMe.status, 200);
    assert.equal((await apiKeyMe.json()).profile.user_id, '757091869183311872');

    // W2-I2: valid x-api-key + missing/bad user_id -> 400 INVALID_USER_ID; wrong x-api-key -> 401 INVALID_API_KEY
    const missingUidRes = await testServer.fetch('/api/wiki/me', {
      headers: { 'x-api-key': process.env.BACKEND_API_KEY },
    });
    assert.equal(missingUidRes.status, 400);
    assert.equal((await missingUidRes.json()).error, 'INVALID_USER_ID');

    const badUidRes = await testServer.fetch('/api/wiki/me?user_id=not_a_snowflake', {
      headers: { 'x-api-key': process.env.BACKEND_API_KEY },
    });
    assert.equal(badUidRes.status, 400);
    assert.equal((await badUidRes.json()).error, 'INVALID_USER_ID');

    const badKeyRes = await testServer.fetch('/api/wiki/me?user_id=757091869183311872', {
      headers: { 'x-api-key': 'wrong-api-key' },
    });
    assert.equal(badKeyRes.status, 401);
    assert.equal((await badKeyRes.json()).error, 'INVALID_API_KEY');

    // W2-C1 & W2-C2: Express never emits ACAO: * on /api/wiki/me* or /api/quanli/live-meta, merges Vary: Origin, and returns JSON 404 on unknown subpath
    const directMeEvil = await testServer.fetch('/api/wiki/me', {
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(directMeEvil.status, 401);
    assert.equal(directMeEvil.headers.get('access-control-allow-origin'), null);
    assert.ok((directMeEvil.headers.get('vary') || '').toLowerCase().includes('origin'));

    const directMetaEvil = await testServer.fetch('/api/quanli/live-meta', {
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(directMetaEvil.status, 200);
    assert.equal(directMetaEvil.headers.get('access-control-allow-origin'), null);
    assert.ok((directMetaEvil.headers.get('vary') || '').toLowerCase().includes('origin'));

    const directMetaNoOrigin = await testServer.fetch('/api/quanli/live-meta');
    assert.equal(directMetaNoOrigin.headers.get('access-control-allow-origin'), null);
    assert.ok((directMetaNoOrigin.headers.get('vary') || '').toLowerCase().includes('origin'));

    const directMeAllowed = await testServer.fetch('/api/wiki/ME/', {
      headers: {
        Origin: 'https://wiki.thodong.com',
        'x-sumi-wiki-user-id': '757091869183311872',
        'x-sumi-wiki-auth-ts': tsStr,
        'x-sumi-wiki-auth-sig': validSig,
      },
    });
    assert.equal(directMeAllowed.status, 200);
    assert.equal(directMeAllowed.headers.get('access-control-allow-origin'), 'https://wiki.thodong.com');
    assert.equal(directMeAllowed.headers.get('access-control-allow-credentials'), 'true');

    const unknownSubpath = await testServer.fetch('/api/wiki/me/nonexistent');
    assert.equal(unknownSubpath.status, 404);
    assert.equal(unknownSubpath.headers.get('cache-control'), 'no-store');
    assert.equal((await unknownSubpath.json()).error, 'NOT_FOUND');
  });
});

describe('Wave 2 Track 1 Audit Fixes — Edge Security, CORS, Read-Only Service & Sync Parity', () => {
  const SECRET = 'wave2-audit-secret-xyz-123';

  it('6. W2-C1 & W2-C2: Edge normalizes paths, blocks case-bypass, strips x-sumi-wiki-* everywhere + cookie/x-api-key on /me, and strips upstream ACAO: * with Vary: Origin', async () => {
    const origFetch = globalThis.fetch;
    __resetRoutingModeCacheForTest();
    const control = createInMemoryControlState();
    await control.setRoutingMode('LEGACY');

    // normalizeRouterPathname handles % encoding, //, trailing slashes, and malformed %
    assert.equal(normalizeRouterPathname('/api/wiki/ME/').lower, '/api/wiki/me');
    assert.equal(normalizeRouterPathname('/api/wiki//%4de').lower, '/api/wiki/me');
    assert.equal(normalizeRouterPathname('/api/wiki/%ZZ').error, 400);

    const env = {
      CONTROL_STATE: control,
      ROUTER_ADMIN_SECRET: `  ${SECRET}  `,
      DISCORD_CLIENT_ID: ' 123456789012345678 ',
      DISCORD_CLIENT_SECRET: ' disc-secret ',
      __OAUTH_FETCH: async (u) => {
        if (String(u).includes('/token')) {
          return new Response(JSON.stringify({ access_token: 'tok' }), { status: 200 });
        }
        return new Response(JSON.stringify({ id: '757091869183311872', username: 'u\uD800', global_name: 'Fuyumi\uDFFF', avatar: 'bad\r\navatar!' }), { status: 200 });
      },
    };

    // Malformed % in path returns 400
    const badPctRes = await handleRouterRequest(new Request('https://api.thodong.com/api/wiki/%ZZ'), env);
    assert.equal(badPctRes.status, 400);

    // Case-insensitive /api/wiki/ME without session MUST be rejected 401 at edge (never bypass to origin)
    let hitUpstream = false;
    globalThis.fetch = async () => {
      hitUpstream = true;
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };
    try {
      const caseBypassMe = await handleRouterRequest(
        new Request('https://api.thodong.com/api/wiki/ME', {
          headers: { Origin: 'https://evil.example', 'x-sumi-wiki-user-id': '757091869183311872' },
        }),
        env,
      );
      assert.equal(caseBypassMe.status, 401);
      assert.equal(hitUpstream, false);
      assert.equal(caseBypassMe.headers.get('access-control-allow-origin'), null);
      assert.ok((caseBypassMe.headers.get('vary') || '').includes('Origin'));

      // Encoded /api/wiki/%6de/subpath also caught by edge gate
      const encMe = await handleRouterRequest(
        new Request('https://api.thodong.com/api/wiki/%6de/sub'),
        env,
      );
      assert.equal(encMe.status, 401);
      assert.equal(hitUpstream, false);

      // Whitespace ROUTER_ADMIN_SECRET fails closed (configured: false)
      const wsSecretEnv = {
        CONTROL_STATE: control,
        ROUTER_ADMIN_SECRET: '   ',
        DISCORD_CLIENT_ID: '123456789012345678',
        DISCORD_CLIENT_SECRET: 'disc-secret',
      };
      const wsSess = await handleRouterRequest(
        new Request('https://api.thodong.com/api/auth/discord/session', { headers: { Origin: 'https://wiki.thodong.com' } }),
        wsSecretEnv,
      );
      assert.equal(wsSess.status, 200);
      assert.equal((await wsSess.json()).configured, false);

      // Bare /api/auth/discord caught & unsupported method on /session returns 405
      const bareAuth = await handleRouterRequest(
        new Request('https://api.thodong.com/api/auth/discord', { headers: { Origin: 'https://wiki.thodong.com' } }),
        env,
      );
      assert.equal(bareAuth.status, 404);
      assert.equal(bareAuth.headers.get('access-control-allow-origin'), 'https://wiki.thodong.com');

      const postSess = await handleRouterRequest(
        new Request('https://api.thodong.com/api/auth/discord/session', { method: 'POST', headers: { Origin: 'https://wiki.thodong.com' } }),
        env,
      );
      assert.equal(postSess.status, 405);

      // Origin allowlist checks (https://localhost allowed, bad ports rejected)
      assert.equal(isAllowedWikiCorsOrigin('https://localhost'), true);
      assert.equal(isAllowedWikiCorsOrigin('https://localhost:3000'), true);
      assert.equal(isAllowedWikiCorsOrigin('http://localhost:0'), false);
      assert.equal(isAllowedWikiCorsOrigin('http://127.0.0.1:65536'), false);

      // Login -> callback with lone surrogates + bad avatar + full WIKI_ORIGIN return_to
      const loginRes = await handleRouterRequest(
        new Request('https://api.thodong.com/api/auth/discord/login?return_to=https%3A%2F%2Fwiki.thodong.com%2Fquanli%2F%23roi'),
        env,
      );
      assert.equal(loginRes.status, 302);
      const state = new URL(loginRes.headers.get('Location')).searchParams.get('state');
      const cbRes = await handleRouterRequest(
        new Request(`https://api.thodong.com/api/auth/discord/callback?code=c1&state=${encodeURIComponent(state)}`, {
          headers: { Cookie: `sumi_oauth_state=${state}` },
        }),
        env,
      );
      assert.equal(cbRes.status, 302);
      assert.equal(cbRes.headers.get('Location'), 'https://wiki.thodong.com/quanli/#roi');
      const sessionCookie = extractCookies(cbRes).byName.sumi_wiki_session;

      // Cross-token substitution: oauth_state cookie MUST NOT authenticate /session or /api/wiki/me
      const stateAsSession = await handleRouterRequest(
        new Request('https://api.thodong.com/api/wiki/me', {
          headers: { Cookie: `sumi_wiki_session=${state}` },
        }),
        env,
      );
      assert.equal(stateAsSession.status, 401);

      // Non-access_denied Discord error maps to oauth_error
      const oauthErrRes = await handleRouterRequest(
        new Request('https://api.thodong.com/api/auth/discord/callback?error=server_error'),
        env,
      );
      assert.equal(oauthErrRes.headers.get('Location'), 'https://wiki.thodong.com/me/?auth_error=oauth_error');

      // Proxying ANY route strips incoming x-sumi-wiki-* headers; /api/wiki/me ALSO strips cookie & x-api-key and strips upstream ACAO: *
      let seenReqHeaders = null;
      globalThis.fetch = async (_u, init) => {
        seenReqHeaders = new Headers(init.headers);
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*',
            Vary: 'Accept-Encoding',
          },
        });
      };

      await handleRouterRequest(
        new Request('https://api.thodong.com/api/profile/757091869183311872', {
          headers: { 'X-Sumi-Wiki-User-Id': '999999999999999999', 'x-sumi-wiki-auth-sig': 'abcd' },
        }),
        env,
      );
      assert.equal(seenReqHeaders.get('x-sumi-wiki-user-id'), null);
      assert.equal(seenReqHeaders.get('x-sumi-wiki-auth-sig'), null);

      const meUntrusted = await handleRouterRequest(
        new Request('https://api.thodong.com/api/wiki/ME', {
          headers: {
            Origin: 'https://evil.example',
            Cookie: `sumi_wiki_session=${sessionCookie}`,
            'X-Api-Key': 'secret-leak-attempt',
            'X-Sumi-Wiki-Evil': '1',
          },
        }),
        env,
      );
      assert.equal(meUntrusted.status, 200);
      assert.equal(seenReqHeaders.get('cookie'), null);
      assert.equal(seenReqHeaders.get('x-api-key'), null);
      assert.equal(seenReqHeaders.get('x-sumi-wiki-evil'), null);
      assert.equal(seenReqHeaders.get('x-sumi-wiki-avatar'), '');
      assert.equal(meUntrusted.headers.get('access-control-allow-origin'), null);
      assert.equal(meUntrusted.headers.get('vary'), 'Accept-Encoding, Origin');

      // Preflight 204 includes Access-Control-Max-Age: 600 and read-only GET, OPTIONS on /api/wiki/me
      const preMe = await handleRouterRequest(
        new Request('https://api.thodong.com/api/wiki/me', {
          method: 'OPTIONS',
          headers: { Origin: 'https://wiki.thodong.com' },
        }),
        env,
      );
      assert.equal(preMe.status, 204);
      assert.equal(preMe.headers.get('access-control-allow-methods'), 'GET, OPTIONS');
      assert.equal(preMe.headers.get('access-control-max-age'), '600');

      // Worker catch error response attaches CORS + Cache-Control: no-store on wiki/auth paths
      const catchErrRes = buildInternalRouterErrorResponse(
        new Request('https://api.thodong.com/api/wiki/me', { headers: { Origin: 'https://wiki.thodong.com' } }),
        new Error('boom'),
      );
      assert.equal(catchErrRes.status, 500);
      assert.equal(catchErrRes.headers.get('access-control-allow-origin'), 'https://wiki.thodong.com');
      assert.equal(catchErrRes.headers.get('cache-control'), 'no-store');
    } finally {
      globalThis.fetch = origFetch;
      __resetRoutingModeCacheForTest();
    }
  });

  it('7. W2-C6 & W2-I1: sanitizeRelativeReturnTo rejects %00 / control chars / open redirects & supports full WIKI_ORIGIN URLs', () => {
    assert.equal(sanitizeRelativeReturnTo('/me/?tab=quanli'), '/me/?tab=quanli');
    assert.equal(sanitizeRelativeReturnTo('https://wiki.thodong.com/guides/#tienhoa'), '/guides/#tienhoa');
    assert.equal(sanitizeRelativeReturnTo('https://wiki.thodong.com'), '/');
    assert.equal(sanitizeRelativeReturnTo('/me/%00'), '/me/');
    assert.equal(sanitizeRelativeReturnTo('/me/\u0000evil'), '/me/');
    assert.equal(sanitizeRelativeReturnTo('/me/\r\nSet-Cookie: a=b'), '/me/');
    assert.equal(sanitizeRelativeReturnTo('/\\evil.com'), '/me/');
    assert.equal(sanitizeRelativeReturnTo('//evil.com/phish'), '/me/');
    assert.equal(sanitizeRelativeReturnTo('https://wiki.thodong.com.evil.com/me/'), '/me/');
    assert.equal(sanitizeRelativeReturnTo('/' + 'a'.repeat(520)), '/me/');
  });

  it('8. W2-C3, W2-C4, W2-C5, W2-I2: wikiMeService fixes farm_auto_until, user_quests.tower_floor, season_override auto, grace_free_lt expiry, vacation_mode, discontent, advisor, codex, alchemy, explorer, quanli & DB errors', async () => {
    const uid = '757091869183311872';
    const now = new Date('2026-12-09T12:00:00.000Z');
    const nowMs = now.getTime();

    // W2-C5: getQuanliLiveMeta normalizes season_override 'auto' -> null, exposes weekly_trend alias, guards invalid date
    const liveMeta = getQuanliLiveMeta('not-a-valid-date');
    assert.equal(liveMeta.ok, true);
    assert.equal(liveMeta.season_override, null);
    assert.equal(liveMeta.weekly_trend.id, liveMeta.weekly_hot_trend.id);
    for (const tr of V20_WEEKLY_HOT_TRENDS) {
      assert.ok(tr.desc.includes('+18% Doanh Thu, +10% Khách & +3% tỷ lệ VIP'));
    }

    // v20ShopCatalog PET_BY_TYPE fallback works when DB pet lacks is_unique/is_kemonomimi/rarity_key
    assert.equal(resolvePetBudgetTierKey({ pet_type: 'bach_de_kiem_ho_quan' }), 'unique_supreme');
    assert.equal(getActivePetShopIncomeMult({ pet_type: 'bach_de_kiem_ho_quan' }), 2.0);

    // Core DB error returns 503 degraded cleanly
    const errSpy = makeReadOnlySpySupabase({}, { errors: { users: { message: 'db offline' } } });
    const errSnap = await getWikiMeSnapshot(uid, {}, { supabase: errSpy, now });
    assert.equal(errSnap.ok, false);
    assert.equal(errSnap.status, 503);
    assert.equal(errSnap.degraded, true);

    // Vacation mode, expired grace_free_lt, Lv.10 newbie shield, Lv.45 slot2_unlocked, midnight alchemy reset, buildTowerAdvisor Lv.1 vs Lv.100 HN
    const vacSpy = makeReadOnlySpySupabase({
      users: [{
        user_id: uid,
        username: 'TanThu',
        level: 45,
        farm_auto_until: new Date(nowMs + 7200_000).toISOString(),
        avatar_frame: 'frost_crystal',
      }],
      user_quests: [{ user_id: uid, tower_floor: 777 }],
      user_pets: [
        {
          pet_id: 201,
          user_id: uid,
          pet_type: 'cuu_vi_hong_ho',
          pet_name: 'Cửu Vĩ Hồng Hồ',
          element: 'Hỗn Độn',
          level: 100,
          star: 10,
          power_score: 50000,
          is_active: true,
          is_evolved: true,
          hon_nguyen_at: '2026-12-01T00:00:00.000Z',
          discontent: 85,
          wallet_lt: 5000,
          grace_free_lt: 3000,
          last_deposit_at: new Date(nowMs - 15 * 60000).toISOString(), // > 10m expired!
          status: 'ready',
        },
        {
          pet_id: 202,
          user_id: uid,
          pet_type: 'hoa_thach_nham_nham',
          pet_name: 'Hóa Thạch Nham Nham Thú',
          element: 'Thổ',
          level: 1,
          star: 1,
          power_score: 200,
          is_active: false,
          discontent: 95, // inactive pet discontent MUST NOT trigger alert!
          status: 'ready',
        },
        {
          pet_id: 203,
          user_id: uid,
          pet_type: 'tieu_vi_thanh_ho',
          quantity: 0, // zero-qty MUST be filtered out!
          status: 'ready',
        },
      ],
      user_pet_items: [
        { id: 1, user_id: uid, item_id: 'weapon_mythic_1', is_evolved: true, enchant_grade: 'S', quantity: 1 },
        { id: 2, user_id: uid, item_id: 'weapon_common_4', is_evolved: false, enchant_grade: 'D', quantity: 1 },
        { id: 3, user_id: uid, item_id: 'weapon_common_1', is_evolved: false, enchant_grade: 'D', quantity: 0 },
      ],
      user_inventory: [
        { user_id: uid, item_id: 'frame_unlock_token', quantity: 1 },
        { user_id: uid, item_id: 'frame_moon_ripple', quantity: 1 },
        { user_id: uid, item_id: 'frame_thunder_seal', quantity: 0 },
        { user_id: uid, item_id: 'empty_item', quantity: 0 },
      ],
      user_farm_plots: [
        {
          user_id: uid,
          slot_index: 1,
          plot_type: 'linh_dien',
          seed_id: 'seed_linh_thao',
          status: 'growing',
          planted_at: new Date(nowMs - 3600_000).toISOString(),
          last_cared_at: new Date(nowMs - 1800_000).toISOString(),
          care_count: 0,
        },
      ],
      explorer_expeditions: [
        {
          id: 902,
          user_id: uid,
          map_id: 'map_01_truc_lam',
          pet_id: 202,
          pet_type: 'hoa_thach_nham_nham',
          duration_hours: 2,
          status: 'active',
          started_at: new Date(nowMs - 3600_000).toISOString(),
          ends_at: new Date(nowMs + 3600_000).toISOString(),
        },
      ],
      user_alchemy_profiles: [{
        user_id: uid,
        furnace_level: 2,
        slot2_unlocked: false,
        daily_date: '2026-12-08', // yesterday -> batches_today resets to 0
        batches_today: 5,
      }],
      user_alchemy_furnaces: [
        {
          user_id: uid,
          slot_index: 1,
          status: 'exploded',
          repair_until: new Date(nowMs + 45 * 60000).toISOString(),
        },
        {
          user_id: uid,
          slot_index: 2,
          status: 'brewing',
          recipe_id: 'recipe_tinh_hoa_1',
          started_at: new Date(nowMs - 3600_000).toISOString(),
          ready_at: new Date(nowMs - 60_000).toISOString(),
          burn_at: new Date(nowMs + 12 * 60000).toISOString(), // 12m > ALCHEMY_DM_WARN_MINUTES (10m)
        },
      ],
      user_quanli_profiles: [{
        user_id: uid,
        vacation_mode: true,
        merchant_score: 100,
      }],
      user_shops: [{
        shop_id: 88,
        user_id: uid,
        slot_index: 1,
        shop_type: 'unknown_future_shop',
        eff_level: 1,
        rep_level: 1,
        cap_level: 1,
        pending_lt: 0,
        condition_pct: 90,
        last_settled_at: new Date(nowMs - 48 * 3600_000).toISOString(),
        supply_tier: 2,
        supply_expires_at: new Date(nowMs - 10 * 86400_000).toISOString(), // > 7d old -> no supply_expired alert
      }],
    });

    const vacSnap = await getWikiMeSnapshot(uid, {}, { supabase: vacSpy, now });
    assert.equal(vacSnap.ok, true);
    assert.equal(vacSnap.profile.tower_floor, 777);
    assert.equal(vacSnap.profile.active_pet.discontent_frozen, true);
    assert.equal(vacSnap.quanli.grace_free_lt, 0);
    assert.equal(vacSnap.quanli.grace_expires_at, null);
    assert.equal(vacSnap.quanli.shops[0].elapsed_hours, 0);
    assert.equal(vacSnap.quanli.shops[0].cap_fill_pct, 0);
    assert.equal(vacSnap.quanli.shops[0].shop_name, 'unknown_future_shop');
    // No false pet discontent alert (vacation frozen), no false cap_fill_pct 100% alert, no stale >7d supply alert
    assert.equal(vacSnap.alerts.some((a) => a.system === 'pet'), false);
    assert.equal(vacSnap.alerts.some((a) => a.system === 'quanli'), false);
    // Farm sanitized summary + clean numeric fields
    const farmPlot = vacSnap.farm.plots[0];
    assert.equal(/[<>`*]/.test(farmPlot.summary), false);
    assert.ok(farmPlot.reward_lt > 0);
    assert.ok(farmPlot.mature_at_iso);
    assert.ok(farmPlot.wilt_deadline_iso);
    assert.ok(farmPlot.care_due_iso);
    // Alchemy midnight reset, Lv.45 slot2 auto, ms_to_repair, 10m warnWindow
    assert.equal(vacSnap.alchemy.batches_today, 0);
    assert.equal(vacSnap.alchemy.slot2_unlocked, true);
    assert.equal(vacSnap.alchemy.furnaces[0].ms_to_repair, 45 * 60000);
    assert.equal(vacSnap.alchemy.furnaces[1].nearing_explode, false);
    // Explorer pet_name, pet_power, map_power
    assert.equal(vacSnap.explorer.active_expeditions[0].pet_name, 'Hóa Thạch Nham Nham Thú');
    assert.equal(vacSnap.explorer.active_expeditions[0].pet_power, 200);
    assert.equal(vacSnap.explorer.active_expeditions[0].map_power, 3500);
    // Codex frames + zero-qty filter
    assert.ok(vacSnap.codex.owned.frames.includes('default'));
    assert.ok(vacSnap.codex.owned.frames.includes('frame_royal_legacy'));
    assert.ok(vacSnap.codex.owned.frames.includes('frame_moon_ripple'));
    assert.equal(vacSnap.codex.owned.frames.includes('frame_thunder_seal'), false);
    assert.equal(vacSnap.codex.owned.pets.tieu_vi_thanh_ho, undefined);
    assert.equal(vacSnap.codex.owned.equipment.weapon_common_1, undefined);
    assert.equal(vacSnap.profile.inventory_summary.empty_item, undefined);
    // Advisor: Lv.100 Hon Nguyen beats Lv.1 Common even on Lôi Tốc (Thổ counter) + evolved weapon name enriched
    const loiToc = vacSnap.tower_advisor.archetypes.find((a) => a.id === 'loi_toc_pha_tran');
    assert.equal(loiToc.recommended.pet.pet_type, 'cuu_vi_hong_ho');
    assert.equal(loiToc.recommended.weapon.item_id, 'weapon_mythic_1');
    assert.equal(loiToc.recommended.weapon.item_name, V20_WEAPON_EVOLUTIONS.weapon_mythic_1.evolved_name);

    // Newbie Shield (Lv.10 < 15) caps discontent at 50 (no pet alert), brand-new user (null) has exists: false & empty frames, and supply_expired within 7d alerts when supply_tier > 0
    const newbieSpy = makeReadOnlySpySupabase({
      users: [{ user_id: uid, username: 'Newbie', level: 10 }],
      user_pets: [{
        pet_id: 301,
        user_id: uid,
        pet_type: 'hoa_linh_tieu_ho',
        is_active: true,
        discontent: 88,
        status: 'ready',
      }],
      user_shops: [{
        shop_id: 99,
        user_id: uid,
        slot_index: 1,
        shop_type: 'milk_tea',
        last_settled_at: now.toISOString(),
        condition_pct: 100,
        supply_tier: 1,
        supply_expires_at: new Date(nowMs - 2 * 3600_000).toISOString(),
      }],
      shop_market_hourly_pool: [{
        hour_epoch: Math.floor((nowMs + 7 * 3600_000) / 3600_000),
        shop_type: 'milk_tea',
        total_vip_spent_lt: 1000,
      }],
    });
    const newbieSnap = await getWikiMeSnapshot(uid, {}, { supabase: newbieSpy, now });
    assert.equal(newbieSnap.profile.active_pet.discontent, 50);
    assert.equal(newbieSnap.profile.active_pet.discontent_frozen, false);
    assert.equal(newbieSnap.alerts.some((a) => a.system === 'pet'), false);
    assert.equal(newbieSnap.alerts.some((a) => a.system === 'quanli' && a.title.includes('Tiếp Tế')), true);

    const brandNewSnap = await getWikiMeSnapshot(uid, { username: 'Fresh' }, { supabase: makeReadOnlySpySupabase({}), now });
    assert.equal(brandNewSnap.ok, true);
    assert.equal(brandNewSnap.profile.exists, false);
    assert.deepEqual(brandNewSnap.codex.owned.frames, []);
  });

  it('10. Wave 1-fix routerCore & worker.js parity: /view & /render-all bypass, Cache-Control BYPASS, POST 503 no-retry, invalidate-cache 401/502/purgeUrls, cookie precedence, OAuth timeout signal & wrangler.toml observability', async () => {
    const origFetch = globalThis.fetch;
    __resetRoutingModeCacheForTest();
    const control = createInMemoryControlState();
    await control.setRoutingMode('TUF');

    const cacheStore = new Map();
    const deletedUrls = [];
    const mockEdgeCache = {
      match: async (req) => cacheStore.get(typeof req === 'string' ? req : req.url)?.clone(),
      put: async (req, res) => { cacheStore.set(typeof req === 'string' ? req : req.url, res.clone()); },
      delete: async (req) => {
        const key = typeof req === 'string' ? req : req.url;
        deletedUrls.push(key);
        return cacheStore.delete(key);
      },
    };
    const env = {
      CONTROL_STATE: control,
      ROUTER_ADMIN_SECRET: SECRET,
      DISCORD_CLIENT_ID: '123456789012345678',
      DISCORD_CLIENT_SECRET: 'disc-sec',
      __EDGE_CACHE: mockEdgeCache,
    };

    const hitNodes = [];
    globalThis.fetch = async (u, init = {}) => {
      const urlStr = String(u);
      hitNodes.push({ url: urlStr, method: init.method || 'GET' });
      if (urlStr.includes('/api/battle/report/rep_nostore.webp')) {
        return new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'no-store' },
        });
      }
      if (urlStr.includes('/api/battle/report/rep1/view') || urlStr.includes('/api/battle/report/rep1/render-all')) {
        return new Response(new Uint8Array([4, 5, 6]), { status: 200, headers: { 'Content-Type': 'image/webp' } });
      }
      if (urlStr.includes('/api/shop/buy')) {
        return new Response('busy', { status: 503 });
      }
      if (urlStr.includes('/api/admin/invalidate-cache')) {
        const auth = init.headers?.get?.('Authorization') || init.headers?.Authorization;
        if (auth === 'Bearer bad-token') return new Response('unauthorized', { status: 401 });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };

    try {
      // /view & /render-all never cached
      const viewRes = await handleRouterRequest(new Request('https://api.thodong.com/api/battle/report/rep1/view'), env);
      assert.equal(viewRes.headers.get('X-Sumi-Edge-Cache'), null);
      const renderAllRes = await handleRouterRequest(new Request('https://api.thodong.com/api/battle/report/rep1/render-all'), env);
      assert.equal(renderAllRes.headers.get('X-Sumi-Edge-Cache'), null);

      // Upstream Cache-Control: no-store -> BYPASS
      const noStoreRes = await handleRouterRequest(new Request('https://api.thodong.com/api/battle/report/rep_nostore.webp'), env);
      assert.equal(noStoreRes.headers.get('X-Sumi-Edge-Cache'), 'BYPASS');
      assert.equal(cacheStore.size, 0);

      // POST 503 does NOT failover from tuf to legacy
      hitNodes.length = 0;
      const post503 = await handleRouterRequest(new Request('https://api.thodong.com/api/shop/buy', { method: 'POST', body: '{}' }), env);
      assert.equal(post503.status, 503);
      assert.equal(hitNodes.length, 1);

      // invalidate-cache rejects wrong Bearer 401 and supports purgeUrls
      const invBad = await handleRouterRequest(
        new Request('https://api.thodong.com/api/admin/invalidate-cache', {
          method: 'POST',
          headers: { Authorization: 'Bearer wrong-secret' },
          body: '{}',
        }),
        env,
      );
      assert.equal(invBad.status, 401);

      cacheStore.set('https://api.thodong.com/api/bet/card/1.webp', new Response('x'));
      const invOk = await handleRouterRequest(
        new Request('https://api.thodong.com/api/admin/invalidate-cache', {
          method: 'POST',
          headers: { Authorization: `Bearer ${SECRET}` },
          body: JSON.stringify({ purgeUrls: ['/api/bet/card/1.webp'] }),
        }),
        env,
      );
      assert.equal(invOk.status, 200);
      assert.equal((await invOk.json()).purgedCount, 1);
      assert.ok(deletedUrls.includes('https://api.thodong.com/api/bet/card/1.webp'));

      // invalidate-cache returns 502 if all 3 nodes fail
      globalThis.fetch = async () => new Response('down', { status: 500 });
      const invFail = await handleRouterRequest(
        new Request('https://api.thodong.com/api/admin/invalidate-cache', {
          method: 'POST',
          headers: { Authorization: `Bearer ${SECRET}` },
          body: '{}',
        }),
        env,
      );
      assert.equal(invFail.status, 502);

      // Cookie first-occurrence wins & OAuth fetch passes AbortSignal timeout
      let sawAbortSignal = false;
      const timeoutEnv = {
        ...env,
        __OAUTH_FETCH: async (_u, init) => {
          sawAbortSignal = init?.signal instanceof AbortSignal;
          const err = new Error('aborted');
          err.name = 'AbortError';
          throw err;
        },
      };
      const loginRes = await handleRouterRequest(new Request('https://api.thodong.com/api/auth/discord/login'), timeoutEnv);
      const state = new URL(loginRes.headers.get('Location')).searchParams.get('state');
      const cbTimeout = await handleRouterRequest(
        new Request(`https://api.thodong.com/api/auth/discord/callback?code=c1&state=${encodeURIComponent(state)}`, {
          headers: { Cookie: `sumi_oauth_state=${state}; sumi_oauth_state=tampered; __proto__=evil` },
        }),
        timeoutEnv,
      );
      assert.equal(sawAbortSignal, true);
      assert.equal(cbTimeout.headers.get('Location'), 'https://wiki.thodong.com/me/?auth_error=token_exchange_failed');

      // wrangler.toml [observability] enabled = true & worker.js uses buildInternalRouterErrorResponse
      const wranglerToml = fs.readFileSync(path.resolve('cloudflare/sumi-api-router/wrangler.toml'), 'utf8');
      assert.match(wranglerToml, /\[observability\]\s*[\r\n]+\s*enabled\s*=\s*true/);
      const workerSrc = fs.readFileSync(path.resolve('cloudflare/sumi-api-router/worker.js'), 'utf8');
      assert.ok(workerSrc.includes('buildInternalRouterErrorResponse'));
    } finally {
      globalThis.fetch = origFetch;
      __resetRoutingModeCacheForTest();
    }
  });

  it('9. W2-C7: sync_discord_and_wiki parity rejects legacy/non-v2 CDN URLs and verifyLiveWikiPagesDeployment checks all 7 HTML routes + CSS/JS + 12 JSONs', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sumi-sync-test-'));
    try {
      const dataDir = path.join(tmpDir, 'data');
      fs.mkdirSync(dataDir, { recursive: true });
      const manifest = { 'assets/pets/fox.webp': 'v2/abcd1234/assets/pets/fox.webp' };

      fs.writeFileSync(path.join(dataDir, 'pets.json'), JSON.stringify([{ img: 'https://cdn.thodong.com/assets/pets/fox.webp' }]));
      const legacyCheck = verifyWikiManifestParity(manifest, dataDir);
      assert.equal(legacyCheck.ok, false);

      fs.writeFileSync(path.join(dataDir, 'pets.json'), JSON.stringify([{ img: 'https://sumi-profile-backend.onrender.com/assets/pets/fox.webp' }]));
      assert.equal(verifyWikiManifestParity(manifest, dataDir).ok, false);

      fs.writeFileSync(path.join(dataDir, 'pets.json'), JSON.stringify([{
        img: 'https://cdn.thodong.com/v2/abcd1234/assets/pets/fox.webp',
        link: 'https://wiki.thodong.com/quanli/',
      }]));
      assert.equal(verifyWikiManifestParity(manifest, dataDir).ok, true);

      // Build synthetic 7 HTML routes + 12 JSONs to test verifyLiveWikiPagesDeployment
      const dataHash = 'deadbeef';
      const cssHash = '11223344';
      const jsHash = '55667788';
      const jsonFiles = [
        'meta_icons.json', 'pets.json', 'equipment.json', 'domains.json',
        'quanli_shops.json', 'pets_tastes.json', 'guides.json', 'glossary.json',
        'commands.json', 'roles_cosmetics.json', 'changelogs.json', 'fishing.json',
      ];
      for (const jf of jsonFiles) {
        fs.writeFileSync(path.join(dataDir, jf), '{}');
      }
      const makeHtml = (rel) => `<meta name="sumi-wiki-v" content="${dataHash}"><link rel="stylesheet" href="${rel}styles.css?v=${cssHash}"><script src="${rel}app.js?v=${jsHash}"></script>`;
      fs.writeFileSync(path.join(tmpDir, 'index.html'), makeHtml('./'));
      for (const sub of ['guides', 'glossary', 'commands', 'quanli', 'cauca', 'me']) {
        fs.mkdirSync(path.join(tmpDir, sub), { recursive: true });
        fs.writeFileSync(path.join(tmpDir, sub, 'index.html'), makeHtml('../'));
      }

      const seenUrls = [];
      const mockFetch = async (u) => {
        seenUrls.push(String(u));
        const p = new URL(u).pathname;
        if (p === '/') return new Response(makeHtml('./'), { status: 200 });
        if (/^\/(guides|glossary|commands|quanli|cauca|me)\/$/.test(p)) return new Response(makeHtml('../'), { status: 200 });
        if (p === '/styles.css' || p === '/app.js' || p.startsWith('/data/')) return new Response('{}', { status: 200 });
        return new Response('404', { status: 404 });
      };
      const liveRes = await verifyLiveWikiPagesDeployment({
        fetchImpl: mockFetch,
        wikiBase: 'https://wiki.thodong.com',
        wikiDir: tmpDir,
        dataDir,
      });
      assert.equal(liveRes.ok, true);
      assert.equal(liveRes.htmlChecked, 7);
      assert.equal(liveRes.jsonChecked, 12);
      assert.ok(seenUrls.includes(`https://wiki.thodong.com/cauca/`));
      assert.ok(seenUrls.includes(`https://wiki.thodong.com/me/`));
      assert.ok(seenUrls.includes(`https://wiki.thodong.com/styles.css?v=${cssHash}`));
      assert.ok(seenUrls.includes(`https://wiki.thodong.com/app.js?v=${jsHash}`));
      assert.ok(seenUrls.includes(`https://wiki.thodong.com/data/meta_icons.json?v=${dataHash}`));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('11. C2-MIN-1: computeLivePowerScore enforces getMaxRoleSlotsByLevel(userLevel) cap and row.slot fallback for roles & equipment (100% read-only)', async () => {
    const uid = '757091869183311872';
    const fixedNow = new Date('2026-12-06T12:00:00.000Z');
    // Pick a real Gacha role that grants petPowerPct > 0
    const powerRoleId = '1573577811786993756'; // +15% petPowerPct

    const buildSnap = async ({ userLevel, userRoles, userPetItems, userDomains = [], explorerExpeditions = [] }) => {
      const sb = makeReadOnlySpySupabase({
        users: {
          user_id: uid,
          username: 'SlotCapTester',
          level: userLevel,
          exp: 1000,
          linh_thach: 5000,
          power_score: 0,
          active_loadout_slot: 1,
        },
        user_pets: [
          {
            pet_id: 77,
            user_id: uid,
            pet_type: 'hoa_thach_nham_nham',
            pet_name: 'Hóa Thạch Nham Nham Thú',
            element: 'Thổ',
            rarity_key: 'common',
            level: 10,
            star: 1,
            atk: 100,
            def: 100,
            spd: 100,
            power_score: 1200,
            is_active: true,
            quantity: 1,
          },
        ],
        user_pet_items: userPetItems,
        user_roles: userRoles,
        user_domains: userDomains,
        user_inventory: [],
        user_loadouts: [],
        user_farm_plots: [],
        explorer_expeditions: explorerExpeditions,
        user_alchemy_profiles: null,
        user_alchemy_furnaces: [],
        user_quanli_profiles: null,
        user_shops: [],
        user_shop_staff: [],
        user_frames: [],
      });
      return getWikiMeSnapshot(uid, { username: 'SlotCapTester' }, { supabase: sb, now: fixedNow });
    };

    // Lv.10 => maxRoleSlots = 1. Role in equipped_slot: 2 / slot: 3 / non-numeric slot MUST be ignored; role in slot: 1 MUST count.
    const snapBlocked = await buildSnap({
      userLevel: 10,
      userRoles: [
        { user_id: uid, role_id: powerRoleId, is_equipped: true, is_permanent: true, equipped_slot: 2 },
      ],
      userPetItems: [],
    });
    const snapAllowedBySlotFallback = await buildSnap({
      userLevel: 10,
      userRoles: [
        { user_id: uid, role_id: powerRoleId, is_equipped: true, is_permanent: true, slot: 1 },
      ],
      userPetItems: [],
    });
    const snapBlockedBySlotFallback = await buildSnap({
      userLevel: 10,
      userRoles: [
        { user_id: uid, role_id: powerRoleId, is_equipped: true, is_permanent: true, slot: 3 },
      ],
      userPetItems: [],
    });
    const snapBlockedByInvalidSlot = await buildSnap({
      userLevel: 10,
      userRoles: [
        { user_id: uid, role_id: powerRoleId, is_equipped: true, is_permanent: true, equipped_slot: 'invalid' },
      ],
      userPetItems: [],
    });

    assert.equal(snapBlocked.ok, true);
    assert.equal(snapAllowedBySlotFallback.ok, true);
    assert.equal(snapBlockedBySlotFallback.ok, true);
    assert.equal(snapBlockedByInvalidSlot.ok, true);
    assert.equal(snapBlocked.profile.power_score, snapBlockedBySlotFallback.profile.power_score);
    assert.equal(snapBlocked.profile.power_score, snapBlockedByInvalidSlot.profile.power_score);
    assert.ok(
      snapAllowedBySlotFallback.profile.power_score > snapBlocked.profile.power_score,
      `Expected slot 1 role power (${snapAllowedBySlotFallback.profile.power_score}) > capped slot 2 power (${snapBlocked.profile.power_score})`,
    );

    // Equipment row.slot / row.equipped_slot fallback when active pet changed (equipped_to_pet points to another pet or omitted)
    const snapWithSlotEquip = await buildSnap({
      userLevel: 10,
      userRoles: [],
      userPetItems: [
        { id: 10, user_id: uid, item_id: 'weapon_mythic_1', enchant_grade: 'S', equipped_to_pet: 'other_old_pet', slot: 'weapon', quantity: 1 },
        { id: 11, user_id: uid, item_id: 'gem_mythic_1', enchant_grade: 'A', equipped_slot: 'gem', quantity: 1 },
      ],
    });
    assert.equal(snapWithSlotEquip.ok, true);
    assert.ok(
      snapWithSlotEquip.profile.power_score > snapBlocked.profile.power_score,
      `Expected equipment slot/equipped_slot fallback power (${snapWithSlotEquip.profile.power_score}) > bare pet power (${snapBlocked.profile.power_score})`,
    );

    // Active /explorer expedition locks single-quantity equipment (matching profileService.js), while quantity >= 2 remains usable
    const snapLockedSingleQty = await buildSnap({
      userLevel: 10,
      userRoles: [],
      userPetItems: [
        { id: 10, user_id: uid, item_id: 'weapon_mythic_1', enchant_grade: 'S', equipped_to_pet: 'hoa_thach_nham_nham', slot: 'weapon', quantity: 1 },
      ],
      explorerExpeditions: [
        { id: 501, user_id: uid, map_id: 'map_1', status: 'active', locked_equip_ids: ['weapon_mythic_1'], locked_domain_ids: [] },
      ],
    });
    const snapLockedMultiQty = await buildSnap({
      userLevel: 10,
      userRoles: [],
      userPetItems: [
        { id: 10, user_id: uid, item_id: 'weapon_mythic_1', enchant_grade: 'S', equipped_to_pet: 'hoa_thach_nham_nham', slot: 'weapon', quantity: 2 },
      ],
      explorerExpeditions: [
        { id: 501, user_id: uid, map_id: 'map_1', status: 'active', locked_equip_ids: ['weapon_mythic_1'], locked_domain_ids: [] },
      ],
    });
    assert.equal(snapLockedSingleQty.profile.power_score, snapBlocked.profile.power_score);
    assert.ok(snapLockedMultiQty.profile.power_score > snapBlocked.profile.power_score);
  });
});
