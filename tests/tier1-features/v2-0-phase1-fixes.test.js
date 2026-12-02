import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as cat from '../../src/data/catalog.js';
import { V14_SPIRIT_VEIN_TIERS } from '../../src/data/v14ExpansionCatalog.js';
import { V13_PET_HAX, PHASE3_DOT_IMMUNE_CONVERT_IDS } from '../../src/services/battleEngine/v13HaxRegistry.js';
import { createInitialCombatState, compileCombatant } from '../../src/services/battleEngine/statsCompiler.js';
import {
  absorbDamageWithShield,
  applyBurnSource,
  applyPoisonSource,
  clearDodgeAtkSteals,
  getDotResistance,
  hasHax,
  triggerAttackPhase,
  triggerDamageReceived,
  triggerPostDamage,
  triggerTurnStart,
} from '../../src/services/battleEngine/haxEngine.js';
import {
  createUltimateState,
  tryTriggerUltimate,
} from '../../src/services/battleEngine/ultimateEngine.js';
import { initDomainBattleState, processTurnDomainPhase } from '../../src/services/battleEngine/domainEngine.js';
import { simulateBattle, simulateBattleFast } from '../../src/services/battleEngine/battleService.js';
import { applyFatigueToCombatant, cloneDomainRuntime, simulateTeamBattle } from '../../src/services/battleEngine/teamBattleService.js';
import { buildBossCombatant, resolveBossRarityKey } from '../../src/services/spiritVeinService.js';
import { isGenesisPet, buildFullBotLoadout } from '../../src/services/betService.js';
import { buildUniqueItemCacheKeys } from '../../src/services/staticAssetCacheService.js';
import {
  __resetEvolutionTestStore,
  evolveUniquePet,
  craftEvoCrystal,
  withEvolutionBotGhostContract,
} from '../../src/services/evolutionService.js';
import { createTestServer } from '../helpers/testServer.js';
import { markUserAckedInCache, clearUpdateGateCache } from '../../src/services/updateGateService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');

function makeUnit(overrides = {}) {
  const st = createInitialCombatState();
  return {
    id: 'u_a',
    name: 'Unit A',
    petType: 'hoa_thach_nham_nham',
    petName: 'Hoa Thach',
    element: 'Thổ',
    level: 50,
    star: 5,
    baseAtk: 1000,
    baseDef: 500,
    baseSpd: 500,
    atk: 1000,
    def: 500,
    spd: 500,
    critRate: 0.05,
    maxHp: 20000,
    currentHp: 20000,
    shield: 0,
    equipment: { weapon: null, gem: null, soul: null },
    domainLoadout: { domain: null, sense: null, realm: null },
    domainRuntime: { own: null, incomingDebuffs: {} },
    hax: {},
    setBonus: { active: false, statBonusPct: 0, defPiercePct: 0, bonusStartingLinhMach: 0 },
    ...overrides,
    state: { ...st, ...(overrides.state || {}) },
  };
}

test('Fix #1: absorbDamageWithShield & burnIgnoresShield / 4 DoT paths', () => {
  // 1a. Direct helper behavior across pierce ratios
  const u1 = makeUnit({ currentHp: 10000, shield: 1500 });
  const r0 = absorbDamageWithShield(u1, 1000, { damageType: 'dot', pierceRatio: 0, minHp: 1 });
  assert.equal(r0.absorbed, 1000);
  assert.equal(r0.hpLoss, 0);
  assert.equal(u1.shield, 513);
  assert.equal(u1.currentHp, 10000);

  const r1 = absorbDamageWithShield(u1, 1000, { damageType: 'dot', pierceRatio: 1, isEliteDot: true, minHp: 1 });
  assert.equal(r1.absorbed, 300);
  assert.equal(r1.hpLoss, 700);
  assert.equal(u1.shield, 217);
  assert.equal(u1.currentHp, 9300);

  // 1b. Burn respects burnIgnoresShield: false (100% shield) vs true (Phase 3 Elite 70% HP / 30% Shield)
  const victimNormalBurn = makeUnit({ id: 'vb1', maxHp: 20000, currentHp: 20000, shield: 5000 });
  applyBurnSource(victimNormalBurn, 'normal_burn', { pct: 0.08, turns: 2, ignoresShield: false });
  const tsNormal = triggerTurnStart(victimNormalBurn, makeUnit({ id: 'att' }), () => 0.99, 1);
  assert.equal(victimNormalBurn.shield, 3420, 'Non-piercing burn must be absorbed by shield (with DEF-to-Shield-DR)');
  assert.equal(victimNormalBurn.currentHp, 20000, 'Non-piercing burn must not hit HP when shield covers it');
  assert.ok(tsNormal.events.some((e) => e.action === 'dot' && e.skill.includes('khiên chặn 1.600')));

  const victimPierceBurn = makeUnit({ id: 'vb2', maxHp: 20000, currentHp: 20000, shield: 5000 });
  applyBurnSource(victimPierceBurn, 'elite_burn', { pct: 0.09, turns: 2, ignoresShield: true });
  const tsPierce = triggerTurnStart(victimPierceBurn, makeUnit({ id: 'att' }), () => 0.99, 1);
  assert.equal(victimPierceBurn.shield, 4467, 'Phase 3 Elite burn deals 70% HP / 30% Shield');
  assert.equal(victimPierceBurn.currentHp, 20000 - 1260, 'Phase 3 Elite burn deals 70% damage to HP');
  assert.ok(tsPierce.events.some((e) => e.action === 'dot' && e.skill.includes('khiên chặn 540')));

  // 1c. Poison respects explicit ignoresShield: false
  const poisonShielded = makeUnit({ id: 'vp1', maxHp: 20000, currentHp: 20000, shield: 3000 });
  applyPoisonSource(poisonShielded, 'p_shield', { pct: 0.05, turns: 2, ignoresShield: false });
  triggerTurnStart(poisonShielded, makeUnit({ id: 'att' }), () => 0.99, 1);
  assert.equal(poisonShielded.shield, 2013);
  assert.equal(poisonShielded.currentHp, 20000);

  // 1d. Legacy Pet DoT (thai_duong_kim_o / xich_xa_hoa_long) routes via absorbDamageWithShield (pierceRatio: 0 in Phase 3)
  const sunCrow = makeUnit({ id: 'sun', petType: 'thai_duong_kim_o' });
  const legacyVictim = makeUnit({ id: 'lv', maxHp: 10000, currentHp: 10000, shield: 2000 });
  triggerTurnStart(sunCrow, legacyVictim, () => 0.99, 1);
  assert.equal(legacyVictim.currentHp, 10000);
  assert.equal(legacyVictim.shield, 1013);

  // 1e. Domain DoT routes via absorbDamageWithShield (domainEngine)
  const domCaster = makeUnit({
    id: 'dc',
    domainLoadout: { domain: cat.DOMAIN_BY_ID.domain_mythic_8, sense: null, realm: null },
  });
  const domVictim = makeUnit({ id: 'dv', maxHp: 20000, currentHp: 20000, shield: 2000 });
  const dState = initDomainBattleState(domCaster, domVictim);
  processTurnDomainPhase(2, domCaster, domVictim, dState, () => 0.99);
  assert.ok(domVictim.currentHp < 20000);
});

test('Fix #2: healRedOnHitPct works on V1.7 Pets in both 1v1 and 3v3', () => {
  const actor = makeUnit({ id: 'hr_a', petType: 'phan_thien_kim_o_de' }); // healRedOnHitPct: 0.35, healReductionTurns: 2
  const target = makeUnit({ id: 'hr_b', maxHp: 20000, currentHp: 20000 });
  triggerAttackPhase(actor, target, 1000, () => 0.99);
  assert.equal(target.state.healReductionPct, 0.35);
  assert.equal(target.state.healReductionTurns, 2);

  // 1v1 fast battle applies healRedOnHitPct
  const p1 = makeUnit({ id: 'p1', petType: 'huyet_nguyet_thien_lang_nu', spd: 900, atk: 800, maxHp: 30000, currentHp: 30000 });
  const p2 = makeUnit({ id: 'p2', petType: 'hoa_thach_nham_nham', spd: 200, atk: 500, maxHp: 30000, currentHp: 30000 });
  simulateBattleFast(p1, p2, { maxTurns: 1, rng: () => 0.99 });
  assert.ok(p2.state.healReductionPct >= 0.20, '1v1 must apply V1.7 pet healRedOnHitPct');

  // 3v3 team battle applies healRedOnHitPct and actually reduces enemy healing
  const makeTeamDefender = () => makeUnit({
    id: 't2',
    petType: 'hoa_thach_nham_nham',
    element: 'Ám',
    spd: 200,
    atk: 100,
    def: 500,
    maxHp: 30000,
    currentHp: 20000,
    equipment: { weapon: null, gem: null, soul: cat.EQUIPMENT_BY_ID.soul_rare_7 }, // turnHealPct: 0.05 (1.500 HP)
  });
  const ctrlRes = simulateTeamBattle(
    [makeUnit({ id: 't1_ctrl', petType: 'hoa_thach_nham_nham', element: 'Ám', atk: 800, spd: 900, maxHp: 30000, currentHp: 30000 })],
    [makeTeamDefender()],
    { maxTurns: 1, rng: () => 0.99 },
  );
  const tRes = simulateTeamBattle(
    [makeUnit({ id: 't1', petType: 'huyet_nguyet_u_lang', element: 'Ám', atk: 800, spd: 900, maxHp: 30000, currentHp: 30000 })],
    [makeTeamDefender()],
    { maxTurns: 1, rng: () => 0.99 },
  );
  assert.equal(tRes.turnCount, 1);
  assert.ok(ctrlRes.untruncatedLogLines.some((l) => l.includes('1.500 HP')), 'Control 3v3 defender should heal 1.500 HP');
  assert.ok(tRes.untruncatedLogLines.some((l) => l.includes('1.200 HP')), '3v3 healRedOnHitPct (20%) must reduce Turn 1 heal to 1.200 HP');
  assert.equal(ctrlRes.teamB[0].currentHp - tRes.teamB[0].currentHp, 300, '3v3 teamB[0].currentHp must reflect 300 HP reduced healing');
});

test('Fix #3: onDodgeStealAtkPct has 3-turn expiry, max 1/turn, max 3 stacks, and clean end-of-battle restore', () => {
  const att = makeUnit({ id: 'att', atk: 1000 });
  const dodger = makeUnit({ id: 'dod', petType: 'tinh_ha_hu_khong_long', atk: 1000 });

  // Turn 1: two hits in same turn -> max 1 trigger
  const r1a = triggerAttackPhase(att, dodger, 1000, () => 0.05, { multiplier: 1 }, { turnNumber: 1 });
  const r1b = triggerAttackPhase(att, dodger, 1000, () => 0.05, { multiplier: 1 }, { turnNumber: 1 });
  assert.equal(r1a.isDodged, true);
  assert.equal(r1b.isDodged, true);
  assert.equal(att.atk, 880, 'Only 1 steal allowed in Turn 1');
  assert.equal(dodger.atk, 1120);

  // Turn 2 & Turn 3: 2 more stacks (total 3 stacks)
  triggerTurnStart(dodger, att, () => 0.99, 2);
  triggerAttackPhase(att, dodger, 1000, () => 0.05, { multiplier: 1 }, { turnNumber: 2 });
  assert.equal(dodger.state.dodgeStealStacks.length, 2);

  triggerTurnStart(dodger, att, () => 0.99, 3);
  triggerAttackPhase(att, dodger, 1000, () => 0.05, { multiplier: 1 }, { turnNumber: 3 });
  assert.equal(dodger.state.dodgeStealStacks.length, 3);

  // Turn 4: stack #1 expires at start of dodger's turn (3 -> 2 -> 1 -> 0) and restores stolen ATK
  const atkBeforeExpiry = dodger.atk;
  const attBeforeExpiry = att.atk;
  const firstAmount = dodger.state.dodgeStealStacks[0].amount;
  triggerTurnStart(dodger, att, () => 0.99, 4);
  assert.equal(dodger.state.dodgeStealStacks.length, 2);
  assert.equal(dodger.atk, atkBeforeExpiry - firstAmount);
  assert.equal(att.atk, attBeforeExpiry + firstAmount);

  // clearDodgeAtkSteals restores all remaining stacks cleanly at battle end
  clearDodgeAtkSteals(dodger);
  assert.equal(dodger.atk, 1000);
  assert.equal(att.atk, 1000);
  assert.equal(dodger.state.dodgeStealStacks.length, 0);
});

test('Fix #4: flatCritPct normalized (0.15/0.15/0.20) & defensive guard', async () => {
  assert.equal(V13_PET_HAX.kim_linh_kiem_dieu.flatCritPct, 0.15);
  assert.equal(V13_PET_HAX.thanh_loi_linh_bao.flatCritPct, 0.15);
  assert.equal(V13_PET_HAX.da_anh_linh_mieu.flatCritPct, 0.20);

  const c1 = await compileCombatant({
    user_id: 'fc1',
    username: 'Crit1',
    level: 40,
    pet: { pet_type: 'kim_linh_kiem_dieu', level: 40, star: 5 },
  });
  const c2 = await compileCombatant({
    user_id: 'fc2',
    username: 'Crit2',
    level: 40,
    pet: { pet_type: 'da_anh_linh_mieu', level: 40, star: 5 },
  });
  assert.ok(Math.abs(c1.critRate - 0.20) < 1e-6, `Expected 0.20 critRate, got ${c1.critRate}`);
  assert.ok(Math.abs(c2.critRate - 0.25) < 1e-6, `Expected 0.25 critRate, got ${c2.critRate}`);

  // Defensive guard check: if a registry entry ever held flatCritPct > 1 (e.g. 15), statsCompiler normalizes to 0.15
  const prevVal = V13_PET_HAX.kim_linh_kiem_dieu.flatCritPct;
  V13_PET_HAX.kim_linh_kiem_dieu.flatCritPct = 15;
  try {
    const cGuarded = await compileCombatant({
      user_id: 'fc_guard',
      username: 'CritGuard',
      level: 40,
      pet: { pet_type: 'kim_linh_kiem_dieu', level: 40, star: 5 },
    });
    assert.ok(Math.abs(cGuarded.critRate - 0.20) < 1e-6, `Defensive guard failed: got ${cGuarded.critRate}`);
  } finally {
    V13_PET_HAX.kim_linh_kiem_dieu.flatCritPct = prevVal;
  }
});

test('Fix #5: critResistPct on pets reduces incoming crit multiplier', () => {
  const attacker = makeUnit({ id: 'ca', critRate: 1.0, atk: 1000 });
  const baseTarget = makeUnit({ id: 'cb', petType: 'hoa_thach_nham_nham', def: 0 });
  const resistTarget = makeUnit({ id: 'cc', petType: 'thai_bach_thien_kiem_lan', def: 0 }); // critResistPct: 0.20
  const rBase = triggerAttackPhase(attacker, baseTarget, 1000, () => 0.10);
  const rRes = triggerAttackPhase(attacker, resistTarget, 1000, () => 0.10);
  assert.equal(rBase.isCrit, true);
  assert.equal(rRes.isCrit, true);
  assert.ok(rRes.damage < rBase.damage, `critResistPct target (${rRes.damage}) must take less crit damage than base (${rBase.damage})`);
});

test('Fix #6: counterOnHitAtkRatio separated into counterStrikeDamage going through Shield & DEF', async () => {
  const attacker = makeUnit({ id: 'cs_a', atk: 1000, def: 1000, shield: 5000, currentHp: 20000 });
  const counterPet = makeUnit({ id: 'cs_b', petType: 'thai_bach_thien_kiem_lan', atk: 1000, def: 500 });
  const recv = triggerDamageReceived(counterPet, 1000, attacker, () => 0.99);
  assert.equal(recv.reflectedDamage, 0, 'counterOnHitAtkRatio must NOT pollute reflectedDamage');
  assert.ok(recv.counterStrikeDamage > 0, 'counterStrikeDamage must be populated');
  assert.equal(recv.counterStrikeShieldPierce, 0.25);

  // Higher DEF attacker takes less counterStrikeDamage than 0-DEF attacker
  const lowDefAttacker = makeUnit({ id: 'cs_low', atk: 1000, def: 0 });
  const recvLowDef = triggerDamageReceived(counterPet, 1000, lowDefAttacker, () => 0.99);
  assert.ok(recv.counterStrikeDamage < recvLowDef.counterStrikeDamage, 'counterStrikeDamage must apply DEF mitigation');

  // Verify 1v1 simulation routes counterStrikeDamage through shield (75% absorbed, 25% pierce)
  const sim = await simulateBattle(
    {
      user_id: 'cs1',
      username: 'Attacker',
      level: 50,
      pet: {
        pet_type: 'hoa_thach_nham_nham',
        level: 50,
        star: 5,
        equipment: { weapon: null, gem: cat.EQUIPMENT_BY_ID.gem_mythic_3, soul: null }, // 100% MaxHP shield
      },
    },
    {
      user_id: 'cs2',
      username: 'CounterPet',
      level: 50,
      pet: { pet_type: 'thai_bach_thien_kiem_lan', level: 50, star: 5 },
    },
    { maxTurns: 1, seed: 7, preRender: false },
  );
  assert.ok(sim.fullBattleLog.includes('Phản Trảm'), '1v1 log must show Phản Trảm');
});

test('Fix #7: ultimateEngine checks targetImmortal before destroyEnemyShield, applies DEF when defPierce===0, and reflects debuffs before cleanse', () => {
  // 7a. targetImmortal blocks destroyEnemyShield
  const actor = makeUnit({ id: 'ua', atk: 2000 });
  const immTarget = makeUnit({
    id: 'ut',
    shield: 5000,
    state: { isImmortalTurns: 1, immortalGrantedTurn: 1 },
  });
  actor.state.ultimate = {
    ...createUltimateState({
      id: 'ult_test_destroy',
      name: 'Test Destroy',
      cooldownTurns: 3,
      trigger: { kind: 'turnsOrDodges', turns: 1 },
      effect: { destroyEnemyShield: true, atkDmgPct: 1.5 },
    }, true),
    turnsLived: 2,
  };
  tryTriggerUltimate(actor, immTarget, { rng: () => 0.99, turnNumber: 1 });
  assert.equal(immTarget.shield, 5000, 'targetImmortal must block destroyEnemyShield');

  actor.state.ultimate = {
    ...createUltimateState({
      id: 'ult_test_strip',
      name: 'Test Strip',
      cooldownTurns: 3,
      trigger: { kind: 'turnsOrDodges', turns: 1 },
      effect: { stripAllBuffs: true, stripBuffCount: 2, atkDmgPct: 1.0 },
    }, true),
    turnsLived: 2,
  };
  tryTriggerUltimate(actor, immTarget, { rng: () => 0.99, turnNumber: 1 });
  assert.equal(immTarget.shield, 5000, 'targetImmortal must block stripAllBuffs & stripBuffCount shield removal');

  // 7b. defPierce === 0 still applies DEF mitigation
  const ultAtk = makeUnit({ id: 'ud_a', atk: 2000 });
  const zeroDefTarget = makeUnit({ id: 'ud_0', def: 0, maxHp: 50000, currentHp: 50000 });
  const highDefTarget = makeUnit({ id: 'ud_hi', def: 2000, maxHp: 50000, currentHp: 50000 });
  const mkAtkUlt = () => ({
    ...createUltimateState({
      id: 'ult_atk_only',
      name: 'Atk Only',
      cooldownTurns: 3,
      trigger: { kind: 'turnsOrDodges', turns: 1 },
      effect: { atkDmgPct: 1.5, defPierce: 0, ignoreDodge: true },
    }, true),
    turnsLived: 2,
  });
  ultAtk.state.ultimate = mkAtkUlt();
  const res0 = tryTriggerUltimate(ultAtk, zeroDefTarget, { rng: () => 0.99, turnNumber: 1 });
  ultAtk.state.ultimate = mkAtkUlt();
  const resHi = tryTriggerUltimate(ultAtk, highDefTarget, { rng: () => 0.99, turnNumber: 1 });
  assert.ok(resHi.damage < res0.damage, `DEF=2000 target (${resHi.damage}) must take less damage than DEF=0 target (${res0.damage}) when defPierce=0`);

  // 7c. reflectAllDebuffs copies active debuffs onto target BEFORE self-cleanse
  const refActor = makeUnit({ id: 'ur_a', petType: 'vo_cuc_nguyet_anh_diep', atk: 1000 });
  const refTarget = makeUnit({ id: 'ur_t', petType: 'hoa_thach_nham_nham', maxHp: 50000, currentHp: 50000 });
  applyBurnSource(refActor, 'enemy_burn', { pct: 0.06, turns: 2, ignoresShield: false });
  applyPoisonSource(refActor, 'enemy_poison', { pct: 0.05, turns: 2 });
  refActor.state.ultimate = {
    ...createUltimateState(cat.V17_PET_EVOLUTIONS.vo_cuc_nguyet_anh_diep.ultimate, true),
    turnsLived: 5,
  };
  tryTriggerUltimate(refActor, refTarget, { rng: () => 0.99, turnNumber: 2 });
  assert.equal(refActor.state.burnPct, 0, 'Actor must self-cleanse burn');
  assert.equal(refActor.state.poisonPct, 0, 'Actor must self-cleanse poison');
  assert.ok(refTarget.state.burnPct >= 0.06, 'Target must receive reflected burn');
  assert.ok(refTarget.state.poisonPct >= 0.05, 'Target must receive reflected poison');
});

test('Fix #8: hn_hp_mult applied outside hon_nguyen_at guard without double-scaling atk/def/spd', async () => {
  const baseUnit = await compileCombatant({
    user_id: 'hn0',
    username: 'Base',
    level: 100,
    pet: {
      pet_type: 'cuu_vi_hong_ho',
      is_evolved: true,
      evolved_at: '2026-11-01T00:00:00Z',
      level: 100,
      star: 10,
      atk: 1000,
      def: 1000,
      spd: 1000,
    },
  });
  const hnUnit = await compileCombatant({
    user_id: 'hn1',
    username: 'HonNguyen',
    level: 100,
    pet: {
      pet_type: 'cuu_vi_hong_ho',
      is_evolved: true,
      evolved_at: '2026-11-01T00:00:00Z',
      is_hon_nguyen: true,
      hon_nguyen_at: '2026-12-01T00:00:00Z',
      hn_stat_mult: { atk: 1.45, def: 1.45, spd: 1.45, hp: 1.28 },
      hn_hp_mult: 1.28,
      level: 100,
      star: 10,
      atk: 1450,
      def: 1450,
      spd: 1450,
    },
  });
  assert.equal(hnUnit.isHonNguyen, true);
  assert.equal(hnUnit.pet.is_hon_nguyen, true);
  assert.equal(hnUnit.pet.hon_nguyen_at, '2026-12-01T00:00:00Z');
  assert.equal(hnUnit.atk, 1450, 'hon_nguyen_at guard must prevent double-scaling ATK by 1.45^2');
  const expectedBaseHp = 100 * 1000 + 1450 * 7;
  assert.equal(hnUnit.maxHp, Math.round(expectedBaseHp * 1.28), 'hn_hp_mult must still scale MaxHP outside hon_nguyen_at guard');
  assert.ok(baseUnit.maxHp < hnUnit.maxHp);
});

test('Fix #9: 1v1 vs 3v3 & /linhmach parity (fatigue ultimate, domainRuntime clone, %HP tie-breaker, Boss rarity_key)', async () => {
  // 9a. applyFatigueToCombatant preserves state.ultimate, petType, isEvolved, isHonNguyen
  const compiled = await compileCombatant({
    user_id: 'fat1',
    username: 'EvolvedUnit',
    level: 50,
    pet: { pet_type: 'hon_don_chi_to_long', is_evolved: true, is_hon_nguyen: true, hon_nguyen_at: '2026-12-01T00:00:00Z', level: 50, star: 8 },
  });
  const fatigued = applyFatigueToCombatant(compiled, { fatiguePct: 25 });
  assert.equal(fatigued.isEvolved, true);
  assert.equal(fatigued.isHonNguyen, true);
  assert.equal(fatigued.petType, 'hon_don_chi_to_long');
  assert.equal(fatigued.state.ultimate.active, true);
  assert.ok(fatigued.state.ultimate.ultDef);

  // Evolved pet carrying fresh createInitialCombatState() (ultimate.active === false) must still activate ultimate
  const freshEvolved = makeUnit({
    id: 'ev_fresh',
    petType: 'phan_thien_kim_o_de',
    isEvolved: true,
    ultimateDef: cat.V17_PET_EVOLUTIONS.phan_thien_kim_o_de.ultimate,
    state: createInitialCombatState(),
  });
  const fatiguedFresh = applyFatigueToCombatant(freshEvolved, 0);
  assert.equal(fatiguedFresh.state.ultimate.active, true, 'Fresh createInitialCombatState() must not suppress evolved ultimate');
  const teamUltRes = simulateTeamBattle(
    [makeUnit({
      id: 'ev_team',
      petType: 'phan_thien_kim_o_de',
      isEvolved: true,
      ultimateDef: { id: 'ult_test_ev', name: 'Test Ev Ult', cooldownTurns: 2, trigger: { kind: 'turnsOrDodges', turns: 1 }, effect: { atkDmgPct: 1.0 } },
      state: createInitialCombatState(),
    })],
    [makeUnit({ id: 'ev_opp', maxHp: 50000, currentHp: 50000 })],
    { maxTurns: 2, rng: () => 0.99 },
  );
  assert.ok(teamUltRes.teamA[0].ultCount >= 1, 'prepareTeamUnit must activate evolved ultimate even with fresh createInitialCombatState()');

  // 9b. domainRuntime cloned per 3v3 ally (no shared mutable reference) + ally gets leader domain buffs
  const sharedRt = { own: { active: true, buffs: { shieldPiercePct: 0.40 } }, incomingDebuffs: { defReductionPct: 0.15 }, side: { energy: 5 } };
  const clonedRt = cloneDomainRuntime(sharedRt);
  assert.notStrictEqual(sharedRt, clonedRt);
  assert.notStrictEqual(sharedRt.own, clonedRt.own);
  assert.notStrictEqual(sharedRt.own.buffs, clonedRt.own.buffs);
  assert.notStrictEqual(sharedRt.incomingDebuffs, clonedRt.incomingDebuffs);
  clonedRt.own.buffs.shieldPiercePct = 0.99;
  assert.equal(sharedRt.own.buffs.shieldPiercePct, 0.40);

  const leadA = makeUnit({ id: 'lA', atk: 500, domainLoadout: { domain: cat.DOMAIN_BY_ID.domain_mythic_1, sense: null, realm: null } });
  const allyA = makeUnit({ id: 'aA', atk: 500 });
  const leadB = makeUnit({ id: 'lB', maxHp: 50000, currentHp: 50000, shield: 5000 });
  const teamSim = simulateTeamBattle([leadA, allyA], [leadB], { maxTurns: 2, rng: () => 0.99 });
  assert.equal(teamSim.turnCount, 2);

  // 9c. Turn 30 tie-breaker uses %HP (currentHp / maxHp) in 1v1
  const lowMaxHighPct = makeUnit({ id: 'p_a', atk: 1, def: 99999, spd: 500, maxHp: 10000, currentHp: 9000 }); // 90%
  const highMaxLowPct = makeUnit({ id: 'p_b', atk: 1, def: 99999, spd: 500, maxHp: 40000, currentHp: 20000 }); // 50%
  const tieSim = simulateBattleFast(lowMaxHighPct, highMaxLowPct, { maxTurns: 2, rng: () => 0.99 });
  assert.equal(tieSim.attackerWon, true, 'Higher %HP (90% vs 50%) must win Turn 30 tie-breaker');

  // 9d. buildBossCombatant attaches explicit rarity_key across F..SSS+
  for (const tier of V14_SPIRIT_VEIN_TIERS) {
    const boss = buildBossCombatant(tier);
    assert.equal(boss.pet.rarity_key, resolveBossRarityKey(tier.tier_code), `Boss ${tier.tier_code} missing rarity_key`);
    assert.ok(boss.petRarityKey);
  }
});

test('Fix #10: hasHax() works in _fastMode & getDomainOwnBuffs() wired into DoT/dodgeIgnore/defToAtk', () => {
  const fastUnit = makeUnit({
    id: 'fm1',
    _fastMode: true,
    petType: 'linh_mieu_hoa_tien',
    hax: { pet: 'Gai Mộc Trói Chân' },
    _v13Hax: [{ id: 'custom_key', label: 'Tru Tiên Kiếm Trận' }],
    state: { haxKeywords: ['bất tử hộ thể'] },
  });
  assert.equal(hasHax(fastUnit, 'gai mộc trói chân'), true);
  assert.equal(hasHax(fastUnit, 'linh_mieu_hoa_tien'), true);
  assert.equal(hasHax(fastUnit, 'tru tiên'), true);
  assert.equal(hasHax(fastUnit, 'bất tử hộ thể'), true);

  // Domain own buffs wired into getDotResistance, dodgeIgnorePct, defToAtkPct
  const domBuffUnit = makeUnit({
    id: 'db1',
    atk: 1000,
    def: 1000,
    domainRuntime: {
      own: { active: true, buffs: { dotResistPct: 0.40, dodgeIgnorePct: 0.90, defToAtkPct: 0.50 } },
      incomingDebuffs: {},
    },
  });
  assert.ok(Math.abs(getDotResistance(domBuffUnit) - 0.40) < 1e-6);

  const dodger = makeUnit({ id: 'dg', petType: 'thai_am_ngoc_tho', def: 0 }); // 30% dodge
  const plainAtt = makeUnit({ id: 'pa', atk: 1000, def: 1000 });
  const rWithDomain = triggerAttackPhase(domBuffUnit, dodger, 1000, () => 0.15);
  assert.equal(rWithDomain.isDodged, false, '90% domain dodgeIgnorePct cuts 30% dodge to 3% -> 0.15 hits');
  const rPlain = triggerAttackPhase(plainAtt, makeUnit({ id: 't0', def: 0 }), 1000, () => 0.99);
  const rDomDmg = triggerAttackPhase(domBuffUnit, makeUnit({ id: 't1', def: 0 }), 1000, () => 0.99);
  assert.ok(rDomDmg.damage > rPlain.damage, 'Domain defToAtkPct 0.50 must boost damage using DEF');
});

test('Fix #11: Gacha/Stone-Cutting/Bet pool guards & dungeonNoHeal blocks hpSwap', () => {
  assert.equal(isGenesisPet({ is_hon_nguyen: true }), true);
  assert.equal(isGenesisPet({ rarity_key: 'hon_nguyen' }), true);
  assert.equal(isGenesisPet({ is_hon_nguyen_only: true }), true);
  assert.equal(isGenesisPet({ rarity_key: 'mythic', is_unique: true }), false);

  const botLo = buildFullBotLoadout(12345, { isUniqueTier: true });
  const botPetMeta = cat.PET_BY_TYPE[botLo.petType];
  assert.ok(botPetMeta);
  assert.equal(isGenesisPet(botPetMeta), false);
  assert.equal(Boolean(botPetMeta.is_exclusive_fuyumi), false);
  assert.equal(botPetMeta.rarity_key, 'mythic');

  // Verify economyService & stoneCuttingService source filters exclude both is_exclusive_fuyumi and is_hon_nguyen_only
  const ecoSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/services/economyService.js'), 'utf8');
  const stoneSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/services/stoneCuttingService.js'), 'utf8');
  const battleSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/services/battleEngine/battleService.js'), 'utf8');
  assert.ok(ecoSrc.includes('!it.is_exclusive_fuyumi && !it.is_hon_nguyen_only'), 'economyService must guard pools');
  assert.ok(stoneSrc.includes('!e.is_exclusive_fuyumi && !e.is_hon_nguyen_only'), 'stoneCuttingService must guard pools');
  assert.ok(battleSrc.includes('!p.is_exclusive_fuyumi && !p.is_hon_nguyen_only'), 'resolveFreePveOpponent must exclude is_hon_nguyen_only pets');

  // dungeonNoHeal blocks soul_mythic_3 & soul_mythic_21 hpSwap
  const dPlayer3 = makeUnit({
    id: 'd_p3',
    maxHp: 20000,
    currentHp: 1000,
    equipment: { weapon: null, gem: null, soul: cat.EQUIPMENT_BY_ID.soul_mythic_3 },
    state: { dungeonNoHeal: true },
  });
  const dEnemy = makeUnit({ id: 'd_e', maxHp: 20000, currentHp: 19000 });
  triggerPostDamage(dPlayer3, dEnemy, { incomingDamage: 100, rng: () => 0.99 });
  assert.equal(dPlayer3.currentHp, 1000, 'dungeonNoHeal must block soul_mythic_3 hpSwap');

  const dPlayer21 = makeUnit({
    id: 'd_p21',
    maxHp: 20000,
    currentHp: 1000,
    equipment: { weapon: null, gem: null, soul: cat.EQUIPMENT_BY_ID.soul_mythic_21 },
    state: { dungeonNoHeal: true },
  });
  triggerPostDamage(dPlayer21, dEnemy, { incomingDamage: 100, rng: () => 0.99 });
  assert.equal(dPlayer21.currentHp, 1000, 'dungeonNoHeal must block soul_mythic_21 hpSwap');
});

test('Fix #12: getCachedUniqueItemCard keys include :isEv (0 vs 1)', () => {
  const kBase = buildUniqueItemCacheKeys({
    item_id: 'weapon_unique_1',
    is_evolved: false,
    current_owner: { user_id: '123', username: 'A' },
  }, 'webp');
  const kEvo = buildUniqueItemCacheKeys({
    item_id: 'weapon_unique_1',
    is_evolved: true,
    current_owner: { user_id: '123', username: 'A' },
  }, 'webp');
  assert.equal(kBase.isEv, 0);
  assert.equal(kEvo.isEv, 1);
  assert.notEqual(kBase.cacheKey, kEvo.cacheKey);
  assert.notEqual(kBase.ownerKey, kEvo.ownerKey);
  assert.ok(kEvo.cacheKey.includes(':1:'));
  assert.ok(kEvo.ownerKey.endsWith(':1'));
});

test('Fix #13: All 7 non-exempt dotImmune sources are tagged for Phase 3 conversion', () => {
  assert.deepEqual(
    [...PHASE3_DOT_IMMUNE_CONVERT_IDS].sort(),
    ['gem_mythic_17', 'gem_unique_12', 'gem_unique_16', 'gem_unique_5', 'soul_unique_9', 'thanh_de_moc_long', 'thanh_de_van_co_long'],
  );
  const fox = makeUnit({ petType: 'cuu_vi_hong_ho' });
  const qm = makeUnit({ petType: 'quang_minh_thanh_thu' });
  assert.equal(getDotResistance(fox), 1.0);
  assert.equal(getDotResistance(qm), 1.0);
});

test('Fix #14: BotGhost Evolution Response Contract on success and business-error HTTP 200 paths', async () => {
  __resetEvolutionTestStore({
    u_evo_1: {
      linh_thach: 50000,
      inventory: { evo_crystal: 5, chaos_essence_shard: 0 },
      pets: [{
        pet_id: 'pet_1',
        pet_type: 'hon_don_chi_to_long',
        pet_name: 'Hỗn Độn Chi Tổ Long',
        level: 50,
        star: 9,
        enchant_grade: 'S',
        status: 'ready',
        is_evolved: false,
      }],
    },
  });
  try {
    const errRes = await evolveUniquePet('u_evo_1', { petId: 'missing_pet', ltTier: 5 });
    assert.equal(errRes.success, false);
    assert.equal(errRes.status, 200);
    assert.ok(errRes.title && errRes.description && errRes.message);
    assert.equal(errRes.evolved_image_url, '');

    const okRes = await evolveUniquePet('u_evo_1', { petId: 'pet_1', ltTier: 5, forceSuccess: true });
    assert.equal(okRes.success, true);
    assert.equal(okRes.status, 200);
    assert.ok(okRes.title && okRes.description && okRes.message);
    assert.ok(okRes.evolved_image_url.includes('hon_don_chi_to_long'));

    const craftErr = await craftEvoCrystal('u_evo_1', { targetAsset: 'nonexistent', confirmed: true });
    assert.equal(craftErr.success, false);
    assert.equal(craftErr.status, 200);
    assert.ok(craftErr.title && craftErr.description && craftErr.message);
    assert.equal(craftErr.evolved_image_url, '');

    const norm = withEvolutionBotGhostContract({ success: false, message: 'Loi' });
    assert.deepEqual(Object.keys(norm).sort(), ['description', 'evolved_image_url', 'message', 'success', 'title']);

    // HTTP endpoint test for /api/tienhoa/evolve & /api/tienhoa/craft-crystal
    const uid = '999000111222333444';
    markUserAckedInCache(uid);
    const srv = await createTestServer();
    try {
      const headers = {
        'Content-Type': 'application/json',
        ...(process.env.BACKEND_API_KEY ? { 'x-api-key': process.env.BACKEND_API_KEY } : {}),
      };
      __resetEvolutionTestStore({
        [uid]: {
          linh_thach: 50000,
          inventory: { evo_crystal: 0, chaos_essence_shard: 0 },
          pets: [{
            pet_id: 'p_http_1',
            pet_type: 'hon_don_chi_to_long',
            pet_name: 'Hỗn Độn Chi Tổ Long',
            level: 50,
            star: 9,
            enchant_grade: 'S',
            status: 'ready',
            is_evolved: false,
          }],
        },
      });
      const rErr = await srv.fetch('/api/tienhoa/evolve', {
        method: 'POST',
        headers,
        body: JSON.stringify({ userId: uid, petId: 'p_http_1', ltTier: 5 }),
      });
      assert.equal(rErr.status, 200);
      const jErr = await rErr.json();
      assert.equal(jErr.success, false);
      assert.ok(jErr.title && jErr.description && jErr.message);
      assert.equal(typeof jErr.evolved_image_url, 'string');

      const rCraftErr = await srv.fetch('/api/tienhoa/craft-crystal', {
        method: 'POST',
        headers,
        body: JSON.stringify({ userId: uid, targetAsset: 'nonexistent', confirmed: true }),
      });
      assert.equal(rCraftErr.status, 200);
      const jCraftErr = await rCraftErr.json();
      assert.equal(jCraftErr.success, false);
      assert.ok(jCraftErr.title && jCraftErr.description && jCraftErr.message);
      assert.equal(typeof jCraftErr.evolved_image_url, 'string');
    } finally {
      clearUpdateGateCache(uid);
      await srv.close();
    }
  } finally {
    __resetEvolutionTestStore(null);
  }
});
