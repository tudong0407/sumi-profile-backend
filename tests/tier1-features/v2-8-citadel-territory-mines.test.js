import test from 'node:test';
import assert from 'node:assert/strict';

import {
  REALM_CONSTANTS,
  CITADEL_LEVELS,
  UNIT_BY_ID,
  BUILDING_BY_ID,
} from '../../src/data/v28RealmCatalog.js';
import {
  hexDistance,
  isInsideNoBaseCore,
  isImperialCapitalHex,
  getTile,
} from '../../src/services/realm/realmWorldEngine.js';
import {
  REALM_SYNC_TABLES,
  buildV28RealmSchemaStatements,
} from '../../scripts/migrate_v2_8_realm_schema.mjs';
import {
  getSeasonStageState,
  getPlayerShieldState,
  breakNewbieShieldOnPvp,
  placeCitadel,
  upgradeCitadel,
  buildCitadelTileFacility,
  settleCivicUnrest,
  evaluateNutritionResonance,
  computeWaterSupplyRate,
} from '../../src/services/realm/realmCitadelService.js';
import {
  getVnMondayWeekKey,
  claimOrHarvestResourceNode,
  runMondayMineReset,
  respawnDepletedAncientMinesAndWildlife,
} from '../../src/services/realm/realmMineService.js';

// Plan test 1 (updated to Phase 3.0A 3-day stages)
test('3-day stages, 5-day newbie shield regardless of join day, and 4 facilities per tile work accurately', () => {
  const start = Date.UTC(2026, 11, 1);
  assert.equal(getSeasonStageState(start, start + 2 * 86400_000).stage, 1);
  assert.equal(getSeasonStageState(start, start + 3 * 86400_000).stage, 2); // +3 days -> Stage 2
  assert.equal(getSeasonStageState(start, start + 9 * 86400_000).stage, 4);

  const lateJoiner = { newbie_shield_until: new Date(start + 35 * 86400_000).toISOString(), newbie_shield_broken: false };
  assert.equal(getPlayerShieldState(lateJoiner, start + 31 * 86400_000).active, true);
  assert.equal(getPlayerShieldState(lateJoiner, start + 36 * 86400_000).active, false);
});

// Plan test 2 (verbatim + v3.0A realistic Lv.2 materials/facility)
test('Base placement rejects 250x250 core, Lv.8 spill into core, and <12 hex spacing across odd-r parity (Review Focus #3)', async () => {
  const existingCitadels = [{ user_id: '2', center_q: 280, center_r: 558, level: 3 }];
  await assert.rejects(() => placeCitadel({ existingCitadels }, '1', 450, 450), /NO_BASE_CORE_FORBIDDEN/);
  await assert.rejects(() => placeCitadel({ existingCitadels }, '1', 324, 450), /LV8_SPILLS_INTO_NO_BASE_CORE/);
  await assert.rejects(() => placeCitadel({ existingCitadels }, '1', 290, 559), /TOO_CLOSE_TO_CITADEL/);
  const placed = await placeCitadel({ existingCitadels }, '1', 296, 558);
  assert.equal(placed.level, 1);
  assert.equal(placed.hexes.length, 1);
  placed.inventory_json = { ref_19_vat_lieu_tuong: 6 };
  const up = await upgradeCitadel(
    {
      citadel: placed,
      player: { user_id: '1', tri_linh: 10_000, pvp_spoils_tl: 0, meta: {} },
      facilities: [{ building_id: 'bld_13_gieng_nuoc', building_level: 1 }],
    },
    '1',
    2,
  );
  assert.equal(up.hexes.length, 5);
  const built = await buildCitadelTileFacility({ citadel: up, facilities: [] }, '1', 296, 558, 'trade', 3);
  assert.equal(built.slotIndex, 3); // 0..3 => 4 facilities per tile allowed
});

test('Season stage unlocks, late-join 5d shield, and breakNewbieShieldOnPvp confirmation guard', async () => {
  const start = Date.UTC(2026, 11, 1, 0, 0, 0);
  const s1 = getSeasonStageState(start, start + 1 * 86400_000);
  assert.equal(s1.stage, 1);
  assert.equal(s1.dayOfSeason, 2);
  assert.equal(s1.seasonDays, REALM_CONSTANTS.SEASON_DAYS);
  assert.equal(s1.nextStageInDays, 2);
  assert.deepEqual(s1.unlocks, {
    citadelMaxLevel: 3,
    labyrinth: false,
    tradeContracts: false,
    autoTrade: false,
    siegeAndPet: false,
    eliteTraining: false,
    capitalAndTide: false,
  });

  const s2 = getSeasonStageState(start, start + 3 * 86400_000);
  assert.equal(s2.stage, 2);
  assert.equal(s2.unlocks.citadelMaxLevel, 5);
  assert.equal(s2.unlocks.labyrinth, true);
  assert.equal(s2.unlocks.tradeContracts, true);
  assert.equal(s2.unlocks.autoTrade, true);
  assert.equal(s2.unlocks.siegeAndPet, false);

  const s3 = getSeasonStageState(start, start + 6 * 86400_000);
  assert.equal(s3.stage, 3);
  assert.equal(s3.unlocks.citadelMaxLevel, 7);
  assert.equal(s3.unlocks.siegeAndPet, true);
  assert.equal(s3.unlocks.eliteTraining, true);
  assert.equal(s3.unlocks.capitalAndTide, false);

  const s4 = getSeasonStageState(start, start + 9 * 86400_000);
  assert.equal(s4.stage, 4);
  assert.equal(s4.nextStageInDays, 0);
  assert.equal(s4.unlocks.citadelMaxLevel, 8);
  assert.equal(s4.unlocks.capitalAndTide, true);

  // Late joiner on Day 35 still receives full 5-day shield
  const day35 = start + 35 * 86400_000;
  const mockState = { existingCitadels: [], players: [] };
  const latePlaced = await placeCitadel(mockState, 'late_1', 296, 558, { nowMs: day35 });
  assert.equal(Date.parse(latePlaced.newbie_shield_until), day35 + 5 * 86400_000);
  assert.equal(latePlaced.shield.active, true);
  assert.equal(latePlaced.shield.remainingMs, 5 * 86400_000);

  // Requires explicit { confirmed: true }
  await assert.rejects(
    () => breakNewbieShieldOnPvp({ player: mockState.players[0] }, 'late_1', { confirmed: false }),
    /PV_SHIELD_CONFIRMATION_REQUIRED/,
  );
  await assert.rejects(
    () => breakNewbieShieldOnPvp({ player: mockState.players[0] }, 'late_1'),
    /PV_SHIELD_CONFIRMATION_REQUIRED/,
  );

  const broken = await breakNewbieShieldOnPvp({ player: mockState.players[0] }, 'late_1', {
    confirmed: true,
    nowMs: day35 + 3600_000,
  });
  assert.equal(broken.brokenEarly, true);
  assert.equal(broken.shield.active, false);
  assert.equal(broken.shield.brokenEarly, true);

  // Recognizes meta.newbie_shield_broken from PG JSONB
  const metaBrokenState = getPlayerShieldState(
    {
      newbie_shield_until: new Date(day35 + 5 * 86400_000).toISOString(),
      meta: { newbie_shield_broken: true },
    },
    day35 + 1000,
  );
  assert.equal(metaBrokenState.brokenEarly, true);
  assert.equal(metaBrokenState.active, false);
  assert.equal(metaBrokenState.remainingMs, 0);
});

test('Review Focus #3: N/S/E/W 250x250 Lv.8 spills, water/bounds blocks, odd-r 11 vs 12 parity, and PG placeCitadel', async () => {
  // All 4 perimeter cardinal boundaries 1 hex outside 250x250 core spill at Lv.8
  for (const [q, r] of [[324, 450], [576, 450], [450, 324], [450, 576]]) {
    assert.equal(isInsideNoBaseCore(q, r), false);
    await assert.rejects(() => placeCitadel({ existingCitadels: [] }, 'u1', q, r), /LV8_SPILLS_INTO_NO_BASE_CORE/);
  }

  // Out-of-bounds, water, and Lv.8 hitting water/edge
  await assert.rejects(() => placeCitadel({ existingCitadels: [] }, 'u1', -1, 500), /CITADEL_OUT_OF_BOUNDS/);
  await assert.rejects(() => placeCitadel({ existingCitadels: [] }, 'u1', 900, 500), /CITADEL_OUT_OF_BOUNDS/);
  await assert.rejects(() => placeCitadel({ existingCitadels: [] }, 'u1', 860, 500), /WATER_HEX_FORBIDDEN/);
  await assert.rejects(() => placeCitadel({ existingCitadels: [] }, 'u1', 856, 500), /LV8_FOOTPRINT_BLOCKED/);
  await assert.rejects(() => placeCitadel({ existingCitadels: [] }, 'u1', 1, 899), /LV8_FOOTPRINT_BLOCKED/);

  // Odd-r row parity distance 11 rejected vs distance 12 accepted (even->odd and odd->even)
  const evenBase = [{ user_id: 'other', center_q: 280, center_r: 558, level: 1 }];
  assert.equal(hexDistance(280, 558, 290, 559), 11);
  assert.equal(hexDistance(280, 558, 291, 559), 12);
  await assert.rejects(() => placeCitadel({ existingCitadels: evenBase }, 'u1', 290, 559), /TOO_CLOSE_TO_CITADEL/);
  const okOdd = await placeCitadel({ existingCitadels: evenBase }, 'u1', 291, 559);
  assert.equal(okOdd.center_q, 291);
  assert.equal(okOdd.center_r, 559);

  const oddBase = [{ user_id: 'other', center_q: 280, center_r: 559, level: 1 }];
  assert.equal(hexDistance(280, 559, 291, 558), 11);
  assert.equal(hexDistance(280, 559, 292, 558), 12);
  await assert.rejects(() => placeCitadel({ existingCitadels: oddBase }, 'u1', 291, 558), /TOO_CLOSE_TO_CITADEL/);
  const okEven = await placeCitadel({ existingCitadels: oddBase }, 'u1', 292, 558);
  assert.equal(okEven.center_q, 292);

  // PG tx.query auto-upserts realm.players and inserts realm.citadels
  const pgSql = [];
  const pgTx = {
    async query(sql, params) {
      pgSql.push({ sql, params });
      if (/FROM realm\.citadels WHERE season_id/i.test(sql)) return { rows: [] };
      if (/FROM realm\.players WHERE season_id/i.test(sql)) return { rows: [] };
      if (/INSERT INTO realm\.players/i.test(sql)) return { rows: [] };
      if (/UPDATE realm\.players/i.test(sql)) {
        return {
          rows: [{
            player_id: params[2],
            user_id: 'pg_user',
            newbie_shield_until: params[0],
            meta: {},
          }],
        };
      }
      if (/INSERT INTO realm\.citadels/i.test(sql)) {
        return {
          rows: [{
            citadel_id: params[0],
            season_id: params[1],
            player_id: params[2],
            user_id: params[3],
            name: params[4],
            center_q: params[5],
            center_r: params[6],
            biome_id: params[7],
            level: 1,
            hp: 1000,
            max_hp: 1000,
            def_power: params[8],
            stability: 100,
            water_stock: 200,
            food_stock: 200,
            auto_defend: true,
            buildings_json: {},
            inventory_json: {},
            placed_at: params[9],
            updated_at: params[10],
          }],
        };
      }
      return { rows: [] };
    },
  };
  const pgPlaced = await placeCitadel(pgTx, 'pg_user', 296, 558, { seasonId: 's_test' });
  assert.equal(pgPlaced.player_id, 's_test:pg_user');
  assert.equal(pgPlaced.def_power, 300);
  assert.equal(pgPlaced.aura_radius, 8);
  assert.equal(pgPlaced.garrison_cap, 200);
  assert.ok(pgSql.some((c) => /INSERT INTO realm\.players/i.test(c.sql) && /ON CONFLICT/i.test(c.sql)));
  assert.ok(pgSql.some((c) => /INSERT INTO realm\.citadels/i.test(c.sql)));
});

test('upgradeCitadel enforces 3-day stage gates (Lv.1-3 S1, Lv.4-5 S2, Lv.6-7 S3, Lv.8 S4) and updates stats', async () => {
  const placed = await placeCitadel({ existingCitadels: [] }, 'u1', 296, 558);
  placed.inventory_json = {
    ref_19_vat_lieu_tuong: 500,
    ref_21_go_dong_xe: 200,
    ref_20_da_khac_an: 300,
    ref_17_thep_tinh_luyen: 300,
    ref_27_thach_tinh_luyen: 100,
    ref_43_hong_mong_linh_loi: 20,
  };
  const richPlayer = { user_id: 'u1', tri_linh: 200_000, pvp_spoils_tl: 0, meta: {} };
  const fullFacilities = [
    { building_id: 'bld_13_gieng_nuoc', building_level: 1 },
    { building_id: 'bld_09_tuong_thanh', building_level: 1 },
    { building_id: 'bld_18_lo_tinh_luyen', building_level: 1 },
    { building_id: 'bld_12_kho_ham_bang', building_level: 1 },
    { building_id: 'bld_10_thap_trinh_sat', building_level: 1 },
    { building_id: 'bld_05_an_ninh', building_level: 2 },
    { building_id: 'bld_06_thuong_mai', building_level: 1 },
    { building_id: 'bld_07_giai_tri', building_level: 1 },
    { building_id: 'bld_08_san_xuat', building_level: 1 },
    { building_id: 'bld_11_benh_vien', building_level: 1 },
    { building_id: 'bld_17_trai_luyen_binh', building_level: 1 },
    { building_id: 'agr_01_ruong_lua', building_level: 1 },
    { building_id: 'agr_02_vuon_linh_qua', building_level: 1 },
    { building_id: 'agr_03_trai_gia_suc', building_level: 1 },
  ];

  // Stage 1 allows Lv.2 and Lv.3, blocks Lv.4
  const lv3 = await upgradeCitadel({ citadel: placed, player: richPlayer, facilities: fullFacilities }, 'u1', { targetLevel: 3, seasonStage: 1 });
  assert.equal(lv3.level, 3);
  assert.equal(lv3.hexes.length, 7);
  assert.equal(lv3.def_power, CITADEL_LEVELS[3].def);
  assert.equal(lv3.aura_radius, CITADEL_LEVELS[3].aura);
  assert.equal(lv3.garrison_cap, CITADEL_LEVELS[3].garrison);

  await assert.rejects(
    () => upgradeCitadel({ citadel: lv3, player: richPlayer, facilities: fullFacilities }, 'u1', { targetLevel: 4, seasonStage: 1 }),
    /STAGE_LOCKED/,
  );

  // Stage 2 allows Lv.4..5, blocks Lv.6
  const lv5 = await upgradeCitadel({ citadel: lv3, player: richPlayer, facilities: fullFacilities }, 'u1', { targetLevel: 5, seasonStage: 2 });
  assert.equal(lv5.hexes.length, 13);
  assert.equal(lv5.def_power, 645);
  assert.equal(lv5.aura_radius, 17);
  assert.equal(lv5.garrison_cap, 430);

  await assert.rejects(
    () => upgradeCitadel({ citadel: lv5, player: richPlayer, facilities: fullFacilities }, 'u1', { targetLevel: 6, seasonStage: 2 }),
    /STAGE_LOCKED/,
  );

  // Stage 3 allows Lv.6..7, blocks Lv.8
  const lv7 = await upgradeCitadel({ citadel: lv5, player: richPlayer, facilities: fullFacilities }, 'u1', { targetLevel: 7, seasonStage: 3 });
  assert.equal(lv7.hexes.length, 17);
  assert.equal(lv7.def_power, 820);

  await assert.rejects(
    () => upgradeCitadel({ citadel: lv7, player: richPlayer, facilities: fullFacilities }, 'u1', { targetLevel: 8, seasonStage: 3 }),
    /STAGE_LOCKED/,
  );

  // Stage 4 unlocks Lv.8
  const lv8 = await upgradeCitadel({ citadel: lv7, player: richPlayer, facilities: fullFacilities }, 'u1', { targetLevel: 8, seasonStage: 4 });
  assert.equal(lv8.level, 8);
  assert.equal(lv8.hexes.length, 19);
  assert.equal(lv8.def_power, 900);
  assert.equal(lv8.aura_radius, 24);
  assert.equal(lv8.garrison_cap, 600);
});

test('citadel_tiles schema & buildCitadelTileFacility support 4 slots (0..3), civic unrest, water, and nutrition resonance', async () => {
  // Ruling 5 schema fix check: slot_index exists and UNIQUE (season_id, q, r) is gone on realm.citadel_tiles
  const tileMeta = REALM_SYNC_TABLES.find((t) => t.tableName === 'citadel_tiles');
  assert.ok(tileMeta.columns.includes('slot_index'));
  const stmts = buildV28RealmSchemaStatements('legacy');
  const citadelTilesDdl = stmts.find((s) => /CREATE TABLE IF NOT EXISTS realm\.citadel_tiles\b/i.test(s));
  assert.ok(citadelTilesDdl);
  assert.match(citadelTilesDdl, /slot_index INTEGER NOT NULL DEFAULT 0 CHECK \(slot_index BETWEEN 0 AND 3\)/i);
  assert.match(citadelTilesDdl, /UNIQUE \(season_id, citadel_id, q, r, slot_index\)/i);
  assert.equal(/UNIQUE \(season_id, q, r\)/i.test(citadelTilesDdl), false);

  const basePlaced = await placeCitadel({ existingCitadels: [] }, 'u1', 296, 558);
  basePlaced.inventory_json = { ref_19_vat_lieu_tuong: 6 };
  const cit = await upgradeCitadel(
    {
      citadel: basePlaced,
      player: { user_id: 'u1', tri_linh: 10_000, pvp_spoils_tl: 0, meta: {} },
      facilities: [{ building_id: 'bld_13_gieng_nuoc', building_level: 1 }],
    },
    'u1',
    2,
  );
  const mockState = { citadel: cit, facilities: [] };

  // Stage gate enforced when seasonStage is provided
  await assert.rejects(
    () => buildCitadelTileFacility(mockState, 'u1', 296, 558, 'security', 0, { seasonStage: 1 }),
    /FACILITY_STAGE_LOCKED/,
  );

  // All 4 slots 0..3 allowed on same hex; upgrades step strictly +1 per call (untrusted buildingLevel ignored)
  await buildCitadelTileFacility(mockState, 'u1', 296, 558, 'security', 0, { seasonStage: 2 });
  const f0 = await buildCitadelTileFacility(mockState, 'u1', 296, 558, 'security', 0, { seasonStage: 2 });
  await buildCitadelTileFacility(mockState, 'u1', 296, 558, 'trade', 1, { seasonStage: 2 });
  await buildCitadelTileFacility(mockState, 'u1', 296, 558, 'trade', 1, { seasonStage: 2 });
  const f1 = await buildCitadelTileFacility(mockState, 'u1', 296, 558, 'trade', 1, { seasonStage: 2 });
  const f2 = await buildCitadelTileFacility(mockState, 'u1', 296, 558, 'entertainment', 2, { seasonStage: 2 });
  await buildCitadelTileFacility(mockState, 'u1', 296, 558, 'production', 3, { seasonStage: 2 });
  const f3 = await buildCitadelTileFacility(mockState, 'u1', 296, 558, 'production', 3, { seasonStage: 2 });

  assert.equal(f0.tile_key, `${cit.citadel_id}:296:558:slot0`);
  assert.equal(f0.buildingId, 'bld_05_an_ninh');
  assert.equal(f1.buildingId, 'bld_06_thuong_mai');
  assert.equal(f2.buildingId, 'bld_07_giai_tri');
  assert.equal(f3.buildingId, 'bld_08_san_xuat');
  assert.equal(mockState.facilities.length, 4);

  // Reject slotIndex=4, invalid type, and out-of-footprint hex
  await assert.rejects(
    () => buildCitadelTileFacility(mockState, 'u1', 296, 558, 'security', 4),
    /INVALID_FACILITY_SLOT_INDEX/,
  );
  await assert.rejects(
    () => buildCitadelTileFacility(mockState, 'u1', 296, 558, 'palace', 0),
    /INVALID_FACILITY_TYPE/,
  );
  await assert.rejects(
    () => buildCitadelTileFacility(mockState, 'u1', 310, 558, 'trade', 0),
    /TILE_NOT_IN_CITADEL_FOOTPRINT/,
  );

  // settleCivicUnrest formula & 0..100 clamping
  // cit lv2 => levelPressure=15, prodLv=2 (+4), secLv=2 (-12), entLv=1 (-5) => unrest=2, stability=98
  const civicOk = settleCivicUnrest(cit, mockState.facilities);
  assert.equal(civicOk.unrest, 2);
  assert.equal(civicOk.stability, 98);
  assert.equal(civicOk.tradeMarginBonusPct, 7.5);
  assert.equal(civicOk.hasSecurityChaosPenalty, false);
  assert.equal(civicOk.garrisonMoraleModPct, 10);

  // High unrest + no security clamps at 100 and triggers chaos penalty
  const civicChaos = settleCivicUnrest(
    { level: 8 },
    Array.from({ length: 40 }, () => ({ slotRole: 'production', buildingLevel: 10 })),
  );
  assert.equal(civicChaos.unrest, 100);
  assert.equal(civicChaos.stability, 0);
  assert.equal(civicChaos.hasSecurityChaosPenalty, true);
  assert.equal(civicChaos.garrisonMoraleModPct, -30);

  // Floor clamp at 0
  const civicCalm = settleCivicUnrest(
    { level: 1, nutritionUnrestReduction: 15 },
    [{ slotRole: 'security', buildingLevel: 10 }],
  );
  assert.equal(civicCalm.unrest, 0);
  assert.equal(civicCalm.stability, 100);

  // Nutrition Resonance
  assert.deepEqual(evaluateNutritionResonance(['grain']), {
    groupCount: 1,
    hasSpiritFruit: false,
    recoveryBonusPct: 0,
    growthBonusPct: 0,
    moraleBonusPct: 0,
    unrestReductionPct: 0,
  });
  assert.deepEqual(evaluateNutritionResonance(['grain', 'meat', 'grain']), {
    groupCount: 2,
    hasSpiritFruit: false,
    recoveryBonusPct: 10,
    growthBonusPct: 0,
    moraleBonusPct: 5,
    unrestReductionPct: 0,
  });
  assert.deepEqual(evaluateNutritionResonance(['grain', 'meat', 'greens'], false), {
    groupCount: 3,
    hasSpiritFruit: false,
    recoveryBonusPct: 10,
    growthBonusPct: 10,
    moraleBonusPct: 8,
    unrestReductionPct: 5,
  });
  assert.deepEqual(evaluateNutritionResonance(['grain', 'meat', 'greens'], true), {
    groupCount: 3,
    hasSpiritFruit: true,
    recoveryBonusPct: 10,
    growthBonusPct: 20,
    moraleBonusPct: 10,
    unrestReductionPct: 15,
  });

  // Water supply rate: Additive (natural tile/river + Giếng Mạch Ngầm + Bến Sông — never overwrites!)
  const wellOnFertile = computeWaterSupplyRate(
    { q: 296, r: 558, biomeId: 1, water: null },
    [{ buildingId: 'bld_13_gieng_nuoc', buildingLevel: 3 }],
  );
  assert.equal(wellOnFertile.sourceKind, 'well');
  assert.equal(wellOnFertile.naturalTileWaterPerHour, 25);
  assert.equal(wellOnFertile.wellBonusPerHour, 25);
  assert.equal(wellOnFertile.unitsPerHour, 50);
  assert.equal(wellOnFertile.waterPerHour, 50);
  assert.equal(wellOnFertile.waterSourceLabel, 'Mạch Đất + Giếng Ngầm');
  assert.equal(wellOnFertile.steady, true);

  const riverOnly = computeWaterSupplyRate({ q: 400, r: 400, biomeId: 9, water: 'river' }, []);
  assert.equal(riverOnly.sourceKind, 'river');
  assert.equal(riverOnly.unitsPerHour, 120);
  assert.equal(riverOnly.steady, false);
  assert.equal(riverOnly.waterSourceLabel, 'Sông');

  const riverWithWellAndDock = computeWaterSupplyRate(
    { q: 400, r: 400, biomeId: 9, water: 'river' },
    [
      { buildingId: 'bld_13_gieng_nuoc', buildingLevel: 1 },
      { buildingId: 'bld_14_ben_song', buildingLevel: 1 },
    ],
  );
  assert.equal(riverWithWellAndDock.waterPerHour, 150);
  assert.equal(riverWithWellAndDock.waterSourceLabel, 'Sông + Giếng Ngầm + Bến Sông');
  assert.equal(riverWithWellAndDock.steady, true);

  const oasisOnly = computeWaterSupplyRate({ q: 200, r: 720, biomeId: 10, water: 'oasis' }, []);
  assert.equal(oasisOnly.sourceKind, 'oasis');
  assert.equal(oasisOnly.unitsPerHour, 80);
  assert.equal(oasisOnly.steady, false);

  const ambientOnly = computeWaterSupplyRate({ q: 527, r: 538, biomeId: 9, water: null }, []);
  assert.equal(ambientOnly.sourceKind, 'ambient');
  assert.equal(ambientOnly.unitsPerHour, 25);
  assert.equal(ambientOnly.steady, true);
});

test('Mines: 0 ATK/DEF 1.25x workers, clamp >=0, Monday UTC+7 idempotent reset, and Ancient/Wildlife respawn', async () => {
  // Ruling 6: worker catalog alignment
  assert.equal(UNIT_BY_ID.worker.atk, 0);
  assert.equal(UNIT_BY_ID.worker.def, 0);
  assert.equal(UNIT_BY_ID.worker.foodPerHour, 2.5);
  assert.equal(UNIT_BY_ID.worker.waterPerHour, 2.5);

  // UTC+7 Monday boundary check
  // Sunday 2026-12-13 23:59:59 UTC+7 === 2026-12-13 16:59:59 UTC => week of 2026-12-07
  assert.equal(getVnMondayWeekKey(Date.UTC(2026, 11, 13, 16, 59, 59)), '2026-12-07');
  // Monday 2026-12-14 00:00:00 UTC+7 === 2026-12-13 17:00:00 UTC => week of 2026-12-14
  assert.equal(getVnMondayWeekKey(Date.UTC(2026, 11, 13, 17, 0, 0)), '2026-12-14');

  const regNode = {
    node_id: 'node_reg_1',
    q: 300,
    r: 560,
    biome_id: 2,
    node_kind: 'mine',
    raw_id: 'raw_11_quang_sat_dong',
    remaining_qty: 120,
    max_qty: 1000,
    is_permanent: true,
  };
  const ancientNode = {
    node_id: 'node_anc_1',
    q: 241,
    r: 351,
    biome_id: 16,
    node_kind: 'ancient_mine',
    raw_id: 'raw_16_khoang_tho_linh_thach',
    remaining_qty: 80,
    is_permanent: false,
  };

  await assert.rejects(
    () => claimOrHarvestResourceNode({ node: regNode }, 'u1', 300, 560, 0),
    /INVALID_WORKERS_COUNT/,
  );

  // Harvest clamps cleanly to remaining_qty (never negative) and deducts 1.25x food & water when citadel provided
  const citStock = { food_stock: 100, water_stock: 100 };
  const h1 = await claimOrHarvestResourceNode(
    { nodes: [regNode, ancientNode] },
    'u1',
    241,
    351,
    10,
    Date.UTC(2026, 11, 14, 2, 0, 0),
    { citadel: citStock, durationHours: 1 },
  );
  assert.deepEqual(h1.workerStats, { atk: 0, def: 0 });
  assert.equal(h1.consumedFood, 25); // 10 * 2.5 * 1
  assert.equal(h1.consumedWater, 25);
  assert.equal(citStock.food_stock, 75);
  assert.equal(citStock.water_stock, 75);
  assert.equal(h1.harvestedQty, 80); // 10 * 25 = 250 clamped to 80
  assert.equal(h1.remaining_qty, 0);
  assert.equal(h1.depleted, true);
  assert.equal(ancientNode.remaining_qty, 0);

  // Insufficient food/water check prevents negative citadel stocks
  await assert.rejects(
    () => claimOrHarvestResourceNode(
      { nodes: [regNode] },
      'u1',
      300,
      560,
      40,
      Date.now(),
      { citadel: { food_stock: 10, water_stock: 500 } },
    ),
    /INSUFFICIENT_FOOD_FOR_WORKERS/,
  );
  await assert.rejects(
    () => claimOrHarvestResourceNode(
      { nodes: [regNode] },
      'u1',
      300,
      560,
      40,
      Date.now(),
      { citadel: { food_stock: 500, water_stock: 10 } },
    ),
    /INSUFFICIENT_WATER_FOR_WORKERS/,
  );

  // Partial harvest on regular node
  regNode.remaining_qty = 400;
  const h2 = await claimOrHarvestResourceNode({ nodes: [regNode] }, 'u1', 300, 560, 4, Date.now());
  assert.equal(h2.harvestedQty, 100);
  assert.equal(h2.remaining_qty, 300);

  // Monday reset: resets regular permanent mine to 1000, leaves depleted Ancient Mine at 0, idempotent same week
  const mineState = { nodes: [regNode, ancientNode] };
  const monMs = Date.UTC(2026, 11, 14, 0, 5, 0); // Monday UTC+7
  const reset1 = await runMondayMineReset(mineState, monMs);
  assert.equal(reset1.skipped, false);
  assert.equal(reset1.weekKey, '2026-12-14');
  assert.equal(reset1.resetCount, 1);
  assert.equal(regNode.remaining_qty, 1000);
  assert.equal(ancientNode.remaining_qty, 0); // Ancient NEVER resets on Monday!

  regNode.remaining_qty = 650;
  const resetDup = await runMondayMineReset(mineState, monMs + 3600_000);
  assert.equal(resetDup.skipped, true);
  assert.equal(resetDup.resetCount, 0);
  assert.equal(regNode.remaining_qty, 650);

  // Respawn depleted Ancient Mines (Biomes 16, 18, 20) & Wildlife outside Citadel aura+2 / water / capital / roads
  const citadels = [
    { center_q: 241, center_r: 351, level: 8, aura_radius: 24 }, // covers Biome 16 center!
    { center_q: 296, center_r: 558, level: 3, aura_radius: 12 },
  ];
  const occupiedCoords = new Set(['767,149']);
  const respawnState = { nodes: [regNode, ancientNode], citadels };
  const spawned = await respawnDepletedAncientMinesAndWildlife(respawnState, 20261214, monMs, {
    occupiedCoords,
    minWildlifeCount: 2,
  });

  assert.equal(spawned.spawnedAncientMines.length, 1);
  assert.ok(spawned.spawnedWildlife.length >= 2);

  for (const node of spawned.spawnedNodes) {
    const tile = getTile(node.q, node.r, 20261214);
    assert.equal(Boolean(tile.water), false, `spawned (${node.q},${node.r}) must not be water`);
    assert.equal(isImperialCapitalHex(node.q, node.r), false, `spawned (${node.q},${node.r}) must not be capital`);
    assert.equal(tile.road, false, `spawned (${node.q},${node.r}) must not be road`);
    assert.equal(occupiedCoords.has(`${node.q},${node.r}`), false, 'must avoid occupiedCoords');
    for (const c of citadels) {
      assert.ok(
        hexDistance(node.q, node.r, c.center_q, c.center_r) >= (c.aura_radius + 2),
        `spawned (${node.q},${node.r}) inside aura+2 of (${c.center_q},${c.center_r})`,
      );
    }
    if (node.node_kind === 'ancient_mine') {
      assert.ok([16, 18, 20].includes(node.biome_id));
      assert.equal(node.is_permanent, false);
      assert.equal(node.remaining_qty, 2500);
      assert.ok(node.q !== ancientNode.q || node.r !== ancientNode.r);
    } else {
      assert.equal(node.node_kind, 'wildlife');
      assert.equal(node.remaining_qty, 300);
      assert.ok(['raw_03_gia_suc', 'raw_04_gia_cam', 'raw_06_ca_thuy_san'].includes(node.raw_id));
    }
  }
});

test('PG tx.query paths work cleanly for shield break, upgrade, 4-slot citadel_tiles, harvest, Monday reset, and respawn', async () => {
  const queries = [];
  let seasonConfig = {};
  const pgTx = {
    async query(rawSql, params) {
      const sql = rawSql.replace(/\s+/g, ' ').trim();
      queries.push({ sql, params });
      if (/FROM realm\.players WHERE/i.test(sql)) {
        return {
          rows: [{
            player_id: 's1:u_pg',
            season_id: 's1',
            user_id: 'u_pg',
            tri_linh: 25_000,
            pvp_spoils_tl: 0,
            newbie_shield_until: new Date(Date.now() + 86400_000).toISOString(),
            meta: {},
          }],
        };
      }
      if (/UPDATE realm\.players/i.test(sql)) {
        return {
          rows: [{
            player_id: 's1:u_pg',
            user_id: 'u_pg',
            tri_linh: 20_800,
            pvp_spoils_tl: 0,
            newbie_shield_until: new Date(Date.now() + 86400_000).toISOString(),
            meta: { newbie_shield_broken: true },
          }],
        };
      }
      if (/FROM realm\.citadel_tiles WHERE citadel_id/i.test(sql)) {
        return {
          rows: [
            { q: 296, r: 558, slot_index: 0, building_id: 'bld_09_tuong_thanh', building_level: 1 },
            { q: 296, r: 558, slot_index: 1, building_id: 'bld_12_kho_ham_bang', building_level: 1 },
            { q: 296, r: 558, slot_index: 2, building_id: 'bld_10_thap_trinh_sat', building_level: 1 },
            { q: 296, r: 558, slot_index: 3, building_id: 'bld_18_lo_tinh_luyen', building_level: 1 },
            { q: 297, r: 558, slot_index: 0, building_id: 'agr_01_ruong_lua', building_level: 1 },
            { q: 297, r: 558, slot_index: 1, building_id: 'agr_02_vuon_linh_qua', building_level: 1 },
            { q: 297, r: 558, slot_index: 2, building_id: 'agr_03_trai_gia_suc', building_level: 1 },
          ],
        };
      }
      if (/SELECT \* FROM realm\.citadels WHERE/i.test(sql)) {
        return {
          rows: [{
            citadel_id: 'cit_s1_u_pg',
            season_id: 's1',
            player_id: 's1:u_pg',
            user_id: 'u_pg',
            center_q: 296,
            center_r: 558,
            level: 1,
            hp: 1000,
            max_hp: 1000,
            def_power: 300,
            food_stock: 200,
            water_stock: 200,
            inventory_json: {
              ref_19_vat_lieu_tuong: 50,
              ref_21_go_dong_xe: 30,
              ref_20_da_khac_an: 20,
            },
          }],
        };
      }
      if (/SELECT \* FROM realm\.seasons/i.test(sql)) {
        return { rows: [{ season_id: 's1', current_stage: 2, grid_size: 900, seed: 20261214 }] };
      }
      if (/SELECT season_id, config_json FROM realm\.seasons/i.test(sql)) {
        return { rows: [{ season_id: 's1', config_json: seasonConfig }] };
      }
      if (/UPDATE realm\.citadels\s+SET level/i.test(sql)) {
        return {
          rows: [{
            citadel_id: 'cit_s1_u_pg',
            season_id: 's1',
            user_id: 'u_pg',
            center_q: 296,
            center_r: 558,
            level: params[0],
            def_power: params[1],
            max_hp: params[2],
            hp: params[3],
          }],
        };
      }
      if (/UPDATE realm\.citadels\s+SET food_stock/i.test(sql)) {
        return { rows: [{ citadel_id: 'cit_s1_u_pg', food_stock: 195, water_stock: 195 }] };
      }
      if (/INSERT INTO realm\.citadel_tiles/i.test(sql)) {
        return {
          rows: [{
            tile_key: params[0],
            season_id: params[1],
            citadel_id: params[2],
            q: params[3],
            r: params[4],
            slot_index: params[5],
            slot_role: params[6],
            building_id: params[7],
            building_level: params[8],
            is_core: params[9],
          }],
        };
      }
      if (/SELECT \* FROM realm\.resource_nodes WHERE season_id = \$1 AND q = \$2/i.test(sql)) {
        return {
          rows: [{
            node_id: 'n_pg_1',
            season_id: 's1',
            q: 300,
            r: 560,
            biome_id: 2,
            node_kind: 'mine',
            raw_id: 'raw_11_quang_sat_dong',
            remaining_qty: 30,
            is_permanent: true,
          }],
        };
      }
      if (/UPDATE realm\.resource_nodes\s+SET remaining_qty = GREATEST\(0, remaining_qty - \$1\)/i.test(sql)) {
        return {
          rows: [{
            node_id: 'n_pg_1',
            q: 300,
            r: 560,
            raw_id: 'raw_11_quang_sat_dong',
            node_kind: 'mine',
            is_permanent: true,
            remaining_qty: Math.max(0, 30 - params[0]),
          }],
        };
      }
      if (/UPDATE realm\.resource_nodes\s+SET remaining_qty = \$1, updated_at/i.test(sql)) {
        return { rows: [{ node_id: 'n_pg_1' }] };
      }
      if (/UPDATE realm\.seasons\s+SET config_json/i.test(sql)) {
        seasonConfig = { ...seasonConfig, lastMineResetWeekKey: params[0] };
        return { rows: [] };
      }
      if (/SELECT \* FROM realm\.resource_nodes WHERE season_id = \$1;/i.test(sql)) {
        return {
          rows: [{
            node_id: 'anc_dead_1',
            season_id: 's1',
            q: 241,
            r: 351,
            biome_id: 16,
            node_kind: 'ancient_mine',
            raw_id: 'raw_16_khoang_tho_linh_thach',
            remaining_qty: 0,
            is_permanent: false,
          }],
        };
      }
      if (/SELECT citadel_id, center_q, center_r, level FROM realm\.citadels/i.test(sql)) {
        return { rows: [{ citadel_id: 'cit_s1_u_pg', center_q: 296, center_r: 558, level: 4 }] };
      }
      return { rows: [] };
    },
  };

  const broken = await breakNewbieShieldOnPvp(pgTx, 'u_pg', { confirmed: true, seasonId: 's1' });
  assert.equal(broken.shield.brokenEarly, true);
  assert.equal(broken.shield.active, false);

  const upgraded = await upgradeCitadel(pgTx, 'u_pg', { targetLevel: 4, seasonId: 's1' });
  assert.equal(upgraded.level, 4);
  assert.equal(upgraded.hexes.length, 10);

  const tileBuilt = await buildCitadelTileFacility(pgTx, 'u_pg', 296, 558, 'trade', 2, {
    seasonId: 's1',
    seasonStage: 2,
    buildingLevel: 3,
  });
  assert.equal(tileBuilt.tile_key, 'cit_s1_u_pg:296:558:slot2');
  assert.equal(tileBuilt.slot_index, 2);

  const harvested = await claimOrHarvestResourceNode(pgTx, 'u_pg', 300, 560, 2, Date.now(), {
    seasonId: 's1',
    deductFromCitadel: true,
  });
  assert.equal(harvested.harvestedQty, 30);
  assert.equal(harvested.remaining_qty, 0);

  const monMs = Date.UTC(2026, 11, 14, 1, 0, 0);
  const pgReset1 = await runMondayMineReset(pgTx, monMs, { seasonId: 's1' });
  assert.equal(pgReset1.skipped, false);
  assert.equal(pgReset1.resetCount, 1);
  const pgReset2 = await runMondayMineReset(pgTx, monMs + 1000, { seasonId: 's1' });
  assert.equal(pgReset2.skipped, true);

  const pgRespawn = await respawnDepletedAncientMinesAndWildlife(pgTx, 20261214, monMs, {
    seasonId: 's1',
    minWildlifeCount: 1,
  });
  assert.equal(pgRespawn.spawnedAncientMines.length, 1);
  assert.equal(pgRespawn.spawnedWildlife.length, 1);
  assert.ok(queries.some((q) => /DELETE FROM realm\.resource_nodes/i.test(q.sql)));
  assert.ok(queries.some((q) => /INSERT INTO realm\.resource_nodes/i.test(q.sql)));
});

test('Fix Round 1: PG placeCitadel loads realm.seasons (grid_size=1200, seed, capital, no_base_half) cleanly', async () => {
  const seenSql = [];
  const pgTx = {
    async query(rawSql, params) {
      const sql = rawSql.replace(/\s+/g, ' ').trim();
      seenSql.push({ sql, params });
      if (/FROM realm\.seasons WHERE season_id = \$1/i.test(sql)) {
        return {
          rows: [{
            season_id: 's_1200',
            grid_size: 1200,
            seed: 999,
            capital_q: 600,
            capital_r: 600,
            capital_radius: 7,
            no_base_half: 125,
          }],
        };
      }
      if (/FROM realm\.citadels WHERE season_id/i.test(sql)) return { rows: [] };
      if (/FROM realm\.players WHERE season_id/i.test(sql)) return { rows: [] };
      if (/INSERT INTO realm\.players/i.test(sql)) return { rows: [] };
      if (/UPDATE realm\.players/i.test(sql)) {
        return {
          rows: [{
            player_id: params[2],
            season_id: 's_1200',
            user_id: 'u_1200',
            newbie_shield_until: params[0],
            meta: {},
          }],
        };
      }
      if (/INSERT INTO realm\.citadels/i.test(sql)) {
        return {
          rows: [{
            citadel_id: params[0],
            season_id: params[1],
            player_id: params[2],
            user_id: params[3],
            name: params[4],
            center_q: params[5],
            center_r: params[6],
            biome_id: params[7],
            level: 1,
            hp: 1000,
            max_hp: 1000,
            def_power: params[8],
            stability: 100,
            water_stock: 200,
            food_stock: 200,
            auto_defend: true,
            buildings_json: {},
            inventory_json: {},
            placed_at: params[9],
            updated_at: params[10],
          }],
        };
      }
      return { rows: [] };
    },
  };

  const placed = await placeCitadel(pgTx, 'u_1200', 1050, 1050, { seasonId: 's_1200' });
  assert.equal(placed.center_q, 1050);
  assert.equal(placed.center_r, 1050);
  assert.equal(placed.biome_id, 15);
  assert.ok(seenSql.some((s) => /FROM realm\.seasons WHERE season_id = \$1/i.test(s.sql)));
});

test('Fix Round 2: PG FOR UPDATE locks, 3-day auto-stage on current_stage=1, sequential respawn, mine guards & minor polish', async () => {
  // Minor #7 & #8: string food group, float coordinates rejection, buildingLevel=0 well
  assert.equal(evaluateNutritionResonance('grain').groupCount, 1);
  assert.equal(evaluateNutritionResonance('grain').recoveryBonusPct, 0);
  await assert.rejects(() => placeCitadel({ existingCitadels: [] }, 'u1', 296.7, 558), /INVALID_COORDINATES/);
  await assert.rejects(
    () => buildCitadelTileFacility({ citadel: { citadel_id: 'c1', user_id: 'u1', center_q: 296, center_r: 558, level: 1 } }, 'u1', 296.7, 558, 'trade', 0),
    /INVALID_COORDINATES/,
  );
  await assert.rejects(
    () => claimOrHarvestResourceNode({ node: { q: 300, r: 560, remaining_qty: 10 } }, 'u1', 300.5, 560, 2),
    /INVALID_COORDINATES/,
  );
  const lv0WellWater = computeWaterSupplyRate({ q: 296, r: 558, biomeId: 1, water: null }, [{ buildingId: 'bld_13_gieng_nuoc', buildingLevel: 0 }]);
  assert.equal(lv0WellWater.sourceKind, 'ambient');
  assert.equal(lv0WellWater.unitsPerHour, 25);
  assert.equal(lv0WellWater.wellBonusPerHour, 0);
  assert.equal(lv0WellWater.steady, true);

  // Critical #2 & Important #3: upgradeCitadel combines current_stage=1 + starts_at 6d ago -> Stage 2, locks FOR UPDATE, guards level < $1
  const seasonStart = Date.UTC(2026, 11, 1, 0, 0, 0);
  const upgradeSql = [];
  const upgradePgTx = {
    async query(rawSql, params) {
      const sql = rawSql.replace(/\s+/g, ' ').trim();
      upgradeSql.push({ sql, params });
      if (/FROM realm\.players WHERE/i.test(sql)) {
        return {
          rows: [{
            player_id: 's1:u1',
            season_id: 's1',
            user_id: 'u1',
            tri_linh: 25_000,
            pvp_spoils_tl: 0,
            meta: {},
          }],
        };
      }
      if (/UPDATE realm\.players/i.test(sql)) {
        return { rows: [{ tri_linh: 20_800, pvp_spoils_tl: 0 }] };
      }
      if (/FROM realm\.citadel_tiles WHERE citadel_id/i.test(sql)) {
        return {
          rows: [
            { q: 296, r: 558, slot_index: 0, building_id: 'bld_09_tuong_thanh', building_level: 1 },
            { q: 296, r: 558, slot_index: 1, building_id: 'bld_12_kho_ham_bang', building_level: 1 },
            { q: 296, r: 558, slot_index: 2, building_id: 'bld_10_thap_trinh_sat', building_level: 1 },
            { q: 296, r: 558, slot_index: 3, building_id: 'bld_18_lo_tinh_luyen', building_level: 1 },
            { q: 297, r: 558, slot_index: 0, building_id: 'agr_01_ruong_lua', building_level: 1 },
            { q: 297, r: 558, slot_index: 1, building_id: 'agr_02_vuon_linh_qua', building_level: 1 },
            { q: 297, r: 558, slot_index: 2, building_id: 'agr_03_trai_gia_suc', building_level: 1 },
          ],
        };
      }
      if (/FROM realm\.citadels WHERE/i.test(sql)) {
        return {
          rows: [{
            citadel_id: 'cit_s1_u1',
            season_id: 's1',
            player_id: 's1:u1',
            user_id: 'u1',
            center_q: 296,
            center_r: 558,
            level: 1,
            hp: 1000,
            max_hp: 1000,
            inventory_json: {
              ref_19_vat_lieu_tuong: 50,
              ref_21_go_dong_xe: 30,
              ref_20_da_khac_an: 20,
            },
          }],
        };
      }
      if (/FROM realm\.seasons WHERE season_id = \$1/i.test(sql)) {
        return {
          rows: [{
            season_id: 's1',
            current_stage: 1,
            starts_at: new Date(seasonStart).toISOString(),
            grid_size: 900,
            seed: 20261214,
          }],
        };
      }
      if (/UPDATE realm\.citadels SET level = \$1/i.test(sql)) {
        return {
          rows: [{
            citadel_id: 'cit_s1_u1',
            season_id: 's1',
            user_id: 'u1',
            center_q: 296,
            center_r: 558,
            level: params[0],
            def_power: params[1],
            max_hp: params[2],
            hp: params[3],
          }],
        };
      }
      return { rows: [] };
    },
  };

  // At day 6 (starts_at + 6d), even with current_stage=1 in DB, Lv.4 unlocks automatically
  const autoUp = await upgradeCitadel(upgradePgTx, 'u1', { targetLevel: 4, nowMs: seasonStart + 6 * 86400_000 });
  assert.equal(autoUp.level, 4);
  assert.ok(upgradeSql.some((q) => /SELECT \* FROM realm\.citadels .* FOR UPDATE/i.test(q.sql)));
  assert.ok(upgradeSql.some((q) => /UPDATE realm\.citadels SET level = \$1.*AND level < \$1/i.test(q.sql)));

  // Explicit opts.currentStage = 1 override blocks Lv.4 even at day 6
  await assert.rejects(
    () => upgradeCitadel(upgradePgTx, 'u1', { targetLevel: 4, currentStage: 1, nowMs: seasonStart + 6 * 86400_000 }),
    /STAGE_LOCKED/,
  );

  // Concurrent upgrade returning 0 rows rejects cleanly
  const racePgTx = {
    async query(rawSql) {
      const sql = rawSql.replace(/\s+/g, ' ').trim();
      if (/FROM realm\.players/i.test(sql)) {
        return { rows: [{ player_id: 's1:u1', user_id: 'u1', tri_linh: 25_000, pvp_spoils_tl: 0, meta: {} }] };
      }
      if (/UPDATE realm\.players/i.test(sql)) {
        return { rows: [{ tri_linh: 20_800, pvp_spoils_tl: 0 }] };
      }
      if (/FROM realm\.citadel_tiles/i.test(sql)) {
        return {
          rows: [
            { q: 296, r: 558, slot_index: 0, building_id: 'bld_09_tuong_thanh', building_level: 1 },
            { q: 296, r: 558, slot_index: 1, building_id: 'bld_12_kho_ham_bang', building_level: 1 },
            { q: 296, r: 558, slot_index: 2, building_id: 'bld_10_thap_trinh_sat', building_level: 1 },
            { q: 296, r: 558, slot_index: 3, building_id: 'bld_18_lo_tinh_luyen', building_level: 1 },
            { q: 297, r: 558, slot_index: 0, building_id: 'agr_01_ruong_lua', building_level: 1 },
            { q: 297, r: 558, slot_index: 1, building_id: 'agr_02_vuon_linh_qua', building_level: 1 },
            { q: 297, r: 558, slot_index: 2, building_id: 'agr_03_trai_gia_suc', building_level: 1 },
          ],
        };
      }
      if (/FROM realm\.citadels/i.test(sql)) {
        return {
          rows: [{
            citadel_id: 'cit_race',
            season_id: 's1',
            player_id: 's1:u1',
            user_id: 'u1',
            center_q: 296,
            center_r: 558,
            level: 1,
            inventory_json: { ref_19_vat_lieu_tuong: 50, ref_21_go_dong_xe: 30, ref_20_da_khac_an: 20 },
          }],
        };
      }
      if (/FROM realm\.seasons/i.test(sql)) return { rows: [{ season_id: 's1', current_stage: 2 }] };
      if (/UPDATE realm\.citadels/i.test(sql)) return { rows: [] };
      return { rows: [] };
    },
  };
  await assert.rejects(
    () => upgradeCitadel(racePgTx, 'u1', { targetLevel: 4 }),
    /CITADEL_CONCURRENT_UPGRADE_CONFLICT/,
  );

  // Important #3: placeCitadel PG acquires FOR UPDATE on realm.seasons
  const placeSql = [];
  const placeLockTx = {
    async query(rawSql, params) {
      const sql = rawSql.replace(/\s+/g, ' ').trim();
      placeSql.push(sql);
      if (/FROM realm\.seasons WHERE season_id = \$1 FOR UPDATE/i.test(sql)) {
        return { rows: [{ season_id: 's1', grid_size: 900, seed: 20261214 }] };
      }
      if (/UPDATE realm\.players/i.test(sql)) {
        return { rows: [{ player_id: params[2], newbie_shield_until: params[0], meta: {} }] };
      }
      if (/INSERT INTO realm\.citadels/i.test(sql)) {
        return { rows: [{ citadel_id: params[0], season_id: params[1], player_id: params[2], user_id: params[3], center_q: params[5], center_r: params[6], level: 1 }] };
      }
      return { rows: [] };
    },
  };
  await placeCitadel(placeLockTx, 'u_lock', 296, 558, { seasonId: 's1' });
  assert.ok(placeSql.some((s) => /SELECT \* FROM realm\.seasons WHERE season_id = \$1 FOR UPDATE/i.test(s)));

  // Critical #1 & Important #6: claimOrHarvestResourceNode PG uses FOR UPDATE, skips deduction on 0 qty, updates PG on { citadel }, distinguishes water vs food errors
  const harvestSql = [];
  let mockNodeQty = 20;
  let mockCitStock = { citadel_id: 'cit_h1', food_stock: 100, water_stock: 1 };
  const harvestPgTx = {
    async query(rawSql, params) {
      const sql = rawSql.replace(/\s+/g, ' ').trim();
      harvestSql.push({ sql, params });
      if (/SELECT \* FROM realm\.resource_nodes WHERE season_id = \$1 AND q = \$2 AND r = \$3 LIMIT 1 FOR UPDATE/i.test(sql)) {
        return {
          rows: [{
            node_id: 'n_h1',
            season_id: 's1',
            q: 300,
            r: 560,
            node_kind: 'ancient_mine',
            raw_id: 'raw_16_khoang_tho_linh_thach',
            remaining_qty: mockNodeQty,
            is_permanent: false,
          }],
        };
      }
      if (/UPDATE realm\.citadels SET food_stock = food_stock - \$1, water_stock = water_stock - \$2/i.test(sql)) {
        if (mockCitStock.food_stock < params[0] || mockCitStock.water_stock < params[1]) return { rows: [] };
        mockCitStock.food_stock -= params[0];
        mockCitStock.water_stock -= params[1];
        return { rows: [{ ...mockCitStock }] };
      }
      if (/SELECT food_stock, water_stock FROM realm\.citadels WHERE citadel_id = \$1 FOR UPDATE/i.test(sql)) {
        return { rows: [{ ...mockCitStock }] };
      }
      if (/UPDATE realm\.resource_nodes SET remaining_qty = GREATEST\(0, remaining_qty - \$1\)/i.test(sql)) {
        mockNodeQty = Math.max(0, mockNodeQty - params[0]);
        return { rows: [{ node_id: 'n_h1', remaining_qty: mockNodeQty, is_permanent: false }] };
      }
      return { rows: [] };
    },
  };

  // Passing stale { citadel } with high water_stock locally, while DB has water_stock=1 -> detects INSUFFICIENT_WATER_FOR_WORKERS!
  await assert.rejects(
    () => claimOrHarvestResourceNode(harvestPgTx, 'u_h', 300, 560, 2, Date.now(), {
      seasonId: 's1',
      citadel: { citadel_id: 'cit_h1', food_stock: 100, water_stock: 100 },
    }),
    /INSUFFICIENT_WATER_FOR_WORKERS/,
  );

  // Now refill DB water_stock and pass { citadel } WITHOUT deductFromCitadel:true -> still runs PG UPDATE realm.citadels!
  mockCitStock.water_stock = 100;
  const citSnapshot = { citadel_id: 'cit_h1', food_stock: 100, water_stock: 100 };
  const pgHarvestOk = await claimOrHarvestResourceNode(harvestPgTx, 'u_h', 300, 560, 2, Date.now(), {
    seasonId: 's1',
    citadel: citSnapshot,
  });
  assert.equal(pgHarvestOk.harvestedQty, 20);
  assert.equal(pgHarvestOk.remaining_qty, 0);
  assert.equal(citSnapshot.food_stock, 95);
  assert.equal(citSnapshot.water_stock, 95);
  assert.ok(harvestSql.some((q) => /SELECT \* FROM realm\.resource_nodes .* FOR UPDATE/i.test(q.sql)));
  assert.ok(harvestSql.some((q) => /UPDATE realm\.citadels SET food_stock = food_stock - \$1/i.test(q.sql)));
  assert.ok(harvestSql.some((q) => /GREATEST\(0, remaining_qty - \$1\)/i.test(q.sql)));

  // Depleted node (remaining_qty=0) must NOT burn citadel food/water
  const queriesBeforeDepleted = harvestSql.length;
  const depletedRes = await claimOrHarvestResourceNode(harvestPgTx, 'u_h', 300, 560, 2, Date.now(), {
    seasonId: 's1',
    citadel: citSnapshot,
  });
  assert.equal(depletedRes.harvestedQty, 0);
  assert.equal(depletedRes.consumedFood, 0);
  assert.equal(depletedRes.consumedWater, 0);
  assert.equal(citSnapshot.food_stock, 95);
  assert.equal(citSnapshot.water_stock, 95);
  assert.equal(
    harvestSql.slice(queriesBeforeDepleted).some((q) => /UPDATE realm\.citadels/i.test(q.sql)),
    false,
  );

  // Important #5: runMondayMineReset PG uses FOR UPDATE and returns NO_ACTIVE_SEASON when no active season
  const noSeasonSql = [];
  const noSeasonTx = {
    async query(rawSql) {
      const sql = rawSql.replace(/\s+/g, ' ').trim();
      noSeasonSql.push(sql);
      return { rows: [] };
    },
  };
  const noActive = await runMondayMineReset(noSeasonTx, Date.UTC(2026, 11, 14, 1, 0, 0));
  assert.equal(noActive.skipped, true);
  assert.equal(noActive.reason, 'NO_ACTIVE_SEASON');
  assert.equal(noActive.resetCount, 0);
  assert.ok(noSeasonSql.some((s) => /FROM realm\.seasons WHERE status = 'active'.*FOR UPDATE/i.test(s)));
  assert.equal(noSeasonSql.some((s) => /UPDATE realm\.resource_nodes/i.test(s)), false);

  // Important #4: respawnDepletedAncientMinesAndWildlife loads realm.seasons sequentially (never concurrent) & honors 1200x1200
  let inFlightQueries = 0;
  let maxConcurrentQueries = 0;
  const respawnPgTx = {
    async query(rawSql) {
      inFlightQueries += 1;
      maxConcurrentQueries = Math.max(maxConcurrentQueries, inFlightQueries);
      await new Promise((resolve) => setTimeout(resolve, 2));
      try {
        const sql = rawSql.replace(/\s+/g, ' ').trim();
        if (/FROM realm\.seasons WHERE season_id = \$1 FOR UPDATE/i.test(sql)) {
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
        if (/SELECT \* FROM realm\.resource_nodes WHERE season_id = \$1;/i.test(sql)) {
          return {
            rows: [{
              node_id: 'anc_1200_dead',
              season_id: 's_1200',
              q: 320,
              r: 460,
              biome_id: 16,
              node_kind: 'ancient_mine',
              raw_id: 'raw_16_khoang_tho_linh_thach',
              remaining_qty: 0,
              is_permanent: false,
            }],
          };
        }
        if (/SELECT citadel_id, center_q, center_r, level FROM realm\.citadels/i.test(sql)) {
          return { rows: [] };
        }
        return { rows: [] };
      } finally {
        inFlightQueries -= 1;
      }
    },
  };

  const respawn1200 = await respawnDepletedAncientMinesAndWildlife(respawnPgTx, undefined, Date.UTC(2026, 11, 14, 2, 0, 0), {
    seasonId: 's_1200',
    minWildlifeCount: 1,
  });
  assert.equal(maxConcurrentQueries, 1, 'PG transaction queries must run sequentially, never via Promise.all');
  assert.equal(respawn1200.seasonSeed, 777);
  assert.equal(respawn1200.spawnedAncientMines.length, 1);
  assert.equal(respawn1200.spawnedWildlife.length, 1);
});
