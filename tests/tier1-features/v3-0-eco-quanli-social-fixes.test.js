/**
 * tests/tier1-features/v3-0-eco-quanli-social-fixes.test.js
 * Comprehensive regression tests for Group 3 verified bug fixes:
 * - CRITICAL #2: /quanli Vacation Mode OFF timestamp advance (vacation_toggle & adminUpdateQuanliUser)
 * - CRITICAL #3: /uocnguyen Wish Tree CAS commit-before-credit, rollback & atomic farm_essence
 * - HIGH #5, MEDIUM #21, LOW #35: Ver 3.0 economy modes CAS fail-closed, level NaN guard, ambiguous timeout protection
 * - HIGH #6 & #7: /quanli claimShopRevenue wear/auto_maintain & atomic auto-allowance LT debit
 * - HIGH #18, MEDIUM #23, #24: /dongphu Tẩu Hỏa anti-bypass, switch delete/thenable rollback, /dongphu & /thutrieu CAS
 * - HIGH #19: antiCloneService fail-closed DB error, >1000-row pagination, star-farm funnel calibration
 * - MEDIUM #26, #28, LOW #38, #39, #40: Sea Boss Vampire/spare domain/Pháp Tướng, Fish Pond cap/feed guards, Sovereign sort, atomic essence, 13 V2.7 humanoid KEMO_TASTE_OVERRIDES
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  __resetQuanliTestStore,
  __getQuanliTestState,
  __setSupabaseMockForQuanli,
  getQuanliHub,
  performQuanliAction,
  claimShopRevenue,
  adminUpdateQuanliUser,
} from '../../src/services/quanliService.js';
import {
  __setSupabaseMockForWishTree,
  __resetWishTreeTestStore,
  claimWishTreeBloom,
  buyWishShopItem,
  makeWishOffering,
} from '../../src/services/wishTreeService.js';
import {
  __setSupabaseMockForThuongdoan,
  __resetThuongdoanTestStore,
  getThuongdoanHub,
  upgradeThuongdoanShip,
  claimThuongdoanVoyage,
} from '../../src/services/thuongdoanService.js';
import {
  __setSupabaseMockForTulong,
  __resetTulongTestStore,
  getTulongHub,
  upgradeTulongArray,
  harvestTulongArray,
} from '../../src/services/tulongService.js';
import {
  __setSupabaseMockForTruytinh,
  __resetTruytinhTestStore,
  observeTruytinh,
} from '../../src/services/truytinhService.js';
import {
  __setSupabaseMockForBatdiep,
  __resetBatdiepTestStore,
  catchBatdiep,
} from '../../src/services/batdiepService.js';
import {
  __setSupabaseMockForDongPhu,
  handleDongPhuVoiceEvent,
  useDongPhuPotion,
  assistPeerTruyenCong,
  ventTrocKhiFromMinigame,
  ventTrocKhiInstantForWish,
  switchDongPhuRental,
  harvestDongPhu,
} from '../../src/services/dongPhuService.js';
import { completeMinigameTurn } from '../../src/services/thuTrieuService.js';
import {
  evaluateCloneClusters,
  isUserTangquaFrozen,
  scanCloneClusters,
} from '../../src/services/antiCloneService.js';
import {
  compileUserActivePetForSeaBoss,
  fishingShopAction,
  getFishingHub,
} from '../../src/services/fishingService.js';
import {
  feedFishPondSlots,
  sellExchangeFish,
} from '../../src/services/fishPondService.js';
import { PET_CATALOG } from '../../src/data/catalog.js';
import { KEMO_TASTE_OVERRIDES, V20_SHOP_BY_ID } from '../../src/data/v20ShopCatalog.js';

function createGenericMockDb(seed = {}, hooks = {}) {
  const tables = new Map();
  for (const [k, rows] of Object.entries(seed)) {
    tables.set(k, (rows || []).map((r) => ({ ...r })));
  }

  const getRows = (t) => {
    if (!tables.has(t)) tables.set(t, []);
    return tables.get(t);
  };

  const matchRow = (row, filters) => filters.every((f) => {
    const v = row[f.col];
    if (f.op === 'eq') return String(v) === String(f.val);
    if (f.op === 'is') return f.val === null ? (v === null || v === undefined) : v === f.val;
    if (f.op === 'gte') return v != null && String(v) >= String(f.val);
    if (f.op === 'lte') return v != null && String(v) <= String(f.val);
    if (f.op === 'gt') return Number(v) > Number(f.val);
    if (f.op === 'lt') return Number(v) < Number(f.val);
    if (f.op === 'neq') return String(v) !== String(f.val);
    if (f.op === 'in') return Array.isArray(f.val) && f.val.map(String).includes(String(v));
    if (f.op === 'not') {
      if (f.subOp === 'is' && f.val === null) return v !== null && v !== undefined;
      return true;
    }
    return true;
  });

  const keyFor = (table, row) => {
    if (table === 'user_inventory') return `${row.user_id}:${row.item_id}`;
    if (table === 'user_frames') return `${row.user_id}:${row.frame_id}`;
    if (table === 'user_dong_phu_rentals') return `${row.user_id}:${row.chamber_id}`;
    if (table === 'server_wish_tree_daily') return String(row.day_key);
    if (table === 'user_pets') return String(row.pet_id);
    if (table === 'user_shops') return String(row.shop_id);
    return String(row.user_id ?? row.id ?? Math.random());
  };

  return {
    tables,
    from(tableName) {
      let action = 'select';
      let payload = null;
      const filters = [];
      let singleMode = null;
      let rangeStart = null;
      let rangeEnd = null;
      let limitN = null;

      const exec = async () => {
        if (typeof hooks.beforeExec === 'function') {
          const override = await hooks.beforeExec({ tableName, action, payload, filters, tables });
          if (override !== undefined) return override;
        }

        const rows = getRows(tableName);

        if (action === 'select') {
          let out = rows.filter((r) => matchRow(r, filters)).map((r) => ({ ...r }));
          if (rangeStart !== null && rangeEnd !== null) {
            out = out.slice(rangeStart, rangeEnd + 1);
          }
          if (limitN !== null) out = out.slice(0, limitN);
          if (singleMode === 'maybeSingle') return { data: out[0] || null, error: null };
          if (singleMode === 'single') {
            return out[0] ? { data: out[0], error: null } : { data: null, error: { code: 'PGRST116', message: 'Not found' } };
          }
          return { data: out, error: null };
        }

        if (action === 'insert') {
          const items = Array.isArray(payload) ? payload : [payload];
          const inserted = items.map((it) => {
            const c = { ...it };
            rows.push(c);
            return { ...c };
          });
          return { data: singleMode ? inserted[0] : inserted, error: null };
        }

        if (action === 'upsert') {
          const items = Array.isArray(payload) ? payload : [payload];
          const saved = items.map((it) => {
            const k = keyFor(tableName, it);
            const idx = rows.findIndex((r) => keyFor(tableName, r) === k);
            if (idx >= 0) {
              rows[idx] = { ...rows[idx], ...it };
              return { ...rows[idx] };
            }
            const c = { ...it };
            rows.push(c);
            return { ...c };
          });
          return { data: singleMode ? saved[0] : saved, error: null };
        }

        if (action === 'update') {
          const updated = [];
          for (let i = 0; i < rows.length; i += 1) {
            if (matchRow(rows[i], filters)) {
              rows[i] = { ...rows[i], ...payload };
              updated.push({ ...rows[i] });
            }
          }
          if (singleMode === 'maybeSingle') return { data: updated[0] || null, error: null };
          if (singleMode === 'single') return { data: updated[0] || null, error: updated[0] ? null : { code: 'PGRST116', message: 'Not found' } };
          return { data: updated, error: null };
        }

        if (action === 'delete') {
          const removed = [];
          for (let i = rows.length - 1; i >= 0; i -= 1) {
            if (matchRow(rows[i], filters)) {
              removed.push(rows[i]);
              rows.splice(i, 1);
            }
          }
          return { data: removed, error: null };
        }

        return { data: [], error: null };
      };

      const builder = {
        select() { return builder; },
        insert(p) { action = 'insert'; payload = p; return builder; },
        upsert(p) { action = 'upsert'; payload = p; return builder; },
        update(p) { action = 'update'; payload = p; return builder; },
        delete() { action = 'delete'; return builder; },
        eq(col, val) { filters.push({ op: 'eq', col, val }); return builder; },
        is(col, val) { filters.push({ op: 'is', col, val }); return builder; },
        gte(col, val) { filters.push({ op: 'gte', col, val }); return builder; },
        lte(col, val) { filters.push({ op: 'lte', col, val }); return builder; },
        gt(col, val) { filters.push({ op: 'gt', col, val }); return builder; },
        lt(col, val) { filters.push({ op: 'lt', col, val }); return builder; },
        neq(col, val) { filters.push({ op: 'neq', col, val }); return builder; },
        in(col, val) { filters.push({ op: 'in', col, val }); return builder; },
        not(col, subOp, val) { filters.push({ op: 'not', col, subOp, val }); return builder; },
        order() { return builder; },
        limit(n) { limitN = Number(n); return builder; },
        range(a, b) { rangeStart = a; rangeEnd = b; return builder; },
        maybeSingle() { singleMode = 'maybeSingle'; return exec(); },
        single() { singleMode = 'single'; return exec(); },
        // Deliberately NO .catch() method on builder (matches real PostgrestFilterBuilder!)
        then(resolve, reject) { return exec().then(resolve, reject); },
      };
      return builder;
    },
    async rpc(fnName, params = {}) {
      if (typeof hooks.beforeRpc === 'function') {
        const override = await hooks.beforeRpc({ fnName, params, tables });
        if (override !== undefined) return override;
      }
      if (fnName === 'rpc_adjust_user_lt') {
        const u = getRows('users').find((r) => String(r.user_id) === String(params.p_user_id));
        if (!u) return { data: [{ ok: false, new_balance: null, error: 'USER_NOT_FOUND' }], error: null };
        const next = Number(u.linh_thach || 0) + Number(params.p_delta || 0);
        if (Number(params.p_delta) < 0 && next < 0) {
          return { data: [{ ok: false, new_balance: Number(u.linh_thach || 0), error: 'INSUFFICIENT_LT' }], error: null };
        }
        u.linh_thach = next;
        return { data: [{ ok: true, new_balance: next, error: null }], error: null };
      }
      if (fnName === 'rpc_adjust_user_farm_essence') {
        const u = getRows('users').find((r) => String(r.user_id) === String(params.p_user_id));
        if (!u) return { data: [{ ok: false, new_balance: null, error: 'USER_NOT_FOUND' }], error: null };
        const next = Number(u.farm_essence || 0) + Number(params.p_delta || 0);
        if (Number(params.p_delta) < 0 && next < 0) {
          return { data: [{ ok: false, new_balance: Number(u.farm_essence || 0), error: 'INSUFFICIENT_FARM_ESSENCE' }], error: null };
        }
        u.farm_essence = next;
        return { data: [{ ok: true, new_balance: next, error: null }], error: null };
      }
      if (fnName === 'rpc_adjust_inventory_qty') {
        const rows = getRows('user_inventory');
        let row = rows.find((r) => String(r.user_id) === String(params.p_user_id) && String(r.item_id) === String(params.p_item_id));
        const cur = Number(row?.quantity || 0);
        const next = cur + Number(params.p_delta || 0);
        if (Number(params.p_delta) < 0 && next < 0) {
          return { data: [{ ok: false, new_qty: cur, error: 'INSUFFICIENT_ITEM' }], error: null };
        }
        if (params.p_max_stack != null && next > Number(params.p_max_stack)) {
          return { data: [{ ok: false, new_qty: cur, error: 'EXCEEDS_MAX_STACK' }], error: null };
        }
        if (!row) {
          row = { user_id: params.p_user_id, item_id: params.p_item_id, item_category: params.p_category || 'consumable', quantity: next };
          rows.push(row);
        } else {
          row.quantity = next;
        }
        return { data: [{ ok: true, new_qty: next, error: null }], error: null };
      }
      return { data: null, error: { code: 'PGRST202', message: `Unknown mock RPC ${fnName}` } };
    },
  };
}

test('1. [CRITICAL #2] /quanli Vacation Mode OFF advances timestamps (vacation_toggle & adminUpdateQuanliUser) -> 0 retroactive wipe/Strike/wear', async () => {
  const uid = '910000000000000001';
  const t0 = new Date('2026-12-01T05:00:00.000Z');
  const t7d = new Date(t0.getTime() + 7 * 86_400_000);
  const t7dPlus1s = new Date(t7d.getTime() + 1000);

  __resetQuanliTestStore({
    [uid]: {
      level: 50,
      linh_thach: 20_000,
      profile: {
        locked_pet_wallet_lt: 15_000,
        vacation_mode: false,
      },
      pets: [{
        pet_id: 101,
        pet_type: 'cuu_tieu_kim_long',
        pet_name: 'Kim Long',
        rarity_key: 'mythic',
        is_active: true,
        level: 50,
        wallet_lt: 5_000,
        discontent: 0,
        last_shopping_settled_at: t0.toISOString(),
      }],
      shops: [{
        shop_id: 201,
        slot_index: 1,
        shop_type: 'milk_tea',
        rep_level: 5,
        cap_level: 10,
        lux_level: 5,
        condition_pct: 100,
        pending_lt: 0,
        last_settled_at: t0.toISOString(),
      }],
    },
  });

  try {
    // Turn Vacation ON at T0, skip Hub completely for 7 days, then turn OFF directly at T0+7d
    const onRes = await performQuanliAction(uid, { action: 'vacation_toggle', vacation_mode: true, now: t0 });
    assert.equal(onRes.vacation_mode, true);

    const offRes = await performQuanliAction(uid, { action: 'vacation_toggle', vacation_mode: false, now: t7d });
    assert.equal(offRes.vacation_mode, false);

    // Open Hub 1s later -> MUST NOT retroactively wipe wallets, spike 100% Strike, decay shop to 0%, or mint vacation LT!
    await getQuanliHub(uid, { now: t7dPlus1s });
    const st = __getQuanliTestState(uid);
    assert.equal(st.profile.locked_pet_wallet_lt, 15_000, 'locked_pet_wallet_lt must NOT be wiped after vacation OFF');
    assert.equal(st.pets[0].wallet_lt, 5_000, 'pet wallet_lt must NOT be wiped after vacation OFF');
    assert.equal(st.pets[0].discontent, 0, 'pet discontent must stay 0 (no 100% Strike)');
    assert.equal(Number(st.shops[0].condition_pct), 100, 'shop condition_pct must stay 100%');
    assert.equal(Number(st.shops[0].pending_lt), 0, 'no LT should be minted across the vacation gap');

    // Same check via adminUpdateQuanliUser turning vacation OFF after another 7 days
    const t14d = new Date(t7d.getTime() + 7 * 86_400_000);
    await adminUpdateQuanliUser(uid, { vacation_mode: true, now: t7dPlus1s });
    await adminUpdateQuanliUser(uid, { vacation_mode: false, now: t14d });
    await getQuanliHub(uid, { now: new Date(t14d.getTime() + 1000) });
    const st2 = __getQuanliTestState(uid);
    assert.equal(st2.profile.locked_pet_wallet_lt, 15_000);
    assert.equal(st2.pets[0].wallet_lt, 5_000);
    assert.equal(st2.pets[0].discontent, 0);
    assert.equal(Number(st2.shops[0].condition_pct), 100);
  } finally {
    __resetQuanliTestStore();
  }
});

test('2. [HIGH #6 & #7] /quanli claimShopRevenue enforces shop wear & auto_maintain, and auto_allowance uses atomic LT (zero stale overwrite)', async () => {
  const uid = '910000000000000002';
  const t0 = new Date('2026-12-01T00:00:00.000Z');
  const t24 = new Date(t0.getTime() + 24 * 3_600_000);

  // 2A. Direct claimShopRevenue MUST decay condition_pct (never stay 100% forever)
  __resetQuanliTestStore({
    [uid]: {
      level: 50,
      linh_thach: 50_000,
      profile: { auto_maintain: false },
      pets: [{
        pet_id: 102,
        pet_type: 'cuu_tieu_kim_long',
        rarity_key: 'mythic',
        is_active: true,
        level: 50,
        wallet_lt: 10_000,
        discontent: 0,
        last_shopping_settled_at: t0.toISOString(),
      }],
      shops: [{
        shop_id: 202,
        slot_index: 1,
        shop_type: 'milk_tea',
        rep_level: 5,
        cap_level: 10,
        lux_level: 5,
        condition_pct: 100,
        pending_lt: 0,
        last_settled_at: t0.toISOString(),
      }],
    },
  });

  try {
    const claimRes = await claimShopRevenue(uid, 1, { now: t24 });
    assert.equal(claimRes.success, true);
    const st = __getQuanliTestState(uid);
    assert.ok(Number(st.shops[0].condition_pct) < 100, `Direct claimShopRevenue must decay condition_pct, got ${st.shops[0].condition_pct}`);
    assert.equal(Number(st.shops[0].condition_pct), 85, 'C=10 shop decays 15%/24h (100 -> 85)');
  } finally {
    __resetQuanliTestStore();
  }

  // 2B. Live DB mode: getQuanliHub auto_maintain + auto_allowance MUST NOT run raw users.update({ linh_thach }) overwriting auto_maintain!
  let rawUsersLtUpdateCount = 0;
  let atomicLtDeltaSum = 0;
  const t48 = new Date(t0.getTime() + 48 * 3_600_000);
  const mockDb = createGenericMockDb({
    users: [{ user_id: uid, username: 'AtomicTest', level: 50, linh_thach: 50_000, farm_essence: 100 }],
    user_quanli_profiles: [{
      user_id: uid,
      auto_maintain: true,
      vacation_mode: false,
      locked_pet_wallet_lt: 0,
      merchant_score: 0,
      guestbook_json: {},
      unlocked_merchant_titles: [],
    }],
    user_pets: [{
      pet_id: 103,
      user_id: uid,
      pet_type: 'hoa_linh_tieu_ho',
      pet_name: 'Tiểu Hồ',
      rarity_key: 'common',
      is_active: true,
      level: 20,
      wallet_lt: 0,
      discontent: 0,
      auto_allowance_mode: 'min',
      auto_allowance_last_date: null,
      last_shopping_settled_at: t0.toISOString(),
    }],
    user_shops: [{
      shop_id: 203,
      user_id: uid,
      slot_index: 1,
      shop_type: 'milk_tea',
      rep_level: 10,
      cap_level: 1,
      lux_level: 10,
      condition_pct: 55, // < 70% triggers auto_maintain immediately!
      pending_lt: 0,
      pending_visits_count: 0,
      recent_visits: [],
      last_settled_at: t0.toISOString(),
      last_maintained_at: t0.toISOString(),
    }],
  }, {
    beforeExec({ tableName, action, payload }) {
      if (tableName === 'users' && action === 'update' && payload && Object.prototype.hasOwnProperty.call(payload, 'linh_thach')) {
        rawUsersLtUpdateCount += 1;
      }
      return undefined;
    },
    beforeRpc({ fnName, params }) {
      if (fnName === 'rpc_adjust_user_lt') {
        atomicLtDeltaSum += Number(params.p_delta || 0);
      }
      return undefined;
    },
  });

  __setSupabaseMockForQuanli(mockDb);
  try {
    await getQuanliHub(uid, { now: t48 });
    assert.equal(rawUsersLtUpdateCount, 0, 'Must NEVER overwrite users.linh_thach via raw .update() during Hub settlement');
    assert.ok(atomicLtDeltaSum < 0, 'Both auto_maintain and auto_allowance must debit via atomic RPC');
    assert.equal(mockDb.tables.get('users')[0].linh_thach, 50_000 + atomicLtDeltaSum, 'Final balance must equal initial + exact sum of atomic deltas');
  } finally {
    __setSupabaseMockForQuanli(undefined);
  }
});

test('3. [CRITICAL #3] /uocnguyen CAS commit-before-credit (bloom & shop) + drop revocation guard on makeWishOffering', async () => {
  const uid = '910000000000000003';
  const now = new Date('2026-12-13T06:00:00.000Z');
  const todayKey = '2026-12-13';
  const weekKey = '2026-12-07';

  // 3A. claimWishTreeBloom CAS conflict -> 409 with 0 LT, 0 drops, 0 farm_essence granted!
  let forceConflict = true;
  const bloomDb = createGenericMockDb({
    users: [{ user_id: uid, username: 'WishUser', linh_thach: 10_000, farm_essence: 20 }],
    user_wish_profiles: [{
      user_id: uid,
      daily_date: todayKey,
      weekly_shop_week: weekKey,
      tree_points_today: 5,
      blessing_points: 100,
      lifetime_points: 100,
      bloom_claimed_date: null,
      owned_titles: [],
      weekly_shop_counts: {},
      updated_at: '2026-12-13T05:00:00.000Z',
    }],
    server_wish_tree_daily: [{
      day_key: todayKey,
      total_points: 50,
      bloom_started_at: '2026-12-13T05:00:00.000Z',
      bloom_expires_at: '2026-12-13T08:00:00.000Z',
      top_donors: [],
    }],
    user_inventory: [],
  }, {
    beforeExec({ tableName, action }) {
      if (forceConflict && tableName === 'user_wish_profiles' && action === 'update') {
        return { data: [], error: null }; // Simulate concurrent node already updated row
      }
      return undefined;
    },
  });

  __setSupabaseMockForWishTree(bloomDb);
  try {
    const conflictClaim = await claimWishTreeBloom(uid, { now, rng: () => 0.2 });
    assert.equal(conflictClaim.success, false);
    assert.equal(conflictClaim.status, 409);
    assert.equal(bloomDb.tables.get('users')[0].linh_thach, 10_000, 'Conflicted bloom claim MUST grant 0 LT');
    assert.equal(bloomDb.tables.get('users')[0].farm_essence, 20, 'Conflicted bloom claim MUST grant 0 farm_essence');
    assert.equal(bloomDb.tables.get('user_inventory').length, 0, 'Conflicted bloom claim MUST grant 0 items');

    // 3B. buyWishShopItem commits CAS first & rolls back blessing_points + weekly_shop_counts on inventory grant failure
    forceConflict = false;
    const shopDb = createGenericMockDb({
      users: [{ user_id: uid, username: 'WishUser', linh_thach: 10_000 }],
      user_wish_profiles: [{
        user_id: uid,
        daily_date: todayKey,
        weekly_shop_week: weekKey,
        blessing_points: 200,
        lifetime_points: 200,
        owned_titles: [],
        weekly_shop_counts: {},
        updated_at: '2026-12-13T05:00:00.000Z',
      }],
      user_inventory: [],
    }, {
      beforeRpc({ fnName }) {
        if (fnName === 'rpc_adjust_inventory_qty') {
          return { data: [{ ok: false, new_qty: 0, error: 'SIMULATED_GRANT_FAIL' }], error: null };
        }
        return undefined;
      },
    });
    __setSupabaseMockForWishTree(shopDb);
    const failedBuy = await buyWishShopItem(uid, 'enchant_stone_absolute', { now });
    assert.equal(failedBuy.success, false);
    assert.equal(shopDb.tables.get('user_wish_profiles')[0].blessing_points, 200, 'Failed item grant must roll back blessing_points');
    assert.deepEqual(shopDb.tables.get('user_wish_profiles')[0].weekly_shop_counts, {}, 'Failed item grant must roll back weekly_shop_counts');

    // 3C. makeWishOffering celestial_lantern drop #3 fails -> drops #1-#2 revoked before refunding 18,000 LT
    let grantCalls = 0;
    const offerDb = createGenericMockDb({
      users: [{ user_id: uid, username: 'WishUser', linh_thach: 30_000 }],
      user_wish_profiles: [{
        user_id: uid,
        daily_date: todayKey,
        weekly_shop_week: weekKey,
        blessing_points: 0,
        lifetime_points: 0,
        celestial_used: 0,
        owned_titles: [],
        weekly_shop_counts: {},
        updated_at: '2026-12-13T05:00:00.000Z',
      }],
      user_inventory: [],
    }, {
      beforeRpc({ fnName, params }) {
        if (fnName === 'rpc_adjust_inventory_qty' && Number(params.p_delta) > 0) {
          grantCalls += 1;
          if (grantCalls === 3) {
            return { data: [{ ok: false, new_qty: 0, error: 'DROP_3_FAILED' }], error: null };
          }
        }
        return undefined;
      },
    });
    __setSupabaseMockForWishTree(offerDb);
    await assert.rejects(() => makeWishOffering(uid, 'celestial_lantern', { now, buffType: 'exp', rng: () => 0.1 }));
    assert.equal(offerDb.tables.get('users')[0].linh_thach, 30_000, 'Cleanly revoking drops #1-#2 allows full 18,000 LT refund');
    const remainingInv = offerDb.tables.get('user_inventory').reduce((s, r) => s + Number(r.quantity || 0), 0);
    assert.equal(remainingInv, 0, 'Earlier drops #1-#2 MUST be revoked before refunding 18,000 LT');
  } finally {
    __resetWishTreeTestStore();
  }
});

test('4. [HIGH #5, MEDIUM #21, LOW #35] Ver 3.0 modes: fail-closed non-array CAS, NaN level guard, timeout no-free-CapEx & no-double-mint', async () => {
  const uid = '910000000000000004';
  const now = new Date('2026-12-17T10:00:00.000Z');
  const t24 = new Date(now.getTime() + 24 * 3_600_000);

  // 4A. Non-numeric user.level ('abc') MUST fail CLOSED with 403 LEVEL_LOCKED on both /thuongdoan & /tulong
  const nanDb = createGenericMockDb({
    users: [{ user_id: uid, username: 'BadLevel', level: 'abc', linh_thach: 500_000 }],
    user_thuongdoan_state: [],
    user_tulong_state: [],
  });
  __setSupabaseMockForThuongdoan(nanDb);
  __setSupabaseMockForTulong(nanDb);
  try {
    const tdLock = await getThuongdoanHub(uid, { now });
    assert.equal(tdLock.status, 403);
    assert.equal(tdLock.error, 'LEVEL_LOCKED');
    const tlLock = await getTulongHub(uid, { now });
    assert.equal(tlLock.status, 403);
    assert.equal(tlLock.error, 'LEVEL_LOCKED');
  } finally {
    __resetThuongdoanTestStore();
    __resetTulongTestStore();
  }

  // 4B. commit*StateCas fails CLOSED (409) when .update().select() returns non-array `data: null`
  const nullRowsDb = createGenericMockDb({
    users: [{ user_id: uid, username: 'NullRows', level: 80, linh_thach: 500_000 }],
    user_truytinh_state: [{ user_id: uid, daily_date: '2026-12-17', turns_used_today: 0, tool_tier: 1, tinh_huy: 0, codex_unlocked: [], updated_at: '2026-12-17T09:00:00.000Z' }],
    user_batdiep_state: [{ user_id: uid, daily_date: '2026-12-17', turns_used_today: 0, net_tier: 1, phan_tien: 0, codex_unlocked: [], updated_at: '2026-12-17T09:00:00.000Z' }],
  }, {
    beforeExec({ tableName, action }) {
      if ((tableName === 'user_truytinh_state' || tableName === 'user_batdiep_state') && action === 'update') {
        return { data: null, error: null };
      }
      return undefined;
    },
  });
  __setSupabaseMockForTruytinh(nullRowsDb);
  __setSupabaseMockForBatdiep(nullRowsDb);
  try {
    const ttRes = await observeTruytinh(uid, 'thu_tinh_vong', { now, rng: () => 0.3 });
    assert.equal(ttRes.status, 409);
    assert.equal(ttRes.error, 'CONCURRENT_STATE_CONFLICT');
    const bdRes = await catchBatdiep(uid, 'vot_nhe', { now, rng: () => 0.3 });
    assert.equal(bdRes.status, 409);
    assert.equal(bdRes.error, 'CONCURRENT_STATE_CONFLICT');
    assert.equal(nullRowsDb.tables.get('users')[0].linh_thach, 500_000, 'Non-array CAS response must mint 0 LT');
  } finally {
    __resetTruytinhTestStore();
    __resetBatdiepTestStore();
  }

  // 4C. Post-commit CAS timeout on upgradeThuongdoanShip MUST NOT blindly refund CapEx for free!
  const timeoutUpDb = createGenericMockDb({
    users: [{ user_id: uid, username: 'TimeoutCapEx', level: 80, linh_thach: 200_000 }],
    user_thuongdoan_state: [{
      user_id: uid,
      ship_tier: 1,
      capex_invested: 55_000,
      active_cycle: null,
      lifetime_cycles: 0,
      lifetime_opex_paid: 0,
      lifetime_gross_lt: 0,
      lifetime_net_lt: 0,
      updated_at: '2026-12-17T09:00:00.000Z',
    }],
  }, {
    beforeExec({ tableName, action, payload, tables }) {
      if (tableName === 'user_thuongdoan_state' && action === 'update') {
        // Simulate Postgres committed the update, then network timed out in transit!
        const r = tables.get('user_thuongdoan_state')[0];
        Object.assign(r, payload);
        return { data: null, error: { code: '524', message: 'ETIMEDOUT gateway timeout after commit' } };
      }
      return undefined;
    },
  });
  __setSupabaseMockForThuongdoan(timeoutUpDb);
  try {
    await assert.rejects(() => upgradeThuongdoanShip(uid, { now }));
    assert.equal(timeoutUpDb.tables.get('user_thuongdoan_state')[0].ship_tier, 2);
    assert.equal(timeoutUpDb.tables.get('users')[0].linh_thach, 150_000, 'Post-commit CAS timeout MUST NOT refund 50k CapEx for free');
  } finally {
    __resetThuongdoanTestStore();
  }

  // 4C2. Explicit 409 conflict with failed LT refund returns 500 LT_ROLLBACK_FAILED loudly instead of hiding burned LT as 409
  const burnConflictDb = createGenericMockDb({
    users: [{ user_id: uid, username: 'RefundFail', level: 80, linh_thach: 200_000 }],
    user_tulong_state: [{
      user_id: uid,
      array_tier: 1,
      capex_invested: 65_000,
      active_cycle: null,
      lifetime_cycles: 0,
      lifetime_opex_paid: 0,
      lifetime_gross_lt: 0,
      lifetime_net_lt: 0,
      updated_at: '2026-12-17T09:00:00.000Z',
    }],
  }, {
    beforeExec({ tableName, action }) {
      if (tableName === 'user_tulong_state' && action === 'update') {
        return { data: [], error: null }; // Explicit CAS conflict
      }
      return undefined;
    },
    beforeRpc({ fnName, params }) {
      if (fnName === 'rpc_adjust_user_lt' && Number(params.p_delta) > 0) {
        return { data: null, error: { code: '08006', message: 'refund rpc failed' } };
      }
      return undefined;
    },
  });
  __setSupabaseMockForTulong(burnConflictDb);
  try {
    const rbFailRes = await upgradeTulongArray(uid, { now });
    assert.equal(rbFailRes.status, 500);
    assert.equal(rbFailRes.error, 'LT_ROLLBACK_FAILED');
  } finally {
    __resetTulongTestStore();
  }

  // 4D. Post-commit payout RPC timeout on claimThuongdoanVoyage & harvestTulongArray MUST NOT restore active_cycle (prevents double-mint)!
  const readyCycleTd = {
    cycle_tier: 1,
    tier_multiplier: 1.0,
    opex_paid: 7_500,
    expected_base_net: 4_821,
    route_id: 'thanh_long_hai_dao',
    route_spread: 0.1,
    captain_pet: { pet_name: 'Thuyền Phó', has_route_synergy: false },
    started_at: now.toISOString(),
    event_spawns_at: new Date(now.getTime() + 4 * 3_600_000).toISOString(),
    ends_at: t24.toISOString(),
    event_id: 'td_ev_1',
    event_resolved: true,
    event_factor: 1.0,
  };
  const readyCycleTl = { ...readyCycleTd, opex_paid: 7_300, vein_id: 'huyen_bang_mach', vein_spread: 0.1 };
  const payoutTimeoutDb = createGenericMockDb({
    users: [{ user_id: uid, username: 'TimeoutClaim', level: 80, linh_thach: 100_000 }],
    user_thuongdoan_state: [{ user_id: uid, ship_tier: 1, capex_invested: 55_000, active_cycle: readyCycleTd, lifetime_cycles: 0, lifetime_opex_paid: 0, lifetime_gross_lt: 0, lifetime_net_lt: 0, updated_at: '2026-12-17T09:00:00.000Z' }],
    user_tulong_state: [{ user_id: uid, array_tier: 1, capex_invested: 65_000, active_cycle: readyCycleTl, lifetime_cycles: 0, lifetime_opex_paid: 0, lifetime_gross_lt: 0, lifetime_net_lt: 0, updated_at: '2026-12-17T09:00:00.000Z' }],
  }, {
    beforeRpc({ fnName, params, tables }) {
      if (fnName === 'rpc_adjust_user_lt') {
        // Simulate Postgres credited LT, then connection timed out!
        tables.get('users')[0].linh_thach += Number(params.p_delta || 0);
        return { data: null, error: { code: '08006', message: 'ETIMEDOUT socket hang up' } };
      }
      return undefined;
    },
  });
  __setSupabaseMockForThuongdoan(payoutTimeoutDb);
  __setSupabaseMockForTulong(payoutTimeoutDb);
  try {
    const tdFail = await claimThuongdoanVoyage(uid, { now: t24, rng: () => 0.5 });
    assert.equal(tdFail.success, false);
    assert.equal(payoutTimeoutDb.tables.get('user_thuongdoan_state')[0].active_cycle, null, 'Post-commit payout timeout MUST NOT restore /thuongdoan active_cycle');

    const tlFail = await harvestTulongArray(uid, { now: t24, rng: () => 0.5 });
    assert.equal(tlFail.success, false);
    assert.equal(payoutTimeoutDb.tables.get('user_tulong_state')[0].active_cycle, null, 'Post-commit payout timeout MUST NOT restore /tulong active_cycle');
  } finally {
    __resetThuongdoanTestStore();
    __resetTulongTestStore();
  }
});

test('5. [HIGH #18, MEDIUM #23, #24] /dongphu Tẩu Hỏa anti-bypass, switch delete/thenable rollback, and /dongphu + /thutrieu CAS', async () => {
  const uid = '910000000000000005';
  const giverUid = '910000000000000099';
  const t0 = new Date('2026-12-17T01:00:00.000Z');
  const tOverflow = new Date(t0.getTime() + 190 * 60_000); // > 180m solo capacity -> projected >= 100%

  const makeOverflowDb = () => createGenericMockDb({
    users: [
      { user_id: uid, username: 'OverflowUser', linh_thach: 50_000 },
      { user_id: giverUid, username: 'GiverUser', linh_thach: 50_000 },
    ],
    user_pets: [{ pet_id: 501, user_id: uid, pet_type: 'hoa_linh_tieu_ho', pet_name: 'Tiểu Hồ', status: 'ready', is_active: true, discontent: 0 }],
    user_inventory: [{ user_id: uid, item_id: 'potion_dp_calm_minor', item_category: 'consumable', quantity: 5 }],
    user_dong_phu_rentals: [
      { user_id: uid, chamber_id: 'dp_5_xich_diem', expires_at: new Date(t0.getTime() + 7 * 86_400_000).toISOString(), rented_at: t0.toISOString() },
    ],
    user_dong_phu_profiles: [
      {
        user_id: uid,
        active_chamber_id: 'dp_5_xich_diem',
        active_channel_id: 'dp_5_xich_diem',
        session_mode: 'cultivating',
        session_started_at: t0.toISOString(),
        last_settled_at: t0.toISOString(),
        troc_khi_pct: 95,
        troc_khi_updated_at: t0.toISOString(),
        unclaimed_lt: 1000,
        unclaimed_items_json: [],
        continuous_minutes: 170,
        pending_overflow_kick: true,
        pending_overflow_at: tOverflow.toISOString(),
        meridian_shield_charges: 0,
        updated_at: t0.toISOString(),
      },
      {
        user_id: giverUid,
        active_chamber_id: 'dp_5_xich_diem',
        active_channel_id: 'dp_5_xich_diem',
        session_mode: 'cultivating',
        session_started_at: t0.toISOString(),
        last_settled_at: t0.toISOString(),
        troc_khi_pct: 10,
        troc_khi_updated_at: t0.toISOString(),
        unclaimed_lt: 0,
        unclaimed_items_json: [],
        updated_at: t0.toISOString(),
      },
    ],
  });

  // 5A. Voluntary leave CANNOT dodge 100% Tẩu Hỏa
  const dbLeave = makeOverflowDb();
  __setSupabaseMockForDongPhu(dbLeave);
  try {
    const leaveRes = await handleDongPhuVoiceEvent({ userId: uid, eventType: 'leave', oldChannelId: 'dp_5_xich_diem', now: tOverflow });
    assert.equal(leaveRes.action, 'kicked_overflow', 'Leave must enforce Tẩu Hỏa instead of clearing pending_overflow_kick');
    assert.ok(leaveRes.burned_lt > 0, 'Must burn 25% unclaimed LT');
    assert.equal(dbLeave.tables.get('user_pets')[0].discontent, 25, 'Must add +25 pet discontent');
    assert.ok(dbLeave.tables.get('user_dong_phu_profiles')[0].lockout_until, 'Must set 30m lockout');

    // 5B. Cheap vent potion CANNOT dodge 100% Tẩu Hỏa
    const dbPot = makeOverflowDb();
    __setSupabaseMockForDongPhu(dbPot);
    const potRes = await useDongPhuPotion(uid, 'potion_dp_calm_minor', { now: tOverflow });
    assert.equal(potRes.success, false);
    assert.equal(potRes.error, 'TAU_HOA_OVERFLOW_TRIGGERED');
    assert.ok(dbPot.tables.get('user_dong_phu_profiles')[0].lockout_until);

    // 5C. Peer assist, minigame vent & wish vent CANNOT dodge 100% Tẩu Hỏa
    const dbAssist = makeOverflowDb();
    __setSupabaseMockForDongPhu(dbAssist);
    const assistRes = await assistPeerTruyenCong(giverUid, uid, { now: tOverflow });
    assert.equal(assistRes.success, false);
    assert.equal(assistRes.error, 'TARGET_TAU_HOA_OVERFLOW');

    const dbMini = makeOverflowDb();
    __setSupabaseMockForDongPhu(dbMini);
    await ventTrocKhiFromMinigame(uid, { now: tOverflow, supabase: dbMini });
    assert.ok(dbMini.tables.get('user_dong_phu_profiles')[0].lockout_until, 'Minigame vent must enforce Tẩu Hỏa first');

    const dbWish = makeOverflowDb();
    __setSupabaseMockForDongPhu(dbWish);
    await ventTrocKhiInstantForWish(uid, { now: tOverflow, supabase: dbWish });
    assert.ok(dbWish.tables.get('user_dong_phu_profiles')[0].lockout_until, 'Wish vent must enforce Tẩu Hỏa first');

    // 5D. switchDongPhuRental: delete error aborts & refunds feeLt; upsert error with thenable (no .catch) refunds feeLt without TypeError!
    const dbDelErr = makeOverflowDb();
    const delFailDb = createGenericMockDb({
      users: [{ user_id: uid, username: 'SwitchUser', linh_thach: 20_000 }],
      user_dong_phu_rentals: [{ user_id: uid, chamber_id: 'dp_5_xich_diem', expires_at: new Date(t0.getTime() + 7 * 86_400_000).toISOString(), rented_at: t0.toISOString() }],
      user_dong_phu_profiles: [{ user_id: uid, updated_at: t0.toISOString() }],
    }, {
      beforeExec({ tableName, action }) {
        if (tableName === 'user_dong_phu_rentals' && action === 'delete') {
          return { data: null, error: { message: 'DELETE_DENIED' } };
        }
        return undefined;
      },
    });
    __setSupabaseMockForDongPhu(delFailDb);
    const swDel = await switchDongPhuRental(uid, 'dp_5_xich_diem', 'dp_6_huyen_bang', { now: t0 });
    assert.equal(swDel.success, false);
    assert.equal(swDel.error, 'SWITCH_DELETE_FAILED');
    assert.equal(delFailDb.tables.get('users')[0].linh_thach, 20_000, 'Delete error must refund switch fee');
    assert.equal(delFailDb.tables.get('user_dong_phu_rentals').length, 1, 'Must NOT insert second room on delete error');

    let upsertAttempt = 0;
    const insFailDb = createGenericMockDb({
      users: [{ user_id: uid, username: 'SwitchUser', linh_thach: 20_000 }],
      user_dong_phu_rentals: [{ user_id: uid, chamber_id: 'dp_5_xich_diem', expires_at: new Date(t0.getTime() + 7 * 86_400_000).toISOString(), rented_at: t0.toISOString() }],
      user_dong_phu_profiles: [{ user_id: uid, updated_at: t0.toISOString() }],
    }, {
      beforeExec({ tableName, action }) {
        if (tableName === 'user_dong_phu_rentals' && action === 'upsert') {
          upsertAttempt += 1;
          if (upsertAttempt === 1) return { data: null, error: { message: 'UPSERT_FAILED' } };
        }
        return undefined;
      },
    });
    __setSupabaseMockForDongPhu(insFailDb);
    const swIns = await switchDongPhuRental(uid, 'dp_5_xich_diem', 'dp_6_huyen_bang', { now: t0 });
    assert.equal(swIns.success, false);
    assert.equal(swIns.error, 'SWITCH_SAVE_FAILED');
    assert.equal(insFailDb.tables.get('users')[0].linh_thach, 20_000, 'Upsert failure with no-.catch thenable must still refund feeLt!');

    // 5E. CAS conflict on harvestDongPhu & completeMinigameTurn -> 409 CONCURRENT_STATE_CONFLICT (0 LT minted!)
    const casConflictDb = createGenericMockDb({
      users: [{ user_id: uid, username: 'CasUser', linh_thach: 1_000 }],
      user_dong_phu_profiles: [{ user_id: uid, unclaimed_lt: 5_000, unclaimed_items_json: [], updated_at: t0.toISOString() }],
      user_pet_minigames: [{ user_id: uid, plays_today: 1, total_minigame_clears: 0, total_earned_lt: 0, updated_at: t0.toISOString() }],
    }, {
      beforeExec({ tableName, action }) {
        if ((tableName === 'user_dong_phu_profiles' || tableName === 'user_pet_minigames') && action === 'update') {
          return { data: [], error: null };
        }
        return undefined;
      },
    });
    __setSupabaseMockForDongPhu(casConflictDb);
    const harvConflict = await harvestDongPhu(uid, { now: t0 });
    assert.equal(harvConflict.status, 409);
    assert.equal(harvConflict.error, 'CONCURRENT_STATE_CONFLICT');
    assert.equal(casConflictDb.tables.get('users')[0].linh_thach, 1_000);

    const ttConflict = await completeMinigameTurn({
      db: casConflictDb,
      uid,
      prevRowSnapshot: { user_id: uid, plays_today: 1, updated_at: t0.toISOString() },
      nextRow: { user_id: uid, plays_today: 1 },
      earnedLt: 450,
      drops: [],
      targetPet: null,
      now: t0,
    });
    assert.equal(ttConflict.ok, false);
    assert.equal(ttConflict.errorRes.status, 409);
    assert.equal(casConflictDb.tables.get('users')[0].linh_thach, 1_000);
    assert.ok(dbDelErr);
  } finally {
    __setSupabaseMockForDongPhu(undefined);
  }
});

test('6. [HIGH #19] antiCloneService: fail-closed on DB errors, pagination >1,000 rows, and star-farm scoring calibration', async () => {
  const uid = '910000000000000006';

  // 6A. isUserTangquaFrozen fails CLOSED on real DB error (while staying fail-open on pre-DDL 42P01)
  const errDb = createGenericMockDb({}, {
    beforeExec({ tableName }) {
      if (tableName === 'anti_clone_flags') {
        return { data: null, error: { code: '08006', message: 'connection failure' } };
      }
      return undefined;
    },
  });
  const failClosedRes = await isUserTangquaFrozen(uid, { supabase: errDb });
  assert.equal(failClosedRes.frozen, true, 'Non-missing-table DB error MUST fail closed');
  assert.equal(failClosedRes.failClosed, true);

  const preDdlDb = createGenericMockDb({}, {
    beforeExec({ tableName }) {
      if (tableName === 'anti_clone_flags') {
        return { data: null, error: { code: '42P01', message: 'relation "anti_clone_flags" does not exist' } };
      }
      return undefined;
    },
  });
  const preDdlRes = await isUserTangquaFrozen(uid, { supabase: preDdlDb });
  assert.equal(preDdlRes.frozen, false, 'Pre-DDL missing table must remain non-blocking');

  // 6B. Star-farm calibration: 3 distinct clones draining directly to 1 Main MUST reach >= 70 (frozen!)
  const mainId = '100000000000000099';
  const c1 = '100000000000000011';
  const c2 = '100000000000000012';
  const c3 = '100000000000000013';
  const starClusters = evaluateCloneClusters({
    giftLogs: [
      { sender_id: c1, receiver_id: mainId, gift_type: 'linh_thach', amount: 8000, gift_date: '2026-12-12', created_at: '2026-12-12T03:00:00.000Z' },
      { sender_id: c2, receiver_id: mainId, gift_type: 'linh_thach', amount: 8000, gift_date: '2026-12-12', created_at: '2026-12-12T04:00:00.000Z' },
      { sender_id: c3, receiver_id: mainId, gift_type: 'linh_thach', amount: 8000, gift_date: '2026-12-12', created_at: '2026-12-12T05:00:00.000Z' },
    ],
    usersById: {
      [c1]: { earned_lt: 9000, linh_thach: 1000 },
      [c2]: { earned_lt: 9000, linh_thach: 1000 },
      [c3]: { earned_lt: 9000, linh_thach: 1000 },
      [mainId]: { earned_lt: 50000, linh_thach: 50000 },
    },
    now: new Date('2026-12-13T10:00:00.000Z'),
  });
  assert.equal(starClusters.length, 1);
  assert.ok(starClusters[0].risk_score >= 70, `3-feeder star-farm must reach >= 70, got ${starClusters[0].risk_score}`);
  assert.equal(starClusters[0].is_frozen, true);

  // 6C. Pagination > 1,000 rows in scanCloneClusters (reads row #1050 across 2 pages!)
  const manyGifts = [];
  for (let i = 0; i < 1050; i += 1) {
    manyGifts.push({
      sender_id: String(200000000000000000n + BigInt(i)),
      receiver_id: String(300000000000000000n + BigInt(i)),
      gift_type: 'linh_thach',
      amount: 100,
      gift_date: '2026-12-12',
      created_at: '2026-12-12T01:00:00.000Z',
    });
  }
  // Place blatant 3-clone star-farm past row 1,000!
  manyGifts.push(
    { sender_id: c1, receiver_id: mainId, gift_type: 'linh_thach', amount: 8000, gift_date: '2026-12-12', created_at: '2026-12-12T03:00:00.000Z' },
    { sender_id: c2, receiver_id: mainId, gift_type: 'linh_thach', amount: 8000, gift_date: '2026-12-12', created_at: '2026-12-12T04:00:00.000Z' },
    { sender_id: c3, receiver_id: mainId, gift_type: 'linh_thach', amount: 8000, gift_date: '2026-12-12', created_at: '2026-12-12T05:00:00.000Z' },
  );
  const pagedDb = createGenericMockDb({
    gift_logs: manyGifts,
    bet_wagers: [],
    users: [
      { user_id: c1, linh_thach: 1000 },
      { user_id: c2, linh_thach: 1000 },
      { user_id: c3, linh_thach: 1000 },
      { user_id: mainId, linh_thach: 50000 },
    ],
  });
  const pagedScan = await scanCloneClusters({ supabase: pagedDb, dryRun: true, now: new Date('2026-12-13T10:00:00.000Z') });
  assert.equal(pagedScan.success, true);
  assert.equal(pagedScan.frozen_count, 1, 'Paginated gift_logs scan MUST detect star-farm beyond row 1,000');
});

test('7. [MEDIUM #26, #28, LOW #38, #39, #40] Sea Boss Vampire/Pháp Tướng/spare domain, Fish Pond cap/feed guards, Sovereign sort, atomic essence & 13 V2.7 tastes', async () => {
  const uid = '910000000000000007';
  const now = new Date('2026-12-17T10:00:00.000Z');

  // 7A. Sea Boss preserves Vampire Huyết Vực progression, spare qty>=2 domain during exploration & Pháp Tướng
  const bossDb = createGenericMockDb({
    users: [{ user_id: uid, username: 'VampLord', level: 100, linh_thach: 500_000 }],
    user_pets: [{
      pet_id: 701,
      user_id: uid,
      pet_type: 'huyet_nguyet_nu_so_vampire',
      pet_name: 'Nữ Sơ',
      rarity_key: 'mythic',
      is_active: true,
      is_evolved: true,
      is_hon_nguyen: true,
      level: 100,
      star_level: 10,
      enchant_grade: 'S',
      status: 'ready',
      discontent: 0,
    }],
    user_pet_items: [],
    user_domains: [{
      user_id: uid,
      entity_id: 'sig_domain_nu_so',
      entity_kind: 'domain',
      is_equipped: true,
      quantity: 2, // Spare copy >= 2 must stay active while another pet explores!
      signature_stage: 3,
      signature_refine: 5,
      enchant_grade: 'S',
    }],
    user_pet_phap_tuong: [{
      user_id: uid,
      pet_id: 701,
      pet_type: 'huyet_nguyet_nu_so_vampire',
      element: 'Hỗn Độn',
      branch_key: 'b1',
      is_thai_so: true,
      power_pct: 400,
    }],
    explorer_expeditions: [{
      user_id: uid,
      pet_id: 702, // Different pet exploring!
      pet_type: 'hoa_linh_tieu_ho',
      status: 'active',
      locked_equip_ids: [],
      locked_domain_ids: ['sig_domain_nu_so'],
    }],
    user_roles: [],
    user_quanli_profiles: [{ user_id: uid, vacation_mode: false }],
  });

  const compiled = await compileUserActivePetForSeaBoss(bossDb, uid, bossDb.tables.get('users')[0], { boss_power_bonus_pct: 0 }, now);
  assert.equal(compiled.ok, true);
  assert.ok(compiled.unit.domainLoadout?.domain, 'Spare qty>=2 domain MUST NOT be stripped by exploring pet');
  assert.equal(compiled.unit.domainLoadout.domain.signature_stage, 3, 'Vampire Huyết Vực stage 3 must be preserved');
  assert.equal(compiled.unit.domainLoadout.domain.signature_refine, 5, 'Vampire Huyết Vực refine R5 must be preserved');
  assert.equal(compiled.unit.domainLoadout.domain.enchant_grade, 'S', 'Vampire Huyết Vực grade S must be preserved');
  assert.equal(compiled.unit.phapTuongEffects?.active, true, 'Awakened Pháp Tướng must be active in Sea Boss');

  // 7B. sellExchangeFish MUST NOT consume a full high-value Sovereign fish when remainingCap < unitVal!
  const pondDb = createGenericMockDb({
    users: [{ user_id: uid, username: 'PondOwner', level: 80, linh_thach: 10_000 }],
    user_fishing_profiles: [{
      user_id: uid,
      pond_slots_unlocked: 2,
      total_catches: 10,
      ngu_phu: 50,
      pond_exchange_date: '2026-12-17',
      pond_exchange_lt_today: 11_490, // Only 10 LT remaining of 11,500 cap!
      pond_exchange_np_today: 0,
      pond_harvest_json: {
        fish_p7_thai_co_con_bang_au: { qty: 2, shimmer_qty: 1 },
      },
      pond_slots_json: [
        { slot_index: 1, unlocked: true, fish_id: 'fish_p2_luc_bao_quy', broodstock_qty: 2, feed_id: 'fish_feed_basic', feed_hours_remaining: 71.9, starved_hours: 0, acclimation_pct: 100, last_settled_at_ms: now.getTime() },
      ],
    }],
    user_inventory: [{ user_id: uid, item_id: 'fish_feed_basic', item_category: 'consumable', quantity: 5 }],
  });

  const exRes = await sellExchangeFish(uid, { currency: 'lt', fishId: null, sellAll: true }, { supabase: pondDb, now });
  assert.equal(exRes.success, false);
  assert.equal(exRes.error, 'DAILY_EXCHANGE_CAP_TOO_LOW');
  assert.equal(pondDb.tables.get('user_fishing_profiles')[0].pond_harvest_json.fish_p7_thai_co_con_bang_au.qty, 2, 'High-value fish must NOT be consumed for 10 LT');

  // 7C. feedFishPondSlots MUST NOT waste a 24h bag on a 71.9h / 72h slot!
  const feedRes = await feedFishPondSlots(uid, { feedId: 'fish_feed_basic', slotIndex: 'all', bags: 1 }, { supabase: pondDb, now });
  assert.equal(feedRes.success, false);
  assert.equal(feedRes.error, 'POND_SLOT_FEED_FULL');
  assert.equal(feedRes.bags_consumed, 0);
  assert.equal(pondDb.tables.get('user_inventory')[0].quantity, 5, 'Feed bag must NOT be wasted on 71.9h/72h slot');

  // 7D. fishingShopAction uses atomic farm_essence rollback (preserves concurrent essence gain!)
  const shopFishDb = createGenericMockDb({
    users: [{ user_id: uid, username: 'BaitBuyer', level: 80, linh_thach: 10_000, farm_essence: 100 }],
    user_fishing_profiles: [{ user_id: uid, ngu_phu: 0, selected_bait_id: 'bait_linh_thao', casts_date: '2026-12-17', casts_used: 0, traps_used: 0, huyet_long_bought_today: 0 }],
    user_inventory: [],
  }, {
    beforeRpc({ fnName, tables }) {
      if (fnName === 'rpc_adjust_inventory_qty') {
        // Simulate concurrent +50 essence gained from /farm right before bait grant fails!
        tables.get('users')[0].farm_essence += 50;
        return { data: [{ ok: false, new_qty: 0, error: 'SIMULATED_BAIT_FAIL' }], error: null };
      }
      return undefined;
    },
  });
  const baitRes = await fishingShopAction(
    uid,
    { action: 'buy_bait', targetId: 'bait_huyet_long', qty: 1, paymentMethod: 'essence' },
    { supabase: shopFishDb, now },
  );
  assert.equal(baitRes.success, false);
  assert.equal(shopFishDb.tables.get('users')[0].farm_essence, 150, 'Atomic farm_essence rollback must preserve concurrent +50 essence (100 - cost + 50 + cost = 150)');

  // 7E. Sovereign fish sorts first in Hub compact inventory (FISH_RARITY_SORT_RANK has sovereign: 5)
  const sortDb = createGenericMockDb({
    users: [{ user_id: uid, username: 'Angler', level: 80, linh_thach: 10_000 }],
    user_fishing_profiles: [{
      user_id: uid,
      rod_tier: 6,
      unlocked_grounds: [1, 2, 3, 4, 5, 6, 7],
      fish_bag_json: {
        fish_p2_luc_bao_quy: { qty: 5, golden_qty: 0 },
        fish_p7_thai_co_con_bang_au: { qty: 1, golden_qty: 0 },
      },
    }],
    user_inventory: [],
  });
  const hubRes = await getFishingHub(uid, { supabase: sortDb, now });
  assert.equal(hubRes.success, true);
  const sovIdx = hubRes.description.indexOf('fish_p7_thai_co_con_bang_au');
  const lowerIdx = hubRes.description.indexOf('fish_p2_luc_bao_quy');
  assert.ok(sovIdx >= 0 && lowerIdx >= 0 && sovIdx < lowerIdx, 'Sovereign fish must sort BEFORE lower-rarity fish in Hub compact bag');

  // 7F. All 13 Ver 2.7 humanoid pets exist in KEMO_TASTE_OVERRIDES with valid shops & staple
  const missingHumanoids = PET_CATALOG.filter(
    (p) => (p.is_kemonomimi || p.is_elf || p.is_angel || p.is_vampire || p.rarity_key === 'supreme') && !KEMO_TASTE_OVERRIDES[p.pet_type],
  );
  assert.equal(missingHumanoids.length, 0, `Expected 0 missing humanoid KEMO_TASTE_OVERRIDES, found ${missingHumanoids.map((p) => p.pet_type).join(',')}`);
  for (const [petType, ov] of Object.entries(KEMO_TASTE_OVERRIDES)) {
    assert.equal(ov.top3.length, 3, `${petType} top3 must have 3 shops`);
    assert.ok(ov.top3.includes(ov.staple), `${petType} staple must be in top3`);
    for (const s of [...ov.top3, ...ov.hated]) {
      assert.ok(V20_SHOP_BY_ID[s], `${petType} references unknown shop ${s}`);
    }
  }
});
