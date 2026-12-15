/**
 * tests/tier1-features/v2-8-asset-ingest.test.js
 *
 * TDD Verification Suite for SuMi Ver 2.8 Task 9 Part A:
 *  1. `scripts/ingest_v2_8_realm_assets.mjs`: 159 Master Codex plan (139 sprites + 20 tiles),
 *     zero duplicate paths / emoji collisions, dynamic `Emoji Vault (...) #X` discovery (#1..#10+),
 *     strict `--dry-run` default, `@napi-rs/canvas` normalization, and `realm_assets_manifest.json`.
 *  2. `scripts/sync_discord_and_wiki.mjs`: `verifyRealmAssetsManifestParity` enforces
 *     `v2/<sha8>/assets/realm/...` parity in `r2_manifest.json`.
 *  3. `src/data/v28RealmCatalog.js`: `RAW_RESOURCES` (22) & `REFINED_GOODS` (44) `.path` parity
 *     with Master JSON `target_rel_path`.
 *  4. `sumi-realm/src/mapEngine.js`: `resolveRealmSpriteUrl` & `RAW_ID_TO_CODEX_ID` cover all
 *     11 canonical folders and all 159 Master Codex IDs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, loadImage } from '@napi-rs/canvas';

import {
  DEFAULT_MASTER_JSON_PATH,
  DEFAULT_SOURCE_DIR,
  parseIngestCliArgs,
  discoverDynamicEmojiVaultGuilds,
  planV28AssetIngestion,
  ingestV28RealmAssets,
} from '../../scripts/ingest_v2_8_realm_assets.mjs';
import { verifyRealmAssetsManifestParity } from '../../scripts/sync_discord_and_wiki.mjs';
import { RAW_RESOURCES, REFINED_GOODS } from '../../src/data/v28RealmCatalog.js';
import {
  DEFAULT_CDN_BASE,
  RAW_ID_TO_CODEX_ID,
  resolveRealmSpriteUrl,
} from '../../sumi-realm/src/mapEngine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');

test('1. Verbatim Plan Test: 159 Master Codex plan (139 sprites + 20 tiles), 0 duplicates, 0 emoji collisions & 159/159 on disk', () => {
  const defArgs = parseIngestCliArgs([]);
  assert.equal(defArgs.dryRun, true);
  assert.equal(defArgs.apply, false);
  assert.equal(defArgs.hiRes, false);
  assert.equal(defArgs.masterJsonPath, DEFAULT_MASTER_JSON_PATH);
  assert.equal(defArgs.sourceDir, DEFAULT_SOURCE_DIR);

  const applyArgs = parseIngestCliArgs([
    '--apply',
    '--hi-res',
    '--upload-vault-emojis',
    '--source',
    'C:/tmp/src',
    '--master',
    'C:/tmp/master.json',
  ]);
  assert.equal(applyArgs.apply, true);
  assert.equal(applyArgs.dryRun, false);
  assert.equal(applyArgs.hiRes, true);
  assert.equal(applyArgs.uploadVaultEmojis, true);

  const plan = planV28AssetIngestion({ projectRoot: REPO_ROOT });
  assert.equal(plan.totalEntries, 159);
  assert.equal(plan.spriteCount, 139);
  assert.equal(plan.topDownTileCount, 20);
  assert.equal(plan.duplicateTargetPaths.length, 0);
  assert.equal(plan.emojiCollisions.length, 0);
  assert.equal(plan.foundCount, 159);
  assert.equal(plan.missingCount, 0);
  assert.deepEqual(plan.missingIds, []);
  assert.equal(plan.ok, true);
  assert.ok(plan.vaultPlan && plan.vaultPlan.totalStaticCapacity >= 500);
});

test('2. discoverDynamicEmojiVaultGuilds parses Emoji Vault #X & Emoji Vault (<Creator>) #X sorted numerically #1..#10+', () => {
  const guilds = [
    { id: '900', name: 'SuMi Family Main Server' },
    { id: '901', name: 'Random Gaming #4' },
    { id: '110', name: 'Emoji Vault #10' },
    { id: '107', name: 'Emoji Vault (Fuyumi) #7' },
    { id: '102', name: 'Emoji Vault #2' },
    { id: '101', name: 'Emoji Vault (SuMi) #1' },
    { id: '112', name: 'Emoji Vault (Creator) # 12' },
  ];
  const discovered = discoverDynamicEmojiVaultGuilds(guilds);
  assert.deepEqual(
    discovered.map((g) => ({ order: g.order, id: g.id })),
    [
      { order: 1, id: '101' },
      { order: 2, id: '102' },
      { order: 7, id: '107' },
      { order: 10, id: '110' },
      { order: 12, id: '112' },
    ],
  );
});

test('3. planV28AssetIngestion & ingestV28RealmAssets reject duplicate target_rel_path and emojiCollisions, and handle dry-run vs canvas apply', async (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sumi-v28-ingest-'));
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

  const srcDir = path.join(tmpRoot, 'source');
  fs.mkdirSync(path.join(srcDir, 'sprites', 'webp'), { recursive: true });
  fs.mkdirSync(path.join(srcDir, 'assets', 'realm', 'tiles'), { recursive: true });

  // Build synthetic sprite PNG + tile PNG so @napi-rs/canvas normalization path is exercised
  const sprCanvas = createCanvas(400, 400);
  const sCtx = sprCanvas.getContext('2d');
  sCtx.fillStyle = '#000000';
  sCtx.fillRect(0, 0, 400, 400);
  sCtx.fillStyle = '#d9a84e';
  sCtx.fillRect(80, 80, 240, 240);
  fs.writeFileSync(path.join(srcDir, 'sprites', 'webp', 'vg_unit_bo_binh.png'), await sprCanvas.encode('png'));

  const tileCanvas = createCanvas(256, 256);
  const tCtx = tileCanvas.getContext('2d');
  tCtx.fillStyle = '#2f593a';
  tCtx.fillRect(20, 20, 216, 216);
  fs.writeFileSync(path.join(srcDir, 'assets', 'realm', 'tiles', 'vg_tile_01_dong_bang.png'), await tileCanvas.encode('png'));

  const customEmojisPath = path.join(tmpRoot, 'custom_emojis.json');
  fs.writeFileSync(customEmojisPath, JSON.stringify({ existing_emoji: { id: '123', name: 'existing_emoji' } }));

  const masterPath = path.join(tmpRoot, 'master.json');
  fs.writeFileSync(masterPath, JSON.stringify({
    items: [
      {
        id: 'vg_unit_bo_binh',
        uid: 'vg_unit_bo_binh',
        emoji_key: 'vg_unit_bo_binh',
        group_tag: 'unit',
        target_rel_path: 'assets/realm/units/vg_unit_bo_binh.webp',
      },
      {
        id: 'vg_tile_01_dong_bang',
        uid: 'vg_tile_01_dong_bang',
        emoji_key: 'vg_tile_01_dong_bang',
        group_tag: 'topdown_tile',
        target_rel_path: 'assets/realm/tiles/vg_tile_01_dong_bang.webp',
      },
    ],
  }));

  const projDir = path.join(tmpRoot, 'project');
  fs.mkdirSync(projDir, { recursive: true });

  // Dry run writes 0 files
  const dryRes = await ingestV28RealmAssets({
    dryRun: true,
    masterJsonPath: masterPath,
    sourceDir: srcDir,
    customEmojisPath,
    projectRoot: projDir,
    silent: true,
  });
  assert.equal(dryRes.mode, 'dry-run');
  assert.equal(dryRes.writtenFiles, 0);
  assert.equal(fs.existsSync(path.join(projDir, 'assets', 'realm', 'realm_assets_manifest.json')), false);

  // Apply normalizes via @napi-rs/canvas and writes valid RIFF/WEBP + manifest
  const applyRes = await ingestV28RealmAssets({
    apply: true,
    masterJsonPath: masterPath,
    sourceDir: srcDir,
    customEmojisPath,
    projectRoot: projDir,
    silent: true,
  });
  assert.equal(applyRes.mode, 'apply');
  assert.equal(applyRes.writtenFiles, 2);

  const outUnitPath = path.join(projDir, 'assets/realm/units/vg_unit_bo_binh.webp');
  const outTilePath = path.join(projDir, 'assets/realm/tiles/vg_tile_01_dong_bang.webp');
  const unitBuf = fs.readFileSync(outUnitPath);
  const tileBuf = fs.readFileSync(outTilePath);
  assert.equal(unitBuf.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(unitBuf.subarray(8, 12).toString('ascii'), 'WEBP');
  assert.equal(tileBuf.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(tileBuf.subarray(8, 12).toString('ascii'), 'WEBP');

  const unitImg = await loadImage(unitBuf);
  assert.equal(unitImg.width, 1254);
  assert.equal(unitImg.height, 1254);
  const tileImg = await loadImage(tileBuf);
  assert.equal(tileImg.width, 256);
  assert.equal(tileImg.height, 256);

  const realmManifestPath = path.join(projDir, 'assets/realm/realm_assets_manifest.json');
  assert.equal(fs.existsSync(realmManifestPath), true);
  const realmManifest = JSON.parse(fs.readFileSync(realmManifestPath, 'utf8'));
  assert.equal(realmManifest.items.length, 2);

  // Duplicate path rejection
  const dupMasterPath = path.join(tmpRoot, 'dup_master.json');
  fs.writeFileSync(dupMasterPath, JSON.stringify({
    items: [
      { id: 'vg_unit_bo_binh', emoji_key: 'vg_a', group_tag: 'unit', target_rel_path: 'assets/realm/units/same.webp' },
      { id: 'vg_tile_01_dong_bang', emoji_key: 'vg_b', group_tag: 'topdown_tile', target_rel_path: 'assets/realm/units/same.webp' },
    ],
  }));
  await assert.rejects(
    () => ingestV28RealmAssets({ dryRun: true, masterJsonPath: dupMasterPath, sourceDir: srcDir, customEmojisPath, projectRoot: projDir, silent: true }),
    /duplicate/i,
  );

  // Emoji collision rejection (missing guild_id or non-Vault guild_id)
  const colEmojisPath = path.join(tmpRoot, 'col_emojis.json');
  fs.writeFileSync(colEmojisPath, JSON.stringify({ vg_unit_bo_binh: { id: '999', name: 'vg_unit_bo_binh', guild_id: '999888777666' } }));
  await assert.rejects(
    () => ingestV28RealmAssets({ dryRun: true, masterJsonPath: masterPath, sourceDir: srcDir, customEmojisPath: colEmojisPath, projectRoot: projDir, silent: true }),
    /collision/i,
  );

  // Idempotent Vault emoji resume: entries whose guild_id belongs to discovered Vault guilds are NOT collisions
  const resumeEmojisPath = path.join(tmpRoot, 'resume_vault_emojis.json');
  fs.writeFileSync(resumeEmojisPath, JSON.stringify({
    vg_unit_bo_binh: { id: '555001', name: 'vg_unit_bo_binh', guild_id: '1581540497149923370' },
  }));
  const resumePlan = planV28AssetIngestion({
    masterJsonPath: masterPath,
    sourceDir: srcDir,
    customEmojisPath: resumeEmojisPath,
    projectRoot: projDir,
  });
  assert.equal(resumePlan.emojiCollisions.length, 0);
  const resumeApply = await ingestV28RealmAssets({
    apply: true,
    masterJsonPath: masterPath,
    sourceDir: srcDir,
    customEmojisPath: resumeEmojisPath,
    projectRoot: projDir,
    silent: true,
  });
  assert.equal(resumeApply.writtenFiles, 2);
});

test('4. verifyRealmAssetsManifestParity enforces v2/<sha8>/assets/realm/... parity in r2Manifest', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sumi-v28-parity-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const realmDir = path.join(tmpDir, 'assets', 'realm');
  fs.mkdirSync(path.join(realmDir, 'tiles'), { recursive: true });
  fs.mkdirSync(path.join(realmDir, 'units'), { recursive: true });
  fs.writeFileSync(path.join(realmDir, 'tiles', 'vg_tile_01_dong_bang.webp'), 'tile');
  fs.writeFileSync(path.join(realmDir, 'units', 'vg_unit_ky_binh.webp'), 'unit');
  fs.writeFileSync(path.join(realmDir, 'realm_assets_manifest.json'), '{}'); // JSON must be ignored

  const okParity = verifyRealmAssetsManifestParity(
    {
      'assets/realm/tiles/vg_tile_01_dong_bang.webp': 'v2/deadbeef/assets/realm/tiles/vg_tile_01_dong_bang.webp',
      'assets/realm/units/vg_unit_ky_binh.webp': 'v2/cafebabe/assets/realm/units/vg_unit_ky_binh.webp',
    },
    realmDir,
  );
  assert.equal(okParity.ok, true);
  assert.equal(okParity.checked, 2);
  assert.deepEqual(okParity.missing, []);
  assert.deepEqual(okParity.invalid, []);

  const badParity = verifyRealmAssetsManifestParity(
    {
      'assets/realm/tiles/vg_tile_01_dong_bang.webp': 'assets/realm/tiles/vg_tile_01_dong_bang.webp', // missing v2/<sha8>/
    },
    realmDir,
  );
  assert.equal(badParity.ok, false);
  assert.equal(badParity.checked, 2);
  assert.deepEqual(badParity.missing, ['assets/realm/units/vg_unit_ky_binh.webp']);
  assert.deepEqual(badParity.invalid, ['assets/realm/tiles/vg_tile_01_dong_bang.webp']);
});

test('5. v28RealmCatalog RAW_RESOURCES & REFINED_GOODS paths align 1:1 with Master JSON target_rel_path', () => {
  const master = JSON.parse(fs.readFileSync(DEFAULT_MASTER_JSON_PATH, 'utf8'));
  const byId = Object.fromEntries(master.items.map((it) => [it.id, it]));

  assert.equal(RAW_RESOURCES.length, 22);
  for (const r of RAW_RESOURCES) {
    const m = byId[r.codexId];
    assert.ok(m, `Missing Master JSON entry for raw resource ${r.id} (${r.codexId})`);
    assert.equal(r.path, m.target_rel_path);
    assert.match(r.path, /^assets\/realm\/resources_raw\/vg_raw_[a-z0-9_]+\.webp$/);
  }

  assert.equal(REFINED_GOODS.length, 44);
  for (const g of REFINED_GOODS) {
    const m = byId[g.codexId];
    assert.ok(m, `Missing Master JSON entry for refined good ${g.id} (${g.codexId})`);
    assert.equal(g.path, m.target_rel_path);
    assert.match(g.path, /^assets\/realm\/resources_refined\/vg_ref_[a-z0-9_]+\.webp$/);
  }
});

test('6. resolveRealmSpriteUrl resolves all 11 canonical folders, manifestMap overrides, and all 159 Master Codex IDs', () => {
  const sampleByFolder = [
    ['vg_tile_01_dong_bang', 'assets/realm/tiles/vg_tile_01_dong_bang.webp'],
    ['vg_biome_05_rung_elf', 'assets/realm/biomes/vg_biome_05_rung_elf.webp'],
    ['vg_capital_thien_do', 'assets/realm/biomes/vg_capital_thien_do.webp'],
    ['vg_bld_thanh_lv8', 'assets/realm/buildings/vg_bld_thanh_lv8.webp'],
    ['vg_unit_ky_binh', 'assets/realm/units/vg_unit_ky_binh.webp'],
    ['vg_mark_dai_anh_linh', 'assets/realm/markers/vg_mark_dai_anh_linh.webp'],
    ['vg_raw_22_nguyen_khoang', 'assets/realm/resources_raw/vg_raw_22_nguyen_khoang.webp'],
    ['vg_ref_44_tri_linh', 'assets/realm/resources_refined/vg_ref_44_tri_linh.webp'],
    ['vg_npc_son_tac', 'assets/realm/enemies/vg_npc_son_tac.webp'],
    ['vg_mob_thu_hoang', 'assets/realm/enemies/vg_mob_thu_hoang.webp'],
    ['vg_boss_ma_toc', 'assets/realm/enemies/vg_boss_ma_toc.webp'],
    ['vg_season_xuan', 'assets/realm/seasons/vg_season_xuan.webp'],
    ['vg_hud_dinh_duong', 'assets/realm/hud/vg_hud_dinh_duong.webp'],
    ['vg_fx_fog_shroud', 'assets/realm/fx/vg_fx_fog_shroud.webp'],
  ];

  for (const [codexId, expectedRel] of sampleByFolder) {
    assert.equal(
      resolveRealmSpriteUrl(codexId, DEFAULT_CDN_BASE),
      `${DEFAULT_CDN_BASE}/${expectedRel}`,
    );
  }

  // Manifest R2 v2/<sha8>/ override
  assert.equal(
    resolveRealmSpriteUrl('vg_unit_ky_binh', 'https://cdn.thodong.com/', {
      'assets/realm/units/vg_unit_ky_binh.webp': 'v2/1234abcd/assets/realm/units/vg_unit_ky_binh.webp',
    }),
    'https://cdn.thodong.com/v2/1234abcd/assets/realm/units/vg_unit_ky_binh.webp',
  );

  // Every single one of the 159 Master JSON items must match resolveRealmSpriteUrl 1:1
  const master = JSON.parse(fs.readFileSync(DEFAULT_MASTER_JSON_PATH, 'utf8'));
  for (const item of master.items) {
    assert.equal(
      resolveRealmSpriteUrl(item.id, DEFAULT_CDN_BASE),
      `${DEFAULT_CDN_BASE}/${item.target_rel_path}`,
      `Mismatch for Master Codex ID ${item.id}`,
    );
  }

  // All 22 RAW_ID_TO_CODEX_ID entries match RAW_RESOURCES 1:1
  assert.equal(Object.keys(RAW_ID_TO_CODEX_ID).length, 22);
  for (const r of RAW_RESOURCES) {
    assert.equal(RAW_ID_TO_CODEX_ID[r.id], r.codexId);
  }
});
