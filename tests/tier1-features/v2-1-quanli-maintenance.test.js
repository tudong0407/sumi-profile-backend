import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAINTENANCE_DECAY_PCT_PER_DAY,
  computeShopMaintenanceEffects,
  computeShopMaintenanceCostLt,
  computeShopEconomyMetrics,
} from '../../src/data/v20ShopCatalog.js';
import {
  __resetQuanliTestStore,
  __seedQuanliTestUser,
  __getQuanliTestState,
  getQuanliHub,
  maintainShop,
  toggleAutoMaintain,
  performQuanliAction,
} from '../../src/services/quanliService.js';

test('Maintenance math constants, tier effects, and 5%->10% scaling cost', () => {
  assert.equal(MAINTENANCE_DECAY_PCT_PER_DAY, 25);

  assert.deepEqual(computeShopMaintenanceEffects(100), {
    tier: 'pristine',
    labelVi: 'Khang Trang',
    ltBonusPct: 3,
    vipBonusPct: 5,
    repPenaltyPct: 0,
  });
  assert.equal(computeShopMaintenanceEffects(90).ltBonusPct, 3);
  assert.equal(computeShopMaintenanceEffects(75).tier, 'good');
  assert.equal(computeShopMaintenanceEffects(75).repPenaltyPct, 0);
  assert.equal(computeShopMaintenanceEffects(50).repPenaltyPct, 15);
  assert.equal(computeShopMaintenanceEffects(25).repPenaltyPct, 35);
  assert.equal(computeShopMaintenanceEffects(10).repPenaltyPct, 60);

  const mLv1 = computeShopEconomyMetrics({ eff_level: 1, rep_level: 1, cap_level: 1 });
  const mLv10 = computeShopEconomyMetrics({ eff_level: 10, rep_level: 10, cap_level: 10 });
  assert.equal(computeShopMaintenanceCostLt({ eff_level: 1, rep_level: 1, cap_level: 1 }, mLv1, 100), 0);
  assert.equal(
    computeShopMaintenanceCostLt({ eff_level: 1, rep_level: 1, cap_level: 1 }, mLv1, 75),
    Math.round(mLv1.baseDailyLt * 0.05),
  );
  assert.equal(
    computeShopMaintenanceCostLt({ eff_level: 10, rep_level: 10, cap_level: 10 }, mLv10, 75),
    Math.round(mLv10.baseDailyLt * 0.10),
  );
  assert.equal(
    computeShopMaintenanceCostLt({ eff_level: 1, rep_level: 1, cap_level: 1 }, mLv1, 50),
    Math.round(mLv1.baseDailyLt * 0.05 * 2),
  );
});

test('25%/day decay, vacation freeze, manual maintainShop, and auto_maintain', async () => {
  const uid = '900000000000000055';
  const t0 = new Date('2026-12-01T00:00:00.000Z');
  const t24 = new Date('2026-12-02T00:00:00.000Z');
  const t48 = new Date('2026-12-03T00:00:00.000Z');
  const t96 = new Date('2026-12-05T00:00:00.000Z');

  __resetQuanliTestStore({});
  __seedQuanliTestUser(uid, {
    user: { user_id: uid, username: 'Tester', level: 50, linh_thach: 50000, farm_essence: 100 },
    shops: [
      {
        shop_id: 1,
        user_id: uid,
        slot_index: 1,
        shop_type: 'milk_tea',
        eff_level: 1,
        rep_level: 5,
        cap_level: 1,
        condition_pct: 100,
        last_settled_at: t0.toISOString(),
        last_maintained_at: t0.toISOString(),
      },
    ],
  });

  try {
    // 24h -> 75%
    await getQuanliHub(uid, { now: t24 });
    let st = __getQuanliTestState(uid);
    assert.equal(Number(st.shops[0].condition_pct), 75);
    assert.equal(Number(st.shops[0].rep_level), 5);

    // 48h -> 50%
    await getQuanliHub(uid, { now: t48 });
    st = __getQuanliTestState(uid);
    assert.equal(Number(st.shops[0].condition_pct), 50);
    assert.equal(Number(st.shops[0].rep_level), 5);

    // Manual maintain restores 100% and charges LT
    const balBefore = st.user.linh_thach;
    const mRes = await maintainShop(uid, 1, { now: t48 });
    assert.equal(mRes.success, true);
    st = __getQuanliTestState(uid);
    assert.equal(Number(st.shops[0].condition_pct), 100);
    assert.ok(st.user.linh_thach < balBefore);
    assert.equal(Number(st.shops[0].rep_level), 5);

    // Vacation mode freezes condition at 100%
    await performQuanliAction(uid, { action: 'vacation_toggle', vacation_mode: true, now: t48 });
    await getQuanliHub(uid, { now: t96 });
    st = __getQuanliTestState(uid);
    assert.equal(Number(st.shops[0].condition_pct), 100);

    // Turn off vacation & enable auto_maintain; 48h later condition drops < 70% and auto-restores to 100%
    await performQuanliAction(uid, { action: 'vacation_toggle', vacation_mode: false, now: t96 });
    const autoRes = await toggleAutoMaintain(uid, true, { now: t96 });
    assert.equal(autoRes.success, true);
    assert.equal(autoRes.auto_maintain, true);
    const tPlus48 = new Date('2026-12-07T00:00:00.000Z');
    await getQuanliHub(uid, { now: tPlus48 });
    st = __getQuanliTestState(uid);
    assert.equal(Number(st.shops[0].condition_pct), 100);
  } finally {
    __resetQuanliTestStore();
  }
});
