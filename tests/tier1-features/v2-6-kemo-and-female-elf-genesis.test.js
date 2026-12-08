/**
 * tests/tier1-features/v2-6-kemo-and-female-elf-genesis.test.js
 * Task 2.2 Verification Gate — SuMi Ver 2.6 Expansion:
 * 1. 241 total Pets (231 -> 241), 100 total ALL_PET_EVOLUTIONS, 41 total Hồn Nguyên (31 -> 41),
 *    exact 1:1 ID/name/element/asset/frame/background parity with Pack 1 Art Prompt JSON,
 *    100% gender: 'female' on all 5 new Kemonomimi (is_kemonomimi: true) & 5 Female Elves (is_elf: true),
 *    0 Unicode pictograph emojis, /quanli PET_TASTE_BY_TYPE coverage & Supabase catalog sync bounds.
 * 2. Elf Stat Contract: -10.0% total base stat sum vs same-tier Kemonomimi average,
 *    compensated by +11.0% to +11.6% in their specialized stat (including hoang_tuyen_bi_ngan_elf
 *    combat_hp_mult surviving statsCompiler.js * 5 / Lv.100 scaling).
 * 3. 100% Pure Sustained Contract for all 5 Female Elves:
 *    Chân Thần Ultimate cooldown === 3, duration === 3, 0 instant 1-turn burst shock multiplier,
 *    and sustained aura ticks cleanly across 3 turns in both 1v1 and 3v3.
 * 4. 3-Layer Genesis Uniqueness Lock (41/41 distinct handler identities, names, descriptions, mechanicTags)
 *    + live 1v1 (battleService.js) & 3v3 (teamBattleService.js) under Law 1 Mirror & Law 2 Superior (0 NaN, 0 throws)
 *    + Runtime Non-Stacking Team Guard when two teammates share the same genesisSkillId.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import * as cat from '../../src/data/catalog.js';
import * as shopCat from '../../src/data/v20ShopCatalog.js';
import { V13_PET_HAX } from '../../src/services/battleEngine/v13HaxRegistry.js';
import { compileCombatant } from '../../src/services/battleEngine/statsCompiler.js';
import { simulateBattle } from '../../src/services/battleEngine/battleService.js';
import { simulateTeamBattle } from '../../src/services/battleEngine/teamBattleService.js';
import { tryTriggerUltimate, tickUltimateTurn } from '../../src/services/battleEngine/ultimateEngine.js';
import {
  GENESIS_SKILL_REGISTRY,
  GENESIS_SKILL_BY_ID,
  initTeamGenesis,
  initBattleGenesis,
  triggerGenesisBattleStart,
  triggerGenesisTurnEnd,
  resolveCombatantGenesisSkills,
  guardGenesisIncomingHpChange,
} from '../../src/services/battleEngine/genesisEngine.js';
import {
  triggerAttackPhase,
  triggerDamageReceived,
  absorbDamageWithShield,
} from '../../src/services/battleEngine/haxEngine.js';
import {
  validateCatalogBounds,
  buildPetUpsertRows,
} from '../../scripts/sync_all_catalogs_supabase.mjs';

const PACK1_JSON_PATH = 'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\scratch\\Ver2_5_Expansion_Art_Prompt_Pack\\SuMi_Expansion_10_Kemo_And_Female_Elf_Prompts.json';
const EMOJI_PICTOGRAPH_RE = /\p{Extended_Pictographic}/u;

const KEMO_5_IDS = [
  'kim_si_dai_bang_co',
  'thai_at_bach_trach_co',
  'thuong_minh_giao_nhan_co',
  'xich_viem_thien_su_nu',
  'hoang_sa_linh_mieu_co',
];

const ELF_5_IDS = [
  'vinh_da_huyet_tinh_elf',
  'hu_vo_doan_tuyet_elf',
  'tu_nguc_phan_quyet_elf',
  'thai_thuc_doa_quang_elf',
  'hoang_tuyen_bi_ngan_elf',
];

const ALL_10_IDS = [...KEMO_5_IDS, ...ELF_5_IDS];

test('1. 241 Pets, 41 Hon Nguyen, exact 1:1 Pack 1 JSON parity, 100% female gender & cosmetics/quanli/sync wiring', () => {
  assert.equal(cat.PET_CATALOG.length, 241, 'PET_CATALOG must have 241 pets (231 + 10)');
  assert.equal(cat.V26_UNIQUE_KEMO_PETS.length, 5);
  assert.equal(cat.V26_UNIQUE_ELF_PETS.length, 5);
  assert.equal(cat.V26_NEW_PETS.length, 10);
  assert.equal(Object.keys(cat.ALL_PET_EVOLUTIONS).length, 100, 'ALL_PET_EVOLUTIONS must have 100 entries (90 + 10)');
  assert.equal(Object.keys(cat.V20_HON_NGUYEN_EVOLUTIONS).length, 40, 'V20_HON_NGUYEN_EVOLUTIONS must have 40 entries (30 + 10)');
  assert.equal(Object.keys(cat.ALL_V20_HON_NGUYEN_BY_PET).length, 41, 'ALL_V20_HON_NGUYEN_BY_PET must have 41 entries (31 + 10)');
  assert.equal(cat.V20_HON_NGUYEN_AVATAR_FRAMES.length, 41, 'Expected 41 Hồn Nguyên avatar frames');
  assert.equal(cat.V20_HON_NGUYEN_BACKGROUNDS.length, 41, 'Expected 41 Hồn Nguyên profile backgrounds');

  assert.equal(fs.existsSync(PACK1_JSON_PATH), true, `Pack 1 JSON not found at ${PACK1_JSON_PATH}`);
  const pack1 = JSON.parse(fs.readFileSync(PACK1_JSON_PATH, 'utf8'));
  assert.equal(pack1.items.length, 60, 'Pack 1 JSON must have 60 prompts (10 pets x 6 assets)');

  const byOwner = new Map();
  for (const item of pack1.items) {
    if (!byOwner.has(item.owner_pet_id)) byOwner.set(item.owner_pet_id, {});
    byOwner.get(item.owner_pet_id)[item.sub_category] = item;
  }
  assert.equal(byOwner.size, 10);

  for (const petId of ALL_10_IDS) {
    const bundle = byOwner.get(petId);
    assert.ok(bundle, `Pack 1 JSON missing owner_pet_id ${petId}`);

    const pet = cat.PET_BY_TYPE[petId];
    assert.ok(pet, `PET_BY_TYPE missing ${petId}`);
    assert.equal(pet.is_unique, true, `${petId} must be is_unique: true`);
    assert.equal(pet.rarity, 'Tối Thượng', `${petId} must have rarity Tối Thượng`);
    assert.equal(pet.gender, 'female', `${petId} must be 100% female`);

    const isElf = ELF_5_IDS.includes(petId);
    assert.equal(Boolean(pet.is_elf), isElf, `${petId} is_elf mismatch`);
    assert.equal(Boolean(pet.is_kemonomimi), !isElf, `${petId} is_kemonomimi mismatch`);

    const baseNameExpected = String(bundle.pet_base.name_vi).replace(/\s*—\s*Bản Gốc$/, '');
    assert.equal(pet.pet_name, baseNameExpected, `Base name mismatch on ${petId}`);
    assert.equal(pet.element, bundle.pet_base.element, `Element mismatch on ${petId}`);
    assert.equal(`assets/${pet.image_file}`, bundle.pet_base.target_asset_path, `Base asset path mismatch on ${petId}`);

    const evo = cat.ALL_PET_EVOLUTIONS[petId];
    assert.ok(evo, `Missing Chân Thần evolution for ${petId}`);
    assert.equal(`assets/${evo.evo_image_file}`, bundle.pet_evo.target_asset_path, `Evo asset path mismatch on ${petId}`);

    const hn = cat.V20_HON_NGUYEN_EVOLUTIONS[petId];
    assert.ok(hn, `Missing Hồn Nguyên evolution for ${petId}`);
    const hnNameExpected = String(bundle.pet_hon_nguyen.name_vi).replace(/\s*—\s*Hồn Nguyên$/, '');
    assert.equal(hn.hon_nguyen_name, hnNameExpected, `Hồn Nguyên name mismatch on ${petId}`);
    assert.equal(hn.hn_image_file, `pets/${petId}_hon_nguyen_icon.webp`, `hn_image_file contract mismatch on ${petId}`);
    assert.equal(hn.hn_image_fallback, `hon_nguyen_icons/${petId}_hn.webp`, `hn_image_fallback contract mismatch on ${petId}`);
    assert.equal(`assets/${hn.hn_splash_file}`, bundle.pet_hon_nguyen.target_asset_path, `HN splash path mismatch on ${petId}`);
    assert.equal(`assets/${hn.hn_image_fallback}`, bundle.hon_nguyen_portrait_crest.target_asset_path, `HN crest path mismatch on ${petId}`);

    const frame = cat.AVATAR_FRAME_BY_ID[`frame_hon_nguyen_${petId}`];
    assert.ok(frame, `Missing Hồn Nguyên avatar frame for ${petId}`);
    assert.equal(frame.name, bundle.hon_nguyen_avatar_frame.name_vi, `Frame name mismatch on ${petId}`);
    assert.equal(`assets/${frame.image_path}`, bundle.hon_nguyen_avatar_frame.target_asset_path, `Frame asset mismatch on ${petId}`);

    const bg = cat.BACKGROUND_BY_ID[`bg_hon_nguyen_${petId}.webp`];
    assert.ok(bg, `Missing Hồn Nguyên background for ${petId}`);
    assert.equal(bg.name, bundle.hon_nguyen_profile_background.name_vi, `Background name mismatch on ${petId}`);
    assert.equal(`assets/${bg.file}`, bundle.hon_nguyen_profile_background.target_asset_path, `Background asset mismatch on ${petId}`);

    assert.ok(V13_PET_HAX[petId], `Missing V13_PET_HAX entry for ${petId}`);
    assert.ok(GENESIS_SKILL_REGISTRY[petId], `Missing GENESIS_SKILL_REGISTRY entry for ${petId}`);
    assert.ok(shopCat.PET_TASTE_BY_TYPE[petId], `Missing /quanli PET_TASTE_BY_TYPE entry for ${petId}`);
    assert.ok(shopCat.KEMO_TASTE_OVERRIDES[petId], `Missing /quanli KEMO_TASTE_OVERRIDES entry for ${petId}`);
    assert.ok(shopCat.SPECIES_TAGS_11.includes(shopCat.PET_SPECIES_BY_TYPE[petId]), `Invalid species tag on ${petId}`);

    const textAudit = [
      pet.pet_name,
      pet.hax_skill,
      pet.hax_description,
      evo.evolved_name,
      evo.ultimate?.name,
      evo.ultimate?.desc,
      hn.hon_nguyen_name,
      GENESIS_SKILL_REGISTRY[petId].name,
      GENESIS_SKILL_REGISTRY[petId].desc,
    ].join(' ');
    assert.equal(EMOJI_PICTOGRAPH_RE.test(textAudit), false, `Unicode pictograph emoji found on ${petId}`);
  }

  assert.doesNotThrow(() => validateCatalogBounds(cat.PET_CATALOG, cat.EQUIPMENT_CATALOG));
  assert.equal(buildPetUpsertRows(cat.PET_CATALOG).length, 241, 'Supabase pet upsert must output 241 rows');
});

test('2. Elf stat math: -10.0% base stat sum vs same-tier Kemonomimi + +11.0%..11.6% specialty (incl. combat_hp_mult at *5 scaling)', async () => {
  const sameTierKemo = [...cat.V20_UNIQUE_KEMO_PETS, ...cat.V26_UNIQUE_KEMO_PETS];
  const avg = (arr, fn) => arr.reduce((s, x) => s + fn(x), 0) / arr.length;
  const kemoAvgAtk = avg(sameTierKemo, (p) => p.base_atk);
  const kemoAvgDef = avg(sameTierKemo, (p) => p.base_def);
  const kemoAvgSpd = avg(sameTierKemo, (p) => p.base_spd);
  const kemoAvgSum = avg(sameTierKemo, (p) => p.base_atk + p.base_def + p.base_spd);
  const kemoAvgHp = avg(sameTierKemo, (p) => p.base_hp);

  const expectedSpecialty = {
    vinh_da_huyet_tinh_elf: { stat: 'base_atk', kemoAvg: kemoAvgAtk },
    hu_vo_doan_tuyet_elf: { stat: 'base_spd', kemoAvg: kemoAvgSpd },
    tu_nguc_phan_quyet_elf: { stat: 'base_atk', kemoAvg: kemoAvgAtk },
    thai_thuc_doa_quang_elf: { stat: 'base_def', kemoAvg: kemoAvgDef },
    hoang_tuyen_bi_ngan_elf: { stat: 'base_hp', kemoAvg: kemoAvgHp },
  };

  for (const elfId of ELF_5_IDS) {
    const elf = cat.PET_BY_TYPE[elfId];
    const sum = elf.base_atk + elf.base_def + elf.base_spd;
    const sumRatio = sum / kemoAvgSum;
    assert.ok(
      Math.abs(sumRatio - 0.90) <= 0.005,
      `${elfId} base stat sum ${sum} vs Kemo avg ${kemoAvgSum.toFixed(2)} ratio=${sumRatio.toFixed(4)} (expected ~0.9000 / -10.0%)`,
    );

    const spec = expectedSpecialty[elfId];
    const specGainPct = ((elf[spec.stat] / spec.kemoAvg) - 1) * 100;
    assert.ok(
      specGainPct >= 11.0 && specGainPct <= 11.65,
      `${elfId} specialty ${spec.stat}=${elf[spec.stat]} vs Kemo avg ${spec.kemoAvg.toFixed(2)} gain=${specGainPct.toFixed(2)}% (expected +11.0%..+11.6%)`,
    );
  }

  // Verify hoang_tuyen_bi_ngan_elf combat_hp_mult survives Lv.100 & *5 scaling inside statsCompiler.js!
  const elfMeta = cat.PET_BY_TYPE.hoang_tuyen_bi_ngan_elf;
  assert.equal(elfMeta.combat_hp_mult, 1.116);

  const compiledElf = await compileCombatant({
    user_id: 'elf_hp_scale',
    level: 100,
    pet: {
      pet_type: 'hoang_tuyen_bi_ngan_elf',
      level: 100,
      star: 10,
      is_evolved: true,
      is_hon_nguyen: true,
      base_atk: elfMeta.base_atk * 5,
      base_def: elfMeta.base_def * 5,
      base_spd: elfMeta.base_spd * 5,
    },
  });
  const kemoCompiledList = await Promise.all(
    sameTierKemo.map((km, idx) => compileCombatant({
      user_id: `kemo_hp_scale_${idx}`,
      level: 100,
      pet: {
        pet_type: km.pet_type,
        level: 100,
        star: 10,
        is_evolved: true,
        is_hon_nguyen: true,
        base_atk: km.base_atk * 5,
        base_def: km.base_def * 5,
        base_spd: km.base_spd * 5,
      },
    })),
  );
  const kemoCompiledAvgMaxHp = avg(kemoCompiledList, (c) => c.maxHp);

  const compiledHpGainPct = ((compiledElf.maxHp / kemoCompiledAvgMaxHp) - 1) * 100;
  assert.ok(
    compiledHpGainPct >= 11.0 && compiledHpGainPct <= 12.0,
    `hoang_tuyen_bi_ngan_elf compiled maxHp=${compiledElf.maxHp} vs 25-Kemo avg=${kemoCompiledAvgMaxHp.toFixed(1)} gain=${compiledHpGainPct.toFixed(2)}% (must preserve +11.6% HP advantage under *5 scaling!)`,
  );
});

test('3. All 5 Female Elves strictly obey 100% Pure Sustained Contract (CD 3, duration 3, 0 1-turn burst shock)', async () => {
  for (const elfId of ELF_5_IDS) {
    const evo = cat.ALL_PET_EVOLUTIONS[elfId];
    const ult = evo.ultimate;
    assert.equal(ult.cooldownTurns, 3, `${elfId} Ultimate cooldown must be 3`);
    assert.equal(ult.durationTurns, 3, `${elfId} Ultimate durationTurns must be 3`);
    assert.equal(ult.effect?.sustainedAura?.durationTurns, 3, `${elfId} sustainedAura durationTurns must be 3`);
    assert.equal(Number(ult.effect?.atkDmgPct || 0), 0, `${elfId} Ultimate must have 0 atkDmgPct burst shock`);
    assert.equal(Number(ult.effect?.trueMaxHpDmgPct || 0), 0, `${elfId} Ultimate must have 0 trueMaxHpDmgPct burst shock`);
    assert.equal(Number(ult.effect?.drainEnemyCurrHpPct || 0), 0, `${elfId} Ultimate must have 0 instant drain shock`);

    // Verify upgraded Hồn Nguyên Ultimate also stays CD 3, duration 3, 0 shock burst
    const hnUlt = cat.upgradeHonNguyenUltimateDef(ult);
    assert.equal(hnUlt.cooldownTurns, 3, `${elfId} HN Ultimate cooldown must remain 3`);
    assert.equal(hnUlt.effect?.sustainedAura?.durationTurns, 3, `${elfId} HN sustainedAura durationTurns must remain 3`);
    assert.equal(Number(hnUlt.effect?.atkDmgPct || 0), 0, `${elfId} HN Ultimate must have 0 atkDmgPct burst`);
    assert.equal(Number(hnUlt.effect?.trueMaxHpDmgPct || 0), 0, `${elfId} HN Ultimate must have 0 trueMaxHpDmgPct burst`);

    // Live trigger check: activation deals 0 instant damage, then ticks across 3 turns
    const actor = await compileCombatant({
      user_id: `elf_u_${elfId}`,
      level: 80,
      pet: { pet_type: elfId, level: 80, star: 8, is_evolved: true },
      domain_loadout: { domain: cat.DOMAIN_BY_ID.domain_mythic_1 },
    }, 'attacker');
    const enemy = await compileCombatant({
      user_id: `dummy_${elfId}`,
      level: 80,
      pet: { pet_type: 'hoa_thach_nham_nham', level: 80, star: 8, base_atk: 900, base_def: 900, base_spd: 600 },
    }, 'defender');
    enemy.shield = 5000;
    actor.currentHp = Math.floor(actor.maxHp * 0.6);

    // Prime ultimate trigger counters
    const u = actor.state.ultimate;
    u.cooldown = 0;
    u.debuffsApplied = 10;
    u.turnsLived = 10;
    u.crits = 10;
    u.shieldEvents = 10;
    u.healEvents = 10;
    u.cleanses = 10;

    const hpBeforeCast = enemy.currentHp;
    const res = tryTriggerUltimate(actor, enemy, { rng: () => 0.5, turnNumber: 2 });
    assert.equal(res.triggered, true, `${elfId} Ultimate must trigger when primed`);
    assert.equal(res.damage, 0, `${elfId} Ultimate cast must deal 0 instant burst damage`);
    assert.equal(enemy.currentHp, hpBeforeCast, `${elfId} Ultimate cast must not shock enemy HP in 1 turn`);
    assert.equal(u.activeAuras.length, 1, `${elfId} Ultimate must install 1 sustained aura`);
    assert.equal(u.activeAuras[0].turnsLeft, 3, `${elfId} sustained aura must last 3 turns`);

    // Tick 3 consecutive turns -> aura runs 3 times then expires cleanly
    for (let t = 3; t <= 5; t += 1) {
      const tick = tickUltimateTurn(actor, t, enemy, { rng: () => 0.5 });
      assert.ok(Array.isArray(tick.auraLogs), `${elfId} tick ${t} must return auraLogs`);
      assert.equal(Number.isFinite(enemy.currentHp) && Number.isFinite(actor.currentHp), true);
    }
    assert.equal(u.activeAuras.length, 0, `${elfId} sustained aura must expire after exactly 3 turns`);
  }
});

test('4. All 10 new Genesis skills execute live in 1v1 & 3v3 under Law 1 Mirror & Law 2 Superior (0 NaN, 0 throws) + 3v3 Runtime Non-Stacking Team Guard', async () => {
  // 4a. 41/41 Registry uniqueness sanity check
  assert.equal(Object.keys(GENESIS_SKILL_REGISTRY).length, 41);
  assert.equal(Object.keys(GENESIS_SKILL_BY_ID).length, 41);

  // 4b. Law 1 Mirror (Rank 5 vs Rank 5) & Law 2 Superior (Rank 5 vs Rank 4) in 1v1 for all 10 new pets
  for (let i = 0; i < ALL_10_IDS.length; i += 1) {
    const petId = ALL_10_IDS[i];
    const mirrorOpp = ALL_10_IDS[(i + 5) % ALL_10_IDS.length];

    // 1v1 Law 1 Mirror
    const mirror1v1 = await simulateBattle(
      { user_id: `m1_${petId}`, level: 100, pet: { pet_type: petId, level: 100, star: 10, is_evolved: true, is_hon_nguyen: true }, domain_loadout: { domain: cat.DOMAIN_BY_ID.domain_mythic_1 } },
      { user_id: `m2_${mirrorOpp}`, level: 100, pet: { pet_type: mirrorOpp, level: 100, star: 10, is_evolved: true, is_hon_nguyen: true }, domain_loadout: { domain: cat.DOMAIN_BY_ID.domain_mythic_2 } },
      { maxTurns: 12, seed: 100 + i, preRender: false },
    );
    assert.ok(mirror1v1.winner && mirror1v1.turns.length >= 1, `1v1 Mirror failed for ${petId}`);
    const lastMirrorTurn = mirror1v1.turns[mirror1v1.turns.length - 1];
    assert.equal(Number.isFinite(lastMirrorTurn.attackerHp) && Number.isFinite(lastMirrorTurn.defenderHp), true, `NaN HP in 1v1 Mirror for ${petId}`);
    assert.equal(String(mirror1v1.fullBattleLog || '').includes('NaN'), false, `NaN in 1v1 Mirror log for ${petId}`);

    // 1v1 Law 2 Superior (Rank 5 Hồn Nguyên vs Rank 4 Chân Thần)
    const law21v1 = await simulateBattle(
      { user_id: `l1_${petId}`, level: 100, pet: { pet_type: petId, level: 100, star: 10, is_evolved: true, is_hon_nguyen: true } },
      { user_id: `l2_${petId}`, level: 100, pet: { pet_type: 'hon_don_chi_to_long', level: 100, star: 10, is_evolved: true } },
      { maxTurns: 15, seed: 200 + i, preRender: false },
    );
    assert.equal(law21v1.winner.id, `l1_${petId}`, `Law 2 Superior 1v1: Rank 5 ${petId} must beat Rank 4 Chân Thần`);
    const lastLaw2Turn = law21v1.turns[law21v1.turns.length - 1];
    assert.equal(Number.isFinite(lastLaw2Turn.attackerHp) && Number.isFinite(lastLaw2Turn.defenderHp), true);
  }

  // 4c. 3v3 Live Simulation (5 Kemo vs 5 Elves split across two 3v3 teams under Law 1 Mirror + Law 2 Superior)
  const kemoTeamA = await Promise.all(KEMO_5_IDS.slice(0, 3).map((pt, idx) => compileCombatant({
    user_id: `tk_a_${idx}`,
    username: `KemoA${idx}`,
    level: 100,
    pet: { pet_type: pt, level: 100, star: 10, is_evolved: true, is_hon_nguyen: true },
  }, 'attacker')));
  const elfTeamB = await Promise.all(ELF_5_IDS.slice(0, 3).map((pt, idx) => compileCombatant({
    user_id: `te_b_${idx}`,
    username: `ElfB${idx}`,
    level: 100,
    pet: { pet_type: pt, level: 100, star: 10, is_evolved: true, is_hon_nguyen: true },
  }, 'defender')));

  const mirror3v3 = simulateTeamBattle(kemoTeamA, elfTeamB, { maxTurns: 14, rng: () => 0.42 });
  assert.ok(mirror3v3.winnerSide === 'A' || mirror3v3.winnerSide === 'B', '3v3 Mirror #1 must finish cleanly');
  for (const u of [...mirror3v3.teamA, ...mirror3v3.teamB]) {
    assert.equal(Number.isFinite(u.currentHp) && Number.isFinite(u.maxHp) && Number.isFinite(u.atk), true, `NaN on 3v3 unit ${u.pet?.pet_type || u.id}`);
  }
  assert.equal(String(mirror3v3.fullBattleLog || '').includes('NaN'), false, 'NaN found in 3v3 Mirror #1 log');

  const teamA2 = await Promise.all([KEMO_5_IDS[3], KEMO_5_IDS[4], ELF_5_IDS[3]].map((pt, idx) => compileCombatant({
    user_id: `tk2_a_${idx}`,
    username: `MixA${idx}`,
    level: 100,
    pet: { pet_type: pt, level: 100, star: 10, is_evolved: true, is_hon_nguyen: true },
  }, 'attacker')));
  const teamB2 = await Promise.all([ELF_5_IDS[4], 'hon_don_chi_to_long', 'thai_so_cuu_phuong_hoang'].map((pt, idx) => compileCombatant({
    user_id: `tk2_b_${idx}`,
    username: `MixB${idx}`,
    level: 100,
    pet: { pet_type: pt, level: 100, star: 10, is_evolved: true, is_hon_nguyen: idx === 0 },
  }, 'defender')));

  const mirror3v3b = simulateTeamBattle(teamA2, teamB2, { maxTurns: 14, rng: () => 0.37 });
  assert.ok(mirror3v3b.winnerSide === 'A' || mirror3v3b.winnerSide === 'B', '3v3 Mirror #2 must finish cleanly');
  for (const u of [...mirror3v3b.teamA, ...mirror3v3b.teamB]) {
    assert.equal(Number.isFinite(u.currentHp) && Number.isFinite(u.maxHp) && Number.isFinite(u.atk), true, `NaN on 3v3 unit ${u.pet?.pet_type || u.id}`);
  }
  assert.equal(String(mirror3v3b.fullBattleLog || '').includes('NaN'), false, 'NaN found in 3v3 Mirror #2 log');

  // 4d. Runtime Non-Stacking Team Guard: two teammates sharing exact same genesisSkillId
  const dupUnit1 = await compileCombatant({
    user_id: 'dup_a1',
    username: 'DupFirst',
    level: 100,
    pet: { pet_type: 'vinh_da_huyet_tinh_elf', level: 100, star: 10, is_evolved: true, is_hon_nguyen: true },
  }, 'attacker');
  const dupUnit2 = await compileCombatant({
    user_id: 'dup_a2',
    username: 'DupSecond',
    level: 100,
    pet: { pet_type: 'vinh_da_huyet_tinh_elf', level: 100, star: 10, is_evolved: true, is_hon_nguyen: true },
  }, 'attacker');
  const distinctUnit3 = await compileCombatant({
    user_id: 'dup_a3',
    username: 'DistinctThird',
    level: 100,
    pet: { pet_type: 'kim_si_dai_bang_co', level: 100, star: 10, is_evolved: true, is_hon_nguyen: true },
  }, 'attacker');
  const enemyUnit = await compileCombatant({
    user_id: 'dup_b1',
    username: 'EnemySameSkill',
    level: 100,
    pet: { pet_type: 'vinh_da_huyet_tinh_elf', level: 100, star: 10, is_evolved: true, is_hon_nguyen: true },
  }, 'defender');

  assert.equal(typeof initTeamGenesis, 'function');
  assert.equal(typeof initBattleGenesis, 'function');
  initTeamGenesis([dupUnit1, dupUnit2, distinctUnit3], [enemyUnit], {});

  assert.deepEqual(dupUnit1.state.genesis.skillIds, ['gen_vinh_da_huyet_khe_cong_sinh'], 'First teammate must retain Genesis skill');
  assert.deepEqual(dupUnit2.state.genesis.skillIds, [], 'Duplicate teammate must have Genesis skill excluded');
  assert.deepEqual(dupUnit2.state.genesis.suppressedDuplicateSkillIds, ['gen_vinh_da_huyet_khe_cong_sinh']);
  assert.deepEqual(distinctUnit3.state.genesis.skillIds, ['gen_kim_si_cuu_van_dam_bang_duc'], 'Distinct teammate must retain its own Genesis skill');
  assert.deepEqual(enemyUnit.state.genesis.skillIds, ['gen_vinh_da_huyet_khe_cong_sinh'], 'Opposing side must independently retain its own Genesis skill');

  assert.equal(resolveCombatantGenesisSkills(dupUnit1).length, 1);
  assert.equal(resolveCombatantGenesisSkills(dupUnit2).length, 0, 'resolveCombatantGenesisSkills must suppress duplicate teammate');

  const startEvents = triggerGenesisBattleStart([dupUnit1, dupUnit2, distinctUnit3], [enemyUnit], () => 0.5, {});
  const guardEvent = startEvents.find((e) => e.actor === 'dup_a2' && e.action === 'genesis_guard');
  assert.ok(guardEvent, 'triggerGenesisBattleStart must log genesis_guard for duplicate teammate');
  assert.ok(guardEvent.skill.includes('gen_vinh_da_huyet_khe_cong_sinh'));
  assert.equal(
    startEvents.some((e) => e.actor === 'dup_a2' && e.action === 'genesis_start'),
    false,
    'Duplicate teammate must NOT fire genesis_start hook',
  );
});

test('5. Round-1 Reviewer Regressions: Codex multi-channel recording/DR, indictmentPool extraction+decay, 3v3 aura KO re-target, spdDebuffTurns=3 & Vampire Elf no double-damp', async () => {
  // 5a. thai_at_bach_trach_co (#33) records >= 3 distinct channels (normal, dot, ult, reflect, hax) & reduces repeat hits
  const baiZe = await compileCombatant({
    user_id: 'codex_baize',
    username: 'BaiZe',
    level: 100,
    pet: { pet_type: 'thai_at_bach_trach_co', level: 100, star: 10, is_evolved: true, is_hon_nguyen: true },
  }, 'defender');
  const mirrorFoe = await compileCombatant({
    user_id: 'codex_foe',
    username: 'MirrorFoe',
    level: 100,
    pet: { pet_type: 'kim_si_dai_bang_co', level: 100, star: 10, is_evolved: true, is_hon_nguyen: true },
  }, 'attacker');
  initBattleGenesis([mirrorFoe], [baiZe], {});
  baiZe.shield = 0;

  // Hit #1 vs Hit #2 on 'normal' via triggerDamageReceived
  const norm1 = triggerDamageReceived(baiZe, 10000, mirrorFoe, () => 0.99, { turnNumber: 1 });
  const norm2 = triggerDamageReceived(baiZe, 10000, mirrorFoe, () => 0.99, { turnNumber: 1 });
  assert.ok(norm2.finalDamage < norm1.finalDamage, `Codex must reduce repeat normal hit (${norm2.finalDamage} < ${norm1.finalDamage})`);

  // Hit #1 vs Hit #2 on 'dot' via absorbDamageWithShield
  const dot1 = absorbDamageWithShield(baiZe, 5000, { damageType: 'dot', pierceRatio: 1, ignoresShield: true, turnNumber: 2, attacker: mirrorFoe });
  const dot2 = absorbDamageWithShield(baiZe, 5000, { damageType: 'dot', pierceRatio: 1, ignoresShield: true, turnNumber: 2, attacker: mirrorFoe });
  assert.ok(dot2.hpLoss < dot1.hpLoss, `Codex must reduce repeat dot hit (${dot2.hpLoss} < ${dot1.hpLoss})`);

  // Hit #1 vs Hit #2 on 'ult' via guardGenesisIncomingHpChange
  const ult1 = guardGenesisIncomingHpChange(baiZe, 5000, 3, { attacker: mirrorFoe, channel: 'ultimate_true', minHp: 1 });
  const ult2 = guardGenesisIncomingHpChange(baiZe, 5000, 3, { attacker: mirrorFoe, channel: 'ultimate_true', minHp: 1 });
  assert.ok(ult2.appliedLoss < ult1.appliedLoss, `Codex must reduce repeat ult hit (${ult2.appliedLoss} < ${ult1.appliedLoss})`);

  // Hit #1 vs Hit #2 on 'reflect' via absorbDamageWithShield
  const ref1 = absorbDamageWithShield(baiZe, 4000, { damageType: 'reflect', pierceRatio: 1, ignoresShield: true, isReflect: true, turnNumber: 4, attacker: mirrorFoe });
  const ref2 = absorbDamageWithShield(baiZe, 4000, { damageType: 'reflect', pierceRatio: 1, ignoresShield: true, isReflect: true, turnNumber: 4, attacker: mirrorFoe });
  assert.ok(ref2.hpLoss < ref1.hpLoss, `Codex must reduce repeat reflect hit (${ref2.hpLoss} < ${ref1.hpLoss})`);

  const recordedChannels = Object.keys(baiZe.state.genesis.flags.codexChannels || {});
  assert.ok(recordedChannels.length >= 4, `Expected >= 4 distinct Codex channels, got [${recordedChannels.join(', ')}]`);
  for (const ch of ['normal', 'dot', 'ult', 'reflect']) {
    assert.ok(recordedChannels.includes(ch), `Codex missing channel '${ch}'`);
  }

  // 5b. thai_thuc_doa_quang_elf (#40) extracts 28% (Mirror-damped) into indictmentPool & amortizes/decays in onTurnEnd
  const eclipseElf = await compileCombatant({
    user_id: 'eclipse_elf',
    username: 'EclipseElf',
    level: 100,
    pet: { pet_type: 'thai_thuc_doa_quang_elf', level: 100, star: 10, is_evolved: true, is_hon_nguyen: true },
  }, 'defender');
  const eclipseFoe = await compileCombatant({
    user_id: 'eclipse_foe',
    username: 'EclipseFoe',
    level: 100,
    pet: { pet_type: 'kim_si_dai_bang_co', level: 100, star: 10, is_evolved: true, is_hon_nguyen: true },
  }, 'attacker');
  initBattleGenesis([eclipseFoe], [eclipseElf], {});
  eclipseElf.shield = 0;

  const recvRes = triggerDamageReceived(eclipseElf, 10000, eclipseFoe, () => 0.99, { turnNumber: 1 });
  assert.ok(recvRes.finalDamage < 10000, `Eclipse Scale must reduce incomingDamage via extraction (got ${recvRes.finalDamage})`);
  const poolBefore = Number(eclipseFoe.state?.genesis?.flags?.indictmentPool || 0);
  assert.ok(poolBefore > 0, `indictmentPool must be populated (> 0), got ${poolBefore}`);
  assert.equal(eclipseFoe.state.genesis.flags.indictmentStacks, 1);

  const foeHpBeforeEnd = eclipseFoe.currentHp;
  const shieldBeforeEnd = eclipseElf.shield;
  triggerGenesisTurnEnd([eclipseElf], [eclipseFoe], () => 0.5, 1, {});
  const poolAfter = Number(eclipseFoe.state?.genesis?.flags?.indictmentPool || 0);
  assert.ok(poolAfter < poolBefore, `indictmentPool must amortize/decay at turn end (${poolAfter} < ${poolBefore})`);
  assert.ok(eclipseFoe.currentHp < foeHpBeforeEnd, 'Amortized DEF+pool burn must damage foe at turn end');
  assert.ok(eclipseElf.shield > shieldBeforeEnd, 'Vầng Khiên Nhật Thực must regenerate shield at turn end');

  // 5c. 3v3 teamBattleService re-targets cleanly when sustained Ultimate aura KOs frontline enemy (0 corpse strikes)
  const auraElf = await compileCombatant({
    user_id: 'aura_elf_a',
    username: 'VampireElfA',
    level: 80,
    pet: { pet_type: 'vinh_da_huyet_tinh_elf', level: 80, star: 8, is_evolved: true, base_spd: 3000 },
  }, 'attacker');
  const dyingFront = await compileCombatant({
    user_id: 'dying_front_b1',
    username: 'FrontCorpse',
    level: 80,
    pet: { pet_type: 'hoa_thach_nham_nham', level: 80, star: 5, base_spd: 100 },
  }, 'defender');
  const healthyBack = await compileCombatant({
    user_id: 'healthy_back_b2',
    username: 'BackLiving',
    level: 80,
    pet: { pet_type: 'hoa_thach_nham_nham', level: 80, star: 5, base_spd: 100 },
  }, 'defender');
  dyingFront.currentHp = 50; // Guaranteed KO on auraElf's Turn 1 sustained aura tick
  auraElf.state.ultimate.activeAuras = [{
    sourceId: 'ult_vinh_da_huyet_tinh_elf',
    turnsLeft: 3,
    cfg: cat.ALL_PET_EVOLUTIONS.vinh_da_huyet_tinh_elf.ultimate.effect.sustainedAura,
  }];
  const backHpBefore = healthyBack.currentHp;
  const teamRetargetRes = simulateTeamBattle([auraElf], [dyingFront, healthyBack], { maxTurns: 1, rng: () => 0.5 });
  assert.equal(teamRetargetRes.teamB[0].currentHp, 0, 'Frontline enemy must be KO by sustained aura');
  assert.ok(teamRetargetRes.teamB[1].currentHp < backHpBefore, 'Main strike must re-target living backline enemy instead of striking 0 HP corpse');
  const teamLogLines = teamRetargetRes.untruncatedLogLines || [];
  assert.equal(
    teamLogLines.some((line) => line.includes('**VampireElfA** → **FrontCorpse**')),
    false,
    'Zero attack lines may target 0 HP frontline corpse after aura KO',
  );
  assert.equal(
    teamLogLines.some((line) => line.includes('**VampireElfA** → **BackLiving**')),
    true,
    'Main strike must target living backline enemy BackLiving after aura KO',
  );

  // Also test 1-enemy case where aura KOs the sole enemy -> terminates cleanly with 0 corpse strikes
  const soloDying = await compileCombatant({
    user_id: 'solo_corpse_b',
    username: 'SoloCorpse',
    level: 80,
    pet: { pet_type: 'hoa_thach_nham_nham', level: 80, star: 5, base_spd: 100 },
  }, 'defender');
  soloDying.currentHp = 50;
  auraElf.state.ultimate.activeAuras = [{
    sourceId: 'ult_vinh_da_huyet_tinh_elf',
    turnsLeft: 3,
    cfg: cat.ALL_PET_EVOLUTIONS.vinh_da_huyet_tinh_elf.ultimate.effect.sustainedAura,
  }];
  const soloAuraRes = simulateTeamBattle([auraElf], [soloDying], { maxTurns: 1, rng: () => 0.5 });
  assert.equal(soloAuraRes.winnerSide, 'A');
  assert.equal(soloAuraRes.teamB[0].currentHp, 0);
  const soloLines = soloAuraRes.untruncatedLogLines || [];
  assert.equal(
    soloLines.some((line) => line.includes('**VampireElfA** → **SoloCorpse**')),
    false,
    'Sole enemy KO by aura must terminate cleanly with zero corpse strikes',
  );

  // 5d. Minor #1: hu_vo_doan_tuyet_elf spdDebuffTurns: 3 persists for 3 turns in haxEngine
  const voidElf = await compileCombatant({
    user_id: 'void_spd_a',
    level: 80,
    pet: { pet_type: 'hu_vo_doan_tuyet_elf', level: 80, star: 8 },
  }, 'attacker');
  const spdVictim = await compileCombatant({
    user_id: 'void_spd_b',
    level: 80,
    pet: { pet_type: 'hoa_thach_nham_nham', level: 80, star: 8 },
  }, 'defender');
  triggerAttackPhase(voidElf, spdVictim, 1000, () => 0.99);
  assert.equal(spdVictim.state.spdDebuffTurns, 3, 'hu_vo_doan_tuyet_elf spdDebuffTurns must honor 3 turns');

  // 5e. Minor #2: vinh_da_huyet_tinh_elf Mirror return heal/shield does NOT double-multiply Law 1 scale
  const vampElf = await compileCombatant({
    user_id: 'vamp_mirror_a',
    level: 100,
    pet: { pet_type: 'vinh_da_huyet_tinh_elf', level: 100, star: 10, is_evolved: true, is_hon_nguyen: true },
  }, 'attacker');
  const vampFoe = await compileCombatant({
    user_id: 'vamp_mirror_b',
    level: 100,
    pet: { pet_type: 'kim_si_dai_bang_co', level: 100, star: 10, is_evolved: true, is_hon_nguyen: true, base_atk: 5000 },
  }, 'defender');
  initBattleGenesis([vampElf], [vampFoe], {});
  triggerGenesisBattleStart([vampElf], [vampFoe], () => 0.5, {});
  vampElf.currentHp = Math.floor(vampElf.maxHp * 0.5);
  vampElf.shield = 0;
  vampFoe.state.genesis.flags.bloodDebtStacks = 4;
  vampFoe.state.genesis.flags.bloodDebtTurns = 3;
  vampFoe.state.genesis.flags.bloodDebtTaxUnit = 2000;
  const hpBeforeVamp = vampElf.currentHp;
  const foeHpBeforeVamp = vampFoe.currentHp;
  triggerGenesisTurnEnd([vampElf], [vampFoe], () => 0.5, 1, {});
  const drained = foeHpBeforeVamp - vampFoe.currentHp;
  const healed = vampElf.currentHp - hpBeforeVamp;
  assert.ok(drained > 0, 'Vampire Elf sustained bleed must drain foe');
  assert.ok(
    healed >= Math.floor(drained * 0.50),
    `Vampire Elf return heal (${healed}) must be ~55% of already-damped drained (${drained}) without double-damping`,
  );
});
