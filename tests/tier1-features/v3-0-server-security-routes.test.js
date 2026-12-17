/**
 * tests/tier1-features/v3-0-server-security-routes.test.js
 * End-to-end regression suite for Ver 3.0 Server Routes, Security, Profile GET,
 * /api/pet/chat/generate proxy, V3.0 Hub Auth, Wave4 error image fallback, and LOW hygiene fixes.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import app, { __setCheckUpdateGateForTest, extractGateUserId } from '../../src/server.js';
import {
  getProfileData,
  __setSupabaseMockForProfile,
} from '../../src/services/profileService.js';
import {
  __resetPetBondTestStore,
  __getMemBondStore,
} from '../../src/services/petBondService.js';
import {
  __resetUpdateGateTestStore,
  markUserAckedInCache,
  clearUpdateGateCache,
} from '../../src/services/updateGateService.js';
import {
  __resetAiMentionTestStore,
} from '../../src/services/aiMentionService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..', '..');

const TEST_API_KEY = 'sumi-v30-sec-test-key-001';
const ACKED_UID = '910000000000000101';
const UNACKED_UID = '910000000000000102';
const RAW_UNICODE_PICTO_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]|\p{Extended_Pictographic}/u;

async function startEphemeralServer() {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    server,
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => {
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      server.close(resolve);
    }),
  };
}

function snapshotEnv(keys) {
  const snap = {};
  for (const k of keys) snap[k] = process.env[k];
  return snap;
}

function restoreEnv(snap) {
  for (const [k, v] of Object.entries(snap)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

test('1. POST /api/battle/simulate enforces x-api-key, rejects synthetic objects in production, and blocks unauth routes', async () => {
  const envSnap = snapshotEnv(['BACKEND_API_KEY', 'NODE_ENV', 'RENDER', 'REQUIRE_BACKEND_API_KEY', 'ALLOW_UNAUTH_LOCAL_TEST']);
  const srv = await startEphemeralServer();
  markUserAckedInCache(ACKED_UID);

  try {
    process.env.BACKEND_API_KEY = TEST_API_KEY;
    process.env.NODE_ENV = 'production';

    // Unauth POST /api/battle/simulate -> 401
    const unauthSim = await fetch(`${srv.baseUrl}/api/battle/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ attackerId: ACKED_UID, defenderId: 'pve_free', mode: 'pve_free' }),
    });
    assert.equal(unauthSim.status, 401);

    // Auth POST /api/battle/simulate with synthetic object in production -> 400 INVALID_COMBATANT_ID
    const syntheticSim = await fetch(`${srv.baseUrl}/api/battle/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_API_KEY },
      body: JSON.stringify({
        attackerId: { user_id: ACKED_UID, pet: { atk: 999999999 } },
        defenderId: 'pve_free',
        mode: 'pve_free',
      }),
    });
    assert.equal(syntheticSim.status, 400);
    const synJson = await syntheticSim.json();
    assert.equal(synJson.error, 'INVALID_COMBATANT_ID');

    // Unauth POST /api/battle/logs, GET /api/stones/stall/:userId, POST /api/stones/preview, GET /api/v30/*/hub/:userId -> 401
    for (const reqSpec of [
      { method: 'POST', path: '/api/battle/logs', body: { battleId: 'none' } },
      { method: 'GET', path: `/api/stones/stall/${ACKED_UID}` },
      { method: 'POST', path: '/api/stones/preview', body: { userId: ACKED_UID, tier: 'pham', slotIndex: 1 } },
      { method: 'GET', path: `/api/v30/truytinh/hub/${ACKED_UID}` },
      { method: 'GET', path: `/api/v30/batdiep/hub/${ACKED_UID}` },
      { method: 'GET', path: `/api/v30/thuongdoan/hub/${ACKED_UID}` },
      { method: 'GET', path: `/api/v30/tulong/hub/${ACKED_UID}` },
    ]) {
      const r = await fetch(`${srv.baseUrl}${reqSpec.path}`, {
        method: reqSpec.method,
        headers: { 'Content-Type': 'application/json' },
        ...(reqSpec.body ? { body: JSON.stringify(reqSpec.body) } : {}),
      });
      assert.equal(r.status, 401, `${reqSpec.method} ${reqSpec.path} must require x-api-key (got ${r.status})`);
    }
  } finally {
    clearUpdateGateCache(ACKED_UID);
    restoreEnv(envSnap);
    await srv.close();
  }
});

test('2. Fail-closed requireBackendApiKey returns 503 when BACKEND_API_KEY is unset in production (both server.js & v30EconomyRoutes.js)', async () => {
  const envSnap = snapshotEnv(['BACKEND_API_KEY', 'NODE_ENV', 'NODE_ROLE', 'RENDER', 'REQUIRE_BACKEND_API_KEY', 'ALLOW_UNAUTH_LOCAL_TEST']);
  const srv = await startEphemeralServer();

  try {
    delete process.env.BACKEND_API_KEY;
    delete process.env.ALLOW_UNAUTH_LOCAL_TEST;
    delete process.env.NODE_ROLE;
    delete process.env.REQUIRE_BACKEND_API_KEY;
    process.env.NODE_ENV = 'production';

    const rServer = await fetch(`${srv.baseUrl}/api/battle/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ attackerId: ACKED_UID, defenderId: 'pve_free' }),
    });
    assert.equal(rServer.status, 503);
    assert.equal(rServer.headers.get('cache-control'), 'no-store');
    const jServer = await rServer.json();
    assert.equal(jServer.error, 'BACKEND_API_KEY_NOT_CONFIGURED');

    const rV30 = await fetch(`${srv.baseUrl}/api/v30/truytinh/hub/${ACKED_UID}?bg=1`);
    assert.equal(rV30.status, 503);
    assert.equal(rV30.headers.get('cache-control'), 'no-store');
    const jV30 = await rV30.json();
    assert.equal(jV30.error, 'BACKEND_API_KEY_NOT_CONFIGURED');
    assert.equal(typeof jV30.title, 'string');
    assert.equal(typeof jV30.description, 'string');
    assert.equal(jV30.needs_update_ack, 'false');
    assert.equal(RAW_UNICODE_PICTO_RE.test(`${jV30.title} ${jV30.description}`), false);

    // Physical nodes (legacy/tuf) without REQUIRE_BACKEND_API_KEY=1 avoid failover outage until .env key is provisioned
    process.env.NODE_ROLE = 'legacy';
    const rLegacyNoFlag = await fetch(`${srv.baseUrl}/api/v30/truytinh/hub/${ACKED_UID}?bg=1`);
    const jLegacyNoFlag = await rLegacyNoFlag.json();
    assert.notEqual(jLegacyNoFlag.error, 'BACKEND_API_KEY_NOT_CONFIGURED');

    // Setting REQUIRE_BACKEND_API_KEY=1 enforces strict 503 even on physical nodes
    process.env.REQUIRE_BACKEND_API_KEY = '1';
    const rLegacyStrict = await fetch(`${srv.baseUrl}/api/v30/truytinh/hub/${ACKED_UID}?bg=1`);
    assert.equal(rLegacyStrict.status, 503);
  } finally {
    restoreEnv(envSnap);
    await srv.close();
  }
});

test('3. POST /api/pet/chat/generate proxies Gemini -> Flash-Preview -> ShopDonk cleanly & POST /api/pet/chat/save forwards petParts', async () => {
  const envSnap = snapshotEnv(['BACKEND_API_KEY', 'GEMINI_API_KEY', 'AI_OPENAI_API_KEY', 'AI_OPENAI_BASE_URL', 'AI_OPENAI_MODEL', 'NODE_ENV']);
  const origFetch = globalThis.fetch;
  const srv = await startEphemeralServer();
  markUserAckedInCache(ACKED_UID);

  try {
    process.env.BACKEND_API_KEY = TEST_API_KEY;
    process.env.GEMINI_API_KEY = 'fake-gemini-key-for-test';
    process.env.AI_OPENAI_API_KEY = 'fake-shopdonk-key-for-test';
    process.env.AI_OPENAI_BASE_URL = 'https://api.shopdonk.com/v1';
    process.env.AI_OPENAI_MODEL = 'gemini-4-hydrogen';

    // Unauth call rejected 401
    const unauthGen = await origFetch(`${srv.baseUrl}/api/pet/chat/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: ACKED_UID, userMessage: 'Chào bé!' }),
    });
    assert.equal(unauthGen.status, 401);

    // Primary Gemini 3.1-flash-lite fails 503 -> falls back to gemini-3-flash-preview cleanly
    const seenUrls = [];
    globalThis.fetch = async (url, init) => {
      const u = String(url);
      if (u.startsWith(srv.baseUrl)) return origFetch(url, init);
      seenUrls.push(u);
      // Key MUST be in header, never query string!
      assert.equal(u.includes('key='), false, 'GEMINI_API_KEY must NEVER be sent in URL query string');
      if (u.includes('gemini-3.1-flash-lite')) {
        return new Response('overloaded', { status: 503 });
      }
      if (u.includes('gemini-3-flash-preview')) {
        assert.equal(init?.headers?.['x-goog-api-key'], 'fake-gemini-key-for-test');
        return new Response(JSON.stringify({
          candidates: [{
            content: {
              role: 'model',
              parts: [
                { thought: true, text: 'internal thought should be stripped' },
                { text: '*Vẫy nhẹ đuôi hồ ly* "Chủ nhân về rồi sao?"' },
              ],
            },
          }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('unexpected', { status: 500 });
    };

    const genRes = await origFetch(`${srv.baseUrl}/api/pet/chat/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_API_KEY },
      body: JSON.stringify({
        userId: ACKED_UID,
        petId: 7,
        systemPrompt: 'Bạn là Tiểu Hồ Ly.',
        historyText: 'Chủ nhân: Hi',
        userMessage: 'Hôm nay thế nào?',
        temperature: 0.85,
        maxOutputTokens: 512,
      }),
    });
    assert.equal(genRes.status, 200);
    const genJson = await genRes.json();
    assert.equal(genJson.ok, true);
    assert.equal(genJson.success, true);
    assert.equal(genJson.text, '*Vẫy nhẹ đuôi hồ ly* "Chủ nhân về rồi sao?"');
    assert.deepEqual(genJson.parts, ['*Vẫy nhẹ đuôi hồ ly* "Chủ nhân về rồi sao?"']);
    assert.equal(genJson.model_used, 'gemini-3-flash-preview');
    assert.equal(genJson.candidates?.[0]?.content?.parts?.[0]?.text, genJson.text);
    assert.equal(seenUrls.length, 2);

    // Both Gemini models fail -> falls back to ShopDonk OpenAI-compatible gateway
    globalThis.fetch = async (url, init) => {
      const u = String(url);
      if (u.startsWith(srv.baseUrl)) return origFetch(url, init);
      if (u.includes('generativelanguage.googleapis.com')) {
        return new Response('rate limited', { status: 429 });
      }
      if (u.includes('api.shopdonk.com/v1/chat/completions')) {
        const parsed = JSON.parse(String(init?.body || '{}'));
        assert.equal(parsed.reasoning_effort, undefined, 'ShopDonk fallback must omit reasoning_effort');
        return new Response(JSON.stringify({
          model: 'gemini-4-hydrogen',
          choices: [{ message: { content: '*Nghiêng đầu* "Linh khí hôm nay rất an lành."' } }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('not found', { status: 404 });
    };

    const fallbackRes = await origFetch(`${srv.baseUrl}/api/pet/chat/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_API_KEY },
      body: JSON.stringify({
        userId: ACKED_UID,
        systemInstruction: { parts: [{ text: 'System prompt' }] },
        contents: [{ role: 'user', parts: [{ text: 'Chào bé' }] }],
      }),
    });
    assert.equal(fallbackRes.status, 200);
    const fbJson = await fallbackRes.json();
    assert.equal(fbJson.ok, true);
    assert.equal(fbJson.provider_used, 'openai_compat');
    assert.equal(fbJson.model_used, 'gemini-4-hydrogen');
    assert.equal(fbJson.parts[0], '*Nghiêng đầu* "Linh khí hôm nay rất an lành."');

    // POST /api/pet/chat/save forwards petParts multi-part array to petChatService
    __resetPetBondTestStore({
      [ACKED_UID]: {
        user_id: ACKED_UID,
        username: 'PetSaver',
        level: 30,
        linh_thach: 1000,
        pets: [{
          pet_id: 77,
          user_id: ACKED_UID,
          pet_type: 'hoa_ly_tinh_linh',
          pet_name: 'Hỏa Ly Tinh Linh',
          pet_rarity: 'Thần Thoại',
          is_active: true,
          status: 'ready',
          affection_points: 100,
          affection_tier: 1,
        }],
      },
    });

    const saveRes = await origFetch(`${srv.baseUrl}/api/pet/chat/save`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_API_KEY },
      body: JSON.stringify({
        userId: ACKED_UID,
        petId: 77,
        userMessage: 'Chào bé!',
        petReply: 'Phần 1',
        petParts: ['*Khẽ cười*', '"Phần một nè."', '"Phần hai nữa nhé!"'],
        usedAi: true,
      }),
    });
    assert.equal(saveRes.status, 200);
    const saveJson = await saveRes.json();
    assert.equal(saveJson.success, true);
    assert.ok(saveJson.pet_reply.includes('Phần hai nữa nhé!'), `petParts must be forwarded and joined, got: ${saveJson.pet_reply}`);
    const hist = __getMemBondStore().chatHistory.get(`${ACKED_UID}:77`) || [];
    assert.ok(hist.some((h) => h.role === 'assistant' && h.content.includes('Phần hai nữa nhé!')));
  } finally {
    globalThis.fetch = origFetch;
    __resetPetBondTestStore(null);
    clearUpdateGateCache(ACKED_UID);
    restoreEnv(envSnap);
    await srv.close();
  }
});

test('4. Retired gambling routes return 410 (200 on ?bg=1) with 0 Unicode; requireUpdateAck guards /api/tea/join (incl. guestUserId) & /api/luck/status/:userId', async () => {
  const envSnap = snapshotEnv(['BACKEND_API_KEY', 'NODE_ENV']);
  const srv = await startEphemeralServer();

  try {
    process.env.BACKEND_API_KEY = TEST_API_KEY;
    const seenGateUids = [];
    __setCheckUpdateGateForTest(async (uid) => {
      seenGateUids.push(uid);
      if (uid === UNACKED_UID) {
        return {
          blocked: true,
          payload: {
            success: false,
            status: 200,
            error: 'UPDATE_ACK_REQUIRED',
            color: '#f59e0b',
            needs_update_ack: 'true',
            update_required: 'true',
          },
        };
      }
      return { blocked: false };
    });

    assert.equal(extractGateUserId({ body: { guestUserId: UNACKED_UID } }), UNACKED_UID);

    for (const retiredPath of ['/api/minigame/slots', '/api/minigame/blackjack', '/api/minigame/crash']) {
      const r410 = await fetch(`${srv.baseUrl}${retiredPath}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_API_KEY },
        body: JSON.stringify({ userId: ACKED_UID, bet: 100 }),
      });
      assert.equal(r410.status, 410, `${retiredPath} must return HTTP 410`);
      const j410 = await r410.json();
      assert.equal(j410.retired, true);
      assert.equal(j410.error, 'MINIGAME_RETIRED');
      assert.equal(RAW_UNICODE_PICTO_RE.test(`${j410.title} ${j410.description}`), false);

      const rBg = await fetch(`${srv.baseUrl}${retiredPath}?bg=1`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_API_KEY },
        body: JSON.stringify({ userId: ACKED_UID, bet: 100 }),
      });
      assert.equal(rBg.status, 200, `${retiredPath}?bg=1 must return BotGhost-friendly HTTP 200`);
    }

    // requireUpdateAck on POST /api/tea/join with guestUserId
    const teaGate = await fetch(`${srv.baseUrl}/api/tea/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_API_KEY },
      body: JSON.stringify({ sessionKey: 'sess_test', guestUserId: UNACKED_UID }),
    });
    assert.equal(teaGate.status, 200);
    const teaJson = await teaGate.json();
    assert.equal(teaJson.needs_update_ack, 'true', 'POST /api/tea/join must block un-acked guestUserId via requireUpdateAck');

    // requireUpdateAck on GET /api/luck/status/:userId
    const luckGate = await fetch(`${srv.baseUrl}/api/luck/status/${UNACKED_UID}`);
    assert.equal(luckGate.status, 200);
    const luckJson = await luckGate.json();
    assert.equal(luckJson.needs_update_ack, 'true', 'GET /api/luck/status/:userId must enforce requireUpdateAck');
    assert.deepEqual(seenGateUids, [UNACKED_UID, UNACKED_UID]);
  } finally {
    __setCheckUpdateGateForTest(null);
    restoreEnv(envSnap);
    await srv.close();
  }
});

test('5. Unauthenticated GET /api/profile/:userId?username=... does NOT overwrite users.username in DB', async () => {
  const envSnap = snapshotEnv(['BACKEND_API_KEY', 'NODE_ENV']);
  const srv = await startEphemeralServer();
  const dbUpdates = [];
  const targetUid = '910000000000000199';

  const makeMockSb = () => ({
    from(table) {
      let action = 'select';
      let payload = null;
      const b = {
        select() { return b; },
        eq() { return b; },
        in() { return b; },
        order() { return b; },
        limit() { return b; },
        update(p) { action = 'update'; payload = p; return b; },
        maybeSingle() { return exec(true); },
        single() { return exec(true); },
        then(res, rej) { return exec(false).then(res, rej); },
      };
      async function exec(single) {
        if (action === 'update') {
          dbUpdates.push({ table, payload });
          return { data: null, error: null };
        }
        if (table === 'users') {
          const row = {
            user_id: targetUid,
            username: 'OriginalName',
            level: 10,
            exp: 50,
            linh_thach: 1000,
            avatar_url: 'assets/default_avatar.png',
          };
          return { data: single ? row : [row], error: null };
        }
        return { data: single ? null : [], error: null };
      }
      return b;
    },
  });

  try {
    process.env.BACKEND_API_KEY = TEST_API_KEY;
    __setSupabaseMockForProfile(makeMockSb());

    // Direct call default allow_db_persist=false -> 0 DB updates
    const p1 = await getProfileData(targetUid, { username: 'AttackerSpoof' });
    assert.equal(p1.username, 'AttackerSpoof');
    assert.equal(dbUpdates.length, 0, 'getProfileData without allow_db_persist must NOT persist username to DB');

    // Public unauthenticated HTTP GET -> 0 DB updates
    const rPub = await fetch(`${srv.baseUrl}/api/profile/${targetUid}?format=json&username=PublicSpoof`);
    assert.equal(rPub.status, 200);
    const jPub = await rPub.json();
    assert.equal(jPub.data.username, 'PublicSpoof');
    assert.equal(dbUpdates.length, 0, 'Unauthenticated GET /api/profile must NOT write username to DB');

    // Authenticated HTTP GET with valid x-api-key -> allowed to persist username to DB
    const rAuth = await fetch(`${srv.baseUrl}/api/profile/${targetUid}?format=json&username=VerifiedRename`, {
      headers: { 'x-api-key': TEST_API_KEY },
    });
    assert.equal(rAuth.status, 200);
    assert.equal(dbUpdates.length, 1, 'Authenticated GET /api/profile with valid x-api-key may persist username');
    assert.equal(dbUpdates[0].payload.username, 'VerifiedRename');
  } finally {
    __setSupabaseMockForProfile(null);
    restoreEnv(envSnap);
    await srv.close();
  }
});

test('6. LOW & Wave4 fixes: /health X-Node-Version, /api/ai/mention fallback_used, /api/ai/reset-memory ok/reply_content, Wave4 non-empty error image_url, read-only battle report & shutdown/cache wiring', async () => {
  const envSnap = snapshotEnv(['BACKEND_API_KEY', 'GEMINI_API_KEY', 'AI_OPENAI_API_KEY', 'NODE_ENV']);
  const origFetch = globalThis.fetch;
  const srv = await startEphemeralServer();

  try {
    process.env.BACKEND_API_KEY = TEST_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.AI_OPENAI_API_KEY;
    __resetAiMentionTestStore({ messages: [], memories: {} });

    // /health emits X-Node-Version
    const hRes = await origFetch(`${srv.baseUrl}/health`);
    assert.equal(hRes.status, 200);
    const nodeVer = hRes.headers.get('x-node-version');
    assert.ok(nodeVer && nodeVer.includes('3.0-'), `Expected X-Node-Version header, got ${nodeVer}`);

    // /api/ai/mention forwards fallback_used
    const aiRes = await origFetch(`${srv.baseUrl}/api/ai/mention`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_API_KEY },
      body: JSON.stringify({
        userId: ACKED_UID,
        channelId: 'ch_sec_test',
        message: '<@916469360401453067> chào bé',
      }),
    });
    assert.equal(aiRes.status, 200);
    const aiJson = await aiRes.json();
    assert.equal(typeof aiJson.fallback_used, 'boolean');

    // /api/ai/reset-memory includes ok & reply_content
    const rstRes = await origFetch(`${srv.baseUrl}/api/ai/reset-memory`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': TEST_API_KEY },
      body: JSON.stringify({ userId: ACKED_UID }),
    });
    assert.equal(rstRes.status, 200);
    const rstJson = await rstRes.json();
    assert.equal(rstJson.ok, true);
    assert.equal(typeof rstJson.reply_content, 'string');
    assert.ok(rstJson.reply_content.length > 0);

    // Wave4 error endpoint (/api/fishing/hub/invalid) emits non-empty https image_url
    const fishErrRes = await origFetch(`${srv.baseUrl}/api/fishing/hub/not_a_snowflake`);
    const fishErrJson = await fishErrRes.json();
    assert.equal(fishErrJson.success, false);
    assert.match(String(fishErrJson.image_url || ''), /^https?:\/\//i, 'respondWave4Json error payload must emit valid fallback image_url');

    // Static invariants on src/server.js for read-only GET /api/battle/report, HTML escaping, cache purge & graceful shutdown
    const serverSrc = fs.readFileSync(path.join(PROJECT_ROOT, 'src', 'server.js'), 'utf8');
    assert.match(serverSrc, /applyRewards:\s*false,\s*skipQuestTracking:\s*true,\s*skipClanWar:\s*true,\s*saveBattleLog:\s*false,\s*enforceCooldown:\s*false/);
    assert.match(serverSrc, /forceOpen\s*=\s*req\.query\.force === '1' && hasValidBackendApiKey\(req\)/);
    assert.match(serverSrc, /escapeHtmlServer\(/);
    assert.match(serverSrc, /drawUtils\.clearAllDecodedImageCaches/);
    assert.match(serverSrc, /teamBattleService\.clearTeamBattleCache/);
    assert.match(serverSrc, /stopAutoSyncPoller\(\)/);
    assert.match(serverSrc, /stopDbControlStatePoller\(\)/);
    assert.match(serverSrc, /clearInterval\(cleanupBattleLogsTimer\)/);
  } finally {
    globalThis.fetch = origFetch;
    __resetAiMentionTestStore(null);
    restoreEnv(envSnap);
    await srv.close();
  }
});
