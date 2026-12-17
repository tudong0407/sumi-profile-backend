import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCitadelTileFacility,
  demolishCitadelTileFacility,
  computeFacilityDemolishCostTl,
} from '../../src/services/realm/realmCitadelService.js';
import {
  buildOutpostTileFacility,
  demolishOutpostTileFacility,
  getOutpostSpecs,
} from '../../src/services/realm/realmOutpostService.js';

test('1. Citadel 4-slot demolish & replaceExisting deducts non-refundable Tri Linh (-TL) cleanly', async () => {
  const player = { player_id: 'p_dem_1', user_id: 'u_dem_1', season_id: 'season_1', tri_linh: 3000, pvp_spoils_tl: 0, meta: {} };
  const citadel = {
    citadel_id: 'cit_dem_1',
    player_id: 'p_dem_1',
    user_id: 'u_dem_1',
    season_id: 'season_1',
    center_q: 283,
    center_r: 552,
    level: 3,
  };
  const tx = {
    player,
    citadel,
    facilities: [],
    season: { season_id: 'season_1', current_stage: 2 },
  };

  // Build Vườn Rau & Linh Quả Lv.1 (380 TL) at slot 0
  const built = await buildCitadelTileFacility(tx, 'u_dem_1', 283, 552, 'vuon_linh_qua', 0, { seasonStage: 1, requireTriLinh: true });
  assert.equal(built.ok, true);
  assert.equal(built.costTl, 380);
  assert.equal(player.tri_linh, 2620);
  assert.equal(tx.facilities.length, 1);

  // Blind build of different facility on occupied slot without replaceExisting rejects with FACILITY_SLOT_OCCUPIED
  await assert.rejects(
    () => buildCitadelTileFacility(tx, 'u_dem_1', 283, 552, 'ruong_lua', 0, { seasonStage: 1, requireTriLinh: true }),
    (err) => err?.code === 'FACILITY_SLOT_OCCUPIED',
  );
  assert.equal(player.tri_linh, 2620, 'Failed overwrite must NOT deduct TL');

  // Replace existing (Vườn Rau Lv.1 -> Linh Điền Lv.1) charges demolish fee (max(100, 380*0.25)=100) + 320 = 420 TL
  const replaced = await buildCitadelTileFacility(tx, 'u_dem_1', 283, 552, 'ruong_lua', 0, {
    seasonStage: 1,
    requireTriLinh: true,
    replaceExisting: true,
  });
  assert.equal(replaced.ok, true);
  assert.equal(replaced.demolishCostTl, 100);
  assert.equal(replaced.buildCostTl, 320);
  assert.equal(replaced.costTl, 420);
  assert.equal(replaced.buildingId, 'agr_01_ruong_lua');
  assert.equal(replaced.buildingLevel, 1);
  assert.equal(player.tri_linh, 2200);

  // Upgrade same building (Linh Điền Lv.1 -> Lv.2) charges 320 * 2 = 640 TL
  const upgraded = await buildCitadelTileFacility(tx, 'u_dem_1', 283, 552, 'ruong_lua', 0, {
    seasonStage: 1,
    requireTriLinh: true,
  });
  assert.equal(upgraded.buildingLevel, 2);
  assert.equal(upgraded.costTl, 640);
  assert.equal(player.tri_linh, 1560);

  // Demolish Linh Điền Lv.2 charges max(100, round(320 * 0.25 * 2)) = 160 TL and clears slot
  const demFee = computeFacilityDemolishCostTl(320, 2);
  assert.equal(demFee, 160);
  const demolished = await demolishCitadelTileFacility(tx, 'u_dem_1', 283, 552, 0, { requireTriLinh: true });
  assert.equal(demolished.ok, true);
  assert.equal(demolished.costTl, 160);
  assert.equal(demolished.removedBuildingId, 'agr_01_ruong_lua');
  assert.equal(player.tri_linh, 1400);
  assert.equal(tx.facilities.length, 0);

  // Demolishing empty slot throws FACILITY_SLOT_EMPTY with 0 debit
  await assert.rejects(
    () => demolishCitadelTileFacility(tx, 'u_dem_1', 283, 552, 0, { requireTriLinh: true }),
    (err) => err?.code === 'FACILITY_SLOT_EMPTY',
  );
  assert.equal(player.tri_linh, 1400);
});

test('2. Outpost 4-slot demolish & replaceExisting deducts -TL and recalculates Wall DEF power', async () => {
  const player = { player_id: 'p_op_1', user_id: 'u_op_1', season_id: 'season_1', tri_linh: 5000, pvp_spoils_tl: 0, meta: {} };
  const citadel = {
    citadel_id: 'cit_op_1',
    player_id: 'p_op_1',
    user_id: 'u_op_1',
    season_id: 'season_1',
    center_q: 280,
    center_r: 550,
    level: 3,
  };
  const outpost = {
    outpost_id: 'op_dem_1',
    user_id: 'u_op_1',
    season_id: 'season_1',
    name: 'Quân Trại Test',
    specialty: 'supply_fort',
    center_q: 295,
    center_r: 560,
    level: 1,
    status: 'active',
    def_power: getOutpostSpecs('supply_fort', 1, [], { q: 295, r: 560 }).defPower,
  };
  const baseDef = outpost.def_power;
  const tx = {
    player,
    citadel,
    outposts: [outpost],
    outpostTiles: [],
    season: { season_id: 'season_1', current_stage: 2 },
  };

  // Build Wall Lv.1 (650 TL) at slot 0 -> DEF increases
  const bWall = await buildOutpostTileFacility(tx, 'u_op_1', 'op_dem_1', 295, 560, 'bld_09_tuong_thanh', 0, { seasonStage: 1 });
  assert.equal(bWall.ok, true);
  assert.equal(bWall.costTl, 650);
  assert.ok(outpost.def_power > baseDef, 'Wall must raise Outpost DEF power');
  assert.equal(player.tri_linh, 4350);

  // Replace Wall Lv.1 with Watchtower Lv.1 (demolish fee round(650*0.25)=163 + 550 = 713 TL) -> DEF drops back to base
  const rep = await buildOutpostTileFacility(tx, 'u_op_1', 'op_dem_1', 295, 560, 'bld_10_thap_trinh_sat', 0, {
    seasonStage: 1,
    replaceExisting: true,
  });
  assert.equal(rep.ok, true);
  assert.equal(rep.demolishCostTl, 163);
  assert.equal(rep.buildCostTl, 550);
  assert.equal(rep.costTl, 713);
  assert.equal(outpost.def_power, baseDef, 'Replacing Wall must recompute Outpost DEF back to base');
  assert.equal(player.tri_linh, 3637);

  // Demolish Watchtower Lv.1 (round(550*0.25)=138 TL) -> clears slot
  const dem = await demolishOutpostTileFacility(tx, 'u_op_1', 'op_dem_1', 295, 560, 0);
  assert.equal(dem.ok, true);
  assert.equal(dem.costTl, 138);
  assert.equal(player.tri_linh, 3499);
  assert.equal(tx.outpostTiles.length, 0);
});
