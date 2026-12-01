import test from 'node:test';
import assert from 'node:assert/strict';

import { __setRuntimeConfigForTest } from '../../src/services/runtimeConfigService.js';
import { getDarkHandConfig, computeDailyLongStreakLtPct } from '../../src/services/economyService.js';
import {
  computeAlchemyQualityChances,
  startBrew,
  harvestBatch,
  __resetAlchemyTestStore,
} from '../../src/services/alchemyService.js';
import { computeExplorerSurvival, getExplorerMapBoard } from '../../src/services/explorerService.js';
import { getBetEpochInfo } from '../../src/services/betService.js';
import { computeDungeonLtCap } from '../../src/services/dungeonService.js';
import { resolveEvolutionLtTier } from '../../src/services/evolutionService.js';
import { getMinigameConfig, evaluateSlotsOutcome } from '../../src/services/minigameService.js';
import {
  computeDailyStreakLuckPct,
  computeSpiritIncenseCostLt,
  getVnDateKey,
  __setLuckTestStore,
} from '../../src/services/luckAndFortuneService.js';
import { getEffectiveStoneTier, resolveStoneCutOutcome } from '../../src/services/stoneCuttingService.js';
import {
  getEnchantUpgradeQuote,
  getEnchantBonusPct,
  getEnchantMultiplier,
  rollDefaultEnchantGrade,
} from '../../src/data/catalog.js';
import { evaluatePetFarmAutoHarvestCycle } from '../../src/services/farmService.js';
import { shouldSpawnFuyumiTowerCameo, computeTowerFloorRewardLt } from '../../src/services/questService.js';

test.afterEach(() => {
  __setRuntimeConfigForTest(null);
  __resetAlchemyTestStore();
  __setLuckTestStore();
});

test('1. gacha getDarkHandConfig reacts live to __setRuntimeConfigForTest and resets cleanly', () => {
  const def = getDarkHandConfig();
  assert.deepEqual(def, {
    spamIntervalMs: 3500,
    windowMs: 7000,
    graceMs: 500,
    baseProb: 0.35,
    stepProb: 0.125,
    maxProb: 0.6,
  });

  __setRuntimeConfigForTest('gacha', { darkHandWindowMs: 9000, darkHandMaxProb: 0.75 });
  const updated = getDarkHandConfig();
  assert.equal(updated.windowMs, 9000);
  assert.equal(updated.maxProb, 0.75);
  assert.equal(updated.baseProb, 0.35);

  __setRuntimeConfigForTest('gacha', null);
  assert.deepEqual(getDarkHandConfig(), def);
});

test('2. alchemy computeAlchemyQualityChances and harvestBatch incorporate fortuneLuckPct and react to overrides', async () => {
  const base = computeAlchemyQualityChances(1, 0);
  assert.equal(base.superiorPct, 10);
  assert.equal(base.cloudPct, 3);

  const boosted = computeAlchemyQualityChances(1, 15);
  assert.ok(boosted.superiorPct > base.superiorPct, `expected superiorPct > ${base.superiorPct}, got ${boosted.superiorPct}`);
  assert.ok(boosted.cloudPct > base.cloudPct, `expected cloudPct > ${base.cloudPct}, got ${boosted.cloudPct}`);
  assert.equal(boosted.superiorPct, 15);
  assert.equal(boosted.cloudPct, 7);

  __setRuntimeConfigForTest('alchemy', {
    superiorPctByLevel: [22, 24, 28, 32, 38],
    cloudPctByLevel: [8, 10, 12, 15, 18],
    fortuneSupMult: 0.5,
    fortuneSupCapPct: 10,
  });
  const overridden = computeAlchemyQualityChances(1, 15);
  assert.equal(overridden.superiorPct, 30);
  assert.equal(overridden.cloudPct, 12);

  // End-to-end harvestBatch check (offline test store): roll = 0.05 fails 3% cloud without fortune, hits 7% cloud with +15% fortune
  __setRuntimeConfigForTest(null);
  const uid = '999999999999920001';
  const now = new Date('2026-12-01T10:00:00Z');
  const todayKey = getVnDateKey(now);
  __resetAlchemyTestStore({ [uid]: { username: 'DanSu', level: 20, linh_thach: 5000 } });
  __setLuckTestStore({
    [uid]: {
      username: 'DanSu',
      linh_thach: 5000,
      fortune: { fortune_date: todayKey, tier_key: 'dai_cat', luck_pct: 15, exp_pct: 10, lt_pct: 10 },
    },
  });
  await startBrew(uid, 'pill_t1', { now });
  const harvestTime = new Date(now.getTime() + 65 * 60000);
  const res = await harvestBatch(uid, { now: harvestTime, rng: () => 0.05 });
  assert.equal(res.success, true);
  assert.match(res.harvest_description || res.description || '', /Đan Vân/);
});

test('3. explorer computeExplorerSurvival respects killPowerRatio & overview text uses dynamic absStoneBaseChance', async () => {
  const defRes = computeExplorerSurvival(500, 1000, {});
  assert.equal(defRes.survivalRate, 0);
  assert.equal(defRes.survivalPct, 0);
  assert.equal(defRes.tooWeak, true);

  __setRuntimeConfigForTest('explorer', { killPowerRatio: 0.40 });
  const liveRes = computeExplorerSurvival(500, 1000, {});
  assert.ok(liveRes.survivalRate > 0, `expected survivalRate > 0, got ${liveRes.survivalRate}`);
  assert.ok(liveRes.survivalPct > 0);
  assert.equal(liveRes.tooWeak, false);

  __setRuntimeConfigForTest('explorer', { absStoneBaseChance: 0.12 });
  const overview = await getExplorerMapBoard();
  assert.doesNotMatch(overview.description, /\*\*0\.5%\*\* .*Thiên Đạo Tuyệt Ấn Thạch/);
  assert.match(overview.description, /\*\*12%\*\* .*Thiên Đạo Tuyệt Ấn Thạch/);

  __setRuntimeConfigForTest('explorer', null);
  assert.equal(computeExplorerSurvival(500, 1000, {}).survivalRate, 0);
});

test('4. bet getBetEpochInfo uses runtime bettingSeconds & cooldownSeconds', () => {
  const def = getBetEpochInfo(200_000);
  assert.equal(def.remainingSec, 10);
  assert.equal(def.bettingRemainingSec, 0);
  assert.equal(def.cooldownRemainingSec, 10);

  __setRuntimeConfigForTest('bet', { bettingSeconds: 120, cooldownSeconds: 60 });
  const live = getBetEpochInfo(200_000);
  assert.equal(live.epoch, 1);
  assert.equal(live.remainingSec, 160);
  assert.equal(live.bettingRemainingSec, 100);
  assert.equal(live.cooldownRemainingSec, 0);
});

test('5. minigames config & slots outcome react to runtime overrides', () => {
  const def = getMinigameConfig();
  assert.equal(def.minBet, 10);
  assert.equal(def.maxBet, 10000);

  __setRuntimeConfigForTest('minigames', { minBet: 50, maxBet: 25000, slotsP1: 0.1, slotsM1: 9.0 });
  const live = getMinigameConfig();
  assert.equal(live.minBet, 50);
  assert.equal(live.maxBet, 25000);

  const slotsRes = evaluateSlotsOutcome(0.05, () => 0.5);
  assert.equal(slotsRes.multiplier, 9.0);
});

test('6. dungeon computeDungeonLtCap reacts to minCpLtCap & maxCpLtCap overrides', () => {
  assert.equal(computeDungeonLtCap(0), 1000);
  assert.equal(computeDungeonLtCap(1_000_000), 4000);

  __setRuntimeConfigForTest('dungeon', { minCpLtCap: 1500, maxCpLtCap: 6000 });
  assert.equal(computeDungeonLtCap(0), 1500);
  assert.equal(computeDungeonLtCap(1_000_000), 6000);
});

test('7. evolution resolveEvolutionLtTier reacts to tier LT & probability overrides', () => {
  const defTier1 = resolveEvolutionLtTier(1);
  assert.equal(defTier1.lt, 1000);
  assert.equal(defTier1.chance, 0.6);

  __setRuntimeConfigForTest('evolution', { tier1Lt: 1500, tier1Prob: 0.75 });
  const liveTier1 = resolveEvolutionLtTier(1);
  assert.equal(liveTier1.lt, 1500);
  assert.equal(liveTier1.chance, 0.75);
});

test('8. luck, stone_cutting, enchant, farm_bond & economy_misc helpers react to runtime overrides', () => {
  const now = new Date('2026-12-01T10:00:00Z');
  const user = { streak: 14, last_daily: now.toISOString() };
  assert.equal(computeDailyStreakLuckPct(user, now), 4);
  assert.equal(computeSpiritIncenseCostLt(0), 800);
  assert.equal(computeDailyLongStreakLtPct(30), 15);

  __setRuntimeConfigForTest('luck', {
    streakLuckStepPct: 5,
    streakLuckCapPct: 60,
    incenseMinFee: 400,
    incenseMaxFee: 500,
  });
  assert.equal(computeDailyStreakLuckPct(user, now), 10);
  assert.equal(computeSpiritIncenseCostLt(0), 500);

  __setRuntimeConfigForTest('economy_misc', {
    dailyLongStreakCapPct: 10,
    towerWinLt: 50,
    towerFuyumiCameoChance: 0.5,
  });
  assert.equal(computeDailyLongStreakLtPct(30), 10);
  assert.equal(shouldSpawnFuyumiTowerCameo(151, () => 0.25), true);
  assert.ok(computeTowerFloorRewardLt(1) > 35);

  __setRuntimeConfigForTest('stone_cutting', {
    supremeCap: 0.2,
    tiers: { common: { price: 250, rerollCost: 45, supreme: 0.15, epic: 0.1, high: 0.1, mid: 0.2, low: 0.3, empty: 0.15 } },
  });
  const commonTier = getEffectiveStoneTier('common');
  assert.equal(commonTier.price, 250);
  assert.equal(commonTier.reroll_cost, 45);
  assert.equal(resolveStoneCutOutcome(commonTier, 'neutral', 1, () => 0.10), 'supreme');

  __setRuntimeConfigForTest('enchant', { upAS: 50, pityStepPct: 10, multS: 80, initS: 100, initD: 0, initC: 0, initB: 0, initA: 0 });
  const quote = getEnchantUpgradeQuote('A', 2);
  assert.equal(quote.effectiveRate, 70);
  assert.equal(getEnchantBonusPct('S'), 80);
  assert.equal(getEnchantMultiplier('S'), 1.8);
  assert.equal(rollDefaultEnchantGrade(() => 0.5), 'S');

  __setRuntimeConfigForTest('farm_bond', { bondAutoFarmTiers: { 5: 0.9, 6: 0.9, 7: 0.9, 8: 0.9, 9: 0.9, 10: 1.0 } });
  const farmCycle = evaluatePetFarmAutoHarvestCycle({ tier: 5, rng: () => 0.5 });
  assert.equal(farmCycle.chancePct, 90);
  assert.equal(farmCycle.success, true);
});
