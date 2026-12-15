import test from 'node:test';
import assert from 'node:assert/strict';

import { BIOMES, REALM_CONSTANTS } from '../../src/data/v28RealmCatalog.js';
import { isWaterFeature, isRoadHex } from '../../src/services/realm/realmWorldEngine.js';
import {
  getTroopBasePaceMinPerHex,
  applyEliteTrainingLv10,
  resolveForestDriftPath,
  getSeasonAndDaylightState,
  computeCargoCompartments,
  resolveFogVisibilityMap,
} from '../../src/services/realm/realmLogisticsEngine.js';
import {
  MAX_UNITS_PER_HEX,
  GENERAL_RADIUS,
  STRATEGIST_RADIUS,
  MARSHAL_RADIUS,
  getCommanderTroopCap,
  createMarch,
  settleArrivedOrBlockedMarches,
} from '../../src/services/realm/realmMarchService.js';

// Verbatim Plan Test 1
test('Training caps at Lv.10 (±10%) for both Troops & Pet Speed, and zig-zag ±60° triggers without Scout', () => {
  assert.equal(applyEliteTrainingLv10('cavalry', 15).paceMinPerHex, 1.8); // capped at Lv.10 (-10%)
  assert.equal(applyEliteTrainingLv10('pet', 10).paceMinPerHex, 1.845);
  assert.equal(applyEliteTrainingLv10('infantry', 10).atkMult, 1.1);

  const straight = [[288, 464], [292, 463], [296, 462], [300, 461], [304, 460], [308, 459], [312, 458], [316, 457]];
  const withoutScout = resolveForestDriftPath(straight, { biomeId: 5, hasScout: false, seed: 42, forceRoll: () => 0.1 });
  const withScout = resolveForestDriftPath(straight, { biomeId: 5, hasScout: true, seed: 42, forceRoll: () => 0.1 });
  assert.equal(withoutScout.driftedSteps > 0, true);
  assert.equal(withScout.driftedSteps, 0);
});

// Verbatim Plan Test 2
test('3 compartments separate food/water/goods, Winter freezes rivers & stops Sea foot marches without negative counts (Review Focus #4)', async () => {
  const winter = getSeasonAndDaylightState(Date.UTC(2026, 11, 11, 14, 0, 0), { seasonOverride: 'winter' });
  assert.equal(winter.season, 'winter');
  assert.equal(winter.riversFrozenPassable, true);

  await assert.rejects(() => createMarch({ citadels: [], units: [{ type: 'infantry', count: 100 }] }, '1', {
    path: [[860, 500]], // Sea hex
    commanderPetType: 'man_da_la_linh_thu',
    useLinhChu: false,
  }), /SEA_IMPASSABLE_WITHOUT_LINH_CHU/);

  const cargo = computeCargoCompartments(100, [{ id: 'ref_thit_muoi', tons: 140 }], 1, false);
  assert.equal(cargo.wagonCount, 1); // 100 base + 1 wagon needed for 140 tons
  assert.equal(cargo.speedPenaltyPct, 3);
  const starved = await settleArrivedOrBlockedMarches({}, {
    unit_count: 100, food_days_left: 0, water_days_left: 0, eat_trade_goods_if_starving: false, elapsed_hours_starved: 48,
  }, Date.UTC(2026, 11, 14, 4, 0, 0), { seasonOverride: 'summer' });
  assert.equal(starved.survivingUnits >= 0, true);
});

test('All troop base paces, Lv.10 clamping, and Pet vs Troop training multipliers are exact', () => {
  assert.equal(getTroopBasePaceMinPerHex('cavalry'), 2.0);
  assert.equal(getTroopBasePaceMinPerHex('pet'), 2.05);
  assert.equal(getTroopBasePaceMinPerHex('scout'), 2.5);
  assert.equal(getTroopBasePaceMinPerHex('infantry'), 3.0);
  assert.equal(getTroopBasePaceMinPerHex('archer'), 3.0);
  assert.equal(getTroopBasePaceMinPerHex('shield'), 5.0);
  assert.equal(getTroopBasePaceMinPerHex('mage'), 5.0);
  assert.equal(getTroopBasePaceMinPerHex('beast_tamer'), 5.0);
  assert.equal(getTroopBasePaceMinPerHex('siege'), 5.0);
  assert.equal(getTroopBasePaceMinPerHex('worker'), 5.0);
  assert.throws(() => getTroopBasePaceMinPerHex('dragon_rider'), /UNKNOWN_UNIT_TYPE/);

  const neg = applyEliteTrainingLv10('scout', -3);
  assert.equal(neg.level, 0);
  assert.equal(neg.paceMinPerHex, 2.5);
  assert.equal(neg.atkMult, 1);

  const petMax = applyEliteTrainingLv10('pet', 99);
  assert.equal(petMax.level, 10);
  assert.equal(petMax.paceMinPerHex, 1.845);
  assert.equal(petMax.atkMult, 1);
  assert.equal(petMax.defMult, 1);
  assert.equal(petMax.foodMult, 1);
  assert.equal(petMax.waterMult, 1);

  const infMax = applyEliteTrainingLv10('infantry', 10);
  assert.equal(infMax.atkMult, 1.1);
  assert.equal(infMax.defMult, 1.1);
  assert.equal(infMax.foodMult, 0.9);
  assert.equal(infMax.waterMult, 0.9);
});

test('Fox Forest (Biome 6) Mage/Scout bypass vs unguided drift and road protection', () => {
  const foxPath = [[190, 540], [192, 540], [194, 540], [196, 540], [198, 540], [200, 540]];
  const unguided = resolveForestDriftPath(foxPath, {
    biomeId: 6,
    hasScout: false,
    hasMage: false,
    respectRoads: false,
    forceRoll: () => 0.15,
  });
  assert.ok(unguided.driftedSteps >= 1);
  assert.ok(unguided.extraHexes >= 2 * unguided.driftedSteps);
  assert.ok(unguided.extraEtaMinutes > 0);
  assert.ok(unguided.foodPenaltyMult > 1);
  assert.ok(unguided.waterPenaltyMult > 1);
  assert.ok(unguided.resolvedPath.length > foxPath.length);

  const withMage = resolveForestDriftPath(foxPath, {
    biomeId: 6,
    hasScout: false,
    hasMage: true,
    respectRoads: false,
    forceRoll: () => 0.05,
  });
  assert.equal(withMage.driftedSteps, 0);
  assert.equal(withMage.extraHexes, 0);
  assert.equal(withMage.foodPenaltyMult, 1);
  assert.equal(withMage.waterPenaltyMult, 1);

  const withScout = resolveForestDriftPath(foxPath, {
    biomeId: 6,
    hasScout: true,
    hasMage: false,
    respectRoads: false,
    forceRoll: () => 0.05,
  });
  assert.equal(withScout.driftedSteps, 0);

  // Real Quan Dao road coordinates through Biomes 5 & 6 protect unguided troops when respectRoads=true
  const roadThroughForest = [[299, 457], [275, 478], [250, 500], [225, 522], [196, 547]];
  assert.ok(roadThroughForest.every(([q, r]) => isRoadHex(q, r)));
  const protectedByRoad = resolveForestDriftPath(roadThroughForest, {
    biomeId: 6,
    hasScout: false,
    hasMage: false,
    respectRoads: true,
    forceRoll: () => 0.01,
  });
  assert.equal(protectedByRoad.driftedSteps, 0);
  assert.equal(protectedByRoad.extraHexes, 0);
});

test('UTC+7 Day/Night clock and 4-season cycle (Winter freezes rivers, 0% crops, 0.3x spoilage)', () => {
  const seasonStart = Date.UTC(2026, 11, 1, 0, 0, 0);

  // Day UTC+7: 10:00 UTC+7 === 03:00 UTC
  const dayState = getSeasonAndDaylightState(Date.UTC(2026, 11, 1, 3, 0, 0), { seasonStartedAt: seasonStart });
  assert.equal(dayState.hourUtc7, 10);
  assert.equal(dayState.isDay, true);
  assert.equal(dayState.isNight, false);
  assert.equal(dayState.campDefBonusPct, 0);
  assert.equal(dayState.unCampedFatiguePct, 0);
  assert.equal(dayState.nightVisionPenaltyPct, 0);
  assert.equal(dayState.season, 'spring');
  assert.equal(dayState.cropYieldMult, 1.15);

  // Night UTC+7: 23:00 UTC+7 === 16:00 UTC
  const nightState = getSeasonAndDaylightState(Date.UTC(2026, 11, 5, 16, 0, 0), { seasonStartedAt: seasonStart });
  assert.equal(nightState.hourUtc7, 23);
  assert.equal(nightState.isDay, false);
  assert.equal(nightState.isNight, true);
  assert.equal(nightState.campDefBonusPct, 25);
  assert.equal(nightState.unCampedFatiguePct, 20);
  assert.equal(nightState.nightVisionPenaltyPct, 35);
  assert.equal(nightState.season, 'summer');
  assert.equal(nightState.waterDrainMult, 1.2);
  assert.equal(nightState.foodSpoilageMult, 1.35);

  const autumnState = getSeasonAndDaylightState(seasonStart + 9 * 86_400_000, { seasonStartedAt: seasonStart });
  assert.equal(autumnState.season, 'autumn');
  assert.equal(autumnState.cropYieldMult, 1.25);
  assert.equal(autumnState.riversFrozenPassable, false);

  const winterState = getSeasonAndDaylightState(seasonStart + 13 * 86_400_000, { seasonStartedAt: seasonStart });
  assert.equal(winterState.season, 'winter');
  assert.equal(winterState.riversFrozenPassable, true);
  assert.equal(winterState.seaPassableOnFoot, false);
  assert.equal(winterState.cropYieldMult, 0);
  assert.equal(winterState.foodSpoilageMult, 0.3);
  assert.equal(winterState.winterWarmthFoodMult, 1.25);
});

test('Winter frozen river passability vs summer block vs Sea ALWAYS blocked without Linh Chu', async () => {
  // Find a deterministic river tile that is NOT on a road
  let riverHex = null;
  for (let r = 160; r <= 300 && !riverHex; r += 1) {
    for (let q = 400; q <= 460 && !riverHex; q += 1) {
      if (isWaterFeature(q, r, 20261214) === 'river' && !isRoadHex(q, r)) {
        riverHex = [q, r];
      }
    }
  }
  assert.ok(riverHex, 'expected at least one off-road river hex');

  // Summer blocks foot march over river without bridge or Linh Chu
  await assert.rejects(() => createMarch({ citadels: [], marches: [] }, 'u1', {
    path: [[riverHex[0] - 1, riverHex[1]], riverHex],
    units: [{ type: 'infantry', count: 100 }],
    seasonOverride: 'summer',
    useLinhChu: false,
    hasBridge: false,
  }), /WATER_IMPASSABLE_WITHOUT_BRIDGE_OR_BOAT/);

  // Summer allows with bridge or Linh Chu
  const bridged = await createMarch({ citadels: [], marches: [] }, 'u1', {
    path: [[riverHex[0] - 1, riverHex[1]], riverHex],
    units: [{ type: 'infantry', count: 100 }],
    seasonOverride: 'summer',
    hasBridge: true,
  });
  assert.equal(bridged.march.status, 'marching');

  // Winter freezes rivers so foot march passes without bridge/Linh Chu
  const frozenRiver = await createMarch({ citadels: [], marches: [] }, 'u1', {
    path: [[riverHex[0] - 1, riverHex[1]], riverHex],
    units: [{ type: 'infantry', count: 100 }],
    seasonOverride: 'winter',
    useLinhChu: false,
    hasBridge: false,
  });
  assert.equal(frozenRiver.seasonState.riversFrozenPassable, true);
  assert.equal(frozenRiver.march.status, 'marching');

  // Sea STILL blocked in Winter without Linh Chu!
  await assert.rejects(() => createMarch({ citadels: [], marches: [] }, 'u1', {
    path: [[860, 500]],
    units: [{ type: 'infantry', count: 100 }],
    seasonOverride: 'winter',
    useLinhChu: false,
    hasBridge: true,
  }), /SEA_IMPASSABLE_WITHOUT_LINH_CHU/);

  // Sea succeeds with Linh Chu!
  const naval = await createMarch({ citadels: [], marches: [] }, 'u1', {
    path: [[858, 500], [860, 500]],
    units: [{ type: 'infantry', count: 100 }],
    seasonOverride: 'winter',
    useLinhChu: true,
  });
  assert.equal(naval.logistics.isRiverBoat, true);
  assert.equal(naval.logistics.speedMultiplier, 2.0);
  assert.equal(naval.logistics.goodsCapacityTons, 500);
});

test('3-layer Fog visibility: Capital + 20 Trade Cities + Quan Đạo always Layer 2; explored Layer 1; unexplored Layer 0 silhouette', () => {
  const capitalTile = { q: REALM_CONSTANTS.CAPITAL_Q, r: REALM_CONSTANTS.CAPITAL_R };
  const tradeCity10 = { q: BIOMES[10].cx, r: BIOMES[10].cy };
  const roadTile = { q: 412, r: 488 }; // Trade road node
  const citadelLiveTile = { q: 298, r: 560 }; // Within aura 8 of (296, 558)
  const exploredTile = { q: 120, r: 700 };
  const unknownTile = { q: 50, r: 50 };

  const fog = resolveFogVisibilityMap({
    citadels: [{ center_q: 296, center_r: 558, level: 1, aura_radius: 8 }],
    watchtowers: [],
    marches: [],
    exploredSet: new Set(['120,700']),
  }, [capitalTile, tradeCity10, roadTile, citadelLiveTile, exploredTile, unknownTile], {
    isNight: false,
  });

  assert.equal(fog.length, 6);
  assert.equal(fog[0].layer, 2); // Capital
  assert.equal(fog[1].layer, 2); // Regional Trade City #10
  assert.equal(fog[2].layer, 2); // Quan Đạo Road
  assert.equal(fog[3].layer, 2); // Citadel live vision
  assert.equal(fog[4].layer, 1); // Explored
  assert.equal(fog[4].revealedDetails, true);
  assert.equal(fog[4].liveUnitsVisible, false);
  assert.equal(fog[5].layer, 0); // Unexplored silhouette
  assert.equal(fog[5].revealedDetails, false);
  assert.equal(typeof fog[5].biomeId, 'number');
  assert.equal(fog[5].hasMine, undefined);

  // Night -35% vs Biome 6 -2 (unless Mage) vs Biome 15 night immunity
  const foxDark = resolveFogVisibilityMap({
    marches: [{ cur_q: 196, cur_r: 547, baseVision: 4, hasMage: false }],
  }, [{ q: 199, r: 547, biomeId: 6 }], { isNight: false });
  assert.equal(foxDark[0].layer, 0); // 4 - 2 = 2 < distance 3

  const foxMage = resolveFogVisibilityMap({
    marches: [{ cur_q: 196, cur_r: 547, baseVision: 4, hasMage: true }],
  }, [{ q: 199, r: 547, biomeId: 6 }], { isNight: false });
  assert.equal(foxMage[0].layer, 2); // Mage negates -2 fog penalty -> distance 3 <= 4

  const biome15Night = resolveFogVisibilityMap({
    marches: [{ cur_q: 750, cur_r: 720, baseVision: 4 }],
  }, [{ q: 754, r: 720, biomeId: 15 }], { isNight: true });
  assert.equal(biome15Night[0].layer, 2); // Biome 15 immune to -35% night penalty

  const biome1Plains = resolveFogVisibilityMap({
    marches: [{ cur_q: 318, cur_r: 560, baseVision: 4 }],
  }, [{ q: 324, r: 560, biomeId: 1 }], { isNight: false });
  assert.equal(biome1Plains[0].layer, 2); // Biome 1 adds +2 vision (4 + 2 = 6 >= distance 6)
});

test('Commander cap (200..800), 100/hex stack locking, and 12/15/24 command radius enforcement', async () => {
  assert.equal(MAX_UNITS_PER_HEX, 100);
  assert.equal(GENERAL_RADIUS, 12);
  assert.equal(STRATEGIST_RADIUS, 15);
  assert.equal(MARSHAL_RADIUS, 24);

  assert.equal(getCommanderTroopCap('common'), 200);
  assert.equal(getCommanderTroopCap('linh_pham'), 200);
  assert.equal(getCommanderTroopCap('hoa_thach_nham_nham'), 200);
  assert.equal(getCommanderTroopCap('rare'), 300);
  assert.equal(getCommanderTroopCap('linh_thu'), 300);
  assert.equal(getCommanderTroopCap('bang_tuyet_ho'), 300);
  assert.equal(getCommanderTroopCap('epic'), 400);
  assert.equal(getCommanderTroopCap('man_da_la_linh_thu'), 400); // PET_BY_TYPE lookup
  assert.equal(getCommanderTroopCap('mythic'), 500);
  assert.equal(getCommanderTroopCap('chu_tuoc_au_dieu'), 500);
  assert.equal(getCommanderTroopCap('unique'), 600);
  assert.equal(getCommanderTroopCap('toi_thuong'), 600);
  assert.equal(getCommanderTroopCap('hon_don_chi_to_long'), 600);
  assert.equal(getCommanderTroopCap('cuu_vi_hong_ho'), 600);
  assert.equal(getCommanderTroopCap('chan_than'), 700);
  assert.equal(getCommanderTroopCap('evolved'), 700);
  assert.equal(getCommanderTroopCap({ is_evolved: true }), 700);
  assert.equal(getCommanderTroopCap('hon_nguyen'), 800);
  assert.equal(getCommanderTroopCap('mythic_supreme'), 800);
  assert.equal(getCommanderTroopCap({ is_hon_nguyen: true }), 800);

  // Exceeds commander cap
  await assert.rejects(() => createMarch({ citadels: [], marches: [] }, 'u1', {
    path: [[296, 558], [297, 558]],
    units: [{ type: 'infantry', count: 250 }],
    commanderPetType: 'common',
  }), /EXCEEDS_COMMANDER_TROOP_CAP/);

  // Explicit stack > 100 rejected
  await assert.rejects(() => createMarch({ citadels: [], marches: [] }, 'u1', {
    path: [[296, 558], [297, 558]],
    stacks: [{ type: 'infantry', count: 120 }],
    commanderPetType: 'epic',
  }), /EXCEEDS_HEX_STACK_CAP/);

  // 250 troops under rare (300 cap) splits into locked-formation stacks <= 100 + 1 General/hex
  const locked = await createMarch({ citadels: [], marches: [] }, 'u1', {
    path: [[296, 558], [298, 558]],
    units: [{ type: 'infantry', count: 250 }],
    commanderPetType: 'rare',
  });
  assert.deepEqual(locked.stacks.map((s) => s.count), [100, 100, 50]);
  assert.ok(locked.stacks.every((s) => s.generalSlot === 1 && s.formationLocked === true));

  // Radius enforcement: 12 general vs 15 strategist vs 24 marshal
  await assert.rejects(() => createMarch({ citadels: [], marches: [] }, 'u1', {
    path: [[296, 558], [309, 558]], // distance 13
    units: [{ type: 'infantry', count: 100 }],
    generalOrigin: { q: 296, r: 558 },
    isStrategist: false,
  }), /EXCEEDS_COMMAND_RADIUS/);

  const stratOk = await createMarch({ citadels: [], marches: [] }, 'u1', {
    path: [[296, 558], [311, 558]], // distance 15
    units: [{ type: 'infantry', count: 100 }],
    generalOrigin: { q: 296, r: 558 },
    isStrategist: true,
  });
  assert.equal(stratOk.march.status, 'marching');

  await assert.rejects(() => createMarch({ citadels: [], marches: [] }, 'u1', {
    path: [[296, 558], [321, 558]], // distance 25 > 24
    units: [{ type: 'infantry', count: 100 }],
    marshalOrigin: { q: 296, r: 558 },
  }), /EXCEEDS_COMMAND_RADIUS/);
});

test('Stone-road 15% wheel breakdown (15m pause), Linh Chu 5x goods, and eat_trade_goods_if_starving protection', async () => {
  const cartRisk = computeCargoCompartments(100, [{ id: 'ref_17_thep_tinh_luyen', tons: 250 }], 2, false, { onQuanDao: false });
  assert.equal(cartRisk.wagonCount, 2);
  assert.equal(cartRisk.speedPenaltyPct, 6);
  assert.equal(cartRisk.stoneRoadWheelBreakChance, 0.15);
  assert.equal(cartRisk.wheelRepairMinutes, 15);
  assert.equal(cartRisk.requiredWagons, 2);
  assert.equal(cartRisk.overloaded, false);

  const camelSafe = computeCargoCompartments(100, [{ id: 'ref_17_thep_tinh_luyen', tons: 250 }], 2, false, { isDesertCamel: true });
  assert.equal(camelSafe.stoneRoadWheelBreakChance, 0);

  const boatCargo = computeCargoCompartments(100, [{ id: 'ref_01_luong_kho', tons: 450 }], 3, true);
  assert.equal(boatCargo.wagonCount, 0);
  assert.equal(boatCargo.goodsCapacityTons, 500);
  assert.equal(boatCargo.speedMultiplier, 2.0);
  assert.equal(boatCargo.speedPenaltyPct, 0);
  assert.equal(boatCargo.edibleGoodsTons, 450);

  // Eat edible trade goods prevents starvation (deterministic fixed timestamp & summer override)
  const fixedNow = Date.UTC(2026, 11, 14, 4, 0, 0);
  const fedByCargo = await settleArrivedOrBlockedMarches({}, {
    unit_count: 100,
    food_days_left: 0,
    water_days_left: 2,
    eat_trade_goods_if_starving: true,
    elapsed_hours_starved: 24,
    goods_list: [{ id: 'ref_01_luong_kho', tons: 40 }],
  }, fixedNow, { seasonOverride: 'summer' });
  assert.equal(fedByCargo.survivingUnits, 100);
  assert.ok(fedByCargo.consumedEdibleTons > 0);
  assert.ok(fedByCargo.goodsList[0].tons < 40);
  assert.equal(fedByCargo.march.cargo_json.totalGoodsTons, fedByCargo.goodsList[0].tons);
  assert.equal(fedByCargo.march.cargo_json.edibleGoodsTons, fedByCargo.goodsList[0].tons);

  // Tiny <3-troop squad scales food demand proportionally (2 units => 2/3 ton/day)
  const tinySquadFed = await settleArrivedOrBlockedMarches({}, {
    unit_count: 2,
    food_days_left: 0,
    water_days_left: 2,
    eat_trade_goods_if_starving: true,
    elapsed_hours_starved: 24,
    goods_list: [{ id: 'ref_01_luong_kho', tons: 1 }],
  }, fixedNow, { seasonOverride: 'spring' });
  assert.equal(tinySquadFed.survivingUnits, 2);
  assert.equal(tinySquadFed.consumedEdibleTons, 0.6667);
  assert.equal(tinySquadFed.march.cargo_json.totalGoodsTons, 0.3333);

  // Non-edible goods (steel) cannot be eaten even if toggle is true
  const steelStarved = await settleArrivedOrBlockedMarches({}, {
    unit_count: 100,
    food_days_left: 0,
    water_days_left: 2,
    eat_trade_goods_if_starving: true,
    elapsed_hours_starved: 48,
    goods_list: [{ id: 'ref_17_thep_tinh_luyen', tons: 80 }],
  }, fixedNow, { seasonOverride: 'summer' });
  assert.equal(steelStarved.consumedEdibleTons, 0);
  assert.ok(steelStarved.survivingUnits < 100);
  assert.ok(steelStarved.survivingUnits >= 0);

  // Toggle false -> starves and never goes negative even after 5000h
  const extremeStarved = await settleArrivedOrBlockedMarches({}, {
    unit_count: 100,
    food_days_left: 0,
    water_days_left: 0,
    eat_trade_goods_if_starving: false,
    elapsed_hours_starved: 5000,
    goods_list: [{ id: 'ref_01_luong_kho', tons: 100 }],
  }, fixedNow, { seasonOverride: 'summer' });
  assert.equal(extremeStarved.survivingUnits, 0);
  assert.equal(extremeStarved.foodDaysLeft, 0);
  assert.equal(extremeStarved.waterDaysLeft, 0);

  // Wheel broken adds 15m delay once (idempotent on subsequent settlement)
  const t0 = Date.UTC(2026, 11, 14, 4, 0, 0);
  const wheelBrokenSettle = await settleArrivedOrBlockedMarches({}, {
    unit_count: 100,
    from_q: 296,
    from_r: 558,
    to_q: 300,
    to_r: 558,
    started_at: new Date(t0).toISOString(),
    eta_at: new Date(t0 + 600_000).toISOString(),
    food_days_left: 3,
    water_days_left: 2,
    wheelBroken: true,
  }, t0 + 600_000, { seasonOverride: 'spring' });
  assert.equal(wheelBrokenSettle.wheelRepairDelayMinutes, 15);
  assert.equal(wheelBrokenSettle.arrived, false);
  assert.equal(wheelBrokenSettle.status, 'repairing');
  assert.equal(Date.parse(wheelBrokenSettle.eta_at), t0 + 600_000 + 15 * 60_000);

  const afterRepairSettle = await settleArrivedOrBlockedMarches({}, wheelBrokenSettle.march, t0 + 600_000 + 15 * 60_000, { seasonOverride: 'spring' });
  assert.equal(afterRepairSettle.wheelRepairDelayMinutes, 0);
  assert.equal(afterRepairSettle.arrived, true);
  assert.equal(afterRepairSettle.status, 'arrived');
  assert.ok(afterRepairSettle.foodDaysLeft < wheelBrokenSettle.foodDaysLeft);
  assert.ok(afterRepairSettle.waterDaysLeft < wheelBrokenSettle.waterDaysLeft);
});

test('Mock PG tx.query round-trip bindings for createMarch and settleArrivedOrBlockedMarches', async () => {
  const queries = [];
  const t0 = Date.UTC(2026, 11, 14, 5, 0, 0);
  const pgTx = {
    async query(rawSql, params) {
      const sql = rawSql.replace(/\s+/g, ' ').trim();
      queries.push({ sql, params });
      if (/FROM realm\.seasons/i.test(sql)) {
        return { rows: [{ season_id: 's1', grid_size: 900, seed: 20261214 }] };
      }
      if (/FROM realm\.citadels/i.test(sql)) {
        return { rows: [{ citadel_id: 'cit_s1_u1', season_id: 's1', player_id: 's1:u1', center_q: 296, center_r: 558 }] };
      }
      if (/INSERT INTO realm\.marches/i.test(sql)) {
        return {
          rows: [{
            march_id: params[0],
            season_id: params[1],
            player_id: params[2],
            citadel_id: params[3],
            mission_type: params[4],
            status: 'marching',
            from_q: params[5],
            from_r: params[6],
            to_q: params[7],
            to_r: params[8],
            cur_q: params[9],
            cur_r: params[10],
            units_json: JSON.parse(params[11]),
            cargo_json: JSON.parse(params[12]),
            carts_count: params[13],
            has_scout: params[14],
            has_mage: params[15],
            pace_min_per_hex: params[16],
            started_at: params[17],
            eta_at: params[18],
          }],
        };
      }
      if (/UPDATE realm\.marches/i.test(sql)) {
        return {
          rows: [{
            march_id: params[6],
            status: params[0],
            cur_q: params[1],
            cur_r: params[2],
            units_json: JSON.parse(params[3]),
            cargo_json: JSON.parse(params[4]),
            eta_at: params[5],
          }],
        };
      }
      return { rows: [] };
    },
  };

  const created = await createMarch(pgTx, 'u1', {
    seasonId: 's1',
    path: [[296, 558], [298, 558], [300, 558]],
    units: [{ type: 'cavalry', count: 150, trainLevel: 10 }],
    commanderPetType: 'man_da_la_linh_thu',
    goodsList: [{ id: 'ref_01_luong_kho', tons: 120 }],
    wagonsCount: 1,
    hasScout: true,
  }, t0);

  assert.equal(created.march.season_id, 's1');
  assert.equal(created.march.citadel_id, 'cit_s1_u1');
  assert.equal(created.march.carts_count, 1);
  assert.equal(created.march.has_scout, true);
  assert.ok(queries.some((q) => /INSERT INTO realm\.marches/i.test(q.sql)));

  const settled = await settleArrivedOrBlockedMarches(
    pgTx,
    created.march,
    Date.parse(created.march.eta_at) + 60_000,
  );
  assert.equal(settled.arrived, true);
  assert.equal(settled.status, 'arrived');
  assert.equal(settled.cur_q, 300);
  assert.equal(settled.cur_r, 558);
  assert.equal(settled.survivingUnits, 150);
  assert.ok(queries.some((q) => /UPDATE realm\.marches/i.test(q.sql)));
});

test('Review fixes: multi-step idempotent march settlement, custom realm.seasons drift forwarding, and malformed vision/cap guards', async () => {
  // 1. Multi-step incremental drain (T+2h then T+4h) matches single-shot T+4h with zero double-counting, and post-arrival is a strict no-op
  const t0 = Date.UTC(2026, 11, 14, 2, 0, 0);
  const fourHoursMs = 4 * 3_600_000;
  const twoHoursMs = 2 * 3_600_000;

  const queries = [];
  const pgTx = {
    async query(rawSql, params) {
      const sql = rawSql.replace(/\s+/g, ' ').trim();
      queries.push({ sql, params });
      if (/UPDATE realm\.marches/i.test(sql)) {
        return {
          rows: [{
            march_id: params[6],
            from_q: 296,
            from_r: 558,
            to_q: 320,
            to_r: 558,
            started_at: new Date(t0).toISOString(),
            status: params[0],
            cur_q: params[1],
            cur_r: params[2],
            units_json: JSON.parse(params[3]),
            cargo_json: JSON.parse(params[4]),
            eta_at: params[5],
          }],
        };
      }
      return { rows: [] };
    },
  };

  const baseMarch = {
    march_id: 'm_idemp_1',
    status: 'marching',
    from_q: 296,
    from_r: 558,
    to_q: 320,
    to_r: 558,
    started_at: new Date(t0).toISOString(),
    eta_at: new Date(t0 + fourHoursMs).toISOString(),
    units_json: { totalUnits: 100, avgFoodMult: 1, avgWaterMult: 1 },
    cargo_json: {
      foodDaysLeft: 3,
      waterDaysLeft: 2,
      goodsList: [{ id: 'ref_01_luong_kho', tons: 50 }],
      totalGoodsTons: 50,
      edibleGoodsTons: 50,
      lastSettledAt: new Date(t0).toISOString(),
    },
  };

  const singleShot = await settleArrivedOrBlockedMarches({}, baseMarch, t0 + fourHoursMs, { seasonOverride: 'spring' });
  const step1 = await settleArrivedOrBlockedMarches(pgTx, baseMarch, t0 + twoHoursMs, { seasonOverride: 'spring' });
  assert.equal(step1.status, 'marching');
  assert.equal(step1.arrived, false);
  assert.equal(step1.march.cargo_json.lastSettledAt, new Date(t0 + twoHoursMs).toISOString());

  const step2 = await settleArrivedOrBlockedMarches(pgTx, step1.march, t0 + fourHoursMs, { seasonOverride: 'spring' });
  assert.equal(step2.status, 'arrived');
  assert.equal(step2.arrived, true);
  assert.ok(Math.abs(step2.foodDaysLeft - singleShot.foodDaysLeft) < 1e-9);
  assert.ok(Math.abs(step2.waterDaysLeft - singleShot.waterDaysLeft) < 1e-9);
  assert.equal(step2.march.cargo_json.lastSettledAt, new Date(t0 + fourHoursMs).toISOString());

  // Post-arrival repeated call MUST be a pure no-op (zero UPDATE query)
  const queriesBeforeRepeat = queries.length;
  const repeat = await settleArrivedOrBlockedMarches(pgTx, step2.march, t0 + fourHoursMs + 7_200_000, { seasonOverride: 'spring' });
  assert.equal(queries.length, queriesBeforeRepeat);
  assert.equal(repeat.status, 'arrived');
  assert.equal(repeat.starvedLosses, 0);
  assert.equal(repeat.consumedEdibleTons, 0);
  assert.equal(repeat.wheelRepairDelayMinutes, 0);
  assert.equal(repeat.survivingUnits, 100);
  assert.equal(repeat.foodDaysLeft, step2.foodDaysLeft);
  assert.equal(repeat.waterDaysLeft, step2.waterDaysLeft);

  // 2. PG createMarch loads custom realm.seasons (grid_size=1200, seed) and forwards it to resolveForestDriftPath
  // Find a Biome 5 step in 1200x1200 where seed=777 triggers drift (hash2 < 0.30) while default seed=20261214 does NOT
  const customPgTx = {
    async query(rawSql, params) {
      const sql = rawSql.replace(/\s+/g, ' ').trim();
      if (/FROM realm\.seasons/i.test(sql)) {
        return {
          rows: [{
            season_id: 's_1200',
            grid_size: 1200,
            seed: 777,
            capital_q: 600,
            capital_r: 600,
            capital_radius: 7,
            no_base_half: 125,
          }],
        };
      }
      if (/FROM realm\.citadels/i.test(sql)) {
        return { rows: [{ citadel_id: 'cit_s_1200', season_id: 's_1200', player_id: 's_1200:u1', center_q: 400, center_r: 610 }] };
      }
      if (/INSERT INTO realm\.marches/i.test(sql)) {
        return {
          rows: [{
            march_id: params[0],
            season_id: params[1],
            player_id: params[2],
            citadel_id: params[3],
            status: 'marching',
            units_json: JSON.parse(params[11]),
            cargo_json: JSON.parse(params[12]),
          }],
        };
      }
      return { rows: [] };
    },
  };

  // In grid_size=1200, Biome 5 (cx=299, cy=457 scaled by 1200/900 = 4/3 => ~399, ~609) has unguided forest around (399, 609)
  // Step 3 (index 2) is evaluated with hash2(q, r, 777); verify drift with custom season seed & grid bounds > 900
  const customSeasonPath = [[950, 950], [951, 950], [952, 950]];
  const customDrift = await createMarch(customPgTx, 'u1', {
    seasonId: 's_1200',
    path: customSeasonPath,
    units: [{ type: 'infantry', count: 50 }],
    biomeId: 5,
    respectRoads: false,
    forceRoll: () => 0.1,
  }, t0);
  // In default 900x900, step [952, 950] would fail out-of-bounds detour pick; with grid_size=1200 forwarded, detour succeeds!
  assert.ok(customDrift.drift.driftedSteps >= 1);
  assert.ok(customDrift.drift.resolvedPath.some((p) => p.isDetour && p.q >= 900 && p.r >= 900));

  // Verify custom seed from realm.seasons drives hash2 when forceRoll is omitted
  const driftSeed777 = resolveForestDriftPath(
    [[396, 610], [397, 610], [398, 610], [399, 610], [400, 610], [401, 610]],
    { gridSize: 1200, seasonSeed: 777, capitalQ: 600, capitalR: 600, biomeId: 5, respectRoads: false },
  );
  const pgAutoSeed = await createMarch(customPgTx, 'u1', {
    seasonId: 's_1200',
    path: [[396, 610], [397, 610], [398, 610], [399, 610], [400, 610], [401, 610]],
    units: [{ type: 'infantry', count: 50 }],
    biomeId: 5,
    respectRoads: false,
  }, t0);
  assert.deepEqual(pgAutoSeed.drift.driftEvents, driftSeed777.driftEvents);

  // 3. Invalid commanderCap throws INVALID_COMMANDER_CAP
  await assert.rejects(() => createMarch({ citadels: [] }, 'u1', {
    path: [[296, 558], [297, 558]],
    units: [{ type: 'infantry', count: 10 }],
    commanderCap: -5,
  }), /INVALID_COMMANDER_CAP/);
  await assert.rejects(() => createMarch({ citadels: [] }, 'u1', {
    path: [[296, 558], [297, 558]],
    units: [{ type: 'infantry', count: 10 }],
    commanderCap: 'invalid',
  }), /INVALID_COMMANDER_CAP/);

  // 4. Malformed viewerState coordinates in resolveFogVisibilityMap are safely ignored without crashing or NaN leaks
  const safeFog = resolveFogVisibilityMap({
    citadels: [{ center_q: NaN, center_r: 500 }, { center_q: '', center_r: '' }],
    watchtowers: [{ q: 'bad', r: 100 }],
    marches: [{ cur_q: 296, cur_r: 558, baseVision: 'bad' }],
  }, [{ q: 298, r: 558 }], { isNight: false });
  assert.equal(safeFog[0].layer, 2); // falls back baseVision to 4 => covers distance 2
});

test('Neon XHigh regressions: stack cap <=100 remainder, flat-row chaining, clock skew, Linh Chu land pace, wheel edibility, biomeId null, and retreating status', async () => {
  const t0 = Date.UTC(2026, 11, 14, 2, 0, 0);

  // 1. scaleStacksProportionally strictly respects MAX_UNITS_PER_HEX (100) via largest remainder
  const stack300To299 = await settleArrivedOrBlockedMarches({}, {
    status: 'marching',
    units_json: {
      totalUnits: 300,
      stacks: [{ count: 100 }, { count: 100 }, { count: 100 }],
    },
    cargo_json: { foodDaysLeft: 2, waterDaysLeft: 0 },
    elapsed_hours_dehydrated: 0.25, // 300 * 0.25 * 0.02 = 1.5 -> floor 1 loss => 299 survivors
  }, t0, { seasonOverride: 'spring' });
  assert.equal(stack300To299.survivingUnits, 299);
  assert.equal(stack300To299.march.units_json.stacks.reduce((s, st) => s + st.count, 0), 299);
  assert.ok(stack300To299.march.units_json.stacks.every((st) => st.count <= 100));

  const stack800To799 = await settleArrivedOrBlockedMarches({}, {
    status: 'marching',
    units_json: {
      totalUnits: 800,
      stacks: Array.from({ length: 8 }, () => ({ count: 100 })),
    },
    cargo_json: { foodDaysLeft: 0, waterDaysLeft: 2 },
    elapsed_hours_starved: 0.125, // 800 * 0.125 * 0.01 = 1 loss => 799 survivors
  }, t0, { seasonOverride: 'spring' });
  assert.equal(stack800To799.survivingUnits, 799);
  assert.equal(stack800To799.march.units_json.stacks.reduce((s, st) => s + st.count, 0), 799);
  assert.ok(stack800To799.march.units_json.stacks.every((st) => st.count <= 100));

  // Equal 8-stack 800 -> 719 uses +1 Hamilton remainder across stacks (never dumps +7 on stack 0)
  const stack800To719 = await settleArrivedOrBlockedMarches({}, {
    status: 'marching',
    units_json: {
      totalUnits: 800,
      stacks: Array.from({ length: 8 }, () => ({ count: 100 })),
    },
    cargo_json: { foodDaysLeft: 0, waterDaysLeft: 2 },
    elapsed_hours_starved: 10.125, // 800 * 0.10125 = 81 losses => 719 survivors
  }, t0, { seasonOverride: 'spring' });
  assert.equal(stack800To719.survivingUnits, 719);
  assert.deepEqual(
    stack800To719.march.units_json.stacks.map((s) => s.count),
    [90, 90, 90, 90, 90, 90, 90, 89],
  );

  // Mixed [cavalry: 10, 7x infantry: 100] (710 -> 354) keeps cavalry at 5 (never 10) and infantry in [49, 50]
  const mixed710To354 = await settleArrivedOrBlockedMarches({}, {
    status: 'marching',
    units_json: {
      totalUnits: 710,
      stacks: [
        { unitType: 'cavalry', count: 10 },
        ...Array.from({ length: 7 }, () => ({ unitType: 'infantry', count: 100 })),
      ],
    },
    cargo_json: { foodDaysLeft: 0, waterDaysLeft: 2 },
    elapsed_hours_starved: 50.141, // floor(710 * 0.50141) = floor(356.0011) = 356 losses => 354 survivors
  }, t0, { seasonOverride: 'spring' });
  assert.equal(mixed710To354.survivingUnits, 354);
  const mixedCounts = mixed710To354.march.units_json.stacks.map((s) => s.count);
  assert.equal(mixedCounts[0], 5);
  assert.deepEqual(mixedCounts.slice(1), [50, 50, 50, 50, 50, 50, 49]);

  // 2. Chained flat-row settlement never resurrects starved soldiers or resets flat fields
  const wiped1 = await settleArrivedOrBlockedMarches({}, {
    unit_count: 100,
    food_days_left: 0,
    water_days_left: 0,
    eat_trade_goods_if_starving: false,
    elapsed_hours_starved: 48,
  }, t0, { seasonOverride: 'summer' });
  assert.equal(wiped1.survivingUnits, 0);
  assert.equal(wiped1.status, 'starved_wiped');
  assert.equal(wiped1.march.unit_count, 0);
  assert.equal(wiped1.march.elapsed_hours_starved, undefined);

  const wiped2 = await settleArrivedOrBlockedMarches({}, wiped1.march, t0 + 3_600_000, { seasonOverride: 'summer' });
  assert.equal(wiped2.survivingUnits, 0);
  assert.equal(wiped2.status, 'starved_wiped');

  const partialFlat = await settleArrivedOrBlockedMarches({}, {
    unit_count: 100,
    food_days_left: 0,
    water_days_left: 2,
    eat_trade_goods_if_starving: false,
    elapsed_hours_starved: 10, // 10% food attrition => 90 survivors
  }, t0, { seasonOverride: 'spring' });
  assert.equal(partialFlat.survivingUnits, 90);
  assert.equal(partialFlat.march.unit_count, 90);
  const partialChained = await settleArrivedOrBlockedMarches(
    {},
    { ...partialFlat.march, status: 'marching' },
    t0 + 3_600_000,
    { seasonOverride: 'spring' },
  );
  assert.equal(partialChained.survivingUnits, 90);
  assert.equal(partialChained.march.unit_count, 90);

  // 3. Clock skew (nowMs < lastSettledAt) never rewinds lastSettledAt, cur_q/cur_r, or double-drains
  const fourHoursMs = 4 * 3_600_000;
  const twoHoursMs = 2 * 3_600_000;
  const oneHourMs = 1 * 3_600_000;
  const skewMarch = {
    march_id: 'm_skew',
    status: 'marching',
    from_q: 296,
    from_r: 558,
    to_q: 320,
    to_r: 558,
    cur_q: 308,
    cur_r: 558,
    departed_at: new Date(t0).toISOString(),
    arrive_at: new Date(t0 + fourHoursMs).toISOString(),
    units_json: { totalUnits: 100, avgFoodMult: 1, avgWaterMult: 1 },
    cargo_json: { foodDaysLeft: 3, waterDaysLeft: 2, lastSettledAt: new Date(t0 + twoHoursMs).toISOString() },
  };
  const skewed = await settleArrivedOrBlockedMarches({}, skewMarch, t0 + oneHourMs, { seasonOverride: 'spring' });
  assert.equal(skewed.cur_q, 308);
  assert.equal(skewed.cur_r, 558);
  assert.equal(skewed.foodDaysLeft, 3);
  assert.equal(skewed.waterDaysLeft, 2);
  assert.equal(skewed.march.cargo_json.lastSettledAt, new Date(t0 + twoHoursMs).toISOString());

  const afterSkew = await settleArrivedOrBlockedMarches({}, skewed.march, t0 + fourHoursMs, { seasonOverride: 'spring' });
  assert.ok(Math.abs(afterSkew.foodDaysLeft - (3 - 2 / 24)) < 1e-9);
  assert.ok(Math.abs(afterSkew.waterDaysLeft - (2 - 2 / 24)) < 1e-9);

  // 4. Linh Chu 2x speed applies strictly on water segments (never on dry land or Quan Dao)
  const dryRoadTiles = (q, r) => ({
    q,
    r,
    biomeId: 1,
    water: null,
    road: q >= 298,
  });
  const landFoot = await createMarch({ citadels: [] }, 'u1', {
    path: [[296, 558], [297, 558], [298, 558], [299, 558]],
    units: [{ type: 'infantry', count: 100 }],
    useLinhChu: false,
    tileResolver: dryRoadTiles,
  }, t0);
  const landWithBoat = await createMarch({ citadels: [] }, 'u1', {
    path: [[296, 558], [297, 558], [298, 558], [299, 558]],
    units: [{ type: 'infantry', count: 100 }],
    useLinhChu: true,
    tileResolver: dryRoadTiles,
  }, t0);
  assert.equal(landWithBoat.march.pace_min_per_hex, landFoot.march.pace_min_per_hex);
  assert.equal(landWithBoat.march.eta_at, landFoot.march.eta_at);

  const riverOnlyTiles = (q, r) => ({ q, r, biomeId: 9, water: 'river', road: false });
  const riverBoat = await createMarch({ citadels: [] }, 'u1', {
    path: [[500, 538], [504, 538]],
    units: [{ type: 'infantry', count: 100 }],
    useLinhChu: true,
    tileResolver: riverOnlyTiles,
  }, t0);
  assert.equal(riverBoat.march.pace_min_per_hex, 1.5); // 3.0 / 2.0 on water

  // 5. ref_22_banh_xe_gia_co is NOT edible
  const wheelCargo = computeCargoCompartments(100, [
    { id: 'ref_22_banh_xe_gia_co', name: 'Bánh Xe Gia Cố', tons: 50 },
  ]);
  assert.equal(wheelCargo.totalGoodsTons, 50);
  assert.equal(wheelCargo.edibleGoodsTons, 0);

  // 6. resolveFogVisibilityMap handles explicit biomeId: null via computeBiomeId fallback
  const fogNullBiome = resolveFogVisibilityMap({}, [{ q: 299, r: 457, biomeId: null }]);
  assert.equal(fogNullBiome[0].biomeId, 5);

  // 7. Retreating status & departed_at/arrive_at aliases preserved in transit
  const retreatMid = await settleArrivedOrBlockedMarches({}, {
    status: 'retreating',
    from_q: 296,
    from_r: 558,
    to_q: 300,
    to_r: 558,
    departed_at: new Date(t0).toISOString(),
    arrive_at: new Date(t0 + fourHoursMs).toISOString(),
    units_json: { totalUnits: 50 },
    cargo_json: { foodDaysLeft: 3, waterDaysLeft: 2 },
  }, t0 + twoHoursMs, { seasonOverride: 'spring' });
  assert.equal(retreatMid.status, 'retreating');
  assert.equal(retreatMid.arrived, false);

  // 8. Consumed elapsed_hours_starved is removed so subsequent timestamp-based drain & starvation resume cleanly
  const explicitThenTimed1 = await settleArrivedOrBlockedMarches({}, {
    status: 'marching',
    unit_count: 100,
    food_days_left: 0,
    water_days_left: 2,
    started_at: new Date(t0).toISOString(),
    eta_at: new Date(t0 + 48 * 3_600_000).toISOString(),
    elapsed_hours_starved: 10,
  }, t0, { seasonOverride: 'spring' });
  assert.equal(explicitThenTimed1.survivingUnits, 90);
  assert.equal(explicitThenTimed1.march.elapsed_hours_starved, undefined);

  const explicitThenTimed2 = await settleArrivedOrBlockedMarches(
    {},
    explicitThenTimed1.march,
    t0 + 24 * 3_600_000,
    { seasonOverride: 'spring' },
  );
  assert.ok(explicitThenTimed2.waterDaysLeft < 2);
  assert.equal(explicitThenTimed2.waterDaysLeft, 1);
  assert.ok(explicitThenTimed2.survivingUnits < 90);
});
