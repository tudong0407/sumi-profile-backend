/**
 * tests/tier1-features/v3-0-gen2-pets-ecp.test.js
 * Task 8 (SuMi Ver 3.0 Mega Expansion):
 * 1. Canonical 15 Gen-2 Humanoid Pets (5 Angel + 5 Elf + 5 Thú Nhân) + 45 Cứu Cực Relics
 *    + 15 Genesis 1/1 Skills + 30 Frames (15 Bond + 15 Hồn Nguyên) + /quanli parity + Emoji fallbacks
 *    + Portable Batch 2 Codex Manifest (225 assets) 1:1 verbatim cross-check.
 * 2. SuMi-ECP v3.0 Deterministic Combat Power Metric (ecpEvaluator.js):
 *    - Real compiled stats from statsCompiler.js + deterministic 5-axis HAX potency (NOT win-rate simulation).
 *    - All 15 Gen-2 pets strictly exceed their Ver 2.7 Gen-1 faction mean (>= +4.60% totalEcp, BOTH statEcp & haxMult higher),
 *      reflecting the Ver 3.0 4-Faction Apex hierarchy (Angel #1..#5 led by `hon_don_so_nguyen_angel` >> Vampire ≈ Elf ≈ Thú Nhân).
 *    - Law 2: Fuyumi's Rank 6 cuu_vi_hong_ho strictly outranks every Gen-2 pet & Vampire in ECP and live 1v1 combat.
 * 3. Angel Universal Off-Owner Relics (15 Gen-2 Angel relics: is_angel_universal_relic === true, 1.14x off-owner,
 *    2/3 Universal Set), /quaytran 68 Wish Pets / 207 Relics, 0 orphan HAX keys, 0 Unicode pictographs,
 *    and live 1v1 + 3v3 execution across all 15 Gen-2 pets.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as cat from '../../src/data/catalog.js';
import * as bondCat from '../../src/data/v18PetBondCatalog.js';
import * as shopCat from '../../src/data/v20ShopCatalog.js';
import * as eh from '../../src/config/emojiHelper.js';
import {
  V13_PET_HAX,
  V13_EQUIP_HAX,
  V30_GEN2_PET_HAX,
  V30_GEN2_SIGNATURE_EQUIP_HAX,
  getCombatantV13HaxList,
} from '../../src/services/battleEngine/v13HaxRegistry.js';
import {
  computePetECP,
  computeFactionBaselineECP,
  ECP_VERSION,
} from '../../src/services/battleEngine/ecpEvaluator.js';
import { compileCombatant, createInitialCombatState } from '../../src/services/battleEngine/statsCompiler.js';
import { evaluateSignatureSetBonus } from '../../src/services/battleEngine/setBonusEngine.js';
import {
  getActiveSignatureRelicUltimates,
  createUltimateState,
  tryTriggerUltimate,
} from '../../src/services/battleEngine/ultimateEngine.js';
import {
  evaluateTargetDodgePhase,
} from '../../src/services/battleEngine/haxEngine.js';
import {
  GENESIS_SKILL_REGISTRY,
  getTierRank,
  getCombatantSignatureGenesisList,
  initGenesisBattleState,
  triggerGenesisBattleStart,
  triggerGenesisPreAttack,
  triggerGenesisFatalCheck,
} from '../../src/services/battleEngine/genesisEngine.js';
import { simulateBattle, simulateBattleFast } from '../../src/services/battleEngine/battleService.js';
import { simulateTeamBattle } from '../../src/services/battleEngine/teamBattleService.js';
import {
  getSignatureRelicCatalogSummary,
  assertValidPublicWishlistPet,
} from '../../src/services/signatureRelicService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKTREE_ROOT = path.resolve(__dirname, '../..');
const BATCH2_JSON_PATH = path.resolve(
  WORKTREE_ROOT,
  '../Ver3_0_Mega_Art_Prompt_Pack/Batch_2_Gen2_Pets_And_Relics_225.json',
);
const METRICS_JSON_PATH = path.resolve(WORKTREE_ROOT, 'src/data/v18BondFrameMetrics.json');

const EMOJI_PICTOGRAPH_RE = /\p{Extended_Pictographic}/u;
const BAD_HAX_TEXT_RE = /bỏ qua khiên|70% Khiên \/ 30% HP|Khiên kháng \d+% DoT|Khiên kháng \d+% sát thương DoT|khiên chống DoT \d+%|miễn nhiễm \d+% sát thương Độc|Miễn nhiễm \d+% Khống Chế/i;
const DISCORD_EMOJI_TAG_RE = /^<a?:[a-zA-Z0-9_]{2,32}:\d{15,22}>$/;
const TEN_ELEMENTS = ['Kim', 'Mộc', 'Thủy', 'Hỏa', 'Thổ', 'Quang', 'Ám', 'Lôi', 'Hư Không', 'Hỗn Độn'];

const GEN2_ANGEL_IDS = [
  'canh_kim_than_su_angel',
  'thanh_moc_sinh_menh_angel',
  'hai_trieu_thien_su_angel',
  'thien_hoa_chuc_phuc_angel',
  'hon_don_so_nguyen_angel',
];
const GEN2_ELF_IDS = [
  'canh_kim_tinh_linh_elf',
  'co_moc_u_lam_elf',
  'tan_hoa_tro_tan_elf',
  'hoang_tho_thach_vuong_elf',
  'thien_quang_doa_lac_elf',
];
const GEN2_KEMO_IDS = [
  'quang_minh_linh_loc_co',
  'vinh_da_huyen_mieu_co',
  'hu_khong_ngan_diep_co',
  'hon_don_thai_co_long_co',
  'cuu_thien_loi_ung_co',
];
const ALL_GEN2_IDS = [...GEN2_ANGEL_IDS, ...GEN2_ELF_IDS, ...GEN2_KEMO_IDS];

function cleanBatch2Name(nameVi) {
  return String(nameVi || '')
    .replace(/^Huy Hiệu Medallion Hồn Nguyên\s*•\s*/i, '')
    .replace(/\s*—\s*(Bản Gốc|Chân Thần|Hồn Nguyên Splash|Hồn Nguyên|Dạng\s+[123]:\s*[^—]+)$/i, '')
    .replace(/\s*\(Chân Thần\)$/i, '')
    .trim();
}

test('1. 15 Gen-2 Humanoid Pets (5 Angel + 5 Elf + 5 Thú Nhân), 10/10 element completion, complete ladders, 45 Relics, Frames, /quanli & Batch 2 parity', () => {
  assert.ok(Array.isArray(cat.V30_GEN2_PETS), 'V30_GEN2_PETS must be exported from catalog.js');
  assert.equal(cat.V30_GEN2_PETS.length, 15, 'Expected exactly 15 Gen-2 pets');
  assert.deepEqual(cat.V30_GEN2_PETS.map((p) => p.pet_type), ALL_GEN2_IDS);

  // Element completion: Angels 10/10, Elves 10/10, Gen-2 Kemo fills 5 target superior elements
  const allAngels = cat.PET_CATALOG.filter((p) => p.is_angel);
  const allElves = cat.PET_CATALOG.filter((p) => p.is_elf);
  assert.equal(allAngels.length, 10, 'Total Angels must be 10 (5 Gen-1 + 5 Gen-2)');
  assert.equal(new Set(allAngels.map((p) => p.element)).size, 10, 'Angels must cover all 10/10 elements');
  for (const el of TEN_ELEMENTS) {
    assert.ok(allAngels.some((p) => p.element === el), `Missing Angel element: ${el}`);
    assert.ok(allElves.some((p) => p.element === el), `Missing Elf element: ${el}`);
  }
  const gen2KemoElements = new Set(GEN2_KEMO_IDS.map((id) => cat.PET_BY_TYPE[id]?.element));
  assert.deepEqual(
    [...gen2KemoElements].sort(),
    ['Hư Không', 'Hỗn Độn', 'Lôi', 'Quang', 'Ám'].sort(),
    'Gen-2 Thú Nhân must cover Quang, Ám, Hư Không, Hỗn Độn, Lôi',
  );

  // Catalog totals
  assert.equal(cat.PET_CATALOG.length, 294, 'PET_CATALOG must be 294 (274 + 15 Gen-2 + 5 Vampire)');
  assert.equal(cat.EQUIPMENT_CATALOG.length, 601, 'EQUIPMENT_CATALOG must be 601 (556 + 45)');
  assert.equal(cat.V26_SIGNATURE_RELICS.length, 207, 'V26_SIGNATURE_RELICS must be 207 (162 + 45)');
  assert.equal(cat.V26_PUBLIC_SIGNATURE_RELICS.length, 204, 'V26_PUBLIC_SIGNATURE_RELICS must be 204');
  assert.equal(cat.V26_SIGNATURE_OWNER_PET_IDS.size, 69, 'V26_SIGNATURE_OWNER_PET_IDS must be 69');
  assert.equal(cat.V26_PUBLIC_SIGNATURE_OWNER_PET_IDS.size, 68, 'V26_PUBLIC_SIGNATURE_OWNER_PET_IDS must be 68');
  assert.equal(Object.keys(cat.ALL_V20_HON_NGUYEN_BY_PET).length, 74, 'ALL_V20_HON_NGUYEN_BY_PET must be 74 (69 + 5 Vampire)');
  assert.equal(Object.keys(GENESIS_SKILL_REGISTRY).length, 74, 'GENESIS_SKILL_REGISTRY must be 74 (69 + 5 Vampire)');
  assert.equal(cat.V30_GEN2_GENESIS_SKILLS.length, 15, 'V30_GEN2_GENESIS_SKILLS must contain 15 entries');
  assert.equal(cat.V30_GEN2_SIGNATURE_RELICS.length, 45, 'V30_GEN2_SIGNATURE_RELICS must contain 45 relics');
  assert.equal(cat.V30_GEN2_ANGEL_SIGNATURE_RELICS.length, 15, 'V30_GEN2_ANGEL_SIGNATURE_RELICS must contain 15 Angel relics');

  const frameMetrics = JSON.parse(fs.readFileSync(METRICS_JSON_PATH, 'utf8'));
  const seenGenesisNames = new Set();
  const seenGenesisDescs = new Set();
  const seenUltNames = new Set();

  for (const id of ALL_GEN2_IDS) {
    const pet = cat.PET_BY_TYPE[id];
    const evo = cat.ALL_PET_EVOLUTIONS[id];
    const hn = cat.ALL_V20_HON_NGUYEN_BY_PET[id];
    const gen = GENESIS_SKILL_REGISTRY[id];
    const sigBySlot = cat.V26_SIGNATURE_BY_PET[id];

    assert.ok(pet, `Missing pet in PET_BY_TYPE: ${id}`);
    assert.equal(pet.is_unique, true);
    assert.equal(cat.MYTHIC_UNIQUE_PET_TYPES.has(id), true, `${id} missing from MYTHIC_UNIQUE_PET_TYPES`);
    assert.equal(pet.gender, 'female');
    assert.ok(evo && evo.ultimate && evo.stat_mult, `Missing Chân Thần evolution for ${id}`);
    assert.ok(hn && hn.hon_nguyen_name && hn.stat_mult, `Missing Hồn Nguyên evolution for ${id}`);
    assert.ok(gen && gen.name && gen.desc, `Missing Genesis skill for ${id}`);
    assert.ok(sigBySlot && sigBySlot.weapon && sigBySlot.gem && sigBySlot.soul, `Missing 3 signature relics for ${id}`);

    assert.ok(!seenGenesisNames.has(gen.name), `Duplicate Genesis name: ${gen.name}`);
    seenGenesisNames.add(gen.name);
    assert.ok(!seenGenesisDescs.has(gen.desc), `Duplicate Genesis desc on ${id}`);
    seenGenesisDescs.add(gen.desc);
    assert.ok(!seenUltNames.has(evo.ultimate.name), `Duplicate Ultimate name: ${evo.ultimate.name}`);
    seenUltNames.add(evo.ultimate.name);

    // Species flags
    if (GEN2_ANGEL_IDS.includes(id)) {
      assert.equal(pet.is_angel, true);
      assert.equal(pet.is_elf, false);
      assert.equal(pet.is_kemonomimi, false);
      assert.equal(pet.species_tag, 'angel');
      for (const slot of ['weapon', 'gem', 'soul']) {
        assert.equal(sigBySlot[slot].is_angel_universal_relic, true, `Angel relic ${sigBySlot[slot].item_id} must set is_angel_universal_relic: true`);
      }
    } else if (GEN2_ELF_IDS.includes(id)) {
      assert.equal(pet.is_elf, true);
      assert.equal(pet.is_angel, false);
      assert.equal(pet.is_kemonomimi, false);
      assert.equal(pet.species_tag, 'elf');
    } else {
      assert.equal(pet.is_kemonomimi, true);
      assert.equal(pet.is_angel, false);
      assert.equal(pet.is_elf, false);
      assert.equal(pet.species_tag, 'kemo');
    }

    // Bond & Hồn Nguyên Avatar Frames + Metrics
    assert.ok(bondCat.PET_BOND_FRAME_PET_TYPES.includes(id), `${id} missing from PET_BOND_FRAME_PET_TYPES`);
    assert.ok(bondCat.V18_BOND_FRAME_BY_PET[id], `${id} missing from V18_BOND_FRAME_BY_PET`);
    assert.ok(cat.AVATAR_FRAME_BY_ID[`frame_bond_${id}`], `Missing frame_bond_${id}`);
    assert.ok(cat.AVATAR_FRAME_BY_ID[`frame_hon_nguyen_${id}`], `Missing frame_hon_nguyen_${id}`);
    assert.ok(frameMetrics[`frame_bond_${id}`], `Missing metrics for frame_bond_${id}`);
    assert.ok(frameMetrics[`frame_hon_nguyen_${id}`], `Missing metrics for frame_hon_nguyen_${id}`);

    // /quanli species & taste parity
    const spTag = shopCat.resolvePetSpeciesTag(pet);
    assert.ok(shopCat.SPECIES_TAGS_11.includes(spTag), `Invalid /quanli species tag ${spTag} on ${id}`);
    assert.ok(shopCat.KEMO_TASTE_OVERRIDES[id], `Missing bespoke /quanli taste profile for ${id}`);
    const taste = shopCat.PET_TASTE_BY_TYPE[id];
    assert.ok(taste && taste.favorite_shops.length >= 3 && taste.hated_shops.length >= 1, `Incomplete PET_TASTE_BY_TYPE for ${id}`);
    assert.ok(shopCat.GUESTBOOK_ENTRIES.some((g) => g.pet_type === id), `Missing ${id} in GUESTBOOK_ENTRIES`);
    const budget = shopCat.computePetDailyBudget({ pet_type: id, is_evolved: true, is_hon_nguyen: true, base_power: 5_000_000 });
    assert.ok(budget.is_kemonomimi === true && budget.target > 20000, `Unexpected /quanli budget for ${id}`);

    // Emoji helper resolution (live fallback tags until Task 12 uploads)
    for (const ek of [id, `${id}_evo`, `${id}_hn`]) {
      const resolved = eh.em(ek);
      assert.match(resolved, DISCORD_EMOJI_TAG_RE, `em('${ek}') failed to resolve to live Discord tag, got '${resolved}'`);
    }
    for (const slot of ['weapon', 'gem', 'soul']) {
      const rid = sigBySlot[slot].item_id;
      for (const st of [1, 2, 3]) {
        const tag = eh.equipEmoji(rid, '', false, st);
        assert.match(tag, DISCORD_EMOJI_TAG_RE, `equipEmoji('${rid}', stage=${st}) failed to resolve`);
      }
    }

    // Zero Unicode pictographs & clean HAX text
    const petBlob = `${pet.pet_name} ${pet.hax_skill} ${pet.hax_description} ${evo.evolved_name} ${evo.ultimate.name} ${evo.ultimate.desc} ${hn.hon_nguyen_name} ${gen.name} ${gen.desc}`;
    assert.equal(EMOJI_PICTOGRAPH_RE.test(petBlob), false, `Unicode pictograph found on pet ${id}`);
    assert.equal(BAD_HAX_TEXT_RE.test(pet.hax_description), false, `Forbidden HAX wording on pet ${id}`);

    for (const slot of ['weapon', 'gem', 'soul']) {
      const rel = sigBySlot[slot];
      const relBlob = `${rel.item_name} ${rel.hax_skill} ${rel.hax_description} ${rel.signature_ult_s2.name} ${rel.signature_ult_s3.name} ${rel.signature_genesis.name} ${rel.signature_genesis.desc}`;
      assert.equal(EMOJI_PICTOGRAPH_RE.test(relBlob), false, `Unicode pictograph found on relic ${rel.item_id}`);
      assert.equal(BAD_HAX_TEXT_RE.test(rel.hax_description), false, `Forbidden HAX wording on relic ${rel.item_id}`);
    }

    // HAX wiring
    assert.ok(V30_GEN2_PET_HAX[id] && V13_PET_HAX[id], `Missing V13_PET_HAX wiring for ${id}`);
    for (const slot of ['weapon', 'gem', 'soul']) {
      const rid = sigBySlot[slot].item_id;
      assert.ok(V30_GEN2_SIGNATURE_EQUIP_HAX[rid] && V13_EQUIP_HAX[rid], `Missing V13_EQUIP_HAX wiring for ${rid}`);
    }

    // /quaytran wishlist eligibility
    assert.equal(assertValidPublicWishlistPet(id).ok, true, `${id} must be valid in /quaytran wishlist`);
  }

  const sigSummary = getSignatureRelicCatalogSummary();
  assert.equal(sigSummary.total, 222);
  assert.equal(sigSummary.public_total, 219);
  assert.equal(sigSummary.fuyumi_exclusive_total, 3);

  // Portable cross-check against Batch 2 Codex JSON when available
  if (fs.existsSync(BATCH2_JSON_PATH)) {
    const batch2 = JSON.parse(fs.readFileSync(BATCH2_JSON_PATH, 'utf8'));
    assert.equal(batch2.items.length, 225, 'Batch 2 manifest must contain 225 items');
    for (const row of batch2.items) {
      if (row.sub_category === 'pet_base') {
        const p = cat.PET_BY_TYPE[row.id];
        assert.ok(p, `Batch 2 base pet missing: ${row.id}`);
        assert.equal(p.element, row.element, `Element mismatch on ${row.id}`);
        assert.equal(p.pet_name, cleanBatch2Name(row.name_vi), `Name mismatch on ${row.id}`);
        assert.equal(`assets/${p.image_file}`, row.target_rel_path, `Path mismatch on ${row.id}`);
      } else if (row.sub_category === 'pet_evo') {
        const baseId = row.owner_pet_id;
        const evo = cat.ALL_PET_EVOLUTIONS[baseId];
        assert.ok(evo, `Batch 2 evo pet missing: ${baseId}`);
        assert.equal(`assets/${evo.evo_image_file}`, row.target_rel_path, `Evo path mismatch on ${row.id}`);
        assert.equal(evo.evolved_name, row.name_vi, `Evo name mismatch on ${row.id}`);
      } else if (row.sub_category === 'pet_hon_nguyen') {
        const baseId = row.owner_pet_id;
        const hn = cat.ALL_V20_HON_NGUYEN_BY_PET[baseId];
        assert.ok(hn, `Batch 2 HN splash missing: ${baseId}`);
        assert.equal(`assets/${hn.hn_splash_file}`, row.target_rel_path, `HN splash path mismatch on ${row.id}`);
        assert.equal(hn.hon_nguyen_name, cleanBatch2Name(row.name_vi), `HN name mismatch on ${row.id}`);
      } else if (row.sub_category === 'hon_nguyen_portrait_crest') {
        const baseId = row.owner_pet_id;
        const hn = cat.ALL_V20_HON_NGUYEN_BY_PET[baseId];
        assert.ok(hn, `Batch 2 HN medallion missing: ${baseId}`);
        assert.equal(`assets/${hn.hn_image_fallback}`, row.target_rel_path, `HN medallion path mismatch on ${row.id}`);
      } else if (row.sub_category === 'bond_avatar_frame' || row.sub_category === 'hon_nguyen_avatar_frame') {
        const fr = cat.AVATAR_FRAME_BY_ID[row.id];
        assert.ok(fr, `Batch 2 frame missing: ${row.id}`);
        assert.equal(`assets/${fr.image_path}`, row.target_rel_path, `Frame path mismatch on ${row.id}`);
      } else if (row.sub_category === 'sig_weapon' || row.sub_category === 'sig_gem' || row.sub_category === 'sig_soul') {
        const m = row.id.match(/^(sig_(?:weapon|gem|soul)_.+)_s([123])$/);
        assert.ok(m, `Unexpected Batch 2 relic stage id: ${row.id}`);
        const baseRelicId = m[1];
        const stageNum = Number(m[2]);
        const rel = cat.EQUIPMENT_BY_ID[baseRelicId];
        assert.ok(rel && rel.is_signature, `Batch 2 signature relic missing: ${baseRelicId}`);
        assert.equal(rel.signature_pet_type, row.owner_pet_id, `Owner mismatch on ${baseRelicId}`);
        assert.equal(rel.element, row.element, `Element mismatch on ${baseRelicId}`);
        assert.equal(rel.item_name, cleanBatch2Name(row.name_vi), `Relic name mismatch on ${baseRelicId}`);
        assert.equal(cat.getSignatureRelicAssetPath(baseRelicId, stageNum), row.target_rel_path, `Stage ${stageNum} path mismatch on ${baseRelicId}`);
      }
      if (row.emoji_key) {
        assert.match(eh.em(row.emoji_key), DISCORD_EMOJI_TAG_RE, `Missing emoji fallback for Batch 2 emoji_key: ${row.emoji_key}`);
      }
    }
  }
});

test('2. SuMi-ECP v3.0 Deterministic Calibration: 15 Gen-2 strictly exceed Gen-1 baselines, Apex #1 hon_don_so_nguyen_angel >> #2..#5 & Angel mean strictly leads Vampire/Elf/Kemo & Law 2 Fuyumi dominates', async () => {
  assert.equal(ECP_VERSION, '3.0');

  const angelBase = await computeFactionBaselineECP('angel');
  const elfBase = await computeFactionBaselineECP('elf');
  const kemoBase = await computeFactionBaselineECP('kemo');

  assert.equal(angelBase.petTypes.length, 5, 'Gen-1 Angel baseline must use 5 Ver 2.7 Angels');
  assert.equal(elfBase.petTypes.length, 3, 'Gen-1 Elf baseline must use 3 Ver 2.7 Elves');
  assert.equal(kemoBase.petTypes.length, 5, 'Gen-1 Thú Nhân baseline must use 5 Ver 2.7 Thú Nhân');

  for (const base of [angelBase, elfBase, kemoBase]) {
    assert.ok(base.meanTotalEcp > 0 && Number.isFinite(base.meanTotalEcp));
    assert.ok(base.meanStatEcp > 0 && Number.isFinite(base.meanStatEcp));
    assert.ok(base.meanHaxMult > 1 && Number.isFinite(base.meanHaxMult));
    for (const gp of base.pets) {
      assert.ok(gp.statBreakdown.compiledAtk >= 25000, `Gen-1 ${gp.petType} compiled ATK ${gp.statBreakdown.compiledAtk} must reflect real Lv.100 10* scaling (>= 25,000)`);
      assert.ok(gp.statBreakdown.compiledMaxHp >= 500000, `Gen-1 ${gp.petType} compiled MaxHP ${gp.statBreakdown.compiledMaxHp} must reflect real Lv.100 10* scaling (>= 500,000)`);
      assert.ok(gp.haxBreakdown.spdFactor < 1.55, `Gen-1 ${gp.petType} spdFactor ${gp.haxBreakdown.spdFactor} must not saturate at 1.55`);
    }
  }

  // Deterministic repeatability check (NOT Monte Carlo win-rate simulation)
  const det1 = await computePetECP('canh_kim_than_su_angel', { stage: 'hon_nguyen', includeSignatureSet: true });
  const det2 = await computePetECP('canh_kim_than_su_angel', { stage: 'hon_nguyen', includeSignatureSet: true });
  assert.deepEqual(det1, det2, 'computePetECP must be 100% deterministic across repeated calls');

  const fuyumiEcp = await computePetECP('cuu_vi_hong_ho', { stage: 'hon_nguyen', includeSignatureSet: true });
  assert.equal(fuyumiEcp.statBreakdown.tierRank, 6);

  const checks = [
    { ids: GEN2_ANGEL_IDS, baseline: angelBase, faction: 'angel' },
    { ids: GEN2_ELF_IDS, baseline: elfBase, faction: 'elf' },
    { ids: GEN2_KEMO_IDS, baseline: kemoBase, faction: 'kemo' },
  ];

  const ecpById = {};
  for (const { ids, baseline, faction } of checks) {
    for (const id of ids) {
      const res = await computePetECP(id, { stage: 'hon_nguyen', includeSignatureSet: true });
      ecpById[id] = res;
      assert.equal(res.petType, id);
      assert.equal(res.faction, faction);
      assert.ok(res.statBreakdown && res.haxBreakdown, `Missing breakdowns on ${id}`);
      assert.ok(Number.isFinite(res.totalEcp) && res.totalEcp > 0);
      assert.ok(
        res.statBreakdown.compiledAtk >= 25000,
        `${id} compiled ATK (${res.statBreakdown.compiledAtk}) must reflect real Lv.100 10* scaling (>= 25,000, not Lv.1 ~7,000)`,
      );
      assert.ok(
        res.statBreakdown.compiledMaxHp >= 500000,
        `${id} compiled MaxHP (${res.statBreakdown.compiledMaxHp}) must reflect real Lv.100 10* scaling (>= 500,000)`,
      );
      assert.ok(
        res.haxBreakdown.spdFactor < 1.55,
        `${id} spdFactor (${res.haxBreakdown.spdFactor}) must not saturate at 1.55`,
      );

      const totalDeltaPct = ((res.totalEcp / baseline.meanTotalEcp) - 1) * 100;
      const statRatio = res.statEcp / baseline.meanStatEcp;
      const haxRatio = res.haxMult / baseline.meanHaxMult;

      assert.ok(
        totalDeltaPct >= 4.60,
        `${id} (${faction}) ECP delta ${totalDeltaPct.toFixed(2)}% must be >= +4.60% above Gen-1 ${faction} mean (total=${res.totalEcp}, base=${baseline.meanTotalEcp}, statRatio=${statRatio.toFixed(4)}, haxRatio=${haxRatio.toFixed(4)})`,
      );
      assert.ok(
        res.statEcp > baseline.meanStatEcp,
        `${id} statEcp (${res.statEcp}) must strictly exceed Gen-1 ${faction} mean (${baseline.meanStatEcp})`,
      );
      assert.ok(
        res.haxMult > baseline.meanHaxMult,
        `${id} haxMult (${res.haxMult}) must strictly exceed Gen-1 ${faction} mean (${baseline.meanHaxMult})`,
      );
      assert.ok(
        fuyumiEcp.totalEcp > res.totalEcp * 10,
        `Law 2 violation: Fuyumi ECP (${fuyumiEcp.totalEcp}) must overwhelmingly outrank ${id} (${res.totalEcp})`,
      );

      // Also verify Chan Than / no-signature evaluation remains finite & clean
      const ctRes = await computePetECP(id, { stage: 'chan_than', includeSignatureSet: false });
      assert.ok(ctRes.totalEcp > 0 && ctRes.totalEcp < res.totalEcp, `${id} Chan Than without set must be < Hon Nguyen with full set`);
    }
  }

  // Apex ECP Hierarchy: hon_don_so_nguyen_angel (#1) >> #2..#5 (all 4 factions represented by new Ver 3.0 pets), Angel mean ECP strictly highest
  const honDonEcp = ecpById.hon_don_so_nguyen_angel.totalEcp;
  const otherAngelEcps = GEN2_ANGEL_IDS.filter((id) => id !== 'hon_don_so_nguyen_angel').map((id) => ecpById[id].totalEcp);
  const maxOtherAngelEcp = Math.max(...otherAngelEcps);
  const angelMeanEcp = GEN2_ANGEL_IDS.reduce((s, id) => s + ecpById[id].totalEcp, 0) / GEN2_ANGEL_IDS.length;
  const elfMeanEcp = GEN2_ELF_IDS.reduce((s, id) => s + ecpById[id].totalEcp, 0) / GEN2_ELF_IDS.length;
  const kemoMeanEcp = GEN2_KEMO_IDS.reduce((s, id) => s + ecpById[id].totalEcp, 0) / GEN2_KEMO_IDS.length;
  assert.ok(
    honDonEcp >= maxOtherAngelEcp * 1.10,
    `Apex #1 hon_don_so_nguyen_angel ECP (${honDonEcp}) must exceed #2 Angel (${maxOtherAngelEcp}) by >= 10%`,
  );
  assert.ok(
    angelMeanEcp >= Math.max(elfMeanEcp, kemoMeanEcp) * 1.12,
    `Gen-2 Angel mean ECP (${angelMeanEcp.toFixed(0)}) must exceed Gen-2 Elf (${elfMeanEcp.toFixed(0)}) & Kemo (${kemoMeanEcp.toFixed(0)}) means by >= 12%`,
  );

  // Vampire ECP evaluation via 3/3 Huyết Vực Cứu Cực works deterministically & Angel mean strictly leads Vampire mean
  const vampIds = [
    'huyet_to_nu_so_vampire',
    'huyet_nguyet_ba_tuoc_vampire',
    'ngan_huyet_thanh_vuong_vampire',
    'xich_hong_cong_chua_vampire',
    'u_huyet_co_nuong_vampire',
  ];
  let vampEcpSum = 0;
  for (const vId of vampIds) {
    const vr = await computePetECP(vId, { stage: 'hon_nguyen', includeSignatureSet: true });
    vampEcpSum += vr.totalEcp;
    assert.equal(vr.includeSignatureSet, true, `Vampire ${vId} must equip 3/3 Huyết Vực Cứu Cực in computePetECP`);
    assert.ok(vr.totalEcp >= 105000 && vr.totalEcp < honDonEcp, `Vampire ${vId} ECP (${vr.totalEcp}) must sit cleanly below Apex #1 (${honDonEcp})`);
    assert.ok(fuyumiEcp.totalEcp > vr.totalEcp * 10, `Law 2 violation: Fuyumi ECP must overwhelmingly outrank Vampire ${vId}`);
  }
  const vampMeanEcp = vampEcpSum / vampIds.length;
  assert.ok(
    angelMeanEcp >= vampMeanEcp * 1.12,
    `Gen-2 Angel mean ECP (${angelMeanEcp.toFixed(0)}) must exceed Vampire mean ECP (${vampMeanEcp.toFixed(0)}) by >= 12%`,
  );
});

test('3. Angel Gen-2 Universal Off-Owner Relics (1.14x & 2/3 Universal Set), Tier-Cap Compliance & Live 1v1/3v3 Combat + Law 2 Fuyumi Dominance', async () => {
  // Angel Gen-2 universal off-owner 1.14x stats + 2/3 set bonus
  const g2AngelWep = cat.V26_SIGNATURE_BY_PET.canh_kim_than_su_angel.weapon;
  const g2AngelGem = cat.V26_SIGNATURE_BY_PET.thanh_moc_sinh_menh_angel.gem;
  assert.equal(g2AngelWep.is_angel_universal_relic, true);
  assert.equal(g2AngelGem.is_angel_universal_relic, true);

  const offR3 = cat.getSignatureRelicStageStats(g2AngelWep, 3, true, 3);
  assert.equal(offR3.angelUniversalOffOwner, true);
  assert.equal(offR3.effectiveStage, 1);
  assert.equal(offR3.bonus_atk, Math.round(g2AngelWep.bonus_atk * 1.14 * 1.12));

  const set2 = evaluateSignatureSetBonus({
    pet: { pet_type: 'bach_ho', rarity_key: 'mythic', is_evolved: true },
    equipment: {
      weapon: { ...g2AngelWep, signature_stage: 3 },
      gem: { ...g2AngelGem, signature_stage: 3 },
    },
  });
  assert.equal(set2.angelUniversalSetActive, true);
  assert.equal(set2.spdBonusPct, 8);
  assert.equal(set2.statBonusPct, 6);

  // Live 1v1 (full + fast) across all 15 Gen-2 pets with full Stage-3 R5 signature sets
  for (const id of ALL_GEN2_IDS) {
    const sig = cat.V26_SIGNATURE_BY_PET[id];
    const unitSpec = {
      user_id: `g2_${id}`,
      level: 100,
      pet: { pet_type: id, level: 100, star: 10, enchant_grade: 'S', is_evolved: true, is_hon_nguyen: true },
      equipment: {
        weapon: { ...sig.weapon, enchant_grade: 'S', signature_stage: 3, signature_refine: 5 },
        gem: { ...sig.gem, enchant_grade: 'S', signature_stage: 3, signature_refine: 5 },
        soul: { ...sig.soul, enchant_grade: 'S', signature_stage: 3, signature_refine: 5 },
      },
    };
    const compiled = await compileCombatant(unitSpec, 'attacker', { ignoreDiscontent: true, skipExplorerCheck: true });
    assert.equal(getTierRank(compiled), 5, `${id} Hồn Nguyên must be Tier Rank 5`);
    assert.equal(getActiveSignatureRelicUltimates(compiled).length, 3, `${id} must unlock 3 Stage-3 Relic Ultimates`);
    assert.equal(getCombatantSignatureGenesisList(compiled).length, 3, `${id} must unlock 3 Stage-3 Relic Genesis Laws`);
    assert.ok(getCombatantV13HaxList(compiled).length >= 4, `${id} must have Pet + 3 Relic HAX active`);

    const peerDef = {
      user_id: `peer_${id}`,
      level: 100,
      pet: { pet_type: 'thanh_linh_angel', level: 100, star: 10, enchant_grade: 'S', is_evolved: true, is_hon_nguyen: true },
    };
    const sim = await simulateBattle(unitSpec, peerDef, { maxTurns: 10, seed: 308 });
    assert.ok(sim.winner && Number.isFinite(sim.finalHp.attacker) && Number.isFinite(sim.finalHp.defender), `1v1 crash/NaN on ${id}`);
    const fast = simulateBattleFast(
      await compileCombatant(unitSpec, 'attacker', { ignoreDiscontent: true, skipExplorerCheck: true }),
      await compileCombatant(peerDef, 'defender', { ignoreDiscontent: true, skipExplorerCheck: true }),
      { maxTurns: 10, rng: () => 0.45 },
    );
    assert.equal(typeof fast.attackerWon, 'boolean');
  }

  // Live 3v3 Team Battle with Gen-2 Angel + Elf + Thú Nhân vs Gen-1 trio
  const teamA = await Promise.all([
    compileCombatant({ user_id: 'g2_t1', level: 100, pet: { pet_type: 'canh_kim_than_su_angel', level: 100, star: 10, is_evolved: true, is_hon_nguyen: true } }, 'attacker', { ignoreDiscontent: true, skipExplorerCheck: true }),
    compileCombatant({ user_id: 'g2_t2', level: 100, pet: { pet_type: 'canh_kim_tinh_linh_elf', level: 100, star: 10, is_evolved: true, is_hon_nguyen: true } }, 'attacker', { ignoreDiscontent: true, skipExplorerCheck: true }),
    compileCombatant({ user_id: 'g2_t3', level: 100, pet: { pet_type: 'hon_don_thai_co_long_co', level: 100, star: 10, is_evolved: true, is_hon_nguyen: true } }, 'attacker', { ignoreDiscontent: true, skipExplorerCheck: true }),
  ]);
  const teamB = await Promise.all([
    compileCombatant({ user_id: 'g1_t1', level: 100, pet: { pet_type: 'loi_phat_angel', level: 100, star: 10, is_evolved: true, is_hon_nguyen: true } }, 'defender', { ignoreDiscontent: true, skipExplorerCheck: true }),
    compileCombatant({ user_id: 'g1_t2', level: 100, pet: { pet_type: 'tinh_hai_elf', level: 100, star: 10, is_evolved: true, is_hon_nguyen: true } }, 'defender', { ignoreDiscontent: true, skipExplorerCheck: true }),
    compileCombatant({ user_id: 'g1_t3', level: 100, pet: { pet_type: 'xich_long_nu_vuong', level: 100, star: 10, is_evolved: true, is_hon_nguyen: true } }, 'defender', { ignoreDiscontent: true, skipExplorerCheck: true }),
  ]);
  const res3v3 = simulateTeamBattle(teamA, teamB, { maxTurns: 12, rng: () => 0.42 });
  assert.ok((res3v3.winnerSide === 'A' || res3v3.winnerSide === 'B') && res3v3.turnCount >= 1);

  // Law 2: Rank 6 Fuyumi beats Gen-2 Hon Nguyen cleanly
  const fuyumiUnit = {
    user_id: '757091869183311872',
    level: 100,
    pet: { pet_type: 'cuu_vi_hong_ho', level: 100, star: 10, enchant_grade: 'S', is_evolved: true, is_hon_nguyen: true },
  };
  const gen2Top = {
    user_id: 'g2_challenger',
    level: 100,
    pet: { pet_type: 'hon_don_so_nguyen_angel', level: 100, star: 10, enchant_grade: 'S', is_evolved: true, is_hon_nguyen: true },
  };
  const fuyumiDuel = await simulateBattle(fuyumiUnit, gen2Top, { maxTurns: 20, seed: 777 });
  assert.equal(fuyumiDuel.winner.id, fuyumiUnit.user_id, 'Law 2: Fuyumi Rank 6 must defeat Gen-2 Hon Nguyen');

  // Zero raw Unicode pictographs in new source files
  for (const rel of [
    'src/services/battleEngine/ecpEvaluator.js',
    'src/data/v30Gen2PetsCatalog.js',
  ]) {
    const content = fs.readFileSync(path.join(WORKTREE_ROOT, rel), 'utf8');
    assert.equal(EMOJI_PICTOGRAPH_RE.test(content), false, `Unicode pictograph found in ${rel}`);
  }
});

test('4. Behavioral Regressions: Damaging Gen-2 Ultimates (incl. hoang_tho_thach_vuong_elf defScalePct), Mieu live ultDodgeBuff, Elf/Diep dodgeIgnorePct & Relic Ult desc formatters', async () => {
  // 4a. Every damaging Gen-2 Chân Thần Ultimate deals real damage > 0 when triggered live
  for (const id of ALL_GEN2_IDS) {
    const evo = cat.ALL_PET_EVOLUTIONS[id];
    const ef = evo?.ultimate?.effect || {};
    const isDamaging = Boolean(ef.atkDmgPct > 0 || ef.defScalePct > 0 || ef.trueMaxHpDmgPct > 0 || ef.drainEnemyCurrHpPct > 0);
    if (!isDamaging) continue;

    const actor = await compileCombatant(
      { user_id: `ult_a_${id}`, level: 100, pet: { pet_type: id, level: 100, star: 10, atk: 12000, def: 12000, spd: 12000, is_evolved: true, is_hon_nguyen: false, evo_stats_applied: true } },
      'attacker',
      { ignoreDiscontent: true, skipExplorerCheck: true },
    );
    const target = await compileCombatant(
      { user_id: `ult_d_${id}`, level: 100, pet: { pet_type: 'hoa_thach_nham_nham', level: 100, star: 5, atk: 5000, def: 4000, spd: 4000 } },
      'defender',
      { ignoreDiscontent: true, skipExplorerCheck: true },
    );
    actor.state = createInitialCombatState();
    target.state = createInitialCombatState();
    actor.state.ultimate = createUltimateState(evo.ultimate, true);
    // Prime every trigger counter so isUltimateReadyToFire === true
    Object.assign(actor.state.ultimate, {
      cooldown: 0,
      crits: 10,
      dodges: 10,
      hitsTaken: 10,
      hitsLanded: 10,
      hitsOnBuffed: 10,
      burnTicksApplied: 10,
      poisonTicksApplied: 10,
      healsPctAccum: 2.0,
      healEvents: 10,
      cleanses: 10,
      turnsLived: 10,
      shieldTurns: 10,
      shieldEvents: 10,
      firstStrikes: 10,
      stunsApplied: 10,
      debuffsApplied: 10,
      dmgDealt: actor.maxHp * 3,
      dmgTaken: actor.maxHp * 3,
    });
    const res = tryTriggerUltimate(actor, target, { rng: () => 0.99, turnNumber: 2 });
    assert.equal(res.triggered, true, `${id} Ultimate failed to trigger`);
    assert.ok(res.damage > 0, `${id} damaging Ultimate dealt ${res.damage} damage (expected > 0)`);
  }

  // 4a-bis. Defensive guard: standalone defScalePct without atkDmgPct in ultimateEngine.js also deals damage > 0
  const defOnlyActor = await compileCombatant(
    { user_id: 'ult_def_only_a', level: 100, pet: { pet_type: 'hoang_tho_thach_vuong_elf', level: 100, star: 10, atk: 10000, def: 14000, spd: 9000, is_evolved: true, evo_stats_applied: true } },
    'attacker',
    { ignoreDiscontent: true, skipExplorerCheck: true },
  );
  const defOnlyTarget = await compileCombatant(
    { user_id: 'ult_def_only_d', level: 100, pet: { pet_type: 'hoa_thach_nham_nham', level: 100, star: 5, atk: 5000, def: 4000, spd: 4000 } },
    'defender',
    { ignoreDiscontent: true, skipExplorerCheck: true },
  );
  defOnlyActor.state = createInitialCombatState();
  defOnlyTarget.state = createInitialCombatState();
  defOnlyActor.state.ultimate = createUltimateState({
    id: 'ult_test_def_only',
    name: 'Test Standalone DEF Strike',
    trigger: { kind: 'turnsOrDodges', turns: 1, dodges: 1 },
    cooldownTurns: 3,
    effect: { defScalePct: 1.10 },
  }, true);
  defOnlyActor.state.ultimate.turnsLived = 5;
  const defOnlyRes = tryTriggerUltimate(defOnlyActor, defOnlyTarget, { rng: () => 0.99, turnNumber: 2 });
  assert.equal(defOnlyRes.triggered, true);
  assert.ok(defOnlyRes.damage > 0, `Standalone defScalePct Ultimate must deal > 0 damage, got ${defOnlyRes.damage}`);

  // 4b. #66 vinh_da_huyen_mieu_co Genesis onBattleStart sets live ultDodgeBuffTurns / ultDodgeBuffPct and actually increases dodge
  const mieu = await compileCombatant(
    { user_id: 'gen_mieu', level: 100, pet: { pet_type: 'vinh_da_huyen_mieu_co', level: 100, star: 10, atk: 12000, def: 10000, spd: 12000, is_evolved: true, is_hon_nguyen: true, evo_stats_applied: true, hn_stats_applied: true } },
    'defender',
    { ignoreDiscontent: true, skipExplorerCheck: true },
  );
  const striker = await compileCombatant(
    { user_id: 'gen_striker', level: 100, pet: { pet_type: 'hoa_thach_nham_nham', level: 100, star: 5, atk: 8000, def: 6000, spd: 8000 } },
    'attacker',
    { ignoreDiscontent: true, skipExplorerCheck: true },
  );
  mieu.state = createInitialCombatState();
  striker.state = createInitialCombatState();
  initGenesisBattleState([striker], [mieu]);
  triggerGenesisBattleStart([striker], [mieu], () => 0.5);
  assert.ok(mieu.state.ultDodgeBuffTurns >= 2, `Expected ultDodgeBuffTurns >= 2 on vinh_da_huyen_mieu_co, got ${mieu.state.ultDodgeBuffTurns}`);
  assert.ok(mieu.state.ultDodgeBuffPct >= 0.16, `Expected ultDodgeBuffPct >= 0.16 on vinh_da_huyen_mieu_co, got ${mieu.state.ultDodgeBuffPct}`);
  assert.equal(mieu.state.dodgeBuffTurns, undefined, 'Must not write unused state.dodgeBuffTurns');
  // 20% pet dodge + 16% Genesis ultDodgeBuff = 36% dodge -> rng=0.30 MUST dodge with buff, and NOT dodge without buff
  const dodgedWithBuff = evaluateTargetDodgePhase(striker, mieu, () => 0.30);
  assert.equal(Boolean(dodgedWithBuff?.isDodged), true, 'Expected +16% Genesis dodge buff to trigger live dodge at rng=0.30');
  mieu.state.ultDodgeBuffTurns = 0;
  mieu.state.ultDodgeBuffPct = 0;
  const dodgedWithoutBuff = evaluateTargetDodgePhase(striker, mieu, () => 0.30);
  assert.equal(Boolean(dodgedWithoutBuff?.isDodged), false, 'Without Genesis ultDodgeBuff, base 20% dodge must not dodge at rng=0.30');

  // 4b-bis. #66 vinh_da_huyen_mieu_co onFatalCheck grants live guaranteedDodgeHits >= 1 (NEVER dead guaranteedDodgeNext) and dodges at rng=0.99
  mieu.currentHp = 0;
  const rebirthRes = triggerGenesisFatalCheck(mieu, striker, () => 0.5, 3);
  assert.equal(Boolean(rebirthRes?.survived), true, 'vinh_da_huyen_mieu_co onFatalCheck must trigger Cửu Mệnh rebirth');
  assert.ok(mieu.state.guaranteedDodgeHits >= 1, `Expected guaranteedDodgeHits >= 1 after rebirth, got ${mieu.state.guaranteedDodgeHits}`);
  assert.equal(mieu.state.guaranteedDodgeNext, undefined, 'Must NEVER write dead state.guaranteedDodgeNext');
  const guaranteedDodgeRes = evaluateTargetDodgePhase(striker, mieu, () => 0.99);
  assert.equal(Boolean(guaranteedDodgeRes?.isDodged), true, 'guaranteedDodgeHits must guarantee dodge even at rng=0.99');

  // 4c. #64 thien_quang_doa_lac_elf & #67 hu_khong_ngan_diep_co use dodgeIgnorePct (NOT forcedDodgeIgnore)
  for (const petId of ['thien_quang_doa_lac_elf', 'hu_khong_ngan_diep_co']) {
    const actor = await compileCombatant(
      { user_id: `di_a_${petId}`, level: 100, pet: { pet_type: petId, level: 100, star: 10, atk: 12000, def: 10000, spd: 12000, is_evolved: true, is_hon_nguyen: true, evo_stats_applied: true, hn_stats_applied: true } },
      'attacker',
      { ignoreDiscontent: true, skipExplorerCheck: true },
    );
    const lowTarget = await compileCombatant(
      { user_id: `di_d_${petId}`, level: 100, pet: { pet_type: 'hoa_thach_nham_nham', level: 100, star: 5, atk: 5000, def: 4000, spd: 4000 } },
      'defender',
      { ignoreDiscontent: true, skipExplorerCheck: true },
    );
    actor.state = createInitialCombatState();
    lowTarget.state = createInitialCombatState();
    initGenesisBattleState([actor], [lowTarget]);
    const hitCtx = triggerGenesisPreAttack(actor, lowTarget, { defPiercePct: 0, shieldPiercePct: 0, dodgeIgnorePct: 0, bonusTrueDmg: 0 }, () => 0.5, { turnNumber: 1 });
    assert.ok(!hitCtx.forcedDodgeIgnore, `${petId} must NOT set forcedDodgeIgnore=true`);
    assert.ok(hitCtx.dodgeIgnorePct >= 0.24 - 1e-6, `${petId} must set dodgeIgnorePct >= 0.24 against lower-rank target, got ${hitCtx.dodgeIgnorePct}`);
  }

  // 4d. Relic Ultimate desc formatters cover spdStealPct (sig_weapon_hon_don_angel) & dmgRedPct (sig_gem_hoang_tho_elf)
  const honDonWep = cat.EQUIPMENT_BY_ID.sig_weapon_hon_don_angel;
  const hoangThoGem = cat.EQUIPMENT_BY_ID.sig_gem_hoang_tho_elf;
  assert.ok(honDonWep && hoangThoGem);
  for (const st of [2, 3]) {
    const uW = cat.getSignatureRelicUltimateForStage(honDonWep, st, false);
    const uG = cat.getSignatureRelicUltimateForStage(hoangThoGem, st, false);
    assert.match(uW.desc, /Cướp\s+\d+(?:\.\d+)?%\s+SPD địch/i, `sig_weapon_hon_don_angel S${st} desc missing spdStealPct text: ${uW.desc}`);
    assert.match(uG.desc, /Giảm\s+\d+(?:\.\d+)?%\s+ST nhận vào/i, `sig_gem_hoang_tho_elf S${st} desc missing dmgRedPct text: ${uG.desc}`);
  }
});
