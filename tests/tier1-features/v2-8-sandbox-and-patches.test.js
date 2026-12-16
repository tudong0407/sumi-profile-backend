import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import pg from 'pg';
import 'dotenv/config';

import { BUILDINGS_CATALOG } from '../../src/data/v28RealmCatalog.js';
import {
  AGRICULTURE_BUILDING_BY_ID,
  buildCitadelTileFacility,
} from '../../src/services/realm/realmCitadelService.js';
import { resolveRealmPgUrl } from '../../src/services/realm/realmDbService.js';
import { resolveFogVisibilityMap } from '../../src/services/realm/realmLogisticsEngine.js';
import { computeMarchSupplyStatus } from '../../src/services/realm/realmMarchService.js';
import { createHexMapEngine } from '../../sumi-realm/src/mapEngine.js';
import {
  CIVIC_FACILITIES,
  validateTileFacilityBuild,
} from '../../sumi-realm/src/panels/citadelPanel.js';
import {
  computeLiveMarchSupplyStatus,
  computeMarchPreview,
} from '../../sumi-realm/src/panels/marchPanel.js';
import {
  buildBlindIconSurveyGroups,
} from '../../sumi-realm/src/panels/sandboxHarness.js';
import {
  SANDBOX_AGENTS_MAP,
  createSandboxApp,
  rewriteSqlForSandbox,
} from '../../scripts/start_v2_8_sandbox_playtest.mjs';

const { Pool } = pg;

test('Patch 1: Citadel agriculture facilities (ruong_lua, vuon_linh_qua, trai_gia_suc) preserve BUILDINGS_CATALOG=18 and unlock at Stage 1', async () => {
  assert.equal(BUILDINGS_CATALOG.length, 18);
  assert.equal(Object.keys(AGRICULTURE_BUILDING_BY_ID).length, 3);
  assert.equal(CIVIC_FACILITIES.length, 15);
  assert.equal(CIVIC_FACILITIES[4].id, 'tuong_thanh');

  for (const id of ['ruong_lua', 'vuon_linh_qua', 'trai_gia_suc']) {
    const check = validateTileFacilityBuild({ slotIndex: 0, facilityId: id, currentStage: 1 });
    assert.equal(check.valid, true, `${id} must unlock at Stage 1`);
  }

  const mockTx = {
    citadel: { citadel_id: 'cit_1', user_id: 'u1', center_q: 296, center_r: 558, level: 2, season_id: 'season_1' },
    facilities: [],
    seasonStage: 1,
  };
  const builtGrain = await buildCitadelTileFacility(mockTx, 'u1', 296, 558, 'ruong_lua', 0);
  const builtFruit = await buildCitadelTileFacility(mockTx, 'u1', 296, 558, 'vuon_linh_qua', 1);
  const builtRanch = await buildCitadelTileFacility(mockTx, 'u1', 296, 558, 'trai_gia_suc', 2);
  assert.equal(builtGrain.buildingId, 'agr_01_ruong_lua');
  assert.equal(builtFruit.buildingId, 'agr_02_vuon_linh_qua');
  assert.equal(builtRanch.buildingId, 'agr_03_trai_gia_suc');
  assert.equal(mockTx.facilities.length, 3);
});

test('Sandbox SQL Rewriter & Blind Icon Survey strictly isolate live schemas and zero-spoiler codes', () => {
  assert.equal(
    rewriteSqlForSandbox('SELECT * FROM realm.players JOIN public.users ON true;'),
    'SELECT * FROM realm_sandbox.players JOIN realm_sandbox.mock_users ON true;',
  );
  assert.throws(
    () => rewriteSqlForSandbox('SELECT * FROM public.user_loadouts;'),
    /SANDBOX_LIVE_SCHEMA_GUARD/,
  );

  const groups = buildBlindIconSurveyGroups();
  assert.equal(groups.length, 6);
  const totalIcons = groups.reduce((s, g) => s + g.items.length, 0);
  assert.equal(totalIcons >= 90, true);
  // Every blind item code must be neutral (letter + digits), never Vietnamese name spoilers
  for (const g of groups) {
    for (const item of g.items) {
      assert.match(item.code, /^[A-Z]\d{2}$/);
    }
  }
});

test('Hot-Add #1 & #2 Unit: Passed-through corridors clear fog to Layer 2 permanently & march supplies/EST survival drain accurately', () => {
  // Hot-Add #1: Backend resolveFogVisibilityMap & Frontend headless mapEngine clear passed-through corridors to Layer 2
  const farPassedHex = { q: 120, r: 220 };
  const farUntouchedHex = { q: 40, r: 40 };
  const fogBefore = resolveFogVisibilityMap({ exploredCorridors: [] }, [farPassedHex, farUntouchedHex], { isNight: false });
  assert.equal(fogBefore[0].layer, 0);
  assert.equal(fogBefore[1].layer, 0);

  const corridors = [[100, 220, 140, 220, 7]];
  const fogAfter = resolveFogVisibilityMap({ exploredCorridors: corridors }, [farPassedHex, farUntouchedHex], { isNight: true });
  assert.equal(fogAfter[0].layer, 2, 'Passed-through hex must stay Layer 2 even at night');
  assert.equal(fogAfter[1].layer, 0, 'Untouched hex must remain Fog Layer 0');

  const headlessMap = createHexMapEngine(null, null, { fogEnabled: true, showDemoCitadel: false });
  assert.equal(headlessMap.getFogLevel(120, 220), 0);
  headlessMap.setWorldState({ exploredCorridors: corridors, marches: [] });
  assert.equal(headlessMap.getFogLevel(120, 220), 2, 'Frontend map bitmap must clear passed-through corridor to fog === 2');
  assert.equal(headlessMap.getFogLevel(40, 40), 0, 'Untouched far hex must stay fog === 0');
  headlessMap.destroy();

  // Hot-Add #2: Backend & Frontend supply/survival math agree & decrease over time
  const t0 = Date.UTC(2026, 11, 16, 4, 0, 0);
  const mockMarch = {
    march_id: 'm_sup_1',
    mission_type: 'march',
    started_at: new Date(t0).toISOString(),
    eta_at: new Date(t0 + 10 * 3_600_000).toISOString(),
    units_json: { totalUnits: 100, avgFoodMult: 1, avgWaterMult: 1, stacks: [{ unitType: 'infantry', count: 100 }] },
    cargo_json: {
      foodTonsStart: 100,
      foodCapTons: 100,
      waterTonsStart: 10,
      waterCapTons: 10,
      suppliesStartedAt: new Date(t0).toISOString(),
      targetBiomeId: 1,
    },
  };
  const s0 = computeMarchSupplyStatus(mockMarch, t0, { seasonOverride: 'spring' });
  const s12 = computeMarchSupplyStatus(mockMarch, t0 + 12 * 3_600_000, { seasonOverride: 'spring' });
  assert.equal(s0.foodTonsLeft, 100);
  assert.equal(s0.waterTonsLeft, 10);
  assert.equal(s0.rationHoursLeft, 48); // Water runs out first at 48h
  assert.equal(s0.survivalHoursLeft > 80, true);
  assert.equal(s12.foodTonsLeft < s0.foodTonsLeft, true);
  assert.equal(s12.waterTonsLeft < s0.waterTonsLeft, true);
  assert.equal(s12.survivalHoursLeft < s0.survivalHoursLeft, true);

  const clientSup = computeLiveMarchSupplyStatus(
    { march_id: 'm_sup_1', totalUnits: 100, startedAt: mockMarch.started_at, etaAt: mockMarch.eta_at, supplies: s0 },
    t0 + 12 * 3_600_000,
    { season: 'spring' },
  );
  assert.equal(clientSup.foodTonsLeft < 100, true);
  assert.equal(clientSup.waterTonsLeft < 10, true);
  assert.equal(clientSup.survivalHoursLeft < s0.survivalHoursLeft, true);

  const prev = computeMarchPreview({
    units: { infantry: 100 },
    foodTons: 100,
    waterTons: 10,
    distanceHexes: 20,
  });
  assert.equal(prev.rationHoursLeft > 0, true);
  assert.equal(prev.survivalHoursLeft > prev.rationHoursLeft, true);
});

test('End-to-End Isolated realm_sandbox Integration: Farming, Training Lv.10, PvP Siege + Vassalage, Pet Auto-Retreat & Permadeath, Dual Time-Warp (0 live touch)', async () => {
  const { connectionString } = resolveRealmPgUrl('tuf', { env: process.env });
  const rawPool = new Pool({ connectionString, max: 6 });

  const livePlayersBefore = Number((await rawPool.query(`SELECT COUNT(*)::int AS cnt FROM realm.players;`)).rows[0].cnt);
  const liveSyncBefore = Number((await rawPool.query(`SELECT COALESCE(MAX(seq), 0)::bigint AS seq FROM realm.realm_sync_log;`)).rows[0].seq);

  const { app, sandboxPool } = await createSandboxApp({ rawPool, reset: true });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const api = async (agentKey, method, path, body = null) => {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'X-Sandbox-Agent': agentKey,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const json = await res.json();
    return { status: res.status, json };
  };

  try {
    // 1. Ong 1 & Ong 2 found Citadels + verify 5 Pets hydrated from mock_user_pets
    const p1Place = await api('ong_1', 'POST', '/api/realm/citadel/place', { q: 296, r: 558, name: 'Thành Ong 1' });
    assert.equal(p1Place.status, 200);
    const p2Place = await api('ong_2', 'POST', '/api/realm/citadel/place', { q: 244, r: 548, name: 'Thành Ong 2' });
    assert.equal(p2Place.status, 200);

    const st1 = await api('ong_1', 'GET', '/api/realm/state');
    assert.equal(st1.status, 200);
    assert.equal(st1.json.pets.length, 5);
    assert.equal(st1.json.otherCitadels.length, 4); // 3 bots + Ong 2

    // 2. Patch 1: Build Ruộng Lúa + Vườn Linh Quả + Trại Gia Súc -> 3/3 Nutrition + Spirit Fruit + Farm Harvest
    for (const [slot, fac] of [[0, 'ruong_lua'], [1, 'vuon_linh_qua'], [2, 'trai_gia_suc'], [3, 'benh_vien']]) {
      const bRes = await api('ong_1', 'POST', '/api/realm/citadel/facility', { q: 296, r: 558, slotIndex: slot, facilityId: fac });
      assert.equal(bRes.status, 200);
    }
    const harvRes = await api('ong_1', 'POST', '/api/realm/citadel/farm-harvest', {});
    assert.equal(harvRes.status, 200);
    assert.equal(harvRes.json.foodGain > 0, true);
    assert.equal(harvRes.json.rawGains.raw_01_lua_gao > 0, true);
    assert.equal(harvRes.json.rawGains.raw_03_gia_suc > 0, true);
    assert.equal(harvRes.json.rawGains.raw_07_linh_nhan_qua > 0, true);

    const st1AfterFarm = await api('ong_1', 'GET', '/api/realm/state');
    assert.equal(st1AfterFarm.json.citadel.foodGroups, 3);
    assert.equal(st1AfterFarm.json.citadel.hasSpiritFruit, true);

    // 3. Per-Agent Time-Warp isolates Ong 1 vs Ong 2 timers
    await api('ong_1', 'POST', '/api/realm/army/recruit', { unitType: 'infantry', qty: 10 });
    await api('ong_2', 'POST', '/api/realm/army/recruit', { unitType: 'cavalry', qty: 10 });
    await api('ong_1', 'POST', '/api/realm/sandbox/warp-self', { finishAll: true });
    const st1AfterWarp = await api('ong_1', 'GET', '/api/realm/state');
    const st2Unwarped = await api('ong_2', 'GET', '/api/realm/state');
    assert.equal(st1AfterWarp.json.recruitQueue.length, 0);
    assert.equal(st1AfterWarp.json.armyUnits.infantry, 30); // 20 starter + 10 recruited
    assert.equal(st2Unwarped.json.recruitQueue.length, 1); // Ong 2 queue untouched!

    // 3b. Hot-Add #1 & #2 Integration: March supplies drain on warp + passed-through corridor clears fog permanently
    const scoutMarch = await api('ong_1', 'POST', '/api/realm/marches/dispatch', {
      marchType: 'march',
      origin: { q: 296, r: 558 },
      target: { q: 230, r: 558 },
      units: { infantry: 20 },
    });
    assert.equal(scoutMarch.status, 200);
    const st1MidBefore = await api('ong_1', 'GET', '/api/realm/state');
    const activeM0 = st1MidBefore.json.marches.find((m) => m.march_id === scoutMarch.json.march.march_id);
    assert.ok(activeM0?.supplies, 'Active march must include live supplies payload');
    assert.equal(activeM0.supplies.foodTonsLeft > 0, true);
    assert.equal(activeM0.supplies.waterTonsLeft > 0, true);
    assert.equal(activeM0.supplies.survivalHoursLeft > 0, true);

    // Warp +90 minutes (trip is 66 * 3m = 198m, so still marching!) and verify food/water/survival decreased
    await api('ong_1', 'POST', '/api/realm/sandbox/warp-self', { minutes: 90 });
    const st1MidAfter = await api('ong_1', 'GET', '/api/realm/state');
    const activeM1 = st1MidAfter.json.marches.find((m) => m.march_id === scoutMarch.json.march.march_id);
    assert.ok(activeM1?.supplies, 'March still in-flight after 90m warp');
    assert.equal(activeM1.supplies.foodTonsLeft < activeM0.supplies.foodTonsLeft, true);
    assert.equal(activeM1.supplies.waterTonsLeft < activeM0.supplies.waterTonsLeft, true);
    assert.equal(activeM1.supplies.survivalHoursLeft < activeM0.supplies.survivalHoursLeft, true);

    // Finish round trip -> verify exploredCorridors persisted & midpoint (263, 558) has fog === 2 permanently
    await api('ong_1', 'POST', '/api/realm/sandbox/warp-self', { finishAll: true });
    const st1AfterReturn = await api('ong_1', 'GET', '/api/realm/state');
    assert.equal(Array.isArray(st1AfterReturn.json.exploredCorridors), true);
    assert.equal(st1AfterReturn.json.exploredCorridors.length >= 1, true);
    const checkMap = createHexMapEngine(null, null, { fogEnabled: true, showDemoCitadel: false });
    checkMap.setWorldState({ exploredCorridors: st1AfterReturn.json.exploredCorridors, marches: [] });
    assert.equal(checkMap.getFogLevel(263, 558), 2, 'Midpoint passed by Ong 1 march must stay fog-free (2) after return');
    assert.equal(checkMap.getFogLevel(50, 50), 0, 'Unvisited far corner must still have fog (0)');
    checkMap.destroy();

    // 4. World Time-Warp to Stage 3 -> Elite Training Lv.1 (Army + Pet) + Labyrinth Gate Town passive revenue
    const warpS3 = await api('ong_1', 'POST', '/api/realm/sandbox/warp-world', { setStage: 3 });
    assert.equal(warpS3.status, 200);
    assert.equal(warpS3.json.currentStage, 3);

    // Upgrade Ong 2 Citadel to Lv.2 to get extra slots, build Giáo Trường Tinh Nhuệ, then train Army & Pet
    await api('ong_2', 'POST', '/api/realm/citadel/upgrade', { targetLevel: 2 });
    const builtBar = await api('ong_2', 'POST', '/api/realm/citadel/facility', { q: 244, r: 548, slotIndex: 0, facilityId: 'trai_luyen_binh' });
    assert.equal(builtBar.status, 200);
    const trainArmy = await api('ong_2', 'POST', '/api/realm/army/train', { target: 'army' });
    assert.equal(trainArmy.status, 200);
    assert.equal(trainArmy.json.level, 1);
    const trainPet = await api('ong_2', 'POST', '/api/realm/army/train', { target: 'pet' });
    assert.equal(trainPet.status, 200);
    assert.equal(trainPet.json.level, 1);

    // 5. Patch 2: Full PvP Siege (Ong 2 invades Bot 1 at (268, 548)) -> Auto-Defense, 60% Spoils Burn, Vassalage & Battle Report
    await sandboxPool.query(
      `UPDATE realm.army_units SET count = 300 WHERE citadel_id = (SELECT citadel_id FROM realm.citadels WHERE user_id = $1 LIMIT 1) AND unit_type = 'infantry';`,
      [SANDBOX_AGENTS_MAP.ong_2.userId],
    );
    const siegeDispatch = await api('ong_2', 'POST', '/api/realm/marches/dispatch', {
      marchType: 'siege',
      confirmBreakShield: true,
      origin: { q: 244, r: 548 },
      target: { q: 268, r: 548 },
      units: { infantry: 280 },
    });
    assert.equal(siegeDispatch.status, 200);
    await api('ong_2', 'POST', '/api/realm/sandbox/warp-self', { finishAll: true });
    const st2AfterSiege = await api('ong_2', 'GET', '/api/realm/state');
    assert.equal(st2AfterSiege.json.battleReports.length >= 1, true);
    assert.equal(st2AfterSiege.json.battleReports[0].attackerWon, true);
    assert.equal(st2AfterSiege.json.battleReports[0].vassalized, true);
    assert.equal(st2AfterSiege.json.economy.pvpLootTl > 0, true);
    assert.equal(st2AfterSiege.json.vassalState.vassalsCount, 1);

    // 6. Patch 4: Independent Pet Deployment -> Auto-Retreat <= 25% HP & Isolated Sandbox Permadeath
    const st2Pets = st2AfterSiege.json.pets;
    const petRetreatTarget = st2Pets[1];
    const petLethalTarget = st2Pets[0];
    const ltBefore = Number((await sandboxPool.query(`SELECT linh_thach FROM realm_sandbox.mock_users WHERE user_id = $1;`, [SANDBOX_AGENTS_MAP.ong_2.userId])).rows[0].linh_thach);

    // 6a. Auto-retreat test
    const depRetreat = await api('ong_2', 'POST', '/api/realm/pets/deploy', {
      petId: petRetreatTarget.pet_id,
      confirmedPhrase: 'XÁC NHẬN SINH TỬ',
      target: { q: 254, r: 548 },
      forceAutoRetreatTest: true,
    });
    assert.equal(depRetreat.status, 200);
    await api('ong_2', 'POST', '/api/realm/sandbox/warp-self', { minutes: 45 });
    const st2Retreat = await api('ong_2', 'GET', '/api/realm/state');
    assert.equal(st2Retreat.json.marches.some((m) => m.status === 'retreating'), true);

    // 6b. Sandbox Permadeath test (destroys Pet + Chan Than weapon, preserves Cuu Cuc signature + refunds Vi Be LT into mock_users!)
    const depLethal = await api('ong_2', 'POST', '/api/realm/pets/deploy', {
      petId: petLethalTarget.pet_id,
      confirmedPhrase: 'XÁC NHẬN SINH TỬ',
      target: { q: 268, r: 548 },
      forceLethalTest: true,
    });
    assert.equal(depLethal.status, 200);
    await api('ong_2', 'POST', '/api/realm/sandbox/warp-self', { finishAll: true });
    const st2AfterDeath = await api('ong_2', 'GET', '/api/realm/state');
    assert.equal(st2AfterDeath.json.pets.some((p) => p.pet_id === petLethalTarget.pet_id), false, 'Dead pet must be deleted from sandbox squad');

    const ltAfter = Number((await sandboxPool.query(`SELECT linh_thach FROM realm_sandbox.mock_users WHERE user_id = $1;`, [SANDBOX_AGENTS_MAP.ong_2.userId])).rows[0].linh_thach);
    assert.equal(ltAfter, ltBefore + petLethalTarget.wallet_lt, 'Vi Be LT must refund 0% tax into mock_users');
    const survivingItems = (await sandboxPool.query(
      `SELECT item_id, is_signature, equipped_to_pet FROM realm_sandbox.mock_user_items WHERE user_id = $1 AND (equipped_to_pet = $2 OR (is_signature = TRUE AND equipped_to_pet IS NULL));`,
      [SANDBOX_AGENTS_MAP.ong_2.userId, String(petLethalTarget.pet_id)],
    )).rows;
    assert.equal(survivingItems.some((i) => i.item_id === 'weapon_chan_than_9'), false, 'Chan Than weapon must be destroyed on death');
    assert.equal(survivingItems.some((i) => i.is_signature === true && i.equipped_to_pet === null), true, 'Cuu Cuc signature must be preserved unequipped');

    // 7. Verify LIVE `realm.*` was 100% untouched
    const livePlayersAfter = Number((await rawPool.query(`SELECT COUNT(*)::int AS cnt FROM realm.players;`)).rows[0].cnt);
    const liveSyncAfter = Number((await rawPool.query(`SELECT COALESCE(MAX(seq), 0)::bigint AS seq FROM realm.realm_sync_log;`)).rows[0].seq);
    assert.equal(livePlayersAfter, livePlayersBefore);
    assert.equal(liveSyncAfter, liveSyncBefore);
  } finally {
    server.close();
    await rawPool.end();
  }
});
