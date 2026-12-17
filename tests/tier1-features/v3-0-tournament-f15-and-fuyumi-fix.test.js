/**
 * tests/tier1-features/v3-0-tournament-f15-and-fuyumi-fix.test.js
 * Ver 3.0 — Huong B (3 Tournament Fixes) Regression Suite:
 *  1. Fix 1: Tournament-only <= 8% turn-heal cap, anti-double-heal/anti-shield-stall loadouts across all 30 floors,
 *     post-Turn-15 heal/shield fatigue (0.15 floor), 2p/3p bossHpFactor=1.12, Boss maxTurns=45 + Turn 36 Sudden Death,
 *     with ZERO regression to non-Tournament PvP/Tower combat.
 *  2. Fix 2: Starter cuu_vi_hong_ho (suppress_fuyumi_supreme: true) Phong An HAX, Suppressed Chan Than evolution
 *     (Hong Mong De Nu - Phong An, tierRank 4, balanced Ultimate, ZERO Law 2 / 3-hit immortal / CC immune pre-F25),
 *     realistic Solo F25 reach rate (> 0%, 15-75%), and real Rank 6 Fuyumi 100% untouched.
 *  3. Fix 3: Smooth Solo 1p F15 -> F16 -> F19 ramp (no 1-floor cliff crash).
 *  4. Zero raw Windows Unicode pictographs in all edited/created files.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  PET_BY_TYPE,
  EQUIPMENT_BY_ID,
} from '../../src/data/catalog.js';
import {
  TOURNAMENT_MAX_STAGE,
  TOURNAMENT_SUPPRESSED_HONG_HO_ULTIMATE,
  createSeededTournamentRng,
  buildTournamentEnemyWaveSpecs,
  drawTournamentStarterChoices,
  drawTournamentCoDuyenDeck,
  applyTournamentCardChoice,
} from '../../src/data/v22TournamentCatalog.js';
import {
  compileTournamentVirtualParticipant,
  compileTournamentEnemyWave,
  resolveTournamentStageBattleOptions,
} from '../../src/services/tournamentService.js';
import { compileCombatant, createInitialCombatState } from '../../src/services/battleEngine/statsCompiler.js';
import {
  V13_PET_HAX,
  V13_EQUIP_HAX,
  ALL_EVOLVED_EQUIP_HAX,
  TOURNAMENT_SUPPRESSED_HONG_HO_HAX,
  getCombatantV13HaxList,
} from '../../src/services/battleEngine/v13HaxRegistry.js';
import {
  triggerBattleStart,
  triggerTurnStart,
  triggerAttackPhase,
  triggerDamageReceived,
  isControlImmune,
  applyHeal,
} from '../../src/services/battleEngine/haxEngine.js';
import { isLaw2Superior, getTierRank } from '../../src/services/battleEngine/genesisEngine.js';
import { isSuddenDeathBossUnit } from '../../src/services/battleEngine/suddenDeathEngine.js';
import {
  simulateBattle,
  simulateBattleFast,
  cacheBattleReport,
  renderBattleLogHtml,
  renderPreBattleLoadoutHtml,
  buildPreBattleSnapshotResult,
} from '../../src/services/battleEngine/battleService.js';
import {
  simulateTeamBattle,
  cacheTeamBattle,
  renderTeamBattleLogHtml,
} from '../../src/services/battleEngine/teamBattleService.js';
import { renderTournamentDeckCard } from '../../src/canvas/tournamentDeckRenderer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');
const UNICODE_EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/u;

function scoreCardSmartForSim(card, state) {
  const eff = card?.effect || {};
  const pet = state?.pet || {};
  if (eff.kind === 'loosen_hong_ho_seal') return 115;
  if (eff.kind === 'equip_domain_triad' && state?.domain_loadout?.domain && state?.domain_loadout?.sense && state?.domain_loadout?.realm) {
    return 35;
  }
  if (eff.kind === 'equip_signature') {
    const cat = EQUIPMENT_BY_ID[eff.item_id];
    const isOwn = Boolean(cat?.owner_pet_id && cat.owner_pet_id === pet.pet_type);
    const cur = state?.equipment?.[eff.slot];
    if (!isOwn && cur?.is_evolved) return 30;
    return isOwn ? 105 : 76;
  }
  if (eff.kind === 'awaken_signature') {
    const cur = state?.equipment?.[eff.slot];
    const cat = cur?.item_id ? EQUIPMENT_BY_ID[cur.item_id] : null;
    const isOwn = Boolean(cat?.owner_pet_id && cat.owner_pet_id === pet.pet_type);
    return isOwn ? 102 : 25;
  }
  switch (eff.kind) {
    case 'ascend_hon_nguyen_pet':
      return eff.target_pet_type === 'cuu_vi_hong_ho' ? 200 : 120;
    case 'ascend_chan_than_pet':
      return 92;
    case 'mythic_seal_stack':
      return 82;
    case 'set_enchant_s':
      return 80;
    case 'equip_domain_triad':
      return 78;
    case 'ascend_full_chan_than_set':
      return 72;
    case 'ascend_chan_than_weapon':
      return 70;
    case 'ascend_chan_than_gem':
      return 68;
    case 'ascend_chan_than_soul':
      return 67;
    case 'equip_domain':
      return state?.domain_loadout?.domain ? 40 : 66;
    case 'equip_realm':
      return state?.domain_loadout?.realm ? 38 : 64;
    case 'equip_sense':
      return state?.domain_loadout?.sense ? 36 : 62;
    case 'awaken_pet':
      return 60;
    case 'blessing_stats':
      return 58;
    case 'upgrade_enchant_step':
      return 56;
    case 'equip_item':
      return 52;
    default:
      return 20;
  }
}

function getEquipTurnHealPct(piece) {
  if (!piece?.item_id) return 0;
  const legacy = { gem_epic_5: 0.09, gem_rare_2: 0.05, gem_common_1: 0.03, gem_common_4: 0.02, soul_mythic_5: 0.10 };
  const v13 = (piece.is_evolved && ALL_EVOLVED_EQUIP_HAX[piece.item_id])
    ? ALL_EVOLVED_EQUIP_HAX[piece.item_id]
    : (V13_EQUIP_HAX[piece.item_id] || {});
  return Number(v13.turnHealPct || 0) + Number(legacy[piece.item_id] || 0);
}

test('1. Fix 1: Tournament-only <= 8% heal cap, anti-double-heal across all 30 stages, Turn 15+ fatigue (0.15 floor) & zero PvP/Tower regression', async () => {
  const legacyPetHeal = { thanh_truc_tien_loc: 0.08, thanh_long_au_xa: 0.10, bach_ngoc_thien_nga: 0.06 };

  // 1a. Verify all 30 stages (1p, 2p, 3p) tag isTournamentEnemy & prevent pet-healer + high-heal accessory stacking
  for (let s = 1; s <= TOURNAMENT_MAX_STAGE; s += 1) {
    const isBoss = s % 5 === 0;
    for (const ps of [1, 2, 3]) {
      const waveSpec = buildTournamentEnemyWaveSpecs(s, ps);
      for (const spec of waveSpec.units) {
        const petH = V13_PET_HAX[spec.pet.pet_type] || {};
        const petTurnHeal = Number(petH.turnHealPct || 0) + Number(legacyPetHeal[spec.pet.pet_type] || 0);
        const petIsHealer = petTurnHeal >= 0.06 || Number(petH.spdToHealBonusPct || 0) > 0;
        if (petIsHealer) {
          assert.notEqual(spec.soul?.item_id, 'soul_unique_9', `Stage ${s} (${ps}p) healer ${spec.pet.pet_type} must not stack soul_unique_9`);
          assert.ok(
            getEquipTurnHealPct(spec.gem) < 0.08,
            `Stage ${s} (${ps}p) healer ${spec.pet.pet_type} must not stack >=8% heal gem ${spec.gem?.item_id}`,
          );
          assert.ok(
            getEquipTurnHealPct(spec.soul) < 0.08,
            `Stage ${s} (${ps}p) healer ${spec.pet.pet_type} must not stack >=8% heal soul ${spec.soul?.item_id}`,
          );
        }
      }
    }

    const compiledWave = await compileTournamentEnemyWave(s, 1);
    const enemy = compiledWave.units[0];
    assert.equal(enemy.isTournamentEnemy, true, `Stage ${s} enemy must carry isTournamentEnemy=true`);
    assert.equal(enemy.tournamentBoss, isBoss, `Stage ${s} enemy tournamentBoss mismatch`);

    // Even if forced to 50% HP at Turn 1, turn-start heal MUST NEVER exceed 8% MaxHP!
    const probe = {
      ...enemy,
      maxHp: 100_000,
      initialMaxHp: 100_000,
      currentHp: 50_000,
      shield: 0,
      state: createInitialCombatState(enemy.ultimateDef, Boolean(enemy.isEvolved && enemy.ultimateDef)),
    };
    const dummyOpp = {
      id: 'dummy_opp',
      name: 'Dummy',
      petType: 'bach_kim_ho_tu',
      petName: 'Dummy',
      element: 'Kim',
      atk: 1000,
      def: 1000,
      spd: 1000,
      maxHp: 100_000,
      currentHp: 100_000,
      shield: 0,
      equipment: { weapon: null, gem: null, soul: null },
      domainRuntime: { own: null, incomingDebuffs: {} },
      state: createInitialCombatState(),
    };
    triggerTurnStart(probe, dummyOpp, () => 0.99, 1, { fastMode: true });
    const gained = probe.currentHp - 50_000;
    assert.ok(gained <= 8_000, `Stage ${s} enemy healed ${gained}/100000 (> 8% cap!)`);
  }

  // 1b. Direct comparison: Tournament Enemy vs Normal PvP unit with identical triple-heal build (thanh_long_van_moc + gem_unique_5 + soul_unique_9)
  const makeTripleHealer = (extra = {}) => ({
    id: 'healer_unit',
    name: 'Healer',
    petType: 'thanh_long_van_moc',
    petName: 'Thanh Long Van Moc',
    element: 'Mộc',
    atk: 5000,
    def: 5000,
    spd: 5000,
    maxHp: 100_000,
    initialMaxHp: 100_000,
    currentHp: 10_000,
    shield: 0,
    equipment: {
      weapon: null,
      gem: EQUIPMENT_BY_ID.gem_unique_5,
      soul: EQUIPMENT_BY_ID.soul_unique_9,
    },
    domainRuntime: { own: null, incomingDebuffs: {} },
    state: createInitialCombatState(),
    ...extra,
  });
  const opp = {
    id: 'opp_1',
    name: 'Opp',
    petType: 'bach_kim_ho_tu',
    petName: 'Opp',
    element: 'Kim',
    atk: 1000,
    def: 1000,
    spd: 1000,
    maxHp: 100_000,
    currentHp: 100_000,
    shield: 0,
    equipment: { weapon: null, gem: null, soul: null },
    domainRuntime: { own: null, incomingDebuffs: {} },
    state: createInitialCombatState(),
  };

  // Turn 1: Tournament enemy capped at 8% (8,000 HP), PvP unit unaffected at 22% (22,000 HP)
  const tournT1 = makeTripleHealer({ isTournamentEnemy: true });
  const pvpT1 = makeTripleHealer({ isTournamentEnemy: false, tournamentBoss: false });
  triggerTurnStart(tournT1, opp, () => 0.99, 1, { fastMode: true });
  triggerTurnStart(pvpT1, opp, () => 0.99, 1, { fastMode: true });
  assert.equal(tournT1.currentHp - 10_000, 8_000, 'Tournament enemy turn-heal must cap strictly at 8% MaxHP');
  assert.equal(pvpT1.currentHp - 10_000, 22_000, 'Non-Tournament PvP unit must preserve standard 22% turn-heal cap');

  // Turn 22+: Tournament enemy healFatigueMult decays down to 0.15 floor (8,000 * 0.15 = 1,200), PvP stays at 0.50 floor (22,000 * 0.50 = 11,000)
  const tournT25 = makeTripleHealer({ isTournamentEnemy: true });
  tournT25.state.turnCount = 24;
  const pvpT25 = makeTripleHealer({ isTournamentEnemy: false, tournamentBoss: false });
  pvpT25.state.turnCount = 24;
  triggerTurnStart(tournT25, opp, () => 0.99, 25, { fastMode: true });
  triggerTurnStart(pvpT25, opp, () => 0.99, 25, { fastMode: true });
  assert.equal(tournT25.currentHp - 10_000, 1_200, 'Tournament enemy Turn 25 heal must decay to 0.15 floor (1.2% MaxHP)');
  assert.equal(pvpT25.currentHp - 10_000, 11_000, 'Non-Tournament PvP Turn 25 heal must stay at standard 0.50 floor');

  // Direct applyHeal post-Turn-15 check
  const directTourn = makeTripleHealer({ tournamentBoss: true });
  directTourn.state.turnCount = 25;
  const directPvp = makeTripleHealer({ tournamentBoss: false, isTournamentEnemy: false });
  directPvp.state.turnCount = 25;
  assert.equal(applyHeal(directTourn, 10_000), 1_500, 'Tournament boss applyHeal at Turn 25 must apply 0.15 fatigue floor');
  assert.equal(applyHeal(directPvp, 10_000), 5_000, 'Non-Tournament applyHeal at Turn 25 must keep 0.50 fatigue floor');
});

test('2. Fix 1B & 1C: 2p/3p bossHpFactor=1.12, Boss maxTurns=45 + Turn 36 Sudden Death parity across 1v1, 1v1 fast & 3v3', async () => {
  // 2a. Verify battle options per stage
  for (const bossStage of [5, 10, 15, 20, 25, 30]) {
    const opt = resolveTournamentStageBattleOptions(bossStage);
    assert.equal(opt.maxTurns, 45);
    assert.equal(opt.suddenDeathStartTurn, 36);
    assert.equal(opt.symmetricSuddenDeath, true);
  }
  for (const normStage of [1, 14, 16, 21, 24]) {
    const opt = resolveTournamentStageBattleOptions(normStage);
    assert.equal(opt.maxTurns, 30);
    assert.equal(opt.suddenDeathStartTurn, undefined);
    assert.equal(opt.symmetricSuddenDeath, false);
  }

  // 2b. Verify 2p/3p Boss HP scaling uses fair bossHpFactor=1.12 (at Stage 20 where soloEarlyMult=1.0: 2p ~2.07x, 3p ~2.97x)
  const b20_1p = await compileTournamentEnemyWave(20, 1);
  const b20_2p = await compileTournamentEnemyWave(20, 2);
  const b20_3p = await compileTournamentEnemyWave(20, 3);
  const ratio2p = b20_2p.units[0].maxHp / b20_1p.units[0].maxHp;
  const ratio3p = b20_3p.units[0].maxHp / b20_1p.units[0].maxHp;
  assert.ok(ratio2p >= 2.00 && ratio2p <= 2.15, `2p Boss HP ratio at F20 should be ~2.07x (1.85 * 1.12), got ${ratio2p.toFixed(2)}x`);
  assert.ok(ratio3p >= 2.90 && ratio3p <= 3.05, `3p Boss HP ratio at F20 should be ~2.97x (2.65 * 1.12), got ${ratio3p.toFixed(2)}x`);

  // 2c. Full-HP superior player vs ultra-tank Tournament Boss wins via maxTurns=45 + Turn 36 Sudden Death across 1v1, 1v1 fast & 3v3
  const mkPair = () => {
    const player = {
      id: 'tourn_900000000000000301',
      ownerUserId: '900000000000000301',
      name: 'SuperiorPlayer',
      petType: 'bach_kim_ho_tu',
      petName: 'Bach Kim Ho Tu',
      element: 'Kim',
      level: 100,
      star: 10,
      atk: 25_000,
      def: 80_000,
      spd: 20_000,
      baseAtk: 25_000,
      baseDef: 80_000,
      baseSpd: 20_000,
      critRate: 0.25,
      maxHp: 500_000,
      initialMaxHp: 500_000,
      currentHp: 500_000,
      shield: 0,
      equipment: { weapon: null, gem: null, soul: null },
      domainLoadout: { domain: null, sense: null, realm: null },
      domainRuntime: { own: null, incomingDebuffs: {} },
      setBonus: { active: false, statBonusPct: 0, defPiercePct: 0, bonusStartingLinhMach: 0 },
      state: createInitialCombatState(),
    };
    const stallBoss = {
      id: 'tourn_boss_15',
      ownerUserId: 'tourn_boss_15',
      name: 'StallBoss15',
      petType: 'hoa_thach_nham_nham',
      petName: '[BOSS] Stall Tank',
      element: 'Thổ',
      level: 100,
      star: 10,
      isBoss: false,
      isTournamentEnemy: true,
      tournamentBoss: true,
      atk: 1_500,
      def: 120_000,
      spd: 5_000,
      baseAtk: 1_500,
      baseDef: 120_000,
      baseSpd: 5_000,
      critRate: 0.05,
      maxHp: 500_000,
      initialMaxHp: 500_000,
      currentHp: 500_000,
      shield: 0,
      equipment: { weapon: null, gem: null, soul: null },
      domainLoadout: { domain: null, sense: null, realm: null },
      domainRuntime: { own: null, incomingDebuffs: {} },
      setBonus: { active: false, statBonusPct: 0, defPiercePct: 0, bonusStartingLinhMach: 0 },
      state: createInitialCombatState(),
    };
    return [player, stallBoss];
  };

  // Under old 30-turn cap without Turn 36 Sudden Death, full-HP superior player lost to timeout
  const [pOld, bOld] = mkPair();
  const resOld30 = simulateBattleFast(pOld, bOld, {
    mode: 'tower',
    rng: () => 0.5,
    maxTurns: 30,
    defenderWinsOnTimeout: true,
  });
  assert.equal(resOld30.attackerWon, false, 'Baseline sanity: old 30-turn cap timed out against StallBoss15');

  const bossOpts = resolveTournamentStageBattleOptions(15);
  const [p1, b1] = mkPair();
  const resFull = await simulateBattle(p1, b1, {
    mode: 'tower',
    rng: () => 0.5,
    ...bossOpts,
    defenderWinsOnTimeout: true,
    saveBattleLog: false,
    preRender: false,
  });
  const [p2, b2] = mkPair();
  const resFast = simulateBattleFast(p2, b2, {
    mode: 'tower',
    rng: () => 0.5,
    ...bossOpts,
    defenderWinsOnTimeout: true,
  });
  const [p3, b3] = mkPair();
  const resTeam = simulateTeamBattle([p3], [b3], {
    mode: '2vBoss',
    rng: () => 0.5,
    ...bossOpts,
    defenderWinsOnTimeout: true,
    saveBattleLog: false,
  });

  assert.equal(resFull.winnerRole, 'attacker', '1v1 full Tournament Boss battle must award superior player before Turn 45');
  assert.equal(resFast.attackerWon, true, '1v1 fast Tournament Boss battle must award superior player before Turn 45');
  assert.equal(resTeam.winnerSide, 'A', '3v3 Tournament Boss battle must award superior player before Turn 45');
  assert.ok(resFull.turnCount >= 31 && resFull.turnCount <= 45, `Expected post-30-turn resolution T31..45, got T${resFull.turnCount}`);
  assert.equal(resFast.turnCount, resFull.turnCount, '1v1 fast & full Boss turn count must match');

  // Verify non-Tournament Sudden Death boss classification is 100% untouched
  assert.equal(isSuddenDeathBossUnit({ isBoss: true }, 'B', { mode: 'pvp' }), true);
  assert.equal(isSuddenDeathBossUnit({ isBoss: false }, 'B', { mode: 'tower' }), true);
  assert.equal(isSuddenDeathBossUnit({ isBoss: false }, 'A', { mode: 'tower' }), false);
});

test('3. Fix 2: Starter cuu_vi_hong_ho Phong An HAX, Suppressed Chan Than in F11-F24 (tierRank 4, 0 Law 2/immortal), F25 unlock & real Fuyumi Rank 6 untouched', async () => {
  // 3a. F1 starter cuu_vi_hong_ho receives balanced TOURNAMENT_SUPPRESSED_HONG_HO_HAX while staying tierRank 4, 0 immortalHits, 0 CC immune
  const hhStarter = drawTournamentStarterChoices(() => 0.005)[0];
  assert.equal(hhStarter.pet_type, 'cuu_vi_hong_ho');
  assert.equal(hhStarter.suppress_fuyumi_supreme, true);
  const stateF1 = applyTournamentCardChoice({ username: 'HongHoStarter' }, hhStarter);
  const compiledF1 = await compileTournamentVirtualParticipant('900000000000000302', stateF1);
  assert.equal(compiledF1.suppressFuyumiSupreme, true);
  assert.equal(compiledF1.tierRank, 4);
  assert.equal(compiledF1.ultimateDef, null);
  assert.equal(isControlImmune(compiledF1, 'cc'), false, 'Suppressed Hong Ho must NOT have Fuyumi CC immunity');

  const f1V13 = getCombatantV13HaxList(compiledF1);
  const petHax = f1V13.find((e) => e._slot === 'pet' && e.id === 'cuu_vi_hong_ho');
  assert.ok(petHax, 'Suppressed Tournament cuu_vi_hong_ho must receive Phong An HAX');
  assert.equal(petHax.defPiercePct, TOURNAMENT_SUPPRESSED_HONG_HO_HAX.defPiercePct);
  assert.equal(petHax.shieldPiercePct, TOURNAMENT_SUPPRESSED_HONG_HO_HAX.shieldPiercePct);
  assert.equal(petHax.lifestealPct, TOURNAMENT_SUPPRESSED_HONG_HO_HAX.lifestealPct);
  assert.equal(petHax.dmgRedPct, TOURNAMENT_SUPPRESSED_HONG_HO_HAX.dmgRedPct);
  assert.equal(petHax.burnOnHitPct, TOURNAMENT_SUPPRESSED_HONG_HO_HAX.burnOnHitPct);

  const dummyFoe = (await compileTournamentEnemyWave(10, 1)).units[0];
  triggerBattleStart(compiledF1, dummyFoe, () => 0.5);
  assert.equal(compiledF1.state.immortalHits, 0, 'Suppressed Hong Ho must NEVER receive 3-hit immortality');
  assert.equal(isLaw2Superior(compiledF1, dummyFoe), false, 'Suppressed Hong Ho must NEVER trigger Law 2');

  const atkRes = triggerAttackPhase(compiledF1, dummyFoe, 10_000, () => 0.99);
  assert.ok(atkRes.defPiercePct >= 0.22, `Phong An HAX must apply >=22% DEF pierce (got ${atkRes.defPiercePct})`);
  assert.ok(atkRes.shieldPiercePct >= 0.16, `Phong An HAX must apply >=16% Shield pierce (got ${atkRes.shieldPiercePct})`);
  assert.ok(atkRes.lifestealPct >= 0.12, `Phong An HAX must apply >=12% lifesteal (got ${atkRes.lifestealPct})`);
  assert.ok(dummyFoe.state.burnPct >= 0.04, `Phong An HAX must apply >=4% burn on hit (got ${dummyFoe.state.burnPct})`);
  const dmgRecv = triggerDamageReceived(compiledF1, 10_000, dummyFoe, () => 0.99);
  assert.ok(dmgRecv.finalDamage <= 9_000, `Phong An HAX must apply >=10% dmgRed (took ${dmgRecv.finalDamage}/10000)`);

  // 3b. Stages 11-24 allow Suppressed Chan Than evolution (Hong Mong De Nu - Phong An) while strictly blocking HN / Fuyumi Sigs pre-F25
  const rng = createSeededTournamentRng('hh_evo_test_seed');
  let evoCard = null;
  for (let i = 0; i < 40 && !evoCard; i += 1) {
    const deck = drawTournamentCoDuyenDeck(12, stateF1, rng);
    for (const c of deck) {
      assert.notEqual(c.effect?.kind, 'ascend_hon_nguyen_pet', 'Suppressed Hong Ho must NEVER draw HN before F25');
      if (c.effect?.kind === 'equip_signature') {
        assert.notEqual(EQUIPMENT_BY_ID[c.effect.item_id]?.owner_pet_id, 'cuu_vi_hong_ho', 'Fuyumi signatures must stay locked pre-F25');
      }
      if (c.effect?.kind === 'ascend_chan_than_pet' && c.effect?.suppressed_hong_ho_evo === true) {
        evoCard = c;
      }
    }
  }
  assert.ok(evoCard, 'Starter cuu_vi_hong_ho must be able to draw Suppressed Chan Than card in Stages 11-24');

  const stateEvo = applyTournamentCardChoice(stateF1, evoCard);
  assert.equal(stateEvo.pet.pet_type, 'cuu_vi_hong_ho');
  assert.equal(stateEvo.pet.is_evolved, true);
  assert.equal(stateEvo.pet.is_hon_nguyen, false);
  assert.equal(stateEvo.pet.suppress_fuyumi_supreme, true);
  assert.equal(stateEvo.pet.pet_name, 'Hồng Mông Đế Nữ • Phong Ấn');

  const compiledEvo = await compileTournamentVirtualParticipant('900000000000000302', stateEvo);
  assert.equal(compiledEvo.tierRank, 4, 'Suppressed Chan Than Hong Ho must remain tierRank 4');
  assert.equal(compiledEvo.suppressFuyumiSupreme, true);
  assert.equal(compiledEvo.isHonNguyen, false);
  assert.equal(compiledEvo.ultimateDef?.id, TOURNAMENT_SUPPRESSED_HONG_HO_ULTIMATE.id);
  assert.equal(compiledEvo.ultimateDef?.effect?.atkDmgPct, 1.65);
  assert.equal(compiledEvo.ultimateDef?.effect?.defPierce, 0.35);
  assert.equal(compiledEvo.ultimateDef?.effect?.lifestealUltPct, 0.20);
  assert.equal(compiledEvo.ultimateDef?.cooldownTurns, 4);
  assert.ok(compiledEvo.powerScore > compiledF1.powerScore * 1.45, 'Suppressed Chan Than must gain standard Lv80/8* + 1.35x stat progression');
  assert.equal(isLaw2Superior(compiledEvo, dummyFoe), false, 'Suppressed Chan Than must NOT activate Law 2');
  assert.equal(isControlImmune(compiledEvo, 'cc'), false, 'Suppressed Chan Than must NOT activate CC immunity');

  // Verify balanced Tournament Ultimate fires in live combat without Cuu Vi Ho The
  const tankDummy = {
    ...dummyFoe,
    maxHp: 2_500_000,
    initialMaxHp: 2_500_000,
    currentHp: 2_500_000,
    atk: 12_000,
    def: 10_000,
    shield: 0,
    state: undefined,
  };
  const simEvo = await simulateBattle(compiledEvo, tankDummy, { rng: () => 0.5, maxTurns: 12, saveBattleLog: false, preRender: false });
  const simLogLower = JSON.stringify(simEvo.turns || []).toLowerCase();
  assert.equal(simLogLower.includes('cửu vĩ hộ thể'), false, 'Suppressed Chan Than must NEVER trigger Cuu Vi Ho The');
  assert.equal(simLogLower.includes('hồng hồ phong ấn trảm'), true, 'Suppressed Chan Than must trigger Hong Ho Phong An Tram Ultimate');

  // Verify Canvas deck rendering works for Suppressed Chan Than & Giai An cards
  let sealCard = null;
  for (let i = 0; i < 40 && !sealCard; i += 1) {
    const d18 = drawTournamentCoDuyenDeck(18, stateEvo, rng);
    sealCard = d18.find((c) => c.effect?.kind === 'loosen_hong_ho_seal') || null;
  }
  assert.ok(sealCard, 'Evolved suppressed Hong Ho must be able to draw Giai An card in Stages 16-24');
  const deckBuf = await renderTournamentDeckCard({
    deck_kind: 'co_duyen',
    stage: 17,
    next_stage: 18,
    username: 'HongHoCanvas',
    choices: [evoCard, sealCard, drawTournamentCoDuyenDeck(18, stateEvo, rng)[2]],
  });
  assert.ok(Buffer.isBuffer(deckBuf) && deckBuf.length > 5000);

  // Non-hong-ho starter MUST NEVER draw suppressed Hong Ho evo or Giai An pre-F25
  const otherStarter = drawTournamentStarterChoices(createSeededTournamentRng('other_pet_seed'))[0];
  assert.notEqual(otherStarter.pet_type, 'cuu_vi_hong_ho');
  const otherState = applyTournamentCardChoice({}, otherStarter);
  for (let st = 11; st <= 24; st += 1) {
    for (let k = 0; k < 10; k += 1) {
      const deck = drawTournamentCoDuyenDeck(st, otherState, rng);
      for (const c of deck) {
        assert.notEqual(c.effect?.suppressed_hong_ho_evo, true);
        assert.notEqual(c.effect?.kind, 'loosen_hong_ho_seal');
      }
    }
  }

  // Stage 25 unlocks full Rank 6 Supreme Hong - Nguyen So Thanh Nu
  const f25Deck = drawTournamentCoDuyenDeck(25, stateEvo, rng);
  const f25Card = f25Deck.find((c) => c.effect?.kind === 'ascend_hon_nguyen_pet' && c.effect?.target_pet_type === 'cuu_vi_hong_ho');
  assert.ok(f25Card && f25Card.effect?.allow_fuyumi_hon_nguyen === true);
  const stateF25 = applyTournamentCardChoice(stateEvo, f25Card);
  const compiledF25 = await compileTournamentVirtualParticipant('900000000000000302', stateF25);
  assert.equal(compiledF25.tierRank, 6);
  assert.equal(compiledF25.suppressFuyumiSupreme, false);
  assert.equal(isLaw2Superior(compiledF25, dummyFoe), true);

  // 3c. Real unsuppressed Fuyumi cuu_vi_hong_ho (Rank 6) is 100% untouched (NO Phong An HAX, keeps Rank 6 + Law 2 + Cuu Vi Ho The)
  const realFuyumi = await compileCombatant({
    user_id: '757091869183311872',
    username: 'Fuyumi',
    level: 100,
    pet: {
      pet_type: 'cuu_vi_hong_ho',
      pet_name: 'Hồng - Nguyên Sơ Thánh Nữ',
      element: 'Hỗn Độn',
      rarity: 'Tối Thượng Thần Thoại',
      rarity_key: 'supreme',
      level: 100,
      star: 10,
      enchant_grade: 'S',
      is_evolved: true,
      is_hon_nguyen: true,
    },
  }, 'attacker', { skipExplorerCheck: true, ignoreDiscontent: true });
  assert.equal(getTierRank(realFuyumi), 6);
  assert.equal(Boolean(realFuyumi.suppressFuyumiSupreme), false);
  assert.equal(
    getCombatantV13HaxList(realFuyumi).some((e) => e.label === TOURNAMENT_SUPPRESSED_HONG_HO_HAX.label),
    false,
    'Real unsuppressed Fuyumi must NEVER receive Tournament Phong An HAX',
  );
  assert.equal(isControlImmune(realFuyumi, 'cc'), true);
  assert.equal(isLaw2Superior(realFuyumi, dummyFoe), true);
  const realFoe = { ...dummyFoe, maxHp: 999_999_999, currentHp: 999_999_999, initialMaxHp: 999_999_999, spd: 999_999_999, baseSpd: 999_999_999, state: undefined };
  const simReal = await simulateBattle(realFuyumi, realFoe, { rng: () => 0.5, maxTurns: 3, saveBattleLog: false, preRender: false });
  assert.equal(JSON.stringify(simReal.turns || []).toLowerCase().includes('cửu vĩ hộ thể'), true);
});

test('4. Fix 3 + Real-Engine Monte Carlo: Smooth Solo F15->F16 curve, zero stall walls & starter cuu_vi_hong_ho reaches F25 realistically (15-75%)', async () => {
  // 4a. Check Solo 1p HP curve smoothness from F15 to F16 (previously +84% cliff jump; now smooth ~+27%)
  const w15 = await compileTournamentEnemyWave(15, 1);
  const w16 = await compileTournamentEnemyWave(16, 1);
  const hpJumpPct = (w16.units[0].maxHp - w15.units[0].maxHp) / Math.max(1, w15.units[0].maxHp);
  assert.ok(hpJumpPct < 0.45, `Solo F15->F16 HP jump must be smooth (<45%), got ${(hpJumpPct * 100).toFixed(1)}%`);

  const waveCache = new Map();
  async function getSoloWave(s) {
    if (!waveCache.has(s)) waveCache.set(s, await compileTournamentEnemyWave(s, 1));
    return waveCache.get(s).units.map((u) => ({
      ...u,
      currentHp: u.maxHp,
      initialMaxHp: u.maxHp,
      shield: 0,
      state: undefined,
    }));
  }

  // 4b. 60-run Solo 1p Real RNG Monte Carlo (with live defenderWinsOnTimeout: true & Boss battle options)
  const realEntered = Array(31).fill(0);
  const realWon = Array(31).fill(0);
  const realFullHpStalls = Array(31).fill(0);
  for (let r = 0; r < 60; r += 1) {
    const rng = createSeededTournamentRng(`v30_reg_1p_real:${r}`);
    const starters = drawTournamentStarterChoices(rng);
    const pick0 = [...starters].sort((a, b) => (b.is_unique ? 1 : 0) - (a.is_unique ? 1 : 0))[0];
    let state = applyTournamentCardChoice({ username: `Real_${r}` }, pick0);
    for (let st = 1; st <= 24; st += 1) {
      if (st > 1) {
        const deck = drawTournamentCoDuyenDeck(st, state, rng);
        const pick = [...deck].sort((a, b) => scoreCardSmartForSim(b, state) - scoreCardSmartForSim(a, state))[0];
        state = applyTournamentCardChoice(state, pick);
      }
      realEntered[st] += 1;
      const pu = await compileTournamentVirtualParticipant('900000000000003301', state);
      const eu = (await getSoloWave(st))[0];
      const bOpts = resolveTournamentStageBattleOptions(st);
      const res = simulateBattleFast(pu, eu, { rng, ...bOpts, defenderWinsOnTimeout: true });
      if (res.attackerWon) {
        realWon[st] += 1;
      } else {
        const timedOutFullHp = res.turnCount >= bOpts.maxTurns && res.attackerHp >= pu.initialMaxHp * 0.95 && res.defenderHp > 0;
        if (timedOutFullHp) realFullHpStalls[st] += 1;
        break;
      }
    }
  }
  const f14Rate = realWon[14] / Math.max(1, realEntered[14]);
  const f15Rate = realWon[15] / Math.max(1, realEntered[15]);
  const f16Rate = realWon[16] / Math.max(1, realEntered[16]);
  assert.ok(f14Rate >= 0.85, `Solo 1p F14 winrate must be >= 85%, got ${(f14Rate * 100).toFixed(1)}%`);
  assert.ok(f15Rate >= 0.90, `Solo 1p F15 winrate must be >= 90%, got ${(f15Rate * 100).toFixed(1)}%`);
  assert.ok(f16Rate >= f15Rate - 0.15, `Solo F15->F16 must not have a 1-floor cliff crash (F15=${(f15Rate * 100).toFixed(1)}%, F16=${(f16Rate * 100).toFixed(1)}%)`);
  for (const st of [15, 16, 21, 24]) {
    assert.equal(realFullHpStalls[st], 0, `Stage ${st} must have zero 95%+ HP player timeout stalls`);
  }

  // 4c. 60-run Solo Starter cuu_vi_hong_ho Monte Carlo -> must realistically reach F25 (15%..75%, vs old 0/100!)
  let hhReachedF25 = 0;
  let hhClearedF30 = 0;
  let hhF14Won = 0;
  let hhF14Entered = 0;
  for (let r = 0; r < 60; r += 1) {
    const rng = createSeededTournamentRng(`v30_reg_hh:${r}`);
    const hhStarter = drawTournamentStarterChoices(() => 0.005)[0];
    let state = applyTournamentCardChoice({ username: `HH_${r}` }, hhStarter);
    for (let st = 1; st <= 30; st += 1) {
      if (st > 1) {
        const deck = drawTournamentCoDuyenDeck(st, state, rng);
        const pick = [...deck].sort((a, b) => scoreCardSmartForSim(b, state) - scoreCardSmartForSim(a, state))[0];
        state = applyTournamentCardChoice(state, pick);
      }
      if (st === 14) hhF14Entered += 1;
      if (st === 25) hhReachedF25 += 1;
      const pu = await compileTournamentVirtualParticipant('900000000000003302', state);
      if (st <= 24) {
        assert.equal(pu.tierRank, 4, `Starter Hong Ho must remain tierRank 4 at Stage ${st}`);
        assert.equal(pu.suppressFuyumiSupreme, true);
      }
      const eu = (await getSoloWave(st))[0];
      const bOpts = resolveTournamentStageBattleOptions(st);
      const res = simulateBattleFast(pu, eu, { rng, ...bOpts, defenderWinsOnTimeout: true });
      if (!res.attackerWon) break;
      if (st === 14) hhF14Won += 1;
      if (st === 30) hhClearedF30 += 1;
    }
  }
  const hhF25Pct = (hhReachedF25 / 60) * 100;
  assert.ok(hhF14Won / Math.max(1, hhF14Entered) >= 0.90, `Starter Hong Ho F14 winrate must be >= 90%, got ${hhF14Won}/${hhF14Entered}`);
  assert.ok(hhF25Pct >= 15 && hhF25Pct <= 75, `Starter Hong Ho Solo F25 reach rate must be 15%..75%, got ${hhReachedF25}/60 (${hhF25Pct.toFixed(1)}%)`);
  assert.equal(hhClearedF30, hhReachedF25, 'Every starter Hong Ho reaching F25 must awaken and clear F30 100%');
});

test('5. Zero raw Windows Unicode pictographs across all edited and created Tournament fix files', () => {
  const checkedFiles = [
    'src/data/v22TournamentCatalog.js',
    'src/services/tournamentService.js',
    'src/services/battleEngine/haxEngine.js',
    'src/services/battleEngine/v13HaxRegistry.js',
    'src/services/battleEngine/suddenDeathEngine.js',
    'src/services/battleEngine/statsCompiler.js',
    'src/services/battleEngine/teamBattleService.js',
    'src/canvas/tournamentDeckRenderer.js',
    'tests/tier1-features/v3-0-tournament-f15-and-fuyumi-fix.test.js',
  ];
  for (const rel of checkedFiles) {
    const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(UNICODE_EMOJI_RE.test(raw), false, `Found raw Windows Unicode pictograph in ${rel}`);
  }
  // battleService.js carries legacy text star glyph (U+2605) on untouched header lines; verify zero emoji pictographs (U+1F300..U+1FAFF / FE0F)
  const battleSvcRaw = fs.readFileSync(path.join(ROOT, 'src/services/battleEngine/battleService.js'), 'utf8');
  assert.equal(/[\u{1F300}-\u{1FAFF}\uFE0F]/u.test(battleSvcRaw), false, 'Found raw Unicode emoji pictograph in battleService.js');
});

test('6. Regression: Suppressed cuu_vi_hong_ho zero Rank-6 leak in 1v1/Team Web Logs & Pre-Battle Loadout + applyHeal maxPctOfMaxHp=0 hard cap', async () => {
  // 6a. applyHeal hardCap must strictly honor maxPctOfMaxHp === 0 (zero bypass!)
  const capUnit = {
    id: 'cap_unit',
    name: 'CapUnit',
    petType: 'hoa_thach_nham_nham',
    petName: 'CapUnit',
    element: 'Thổ',
    atk: 5000,
    def: 5000,
    spd: 5000,
    maxHp: 100_000,
    initialMaxHp: 100_000,
    currentHp: 20_000,
    shield: 0,
    isTournamentEnemy: true,
    equipment: { weapon: null, gem: null, soul: null },
    domainRuntime: { own: null, incomingDebuffs: {} },
    state: createInitialCombatState(),
  };
  assert.equal(applyHeal(capUnit, 25_000, { maxPctOfMaxHp: 0 }), 0, 'maxPctOfMaxHp: 0 must strictly clamp heal to 0');
  assert.equal(capUnit.currentHp, 20_000, 'HP must remain unchanged when maxPctOfMaxHp === 0');
  assert.equal(applyHeal(capUnit, 25_000, { maxPctOfMaxHp: 0.03 }), 3_000, 'maxPctOfMaxHp: 0.03 must clamp heal to 3% MaxHP');

  // Siphon + turnHeal combined on Tournament enemy must NEVER exceed 8% MaxHP in a single turn
  const tournSiphonUnit = {
    ...capUnit,
    id: 'tourn_siphon_cap',
    petType: 'thanh_long_van_moc',
    currentHp: 10_000,
    equipment: { weapon: null, gem: EQUIPMENT_BY_ID.gem_unique_9, soul: EQUIPMENT_BY_ID.soul_unique_9 },
    state: createInitialCombatState(),
  };
  const bigTarget = {
    ...capUnit,
    id: 'big_target',
    isTournamentEnemy: false,
    maxHp: 5_000_000,
    initialMaxHp: 5_000_000,
    currentHp: 5_000_000,
    state: createInitialCombatState(),
  };
  triggerTurnStart(tournSiphonUnit, bigTarget, () => 0.99, 1, { fastMode: true });
  assert.ok(
    (tournSiphonUnit.currentHp - 10_000) <= 8_000,
    `Tournament enemy combined siphon + turnHeal must cap at <= 8,000, got ${tournSiphonUnit.currentHp - 10_000}`,
  );

  // 6b & 6c. 1v1 Web Log, Pre-Battle Loadout & Team Web Log for Suppressed F1 (unevolved) & F12 (Suppressed Chan Than)
  const hhStarter = drawTournamentStarterChoices(() => 0.005)[0];
  const stateF1 = applyTournamentCardChoice({ username: 'HongHoWebF1' }, hhStarter);
  const compiledF1 = await compileTournamentVirtualParticipant('900000000000000391', stateF1);

  assert.equal(compiledF1.petHaxDesc.includes('Bất tử trước 3 đòn'), false, 'Compiled F1 suppressed Hong Ho must not inherit Rank-6 hax_description');
  assert.equal(compiledF1.petHaxName.includes('Hồng Hồ Phong Ấn'), true);

  const rng = createSeededTournamentRng('hh_web_evo_seed');
  let evoCard = null;
  for (let i = 0; i < 40 && !evoCard; i += 1) {
    const deck = drawTournamentCoDuyenDeck(12, stateF1, rng);
    evoCard = deck.find((c) => c.effect?.kind === 'ascend_chan_than_pet' && c.effect?.suppressed_hong_ho_evo === true) || null;
  }
  assert.ok(evoCard, 'Expected Suppressed Chan Than card');
  const stateEvo = applyTournamentCardChoice(stateF1, evoCard);
  const compiledEvo = await compileTournamentVirtualParticipant('900000000000000392', stateEvo);
  assert.equal(compiledEvo.petHaxDesc.includes('Bất tử trước 3 đòn'), false, 'Compiled Evo suppressed Hong Ho must not inherit Rank-6 hax_description');

  const foe = (await compileTournamentEnemyWave(10, 1)).units[0];
  const cloneUnit = (u) => ({
    ...u,
    currentHp: u.maxHp,
    initialMaxHp: u.maxHp,
    shield: 0,
    state: undefined,
  });

  // 1v1 F1 (unevolved suppressed)
  const sim1v1F1 = await simulateBattle(cloneUnit(compiledF1), cloneUnit(foe), {
    rng: () => 0.5,
    maxTurns: 4,
    saveBattleLog: false,
    preRender: false,
    forcedBattleId: 'test_tourn_hh_f1_1v1',
  });
  cacheBattleReport(sim1v1F1.battleId, sim1v1F1);
  const web1v1F1 = await renderBattleLogHtml(sim1v1F1.battleId);
  assert.equal(web1v1F1.found, true);
  assert.equal(web1v1F1.html.includes('Hồng Hồ Phong Ấn'), true, '1v1 F1 web log must display Hong Ho Phong An HAX');
  assert.equal(web1v1F1.html.includes('Bất tử trước 3 đòn'), false, '1v1 F1 web log must NEVER leak Rank-6 immortal desc');
  assert.equal(web1v1F1.html.includes('Đoạt Đạo Vô Song'), false, '1v1 F1 web log must NEVER leak Rank-6 Ultimate');
  assert.equal(web1v1F1.html.includes('Hồng Hồ Phong Ấn Trảm'), false, '1v1 F1 unevolved Hong Ho must NOT display Ultimate');

  // Pre-battle Loadout F12 (Suppressed Chan Than)
  const preSnapEvo = await buildPreBattleSnapshotResult(cloneUnit(compiledEvo), cloneUnit(foe));
  const preHtmlEvo = renderPreBattleLoadoutHtml(preSnapEvo);
  assert.equal(preHtmlEvo.includes('Hồng Hồ Phong Ấn Trảm'), true, 'Pre-battle loadout must show Hong Ho Phong An Tram for F12 Evo');
  assert.equal(preHtmlEvo.includes('Đoạt Đạo Vô Song'), false, 'Pre-battle loadout must NEVER leak Rank-6 Ultimate');
  assert.equal(preHtmlEvo.includes('Bất tử trước 3 đòn'), false, 'Pre-battle loadout must NEVER leak Rank-6 immortal desc');

  // 1v1 F12 (Suppressed Chan Than)
  const sim1v1Evo = await simulateBattle(cloneUnit(compiledEvo), cloneUnit(foe), {
    rng: () => 0.5,
    maxTurns: 4,
    saveBattleLog: false,
    preRender: false,
    forcedBattleId: 'test_tourn_hh_evo_1v1',
  });
  cacheBattleReport(sim1v1Evo.battleId, sim1v1Evo);
  const web1v1Evo = await renderBattleLogHtml(sim1v1Evo.battleId);
  assert.equal(web1v1Evo.found, true);
  assert.equal(web1v1Evo.html.includes('Hồng Hồ Phong Ấn'), true, '1v1 F12 web log must display Hong Ho Phong An HAX');
  assert.equal(web1v1Evo.html.includes('Hồng Hồ Phong Ấn Trảm'), true, '1v1 F12 web log must display Hong Ho Phong An Tram Ultimate');
  assert.equal(web1v1Evo.html.includes('Bất tử trước 3 đòn'), false, '1v1 F12 web log must NEVER leak Rank-6 immortal desc');
  assert.equal(web1v1Evo.html.includes('Đoạt Đạo Vô Song'), false, '1v1 F12 web log must NEVER leak Rank-6 Ultimate');

  // Team 2p/3p F1 (unevolved suppressed)
  const simTeamF1 = simulateTeamBattle([cloneUnit(compiledF1)], [cloneUnit(foe)], {
    mode: '2vBoss',
    rng: () => 0.5,
    maxTurns: 4,
    saveBattleLog: false,
  });
  cacheTeamBattle('test_tourn_hh_f1_team', simTeamF1);
  const webTeamF1 = await renderTeamBattleLogHtml('test_tourn_hh_f1_team');
  assert.equal(webTeamF1.found, true);
  assert.equal(webTeamF1.html.includes('Hồng Hồ Phong Ấn'), true, 'Team F1 web log must display Hong Ho Phong An HAX');
  assert.equal(webTeamF1.html.includes('Bất tử trước 3 đòn'), false, 'Team F1 web log must NEVER leak Rank-6 immortal desc');
  assert.equal(webTeamF1.html.includes('Đoạt Đạo Vô Song'), false, 'Team F1 web log must NEVER leak Rank-6 Ultimate');
  assert.equal(webTeamF1.html.includes('Hồng Hồ Phong Ấn Trảm'), false, 'Team F1 unevolved Hong Ho must NOT display Ultimate');

  // Team 2p/3p F12 (Suppressed Chan Than)
  const simTeamEvo = simulateTeamBattle([cloneUnit(compiledEvo)], [cloneUnit(foe)], {
    mode: '2vBoss',
    rng: () => 0.5,
    maxTurns: 4,
    saveBattleLog: false,
  });
  cacheTeamBattle('test_tourn_hh_evo_team', simTeamEvo);
  const webTeamEvo = await renderTeamBattleLogHtml('test_tourn_hh_evo_team');
  assert.equal(webTeamEvo.found, true);
  assert.equal(webTeamEvo.html.includes('Hồng Hồ Phong Ấn'), true, 'Team F12 web log must display Hong Ho Phong An HAX');
  assert.equal(webTeamEvo.html.includes('Hồng Hồ Phong Ấn Trảm'), true, 'Team F12 web log must display Hong Ho Phong An Tram Ultimate');
  assert.equal(webTeamEvo.html.includes('Bất tử trước 3 đòn'), false, 'Team F12 web log must NEVER leak Rank-6 immortal desc');
  assert.equal(webTeamEvo.html.includes('Đoạt Đạo Vô Song'), false, 'Team F12 web log must NEVER leak Rank-6 Ultimate');

  // 6d. Symmetric Sudden Death log text in Team Boss battle must not say "(Boss giảm 5%)"
  const symA = { ...capUnit, id: 'sym_a', isTournamentEnemy: false, atk: 500, def: 200_000, maxHp: 500_000, initialMaxHp: 500_000, currentHp: 500_000, state: undefined };
  const symB = { ...capUnit, id: 'sym_b', isTournamentEnemy: true, tournamentBoss: true, atk: 500, def: 200_000, maxHp: 500_000, initialMaxHp: 500_000, currentHp: 500_000, state: undefined };
  const simSym = simulateTeamBattle([symA], [symB], {
    mode: '2vBoss',
    rng: () => 0.5,
    ...resolveTournamentStageBattleOptions(15),
    defenderWinsOnTimeout: true,
    saveBattleLog: false,
  });
  const hlText = (simSym.highlights || []).join('\n');
  assert.equal(hlText.includes('cho cả hai đội & Boss'), true, `Symmetric Sudden Death highlight must state symmetric 10% cut, got: ${hlText}`);
  assert.equal(hlText.includes('Boss giảm 5%'), false, 'Symmetric Sudden Death highlight must not claim Boss giảm 5%');
});
