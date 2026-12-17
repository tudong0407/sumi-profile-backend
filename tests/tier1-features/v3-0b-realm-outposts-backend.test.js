import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import express from 'express';

import {
  OUTPOST_SPECIALTIES,
  OUTPOST_LEVELS,
  OUTPOST_MAX_BY_CITADEL_LEVEL,
  OUTPOST_CONSTANTS,
  REFINED_GOOD_BY_ID,
  BUILDING_BY_ID,
} from '../../src/data/v28RealmCatalog.js';
import {
  SUPA_EXCLUDED as MIGRATE_SUPA_EXCLUDED,
  OUTPOST_SYNC_TABLES,
  V30_REALM_SYNC_TABLES,
  buildV30OutpostsSchemaStatements,
  runMigration as runV30OutpostsMigration,
} from '../../scripts/migrate_v3_0_outposts_schema.mjs';
import {
  SUPA_EXCLUDED as SYNC_SUPA_EXCLUDED,
  REALM_SYNC_TABLE_NAMES,
  catchupRealmPeerOrSnapshot,
} from '../../src/services/realm/realmSyncService.js';
import {
  AGRICULTURE_BUILDING_BY_ID,
  placeCitadel,
} from '../../src/services/realm/realmCitadelService.js';
import {
  computeOutpostHexes,
  getMaxOutpostsForCitadelLevel,
  getOutpostSpecs,
  isBuildingAllowedInOutpost,
  validateOutpostPlacement,
  dispatchFoundOutpostMarch,
  completeFoundOutpostOnArrival,
  upgradeOutpost,
  buildOutpostTileFacility,
  canAccessOutpostResupply,
  resupplyUnitsAtOutpost,
  abandonOutpost,
  resolveMiningCampHarvestBonus,
} from '../../src/services/realm/realmOutpostService.js';
import {
  computeOutpostProduction,
  settleOutpostUpkeepAndDecay,
  computeMiningCampHarvestDuration,
  evaluateAutoConvoyDispatch,
  resolveFogVisibilityMap,
} from '../../src/services/realm/realmLogisticsEngine.js';
import {
  createMarch,
  settleArrivedOrBlockedMarches,
  resupplyMarchAtFriendlyOutpost,
  resolveReturnDestination,
} from '../../src/services/realm/realmMarchService.js';
import {
  scanOutpostRadarAndEnqueueDm,
  resolveOutpostSupplyCutRaid,
} from '../../src/services/realm/realmSiegeAndPetService.js';
import { formatRadarWarningDmEmbed } from '../../src/services/realm/realmDiscordHubService.js';
import { mountRealmRoutes } from '../../src/services/realm/realmGatewayMiddleware.js';
import { hexDistance, isInsideNoBaseCore, getTile } from '../../src/services/realm/realmWorldEngine.js';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

function signEdgeHeaders(secret, userId, { username = 'fuyumi', globalName = 'Fuyumi', tsMs = Date.now() } = {}) {
  const ts = String(tsMs);
  const sig = crypto.createHmac('sha256', secret).update(`${userId}:${ts}`).digest('hex');
  return {
    'x-sumi-wiki-user-id': String(userId),
    'x-sumi-wiki-username': username,
    'x-sumi-wiki-global-name': globalName,
    'x-sumi-wiki-avatar': '',
    'x-sumi-wiki-auth-ts': ts,
    'x-sumi-wiki-auth-sig': sig,
  };
}

function findSafeLandHex(startQ, startR, { insideCore = false, minCapDist = 11, maxTries = 200, seasonSeed = 20261214 } = {}) {
  for (let dq = 0; dq <= maxTries; dq += 1) {
    for (let dr = 0; dr <= 20; dr += 1) {
      const q = startQ + dq;
      const r = startR + dr;
      if (q < 10 || q > 890 || r < 10 || r > 890) continue;
      if (insideCore && !isInsideNoBaseCore(q, r)) continue;
      if (!insideCore && isInsideNoBaseCore(q, r)) continue;
      if (hexDistance(q, r, 450, 450) <= minCapDist) continue;
      const tile = getTile(q, r, seasonSeed);
      if (tile.water || tile.hasMine || tile.biomeId === 0) continue;
      return { q, r, tile };
    }
  }
  throw new Error('Could not find safe test land hex');
}

// ---------------------------------------------------------------------------
// 1. Catalog definitions (exact verbatim Phase 3.0B spec values)
// ---------------------------------------------------------------------------
test('Phase 3.0B Catalog: OUTPOST_MAX_BY_CITADEL_LEVEL, OUTPOST_SPECIALTIES, OUTPOST_LEVELS & OUTPOST_CONSTANTS match spec verbatim', () => {
  assert.deepEqual(OUTPOST_MAX_BY_CITADEL_LEVEL, {
    1: 1,
    2: 1,
    3: 2,
    4: 2,
    5: 3,
    6: 3,
    7: 4,
    8: 4,
  });

  // 3 Specialties
  assert.deepEqual(Object.keys(OUTPOST_SPECIALTIES).sort(), ['farm_estate', 'mining_camp', 'supply_fort']);
  assert.equal(OUTPOST_SPECIALTIES.farm_estate.foodWaterYieldMult, 1.2);
  assert.equal(OUTPOST_SPECIALTIES.farm_estate.spoilageReductionPct, 30);
  assert.equal(OUTPOST_SPECIALTIES.supply_fort.garrisonCapMult, 1.5);
  assert.equal(OUTPOST_SPECIALTIES.supply_fort.wallDefMult, 1.2);
  assert.equal(OUTPOST_SPECIALTIES.supply_fort.nightFatiguePct, 0);
  assert.equal(OUTPOST_SPECIALTIES.supply_fort.nightCampDefBonusPct, 25);
  assert.equal(OUTPOST_SPECIALTIES.supply_fort.visionRadius, 10);
  assert.equal(OUTPOST_SPECIALTIES.supply_fort.watchtowerVisionRadius, 16);
  assert.equal(OUTPOST_SPECIALTIES.mining_camp.rawWarehouseCapMult, 1.6);
  assert.equal(OUTPOST_SPECIALTIES.mining_camp.mineHarvestRadius, 20);
  assert.equal(OUTPOST_SPECIALTIES.mining_camp.mineHarvestTimeReductionPct, 25);

  // Validate all specialty building IDs exist in catalog
  for (const spec of Object.values(OUTPOST_SPECIALTIES)) {
    for (const bId of spec.allowedBuildings) {
      assert.ok(BUILDING_BY_ID[bId] || AGRICULTURE_BUILDING_BY_ID[bId], `Unknown allowed building ${bId}`);
    }
  }

  // 3 Levels Lv.1..3
  assert.equal(OUTPOST_LEVELS[1].minStage, 1);
  assert.equal(OUTPOST_LEVELS[1].hexes, 1);
  assert.equal(OUTPOST_LEVELS[1].slots, 4);
  assert.equal(OUTPOST_LEVELS[1].garrisonCap, 100);
  assert.equal(OUTPOST_LEVELS[1].fortGarrisonCap, 150);
  assert.equal(OUTPOST_LEVELS[1].foodCap, 400);
  assert.equal(OUTPOST_LEVELS[1].waterCap, 300);
  assert.equal(OUTPOST_LEVELS[1].rawCap, 300);
  assert.equal(OUTPOST_LEVELS[1].campRawCap, 480);
  assert.equal(OUTPOST_LEVELS[1].def, 120);
  assert.equal(OUTPOST_LEVELS[1].hp, 600);
  assert.equal(OUTPOST_LEVELS[1].upkeepTlPerDay, 120);

  assert.equal(OUTPOST_LEVELS[2].minStage, 2);
  assert.equal(OUTPOST_LEVELS[2].hexes, 2);
  assert.equal(OUTPOST_LEVELS[2].slots, 8);
  assert.equal(OUTPOST_LEVELS[2].garrisonCap, 200);
  assert.equal(OUTPOST_LEVELS[2].fortGarrisonCap, 300);
  assert.equal(OUTPOST_LEVELS[2].foodCap, 800);
  assert.equal(OUTPOST_LEVELS[2].waterCap, 600);
  assert.equal(OUTPOST_LEVELS[2].rawCap, 700);
  assert.equal(OUTPOST_LEVELS[2].campRawCap, 1120);
  assert.equal(OUTPOST_LEVELS[2].def, 220);
  assert.equal(OUTPOST_LEVELS[2].hp, 1100);
  assert.equal(OUTPOST_LEVELS[2].upgradeCostTl, 2000);
  assert.deepEqual(OUTPOST_LEVELS[2].materials, { ref_19_vat_lieu_tuong: 18, ref_20_da_khac_an: 10 });
  assert.equal(OUTPOST_LEVELS[2].upkeepTlPerDay, 180);

  assert.equal(OUTPOST_LEVELS[3].minStage, 3);
  assert.equal(OUTPOST_LEVELS[3].hexes, 3);
  assert.equal(OUTPOST_LEVELS[3].slots, 12);
  assert.equal(OUTPOST_LEVELS[3].garrisonCap, 300);
  assert.equal(OUTPOST_LEVELS[3].fortGarrisonCap, 450);
  assert.equal(OUTPOST_LEVELS[3].foodCap, 1200);
  assert.equal(OUTPOST_LEVELS[3].waterCap, 900);
  assert.equal(OUTPOST_LEVELS[3].rawCap, 1200);
  assert.equal(OUTPOST_LEVELS[3].campRawCap, 1920);
  assert.equal(OUTPOST_LEVELS[3].def, 340);
  assert.equal(OUTPOST_LEVELS[3].hp, 1700);
  assert.equal(OUTPOST_LEVELS[3].upgradeCostTl, 3600);
  assert.deepEqual(OUTPOST_LEVELS[3].materials, {
    ref_19_vat_lieu_tuong: 28,
    ref_20_da_khac_an: 18,
    ref_17_thep_tinh_luyen: 12,
  });
  assert.equal(OUTPOST_LEVELS[3].upkeepTlPerDay, 260);

  // Constants
  assert.equal(OUTPOST_CONSTANTS.MIN_FOUNDING_WORKERS, 10);
  assert.equal(OUTPOST_CONSTANTS.FOUNDING_COST_TL, 1200);
  assert.deepEqual(OUTPOST_CONSTANTS.FOUNDING_MATERIALS, {
    ref_19_vat_lieu_tuong: 10,
    ref_21_go_dong_xe: 10,
  });
  for (const itemId of Object.keys(OUTPOST_CONSTANTS.FOUNDING_MATERIALS)) {
    assert.ok(REFINED_GOOD_BY_ID[itemId]);
  }
  assert.equal(OUTPOST_CONSTANTS.MIN_SPACING_HEXES, 4);
  assert.equal(OUTPOST_CONSTANTS.MIN_CAPITAL_CENTER_DISTANCE, 10);
  assert.equal(OUTPOST_CONSTANTS.CORE_UPKEEP_SURCHARGE_PCT, 30);
  assert.equal(OUTPOST_CONSTANTS.DISMANTLE_REFUND_RATIO, 0.4);
  assert.equal(OUTPOST_CONSTANTS.AUTO_CONVOY_SAFETY_FLOOR_PCT, 25);
  assert.equal(OUTPOST_CONSTANTS.PVP_LOOT_RATIO, 0.5);
  assert.equal(OUTPOST_CONSTANTS.RADAR_BASE_HEXES, 24);
  assert.equal(OUTPOST_CONSTANTS.RADAR_WATCHTOWER_HEXES, 36);
  assert.equal(OUTPOST_CONSTANTS.RUIN_CODEX_ID, 'vg_bld_phe_tich');
});

// ---------------------------------------------------------------------------
// 2. Migration Script & LAN Sync SUPA_EXCLUDED === true
// ---------------------------------------------------------------------------
test('migrate_v3_0_outposts_schema & realmSyncService enforce SUPA_EXCLUDED === true and register outposts + outpost_tiles', async () => {
  assert.equal(MIGRATE_SUPA_EXCLUDED, true);
  assert.equal(SYNC_SUPA_EXCLUDED, true);
  assert.equal(REALM_SYNC_TABLE_NAMES.includes('outposts'), true);
  assert.equal(REALM_SYNC_TABLE_NAMES.includes('outpost_tiles'), true);
  assert.equal(OUTPOST_SYNC_TABLES.length, 2);
  assert.equal(V30_REALM_SYNC_TABLES.length, 15);

  const sql = buildV30OutpostsSchemaStatements('legacy').join('\n');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS realm\.outposts/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS realm\.outpost_tiles/i);
  assert.match(sql, /ALTER TABLE realm\.marches ADD COLUMN IF NOT EXISTS from_outpost_id TEXT/i);
  assert.match(sql, /ALTER TABLE realm\.marches ADD COLUMN IF NOT EXISTS to_outpost_id TEXT/i);
  assert.match(sql, /ALTER TABLE realm\.marches ADD COLUMN IF NOT EXISTS relay_meta JSONB/i);
  assert.match(sql, /trg_realm_sync_capture.*ON realm\."outposts"/is);
  assert.match(sql, /trg_realm_sync_capture.*ON realm\."outpost_tiles"/is);
  assert.equal(/public\.sumi_sync_log/i.test(sql), false, 'Must NEVER touch public.sumi_sync_log');

  await assert.rejects(() => runV30OutpostsMigration(['--target', 'supa', '--dry-run']), /SUPA_FORBIDDEN_FOR_REALM/);
  await assert.rejects(() => runV30OutpostsMigration(['--target', 'all', '--dry-run']), /SUPA_FORBIDDEN_FOR_REALM/);

  const dry = await runV30OutpostsMigration(['--target', 'both', '--dry-run']);
  assert.equal(dry.mode, 'dry-run');
  assert.equal(dry.applied, false);
  assert.equal(dry.supaExcluded, true);
  assert.deepEqual(dry.targets, ['legacy', 'tuf']);
  assert.ok(dry.statementCount >= 10);

  // Snapshot catchup accepts outposts and outpost_tiles cleanly
  const snapPool = {
    async query(q) {
      if (/MAX\(seq\)/i.test(q)) return { rows: [{ max_seq: 10, state_seq: 10 }] };
      return { rows: [] };
    },
  };
  const snapRes = await catchupRealmPeerOrSnapshot(
    snapPool,
    async () => ({
      mode: 'snapshot',
      minAvailableSeq: 500,
      latestSeq: 600,
      snapshot: {
        outposts: [{ outpost_id: 'op_1', season_id: 'season_1', specialty: 'farm_estate' }],
        outpost_tiles: [{ tile_key: 'op_1:280,550:0', season_id: 'season_1', outpost_id: 'op_1' }],
      },
    }),
    { nodeName: 'tuf', roleOverride: 'tuf' },
  );
  assert.equal(snapRes.usedSnapshot, true);
  assert.deepEqual(snapRes.appliedTables.sort(), ['outpost_tiles', 'outposts']);
});

// ---------------------------------------------------------------------------
// 3. Outpost Placement, Core +30% Upkeep, Found-March Arrival, Upgrade, Allowlists & Abandon 40% Refund
// ---------------------------------------------------------------------------
test('Outpost founding requires real found_outpost march (>=10 workers, 1200 TL, 10 ref_19, 10 ref_21), allows 250x250 core (r>10) at +30% upkeep, enforces caps & allowlists, and refunds 40% on abandon', async () => {
  const start = Date.UTC(2026, 11, 1, 0, 0, 0);
  const safeOuter = findSafeLandHex(260, 520, { insideCore: false });
  const safeCore = findSafeLandHex(470, 450, { insideCore: true, minCapDist: 11 });
  assert.equal(isInsideNoBaseCore(safeCore.q, safeCore.r), true);
  assert.ok(hexDistance(safeCore.q, safeCore.r, 450, 450) > 10);

  const tx = {
    existingCitadels: [],
    players: [],
    outposts: [],
    outpostTiles: [],
    marches: [],
    armyUnits: [
      { citadel_id: null, unit_type: 'worker', count: 30 },
      { citadel_id: null, unit_type: 'infantry', count: 50 },
    ],
  };
  const cit = await placeCitadel(tx, 'u_founder', 296, 558, { nowMs: start });
  tx.citadel = cit;
  tx.player = tx.players[0];
  tx.player.tri_linh = 20_000;
  tx.armyUnits.forEach((a) => { a.citadel_id = cit.citadel_id; });
  cit.inventory_json = {
    ref_19_vat_lieu_tuong: 100,
    ref_21_go_dong_xe: 50,
    ref_20_da_khac_an: 50,
    ref_17_thep_tinh_luyen: 30,
  };

  // Placement rejections: unrevealed fog !== 2, capital r <= 10, < 4 hex from Citadel, < 4 hex from Trade City
  assert.throws(
    () => validateOutpostPlacement(tx, 'u_founder', safeOuter.q, safeOuter.r, 'farm_estate', { fog: 1, citadel: cit }),
    /OUTPOST_TILE_NOT_REVEALED/,
  );
  assert.throws(
    () => validateOutpostPlacement(tx, 'u_founder', 455, 450, 'supply_fort', { fog: 2, citadel: cit }),
    /OUTPOST_TOO_CLOSE_TO_CAPITAL/,
  );
  assert.throws(
    () => validateOutpostPlacement(tx, 'u_founder', 298, 558, 'farm_estate', { fog: 2, citadel: cit }),
    /OUTPOST_TOO_CLOSE_TO_CITADEL/,
  );
  // Biome 1 Trade City is at (318, 552); (319, 552) is distance 1 < 4
  assert.throws(
    () => validateOutpostPlacement(tx, 'u_founder', 319, 552, 'farm_estate', { fog: 2, citadel: cit }),
    /OUTPOST_TOO_CLOSE_TO_TRADE_CITY/,
  );

  // Core placement (r > 10 inside 250x250) IS ALLOWED with +30% upkeep (120 * 1.3 = 156 TL/day)
  const coreVal = validateOutpostPlacement(tx, 'u_founder', safeCore.q, safeCore.r, 'supply_fort', { fog: 2, citadel: cit });
  assert.equal(coreVal.valid, true);
  assert.equal(coreVal.isInCore, true);
  assert.equal(coreVal.upkeepSurchargePct, 30);
  assert.equal(coreVal.upkeepTlPerDay, 156);

  // Rejects founding with < 10 workers
  await assert.rejects(
    () => dispatchFoundOutpostMarch(tx, 'u_founder', {
      q: safeCore.q,
      r: safeCore.r,
      specialty: 'supply_fort',
      name: 'Quân Trại Lõi Đế Đô',
      units: [{ unitType: 'worker', count: 9 }],
      fog: 2,
    }, start),
    /OUTPOST_MIN_WORKERS_REQUIRED/,
  );

  // Founding march dispatches cleanly, deducts 1200 TL + 10 ref_19 + 10 ref_21, does NOT spawn yet
  const foundDispatch = await dispatchFoundOutpostMarch(tx, 'u_founder', {
    q: safeCore.q,
    r: safeCore.r,
    specialty: 'supply_fort',
    name: 'Quân Trại Lõi Đế Đô',
    units: [
      { unitType: 'worker', count: 10 },
      { unitType: 'infantry', count: 20 },
    ],
    fog: 2,
    hasBridge: true,
  }, start);
  assert.equal(foundDispatch.ok, true);
  assert.equal(foundDispatch.spawned, false, 'Outpost must NOT spawn before arrival');
  assert.equal(foundDispatch.march.mission_type, 'found_outpost');
  assert.equal(tx.outposts.length, 0);
  assert.equal(tx.player.tri_linh, 18_800);
  assert.equal(cit.inventory_json.ref_19_vat_lieu_tuong, 90);
  assert.equal(cit.inventory_json.ref_21_go_dong_xe, 40);

  // Citadel Lv.1 cap = 1 (in-flight found_outpost counts toward cap!)
  await assert.rejects(
    () => dispatchFoundOutpostMarch(tx, 'u_founder', {
      q: safeOuter.q,
      r: safeOuter.r,
      specialty: 'farm_estate',
      units: [{ unitType: 'worker', count: 10 }],
      fog: 2,
    }, start),
    /OUTPOST_CAP_REACHED/,
  );

  // Arrive -> Outpost spawns Lv.1!
  const etaMs = Date.parse(foundDispatch.march.eta_at);
  const arrived = await completeFoundOutpostOnArrival(tx, foundDispatch.march, etaMs);
  assert.equal(arrived.ok, true);
  assert.equal(arrived.spawned, true);
  assert.equal(tx.outposts.length, 1);
  const op = arrived.outpost;
  assert.equal(op.level, 1);
  assert.equal(op.specialty, 'supply_fort');
  assert.equal(op.status, 'active');
  assert.equal(op.def_power, 144); // 120 * 1.2 for supply_fort
  assert.equal(op.garrison_json.worker, 10);
  assert.equal(op.garrison_json.infantry, 20);
  assert.equal(getOutpostSpecs('supply_fort', 1, [], { isInCore: true }).garrisonCap, 150);
  assert.equal(getOutpostSpecs('supply_fort', 1, [], { isInCore: true }).upkeepTlPerDay, 156);

  // Building allowlist & forbidden building guards
  assert.equal(isBuildingAllowedInOutpost('supply_fort', 'bld_18_lo_tinh_luyen'), false);
  assert.equal(isBuildingAllowedInOutpost('supply_fort', 'bld_15_cong_me_cung'), false);
  assert.equal(isBuildingAllowedInOutpost('supply_fort', 'bld_17_trai_luyen_binh'), false);
  assert.equal(isBuildingAllowedInOutpost('supply_fort', 'agr_03_trai_gia_suc'), false);
  assert.equal(isBuildingAllowedInOutpost('supply_fort', 'bld_11_benh_vien'), true);
  assert.equal(isBuildingAllowedInOutpost('farm_estate', 'bld_11_benh_vien'), false);
  assert.equal(isBuildingAllowedInOutpost('farm_estate', 'agr_02_vuon_linh_qua'), true);

  await assert.rejects(
    () => buildOutpostTileFacility(tx, 'u_founder', op.outpost_id, safeCore.q, safeCore.r, 'bld_18_lo_tinh_luyen', 0, { seasonStage: 3 }),
    /OUTPOST_BUILDING_FORBIDDEN/,
  );
  await assert.rejects(
    () => buildOutpostTileFacility(tx, 'u_founder', op.outpost_id, safeCore.q, safeCore.r, 'agr_03_trai_gia_suc', 0, { seasonStage: 3 }),
    /OUTPOST_SPECIALTY_BUILDING_FORBIDDEN/,
  );

  // Valid build: Watchtower in slot 0
  const builtWt = await buildOutpostTileFacility(tx, 'u_founder', op.outpost_id, safeCore.q, safeCore.r, 'bld_10_thap_trinh_sat', 0, { seasonStage: 1 });
  assert.equal(builtWt.ok, true);
  assert.equal(tx.outpostTiles.length, 1);

  // Upgrade Lv.1 -> Lv.2 blocked in Stage 1, succeeds in Stage 2 (2000 TL + 18 ref_19 + 10 ref_20 -> 2 hexes / 8 slots)
  await assert.rejects(
    () => upgradeOutpost(tx, 'u_founder', op.outpost_id, { seasonStage: 1, nowMs: etaMs }),
    /STAGE_LOCKED/,
  );
  const up2 = await upgradeOutpost(tx, 'u_founder', op.outpost_id, { seasonStage: 2, nowMs: start + 4 * DAY_MS });
  assert.equal(up2.ok, true);
  assert.equal(up2.outpost.level, 2);
  assert.equal(computeOutpostHexes(safeCore.q, safeCore.r, 2).length, 2);
  assert.equal(cit.inventory_json.ref_19_vat_lieu_tuong, 72); // 90 - 18
  assert.equal(cit.inventory_json.ref_20_da_khac_an, 40); // 50 - 10

  // Upgrade Lv.2 -> Lv.3 blocked in Stage 2, succeeds in Stage 3 (3600 TL + 28 ref_19 + 18 ref_20 + 12 ref_17 -> 3 hexes / 12 slots)
  await assert.rejects(
    () => upgradeOutpost(tx, 'u_founder', op.outpost_id, { seasonStage: 2, nowMs: start + 4 * DAY_MS }),
    /STAGE_LOCKED/,
  );
  const up3 = await upgradeOutpost(tx, 'u_founder', op.outpost_id, { seasonStage: 3, nowMs: start + 7 * DAY_MS });
  assert.equal(up3.ok, true);
  assert.equal(up3.outpost.level, 3);
  assert.equal(computeOutpostHexes(safeCore.q, safeCore.r, 3).length, 3);
  assert.equal(up3.outpost.max_hp, 1700);
  assert.equal(cit.inventory_json.ref_19_vat_lieu_tuong, 44); // 72 - 28
  assert.equal(cit.inventory_json.ref_20_da_khac_an, 22); // 40 - 18
  assert.equal(cit.inventory_json.ref_17_thep_tinh_luyen, 18); // 30 - 12

  // Citadel Lv.7 allows 4 outposts
  assert.equal(getMaxOutpostsForCitadelLevel(2), 1);
  assert.equal(getMaxOutpostsForCitadelLevel(3), 2);
  assert.equal(getMaxOutpostsForCitadelLevel(5), 3);
  assert.equal(getMaxOutpostsForCitadelLevel(7), 4);

  // Abandon Lv.3 Outpost -> refunds 40% of cumulative invested materials:
  // Total invested: ref_19 = 10+18+28 = 56 (40% = 22), ref_21 = 10 (40% = 4), ref_20 = 10+18 = 28 (40% = 11), ref_17 = 12 (40% = 4)
  op.food_stock = 120;
  op.water_stock = 80;
  const abandoned = await abandonOutpost(tx, 'u_founder', op.outpost_id, start + 8 * DAY_MS);
  assert.equal(abandoned.ok, true);
  assert.deepEqual(abandoned.refundedMaterials, {
    ref_19_vat_lieu_tuong: 22,
    ref_21_go_dong_xe: 4,
    ref_20_da_khac_an: 11,
    ref_17_thep_tinh_luyen: 4,
  });
  assert.equal(cit.inventory_json.ref_19_vat_lieu_tuong, 66); // 44 + 22
  assert.equal(cit.inventory_json.ref_21_go_dong_xe, 44); // 40 + 4
  assert.equal(cit.inventory_json.ref_20_da_khac_an, 33); // 22 + 11
  assert.equal(cit.inventory_json.ref_17_thep_tinh_luyen, 22); // 18 + 4
  assert.ok(abandoned.evacuationMarch, 'Surviving garrison must dispatch back to main Citadel');
  assert.equal(abandoned.evacuationMarch.to_q, cit.center_q);
  assert.equal(abandoned.evacuationMarch.to_r, cit.center_r);
  assert.equal(abandoned.evacuationMarch.units_json.totalUnits, 30);
  assert.equal(tx.outposts.length, 0, 'Abandoned outpost removed from map');
});

// ---------------------------------------------------------------------------
// 4. Local Production, Mining Camp -25% Harvest Time, Vision, Upkeep/Decay/Ruin & Stage 2+ Auto-Convoy (25% floor)
// ---------------------------------------------------------------------------
test('Outpost Logistics: farm_estate +20%/-30% spoilage, mining_camp +60% cap & -25% harvest within 20 hexes, 24h/48h/72h/24h decay, and Stage 2+ Auto-Convoy 25% safety floor', () => {
  const start = Date.UTC(2026, 11, 1, 0, 0, 0);
  // Biome 9 (Phì Nhiêu Giang Châu, soilScore=5) near (527, 538)
  const farmOp = {
    outpost_id: 'op_farm',
    specialty: 'farm_estate',
    center_q: 527,
    center_r: 545,
    biome_id: 9,
    level: 1,
    food_stock: 100,
    water_stock: 100,
    status: 'active',
    last_upkeep_at: new Date(start).toISOString(),
  };
  const campOp = {
    ...farmOp,
    outpost_id: 'op_camp',
    specialty: 'mining_camp',
  };
  const facs = [
    { building_id: 'agr_01_ruong_lua', building_level: 1 },
    { building_id: 'bld_13_gieng_nuoc', building_level: 1 },
  ];

  const prodFarm = computeOutpostProduction(farmOp, facs, 'summer', 4, { seasonSeed: 20261214 });
  const prodCamp = computeOutpostProduction(campOp, facs, 'summer', 4, { seasonSeed: 20261214 });
  assert.ok(prodFarm.foodGain > prodCamp.foodGain, 'farm_estate must yield +20% more food');
  assert.ok(prodFarm.waterGain > prodCamp.waterGain, 'farm_estate must yield +20% more water');
  assert.equal(Number((prodFarm.effectiveSpoilageMult / prodCamp.effectiveSpoilageMult).toFixed(2)), 0.7);
  assert.equal(prodCamp.rawCap, 480);
  assert.equal(prodFarm.rawCap, 300);

  // Mining camp -25% harvest time strictly within <= 20 hexes
  const nearMine = { q: campOp.center_q + 20, r: campOp.center_r };
  const farMine = { q: campOp.center_q + 21, r: campOp.center_r };
  assert.equal(computeMiningCampHarvestDuration(100, campOp, nearMine), 75);
  assert.equal(computeMiningCampHarvestDuration(100, campOp, farMine), 100);
  assert.equal(resolveMiningCampHarvestBonus(campOp, nearMine).timeReductionPct, 25);
  assert.equal(resolveMiningCampHarvestBonus(campOp, farMine).applies, false);

  // Vision integration: supply_fort grants 10 hexes base, 16 hexes with Watchtower
  const fortNoWt = { outpost_id: 'op_f1', specialty: 'supply_fort', center_q: 200, center_r: 200, level: 1, status: 'active', facilities: [] };
  const fortWithWt = { ...fortNoWt, facilities: [{ building_id: 'bld_10_thap_trinh_sat', building_level: 1 }] };
  const visBase = resolveFogVisibilityMap({ outposts: [fortNoWt] }, [{ q: 210, r: 200 }, { q: 211, r: 200 }], { isNight: false });
  assert.equal(visBase.find((e) => e.q === 210).fog, 2);
  assert.equal(visBase.find((e) => e.q === 211).fog, 0);
  const visWt = resolveFogVisibilityMap({ outposts: [fortWithWt] }, [{ q: 216, r: 200 }, { q: 217, r: 200 }], { isNight: false });
  assert.equal(visWt.find((e) => e.q === 216).fog, 2);
  assert.equal(visWt.find((e) => e.q === 217).fog, 0);

  // Upkeep 24h -> Decaying 48h (-50% yield, outbound blocked) -> Ruined 72h -> Cleanup +24h
  const brokePlayer = { player_id: 'p_broke', tri_linh: 0, pvp_spoils_tl: 0, meta: {} };
  const coreOp = {
    outpost_id: 'op_core_decay',
    specialty: 'farm_estate',
    center_q: 470,
    center_r: 450,
    level: 1,
    status: 'active',
    last_upkeep_at: new Date(start).toISOString(),
  };

  const at48h = settleOutpostUpkeepAndDecay(coreOp, brokePlayer, start + 48 * HOUR_MS);
  assert.equal(at48h.isInCore, true);
  assert.equal(at48h.upkeepPerDayTl, 156); // 120 * 1.3
  assert.equal(at48h.status, 'decaying');
  assert.equal(at48h.yieldMult, 0.5);
  assert.equal(at48h.outboundBlocked, true);

  const decayedProd = computeOutpostProduction(coreOp, facs, 'summer', 4, { seasonSeed: 20261214 });
  assert.equal(decayedProd.yieldMult, 0.5);

  const at72h = settleOutpostUpkeepAndDecay(coreOp, brokePlayer, start + 72 * HOUR_MS);
  assert.equal(at72h.status, 'ruined');
  assert.equal(at72h.ruinCodexId, 'vg_bld_phe_tich');
  assert.equal(at72h.shouldCleanup, false);

  const at96h = settleOutpostUpkeepAndDecay(coreOp, brokePlayer, start + 96 * HOUR_MS);
  assert.equal(at96h.shouldCleanup, true, 'Ruined outpost must clean up after 24h');

  // Auto-Convoy: Stage 1 locked; Stage 2+ respects 25% source safety floor!
  const acOutpost = {
    outpost_id: 'op_ac',
    specialty: 'farm_estate',
    level: 1,
    status: 'active',
    auto_convoy_json: {
      enabled: true,
      intervalHours: 6,
      safetyFloorPct: 25,
      foodQty: 250,
      waterQty: 200,
      lastRunAt: new Date(start).toISOString(),
      escortUnits: { infantry: 5 },
      workersCount: 5,
    },
  };
  const stage1Blocked = evaluateAutoConvoyDispatch(
    acOutpost,
    { food: 350, water: 280, capFood: 400, capWater: 300, availableUnits: { infantry: 10, worker: 10 } },
    { foodRoom: 500, waterRoom: 500 },
    { stage: 1 },
    start + 6 * HOUR_MS,
  );
  assert.equal(stage1Blocked.shouldDispatch, false);
  assert.equal(stage1Blocked.reason, 'STAGE_LOCKED');

  // At 25% floor exactly (100/400 food, 75/300 water) -> MUST pause and NOT drain source!
  const atFloor = evaluateAutoConvoyDispatch(
    acOutpost,
    { food: 100, water: 75, capFood: 400, capWater: 300, availableUnits: { infantry: 10, worker: 10 } },
    { foodRoom: 500, waterRoom: 500 },
    { stage: 2 },
    start + 6 * HOUR_MS,
  );
  assert.equal(atFloor.shouldDispatch, false);
  assert.equal(atFloor.reason, 'SOURCE_BELOW_SAFETY_FLOOR');

  // Above floor (300/400 food, 200/300 water) requesting 250 food / 200 water -> clamps so 100 food (25%) & 75 water (25%) remain!
  const aboveFloor = evaluateAutoConvoyDispatch(
    acOutpost,
    { food: 300, water: 200, capFood: 400, capWater: 300, availableUnits: { infantry: 10, worker: 10 } },
    { foodRoom: 500, waterRoom: 500 },
    { stage: 2 },
    start + 6 * HOUR_MS,
  );
  assert.equal(aboveFloor.shouldDispatch, true);
  assert.equal(aboveFloor.payload.food, 200);
  assert.equal(aboveFloor.payload.water, 125);
  assert.equal(aboveFloor.remainingSourceAfter.food, 100);
  assert.equal(aboveFloor.remainingSourceAfter.water, 75);
});

// ---------------------------------------------------------------------------
// 5. Pinned Review Focus #3: Returning March Reroutes to Main Citadel when Origin Outpost is Razed
// ---------------------------------------------------------------------------
test('test_returning_march_reroutes_to_main_citadel_when_origin_outpost_is_razed', async () => {
  const start = Date.UTC(2026, 11, 1, 8, 0, 0);
  const mainCitadel = {
    citadel_id: 'cit_main_1',
    season_id: 'season_1',
    player_id: 'season_1:u_relay',
    user_id: 'u_relay',
    center_q: 296,
    center_r: 558,
    level: 3,
    food_stock: 200,
    water_stock: 200,
    inventory_json: { raw_11_quang_sat_dong: 10 },
  };
  const originOutpost = {
    outpost_id: 'op_origin_1',
    season_id: 'season_1',
    player_id: 'season_1:u_relay',
    user_id: 'u_relay',
    name: 'Trạm Tiền Tuyến A',
    specialty: 'mining_camp',
    center_q: 280,
    center_r: 550,
    level: 1,
    status: 'active',
    food_stock: 150,
    water_stock: 100,
    garrison_json: {},
    inventory_json: {},
  };
  const tx = {
    citadel: mainCitadel,
    citadels: [mainCitadel],
    outposts: [originOutpost],
    marches: [],
    armyUnits: [
      { citadel_id: 'cit_main_1', unit_type: 'infantry', count: 20 },
      { citadel_id: 'cit_main_1', unit_type: 'worker', count: 10 },
    ],
  };

  // Launch a returning march from (270, 550) back to originOutpost (280, 550) carrying troops & raw ore cargo
  const created = await createMarch(tx, 'u_relay', {
    seasonId: 'season_1',
    citadelId: 'cit_main_1',
    playerId: 'season_1:u_relay',
    missionType: 'harvest',
    fromOutpostId: 'op_origin_1',
    toOutpostId: 'op_origin_1',
    path: [{ q: 270, r: 550 }, { q: 280, r: 550 }],
    units: [
      { unitType: 'infantry', count: 30 },
      { unitType: 'worker', count: 15 },
    ],
    goodsList: [{ id: 'raw_11_quang_sat_dong', qty: 40 }],
    hasBridge: true,
    tileResolver: (q, r) => ({ q, r, biomeId: 1, water: null, road: false }),
  }, start);
  const marchRow = created.march;
  marchRow.status = 'returning';

  // Case A: Origin outpost is RAZED ('ruined') while march is returning!
  originOutpost.status = 'ruined';
  const origEtaMs = Date.parse(marchRow.eta_at);

  const destCheck = await resolveReturnDestination(tx, marchRow);
  assert.equal(destCheck.rerouted, true);
  assert.equal(destCheck.reason, 'ORIGIN_OUTPOST_RUINED');
  assert.equal(destCheck.to_q, mainCitadel.center_q);
  assert.equal(destCheck.to_r, mainCitadel.center_r);

  // Settle at original ETA -> automatically reroutes to Main Citadel (not stuck at ruined outpost!)
  const midSettle = await settleArrivedOrBlockedMarches(tx, marchRow, origEtaMs, {
    tileResolver: (q, r) => ({ q, r, biomeId: 1, water: null, road: false }),
  });
  assert.equal(midSettle.reroutedToMainCitadel, true);
  assert.equal(midSettle.march.to_q, mainCitadel.center_q);
  assert.equal(midSettle.march.to_r, mainCitadel.center_r);
  assert.equal(midSettle.march.to_outpost_id, null);
  assert.equal(midSettle.march.relay_meta.reroutedFromOutpostId, 'op_origin_1');
  assert.equal(midSettle.march.relay_meta.reroutedToCitadelId, 'cit_main_1');

  // Advance to rerouted ETA -> 100% of surviving troops & cargo delivered to Main Citadel, 0 stranded!
  const finalEtaMs = Date.parse(midSettle.march.eta_at);
  const finalSettle = await settleArrivedOrBlockedMarches(tx, midSettle.march, finalEtaMs, {
    tileResolver: (q, r) => ({ q, r, biomeId: 1, water: null, road: false }),
  });
  assert.equal(finalSettle.status, 'arrived');
  assert.equal(finalSettle.cur_q, mainCitadel.center_q);
  assert.equal(finalSettle.cur_r, mainCitadel.center_r);
  assert.equal(finalSettle.deliveredTo, 'citadel');
  assert.equal(finalSettle.strandedUnits, 0);
  // 20 + 30 = 50 infantry, 10 + 15 = 25 workers, 10 + 40 = 50 raw iron delivered safely to Main Citadel!
  assert.equal(tx.armyUnits.find((a) => a.unit_type === 'infantry').count, 50);
  assert.equal(tx.armyUnits.find((a) => a.unit_type === 'worker').count, 25);
  assert.equal(mainCitadel.inventory_json.raw_11_quang_sat_dong, 50);

  // Case B: Origin outpost is COMPLETELY DELETED from DB/state while another march is returning
  tx.outposts = [];
  const createdB = await createMarch(tx, 'u_relay', {
    seasonId: 'season_1',
    citadelId: 'cit_main_1',
    playerId: 'season_1:u_relay',
    missionType: 'supply_convoy',
    fromOutpostId: 'op_deleted_99',
    toOutpostId: 'op_deleted_99',
    path: [{ q: 290, r: 558 }, { q: 292, r: 558 }],
    units: [{ unitType: 'infantry', count: 12 }],
    goodsList: [{ id: 'raw_01_lua_gao', qty: 25 }],
    hasBridge: true,
    tileResolver: (q, r) => ({ q, r, biomeId: 1, water: null, road: false }),
  }, start);
  createdB.march.status = 'returning';
  // Far future timestamp covers both original + rerouted leg -> instant safe delivery to Main Citadel!
  const deletedSettle = await settleArrivedOrBlockedMarches(tx, createdB.march, start + 6 * HOUR_MS, {
    tileResolver: (q, r) => ({ q, r, biomeId: 1, water: null, road: false }),
  });
  assert.equal(deletedSettle.reroutedToMainCitadel, true);
  assert.equal(deletedSettle.status, 'arrived');
  assert.equal(deletedSettle.cur_q, mainCitadel.center_q);
  assert.equal(deletedSettle.cur_r, mainCitadel.center_r);
  assert.equal(deletedSettle.strandedUnits, 0);
  assert.equal(tx.armyUnits.find((a) => a.unit_type === 'infantry').count, 62); // 50 + 12
  assert.equal(mainCitadel.inventory_json.raw_01_lua_gao, 25);
});

// ---------------------------------------------------------------------------
// 6. Ally / Clan Resupply at Friendly Active Outpost
// ---------------------------------------------------------------------------
test('Ally & Clan troops resupply Food/Water from friendly active Outpost while hostile players and ruined outposts are blocked', async () => {
  const now = Date.UTC(2026, 11, 2, 10, 0, 0);
  const owner = { player_id: 's1:u_owner', user_id: 'u_owner', alliance_id: 'ally_sumi', meta: { clan_id: 'clan_fox' } };
  const allyMember = { player_id: 's1:u_ally', user_id: 'u_ally', alliance_id: 'ally_sumi', meta: {} };
  const clanMember = { player_id: 's1:u_clan', user_id: 'u_clan', alliance_id: null, meta: { clan_id: 'clan_fox' } };
  const enemy = { player_id: 's1:u_enemy', user_id: 'u_enemy', alliance_id: 'ally_other', meta: { clan_id: 'clan_other' } };

  const outpost = {
    outpost_id: 'op_friendly_1',
    season_id: 'season_1',
    player_id: owner.player_id,
    user_id: owner.user_id,
    specialty: 'supply_fort',
    center_q: 360,
    center_r: 450,
    level: 2,
    status: 'active',
    food_stock: 300,
    water_stock: 100,
  };
  const tx = { outposts: [outpost], players: [owner, allyMember, clanMember, enemy] };

  assert.equal(canAccessOutpostResupply(outpost, owner, owner), true);
  assert.equal(canAccessOutpostResupply(outpost, allyMember, owner), true);
  assert.equal(canAccessOutpostResupply(outpost, clanMember, owner), true);
  assert.equal(canAccessOutpostResupply(outpost, enemy, owner), false);

  // Ally march running low on food & water resupplies cleanly
  const allyMarch = {
    march_id: 'm_ally_1',
    player_id: allyMember.player_id,
    units_json: { totalUnits: 100, stacks: [{ unitType: 'infantry', count: 100 }] },
    cargo_json: {
      foodCapTons: 100,
      foodTonsStart: 20,
      foodDaysLeft: 0.6,
      waterCapTons: 10,
      waterTonsStart: 2,
      waterDaysLeft: 0.4,
      suppliesStartedAt: new Date(now).toISOString(),
    },
    relay_meta: {},
  };
  const resup = await resupplyMarchAtFriendlyOutpost(tx, allyMarch, outpost, allyMember, owner, now);
  assert.equal(resup.resupplied, true);
  assert.equal(resup.isAllyResupply, true);
  assert.equal(resup.foodTaken, 80);
  assert.equal(resup.waterTaken, 8);
  assert.equal(outpost.food_stock, 220);
  assert.equal(outpost.water_stock, 92);
  assert.equal(allyMarch.cargo_json.foodTonsStart, 100);
  assert.equal(allyMarch.cargo_json.waterTonsStart, 10);

  // Clan member also succeeds
  const clanResup = await resupplyUnitsAtOutpost(tx, outpost, clanMember, owner, { neededFood: 50, neededWater: 10 });
  assert.equal(clanResup.resupplied, true);
  assert.equal(outpost.food_stock, 170);
  assert.equal(outpost.water_stock, 82);

  // Enemy rejected!
  await assert.rejects(
    () => resupplyUnitsAtOutpost(tx, outpost, enemy, owner, { neededFood: 20, neededWater: 5 }),
    /OUTPOST_RESUPPLY_FORBIDDEN/,
  );

  // Ruined outpost rejected!
  outpost.status = 'ruined';
  await assert.rejects(
    () => resupplyUnitsAtOutpost(tx, outpost, allyMember, owner, { neededFood: 20, neededWater: 5 }),
    /OUTPOST_NOT_ACTIVE/,
  );
});

// ---------------------------------------------------------------------------
// 7. PvP Supply-Cut Raid (50% physical stock -> pvp_spoils, 0 TL, 0% vassalage, -1 lv / Lv.1 raze, 24-36 hex radar DM)
// ---------------------------------------------------------------------------
test('PvP Supply-Cut Raid: 24-36 hex Radar DM, 50% physical loot tagged pvp_spoils capped by carry, 0 TL stolen, 0% vassalage, Lv.2->1 & Lv.1 raze to 24h vg_bld_phe_tich ruin', async () => {
  const now = Date.UTC(2026, 11, 10, 12, 0, 0);
  const attacker = { player_id: 's1:u_atk', user_id: 'u_atk', tri_linh: 5000, pvp_spoils_tl: 0, meta: {} };
  const defender = {
    player_id: 's1:u_def',
    user_id: 'u_def',
    tri_linh: 99_999,
    pvp_spoils_tl: 0,
    vassal_lord_id: null,
    newbie_shield_until: new Date(now - DAY_MS).toISOString(),
    meta: {},
  };
  const defenderCitadel = {
    citadel_id: 'cit_def',
    season_id: 'season_1',
    player_id: defender.player_id,
    user_id: defender.user_id,
    center_q: 210,
    center_r: 550,
    level: 3,
  };
  const lv2Outpost = {
    outpost_id: 'op_def_lv2',
    season_id: 'season_1',
    player_id: defender.player_id,
    user_id: defender.user_id,
    name: 'Kho Lương Tiền Tuyến',
    specialty: 'farm_estate',
    center_q: 350,
    center_r: 450,
    level: 2,
    hp: 1100,
    max_hp: 1100,
    def_power: 220,
    food_stock: 600,
    water_stock: 400,
    inventory_json: { raw_01_lua_gao: 200, raw_11_quang_sat_dong: 100 },
    garrison_json: { infantry: 20 },
    status: 'active',
  };

  const tx = {
    players: [attacker, defender],
    citadels: [defenderCitadel],
    outposts: [lv2Outpost],
    outpostTiles: [],
    marches: [],
    dmOutbox: [],
    armyUnits: [{ citadel_id: 'cit_def', unit_type: 'infantry', count: 50 }],
  };

  // Outpost Radar: 24 hexes base, 36 hexes with Watchtower
  const farMarch = { march_id: 'm_raid_far', season_id: 'season_1', player_id: attacker.player_id, cur_q: 375, cur_r: 450, pace_min_per_hex: 2, units_json: { stacks: [{ unitType: 'cavalry', count: 80 }] } };
  const outOfRange = await scanOutpostRadarAndEnqueueDm(tx, farMarch, lv2Outpost, now, { facilities: [] });
  assert.equal(outOfRange.alertQueued, false);
  assert.equal(outOfRange.outOfRange, true);
  assert.equal(outOfRange.radarRadius, 24);

  // With Watchtower -> 36 hexes catches dist=25!
  const withWt = await scanOutpostRadarAndEnqueueDm(tx, farMarch, lv2Outpost, now, {
    facilities: [{ building_id: 'bld_10_thap_trinh_sat', building_level: 1 }],
  });
  assert.equal(withWt.alertQueued, true);
  assert.equal(withWt.radarRadius, 36);
  assert.equal(tx.dmOutbox.length, 1);
  assert.equal(tx.dmOutbox[0].event_type, 'radar_outpost_raid');
  assert.equal(tx.dmOutbox[0].payload.outpostName, 'Kho Lương Tiền Tuyến');
  const dmEmbed = formatRadarWarningDmEmbed(tx.dmOutbox[0]);
  assert.match(dmEmbed.description, /Kho Lương Tiền Tuyến/);
  assert.match(dmEmbed.description, /\(350, 450\)/);

  // PvP Raid win on Lv.2 Outpost with tight carry cap (200) -> caps total loot <= 200, tagged pvp_spoils, 0 TL, 0 vassalage, Lv.2 -> Lv.1
  const raidMarch1 = {
    march_id: 'm_raid_1',
    season_id: 'season_1',
    player_id: attacker.player_id,
    user_id: attacker.user_id,
    units_json: { totalUnits: 120, stacks: [{ unitType: 'cavalry', count: 120 }] },
    carts_count: 0,
  };
  const raid1 = await resolveOutpostSupplyCutRaid(tx, raidMarch1, lv2Outpost, {
    nowMs: now,
    attackerPlayer: attacker,
    defenderPlayer: defender,
    defenderCitadel,
    carryCapacity: 200,
  });
  assert.equal(raid1.attackerWon, true);
  assert.equal(raid1.vassalized, false);
  assert.equal(defender.vassal_lord_id, null, 'Outpost raid must NEVER vassalize defender');
  assert.equal(raid1.stolenTriLinh, 0);
  assert.equal(defender.tri_linh, 99_999, 'Outpost raid must steal 0 cash Tri Linh');
  assert.equal(raid1.lootTag, 'pvp_spoils');
  assert.equal(raid1.is_pvp_spoils, true);
  const totalLooted1 = raid1.loot.food + raid1.loot.water + Object.values(raid1.loot.raw).reduce((s, n) => s + n, 0);
  assert.ok(totalLooted1 > 0 && totalLooted1 <= 200, `Loot (${totalLooted1}) must be capped at carryCapacity=200`);
  assert.equal(raid1.razed, false);
  assert.equal(raid1.previousLevel, 2);
  assert.equal(raid1.newLevel, 1);
  assert.equal(lv2Outpost.level, 1);

  // Second Raid on now-Lv.1 Outpost with large carry cap -> steals 50% remaining stock + razes to 24h vg_bld_phe_tich ruin + surviving garrison retreats to Main Citadel!
  lv2Outpost.garrison_json = { infantry: 15 };
  const foodBefore2 = lv2Outpost.food_stock;
  const waterBefore2 = lv2Outpost.water_stock;
  const raid2 = await resolveOutpostSupplyCutRaid(tx, raidMarch1, lv2Outpost, {
    nowMs: now + HOUR_MS,
    attackerPlayer: attacker,
    defenderPlayer: defender,
    defenderCitadel,
    carryCapacity: 5000,
  });
  assert.equal(raid2.attackerWon, true);
  assert.equal(raid2.vassalized, false);
  assert.equal(defender.vassal_lord_id, null);
  assert.equal(raid2.stolenTriLinh, 0);
  assert.equal(raid2.loot.food, Math.floor(foodBefore2 * 0.5));
  assert.equal(raid2.loot.water, Math.floor(waterBefore2 * 0.5));
  assert.equal(raid2.razed, true);
  assert.equal(lv2Outpost.status, 'ruined');
  assert.equal(raid2.ruinCodexId, 'vg_bld_phe_tich');
  assert.equal(raid2.ruinCleanupHours, 24);
  assert.ok(raid2.retreatingGarrison, 'Surviving defenders must retreat to defender main Citadel');
  assert.equal(raid2.retreatingGarrison.toCitadelId, defenderCitadel.citadel_id);
  assert.deepEqual(lv2Outpost.garrison_json, {});

  // Newbie shield protects defender's outpost
  const shieldedDef = { ...defender, newbie_shield_until: new Date(now + 2 * DAY_MS).toISOString() };
  const freshOp = { ...lv2Outpost, outpost_id: 'op_shielded', level: 1, status: 'active' };
  await assert.rejects(
    () => resolveOutpostSupplyCutRaid(tx, raidMarch1, freshOp, {
      nowMs: now,
      attackerPlayer: attacker,
      defenderPlayer: shieldedDef,
      defenderCitadel,
    }),
    /NEWBIE_SHIELD_ACTIVE/,
  );
});

// ---------------------------------------------------------------------------
// 8. Express Routes: GET /api/realm/state hydration + 6 POST /api/realm/outpost/* routes + zero raw DB error leakage on 500
// ---------------------------------------------------------------------------
test('Express Gateway: hydrates outposts & visibleOutposts in GET /api/realm/state, mounts all 6 /api/realm/outpost/* routes, and never leaks raw DB errors on 500', async () => {
  const EDGE_SECRET = 'v30b-edge-secret';
  const nowMs = Date.UTC(2026, 11, 5, 10, 0, 0);
  const startMs = Date.UTC(2026, 11, 1, 0, 0, 0); // Day 5 -> Stage 2

  const calledServices = [];
  const mockPool = {
    async query(rawSql) {
      const sql = rawSql.replace(/\s+/g, ' ').trim();
      if (/FROM realm\.seasons/i.test(sql)) {
        return { rows: [{ season_id: 'season_1', name: 'Mùa 1', seed: 202628, current_stage: 2, status: 'active', starts_at: new Date(startMs).toISOString() }] };
      }
      if (/FROM realm\.players WHERE season_id = \$1 AND user_id = \$2/i.test(sql)) {
        return { rows: [{ player_id: 'season_1:757091869183311872', season_id: 'season_1', user_id: '757091869183311872', tri_linh: 15000, pvp_spoils_tl: 0, alliance_id: 'ally_sumi', meta: {} }] };
      }
      if (/FROM realm\.citadels WHERE season_id = \$1 AND user_id = \$2/i.test(sql)) {
        return { rows: [{ citadel_id: 'cit_me', season_id: 'season_1', player_id: 'season_1:757091869183311872', user_id: '757091869183311872', name: 'Thành Fuyumi', center_q: 296, center_r: 558, biome_id: 1, level: 3, hp: 1400, max_hp: 1400, def_power: 465, stability: 100, food_stock: 400, water_stock: 300, buildings_json: { last_farm_accrual_at: new Date(nowMs).toISOString() }, inventory_json: { ref_19_vat_lieu_tuong: 40, ref_21_go_dong_xe: 20 }, placed_at: new Date(startMs).toISOString() }] };
      }
      if (/FROM realm\.outposts\b.*user_id = \$2/i.test(sql)) {
        return {
          rows: [{
            outpost_id: 'op_me_1',
            season_id: 'season_1',
            player_id: 'season_1:757091869183311872',
            user_id: '757091869183311872',
            name: 'Đồn Điền Giang Châu',
            specialty: 'farm_estate',
            center_q: 527,
            center_r: 545,
            biome_id: 9,
            level: 1,
            hp: 600,
            max_hp: 600,
            def_power: 120,
            food_stock: 250,
            water_stock: 180,
            inventory_json: { raw_01_lua_gao: 45 },
            garrison_json: { worker: 10 },
            auto_convoy_json: { enabled: false },
            status: 'active',
            last_upkeep_at: new Date(nowMs).toISOString(),
          }],
        };
      }
      if (/FROM realm\.outposts\b.*user_id <> \$2/i.test(sql)) {
        return {
          rows: [{
            outpost_id: 'op_ally_1',
            season_id: 'season_1',
            player_id: 'season_1:111111111111111111',
            user_id: '111111111111111111',
            name: 'Quân Trại Đồng Minh',
            specialty: 'supply_fort',
            center_q: 470,
            center_r: 450,
            biome_id: 20,
            level: 2,
            hp: 1100,
            max_hp: 1100,
            def_power: 264,
            status: 'active',
            alliance_id: 'ally_sumi',
            display_name: 'TAGxSabito',
          }],
        };
      }
      if (/FROM realm\.outpost_tiles/i.test(sql)) {
        return { rows: [{ outpost_id: 'op_me_1', q: 527, r: 545, slot_index: 0, building_id: 'agr_01_ruong_lua', building_level: 1 }] };
      }
      return { rows: [] };
    },
  };

  const app = express();
  app.use(express.json());
  mountRealmRoutes(app, {
    env: { NODE_ROLE: 'tuf', EDGE_AUTH_SECRET: EDGE_SECRET },
    pool: mockPool,
    getNowMs: () => nowMs,
    services: {
      dispatchFoundOutpostMarch: async (_tx, uid, params) => {
        calledServices.push({ op: 'found', uid, params });
        return { ok: true, spawned: false, march: { march_id: 'm_found_1', mission_type: 'found_outpost' } };
      },
      upgradeOutpost: async (_tx, uid, outpostId, opts) => {
        calledServices.push({ op: 'upgrade', uid, outpostId, opts });
        return { ok: true, outpost: { outpost_id: outpostId, level: 2 } };
      },
      buildOutpostTileFacility: async (_tx, uid, outpostId, q, r, bId, slot) => {
        calledServices.push({ op: 'build', uid, outpostId, q, r, bId, slot });
        return { ok: true, buildingId: bId };
      },
      dispatchOutpostConvoy: async (_tx, uid, params) => {
        calledServices.push({ op: 'convoy', uid, params });
        return { ok: true, march: { march_id: 'm_convoy_1', mission_type: 'supply_convoy' } };
      },
      configureOutpostAutoConvoy: async (_tx, uid, outpostId, cfg) => {
        calledServices.push({ op: 'auto-convoy', uid, outpostId, cfg });
        return { ok: true, autoConvoy: cfg };
      },
      abandonOutpost: async (_tx, uid, outpostId) => {
        if (outpostId === 'trigger_raw_db_500') {
          throw new Error('PG_FATAL: relation "realm.secret_internal_table" does not exist at character 42');
        }
        calledServices.push({ op: 'abandon', uid, outpostId });
        return { ok: true, refundedMaterials: { ref_19_vat_lieu_tuong: 4, ref_21_go_dong_xe: 4 } };
      },
    },
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const headers = { 'Content-Type': 'application/json', ...signEdgeHeaders(EDGE_SECRET, '757091869183311872') };

  try {
    // GET /api/realm/state hydrates outposts & visibleOutposts
    const stRes = await fetch(`${baseUrl}/api/realm/state`, { headers });
    assert.equal(stRes.status, 200);
    const st = await stRes.json();
    assert.equal(st.ok, true);
    assert.equal(Array.isArray(st.outposts), true);
    assert.equal(st.outposts.length, 1);
    assert.equal(st.outposts[0].outpost_id, 'op_me_1');
    assert.equal(st.outposts[0].specialty, 'farm_estate');
    assert.equal(st.outposts[0].facilities.length, 1);
    assert.equal(Array.isArray(st.visibleOutposts), true);
    assert.equal(st.visibleOutposts.length, 1);
    assert.equal(st.visibleOutposts[0].outpost_id, 'op_ally_1');
    assert.equal(st.visibleOutposts[0].canResupply, true);
    assert.equal(st.maxOutposts, 2); // Citadel Lv.3 -> max 2

    // All 6 POST /api/realm/outpost/* endpoints
    for (const [endpoint, body] of [
      ['/api/realm/outpost/found', { q: 527, r: 545, specialty: 'farm_estate', units: [{ unitType: 'worker', count: 10 }] }],
      ['/api/realm/outpost/upgrade', { outpostId: 'op_me_1' }],
      ['/api/realm/outpost/build', { outpostId: 'op_me_1', q: 527, r: 545, buildingId: 'bld_13_gieng_nuoc', slotIndex: 1 }],
      ['/api/realm/outpost/convoy', { fromOutpostId: 'op_me_1', direction: 'to_citadel', food: 100, water: 50, units: [{ unitType: 'worker', count: 5 }] }],
      ['/api/realm/outpost/auto-convoy', { outpostId: 'op_me_1', enabled: true, intervalHours: 6, safetyFloorPct: 25 }],
      ['/api/realm/outpost/abandon', { outpostId: 'op_me_1' }],
    ]) {
      const r = await fetch(`${baseUrl}${endpoint}`, { method: 'POST', headers, body: JSON.stringify(body) });
      assert.equal(r.status, 200, `${endpoint} must return 200`);
      const j = await r.json();
      assert.equal(j.ok, true);
    }
    assert.deepEqual(calledServices.map((c) => c.op), ['found', 'upgrade', 'build', 'convoy', 'auto-convoy', 'abandon']);

    // Zero raw DB error leakage on HTTP 500!
    const errRes = await fetch(`${baseUrl}/api/realm/outpost/abandon`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ outpostId: 'trigger_raw_db_500' }),
    });
    assert.equal(errRes.status, 500);
    const errJson = await errRes.json();
    assert.equal(errJson.ok, false);
    assert.equal(/secret_internal_table|PG_FATAL|character 42/i.test(JSON.stringify(errJson)), false, 'Must NEVER leak raw DB error strings on 500');
  } finally {
    server.close();
  }
});

// ---------------------------------------------------------------------------
// 9. Extra Edge Cases: Arrival Collision Refund, Convoy + Auto-Convoy Stage/Floor Enforcement, Supply Fort Night DEF
// ---------------------------------------------------------------------------
test('Edge Cases: found_outpost arrival collision safely refunds 1200 TL + materials, convoy & auto-convoy enforce Stage 2 & 25% floor, and supply_fort defends with +25% night DEF', async () => {
  const start = Date.UTC(2026, 11, 1, 16, 0, 0); // 23:00 UTC+7 -> Night!
  const safeHex = findSafeLandHex(260, 520, { insideCore: false });
  const cit = {
    citadel_id: 'cit_edge',
    season_id: 'season_1',
    player_id: 'season_1:u_edge',
    user_id: 'u_edge',
    center_q: 296,
    center_r: 558,
    level: 3,
    food_stock: 500,
    water_stock: 400,
    inventory_json: { ref_19_vat_lieu_tuong: 20, ref_21_go_dong_xe: 20, raw_11_quang_sat_dong: 80 },
  };
  const player = { player_id: 'season_1:u_edge', season_id: 'season_1', user_id: 'u_edge', tri_linh: 5000, pvp_spoils_tl: 0, meta: {} };
  const tx = {
    citadel: cit,
    citadels: [cit],
    players: [player],
    outposts: [],
    outpostTiles: [],
    marches: [],
  };

  // Dispatch founding march, then simulate another outpost grabbing the hex before arrival -> safe refund!
  const disp = await dispatchFoundOutpostMarch(tx, 'u_edge', {
    q: safeHex.q,
    r: safeHex.r,
    specialty: 'mining_camp',
    units: [{ unitType: 'worker', count: 10 }],
    fog: 2,
    hasBridge: true,
  }, start);
  assert.equal(player.tri_linh, 3800);
  assert.equal(cit.inventory_json.ref_19_vat_lieu_tuong, 10);

  tx.outposts.push({
    outpost_id: 'op_rival_first',
    season_id: 'season_1',
    player_id: 'season_1:u_rival',
    user_id: 'u_rival',
    center_q: safeHex.q,
    center_r: safeHex.r,
    level: 1,
    status: 'active',
  });
  const colRes = await completeFoundOutpostOnArrival(tx, disp.march, Date.parse(disp.march.eta_at));
  assert.equal(colRes.spawned, false);
  assert.equal(colRes.collision, true);
  assert.equal(colRes.refunded, true);
  assert.equal(player.tri_linh, 5000);
  assert.equal(cit.inventory_json.ref_19_vat_lieu_tuong, 20);
  assert.equal(cit.inventory_json.ref_21_go_dong_xe, 20);

  // Manual supply_convoy & Stage 2+ auto-convoy config
  const myFort = {
    outpost_id: 'op_edge_fort',
    season_id: 'season_1',
    player_id: player.player_id,
    user_id: player.user_id,
    name: 'Quân Trại Đêm',
    specialty: 'supply_fort',
    center_q: safeHex.q + 8,
    center_r: safeHex.r,
    level: 1,
    hp: 600,
    max_hp: 600,
    def_power: 144,
    food_stock: 300,
    water_stock: 200,
    inventory_json: { raw_11_quang_sat_dong: 50 },
    garrison_json: { infantry: 60 },
    auto_convoy_json: {},
    status: 'active',
  };
  tx.outposts.push(myFort);

  const { dispatchOutpostConvoy, configureOutpostAutoConvoy } = await import('../../src/services/realm/realmOutpostService.js');
  const convoyRes = await dispatchOutpostConvoy(tx, 'u_edge', {
    fromOutpostId: myFort.outpost_id,
    food: 100,
    water: 50,
    items: { raw_11_quang_sat_dong: 20 },
    units: [{ unitType: 'worker', count: 5 }],
    hasBridge: true,
    tileResolver: (q, r) => ({ q, r, biomeId: 1, water: null, road: false }),
  }, start);
  assert.equal(convoyRes.ok, true);
  assert.equal(convoyRes.march.mission_type, 'supply_convoy');
  assert.equal(myFort.food_stock, 200);
  assert.equal(myFort.water_stock, 150);
  assert.equal(myFort.inventory_json.raw_11_quang_sat_dong, 30);

  await assert.rejects(
    () => configureOutpostAutoConvoy(tx, 'u_edge', myFort.outpost_id, { enabled: true, intervalHours: 6 }, { seasonStage: 1 }),
    /STAGE_LOCKED/,
  );
  const acCfg = await configureOutpostAutoConvoy(
    tx,
    'u_edge',
    myFort.outpost_id,
    { enabled: true, intervalHours: 12, safetyFloorPct: 10 }, // below 25% -> clamped to 25%!
    { seasonStage: 2 },
  );
  assert.equal(acCfg.ok, true);
  assert.equal(acCfg.autoConvoy.intervalHours, 12);
  assert.equal(acCfg.autoConvoy.safetyFloorPct, 25);

  // Supply fort night defense (+25% night DEF + 0% night fatigue) beats equal-sized attacker at night!
  const atkMarch = {
    march_id: 'm_night_raid',
    season_id: 'season_1',
    player_id: 'season_1:u_night_atk',
    units_json: { totalUnits: 60, stacks: [{ unitType: 'infantry', count: 60 }] },
  };
  const nightRaid = await resolveOutpostSupplyCutRaid(tx, atkMarch, myFort, {
    nowMs: start, // 23:00 UTC+7 = Night
    attackerPlayer: { player_id: 'season_1:u_night_atk', user_id: 'u_night_atk', army_train_lv: 0, meta: {} },
    defenderPlayer: player,
    defenderCitadel: cit,
  });
  assert.equal(nightRaid.attackerWon, false, 'Supply Fort (+20% wall DEF & +25% night DEF) must repel equal-sized night attacker');
  assert.equal(nightRaid.vassalized, false);
  assert.equal(nightRaid.stolenTriLinh, 0);
});

// ---------------------------------------------------------------------------
// 10. Static guardrail: Zero raw Unicode pictographs in all new/modified Phase 3.0B backend files
// ---------------------------------------------------------------------------
test('Zero raw Windows Unicode pictographs in Phase 3.0B backend modules', () => {
  const files = [
    'scripts/migrate_v3_0_outposts_schema.mjs',
    'src/services/realm/realmOutpostService.js',
    'src/data/v28RealmCatalog.js',
    'src/services/realm/realmMarchService.js',
    'src/services/realm/realmLogisticsEngine.js',
    'src/services/realm/realmSiegeAndPetService.js',
    'src/services/realm/realmSyncService.js',
    'src/services/realm/realmDiscordHubService.js',
    'src/services/realm/realmGatewayMiddleware.js',
  ];
  const pictographRe = /\p{Extended_Pictographic}/u;
  for (const relPath of files) {
    const src = fs.readFileSync(relPath, 'utf8');
    assert.equal(pictographRe.test(src), false, `${relPath} must contain ZERO raw Unicode pictographs`);
  }
});
