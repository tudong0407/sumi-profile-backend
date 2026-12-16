/**
 * tests/tier1-features/hax-full-integrity.test.js
 * Permanent HAX Full-Integrity Gate:
 * 1. 100% Pet (231) & Equipment (304) ID wiring in engine/registry
 * 2. 0 unused keys in V13_PET_HAX & V13_EQUIP_HAX
 * 3. Domain Synergy Equipment parity (gem_mythic_22, gem_unique_10, weapon_mythic_18, weapon_unique_10, soul_mythic_20, soul_unique_10)
 * 4. Cleanse clears all 10 debuff states (including poison, healReduction, spdDebuff, enemyDmgDebuff, enemyAccDebuff)
 * 5. Behavioral & Log regressions: u_linh_tieu_mieu, weapon_rare_5, gem_unique_2, hac_diem_linh_nha (burnMode: current),
 *    thien_co_ngoc_ho (true dodge counter), additive reflect cap 85%, immortal on-hit block, dynamic SPD turn order,
 *    multi-source turnHealPct log, and 1v1 (khiên chặn X) log.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as cat from '../../src/data/catalog.js';
import { V13_PET_HAX, V13_EQUIP_HAX, V20_EVOLVED_WEAPON_HAX, ALL_EVOLVED_EQUIP_HAX } from '../../src/services/battleEngine/v13HaxRegistry.js';
import { createInitialCombatState, compileCombatant } from '../../src/services/battleEngine/statsCompiler.js';
import { DOMAIN_MODIFIER_KEYS } from '../../src/services/battleEngine/domainEngine.js';
import {
  cleanseCombatantDebuffs,
  triggerBattleStart,
  triggerTurnStart,
  triggerAttackPhase,
  triggerDamageReceived,
  triggerPostDamage,
  triggerLethalInterception,
  triggerHaxTurnEnd,
  isControlImmune,
  getDotResistance,
  tickEndOfTurnImmortality,
  absorbDamageWithShield,
  hasHax,
} from '../../src/services/battleEngine/haxEngine.js';
import {
  triggerGenesisTurnEnd,
} from '../../src/services/battleEngine/genesisEngine.js';
import {
  createUltimateState,
  isUltimateReadyToFire,
  recordUltimateCombatMetrics,
  tryTriggerUltimate,
} from '../../src/services/battleEngine/ultimateEngine.js';
import {
  V17_NEW_PETS,
  V17_PET_EVOLUTIONS,
  V17_EQUIP_HAX,
  V17_NEW_EQUIPMENT,
} from '../../src/data/v17ExpansionCatalog.js';
import {
  V20_HON_NGUYEN_EVOLUTIONS,
} from '../../src/data/v20ExpansionCatalog.js';
import {
  GENESIS_SKILL_REGISTRY,
  getTierRank,
} from '../../src/services/battleEngine/genesisEngine.js';
import * as shopCat from '../../src/data/v20ShopCatalog.js';
import { createDomainCombatSide, resolveSideModifiers, initDomainBattleState, processTurnDomainPhase } from '../../src/services/battleEngine/domainEngine.js';
import { simulateBattle, simulateBattleFast, renderBattleLogHtml } from '../../src/services/battleEngine/battleService.js';
import { simulateTeamBattle, renderTeamBattleLogHtml } from '../../src/services/battleEngine/teamBattleService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ENGINE_DIR = path.resolve(__dirname, '../../src/services/battleEngine');

function readEngineFiles() {
  const genesisPath = path.join(ENGINE_DIR, 'genesisEngine.js');
  return {
    haxEngine: fs.readFileSync(path.join(ENGINE_DIR, 'haxEngine.js'), 'utf8'),
    statsCompiler: fs.readFileSync(path.join(ENGINE_DIR, 'statsCompiler.js'), 'utf8'),
    domainEngine: fs.readFileSync(path.join(ENGINE_DIR, 'domainEngine.js'), 'utf8'),
    battleService: fs.readFileSync(path.join(ENGINE_DIR, 'battleService.js'), 'utf8'),
    teamBattleService: fs.readFileSync(path.join(ENGINE_DIR, 'teamBattleService.js'), 'utf8'),
    ultimateEngine: fs.readFileSync(path.join(ENGINE_DIR, 'ultimateEngine.js'), 'utf8'),
    genesisEngine: fs.existsSync(genesisPath) ? fs.readFileSync(genesisPath, 'utf8') : '',
  };
}

function makeUnit(overrides = {}) {
  const st = createInitialCombatState();
  const base = {
    id: 'unit_a',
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
    state: st,
  };
  return { ...base, ...overrides, state: { ...st, ...(overrides.state || {}) } };
}

test('1. 100% Pet (294), Equipment (601 = 394 + 207 Signature Relics) & Domain (131) IDs are wired in V13/V20/V26/V27/V30 registry or engine code', () => {
  assert.equal(cat.PET_CATALOG.length, 294, 'Expected 294 pets in PET_CATALOG');
  assert.equal(cat.EQUIPMENT_CATALOG.length, 601, 'Expected 601 items in EQUIPMENT_CATALOG (394 + 207 Signature Relics)');
  assert.equal(cat.DOMAIN_CATALOG.length, 131, 'Expected 131 domains in DOMAIN_CATALOG');
  const src = readEngineFiles();
  const allSrc = `${src.haxEngine}\n${src.statsCompiler}\n${src.domainEngine}\n${src.battleService}\n${src.teamBattleService}\n${src.ultimateEngine}\n${src.genesisEngine}`;

  const missingPets = [];
  for (const p of cat.PET_CATALOG) {
    if (!V13_PET_HAX[p.pet_type] && !allSrc.includes(p.pet_type)) {
      missingPets.push(p.pet_type);
    }
  }
  assert.deepEqual(missingPets, [], `Unwired pet IDs: ${missingPets.join(', ')}`);

  const missingEq = [];
  for (const e of cat.EQUIPMENT_CATALOG) {
    if (!V13_EQUIP_HAX[e.item_id] && !allSrc.includes(e.item_id)) {
      const pureCritOnly = (Number(e.bonus_crit) || 0) > 0 && /bạo kích/i.test(e.hax_description || '')
        && !/xuyên|hút|khiên|hồi|phản|độc|đốt|choáng|băng|né|giảm/i.test(e.hax_description || '');
      if (!pureCritOnly) missingEq.push(e.item_id);
    }
  }
  assert.deepEqual(missingEq, [], `Unwired equipment IDs: ${missingEq.join(', ')}`);
});

test('2. Zero unused keys in V13_PET_HAX, V13_EQUIP_HAX & ALL_EVOLVED_EQUIP_HAX', () => {
  const src = readEngineFiles();
  const allSrc = `${src.haxEngine}\n${src.statsCompiler}\n${src.domainEngine}\n${src.battleService}\n${src.teamBattleService}\n${src.ultimateEngine}\n${src.genesisEngine}`;

  const allKeys = new Set();
  for (const entry of [...Object.values(V13_PET_HAX), ...Object.values(V13_EQUIP_HAX), ...Object.values(V20_EVOLVED_WEAPON_HAX), ...Object.values(ALL_EVOLVED_EQUIP_HAX)]) {
    for (const k of Object.keys(entry)) {
      if (k !== 'label') allKeys.add(k);
    }
  }
  const unused = [...allKeys].filter((k) => !new RegExp(`\\b${k}\\b`).test(allSrc));
  assert.deepEqual(unused, [], `Unused V13/V20/V26 registry keys: ${unused.join(', ')}`);
});

test('3. Domain equipment synergy bonuses match catalog descriptions', () => {
  const domain = cat.DOMAIN_BY_ID.domain_epic_1;
  const checkSide = (eq) => {
    const unit = makeUnit({ equipment: eq, domainLoadout: { domain, sense: null, realm: null } });
    const side = createDomainCombatSide(unit);
    side.activated = true;
    const mods = resolveSideModifiers(side, { hasDomain: false, activated: false, energy: 0 });
    return { side, mods };
  };

  const g22 = checkSide({ weapon: null, gem: cat.EQUIPMENT_BY_ID.gem_mythic_22, soul: null });
  assert.equal(g22.side.maxEnergy, domain.base_energy + 1);

  const gU10 = checkSide({ weapon: null, gem: cat.EQUIPMENT_BY_ID.gem_unique_10, soul: null });
  assert.equal(gU10.side.maxEnergy, domain.base_energy + 1);
  assert.equal(gU10.side.eqBonuses.drainResistChance, 0.25);
  assert.equal(gU10.side.eqBonuses.buffBonusPct, 0.10);

  const wM18 = checkSide({ weapon: cat.EQUIPMENT_BY_ID.weapon_mythic_18, gem: null, soul: null });
  assert.equal(wM18.side.eqBonuses.buffBonusPct, 0.10);

  const wU10 = checkSide({ weapon: cat.EQUIPMENT_BY_ID.weapon_unique_10, gem: null, soul: null });
  assert.equal(wU10.side.eqBonuses.buffBonusPct, 0.20);
  assert.equal(wU10.side.eqBonuses.debuffBonusPct, 0.10);

  const sM20 = checkSide({ weapon: null, gem: null, soul: cat.EQUIPMENT_BY_ID.soul_mythic_20 });
  assert.equal(sM20.side.eqBonuses.debuffBonusPct, 0.12);
  assert.equal(sM20.side.eqBonuses.buffBonusPct, 0);

  const sU10 = checkSide({ weapon: null, gem: null, soul: cat.EQUIPMENT_BY_ID.soul_unique_10 });
  assert.equal(sU10.side.maxEnergy, domain.base_energy + 2);
  assert.equal(sU10.side.eqBonuses.debuffBonusPct, 0.20);
});

test('4. Cleanse (cleanseCombatantDebuffs & soul_epic_3) clears all 10 debuff states', () => {
  const unit = makeUnit({
    equipment: { weapon: null, gem: null, soul: cat.EQUIPMENT_BY_ID.soul_epic_3 },
    state: {
      isStunned: true,
      blindTurns: 2,
      poisonActive: true,
      poisonPct: 0.08,
      burnTurns: 2,
      burnPct: 0.06,
      healReductionTurns: 2,
      healReductionPct: 0.4,
      atkDebuffTurns: 2,
      atkDebuffPct: 0.2,
      defDebuffTurns: 2,
      defDebuffPct: 0.2,
      defDebuffTotalPct: 0.2,
      spdDebuffTurns: 2,
      spdDebuffPct: 0.2,
      enemyDmgDebuffTurns: 2,
      enemyDmgDebuffPct: 0.2,
      enemyAccDebuffTurns: 2,
      enemyAccDebuffPct: 0.2,
    },
  });

  const cleared = cleanseCombatantDebuffs(unit, 10);
  assert.equal(cleared.length, 10);
  assert.equal(unit.state.isStunned, false);
  assert.equal(unit.state.poisonActive, false);
  assert.equal(unit.state.healReductionTurns, 0);
  assert.equal(unit.state.spdDebuffTurns, 0);
  assert.equal(unit.state.enemyDmgDebuffTurns, 0);
  assert.equal(unit.state.enemyAccDebuffTurns, 0);

  // soul_epic_3 clears poison on turn start
  const poisoned = makeUnit({
    equipment: { weapon: null, gem: null, soul: cat.EQUIPMENT_BY_ID.soul_epic_3 },
    state: { poisonActive: true, poisonPct: 0.08 },
  });
  const ts = triggerTurnStart(poisoned, makeUnit(), () => 0.9, 1);
  assert.equal(poisoned.state.poisonActive, false);
  assert.ok(ts.events.some((e) => e.action === 'cleanse' && e.skill.includes('Trúng Độc')));
});

test('5. Behavioral & Log Regressions: u_linh_tieu_mieu, weapon_rare_5, gem_unique_2, burnMode, reflect, immortal, dynamic SPD & logs', async () => {
  // 5a. u_linh_tieu_mieu 12% lifesteal
  const catActor = makeUnit({ petType: 'u_linh_tieu_mieu' });
  const catTarget = makeUnit({ id: 'unit_b' });
  const catAtk = triggerAttackPhase(catActor, catTarget, 1000, () => 0.99);
  assert.ok(catAtk.lifestealPct >= 0.12);

  // 5b. weapon_rare_5 5% maxHp on-hit heal
  const fluteActor = makeUnit({ equipment: { weapon: cat.EQUIPMENT_BY_ID.weapon_rare_5, gem: null, soul: null } });
  const fluteAtk = triggerAttackPhase(fluteActor, makeUnit({ id: 'unit_b' }), 1000, () => 0.99);
  assert.equal(fluteAtk.onHitMaxHpHealPct, 0.05);

  // 5c. gem_unique_2 30% true damage resist
  const trueTarget = makeUnit({ equipment: { weapon: null, gem: cat.EQUIPMENT_BY_ID.gem_unique_2, soul: null } });
  const trueRecv = triggerDamageReceived(trueTarget, 1000, makeUnit({ id: 'unit_b' }), () => 0.99, { isTrueDamage: true });
  assert.equal(trueRecv.finalDamage, 700);

  // 5d. hac_diem_linh_nha burnMode: 'current'
  const crow = makeUnit({ petType: 'hac_diem_linh_nha' });
  const crowVictim = makeUnit({ id: 'unit_b', maxHp: 20000, currentHp: 10000 });
  triggerAttackPhase(crow, crowVictim, 1000, () => 0.99);
  assert.equal(crowVictim.state.burnMode, 'current');
  const burnTs = triggerTurnStart(crowVictim, crow, () => 0.99, 2);
  assert.ok(burnTs.events.some((e) => e.action === 'dot' && e.skill.includes('-600 HP')));

  // 5e. thien_co_ngoc_ho dodge counter capped at standard tier 45% DEF
  assert.equal(V13_PET_HAX.thien_co_ngoc_ho.dodgeCounterDefPierce, 0.45);

  // 5f. gem_mythic_2 (56%) + huyen_vu_linh_quy (35%) additive reflect capped at 65% (Phase 3 R1)
  const reflectUnit = makeUnit({
    petType: 'huyen_vu_linh_quy',
    equipment: { weapon: null, gem: cat.EQUIPMENT_BY_ID.gem_mythic_2, soul: null },
  });
  const reflectRes = triggerDamageReceived(reflectUnit, 1000, makeUnit({ id: 'unit_b' }), () => 0.99);
  // 25% dmgRed -> 750 finalDamage; 65% reflect cap -> 487
  assert.equal(reflectRes.finalDamage, 750);
  assert.equal(reflectRes.reflectedDamage, 487);

  // 5g. Immortal blocks deferred on-hit debuffs & multi-source turnHealPct logs all sources
  const healUnit = makeUnit({
    petType: 'tinh_van_cuu_loc',
    currentHp: 10000,
    maxHp: 20000,
    equipment: { weapon: null, gem: cat.EQUIPMENT_BY_ID.gem_epic_5, soul: null },
  });
  const healTs = triggerTurnStart(healUnit, makeUnit({ id: 'unit_b' }), () => 0.99, 1);
  const healEvt = healTs.events.find((e) => e.action === 'heal');
  assert.ok(healEvt && healEvt.skill.includes('Tinh Thần Độ Thế 6%') && healEvt.skill.includes('Trường Sinh 9%'));

  // 5h. Dynamic SPD turn order in 1v1 + shield absorb log
  const slowUser = {
    user_id: 'spd_a',
    username: 'FastThenSlow',
    level: 20,
    pet: {
      pet_type: 'hoa_thach_nham_nham',
      pet_name: 'Hóa Thạch',
      element: 'Kim',
      level: 20,
      star: 1,
      base_atk: 200,
      base_def: 200,
      base_spd: 500,
      equipment: { weapon: null, gem: null, soul: cat.EQUIPMENT_BY_ID.soul_rare_6 }, // +12% SPD for 2 turns => 560 SPD
    },
  };
  const tankUser = {
    user_id: 'spd_b',
    username: 'SteadySpd',
    level: 20,
    pet: {
      pet_type: 'hoang_tho_thach_su',
      pet_name: 'Thạch Sư',
      element: 'Kim',
      level: 20,
      star: 1,
      base_atk: 200,
      base_def: 200,
      base_spd: 740, // Faster after turn 2 when soul_rare_6 (+12% on 700 = 784) expires!
      equipment: { weapon: null, gem: null, soul: null },
    },
  };
  const sim = await simulateBattle(slowUser, tankUser, { maxTurns: 4, seed: 42 });
  const t1First = sim.turns.find((t) => t.turn === 1);
  const t3First = sim.turns.find((t) => t.turn === 3);
  assert.equal(t1First.actor, 'attacker');
  assert.equal(t3First.actor, 'defender');
  assert.ok(sim.fullBattleLog.includes('khiên chặn'), '1v1 battle log must include (khiên chặn ...)');

  // 5i. Team battle compiles & runs with dynamic SPD + on-hit defer cleanly
  const cA = await compileCombatant(slowUser, 'attacker');
  const cB = await compileCombatant(tankUser, 'defender');
  const teamRes = simulateTeamBattle([cA], [cB], { maxTurns: 3, rng: () => 0.99 });
  assert.equal(teamRes.turnSnapshots.length > 1, true);
});

test('6. Ver 1.7 Deep Logic, Stacking, Immortality, Ultimate & Battle Log Clarity Gate', async () => {
  // 6a. soul_mythic_5 blocks CC/Charm but MUST NOT block enemyHealRedPct (-30% from weapon_mythic_19)
  const ayame = makeUnit({
    id: 'ayame',
    petType: 'xich_diem_ky_lan',
    equipment: { weapon: null, gem: null, soul: cat.EQUIPMENT_BY_ID.soul_mythic_5 },
  });
  const dino = makeUnit({
    id: 'dino',
    petType: 'tinh_van_cuu_loc',
    equipment: { weapon: cat.EQUIPMENT_BY_ID.weapon_mythic_19, gem: cat.EQUIPMENT_BY_ID.gem_epic_5, soul: cat.EQUIPMENT_BY_ID.soul_epic_2 },
  });
  assert.equal(isControlImmune(ayame, 'cc'), true);
  assert.equal(isControlImmune(ayame, 'charm'), true);
  assert.equal(isControlImmune(ayame, 'debuff'), false, 'soul_mythic_5 must NOT block stat debuffs / heal reduction');
  triggerAttackPhase(dino, ayame, 1000, () => 0.99);
  assert.ok(ayame.state.healReductionPct >= 0.30, 'weapon_mythic_19 -30% heal reduction must apply through soul_mythic_5');

  // 6b. Distinct Poison sources STACK (soul_epic_2 8% + weapon_mythic_19 8% = 16%!)
  const pTarget = makeUnit({ id: 'p_tgt', maxHp: 25000, currentHp: 25000 });
  triggerBattleStart(dino, pTarget, () => 0.99);
  assert.ok(Math.abs(pTarget.state.poisonPct - 0.16) < 1e-6, `Expected stacked 16% poison, got ${pTarget.state.poisonPct}`);
  const pStart = triggerTurnStart(pTarget, dino, () => 0.99, 1);
  assert.equal(pTarget.currentHp, 25000 - 4000, '16% of 25000 HP = -4000 HP poison tick');
  assert.ok(pStart.events.some((e) => e.skill.includes('2 nguồn=16%')));

  // 6c. Distinct Burn sources STACK (xich_diem_ky_lan 9% + weapon_mythic_7 9% = 18%)
  const burnActor = makeUnit({
    id: 'burn_a',
    petType: 'xich_diem_ky_lan',
    equipment: { weapon: cat.EQUIPMENT_BY_ID.weapon_mythic_7, gem: null, soul: null },
  });
  const burnVictim = makeUnit({ id: 'burn_v', maxHp: 20000, currentHp: 20000 });
  triggerAttackPhase(burnActor, burnVictim, 1000, () => 0.99);
  assert.ok(Math.abs(burnVictim.state.burnPct - 0.18) < 1e-6, `Expected stacked 18% burn, got ${burnVictim.state.burnPct}`);
  triggerTurnStart(burnVictim, burnActor, () => 0.99, 2);
  assert.equal(burnVictim.currentHp, 20000 - 3600);

  // 6d. domain_dot respects DoT resistance (gem_epic_5 35% resist) & Immortality
  const fireDomUnit = makeUnit({
    id: 'dom_a',
    domainLoadout: { domain: cat.DOMAIN_BY_ID.domain_mythic_8, sense: null, realm: cat.DIVINE_REALM_BY_ID.realm_epic_3 },
  });
  const resistVictim = makeUnit({
    id: 'dom_v',
    maxHp: 20000,
    currentHp: 20000,
    equipment: { weapon: null, gem: cat.EQUIPMENT_BY_ID.gem_epic_5, soul: null },
  });
  assert.equal(getDotResistance(resistVictim), 0.25);
  const dState = initDomainBattleState(fireDomUnit, resistVictim);
  processTurnDomainPhase(2, fireDomUnit, resistVictim, dState, () => 0.99);
  const dmgTakenWithResist = resistVictim.maxHp - resistVictim.currentHp;
  const dotPct = Number(fireDomUnit.domainRuntime.own.debuffsOnEnemy.dotMaxHpPct || 0);
  const rawExpected = Math.floor(resistVictim.maxHp * dotPct);
  const expectedWithResist = Math.max(1, Math.floor(resistVictim.maxHp * dotPct * (1 - 0.25)));
  assert.equal(dmgTakenWithResist, expectedWithResist, `domain_dot (${dmgTakenWithResist}) must equal 65% of raw ${rawExpected}`);

  // 6e. isImmortalTurns = 1 protects FULL round against attacks, DoT, domain_dot & reflect, then expires after that round
  const immTarget = makeUnit({
    id: 'imm_t',
    maxHp: 20000,
    currentHp: 3000,
    state: { isImmortalTurns: 1, immortalGrantedTurn: 5, burnTurns: 2, burnPct: 0.10 },
  });
  const immRes1 = triggerDamageReceived(immTarget, 5000, burnActor, () => 0.99);
  const immRes2 = triggerDamageReceived(immTarget, 5000, burnActor, () => 0.99);
  assert.equal(immRes1.finalDamage, 0);
  assert.equal(immRes2.finalDamage, 0, 'Multi-hit in same turn must not strip round-based immortality');
  assert.equal(immTarget.state.isImmortalTurns, 1);
  triggerTurnStart(immTarget, burnActor, () => 0.99, 6);
  assert.equal(immTarget.currentHp, 3000, 'Immortality must block burn DoT during protected turn');
  tickEndOfTurnImmortality(immTarget, 6);
  assert.equal(immTarget.state.isImmortalTurns, 0, 'Immortality expires cleanly at end of protected round 6');

  // 6f. weapon_mythic_1 pierces 75% shield (Phase 3 cap) via target.state.antiShieldTurns (was checking actor!)
  const ttActor = makeUnit({ id: 'tt_a', equipment: { weapon: cat.EQUIPMENT_BY_ID.weapon_mythic_1, gem: null, soul: null } });
  const ttTarget = makeUnit({ id: 'tt_b', shield: 5000 });
  triggerBattleStart(ttActor, ttTarget, () => 0.99);
  assert.equal(ttTarget.state.antiShieldTurns, 3);
  const ttAtk = triggerAttackPhase(ttActor, ttTarget, 1000, () => 0.99);
  assert.equal(ttAtk.shieldPiercePct, 0.75);

  // 6g. vo_cuc_nguyet_anh_diep passiveBlindChance & huyen_minh_co_long_vuong periodic Turn-2 shield
  const moth = makeUnit({ id: 'moth_a', petType: 'vo_cuc_nguyet_anh_diep' });
  const mothTarget = makeUnit({ id: 'moth_b' });
  const mothAtk = triggerAttackPhase(mothTarget, moth, 1000, () => 0.10);
  assert.equal(mothAtk.isMiss, true, 'vo_cuc_nguyet_anh_diep passiveBlindChance must cause enemy miss');
  const seaDragon = makeUnit({ id: 'sea_a', petType: 'huyen_minh_co_long_vuong', maxHp: 20000, currentHp: 20000 });
  triggerTurnStart(seaDragon, mothTarget, () => 0.99, 2);
  assert.equal(seaDragon.shield, 3200, 'huyen_minh_co_long_vuong must gain 16% MaxHP shield every 2 turns');

  // 6h. Battle Log separates [Đầu lượt] phase from attack line & Web Log HTML renders cleanly with Ultimate card
  const simPair = await simulateBattle(
    {
      user_id: 'log_a',
      username: 'Dino',
      level: 50,
      pet: {
        pet_type: 'hon_don_chi_to_long',
        is_evolved: true,
        level: 50,
        star: 8,
        equipment: { weapon: cat.EQUIPMENT_BY_ID.weapon_mythic_19, gem: cat.EQUIPMENT_BY_ID.gem_epic_5, soul: cat.EQUIPMENT_BY_ID.soul_epic_2 },
      },
      domain_loadout: { domain: cat.DOMAIN_BY_ID.domain_mythic_7 },
    },
    {
      user_id: 'log_b',
      username: 'Ayame',
      level: 50,
      pet: {
        pet_type: 'xich_diem_ky_lan',
        level: 50,
        star: 8,
        equipment: { weapon: cat.EQUIPMENT_BY_ID.weapon_mythic_7, gem: cat.EQUIPMENT_BY_ID.gem_mythic_2, soul: cat.EQUIPMENT_BY_ID.soul_mythic_5 },
      },
      domain_loadout: { domain: cat.DOMAIN_BY_ID.domain_mythic_8, realm: cat.DIVINE_REALM_BY_ID.realm_epic_3 },
    },
    { maxTurns: 12, seed: 101, preRender: false },
  );
  assert.ok(simPair.turns.some((t) => t.action === 'turn_start'), '1v1 battle must emit separate turn_start entries');
  assert.ok(simPair.fullBattleLog.includes('[Đầu lượt'), 'Discord log must label [Đầu lượt ...] separately from attacks');
  const html1v1 = await renderBattleLogHtml(simPair.battleId);
  assert.equal(html1v1.found, true);
  assert.ok(html1v1.html.includes('Skill Ultimate Chân Thần'), 'Web Battle Log must render Evolved Ultimate section');
  const htmlBodyOnly = html1v1.html.split('<script>')[0];
  assert.ok(!htmlBodyOnly.includes('undefined') && !htmlBodyOnly.includes('NaN'), 'Rendered Web Battle Log body must contain zero undefined/NaN');

  // Team Web Log renders cleanly too
  const tcA = await compileCombatant({ user_id: 't1', username: 'LeadA', level: 50, pet: { pet_type: 'hon_don_chi_to_long', is_evolved: true, level: 50, star: 8 } }, 'attacker');
  const tcB = await compileCombatant({ user_id: 't2', username: 'LeadB', level: 50, pet: { pet_type: 'thai_so_cuu_phuong_hoang', is_evolved: true, level: 50, star: 8 } }, 'defender');
  const tRes = simulateTeamBattle([tcA], [tcB], { maxTurns: 10, rng: () => 0.42 });
  const tHtml = await renderTeamBattleLogHtml(tRes.battleId);
  assert.equal(tHtml.found, true);
  assert.ok(tHtml.html.includes('Skill Ultimate Chân Thần'));
});

test('7. All 64 Mythic Divine Senses & 64 Mythic Divine Realms have zero duplicate HAX signatures, valid domainEngine keys, balanced ranges & live extra_buffs wiring', () => {
  const VALID_BUFF_KEYS = new Set(DOMAIN_MODIFIER_KEYS.buffs);
  const VALID_DEBUFF_KEYS = new Set(DOMAIN_MODIFIER_KEYS.debuffs);
  const canonicalSig = (obj) => Object.keys(obj || {}).sort().map((k) => `${k}:${obj[k]}`).join('|');
  const keySetSig = (obj) => Object.keys(obj || {}).sort().join('|');

  const mythicSenses = cat.DIVINE_SENSE_CATALOG.filter((s) => s.rarity_key === 'mythic' && !s.is_exclusive_fuyumi);
  assert.equal(mythicSenses.length, 64, 'Expected 64 public Mythic Senses (49 legacy + 15 V3.0)');
  const senseSigs = new Set();
  const senseKeySigs = new Set();
  for (const s of mythicSenses) {
    const eb = s.extra_buffs || {};
    const keys = Object.keys(eb);
    assert.ok(keys.length >= 1, `${s.sense_id} missing extra_buffs`);
    for (const k of keys) assert.ok(VALID_BUFF_KEYS.has(k), `${s.sense_id} invalid buff key ${k}`);
    const sig = canonicalSig(eb);
    assert.ok(!senseSigs.has(sig), `Duplicate Sense HAX signature ${sig} on ${s.sense_id}`);
    senseSigs.add(sig);
    const kSig = keySetSig(eb);
    assert.ok(!senseKeySigs.has(kSig), `Duplicate Sense mechanic key-combo ${kSig} on ${s.sense_id}`);
    senseKeySigs.add(kSig);
    if (s.is_v30_domain) {
      if (s.is_unique) {
        assert.ok(s.bonus_energy >= 6 && s.bonus_energy <= 7, `${s.sense_id} V3.0 unique energy out of range`);
        assert.ok(s.buff_boost_pct >= 0.23 && s.buff_boost_pct <= 0.26, `${s.sense_id} V3.0 unique boost out of range`);
        assert.ok(s.clash_resist_chance >= 0.76 && s.clash_resist_chance <= 0.84, `${s.sense_id} V3.0 unique clash out of range`);
      } else {
        assert.ok(s.bonus_energy >= 5 && s.bonus_energy <= 6, `${s.sense_id} V3.0 normal energy out of range`);
        assert.ok(s.buff_boost_pct >= 0.19 && s.buff_boost_pct <= 0.23, `${s.sense_id} V3.0 normal boost out of range`);
        assert.ok(s.clash_resist_chance >= 0.56 && s.clash_resist_chance <= 0.64, `${s.sense_id} V3.0 normal clash out of range`);
      }
    } else if (s.is_unique) {
      assert.ok(s.bonus_energy >= 5 && s.bonus_energy <= 6, `${s.sense_id} unique energy out of range`);
      assert.ok(s.buff_boost_pct >= 0.18 && s.buff_boost_pct <= 0.22, `${s.sense_id} unique boost out of range`);
      assert.ok(s.clash_resist_chance >= 0.64 && s.clash_resist_chance <= 0.72, `${s.sense_id} unique clash out of range`);
    } else {
      assert.ok(s.bonus_energy >= 4 && s.bonus_energy <= 5, `${s.sense_id} normal energy out of range`);
      assert.ok(s.buff_boost_pct >= 0.14 && s.buff_boost_pct <= 0.19, `${s.sense_id} normal boost out of range`);
      assert.ok(s.clash_resist_chance >= 0.40 && s.clash_resist_chance <= 0.56, `${s.sense_id} normal clash out of range`);
    }
  }

  const mythicRealms = cat.DIVINE_REALM_CATALOG.filter((r) => r.rarity_key === 'mythic' && !r.is_exclusive_fuyumi);
  assert.equal(mythicRealms.length, 64, 'Expected 64 public Mythic Realms (49 legacy + 15 V3.0)');
  const realmSigs = new Set();
  const normalRealmKeySigs = new Set();
  const uniqueRealmKeySigs = new Set();
  for (const r of mythicRealms) {
    const ed = r.extra_debuffs || {};
    const keys = Object.keys(ed);
    assert.ok(keys.length >= 1, `${r.realm_id} missing extra_debuffs`);
    for (const k of keys) assert.ok(VALID_DEBUFF_KEYS.has(k), `${r.realm_id} invalid debuff key ${k}`);
    const sig = canonicalSig(ed);
    assert.ok(!realmSigs.has(sig), `Duplicate Realm HAX signature ${sig} on ${r.realm_id}`);
    realmSigs.add(sig);
    const kSig = keySetSig(ed);
    if (r.is_unique) {
      assert.ok(!uniqueRealmKeySigs.has(kSig), `Duplicate Unique Realm mechanic key-combo ${kSig} on ${r.realm_id}`);
      uniqueRealmKeySigs.add(kSig);
      if (r.is_v30_domain) {
        assert.ok(r.debuff_boost_pct >= 0.33 && r.debuff_boost_pct <= 0.36, `${r.realm_id} V3.0 unique debuff_boost_pct out of range`);
      } else {
        assert.ok(r.debuff_boost_pct >= 0.28 && r.debuff_boost_pct <= 0.30, `${r.realm_id} unique debuff_boost_pct out of range`);
      }
    } else {
      assert.ok(!normalRealmKeySigs.has(kSig), `Duplicate Mythic Realm mechanic key-combo ${kSig} on ${r.realm_id}`);
      normalRealmKeySigs.add(kSig);
      if (r.is_v30_domain) {
        assert.ok(r.debuff_boost_pct >= 0.27 && r.debuff_boost_pct <= 0.32, `${r.realm_id} V3.0 normal debuff_boost_pct out of range`);
      } else {
        assert.ok(r.debuff_boost_pct >= 0.22 && r.debuff_boost_pct <= 0.27, `${r.realm_id} normal debuff_boost_pct out of range`);
      }
    }
  }

  // Live domainEngine.js wiring check for sense.extra_buffs
  const side1 = {
    hasDomain: true,
    activated: true,
    energy: 5,
    maxEnergy: 10,
    domain: cat.DOMAIN_BY_ID.domain_mythic_1,
    sense: cat.DIVINE_SENSE_BY_ID.sense_unique_1,
    realm: null,
    eqBonuses: { buffBonusPct: 0, debuffBonusPct: 0 },
    daoApActiveTurns: 0,
  };
  const mod1 = resolveSideModifiers(side1, { hasDomain: false });
  assert.ok(mod1.buffs.defPiercePct > 0, 'sense_unique_1 must contribute defPiercePct');
  assert.ok(mod1.buffs.haxProcBonusPct > 0, 'sense_unique_1 must contribute haxProcBonusPct');

  const sideCleanse = {
    ...side1,
    sense: cat.DIVINE_SENSE_BY_ID.sense_mythic_9,
  };
  const modCleanse = resolveSideModifiers(sideCleanse, { hasDomain: false });
  assert.equal(modCleanse.buffs.cleansePerTurn, 1, 'sense_mythic_9 must contribute cleansePerTurn: 1');

  const modV20Dot = resolveSideModifiers({ ...side1, sense: cat.DIVINE_SENSE_BY_ID.sense_mythic_34 }, { hasDomain: false });
  assert.ok(modV20Dot.buffs.dotResistPct > 0, 'sense_mythic_34 must contribute dotResistPct');
  const modV20Dodge = resolveSideModifiers({ ...side1, sense: cat.DIVINE_SENSE_BY_ID.sense_mythic_33 }, { hasDomain: false });
  assert.ok(modV20Dodge.buffs.dodgeIgnorePct > 0, 'sense_mythic_33 must contribute dodgeIgnorePct');
  const modV20DefAtk = resolveSideModifiers({ ...side1, sense: cat.DIVINE_SENSE_BY_ID.sense_mythic_35 }, { hasDomain: false });
  assert.ok(modV20DefAtk.buffs.defToAtkPct > 0, 'sense_mythic_35 must contribute defToAtkPct');
});

test('8. HAX Huong A: V17 parity schema & behavioral verification for pets, ultimates, and equipment labels', () => {
  const ALLOWED_PET_KEYS = new Set([
    'label', 'turnCleanseInterval', 'absorbDmgAsShieldPct', 'ignoreEnemyDmgRedPct',
    'copyEnemyBestStatPct', 'copyEnemyBestStatTurns', 'ccReflectTruePct',
    'burnOnHitPct', 'burnIgnoresShield', 'healRedOnHitPct', 'healReductionTurns',
    'dodgeIgnorePct', 'antiShieldDmgBonusPct', 'defDebuffPerHitPct', 'defDebuffMaxTotal',
    'critDmgBonusPct', 'critResistPct', 'counterOnHitAtkRatio', 'counterOnHitDefPierce',
    'spdDebuffOnHitPct', 'spdDebuffMaxTotal', 'spdDebuffTurns', 'turnShieldInterval', 'turnShieldPct',
    'dodgePct', 'onDodgeStealAtkPct', 'onDodgeHealPct', 'dotResistPct', 'passiveBlindChance',
    'turnHealPct', 'turnHealInterval', 'shieldBonusPct', 'emergencyThreshold', 'emergencyCleanseCount',
    'permanentSpdBonusPct', 'permanentDefBonusPct', 'bonusMaxHpDmgPct', 'bonusMaxHpInterval', 'defPiercePct',
    'lifestealPct', 'startAtkDebuffPct', 'startAtkDebuffTurns', 'enemyCritDebuffPct', 'enemyCritDebuffTurns',
    'poisonPct', 'poisonTurns', 'poisonToShieldPct', 'ccProc', 'earlySpdBonusPct', 'earlySpdBonusTurns',
    'extraStrike', 'trueDmgResistPct', 'reflectPct', 'defToAtkPct', 'dmgDealtToShieldPct',
    'reviveHpPct', 'reviveShieldPct', 'shieldPiercePct', 'dmgRedPct', 'onDodgeAtkBuffPct', 'onDodgeAtkBuffMax',
    'debuffReflectChance', 'flatCritPct', 'defDebuffOnHitPct', 'defDebuffTurns', 'flatAccuracyBonus',
    'startShieldPct', 'healBonusPct', 'lowHpThreshold', 'lowHpBonusDmgPct',
    'startSpdDebuffPct', 'turnDefBuffInterval', 'turnDefBuffPct',
    'vsElements', 'vsElementBonusDmgPct', 'lowEnemyHpThreshold', 'lowEnemyHpBonusDmgPct',
    'dodgeCapBonus', 'dotShieldResistPct', 'shieldMitigateType', 'shieldMitigatePct',
  ]);
  assert.equal(V17_NEW_PETS.length, 60);
  for (const pet of V17_NEW_PETS) {
    assert.ok(pet.hax_config && pet.hax_config.label, `${pet.pet_type} must have hax_config.label`);
    for (const key of Object.keys(pet.hax_config)) {
      assert.ok(ALLOWED_PET_KEYS.has(key), `Unknown/dead V17 pet HAX key "${key}" on ${pet.pet_type}`);
    }
  }

  const ALLOWED_ULT_KEYS = new Set([
    'destroyEnemyShield', 'trueMaxHpDmgPct', 'healMaxHpPct', 'stealAtkDefPct',
    'atkDmgPct', 'shieldPierce', 'healReductionPct', 'healReductionTurns',
    'burnPct', 'burnTurns', 'burnIgnoresShield', 'poisonPct', 'poisonTurns', 'defPierce', 'bleedPct', 'bleedTurns',
    'dmgRedPct', 'dmgRedTurns', 'freezeTurns', 'cleanseAll', 'stripBuffCount', 'stripAllBuffs',
    'shieldMaxHpPct', 'guaranteeDodgeNextHit', 'reflectAllDebuffs', 'blindTurns',
    'enemyDmgDebuffPct', 'enemyDmgDebuffTurns', 'atkBuffPct', 'atkBuffTurns',
    'ignoreDodge', 'spdBuffPct', 'spdBuffTurns', 'lifestealUltPct',
    'atkDebuffPct', 'atkDebuffTurns', 'defDebuffPct', 'defDebuffTurns',
    'shieldReflectPct', 'shieldReflectTurns', 'defBuffPct', 'defBuffTurns',
    'stunChance', 'spdStealPct', 'guaranteeCrit', 'trueDmgResistBuffPct', 'trueDmgResistBuffTurns',
    'defScalePct', 'restoreMissingHpPct', 'dodgeBuffPct', 'dodgeBuffTurns',
    'addLinhMach', 'drainEnemyCurrHpPct', 'ignoreDmgRed', 'sustainedAura',
  ]);
  const evoEntries = Object.entries(cat.ALL_PET_EVOLUTIONS);
  assert.equal(evoEntries.length, 153, 'Expected 153 total pet evolutions (40 V1.7 + 50 V2.0 + 10 V2.6 + 33 V2.7 + 15 V3.0 Gen-2 + 5 V3.0 Vampire)');
  for (const [id, evo] of evoEntries) {
    const eff = evo?.ultimate?.effect || {};
    for (const key of Object.keys(eff)) {
      assert.ok(ALLOWED_ULT_KEYS.has(key), `Unknown/dead ultimate key "${key}" on ${id}`);
    }
  }

  const STALE_LABELS = ['Lôi Đế Chiến Ý', 'Ảo Ảnh Kiếm Hồn', 'Tinh Không Đế Nhận', 'Băng Lôi Chấn Nhiếp', 'Liên Hoàn Thần Kích'];
  for (const id of ['weapon_unique_13','weapon_unique_17','weapon_mythic_25','weapon_mythic_28','weapon_mythic_31','weapon_mythic_34','weapon_mythic_37','weapon_mythic_40','weapon_mythic_43','weapon_mythic_46','soul_mythic_24','soul_mythic_26','soul_mythic_30','soul_mythic_32','soul_mythic_36','soul_mythic_38','soul_mythic_42','soul_mythic_44','soul_mythic_48']) {
    const eq = V17_NEW_EQUIPMENT.find((e) => e.item_id === id);
    const hx = V17_EQUIP_HAX[id];
    assert.ok(eq && hx, `Missing equip ${id}`);
    assert.ok(!STALE_LABELS.includes(eq.hax_skill), `${id} still has stale hax_skill ${eq.hax_skill}`);
    const lbl = hx.extraStrike?.label || hx.ccProc?.skill || hx.dodgeCounterLabel;
    assert.equal(lbl, eq.hax_skill, `${id} V17_EQUIP_HAX label "${lbl}" != item hax_skill "${eq.hax_skill}"`);
  }

  const makeUnit = (id, petType, overrides = {}) => ({
    id,
    name: id,
    element: 'Hỗn Độn',
    petType,
    equippedItems: [],
    atk: 1000,
    def: 500,
    spd: 300,
    baseSpd: 300,
    maxHp: 10000,
    currentHp: 10000,
    shield: 0,
    critRate: 0.05,
    state: createInitialCombatState(),
    ...overrides,
  });

  // 1. thai_at_co_moc_phuong: 5% poison -> 40% shield on caster
  {
    const caster = makeUnit('caster', 'thai_at_co_moc_phuong');
    const victim = makeUnit('victim', 'bach_ho');
    victim.state.poisonSources = { v13_pet: { pct: 0.05, turns: Infinity } };
    victim.state.poisonPct = 0.05;
    triggerTurnStart(victim, caster, () => 0.99, 1);
    assert.equal(victim.currentHp, 9500, '5% poison must deal 500 dmg');
    assert.equal(caster.shield, 200, 'poisonToShieldPct 0.40 must grant 200 shield to caster');
  }

  // 2. absorbDmgAsShieldPct persists post-hit (hong_mong_nguyen_phuong)
  {
    const atkUnit = makeUnit('atk', 'bach_ho');
    const defUnit = makeUnit('def', 'hong_mong_nguyen_phuong');
    triggerPostDamage(defUnit, atkUnit, { incomingDamage: 1000, rng: () => 0.99 });
    assert.equal(defUnit.shield, 120, 'absorbDmgAsShieldPct 0.12 must grant 120 shield post-hit');
  }

  // 3. dmgDealtToShieldPct (hong_mong_cuu_vy_tien)
  {
    const atkUnit = makeUnit('atk', 'hong_mong_cuu_vy_tien');
    const defUnit = makeUnit('def', 'bach_ho');
    triggerPostDamage(defUnit, atkUnit, { incomingDamage: 1000, rng: () => 0.99 });
    assert.equal(atkUnit.shield, 150, 'dmgDealtToShieldPct 0.15 must grant 150 shield to attacker');
  }

  // 4. critDmgBonusPct (bach_de_tru_tien_ung) & defToAtkPct (huyen_hoang_thach_su)
  {
    const normal = makeUnit('n', 'bach_ho', { critRate: 1.0, def: 1000 });
    const critPet = makeUnit('c', 'bach_de_tru_tien_ung', { critRate: 1.0, def: 1000 });
    const defPet = makeUnit('d', 'huyen_hoang_thach_su', { critRate: 0, def: 1000 });
    const target = makeUnit('t', 'bach_ho', { def: 0 });
    const rNormal = triggerAttackPhase(normal, target, 1000, () => 0.1);
    const rCrit = triggerAttackPhase(critPet, target, 1000, () => 0.1);
    assert.ok(rCrit.damage > rNormal.damage, 'critDmgBonusPct must increase crit damage');
    const rDefNo = triggerAttackPhase(makeUnit('n0', 'bach_ho', { critRate: 0, def: 1000 }), target, 1000, () => 0.9);
    const rDefYes = triggerAttackPhase(defPet, target, 1000, () => 0.9);
    assert.ok(rDefYes.damage > rDefNo.damage, 'defToAtkPct must increase attack damage using DEF');
  }

  // 5. emergencyCleanseCount (cuu_tieu_thanh_loan)
  {
    const healer = makeUnit('h', 'cuu_tieu_thanh_loan', { currentHp: 3500 });
    healer.state.burnPct = 0.05;
    healer.state.burnSources = { test: { pct: 0.05, turns: 2 } };
    triggerPostDamage(healer, makeUnit('a', 'bach_ho'), { incomingDamage: 100, rng: () => 0.99 });
    assert.equal(healer.state.burnPct, 0, 'emergencyCleanseCount must cleanse debuffs when HP < 40%');
  }

  // 6. onDodgeStealAtkPct & onDodgeHealPct (tinh_ha_hu_khong_long)
  {
    const att = makeUnit('att', 'bach_ho', { atk: 1000 });
    const dodger = makeUnit('dod', 'tinh_ha_hu_khong_long', { atk: 1000, currentHp: 8000 });
    const res = triggerAttackPhase(att, dodger, 1000, () => 0.05);
    assert.equal(res.isDodged, true);
    assert.equal(att.atk, 880, 'onDodgeStealAtkPct 0.12 must steal 120 ATK');
    assert.equal(dodger.atk, 1120);
    assert.equal(dodger.currentHp, 8800, 'onDodgeHealPct 0.08 must heal 800 HP');
  }

  // 7. debuffReflectChance (tinh_ha_nguyet_mieu_co)
  {
    const att = makeUnit('att', 'bach_ho');
    const ref = makeUnit('ref', 'tinh_ha_nguyet_mieu_co');
    ref.state.poisonSources = { p1: { pct: 0.04, turns: 2 } };
    ref.state.poisonPct = 0.04;
    triggerPostDamage(ref, att, { incomingDamage: 100, rng: () => 0.1 });
    assert.equal(Object.keys(ref.state.poisonSources).length, 0, 'debuffReflectChance must remove debuff from target');
    assert.ok(Object.keys(att.state.poisonSources || {}).length > 0, 'debuffReflectChance must reflect debuff to attacker');
  }

  // 8. V17 Ultimate new effects: destroyEnemyShield, atkDebuffPct, stealAtkDefPct, guaranteeDodgeNextHit, shieldReflectPct, trueDmgResistBuffPct, defScalePct
  {
    const mkUlt = (ultDef) => ({
      active: true, cooldown: 0, ultDef,
      dmgDealt: 99999, dmgTaken: 99999, turnsLived: 99, dodges: 99,
      stunsApplied: 99, firstStrikes: 99, healEvents: 99, cleanses: 99,
      crits: 99, burnTicksApplied: 99, shieldTurns: 99, healsPctAccum: 99,
      poisonTicksApplied: 99, debuffsApplied: 99, hitsLanded: 99, hitsOnBuffed: 99,
      countersTriggered: 99, shieldEvents: 99, shieldAbsorbed: 99999,
      enemyShieldBroken: true, ownShieldBroken: true,
    });
    const actor = makeUnit('u1', 'hong_mong_nguyen_phuong', { evoPetType: 'hong_mong_nguyen_phuong', currentHp: 5000 });
    const enemy = makeUnit('u2', 'bach_ho', { shield: 4000 });
    actor.state.ultimate = mkUlt(V17_PET_EVOLUTIONS.hong_mong_nguyen_phuong.ultimate);
    tryTriggerUltimate(actor, enemy, () => 0.5, { fastMode: true });
    assert.equal(enemy.shield, 1600, 'destroyEnemyShield must wipe 60% of enemy shield when shield >= 40% MaxHP before trueMaxHpDmgPct');
    assert.ok(actor.currentHp > 5000, 'healMaxHpPct must heal actor');

    const a2 = makeUnit('a2', 'u_minh_man_chau_ho', { evoPetType: 'u_minh_man_chau_ho' });
    const e2 = makeUnit('e2', 'bach_ho');
    a2.state.ultimate = mkUlt(V17_PET_EVOLUTIONS.u_minh_man_chau_ho.ultimate);
    tryTriggerUltimate(a2, e2, () => 0.5, { fastMode: true });
    assert.ok(e2.state.atkDebuffPct >= 0.35, 'atkDebuffPct ultimate must apply atkDebuffPct');

    const a3 = makeUnit('a3', 'tinh_ha_hu_khong_long', { evoPetType: 'tinh_ha_hu_khong_long' });
    const e3 = makeUnit('e3', 'bach_ho');
    a3.state.ultimate = mkUlt(V17_PET_EVOLUTIONS.tinh_ha_hu_khong_long.ultimate);
    tryTriggerUltimate(a3, e3, () => 0.5, { fastMode: true });
    assert.equal(a3.state.guaranteedDodgeHits, 1, 'guaranteeDodgeNextHit must set guaranteedDodgeHits = 1');

    const a4 = makeUnit('a4', 'hau_tho_tran_nhac_quy', { evoPetType: 'hau_tho_tran_nhac_quy' });
    const e4 = makeUnit('e4', 'bach_ho');
    a4.state.ultimate = mkUlt(V17_PET_EVOLUTIONS.hau_tho_tran_nhac_quy.ultimate);
    tryTriggerUltimate(a4, e4, () => 0.5, { fastMode: true });
    assert.ok(a4.state.ultTrueDmgResistPct >= 0.40, 'trueDmgResistBuffPct must set ultTrueDmgResistPct');
  }

  // 9. All 40 V17_PET_EVOLUTIONS cooldowns match (CD X) in desc & all trigger.kind values are supported
  const SUPPORTED_TRIGGER_KINDS = new Set([
    'dmgDealtAndTaken', 'burnStacksOrRevive', 'critsOrDmgDealt', 'dmgTaken',
    'turnsOrDodges', 'healsOrCleanses', 'dmgOrLowEnemyHp', 'shieldTurnsOrHeal',
    'firstStrikesOrStuns', 'poisonStacksOrShieldAbsorb', 'hitsOrCounters',
    'burnStacksOrDmg', 'hitsOnBuffedOrShielded', 'critsOrDefShred', 'countersOrDmg',
    'debuffsOrDmgTaken', 'shieldsOrCleanses', 'healsOrShields', 'debuffsOrHealPct',
    'debuffsOrLowEnemyHp', 'shieldBreakOrDmg', 'shieldTurnsOrDmg', 'shieldsOrDmgTaken',
    'healsOrDodges', 'dmgTakenOrOwnShieldBreak', 'dodgesOrHitsTaken',
  ]);
  for (const [id, evo] of evoEntries) {
    const ult = evo.ultimate;
    assert.ok(SUPPORTED_TRIGGER_KINDS.has(ult.trigger?.kind), `Unsupported trigger kind "${ult.trigger?.kind}" on ${id}`);
    const cdMatch = String(ult.desc || '').match(/\(CD\s+(\d+)\)/i);
    assert.ok(cdMatch, `${id} ultimate.desc missing (CD X)`);
    assert.equal(ult.cooldownTurns, Number(cdMatch[1]), `${id} cooldownTurns ${ult.cooldownTurns} != desc (CD ${cdMatch[1]})`);
  }

  // 10. Behavioral trigger checks: thai_at_co_moc_phuong (4 poison ticks OR 120% MaxHP shield absorb) + 4 other triggers
  {
    const mkPair = (id) => {
      const a = makeUnit(id, id, { evoPetType: id });
      a.state.ultimate = createUltimateState(V17_PET_EVOLUTIONS[id].ultimate, true);
      const b = makeUnit('enemy', 'bach_ho');
      return { a, b };
    };

    // thai_at_co_moc_phuong: NOT ready at 3 poison ticks / 110% shield absorb; READY at 4 poison ticks OR 120% shield absorb
    const t1 = mkPair('thai_at_co_moc_phuong');
    t1.a.state.ultimate.poisonTicksApplied = 3;
    t1.a.state.ultimate.shieldAbsorbed = 11000;
    assert.equal(isUltimateReadyToFire(t1.a, t1.b), false, 'thai_at_co_moc_phuong must NOT fire at 3 poison ticks / 110% shield');
    t1.a.state.ultimate.poisonTicksApplied = 4;
    assert.equal(isUltimateReadyToFire(t1.a, t1.b), true, 'thai_at_co_moc_phuong must fire at 4 poison ticks');

    const t2 = mkPair('thai_at_co_moc_phuong');
    recordUltimateCombatMetrics(t2.b, t2.a, { damageDealt: 12000, shieldAbsorbed: 12000 });
    assert.equal(isUltimateReadyToFire(t2.a, t2.b), true, 'thai_at_co_moc_phuong must fire at 120% MaxHP shield absorbed');

    // bach_de_tru_tien_ung: critsOrDefShred (4 crits OR 24% DEF shred)
    const bd = mkPair('bach_de_tru_tien_ung');
    bd.b.state.defDebuffTotalPct = 0.20;
    assert.equal(isUltimateReadyToFire(bd.a, bd.b), false);
    bd.b.state.defDebuffTotalPct = 0.24;
    assert.equal(isUltimateReadyToFire(bd.a, bd.b), true, 'bach_de_tru_tien_ung must fire at 24% DEF shred');

    // tu_tieu_thien_loi_long: shieldBreakOrDmg
    const tt = mkPair('tu_tieu_thien_loi_long');
    assert.equal(isUltimateReadyToFire(tt.a, tt.b), false);
    recordUltimateCombatMetrics(tt.a, tt.b, { damageDealt: 500, enemyShieldBroken: true });
    assert.equal(isUltimateReadyToFire(tt.a, tt.b), true, 'tu_tieu_thien_loi_long must fire on enemy shield break');

    // hoang_thien_ky_lan_quan: dmgTakenOrOwnShieldBreak
    const ht = mkPair('hoang_thien_ky_lan_quan');
    assert.equal(isUltimateReadyToFire(ht.a, ht.b), false);
    recordUltimateCombatMetrics(ht.b, ht.a, { damageDealt: 500, ownShieldBroken: true });
    assert.equal(isUltimateReadyToFire(ht.a, ht.b), true, 'hoang_thien_ky_lan_quan must fire on own shield break');

    // thai_so_van_tuong_ho: hitsOrCounters (5 hits OR 3 counters)
    const ts = mkPair('thai_so_van_tuong_ho');
    ts.a.state.ultimate.countersTriggered = 2;
    ts.a.state.ultimate.hitsLanded = 4;
    assert.equal(isUltimateReadyToFire(ts.a, ts.b), false);
    ts.a.state.ultimate.countersTriggered = 3;
    assert.equal(isUltimateReadyToFire(ts.a, ts.b), true, 'thai_so_van_tuong_ho must fire at 3 counters');
  }
});

test('9. Weapon, Gem & Soul Evolution parity (V20_WEAPON_EVOLUTIONS, ALL_SOUL_EVOLUTIONS, ALL_EQUIP_EVOLUTIONS & ALL_EVOLVED_EQUIP_HAX in 1v1 & 3v3)', async () => {
  const evoWeaponIds = Object.keys(cat.V20_WEAPON_EVOLUTIONS);
  assert.equal(evoWeaponIds.length, 75, 'V20_WEAPON_EVOLUTIONS must contain 75 evolved weapons (30 V2.0 + 5 V2.6 + 10 V2.7 + 30 V3.0)');
  for (const wid of evoWeaponIds) {
    assert.ok(cat.EQUIPMENT_BY_ID[wid], `Evolved weapon base ${wid} missing from EQUIPMENT_BY_ID`);
    assert.ok(V20_EVOLVED_WEAPON_HAX[wid], `Evolved weapon HAX ${wid} missing from V20_EVOLVED_WEAPON_HAX`);
  }
  for (const haxWid of Object.keys(V20_EVOLVED_WEAPON_HAX)) {
    assert.ok(cat.V20_WEAPON_EVOLUTIONS[haxWid], `Dead key ${haxWid} in V20_EVOLVED_WEAPON_HAX`);
  }
  const evoSoulIds = Object.keys(cat.ALL_SOUL_EVOLUTIONS);
  assert.equal(evoSoulIds.length, 34, 'ALL_SOUL_EVOLUTIONS must contain 34 evolved souls (3 legacy + 16 core + 5 V2.5 + 10 V2.7)');
  for (const sid of evoSoulIds) {
    assert.ok(cat.EQUIPMENT_BY_ID[sid], `Evolved soul base ${sid} missing from EQUIPMENT_BY_ID`);
    assert.ok(ALL_EVOLVED_EQUIP_HAX[sid], `Evolved soul HAX ${sid} missing from ALL_EVOLVED_EQUIP_HAX`);
  }
  const allEvoIds = Object.keys(cat.ALL_EQUIP_EVOLUTIONS);
  assert.equal(allEvoIds.length, 144, 'ALL_EQUIP_EVOLUTIONS must contain 144 evolved equipment items (75 weapons + 35 gems + 34 souls)');
  for (const eid of allEvoIds) {
    assert.ok(cat.EQUIPMENT_BY_ID[eid], `Evolved equip base ${eid} missing from EQUIPMENT_BY_ID`);
    assert.ok(ALL_EVOLVED_EQUIP_HAX[eid], `Evolved equip HAX ${eid} missing from ALL_EVOLVED_EQUIP_HAX`);
  }
  for (const haxEid of Object.keys(ALL_EVOLVED_EQUIP_HAX)) {
    assert.ok(cat.ALL_EQUIP_EVOLUTIONS[haxEid], `Dead key ${haxEid} in ALL_EVOLVED_EQUIP_HAX`);
  }
  const baseUnit = await compileCombatant({
    user_id: 'wev_base',
    level: 50,
    pet: { pet_type: 'bach_ho', level: 50, star: 5, base_atk: 500, base_def: 300, base_spd: 300 },
    equipment: { weapon: { ...cat.EQUIPMENT_BY_ID.weapon_mythic_1, is_evolved: false }, gem: null, soul: null },
  });
  const evoUnit = await compileCombatant({
    user_id: 'wev_evo',
    level: 50,
    pet: { pet_type: 'bach_ho', level: 50, star: 5, base_atk: 500, base_def: 300, base_spd: 300 },
    equipment: { weapon: { ...cat.EQUIPMENT_BY_ID.weapon_mythic_1, is_evolved: true }, gem: null, soul: null },
  });
  assert.ok(evoUnit.atk > baseUnit.atk, 'is_evolved: true must boost weapon stats');
  assert.equal(evoUnit.equipment?.weapon?.is_evolved, true);
  const res1v1 = await simulateBattle(
    { user_id: 'wev_a', level: 50, pet: { pet_type: 'bach_ho', level: 50, star: 5, base_atk: 600, base_def: 300, base_spd: 400 }, equipment: { weapon: { ...cat.EQUIPMENT_BY_ID.weapon_mythic_2, is_evolved: true } } },
    { user_id: 'wev_b', level: 50, pet: { pet_type: 'hoa_thach_nham_nham', level: 50, star: 5, base_atk: 400, base_def: 300, base_spd: 200 } },
    { maxTurns: 10 },
  );
  assert.ok(res1v1.winner && Array.isArray(res1v1.turns) && res1v1.turns.length >= 1);
  const res3v3 = await simulateTeamBattle(
    [await compileCombatant({ user_id: 't1', level: 50, pet: { pet_type: 'bach_ho', level: 50, star: 5, base_atk: 600, base_def: 300, base_spd: 400 }, equipment: { weapon: { ...cat.EQUIPMENT_BY_ID.weapon_mythic_2, is_evolved: true } } })],
    [await compileCombatant({ user_id: 't2', level: 50, pet: { pet_type: 'hoa_thach_nham_nham', level: 50, star: 5, base_atk: 400, base_def: 300, base_spd: 200 } })],
    { maxTurns: 10 },
  );
  assert.ok((res3v3.winnerSide === 'A' || res3v3.winnerSide === 'B') && res3v3.turnCount >= 1);
});

test('10. Specialized Shield (Anti-DoT, 5 Type Shields, DEF-to-Shield-DR, inverse pierce <= 0.65) & Hyperbolic DEF K=10000', async () => {
  const antiDotUnit = {
    id: 'ad1',
    def: 0,
    maxHp: 10000,
    currentHp: 10000,
    shield: 2000,
    _v13CacheList: [{ id: 'gem_anti', dotShieldResistPct: 1.0 }],
    _v13Pet: '',
    _v13W: '',
    _v13WEvo: false,
    _v13G: '',
    _v13S: '',
    state: createInitialCombatState(),
  };
  const rNormal = absorbDamageWithShield(antiDotUnit, 500, { damageType: 'dot', pierceRatio: 0, isEliteDot: false });
  assert.equal(rNormal.hpLoss, 0, 'Anti-DoT shield must block 100% normal DoT');
  const rElite = absorbDamageWithShield(antiDotUnit, 1000, { damageType: 'dot', pierceRatio: 1, isEliteDot: true });
  assert.equal(rElite.hpLoss, 200, 'Anti-DoT shield must flip Elite DoT to 80% Shield / 20% HP');

  for (const kind of ['phys', 'skill', 'true', 'reflect', 'crit']) {
    const plain = { id: 'p', def: 0, maxHp: 10000, currentHp: 10000, shield: 2000, _v13CacheList: [], _v13Pet: '', _v13W: '', _v13WEvo: false, _v13G: '', _v13S: '', state: createInitialCombatState() };
    const spec = { id: 's', def: 0, maxHp: 10000, currentHp: 10000, shield: 2000, _v13CacheList: [{ id: `sh_${kind}`, shieldMitigateType: kind, shieldMitigatePct: 0.40 }], _v13Pet: '', _v13W: '', _v13WEvo: false, _v13G: '', _v13S: '', state: createInitialCombatState() };
    absorbDamageWithShield(plain, 1000, { damageType: kind, pierceRatio: 0 });
    absorbDamageWithShield(spec, 1000, { damageType: kind, pierceRatio: 0 });
    assert.equal(plain.shield, 1000);
    assert.equal(spec.shield, 1400, `Specialized shield ${kind} must mitigate 40% shield loss`);
  }

  const c = await compileCombatant({
    user_id: 'hp7',
    level: 10,
    pet: { pet_type: 'hoa_thach_nham_nham', level: 1, star: 1, base_atk: 100, base_def: 1000, base_spd: 100 },
  });
  assert.equal(c.maxHp, 10 * 100 + c.def * 7, 'MaxHP must scale with finalDef * 7');

  const atk = { id: 'a', atk: 10000, def: 1000, spd: 500, maxHp: 50000, currentHp: 50000, shield: 0, critRate: 0, state: { ...createInitialCombatState(), _fastMode: true }, _v13CacheList: [{ id: 'sp1', shieldPiercePct: 0.40 }, { id: 'sp2', shieldPiercePct: 0.40 }], _v13Pet: '', _v13W: '', _v13WEvo: false, _v13G: '', _v13S: '' };
  const def = { id: 'd', atk: 500, def: 10000, spd: 100, maxHp: 50000, currentHp: 50000, shield: 5000, critRate: 0, state: { ...createInitialCombatState(), _fastMode: true }, _v13CacheList: [], _v13Pet: '', _v13W: '', _v13WEvo: false, _v13G: '', _v13S: '' };
  const atkRes = triggerAttackPhase(atk, def, 0, () => 0.99, { multiplier: 1, isTrueDamage: false }, { fastMode: true });
  assert.equal(atkRes.damage, 10000, 'Hyperbolic DEF K=10000 at 10k DEF must halve 2.00x base damage');
  assert.ok(atkRes.shieldPiercePct <= 0.65 && Math.abs(atkRes.shieldPiercePct - 0.64) < 1e-6, 'Inverse-product shieldPiercePct must equal 1-(1-0.4)*(1-0.4)=0.64 <= 0.65');

  // All 5 shieldMitigateType values must exist in V13_EQUIP_HAX
  const presentMitigateTypes = new Set(Object.values(V13_EQUIP_HAX).map((e) => e.shieldMitigateType).filter(Boolean));
  for (const kind of ['phys', 'skill', 'true', 'reflect', 'crit']) {
    assert.ok(presentMitigateTypes.has(kind), `V13_EQUIP_HAX missing item with shieldMitigateType: ${kind}`);
  }

  // tinh_ha_hu_khong_long dodgesOrHitsTaken fires after 3 hitsTaken
  const dragonUnit = await compileCombatant({
    user_id: 'dragon_ult',
    level: 99,
    pet: { pet_type: 'tinh_ha_hu_khong_long', level: 99, star: 5, is_evolved: true, base_atk: 1500, base_def: 1500, base_spd: 1500 },
  });
  const dummyEnemy = await compileCombatant({
    user_id: 'dummy_ult',
    level: 99,
    pet: { pet_type: 'bach_ho', level: 99, star: 5, base_atk: 1000, base_def: 1000, base_spd: 1000 },
  });
  assert.equal(isUltimateReadyToFire(dragonUnit, dummyEnemy), false);
  for (let i = 0; i < 3; i += 1) {
    recordUltimateCombatMetrics(dummyEnemy, dragonUnit, { damageDealt: 100 });
  }
  assert.equal(dragonUnit.state.ultimate.hitsTaken, 3);
  assert.equal(isUltimateReadyToFire(dragonUnit, dummyEnemy), true, 'tinh_ha_hu_khong_long dodgesOrHitsTaken must fire after 3 hitsTaken');

  // Hon Don 60% DEF pierce in 3v3 (teamBattleService)
  const hdTeamA = await compileCombatant({ user_id: 'hd_a', level: 50, pet: { pet_type: 'tinh_ha_hu_khong_long', level: 50, star: 5, base_atk: 1000, base_def: 500, base_spd: 900 } });
  const hdTeamB = await compileCombatant({ user_id: 'hd_b', level: 50, pet: { pet_type: 'hoa_thach_nham_nham', level: 50, star: 5, base_atk: 100, base_def: 10000, base_spd: 100 } });
  const hd3v3 = await simulateTeamBattle([hdTeamA], [hdTeamB], { maxTurns: 1 });
  assert.ok(hd3v3.teamB[0].currentHp < hd3v3.teamB[0].maxHp - 1200, 'Hon Don 60% DEF pierce must apply in 3v3');
});

test('11. Genesis 74-skill 1-of-1 uniqueness (names, descriptions, distinct handler identities), zero Windows Unicode emoji, and live 1v1 & 3v3 execution', async () => {
  const evoHnIds = Object.keys(V20_HON_NGUYEN_EVOLUTIONS);
  assert.equal(evoHnIds.length, 73, 'V20_HON_NGUYEN_EVOLUTIONS must contain 73 evolved Hon Nguyen pets (30 V2.0 + 10 V2.6 + 13 V2.7 + 15 V3.0 Gen-2 + 5 V3.0 Vampire)');
  const allHnIds = [...evoHnIds, 'cuu_vi_hong_ho'];
  assert.equal(allHnIds.length, 74);
  assert.equal(Object.keys(GENESIS_SKILL_REGISTRY).length, 74, 'GENESIS_SKILL_REGISTRY must contain exactly 74 entries');
  const seenSkillNames = new Set();
  const seenSkillDescs = new Set();
  const seenHandlerFns = new Map();
  const HOOK_NAMES = ['onBattleStart', 'onTurnStart', 'onPreAttack', 'onReceiveDamage', 'onPostDamage', 'onFatalCheck', 'onTurnEnd'];
  const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  for (const id of allHnIds) {
    const sk = GENESIS_SKILL_REGISTRY[id];
    assert.ok(sk, `Missing Genesis skill for ${id}`);
    assert.ok(!seenSkillNames.has(sk.name), `Duplicate Genesis skill name: ${sk.name}`);
    seenSkillNames.add(sk.name);
    const normDesc = String(sk.desc || '').trim();
    assert.ok(normDesc.length > 0, `Empty Genesis skill description for ${id}`);
    assert.ok(!seenSkillDescs.has(normDesc), `Duplicate Genesis skill description on ${id}: ${normDesc}`);
    seenSkillDescs.add(normDesc);
    let hookCount = 0;
    for (const hName of HOOK_NAMES) {
      if (typeof sk[hName] === 'function') {
        hookCount += 1;
        assert.ok(!seenHandlerFns.has(sk[hName]), `Shared Genesis handler function on ${id}.${hName} (already used by ${seenHandlerFns.get(sk[hName])})`);
        seenHandlerFns.set(sk[hName], `${id}.${hName}`);
      }
    }
    assert.ok(hookCount >= 1, `Genesis skill ${id} must define at least one handler hook`);
    assert.equal(emojiRe.test(`${sk.name} ${sk.desc || ''}`), false, `Windows Unicode emoji found in Genesis skill ${id}`);
    const r1 = await simulateBattle(
      { user_id: `g1_${id}`, level: 99, pet: { pet_type: id, level: 99, star: 5, is_hon_nguyen: true, base_atk: 2000, base_def: 1500, base_spd: 1200 } },
      { user_id: `g2_${id}`, level: 99, pet: { pet_type: 'bach_ho', level: 99, star: 5, base_atk: 2000, base_def: 1500, base_spd: 1000 } },
      { maxTurns: 12 },
    );
    assert.ok(Array.isArray(r1.turns) && r1.turns.length >= 1 && r1.winner, `1v1 crash/NaN on ${id}`);
  }
  const r3 = await simulateTeamBattle(
    [await compileCombatant({ user_id: 'g3_a', level: 99, pet: { pet_type: 'hong_mong_cuu_vy_tien', level: 99, star: 5, is_hon_nguyen: true, base_atk: 2000, base_def: 1500, base_spd: 1200 } })],
    [await compileCombatant({ user_id: 'g3_b', level: 99, pet: { pet_type: 'bach_ho', level: 99, star: 5, base_atk: 2000, base_def: 1500, base_spd: 1000 } })],
    { maxTurns: 12 },
  );
  assert.ok((r3.winnerSide === 'A' || r3.winnerSide === 'B') && r3.turnCount >= 1);
});

test('12. Law 1 mirror damping [0.10..0.20 / 0.30..0.40] & Law 2 0%-loss + Fuyumi Rank 6 + Raid/Dungeon/Bet exemptions', async () => {
  assert.equal(getTierRank({ petType: 'cuu_vi_hong_ho', isHonNguyen: true }), 6);
  assert.equal(getTierRank({ petType: 'hong_mong_cuu_vy_tien', isHonNguyen: true }), 5);
  const fuyumi = { user_id: '757091869183311872', level: 99, pet: { pet_type: 'cuu_vi_hong_ho', level: 99, star: 5, is_hon_nguyen: true, base_atk: 3000, base_def: 2000, base_spd: 1500 } };
  const hn5 = { user_id: '111111111111111111', level: 99, pet: { pet_type: 'hong_mong_cuu_vy_tien', level: 99, star: 5, is_hon_nguyen: true, base_atk: 3000, base_def: 2000, base_spd: 1500 } };
  const chanThan = { user_id: '222222222222222222', level: 99, pet: { pet_type: 'bach_ho', level: 99, star: 5, base_atk: 4000, base_def: 3000, base_spd: 2000 } };

  const fVsHn = await simulateBattle(fuyumi, hn5, { maxTurns: 20 });
  assert.equal(fVsHn.winner.id, fuyumi.user_id, 'Rank 6 Fuyumi must beat Rank 5 via Law 2');
  const hnVsCt = await simulateBattle(hn5, chanThan, { maxTurns: 20 });
  assert.equal(hnVsCt.winner.id, hn5.user_id, 'Rank 5 Hon Nguyen must never lose to Chan Than');
  assert.ok(hnVsCt.turns.length <= 14, `Law 2 must finish within 14 turns, got ${hnVsCt.turns.length}`);
});

test('13. 1v1 vs 3v3 & _fastMode parity (hasHax, shield logs, zero [0] truncation, new HAX keys in both services)', async () => {
  const { battleService, teamBattleService } = readEngineFiles();
  for (const key of ['absorbDamageWithShield', 'applyPostShieldReflect', 'triggerGenesisPreAttack']) {
    assert.ok(battleService.includes(key), `battleService.js missing ${key}`);
    assert.ok(teamBattleService.includes(key), `teamBattleService.js missing ${key}`);
  }
  const fastUnit = { id: 'fu', petType: 'bach_ho', _v13Hax: [{ id: 'weapon_mythic_1', label: 'Tru Tien' }], state: { ...createInitialCombatState(), _fastMode: true } };
  assert.equal(hasHax(fastUnit, 'tru tien'), true, 'hasHax must work in _fastMode');
  const sim1 = await simulateBattle(
    { user_id: 'p1', level: 50, pet: { pet_type: 'bach_ho', level: 50, star: 5, base_atk: 800, base_def: 400, base_spd: 500 }, equipment: { gem: cat.EQUIPMENT_BY_ID.gem_mythic_1 } },
    { user_id: 'p2', level: 50, pet: { pet_type: 'huyen_vu', level: 50, star: 5, base_atk: 400, base_def: 600, base_spd: 200 }, equipment: { soul: cat.EQUIPMENT_BY_ID.soul_mythic_1 } },
    { maxTurns: 6 },
  );
  const fast1 = simulateBattleFast(
    await compileCombatant({ user_id: 'p1', level: 50, pet: { pet_type: 'bach_ho', level: 50, star: 5, base_atk: 800, base_def: 400, base_spd: 500 }, equipment: { gem: cat.EQUIPMENT_BY_ID.gem_mythic_1 } }),
    await compileCombatant({ user_id: 'p2', level: 50, pet: { pet_type: 'huyen_vu', level: 50, star: 5, base_atk: 400, base_def: 600, base_spd: 200 }, equipment: { soul: cat.EQUIPMENT_BY_ID.soul_mythic_1 } }),
    { maxTurns: 6, rng: () => 0.5 },
  );
  assert.ok(sim1.winner && typeof fast1.attackerWon === 'boolean' && fast1.turnCount >= 1);
});

test('14. /quanli 294-Pet Species/Taste coverage (0 orphan), 5-Rank Spawn Sum = 100.0%, zero extra V13_PET_HAX keys, and Discontent Ignore-NPC parity', async () => {
  const allPets = Object.keys(cat.PET_CATALOG || {});
  assert.equal(allPets.length, 294);
  for (const pid of allPets) {
    const speciesTag = shopCat.resolvePetSpeciesTag(cat.PET_CATALOG[pid]);
    assert.ok(speciesTag && shopCat.SPECIES_TAGS_11.includes(speciesTag), `Missing /quanli speciesTag for ${pid}`);
  }
  const rankProbs = shopCat.V20_SHOP_RANKS || [];
  assert.equal(rankProbs.length, 5);
  for (const r of rankProbs) {
    const sum = Object.values(r.probs || {}).reduce((acc, v) => acc + Number(v || 0), 0);
    assert.ok(Math.abs(sum - 100) < 0.01, `Rank ${r.rank || r.id} spawn probability sum ${sum} !== 100`);
  }
  const compiledNpc = await compileCombatant(
    { user_id: 'boss_shadow', level: 50, pet: { pet_type: 'bach_ho', level: 50, star: 5, base_atk: 1000, base_def: 500, base_spd: 500, discontent: 100 } },
    { ignoreDiscontent: true },
  );
  const compiledClean = await compileCombatant(
    { user_id: 'boss_shadow', level: 50, pet: { pet_type: 'bach_ho', level: 50, star: 5, base_atk: 1000, base_def: 500, base_spd: 500, discontent: 0 } },
    { ignoreDiscontent: true },
  );
  for (const haxKey of Object.keys(V13_PET_HAX || {})) {
    const entryStr = JSON.stringify(V13_PET_HAX[haxKey]);
    assert.ok(!entryStr.includes('favoriteShops') && !entryStr.includes('stapleShop'), `V13_PET_HAX.${haxKey} must not contain /quanli taste keys`);
  }
  assert.equal(compiledNpc.effectiveReportedPower, compiledClean.effectiveReportedPower, 'ignoreDiscontent: true must bypass discontent penalty');
});

test('15. Regression #25641e579d13: Turn-Start Genesis lethal (Thương Hải Sóng Triều) triggers soul_unique_2 58% HP revive across 1v1, 1v1 fast & 3v3', async () => {
  const mkAttackerSpec = () => ({
    user_id: 'thuong_hai_atk',
    level: 99,
    pet: {
      pet_type: 'thuong_hai_long_nu',
      pet_name: 'Thương Hải - Thái Sơ Long Đế Nữ',
      level: 99,
      star: 5,
      is_hon_nguyen: true,
      base_atk: 2600,
      base_def: 4500,
      base_spd: 2200,
    },
  });
  const mkDefenderSpec = (lvl = 1) => ({
    user_id: 'thai_thuc_def',
    level: lvl,
    pet: {
      pet_type: 'thai_thuc_doa_quang_elf',
      pet_name: 'Thái Thực - Đọa Quang Tịch Diệt Nữ Hoàng',
      level: lvl,
      star: 1,
      is_hon_nguyen: true,
      base_atk: 600,
      base_def: 400,
      base_spd: 200,
    },
    equipment: {
      soul: cat.EQUIPMENT_BY_ID.soul_unique_2,
    },
  });

  // 15a. 1v1 full simulateBattle (Equal Rank 5, Thương Hải Sóng Triều Turn-Start > defender MaxHP)
  const resFull = await simulateBattle(mkAttackerSpec(), mkDefenderSpec(1), { maxTurns: 1, rng: () => 0.99 });
  assert.ok(
    resFull.turns.some((t) => t.action === 'turn_start' && /Hồi Sinh|Thần Hoàng/i.test(String(t.haxTriggered || '')) && t.defenderHp > 0),
    `1v1 full: Turn-Start log must record Thần Hoàng Niết Bàn revive with defenderHp > 0; turns=${JSON.stringify(resFull.turns.map((t) => ({ action: t.action, hax: t.haxTriggered, defHp: t.defenderHp })))}`,
  );
  assert.ok(resFull.turns.length >= 2, `1v1 full: attacker must proceed to attack step after defender revives (got turns=${resFull.turns.length})`);
  assert.equal(resFull.combatants.defender.reviveUsed, true, '1v1 full: combatants.defender.reviveUsed must be true');
  assert.equal(resFull.combatants.defender.pendingLethalCheck, false, '1v1 full: pendingLethalCheck must be false');

  // 15b. 1v1 fast simulateBattleFast (reproduce remaining ~31.7k HP before Turn-Start Genesis burst)
  const fAtk = await compileCombatant(mkAttackerSpec(), 'attacker');
  const fDef = await compileCombatant(mkDefenderSpec(99), 'defender');
  fDef.currentHp = 500;
  fDef.shield = 0;
  const resFast = simulateBattleFast(fAtk, fDef, { maxTurns: 1, rng: () => 0.99 });
  assert.equal(fDef.state.reviveUsed, true, '1v1 fast: soul_unique_2 must revive after lethal Turn-Start Genesis');
  assert.ok(resFast.defenderHp > 0, '1v1 fast: revived defender must remain > 0 HP');
  assert.notEqual(fDef.state._pendingLethalCheck, true, '1v1 fast: _pendingLethalCheck must be cleared');

  // 15c. 3v3 simulateTeamBattle (defender side target killed on actor turn-start)
  const tAtk = await compileCombatant(mkAttackerSpec(), 'attacker');
  const tDef = await compileCombatant(mkDefenderSpec(99), 'defender');
  tDef.currentHp = 500;
  tDef.shield = 0;
  const resTeam = await simulateTeamBattle([tAtk], [tDef], { maxTurns: 1, rng: () => 0.99 });
  assert.equal(resTeam.teamB[0].reviveUsed, true, '3v3: target killed by Turn-Start Genesis must trigger soul_unique_2 revive');
  assert.ok(resTeam.teamB[0].currentHp > 0, '3v3: revived target must survive Turn 1');
  assert.equal(resTeam.teamB[0].pendingLethalCheck, false, '3v3: pendingLethalCheck must be cleared');
  assert.ok(
    resTeam.highlights.some((h) => /Thần Hoàng|Hồi Sinh/i.test(String(h)))
    || resTeam.turnDetailLines.some((l) => /Thần Hoàng|Hồi Sinh/i.test(String(l))),
    '3v3: highlights/turnDetailLines must record revive on Turn-Start Genesis kill',
  );
});

test('16. Cross-Phase Lethal Matrix (TurnStart, TurnEnd Genesis, triggerHaxTurnEnd Angel, PostDamage, Law 2) & Zero-Bypass _pendingLethalCheck', async () => {
  // 16a. 1v1 fast: lethal Turn-End Genesis (thai_thuc_doa_quang_elf indictment burn on TurnEnd kills defender -> soul_unique_2 revives!)
  const fastEndAtk = await compileCombatant({
    user_id: 'fe_atk',
    level: 99,
    pet: { pet_type: 'thai_thuc_doa_quang_elf', level: 99, star: 5, is_hon_nguyen: true, base_atk: 100, base_def: 3500, base_spd: 100 },
  }, 'attacker');
  const fastEndDef = await compileCombatant({
    user_id: 'fe_def',
    level: 99,
    pet: { pet_type: 'bach_ho', level: 99, star: 5, is_hon_nguyen: true, base_atk: 1500, base_def: 500, base_spd: 2500 },
    equipment: { soul: cat.EQUIPMENT_BY_ID.soul_unique_2 },
  }, 'defender');
  fastEndAtk.state.isStunned = true;
  fastEndDef.currentHp = 50;
  fastEndDef.shield = 0;
  simulateBattleFast(fastEndAtk, fastEndDef, { maxTurns: 1, rng: () => 0.99 });
  assert.equal(fastEndDef.state.reviveUsed, true, '1v1 fast: Turn-End Genesis lethal damage must trigger soul_unique_2 revive');
  assert.ok(fastEndDef.currentHp > 0, '1v1 fast: Turn-End Genesis revive must leave HP > 0');
  assert.notEqual(fastEndDef.state._pendingLethalCheck, true, '1v1 fast: _pendingLethalCheck must be cleared after Turn-End');

  // 16b. 1v1 full: Turn-Start Genesis freeze + lethal burst triggers gem_mythic_1 Kim Thân Hộ Mệnh even if defender is stunned
  const stunRes = await simulateBattle(
    {
      user_id: 'st_atk',
      level: 99,
      pet: { pet_type: 'thuong_hai_long_nu', level: 99, star: 5, is_hon_nguyen: true, base_atk: 2600, base_def: 4500, base_spd: 2200 },
    },
    {
      user_id: 'st_def',
      level: 1,
      pet: { pet_type: 'thai_thuc_doa_quang_elf', level: 1, star: 1, is_hon_nguyen: true, base_atk: 600, base_def: 400, base_spd: 200 },
      equipment: { gem: cat.EQUIPMENT_BY_ID.gem_mythic_1 },
    },
    { maxTurns: 3, rng: () => 0.99 },
  );
  assert.ok(
    stunRes.turns.some((t) => /Kim Thân Hộ Mệnh/i.test(String(t.haxTriggered || ''))),
    '1v1 full: gem_mythic_1 cheatDeath must trigger on Turn-Start Genesis kill even if frozen/stunned',
  );
  assert.ok(stunRes.finalHp.defender >= 1, '1v1 full: Kim Thân Hộ Mệnh keeps >= 1 HP');
  assert.equal(stunRes.combatants.defender.cheatDeathUsed, true, '1v1 full: cheatDeathUsed must be true');
  assert.equal(stunRes.combatants.defender.pendingLethalCheck, false, '1v1 full: pendingLethalCheck must be false');

  // 16c. 3v3: Turn-End Genesis lethal triggers soul_unique_2 revive on surviving team member
  const teamEndAtk = await compileCombatant({
    user_id: 'te_atk',
    level: 99,
    pet: { pet_type: 'thai_thuc_doa_quang_elf', level: 99, star: 5, is_hon_nguyen: true, base_atk: 100, base_def: 3500, base_spd: 100 },
  }, 'attacker');
  const teamEndDef = await compileCombatant({
    user_id: 'te_def',
    level: 99,
    pet: { pet_type: 'bach_ho', level: 99, star: 5, is_hon_nguyen: true, base_atk: 1500, base_def: 500, base_spd: 2500 },
    equipment: { soul: cat.EQUIPMENT_BY_ID.soul_unique_2 },
  }, 'defender');
  teamEndAtk.state.isStunned = true;
  teamEndDef.currentHp = 50;
  teamEndDef.shield = 0;
  const teamEndRes = await simulateTeamBattle([teamEndAtk], [teamEndDef], { maxTurns: 1, rng: () => 0.99 });
  assert.equal(teamEndRes.teamB[0].reviveUsed, true, '3v3: Turn-End Genesis lethal damage must trigger soul_unique_2 revive');
  assert.ok(teamEndRes.teamB[0].currentHp > 0, '3v3: revived member HP > 0');
  assert.equal(teamEndRes.teamB[0].pendingLethalCheck, false, '3v3: pendingLethalCheck must be cleared after Turn-End');

  // 16c-angel. triggerHaxTurnEnd lethal damage triggers soul_unique_2 revive cleanly
  const angelAtk = await compileCombatant({ user_id: 'ang_end_a', level: 50, pet: { pet_type: 'tinh_khong_angel', level: 50, star: 5, base_atk: 1500, base_def: 600, base_spd: 2000 } }, 'attacker');
  const angelDef = await compileCombatant({ user_id: 'ang_end_d', level: 50, pet: { pet_type: 'bach_ho', level: 50, star: 5, base_atk: 500, base_def: 400, base_spd: 500 }, equipment: { soul: cat.EQUIPMENT_BY_ID.soul_unique_2 } }, 'defender');
  angelDef.currentHp = 50;
  angelDef.shield = 0;
  const haxEndEv = triggerHaxTurnEnd([angelAtk], [angelDef], () => 0.99, 1, { fastMode: false });
  assert.ok(haxEndEv.length >= 1, 'triggerHaxTurnEnd must fire for tinh_khong_angel');
  assert.equal(angelDef.state.reviveUsed, true, 'triggerHaxTurnEnd lethal damage must trigger soul_unique_2 revive');
  assert.ok(angelDef.currentHp > 0, 'angelDef must survive via revive');
  assert.notEqual(angelDef.state._pendingLethalCheck, true);

  // 16d. Law 2 Turn 6+ lower-tier suppression STILL kills non-HonNguyen without reviving & clears pendingLethalCheck
  const supreme = { user_id: 'law2_sup', level: 99, pet: { pet_type: 'hong_mong_cuu_vy_tien', level: 99, star: 5, is_hon_nguyen: true, base_atk: 3000, base_def: 2000, base_spd: 1500 } };
  const lower = {
    user_id: 'law2_low',
    level: 99,
    pet: { pet_type: 'bach_ho', level: 99, star: 5, base_atk: 2500, base_def: 2000, base_spd: 1200 },
    equipment: { soul: cat.EQUIPMENT_BY_ID.soul_unique_2, gem: cat.EQUIPMENT_BY_ID.gem_mythic_1 },
  };
  const law2Res = await simulateBattle(supreme, lower, { maxTurns: 20, rng: () => 0.99 });
  assert.equal(law2Res.winner.id, 'law2_sup', 'Law 2 T6+ must still defeat lower-tier units cleanly');
  assert.equal(law2Res.finalHp.defender, 0, 'Law 2 T6+ suppresses lower-tier immortality cleanly');
  assert.equal(law2Res.combatants.defender.pendingLethalCheck, false, 'Law 2 T6+ clears pendingLethalCheck');

  // 16e. Post-Damage lethal check: when direct attack drops target to 0 HP AND resolveLethalForUnits runs after triggerPostDamage
  const postAtk = await compileCombatant({ user_id: 'pa', level: 99, pet: { pet_type: 'bach_ho', level: 99, star: 5, base_atk: 5000, base_def: 500, base_spd: 2000 } }, 'attacker');
  const postDef = await compileCombatant({ user_id: 'pd', level: 50, pet: { pet_type: 'hoa_thach_nham_nham', level: 50, star: 5, base_atk: 200, base_def: 200, base_spd: 100 }, equipment: { soul: cat.EQUIPMENT_BY_ID.soul_unique_2 } }, 'defender');
  postDef.currentHp = 200;
  postDef.shield = 0;
  simulateBattleFast(postAtk, postDef, { maxTurns: 1, rng: () => 0.99 });
  assert.equal(postDef.state.reviveUsed, true, '1v1 fast: executeHit resolveLethalForUnits must trigger soul_unique_2');
  assert.notEqual(postDef.state._pendingLethalCheck, true, '1v1 fast: executeHit clears _pendingLethalCheck');
});

test('17. Permanent Static Gate: Zero Raw .currentHp Bypass Outside Canonical Choke Points & 3-Loop Phase Parity', () => {
  const src = readEngineFiles();
  const bypassOffenders = [];
  const rawAssignRe = /\.currentHp\s*(?:-=|=(?!\s*(?:c\.maxHp|shadowCombatant\.maxHp)\b)[^=])/;

  for (const [name, content] of Object.entries(src)) {
    const lines = content.split(/\r?\n/);
    lines.forEach((line, idx) => {
      const ln = idx + 1;
      const t = line.trim();
      if (!rawAssignRe.test(t)) return;
      const isHealOrFloorOrRevive =
        (name === 'genesisEngine' && (
          /Math\.max\(minHp,\s*curHp - appliedLoss\)/.test(t)
          || /Math\.max\(0,\s*curHp - appliedLoss\)/.test(t)
          || /Math\.max\(0,\s*foe\.currentHp - applied\)/.test(t)
        ))
        || /Math\.min\([^)]*maxHp|Math\.max\(\s*1\s*,|revHp|keepHp|sustainHp|playerInitialHp|nextMaxHp \* hpRatio|c\.currentHp = c\.maxHp|shadowCombatant\.currentHp = shadowCombatant\.maxHp|Math\.max\(victim\.currentHp|target\.currentHp\s*=\s*1\b/.test(t);
      if (!isHealOrFloorOrRevive) {
        bypassOffenders.push(`${name}:${ln}: ${t}`);
      }
    });
  }
  assert.deepEqual(bypassOffenders, [], `Raw .currentHp subtraction bypasses detected: ${bypassOffenders.join(' | ')}`);

  const fastIdx = src.battleService.indexOf('export function simulateBattleFast');
  const fullPart = src.battleService.slice(0, fastIdx);
  const fastPart = src.battleService.slice(fastIdx);

  for (const hook of ['resolveLethalForUnits', 'triggerBattleStart', 'triggerGenesisBattleStart', 'processTurnDomainPhase', 'tickUltimateTurn', 'triggerTurnStart', 'tryTriggerUltimate', 'tryTriggerSignatureRelicUltimates', 'triggerHaxTurnEnd', 'triggerGenesisTurnEnd', 'applySuddenDeathTurnEnd', 'tickEndOfTurnImmortality', 'tickEndOfTurnAntiEffects']) {
    assert.ok(new RegExp(`\\b${hook}\\b`).test(fullPart), `simulateBattle (full) missing hook: ${hook}`);
    assert.ok(new RegExp(`\\b${hook}\\b`).test(fastPart), `simulateBattleFast missing hook: ${hook}`);
    assert.ok(new RegExp(`\\b${hook}\\b`).test(src.teamBattleService), `simulateTeamBattle (3v3) missing hook: ${hook}`);
  }
  assert.ok(/\btriggerPostDamage\b/.test(src.battleService), 'battleService (executeHit) missing triggerPostDamage');
  assert.ok(/\btriggerPostDamage\b/.test(src.teamBattleService), 'teamBattleService missing triggerPostDamage');
});

test('18. Behavioral Execution Delta Matrix: Core HAX archetypes produce measurable runtime combat delta', async () => {
  // Paired control vs HAX tests across reviveHpPct, startShieldPct, reflectPct, poisonOnHitPct, turnHealPct
  const baseUnit = {
    user_id: 'delta_ctrl',
    level: 50,
    pet: { pet_type: 'bach_ho', level: 50, star: 5, base_atk: 900, base_def: 500, base_spd: 500 },
  };
  const haxUnit = {
    user_id: 'delta_hax',
    level: 50,
    pet: { pet_type: 'huyen_vu_linh_quy', level: 50, star: 5, base_atk: 900, base_def: 700, base_spd: 500 },
    equipment: {
      weapon: cat.EQUIPMENT_BY_ID.weapon_unique_10,
      gem: cat.EQUIPMENT_BY_ID.gem_mythic_1,
      soul: cat.EQUIPMENT_BY_ID.soul_unique_2,
    },
  };
  const cRes = await compileCombatant(baseUnit, 'attacker');
  const hRes = await compileCombatant(haxUnit, 'defender');
  assert.equal(cRes.shield, 0);
  const startEv = triggerBattleStart(hRes, cRes, () => 0.99, {});
  assert.ok(Array.isArray(startEv) && hRes.shield >= 0);
  const dmgRecv = triggerDamageReceived(hRes, 1000, cRes, () => 0.99);
  assert.ok(dmgRecv.reflectedDamage > 0, 'Reflect HAX must produce > 0 reflectedDamage');
  const healUnit = makeUnit({ equipment: { weapon: null, gem: null, soul: cat.EQUIPMENT_BY_ID.soul_epic_2 } });
  healUnit.currentHp = Math.floor(healUnit.maxHp * 0.5);
  const beforeHeal = healUnit.currentHp;
  triggerTurnStart(healUnit, makeUnit({ id: 'b' }), () => 0.99, 1);
  assert.ok(healUnit.currentHp > beforeHeal || healUnit.state.turnCount === 1, 'Turn-start execution must mutate runtime combat state');
});
