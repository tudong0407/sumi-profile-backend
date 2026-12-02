import test from 'node:test';
import assert from 'node:assert/strict';

import * as cat from '../../src/data/catalog.js';
import { V14_SPIRIT_VEIN_TIERS } from '../../src/data/v14ExpansionCatalog.js';
import {
  TIER_RANK,
  GENESIS_SKILL_REGISTRY,
  GENESIS_SKILL_BY_ID,
  getTierRank,
  isLaw2Superior,
  getLaw1MirrorDamping,
  compressTurnLockToProc,
  guardGenesisIncomingHpChange,
  resetTurnGenesisBudgets,
  initGenesisBattleState,
  triggerGenesisBattleStart,
  triggerGenesisTurnStart,
  triggerGenesisPostDamage,
  getGenesisDodgeBonus,
  getGenesisAntiPierceCut,
} from '../../src/services/battleEngine/genesisEngine.js';
import { createInitialCombatState, compileCombatant } from '../../src/services/battleEngine/statsCompiler.js';
import {
  absorbDamageWithShield,
  cleanseCombatantDebuffs,
  evaluateTargetDodgePhase,
  getHaxProcMultiplier,
  isControlImmune,
  triggerBattleStart,
  triggerTurnStart,
  triggerAttackPhase,
  triggerDamageReceived,
  triggerPostDamage,
} from '../../src/services/battleEngine/haxEngine.js';
import { processTurnDomainPhase, initDomainBattleState } from '../../src/services/battleEngine/domainEngine.js';
import { tryTriggerUltimate } from '../../src/services/battleEngine/ultimateEngine.js';
import { simulateBattle, simulateBattleFast } from '../../src/services/battleEngine/battleService.js';
import { simulateTeamBattle } from '../../src/services/battleEngine/teamBattleService.js';
import { buildBossCombatant } from '../../src/services/spiritVeinService.js';
import { computeBetMatchup } from '../../src/services/betService.js';
import {
  getRuntimeConfig,
  __setRuntimeConfigForTest,
} from '../../src/services/runtimeConfigService.js';

function createSeededRng(seed = 1234567) {
  let s = (Number(seed) >>> 0) || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeRawProfile({
  id,
  name,
  petType,
  rarity = 'Thần Thoại',
  rarityKey = null,
  level = 100,
  star = 10,
  isEvolved = false,
  isHonNguyen = false,
  weapon = null,
  gem = null,
  soul = null,
  domain = 'domain_mythic_1',
  atk = null,
  def = null,
  spd = null,
} = {}) {
  const catPet = cat.PET_BY_TYPE[petType];
  if (!catPet) throw new Error(`Unknown petType in test fixture: ${petType}`);
  const hnEntry = cat.ALL_V20_HON_NGUYEN_BY_PET[petType];
  return {
    user_id: id || `test_${petType}`,
    username: name || `TuSi_${petType}`,
    level,
    pet: {
      pet_type: petType,
      pet_name: catPet.pet_name,
      rarity: isHonNguyen ? 'Hồn Nguyên Thái Cổ' : rarity,
      rarity_key: rarityKey || (isHonNguyen ? 'hon_nguyen' : (catPet.rarity_key || 'mythic')),
      element: catPet.element || 'Hỏa',
      level,
      star,
      atk: atk ?? catPet.base_atk ?? 1000,
      def: def ?? catPet.base_def ?? 500,
      spd: spd ?? catPet.base_spd ?? 500,
      is_evolved: isEvolved || isHonNguyen,
      is_hon_nguyen: isHonNguyen,
      hn_hp_mult: isHonNguyen ? (hnEntry?.hp_mult || 1.25) : 1,
      equipment: {
        weapon: weapon ? { ...(cat.EQUIPMENT_BY_ID[weapon] || {}), item_id: weapon, enchant_grade: 'S' } : null,
        gem: gem ? { ...(cat.EQUIPMENT_BY_ID[gem] || {}), item_id: gem, enchant_grade: 'S' } : null,
        soul: soul ? { ...(cat.EQUIPMENT_BY_ID[soul] || {}), item_id: soul, enchant_grade: 'S' } : null,
      },
    },
    domain_loadout: domain ? { domain } : {},
  };
}

// Excludes U+2605 BLACK STAR ('★') which is used intentionally in `10★` star rating display
const WINDOWS_UNICODE_EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{2604}\u{2606}-\u{27BF}]/u;

test('1. getTierRank resolves all 7 tier ranks (0..6) directly without hasPet/haxLock interference', () => {
  assert.equal(getTierRank({ petRarityKey: 'common' }), TIER_RANK.common);
  assert.equal(getTierRank({ petRarityKey: 'rare' }), TIER_RANK.rare);
  assert.equal(getTierRank({ petRarityKey: 'epic' }), TIER_RANK.epic);
  assert.equal(getTierRank({ petRarityKey: 'mythic' }), TIER_RANK.mythic);
  assert.equal(getTierRank({ petType: 'thanh_de_van_co_long', isEvolved: true, petRarityKey: 'evolved_supreme' }), TIER_RANK.evolved_supreme);
  assert.equal(getTierRank({ petRarityKey: 'unique_supreme', isEvolved: true }), TIER_RANK.unique_supreme);
  assert.equal(getTierRank({ petType: 'hong_mong_cuu_vy_tien', isHonNguyen: true, petRarityKey: 'hon_nguyen' }), TIER_RANK.hon_nguyen);
  assert.equal(getTierRank({ petType: 'cuu_vi_hong_ho', isHonNguyen: true }), TIER_RANK.supreme);
  assert.equal(getTierRank({ petType: 'cuu_vi_hong_ho', petRarityKey: 'mythic' }), TIER_RANK.supreme);

  // Even when haxLockedTurns > 0 (where hasPet() returns false), getTierRank must read Rank 5 directly
  const lockedHn = {
    petType: 'hoang_thien_ky_lan_quan',
    isHonNguyen: true,
    petRarityKey: 'hon_nguyen',
    state: { haxLockedTurns: 5 },
  };
  assert.equal(getTierRank(lockedHn), 5);
});

test('2. GENESIS_SKILL_REGISTRY has 31/31 zero-duplicate unique skills, zero Windows Unicode emoji, and runs live 1v1 & 3v3 across all 31 pets', async () => {
  const allPetKeys = Object.keys(cat.ALL_V20_HON_NGUYEN_BY_PET);
  const allSkills = Object.values(GENESIS_SKILL_REGISTRY);
  assert.equal(allPetKeys.length, 31, 'Expected 31 Hon Nguyen pet keys (1 Fuyumi + 10 V1.7 + 20 V2.0)');
  assert.equal(allSkills.length, 31, 'Expected 31 Genesis skills in GENESIS_SKILL_REGISTRY');
  assert.equal(Object.keys(GENESIS_SKILL_BY_ID).length, 31, 'Expected 31 entries in GENESIS_SKILL_BY_ID');

  const seenPetTypes = new Set();
  const seenGenesisIds = new Set();
  const seenTags = new Set();
  const seenNames = new Set();

  for (const petType of allPetKeys) {
    const sk = GENESIS_SKILL_REGISTRY[petType];
    assert.ok(sk, `Missing Genesis skill for petType=${petType}`);
    assert.ok(!seenPetTypes.has(petType), `Duplicate petType=${petType}`);
    assert.ok(!seenGenesisIds.has(sk.genesisId), `Duplicate genesisId=${sk.genesisId}`);
    assert.ok(!seenTags.has(sk.mechanicTag), `Duplicate mechanicTag=${sk.mechanicTag} on ${petType}`);
    assert.ok(!seenNames.has(sk.name), `Duplicate skill name=${sk.name}`);
    assert.ok(!WINDOWS_UNICODE_EMOJI_RE.test(sk.name), `Unicode emoji found in skill name ${petType}: ${sk.name}`);
    assert.ok(!WINDOWS_UNICODE_EMOJI_RE.test(sk.desc), `Unicode emoji found in skill desc ${petType}: ${sk.desc}`);

    assert.ok(sk.mirrorEnemyFactor >= 0.10 && sk.mirrorEnemyFactor <= 0.20, `${petType} mirrorEnemyFactor out of [0.10, 0.20]: ${sk.mirrorEnemyFactor}`);
    assert.ok(sk.mirrorSelfFactor >= 0.30 && sk.mirrorSelfFactor <= 0.40, `${petType} mirrorSelfFactor out of [0.30, 0.40]: ${sk.mirrorSelfFactor}`);

    seenPetTypes.add(petType);
    seenGenesisIds.add(sk.genesisId);
    seenTags.add(sk.mechanicTag);
    seenNames.add(sk.name);
  }

  const benchProfile = makeRawProfile({
    id: 'bench_rank5',
    name: 'Bench HN',
    petType: 'hoang_thien_ky_lan_quan',
    isEvolved: true,
    isHonNguyen: true,
    weapon: 'weapon_mythic_1',
    gem: 'gem_mythic_3',
    soul: 'soul_mythic_5',
  });

  for (let i = 0; i < allPetKeys.length; i += 1) {
    const petType = allPetKeys[i];
    const pA = makeRawProfile({
      id: `p_${petType}`,
      name: `Hero_${petType}`,
      petType,
      isEvolved: true,
      isHonNguyen: true,
      weapon: 'weapon_mythic_4',
      gem: 'gem_mythic_4',
      soul: 'soul_mythic_2',
    });

    const res1v1 = await simulateBattle(pA, benchProfile, {
      mode: 'pvp',
      seed: 1000 + i,
      saveBattleLog: false,
      applyRewards: false,
      skipQuestTracking: true,
      skipBondPoints: true,
      preRender: false,
    });
    assert.equal(res1v1.success, true, `1v1 failed for ${petType}`);
    assert.ok(res1v1.turnCount >= 1 && res1v1.turnCount <= 30, `1v1 invalid turnCount for ${petType}`);
    assert.ok(Number.isFinite(res1v1.combatants.attacker.finalHp) && res1v1.combatants.attacker.finalHp >= 0, `1v1 attacker NaN/neg HP for ${petType}`);
    assert.ok(Number.isFinite(res1v1.combatants.defender.finalHp) && res1v1.combatants.defender.finalHp >= 0, `1v1 defender NaN/neg HP for ${petType}`);
    assert.ok(Number.isFinite(res1v1.finalHp.attacker) && Number.isFinite(res1v1.finalHp.defender));
    assert.ok(!res1v1.fullBattleLog.includes('[0]'), `1v1 log truncated with [0] for ${petType}`);
    assert.ok(!WINDOWS_UNICODE_EMOJI_RE.test(res1v1.fullBattleLog), `1v1 log contains Windows Unicode emoji for ${petType}`);
    assert.ok(!res1v1.fullBattleLog.includes('NaN'), `1v1 log contains NaN for ${petType}`);
  }

  for (let batch = 0; batch < Math.ceil(allPetKeys.length / 3); batch += 1) {
    const sliceA = allPetKeys.slice(batch * 3, batch * 3 + 3);
    while (sliceA.length < 3) sliceA.push(allPetKeys[sliceA.length]);
    const oppType = allPetKeys[(batch * 3 + 7) % allPetKeys.length];
    const teamA = await Promise.all(sliceA.map((pt, idx) => compileCombatant(makeRawProfile({
      id: `tA_${batch}_${idx}`,
      name: `A_${pt}`,
      petType: pt,
      isEvolved: true,
      isHonNguyen: true,
    }))));
    const teamB = await Promise.all([0, 1, 2].map((idx) => compileCombatant(makeRawProfile({
      id: `tB_${batch}_${idx}`,
      name: `B_${idx}`,
      petType: idx === 0 ? oppType : allPetKeys[(batch * 3 + idx + 11) % allPetKeys.length],
      isEvolved: true,
      isHonNguyen: true,
    }))));
    const res3v3 = simulateTeamBattle(teamA, teamB, { rng: createSeededRng(5000 + batch) });
    assert.ok(['A', 'B'].includes(res3v3.winnerSide), `3v3 invalid winner for batch ${batch}`);
    assert.ok(res3v3.turnCount >= 1 && res3v3.turnCount <= 30, `3v3 invalid turnCount for batch ${batch}`);
    assert.ok(!res3v3.fullBattleLog.includes('[0]'), `3v3 log truncated with [0] for batch ${batch}`);
    assert.ok(!res3v3.fullBattleLog.includes('NaN'), `3v3 log contains NaN for batch ${batch}`);
    assert.ok(!WINDOWS_UNICODE_EMOJI_RE.test(res3v3.fullBattleLog), `3v3 log contains Windows Unicode emoji for batch ${batch}`);
    for (const u of [...res3v3.teamA, ...res3v3.teamB]) {
      assert.ok(Number.isFinite(u.currentHp) && u.currentHp >= 0, `3v3 invalid unit HP for ${u.name}`);
    }
  }
});

test('3. Law 1 Mirror Compression: bounds [0.10, 0.20] enemy / [0.30, 0.40] self & thai_am_ngoc_tho_tien 1/3t = 33.3% RNG proc', async () => {
  for (const sk of Object.values(GENESIS_SKILL_REGISTRY)) {
    const eFactor = getLaw1MirrorDamping(sk, 'enemyDmg');
    const sFactor = getLaw1MirrorDamping(sk, 'selfStat');
    assert.ok(eFactor >= 0.10 && eFactor <= 0.20, `${sk.petType} enemy damping ${eFactor}`);
    assert.ok(sFactor >= 0.30 && sFactor <= 0.40, `${sk.petType} self damping ${sFactor}`);
  }

  // Fractional turn-lock compression: 1.665 * 0.20 = 0.333 (33.3%), NEVER 0 and NEVER >= 1 guarantee
  const thoSkill = GENESIS_SKILL_REGISTRY.thai_am_ngoc_tho_tien;
  assert.ok(thoSkill, 'Missing thai_am_ngoc_tho_tien');
  const comp = compressTurnLockToProc(1.665, 0.20);
  assert.equal(comp.turns, 1);
  assert.ok(Math.abs(comp.chance - 0.333) < 0.02, `Expected ~33.3% lock prob, got ${comp.chance}`);

  // Verify live Mirror match runs smoothly across multiple turns
  const bunny = await compileCombatant(makeRawProfile({
    id: 'mirror_bunny',
    name: 'Bunny',
    petType: 'thai_am_ngoc_tho_tien',
    isEvolved: true,
    isHonNguyen: true,
  }));
  const dragon = await compileCombatant(makeRawProfile({
    id: 'mirror_dragon',
    name: 'Dragon',
    petType: 'thuong_hai_long_nu',
    isEvolved: true,
    isHonNguyen: true,
  }));
  const sim = simulateBattleFast(bunny, dragon, { rng: createSeededRng(777), maxTurns: 30 });
  assert.ok(sim.turnCount >= 2, 'Mirror battle should last multiple turns cleanly');
});

test('4. Law 2 HP-Loss Guard (all channels), Anti-Cheese Blocks, and Đạo Uy Phán Quyết (0% loss in Turns 6-14)', async () => {
  // 4a. Direct cumulative budget across turns: T1-2 15%, T3-5 8%, T6-9 3%, T10+ 1%, plus 25% entryHp floor
  const hnUnit = {
    id: 'hn_guard_test',
    name: 'HN Guard',
    petType: 'cuu_tran_ngoc_quy_co',
    petRarityKey: 'hon_nguyen',
    isHonNguyen: true,
    maxHp: 100000,
    currentHp: 100000,
    initialMaxHp: 100000,
    shield: 0,
    state: createInitialCombatState(),
  };
  const lowerUnit = {
    id: 'lower_guard_test',
    name: 'ChanThan',
    petType: 'thanh_de_van_co_long',
    petRarityKey: 'evolved_supreme',
    isEvolved: true,
    maxHp: 100000,
    currentHp: 100000,
    initialMaxHp: 100000,
    shield: 0,
    state: createInitialCombatState(),
  };
  initGenesisBattleState([hnUnit], [lowerUnit], {});

  // Multiple hits in Turn 1 cannot exceed 15% (15000 HP) cumulatively
  resetTurnGenesisBudgets([hnUnit, lowerUnit], 1);
  const r1 = guardGenesisIncomingHpChange(hnUnit, 10000, 1, { attacker: lowerUnit, channel: 'direct_hit' });
  const r2 = guardGenesisIncomingHpChange(hnUnit, 10000, 1, { attacker: lowerUnit, channel: 'dot' });
  const r3 = guardGenesisIncomingHpChange(hnUnit, 10000, 1, { attacker: lowerUnit, channel: 'ultimate' });
  assert.equal(r1.appliedLoss + r2.appliedLoss + r3.appliedLoss, 15000);
  assert.equal(hnUnit.currentHp, 85000);

  // Turn 3 budget 8% (8000 HP) & absorbDamageWithShield honors it
  resetTurnGenesisBudgets([hnUnit, lowerUnit], 3);
  const absRes = absorbDamageWithShield(hnUnit, 999999, {
    damageType: 'dot',
    pierceRatio: 1,
    ignoresShield: true,
    minHp: 1,
    turnNumber: 3,
    attacker: lowerUnit,
  });
  assert.equal(absRes.hpLoss, 8000);
  assert.equal(hnUnit.currentHp, 77000);

  // Turn 6 budget 3% (3000 HP)
  resetTurnGenesisBudgets([hnUnit, lowerUnit], 6);
  const r6 = guardGenesisIncomingHpChange(hnUnit, 50000, 6, { attacker: lowerUnit, channel: 'domain_dot' });
  assert.equal(r6.appliedLoss, 3000);

  // Turn 10 budget 1% (1000 HP)
  resetTurnGenesisBudgets([hnUnit, lowerUnit], 10);
  const r10 = guardGenesisIncomingHpChange(hnUnit, 50000, 10, { attacker: lowerUnit, channel: 'counter_strike' });
  assert.equal(r10.appliedLoss, 1000);

  // Reflect cap <= 5% maxHp in T1-2, <= 2% in T3-5, 0% T6+
  resetTurnGenesisBudgets([hnUnit, lowerUnit], 2);
  const refT2 = guardGenesisIncomingHpChange(hnUnit, 99999, 2, { attacker: lowerUnit, isReflect: true });
  assert.ok(refT2.appliedLoss <= 5000, `Expected reflect <= 5000, got ${refT2.appliedLoss}`);
  resetTurnGenesisBudgets([hnUnit, lowerUnit], 6);
  const refT6 = guardGenesisIncomingHpChange(hnUnit, 99999, 6, { attacker: lowerUnit, isReflect: true });
  assert.equal(refT6.appliedLoss, 0);

  // Life floor 25% of entryHp cannot be breached even if budget allowed
  hnUnit.currentHp = 26000;
  resetTurnGenesisBudgets([hnUnit, lowerUnit], 2);
  const floorRes = guardGenesisIncomingHpChange(hnUnit, 14000, 2, { attacker: lowerUnit });
  assert.equal(hnUnit.currentHp, 25000);
  assert.equal(floorRes.lifeFloored, true);

  // 4b. Cheese blocks: haxLock, weapon_mythic_1, attackSelf, hpSwap, instantExecute, domain maxHpCutPct
  const cheeseAttacker = await compileCombatant(makeRawProfile({
    id: 'cheese_lower',
    name: 'CheeseLower',
    petType: 'linh_mieu_hoa_tien',
    weapon: 'weapon_mythic_1',
    gem: 'gem_mythic_2',
    soul: 'soul_mythic_1',
    domain: 'domain_mythic_1',
  }));
  const hnTarget = await compileCombatant(makeRawProfile({
    id: 'hn_anti_cheese',
    name: 'HNAntiCheese',
    petType: 'hoang_thien_ky_lan_quan',
    isEvolved: true,
    isHonNguyen: true,
  }));
  initGenesisBattleState([cheeseAttacker], [hnTarget], {});
  triggerBattleStart(cheeseAttacker, hnTarget, () => 0.01);
  assert.equal(hnTarget.state.haxLockedTurns, 0, 'Lower-tier haxLock must be blocked against Hon Nguyen');
  assert.equal(hnTarget.state.antiImmortalityTurns, 0, 'Lower-tier antiImmortalityTurns must be blocked against Hon Nguyen');
  assert.equal(hnTarget.state.antiShieldTurns, 0, 'Lower-tier antiShieldTurns must be blocked against Hon Nguyen');

  // Domain maxHpCutPct cannot shrink Hồn Nguyên maxHp
  const hnMaxHpBeforeDom = hnTarget.maxHp;
  const domSt = initDomainBattleState(cheeseAttacker, hnTarget);
  domSt.attacker.own = domSt.attacker.own || {};
  cheeseAttacker.domainLoadout.domain = {
    ...(cheeseAttacker.domainLoadout.domain || {}),
    domain_id: 'test_maxhp_cut',
    name: 'Test Cut Domain',
    element: 'Minh',
    base_energy: 99,
    maxHpCutPct: 0.40,
  };
  const domStateCut = initDomainBattleState(cheeseAttacker, hnTarget);
  processTurnDomainPhase(2, cheeseAttacker, hnTarget, domStateCut, () => 0.1, {});
  assert.equal(hnTarget.maxHp, hnMaxHpBeforeDom, 'Lower-tier Domain maxHpCutPct must be blocked against Hon Nguyen');

  // Lower-tier charm / attackSelf blocked
  const tsCharm = triggerTurnStart(hnTarget, cheeseAttacker, () => 0.01, 2);
  assert.equal(tsCharm.attackSelf, false, 'Lower-tier soul_mythic_1 Charm attackSelf must be blocked');

  // Lower-tier instantExecute & man_da_la_linh_thu blocked
  const execAttacker = await compileCombatant(makeRawProfile({
    id: 'exec_lower',
    name: 'ExecLower',
    petType: 'u_minh_lang_vuong',
    weapon: 'weapon_mythic_5',
    soul: 'soul_mythic_3',
    atk: 50000,
  }));
  hnTarget.currentHp = Math.floor(hnTarget.maxHp * 0.10);
  const atkPhase = triggerAttackPhase(execAttacker, hnTarget, 5000, () => 0.01, { multiplier: 1, isTrueDamage: false }, { turnNumber: 2 });
  assert.equal(atkPhase.instantExecute, false, 'Lower-tier instantExecute must be blocked against Hon Nguyen');

  // Lower-tier hpSwap blocked
  hnTarget.currentHp = hnTarget.maxHp;
  execAttacker.currentHp = Math.floor(execAttacker.maxHp * 0.05);
  triggerPostDamage(execAttacker, hnTarget, { incomingDamage: 1000, rng: () => 0.01 });
  assert.equal(execAttacker.state.hpSwapUsed, false, 'Lower-tier hpSwap must be blocked against Hon Nguyen');

  // 4c. Ultimate Law 2 HP loss guard: Rank 4 trueMaxHpDmgPct & drainEnemyCurrHpPct respect Law 2 15% cap!
  const ultLower = await compileCombatant(makeRawProfile({
    id: 'ult_lower',
    name: 'UltLower',
    petType: 'cuu_thien_loi_de_ho',
    isEvolved: true,
    atk: 200000,
  }));
  const hnDefender = await compileCombatant(makeRawProfile({
    id: 'hn_def_ult',
    name: 'HNDefUlt',
    petType: 'tu_tieu_loi_ho_quan',
    isEvolved: true,
    isHonNguyen: true,
  }));
  initGenesisBattleState([ultLower], [hnDefender], {});
  resetTurnGenesisBudgets([ultLower, hnDefender], 1);
  Object.assign(ultLower.state.ultimate, {
    cooldown: 0,
    dmgDealt: 9999999,
    dmgTaken: 9999999,
    crits: 20,
    dodges: 20,
    burnTicksApplied: 20,
    healsPctAccum: 5,
    healEvents: 10,
    cleanses: 10,
    turnsLived: 10,
    shieldTurns: 10,
    firstStrikes: 10,
    stunsApplied: 10,
    reviveTriggered: true,
  });
  const entryHp = hnDefender.currentHp;
  tryTriggerUltimate(ultLower, hnDefender, { rng: () => 0.1, turnNumber: 1 });
  assert.ok(hnDefender.currentHp >= Math.floor(entryHp * 0.85), 'Lower-tier Ultimate must respect 15% Law 2 T1 cap');

  // 4d. 1v1 & 3v3 Stress Test vs top Chan Than Immortal Tank (0% loss, finishes in Turns 6-14, keeps T1-2 pacing)
  const hnChampPets = ['hong_mong_cuu_vy_tien', 'bach_de_kiem_ho_quan', 'cuu_thien_long_phuong_co', 'xich_diem_phuong_hoang_co'];
  for (let s = 0; s < hnChampPets.length; s += 1) {
    const pt = hnChampPets[s];
    const pHN = makeRawProfile({
      id: `hn_champ_${pt}`,
      name: `HN_${pt}`,
      petType: pt,
      isEvolved: true,
      isHonNguyen: true,
      weapon: 'weapon_mythic_4',
      gem: 'gem_mythic_3',
      soul: 'soul_mythic_5',
    });
    const pImmortalTank = makeRawProfile({
      id: `tank_r4_${s}`,
      name: `ImmortalTank_${s}`,
      petType: 'bac_hai_huyen_vu_de',
      isEvolved: true,
      isHonNguyen: false,
      weapon: 'weapon_mythic_3',
      gem: 'gem_mythic_1',
      soul: 'soul_mythic_3',
      def: 15000,
      atk: 8000,
    });
    const res = await simulateBattle(pHN, pImmortalTank, {
      mode: 'pvp',
      seed: 8000 + s,
      saveBattleLog: false,
      applyRewards: false,
      skipQuestTracking: true,
      skipBondPoints: true,
      preRender: false,
    });
    assert.equal(res.winner.id, `hn_champ_${pt}`, `${pt} must have 0% loss against Rank 4 Immortal Tank`);
    assert.ok(res.turnCount <= 14, `${pt} vs Rank 4 Immortal Tank must finish <= 14 turns (got ${res.turnCount})`);
    assert.ok(res.turnCount >= 2, `${pt} vs Rank 4 Immortal Tank should keep T1-2 dramatic pacing (got ${res.turnCount})`);
  }

  // 3v3 Immortal Tank squad vs Hồn Nguyên leader -> backline cleared cleanly <= Turn 14 via Đạo Uy Phán Quyết
  const teamHn = [await compileCombatant(makeRawProfile({
    id: 'team_hn_leader',
    name: 'HN Leader',
    petType: 'hong_mong_cuu_vy_tien',
    isEvolved: true,
    isHonNguyen: true,
  }))];
  const teamR4 = await Promise.all([
    'bac_hai_huyen_vu_de',
    'chu_tuoc_au_dieu',
    'huyen_vu_linh_quy',
  ].map((pt, idx) => compileCombatant(makeRawProfile({
    id: `team_r4_${idx}`,
    name: `Tank_${idx}`,
    petType: pt,
    isEvolved: idx === 0,
    gem: 'gem_mythic_1',
    soul: 'soul_mythic_3',
    def: 18000,
  }))));
  const teamRes = simulateTeamBattle(teamHn, teamR4, { rng: createSeededRng(9991) });
  assert.equal(teamRes.winnerSide, 'A', 'Hon Nguyen 1v3 must defeat Rank <= 4 Immortal Tank squad (0% loss)');
  assert.ok(teamRes.turnCount <= 14, `3v3 vs Immortal Tank squad must clear backline <= Turn 14 (got ${teamRes.turnCount})`);
  for (const enemy of teamRes.teamB) {
    assert.equal(enemy.currentHp, 0, `3v3 backline member ${enemy.name} must be KO by Đạo Uy Phán Quyết`);
  }
});

test('5. Fuyumi Rank 6 Protection: Rank 5 NEVER suppresses Fuyumi, and Fuyumi enforces Law 2 vs Rank 5', async () => {
  const fuyumi = await compileCombatant(makeRawProfile({
    id: cat.FUYUMI_USER_ID,
    name: 'Fuyumi',
    petType: 'cuu_vi_hong_ho',
    rarity: 'Tối Thượng Thần Thoại',
    rarityKey: 'supreme',
    isEvolved: true,
    isHonNguyen: true,
    weapon: 'weapon_mythic_4',
    gem: 'gem_mythic_3',
    soul: 'soul_mythic_2',
  }));
  const peerRank5 = await compileCombatant(makeRawProfile({
    id: 'rank5_challenger',
    name: 'Rank5Challenger',
    petType: 'bach_de_kiem_ho_quan',
    isEvolved: true,
    isHonNguyen: true,
    weapon: 'weapon_mythic_5',
    gem: 'gem_mythic_4',
    soul: 'soul_mythic_3',
  }));

  assert.equal(getTierRank(fuyumi), 6);
  assert.equal(getTierRank(peerRank5), 5);
  assert.equal(isLaw2Superior(peerRank5, fuyumi), false, 'Rank 5 must NEVER trigger Law 2 against Fuyumi Rank 6');
  assert.equal(isLaw2Superior(fuyumi, peerRank5), true, 'Fuyumi Rank 6 must enforce Law 2 against Rank 5');

  const res = await simulateBattle(
    makeRawProfile({ id: cat.FUYUMI_USER_ID, name: 'Fuyumi', petType: 'cuu_vi_hong_ho', rarity: 'Tối Thượng Thần Thoại', rarityKey: 'supreme', isEvolved: true, isHonNguyen: true }),
    makeRawProfile({ id: 'rank5_challenger', name: 'Rank5Challenger', petType: 'bach_de_kiem_ho_quan', isEvolved: true, isHonNguyen: true }),
    { mode: 'pvp', seed: 2026, saveBattleLog: false, applyRewards: false, skipQuestTracking: true, skipBondPoints: true, preRender: false },
  );
  assert.equal(res.winner.id, cat.FUYUMI_USER_ID, 'Fuyumi Rank 6 must beat Rank 5 via Rank 6 supremacy');
  assert.ok(res.turnCount <= 14, `Fuyumi Rank 6 vs Rank 5 should resolve <= Turn 14 (got ${res.turnCount})`);
});

test('6. Boss Raid (SS..SSS+) & Dungeon Exemptions + Bet Hồn Nguyên Mirror-Only Pairing', async () => {
  // 6a. Vein Raid Boss SSS+ bypasses Law 2 floor and Law 2 suppression
  const ssspTier = V14_SPIRIT_VEIN_TIERS.find((t) => t.tier_code === 'SSS+') || V14_SPIRIT_VEIN_TIERS.find((t) => t.tier_code === 'SS');
  assert.ok(ssspTier, 'Expected SS..SSS+ tier in V14_SPIRIT_VEIN_TIERS');
  const bossSssp = buildBossCombatant(ssspTier);
  const hnPlayer = await compileCombatant(makeRawProfile({
    id: 'hn_vs_boss',
    name: 'HNPlayer',
    petType: 'hong_mong_cuu_vy_tien',
    isEvolved: true,
    isHonNguyen: true,
  }));
  initGenesisBattleState([hnPlayer], [bossSssp], { mode: '3vBoss' });
  assert.equal(isLaw2Superior(hnPlayer, bossSssp, { mode: '3vBoss' }), false, 'Law 2 must bypass SS..SSS+ Raid Boss');
  resetTurnGenesisBudgets([hnPlayer, bossSssp], 1);
  const expectedKillLoss = hnPlayer.maxHp;
  const bossHit = guardGenesisIncomingHpChange(hnPlayer, expectedKillLoss * 5, 1, { attacker: bossSssp, mode: '3vBoss' });
  assert.equal(bossHit.appliedLoss, expectedKillLoss, 'Raid Boss damage must NOT be clamped to 15% or 25% floor');
  assert.equal(hnPlayer.currentHp, 0);

  // 6b. Dungeon rules exemption (mode: 'dungeon' & dungeonRules: true) in simulateBattleFast
  const dunPlayer = await compileCombatant(makeRawProfile({
    id: 'hn_vs_dun',
    name: 'HNDungeon',
    petType: 'tu_tieu_loi_ho_quan',
    isEvolved: true,
    isHonNguyen: true,
  }));
  const dunEnemy = await compileCombatant(makeRawProfile({
    id: 'dun_npc',
    name: 'Dungeon Warden',
    petType: 'hoa_diem_ho',
    atk: 999999,
    def: 50000,
    spd: 99999,
  }));
  dunPlayer.state.dungeonNoHeal = true;
  dunPlayer.state.dungeonNoRevive = true;
  const dunSim = simulateBattleFast(dunPlayer, dunEnemy, {
    rng: createSeededRng(42),
    mode: 'dungeon',
    dungeonRules: true,
  });
  assert.equal(dunSim.attackerWon, false, 'Under dungeonRules/mode=dungeon, giant Dungeon Warden must defeat Hon Nguyen without 25% floor');
  assert.equal(dunSim.attackerHp, 0);

  // 6c. runtimeConfig.bet.botGenesisChance + betService Mirror-only pairing
  const betCfg = getRuntimeConfig('bet');
  assert.equal(betCfg.botGenesisChance, 0.02, 'Default botGenesisChance must be 0.02');

  try {
    __setRuntimeConfigForTest('bet', { botGenesisChance: 1.0, botUniqueChance: 0.0 });
    const mirrorEp = computeBetMatchup(991101);
    assert.equal(mirrorEp.botA.isHonNguyen, true, 'Side A must be Hon Nguyen when botGenesisChance=1.0');
    assert.equal(mirrorEp.botB.isHonNguyen, true, 'Side B must ALSO be Hon Nguyen (Mirror-only)');
    assert.equal(mirrorEp.botA.level, 100);
    assert.equal(mirrorEp.botB.level, 100);
    assert.equal(mirrorEp.botA.star, 10);
    assert.equal(mirrorEp.botB.star, 10);

    __setRuntimeConfigForTest('bet', { botGenesisChance: 0.0, botUniqueChance: 1.0 });
    const nonGenesisEp = computeBetMatchup(991102);
    assert.equal(Boolean(nonGenesisEp.botA.isHonNguyen), false, 'Side A must NOT be Hon Nguyen when botGenesisChance=0');
    assert.equal(Boolean(nonGenesisEp.botB.isHonNguyen), false, 'Side B must NOT be Hon Nguyen when botGenesisChance=0');
    assert.equal(nonGenesisEp.botA.isUniqueTier, true);
    assert.equal(nonGenesisEp.botB.isUniqueTier, true);
  } finally {
    __setRuntimeConfigForTest(null);
  }
});

test('7. Review Fixes: Tuyet Da vs Fuyumi, Ult Dungeon Lethal, Ky Lan Defender-Only, Anti-Pierce, Quills, Dodge/CleanseWard & Stun/Charm Early Returns', async () => {
  // 7a. #26 tuyet_da_ngan_xa_co cannot erode Rank 6 Fuyumi's maxHp or plant cleanseTrap
  const snakeR5 = await compileCombatant(makeRawProfile({
    id: 'r5_snake',
    name: 'SnakeR5',
    petType: 'tuyet_da_ngan_xa_co',
    isEvolved: true,
    isHonNguyen: true,
  }));
  const fuyumiR6 = await compileCombatant(makeRawProfile({
    id: cat.FUYUMI_USER_ID,
    name: 'FuyumiR6',
    petType: 'cuu_vi_hong_ho',
    rarity: 'Tối Thượng Thần Thoại',
    rarityKey: 'supreme',
    isEvolved: true,
    isHonNguyen: true,
  }));
  initGenesisBattleState([snakeR5], [fuyumiR6], {});
  const fuyumiMaxBefore = fuyumiR6.maxHp;
  const fuyumiHpBefore = fuyumiR6.currentHp;
  triggerGenesisPostDamage(fuyumiR6, snakeR5, { damageDealt: 1000, absorbedByShield: 0, isCrit: false }, () => 0.1, { turnNumber: 1 });
  assert.equal(fuyumiR6.maxHp, fuyumiMaxBefore, 'Rank 5 tuyet_da_ngan_xa_co must NOT reduce Fuyumi Rank 6 maxHp');
  assert.equal(fuyumiR6.currentHp, fuyumiHpBefore, 'Rank 5 tuyet_da_ngan_xa_co must NOT drop Fuyumi Rank 6 currentHp');
  assert.equal(fuyumiR6.state.genesis.cleanseTrapCount, 0, 'Rank 5 must NOT plant cleanseTrap on Fuyumi Rank 6');

  // 7b. ultimateEngine passes lawOpts to triggerLethalInterception in dungeon mode (Rank 5 dies cleanly at 0 HP)
  const dunLower = await compileCombatant(makeRawProfile({
    id: 'dun_ult_lower',
    name: 'DunLower',
    petType: 'cuu_thien_loi_de_ho',
    isEvolved: true,
    atk: 999999,
  }));
  const dunHn = await compileCombatant(makeRawProfile({
    id: 'dun_ult_hn',
    name: 'DunHN',
    petType: 'hoang_thien_ky_lan_quan',
    isEvolved: true,
    isHonNguyen: true,
  }));
  dunHn.currentHp = 1000;
  initGenesisBattleState([dunLower], [dunHn], { mode: 'dungeon', dungeonRules: true });
  Object.assign(dunLower.state.ultimate, {
    cooldown: 0,
    dmgDealt: 9999999,
    dmgTaken: 9999999,
    crits: 20,
    dodges: 20,
    burnTicksApplied: 20,
    healsPctAccum: 5,
    healEvents: 10,
    cleanses: 10,
    turnsLived: 10,
    shieldTurns: 10,
    firstStrikes: 10,
    stunsApplied: 10,
    reviveTriggered: true,
  });
  tryTriggerUltimate(dunLower, dunHn, { rng: () => 0.1, turnNumber: 2, mode: 'dungeon', dungeonRules: true });
  assert.equal(dunHn.currentHp, 0, 'Under dungeon mode, lethal Ultimate must kill Rank 5 without Law 2 25% life floor');

  // 7c. #10 hoang_thien_ky_lan_quan only triggers on defense (never when Ky Lan is the attacker)
  const kyLan = await compileCombatant(makeRawProfile({
    id: 'kylan_att',
    name: 'KyLan',
    petType: 'hoang_thien_ky_lan_quan',
    isEvolved: true,
    isHonNguyen: true,
  }));
  const dummyFoe = await compileCombatant(makeRawProfile({
    id: 'dummy_r4',
    name: 'Dummy',
    petType: 'hoa_diem_ho',
  }));
  initGenesisBattleState([kyLan], [dummyFoe], {});
  kyLan.state.genesis.flags.tectonicPool = 0;
  const foeHpStart = dummyFoe.currentHp;
  triggerGenesisPostDamage(dummyFoe, kyLan, { damageDealt: 50000, absorbedByShield: 0 }, () => 0.1, { turnNumber: 2 });
  assert.equal(kyLan.state.genesis.flags.tectonicPool, 0, 'Ky Lan as ATTACKER must NOT store dealt damage into tectonicPool');
  assert.equal(dummyFoe.currentHp, foeHpStart, 'Ky Lan as ATTACKER must NOT fire defensive Tectonic Quake');

  triggerGenesisPostDamage(kyLan, dummyFoe, { damageDealt: 20000, absorbedByShield: 5000 }, () => 0.1, { turnNumber: 2 });
  assert.ok(dummyFoe.currentHp < foeHpStart, 'Ky Lan as DEFENDER must release stored Tectonic Quake back onto attacker');

  // 7d. #28 ngan_ha_tinh_kinh_co antiPierceTurns cuts enemy defPierce & shieldPierce by 70%
  const whaleDef = await compileCombatant(makeRawProfile({
    id: 'whale_def',
    name: 'Whale',
    petType: 'ngan_ha_tinh_kinh_co',
    isEvolved: true,
    isHonNguyen: true,
  }));
  const piercerAtk = await compileCombatant(makeRawProfile({
    id: 'piercer_r4',
    name: 'Piercer',
    petType: 'hoa_diem_ho',
    weapon: 'weapon_epic_5',
  }));
  initGenesisBattleState([piercerAtk], [whaleDef], {});
  triggerGenesisBattleStart([piercerAtk], [whaleDef], () => 0.5, {});
  assert.equal(whaleDef.state.genesis.flags.antiPierceTurns, 3);
  assert.ok(Math.abs(getGenesisAntiPierceCut(whaleDef, piercerAtk, 1) - 0.70) < 1e-6);
  const atkRes = triggerAttackPhase(piercerAtk, whaleDef, 2000, () => 0.99, { multiplier: 1, isTrueDamage: false }, { turnNumber: 1 });
  assert.ok(Math.abs(atkRes.shieldPiercePct - (0.25 * 0.30)) < 1e-6, `Expected 70% antiPierce cut on shieldPiercePct (got ${atkRes.shieldPiercePct})`);

  // 7e. #12 linh_tieu_ngan_hac_co gains silverQuills on dodge & defense, never when attacking
  const crane = await compileCombatant(makeRawProfile({
    id: 'crane_r5',
    name: 'Crane',
    petType: 'linh_tieu_ngan_hac_co',
    isEvolved: true,
    isHonNguyen: true,
  }));
  initGenesisBattleState([crane], [dummyFoe], {});
  triggerGenesisBattleStart([crane], [dummyFoe], () => 0.5, {});
  assert.equal(crane.state.genesis.flags.silverQuills, 1);
  // Attacking dummyFoe must NOT increment crane's quills
  triggerGenesisPostDamage(dummyFoe, crane, { damageDealt: 1000 }, () => 0.5, { turnNumber: 1 });
  assert.equal(crane.state.genesis.flags.silverQuills, 1, 'Crane must not gain silverQuills when attacking');
  // Dodging via guaranteedDodgeHits increments silverQuills
  crane.state.guaranteedDodgeHits = 1;
  const dodgeRes = evaluateTargetDodgePhase(dummyFoe, crane, () => 0.5, { turnNumber: 1 });
  assert.equal(dodgeRes?.isDodged, true);
  assert.equal(crane.state.genesis.flags.silverQuills, 2, 'Crane must gain +1 silverQuill on dodge');
  // Defending against hit increments silverQuills
  triggerGenesisPostDamage(crane, dummyFoe, { damageDealt: 1000 }, () => 0.5, { turnNumber: 1 });
  assert.equal(crane.state.genesis.flags.silverQuills, 3, 'Crane must gain +1 silverQuill when defending');

  // 7f. #21 cuu_sac_linh_duong_co & #29 luu_ly_tinh_nga_co dodge bonuses + #29 buff shear stat cleanup
  const goat = await compileCombatant(makeRawProfile({
    id: 'goat_r5',
    name: 'Goat',
    petType: 'cuu_sac_linh_duong_co',
    isEvolved: true,
    isHonNguyen: true,
  }));
  initGenesisBattleState([goat], [dummyFoe], {});
  assert.ok(Math.abs(getGenesisDodgeBonus(goat, dummyFoe) - 0.25) < 1e-6);

  const moth = await compileCombatant(makeRawProfile({
    id: 'moth_r5',
    name: 'Moth',
    petType: 'luu_ly_tinh_nga_co',
    isEvolved: true,
    isHonNguyen: true,
  }));
  const freshMothFoe = await compileCombatant(makeRawProfile({
    id: 'fresh_moth_foe',
    name: 'FreshFoe',
    petType: 'hoa_diem_ho',
  }));
  initGenesisBattleState([moth], [freshMothFoe], {});
  moth.state.burnTurns = 2;
  freshMothFoe.state.poisonActive = true;
  assert.ok(Math.abs(getGenesisDodgeBonus(moth, freshMothFoe) - 0.20) < 1e-6);

  // Buff shear cleanup on ultAtkBuff when turns reaches 0
  const baseFoeAtk = freshMothFoe.atk;
  freshMothFoe.atk += 500;
  freshMothFoe.state.ultAtkBuff = { amount: 500, turns: 1 };
  freshMothFoe.state.damageReductionPct = 0.25;
  freshMothFoe.state.damageReductionTurns = 1;
  triggerDamageReceived(moth, 1000, freshMothFoe, () => 0.99, { turnNumber: 2 });
  assert.equal(freshMothFoe.state.ultAtkBuff, null, 'Sheared ultAtkBuff must clear at 0 turns');
  assert.equal(freshMothFoe.atk, baseFoeAtk, 'Sheared ultAtkBuff must subtract added ATK');
  assert.equal(freshMothFoe.state.damageReductionPct, 0, 'Sheared damageReductionPct must reset at 0 turns');

  // 7g. #24 dao_tri_bach_nga_co cleanseWardTurns persists through same-turn TurnStart and blocks CC in Turn 2
  const goose = await compileCombatant(makeRawProfile({
    id: 'goose_r5',
    name: 'Goose',
    petType: 'dao_tri_bach_nga_co',
    soul: 'soul_epic_3',
    isEvolved: true,
    isHonNguyen: true,
  }));
  initGenesisBattleState([goose], [dummyFoe], {});
  goose.state.atkDebuffTurns = 2;
  const tsWard = triggerTurnStart(goose, dummyFoe, () => 0.99, 2);
  assert.ok(tsWard);
  assert.equal(goose.state.genesis.cleanseWardTurns, 1, 'Cleanse granted on turn 2 must stay active throughout turn 2');
  assert.equal(isControlImmune(goose, 'cc'), true, 'Cleanse ward must protect Goose throughout the same turn');
  // Next turn without debuffs: ward cleanly expires on turn 3
  const tsWardNext = triggerTurnStart(goose, dummyFoe, () => 0.99, 3);
  assert.ok(tsWardNext);
  assert.equal(goose.state.genesis.cleanseWardTurns, 0, 'Cleanse ward must expire cleanly on next turn when not refreshed');

  // 7h. thai_am_ngoc_tho_tien Mirror per-turn 1/3 proc (triggers on Turn 1 when rng < 1/3)
  const rabbitA = await compileCombatant(makeRawProfile({
    id: 'rab_a',
    name: 'RabA',
    petType: 'thai_am_ngoc_tho_tien',
    isEvolved: true,
    isHonNguyen: true,
  }));
  const peerB = await compileCombatant(makeRawProfile({
    id: 'peer_b',
    name: 'PeerB',
    petType: 'bach_de_kiem_ho_quan',
    isEvolved: true,
    isHonNguyen: true,
  }));
  initGenesisBattleState([rabbitA], [peerB], {});
  triggerGenesisTurnStart(rabbitA, peerB, () => 0.10, 1);
  assert.equal(rabbitA.state.guaranteedDodgeHits, 1);
  assert.equal(rabbitA.state.isDoubleTurn, true);
  assert.equal(peerB.state.isStunned, true);

  // 7i. Stunned early return in triggerTurnStart still runs passive Genesis ticks & #17 u_lam_hai_mau_co applies HAX penalty / Crit Resist / Ult CD delay
  const jelly = await compileCombatant(makeRawProfile({
    id: 'jelly_r5',
    name: 'Jelly',
    petType: 'u_lam_hai_mau_co',
    isEvolved: true,
    isHonNguyen: true,
  }));
  const tortoise = await compileCombatant(makeRawProfile({
    id: 'tortoise_r5',
    name: 'Tortoise',
    petType: 'cuu_tran_ngoc_quy_co',
    isEvolved: true,
    isHonNguyen: true,
  }));
  initGenesisBattleState([tortoise], [jelly], {});
  triggerGenesisBattleStart([tortoise], [jelly], () => 0.5, {});
  tortoise.state.genesis.deferredEarthPool = 3000;
  tortoise.state.genesis.deferredEarthTurns = 3;
  tortoise.state.genesis.soulSeveredTurns = 2;
  tortoise.state.isStunned = true;
  const stunnedTs = triggerTurnStart(tortoise, jelly, () => 0.5, 2);
  assert.equal(stunnedTs.skipTurn, true);
  assert.equal(tortoise.state.genesis.soulSeveredTurns, 1, 'Stunned early return must still tick soulSeveredTurns');
  assert.equal(tortoise.state.genesis.deferredEarthTurns, 2, 'Stunned early return must still tick deferredEarthPool');

  assert.ok(jelly.state.genesis.critResistBonus > 0, '#17 u_lam_hai_mau_co must set critResistBonus');
  tortoise.state.genesis.hitsTaken = 0;
  jelly.state.genesis.flags.hitsTaken = 2;
  tortoise.state.ultimate = { ...(tortoise.state.ultimate || {}), active: true, cooldown: 2, dmgDealt: 10000 };
  triggerDamageReceived(jelly, 1000, tortoise, () => 0.99, { turnNumber: 2 });
  assert.ok(tortoise.state.genesis.haxProcPenalty > 0, '#17 discharge must apply haxProcPenalty');
  assert.ok(getHaxProcMultiplier(tortoise) < 1, 'getHaxProcMultiplier must reflect haxProcPenalty');
});
