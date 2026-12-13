/**
 * tests/tier1-features/v2-0-catalog-evolution.test.js
 * Ver 2.0 Phase 2B Comprehensive Verification:
 * 1. Exact Catalog counts, element/role splits, base_power bands, species_tags, stat_mult ranges, and ZERO blanket DoT shield-pierce on beasts/weapons.
 * 2. upgradeHonNguyenUltimateDef() purity, cooldown floor >= 3, softened trigger, x1.10 capped potency, and matching (CD X).
 * 3. statsCompiler, v13HaxRegistry & emojiHelper wiring for evolved weapons, V20 pets & Hon Nguyen forms.
 * 4. Evolution endpoints & services: craftChanThanBinhTinh, evolveWeapon, evolveHonNguyen (fail preserves stones/crystals, Fuyumi Lv.99 exception).
 * 5. All 3 Hon Nguyen Dao Tinh & Binh Manh sources: Dungeon F8-F12 & F12 Boss (miniboss >= 3, 3/4/5%, 1/week, pity 15), Tower F500 + claimTower500VeteranBonus, Special Shop 180 TT / 14d cooldown / Lv.80 & Chan Than pet gate.
 * 6. Express HTTP endpoint registration & BotGhost HTTP 200 contract checks.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import * as cat from '../../src/data/catalog.js';
import { V13_PET_HAX, V13_EQUIP_HAX, V20_EVOLVED_WEAPON_HAX, getCombatantV13HaxList } from '../../src/services/battleEngine/v13HaxRegistry.js';
import { compileCombatant } from '../../src/services/battleEngine/statsCompiler.js';
import { evaluateTargetDodgePhase } from '../../src/services/battleEngine/haxEngine.js';
import { simulateBattle } from '../../src/services/battleEngine/battleService.js';
import { simulateTeamBattle } from '../../src/services/battleEngine/teamBattleService.js';
import { DOMAIN_MODIFIER_KEYS } from '../../src/services/battleEngine/domainEngine.js';
import { equipEmojiKey, petEmojiKey } from '../../src/config/emojiHelper.js';
import {
  __resetEvolutionTestStore,
  __getEvolutionTestState,
  craftChanThanBinhTinh,
  evolveWeapon,
  evolveHonNguyen,
  CRAFT_BINH_TINH_SHARDS,
  CRAFT_BINH_TINH_LT,
  WEAPON_EVO_LT_COST,
  HON_NGUYEN_LT_COST,
} from '../../src/services/evolutionService.js';
import {
  __resetDungeonTestStore,
  __getDungeonTestState,
  chooseDungeonDoor,
} from '../../src/services/dungeonService.js';
import {
  __resetQuestTestStore,
  __getQuestTestState,
  TOWER_MILESTONE_BONUSES,
  claimTower500VeteranBonus,
} from '../../src/services/questService.js';
import {
  __resetSpecialShopTestStore,
  __getSpecialShopTestState,
  getSpecialShopCatalog,
  buySpecialShopItem,
} from '../../src/services/specialShopService.js';
import { createTestServer } from '../helpers/testServer.js';
import { markUserAckedInCache, clearUpdateGateCache } from '../../src/services/updateGateService.js';

const ELEMENTS_10 = ['Kim', 'Mộc', 'Thủy', 'Hỏa', 'Thổ', 'Lôi', 'Quang', 'Ám', 'Hư Không', 'Hỗn Độn'];
const EMOJI_RE = /\p{Extended_Pictographic}/u;

test('1. Ver 2.0 Catalog Totals, Element/Role Splits, Power Bands, Species Tags & Clean Text', () => {
  assert.equal(cat.PET_CATALOG.length, 231);
  assert.equal(cat.V20_UNIQUE_PETS.length, 50);
  assert.equal(cat.V20_UNIQUE_KEMO_PETS.length, 20);
  assert.equal(cat.V20_UNIQUE_BEAST_PETS.length, 30);
  assert.equal(cat.V20_MYTHIC_PETS.length, 30);

  assert.equal(cat.V18_BOND_AVATAR_FRAMES.length, 91);
  assert.equal(cat.V20_HON_NGUYEN_AVATAR_FRAMES.length, 31);
  assert.equal(cat.V20_HON_NGUYEN_BACKGROUNDS.length, 31);
  assert.equal(cat.V20_MERCHANT_AVATAR_FRAMES.length, 3);
  assert.equal(cat.AVATAR_FRAMES.length, 157); // 124 + 31 Hon Nguyen frames + 1 v22 F300 + 1 v22 Sea Boss frame

  assert.equal(cat.EQUIPMENT_CATALOG.length, 304);
  assert.equal(cat.V20_MYTHIC_WEAPONS.length, 30);
  assert.equal(cat.V20_NEW_CHAN_THAN_WEAPONS.length, 10);
  assert.equal(cat.V20_NEW_EQUIPMENT.length, 40);
  assert.equal(Object.keys(cat.V20_WEAPON_EVOLUTIONS).length, 30);
  assert.equal(Object.keys(cat.V20_EVOLVED_WEAPON_HAX).length, 30);

  assert.equal(cat.DOMAIN_CATALOG.length, 86);
  assert.equal(cat.DIVINE_SENSE_CATALOG.length, 59);
  assert.equal(cat.DIVINE_REALM_CATALOG.length, 59);
  assert.equal(cat.V20_DOMAINS.length, 20);
  assert.equal(cat.V20_DIVINE_SENSES.length, 10);
  assert.equal(cat.V20_DIVINE_REALMS.length, 10);

  assert.equal(Object.keys(cat.ALL_PET_EVOLUTIONS).length, 90);
  assert.equal(Object.keys(cat.V20_PET_EVOLUTIONS).length, 50);
  assert.equal(Object.keys(cat.V20_PET_ULTIMATES).length, 50);
  assert.equal(Object.keys(cat.V20_HON_NGUYEN_EVOLUTIONS).length, 30);
  assert.equal(Object.keys(cat.ALL_V20_HON_NGUYEN_BY_PET).length, 31);
  assert.equal(cat.V20_STONES.length, 3);

  for (const s of cat.V20_STONES) {
    assert.ok(cat.ALL_CONSUMABLE_BY_ID[s.item_id], `Missing stone ${s.item_id} in ALL_CONSUMABLE_BY_ID`);
  }

  // Element splits (2 Kemo / 3 Unique Beast / 3 Mythic per element)
  for (const el of ELEMENTS_10) {
    assert.equal(cat.V20_UNIQUE_KEMO_PETS.filter((p) => p.element === el).length, 2, `Kemo count wrong for ${el}`);
    assert.equal(cat.V20_UNIQUE_BEAST_PETS.filter((p) => p.element === el).length, 3, `Beast count wrong for ${el}`);
    assert.equal(cat.V20_MYTHIC_PETS.filter((p) => p.element === el).length, 3, `Mythic count wrong for ${el}`);
  }

  // Kemo power 4,650-4,760 & Evo mult 1.34-1.38
  for (const k of cat.V20_UNIQUE_KEMO_PETS) {
    assert.equal(k.is_kemonomimi, true);
    assert.equal(k.is_unique, true);
    assert.ok(k.species_tag, `${k.pet_type} missing species_tag`);
    assert.ok(k.base_power >= 4650 && k.base_power <= 4760, `${k.pet_type} power ${k.base_power} out of [4650, 4760]`);
    const ev = cat.V20_PET_EVOLUTIONS[k.pet_type];
    assert.ok(ev, `${k.pet_type} missing V20_PET_EVOLUTIONS`);
    for (const axis of ['atk', 'def', 'spd', 'hp']) {
      assert.ok(ev.stat_mult[axis] >= 1.34 && ev.stat_mult[axis] <= 1.38, `${k.pet_type}.${axis} mult out of [1.34, 1.38]`);
    }
    assert.ok(cat.AVATAR_FRAMES.some((f) => f.frame_id === `frame_bond_${k.pet_type}`), `Missing bond frame for ${k.pet_type}`);
  }

  // Unique Beast power 3,720-4,030 & Evo mult 1.28-1.34 & NO shield-piercing DoT
  for (const b of cat.V20_UNIQUE_BEAST_PETS) {
    assert.equal(b.is_kemonomimi, false);
    assert.equal(b.is_unique, true);
    assert.ok(b.species_tag && b.species_tag !== 'kemonomimi', `${b.pet_type} missing beast species_tag`);
    assert.ok(b.base_power >= 3720 && b.base_power <= 4030, `${b.pet_type} power ${b.base_power} out of [3720, 4030]`);
    const ev = cat.V20_PET_EVOLUTIONS[b.pet_type];
    assert.ok(ev, `${b.pet_type} missing V20_PET_EVOLUTIONS`);
    for (const axis of ['atk', 'def', 'spd', 'hp']) {
      assert.ok(ev.stat_mult[axis] >= 1.28 && ev.stat_mult[axis] <= 1.34, `${b.pet_type}.${axis} mult out of [1.28, 1.34]`);
    }
    const hx = V13_PET_HAX[b.pet_type];
    assert.notEqual(hx.burnIgnoresShield, true, `${b.pet_type} cannot have burnIgnoresShield: true`);
    if (hx.poisonPct) assert.equal(hx.poisonIgnoresShield, false, `${b.pet_type} poison must be blocked by shield`);
    const uEf = ev.ultimate?.effect || {};
    assert.notEqual(uEf.burnIgnoresShield, true, `${b.pet_type} ult cannot pierce shield with DoT`);
    assert.equal(uEf.poisonPct, undefined, `${b.pet_type} ult cannot apply shield-piercing poisonPct`);
    assert.equal(uEf.bleedPct, undefined, `${b.pet_type} ult cannot apply shield-piercing bleedPct`);
    assert.ok(cat.AVATAR_FRAMES.some((f) => f.frame_id === `frame_bond_${b.pet_type}`), `Missing bond frame for ${b.pet_type}`);
  }

  // Mythic Pet power 3,320-3,520
  for (const mp of cat.V20_MYTHIC_PETS) {
    assert.equal(mp.is_unique, false);
    assert.equal(mp.is_kemonomimi, false);
    assert.ok(mp.species_tag, `${mp.pet_type} missing species_tag`);
    assert.ok(mp.base_power >= 3320 && mp.base_power <= 3520, `${mp.pet_type} power ${mp.base_power} out of [3320, 3520]`);
    const hx = V13_PET_HAX[mp.pet_type];
    assert.notEqual(hx.burnIgnoresShield, true);
    if (hx.poisonPct) assert.equal(hx.poisonIgnoresShield, false);
  }

  // Mythic Weapons & New CT Weapons constraints + normalized weapon_unique_14 / weapon_unique_16
  for (const w of cat.V20_MYTHIC_WEAPONS) {
    assert.equal(w.is_unique, false);
    assert.ok(w.bonus_atk >= 655 && w.bonus_atk <= 715, `${w.item_id} atk ${w.bonus_atk}`);
    const hx = V13_EQUIP_HAX[w.item_id];
    assert.notEqual(hx.burnIgnoresShield, true);
    assert.ok((hx.shieldPiercePct || 0) <= 0.42);
  }
  for (const w of cat.V20_NEW_CHAN_THAN_WEAPONS) {
    assert.equal(w.is_unique, true);
    assert.ok(w.bonus_atk >= 855 && w.bonus_atk <= 875, `${w.item_id} base atk ${w.bonus_atk}`);
    const ev = cat.V20_WEAPON_EVOLUTIONS[w.item_id];
    const evAtk = Math.round(w.bonus_atk * ev.stat_mult.atk);
    assert.ok(evAtk >= 1080 && evAtk <= 1140, `${w.item_id} evolved atk ${evAtk} out of [1080, 1140]`);
    assert.ok((V13_EQUIP_HAX[w.item_id]?.shieldPiercePct || 0) <= 0.42);
    assert.ok((V20_EVOLVED_WEAPON_HAX[w.item_id]?.shieldPiercePct || 0) <= 0.42);
    assert.notEqual(V13_EQUIP_HAX[w.item_id]?.burnIgnoresShield, true);
    assert.notEqual(V20_EVOLVED_WEAPON_HAX[w.item_id]?.burnIgnoresShield, true);
  }
  assert.ok(cat.EQUIPMENT_BY_ID.weapon_unique_14.hax_skill.includes('Bắc Hải'), 'weapon_unique_14 hax_skill normalized');
  assert.ok(cat.EQUIPMENT_BY_ID.weapon_unique_16.hax_skill.includes('Cửu Tiêu Lôi Đình'), 'weapon_unique_16 hax_skill normalized');

  // 20 V20 Linh Vuc split: 5 Tran, 5 Kiem, 4 Thanh, 3 Huyen, 3 Minh
  const domByEl = Object.fromEntries(['Trận Vực', 'Kiếm Vực', 'Thánh Vực', 'Huyễn Vực', 'Minh Vực'].map((e) => [e, 0]));
  for (const d of cat.V20_DOMAINS) {
    domByEl[d.element] = (domByEl[d.element] || 0) + 1;
    for (const k of Object.keys(d.buffs || {})) assert.ok(DOMAIN_MODIFIER_KEYS.buffs.includes(k));
    for (const k of Object.keys(d.debuffs || {})) assert.ok(DOMAIN_MODIFIER_KEYS.debuffs.includes(k));
  }
  assert.deepEqual(domByEl, { 'Trận Vực': 5, 'Kiếm Vực': 5, 'Thánh Vực': 4, 'Huyễn Vực': 3, 'Minh Vực': 3 });

  // Kemo 4/5/4/4/3 & Mythic Weapon 8/8/6/4/4 role splits
  const kemoRoleCounts = {};
  for (const k of cat.V20_UNIQUE_KEMO_PETS) {
    kemoRoleCounts[k.role] = (kemoRoleCounts[k.role] || 0) + 1;
  }
  assert.deepEqual(kemoRoleCounts, {
    elite_dot: 4,
    shield_def: 5,
    pure_dmg_crit: 4,
    evasion_reflect: 4,
    effect: 3,
  });

  const wpnRoleCounts = {};
  for (const w of cat.V20_MYTHIC_WEAPONS) {
    wpnRoleCounts[w.role] = (wpnRoleCounts[w.role] || 0) + 1;
  }
  assert.deepEqual(wpnRoleCounts, {
    def_shield: 8,
    pure_crit: 8,
    effect: 6,
    evasion_spd: 4,
    normal_dot: 4,
  });

  // V20_WEAPON_EVOLUTIONS & V20_HON_NGUYEN_EVOLUTIONS stat bounds + 0 duplicate domain signatures
  for (const [id, ev] of Object.entries(cat.V20_WEAPON_EVOLUTIONS)) {
    assert.ok(ev.stat_mult.atk >= 1.24 && ev.stat_mult.atk <= 1.30, `${id} atk mult ${ev.stat_mult.atk}`);
    assert.ok(ev.stat_mult.def >= 1.25 && ev.stat_mult.def <= 1.35, `${id} def mult ${ev.stat_mult.def}`);
    assert.ok(ev.stat_mult.spd >= 1.18 && ev.stat_mult.spd <= 1.25, `${id} spd mult ${ev.stat_mult.spd}`);
  }
  for (const [pt, hn] of Object.entries(cat.V20_HON_NGUYEN_EVOLUTIONS)) {
    for (const axis of ['atk', 'def', 'spd']) {
      assert.ok(hn.stat_mult[axis] >= 1.42 && hn.stat_mult[axis] <= 1.48, `${pt} hn.${axis} mult ${hn.stat_mult[axis]}`);
    }
    assert.equal(hn.hp_mult, 1.28, `${pt} hn hp_mult`);
  }

  const domSig = (x) => JSON.stringify({
    b: Object.entries(x.buffs || x.extra_buffs || {}).sort(),
    d: Object.entries(x.debuffs || x.extra_debuffs || {}).sort(),
    bp: x.buff_boost_pct || 0,
    dp: x.debuff_boost_pct || 0,
  });
  const allNewDomains = [...cat.V20_DOMAINS, ...cat.V20_DIVINE_SENSES, ...cat.V20_DIVINE_REALMS];
  const newDomainIds = new Set(allNewDomains.map((x) => x.domain_id || x.sense_id || x.realm_id));
  assert.equal(new Set(allNewDomains.map(domSig)).size, 40, 'All 40 new domains/senses/realms must have unique signatures');
  const preDomainSigs = new Set(
    [...cat.DOMAIN_CATALOG, ...cat.DIVINE_SENSE_CATALOG, ...cat.DIVINE_REALM_CATALOG]
      .filter((x) => !newDomainIds.has(x.domain_id || x.sense_id || x.realm_id))
      .map(domSig),
  );
  for (const d of allNewDomains) {
    assert.equal(preDomainSigs.has(domSig(d)), false, `Duplicate domain signature with pre-V2.0: ${d.domain_id || d.sense_id || d.realm_id}`);
  }

  // CRAFT_BINH_TINH_SHARDS = 3 & description consistency fixes
  assert.equal(CRAFT_BINH_TINH_SHARDS, 3);
  assert.ok(cat.ALL_CONSUMABLE_BY_ID.chan_than_binh_tinh.description.includes('3 Mảnh'));
  assert.ok(cat.ALL_CONSUMABLE_BY_ID.chan_than_binh_manh.description.includes('3 Mảnh'));
  assert.equal(V13_PET_HAX.luu_ly_tinh_nga_co.onDodgeAtkBuffMax, 0.36);
  assert.ok(cat.PET_BY_TYPE.luu_ly_tinh_nga_co.hax_description.includes('+36% ATK'));
  assert.ok(cat.PET_BY_TYPE.xich_nhat_kim_o_nu.hax_description.includes('+25% Kháng DoT'));
  assert.ok(cat.EQUIPMENT_BY_ID.weapon_v20_ct_hondon.hax_description.includes('10% ATK ST Chuẩn'));
  assert.equal(cat.RARITY_TIERS.hon_nguyen.label, 'Tối Thượng Hồn Nguyên');
  assert.equal(cat.formatRarityLabel('Tối Thượng Hồn Nguyên'), 'Tối Thượng Hồn Nguyên');
  assert.equal(cat.resolveEntityDisplayRarityKey(cat.PET_BY_TYPE.linh_tieu_ngan_hac_co, true, true), 'hon_nguyen');

  // Zero Windows Unicode emojis in v20ExpansionCatalog.js
  const raw = fs.readFileSync(new URL('../../src/data/v20ExpansionCatalog.js', import.meta.url), 'utf8');
  assert.equal(EMOJI_RE.test(raw), false, 'v20ExpansionCatalog.js must contain zero Unicode emojis');
  assert.equal(raw.includes('\u2194'), false, 'v20ExpansionCatalog.js must not contain U+2194 arrow');
});

test('2. upgradeHonNguyenUltimateDef purity, CD >= 3, softened trigger, capped potency & statsCompiler/HAX wiring', async () => {
  const orig = cat.ALL_PET_EVOLUTIONS.hong_mong_cuu_vy_tien.ultimate;
  const origSnapshot = JSON.stringify(orig);
  const up = cat.upgradeHonNguyenUltimateDef(orig);
  assert.equal(JSON.stringify(orig), origSnapshot, 'upgradeHonNguyenUltimateDef must not mutate input');
  assert.ok(up.cooldownTurns >= 3 && up.cooldownTurns <= orig.cooldownTurns);
  assert.ok(up.name.includes('(Hồn Nguyên)'));
  for (const petType of Object.keys(cat.ALL_V20_HON_NGUYEN_BY_PET)) {
    const rawUlt = petType === 'cuu_vi_hong_ho' ? cat.FUYUMI_SUPREME_EVOLUTION.ultimate : cat.ALL_PET_EVOLUTIONS[petType].ultimate;
    const upgraded = cat.upgradeHonNguyenUltimateDef(rawUlt);
    assert.ok(upgraded.cooldownTurns >= 3 && upgraded.cooldownTurns <= rawUlt.cooldownTurns);
    const cdMatch = upgraded.desc.match(/\bCD\s+(\d+)\b/i);
    assert.ok(cdMatch, `${petType} HN desc missing CD`);
    assert.equal(Number(cdMatch[1]), upgraded.cooldownTurns, `${petType} HN CD text mismatch`);
  }
  const m = up.desc.match(/\(CD\s+(\d+)\)/i);
  assert.equal(Number(m[1]), up.cooldownTurns);

  // Evolved weapon + Hon Nguyen compileCombatant + getCombatantV13HaxList
  const c = await compileCombatant({
    user_id: 'u_test_hn_compile',
    username: 'HnTester',
    level: 100,
    pet: {
      pet_type: 'linh_tieu_ngan_hac_co',
      level: 100,
      star: 10,
      is_evolved: true,
      is_hon_nguyen: true,
      affection_points: 12000,
      affection_tier: 10,
    },
    equipment: {
      weapon: { item_id: 'weapon_v20_ct_kim', enchant_grade: 'S', is_evolved: true },
    },
  });
  assert.equal(c.petName, 'Linh Tiêu - Thái Bạch Kiếm Hạc Thánh Nữ');
  assert.equal(c.isHonNguyen, true);
  assert.equal(c.petRarity, 'Tối Thượng Hồn Nguyên');
  assert.ok(c.ultimateDef.name.includes('(Hồn Nguyên)'));
  assert.ok(c.equipment.weapon.item_name.includes('Chân Thần'));
  assert.ok(c.equipment.weapon.bonus_atk > cat.EQUIPMENT_BY_ID.weapon_v20_ct_kim.bonus_atk * 1.2);
  const haxList = getCombatantV13HaxList(c);
  const wEntry = haxList.find((x) => x.id === 'weapon_v20_ct_kim');
  assert.equal(wEntry.label, cat.V20_WEAPON_EVOLUTIONS.weapon_v20_ct_kim.hax_skill);

  // emojiHelper signatures
  assert.equal(typeof equipEmojiKey('weapon_unique_1', false), 'string');
  assert.equal(petEmojiKey('cuu_vi_hong_ho', false), 'cuu_vi_hong_ho_evo');
  assert.equal(petEmojiKey('cuu_vi_hong_ho', true), 'cuu_vi_hong_ho_evo');
  assert.ok(petEmojiKey('cuu_vi_hong_ho', true, true).length > 0);
  assert.equal(cat.upgradeHonNguyenUltimateDef(up), up, 'upgradeHonNguyenUltimateDef must be idempotent');

  // Live combat smoke checks: luu_ly_tinh_nga_co 0.36 cumulative dodge ATK cap & weapon_v20_ct_loi dodgeIgnore in 1v1 and 3v3
  const dodgeTarget = await compileCombatant({
    user_id: 'u_dodge_moth',
    username: 'DodgeMoth',
    level: 100,
    pet: { pet_type: 'luu_ly_tinh_nga_co', level: 100, star: 10, atk: 10000, def: 4000, spd: 5000 },
  });
  const dummyActor = await compileCombatant({
    user_id: 'u_dummy_atk',
    username: 'DummyAtk',
    level: 100,
    pet: { pet_type: 'linh_tieu_ngan_hac_co', level: 100, star: 10, atk: 10000, def: 4000, spd: 4000 },
  });
  const baseMothAtk = dodgeTarget.atk;
  for (let i = 0; i < 6; i += 1) {
    const dRes = evaluateTargetDodgePhase(dummyActor, dodgeTarget, () => 0.05, { turnNumber: i + 1, checkGuaranteedDodge: false });
    assert.equal(dRes?.isDodged, true, 'luu_ly_tinh_nga_co must dodge at rng=0.05');
  }
  assert.ok(dodgeTarget.state._dodgeAtkSum <= 0.36 + 1e-9, `onDodgeAtkBuffMax must cap at 0.36 (got ${dodgeTarget.state._dodgeAtkSum})`);
  assert.ok(dodgeTarget.atk <= Math.round(baseMothAtk * 1.45), `ATK growth must stop at 4 stacks (got ${dodgeTarget.atk} vs ${baseMothAtk})`);

  const loiAttacker = await compileCombatant({
    user_id: 'u_loi_1v1',
    username: 'LoiEvo',
    level: 100,
    pet: { pet_type: 'linh_tieu_ngan_hac_co', level: 100, star: 10, atk: 12000, def: 4000, spd: 6000 },
    equipment: { weapon: { item_id: 'weapon_v20_ct_loi', enchant_grade: 'S', is_evolved: true } },
  });
  // luu_ly_tinh_nga_co has 22% dodge: with 0.50 dodgeIgnore => 11% effective dodge -> rng=0.14 must NOT dodge!
  const ignoredRes = evaluateTargetDodgePhase(loiAttacker, dodgeTarget, () => 0.14, { extraDodgeIgnorePct: 0.50, turnNumber: 1 });
  assert.equal(ignoredRes, null, 'extraStrike dodgeIgnore 0.50 cuts 22% dodge to 11%, so rng=0.14 hits');
  const unignoredRes = evaluateTargetDodgePhase(dummyActor, dodgeTarget, () => 0.14, { extraDodgeIgnorePct: 0, turnNumber: 1 });
  assert.equal(unignoredRes?.isDodged, true, '0 dodgeIgnore keeps 22% dodge, so rng=0.14 dodges');

  const sim1v1 = await simulateBattle(
    {
      user_id: 'u_sim_loi_1',
      username: 'LoiEvo1',
      level: 100,
      pet: { pet_type: 'linh_tieu_ngan_hac_co', level: 100, star: 10 },
      equipment: { weapon: { item_id: 'weapon_v20_ct_loi', enchant_grade: 'S', is_evolved: true } },
    },
    {
      user_id: 'u_sim_moth_1',
      username: 'Moth1',
      level: 100,
      pet: { pet_type: 'luu_ly_tinh_nga_co', level: 100, star: 10 },
    },
    { seed: 'v20-loi-seed-1', maxTurns: 20, saveLog: false },
  );
  assert.equal(sim1v1.success, true);
  assert.ok(
    sim1v1.turns.some((t) => t.action === 'attack' && t.damage > 0 && String(t.haxTriggered || '').includes('Tử Tiêu Thần Lôi Đế Tiễn')),
    '1v1 must trigger evolved weapon_v20_ct_loi extraStrike',
  );

  const unitLoi = await compileCombatant({
    user_id: 'u_sim_loi_3',
    username: 'LoiEvo3',
    level: 100,
    pet: { pet_type: 'linh_tieu_ngan_hac_co', level: 100, star: 10 },
    equipment: { weapon: { item_id: 'weapon_v20_ct_loi', enchant_grade: 'S', is_evolved: true } },
  });
  const unitMoth = await compileCombatant({
    user_id: 'u_sim_moth_3',
    username: 'Moth3',
    level: 100,
    pet: { pet_type: 'luu_ly_tinh_nga_co', level: 100, star: 10 },
  });
  const sim3v3 = await simulateTeamBattle([unitLoi], [unitMoth], { rng: () => 0.14, maxTurns: 10 });
  assert.ok(sim3v3.turnCount >= 1);
  assert.ok(
    (sim3v3.untruncatedLogLines || []).some((l) => l.includes('Tử Tiêu Thần Lôi Đế Tiễn') && l.includes('ST**')),
    '3v3 must trigger evolved weapon_v20_ct_loi extraStrike and land through dodgeIgnore',
  );
  // Contrast: base weapon_v20_ct_loi has 0 dodgeIgnore, so at rng=0.14 its extraStrike (32% trigger, vs 22% dodge) is dodged!
  const unitLoiBase = await compileCombatant({
    user_id: 'u_sim_loibase_3',
    username: 'LoiBase3',
    level: 100,
    pet: { pet_type: 'linh_tieu_ngan_hac_co', level: 100, star: 10 },
    equipment: { weapon: { item_id: 'weapon_v20_ct_loi', enchant_grade: 'S', is_evolved: false } },
  });
  const unitMothBase = await compileCombatant({
    user_id: 'u_sim_mothbase_3',
    username: 'MothBase3',
    level: 100,
    pet: { pet_type: 'luu_ly_tinh_nga_co', level: 100, star: 10 },
  });
  const sim3v3Base = await simulateTeamBattle([unitLoiBase], [unitMothBase], { rng: () => 0.14, maxTurns: 3 });
  assert.ok(
    (sim3v3Base.untruncatedLogLines || []).some((l) => l.includes('Né') && l.includes('0 ST')),
    'Base weapon without extraStrike.dodgeIgnore must be dodged at rng=0.14 vs 22% dodge target',
  );
});

test('3. evolutionService: craftChanThanBinhTinh, evolveWeapon & evolveHonNguyen (gates, fail keeps stones, Fuyumi Lv.99)', async () => {
  const uid = '900111222333444555';
  const fuyumiUid = cat.FUYUMI_USER_ID;

  try {
    __resetEvolutionTestStore({
      [uid]: {
        username: 'EvoTester',
        level: 100,
        linh_thach: 200000,
        pets: [
          {
            pet_id: 101,
            pet_type: 'linh_tieu_ngan_hac_co',
            pet_name: 'Linh Tiêu Ngân Hạc Cơ (Chân Thần)',
            level: 100,
            star: 10,
            is_evolved: true,
            evolved_at: new Date().toISOString(),
            affection_points: 10500,
            affection_tier: 9,
            status: 'ready',
          },
          {
            pet_id: 102,
            pet_type: 'han_kim_tuyet_bao_co',
            pet_name: 'Hàn Kim Tuyết Báo Cơ (Chân Thần)',
            level: 99,
            star: 10,
            is_evolved: true,
            affection_points: 10500,
            affection_tier: 9,
            status: 'ready',
          },
        ],
        items: [
          { id: 1, item_id: 'weapon_v20_ct_kim', enchant_grade: 'C', is_unique: true, is_evolved: false, quantity: 1 },
          { id: 2, item_id: 'weapon_mythic_49', enchant_grade: 'D', is_unique: false, equipped_to_pet: 101, slot: 'weapon', quantity: 1 },
          { id: 3, item_id: 'weapon_mythic_50', enchant_grade: 'D', is_unique: false, equipped_to_pet: null, slot: null, quantity: 2 },
        ],
        inventory: {
          chan_than_binh_manh: 3,
          chan_than_binh_tinh: 1,
          hon_nguyen_dao_tinh: 1,
          evo_crystal: 5,
        },
      },
      [fuyumiUid]: {
        username: 'Fuyumi',
        level: 99,
        linh_thach: 100000,
        pets: [
          {
            pet_id: 1,
            pet_type: 'cuu_vi_hong_ho',
            pet_name: 'Cửu Vĩ Hồng Hồ',
            level: 99,
            star: 10,
            is_evolved: true,
            affection_points: 10500,
            affection_tier: 9,
            status: 'ready',
          },
        ],
        inventory: {
          hon_nguyen_dao_tinh: 1,
          evo_crystal: 5,
        },
      },
    });

    // Craft Binh Tinh fails if explicit equipped weapon chosen; succeeds using spare weapon_mythic_50
    const badCraft = await craftChanThanBinhTinh(uid, { sacrificeItemId: 2 });
    assert.equal(badCraft.success, false);
    assert.equal(badCraft.error, 'MISSING_SACRIFICE_WEAPON');

    const okCraft = await craftChanThanBinhTinh(uid);
    assert.equal(okCraft.success, true);
    assert.equal(okCraft.chan_than_binh_tinh, 2);
    assert.equal(okCraft.chan_than_binh_manh, 0);
    assert.equal(okCraft.linh_thach, 200000 - CRAFT_BINH_TINH_LT);

    // Evolve weapon fails on Grade C -> upgrade grade to B -> succeeds in-place using remaining spare weapon_mythic_50
    const lowGradeRes = await evolveWeapon(uid, 1);
    assert.equal(lowGradeRes.success, false);
    assert.equal(lowGradeRes.error, 'GRADE_TOO_LOW');

    __getEvolutionTestState(uid).items.find((i) => i.id === 1).enchant_grade = 'B';
    const okWpn = await evolveWeapon(uid, 1);
    assert.equal(okWpn.success, true);
    assert.equal(okWpn.evolved, true);
    assert.equal(okWpn.chan_than_binh_tinh_remaining, 0);
    const wRow = __getEvolutionTestState(uid).items.find((i) => i.id === 1);
    assert.equal(wRow.is_evolved, true);
    assert.ok(wRow.evolved_at);

    // Hon Nguyen requires Lv.100 for regular Kemo
    const lv99Res = await evolveHonNguyen(uid, 102, { forceSuccess: true });
    assert.equal(lv99Res.success, false);
    assert.equal(lv99Res.error, 'REQUIREMENTS_NOT_MET');

    // Fail Hon Nguyen deducts ONLY LT, keeps 1 dao_tinh + 5 evo_crystal
    const balBeforeFail = __getEvolutionTestState(uid).user.linh_thach;
    const hnFail = await evolveHonNguyen(uid, 101, { forceFail: true });
    assert.equal(hnFail.success, true);
    assert.equal(hnFail.evolved, false);
    assert.equal(hnFail.linh_thach, balBeforeFail - HON_NGUYEN_LT_COST);
    assert.equal(hnFail.hon_nguyen_dao_tinh_remaining, 1);
    assert.equal(hnFail.evo_crystal_remaining, 5);

    // Succeed Hon Nguyen updates in-place
    const hnOk = await evolveHonNguyen(uid, 101, { forceSuccess: true });
    assert.equal(hnOk.success, true);
    assert.equal(hnOk.evolved, true);
    assert.equal(hnOk.is_hon_nguyen, true);
    assert.equal(hnOk.hon_nguyen_tier, 1);
    assert.equal(hnOk.pet_rarity, 'Tối Thượng Hồn Nguyên');
    assert.equal(hnOk.hon_nguyen_name, 'Linh Tiêu - Thái Bạch Kiếm Hạc Thánh Nữ');
    assert.equal(hnOk.hon_nguyen_dao_tinh_remaining, 0);
    assert.equal(hnOk.evo_crystal_remaining, 0);
    assert.equal(__getEvolutionTestState(uid).pets[0].pet_name, 'Linh Tiêu - Thái Bạch Kiếm Hạc Thánh Nữ');

    // Fuyumi succeeds at Lv.99
    const fuyumiOk = await evolveHonNguyen(fuyumiUid, 1, { forceSuccess: true });
    assert.equal(fuyumiOk.success, true);
    assert.equal(fuyumiOk.evolved, true);
    assert.equal(fuyumiOk.hon_nguyen_name, '« Hồng - Nguyên Sơ Thánh Nữ »');
    assert.equal(200000 - CRAFT_BINH_TINH_LT - WEAPON_EVO_LT_COST - HON_NGUYEN_LT_COST * 2, hnOk.linh_thach);

    // Guard edge cases: quantity > 1 blocks evolveWeapon, and user_loadouts protects quantity=1 weapon sacrifice
    __resetEvolutionTestStore({
      [uid]: {
        username: 'GuardTester',
        level: 100,
        linh_thach: 50000,
        items: [
          { id: 1, item_id: 'weapon_v20_ct_kim', enchant_grade: 'B', is_unique: true, is_evolved: false, quantity: 2 },
          { id: 2, item_id: 'weapon_mythic_50', enchant_grade: 'D', is_unique: false, equipped_to_pet: null, slot: null, quantity: 1 },
        ],
        loadouts: [{ loadout_id: 1, weapon_id: 'weapon_mythic_50' }],
        inventory: { chan_than_binh_manh: 3, chan_than_binh_tinh: 1 },
      },
    });
    const blockedCraft = await craftChanThanBinhTinh(uid);
    assert.equal(blockedCraft.success, false);
    assert.equal(blockedCraft.error, 'MISSING_SACRIFICE_WEAPON', 'user_loadouts weapon with qty=1 must not be sacrificed');
    const blockedQtyWpn = await evolveWeapon(uid, 1);
    assert.equal(blockedQtyWpn.success, false);
    assert.equal(blockedQtyWpn.error, 'INVALID_UNIQUE_QUANTITY', 'unique weapon qty !== 1 must be rejected');
  } finally {
    __resetEvolutionTestStore(null);
  }
});

test('4. Economy Sources: Dungeon F8-F12 & F12 Boss Pity/Weekly Cap, Tower F500 & Special Shop 180 TT / 14d CD', async () => {
  const uid = '900888777666555444';
  const nowMon = new Date('2026-12-07T10:00:00Z');
  const nextWeek = new Date('2026-12-14T10:00:00Z');
  const sunOpen = new Date('2026-12-06T03:00:00Z'); // Sun 10:00 UTC+7

  // A. Dungeon F8 Binh Manh + F12 Boss rates (3/4/5%), miniboss >= 3, 1/week cap, Pity 15
  try {
    const mkRun = (id, floor, minibossKills, bossId = 'dg_boss_1') => ({
      id,
      user_id: uid,
      date_key: '2026-12-07',
      floor,
      status: 'active',
      hp_pct: 100,
      bag_lt: 0,
      bag_items_json: { list: [] },
      buffs_json: { maxHp: 20000, atk: 2000, def: 1000, crit: 0.25 },
      debuffs_json: {},
      miniboss_kills: minibossKills,
      current_doors_json: {
        doors: [{ idx: 0, type: 'chest_buff', clue: 'Safe', fidelity: 'accurate' }],
        boss: { id: bossId, name: 'Test Boss', element: 'Kim', powerRatio: 0.5, hpRatio: 0.5, ltBonusMin: 100, ltBonusMax: 100, stoneChance: 0, icon: '', imageUrl: '', loadout: { petType: 'hoa_thach_nham_nham', grade: 'D' } },
      },
    });

    // F8 drops chan_than_binh_manh
    __resetDungeonTestStore({
      users: { [uid]: { user_id: uid, linh_thach: 0 } },
      runs: [mkRun('r_f8', 8, 1)],
    });
    await chooseDungeonDoor(uid, 0, { rng: () => 0.05, now: nowMon });
    const sF8 = __getDungeonTestState(uid);
    assert.ok(sF8.runs[0].bag_items_json.list.includes('chan_than_binh_manh'), 'F8 must drop chan_than_binh_manh on chest roll');

    // F12 with miniboss_kills = 2 -> NO hon_nguyen_dao_tinh even on pity=14 & rng=0.001
    __resetDungeonTestStore({
      users: { [uid]: { user_id: uid, linh_thach: 0 } },
      runs: [mkRun('r_f12_nomini', 12, 2, 'dg_boss_3')],
      pityClaims: { [uid]: { hon_nguyen_dungeon_pity: 14, hon_nguyen_weekly_drop_key: null } },
    });
    await chooseDungeonDoor(uid, 0, { rng: () => 0.001, forceBossWon: true, now: nowMon });
    assert.equal(__getDungeonTestState(uid).inventory.hon_nguyen_dao_tinh || 0, 0, 'miniboss_kills < 3 must block dao tinh');

    // F12 Boss 1 (3%) vs Boss 2 (4%) with rng=0.035 & miniboss_kills=3
    __resetDungeonTestStore({
      users: { [uid]: { user_id: uid, linh_thach: 0 } },
      runs: [mkRun('r_b1', 12, 3, 'dg_boss_1')],
      pityClaims: { [uid]: { hon_nguyen_dungeon_pity: 0, hon_nguyen_weekly_drop_key: null } },
    });
    await chooseDungeonDoor(uid, 0, { rng: () => 0.035, forceBossWon: true, now: nowMon });
    assert.equal(__getDungeonTestState(uid).inventory.hon_nguyen_dao_tinh || 0, 0, 'Boss 1 (3%) should miss at rng=0.035');
    assert.equal(__getDungeonTestState(uid).pityClaims.hon_nguyen_dungeon_pity, 1);

    __resetDungeonTestStore({
      users: { [uid]: { user_id: uid, linh_thach: 0 } },
      runs: [mkRun('r_b2', 12, 3, 'dg_boss_2')],
      pityClaims: { [uid]: { hon_nguyen_dungeon_pity: 1, hon_nguyen_weekly_drop_key: null } },
    });
    await chooseDungeonDoor(uid, 0, { rng: () => 0.035, forceBossWon: true, now: nowMon });
    assert.equal(__getDungeonTestState(uid).inventory.hon_nguyen_dao_tinh, 1, 'Boss 2 (4%) hits at rng=0.035');
    assert.equal(__getDungeonTestState(uid).pityClaims.hon_nguyen_dungeon_pity, 0, 'Pity resets on drop');

    // Weekly cap blocks 2nd drop same week even with pity >= 14 and rng=0.001
    const sameWeekKey = __getDungeonTestState(uid).pityClaims.hon_nguyen_weekly_drop_key;
    __resetDungeonTestStore({
      users: { [uid]: { user_id: uid, linh_thach: 0 } },
      runs: [mkRun('r_cap', 12, 4, 'dg_boss_3')],
      pityClaims: { [uid]: { hon_nguyen_dungeon_pity: 14, hon_nguyen_weekly_drop_key: sameWeekKey } },
    });
    await chooseDungeonDoor(uid, 0, { rng: () => 0.001, forceBossWon: true, now: nowMon });
    assert.equal(__getDungeonTestState(uid).inventory.hon_nguyen_dao_tinh || 0, 0, 'Weekly cap must block 2nd Dao Tinh same week');

    // Pity 24 -> 25 guarantees 100% drop on next week even with rng=0.99 (Ver 2.7: 15 -> 25)
    __resetDungeonTestStore({
      users: { [uid]: { user_id: uid, linh_thach: 0 } },
      runs: [mkRun('r_pity', 12, 3, 'dg_boss_1')],
      pityClaims: { [uid]: { hon_nguyen_dungeon_pity: 24, hon_nguyen_weekly_drop_key: sameWeekKey } },
    });
    await chooseDungeonDoor(uid, 0, { rng: () => 0.99, forceBossWon: true, now: nextWeek });
    assert.equal(__getDungeonTestState(uid).inventory.hon_nguyen_dao_tinh, 1, 'Pity 25 must guarantee drop at rng=0.99');
    assert.equal(__getDungeonTestState(uid).pityClaims.hon_nguyen_dungeon_pity, 0);
  } finally {
    __resetDungeonTestStore(null);
  }

  // B. Tower F100..500 (+2 chaosShards, F400 +1 evoCrystal) & F500 claimTower500VeteranBonus
  try {
    for (const f of [100, 200, 300, 400, 500]) {
      assert.equal(TOWER_MILESTONE_BONUSES[f].chaosShards, 2);
    }
    assert.equal(TOWER_MILESTONE_BONUSES[400].evoCrystals, 1);
    assert.equal(TOWER_MILESTONE_BONUSES[500].honNguyenDaoTinh, 1);
    __resetQuestTestStore({
      quests: {
        [uid]: { tower_floor: 499 },
        '900888777666555445': { tower_floor: 500 },
      },
    });
    const tooLow = await claimTower500VeteranBonus(uid);
    assert.equal(tooLow.success, false);
    assert.equal(tooLow.error, 'TOWER_NOT_CLEARED_500');

    const vetOk = await claimTower500VeteranBonus('900888777666555445');
    assert.equal(vetOk.success, true);
    assert.equal(vetOk.claimed, true);
    assert.equal(vetOk.reward_hon_nguyen_dao_tinh, 1);
    assert.equal(__getQuestTestState('900888777666555445').inventory.hon_nguyen_dao_tinh, 1);

    const vetDup = await claimTower500VeteranBonus('900888777666555445');
    assert.equal(vetDup.success, false);
    assert.equal(vetDup.error, 'ALREADY_CLAIMED');
  } finally {
    __resetQuestTestStore(null);
  }

  // C. Special Shop: hon_nguyen_dao_tinh 180 TT, 14d cooldown, Lv.80 & Chan Than pet + chan_than_binh_manh
  try {
    const lowUser = '900888777666555446';
    const noEvoUser = '900888777666555447';
    __resetSpecialShopTestStore({
      [lowUser]: { level: 79, red_gold_crystals: 700, pets: [{ pet_type: 'linh_tieu_ngan_hac_co', is_evolved: true }] },
      [noEvoUser]: { level: 90, red_gold_crystals: 700, pets: [{ pet_type: 'linh_tieu_ngan_hac_co', is_evolved: false }] },
      [uid]: { level: 85, red_gold_crystals: 700, pets: [{ pet_type: 'linh_tieu_ngan_hac_co', is_evolved: true }] },
    });

    const catRes = await getSpecialShopCatalog(uid, { now: sunOpen });
    assert.ok(catRes.items.some((x) => x.item_id === 'hon_nguyen_dao_tinh' && x.price_tt === 280));
    assert.ok(catRes.items.some((x) => x.item_id === 'chan_than_binh_manh' && x.weekly_limit === 5));

    const rLow = await buySpecialShopItem(lowUser, 'hon_nguyen_dao_tinh', 1, { now: sunOpen });
    assert.equal(rLow.success, false);
    assert.equal(rLow.error, 'MIN_LEVEL_REQUIRED');

    const rNoEvo = await buySpecialShopItem(noEvoUser, 'hon_nguyen_dao_tinh', 1, { now: sunOpen });
    assert.equal(rNoEvo.success, false);
    assert.equal(rNoEvo.error, 'REQUIRE_EVOLVED_PET');

    const rOk = await buySpecialShopItem(uid, 'hon_nguyen_dao_tinh', 1, { now: sunOpen });
    assert.equal(rOk.success, true);
    assert.equal(rOk.cost_tt, 280);
    assert.equal(__getSpecialShopTestState(uid).inventory.hon_nguyen_dao_tinh, 1);

    const rCd = await buySpecialShopItem(uid, 'hon_nguyen_dao_tinh', 1, { now: new Date(sunOpen.getTime() + 7 * 86400_000) });
    assert.equal(rCd.success, false);
    assert.equal(rCd.error, 'COOLDOWN_ACTIVE');

    const rAfterCd = await buySpecialShopItem(uid, 'hon_nguyen_dao_tinh', 1, { now: new Date(sunOpen.getTime() + 14 * 86400_000 + 1000) });
    assert.equal(rAfterCd.success, true);

    const rManh = await buySpecialShopItem(uid, 'chan_than_binh_manh', 5, { now: sunOpen });
    assert.equal(rManh.success, true);
    assert.equal(__getSpecialShopTestState(uid).inventory.chan_than_binh_manh, 5);
  } finally {
    __resetSpecialShopTestStore(null);
  }
});

test('5. HTTP Endpoints registered & BotGhost HTTP 200 contract verified', async () => {
  const srv = await createTestServer();
  const uid = '900111222333444599';
  const headers = {
    'content-type': 'application/json',
    ...(process.env.BACKEND_API_KEY ? { 'x-api-key': process.env.BACKEND_API_KEY } : {}),
  };

  try {
    markUserAckedInCache(uid);
    __resetEvolutionTestStore({
      [uid]: {
        username: 'RouteTester',
        level: 100,
        linh_thach: 120000,
        pets: [{ pet_id: 1, pet_type: 'linh_tieu_ngan_hac_co', level: 100, star: 10, is_evolved: true, affection_tier: 9, status: 'ready' }],
        items: [
          { id: 10, item_id: 'weapon_v20_ct_kim', enchant_grade: 'A', is_unique: true, is_evolved: false, quantity: 1 },
          { id: 11, item_id: 'weapon_mythic_49', enchant_grade: 'D', is_unique: false, quantity: 2 },
        ],
        inventory: { chan_than_binh_manh: 3, chan_than_binh_tinh: 1, hon_nguyen_dao_tinh: 1, evo_crystal: 5 },
      },
    });
    __resetQuestTestStore({ quests: { [uid]: { tower_floor: 500 } } });

    const rCraft = await srv.fetch('/api/evolution/craft-binh-tinh', { method: 'POST', headers, body: JSON.stringify({ userId: uid }) });
    assert.equal(rCraft.status, 200);
    const jCraft = await rCraft.json();
    assert.equal(jCraft.success, true);
    assert.ok(jCraft.title && jCraft.description && jCraft.message);

    const rWpn = await srv.fetch('/api/evolution/weapon', { method: 'POST', headers, body: JSON.stringify({ userId: uid, itemId: 10 }) });
    assert.equal(rWpn.status, 200);
    const jWpn = await rWpn.json();
    assert.equal(jWpn.success, true);
    assert.equal(jWpn.evolved, true);

    const rHn = await srv.fetch('/api/evolution/hon-nguyen', { method: 'POST', headers, body: JSON.stringify({ userId: uid, petId: 1 }) });
    assert.equal(rHn.status, 200);
    const jHn = await rHn.json();
    assert.equal(jHn.success, true);
    assert.ok(jHn.title && jHn.description && jHn.message);

    const rT500 = await srv.fetch('/api/quest/tower500-claim', { method: 'POST', headers, body: JSON.stringify({ userId: uid }) });
    assert.equal(rT500.status, 200);
    const jT500 = await rT500.json();
    assert.equal(jT500.success, true);
    assert.equal(jT500.claimed, true);

    // Wiki & Info card endpoints for ?form=evo (weapon) and ?form=hn (pet + cuu_vi_hong_ho)
    const rItemEvoJson = await srv.fetch('/api/wiki/item/weapon_v20_ct_kim?form=evo');
    assert.equal(rItemEvoJson.status, 200);
    const jItemEvo = await rItemEvoJson.json();
    assert.equal(jItemEvo.data.is_evolved, true);
    assert.equal(jItemEvo.data.display_rarity_key, 'evolved_supreme');
    assert.ok(jItemEvo.data.item_name.includes('Chân Thần'));
    assert.ok(jItemEvo.data.image_url.includes('form=evo'));

    const rItemEvoWebp = await srv.fetch('/api/wiki/item/weapon_v20_ct_kim.webp?form=evo');
    assert.equal(rItemEvoWebp.status, 200);
    const itemEvoBuf = Buffer.from(await rItemEvoWebp.arrayBuffer());
    assert.equal(itemEvoBuf.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.equal(itemEvoBuf.subarray(8, 12).toString('ascii'), 'WEBP');

    const rPetHnJson = await srv.fetch('/api/wiki/pet/linh_tieu_ngan_hac_co?form=hn');
    assert.equal(rPetHnJson.status, 200);
    const jPetHn = await rPetHnJson.json();
    assert.equal(jPetHn.data.is_hon_nguyen, true);
    assert.equal(jPetHn.data.display_rarity_key, 'hon_nguyen');
    assert.ok(jPetHn.data.evo_data.ultimate.name.includes('(Hồn Nguyên)'));
    assert.ok(jPetHn.data.image_url.includes('form=hn'));
    const rawHac = cat.PET_BY_TYPE.linh_tieu_ngan_hac_co;
    const evoHac = cat.ALL_PET_EVOLUTIONS.linh_tieu_ngan_hac_co;
    const hnHac = cat.ALL_V20_HON_NGUYEN_BY_PET.linh_tieu_ngan_hac_co;
    const expectedHnAtk = Math.round(rawHac.base_atk * evoHac.stat_mult.atk * hnHac.stat_mult.atk);
    const expectedHnPower = expectedHnAtk * 3 + jPetHn.data.base_def * 2 + jPetHn.data.base_spd * 2 + 50;
    assert.equal(jPetHn.data.base_atk, expectedHnAtk, 'getWikiPetDetail ?form=hn must apply single-scaled stats, not squared');
    assert.equal(jPetHn.data.base_power, expectedHnPower, 'getWikiPetDetail ?form=hn must recompute Hồn Nguyên base_power');
    assert.ok(jPetHn.data.base_power > rawHac.base_power);

    const rPetHnWebp = await srv.fetch('/api/wiki/pet/linh_tieu_ngan_hac_co.webp?form=hn');
    assert.equal(rPetHnWebp.status, 200);
    const petHnBuf = Buffer.from(await rPetHnWebp.arrayBuffer());
    assert.equal(petHnBuf.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.equal(petHnBuf.subarray(8, 12).toString('ascii'), 'WEBP');

    // Public /api/wiki/pet/cuu_vi_hong_ho remains 404, while ?form=hn & /api/info/pet/cuu_vi_hong_ho?form=hn return 200
    const rFoxWikiBase = await srv.fetch('/api/wiki/pet/cuu_vi_hong_ho');
    assert.equal(rFoxWikiBase.status, 404);
    const rFoxWikiHn = await srv.fetch('/api/wiki/pet/cuu_vi_hong_ho?form=hn');
    assert.equal(rFoxWikiHn.status, 200);
    const jFoxWikiHn = await rFoxWikiHn.json();
    assert.equal(jFoxWikiHn.data.is_hon_nguyen, true);
    assert.equal(jFoxWikiHn.data.display_rarity_key, 'hon_nguyen');

    const rFoxWikiHnWebp = await srv.fetch('/api/wiki/pet/cuu_vi_hong_ho.webp?form=hn');
    assert.equal(rFoxWikiHnWebp.status, 200);

    const rFoxInfoHnJson = await srv.fetch('/api/info/pet/cuu_vi_hong_ho?form=hn&format=json');
    assert.equal(rFoxInfoHnJson.status, 200);
    const jFoxInfoHn = await rFoxInfoHnJson.json();
    assert.equal(jFoxInfoHn.form, 'hn');
    assert.equal(jFoxInfoHn.data.display_rarity_key, 'hon_nguyen');
    assert.ok(jFoxInfoHn.data.evo_data.ultimate.name.includes('(Hồn Nguyên)'));
    const rawFox = cat.PET_BY_TYPE.cuu_vi_hong_ho;
    const evoFox = cat.FUYUMI_SUPREME_EVOLUTION;
    const hnFox = cat.ALL_V20_HON_NGUYEN_BY_PET.cuu_vi_hong_ho;
    const expFoxHnAtk = Math.round(rawFox.base_atk * Number(evoFox.stat_mult?.atk || 1) * hnFox.stat_mult.atk);
    const expFoxHnPower = expFoxHnAtk * 3 + jFoxInfoHn.data.base_def * 2 + jFoxInfoHn.data.base_spd * 2 + 50;
    assert.equal(jFoxInfoHn.data.base_atk, expFoxHnAtk, 'buildPetFormRenderData ?form=hn must single-scale cuu_vi_hong_ho stats');
    assert.equal(jFoxInfoHn.data.base_power, expFoxHnPower, 'buildPetFormRenderData ?form=hn must recompute base_power');
    assert.equal(jFoxWikiHn.data.base_power, expFoxHnPower);

    const rFoxInfoHnWebp = await srv.fetch('/api/info/pet/cuu_vi_hong_ho.webp?form=hn');
    assert.equal(rFoxInfoHnWebp.status, 200);
  } finally {
    __resetEvolutionTestStore(null);
    __resetQuestTestStore(null);
    clearUpdateGateCache();
    await srv.close();
  }
});
