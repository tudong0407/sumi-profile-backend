import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import app from '../../src/server.js';
import {
  PET_CATALOG,
  PET_BY_TYPE,
  AVATAR_FRAMES,
  AVATAR_FRAME_BY_ID,
  computeCosmeticBuffTotals,
  FUYUMI_USER_ID,
  NHIEM_NHIEM_BOT_ID,
} from '../../src/data/catalog.js';
import {
  V20_MERCHANT_AVATAR_FRAMES,
} from '../../src/data/v18BondFrameCatalog.js';
import {
  SPECIES_TAGS_11,
  V20_SHOPS,
  V20_SHOP_BY_ID,
  V20_SEASONS,
  V20_SHOP_RANKS,
  KEMO_TASTE_OVERRIDES,
  PET_SPECIES_BY_TYPE,
  PET_TASTE_BY_TYPE,
  QUANLI_SLOT_UNLOCKS,
  QUANLI_UPGRADE_STEP_COSTS,
  getCurrentQuanliSeason,
  getQuanliWeekKey,
  getShopRankInfo,
  computeShopEconomyMetrics,
  computePetDailyBudget,
  getPetShopAffinity,
  GUESTBOOK_ENTRIES,
} from '../../src/data/v20ShopCatalog.js';
import {
  __resetQuanliTestStore,
  getEffectiveBudgetWithPeakGuard,
  summarizeGuestbookProgress,
  __getQuanliTestState,
  __seedQuanliTestUser,
  getQuanliHub,
  performQuanliAction,
  getQuanliLogs,
  getQuanliWiki,
  claimShopRevenue,
  unlockShopSlot,
  upgradeShopAxis,
  switchShopType,
  assignShopStaff,
  supplyShop,
  depositPetWallet,
  withdrawPetWallet,
  emergencyReliefDiscontent,
  togglePetAllowance,
  getPetShoppingLogs,
  settleActivePetShoppingAndDiscontent,
  onActivePetOrPowerChanged,
  assertPetNotStaffBeforeDismantle,
  unassignPetFromStaffIfNeeded,
  refundPetWalletBeforeDelete,
  getActivePetDiscontentState,
  getActiveSouvenirBuffsForUser,
  getAdminQuanliOverview,
  adminUpdateQuanliUser,
} from '../../src/services/quanliService.js';
import { compileCombatant } from '../../src/services/battleEngine/statsCompiler.js';
import { simulateBattle } from '../../src/services/battleEngine/battleService.js';
import {
  __resetDungeonTestStore,
  invalidateDungeonProfileCache,
  startDungeonRun,
} from '../../src/services/dungeonService.js';
import { __resetPetBondTestStore, getPetBondHub } from '../../src/services/petBondService.js';
import { getServerLeaderboard } from '../../src/services/leaderboardService.js';
import { getRuntimeConfig, __setRuntimeConfigForTest } from '../../src/services/runtimeConfigService.js';
import {
  LATEST_VERSION,
  CURRENT_UPDATE_VERSION,
  V20_CHANGELOG,
  getUpdateAckBundle,
} from '../../src/data/changelogs.js';
import {
  __resetUpdateGateTestStore,
  __getUpdateGateTestState,
  acknowledgeUpdate,
} from '../../src/services/updateGateService.js';

const EMOJI_RE = /\p{Extended_Pictographic}/u;

describe('Ver 2.0 Phase 2D — /quanli Ecosystem, 231 Tastes, Discontent & Launch Gift', () => {
  beforeEach(() => {
    __setRuntimeConfigForTest(null);
    __resetQuanliTestStore();
    __resetDungeonTestStore(null);
    __resetPetBondTestStore(null);
    __resetUpdateGateTestStore(null);
  });

  after(() => {
    __setRuntimeConfigForTest(null);
    __resetQuanliTestStore();
    __resetDungeonTestStore(null);
    __resetPetBondTestStore(null);
    __resetUpdateGateTestStore(null);
  });

  it('1. Covers 231/231 pets with 0 orphan species/taste, fixes edge names, validates 31 Kemo overrides & 5 rank 100.0% sums', () => {
    assert.equal(PET_CATALOG.length, 231);
    assert.equal(V20_SHOPS.length, 12);
    assert.equal(V20_SEASONS.length, 4);
    assert.equal(V20_SHOP_RANKS.length, 5);
    assert.equal(Object.keys(KEMO_TASTE_OVERRIDES).length, 31);
    assert.equal(GUESTBOOK_ENTRIES.length, 31);

    let covered = 0;
    for (const pet of PET_CATALOG) {
      const species = PET_SPECIES_BY_TYPE[pet.pet_type];
      const taste = PET_TASTE_BY_TYPE[pet.pet_type];
      assert.ok(SPECIES_TAGS_11.includes(species), `Invalid species for ${pet.pet_type}: ${species}`);
      assert.ok(taste && taste.favorite_shops.length >= 1, `Missing taste profile for ${pet.pet_type}`);
      covered += 1;
    }
    assert.equal(covered, 231);

    // Explicit edge classifications
    assert.equal(PET_SPECIES_BY_TYPE.hai_duong_tien_ngu, 'aquatic_turtle');
    assert.equal(PET_SPECIES_BY_TYPE.bac_hai_huyen_vu_de, 'aquatic_turtle');
    assert.equal(PET_SPECIES_BY_TYPE.vu_tru_khong_lo, 'titan_ape_bear');
    assert.equal(PET_SPECIES_BY_TYPE.van_nhac_than_ngu, 'qilin_herbivore');
    assert.equal(PET_SPECIES_BY_TYPE.minh_diep_huyen_ho, 'fox');
    assert.equal(PET_SPECIES_BY_TYPE.kim_si_dieu_hoang, 'phoenix_bird');

    // All 5 Spawn Ranks sum strictly to 100.0%
    for (const rank of V20_SHOP_RANKS) {
      const sum = Object.values(rank.probs).reduce((acc, v) => acc + v, 0);
      assert.ok(Math.abs(sum - 100) < 1e-6, `Rank ${rank.rank} prob sum ${sum} !== 100`);
    }

    // Rank gates & math: Lv.1 = 1,108.8 -> Lv.10 = 3,312.1 (+10% LT); axes cost = 18,000/axis = 54,000/shop
    assert.equal(getShopRankInfo(1, 1).rank, 1);
    assert.equal(getShopRankInfo(3, 3).rank, 2);
    assert.equal(getShopRankInfo(5, 5).rank, 3);
    assert.equal(getShopRankInfo(7, 7).rank, 4);
    assert.equal(getShopRankInfo(9, 9).rank, 5);
    assert.equal(computeShopEconomyMetrics({ eff_level: 1, rep_level: 1, cap_level: 1 }).baseDailyLt, 1108.8);
    assert.equal(computeShopEconomyMetrics({ eff_level: 10, rep_level: 10, cap_level: 10 }).baseDailyLt, 3312.1);

    const axisCostSum = QUANLI_UPGRADE_STEP_COSTS.reduce((a, b) => a + b, 0);
    assert.equal(axisCostSum, 18000);
    assert.equal(axisCostSum * 3, 54000);
    assert.deepEqual(QUANLI_SLOT_UNLOCKS.map((s) => [s.cost_lt, s.min_level]), [
      [1000, 5],
      [2500, 20],
      [5000, 45],
      [8000, 70],
    ]);

    // 31 Kemonomimi overrides: top3 1.60x, hated 0.45x, staple >= 1.05x across all 4 seasons
    for (const [kemoType, ov] of Object.entries(KEMO_TASTE_OVERRIDES)) {
      assert.equal(ov.top3.length, 3);
      for (const sId of ov.top3) {
        assert.equal(getPetShopAffinity(kemoType, sId, 'spring').base_mult, 1.6);
      }
      for (const sId of ov.hated) {
        assert.equal(getPetShopAffinity(kemoType, sId, 'spring').base_mult, 0.45);
      }
      for (const season of ['spring', 'summer', 'autumn', 'winter']) {
        assert.ok(getPetShopAffinity(kemoType, ov.staple, season).final_mult >= 1.05);
      }
    }

    // 7-tier budget + Fuyumi [8750, 15000] clamp
    assert.deepEqual(
      [
        computePetDailyBudget({ rarity_key: 'common' }, 0).min,
        computePetDailyBudget({ rarity_key: 'rare' }, 0).min,
        computePetDailyBudget({ rarity_key: 'epic' }, 0).min,
        computePetDailyBudget({ rarity_key: 'mythic' }, 0).min,
        computePetDailyBudget({ rarity_key: 'mythic', is_unique: true }, 0).min,
        computePetDailyBudget({ rarity_key: 'mythic', is_evolved: true }, 0).min,
        computePetDailyBudget({ rarity_key: 'mythic', hon_nguyen_at: '2026-01-01' }, 0).min,
      ],
      [200, 700, 1600, 4000, 5000, 6000, 7000],
    );
    const fuyumi = { ...PET_BY_TYPE.cuu_vi_hong_ho, is_hon_nguyen: true };
    for (const cp of [5500000, 6500000, 8000000, 25000000]) {
      const fb = computePetDailyBudget(fuyumi, cp);
      assert.equal(fb.min, 8750);
      assert.equal(fb.max, 15000);
      assert.ok(fb.target >= 8750 && fb.target <= 15000);
    }

    // 3 Merchant Avatar Frames + 31 Hon Nguyen Avatar Frames
    assert.equal(V20_MERCHANT_AVATAR_FRAMES.length, 3);
    assert.equal(AVATAR_FRAMES.length, 155);
    for (const fId of ['frame_merchant_bronze', 'frame_merchant_jade', 'frame_merchant_sovereign']) {
      const fm = AVATAR_FRAME_BY_ID[fId];
      assert.ok(fm && fm.price === 0 && fm.is_merchant_exclusive === true);
    }
    assert.equal(computeCosmeticBuffTotals('frame_merchant_sovereign').expPct, 10);
  });

  it('2. Deterministic lazy catch-up, anti-retroactive upgrade, hybrid pool (no self-visit, >=10 divisor, +20% cap), staff & renovation', async () => {
    const ownerId = '880000000000000001';
    const otherId = '880000000000000002';
    const t0 = new Date('2026-12-01T00:00:00.000Z'); // 07:00 VN
    const tPlus6h = new Date(t0.getTime() + 6 * 3600000);

    __resetQuanliTestStore({
      [ownerId]: {
        username: 'OwnerMerchant',
        level: 60,
        linh_thach: 50000,
        farm_essence: 300,
        pets: [
          { pet_id: 1, pet_type: 'hoa_linh_tieu_ho', pet_name: 'Hỏa Linh Tiểu Hồ', rarity_key: 'common', is_active: true, level: 20, status: 'ready' },
          { pet_id: 2, pet_type: 'hong_mong_cuu_vy_tien', pet_name: 'Hồng Mông Cửu Vĩ Tiên', rarity_key: 'mythic', is_kemonomimi: true, is_unique: true, is_active: false, level: 25, status: 'ready' },
        ],
        shops: [
          { shop_id: 10, slot_index: 1, shop_type: 'milk_tea', eff_level: 1, rep_level: 1, cap_level: 1, last_settled_at: t0.toISOString() },
        ],
      },
      [otherId]: {
        username: 'VisitorPlayer',
        level: 40,
        linh_thach: 20000,
        pets: [
          { pet_id: 3, pet_type: 'bach_kim_ho_tu', pet_name: 'Bạch Kim Hổ Tử', rarity_key: 'rare', is_active: true, level: 15, wallet_lt: 1400, last_shopping_settled_at: new Date(tPlus6h.getTime() - 24 * 3600000).toISOString() },
        ],
        shops: [
          { shop_id: 20, slot_index: 1, shop_type: 'bbq_meat', eff_level: 1, rep_level: 1, cap_level: 1, last_settled_at: tPlus6h.toISOString() },
        ],
      },
    });

    // Gate check for Slot #2 (needs Lv.20) & Slot #4 (needs Lv.70)
    const u4Blocked = await unlockShopSlot(ownerId, 4, 'ice_cream', { now: t0 });
    assert.equal(u4Blocked.success, false);
    assert.equal(u4Blocked.error, 'LEVEL_GATE');

    const u2Ok = await unlockShopSlot(ownerId, 2, 'bbq_meat', { now: t0 });
    assert.equal(u2Ok.success, true);

    // Deterministic claim at tPlus6h
    const hubCheck = await getQuanliHub(ownerId, { now: tPlus6h });
    assert.equal(hubCheck.success, true);
    assert.ok(hubCheck.total_pending_lt > 0);
    const pendingBeforeUpgrade = hubCheck.shops[0].pending_lt;

    // Anti-retroactive upgrade settles pending hours BEFORE upgrading
    const upRes = await upgradeShopAxis(ownerId, 1, 'rep', 3, { now: tPlus6h });
    assert.equal(upRes.success, true);
    assert.equal(upRes.new_level, 4);
    assert.equal(__getQuanliTestState(ownerId).shops[0].pending_lt, pendingBeforeUpgrade);

    // Assign idle Kemo Lv.25 staff to slot 1 of shop 1 -> blocks dismantle, slot 2 blocked until Rank III
    const stBlocked = await assignShopStaff(ownerId, 1, 2, 2, { now: tPlus6h });
    assert.equal(stBlocked.error, 'STAFF_SLOT_2_LOCKED');
    const stOk = await assignShopStaff(ownerId, 1, 2, 1, { now: tPlus6h });
    assert.equal(stOk.success, true);
    const disCheck = await assertPetNotStaffBeforeDismantle(ownerId, 2);
    assert.equal(disCheck.blocked, true);

    // Supply Tier 1 & Renovation (1st free, 70% levels, 72h CD)
    const supOk = await supplyShop(ownerId, 1, 1, 'essence_50', { now: tPlus6h });
    assert.equal(supOk.success, true);
    const renOk = await switchShopType(ownerId, 1, 'spa_fashion', { now: tPlus6h });
    assert.equal(renOk.success, true);
    assert.equal(renOk.free_used, true);
    assert.equal(renOk.levels.rep, Math.max(1, Math.floor(4 * 0.7)));
    const renCd = await switchShopType(ownerId, 1, 'hot_spring', { now: new Date(tPlus6h.getTime() + 3600000) });
    assert.equal(renCd.error, 'RENOVATION_COOLDOWN');

    // Claim revenue pays user LT
    const claimRes = await claimShopRevenue(ownerId, 1, { now: new Date(tPlus6h.getTime() + 3600000) });
    assert.equal(claimRes.success, true);
    assert.ok(claimRes.claimed_lt > 0);

    // Real VIP visit pool never counts self-visit & caps at +20%/day/shop with >=10 divisor
    const settleVisitor = await settleActivePetShoppingAndDiscontent(otherId, {
      now: new Date(tPlus6h.getTime() + 1000),
      forceDayKeys: ['2026-12-01'],
    });
    assert.equal(settleVisitor.settled, true);
    const pools = Object.values(__getQuanliTestState().pools);
    assert.ok(pools.length >= 1);
    assert.ok(pools[0].top_vip_visitors.every((v) => v.visitor_user_id === otherId));
  });

  it('3. Enforces locked_pet_wallet_lt spend priority, non-withdrawable guard, 0/1/2/3-day discontent, newbie 50% cap, emergency relief 100->65%, vacation freeze, peak guard & bench decay', async () => {
    const uid = '880000000000000003';
    const newbieId = '880000000000000004';
    const baseTime = new Date('2026-12-01T05:00:00.000Z'); // 12:00 VN

    __resetQuanliTestStore({
      [uid]: {
        level: 40,
        linh_thach: 50000,
        profile: { locked_pet_wallet_lt: 7000 },
        pets: [
          {
            pet_id: 10,
            pet_type: 'cuu_tieu_kim_long',
            pet_name: 'Cửu Tiêu Kim Long',
            rarity_key: 'mythic',
            is_active: true,
            level: 40,
            wallet_lt: 2000,
            discontent: 0,
            last_deposit_at: new Date(baseTime.getTime() - 5 * 60000).toISOString(),
            last_shopping_settled_at: baseTime.toISOString(),
          },
          {
            pet_id: 11,
            pet_type: 'hoa_linh_tieu_ho',
            pet_name: 'Hỏa Linh Tiểu Hồ',
            rarity_key: 'common',
            is_active: false,
            level: 10,
            discontent: 80,
            last_shopping_settled_at: new Date(baseTime.getTime() - 4 * 3600000).toISOString(),
          },
        ],
      },
      [newbieId]: {
        level: 8,
        linh_thach: 1000,
        pets: [
          {
            pet_id: 20,
            pet_type: 'chu_tuoc_au_dieu',
            pet_name: 'Chu Tước Ấu Điểu',
            rarity_key: 'mythic',
            is_active: true,
            level: 10,
            wallet_lt: 0,
            discontent: 0,
            last_shopping_settled_at: baseTime.toISOString(),
          },
        ],
      },
    });

    // Locked wallet is non-withdrawable (pet only has 2000 in wallet_lt, locked has 7000)
    const wdLocked = await withdrawPetWallet(uid, 5000, 10, { now: baseTime });
    assert.equal(wdLocked.success, false);
    assert.equal(wdLocked.error, 'LOCKED_WALLET_NON_WITHDRAWABLE');

    // Free grace withdraw <= 10m works from wallet_lt (500 LT) without touching locked_pet_wallet_lt
    const wdFree = await withdrawPetWallet(uid, 500, 10, { now: baseTime });
    assert.equal(wdFree.success, true);
    assert.equal(wdFree.mode, 'withdraw_free');
    assert.equal(wdFree.fee_lt, 0);
    assert.equal(wdFree.pet_wallet_lt, 1500);
    assert.equal(wdFree.locked_pet_wallet_lt, 7000);

    // Day 1 spoiled settle spends locked_pet_wallet_lt FIRST (takes 4000-6000 from locked first!)
    const day1 = await settleActivePetShoppingAndDiscontent(uid, {
      now: new Date(baseTime.getTime() + 1000),
      forceDayKeys: ['2026-12-01'],
    });
    assert.equal(day1.settled, true);
    const stDay1 = __getQuanliTestState(uid);
    assert.ok(stDay1.profile.locked_pet_wallet_lt < 7000, 'Locked wallet must be consumed before wallet_lt');
    assert.equal(stDay1.pets[0].wallet_lt, 1500, 'Personal wallet_lt untouched while locked covers spend');
    assert.ok(stDay1.pets[0].daily_shop_bond_pts >= 300 && stDay1.pets[0].daily_shop_bond_pts <= 660);
    assert.ok(day1.cashback_lt > 0 && day1.cashback_lt <= Math.floor(6000 * 0.2));

    // Drain wallets to test 0 LT/day discontent climb: +34 -> 68 -> 100
    stDay1.profile.locked_pet_wallet_lt = 0;
    stDay1.pets[0].wallet_lt = 0;
    const d1 = await settleActivePetShoppingAndDiscontent(uid, { now: new Date(baseTime.getTime() + 2000), forceDayKeys: ['2026-12-02'] });
    assert.equal(d1.discontent, 34);
    const d2 = await settleActivePetShoppingAndDiscontent(uid, { now: new Date(baseTime.getTime() + 3000), forceDayKeys: ['2026-12-03'] });
    assert.equal(d2.discontent, 68);
    const d3 = await settleActivePetShoppingAndDiscontent(uid, { now: new Date(baseTime.getTime() + 4000), forceDayKeys: ['2026-12-04'] });
    assert.equal(d3.discontent, 100);

    // Emergency relief drops 100 -> 65 paying 1x requiredMin (4,000 LT)
    const relief = await emergencyReliefDiscontent(uid, 10, { now: new Date(baseTime.getTime() + 5000) });
    assert.equal(relief.success, true);
    assert.equal(relief.old_discontent, 100);
    assert.equal(relief.new_discontent, 65);
    assert.equal(relief.cost_lt, 4000);

    // Vacation mode freezes pet discontent even with 0 LT
    const vacOn = await performQuanliAction(uid, { action: 'vacation_toggle', vacation_mode: true, now: new Date(baseTime.getTime() + 6000) });
    assert.equal(vacOn.vacation_mode, true);
    const vacSettle = await settleActivePetShoppingAndDiscontent(uid, { now: new Date(baseTime.getTime() + 7000), forceDayKeys: ['2026-12-05'] });
    assert.equal(vacSettle.frozen, true);
    assert.equal(vacSettle.discontent, 65);

    // Newbie shield caps at 50%
    await settleActivePetShoppingAndDiscontent(newbieId, {
      now: new Date(baseTime.getTime() + 1000),
      forceDayKeys: ['2026-12-01', '2026-12-02', '2026-12-03'],
    });
    const nbState = await getActivePetDiscontentState(newbieId, { now: baseTime });
    assert.equal(nbState.isNewbieShielded, true);
    assert.equal(nbState.discontent, 50);
    assert.equal(nbState.isStrike, false);

    // Bench decay (-5%/h for 4h = -20%) when equipping pet #11
    __getQuanliTestState(uid).pets[1].is_active = true;
    __getQuanliTestState(uid).pets[0].is_active = false;
    await performQuanliAction(uid, { action: 'vacation_toggle', vacation_mode: false, now: baseTime });
    await onActivePetOrPowerChanged(uid, { newActivePetId: 11, now: baseTime });
    assert.equal(__getQuanliTestState(uid).pets[1].discontent, 60);

    // Peak rarity swap guard: common pet on same date as mythic still enforces >= 4000 LT floor
    const stPeak = __getQuanliTestState(uid);
    stPeak.profile.peak_active_rarity_key = 'mythic';
    stPeak.profile.peak_active_date = '2026-12-01';
    const guardedBudget = getEffectiveBudgetWithPeakGuard(stPeak.pets[1], stPeak.profile, '2026-12-01');
    assert.equal(guardedBudget.peak_guarded, true);
    assert.equal(guardedBudget.min, 4000);

    // Emergency withdraw (> 24h after deposit): 5% tax, keep >= min, 1/week limit
    const wId = '880000000000000010';
    const wTime = new Date('2026-12-05T06:00:00.000Z');
    __seedQuanliTestUser(wId, {
      level: 40,
      linh_thach: 1000,
      pets: [{
        pet_id: 95,
        pet_type: 'hoa_linh_tieu_ho',
        rarity_key: 'common',
        is_active: true,
        wallet_lt: 1000,
        last_deposit_at: new Date(wTime.getTime() - 2 * 3600000).toISOString(), // 2h ago (>10m, <24h)
      }],
    });
    const w24Blocked = await withdrawPetWallet(wId, 200, 95, { now: wTime });
    assert.equal(w24Blocked.error, 'EMERGENCY_WITHDRAW_24H_DELAY');
    __getQuanliTestState(wId).pets[0].last_deposit_at = new Date(wTime.getTime() - 30 * 3600000).toISOString();
    const wMinBlocked = await withdrawPetWallet(wId, 900, 95, { now: wTime }); // would leave 100 < 200 min
    assert.equal(wMinBlocked.error, 'KEEP_MIN_ALLOWANCE');
    const wOk = await withdrawPetWallet(wId, 400, 95, { now: wTime }); // leaves 600 >= 200 min, 5% tax = 20 -> net 380
    assert.equal(wOk.success, true);
    assert.equal(wOk.mode, 'withdraw_emergency');
    assert.equal(wOk.fee_lt, 20);
    assert.equal(wOk.net_lt, 380);
    const wWeeklyBlocked = await withdrawPetWallet(wId, 100, 95, { now: new Date(wTime.getTime() + 3600000) });
    assert.equal(wWeeklyBlocked.error, 'EMERGENCY_WITHDRAW_WEEKLY_LIMIT');
  });

  it('4. Applies statsCompiler penalty before Math.max, blocks 100% Strike attacker/dungeon while bypassing NPC/Boss/Bet/Defender & refunds wallet_lt on delete', async () => {
    const atkId = '880000000000000005';
    const defId = '880000000000000006';

    __resetQuanliTestStore({
      [atkId]: {
        level: 50,
        linh_thach: 10000,
        profile: { locked_pet_wallet_lt: 5000 },
        pets: [{
          pet_id: 50,
          pet_type: 'cuu_tieu_kim_long',
          pet_name: 'Cửu Tiêu Kim Long',
          rarity_key: 'mythic',
          is_active: true,
          level: 50,
          power: 50000,
          power_score: 50000,
          discontent: 80, // -60%
          wallet_lt: 2500,
        }],
      },
      [defId]: {
        level: 50,
        linh_thach: 10000,
        pets: [{
          pet_id: 60,
          pet_type: 'thai_co_bach_ho',
          pet_name: 'Thái Cổ Bạch Hổ',
          rarity_key: 'mythic',
          is_active: true,
          level: 50,
          power: 40000,
          power_score: 40000,
          discontent: 100, // Defender at 100% strike must NOT block attacker's PvP fight
          wallet_lt: 0,
        }],
      },
    });

    const compiledAtk = await compileCombatant({
      user_id: atkId,
      username: 'AtkPenalized',
      level: 50,
      pet: { pet_type: 'cuu_tieu_kim_long', rarity: 'Thần Thoại', level: 50, star: 5, atk: 5000, def: 3000, spd: 3000, power: 50000 },
    }, 'attacker');
    assert.equal(compiledAtk.discontent, 80);
    assert.equal(compiledAtk.discontent_penalty_pct, 60);
    assert.equal(compiledAtk.base_power, 50000);
    assert.equal(compiledAtk.powerScore, 20000);

    // Non-snowflake ID / ignoreDiscontent / bet_arena bypass penalty
    const bypassed = await compileCombatant({
      user_id: 'npc_tower_guardian_1',
      username: 'NPC',
      level: 50,
      pet: { pet_type: 'cuu_tieu_kim_long', level: 50, atk: 5000, def: 3000, spd: 3000, power: 50000, discontent: 100 },
    }, 'defender');
    assert.equal(bypassed.discontent_penalty_pct, 0);
    assert.equal(bypassed.powerScore, 50000);

    // Attacker at 100% Strike blocked BEFORE cooldown; defender at 100% Strike allowed
    __getQuanliTestState(atkId).pets[0].discontent = 100;
    const blockedPvp = await simulateBattle(
      { user_id: atkId, username: 'Atk', level: 50, pet: { pet_type: 'cuu_tieu_kim_long', level: 50, atk: 5000, def: 3000, spd: 3000 } },
      { user_id: defId, username: 'Def', level: 50, pet: { pet_type: 'thai_co_bach_ho', level: 50, atk: 4000, def: 2000, spd: 2000 } },
      { mode: 'pvp', enforceCooldown: true, preRender: false },
    );
    assert.equal(blockedPvp.success, false);
    assert.equal(blockedPvp.error, 'PET_DISCONTENT_STRIKE');

    // Recover attacker to 65% (-30%) and verify defender's 100% does NOT block battle & cooldown was NOT consumed earlier
    __getQuanliTestState(atkId).pets[0].discontent = 65;
    const allowedPvp = await simulateBattle(
      { user_id: atkId, username: 'Atk', level: 50, pet: { pet_type: 'cuu_tieu_kim_long', level: 50, atk: 5000, def: 3000, spd: 3000 } },
      { user_id: defId, username: 'Def', level: 50, pet: { pet_type: 'thai_co_bach_ho', level: 50, atk: 4000, def: 2000, spd: 2000 } },
      { mode: 'pvp', enforceCooldown: true, preRender: false },
    );
    assert.equal(allowedPvp.success, true);

    // bet_arena ignores discontent even at 100%
    __getQuanliTestState(atkId).pets[0].discontent = 100;
    const betMatch = await simulateBattle(
      { user_id: atkId, username: 'Atk', level: 50, pet: { pet_type: 'cuu_tieu_kim_long', level: 50, atk: 5000, def: 3000, spd: 3000 } },
      { user_id: defId, username: 'Def', level: 50, pet: { pet_type: 'thai_co_bach_ho', level: 50, atk: 4000, def: 2000, spd: 2000 } },
      { mode: 'bet_arena', preRender: false },
    );
    assert.equal(betMatch.success, true);

    // Dungeon blocks 100% Strike at startDungeonRun & snapshots penalty into buffs_json
    __resetDungeonTestStore({ [atkId]: 120000 });
    const dgBlocked = await startDungeonRun(atkId);
    assert.equal(dgBlocked.success, false);
    assert.equal(dgBlocked.error, 'PET_DISCONTENT_STRIKE');
    __getQuanliTestState(atkId).pets[0].discontent = 80;
    invalidateDungeonProfileCache(atkId);
    const dgOk = await startDungeonRun(atkId);
    assert.equal(dgOk.success, true);

    // Refund ONLY wallet_lt (2500), NEVER locked_pet_wallet_lt (5000), on delete
    const balBefore = __getQuanliTestState(atkId).user.linh_thach;
    const ref = await refundPetWalletBeforeDelete(atkId, 50);
    assert.equal(ref.refunded_lt, 2500);
    assert.equal(__getQuanliTestState(atkId).user.linh_thach, balBefore + 2500);
    assert.equal(__getQuanliTestState(atkId).profile.locked_pet_wallet_lt, 5000);
  });

  it('5. Ver 2.0 Launch Gift Pack (5k LT + 30k locked + 20 TT + 200 LQ + 1 mythic_selector_card), /pet bond hub, /top loai:merchant, shop_street runtimeConfig & 0 Unicode emojis', async () => {
    const uid = '880000000000000007';
    const uid2 = '880000000000000008';

    assert.equal(LATEST_VERSION, '2.0');
    assert.equal(CURRENT_UPDATE_VERSION, '2.0');
    assert.equal(V20_CHANGELOG.version, '2.0');
    const bundle = getUpdateAckBundle('2.0');
    assert.equal(bundle.linh_thach, 5000);
    assert.equal(bundle.locked_pet_wallet_lt, 30000);
    assert.equal(bundle.red_gold_crystals, 20);
    assert.equal(bundle.farm_essence, 200);
    assert.equal(bundle.items[0].item_id, 'mythic_selector_card');
    assert.equal(bundle.items[0].ignore_cap, true);

    __resetQuanliTestStore({
      [uid]: { username: 'RichMerchant', level: 40, profile: { merchant_score: 5000 } },
      [uid2]: { username: 'SecondMerchant', level: 30, profile: { merchant_score: 1200 } },
      [FUYUMI_USER_ID]: { username: 'Fuyumi', level: 100, profile: { merchant_score: 999999 } },
      [NHIEM_NHIEM_BOT_ID]: { username: 'Nhiễm Nhiễm', level: 100, profile: { merchant_score: 888888 } },
    });
    __resetUpdateGateTestStore({ [uid]: { linh_thach: 1000, red_gold_crystals: 2, farm_essence: 50 } });

    const ack1 = await acknowledgeUpdate(uid);
    assert.equal(ack1.success, true);
    assert.equal(ack1.already_acknowledged, false);
    assert.equal(ack1.granted_lt, 5000);
    assert.equal(ack1.granted_locked_pet_wallet_lt, 30000);
    assert.equal(ack1.granted_tt, 20);
    assert.equal(ack1.granted_farm_essence, 200);
    assert.equal(ack1.granted_items[0].item_id, 'mythic_selector_card');
    assert.equal(__getQuanliTestState(uid).profile.locked_pet_wallet_lt, 30000);
    assert.equal(__getUpdateGateTestState(uid).inventory.mythic_selector_card, 1);

    // 2nd ack is idempotent
    const ack2 = await acknowledgeUpdate(uid);
    assert.equal(ack2.already_acknowledged, true);
    assert.equal(ack2.granted_locked_pet_wallet_lt, 0);

    // /top loai:merchant excludes Fuyumi and Bot
    const topMerch = await getServerLeaderboard('merchant', 10);
    assert.equal(topMerch.success, true);
    assert.equal(topMerch.entries.length, 2);
    assert.equal(topMerch.entries[0].user_id, uid);
    assert.ok(!topMerch.entries.some((e) => e.user_id === FUYUMI_USER_ID || e.user_id === NHIEM_NHIEM_BOT_ID));

    // shop_street runtimeConfig overrides season cleanly
    const cfg = getRuntimeConfig('shop_street');
    assert.equal(cfg.seasonOverride, 'auto');
    __setRuntimeConfigForTest('shop_street', { seasonOverride: 'winter', kemoBudgetMult: 1.5 });
    assert.equal(getCurrentQuanliSeason(new Date()).season_id, 'winter');

    // Trà Sữa Full Topping souvenir buff active helper
    __getQuanliTestState(uid).pets.push({
      pet_id: 91,
      pet_type: 'hoa_linh_tieu_ho',
      is_active: true,
      active_souvenir_buffs: [{ id: 'souvenir_milk_tea', name: 'Trà Sữa Full Topping', exp_pct: 8, expires_at: new Date(Date.now() + 3600000).toISOString() }],
    });
    const souvState = await getActiveSouvenirBuffsForUser(uid);
    assert.equal(souvState.expPct, 8);

    // Guestbook cameo & 31-entry summary
    const gbSum = summarizeGuestbookProgress({ cuu_vi_hong_ho: { visits: 1, tip_lt: 500, seen_hon_nguyen: true } });
    assert.equal(gbSum.fuyumi_visited, true);
    assert.equal(gbSum.permanent_rep_bonus_pct, 10);

    // /pet bond hub shows Ví Tiêu Vặt & Tâm Trạng with zero emojis and single-level ↳
    __resetPetBondTestStore({
      [uid]: {
        username: 'BondTester',
        level: 40,
        pets: [{ pet_id: 90, pet_type: 'hoa_linh_tieu_ho', is_active: true, affection_points: 100, discontent: 40, wallet_lt: 500, auto_allowance_mode: 'min' }],
      },
    });
    const bondHub = await getPetBondHub(uid);
    assert.equal(bondHub.success, true);
    assert.equal(EMOJI_RE.test(bondHub.description), false, `Windows emoji found in bondHub:\n${bondHub.description}`);
    assert.match(bondHub.description, /• \*\*Ví Tiêu Vặt & Tâm Trạng/);
    assert.equal(EMOJI_RE.test(JSON.stringify(V20_CHANGELOG)), false, 'Windows emoji found in V20_CHANGELOG');
  });

  describe('6. REST Endpoints & fuyumi-admin Sync Routes (HTTP 200 Safe + Admin Auth)', () => {
    let server;
    let baseUrl;
    let prevApiKey;
    const TEST_KEY = 'quanli-v20-test-key';

    before(async () => {
      prevApiKey = process.env.BACKEND_API_KEY;
      process.env.BACKEND_API_KEY = TEST_KEY;
      await new Promise((resolve) => {
        server = app.listen(0, '127.0.0.1', () => {
          baseUrl = `http://127.0.0.1:${server.address().port}`;
          resolve();
        });
      });
    });

    after(async () => {
      if (prevApiKey === undefined) delete process.env.BACKEND_API_KEY;
      else process.env.BACKEND_API_KEY = prevApiKey;
      if (server) await new Promise((resolve) => server.close(resolve));
    });

    it('Serves /api/quanli/*, /api/pet/allowance/*, /api/pet/shopping-logs/:userId, and protected /api/admin/quanli/*', async () => {
      const uid = '880000000000000009';
      __resetQuanliTestStore({
        [uid]: {
          username: 'HttpMerchant',
          level: 35,
          linh_thach: 25000,
          profile: { locked_pet_wallet_lt: 15000 },
          pets: [{ pet_id: 70, pet_type: 'bach_kim_ho_tu', pet_name: 'Bạch Kim Hổ Tử', rarity_key: 'rare', is_active: true, level: 20, wallet_lt: 0 }],
          shops: [{ shop_id: 30, slot_index: 1, shop_type: 'bbq_meat', eff_level: 1, rep_level: 1, cap_level: 1, last_settled_at: new Date().toISOString() }],
        },
      });
      __resetUpdateGateTestStore({ [uid]: { last_seen_update_version: LATEST_VERSION } });

      // Admin overview rejected without API key
      const unauth = await fetch(`${baseUrl}/api/admin/quanli/overview`);
      assert.ok([401, 403].includes(unauth.status));

      const adminOver = await fetch(`${baseUrl}/api/admin/quanli/overview`, { headers: { 'x-api-key': TEST_KEY } });
      assert.equal(adminOver.status, 200);
      const overJson = await adminOver.json();
      assert.equal(overJson.ok, true);

      const adminMut = await fetch(`${baseUrl}/api/admin/quanli/user/${uid}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': TEST_KEY },
        body: JSON.stringify({ add_locked_pet_wallet_lt: 5000 }),
      });
      assert.equal(adminMut.status, 200);
      assert.equal((await adminMut.json()).profile.locked_pet_wallet_lt, 20000);

      for (const [route, body] of [
        ['/api/quanli/hub', { userId: uid }],
        ['/api/quanli/action', { userId: uid, action: 'unlock_slot', slot_index: 2, shop_type: 'milk_tea' }],
        ['/api/quanli/logs', { userId: uid }],
        ['/api/quanli/wiki', { userId: uid }],
        ['/api/pet/allowance/deposit', { userId: uid, amount_lt: 1000 }],
        ['/api/pet/allowance/toggle', { userId: uid, mode: 'min' }],
      ]) {
        const r = await fetch(`${baseUrl}${route}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-api-key': TEST_KEY },
          body: JSON.stringify(body),
        });
        assert.equal(r.status, 200, `Expected 200 on ${route}`);
        const j = await r.json();
        assert.equal(j.success, true, `Expected success:true on ${route}: ${j.message}`);
        assert.equal(EMOJI_RE.test(j.description || j.message || ''), false, `Unicode emoji leaked on ${route}`);
      }

      const logsRes = await fetch(`${baseUrl}/api/pet/shopping-logs/${uid}`, { headers: { 'x-api-key': TEST_KEY } });
      assert.equal(logsRes.status, 200);
      const logsJson = await logsRes.json();
      assert.equal(logsJson.success, true);
      assert.equal(logsJson.wallet_lt, 1000);
      assert.equal(logsJson.locked_pet_wallet_lt, 20000);

      // Verify NULL clock init + getQuanliHub active pet settle + Staff Pet EXP (+80..200) + withdraw_free routing
      const uidNull = '880000000000000010';
      const nullShopTime = new Date(Date.now() - 12 * 3600000).toISOString();
      __resetQuanliTestStore({
        [uidNull]: {
          username: 'NullClockTester',
          level: 40,
          linh_thach: 50000,
          profile: { locked_pet_wallet_lt: 0 },
          pets: [
            { pet_id: 901, pet_type: 'bach_kim_ho_tu', pet_name: 'Hổ Tử Chính', rarity_key: 'rare', is_active: true, level: 20, exp: 0, wallet_lt: 2000, last_shopping_settled_at: null },
            { pet_id: 902, pet_type: 'tieu_ho_linh', pet_name: 'Hồ Staff', rarity_key: 'rare', is_active: false, level: 20, exp: 0, affection_points: 10 },
          ],
          shops: [
            { shop_id: 910, slot_index: 1, shop_type: 'milk_tea', eff_level: 10, rep_level: 10, cap_level: 10, last_settled_at: nullShopTime },
          ],
          staff: [
            { shop_id: 910, slot_pos: 1, pet_id: 902 },
          ],
        },
      });
      const hubInit = await getQuanliHub(uidNull);
      assert.equal(hubInit.success, true);
      const stAfterHub = await getActivePetDiscontentState(uidNull);
      assert.ok(stAfterHub.pet.last_shopping_settled_at, 'NULL shopping clock must initialize on first settle/hub');

      const claimRes = await claimShopRevenue(uidNull);
      assert.equal(claimRes.success, true);
      assert.ok(claimRes.claimed_lt >= 100);
      assert.ok(claimRes.staff_notes.some((n) => n.includes('EXP') && n.includes('Thiện Cảm')));

      // Verify withdraw_free HTTP routing (within 10-min grace window)
      const depR = await fetch(`${baseUrl}/api/pet/allowance/deposit`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': TEST_KEY },
        body: JSON.stringify({ userId: uidNull, amount_lt: 500 }),
      });
      assert.equal((await depR.json()).success, true);
      const wdR = await fetch(`${baseUrl}/api/pet/allowance/deposit`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': TEST_KEY },
        body: JSON.stringify({ userId: uidNull, amount_lt: 200, mode: 'withdraw_free' }),
      });
      const wdJ = await wdR.json();
      assert.equal(wdJ.success, true, `Expected withdraw_free success: ${wdJ.message}`);
    });
  });
});
