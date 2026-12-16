/**
 * tests/tier1-features/v3-0-90-items-and-gift.test.js
 * Task 7 (SuMi Ver 3.0 Mega Expansion):
 * 1. 30 Pure Chân Thần Unique Weapons (weapon_v30_u_1..30, 3 × 10 elements) + 30 Evolutions + HAX wiring
 *    + Stage-3 sig_weapon_* >= 1.35x max evolved weapon invariant + Batch 4 JSON parity.
 * 2. 60 New +20% Domain Items (30 Linh Vực 21U/9N, 15 Thần Thức 11U/4N, 15 Thần Cảnh 10U/5N = 42/60 70% Unique,
 *    18/60 30% Normal, 6 × 5 public Domain Elements, 0 Hỗn Độn Vực) + global keySetSig uniqueness + Batch 5 JSON parity.
 * 3. +20.0% ± 2.5% mean scaling vs Ver 2.0/2.6 baselines & domainEngine.js combineModifierMaps cap expansion
 *    (0.45/0.40 legacy -> 0.52/0.48 V3.0 -> 0.55/0.52 Cứu Cực -> 0.60/0.60 Fuyumi).
 * 4. Ver "3.0" /updates Changelog & atomic Ack Gift
 *    (50,000 LT + 5× tower_reset_card + 5× team_tower_reset_card + 1× tournament_reset_card), zero Unicode pictographs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as cat from '../../src/data/catalog.js';
import {
  V13_EQUIP_HAX,
  V20_EVOLVED_WEAPON_HAX,
  ALL_EVOLVED_EQUIP_HAX,
  V30_EQUIP_HAX,
  V30_EVOLVED_WEAPON_HAX,
  resolveV13EntryPierceTier,
  getEquipV13HaxEntry,
} from '../../src/services/battleEngine/v13HaxRegistry.js';
import {
  DOMAIN_MODIFIER_KEYS,
  combineModifierMaps,
  resolveSideModifiers,
  createDomainCombatSide,
} from '../../src/services/battleEngine/domainEngine.js';
import { compileCombatant } from '../../src/services/battleEngine/statsCompiler.js';
import { simulateBattle } from '../../src/services/battleEngine/battleService.js';
import { simulateTeamBattle } from '../../src/services/battleEngine/teamBattleService.js';
import {
  LATEST_VERSION,
  CURRENT_UPDATE_VERSION,
  V30_CHANGELOG,
  CHANGELOGS,
  CHANGELOG_BY_VERSION,
  getChangelogPayload,
  getUpdateAckBundle,
} from '../../src/data/changelogs.js';
import {
  V30_UPDATE_GIFT_BUNDLE,
  resolveUpdateAckBundle,
  checkUpdateGate,
  acknowledgeUpdate,
  __resetUpdateGateTestStore,
  __getUpdateGateTestState,
} from '../../src/services/updateGateService.js';
import {
  evolveWeapon,
  __resetEvolutionTestStore,
  __getEvolutionTestState,
} from '../../src/services/evolutionService.js';
import { em } from '../../src/config/emojiHelper.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKTREE_ROOT = path.resolve(__dirname, '../..');
const BATCH4_JSON_PATH = path.resolve(
  WORKTREE_ROOT,
  '../Ver3_0_Mega_Art_Prompt_Pack/Batch_4_New_Weapons_30x2_60.json',
);
const BATCH5_JSON_PATH = path.resolve(
  WORKTREE_ROOT,
  '../Ver3_0_Mega_Art_Prompt_Pack/Batch_5_New_Domains_Senses_Realms_60.json',
);

const EMOJI_PICTOGRAPH_RE = /\p{Extended_Pictographic}/u;
const BAD_HAX_TEXT_RE = /bỏ qua khiên|70% Khiên \/ 30% HP|Khiên kháng \d+% DoT|Khiên kháng \d+% sát thương DoT|khiên chống DoT \d+%|miễn nhiễm \d+% sát thương Độc|Miễn nhiễm \d+% Khống Chế/i;

const TEN_ELEMENTS = ['Kim', 'Mộc', 'Thủy', 'Hỏa', 'Thổ', 'Quang', 'Ám', 'Lôi', 'Hư Không', 'Hỗn Độn'];
const FIVE_PUBLIC_DOMAIN_ELEMENTS = ['Kiếm Vực', 'Trận Vực', 'Minh Vực', 'Huyễn Vực', 'Thánh Vực'];

function keySetSig(obj) {
  return Object.keys(obj || {}).sort().join('|');
}

function sumNumericModifiers(obj) {
  return Object.entries(obj || {})
    .filter(([k]) => k !== 'cleansePerTurn')
    .reduce((acc, [, v]) => acc + Number(v || 0), 0);
}

function mean(arr, fn = (x) => x) {
  assert.ok(arr.length > 0, 'Cannot compute mean of empty array');
  return arr.reduce((acc, item) => acc + fn(item), 0) / arr.length;
}

test('1. 30 Pure Chân Thần Weapons (3 × 10 elements), 30 evolutions, HAX wiring, Stage-3 sig >= 1.35x & Batch 4 parity', async () => {
  assert.ok(Array.isArray(cat.V30_NEW_WEAPONS), 'V30_NEW_WEAPONS must be exported from catalog.js');
  assert.equal(cat.V30_NEW_WEAPONS.length, 30, 'Expected exactly 30 new Ver 3.0 weapons');
  assert.equal(cat.EQUIPMENT_CATALOG.length, 601, 'EQUIPMENT_CATALOG must be 601 (526 + 30 + 45 Gen-2 Signature Relics)');

  assert.ok(cat.V30_WEAPON_EVOLUTIONS && typeof cat.V30_WEAPON_EVOLUTIONS === 'object');
  assert.equal(Object.keys(cat.V30_WEAPON_EVOLUTIONS).length, 30, 'V30_WEAPON_EVOLUTIONS must have 30 entries');
  assert.equal(Object.keys(cat.ALL_WEAPON_EVOLUTIONS).length, 75, 'ALL_WEAPON_EVOLUTIONS must be 75 (45 + 30)');
  assert.equal(Object.keys(cat.V20_WEAPON_EVOLUTIONS).length, 75, 'V20_WEAPON_EVOLUTIONS alias must be 75');
  assert.equal(Object.keys(cat.ALL_EQUIP_EVOLUTIONS).length, 144, 'ALL_EQUIP_EVOLUTIONS must be 144 (75W + 35G + 34S)');
  assert.equal(Object.keys(ALL_EVOLVED_EQUIP_HAX).length, 144, 'ALL_EVOLVED_EQUIP_HAX must be 144');
  assert.equal(Object.keys(V30_EQUIP_HAX).length, 30, 'V30_EQUIP_HAX must have 30 entries');
  assert.equal(Object.keys(V30_EVOLVED_WEAPON_HAX).length, 30, 'V30_EVOLVED_WEAPON_HAX must have 30 entries');

  const elementCounts = Object.fromEntries(TEN_ELEMENTS.map((el) => [el, 0]));
  const seenBaseSkills = new Set();
  const seenEvoSkills = new Set();

  for (let i = 1; i <= 30; i += 1) {
    const id = `weapon_v30_u_${i}`;
    const item = cat.EQUIPMENT_BY_ID[id];
    const evo = cat.V30_WEAPON_EVOLUTIONS[id];
    const baseHax = V13_EQUIP_HAX[id];
    const evoHax = V20_EVOLVED_WEAPON_HAX[id];

    assert.ok(item, `Missing ${id} in EQUIPMENT_BY_ID`);
    assert.ok(evo, `Missing ${id} in V30_WEAPON_EVOLUTIONS`);
    assert.ok(baseHax, `Missing ${id} in V13_EQUIP_HAX`);
    assert.ok(evoHax, `Missing ${id} in V20_EVOLVED_WEAPON_HAX`);
    assert.deepEqual(ALL_EVOLVED_EQUIP_HAX[id], evoHax);

    assert.equal(item.item_type, 'weapon');
    assert.equal(item.rarity_key, 'mythic');
    assert.equal(item.is_unique, true);
    assert.equal(cat.MYTHIC_UNIQUE_ITEM_IDS.has(id), true, `${id} must be in MYTHIC_UNIQUE_ITEM_IDS`);
    assert.equal(item.file, `items/${id}.webp`);
    assert.equal(evo.base_item_id, id);
    assert.equal(evo.item_type, 'weapon');
    assert.equal(evo.evo_file, `items/${id}_evo.webp`);
    assert.equal(evo.evo_image_file, `items/${id}_evo.webp`);
    assert.equal(evo.evo_emoji_key, `${id}_evo`);

    assert.ok(TEN_ELEMENTS.includes(item.element), `Invalid element ${item.element} on ${id}`);
    elementCounts[item.element] += 1;

    assert.ok(!seenBaseSkills.has(item.hax_skill), `Duplicate base hax_skill ${item.hax_skill}`);
    seenBaseSkills.add(item.hax_skill);
    assert.ok(!seenEvoSkills.has(evo.hax_skill), `Duplicate evo hax_skill ${evo.hax_skill}`);
    seenEvoSkills.add(evo.hax_skill);

    assert.equal(EMOJI_PICTOGRAPH_RE.test(`${item.item_name} ${item.hax_skill} ${item.hax_description}`), false, `Unicode pictograph in base ${id}`);
    assert.equal(EMOJI_PICTOGRAPH_RE.test(`${evo.evolved_name} ${evo.hax_skill} ${evo.hax_description}`), false, `Unicode pictograph in evo ${id}`);
    assert.equal(BAD_HAX_TEXT_RE.test(item.hax_description), false, `Forbidden HAX wording in base ${id}: ${item.hax_description}`);
    assert.equal(BAD_HAX_TEXT_RE.test(evo.hax_description), false, `Forbidden HAX wording in evo ${id}: ${evo.hax_description}`);

    // Tier cap enforcement
    assert.ok((baseHax.defPiercePct || 0) <= 0.52, `${id} base defPiercePct > 0.52`);
    assert.ok((baseHax.shieldPiercePct || 0) <= 0.46, `${id} base shieldPiercePct > 0.46`);
    assert.ok((baseHax.reflectPct || 0) <= 0.58, `${id} base reflectPct > 0.58`);
    assert.ok((evoHax.defPiercePct || 0) <= 0.58, `${id} evo defPiercePct > 0.58`);
    assert.ok((evoHax.shieldPiercePct || 0) <= 0.52, `${id} evo shieldPiercePct > 0.52`);
    assert.ok((evoHax.reflectPct || 0) <= 0.65, `${id} evo reflectPct > 0.65`);

    assert.equal(resolveV13EntryPierceTier({ id, _slot: 'weapon' }), 'unique');
    assert.equal(resolveV13EntryPierceTier({ id, _slot: 'weapon', _isEvolved: true }), 'evolved');
    assert.deepEqual(getEquipV13HaxEntry({ item_id: id, is_evolved: false }), baseHax);
    assert.deepEqual(getEquipV13HaxEntry({ item_id: id, is_evolved: true }), evoHax);
  }

  for (const el of TEN_ELEMENTS) {
    assert.equal(elementCounts[el], 3, `Expected exactly 3 Ver 3.0 weapons for element ${el}, got ${elementCounts[el]}`);
  }

  // Stage 3 sig_weapon_* >= 1.35x max evolved weapon ATK
  let maxEvolvedWeaponAtk = 0;
  for (const w of cat.EQUIPMENT_CATALOG.filter((e) => !e.is_signature && e.item_type === 'weapon')) {
    const evo = cat.ALL_EQUIP_EVOLUTIONS[w.item_id];
    const evoAtk = Math.round((w.bonus_atk || 0) * (evo?.stat_mult?.atk || 1));
    maxEvolvedWeaponAtk = Math.max(maxEvolvedWeaponAtk, evoAtk);
  }
  for (const sigW of cat.V26_SIGNATURE_RELICS.filter((r) => r.item_type === 'weapon')) {
    const s3 = cat.getSignatureRelicStageStats(sigW, 3, false);
    assert.ok(
      s3.bonus_atk >= Math.ceil(maxEvolvedWeaponAtk * 1.35),
      `${sigW.item_id} Stage 3 ATK (${s3.bonus_atk}) < 1.35x max evolved weapon ATK (${maxEvolvedWeaponAtk})`,
    );
  }

  // Portable cross-check against Batch 4 manifest JSON when present
  if (fs.existsSync(BATCH4_JSON_PATH)) {
    const batch4 = JSON.parse(fs.readFileSync(BATCH4_JSON_PATH, 'utf8'));
    assert.equal(batch4.items.length, 60);
    for (const spec of batch4.items) {
      if (spec.sub_category === 'weapon_unique') {
        const it = cat.EQUIPMENT_BY_ID[spec.id];
        assert.ok(it, `Batch 4 base weapon ${spec.id} missing`);
        assert.equal(it.item_name, spec.name_vi, `Name mismatch for ${spec.id}`);
        assert.equal(it.element, spec.element, `Element mismatch for ${spec.id}`);
        assert.equal(`assets/${it.file}`, spec.target_rel_path, `Path mismatch for ${spec.id}`);
      } else if (spec.sub_category === 'weapon_evo') {
        const evo = cat.V30_WEAPON_EVOLUTIONS[spec.source_item_id];
        assert.ok(evo, `Batch 4 evo weapon ${spec.source_item_id} missing`);
        assert.equal(evo.evolved_name, spec.name_vi, `Evo name mismatch for ${spec.source_item_id}`);
        assert.equal(`assets/${evo.evo_file}`, spec.target_rel_path, `Evo path mismatch for ${spec.source_item_id}`);
      }
    }
  }

  // Live 1v1 & 3v3 execution with evolved V30 weapon
  const baseUnit = await compileCombatant({
    user_id: 'v30w_base',
    level: 80,
    pet: { pet_type: 'bach_ho', level: 80, star: 5, base_atk: 800, base_def: 500, base_spd: 500 },
    equipment: { weapon: { ...cat.EQUIPMENT_BY_ID.weapon_v30_u_1, is_evolved: false } },
  });
  const evoUnit = await compileCombatant({
    user_id: 'v30w_evo',
    level: 80,
    pet: { pet_type: 'bach_ho', level: 80, star: 5, base_atk: 800, base_def: 500, base_spd: 500 },
    equipment: { weapon: { ...cat.EQUIPMENT_BY_ID.weapon_v30_u_1, is_evolved: true } },
  });
  assert.ok(evoUnit.atk > baseUnit.atk, 'Evolved V30 weapon must boost ATK');
  const sim1 = await simulateBattle(
    { user_id: 'v30_1v1_a', level: 80, pet: { pet_type: 'bach_ho', level: 80, star: 5, base_atk: 800, base_def: 500, base_spd: 500 }, equipment: { weapon: { ...cat.EQUIPMENT_BY_ID.weapon_v30_u_28, is_evolved: true } } },
    { user_id: 'v30_1v1_b', level: 80, pet: { pet_type: 'hoa_thach_nham_nham', level: 80, star: 5, base_atk: 600, base_def: 500, base_spd: 400 } },
    { maxTurns: 10, seed: 307 },
  );
  assert.ok(sim1.winner && Number.isFinite(sim1.finalHp.attacker) && Number.isFinite(sim1.finalHp.defender));
  const sim3 = simulateTeamBattle([evoUnit], [baseUnit], { maxTurns: 10, rng: () => 0.42 });
  assert.ok((sim3.winnerSide === 'A' || sim3.winnerSide === 'B') && sim3.turnCount >= 1);

  // /tienhoa evolveWeapon happy path on weapon_v30_u_1
  const evoUid = '999000000000003071';
  __resetEvolutionTestStore({
    [evoUid]: {
      username: 'V30WeaponTester',
      level: 90,
      linh_thach: 50000,
      pets: [],
      items: [
        { id: 301, user_id: evoUid, item_id: 'weapon_v30_u_1', item_type: 'weapon', enchant_grade: 'B', quantity: 1, is_evolved: false },
        { id: 302, user_id: evoUid, item_id: 'weapon_mythic_4', item_type: 'weapon', enchant_grade: 'D', quantity: 1, is_evolved: false },
      ],
      domains: [],
      inventory: { chan_than_binh_tinh: 3 },
      loadouts: [],
      teamTower: null,
    },
  });
  try {
    const evoRes = await evolveWeapon(evoUid, { weaponId: 'weapon_v30_u_1' });
    assert.equal(evoRes.success, true, `evolveWeapon failed: ${evoRes.message}`);
    assert.equal(evoRes.evolved, true);
    assert.equal(evoRes.evolved_name, cat.V30_WEAPON_EVOLUTIONS.weapon_v30_u_1.evolved_name);
    const postEvo = __getEvolutionTestState(evoUid);
    assert.equal(postEvo.items.find((it) => it.item_id === 'weapon_v30_u_1')?.is_evolved, true);
  } finally {
    __resetEvolutionTestStore(null);
  }

  // All 120 placeholder emoji fallbacks resolve cleanly & source file has 0 raw Unicode pictographs
  assert.equal(Object.keys(cat.V30_PLACEHOLDER_EMOJI_FALLBACKS).length, 120);
  for (const key of Object.keys(cat.V30_PLACEHOLDER_EMOJI_FALLBACKS)) {
    const tag = em(key);
    assert.ok(tag && /^<a?:[a-zA-Z0-9_]+:\d+>$/.test(tag), `Placeholder fallback for ${key} did not resolve to valid Discord emoji: ${tag}`);
  }
  const catalogSrc = fs.readFileSync(path.join(WORKTREE_ROOT, 'src/data/v30ItemsAndDomainsCatalog.js'), 'utf8');
  assert.equal(EMOJI_PICTOGRAPH_RE.test(catalogSrc), false, 'v30ItemsAndDomainsCatalog.js must contain 0 raw Unicode pictographs');
});

test('2. 60 New +20% Domain Items (30 Linh Vực 21U/9N, 15 Senses 11U/4N, 15 Realms 10U/5N = 70/30 split, 0 Hỗn Độn Vực, unique keySetSig)', () => {
  assert.equal(cat.V30_DOMAINS.length, 30, 'Expected 30 new Ver 3.0 Linh Vực');
  assert.equal(cat.V30_DIVINE_SENSES.length, 15, 'Expected 15 new Ver 3.0 Thần Thức');
  assert.equal(cat.V30_DIVINE_REALMS.length, 15, 'Expected 15 new Ver 3.0 Thần Cảnh');
  assert.equal(cat.DOMAIN_CATALOG.length, 131, 'DOMAIN_CATALOG must be 131 (96 + 30 V3.0 + 5 Vampire Huyết Vực)');

  const domU = cat.V30_DOMAINS.filter((d) => d.is_unique);
  const domN = cat.V30_DOMAINS.filter((d) => !d.is_unique);
  const senseU = cat.V30_DIVINE_SENSES.filter((s) => s.is_unique);
  const senseN = cat.V30_DIVINE_SENSES.filter((s) => !s.is_unique);
  const realmU = cat.V30_DIVINE_REALMS.filter((r) => r.is_unique);
  const realmN = cat.V30_DIVINE_REALMS.filter((r) => !r.is_unique);

  assert.equal(domU.length, 21, 'Expected 21 Unique Linh Vực');
  assert.equal(domN.length, 9, 'Expected 9 Normal Linh Vực');
  assert.equal(senseU.length, 11, 'Expected 11 Unique Thần Thức');
  assert.equal(senseN.length, 4, 'Expected 4 Normal Thần Thức');
  assert.equal(realmU.length, 10, 'Expected 10 Unique Thần Cảnh');
  assert.equal(realmN.length, 5, 'Expected 5 Normal Thần Cảnh');

  const totalUnique = domU.length + senseU.length + realmU.length;
  const totalNormal = domN.length + senseN.length + realmN.length;
  assert.equal(totalUnique, 42, 'Exact 42/60 = 70% Unique');
  assert.equal(totalNormal, 18, 'Exact 18/60 = 30% Normal');

  // Exact 6 × 5 public Domain Elements, ZERO Hỗn Độn Vực
  const domElCounts = Object.fromEntries(FIVE_PUBLIC_DOMAIN_ELEMENTS.map((el) => [el, 0]));
  const VALID_BUFFS = new Set(DOMAIN_MODIFIER_KEYS.buffs);
  const VALID_DEBUFFS = new Set(DOMAIN_MODIFIER_KEYS.debuffs);

  const existingDomPairSigs = new Set(
    cat.DOMAIN_CATALOG
      .filter((d) => !String(d.domain_id).startsWith('domain_v30_'))
      .map((d) => `${keySetSig(d.buffs)}::${keySetSig(d.debuffs)}`),
  );
  const v30DomPairSigs = new Set();

  for (const d of cat.V30_DOMAINS) {
    assert.notEqual(d.element, 'Hỗn Độn Vực', `${d.domain_id} must NEVER be Hỗn Độn Vực`);
    assert.ok(FIVE_PUBLIC_DOMAIN_ELEMENTS.includes(d.element), `${d.domain_id} invalid element ${d.element}`);
    domElCounts[d.element] += 1;
    assert.equal(cat.MYTHIC_UNIQUE_DOMAIN_IDS.has(d.domain_id), d.is_unique);
    assert.ok(cat.DOMAIN_BY_ID[d.domain_id], `Missing ${d.domain_id} in DOMAIN_BY_ID`);
    assert.equal(EMOJI_PICTOGRAPH_RE.test(`${d.name} ${d.buff_desc} ${d.debuff_desc}`), false, `Unicode pictograph in ${d.domain_id}`);

    const bKeys = Object.keys(d.buffs || {});
    const dbKeys = Object.keys(d.debuffs || {});
    assert.ok(bKeys.length >= 2 && bKeys.length <= 3, `${d.domain_id} must have 2-3 buffs`);
    assert.ok(dbKeys.length >= 2 && dbKeys.length <= 3, `${d.domain_id} must have 2-3 debuffs`);
    for (const k of bKeys) assert.ok(VALID_BUFFS.has(k), `${d.domain_id} invalid buff key ${k}`);
    for (const k of dbKeys) assert.ok(VALID_DEBUFFS.has(k), `${d.domain_id} invalid debuff key ${k}`);

    const pairSig = `${keySetSig(d.buffs)}::${keySetSig(d.debuffs)}`;
    assert.ok(!existingDomPairSigs.has(pairSig), `${d.domain_id} collides with existing domain signature ${pairSig}`);
    assert.ok(!v30DomPairSigs.has(pairSig), `${d.domain_id} duplicates V30 domain signature ${pairSig}`);
    v30DomPairSigs.add(pairSig);

    if (d.is_unique) {
      assert.equal(d.base_energy, 8, `${d.domain_id} unique base_energy must be 8`);
      assert.equal(d.enemy_active_debuff_pierce, 0.72, `${d.domain_id} unique pierce_pct must be 0.72`);
      assert.equal(d.dao_ap?.scaleFactor, 1.34, `${d.domain_id} unique dao_ap must be 1.34`);
    } else {
      assert.equal(d.base_energy, 7, `${d.domain_id} normal base_energy must be 7`);
      assert.equal(d.enemy_active_debuff_pierce, 0.65, `${d.domain_id} normal pierce_pct must be 0.65`);
      assert.equal(d.dao_ap?.scaleFactor, 1.29, `${d.domain_id} normal dao_ap must be 1.29`);
    }
  }
  for (const el of FIVE_PUBLIC_DOMAIN_ELEMENTS) {
    assert.equal(domElCounts[el], 6, `Expected 6 Linh Vực for ${el}, got ${domElCounts[el]}`);
  }

  // Senses & Realms ranges + global keySetSig uniqueness across ALL public Mythic Senses & Realms
  const allMythicSenses = cat.DIVINE_SENSE_CATALOG.filter((s) => s.rarity_key === 'mythic' && !s.is_exclusive_fuyumi);
  assert.equal(allMythicSenses.length, 64, 'Expected 64 public Mythic Senses (49 + 15)');
  const allSenseKeySigs = new Set();
  for (const s of allMythicSenses) {
    const kSig = keySetSig(s.extra_buffs);
    assert.ok(!allSenseKeySigs.has(kSig), `Duplicate Sense keySetSig ${kSig} on ${s.sense_id}`);
    allSenseKeySigs.add(kSig);
  }
  for (const s of cat.V30_DIVINE_SENSES) {
    assert.notEqual(s.element, 'Hỗn Độn Vực');
    assert.equal(cat.MYTHIC_UNIQUE_SENSE_IDS.has(s.sense_id), s.is_unique);
    assert.ok(cat.DIVINE_SENSE_BY_ID[s.sense_id]);
    assert.equal(EMOJI_PICTOGRAPH_RE.test(`${s.name} ${s.desc}`), false, `Unicode pictograph in ${s.sense_id}`);
    if (s.is_unique) {
      assert.ok(s.bonus_energy >= 6 && s.bonus_energy <= 7, `${s.sense_id} bonus_energy out of 6..7`);
      assert.ok(s.buff_boost_pct >= 0.23 && s.buff_boost_pct <= 0.26, `${s.sense_id} buff_boost_pct out of 0.23..0.26`);
      assert.ok(s.clash_resist_chance >= 0.76 && s.clash_resist_chance <= 0.84, `${s.sense_id} clash_resist_chance out of 0.76..0.84`);
    } else {
      assert.ok(s.bonus_energy >= 5 && s.bonus_energy <= 6, `${s.sense_id} bonus_energy out of 5..6`);
      assert.ok(s.buff_boost_pct >= 0.19 && s.buff_boost_pct <= 0.23, `${s.sense_id} buff_boost_pct out of 0.19..0.23`);
    }
  }

  const allMythicRealms = cat.DIVINE_REALM_CATALOG.filter((r) => r.rarity_key === 'mythic' && !r.is_exclusive_fuyumi);
  assert.equal(allMythicRealms.length, 64, 'Expected 64 public Mythic Realms (49 + 15)');
  const uniqueRealmKeySigs = new Set();
  const normalRealmKeySigs = new Set();
  const v30RealmGlobalSigs = new Set();
  const legacyRealmGlobalSigs = new Set(
    allMythicRealms
      .filter((r) => !String(r.realm_id).startsWith('realm_v30_'))
      .map((r) => keySetSig(r.extra_debuffs)),
  );
  for (const r of allMythicRealms) {
    const kSig = keySetSig(r.extra_debuffs);
    if (r.is_unique) {
      assert.ok(!uniqueRealmKeySigs.has(kSig), `Duplicate Unique Realm keySetSig ${kSig} on ${r.realm_id}`);
      uniqueRealmKeySigs.add(kSig);
    } else {
      assert.ok(!normalRealmKeySigs.has(kSig), `Duplicate Normal Realm keySetSig ${kSig} on ${r.realm_id}`);
      normalRealmKeySigs.add(kSig);
    }
  }
  for (const r of cat.V30_DIVINE_REALMS) {
    assert.notEqual(r.element, 'Hỗn Độn Vực');
    assert.equal(cat.MYTHIC_UNIQUE_REALM_IDS.has(r.realm_id), r.is_unique);
    assert.ok(cat.DIVINE_REALM_BY_ID[r.realm_id]);
    assert.equal(EMOJI_PICTOGRAPH_RE.test(`${r.name} ${r.desc}`), false, `Unicode pictograph in ${r.realm_id}`);
    const kSig = keySetSig(r.extra_debuffs);
    assert.ok(!legacyRealmGlobalSigs.has(kSig), `${r.realm_id} collides globally with legacy realm keySetSig ${kSig}`);
    assert.ok(!v30RealmGlobalSigs.has(kSig), `${r.realm_id} duplicates V30 realm keySetSig ${kSig}`);
    v30RealmGlobalSigs.add(kSig);
    if (r.is_unique) {
      assert.ok(r.debuff_boost_pct >= 0.33 && r.debuff_boost_pct <= 0.36, `${r.realm_id} debuff_boost_pct out of 0.33..0.36`);
    } else {
      assert.ok(r.debuff_boost_pct >= 0.27 && r.debuff_boost_pct <= 0.32, `${r.realm_id} debuff_boost_pct out of 0.27..0.32`);
    }
  }

  // Portable cross-check against Batch 5 manifest JSON when present
  if (fs.existsSync(BATCH5_JSON_PATH)) {
    const batch5 = JSON.parse(fs.readFileSync(BATCH5_JSON_PATH, 'utf8'));
    assert.equal(batch5.items.length, 60);
    for (const spec of batch5.items) {
      const target = spec.id.startsWith('domain_')
        ? cat.DOMAIN_BY_ID[spec.id]
        : (spec.id.startsWith('sense_') ? cat.DIVINE_SENSE_BY_ID[spec.id] : cat.DIVINE_REALM_BY_ID[spec.id]);
      assert.ok(target, `Batch 5 item ${spec.id} missing from catalog`);
      assert.equal(target.name, spec.name_vi, `Name mismatch on ${spec.id}`);
      assert.equal(target.element, spec.element, `Element mismatch on ${spec.id}`);
      assert.equal(`assets/${target.file}`, spec.target_rel_path, `Path mismatch on ${spec.id}`);
      const expectUnique = spec.sub_category.endsWith('_unique');
      assert.equal(target.is_unique, expectUnique, `is_unique mismatch on ${spec.id}`);
    }
  }
});

test('3. +20.0% ± 2.5% mean scaling vs Ver 2.0 baselines & domainEngine.js combineModifierMaps cap expansion (0.45/0.40 -> 0.52/0.48 -> 0.55/0.52 -> 0.60/0.60)', async () => {
  // Baseline Ver 2.0 Unique & Normal averages
  const v20DomU = cat.V20_DOMAINS.filter((d) => d.is_unique);
  const v20DomN = cat.V20_DOMAINS.filter((d) => !d.is_unique);
  const v20SenseU = cat.V20_DIVINE_SENSES.filter((s) => s.is_unique);
  const v20SenseN = cat.V20_DIVINE_SENSES.filter((s) => !s.is_unique);
  const v20RealmU = cat.V20_DIVINE_REALMS.filter((r) => r.is_unique);
  const v20RealmN = cat.V20_DIVINE_REALMS.filter((r) => !r.is_unique);

  const v30DomU = cat.V30_DOMAINS.filter((d) => d.is_unique);
  const v30DomN = cat.V30_DOMAINS.filter((d) => !d.is_unique);
  const v30SenseU = cat.V30_DIVINE_SENSES.filter((s) => s.is_unique);
  const v30SenseN = cat.V30_DIVINE_SENSES.filter((s) => !s.is_unique);
  const v30RealmU = cat.V30_DIVINE_REALMS.filter((r) => r.is_unique);
  const v30RealmN = cat.V30_DIVINE_REALMS.filter((r) => !r.is_unique);

  const ratios = [
    // Linh Vực Unique: pierce, buff modifier sum, debuff modifier sum
    mean(v30DomU, (d) => d.enemy_active_debuff_pierce) / mean(v20DomU, (d) => d.enemy_active_debuff_pierce),
    mean(v30DomU, (d) => sumNumericModifiers(d.buffs)) / mean(v20DomU, (d) => sumNumericModifiers(d.buffs)),
    mean(v30DomU, (d) => sumNumericModifiers(d.debuffs)) / mean(v20DomU, (d) => sumNumericModifiers(d.debuffs)),
    // Linh Vực Normal: pierce, buff modifier sum, debuff modifier sum
    mean(v30DomN, (d) => d.enemy_active_debuff_pierce) / mean(v20DomN, (d) => d.enemy_active_debuff_pierce),
    mean(v30DomN, (d) => sumNumericModifiers(d.buffs)) / mean(v20DomN, (d) => sumNumericModifiers(d.buffs)),
    mean(v30DomN, (d) => sumNumericModifiers(d.debuffs)) / mean(v20DomN, (d) => sumNumericModifiers(d.debuffs)),
    // Thần Thức Unique & Normal
    mean(v30SenseU, (s) => s.bonus_energy) / mean(v20SenseU, (s) => s.bonus_energy),
    mean(v30SenseU, (s) => s.buff_boost_pct) / mean(v20SenseU, (s) => s.buff_boost_pct),
    mean(v30SenseU, (s) => s.clash_resist_chance) / mean(v20SenseU, (s) => s.clash_resist_chance),
    mean(v30SenseU, (s) => sumNumericModifiers(s.extra_buffs)) / mean(v20SenseU, (s) => sumNumericModifiers(s.extra_buffs)),
    mean(v30SenseN, (s) => s.bonus_energy) / mean(v20SenseN, (s) => s.bonus_energy),
    mean(v30SenseN, (s) => s.buff_boost_pct) / mean(v20SenseN, (s) => s.buff_boost_pct),
    mean(v30SenseN, (s) => sumNumericModifiers(s.extra_buffs)) / mean(v20SenseN, (s) => sumNumericModifiers(s.extra_buffs)),
    // Thần Cảnh Unique & Normal
    mean(v30RealmU, (r) => r.debuff_boost_pct) / mean(v20RealmU, (r) => r.debuff_boost_pct),
    mean(v30RealmU, (r) => sumNumericModifiers(r.extra_debuffs)) / mean(v20RealmU, (r) => sumNumericModifiers(r.extra_debuffs)),
    mean(v30RealmN, (r) => r.debuff_boost_pct) / mean(v20RealmN, (r) => r.debuff_boost_pct),
    mean(v30RealmN, (r) => sumNumericModifiers(r.extra_debuffs)) / mean(v20RealmN, (r) => sumNumericModifiers(r.extra_debuffs)),
  ];

  const overallRatio = mean(ratios);
  assert.ok(
    overallRatio >= 1.175 && overallRatio <= 1.225,
    `Overall V30 domain power ratio must be +20.0% ± 2.5% (1.175..1.225), got ${overallRatio.toFixed(4)} (${ratios.map((r) => r.toFixed(3)).join(', ')})`,
  );

  // Direct combineModifierMaps tier caps
  const highMap = { defPiercePct: 0.70, shieldPiercePct: 0.70 };
  const legacyCaps = combineModifierMaps(highMap, {}, 1.0, 1.0, {});
  assert.equal(legacyCaps.defPiercePct, 0.45, 'Legacy default defPiercePct cap remains 0.45');
  assert.equal(legacyCaps.shieldPiercePct, 0.40, 'Legacy default shieldPiercePct cap remains 0.40');

  const v30Caps = combineModifierMaps(highMap, {}, 1.0, 1.0, { isV30PlusDomain: true });
  assert.equal(v30Caps.defPiercePct, 0.52, 'V3.0 domain defPiercePct cap lifts to 0.52');
  assert.equal(v30Caps.shieldPiercePct, 0.48, 'V3.0 domain shieldPiercePct cap lifts to 0.48');

  const cuuCucCaps = combineModifierMaps(highMap, {}, 1.0, 1.0, { isCuuCucDomain: true });
  assert.equal(cuuCucCaps.defPiercePct, 0.55, 'Cứu Cực domain defPiercePct cap lifts to 0.55');
  assert.equal(cuuCucCaps.shieldPiercePct, 0.52, 'Cứu Cực domain shieldPiercePct cap lifts to 0.52');

  const fuyumiCaps = combineModifierMaps(highMap, {}, 1.0, 1.0, { isExclusiveFuyumi: true, isCuuCucDomain: true, isV30PlusDomain: true });
  assert.equal(fuyumiCaps.defPiercePct, 0.60, 'Fuyumi exclusive defPiercePct remains supreme at 0.60');
  assert.equal(fuyumiCaps.shieldPiercePct, 0.60, 'Fuyumi exclusive shieldPiercePct remains supreme at 0.60');

  // Live resolveSideModifiers: V30 defPierce + shieldPierce domain + V30 sense MUST exceed legacy 0.45/0.40 clip!
  const v30DefDomain = cat.V30_DOMAINS.find((d) => Number(d.buffs?.defPiercePct || 0) >= 0.40);
  const v30ShDomain = cat.V30_DOMAINS.find((d) => Number(d.buffs?.shieldPiercePct || 0) >= 0.39);
  const v30Sense = cat.V30_DIVINE_SENSES.find((s) => s.is_unique);
  assert.ok(v30DefDomain, 'Expected at least one V30 domain with high defPiercePct');
  assert.ok(v30ShDomain, 'Expected at least one V30 domain with high shieldPiercePct');

  const sideDef = createDomainCombatSide({
    maxHp: 20000,
    domainLoadout: { domain: v30DefDomain, sense: v30Sense, realm: cat.V30_DIVINE_REALMS[0] },
  });
  sideDef.activated = true;
  const modDef = resolveSideModifiers(sideDef, { hasDomain: false });
  assert.ok(modDef.buffs.defPiercePct > 0.45 && modDef.buffs.defPiercePct <= 0.52,
    `Expected V30 domain defPiercePct in (0.45, 0.52], got ${modDef.buffs.defPiercePct}`);

  const sideSh = createDomainCombatSide({
    maxHp: 20000,
    domainLoadout: { domain: v30ShDomain, sense: v30Sense, realm: cat.V30_DIVINE_REALMS[0] },
  });
  sideSh.activated = true;
  const modSh = resolveSideModifiers(sideSh, { hasDomain: false });
  assert.ok(modSh.buffs.shieldPiercePct > 0.40 && modSh.buffs.shieldPiercePct <= 0.48,
    `Expected V30 domain shieldPiercePct in (0.40, 0.48], got ${modSh.buffs.shieldPiercePct}`);

  // Simulated Task 9 Huyết Vực Cứu Cực reaches 0.55 / 0.52 via resolveSideModifiers
  const fakeCuuCucDomain = {
    domain_id: 'domain_cuu_cuc_huyet_vuc_test',
    name: '« Huyết Vực Cứu Cực »',
    element: 'Minh Vực',
    rarity_key: 'cuu_cuc',
    is_cuu_cuc_domain: true,
    base_energy: 10,
    enemy_active_debuff_pierce: 0.85,
    buffs: { defPiercePct: 0.60, shieldPiercePct: 0.60 },
    debuffs: { defReductionPct: 0.40 },
  };
  const sideCC = createDomainCombatSide({ maxHp: 20000, domainLoadout: { domain: fakeCuuCucDomain } });
  sideCC.activated = true;
  const modCC = resolveSideModifiers(sideCC, { hasDomain: false });
  assert.equal(modCC.buffs.defPiercePct, 0.55);
  assert.equal(modCC.buffs.shieldPiercePct, 0.52);

  // Live 1v1 & 3v3 combat with V30 Domain + Sense + Realm loadout (0 NaN)
  const domBattle1v1 = await simulateBattle(
    {
      user_id: 'v30d_a',
      level: 90,
      pet: { pet_type: 'bach_ho', level: 90, star: 5, base_atk: 1200, base_def: 800, base_spd: 800 },
      domain_loadout: {
        domain: cat.DOMAIN_BY_ID.domain_v30_u_1,
        sense: cat.DIVINE_SENSE_BY_ID.sense_v30_u_1,
        realm: cat.DIVINE_REALM_BY_ID.realm_v30_u_1,
      },
    },
    {
      user_id: 'v30d_b',
      level: 90,
      pet: { pet_type: 'huyen_vu', level: 90, star: 5, base_atk: 900, base_def: 1000, base_spd: 600 },
      domain_loadout: {
        domain: cat.DOMAIN_BY_ID.domain_v30_n_2,
        sense: cat.DIVINE_SENSE_BY_ID.sense_v30_n_1,
        realm: cat.DIVINE_REALM_BY_ID.realm_v30_n_1,
      },
    },
    { maxTurns: 10, seed: 309, preRender: false },
  );
  assert.ok(domBattle1v1.winner && Number.isFinite(domBattle1v1.finalHp.attacker) && Number.isFinite(domBattle1v1.finalHp.defender));
});

test('4. Ver 3.0 /updates Changelog & atomic Ack Gift (50,000 LT + 5 tower_reset_card + 5 team_tower_reset_card + 1 tournament_reset_card)', async () => {
  assert.equal(LATEST_VERSION, '3.0');
  assert.equal(CURRENT_UPDATE_VERSION, '3.0');
  assert.ok(V30_CHANGELOG && V30_CHANGELOG.version === '3.0');
  assert.equal(CHANGELOGS[0]?.version, '3.0');
  assert.equal(CHANGELOG_BY_VERSION['3.0']?.version, '3.0');

  const bundleFromLog = getUpdateAckBundle('3.0');
  const bundleResolved = resolveUpdateAckBundle('3.0');
  assert.ok(V30_UPDATE_GIFT_BUNDLE);
  assert.equal(bundleFromLog.linh_thach, 50000);
  assert.equal(bundleResolved.linh_thach, 50000);

  const byItemId = Object.fromEntries(bundleResolved.items.map((it) => [it.item_id, it]));
  assert.equal(bundleResolved.items.length, 3);
  assert.equal(byItemId.tower_reset_card?.quantity, 5);
  assert.equal(byItemId.tower_reset_card?.ignore_cap, true);
  assert.equal(byItemId.team_tower_reset_card?.quantity, 5);
  assert.equal(byItemId.team_tower_reset_card?.ignore_cap, true);
  assert.equal(byItemId.tournament_reset_card?.quantity, 1);
  assert.equal(byItemId.tournament_reset_card?.ignore_cap, true);

  // Verify changelog pages have zero raw Windows Unicode pictographs & clean Discord embed formatting
  const p1 = getChangelogPayload('3.0', 1);
  assert.equal(p1.success, true);
  assert.equal(p1.version, '3.0');
  assert.equal(p1.ack_reward_lt, 50000);
  for (let p = 1; p <= p1.total_pages; p += 1) {
    const pl = getChangelogPayload('3.0', p);
    assert.equal(EMOJI_PICTOGRAPH_RE.test(`${pl.title}\n${pl.description}`), false, `Unicode pictograph in V30_CHANGELOG page ${p}`);
    assert.equal(/\u00A0{4}↳/u.test(pl.description), false, `2-level ↳ nesting found in V30_CHANGELOG page ${p}`);
  }

  // Atomic once-per-user grant via acknowledgeUpdate (including concurrent calls & cap-bypass!)
  const now = new Date('2026-12-17T10:00:00+07:00');
  const eligibleUid = '757091869183311873'; // old snowflake > 30 days
  const lowLvUid = '757091869183311874';
  __resetUpdateGateTestStore({
    [eligibleUid]: {
      level: 50,
      linh_thach: 12000,
      last_seen_update_version: '2.8',
      last_active: now.toISOString(),
      updated_at: now.toISOString(),
      inventory: {
        tower_reset_card: 15, // already at max_stack 15 -> gift must ignore cap!
        team_tower_reset_card: 10, // already at max_stack 10 -> gift must ignore cap!
        tournament_reset_card: 10, // already at max_stack 10 -> gift must ignore cap!
      },
    },
    [lowLvUid]: {
      level: 5,
      linh_thach: 1000,
      last_seen_update_version: '2.8',
      last_active: now.toISOString(),
      updated_at: now.toISOString(),
      inventory: {},
    },
  });

  try {
    const [ackA, ackB] = await Promise.all([
      acknowledgeUpdate(eligibleUid, { version: '3.0', now }),
      acknowledgeUpdate(eligibleUid, { version: '3.0', now }),
    ]);

    const first = ackA.already_acknowledged ? ackB : ackA;
    const second = ackA.already_acknowledged ? ackA : ackB;

    assert.equal(first.success, true);
    assert.equal(first.already_acknowledged, false);
    assert.equal(first.acknowledged_version, '3.0');
    assert.equal(first.granted_lt, 50000);
    assert.equal(first.linh_thach, 62000);
    assert.equal(first.granted_items.length, 3);
    assert.equal(EMOJI_PICTOGRAPH_RE.test(`${first.title}\n${first.message}`), false, 'Ack response must contain 0 Unicode pictographs');

    assert.equal(second.success, true);
    assert.equal(second.already_acknowledged, true);
    assert.equal(second.granted_lt, 0);
    assert.deepEqual(second.granted_items, []);

    const st = __getUpdateGateTestState(eligibleUid);
    assert.equal(st.user.linh_thach, 62000);
    assert.equal(st.user.last_seen_update_version, '3.0');
    assert.equal(st.inventory.tower_reset_card, 20, '5 tower_reset_card granted ignoring max_stack');
    assert.equal(st.inventory.team_tower_reset_card, 15, '5 team_tower_reset_card granted ignoring max_stack');
    assert.equal(st.inventory.tournament_reset_card, 11, '1 tournament_reset_card granted ignoring max_stack');

    // Anti-clone ineligible user still unlocks gameplay cleanly with 0 payout
    const lowAck = await acknowledgeUpdate(lowLvUid, { version: '3.0', now });
    assert.equal(lowAck.success, true);
    assert.equal(lowAck.gift_eligible, false);
    assert.equal(lowAck.granted_lt, 0);
    assert.deepEqual(lowAck.granted_items, []);
    const lowSt = __getUpdateGateTestState(lowLvUid);
    assert.equal(lowSt.user.last_seen_update_version, '3.0');
    assert.equal(lowSt.user.linh_thach, 1000);

    // checkUpdateGate surfaces v3.0 gate with 50,000 LT & 0 raw Unicode pictographs for a v2.8 user
    const mockDbForGate = {
      from() {
        return {
          select() { return this; },
          eq() { return this; },
          async maybeSingle() { return { data: { last_seen_update_version: '2.8' }, error: null }; },
        };
      },
    };
    const gateRes = await checkUpdateGate('757091869183311879', { supabase: mockDbForGate });
    assert.equal(gateRes.blocked, true);
    assert.equal(gateRes.latest_version, '3.0');
    assert.equal(gateRes.ack_reward_lt, 50000);
    assert.equal(EMOJI_PICTOGRAPH_RE.test(`${gateRes.payload.title}\n${gateRes.payload.description}\n${gateRes.payload.update_description}`), false);
  } finally {
    __resetUpdateGateTestStore(null);
  }
});
