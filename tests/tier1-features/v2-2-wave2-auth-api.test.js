import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import {
  handleRouterRequest,
  createInMemoryControlState,
  __resetRoutingModeCacheForTest,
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
} from '../../src/data/v20ShopCatalog.js';
import {
  PET_CATALOG,
  EQUIPMENT_CATALOG,
  DOMAIN_CATALOG,
  DIVINE_SENSE_CATALOG,
  DIVINE_REALM_CATALOG,
  AVATAR_FRAMES,
  GACHA_ROLE_CATALOG,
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

function makeReadOnlySpySupabase(tables = {}) {
  const throwMutation = (method) => () => {
    throw new Error(`READ_ONLY_VIOLATION: .${method}() MUST NOT be called in getWikiMeSnapshot`);
  };

  return {
    rpc: throwMutation('rpc'),
    from(tableName) {
      const state = {
        filters: [],
        inFilters: [],
        orderCol: null,
        orderAsc: true,
        singleMode: null,
      };
      const execute = () => {
        let rows = Array.isArray(tables[tableName]) ? tables[tableName].map((r) => ({ ...r })) : [];
        for (const [col, val] of state.filters) {
          rows = rows.filter((r) => String(r[col]) === String(val));
        }
        for (const [col, vals] of state.inFilters) {
          const allowed = new Set((vals || []).map((v) => String(v)));
          rows = rows.filter((r) => allowed.has(String(r[col])));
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
        power_score: 6500000,
        tower_floor: 500,
        active_loadout_slot: 1,
        avatar_frame: 'jade_lotus',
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
    assert.equal(snap.quanli.vacation_mode, false);
    assert.equal(snap.quanli.merchant_score, 4200);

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
    assert.equal(snap.codex.owned.equipment.weapon_mythic_1.max_level, 10);
    assert.equal(snap.codex.owned.domains.domain_mythic_1.owned, true);
    assert.equal(snap.codex.owned.domains.sense_mythic_1.owned, true);
    assert.equal(snap.codex.owned.domains.realm_mythic_1.owned, true);
    assert.deepEqual(snap.codex.owned.frames, ['jade_lotus']);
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
  });
});
