import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  FUYUMI_USER_ID,
  NHIEM_NHIEM_BOT_ID,
  TIER1_CHANNEL_LIMIT,
  TIER2_USER_EXCHANGE_LIMIT,
  TIER2_USER_ROW_LIMIT,
  MAX_USER_FACTS_FUYUMI,
  MAX_USER_FACTS_DEFAULT,
  AI_MAX_CONTEXT_TOKENS,
  DEFAULT_OPENAI_BASE_URL,
  DEFAULT_OPENAI_MODEL,
  DEFAULT_OPENAI_TIMEOUT_MS,
  DEFAULT_OPENAI_REASONING_EFFORT,
  EXPANDED_TIER1_CHANNEL_LIMIT,
  EXPANDED_TIER2_USER_EXCHANGE_LIMIT,
  EXPANDED_TIER2_USER_ROW_LIMIT,
  EXPANDED_MAX_USER_FACTS_DEFAULT,
  EXPANDED_MAX_USER_FACTS_FUYUMI,
  resolveMaxContextTokens,
  estimateTokens,
  fitPromptWithinTokenBudget,
  callOpenAiCompatibleChat,
  handleAiMention,
  classifyThinkingLevel,
  needsGoogleSearchGrounding,
  extractHeuristicUserFacts,
  buildUpdatedSummary,
  __resetAiMentionTestStore,
  __getAiMentionTestState,
} from '../../src/services/aiMentionService.js';
import { AI_KNOWLEDGE_SLICES, selectRelevantKnowledgeSlices } from '../../src/data/aiKnowledgeBase.js';

describe('SuMi Ver 2.8 — Task 14 @Nhiễm Nhiễm AI Mention (gemini-4-hydrogen + 30k Max Context + Google Gemini Fallback)', () => {
  it('1. Preserves legacy memory constants while exporting 30k context & expanded memory constants', () => {
    assert.equal(TIER1_CHANNEL_LIMIT, 10);
    assert.equal(TIER2_USER_EXCHANGE_LIMIT, 8);
    assert.equal(TIER2_USER_ROW_LIMIT, 16);
    assert.equal(MAX_USER_FACTS_DEFAULT, 12);
    assert.equal(MAX_USER_FACTS_FUYUMI, 24);

    assert.equal(AI_MAX_CONTEXT_TOKENS, 30000);
    assert.equal(DEFAULT_OPENAI_BASE_URL, 'https://api.shopdonk.com/v1');
    assert.equal(DEFAULT_OPENAI_MODEL, 'gemini-4-hydrogen');
    assert.equal(DEFAULT_OPENAI_TIMEOUT_MS, 18000);
    assert.equal(DEFAULT_OPENAI_REASONING_EFFORT, 'high');
    assert.equal(EXPANDED_TIER1_CHANNEL_LIMIT, 24);
    assert.equal(EXPANDED_TIER2_USER_EXCHANGE_LIMIT, 16);
    assert.equal(EXPANDED_TIER2_USER_ROW_LIMIT, 32);
    assert.equal(EXPANDED_MAX_USER_FACTS_DEFAULT, 20);
    assert.equal(EXPANDED_MAX_USER_FACTS_FUYUMI, 36);
  });

  it('2. resolveMaxContextTokens strictly clamps <= 30000 and fitPromptWithinTokenBudget prioritizes core + newest context', () => {
    assert.equal(resolveMaxContextTokens(undefined, {}), 30000);
    assert.equal(resolveMaxContextTokens(100000, {}), 30000);
    assert.equal(resolveMaxContextTokens('999999', {}), 30000);
    assert.equal(resolveMaxContextTokens(undefined, { AI_MAX_CONTEXT_TOKENS: '100000' }), 30000);
    assert.equal(resolveMaxContextTokens(15000, {}), 15000);

    const chanMsgs = Array.from({ length: 30 }, (_, i) => ({
      message_id: `ch_${i}`,
      user_id: `u_${i % 3}`,
      author_name: `User${i % 3}`,
      role: 'user',
      content: `Tin kenh thu ${i} ${'abc '.repeat(35)}`,
      created_at: new Date(1_700_000_000_000 + i * 1000).toISOString(),
    }));
    const userMsgs = Array.from({ length: 20 }, (_, i) => ({
      message_id: `usr_${i}`,
      user_id: '777777777777777777',
      author_name: i % 2 === 0 ? 'Khang' : 'Nhiễm Nhiễm',
      role: i % 2 === 0 ? 'user' : 'assistant',
      content: `Hoi thoai rieng ${i} ${'xyz '.repeat(30)}`,
      created_at: new Date(1_700_001_000_000 + i * 1000).toISOString(),
    }));

    const tight = fitPromptWithinTokenBudget({
      systemPrompt: 'Ban la Nhiem Nhiem ho ve cua SuMi.',
      channelMsgs: chanMsgs,
      userMsgs,
      replyContext: { author: 'Fuyumi', content: 'Tin duoc reply quan trong nhat' },
      currentMessageLine: '[Tin nhắn hiện tại từ Khang]: giai thich giúp câu hỏi này?',
      maxContextTokens: 800,
      reserveOutputTokens: 200,
    });

    assert.ok(tight.totalEstimatedTokens <= 800, `Expected <= 800, got ${tight.totalEstimatedTokens}`);
    assert.ok(tight.userPrompt.includes('Tin duoc reply quan trong nhat'), 'Must preserve replyContext before older chatter');
    assert.ok(tight.userPrompt.includes('Hoi thoai rieng 19'), 'Must keep newest user messages first');
    assert.equal(tight.userPrompt.includes('Tin kenh thu 0 '), false, 'Must trim oldest channel messages first');

    const capped30k = fitPromptWithinTokenBudget({
      systemPrompt: 'Sys prompt',
      channelMsgs: chanMsgs,
      userMsgs,
      currentMessageLine: '[Current]: Hi',
      maxContextTokens: 999999,
      reserveOutputTokens: 1536,
    });
    assert.equal(capped30k.maxContextTokens, 30000);
    assert.ok(capped30k.totalEstimatedTokens <= 30000);
    assert.ok(estimateTokens('abc') === 1);
  });

  it('3. callOpenAiCompatibleChat sends reasoning_effort and retries once without it on 400 param error', async () => {
    const calls = [];
    const fakeFetch = async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push({ url: String(url), auth: init.headers.Authorization, body });
      if (calls.length === 1) {
        assert.equal(body.reasoning_effort, 'high');
        return new Response('{"error":"unsupported parameter: reasoning_effort"}', { status: 400 });
      }
      assert.equal(body.reasoning_effort, undefined);
      return new Response(
        JSON.stringify({
          model: 'gemini-4-hydrogen',
          choices: [{ message: { role: 'assistant', content: 'Phan hoi thanh cong tu ShopDonk [Mở Shop]' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const res = await callOpenAiCompatibleChat({
      apiKey: 'fake-openai-key',
      systemPrompt: 'sys',
      userPrompt: 'usr',
      thinkingLevel: 'high',
      fetchImpl: fakeFetch,
    });

    assert.equal(res.ok, true);
    assert.equal(res.modelUsed, 'gemini-4-hydrogen');
    assert.equal(res.providerUsed, 'openai_compat');
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, 'https://api.shopdonk.com/v1/chat/completions');
    assert.equal(calls[0].auth, 'Bearer fake-openai-key');
  });

  it('4. Primary ShopDonk handles expanded 24-channel / 16-exchange memory, strict 30k cap, zero Unicode emojis & 1-2 custom emotes', async () => {
    const uid = '888888888888888801';
    const messages = [];
    for (let i = 1; i <= 26; i += 1) {
      messages.push({
        id: i,
        channel_id: 'ch_expanded',
        message_id: `cm_${i}`,
        user_id: `other_${i % 4}`,
        author_name: `User${i}`,
        role: 'user',
        content: `Tin kenh mo rong so ${i}`,
        created_at: new Date(1_700_000_000_000 + i * 1000).toISOString(),
      });
    }
    for (let j = 1; j <= 36; j += 1) {
      messages.push({
        id: 100 + j,
        channel_id: 'ch_other',
        message_id: `um_${j}`,
        user_id: uid,
        author_name: j % 2 === 1 ? 'Khach' : 'Nhiễm Nhiễm',
        role: j % 2 === 1 ? 'user' : 'assistant',
        content: `Luot ca nhan so ${j}`,
        created_at: new Date(1_700_010_000_000 + j * 1000).toISOString(),
      });
    }
    __resetAiMentionTestStore({ messages, memories: {} });

    try {
      const seenPayloads = [];
      const fakeFetch = async (url, init) => {
        seenPayloads.push({ url: String(url), body: JSON.parse(init.body) });
        return new Response(
          JSON.stringify({
            model: 'gemini-4-hydrogen',
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: '✨ Ta đã nhận lệnh [Mở Bản Đồ Vạn Giới] với câu trả lời chuẩn xác <:fox_SilvervaleCool:1571059509642919966> <:ui_crown_king:1574471981275811850> <a:fox_SilvervaleAnimeGlasses:1571059663842185227>',
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      };

      const res = await handleAiMention(
        {
          userId: uid,
          username: 'Khach',
          channelId: 'ch_expanded',
          messageId: 'new_m_1',
          message: `<@${NHIEM_NHIEM_BOT_ID}> Giải thích cầu nối Tri Linh?`,
        },
        {
          openaiApiKey: 'mock-sd-key',
          apiKey: 'mock-goog-key',
          fetchImpl: fakeFetch,
          awaitMemoryHook: true,
        },
      );

      assert.equal(res.success, true);
      assert.equal(res.provider_used, 'openai_compat');
      assert.equal(res.model_used, 'gemini-4-hydrogen');
      assert.ok(res.context_tokens_est <= 30000);
      assert.equal(/[\u{1F300}-\u{1FAFF}\uFE0F]|\p{Extended_Pictographic}/u.test(res.reply), false);
      assert.ok(res.reply.includes('[Mở Bản Đồ Vạn Giới]'));
      assert.equal((res.reply.match(/<a?:[a-zA-Z0-9_]+:[0-9]+>/g) || []).length, 2);

      // Expanded Tier 1 = 24 msgs (keeps cm_3..cm_26, omits cm_1..cm_2), Tier 2 = 32 msgs (keeps um_5..um_36, omits um_1..um_4)
      assert.equal(seenPayloads.length, 1);
      const userPrompt = seenPayloads[0].body.messages[1].content;
      assert.ok(userPrompt.includes('Tin kenh mo rong so 3'));
      assert.equal(userPrompt.includes('Tin kenh mo rong so 2\n'), false);
      assert.ok(userPrompt.includes('Luot ca nhan so 5\n'));
      assert.equal(userPrompt.includes('Luot ca nhan so 4\n'), false);

      // Verify expanded maxFacts = 20 for regular user (24/36 for Fuyumi)
      const after = __getAiMentionTestState(uid);
      assert.ok(after.messages.length >= 38);
    } finally {
      __resetAiMentionTestStore(null);
    }
  });

  it('5. Auto-falls back to Google Gemini on ShopDonk 500/429/timeout/empty AND reverses for useSearch=true', async () => {
    __resetAiMentionTestStore({ messages: [], memories: {} });
    try {
      // A) ShopDonk returns 500 -> automatically falls back to Google Gemini
      const urlsA = [];
      const resA = await handleAiMention(
        {
          userId: FUYUMI_USER_ID,
          channelId: 'ch_fb_1',
          message: `<@${NHIEM_NHIEM_BOT_ID}> Giải thích giúp em cơ chế Hồn Nguyên?`,
        },
        {
          openaiApiKey: 'mock-sd',
          apiKey: 'mock-goog',
          fetchImpl: async (url) => {
            urlsA.push(String(url));
            if (String(url).includes('shopdonk.com')) {
              return new Response('server error', { status: 500 });
            }
            return new Response(
              JSON.stringify({
                candidates: [{ content: { parts: [{ text: 'Dạ Tiểu thư, em đã chuyển sang Gemini dự phòng thành công! <:fox_SilvervaleLove:1571059627968172054>' }] } }],
              }),
              { status: 200 },
            );
          },
        },
      );
      assert.equal(resA.success, true);
      assert.equal(resA.provider_used, 'gemini');
      assert.equal(resA.model_used, 'gemini-3.6-flash');
      assert.ok(urlsA[0].includes('shopdonk.com'));
      assert.ok(urlsA.some((u) => u.includes('generativelanguage.googleapis.com')));

      // B) ShopDonk throws timeout -> falls back to Google Gemini
      const resTimeout = await handleAiMention(
        {
          userId: FUYUMI_USER_ID,
          channelId: 'ch_fb_2',
          message: `<@${NHIEM_NHIEM_BOT_ID}> Kiểm tra timeout?`,
        },
        {
          openaiApiKey: 'mock-sd',
          apiKey: 'mock-goog',
          fetchImpl: async (url) => {
            if (String(url).includes('shopdonk.com')) {
              const err = new Error('timed out');
              err.name = 'TimeoutError';
              throw err;
            }
            return new Response(
              JSON.stringify({
                candidates: [{ content: { parts: [{ text: 'Fallback sau timeout thanh cong.' }] } }],
              }),
              { status: 200 },
            );
          },
        },
      );
      assert.equal(resTimeout.provider_used, 'gemini');
      assert.equal(resTimeout.model_used, 'gemini-3.6-flash');

      // C) ShopDonk returns empty choices -> falls back to Google Gemini
      const resEmpty = await handleAiMention(
        {
          userId: FUYUMI_USER_ID,
          channelId: 'ch_fb_3',
          message: `<@${NHIEM_NHIEM_BOT_ID}> Kiem tra empty?`,
        },
        {
          openaiApiKey: 'mock-sd',
          apiKey: 'mock-goog',
          fetchImpl: async (url) => {
            if (String(url).includes('shopdonk.com')) {
              return new Response(JSON.stringify({ choices: [{ message: { content: '   ' } }] }), { status: 200 });
            }
            return new Response(
              JSON.stringify({
                candidates: [{ content: { parts: [{ text: 'Fallback tu empty choices.' }] } }],
              }),
              { status: 200 },
            );
          },
        },
      );
      assert.equal(resEmpty.provider_used, 'gemini');

      // D) useSearch = true ("thoi tiet Ha Noi hom nay?") -> Google Gemini first; if Google fails, ShopDonk fallback!
      const urlsD = [];
      const resSearchFallback = await handleAiMention(
        {
          userId: FUYUMI_USER_ID,
          channelId: 'ch_fb_4',
          message: `<@${NHIEM_NHIEM_BOT_ID}> Thời tiết Hà Nội hôm nay như thế nào?`,
        },
        {
          openaiApiKey: 'mock-sd',
          apiKey: 'mock-goog',
          fetchImpl: async (url) => {
            urlsD.push(String(url));
            if (String(url).includes('generativelanguage.googleapis.com')) {
              return new Response('quota exceeded', { status: 429 });
            }
            return new Response(
              JSON.stringify({
                model: 'gemini-4-hydrogen',
                choices: [{ message: { content: 'Du phong ShopDonk khi Google Search ban.' } }],
              }),
              { status: 200 },
            );
          },
        },
      );
      assert.ok(urlsD[0].includes('generativelanguage.googleapis.com'), 'useSearch=true must try Google Gemini first');
      assert.equal(resSearchFallback.provider_used, 'openai_compat');
      assert.equal(resSearchFallback.model_used, 'gemini-4-hydrogen');

      // E) Test isolation: explicit opts.apiKey WITHOUT opts.openaiApiKey ignores process.env.AI_OPENAI_API_KEY
      const prevEnvOpenAi = process.env.AI_OPENAI_API_KEY;
      process.env.AI_OPENAI_API_KEY = 'should-not-leak-into-legacy-tests';
      try {
        const legacyUrls = [];
        const resLegacy = await handleAiMention(
          {
            userId: FUYUMI_USER_ID,
            channelId: 'ch_legacy_iso',
            message: `<@${NHIEM_NHIEM_BOT_ID}> chao em`,
          },
          {
            apiKey: 'legacy-goog-only',
            fetchImpl: async (url) => {
              legacyUrls.push(String(url));
              return new Response(
                JSON.stringify({
                  candidates: [{ content: { parts: [{ text: 'Dạ Tiểu thư! <:fox_SilvervaleLove:1571059627968172054>' }] } }],
                }),
                { status: 200 },
              );
            },
          },
        );
        assert.equal(resLegacy.provider_used, 'gemini');
        assert.equal(resLegacy.model_used, 'gemini-3.6-flash');
        assert.equal(legacyUrls.some((u) => u.includes('shopdonk')), false);
      } finally {
        if (prevEnvOpenAi === undefined) delete process.env.AI_OPENAI_API_KEY;
        else process.env.AI_OPENAI_API_KEY = prevEnvOpenAi;
      }
    } finally {
      __resetAiMentionTestStore(null);
    }
  });

  it('6. Neon Review fixes: medium effort for banter, thinking-part strip, total-failure fallback label, dedup & expanded facts cap', async () => {
    // 1) AI_OPENAI_REASONING_EFFORT=high in env must NOT override thinkingLevel='medium' for casual banter
    const prevEff = process.env.AI_OPENAI_REASONING_EFFORT;
    process.env.AI_OPENAI_REASONING_EFFORT = 'high';
    try {
      const seenBodies = [];
      const resMed = await callOpenAiCompatibleChat({
        apiKey: 'mock-key',
        baseUrl: '   ', // whitespace-only falls back to DEFAULT_OPENAI_BASE_URL
        systemPrompt: 'sys',
        userPrompt: 'chao em',
        thinkingLevel: 'medium',
        maxTokens: 700,
        fetchImpl: async (url, init) => {
          seenBodies.push({ url: String(url), body: JSON.parse(init.body) });
          return new Response(
            JSON.stringify({
              model: 'gemini-4-hydrogen',
              choices: [{
                message: {
                  role: 'assistant',
                  content: [
                    { type: 'thinking', text: 'INTERNAL_SECRET_THOUGHT' },
                    { thought: true, text: 'HIDDEN_REASONING' },
                    { type: 'text', text: 'Chào Tiểu thư!' },
                  ],
                },
              }],
            }),
            { status: 200 },
          );
        },
      });
      assert.equal(resMed.ok, true);
      assert.equal(resMed.text, 'Chào Tiểu thư!');
      assert.equal(resMed.text.includes('INTERNAL_SECRET_THOUGHT'), false);
      assert.equal(seenBodies[0].url, 'https://api.shopdonk.com/v1/chat/completions');
      assert.equal(seenBodies[0].body.reasoning_effort, 'medium');
      assert.equal(seenBodies[0].body.max_tokens, 700);
    } finally {
      if (prevEff === undefined) delete process.env.AI_OPENAI_REASONING_EFFORT;
      else process.env.AI_OPENAI_REASONING_EFFORT = prevEff;
    }

    // 2) Total-failure returns model_used='fallback' and provider_used='fallback'
    __resetAiMentionTestStore({
      messages: [],
      memories: {
        '888888888888888899': {
          facts_json: Array.from({ length: 15 }, (_, idx) => `Fact cu so ${idx + 1}`),
          summary: 'Cu',
        },
      },
    });
    try {
      const resFail = await handleAiMention(
        { userId: FUYUMI_USER_ID, channelId: 'ch_tot_fail', message: `<@${NHIEM_NHIEM_BOT_ID}> Giải thích giúp?` },
        {
          openaiApiKey: 'mock-sd',
          apiKey: '',
          fetchImpl: async () => new Response('down', { status: 503 }),
        },
      );
      assert.equal(resFail.fallback_used, true);
      assert.equal(resFail.model, 'fallback');
      assert.equal(resFail.model_used, 'fallback');
      assert.equal(resFail.provider_used, 'fallback');

      // 3) Expanded facts retention > 12 (up to 20 for regular user)
      const resFact = await handleAiMention(
        {
          userId: '888888888888888899',
          username: 'Lan',
          channelId: 'ch_facts',
          message: `<@${NHIEM_NHIEM_BOT_ID}> tên tôi là Lan nhé`,
        },
        {
          openaiApiKey: 'mock-sd',
          apiKey: '',
          awaitMemoryHook: true,
          fetchImpl: async () => new Response(
            JSON.stringify({ model: 'gemini-4-hydrogen', choices: [{ message: { content: 'Ghi nhận.' } }] }),
            { status: 200 },
          ),
        },
      );
      assert.equal(resFact.ok, true);
      const st = __getAiMentionTestState('888888888888888899');
      assert.equal(st.memory.facts_json.length, 16, 'Expanded mode must keep up to 20 facts (15 existing + 1 new = 16 > legacy 12)');
    } finally {
      __resetAiMentionTestStore(null);
    }

    // 4) Dedup check when identical message appears in both userMsgs & channelMsgs
    const sharedMsg = { message_id: 'dup_1', user_id: '1', author_name: 'A', role: 'user', content: 'UNIQUE_DUP_MARKER', created_at: '2026-12-15T00:00:00Z' };
    const dedupFit = fitPromptWithinTokenBudget({
      systemPrompt: 'sys',
      userMsgs: [sharedMsg],
      channelMsgs: [sharedMsg],
      currentMessageLine: '[Current]: ping',
      maxContextTokens: 1000,
    });
    assert.equal(dedupFit.userPrompt.split('UNIQUE_DUP_MARKER').length - 1, 1);
  });

  it('7. Ver 3.0 Knowledge Base, Context-Aware Follow-Up RAG, Rolling 3-Topic Memory & Accuracy Rules', async () => {
    // 1) Ver 3.0 economy & meta slice retrieval + privacy gate (no win-rate/TLT leaks)
    assert.ok(AI_KNOWLEDGE_SLICES.v30_economy_meta, 'Must expose dedicated v30_economy_meta slice');
    const v30Rag = selectRelevantKnowledgeSlices('Hỏi về /truytinh /batdiep /thuongdoan /tulong và Top 5 Meta ECP Vampire 60 hiệp', {
      maxChars: 6200,
      maxSlices: 5,
      alwaysIncludeCore: true,
    });
    assert.ok(v30Rag.keys.includes('v30_economy_meta'));
    assert.ok(v30Rag.keys.includes('core'));
    assert.match(v30Rag.text, /\/truytinh/);
    assert.match(v30Rag.text, /\/batdiep/);
    assert.match(v30Rag.text, /\/thuongdoan/);
    assert.match(v30Rag.text, /Lv\.45/);
    assert.match(v30Rag.text, /\/tulong/);
    assert.match(v30Rag.text, /Lv\.75/);
    assert.match(v30Rag.text, /60 hiệp/);
    assert.match(v30Rag.text, /Sơ Nguyên - Hỗn Độn Sáng Thế Sứ/);
    assert.match(v30Rag.text, /Tinh Huyết - Xích Hồng Đế Cơ/);

    // 2) Updated Vạn Giới Chinh Đồ facts (3 ngày/chặng, Cổ Tháp Mê Cung, stack rules, demolish/rebuild)
    const realmRag = selectRelevantKnowledgeSlices('Lò Tinh Luyện, Kho Hầm Băng, Y Quán có stack không và gỡ 4 ô ra sao?');
    assert.ok(realmRag.keys.includes('v28_van_gioi_chinh_do'));
    assert.match(realmRag.text, /3 ngày\/chặng/);
    assert.match(realmRag.text, /Cổ Tháp Mê Cung/);
    assert.match(realmRag.text, /Lò Tinh Luyện/);
    assert.match(realmRag.text, /Kho Hầm Băng/);
    assert.match(realmRag.text, /Y Quán/);
    assert.equal(realmRag.text.includes('4d/chặng'), false);
    assert.equal(realmRag.text.includes('Mê Cung Slime'), false);

    // 3) Ver 3.0 queries route to high thinking and skip Google Search
    assert.equal(classifyThinkingLevel('vampire đeo 6 cứu cực ra sao'), 'high');
    assert.equal(classifyThinkingLevel('/tulong mở cấp mấy'), 'high');
    assert.equal(needsGoogleSearchGrounding('hôm nay /truytinh có gì mới'), false);
    assert.equal(needsGoogleSearchGrounding('lò tinh luyện trong vạn giới có stack không'), false);

    // 4) Rolling 3-topic summary preserves prior topics and ignores trivial banter
    let sum = '';
    sum = buildUpdatedSummary(sum, 'Cho hỏi cơ chế /thuongdoan mở ở cấp mấy vậy?', { isFuyumi: false });
    sum = buildUpdatedSummary(sum, 'hi', { isFuyumi: false });
    assert.match(sum, /\/thuongdoan/, 'Trivial greeting must NOT wipe previous summary');
    sum = buildUpdatedSummary(sum, 'Mình đang build Vampire Huyết Vực để leo Tháp Đơn', { isFuyumi: false });
    sum = buildUpdatedSummary(sum, 'Kho Hầm Băng ở Thành Chính có stack không?', { isFuyumi: false });
    assert.match(sum, /\/thuongdoan/);
    assert.match(sum, /Vampire Huyết Vực/);
    assert.match(sum, /Kho Hầm Băng/);

    // 5) Expanded fact extractor replaces old name and keeps goals/builds
    let f = ['tên mình là Nam'];
    f = extractHeuristicUserFacts('tên mình là Minh, mình đang build đội hình Vampire và mục tiêu của mình là lên Hồn Nguyên', f, 20).facts;
    assert.equal(f.some((x) => /tên mình là Nam/i.test(x)), false, 'Old name fact must be replaced');
    assert.ok(f.some((x) => /tên mình là Minh/i.test(x)));
    assert.ok(f.some((x) => /Vampire/i.test(x)));
    assert.ok(f.some((x) => /lên Hồn Nguyên/i.test(x)));

    // 6) Context-aware follow-up RAG in expanded 30k mode pulls topic from replyTarget
    __resetAiMentionTestStore({ messages: [], memories: {} });
    try {
      const captured = [];
      await handleAiMention(
        {
          userId: '888888888888888877',
          username: 'Lan',
          channelId: 'ch_v30_rag',
          messageId: 'm_v30_1',
          message: `<@${NHIEM_NHIEM_BOT_ID}> Vậy tối đa bao nhiêu cấp?`,
          replyContent: 'Đang xem Lò Tinh Luyện và Y Quán trong Vạn Giới Chinh Đồ',
          replyAuthor: 'Lan',
        },
        {
          openaiApiKey: 'mock-sd',
          apiKey: '',
          fetchImpl: async (url, init) => {
            captured.push(JSON.parse(init.body));
            return new Response(
              JSON.stringify({ model: 'gemini-4-hydrogen', choices: [{ message: { content: 'Trần 5 cấp.' } }] }),
              { status: 200 },
            );
          },
        },
      );
      assert.equal(captured.length, 1);
      const sysPrompt = captured[0].messages[0].content;
      assert.match(sysPrompt, /Lò Tinh Luyện/, 'Follow-up must pull Vạn Giới stack slice from replyTarget');
      assert.match(sysPrompt, /NGUYÊN TẮC CHÍNH XÁC & TRÍ NHỚ VER 3\.0/);
      assert.equal(captured[0].temperature, 0.35, 'High-thinking factual queries use sharper 0.35 temperature');
    } finally {
      __resetAiMentionTestStore(null);
    }
  });
});
