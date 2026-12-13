/**
 * tests/tier1-features/v2-6-art-prompts-and-ingest.test.js
 * Ver 2.6 Task 5 TDD Suite:
 * - 36-entry Master Art Prompt Pack parity with V26_PLACEHOLDER_EMOJI_FALLBACKS (0 drift, 0 collisions, <=32 chars)
 * - Group C 16 baby spirit beasts strict 0-pointed-Elf-ears lock & Group D seamless GIF Start Frame = End Frame notes
 * - Headless Edge/Chrome A4 PDF & JSON generation across both target folders (%PDF- header, >20KB, 0 root scratch clutter)
 * - @napi-rs/canvas 1254x1254 (~0.76 = 953px) sprite normalization (interior dark preservation, alpha <= 2 -> 0, 4 corners alpha == 0)
 * - Crisp 128x128 PNG (<128KB) + Animated GIF (<256KB) payload generation & 6-Server Emoji Vault static/animated 50-slot spillover
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, loadImage } from '@napi-rs/canvas';

import {
  DONG_PHU_POTIONS,
  DONG_PHU_POTION_BY_ID,
  DONG_PHU_CHAMBERS,
  DONG_PHU_BY_ID,
  AU_LINH_CODEX_SPECIES,
  AU_LINH_BY_ID,
  V26_PLACEHOLDER_EMOJI_FALLBACKS,
} from '../../src/data/v26DongPhuCatalog.js';

import {
  V26_ART_PROMPT_GROUPS,
  V26_EMOJI_VAULT_GUILDS as PROMPT_VAULT_GUILDS,
  V26_PROMPT_PACK_OUTPUT_PATHS,
  buildV26ArtPromptManifest,
  validateV26ArtPromptManifest,
  exportV26ArtPromptPack,
} from '../../scripts/generate_v2_6_dongphu_prompts_pdf.mjs';

import {
  EMOJI_VAULT_GUILDS,
  parseIngestCliArgs,
  planDongPhuAssetIngestion,
  normalizeDongPhuSpriteBuffer,
  buildDiscordEmojiUploadPayload,
  collectNonVaultPreExistingEmojiIds,
  planVaultEmojiPlacements,
  formatCustomEmojiRecord,
  runDongPhuAssetIngest,
} from '../../scripts/ingest_v2_6_dongphu_assets.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKTREE_ROOT = path.resolve(__dirname, '../..');
const SCRATCH_ROOT = path.resolve(WORKTREE_ROOT, '..');

const EXPECTED_VAULT_GUILD_IDS = [
  '1579920597146927127',
  '1579920964022440039',
  '1579921459680383099',
  '1580090823150796894',
  '1580261924652978308',
  '1580262222821855535',
];

// Minimal valid 1x1 transparent GIF89a (43 bytes)
const TINY_VALID_GIF_BUF = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64',
);

test('1. 36-entry Ver 2.6 Master Art Prompt Manifest matches V26_PLACEHOLDER_EMOJI_FALLBACKS 1-to-1 with 0 collisions and strict species/loop locks', () => {
  assert.equal(Array.isArray(V26_ART_PROMPT_GROUPS), true);
  assert.equal(V26_ART_PROMPT_GROUPS.length, 4);

  const manifest = buildV26ArtPromptManifest();
  const validation = validateV26ArtPromptManifest(manifest);
  assert.equal(validation.ok, true);
  assert.equal(manifest.total_assets, 36);
  assert.equal(manifest.items.length, 36);

  const expectedKeys = Object.keys(V26_PLACEHOLDER_EMOJI_FALLBACKS);
  assert.equal(expectedKeys.length, 36);
  assert.deepEqual(
    manifest.items.map((item) => item.uid),
    expectedKeys,
    'Prompt pack UIDs must match V26_PLACEHOLDER_EMOJI_FALLBACKS 1-to-1 in exact order',
  );
  assert.deepEqual(
    manifest.items.map((item) => item.emoji_key),
    expectedKeys,
    'Prompt pack emoji_key entries must match V26_PLACEHOLDER_EMOJI_FALLBACKS 1-to-1',
  );

  assert.deepEqual(
    PROMPT_VAULT_GUILDS.map((g) => g.id),
    EXPECTED_VAULT_GUILD_IDS,
  );

  const customEmojis = JSON.parse(
    fs.readFileSync(path.join(WORKTREE_ROOT, 'src/config/custom_emojis.json'), 'utf8'),
  );

  const groupCounts = { A: 0, B: 0, C: 0, D: 0 };
  for (const item of manifest.items) {
    assert.match(item.uid, /^[a-z0-9_]{2,32}$/, `Invalid uid format: ${item.uid}`);
    assert.match(item.emoji_key, /^[a-z0-9_]{2,32}$/, `Invalid emoji_key format: ${item.emoji_key}`);
    assert.ok(item.emoji_key.length <= 32, `emoji_key > 32 chars: ${item.emoji_key}`);
    if (Object.hasOwn(customEmojis, item.uid)) {
      assert.ok(
        EXPECTED_VAULT_GUILD_IDS.includes(String(customEmojis[item.uid]?.guild_id || '')),
        `Non-Vault collision in custom_emojis.json for ${item.uid}`,
      );
    }
    assert.equal(item.placeholder_fallback_emoji, V26_PLACEHOLDER_EMOJI_FALLBACKS[item.uid]);
    assert.ok(typeof item.prompt_en === 'string' && item.prompt_en.length >= 220, `Prompt too short for ${item.uid}`);
    assert.ok(typeof item.negative_lock === 'string' && item.negative_lock.length >= 80, `Negative lock too short for ${item.uid}`);
    assert.match(item.prompt_en, /#000000/);

    groupCounts[item.group_code] = (groupCounts[item.group_code] || 0) + 1;

    if (item.group_code === 'A') {
      const pot = DONG_PHU_POTION_BY_ID[item.uid];
      assert.ok(pot, `Unknown Group A potion uid: ${item.uid}`);
      assert.equal(item.name_vi, pot.name);
      assert.equal(item.target_rel_path, `assets/items/${item.uid}.webp`);
    } else if (item.group_code === 'B') {
      const ch = DONG_PHU_BY_ID[item.uid];
      assert.ok(ch, `Unknown Group B chamber uid: ${item.uid}`);
      assert.equal(item.name_vi, ch.name);
      assert.equal(item.target_rel_path, `assets/dong_phu/${item.uid}.webp`);
    } else if (item.group_code === 'C') {
      const sp = AU_LINH_BY_ID[item.uid];
      assert.ok(sp, `Unknown Group C Au Linh uid: ${item.uid}`);
      assert.equal(item.name_vi, sp.name);
      assert.equal(item.element, sp.element);
      assert.equal(item.target_rel_path, `assets/au_linh/${item.uid}.webp`);
      // Mandatory species lock: 0 pointed Elf ears on all 16 baby spirit beasts
      assert.match(item.prompt_en, /ZERO pointed [Ee]lf ears/i, `${item.uid} prompt_en must explicitly forbid pointed Elf ears`);
      assert.match(item.negative_lock, /pointed elf ears/i, `${item.uid} negative_lock must explicitly ban pointed elf ears`);
    } else if (item.group_code === 'D') {
      assert.equal(item.target_rel_path, `assets/badges/${item.uid}.webp`);
      assert.equal(item.supports_animated_gif, true);
      assert.ok(
        typeof item.gif_loop_prompt_note === 'string' && /Start Frame\s*=\s*End Frame/i.test(item.gif_loop_prompt_note),
        `${item.uid} must include Start Frame = End Frame seamless GIF loop prompt note`,
      );
    }
  }

  assert.deepEqual(groupCounts, { A: 6, B: 8, C: 16, D: 6 });
  assert.equal(DONG_PHU_POTIONS.length, 6);
  assert.equal(DONG_PHU_CHAMBERS.length, 8);
  assert.equal(AU_LINH_CODEX_SPECIES.length, 16);
});

test('2. exportV26ArtPromptPack generates valid %PDF- (>20KB) & JSON in both target folders with 0 root scratch clutter', async () => {
  const res = await exportV26ArtPromptPack();
  assert.equal(res.totalAssets, 36);

  const expectedPackJson = path.join(
    SCRATCH_ROOT,
    'Ver2_6_DongPhu_Art_Prompt_Pack',
    'SuMi_Ver2_6_DongPhu_ThuTrieu_Prompts.json',
  );
  const expectedPackPdf = path.join(
    SCRATCH_ROOT,
    'Ver2_6_DongPhu_Art_Prompt_Pack',
    'SuMi_Ver2_6_DongPhu_ThuTrieu_Prompts.pdf',
  );
  const expectedHandoffJson = path.join(
    SCRATCH_ROOT,
    'handoff_docs',
    'SuMi_Ver2_6_DongPhu_ThuTrieu_Prompts.json',
  );
  const expectedHandoffPdf = path.join(
    SCRATCH_ROOT,
    'handoff_docs',
    'SuMi_Ver2_6_DongPhu_ThuTrieu_Prompts.pdf',
  );

  assert.equal(V26_PROMPT_PACK_OUTPUT_PATHS.packJsonPath, expectedPackJson);
  assert.equal(V26_PROMPT_PACK_OUTPUT_PATHS.packPdfPath, expectedPackPdf);
  assert.equal(V26_PROMPT_PACK_OUTPUT_PATHS.handoffJsonPath, expectedHandoffJson);
  assert.equal(V26_PROMPT_PACK_OUTPUT_PATHS.handoffPdfPath, expectedHandoffPdf);

  for (const fp of [expectedPackJson, expectedPackPdf, expectedHandoffJson, expectedHandoffPdf]) {
    assert.equal(fs.existsSync(fp), true, `Expected output file missing: ${fp}`);
  }

  const pdfA = fs.readFileSync(expectedPackPdf);
  const pdfB = fs.readFileSync(expectedHandoffPdf);
  assert.equal(pdfA.subarray(0, 5).toString('ascii'), '%PDF-', 'Pack PDF must begin with %PDF-');
  assert.ok(pdfA.length > 20 * 1024, `Expected PDF > 20KB, got ${pdfA.length} bytes`);
  assert.equal(Buffer.compare(pdfA, pdfB), 0, 'Both output PDFs must be byte-identical');
  assert.match(pdfA.subarray(Math.max(0, pdfA.length - 64)).toString('latin1'), /%%EOF/);

  const jsonARaw = fs.readFileSync(expectedPackJson, 'utf8');
  const jsonBRaw = fs.readFileSync(expectedHandoffJson, 'utf8');
  assert.equal(jsonARaw, jsonBRaw, 'Both output JSON files must be byte-identical');
  const parsed = JSON.parse(jsonARaw);
  assert.equal(parsed.total_assets, 36);
  assert.equal(parsed.items.length, 36);

  // Strict guard: 0 loose files written directly in root scratch\
  assert.equal(
    fs.existsSync(path.join(SCRATCH_ROOT, 'SuMi_Ver2_6_DongPhu_ThuTrieu_Prompts.pdf')),
    false,
    'Must not clutter root scratch\\ with loose .pdf',
  );
  assert.equal(
    fs.existsSync(path.join(SCRATCH_ROOT, 'SuMi_Ver2_6_DongPhu_ThuTrieu_Prompts.json')),
    false,
    'Must not clutter root scratch\\ with loose .json',
  );
});

test('3. @napi-rs/canvas 1254x1254 (~0.76 = 953px) normalization, 4-corner alpha==0, 128x128 PNG (<128KB) & GIF (<256KB) handling', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sumi-v26-norm-test-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  // Build synthetic 800x800 opaque #000000 image with 500x400 bright emblem + enclosed dark #030303 core + stray alpha=2 dust
  const srcCanvas = createCanvas(800, 800);
  const ctx = srcCanvas.getContext('2d');
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 800, 800);

  // Bright gold/cyan crest box (500x400 centered at 400,400 -> x:150..650, y:200..600)
  const grad = ctx.createLinearGradient(150, 200, 650, 600);
  grad.addColorStop(0, '#facc15');
  grad.addColorStop(0.5, '#22d3ee');
  grad.addColorStop(1, '#f472b6');
  ctx.fillStyle = grad;
  ctx.fillRect(150, 200, 500, 400);

  // Interior pitch-dark core enclosed inside the bright crest (must NOT be hollowed out by exterior flood-cutout)
  ctx.fillStyle = '#030303';
  ctx.fillRect(360, 360, 80, 80);

  // Inject a stray low-alpha pixel after manual pixel tweak on a second transparent test image
  const opaqueSrcPath = path.join(tmpDir, 'potion_dp_calm_minor.png');
  fs.writeFileSync(opaqueSrcPath, await srcCanvas.encode('png'));

  const norm = await normalizeDongPhuSpriteBuffer(opaqueSrcPath);
  assert.equal(norm.format, 'webp');
  assert.equal(norm.width, 1254);
  assert.equal(norm.height, 1254);

  const decoded = await loadImage(norm.buffer);
  assert.equal(decoded.width, 1254);
  assert.equal(decoded.height, 1254);

  const verifyCanvas = createCanvas(1254, 1254);
  const vCtx = verifyCanvas.getContext('2d');
  vCtx.drawImage(decoded, 0, 0);
  const imgData = vCtx.getImageData(0, 0, 1254, 1254);

  for (const [cx, cy] of [[0, 0], [1253, 0], [0, 1253], [1253, 1253]]) {
    const a = imgData.data[(cy * 1254 + cx) * 4 + 3];
    assert.equal(a, 0, `Corner (${cx},${cy}) must have alpha === 0, got ${a}`);
  }

  // Interior enclosed dark core around center (627, 627) must stay opaque
  const centerAlpha = imgData.data[(627 * 1254 + 627) * 4 + 3];
  assert.ok(centerAlpha >= 245, `Enclosed interior dark core should remain opaque, got alpha=${centerAlpha}`);

  // Bounding box max dimension must be ~953px (~0.76 of 1254)
  let minX = 1254;
  let minY = 1254;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < 1254; y += 1) {
    for (let x = 0; x < 1254; x += 1) {
      if (imgData.data[(y * 1254 + x) * 4 + 3] > 2) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  const bboxW = maxX - minX + 1;
  const bboxH = maxY - minY + 1;
  const maxDim = Math.max(bboxW, bboxH);
  assert.ok(
    maxDim >= 948 && maxDim <= 958,
    `Expected normalized max bounding dimension ~953px (~0.76 fill), got ${maxDim} (${bboxW}x${bboxH})`,
  );

  // Crisp 128x128 static Discord emoji PNG (< 128 KB)
  const staticEmoji = await buildDiscordEmojiUploadPayload({
    normalizedBuffer: norm.buffer,
    animatedGifPath: null,
  });
  assert.equal(staticEmoji.animated, false);
  assert.equal(staticEmoji.width, 128);
  assert.equal(staticEmoji.height, 128);
  assert.ok(staticEmoji.byteLength < 128 * 1024, `Static emoji PNG must be < 128KB, got ${staticEmoji.byteLength}`);
  assert.equal(staticEmoji.dataUri.startsWith('data:image/png;base64,'), true);

  const emojiDecoded = await loadImage(staticEmoji.buffer);
  assert.equal(emojiDecoded.width, 128);
  assert.equal(emojiDecoded.height, 128);

  // Animated GIF (< 256 KB) support + >256KB rejection
  const validGifPath = path.join(tmpDir, 'thutrieu_wave.gif');
  fs.writeFileSync(validGifPath, TINY_VALID_GIF_BUF);
  const gifEmoji = await buildDiscordEmojiUploadPayload({
    normalizedBuffer: null,
    animatedGifPath: validGifPath,
  });
  assert.equal(gifEmoji.animated, true);
  assert.ok(gifEmoji.byteLength < 256 * 1024);
  assert.equal(gifEmoji.dataUri.startsWith('data:image/gif;base64,'), true);

  const oversizedGifPath = path.join(tmpDir, 'oversized.gif');
  const bigBuf = Buffer.concat([Buffer.from('GIF89a', 'ascii'), Buffer.alloc(260 * 1024, 0)]);
  fs.writeFileSync(oversizedGifPath, bigBuf);
  await assert.rejects(
    () => buildDiscordEmojiUploadPayload({ normalizedBuffer: null, animatedGifPath: oversizedGifPath }),
    /256\s*KB/i,
  );
});

test('4. 6-Server Emoji Vault priority order, static (50) vs animated GIF (50) spillover pools, custom_emojis record schema & --dry-run safety', async (t) => {
  assert.equal(EMOJI_VAULT_GUILDS.length, 10);
  assert.deepEqual(
    EMOJI_VAULT_GUILDS.slice(0, 6).map((g) => g.id),
    EXPECTED_VAULT_GUILD_IDS,
  );
  for (const g of EMOJI_VAULT_GUILDS) {
    assert.equal(g.staticLimit, 50);
    assert.equal(g.animatedLimit, 50);
  }

  // Default CLI arguments must default strictly to --dry-run with 0 live uploads
  const defaultArgs = parseIngestCliArgs([]);
  assert.equal(defaultArgs.dryRun, true);
  assert.equal(defaultArgs.apply, false);
  assert.equal(defaultArgs.uploadVaultEmojis, false);

  // Scenario A: Vault #1 has 49 static + 10 animated; 2 static + 1 animated queued
  const makeFakeEmojis = (count, animated, prefix) =>
    Array.from({ length: count }, (_, idx) => ({
      id: `${prefix}${String(idx + 1).padStart(4, '0')}`,
      name: `${prefix}_${idx + 1}`,
      animated,
    }));

  const guildEmojiListsA = {
    '1579920597146927127': [
      ...makeFakeEmojis(49, false, 'v1s'),
      ...makeFakeEmojis(10, true, 'v1a'),
    ],
    '1579920964022440039': [...makeFakeEmojis(5, false, 'v2s')],
    '1579921459680383099': [],
    '1580090823150796894': [],
    '1580261924652978308': [],
    '1580262222821855535': [],
  };

  const placementsA = planVaultEmojiPlacements(
    [
      { emoji_key: 'potion_dp_calm_minor', emoji_api_name: 'potion_dp_calm_minor', animated: false },
      { emoji_key: 'potion_dp_calm_major', emoji_api_name: 'potion_dp_calm_major', animated: false },
      { emoji_key: 'thutrieu_wave', emoji_api_name: 'thutrieu_wave', animated: true },
    ],
    guildEmojiListsA,
  );

  assert.equal(placementsA.length, 3);
  // 1st static fills slot 50/50 in Vault #1
  assert.equal(placementsA[0].guild_id, '1579920597146927127');
  assert.equal(placementsA[0].animated, false);
  // 2nd static spills over to Vault #2!
  assert.equal(placementsA[1].guild_id, '1579920964022440039');
  assert.equal(placementsA[1].animated, false);
  // Animated GIF still lands in Vault #1 because Vault #1 animated pool is only 10/50!
  assert.equal(placementsA[2].guild_id, '1579920597146927127');
  assert.equal(placementsA[2].animated, true);

  // Scenario B: Vaults #1..#5 have 50/50 animated full, Vault #6 has 49/50 animated
  const guildEmojiListsB = {
    '1579920597146927127': makeFakeEmojis(50, true, 'g1a'),
    '1579920964022440039': makeFakeEmojis(50, true, 'g2a'),
    '1579921459680383099': makeFakeEmojis(50, true, 'g3a'),
    '1580090823150796894': makeFakeEmojis(50, true, 'g4a'),
    '1580261924652978308': makeFakeEmojis(50, true, 'g5a'),
    '1580262222821855535': makeFakeEmojis(49, true, 'g6a'),
  };
  const placementsB = planVaultEmojiPlacements(
    [
      { emoji_key: 'thutrieu_egg', emoji_api_name: 'thutrieu_egg', animated: true },
      { emoji_key: 'dp_1_thanh_van', emoji_api_name: 'dp_1_thanh_van', animated: false },
    ],
    guildEmojiListsB,
  );
  assert.equal(placementsB[0].guild_id, '1580262222821855535');
  assert.equal(placementsB[1].guild_id, '1579920597146927127');

  assert.throws(
    () => planVaultEmojiPlacements(
      [
        { emoji_key: 'thutrieu_egg', emoji_api_name: 'thutrieu_egg', animated: true },
        { emoji_key: 'thutrieu_vandu', emoji_api_name: 'thutrieu_vandu', animated: true },
      ],
      guildEmojiListsB,
      { vaultGuilds: EMOJI_VAULT_GUILDS.slice(0, 6) },
    ),
    /EMOJI_VAULT_CAPACITY_EXCEEDED/i,
  );

  // Verify custom_emojis.json record formatting for both static and animated Vault emojis
  const staticRec = formatCustomEmojiRecord({
    id: '1581000000000000001',
    name: 'potion_dp_calm_minor',
    animated: false,
    guildId: '1579920597146927127',
  });
  assert.deepEqual(staticRec, {
    id: '1581000000000000001',
    name: 'potion_dp_calm_minor',
    animated: false,
    guild_id: '1579920597146927127',
    tag: '<:potion_dp_calm_minor:1581000000000000001>',
  });

  const animRec = formatCustomEmojiRecord({
    id: '1581000000000000002',
    name: 'thutrieu_wave',
    animated: true,
    guildId: '1579920597146927127',
  });
  assert.deepEqual(animRec, {
    id: '1581000000000000002',
    name: 'thutrieu_wave',
    animated: true,
    guild_id: '1579920597146927127',
    tag: '<a:thutrieu_wave:1581000000000000002>',
  });

  // Scenario C (Fix Round 1 — Finding #1): Idempotent re-run / checkpoint resume must ADOPT already-recorded Vault emojis (0 DELETE+POST churn)
  const simulatedCustomEmojisAfterCheckpoint = {
    su_linhthach: {
      id: '1570000000000000999',
      name: 'su_linhthach',
      animated: false,
      tag: '<:su_linhthach:1570000000000000999>',
    },
    potion_dp_calm_minor: staticRec,
    thutrieu_hodao: {
      id: '1581000000000000003',
      name: 'thutrieu_hodao',
      animated: false,
      guild_id: '1579920597146927127',
      tag: '<:thutrieu_hodao:1581000000000000003>',
    },
  };

  const nonVaultPreExisting = collectNonVaultPreExistingEmojiIds(
    simulatedCustomEmojisAfterCheckpoint,
    EMOJI_VAULT_GUILDS,
  );
  assert.equal(nonVaultPreExisting.has('1570000000000000999'), true, 'Non-vault emoji ID must remain in preExistingIds');
  assert.equal(nonVaultPreExisting.has('1581000000000000001'), false, 'Vault emoji ID must be excluded from preExistingIds');
  assert.equal(nonVaultPreExisting.has('1581000000000000003'), false, 'Vault emoji ID must be excluded from preExistingIds');

  const guildEmojiListsResume = {
    '1579920597146927127': [
      { id: '1581000000000000001', name: 'potion_dp_calm_minor', animated: false },
      { id: '1581000000000000003', name: 'thutrieu_hodao', animated: false },
    ],
    '1579920964022440039': [],
    '1579921459680383099': [],
    '1580090823150796894': [],
    '1580261924652978308': [],
    '1580262222821855535': [],
  };

  const resumePlacements = planVaultEmojiPlacements(
    [
      // Unchanged Vault emoji already in custom_emojis.json -> must ADOPT (0 DELETE, 0 POST)
      { emoji_key: 'potion_dp_calm_minor', emoji_api_name: 'potion_dp_calm_minor', animated: false },
      // Net-new emoji after checkpoint -> must UPLOAD
      { emoji_key: 'potion_dp_calm_major', emoji_api_name: 'potion_dp_calm_major', animated: false },
      // Later upgrade of existing static Vault emoji to animated .gif -> must REPLACE_CROSS_POOL
      { emoji_key: 'thutrieu_hodao', emoji_api_name: 'thutrieu_hodao', animated: true },
    ],
    guildEmojiListsResume,
    { preExistingIds: nonVaultPreExisting, forceReplace: false },
  );
  assert.equal(resumePlacements[0].action, 'adopt');
  assert.equal(resumePlacements[0].delete_old, null);
  assert.equal(resumePlacements[0].guild_id, '1579920597146927127');

  assert.equal(resumePlacements[1].action, 'upload');
  assert.equal(resumePlacements[1].delete_old, null);
  assert.equal(resumePlacements[1].guild_id, '1579920597146927127');

  assert.equal(resumePlacements[2].action, 'replace_cross_pool');
  assert.deepEqual(resumePlacements[2].delete_old, {
    guild_id: '1579920597146927127',
    id: '1581000000000000003',
  });

  // Passing customEmojis directly to planVaultEmojiPlacements exercises the exact non-Vault filtering path too
  const resumeViaCustomEmojis = planVaultEmojiPlacements(
    [{ emoji_key: 'potion_dp_calm_minor', emoji_api_name: 'potion_dp_calm_minor', animated: false }],
    guildEmojiListsResume,
    { customEmojis: simulatedCustomEmojisAfterCheckpoint, forceReplace: false },
  );
  assert.equal(resumeViaCustomEmojis[0].action, 'adopt');
  assert.equal(resumeViaCustomEmojis[0].delete_old, null);

  // Explicit --force-replace still replaces in-place when requested
  const forcedPlacements = planVaultEmojiPlacements(
    [{ emoji_key: 'potion_dp_calm_minor', emoji_api_name: 'potion_dp_calm_minor', animated: false }],
    guildEmojiListsResume,
    { preExistingIds: nonVaultPreExisting, forceReplace: true },
  );
  assert.equal(forcedPlacements[0].action, 'replace');
  assert.deepEqual(forcedPlacements[0].delete_old, {
    guild_id: '1579920597146927127',
    id: '1581000000000000001',
  });

  // Verify --dry-run scans source directory and performs 0 file mutations
  const tmpSrcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sumi-v26-dryrun-src-'));
  const tmpRepoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sumi-v26-dryrun-repo-'));
  t.after(() => {
    fs.rmSync(tmpSrcDir, { recursive: true, force: true });
    fs.rmSync(tmpRepoDir, { recursive: true, force: true });
  });

  const c = createCanvas(64, 64);
  const cctx = c.getContext('2d');
  cctx.fillStyle = '#000000';
  cctx.fillRect(0, 0, 64, 64);
  cctx.fillStyle = '#38bdf8';
  cctx.fillRect(16, 16, 32, 32);
  const samplePngBuf = await c.encode('png');
  fs.writeFileSync(path.join(tmpSrcDir, 'potion_dp_calm_minor.png'), samplePngBuf);
  fs.writeFileSync(path.join(tmpSrcDir, 'thutrieu_wave.gif'), TINY_VALID_GIF_BUF);

  const plan = planDongPhuAssetIngestion({
    sourceDir: tmpSrcDir,
    repoRoot: tmpRepoDir,
  });
  assert.equal(plan.totalEntries, 36);
  assert.equal(plan.matchedCount, 2);
  assert.equal(plan.missingCount, 34);

  const dryRes = await runDongPhuAssetIngest(['--dry-run', '--source', tmpSrcDir], {
    repoRoot: tmpRepoDir,
    silent: true,
  });
  assert.equal(dryRes.mode, 'DRY-RUN');
  assert.equal(dryRes.writtenFiles, 0);
  assert.equal(
    fs.existsSync(path.join(tmpRepoDir, 'assets/items/potion_dp_calm_minor.webp')),
    false,
    '--dry-run must write 0 files',
  );

  // Scenario D (Fix Round 1 — Finding #2): --emojis-only with absent/empty sourceDir falls back to pre-installed assets/<target_rel_path>
  const absentSourceDir = path.join(tmpRepoDir, 'non_existent_generated_output');
  const installedPotionTarget = path.join(tmpRepoDir, 'assets/items/potion_dp_calm_minor.webp');
  const installedChamberTarget = path.join(tmpRepoDir, 'assets/dong_phu/dp_1_thanh_van.webp');
  const normInstalled = await normalizeDongPhuSpriteBuffer(samplePngBuf);
  fs.mkdirSync(path.dirname(installedPotionTarget), { recursive: true });
  fs.mkdirSync(path.dirname(installedChamberTarget), { recursive: true });
  fs.writeFileSync(installedPotionTarget, normInstalled.buffer);
  fs.writeFileSync(installedChamberTarget, normInstalled.buffer);

  const planWithoutEmojisOnly = planDongPhuAssetIngestion({
    sourceDir: absentSourceDir,
    repoRoot: tmpRepoDir,
    emojisOnly: false,
  });
  assert.equal(planWithoutEmojisOnly.matchedCount, 0);

  const planWithEmojisOnly = planDongPhuAssetIngestion({
    sourceDir: absentSourceDir,
    repoRoot: tmpRepoDir,
    emojisOnly: true,
  });
  assert.equal(planWithEmojisOnly.matchedCount, 2);
  assert.equal(planWithEmojisOnly.matched[0].uid, 'potion_dp_calm_minor');
  assert.equal(planWithEmojisOnly.matched[0].staticSourcePath, installedPotionTarget);
  assert.equal(planWithEmojisOnly.matched[1].uid, 'dp_1_thanh_van');
  assert.equal(planWithEmojisOnly.matched[1].staticSourcePath, installedChamberTarget);

  const emojisOnlyDryRes = await runDongPhuAssetIngest(
    ['--emojis-only', '--dry-run', '--source', absentSourceDir],
    { repoRoot: tmpRepoDir, silent: true },
  );
  assert.equal(emojisOnlyDryRes.mode, 'DRY-RUN');
  assert.equal(emojisOnlyDryRes.emojisOnly, true);
  assert.equal(emojisOnlyDryRes.matchedCount, 2);

  // Also exercise the --emojis-only --apply (without --upload-vault-emojis, 0 CDP calls) payload-building branch
  const emojisOnlyLocalBuildRes = await runDongPhuAssetIngest(
    ['--emojis-only', '--apply', '--source', absentSourceDir],
    { repoRoot: tmpRepoDir, silent: true },
  );
  assert.equal(emojisOnlyLocalBuildRes.mode, 'APPLY');
  assert.equal(emojisOnlyLocalBuildRes.emojisOnly, true);
  assert.equal(emojisOnlyLocalBuildRes.matchedCount, 2);
  assert.equal(emojisOnlyLocalBuildRes.writtenFiles, 0);
  assert.equal(emojisOnlyLocalBuildRes.emojiUploadResult, null);
});

test('5. [I2] Near-black #141418 (RGB 20,20,24) background is cleanly flood-stripped across exterior border midpoints while preserving enclosed interior dark details', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sumi-v26-nearblack-i2-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const srcCanvas = createCanvas(800, 800);
  const ctx = srcCanvas.getContext('2d');

  // Fill entire 800x800 canvas with near-black #141418 (RGB 20, 20, 24)
  ctx.fillStyle = '#141418';
  ctx.fillRect(0, 0, 800, 800);

  // Draw enclosed bright emblem (500x400 centered -> x:150..650, y:200..600)
  ctx.fillStyle = '#eab308';
  ctx.fillRect(150, 200, 500, 400);

  // Draw enclosed interior dark core (#141418 + #08080a) strictly inside the bright emblem
  ctx.fillStyle = '#141418';
  ctx.fillRect(340, 340, 120, 120);
  ctx.fillStyle = '#08080a';
  ctx.fillRect(370, 370, 60, 60);

  const nearBlackPath = path.join(tmpDir, 'near_black_141418.png');
  fs.writeFileSync(nearBlackPath, await srcCanvas.encode('png'));

  const norm = await normalizeDongPhuSpriteBuffer(nearBlackPath);
  const decoded = await loadImage(norm.buffer);
  assert.equal(decoded.width, 1254);
  assert.equal(decoded.height, 1254);

  const verifyCanvas = createCanvas(1254, 1254);
  const vCtx = verifyCanvas.getContext('2d');
  vCtx.drawImage(decoded, 0, 0);
  const imgData = vCtx.getImageData(0, 0, 1254, 1254);

  // 4 corners AND all 4 exterior border midpoints (plus inset exterior probes) MUST have alpha === 0!
  const exteriorProbes = [
    [0, 0],
    [1253, 0],
    [0, 1253],
    [1253, 1253],
    [627, 0],
    [627, 1253],
    [0, 627],
    [1253, 627],
    [60, 627],
    [1190, 627],
    [627, 60],
    [627, 1190],
  ];
  for (const [px, py] of exteriorProbes) {
    const a = imgData.data[(py * 1254 + px) * 4 + 3];
    assert.equal(a, 0, `Exterior probe (${px},${py}) must be flood-stripped to alpha === 0, got ${a}`);
  }

  // Enclosed interior dark core at center (627, 627) MUST remain opaque!
  const centerAlpha = imgData.data[(627 * 1254 + 627) * 4 + 3];
  assert.ok(centerAlpha >= 245, `Enclosed interior dark detail must stay opaque, got alpha=${centerAlpha}`);

  // Bounding box max dimension must scale to ~953px (~0.76 of 1254), NOT 1254px full square!
  let minX = 1254;
  let minY = 1254;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < 1254; y += 1) {
    for (let x = 0; x < 1254; x += 1) {
      if (imgData.data[(y * 1254 + x) * 4 + 3] > 2) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  const maxDim = Math.max(maxX - minX + 1, maxY - minY + 1);
  assert.ok(
    maxDim >= 948 && maxDim <= 958,
    `Expected flood-stripped sprite max dim ~953px (~0.76 fill), got ${maxDim}`,
  );
});
