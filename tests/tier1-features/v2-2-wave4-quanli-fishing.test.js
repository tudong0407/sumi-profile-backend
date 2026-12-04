import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { buildWave4Sql } from '../../scripts/migrate_v2_2_wave4.mjs';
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
  NHIEM_NHIEM_BOT_ID,
} from '../../src/data/catalog.js';
import {
  FISHING_DAILY_CASTS,
  FISHING_DAILY_TRAPS,
  FISHING_MARKET_DAILY_LT_HARD_CAP,
  AQUARIUM_MAX_SLOTS,
  FISHING_GROUNDS,
  FISHING_RODS,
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
  manageFishTraps,
  sellFishMarket,
  fishingShopAction,
  cookTienTruDish,
  giftFishToPet,
  manageAquarium,
} from '../../src/services/fishingService.js';
import { getServerLeaderboard, clearLeaderboardCache } from '../../src/services/leaderboardService.js';
import { getWikiMeSnapshot } from '../../src/services/wikiMeService.js';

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
    'https://wiki.thodong.com/cauca/',
  ]) {
    assert.ok(ccStr.includes(token), `Missing ${token} in /cauca BotGhost graph`);
  }

  const quanli = buildQuanliV22Command();
  const { els: qlEls } = assertStrictBotGhostGraph(quanli, '/quanli');
  const qlStr = JSON.stringify(qlEls);
  for (const shiftId of ['ql_shift_chef', 'ql_shift_vip_tea', 'ql_shift_festival_drum']) {
    assert.ok(qlEls.some((e) => e.id === shiftId), `Missing Row 3 button ${shiftId} in /quanli`);
  }
  assert.ok(qlStr.includes('/api/quanli/shift/start'));
  assert.ok(qlStr.includes('/api/quanli/shift/resolve'));
  // Ensure 100% of existing /quanli Row 1 & Row 2 controls are preserved
  for (const preserved of ['ql_sel_action', 'ql_btn_claim', 'ql_btn_unlock', 'ql_btn_vac', 'ql_btn_logs', 'ql_btn_web']) {
    assert.ok(qlEls.some((e) => e.id === preserved), `Preserved node ${preserved} missing in /quanli`);
  }

  const top = buildTopV22Command();
  const { els: topEls } = assertStrictBotGhostGraph(top, '/top');
  const optNode = topEls.find((e) => e.type === 'option' && e.data?.data?.name === 'bang_xep_hang');
  assert.ok(optNode, 'Missing bang_xep_hang option on /top');
  assert.ok(optNode.data.data.choices.includes('fishing'), 'Missing fishing choice on /top');
  assert.ok(optNode.data.data.choices.includes('merchant'), 'Missing merchant choice on /top');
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
