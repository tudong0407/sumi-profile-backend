import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import LZString from 'lz-string';

import {
  COLD_SLAY_EMOTES,
  AI_KNOWLEDGE_SLICES,
  selectRelevantKnowledgeSlices,
} from '../../src/data/aiKnowledgeBase.js';
import {
  FUYUMI_USER_ID,
  clampDiscordEmotes,
  truncateDiscordSafe,
  classifyThinkingLevel,
  needsGoogleSearchGrounding,
  buildAiSystemPrompt,
  handleAiMention,
  resetAiMemory,
  __setSupabaseMockForAiMention,
  __resetAiMentionTestStore,
  __getAiMentionTestState,
} from '../../src/services/aiMentionService.js';
import {
  buildUpgradedAiMentionEvent,
  MOD_COMMAND_REGEXES,
} from '../../scripts/deploy_v2_3_ai_mention_botghost.mjs';
import { validateGraph, validateRegexSafety } from '../../scripts/ga_builder_lib.mjs';
import app from '../../src/server.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');

const CUSTOM_EMOJIS = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'src/config/custom_emojis.json'), 'utf8'),
);

test('1. clampDiscordEmotes strips Unicode emojis, clamps custom emotes <= 2, and strictly preserves [...]', () => {
  const input = '✨ Tiến lên [Sang Ải Tiếp] 😭 rồi bấm [Chép Từ Bộ 1•2•3] 🔥 [0/8] math [a, b] <:fox_SilvervaleCool:1571059509642919966> <a:fox_SilvervaleAnimeGlasses:1571059663842185227> <:ui_crown_king:1574471981275811850> ❤️ :raw_bad_code:';
  const out = clampDiscordEmotes(input, { min: 0, max: 2 });

  assert.equal(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/u.test(out), false, `Unicode emoji leaked: ${out}`);
  assert.ok(out.includes('[Sang Ải Tiếp]'), 'Must preserve [Sang Ải Tiếp]');
  assert.ok(out.includes('[Chép Từ Bộ 1•2•3]'), 'Must preserve [Chép Từ Bộ 1•2•3]');
  assert.ok(out.includes('[0/8]'), 'Must preserve [0/8]');
  assert.ok(out.includes('[a, b]'), 'Must preserve math [a, b]');
  assert.equal(out.includes(':raw_bad_code:'), false, 'Must strip raw :shortcode:');

  const keptCustom = out.match(/<a?:[a-zA-Z0-9_]+:[0-9]+>/g) || [];
  assert.equal(keptCustom.length, 2, `Expected exactly 2 custom emotes kept, got ${keptCustom.length}: ${out}`);
  assert.equal(keptCustom[0], '<:fox_SilvervaleCool:1571059509642919966>');
  assert.equal(keptCustom[1], '<a:fox_SilvervaleAnimeGlasses:1571059663842185227>');

  const plainWithTime = clampDiscordEmotes('Giờ mở cửa 12:30 và link https://wiki.thodong.com/ [0/8]', { min: 0, max: 2 });
  assert.ok(plainWithTime.includes('12:30'));
  assert.ok(plainWithTime.includes('https://wiki.thodong.com/'));
  assert.ok(plainWithTime.includes('[0/8]'));

  const withMinOne = clampDiscordEmotes('Đã rõ.', { min: 1, max: 2 });
  const addedEmotes = withMinOne.match(/<a?:[a-zA-Z0-9_]+:[0-9]+>/g) || [];
  assert.equal(addedEmotes.length, 1);
});

test('2. classifyThinkingLevel distinguishes casual banter (medium) vs tough/logic/math/SuMi queries (high)', () => {
  assert.equal(classifyThinkingLevel('hi'), 'medium');
  assert.equal(classifyThinkingLevel('chào bé'), 'medium');
  assert.equal(classifyThinkingLevel('ngủ ngon'), 'medium');

  assert.equal(classifyThinkingLevel('giải thích vì saoDEF hyperbolic K=10000 giảm sát thương?'), 'high');
  assert.equal(classifyThinkingLevel('tính 15 * 24 + 18'), 'high');
  assert.equal(classifyThinkingLevel('code hàm sort js bị bug gì'), 'high');
  assert.equal(classifyThinkingLevel('so sánh công thức reset bí cảnh và hồ cá'), 'high');
  assert.equal(classifyThinkingLevel('tháp 3v3 F1-F300 dùng thẻ gì'), 'high');
  assert.equal(classifyThinkingLevel('Đây là một tin nhắn khá dài hơn sáu mươi ký tự để kiểm tra hệ thống phân loại thinking tự động'), 'high');
  assert.equal(classifyThinkingLevel('cái đó là sao?'), 'high');
});

test('3. needsGoogleSearchGrounding triggers on factual/current-event lookups and skips pure SuMi/casual', () => {
  assert.equal(needsGoogleSearchGrounding('thời tiết hôm nay ở Hà Nội thế nào'), true);
  assert.equal(needsGoogleSearchGrounding('giá vàng hôm nay bao nhiêu'), true);
  assert.equal(needsGoogleSearchGrounding('ai là tổng thống Mỹ năm nay'), true);
  assert.equal(needsGoogleSearchGrounding('tin tức công nghệ mới nhất hôm nay'), true);

  assert.equal(needsGoogleSearchGrounding('hi'), false);
  assert.equal(needsGoogleSearchGrounding('chào bé'), false);
  assert.equal(needsGoogleSearchGrounding('hồ cá Linh Ngư Trì cho ăn bao nhiêu LT?'), false);
  assert.equal(needsGoogleSearchGrounding('hôm nay shop đặc biệt /roll có gì hot'), false);
  assert.equal(needsGoogleSearchGrounding('cách reset tháp 3v3 hôm nay'), false);
});

test('4. Mini-RAG aiKnowledgeBase has 8 clean slices, Ver 2.3 facts, 400-1800 char slicing, and 10 real cold/slay emotes', () => {
  const expectedKeys = [
    'core',
    'combat',
    'tower',
    'tournament',
    'cauca_pond',
    'quanli',
    'farm_alchemy_vein',
    'economy_reset_drop',
  ];
  for (const k of expectedKeys) {
    assert.ok(typeof AI_KNOWLEDGE_SLICES[k] === 'string' && AI_KNOWLEDGE_SLICES[k].length >= 250, `Missing/short slice ${k}`);
  }

  assert.equal(COLD_SLAY_EMOTES.length, 10);
  for (const emItem of COLD_SLAY_EMOTES) {
    const rawEntry = CUSTOM_EMOJIS[emItem.key];
    assert.ok(rawEntry, `Emote key ${emItem.key} must exist in custom_emojis.json`);
    assert.equal(emItem.id, rawEntry.id, `ID mismatch for ${emItem.key}`);
    assert.equal(emItem.tag, rawEntry.tag, `Tag mismatch for ${emItem.key}`);
  }

  // Verify current Ver 3.0 updated facts exist across slices
  assert.match(AI_KNOWLEDGE_SLICES.tower, /F600–F1000.*-10% LT/);
  assert.match(AI_KNOWLEDGE_SLICES.tower, /\+52% EXP\/LT/);
  assert.match(AI_KNOWLEDGE_SLICES.cauca_pond, /Linh Ngư Trì/);
  assert.match(AI_KNOWLEDGE_SLICES.cauca_pond, /8\s*ô/);
  assert.match(AI_KNOWLEDGE_SLICES.cauca_pond, /195.*550.*1\.050/);
  assert.match(AI_KNOWLEDGE_SLICES.cauca_pond, /48h.*-25%/);
  assert.match(AI_KNOWLEDGE_SLICES.cauca_pond, /11\.5k|11\.500/);
  assert.match(AI_KNOWLEDGE_SLICES.cauca_pond, /120\s*N[Pp]/);
  assert.match(AI_KNOWLEDGE_SLICES.tournament, /30/);
  assert.match(AI_KNOWLEDGE_SLICES.tournament, /Deck|Bộ Thẻ|Battle Card/i);
  assert.match(AI_KNOWLEDGE_SLICES.economy_reset_drop, /Thẻ Reset Bí Cảnh\/Tam Thú\/Vạn Giới/);
  assert.match(AI_KNOWLEDGE_SLICES.tower, /Thẻ Tẩy Tủy Tam Thú/);
  assert.match(AI_KNOWLEDGE_SLICES.tournament, /Thẻ Chiêu Chiến Vạn Giới/);

  const pondQuery = selectRelevantKnowledgeSlices('Hồ cá Linh Ngư Trì cho ăn bao nhiêu LT và quá 48h thì sao?');
  assert.ok(pondQuery.keys.includes('cauca_pond'));
  assert.equal(pondQuery.keys.includes('quanli'), false);
  assert.ok(pondQuery.text.length >= 400 && pondQuery.text.length <= 1800, `Unexpected RAG size: ${pondQuery.text.length}`);

  const resetQuery = selectRelevantKnowledgeSlices('Làm sao rớt 3 thẻ reset tháp 3v3 và bí cảnh?');
  assert.ok(resetQuery.keys.includes('economy_reset_drop'));
  assert.ok(resetQuery.text.length >= 400 && resetQuery.text.length <= 1800);
});

test('5. buildAiSystemPrompt differentiates Fuyumi loyal tender-cold vs non-Fuyumi cold/slay sharp', () => {
  const fuyumiPrompt = buildAiSystemPrompt({
    userId: FUYUMI_USER_ID,
    username: 'Fuyumi',
    knowledgeText: AI_KNOWLEDGE_SLICES.core,
    memorySummary: 'Tiểu thư thích trà hoa cúc',
    memoryFacts: ['Sở hữu Cửu Vĩ Hồng Hồ'],
  });
  assert.match(fuyumiPrompt, /Tiểu thư/);
  assert.match(fuyumiPrompt, /em/i);
  assert.match(fuyumiPrompt, /trung thành|cận vệ/i);

  const memberPrompt = buildAiSystemPrompt({
    userId: '999999999999999999',
    username: 'Khach',
    knowledgeText: AI_KNOWLEDGE_SLICES.core,
    memorySummary: '',
    memoryFacts: [],
  });
  assert.match(memberPrompt, /lạnh lùng|slay|điềm tĩnh|sắc bén/i);
  assert.match(memberPrompt, /xưng\s*\*{0,2}ta\*{0,2}/i);
  assert.match(memberPrompt, /trọng tâm|lạc đề/i);
});

test('6. 3-Tier Memory, reply_to lookup, Fuyumi priority slots, cooldown, resetAiMemory, and safe <1900 truncation', async () => {
  const seedMessages = [];
  for (let i = 1; i <= 12; i += 1) {
    seedMessages.push({
      id: i,
      channel_id: 'ch_100',
      message_id: `msg_ch_${i}`,
      user_id: i === 11 ? '888888888888888888' : `other_${i}`,
      author_name: `User${i}`,
      role: 'user',
      content: `Kênh tin số ${i}`,
      reply_to_message_id: null,
      created_at: new Date(Date.parse('2026-12-05T10:00:00Z') + i * 1000).toISOString(),
    });
  }
  seedMessages.push({
    id: 99,
    channel_id: 'ch_999',
    message_id: 'target_msg_42',
    user_id: '777777777777777777',
    author_name: 'TargetAuthor',
    role: 'user',
    content: 'Nội dung gốc của tin nhắn được reply',
    reply_to_message_id: null,
    created_at: '2026-12-05T09:00:00Z',
  });

  __resetAiMentionTestStore({
    messages: seedMessages,
    memories: {
      '888888888888888888': {
        user_id: '888888888888888888',
        facts_json: ['Hay hỏi về Tháp 3v3'],
        summary: 'Người chơi hệ Tháp',
        updated_at: '2026-12-05T09:50:00Z',
      },
    },
  });

  const capturedPayloads = [];
  const fakeFetch = async (url, init) => {
    capturedPayloads.push({ url: String(url), body: JSON.parse(init.body) });
    return new Response(
      JSON.stringify({
        candidates: [
          {
            content: {
              parts: [
                { text: '🔥 Câu trả lời chuẩn xác với [Sang Ải Tiếp] <:fox_SilvervaleCool:1571059509642919966> <a:fox_SilvervaleAnimeGlasses:1571059663842185227> <:ui_crown_king:1574471981275811850>' },
              ],
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  let nowMs = Date.parse('2026-12-05T12:00:00Z');
  const res1 = await handleAiMention(
    {
      userId: '888888888888888888',
      username: 'Tester',
      channelId: 'ch_100',
      messageId: 'msg_new_1',
      message: '<@916469360401453067> tên tôi là Minh, giải thích giúp câu này với?',
      replyToMessageId: 'target_msg_42',
    },
    { apiKey: 'test-key-123', fetchImpl: fakeFetch, now: () => nowMs, awaitMemoryHook: true },
  );

  assert.equal(res1.success, true);
  assert.equal(res1.thinking_level, 'high');
  assert.equal(res1.model_used, 'gemini-3-flash-preview');
  assert.equal(res1.reset_performed, false);
  assert.equal(/[\u{1F300}-\u{1FAFF}]/u.test(res1.reply), false);
  assert.ok(res1.reply.includes('[Sang Ải Tiếp]'));
  assert.equal((res1.reply.match(/<a?:[a-zA-Z0-9_]+:[0-9]+>/g) || []).length, 2);

  // Verify Tier 1 (last 10 messages in ch_100 -> msg 3..12, not msg 1..2), Tier 3 summary, and reply lookup reached Gemini
  const sentBody = capturedPayloads[0].body;
  const userPromptText = sentBody.contents.map((c) => c.parts.map((p) => p.text).join('')).join('\n');
  const sysText = sentBody.systemInstruction.parts[0].text;
  assert.ok(userPromptText.includes('Kênh tin số 12'));
  assert.equal(userPromptText.includes('Kênh tin số 1\n'), false);
  assert.ok(userPromptText.includes('Nội dung gốc của tin nhắn được reply'));
  assert.ok(sysText.includes('Hay hỏi về Tháp 3v3'));

  // Soft cooldown blocks second non-Fuyumi request within 3,000 ms without calling Gemini again
  nowMs += 1000;
  const resCooldown = await handleAiMention(
    {
      userId: '888888888888888888',
      username: 'Tester',
      channelId: 'ch_100',
      messageId: 'msg_new_2',
      message: '<@916469360401453067> hi',
    },
    { apiKey: 'test-key-123', fetchImpl: fakeFetch, now: () => nowMs },
  );
  assert.equal(resCooldown.success, true);
  assert.equal(resCooldown.rate_limited, true);
  assert.equal(capturedPayloads.length, 1);

  // Fuyumi is EXEMPT from soft cooldown
  await handleAiMention(
    {
      userId: FUYUMI_USER_ID,
      username: 'Fuyumi',
      channelId: 'ch_100',
      messageId: 'msg_fu_1',
      message: '<@916469360401453067> chào bé',
    },
    { apiKey: 'test-key-123', fetchImpl: fakeFetch, now: () => nowMs, awaitMemoryHook: true },
  );
  nowMs += 200;
  const resFu2 = await handleAiMention(
    {
      userId: FUYUMI_USER_ID,
      username: 'Fuyumi',
      channelId: 'ch_100',
      messageId: 'msg_fu_2',
      message: '<@916469360401453067> em nhớ sở thích của Tiểu thư là trà sen nhé',
    },
    { apiKey: 'test-key-123', fetchImpl: fakeFetch, now: () => nowMs, awaitMemoryHook: true },
  );
  assert.equal(resFu2.rate_limited || false, false);
  assert.equal(capturedPayloads.length, 3);

  // "cách reset bí cảnh" must NOT trigger memory reset!
  nowMs += 5000;
  const resGameReset = await handleAiMention(
    {
      userId: '888888888888888888',
      username: 'Tester',
      channelId: 'ch_100',
      messageId: 'msg_new_3',
      message: '<@916469360401453067> cách reset bí cảnh sao?',
    },
    { apiKey: 'test-key-123', fetchImpl: fakeFetch, now: () => nowMs, awaitMemoryHook: true },
  );
  assert.equal(resGameReset.reset_performed, false);

  // resetAiMemory clears Tier 3 memory & personal chat rows
  const stateBeforeReset = __getAiMentionTestState('888888888888888888');
  assert.ok(stateBeforeReset.memory !== null);
  assert.ok(stateBeforeReset.messages.length > 0);

  const resetRes = await resetAiMemory('888888888888888888');
  assert.equal(resetRes.success, true);
  assert.equal(resetRes.reset_performed, true);
  const stateAfterReset = __getAiMentionTestState('888888888888888888');
  assert.equal(stateAfterReset.memory, null);
  assert.equal(stateAfterReset.messages.length, 0);

  // Safe Discord length cap < 1900 without severing <:name:id>
  const longText = `${'A'.repeat(1875)} <:fox_SilvervaleCool:1571059509642919966> tail`;
  const truncated = truncateDiscordSafe(longText, 1890);
  assert.ok(truncated.length < 1900);
  assert.equal(/<a?:[a-zA-Z0-9_]*:?[0-9]*$/.test(truncated), false, `Must not sever custom emote token: ${truncated.slice(-40)}`);

  // Search 429 graceful fallback + model fallback
  let fallbackCalls = 0;
  const fallbackFetch = async (url, init) => {
    fallbackCalls += 1;
    const body = JSON.parse(init.body);
    if (String(url).includes('gemini-3-flash-preview') && body.tools) {
      return new Response(JSON.stringify({ error: { status: 'RESOURCE_EXHAUSTED', message: 'search quota 0' } }), { status: 429 });
    }
    if (String(url).includes('gemini-3-flash-preview')) {
      return new Response(JSON.stringify({ error: { status: 'UNAVAILABLE', message: 'busy' } }), { status: 503 });
    }
    return new Response(
      JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Hà Nội hôm nay trời mát nhẹ. <:fox_SilvervaleCool:1571059509642919966>' }] } }] }),
      { status: 200 },
    );
  };
  nowMs += 5000;
  const resFallback = await handleAiMention(
    {
      userId: '888888888888888888',
      username: 'Tester',
      channelId: 'ch_100',
      messageId: 'msg_search_1',
      message: '<@916469360401453067> thời tiết hôm nay ở Hà Nội thế nào',
    },
    { apiKey: 'test-key-123', fetchImpl: fallbackFetch, now: () => nowMs, awaitMemoryHook: true },
  );
  assert.equal(resFallback.success, true);
  assert.equal(resFallback.model_used, 'gemini-3.1-flash-lite');
  assert.equal(resFallback.used_search, false);
  assert.ok(fallbackCalls >= 3);

  // Verify Fuyumi gets higher priority fact cap (24) vs regular member cap (12)
  const manyFactsUser = Array.from({ length: 12 }, (_, idx) => `Sở thích số ${idx + 1}`);
  const manyFactsFuyumi = Array.from({ length: 24 }, (_, idx) => `Kỷ niệm Tiểu thư ${idx + 1}`);
  __resetAiMentionTestStore({
    messages: [],
    memories: {
      '555555555555555555': { user_id: '555555555555555555', facts_json: manyFactsUser, summary: '' },
      [FUYUMI_USER_ID]: { user_id: FUYUMI_USER_ID, facts_json: manyFactsFuyumi.slice(0, 23), summary: '' },
    },
  });
  await handleAiMention(
    { userId: '555555555555555555', channelId: 'ch_p', message: '<@916469360401453067> mình thích uống matcha đá' },
    { apiKey: 'test-key-123', fetchImpl: fakeFetch, now: () => nowMs + 10000, awaitMemoryHook: true },
  );
  await handleAiMention(
    { userId: FUYUMI_USER_ID, channelId: 'ch_p', message: '<@916469360401453067> Tiểu thư thích hoa hồng bạch' },
    { apiKey: 'test-key-123', fetchImpl: fakeFetch, now: () => nowMs + 10000, awaitMemoryHook: true },
  );
  assert.equal(__getAiMentionTestState('555555555555555555').memory.facts_json.length, 12);
  assert.equal(__getAiMentionTestState(FUYUMI_USER_ID).memory.facts_json.length, 24);

  // Bare Discord snowflake passed in replyContent (from {event_message_reply_to}) must be treated as replyToUserId, NEVER message text
  __resetAiMentionTestStore({
    messages: [
      {
        id: 1,
        channel_id: 'ch_reply_bot',
        message_id: 'bot_msg_1',
        user_id: '888888888888888888',
        author_name: 'Nhiễm Nhiễm',
        role: 'assistant',
        content: 'Hồ cá Linh Ngư Trì có 8 ô nuôi cá.',
        created_at: '2026-12-05T11:00:00Z',
      },
    ],
    memories: {},
  });
  const replyCaptured = [];
  const replyFakeFetch = async (url, init) => {
    replyCaptured.push(JSON.parse(init.body));
    return new Response(
      JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Đúng vậy. <:fox_SilvervaleCool:1571059509642919966>' }] } }] }),
      { status: 200 },
    );
  };
  await handleAiMention(
    {
      userId: '888888888888888888',
      username: 'Tester',
      channelId: 'ch_reply_bot',
      messageId: 'm_r_1',
      message: '<@916469360401453067> thức ăn giá bao nhiêu?',
      replyContent: '916469360401453067',
    },
    { apiKey: 'test-key-123', fetchImpl: replyFakeFetch, now: () => nowMs + 20000, awaitMemoryHook: true },
  );
  const replyPrompt1 = replyCaptured[0].contents[0].parts[0].text;
  assert.ok(replyPrompt1.includes('Hồ cá Linh Ngư Trì có 8 ô nuôi cá.'), 'Must look up latest bot reply in channel_id');
  assert.equal(replyPrompt1.includes('[Tin nhắn được reply (Tin nhắn gốc)]: 916469360401453067'), false, 'Must NEVER feed bare snowflake as reply text');

  // When replyToUserId has no prior DB messages in channel_id, emit clean context label (never pretend snowflake is text)
  await handleAiMention(
    {
      userId: '888888888888888888',
      username: 'Tester',
      channelId: 'ch_empty_reply',
      messageId: 'm_r_2',
      message: '<@916469360401453067> nói tiếp đi',
      replyToUserId: '916469360401453067',
    },
    { apiKey: 'test-key-123', fetchImpl: replyFakeFetch, now: () => nowMs + 25000, awaitMemoryHook: true },
  );
  const replyPrompt2 = replyCaptured[1].contents[0].parts[0].text;
  assert.ok(replyPrompt2.includes('Đang reply tin nhắn của Nhiễm Nhiễm'), `Expected clean label, got: ${replyPrompt2}`);
  assert.equal(replyPrompt2.includes('[Tin nhắn được reply'), false);

  await handleAiMention(
    {
      userId: '888888888888888888',
      username: 'Tester',
      channelId: 'ch_empty_reply_user',
      messageId: 'm_r_3',
      message: '<@916469360401453067> ý bạn sao',
      replyToUserId: '777777777777777777',
    },
    { apiKey: 'test-key-123', fetchImpl: replyFakeFetch, now: () => nowMs + 30000, awaitMemoryHook: true },
  );
  const replyPrompt3 = replyCaptured[2].contents[0].parts[0].text;
  assert.ok(replyPrompt3.includes('Đang reply tin nhắn của user 777777777777777777'));

  // TimeoutError must be handled cleanly identically to AbortError and cumulative model timeout < 45s
  const timeoutRes = await handleAiMention(
    {
      userId: FUYUMI_USER_ID,
      channelId: 'ch_timeout',
      message: '<@916469360401453067> test timeout',
    },
    {
      apiKey: 'test-key-123',
      fetchImpl: async () => {
        const err = new Error('Signal timed out');
        err.name = 'TimeoutError';
        throw err;
      },
      now: () => nowMs + 35000,
    },
  );
  assert.equal(timeoutRes.success, true);
  assert.equal(timeoutRes.fallback_used, true);

  __resetAiMentionTestStore(null);
  __setSupabaseMockForAiMention(undefined);
});

test('7. Express routes /api/ai/mention & /api/ai/reset-memory work without requireUpdateAck block and enforce x-api-key when configured', async () => {
  __resetAiMentionTestStore({
    messages: [
      {
        id: 1,
        channel_id: 'c_http_reply',
        message_id: 'm_http_bot_prev',
        user_id: '888888888888888888',
        author_name: 'Nhiễm Nhiễm',
        role: 'assistant',
        content: 'Hôm nay linh khí rất ổn.',
        created_at: '2026-12-05T11:00:00Z',
      },
    ],
    memories: {},
  });
  const prevApiKey = process.env.BACKEND_API_KEY;
  const prevGeminiKey = process.env.GEMINI_API_KEY;
  const prevOpenAiKey = process.env.AI_OPENAI_API_KEY;
  const origFetch = globalThis.fetch;
  const geminiBodies = [];
  process.env.BACKEND_API_KEY = 'test-backend-secret';
  process.env.GEMINI_API_KEY = 'test-gemini-secret';
  delete process.env.AI_OPENAI_API_KEY;
  globalThis.fetch = async (url, init) => {
    geminiBodies.push(JSON.parse(init.body));
    return new Response(
      JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Đáp lời từ backend <:fox_SilvervaleCool:1571059509642919966>' }] } }] }),
      { status: 200 },
    );
  };

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const unauth = await origFetch(`http://127.0.0.1:${port}/api/ai/mention`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: '888888888888888888', channelId: 'c1', message: 'hi' }),
    });
    assert.equal(unauth.status, 401);

    const okMention = await origFetch(`http://127.0.0.1:${port}/api/ai/mention`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': 'test-backend-secret' },
      body: JSON.stringify({ userId: '888888888888888888', channelId: 'c1', message: '<@916469360401453067> chào bé' }),
    });
    assert.equal(okMention.status, 200);
    const mentionJson = await okMention.json();
    assert.equal(mentionJson.success, true);
    assert.equal(mentionJson.thinking_level, 'medium');
    assert.equal(mentionJson.model_used, 'gemini-3-flash-preview');
    assert.equal(mentionJson.used_search, false);
    assert.equal(mentionJson.reset_performed, false);
    assert.notEqual(mentionJson.error, 'UPDATE_ACK_REQUIRED');

    const okReplyFwd = await origFetch(`http://127.0.0.1:${port}/api/ai/mention`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': 'test-backend-secret' },
      body: JSON.stringify({
        userId: '777777777777777777',
        channelId: 'c_http_reply',
        message: '<@916469360401453067> tiếp',
        replyToUserId: '916469360401453067',
      }),
    });
    assert.equal(okReplyFwd.status, 200);
    const replyFwdJson = await okReplyFwd.json();
    assert.equal(replyFwdJson.success, true);
    const fwdPrompt = geminiBodies[geminiBodies.length - 1]?.contents?.[0]?.parts?.[0]?.text || '';
    assert.ok(fwdPrompt.includes('[Tin nhắn được reply (Nhiễm Nhiễm)]: Hôm nay linh khí rất ổn.'), `Expected forwarded replyToUserId lookup in prompt, got: ${fwdPrompt}`);

    const okReplySnake = await origFetch(`http://127.0.0.1:${port}/api/ai/mention`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': 'test-backend-secret' },
      body: JSON.stringify({
        userId: '777777777777777778',
        channelId: 'c_http_reply_snake',
        message: '<@!916469360401453067> ừ',
        reply_to_user_id: '916469360401453067',
      }),
    });
    assert.equal(okReplySnake.status, 200);
    const snakePrompt = geminiBodies[geminiBodies.length - 1]?.contents?.[0]?.parts?.[0]?.text || '';
    assert.ok(snakePrompt.includes('[Ngữ cảnh reply]: Đang reply tin nhắn của Nhiễm Nhiễm'), `Expected forwarded reply_to_user_id fallback label, got: ${snakePrompt}`);

    const okReset = await origFetch(`http://127.0.0.1:${port}/api/ai/reset-memory`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': 'test-backend-secret' },
      body: JSON.stringify({ userId: '888888888888888888' }),
    });
    assert.equal(okReset.status, 200);
    const resetJson = await okReset.json();
    assert.equal(resetJson.success, true);
    assert.equal(resetJson.reset_performed, true);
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

test('8. BotGhost AI Mention builder removes dead/insecure nodes, tightens mod regexes, and passes strict graph + regex validation', () => {
  const backupPath = fs.existsSync(path.join(ROOT, 'tmp/botghost_v2_3_pre_ai_backup.json'))
    ? path.join(ROOT, 'tmp/botghost_v2_3_pre_ai_backup.json')
    : path.join(ROOT, 'tmp/botghost_v2_2B_pre_apply_backup.json');
  const raw = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
  const liveEvent = raw.compressed_tree
    ? raw
    : (raw.event || []).find((e) => e.int_id === '4cc5db30-029c-4a55-86e6-6e6850012afd');
  assert.ok(liveEvent?.compressed_tree, 'Backup AI Mention event must exist');

  const built = buildUpgradedAiMentionEvent(liveEvent);
  assert.ok(Array.isArray(built.elements) && built.elements.length > 0);
  assert.deepEqual(validateGraph(built.elements), []);

  const jsonStr = JSON.stringify(built.elements);
  assert.equal(/AIza[A-Za-z0-9_-]{20,}|AQ\.[A-Za-z0-9_-]{20,}/.test(jsonStr), false, 'Must NEVER embed plaintext Gemini API key');
  assert.equal(jsonStr.includes('act_tier0b_fetch_msg'), false, 'Must remove 401 act_tier0b_fetch_msg');
  assert.equal(jsonStr.includes('act_fuyumi_wait_ai'), false, 'Must remove fake 2s wait');
  assert.equal(jsonStr.includes('act_other_wait_ai'), false, 'Must remove fake 1s wait');
  assert.equal(jsonStr.includes('generativelanguage.googleapis.com'), false, 'Must call backend instead of Gemini directly');
  assert.equal(jsonStr.includes('\\[[^\\]]+\\]'), false, 'Must remove bracket stripper');
  assert.equal(/\{[0-9]+,[0-9]*\}/.test(jsonStr), false, 'Must remove {m,n} brace regexes');
  assert.equal(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/u.test(jsonStr), false, 'Must contain 0 Unicode emojis');

  const aiApiNodes = built.elements.filter((e) => e.type === 'action' && e.data?.data?.type === 'api_action' && String(e.data.data.request_options?.url || '').includes('/api/ai/mention'));
  assert.ok(aiApiNodes.length >= 1);
  for (const node of aiApiNodes) {
    const ro = node.data.data.request_options;
    assert.equal(ro.url, 'https://api.thodong.com/api/ai/mention');
    assert.ok(ro.headers.some((h) => h.key.toLowerCase() === 'x-api-key' && h.value === '{SECRET_BACKEND_KEY}'));
    const timeoutVal = Number(ro.options?.timeout);
    assert.ok(timeoutVal >= 45000 && timeoutVal <= 50000, `Expected 45-50s timeout, got ${ro.options?.timeout}`);
    const parsedRawBody = JSON.parse(ro.rawBody);
    assert.equal(parsedRawBody.replyToUserId, '{event_message_reply_to}', 'Must pass {event_message_reply_to} as replyToUserId');
    assert.equal('replyContent' in parsedRawBody, false, 'Must NOT pass {event_message_reply_to} as replyContent');
  }

  const aiReplyNodes = built.elements.filter((e) => e.type === 'action' && e.data?.data?.type === 'advanced_message' && /ai_res\.response\.reply/.test(JSON.stringify(e.data.data)));
  assert.ok(aiReplyNodes.length >= 1);
  for (const rNode of aiReplyNodes) {
    assert.equal(rNode.data.data.show_typing, true, 'Must enable Show typing first');
  }

  // Validate every matches_pattern node
  for (const el of built.elements) {
    if (el.type === 'conditionChild' && (el.data?.data?.type === 'matches_pattern' || el.data?.data?.type === 'not_matches_pattern')) {
      const pattern = String(el.data.data.comparison_value || '');
      assert.ok(pattern.length <= 500, `Regex > 500 chars on ${el.id}`);
      assert.deepEqual(validateRegexSafety(pattern), [], `Unsafe regex on ${el.id}`);
      assert.doesNotThrow(() => new RegExp(pattern.trim(), 'i'), `Failed compile on ${el.id}`);
    }
  }

  // Negative & positive mod regex checks against both exported MOD_COMMAND_REGEXES and built graph nodes
  const builtConditionPatterns = built.elements
    .filter((e) => e.type === 'conditionChild' && e.data?.data?.type === 'matches_pattern')
    .filter((e) => !['conChild_tier0_mention_true', 'conChild_fuyumi_c1b_true', 'conChild_mute_dur_ok', 'conChild_fuyumi_fb_err', 'conChild_other_fb_err', 'conChild_fuyumi_reset_fb_err', 'conChild_fuyumi_reset_true'].includes(e.id));

  const safeChatSamples = [
    '<@916469360401453067> clear tháp 3v3 cần đội hình gì?',
    '<@916469360401453067> clear 30 ải tournament mất bao lâu?',
    '<@916469360401453067> xóa 3 debuff trong battle dùng gì?',
    '<@916469360401453067> dọn 4 ô quán tốn bao nhiêu LT?',
    '<@916469360401453067> ban ngày đi farm lời hơn hay ban đêm?',
    '<@916469360401453067> mở khóa lò luyện đan thứ 2 cần lv mấy?',
    '<@916469360401453067> kick hoạt linh mạch lúc mấy giờ?',
    '<@916469360401453067> hỏi toán: giải phương trình x^2 - 5x + 6 = 0',
    '<@916469360401453067> xóa bộ nhớ giúp mình',
    '<@916469360401453067> kéo tháp đơn F500 cần bao nhiêu lực chiến',
  ];
  for (const sample of safeChatSamples) {
    for (const [modKey, rx] of Object.entries(MOD_COMMAND_REGEXES)) {
      if (modKey === 'reset_memory') continue;
      assert.equal(new RegExp(rx.trim(), 'i').test(sample), false, `False positive on ${modKey} for "${sample}"`);
    }
    for (const node of builtConditionPatterns) {
      assert.equal(new RegExp(node.data.data.comparison_value.trim(), 'i').test(sample), false, `Graph node ${node.id} hijacked "${sample}"`);
    }
  }

  // Every canned random_reply & advanced_message in built tree keeps 1-2 custom emotes and 0 Unicode emojis
  for (const el of built.elements) {
    if (el.type === 'action' && el.data?.data?.type === 'random_reply') {
      for (const msg of el.data.data.messages || []) {
        const count = (msg.match(/<a?:[a-zA-Z0-9_]+:[0-9]+>/g) || []).length;
        assert.ok(count >= 1 && count <= 2, `Expected 1-2 custom emotes in ${el.id}, got ${count}: ${msg}`);
      }
    }
  }

  assert.equal(new RegExp(MOD_COMMAND_REGEXES.ban.trim(), 'i').test('<@916469360401453067> ban <@123456789012345678>'), true);
  assert.equal(new RegExp(MOD_COMMAND_REGEXES.unban.trim(), 'i').test('<@916469360401453067> unban 123456789012345678'), true);
  assert.equal(new RegExp(MOD_COMMAND_REGEXES.kick.trim(), 'i').test('<@916469360401453067> kick <@123456789012345678>'), true);
  assert.equal(new RegExp(MOD_COMMAND_REGEXES.mute.trim(), 'i').test('<@916469360401453067> mute <@123456789012345678> 5p'), true);
  assert.equal(new RegExp(MOD_COMMAND_REGEXES.unmute.trim(), 'i').test('<@916469360401453067> unmute <@123456789012345678>'), true);
  assert.equal(new RegExp(MOD_COMMAND_REGEXES.purge.trim(), 'i').test('<@916469360401453067> clear 20 tin'), true);
  assert.equal(new RegExp(MOD_COMMAND_REGEXES.purge.trim(), 'i').test('<@916469360401453067> xóa 20'), true);
  assert.equal(new RegExp(MOD_COMMAND_REGEXES.purge.trim(), 'i').test('<@916469360401453067> purge 15'), true);
  assert.equal(new RegExp(MOD_COMMAND_REGEXES.warn.trim(), 'i').test('<@916469360401453067> warn <@123456789012345678>'), true);
  assert.equal(new RegExp(MOD_COMMAND_REGEXES.other_user_mod.trim(), 'i').test('<@916469360401453067> ban <@123456789012345678>'), true);
  assert.equal(new RegExp(MOD_COMMAND_REGEXES.other_chan_mod.trim(), 'i').test('<@916469360401453067> clear 20 tin'), true);
  assert.equal(new RegExp(MOD_COMMAND_REGEXES.other_chan_mod.trim(), 'i').test('<@916469360401453067> xóa 20'), true);
  assert.equal(new RegExp(MOD_COMMAND_REGEXES.other_chan_mod.trim(), 'i').test('<@916469360401453067> purge 15'), true);

  // Verify no Cyrillic characters exist in aiKnowledgeBase slices
  assert.equal(/[\u0400-\u04FF]/.test(Object.values(AI_KNOWLEDGE_SLICES).join('\n')), false, 'No Cyrillic lookalikes allowed in aiKnowledgeBase');

  // LZString roundtrip
  const comp = LZString.compressToBase64(jsonStr);
  const decomp = JSON.parse(LZString.decompressFromBase64(comp));
  assert.equal(decomp.length, built.elements.length);
});
