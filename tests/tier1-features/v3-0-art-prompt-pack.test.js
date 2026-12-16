/**
 * tests/tier1-features/v3-0-art-prompt-pack.test.js
 *
 * Ver 3.0 Mega Art Prompt Pack (482 Assets / 6 Batches, 298 Unique New Discord emoji_keys)
 * 100% portable TDD verification suite:
 *  1. Exact 482 assets across 6 batches (75 + 225 + 34 + 60 + 60 + 28), 0 duplicate IDs or paths.
 *  2. Exact 298 unique new Discord emoji_keys (30 + 90 + 34 + 60 + 60 + 24), all ^[a-z0-9_]{2,32}$,
 *     0 collisions with src/config/custom_emojis.json, and 298 <= 735 freed vault capacity.
 *  3. Strict Vampire Faction aesthetic & anatomy rules:
 *     - 100% self-luminous glowing crimson-red eyes (Mắt Đỏ Phát Quang).
 *     - 0% forced red hair (authentic Gothic palettes matching the 6 reference images).
 *     - Short 35-degree sleek pointed Vampire ears (0 long Elf ears, 0 beast ears).
 *     - Early-Kemonomimi ornate organic frame references (frame_hon_nguyen_huyet_nguyet_thien_lang_nu.png
 *       & frame_bond_huyet_nguyet_thien_lang_nu.png; 0 stiff plain double metal rail).
 *     - Pure Blood-Crimson / Obsidian / Burnished-Gold-Chain Huyết Vực (0% purple/cyan neon).
 *  4. Gen-2 species isolation (Angel / Elf / Kemonomimi), exact 34 Chiến Hồn parity with EQUIPMENT_BY_ID,
 *     30x2 Weapons across 10 elements, 60 Domains/Senses/Realms (70% Unique / 30% Normal),
 *     24 Economy icons + 4 Realm 3.0B Outpost buildings.
 *  5. Portable end-to-end export into isolated temp directory (all 6 JSON + 6 %PDF- PDFs +
 *     Master_Manifest_482.json + Codex_Execution_Instructions.md + _prompts/ mirror).
 *  6. Conditional live-disk mirror check when scratch\Ver3_0_Mega_Art_Prompt_Pack and
 *     D:\Files\Botghost - Nhiem Nhiem\Full AI Gen\SuMi_Ver_3_0_Mega exist on host.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { EQUIPMENT_BY_ID } from '../../src/data/catalog.js';
import {
  V30_BATCH_DEFINITIONS,
  V30_FREED_VAULT_CAPACITY,
  V30_VAMPIRE_REF_FILENAMES,
  V30_FRAME_REF_FILENAMES,
  OUTPUT_PACK_DIR,
  CODEX_OUTPUT_ROOT,
  buildV30Batches,
  buildV30MasterManifest,
  validateV30Batches,
  buildProgressLedger,
  buildCodexExecutionInstructions,
  exportV30PromptPacks,
} from '../../scripts/generate_v3_0_prompts_pdf.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKTREE_ROOT = path.resolve(__dirname, '../..');
const CUSTOM_EMOJIS_PATH = path.join(WORKTREE_ROOT, 'src', 'config', 'custom_emojis.json');

const EXPECTED_BATCH_SLUGS = [
  'Batch_1_Vampire_Faction_75',
  'Batch_2_Gen2_Pets_And_Relics_225',
  'Batch_3_Chien_Hon_Chan_Than_34',
  'Batch_4_New_Weapons_30x2_60',
  'Batch_5_New_Domains_Senses_Realms_60',
  'Batch_6_Economy_And_Realm_Outposts_28',
];

const EXPECTED_BATCH_COUNTS = [75, 225, 34, 60, 60, 28];
const EXPECTED_BATCH_EMOJI_COUNTS = [30, 90, 34, 60, 60, 24];

const EXPECTED_VAMPIRE_IDS = [
  'huyet_to_nu_so_vampire',
  'huyet_nguyet_ba_tuoc_vampire',
  'ngan_huyet_thanh_vuong_vampire',
  'xich_hong_cong_chua_vampire',
  'u_huyet_co_nuong_vampire',
];

const EXPECTED_VAMPIRE_SLUGS = ['nu_so', 'ba_tuoc', 'thanh_vuong', 'cong_chua', 'co_nuong'];

const EXPECTED_GEN2_ANGELS = [
  'canh_kim_than_su_angel',
  'thanh_moc_sinh_menh_angel',
  'hai_trieu_thien_su_angel',
  'thien_hoa_chuc_phuc_angel',
  'hon_don_so_nguyen_angel',
];

const EXPECTED_GEN2_ELVES = [
  'canh_kim_tinh_linh_elf',
  'co_moc_u_lam_elf',
  'tan_hoa_tro_tan_elf',
  'hoang_tho_thach_vuong_elf',
  'thien_quang_doa_lac_elf',
];

const EXPECTED_GEN2_KEMO = [
  'quang_minh_linh_loc_co',
  'vinh_da_huyen_mieu_co',
  'hu_khong_ngan_diep_co',
  'hon_don_thai_co_long_co',
  'cuu_thien_loi_ung_co',
];

const EXPECTED_34_SOUL_BASE_IDS = [
  'soul_mythic_1',
  'soul_mythic_2',
  'soul_mythic_3',
  ...Array.from({ length: 16 }, (_, i) => `soul_unique_${i + 1}`),
  ...Array.from({ length: 5 }, (_, i) => `soul_v25_u_${i + 1}`),
  ...Array.from({ length: 10 }, (_, i) => `soul_v27_u_${i + 1}`),
];

const EXPECTED_10_ELEMENTS = [
  'Kim',
  'Mộc',
  'Thủy',
  'Hỏa',
  'Thổ',
  'Quang',
  'Ám',
  'Lôi',
  'Hư Không',
  'Hỗn Độn',
];

const EXPECTED_5_DOMAIN_ELEMENTS = [
  'Kiếm Vực',
  'Trận Vực',
  'Minh Vực',
  'Huyễn Vực',
  'Thánh Vực',
];

const EXPECTED_24_ECONOMY_IDS = [
  // /truytinh (6)
  'tt_kinh_tinh_ban',
  'tt_binh_luu_ly',
  'tt_tinh_huy',
  'tt_sao_bang',
  'tt_nguyet_hoa',
  'tt_tinh_van',
  // /batdiep (6)
  'bd_vot_to_tien',
  'bd_chuong_gio',
  'bd_phan_tien',
  'bd_diep_xuan_ha',
  'bd_diep_thu_dong',
  'bd_linh_mat',
  // /thuongdoan (6)
  'td_phi_thuyen_t1',
  'td_phi_thuyen_t4',
  'td_kien_hang_si',
  'td_hai_do_cuu_chau',
  'td_bao_linh_khi',
  'td_an_thuong_hoi',
  // /tulong (6)
  'tl_tran_ban_bat_quai',
  'tl_linh_thach_moi',
  'tl_tran_ky',
  'tl_dia_hoa_xung',
  'tl_nguyen_khoi_cuc_pham',
  'tl_long_mach_cuc',
];

const EXPECTED_4_OUTPOST_IDS = [
  'vg_bld_don_dien',
  'vg_bld_tien_don_quan',
  'vg_bld_tram_khoang',
  'vg_bld_phe_tich',
];

test('1. Exact 482 assets across 6 batches (75+225+34+60+60+28), zero duplicate IDs or target_asset_paths', () => {
  assert.equal(V30_BATCH_DEFINITIONS.length, 6);
  assert.deepEqual(
    V30_BATCH_DEFINITIONS.map((b) => b.slug),
    EXPECTED_BATCH_SLUGS,
  );
  assert.deepEqual(
    V30_BATCH_DEFINITIONS.map((b) => b.expectedCount),
    EXPECTED_BATCH_COUNTS,
  );

  const batches = buildV30Batches();
  const validation = validateV30Batches(batches, { checkStyleRefFilesOnDisk: false });

  assert.equal(validation.totalAssets, 482);
  assert.equal(validation.duplicateIds, 0);
  assert.equal(validation.duplicatePaths, 0);
  assert.deepEqual(
    batches.map((b) => b.items.length),
    EXPECTED_BATCH_COUNTS,
  );

  const seenIds = new Set();
  const seenPaths = new Set();
  for (const b of batches) {
    for (const item of b.items) {
      assert.ok(item.id && typeof item.id === 'string', 'Every item must have a non-empty id');
      assert.equal(item.id, item.uid, `uid must match id for ${item.id}`);
      assert.equal(seenIds.has(item.id), false, `Duplicate id: ${item.id}`);
      seenIds.add(item.id);

      assert.ok(item.target_asset_path, `Missing target_asset_path for ${item.id}`);
      assert.equal(item.target_asset_path, item.target_rel_path, `target_rel_path must match target_asset_path for ${item.id}`);
      assert.equal(seenPaths.has(item.target_asset_path), false, `Duplicate target_asset_path: ${item.target_asset_path}`);
      seenPaths.add(item.target_asset_path);

      assert.ok(typeof item.prompt_en === 'string' && item.prompt_en.length >= 200, `Prompt too short for ${item.id}`);
      assert.ok(typeof item.negative_constraints === 'string' && item.negative_constraints.length >= 60, `Negative lock too short for ${item.id}`);
    }
  }
  assert.equal(seenIds.size, 482);
  assert.equal(seenPaths.size, 482);
});

test('2. Exact 298 unique new Discord emoji_keys (30+90+34+60+60+24), valid format, 0 collisions with custom_emojis.json, <= 735 freed capacity', () => {
  const batches = buildV30Batches();
  const existingEmojis = JSON.parse(fs.readFileSync(CUSTOM_EMOJIS_PATH, 'utf8'));
  const validation = validateV30Batches(batches, {
    existingEmojis,
    checkStyleRefFilesOnDisk: false,
  });

  assert.equal(V30_FREED_VAULT_CAPACITY, 735);
  assert.equal(validation.totalEmojiKeys, 298);
  assert.ok(validation.totalEmojiKeys <= V30_FREED_VAULT_CAPACITY, 'New emoji_keys must fit inside 735 freed vault slots');
  assert.equal(validation.existingEmojiCollisions, 0);
  assert.equal(validation.invalidEmojiKeys, 0);

  const perBatchEmojiCounts = batches.map(
    (b) => b.items.filter((it) => it.emoji_key !== null).length,
  );
  assert.deepEqual(perBatchEmojiCounts, EXPECTED_BATCH_EMOJI_COUNTS);

  const seenKeys = new Set();
  for (const b of batches) {
    for (const item of b.items) {
      if (item.emoji_key === null) continue;
      assert.match(
        item.emoji_key,
        /^[a-z0-9_]{2,32}$/,
        `emoji_key '${item.emoji_key}' for ${item.id} must match ^[a-z0-9_]{2,32}$`,
      );
      assert.equal(seenKeys.has(item.emoji_key), false, `Duplicate emoji_key: ${item.emoji_key}`);
      seenKeys.add(item.emoji_key);
      assert.equal(
        Object.hasOwn(existingEmojis, item.emoji_key),
        false,
        `Collision with existing custom_emojis.json: ${item.emoji_key}`,
      );
    }
  }
  assert.equal(seenKeys.size, 298);
});

test('3. Batch 1 Vampire Faction enforces 100% glowing red eyes, 0 forced red hair, 35-deg ears, early-Kemo frames, and pure crimson/obsidian/gold Huyết Vực', () => {
  const batches = buildV30Batches();
  const batch1 = batches[0];
  assert.equal(batch1.items.length, 75);

  const vampPetItems = batch1.items.filter(
    (it) => EXPECTED_VAMPIRE_IDS.includes(it.owner_pet_id) && !it.sub_category.startsWith('huyet_vuc_'),
  );
  assert.equal(vampPetItems.length, 30, '5 Vampires × 6 files = 30 assets');

  // Verify exact hair palettes for each of the 5 Vampires
  const hairExpectations = {
    huyet_to_nu_so_vampire: /platinum-silver porcelain white/i,
    huyet_nguyet_ba_tuoc_vampire: /glossy lacquer jet-black/i,
    ngan_huyet_thanh_vuong_vampire: /obsidian-black.*silver.*crimson streaks/i,
    xich_hong_cong_chua_vampire: /moonlit snow-white.*blood-wine underlayer/i,
    u_huyet_co_nuong_vampire: /dark midnight-wine black/i,
  };

  for (const petId of EXPECTED_VAMPIRE_IDS) {
    const family = vampPetItems.filter((it) => it.owner_pet_id === petId);
    assert.equal(family.length, 6, `${petId} must have exactly 6 assets`);

    const subCats = family.map((it) => it.sub_category).sort();
    assert.deepEqual(subCats, [
      'bond_avatar_frame',
      'hon_nguyen_avatar_frame',
      'hon_nguyen_portrait_crest',
      'pet_base',
      'pet_evo',
      'pet_hon_nguyen',
    ]);

    // Exactly 3 emoji_keys per Vampire (base, evo, hn medallion — 0 for HN splash & frames)
    const withEmoji = family.filter((it) => it.emoji_key !== null).map((it) => it.sub_category).sort();
    assert.deepEqual(withEmoji, ['hon_nguyen_portrait_crest', 'pet_base', 'pet_evo']);

    const characterPortraits = family.filter((it) =>
      ['pet_base', 'pet_evo', 'pet_hon_nguyen', 'hon_nguyen_portrait_crest'].includes(it.sub_category),
    );
    assert.equal(characterPortraits.length, 4);

    for (const item of characterPortraits) {
      // 100% Mắt Đỏ Phát Quang
      assert.match(
        item.prompt_en,
        /self-luminous glowing .*crimson.*eyes/i,
        `${item.id} must enforce self-luminous glowing crimson-red eyes`,
      );
      // Short 35-degree sleek pointed Vampire ears
      assert.match(
        item.prompt_en,
        /35-degree.*pointed Vampire ears/i,
        `${item.id} must enforce short 35-degree pointed Vampire ears`,
      );
      assert.match(
        item.prompt_en,
        /ZERO long horizontal Elf ears/i,
        `${item.id} must forbid long horizontal Elf ears`,
      );
      assert.match(
        item.prompt_en,
        /ZERO animal\/beast ears/i,
        `${item.id} must forbid animal/beast ears`,
      );
      // Authentic Gothic hair palette & ZERO forced red hair
      assert.match(
        item.prompt_en,
        hairExpectations[petId],
        `${item.id} must preserve authentic Gothic hair palette`,
      );
      assert.doesNotMatch(
        item.prompt_en,
        /\b(?:primary|solid|bright|vivid|fiery|pure|full)?\s*(?:red|crimson|scarlet)\s+hair\b/i,
        `${item.id} must NEVER force red/crimson primary hair in prompt_en`,
      );
      assert.match(
        item.negative_constraints,
        /red hair/i,
        `${item.id} negative_constraints must explicitly ban forced red hair`,
      );
    }

    // Frames must reference early-Kemonomimi ornate organic frame refs
    const frames = family.filter((it) => it.sub_category.includes('avatar_frame'));
    assert.equal(frames.length, 2);
    for (const f of frames) {
      assert.ok(
        f.style_references.includes('frame_hon_nguyen_huyet_nguyet_thien_lang_nu.png')
        && f.style_references.includes('frame_bond_huyet_nguyet_thien_lang_nu.png'),
        `${f.id} must reference early-Kemonomimi ornate organic frame refs`,
      );
      assert.match(
        f.prompt_en,
        /ZERO stiff plain double metal rail/i,
        `${f.id} must explicitly forbid stiff plain double metal rail`,
      );
    }
  }

  // 15 Huyết Vực Cứu Cực × 3 stages = 45 files
  const huyetVucItems = batch1.items.filter((it) => it.sub_category.startsWith('huyet_vuc_'));
  assert.equal(huyetVucItems.length, 45);
  assert.equal(huyetVucItems.filter((it) => it.emoji_key !== null).length, 15, 'Only _s3 gets a Discord emoji');

  for (const slug of EXPECTED_VAMPIRE_SLUGS) {
    for (const kind of ['sig_domain', 'sig_sense', 'sig_realm']) {
      for (const st of ['s1', 's2', 's3']) {
        const expectedId = `${kind}_${slug}_${st}`;
        const found = huyetVucItems.find((it) => it.id === expectedId);
        assert.ok(found, `Missing Huyết Vực item ${expectedId}`);
        assert.equal(found.target_asset_path, `assets/domains/${expectedId}.webp`);
        assert.equal(found.emoji_key, st === 's3' ? expectedId : null);
        // Pure Blood-Crimson / Obsidian / Burnished-Gold-Chain — ZERO purple/cyan neon
        assert.match(found.prompt_en, /Blood-Crimson/i);
        assert.match(found.prompt_en, /Obsidian/i);
        assert.match(found.prompt_en, /Gold-Chain/i);
        assert.match(found.prompt_en, /ZERO purple\/cyan neon/i);
        assert.match(found.negative_constraints, /purple neon/i);
        assert.match(found.negative_constraints, /cyan neon/i);
      }
    }
  }

  assert.equal(V30_VAMPIRE_REF_FILENAMES.length, 6);
  assert.deepEqual(V30_FRAME_REF_FILENAMES, [
    'frame_hon_nguyen_huyet_nguyet_thien_lang_nu.png',
    'frame_bond_huyet_nguyet_thien_lang_nu.png',
  ]);
});

test('4. Batches 2..6 enforce Gen-2 species isolation, 34 Chiến Hồn EQUIPMENT_BY_ID parity, 30x2 weapons, 60 domains/senses/realms, and 24+4 economy/outposts', () => {
  const batches = buildV30Batches();

  // ---- Batch 2: 15 Gen-2 Pets (90) + 45 Relics × 3 (135) = 225 ----
  const batch2 = batches[1];
  assert.equal(batch2.items.length, 225);

  const allGen2Pets = [...EXPECTED_GEN2_ANGELS, ...EXPECTED_GEN2_ELVES, ...EXPECTED_GEN2_KEMO];
  for (const petId of allGen2Pets) {
    const family = batch2.items.filter(
      (it) => it.owner_pet_id === petId && !it.sub_category.startsWith('sig_'),
    );
    assert.equal(family.length, 6, `Gen-2 pet ${petId} must have 6 files`);

    const frames = family.filter((it) => it.sub_category.includes('avatar_frame'));
    assert.equal(frames.length, 2);
    for (const f of frames) {
      assert.ok(
        f.style_references.includes('frame_hon_nguyen_huyet_nguyet_thien_lang_nu.png')
        && f.style_references.includes('frame_bond_huyet_nguyet_thien_lang_nu.png'),
        `Gen-2 frame ${f.id} must reference early-Kemonomimi ornate organic frame refs`,
      );
    }

    const portraits = family.filter((it) =>
      ['pet_base', 'pet_evo', 'pet_hon_nguyen', 'hon_nguyen_portrait_crest'].includes(it.sub_category),
    );
    for (const p of portraits) {
      if (EXPECTED_GEN2_KEMO.includes(petId)) {
        assert.match(p.prompt_en, /ZERO pointed Elf ears/i, `Kemo ${p.id} must ban pointed Elf ears`);
        assert.match(p.prompt_en, /ZERO anti-hero scowl/i, `Kemo ${p.id} must ban anti-hero scowl`);
        assert.match(p.negative_constraints, /pointed elf ears/i);
      } else if (EXPECTED_GEN2_ANGELS.includes(petId)) {
        assert.match(p.prompt_en, /human ears ONLY/i, `Angel ${p.id} must enforce human ears ONLY`);
        assert.match(p.prompt_en, /ZERO pointed Elf ears/i);
        assert.match(p.prompt_en, /ZERO animal ears/i);
      } else if (EXPECTED_GEN2_ELVES.includes(petId)) {
        assert.match(p.prompt_en, /long horizontal pointed Elf ears/i, `Elf ${p.id} must have long horizontal pointed Elf ears`);
        assert.match(p.prompt_en, /anti-hero/i);
        assert.match(p.negative_constraints, /animal ears/i);
      }
    }
  }

  const gen2Relics = batch2.items.filter((it) => it.sub_category.startsWith('sig_'));
  assert.equal(gen2Relics.length, 135, '45 Gen-2 relics × 3 stages = 135');
  assert.equal(gen2Relics.filter((it) => it.emoji_key !== null).length, 45, 'Only _s3 stage gets Discord emoji');

  // ---- Batch 3: Exact 34 Chiến Hồn Evo matching EQUIPMENT_BY_ID verbatim ----
  const batch3 = batches[2];
  assert.equal(batch3.items.length, 34);
  assert.deepEqual(
    batch3.items.map((it) => it.source_item_id),
    EXPECTED_34_SOUL_BASE_IDS,
  );
  for (const item of batch3.items) {
    assert.ok(
      Object.hasOwn(EQUIPMENT_BY_ID, item.source_item_id),
      `Batch 3 source_item_id '${item.source_item_id}' must exist verbatim in EQUIPMENT_BY_ID`,
    );
    assert.equal(item.id, `${item.source_item_id}_evo`);
    assert.equal(item.emoji_key, `${item.source_item_id}_evo`);
    assert.equal(item.target_asset_path, `assets/items/${item.source_item_id}_evo.webp`);
    assert.deepEqual(item.identity_references, [`assets/items/${item.source_item_id}.webp`]);
    for (const refRel of item.identity_references) {
      assert.equal(
        fs.existsSync(path.join(WORKTREE_ROOT, refRel)),
        true,
        `Batch 3 identity_reference '${refRel}' must exist on disk in repo`,
      );
    }
  }

  // ---- Batch 4: 30 New Unique Weapons + 30 Chân Thần Weapons (3 × 10 elements) ----
  const batch4 = batches[3];
  assert.equal(batch4.items.length, 60);
  const baseWeapons = batch4.items.filter((it) => it.sub_category === 'weapon_unique');
  const evoWeapons = batch4.items.filter((it) => it.sub_category === 'weapon_evo');
  assert.equal(baseWeapons.length, 30);
  assert.equal(evoWeapons.length, 30);
  const elCounts = {};
  for (const w of baseWeapons) {
    elCounts[w.element] = (elCounts[w.element] || 0) + 1;
  }
  for (const el of EXPECTED_10_ELEMENTS) {
    assert.equal(elCounts[el], 3, `Expected exactly 3 new weapons for element ${el}, got ${elCounts[el]}`);
  }

  // ---- Batch 5: 30 Linh Vực (21U+9N) + 15 Thần Thức (11U+4N) + 15 Thần Cảnh (10U+5N) ----
  const batch5 = batches[4];
  assert.equal(batch5.items.length, 60);
  const domainsU = batch5.items.filter((it) => /^domain_v30_u_\d+$/.test(it.id));
  const domainsN = batch5.items.filter((it) => /^domain_v30_n_\d+$/.test(it.id));
  const sensesU = batch5.items.filter((it) => /^sense_v30_u_\d+$/.test(it.id));
  const sensesN = batch5.items.filter((it) => /^sense_v30_n_\d+$/.test(it.id));
  const realmsU = batch5.items.filter((it) => /^realm_v30_u_\d+$/.test(it.id));
  const realmsN = batch5.items.filter((it) => /^realm_v30_n_\d+$/.test(it.id));
  assert.equal(domainsU.length, 21);
  assert.equal(domainsN.length, 9);
  assert.equal(sensesU.length, 11);
  assert.equal(sensesN.length, 4);
  assert.equal(realmsU.length, 10);
  assert.equal(realmsN.length, 5);

  // 6 × 5 Domain Elements across the 30 Linh Vực
  const domainElCounts = {};
  for (const d of [...domainsU, ...domainsN]) {
    domainElCounts[d.element] = (domainElCounts[d.element] || 0) + 1;
  }
  for (const del of EXPECTED_5_DOMAIN_ELEMENTS) {
    assert.equal(domainElCounts[del], 6, `Expected 6 Linh Vực for ${del}, got ${domainElCounts[del]}`);
  }

  // ---- Batch 6: 24 Economy Mode Icons + 4 Realm 3.0B Outpost Icons ----
  const batch6 = batches[5];
  assert.equal(batch6.items.length, 28);
  const economyItems = batch6.items.filter((it) => it.emoji_key !== null);
  const outpostItems = batch6.items.filter((it) => it.emoji_key === null);
  assert.deepEqual(
    economyItems.map((it) => it.id),
    EXPECTED_24_ECONOMY_IDS,
  );
  assert.deepEqual(
    outpostItems.map((it) => it.id),
    EXPECTED_4_OUTPOST_IDS,
  );
  for (const o of outpostItems) {
    assert.equal(o.target_asset_path, `assets/realm/buildings/${o.id}.webp`);
  }
});

test('5. Portable end-to-end export generates all 6 JSON + 6 valid %PDF- PDFs + Master_Manifest_482.json + resumable Codex_Execution_Instructions.md in isolated tmpdir', async (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sumi-v30-prompt-pack-test-'));
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

  const tmpPackDir = path.join(tmpRoot, 'pack');
  const tmpCodexDir = path.join(tmpRoot, 'codex_mirror');

  const res = await exportV30PromptPacks({
    packDir: tmpPackDir,
    codexRootDir: tmpCodexDir,
    copyReferences: false,
    checkStyleRefFilesOnDisk: false,
    renderPdfs: true,
    silent: true,
  });

  assert.equal(res.ok, true);
  assert.equal(res.validation.totalAssets, 482);
  assert.equal(res.validation.totalEmojiKeys, 298);
  assert.equal(res.exported.length, 6);

  const codexPromptsDir = path.join(tmpCodexDir, '_prompts');

  for (const slug of EXPECTED_BATCH_SLUGS) {
    const packJson = path.join(tmpPackDir, `${slug}.json`);
    const packPdf = path.join(tmpPackDir, `${slug}.pdf`);
    const mirrorJson = path.join(codexPromptsDir, `${slug}.json`);
    const mirrorPdf = path.join(codexPromptsDir, `${slug}.pdf`);

    assert.equal(fs.existsSync(packJson), true, `Missing ${packJson}`);
    assert.equal(fs.existsSync(packPdf), true, `Missing ${packPdf}`);
    assert.equal(fs.existsSync(mirrorJson), true, `Missing mirror ${mirrorJson}`);
    assert.equal(fs.existsSync(mirrorPdf), true, `Missing mirror ${mirrorPdf}`);

    const pdfA = fs.readFileSync(packPdf);
    const pdfB = fs.readFileSync(mirrorPdf);
    assert.equal(pdfA.subarray(0, 5).toString('ascii'), '%PDF-', `${slug}.pdf must have %PDF- header`);
    assert.ok(pdfA.length > 20 * 1024, `${slug}.pdf should be >20KB, got ${pdfA.length}`);
    assert.equal(Buffer.compare(pdfA, pdfB), 0, `${slug}.pdf must be byte-identical in mirror`);
    assert.match(pdfA.subarray(Math.max(0, pdfA.length - 64)).toString('latin1'), /%%EOF/);

    const jsonA = fs.readFileSync(packJson, 'utf8');
    const jsonB = fs.readFileSync(mirrorJson, 'utf8');
    assert.equal(jsonA, jsonB, `${slug}.json must be byte-identical in mirror`);
  }

  const masterPath = path.join(tmpPackDir, 'Master_Manifest_482.json');
  const mirrorMasterPath = path.join(codexPromptsDir, 'Master_Manifest_482.json');
  assert.equal(fs.existsSync(masterPath), true);
  assert.equal(fs.existsSync(mirrorMasterPath), true);
  const master = JSON.parse(fs.readFileSync(masterPath, 'utf8'));
  assert.equal(master.totalAssets, 482);
  assert.equal(master.totalEmojiKeys, 298);
  assert.equal(master.items.length, 482);

  const instrPath = path.join(tmpPackDir, 'Codex_Execution_Instructions.md');
  const mirrorInstrPath = path.join(codexPromptsDir, 'Codex_Execution_Instructions.md');
  assert.equal(fs.existsSync(instrPath), true);
  assert.equal(fs.existsSync(mirrorInstrPath), true);
  const instrText = fs.readFileSync(instrPath, 'utf8');
  assert.match(instrText, /Master_Manifest_482\.json/);
  assert.match(instrText, /Batch 1[\s\S]*Batch 6/i);
  assert.match(instrText, /QUOTA-PROOF RESUME & PER-ASSET CHECKPOINT PROTOCOL/);
  assert.match(instrText, /_progress_ledger\.json/);
  assert.match(instrText, /_review_log\.jsonl/);
  assert.match(instrText, /generated_unreviewed/);
  assert.match(instrText, /status === "approved"/);
  assert.match(instrText, /status: "rejected"/);
  assert.match(instrText, /NEVER wait until the end of a batch/i);
  assert.match(instrText, /multi-account|đổi tài khoản/i);
  assert.match(instrText, /parallel subagents|subagent/i);
  assert.ok(
    instrText.includes(`$root = "${tmpCodexDir}"`),
    'Exported instructions PowerShell snippet must interpolate custom codexRootDir cleanly',
  );
  assert.ok(
    instrText.includes('Get-Content (Join-Path $root "_progress_ledger.json") -Raw -Encoding UTF8 | ConvertFrom-Json'),
    'PowerShell snippet must use Join-Path and -Encoding UTF8',
  );
  assert.ok(
    instrText.includes('@($items | Where-Object'),
    'PowerShell snippet must wrap Where-Object counts in @(...) for PS 5.1 safety',
  );
  assert.doesNotMatch(instrText, /D:Files/, 'Must never contain backslash-stripped D:Files path');
  assert.doesNotMatch(instrText, /\$root_progress_ledger/, 'Must never contain corrupted $root_progress_ledger token');

  // Verify _progress_ledger.json (482 entries) created in both tmpPackDir & tmpCodexDir
  const packLedgerPath = path.join(tmpPackDir, '_progress_ledger.json');
  const codexLedgerPath = path.join(tmpCodexDir, '_progress_ledger.json');
  assert.equal(fs.existsSync(packLedgerPath), true, 'Template _progress_ledger.json missing in packDir');
  assert.equal(fs.existsSync(codexLedgerPath), true, 'Persistent _progress_ledger.json missing in codexRootDir');

  const ledger = JSON.parse(fs.readFileSync(codexLedgerPath, 'utf8'));
  assert.equal(ledger.total_assets, 482);
  assert.equal(ledger.review_log_file, '_review_log.jsonl');
  assert.deepEqual(ledger.summary, { pending: 482, generated_unreviewed: 0, approved: 0, rejected: 0 });
  const ledgerIds = Object.keys(ledger.assets);
  assert.equal(ledgerIds.length, 482);
  for (const item of master.items) {
    const entry = ledger.assets[item.id];
    assert.ok(entry, `Missing ledger entry for ${item.id}`);
    assert.deepEqual(entry, {
      batch: item.batch,
      id: item.id,
      target_asset_path: item.target_asset_path,
      status: 'pending',
      generated_at: null,
      reviewed_at: null,
      approved: false,
      attempts: 0,
      reviewer_note: '',
    });
  }

  // Re-running export with preserveExistingCodexLedger=true must NOT clobber recorded live progress
  ledger.assets.huyet_to_nu_so_vampire.status = 'approved';
  ledger.assets.huyet_to_nu_so_vampire.approved = true;
  ledger.assets.huyet_to_nu_so_vampire.attempts = 1;
  fs.writeFileSync(codexLedgerPath, JSON.stringify(ledger, null, 2), 'utf8');
  const rerunRes = await exportV30PromptPacks({
    packDir: tmpPackDir,
    codexRootDir: tmpCodexDir,
    copyReferences: false,
    checkStyleRefFilesOnDisk: false,
    renderPdfs: false,
    silent: true,
  });
  assert.equal(rerunRes.codexLedgerPreserved, true);
  const afterRerunLedger = JSON.parse(fs.readFileSync(codexLedgerPath, 'utf8'));
  assert.equal(afterRerunLedger.assets.huyet_to_nu_so_vampire.status, 'approved');
  assert.equal(afterRerunLedger.assets.huyet_to_nu_so_vampire.approved, true);

  // Ensure pure builders match exported files & default CODEX_OUTPUT_ROOT PowerShell snippet has intact backslashes
  const pureMaster = buildV30MasterManifest();
  assert.equal(pureMaster.items.length, 482);
  assert.equal(Object.keys(buildProgressLedger(pureMaster).assets).length, 482);
  const pureInstr = buildCodexExecutionInstructions(pureMaster);
  assert.ok(pureInstr.length > 1500);
  assert.ok(
    pureInstr.includes(`$root = "${CODEX_OUTPUT_ROOT}"`),
    'Default instructions PowerShell snippet must preserve intact D:\\Files\\... backslashes',
  );
  assert.ok(
    pureInstr.includes('Get-Content (Join-Path $root "_progress_ledger.json") -Raw -Encoding UTF8 | ConvertFrom-Json'),
  );
  assert.doesNotMatch(pureInstr, /D:Files/);
  assert.doesNotMatch(pureInstr, /\$root_progress_ledger/);
});

test('6. Live-disk generated pack & Codex mirror parity check (verified independently per mounted directory)', (t) => {
  const packExists = fs.existsSync(path.join(OUTPUT_PACK_DIR, 'Master_Manifest_482.json'));
  const codexPromptsDir = path.join(CODEX_OUTPUT_ROOT, '_prompts');
  const codexRefsDir = path.join(CODEX_OUTPUT_ROOT, '_references');
  const codexExists = fs.existsSync(path.join(codexPromptsDir, 'Master_Manifest_482.json'));

  if (!packExists && !codexExists) {
    t.skip('External scratch/D: output directories not generated on this environment (portable CI mode)');
    return;
  }

  function verifyPromptBundleDir(baseDir) {
    assert.equal(fs.existsSync(path.join(baseDir, 'Master_Manifest_482.json')), true, `Missing Master_Manifest_482.json in ${baseDir}`);
    const instrFile = path.join(baseDir, 'Codex_Execution_Instructions.md');
    assert.equal(fs.existsSync(instrFile), true, `Missing Codex_Execution_Instructions.md in ${baseDir}`);
    const instr = fs.readFileSync(instrFile, 'utf8');
    assert.ok(instr.includes(`$root = "${CODEX_OUTPUT_ROOT}"`), `Corrupted $root in ${instrFile}`);
    assert.doesNotMatch(instr, /D:Files/);
    assert.doesNotMatch(instr, /\$root_progress_ledger/);

    for (const slug of EXPECTED_BATCH_SLUGS) {
      const jsonPath = path.join(baseDir, `${slug}.json`);
      const pdfPath = path.join(baseDir, `${slug}.pdf`);
      assert.equal(fs.existsSync(jsonPath), true, `Missing ${jsonPath}`);
      assert.equal(fs.existsSync(pdfPath), true, `Missing ${pdfPath}`);
      const pdfBuf = fs.readFileSync(pdfPath);
      assert.equal(pdfBuf.subarray(0, 5).toString('ascii'), '%PDF-', `Invalid %PDF- header for ${pdfPath}`);
      assert.ok(pdfBuf.length > 20 * 1024, `PDF too small: ${pdfPath}`);
    }
  }

  function verifyLedgerFile(ledgerPath) {
    assert.equal(fs.existsSync(ledgerPath), true, `Missing ${ledgerPath}`);
    const parsedLedger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
    assert.equal(parsedLedger.total_assets, 482);
    assert.equal(Object.keys(parsedLedger.assets || {}).length, 482);
  }

  if (packExists) {
    verifyPromptBundleDir(OUTPUT_PACK_DIR);
    verifyLedgerFile(path.join(OUTPUT_PACK_DIR, '_progress_ledger.json'));
  }

  if (codexExists) {
    verifyPromptBundleDir(codexPromptsDir);
    verifyLedgerFile(path.join(CODEX_OUTPUT_ROOT, '_progress_ledger.json'));
    for (const refName of [
      ...V30_VAMPIRE_REF_FILENAMES,
      ...V30_FRAME_REF_FILENAMES,
      'hn_medallion_ref_1_vinh_da_elf.jpg',
      'hn_medallion_ref_2_tu_nguc_elf.jpg',
      'hn_medallion_ref_3_hoang_tuyen_elf.jpg',
    ]) {
      assert.equal(
        fs.existsSync(path.join(codexRefsDir, refName)),
        true,
        `Missing mirrored reference image ${refName} in ${codexRefsDir}`,
      );
    }
  }

  if (packExists && codexExists) {
    for (const relName of [
      'Master_Manifest_482.json',
      'Codex_Execution_Instructions.md',
      ...EXPECTED_BATCH_SLUGS.flatMap((slug) => [`${slug}.json`, `${slug}.pdf`]),
    ]) {
      const a = fs.readFileSync(path.join(OUTPUT_PACK_DIR, relName));
      const b = fs.readFileSync(path.join(codexPromptsDir, relName));
      assert.equal(Buffer.compare(a, b), 0, `Cross-root mismatch between scratch and D: mirror for ${relName}`);
    }
  }
});
