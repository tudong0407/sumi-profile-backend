/**
 * tests/tier1-features/v2-7-release-botghost-ingest.test.js
 *
 * Comprehensive TDD verification suite for SuMi Ver 2.7 Task 4A:
 *   1. `src/data/changelogs.js`: `LATEST_VERSION === '2.7'`, `V27_CHANGELOG` matches
 *      `V27_UPDATE_GIFT_BUNDLE` (`0` LT, `2× wish_silk_ribbon`), 4 pages `< 3.800` chars,
 *      `0` raw Unicode pictographs, single-level `\u00A0\u00A0↳`, and `0` silent F850–F1000 buff leaks.
 *   2. `src/data/aiKnowledgeBase.js`: Ver 2.7 totals (`274` Pets incl. Angel, `526` Equips / `162` Cứu Cực,
 *      `96` Domains), `/uocnguyen` slice & routing, Bí Cảnh F12 Pity `36`, Anti-Clone 4 lớp, pruned/merged commands
 *      (giữ `/coinflip`), all pairs `<= 1800` chars, `0` Unicode pictographs, and `0` silent F850–F1000 leaks.
 *   3. `scripts/ingest_v2_7_mega_assets.mjs`: 307 Master entries, strict `--dry-run` default,
 *      4-type `@napi-rs/canvas` normalization (`1254×1254` WebP, `512×512` `*_hn.webp`, `1000×1000` Frame PNG,
 *      `1600×800` BG without black cutout), `128×128` Vault PNG `< 128 KB`, and Vault #1–#6 capacity/spillover report.
 *   4. `scripts/deploy_v2_7_release_botghost.mjs`: `/uocnguyen`, `/updates` (21 versions `2.7..1.1`),
 *      `/gieoque` (`+Thắp Linh Hương`), `/marry` (`+2-step Ly Hôn`), `/autoroll` (`+signature`),
 *      Ack Sweep `v2.6 -> v2.7`, `RETIRED_V27_COMMANDS` (preserving `coinflip`), strict graph/regex/URL/emoji checks,
 *      and `0` silent F850–F1000 leaks.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import LZString from 'lz-string';
import { createCanvas, loadImage } from '@napi-rs/canvas';

import * as changelogsMod from '../../src/data/changelogs.js';
import { V27_UPDATE_GIFT_BUNDLE } from '../../src/services/updateGateService.js';
import {
  AI_KNOWLEDGE_SLICES,
  selectRelevantKnowledgeSlices,
} from '../../src/data/aiKnowledgeBase.js';
import {
  EMOJI_VAULT_GUILDS,
  DEFAULT_MASTER_JSON_PATH,
  DEFAULT_SOURCE_DIR,
  parseEmojiVaultGuildName,
  discoverEmojiVaultGuildsViaBotGhostCdp,
  parseIngestCliArgs,
  classifyV27AssetKind,
  planV27MegaIngestion,
  normalizeV27AssetBuffer,
  buildDiscordEmojiUploadPayload,
  buildVaultCapacityReport,
  runV27MegaAssetIngest,
} from '../../scripts/ingest_v2_7_mega_assets.mjs';
import {
  ACK_BTN_V27_LABEL,
  AUTOROLL_DESC_V27,
  QUAYTRAN_AWAKEN_MODAL_TITLE_V27,
  QUAYTRAN_WISHLIST_MODAL_TITLE_V27,
  QUAYTRAN_AUTOROLL_MODAL_TITLE_V27,
  RETIRED_V27_COMMANDS,
  PRESERVED_V27_MINIGAME_COMMANDS,
  buildUocNguyenV27Command,
  buildUpdatesV27Command,
  patchGieoQueWithIncense,
  patchMarryWithTwoStepDivorce,
  patchAutorollWithSignaturePool,
  patchQuayTranWithAwakenFees,
  patchCommandV26ToV27AckLabels,
  loadOfflineInventorySnapshot,
  buildV27ReleasePlanFromInventory,
  findStalePreV27AckRefsInInventory,
  runOfflineDryRunValidation,
} from '../../scripts/deploy_v2_7_release_botghost.mjs';
import { assertStrictBotGhostGraph } from '../../scripts/deploy_v2_2_wave5_botghost.mjs';
import { validateGraph, validateRegexSafety } from '../../scripts/ga_builder_lib.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');

const UNICODE_PICTO_RE = /(?:\p{Extended_Pictographic}|\uFE0F)/u;
const SILENT_TOWER_BUFF_LEAK_RE = /F850.{0,30}(?:buff|tăng sức mạnh|\+12%|\+50%|quái tháp|chỉ số địch)|tăng.{0,20}(?:quái|thủ tháp).{0,20}F850|buff ngầm|silent.{0,15}buff/i;

function getBackupElements(cmdName) {
  const { inventory } = loadOfflineInventorySnapshot();
  const cmd = (inventory.slash || []).find((c) => c?.name === cmdName);
  assert.ok(cmd, `Backup snapshot must include /${cmdName}`);
  if (Array.isArray(cmd.elements)) return cmd.elements;
  const dec =
    LZString.decompressFromBase64(cmd.compressed_tree) ||
    LZString.decompress(cmd.compressed_tree);
  return JSON.parse(dec);
}

// ============================================================================
// 1. Ver 2.7 Changelog (`LATEST_VERSION === '2.7'`)
// ============================================================================
test('1. Ver 2.7 Changelog matches V27_UPDATE_GIFT_BUNDLE, 4 pages < 3800 chars, 0 Unicode emojis & 0 silent F850-F1000 leaks', () => {
  const {
    LATEST_VERSION,
    V27_CHANGELOG,
    CHANGELOGS,
    getChangelogByVersion,
    getChangelogPayload,
  } = changelogsMod;

  assert.equal(LATEST_VERSION, '2.7');
  assert.ok(V27_CHANGELOG, 'V27_CHANGELOG must be exported');
  assert.equal(CHANGELOGS[0], V27_CHANGELOG);
  assert.equal(CHANGELOGS.length, 24);
  assert.equal(getChangelogByVersion('2.7'), V27_CHANGELOG);

  assert.equal(V27_CHANGELOG.version, '2.7');
  assert.equal(V27_CHANGELOG.is_big_update, true);
  assert.equal(V27_CHANGELOG.ack_reward_lt, V27_UPDATE_GIFT_BUNDLE.linh_thach);
  assert.equal(V27_CHANGELOG.ack_reward_bundle.linh_thach, 0);
  assert.equal(V27_CHANGELOG.ack_reward_bundle.red_gold_crystals, 0);
  assert.deepEqual(
    V27_CHANGELOG.ack_reward_bundle.items.map((x) => ({
      item_id: x.item_id,
      item_category: x.item_category,
      quantity: x.quantity,
      ignore_cap: x.ignore_cap,
      label: x.label,
    })),
    V27_UPDATE_GIFT_BUNDLE.items.map((x) => ({
      item_id: x.item_id,
      item_category: x.item_category,
      quantity: x.quantity,
      ignore_cap: x.ignore_cap,
      label: x.label,
    })),
  );
  assert.equal(V27_CHANGELOG.ack_reward_summary, V27_UPDATE_GIFT_BUNDLE.summary);
  assert.equal(V27_CHANGELOG.pages.length, 4);

  const rendered = V27_CHANGELOG.pages.map((p) => getChangelogPayload('2.7', p.page));
  for (const r of rendered) {
    assert.equal(r.success, true);
    assert.ok(r.description.length < 3800, `Page ${r.page} length ${r.description.length} >= 3800`);
    assert.equal(UNICODE_PICTO_RE.test(r.title), false, `Page ${r.page} title contains raw Unicode emoji`);
    assert.equal(UNICODE_PICTO_RE.test(r.description), false, `Page ${r.page} description contains raw Unicode emoji`);
    assert.equal(/\u00A0\u00A0\u00A0\u00A0↳/.test(r.description), false, 'No 2-level nesting');
  }

  const allText = [
    V27_CHANGELOG.title,
    V27_CHANGELOG.summary,
    ...rendered.map((r) => `${r.title}\n${r.description}`),
  ].join('\n');

  assert.equal(UNICODE_PICTO_RE.test(allText), false);
  assert.equal(SILENT_TOWER_BUFF_LEAK_RE.test(allText), false, 'Must NEVER leak silent F850-F1000 Tower buff');
  assert.match(allText, /\/uocnguyen/);
  assert.match(allText, /2\.000.*6\.000.*18\.000/);
  assert.match(allText, /274/);
  assert.match(allText, /526/);
  assert.match(allText, /162/);
  assert.match(allText, /96/);
  assert.match(allText, /Thiên Thần.*Angel/i);
  assert.match(allText, /1\.14/);
  assert.match(allText, /\+8%\s*SPD/);
  assert.match(allText, /\/autoroll/);
  assert.match(allText, /36/);
  assert.match(allText, /F600.?F1000/);
  assert.match(allText, /15 thẻ\/ngày/);
  assert.match(allText, /\/coinflip/);
  assert.match(allText, /80 TT \+ 80\.000 LT/);
  assert.match(allText, /160 TT \+ 180\.000 LT/);
});

// ============================================================================
// 2. AI Knowledge Base Ver 2.7
// ============================================================================
test('2. AI Knowledge Base reflects Ver 2.7 + Plan 2.7B, <= 1800 char pairs, 0 Unicode emojis & 0 silent F850-F1000 leaks', () => {
  const allKb = Object.values(AI_KNOWLEDGE_SLICES).join('\n');
  assert.equal(UNICODE_PICTO_RE.test(allKb), false);
  assert.equal(/[\u0400-\u04FF]/.test(allKb), false, 'No Cyrillic lookalikes');
  assert.equal(SILENT_TOWER_BUFF_LEAK_RE.test(allKb), false, 'Must NEVER leak silent F850-F1000 Tower buff');

  assert.match(AI_KNOWLEDGE_SLICES.core, /v2\.7/i);
  assert.match(AI_KNOWLEDGE_SLICES.core, /274/);
  assert.match(AI_KNOWLEDGE_SLICES.core, /526/);
  assert.match(AI_KNOWLEDGE_SLICES.core, /162/);
  assert.match(AI_KNOWLEDGE_SLICES.core, /96/);
  assert.match(AI_KNOWLEDGE_SLICES.combat, /Pity 36/);
  assert.match(AI_KNOWLEDGE_SLICES.economy_reset_drop, /\/coinflip/);
  assert.match(AI_KNOWLEDGE_SLICES.signature_phap_tuong, /80 TT \+ 80\.000 LT/);
  assert.match(AI_KNOWLEDGE_SLICES.signature_phap_tuong, /160 TT \+ 180\.000 LT/);
  assert.match(AI_KNOWLEDGE_SLICES.uocnguyen, /\/uocnguyen/);

  const keys = Object.keys(AI_KNOWLEDGE_SLICES);
  for (const k1 of keys) {
    for (const k2 of keys) {
      if (k1 === k2) continue;
      const pairLen = AI_KNOWLEDGE_SLICES[k1].length + 2 + AI_KNOWLEDGE_SLICES[k2].length;
      assert.ok(pairLen <= 1800, `Slice pair (${k1}, ${k2}) exceeded 1800 chars: ${pairLen}`);
    }
  }

  assert.ok(selectRelevantKnowledgeSlices('lệnh /uocnguyen thả hoa đăng phúc duyên').keys.includes('uocnguyen'));
  assert.ok(selectRelevantKnowledgeSlices('autoroll đài quay trấn cứu cực').keys.includes('economy_reset_drop'));
  assert.ok(selectRelevantKnowledgeSlices('chủng tộc thiên thần angel set 2/3').keys.includes('signature_phap_tuong'));
});

// ============================================================================
// 3. Asset Ingest Ver 2.7 (`ingest_v2_7_mega_assets.mjs`)
// ============================================================================
test('3A. ingest_v2_7_mega_assets CLI defaults (--dry-run), 307 Master plan & Vault #1-#10 capacity report', async () => {
  const defArgs = parseIngestCliArgs([]);
  assert.equal(defArgs.dryRun, true);
  assert.equal(defArgs.apply, false);
  assert.equal(defArgs.promptsPath, DEFAULT_MASTER_JSON_PATH);
  assert.equal(defArgs.sourceDir, DEFAULT_SOURCE_DIR);
  assert.equal(EMOJI_VAULT_GUILDS.length, 12);

  const plan = planV27MegaIngestion();
  assert.equal(plan.totalEntries, 307);
  assert.deepEqual(plan.countsByKind, {
    standard_sprite: 266,
    hn_medallion: 13,
    frame: 27,
    background: 1,
  });
  assert.equal(plan.vaultCapacityReport.totalManifestEmojisNeeded, 279);
  assert.equal(plan.vaultCapacityReport.totalStaticCapacity, 600);
  assert.equal(plan.vaultCapacityReport.shortfallStaticSlots, 0);
  assert.equal(plan.vaultCapacityReport.needsVault7, false);
  assert.match(plan.vaultCapacityReport.summaryLine, /Vault #1-#12/);

  const dryRes = await runV27MegaAssetIngest(['--dry-run'], { silent: true });
  assert.equal(dryRes.mode, 'DRY-RUN');
  assert.equal(dryRes.writtenFiles, 0);

  // Explicit 6-vault capacity shortfall scenario (simulating pre-Vault #7 limit)
  const sixGuildUsedEmojis = Object.fromEntries(
    Array.from({ length: 36 }, (_, i) => [`pre_${i}`, { guild_id: EMOJI_VAULT_GUILDS[0].id, animated: false }]),
  );
  const sixVaultShortfall = buildVaultCapacityReport({
    totalManifestEmojisNeeded: 279,
    desiredEntries: Array.from({ length: 279 }, (_, i) => ({ emoji_key: `s_${i}` })),
    customEmojis: sixGuildUsedEmojis,
    vaultGuilds: EMOJI_VAULT_GUILDS.slice(0, 6),
  });
  assert.equal(sixVaultShortfall.totalStaticCapacity, 300);
  assert.equal(sixVaultShortfall.totalStaticRemaining, 264);
  assert.equal(sixVaultShortfall.shortfallStaticSlots, 15);
  assert.equal(sixVaultShortfall.needsVault7, true);
  assert.match(sixVaultShortfall.summaryLine, /NEEDS VAULT #7/);

  // Dynamic Vault #1..#10 name parsing & live auto-discovery sorting
  assert.deepEqual(parseEmojiVaultGuildName('Vault Emoji #1'), { order: 1, name: 'Vault Emoji #1' });
  assert.deepEqual(parseEmojiVaultGuildName('Emoji Vault # 10'), { order: 10, name: 'Emoji Vault # 10' });
  assert.deepEqual(parseEmojiVaultGuildName('Emoji Vault (Fuyumi) #7'), { order: 7, name: 'Emoji Vault (Fuyumi) #7' });
  assert.equal(parseEmojiVaultGuildName('SuMi Family Main Server'), null);

  const mockGuilds = [
    { id: '9999', name: 'SuMi Family' },
    { id: '1010', name: 'Emoji Vault # 10' },
    { id: '1007', name: 'Emoji Vault (Fuyumi) #7' },
    ...EMOJI_VAULT_GUILDS.slice(0, 6).map((g) => ({ id: g.id, name: g.name })),
    { id: '1008', name: 'Emoji Vault #8' },
    { id: '1009', name: 'Emoji Vault #9' },
  ];
  const discovered = await discoverEmojiVaultGuildsViaBotGhostCdp(
    async () => ({ status: 200, response: mockGuilds }),
  );
  assert.equal(discovered.length, 10);
  assert.deepEqual(discovered.map((g) => g.order), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

  const tenVaultReport = buildVaultCapacityReport({
    totalManifestEmojisNeeded: 279,
    desiredEntries: Array.from({ length: 279 }, (_, i) => ({ emoji_key: `ev_${i}` })),
    customEmojis: {},
    vaultGuilds: discovered,
  });
  assert.equal(tenVaultReport.totalVaultGuilds, 10);
  assert.equal(tenVaultReport.totalStaticCapacity, 500);
  assert.equal(tenVaultReport.shortfallStaticSlots, 0);
  assert.equal(tenVaultReport.needsVault7, false);
  assert.match(tenVaultReport.summaryLine, /Vault #1-#10/);
});

test('3B. ingest_v2_7_mega_assets routes all 4 canvas types cleanly via @napi-rs/canvas', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sumi-v27-ingest-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  assert.equal(classifyV27AssetKind({ id: 'wish_silk_ribbon', target_rel_path: 'assets/items/wish_silk_ribbon.webp' }), 'standard_sprite');
  assert.equal(classifyV27AssetKind({ id: 'thanh_linh_angel_hn', target_rel_path: 'assets/hon_nguyen_icons/thanh_linh_angel_hn.webp' }), 'hn_medallion');
  assert.equal(classifyV27AssetKind({ id: 'frame_hoa_dang_linh_thu', target_rel_path: 'assets/frames/frame_hoa_dang_linh_thu.png' }), 'frame');
  assert.equal(classifyV27AssetKind({ id: 'bg_linh_thu_uoc_nguyen', target_rel_path: 'assets/backgrounds/bg_linh_thu_uoc_nguyen.png' }), 'background');

  // 1) Standard sprite 1254x1254 (~0.76 fill, 4 corners alpha == 0, interior black kept) + 128x128 PNG < 128KB
  const sprCanvas = createCanvas(800, 800);
  const sCtx = sprCanvas.getContext('2d');
  sCtx.fillStyle = '#000000';
  sCtx.fillRect(0, 0, 800, 800);
  sCtx.fillStyle = '#f472b6';
  sCtx.fillRect(150, 150, 500, 500);
  sCtx.fillStyle = '#020202';
  sCtx.fillRect(350, 350, 100, 100);
  const sprPath = path.join(tmpDir, 'spr.png');
  fs.writeFileSync(sprPath, await sprCanvas.encode('png'));

  const normSpr = await normalizeV27AssetBuffer(sprPath, 'standard_sprite');
  assert.equal(normSpr.width, 1254);
  assert.equal(normSpr.height, 1254);
  assert.equal(normSpr.format, 'webp');
  const sprImg = await loadImage(normSpr.buffer);
  const sprChk = createCanvas(1254, 1254);
  sprChk.getContext('2d').drawImage(sprImg, 0, 0);
  const sprPx = sprChk.getContext('2d').getImageData(0, 0, 1254, 1254).data;
  assert.equal(sprPx[3], 0);
  assert.equal(sprPx[(1253 * 1254 + 1253) * 4 + 3], 0);
  assert.equal(sprPx[(627 * 1254 + 627) * 4 + 3], 255, 'Interior dark detail must remain opaque');

  const emPayload = await buildDiscordEmojiUploadPayload({ normalizedBuffer: normSpr.buffer });
  assert.equal(emPayload.width, 128);
  assert.equal(emPayload.height, 128);
  assert.ok(emPayload.byteLength < 128 * 1024);

  // 2) Medallion *_hn.webp 512x512 with 4 outer corners alpha == 0
  const medNorm = await normalizeV27AssetBuffer(sprPath, 'hn_medallion');
  assert.equal(medNorm.width, 512);
  assert.equal(medNorm.height, 512);
  assert.equal(medNorm.format, 'webp');
  const medImg = await loadImage(medNorm.buffer);
  const medChk = createCanvas(512, 512);
  medChk.getContext('2d').drawImage(medImg, 0, 0);
  const medPx = medChk.getContext('2d').getImageData(0, 0, 512, 512).data;
  assert.equal(medPx[3], 0);
  assert.equal(medPx[(511 * 512 + 511) * 4 + 3], 0);

  // 3) Frame 1000x1000 PNG preserving inner circle transparency & 4 corners alpha == 0
  const frCanvas = createCanvas(1000, 1000);
  const fCtx = frCanvas.getContext('2d');
  fCtx.strokeStyle = '#fbbf24';
  fCtx.lineWidth = 140;
  fCtx.beginPath();
  fCtx.arc(500, 500, 400, 0, Math.PI * 2);
  fCtx.stroke();
  const frPath = path.join(tmpDir, 'frame_test.png');
  fs.writeFileSync(frPath, await frCanvas.encode('png'));
  const frNorm = await normalizeV27AssetBuffer(frPath, 'frame');
  assert.equal(frNorm.width, 1000);
  assert.equal(frNorm.height, 1000);
  assert.equal(frNorm.format, 'png');
  const frImg = await loadImage(frNorm.buffer);
  const frChk = createCanvas(1000, 1000);
  frChk.getContext('2d').drawImage(frImg, 0, 0);
  const frPx = frChk.getContext('2d').getImageData(0, 0, 1000, 1000).data;
  assert.equal(frPx[(500 * 1000 + 500) * 4 + 3], 0, 'Inner circle must stay transparent');
  assert.equal(frPx[3], 0, 'Corner must stay transparent');

  // 4) Background 1600x800 (NO black flood-cutout!)
  const bgCanvas = createCanvas(1200, 600);
  const bCtx = bgCanvas.getContext('2d');
  bCtx.fillStyle = '#050508';
  bCtx.fillRect(0, 0, 1200, 600);
  const bgPath = path.join(tmpDir, 'bg_test.png');
  fs.writeFileSync(bgPath, await bgCanvas.encode('png'));
  const bgNorm = await normalizeV27AssetBuffer(bgPath, 'background', { targetExt: '.png' });
  assert.equal(bgNorm.width, 1600);
  assert.equal(bgNorm.height, 800);
  assert.equal(bgNorm.format, 'png');
  const bgImg = await loadImage(bgNorm.buffer);
  const bgChk = createCanvas(1600, 800);
  bgChk.getContext('2d').drawImage(bgImg, 0, 0);
  const bgPx = bgChk.getContext('2d').getImageData(0, 0, 1600, 800).data;
  assert.equal(bgPx[3], 255, 'Background dark corners must NOT be cut out');
});

// ============================================================================
// 4. BotGhost Ver 2.7 Release Deployer (`deploy_v2_7_release_botghost.mjs`)
// ============================================================================
test('4A. /uocnguyen & /updates v2.7 builders pass strict BotGhost checks, ?bg=1, who_can_press=user, 0 Unicode emojis', () => {
  const unCmd = buildUocNguyenV27Command();
  assert.equal(unCmd.name, 'uocnguyen');
  const unVer = assertStrictBotGhostGraph(unCmd, '/uocnguyen');
  assert.ok(unVer.els.length >= 60);

  const unJson = JSON.stringify(unCmd.elements);
  assert.equal(UNICODE_PICTO_RE.test(unJson), false);
  assert.match(unJson, /\/api\/uocnguyen\/hub\/\{user_id\}\?bg=1/);
  assert.match(unJson, /\/api\/uocnguyen\/offer\?bg=1/);
  assert.match(unJson, /\/api\/uocnguyen\/claim-bloom\?bg=1/);
  assert.match(unJson, /\/api\/uocnguyen\/shop-buy\?bg=1/);
  assert.match(unJson, /\/api\/uocnguyen\/equip-title\?bg=1/);
  assert.match(unJson, /\/api\/uocnguyen\/donors\?bg=1/);

  const shopMenu = unCmd.elements.find((e) => e.id === 'sel_un_shop');
  assert.equal(shopMenu.data.data.basic_options.length, 10);
  const buffMenu = unCmd.elements.find((e) => e.id === 'sel_un_sky_buff');
  assert.equal(buffMenu.data.data.basic_options.length, 4);

  for (const el of unCmd.elements) {
    if (el.type === 'advMessageButton' || el.type === 'advMessageSelectMenu') {
      assert.equal(el.data.data.who_can_press, 'user', `Interactive node ${el.id} must lock who_can_press=user`);
    }
  }

  const updCmd = buildUpdatesV27Command();
  assert.equal(updCmd.name, 'updates');
  assertStrictBotGhostGraph(updCmd, '/updates (v2.7)');
  assert.ok(updCmd.elements.some((e) => e.id === 'upds_btn_wiki_0'), 'Must keep upds_btn_wiki_0');
  const claimBtn = updCmd.elements.find((e) => e.id === 'btn_upds_claim_1');
  assert.equal(claimBtn.data.data.label, ACK_BTN_V27_LABEL);
  const verSel = updCmd.elements.find((e) => e.id === 'sel_upds_ver');
  assert.equal(verSel.data.data.basic_options.length, 21);
  assert.equal(verSel.data.data.basic_options[0].value, '2.7');
  assert.equal(verSel.data.data.basic_options[20].value, '1.1');
});

test('4B. /gieoque incense merge, /marry 2-step divorce merge, /autoroll signature pool & Ack Sweep idempotency', () => {
  const gqOrig = getBackupElements('gieoque');
  const gqPatched = patchGieoQueWithIncense(gqOrig);
  assertStrictBotGhostGraph(gqPatched, '/gieoque (v2.7)');
  assert.equal(patchGieoQueWithIncense(gqPatched).length, gqPatched.length, '/gieoque patch must be idempotent');
  assert.match(JSON.stringify(gqPatched), /\/api\/gieoque\/incense\?bg=1/);
  const gqIncBtn = gqPatched.find((e) => e.id === 'gq_btn_incense_rr');
  assert.equal(gqIncBtn.data.data.who_can_press, 'user');

  const marryOrig = getBackupElements('marry');
  const marryPatched = patchMarryWithTwoStepDivorce(marryOrig);
  assertStrictBotGhostGraph(marryPatched, '/marry (v2.7)');
  assert.equal(patchMarryWithTwoStepDivorce(marryPatched).length, marryPatched.length, '/marry patch must be idempotent');
  const marryJson = JSON.stringify(marryPatched);
  assert.match(marryJson, /\/api\/marry\/divorce-confirm\?bg=1/);
  assert.match(marryJson, /\/api\/marry\/divorce-execute\?bg=1/);
  assert.match(marryJson, /\/api\/marry\/divorce-cancel\?bg=1/);
  for (const bid of ['m_btn_divorce_confirm', 'm_btn_div_exec', 'm_btn_div_cancel']) {
    const b = marryPatched.find((e) => e.id === bid);
    assert.equal(b.data.data.who_can_press, 'user');
  }

  const arOrig = getBackupElements('autoroll');
  const arPatched = patchAutorollWithSignaturePool(arOrig);
  assertStrictBotGhostGraph(arPatched, '/autoroll (v2.7)');
  const optLoai = arPatched.find((e) => e.id === 'opt_loai');
  const optTarget = arPatched.find((e) => e.id === 'opt_muc_tieu');
  assert.ok(optLoai.data.data.choices.some((c) => c.value === 'signature'));
  assert.ok(optTarget.data.data.choices.some((c) => c.value === 'cuu_cuc'));
  const arApi = arPatched.find((e) => e.id === 'ar_run_api');
  assert.match(arApi.data.data.request_options.url, /\/api\/autoroll\?bg=1$/);

  const qtOrig = getBackupElements('quaytran');
  const qtPatched = patchQuayTranWithAwakenFees(qtOrig);
  assertStrictBotGhostGraph(qtPatched, '/quaytran (v2.7)');
  assert.equal(
    JSON.stringify(patchQuayTranWithAwakenFees(qtPatched)),
    JSON.stringify(qtPatched),
    '/quaytran patch must be idempotent',
  );
  const qtAwkModal = qtPatched.find((e) => e.id === 'qt_m_awk');
  assert.equal(qtAwkModal.data.data.modal_settings.title, QUAYTRAN_AWAKEN_MODAL_TITLE_V27);
  assert.equal(qtAwkModal.data.data.modal_settings.title, 'Thức Tỉnh Trấn (80TT+80kLT | 160TT+180kLT)');
  assert.ok(qtAwkModal.data.data.modal_settings.title.length <= 45);
  const qtWishModal = qtPatched.find((e) => e.id === 'qt_m_wish');
  assert.equal(qtWishModal.data.data.modal_settings.title, QUAYTRAN_WISHLIST_MODAL_TITLE_V27);
  assert.match(qtWishModal.data.data.modal_settings.title, /53 Pet Công Khai/);
  assert.equal(qtPatched.find((e) => e.id === 'qt_btn_r1').data.data.label, 'Quay 1x (1 Vé / 200 LT)');
  assert.equal(qtPatched.find((e) => e.id === 'qt_btn_r10').data.data.label, 'Quay 10x (9 Vé / 1.800 LT)');
  assert.equal(qtPatched.find((e) => e.id === 'qt_btn_tt').data.data.label, 'Đổi 3 TT -> 15 Vé');
  assert.equal(qtPatched.find((e) => e.id === 'qt_btn_lt').data.data.label, 'Mua 15 Vé (3.000 LT)');

  // Ver 2.7 Autoroll Cứu Cực inside /quaytran + /autoroll description & ticket label
  const qtArBtn = qtPatched.find((e) => e.id === 'qt_btn_ar');
  const qtArModal = qtPatched.find((e) => e.id === 'qt_m_ar');
  const qtArAck = qtPatched.find((e) => e.id === 'qt_ack_ar');
  const qtArApi = qtPatched.find((e) => e.id === 'qt_a_ar');
  const qtArOut = qtPatched.find((e) => e.id === 'qt_o_ar');
  assert.ok(qtArBtn && qtArModal && qtArAck && qtArApi && qtArOut, '/quaytran must wire full Auto-Roll Cứu Cực flow');
  assert.equal(qtArBtn.data.data.who_can_press, 'user');
  assert.equal(qtArBtn.data.data.row, '1');
  assert.equal(qtArModal.data.data.modal_settings.title, QUAYTRAN_AUTOROLL_MODAL_TITLE_V27);
  assert.ok(qtArModal.data.data.modal_settings.title.length <= 45);
  for (const field of qtArModal.data.data.modal_settings.components) {
    assert.ok(field.label.length <= 45, `Modal input label '${field.label}' exceeds 45 chars`);
  }
  assert.match(qtArApi.data.data.request_options.url, /\/api\/autoroll\?bg=1$/);
  const qtArBody = JSON.parse(qtArApi.data.data.request_options.rawBody);
  assert.equal(qtArBody.pool, 'signature');
  assert.equal(qtArBody.target, 'cuu_cuc');
  const arRoot = arPatched.find((e) => e.id === 'root');
  assert.equal(arRoot.data.description, AUTOROLL_DESC_V27);
  const optDungVe = arPatched.find((e) => e.id === 'opt_dung_ve');
  assert.equal(optDungVe.data.data.choices.find((c) => c.value === 'true')?.name, 'Ưu tiên dùng Vé (Gacha / Cầu Trấn)');

  const syntheticAck = [
    { id: 'b1', type: 'advMessageButton', data: { data: { label: 'Xác Nhận Đã Đọc & Nhận Quà v2.6' } } },
    { id: 'm1', type: 'action', data: { data: { message: { embeds: [{ title: 'ĐÃ XÁC NHẬN CẬP NHẬT v2.6 (+2.000 LT)', description: '2.600 NP • ?v=2.6' }] } } } },
  ];
  const swept = patchCommandV26ToV27AckLabels(syntheticAck);
  assert.equal(swept.patchedStrings, 2);
  assert.equal(swept.elements[0].data.data.label, ACK_BTN_V27_LABEL);
  assert.match(swept.elements[1].data.data.message.embeds[0].title, /v2\.7/);
  assert.equal(swept.elements[1].data.data.message.embeds[0].description, '2.600 NP • ?v=2.6');
  assert.equal(patchCommandV26ToV27AckLabels(swept.elements).patchedStrings, 0);
});

test('4C. Offline release plan & dry-run pass, 0 stale Ack refs, RETIRED_V27_COMMANDS preserves coinflip, 0 silent Tower leaks', () => {
  assert.deepEqual([...RETIRED_V27_COMMANDS], ['dothach', 'blackjack', 'slots', 'crash', 'thaplinhhuong', 'divorce']);
  assert.equal(RETIRED_V27_COMMANDS.includes('coinflip'), false);
  assert.equal(PRESERVED_V27_MINIGAME_COMMANDS.includes('coinflip'), true);

  const dry = runOfflineDryRunValidation();
  assert.equal(dry.ok, true);
  assert.equal(dry.mode, 'offline-dry-run');
  assert.equal(dry.coinflip_preserved, true);
  assert.equal(dry.rebuilt_updates.versions, 21);
  assert.equal(dry.rebuilt_updates.latest, '2.7');
  assert.equal(dry.total_commands_to_retire, 6);

  const { inventory } = loadOfflineInventorySnapshot();
  const plan = buildV27ReleasePlanFromInventory(inventory);
  for (const item of plan.slashQueue) {
    assert.equal(validateGraph(item.elements).length, 0);
    const json = JSON.stringify(item.elements);
    assert.equal(UNICODE_PICTO_RE.test(json), false, `/${item.name} contains raw Unicode emoji`);
    assert.equal(SILENT_TOWER_BUFF_LEAK_RE.test(json), false, `/${item.name} leaks silent F850-F1000 buff`);
    for (const el of item.elements) {
      if (el.type === 'conditionChild') {
        const cd = el.data?.data;
        if (cd && (cd.type === 'matches_pattern' || cd.type === 'not_matches_pattern')) {
          assert.equal(validateRegexSafety(cd.comparison_value).length, 0);
        }
      }
    }
  }

  const postInv = {
    ...inventory,
    slash: [
      ...(inventory.slash || []).filter((c) => !plan.slashQueue.some((q) => q.name === c.name)),
      ...plan.slashQueue.map((q) => ({
        name: q.name,
        compressed_tree: LZString.compressToBase64(JSON.stringify(q.elements)),
      })),
    ],
  };
  assert.deepEqual(findStalePreV27AckRefsInInventory(postInv), []);
});
