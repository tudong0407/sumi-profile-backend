import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import LZString from 'lz-string';
import { loadImage } from '@napi-rs/canvas';

import {
  NHIEM_NHIEM_BOT_ID,
  hasExplicitBotMention,
  handleAiMention,
  __resetAiMentionTestStore,
  __getAiMentionTestState,
} from '../../src/services/aiMentionService.js';
import {
  buildUpgradedAiMentionEvent,
  EXPLICIT_BOT_MENTION_PATTERN,
  IGNORE_SENTINEL_PATTERN,
} from '../../scripts/deploy_v2_3_ai_mention_botghost.mjs';
import { validateGraph, validateRegexSafety } from '../../scripts/ga_builder_lib.mjs';
import { PET_BY_TYPE, EQUIPMENT_BY_ID } from '../../src/data/catalog.js';
import { getGenesisSkillMeta } from '../../src/services/battleEngine/genesisEngine.js';
import { lookupInfo } from '../../src/services/infoService.js';
import { getWikiPetDetail } from '../../src/services/wikiService.js';
import {
  renderWikiPetCard,
  renderPetInfoCard,
  renderWikiItemCard,
  renderItemInfoCard,
} from '../../src/canvas/wikiRenderer.js';
import { LATEST_VERSION } from '../../src/data/changelogs.js';
import {
  compareVersionTuple,
  checkUpdateGate,
  acknowledgeUpdate,
  clearUpdateGateCache,
  __resetUpdateGateTestStore,
  __getUpdateGateTestState,
} from '../../src/services/updateGateService.js';
import app from '../../src/server.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');
const UNICODE_PICTOGRAPH_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F1E6}-\u{1F1FF}\uFE0F\u20E3]/u;

test('1. hasExplicitBotMention & handleAiMention strictly ignore replies without explicit <@!?916469360401453067> tag (0 DB writes, 0 cooldown, 0 Gemini)', async () => {
  assert.equal(hasExplicitBotMention(`<@${NHIEM_NHIEM_BOT_ID}> chào`), true);
  assert.equal(hasExplicitBotMention(`<@!${NHIEM_NHIEM_BOT_ID}> chào`), true);
  assert.equal(hasExplicitBotMention('916469360401453067 chào'), false);
  assert.equal(hasExplicitBotMention('Nhiễm Nhiễm ơi'), false);
  assert.equal(hasExplicitBotMention('ok cảm ơn nhé'), false);
  assert.equal(hasExplicitBotMention(''), false);

  __resetAiMentionTestStore({ messages: [], memories: {} });

  let dbCalls = 0;
  const spyDb = {
    from() {
      dbCalls += 1;
      throw new Error('DB must NOT be touched when message is ignored');
    },
  };
  let geminiCalls = 0;
  const fakeFetch = async () => {
    geminiCalls += 1;
    return new Response(
      JSON.stringify({
        candidates: [{ content: { parts: [{ text: 'Đáp lời chuẩn xác. <:fox_SilvervaleCool:1571059509642919966>' }] } }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  const t0 = Date.parse('2026-12-07T15:00:00Z');
  // User replies to a slash-command output message from Nhiễm Nhiễm WITHOUT explicitly tagging the bot
  const ignoredRes = await handleAiMention(
    {
      userId: '888888888888888888',
      username: 'Tester',
      channelId: 'ch_slash_reply',
      messageId: 'm_ign_1',
      message: 'haha ngon quá cảm ơn bot',
      replyToUserId: NHIEM_NHIEM_BOT_ID,
    },
    { apiKey: 'test-key', supabase: spyDb, fetchImpl: fakeFetch, now: () => t0 },
  );

  assert.equal(ignoredRes.ok, true);
  assert.equal(ignoredRes.ignore, true);
  assert.equal(ignoredRes.should_reply, false);
  assert.equal(ignoredRes.reply_content, '__IGNORE__');
  assert.equal(ignoredRes.reply, '__IGNORE__');
  assert.equal(ignoredRes.model, 'ignored');
  assert.equal(ignoredRes.reason, 'no_explicit_bot_mention');
  assert.equal(dbCalls, 0, 'Must perform 0 DB calls when ignored');
  assert.equal(geminiCalls, 0, 'Must perform 0 Gemini calls when ignored');
  assert.equal(__getAiMentionTestState('888888888888888888').messages.length, 0);

  // Immediately after (500ms later, well inside 3,000ms cooldown), an explicit <@botId> mention MUST succeed (proving 0 cooldown mutation!)
  const okDirect = await handleAiMention(
    {
      userId: '888888888888888888',
      username: 'Tester',
      channelId: 'ch_slash_reply',
      messageId: 'm_ok_1',
      message: `<@${NHIEM_NHIEM_BOT_ID}> giải thích giúp với`,
    },
    { apiKey: 'test-key', fetchImpl: fakeFetch, now: () => t0 + 500, awaitMemoryHook: true },
  );
  assert.equal(okDirect.ok, true);
  assert.equal(okDirect.ignore, false);
  assert.equal(okDirect.should_reply, true);
  assert.equal(okDirect.rate_limited || false, false, 'Ignored message must NOT mutate user cooldown');
  assert.equal(geminiCalls, 1);

  // Explicit <@!botId> nickname-tag syntax also works
  const okBang = await handleAiMention(
    {
      userId: '888888888888888888',
      username: 'Tester',
      channelId: 'ch_slash_reply',
      messageId: 'm_ok_2',
      message: `<@!${NHIEM_NHIEM_BOT_ID}> hi`,
    },
    { apiKey: 'test-key', fetchImpl: fakeFetch, now: () => t0 + 5000, awaitMemoryHook: true },
  );
  assert.equal(okBang.ok, true);
  assert.equal(okBang.ignore, false);
  assert.equal(okBang.should_reply, true);
  assert.equal(geminiCalls, 2);

  __resetAiMentionTestStore(null);
});

test('2. POST /api/ai/mention returns __IGNORE__ contract with 0 Gemini calls when reply lacks explicit bot tag', async () => {
  __resetAiMentionTestStore({ messages: [], memories: {} });
  const prevApiKey = process.env.BACKEND_API_KEY;
  const prevGeminiKey = process.env.GEMINI_API_KEY;
  const prevOpenAiKey = process.env.AI_OPENAI_API_KEY;
  const origFetch = globalThis.fetch;
  let geminiHits = 0;

  process.env.BACKEND_API_KEY = 'v25-test-key';
  process.env.GEMINI_API_KEY = 'v25-gemini-key';
  delete process.env.AI_OPENAI_API_KEY;
  globalThis.fetch = async () => {
    geminiHits += 1;
    return new Response(
      JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Rõ. <:fox_SilvervaleCool:1571059509642919966>' }] } }] }),
      { status: 200 },
    );
  };

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const resIgn = await origFetch(`http://127.0.0.1:${port}/api/ai/mention`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': 'v25-test-key' },
      body: JSON.stringify({
        userId: '777777777777777779',
        channelId: 'ch_http_v25',
        message: 'reply lệnh slash không tag',
        replyToUserId: NHIEM_NHIEM_BOT_ID,
      }),
    });
    assert.equal(resIgn.status, 200);
    const bodyIgn = await resIgn.json();
    assert.equal(bodyIgn.ok, true);
    assert.equal(bodyIgn.ignore, true);
    assert.equal(bodyIgn.should_reply, false);
    assert.equal(bodyIgn.reply_content, '__IGNORE__');
    assert.equal(bodyIgn.reply, '__IGNORE__');
    assert.equal(bodyIgn.model, 'ignored');
    assert.equal(bodyIgn.reason, 'no_explicit_bot_mention');
    assert.equal(geminiHits, 0);

    const resOk = await origFetch(`http://127.0.0.1:${port}/api/ai/mention`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': 'v25-test-key' },
      body: JSON.stringify({
        userId: '777777777777777779',
        channelId: 'ch_http_v25',
        message: `<@!${NHIEM_NHIEM_BOT_ID}> hi`,
        replyToUserId: NHIEM_NHIEM_BOT_ID,
      }),
    });
    assert.equal(resOk.status, 200);
    const bodyOk = await resOk.json();
    assert.equal(bodyOk.ok, true);
    assert.equal(bodyOk.ignore, false);
    assert.equal(bodyOk.should_reply, true);
    assert.notEqual(bodyOk.reply_content, '__IGNORE__');
    assert.equal(geminiHits, 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    globalThis.fetch = origFetch;
    if (prevApiKey === undefined) delete process.env.BACKEND_API_KEY;
    else process.env.BACKEND_API_KEY = prevApiKey;
    if (prevGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGeminiKey;
    if (prevOpenAiKey === undefined) delete process.env.AI_OPENAI_API_KEY;
    else process.env.AI_OPENAI_API_KEY = prevOpenAiKey;
    __resetAiMentionTestStore(null);
  }
});

test('3. deploy_v2_3_ai_mention_botghost.mjs --offline-dry-run enforces explicit mention, __IGNORE__ silent-stop, 0 regex/graph errors, and idempotency', () => {
  const cliOut = execFileSync(
    process.execPath,
    [path.join(ROOT, 'scripts/deploy_v2_3_ai_mention_botghost.mjs'), '--offline-dry-run'],
    { cwd: ROOT, encoding: 'utf8' },
  );
  const parsed = JSON.parse(cliOut);
  assert.equal(parsed.mode, 'offline-dry-run');
  assert.equal(parsed.errors, 0);

  const backupCandidates = [
    path.join(ROOT, 'tmp/botghost_v2_3_pre_ai_backup.json'),
    path.join(ROOT, 'tmp/botghost_v2_2B_pre_apply_backup.json'),
    path.resolve(ROOT, '../sumi-profile-backend/tmp/botghost_v2_3_pre_ai_backup.json'),
    path.resolve(ROOT, '../sumi-profile-backend/tmp/botghost_v2_2B_pre_apply_backup.json'),
  ];
  const backupPath = backupCandidates.find((p) => fs.existsSync(p)) || backupCandidates[1];
  const raw = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
  const liveEvent = raw.compressed_tree
    ? raw
    : (raw.event || []).find((e) => e.int_id === '4cc5db30-029c-4a55-86e6-6e6850012afd');

  const built = buildUpgradedAiMentionEvent(liveEvent);
  assert.deepEqual(validateGraph(built.elements), []);

  const tier0 = built.elements.find((e) => !e.source && e.id === 'cond_tier0_mention');
  assert.ok(tier0, 'cond_tier0_mention must exist');
  assert.equal(tier0.data.data.base_value, '{event_message_content}');
  assert.equal(tier0.data.data.base_value.includes('event_message_reply_to'), false);

  const tier0Child = built.elements.find((e) => !e.source && e.id === 'conChild_tier0_mention_true');
  assert.ok(tier0Child, 'conChild_tier0_mention_true must exist');
  assert.equal(tier0Child.data.data.comparison_value, EXPLICIT_BOT_MENTION_PATTERN);
  assert.deepEqual(validateRegexSafety(tier0Child.data.data.comparison_value), []);
  const tier0Rx = new RegExp(tier0Child.data.data.comparison_value.trim(), 'i');
  assert.equal(tier0Rx.test(`<@${NHIEM_NHIEM_BOT_ID}> hi`), true);
  assert.equal(tier0Rx.test(`<@!${NHIEM_NHIEM_BOT_ID}> hi`), true);
  assert.equal(tier0Rx.test(NHIEM_NHIEM_BOT_ID), false, 'Must NOT match bare bot ID');
  assert.equal(tier0Rx.test('Nhiễm Nhiễm ơi'), false, 'Must NOT match plain text name without tag');
  assert.equal(tier0Rx.test('ok cảm ơn'), false);

  // Verify post-API __IGNORE__ silent-stop on BOTH Fuyumi and Member branches
  for (const [condId, stopChildId, apiResName] of [
    ['cond_fuyumi_check_ignore', 'conChild_fuyumi_ignore_stop', 'fuyumi_ai_res'],
    ['cond_other_check_ignore', 'conChild_other_ignore_stop', 'other_ai_res'],
  ]) {
    const cond = built.elements.find((e) => !e.source && e.id === condId);
    const stopChild = built.elements.find((e) => !e.source && e.id === stopChildId);
    assert.ok(cond, `${condId} must exist`);
    assert.ok(stopChild, `${stopChildId} must exist`);
    assert.equal(cond.data.data.base_value, `{${apiResName}.response.reply_content}`);
    assert.equal(stopChild.data.data.comparison_value, IGNORE_SENTINEL_PATTERN);
    assert.deepEqual(validateRegexSafety(stopChild.data.data.comparison_value), []);
    const outgoing = built.elements.filter((e) => e.source === stopChildId);
    assert.equal(outgoing.length, 0, `${stopChildId} must stop silently with 0 outgoing edges`);
  }

  // Idempotency check: running buildUpgradedAiMentionEvent on its own compressed output must succeed with identical node/edge counts
  const compressedOnce = LZString.compressToBase64(JSON.stringify(built.elements));
  const builtTwice = buildUpgradedAiMentionEvent({ ...liveEvent, compressed_tree: compressedOnce });
  assert.deepEqual(validateGraph(builtTwice.elements), []);
  assert.equal(builtTwice.nodesCount, built.nodesCount);
  assert.equal(builtTwice.edgesCount, built.edgesCount);
});

test('4. renderWikiPetCard / renderPetInfoCard draws THẦN KỸ SÁNG THẾ (GENESIS DIVINE) box on Hồn Nguyên pets with expanded height, and renderItemInfoCard supports optional genesis', async () => {
  assert.equal(renderPetInfoCard, renderWikiPetCard);
  assert.equal(renderItemInfoCard, renderWikiItemCard);

  // Test both unique Hồn Nguyên pet (hong_mong_cuu_vy_tien) and Fuyumi Supreme Hồn Nguyên pet (cuu_vi_hong_ho)
  for (const petType of ['hong_mong_cuu_vy_tien', 'cuu_vi_hong_ho']) {
    const pet = PET_BY_TYPE[petType];
    assert.ok(pet, `Pet ${petType} must exist`);
    const genesisMeta = getGenesisSkillMeta({ petType, isHonNguyen: true, isEvolved: true });
    assert.ok(genesisMeta && genesisMeta.name && genesisMeta.desc, `Genesis meta must exist for ${petType}`);

    const evoBuf = await renderPetInfoCard(
      { ...pet, requested_form: 'evo', is_evolved: true, is_hon_nguyen: false },
      { format: 'webp', scale: 1 },
    );
    const hnBuf = await renderPetInfoCard(
      { ...pet, requested_form: 'hn', is_evolved: true, is_hon_nguyen: true, genesis: genesisMeta },
      { format: 'webp', scale: 1 },
    );

    assert.ok(Buffer.isBuffer(evoBuf) && evoBuf.length > 2000);
    assert.ok(Buffer.isBuffer(hnBuf) && hnBuf.length > 2000);
    assert.equal(hnBuf.subarray(0, 4).toString('ascii'), 'RIFF', 'HN pet card must be valid WebP');
    assert.equal(hnBuf.subarray(8, 12).toString('ascii'), 'WEBP', 'HN pet card must be valid WebP');

    const evoImg = await loadImage(evoBuf);
    const hnImg = await loadImage(hnBuf);
    assert.equal(evoImg.width, 1000);
    assert.equal(evoImg.height, 500);
    assert.equal(hnImg.width, 1000);
    assert.ok(hnImg.height > evoImg.height, `HN card height (${hnImg.height}) must exceed Chân Thần height (${evoImg.height}) for ${petType}`);

    // Auto-resolution test: even without passing explicit `genesis`, petIsHonNguyen auto-resolves Genesis box
    const hnAutoBuf = await renderPetInfoCard(
      { ...pet, requested_form: 'hn', is_evolved: true, is_hon_nguyen: true },
      { format: 'webp', scale: 1 },
    );
    const hnAutoImg = await loadImage(hnAutoBuf);
    assert.equal(hnAutoImg.height, hnImg.height, `Auto-resolved HN card must match expanded Genesis height for ${petType}`);
  }

  // Test renderItemInfoCard with optional genesis (for Stage-3 Cứu Cực Signature Relics)
  const weapon = EQUIPMENT_BY_ID.weapon_mythic_1;
  assert.ok(weapon, 'weapon_mythic_1 must exist');
  const itemNoGenBuf = await renderItemInfoCard(
    { ...weapon, is_evolved: true, evo_hax_skill: 'Tru Tiên Kiếm Trận', evo_hax_description: 'Cấm Bất Tử & Hồi Sinh 3 hiệp.' },
    { format: 'webp', scale: 1 },
  );
  const itemWithGenBuf = await renderItemInfoCard(
    {
      ...weapon,
      is_evolved: true,
      evo_hax_skill: 'Tru Tiên Kiếm Trận',
      evo_hax_description: 'Cấm Bất Tử & Hồi Sinh 3 hiệp.',
      genesis: {
        name: 'Cứu Cực Tru Tiên — Trảm Đạo',
        desc: 'Khai mở kiếm vực nguyên sơ, xuyên 40% khiên và khắc ấn Trảm Đạo 2 hiệp.',
      },
    },
    { format: 'webp', scale: 1 },
  );
  assert.equal(itemWithGenBuf.subarray(8, 12).toString('ascii'), 'WEBP');
  const itemNoGenImg = await loadImage(itemNoGenBuf);
  const itemWithGenImg = await loadImage(itemWithGenBuf);
  assert.equal(itemNoGenImg.height, 500);
  assert.ok(itemWithGenImg.height > itemNoGenImg.height, `Item card with genesis (${itemWithGenImg.height}) must exceed base height (${itemNoGenImg.height})`);
});

test('5. infoService & wikiService expose Thần Kỹ Sáng Thế + genesis metadata for Hồn Nguyên pets with 0 Unicode emojis', async () => {
  const infoRes = lookupInfo('hong_mong_cuu_vy_tien', { form: 'hn' });
  assert.equal(infoRes.success, true);
  assert.equal(infoRes.current_form, 'hn');
  assert.ok(infoRes.genesis && infoRes.genesis.name && infoRes.genesis.desc, 'infoService must expose genesis metadata');
  assert.ok(infoRes.description.includes('Thần Kỹ Sáng Thế'), 'infoService HN description must include Thần Kỹ Sáng Thế');
  assert.ok(infoRes.description.includes(infoRes.genesis.name));
  assert.equal(UNICODE_PICTOGRAPH_RE.test(infoRes.description), false, 'infoService HN description must contain 0 Unicode emojis');

  const wikiRes = await getWikiPetDetail('hong_mong_cuu_vy_tien', { form: 'hn', preloadedOwner: null });
  assert.equal(wikiRes.success, true);
  assert.equal(wikiRes.current_form, 'hn');
  assert.ok(wikiRes.data.genesis && wikiRes.data.genesis.name && wikiRes.data.genesis.desc, 'wikiService data must expose genesis metadata');
  assert.ok(wikiRes.embed.description.includes('Thần Kỹ Sáng Thế'), 'wikiService HN embed description must include Thần Kỹ Sáng Thế');
  assert.ok(wikiRes.embed.description.includes(wikiRes.data.genesis.name));
  assert.equal(UNICODE_PICTOGRAPH_RE.test(wikiRes.embed.description), false, 'wikiService HN description must contain 0 Unicode emojis');

  // Verify GET /api/info/pet/:petType.json?form=hn includes genesis metadata
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const jsonRes = await fetch(`http://127.0.0.1:${port}/api/info/pet/cuu_vi_hong_ho.json?form=hn`);
    assert.equal(jsonRes.status, 200);
    const payload = await jsonRes.json();
    assert.equal(payload.success, true);
    assert.ok(payload.data?.genesis?.name, '/api/info/pet JSON form=hn must expose data.genesis');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('6. UpdateGate >= version guard allows userVer >= LATEST_VERSION (3.0) cleanly without re-granting rewards', async () => {
  assert.equal(LATEST_VERSION, '3.0');
  assert.equal(compareVersionTuple('2.7', '2.6'), 1);
  assert.equal(compareVersionTuple('2.6', '2.6'), 0);
  assert.equal(compareVersionTuple('2.5', '2.6'), -1);
  assert.equal(compareVersionTuple('2.10', '2.6'), 1);
  assert.equal(compareVersionTuple('2.6.1', '2.6'), 1);
  assert.equal(compareVersionTuple('', '2.6'), -1);
  assert.equal(compareVersionTuple('3.1', '3.0'), 1);
  assert.equal(compareVersionTuple('3.0', '3.0'), 0);
  assert.equal(compareVersionTuple('2.8', '3.0'), -1);

  const makeMockSupabase = (versionByUser) => ({
    from() {
      return {
        select() {
          return {
            eq(_col, uid) {
              return {
                async maybeSingle() {
                  if (!Object.prototype.hasOwnProperty.call(versionByUser, uid)) {
                    return { data: null, error: null };
                  }
                  return { data: { last_seen_update_version: versionByUser[uid] }, error: null };
                },
              };
            },
          };
        },
      };
    },
  });

  clearUpdateGateCache();
  const mockDb = makeMockSupabase({
    '900000000000002501': '3.1',
    '900000000000002502': '3.0',
    '900000000000002503': '2.8',
  });

  const gateV31 = await checkUpdateGate('900000000000002501', { supabase: mockDb });
  assert.equal(gateV31.blocked, false, 'User at 3.1 must NOT be blocked when live is at 3.0');
  assert.equal(gateV31.version, '3.1');
  const gateV31Cached = await checkUpdateGate('900000000000002501', { supabase: mockDb });
  assert.equal(gateV31Cached.blocked, false);
  assert.equal(gateV31Cached.version, '3.1');

  const gateV30 = await checkUpdateGate('900000000000002502', { supabase: mockDb });
  assert.equal(gateV30.blocked, false);
  assert.equal(gateV30.version, '3.0');

  const gateV28 = await checkUpdateGate('900000000000002503', { supabase: mockDb });
  assert.equal(gateV28.blocked, true, 'User at 2.8 must be prompted to acknowledge 3.0');

  __resetUpdateGateTestStore({
    '900000000000002501': { linh_thach: 5000, last_seen_update_version: '3.1' },
  });
  try {
    const ackRes = await acknowledgeUpdate('900000000000002501');
    assert.equal(ackRes.success, true);
    assert.equal(ackRes.already_acknowledged, true);
    assert.equal(ackRes.granted_lt, 0);
    assert.equal(ackRes.acknowledged_version, '3.1');
    const st = __getUpdateGateTestState('900000000000002501');
    assert.equal(st.user.linh_thach, 5000);
    assert.equal(st.user.last_seen_update_version, '3.1');
  } finally {
    __resetUpdateGateTestStore(null);
    clearUpdateGateCache();
  }
});
