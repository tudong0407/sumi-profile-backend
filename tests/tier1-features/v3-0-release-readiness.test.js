/**
 * tests/tier1-features/v3-0-release-readiness.test.js
 *
 * SuMi Ver 3.0 Mega Expansion — Task 12 End-to-End Release-Readiness Suite (Tasks 1–12):
 *  1. Emoji slot budget (740 projected free >= 298 Ver 3.0 needed, 0 collisions) & 3 distinct
 *     HD `.webp` URLs preserved for ALL 222 unified signature items (162 + 45 Gen-2 + 15 Vampire).
 *  2. 100% programmatic parity between Master_Manifest_482 (via generate_v3_0_prompts_pdf.mjs)
 *     and every Pet (20), Relic/Huyết Vực (60×3), Soul Evolution (34), Weapon (30×2),
 *     Domain/Sense/Realm (60), Economy Icon (24), and Realm 3.0B Outpost Icon (4) in runtime catalogs.
 *  3. `scripts/ingest_v3_0_mega_assets.mjs`: Codex ledger+disk audit, fail-closed `--apply` gate
 *     refusing unless 482/482 assets exist & pass validation, `@napi-rs/canvas` normalization
 *     (1254×1254 ~0.76 fill, 512×512 medallion, 1000×1000 frame hole check, 1024×1024 outpost,
 *     256×256 UI icon), 12-Vault capacity report, and signature `_s1/_s2` alias helper.
 *  4. `scripts/deploy_v3_0_release_botghost.mjs`: Full BotGhost V8 DAGs for `/truytinh`, `/batdiep`,
 *     `/thuongdoan`, `/tulong`, `/updates` (23 versions `3.0..1.1`, +50.000 LT + 5 Tháp Đơn + 5 Tháp 3
 *     + 1 Tournament), Ack Gate sweep `v2.8 -> v3.0`, `matches_pattern <= 500`, zero `{m,n}`, valid
 *     `new RegExp(s.trim(), 'i')`, `Wait 1s` pacing, backup path `tmp/botghost_v3_0_pre_release_backup.json`,
 *     LZ post-save verification, and `--dry-run` passing with 0 problems.
 *  5. Full DB migration `--dry-run` check across `migrate_v3_0_economy_modes.mjs`,
 *     `migrate_v3_0_vampire_domains.mjs`, and `migrate_v3_0_outposts_schema.mjs`
 *     (`SUPA_EXCLUDED === true` on Realm outposts, RLS + `service_role` on all new `public.*` tables).
 *  6. Zero edits to `cloudflare/sumi-api-router/*` or `sepayQr*` (`git diff --name-only origin/main...HEAD`).
 *
 * 100% Portable: uses relative paths and conditional `fs.existsSync` guards for external host paths.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import express from 'express';
import LZString from 'lz-string';
import { createCanvas, loadImage } from '@napi-rs/canvas';

import { createV30EconomyRouter } from '../../src/routes/v30EconomyRoutes.js';
import { __setSupabaseMockForTruytinh, __resetTruytinhTestStore } from '../../src/services/truytinhService.js';
import { __setSupabaseMockForBatdiep, __resetBatdiepTestStore } from '../../src/services/batdiepService.js';
import { __setSupabaseMockForThuongdoan, __resetThuongdoanTestStore } from '../../src/services/thuongdoanService.js';
import { __setSupabaseMockForTulong, __resetTulongTestStore } from '../../src/services/tulongService.js';
import { checkUpdateGate, clearUpdateGateCache } from '../../src/services/updateGateService.js';
import { V30_ECONOMY_USER_CHILD_TABLES, PARTIAL_UNIQUE_INDEXES_BY_TABLE } from '../../src/services/dbSyncService.js';

import {
  PET_BY_TYPE,
  ALL_PET_EVOLUTIONS,
  ALL_V20_HON_NGUYEN_BY_PET,
  AVATAR_FRAME_BY_ID,
  ALL_UNIFIED_SIGNATURE_ITEMS,
  EQUIPMENT_CATALOG,
  EQUIPMENT_BY_ID,
  ALL_WEAPON_EVOLUTIONS,
  V30_SOUL_EVOLUTIONS,
  DOMAIN_BY_ID,
  DIVINE_SENSE_BY_ID,
  DIVINE_REALM_BY_ID,
  getSignatureRelicAssetPath,
  publicAssetUrl,
} from '../../src/data/catalog.js';
import { V30_DAILY_EMOJI_FALLBACKS } from '../../src/data/v30DailyModesCatalog.js';
import { V30_HEAVY_EMOJI_FALLBACKS } from '../../src/data/v30HeavyModesCatalog.js';
import { OUTPOST_CONSTANTS, OUTPOST_SPECIALTIES } from '../../src/data/v28RealmCatalog.js';
import { LATEST_VERSION, V30_CHANGELOG } from '../../src/data/changelogs.js';
import { AI_KNOWLEDGE_SLICES, selectRelevantKnowledgeSlices } from '../../src/data/aiKnowledgeBase.js';
import { V30_UPDATE_GIFT_BUNDLE } from '../../src/services/updateGateService.js';

import {
  EMOJI_VAULT_GUILD_IDS,
  LEVEL1_APP_ORPHAN_KEYS,
  LEVEL1_DUPLICATE_HON_NGUYEN_KEYS,
  LEVEL1_RETIRED_BLACKJACK_KEYS,
  LEVEL1_RETIRED_CRASH_KEYS,
  LEVEL1_RETIRED_SLOTS_KEYS,
  LEVEL1_VAULT_ORPHAN_KEYS,
  computeCleanupPlan,
} from '../../scripts/cleanup_v3_0_emoji_slots.mjs';
import {
  CODEX_OUTPUT_ROOT,
  OUTPUT_PACK_DIR,
  buildV30MasterManifest,
} from '../../scripts/generate_v3_0_prompts_pdf.mjs';
import {
  V30_TOTAL_ASSETS,
  V30_TOTAL_NEW_EMOJIS,
  DEFAULT_CODEX_ROOT,
  parseV30IngestCliArgs,
  classifyV30AssetKind,
  resolveV30IngestionTargets,
  resolveCodexAssetDiskPath,
  auditCodexV30Progress,
  validateFrameCenterHole,
  normalizeV30AssetBuffer,
  buildDiscordEmojiUploadPayload,
  buildVaultCapacityReport,
  planV30MegaIngestion,
  syncV30SignatureEmojiAliases,
  runV30MegaAssetIngest,
} from '../../scripts/ingest_v3_0_mega_assets.mjs';
import {
  ACK_BTN_V30_LABEL,
  ACK_DONE_TITLE_V30,
  DEFAULT_V30_BACKUP_OUT_PATH,
  ECONOMY_GROUP_ID,
  PROFILE_GROUP_ID,
  V30_BOTGHOST_COMMAND_NAMES,
  V30_PATCHED_COMMAND_NAMES,
  buildTruyTinhV30Command,
  buildBatDiepV30Command,
  buildThuongDoanV30Command,
  buildTuLongV30Command,
  buildUpdatesV30Command,
  patchEnchantV30Command,
  patchQuayTranV30Command,
  patchTienHoaV30Command,
  patchCommandV28ToV30AckLabels,
  validateV30BotGhostElements,
  buildV30BotGhostPlan,
  verifyPostSaveV30Inventory,
  executeV30ReleaseDeploy,
} from '../../scripts/deploy_v3_0_release_botghost.mjs';
import {
  REQUIRED_CANARY_PET_TYPES,
  REQUIRED_CANARY_ITEM_IDS,
  getAdminSyncBaseCandidates,
  getVerifyNodeUrlCandidates,
} from '../../scripts/sync_all_catalogs_supabase.mjs';
import {
  REQUIRED_WIKI_JSONS,
  WIKI_HTML_ROUTES,
  uploadToR2WithWranglerPool,
} from '../../scripts/sync_discord_and_wiki.mjs';
import { WIKI_METADATA } from '../../scripts/wiki_v2_1_portal_data.mjs';
import { validateGraph, validateRegexSafety } from '../../scripts/ga_builder_lib.mjs';
import { assertStrictBotGhostGraph } from '../../scripts/deploy_v2_2_wave5_botghost.mjs';
import {
  V30_ECONOMY_TABLES,
  buildV30EconomyModesMigrationStatements,
  runMigration as runEconomyMigration,
} from '../../scripts/migrate_v3_0_economy_modes.mjs';
import {
  buildV30VampireDomainsMigrationStatements,
  runMigration as runVampireMigration,
} from '../../scripts/migrate_v3_0_vampire_domains.mjs';
import {
  SUPA_EXCLUDED as OUTPOSTS_SUPA_EXCLUDED,
  OUTPOST_SYNC_TABLES,
  V30_REALM_SYNC_TABLES,
  runMigration as runOutpostsMigration,
} from '../../scripts/migrate_v3_0_outposts_schema.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKTREE_ROOT = path.resolve(__dirname, '../..');
const CUSTOM_EMOJIS_PATH = path.join(WORKTREE_ROOT, 'src', 'config', 'custom_emojis.json');

const UNICODE_PICTO_RE = /(?:\p{Extended_Pictographic}|\uFE0F)/u;

function normAssetRel(p) {
  return String(p || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/^assets\//, '');
}

/**
 * Portable pre-cleanup Discord emoji fixture derived purely from repo-local custom_emojis.json
 * reproducing exact pre-cleanup slot math (740 projected free slots across App + 12 Vaults).
 */
function buildPortablePreCleanupPool(customEmojis) {
  const vaultIdSet = new Set(EMOJI_VAULT_GUILD_IDS);
  const appEmojis = [];
  const vaultEmojisByGuild = Object.fromEntries(EMOJI_VAULT_GUILD_IDS.map((gid) => [gid, []]));

  const seenIds = new Set();
  for (const rec of Object.values(customEmojis)) {
    const id = String(rec?.id || '');
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);
    const item = { id, name: String(rec.name || ''), animated: Boolean(rec.animated) };
    const gid = rec?.guild_id ? String(rec.guild_id) : null;
    if (gid && vaultIdSet.has(gid)) {
      vaultEmojisByGuild[gid].push(item);
    } else {
      appEmojis.push(item);
    }
  }

  let nextId = 1595000000000000000n;
  const allocId = () => {
    nextId += 1n;
    return String(nextId);
  };

  for (const name of [
    ...LEVEL1_APP_ORPHAN_KEYS,
    ...LEVEL1_RETIRED_BLACKJACK_KEYS,
    ...LEVEL1_RETIRED_SLOTS_KEYS,
    ...LEVEL1_RETIRED_CRASH_KEYS,
  ]) {
    appEmojis.push({ id: allocId(), name, animated: false });
  }

  vaultEmojisByGuild[EMOJI_VAULT_GUILD_IDS[0]].push(
    { id: '1580501688220127323', name: 'thutrieu_hodao', animated: false },
    ...LEVEL1_VAULT_ORPHAN_KEYS.map((name) => ({ id: allocId(), name, animated: false })),
  );
  for (let i = 0; i < LEVEL1_DUPLICATE_HON_NGUYEN_KEYS.length; i += 1) {
    const gid = i < 3 ? EMOJI_VAULT_GUILD_IDS[1] : EMOJI_VAULT_GUILD_IDS[2];
    vaultEmojisByGuild[gid].push({ id: allocId(), name: LEVEL1_DUPLICATE_HON_NGUYEN_KEYS[i], animated: false });
  }

  for (const s3 of appEmojis.filter((e) => /_s3$/.test(e.name) && /^(?:sig_|s[wgs]_)/.test(e.name))) {
    appEmojis.push(
      { id: allocId(), name: s3.name.replace(/_s3$/, '_s1'), animated: false },
      { id: allocId(), name: s3.name.replace(/_s3$/, '_s2'), animated: false },
    );
  }
  const vaultS1S2 = [];
  for (const gid of EMOJI_VAULT_GUILD_IDS) {
    for (const s3 of vaultEmojisByGuild[gid].filter((e) => /_s3$/.test(e.name) && /^(?:sig_|s[wgs]_)/.test(e.name))) {
      vaultS1S2.push(
        { id: allocId(), name: s3.name.replace(/_s3$/, '_s1'), animated: false },
        { id: allocId(), name: s3.name.replace(/_s3$/, '_s2'), animated: false },
      );
    }
  }
  for (const emoji of vaultS1S2) {
    const targetGid = EMOJI_VAULT_GUILD_IDS.find((gid) => vaultEmojisByGuild[gid].length < 50);
    assert.ok(targetGid, 'Vault fixture overflow');
    vaultEmojisByGuild[targetGid].push(emoji);
  }

  return { appEmojis, vaultEmojisByGuild };
}

async function makeSyntheticPngBuffer(width, height, drawFn) {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  drawFn(ctx, width, height);
  return canvas.encode('png');
}

// =============================================================================
// 1. Emoji Slot Budget & 222 Unified Signature HD .webp Preservation
// =============================================================================
test('1. Emoji slot budget (740 projected free >= 298 Ver 3.0 needed, 0 collisions) & 222 signature items preserve 3 distinct HD .webp URLs', () => {
  const customEmojis = JSON.parse(fs.readFileSync(CUSTOM_EMOJIS_PATH, 'utf8'));
  const manifest = buildV30MasterManifest();

  assert.equal(manifest.totalAssets, 482);
  assert.equal(manifest.totalEmojiKeys, 298);
  assert.equal(manifest.existingEmojiCollisions, 0);

  // Portable L1+L2 slot projection across App + 12 Vaults
  const pool = buildPortablePreCleanupPool(customEmojis);
  const cleanupPlan = computeCleanupPlan({
    appEmojis: pool.appEmojis,
    vaultEmojisByGuild: pool.vaultEmojisByGuild,
    level: 'all',
  });
  assert.equal(cleanupPlan.projection.projectedTotalFreeSlots, 740);
  assert.ok(
    cleanupPlan.projection.projectedTotalFreeSlots >= manifest.totalEmojiKeys,
    `Projected free slots (${cleanupPlan.projection.projectedTotalFreeSlots}) must cover ${manifest.totalEmojiKeys} new Ver 3.0 emojis`,
  );

  // Zero collisions between all 298 new emoji_keys and existing custom_emojis.json
  const newEmojiKeys = manifest.items.map((it) => it.emoji_key).filter(Boolean);
  assert.equal(newEmojiKeys.length, 298);
  assert.equal(new Set(newEmojiKeys).size, 298);
  for (const key of newEmojiKeys) {
    assert.match(key, /^[a-z0-9_]{2,32}$/);
    assert.equal(Object.hasOwn(customEmojis, key), false, `Emoji key collision: ${key}`);
  }

  // ALL 222 unified signature items (162 existing + 45 Gen-2 + 15 Vampire Huyết Vực) preserve 3 distinct HD .webp URLs!
  assert.equal(ALL_UNIFIED_SIGNATURE_ITEMS.length, 222, 'Expected 162 + 45 + 15 = 222 unified signature items');
  let gen2Count = 0;
  let vampireDomainCount = 0;
  let preV30Count = 0;

  for (const item of ALL_UNIFIED_SIGNATURE_ITEMS) {
    const id = item.item_id || item.entity_id || item.id;
    if (item.is_vampire_domain) vampireDomainCount += 1;
    else if (item.is_v30_gen2) gen2Count += 1;
    else preV30Count += 1;

    const p1 = getSignatureRelicAssetPath(id, 1);
    const p2 = getSignatureRelicAssetPath(id, 2);
    const p3 = getSignatureRelicAssetPath(id, 3);
    assert.match(p1, /_s1\.webp$/, `${id} stage 1 path must end with _s1.webp, got ${p1}`);
    assert.match(p2, /_s2\.webp$/, `${id} stage 2 path must end with _s2.webp, got ${p2}`);
    assert.match(p3, /_s3\.webp$/, `${id} stage 3 path must end with _s3.webp, got ${p3}`);
    assert.equal(new Set([p1, p2, p3]).size, 3, `${id} must have 3 distinct .webp stage paths`);

    const u1 = publicAssetUrl(p1);
    const u2 = publicAssetUrl(p2);
    const u3 = publicAssetUrl(p3);
    for (const u of [u1, u2, u3]) {
      assert.match(u, /^https?:\/\/.+\.webp$/i, `${id} publicAssetUrl must return a valid .webp URL, got ${u}`);
    }
    // All 162 already-ingested relics (and any Ver 3.0 item once installed in assets/) MUST serve 3 distinct live CDN URLs
    const allThreeInstalledLocally = [p1, p2, p3].every((rel) => fs.existsSync(path.join(WORKTREE_ROOT, rel)));
    if ((!item.is_v30_gen2 && !item.is_vampire_domain) || allThreeInstalledLocally) {
      assert.equal(new Set([u1, u2, u3]).size, 3, `${id} must serve 3 distinct live public HD .webp URLs`);
      assert.match(u1, /_s1\.webp$/);
      assert.match(u2, /_s2\.webp$/);
      assert.match(u3, /_s3\.webp$/);
    }
  }

  assert.equal(preV30Count, 162);
  assert.equal(gen2Count, 45);
  assert.equal(vampireDomainCount, 15);
});

// =============================================================================
// 2. 482-Asset Manifest 100% Runtime Catalog Parity (0 Orphan IDs, 0 Mismatches)
// =============================================================================
test('2. Master_Manifest_482 achieves 100% parity against every Pet (20), Relic/Huyết Vực (60x3), Soul Evo (34), Weapon (30x2), Domain/Sense/Realm (60), Economy (24) & Outpost (4)', () => {
  const manifest = buildV30MasterManifest();
  assert.equal(manifest.items.length, 482);

  const econKeys = new Set([
    ...Object.keys(V30_DAILY_EMOJI_FALLBACKS),
    ...Object.keys(V30_HEAVY_EMOJI_FALLBACKS),
  ]);
  assert.equal(econKeys.size, 24);

  const outpostCodexIds = new Set([
    ...Object.values(OUTPOST_SPECIALTIES).map((s) => s.codexId),
    OUTPOST_CONSTANTS.RUIN_CODEX_ID,
  ]);
  assert.equal(outpostCodexIds.size, 4);

  const counts = {
    pets: 0,
    relicStages: 0,
    soulEvos: 0,
    weapons: 0,
    domainsAll: 0,
    economy: 0,
    outposts: 0,
  };

  for (const it of manifest.items) {
    const sub = it.sub_category;
    const expectedRel = normAssetRel(it.target_asset_path);

    if (sub === 'pet_base') {
      const pet = PET_BY_TYPE[it.owner_pet_id];
      assert.ok(pet, `Missing PET_BY_TYPE entry for ${it.owner_pet_id}`);
      assert.equal(normAssetRel(pet.file || pet.image_file), expectedRel);
      counts.pets += 1;
    } else if (sub === 'pet_evo') {
      const ev = ALL_PET_EVOLUTIONS[it.owner_pet_id];
      assert.ok(ev, `Missing ALL_PET_EVOLUTIONS entry for ${it.owner_pet_id}`);
      assert.equal(normAssetRel(ev.evo_file || ev.evo_image_file), expectedRel);
    } else if (sub === 'pet_hon_nguyen') {
      const hn = ALL_V20_HON_NGUYEN_BY_PET[it.owner_pet_id];
      assert.ok(hn, `Missing ALL_V20_HON_NGUYEN_BY_PET entry for ${it.owner_pet_id}`);
      assert.equal(normAssetRel(hn.hn_splash_file), expectedRel);
    } else if (sub === 'hon_nguyen_portrait_crest') {
      const hn = ALL_V20_HON_NGUYEN_BY_PET[it.owner_pet_id];
      assert.ok(hn, `Missing HN crest owner ${it.owner_pet_id}`);
      assert.equal(normAssetRel(hn.hn_image_fallback), expectedRel);
    } else if (sub === 'bond_avatar_frame' || sub === 'hon_nguyen_avatar_frame') {
      const fr = AVATAR_FRAME_BY_ID[it.id];
      assert.ok(fr, `Missing AVATAR_FRAME_BY_ID entry for ${it.id}`);
      assert.equal(normAssetRel(fr.image_path), expectedRel);
    } else if (
      ['huyet_vuc_domain', 'huyet_vuc_sense', 'huyet_vuc_realm', 'sig_weapon', 'sig_gem', 'sig_soul'].includes(sub)
    ) {
      const baseId = it.id.replace(/_s[123]$/, '');
      const stage = Number(it.id.slice(-1));
      assert.equal(getSignatureRelicAssetPath(baseId, stage), it.target_asset_path);
      counts.relicStages += 1;
    } else if (sub === 'soul_evo') {
      const ev = V30_SOUL_EVOLUTIONS[it.source_item_id];
      assert.ok(ev, `Missing V30_SOUL_EVOLUTIONS for ${it.source_item_id}`);
      assert.equal(normAssetRel(ev.evo_file), expectedRel);
      counts.soulEvos += 1;
    } else if (sub === 'weapon_unique') {
      const w = EQUIPMENT_BY_ID[it.id];
      assert.ok(w, `Missing EQUIPMENT_BY_ID for ${it.id}`);
      assert.equal(normAssetRel(w.file), expectedRel);
      counts.weapons += 1;
    } else if (sub === 'weapon_evo') {
      const baseId = it.id.replace(/_evo$/, '');
      const ev = ALL_WEAPON_EVOLUTIONS[baseId];
      assert.ok(ev, `Missing ALL_WEAPON_EVOLUTIONS for ${baseId}`);
      assert.equal(normAssetRel(ev.evo_file || ev.evo_image_file), expectedRel);
      counts.weapons += 1;
    } else if (sub === 'domain_unique' || sub === 'domain_normal') {
      const d = DOMAIN_BY_ID[it.id];
      assert.ok(d, `Missing DOMAIN_BY_ID for ${it.id}`);
      assert.equal(normAssetRel(d.file), expectedRel);
      counts.domainsAll += 1;
    } else if (sub === 'sense_unique' || sub === 'sense_normal') {
      const s = DIVINE_SENSE_BY_ID[it.id];
      assert.ok(s, `Missing DIVINE_SENSE_BY_ID for ${it.id}`);
      assert.equal(normAssetRel(s.file), expectedRel);
      counts.domainsAll += 1;
    } else if (sub === 'realm_unique' || sub === 'realm_normal') {
      const r = DIVINE_REALM_BY_ID[it.id];
      assert.ok(r, `Missing DIVINE_REALM_BY_ID for ${it.id}`);
      assert.equal(normAssetRel(r.file), expectedRel);
      counts.domainsAll += 1;
    } else if (sub.startsWith('economy_')) {
      assert.equal(econKeys.has(it.id), true, `Orphan economy icon ID: ${it.id}`);
      counts.economy += 1;
    } else if (sub === 'realm_outpost_building') {
      assert.equal(outpostCodexIds.has(it.id), true, `Orphan outpost icon ID: ${it.id}`);
      counts.outposts += 1;
    } else {
      assert.fail(`Unexpected sub_category in Master_Manifest_482: ${sub} (${it.id})`);
    }
  }

  assert.deepEqual(counts, {
    pets: 20,
    relicStages: 180,
    soulEvos: 34,
    weapons: 60,
    domainsAll: 60,
    economy: 24,
    outposts: 4,
  });

  // Conditional host disk mirror parity check when external Master_Manifest_482.json exists
  const diskManifestPath = path.join(OUTPUT_PACK_DIR, 'Master_Manifest_482.json');
  if (fs.existsSync(diskManifestPath)) {
    const diskManifest = JSON.parse(fs.readFileSync(diskManifestPath, 'utf8'));
    assert.equal(diskManifest.items.length, 482);
    assert.equal(diskManifest.totalEmojiKeys, 298);
  }

  // IMPORTANT-3: Zero duplicate item_name across entire EQUIPMENT_CATALOG + 3-node sync registrations
  const seenNames = new Map();
  const duplicateNames = [];
  for (const eq of EQUIPMENT_CATALOG) {
    if (seenNames.has(eq.item_name)) {
      duplicateNames.push(`${seenNames.get(eq.item_name)} === ${eq.item_id}: ${eq.item_name}`);
    } else {
      seenNames.set(eq.item_name, eq.item_id);
    }
  }
  assert.deepEqual(duplicateNames, [], `Duplicate EQUIPMENT_CATALOG item_name found: ${duplicateNames.join('; ')}`);
  assert.deepEqual([...V30_ECONOMY_USER_CHILD_TABLES], [
    'user_truytinh_state',
    'user_batdiep_state',
    'user_thuongdoan_state',
    'user_tulong_state',
  ]);
  assert.equal(
    PARTIAL_UNIQUE_INDEXES_BY_TABLE.user_domains.some(
      (r) => JSON.stringify(r.cols) === JSON.stringify(['user_id', 'entity_id'])
        && r.matches({ is_signature_domain: true, entity_id: 'sig_domain_nu_so' }),
    ),
    true,
    'PARTIAL_UNIQUE_INDEXES_BY_TABLE.user_domains must include uq_user_domains_signature_user_entity',
  );
});

// =============================================================================
// 3. ingest_v3_0_mega_assets.mjs — Audit, Normalization & Fail-Closed --apply
// =============================================================================
test('3. ingest_v3_0_mega_assets enforces fail-closed 482/482 gate, normalizes all canvas specs & reports Codex audit', async (t) => {
  assert.equal(V30_TOTAL_ASSETS, 482);
  assert.equal(V30_TOTAL_NEW_EMOJIS, 298);

  const defArgs = parseV30IngestCliArgs([]);
  assert.equal(defArgs.dryRun, true);
  assert.equal(defArgs.apply, false);
  assert.equal(defArgs.auditCodex, false);

  const auditArgs = parseV30IngestCliArgs(['--audit-codex']);
  assert.equal(auditArgs.auditCodex, true);
  assert.equal(auditArgs.apply, false);

  const manifest = buildV30MasterManifest();
  const kindCounts = {};
  for (const item of manifest.items) {
    const k = classifyV30AssetKind(item);
    kindCounts[k] = (kindCounts[k] || 0) + 1;
    const targets = resolveV30IngestionTargets(item, WORKTREE_ROOT);
    if (k === 'hn_medallion') {
      assert.equal(targets.relTargets.length, 2, `Medallion ${item.id} must mirror to both hon_nguyen_icons/ and pets/`);
    } else {
      assert.equal(targets.relTargets.length, 1);
    }
  }
  assert.deepEqual(kindCounts, {
    standard_sprite: 418,
    hn_medallion: 20,
    frame: 40,
    realm_outpost: 4,
  });
  assert.equal(
    classifyV30AssetKind({ id: 'vg_ui_icon_test', sub_category: 'realm_ui_icon', canvas_spec: '256×256' }),
    'realm_ui_icon',
  );

  // Canvas normalization unit checks (all 5 specs + 128x128 Vault PNG)
  const rawSpritePng = await makeSyntheticPngBuffer(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#e11d48';
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 180, 0, Math.PI * 2);
    ctx.fill();
  });
  const normSprite = await normalizeV30AssetBuffer(rawSpritePng, 'standard_sprite');
  assert.equal(normSprite.width, 1254);
  assert.equal(normSprite.height, 1254);
  assert.equal(normSprite.format, 'webp');
  assert.ok(normSprite.outW >= 945 && normSprite.outW <= 960, `Expected ~953px fill, got ${normSprite.outW}`);
  const spriteImg = await loadImage(normSprite.buffer);
  const sCanv = createCanvas(spriteImg.width, spriteImg.height);
  const sCtx = sCanv.getContext('2d');
  sCtx.drawImage(spriteImg, 0, 0);
  const sPx = sCtx.getImageData(0, 0, 1254, 1254).data;
  for (const [cx, cy] of [[0, 0], [1253, 0], [0, 1253], [1253, 1253]]) {
    assert.equal(sPx[(cy * 1254 + cx) * 4 + 3], 0, 'Sprite corner alpha must be 0');
  }

  const emojiPayload = await buildDiscordEmojiUploadPayload({ normalizedBuffer: normSprite.buffer });
  assert.equal(emojiPayload.width, 128);
  assert.equal(emojiPayload.height, 128);
  assert.equal(emojiPayload.animated, false);
  assert.ok(emojiPayload.byteLength < 128 * 1024);

  // Medallion with protruding 12 o'clock 3D crown spire: must scale bbox to ~90-94% ([461..481])
  // with 4 corners alpha == 0 and WITHOUT clipping the protruding crown spire!
  const rawMedallionPng = await makeSyntheticPngBuffer(1024, 1024, (ctx, w, h) => {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#d4af37';
    ctx.beginPath();
    ctx.arc(w / 2, h / 2 + 20, 320, 0, Math.PI * 2);
    ctx.fill();
    // 3D frame-breaking crown spire breaking past top rim at 12 o'clock
    ctx.fillStyle = '#f43f5e';
    ctx.fillRect(w / 2 - 24, 110, 48, 120);
  });
  const normMedallion = await normalizeV30AssetBuffer(rawMedallionPng, 'hn_medallion');
  assert.equal(normMedallion.width, 512);
  assert.equal(normMedallion.height, 512);
  assert.equal(normMedallion.format, 'webp');
  assert.ok(
    Math.max(normMedallion.outW, normMedallion.outH) >= 461
      && Math.max(normMedallion.outW, normMedallion.outH) <= 481,
    `Medallion max fill must be in 90-94% band [461..481], got ${normMedallion.outW}x${normMedallion.outH}`,
  );
  const medImg = await loadImage(normMedallion.buffer);
  const medCanv = createCanvas(512, 512);
  const medCtx = medCanv.getContext('2d');
  medCtx.drawImage(medImg, 0, 0);
  const medPx = medCtx.getImageData(0, 0, 512, 512).data;
  for (const [cx, cy] of [[0, 0], [511, 0], [0, 511], [511, 511]]) {
    assert.equal(medPx[(cy * 512 + cx) * 4 + 3], 0, 'Medallion corner alpha must be 0');
  }
  // Top of 3D crown spire sits at y = Math.round((512 - outH) / 2) + 8, x = 256 -> must remain opaque (unclipped!)
  const spireProbeY = Math.round((512 - normMedallion.outH) / 2) + 8;
  assert.ok(
    medPx[(spireProbeY * 512 + 256) * 4 + 3] > 200,
    `Medallion 3D 12-o'clock crown spire at y=${spireProbeY} must NOT be clipped by circular crop`,
  );

  const rawRingFramePng = await makeSyntheticPngBuffer(1000, 1000, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = '#d4af37';
    ctx.lineWidth = 120;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 415, 0, Math.PI * 2);
    ctx.stroke();
  });
  const normFrame = await normalizeV30AssetBuffer(rawRingFramePng, 'frame');
  assert.equal(normFrame.width, 1000);
  assert.equal(normFrame.height, 1000);
  assert.equal(normFrame.format, 'png');
  assert.equal(normFrame.holeCheck.passed, true, `Valid hollow frame must pass hole check: ${JSON.stringify(normFrame.holeCheck)}`);
  assert.ok(
    normFrame.holeCheck.holeDiameterRatio >= 0.65 && normFrame.holeCheck.holeDiameterRatio <= 0.78,
    `Expected ~0.70–0.72 hole diameter ratio, got ${normFrame.holeCheck.holeDiameterRatio}`,
  );

  // Solid non-hollow frame MUST fail validateFrameCenterHole
  const solidImg = createCanvas(1000, 1000);
  const solidCtx = solidImg.getContext('2d');
  solidCtx.fillStyle = '#e11d48';
  solidCtx.fillRect(100, 100, 800, 800);
  const badHole = validateFrameCenterHole(solidCtx.getImageData(0, 0, 1000, 1000), 1000, 1000);
  assert.equal(badHole.passed, false, 'Solid-center frame must fail hole check');

  const normOutpost = await normalizeV30AssetBuffer(rawSpritePng, 'realm_outpost');
  assert.equal(normOutpost.width, 1024);
  assert.equal(normOutpost.height, 1024);
  assert.equal(normOutpost.format, 'webp');

  const normUiIcon = await normalizeV30AssetBuffer(rawSpritePng, 'realm_ui_icon');
  assert.equal(normUiIcon.width, 256);
  assert.equal(normUiIcon.height, 256);
  assert.equal(normUiIcon.format, 'webp');

  // Synthetic partial Codex workspace: audit + fail-closed --apply gate
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sumi-v30-ingest-test-'));
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

  const firstItem = manifest.items[0];
  const secondItem = manifest.items[1];
  const thirdItem = manifest.items[2];
  const firstDiskPath = path.join(tmpRoot, firstItem.target_asset_path);
  fs.mkdirSync(path.dirname(firstDiskPath), { recursive: true });
  fs.writeFileSync(firstDiskPath, normSprite.buffer);

  const syntheticLedger = {
    version: '3.0',
    total_assets: 482,
    assets: Object.fromEntries(
      manifest.items.map((it) => [
        it.id,
        {
          batch: it.batch,
          id: it.id,
          target_asset_path: it.target_asset_path,
          status:
            it.id === firstItem.id
              ? 'approved'
              : it.id === secondItem.id
                ? 'generated_unreviewed'
                : it.id === thirdItem.id
                  ? 'rejected'
                  : 'pending',
          approved: it.id === firstItem.id,
        },
      ]),
    ),
  };
  fs.writeFileSync(path.join(tmpRoot, '_progress_ledger.json'), JSON.stringify(syntheticLedger, null, 2), 'utf8');

  const audit = auditCodexV30Progress({ codexRoot: tmpRoot, manifest });
  assert.equal(audit.totalAssets, 482);
  assert.equal(audit.counts.approved, 1);
  assert.equal(audit.counts.generated_unreviewed, 1);
  assert.equal(audit.counts.rejected, 1);
  assert.equal(audit.counts.pending, 479);
  assert.equal(audit.verifiedOnDisk, 1);
  assert.equal(audit.approvedAndVerifiedOnDisk, 1);
  assert.equal(audit.readyForApply, false);

  // Fail-closed --apply MUST refuse when < 482/482 assets are ready
  await assert.rejects(
    () => runV30MegaAssetIngest(['--apply', '--codex-root', tmpRoot], { repoRoot: tmpRoot, manifest, silent: true }),
    /V30_CODEX_ASSETS_INCOMPLETE/,
    '--apply must fail closed when Codex assets are < 482/482',
  );

  // Fail-closed --apply --emojis-only MUST ALSO refuse when normalized target assets are missing,
  // NEVER falling back to raw/unapproved codexRoot files or triggering live Level-2 cleanup!
  const emptyRepoForEmojisOnly = path.join(tmpRoot, 'empty_repo_for_emojis_only');
  fs.mkdirSync(emptyRepoForEmojisOnly, { recursive: true });
  await assert.rejects(
    () => runV30MegaAssetIngest(
      ['--apply', '--emojis-only', '--upload-vault-emojis', '--run-level2-cleanup', '--codex-root', tmpRoot],
      { repoRoot: emptyRepoForEmojisOnly, manifest, silent: true },
    ),
    /V30_EMOJIS_ONLY_INCOMPLETE/,
    '--apply --emojis-only must fail closed when normalized assets are missing on disk',
  );
  await assert.rejects(
    () => runV30MegaAssetIngest(
      ['--apply', '--emojis-only', '--batch', '1', '--upload-vault-emojis', '--run-level2-cleanup', '--codex-root', tmpRoot],
      { repoRoot: emptyRepoForEmojisOnly, manifest, silent: true },
    ),
    /V30_EMOJIS_ONLY_INCOMPLETE/,
    '--apply --emojis-only --batch 1 must not bypass the 298-emoji fail-closed gate',
  );

  // --override <dir> MUST take strict precedence over codexRoot
  const overrideDir = path.join(tmpRoot, 'override_pack');
  fs.mkdirSync(overrideDir, { recursive: true });
  const overrideFirstPath = path.join(overrideDir, `${firstItem.id}.png`);
  fs.writeFileSync(overrideFirstPath, rawSpritePng);
  const overridePlan = planV30MegaIngestion({
    codexRoot: tmpRoot,
    overrideDir,
    manifest,
    repoRoot: WORKTREE_ROOT,
  });
  const overrideHit = overridePlan.matched.find((m) => m.uid === firstItem.id);
  assert.ok(overrideHit, 'Expected firstItem to match in override plan');
  assert.equal(
    path.resolve(overrideHit.staticSourcePath),
    path.resolve(overrideFirstPath),
    '--override file must win over codexRoot file',
  );
  assert.equal(typeof resolveCodexAssetDiskPath, 'function');

  // Minor #5: buildVaultCapacityReport deduplicates custom_emojis.json by rec.id so aliased
  // _s1/_s2/bare keys never inflate guild usage above 50/50!
  const gid0 = EMOJI_VAULT_GUILD_IDS[0];
  const dedupMap = {};
  for (let i = 0; i < 50; i += 1) {
    dedupMap[`slot_${i}_s3`] = { id: `17000000000000000${String(i).padStart(2, '0')}`, guild_id: gid0, animated: false };
  }
  // Add 3 alias keys sharing the exact same Discord snowflake id as slot_0_s3
  dedupMap.slot_0_s1 = { ...dedupMap.slot_0_s3 };
  dedupMap.slot_0_s2 = { ...dedupMap.slot_0_s3 };
  dedupMap.slot_0 = { ...dedupMap.slot_0_s3 };
  const dedupCap = buildVaultCapacityReport({
    totalManifestEmojisNeeded: 10,
    desiredEntries: Array.from({ length: 10 }, (_, i) => ({ emoji_key: `new_k_${i}` })),
    customEmojis: dedupMap,
  });
  const g0Report = dedupCap.perGuild.find((g) => g.id === gid0);
  assert.equal(g0Report.staticUsed, 50, 'Aliased rec.id keys must deduplicate to exact 50/50, never 53/50');
  assert.equal(g0Report.staticRemaining, 0);

  // --dry-run succeeds cleanly with 0 files written & accurate Vault capacity report
  const dryRes = await runV30MegaAssetIngest(['--dry-run', '--codex-root', tmpRoot], {
    repoRoot: WORKTREE_ROOT,
    manifest,
    silent: true,
  });
  assert.equal(dryRes.mode, 'DRY-RUN');
  assert.equal(dryRes.writtenFiles, 0);
  assert.equal(dryRes.totalEntries, 482);
  assert.equal(dryRes.vaultCapacityReport.totalManifestEmojisNeeded, 298);
  for (const g of dryRes.vaultCapacityReport.perGuild) {
    assert.ok(g.staticUsed <= g.staticLimit, `Vault #${g.order} staticUsed (${g.staticUsed}) must not exceed ${g.staticLimit}`);
  }

  // Happy-path --apply on an isolated complete 4-kind synthetic fixture (sprite, medallion, frame, outpost)
  const fullTmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sumi-v30-ingest-apply-'));
  const fullRepoOut = path.join(fullTmpRoot, 'repo_out');
  const fullCodexDir = path.join(fullTmpRoot, 'codex_in');
  t.after(() => fs.rmSync(fullTmpRoot, { recursive: true, force: true }));

  const miniItems = [
    manifest.items.find((it) => it.sub_category === 'pet_base'),
    manifest.items.find((it) => it.sub_category === 'hon_nguyen_portrait_crest'),
    manifest.items.find((it) => it.sub_category === 'bond_avatar_frame'),
    manifest.items.find((it) => it.sub_category === 'realm_outpost_building'),
  ];
  const miniManifest = {
    version: '3.0',
    batches: [{ batch: 1, slug: 'Mini' }],
    items: miniItems,
  };
  for (const it of miniItems) {
    const dest = path.join(fullCodexDir, it.target_asset_path);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, it.sub_category === 'bond_avatar_frame' ? rawRingFramePng : rawSpritePng);
  }
  fs.writeFileSync(
    path.join(fullCodexDir, '_progress_ledger.json'),
    JSON.stringify({
      version: '3.0',
      total_assets: 4,
      assets: Object.fromEntries(
        miniItems.map((it) => [it.id, { batch: it.batch, id: it.id, target_asset_path: it.target_asset_path, status: 'approved', approved: true }]),
      ),
    }),
    'utf8',
  );
  const miniFrameMetricsPath = path.join(fullRepoOut, 'src', 'data', 'v18BondFrameMetrics.json');
  fs.mkdirSync(path.dirname(miniFrameMetricsPath), { recursive: true });
  const applyRes = await runV30MegaAssetIngest(['--apply', '--codex-root', fullCodexDir], {
    repoRoot: fullRepoOut,
    manifest: miniManifest,
    frameMetricsPath: miniFrameMetricsPath,
    expectedTotalAssets: 4,
    silent: true,
  });
  // 4 items -> 5 files written because hn_medallion dual-writes hon_nguyen_icons/ + pets/
  assert.equal(applyRes.writtenFiles, 5);
  assert.equal(applyRes.frameMetricsUpdated, 1);
  const hnItem = miniItems[1];
  assert.equal(fs.existsSync(path.join(fullRepoOut, hnItem.target_asset_path)), true);
  assert.equal(fs.existsSync(path.join(fullRepoOut, `assets/pets/${hnItem.owner_pet_id}_hon_nguyen_icon.webp`)), true);
  assert.equal(fs.existsSync(miniFrameMetricsPath), true);

  // Minor #8: In --emojis-only mode, missing ONE mirror target of an hn_medallion must fail closed!
  fs.unlinkSync(path.join(fullRepoOut, `assets/pets/${hnItem.owner_pet_id}_hon_nguyen_icon.webp`));
  await assert.rejects(
    () => runV30MegaAssetIngest(['--apply', '--emojis-only', '--codex-root', fullCodexDir], {
      repoRoot: fullRepoOut,
      manifest: miniManifest,
      frameMetricsPath: miniFrameMetricsPath,
      expectedTotalAssets: 4,
      silent: true,
    }),
    /V30_EMOJIS_ONLY_INCOMPLETE/,
    '--emojis-only must verify ALL mirror targets of hn_medallion exist on disk',
  );

  // If frame center is solid (non-hollow), --apply MUST fail closed with V30_FRAME_HOLE_VALIDATION_FAILED
  const solidPngBuf = await makeSyntheticPngBuffer(1000, 1000, (ctx) => {
    ctx.fillStyle = '#e11d48';
    ctx.fillRect(100, 100, 800, 800);
  });
  fs.writeFileSync(path.join(fullCodexDir, miniItems[2].target_asset_path), solidPngBuf);
  await assert.rejects(
    () => runV30MegaAssetIngest(['--apply', '--codex-root', fullCodexDir], {
      repoRoot: fullRepoOut,
      manifest: miniManifest,
      frameMetricsPath: miniFrameMetricsPath,
      expectedTotalAssets: 4,
      silent: true,
    }),
    /V30_FRAME_HOLE_VALIDATION_FAILED/,
  );

  // Signature alias helper links _s1/_s2/bare to uploaded _s3 without touching .webp paths
  const synthEmojis = {
    sig_domain_nu_so_s3: {
      id: '1600000000000000001',
      name: 'sig_domain_nu_so_s3',
      animated: false,
      guild_id: EMOJI_VAULT_GUILD_IDS[0],
      tag: '<:sig_domain_nu_so_s3:1600000000000000001>',
    },
  };
  const aliased = syncV30SignatureEmojiAliases(synthEmojis, ['sig_domain_nu_so_s3']);
  assert.deepEqual(aliased.map.sig_domain_nu_so_s1, synthEmojis.sig_domain_nu_so_s3);
  assert.deepEqual(aliased.map.sig_domain_nu_so_s2, synthEmojis.sig_domain_nu_so_s3);
  assert.deepEqual(aliased.map.sig_domain_nu_so, synthEmojis.sig_domain_nu_so_s3);

  // Conditional live-disk Codex audit when D:\... exists on host
  if (fs.existsSync(path.join(DEFAULT_CODEX_ROOT, '_progress_ledger.json'))) {
    const liveAudit = auditCodexV30Progress({ codexRoot: DEFAULT_CODEX_ROOT, manifest });
    assert.equal(liveAudit.totalAssets, 482);
    const sum =
      liveAudit.counts.approved +
      liveAudit.counts.generated_unreviewed +
      liveAudit.counts.rejected +
      liveAudit.counts.pending;
    assert.equal(sum, 482);
    assert.equal(liveAudit.byBatch.length, 6);
  }
});

// =============================================================================
// 4. deploy_v3_0_release_botghost.mjs — BotGhost V8 DAGs & --dry-run Validator
// =============================================================================
test('4. deploy_v3_0_release_botghost builds valid V8 DAGs (/truytinh,/batdiep,/thuongdoan,/tulong,/updates), Ack Sweep v2.8->v3.0 & passes 0-problem --dry-run', () => {
  assert.equal(LATEST_VERSION, '3.0');
  assert.equal(V30_CHANGELOG.ack_reward_lt, 50000);
  assert.equal(V30_UPDATE_GIFT_BUNDLE.linh_thach, 50000);
  assert.equal(V30_CHANGELOG.pages.length, 3);
  const v30LogAllText = JSON.stringify(V30_CHANGELOG);
  assert.equal(v30LogAllText.includes('Bính Tinh'), false, 'Typo "Chân Thần Bính Tinh" must be fixed to "Chân Thần Binh Tinh"');
  assert.equal(v30LogAllText.includes('Chân Thần Binh Tinh'), true);
  for (const kw of ['Vampire', 'Huyết Vực', '6-Cứu-Cực', '/quaytran', '/truytinh', '/batdiep', '/thuongdoan', '/tulong', 'Tiền Đồn']) {
    assert.equal(v30LogAllText.includes(kw), true, `V30_CHANGELOG must document ${kw}`);
  }

  assert.match(DEFAULT_V30_BACKUP_OUT_PATH.replace(/\\/g, '/'), /tmp\/botghost_v3_0_pre_release_backup\.json$/);
  assert.deepEqual([...V30_BOTGHOST_COMMAND_NAMES], ['truytinh', 'batdiep', 'thuongdoan', 'tulong', 'updates']);
  assert.deepEqual([...V30_PATCHED_COMMAND_NAMES], ['enchant', 'quaytran', 'tienhoa']);
  assert.equal(ECONOMY_GROUP_ID, '1797485000003');
  assert.equal(PROFILE_GROUP_ID, '1772428218758');
  assert.notEqual(ECONOMY_GROUP_ID, '1782127263978');
  assert.notEqual(PROFILE_GROUP_ID, '1782127263978');

  // ACK button label must stay <= 80 chars (Discord API hard limit) and advertise full Ver 3.0 gift
  assert.ok(ACK_BTN_V30_LABEL.length <= 80, `ACK_BTN_V30_LABEL too long: ${ACK_BTN_V30_LABEL.length}`);
  assert.match(ACK_BTN_V30_LABEL, /50\.000 LT/);
  assert.match(ACK_BTN_V30_LABEL, /5 Tháp Đơn/);
  assert.match(ACK_BTN_V30_LABEL, /5 Tháp 3/);
  assert.match(ACK_BTN_V30_LABEL, /1 Tournament/);
  assert.match(ACK_DONE_TITLE_V30, /v3\.0/);

  const built = [
    buildTruyTinhV30Command(),
    buildBatDiepV30Command(),
    buildThuongDoanV30Command(),
    buildTuLongV30Command(),
    buildUpdatesV30Command(),
  ];

  // Validate every DAG strictly against BotGhost V8 schema, group IDs, button-wipe safety, 0 hot-path waits & zero Unicode pictographs
  const expectedEndpoints = {
    truytinh: ['/api/v30/truytinh/hub/', '/api/v30/truytinh/observe', '/api/v30/truytinh/claim-jar', '/api/v30/truytinh/upgrade-tool'],
    batdiep: ['/api/v30/batdiep/hub/', '/api/v30/batdiep/catch', '/api/v30/batdiep/claim-chime', '/api/v30/batdiep/upgrade-net'],
    thuongdoan: ['/api/v30/thuongdoan/hub/', '/api/v30/thuongdoan/dispatch', '/api/v30/thuongdoan/resolve-event', '/api/v30/thuongdoan/claim', '/api/v30/thuongdoan/upgrade'],
    tulong: ['/api/v30/tulong/hub/', '/api/v30/tulong/activate', '/api/v30/tulong/stabilize', '/api/v30/tulong/harvest', '/api/v30/tulong/upgrade'],
    updates: ['/api/update?page=1&bg=1', '/api/update/ack?bg=1', '/api/update?version=3.0&page=1&bg=1', '/api/update?version={sel_upds_ver}&page=1&bg=1'],
  };

  let totalEconomyEditNodes = 0;

  for (const cmd of built) {
    assert.equal(cmd.kind, 'slash');
    assert.equal(cmd.enabled, true);
    if (cmd.name === 'updates') {
      assert.equal(cmd.groupId, '1772428218758', '/updates must route to PROFILE_GROUP_ID (1772428218758)');
    } else {
      assert.equal(cmd.groupId, '1797485000003', `/${cmd.name} must route to ECONOMY_GROUP_ID (1797485000003)`);
    }
    const els = cmd.elements;
    const vgErrs = validateGraph(els);
    assert.deepEqual(vgErrs, [], `validateGraph failed for /${cmd.name}: ${vgErrs.join('; ')}`);
    assertStrictBotGhostGraph(els, `/${cmd.name}`);

    const json = JSON.stringify(els);
    assert.equal(UNICODE_PICTO_RE.test(json), false, `/${cmd.name} must not contain raw Windows Unicode pictographs`);
    assert.equal(json.includes('onrender.com'), false, `/${cmd.name} must not contain onrender.com`);

    for (const ep of expectedEndpoints[cmd.name]) {
      assert.equal(json.includes(ep), true, `/${cmd.name} missing expected endpoint ${ep}`);
    }

    // Build adjacency map from root to detect any hot-path wait_action (outside error_handler)
    const adjFromSource = new Map();
    const componentParents = new Set();
    for (const el of els) {
      if (el.source && el.target) {
        if (!adjFromSource.has(el.source)) adjFromSource.set(el.source, []);
        adjFromSource.get(el.source).push(el.target);
        if (el.sourceHandle === 'components_source') componentParents.add(el.source);
      }
    }
    const hotPathNodeIds = new Set();
    const queue = ['root'];
    while (queue.length > 0) {
      const cur = queue.shift();
      if (hotPathNodeIds.has(cur)) continue;
      hotPathNodeIds.add(cur);
      for (const nxt of adjFromSource.get(cur) || []) {
        if (!hotPathNodeIds.has(nxt)) queue.push(nxt);
      }
    }

    // Check regex safety, who_can_press, zero button-wipe editId nodes & zero hot-path wait_action
    let hotPathWaitCount = 0;
    let editBasicCount = 0;
    let editAdvancedZeroChildCount = 0;
    for (const el of els) {
      if (el.type === 'conditionChild') {
        const cd = el.data?.data;
        if (cd && (cd.type === 'matches_pattern' || cd.type === 'not_matches_pattern')) {
          const val = String(cd.comparison_value || '');
          assert.ok(val.length <= 500, `Regex > 500 chars on /${cmd.name}:${el.id}`);
          assert.equal(/[{}]/.test(val), false, `Brace quantifier on /${cmd.name}:${el.id}`);
          assert.deepEqual(validateRegexSafety(val), []);
          assert.doesNotThrow(() => new RegExp(val.trim(), 'i'));
        }
      }
      if (el.type === 'action' && el.data?.data?.type === 'wait_action' && hotPathNodeIds.has(el.id)) {
        hotPathWaitCount += 1;
      }
      if (el.type === 'action' && el.data?.data?.type === 'advanced_message' && el.data?.data?.target?.editId) {
        if (el.data.data.messageType === 'basic') {
          editBasicCount += 1;
        } else if (el.data.data.messageType === 'advanced' && !componentParents.has(el.id)) {
          editAdvancedZeroChildCount += 1;
        }
      }
      if (el.type === 'advMessageButton' && el.data?.data?.style !== 'LINK') {
        assert.equal(el.data?.data?.who_can_press, 'user', `Button ${el.id} on /${cmd.name} must lock who_can_press='user'`);
      }
      if (el.type === 'advMessageSelectMenu') {
        assert.equal(el.data?.data?.who_can_press, 'user', `Select menu ${el.id} on /${cmd.name} must lock who_can_press='user'`);
      }
    }
    assert.equal(hotPathWaitCount, 0, `/${cmd.name} must have 0 hot-path wait_action nodes to avoid 3s Discord timeout`);
    assert.equal(editAdvancedZeroChildCount, 0, `/${cmd.name} must have 0 editId messages with messageType='advanced' and 0 children`);
    if (cmd.name !== 'updates') {
      totalEconomyEditNodes += editBasicCount;
    }
  }
  assert.equal(totalEconomyEditNodes, 26, 'All 26 in-place editId handlers across /truytinh, /batdiep, /thuongdoan, /tulong must use messageType="basic"');

  // Verify idempotent in-place patchers for /enchant, /quaytran & /tienhoa
  const sampleEnchant = [
    { id: 'root', type: 'root', data: { description: 'Khắc Ấn Linh Thú hoặc Pháp Bảo từ bậc D → S' } },
    {
      id: 'opt_loai',
      type: 'option',
      data: { data: { type: 'string', name: 'loai', description: 'Chọn loại mục tiêu muốn Khắc Ấn', choices: ['pet', 'item'] } },
    },
    {
      id: 'opt_muc_tieu',
      type: 'option',
      data: { data: { type: 'string', name: 'muc_tieu', description: 'Mã ID, Emoji hoặc tên Linh Thú / Pháp Bảo' } },
    },
  ];
  const encPatch1 = patchEnchantV30Command(sampleEnchant);
  assert.ok(encPatch1.patchedCount >= 3);
  assert.deepEqual(encPatch1.elements.find((e) => e.id === 'opt_loai').data.data.choices, ['pet', 'item', 'domain']);
  assert.match(encPatch1.elements.find((e) => e.id === 'opt_muc_tieu').data.data.description, /Huyết Vực Cứu Cực/);
  assert.equal(patchEnchantV30Command(encPatch1.elements).patchedCount, 0, '/enchant patcher must be strictly idempotent');

  const sampleQuayTran = [
    {
      id: 'qt_m_wish',
      type: 'action',
      data: { data: { type: 'modal', modal_id: 'qt_m_wish', modal_settings: { title: 'Chọn Pet Tâm Nguyện (53 Pet Công Khai)', components: [{ label: 'Mã Pet', placeholder: 'VD: ...' }] } } },
    },
    {
      id: 'qt_m_awk',
      type: 'action',
      data: { data: { type: 'modal', modal_id: 'qt_m_awk', modal_settings: { title: 'Thức Tỉnh Trấn', components: [{ label: 'Mã Trấn Bảo (item_id)', placeholder: 'VD: sig_weapon_kim_si_dai_bang_co' }] } } },
    },
  ];
  const qtPatch1 = patchQuayTranV30Command(sampleQuayTran);
  assert.equal(qtPatch1.patchedCount, 3);
  assert.equal(qtPatch1.elements[0].data.data.modal_settings.title, 'Chọn Pet Tâm Nguyện (73 Pet Công Khai)');
  assert.match(qtPatch1.elements[1].data.data.modal_settings.components[0].label, /Huyết Vực/);
  assert.match(qtPatch1.elements[1].data.data.modal_settings.components[0].placeholder, /sig_domain_/);
  assert.equal(patchQuayTranV30Command(qtPatch1.elements).patchedCount, 0, '/quaytran patcher must be strictly idempotent');

  const sampleTienHoa = [
    { id: 'th_c0_btn_weapon_evo', type: 'advMessageButton', data: { data: { label: '2. Vũ Khí Chân Thần' } } },
    { id: 'th_c0_weapon_evo_b_wep', type: 'advMessageButton', data: { data: { label: 'Tiến Hóa Vũ Khí' } } },
    {
      id: 'th_c0_weapon_evo_m_wep',
      type: 'action',
      data: {
        data: {
          type: 'modal',
          modal_settings: {
            title: 'Tiến Hóa Vũ Khí Chân Thần',
            components: [
              { label: 'Mã hoặc UID Vũ Khí (bỏ trống = tự chọn)', variable: 'item_id', placeholder: 'VD: weapon_mythic_1 (hoặc bỏ trống)' },
              { label: 'Vũ Khí phôi hiến tế (bỏ trống = tự lấy dư)', variable: 'sac_id', placeholder: 'Bỏ trống để tự lấy Vũ Khí Thần Thoại dư' },
            ],
          },
        },
      },
    },
  ];
  const thPatch1 = patchTienHoaV30Command(sampleTienHoa);
  assert.equal(thPatch1.patchedCount, 7);
  assert.match(thPatch1.elements[0].data.data.label, /Pháp Bảo Chân Thần \(Vũ Khí • Bảo Ngọc • 34 Chiến Hồn\)/);
  assert.match(thPatch1.elements[2].data.data.modal_settings.components[0].placeholder, /Pháp Bảo Chân Thần \(Vũ Khí • Bảo Ngọc • 34 Chiến Hồn\)/);
  assert.equal(patchTienHoaV30Command(thPatch1.elements).patchedCount, 0, '/tienhoa patcher must be strictly idempotent');

  // Verify /updates specifics (23 versions 3.0..1.1, 3 pages, Wiki link button preserved)
  const upd = built.find((c) => c.name === 'updates');
  const verSel = upd.elements.find((e) => e.id === 'sel_upds_ver');
  assert.ok(verSel);
  assert.equal(verSel.data.data.basic_options.length, 23);
  assert.equal(verSel.data.data.basic_options[0].value, '3.0');
  assert.equal(verSel.data.data.basic_options[1].value, '2.8');
  assert.equal(verSel.data.data.basic_options[22].value, '1.1');
  assert.ok(upd.elements.some((e) => e.id === 'upds_btn_wiki_0' && e.data?.data?.URL === 'https://wiki.thodong.com/'));
  for (const p of [1, 2, 3]) {
    assert.ok(upd.elements.some((e) => e.id === `btn_upds_p${p}`));
  }

  // Ack Gate sweep v2.8 -> v3.0 idempotency & non-mutation of URLs/prices
  const samplePreV30Cmd = [
    {
      id: 'btn_ack',
      data: {
        data: {
          label: 'Xác Nhận & Nhận +25.000 LT + 10k Tri Linh',
          url: 'https://api.thodong.com/api/profile?v=28',
        },
      },
    },
    {
      id: 'msg_done',
      data: {
        data: {
          message: {
            embeds: [{ title: 'ĐÃ XÁC NHẬN CẬP NHẬT v2.8 (+25.000 LT + 10k Tri Linh)' }],
          },
        },
      },
    },
  ];
  const swept1 = patchCommandV28ToV30AckLabels(samplePreV30Cmd);
  assert.equal(swept1.patchedStrings, 2);
  assert.equal(swept1.elements[0].data.data.label, ACK_BTN_V30_LABEL);
  assert.equal(swept1.elements[0].data.data.url, 'https://api.thodong.com/api/profile?v=28');
  assert.match(swept1.elements[1].data.data.message.embeds[0].title, /ĐÃ XÁC NHẬN CẬP NHẬT v3\.0/);
  const swept2 = patchCommandV28ToV30AckLabels(swept1.elements);
  assert.equal(swept2.patchedStrings, 0, 'Ack sweep must be strictly idempotent');

  // Full offline dry-run plan passes with 0 validation errors, while offline --apply throws
  const dryRunRes = executeV30ReleaseDeploy({ apply: false });
  assert.equal(dryRunRes.ok, true);
  assert.equal(dryRunRes.mode, 'offline-dry-run');
  assert.deepEqual(dryRunRes.validationErrors, []);
  assert.equal(dryRunRes.summary.updatesVersions, 23);
  assert.equal(dryRunRes.summary.commands.length, 5);

  assert.throws(
    () => executeV30ReleaseDeploy({ apply: true }),
    /LIVE_CDP_APPLY_DISABLED_IN_OFFLINE_STAGE/,
  );

  // Negative validator checks: catch >500 regex, {m,n} braces, invalid RegExp, onrender.com & Unicode pictographs
  const badRegexErrs = validateV30BotGhostElements(
    [
      {
        id: 'cond_bad_brace',
        type: 'conditionChild',
        data: { data: { type: 'matches_pattern', comparison_value: 'foo{2,4}bar' } },
      },
      {
        id: 'cond_bad_len',
        type: 'conditionChild',
        data: { data: { type: 'matches_pattern', comparison_value: 'a'.repeat(505) } },
      },
      {
        id: 'cond_bad_syntax',
        type: 'conditionChild',
        data: { data: { type: 'matches_pattern', comparison_value: '[unclosed(' } },
      },
      {
        id: 'msg_bad_misc',
        type: 'action',
        data: { data: { url: 'https://old.onrender.com/x', label: '\u{1F525} fire' } },
      },
    ],
    'negative-test',
    { strictSymbols: false },
  );
  const joinedBad = badRegexErrs.join(' | ');
  assert.match(joinedBad, /Brace quantifier/);
  assert.match(joinedBad, /Regex > 500 chars/);
  assert.match(joinedBad, /Invalid RegExp|Unsafe regex/);
  assert.match(joinedBad, /onrender\.com/);
  assert.match(joinedBad, /Unicode pictograph/);

  // LZ post-save verification check on synthetic persisted inventory
  const plan = buildV30BotGhostPlan({ slash: [], event: [], custom: [] });
  assert.equal(plan.ok, true);
  const fakePersistedInv = {
    slash: plan.commands.map((c) => ({
      name: c.name,
      compressed_tree: LZString.compressToBase64(JSON.stringify(c.elements)),
    })),
  };
  const audit = verifyPostSaveV30Inventory(fakePersistedInv);
  assert.equal(audit.updatesVersionChoices, 23);
  assert.equal(audit.updatesLatestValue, '3.0');
  assert.equal(audit.updatesHasWikiBtn, true);
  assert.equal(audit.staleV28AckCount, 0);
  assert.equal(audit.newEconomyCommandsVerified, 4);
});

// =============================================================================
// 4B. E2E Contract: Every `{*.response.<key>}` in Ver 3.0 BotGhost DAGs exists
//     as a string property on live `v30EconomyRoutes.js` JSON responses (incl. footer!),
//     both on error AND DB-mocked happy-path responses, AND requireUpdateAck blocks un-acked users!
// =============================================================================
test('4B. E2E contract: v30EconomyRoutes enforces requireUpdateAck gate & exposes every BotGhost {*.response.<key>} on both error and DB-mocked happy-path responses', async (t) => {
  const prevApiKey = process.env.BACKEND_API_KEY;
  process.env.BACKEND_API_KEY = 'test-v30-contract-key';

  const UNACKED_UID = '880000000000000001';
  const ACKED_UID = '880000000000000002';
  const dbTables = {
    users: [
      { user_id: UNACKED_UID, username: 'UnackedUser', level: 50, linh_thach: 50000, last_seen_update_version: '2.8' },
      { user_id: ACKED_UID, username: 'DaoHuuV30', level: 85, linh_thach: 250000, last_seen_update_version: '3.0' },
    ],
    user_pets: [
      { pet_id: 501, user_id: ACKED_UID, pet_type: 'hoa_thach_nham_nham', pet_name: 'Hỏa Thạch', element: 'Hỏa', level: 80, star: 8, is_active: true },
    ],
    user_truytinh_state: [],
    user_batdiep_state: [],
    user_thuongdoan_state: [
      { user_id: ACKED_UID, ship_tier: 1, active_voyage: null, total_voyages: 0, total_net_lt: 0 },
    ],
    user_tulong_state: [
      { user_id: ACKED_UID, array_tier: 1, active_session: null, total_sessions: 0, total_net_lt: 0 },
    ],
  };

  const makeMockSupabase = () => ({
    from(table) {
      const filters = [];
      let op = 'select';
      let payload = null;
      const matchRows = () => {
        let rows = [...(dbTables[table] || [])];
        for (const [k, v] of filters) rows = rows.filter((r) => String(r[k]) === String(v));
        return rows;
      };
      const exec = () => {
        if (op === 'upsert') {
          const arr = dbTables[table] || (dbTables[table] = []);
          const items = Array.isArray(payload) ? payload : [payload];
          for (const it of items) {
            const idx = arr.findIndex((r) => String(r.user_id) === String(it.user_id));
            if (idx >= 0) arr[idx] = { ...arr[idx], ...it };
            else arr.push({ ...it });
          }
          return { data: items, error: null };
        }
        if (op === 'insert') {
          const arr = dbTables[table] || (dbTables[table] = []);
          const items = Array.isArray(payload) ? payload : [payload];
          arr.push(...items.map((x) => ({ ...x })));
          return { data: items, error: null };
        }
        if (op === 'update') {
          const arr = dbTables[table] || [];
          const updated = [];
          for (const r of arr) {
            if (filters.every(([k, v]) => String(r[k]) === String(v))) {
              Object.assign(r, payload);
              updated.push({ ...r });
            }
          }
          return { data: updated, error: null };
        }
        return { data: matchRows(), error: null };
      };
      const chain = {
        select: () => chain,
        eq: (k, v) => { filters.push([k, v]); return chain; },
        order: () => chain,
        limit: () => chain,
        insert: (p) => { op = 'insert'; payload = p; return chain; },
        upsert: (p) => { op = 'upsert'; payload = p; return chain; },
        update: (p) => { op = 'update'; payload = p; return chain; },
        maybeSingle: () => {
          const res = exec();
          const row = Array.isArray(res.data) ? (res.data[0] || null) : res.data;
          return Promise.resolve({ data: row, error: null });
        },
        single: () => {
          const res = exec();
          const row = Array.isArray(res.data) ? (res.data[0] || null) : res.data;
          return Promise.resolve({ data: row, error: null });
        },
        then: (res, rej) => Promise.resolve(exec()).then(res, rej),
      };
      return chain;
    },
    async rpc(fn, params) {
      if (fn === 'rpc_adjust_user_lt') {
        const u = dbTables.users.find((x) => x.user_id === params.p_user_id);
        const nextBal = Number(u?.linh_thach || 0) + Number(params.p_delta || 0);
        if (nextBal < 0) return { data: [{ ok: false, error: 'INSUFFICIENT_LT' }], error: null };
        if (u) u.linh_thach = nextBal;
        return { data: [{ ok: true, new_balance: nextBal }], error: null };
      }
      return { data: null, error: { code: 'PGRST202', message: 'unknown mock rpc' } };
    },
  });

  const mockSb = makeMockSupabase();
  __setSupabaseMockForTruytinh(mockSb);
  __setSupabaseMockForBatdiep(mockSb);
  __setSupabaseMockForThuongdoan(mockSb);
  __setSupabaseMockForTulong(mockSb);
  clearUpdateGateCache();

  t.after(() => {
    if (prevApiKey === undefined) delete process.env.BACKEND_API_KEY;
    else process.env.BACKEND_API_KEY = prevApiKey;
    __resetTruytinhTestStore();
    __resetBatdiepTestStore();
    __resetThuongdoanTestStore();
    __resetTulongTestStore();
    clearUpdateGateCache();
  });

  const requireUpdateAckMw = async (req, res, next) => {
    const rawUid = req.params?.userId || req.body?.userId || req.body?.user_id || req.query?.userId || req.query?.user_id || '';
    const uid = /^[0-9]{17,20}$/.test(String(rawUid).trim()) ? String(rawUid).trim() : '';
    if (!uid) return next();
    const gate = await checkUpdateGate(uid, { supabase: mockSb });
    if (gate.blocked) return res.status(200).json(gate.payload);
    return next();
  };

  const app = express();
  app.use(express.json());
  app.use('/api/v30', createV30EconomyRouter({ requireUpdateAck: requireUpdateAckMw }));
  const server = http.createServer(app);
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', (err) => (err ? reject(err) : resolve())));
  t.after(async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(() => resolve()));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const reqHeaders = {
    'Content-Type': 'application/json',
    'x-api-key': 'test-v30-contract-key',
  };

  // MEDIUM-2: 401 auth failure on v30EconomyRoutes MUST still match BotGhost variable contract (title, description, footer, needs_update_ack)
  const unauthRes = await fetch(`${baseUrl}/api/v30/truytinh/observe?bg=1`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': 'wrong-api-key' },
    body: JSON.stringify({ userId: ACKED_UID, action: 'thu_tinh_vong' }),
  });
  assert.equal(unauthRes.status, 401, 'Missing/invalid x-api-key must return HTTP 401');
  const unauthData = await unauthRes.json();
  assert.equal(unauthData.success, false);
  assert.equal(typeof unauthData.title, 'string');
  assert.ok(unauthData.title.length > 0, '401 response must include non-empty title');
  assert.equal(typeof unauthData.description, 'string');
  assert.ok(unauthData.description.length > 0, '401 response must include non-empty description');
  assert.equal(typeof unauthData.footer, 'string');
  assert.ok(unauthData.footer.length > 0, '401 response must include non-empty footer');
  assert.equal(unauthData.needs_update_ack, 'false');
  assert.equal(unauthData.update_title, '');
  assert.equal(unauthData.update_description, '');
  assert.equal(UNICODE_PICTO_RE.test(`${unauthData.title} ${unauthData.description} ${unauthData.footer}`), false);

  // CRITICAL-2: Un-acked user MUST be blocked by requireUpdateAck with needs_update_ack: 'true' on leaf GET & POST routes
  const gateGetRes = await fetch(`${baseUrl}/api/v30/truytinh/hub/${UNACKED_UID}?bg=1`, { headers: reqHeaders });
  assert.equal(gateGetRes.status, 200);
  const gateGetData = await gateGetRes.json();
  assert.equal(gateGetData.needs_update_ack, 'true', 'Un-acked user must receive needs_update_ack === "true" on GET /api/v30/truytinh/hub/:userId?bg=1');
  assert.equal(gateGetData.update_required, 'true');

  const gatePostRes = await fetch(`${baseUrl}/api/v30/truytinh/observe?bg=1`, {
    method: 'POST',
    headers: reqHeaders,
    body: JSON.stringify({ userId: UNACKED_UID, action: 'thu_tinh_vong' }),
  });
  assert.equal(gatePostRes.status, 200);
  const gatePostData = await gatePostRes.json();
  assert.equal(gatePostData.needs_update_ack, 'true', 'Un-acked user must receive needs_update_ack === "true" on POST /api/v30/truytinh/observe?bg=1');

  // Collect every `{<resVar>.response.<key>}` bound on economy API action variables across all 4 DAGs
  const economyCmds = [
    buildTruyTinhV30Command(),
    buildBatDiepV30Command(),
    buildThuongDoanV30Command(),
    buildTuLongV30Command(),
  ];
  const boundKeys = new Set();
  const varRefRe = /\{([a-z0-9_]+)\.response\.([a-z0-9_]+)\}/gi;
  for (const cmd of economyCmds) {
    const json = JSON.stringify(cmd.elements);
    for (const m of json.matchAll(varRefRe)) {
      const varName = m[1];
      const fieldKey = m[2];
      // Skip ack_res (/api/update/ack) and gate-only update_title/update_description
      if (varName.endsWith('_ack_res')) continue;
      if (fieldKey === 'update_title' || fieldKey === 'update_description') continue;
      boundKeys.add(fieldKey);
    }
  }
  assert.ok(boundKeys.has('title'), 'Expected BotGhost DAGs to bind .response.title');
  assert.ok(boundKeys.has('description'), 'Expected BotGhost DAGs to bind .response.description');
  assert.ok(boundKeys.has('footer'), 'Expected BotGhost DAGs to bind .response.footer');
  assert.ok(boundKeys.has('needs_update_ack'), 'Expected BotGhost DAGs to bind .response.needs_update_ack');

  const endpointsToProbe = [
    // Error-path probes (?bg=1 -> HTTP 200 with safe BotGhost fields)
    { method: 'GET', path: '/api/v30/truytinh/hub/not_a_snowflake?bg=1', expectSuccess: false },
    { method: 'POST', path: '/api/v30/truytinh/observe?bg=1', body: { userId: 'not_a_snowflake', action: 'thu_tinh_vong' }, expectSuccess: false },
    { method: 'GET', path: '/api/v30/batdiep/hub/not_a_snowflake?bg=1', expectSuccess: false },
    { method: 'POST', path: '/api/v30/batdiep/catch?bg=1', body: { userId: 'not_a_snowflake', action: 'vot_nhe' }, expectSuccess: false },
    { method: 'GET', path: '/api/v30/thuongdoan/hub/not_a_snowflake?bg=1', expectSuccess: false },
    { method: 'POST', path: '/api/v30/thuongdoan/dispatch?bg=1', body: { userId: 'not_a_snowflake', routeId: 'thanh_long_hai_dao' }, expectSuccess: false },
    { method: 'GET', path: '/api/v30/tulong/hub/not_a_snowflake?bg=1', expectSuccess: false },
    { method: 'POST', path: '/api/v30/tulong/activate?bg=1', body: { userId: 'not_a_snowflake', veinId: 'huyen_bang_mach' }, expectSuccess: false },
    // DB-mocked happy-path probes for acked user across ALL 4 economy modes!
    { method: 'GET', path: `/api/v30/truytinh/hub/${ACKED_UID}?bg=1`, expectSuccess: true },
    { method: 'POST', path: '/api/v30/truytinh/observe?bg=1', body: { userId: ACKED_UID, action: 'thu_tinh_vong' }, expectSuccess: true },
    { method: 'GET', path: `/api/v30/batdiep/hub/${ACKED_UID}?bg=1`, expectSuccess: true },
    { method: 'POST', path: '/api/v30/batdiep/catch?bg=1', body: { userId: ACKED_UID, action: 'vot_nhe' }, expectSuccess: true },
    { method: 'GET', path: `/api/v30/thuongdoan/hub/${ACKED_UID}?bg=1`, expectSuccess: true },
    { method: 'POST', path: '/api/v30/thuongdoan/dispatch?bg=1', body: { userId: ACKED_UID, routeId: 'thanh_long_hai_dao' }, expectSuccess: true },
    { method: 'GET', path: `/api/v30/tulong/hub/${ACKED_UID}?bg=1`, expectSuccess: true },
    { method: 'POST', path: '/api/v30/tulong/activate?bg=1', body: { userId: ACKED_UID, veinId: 'huyen_bang_mach' }, expectSuccess: true },
  ];

  for (const probe of endpointsToProbe) {
    const res = await fetch(`${baseUrl}${probe.path}`, {
      method: probe.method,
      headers: reqHeaders,
      ...(probe.body ? { body: JSON.stringify(probe.body) } : {}),
    });
    assert.equal(res.status, 200, `${probe.method} ${probe.path} with ?bg=1 must return HTTP 200`);
    const data = await res.json();
    assert.equal(
      Boolean(data.success),
      probe.expectSuccess,
      `${probe.method} ${probe.path} expected success=${probe.expectSuccess}, got ${JSON.stringify(data)}`,
    );
    assert.equal(data.needs_update_ack, 'false');
    for (const key of boundKeys) {
      assert.equal(
        typeof data[key],
        'string',
        `${probe.method} ${probe.path} missing top-level string field '${key}' (got ${typeof data[key]}: ${JSON.stringify(data[key])})`,
      );
      assert.ok(
        data[key].length > 0,
        `${probe.method} ${probe.path} top-level field '${key}' must be non-empty string`,
      );
      assert.equal(
        UNICODE_PICTO_RE.test(data[key]),
        false,
        `${probe.method} ${probe.path} field '${key}' must not contain raw Unicode pictographs`,
      );
    }
  }
});

// =============================================================================
// 5. Full Ver 3.0 DB Migration --dry-run (RLS, service_role & SUPA_EXCLUDED)
// =============================================================================
test('5. All 3 Ver 3.0 DB migrations pass --dry-run with RLS + service_role on public.* and SUPA_EXCLUDED === true on Realm outposts', async () => {
  const econDry = await runEconomyMigration(['--dry-run']);
  assert.equal(econDry.mode, 'dry-run');
  assert.equal(econDry.applied, false);
  assert.equal(V30_ECONOMY_TABLES.length, 4);
  const econSql = buildV30EconomyModesMigrationStatements('tuf').join('\n');
  for (const { tableName } of V30_ECONOMY_TABLES) {
    assert.ok(
      econSql.includes(`ALTER TABLE public.${tableName} ENABLE ROW LEVEL SECURITY;`),
      `Missing RLS on public.${tableName}`,
    );
  }
  assert.match(econSql, /REVOKE ALL ON TABLE .* FROM PUBLIC;/);
  assert.match(econSql, /REVOKE ALL ON TABLE .* FROM anon/);
  assert.match(econSql, /REVOKE ALL ON TABLE .* FROM authenticated/);
  assert.match(econSql, /GRANT ALL ON TABLE .* TO service_role/);

  const vampDry = await runVampireMigration(['--dry-run']);
  assert.equal(vampDry.mode, 'dry-run');
  assert.equal(vampDry.applied, false);
  const vampSql = buildV30VampireDomainsMigrationStatements('tuf').join('\n');
  assert.match(vampSql, /CREATE OR REPLACE FUNCTION public\.rpc_claim_signature_domain_drop/);
  assert.match(vampSql, /REVOKE ALL ON FUNCTION public\.rpc_claim_signature_domain_drop.*FROM PUBLIC/);
  assert.match(vampSql, /GRANT EXECUTE ON FUNCTION public\.rpc_claim_signature_domain_drop.*TO service_role/);

  assert.equal(OUTPOSTS_SUPA_EXCLUDED, true);
  const outpostDry = await runOutpostsMigration(['--dry-run']);
  assert.equal(outpostDry.mode, 'dry-run');
  assert.equal(outpostDry.applied, false);
  assert.equal(outpostDry.supaExcluded, true);
  assert.equal(OUTPOST_SYNC_TABLES.length, 2);
  assert.equal(V30_REALM_SYNC_TABLES.length, 15);
  await assert.rejects(
    () => runOutpostsMigration(['--target', 'supa', '--dry-run']),
    /SUPA_FORBIDDEN_FOR_REALM/,
  );
  await assert.rejects(
    () => runOutpostsMigration(['--target', 'all', '--dry-run']),
    /SUPA_FORBIDDEN_FOR_REALM/,
  );

  // CRITICAL-2: POST /api/admin/migrate-local-db in src/server.js runs both Ver 3.0 public.* migrations strictly BEFORE migrate_v2_2_sync_triggers.mjs
  const serverSrc = fs.readFileSync(path.join(WORKTREE_ROOT, 'src', 'server.js'), 'utf8');
  const migrateBlockIdx = serverSrc.indexOf("app.post('/api/admin/migrate-local-db'");
  assert.ok(migrateBlockIdx > 0, 'Missing POST /api/admin/migrate-local-db in src/server.js');
  const migrateBlock = serverSrc.slice(migrateBlockIdx, migrateBlockIdx + 2400);
  const idxV30Econ = migrateBlock.indexOf("migrate_v3_0_economy_modes.mjs");
  const idxV30Vamp = migrateBlock.indexOf("migrate_v3_0_vampire_domains.mjs");
  const idxTriggers = migrateBlock.indexOf("migrate_v2_2_sync_triggers.mjs");
  assert.ok(idxV30Econ > 0, 'POST /api/admin/migrate-local-db must execute migrate_v3_0_economy_modes.mjs');
  assert.ok(idxV30Vamp > 0, 'POST /api/admin/migrate-local-db must execute migrate_v3_0_vampire_domains.mjs');
  assert.ok(idxV30Econ < idxTriggers && idxV30Vamp < idxTriggers, 'Ver 3.0 public.* migrations must execute strictly BEFORE migrate_v2_2_sync_triggers.mjs');

  // CRITICAL-1 + HIGH-2-S1 + HIGH-3-S3 + LOW-2-S1: Catalog sync fallbacks/canaries, parallel R2 pool & Wiki metadata
  assert.equal(REQUIRED_CANARY_PET_TYPES.includes('huyet_to_nu_so_vampire'), true);
  assert.equal(REQUIRED_CANARY_ITEM_IDS.includes('weapon_v30_u_1'), true);
  assert.equal(REQUIRED_CANARY_ITEM_IDS.includes('sig_weapon_canh_kim_angel'), true);
  const legacyAdminCandidates = getAdminSyncBaseCandidates('legacy', { LEGACY_ADMIN_URL: 'https://custom-legacy.thodong.com' });
  assert.equal(legacyAdminCandidates[0], 'https://custom-legacy.thodong.com');
  assert.equal(getAdminSyncBaseCandidates('legacy', {}).includes('https://legacy.thodong.com'), true);
  const verifyCandidates = getVerifyNodeUrlCandidates({ DB_URL_LEGACY: 'http://192.168.1.91:5435' });
  assert.equal(verifyCandidates.legacy[0], 'http://192.168.1.91:5435');
  assert.equal(verifyCandidates.legacy.includes('https://supa.thodong.com'), true);

  assert.equal(WIKI_HTML_ROUTES.includes('/meta/'), true);
  assert.equal(REQUIRED_WIKI_JSONS.includes('meta_v30.json'), true);
  assert.equal(REQUIRED_WIKI_JSONS.includes('phap_tuong.json'), true);
  assert.equal(WIKI_METADATA.updated_at, '2026-12-17');

  let activeUploads = 0;
  let maxConcurrentUploads = 0;
  const mockManifest = Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`assets/test_${i}.webp`, `v2/deadbeef/assets/test_${i}.webp`]));
  const poolRes = await uploadToR2WithWranglerPool(Object.keys(mockManifest), mockManifest, {
    concurrency: 8,
    uploadFn: async () => {
      activeUploads += 1;
      maxConcurrentUploads = Math.max(maxConcurrentUploads, activeUploads);
      await new Promise((r) => setTimeout(r, 10));
      activeUploads -= 1;
    },
  });
  assert.equal(poolRes.uploaded, 16);
  assert.ok(maxConcurrentUploads > 1 && maxConcurrentUploads <= 8, `Expected parallel pool <= 8, got maxConcurrent=${maxConcurrentUploads}`);
});

// =============================================================================
// 6. Strict Branch Scope Guardrail (Zero Edits to cloudflare/sumi-api-router or sepayQr*)
// =============================================================================
test('6. Zero edits to cloudflare/sumi-api-router/* or sepayQr* on feat/v3-0-mega vs origin/main', (t) => {
  let baseRef = 'origin/main';
  try {
    execFileSync('git', ['rev-parse', '--verify', baseRef], { cwd: WORKTREE_ROOT, stdio: 'pipe' });
  } catch {
    try {
      execFileSync('git', ['rev-parse', '--verify', 'main'], { cwd: WORKTREE_ROOT, stdio: 'pipe' });
      baseRef = 'main';
    } catch {
      t.skip('Neither origin/main nor main ref available in shallow git checkout');
      return;
    }
  }

  const diffOut = execFileSync('git', ['diff', '--name-only', `${baseRef}...HEAD`], {
    cwd: WORKTREE_ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const changedFiles = diffOut
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  const forbiddenRouterHits = changedFiles.filter((f) => f.startsWith('cloudflare/sumi-api-router/'));
  const forbiddenSepayHits = changedFiles.filter((f) => /sepayQr/i.test(f));

  assert.deepEqual(
    forbiddenRouterHits,
    [],
    `Forbidden edits to cloudflare/sumi-api-router/* detected: ${forbiddenRouterHits.join(', ')}`,
  );
  assert.deepEqual(
    forbiddenSepayHits,
    [],
    `Forbidden edits to sepayQr* detected: ${forbiddenSepayHits.join(', ')}`,
  );
});

// =============================================================================
// 7. @Nhiễm Nhiễm Mini-RAG Ver 3.0 Standalone Query Coverage & 2-Slice Budget
// =============================================================================
test('7. @Nhiễm Nhiễm Mini-RAG resolves standalone Ver 3.0 queries (Vampire, /truytinh, /batdiep, /thuongdoan, /tulong) within <= 1800 char 2-slice budget', () => {
  assert.ok(AI_KNOWLEDGE_SLICES.combat.includes('10 Thiên Thần/Angel'));
  assert.ok(AI_KNOWLEDGE_SLICES.combat.includes('75 Vũ Khí, 35 Bảo Ngọc & 34 Chiến Hồn Chân Thần'));
  assert.ok(AI_KNOWLEDGE_SLICES.combat.includes('74 Hồn Nguyên'));
  assert.ok(AI_KNOWLEDGE_SLICES.quanli.includes('294 khẩu vị'));

  // Every 2-slice pair across the entire Mini-RAG store must stay strictly <= 1800 chars
  const sliceEntries = Object.entries(AI_KNOWLEDGE_SLICES);
  for (let i = 0; i < sliceEntries.length; i += 1) {
    for (let j = i + 1; j < sliceEntries.length; j += 1) {
      const [k1, v1] = sliceEntries[i];
      const [k2, v2] = sliceEntries[j];
      const pairLen = v1.length + v2.length;
      assert.ok(pairLen <= 1800, `AI_KNOWLEDGE_SLICES pair ${k1}+${k2} exceeds 1800 chars (${pairLen})`);
    }
  }

  const queries = [
    { q: 'vampire la gi', expectKey: 'signature_phap_tuong' },
    { q: '/truytinh choi sao', expectKey: 'core' },
    { q: '/batdiep choi sao', expectKey: 'core' },
    { q: '/thuongdoan lv45', expectKey: 'core' },
    { q: '/tulong private pve', expectKey: 'core' },
  ];
  for (const { q, expectKey } of queries) {
    const res = selectRelevantKnowledgeSlices(q);
    assert.ok(res.keys.length > 0, `selectRelevantKnowledgeSlices("${q}") returned empty slices`);
    assert.ok(res.keys.includes(expectKey), `selectRelevantKnowledgeSlices("${q}") expected '${expectKey}', got ${JSON.stringify(res.keys)}`);
    assert.ok(res.text.length > 0 && res.charCount <= 1800, `selectRelevantKnowledgeSlices("${q}") charCount out of range: ${res.charCount}`);
  }
});
