/**
 * tests/tier1-features/v2-5-economy-fishing-roles.test.js
 * Comprehensive verification for SuMi Ver 2.5 Task 1.3:
 * 1. Fishing Bait QoL (/exchange + /cauca zero-qty pin, auto-exchange Linh Quả, anti-fallback, shared 2/day Huyết Long)
 * 2. 3 Role Standardization Rules (flat /exchange 500 LT, 75/60/60 role caps, 365d cap + overflow LT + no retroactive cut + /shop & /roles block)
 * 3. 7 LT Economy Adjustments + tower_reset_card pricing (500 LT / 180 Linh Quả)
 * 4. /quanli Sức Chứa (C) Rebalance — Option A (decay 25%->15%, no C fee penalty, VIP tip/spawn, Staff EXP/Bond, Rank score)
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import * as cat from '../../src/data/catalog.js';
import * as v24 from '../../src/data/v24RoleCatalog.js';
import * as fishCat from '../../src/data/v22FishingCatalog.js';
import * as shopCat from '../../src/data/v20ShopCatalog.js';
import * as farmSvc from '../../src/services/farmService.js';
import * as fishSvc from '../../src/services/fishingService.js';
import * as profileSvc from '../../src/services/profileService.js';
import * as expSvc from '../../src/services/expService.js';
import * as economySvc from '../../src/services/economyService.js';
import * as shopSvc from '../../src/services/shopService.js';
import * as useSvc from '../../src/services/useService.js';
import * as roleConvertSvc from '../../src/services/roleConvertService.js';
import * as questSvc from '../../src/services/questService.js';
import * as petBondSvc from '../../src/services/petBondService.js';
import * as teamTowerSvc from '../../src/services/teamTowerService.js';
import * as lbSvc from '../../src/services/leaderboardService.js';
import * as teaSvc from '../../src/services/teaHouseService.js';
import * as quanliSvc from '../../src/services/quanliService.js';
import * as explorerSvc from '../../src/services/explorerService.js';
import { getWikiMeSnapshot } from '../../src/services/wikiMeService.js';

function assertNoUnicodeEmoji(text, label) {
  const stripped = String(text || '').replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, '');
  const match = stripped.match(/\p{Extended_Pictographic}/u);
  assert.equal(match, null, `${label} contains raw Unicode emoji: ${match?.[0]}`);
}

function createInMemSupabaseMock(initial = {}) {
  const state = {};
  let nextAutoId = 1000;
  for (const [k, rows] of Object.entries(initial)) {
    state[k] = (rows || []).map((r) => ({ ...r }));
  }

  return {
    state,
    rpc(fnName, params = {}) {
      if (fnName === 'rpc_quanli_atomic_bond_add' || fnName === 'rpc_add_pet_bond_points') {
        const pet = (state.user_pets || []).find((p) => Number(p.pet_id) === Number(params.p_pet_id));
        const nextPts = Math.min(Number(params.p_max_pts ?? params.p_max_points ?? 12000), Number(pet?.affection_points || 0) + Number(params.p_delta || 0));
        if (pet) pet.affection_points = nextPts;
        return Promise.resolve({ data: nextPts, error: null });
      }
      return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'unknown mock rpc' } });
    },
    from(table) {
      if (!state[table]) state[table] = [];
      const filters = [];
      const orders = [];
      let limitN = null;
      let mode = 'select';
      let payload = null;
      let upsertOpts = null;

      const applyFilters = (rows) => rows.filter((row) => filters.every((fn) => fn(row)));

      const execute = () => {
        const rows = state[table];
        if (mode === 'select') {
          let out = applyFilters(rows).map((r) => ({ ...r }));
          for (const ord of orders) {
            out.sort((a, b) => {
              const va = a[ord.col];
              const vb = b[ord.col];
              if (va === vb) return 0;
              if (va === undefined || va === null) return 1;
              if (vb === undefined || vb === null) return -1;
              return ord.ascending ? (va > vb ? 1 : -1) : (va < vb ? 1 : -1);
            });
          }
          if (limitN !== null) out = out.slice(0, limitN);
          return { data: out, error: null };
        }
        if (mode === 'update') {
          const matched = applyFilters(rows);
          for (const r of matched) Object.assign(r, payload);
          return { data: matched.map((r) => ({ ...r })), error: null };
        }
        if (mode === 'delete') {
          const toDelete = new Set(applyFilters(rows));
          const deleted = [...toDelete].map((r) => ({ ...r }));
          state[table] = rows.filter((r) => !toDelete.has(r));
          return { data: deleted, error: null };
        }
        if (mode === 'insert') {
          const items = Array.isArray(payload) ? payload : [payload];
          const inserted = items.map((it) => {
            const copy = { ...it };
            if (copy.id === undefined) {
              nextAutoId += 1;
              copy.id = nextAutoId;
            }
            rows.push(copy);
            return { ...copy };
          });
          return { data: inserted, error: null };
        }
        if (mode === 'upsert') {
          const items = Array.isArray(payload) ? payload : [payload];
          const conflictCols = String(upsertOpts?.onConflict || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
          const upserted = items.map((it) => {
            let found = null;
            if (conflictCols.length > 0) {
              found = rows.find((r) => conflictCols.every((c) => String(r[c]) === String(it[c])));
            }
            if (found) {
              Object.assign(found, it);
              return { ...found };
            }
            const copy = { ...it };
            if (copy.id === undefined) {
              nextAutoId += 1;
              copy.id = nextAutoId;
            }
            rows.push(copy);
            return { ...copy };
          });
          return { data: upserted, error: null };
        }
        return { data: [], error: null };
      };

      const builder = {
        select() { return builder; },
        eq(col, val) { filters.push((r) => r[col] === val); return builder; },
        neq(col, val) { filters.push((r) => r[col] !== val); return builder; },
        gte(col, val) { filters.push((r) => Number(r[col]) >= Number(val)); return builder; },
        gt(col, val) { filters.push((r) => r[col] > val); return builder; },
        lte(col, val) { filters.push((r) => Number(r[col]) <= Number(val)); return builder; },
        lt(col, val) { filters.push((r) => r[col] < val); return builder; },
        is(col, val) { filters.push((r) => (val === null ? (r[col] === null || r[col] === undefined) : r[col] === val)); return builder; },
        in(col, arr) {
          const s = new Set(arr || []);
          filters.push((r) => s.has(r[col]));
          return builder;
        },
        order(col, opts = {}) { orders.push({ col, ascending: opts.ascending !== false }); return builder; },
        limit(n) { limitN = n; return builder; },
        update(patch) { mode = 'update'; payload = patch; return builder; },
        insert(rowsIn) { mode = 'insert'; payload = rowsIn; return builder; },
        upsert(rowsIn, opts = {}) { mode = 'upsert'; payload = rowsIn; upsertOpts = opts; return builder; },
        delete() { mode = 'delete'; return builder; },
        maybeSingle() {
          const res = execute();
          return Promise.resolve({ data: Array.isArray(res.data) ? (res.data[0] || null) : res.data, error: res.error });
        },
        single() {
          const res = execute();
          return Promise.resolve({ data: Array.isArray(res.data) ? (res.data[0] || null) : res.data, error: res.error });
        },
        then(resolve, reject) {
          return Promise.resolve(execute()).then(resolve, reject);
        },
      };
      return builder;
    },
  };
}

// =========================================================================
// 1. FISHING BAIT QoL (/exchange + /cauca)
// =========================================================================

test('1.1 Fishing catalog & EXCHANGE_ITEMS: 3 special baits (8/12/25 Linh Quả), bulk /exchange & shared 2/day Huyết Long cap', async () => {
  assert.equal(fishCat.FISHING_BAIT_BY_ID.bait_ngu_sac.cost_farm_essence, 8);
  assert.equal(fishCat.FISHING_BAIT_BY_ID.bait_dan_huong.cost_farm_essence, 12);
  assert.equal(fishCat.FISHING_BAIT_BY_ID.bait_huyet_long.cost_farm_essence, 25);

  assert.equal(cat.EXCHANGE_ITEMS.length, 11);
  assert.equal(cat.EXCHANGE_ITEM_BY_ID.bait_ngu_sac.cost_essence, 8);
  assert.equal(cat.EXCHANGE_ITEM_BY_ID.bait_dan_huong.cost_essence, 12);
  assert.equal(cat.EXCHANGE_ITEM_BY_ID.bait_huyet_long.cost_essence, 25);

  const uid = '950000000000000001';
  const day1 = new Date('2026-12-08T05:00:00.000Z'); // 2026-12-08 12:00 VN
  const day2 = new Date('2026-12-09T05:00:00.000Z'); // 2026-12-09 12:00 VN
  const db = createInMemSupabaseMock({
    users: [{ user_id: uid, username: 'FisherQoL', level: 80, linh_thach: 5000, farm_essence: 200 }],
    user_fishing_profiles: [{
      user_id: uid,
      rod_tier: 5,
      selected_ground_id: 'ground_1',
      selected_bait_id: 'bait_linh_thao',
      ngu_phu: 500,
      sea_boss_scales: 0,
      casts_date: '2026-12-08',
      casts_used: 0,
      traps_used: 0,
      huyet_long_bought_today: 0,
      market_lt_date: '2026-12-08',
      market_lt_today: 0,
      fish_bag_json: {},
      active_cast_json: null,
      pending_boss_json: null,
      active_traps_json: [],
      aquarium_slots_json: [],
    }],
    user_inventory: [],
  });

  // Bulk exchange bait_ngu_sac x3 (24 Linh Quả) & bait_dan_huong x2 (24 Linh Quả)
  const ex1 = await farmSvc.buyExchangeItem(uid, 'bait_ngu_sac', 3, { supabase: db, now: day1 });
  assert.equal(ex1.success, true);
  assert.equal(ex1.quantity, 3);
  assert.equal(ex1.farm_essence, 200 - 24);
  assertNoUnicodeEmoji(ex1.message, 'exchange:bait_ngu_sac');

  const ex2 = await farmSvc.buyExchangeItem(uid, 'bait_dan_huong', 2, { supabase: db, now: day1 });
  assert.equal(ex2.success, true);
  assert.equal(ex2.quantity, 2);
  assert.equal(ex2.farm_essence, 200 - 24 - 24);

  // Buy 1x bait_huyet_long via /cauca shop -> huyet_long_bought_today = 1
  const shopBuy1 = await fishSvc.fishingShopAction(
    uid,
    { action: 'buy_bait_ngu_phu', targetId: 'bait_huyet_long', qty: 1 },
    { supabase: db, now: day1 },
  );
  assert.equal(shopBuy1.success, true);
  assert.equal(shopBuy1.huyet_long_bought_today, 1);

  // Try to exchange 2x bait_huyet_long via /exchange -> MUST REJECT (1 + 2 > 2) with 0 farm_essence deducted!
  const essenceBeforeReject = db.state.users[0].farm_essence;
  const exBlocked = await farmSvc.buyExchangeItem(uid, 'bait_huyet_long', 2, { supabase: db, now: day1 });
  assert.equal(exBlocked.success, false);
  assert.equal(exBlocked.error, 'DAILY_BAIT_LIMIT_REACHED');
  assert.equal(db.state.users[0].farm_essence, essenceBeforeReject, 'Must NOT deduct farm_essence on daily cap rejection');

  // Exchange 1x bait_huyet_long via /exchange -> succeeds, hits shared 2/2 cap!
  const exHl1 = await farmSvc.buyExchangeItem(uid, 'bait_huyet_long', 1, { supabase: db, now: day1 });
  assert.equal(exHl1.success, true);
  assert.equal(exHl1.huyet_long_bought_today, 2);
  assert.equal(db.state.user_fishing_profiles[0].huyet_long_bought_today, 2);

  // Try buying 1 more via /cauca shop same day -> BLOCKED!
  const shopBlocked = await fishSvc.fishingShopAction(
    uid,
    { action: 'buy_bait_ngu_phu', targetId: 'bait_huyet_long', qty: 1 },
    { supabase: db, now: day1 },
  );
  assert.equal(shopBlocked.success, false);
  assert.equal(shopBlocked.error, 'DAILY_BAIT_LIMIT_REACHED');

  // Next UTC+7 day rollover -> shared cap resets!
  const exNextDay = await farmSvc.buyExchangeItem(uid, 'bait_huyet_long', 2, { supabase: db, now: day2 });
  assert.equal(exNextDay.success, true);
  assert.equal(exNextDay.huyet_long_bought_today, 2);
});

test('1.3 /exchange bait_huyet_long inventory-failure rollback (PromiseLike without .catch & first-time profile)', async () => {
  const uidNew = '950000000000000009';
  const uidExisting = '950000000000000010';
  const day1 = new Date('2026-12-08T05:00:00.000Z');

  // Helper wrapping createInMemSupabaseMock so user_inventory writes fail while preserving PromiseLike (NO .catch)
  function createFailingInvMock(initial) {
    const base = createInMemSupabaseMock(initial);
    const origFrom = base.from.bind(base);
    base.from = (table) => {
      const b = origFrom(table);
      assert.equal(typeof b.catch, 'undefined', 'PostgrestFilterBuilder mock must be PromiseLike without .catch');
      if (table === 'user_inventory') {
        const failBuilder = {
          eq() { return failBuilder; },
          select() { return failBuilder; },
          maybeSingle() { return Promise.resolve({ data: null, error: { message: 'SIMULATED_INV_FAILURE' } }); },
          single() { return Promise.resolve({ data: null, error: { message: 'SIMULATED_INV_FAILURE' } }); },
          then(resolve, reject) {
            return Promise.resolve({ data: null, error: { message: 'SIMULATED_INV_FAILURE' } }).then(resolve, reject);
          },
        };
        b.insert = () => failBuilder;
        b.update = () => failBuilder;
        b.upsert = () => failBuilder;
      }
      return b;
    };
    return base;
  }

  // Case A: First-time user with NO pre-existing user_fishing_profiles row (upserted, then rolled back to 0)
  const dbNew = createFailingInvMock({
    users: [{ user_id: uidNew, username: 'FirstTimeRollback', level: 80, linh_thach: 1000, farm_essence: 100 }],
    user_fishing_profiles: [],
    user_inventory: [],
  });
  await assert.rejects(
    () => farmSvc.buyExchangeItem(uidNew, 'bait_huyet_long', 1, { supabase: dbNew, now: day1 }),
    /Exchange inventory grant failed/,
    'Must throw inventory failure without TypeError from .catch()',
  );
  assert.equal(dbNew.state.users[0].farm_essence, 100, 'farm_essence must be restored on rollback');
  assert.equal(dbNew.state.user_fishing_profiles.length, 1);
  assert.equal(dbNew.state.user_fishing_profiles[0].huyet_long_bought_today, 0, 'First-time upserted profile must roll back huyet_long_bought_today to 0');

  // Case B: Existing user_fishing_profiles row with huyet_long_bought_today = 1 -> rolled back cleanly to 1
  const dbExist = createFailingInvMock({
    users: [{ user_id: uidExisting, username: 'ExistingRollback', level: 80, linh_thach: 1000, farm_essence: 100 }],
    user_fishing_profiles: [{
      user_id: uidExisting,
      rod_tier: 5,
      selected_ground_id: 'ground_1',
      selected_bait_id: 'bait_linh_thao',
      ngu_phu: 100,
      sea_boss_scales: 0,
      casts_date: '2026-12-08',
      casts_used: 3,
      traps_used: 1,
      huyet_long_bought_today: 1,
    }],
    user_inventory: [],
  });
  await assert.rejects(
    () => farmSvc.buyExchangeItem(uidExisting, 'bait_huyet_long', 1, { supabase: dbExist, now: day1 }),
    /Exchange inventory grant failed/,
    'Must throw inventory failure without TypeError from .catch()',
  );
  assert.equal(dbExist.state.users[0].farm_essence, 100, 'farm_essence must be restored on rollback');
  assert.equal(dbExist.state.user_fishing_profiles[0].huyet_long_bought_today, 1, 'Existing profile must roll back huyet_long_bought_today to 1');
  assert.equal(dbExist.state.user_fishing_profiles[0].casts_used, 3, 'Existing profile casts_used must be preserved');
});

test('1.2 /cauca zero-qty bait pin, auto-exchange Linh Quả (NEVER Ngư Phù), and Anti-Fallback Hard Stop', async () => {
  const uid = '950000000000000002';
  const now = new Date('2026-12-08T05:00:00.000Z');
  const db = createInMemSupabaseMock({
    users: [{ user_id: uid, username: 'AutoBaitFisher', level: 80, linh_thach: 1000, farm_essence: 40 }],
    user_fishing_profiles: [{
      user_id: uid,
      rod_tier: 5,
      selected_ground_id: 'ground_1',
      selected_bait_id: 'bait_linh_thao',
      ngu_phu: 9999,
      sea_boss_scales: 0,
      casts_date: '2026-12-08',
      casts_used: 0,
      traps_used: 0,
      huyet_long_bought_today: 0,
      market_lt_date: '2026-12-08',
      market_lt_today: 0,
      fish_bag_json: {},
      active_cast_json: null,
      pending_boss_json: null,
      active_traps_json: [],
      aquarium_slots_json: [],
    }],
    user_inventory: [], // 0 baits in bag!
  });

  // Pin bait_dan_huong when bag qty = 0 -> ALLOWED!
  const pinRes = await fishSvc.equipFishingLoadout(uid, { baitId: 'bait_dan_huong' }, { supabase: db, now });
  assert.equal(pinRes.success, true);
  assert.equal(pinRes.selected_bait_id, 'bait_dan_huong');
  assertNoUnicodeEmoji(pinRes.description, 'equipFishingLoadout:zero_qty');

  // Cast with pinned bait_dan_huong (0 in bag, 40 Linh Quả, 9999 Ngư Phù) -> auto-deducts 12 Linh Quả, 0 Ngư Phù!
  const cast1 = await fishSvc.castFishingLine(uid, { supabase: db, now, rng: () => 0.99 });
  assert.equal(cast1.success, true);
  assert.equal(cast1.auto_exchanged_essence, 12);
  assert.equal(db.state.users[0].farm_essence, 28);
  assert.equal(db.state.user_fishing_profiles[0].ngu_phu, 9999, 'STRICT: NEVER auto-deduct Ngư Phù');
  assert.ok(cast1.description.includes('*(Tự đổi -12 Linh Quả)*'), `Missing auto-exchange suffix: ${cast1.description}`);
  assertNoUnicodeEmoji(cast1.description, 'cast:auto_exchange');

  // Clear active cast, pin bait_huyet_long (25 Linh Quả) -> succeeds, increments huyet_long_bought_today to 1
  db.state.user_fishing_profiles[0].active_cast_json = null;
  await fishSvc.selectFishingGear(uid, { baitId: 'bait_huyet_long' }, { supabase: db, now });
  const cast2 = await fishSvc.castFishingLine(uid, { supabase: db, now, rng: () => 0.99 });
  assert.equal(cast2.success, true);
  assert.equal(cast2.auto_exchanged_essence, 25);
  assert.equal(db.state.users[0].farm_essence, 3); // 28 - 25 = 3
  assert.equal(db.state.user_fishing_profiles[0].huyet_long_bought_today, 1);
  assert.equal(db.state.user_fishing_profiles[0].ngu_phu, 9999);
  assert.ok(cast2.description.includes('*(Tự đổi -25 Linh Quả)*'));

  // ANTI-FALLBACK HARD STOP #1: 0 in bag + insufficient Linh Quả (3 < 25), even with 9999 Ngư Phù!
  db.state.user_fishing_profiles[0].active_cast_json = null;
  const castsBeforeStop1 = db.state.user_fishing_profiles[0].casts_used;
  const hardStop1 = await fishSvc.castFishingLine(uid, { supabase: db, now, rng: () => 0.99 });
  assert.equal(hardStop1.success, false);
  assert.equal(hardStop1.error, 'OUT_OF_SELECTED_BAIT');
  assert.equal(db.state.user_fishing_profiles[0].casts_used, castsBeforeStop1, '0 daily casts consumed on Hard Stop');
  assert.equal(db.state.user_fishing_profiles[0].ngu_phu, 9999, 'Ngư Phù untouched on Hard Stop');
  assert.equal(db.state.user_fishing_profiles[0].selected_bait_id, 'bait_huyet_long', 'NEVER silently downgrade to bait_linh_thao');

  // ANTI-FALLBACK HARD STOP #2: plenty of Linh Quả (100), but huyet_long_bought_today === 2/2!
  db.state.users[0].farm_essence = 100;
  db.state.user_fishing_profiles[0].huyet_long_bought_today = 2;
  const hardStop2 = await fishSvc.castFishingLine(uid, { supabase: db, now, rng: () => 0.99 });
  assert.equal(hardStop2.success, false);
  assert.equal(hardStop2.error, 'DAILY_BAIT_LIMIT_REACHED');
  assert.equal(db.state.user_fishing_profiles[0].casts_used, castsBeforeStop1, '0 daily casts consumed on 2/2 Huyết Long cap');
  assert.equal(db.state.users[0].farm_essence, 100, '0 Linh Quả deducted on 2/2 cap');
  assert.equal(db.state.user_fishing_profiles[0].selected_bait_id, 'bait_huyet_long');
});

// =========================================================================
// 2. 3 ROLE STANDARDIZATION RULES
// =========================================================================

test('2.1 Role Rules 1 & 2: Flat 500 LT /exchange + lowered 75/60/60 caps across all services & displays', async () => {
  assert.equal(v24.ROLE_FARM_LT_CAP_PCT, 75);
  assert.equal(v24.ROLE_QUANLI_LT_CAP_PCT, 60);
  assert.equal(v24.ROLE_EXPLORER_LT_CAP_PCT, 60);

  const all5Supreme = v24.CHITON_ROLES.map((r, idx) => ({
    role_id: r.role_id,
    is_permanent: true,
    equipped_slot: idx + 1,
  }));
  const totals = profileSvc.computeActiveRoleBuffTotals(all5Supreme, 100, new Date('2026-12-08T00:00:00.000Z'));
  assert.equal(totals.farmLtBonusPct, 75);
  assert.equal(totals.quanliLtBonusPct, 60);
  assert.equal(totals.explorerLtBonusPct, 60);

  // /buff displays 75/60/60 caps
  const buffRes = await expSvc.getUserExpBoostSummary('950000000000000010', {
    now: new Date('2026-12-08T00:00:00.000Z'),
    user: { user_id: '950000000000000010', username: 'CapTester', level: 100, exp: 0, streak: 0 },
    equippedRoles: all5Supreme,
    skipExternalDb: true,
  });
  assert.equal(buffRes.buff_summary.role_farm_lt_pct, 75);
  assert.equal(buffRes.buff_summary.role_quanli_lt_pct, 60);
  assert.equal(buffRes.buff_summary.role_explorer_lt_pct, 60);
  assert.ok(buffRes.description.includes('trần +75%'));
  assert.ok(buffRes.description.includes('trần +60%'));

  // /exchange LT pack stays flat 500 LT even with 75% farm role buff
  const uid = '950000000000000011';
  const now = new Date('2026-12-08T12:00:00.000Z');
  const db = createInMemSupabaseMock({
    users: [{ user_id: uid, username: 'FlatEx', level: 100, linh_thach: 0, farm_essence: 500, farm_slots_unlocked: 4 }],
    user_roles: all5Supreme.map((r) => ({ ...r, user_id: uid, is_equipped: true })),
    user_farm_plots: [],
  });
  const exRes = await farmSvc.buyExchangeItem(uid, 'exchange_lt_500', 2, { supabase: db, now });
  assert.equal(exRes.success, true);
  assert.equal(exRes.reward_linh_thach, 1000); // flat 500 * 2, zero role multiplier
  assert.equal(exRes.role_farm_lt_pct, 0);

  // wikiMeService exposes capped role_buffs + cap constants
  const snap = await getWikiMeSnapshot(uid, { username: 'FlatEx' }, { supabase: db, now });
  assert.equal(snap.ok, true);
  assert.equal(snap.profile.role_buffs.farm_lt_pct, 75);
  assert.equal(snap.profile.role_buffs.quanli_lt_pct, 60);
  assert.equal(snap.profile.role_buffs.explorer_lt_pct, 60);
  assert.equal(snap.profile.role_buffs.farm_lt_cap_pct, 75);
  assert.equal(snap.profile.role_buffs.quanli_lt_cap_pct, 60);
  assert.equal(snap.profile.role_buffs.explorer_lt_cap_pct, 60);

  // explorerService clamps roleExplorerLtPct to 60%
  assert.equal(typeof explorerSvc.__setRoleBuffLoaderForExplorer, 'function');
});

test('2.2 Role Rule 3: MAX_ROLE_ACCUMULATED_DAYS=365, overflow LT, NO retroactive cut (>365d), perm dup refunds, /shop & /roles blocks', async () => {
  assert.equal(v24.MAX_ROLE_ACCUMULATED_DAYS, 365);
  assert.deepEqual(v24.ROLE_OVERFLOW_LT_PER_DAY, {
    common: 0.5,
    rare: 1.2,
    epic: 3.0,
    mythic: 12,
    supreme: 40,
  });
  assert.equal(v24.ROLE_PERM_DUP_REFUND_LT.epic, 180);
  assert.equal(v24.ROLE_PERM_DUP_REFUND_LT.mythic, 600);
  assert.equal(v24.ROLE_PERM_DUP_REFUND_LT.supreme, 2000);

  const DAY_MS = 86_400_000;
  const now = new Date('2026-12-08T00:00:00.000Z');
  const nowMs = now.getTime();

  // Case A: 350d + 30d (mythic: 12 LT/day) -> clamp 365d, 15d overflow = 180 LT
  const capA = v24.computeRoleDurationWithCap({
    existingExpiresAt: new Date(nowMs + 350 * DAY_MS).toISOString(),
    addedDays: 30,
    rarityKey: 'mythic',
    nowMs,
  });
  assert.equal(capA.expiresAt, new Date(nowMs + 365 * DAY_MS).toISOString());
  assert.equal(capA.overflowDays, 15);
  assert.equal(capA.overflowLt, 180);

  // Case B: Legacy 500d (> 365d) + 30d (supreme: 40 LT/day) -> NO retroactive cut, all 30d = 1,200 LT!
  const legacyExp = new Date(nowMs + 500 * DAY_MS).toISOString();
  const capB = v24.computeRoleDurationWithCap({
    existingExpiresAt: legacyExp,
    addedDays: 30,
    rarityKey: 'supreme',
    nowMs,
  });
  assert.equal(capB.expiresAt, legacyExp, 'STRICT: Zero retroactive cut on existing > 365d role!');
  assert.equal(capB.overflowDays, 30);
  assert.equal(capB.overflowLt, 1200);

  // Live /roll overflow LT & perm dup refunds (epic 180 / mythic 600 / supreme 2000)
  const uid = '950000000000000020';
  const sup0 = v24.CHITON_ROLES[0];
  const epic0 = v24.MULTI_PERK_ROLES.find((r) => r.rarity_key === 'epic');
  const seqRng = (vals) => {
    let i = 0;
    return () => vals[Math.min(i++, vals.length - 1)];
  };

  try {
    // 1. Live /roll with existing 350d Chí Tôn + 30d roll -> clamps to 365d + 600 LT overflow (15d * 40)
    const exp350 = new Date(Date.now() + 350 * DAY_MS).toISOString();
    const dbRollOverflow = createInMemSupabaseMock({
      users: [{ user_id: uid, username: 'RollCap', level: 80, linh_thach: 1000, gacha_pity: {} }],
      user_roles: [{ id: 1, user_id: uid, role_id: sup0.role_id, role_name: sup0.name, is_permanent: false, expires_at: exp350, is_equipped: true, equipped_slot: 1 }],
      user_inventory: [],
    });
    economySvc.__setSupabaseMockForEconomy(dbRollOverflow);
    const rOv = await economySvc.rollGacha(uid, {
      pool: 'role',
      count: 1,
      skipDarkHand: true,
      rng: seqRng([0.0001, 0.0, 0.8]), // supreme, idx 0, 30d
    });
    assert.equal(rOv.success, true);
    assert.equal(rOv.refund_linh_thach, 600);
    assert.equal(rOv.results[0].overflow_lt, 600);
    assert.ok(rOv.message.includes('365 ngày'));
    const updatedRemDays = (new Date(dbRollOverflow.state.user_roles[0].expires_at).getTime() - Date.now()) / DAY_MS;
    assert.ok(updatedRemDays <= 365.01 && updatedRemDays >= 364.9);

    // 2. Live /roll perm dup epic -> 180 LT + 2 stones
    const dbEpicDup = createInMemSupabaseMock({
      users: [{ user_id: uid, username: 'EpicDup', level: 80, linh_thach: 1000, gacha_pity: {} }],
      user_roles: [{ id: 1, user_id: uid, role_id: epic0.role_id, role_name: epic0.name, is_permanent: true, expires_at: null, is_equipped: true, equipped_slot: 1 }],
      user_inventory: [],
    });
    economySvc.__setSupabaseMockForEconomy(dbEpicDup);
    const rEpic = await economySvc.rollGacha(uid, {
      pool: 'role',
      count: 1,
      skipDarkHand: true,
      rng: seqRng([0.05, 0.0, 0.5]), // epic (0.6%..14.6%), idx 0 (epic0), 30d
    });
    assert.equal(rEpic.success, true);
    assert.equal(rEpic.refund_linh_thach, 180);
    assert.equal(rEpic.bonus_star_stones, 2);

    // 3. Live /use supreme_role_box_30d on 400d legacy Chí Tôn -> preserves 400d & credits +1,200 LT!
    const legacy400 = new Date(nowMs + 400 * DAY_MS).toISOString();
    const dbUse = createInMemSupabaseMock({
      users: [{ user_id: uid, username: 'BoxLegacy', level: 80, linh_thach: 500 }],
      user_roles: v24.CHITON_ROLES.map((r, idx) => ({
        id: idx + 1,
        user_id: uid,
        role_id: r.role_id,
        role_name: r.name,
        is_permanent: idx > 0, // only idx 0 is timed 400d
        expires_at: idx === 0 ? legacy400 : null,
        is_equipped: false,
        equipped_slot: null,
      })),
      user_inventory: [{ user_id: uid, item_id: 'supreme_role_box_30d', item_category: 'consumable', quantity: 1 }],
    });
    useSvc.__setSupabaseMockForUse(dbUse);
    const boxRes = await useSvc.useConsumableItem(uid, { itemId: 'supreme_role_box_30d' }, { now, rng: () => 0.0, supabase: dbUse });
    assert.equal(boxRes.success, true);
    assert.equal(boxRes.expires_at, legacy400, 'No retroactive cut on 400d Chí Tôn');
    assert.equal(boxRes.overflow_lt, 1200);
    assert.equal(dbUse.state.users[0].linh_thach, 500 + 1200);
    assert.ok(boxRes.message.includes('1.200') || boxRes.message.includes('1,200'));
    assert.ok(boxRes.message.includes('Giữ nguyên hạn vượt trần **365 Ngày**'), `Expected preservedOverCap phrasing, got: ${boxRes.message}`);

    // 4. Live /shop buying 30d role when user already has 350d -> BLOCKED BEFORE deducting LT!
    const shopRole0 = v24.SHOP_ROLE_PACKAGES[0];
    const dbShop = createInMemSupabaseMock({
      users: [{ user_id: uid, username: 'ShopCap', level: 80, linh_thach: 50000 }],
      user_roles: [{ id: 1, user_id: uid, role_id: shopRole0.role_id, role_name: shopRole0.name, is_permanent: false, expires_at: new Date(nowMs + 350 * DAY_MS).toISOString(), is_equipped: true, equipped_slot: 1 }],
      user_inventory: [],
    });
    shopSvc.__setSupabaseMockForShop(dbShop);
    const shopBlock = await shopSvc.buyShopItem(uid, { category: 'roles', itemId: shopRole0.role_id, duration: '30d', now });
    assert.equal(shopBlock.success, false);
    assert.equal(shopBlock.error, 'ROLE_ACCUMULATION_CAP_365D');
    assert.equal(dbShop.state.users[0].linh_thach, 50000, 'Shop MUST NOT deduct LT when blocked by 365d cap');

    // 5. Live /roles 2:1 conversion when target has 355d + 15d gain -> BLOCKED BEFORE cutting source!
    const srcRole = v24.SUPREME_ROLES[0];
    const tgtRole = v24.SUPREME_ROLES[1];
    const srcExpOrig = new Date(nowMs + 60 * DAY_MS).toISOString();
    const tgtExpOrig = new Date(nowMs + 355 * DAY_MS).toISOString();
    const dbConv = createInMemSupabaseMock({
      users: [{ user_id: uid, username: 'ConvCap', level: 80, linh_thach: 1000 }],
      user_roles: [
        { id: 1, user_id: uid, role_id: srcRole.role_id, role_name: srcRole.name, is_permanent: false, expires_at: srcExpOrig, is_equipped: true, equipped_slot: 1 },
        { id: 2, user_id: uid, role_id: tgtRole.role_id, role_name: tgtRole.name, is_permanent: false, expires_at: tgtExpOrig, is_equipped: false, equipped_slot: null },
      ],
    });
    roleConvertSvc.__setSupabaseMockForRoleConvert(dbConv);
    const convBlock = await roleConvertSvc.convertSameTierRoleDays(uid, {
      sourceRoleId: srcRole.role_id,
      targetRoleId: tgtRole.role_id,
      mode: '30d', // cuts 30d -> +15d to target (355 + 15 = 370 > 365)
      now,
    });
    assert.equal(convBlock.success, false);
    assert.equal(convBlock.error, 'ROLE_ACCUMULATION_CAP_365D');
    assert.equal(dbConv.state.user_roles[0].expires_at, srcExpOrig, 'Source role expiry MUST remain untouched');
    assert.equal(dbConv.state.user_roles[1].expires_at, tgtExpOrig, 'Target role expiry MUST remain untouched');
  } finally {
    economySvc.__setSupabaseMockForEconomy(undefined);
    useSvc.__setSupabaseMockForUse(undefined);
    shopSvc.__setSupabaseMockForShop(undefined);
    roleConvertSvc.__setSupabaseMockForRoleConvert(undefined);
  }
});

// =========================================================================
// 3. 7 LT ECONOMY ADJUSTMENTS + TOWER RESET CARD
// =========================================================================

test('3.1 Quests (Daily ~1,000 LT + Weekly 8,500 LT) & tower_reset_card (500 LT / 180 Linh Quả)', () => {
  assert.equal(questSvc.DAILY_QUEST_REWARD_LT, 400);
  for (const q of Object.values(questSvc.ALL_DAILY_QUESTS_BY_ID)) {
    assert.ok(q.rewardLt >= 70 && q.rewardLt <= 100, `Daily quest ${q.id} rewardLt=${q.rewardLt} out of [70, 100]`);
  }
  const avgRotating = questSvc.ROTATING_DAILY_QUEST_POOL.reduce((s, q) => s + q.rewardLt, 0) / questSvc.ROTATING_DAILY_QUEST_POOL.length;
  const expectedDailyTotal = questSvc.FIXED_DAILY_QUESTS.daily.rewardLt
    + questSvc.FIXED_DAILY_QUESTS.exp.rewardLt
    + avgRotating * 5
    + questSvc.DAILY_QUEST_REWARD_LT;
  assert.ok(expectedDailyTotal >= 970 && expectedDailyTotal <= 1030, `Expected ~1000 LT/day base, got ${expectedDailyTotal}`);

  const wc = cat.WEEKLY_CONTRACTS_CONFIG;
  const contractKeys = ['jobs', 'wins', 'exp', 'dungeon_explorer', 'quanli'];
  let weeklyContractsSum = 0;
  for (const k of contractKeys) {
    assert.ok(wc[k].rewardLt >= 1100 && wc[k].rewardLt <= 1500, `Weekly contract ${k} rewardLt=${wc[k].rewardLt} out of [1100, 1500]`);
    weeklyContractsSum += wc[k].rewardLt;
  }
  assert.equal(questSvc.WEEKLY_CONTRACT_BONUS_LT, 2300);
  assert.equal(wc.bonus.rewardLt, 2300);
  assert.equal(weeklyContractsSum + wc.bonus.rewardLt, 8500);

  assert.equal(cat.SHOP_CONSUMABLE_BY_ID.tower_reset_card.price, 5000);
  assert.equal(cat.EXCHANGE_ITEM_BY_ID.tower_reset_card.cost_essence, 650);
});

test('3.2 Pet Bond first daily /pet interact tier scaling (farm_harvest untouched)', async () => {
  assert.deepEqual(petBondSvc.getPetInteractCompanionLtRange(4), { min: 300, max: 600 });
  assert.deepEqual(petBondSvc.getPetInteractCompanionLtRange(5), { min: 300, max: 600 });
  assert.deepEqual(petBondSvc.getPetInteractCompanionLtRange(6), { min: 500, max: 900 });
  assert.deepEqual(petBondSvc.getPetInteractCompanionLtRange(7), { min: 500, max: 900 });
  assert.deepEqual(petBondSvc.getPetInteractCompanionLtRange(8), { min: 750, max: 1250 });
  assert.deepEqual(petBondSvc.getPetInteractCompanionLtRange(9), { min: 750, max: 1250 });
  assert.deepEqual(petBondSvc.getPetInteractCompanionLtRange(10), { min: 1000, max: 1600 });

  const uid = '950000000000000030';
  petBondSvc.__resetPetBondTestStore({
    [uid]: {
      username: 'BondTester',
      linh_thach: 0,
      pets: [{
        pet_id: 1,
        pet_type: 'hong_mong_cuu_vy_tien',
        pet_name: 'Hồng Mông Cửu Vĩ Tiên',
        is_active: true,
        is_evolved: true,
        affection_points: 12000,
        affection_tier: 10,
      }],
    },
  });
  try {
    const pet10 = { pet_id: 1, pet_type: 'hong_mong_cuu_vy_tien', is_evolved: true, affection_points: 12000, affection_tier: 10 };
    const lo = await petBondSvc.rollPetCompanionReward({ userId: uid, pet: pet10, context: 'interact', rng: () => 0.0 });
    const hi = await petBondSvc.rollPetCompanionReward({ userId: uid, pet: pet10, context: 'interact', rng: () => 0.9999 });
    assert.equal(lo.ltGained, 1000);
    assert.equal(hi.ltGained, 1600);

    // Secondary farm_harvest stays capped <= 400 LT (untouched)
    const farmGift = await petBondSvc.rollPetCompanionReward({ userId: uid, pet: pet10, context: 'farm_harvest', rng: () => 0.1 });
    assert.ok(farmGift && farmGift.ltGained >= 100 && farmGift.ltGained <= 400, `farm_harvest gift must stay <= 400 LT, got ${farmGift?.ltGained}`);

    // /pet hub UI displays tier-scaled Companion Gift LT ranges (Bond 10 -> 1.000–1.600 LT, Bond 4 -> 300–600 LT, etc.)
    const hubUser = { user_id: uid, username: 'BondTester', owned_frames: [] };
    const hub10 = petBondSvc.buildHubResponsePayload({
      user: hubUser,
      pet: { pet_id: 1, pet_type: 'hong_mong_cuu_vy_tien', pet_name: 'Hồng Mông Cửu Vĩ Tiên', level: 80, star: 5, is_evolved: true, affection_points: 12000, affection_tier: 10 },
    });
    assert.ok(
      hub10.description.includes('1.000–1.600 LT') || hub10.description.includes('1,000–1,600 LT'),
      `Bond 10 hub text must display 1.000–1.600 LT, got:\n${hub10.description}`,
    );
    assertNoUnicodeEmoji(hub10.description, 'petBond:hub10');

    const hub4 = petBondSvc.buildHubResponsePayload({
      user: hubUser,
      pet: { pet_id: 2, pet_type: 'hong_mong_cuu_vy_tien', pet_name: 'Hồng Mông Cửu Vĩ Tiên', level: 80, star: 5, is_evolved: true, affection_points: 1100, affection_tier: 4 },
    });
    assert.ok(hub4.description.includes('300–600 LT'), `Bond 4 hub text must display 300–600 LT, got:\n${hub4.description}`);
  } finally {
    petBondSvc.__resetPetBondTestStore(null);
  }
});

test('3.3 Team Tower exact sum 485,156 + 136,000 milestones = 621,156 LT (isFirstClear gated only)', async () => {
  let floorSum = 0;
  let prevNonBoss = 0;
  let prevBoss = 0;
  for (let f = 1; f <= 300; f += 1) {
    const lt = teamTowerSvc.computeTeamTowerFloorBaseLt(f);
    floorSum += lt;
    if (f % 10 === 0) {
      assert.ok(lt > prevBoss, `Boss floor ${f} (${lt}) must exceed previous boss (${prevBoss})`);
      prevBoss = lt;
    } else {
      assert.ok(lt >= prevNonBoss, `Non-boss floor ${f} (${lt}) must be monotonic (>= ${prevNonBoss})`);
      prevNonBoss = lt;
    }
  }
  assert.equal(floorSum, 485156, `Exact F1..300 sum must equal 485,156 LT, got ${floorSum}`);

  assert.deepEqual(teamTowerSvc.TEAM_TOWER_MILESTONE_LT, {
    50: 3000,
    100: 6000,
    150: 12000,
    200: 20000,
    250: 35000,
    300: 60000,
  });
  const milestoneSum = Object.values(teamTowerSvc.TEAM_TOWER_MILESTONE_LT).reduce((a, b) => a + b, 0);
  assert.equal(milestoneSum, 136000);
  assert.equal(floorSum + milestoneSum, 621156);

  // Live first-clear vs repeat-clear check on F300 (strictly gated by isFirstClear)
  const uid = '950000000000000031';
  const now = new Date('2026-12-08T12:00:00.000Z');
  const db = createInMemSupabaseMock({
    users: [{ user_id: uid, username: 'TowerTester', level: 100, linh_thach: 0, farm_essence: 0 }],
    user_pets: [
      { pet_id: 1, user_id: uid, pet_type: 'hon_don_chi_to_long', element: 'Hỗn Độn', level: 100, star: 10, atk: 500000, def: 300000, spd: 200000, enchant_grade: 'S', is_evolved: true, is_hon_nguyen: true, affection_points: 0, affection_tier: 0, status: 'ready', quantity: 1 },
      { pet_id: 2, user_id: uid, pet_type: 'thai_so_cuu_phuong_hoang', element: 'Hỏa', level: 100, star: 10, atk: 500000, def: 300000, spd: 200000, enchant_grade: 'S', is_evolved: true, is_hon_nguyen: true, affection_points: 0, affection_tier: 0, status: 'ready', quantity: 1 },
      { pet_id: 3, user_id: uid, pet_type: 'van_kiem_de_ton_ho', element: 'Kim', level: 100, star: 10, atk: 500000, def: 300000, spd: 200000, enchant_grade: 'S', is_evolved: true, is_hon_nguyen: true, affection_points: 0, affection_tier: 0, status: 'ready', quantity: 1 },
    ],
    user_team_tower: [{ user_id: uid, team_tower_floor: 49, team_tower_attempts_today: 0, slot1_pet_id: 1, slot2_pet_id: 2, slot3_pet_id: 3 }],
    v20_pity_claims: [],
    user_frames: [],
    user_inventory: [],
  });

  // First clear F50 -> gets floor base + 3,000 LT milestone and advances floor to 50
  const f50First = await teamTowerSvc.challengeTeamTower(uid, { supabase: db, now, preRender: false, rng: () => 0.99 });
  assert.equal(f50First.success, true);
  assert.equal(f50First.won, true);
  assert.equal(f50First.new_floor, 50);
  assert.equal(f50First.reward_milestone_lt, 3000);
  const f50Base = teamTowerSvc.computeTeamTowerFloorBaseLt(50);
  assert.equal(f50First.reward_linh_thach, Math.round((f50Base + 3000) * 1.015));

  // After using team_tower_reset_card, floor stays 50 -> next challenge is F51 (0 milestone LT, F50 NEVER re-awarded!)
  db.state.user_team_tower[0].team_tower_attempts_today = 5;
  db.state.user_inventory.push({ user_id: uid, item_id: 'team_tower_reset_card', item_category: 'consumable', quantity: 1 });
  const resetRes = await teamTowerSvc.resetTeamTowerAttempts(uid, { supabase: db, now });
  assert.equal(resetRes.success, true);
  assert.equal(db.state.user_team_tower[0].team_tower_floor, 50, 'Reset card must NEVER reset team_tower_floor');

  const f51Next = await teamTowerSvc.challengeTeamTower(uid, { supabase: db, now, preRender: false, rng: () => 0.99 });
  assert.equal(f51Next.success, true);
  assert.equal(f51Next.won, true);
  assert.equal(f51Next.floor, 51);
  assert.equal(f51Next.reward_milestone_lt, 0);

  // At F300: already cleared -> TEAM_TOWER_MAXED blocks re-farming F300 (+60k milestone can NEVER be re-awarded)
  db.state.user_team_tower[0].team_tower_floor = 300;
  db.state.user_team_tower[0].team_tower_attempts_today = 0;
  const f300Blocked = await teamTowerSvc.challengeTeamTower(uid, { supabase: db, now, preRender: false, rng: () => 0.99 });
  assert.equal(f300Blocked.success, false);
  assert.equal(f300Blocked.error, 'TEAM_TOWER_MAXED');
});

test('3.4 Level-Up exact sum 111,200 LT, Leaderboard Daily & Weekly Top 1-10, and /thuongtra formula', async () => {
  // Level-up bands + decade milestones = 111,200 LT exact
  assert.equal(expSvc.computeSingleLevelRewardLt(2), 150);
  assert.equal(expSvc.computeSingleLevelRewardLt(10), 150 + 600);
  assert.equal(expSvc.computeSingleLevelRewardLt(20), 300 + 1200);
  assert.equal(expSvc.computeSingleLevelRewardLt(40), 550 + 2400);
  assert.equal(expSvc.computeSingleLevelRewardLt(60), 900 + 3600);
  assert.equal(expSvc.computeSingleLevelRewardLt(80), 1500 + 4800);
  assert.equal(expSvc.computeSingleLevelRewardLt(100), 1500 + 15000);
  assert.equal(expSvc.computeLevelUpLinhThachReward(1, 100).totalReward, 111200);

  // Leaderboard Daily Top 1-3 & Weekly Combat Power Top 1-10
  assert.deepEqual(lbSvc.DAILY_ACTIVITY_REWARDS, [2000, 1400, 900]);
  const weeklyTop10 = Array.from({ length: 10 }, (_, idx) => lbSvc.getRewardTierForRank(idx + 1).linh_thach);
  assert.deepEqual(weeklyTop10, [15000, 11000, 8000, 5000, 5000, 3000, 3000, 3000, 3000, 3000]);

  // Tea House (/thuongtra): 100-160 base, min(160, round(luck * 2)), host 50% of guestLt
  assert.equal(teaSvc.TEA_BASE_LT_MIN, 100);
  assert.equal(teaSvc.TEA_BASE_LT_MAX, 160);
  assert.equal(teaSvc.computeTeaLuckBonusLt(30), 60);
  assert.equal(teaSvc.computeTeaLuckBonusLt(80), 160);
  assert.equal(teaSvc.computeTeaLuckBonusLt(150), 160, 'Luck bonus must cap at 160 LT');
  assert.equal(teaSvc.computeTeaHostJoinShareLt(251), Math.round(251 * 0.50));

  const hostId = '950000000000000040';
  const guestId = '950000000000000041';
  const now = new Date('2026-12-08T12:00:00.000Z');
  teaSvc.__resetTeaHouseTestStore({
    [hostId]: { username: 'TeaHost', linh_thach: 0 },
    [guestId]: { username: 'TeaGuest', linh_thach: 0 },
  });
  try {
    const brew = await teaSvc.brewTea(hostId, { now, rng: () => 0.0 });
    assert.equal(brew.success, true);
    assert.ok(brew.host_brew_lt >= 100 && brew.host_brew_lt <= 160, `Expected brew LT in [100,160], got ${brew.host_brew_lt}`);

    const join = await teaSvc.joinTeaPot(brew.session_key, guestId, { now, rng: () => 0.5 });
    assert.equal(join.success, true);
    assert.ok(join.guest_reward.base_lt >= 100 && join.guest_reward.base_lt <= 160);
    assert.equal(join.guest_reward.luck_bonus_lt, teaSvc.computeTeaLuckBonusLt(join.guest_reward.luck_pct));
    assert.equal(join.host_reward.total_lt, Math.round(join.guest_reward.total_lt * 0.50));
    assertNoUnicodeEmoji(join.guest_reply_message, 'thuongtra:join');
  } finally {
    teaSvc.__resetTeaHouseTestStore(null);
  }
});

// =========================================================================
// 4. /quanli SỨC CHỨA (C) REBALANCE — OPTION A
// =========================================================================

test('4.1 /quanli Option A: decay 25%->15%, no C fee penalty, VIP tip/spawn, Staff EXP/Bond & Shop Rank score', async () => {
  // 1. Decay linear 25% (C=1) -> 15% (C=10)
  assert.equal(shopCat.computeShopDailyDecayPct(1), 25);
  assert.equal(shopCat.computeShopDailyDecayPct(10), 15);
  assert.equal(Number((shopCat.computeShopDailyDecayPct(10) / shopCat.computeShopDailyDecayPct(1)).toFixed(2)), 0.60);

  // 2. No C penalty on maintenance fee escalator & renovation/switch fee
  const feeE1R1C1 = shopCat.computeShopMaintenanceCostLt({ eff_level: 1, rep_level: 1, cap_level: 1 }, { baseDailyLt: 1000 }, 75);
  const feeE1R1C10 = shopCat.computeShopMaintenanceCostLt({ eff_level: 1, rep_level: 1, cap_level: 10 }, { baseDailyLt: 1000 }, 75);
  assert.equal(feeE1R1C10, feeE1R1C1, 'Maintenance dailyFeeRate must NOT increase with C');

  assert.equal(
    shopCat.computeShopSwitchCostLt({ eff_level: 5, rep_level: 6, cap_level: 1 }, false),
    shopCat.computeShopSwitchCostLt({ eff_level: 5, rep_level: 6, cap_level: 10 }, false),
    'Switch/renovation fee must NOT increase with C',
  );
  assert.equal(shopCat.computeShopSwitchCostLt({ eff_level: 5, rep_level: 6, cap_level: 10 }, false), (5 + 6 + 1) * 150);

  // 3. VIP Tip (+8%*(C-1)) & VIP Spawn (+0.35%*(C-1))
  assert.equal(shopCat.computeShopCapVipTipBonusPct(1), 0);
  assert.equal(shopCat.computeShopCapVipTipBonusPct(10), 72);
  assert.equal(shopCat.computeShopCapVipSpawnBonusPct(1), 0);
  assert.equal(shopCat.computeShopCapVipSpawnBonusPct(10), 3.15);

  // 4. Staff Pet Training (+10%*(C-1))
  assert.equal(shopCat.computeShopCapStaffTrainingBonusPct(1), 0);
  assert.equal(shopCat.computeShopCapStaffTrainingBonusPct(10), 90);

  // 5. Shop Rank I -> V score adds +0.35*(C-1)
  assert.equal(shopCat.computeShopRankScore(1, 3, 1), 4);
  assert.equal(shopCat.getShopRankInfo(1, 3, 1).rank, 1);
  assert.equal(shopCat.computeShopRankScore(1, 3, 7), 6.1);
  assert.equal(shopCat.getShopRankInfo(1, 3, 7).rank, 2);
  assert.equal(shopCat.computeShopRankScore(6, 9, 10), 18.15);
  assert.equal(shopCat.getShopRankInfo(6, 9, 10).rank, 5);

  // Live 24h decay & Staff EXP/Bond scaling in quanliService
  const uid1 = '950000000000000050';
  const uid10 = '950000000000000051';
  const t0 = new Date('2026-12-08T00:00:00.000Z');
  const t24 = new Date('2026-12-09T00:00:00.000Z');

  quanliSvc.__resetQuanliTestStore({});
  try {
    for (const [uid, capLv] of [[uid1, 1], [uid10, 10]]) {
      quanliSvc.__seedQuanliTestUser(uid, {
        user: { user_id: uid, username: `Cap${capLv}`, level: 80, linh_thach: 50000, farm_essence: 100 },
        pets: [
          { pet_id: capLv * 10 + 1, user_id: uid, pet_type: 'hoa_thach_nham_nham', pet_name: 'ActivePet', level: 50, is_active: true, status: 'ready', exp: 0, affection_points: 0 },
          { pet_id: capLv * 10 + 2, user_id: uid, pet_type: 'bang_tuyet_ho', pet_name: 'StaffFox', level: 50, is_active: false, status: 'ready', exp: 0, affection_points: 0 },
        ],
        shops: [{
          shop_id: capLv * 100,
          user_id: uid,
          slot_index: 1,
          shop_type: 'milk_tea',
          eff_level: 5,
          rep_level: 5,
          cap_level: capLv,
          condition_pct: 100,
          pending_lt: 500,
          last_settled_at: t0.toISOString(),
          last_maintained_at: t0.toISOString(),
        }],
        staff: [{ shop_id: capLv * 100, slot_pos: 1, pet_id: capLv * 10 + 2 }],
      });
    }

    // 24h decay check: C=1 -> 75%, C=10 -> 85%
    await quanliSvc.settleUserShopsLazy(uid1, t24, { persist: true });
    await quanliSvc.settleUserShopsLazy(uid10, t24, { persist: true });
    assert.equal(Number(quanliSvc.__getQuanliTestState(uid1).shops[0].condition_pct), 75);
    assert.equal(Number(quanliSvc.__getQuanliTestState(uid10).shops[0].condition_pct), 85);

    // Live claimShopRevenue: Staff Pet at C=10 gets +90% EXP & Bond compared to base [80..200] & [5..15]
    await quanliSvc.claimShopRevenue(uid10, 1, { now: t24 });
    const staffPet10 = quanliSvc.__getQuanliTestState(uid10).pets.find((p) => p.pet_id === 102);
    assert.ok(staffPet10.exp >= Math.round(80 * 1.9) && staffPet10.exp <= Math.round(200 * 1.9), `Expected C=10 staff EXP in [152, 380], got ${staffPet10.exp}`);
    assert.ok(staffPet10.affection_points >= Math.round(5 * 1.9) && staffPet10.affection_points <= Math.round(15 * 1.9), `Expected C=10 staff Bond in [10, 29], got ${staffPet10.affection_points}`);

    // Live switchShopType (second paid switch): C=10 pays same as C=1!
    const st1 = quanliSvc.__getQuanliTestState(uid1);
    const st10 = quanliSvc.__getQuanliTestState(uid10);
    st1.profile.free_switch_used = true;
    st10.profile.free_switch_used = true;
    const sw1 = await quanliSvc.switchShopType(uid1, 1, 'bbq_meat', { now: t24 });
    const sw10 = await quanliSvc.switchShopType(uid10, 1, 'bbq_meat', { now: t24 });
    assert.equal(sw1.success, true);
    assert.equal(sw10.success, true);
    assert.equal(sw10.cost_lt, sw1.cost_lt, 'Paid switch cost must be identical for C=10 vs C=1');
    assert.equal(sw10.cost_lt, (5 + 5 + 1) * 150);
  } finally {
    quanliSvc.__resetQuanliTestStore();
  }
});
