import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  WORLD_SIZE_DEFAULT,
  CAPITAL_HEX_RADIUS,
  NO_BASE_HALF,
  BIOMES_DATA,
  oddRToCube,
  cubeToOddR,
  hexDistance,
  hexToWorldPixel,
  worldPixelToHex,
  isImperialCapitalHex,
  isInsideNoBaseCore,
  computeCitadelHexes,
  isRoadHex,
  isWaterFeature,
  computeBiomeId,
  getTileData,
  computeVisibleHexWindow,
  resolveTopDownTileSpriteUrl,
  createHexMapEngine,
} from '../../sumi-realm/src/mapEngine.js';

import {
  DEFAULT_API_BASE,
  RealmApiError,
  buildDiscordLoginUrl,
  fetchRealmSession,
  logoutRealmSession,
  apiGet,
  apiPost,
} from '../../sumi-realm/src/authClient.js';

import {
  buildRealmWsUrl,
  connectRealmHubWs,
} from '../../sumi-realm/src/wsClient.js';

import * as backendWorld from '../../src/services/realm/realmWorldEngine.js';
import { BIOMES as BACKEND_BIOMES } from '../../src/data/v28RealmCatalog.js';

// Verbatim Plan Test (v2_8_van_gioi_implementation_plan.md:639-645)
test('Map LOD & viewport culling keeps draw budget <= 900 hexes on 900x900 map, and uses Top-Down tiles + 250x250 boundary', () => {
  const win = computeVisibleHexWindow({ camX: 500, camY: 800, hexSize: 22, width: 1440, height: 900, worldSize: 900 });
  const count = (win.qMax - win.qMin + 1) * (win.rMax - win.rMin + 1);
  assert.equal(count > 0 && count <= 900, true);
  assert.equal(fs.existsSync('sumi-realm/MASTER.md'), true);
  assert.equal(fs.existsSync('sumi-realm/index.html'), true);
});

test('computeVisibleHexWindow enforces all 3 LOD levels, <= 900 draw budget, and 1200x1200 scalability', () => {
  const lod0High = computeVisibleHexWindow({ camX: 512, camY: 837, hexSize: 28, width: 1440, height: 900, worldSize: 900 });
  assert.equal(lod0High.lod, 0);
  assert.equal(lod0High.effectiveHexSize, 28);
  assert.equal(lod0High.estimatedHexCount > 0 && lod0High.estimatedHexCount <= 900, true);
  assert.equal((lod0High.qMax - lod0High.qMin + 1) * (lod0High.rMax - lod0High.rMin + 1) <= 900, true);

  const lod0Mid = computeVisibleHexWindow({ camX: 500, camY: 800, hexSize: 22, width: 1440, height: 900, worldSize: 900 });
  assert.equal(lod0Mid.lod, 0);
  assert.equal(lod0Mid.estimatedHexCount > 0 && lod0Mid.estimatedHexCount <= 900, true);
  assert.equal(lod0Mid.qMin >= 0 && lod0Mid.qMax <= 899, true);
  assert.equal(lod0Mid.rMin >= 0 && lod0Mid.rMax <= 899, true);

  const lod1 = computeVisibleHexWindow({ camX: 779, camY: 675, hexSize: 12, width: 1440, height: 900, worldSize: 900 });
  assert.equal(lod1.lod, 1);
  assert.equal(lod1.estimatedHexCount > 0 && lod1.estimatedHexCount <= 900, true);
  assert.equal(lod1.effectiveHexSize >= 12, true);
  assert.equal(lod1.qMin >= 0 && lod1.qMax <= 899, true);

  const lod2 = computeVisibleHexWindow({ camX: 779, camY: 675, hexSize: 4, width: 1440, height: 900, worldSize: 900 });
  assert.equal(lod2.lod, 2);
  assert.equal(lod2.estimatedHexCount > 0 && lod2.estimatedHexCount <= 900, true);
  assert.equal(lod2.qMin >= 0 && lod2.qMax <= 899, true);
  assert.equal(lod2.rMin >= 0 && lod2.rMax <= 899, true);

  const scaled = computeVisibleHexWindow({ camX: 2050, camY: 1780, hexSize: 16, width: 1440, height: 900, worldSize: 1200 });
  assert.equal(scaled.qMin >= 0 && scaled.qMax <= 1199, true);
  assert.equal(scaled.rMin >= 0 && scaled.rMax <= 1199, true);
  assert.equal(scaled.estimatedHexCount > 0 && scaled.estimatedHexCount <= 900, true);
});

test('mapEngine geometry, 169-hex circular capital, 250x250 no-base core, citadels Lv.1..8, and biomes match backend 1:1', () => {
  assert.equal(WORLD_SIZE_DEFAULT, 900);
  assert.equal(CAPITAL_HEX_RADIUS, 7);
  assert.equal(NO_BASE_HALF, 125);
  assert.equal(BIOMES_DATA.length, BACKEND_BIOMES.length);
  assert.equal(BIOMES_DATA.length, 21);

  // Exact 169-hex circular Imperial Capital (radius 7)
  let capCount = 0;
  for (let r = 440; r <= 460; r += 1) {
    for (let q = 440; q <= 460; q += 1) {
      const clientFlag = isImperialCapitalHex(q, r);
      const serverFlag = backendWorld.isImperialCapitalHex(q, r);
      assert.equal(clientFlag, serverFlag);
      if (clientFlag) capCount += 1;
    }
  }
  assert.equal(capCount, 169);

  // Exact 250x250 No-Base Core Zone parity
  for (const [q, r, expected] of [
    [450, 450, true],
    [325, 325, true],
    [575, 575, true],
    [324, 450, false],
    [450, 576, false],
  ]) {
    assert.equal(isInsideNoBaseCore(q, r), expected);
    assert.equal(isInsideNoBaseCore(q, r), backendWorld.isInsideNoBaseCore(q, r));
  }

  // Exact Lv.1..8 Citadel footprints
  const expectedCounts = [1, 5, 7, 10, 13, 15, 17, 19];
  for (let lv = 1; lv <= 8; lv += 1) {
    const clientHexes = computeCitadelHexes(296, 558, lv);
    const serverHexes = backendWorld.computeCitadelHexes(296, 558, lv);
    assert.equal(clientHexes.length, expectedCounts[lv - 1]);
    assert.deepEqual(clientHexes, serverHexes);
  }

  // Cube round-trip & world pixel round-trip
  for (const [q, r] of [[0, 0], [296, 558], [297, 559], [450, 450], [899, 899]]) {
    const [cx, cy, cz] = oddRToCube(q, r);
    assert.equal(cx + cy + cz, 0);
    assert.deepEqual(cubeToOddR(cx, cz), [q, r]);
    assert.equal(hexDistance(q, r, 450, 450), backendWorld.hexDistance(q, r, 450, 450));

    const wp = hexToWorldPixel(q, r, 22);
    const back = worldPixelToHex(wp.x, wp.y, 22, 900);
    assert.deepEqual(back, { q, r });
  }

  // Sample 26 coordinates across biomes, roads, lake, sea, rivers, oases
  const sampleCoords = [
    [450, 450],
    [450, 410],
    [296, 558],
    [299, 457],
    [196, 547],
    [318, 552],
    [344, 331],
    [446, 149],
    [178, 221],
    [612, 194],
    [774, 531],
    [527, 538],
    [198, 731],
    [617, 709],
    [745, 302],
    [441, 623],
    [603, 414],
    [620, 414], // Bích Ngọc lake ring
    [763, 722],
    [241, 351],
    [317, 632],
    [767, 149],
    [511, 302],
    [870, 500], // Eastern Sea
    [412, 488], // Quan Đạo road
    [140, 760], // Desert region
  ];

  for (const [q, r] of sampleCoords) {
    assert.equal(computeBiomeId(q, r), backendWorld.computeBiomeId(q, r), `computeBiomeId(${q},${r})`);
    assert.equal(isRoadHex(q, r), backendWorld.isRoadHex(q, r), `isRoadHex(${q},${r})`);
    assert.equal(isWaterFeature(q, r), backendWorld.isWaterFeature(q, r), `isWaterFeature(${q},${r})`);
    assert.deepEqual(getTileData(q, r), backendWorld.getTile(q, r), `getTileData(${q},${r})`);
  }
});

test('resolveTopDownTileSpriteUrl maps all 20 biomes to vg_tile_01..20 WebPs cleanly', () => {
  assert.equal(resolveTopDownTileSpriteUrl(0), null);
  assert.equal(resolveTopDownTileSpriteUrl(21), null);
  const seen = new Set();
  for (let id = 1; id <= 20; id += 1) {
    const url = resolveTopDownTileSpriteUrl(id, 'https://cdn.thodong.com/');
    assert.match(url, new RegExp(`^https://cdn\\.thodong\\.com/assets/realm/tiles/vg_tile_${String(id).padStart(2, '0')}_[a-z0-9_]+\\.webp$`));
    seen.add(url);
  }
  assert.equal(seen.size, 20);
});

test('authClient builds Discord OAuth URL, reads session, enforces credentials: include, and throws RealmApiError', async () => {
  assert.equal(DEFAULT_API_BASE, 'https://api.thodong.com');

  const loginUrl = buildDiscordLoginUrl({
    locationOrigin: 'https://realm.thodong.com',
    returnTo: '/?q=296&r=558',
  });
  assert.equal(
    loginUrl,
    'https://api.thodong.com/api/auth/discord/login?return_origin=https%3A%2F%2Frealm.thodong.com&return_to=%2F%3Fq%3D296%26r%3D558',
  );

  const calls = [];
  const mockFetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).endsWith('/api/auth/discord/session')) {
      return new Response(JSON.stringify({
        ok: true,
        configured: true,
        authenticated: true,
        user: { id: '757091869183311872', username: 'fuyumi', global_name: 'Fuyumi', avatar: 'abc' },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (String(url).endsWith('/api/auth/discord/logout')) {
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    if (String(url).endsWith('/api/realm/state')) {
      return new Response(JSON.stringify({ ok: false, error: 'UNAUTHENTICATED' }), { status: 401 });
    }
    if (String(url).endsWith('/api/realm/bridge/convert')) {
      return new Response(JSON.stringify({ ok: true, ltOut: 1200 }), { status: 200 });
    }
    return new Response(JSON.stringify({ ok: false, error: 'DB_DOWN' }), { status: 503 });
  };

  const session = await fetchRealmSession({ fetchImpl: mockFetch });
  assert.equal(session.authenticated, true);
  assert.equal(session.user.id, '757091869183311872');
  assert.equal(calls[0].init.credentials, 'include');

  const outLogout = await logoutRealmSession({ fetchImpl: mockFetch });
  assert.equal(outLogout.ok, true);
  assert.equal(calls[1].init.method, 'POST');
  assert.equal(calls[1].init.credentials, 'include');

  await assert.rejects(
    () => apiGet('/api/realm/state', { fetchImpl: mockFetch }),
    (err) => err instanceof RealmApiError && err.status === 401 && err.code === 'UNAUTHENTICATED',
  );

  await assert.rejects(
    () => apiGet('/not-api/test', { fetchImpl: mockFetch }),
    (err) => err instanceof RealmApiError && err.code === 'INVALID_API_PATH',
  );

  const postRes = await apiPost(
    '/api/realm/bridge/convert',
    { tlAmount: 1500 },
    { fetchImpl: mockFetch, idempotencyKey: 'idem-task7-1' },
  );
  assert.equal(postRes.ltOut, 1200);
  const lastPost = calls[calls.length - 1];
  assert.equal(lastPost.init.credentials, 'include');
  assert.equal(lastPost.init.method, 'POST');
  assert.equal(JSON.parse(lastPost.init.body).idempotencyKey, 'idem-task7-1');
  assert.equal(lastPost.init.headers['X-Idempotency-Key'], undefined);
});

test('wsClient rejects wildcard *, builds wss URL, manages ping/pong, reconnect backoff, and clean teardown', () => {
  assert.throws(
    () => buildRealmWsUrl('s28', { channels: ['*'] }),
    (err) => err.code === 'FORBIDDEN_WILDCARD_CHANNEL',
  );
  assert.throws(
    () => buildRealmWsUrl('s28', { channels: ['global', 'user:999'], userId: '111' }),
    (err) => err.code === 'FORBIDDEN_WILDCARD_CHANNEL',
  );

  const wsUrl = buildRealmWsUrl('s28', {
    apiBase: 'https://api.thodong.com/',
    userId: '757091869183311872',
  });
  assert.equal(
    wsUrl,
    'wss://api.thodong.com/api/realm/ws?season_id=s28&channel=global%2Cuser%3A757091869183311872',
  );

  const localWsUrl = buildRealmWsUrl('s28', { apiBase: 'http://127.0.0.1:8787' });
  assert.equal(localWsUrl.startsWith('ws://127.0.0.1:8787/api/realm/ws?'), true);

  // Controllable mock WebSocket + fake timers
  const createdSockets = [];
  class FakeWebSocket {
    constructor(url) {
      this.url = url;
      this.readyState = 0;
      this.sent = [];
      this.listeners = new Map();
      createdSockets.push(this);
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    send(msg) {
      this.sent.push(String(msg));
    }
    close(code = 1000, reason = '') {
      this.readyState = 3;
      this._emit('close', { code, reason, wasClean: true });
    }
    _open() {
      this.readyState = 1;
      this._emit('open', {});
    }
    _emit(type, evt) {
      for (const fn of this.listeners.get(type) || []) fn(evt);
    }
  }

  let nextTimerId = 1;
  const timers = new Map();
  const fakeSetTimeout = (fn, delay) => {
    const id = nextTimerId++;
    timers.set(id, { fn, delay });
    return id;
  };
  const fakeClearTimeout = (id) => {
    timers.delete(id);
  };

  const events = [];
  const statuses = [];
  const ctrl = connectRealmHubWs(
    's28',
    (ev) => events.push(ev),
    {
      WebSocketImpl: FakeWebSocket,
      setTimeoutImpl: fakeSetTimeout,
      clearTimeoutImpl: fakeClearTimeout,
      pingIntervalMs: 0,
      baseDelayMs: 1000,
      maxDelayMs: 30000,
      onStatusChange: (s) => statuses.push(s),
    },
  );

  assert.equal(createdSockets.length, 1);
  createdSockets[0]._open();
  assert.equal(ctrl.getState().status, 'open');

  // Wildcard subscribe MUST be rejected
  assert.throws(
    () => ctrl.subscribe('*'),
    (err) => err.code === 'FORBIDDEN_WILDCARD_CHANNEL',
  );

  // Valid channel subscribe + ping/pong + malformed frame safety + normal event
  ctrl.subscribe('alliance:sumi');
  assert.equal(JSON.parse(createdSockets[0].sent[0]).type, 'subscribe');
  assert.equal(ctrl.ping(), true);
  assert.equal(JSON.parse(createdSockets[0].sent[1]).type, 'ping');

  createdSockets[0]._emit('message', { data: '{broken-json' });
  createdSockets[0]._emit('message', { data: JSON.stringify({ type: 'pong', ts: 987654 }) });
  assert.equal(ctrl.getState().lastPongAt, 987654);

  createdSockets[0]._emit('message', { data: JSON.stringify({ type: 'march_arrived', id: 'm1' }) });
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'march_arrived');

  // Unexpected close triggers exponential backoff: 1000 -> 2000
  createdSockets[0]._emit('close', { code: 1006, reason: 'lost' });
  assert.equal(ctrl.getState().status, 'reconnecting');
  const firstReconnect = [...timers.values()][0];
  assert.equal(firstReconnect.delay, 1000);
  timers.clear();
  firstReconnect.fn();
  assert.equal(createdSockets.length, 2);

  createdSockets[1]._emit('close', { code: 1006, reason: 'lost-2' });
  const secondReconnect = [...timers.values()][0];
  assert.equal(secondReconnect.delay, 2000);

  // close() clears reconnect timer and leaves state closed
  ctrl.close();
  assert.equal(ctrl.getState().status, 'closed');
  assert.equal(timers.size, 0);
  assert.equal(statuses.includes('open'), true);
  assert.equal(statuses.includes('closed'), true);
});

test('sumi-realm static bundle is 100% self-contained, craft-compliant, and exposes Task 8 slots', () => {
  const requiredFiles = [
    'sumi-realm/MASTER.md',
    'sumi-realm/index.html',
    'sumi-realm/styles/tokens.css',
    'sumi-realm/styles/app.css',
    'sumi-realm/src/authClient.js',
    'sumi-realm/src/wsClient.js',
    'sumi-realm/src/mapEngine.js',
  ];
  for (const rel of requiredFiles) {
    assert.equal(fs.existsSync(rel), true, `Missing ${rel}`);
  }

  const jsFiles = ['sumi-realm/src/authClient.js', 'sumi-realm/src/wsClient.js', 'sumi-realm/src/mapEngine.js'];
  for (const jf of jsFiles) {
    const src = fs.readFileSync(jf, 'utf8');
    assert.equal(/\.\.\/\.\.\//.test(src), false, `Forbidden outside-root relative import in ${jf}`);
    assert.equal(/src\/services\/|src\/data\//.test(src), false, `Forbidden backend import in ${jf}`);
  }

  const tokensCss = fs.readFileSync('sumi-realm/styles/tokens.css', 'utf8');
  const appCss = fs.readFileSync('sumi-realm/styles/app.css', 'utf8');
  assert.equal(tokensCss.includes('prefers-reduced-motion'), true);
  assert.equal(tokensCss.includes('tabular-nums') || appCss.includes('tabular-nums'), true);
  assert.equal(tokensCss.includes('text-wrap: balance') || appCss.includes('text-wrap: balance'), true);

  const html = fs.readFileSync('sumi-realm/index.html', 'utf8');
  for (const slotId of [
    'panelSlotCitadel',
    'panelSlotMarch',
    'panelSlotTrade',
    'panelSlotLabyrinth',
    'panelSlotBridge',
    'modalSlotPermadeath',
  ]) {
    assert.equal(html.includes(slotId), true, `Missing Task 8 slot #${slotId}`);
  }

  // Headless Node check: createHexMapEngine handles null canvas safely without crashing
  const headless = createHexMapEngine(null, null);
  assert.equal(typeof headless.setWorldState, 'function');
  assert.equal(typeof headless.setOverlay, 'function');
  assert.equal(typeof headless.flyToHex, 'function');
  assert.equal(typeof headless.start, 'function');
  assert.equal(typeof headless.destroy, 'function');
  headless.destroy();
});
