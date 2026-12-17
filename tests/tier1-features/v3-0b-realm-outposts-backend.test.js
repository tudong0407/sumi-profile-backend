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
  const deletedOp = {
    outpost_id: 'op_deleted_99',
    season_id: 'season_1',
    player_id: 'season_1:u_relay',
    user_id: 'u_relay',
    name: 'Trạm Sắp Bị Xóa',
    specialty: 'supply_fort',
    center_q: 292,
    center_r: 558,
    level: 1,
    status: 'active',
  };
  tx.outposts = [deletedOp];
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
  tx.outposts = []; // Completely deleted mid-return!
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
    garrison_json: { infantry: 60, worker: 10 },
    auto_convoy_json: {},
    status: 'active',
  };
  tx.outposts.push(myFort);

  const { dispatchOutpostConvoy, configureOutpostAutoConvoy } = await import('../../src/services/realm/realmOutpostService.js');
  const convoyRes = await dispatchOutpostConvoy(tx, 'u_edge', {
    fromOutpostId: myFort.outpost_id,
    food: 100,
    water: 50,
    items: { raw_11_quang_sat_dong: 5 },
    units: [{ unitType: 'worker', count: 5 }],
    hasBridge: true,
    tileResolver: (q, r) => ({ q, r, biomeId: 1, water: null, road: false }),
  }, start);
  assert.equal(convoyRes.ok, true);
  assert.equal(convoyRes.march.mission_type, 'supply_convoy');
  assert.equal(myFort.food_stock, 195, 'Must deduct 100 cargo food + 5 departure march rations from outpost');
  assert.equal(myFort.water_stock, 150);
  assert.equal(myFort.inventory_json.raw_11_quang_sat_dong, 45);
  assert.equal(myFort.garrison_json.worker, 5, 'Dispatched convoy workers must be deducted from outpost garrison');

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
// 10. Review Fix Round 1 Regressions (Findings #1-#15)
// ---------------------------------------------------------------------------
test('Fix #1 & #2: found_outpost collision refunds exact pvp_spoils_tl/tri_linh buckets without crash or laundering; troop accounting rejects 0-troop dispatch & enforces garrisonCap/rawCap', async () => {
  const start = Date.UTC(2026, 11, 5, 10, 0, 0);
  const safeHex = findSafeLandHex(260, 520, { insideCore: false });
  const cit = {
    citadel_id: 'cit_fix12',
    season_id: 'season_1',
    player_id: 'season_1:u_fix12',
    user_id: 'u_fix12',
    name: 'Thành Fix12',
    center_q: 296,
    center_r: 558,
    level: 3,
    food_stock: 500,
    water_stock: 400,
    buildings_json: { last_farm_accrual_at: new Date(start).toISOString() },
    inventory_json: { ref_19_vat_lieu_tuong: 20, ref_21_go_dong_xe: 20, raw_11_quang_sat_dong: 400 },
  };
  const player = {
    player_id: 'season_1:u_fix12',
    season_id: 'season_1',
    user_id: 'u_fix12',
    tri_linh: 1000,
    pvp_spoils_tl: 700,
    meta: {},
  };
  const tx = {
    citadel: cit,
    citadels: [cit],
    players: [player],
    outposts: [],
    outpostTiles: [],
    marches: [],
    armyUnits: [
      { citadel_id: 'cit_fix12', unit_type: 'worker', count: 0 },
      { citadel_id: 'cit_fix12', unit_type: 'infantry', count: 0 },
    ],
  };

  // Finding #2: Rejects 0-troop founding march!
  await assert.rejects(
    () => dispatchFoundOutpostMarch(tx, 'u_fix12', {
      q: safeHex.q,
      r: safeHex.r,
      specialty: 'farm_estate',
      units: [{ unitType: 'worker', count: 10 }],
      fog: 2,
      hasBridge: true,
    }, start),
    /INSUFFICIENT_FREE_UNITS/,
  );

  // Grant 12 workers -> founding deducts 10 workers, 700 pvp_spoils_tl, 500 pure tri_linh
  tx.armyUnits[0].count = 12;
  const disp = await dispatchFoundOutpostMarch(tx, 'u_fix12', {
    q: safeHex.q,
    r: safeHex.r,
    specialty: 'farm_estate',
    units: [{ unitType: 'worker', count: 10 }],
    fog: 2,
    hasBridge: true,
  }, start);
  assert.equal(player.pvp_spoils_tl, 0);
  assert.equal(player.tri_linh, 500);
  assert.equal(tx.armyUnits[0].count, 2, '10 workers must be atomically deducted on dispatch');
  assert.equal(disp.march.cargo_json.foundOutpost.pvpSpent, 700);
  assert.equal(disp.march.cargo_json.foundOutpost.pureSpent, 500);

  // Rival spawns first -> arrival collision refunds EXACT buckets (700 pvp + 500 pure, ZERO laundering!) + 10 workers!
  tx.outposts.push({
    outpost_id: 'op_rival_col',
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
  assert.equal(colRes.refundedPvpTl, 700);
  assert.equal(colRes.refundedPureTl, 500);
  assert.equal(player.pvp_spoils_tl, 700, 'pvp_spoils_tl must NOT be laundered into pure tri_linh');
  assert.equal(player.tri_linh, 1000, 'pure tri_linh must only recover pureSpent (500)');
  assert.equal(tx.armyUnits[0].count, 12, 'Founding workers must be restored on collision');

  // Finding #2: dispatchOutpostConvoy rejects 0-troop convoy from Outpost AND from Citadel
  const { dispatchOutpostConvoy } = await import('../../src/services/realm/realmOutpostService.js');
  const myOp = {
    outpost_id: 'op_cap_test',
    season_id: 'season_1',
    player_id: player.player_id,
    user_id: player.user_id,
    name: 'Kho Cáp',
    specialty: 'farm_estate',
    center_q: safeHex.q + 10,
    center_r: safeHex.r,
    level: 1,
    food_stock: 100,
    water_stock: 100,
    inventory_json: { raw_11_quang_sat_dong: 280 },
    garrison_json: { infantry: 95 },
    status: 'active',
  };
  tx.outposts.push(myOp);
  await assert.rejects(
    () => dispatchOutpostConvoy(tx, 'u_fix12', {
      fromOutpostId: myOp.outpost_id,
      food: 20,
      units: [{ unitType: 'worker', count: 5 }],
      hasBridge: true,
    }, start),
    /INSUFFICIENT_OUTPOST_GARRISON|INSUFFICIENT_FREE_UNITS/,
  );
  await assert.rejects(
    () => dispatchOutpostConvoy(tx, 'u_fix12', {
      toOutpostId: myOp.outpost_id,
      food: 20,
      units: [{ unitType: 'infantry', count: 10 }], // Citadel has 0 infantry!
      hasBridge: true,
    }, start),
    /INSUFFICIENT_FREE_UNITS/,
  );

  // Live PG lazy settlement for found_outpost collision + convoy garrisonCap/rawCap via GET /api/realm/state
  const EDGE_SECRET = 'fix12-secret';
  const arriveTime = start + 2 * HOUR_MS;
  const pgState = {
    player: { ...player, player_id: 'season_1:757091869183311872', user_id: '757091869183311872', pvp_spoils_tl: 0, tri_linh: 500, meta: {} },
    citadel: { ...cit, player_id: 'season_1:757091869183311872', user_id: '757091869183311872', inventory_json: { ref_19_vat_lieu_tuong: 10, ref_21_go_dong_xe: 10, raw_11_quang_sat_dong: 50 } },
    armyUnits: { worker: 2, infantry: 0 },
    outposts: [
      { ...tx.outposts[0] }, // rival collision outpost at safeHex
      { ...myOp, player_id: 'season_1:757091869183311872', user_id: '757091869183311872', inventory_json: { raw_11_quang_sat_dong: 280 }, garrison_json: { infantry: 95 } },
    ],
    marches: [
      {
        ...disp.march,
        player_id: 'season_1:757091869183311872',
        status: 'marching',
        eta_at: new Date(start + HOUR_MS).toISOString(),
        cargo_json: {
          ...disp.march.cargo_json,
          unitsDeductedFromSource: true,
          foundOutpost: {
            ...disp.march.cargo_json.foundOutpost,
            pvpSpent: 700,
            pureSpent: 500,
          },
        },
      },
      {
        march_id: 'm_convoy_overflow',
        season_id: 'season_1',
        player_id: 'season_1:757091869183311872',
        citadel_id: cit.citadel_id,
        mission_type: 'garrison_transfer',
        status: 'marching',
        from_q: cit.center_q,
        from_r: cit.center_r,
        to_q: myOp.center_q,
        to_r: myOp.center_r,
        cur_q: cit.center_q,
        cur_r: cit.center_r,
        to_outpost_id: myOp.outpost_id,
        from_outpost_id: null,
        relay_meta: {},
        units_json: { totalUnits: 20, stacks: [{ unitType: 'infantry', count: 20 }] },
        cargo_json: {
          unitsDeductedFromSource: true,
          convoyPayload: {
            food: 50,
            water: 50,
            items: { raw_11_quang_sat_dong: 60 }, // 280 + 60 = 340 > rawCap 300 -> 40 overflow returns to Citadel!
            fromOutpostId: null,
            toOutpostId: myOp.outpost_id,
            stayAtDestination: true,
          },
        },
        started_at: new Date(start).toISOString(),
        eta_at: new Date(start + HOUR_MS).toISOString(),
      },
    ],
  };

  const makeMockClient = () => ({
    release() {},
    async query(rawSql, params = []) {
      const sql = rawSql.replace(/\s+/g, ' ').trim();
      if (/^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE SAVEPOINT)/i.test(sql)) return { rows: [] };
      if (/FROM realm\.seasons/i.test(sql)) return { rows: [{ season_id: 'season_1', name: 'Mùa 1', seed: 202628, current_stage: 2, status: 'active', starts_at: new Date(start - 4 * DAY_MS).toISOString() }] };
      if (/SELECT \* FROM realm\.players WHERE player_id = \$1/i.test(sql) || /SELECT \* FROM realm\.players WHERE season_id = \$1 AND user_id = \$2/i.test(sql)) {
        return { rows: [{ ...pgState.player }] };
      }
      if (/SELECT \* FROM realm\.citadels WHERE citadel_id = \$1/i.test(sql) || /SELECT \* FROM realm\.citadels WHERE season_id = \$1 AND user_id = \$2/i.test(sql)) {
        return { rows: [{ ...pgState.citadel }] };
      }
      if (/SELECT outpost_id, center_q, center_r, level, status FROM realm\.outposts WHERE season_id = \$1/i.test(sql)) {
        return { rows: pgState.outposts.map((o) => ({ ...o })) };
      }
      if (/SELECT citadel_id, center_q, center_r, level FROM realm\.citadels WHERE season_id = \$1/i.test(sql)) {
        return { rows: [{ ...pgState.citadel }] };
      }
      if (/SELECT outpost_id FROM realm\.outposts WHERE season_id = \$1 AND center_q = \$2 AND center_r = \$3/i.test(sql)) {
        const hit = pgState.outposts.find((o) => o.center_q === params[1] && o.center_r === params[2]);
        return { rows: hit ? [{ outpost_id: hit.outpost_id }] : [] };
      }
      if (/SELECT \* FROM realm\.outposts WHERE outpost_id = \$1/i.test(sql)) {
        const hit = pgState.outposts.find((o) => o.outpost_id === params[0]);
        return { rows: hit ? [{ ...hit }] : [] };
      }
      if (/FROM realm\.outposts\b.*user_id = \$2/i.test(sql)) {
        return { rows: pgState.outposts.filter((o) => o.user_id === params[1]).map((o) => ({ ...o })) };
      }
      if (/FROM realm\.outposts\b.*user_id <> \$2/i.test(sql)) {
        return { rows: pgState.outposts.filter((o) => o.user_id !== params[1]).map((o) => ({ ...o })) };
      }
      if (/FROM realm\.marches/i.test(sql) && /SELECT/i.test(sql)) {
        return { rows: pgState.marches.filter((m) => m.status !== 'arrived').map((m) => ({ ...m })) };
      }
      if (/SELECT.*FROM realm\.army_units/i.test(sql)) {
        return { rows: Object.entries(pgState.armyUnits).map(([unit_type, count]) => ({ unit_type, count, wounded: 0, train_level: 0 })) };
      }
      if (/UPDATE realm\.players SET pvp_spoils_tl = pvp_spoils_tl \+ \$1, tri_linh = tri_linh \+ \$2/i.test(sql)) {
        pgState.player.pvp_spoils_tl += Number(params[0]);
        pgState.player.tri_linh += Number(params[1]);
        return { rows: [] };
      }
      if (/UPDATE realm\.players SET tri_linh = \$1, pvp_spoils_tl = \$2, meta = \$3/i.test(sql)) {
        pgState.player.tri_linh = Number(params[0]);
        pgState.player.pvp_spoils_tl = Number(params[1]);
        pgState.player.meta = JSON.parse(params[2]);
        return { rows: [] };
      }
      if (/UPDATE realm\.citadels SET inventory_json = \$1/i.test(sql)) {
        pgState.citadel.inventory_json = JSON.parse(params[0]);
        return { rows: [] };
      }
      if (/UPDATE realm\.citadels SET buildings_json = \$1(?:::jsonb)?, inventory_json = \$2(?:::jsonb)?, food_stock = \$3, water_stock = \$4/i.test(sql)) {
        pgState.citadel.buildings_json = JSON.parse(params[0]);
        pgState.citadel.inventory_json = JSON.parse(params[1]);
        pgState.citadel.food_stock = Number(params[2]);
        pgState.citadel.water_stock = Number(params[3]);
        return { rows: [] };
      }
      if (/INSERT INTO realm\.army_units/i.test(sql)) {
        const ut = params[4];
        const add = Number(params[5]);
        pgState.armyUnits[ut] = (pgState.armyUnits[ut] || 0) + add;
        return { rows: [] };
      }
      if (/UPDATE realm\.outposts SET food_stock = \$1, water_stock = \$2, inventory_json = \$3::jsonb, garrison_json = \$4::jsonb/i.test(sql)) {
        const op = pgState.outposts.find((o) => o.outpost_id === params[5]);
        if (op) {
          op.food_stock = Number(params[0]);
          op.water_stock = Number(params[1]);
          op.inventory_json = JSON.parse(params[2]);
          op.garrison_json = JSON.parse(params[3]);
        }
        return { rows: [] };
      }
      if (/UPDATE realm\.marches/i.test(sql)) {
        const mid = params[params.length - 1];
        const m = pgState.marches.find((x) => x.march_id === mid);
        if (m && /SET status = 'arrived'/i.test(sql)) m.status = 'arrived';
        return { rows: [] };
      }
      return { rows: [] };
    },
  });
  const pool = {
    query: (s, p) => makeMockClient().query(s, p),
    connect: async () => makeMockClient(),
  };

  const app = express();
  app.use(express.json());
  mountRealmRoutes(app, {
    env: { NODE_ROLE: 'tuf', EDGE_AUTH_SECRET: EDGE_SECRET },
    pool,
    getNowMs: () => arriveTime,
  });
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/realm/state`, {
      headers: signEdgeHeaders(EDGE_SECRET, '757091869183311872', { tsMs: Date.now() }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    // Collision refund survived final flush & preserved exact buckets!
    assert.equal(pgState.player.pvp_spoils_tl, 700, 'PG lazy settlement must preserve pvp_spoils_tl refund');
    assert.equal(pgState.player.tri_linh, 1000, 'PG lazy settlement must preserve pure tri_linh refund');
    assert.equal(pgState.citadel.inventory_json.ref_19_vat_lieu_tuong, 20, 'PG lazy settlement must NOT overwrite refunded materials');
    assert.equal(pgState.armyUnits.worker, 12, 'Founding workers must be restored to army_units on collision');
    // Convoy overflow capped at Lv.1 farm_estate garrisonCap=100 & rawCap=300; overflow returned to Main Citadel!
    const destOp = pgState.outposts.find((o) => o.outpost_id === myOp.outpost_id);
    assert.equal(destOp.garrison_json.infantry, 100, 'Garrison must be capped at Lv.1 garrisonCap=100');
    assert.equal(pgState.armyUnits.infantry, 15, '15 overflow infantry must return safely to Main Citadel');
    assert.equal(destOp.inventory_json.raw_11_quang_sat_dong, 300, 'Raw stock must be capped at Lv.1 rawCap=300');
    assert.equal(pgState.citadel.inventory_json.raw_11_quang_sat_dong, 90, '40 overflow raw_11 (50+40) must return to Main Citadel');
  } finally {
    server.close();
  }
});

test('Fix #3, #4, #6, #7: Server ignores untrusted body.fog=2, Ally outpost resupplies (0 friendly-fire siege), shielded outpost blocked at dispatch, and PG SQLSTATE 42P01/42501 -> generic HTTP 500', async () => {
  const EDGE_SECRET = 'fix3467-secret';
  const nowMs = Date.UTC(2026, 11, 10, 12, 0, 0);
  const startMs = nowMs - 8 * DAY_MS; // Stage 3
  const distantHex = findSafeLandHex(700, 700, { insideCore: false });
  const allyOpHex = findSafeLandHex(306, 558, { insideCore: false });
  const enemyOpHex = findSafeLandHex(314, 558, { insideCore: false });

  const UID_ME = '757091869183311872';
  const UID_ALLY = '111111111111111111';
  const UID_ENEMY = '222222222222222222';
  const db = {
    players: [
      { player_id: `season_1:${UID_ME}`, season_id: 'season_1', user_id: UID_ME, tri_linh: 20000, pvp_spoils_tl: 0, alliance_id: 'ally_1', meta: {} },
      { player_id: `season_1:${UID_ALLY}`, season_id: 'season_1', user_id: UID_ALLY, tri_linh: 10000, pvp_spoils_tl: 0, alliance_id: 'ally_1', meta: {} },
      { player_id: `season_1:${UID_ENEMY}`, season_id: 'season_1', user_id: UID_ENEMY, tri_linh: 10000, pvp_spoils_tl: 0, alliance_id: 'ally_2', newbie_shield_until: new Date(nowMs + DAY_MS).toISOString(), meta: {} },
    ],
    citadels: [
      { citadel_id: 'cit_me', season_id: 'season_1', player_id: `season_1:${UID_ME}`, user_id: UID_ME, name: 'Thành Me', center_q: 296, center_r: 558, level: 3, food_stock: 500, water_stock: 500, inventory_json: { ref_19_vat_lieu_tuong: 50, ref_21_go_dong_xe: 50 }, buildings_json: {} },
    ],
    outposts: [
      { outpost_id: 'op_ally', season_id: 'season_1', player_id: `season_1:${UID_ALLY}`, user_id: UID_ALLY, name: 'Trạm Đồng Minh', specialty: 'supply_fort', center_q: allyOpHex.q, center_r: allyOpHex.r, level: 1, food_stock: 300, water_stock: 200, garrison_json: { infantry: 20 }, status: 'active' },
      { outpost_id: 'op_enemy_shielded', season_id: 'season_1', player_id: `season_1:${UID_ENEMY}`, user_id: UID_ENEMY, name: 'Trạm Khiên', specialty: 'farm_estate', center_q: enemyOpHex.q, center_r: enemyOpHex.r, level: 1, food_stock: 200, water_stock: 200, garrison_json: { infantry: 10 }, status: 'active' },
    ],
    outpostTiles: [
      { outpost_id: 'op_enemy_shielded', q: enemyOpHex.q, r: enemyOpHex.r, slot_index: 0, building_id: 'bld_10_thap_trinh_sat', building_level: 1 },
    ],
    armyUnits: [
      { citadel_id: 'cit_me', unit_type: 'worker', count: 30 },
      { citadel_id: 'cit_me', unit_type: 'infantry', count: 50 },
    ],
    marches: [],
    dmOutbox: [],
  };

  let forcePgSqlstate = null;
  const makeClient = () => ({
    release() {},
    async query(rawSql, params = []) {
      const sql = rawSql.replace(/\s+/g, ' ').trim();
      if (/^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE SAVEPOINT)/i.test(sql)) return { rows: [] };
      if (forcePgSqlstate) {
        const err = new Error(forcePgSqlstate.message);
        err.code = forcePgSqlstate.code;
        throw err;
      }
      if (/FROM realm\.seasons/i.test(sql)) {
        return { rows: [{ season_id: 'season_1', name: 'Mùa 1', seed: 20261214, grid_size: 900, current_stage: 3, status: 'active', starts_at: new Date(startMs).toISOString() }] };
      }
      if (/FROM realm\.players WHERE season_id = \$1 AND user_id = \$2/i.test(sql)) {
        const p = db.players.find((x) => x.user_id === params[1]);
        return { rows: p ? [{ ...p }] : [] };
      }
      if (/FROM realm\.players WHERE player_id = \$1/i.test(sql)) {
        const p = db.players.find((x) => x.player_id === params[0]);
        return { rows: p ? [{ ...p }] : [] };
      }
      if (/FROM realm\.citadels WHERE season_id = \$1 AND user_id = \$2/i.test(sql)) {
        const c = db.citadels.find((x) => x.user_id === params[1]);
        return { rows: c ? [{ ...c }] : [] };
      }
      if (/FROM realm\.citadels WHERE season_id = \$1/i.test(sql)) {
        return { rows: db.citadels.map((c) => ({ ...c })) };
      }
      if (/FROM realm\.outposts\b.*ABS\((?:o\.)?center_q - \$2\)/i.test(sql)) {
        return {
          rows: db.outposts
            .filter((o) => o.status !== 'ruined' && Math.abs(o.center_q - params[1]) <= 2 && Math.abs(o.center_r - params[2]) <= 2)
            .map((o) => {
              const owner = db.players.find((p) => p.player_id === o.player_id);
              return { ...o, owner_alliance_id: owner?.alliance_id || null, owner_meta: owner?.meta || {}, owner_newbie_shield_until: owner?.newbie_shield_until || null };
            }),
        };
      }
      if (/FROM realm\.outposts WHERE season_id = \$1/i.test(sql)) {
        return { rows: db.outposts.map((o) => ({ ...o })) };
      }
      if (/FROM realm\.outpost_tiles WHERE outpost_id = \$1/i.test(sql)) {
        return { rows: db.outpostTiles.filter((t) => t.outpost_id === params[0]) };
      }
      if (/FROM realm\.outpost_tiles WHERE season_id = \$1/i.test(sql)) {
        return { rows: db.outpostTiles };
      }
      if (/FROM realm\.marches/i.test(sql) && /SELECT/i.test(sql)) {
        return { rows: db.marches.filter((m) => ['marching', 'returning', 'retreating', 'camping'].includes(m.status)).map((m) => ({ ...m })) };
      }
      if (/FROM realm\.army_units WHERE citadel_id = \$1/i.test(sql)) {
        return { rows: db.armyUnits.filter((a) => a.citadel_id === params[0]) };
      }
      if (/INSERT INTO realm\.marches/i.test(sql)) {
        const m = {
          march_id: params[0], season_id: params[1], player_id: params[2], citadel_id: params[3],
          mission_type: params[4], status: 'marching',
          from_q: params[5], from_r: params[6], to_q: params[7], to_r: params[8],
          cur_q: params[9], cur_r: params[10],
          units_json: JSON.parse(params[11]), cargo_json: JSON.parse(params[12]),
          carts_count: params[13], has_scout: params[14], has_mage: params[15],
          pace_min_per_hex: params[16], started_at: params[17], eta_at: params[18], updated_at: params[19],
          from_outpost_id: params[20] ?? null, to_outpost_id: params[21] ?? null,
          relay_meta: params[22] ? JSON.parse(params[22]) : {},
        };
        db.marches.push(m);
        return { rows: [m] };
      }
      if (/INSERT INTO realm\.dm_outbox/i.test(sql)) {
        db.dmOutbox.push({ outbox_id: params[0], user_id: params[2], event_type: 'radar_outpost_raid', payload: JSON.parse(params[3]) });
        return { rows: [] };
      }
      if (/UPDATE realm\.marches SET early_warned_at/i.test(sql)) {
        return { rows: [{ march_id: params[1] }] };
      }
      return { rows: [] };
    },
  });
  const pool = { query: (s, p) => makeClient().query(s, p), connect: async () => makeClient() };

  const app = express();
  app.use(express.json());
  mountRealmRoutes(app, {
    env: { NODE_ROLE: 'tuf', EDGE_AUTH_SECRET: EDGE_SECRET },
    pool,
    getNowMs: () => nowMs,
  });
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const headers = { 'Content-Type': 'application/json', ...signEdgeHeaders(EDGE_SECRET, UID_ME) };

  try {
    // Fix #3: Passing untrusted fog: 2 on unrevealed distant hex MUST be rejected!
    const fogRes = await fetch(`${baseUrl}/api/realm/outpost/found`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        q: distantHex.q,
        r: distantHex.r,
        specialty: 'farm_estate',
        units: [{ unitType: 'worker', count: 10 }],
        fog: 2,
      }),
    });
    assert.equal(fogRes.status, 400);
    const fogJson = await fogRes.json();
    assert.equal(fogJson.error, 'OUTPOST_TILE_NOT_REVEALED');

    // Fix #4: Marching to Ally's outpost MUST stay 'march' (NEVER rewrite to 'siege'!)
    const allyMarchRes = await fetch(`${baseUrl}/api/realm/marches/dispatch`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        path: [{ q: 296, r: 558 }, { q: allyOpHex.q, r: allyOpHex.r }],
        units: [{ unitType: 'infantry', count: 20 }],
        hasBridge: true,
      }),
    });
    assert.equal(allyMarchRes.status, 200);
    const allyMarchJson = await allyMarchRes.json();
    assert.equal(allyMarchJson.missionType, 'march', 'Ally outpost march must NOT be rewritten to siege');

    // Fix #4: Explicit siege against Ally outpost MUST be blocked (403)
    const allySiegeRes = await fetch(`${baseUrl}/api/realm/marches/dispatch`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        marchType: 'siege',
        path: [{ q: 296, r: 558 }, { q: allyOpHex.q, r: allyOpHex.r }],
        units: [{ unitType: 'infantry', count: 10 }],
        hasBridge: true,
      }),
    });
    assert.equal(allySiegeRes.status, 403);
    assert.equal((await allySiegeRes.json()).error, 'OUTPOST_FRIENDLY_FIRE_FORBIDDEN');

    // Fix #4: resolveOutpostSupplyCutRaid also blocks Ally/Clan friendly fire directly
    await assert.rejects(
      () => resolveOutpostSupplyCutRaid(makeClient(), { march_id: 'm_ff', player_id: `season_1:${UID_ME}`, units_json: { stacks: [{ unitType: 'infantry', count: 20 }] } }, db.outposts[0], {
        nowMs,
        attackerPlayer: db.players[0],
        defenderPlayer: db.players[1],
      }),
      /OUTPOST_FRIENDLY_FIRE_FORBIDDEN/,
    );

    // Fix #6: Dispatching siege against shielded defender's outpost MUST fail at dispatch time (403 NEWBIE_SHIELD_ACTIVE)
    const shieldRes = await fetch(`${baseUrl}/api/realm/marches/dispatch`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        path: [{ q: 296, r: 558 }, { q: enemyOpHex.q, r: enemyOpHex.r }],
        units: [{ unitType: 'infantry', count: 10 }],
        hasBridge: true,
      }),
    });
    assert.equal(shieldRes.status, 403);
    assert.equal((await shieldRes.json()).error, 'NEWBIE_SHIELD_ACTIVE');

    // Fix #6: Watchtower 36-hex PG radar lookup works live without opts.facilities
    const wtScan = await scanOutpostRadarAndEnqueueDm(
      makeClient(),
      { march_id: 'm_pg_wt', season_id: 'season_1', player_id: `season_1:${UID_ME}`, cur_q: enemyOpHex.q + 30, cur_r: enemyOpHex.r, pace_min_per_hex: 2, units_json: { stacks: [{ unitType: 'cavalry', count: 30 }] } },
      db.outposts[1],
      nowMs,
    );
    assert.equal(wtScan.alertQueued, true);
    assert.equal(wtScan.radarRadius, 36);
    assert.equal(wtScan.hasWatchtower, true);

    // Minor #14: GET /api/realm/state exposes fromOutpostId, toOutpostId, relayMeta on hydrated marches!
    const stRes = await fetch(`${baseUrl}/api/realm/state`, { headers });
    assert.equal(stRes.status, 200);
    const stJson = await stRes.json();
    assert.equal(Array.isArray(stJson.marches), true);
    const allyM = stJson.marches.find((m) => m.toOutpostId === 'op_ally');
    assert.ok(allyM, 'Hydrated marches must expose toOutpostId for Task 11 UI');
    assert.ok('fromOutpostId' in allyM && 'relayMeta' in allyM);

    // Fix #7: Real PG SQLSTATE 42P01 / 42501 -> generic HTTP 500; 40001 -> HTTP 409
    for (const [sqlstate, rawMessage, expStatus, expCode] of [
      ['42P01', 'relation "realm.secret_table" does not exist', 500, 'REALM_INTERNAL_ERROR'],
      ['42501', 'permission denied for table realm.players', 500, 'REALM_INTERNAL_ERROR'],
      ['40001', 'could not serialize access due to concurrent update', 409, 'SERIALIZATION_FAILURE'],
    ]) {
      forcePgSqlstate = { code: sqlstate, message: rawMessage };
      const pgErrRes = await fetch(`${baseUrl}/api/realm/outpost/abandon`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ outpostId: 'op_any' }),
      });
      assert.equal(pgErrRes.status, expStatus, `SQLSTATE ${sqlstate} must map to HTTP ${expStatus}`);
      const pgErrJson = await pgErrRes.json();
      assert.equal(pgErrJson.error, expCode);
      assert.equal(/permission denied|secret_table|42P01|42501/i.test(JSON.stringify(pgErrJson)), false);
    }
    forcePgSqlstate = null;
  } finally {
    server.close();
  }
});

test('Fix #5, #8, #9, #10, #11, #12, #15: Recall op_A->op_B returns to op_A, Mining Camp -25% harvest ETA, ruined abandon blocked, no phantom auto-convoy workers, 72h ruin garrison evacuation, pre-debit slot check & nullable relay_meta', async () => {
  const start = Date.UTC(2026, 11, 5, 10, 0, 0);
  const mainCit = {
    citadel_id: 'cit_f5',
    season_id: 'season_1',
    player_id: 'season_1:u_f5',
    user_id: 'u_f5',
    center_q: 296,
    center_r: 558,
    level: 3,
    inventory_json: { ref_19_vat_lieu_tuong: 100, ref_20_da_khac_an: 100, ref_17_thep_tinh_luyen: 50 },
  };
  const opA = {
    outpost_id: 'op_A',
    season_id: 'season_1',
    player_id: 'season_1:u_f5',
    user_id: 'u_f5',
    name: 'Trạm A',
    specialty: 'mining_camp',
    center_q: 280,
    center_r: 550,
    level: 1,
    food_stock: 200,
    water_stock: 150,
    garrison_json: { worker: 20, infantry: 30 },
    status: 'active',
    last_upkeep_at: new Date(start).toISOString(),
  };
  const opB = {
    outpost_id: 'op_B',
    season_id: 'season_1',
    player_id: 'season_1:u_f5',
    user_id: 'u_f5',
    name: 'Trạm B',
    specialty: 'farm_estate',
    center_q: 280,
    center_r: 550, // same coord used only for speed comparison later; distinct for recall test below
    level: 1,
    status: 'active',
  };
  const opBDistinct = { ...opB, center_q: 268, center_r: 550 };
  const player = { player_id: 'season_1:u_f5', season_id: 'season_1', user_id: 'u_f5', tri_linh: 10000, pvp_spoils_tl: 0, meta: {} };
  const tx = {
    citadel: mainCit,
    citadels: [mainCit],
    players: [player],
    outposts: [opA, opBDistinct],
    outpostTiles: [],
    marches: [],
  };

  // Fix #5: Recalling an outbound march op_A -> op_B MUST return to op_A (NOT op_B!)
  const destRecall = await resolveReturnDestination(tx, {
    status: 'marching',
    from_outpost_id: 'op_A',
    to_outpost_id: 'op_B',
    citadel_id: 'cit_f5',
    player_id: 'season_1:u_f5',
  }, { forRecall: true });
  assert.equal(destRecall.targetType, 'outpost');
  assert.equal(destRecall.outpostId, 'op_A');

  // Fix #5: Recalling an outbound Citadel -> op_B march returns to Main Citadel (NOT op_B!)
  const destCitRecall = await resolveReturnDestination(tx, {
    status: 'marching',
    from_outpost_id: null,
    to_outpost_id: 'op_B',
    citadel_id: 'cit_f5',
    player_id: 'season_1:u_f5',
    to_q: 268,
    to_r: 550,
  }, { forRecall: true });
  assert.equal(destCitRecall.targetType, 'citadel');
  assert.equal(destCitRecall.to_q, mainCit.center_q);
  assert.equal(destCitRecall.to_r, mainCit.center_r);

  // Fix #5: createMarch rejects non-existent or foreign fromOutpostId
  await assert.rejects(
    () => createMarch(tx, 'u_f5', {
      fromOutpostId: 'op_does_not_exist',
      path: [{ q: 280, r: 550 }, { q: 275, r: 550 }],
      units: [{ unitType: 'infantry', count: 5 }],
      hasBridge: true,
    }, start),
    /OUTPOST_NOT_FOUND/,
  );

  // Fix #8: Mining Camp -25% harvest duration actually applied to ETA in createMarch!
  const flatTile = (q, r) => ({ q, r, biomeId: 1, water: null, road: false, hasMine: q === 270 && r === 550 });
  const mCamp = await createMarch(tx, 'u_f5', {
    missionType: 'harvest',
    fromOutpostId: 'op_A',
    path: [{ q: 280, r: 550 }, { q: 270, r: 550 }],
    units: [{ unitType: 'worker', count: 10 }],
    hasBridge: true,
    tileResolver: flatTile,
  }, start);
  const txFarm = { ...tx, outposts: [{ ...opB, outpost_id: 'op_farm_same' }] };
  const mFarm = await createMarch(txFarm, 'u_f5', {
    missionType: 'harvest',
    fromOutpostId: 'op_farm_same',
    path: [{ q: 280, r: 550 }, { q: 270, r: 550 }],
    units: [{ unitType: 'worker', count: 10 }],
    hasBridge: true,
    tileResolver: flatTile,
  }, start);
  const campDurMs = Date.parse(mCamp.march.eta_at) - start;
  const farmDurMs = Date.parse(mFarm.march.eta_at) - start;
  assert.equal(Math.round((campDurMs / farmDurMs) * 100), 75, 'Mining Camp <= 20 hex harvest must cut ETA by exact -25%');

  // Fix #11: buildOutpostTileFacility checks occupied slot BEFORE debiting Tri Linh!
  await buildOutpostTileFacility(tx, 'u_f5', 'op_A', 280, 550, 'bld_13_gieng_nuoc', 0, { seasonStage: 2 });
  const tlAfterFirst = player.tri_linh;
  await assert.rejects(
    () => buildOutpostTileFacility(tx, 'u_f5', 'op_A', 280, 550, 'bld_09_tuong_thanh', 0, { seasonStage: 2 }),
    /FACILITY_SLOT_OCCUPIED/,
  );
  assert.equal(player.tri_linh, tlAfterFirst, 'Failed build on occupied slot must debit 0 Tri Linh');

  // Fix #11: upgradeOutpost rejects expanding onto a mine hex!
  await assert.rejects(
    () => upgradeOutpost(tx, 'u_f5', 'op_A', {
      seasonStage: 2,
      nowMs: start,
      tileResolver: (q, r) => ({ q, r, biomeId: 1, water: null, hasMine: !(q === 280 && r === 550) }),
    }),
    /OUTPOST_MINE_HEX_FORBIDDEN/,
  );

  // Fix #15: Outpost-to-outpost spacing checks full Lv.3 footprint (not only center_q/center_r)
  const lv3Op = { ...opA, outpost_id: 'op_lv3', level: 3, center_q: 250, center_r: 550 };
  const lv3Hexes = computeOutpostHexes(250, 550, 3);
  const outerH = lv3Hexes[1]; // (251, 550)
  // Place at (outerH.q + 3, outerH.r): distance 4 from center (250, 550) BUT distance 3 < 4 from outerH!
  assert.throws(
    () => validateOutpostPlacement({ ...tx, outposts: [lv3Op] }, 'u_f5', outerH.q + 3, outerH.r, 'farm_estate', {
      fog: 2,
      citadel: mainCit,
      tileResolver: (q, r) => ({ q, r, biomeId: 1, water: null, hasMine: false }),
    }),
    /OUTPOST_TOO_CLOSE_TO_OUTPOST/,
  );

  // Fix #10: Auto-Convoy has ZERO phantom workers when availableUnits.worker === 0
  const noPhantom = evaluateAutoConvoyDispatch(
    { ...opA, auto_convoy_json: { enabled: true, intervalHours: 6, safetyFloorPct: 25, foodQty: 50, workersCount: 0, escortUnits: {} } },
    { food: 350, water: 250, capFood: 400, capWater: 300, availableUnits: { worker: 0 } },
    { foodRoom: 500, waterRoom: 500 },
    { stage: 2 },
    start + 7 * HOUR_MS,
  );
  assert.equal(noPhantom.shouldDispatch, false);
  assert.equal(noPhantom.reason, 'INSUFFICIENT_ESCORT_OR_WORKERS');

  // Fix #10: 72h upkeep ruin evacuates garrison safely (does NOT silently vanish troops)
  const decayOp = { ...opA, outpost_id: 'op_decay_gar', garrison_json: { worker: 12, infantry: 8 } };
  const decay72 = settleOutpostUpkeepAndDecay(decayOp, { tri_linh: 0, pvp_spoils_tl: 0 }, start + 72 * HOUR_MS);
  assert.equal(decay72.status, 'ruined');
  assert.deepEqual(decay72.evacuatedGarrison, { worker: 12, infantry: 8 });
  assert.deepEqual(decayOp.garrison_json, {});

  // Fix #9: abandonOutpost rejects 'ruined' outposts with OUTPOST_ALREADY_RUINED (0 refund, 24h lock preserved)
  tx.outposts.push(decayOp);
  const refBeforeAbandon = mainCit.inventory_json.ref_19_vat_lieu_tuong;
  await assert.rejects(
    () => abandonOutpost(tx, 'u_f5', 'op_decay_gar', start + 73 * HOUR_MS),
    /OUTPOST_ALREADY_RUINED/,
  );
  assert.equal(mainCit.inventory_json.ref_19_vat_lieu_tuong, refBeforeAbandon);

  // Fix #12: Migration script uses nullable relay_meta + COALESCE in sync RPCs
  const migSql = buildV30OutpostsSchemaStatements('legacy').join('\n');
  assert.equal(/ADD COLUMN IF NOT EXISTS relay_meta JSONB NOT NULL/i.test(migSql), false, 'relay_meta must be nullable for rolling upgrades');
  assert.match(migSql, /COALESCE\(.*"relay_meta".*'\{\}'::jsonb\)/i);
});

test('Live E2E Fixes #4, #5, #6, #8: Ally arrival resupply, Outpost Raid returning + defender report, Recall razed-outpost persistence & Mining Camp HTTP -25% harvest', async () => {
  const EDGE_SECRET = 'live-e2e-fix-secret';
  const nowMs = Date.UTC(2026, 11, 10, 12, 0, 0);
  const startMs = nowMs - 8 * DAY_MS; // Stage 3
  const UID_ME = '757091869183311872';
  const UID_ALLY = '111111111111111111';
  const UID_ENEMY = '222222222222222222';

  // Find a real mine hex near (280, 550) for HTTP /api/realm/mine/harvest test
  let mineHex = null;
  for (let dq = -15; dq <= 15 && !mineHex; dq += 1) {
    for (let dr = -15; dr <= 15 && !mineHex; dr += 1) {
      if (dq === 0 && dr === 0) continue;
      const t = getTile(280 + dq, 550 + dr, 202628, { WORLD_GRID_SIZE: 900 });
      if (t.hasMine && hexDistance(280, 550, t.q, t.r) >= 4 && hexDistance(280, 550, t.q, t.r) <= 18) {
        mineHex = { q: t.q, r: t.r };
      }
    }
  }
  assert.ok(mineHex, 'Must locate a deterministic mine within 4..18 hexes of (280, 550)');

  const db = {
    players: [
      { player_id: `season_1:${UID_ME}`, season_id: 'season_1', user_id: UID_ME, display_name: 'Fuyumi', tri_linh: 20000, pvp_spoils_tl: 0, alliance_id: 'ally_sumi', army_train_lv: 0, meta: {} },
      { player_id: `season_1:${UID_ALLY}`, season_id: 'season_1', user_id: UID_ALLY, display_name: 'Sabito', tri_linh: 10000, pvp_spoils_tl: 0, alliance_id: 'ally_sumi', army_train_lv: 0, meta: {} },
      { player_id: `season_1:${UID_ENEMY}`, season_id: 'season_1', user_id: UID_ENEMY, display_name: 'Rival', tri_linh: 10000, pvp_spoils_tl: 0, alliance_id: 'ally_foe', army_train_lv: 0, newbie_shield_until: new Date(nowMs - DAY_MS).toISOString(), meta: {} },
    ],
    citadels: [
      { citadel_id: 'cit_me', season_id: 'season_1', player_id: `season_1:${UID_ME}`, user_id: UID_ME, name: 'Thành Fuyumi', center_q: 296, center_r: 558, level: 3, food_stock: 800, water_stock: 800, inventory_json: {}, buildings_json: { last_farm_accrual_at: new Date(nowMs).toISOString() }, placed_at: new Date(startMs).toISOString() },
      { citadel_id: 'cit_enemy', season_id: 'season_1', player_id: `season_1:${UID_ENEMY}`, user_id: UID_ENEMY, name: 'Thành Rival', center_q: 350, center_r: 558, level: 2, food_stock: 500, water_stock: 500, inventory_json: {}, buildings_json: {}, placed_at: new Date(startMs).toISOString() },
    ],
    outposts: [
      { outpost_id: 'op_camp_me', season_id: 'season_1', player_id: `season_1:${UID_ME}`, user_id: UID_ME, name: 'Trạm Mỏ Fuyumi', specialty: 'mining_camp', center_q: 280, center_r: 550, level: 1, hp: 600, max_hp: 600, def_power: 120, food_stock: 200, water_stock: 150, inventory_json: {}, garrison_json: { worker: 20 }, auto_convoy_json: { enabled: false }, status: 'active', last_upkeep_at: new Date(nowMs).toISOString(), updated_at: new Date(nowMs).toISOString(), meta: { last_accrual_at: new Date(nowMs).toISOString() } },
      { outpost_id: 'op_razed_origin', season_id: 'season_1', player_id: `season_1:${UID_ME}`, user_id: UID_ME, name: 'Trạm Bị Phá', specialty: 'supply_fort', center_q: 260, center_r: 550, level: 1, hp: 0, max_hp: 600, def_power: 0, food_stock: 0, water_stock: 0, inventory_json: {}, garrison_json: {}, auto_convoy_json: { enabled: false }, status: 'ruined', ruined_at: new Date(nowMs - HOUR_MS).toISOString(), last_upkeep_at: new Date(nowMs).toISOString(), updated_at: new Date(nowMs).toISOString(), meta: {} },
      { outpost_id: 'op_ally_resup', season_id: 'season_1', player_id: `season_1:${UID_ALLY}`, user_id: UID_ALLY, name: 'Trạm Tiếp Tế Sabito', specialty: 'supply_fort', center_q: 306, center_r: 558, level: 1, hp: 600, max_hp: 600, def_power: 144, food_stock: 300, water_stock: 200, inventory_json: {}, garrison_json: { infantry: 20 }, status: 'active', last_upkeep_at: new Date(nowMs).toISOString(), updated_at: new Date(nowMs).toISOString(), meta: {} },
      { outpost_id: 'op_enemy_raid', season_id: 'season_1', player_id: `season_1:${UID_ENEMY}`, user_id: UID_ENEMY, name: 'Đồn Địch', specialty: 'farm_estate', center_q: 316, center_r: 558, level: 2, hp: 1100, max_hp: 1100, def_power: 220, food_stock: 400, water_stock: 300, inventory_json: { raw_01_lua_gao: 120 }, garrison_json: { infantry: 15 }, status: 'active', last_upkeep_at: new Date(nowMs).toISOString(), updated_at: new Date(nowMs).toISOString(), meta: {} },
    ],
    armyUnits: [
      { citadel_id: 'cit_me', unit_type: 'worker', count: 30, wounded: 0 },
      { citadel_id: 'cit_me', unit_type: 'cavalry', count: 150, wounded: 0 },
      { citadel_id: 'cit_me', unit_type: 'infantry', count: 100, wounded: 0 },
    ],
    marches: [
      // Outbound march from razed outpost to recall via HTTP POST /api/realm/marches/recall
      {
        march_id: 'm_recall_razed',
        season_id: 'season_1',
        player_id: `season_1:${UID_ME}`,
        citadel_id: 'cit_me',
        mission_type: 'march',
        status: 'marching',
        from_q: 260,
        from_r: 550,
        to_q: 250,
        to_r: 550,
        cur_q: 255,
        cur_r: 550,
        from_outpost_id: 'op_razed_origin',
        to_outpost_id: null,
        relay_meta: { originOutpostId: 'op_razed_origin' },
        units_json: { totalUnits: 20, stacks: [{ unitType: 'infantry', count: 20 }] },
        cargo_json: { unitsDeductedFromSource: true, foodCapTons: 20, foodTonsStart: 20, waterCapTons: 2, waterTonsStart: 2, suppliesStartedAt: new Date(nowMs - 10 * 60_000).toISOString() },
        carts_count: 0,
        pace_min_per_hex: 3,
        started_at: new Date(nowMs - 15 * 60_000).toISOString(),
        eta_at: new Date(nowMs + 15 * 60_000).toISOString(),
      },
      // Overdue friendly march arriving at Ally outpost (low on food/water -> MUST resupply live!)
      {
        march_id: 'm_ally_visit',
        season_id: 'season_1',
        player_id: `season_1:${UID_ME}`,
        citadel_id: 'cit_me',
        mission_type: 'march',
        status: 'marching',
        from_q: 296,
        from_r: 558,
        to_q: 306,
        to_r: 558,
        cur_q: 296,
        cur_r: 558,
        from_outpost_id: null,
        to_outpost_id: 'op_ally_resup',
        relay_meta: { destOutpostId: 'op_ally_resup' },
        units_json: { totalUnits: 50, stacks: [{ unitType: 'infantry', count: 50 }] },
        cargo_json: { roundTripLegMs: 30 * 60_000, foodCapTons: 50, foodTonsStart: 10, waterCapTons: 5, waterTonsStart: 1, suppliesStartedAt: new Date(nowMs - 30 * 60_000).toISOString() },
        carts_count: 0,
        pace_min_per_hex: 3,
        started_at: new Date(nowMs - 35 * 60_000).toISOString(),
        eta_at: new Date(nowMs - 5 * 60_000).toISOString(),
      },
      // Overdue siege march raiding enemy Lv.2 outpost -> MUST transition to 'returning' with raidLoot + record defender battle report!
      {
        march_id: 'm_enemy_raid_live',
        season_id: 'season_1',
        player_id: `season_1:${UID_ME}`,
        citadel_id: 'cit_me',
        mission_type: 'siege',
        status: 'marching',
        from_q: 296,
        from_r: 558,
        to_q: 316,
        to_r: 558,
        cur_q: 296,
        cur_r: 558,
        from_outpost_id: null,
        to_outpost_id: null,
        relay_meta: {},
        units_json: { totalUnits: 120, stacks: [{ unitType: 'cavalry', count: 120 }] },
        cargo_json: { roundTripLegMs: 40 * 60_000, foodCapTons: 120, foodTonsStart: 120, waterCapTons: 12, waterTonsStart: 12, suppliesStartedAt: new Date(nowMs - 45 * 60_000).toISOString() },
        carts_count: 0,
        pace_min_per_hex: 2,
        started_at: new Date(nowMs - 45 * 60_000).toISOString(),
        eta_at: new Date(nowMs - 5 * 60_000).toISOString(),
      },
    ],
  };

  const makeClient = () => ({
    release() {},
    async query(rawSql, params = []) {
      const sql = rawSql.replace(/\s+/g, ' ').trim();
      if (/^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE SAVEPOINT)/i.test(sql)) return { rows: [] };
      if (/FROM realm\.seasons/i.test(sql)) {
        return { rows: [{ season_id: 'season_1', name: 'Mùa 1', seed: 202628, grid_size: 900, current_stage: 3, status: 'active', starts_at: new Date(startMs).toISOString() }] };
      }
      if (/FROM realm\.players WHERE season_id = \$1 AND user_id = \$2/i.test(sql)) {
        const p = db.players.find((x) => x.user_id === params[1]);
        return { rows: p ? [{ ...p }] : [] };
      }
      if (/FROM realm\.players WHERE player_id = \$1/i.test(sql)) {
        const p = db.players.find((x) => x.player_id === params[0]);
        return { rows: p ? [{ ...p }] : [] };
      }
      if (/FROM realm\.citadels WHERE citadel_id = \$1/i.test(sql)) {
        const c = db.citadels.find((x) => x.citadel_id === params[0]);
        return { rows: c ? [{ ...c }] : [] };
      }
      if (/FROM realm\.citadels WHERE season_id = \$1 AND user_id = \$2/i.test(sql)) {
        const c = db.citadels.find((x) => x.user_id === params[1]);
        return { rows: c ? [{ ...c }] : [] };
      }
      if (/FROM realm\.citadels WHERE season_id = \$1 AND player_id = \$2/i.test(sql)) {
        const c = db.citadels.find((x) => x.player_id === params[1]);
        return { rows: c ? [{ ...c }] : [] };
      }
      if (/FROM realm\.outposts WHERE outpost_id = \$1/i.test(sql)) {
        const o = db.outposts.find((x) => x.outpost_id === params[0]);
        return { rows: o ? [{ ...o }] : [] };
      }
      if (/FROM realm\.outposts\b.*ABS\((?:o\.)?center_q - \$2\)/i.test(sql)) {
        return {
          rows: db.outposts
            .filter((o) => o.status !== 'ruined' && Math.abs(o.center_q - params[1]) <= 2 && Math.abs(o.center_r - params[2]) <= 2)
            .map((o) => {
              const owner = db.players.find((p) => p.player_id === o.player_id);
              return { ...o, owner_alliance_id: owner?.alliance_id || null, owner_meta: owner?.meta || {}, owner_newbie_shield_until: owner?.newbie_shield_until || null };
            }),
        };
      }
      if (/FROM realm\.outposts\b.*user_id = \$2/i.test(sql)) {
        return { rows: db.outposts.filter((o) => o.user_id === params[1]).map((o) => ({ ...o })) };
      }
      if (/FROM realm\.outposts\b.*user_id <> \$2/i.test(sql)) {
        return { rows: db.outposts.filter((o) => o.user_id !== params[1]).map((o) => ({ ...o })) };
      }
      if (/FROM realm\.marches WHERE march_id = \$1 AND player_id = \$2/i.test(sql)) {
        const m = db.marches.find((x) => x.march_id === params[0] && x.player_id === params[1]);
        return { rows: m ? [{ ...m }] : [] };
      }
      if (/FROM realm\.marches\b.*eta_at <= \$3/i.test(sql)) {
        const cutoff = Date.parse(params[2]);
        return { rows: db.marches.filter((m) => m.player_id === params[1] && ['marching', 'returning', 'retreating', 'camping'].includes(m.status) && Date.parse(m.eta_at) <= cutoff).map((m) => ({ ...m })) };
      }
      if (/FROM realm\.marches/i.test(sql) && /SELECT/i.test(sql) && /player_id = \$2/i.test(sql)) {
        return { rows: db.marches.filter((m) => m.player_id === params[1] && ['marching', 'returning', 'retreating', 'camping'].includes(m.status)).map((m) => ({ ...m })) };
      }
      if (/FROM realm\.army_units WHERE citadel_id = \$1/i.test(sql)) {
        return { rows: db.armyUnits.filter((a) => a.citadel_id === params[0]).map((a) => ({ ...a })) };
      }
      if (/UPDATE realm\.army_units SET count = GREATEST/i.test(sql)) {
        const row = db.armyUnits.find((a) => a.citadel_id === params[3] && a.unit_type === params[4]);
        if (row) {
          row.count = Math.max(0, row.count - Number(params[0]));
          row.wounded = (row.wounded || 0) + Number(params[1]);
        }
        return { rows: [] };
      }
      if (/UPDATE realm\.outposts SET food_stock = GREATEST\(0, food_stock - \$1\)/i.test(sql)) {
        const o = db.outposts.find((x) => x.outpost_id === params[3]);
        if (o) {
          o.food_stock = Math.max(0, o.food_stock - Number(params[0]));
          o.water_stock = Math.max(0, o.water_stock - Number(params[1]));
        }
        return { rows: [] };
      }
      if (/UPDATE realm\.outposts SET garrison_json = \$1/i.test(sql)) {
        const o = db.outposts.find((x) => x.outpost_id === params[2]);
        if (o) o.garrison_json = JSON.parse(params[0]);
        return { rows: [] };
      }
      if (/UPDATE realm\.outposts SET level = \$1/i.test(sql)) {
        const o = db.outposts.find((x) => x.outpost_id === params[12]);
        if (o) {
          o.level = Number(params[0]);
          o.food_stock = Number(params[4]);
          o.water_stock = Number(params[5]);
          o.status = params[8];
        }
        return { rows: [] };
      }
      if (/UPDATE realm\.players SET meta = \$1/i.test(sql)) {
        const p = db.players.find((x) => x.player_id === params[2]);
        if (p) p.meta = JSON.parse(params[0]);
        return { rows: [] };
      }
      if (/UPDATE realm\.players SET tri_linh = \$1, pvp_spoils_tl = \$2, meta = \$3/i.test(sql)) {
        const p = db.players.find((x) => x.player_id === params[4]);
        if (p) {
          p.tri_linh = Number(params[0]);
          p.pvp_spoils_tl = Number(params[1]);
          p.meta = JSON.parse(params[2]);
        }
        return { rows: [] };
      }
      if (/UPDATE realm\.marches SET status = 'returning'/i.test(sql)) {
        const mid = params[params.length - 1];
        const m = db.marches.find((x) => x.march_id === mid);
        if (m) {
          m.status = 'returning';
          m.to_q = Number(params[2]);
          m.to_r = Number(params[3]);
          if (/to_outpost_id = \$5, relay_meta = \$6/i.test(sql)) {
            m.to_outpost_id = params[4];
            m.relay_meta = JSON.parse(params[5]);
            m.eta_at = params[7];
            if (/units_json = \$9/i.test(sql)) {
              m.units_json = JSON.parse(params[8]);
              m.cargo_json = JSON.parse(params[9]);
            } else {
              m.cargo_json = JSON.parse(params[8]);
            }
          } else if (/to_outpost_id = \$5, started_at = \$6/i.test(sql)) {
            m.to_outpost_id = params[4];
            m.eta_at = params[6];
            if (/units_json = \$8/i.test(sql)) {
              m.units_json = JSON.parse(params[7]);
              m.cargo_json = JSON.parse(params[8]);
            } else {
              m.cargo_json = JSON.parse(params[7]);
            }
          }
        }
        return { rows: [] };
      }
      if (/INSERT INTO realm\.marches/i.test(sql)) {
        const m = {
          march_id: params[0], season_id: params[1], player_id: params[2], citadel_id: params[3],
          mission_type: params[4], status: 'marching',
          from_q: params[5], from_r: params[6], to_q: params[7], to_r: params[8],
          cur_q: params[9], cur_r: params[10],
          units_json: JSON.parse(params[11]), cargo_json: JSON.parse(params[12]),
          carts_count: params[13], has_scout: params[14], has_mage: params[15],
          pace_min_per_hex: params[16], started_at: params[17], eta_at: params[18], updated_at: params[19],
          from_outpost_id: params[20] ?? null, to_outpost_id: params[21] ?? null,
          relay_meta: params[22] ? JSON.parse(params[22]) : {},
        };
        db.marches.push(m);
        return { rows: [m] };
      }
      return { rows: [] };
    },
  });
  const pool = { query: (s, p) => makeClient().query(s, p), connect: async () => makeClient() };

  const app = express();
  app.use(express.json());
  mountRealmRoutes(app, {
    env: { NODE_ROLE: 'tuf', EDGE_AUTH_SECRET: EDGE_SECRET },
    pool,
    getNowMs: () => nowMs,
  });
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const headers = { 'Content-Type': 'application/json', ...signEdgeHeaders(EDGE_SECRET, UID_ME) };

  try {
    // 1. Live HTTP Recall of a march whose origin outpost was razed -> persists to_outpost_id = null & relay_meta.reroutedToCitadelId!
    const recRes = await fetch(`${baseUrl}/api/realm/marches/recall`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ marchId: 'm_recall_razed' }),
    });
    assert.equal(recRes.status, 200);
    const recJson = await recRes.json();
    assert.equal(recJson.ok, true);
    assert.equal(recJson.reroutedToMainCitadel, true);
    const recMarch = db.marches.find((m) => m.march_id === 'm_recall_razed');
    assert.equal(recMarch.to_q, 296);
    assert.equal(recMarch.to_r, 558);
    assert.equal(recMarch.to_outpost_id, null);
    assert.equal(recMarch.relay_meta.reroutedToCitadelId, 'cit_me');

    // 2. Live GET /api/realm/state lazy settlement settles:
    //    - Ally outpost visit -> resupplies Food & Water from Sabito's outpost!
    //    - Enemy Lv.2 outpost raid -> downgrades Lv.2->1, persists defender battle report, transitions attacker march to 'returning' with raidLoot!
    const stRes = await fetch(`${baseUrl}/api/realm/state`, { headers });
    assert.equal(stRes.status, 200);
    const stJson = await stRes.json();
    assert.equal(stJson.ok, true);

    const allyOpAfter = db.outposts.find((o) => o.outpost_id === 'op_ally_resup');
    assert.ok(allyOpAfter.food_stock < 300, 'Ally outpost food_stock must decrease when resupplying allied march live');
    assert.ok(allyOpAfter.water_stock < 200, 'Ally outpost water_stock must decrease when resupplying allied march live');

    const enemyOpAfter = db.outposts.find((o) => o.outpost_id === 'op_enemy_raid');
    assert.equal(enemyOpAfter.level, 1, 'Enemy Lv.2 outpost must downgrade to Lv.1 on raid win');
    const raidMarchAfter = db.marches.find((m) => m.march_id === 'm_enemy_raid_live');
    assert.equal(raidMarchAfter.status, 'returning', 'Surviving outpost raid march must transition to returning (not instant teleport)');
    assert.ok(raidMarchAfter.cargo_json?.raidLoot?.food > 0, 'Returning outpost raid march must carry raidLoot');
    const enemyPlayer = db.players.find((p) => p.user_id === UID_ENEMY);
    assert.ok(Array.isArray(enemyPlayer.meta?.battle_reports) && enemyPlayer.meta.battle_reports.length >= 1, 'Defender must receive outpost raid battle report');

    // 3. Live HTTP POST /api/realm/mine/harvest with fromOutpostId (Mining Camp <= 20 hexes) -> -25% harvest time & deducts outpost workers!
    const harvRes = await fetch(`${baseUrl}/api/realm/mine/harvest`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ q: mineHex.q, r: mineHex.r, fromOutpostId: 'op_camp_me', workersCount: 8 }),
    });
    assert.equal(harvRes.status, 200);
    const harvJson = await harvRes.json();
    assert.equal(harvJson.ok, true);
    assert.equal(harvJson.fromOutpostId, 'op_camp_me');
    assert.equal(harvJson.miningCampBonus, true);
    assert.equal(harvJson.harvestTimeReductionPct, 25);
    assert.equal(db.outposts.find((o) => o.outpost_id === 'op_camp_me').garrison_json.worker, 12, '8 workers deducted from mining_camp garrison');
  } finally {
    server.close();
  }
});

// ---------------------------------------------------------------------------
// 11. Fix Round 2 Regressions (Troop Conservation, Duplicate Units, Recall Refunds, Zero-Dist/Wagons & 24/36 Radar)
// ---------------------------------------------------------------------------
test('Fix Round 2: No troop dup on bogus toOutpostId, duplicate unitType array rejected, outpost-origin scout/siege/raid/recall conserve troops & refunds, zero-dist & wagon guards on fromOutpostId, 24 vs 36-hex incomingHostileMarches radar', async () => {
  const EDGE_SECRET = 'fix-r2-secret';
  const nowMs = Date.UTC(2026, 11, 12, 12, 0, 0);
  const startMs = nowMs - 8 * DAY_MS; // Stage 3
  const UID_ME = '757091869183311872';
  const UID_ENEMY = '222222222222222222';

  const db = {
    players: [
      { player_id: `season_1:${UID_ME}`, season_id: 'season_1', user_id: UID_ME, display_name: 'Fuyumi', tri_linh: 5000, pvp_spoils_tl: 100, alliance_id: 'ally_sumi', army_train_lv: 0, meta: {} },
      { player_id: `season_1:${UID_ENEMY}`, season_id: 'season_1', user_id: UID_ENEMY, display_name: 'Rival', tri_linh: 10000, pvp_spoils_tl: 0, alliance_id: 'ally_foe', army_train_lv: 0, newbie_shield_until: new Date(nowMs - DAY_MS).toISOString(), meta: {} },
    ],
    citadels: [
      { citadel_id: 'cit_me', season_id: 'season_1', player_id: `season_1:${UID_ME}`, user_id: UID_ME, name: 'Thành Fuyumi', center_q: 296, center_r: 558, level: 3, food_stock: 500, water_stock: 500, inventory_json: { ref_19_vat_lieu_tuong: 10, ref_21_go_dong_xe: 10, wagon: 0, boat: 0 }, buildings_json: { last_farm_accrual_at: new Date(nowMs).toISOString() }, placed_at: new Date(startMs).toISOString() },
      { citadel_id: 'cit_enemy', season_id: 'season_1', player_id: `season_1:${UID_ENEMY}`, user_id: UID_ENEMY, name: 'Thành Rival', center_q: 266, center_r: 550, level: 2, hp: 1000, max_hp: 1000, def_power: 300, stability: 100, food_stock: 400, water_stock: 400, inventory_json: {}, buildings_json: {}, placed_at: new Date(startMs).toISOString() },
    ],
    outposts: [
      { outpost_id: 'op_home_a', season_id: 'season_1', player_id: `season_1:${UID_ME}`, user_id: UID_ME, name: 'Trạm Chủ A', specialty: 'supply_fort', center_q: 280, center_r: 550, level: 1, hp: 600, max_hp: 600, def_power: 144, food_stock: 200, water_stock: 150, inventory_json: {}, garrison_json: { infantry: 50 }, auto_convoy_json: { enabled: false }, status: 'active', last_upkeep_at: new Date(nowMs).toISOString(), updated_at: new Date(nowMs).toISOString(), meta: { last_accrual_at: new Date(nowMs).toISOString() } },
      { outpost_id: 'op_radar_no_wt', season_id: 'season_1', player_id: `season_1:${UID_ME}`, user_id: UID_ME, name: 'Trạm Không Tháp', specialty: 'farm_estate', center_q: 700, center_r: 700, level: 1, hp: 600, max_hp: 600, def_power: 120, food_stock: 100, water_stock: 100, inventory_json: {}, garrison_json: {}, auto_convoy_json: { enabled: false }, status: 'active', last_upkeep_at: new Date(nowMs).toISOString(), updated_at: new Date(nowMs).toISOString(), meta: { last_accrual_at: new Date(nowMs).toISOString() } },
      { outpost_id: 'op_radar_wt', season_id: 'season_1', player_id: `season_1:${UID_ME}`, user_id: UID_ME, name: 'Trạm Có Tháp', specialty: 'supply_fort', center_q: 700, center_r: 200, level: 1, hp: 600, max_hp: 600, def_power: 144, food_stock: 100, water_stock: 100, inventory_json: {}, garrison_json: {}, auto_convoy_json: { enabled: false }, status: 'active', last_upkeep_at: new Date(nowMs).toISOString(), updated_at: new Date(nowMs).toISOString(), meta: { last_accrual_at: new Date(nowMs).toISOString() } },
      { outpost_id: 'op_enemy_r2', season_id: 'season_1', player_id: `season_1:${UID_ENEMY}`, user_id: UID_ENEMY, name: 'Đồn Địch R2', specialty: 'farm_estate', center_q: 274, center_r: 550, level: 1, hp: 600, max_hp: 600, def_power: 120, food_stock: 100, water_stock: 80, inventory_json: { raw_01_lua_gao: 40 }, garrison_json: { infantry: 5 }, status: 'active', last_upkeep_at: new Date(nowMs).toISOString(), updated_at: new Date(nowMs).toISOString(), meta: {} },
    ],
    outpostTiles: [
      { outpost_id: 'op_radar_wt', q: 700, r: 200, slot_index: 0, building_id: 'bld_10_thap_trinh_sat', building_level: 1 },
    ],
    armyUnits: [
      { citadel_id: 'cit_me', unit_type: 'infantry', count: 100, wounded: 0 },
      { citadel_id: 'cit_me', unit_type: 'worker', count: 20, wounded: 0 },
      { citadel_id: 'cit_enemy', unit_type: 'infantry', count: 30, wounded: 0 },
    ],
    marches: [
      // Test 1: Citadel-origin returning march with bogus to_outpost_id MUST NOT double Citadel army (100 stays 100!)
      {
        march_id: 'm_bogus_to_op',
        season_id: 'season_1',
        player_id: `season_1:${UID_ME}`,
        citadel_id: 'cit_me',
        mission_type: 'march',
        status: 'returning',
        from_q: 300,
        from_r: 558,
        to_q: 296,
        to_r: 558,
        cur_q: 296,
        cur_r: 558,
        from_outpost_id: null,
        to_outpost_id: 'op_nonexistent_exploit',
        relay_meta: {},
        units_json: { totalUnits: 80, stacks: [{ unitType: 'infantry', count: 80 }] },
        cargo_json: { foodCapTons: 80, foodTonsStart: 40, waterCapTons: 8, waterTonsStart: 4, suppliesStartedAt: new Date(nowMs - HOUR_MS).toISOString() },
        carts_count: 0,
        pace_min_per_hex: 3,
        started_at: new Date(nowMs - 2 * HOUR_MS).toISOString(),
        eta_at: new Date(nowMs - HOUR_MS).toISOString(),
      },
      // Test 3a: Outpost-origin scout instant round-trip -> MUST return 10 scouts to op_home_a!
      {
        march_id: 'm_op_scout_inst',
        season_id: 'season_1',
        player_id: `season_1:${UID_ME}`,
        citadel_id: 'cit_me',
        mission_type: 'scout',
        status: 'marching',
        from_q: 280,
        from_r: 550,
        to_q: 278,
        to_r: 550,
        cur_q: 280,
        cur_r: 550,
        from_outpost_id: 'op_home_a',
        to_outpost_id: null,
        relay_meta: { originOutpostId: 'op_home_a' },
        units_json: { totalUnits: 10, stacks: [{ unitType: 'scout', count: 10 }] },
        cargo_json: { unitsDeductedFromSource: true, fromOutpostId: 'op_home_a', roundTripLegMs: 5 * 60_000, foodCapTons: 10, foodTonsStart: 10, waterCapTons: 1, waterTonsStart: 1, suppliesStartedAt: new Date(nowMs - 30 * 60_000).toISOString() },
        carts_count: 0,
        pace_min_per_hex: 2,
        started_at: new Date(nowMs - 30 * 60_000).toISOString(),
        eta_at: new Date(nowMs - 20 * 60_000).toISOString(),
      },
      // Test 3b: Outpost-origin siege vs Enemy Citadel instant round-trip -> MUST NOT deduct losses from Main Citadel army_units, and returns ONLY survivors to op_home_a!
      {
        march_id: 'm_op_siege_cit',
        season_id: 'season_1',
        player_id: `season_1:${UID_ME}`,
        citadel_id: 'cit_me',
        mission_type: 'siege',
        status: 'marching',
        from_q: 280,
        from_r: 550,
        to_q: 266,
        to_r: 550,
        cur_q: 280,
        cur_r: 550,
        from_outpost_id: 'op_home_a',
        to_outpost_id: null,
        relay_meta: { originOutpostId: 'op_home_a' },
        units_json: { totalUnits: 40, stacks: [{ unitType: 'cavalry', count: 40 }] },
        cargo_json: { unitsDeductedFromSource: true, fromOutpostId: 'op_home_a', roundTripLegMs: 5 * 60_000, foodCapTons: 40, foodTonsStart: 40, waterCapTons: 4, waterTonsStart: 4, suppliesStartedAt: new Date(nowMs - 30 * 60_000).toISOString() },
        carts_count: 0,
        pace_min_per_hex: 2,
        started_at: new Date(nowMs - 30 * 60_000).toISOString(),
        eta_at: new Date(nowMs - 20 * 60_000).toISOString(),
      },
      // Test 3c: Outpost-origin instant-return raid on enemy outpost -> MUST deposit survivors & loot into op_home_a (not Main Citadel)!
      {
        march_id: 'm_op_raid_inst',
        season_id: 'season_1',
        player_id: `season_1:${UID_ME}`,
        citadel_id: 'cit_me',
        mission_type: 'siege',
        status: 'marching',
        from_q: 280,
        from_r: 550,
        to_q: 274,
        to_r: 550,
        cur_q: 280,
        cur_r: 550,
        from_outpost_id: 'op_home_a',
        to_outpost_id: null,
        relay_meta: { originOutpostId: 'op_home_a' },
        units_json: { totalUnits: 30, stacks: [{ unitType: 'archer', count: 30 }] },
        cargo_json: { unitsDeductedFromSource: true, fromOutpostId: 'op_home_a', roundTripLegMs: 5 * 60_000, foodCapTons: 30, foodTonsStart: 30, waterCapTons: 3, waterTonsStart: 3, suppliesStartedAt: new Date(nowMs - 30 * 60_000).toISOString() },
        carts_count: 0,
        pace_min_per_hex: 2,
        started_at: new Date(nowMs - 30 * 60_000).toISOString(),
        eta_at: new Date(nowMs - 20 * 60_000).toISOString(),
      },
      // Test 3d: Recalled found_outpost returning march -> MUST restore pureSpent + pvpSpent TL + materials + workers!
      {
        march_id: 'm_recalled_found',
        season_id: 'season_1',
        player_id: `season_1:${UID_ME}`,
        citadel_id: 'cit_me',
        mission_type: 'found_outpost',
        status: 'returning',
        from_q: 290,
        from_r: 558,
        to_q: 296,
        to_r: 558,
        cur_q: 296,
        cur_r: 558,
        from_outpost_id: null,
        to_outpost_id: null,
        relay_meta: {},
        units_json: { totalUnits: 10, stacks: [{ unitType: 'worker', count: 10 }] },
        cargo_json: {
          unitsDeductedFromSource: true,
          foundOutpostCancelled: true,
          foundOutpost: {
            foundingCostTl: 1200,
            pvpSpent: 400,
            pureSpent: 800,
            materialsSpent: { ref_19_vat_lieu_tuong: 10, ref_21_go_dong_xe: 10 },
          },
          foodCapTons: 10,
          foodTonsStart: 0,
          waterCapTons: 1,
          waterTonsStart: 0,
          suppliesStartedAt: new Date(nowMs - HOUR_MS).toISOString(),
        },
        carts_count: 0,
        pace_min_per_hex: 5,
        started_at: new Date(nowMs - 2 * HOUR_MS).toISOString(),
        eta_at: new Date(nowMs - 5 * 60_000).toISOString(),
      },
      // Test 3e: Recalled supply_convoy returning to op_home_a -> MUST restore cargo.convoyPayload food/water/items + workers!
      {
        march_id: 'm_recalled_convoy',
        season_id: 'season_1',
        player_id: `season_1:${UID_ME}`,
        citadel_id: 'cit_me',
        mission_type: 'supply_convoy',
        status: 'returning',
        from_q: 285,
        from_r: 550,
        to_q: 280,
        to_r: 550,
        cur_q: 280,
        cur_r: 550,
        from_outpost_id: 'op_home_a',
        to_outpost_id: 'op_home_a',
        relay_meta: { originOutpostId: 'op_home_a' },
        units_json: { totalUnits: 5, stacks: [{ unitType: 'worker', count: 5 }] },
        cargo_json: {
          unitsDeductedFromSource: true,
          fromOutpostId: 'op_home_a',
          convoyCancelledReturn: true,
          convoyPayload: { food: 40, water: 20, items: { raw_11_quang_sat_dong: 25 }, fromOutpostId: 'op_home_a', toOutpostId: null },
          foodCapTons: 5,
          foodTonsStart: 0,
          waterCapTons: 0.5,
          waterTonsStart: 0,
          suppliesStartedAt: new Date(nowMs - HOUR_MS).toISOString(),
        },
        carts_count: 0,
        pace_min_per_hex: 5,
        started_at: new Date(nowMs - 2 * HOUR_MS).toISOString(),
        eta_at: new Date(nowMs - 5 * 60_000).toISOString(),
      },
      // Test 5: Incoming hostile marches at dist=30 from op_radar_no_wt (no Watchtower -> MUST BE HIDDEN!) and dist=30 from op_radar_wt (with Watchtower -> MUST BE VISIBLE!)
      {
        march_id: 'm_hostile_30_nowt',
        season_id: 'season_1',
        player_id: `season_1:${UID_ENEMY}`,
        citadel_id: 'cit_enemy',
        mission_type: 'siege',
        status: 'marching',
        from_q: 730,
        from_r: 700,
        to_q: 710,
        to_r: 700,
        cur_q: 730,
        cur_r: 700,
        from_outpost_id: 'op_enemy_r2',
        to_outpost_id: null,
        relay_meta: { originOutpostId: 'op_enemy_r2' },
        units_json: { totalUnits: 30, stacks: [{ unitType: 'cavalry', count: 30 }] },
        cargo_json: {},
        carts_count: 0,
        pace_min_per_hex: 2,
        started_at: new Date(nowMs).toISOString(),
        eta_at: new Date(nowMs + 2 * HOUR_MS).toISOString(),
      },
      {
        march_id: 'm_hostile_30_wt',
        season_id: 'season_1',
        player_id: `season_1:${UID_ENEMY}`,
        citadel_id: 'cit_enemy',
        mission_type: 'siege',
        status: 'marching',
        from_q: 730,
        from_r: 200,
        to_q: 710,
        to_r: 200,
        cur_q: 730,
        cur_r: 200,
        from_outpost_id: 'op_enemy_r2',
        to_outpost_id: 'op_radar_wt',
        relay_meta: { originOutpostId: 'op_enemy_r2' },
        units_json: { totalUnits: 30, stacks: [{ unitType: 'cavalry', count: 30 }] },
        cargo_json: {},
        carts_count: 0,
        pace_min_per_hex: 2,
        started_at: new Date(nowMs).toISOString(),
        eta_at: new Date(nowMs + 2 * HOUR_MS).toISOString(),
      },
    ],
  };

  const makeClient = () => ({
    release() {},
    async query(rawSql, params = []) {
      const sql = rawSql.replace(/\s+/g, ' ').trim();
      if (/^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE SAVEPOINT)/i.test(sql)) return { rows: [] };
      if (/FROM realm\.seasons/i.test(sql)) {
        return { rows: [{ season_id: 'season_1', name: 'Mùa 1', seed: 202628, grid_size: 900, current_stage: 3, status: 'active', starts_at: new Date(startMs).toISOString() }] };
      }
      if (/FROM realm\.players WHERE season_id = \$1 AND user_id = \$2/i.test(sql)) {
        const p = db.players.find((x) => x.user_id === params[1]);
        return { rows: p ? [{ ...p }] : [] };
      }
      if (/FROM realm\.players WHERE player_id = \$1/i.test(sql)) {
        const p = db.players.find((x) => x.player_id === params[0]);
        return { rows: p ? [{ ...p }] : [] };
      }
      if (/FROM realm\.citadels WHERE citadel_id = \$1/i.test(sql)) {
        const c = db.citadels.find((x) => x.citadel_id === params[0]);
        return { rows: c ? [{ ...c }] : [] };
      }
      if (/FROM realm\.citadels WHERE season_id = \$1 AND user_id = \$2/i.test(sql)) {
        const c = db.citadels.find((x) => x.user_id === params[1]);
        return { rows: c ? [{ ...c }] : [] };
      }
      if (/FROM realm\.citadels WHERE season_id = \$1 AND player_id = \$2/i.test(sql)) {
        const c = db.citadels.find((x) => x.player_id === params[1]);
        return { rows: c ? [{ ...c }] : [] };
      }
      if (/FROM realm\.citadels WHERE season_id = \$1 AND ABS\(center_q - \$2\)/i.test(sql)) {
        return { rows: db.citadels.filter((c) => Math.abs(c.center_q - params[1]) <= 3 && Math.abs(c.center_r - params[2]) <= 3).map((c) => ({ ...c })) };
      }
      if (/FROM realm\.outposts WHERE outpost_id = \$1/i.test(sql)) {
        const o = db.outposts.find((x) => x.outpost_id === params[0]);
        return { rows: o ? [{ ...o }] : [] };
      }
      if (/FROM realm\.outposts\b.*ABS\((?:o\.)?center_q - \$2\)/i.test(sql)) {
        return {
          rows: db.outposts
            .filter((o) => o.status !== 'ruined' && Math.abs(o.center_q - params[1]) <= 2 && Math.abs(o.center_r - params[2]) <= 2)
            .map((o) => {
              const owner = db.players.find((p) => p.player_id === o.player_id);
              return { ...o, owner_alliance_id: owner?.alliance_id || null, owner_meta: owner?.meta || {}, owner_newbie_shield_until: owner?.newbie_shield_until || null };
            }),
        };
      }
      if (/FROM realm\.outposts\b.*user_id = \$2/i.test(sql)) {
        return { rows: db.outposts.filter((o) => o.user_id === params[1]).map((o) => ({ ...o })) };
      }
      if (/FROM realm\.outposts\b.*user_id <> \$2/i.test(sql)) {
        return { rows: db.outposts.filter((o) => o.user_id !== params[1]).map((o) => ({ ...o })) };
      }
      if (/FROM realm\.outpost_tiles WHERE season_id = \$1/i.test(sql)) {
        return { rows: db.outpostTiles.map((t) => ({ ...t })) };
      }
      if (/FROM realm\.outpost_tiles WHERE outpost_id = \$1/i.test(sql)) {
        return { rows: db.outpostTiles.filter((t) => t.outpost_id === params[0]).map((t) => ({ ...t })) };
      }
      if (/FROM realm\.marches\b.*player_id <> \$2/i.test(sql)) {
        return { rows: db.marches.filter((m) => m.player_id !== params[1] && ['marching', 'retreating'].includes(m.status)).map((m) => ({ ...m })) };
      }
      if (/FROM realm\.marches\b.*eta_at <= \$3/i.test(sql)) {
        const cutoff = Date.parse(params[2]);
        return { rows: db.marches.filter((m) => m.player_id === params[1] && ['marching', 'returning', 'retreating', 'camping'].includes(m.status) && Date.parse(m.eta_at) <= cutoff).map((m) => ({ ...m })) };
      }
      if (/FROM realm\.marches/i.test(sql) && /SELECT/i.test(sql) && /player_id = \$2/i.test(sql)) {
        return { rows: db.marches.filter((m) => m.player_id === params[1] && ['marching', 'returning', 'retreating', 'camping'].includes(m.status)).map((m) => ({ ...m })) };
      }
      if (/FROM realm\.army_units WHERE citadel_id = \$1/i.test(sql)) {
        return { rows: db.armyUnits.filter((a) => a.citadel_id === params[0]).map((a) => ({ ...a })) };
      }
      if (/INSERT INTO realm\.army_units/i.test(sql)) {
        const cid = params[3];
        const ut = params[4];
        const add = Number(params[5]);
        const row = db.armyUnits.find((a) => a.citadel_id === cid && a.unit_type === ut);
        if (row) row.count += add;
        else db.armyUnits.push({ citadel_id: cid, unit_type: ut, count: add, wounded: 0 });
        return { rows: [] };
      }
      if (/UPDATE realm\.army_units SET count = GREATEST/i.test(sql)) {
        const row = db.armyUnits.find((a) => a.citadel_id === params[3] && a.unit_type === params[4]);
        if (row) {
          row.count = Math.max(0, row.count - Number(params[0]));
          row.wounded = (row.wounded || 0) + Number(params[1]);
        }
        return { rows: [] };
      }
      if (/UPDATE realm\.outposts SET food_stock = \$1, water_stock = \$2, inventory_json = \$3::jsonb, garrison_json = \$4::jsonb/i.test(sql)) {
        const o = db.outposts.find((x) => x.outpost_id === params[5]);
        if (o) {
          o.food_stock = Number(params[0]);
          o.water_stock = Number(params[1]);
          o.inventory_json = JSON.parse(params[2]);
          o.garrison_json = JSON.parse(params[3]);
        }
        return { rows: [] };
      }
      if (/UPDATE realm\.outposts SET garrison_json = \$1/i.test(sql)) {
        const o = db.outposts.find((x) => x.outpost_id === params[2]);
        if (o) o.garrison_json = JSON.parse(params[0]);
        return { rows: [] };
      }
      if (/UPDATE realm\.outposts SET level = \$1/i.test(sql)) {
        const o = db.outposts.find((x) => x.outpost_id === params[12]);
        if (o) {
          o.level = Number(params[0]);
          o.food_stock = Number(params[4]);
          o.water_stock = Number(params[5]);
          o.status = params[8];
        }
        return { rows: [] };
      }
      if (/UPDATE realm\.citadels SET buildings_json = \$1(?:::jsonb)?, inventory_json = \$2(?:::jsonb)?, food_stock = \$3, water_stock = \$4/i.test(sql)) {
        const c = db.citadels.find((x) => x.citadel_id === params[5]);
        if (c) {
          c.buildings_json = JSON.parse(params[0]);
          c.inventory_json = JSON.parse(params[1]);
          c.food_stock = Number(params[2]);
          c.water_stock = Number(params[3]);
        }
        return { rows: [] };
      }
      if (/UPDATE realm\.players SET tri_linh = \$1, pvp_spoils_tl = \$2, meta = \$3/i.test(sql)) {
        const p = db.players.find((x) => x.player_id === params[4]);
        if (p) {
          p.tri_linh = Number(params[0]);
          p.pvp_spoils_tl = Number(params[1]);
          p.meta = JSON.parse(params[2]);
        }
        return { rows: [] };
      }
      if (/UPDATE realm\.marches/i.test(sql)) {
        const mid = params[params.length - 1];
        const m = db.marches.find((x) => x.march_id === mid);
        if (m && /SET status = 'arrived'/i.test(sql)) m.status = 'arrived';
        return { rows: [] };
      }
      return { rows: [] };
    },
  });
  const pool = { query: (s, p) => makeClient().query(s, p), connect: async () => makeClient() };

  const app = express();
  app.use(express.json());
  mountRealmRoutes(app, {
    env: { NODE_ROLE: 'tuf', EDGE_AUTH_SECRET: EDGE_SECRET },
    pool,
    getNowMs: () => nowMs,
  });
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const headers = { 'Content-Type': 'application/json', ...signEdgeHeaders(EDGE_SECRET, UID_ME) };

  try {
    // 2. Duplicate unitType array entries ([{ infantry: 50 }, { infantry: 50 }]) on 50-troop outpost MUST be rejected!
    const dupRes = await fetch(`${baseUrl}/api/realm/marches/dispatch`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        fromOutpostId: 'op_home_a',
        path: [{ q: 280, r: 550 }, { q: 284, r: 550 }],
        units: [{ unitType: 'infantry', count: 50 }, { unitType: 'infantry', count: 50 }],
        hasBridge: true,
      }),
    });
    assert.equal(dupRes.status, 400);
    assert.equal((await dupRes.json()).error, 'INSUFFICIENT_OUTPOST_GARRISON');
    assert.equal(db.outposts[0].garrison_json.infantry, 50, 'Rejected duplicate dispatch must not deduct garrison');

    // 4a. Zero-distance march after anchoring path[0] to originOutpost ([citadel, originOutpost]) MUST be rejected!
    const zeroDistRes = await fetch(`${baseUrl}/api/realm/marches/dispatch`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        fromOutpostId: 'op_home_a',
        path: [{ q: 296, r: 558 }, { q: 280, r: 550 }],
        units: [{ unitType: 'infantry', count: 10 }],
        hasBridge: true,
      }),
    });
    assert.equal(zeroDistRes.status, 400);
    assert.equal((await zeroDistRes.json()).error, 'CANNOT_MARCH_ZERO_DISTANCE');

    // 4b. Wagon/boat ownership check enforced on fromOutpostId dispatches too!
    const wagonRes = await fetch(`${baseUrl}/api/realm/marches/dispatch`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        fromOutpostId: 'op_home_a',
        path: [{ q: 280, r: 550 }, { q: 284, r: 550 }],
        units: [{ unitType: 'infantry', count: 10 }],
        wagonsCount: 2,
        hasBridge: true,
      }),
    });
    assert.equal(wagonRes.status, 400);
    assert.equal((await wagonRes.json()).error, 'INSUFFICIENT_FREE_UNITS');

    // Now run GET /api/realm/state to settle ALL 5 overdue marches & check incomingHostileMarches radar!
    const stRes = await fetch(`${baseUrl}/api/realm/state`, { headers });
    assert.equal(stRes.status, 200);
    const stJson = await stRes.json();
    assert.equal(stJson.ok, true);

    // 1. Citadel infantry MUST stay 100 (NO +80 duplication from bogus to_outpost_id, NO wrongful loss from outpost siege!)
    assert.equal(db.armyUnits.find((a) => a.citadel_id === 'cit_me' && a.unit_type === 'infantry').count, 100);
    // 3d. Recalled found_outpost restored +10 workers (20 -> 30), +400 pvp_spoils_tl (100 -> 500), +800 pure tri_linh (5000 -> 5800), +10 ref_19 (10 -> 20)!
    assert.equal(db.armyUnits.find((a) => a.citadel_id === 'cit_me' && a.unit_type === 'worker').count, 30);
    assert.equal(db.players[0].pvp_spoils_tl, 500);
    assert.equal(db.players[0].tri_linh, 5800);
    assert.equal(db.citadels[0].inventory_json.ref_19_vat_lieu_tuong, 20);
    assert.equal(db.citadels[0].inventory_json.ref_21_go_dong_xe, 20);

    // 3a + 3b + 3c + 3e: Check op_home_a received scout (10), siege survivors (cavalry > 0), raid survivors (archer > 0) + raid loot, AND recalled convoy (5 workers + 25 raw_11)!
    const opHome = db.outposts.find((o) => o.outpost_id === 'op_home_a');
    assert.equal(opHome.garrison_json.scout, 10, 'Outpost-origin scout must return 10 scouts to op_home_a');
    assert.equal(opHome.garrison_json.worker, 5, 'Recalled convoy must restore 5 workers to op_home_a');
    assert.ok((opHome.garrison_json.cavalry || 0) > 0 && (opHome.garrison_json.cavalry || 0) <= 40, 'Outpost-origin siege must return survivors to op_home_a');
    assert.ok((opHome.garrison_json.archer || 0) > 0, 'Outpost-origin instant raid must return archers to op_home_a');
    assert.equal(opHome.inventory_json.raw_11_quang_sat_dong, 25, 'Recalled convoy must restore raw_11 cargo to op_home_a');
    assert.ok((opHome.inventory_json.raw_01_lua_gao || 0) > 0, 'Instant outpost raid loot raw_01 must deposit into op_home_a');

    // 5. incomingHostileMarches: dist=30 from no-Watchtower outpost MUST be hidden; dist=30 from Watchtower outpost MUST be visible with fromOutpostId/toOutpostId/relayMeta!
    const hostileIds = (stJson.incomingHostileMarches || []).map((m) => m.march_id);
    assert.equal(hostileIds.includes('m_hostile_30_nowt'), false, 'Outpost without Watchtower has 24-hex radar (dist=30 must NOT appear)');
    assert.equal(hostileIds.includes('m_hostile_30_wt'), true, 'Outpost with Watchtower has 36-hex radar (dist=30 MUST appear)');
    const wtHostile = stJson.incomingHostileMarches.find((m) => m.march_id === 'm_hostile_30_wt');
    assert.equal(wtHostile.fromOutpostId, 'op_enemy_r2');
    assert.equal(wtHostile.toOutpostId, 'op_radar_wt');
  } finally {
    server.close();
  }
});

// ---------------------------------------------------------------------------
// 11B. Fix Round 3 Regressions (Object-Map Duplicate Whitespace Unit Keys & Friendly Siege-Abort Resupply Persistence)
// ---------------------------------------------------------------------------
test('Fix Round 3: Object-map units { "infantry": 50, " infantry ": 50 } rejected on 50-infantry Citadel, and friendly-outpost siege-abort preserves refilled rations on return', async () => {
  const EDGE_SECRET = 'fix-r3-secret';
  const nowMs = Date.UTC(2026, 11, 13, 12, 0, 0);
  const startMs = nowMs - 8 * DAY_MS; // Stage 3
  const UID_ME = '757091869183311872';
  const UID_ALLY = '333333333333333333';

  const db = {
    players: [
      { player_id: `season_1:${UID_ME}`, season_id: 'season_1', user_id: UID_ME, display_name: 'Fuyumi', tri_linh: 5000, pvp_spoils_tl: 0, alliance_id: 'ally_sumi', army_train_lv: 0, meta: {} },
      { player_id: `season_1:${UID_ALLY}`, season_id: 'season_1', user_id: UID_ALLY, display_name: 'Đồng Minh', tri_linh: 5000, pvp_spoils_tl: 0, alliance_id: 'ally_sumi', army_train_lv: 0, meta: {} },
    ],
    citadels: [
      { citadel_id: 'cit_me', season_id: 'season_1', player_id: `season_1:${UID_ME}`, user_id: UID_ME, name: 'Thành Fuyumi', center_q: 296, center_r: 558, level: 3, food_stock: 500, water_stock: 500, inventory_json: {}, buildings_json: { last_farm_accrual_at: new Date(nowMs).toISOString() }, placed_at: new Date(startMs).toISOString() },
    ],
    outposts: [
      {
        outpost_id: 'op_ally_abort',
        season_id: 'season_1',
        player_id: `season_1:${UID_ALLY}`,
        user_id: UID_ALLY,
        name: 'Đồn Đồng Minh R3',
        specialty: 'supply_fort',
        center_q: 286,
        center_r: 558,
        level: 1,
        hp: 600,
        max_hp: 600,
        def_power: 144,
        food_stock: 500,
        water_stock: 300,
        inventory_json: {},
        garrison_json: { infantry: 20 },
        auto_convoy_json: { enabled: false },
        status: 'active',
        last_upkeep_at: new Date(nowMs).toISOString(),
        updated_at: new Date(nowMs).toISOString(),
        meta: { last_accrual_at: new Date(nowMs).toISOString() },
      },
    ],
    armyUnits: [
      { citadel_id: 'cit_me', unit_type: 'infantry', count: 50, wounded: 0 },
    ],
    marches: [
      // Siege march whose target became an active Ally outpost mid-transit, arriving with depleted rations
      {
        march_id: 'm_siege_ally_abort',
        season_id: 'season_1',
        player_id: `season_1:${UID_ME}`,
        citadel_id: 'cit_me',
        mission_type: 'siege',
        status: 'marching',
        from_q: 296,
        from_r: 558,
        to_q: 286,
        to_r: 558,
        cur_q: 296,
        cur_r: 558,
        from_outpost_id: null,
        to_outpost_id: 'op_ally_abort',
        relay_meta: {},
        units_json: { totalUnits: 50, stacks: [{ unitType: 'infantry', count: 50 }] },
        cargo_json: {
          foodCapTons: 150,
          waterCapTons: 100,
          foodTonsStart: 12,
          waterTonsStart: 8,
          suppliesStartedAt: new Date(nowMs - 4 * HOUR_MS).toISOString(),
          roundTripLegMs: 2 * HOUR_MS,
        },
        carts_count: 0,
        pace_min_per_hex: 3,
        started_at: new Date(nowMs - 4 * HOUR_MS).toISOString(),
        eta_at: new Date(nowMs - 10 * 60_000).toISOString(),
      },
    ],
  };

  const makeClient = () => ({
    release() {},
    async query(sql, params = []) {
      if (/^(BEGIN|COMMIT|ROLLBACK|SET LOCAL)/i.test(sql.trim())) return { rows: [] };
      if (/FROM realm\.seasons/i.test(sql)) {
        return { rows: [{ season_id: 'season_1', name: 'Mùa 1', status: 'active', grid_size: 900, map_seed: 2801, capital_q: 450, capital_r: 450, no_base_half: 125, starts_at: new Date(startMs).toISOString(), current_stage: 3 }] };
      }
      if (/FROM realm\.players WHERE season_id = \$1 AND user_id = \$2/i.test(sql)) {
        return { rows: db.players.filter((p) => p.user_id === String(params[1])) };
      }
      if (/FROM realm\.players WHERE player_id = \$1/i.test(sql)) {
        return { rows: db.players.filter((p) => p.player_id === params[0]) };
      }
      if (/FROM realm\.citadels WHERE season_id = \$1 AND user_id = \$2/i.test(sql)) {
        return { rows: db.citadels.filter((c) => c.user_id === String(params[1])) };
      }
      if (/FROM realm\.citadels WHERE season_id = \$1 AND user_id <> \$2/i.test(sql)) {
        return { rows: db.citadels.filter((c) => c.user_id !== String(params[1])) };
      }
      if (/FROM realm\.citadels/i.test(sql)) return { rows: db.citadels };
      if (/FROM realm\.outposts o[\s\S]*LEFT JOIN realm\.players/i.test(sql)) {
        return {
          rows: db.outposts
            .filter((o) => o.status !== 'ruined')
            .map((o) => {
              const owner = db.players.find((p) => p.player_id === o.player_id);
              return {
                ...o,
                owner_alliance_id: owner?.alliance_id || null,
                owner_meta: owner?.meta || {},
                owner_newbie_shield_until: owner?.newbie_shield_until || null,
                owner_display_name: owner?.display_name || null,
              };
            }),
        };
      }
      if (/FROM realm\.outposts WHERE season_id = \$1 AND user_id = \$2/i.test(sql)) {
        return { rows: db.outposts.filter((o) => o.user_id === String(params[1])) };
      }
      if (/FROM realm\.outposts WHERE season_id = \$1 AND status <> 'ruined'/i.test(sql)) {
        return { rows: db.outposts.filter((o) => o.status !== 'ruined') };
      }
      if (/FROM realm\.outposts WHERE outpost_id = \$1/i.test(sql)) {
        return { rows: db.outposts.filter((o) => o.outpost_id === params[0]) };
      }
      if (/FROM realm\.outposts/i.test(sql)) return { rows: db.outposts };
      if (/FROM realm\.army_units/i.test(sql)) {
        return { rows: db.armyUnits.filter((a) => a.citadel_id === params[0]) };
      }
      if (/FROM realm\.marches/i.test(sql)) {
        if (/player_id <>/i.test(sql)) return { rows: [] };
        if (/FOR UPDATE/i.test(sql)) {
          return { rows: db.marches.filter((m) => m.player_id === params[1] && ['marching', 'returning', 'retreating'].includes(m.status) && Date.parse(m.eta_at) <= nowMs) };
        }
        if (/status IN \('marching', 'returning', 'retreating', 'camping'\)/i.test(sql)) {
          return { rows: db.marches.filter((m) => m.player_id === params[1] && ['marching', 'returning', 'retreating', 'camping'].includes(m.status)) };
        }
        return { rows: db.marches.filter((m) => m.player_id === params[1]) };
      }
      if (/UPDATE realm\.outposts[\s\S]*SET food_stock = GREATEST/i.test(sql)) {
        const op = db.outposts.find((o) => o.outpost_id === params[params.length - 1]);
        if (op) {
          op.food_stock = Math.max(0, Number(op.food_stock || 0) - Number(params[0] || 0));
          op.water_stock = Math.max(0, Number(op.water_stock || 0) - Number(params[1] || 0));
        }
        return { rows: [] };
      }
      if (/UPDATE realm\.marches\s+SET cargo_json = \$1::jsonb/i.test(sql)) {
        const m = db.marches.find((x) => x.march_id === params[params.length - 1]);
        if (m) m.cargo_json = JSON.parse(params[0]);
        return { rows: [] };
      }
      if (/UPDATE realm\.marches[\s\S]*SET status = 'returning'/i.test(sql)) {
        const mid = params[params.length - 1];
        const m = db.marches.find((x) => x.march_id === mid);
        if (m) {
          m.status = 'returning';
          m.from_q = params[0];
          m.from_r = params[1];
          m.to_q = params[2];
          m.to_r = params[3];
          m.cur_q = params[0];
          m.cur_r = params[1];
          const hasOpCols = /to_outpost_id/i.test(sql);
          const hasUnitsCol = /units_json/i.test(sql);
          if (hasOpCols && hasUnitsCol) {
            m.to_outpost_id = params[4];
            m.relay_meta = JSON.parse(params[5]);
            m.started_at = params[6];
            m.eta_at = params[7];
            m.units_json = JSON.parse(params[8]);
            m.cargo_json = JSON.parse(params[9]);
          } else if (hasOpCols) {
            m.to_outpost_id = params[4];
            m.relay_meta = JSON.parse(params[5]);
            m.started_at = params[6];
            m.eta_at = params[7];
            m.cargo_json = JSON.parse(params[8]);
          }
        }
        return { rows: [] };
      }
      return { rows: [] };
    },
  });
  const pool = { query: (s, p) => makeClient().query(s, p), connect: async () => makeClient() };

  const app = express();
  app.use(express.json());
  mountRealmRoutes(app, {
    env: { NODE_ROLE: 'tuf', EDGE_AUTH_SECRET: EDGE_SECRET },
    pool,
    getNowMs: () => nowMs,
  });
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const headers = { 'Content-Type': 'application/json', ...signEdgeHeaders(EDGE_SECRET, UID_ME) };

  try {
    // 1. Object-map units { "infantry": 50, " infantry ": 50 } MUST sum to 100 and fail against 50-infantry Main Citadel!
    // Clear active march temporarily so full 50 infantry are free at Main Citadel (testing pure object-key bypass, not busyUnits)
    const savedMarches = db.marches;
    db.marches = [];
    const objDupRes = await fetch(`${baseUrl}/api/realm/marches/dispatch`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        path: [{ q: 296, r: 558 }, { q: 298, r: 558 }],
        units: { infantry: 50, ' infantry ': 50 },
        hasBridge: true,
      }),
    });
    assert.equal(objDupRes.status, 400, 'Duplicate whitespace-trimmed object-map units must be summed and rejected');
    assert.match((await objDupRes.json()).error, /INSUFFICIENT_(FREE_)?UNITS/);

    // 2. Friendly-outpost siege-abort MUST preserve refilled foodTonsStart/waterTonsStart on the returning march!
    db.marches = savedMarches;
    const stRes = await fetch(`${baseUrl}/api/realm/state`, { headers });
    assert.equal(stRes.status, 200);
    const stJson = await stRes.json();
    assert.equal(stJson.ok, true);

    const abortedMarch = db.marches.find((m) => m.march_id === 'm_siege_ally_abort');
    assert.equal(abortedMarch.status, 'returning');
    assert.equal(abortedMarch.to_outpost_id, null, 'Citadel-bound abort return clears to_outpost_id');
    assert.ok(
      Number(abortedMarch.cargo_json.foodTonsStart || 0) >= 140,
      `Refilled foodTonsStart must survive friendly siege-abort transition (got ${abortedMarch.cargo_json.foodTonsStart})`,
    );
    assert.ok(
      Number(abortedMarch.cargo_json.waterTonsStart || 0) >= 90,
      `Refilled waterTonsStart must survive friendly siege-abort transition (got ${abortedMarch.cargo_json.waterTonsStart})`,
    );
    assert.equal(abortedMarch.cargo_json.lastResuppliedOutpostId, 'op_ally_abort');
    assert.ok(db.outposts[0].food_stock < 500, 'Ally outpost food stock must have been debited to refill the aborted march');
    assert.ok(db.outposts[0].water_stock < 300, 'Ally outpost water stock must have been debited to refill the aborted march');
  } finally {
    server.close();
  }
});

// ---------------------------------------------------------------------------
// 12. Static guardrail: Zero raw Unicode pictographs in all new/modified Phase 3.0B backend files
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

// ---------------------------------------------------------------------------
// 13. IMPORTANT-2 Regression: Zero per-poll FOR UPDATE write-transaction loops on GET /api/realm/state
// ---------------------------------------------------------------------------
test('IMPORTANT-2 Regression: consecutive GET /api/realm/state polls do NOT spin FOR UPDATE writes below 25% auto-convoy floor or with foreign overdue hostile march', async () => {
  const EDGE_SECRET = 'important2-poll-guard';
  const UID_ME = '757091869183311872';
  const UID_FOE = '333333333333333333';
  const nowBase = Date.UTC(2026, 11, 6, 12, 0, 0);
  const startMs = nowBase - 5 * DAY_MS; // Stage 2
  let currentNowMs = nowBase;
  let txOpenCount = 0;

  const pgState = {
    player: { player_id: `season_1:${UID_ME}`, season_id: 'season_1', user_id: UID_ME, tri_linh: 10000, pvp_spoils_tl: 0, meta: {} },
    citadel: {
      citadel_id: 'cit_poll',
      season_id: 'season_1',
      player_id: `season_1:${UID_ME}`,
      user_id: UID_ME,
      name: 'Thành Poll',
      center_q: 296,
      center_r: 558,
      biome_id: 1,
      level: 3,
      hp: 1400,
      max_hp: 1400,
      def_power: 465,
      stability: 100,
      food_stock: 1000,
      water_stock: 1000,
      buildings_json: { last_farm_accrual_at: new Date(nowBase).toISOString() },
      inventory_json: {},
      placed_at: new Date(startMs).toISOString(),
    },
    outpost: {
      outpost_id: 'op_low_stock',
      season_id: 'season_1',
      player_id: `season_1:${UID_ME}`,
      user_id: UID_ME,
      name: 'Tiền Đồn Sàn 25%',
      specialty: 'farm_estate',
      center_q: 527,
      center_r: 545,
      biome_id: 9,
      level: 1,
      hp: 600,
      max_hp: 600,
      def_power: 120,
      // Below 25% safety floor (Lv.1 farm_estate foodCap=400 -> 25% = 100; 50 < 100!)
      food_stock: 50,
      water_stock: 20,
      inventory_json: {},
      garrison_json: { worker: 5 },
      auto_convoy_json: { enabled: true, intervalHours: 6, safetyFloorPct: 25, direction: 'to_citadel' },
      status: 'active',
      last_upkeep_at: new Date(nowBase).toISOString(),
      updated_at: new Date(nowBase).toISOString(),
      meta: { last_accrual_at: new Date(nowBase).toISOString() },
    },
    foreignHostileMarch: {
      march_id: 'm_foe_overdue',
      season_id: 'season_1',
      player_id: `season_1:${UID_FOE}`,
      mission_type: 'siege',
      status: 'marching',
      from_q: 310,
      from_r: 558,
      to_q: 296,
      to_r: 558,
      cur_q: 298,
      cur_r: 558,
      units_json: { totalUnits: 30, stacks: [{ unitType: 'infantry', count: 30 }] },
      cargo_json: {},
      started_at: new Date(nowBase - 2 * HOUR_MS).toISOString(),
      eta_at: new Date(nowBase - 60_000).toISOString(), // overdue hostile march owned by foreign player!
    },
  };

  const runSql = async (rawSql, params = []) => {
    const sql = rawSql.replace(/\s+/g, ' ').trim();
    if (/^BEGIN\b/i.test(sql)) {
      txOpenCount += 1;
      return { rows: [] };
    }
    if (/^(COMMIT|ROLLBACK|SAVEPOINT|RELEASE SAVEPOINT)/i.test(sql)) return { rows: [] };
    if (/FROM realm\.seasons/i.test(sql)) {
      return { rows: [{ season_id: 'season_1', name: 'Mùa 1', seed: 202628, current_stage: 2, status: 'active', starts_at: new Date(startMs).toISOString() }] };
    }
    if (/FROM realm\.players WHERE (?:player_id = \$1|season_id = \$1 AND user_id = \$2)/i.test(sql)) {
      return { rows: [{ ...pgState.player }] };
    }
    if (/FROM realm\.citadels WHERE (?:citadel_id = \$1|season_id = \$1 AND user_id = \$2)/i.test(sql)) {
      return { rows: [{ ...pgState.citadel }] };
    }
    if (/FROM realm\.outposts\b.*user_id = \$2/i.test(sql)) {
      return { rows: [{ ...pgState.outpost, auto_convoy_json: { ...pgState.outpost.auto_convoy_json } }] };
    }
    if (/UPDATE realm\.outposts SET auto_convoy_json = \$1/i.test(sql)) {
      pgState.outpost.auto_convoy_json = JSON.parse(params[0]);
      return { rows: [] };
    }
    if (/FROM realm\.marches\b.*player_id <> \$2/i.test(sql)) {
      return { rows: [{ ...pgState.foreignHostileMarch }] };
    }
    return { rows: [] };
  };

  const mockPool = {
    query: (s, p) => runSql(s, p),
    connect: async () => ({ query: (s, p) => runSql(s, p), release() {} }),
  };

  const app = express();
  app.use(express.json());
  mountRealmRoutes(app, {
    env: { NODE_ROLE: 'tuf', EDGE_AUTH_SECRET: EDGE_SECRET },
    pool: mockPool,
    getNowMs: () => currentNowMs,
  });

  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    // Poll 1: auto-convoy evaluates -> shouldDispatch: false (below 25% floor) -> stamps lastCheckAt inside 1 tx
    const p1 = await fetch(`${baseUrl}/api/realm/state`, { headers: signEdgeHeaders(EDGE_SECRET, UID_ME) });
    assert.equal(p1.status, 200);
    assert.equal(txOpenCount, 1, 'First poll evaluates due auto-convoy once');
    assert.ok(pgState.outpost.auto_convoy_json.lastCheckAt, 'Skipped auto-convoy must stamp lastCheckAt cooldown');

    // Poll 2 (5 seconds later, STILL below 25% floor AND foreign hostile march STILL overdue) -> ZERO FOR UPDATE transactions!
    currentNowMs = nowBase + 5_000;
    const p2 = await fetch(`${baseUrl}/api/realm/state`, { headers: signEdgeHeaders(EDGE_SECRET, UID_ME) });
    assert.equal(p2.status, 200);
    assert.equal(txOpenCount, 1, 'Second poll 5s later must NOT spin FOR UPDATE write tx for skipped auto-convoy or foreign overdue hostile march');

    // Poll 3 (another 5s later with auto-convoy disabled & foreign overdue hostile march still present) -> STILL ZERO extra tx!
    pgState.outpost.auto_convoy_json.enabled = false;
    currentNowMs = nowBase + 10_000;
    const p3 = await fetch(`${baseUrl}/api/realm/state`, { headers: signEdgeHeaders(EDGE_SECRET, UID_ME) });
    assert.equal(p3.status, 200);
    assert.equal(txOpenCount, 1, 'Foreign overdue hostile march alone must NEVER trigger defender FOR UPDATE write tx');
  } finally {
    server.close();
  }
});

// ---------------------------------------------------------------------------
// 14. Realm 3.0B Audit Fixes Regressions (CRITICAL-1, CRITICAL-2, HIGH-2, HIGH-3, HIGH-4, MEDIUM-3, LOW-1)
// ---------------------------------------------------------------------------
test('CRITICAL-1, CRITICAL-2, HIGH-3 & MEDIUM-3 Regressions: Zero food/water duplication on 0-stock found/convoy, Lv.1 lock & scaled cost on outpost/build, vehicle/Stage2/self-convoy/overload enforcement, and arrival spacing race (<4 hexes)', async () => {
  const { dispatchOutpostConvoy } = await import('../../src/services/realm/realmOutpostService.js');
  const start = Date.UTC(2026, 11, 14, 12, 0, 0);
  const safeHex = findSafeLandHex(260, 520, { insideCore: false });

  // CRITICAL-1: 0-food / 0-water Citadel MUST mint ZERO supplies on found_outpost (arrival & collision) and supply_convoy
  const dryCit = {
    citadel_id: 'cit_dry',
    season_id: 'season_1',
    player_id: 'season_1:u_dry',
    user_id: 'u_dry',
    center_q: 296,
    center_r: 558,
    level: 4,
    food_stock: 0,
    water_stock: 0,
    inventory_json: {
      ref_19_vat_lieu_tuong: 40,
      ref_21_go_dong_xe: 40,
      raw_11_quang_sat_dong: 200,
      wagon: 1,
      boat: 1,
    },
  };
  const dryPlayer = {
    player_id: 'season_1:u_dry',
    season_id: 'season_1',
    user_id: 'u_dry',
    tri_linh: 25_000,
    pvp_spoils_tl: 0,
    meta: {},
  };
  const tx = {
    season: { season_id: 'season_1', current_stage: 1, starts_at: new Date(start).toISOString() },
    citadel: dryCit,
    citadels: [dryCit],
    players: [dryPlayer],
    outposts: [],
    outpostTiles: [],
    marches: [],
    armyUnits: [
      { citadel_id: 'cit_dry', unit_type: 'worker', count: 50 },
      { citadel_id: 'cit_dry', unit_type: 'infantry', count: 50 },
    ],
  };

  // HIGH-3 on found_outpost: Stage 1 blocks useLinhChu; requesting > free wagons (owned=1, req=2) rejected
  await assert.rejects(
    () => dispatchFoundOutpostMarch(tx, 'u_dry', {
      q: safeHex.q,
      r: safeHex.r,
      specialty: 'farm_estate',
      units: [{ unitType: 'worker', count: 10 }],
      useLinhChu: true,
      fog: 2,
      hasBridge: true,
    }, start),
    /STAGE_LOCKED/,
  );
  await assert.rejects(
    () => dispatchFoundOutpostMarch(tx, 'u_dry', {
      q: safeHex.q,
      r: safeHex.r,
      specialty: 'farm_estate',
      units: [{ unitType: 'worker', count: 10 }],
      wagonsCount: 2,
      fog: 2,
      hasBridge: true,
    }, start),
    /INSUFFICIENT_FREE_UNITS/,
  );

  // CRITICAL-1: Dispatch found_outpost from 0-food/0-water Citadel -> foodTonsStart === 0, waterTonsStart === 0!
  const dryFound = await dispatchFoundOutpostMarch(tx, 'u_dry', {
    q: safeHex.q,
    r: safeHex.r,
    specialty: 'farm_estate',
    units: [{ unitType: 'worker', count: 15 }],
    fog: 2,
    hasBridge: true,
  }, start);
  assert.equal(dryFound.march.cargo_json.foodTonsStart, 0, '0-food Citadel must NOT mint free food on found_outpost');
  assert.equal(dryFound.march.cargo_json.waterTonsStart, 0, '0-water Citadel must NOT mint free water on found_outpost');
  assert.equal(dryCit.food_stock, 0);
  assert.equal(dryCit.water_stock, 0);

  // Spawn on arrival -> new Outpost starts with 0 food_stock & 0 water_stock (ZERO free supply minting!)
  const spawnedDry = await completeFoundOutpostOnArrival(tx, dryFound.march, Date.parse(dryFound.march.eta_at));
  assert.equal(spawnedDry.spawned, true);
  assert.equal(spawnedDry.outpost.food_stock, 0, 'New outpost from 0-food march must start with 0 food_stock');
  assert.equal(spawnedDry.outpost.water_stock, 0, 'New outpost from 0-water march must start with 0 water_stock');

  // CRITICAL-2: buildOutpostTileFacility ignores untrusted buildingLevel: 10 on empty tile -> strictly Lv.1, then Lv.1->Lv.2 at scaled cost!
  const tlBeforeBuild = dryPlayer.tri_linh;
  const b1 = await buildOutpostTileFacility(tx, 'u_dry', spawnedDry.outpost.outpost_id, safeHex.q, safeHex.r, 'bld_13_gieng_nuoc', 0, {
    seasonStage: 3,
    buildingLevel: 10,
  });
  assert.equal(b1.buildingLevel, 1, 'Empty tile MUST build strictly at Lv.1 even if opts.buildingLevel=10');
  const lv1Cost = tlBeforeBuild - dryPlayer.tri_linh;
  assert.equal(b1.costTl, lv1Cost);

  const tlBeforeUpgrade = dryPlayer.tri_linh;
  const b2 = await buildOutpostTileFacility(tx, 'u_dry', spawnedDry.outpost.outpost_id, safeHex.q, safeHex.r, 'bld_13_gieng_nuoc', 0, {
    seasonStage: 3,
    buildingLevel: 10,
  });
  assert.equal(b2.buildingLevel, 2, 'Upgrading Lv.1 tile must step to Lv.2 (never jump to Lv.10)');
  assert.equal(b2.costTl, lv1Cost * 2, 'Lv.2 upgrade must charge scaled Lv.2 cost');
  assert.equal(tlBeforeUpgrade - dryPlayer.tri_linh, lv1Cost * 2);

  // HIGH-3 on dispatchOutpostConvoy:
  // 1. Self-convoy (fromOutpostId === toOutpostId) rejected with INVALID_CONVOY_ROUTE
  await assert.rejects(
    () => dispatchOutpostConvoy(tx, 'u_dry', {
      fromOutpostId: spawnedDry.outpost.outpost_id,
      toOutpostId: spawnedDry.outpost.outpost_id,
      units: [{ unitType: 'worker', count: 5 }],
      hasBridge: true,
    }, start),
    /INVALID_CONVOY_ROUTE/,
  );

  // 2. Stage 1 useLinhChu rejected; Stage 2 with 0 free boats rejected; > free wagons rejected
  await assert.rejects(
    () => dispatchOutpostConvoy(tx, 'u_dry', {
      toOutpostId: spawnedDry.outpost.outpost_id,
      units: [{ unitType: 'worker', count: 5 }],
      useLinhChu: true,
      hasBridge: true,
    }, start),
    /STAGE_LOCKED/,
  );
  tx.season.current_stage = 2;
  dryCit.inventory_json.boat = 0;
  await assert.rejects(
    () => dispatchOutpostConvoy(tx, 'u_dry', {
      toOutpostId: spawnedDry.outpost.outpost_id,
      units: [{ unitType: 'worker', count: 5 }],
      useLinhChu: true,
      hasBridge: true,
    }, start),
    /INSUFFICIENT_FREE_UNITS/,
  );
  await assert.rejects(
    () => dispatchOutpostConvoy(tx, 'u_dry', {
      toOutpostId: spawnedDry.outpost.outpost_id,
      units: [{ unitType: 'worker', count: 5 }],
      wagonsCount: 2,
      hasBridge: true,
    }, start),
    /INSUFFICIENT_FREE_UNITS/,
  );

  // 3. Cargo overload rejected BEFORE deducting troops or items (5 workers = 5t cap, sending 20 raw_11 > 5t!)
  const workersBeforeOverload = tx.armyUnits.find((a) => a.unit_type === 'worker').count;
  const rawBeforeOverload = dryCit.inventory_json.raw_11_quang_sat_dong;
  await assert.rejects(
    () => dispatchOutpostConvoy(tx, 'u_dry', {
      toOutpostId: spawnedDry.outpost.outpost_id,
      items: { raw_11_quang_sat_dong: 20 },
      units: [{ unitType: 'worker', count: 5 }],
      wagonsCount: 0,
      hasBridge: true,
    }, start),
    /INSUFFICIENT_CARGO_CAPACITY/,
  );
  assert.equal(tx.armyUnits.find((a) => a.unit_type === 'worker').count, workersBeforeOverload, 'Overload reject must NOT deduct troops');
  assert.equal(dryCit.inventory_json.raw_11_quang_sat_dong, rawBeforeOverload, 'Overload reject must NOT deduct items');

  // 4. Valid convoy with 1 owned wagon (+100t -> 105t cap) from 0-food/0-water Citadel succeeds & mints ZERO free supplies!
  const dryConvoy = await dispatchOutpostConvoy(tx, 'u_dry', {
    toOutpostId: spawnedDry.outpost.outpost_id,
    items: { raw_11_quang_sat_dong: 80 },
    units: [{ unitType: 'worker', count: 5 }],
    wagonsCount: 1,
    hasBridge: true,
    tileResolver: (q, r) => ({ q, r, biomeId: 1, water: null, road: false }),
  }, start);
  assert.equal(dryConvoy.ok, true);
  assert.equal(dryConvoy.march.cargo_json.foodTonsStart, 0, '0-food Citadel convoy must NOT mint free food');
  assert.equal(dryConvoy.march.cargo_json.waterTonsStart, 0, '0-water Citadel convoy must NOT mint free water');
  // Second convoy trying to reuse the busy wagon must fail!
  await assert.rejects(
    () => dispatchOutpostConvoy(tx, 'u_dry', {
      toOutpostId: spawnedDry.outpost.outpost_id,
      items: { raw_11_quang_sat_dong: 50 },
      units: [{ unitType: 'worker', count: 5 }],
      wagonsCount: 1,
      hasBridge: true,
    }, start),
    /INSUFFICIENT_FREE_UNITS/,
  );

  // MEDIUM-3: Cross-player found_outpost arrival spacing race (dist = 2 < 4 from rival outpost AND dist = 3 < 4 from rival citadel -> triggers full refund!)
  const raceHexA = findSafeLandHex(220, 520, { insideCore: false });
  dryCit.food_stock = 100;
  dryCit.water_stock = 50;
  const raceMarch1 = await dispatchFoundOutpostMarch(tx, 'u_dry', {
    q: raceHexA.q,
    r: raceHexA.r,
    specialty: 'mining_camp',
    units: [{ unitType: 'worker', count: 10 }],
    fog: 2,
    hasBridge: true,
  }, start);
  // Seeded Citadel deducted 10 food & 1 water departure rations (100->90, 50->49)
  assert.equal(dryCit.food_stock, 90);
  assert.equal(dryCit.water_stock, 49);
  assert.equal(raceMarch1.march.cargo_json.foodTonsStart, 10);
  assert.equal(raceMarch1.march.cargo_json.waterTonsStart, 1);

  // Rival spawns an outpost at distance 2 (< 4) while raceMarch1 is in transit!
  tx.outposts.push({
    outpost_id: 'op_rival_close_race',
    season_id: 'season_1',
    player_id: 'season_1:u_rival_race',
    user_id: 'u_rival_race',
    center_q: raceHexA.q + 2,
    center_r: raceHexA.r,
    level: 1,
    status: 'active',
  });
  const tlBeforeRaceRefund = dryPlayer.tri_linh;
  const ref19BeforeRaceRefund = dryCit.inventory_json.ref_19_vat_lieu_tuong;
  const raceCol1 = await completeFoundOutpostOnArrival(tx, raceMarch1.march, Date.parse(raceMarch1.march.eta_at));
  assert.equal(raceCol1.spawned, false, 'Outpost arrival within dist<4 of rival outpost MUST NOT spawn');
  assert.equal(raceCol1.collision, true);
  assert.equal(raceCol1.refunded, true);
  assert.equal(raceCol1.reason, 'OUTPOST_TOO_CLOSE_TO_OUTPOST_ON_ARRIVAL');
  assert.equal(dryPlayer.tri_linh, tlBeforeRaceRefund + 1200, 'Spacing collision must refund 1200 TL');
  assert.equal(dryCit.inventory_json.ref_19_vat_lieu_tuong, ref19BeforeRaceRefund + 10, 'Spacing collision must refund materials');

  // Also test arrival spacing race against a newly placed rival Citadel at distance 3 (< 4)!
  const raceHexB = findSafeLandHex(220, 580, { insideCore: false });
  const raceMarch2 = await dispatchFoundOutpostMarch(tx, 'u_dry', {
    q: raceHexB.q,
    r: raceHexB.r,
    specialty: 'supply_fort',
    units: [{ unitType: 'worker', count: 10 }],
    fog: 2,
    hasBridge: true,
  }, start);
  tx.citadels.push({
    citadel_id: 'cit_rival_close_race',
    season_id: 'season_1',
    player_id: 'season_1:u_rival_cit',
    user_id: 'u_rival_cit',
    center_q: raceHexB.q + 3,
    center_r: raceHexB.r,
    level: 1,
  });
  const raceCol2 = await completeFoundOutpostOnArrival(tx, raceMarch2.march, Date.parse(raceMarch2.march.eta_at));
  assert.equal(raceCol2.spawned, false, 'Outpost arrival within dist<4 of rival citadel MUST NOT spawn');
  assert.equal(raceCol2.collision, true);
  assert.equal(raceCol2.refunded, true);
  assert.equal(raceCol2.reason, 'OUTPOST_TOO_CLOSE_TO_CITADEL_ON_ARRIVAL');

  // LOW-1: realmGatewayMiddleware.js must not retain unused REALM_SYNC_TABLES import
  const gwSrc = fs.readFileSync('src/services/realm/realmGatewayMiddleware.js', 'utf8');
  assert.equal(/REALM_SYNC_TABLES\b/.test(gwSrc), false, 'Unused REALM_SYNC_TABLES import must be removed from realmGatewayMiddleware.js');
});

test('HIGH-2, HIGH-4 & CRITICAL-2 HTTP E2E Regressions: Outpost->Citadel supply_convoy & Auto-Convoy return workers to Outpost, starved standard march stays starved_wiped (0 resurrection), /outpost/build strips body.buildingLevel & Auto-Convoy caps items', async () => {
  const EDGE_SECRET = 'audit-fixes-e2e-secret';
  const nowMs = Date.UTC(2026, 11, 15, 12, 0, 0);
  const startMs = nowMs - 8 * DAY_MS; // Stage 3
  const UID_ME = '757091869183311872';

  const db = {
    players: [
      { player_id: `season_1:${UID_ME}`, season_id: 'season_1', user_id: UID_ME, display_name: 'Fuyumi', tri_linh: 20_000, pvp_spoils_tl: 0, alliance_id: 'ally_sumi', army_train_lv: 0, meta: {} },
    ],
    citadels: [
      {
        citadel_id: 'cit_me',
        season_id: 'season_1',
        player_id: `season_1:${UID_ME}`,
        user_id: UID_ME,
        name: 'Thành Fuyumi',
        center_q: 296,
        center_r: 558,
        biome_id: 1,
        level: 3,
        hp: 1400,
        max_hp: 1400,
        def_power: 465,
        stability: 100,
        food_stock: 100,
        water_stock: 100,
        inventory_json: { raw_11_quang_sat_dong: 0, wagon: 0, boat: 0 },
        buildings_json: { last_farm_accrual_at: new Date(nowMs).toISOString() },
        placed_at: new Date(startMs).toISOString(),
      },
    ],
    outposts: [
      {
        outpost_id: 'op_convoy_ret',
        season_id: 'season_1',
        player_id: `season_1:${UID_ME}`,
        user_id: UID_ME,
        name: 'Đồn Điền Hoàn Quân',
        specialty: 'farm_estate',
        center_q: 280,
        center_r: 550,
        biome_id: 1,
        level: 1,
        hp: 600,
        max_hp: 600,
        def_power: 120,
        food_stock: 300,
        water_stock: 200,
        inventory_json: { raw_01_lua_gao: 120 },
        garrison_json: { worker: 10 },
        auto_convoy_json: {
          enabled: true,
          intervalHours: 6,
          safetyFloorPct: 25,
          direction: 'to_citadel',
          foodQty: 50,
          waterQty: 20,
          items: { raw_01_lua_gao: 80 }, // 80 > 5 worker cap (0 wagons) -> MUST be clamped to 5 in Auto-Convoy!
          workersCount: 5,
          wagonsCount: 2, // 0 wagons owned -> MUST be clamped to 0 in Auto-Convoy!
          lastRunAt: new Date(nowMs - 8 * HOUR_MS).toISOString(),
        },
        status: 'active',
        last_upkeep_at: new Date(nowMs).toISOString(),
        updated_at: new Date(nowMs).toISOString(),
        meta: { last_accrual_at: new Date(nowMs).toISOString() },
      },
      {
        outpost_id: 'op_convoy_inst',
        season_id: 'season_1',
        player_id: `season_1:${UID_ME}`,
        user_id: UID_ME,
        name: 'Đồn Điền Trả Ngay',
        specialty: 'farm_estate',
        center_q: 286,
        center_r: 558,
        biome_id: 1,
        level: 1,
        hp: 600,
        max_hp: 600,
        def_power: 120,
        food_stock: 150,
        water_stock: 100,
        inventory_json: {},
        garrison_json: { worker: 4 },
        auto_convoy_json: { enabled: false },
        status: 'active',
        last_upkeep_at: new Date(nowMs).toISOString(),
        updated_at: new Date(nowMs).toISOString(),
        meta: { last_accrual_at: new Date(nowMs).toISOString() },
      },
    ],
    outpostTiles: [],
    armyUnits: [
      { citadel_id: 'cit_me', unit_type: 'worker', count: 20, wounded: 0 },
      { citadel_id: 'cit_me', unit_type: 'infantry', count: 40, wounded: 0 },
    ],
    marches: [
      // HIGH-2 Case A: Outpost -> Citadel supply_convoy (stayAtDestination: false), arriveMs just passed (return leg still in-flight!)
      {
        march_id: 'm_convoy_to_cit_leg',
        season_id: 'season_1',
        player_id: `season_1:${UID_ME}`,
        citadel_id: 'cit_me',
        mission_type: 'supply_convoy',
        status: 'marching',
        from_q: 280,
        from_r: 550,
        to_q: 296,
        to_r: 558,
        cur_q: 280,
        cur_r: 550,
        from_outpost_id: 'op_convoy_ret',
        to_outpost_id: null,
        relay_meta: { originOutpostId: 'op_convoy_ret' },
        units_json: { totalUnits: 5, stacks: [{ unitType: 'worker', count: 5 }] },
        cargo_json: {
          unitsDeductedFromSource: true,
          roundTripLegMs: 60 * 60_000,
          foodCapTons: 5,
          foodTonsStart: 5,
          waterCapTons: 0.5,
          waterTonsStart: 0.5,
          suppliesStartedAt: new Date(nowMs - 70 * 60_000).toISOString(),
          convoyPayload: {
            food: 60,
            water: 30,
            items: { raw_11_quang_sat_dong: 5 },
            fromOutpostId: 'op_convoy_ret',
            toOutpostId: null,
            stayAtDestination: false,
          },
        },
        carts_count: 0,
        pace_min_per_hex: 5,
        started_at: new Date(nowMs - 70 * 60_000).toISOString(),
        eta_at: new Date(nowMs - 10 * 60_000).toISOString(),
      },
      // HIGH-2 Case B: Outpost -> Citadel supply_convoy (stayAtDestination: false), both legs elapsed -> instant return to op_convoy_inst!
      {
        march_id: 'm_convoy_to_cit_inst',
        season_id: 'season_1',
        player_id: `season_1:${UID_ME}`,
        citadel_id: 'cit_me',
        mission_type: 'supply_convoy',
        status: 'marching',
        from_q: 286,
        from_r: 558,
        to_q: 296,
        to_r: 558,
        cur_q: 286,
        cur_r: 558,
        from_outpost_id: 'op_convoy_inst',
        to_outpost_id: null,
        relay_meta: { originOutpostId: 'op_convoy_inst' },
        units_json: { totalUnits: 6, stacks: [{ unitType: 'worker', count: 6 }] },
        cargo_json: {
          unitsDeductedFromSource: true,
          roundTripLegMs: 10 * 60_000,
          foodCapTons: 6,
          foodTonsStart: 6,
          waterCapTons: 0.6,
          waterTonsStart: 0.6,
          suppliesStartedAt: new Date(nowMs - 40 * 60_000).toISOString(),
          convoyPayload: {
            food: 40,
            water: 20,
            items: {},
            fromOutpostId: 'op_convoy_inst',
            toOutpostId: null,
            stayAtDestination: false,
          },
        },
        carts_count: 0,
        pace_min_per_hex: 5,
        started_at: new Date(nowMs - 40 * 60_000).toISOString(),
        eta_at: new Date(nowMs - 30 * 60_000).toISOString(),
      },
      // HIGH-4 Case A: Standard march starved for 60h with 0 food & 0 water -> MUST stay 'starved_wiped', deduct Citadel infantry (40 -> 15), 0 forage, 0 return!
      {
        march_id: 'm_starved_standard',
        season_id: 'season_1',
        player_id: `season_1:${UID_ME}`,
        citadel_id: 'cit_me',
        mission_type: 'march',
        status: 'marching',
        from_q: 296,
        from_r: 558,
        to_q: 330,
        to_r: 558,
        cur_q: 296,
        cur_r: 558,
        from_outpost_id: null,
        to_outpost_id: null,
        relay_meta: {},
        units_json: { totalUnits: 25, stacks: [{ unitType: 'infantry', count: 25 }] },
        cargo_json: {
          roundTripLegMs: 60 * HOUR_MS,
          foodDaysLeft: 0,
          waterDaysLeft: 0,
          foodCapTons: 25,
          foodTonsStart: 0,
          waterCapTons: 2.5,
          waterTonsStart: 0,
          suppliesStartedAt: new Date(nowMs - 65 * HOUR_MS).toISOString(),
          lastSettledAt: new Date(nowMs - 65 * HOUR_MS).toISOString(),
        },
        carts_count: 0,
        pace_min_per_hex: 3,
        started_at: new Date(nowMs - 65 * HOUR_MS).toISOString(),
        eta_at: new Date(nowMs - 5 * HOUR_MS).toISOString(),
      },
      // HIGH-4 Case B: Standard march with broken wheel pushing ETA past nowMs -> MUST stay 'repairing' (not transition to returning)!
      {
        march_id: 'm_wheel_repairing',
        season_id: 'season_1',
        player_id: `season_1:${UID_ME}`,
        citadel_id: 'cit_me',
        mission_type: 'march',
        status: 'marching',
        from_q: 296,
        from_r: 558,
        to_q: 310,
        to_r: 558,
        cur_q: 309,
        cur_r: 558,
        from_outpost_id: null,
        to_outpost_id: null,
        relay_meta: {},
        units_json: { totalUnits: 10, stacks: [{ unitType: 'infantry', count: 10 }] },
        cargo_json: {
          roundTripLegMs: 30 * 60_000,
          foodDaysLeft: 3,
          waterDaysLeft: 2,
          foodCapTons: 10,
          foodTonsStart: 10,
          waterCapTons: 1,
          waterTonsStart: 1,
          wheelBroken: true,
          wheelRepairApplied: false,
          suppliesStartedAt: new Date(nowMs - 32 * 60_000).toISOString(),
          lastSettledAt: new Date(nowMs - 32 * 60_000).toISOString(),
        },
        carts_count: 1,
        pace_min_per_hex: 3,
        started_at: new Date(nowMs - 32 * 60_000).toISOString(),
        eta_at: new Date(nowMs - 2 * 60_000).toISOString(), // +15m repair pushes ETA to nowMs + 13m -> repairing!
      },
    ],
  };

  const makeClient = () => ({
    release() {},
    async query(rawSql, params = []) {
      const sql = rawSql.replace(/\s+/g, ' ').trim();
      if (/^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE SAVEPOINT)/i.test(sql)) return { rows: [] };
      if (/FROM realm\.seasons/i.test(sql)) {
        return { rows: [{ season_id: 'season_1', name: 'Mùa 1', seed: 202628, grid_size: 900, current_stage: 3, status: 'active', starts_at: new Date(startMs).toISOString() }] };
      }
      if (/FROM realm\.players WHERE (?:season_id = \$1 AND user_id = \$2|player_id = \$1)/i.test(sql)) {
        return { rows: [{ ...db.players[0] }] };
      }
      if (/FROM realm\.citadels WHERE (?:season_id = \$1 AND user_id = \$2|citadel_id = \$1|season_id = \$1 AND player_id = \$2)/i.test(sql)) {
        return { rows: [{ ...db.citadels[0] }] };
      }
      if (/FROM realm\.outposts WHERE outpost_id = \$1/i.test(sql)) {
        const op = db.outposts.find((o) => o.outpost_id === params[0]);
        return { rows: op ? [{ ...op }] : [] };
      }
      if (/FROM realm\.outposts\b.*user_id = \$2/i.test(sql)) {
        return { rows: db.outposts.filter((o) => o.user_id === params[1]).map((o) => ({ ...o })) };
      }
      if (/FROM realm\.outposts\b.*user_id <> \$2/i.test(sql)) {
        return { rows: [] };
      }
      if (/FROM realm\.outpost_tiles WHERE outpost_id = \$1 AND q = \$2 AND r = \$3 AND slot_index = \$4/i.test(sql)) {
        const hit = db.outpostTiles.find((t) => t.outpost_id === params[0] && t.q === params[1] && t.r === params[2] && t.slot_index === params[3]);
        return { rows: hit ? [{ ...hit }] : [] };
      }
      if (/FROM realm\.outpost_tiles/i.test(sql)) {
        return { rows: db.outpostTiles.map((t) => ({ ...t })) };
      }
      if (/FROM realm\.army_units WHERE citadel_id = \$1/i.test(sql)) {
        return { rows: db.armyUnits.filter((a) => a.citadel_id === params[0]).map((a) => ({ ...a })) };
      }
      if (/FROM realm\.marches\b.*eta_at <= \$3/i.test(sql)) {
        const cutoff = Date.parse(params[2]);
        return { rows: db.marches.filter((m) => ['marching', 'returning', 'retreating', 'camping'].includes(m.status) && Date.parse(m.eta_at) <= cutoff).map((m) => ({ ...m })) };
      }
      if (/FROM realm\.marches/i.test(sql) && /SELECT/i.test(sql)) {
        if (/player_id <>/i.test(sql)) return { rows: [] };
        return { rows: db.marches.filter((m) => ['marching', 'returning', 'retreating', 'camping'].includes(m.status)).map((m) => ({ ...m })) };
      }
      if (/INSERT INTO realm\.outpost_tiles/i.test(sql)) {
        const row = {
          tile_key: params[0], season_id: params[1], outpost_id: params[2], q: params[3], r: params[4],
          slot_index: params[5], building_id: params[6], building_level: params[7],
        };
        const ex = db.outpostTiles.find((t) => t.tile_key === row.tile_key);
        if (ex) ex.building_level = row.building_level;
        else db.outpostTiles.push(row);
        return { rows: [row] };
      }
      if (/INSERT INTO realm\.marches/i.test(sql)) {
        const m = {
          march_id: params[0], season_id: params[1], player_id: params[2], citadel_id: params[3],
          mission_type: params[4], status: 'marching',
          from_q: params[5], from_r: params[6], to_q: params[7], to_r: params[8],
          cur_q: params[9], cur_r: params[10],
          units_json: JSON.parse(params[11]), cargo_json: JSON.parse(params[12]),
          carts_count: params[13], has_scout: params[14], has_mage: params[15],
          pace_min_per_hex: params[16], started_at: params[17], eta_at: params[18], updated_at: params[19],
          from_outpost_id: params[20] ?? null, to_outpost_id: params[21] ?? null,
          relay_meta: params[22] ? JSON.parse(params[22]) : {},
        };
        db.marches.push(m);
        return { rows: [m] };
      }
      if (/INSERT INTO realm\.army_units/i.test(sql)) {
        const row = db.armyUnits.find((a) => a.citadel_id === params[3] && a.unit_type === params[4]);
        if (row) row.count += Number(params[5]);
        else db.armyUnits.push({ citadel_id: params[3], unit_type: params[4], count: Number(params[5]), wounded: 0 });
        return { rows: [] };
      }
      if (/UPDATE realm\.army_units SET count = GREATEST\(0, count - \$1\), updated_at = \$2::timestamptz WHERE citadel_id = \$3 AND unit_type = \$4/i.test(sql)) {
        const row = db.armyUnits.find((a) => a.citadel_id === params[2] && a.unit_type === params[3]);
        if (row) row.count = Math.max(0, row.count - Number(params[0]));
        return { rows: [] };
      }
      if (/UPDATE realm\.outposts SET garrison_json = \$1::jsonb, updated_at = \$2::timestamptz WHERE outpost_id = \$3/i.test(sql)) {
        const op = db.outposts.find((o) => o.outpost_id === params[2]);
        if (op) op.garrison_json = JSON.parse(params[0]);
        return { rows: [] };
      }
      if (/UPDATE realm\.outposts SET food_stock = GREATEST\(0, food_stock - \$1\), water_stock = GREATEST\(0, water_stock - \$2\), inventory_json = \$3::jsonb/i.test(sql)) {
        const op = db.outposts.find((o) => o.outpost_id === params[4]);
        if (op) {
          op.food_stock = Math.max(0, op.food_stock - Number(params[0]));
          op.water_stock = Math.max(0, op.water_stock - Number(params[1]));
          op.inventory_json = JSON.parse(params[2]);
        }
        return { rows: [] };
      }
      if (/UPDATE realm\.outposts SET food_stock = \$1, water_stock = \$2, inventory_json = \$3::jsonb, garrison_json = \$4::jsonb/i.test(sql)) {
        const op = db.outposts.find((o) => o.outpost_id === params[5]);
        if (op) {
          op.food_stock = Number(params[0]);
          op.water_stock = Number(params[1]);
          op.inventory_json = JSON.parse(params[2]);
          op.garrison_json = JSON.parse(params[3]);
        }
        return { rows: [] };
      }
      if (/UPDATE realm\.outposts SET auto_convoy_json = \$1::jsonb/i.test(sql)) {
        const op = db.outposts.find((o) => o.outpost_id === params[2]);
        if (op) op.auto_convoy_json = JSON.parse(params[0]);
        return { rows: [] };
      }
      if (/UPDATE realm\.citadels SET buildings_json = \$1(?:::jsonb)?, inventory_json = \$2(?:::jsonb)?, food_stock = \$3, water_stock = \$4/i.test(sql)) {
        db.citadels[0].buildings_json = JSON.parse(params[0]);
        db.citadels[0].inventory_json = JSON.parse(params[1]);
        db.citadels[0].food_stock = Number(params[2]);
        db.citadels[0].water_stock = Number(params[3]);
        return { rows: [] };
      }
      if (/UPDATE realm\.players SET pvp_spoils_tl = pvp_spoils_tl - \$1, tri_linh = tri_linh - \$2/i.test(sql)) {
        db.players[0].pvp_spoils_tl -= Number(params[0]);
        db.players[0].tri_linh -= Number(params[1]);
        db.players[0].meta = JSON.parse(params[2]);
        return { rows: [] };
      }
      if (/UPDATE realm\.players SET tri_linh = \$1, pvp_spoils_tl = \$2, meta = \$3/i.test(sql)) {
        db.players[0].tri_linh = Number(params[0]);
        db.players[0].pvp_spoils_tl = Number(params[1]);
        db.players[0].meta = JSON.parse(params[2]);
        return { rows: [] };
      }
      if (/UPDATE realm\.marches SET status = \$1, cur_q = \$2, cur_r = \$3, units_json = \$4::jsonb, cargo_json = \$5::jsonb, eta_at = \$6::timestamptz, updated_at = \$8::timestamptz WHERE march_id = \$7/i.test(sql)) {
        const m = db.marches.find((x) => x.march_id === params[6]);
        if (m) {
          m.status = params[0];
          m.cur_q = params[1];
          m.cur_r = params[2];
          m.units_json = JSON.parse(params[3]);
          m.cargo_json = JSON.parse(params[4]);
          m.eta_at = params[5];
          return { rows: [{ ...m }] };
        }
        return { rows: [] };
      }
      if (/UPDATE realm\.marches SET status = 'returning'/i.test(sql)) {
        const mid = params[params.length - 1];
        const m = db.marches.find((x) => x.march_id === mid);
        if (m) {
          m.status = 'returning';
          m.from_q = params[0];
          m.from_r = params[1];
          m.to_q = params[2];
          m.to_r = params[3];
          m.cur_q = params[0];
          m.cur_r = params[1];
          if (/to_outpost_id = \$5, started_at = \$6/i.test(sql)) {
            m.to_outpost_id = params[4];
            m.started_at = params[5];
            m.eta_at = params[6];
            m.cargo_json = JSON.parse(params[7]);
          }
        }
        return { rows: [] };
      }
      if (/UPDATE realm\.marches SET status = 'arrived'/i.test(sql)) {
        const mid = params[params.length - 1];
        const m = db.marches.find((x) => x.march_id === mid);
        if (m) m.status = 'arrived';
        return { rows: [] };
      }
      return { rows: [] };
    },
  });
  const pool = { query: (s, p) => makeClient().query(s, p), connect: async () => makeClient() };

  const app = express();
  app.use(express.json());
  mountRealmRoutes(app, {
    env: { NODE_ROLE: 'tuf', EDGE_AUTH_SECRET: EDGE_SECRET },
    pool,
    getNowMs: () => nowMs,
  });
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const headers = { 'Content-Type': 'application/json', ...signEdgeHeaders(EDGE_SECRET, UID_ME) };

  try {
    // 1. CRITICAL-2 HTTP: POST /api/realm/outpost/build with untrusted body.buildingLevel: 10 MUST build Lv.1!
    const buildRes = await fetch(`${baseUrl}/api/realm/outpost/build`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        outpostId: 'op_convoy_inst',
        q: 286,
        r: 558,
        buildingId: 'bld_13_gieng_nuoc',
        slotIndex: 0,
        buildingLevel: 10,
      }),
    });
    assert.equal(buildRes.status, 200);
    const buildJson = await buildRes.json();
    assert.equal(buildJson.buildingLevel, 1, 'HTTP /api/realm/outpost/build must ignore untrusted body.buildingLevel=10 and build Lv.1');

    // 2. HIGH-3 HTTP: Self-convoy returns HTTP 400 INVALID_CONVOY_ROUTE
    const selfConvoyRes = await fetch(`${baseUrl}/api/realm/outpost/convoy`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        fromOutpostId: 'op_convoy_inst',
        toOutpostId: 'op_convoy_inst',
        units: [{ unitType: 'worker', count: 2 }],
      }),
    });
    assert.equal(selfConvoyRes.status, 400);
    assert.equal((await selfConvoyRes.json()).error, 'INVALID_CONVOY_ROUTE');

    // 3. GET /api/realm/state settles:
    //    - Auto-Convoy on op_convoy_ret clamps wagons 2->0 & raw_01_lua_gao 80->5 (5 worker cap) and dispatches cleanly!
    //    - HIGH-2 Case A: m_convoy_to_cit_leg unloads +60 food/+30 water/+5 raw_11 to Citadel AND starts returning leg to op_convoy_ret (NOT draining workers into Citadel!)
    //    - HIGH-2 Case B: m_convoy_to_cit_inst unloads +40 food/+20 water to Citadel AND credits 6 workers back to op_convoy_inst (4 -> 10)!
    //    - HIGH-4 Case A: m_starved_standard stays 'starved_wiped' (0 resurrection, Citadel infantry 40 -> 15, 0 wild forage!)
    //    - HIGH-4 Case B: m_wheel_repairing stays 'repairing' (not overwritten to returning!)
    const stRes = await fetch(`${baseUrl}/api/realm/state`, { headers });
    assert.equal(stRes.status, 200);
    const stJson = await stRes.json();
    assert.equal(stJson.ok, true);

    // Verify Auto-Convoy clamped items to 5t & wagons to 0!
    const autoConvoyMarch = db.marches.find((m) => m.mission_type === 'supply_convoy' && m.from_outpost_id === 'op_convoy_ret' && m.march_id !== 'm_convoy_to_cit_leg');
    assert.ok(autoConvoyMarch, 'Auto-Convoy must dispatch cleanly with clamped item/wagon payload');
    assert.equal(autoConvoyMarch.carts_count, 0, 'Auto-Convoy must clamp wagons to 0 owned');
    assert.equal(autoConvoyMarch.cargo_json.convoyPayload.items.raw_01_lua_gao, 5, 'Auto-Convoy must cap item payload to 5-worker capacity');

    // Verify HIGH-2 Case A (returning leg started back to op_convoy_ret, Citadel workers stayed 20!)
    const legMarch = db.marches.find((m) => m.march_id === 'm_convoy_to_cit_leg');
    assert.equal(legMarch.status, 'returning', 'Outpost->Citadel supply_convoy must start returning leg back to origin outpost');
    assert.equal(legMarch.to_outpost_id, 'op_convoy_ret');
    assert.equal(legMarch.cargo_json.convoyPayload, null, 'Returning convoy leg must clear convoyPayload after unloading');
    assert.equal(db.citadels[0].inventory_json.raw_11_quang_sat_dong, 5, 'Citadel must receive unloaded raw_11 cargo');
    assert.equal(db.armyUnits.find((a) => a.unit_type === 'worker').count, 20, 'Citadel must NOT absorb outpost convoy workers');

    // Verify HIGH-2 Case B (instant return credited 6 workers back to op_convoy_inst: 4 -> 10!)
    const instMarch = db.marches.find((m) => m.march_id === 'm_convoy_to_cit_inst');
    assert.equal(instMarch.status, 'arrived');
    assert.equal(db.outposts.find((o) => o.outpost_id === 'op_convoy_inst').garrison_json.worker, 10, 'Instant-return supply_convoy must restore 6 workers back to origin outpost');
    // Citadel food: 100 + 60 + 40 = 200; water: 100 + 30 + 20 = 150 (0 wild forage from starved march!)
    assert.equal(db.citadels[0].food_stock, 200);
    assert.equal(db.citadels[0].water_stock, 150);
    assert.equal(db.citadels[0].inventory_json.raw_03_gia_suc || 0, 0, 'Starved march must NOT yield wild forage');

    // Verify HIGH-4 Case A & B
    const starvedM = db.marches.find((m) => m.march_id === 'm_starved_standard');
    assert.equal(starvedM.status, 'starved_wiped', 'Starved standard march must stay starved_wiped and NEVER resurrect');
    assert.equal(starvedM.units_json.totalUnits, 0);
    assert.equal(db.armyUnits.find((a) => a.unit_type === 'infantry').count, 15, '25 starved Citadel infantry must be deducted (40 -> 15)');

    const repairM = db.marches.find((m) => m.march_id === 'm_wheel_repairing');
    assert.equal(repairM.status, 'repairing', 'Wheel-broken standard march must stay repairing until repair finishes');
  } finally {
    server.close();
  }
});

test('CRITICAL-1 Recall & HIGH-4 Partial Starvation Regressions: 0-stock found_outpost recall mints 0 food/water, and partially starved standard march returns ONLY surviving units', async () => {
  const EDGE_SECRET = 'recall-partial-starve-secret';
  const baseNowMs = Date.UTC(2026, 11, 16, 12, 0, 0);
  const startMs = baseNowMs - 8 * DAY_MS; // Stage 3
  const UID_ME = '757091869183311872';
  let currentNowMs = baseNowMs;

  // Pick a land hex inside Citadel Lv.3 vision (aura radius 12) and >= 4 hexes from ALL Lv.3 Citadel hexes
  let foundTarget = null;
  for (let dq = 5; dq <= 11 && !foundTarget; dq += 1) {
    const q = 296 + dq;
    const r = 558;
    const t = getTile(q, r, 202628, { WORLD_GRID_SIZE: 900 });
    if (!t.water && !t.hasMine) foundTarget = { q, r };
  }
  assert.ok(foundTarget, 'Must find a revealed land hex within Citadel Lv.3 vision');

  const db = {
    players: [
      { player_id: `season_1:${UID_ME}`, season_id: 'season_1', user_id: UID_ME, display_name: 'Fuyumi', tri_linh: 10_000, pvp_spoils_tl: 0, alliance_id: null, army_train_lv: 0, meta: {} },
    ],
    citadels: [
      {
        citadel_id: 'cit_zero',
        season_id: 'season_1',
        player_id: `season_1:${UID_ME}`,
        user_id: UID_ME,
        name: 'Thành Khô Cạn',
        center_q: 296,
        center_r: 558,
        biome_id: 1,
        level: 3,
        hp: 1400,
        max_hp: 1400,
        def_power: 465,
        stability: 100,
        food_stock: 0,
        water_stock: 0,
        inventory_json: { ref_19_vat_lieu_tuong: 20, ref_21_go_dong_xe: 20 },
        buildings_json: { last_farm_accrual_at: new Date(baseNowMs).toISOString() },
        placed_at: new Date(startMs).toISOString(),
      },
    ],
    outposts: [],
    outpostTiles: [],
    armyUnits: [
      { citadel_id: 'cit_zero', unit_type: 'worker', count: 20, wounded: 0 },
      { citadel_id: 'cit_zero', unit_type: 'infantry', count: 20, wounded: 0 },
    ],
    marches: [
      // Standard march with 20 infantry starved 20h with 0 food & 0 water -> 20 * (0.01 + 0.02) = 60% loss (12 dead, 8 survive!)
      {
        march_id: 'm_partial_starve',
        season_id: 'season_1',
        player_id: `season_1:${UID_ME}`,
        citadel_id: 'cit_zero',
        mission_type: 'march',
        status: 'marching',
        from_q: 296,
        from_r: 558,
        to_q: 330,
        to_r: 558,
        cur_q: 296,
        cur_r: 558,
        from_outpost_id: null,
        to_outpost_id: null,
        relay_meta: {},
        units_json: { totalUnits: 20, stacks: [{ unitType: 'infantry', count: 20 }] },
        cargo_json: {
          roundTripLegMs: 20 * HOUR_MS,
          foodDaysLeft: 0,
          waterDaysLeft: 0,
          foodCapTons: 20,
          foodTonsStart: 0,
          waterCapTons: 2,
          waterTonsStart: 0,
          suppliesStartedAt: new Date(baseNowMs - 21 * HOUR_MS).toISOString(),
          lastSettledAt: new Date(baseNowMs - 21 * HOUR_MS).toISOString(),
        },
        carts_count: 0,
        pace_min_per_hex: 3,
        started_at: new Date(baseNowMs - 21 * HOUR_MS).toISOString(),
        eta_at: new Date(baseNowMs - 1 * HOUR_MS).toISOString(),
      },
    ],
  };

  const makeClient = () => ({
    release() {},
    async query(rawSql, params = []) {
      const sql = rawSql.replace(/\s+/g, ' ').trim();
      if (/^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE SAVEPOINT)/i.test(sql)) return { rows: [] };
      if (/FROM realm\.seasons/i.test(sql)) {
        return { rows: [{ season_id: 'season_1', name: 'Mùa 1', seed: 202628, grid_size: 900, current_stage: 3, status: 'active', starts_at: new Date(startMs).toISOString() }] };
      }
      if (/FROM realm\.players WHERE (?:season_id = \$1 AND user_id = \$2|player_id = \$1)/i.test(sql)) {
        return { rows: [{ ...db.players[0] }] };
      }
      if (/FROM realm\.citadels WHERE (?:season_id = \$1 AND user_id = \$2|citadel_id = \$1|season_id = \$1 AND player_id = \$2)/i.test(sql)) {
        return { rows: [{ ...db.citadels[0] }] };
      }
      if (/FROM realm\.citadels WHERE season_id = \$1/i.test(sql)) {
        return { rows: [{ ...db.citadels[0] }] };
      }
      if (/FROM realm\.outposts/i.test(sql)) return { rows: [] };
      if (/FROM realm\.outpost_tiles|FROM realm\.citadel_tiles/i.test(sql)) return { rows: [] };
      if (/FROM realm\.army_units WHERE citadel_id = \$1/i.test(sql)) {
        return { rows: db.armyUnits.map((a) => ({ ...a })) };
      }
      if (/FROM realm\.marches WHERE march_id = \$1 AND player_id = \$2/i.test(sql)) {
        const hit = db.marches.find((m) => m.march_id === params[0]);
        return { rows: hit ? [{ ...hit }] : [] };
      }
      if (/FROM realm\.marches\b.*eta_at <= \$3/i.test(sql)) {
        const cutoff = Date.parse(params[2]);
        return { rows: db.marches.filter((m) => ['marching', 'returning', 'retreating', 'camping'].includes(m.status) && Date.parse(m.eta_at) <= cutoff).map((m) => ({ ...m })) };
      }
      if (/FROM realm\.marches/i.test(sql) && /SELECT/i.test(sql)) {
        if (/player_id <>/i.test(sql)) return { rows: [] };
        return { rows: db.marches.filter((m) => ['marching', 'returning', 'retreating', 'camping'].includes(m.status)).map((m) => ({ ...m })) };
      }
      if (/INSERT INTO realm\.marches/i.test(sql)) {
        const m = {
          march_id: params[0], season_id: params[1], player_id: params[2], citadel_id: params[3],
          mission_type: params[4], status: 'marching',
          from_q: params[5], from_r: params[6], to_q: params[7], to_r: params[8],
          cur_q: params[9], cur_r: params[10],
          units_json: JSON.parse(params[11]), cargo_json: JSON.parse(params[12]),
          carts_count: params[13], has_scout: params[14], has_mage: params[15],
          pace_min_per_hex: params[16], started_at: params[17], eta_at: params[18], updated_at: params[19],
          from_outpost_id: params[20] ?? null, to_outpost_id: params[21] ?? null,
          relay_meta: params[22] ? JSON.parse(params[22]) : {},
        };
        db.marches.push(m);
        return { rows: [m] };
      }
      if (/INSERT INTO realm\.army_units/i.test(sql)) {
        const row = db.armyUnits.find((a) => a.unit_type === params[4]);
        if (row) row.count += Number(params[5]);
        return { rows: [] };
      }
      if (/UPDATE realm\.army_units SET count = GREATEST\(0, count - \$1\), updated_at = \$2::timestamptz WHERE citadel_id = \$3 AND unit_type = \$4/i.test(sql)) {
        const row = db.armyUnits.find((a) => a.unit_type === params[3]);
        if (row) row.count = Math.max(0, row.count - Number(params[0]));
        return { rows: [] };
      }
      if (/UPDATE realm\.players SET pvp_spoils_tl = pvp_spoils_tl - \$1, tri_linh = tri_linh - \$2/i.test(sql)) {
        db.players[0].pvp_spoils_tl -= Number(params[0]);
        db.players[0].tri_linh -= Number(params[1]);
        return { rows: [] };
      }
      if (/UPDATE realm\.players SET tri_linh = \$1, pvp_spoils_tl = \$2, meta = \$3/i.test(sql)) {
        db.players[0].tri_linh = Number(params[0]);
        db.players[0].pvp_spoils_tl = Number(params[1]);
        db.players[0].meta = JSON.parse(params[2]);
        return { rows: [] };
      }
      if (/UPDATE realm\.citadels SET inventory_json = \$1::jsonb/i.test(sql)) {
        db.citadels[0].inventory_json = JSON.parse(params[0]);
        return { rows: [] };
      }
      if (/UPDATE realm\.citadels SET buildings_json = \$1(?:::jsonb)?, inventory_json = \$2(?:::jsonb)?, food_stock = \$3, water_stock = \$4/i.test(sql)) {
        db.citadels[0].buildings_json = JSON.parse(params[0]);
        db.citadels[0].inventory_json = JSON.parse(params[1]);
        db.citadels[0].food_stock = Number(params[2]);
        db.citadels[0].water_stock = Number(params[3]);
        return { rows: [] };
      }
      if (/UPDATE realm\.marches SET status = \$1, cur_q = \$2, cur_r = \$3, units_json = \$4::jsonb, cargo_json = \$5::jsonb, eta_at = \$6::timestamptz, updated_at = \$8::timestamptz WHERE march_id = \$7/i.test(sql)) {
        const m = db.marches.find((x) => x.march_id === params[6]);
        if (m) {
          m.status = params[0];
          m.cur_q = params[1];
          m.cur_r = params[2];
          m.units_json = JSON.parse(params[3]);
          m.cargo_json = JSON.parse(params[4]);
          m.eta_at = params[5];
          return { rows: [{ ...m }] };
        }
        return { rows: [] };
      }
      if (/UPDATE realm\.marches SET status = 'returning'/i.test(sql)) {
        const mid = params[params.length - 1];
        const m = db.marches.find((x) => x.march_id === mid);
        if (m) {
          m.status = 'returning';
          m.from_q = params[0];
          m.from_r = params[1];
          m.to_q = params[2];
          m.to_r = params[3];
          m.cur_q = params[0];
          m.cur_r = params[1];
          if (/units_json = \$9/i.test(sql)) {
            m.to_outpost_id = params[4];
            m.relay_meta = JSON.parse(params[5]);
            m.started_at = params[6];
            m.eta_at = params[7];
            m.units_json = JSON.parse(params[8]);
            m.cargo_json = JSON.parse(params[9]);
          } else if (/to_outpost_id = \$5, relay_meta = \$6/i.test(sql)) {
            m.to_outpost_id = params[4];
            m.relay_meta = JSON.parse(params[5]);
            m.started_at = params[6];
            m.eta_at = params[7];
            m.cargo_json = JSON.parse(params[8]);
          }
        }
        return { rows: [] };
      }
      if (/UPDATE realm\.marches SET status = 'arrived'/i.test(sql)) {
        const mid = params[params.length - 1];
        const m = db.marches.find((x) => x.march_id === mid);
        if (m) m.status = 'arrived';
        return { rows: [] };
      }
      return { rows: [] };
    },
  });
  const pool = { query: (s, p) => makeClient().query(s, p), connect: async () => makeClient() };

  const app = express();
  app.use(express.json());
  mountRealmRoutes(app, {
    env: { NODE_ROLE: 'tuf', EDGE_AUTH_SECRET: EDGE_SECRET },
    pool,
    getNowMs: () => currentNowMs,
  });
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const headers = { 'Content-Type': 'application/json', ...signEdgeHeaders(EDGE_SECRET, UID_ME) };

  try {
    // 1. Dispatch found_outpost from 0-food/0-water Citadel via HTTP
    const foundRes = await fetch(`${baseUrl}/api/realm/outpost/found`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        q: foundTarget.q,
        r: foundTarget.r,
        specialty: 'farm_estate',
        units: [{ unitType: 'worker', count: 15 }],
      }),
    });
    assert.equal(foundRes.status, 200);
    const foundJson = await foundRes.json();
    assert.equal(foundJson.march.cargo_json.foodTonsStart, 0, 'HTTP /outpost/found from 0-food Citadel must start with 0 foodTonsStart');
    assert.equal(foundJson.march.cargo_json.waterTonsStart, 0, 'HTTP /outpost/found from 0-water Citadel must start with 0 waterTonsStart');

    // 2. Recall the found_outpost march immediately
    const recallRes = await fetch(`${baseUrl}/api/realm/marches/recall`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ marchId: foundJson.march.march_id }),
    });
    assert.equal(recallRes.status, 200);

    // 3. First state poll settles m_partial_starve (20h starved -> 8 survivors out of 20!) AND advances recalled found_outpost after its return ETA
    const foundRow = db.marches.find((m) => m.march_id === foundJson.march.march_id);
    currentNowMs = Math.max(baseNowMs + 60_000, Date.parse(foundRow.eta_at) + 60_000);
    const stRes = await fetch(`${baseUrl}/api/realm/state`, { headers });
    assert.equal(stRes.status, 200);

    // CRITICAL-1 Recall check: 0-food/0-water Citadel MUST stay strictly 0 food & 0 water after found_outpost recall!
    assert.equal(db.citadels[0].food_stock, 0, 'Recalling found_outpost from 0-food Citadel must NOT mint food');
    assert.equal(db.citadels[0].water_stock, 0, 'Recalling found_outpost from 0-water Citadel must NOT mint water');
    assert.equal(db.armyUnits.find((a) => a.unit_type === 'worker').count, 20, 'Recalled founding workers restored cleanly');

    // HIGH-4 Partial starvation check: returning march has ONLY 8 survivors (NOT 20!), and Citadel lost 12 infantry (20 -> 8)!
    const partialM = db.marches.find((m) => m.march_id === 'm_partial_starve');
    assert.equal(partialM.status, 'returning');
    assert.equal(partialM.units_json.totalUnits, 8, 'Partially starved standard march must return ONLY 8 surviving infantry');
    assert.equal(db.armyUnits.find((a) => a.unit_type === 'infantry').count, 8, '12 starved Citadel infantry must be deducted (20 -> 8)');
  } finally {
    server.close();
  }
});
