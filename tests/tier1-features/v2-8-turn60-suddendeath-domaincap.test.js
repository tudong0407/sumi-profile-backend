/**
 * tests/tier1-features/v2-8-turn60-suddendeath-domaincap.test.js
 * Task 12 Ver 2.8:
 * 1. Default maxTurns = 60 (1v1, 1v1 fast, 3v3, betService, buildTestService & PvE Boss modes + Solo Tower defenderWinsOnTimeout: true)
 * 2. buildAdaptiveFrames <=30 vs >30 schedule & MAX_FRAME_BUFFERS = 120
 * 3. Turn 51+ Sudden Death exact math (Burn-First + Ceiling Cut + 1% H60 Sliver Floor + Pure Bypass + No Revive + MaxHP Clamp)
 * 4. PvE Boss half-rate Sudden Death (5% / 2.5% HP + 2.5% Shield)
 * 5. Mutual-wipe tiebreaker (defenderWinsOnTimeout -> preHpPct -> preShieldPct -> totalDmgDealt -> SPD -> Side A)
 * 6. 20 Linh Mạch Hard Cap (DOMAIN_ENERGY_HARD_CAP = 20, Fuyumi ∞ exempt, addDomainEnergy across all 7 gain sites, broken-domain guard)
 * 7. 1v1 vs simulateBattleFast parity on 55+ turn Sudden Death + 3v3 hpBars & chronological logs parity
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as cat from '../../src/data/catalog.js';
import { compileCombatant, createInitialCombatState } from '../../src/services/battleEngine/statsCompiler.js';
import {
  buildAdaptiveFrames,
  createRng,
  resolveBattleWinnerIsAttacker,
  simulateBattle,
  simulateBattleFast,
} from '../../src/services/battleEngine/battleService.js';
import { simulateTeamBattle, renderTeamBattleLogHtml } from '../../src/services/battleEngine/teamBattleService.js';
import {
  MAX_FRAME_BUFFERS,
  clearBattleLogStoreMemory,
  getBattleLogStoreStats,
  getCachedTurnBuffer,
  setCachedTurnBuffer,
} from '../../src/services/battleEngine/battleLogStore.js';
import {
  SUDDEN_DEATH_START_TURN,
  SUDDEN_DEATH_STANDARD_RATE,
  SUDDEN_DEATH_BOSS_RATE,
  SUDDEN_DEATH_MIN_CEILING_PCT,
  isSuddenDeathBossUnit,
  applySuddenDeathTurnEnd,
  resolveSuddenDeathMutualWipeWinner,
} from '../../src/services/battleEngine/suddenDeathEngine.js';
import {
  DOMAIN_ENERGY_HARD_CAP,
  computeEffectiveDomainEnergy,
  createDomainCombatSide,
  initDomainBattleState,
  addDomainEnergy,
} from '../../src/services/battleEngine/domainEngine.js';
import {
  createUltimateState,
  tickUltimateTurn,
  tryTriggerUltimate,
} from '../../src/services/battleEngine/ultimateEngine.js';
import {
  initGenesisBattleState,
  triggerGenesisTurnStart,
  triggerGenesisTurnEnd,
  onGenesisHealApplied,
  triggerGenesisReceiveDamage,
  resetTurnGenesisBudgets,
} from '../../src/services/battleEngine/genesisEngine.js';
import { triggerLethalInterception } from '../../src/services/battleEngine/haxEngine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');
const WINDOWS_UNICODE_EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{2604}\u{2606}-\u{27BF}]/u;

function makeStalemateUnit(id, name, {
  maxHp = 10_000_000,
  atk = 50,
  def = 200_000,
  spd = 500,
  shield = 0,
  side = 'A',
  isBoss = false,
} = {}) {
  const st = createInitialCombatState();
  return {
    id,
    ownerUserId: id,
    name,
    side,
    petName: name,
    petType: 'hoa_thach_nham_nham',
    petRarity: 'Thần Thoại',
    petRarityKey: 'mythic',
    element: 'Thổ',
    level: 99,
    star: 5,
    baseAtk: atk,
    baseDef: def,
    baseSpd: spd,
    atk,
    def,
    spd,
    critRate: 0,
    initialMaxHp: maxHp,
    maxHp,
    currentHp: maxHp,
    shield,
    isBoss,
    equipment: { weapon: null, gem: null, soul: null },
    domainLoadout: { domain: null, sense: null, realm: null },
    domainRuntime: { own: null, incomingDebuffs: {} },
    hax: {},
    setBonus: { active: false, statBonusPct: 0, defPiercePct: 0, bonusStartingLinhMach: 0 },
    pet: {
      pet_type: 'hoa_thach_nham_nham',
      pet_name: name,
      element: 'Thổ',
      rarity: 'Thần Thoại',
      rarity_key: 'mythic',
      level: 99,
      star: 5,
      enchant_grade: 'S',
    },
    state: st,
  };
}

test('1. Default maxTurns = 60 across 1v1, 1v1 fast, 3v3 & PvE Boss modes (+ Solo Tower defenderWinsOnTimeout); adaptive frames & MAX_FRAME_BUFFERS = 120', async () => {
  // 1a. Adaptive milestones <= 30 vs > 30
  const mkTurns = (n) => Array.from({ length: n }, (_, i) => ({
    turn: i + 1,
    attackerHp: 1000,
    defenderHp: 1000,
  }));
  assert.deepEqual(
    buildAdaptiveFrames(mkTurns(25), 25, { attacker: 1000, defender: 1000 }, { attacker: 900, defender: 0 }, 'Win').map((f) => f.currentTurn),
    [1, 5, 10, 15, 20, 25],
  );
  assert.deepEqual(
    buildAdaptiveFrames(mkTurns(30), 30, { attacker: 1000, defender: 1000 }, { attacker: 900, defender: 0 }, 'Win').map((f) => f.currentTurn),
    [1, 5, 10, 15, 20, 30],
  );
  const f45 = buildAdaptiveFrames(mkTurns(45), 45, { attacker: 1000, defender: 1000 }, { attacker: 900, defender: 0 }, 'Win');
  assert.deepEqual(f45.map((f) => f.currentTurn), [1, 10, 25, 40, 45]);
  const f60 = buildAdaptiveFrames(mkTurns(60), 60, { attacker: 1000, defender: 1000 }, { attacker: 10, defender: 10 }, 'Win');
  assert.deepEqual(f60.map((f) => f.currentTurn), [1, 10, 25, 40, 50, 60]);
  assert.equal(f60.length, 6);

  // 1b. MAX_FRAME_BUFFERS = 120 prevents turn:0 eviction on 61-snapshot battles
  assert.equal(MAX_FRAME_BUFFERS, 120);
  assert.equal(getBattleLogStoreStats().frameBufferLimit, 120);
  clearBattleLogStoreMemory();
  for (let t = 0; t <= 60; t += 1) {
    setCachedTurnBuffer('test_buf_60', `turn:${t}`, Buffer.from([t]));
  }
  assert.ok(getCachedTurnBuffer('test_buf_60', 'turn:0'), 'turn:0 buffer must NOT be evicted at 61 turns');
  assert.ok(getCachedTurnBuffer('test_buf_60', 'turn:60'));
  clearBattleLogStoreMemory();

  // 1c. Default maxTurns = 60 in simulateBattle, simulateBattleFast & simulateTeamBattle
  const uA = makeStalemateUnit('t60_a', 'TankA', { maxHp: 50_000_000, atk: 1, def: 900_000, shield: 50_000_000 });
  const uB = makeStalemateUnit('t60_b', 'TankB', { maxHp: 50_000_000, atk: 1, def: 900_000, shield: 50_000_000 });
  const fast60 = simulateBattleFast(uA, uB, { rng: createRng(10) });
  assert.equal(fast60.turnCount, 60, 'simulateBattleFast default maxTurns must reach 60');

  const fullA = makeStalemateUnit('f60_a', 'FullTankA', { maxHp: 50_000_000, atk: 1, def: 900_000, shield: 50_000_000 });
  const fullB = makeStalemateUnit('f60_b', 'FullTankB', { maxHp: 50_000_000, atk: 1, def: 900_000, shield: 50_000_000 });
  const full60 = await simulateBattle(fullA, fullB, {
    rng: createRng(10),
    saveBattleLog: false,
    preRender: false,
    skipQuestTracking: true,
    skipClanWar: true,
  });
  assert.equal(full60.turnCount, 60, 'simulateBattle default maxTurns must reach 60');

  const team60 = simulateTeamBattle(
    [makeStalemateUnit('tm_a', 'TeamTankA', { maxHp: 50_000_000, atk: 1, def: 900_000, shield: 50_000_000 })],
    [makeStalemateUnit('tm_b', 'TeamTankB', { maxHp: 50_000_000, atk: 1, def: 900_000, shield: 50_000_000 })],
    { rng: createRng(10), saveBattleLog: false },
  );
  assert.equal(team60.turnCount, 60, 'simulateTeamBattle default maxTurns must reach 60');

  // 1d. Service call-site defaults verification (all PvP & PvE Boss modes = 60, Solo Tower defenderWinsOnTimeout: true)
  const betSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/services/betService.js'), 'utf8');
  const buildTestSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/services/buildTestService.js'), 'utf8');
  const questSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/services/questService.js'), 'utf8');
  const teamTowerSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/services/teamTowerService.js'), 'utf8');
  const dungeonSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/services/dungeonService.js'), 'utf8');
  const spiritVeinSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/services/spiritVeinService.js'), 'utf8');
  const fishingSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/services/fishingService.js'), 'utf8');
  assert.match(betSrc, /maxTurns:\s*60/);
  assert.doesNotMatch(betSrc, /maxTurns:\s*30/);
  assert.match(buildTestSrc, /maxTurns:\s*60,\s*mode:\s*'build_test'/);
  assert.match(questSrc, /battleKind:\s*'tower',\s*maxTurns:\s*60,\s*defenderWinsOnTimeout:\s*true/s);
  assert.match(teamTowerSrc, /mode:\s*guardian\.mode,\s*maxTurns:\s*60,\s*defenderWinsOnTimeout:\s*true/s);
  assert.equal((dungeonSrc.match(/maxTurns:\s*60/g) || []).length >= 2, true, 'dungeonService boss/miniboss must use maxTurns: 60');
  assert.equal((dungeonSrc.match(/defenderWinsOnTimeout:\s*true/g) || []).length >= 2, true, 'dungeonService boss/miniboss must set defenderWinsOnTimeout: true');
  assert.doesNotMatch(dungeonSrc, /maxTurns:\s*30/);
  assert.match(spiritVeinSrc, /mode:\s*isPvpTakeover\s*\?\s*'3v3'\s*:\s*'3vBoss',\s*maxTurns:\s*60,\s*defenderWinsOnTimeout:\s*!isPvpTakeover/s);
  assert.match(fishingSrc, /mode:\s*'sea_boss',\s*maxTurns:\s*60,\s*defenderWinsOnTimeout:\s*true/s);

  // 1e. Live Solo Tower Boss anti-cheese regression: Stall player with higher %HP at Turn 30 cannot cheese win at T30,
  // continues to Turn 51+ Sudden Death (Player 10%/turn vs Boss 5%/turn) and loses!
  const stallChallenger = makeStalemateUnit('tower_stall_p', 'StallPlayer', { maxHp: 720_000, atk: 5, def: 900_000, spd: 50_000, side: 'A' });
  const towerBoss865 = makeStalemateUnit('tower_boss_865', 'Boss865', { maxHp: 1_290_000, atk: 5, def: 900_000, spd: 180_000, side: 'B', isBoss: true });
  towerBoss865.currentHp = Math.round(towerBoss865.maxHp * 0.80); // Boss starts at 80% HP vs player 100% HP
  const towerSim = simulateBattleFast(stallChallenger, towerBoss865, {
    mode: 'tower',
    maxTurns: 60,
    defenderWinsOnTimeout: true,
    rng: createRng(865),
  });
  assert.ok(towerSim.turnCount >= 51 && towerSim.turnCount <= 60, `Tower Boss stall must run into Turn 51+ Sudden Death, got T${towerSim.turnCount}`);
  assert.equal(towerSim.attackerWon, false, 'Stall player unable to kill Tower Boss must lose under 60-turn Sudden Death + defenderWinsOnTimeout');
});

test('2. Turn 51+ Sudden Death exact math (Burn-First, Ceiling Cut, H60 1% sliver, Pure Bypass, No Revive & MaxHP Clamp)', async () => {
  assert.equal(SUDDEN_DEATH_START_TURN, 51);
  assert.equal(SUDDEN_DEATH_STANDARD_RATE, 0.10);
  assert.equal(SUDDEN_DEATH_BOSS_RATE, 0.05);
  assert.equal(SUDDEN_DEATH_MIN_CEILING_PCT, 0.01);

  // 2a. Turns 1..50: ZERO Sudden Death burn/ceiling cut
  const u50A = makeStalemateUnit('sd50a', 'UnitA', { maxHp: 1_000_000, shield: 0 });
  const u50B = makeStalemateUnit('sd50b', 'UnitB', { maxHp: 1_000_000, shield: 0 });
  for (const t of [1, 30, 50]) {
    const r = applySuddenDeathTurnEnd([u50A], [u50B], t);
    assert.equal(r.triggered, false);
    assert.equal(u50A.currentHp, 1_000_000);
    assert.equal(u50A.maxHp, 1_000_000);
    assert.equal(u50A.state._suddenDeathMaxHpCap, undefined);
  }

  // 2b. Unshielded standard unit H51 -> 900k/900k, H52 -> 800k/800k (10% of initialMaxHp, NOT 90k), ..., H59 -> 100k
  const r51 = applySuddenDeathTurnEnd([u50A], [u50B], 51);
  assert.equal(r51.triggered, true);
  assert.equal(u50A.currentHp, 900_000);
  assert.equal(u50A.maxHp, 900_000);
  const r52 = applySuddenDeathTurnEnd([u50A], [u50B], 52);
  assert.equal(r52.triggered, true);
  assert.equal(u50A.currentHp, 800_000, 'H52 burn must still be 100,000 (10% of initialMaxHp)');
  assert.equal(u50A.maxHp, 800_000);
  for (let t = 53; t <= 59; t += 1) {
    applySuddenDeathTurnEnd([u50A], [u50B], t);
    const expected = (60 - t) * 100_000;
    assert.equal(u50A.maxHp, expected, `H${t} ceiling must be ${expected}`);
    assert.equal(u50A.currentHp, expected, `H${t} HP must be ${expected}`);
  }

  // 2c. Shielded injured unit (400k HP / 1M initialMaxHp, 500k Shield) on H51 -> -50k HP, -50k Shield, maxHp=900k
  const shInjA = makeStalemateUnit('shi_a', 'ShInj', { maxHp: 1_000_000, shield: 500_000 });
  shInjA.currentHp = 400_000;
  const shInjB = makeStalemateUnit('shi_b', 'Dummy', { maxHp: 1_000_000, shield: 500_000 });
  applySuddenDeathTurnEnd([shInjA], [shInjB], 51);
  assert.equal(shInjA.currentHp, 350_000);
  assert.equal(shInjA.shield, 450_000);
  assert.equal(shInjA.maxHp, 900_000);

  // 2d. Shielded partial-shield unit (400k HP, 20k Shield) on H51 -> Shield 0, remaining 30k overflows into HP -> total -80k -> 320k HP
  const shPartA = makeStalemateUnit('shp_a', 'ShPart', { maxHp: 1_000_000, shield: 20_000 });
  shPartA.currentHp = 400_000;
  const shPartB = makeStalemateUnit('shp_b', 'Dummy', { maxHp: 1_000_000 });
  applySuddenDeathTurnEnd([shPartA], [shPartB], 51);
  assert.equal(shPartA.shield, 0);
  assert.equal(shPartA.currentHp, 320_000);
  assert.equal(shPartA.maxHp, 900_000);

  // 2e. H60 ceiling stops at 1% initialMaxHp sliver (10,000, NOT 0), so heavily shielded unit survives H60!
  const tankA = makeStalemateUnit('sliver_a', 'HeavyShieldA', { maxHp: 1_000_000, shield: 5_000_000 });
  const tankB = makeStalemateUnit('sliver_b', 'HeavyShieldB', { maxHp: 1_000_000, shield: 5_000_000 });
  for (let t = 51; t <= 60; t += 1) {
    applySuddenDeathTurnEnd([tankA], [tankB], t);
  }
  assert.equal(tankA.maxHp, 10_000, 'H60 ceiling must be 1% initialMaxHp (10,000)');
  assert.equal(tankA.currentHp, 10_000, 'Heavily shielded unit must survive H60 with 1% sliver');
  assert.equal(tankA.state._suddenDeathMaxHpCap, 10_000);

  // 2f. Pure bypass: ignores isImmortalTurns, immortalHits, dotResist, trueDmgResist, antiDotShield, Law 2, and NEVER triggers Revive/Cheat-Death
  const immFuyumi = await compileCombatant({
    user_id: '757091869183311872',
    username: 'Fuyumi',
    level: 99,
    pet: { ...cat.PET_BY_TYPE.cuu_vi_hong_ho, pet_type: 'cuu_vi_hong_ho', level: 99, star: 5, is_hon_nguyen: true },
    equipment: {
      gem: { ...cat.EQUIPMENT_BY_ID.gem_mythic_1, enchant_grade: 'S' },
      soul: { ...cat.EQUIPMENT_BY_ID.soul_unique_2, enchant_grade: 'S' },
    },
  }, 'attacker');
  const lowerFoe = await compileCombatant({
    user_id: 'sd_low',
    username: 'Lower',
    level: 50,
    pet: { ...cat.PET_BY_TYPE.hoa_thach_nham_nham, pet_type: 'hoa_thach_nham_nham', level: 50, star: 5 },
    equipment: {
      gem: { ...cat.EQUIPMENT_BY_ID.gem_mythic_22, enchant_grade: 'S' },
      soul: { ...cat.EQUIPMENT_BY_ID.soul_unique_2, enchant_grade: 'S' },
    },
  }, 'defender');
  immFuyumi.initialMaxHp = 1_000_000;
  immFuyumi.maxHp = 1_000_000;
  immFuyumi.currentHp = 40_000;
  immFuyumi.shield = 0;
  immFuyumi.state.isImmortalTurns = 5;
  immFuyumi.state.immortalHits = 5;
  immFuyumi._v13Hax = Array.isArray(immFuyumi._v13Hax) ? immFuyumi._v13Hax : [];
  immFuyumi._v13Hax.push({ id: 'test_res', dotResistPct: 1.0, trueDmgResistPct: 1.0, dotShieldResistPct: 1.0 });
  immFuyumi._v13CacheList = [...immFuyumi._v13Hax];

  lowerFoe.initialMaxHp = 1_000_000;
  lowerFoe.maxHp = 1_000_000;
  lowerFoe.currentHp = 500_000;
  lowerFoe.shield = 0;
  lowerFoe.state.isImmortalTurns = 5;

  const bypassRes = applySuddenDeathTurnEnd([immFuyumi], [lowerFoe], 51);
  assert.equal(bypassRes.triggered, true);
  assert.equal(immFuyumi.currentHp, 0, 'Sudden Death must bypass Fuyumi Law 2, immortality & never trigger revive/cheat-death');
  assert.equal(immFuyumi.state.reviveUsed, false);
  assert.equal(immFuyumi.state.cheatDeathUsed, false);
  assert.equal(immFuyumi.state._pendingLethalCheck, false);
  assert.equal(lowerFoe.currentHp, 400_000);

  // Defensive guard in triggerLethalInterception when maxHp <= 0
  const zeroMaxUnit = makeStalemateUnit('zm', 'ZeroMax', { maxHp: 0 });
  zeroMaxUnit.maxHp = 0;
  zeroMaxUnit.currentHp = 0;
  const liZero = triggerLethalInterception(zeroMaxUnit, lowerFoe, () => 0.5, 51);
  assert.equal(liZero.survived, false);

  // 2g. Mid-battle maxHp expanders (van_hoa_linh_loc_co & dao_tri_bach_nga_co) clamped by _suddenDeathMaxHpCap
  const vanHoa = await compileCombatant({
    user_id: 'vh_1',
    level: 99,
    pet: { ...cat.PET_BY_TYPE.van_hoa_linh_loc_co, pet_type: 'van_hoa_linh_loc_co', level: 99, star: 5, is_hon_nguyen: true },
  }, 'attacker');
  const daoTri = await compileCombatant({
    user_id: 'dt_1',
    level: 99,
    pet: { ...cat.PET_BY_TYPE.dao_tri_bach_nga_co, pet_type: 'dao_tri_bach_nga_co', level: 99, star: 5, is_hon_nguyen: true },
  }, 'defender');
  initGenesisBattleState([vanHoa], [daoTri], { mode: 'pvp' });
  vanHoa.initialMaxHp = vanHoa.maxHp;
  daoTri.initialMaxHp = daoTri.maxHp;
  const sdCap = Math.floor(vanHoa.initialMaxHp * 0.80);
  vanHoa.maxHp = sdCap;
  vanHoa.currentHp = Math.floor(sdCap * 0.5);
  vanHoa.state._suddenDeathMaxHpCap = sdCap;
  resetTurnGenesisBudgets([vanHoa, daoTri], 53);
  triggerGenesisTurnStart(vanHoa, daoTri, () => 0.5, 53, { mode: 'pvp' });
  assert.ok(vanHoa.maxHp <= sdCap, `van_hoa_linh_loc_co maxHp (${vanHoa.maxHp}) exceeded _suddenDeathMaxHpCap (${sdCap})`);

  const dtCap = Math.floor(daoTri.initialMaxHp * 0.80);
  daoTri.maxHp = dtCap;
  daoTri.currentHp = dtCap;
  daoTri.state._suddenDeathMaxHpCap = dtCap;
  daoTri.state.genesis.flags.overhealToMaxHpRatio = 0.50;
  onGenesisHealApplied(daoTri, 500_000, 0, 500_000, [vanHoa], { mode: 'pvp' });
  assert.ok(daoTri.maxHp <= dtCap, `dao_tri_bach_nga_co maxHp (${daoTri.maxHp}) exceeded _suddenDeathMaxHpCap (${dtCap})`);
});

test('3. PvE Boss half-rate Sudden Death (5% ceiling / 2.5% HP + 2.5% Shield-first burn) vs Challenger 10%', () => {
  const player = makeStalemateUnit('pve_p', 'Challenger', { maxHp: 1_000_000, shield: 100_000, side: 'A' });
  const boss = makeStalemateUnit('pve_b', 'WorldBoss', { maxHp: 1_000_000, shield: 100_000, side: 'B', isBoss: true });

  assert.equal(isSuddenDeathBossUnit(player, 'A', { mode: 'tower' }), false);
  assert.equal(isSuddenDeathBossUnit(boss, 'B', { mode: 'pvp' }), true);
  for (const mode of ['tower', 'dungeon', '3vBoss', 'sea_boss']) {
    const modeBoss = makeStalemateUnit('mb', 'ModeBoss', { maxHp: 1_000_000, side: 'B', isBoss: false });
    assert.equal(isSuddenDeathBossUnit(modeBoss, 'B', { mode }), true, `Mode ${mode} Side B must be Boss`);
    assert.equal(isSuddenDeathBossUnit(modeBoss, 'A', { mode }), false, `Mode ${mode} Side A must NOT be Boss`);
  }

  applySuddenDeathTurnEnd([player], [boss], 51, { mode: '3vBoss' });
  // Challenger: -50k HP, -50k Shield, maxHp = 900k
  assert.equal(player.currentHp, 900_000);
  assert.equal(player.shield, 50_000);
  assert.equal(player.maxHp, 900_000);
  // Boss: -25k direct HP + -25k Shield -> 975k HP (ceiling 950k -> clamped to 950k), 75k Shield, maxHp = 950k
  assert.equal(boss.maxHp, 950_000);
  assert.equal(boss.shield, 75_000);
  assert.equal(boss.currentHp, 950_000);

  for (let t = 52; t <= 60; t += 1) {
    applySuddenDeathTurnEnd([player], [boss], t, { mode: '3vBoss' });
  }
  assert.equal(boss.maxHp, 500_000, 'Boss H60 ceiling must be 50% initialMaxHp');
  assert.equal(player.maxHp, 10_000, 'Challenger H60 ceiling must be 1% initialMaxHp');
});

test('4. Mutual-wipe tiebreaker order: defenderWinsOnTimeout -> preHpPct -> preShieldPct -> totalDmgDealt -> SPD -> Side A', async () => {
  // 4a. preHpPct favors A -> A wins (NOT blind Defender/Side-B win!)
  {
    const a = makeStalemateUnit('mw1_a', 'A', { maxHp: 1_000_000, spd: 100 });
    const b = makeStalemateUnit('mw1_b', 'B', { maxHp: 1_000_000, spd: 900 });
    a.currentHp = 40_000; // 4%
    b.currentHp = 20_000; // 2%
    const res = applySuddenDeathTurnEnd([a], [b], 51);
    assert.equal(res.mutualWipe, true);
    assert.equal(res.winnerSide, 'A', 'Higher preHpPct must award Side A');
    assert.equal(resolveSuddenDeathMutualWipeWinner([a], [b], res.preSnapshot, { defenderWinsOnTimeout: true }), 'B');
  }

  // 4b. Equal preHpPct -> higher preShieldPct wins (B)
  {
    const a = makeStalemateUnit('mw2_a', 'A', { maxHp: 1_000_000, shield: 1_000 });
    const b = makeStalemateUnit('mw2_b', 'B', { maxHp: 1_000_000, shield: 5_000 });
    a.currentHp = 20_000;
    b.currentHp = 20_000;
    const res = applySuddenDeathTurnEnd([a], [b], 51);
    assert.equal(res.mutualWipe, true);
    assert.equal(res.winnerSide, 'B', 'Higher preShieldPct must break tie');
  }

  // 4c. Equal preHpPct & preShieldPct -> higher totalDmgDealt wins (A)
  {
    const a = makeStalemateUnit('mw3_a', 'A', { maxHp: 1_000_000, shield: 0 });
    const b = makeStalemateUnit('mw3_b', 'B', { maxHp: 1_000_000, shield: 0 });
    a.currentHp = 20_000;
    b.currentHp = 20_000;
    a.state._totalDmgDealt = 800_000;
    b.state._totalDmgDealt = 400_000;
    const res = applySuddenDeathTurnEnd([a], [b], 51);
    assert.equal(res.mutualWipe, true);
    assert.equal(res.winnerSide, 'A', 'Higher totalDmgDealt must break tie');
  }

  // 4d. Equal preHpPct, preShieldPct & totalDmgDealt -> higher SPD wins (B)
  {
    const a = makeStalemateUnit('mw4_a', 'A', { maxHp: 1_000_000, spd: 300 });
    const b = makeStalemateUnit('mw4_b', 'B', { maxHp: 1_000_000, spd: 800 });
    a.currentHp = 20_000;
    b.currentHp = 20_000;
    const res = applySuddenDeathTurnEnd([a], [b], 51);
    assert.equal(res.mutualWipe, true);
    assert.equal(res.winnerSide, 'B', 'Higher effective SPD must break tie');
  }

  // 4e. Exact mirror -> fallback Attacker / Side A
  {
    const a = makeStalemateUnit('mw5_a', 'A', { maxHp: 1_000_000, spd: 500 });
    const b = makeStalemateUnit('mw5_b', 'B', { maxHp: 1_000_000, spd: 500 });
    a.currentHp = 20_000;
    b.currentHp = 20_000;
    const res = applySuddenDeathTurnEnd([a], [b], 51);
    assert.equal(res.mutualWipe, true);
    assert.equal(res.winnerSide, 'A', 'Exact mirror must fallback to Side A');
  }

  // 4f. Live 1v1, 1v1 fast & 3v3 mutual wipe via Sudden Death awards Side A when Side A has higher preHpPct
  const mkPair = () => {
    const a = makeStalemateUnit('live_a', 'LiveA', { maxHp: 1_000_000, atk: 1, def: 900_000, spd: 500 });
    const b = makeStalemateUnit('live_b', 'LiveB', { maxHp: 1_000_000, atk: 1, def: 900_000, spd: 500 });
    a.currentHp = 40_000; // 4%
    b.currentHp = 20_000; // 2%
    return [a, b];
  };
  const [fa, fb] = mkPair();
  const simFull = await simulateBattle(fa, fb, {
    suddenDeathStartTurn: 2,
    rng: () => 0.99,
    saveBattleLog: false,
    preRender: false,
    skipQuestTracking: true,
  });
  assert.equal(simFull.winnerRole, 'attacker', '1v1 full mutual wipe must honor preHpPct tiebreaker for Side A');
  assert.equal(simFull.turnCount, 2);

  const [ka, kb] = mkPair();
  const simFast = simulateBattleFast(ka, kb, { suddenDeathStartTurn: 2, rng: () => 0.99 });
  assert.equal(simFast.attackerWon, true, '1v1 fast mutual wipe must honor preHpPct tiebreaker for Side A');
  assert.equal(simFast.turnCount, 2);

  const [ta, tb] = mkPair();
  const simTeam = simulateTeamBattle([ta], [tb], { suddenDeathStartTurn: 2, rng: () => 0.99, saveBattleLog: false });
  assert.equal(simTeam.winnerSide, 'A', '3v3 mutual wipe must honor preHpPct tiebreaker for Side A');
  assert.equal(simTeam.turnCount, 2);

  // 4g. Stale preSnapshot on post-Turn-51 non-SD double-KO must NOT resurrect Turn 51 tiebreaker
  {
    const koA = makeStalemateUnit('stale_a', 'StaleA', { maxHp: 1_000_000 });
    const koB = makeStalemateUnit('stale_b', 'StaleB', { maxHp: 1_000_000 });
    koA.currentHp = 0;
    koB.currentHp = 0;
    const staleRes = {
      active: true,
      triggered: true,
      step: 1,
      mutualWipe: false,
      winnerSide: null,
      preSnapshot: {
        turn: 51,
        step: 1,
        A: { preHpPct: 0.90, preShieldPct: 0, totalDmgDealt: 1_000_000, maxSpd: 9999 },
        B: { preHpPct: 0.10, preShieldPct: 0, totalDmgDealt: 100, maxSpd: 100 },
      },
    };
    assert.equal(
      resolveBattleWinnerIsAttacker(koA, koB, { suddenDeathResult: staleRes }),
      false,
      'Non-SD double-KO with mutualWipe: false must ignore stale Turn 51 preSnapshot and award Defender',
    );
  }
});

test('5. 20 Linh Mạch Hard Cap (DOMAIN_ENERGY_HARD_CAP = 20), Fuyumi ∞ exempt & all 7 runtime gain sites', async () => {
  assert.equal(DOMAIN_ENERGY_HARD_CAP, 20);

  // 5a. computeEffectiveDomainEnergy caps finite total to 20 with capped: true
  const cappedCalc = computeEffectiveDomainEnergy({
    domain: { domain_id: 'd_high', name: 'High', base_energy: 12 },
    sense: { sense_id: 's_high', name: 'Sense', bonus_energy: 6 },
    equipment: [{ item_id: 'gem_unique_10' }, { item_id: 'soul_unique_10' }], // +1 + 2 = +3
    setBonus: { bonusStartingLinhMach: 1 },
    signatureSetBonus: { bonusStartingLinhMach: 2 },
  });
  assert.equal(cappedCalc.rawTotalEnergy, 24);
  assert.equal(cappedCalc.totalEnergy, 20);
  assert.equal(cappedCalc.capped, true);
  assert.equal(cappedCalc.isInfinite, false);

  // 5b. Fuyumi exclusive indestructible remains 999 / ∞ (exempt!)
  const fuyumiDomain = cat.DOMAIN_CATALOG.find((d) => d.is_exclusive_fuyumi || d.base_energy >= 999);
  assert.ok(fuyumiDomain, 'Expected Fuyumi exclusive domain in catalog');
  const fuyumiCalc = computeEffectiveDomainEnergy({ domain: fuyumiDomain });
  assert.equal(fuyumiCalc.isInfinite, true);
  assert.equal(fuyumiCalc.totalEnergy, 999);
  assert.equal(fuyumiCalc.capped, false);

  // 5c. addDomainEnergy caps at 20, refuses broken 0-energy, refuses unactivated, skips indestructible
  const u1 = makeStalemateUnit('dm_1', 'Dom1');
  u1.domainLoadout = {
    domain: { domain_id: 'd18', name: 'Vực 18', element: 'Hỏa', base_energy: 18 },
    sense: null,
    realm: null,
  };
  const u2 = makeStalemateUnit('dm_2', 'Dom2');
  u2.domainLoadout = { domain: fuyumiDomain, sense: null, realm: null };
  const domState = initDomainBattleState(u1, u2);
  // Before activation (Turn 1): addDomainEnergy must skip
  const unactRes = addDomainEnergy(u1, 2);
  assert.equal(unactRes.added, 0);
  assert.equal(domState.attacker.energy, 18);

  // Activate Turn 2
  domState.attacker.activated = true;
  domState.defender.activated = true;

  // Gain +5 from 18 -> caps at 20, added === 2
  const gainRes = addDomainEnergy(u1, 5);
  assert.equal(gainRes.added, 2);
  assert.equal(gainRes.energy, 20);
  assert.equal(gainRes.maxEnergy, 20);
  assert.equal(gainRes.capped, true);
  assert.equal(domState.attacker.energy, 20);
  assert.equal(domState.attacker.maxEnergy, 20);

  // Already at 20 -> gain +2 returns added === 0
  const atCapRes = addDomainEnergy(u1, 2);
  assert.equal(atCapRes.added, 0);
  assert.equal(atCapRes.energy, 20);
  assert.equal(atCapRes.capped, true);

  // Fuyumi indestructible -> stays 999, indestructible === true, added === 0
  const fuyumiAddRes = addDomainEnergy(u2, 5);
  assert.equal(fuyumiAddRes.indestructible, true);
  assert.equal(fuyumiAddRes.added, 0);
  assert.equal(domState.defender.energy, 999);

  // Broken domain (energy = 0) must NEVER revive!
  domState.attacker.energy = 0;
  const brokenRes = addDomainEnergy(u1, 3);
  assert.equal(brokenRes.added, 0);
  assert.equal(domState.attacker.energy, 0);

  // 5d. ngan_ha_tinh_kinh_co regression: onReceiveDamage MUST NOT revive a broken 0-energy domain
  const whale = makeStalemateUnit('ngan_ha', 'Whale');
  whale.petType = 'ngan_ha_tinh_kinh_co';
  whale.isHonNguyen = true;
  whale.pet.pet_type = 'ngan_ha_tinh_kinh_co';
  whale.pet.is_hon_nguyen = true;
  whale.domainLoadout = { domain: { domain_id: 'd10', name: 'Vực 10', element: 'Thủy', base_energy: 10 }, sense: null, realm: null };
  const foe = makeStalemateUnit('foe_nh', 'Foe');
  const nhDom = initDomainBattleState(whale, foe);
  nhDom.attacker.activated = true;
  nhDom.attacker.energy = 0;
  initGenesisBattleState([whale], [foe], { mode: 'pvp' });
  triggerGenesisReceiveDamage(whale, foe, { incomingDamage: 1000 }, () => 0.5, { turnNumber: 3, fastMode: false, mode: 'pvp' });
  assert.equal(nhDom.attacker.energy, 0, 'ngan_ha_tinh_kinh_co must NOT revive a broken 0-energy domain');

  // 5e. ultimateEngine (addLinhMach & linhMachPerTurn) caps at 20 and suppresses +N Linh Mạch log when added === 0
  const ultUnit = makeStalemateUnit('ult_lm', 'UltLM');
  ultUnit.domainLoadout = { domain: { domain_id: 'd19', name: 'Vực 19', element: 'Lôi', base_energy: 19 }, sense: null, realm: null };
  const ultDom = initDomainBattleState(ultUnit, foe);
  ultDom.attacker.activated = true;
  ultUnit.state.ultimate = createUltimateState({
    name: 'Test Ult',
    cooldownTurns: 2,
    trigger: { kind: 'dmgDealt', pctMaxHp: 0.1 },
    effect: { addLinhMach: 3, sustainedAura: { turns: 2, label: 'Aura', linhMachPerTurn: 2 } },
  }, true);
  ultUnit.state.ultimate.dmgDealt = 999_999_999;
  const uRes = tryTriggerUltimate(ultUnit, foe, { rng: () => 0.5, turnNumber: 2, fastMode: false });
  assert.equal(uRes.triggered, true);
  assert.equal(ultDom.attacker.energy, 20, 'addLinhMach must clamp at 20');
  assert.ok(uRes.logs.includes('+1 Linh Mạch'), `Expected +1 Linh Mạch log when going 19->20, got ${JSON.stringify(uRes.logs)}`);

  // Next turn aura linhMachPerTurn at 20 -> added === 0 and NO misleading "+2 Linh Mạch" log!
  const auraTick = tickUltimateTurn(ultUnit, 3, foe, { rng: () => 0.5, fastMode: false });
  assert.equal(ultDom.attacker.energy, 20);
  assert.equal(auraTick.auraLogs.some((l) => /Linh Mạch/.test(l)), false, `Expected no Linh Mạch log at 20 cap, got ${JSON.stringify(auraTick.auraLogs)}`);

  // 5f. Verify all 3 other Genesis turn-based Linh Mạch pets + cadence veinEvery2Turns respect 20 cap
  for (const petType of ['hoang_tuyen_bi_ngan_elf', 'bich_loc_thanh_nu', 'tinh_khong_angel']) {
    const gUnit = makeStalemateUnit(`g_${petType}`, petType);
    gUnit.petType = petType;
    gUnit.isHonNguyen = true;
    gUnit.pet.pet_type = petType;
    gUnit.pet.is_hon_nguyen = true;
    gUnit.domainLoadout = { domain: { domain_id: 'd20', name: 'Vực 20', element: 'Kim', base_energy: 20 }, sense: null, realm: null };
    const gd = initDomainBattleState(gUnit, foe);
    gd.attacker.activated = true;
    initGenesisBattleState([gUnit], [foe], { mode: 'pvp' });
    resetTurnGenesisBudgets([gUnit, foe], 2);
    const ts = triggerGenesisTurnStart(gUnit, foe, () => 0.5, 2, { fastMode: false, mode: 'pvp' });
    const te = triggerGenesisTurnEnd([gUnit], [foe], () => 0.5, 2, { fastMode: false, mode: 'pvp' });
    assert.equal(gd.attacker.energy, 20, `${petType} must not exceed 20 Linh Mạch`);
    const joined = [...(ts.events || []), ...(te || [])].map((e) => e.skill || '').join(' ');
    assert.equal(/\+\d+ (?:Thời Luân )?Linh Mạch/.test(joined), false, `${petType} must not log +Linh Mạch at cap 20`);
  }

  // cadence veinEvery2Turns (1) signature relic: Turn 2 climbs 19 -> 20 (+1 Linh Mạch), Turn 4 caps at 20 with NO +1 Linh Mạch log
  const cadenceSig = cat.EQUIPMENT_BY_ID.sig_soul_hong_mong_cuu_vy_tien
    || cat.EQUIPMENT_CATALOG.find((e) => e.is_signature && e.signature_genesis?.axis === 'cadence');
  assert.ok(cadenceSig, 'Expected cadence signature relic in catalog');
  const sigOwnerPet = cadenceSig.owner_pet_id || cadenceSig.signature_pet_type || 'hong_mong_cuu_vy_tien';
  const cadUnit = await compileCombatant({
    user_id: 'cad_lm',
    level: 99,
    pet: { ...cat.PET_BY_TYPE[sigOwnerPet], pet_type: sigOwnerPet, level: 99, star: 5, is_evolved: true, is_hon_nguyen: true },
    equipment: { soul: { ...cadenceSig, signature_stage: 3, is_signature: true } },
  }, 'attacker');
  cadUnit.domainLoadout = { domain: { domain_id: 'd19_cad', name: 'Vực 19', element: 'Hỗn Độn', base_energy: 19 }, sense: null, realm: null };
  const cadDom = initDomainBattleState(cadUnit, foe);
  cadDom.attacker.activated = true;
  initGenesisBattleState([cadUnit], [foe], { mode: 'pvp' });

  resetTurnGenesisBudgets([cadUnit, foe], 2);
  const ts2 = triggerGenesisTurnStart(cadUnit, foe, () => 0.5, 2, { fastMode: false, mode: 'pvp' });
  assert.equal(cadDom.attacker.energy, 20, `Turn 2 cadence must advance 19 -> 20, got ${cadDom.attacker.energy}`);
  assert.equal(
    (ts2.events || []).some((e) => /\+1 Linh Mạch/.test(e.skill || '')),
    true,
    `Turn 2 cadence 19 -> 20 must log +1 Linh Mạch, got ${JSON.stringify(ts2.events)}`,
  );

  resetTurnGenesisBudgets([cadUnit, foe], 4);
  const ts4 = triggerGenesisTurnStart(cadUnit, foe, () => 0.5, 4, { fastMode: false, mode: 'pvp' });
  assert.equal(cadDom.attacker.energy, 20, `Turn 4 cadence must remain capped at 20, got ${cadDom.attacker.energy}`);
  assert.equal(
    (ts4.events || []).some((e) => /\+\d+ Linh Mạch/.test(e.skill || '')),
    false,
    `Turn 4 cadence at 20/20 cap must emit NO +Linh Mạch log, got ${JSON.stringify(ts4.events)}`,
  );

  // domainService.js displays Trần 20 note
  const domServiceSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/services/domainService.js'), 'utf8');
  assert.match(domServiceSrc, /• Trần 20/);
});

test('6. 1v1 vs simulateBattleFast parity on 55+ turn Sudden Death + 3v3 hpBars & chronological logs', async () => {
  const mkFighterPair = () => [
    makeStalemateUnit('par_sd_a', 'StalwartA', { maxHp: 1_200_000, atk: 50, def: 800_000, spd: 600, shield: 1_500_000 }),
    makeStalemateUnit('par_sd_b', 'StalwartB', { maxHp: 1_000_000, atk: 50, def: 800_000, spd: 550, shield: 800_000 }),
  ];

  for (const seed of [17, 404]) {
    const [a1, b1] = mkFighterPair();
    const [a2, b2] = mkFighterPair();
    const resFull = await simulateBattle(a1, b1, {
      seed,
      saveBattleLog: false,
      preRender: false,
      skipQuestTracking: true,
      skipClanWar: true,
    });
    const resFast = simulateBattleFast(a2, b2, {
      rng: createRng(seed),
    });

    assert.ok(resFull.turnCount >= 55, `Expected >= 55 turns, got ${resFull.turnCount}`);
    assert.equal(resFast.attackerWon ? 'attacker' : 'defender', resFull.winnerRole, `Seed ${seed} winnerRole mismatch`);
    assert.equal(resFast.turnCount, resFull.turnCount, `Seed ${seed} turnCount mismatch`);
    assert.equal(resFast.attackerHp, resFull.finalHp.attacker, `Seed ${seed} attackerHp mismatch`);
    assert.equal(resFast.defenderHp, resFull.finalHp.defender, `Seed ${seed} defenderHp mismatch`);

    // Chronological logs & cleanliness on 60-turn battle
    assert.equal(WINDOWS_UNICODE_EMOJI_RE.test(resFull.fullBattleLog), false, '60-turn fullBattleLog must have zero Windows Unicode emojis');
    assert.equal(resFull.fullBattleLog.includes('NaN'), false);
    const untruncated = resFull.untruncatedLogLines.join('\n');
    assert.match(untruncated, /Thiên Kiếp/, 'untruncatedLogLines must record Sudden Death');
    const h51Snap = resFull.turnSnapshots.find((s) => s.turn === 51);
    assert.ok(h51Snap, 'Expected H51 turnSnapshot');
    assert.ok(
      h51Snap.structuredEvents.some((e) => e.phase === 'turn_end' && /Thiên Kiếp Suy Kiệt/.test(e.headline)),
      'H51 structuredEvents must record Thiên Kiếp Suy Kiệt in turn_end phase',
    );
  }

  // 3v3 60-turn Sudden Death hpBars & chronological logs & HTML render check
  const teamA = [makeStalemateUnit('t3_a', 'TeamSdA', { maxHp: 1_000_000, atk: 50, def: 800_000, spd: 600, shield: 1_200_000, side: 'A' })];
  const teamB = [makeStalemateUnit('t3_b', 'TeamSdB', { maxHp: 1_000_000, atk: 50, def: 800_000, spd: 550, shield: 600_000, side: 'B' })];
  const teamRes = simulateTeamBattle(teamA, teamB, { rng: createRng(77), saveBattleLog: true });
  assert.ok(teamRes.turnCount >= 55, `Expected 3v3 >= 55 turns, got ${teamRes.turnCount}`);
  assert.equal(WINDOWS_UNICODE_EMOJI_RE.test(teamRes.fullBattleLog), false);
  assert.equal(teamRes.fullBattleLog.includes('NaN'), false);
  assert.ok(teamRes.highlights.some((h) => /Thiên Kiếp Suy Kiệt/.test(h)), '3v3 highlights must record Sudden Death once');

  const h60Snap = teamRes.turnSnapshots.find((s) => s.turn === teamRes.turnCount);
  assert.ok(h60Snap);
  for (const bar of h60Snap.hpBars) {
    assert.equal(bar.maxHp, 1_000_000, '3v3 hpBars.maxHp must remain initialMaxHp (never 1)');
    assert.ok(bar.effectiveMaxHp > 0 && bar.effectiveMaxHp < bar.maxHp, '3v3 hpBars.effectiveMaxHp must reflect reduced Sudden Death ceiling');
  }
  const h51TeamSnap = teamRes.turnSnapshots.find((s) => s.turn === 51);
  assert.ok(h51TeamSnap.structuredEvents.some((e) => e.phase === 'turn_end' && /Thiên Kiếp Suy Kiệt/.test(e.headline)));

  const htmlRes = await renderTeamBattleLogHtml(teamRes.battleId);
  assert.equal(htmlRes.found, true);
  assert.equal(htmlRes.html.includes('0 / 1'), false, 'Web battle log HTML must not show 0 / 1');
  assert.equal(htmlRes.html.includes('NaN'), false);
});
