/**
 * tests/tier1-features/v2-6-release-botghost-wiki.test.js
 *
 * Comprehensive TDD verification suite for SuMi Ver 2.6 Task 4:
 *   1. `src/data/changelogs.js`: `LATEST_VERSION === '2.6'`, `20` versions (`2.6 .. 1.1`),
 *      `V26_CHANGELOG` (`+2.000 LT`, `is_big_update === false`, `color === '#38bdf8'`,
 *      `released_at === '2026-12-10'`, flush `•` & single-level `\u00A0\u00A0↳`, `0` Unicode emojis),
 *      and `STATIC_CACHE_VERSION` bumped for `2.6`.
 *   2. `src/data/aiKnowledgeBase.js`: `AI_KNOWLEDGE_SLICES.dongphu_thutrieu` (`0` Unicode emojis,
 *      all slice pairs `<= 1800` chars) routed on all Ver 2.6 Động Phủ & Thú Triều keywords.
 *   3. `scripts/provision_v2_6_dongphu_discord_rooms.mjs`: `buildDongPhuDiscordCategoryPayload()`
 *      exact Guild `1026096141273661450`, Category `› 仙境・ĐỘNG PHỦ TIÊN KHÍ ‹` (`type: 4`),
 *      8 Voice Channels (`type: 2`) matching `DONG_PHU_CHAMBERS`, and exact `v1.4.5`
 *      `permission_overwrites` (`STREAM` `1n << 9n` neutral `0`).
 *   4. `scripts/deploy_v2_6_release_botghost.mjs`: `buildDongPhuV26Command()`,
 *      `buildThuTrieuV26Command()`, `patchShopCommandWithPotionsTab()`, `buildUpdatesV22Command()`,
 *      `patchCommandV25ToV26AckLabels()`, and `buildDongPhuV26CustomEvents(channelIds)`
 *      passing `assertStrictBotGhostGraph`, `validateGraph`, `validateRegexSafety`,
 *      `0` Unicode pictographs, `who_can_press: 'user'`, `?bg=1`, and `matches_pattern <= 500` chars.
 *   5. Web Wiki Ver 2.6 (`sumi-wiki/`): `WIKI_METADATA.version === '2.6'`, `75` commands
 *      (`/dongphu`, `/thutrieu`), `76` `items_guide` entries (`6` `potion_dp_*`), new FAQs
 *      (`<= 55` words), R2 manifest parity, and `0` Unicode emojis.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import LZString from 'lz-string';

import * as changelogsMod from '../../src/data/changelogs.js';
import { STATIC_CACHE_VERSION } from '../../src/services/staticAssetCacheService.js';
import {
  AI_KNOWLEDGE_SLICES,
  selectRelevantKnowledgeSlices,
} from '../../src/data/aiKnowledgeBase.js';
import {
  DONG_PHU_CHAMBERS,
  DONG_PHU_POTIONS,
} from '../../src/data/v26DongPhuCatalog.js';
import { SHOP_POTIONS } from '../../src/data/catalog.js';
import { validateGraph, validateRegexSafety } from '../../scripts/ga_builder_lib.mjs';
import { assertStrictBotGhostGraph } from '../../scripts/deploy_v2_2_wave5_botghost.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const UNICODE_PICTO_RE = /(?:\p{Extended_Pictographic}|\uFE0F)/u;

const SAMPLE_BACKUP_PATHS = [
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\brain\\6c4e030b-fb59-4575-8414-9779337f61d9\\scratch\\botghost_v2_5_pre_release_backup.json',
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\scratch\\botghost_v2_4_pre_release_bump_backup.json',
  path.join(REPO_ROOT, 'tmp/botghost_v2_3_pre_release_bump_backup.json'),
];

function collectStrings(val, acc = []) {
  if (typeof val === 'string') {
    acc.push(val);
  } else if (Array.isArray(val)) {
    for (const item of val) collectStrings(item, acc);
  } else if (val && typeof val === 'object') {
    for (const k of Object.keys(val)) collectStrings(val[k], acc);
  }
  return acc;
}

function loadShopElementsFromBackup() {
  for (const candidate of SAMPLE_BACKUP_PATHS) {
    if (!fs.existsSync(candidate)) continue;
    const raw = JSON.parse(fs.readFileSync(candidate, 'utf8'));
    const shopCmd = (raw.slash || []).find((c) => c.name === 'shop');
    if (!shopCmd) continue;
    if (Array.isArray(shopCmd.elements)) return shopCmd.elements;
    if (shopCmd.compressed_tree) {
      const dec =
        LZString.decompressFromBase64(shopCmd.compressed_tree) ||
        LZString.decompress(shopCmd.compressed_tree) ||
        LZString.decompressFromUTF16(shopCmd.compressed_tree);
      if (dec) {
        const parsed = JSON.parse(dec);
        return Array.isArray(parsed) ? parsed : parsed.elements;
      }
    }
  }
  throw new Error('Could not locate offline /shop snapshot for unit test.');
}

// ============================================================================
// 1. Ver 2.6 Changelog (`+2.000 LT`) & Static Cache Bump
// ============================================================================
test('Ver 2.6 Changelog: LATEST_VERSION=2.6, 20 versions, +2.000 LT short gift, 0 Unicode emojis, single-level sub-bullets', () => {
  const {
    LATEST_VERSION,
    V26_CHANGELOG,
    CHANGELOGS,
    getChangelogByVersion,
    getChangelogPayload,
  } = changelogsMod;

  assert.equal(LATEST_VERSION, '2.6');
  assert.ok(V26_CHANGELOG, 'V26_CHANGELOG must be exported');
  assert.equal(CHANGELOGS.length, 23, 'CHANGELOGS must hold all 23 entries (2.6 .. 1.1 incl. minor hotfixes)');
  assert.equal(CHANGELOGS[0], V26_CHANGELOG);
  assert.equal(getChangelogByVersion('2.6'), V26_CHANGELOG);

  assert.equal(V26_CHANGELOG.version, '2.6');
  assert.equal(
    V26_CHANGELOG.title,
    'CẬP NHẬT v2.6 — « ĐỘNG PHỦ TIÊN KHÍ (/dongphu), TỔ HỢP 4 MINIGAME LINH THÚ (/thutrieu) & SHOP LINH DƯỢC »',
  );
  assert.equal(V26_CHANGELOG.released_at, '2026-12-10');
  assert.equal(V26_CHANGELOG.color, '#38bdf8');
  assert.equal(V26_CHANGELOG.is_big_update, false);
  assert.equal(V26_CHANGELOG.ack_reward_lt, 2000);
  assert.deepEqual(V26_CHANGELOG.ack_reward_bundle, {
    linh_thach: 2000,
    red_gold_crystals: 0,
    items: [],
  });
  assert.equal(V26_CHANGELOG.ack_reward_summary, '+2.000 LT');
  assert.ok(Array.isArray(V26_CHANGELOG.pages) && V26_CHANGELOG.pages.length >= 1 && V26_CHANGELOG.pages.length <= 2);

  const renderedPages = V26_CHANGELOG.pages.map((p) => getChangelogPayload('2.6', p.page));
  const combined = renderedPages.map((p) => `${p.title}\n${p.description}`).join('\n');
  assert.match(combined, /\/dongphu/);
  assert.match(combined, /\/thutrieu/);
  assert.match(combined, /\/shop/);
  assert.match(combined, /\+2\.000/);

  for (const p of renderedPages) {
    assert.ok(p.description.length <= 3950, `Page ${p.page} exceeds 3950 chars (${p.description.length})`);
    assert.equal(UNICODE_PICTO_RE.test(p.title), false, 'title must have 0 Unicode emojis');
    assert.equal(UNICODE_PICTO_RE.test(p.description), false, 'description must have 0 Unicode emojis');
    assert.equal(
      /\u00A0\u00A0\u00A0\u00A0↳/.test(p.description),
      false,
      'Must never use 2-level \\u00A0\\u00A0\\u00A0\\u00A0↳ nesting',
    );
  }
  assert.equal(UNICODE_PICTO_RE.test(V26_CHANGELOG.title), false);
  assert.equal(UNICODE_PICTO_RE.test(V26_CHANGELOG.summary), false);

  assert.ok(
    STATIC_CACHE_VERSION.startsWith('2.6-'),
    `STATIC_CACHE_VERSION must start with "2.6-", got: ${STATIC_CACHE_VERSION}`,
  );
});

// ============================================================================
// 2. AI Knowledge Base Slice `dongphu_thutrieu`
// ============================================================================
test('AI Knowledge Base: dongphu_thutrieu slice routes all v2.6 keywords, 0 Unicode emojis, all pairs <= 1800 chars', () => {
  const slice = AI_KNOWLEDGE_SLICES.dongphu_thutrieu;
  assert.equal(typeof slice, 'string', 'AI_KNOWLEDGE_SLICES.dongphu_thutrieu must exist');
  assert.ok(slice.length >= 250 && slice.length <= 1800, `Unexpected slice length: ${slice.length}`);
  assert.equal(UNICODE_PICTO_RE.test(slice), false, 'dongphu_thutrieu slice must contain 0 raw Unicode emojis');
  assert.equal(UNICODE_PICTO_RE.test(AI_KNOWLEDGE_SLICES.core), false, 'core slice must contain 0 raw Unicode emojis');
  assert.match(AI_KNOWLEDGE_SLICES.core, /v2\.6/i, 'core slice should reflect Ver 2.6');

  const keys = Object.keys(AI_KNOWLEDGE_SLICES);
  for (const k1 of keys) {
    for (const k2 of keys) {
      if (k1 === k2) continue;
      const pairLen = AI_KNOWLEDGE_SLICES[k1].length + 2 + AI_KNOWLEDGE_SLICES[k2].length;
      assert.ok(pairLen <= 1800, `Slice pair (${k1}, ${k2}) exceeds 1800 chars: ${pairLen}`);
    }
  }

  const requiredPrompts = [
    'lệnh /dongphu thuê thế nào',
    'động phủ tiên khí giá bao nhiêu',
    'thanh trọc khí 100% bị gì',
    'chơi /thutrieu được mấy lượt',
    'thú triều sinh tồn thưởng bxh tuần',
    'ấp trứng linh đản bao nhiêu điểm nở',
    'sổ ấu linh 16 loài buff gì',
    'vân du tầm bảo có mấy bước',
    'hộ đạo trấn mạch bao lâu thu hoạch',
    'shop linh dược bán bình gì',
    'thanh tâm tán giảm bao nhiêu trọc khí',
    'tịnh thế ngọc lộ giải tẩu hỏa',
    'quy nguyên bảo dịch dùng làm gì',
  ];
  for (const prompt of requiredPrompts) {
    const picked = selectRelevantKnowledgeSlices(prompt);
    assert.ok(
      picked.keys.includes('dongphu_thutrieu'),
      `Expected prompt "${prompt}" to route to dongphu_thutrieu, got: ${picked.keys.join(', ')}`,
    );
    assert.ok(picked.charCount <= 1800, `Context for "${prompt}" exceeded 1800 chars: ${picked.charCount}`);
  }

  for (const obsoleteKw of ['tinh khi tan', 'bang tam lo']) {
    const pickedObsolete = selectRelevantKnowledgeSlices(obsoleteKw);
    assert.equal(
      pickedObsolete.keys.includes('dongphu_thutrieu'),
      false,
      `Obsolete draft potion keyword "${obsoleteKw}" must be removed from SLICE_MATCH_RULES.dongphu_thutrieu`,
    );
  }
});

// ============================================================================
// 3. Offline Discord 8-Room Provisioner (`--dry-run`)
// ============================================================================
test('Discord 8-Room Provisioner: exact Guild, Category, 8 Voice Rooms, and v1.4.5 permission_overwrites (STREAM neutral 0)', async () => {
  const provMod = await import('../../scripts/provision_v2_6_dongphu_discord_rooms.mjs');
  assert.equal(typeof provMod.buildDongPhuDiscordCategoryPayload, 'function');

  const plan = provMod.buildDongPhuDiscordCategoryPayload();
  assert.equal(plan.guild_id, '1026096141273661450');
  assert.equal(plan.category.name, '› 仙境・ĐỘNG PHỦ TIÊN KHÍ ‹');
  assert.equal(plan.category.type, 4);

  const overwrites = plan.category.permission_overwrites;
  assert.equal(overwrites.length, 3);

  const everyoneOw = overwrites.find((o) => o.id === '1026096141273661450');
  assert.deepEqual(everyoneOw, {
    id: '1026096141273661450',
    type: 0,
    allow: '0',
    deny: String(1n << 10n),
  });

  const cachLyOw = overwrites.find((o) => o.id === '1474776271883079681');
  assert.deepEqual(cachLyOw, {
    id: '1474776271883079681',
    type: 0,
    allow: '0',
    deny: String((1n << 10n) | (1n << 11n) | (1n << 20n)),
  });

  const noLeOw = overwrites.find((o) => o.id === '1026099349689741322');
  const expectedNoLeAllow = (1n << 10n) | (1n << 11n) | (1n << 20n) | (1n << 21n) | (1n << 25n);
  assert.deepEqual(noLeOw, {
    id: '1026099349689741322',
    type: 0,
    allow: String(expectedNoLeAllow),
    deny: '0',
  });
  // Verify STREAM (1n << 9n) is left neutral 0 in both allow and deny!
  assert.equal(BigInt(noLeOw.allow) & (1n << 9n), 0n, 'STREAM bit must be 0 in allow');
  assert.equal(BigInt(noLeOw.deny) & (1n << 9n), 0n, 'STREAM bit must be 0 in deny');

  assert.equal(plan.voice_channels.length, 8);
  assert.deepEqual(
    plan.voice_channels.map((ch) => ch.name),
    DONG_PHU_CHAMBERS.map((c) => c.channelName),
  );
  for (let i = 0; i < 8; i += 1) {
    const ch = plan.voice_channels[i];
    assert.equal(ch.type, 2);
    assert.equal(ch.chamber_id, DONG_PHU_CHAMBERS[i].chamber_id);
  }

  // Verify --apply provisioner uses 2-arg cdpEval(expr, 60000) + BotGhost /api/dashboard/test_api_action proxy (and supports direct DISCORD_BOT_TOKEN fetch)
  assert.equal(typeof provMod.buildBotGhostTestApiActionPayload, 'function');
  assert.equal(typeof provMod.applyDongPhuDiscordProvision, 'function');

  const sampleProxy = provMod.buildBotGhostTestApiActionPayload({
    botId: '916469360401453067',
    method: 'POST',
    url: plan.endpoint,
    body: plan.category,
  });
  assert.equal(sampleProxy.bot_id, '916469360401453067');
  assert.equal(sampleProxy.request_options.method, 'POST');
  assert.equal(sampleProxy.request_options.url, plan.endpoint);
  assert.ok(
    sampleProxy.request_options.headers.some(
      (h) => h.key === 'Authorization' && h.value === 'Bot {TOKEN_SECRET}',
    ),
  );

  const cdpCalls = [];
  const existingDiscordChannels = [];
  let nextSnowflake = 1950000000000000100n;
  let simulated429Once = true;

  const mockedCdpEval = async (...args) => {
    cdpCalls.push(args);
    assert.equal(args.length, 2, `cdpEval must be called with 2 args (expr, timeoutMs), got ${args.length}`);
    assert.equal(typeof args[0], 'string');
    assert.equal(args[1], 60000);
    const expr = args[0];

    if (expr.includes('store.getState')) {
      return { ready: true, botId: '916469360401453067' };
    }

    assert.match(expr, /\/api\/dashboard\/test_api_action/, 'Must proxy through /api/dashboard/test_api_action');
    assert.equal(expr.includes('__BG_BOT_TOKEN__'), false, 'Must not rely on dead window.__BG_BOT_TOKEN__');

    const bodyMatch = expr.match(/body:\s*("(?:\\.|[^"\\])*")/);
    assert.ok(bodyMatch, 'Expected serialized proxy payload in fetch body');
    const proxyPayload = JSON.parse(JSON.parse(bodyMatch[1]));
    assert.equal(proxyPayload.bot_id, '916469360401453067');
    const reqOpts = proxyPayload.request_options;

    if (reqOpts.method === 'GET') {
      return { httpStatus: 200, apiStatus: 200, response: [...existingDiscordChannels] };
    }
    if (reqOpts.method === 'POST') {
      if (simulated429Once) {
        simulated429Once = false;
        return { httpStatus: 200, apiStatus: 429, response: { retry_after: 0.01 } };
      }
      const postBody = JSON.parse(reqOpts.rawBody);
      nextSnowflake += 1n;
      const created = {
        id: String(nextSnowflake),
        name: postBody.name,
        type: postBody.type,
        parent_id: postBody.parent_id || null,
      };
      existingDiscordChannels.push(created);
      return { httpStatus: 200, apiStatus: 201, response: created };
    }
    throw new Error(`Unexpected method ${reqOpts.method}`);
  };

  const provisionedViaProxy = await provMod.applyDongPhuDiscordProvision(plan, {
    cdpEvalFn: mockedCdpEval,
    sleepFn: async () => {},
  });
  assert.equal(provisionedViaProxy.guild_id, '1026096141273661450');
  assert.equal(provisionedViaProxy.category_name, '› 仙境・ĐỘNG PHỦ TIÊN KHÍ ‹');
  assert.equal(provisionedViaProxy.channels.length, 8);
  for (const ch of provisionedViaProxy.channels) {
    assert.equal(ch.parent_id, provisionedViaProxy.category_id);
  }
  assert.ok(cdpCalls.length >= 11, 'Expected botId check + GET + 429 retry + Category POST + 8 Voice POSTs');

  // Re-running against already-populated channels is idempotent (0 new POST creations)
  const beforeCount = existingDiscordChannels.length;
  const directFetchCalls = [];
  const provisionedViaDirectToken = await provMod.applyDongPhuDiscordProvision(plan, {
    discordBotToken: 'mock_direct_bot_token',
    sleepFn: async () => {},
    fetchImpl: async (url, init = {}) => {
      directFetchCalls.push({ url, method: init.method || 'GET', headers: init.headers });
      return {
        status: 200,
        ok: true,
        json: async () => [...existingDiscordChannels],
      };
    },
  });
  assert.equal(existingDiscordChannels.length, beforeCount);
  assert.equal(directFetchCalls.length, 1);
  assert.equal(directFetchCalls[0].headers.Authorization, 'Bot mock_direct_bot_token');
  assert.deepEqual(provisionedViaDirectToken.channel_map, provisionedViaProxy.channel_map);

  // [C1] Verify resolveProvisionOutputPaths defaults --apply to src/config/dong_phu_channels.json
  // while --dry-run writes 0 files, and configOutPath override writes tracked schema without mutating repo file
  assert.equal(typeof provMod.resolveProvisionOutputPaths, 'function');
  assert.deepEqual(provMod.resolveProvisionOutputPaths({ isApply: false }), {
    outPath: '',
    configOutPath: '',
  });
  assert.deepEqual(provMod.resolveProvisionOutputPaths({ isApply: true }), {
    outPath: '',
    configOutPath: provMod.DEFAULT_DONG_PHU_CHANNELS_CONFIG_PATH,
  });

  const tmpCfgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sumi-prov-c1-'));
  try {
    const beforeRepoTracked = JSON.parse(
      fs.readFileSync(provMod.DEFAULT_DONG_PHU_CHANNELS_CONFIG_PATH, 'utf8'),
    );
    const customConfigOut = path.join(tmpCfgDir, 'dong_phu_channels.json');
    const customArchiveOut = path.join(tmpCfgDir, 'rooms_archive.json');
    await provMod.applyDongPhuDiscordProvision(plan, {
      configOutPath: customConfigOut,
      outPath: customArchiveOut,
      discordBotToken: 'mock_direct_bot_token',
      sleepFn: async () => {},
      fetchImpl: async () => ({
        status: 200,
        ok: true,
        json: async () => [...existingDiscordChannels],
      }),
    });
    const writtenTracked = JSON.parse(fs.readFileSync(customConfigOut, 'utf8'));
    assert.equal(writtenTracked.guild_id, '1026096141273661450');
    assert.ok(writtenTracked.category_id);
    assert.equal(Object.keys(writtenTracked.channel_map).length, 8);
    assert.equal(writtenTracked.channels.length, 8);
    assert.equal(fs.existsSync(customArchiveOut), true);

    // Ensure repo's tracked src/config/dong_phu_channels.json was not mutated!
    const repoTracked = JSON.parse(
      fs.readFileSync(provMod.DEFAULT_DONG_PHU_CHANNELS_CONFIG_PATH, 'utf8'),
    );
    assert.deepEqual(repoTracked, beforeRepoTracked);
  } finally {
    fs.rmSync(tmpCfgDir, { recursive: true, force: true });
  }
});

// ============================================================================
// 4. BotGhost Phương Án 2 Offline Deployer (`deploy_v2_6_release_botghost.mjs`)
// ============================================================================
test('BotGhost Deployer: /dongphu, /thutrieu, /shop Tab 8 potions, /updates v2.6, Ack Sweep, and 4 Custom Events pass strict validation', async () => {
  const bgMod = await import('../../scripts/deploy_v2_6_release_botghost.mjs');
  for (const fnName of [
    'buildDongPhuV26Command',
    'buildThuTrieuV26Command',
    'patchShopCommandWithPotionsTab',
    'buildUpdatesV22Command',
    'patchCommandV25ToV26AckLabels',
    'buildDongPhuV26CustomEvents',
  ]) {
    assert.equal(typeof bgMod[fnName], 'function', `Missing export ${fnName}`);
  }

  // 4.1 /dongphu slash command
  const dpCmd = bgMod.buildDongPhuV26Command();
  const dpEls = Array.isArray(dpCmd) ? dpCmd : dpCmd.elements;
  assertStrictBotGhostGraph(dpEls, '/dongphu');
  const dpStrings = collectStrings(dpEls).join('\n');
  assert.equal(UNICODE_PICTO_RE.test(dpStrings), false, '/dongphu must have 0 raw Unicode emojis');
  assert.match(dpStrings, /\/api\/dongphu\/hub\/\{user_id\}\?bg=1/);
  assert.match(dpStrings, /\/api\/dongphu\/rent\?bg=1/);
  assert.match(dpStrings, /\/api\/dongphu\/use-potion\?bg=1/);
  assert.match(dpStrings, /\/api\/dongphu\/harvest\?bg=1/);
  assert.match(dpStrings, /\/api\/dongphu\/switch\?bg=1/);
  assert.match(dpStrings, /\/api\/dongphu\/assist\?bg=1/);
  assert.match(dpStrings, /Xác Nhận Đã Đọc & Nhận Quà v2\.6/);
  for (const ch of DONG_PHU_CHAMBERS) {
    assert.ok(dpStrings.includes(ch.chamber_id), `/dongphu missing chamber option ${ch.chamber_id}`);
  }
  const dpRentSel = dpEls.find((e) => e.id === 'sel_dp_rent' && e.type === 'advMessageSelectMenu');
  assert.ok(dpRentSel, 'sel_dp_rent must exist in /dongphu');
  for (let i = 0; i < DONG_PHU_CHAMBERS.length; i += 1) {
    const ch = DONG_PHU_CHAMBERS[i];
    const opt = dpRentSel.data.data.basic_options[i];
    assert.equal(opt.value, ch.chamber_id);
    assert.equal(
      opt.description.includes(ch.chamber_id),
      false,
      `sel_dp_rent option description must NOT leak raw chamber_id ${ch.chamber_id}: "${opt.description}"`,
    );
    assert.ok(opt.description.length >= 20 && opt.description.length <= 100);
  }
  for (const pot of DONG_PHU_POTIONS) {
    assert.ok(dpStrings.includes(pot.item_id), `/dongphu missing potion option ${pot.item_id}`);
  }

  // 4.2 /thutrieu slash command
  const ttCmd = bgMod.buildThuTrieuV26Command();
  const ttEls = Array.isArray(ttCmd) ? ttCmd : ttCmd.elements;
  assertStrictBotGhostGraph(ttEls, '/thutrieu');
  const ttStrings = collectStrings(ttEls).join('\n');
  assert.equal(UNICODE_PICTO_RE.test(ttStrings), false, '/thutrieu must have 0 raw Unicode emojis');
  assert.equal(ttStrings.includes('+900 LT'), false, '/thutrieu egg panel must NOT claim +900 LT duplicate hatch');
  assert.match(ttStrings, /\+180 LT/, '/thutrieu egg panel must match thuTrieuService +180 LT duplicate hatch');
  assert.match(ttStrings, /\+12 Thiện Cảm/, '/thutrieu egg panel must match thuTrieuService +12 Thiện Cảm');
  assert.match(ttStrings, /\/api\/thutrieu\/hub\/\{user_id\}\?bg=1/);
  assert.match(ttStrings, /\/api\/thutrieu\/leaderboard\/\{user_id\}\?bg=1/);
  assert.match(ttStrings, /\/api\/thutrieu\/wave\/start\?bg=1/);
  assert.match(ttStrings, /\/api\/thutrieu\/wave\/act\?bg=1/);
  assert.match(ttStrings, /\/api\/thutrieu\/egg\/care\?bg=1/);
  assert.match(ttStrings, /\/api\/thutrieu\/vandu\/start\?bg=1/);
  assert.match(ttStrings, /\/api\/thutrieu\/vandu\/choose\?bg=1/);
  assert.match(ttStrings, /\/api\/thutrieu\/hodao\/start\?bg=1/);
  assert.match(ttStrings, /\/api\/thutrieu\/hodao\/harvest\?bg=1/);
  for (const waveAction of ['strike', 'guard', 'burst', 'retreat']) {
    assert.ok(ttStrings.includes(`"${waveAction}"`), `/thutrieu missing wave action ${waveAction}`);
  }
  for (const careKey of ['qi', 'herb', 'groom']) {
    assert.ok(ttStrings.includes(`"${careKey}"`), `/thutrieu missing egg care action ${careKey}`);
  }
  for (const vanduKey of ['safe', 'risk', 'bloodline']) {
    assert.ok(ttStrings.includes(`"${vanduKey}"`), `/thutrieu missing vandu choice ${vanduKey}`);
  }

  // Verify who_can_press: 'user' on all non-link advMessageButton & advMessageSelectMenu nodes in /dongphu and /thutrieu
  for (const [cmdLabel, els] of [['/dongphu', dpEls], ['/thutrieu', ttEls]]) {
    for (const el of els) {
      if (el.type === 'advMessageButton') {
        const st = String(el.data?.data?.style || '').toUpperCase();
        if (st === 'LINK' || st === '5') continue;
        assert.equal(
          el.data?.data?.who_can_press,
          'user',
          `${cmdLabel} button ${el.id} must enforce who_can_press === 'user'`,
        );
      } else if (el.type === 'advMessageSelectMenu') {
        assert.equal(
          el.data?.data?.who_can_press,
          'user',
          `${cmdLabel} select menu ${el.id} must enforce who_can_press === 'user'`,
        );
      }
    }
  }

  // 4.3 /shop Tab 8 `potions` patcher
  const rawShopEls = loadShopElementsFromBackup();
  const patchedShop = bgMod.patchShopCommandWithPotionsTab(rawShopEls);
  const shopEls = Array.isArray(patchedShop) ? patchedShop : patchedShop.elements;
  assertStrictBotGhostGraph(shopEls, '/shop (patched v2.6)');
  assert.equal(UNICODE_PICTO_RE.test(collectStrings(shopEls).join('\n')), false);

  const danhMucOpt = shopEls.find((e) => e.id === 'opt_danh_muc' && e.type === 'option');
  assert.ok(danhMucOpt, 'opt_danh_muc option node must exist');
  assert.equal(danhMucOpt.data.data.choices.length, 9, 'opt_danh_muc must have 9/25 choices');
  assert.ok(danhMucOpt.data.data.choices.includes('potions'));

  for (const selId of ['sel_shop_cat', 'sel_shop_cat_2']) {
    const sel = shopEls.find((e) => e.id === selId && e.type === 'advMessageSelectMenu');
    assert.ok(sel, `${selId} must exist`);
    assert.equal(sel.data.data.basic_options.length, 8, `${selId} must have 8/25 options`);
    assert.ok(sel.data.data.basic_options.some((o) => o.value === 'potions'));
  }

  for (const selId of ['sel_shop_cons', 'sel_shop_cons_2', 'sel_shop_cons_leaf']) {
    const sel = shopEls.find((e) => e.id === selId && e.type === 'advMessageSelectMenu');
    assert.ok(sel, `${selId} must exist`);
    assert.equal(sel.data.data.basic_options.length, 17, `${selId} must be trimmed from 20 -> 17/25 options`);
    for (const luckId of ['potion_luck_minor', 'potion_luck_major', 'potion_luck_supreme']) {
      assert.equal(
        sel.data.data.basic_options.some((o) => o.value === luckId),
        false,
        `${selId} must not duplicate ${luckId}`,
      );
    }
  }

  const msgShopPotions = shopEls.find((e) => e.id === 'msg_shop_potions');
  assert.ok(msgShopPotions, 'msg_shop_potions node must exist');
  const selShopPotions = shopEls.find((e) => e.id === 'sel_shop_potions' && e.type === 'advMessageSelectMenu');
  assert.ok(selShopPotions, 'sel_shop_potions node must exist');
  assert.equal(selShopPotions.data.data.basic_options.length, 9, 'sel_shop_potions must have 9/25 options');
  assert.deepEqual(
    selShopPotions.data.data.basic_options.map((o) => o.value),
    SHOP_POTIONS.map((p) => p.item_id),
  );

  // 4.4 /updates v2.6 + Ack Gate v2.5 -> v2.6 sweep
  const updsCmd = bgMod.buildUpdatesV22Command();
  const updsEls = Array.isArray(updsCmd) ? updsCmd : updsCmd.elements;
  assertStrictBotGhostGraph(updsEls, '/updates (v2.6)');
  const updsStrings = collectStrings(updsEls).join('\n');
  assert.equal(UNICODE_PICTO_RE.test(updsStrings), false);
  assert.match(updsStrings, /\+2\.000/);
  assert.ok(updsEls.some((e) => e.id === 'upds_btn_wiki_0'), 'Must keep upds_btn_wiki_0');
  const updsSelect = updsEls.find((e) => e.id === 'sel_upds_ver' && e.type === 'advMessageSelectMenu');
  assert.ok(updsSelect, 'sel_upds_ver must exist');
  assert.equal(updsSelect.data.data.basic_options.length, 20, '/updates version picker must have 20/25 options (2.6..1.1)');
  assert.equal(updsSelect.data.data.basic_options[0].value, '2.6');

  // Verify Ack sweep converts v2.5 Ack labels -> v2.6 while leaving numeric prices like 2.500 LT untouched
  const sweptShop = bgMod.patchCommandV25ToV26AckLabels(shopEls);
  assert.ok(JSON.stringify(sweptShop.elements || sweptShop).includes('2.500'), 'Must not corrupt 2.500 LT prices');

  const synthV25AckEls = [
    {
      id: 'gate_btn',
      type: 'advMessageButton',
      data: { data: { label: 'Xác Nhận Đã Đọc & Nhận Quà v2.5' } },
    },
    {
      id: 'gate_msg',
      type: 'action',
      data: {
        data: {
          message: {
            embeds: [
              {
                title: '<a:su_sparkle:1573411649543737426> ĐÃ XÁC NHẬN CẬP NHẬT v2.5 (+4.000 LT + 15 TT)',
                description: 'CẬP NHẬT MỚI v2.5 đã sẵn sàng',
              },
            ],
          },
        },
      },
    },
  ];
  const sweptAck = bgMod.patchCommandV25ToV26AckLabels(synthV25AckEls);
  const sweptAckText = collectStrings(sweptAck.elements || sweptAck).join('\n');
  assert.equal(/v2\.5/i.test(sweptAckText), false, 'No stale v2.5 Ack Gate label should remain after sweep');
  assert.match(sweptAckText, /Xác Nhận Đã Đọc & Nhận Quà v2\.6/);
  assert.match(sweptAckText, /ĐÃ XÁC NHẬN CẬP NHẬT v2\.6/);
  assert.match(sweptAckText, /CẬP NHẬT MỚI v2\.6/);

  // 4.5 Phương Án 2 — 4 Isolated Custom Events
  const mockSnowflakes = [
    '1900000000000000001',
    '1900000000000000002',
    '1900000000000000003',
    '1900000000000000004',
    '1900000000000000005',
    '1900000000000000006',
    '1900000000000000007',
    '1900000000000000008',
  ];
  const customEvents = bgMod.buildDongPhuV26CustomEvents(mockSnowflakes);
  assert.equal(customEvents.length, 4);
  assert.deepEqual(
    customEvents.map((ev) => ev.name),
    [
      'SuMi — Động Phủ (Join)',
      'SuMi — Động Phủ (Leave)',
      'SuMi — Động Phủ (Switch)',
      'SuMi — Động Phủ (Overflow Tick 2m)',
    ],
  );

  for (const ev of customEvents) {
    assertStrictBotGhostGraph(ev.elements, ev.name);
    const vgErrs = validateGraph(ev.elements);
    assert.deepEqual(vgErrs, [], `${ev.name} failed validateGraph: ${vgErrs.join('; ')}`);
    const evStr = collectStrings(ev.elements).join('\n');
    assert.equal(UNICODE_PICTO_RE.test(evStr), false, `${ev.name} must have 0 raw Unicode emojis`);

    // Check every matches_pattern <= 175 chars and 0 braces
    for (const el of ev.elements) {
      if (el.type === 'conditionChild' && el.data?.data?.type === 'matches_pattern') {
        const pat = String(el.data.data.comparison_value || '');
        const vrErrs = validateRegexSafety(pat);
        assert.deepEqual(vrErrs, [], `${ev.name} failed validateRegexSafety: ${vrErrs.join('; ')}`);
        assert.ok(pat.length <= 175, `${ev.name} regex too long (${pat.length} > 175)`);
        assert.equal(/[{}]/.test(pat), false, `${ev.name} regex must contain 0 { or } braces`);
        assert.doesNotThrow(() => new RegExp(pat.trim(), 'i'));
      }
    }
  }

  const joinEvStr = collectStrings(customEvents[0].elements).join('\n');
  assert.match(joinEvStr, /\/api\/dongphu\/voice-event\?bg=1/);
  assert.match(joinEvStr, /discord\.com\/api\/v10\/guilds\/1026096141273661450\/members\/\{event_user_id\}/);
  assert.match(joinEvStr, /"channel_id":null/);
  assert.match(joinEvStr, /Bot \{TOKEN_SECRET\}/);

  const switchEv = customEvents[2];
  const dpsApiNode = switchEv.elements.find((e) => e.id === 'dps_api');
  assert.ok(dpsApiNode, 'dps_api must exist in SuMi — Động Phủ (Switch)');
  const dpsBody = JSON.parse(dpsApiNode.data.data.request_options.rawBody);
  assert.equal(dpsBody.action, 'switch');
  assert.equal(dpsBody.newChannelId, '{NewVoiceState.channelId}');
  assert.equal(dpsBody.oldChannelId, '{OldVoiceState.channelId}');
  assert.equal(
    'channelId' in dpsBody,
    false,
    'dps_api must NOT send shadowing channelId ahead of newChannelId',
  );

  const tickEv = customEvents[3];
  const tickRoot = tickEv.elements.find((e) => e.id === 'root');
  assert.equal(tickRoot.data.data.type, 'timedEvent');
  assert.equal(tickRoot.data.data.guild_id, '1026096141273661450');
  assert.equal(tickRoot.data.data.timer_id, 'sumidongphuoverflow2m');
  assert.equal(bgMod.DONG_PHU_OVERFLOW_TIMER_ID, 'sumidongphuoverflow2m');
  const tickLoop = tickEv.elements.find((e) => e.type === 'action' && e.data?.data?.type === 'loop');
  assert.ok(tickLoop, 'Overflow Tick 2m must contain bounded loop node');
  assert.equal(tickLoop.data.data.loop_over, 'count');
  assert.equal(String(tickLoop.data.data.count), '8');
  const tickStr = collectStrings(tickEv.elements).join('\n');
  assert.match(tickStr, /\/api\/dongphu\/tick\?bg=1/);
  assert.match(tickStr, /\/api\/dongphu\/reconcile\?bg=1/);
  assert.match(tickStr, /discord\.com\/api\/v10\/guilds\/1026096141273661450\/voice-states\//);

  // [I1] Verify dpt_rec_api passes voiceStatus: "{dpt_vs_res.status}" to /api/dongphu/reconcile?bg=1
  const dptRecNode = tickEv.elements.find((e) => e.id === 'dpt_rec_api');
  assert.ok(dptRecNode, 'dpt_rec_api must exist in SuMi — Động Phủ (Overflow Tick 2m)');
  const dptRecBody = JSON.parse(dptRecNode.data.data.request_options.rawBody);
  assert.equal(dptRecBody.actualChannelId, '{dpt_vs_res.response.channel_id}');
  assert.equal(dptRecBody.voiceStatus, '{dpt_vs_res.status}');

  // 4.6 Unified Release Planner (chains Ack sweep + Tab 8 potions on /shop) & Hardened --apply Runner
  assert.equal(typeof bgMod.buildV26ReleasePlanFromInventory, 'function');
  assert.equal(typeof bgMod.assertValidLiveDongPhuChannelIds, 'function');
  assert.equal(typeof bgMod.executeV26ReleaseDeploy, 'function');

  // Placeholder channel IDs MUST be rejected by --apply
  assert.throws(
    () => bgMod.assertValidLiveDongPhuChannelIds(bgMod.DEFAULT_PLACEHOLDER_CHANNEL_IDS),
    /placeholder/i,
  );
  await assert.rejects(
    () =>
      bgMod.executeV26ReleaseDeploy({
        apply: true,
        channelIds: bgMod.DEFAULT_PLACEHOLDER_CHANNEL_IDS,
      }),
    /placeholder/i,
  );

  const real8Ids = [
    '1950000000000000201',
    '1950000000000000202',
    '1950000000000000203',
    '1950000000000000204',
    '1950000000000000205',
    '1950000000000000206',
    '1950000000000000207',
    '1950000000000000208',
  ];
  const { inventory: baseInv } = bgMod.loadOfflineInventorySnapshot();
  // Clone /shop with an explicit v2.5 Ack label injected so we prove chaining both transforms on /shop!
  const shopWithV25Ack = JSON.parse(JSON.stringify(rawShopEls));
  shopWithV25Ack.push({
    id: 'synthetic_v25_ack_btn_probe',
    type: 'action',
    position: { x: 0, y: 0 },
    data: {
      node_options: {
        title: 'Send or Edit a Message',
        description: 'Send or edit a message with optional buttons and select menus.',
        value: 'advanced_message',
        isActionBlock: false,
      },
      data: {
        type: 'advanced_message',
        validated: true,
        messageType: 'basic',
        useComponentsV2: false,
        target: { reply: true },
        success_handles: false,
        message: {
          content: '',
          embeds: [
            {
              title: '<a:su_sparkle:1573411649543737426> ĐÃ XÁC NHẬN CẬP NHẬT v2.5',
              description: 'Xác Nhận Đã Đọc & Nhận Quà v2.5',
              color: '#38bdf8',
              url: '',
              thumbnail: { url: '' },
              image: { url: '' },
              footer: { text: '', icon_url: '' },
            },
          ],
        },
        components: [],
        componentsV2Data: null,
        reactions: '',
      },
    },
  });

  const synthInv = {
    ...baseInv,
    slash: (baseInv.slash || []).map((c) =>
      c.name === 'shop'
        ? { ...c, compressed_tree: LZString.compressToBase64(JSON.stringify(shopWithV25Ack)) }
        : c,
    ),
    event: [...(baseInv.event || [])],
    timed_events: [...(baseInv.timed_events || [])],
  };

  const plan = bgMod.buildV26ReleasePlanFromInventory(synthInv, real8Ids);
  const shopItems = plan.slashQueue.filter((q) => q.name === 'shop');
  assert.equal(shopItems.length, 1, '/shop must appear exactly once in slashQueue with chained transforms');
  const chainedShopStr = collectStrings(shopItems[0].elements).join('\n');
  assert.equal(/ĐÃ XÁC NHẬN CẬP NHẬT v2\.5/i.test(chainedShopStr), false);
  assert.equal(/Xác Nhận Đã Đọc & Nhận Quà v2\.5/i.test(chainedShopStr), false);
  assert.match(chainedShopStr, /ĐÃ XÁC NHẬN CẬP NHẬT v2\.6/);
  assert.ok(shopItems[0].elements.some((e) => e.id === 'sel_shop_potions'));
  assert.equal(plan.eventQueue.length, 4);

  // Mocked --apply end-to-end execution test (backup -> timed_events sync -> slash & event saves -> post-save LZ audit)
  const liveMockState = {
    slash: JSON.parse(JSON.stringify(synthInv.slash)),
    event: JSON.parse(JSON.stringify(synthInv.event)),
    timed_events: [],
  };
  let backupSaved = null;
  let timedSynced = null;
  const deployedItems = [];

  const applyResult = await bgMod.executeV26ReleaseDeploy({
    apply: true,
    channelIds: real8Ids,
    deps: {
      ensureBuilderMountedFn: async () => ({ hasStore: true, hasCb: true, hasBot: true }),
      scanInventoryFn: async () => ({
        exportedAt: new Date().toISOString(),
        botId: '916469360401453067',
        slash: JSON.parse(JSON.stringify(liveMockState.slash)),
        event: JSON.parse(JSON.stringify(liveMockState.event)),
        timed_events: JSON.parse(JSON.stringify(liveMockState.timed_events)),
      }),
      writeBackupFn: (filePath, invData) => {
        backupSaved = { filePath, slashCount: invData.slash.length };
      },
      syncTimedEventFn: async (spec) => {
        timedSynced = spec;
        const idx = liveMockState.timed_events.findIndex((t) => t.id === spec.id);
        if (idx >= 0) liveMockState.timed_events[idx] = spec;
        else liveMockState.timed_events.push(spec);
        return { ok: true, id: spec.id };
      },
      deployItemFn: async (item) => {
        deployedItems.push({ kind: item.kind, name: item.name });
        const comp = LZString.compressToBase64(JSON.stringify(item.elements));
        const list = item.kind === 'event' ? liveMockState.event : liveMockState.slash;
        const existingIdx = list.findIndex((x) => x.name === item.name);
        const savedObj = {
          kind: item.kind,
          name: item.name,
          groupId: item.groupId,
          enabled: true,
          compressed_tree: comp,
        };
        if (existingIdx >= 0) list[existingIdx] = savedObj;
        else list.push(savedObj);
        return {
          ok: true,
          kind: item.kind,
          name: item.name,
          probText: 'No problems',
          canSave: true,
          builderSaveRequired: false,
        };
      },
    },
  });

  assert.equal(applyResult.ok, true);
  assert.equal(applyResult.mode, 'live-cdp-apply');
  assert.ok(backupSaved && backupSaved.slashCount > 50);
  assert.equal(timedSynced?.id, 'sumidongphuoverflow2m');
  assert.equal(applyResult.audit.stalePreV26AckCount, 0);
  assert.equal(applyResult.audit.updatesVersionChoices, 20);
  assert.equal(applyResult.audit.shopPotionsOptionCount, 9);
  assert.equal(applyResult.audit.customEventsVerifiedCount, 4);
  assert.equal(applyResult.audit.overflowTimerRegistered, true);

  // [C1] Verify executeV26ReleaseDeploy({ apply: true }) falls back to tracked dong_phu_channels.json when --channels / channelIds is omitted
  const tmpFallbackDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sumi-bg-fallback-c1-'));
  try {
    const populatedTrackedPath = path.join(tmpFallbackDir, 'dong_phu_channels.json');
    const channelMapObj = {};
    for (let i = 0; i < DONG_PHU_CHAMBERS.length; i += 1) {
      channelMapObj[DONG_PHU_CHAMBERS[i].chamber_id] = real8Ids[i];
    }
    fs.writeFileSync(
      populatedTrackedPath,
      JSON.stringify({
        guild_id: '1026096141273661450',
        category_id: '1950000000000000200',
        channel_map: channelMapObj,
      }),
      'utf8',
    );
    const resolvedFromTracked = bgMod.resolveDeployDongPhuChannelIds({
      defaultConfigPath: populatedTrackedPath,
    });
    assert.deepEqual(resolvedFromTracked, real8Ids);
  } finally {
    fs.rmSync(tmpFallbackDir, { recursive: true, force: true });
  }
});

// ============================================================================
// 5. Web Wiki Ver 2.6 Offline Build & Manifest Parity
// ============================================================================
test('Web Wiki Ver 2.6: WIKI_METADATA.version=2.6, 75 commands, 76 items_guide, new FAQs <= 55 words, R2 manifest parity, 0 Unicode emojis', async () => {
  const portalDataMod = await import('../../scripts/wiki_v2_1_portal_data.mjs');
  const syncMod = await import('../../scripts/sync_discord_and_wiki.mjs');

  assert.equal(portalDataMod.WIKI_METADATA?.version, '2.6');

  const commandsJson = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'sumi-wiki/data/commands.json'), 'utf8'),
  );
  const guidesJson = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'sumi-wiki/data/guides.json'), 'utf8'),
  );
  const changelogsJson = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'sumi-wiki/data/changelogs.json'), 'utf8'),
  );
  const glossaryJson = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'sumi-wiki/data/glossary.json'), 'utf8'),
  );
  const r2Manifest = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'src/config/r2_manifest.json'), 'utf8'),
  );

  assert.equal(commandsJson.version, '2.6');
  assert.equal(commandsJson.commands.length, 75);
  assert.ok(commandsJson.commands.some((c) => c.name === '/dongphu'));
  const ttWikiCmd = commandsJson.commands.find((c) => c.name === '/thutrieu');
  assert.ok(ttWikiCmd, '/thutrieu must exist in commands.json');
  const ttWikiBlob = JSON.stringify(ttWikiCmd);
  assert.equal(ttWikiBlob.includes('900 LT'), false, 'commands.json /thutrieu must not claim 900 LT duplicate hatch');
  assert.match(ttWikiBlob, /180 LT/, 'commands.json /thutrieu must state +180 LT duplicate hatch');
  assert.equal(ttWikiBlob.includes('-15% Trọc Khí'), false, 'commands.json /thutrieu must not state -15% Trọc Khí');
  assert.match(ttWikiBlob, /-18% Trọc Khí/);

  const ttGlossary = (glossaryJson.terms || []).find((t) => t.id === 'thu_trieu_minigames');
  assert.ok(ttGlossary, 'glossary.json must contain thu_trieu_minigames');
  assert.equal(ttGlossary.summary.includes('-15% Trọc Khí'), false);
  assert.match(ttGlossary.summary, /-18% Trọc Khí/);

  assert.equal(guidesJson.items_guide.length, 76);
  for (const pot of DONG_PHU_POTIONS) {
    assert.ok(
      guidesJson.items_guide.some((it) => it.id === pot.item_id),
      `guides.json items_guide missing ${pot.item_id}`,
    );
  }

  assert.ok(guidesJson.faqs.length >= 88, `Expected >= 88 FAQs, got ${guidesJson.faqs.length}`);
  for (const faqItem of guidesJson.faqs) {
    const words = String(faqItem.answer || '').trim().split(/\s+/).filter(Boolean).length;
    assert.ok(words <= 55, `FAQ ${faqItem.id} exceeds 55 words (${words})`);
  }

  assert.equal(changelogsJson.latest_version, '2.6');
  assert.equal(changelogsJson.items.length, 23);

  const parity = syncMod.verifyWikiManifestParity(
    r2Manifest,
    path.join(REPO_ROOT, 'sumi-wiki/data'),
  );
  assert.equal(parity.ok, true, `R2 manifest parity failed: ${JSON.stringify(parity.mismatches)}`);

  // [I4] Verify fixed rental discount copy, 420->220 / 200->400 LT/h rates, 3h–12h range, and 2-group label
  const dpWikiCmd = commandsJson.commands.find((c) => c.name === '/dongphu');
  assert.ok(dpWikiCmd, '/dongphu must exist in commands.json');
  assert.equal(
    dpWikiCmd.kpi.cost_tax,
    '18.000 LT / 7 ngày / phòng (giá cố định; giảm giá Role Shop áp dụng khi mua Linh Dược tại /shop) • Đổi phòng 3.000 LT giữ 100% hạn dư',
  );

  const dpGlossary = (glossaryJson.terms || []).find((t) => t.id === 'dong_phu_tien_khi');
  assert.ok(dpGlossary, 'glossary.json must contain dong_phu_tien_khi');
  assert.equal(dpGlossary.title.includes('4h–12h'), false);
  assert.match(dpGlossary.title, /3h–12h/);
  assert.equal(dpGlossary.summary.includes('320 LT/giờ'), false);
  assert.match(dpGlossary.summary, /420->220 hoặc 200->400 LT\/giờ/);
  assert.match(dpGlossary.summary, /3h–12h/);

  const v26WikiChangelog = changelogsJson.items.find((c) => c.version === '2.6');
  assert.ok(v26WikiChangelog);
  const v26Blob = JSON.stringify(v26WikiChangelog);
  assert.equal(v26Blob.includes('4h–12h'), false);
  assert.equal(v26Blob.includes('Bền Bỉ / Thăng Hoa'), false);
  assert.match(v26Blob, /3h–12h/);
  assert.match(v26Blob, /Tốc Tu 0–8h \/ Bế Quan >8h/);
});
