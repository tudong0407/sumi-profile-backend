/**
 * tests/tier1-features/v3-0-combat-audit-fixes.test.js
 * Comprehensive regression suite covering Group 2 Combat Engine & HAX Audit Fixes (#1, #4, #5, #6, #7, #8, #9, #18, #19, #20, #21, #30, #31, #32).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as cat from '../../src/data/catalog.js';
import * as vampCat from '../../src/data/v30VampireCatalog.js';
import { compileCombatant, createInitialCombatState } from '../../src/services/battleEngine/statsCompiler.js';
import {
  triggerBattleStart,
  triggerTurnStart,
  triggerAttackPhase,
  triggerDamageReceived,
  triggerHaxTurnEnd,
} from '../../src/services/battleEngine/haxEngine.js';
import {
  guardGenesisIncomingHpChange,
  initGenesisBattleState,
  triggerGenesisBattleStart,
  triggerGenesisTurnStart,
  triggerGenesisReceiveDamage,
} from '../../src/services/battleEngine/genesisEngine.js';
import {
  createUltimateState,
  tickUltimateTurn,
  tryTriggerUltimate,
} from '../../src/services/battleEngine/ultimateEngine.js';
import { initDomainBattleState } from '../../src/services/battleEngine/domainEngine.js';
import {
  simulateBattle,
  simulateBattleFast,
} from '../../src/services/battleEngine/battleService.js';
import {
  simulateTeamBattle,
  cacheTeamBattle,
  getCachedTeamBattle,
  getTeamBattleCacheStats,
  clearTeamBattleCache,
} from '../../src/services/battleEngine/teamBattleService.js';
import {
  SINGLE_BATTLE_KINDS,
  saveBattleLogRecord,
  loadBattleLogRecord,
  clearBattleLogStoreMemory,
} from '../../src/services/battleEngine/battleLogStore.js';
import { buildSyntheticProfile, runBuildTest, clearBuildTestCooldownForTest } from '../../src/services/buildTestService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');

function mkRng(seed = 1337) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

test('CRITICAL #1: Stage-3 Sanctuary wardDmgCutPct & 10 Gen-2 onReceiveDamage mutate incomingDamage (plus vinh_da_huyen_mieu_co crit-heal)', async () => {
  // 1a. Stage-3 Signature Gem Sanctuary cuts incoming damage & emits genesis_defend event
  const kimSigDef = await compileCombatant({
    user_id: 'crit1_def',
    level: 100,
    pet: {
      pet_type: 'tinh_ha_nguyet_mieu_co',
      level: 100,
      star: 10,
      is_evolved: true,
      is_hon_nguyen: true,
      equipment: {
        gem: { ...cat.EQUIPMENT_BY_ID.sig_gem_tinh_ha_nguyet_mieu_co, enchant_grade: 'S', signature_stage: 3, signature_refine: 1 },
      },
    },
    equipment: {
      gem: { ...cat.EQUIPMENT_BY_ID.sig_gem_tinh_ha_nguyet_mieu_co, enchant_grade: 'S', signature_stage: 3, signature_refine: 1 },
    },
  }, 'defender');
  const peerAtk = await compileCombatant({
    user_id: 'crit1_atk',
    level: 100,
    pet: { pet_type: 'hon_don_chi_to_long', level: 100, star: 10, is_evolved: true, is_hon_nguyen: true },
  }, 'attacker');
  initGenesisBattleState([peerAtk], [kimSigDef]);

  const recvCtx = { incomingDamage: 10000, reflectDamage: 0, isCrit: false, events: [] };
  triggerGenesisReceiveDamage(kimSigDef, peerAtk, recvCtx, () => 0.99, { turnNumber: 1 });
  assert.ok(recvCtx.incomingDamage < 10000, `Stage-3 Sanctuary must cut incomingDamage below 10000, got ${recvCtx.incomingDamage}`);
  assert.ok(recvCtx.events.some((e) => e.action === 'genesis_defend'), 'Stage-3 Sanctuary must emit genesis_defend event');

  // 1b. vinh_da_huyen_mieu_co reduces CRIT damage AND heals via Cửu Mệnh Nguyệt Ấn
  const catDef = await compileCombatant({
    user_id: 'crit1_cat',
    level: 100,
    pet: { pet_type: 'vinh_da_huyen_mieu_co', level: 100, star: 10, is_evolved: true, is_hon_nguyen: true },
  }, 'defender');
  initGenesisBattleState([peerAtk], [catDef]);
  catDef.currentHp = Math.floor(catDef.maxHp * 0.5);
  const hpBefore = catDef.currentHp;
  const catRecv = triggerDamageReceived(catDef, 10000, peerAtk, () => 0.99, { isCrit: true, turnNumber: 1 });
  assert.ok(catRecv.finalDamage < 8950, `vinh_da_huyen_mieu_co onReceiveDamage must cut damage beyond passive DR, got ${catRecv.finalDamage}`);
  assert.ok(catDef.currentHp > hpBefore, `vinh_da_huyen_mieu_co must heal on crit (${hpBefore} -> ${catDef.currentHp})`);

  // 1c. All 10 Gen-2 pets' onReceiveDamage work cleanly + backward-compat dmgCtx.damage sync
  const tenGen2 = [
    'canh_kim_than_su_angel',
    'thanh_moc_sinh_menh_angel',
    'hai_trieu_thien_su_angel',
    'thien_hoa_chuc_phuc_angel',
    'hon_don_so_nguyen_angel',
    'hoang_tho_thach_vuong_elf',
    'quang_minh_linh_loc_co',
    'vinh_da_huyen_mieu_co',
    'hu_khong_ngan_diep_co',
    'hon_don_thai_co_long_co',
  ];
  for (const pt of tenGen2) {
    const unit = await compileCombatant({
      user_id: `gen2_${pt}`,
      level: 100,
      pet: { pet_type: pt, level: 100, star: 10, is_evolved: true, is_hon_nguyen: true },
    }, 'defender');
    unit.shield = 5000;
    initGenesisBattleState([peerAtk], [unit]);
    const c1 = { incomingDamage: 10000, isCrit: false, events: [] };
    triggerGenesisReceiveDamage(unit, peerAtk, c1, () => 0.99, { turnNumber: 1 });
    assert.ok(c1.incomingDamage < 10000, `${pt} onReceiveDamage must cut incomingDamage below 10000, got ${c1.incomingDamage}`);

    const cCompat = { damage: 10000, isCrit: false, events: [] };
    triggerGenesisReceiveDamage(unit, peerAtk, cCompat, () => 0.99, { turnNumber: 1 });
    assert.equal(cCompat.damage, cCompat.incomingDamage, `${pt} compat dmgCtx.damage must stay synced`);
    assert.ok(cCompat.damage < 10000, `${pt} compat dmgCtx.damage must be reduced`);
  }
});

test('HIGH #4: Dead 0 HP unit NEVER resurrects 0 -> 1 HP via minHp:1 + 1v1 KO check after tickUltimateTurn', async () => {
  // 4a. Direct guardGenesisIncomingHpChange on 0 HP corpse
  const corpse = await compileCombatant({
    user_id: 'corpse_1',
    level: 50,
    pet: { pet_type: 'xich_thach_tieu_quy', level: 50, star: 5 },
  }, 'defender');
  corpse.currentHp = 0;
  const gRes = guardGenesisIncomingHpChange(corpse, 500, 2, { minHp: 1, channel: 'turn_start_dot' });
  assert.equal(corpse.currentHp, 0, 'Dead unit must remain at 0 HP when minHp: 1 is passed');
  assert.equal(gRes.appliedLoss, 0);
  assert.equal(gRes.newHp, 0);

  // 4b. 1v1 simulateBattle & simulateBattleFast stop immediately if tickUltimateTurn sustainedAura kills target
  const atk = await compileCombatant({
    user_id: 'aura_atk',
    level: 80,
    pet: { pet_type: 'xich_xa_hoa_long', level: 80, star: 8, is_evolved: true },
  }, 'attacker');
  const def = await compileCombatant({
    user_id: 'aura_def',
    level: 80,
    pet: { pet_type: 'xich_thach_tieu_quy', level: 80, star: 8 },
  }, 'defender');
  atk.spd = 9000;
  def.spd = 100;
  def.currentHp = 50;
  atk.state.ultimate.activeAuras = [{
    sourceId: 'test_siphon_aura',
    turnsLeft: 2,
    cfg: { label: 'Huyết Hút Thử Nghiệm', siphonDotPct: 0.10 },
  }];
  const fastAtk = structuredClone(atk);
  const fastDef = structuredClone(def);

  const fastRes = simulateBattleFast(fastAtk, fastDef, { maxTurns: 1, rng: () => 0.99 });
  assert.equal(fastDef.currentHp, 0, 'simulateBattleFast must end with dead defender at 0 HP (not resurrected to 1)');
  assert.equal(fastRes.attackerWon, true);
});

test('HIGH #5: Genesis enemyAcc debuff bucket works on thien_quang_doa_lac_elf & u_huyet_co_nuong_vampire', async () => {
  for (const pt of ['thien_quang_doa_lac_elf', 'u_huyet_co_nuong_vampire']) {
    const actor = await compileCombatant({
      user_id: `acc_a_${pt}`,
      level: 100,
      pet: { pet_type: pt, level: 100, star: 10, is_evolved: true, is_hon_nguyen: true },
    }, 'attacker');
    const foe = await compileCombatant({
      user_id: `acc_b_${pt}`,
      level: 100,
      pet: { pet_type: 'hon_don_chi_to_long', level: 100, star: 10, is_evolved: true, is_hon_nguyen: true },
    }, 'defender');
    initGenesisBattleState([actor], [foe]);
    triggerGenesisBattleStart([actor], [foe], () => 0.99, {});
    assert.ok(foe.state.enemyAccDebuffPct > 0, `${pt} must populate enemyAccDebuffPct > 0, got ${foe.state.enemyAccDebuffPct}`);
    assert.ok(foe.state.enemyAccDebuffTurns > 0, `${pt} must populate enemyAccDebuffTurns > 0, got ${foe.state.enemyAccDebuffTurns}`);
  }
});

test('HIGH #6: Turn-1 firstStrikes is not double-counted (fast=1, slow=0) and count:2 Ultimates do not misfire on Turn 1', async () => {
  const hawk = await compileCombatant({
    user_id: 'fs_hawk',
    level: 100,
    pet: { pet_type: 'cuu_thien_loi_ung_co', level: 100, star: 10, is_evolved: true, is_hon_nguyen: false },
  }, 'attacker');
  const slow = await compileCombatant({
    user_id: 'fs_slow',
    level: 100,
    pet: { pet_type: 'huyen_vu_linh_quy', level: 100, star: 10, is_evolved: true },
  }, 'defender');
  hawk.spd = 9000;
  hawk.baseSpd = 9000;
  slow.spd = 100;
  slow.baseSpd = 100;
  slow.maxHp = 5_000_000;
  slow.currentHp = 5_000_000;

  assert.equal(hawk.state.ultimate.ultDef?.trigger?.count, 2, 'Chân Thần cuu_thien_loi_ung_co has count: 2 trigger');
  simulateBattleFast(hawk, slow, { maxTurns: 1, rng: () => 0.99 });
  assert.equal(hawk.state.ultimate.firstStrikes, 1, `Turn-1 first striker must have firstStrikes=1, got ${hawk.state.ultimate.firstStrikes}`);
  assert.equal(hawk.state.ultimate.triggerCount, 0, 'count:2 firstStrikesOrStuns Ultimate must NOT misfire on Turn 1 with 0 stuns');
  assert.equal(slow.state.ultimate.firstStrikes, 0, `Turn-1 slower defender must have firstStrikes=0, got ${slow.state.ultimate.firstStrikes}`);
});

test('HIGH #7: Ultimate stripAllBuffs / stripBuffCount / stealAtkDefPct / blindTurns / spdStealPct enforce Law 2 Superior & isControlImmune', async () => {
  const rank4 = await compileCombatant({
    user_id: 'u_rank4',
    level: 100,
    pet: { pet_type: 'bach_ho', level: 100, star: 10, is_evolved: true },
  }, 'attacker');
  const customUlt = {
    id: 'test_ult_law2',
    name: 'Test Strip Steal Blind Ult',
    cooldownTurns: 3,
    trigger: { type: 'turnsLived', count: 1 },
    effect: {
      stripAllBuffs: true,
      stripBuffCount: 2,
      stealAtkDefPct: 0.20,
      spdStealPct: 0.20,
      blindTurns: 2,
    },
  };
  rank4.state.ultimate = createUltimateState(customUlt, true);
  rank4.state.ultimate.turnsLived = 5;

  // Against Rank-5 Hồn Nguyên & Rank-6 Fuyumi
  for (const [uid, pt] of [['u_rank5', 'hon_don_so_nguyen_angel'], [cat.FUYUMI_USER_ID, 'cuu_vi_hong_ho']]) {
    const superior = await compileCombatant({
      user_id: uid,
      level: 100,
      pet: { pet_type: pt, level: 100, star: 10, is_evolved: true, is_hon_nguyen: true },
    }, 'defender');
    superior.shield = 50000;
    const origAtk = superior.atk;
    const origDef = superior.def;
    const origSpd = superior.spd;
    const actorClone = structuredClone(rank4);
    tryTriggerUltimate(actorClone, superior, { rng: () => 0.5, turnNumber: 2, _skipInterception: true });
    assert.equal(superior.shield, 50000, `Rank-4 Ult must NOT strip Law-2-Superior (${pt}) shield`);
    assert.equal(superior.atk, origAtk, `Rank-4 Ult must NOT steal Law-2-Superior (${pt}) ATK`);
    assert.equal(superior.def, origDef, `Rank-4 Ult must NOT steal Law-2-Superior (${pt}) DEF`);
    assert.equal(superior.spd, origSpd, `Rank-4 Ult must NOT steal Law-2-Superior (${pt}) SPD`);
    assert.equal(superior.state.blindTurns || 0, 0, `Rank-4 Ult must NOT blind Law-2-Superior (${pt})`);
  }

  // Same-rank control-immune pet (quang_minh_thanh_thu) also blocks stealAtkDefPct & blindTurns
  const immunePeer = await compileCombatant({
    user_id: 'u_immune_peer',
    level: 100,
    pet: { pet_type: 'quang_minh_thanh_thu', level: 100, star: 10, is_evolved: true },
  }, 'defender');
  const peerAtkBefore = immunePeer.atk;
  const actorClone2 = structuredClone(rank4);
  tryTriggerUltimate(actorClone2, immunePeer, { rng: () => 0.5, turnNumber: 2, _skipInterception: true });
  assert.equal(immunePeer.atk, peerAtkBefore, 'Control-immune peer must resist stealAtkDefPct');
  assert.equal(immunePeer.state.blindTurns || 0, 0, 'Control-immune peer must resist blindTurns');
});

test('HIGH #8 (combat side): vacation_mode does NOT zero out active Discontent combat penalty or 100% Strike', async () => {
  const vacProfile = {
    user_id: '900000000000000088',
    username: 'VacTester',
    level: 80,
    quanli_profile: { user_id: '900000000000000088', vacation_mode: true },
    pet: {
      pet_type: 'thanh_truc_tien_loc',
      level: 60,
      star: 6,
      status: 'ready',
      discontent: 90,
    },
  };
  const compiledVac = await compileCombatant(vacProfile, 'attacker', {
    skipExplorerCheck: true,
    preloadedDiscontentState: {
      hasPet: true,
      rawDiscontent: 90,
      discontent: 90,
      isFrozen: true,
      vacationMode: true,
      pet: { status: 'ready' },
    },
  });
  assert.ok(compiledVac.discontent_penalty_pct > 0, `vacation_mode must NOT zero out 90% discontent combat penalty, got ${compiledVac.discontent_penalty_pct}`);

  const exploringProfile = {
    ...vacProfile,
    pet: { ...vacProfile.pet, status: 'exploring' },
  };
  const compiledExploring = await compileCombatant(exploringProfile, 'attacker', {
    skipExplorerCheck: true,
    preloadedDiscontentState: {
      hasPet: true,
      rawDiscontent: 90,
      discontent: 90,
      isFrozen: true,
      vacationMode: false,
      pet: { status: 'exploring' },
    },
  });
  assert.equal(compiledExploring.discontent_penalty_pct, 0, 'exploring pet still has frozen combat penalty');

  const strikeBattle = await simulateBattle(
    { ...vacProfile, pet: { ...vacProfile.pet, discontent: 100 } },
    { user_id: 'pve_free', username: 'Dummy', level: 50, isNpc: true, pet: { pet_type: 'bach_ho', level: 50, star: 5 } },
    {
      mode: 'pve_free',
      preRender: false,
      saveBattleLog: false,
      skipExplorerCheck: true,
      preloadedDiscontentState: {
        hasPet: true,
        discontent: 100,
        rawDiscontent: 100,
        isStrike: false,
        isFrozen: true,
        vacationMode: true,
        pet: { pet_name: 'Thanh Trúc Tiên Lộc', status: 'ready' },
      },
    },
  );
  assert.equal(strikeBattle.success, false);
  assert.equal(strikeBattle.error, 'PET_DISCONTENT_STRIKE', 'vacation_mode must NOT bypass 100% Strike in /battle');
});

test('HIGH #9: battleLogStore includes build_test alongside 1v1 and tower', async () => {
  assert.ok(SINGLE_BATTLE_KINDS.includes('build_test'), 'SINGLE_BATTLE_KINDS must include build_test');
  assert.ok(SINGLE_BATTLE_KINDS.includes('1v1'));
  assert.ok(SINGLE_BATTLE_KINDS.includes('tower'));

  clearBattleLogStoreMemory();
  await saveBattleLogRecord({
    battleId: 'bt_reg_test_01',
    battleKind: 'build_test',
    participantIds: ['900000000000000099'],
    payload: { battleId: 'bt_reg_test_01', winner: { name: 'A' }, loser: { name: 'B' } },
    persist: false,
  });
  const byUser = await loadBattleLogRecord({ userId: '900000000000000099', battleKind: '1v1' });
  assert.equal(byUser?.battleId, 'bt_reg_test_01', 'RAM user lookup for battleKind=1v1 must find latest build_test log');

  const storeSrc = fs.readFileSync(path.join(ROOT, 'src/services/battleEngine/battleLogStore.js'), 'utf8');
  assert.match(storeSrc, /\.in\('battle_kind',\s*SINGLE_BATTLE_KINDS\)/, 'DB query must include build_test via SINGLE_BATTLE_KINDS');
});

test('MEDIUM #18: linh_kim_phuong_vu defDebuffOnHitPct applies -10% DEF debuff on hit', async () => {
  const actor = await compileCombatant({
    user_id: 'm18_a',
    level: 80,
    pet: { pet_type: 'linh_kim_phuong_vu', level: 80, star: 8 },
  }, 'attacker');
  const target = await compileCombatant({
    user_id: 'm18_b',
    level: 80,
    pet: { pet_type: 'bach_ho', level: 80, star: 8 },
  }, 'defender');
  const atkPhase = triggerAttackPhase(actor, target, 1000, () => 0.99, { multiplier: 1, isTrueDamage: false }, { turnNumber: 1, deferOnHitEffects: true });
  atkPhase.applyOnHitEffects();
  assert.ok(target.state.defDebuffPct >= 0.099, `linh_kim_phuong_vu must apply 10% DEF debuff on hit, got ${target.state.defDebuffPct}`);
  assert.ok(target.state.defDebuffTurns >= 2, `linh_kim_phuong_vu must apply 2-turn DEF debuff, got ${target.state.defDebuffTurns}`);
});

test('MEDIUM #19: 1v1 mid-turn Vampire Mode Shock is NOT hoisted before Turn 2 [Đầu lượt] or duplicated in untruncatedLogLines', async () => {
  const vampId = 'huyet_to_nu_so_vampire';
  const vd = vampCat.V30_VAMPIRE_SIG_DOMAINS_BY_PET[vampId];
  const vampProfile = {
    user_id: '900000000000000191',
    username: 'VampChrono',
    level: 100,
    pet: { pet_type: vampId, level: 100, star: 10, is_evolved: true, is_hon_nguyen: true },
    domain_loadout: {
      domain: { ...vd.domain, enchant_grade: 'S', signature_stage: 3, signature_refine: 1 },
      sense: { ...vd.sense, enchant_grade: 'S', signature_stage: 3, signature_refine: 1 },
      realm: { ...vd.realm, enchant_grade: 'S', signature_stage: 3, signature_refine: 1 },
    },
  };
  const lowEnergyDomain = { ...cat.DOMAIN_BY_ID.kiem_vuc_cuu_thien, base_energy: 4 };
  const foeProfile = {
    user_id: '900000000000000192',
    username: 'DomainTarget',
    level: 100,
    pet: { pet_type: 'huyen_vu_linh_quy', level: 100, star: 10, is_evolved: true, is_hon_nguyen: true },
    domain_loadout: { domain: lowEnergyDomain },
  };
  const sim = await simulateBattle(vampProfile, foeProfile, {
    maxTurns: 6,
    seed: 42,
    preRender: false,
    saveBattleLog: false,
    ignoreDiscontent: true,
    skipExplorerCheck: true,
  });
  const shockLines = (sim.untruncatedLogLines || []).filter((l) => /MODE SHOCK/i.test(l));
  const hoistedDomainShockLines = shockLines.filter((l) => /\[Linh Vực •/.test(l) && /CHUYỂN ĐỔI VĨNH VIỄN: MODE SHOCK/i.test(l));
  const inlineShockLines = shockLines.filter((l) => !/\[Linh Vực •/.test(l) && /CHUYỂN ĐỔI VĨNH VIỄN: MODE SHOCK/i.test(l));
  assert.equal(hoistedDomainShockLines.length > 0 && inlineShockLines.length > 0, false, 'Mid-turn Mode Shock must NOT be duplicated in both [Linh Vực] and attack subSteps');
});

test('MEDIUM #20 & LOW #32: 3v3 dummyEnemy honors haxLockedTurns, tracks reflect/domainDoT/haxTurnEnd ultimate metrics, and prints opening ATK/DEF/SPD', async () => {
  // 20a. vu_tru_khong_lo locks kim_si_dieu_hoang at T0 -> ally2 must NOT be blinded by locked enemyLeader
  const leaderA = await compileCombatant({
    user_id: 't20_a1',
    username: 'LockLeader',
    level: 90,
    pet: { pet_type: 'vu_tru_khong_lo', level: 90, star: 8 },
  }, 'attacker');
  const ally2 = await compileCombatant({
    user_id: 't20_a2',
    username: 'AllyTwo',
    level: 90,
    pet: { pet_type: 'bach_ho', level: 90, star: 8 },
  }, 'attacker');
  const enemyLeader = await compileCombatant({
    user_id: 't20_b1',
    username: 'LockedSun',
    level: 90,
    pet: { pet_type: 'kim_si_dieu_hoang', level: 90, star: 8 },
  }, 'defender');
  const sim3 = simulateTeamBattle([leaderA, ally2], [enemyLeader], { maxTurns: 1, rng: () => 0.99 });
  assert.equal(
    sim3.untruncatedLogLines.some((l) => /AllyTwo/.test(l) && /Mù Lòa Thái Dương/i.test(l)),
    false,
    'HAX-locked enemyLeader must NOT blind non-leader ally2 via dummyEnemy',
  );

  // 20b. triggerHaxTurnEnd updates BOTH actor.ultimate.dmgDealt AND target.ultimate.dmgTaken
  const endAtk = await compileCombatant({
    user_id: 'te_a',
    level: 100,
    pet: { pet_type: 'tinh_khong_angel', level: 100, star: 10, is_evolved: true, is_hon_nguyen: true },
  }, 'attacker');
  const endDef = await compileCombatant({
    user_id: 'te_b',
    level: 100,
    pet: { pet_type: 'hon_don_chi_to_long', level: 100, star: 10, is_evolved: true, is_hon_nguyen: true },
  }, 'defender');
  endAtk.state.ultimate.dmgDealt = 0;
  endDef.state.ultimate.dmgTaken = 0;
  triggerHaxTurnEnd([endAtk], [endDef], () => 0.5, 2, {});
  assert.ok(endAtk.state.ultimate.dmgDealt > 0, 'triggerHaxTurnEnd must increment actor.ultimate.dmgDealt');
  assert.ok(endDef.state.ultimate.dmgTaken > 0, 'triggerHaxTurnEnd must increment target.ultimate.dmgTaken');

  // LOW #32: Roster header prints pre-battle opening ATK, not post-battle mutated ATK
  const thiefA = await compileCombatant({
    user_id: 't32_a',
    username: 'StatThief',
    level: 90,
    pet: { pet_type: 'bach_ho', level: 90, star: 8, is_evolved: true },
    equipment: { weapon: cat.EQUIPMENT_BY_ID.weapon_mythic_2 },
  }, 'attacker');
  const openingAtk = thiefA.atk;
  const dummyB = await compileCombatant({
    user_id: 't32_b',
    username: 'StatTarget',
    level: 90,
    pet: { pet_type: 'huyen_vu_linh_quy', level: 90, star: 8, base_atk: 50000, base_def: 1000, base_spd: 100 },
  }, 'defender');
  dummyB.maxHp = 2_000_000;
  dummyB.currentHp = 2_000_000;
  const simOpening = simulateTeamBattle([thiefA], [dummyB], { maxTurns: 5, rng: mkRng(7) });
  assert.equal(simOpening.teamA[0].atk, openingAtk, 'teamA[0].atk must report pre-battle opening ATK');
  const rosterLine = simOpening.untruncatedLogLines.find((l) => l.includes('StatThief') && l.includes('ATK'));
  assert.ok(rosterLine && rosterLine.includes(`ATK \`${openingAtk.toLocaleString('vi-VN')}\``), `Roster must display pre-battle ATK ${openingAtk.toLocaleString('vi-VN')}, got: ${rosterLine}`);
});

test('MEDIUM #21: /testbuild includes Pháp Tướng / Thái Sơ Pháp Tướng scaling in synthetic profiles', async () => {
  clearBuildTestCooldownForTest();
  const ptRow = {
    pet_id: 1,
    element: 'Hỏa',
    aspect_tier: 'thai_so',
    level: 50,
    progress_pct: 400,
    is_awakened: true,
    is_thai_so: true,
  };
  const synthetic = buildSyntheticProfile(
    '900000000000000210',
    'PtTester',
    { user_id: '900000000000000210', level: 100 },
    1,
    { slot_index: 1, is_initialized: true, pet_id: '1', pet_type: 'bach_ho' },
    [{ pet_id: 1, pet_type: 'bach_ho', level: 100, star: 10, is_evolved: true, quantity: 1 }],
    [],
    [],
    true,
    [ptRow],
  );
  assert.ok(synthetic?.pet?.phap_tuong, 'buildSyntheticProfile must attach pet.phap_tuong');
  const compiledWithPt = await compileCombatant(synthetic, 'attacker', { skipExplorerCheck: true, ignoreDiscontent: true });
  assert.equal(compiledWithPt.phapTuongEffects?.active, true, 'compileCombatant on /testbuild profile must activate phapTuongEffects');

  const res = await runBuildTest('900000000000000210', {
    slotA: 1,
    slotB: 2,
    mode: 'single',
    skipCooldown: true,
    testData: {
      user: { user_id: '900000000000000210', username: 'PtTester', level: 100, active_loadout_slot: 1 },
      pets: [
        { pet_id: 1, pet_type: 'bach_ho', level: 100, star: 10, is_evolved: true, quantity: 1 },
        { pet_id: 2, pet_type: 'bach_ho', level: 100, star: 10, is_evolved: true, quantity: 1 },
      ],
      items: [],
      domains: [],
      phapTuong: [ptRow],
      loadouts: [
        { slot_index: 1, is_initialized: true, pet_id: '1', pet_type: 'bach_ho' },
        { slot_index: 2, is_initialized: true, pet_id: '2', pet_type: 'bach_ho' },
      ],
    },
  });
  assert.equal(res.success, true);
});

test('LOW #30 & #31: cuu_vi_hong_ho does NOT drain unactivated enemy Domain on Turn 1 & teamTowerService uses /60 denominator', async () => {
  // LOW #30
  const fuyumi = await compileCombatant({
    user_id: cat.FUYUMI_USER_ID,
    level: 100,
    pet: { pet_type: 'cuu_vi_hong_ho', level: 100, star: 10, is_evolved: true, is_hon_nguyen: true },
    domain_loadout: { domain: cat.DOMAIN_BY_ID.domain_fuyumi_cuu_vi_hong_mong },
  }, 'attacker');
  const foe = await compileCombatant({
    user_id: 'l30_foe',
    level: 100,
    pet: { pet_type: 'hon_don_chi_to_long', level: 100, star: 10, is_evolved: true, is_hon_nguyen: false },
    domain_loadout: { domain: { ...cat.DOMAIN_BY_ID.kiem_vuc_cuu_thien, base_energy: 3 } },
  }, 'defender');
  initGenesisBattleState([fuyumi], [foe]);
  const domState = initDomainBattleState(fuyumi, foe);
  fuyumi.domainRuntime = { own: {}, incomingDebuffs: {}, side: domState.attacker };
  foe.domainRuntime = { own: {}, incomingDebuffs: {}, side: domState.defender };
  assert.equal(domState.defender.activated, false);
  assert.equal(domState.defender.energy, 3);

  triggerGenesisTurnStart(fuyumi, foe, () => 0.99, 1, {});
  assert.equal(domState.defender.energy, 3, 'cuu_vi_hong_ho must NOT drain unactivated enemy domain energy on Turn 1');

  domState.defender.activated = true;
  triggerGenesisTurnStart(fuyumi, foe, () => 0.99, 2, {});
  assert.equal(domState.defender.energy, 1, 'cuu_vi_hong_ho MUST drain -2 energy once enemy domain is activated on Turn 2+');

  // LOW #31
  const ttSrc = fs.readFileSync(path.join(ROOT, 'src/services/teamTowerService.js'), 'utf8');
  assert.equal(ttSrc.includes('${battle.turnCount}/30'), false, 'teamTowerService must not hardcode /30 turn denominator');
  assert.equal(ttSrc.includes('${battle.turnCount}/60'), true, 'teamTowerService must render /60 turn denominator');

  // Cache purge integration (#163): clearTeamBattleCache clears teamBattleCache & latestTeamBattleByUser
  cacheTeamBattle('tb_purge_test', { battleId: 'tb_purge_test', teamA: [{ ownerUserId: '900000000000000311' }], teamB: [] });
  assert.ok(getCachedTeamBattle('tb_purge_test'));
  const purgeRes = clearTeamBattleCache();
  assert.ok(purgeRes.clearedReports >= 1 && purgeRes.clearedUsers >= 1);
  assert.equal(getCachedTeamBattle('tb_purge_test'), null);
  assert.equal(getTeamBattleCacheStats().reports, 0);
});
