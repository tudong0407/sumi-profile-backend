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
  RAW_ID_TO_CODEX_ID,
  resolveRealmSpriteUrl,
  resolveTopDownTileSpriteUrl,
  computeLiveMarchWorldPosition,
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

  const lod0Desktop = computeVisibleHexWindow({ camX: 500, camY: 800, hexSize: 22, width: 1092, height: 836, worldSize: 900 });
  assert.equal(lod0Desktop.lod, 0);
  assert.equal(lod0Desktop.renderStep, 1);
  assert.equal(lod0Desktop.effectiveHexSize, 22);
  assert.equal(lod0Desktop.estimatedHexCount > 0 && lod0Desktop.estimatedHexCount <= 900, true);
  assert.equal(lod0Desktop.qMin >= 0 && lod0Desktop.qMax <= 899, true);
  assert.equal(lod0Desktop.rMin >= 0 && lod0Desktop.rMax <= 899, true);

  const lod1Large22 = computeVisibleHexWindow({ camX: 500, camY: 800, hexSize: 22, width: 1440, height: 900, worldSize: 900 });
  assert.equal(lod1Large22.lod, 1);
  assert.equal(lod1Large22.renderStep, 2);
  assert.equal(lod1Large22.effectiveHexSize, 44);
  assert.equal(lod1Large22.estimatedHexCount > 0 && lod1Large22.estimatedHexCount <= 900, true);
  assert.equal(lod1Large22.qMin >= 0 && lod1Large22.qMax <= 899, true);
  assert.equal(lod1Large22.rMin >= 0 && lod1Large22.rMax <= 899, true);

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

test('Fix Round 1 (#1): worldPixelToHex avoids base mutation bug and resolves off-center odd/even hexes', () => {
  assert.deepEqual(worldPixelToHex(19.043, 0.76, 1, 900), { q: 11, r: 0 });

  for (const [q, r] of [[0, 0], [11, 0], [11, 1], [12, 2], [296, 558], [297, 559], [450, 450]]) {
    const c = hexToWorldPixel(q, r, 1);
    for (const [dx, dy] of [[0, 0], [0.32, 0.28], [-0.32, -0.28], [0.35, -0.25], [-0.35, 0.25]]) {
      assert.deepEqual(
        worldPixelToHex(c.x + dx, c.y + dy, 1, 900),
        { q, r },
        `interior offset (${dx},${dy}) around (${q},${r})`,
      );
    }
  }
});

test('Fix Round 1 (#2 & #3): computeVisibleHexWindow snaps macro-grid starts, preserves renderStep, and avoids edge cropping', () => {
  const win22 = computeVisibleHexWindow({ camX: 500, camY: 800, hexSize: 22, width: 1440, height: 900, worldSize: 900 });
  assert.equal((win22.qMax - win22.qMin + 1) * (win22.rMax - win22.rMin + 1) <= 900, true);
  assert.equal(win22.renderStep, 2);
  assert.equal(win22.qStart % win22.renderStep, 0);
  assert.equal(win22.rStart % win22.renderStep, 0);
  assert.equal(win22.rawQMax - win22.rawQMin >= 38, true);

  const win18 = computeVisibleHexWindow({ camX: 500, camY: 800, hexSize: 18, width: 1440, height: 900, worldSize: 900 });
  assert.equal(win18.lod, 1);
  assert.equal(win18.renderStep >= 2, true);
  assert.equal(win18.estimatedHexCount > 0 && win18.estimatedHexCount <= 900, true);

  // Panning by +1 hex keeps snapped lattice anchored on exact multiples of step (no pan strobing)
  const panA = computeVisibleHexWindow({ camX: 779, camY: 675, hexSize: 12, width: 1440, height: 900, worldSize: 900 });
  const panB = computeVisibleHexWindow({ camX: 779 + Math.sqrt(3), camY: 675, hexSize: 12, width: 1440, height: 900, worldSize: 900 });
  assert.equal(panA.lod, 1);
  assert.equal(panA.qStart % panA.renderStep, 0);
  assert.equal(panB.qStart % panB.renderStep, 0);
  assert.equal(panA.renderStep, panB.renderStep);
});

test('Fix Round 1 (#6): wsClient rejects unauthenticated user:* channels and flushes CONNECTING subscriptions on open', () => {
  assert.throws(
    () => buildRealmWsUrl('s28', { channels: ['user:999'] }),
    (err) => err.code === 'FORBIDDEN_WILDCARD_CHANNEL',
  );

  const createdSockets = [];
  class MockSocket {
    constructor(url) {
      this.url = url;
      this.readyState = 0; // CONNECTING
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
    close() {
      this.readyState = 3;
    }
    _open() {
      this.readyState = 1;
      for (const fn of this.listeners.get('open') || []) fn({});
    }
  }

  const ctrl = connectRealmHubWs('s28', () => {}, {
    WebSocketImpl: MockSocket,
    pingIntervalMs: 0,
  });

  // Guest cannot subscribe to user:999 even while connecting
  assert.throws(
    () => ctrl.subscribe('user:999'),
    (err) => err.code === 'FORBIDDEN_WILDCARD_CHANNEL',
  );

  // Queue channel subscriptions during CONNECTING (readyState === 0)
  ctrl.subscribe('alliance:sumi');
  ctrl.subscribe('season:s28');
  assert.equal(createdSockets[0].sent.length, 0);

  // Upon open, queued subscriptions flush automatically
  createdSockets[0]._open();
  assert.equal(createdSockets[0].sent.length, 1);
  const flushed = JSON.parse(createdSockets[0].sent[0]);
  assert.equal(flushed.type, 'subscribe');
  assert.deepEqual(flushed.channels, ['alliance:sumi', 'season:s28']);

  ctrl.close();
});

test('Fix Round 1 (#2, #4, #5, #7, #10): Canvas2D renders LOD 1 stagger, 2.42x sprites + Mines, 1200x1200 scaling, 0-indexed lod & march dash', () => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevImg = globalThis.Image;

  const drawImages = [];
  const fillTexts = [];
  const marchDashes = [];
  const polyCenters = [];

  function makeCtx() {
    let curPathPts = [];
    let isDashed = false;
    return {
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      lineDashOffset: 0,
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      imageSmoothingEnabled: true,
      setTransform() {},
      save() {},
      restore() {},
      translate() {},
      clip() {},
      clearRect() {},
      fillRect() {},
      strokeRect() {},
      createImageData(w, h) {
        return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
      },
      putImageData() {},
      beginPath() { curPathPts = []; },
      closePath() {
        if (curPathPts.length === 6) {
          const sx = curPathPts.reduce((a, p) => a + p[0], 0) / 6;
          const sy = curPathPts.reduce((a, p) => a + p[1], 0) / 6;
          polyCenters.push({ sx, sy });
        }
      },
      moveTo(x, y) { curPathPts.push([x, y]); },
      lineTo(x, y) { curPathPts.push([x, y]); },
      quadraticCurveTo() {},
      arc() {},
      fill() {
        if (curPathPts.length === 4) {
          // 4-point diamond path (mine or keep crest)
          polyCenters.push({ diamond: true, x: curPathPts[0][0], y: curPathPts[0][1] });
        }
      },
      stroke() {
        if (isDashed && this.lineDashOffset !== undefined) {
          marchDashes.push(this.lineDashOffset);
        }
      },
      setLineDash(arr) { isDashed = Array.isArray(arr) && arr.length > 0; },
      measureText(txt) { return { width: String(txt || '').length * 6 }; },
      fillText(txt, x, y) { fillTexts.push({ txt: String(txt), x, y }); },
      drawImage(img, x, y, w, h) { drawImages.push({ img, x, y, w, h }); },
    };
  }

  function makeCanvas(w, h) {
    const c2d = makeCtx();
    return {
      width: w,
      height: h,
      clientWidth: w,
      clientHeight: h,
      classList: { add() {}, remove() {} },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: w, height: h }),
      getContext: () => c2d,
      addEventListener() {},
      removeEventListener() {},
    };
  }

  let rafCb = null;
  const loadedImages = [];
  class MockImage {
    constructor() {
      this.listeners = new Map();
      this.complete = false;
      this.naturalWidth = 0;
      loadedImages.push(this);
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    set src(val) {
      this._src = val;
      this.complete = true;
      this.naturalWidth = 256;
      for (const fn of this.listeners.get('load') || []) fn({});
    }
    get src() { return this._src; }
  }

  globalThis.window = {
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: false }),
    addEventListener() {},
    removeEventListener() {},
    requestAnimationFrame(fn) {
      rafCb = fn;
      return 1;
    },
    cancelAnimationFrame() { rafCb = null; },
  };
  globalThis.document = {
    createElement: () => makeCanvas(200, 200),
  };
  globalThis.Image = MockImage;

  try {
    const telemetryEvents = [];
    const mainCanvas = makeCanvas(900, 700);
    const miniCanvas = makeCanvas(160, 160);

    // Find a verified tile with hasMine === true & biomeId === 1 close to scaled Lang Trại (424, 736)
    let mineCoord = null;
    for (let r = 730; r <= 742 && !mineCoord; r += 1) {
      for (let q = 418; q <= 430 && !mineCoord; q += 1) {
        const t = getTileData(q, r, undefined, { WORLD_GRID_SIZE: 1200 });
        if (t.hasMine && t.biomeId === 1) mineCoord = { q, r };
      }
    }
    assert.ok(mineCoord, 'Expected at least one mine hex near scaled Lang Trại (424, 736)');

    const engine = createHexMapEngine(mainCanvas, miniCanvas, {
      worldSize: 1200,
      initialCenter: mineCoord,
      initialHexSize: 22,
      fogEnabled: false,
      reducedMotion: false,
      showDemoCitadel: false,
      onTelemetry: (t) => telemetryEvents.push(t),
    });

    engine.setWorldState({
      citadels: [{ center_q: 1180, center_r: 1180, level: 4, ownerLabel: 'FarEnemy' }],
      marches: [{ from: mineCoord, to: { q: mineCoord.q + 3, r: mineCoord.r }, q: mineCoord.q + 1, r: mineCoord.r }],
    });

    engine.start();
    if (rafCb) {
      const cb = rafCb;
      rafCb = null;
      cb(performance.now() + 16);
    }

    // 1. Telemetry emits 0-indexed lod === 0
    assert.equal(telemetryEvents.length > 0, true);
    assert.equal(telemetryEvents[0].lod, 0);

    // 2. Top-Down sprites scaled to drawRad * 2.42 & Mine diamond still rendered even when sprite loaded
    const spriteDraws = drawImages.filter((d) => d.img instanceof MockImage);
    assert.equal(spriteDraws.length > 0, true);
    const expectedSprSize = 22 * 1.002 * 2.42;
    assert.ok(Math.abs(spriteDraws[0].w - expectedSprSize) < 0.05);
    assert.equal(polyCenters.some((p) => p.diamond === true), true, 'Mine diamond must render with Top-Down sprite');

    // 3. 1200x1200 city scaling: Lang Trại Thành at (318 * 4/3 = 424, 552 * 4/3 = 736) appears, off-screen citadel FarEnemy is culled
    assert.equal(fillTexts.some((t) => t.txt.includes('Lang Trại Thành')), true);
    assert.equal(fillTexts.some((t) => t.txt.includes('FarEnemy')), false);

    // 4. March dash offset animates when simClock advances
    if (rafCb) {
      const cb2 = rafCb;
      rafCb = null;
      cb2(performance.now() + 40);
    }
    assert.equal(marchDashes.some((off) => off < 0), true);

    // 5. LOD 1 staggered macro-hex spacing check (hexSize = 12)
    polyCenters.length = 0;
    engine.setZoom(12);
    if (rafCb) {
      const cb3 = rafCb;
      rafCb = null;
      cb3(performance.now() + 56);
    }
    assert.equal(telemetryEvents[telemetryEvents.length - 1].lod, 1);

    const winLod1 = computeVisibleHexWindow({
      ...engine.getCameraState(),
      width: 900,
      height: 700,
      worldSize: 1200,
    });
    const macroStep = winLod1.renderStep;
    const hexCenters = polyCenters.filter((p) => !p.diamond);
    assert.equal(hexCenters.length > 4, true);

    // Group centers by y-row and verify exact horizontal spacing & odd macroRow stagger
    const rowsByY = new Map();
    for (const pt of hexCenters) {
      const key = Math.round(pt.sy * 10);
      if (!rowsByY.has(key)) rowsByY.set(key, []);
      rowsByY.get(key).push(pt.sx);
    }
    const sortedRows = [...rowsByY.entries()].sort((a, b) => a[0] - b[0]);
    assert.equal(sortedRows.length >= 2, true);
    const row0Xs = sortedRows[0][1].sort((a, b) => a - b);
    const row1Xs = sortedRows[1][1].sort((a, b) => a - b);
    const expectedDx = Math.sqrt(3) * 12 * macroStep;
    const expectedDy = 1.5 * 12 * macroStep;
    assert.ok(Math.abs((row0Xs[1] - row0Xs[0]) - expectedDx) < 0.1);
    assert.ok(Math.abs(((sortedRows[1][0] - sortedRows[0][0]) / 10) - expectedDy) < 0.2);
    const dxBetweenRows = Math.abs(row1Xs[0] - row0Xs[0]) % expectedDx;
    assert.ok(Math.abs(dxBetweenRows - expectedDx * 0.5) < 0.2);

    engine.destroy();
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.Image = prevImg;
  }
});

function insidePointyHexForTest(px, py, cx, cy, rad) {
  const dx = Math.abs(px - cx);
  const dy = Math.abs(py - cy);
  if (dx > rad * Math.sqrt(3) * 0.5 + 1e-6) return false;
  if (dy > rad + 1e-6) return false;
  return dy <= rad - dx / Math.sqrt(3) + 1e-6;
}

test('Fix Round 2 (#1): renderStep & lod are camera-invariant across 50 pan positions and desktop 1092x836@22 is true 1x1 LOD 0', () => {
  const html = fs.readFileSync('sumi-realm/index.html', 'utf8');
  assert.equal(html.includes('id="jumpCapital"'), false);
  assert.equal(html.includes('id="jumpCitadel"'), false);
  assert.equal(html.includes('id="jumpElf"'), false);
  assert.equal(html.includes('id="sfxToggleBtn"'), true);
  assert.equal(html.includes('id="resourceHudBar"'), true);
  assert.equal(html.includes('Mê Cung'), true);
  assert.equal(/\bSlime\b|Tempest|Veldora|Rimuru/i.test(html), false);
  assert.match(html, /\.\/src\/app\.js\?v=\d+/);

  // Desktop canvas 1092x836 @ hexSize=22 -> true 1x1 LOD 0
  const desktopWin = computeVisibleHexWindow({ camX: 779, camY: 675, hexSize: 22, width: 1092, height: 836, worldSize: 900 });
  assert.equal(desktopWin.lod, 0);
  assert.equal(desktopWin.renderStep, 1);
  assert.equal(desktopWin.estimatedHexCount > 0 && desktopWin.estimatedHexCount <= 900, true);

  // Camera invariance across 50 pan positions on fixed zooms & viewports
  const viewports = [
    [1440, 900],
    [1092, 836],
    [1920, 1080],
    [2560, 1440],
  ];
  const zooms = [8.4, 10.7, 12.9, 18.0, 22.6, 27.3];
  for (const [width, height] of viewports) {
    for (const hexSize of zooms) {
      const steps = new Set();
      const lods = new Set();
      for (let i = 0; i < 50; i += 1) {
        const camX = 350 + i * 19.37;
        const camY = 350 + (i % 13) * 41.83;
        const win = computeVisibleHexWindow({ camX, camY, hexSize, width, height, worldSize: 900 });
        steps.add(win.renderStep);
        lods.add(win.lod);
        assert.equal(win.estimatedHexCount > 0 && win.estimatedHexCount <= 900, true);
        if (win.renderStep >= 2) {
          assert.equal(win.lod, 1, `Expected truthful lod=1 when renderStep=${win.renderStep}`);
          const macroCols = Math.floor((win.qEnd - win.qStart) / win.renderStep) + 1;
          const macroRows = Math.floor((win.rEnd - win.rStart) / win.renderStep) + 1;
          assert.equal(macroCols * macroRows <= 900, true, `Macro grid overflow ${macroCols * macroRows} on ${width}x${height}@${hexSize}`);
        } else if (win.renderStep === 1) {
          assert.equal(win.lod, 0);
        }
      }
      assert.equal(steps.size, 1, `Panning oscillated renderStep on ${width}x${height}@${hexSize}: ${[...steps]}`);
      assert.equal(lods.size, 1, `Panning oscillated lod on ${width}x${height}@${hexSize}: ${[...lods]}`);
    }
  }
});

test('Fix Round 2 (#2): LOD 1 macro-hex bounds (hexSize=8 on 1440x900 & 1920x1080) & LOD 0 (1092x836@22) cover all 4 edges with zero gaps', () => {
  const SQRT3 = Math.sqrt(3);
  const cases = [
    { width: 1440, height: 900, hexSize: 8, expectedStep: 4, expectedLod: 1 },
    { width: 1920, height: 1080, hexSize: 8, expectedStep: 5, expectedLod: 1 },
    { width: 1092, height: 836, hexSize: 22, expectedStep: 1, expectedLod: 0 },
  ];

  for (const cfg of cases) {
    const { width, height, hexSize, expectedStep, expectedLod } = cfg;
    const camX = 779.42;
    const camY = 675.25;
    const win = computeVisibleHexWindow({ camX, camY, hexSize, width, height, worldSize: 900 });
    assert.equal(win.lod, expectedLod);
    assert.equal(win.renderStep, expectedStep);

    const step = win.renderStep;
    const rad = hexSize * step * (step >= 2 ? 1.005 : 1.002);
    const hexCenters = [];
    let minSx = Infinity;
    let maxSx = -Infinity;
    let minSy = Infinity;
    let maxSy = -Infinity;

    for (let r = win.rStart; r <= win.rEnd; r += step) {
      const macroRow = step === 1 ? r : Math.floor(r / step);
      const stagger = step === 1 ? 0.5 * (r & 1) : 0.5 * step * (macroRow & 1);
      for (let q = win.qStart; q <= win.qEnd; q += step) {
        const sx = width * 0.5 + (SQRT3 * (q + stagger) - camX) * hexSize;
        const sy = height * 0.5 + (1.5 * r - camY) * hexSize;
        hexCenters.push([sx, sy]);
        if (sx < minSx) minSx = sx;
        if (sx > maxSx) maxSx = sx;
        if (sy < minSy) minSy = sy;
        if (sy > maxSy) maxSy = sy;
      }
    }

    assert.equal(minSx <= 0, true, `Leftmost center ${minSx} on ${width}x${height}@${hexSize}`);
    assert.equal(maxSx >= width, true, `Rightmost center ${maxSx} < ${width} on ${width}x${height}@${hexSize}`);
    assert.equal(minSy <= 0, true, `Topmost center ${minSy} on ${width}x${height}@${hexSize}`);
    assert.equal(maxSy >= height, true, `Bottommost center ${maxSy} < ${height} on ${width}x${height}@${hexSize}`);

    for (let x = 0; x <= width; x += 6) {
      assert.equal(hexCenters.some(([cx, cy]) => insidePointyHexForTest(x, 0, cx, cy, rad)), true, `Top edge gap at x=${x}`);
      assert.equal(hexCenters.some(([cx, cy]) => insidePointyHexForTest(x, height, cx, cy, rad)), true, `Bottom edge gap at x=${x}`);
    }
    for (let y = 0; y <= height; y += 6) {
      assert.equal(hexCenters.some(([cx, cy]) => insidePointyHexForTest(0, y, cx, cy, rad)), true, `Left edge gap at y=${y}`);
      assert.equal(hexCenters.some(([cx, cy]) => insidePointyHexForTest(width, y, cx, cy, rad)), true, `Right edge gap at y=${y}`);
    }
  }
});

test('Fix Round 2 (#3): wsClient flushes CONNECTING subscribe BEFORE open status; Trade overlay fog=0 dims at 0.44 and LOD 1 skips sprites', () => {
  // 1. wsClient flush order check
  const timeline = [];
  const sockets = [];
  class OrderedSocket {
    constructor() {
      this.readyState = 0;
      this.listeners = new Map();
      sockets.push(this);
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    send(msg) {
      timeline.push({ kind: 'send', data: JSON.parse(msg) });
    }
    close() {
      this.readyState = 3;
    }
    _open() {
      this.readyState = 1;
      for (const fn of this.listeners.get('open') || []) fn({});
    }
  }

  const ctrl = connectRealmHubWs('s28', () => {}, {
    WebSocketImpl: OrderedSocket,
    pingIntervalMs: 0,
    onStatusChange: (status) => timeline.push({ kind: 'status', status }),
  });
  ctrl.subscribe('alliance:sumi');
  sockets[0]._open();
  const sendIdx = timeline.findIndex((e) => e.kind === 'send' && e.data.type === 'subscribe');
  const openIdx = timeline.findIndex((e) => e.kind === 'status' && e.status === 'open');
  assert.equal(sendIdx !== -1 && openIdx !== -1 && sendIdx < openIdx, true, 'subscribe flush must happen BEFORE open status');
  ctrl.close();

  // 2. Canvas2D check: LOD 1 macro-hexes NEVER draw sprites; Trade mode fog=0 dims at 0.44
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevImg = globalThis.Image;

  const fillsSeen = [];
  const spriteDraws = [];
  let rafCb = null;

  function makeCtx() {
    return {
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      setTransform() {},
      save() {},
      restore() {},
      clip() {},
      clearRect() {},
      fillRect() {},
      strokeRect() {},
      createImageData(w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; },
      putImageData() {},
      beginPath() {},
      closePath() {},
      moveTo() {},
      lineTo() {},
      quadraticCurveTo() {},
      arc() {},
      fill() { fillsSeen.push(String(this.fillStyle)); },
      stroke() {},
      setLineDash() {},
      measureText() { return { width: 10 }; },
      fillText() {},
      drawImage(img) { if (img instanceof MockSpriteImage) spriteDraws.push(img); },
    };
  }
  function makeCanvas(w, h) {
    const c2d = makeCtx();
    return {
      width: w,
      height: h,
      clientWidth: w,
      clientHeight: h,
      classList: { add() {}, remove() {} },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: w, height: h }),
      getContext: () => c2d,
      addEventListener() {},
      removeEventListener() {},
    };
  }
  class MockSpriteImage {
    constructor() {
      this.listeners = new Map();
      this.complete = false;
      this.naturalWidth = 0;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    set src(val) {
      this._src = val;
      this.complete = true;
      this.naturalWidth = 256;
      for (const fn of this.listeners.get('load') || []) fn({});
    }
  }

  globalThis.window = {
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: false }),
    addEventListener() {},
    removeEventListener() {},
    requestAnimationFrame(fn) { rafCb = fn; return 1; },
    cancelAnimationFrame() { rafCb = null; },
  };
  globalThis.document = { createElement: () => makeCanvas(200, 200) };
  globalThis.Image = MockSpriteImage;

  try {
    // Empty desert/tundra spot far from Imperial Capital / cities -> Fog 0
    const mainCanvas = makeCanvas(1440, 900);
    const engine = createHexMapEngine(mainCanvas, makeCanvas(160, 160), {
      initialCenter: { q: 80, r: 80 },
      initialHexSize: 22, // 1440x900@22 -> LOD 1, step=2 (must NOT draw sprites!)
      fogEnabled: true,
      showDemoCitadel: false,
    });
    engine.setOverlay('terrain');
    engine.start();
    if (rafCb) {
      const cb = rafCb;
      rafCb = null;
      cb(performance.now() + 16);
    }
    assert.equal(spriteDraws.length, 0, 'LOD 1 macro-hexes on 1440x900@22 must not stretch Top-Down sprites');

    // Switch to Trade overlay -> Fog 0 tiles dim with rgba(12, 15, 24, 0.44)
    fillsSeen.length = 0;
    engine.setOverlay('trade');
    if (rafCb) {
      const cb2 = rafCb;
      rafCb = null;
      cb2(performance.now() + 32);
    }
    assert.equal(fillsSeen.includes('rgba(12, 15, 24, 0.44)'), true, 'Trade overlay Fog 0 should dim with 0.44 alpha');

    engine.destroy();
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.Image = prevImg;
  }
});

test('Task 9 Part B: real Codex sprites (Capital, Citadel, Trade City, Mine, Watchtower, Army) + raised hex border toggle', () => {
  assert.equal(resolveRealmSpriteUrl(''), null);
  assert.equal(resolveRealmSpriteUrl('unknown_prefix_item'), null);
  assert.equal(
    resolveRealmSpriteUrl('vg_capital_thien_do', 'https://cdn.thodong.com/'),
    'https://cdn.thodong.com/assets/realm/biomes/vg_capital_thien_do.webp',
  );
  assert.equal(RAW_ID_TO_CODEX_ID.raw_16_khoang_tho_linh_thach, 'vg_raw_16_khoang_linh_thach');

  // Headless mode exposes hexGridStyle & setHexGridStyle
  const headless = createHexMapEngine(null, null);
  assert.equal(headless.getState().hexGridStyle, 'raised');
  headless.setHexGridStyle('subtle');
  assert.equal(headless.getState().hexGridStyle, 'subtle');
  headless.setHexGridStyle('off');
  assert.equal(headless.getState().hexGridStyle, 'off');
  headless.setHexGridStyle('invalid_mode');
  assert.equal(headless.getState().hexGridStyle, 'raised');
  headless.destroy();

  // index.html exposes compact #cycleHexGridBtn + #hexGridBadge + #inspBiomeThumb + #quickDrawerBar + zero left dock
  const html = fs.readFileSync('sumi-realm/index.html', 'utf8');
  assert.equal(html.includes('id="cycleHexGridBtn"'), true);
  assert.equal(html.includes('id="hexGridBadge"'), true);
  assert.equal(html.includes('id="inspBiomeThumb"'), true);
  assert.equal(html.includes('id="quickDrawerBar"'), true);
  assert.equal(html.includes('id="closeDrawerBtn"'), true);
  assert.equal(html.includes('id="tacticalDock"'), false);

  // Canvas2D check: raised/subtle/off borders + Codex sprites rendered with contact shadows
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevImg = globalThis.Image;

  const strokesSeen = [];
  const drawnUrls = [];
  let rafCb = null;

  function makeCtx() {
    return {
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      lineDashOffset: 0,
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      imageSmoothingEnabled: true,
      setTransform() {},
      save() {},
      restore() {},
      translate() {},
      scale() {},
      clip() {},
      clearRect() {},
      fillRect() {},
      strokeRect() {},
      createRadialGradient() {
        return { addColorStop() {} };
      },
      createImageData(w, h) {
        return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
      },
      putImageData() {},
      beginPath() {},
      closePath() {},
      moveTo() {},
      lineTo() {},
      quadraticCurveTo() {},
      arc() {},
      fill() {},
      stroke() {
        strokesSeen.push(String(this.strokeStyle));
      },
      setLineDash() {},
      measureText(txt) { return { width: String(txt || '').length * 6 }; },
      fillText() {},
      drawImage(img) {
        if (img instanceof MockCodexImage && img.src) {
          drawnUrls.push(img.src);
        }
      },
    };
  }
  function makeCanvas(w, h) {
    const c2d = makeCtx();
    return {
      width: w,
      height: h,
      clientWidth: w,
      clientHeight: h,
      classList: { add() {}, remove() {} },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: w, height: h }),
      getContext: () => c2d,
      addEventListener() {},
      removeEventListener() {},
    };
  }
  class MockCodexImage {
    constructor() {
      this.listeners = new Map();
      this.complete = false;
      this.naturalWidth = 0;
      this._src = '';
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    set src(val) {
      this._src = val;
      this.complete = true;
      this.naturalWidth = 256;
      for (const fn of this.listeners.get('load') || []) fn({});
    }
    get src() { return this._src; }
  }

  globalThis.window = {
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: false }),
    addEventListener() {},
    removeEventListener() {},
    requestAnimationFrame(fn) { rafCb = fn; return 1; },
    cancelAnimationFrame() { rafCb = null; },
  };
  globalThis.document = { createElement: () => makeCanvas(200, 200) };
  globalThis.Image = MockCodexImage;

  try {
    const mainCanvas = makeCanvas(1092, 836);
    const engine = createHexMapEngine(mainCanvas, makeCanvas(160, 160), {
      initialCenter: { q: 306, r: 555 },
      initialHexSize: 22,
      fogEnabled: false,
      reducedMotion: true,
      showDemoCitadel: false,
    });

    engine.setWorldState({
      myCitadel: { center_q: 296, center_r: 558, level: 3, ownerLabel: 'Thanh Thảo Thành' },
      watchtowers: [{ q: 292, r: 555 }],
      marches: [
        { from: { q: 296, r: 558 }, to: { q: 308, r: 550 }, q: 302, r: 554, leadUnit: 'cavalry' },
        { from: { q: 296, r: 558 }, to: { q: 318, r: 552 }, q: 306, r: 554, leadUnit: 'wagon' },
      ],
    });

    // Frame 1 registers sprite Images; Frame 2 draws cached ready sprites
    engine.start();
    if (rafCb) { const cb = rafCb; rafCb = null; cb(performance.now() + 16); }
    engine.setHexGridStyle('raised');
    if (rafCb) { const cb2 = rafCb; rafCb = null; cb2(performance.now() + 32); }

    assert.equal(strokesSeen.includes('rgba(8, 10, 14, 0.24)'), true, 'Raised mode outer crevice stroke');
    assert.equal(strokesSeen.includes('rgba(255, 248, 226, 0.10)'), true, 'Raised mode inner highlight bevel');
    assert.equal(drawnUrls.some((u) => u.endsWith('/vg_bld_thanh_lv4.webp')), true, 'Citadel Lv.4 sprite');
    assert.equal(drawnUrls.some((u) => u.endsWith('/vg_bld_thanh_thuong.webp')), true, 'Regional city Lang Trại (318, 552) sprite');
    assert.equal(drawnUrls.some((u) => u.endsWith('/vg_bld_thap_trinh_sat.webp')), true, 'Watchtower sprite');
    assert.equal(drawnUrls.some((u) => u.endsWith('/vg_unit_ky_binh.webp')), true, 'Cavalry march sprite');
    assert.equal(drawnUrls.some((u) => u.endsWith('/vg_unit_xe_tho.webp')), true, 'Wagon march sprite');
    assert.equal(drawnUrls.some((u) => /\/vg_raw_[a-z0-9_]+\.webp$/.test(u)), true, 'Mine resource sprite');

    // Subtle mode check
    strokesSeen.length = 0;
    engine.setHexGridStyle('subtle');
    if (rafCb) { const cb3 = rafCb; rafCb = null; cb3(performance.now() + 48); }
    assert.equal(strokesSeen.includes('rgba(10, 12, 16, 0.14)'), true, 'Subtle mode border stroke');
    assert.equal(strokesSeen.includes('rgba(255, 248, 226, 0.10)'), false, 'Subtle mode omits bevel');

    // Off mode omits tile borders while keeping selected hex highlight #F5D77A
    strokesSeen.length = 0;
    engine.setHexGridStyle('off');
    if (rafCb) { const cb4 = rafCb; rafCb = null; cb4(performance.now() + 64); }
    assert.equal(strokesSeen.includes('rgba(8, 10, 14, 0.24)'), false, 'Off mode omits outer border');
    assert.equal(strokesSeen.includes('rgba(10, 12, 16, 0.14)'), false, 'Off mode omits subtle border');
    assert.equal(strokesSeen.includes('#F5D77A'), true, 'Off mode keeps selected hex outline');

    // Imperial Capital (450, 450) renders vg_capital_thien_do sprite
    drawnUrls.length = 0;
    engine.flyToHex(450, 450, 22);
    if (rafCb) { const cb5 = rafCb; rafCb = null; cb5(performance.now() + 80); }
    if (rafCb) { const cb6 = rafCb; rafCb = null; cb6(performance.now() + 96); }
    assert.equal(drawnUrls.some((u) => u.endsWith('/vg_capital_thien_do.webp')), true, 'Imperial Capital sprite');

    engine.destroy();
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.Image = prevImg;
  }
});

test('Fix Round 1 (Task 9): Capital 30° flat-top ring, offline diamond fallback, below-sprite nameplates, and deferred post-hex mines', () => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevImg = globalThis.Image;

  const events = [];
  const labelDraws = [];
  const arcsSeen = [];
  const closedPolys = [];
  let currentPathPts = [];
  let rafCb = null;

  function makeCtx() {
    return {
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      lineDashOffset: 0,
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      imageSmoothingEnabled: true,
      setTransform() {},
      save() {},
      restore() {},
      translate() {},
      scale() {},
      clip() {},
      clearRect() {},
      fillRect() {},
      strokeRect() {},
      createRadialGradient() { return { addColorStop() {} }; },
      createImageData(w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; },
      putImageData() {},
      beginPath() { currentPathPts = []; },
      moveTo(x, y) { currentPathPts.push({ x, y }); },
      lineTo(x, y) { currentPathPts.push({ x, y }); },
      quadraticCurveTo() {},
      closePath() {
        if (currentPathPts.length >= 4) {
          closedPolys.push({
            pts: currentPathPts.slice(),
            fillStyle: String(this.fillStyle),
          });
        }
      },
      arc(x, y, r) {
        arcsSeen.push({ x, y, r, strokeStyle: String(this.strokeStyle), fillStyle: String(this.fillStyle) });
      },
      fill() {
        if (currentPathPts.length === 4) {
          closedPolys.push({ pts: currentPathPts.slice(), fillStyle: String(this.fillStyle), filled: true });
        }
      },
      stroke() {
        events.push({ kind: 'stroke', strokeStyle: String(this.strokeStyle), pts: currentPathPts.slice() });
      },
      setLineDash() {},
      measureText(txt) { return { width: String(txt || '').length * 6 }; },
      fillText(txt, x, y) { labelDraws.push({ txt: String(txt), x, y }); },
      drawImage(img) {
        if (img && img.src) {
          events.push({ kind: 'image', src: img.src });
        }
      },
    };
  }
  function makeCanvas(w, h) {
    const c2d = makeCtx();
    return {
      width: w,
      height: h,
      clientWidth: w,
      clientHeight: h,
      classList: { add() {}, remove() {} },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: w, height: h }),
      getContext: () => c2d,
      addEventListener() {},
      removeEventListener() {},
    };
  }
  class SyncCodexImage {
    constructor() {
      this.listeners = new Map();
      this.complete = false;
      this.naturalWidth = 0;
      this._src = '';
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    set src(val) {
      this._src = val;
      this.complete = true;
      this.naturalWidth = 256;
      for (const fn of this.listeners.get('load') || []) fn({});
    }
    get src() { return this._src; }
  }

  globalThis.window = {
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: false }),
    addEventListener() {},
    removeEventListener() {},
    requestAnimationFrame(fn) { rafCb = fn; return 1; },
    cancelAnimationFrame() { rafCb = null; },
  };
  globalThis.document = { createElement: () => makeCanvas(200, 200) };
  globalThis.Image = SyncCodexImage;

  try {
    // 1. Offline / pre-sprite Capital diamond fallback & 30° flat-top golden perimeter alignment
    const capCanvas = makeCanvas(1092, 836);
    const engine = createHexMapEngine(capCanvas, makeCanvas(160, 160), {
      initialCenter: { q: 450, r: 450 },
      initialHexSize: 22,
      fogEnabled: false,
      reducedMotion: true,
      showDemoCitadel: false,
    });
    engine.start();
    if (rafCb) { const cb1 = rafCb; rafCb = null; cb1(performance.now() + 16); }

    // Centered canvas => capS = (546, 418); radius = (7 + 0.56) * sqrt(3) * 22
    const expectedRingR = (CAPITAL_HEX_RADIUS + 0.56) * Math.sqrt(3) * 22;
    const capPerimeter = events.find(
      (e) => e.kind === 'stroke' && e.strokeStyle === 'rgba(245, 215, 122, 0.72)' && e.pts.length === 6,
    );
    assert.ok(capPerimeter, 'Expected 6-vertex Capital outer perimeter stroke');
    assert.ok(Math.abs((capPerimeter.pts[0].x - 546) - expectedRingR) < 0.05);
    assert.ok(Math.abs(capPerimeter.pts[0].y - 418) < 0.05);
    const eastGateDot = arcsSeen.find((a) => a.fillStyle === '#EBC374' && Math.abs((a.x - 546) - expectedRingR) < 0.05 && Math.abs(a.y - 418) < 0.05);
    assert.ok(eastGateDot, 'Expected East gate dot at flat-top 0° vertex');
    assert.equal(
      closedPolys.some((p) => p.fillStyle === '#FFF2B8' && p.pts.length === 4),
      true,
      'Expected crisp #FFF2B8 diamond emblem fallback when capSprite is not ready yet',
    );

    // Frame 2: Capital sprite renders & "Vạn Giới Thiên Đô" nameplate lies cleanly BELOW sprite
    labelDraws.length = 0;
    events.length = 0;
    if (rafCb) { const cb2 = rafCb; rafCb = null; cb2(performance.now() + 32); }
    assert.equal(events.some((e) => e.kind === 'image' && e.src.endsWith('/vg_capital_thien_do.webp')), true);
    const capLabel = labelDraws.find((l) => l.txt.includes('Vạn Giới Thiên Đô'));
    assert.ok(capLabel, 'Expected Vạn Giới Thiên Đô label');
    const expectedCapOffset = Math.max(22, Math.min(260, 22 * 6.2) * 0.48 + 12);
    assert.ok(Math.abs((capLabel.y - 418) - expectedCapOffset) < 0.2, `Capital label offset ${capLabel.y - 418} vs ${expectedCapOffset}`);

    // 2. Regional City nameplate below vg_bld_thanh_thuong + Deferred Mine post-hex pass
    events.length = 0;
    labelDraws.length = 0;
    engine.flyToHex(318, 552, 22);
    if (rafCb) { const cb3 = rafCb; rafCb = null; cb3(performance.now() + 48); }
    assert.ok(rafCb, 'Expected follow-up frame cb4 queued after Biome 1 sprites load');
    events.length = 0;
    labelDraws.length = 0;
    { const cb4 = rafCb; rafCb = null; cb4(performance.now() + 64); }

    const regLabel = labelDraws.find((l) => l.txt.includes('Lang Trại Thành'));
    assert.ok(regLabel, 'Expected Lang Trại Thành label');
    assert.ok(Math.abs((regLabel.y - 418) - 22 * 1.18) < 0.2, 'Regional City label must sit cleanly below sprite');

    let lastHexBorderIdx = -1;
    let firstMineSpriteIdx = Infinity;
    events.forEach((ev, idx) => {
      if (ev.kind === 'stroke' && ev.strokeStyle === 'rgba(8, 10, 14, 0.24)') {
        lastHexBorderIdx = idx;
      }
      if (ev.kind === 'image' && /\/vg_raw_[a-z0-9_]+\.webp$/.test(ev.src) && idx < firstMineSpriteIdx) {
        firstMineSpriteIdx = idx;
      }
    });
    assert.equal(lastHexBorderIdx >= 0, true);
    assert.equal(Number.isFinite(firstMineSpriteIdx), true);
    assert.equal(
      firstMineSpriteIdx > lastHexBorderIdx,
      true,
      `Mine sprites (${firstMineSpriteIdx}) must draw strictly AFTER all hex borders (${lastHexBorderIdx})`,
    );

    engine.destroy();
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.Image = prevImg;
  }
});

test('UX Overhaul: OVERVIEW_RES >= 400, ethereal mist over real tile art, crisp LOD 2 roads, owner labels at sz >= 6, triggerHexPulse, and right-click contextmenu', () => {
  const mapSrc = fs.readFileSync('sumi-realm/src/mapEngine.js', 'utf8');
  const resMatch = mapSrc.match(/const\s+OVERVIEW_RES\s*=\s*(\d+)/);
  assert.ok(resMatch, 'OVERVIEW_RES constant must be declared');
  assert.equal(Number(resMatch[1]) >= 400, true, `Expected OVERVIEW_RES >= 400, got ${resMatch[1]}`);

  const headless = createHexMapEngine(null, null);
  assert.equal(typeof headless.triggerHexPulse, 'function');
  headless.triggerHexPulse(203, 552);
  headless.destroy();

  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevImg = globalThis.Image;
  const labelDraws = [];
  const selectedEvents = [];
  const strokeEvents = [];
  const fillEvents = [];
  const canvasListeners = new Map();
  let rafCb = null;

  class SyncTileImage {
    constructor() {
      this.listeners = new Map();
      this._src = '';
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    set src(val) {
      this._src = val;
      for (const fn of this.listeners.get('load') || []) fn({});
    }
    get src() { return this._src; }
  }

  function makeCtx() {
    return {
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      lineDashOffset: 0,
      globalAlpha: 1,
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      imageSmoothingEnabled: true,
      imageSmoothingQuality: 'high',
      setTransform() {},
      save() {},
      restore() {},
      translate() {},
      scale() {},
      clip() {},
      clearRect() {},
      fillRect() {},
      strokeRect() {},
      createRadialGradient() { return { addColorStop() {} }; },
      createImageData(w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; },
      putImageData() {},
      beginPath() {},
      moveTo() {},
      lineTo() {},
      quadraticCurveTo() {},
      closePath() {},
      arc() {},
      fill() { fillEvents.push(String(this.fillStyle)); },
      stroke() { strokeEvents.push({ strokeStyle: String(this.strokeStyle) }); },
      setLineDash() {},
      measureText(txt) { return { width: String(txt || '').length * 6 }; },
      fillText(txt, x, y) { labelDraws.push({ txt: String(txt), x, y }); },
      drawImage() {},
    };
  }
  function makeCanvas(w, h, trackListeners = false) {
    const c2d = makeCtx();
    return {
      width: w,
      height: h,
      clientWidth: w,
      clientHeight: h,
      classList: { add() {}, remove() {} },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: w, height: h }),
      getContext: () => c2d,
      addEventListener(type, fn) {
        if (!trackListeners) return;
        if (!canvasListeners.has(type)) canvasListeners.set(type, new Set());
        canvasListeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        if (!trackListeners) return;
        canvasListeners.get(type)?.delete(fn);
      },
    };
  }

  globalThis.window = {
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: false }),
    addEventListener() {},
    removeEventListener() {},
    requestAnimationFrame(fn) { rafCb = fn; return 1; },
    cancelAnimationFrame() { rafCb = null; },
  };
  globalThis.document = { createElement: () => makeCanvas(450, 450, false) };
  globalThis.Image = SyncTileImage;

  try {
    const mainCanvas = makeCanvas(1092, 836, true);
    const engine = createHexMapEngine(mainCanvas, makeCanvas(160, 160, false), {
      initialCenter: { q: 203, r: 552 },
      initialHexSize: 7,
      fogEnabled: true,
      reducedMotion: true,
      showDemoCitadel: false,
      onSelectHex: (info) => selectedEvents.push(info),
    });

    engine.setWorldState({
      myCitadel: {
        citadel_id: 'cit_fuyumi',
        center_q: 203,
        center_r: 552,
        level: 3,
        ownerName: 'Fuyumi',
        name: 'Thành Fuyumi',
        def_power: 465,
      },
      citadels: [
        { citadel_id: 'cit_rival', center_q: 220, center_r: 552, level: 2, ownerName: 'Hắc Long', name: 'Thành Hắc Long', def_power: 375 },
      ],
    });
    engine.start();
    if (rafCb) { const cb = rafCb; rafCb = null; cb(performance.now() + 16); }

    assert.equal(labelDraws.some((l) => l.txt.includes('Fuyumi') && l.txt.includes('Lv.3 (7 Ô)')), true);
    assert.equal(strokeEvents.some((s) => s.strokeStyle.includes('217, 168, 78')), true);

    fillEvents.length = 0;
    engine.flyToHex(120, 760, 22);
    if (rafCb) { const cbFog = rafCb; rafCb = null; cbFog(performance.now() + 32); }
    assert.equal(fillEvents.includes('rgba(234, 241, 250, 0.64)'), true, 'Expected dense floating white cloud shroud on fog === 0');

    engine.flyToHex(203, 552, 22);
    const ownHit = selectedEvents[selectedEvents.length - 1];
    assert.equal(ownHit.citadelCell?.isMine, true);
    assert.equal(ownHit.citadelCell?.ownerName, 'Fuyumi');
    assert.equal(ownHit.citadelCell?.defPower, 465);

    engine.flyToHex(220, 552, 22);
    const rivalHit = selectedEvents[selectedEvents.length - 1];
    assert.equal(rivalHit.citadelCell?.isMine, false);
    assert.equal(rivalHit.citadelCell?.ownerName, 'Hắc Long');

    engine.flyToHex(318, 552, 22);
    const cityHit = selectedEvents[selectedEvents.length - 1];
    assert.equal(cityHit.regionalCity?.biomeId, 1);
    assert.equal(cityHit.regionalCity?.name, 'Lang Trại Thành');

    engine.flyToHex(450, 450, 22);
    const capHit = selectedEvents[selectedEvents.length - 1];
    assert.equal(capHit.regionalCity?.isCapital, true);
    assert.equal(capHit.regionalCity?.biomeId, 0);

    const ctxHandlers = [...(canvasListeners.get('contextmenu') || [])];
    assert.equal(ctxHandlers.length, 1);
    let prevented = false;
    ctxHandlers[0]({ clientX: 546, clientY: 418, preventDefault() { prevented = true; } });
    assert.equal(prevented, true);
    const ctxHit = selectedEvents[selectedEvents.length - 1];
    assert.equal(ctxHit.trigger, 'contextmenu');
    assert.equal(ctxHit.screenX, 546);
    assert.equal(ctxHit.screenY, 418);

    engine.triggerHexPulse(203, 552);
    if (rafCb) { const cb2 = rafCb; rafCb = null; cb2(performance.now() + 48); }

    engine.destroy();
    assert.equal((canvasListeners.get('contextmenu') || new Set()).size, 0);
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.Image = prevImg;
  }
});

test('v2.8 Real-Time Movement: computeLiveMarchWorldPosition smoothly interpolates mid-flight and handles static fallback', () => {
  const startMs = Date.UTC(2026, 11, 15, 16, 0, 0);
  const endMs = startMs + 10 * 60_000;
  const march = {
    from: { q: 200, r: 500 },
    to: { q: 210, r: 500 },
    startedAt: new Date(startMs).toISOString(),
    etaAt: new Date(endMs).toISOString(),
  };
  const mid = computeLiveMarchWorldPosition(march, startMs + 5 * 60_000, 900);
  assert.equal(mid.hasLiveWindow, true);
  assert.equal(Math.abs(mid.progress - 0.5) < 0.001, true);
  assert.equal(mid.remainingMs, 5 * 60_000);
  assert.equal(mid.q >= 204 && mid.q <= 206, true);
  assert.equal(mid.r, 500);

  const staticFallback = computeLiveMarchWorldPosition({ q: 296, r: 558 }, startMs, 900);
  assert.equal(staticFallback.hasLiveWindow, false);
  assert.equal(staticFallback.q, 296);
  assert.equal(staticFallback.r, 558);
});
