import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { buildWave3Sql } from '../../scripts/migrate_v2_2_wave3.mjs';
import { buildWave4Sql } from '../../scripts/migrate_v2_2_wave4.mjs';
import {
  parseSchemaMetaFromSql,
  computeTopologicalTableOrder,
  buildSyncSchemaSql,
} from '../../scripts/migrate_v2_2_sync_triggers.mjs';
import { verifyWikiManifestParity } from '../../scripts/sync_discord_and_wiki.mjs';
import {
  buildCaucaV22Command,
  buildQuanliV22Command,
  buildTopV22Command,
  assertStrictBotGhostGraph,
} from '../../scripts/deploy_v2_2_wave4_botghost.mjs';
import {
  AVATAR_FRAMES,
  AVATAR_FRAME_BY_ID,
  ALL_CONSUMABLE_BY_ID,
  SPECIAL_CONSUMABLES,
  FUYUMI_USER_ID,
  NHIEM_NHIEM_BOT_ID,
} from '../../src/data/catalog.js';
import {
  FISHING_DAILY_CASTS,
  FISHING_DAILY_TRAPS,
  FISHING_MARKET_DAILY_LT_HARD_CAP,
  AQUARIUM_MAX_SLOTS,
  FISHING_GROUNDS,
  FISHING_RODS,
  FISHING_ROD_BY_TIER,
  FISHING_BAITS,
  FISH_CATALOG,
  FISH_BY_ID,
  SEA_BOSSES,
  TIEN_TRU_DISHES,
  isFishingGoldenHour,
  getFishingGoldenHourInfo,
  computeAquariumBuffs,
} from '../../src/data/v22FishingCatalog.js';
import {
  __resetQuanliTestStore,
  __getQuanliTestState,
  startQuanliActiveShift,
  resolveQuanliActiveShift,
  activateQuanliSeaSupplyBox,
  simulateShopWindowDeterministic,
} from '../../src/services/quanliService.js';
import {
  getFishingHub,
  getFishingRecords,
  selectFishingGear,
  castFishingLine,
  reelFishingLine,
  fightSeaBoss,
  compileUserActivePetForSeaBoss,
  manageFishTraps,
  sellFishMarket,
  fishingShopAction,
  cookTienTruDish,
  giftFishToPet,
  manageAquarium,
} from '../../src/services/fishingService.js';
import { getServerLeaderboard, clearLeaderboardCache } from '../../src/services/leaderboardService.js';
import { getWikiMeSnapshot } from '../../src/services/wikiMeService.js';
import { markUserAckedInCache, clearUpdateGateCache } from '../../src/services/updateGateService.js';
import { useConsumableItem } from '../../src/services/useService.js';
import {
  __setLuckTestStore,
  getEffectiveLuckAndFortune,
} from '../../src/services/luckAndFortuneService.js';
import {
  resetMemoryExpStore,
  grantChatExp,
  getUserExpBoostSummary,
} from '../../src/services/expService.js';
import { ALCHEMY_RECIPES } from '../../src/data/v161AlchemyCatalog.js';
import {
  ALCHEMY_FISH_PEARL_BONUS_PCT,
  computeAlchemyQualityChances,
  __resetAlchemyTestStore,
  __getAlchemyTestUser,
  startBrew,
  harvestBatch,
} from '../../src/services/alchemyService.js';
import {
  EXPLORER_FOOD_EFFECTS,
  computeExplorerSurvival,
} from '../../src/services/explorerService.js';
import {
  __setSpiritVeinTestStore,
  reduceUserVeinFatiguePct,
} from '../../src/services/spiritVeinService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');
const WIKI_DIR = path.join(ROOT, 'sumi-wiki');
const DATA_DIR = path.join(WIKI_DIR, 'data');

/**
 * Minimal stateful in-memory Supabase client (omits .rpc() so atomicLedger uses clean table fallback).
 */
function createMockFishingSupabase(initialTables = {}) {
  const tables = new Map();
  for (const [tName, rows] of Object.entries(initialTables)) {
    tables.set(tName, (rows || []).map((r) => structuredClone(r)));
  }
  const getTable = (tName) => {
    if (!tables.has(tName)) tables.set(tName, []);
    return tables.get(tName);
  };

  class QueryBuilder {
    constructor(tableName) {
      this.tableName = tableName;
      this.op = 'select';
      this.payload = null;
      this.upsertOpts = null;
      this.filters = [];
      this.orders = [];
      this.limitCount = null;
    }
    select() {
      return this;
    }
    insert(rowOrRows) {
      this.op = 'insert';
      this.payload = rowOrRows;
      return this;
    }
    update(patch) {
      this.op = 'update';
      this.payload = patch;
      return this;
    }
    upsert(rowOrRows, opts = {}) {
      this.op = 'upsert';
      this.payload = rowOrRows;
      this.upsertOpts = opts;
      return this;
    }
    delete() {
      this.op = 'delete';
      return this;
    }
    eq(col, val) {
      this.filters.push((r) => String(r?.[col] ?? '') === String(val ?? ''));
      return this;
    }
    neq(col, val) {
      this.filters.push((r) => String(r?.[col] ?? '') !== String(val ?? ''));
      return this;
    }
    not(col, op, val) {
      if (op === 'is' && val === null) {
        this.filters.push((r) => r?.[col] !== null && r?.[col] !== undefined);
      } else if (op === 'in') {
        const rawList = Array.isArray(val)
          ? val.map(String)
          : String(val || '')
              .replace(/^\(|\)$/g, '')
              .split(',')
              .map((s) => s.trim().replace(/^['"]|['"]$/g, ''))
              .filter(Boolean);
        const set = new Set(rawList);
        this.filters.push((r) => !set.has(String(r?.[col] ?? '')));
      }
      return this;
    }
    in(col, vals = []) {
      const set = new Set((vals || []).map((v) => String(v)));
      this.filters.push((r) => set.has(String(r?.[col] ?? '')));
      return this;
    }
    gte(col, val) {
      this.filters.push((r) => Number(r?.[col] ?? 0) >= Number(val));
      return this;
    }
    order(col, { ascending = true } = {}) {
      this.orders.push({ col, ascending });
      return this;
    }
    limit(n) {
      this.limitCount = Number(n);
      return this;
    }
    _exec() {
      const rows = getTable(this.tableName);
      if (this.op === 'insert') {
        const list = Array.isArray(this.payload) ? this.payload : [this.payload];
        const inserted = list.map((x) => structuredClone(x));
        rows.push(...inserted);
        return { data: inserted.map((x) => structuredClone(x)), error: null };
      }
      if (this.op === 'upsert') {
        const list = Array.isArray(this.payload) ? this.payload : [this.payload];
        const conflictCols = String(this.upsertOpts?.onConflict || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        const out = [];
        for (const item of list) {
          const copy = structuredClone(item);
          let existingIdx = -1;
          if (conflictCols.length > 0) {
            existingIdx = rows.findIndex((r) =>
              conflictCols.every((c) => String(r?.[c] ?? '') === String(copy?.[c] ?? '')),
            );
          }
          if (existingIdx >= 0) {
            rows[existingIdx] = { ...rows[existingIdx], ...copy };
            out.push(structuredClone(rows[existingIdx]));
          } else {
            rows.push(copy);
            out.push(structuredClone(copy));
          }
        }
        return { data: out, error: null };
      }
      if (this.op === 'update') {
        const matched = [];
        for (let i = 0; i < rows.length; i += 1) {
          if (this.filters.every((fn) => fn(rows[i]))) {
            rows[i] = { ...rows[i], ...structuredClone(this.payload) };
            matched.push(structuredClone(rows[i]));
          }
        }
        return { data: matched, error: null };
      }
      if (this.op === 'delete') {
        const kept = [];
        const removed = [];
        for (const r of rows) {
          if (this.filters.every((fn) => fn(r))) removed.push(r);
          else kept.push(r);
        }
        tables.set(this.tableName, kept);
        return { data: removed, error: null };
      }

      let res = rows.filter((r) => this.filters.every((fn) => fn(r))).map((r) => structuredClone(r));
      for (let i = this.orders.length - 1; i >= 0; i -= 1) {
        const { col, ascending } = this.orders[i];
        res.sort((a, b) => {
          const va = a?.[col];
          const vb = b?.[col];
          if (va === vb) return 0;
          if (typeof va === 'number' && typeof vb === 'number') {
            return ascending ? va - vb : vb - va;
          }
          return ascending
            ? String(va ?? '').localeCompare(String(vb ?? ''))
            : String(vb ?? '').localeCompare(String(va ?? ''));
        });
      }
      if (this.limitCount !== null) {
        res = res.slice(0, this.limitCount);
      }
      return { data: res, error: null };
    }
    async maybeSingle() {
      const { data, error } = this._exec();
      return { data: data?.[0] ?? null, error };
    }
    async single() {
      const { data, error } = this._exec();
      if (!data?.length) return { data: null, error: { message: 'Row not found' } };
      return { data: data[0], error };
    }
    then(resolve, reject) {
      return Promise.resolve(this._exec()).then(resolve, reject);
    }
  }

  return {
    tables,
    from(tableName) {
      return new QueryBuilder(tableName);
    },
  };
}

test('1. Wave 4 SQL DDL (buildWave4Sql) defines all fishing tables, PKs/FKs, indexes, and /quanli Active Shift columns', () => {
  const sql = buildWave4Sql();
  assert.match(sql, /CREATE TABLE IF NOT EXISTS (?:public\.)?user_fishing_profiles/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS (?:public\.)?user_fish_dex/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS (?:public\.)?server_fish_records/i);
  assert.match(sql, /PRIMARY KEY\s*\(\s*user_id\s*,\s*fish_id\s*\)/i);
  assert.match(sql, /REFERENCES (?:public\.)?users\(user_id\)\s+ON DELETE CASCADE/i);

  for (const col of [
    'active_shifts_date',
    'active_shifts_used',
    'free_promo_date',
    'last_shift_at',
    'active_shift_nonce_json',
    'active_boost_until',
    'active_boost_lt_pct',
    'active_promo_until',
    'active_boost_visitors_pct',
    'active_boost_vip_pct',
    'active_guestbook_2x_until',
    'sea_supply_until',
  ]) {
    assert.ok(sql.includes(col), `Missing column ${col} in buildWave4Sql()`);
  }
});

test('2. Wave 4 Catalog (7 Grounds, 40 Fish, 6 Rods, 4 Baits, 6 Sea Bosses, 5 Dishes, 157 Frames) & R2 Manifest Parity', () => {
  assert.equal(FISHING_GROUNDS.length, 7);
  assert.equal(FISHING_RODS.length, 6);
  assert.equal(FISHING_BAITS.length, 4);
  assert.equal(FISH_CATALOG.length, 40);
  assert.equal(SEA_BOSSES.length, 6);
  assert.equal(TIEN_TRU_DISHES.length, 5);
  assert.equal(AVATAR_FRAMES.length, 157);
  assert.ok(AVATAR_FRAME_BY_ID.frame_hai_vuong_thuy_dieu, 'Missing frame_hai_vuong_thuy_dieu in catalog');

  const residentFish = FISH_CATALOG.filter((f) => !f.is_seasonal);
  const seasonalFish = FISH_CATALOG.filter((f) => f.is_seasonal);
  assert.equal(residentFish.length, 28, 'Expected 28 resident fish (4 per ground)');
  assert.equal(seasonalFish.length, 12, 'Expected 12 seasonal fish (3 per season)');

  for (const dish of TIEN_TRU_DISHES) {
    assert.ok(ALL_CONSUMABLE_BY_ID[dish.item_id], `Dish ${dish.item_id} must be registered in ALL_CONSUMABLE_BY_ID`);
  }

  const r2Manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'config', 'r2_manifest.json'), 'utf8'));
  for (const item of [...FISHING_RODS, ...FISHING_BAITS, ...FISH_CATALOG, ...SEA_BOSSES, ...TIEN_TRU_DISHES]) {
    assert.ok(r2Manifest[item.file], `Missing R2 manifest entry for ${item.file}`);
  }
  assert.ok(r2Manifest['assets/cdn_webp/banner_fishing_sanctuary.webp']);
  assert.ok(r2Manifest['assets/frames/frame_hai_vuong_thuy_dieu.png']);
  assert.ok(r2Manifest['assets/cdn_webp/ql_shift_chef.webp']);
  assert.ok(r2Manifest['assets/cdn_webp/ql_shift_vip_tea.webp']);
  assert.ok(r2Manifest['assets/cdn_webp/ql_shift_festival_drum.webp']);

  const parity = verifyWikiManifestParity(r2Manifest);
  assert.equal(parity.ok, true, `Wiki R2 parity failed: ${JSON.stringify(parity.mismatches.slice(0, 5))}`);

  const catRaw = fs.readFileSync(path.join(ROOT, 'src', 'data', 'v22FishingCatalog.js'), 'utf8');
  assert.equal(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(catRaw), false, 'Unicode emoji detected in v22FishingCatalog.js');
});

test('3. /quanli Active Shifts: 6/day cap, 30m CD, pre-rolled nonce anti-reload, Fresh Fish 1.5x, 15 farm_essence 2nd promo & deterministic shop boosts', async (t) => {
  t.after(() => __resetQuanliTestStore(null));

  const uid = '111111111111111111';
  const baseNow = new Date('2026-12-07T02:00:00.000Z'); // 09:00 UTC+7 Monday

  __resetQuanliTestStore({
    [uid]: {
      level: 60,
      linh_thach: 10000,
      farm_essence: 20,
      pets: [
        { pet_id: 2001, pet_type: 'cuu_vi_hong_ho', pet_name: 'Cửu Vĩ', level: 80, star: 9, is_active: true, is_evolved: true },
        { pet_id: 2002, pet_type: 'bach_de_kiem_ho_quan', pet_name: 'Bạch Đế', level: 50, star: 5, is_active: false },
      ],
      shops: [
        { shop_id: 1, slot_index: 1, shop_type: 'seafood_sushi', eff_level: 6, rep_level: 6, cap_level: 6, last_settled_at: baseNow.toISOString() },
      ],
      staff: [{ shop_id: 1, slot_pos: 1, pet_id: 2002 }],
      inventory: { dish_tien_ngu_supply_box: 1 },
      fish_bag: { fish_p1_nguyet_ly: { qty: 2, golden_qty: 0, best_weight_kg: 2.5 } },
    },
  });

  // A. Pre-rolled nonce anti-reload: calling start twice returns identical scenario & nonce
  const s1 = await startQuanliActiveShift(uid, 'chef', { now: baseNow, rng: () => 0.25 });
  assert.equal(s1.success, true);
  assert.equal(s1.step, 'choose');
  assert.ok(s1.nonce);

  const s1Reload = await startQuanliActiveShift(uid, 'chef', { now: new Date(baseNow.getTime() + 5000), rng: () => 0.99 });
  assert.equal(s1Reload.nonce, s1.nonce, 'Reloading shift start within 10m must NOT re-roll nonce/scenario');
  assert.equal(s1Reload.scenario_id, s1.scenario_id);

  // Wrong nonce rejected
  const badNonce = await resolveQuanliActiveShift(uid, 0, { now: baseNow, nonce: 'wrong_nonce_123' });
  assert.equal(badNonce.success, false);
  assert.equal(badNonce.error, 'INVALID_SHIFT_NONCE');

  // Find correct choice via deterministic rng (rng=0.25 -> correctIdx = Math.floor(0.25 * 3) = 0, or inspect result)
  // Let's resolve with Fresh Fish 1.5x!
  const r1 = await resolveQuanliActiveShift(uid, 0, {
    now: baseNow,
    nonce: s1.nonce,
    useFreshFish: true,
  });
  assert.equal(r1.success, true);
  assert.equal(r1.shifts_used, 1);
  assert.equal(r1.used_fresh_fish, true);
  if (r1.is_correct) {
    assert.ok(r1.reward_lt >= 225, `Expected 1.5x Fresh Fish chef reward >= 225 LT, got ${r1.reward_lt}`);
    assert.ok(r1.active_boost_until);
  }

  // B. 30-minute cooldown enforced right after shift #1
  const tooEarly = await startQuanliActiveShift(uid, 'vip', { now: new Date(baseNow.getTime() + 10 * 60000) });
  assert.equal(tooEarly.success, false);
  assert.equal(tooEarly.error, 'SHIFT_COOLDOWN_ACTIVE');

  // C. Shift #2 (31m later): Festival Promo #1 is FREE
  const t2 = new Date(baseNow.getTime() + 31 * 60000);
  const promo1 = await startQuanliActiveShift(uid, 'festival', { now: t2 });
  assert.equal(promo1.success, true);
  assert.equal(promo1.free_promo_used, true);
  assert.equal(promo1.cost_essence, 0);
  assert.equal(promo1.farm_essence, 20);
  assert.equal(promo1.shifts_used, 2);

  // D. Shift #3 (62m later): Festival Promo #2 costs 15 farm_essence (20 -> 5)
  const t3 = new Date(baseNow.getTime() + 62 * 60000);
  const promo2 = await startQuanliActiveShift(uid, 'festival', { now: t3 });
  assert.equal(promo2.success, true);
  assert.equal(promo2.free_promo_used, false);
  assert.equal(promo2.cost_essence, 15);
  assert.equal(promo2.farm_essence, 5);
  assert.equal(promo2.shifts_used, 3);

  // E. Shift #4 attempt with Festival Promo #3 when farm_essence = 5 (< 15) -> INSUFFICIENT_ESSENCE
  const t4 = new Date(baseNow.getTime() + 93 * 60000);
  const promoNoEss = await startQuanliActiveShift(uid, 'festival', { now: t4 });
  assert.equal(promoNoEss.success, false);
  assert.equal(promoNoEss.error, 'INSUFFICIENT_ESSENCE');

  // Complete shifts #4, #5, #6 via VIP shifts spaced 31m apart
  for (let idx = 4; idx <= 6; idx += 1) {
    const tShift = new Date(baseNow.getTime() + (idx * 31) * 60000);
    const vipStart = await startQuanliActiveShift(uid, 'vip', { now: tShift, rng: () => 0.1 });
    assert.equal(vipStart.success, true);
    const vipRes = await resolveQuanliActiveShift(uid, 0, { now: tShift, nonce: vipStart.nonce });
    assert.equal(vipRes.success, true);
    assert.equal(vipRes.shifts_used, idx);
  }

  // F. Shift #7 on same day blocked by 6/day hard cap!
  const t7 = new Date(baseNow.getTime() + 250 * 60000);
  const capBlocked = await startQuanliActiveShift(uid, 'chef', { now: t7 });
  assert.equal(capBlocked.success, false);
  assert.equal(capBlocked.error, 'DAILY_SHIFT_LIMIT_REACHED');

  // G. Sea Supply Box 24h + simulateShopWindowDeterministic boost verification
  const seaRes = await activateQuanliSeaSupplyBox(uid, { now: t7 });
  assert.equal(seaRes.success, true);
  assert.ok(seaRes.sea_supply_until);

  const testShop = {
    shop_id: 1,
    slot_index: 1,
    shop_type: 'seafood_sushi',
    eff_level: 6,
    rep_level: 6,
    cap_level: 6,
    condition_pct: 100,
    last_settled_at: baseNow.toISOString(),
  };
  const simEnd = new Date(baseNow.getTime() + 2 * 3600000);
  const shopCfg = { vipDailyCapPct: 20, realVisitDivisor: 10 };
  const baseSim = simulateShopWindowDeterministic(testShop, {
    userId: uid,
    now: simEnd,
    activePet: { pet_type: 'cuu_vi_hong_ho', rarity_key: 'mythic', is_evolved: true },
    shopCfg,
    profile: {},
    aquariumBuffs: { seafoodShopPct: 0 },
  });
  const boostedSim = simulateShopWindowDeterministic(testShop, {
    userId: uid,
    now: simEnd,
    activePet: { pet_type: 'cuu_vi_hong_ho', rarity_key: 'mythic', is_evolved: true },
    shopCfg,
    profile: {
      active_boost_until: new Date(simEnd.getTime() + 3600000).toISOString(),
      active_boost_lt_pct: 30,
      active_promo_until: new Date(simEnd.getTime() + 3600000).toISOString(),
      active_boost_visitors_pct: 35,
      active_boost_vip_pct: 10,
      sea_supply_until: new Date(simEnd.getTime() + 3600000).toISOString(),
    },
    aquariumBuffs: { seafoodShopPct: 6 },
  });
  assert.ok(boostedSim.delta_lt > baseSim.delta_lt, `Expected boosted LT (${boostedSim.delta_lt}) > base LT (${baseSim.delta_lt})`);
  assert.ok(boostedSim.delta_visits >= baseSim.delta_visits);
});

test('4. /cauca 2-Step Cast/Reel, Golden Hours (11h/17h/21h UTC+7), Pet Rescue, and Ngư Lung 6h Traps', async () => {
  // Golden Hour checks: 11:30 UTC+7 = 04:30 UTC; 14:00 UTC+7 = 07:00 UTC
  assert.equal(isFishingGoldenHour(new Date('2026-12-07T04:30:00.000Z')), true);
  assert.equal(isFishingGoldenHour(new Date('2026-12-07T10:15:00.000Z')), true); // 17:15 UTC+7
  assert.equal(isFishingGoldenHour(new Date('2026-12-07T14:05:00.000Z')), true); // 21:05 UTC+7
  assert.equal(isFishingGoldenHour(new Date('2026-12-07T07:00:00.000Z')), false); // 14:00 UTC+7
  const gInfo = getFishingGoldenHourInfo(new Date('2026-12-07T04:20:00.000Z'));
  assert.equal(gInfo.isActive, true);
  assert.equal(gInfo.weightBonusPct, 15);
  assert.equal(gInfo.bossChanceMult, 1.5);

  const uid = '222222222222222222';
  const now = new Date('2026-12-07T04:20:00.000Z'); // Golden hour!
  const mockDb = createMockFishingSupabase({
    users: [{ user_id: uid, username: 'NguThu', level: 25, linh_thach: 500, farm_essence: 100 }],
    user_pets: [{
      pet_id: 3001,
      user_id: uid,
      pet_type: 'thuong_hai_long_nu',
      pet_name: 'Thương Hải Long Nữ',
      element: 'Thủy',
      rarity_key: 'unique_supreme',
      is_active: true,
      status: 'ready',
      level: 50,
      star: 8,
      affection_points: 7000,
      affection_tier: 7,
    }],
  });

  // Gear gate: Lv.25 cannot enter ground_7 (Lv.100, Rod 5)
  const lockedGear = await selectFishingGear(uid, { groundId: 'ground_7' }, { supabase: mockDb, now });
  assert.equal(lockedGear.success, false);
  assert.equal(lockedGear.error, 'GROUND_LEVEL_LOCKED');

  // Valid gear: Lv.25 can enter ground_2 (Lv.20, Rod 1)
  const okGear = await selectFishingGear(uid, { groundId: 'ground_2' }, { supabase: mockDb, now });
  assert.equal(okGear.success, true);
  assert.equal(okGear.selected_ground_id, 'ground_2');

  // Cast #1 (rng = 0.90 avoids 4.5% boss roll, picks honest cue)
  const cast1 = await castFishingLine(uid, { supabase: mockDb, now, rng: () => 0.5 });
  assert.equal(cast1.success, true);
  assert.equal(cast1.boss_encounter, false);
  assert.ok(cast1.cast_nonce);

  // Wrong castNonce rejected without consuming active cast? Wait: let's check INVALID_CAST_NONCE!
  const badReel = await reelFishingLine(uid, { action: 'pull_hard', castNonce: 'wrong_nonce' }, { supabase: mockDb, now });
  assert.equal(badReel.success, false);
  assert.equal(badReel.error, 'INVALID_CAST_NONCE');

  // Read true_tension from mockDb to test exact match first
  const storedCast1 = mockDb.tables.get('user_fishing_profiles')[0].active_cast_json;
  const reelMatch = await reelFishingLine(
    uid,
    { action: storedCast1.true_tension, castNonce: cast1.cast_nonce },
    { supabase: mockDb, now, rng: () => 0.05 },
  );
  assert.equal(reelMatch.success, true);
  assert.equal(reelMatch.caught, true);
  assert.equal(reelMatch.matched_tension, true);
  assert.equal(reelMatch.is_new_dex, true);

  // Replaying same cast_nonce immediately fails with NO_ACTIVE_CAST
  const replay = await reelFishingLine(
    uid,
    { action: storedCast1.true_tension, castNonce: cast1.cast_nonce },
    { supabase: mockDb, now },
  );
  assert.equal(replay.success, false);
  assert.equal(replay.error, 'NO_ACTIVE_CAST');

  // Cast #2 -> intentionally pick WRONG tension with low rng (0.10) so slip triggers AND Water/Tier-7 Pet rescues!
  const cast2 = await castFishingLine(uid, { supabase: mockDb, now, rng: () => 0.6 });
  const storedCast2 = mockDb.tables.get('user_fishing_profiles')[0].active_cast_json;
  const wrongAction = ['pull_hard', 'slack_line', 'steady_reel'].find((a) => a !== storedCast2.true_tension);
  const rescuedReel = await reelFishingLine(
    uid,
    { action: wrongAction, castNonce: cast2.cast_nonce },
    { supabase: mockDb, now, rng: () => 0.10 },
  );
  assert.equal(rescuedReel.success, true);
  assert.equal(rescuedReel.caught, true);
  assert.equal(rescuedReel.pet_rescued, true);
  assert.equal(rescuedReel.rescuing_pet_name, 'Thương Hải Long Nữ');

  // Ngư Lung 6h Traps: place 2 traps, block 3rd, claim after 6h
  const tp1 = await manageFishTraps(uid, { mode: 'place' }, { supabase: mockDb, now });
  assert.equal(tp1.success, true);
  const tp2 = await manageFishTraps(uid, { mode: 'place' }, { supabase: mockDb, now });
  assert.equal(tp2.success, true);
  const tp3 = await manageFishTraps(uid, { mode: 'place' }, { supabase: mockDb, now });
  assert.equal(tp3.success, false);
  assert.equal(tp3.error, 'DAILY_TRAP_LIMIT_REACHED');

  const earlyClaim = await manageFishTraps(uid, { mode: 'claim' }, { supabase: mockDb, now: new Date(now.getTime() + 3600000) });
  assert.equal(earlyClaim.success, false);
  assert.equal(earlyClaim.error, 'NO_READY_TRAPS');

  const readyClaim = await manageFishTraps(
    uid,
    { mode: 'claim' },
    { supabase: mockDb, now: new Date(now.getTime() + 6 * 3600000 + 1000), rng: () => 0.4 },
  );
  assert.equal(readyClaim.success, true);
  assert.equal(readyClaim.claimed_traps, 2);
  assert.ok(readyClaim.caught_fish.length >= 4);
});

test('5. /cauca Sea Boss: 100% Safe Defeat (0 injury / 0 discontent) & Victory Drops (0.6% Reset Card + 2.5% Frame)', async () => {
  const now = new Date('2026-12-07T05:00:00.000Z');

  // Case A: Weak Lv.1 Pet loses against Sea Boss -> 100% Safe Defeat!
  const weakUid = '333333333333333333';
  const weakDb = createMockFishingSupabase({
    users: [{ user_id: weakUid, username: 'TanThu', level: 25, linh_thach: 100 }],
    user_pets: [{
      pet_id: 4001,
      user_id: weakUid,
      pet_type: 'hoa_thach_nham_nham',
      pet_name: 'Nham Nham',
      element: 'Thổ',
      rarity_key: 'common',
      is_active: true,
      status: 'ready',
      discontent: 0,
      level: 1,
      star: 1,
      base_atk: 20,
      base_def: 20,
      base_spd: 10,
      base_hp: 150,
    }],
    user_fishing_profiles: [{
      user_id: weakUid,
      rod_tier: 1,
      selected_ground_id: 'ground_2',
      selected_bait_id: 'bait_linh_thao',
      ngu_phu: 0,
      sea_boss_scales: 0,
      pending_boss_json: {
        boss_id: 'sea_boss_1_bich_thuy_giao_co',
        boss_name: 'Bích Thủy Giao Cơ',
        ground_id: 'ground_2',
      },
    }],
  });

  const loseRes = await fightSeaBoss(weakUid, { supabase: weakDb, now, seed: 42, preRender: false });
  assert.equal(loseRes.success, true);
  assert.equal(loseRes.won, false);
  assert.equal(loseRes.pet_safe, true);
  assert.equal(loseRes.ngu_phu_gained, 8);
  const weakPetAfter = weakDb.tables.get('user_pets')[0];
  assert.equal(weakPetAfter.status, 'ready', 'Defeated pet must NOT become injured');
  assert.equal(weakPetAfter.discontent, 0, 'Defeated pet must NOT gain discontent');

  // Case B: Endgame Pet defeats Sea Boss + rng hits 0.6% Reset Card & 2.5% Frame!
  const strongUid = '444444444444444444';
  const strongDb = createMockFishingSupabase({
    users: [{ user_id: strongUid, username: 'DaiNang', level: 100, linh_thach: 50000 }],
    user_pets: [{
      pet_id: 4002,
      user_id: strongUid,
      pet_type: 'cuu_vi_hong_ho',
      pet_name: 'Cửu Vĩ Hồng Hồ',
      element: 'Hỗn Độn',
      rarity_key: 'supreme',
      is_active: true,
      is_evolved: true,
      status: 'ready',
      level: 100,
      star: 10,
      base_atk: 50000,
      base_def: 50000,
      base_spd: 5000,
      base_hp: 500000,
    }],
    user_fishing_profiles: [{
      user_id: strongUid,
      rod_tier: 5,
      selected_ground_id: 'ground_2',
      selected_bait_id: 'bait_huyet_long',
      ngu_phu: 100,
      sea_boss_scales: 5,
      pending_boss_json: {
        boss_id: 'sea_boss_1_bich_thuy_giao_co',
        boss_name: 'Bích Thủy Giao Cơ',
        ground_id: 'ground_2',
      },
    }],
  });

  // rng = 0.001 (< 0.006 reset card AND < 0.025 frame_hai_vuong_thuy_dieu)
  const winRes = await fightSeaBoss(strongUid, {
    supabase: strongDb,
    now,
    seed: 7,
    preRender: false,
    rng: () => 0.001,
  });
  assert.equal(winRes.success, true);
  assert.equal(winRes.won, true);
  assert.equal(winRes.dropped_reset_card, true);
  assert.equal(winRes.dropped_frame, true);
  assert.equal(winRes.frame_id, 'frame_hai_vuong_thuy_dieu');
  assert.equal(winRes.sea_boss_scales, 6);
  const ownedFrames = strongDb.tables.get('user_frames') || [];
  assert.equal(ownedFrames.some((f) => f.frame_id === 'frame_hai_vuong_thuy_dieu'), true);
});

test('6. /cauca Market 1,200 LT/day POST-BUFF HARD CAP + Ngư Phù Overflow + Rod T6 + 5 Tiên Trù Dishes + 6-Slot Aquarium (+6% cap, 0% PvP)', async () => {
  const uid = '555555555555555555';
  const now = new Date('2026-12-07T08:00:00.000Z');

  // Seed user with Tier 10 Bond Pet (+50% All-Source LT bonus) and a large bag of mythic/sovereign fish
  const distinctFishIds = FISH_CATALOG.slice(0, 7).map((f) => f.fish_id);
  const initialBag = {
    fish_p7_thai_co_con_bang_au: { qty: 10, golden_qty: 2, best_weight_kg: 88.8 },
    fish_p4_uc_nien_hai_sam: { qty: 3, golden_qty: 0, best_weight_kg: 12.4 },
    fish_p5_cuu_thien_loi_long_ngu: { qty: 4, golden_qty: 0, best_weight_kg: 25.0 },
  };
  for (const fid of distinctFishIds) {
    initialBag[fid] = { qty: 3, golden_qty: 0, best_weight_kg: 3.0 };
  }

  const mockDb = createMockFishingSupabase({
    users: [{ user_id: uid, username: 'HaiVuong', level: 100, linh_thach: 1000, farm_essence: 200 }],
    user_pets: [{
      pet_id: 5001,
      user_id: uid,
      pet_type: 'cuu_vi_hong_ho',
      pet_name: 'Cửu Vĩ',
      element: 'Hỗn Độn',
      rarity_key: 'supreme',
      is_evolved: true,
      is_active: true,
      status: 'ready',
      level: 100,
      star: 10,
      affection_points: 12000,
      affection_tier: 10,
    }],
    user_fishing_profiles: [{
      user_id: uid,
      rod_tier: 5,
      selected_ground_id: 'ground_7',
      selected_bait_id: 'bait_linh_thao',
      ngu_phu: 3000,
      sea_boss_scales: 6,
      fish_bag_json: initialBag,
      aquarium_slots_json: [],
    }],
  });

  // A. Place 6 distinct species in Aquarium -> +6% EXP / +6% Luck / +6% Seafood Shop, 0% PvP
  for (let i = 0; i < 6; i += 1) {
    const aqRes = await manageAquarium(uid, { action: 'place', fishId: distinctFishIds[i] }, { supabase: mockDb, now });
    assert.equal(aqRes.success, true);
  }
  const dupAq = await manageAquarium(uid, { action: 'place', fishId: distinctFishIds[0], slotIndex: 2 }, { supabase: mockDb, now });
  assert.equal(dupAq.success, false);
  assert.equal(dupAq.error, 'DUPLICATE_AQUARIUM_SPECIES');

  const seventhAq = await manageAquarium(uid, { action: 'place', fishId: distinctFishIds[6] }, { supabase: mockDb, now });
  assert.equal(seventhAq.success, false);
  assert.equal(seventhAq.error, 'AQUARIUM_FULL');

  const clampedBuffs = computeAquariumBuffs(FISH_CATALOG.slice(0, 10).map((f) => f.fish_id));
  assert.deepEqual(clampedBuffs, { activeSlots: 6, expPct: 6, luckPct: 6, seafoodShopPct: 6 });

  const hubSnap = await getFishingHub(uid, { supabase: mockDb, now });
  assert.equal(hubSnap.aquarium_buffs.exp_pct, 6);
  assert.equal(hubSnap.aquarium_buffs.luck_pct, 6);
  assert.equal(hubSnap.aquarium_buffs.seafood_shop_pct, 6);
  assert.equal(hubSnap.aquarium_buffs.pvp_stat_pct, 0);

  // B. Cook all 5 Tiên Trù Dishes!
  for (const dish of TIEN_TRU_DISHES) {
    const cookRes = await cookTienTruDish(uid, { dishId: dish.dish_id }, { supabase: mockDb, now });
    assert.equal(cookRes.success, true, `Failed cooking ${dish.dish_id}: ${cookRes.error}`);
    assert.equal(cookRes.new_inventory_qty, 1);
  }

  // C. Upgrade Rod Tier 5 -> Tier 6 (consumes 2,600 Ngư Phù + 6 Vảy Hải Vương)
  const rod6 = await fishingShopAction(uid, { action: 'upgrade_rod' }, { supabase: mockDb, now });
  assert.equal(rod6.success, true);
  assert.equal(rod6.rod_tier, 6);
  assert.equal(rod6.sea_boss_scales, 0);

  // D. Buy Huyết Long bait 2/day limit check
  const b1 = await fishingShopAction(uid, { action: 'buy_bait', targetId: 'bait_huyet_long', qty: 2 }, { supabase: mockDb, now });
  assert.equal(b1.success, true);
  const bOver = await fishingShopAction(uid, { action: 'buy_bait', targetId: 'bait_huyet_long', qty: 1 }, { supabase: mockDb, now });
  assert.equal(bOver.success, false);
  assert.equal(bOver.error, 'DAILY_BAIT_LIMIT_REACHED');

  // E. Market Sell All -> POST-BUFF 1,200 LT/day HARD CAP + Ngư Phù overflow + Aquarium protection!
  const sell1 = await sellFishMarket(uid, { sellAll: true }, { supabase: mockDb, now });
  assert.equal(sell1.success, true);
  assert.ok(sell1.boosted_lt > sell1.raw_base_lt, 'Bond LT bonus must be applied BEFORE capping');
  assert.ok(sell1.boosted_lt > FISHING_MARKET_DAILY_LT_HARD_CAP, 'Test batch must exceed 1,200 LT cap');
  assert.equal(sell1.lt_gained, FISHING_MARKET_DAILY_LT_HARD_CAP, 'Post-buff LT gained must clamp strictly at 1,200 LT');
  assert.equal(sell1.market_lt_today, FISHING_MARKET_DAILY_LT_HARD_CAP);
  assert.ok(sell1.ngu_phu_gained > 0, 'Overflow above 1,200 LT must convert into Ngư Phù');
  assert.equal(mockDb.tables.get('users')[0].linh_thach, 1000 + 1200);

  // Verify all 6 Aquarium species STILL have 1 reserved copy in fish_bag_json!
  const bagAfterSell = mockDb.tables.get('user_fishing_profiles')[0].fish_bag_json;
  for (let i = 0; i < 6; i += 1) {
    assert.equal(bagAfterSell[distinctFishIds[i]]?.qty, 1, `Aquarium fish ${distinctFishIds[i]} must be protected from sellAll`);
  }

  // Second sale on the same day after hitting 1,200 LT cap -> 0 LT, 100% Ngư Phù!
  bagAfterSell.fish_p7_thai_co_con_bang_au = { qty: 2, golden_qty: 0, best_weight_kg: 50 };
  const sell2 = await sellFishMarket(uid, { sellAll: true }, { supabase: mockDb, now });
  assert.equal(sell2.success, true);
  assert.equal(sell2.lt_gained, 0, 'Once at 1,200 LT daily cap, further sales must grant 0 LT');
  assert.equal(sell2.market_lt_today, 1200);
  assert.ok(sell2.ngu_phu_gained > 0);
  assert.equal(mockDb.tables.get('users')[0].linh_thach, 2200);
});

test('7. /top fishing Leaderboard & 100% Read-Only wikiMeService /cauca + /quanli Active Shifts snapshot', async () => {
  clearLeaderboardCache();
  const u1 = '666666666666666661';
  const u2 = '666666666666666662';
  const now = new Date('2026-12-07T04:15:00.000Z'); // Golden hour 11:15 UTC+7

  const mockDb = createMockFishingSupabase({
    users: [
      { user_id: u1, username: 'NguVuong_A', level: 85, linh_thach: 9000 },
      { user_id: u2, username: 'NguThu_B', level: 45, linh_thach: 3000 },
      { user_id: NHIEM_NHIEM_BOT_ID, username: 'Nhiễm Nhiễm', level: 999, linh_thach: 999999 },
    ],
    user_fishing_profiles: [
      {
        user_id: u1,
        rod_tier: 6,
        selected_ground_id: 'ground_7',
        selected_bait_id: 'bait_huyet_long',
        casts_date: '2026-12-07',
        casts_used: 9,
        traps_used: 1,
        market_lt_date: '2026-12-07',
        market_lt_today: 1200,
        ngu_phu: 880,
        sea_boss_scales: 4,
        total_catches: 120,
        total_boss_kills: 8,
        best_weight_kg: 96.5,
        active_traps_json: [{ slot: 1, ground_id: 'ground_7', ready_at: new Date(now.getTime() - 1000).toISOString() }],
        aquarium_slots_json: ['fish_p1_nguyet_ly', 'fish_p2_ngoc_dam_thien_quy', 'fish_p7_thai_co_con_bang_au'],
      },
      { user_id: u2, rod_tier: 3, total_catches: 45, total_boss_kills: 1, best_weight_kg: 22.4 },
      { user_id: NHIEM_NHIEM_BOT_ID, rod_tier: 6, total_catches: 9999, total_boss_kills: 999, best_weight_kg: 999.9 },
    ],
    user_fish_dex: [
      { user_id: u1, fish_id: 'fish_p1_nguyet_ly', catch_count: 10, best_weight_kg: 3.1 },
      { user_id: u1, fish_id: 'fish_p7_thai_co_con_bang_au', catch_count: 2, best_weight_kg: 96.5, has_golden: true },
    ],
    server_fish_records: [
      { fish_id: 'fish_p7_thai_co_con_bang_au', holder_user_id: u1, holder_name: 'NguVuong_A', record_weight_kg: 96.5, is_golden: true },
    ],
    user_quanli_profiles: [{
      user_id: u1,
      merchant_score: 500,
      active_shifts_date: '2026-12-07',
      active_shifts_used: 4,
      sea_supply_until: new Date(now.getTime() + 12 * 3600000).toISOString(),
    }],
  });

  const lb = await getServerLeaderboard('fishing', 10, { supabase: mockDb });
  assert.equal(lb.entries.length, 2, 'Bot ID must be excluded from /top fishing');
  assert.equal(lb.entries[0].user_id, u1);
  assert.equal(lb.entries[0].total_catches, 120);
  assert.match(lb.summary_leaderboard, /NguVuong_A/);
  assert.match(lb.summary_leaderboard, /96\.50 kg/);

  // Wrap mockDb in a strict read-only spy for getWikiMeSnapshot
  const readOnlyClient = {
    from(table) {
      const q = mockDb.from(table);
      for (const writeMethod of ['insert', 'update', 'upsert', 'delete']) {
        q[writeMethod] = () => {
          throw new Error(`FORBIDDEN_WRITE_IN_WIKI_ME: ${table}.${writeMethod}`);
        };
      }
      return q;
    },
    rpc() {
      throw new Error('FORBIDDEN_RPC_IN_WIKI_ME');
    },
  };

  const me = await getWikiMeSnapshot(
    u1,
    { id: u1, username: 'NguVuong_A' },
    { supabase: readOnlyClient, now },
  );
  assert.equal(me.ok, true);
  assert.equal(me.fishing.rod_tier, 6);
  assert.equal(me.fishing.casts_used, 9);
  assert.equal(me.fishing.market_lt_today, 1200);
  assert.equal(me.fishing.ngu_phu, 880);
  assert.equal(me.fishing.dex_owned, 2);
  assert.equal(me.fishing.dex_total, 40);
  assert.equal(me.fishing.aquarium.active_slots, 3);
  assert.equal(me.fishing.aquarium.buffs.exp_pct, 3);
  assert.equal(me.fishing.aquarium.buffs.pvp_stat_pct, 0);
  assert.equal(me.quanli.active_shifts.shifts_used, 4);
  assert.equal(me.quanli.active_shifts.seafood_supply_active, true);
  assert.equal(me.codex.index_stats.fish.owned, 2);
  assert.equal(me.codex.index_stats.fish.total, 40);
  assert.equal(me.codex.index_stats.frames.total, 157);
  assert.ok(me.alerts.some((a) => a.system === 'fishing'), 'Ready Ngư Lung trap must emit /me/ alert');
});

test('8. BotGhost Wave 4 Offline Validation: /cauca (< 250 els), /quanli Row 3 Active Shifts & /top fishing', () => {
  const cauca = buildCaucaV22Command();
  const { els: ccEls } = assertStrictBotGhostGraph(cauca, '/cauca');
  assert.ok(ccEls.length < 250, `Expected /cauca < 250 elements, got ${ccEls.length}`);
  const ccStr = JSON.stringify(ccEls);
  for (const token of [
    '/api/fishing/hub/',
    '/api/fishing/gear',
    '/api/fishing/cast',
    '/api/fishing/reel',
    '/api/fishing/boss-fight',
    '/api/fishing/traps',
    '/api/fishing/sell',
    '/api/fishing/shop',
    '/api/fishing/cook',
    '/api/fishing/aquarium',
    'pull_hard',
    'slack_line',
    'steady_reel',
    'Quyết Đấu Thuần Phục',
    'needs_update_ack',
  ]) {
    assert.ok(ccStr.includes(token), `Missing ${token} in /cauca BotGhost graph`);
  }
  assert.equal(ccEls.some((e) => e.id === 'cc_btn_web'), false, 'cc_btn_web must be removed in Ver 2.3 Track 3');
  assert.equal(ccStr.includes('https://wiki.thodong.com/cauca/'), false, 'https://wiki.thodong.com/cauca/ link button must be removed in Ver 2.3 Track 3');

  const quanli = buildQuanliV22Command();
  const { els: qlEls } = assertStrictBotGhostGraph(quanli, '/quanli');
  const qlStr = JSON.stringify(qlEls);
  for (const shiftId of ['ql_shift_chef', 'ql_shift_vip_tea', 'ql_shift_festival_drum']) {
    assert.ok(qlEls.some((e) => e.id === shiftId), `Missing Row 3 button ${shiftId} in /quanli`);
  }
  assert.ok(qlStr.includes('/api/quanli/shift/start'));
  assert.ok(qlStr.includes('/api/quanli/shift/resolve'));
  // Ensure 100% of existing /quanli Row 1 & Row 2 controls (except ql_btn_web removed in Ver 2.3 Track 3) are preserved
  for (const preserved of ['ql_sel_action', 'ql_btn_claim', 'ql_btn_unlock', 'ql_btn_vac', 'ql_btn_logs']) {
    assert.ok(qlEls.some((e) => e.id === preserved), `Preserved node ${preserved} missing in /quanli`);
  }
  assert.equal(qlEls.some((e) => e.id === 'ql_btn_web'), false, 'ql_btn_web must be removed in Ver 2.3 Track 3');
  assert.equal(qlStr.includes('https://wiki.thodong.com/quanli/'), false, 'https://wiki.thodong.com/quanli/ link button must be removed in Ver 2.3 Track 3');

  const top = buildTopV22Command();
  const { els: topEls } = assertStrictBotGhostGraph(top, '/top');
  const optNode = topEls.find((e) => e.type === 'option' && e.data?.data?.name === 'bang_xep_hang');
  assert.ok(optNode, 'Missing bang_xep_hang option on /top');
  assert.ok(optNode.data.data.choices.includes('fishing'), 'Missing fishing choice on /top');
  assert.ok(optNode.data.data.choices.includes('merchant'), 'Missing merchant choice on /top');

  // Verify /cauca embeds bind .response.description (zero .response.message outside cc_u update-ack helper), cc_bf1_msg & cc_bf2_msg are ephemeral, and /top has no update-ack gate
  const ccMainEmbeds = ccEls.filter((e) => e.data?.data?.type === 'advanced_message' && !String(e.id || '').startsWith('cc_u'));
  assert.equal(JSON.stringify(ccMainEmbeds).includes('.response.message'), false, '/cauca embeds must bind .response.description instead of .response.message');
  assert.ok(ccStr.includes('{cc_hub_res.response.description}'));
  assert.ok(ccStr.includes('{cc_reel_hard_res.response.description}'));
  for (const bfId of ['cc_bf1_msg', 'cc_bf2_msg']) {
    const bfNode = ccEls.find((e) => e.id === bfId);
    assert.ok(bfNode, `Missing ${bfId} node in /cauca`);
    assert.equal(bfNode.data.data.ephemeral, true, `${bfId} must set ephemeral: true`);
  }
  assert.equal(JSON.stringify(topEls).includes('needs_update_ack'), false, '/top must NOT include unnecessary attachUpdateAckBranch');
});

test('9. Shimmering Metallic Gold Scrollbar CSS (Chromium 121+ safe), Unified /quanli/ Season Hero & /cauca/ Wiki VM', async () => {
  const css = fs.readFileSync(path.join(WIKI_DIR, 'styles.css'), 'utf8');
  assert.match(css, /:root\s*,\s*html\s*\{[^}]*color-scheme:\s*dark/s);
  assert.match(css, /\*::-webkit-scrollbar\s*\{[^}]*width:\s*9px;\s*height:\s*9px/s);
  assert.match(css, /\*::-webkit-scrollbar-thumb\s*\{[^}]*linear-gradient\(180deg,\s*#fff6bd/s);
  assert.match(css, /@supports\s+not\s+selector\(::-webkit-scrollbar\)\s*\{[\s\S]*?scrollbar-color:/);

  // CRITICAL CHROMIUM CHECK: strip @supports not selector(::-webkit-scrollbar) { ... } block and verify ZERO bare scrollbar-color / scrollbar-width remain!
  const cssWithoutFirefoxFallback = css.replace(
    /@supports\s+not\s+selector\(::-webkit-scrollbar\)\s*\{[\s\S]*?\}\s*\}/g,
    '',
  );
  assert.equal(/scrollbar-color\s*:/i.test(cssWithoutFirefoxFallback), false, 'Bare scrollbar-color detected outside @supports not selector(::-webkit-scrollbar) — breaks Chromium gradient thumb!');
  assert.equal(/scrollbar-width\s*:/i.test(cssWithoutFirefoxFallback), false, 'Bare scrollbar-width detected outside @supports not selector(::-webkit-scrollbar)!');

  // Verify /quanli/ HTML has NO separate duplicate #ql-live-banner section
  const quanliHtml = fs.readFileSync(path.join(WIKI_DIR, 'quanli', 'index.html'), 'utf8');
  assert.equal(quanliHtml.includes('id="ql-live-banner"'), false, 'Duplicate #ql-live-banner box must be removed from /quanli/');
  assert.ok(quanliHtml.includes('id="ql-season-banner"'));
  assert.ok(quanliHtml.includes('id="ql-active-shifts"'));

  // Verify /cauca/ HTML + fishing.json dataset
  const caucaHtml = fs.readFileSync(path.join(WIKI_DIR, 'cauca', 'index.html'), 'utf8');
  assert.match(caucaHtml, /data-portal-page="cauca"/);
  const fishingJson = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'fishing.json'), 'utf8'));
  assert.equal(fishingJson.grounds.length, 7);
  assert.equal(fishingJson.rods.length, 6);
  assert.equal(fishingJson.baits.length, 4);
  assert.equal(fishingJson.fish.length, 40);
  assert.equal(fishingJson.sea_bosses.length, 6);
  assert.equal(fishingJson.dishes.length, 5);
  assert.equal(fishingJson.rules.market_lt_hard_cap, 1200);

  // Verify Unified Season Hero live-meta override + manual season click lock in VM!
  const ql = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'quanli_shops.json'), 'utf8'));
  const tastes = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'pets_tastes.json'), 'utf8'));
  const appCode = fs.readFileSync(path.join(WIKI_DIR, 'app.js'), 'utf8')
    .replace(/\bboot\(\);\s*bootPortalExtras\(\)\.catch\([\s\S]*?\);\s*$/, '');

  const makeFakeDom = (ids) => {
    const map = new Map();
    const mk = (id = '') => {
      const el = {
        id,
        _html: '',
        _buttons: null,
        value: '5',
        dataset: {},
        style: {},
        options: [],
        selectedOptions: [{ dataset: { hn: '0' }, textContent: '' }],
        classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
        set innerHTML(v) {
          this._html = String(v ?? '');
          this._buttons = null;
        },
        get innerHTML() { return this._html; },
        set textContent(v) {
          this._html = String(v ?? '');
          this._buttons = null;
        },
        get textContent() { return this._html; },
        addEventListener() {},
        insertAdjacentHTML(_p, h) {
          this._html += h;
          this._buttons = null;
        },
        querySelectorAll(sel) {
          if (sel === 'button' && this._html.includes('data-se="')) {
            if (!this._buttons) {
              this._buttons = [...this._html.matchAll(/data-se="([^"]+)"/g)].map((m) => {
                const b = mk();
                b.dataset.se = m[1];
                return b;
              });
            }
            return this._buttons;
          }
          return [];
        },
        querySelector(sel) {
          if (this._html) return mk(sel);
          return null;
        },
      };
      return el;
    };
    ids.forEach((id) => map.set(id, mk(id)));
    return { map, mk };
  };

  let resolveMeta;
  const metaPromise = new Promise((r) => { resolveMeta = r; });
  const { map: qlDom } = makeFakeDom([
    'ql-season-tabs', 'ql-season-banner', 'ql-active-shifts', 'ql-maintenance-table',
    'ql-wallet-rules', 'ql-costs-grid', 'ql-shops', 'ql-ranks', 'ql-titles-frames',
    'ql-souvenirs', 'ql-taste-q', 'ql-taste-shop', 'ql-taste-species', 'ql-taste-summary',
    'ql-taste-out', 'ql-taste-pager', 'roi-e', 'roi-r', 'roi-c', 'roi-e-val', 'roi-r-val',
    'roi-c-val', 'roi-slots', 'roi-mult', 'roi-rank', 'roi-season', 'roi-out', 'roi-rank-note',
  ]);
  qlDom.get('ql-taste-q').value = '';
  qlDom.get('ql-taste-shop').value = '';
  qlDom.get('ql-taste-species').value = '';

  const vmCtx = {
    window: { matchMedia: () => ({ matches: true }), addEventListener() {}, requestIdleCallback: (fn) => fn() },
    document: {
      body: { dataset: { portalPage: 'quanli' }, style: {} },
      getElementById: (id) => qlDom.get(id) || null,
      querySelector: () => ({ content: 'v22w4' }),
      querySelectorAll: () => [],
      addEventListener() {},
    },
    location: { pathname: '/quanli/', search: '', hash: '', href: 'https://wiki.thodong.com/quanli/' },
    history: { replaceState() {} },
    localStorage: { getItem: () => '0', setItem() {} },
    navigator: {},
    fetch: () => metaPromise,
    Image: class {},
    requestAnimationFrame: (fn) => fn(),
    setTimeout: () => 0,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    performance: { now: () => 100 },
    URLSearchParams, Date, Math, Number, String, Boolean, Array, Object, Map, Set, RegExp, JSON, Promise, Error, encodeURIComponent, decodeURIComponent,
  };
  vmCtx.globalThis = vmCtx;
  vm.runInNewContext(`${appCode}\nthis.__exp = { STATE, renderQuanli, renderCaucaPage };`, vmCtx);

  vmCtx.__exp.STATE.quanli = ql;
  vmCtx.__exp.STATE.tastes = tastes.map((t) => ({ ...t, _blob: t.pet_type }));
  vmCtx.__exp.renderQuanli();

  // Resolve /api/quanli/live-meta with winter override BEFORE user clicks manually -> Hero switches to winter!
  const winterObj = ql.seasons.find((s) => s.season_id === 'winter');
  resolveMeta({
    ok: true,
    status: 200,
    json: async () => ({
      ok: true,
      week_key: '2026-12-07',
      season_override: 'winter',
      season: winterObj,
      weekly_hot_trend: ql.weekly_trends[0],
      countdown_ms: 3600000,
    }),
  });
  await new Promise((r) => setTimeout(r, 25));

  assert.equal(vmCtx.__exp.STATE.userPickedSeasonManually, false);
  assert.match(qlDom.get('ql-season-banner').innerHTML, /data-active-season="winter"/);
  assert.match(qlDom.get('ql-season-banner').innerHTML, /Đang kích hoạt Season Override \(Admin\)/);

  // Now simulate manual click on [Xuân] ('spring') -> userPickedSeasonManually becomes true and locks selection!
  const springBtn = qlDom.get('ql-season-tabs').querySelectorAll('button').find((b) => b.dataset.se === 'spring');
  assert.ok(springBtn, 'Missing spring season button');
  springBtn.onclick();
  assert.equal(vmCtx.__exp.STATE.userPickedSeasonManually, true);
  assert.match(qlDom.get('ql-season-banner').innerHTML, /data-active-season="spring"/);
  assert.match(qlDom.get('ql-season-banner').innerHTML, /data-live-season="winter"/);

  // Also render /cauca/ in VM and verify all 40 fish & 1.200 LT cap render cleanly
  const { map: ccDom } = makeFakeDom([
    'cauca-hero', 'cauca-grounds', 'cauca-tools', 'cauca-rods', 'cauca-baits',
    'fish-q', 'fish-ground', 'fish-rar', 'fish-tension', 'fish-summary', 'fish-grid',
    'cauca-bosses', 'cauca-aquarium', 'cauca-dishes',
  ]);
  ccDom.get('fish-q').value = '';
  ccDom.get('fish-ground').value = '';
  ccDom.get('fish-rar').value = '';
  ccDom.get('fish-tension').value = '';
  vmCtx.document.getElementById = (id) => ccDom.get(id) || null;
  vmCtx.__exp.STATE.fishing = {
    ...fishingJson,
    fish: fishingJson.fish.map((f) => ({ ...f, _blob: `${f.fish_id} ${f.name}`.toLowerCase() })),
  };
  vmCtx.__exp.renderCaucaPage();
  assert.match(ccDom.get('cauca-hero').innerHTML, /1\.200 LT/);
  assert.match(ccDom.get('fish-summary').innerHTML, /40/);
  assert.ok(ccDom.get('fish-grid').innerHTML.includes('fish_p7_thai_co_con_bang_au'));
});

test('10. giftFishToPet (+10..+35 taste-matched affection & Tier 10 Bond Frame unlock) & getFishingRecords', async () => {
  const uid = '777777777777777777';
  const now = new Date('2026-12-07T09:00:00.000Z');
  const mockDb = createMockFishingSupabase({
    users: [{ user_id: uid, username: 'TamGiao', level: 80, linh_thach: 5000 }],
    user_pets: [{
      pet_id: 7001,
      user_id: uid,
      pet_type: 'cuu_vi_hong_ho',
      pet_name: 'Cửu Vĩ Hồng Hồ',
      element: 'Hỗn Độn',
      rarity_key: 'supreme',
      is_active: true,
      is_evolved: true,
      status: 'ready',
      level: 99,
      star: 10,
      affection_points: 11980,
      affection_tier: 9,
      bond_frame_unlocked: false,
    }],
    user_fishing_profiles: [{
      user_id: uid,
      rod_tier: 4,
      fish_bag_json: {
        fish_p7_thai_co_con_bang_au: { qty: 2, golden_qty: 1, best_weight_kg: 72.5 },
      },
    }],
    server_fish_records: [{
      fish_id: 'fish_p7_thai_co_con_bang_au',
      holder_user_id: uid,
      holder_name: 'TamGiao',
      record_weight_kg: 72.5,
      is_golden: true,
    }],
  });

  const giftRes = await giftFishToPet(uid, { fishId: 'fish_p7_thai_co_con_bang_au' }, { supabase: mockDb, now });
  assert.equal(giftRes.success, true);
  assert.equal(giftRes.affection_tier, 10);
  assert.equal(giftRes.affection_points, 12000);
  assert.ok(giftRes.unlocked_bond_frame_id, 'Reaching Tier 10 via fish gift must unlock bond frame');

  const recRes = await getFishingRecords({ supabase: mockDb, limit: 10 });
  assert.equal(recRes.success, true);
  assert.equal(recRes.records.length, 1);
  assert.equal(recRes.records[0].record_weight_kg, 72.5);
});

test('11. Express HTTP Route Contract: all Wave 4 /quanli & /cauca routes + /api/leaderboard?type=fishing (200 on 4xx validation, 400 only on INVALID_USER_ID, 503 preserved)', async () => {
  const { default: app } = await import('../../src/server.js');
  const prevApiKey = process.env.BACKEND_API_KEY;
  process.env.BACKEND_API_KEY = prevApiKey || 'wave4_test_secret_key';
  const apiKey = process.env.BACKEND_API_KEY;
  const uid = '888888888888888881';
  markUserAckedInCache(uid);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  const authHeaders = {
    'Content-Type': 'application/json',
    'x-api-key': apiKey,
  };

  try {
    // 11a. All 12 POST Wave 4 routes enforce x-api-key (401/403 without key) and return 400 on INVALID_USER_ID
    const postWave4Routes = [
      '/api/quanli/shift/start',
      '/api/quanli/shift/resolve',
      '/api/fishing/gear',
      '/api/fishing/cast',
      '/api/fishing/reel',
      '/api/fishing/boss-fight',
      '/api/fishing/traps',
      '/api/fishing/sell',
      '/api/fishing/shop',
      '/api/fishing/cook',
      '/api/fishing/gift-pet',
      '/api/fishing/aquarium',
    ];
    assert.equal(postWave4Routes.length, 12);

    for (const route of postWave4Routes) {
      const noKeyRes = await fetch(`${baseUrl}${route}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: uid }),
      });
      assert.ok([401, 403].includes(noKeyRes.status), `Expected 401/403 without x-api-key on ${route}, got ${noKeyRes.status}`);

      const badUidRes = await fetch(`${baseUrl}${route}`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ userId: '{user_id}' }),
      });
      assert.equal(badUidRes.status, 400, `Expected 400 on INVALID_USER_ID for ${route}, got ${badUidRes.status}`);
      const badJson = await badUidRes.json();
      assert.equal(badJson.error, 'INVALID_USER_ID');
    }

    // 11b. GET Wave 4 routes: /api/fishing/hub/:userId (400 on invalid ID, 503 when standalone DB null) & /api/fishing/records
    const badHubRes = await fetch(`${baseUrl}/api/fishing/hub/not_a_discord_id`);
    assert.equal(badHubRes.status, 400);

    const hubNoDb = await fetch(`${baseUrl}/api/fishing/hub/${uid}`);
    assert.ok([200, 503].includes(hubNoDb.status));
    const hubNoDbJson = await hubNoDb.json();
    assert.ok(hubNoDbJson.title && hubNoDbJson.description && hubNoDbJson.message);

    const recNoDb = await fetch(`${baseUrl}/api/fishing/records?limit=5&userId=${uid}`);
    assert.notEqual(recNoDb.status, 404, '/api/fishing/records must be mounted');

    // 11c. respondWave4Json returns HTTP 200 on 4xx gameplay/modal validation errors (e.g. INVALID_SHIFT_TYPE, INVALID_CHOICE_INDEX)
    __resetQuanliTestStore({
      [uid]: {
        level: 50,
        linh_thach: 5000,
        farm_essence: 30,
        pets: [{ pet_id: 8101, pet_type: 'cuu_vi_hong_ho', pet_name: 'Cửu Vĩ', is_active: true, level: 60, star: 8 }],
        shops: [{ shop_id: 1, slot_index: 1, shop_type: 'milk_tea', eff_level: 4, rep_level: 4, cap_level: 4 }],
      },
    });

    const badShiftTypeRes = await fetch(`${baseUrl}/api/quanli/shift/start`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid, shiftType: 'unknown_modal_input' }),
    });
    assert.equal(badShiftTypeRes.status, 200, '4xx gameplay validation error must return HTTP 200 for BotGhost');
    const badShiftJson = await badShiftTypeRes.json();
    assert.equal(badShiftJson.success, false);
    assert.equal(badShiftJson.error, 'INVALID_SHIFT_TYPE');
    assert.ok(badShiftJson.title && badShiftJson.description && badShiftJson.message);

    const startOkRes = await fetch(`${baseUrl}/api/quanli/shift/start`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid, shiftType: 'chef' }),
    });
    assert.equal(startOkRes.status, 200);
    const startOkJson = await startOkRes.json();
    assert.equal(startOkJson.success, true);
    assert.equal(startOkJson.step, 'choose');
    assert.match(startOkJson.thumbnail_url, /^https?:\/\//);

    const badChoiceRes = await fetch(`${baseUrl}/api/quanli/shift/resolve`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid, shiftType: 'chef', choiceIndex: 99, shiftNonce: startOkJson.nonce }),
    });
    assert.equal(badChoiceRes.status, 200, 'INVALID_CHOICE_INDEX (status 400) must return HTTP 200 via respondWave4Json');
    const badChoiceJson = await badChoiceRes.json();
    assert.equal(badChoiceJson.success, false);
    assert.equal(badChoiceJson.error, 'INVALID_CHOICE_INDEX');
    assert.ok(badChoiceJson.description.length > 0);

    // 11d. GET /api/leaderboard?type=fishing always includes title & summary_leaderboard even when DB unavailable
    const lbRes = await fetch(`${baseUrl}/api/leaderboard?type=fishing&limit=5`);
    assert.ok([200, 503].includes(lbRes.status));
    const lbJson = await lbRes.json();
    assert.ok(typeof lbJson.title === 'string' && lbJson.title.length > 0, 'Leaderboard response must always include title');
    assert.ok(typeof lbJson.summary_leaderboard === 'string' && lbJson.summary_leaderboard.length > 0, 'Leaderboard response must always include summary_leaderboard');
    if (!lbJson.success) {
      assert.equal(lbJson.title, 'THIÊN BẢNG TẠM GIÁN ĐOẠN');
    }
  } finally {
    __resetQuanliTestStore(null);
    clearUpdateGateCache(uid);
    if (prevApiKey === undefined) delete process.env.BACKEND_API_KEY;
    else process.env.BACKEND_API_KEY = prevApiKey;
    await new Promise((resolve) => server.close(resolve));
  }
});

test('12. Aquarium Reservation vs /quanli Chef Fresh Fish (prefer non-golden, reserve 1 per species) & sea_supply_until 1.1s Anti-Exploit', async (t) => {
  t.after(() => __resetQuanliTestStore(null));

  const uid = '888888888888888882';
  const baseNow = new Date('2026-12-07T02:00:00.000Z');

  __resetQuanliTestStore({
    [uid]: {
      level: 70,
      linh_thach: 5000,
      farm_essence: 50,
      pets: [{ pet_id: 8201, pet_type: 'cuu_vi_hong_ho', pet_name: 'Cửu Vĩ', is_active: true, is_evolved: true, level: 80, star: 9 }],
      shops: [{ shop_id: 1, slot_index: 1, shop_type: 'seafood_sushi', eff_level: 7, rep_level: 7, cap_level: 7, last_settled_at: baseNow.toISOString() }],
      aquarium_slots: [
        'fish_p1_nguyet_ly',
        { slot_index: 4, fish_id: 'fish_p2_ngoc_dam_thien_quy', is_golden: true },
      ],
      fish_bag: {
        fish_p1_nguyet_ly: { qty: 1, golden_qty: 0, best_weight_kg: 1.5 }, // 1 owned, 1 in aquarium -> 0 available!
        fish_p2_ngoc_dam_thien_quy: { qty: 2, golden_qty: 1, best_weight_kg: 4.2 }, // 2 owned (1 normal + 1 golden), 1 in aquarium -> 1 normal available!
        invalid_unknown_fish_id: { qty: 50, golden_qty: 0, best_weight_kg: 9.9 }, // invalid ID -> ignored!
      },
    },
  });

  // 12a. Start Chef shift: only 1 spare fish is available after reserving 1 per Aquarium species
  const s1 = await startQuanliActiveShift(uid, 'chef', { now: baseNow, rng: () => 0.1 });
  assert.equal(s1.success, true);
  assert.equal(s1.fresh_fish_count, 1, 'countBagTotalFish must reserve 1 copy per Aquarium species and ignore invalid fish IDs');
  assert.equal(s1.can_use_fresh_fish, true);

  // Resolve Chef shift #1 with useFreshFish: true -> consumes the 1 normal copy of fish_p2_ngoc_dam_thien_quy, keeping golden_qty=1!
  const r1 = await resolveQuanliActiveShift(uid, 0, { now: baseNow, nonce: s1.nonce, useFreshFish: true });
  assert.equal(r1.success, true);
  assert.equal(r1.used_fresh_fish, true);
  assert.equal(r1.consumed_fish?.fish_id, 'fish_p2_ngoc_dam_thien_quy');

  const bagAfter1 = __getQuanliTestState(uid).fishing_profile.fish_bag_json;
  assert.equal(bagAfter1.fish_p1_nguyet_ly?.qty ?? bagAfter1.fish_p1_nguyet_ly, 1, 'Aquarium fish_p1_nguyet_ly last copy must remain protected');
  assert.equal(bagAfter1.fish_p2_ngoc_dam_thien_quy?.qty, 1, 'Aquarium fish_p2_ngoc_dam_thien_quy must retain 1 reserved copy');
  assert.equal(bagAfter1.fish_p2_ngoc_dam_thien_quy?.golden_qty, 1, 'Non-golden copy must be consumed before golden copy');

  // 31 minutes later: 0 spare fish left -> useFreshFish blocked with NO_FRESH_FISH!
  const t2 = new Date(baseNow.getTime() + 31 * 60000);
  const s2 = await startQuanliActiveShift(uid, 'chef', { now: t2, rng: () => 0.1 });
  assert.equal(s2.success, true);
  assert.equal(s2.fresh_fish_count, 0);
  assert.equal(s2.can_use_fresh_fish, false);

  const r2Blocked = await resolveQuanliActiveShift(uid, 0, { now: t2, nonce: s2.nonce, useFreshFish: true });
  assert.equal(r2Blocked.success, false);
  assert.equal(r2Blocked.error, 'NO_FRESH_FISH');

  // 12b. Anti-exploit: 20 rapid 1.1s refreshes with sea_supply_until + supply_tier=3 must NOT spawn forced VIPs or print infinite LT
  let cursorMs = baseNow.getTime();
  let totalRapidLt = 0;
  let totalRapidVipVisits = 0;
  for (let step = 0; step < 20; step += 1) {
    const nextMs = cursorMs + 1100;
    const sim = simulateShopWindowDeterministic(
      {
        shop_id: 1,
        slot_index: 1,
        shop_type: 'seafood_sushi',
        eff_level: 10,
        rep_level: 10,
        cap_level: 10,
        condition_pct: 100,
        supply_tier: 3,
        supply_expires_at: new Date(baseNow.getTime() + 12 * 3600000).toISOString(),
        last_settled_at: new Date(cursorMs).toISOString(),
      },
      {
        userId: uid,
        now: new Date(nextMs),
        activePet: { pet_type: 'cuu_vi_hong_ho', rarity_key: 'supreme', is_evolved: true },
        shopCfg: {},
        profile: {
          sea_supply_until: new Date(baseNow.getTime() + 12 * 3600000).toISOString(),
        },
        aquariumBuffs: { seafoodShopPct: 6 },
      },
    );
    totalRapidLt += sim.delta_lt;
    totalRapidVipVisits += (sim.recent_visits || []).length;
    cursorMs = nextMs;
  }
  assert.ok(totalRapidVipVisits <= 2, `1.1s refresh spam must NOT force guaranteed VIPs every tick (got ${totalRapidVipVisits} VIPs in 22s)`);
  assert.ok(totalRapidLt < 100, `1.1s refresh spam over 22s must yield negligible LT, got ${totalRapidLt}`);
});

test('13. All 5 Tiên Trù Dish Consumptions (/quanli, /pet, /explorer, /linhmach, /luyendan) + 3 Special Baits + Aquarium +6% EXP & +6% Luck', async (t) => {
  t.after(() => {
    __resetQuanliTestStore(null);
    __setSpiritVeinTestStore(null);
    __resetAlchemyTestStore(null);
    __setLuckTestStore(null);
    resetMemoryExpStore();
  });

  // 13a. Special baits registered in SPECIAL_CONSUMABLES & ALL_CONSUMABLE_BY_ID
  for (const baitId of ['bait_ngu_sac', 'bait_dan_huong', 'bait_huyet_long']) {
    assert.ok(ALL_CONSUMABLE_BY_ID[baitId], `${baitId} must exist in ALL_CONSUMABLE_BY_ID`);
    assert.ok(SPECIAL_CONSUMABLES.some((c) => c.item_id === baitId), `${baitId} must exist in SPECIAL_CONSUMABLES`);
  }

  const uid = '888888888888888883';
  const now = new Date('2026-12-07T07:00:00.000Z'); // 14:00 UTC+7 (non-golden hour so base luck is clean)

  // Dish 1: dish_tien_ngu_supply_box via useConsumableItem -> activates 24h sea_supply_until in /quanli
  __resetQuanliTestStore({
    [uid]: {
      level: 60,
      linh_thach: 5000,
      pets: [{ pet_id: 8301, pet_type: 'cuu_vi_hong_ho', pet_name: 'Cửu Vĩ', is_active: true }],
      shops: [{ shop_id: 1, slot_index: 1, shop_type: 'seafood_sushi', eff_level: 5, rep_level: 5, cap_level: 5 }],
      inventory: { dish_tien_ngu_supply_box: 1 },
    },
  });
  const d1 = await useConsumableItem(uid, { itemId: 'Hộp Tiếp Tế Tiên Ngư 24h', quantity: 1 }, { now });
  assert.equal(d1.success, true);
  assert.ok(d1.sea_supply_until);
  assert.equal(__getQuanliTestState(uid).inventory.dish_tien_ngu_supply_box || 0, 0);

  // Dish 2: dish_hoang_kim_ca_nuong -> /use guides to /explorer, and EXPLORER_FOOD_EFFECTS grants +6% survival & +12% LT
  const d2Use = await useConsumableItem(uid, { itemId: 'Cá Nướng Hoàng Kim', quantity: 1 }, { now });
  assert.equal(d2Use.success, false);
  assert.equal(d2Use.error, 'USE_IN_EXPLORER');
  assert.equal(EXPLORER_FOOD_EFFECTS.dish_hoang_kim_ca_nuong.survivalBonus, 0.06);
  assert.equal(EXPLORER_FOOD_EFFECTS.dish_hoang_kim_ca_nuong.yieldBonus, 0.12);
  const survNoFood = computeExplorerSurvival(10000, 12000, null, 0, 0);
  const survFishDish = computeExplorerSurvival(10000, 12000, 'dish_hoang_kim_ca_nuong', 0, 0);
  assert.equal(survFishDish.survivalPct - survNoFood.survivalPct, 6);

  // Dish 3: dish_tuyet_lien_hai_sam -> reduces /linhmach fatigue by -20% (50% -> 30%)
  __setSpiritVeinTestStore({
    [uid]: {
      fatigue_pct: 50,
      consecutive_wins: 2,
      fatigue_updated_at: now.toISOString(),
      last_hour_key: '2026-12-07_14',
      last_slot_hour: '2026-12-07_14',
    },
  });
  const d3 = await reduceUserVeinFatiguePct(uid, 20, { now });
  assert.equal(d3.success, true);
  assert.equal(d3.prev_fatigue_pct, 50);
  assert.equal(d3.new_fatigue_pct, 30);

  // Dish 4: item_ngu_linh_chau -> +15% upper pill chance & consumed on harvestFurnaces
  assert.equal(ALCHEMY_FISH_PEARL_BONUS_PCT, 15);
  const qBase = computeAlchemyQualityChances(3, 0, false);
  const qPearl = computeAlchemyQualityChances(3, 0, true);
  const highPropKey = Object.keys(qPearl).find((k) => Number(qPearl[k]) > Number(qBase[k]));
  assert.ok(highPropKey, 'item_ngu_linh_chau must increase upper-quality alchemy probability');
  const firstRecipe = ALCHEMY_RECIPES[0];
  const readyWaitMin = Number(firstRecipe.durationMin || 60) + 5;
  const brewStart = new Date(now.getTime() - readyWaitMin * 60000);
  __resetAlchemyTestStore({
    [uid]: {
      level: 60,
      coins: 5000,
      linh_thach: 5000,
      farm_essence: 200,
      alchemy_fish_pearl_active: true,
    },
  });
  const brewRes = await startBrew(uid, firstRecipe.id, { now: brewStart });
  assert.equal(brewRes.success, true);
  const harvestRes = await harvestBatch(uid, { now });
  assert.equal(harvestRes.success, true);
  assert.equal(harvestRes.harvest_summary?.fish_pearl_consumed, true);
  assert.equal(__getAlchemyTestUser(uid).alchemy_fish_pearl_active, false, 'Harvesting ready furnace must consume alchemy_fish_pearl_active');

  // Dish 5: dish_linh_ngu_sashimi -> single-use validation & Vietnamese name normalization
  const d5BatchBlocked = await useConsumableItem(uid, { itemId: 'Đĩa Sashimi Linh Ngư', quantity: 2 }, { now });
  assert.equal(d5BatchBlocked.success, false);
  assert.equal(d5BatchBlocked.error, 'SINGLE_USE_ONLY');

  // 13b. Aquarium 6 distinct species -> +6% Luck in getEffectiveLuckAndFortune & +6% EXP in expService!
  const sixSpecies = FISH_CATALOG.slice(0, 6).map((f) => f.fish_id);
  __setLuckTestStore({
    [uid]: {
      username: 'ThuyCungMaster',
      linh_thach: 1000,
      aquarium_slots: sixSpecies,
    },
  });
  const luckInfo = await getEffectiveLuckAndFortune(uid, now);
  assert.equal(luckInfo.aquariumActiveSlots, 6);
  assert.equal(luckInfo.aquariumLuckPct, 6);
  assert.equal(luckInfo.aquariumExpPct, 6);
  assert.equal(luckInfo.totalLuckPct, 6);

  // Run grantChatExp & getUserExpBoostSummary in isolated standalone subprocess (supabase === null)
  // so Test 13 passes deterministically on live-.env nodes and NEVER writes dummy users to live public.users!
  const uidNoAq = '888888888888888884';
  const expIsolationScript = `
    import assert from 'node:assert/strict';
    import { FISH_CATALOG } from './src/data/v22FishingCatalog.js';
    import { __setLuckTestStore } from './src/services/luckAndFortuneService.js';
    import { resetMemoryExpStore, grantChatExp, getUserExpBoostSummary } from './src/services/expService.js';
    const uid = ${JSON.stringify(uid)};
    const uidNoAq = ${JSON.stringify(uidNoAq)};
    const now = new Date(${JSON.stringify(now.toISOString())});
    const sixSpecies = FISH_CATALOG.slice(0, 6).map((f) => f.fish_id);
    __setLuckTestStore({
      [uid]: { username: 'ThuyCungMaster', linh_thach: 1000, aquarium_slots: sixSpecies },
    });
    resetMemoryExpStore();
    const chatGrantWithAq = await grantChatExp({ userId: uid, username: 'ThuyCungMaster', roleIds: [] }, { now, rng: () => 0.5 });
    assert.equal(chatGrantWithAq.awarded, true);

    __setLuckTestStore({
      [uid]: { username: 'ThuyCungMaster', linh_thach: 1000, aquarium_slots: sixSpecies },
      [uidNoAq]: { username: 'NoAquarium', linh_thach: 1000, aquarium_slots: [] },
    });
    resetMemoryExpStore();
    const gWith = await grantChatExp({ userId: uid, username: 'ThuyCungMaster', roleIds: [] }, { now, rng: () => 0.99 });
    const gWithout = await grantChatExp({ userId: uidNoAq, username: 'NoAquarium', roleIds: [] }, { now, rng: () => 0.99 });
    assert.equal(gWith.awarded, true);
    assert.equal(gWithout.awarded, true);
    assert.ok(gWith.multiplier > gWithout.multiplier, 'Expected +6% Aquarium EXP multiplier > 0-slot multiplier');
    assert.ok(gWith.exp_gained > gWithout.exp_gained, 'Expected +6% Aquarium EXP > 0-slot EXP');
    const buffSummary = await getUserExpBoostSummary(uid, { now });
    assert.ok(JSON.stringify(buffSummary).includes('6%'));
    process.exit(0);
  `;
  execFileSync(process.execPath, ['--input-type=module', '-e', expIsolationScript], {
    cwd: ROOT,
    env: {
      ...process.env,
      SUPABASE_URL: '',
      SUPABASE_FALLBACK_URL: '',
      SUPABASE_KEY: '',
      SUPABASE_SERVICE_ROLE_KEY: '',
      DB_URL_LEGACY: '',
      DB_URL_LEGACY_FALLBACK: '',
      DB_URL_TUF: '',
      DB_URL_SUPA: '',
    },
    stdio: 'pipe',
    timeout: 15000,
  });
});

test('14. Cast 60s TTL + CAST_ALREADY_ACTIVE cue + 15% Feint + UTC+7 Midnight Rollover + Fuyumi Exclusion + Sea Boss equipped_to_pet Stats', async () => {
  clearLeaderboardCache();
  const uid = '888888888888888885';
  const t0 = new Date('2026-12-07T07:00:00.000Z'); // 14:00 UTC+7 on ground_1 (bossChance = 0)

  const mockDb = createMockFishingSupabase({
    users: [
      { user_id: uid, username: 'KiemNgu', level: 60, linh_thach: 5000 },
      { user_id: FUYUMI_USER_ID, username: 'Tiểu Thư Fuyumi', level: 100, linh_thach: 999999 },
    ],
    user_pets: [
      { pet_id: 8501, user_id: uid, pet_type: 'hoa_thach_nham_nham', pet_name: 'Nham Nham', element: 'Thổ', is_active: true, status: 'ready', level: 40, star: 5 },
      { pet_id: 8502, user_id: FUYUMI_USER_ID, pet_type: 'cuu_vi_hong_ho', pet_name: 'Cửu Vĩ', element: 'Hỗn Độn', is_active: true, status: 'ready', level: 100, star: 10 },
    ],
  });

  // 14a. Trigger 15% Feint cue (rng = 0.92 >= 0.85 -> is_honest_cue === false, shown_tension !== true_tension)
  const castFeint = await castFishingLine(uid, { supabase: mockDb, now: t0, rng: () => 0.92 });
  assert.equal(castFeint.success, true);
  const storedFeint = mockDb.tables.get('user_fishing_profiles')[0].active_cast_json;
  assert.equal(storedFeint.is_honest_cue, false, 'rng >= 0.85 must roll a 15% feint cue');
  assert.notEqual(storedFeint.shown_tension, storedFeint.true_tension, 'Feint cast must display decoy tension != true_tension');

  // 14b. CAST_ALREADY_ACTIVE within 60s preserves live cue_text in description & message === description
  const dupCast = await castFishingLine(uid, { supabase: mockDb, now: new Date(t0.getTime() + 15000), rng: () => 0.2 });
  assert.equal(dupCast.success, false);
  assert.equal(dupCast.error, 'CAST_ALREADY_ACTIVE');
  assert.equal(dupCast.boss_encounter, false);
  assert.ok(dupCast.description.includes(storedFeint.cue_text), 'CAST_ALREADY_ACTIVE must preserve live cue_text');
  assert.equal(dupCast.message, dupCast.description, 'message must equal description on CAST_ALREADY_ACTIVE');

  // 14c. 60s TTL Expiry: at t0 + 61s, reeling old nonce fails with CAST_EXPIRED, and new cast succeeds!
  const tExpired = new Date(t0.getTime() + 61000);
  const expiredReel = await reelFishingLine(uid, { action: storedFeint.true_tension, castNonce: castFeint.cast_nonce }, { supabase: mockDb, now: tExpired });
  assert.equal(expiredReel.success, false);
  assert.equal(expiredReel.error, 'CAST_EXPIRED');

  const freshCastAfterTtl = await castFishingLine(uid, { supabase: mockDb, now: tExpired, rng: () => 0.3 });
  assert.equal(freshCastAfterTtl.success, true);
  assert.notEqual(freshCastAfterTtl.cast_nonce, castFeint.cast_nonce);
  const freshStored = mockDb.tables.get('user_fishing_profiles')[0].active_cast_json;
  await reelFishingLine(uid, { action: freshStored.true_tension, castNonce: freshCastAfterTtl.cast_nonce }, { supabase: mockDb, now: tExpired, rng: () => 0.1 });

  // 14d. UTC+7 Midnight Rollover (16:59 UTC = 23:59 UTC+7 vs 17:01 UTC = 00:01 UTC+7 next day)
  const fpRow = mockDb.tables.get('user_fishing_profiles')[0];
  fpRow.casts_date = '2026-12-07';
  fpRow.casts_used = FISHING_DAILY_CASTS;
  fpRow.traps_used = FISHING_DAILY_TRAPS;
  fpRow.market_lt_date = '2026-12-07';
  fpRow.market_lt_today = FISHING_MARKET_DAILY_LT_HARD_CAP;

  const preMidnight = await castFishingLine(uid, { supabase: mockDb, now: new Date('2026-12-07T16:59:00.000Z') });
  assert.equal(preMidnight.success, false);
  assert.equal(preMidnight.error, 'DAILY_CAST_LIMIT_REACHED');

  const postMidnightNow = new Date('2026-12-07T17:01:00.000Z'); // 2026-12-08 00:01 UTC+7
  const postMidnightHub = await getFishingHub(uid, { supabase: mockDb, now: postMidnightNow });
  assert.equal(postMidnightHub.casts_used, 0);
  assert.equal(postMidnightHub.traps_used, 0);
  assert.equal(postMidnightHub.market_lt_today, 0);

  // 14e. Fuyumi Exclusion from server_fish_records, getFishingRecords, and /top fishing
  const fuyumiCast = await castFishingLine(FUYUMI_USER_ID, { supabase: mockDb, now: postMidnightNow, rng: () => 0.4 });
  assert.equal(fuyumiCast.success, true);
  const fuyumiStored = mockDb.tables.get('user_fishing_profiles').find((r) => r.user_id === FUYUMI_USER_ID).active_cast_json;
  const fuyumiReel = await reelFishingLine(
    FUYUMI_USER_ID,
    { action: fuyumiStored.true_tension, castNonce: fuyumiCast.cast_nonce },
    { supabase: mockDb, now: postMidnightNow, rng: () => 0.99 },
  );
  assert.equal(fuyumiReel.success, true);
  assert.equal(fuyumiReel.caught, true);
  assert.equal(Boolean(fuyumiReel.is_new_server_record || fuyumiReel.is_new_record), false, 'Fuyumi catches must NEVER claim public server_fish_records');
  assert.equal(
    (mockDb.tables.get('server_fish_records') || []).some((r) => String(r.holder_user_id) === FUYUMI_USER_ID),
    false,
    'server_fish_records table must not contain Fuyumi catch',
  );

  // Even if legacy/manual row existed in server_fish_records or user_fishing_profiles, getFishingRecords & /top fishing exclude Fuyumi
  mockDb.tables.get('server_fish_records').push({
    fish_id: 'fish_p7_thai_co_con_bang_au',
    holder_user_id: FUYUMI_USER_ID,
    holder_name: 'Fuyumi',
    record_weight_kg: 999.9,
    is_golden: true,
  });
  const recCheck = await getFishingRecords({ supabase: mockDb, limit: 20 });
  assert.equal(recCheck.records.some((r) => String(r.holder_user_id) === FUYUMI_USER_ID), false, 'getFishingRecords must exclude FUYUMI_USER_ID');
  clearLeaderboardCache();
  const lbCheck = await getServerLeaderboard('fishing', 10, { supabase: mockDb });
  assert.equal(lbCheck.entries.some((e) => String(e.user_id) === FUYUMI_USER_ID), false, '/top fishing must exclude FUYUMI_USER_ID');

  // 14f. Sea Boss Player Weapon/Gem/Soul equipped via REAL production schema: `slot` + string `equipped_to_pet = activePet.pet_type` (NO `is_equipped`)
  const bossTestUid = '888888888888888886';
  const makeBossGearDb = ({
    withEquippedItems = false,
    withRoleAndMarriage = false,
    discontent = 0,
    vacationMode = false,
    busyEquipIds = null,
    rodTier = 1,
    petOverride = {},
  } = {}) => createMockFishingSupabase({
    users: [{
      user_id: bossTestUid,
      username: 'TrangBiTest',
      level: 40,
      linh_thach: 1000,
      marry_user_id: withRoleAndMarriage ? '888888888888888999' : null,
      marry_ring_id: withRoleAndMarriage ? 'ring_mythic' : null,
      marry_date: withRoleAndMarriage ? '2025-01-01T00:00:00.000Z' : null,
    }],
    user_pets: [{
      pet_id: 8801,
      user_id: bossTestUid,
      pet_type: 'hoa_thach_nham_nham',
      pet_name: 'Nham Nham',
      element: 'Thổ',
      rarity_key: 'common',
      is_active: true,
      status: 'ready',
      discontent,
      level: 34,
      star: 4,
      base_atk: 1750,
      base_def: 1250,
      base_spd: 240,
      base_hp: 12000,
      ...petOverride,
    }],
    user_pet_items: withEquippedItems
      ? [
          { id: 1, user_id: bossTestUid, item_id: 'weapon_mythic_1', slot: 'weapon', enchant_grade: 'S', is_evolved: true, equipped_to_pet: 'hoa_thach_nham_nham', quantity: 1 },
          { id: 2, user_id: bossTestUid, item_id: 'gem_mythic_6', slot: 'gem', enchant_grade: 'S', equipped_to_pet: 'hoa_thach_nham_nham', quantity: 1 },
          { id: 3, user_id: bossTestUid, item_id: 'soul_mythic_4', slot: 'soul', enchant_grade: 'S', equipped_to_pet: 'hoa_thach_nham_nham', quantity: 1 },
        ]
      : [],
    user_roles: withRoleAndMarriage
      ? [{
          id: 1,
          user_id: bossTestUid,
          role_id: '1573577811786993756', // « Bát Hoang Chiến Thần » (+15% petPowerPct)
          is_equipped: true,
          equipped_slot: 1,
          is_permanent: true,
          expires_at: '2020-01-01T00:00:00.000Z', // permanent role must remain valid even if stale expires_at
        }]
      : [],
    user_quanli_profiles: vacationMode ? [{ user_id: bossTestUid, vacation_mode: true }] : [],
    explorer_expeditions: busyEquipIds
      ? [{ user_id: bossTestUid, status: 'active', pet_id: 9999, locked_equip_ids: busyEquipIds, locked_domain_ids: [] }]
      : [],
    user_fishing_profiles: [{
      user_id: bossTestUid,
      rod_tier: rodTier,
      selected_ground_id: 'ground_2',
      selected_bait_id: 'bait_linh_thao',
      pending_boss_json: {
        boss_id: 'sea_boss_1_bich_thuy_giao_co',
        boss_name: 'Bích Thủy Giao Cơ',
        ground_id: 'ground_2',
      },
    }],
  });

  const unequippedBossRes = await fightSeaBoss(bossTestUid, { supabase: makeBossGearDb({ withEquippedItems: false }), now: t0, seed: 101, preRender: false });
  const equippedBossRes = await fightSeaBoss(bossTestUid, { supabase: makeBossGearDb({ withEquippedItems: true }), now: t0, seed: 101, preRender: false });
  assert.equal(unequippedBossRes.won, false, 'Baseline Lv.34 common pet without gear loses to Sea Boss #1');
  assert.equal(equippedBossRes.won, true, 'Same pet with production user_pet_items rows (slot + string equipped_to_pet=pet_type, no is_equipped) MUST defeat Sea Boss #1');
  assert.match(equippedBossRes.battle_image_url, /\.webp$/i, 'Sea Boss battle report URL must use .webp');

  // 14g. Role (is_permanent + petPowerBonusPct) & Marriage (total_power_bonus_pct) buffs boost Sea Boss combat
  const roleMarryBaseline = await fightSeaBoss(
    bossTestUid,
    { supabase: makeBossGearDb({ petOverride: { level: 42, base_atk: 8500, base_def: 5525, base_spd: 800 } }), now: t0, seed: 202, preRender: false },
  );
  const roleMarryBuffed = await fightSeaBoss(
    bossTestUid,
    { supabase: makeBossGearDb({ withRoleAndMarriage: true, petOverride: { level: 42, base_atk: 8500, base_def: 5525, base_spd: 800 } }), now: t0, seed: 202, preRender: false },
  );
  assert.equal(roleMarryBaseline.won, false, 'Unbuffed borderline pet loses to Sea Boss #1');
  assert.equal(roleMarryBuffed.won, true, 'Permanent Role (+15%) + Marriage Ring/Streak (+35%) buffs MUST flip borderline fight to win');

  // 14h. /quanli Vacation Mode freezes 100% Discontent Strike in BOTH fightSeaBoss and reelFishingLine
  const strikeBlocked = await fightSeaBoss(
    bossTestUid,
    { supabase: makeBossGearDb({ withEquippedItems: true, discontent: 100, vacationMode: false }), now: t0, seed: 101, preRender: false },
  );
  assert.equal(strikeBlocked.success, false);
  assert.equal(strikeBlocked.error, 'PET_DISCONTENT_STRIKE');

  const vacationAllowed = await fightSeaBoss(
    bossTestUid,
    { supabase: makeBossGearDb({ withEquippedItems: true, discontent: 100, vacationMode: true }), now: t0, seed: 101, preRender: false },
  );
  assert.equal(vacationAllowed.success, true, 'vacation_mode=true must freeze 100% discontent strike in fightSeaBoss');
  assert.equal(vacationAllowed.won, true);

  // Also test reelFishingLine pet rescue honors vacation_mode=true when pet discontent=100
  const vacReelUid = '888888888888888889';
  const vacReelDb = createMockFishingSupabase({
    users: [{ user_id: vacReelUid, username: 'VacReel', level: 60, linh_thach: 1000 }],
    user_pets: [{ pet_id: 8901, user_id: vacReelUid, pet_type: 'thuong_hai_long_nu', pet_name: 'Long Nữ', element: 'Thủy', is_active: true, status: 'ready', discontent: 100, level: 50, star: 5 }],
    user_quanli_profiles: [{ user_id: vacReelUid, vacation_mode: true }],
    user_fishing_profiles: [{
      user_id: vacReelUid,
      rod_tier: 1,
      selected_ground_id: 'ground_1',
      active_cast_json: {
        cast_nonce: 'vac-nonce-1',
        fish_id: FISH_CATALOG[0].fish_id,
        true_tension: 'pull_hard',
        shown_tension: 'pull_hard',
        base_weight_kg: 1.5,
        expires_at_ms: t0.getTime() + 60000,
      },
    }],
  });
  const vacReelRes = await reelFishingLine(
    vacReelUid,
    { action: 'slack_line', castNonce: 'vac-nonce-1' },
    { supabase: vacReelDb, now: t0, rng: () => 0.05 }, // < slipChance (0.48) AND < rescueChance (0.20)
  );
  assert.equal(vacReelRes.success, true);
  assert.equal(vacReelRes.pet_rescued, true, 'vacation_mode=true must freeze discontent strike so active water pet can rescue slipped fish');

  // 14i. /explorer busy equipment must be stripped in fightSeaBoss (no double-use exploit!)
  const busyEquipBossRes = await fightSeaBoss(
    bossTestUid,
    {
      supabase: makeBossGearDb({
        withEquippedItems: true,
        busyEquipIds: ['weapon_mythic_1', 'gem_mythic_6', 'soul_mythic_4'],
      }),
      now: t0,
      seed: 101,
      preRender: false,
    },
  );
  assert.equal(busyEquipBossRes.won, false, 'Equipment locked in active /explorer expedition must be stripped in fightSeaBoss');

  // 14j. Rod Tier 6 powerScore & initialMaxHp (no double-mult), Fuyumi innate domains (+ busy strip),
  // quantity=0 item/domain filtering, empty-string equipped_to_pet & null busyPetId guards
  const rod1Compiled = await compileUserActivePetForSeaBoss(
    makeBossGearDb({ rodTier: 1 }),
    bossTestUid,
    { user_id: bossTestUid, username: 'RodUser', level: 40 },
    FISHING_ROD_BY_TIER[1],
    t0,
  );
  const rod6Compiled = await compileUserActivePetForSeaBoss(
    makeBossGearDb({ rodTier: 6 }),
    bossTestUid,
    { user_id: bossTestUid, username: 'RodUser', level: 40 },
    FISHING_ROD_BY_TIER[6],
    t0,
  );
  assert.equal(rod1Compiled.ok, true);
  assert.equal(rod6Compiled.ok, true);
  assert.ok(
    rod6Compiled.unit.powerScore > rod1Compiled.unit.powerScore,
    `Rod Tier 6 (+15%) powerScore (${rod6Compiled.unit.powerScore}) must exceed Rod Tier 1 (${rod1Compiled.unit.powerScore})`,
  );
  assert.equal(
    rod6Compiled.unit.initialMaxHp,
    rod6Compiled.unit.maxHp,
    'Rod Tier 6 scaling must NOT double-multiply unit.initialMaxHp',
  );

  // Fuyumi innate Domain/Sense/Realm fallback with 0 user_domains rows, and busyDomainIds stripping
  const fuyumiInnateDb = createMockFishingSupabase({
    users: [{ user_id: FUYUMI_USER_ID, username: 'Fuyumi', level: 100, linh_thach: 1000 }],
    user_pets: [{ pet_id: 7701, user_id: FUYUMI_USER_ID, pet_type: 'cuu_vi_hong_ho', pet_name: 'Cửu Vĩ', element: 'Hỗn Độn', is_active: true, status: 'ready', level: 100, star: 10, base_atk: 5000, base_def: 4000, base_spd: 1000 }],
    user_domains: [],
  });
  const fuyumiCompiled = await compileUserActivePetForSeaBoss(
    fuyumiInnateDb,
    FUYUMI_USER_ID,
    { user_id: FUYUMI_USER_ID, username: 'Fuyumi', level: 100 },
    FISHING_ROD_BY_TIER[1],
    t0,
  );
  assert.equal(fuyumiCompiled.ok, true);
  assert.equal(fuyumiCompiled.unit.domainLoadout.domain?.domain_id, 'domain_fuyumi_cuu_vi_hong_mong');
  assert.equal(fuyumiCompiled.unit.domainLoadout.sense?.sense_id, 'sense_fuyumi_thai_thuong_hong_ho');
  assert.equal(fuyumiCompiled.unit.domainLoadout.realm?.realm_id, 'realm_fuyumi_van_co_tuyet_diet');

  const fuyumiBusyDomDb = createMockFishingSupabase({
    users: [{ user_id: FUYUMI_USER_ID, username: 'Fuyumi', level: 100, linh_thach: 1000 }],
    user_pets: [{ pet_id: 7701, user_id: FUYUMI_USER_ID, pet_type: 'cuu_vi_hong_ho', pet_name: 'Cửu Vĩ', element: 'Hỗn Độn', is_active: true, status: 'ready', level: 100, star: 10, base_atk: 5000, base_def: 4000, base_spd: 1000 }],
    user_domains: [],
    explorer_expeditions: [{ user_id: FUYUMI_USER_ID, status: 'active', pet_id: 9999, locked_equip_ids: [], locked_domain_ids: ['domain_fuyumi_cuu_vi_hong_mong'] }],
  });
  const fuyumiBusyCompiled = await compileUserActivePetForSeaBoss(
    fuyumiBusyDomDb,
    FUYUMI_USER_ID,
    { user_id: FUYUMI_USER_ID, username: 'Fuyumi', level: 100 },
    FISHING_ROD_BY_TIER[1],
    t0,
  );
  assert.equal(fuyumiBusyCompiled.ok, true);
  assert.equal(fuyumiBusyCompiled.unit.domainLoadout.domain, null, 'Busy Fuyumi innate domain must be stripped in Sea Boss');

  // quantity=0 equipped items & domains must be ignored; empty-string equipped_to_pet must not match pet_id=0; null busyPetId must not falsely block
  const zeroQtyDb = createMockFishingSupabase({
    users: [{ user_id: bossTestUid, username: 'ZeroQty', level: 40, linh_thach: 1000 }],
    user_pets: [{ pet_id: 0, user_id: bossTestUid, pet_type: 'hoa_thach_nham_nham', pet_name: 'Nham', element: 'Thổ', is_active: true, status: 'ready', level: 34, star: 4, base_atk: 1750, base_def: 1250, base_spd: 240 }],
    user_pet_items: [
      { id: 1, user_id: bossTestUid, item_id: 'weapon_mythic_1', slot: 'weapon', enchant_grade: 'S', is_evolved: true, equipped_to_pet: 'hoa_thach_nham_nham', quantity: 0 },
      { id: 2, user_id: bossTestUid, item_id: 'gem_mythic_6', slot: null, enchant_grade: 'S', equipped_to_pet: '', quantity: 1 },
    ],
    user_domains: [
      { id: 1, user_id: bossTestUid, entity_kind: 'domain', entity_id: 'domain_mythic_1', is_equipped: true, quantity: 0 },
    ],
    explorer_expeditions: [
      { user_id: bossTestUid, status: 'active', pet_id: null, locked_equip_ids: [], locked_domain_ids: [] },
    ],
  });
  const zeroQtyCompiled = await compileUserActivePetForSeaBoss(
    zeroQtyDb,
    bossTestUid,
    { user_id: bossTestUid, username: 'ZeroQty', level: 40 },
    FISHING_ROD_BY_TIER[1],
    t0,
  );
  assert.equal(zeroQtyCompiled.ok, true, 'null busyPetId must not falsely block active pet');
  assert.equal(zeroQtyCompiled.unit.equipment.weapon, null, 'quantity=0 equipped weapon must be ignored');
  assert.equal(zeroQtyCompiled.unit.equipment.gem, null, 'empty-string equipped_to_pet must not falsely match pet_id=0');
  assert.equal(zeroQtyCompiled.unit.domainLoadout.domain, null, 'quantity=0 equipped domain must be ignored');
});

test('15. 3-Node Sync Trigger Migration (legacy / tuf / supa) & Local PG GRANT service_role Compatibility', () => {
  const wave3Sql = buildWave3Sql();
  const wave4Sql = buildWave4Sql();

  for (const [label, sql] of [['Wave 3', wave3Sql], ['Wave 4', wave4Sql]]) {
    assert.match(sql, /GRANT\s+ALL(?:\s+PRIVILEGES)?\s+ON\s+TABLE/i, `${label} SQL must include GRANT ALL ON TABLE for postgres/PostgREST`);
    assert.match(sql, /service_role/i, `${label} SQL must include conditional GRANT to service_role so Local PostgREST never gets 42501`);
  }
  assert.match(wave4Sql, /idx_fishing_profiles_leaderboard/i, 'Wave 4 SQL must define idx_fishing_profiles_leaderboard');

  const combinedDdl = `
    CREATE TABLE IF NOT EXISTS public.users (
      user_id TEXT PRIMARY KEY,
      username TEXT,
      level INTEGER DEFAULT 1,
      linh_thach BIGINT DEFAULT 0
    );
    ${wave3Sql}
    ${wave4Sql}
  `;

  const parsedMeta = parseSchemaMetaFromSql(combinedDdl);
  const byName = new Map(parsedMeta.tableDetails.map((t) => [t.tableName, t]));

  assert.deepEqual(byName.get('user_fishing_profiles')?.pkColumns, ['user_id']);
  assert.deepEqual(byName.get('user_fish_dex')?.pkColumns, ['user_id', 'fish_id']);
  assert.deepEqual(byName.get('server_fish_records')?.pkColumns, ['fish_id']);

  const topo = computeTopologicalTableOrder(
    parsedMeta.tables,
    parsedMeta.fks,
  );
  const usersUpIdx = topo.upsertOrder.indexOf('users');
  assert.ok(usersUpIdx >= 0);
  assert.ok(usersUpIdx < topo.upsertOrder.indexOf('user_fishing_profiles'), 'Parent users must upsert before user_fishing_profiles');
  assert.ok(usersUpIdx < topo.upsertOrder.indexOf('user_fish_dex'), 'Parent users must upsert before user_fish_dex');
  assert.ok(topo.deleteOrder.indexOf('user_fishing_profiles') < topo.deleteOrder.indexOf('users'), 'Child user_fishing_profiles must delete before users');

  for (const nodeName of ['legacy', 'tuf', 'supa']) {
    const syncBundle = buildSyncSchemaSql({
      nodeName,
      tableMetaList: parsedMeta.tableDetails,
      fks: parsedMeta.fks,
    });
    const fullSyncSql = syncBundle.fullSql;
    for (const tbl of ['user_fishing_profiles', 'user_fish_dex', 'server_fish_records']) {
      assert.ok(fullSyncSql.includes(tbl), `3-node sync SQL (${nodeName}) must cover Wave 4 table ${tbl}`);
    }
    assert.match(syncBundle.triggersSql, /trg_sumi_sync_capture/);
    assert.match(syncBundle.functionsSql, /rpc_sumi_sync_apply/);
  }
});

test('16. Wiki VM: /me/ Empty Aquarium "Đang trống" (no false is-filled), CSS Class Parity, Logout /cauca Re-render & wikiMeServiceShop/Aquarium Parity', async () => {
  const uid = '888888888888888887';
  const now = new Date('2026-12-07T08:00:00.000Z');
  const nowMs = now.getTime();

  // 16a. wikiMeService: sparse slot_index=4 aquarium, deduped species, invalid fish filtered, started_at_ms/ready_at_ms traps, guestbook_2x_active & aquariumBuffs -> shop income!
  const makeMeDb = (aqSlots) => createMockFishingSupabase({
    users: [{ user_id: uid, username: 'WikiTester', level: 75, linh_thach: 12000 }],
    user_pets: [{ pet_id: 8701, user_id: uid, pet_type: 'cuu_vi_hong_ho', pet_name: 'Cửu Vĩ', element: 'Hỗn Độn', rarity_key: 'supreme', is_active: true, is_evolved: true, level: 90, star: 10 }],
    user_quanli_profiles: [{
      user_id: uid,
      merchant_score: 300,
      active_shifts_date: '2026-12-07',
      active_shifts_used: 2,
      active_boost_until: new Date(nowMs + 2 * 3600000).toISOString(),
      active_boost_lt_pct: 30,
      active_guestbook_2x_until: new Date(nowMs + 2 * 3600000).toISOString(),
      sea_supply_until: new Date(nowMs + 10 * 3600000).toISOString(),
    }],
    user_shops: [{
      shop_id: 1,
      user_id: uid,
      slot_index: 1,
      shop_type: 'seafood_sushi',
      eff_level: 8,
      rep_level: 8,
      cap_level: 8,
      pending_lt: 0,
      condition_pct: 100,
      last_settled_at: new Date(nowMs - 4 * 3600000).toISOString(),
    }],
    user_fishing_profiles: [{
      user_id: uid,
      rod_tier: 4,
      selected_ground_id: 'ground_4',
      selected_bait_id: 'bait_dan_huong',
      active_traps_json: [{
        trap_index: 2,
        ground_id: 'ground_4',
        started_at_ms: nowMs - 7 * 3600000,
        ready_at_ms: nowMs - 3600000,
      }],
      aquarium_slots_json: aqSlots,
      fish_bag_json: [
        { fish_id: 'fish_p1_nguyet_ly', qty: 3, is_golden: true, weight_kg: 2.75 },
        { fish_id: 'ghost_invalid_fish', qty: 9 },
      ],
    }],
  });

  const meEmptyAq = await getWikiMeSnapshot(uid, { id: uid, username: 'WikiTester' }, { supabase: makeMeDb([]), now });
  const sparseAq = [
    { slot_index: 4, fish_id: 'fish_p1_nguyet_ly', weight_kg: 2.75, is_golden: true },
    { slot_index: 5, fish_id: 'fish_p1_nguyet_ly', weight_kg: 1.5 }, // duplicate species -> filtered!
    { slot_index: 2, fish_id: 'nonexistent_fish_id' }, // invalid ID -> filtered!
  ];
  const meOneAq = await getWikiMeSnapshot(uid, { id: uid, username: 'WikiTester' }, { supabase: makeMeDb(sparseAq), now });
  const meSixAq = await getWikiMeSnapshot(
    uid,
    { id: uid, username: 'WikiTester' },
    { supabase: makeMeDb(FISH_CATALOG.slice(0, 6).map((f) => f.fish_id)), now },
  );

  assert.equal(meOneAq.quanli.active_shifts.guestbook_2x_active, true);
  assert.ok(meOneAq.quanli.active_shifts.active_guestbook_2x_until);
  assert.equal(meOneAq.fishing.active_traps.length, 1);
  assert.equal(meOneAq.fishing.active_traps[0].trap_index, 2);
  assert.equal(meOneAq.fishing.active_traps[0].ready, true);
  assert.equal(meOneAq.fishing.fish_bag.length, 1);
  assert.equal(meOneAq.fishing.fish_bag[0].golden_qty, 3);
  assert.equal(meOneAq.fishing.fish_bag[0].best_weight_kg, 2.75);

  assert.equal(meOneAq.fishing.aquarium.active_slots, 1);
  assert.equal(meOneAq.fishing.aquarium.slots[3].occupied, true);
  assert.equal(meOneAq.fishing.aquarium.slots[3].slot_index, 4);
  assert.equal(meOneAq.fishing.aquarium.slots[3].weight_kg, 2.75);
  assert.equal(meOneAq.fishing.aquarium.slots[0].occupied, false);
  assert.equal(meOneAq.fishing.aquarium.slots[0].fish_id, null);

  assert.ok(
    meSixAq.quanli.shops[0].projected_stored_lt > meEmptyAq.quanli.shops[0].projected_stored_lt,
    `6-slot Aquarium (+6% Seafood Shop) must increase projected_stored_lt (${meSixAq.quanli.shops[0].projected_stored_lt} > ${meEmptyAq.quanli.shops[0].projected_stored_lt})`,
  );

  // 16b. CSS Class Selector Parity & Mobile Banner Media Query
  const css = fs.readFileSync(path.join(WIKI_DIR, 'styles.css'), 'utf8');
  for (const requiredClass of [
    '.fishing-hero-overlay',
    '.fishing-kpi-box',
    '.fishing-gear-icon',
    '.ql-synergy-callout',
    '.ql-synergy-callout img',
    '.aquarium-slot.is-filled',
  ]) {
    assert.ok(css.includes(requiredClass), `Missing CSS rule for ${requiredClass} in styles.css`);
  }
  assert.match(css, /@media\s*\(max-width:\s*600px\)\s*\{[\s\S]*?\.season-banner-img,\s*\.fishing-hero-img\s*\{\s*aspect-ratio:\s*16\s*\/\s*9;\s*min-height:\s*180px;/);

  const commandsJson = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'commands.json'), 'utf8'));
  const caucaCmd = commandsJson.commands.find((c) => c.id === 'cauca');
  assert.ok(caucaCmd, 'Missing /cauca in commands.json');
  assert.equal(caucaCmd.modals_storage.modal_inputs.length, 6, '/cauca must document all 6 BotGhost modals (3 Fishing + 3 Pond) in commands.json');

  // 16c. VM test: /me/ Fishing Tab renders 1 filled slot (slot #4) and 5 empty slots ("Đang trống", NO false "is-filled", NO fake buff text) + /cauca/ Sea Boss & Logout re-render!
  const fishingJson = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'fishing.json'), 'utf8'));
  const appCode = fs.readFileSync(path.join(WIKI_DIR, 'app.js'), 'utf8')
    .replace(/\bboot\(\);\s*bootPortalExtras\(\)\.catch\([\s\S]*?\);\s*$/, '');

  const domMap = new Map();
  const mkEl = (id = '') => {
    const listeners = {};
    return {
      id,
      innerHTML: '',
      textContent: '',
      value: '',
      dataset: { portalPage: 'me' },
      style: {},
      options: [],
      selectedOptions: [{ dataset: { hn: '0' }, textContent: '' }],
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      setAttribute() {},
      addEventListener(ev, fn) { listeners[ev] = fn; },
      trigger(ev) { return listeners[ev]?.(); },
      querySelectorAll: () => [],
      querySelector: () => null,
    };
  };
  for (const id of [
    'me-auth-notice', 'me-root', 'me-tab-panel', 'wiki-auth-slot', 'codex-index-bar', 'toast',
    'cauca-hero', 'cauca-grounds', 'cauca-tools', 'cauca-rods', 'cauca-baits',
    'fish-q', 'fish-ground', 'fish-rar', 'fish-tension', 'fish-summary', 'fish-grid',
    'cauca-bosses', 'cauca-aquarium', 'cauca-dishes',
  ]) {
    domMap.set(id, mkEl(id));
  }
  const logoutBtn = mkEl('wiki-logout-btn');
  domMap.set('wiki-logout-btn', logoutBtn);

  const vmCtx = {
    window: { matchMedia: () => ({ matches: true }), addEventListener() {}, requestIdleCallback: (f) => f() },
    document: {
      body: { dataset: { portalPage: 'me' }, style: {} },
      getElementById: (id) => domMap.get(id) || null,
      querySelector: () => ({ content: 'v22w4' }),
      querySelectorAll: () => [],
      addEventListener() {},
    },
    location: { pathname: '/me/', search: '', hash: '', href: 'https://wiki.thodong.com/me/' },
    history: { replaceState() {} },
    localStorage: { getItem: () => '0', setItem() {} },
    navigator: {},
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }),
    Image: class {},
    requestAnimationFrame: (f) => f(),
    setTimeout: () => 0,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    performance: { now: () => 100 },
    URLSearchParams, Date, Math, Number, String, Boolean, Array, Object, Map, Set, RegExp, JSON, Promise, Error, encodeURIComponent, decodeURIComponent,
  };
  vmCtx.globalThis = vmCtx;
  vm.runInNewContext(`${appCode}\nthis.__w4 = { STATE, renderMePage, renderCaucaPage, renderAuthSlot, FRIENDLY_CONSUMABLE_NAMES };`, vmCtx);

  for (const key of [
    'dish_tien_ngu_supply_box', 'dish_linh_ngu_sashimi', 'dish_hoang_kim_ca_nuong',
    'dish_tuyet_lien_hai_sam', 'item_ngu_linh_chau', 'bait_ngu_sac', 'bait_dan_huong', 'bait_huyet_long',
  ]) {
    assert.ok(vmCtx.__w4.FRIENDLY_CONSUMABLE_NAMES[key], `Missing ${key} in FRIENDLY_CONSUMABLE_NAMES`);
  }

  vmCtx.__w4.STATE.fishing = {
    ...fishingJson,
    fish: fishingJson.fish.map((f) => ({ ...f, _blob: `${f.fish_id} ${f.name}`.toLowerCase() })),
  };
  vmCtx.__w4.STATE.auth = { ok: true, configured: true, authenticated: true, user: { id: uid, global_name: 'WikiTester' } };
  vmCtx.__w4.STATE.me = meOneAq;
  vmCtx.__w4.STATE.meTab = 'fishing';
  vmCtx.__w4.renderMePage();

  const fishingTabHtml = domMap.get('me-root').innerHTML;
  const filledMatches = [...fishingTabHtml.matchAll(/class="aquarium-slot is-filled"/g)];
  const emptyMatches = [...fishingTabHtml.matchAll(/Đang trống/g)];
  assert.equal(filledMatches.length, 1, 'Exactly 1 occupied slot must have .is-filled');
  assert.equal(emptyMatches.length, 5, 'All 5 empty slots must render "Đang trống"');
  assert.match(fishingTabHtml, /<div style="min-width:0">/);
  assert.match(fishingTabHtml, /<img src="https:\/\/cdn\.thodong\.com\//);

  // Switch portalPage to 'cauca': verify +15–25% kg, zero fake LT on Sea Boss cards, and logout re-renders /cauca/ clearing owned fish badges!
  vmCtx.document.body.dataset.portalPage = 'cauca';
  vmCtx.location.pathname = '/cauca/';
  vmCtx.__w4.STATE.me = {
    ...meOneAq,
    codex: {
      owned: { fish: { fish_p1_nguyet_ly: { owned: true, catch_count: 3 } } },
      index_stats: { overall: { owned: 1, total: 40, pct: 2.5 } },
    },
  };
  vmCtx.__w4.renderCaucaPage();
  assert.match(domMap.get('cauca-hero').innerHTML, /class="fishing-hero-overlay"/);
  assert.match(domMap.get('cauca-hero').innerHTML, /class="fishing-kpi-box"/);
  assert.match(domMap.get('cauca-hero').innerHTML, /\+15–25% kg khi khắc chuẩn/);
  assert.match(domMap.get('cauca-tools').innerHTML, /class="fishing-gear-icon"/);
  assert.equal(/LT \(trong trần/i.test(domMap.get('cauca-bosses').innerHTML), false, 'Sea Boss cards must NOT show fake +lt_bonus LT');
  assert.equal(/undefined|NaN/.test(domMap.get('cauca-bosses').innerHTML), false, 'Sea Boss cards must NOT render undefined or NaN');
  assert.match(domMap.get('fish-grid').innerHTML, /\[Đã Câu\]/, 'Authenticated /cauca/ must show [Đã Câu] badge before logout');

  vmCtx.__w4.renderAuthSlot();
  await logoutBtn.trigger('click');
  assert.equal(/\[Đã Câu\]/.test(domMap.get('fish-grid').innerHTML), false, 'Logging out on /cauca/ must re-render fish grid and clear [Đã Câu] badges');
});
