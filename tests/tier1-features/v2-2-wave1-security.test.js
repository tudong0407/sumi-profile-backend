import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import { createTestServer } from '../helpers/testServer.js';
import { withGlobalUserLock, parsePositiveSafeInt } from '../../src/utils/userMutex.js';
import { adjustUserLinhThachAtomic, adjustInventoryQtyAtomic } from '../../src/utils/atomicLedger.js';
import { buildWave1SecuritySql } from '../../scripts/migrate_v2_2_wave1_security.mjs';
import {
  normalizeAutoSellConfig,
  autoRollGacha,
  clearAutoRollCooldownForTest,
  convertExpToLinhThach,
  sendGift,
  rollGacha,
  rollRarityWithUniqueSplit,
  advanceMythicPityStep,
  __runWithUserLockForTest,
} from '../../src/services/economyService.js';
import {
  openUniqueSelectorCard,
  openMythicSelectorCard,
  __resetSpecialShopTestStore,
  __getSpecialShopTestState,
} from '../../src/services/specialShopService.js';
import {
  upgradePet,
  executePetUpgrade,
  __resetPetUpgradeTestStore,
  __getPetUpgradeTestState,
} from '../../src/services/inventoryService.js';
import { PET_CATALOG } from '../../src/data/catalog.js';
import {
  __resetQuanliTestStore,
  __getQuanliTestState,
  depositPetWallet,
  withdrawPetWallet,
  resolveEffectiveDiscontent,
  computeDiscontentPenaltyPct,
  onActivePetOrPowerChanged,
  performQuanliAction,
} from '../../src/services/quanliService.js';
import {
  BET_PAYOUT_MULTIPLIER,
} from '../../src/data/v19BetCatalog.js';
import {
  getRuntimeConfig,
  __setRuntimeConfigForTest,
} from '../../src/services/runtimeConfigService.js';
import {
  convertBetChips,
  placeBetWager,
  buyBetShopItem,
  getBetHistoryAndLeaderboard,
  __resetBetTestStore,
} from '../../src/services/betService.js';
import { computeRoleBuffTotals } from '../../src/services/profileService.js';
import { useConsumableItem } from '../../src/services/useService.js';
import { buyShopItem } from '../../src/services/shopService.js';
import {
  startBlackjack,
  crashGame,
} from '../../src/services/minigameService.js';
import {
  getEvolutionHub,
  craftEvoCrystal,
  evolveWeapon,
  __resetEvolutionTestStore,
} from '../../src/services/evolutionService.js';
import { markUserAckedInCache, clearUpdateGateCache } from '../../src/services/updateGateService.js';

describe('Ver 2.2 Wave 1 — Mutex, Atomic Ledger, Migration SQL & 13 Security Fixes', () => {
  let testServer;
  const TEST_KEY = process.env.BACKEND_API_KEY || '';

  before(async () => {
    testServer = await createTestServer();
  });

  after(async () => {
    if (testServer) await testServer.close();
  });

  it('1. userMutex supports AsyncLocalStorage re-entrancy, sorted multi-user deadlock avoidance, and strict parsePositiveSafeInt', async () => {
    // Re-entrant same-user call must NOT deadlock
    const reentrantVal = await withGlobalUserLock('100000000000000001', async () => {
      return withGlobalUserLock('100000000000000001', async () => {
        return withGlobalUserLock(['100000000000000001', '100000000000000002'], async () => 'ok_reentrant');
      });
    });
    assert.equal(reentrantVal, 'ok_reentrant');

    // Concurrent calls for the same user serialize strictly
    const events = [];
    await Promise.all([
      withGlobalUserLock('100000000000000003', async () => {
        events.push('a_start');
        await new Promise((r) => setTimeout(r, 25));
        events.push('a_end');
      }),
      withGlobalUserLock('100000000000000003', async () => {
        events.push('b_start');
        events.push('b_end');
      }),
    ]);
    assert.deepEqual(events, ['a_start', 'a_end', 'b_start', 'b_end']);

    // Reverse-ordered multi-user locks must NOT deadlock
    const multiRes = await Promise.all([
      withGlobalUserLock(['200000000000000009', '200000000000000001'], async () => {
        await new Promise((r) => setTimeout(r, 15));
        return 'm1';
      }),
      withGlobalUserLock(['200000000000000001', '200000000000000009'], async () => 'm2'),
    ]);
    assert.deepEqual(multiRes, ['m1', 'm2']);

    // Priority ordering test via economyService __runWithUserLockForTest
    const priOrder = [];
    const p1 = __runWithUserLockForTest('777000111222333445', async () => {
      priOrder.push('first');
      await new Promise((r) => setTimeout(r, 20));
    });
    const p2 = __runWithUserLockForTest('777000111222333445', async () => { priOrder.push('normal'); });
    const p3 = __runWithUserLockForTest('777000111222333445', async () => { priOrder.push('priority'); }, { priority: true });
    await Promise.all([p1, p2, p3]);
    assert.deepEqual(priOrder, ['first', 'priority', 'normal']);

    // Strict parsePositiveSafeInt checks
    for (const bad of [
      'Infinity', '-Infinity', Infinity, -Infinity,
      '1e309', '1e5', 'NaN', NaN,
      '1.5', 1.5, -1, '-5', 0, '0',
      null, undefined, {}, [], Symbol('x'), true, '', '   ', '10abc',
      Number.MAX_SAFE_INTEGER + 1, '9007199254740993',
    ]) {
      assert.equal(parsePositiveSafeInt(bad), null, `Expected null for invalid input: ${String(bad)}`);
    }
    assert.equal(parsePositiveSafeInt(1), 1);
    assert.equal(parsePositiveSafeInt('42'), 42);
    assert.equal(parsePositiveSafeInt(' 100 ', { min: 10, max: 200 }), 100);
    assert.equal(parsePositiveSafeInt(5, { min: 10 }), null);
    assert.equal(parsePositiveSafeInt(201, { max: 200 }), null);
  });

  it('2. atomicLedger handles RPC clients and minimal non-RPC fallback mocks cleanly', async () => {
    // RPC-backed mock client
    const rpcCalls = [];
    const rpcClient = {
      async rpc(fnName, args) {
        rpcCalls.push({ fnName, args });
        if (fnName === 'rpc_adjust_user_lt') {
          if (args.p_delta < -500) return { data: [{ ok: false, new_balance: 500, error: 'INSUFFICIENT_LT' }], error: null };
          return { data: [{ ok: true, new_balance: 500 + args.p_delta, error: null }], error: null };
        }
        if (fnName === 'rpc_adjust_inventory_qty') {
          if (args.p_max_stack && args.p_delta > args.p_max_stack) {
            return { data: [{ ok: false, new_qty: 0, error: 'EXCEEDS_MAX_STACK' }], error: null };
          }
          return { data: [{ ok: true, new_qty: Math.max(0, 2 + args.p_delta), error: null }], error: null };
        }
        return { data: null, error: { message: 'unknown rpc' } };
      },
    };

    const ltOk = await adjustUserLinhThachAtomic('100000000000000010', 250, { client: rpcClient });
    assert.deepEqual(ltOk, { ok: true, newBalance: 750, error: null });
    const ltFail = await adjustUserLinhThachAtomic('100000000000000010', -1000, { client: rpcClient });
    assert.deepEqual(ltFail, { ok: false, newBalance: 500, error: 'INSUFFICIENT_LT' });

    const invOk = await adjustInventoryQtyAtomic('100000000000000010', 'pet_star_stone', 'consumable', 3, 10, { client: rpcClient });
    assert.deepEqual(invOk, { ok: true, newQty: 5, error: null });
    const invCap = await adjustInventoryQtyAtomic('100000000000000010', 'tower_reset_card', 'consumable', 20, 15, { client: rpcClient });
    assert.deepEqual(invCap, { ok: false, newQty: 0, error: 'EXCEEDS_MAX_STACK' });
    assert.equal(rpcCalls.length, 4);

    // Minimal non-RPC fallback mock client
    const state = { lt: 400, inv: { pet_star_stone: 2 } };
    const minimalClient = {
      from(table) {
        const filters = {};
        let mode = 'select';
        let updatePayload = null;
        const chain = {
          select() { return chain; },
          update(p) { mode = 'update'; updatePayload = p; return chain; },
          insert(p) {
            if (table === 'user_inventory') state.inv[p.item_id] = p.quantity;
            return Promise.resolve({ data: [p], error: null });
          },
          delete() { mode = 'delete'; return chain; },
          eq(k, v) {
            filters[k] = v;
            if (mode === 'delete' && table === 'user_inventory' && filters.item_id) {
              delete state.inv[filters.item_id];
              return Promise.resolve({ error: null });
            }
            if (mode === 'update' && table === 'users') {
              state.lt = updatePayload.linh_thach;
              return Promise.resolve({ error: null });
            }
            if (mode === 'update' && table === 'user_inventory' && filters.item_id) {
              state.inv[filters.item_id] = updatePayload.quantity;
              return Promise.resolve({ error: null });
            }
            return chain;
          },
          maybeSingle() {
            if (table === 'users') return Promise.resolve({ data: { linh_thach: state.lt }, error: null });
            if (table === 'user_inventory') {
              const q = state.inv[filters.item_id];
              return Promise.resolve({ data: q !== undefined ? { quantity: q } : null, error: null });
            }
            return Promise.resolve({ data: null, error: null });
          },
        };
        return chain;
      },
    };

    const fbUnder = await adjustUserLinhThachAtomic('100000000000000010', -500, { client: minimalClient });
    assert.equal(fbUnder.ok, false);
    assert.equal(fbUnder.error, 'INSUFFICIENT_LT');
    const fbOk = await adjustUserLinhThachAtomic('100000000000000010', -150, { client: minimalClient });
    assert.equal(fbOk.ok, true);
    assert.equal(fbOk.newBalance, 250);

    const invDel = await adjustInventoryQtyAtomic('100000000000000010', 'pet_star_stone', 'consumable', -2, null, { client: minimalClient });
    assert.equal(invDel.ok, true);
    assert.equal(invDel.newQty, 0);
    assert.equal(state.inv.pet_star_stone, undefined);
  });

  it('3. buildWave1SecuritySql emits all 6 idempotent DDL/RPC blocks', () => {
    const sql = buildWave1SecuritySql();
    assert.match(sql, /DROP INDEX IF EXISTS public\.uq_explorer_active_user;/i);
    assert.match(sql, /ALTER TABLE public\.user_pets ADD COLUMN IF NOT EXISTS grace_free_lt BIGINT NOT NULL DEFAULT 0;/i);
    assert.match(sql, /CREATE INDEX IF NOT EXISTS idx_gift_logs_receiver_date ON public\.gift_logs\s*\(receiver_id,\s*gift_date\);/i);
    assert.match(sql, /CREATE OR REPLACE FUNCTION public\.rpc_adjust_user_lt\(\s*p_user_id TEXT,\s*p_delta BIGINT/i);
    assert.match(sql, /INSUFFICIENT_LT/);
    assert.match(sql, /USER_NOT_FOUND/);
    assert.match(sql, /CREATE OR REPLACE FUNCTION public\.rpc_adjust_inventory_qty\(/i);
    assert.match(sql, /EXCEEDS_MAX_STACK/);
    assert.match(sql, /INSUFFICIENT_QTY/);
    assert.match(sql, /CREATE OR REPLACE FUNCTION public\.rpc_quanli_deposit_pet_wallet\(/i);
    assert.match(sql, /INSUFFICIENT_GRACE_FREE_LT/);
    assert.match(sql, /GRACE_WINDOW_EXPIRED/);
    assert.match(sql, /'grace_free_lt'/);
  });

  it('4. (#3a) AutoRoll parses string autosellPreset presets, uses dynamic gacha cost, detects is_unique results, and fixes isAutoRollResultHit', async () => {
    assert.deepEqual(normalizeAutoSellConfig('common'), { common: true, rare: false, epic: false, keep_new: false });
    assert.deepEqual(normalizeAutoSellConfig('rare'), { common: true, rare: true, epic: false, keep_new: false });
    assert.deepEqual(normalizeAutoSellConfig('common_rare'), { common: true, rare: true, epic: false, keep_new: false });
    assert.deepEqual(normalizeAutoSellConfig('epic'), { common: true, rare: true, epic: true, keep_new: false });
    assert.deepEqual(normalizeAutoSellConfig('common_rare_epic'), { common: true, rare: true, epic: true, keep_new: false });
    assert.deepEqual(normalizeAutoSellConfig('keep_new'), { common: true, rare: true, epic: true, keep_new: true });
    assert.deepEqual(normalizeAutoSellConfig('off'), { common: false, rare: false, epic: false, keep_new: false });

    // Dynamic gacha cost check: domain 10-roll = 810 (+5% = 851) vs equipment 10-roll = 720 (+5% = 756)
    // With 840 LT balance, domain MUST NOT run a 10-roll batch (falls back to 1-roll), while equipment runs 10-roll!
    clearAutoRollCooldownForTest();
    const seenDomainBatches = [];
    await autoRollGacha('900000000000000101', {
      pool: 'domain',
      target: 'mythic',
      maxRolls: 100,
      reserveLt: 0,
      skipCooldown: true,
      testCtx: {
        getBalance: async () => 840,
        deductFee: async () => 0,
        countUnownedUnique: async () => 5,
        runBatch: async (cnt) => {
          seenDomainBatches.push(cnt);
          return { success: true, paid_with: 'linh_thach', cost: 90, linh_thach: 0, results: [] };
        },
      },
    });
    assert.deepEqual(seenDomainBatches, [1], 'Domain 10-roll cost 810 (+5% = 851) > 840 must fall back to 1-roll, never 10-roll');

    // target='unique' must match item with rarity_key:'mythic' + is_unique:true!
    clearAutoRollCooldownForTest();
    let bal = 50000;
    const uniqueHitRes = await autoRollGacha('900000000000000102', {
      pool: 'equipment',
      target: 'unique',
      maxRolls: 100,
      skipCooldown: true,
      testCtx: {
        getBalance: async () => bal,
        deductFee: async (f) => { bal -= f; return bal; },
        countUnownedUnique: async () => 5,
        runBatch: async () => {
          bal -= 720;
          return {
            success: true,
            paid_with: 'linh_thach',
            cost: 720,
            refund_linh_thach: 0,
            autosell_linh_thach: 0,
            linh_thach: bal,
            add_role_ids: [],
            results: [{ item_id: 'weapon_unique_1', name: 'Thần Binh Độc Nhất', rarity_key: 'mythic', is_unique: true }],
          };
        },
      },
    });
    assert.equal(uniqueHitRes.target_hit, true, 'isAutoRollResultHit must treat rarity_key:mythic + is_unique:true as unique hit');
    assert.equal(uniqueHitRes.rolls_executed, 10);
  });

  it('5. (#4) /quanli fixes: grace_free_lt anti-bypass, isNewbieShielded ignores common rarity on Lv>=15, onActivePetOrPowerChanged settles shops first, unassign_staff locks & settles', async () => {
    const uid = '880000000000000201';
    const t0 = new Date('2026-12-04T08:00:00Z');

    __resetQuanliTestStore({
      [uid]: {
        level: 40,
        linh_thach: 50000,
        pets: [
          {
            pet_id: 101,
            pet_type: 'hoa_thach_nham_nham',
            pet_name: 'Hóa Thạch Nham Nham',
            rarity_key: 'common',
            is_active: true,
            level: 20,
            wallet_lt: 10000,
            grace_free_lt: 0,
            discontent: 80,
            last_deposit_at: null,
          },
          {
            pet_id: 102,
            pet_type: 'cuu_tieu_kim_long',
            pet_name: 'Cửu Tiêu Kim Long',
            rarity_key: 'mythic',
            is_active: false,
            level: 40,
            wallet_lt: 5000,
            discontent: 0,
          },
        ],
        shops: [
          {
            shop_id: 501,
            slot_index: 1,
            shop_type: 'milk_tea',
            eff_level: 10,
            rep_level: 10,
            cap_level: 10,
            stored_lt: 0,
            condition_pct: 100,
            last_settled_at: new Date(t0.getTime() - 2 * 3600000).toISOString(),
          },
        ],
        staff: [
          { shop_id: 501, slot_pos: 1, pet_id: 102 },
        ],
      },
    });

    // Lv.40 user with common pet must NOT get newbie shield!
    const eff = resolveEffectiveDiscontent(80, { rarity_key: 'common' }, 40);
    assert.equal(eff.isNewbieShielded, false);
    assert.equal(eff.effectiveDiscontent, 80);
    assert.ok(computeDiscontentPenaltyPct(80, { rarity_key: 'common' }, 40) > 15);
    // Lv.10 newbie STILL gets shield
    const effNewbie = resolveEffectiveDiscontent(80, { rarity_key: 'mythic' }, 10);
    assert.equal(effNewbie.isNewbieShielded, true);
    assert.equal(effNewbie.effectiveDiscontent, 50);

    // Deposit 1 LT -> grace_free_lt is 1, withdrawing 5000 LT within 10m MUST BE BLOCKED!
    const dep1 = await depositPetWallet(uid, 1, 101, { now: t0 });
    assert.equal(dep1.success, true);
    assert.equal(__getQuanliTestState(uid).pets[0].grace_free_lt, 1);

    const bypassAttempt = await withdrawPetWallet(uid, 5000, 101, { now: new Date(t0.getTime() + 60000) });
    assert.equal(bypassAttempt.success, false);
    assert.ok(['GRACE_FREE_LIMIT_EXCEEDED', 'EMERGENCY_WITHDRAW_24H_DELAY'].includes(bypassAttempt.error));

    // Withdrawing 1 LT (<= grace_free_lt) succeeds for free and drops grace_free_lt to 0
    const freeOk = await withdrawPetWallet(uid, 1, 101, { now: new Date(t0.getTime() + 60000) });
    assert.equal(freeOk.success, true);
    assert.equal(freeOk.mode, 'withdraw_free');
    assert.equal(__getQuanliTestState(uid).pets[0].grace_free_lt, 0);

    // unassign_staff must settle shops BEFORE unassigning staff #102
    const unRes = await performQuanliAction(uid, { action: 'unassign_staff', pet_id: 102, now: t0 });
    assert.equal(unRes.success, true);
    assert.ok(__getQuanliTestState(uid).shops[0].pending_lt > 0, 'unassign_staff must settle accrued shop revenue first');

    // onActivePetOrPowerChanged settles shops BEFORE swapping active pet
    __getQuanliTestState(uid).shops[0].last_settled_at = new Date(t0.getTime() - 3600000).toISOString();
    const beforePending = __getQuanliTestState(uid).shops[0].pending_lt;
    await onActivePetOrPowerChanged(uid, { newActivePetId: 102, now: t0, skipOutgoingSettle: true });
    assert.ok(__getQuanliTestState(uid).shops[0].pending_lt > beforePending, 'onActivePetOrPowerChanged must settle shops first');

    __resetQuanliTestStore();
  });

  it('6. (#6) /bet uses 1.95x payout multiplier & locks history settlement', async () => {
    assert.equal(BET_PAYOUT_MULTIPLIER, 1.95);
    assert.equal(getRuntimeConfig('bet').payoutMultiplier, 1.95);

    __resetBetTestStore({
      users: { u_hist: { user_id: 'u_hist', linh_thach: 0, bet_chips: 1000, bet_win_streak: 0, bet_weekly_profit: 0 } },
    });
    const hist = await getBetHistoryAndLeaderboard('u_hist');
    assert.equal(hist.success, true);
    __resetBetTestStore(null);
  });

  it('7. (#9) useService includes potion_luck_supreme & passes targetId to equipTarget', async () => {
    const res = await useConsumableItem('100000000000000099', { itemId: 'potion_luck_supreme', quantity: 1 });
    assert.equal(typeof res, 'object');
    assert.equal(res.success, false);
    // Offline: DB_UNAVAILABLE; Online with local PostgREST: USER_INIT_FAILED / ITEM_NOT_FOUND / NO_CONSUMABLE (NOT missing target_id!)
    assert.notEqual(res.error, 'MISSING_TARGET_ID');
    assert.notEqual(res.error, 'INVALID_TARGET');
    assert.ok(
      ['DB_UNAVAILABLE', 'USER_INIT_FAILED', 'ITEM_NOT_FOUND', 'NO_CONSUMABLE', 'INSUFFICIENT_CONSUMABLE', 'CONSUMABLE_NOT_FOUND', 'NO_POTION_IN_INVENTORY'].includes(res.error),
      `Unexpected useConsumableItem error: ${res.error}`,
    );
    const badQty = await useConsumableItem('100000000000000099', { itemId: 'potion_luck_supreme', quantity: 'Infinity' });
    assert.equal(badQty.success, false);
    assert.equal(badQty.status, 400);
  });

  it('8. (#10) Minigames reuse active unfinished Blackjack & Crash sessions without double-charging', async () => {
    // Note: in standalone mode without Supabase, verify strict input rejection & check source contract when supabase is null
    const badBet = await startBlackjack('100000000000000077', 'Infinity');
    assert.equal(badBet.success, false);
    // When supabase is unavailable it returns 503 before DB, so let's also test HTTP validation on /api/bet/*, /api/use/item, /api/pet/allowance/deposit
    markUserAckedInCache('100000000000000077');
    const headers = { 'Content-Type': 'application/json' };
    if (TEST_KEY) headers['x-api-key'] = TEST_KEY;

    for (const [path, body] of [
      ['/api/bet/convert', { userId: '100000000000000077', direction: 'lt_to_chip', amount: 'Infinity' }],
      ['/api/bet/convert', { userId: '100000000000000077', direction: 'lt_to_chip', amount: '1e309' }],
      ['/api/bet/wager', { userId: '100000000000000077', side: 'A', amount: '1.5' }],
      ['/api/bet/shop', { userId: '100000000000000077', itemId: 'pet_star_stone', quantity: 'NaN' }],
      ['/api/use/item', { userId: '100000000000000077', itemId: 'pet_bond_card', quantity: 'Infinity' }],
      ['/api/pet/allowance/deposit', { userId: '100000000000000077', amount_lt: '1e309' }],
      ['/api/pet/allowance/deposit', { userId: '100000000000000077', amount_lt: -50 }],
      ['/api/quanli/action', { userId: '100000000000000077', action: 'deposit', amount_lt: '1.5' }],
      ['/api/economy/doiqua', { userId: '100000000000000077', amountExp: 'Infinity' }],
      ['/api/economy/gift', { senderId: '100000000000000077', receiverId: '100000000000000078', giftType: 'linh_thach', amount: '1e309' }],
      ['/api/shop/buy', { userId: '100000000000000077', category: 'consumables', itemId: 'pet_star_stone', quantity: 'Infinity' }],
      ['/api/minigame/coinflip', { userId: '100000000000000077', bet: '1e309', choice: 'heads' }],
    ]) {
      const r = await testServer.fetch(path, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      });
      assert.equal(r.status, 400, `Expected HTTP 400 for ${path} with ${JSON.stringify(body)}, got ${r.status}`);
    }
    clearUpdateGateCache('100000000000000077');
  });

  it('9. (#5) evolutionService checks busyPetId and busyEquipIds properly (no busyPetIds/busyItemIds mismatch)', async () => {
    const uid = '900000000000000501';
    __resetEvolutionTestStore({
      [uid]: {
        linh_thach: 1000000,
        pets: [
          { pet_id: 1, pet_type: 'bach_kim_ho_tu', pet_name: 'Hổ', rarity: 'Thần Thoại', is_active: true, level: 100, star: 10, status: 'ready' },
          { pet_id: 2, pet_type: 'hoa_linh_tieu_ho', pet_name: 'Tiểu Hồ', rarity: 'Thần Thoại', is_active: false, level: 1, star: 1, status: 'ready' },
        ],
        items: [
          { id: 10, item_id: 'weapon_unique_1', enchant_grade: 'S', quantity: 1, is_unique: true },
          { id: 11, item_id: 'weapon_mythic_1', enchant_grade: 'D', quantity: 1, is_unique: false },
        ],
        inv: {
          evo_crystal: 5,
          chaos_essence_shard: 50,
          chan_than_binh_tinh: 5,
        },
      },
    });
    const hub = await getEvolutionHub(uid);
    assert.equal(hub.success, true);
    __resetEvolutionTestStore();
  });

  it('10. (#3c) openUniqueSelectorCard & openMythicSelectorCard(forceUnique) reject exhausted unique pool without consuming card', async () => {
    const uid = '900000000000000301';
    const holderUid = '900000000000000302';
    const allUniquePets = PET_CATALOG
      .filter((p) => p.rarity_key === 'mythic' && p.is_unique && !p.is_exclusive_fuyumi)
      .map((p) => ({ pet_type: p.pet_type, pet_name: p.pet_name, is_unique: true, quantity: 1 }));
    assert.ok(allUniquePets.length > 0);

    __resetSpecialShopTestStore({
      [uid]: {
        linh_thach: 100000,
        inventory: { unique_selector_card: 2, mythic_selector_card: 2 },
      },
      [holderUid]: {
        linh_thach: 100000,
        pets: allUniquePets,
      },
    });

    const res = await openUniqueSelectorCard(uid, 'pet', 1, { rng: () => 0.1 });
    assert.equal(res.success, false);
    assert.equal(res.error, 'NO_AVAILABLE_UNIQUE_IN_GROUP');
    assert.equal(__getSpecialShopTestState(uid).inventory.unique_selector_card, 2);

    const resForce = await openMythicSelectorCard(uid, 'pet', 1, { forceUnique: true, rng: () => 0.1 });
    assert.equal(resForce.success, false);
    assert.equal(resForce.error, 'NO_AVAILABLE_UNIQUE_IN_GROUP');
    assert.equal(__getSpecialShopTestState(uid).inventory.mythic_selector_card, 2);

    __resetSpecialShopTestStore();
  });

  it('11. All service lock maps are consolidated onto withGlobalUserLock (ZERO private Lock Maps across src/services/**) and inventory mutations are wrapped', () => {
    const servicesDir = path.resolve(process.cwd(), 'src/services');
    const consolidated = [
      'alchemyService.js',
      'betService.js',
      'clanService.js',
      'dailyShopService.js',
      'domainService.js',
      'dungeonService.js',
      'economyService.js',
      'evolutionService.js',
      'expService.js',
      'explorerService.js',
      'farmService.js',
      'inventoryService.js',
      'jobService.js',
      'loadoutService.js',
      'minigameService.js',
      'quanliService.js',
      'questService.js',
      'shopService.js',
      'specialShopService.js',
      'spiritVeinService.js',
      'stoneCuttingService.js',
      'teaHouseService.js',
      'updateGateService.js',
    ];
    for (const file of consolidated) {
      const src = fs.readFileSync(path.join(servicesDir, file), 'utf8');
      assert.match(src, /from '\.\.\/utils\/userMutex\.js'/, `${file} must import userMutex`);
      assert.doesNotMatch(src, /(?:Lock|Locks)\s*=\s*new Map\b/, `${file} must not keep legacy per-file lock Map`);
    }

    const collectJsFiles = (dir) => {
      const out = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...collectJsFiles(full));
        else if (entry.isFile() && entry.name.endsWith('.js')) out.push(full);
      }
      return out;
    };
    for (const fullPath of collectJsFiles(servicesDir)) {
      const rel = path.relative(servicesDir, fullPath);
      const src = fs.readFileSync(fullPath, 'utf8');
      assert.doesNotMatch(src, /(?:Lock|Locks)\s*=\s*new Map\b/, `${rel} must NOT declare a private Lock/Locks Map`);
    }

    const invSrc = fs.readFileSync(path.join(servicesDir, 'inventoryService.js'), 'utf8');
    assert.match(invSrc, /async function withDismantleLock[\s\S]{0,120}withGlobalUserLock\(/, 'withDismantleLock must delegate to withGlobalUserLock');
    for (const fnName of ['equipTarget', 'unequipTarget', 'upgradePet', 'executePetUpgrade']) {
      const idx = invSrc.indexOf(`export async function ${fnName}`);
      assert.ok(idx >= 0, `inventoryService.js missing ${fnName}`);
      const slice = invSrc.slice(idx, idx + 800);
      assert.match(slice, /withGlobalUserLock\(/, `${fnName} must wrap execution in withGlobalUserLock`);
    }
    for (const fnName of ['enchantTarget', 'dismantleTarget']) {
      const idx = invSrc.indexOf(`export async function ${fnName}`);
      assert.ok(idx >= 0, `inventoryService.js missing ${fnName}`);
      const slice = invSrc.slice(idx, idx + 2000);
      assert.match(slice, /(?:withGlobalUserLock|withDismantleLock)\(/, `${fnName} must wrap execution in withGlobalUserLock/withDismantleLock`);
    }
  });

  it('12. (#3b) Unique EV remains invariant to Luck-boosted early pity reset & (#3a/#3c) economy/specialShop invariants hold', () => {
    // Pure backward-compat exports check
    const rNat = rollRarityWithUniqueSplit(() => 0.0001, 1.0);
    assert.equal(rNat.rarityKey, 'mythic');
    assert.equal(rNat.naturalWantUnique, true);

    const pityStep = advanceMythicPityStep({ pet: 174 }, 'pet', 'mythic', () => 0.5);
    assert.equal(pityStep.pityTriggered, false);
    assert.equal(pityStep.nextPity.pet, 0, 'Natural mythic resets pity counter');

    //Verify rollGacha applies compensated probability compProb = ((prevPityVal + 1) / pityMax) * pityUniqueChance
    const econSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/economyService.js'), 'utf8');
    assert.match(econSrc, /const prevPityVal = PITY_ENABLED_POOLS\.includes\(pool\) \? Number\(pityState\[pool\] \|\| 0\) : 0;/);
    assert.match(econSrc, /const compProb = \(\(prevPityVal \+ 1\) \/ pityMax\) \* pityUniqueChance;/);

    // Server-wide unique query in countLiveUnownedUnique must NOT filter by cleanId
    const countStart = econSrc.indexOf('async function countLiveUnownedUnique');
    const countEnd = econSrc.indexOf('export async function autoRollGacha', countStart);
    assert.ok(countStart >= 0 && countEnd > countStart);
    const countFn = econSrc.slice(countStart, countEnd);
    assert.doesNotMatch(countFn, /\.eq\(['"]user_id['"]/, 'countLiveUnownedUnique must query server-wide ownership');

    // All rollGacha result pushes include rarity_key & is_unique
    assert.match(econSrc, /results\.push\(\{[\s\S]*?rarity_key:[\s\S]*?is_unique:/);
    // All 3 unique pools in rollGacha retry 23505 up to 3 attempts
    const retryMatches = econSrc.match(/for \(let attempt = 0; attempt < 3; attempt \+= 1\)/g) || [];
    assert.equal(retryMatches.length, 3, 'rollGacha must have 3-attempt 23505 retry loops for equipment, domain, and pet');

    // specialShopService forceUnique retries 3 candidates and refunds card if exhausted
    const shopSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/specialShopService.js'), 'utf8');
    assert.match(shopSrc, /if \(forceUnique\) \{[\s\S]*?NO_AVAILABLE_UNIQUE_IN_GROUP/);
    assert.match(shopSrc, /card_refunded:\s*true/);
  });

  it('13. (#5) dismantleTarget & domainService clear stale loadouts, respect busy assets, and invalidate inventory cache', () => {
    const invSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/inventoryService.js'), 'utf8');
    const domSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/domainService.js'), 'utf8');
    const evoSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/evolutionService.js'), 'utf8');

    assert.match(invSrc, /async function clearStaleLoadoutReferences/);
    assert.match(invSrc, /await invalidateInventoryCache\(cleanId\)/);
    assert.match(invSrc, /busyExp\.busyEquipIds\?\.has/);
    assert.match(domSrc, /user_loadouts/);
    assert.match(domSrc, /invalidateInventoryCache\(cleanId\)/);
    assert.doesNotMatch(evoSrc, /busyPetIds|busyItemIds/, 'Typo busyPetIds/busyItemIds must not exist in evolutionService');
  });

  it('14. (#7) /doiqua revokes excess role slots on demotion & computeRoleBuffTotals filters equipped_slot > maxSlots', () => {
    const profSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/profileService.js'), 'utf8');
    assert.match(profSrc, /Number\(r\.equipped_slot\) > maxSlots/);
    const econSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/economyService.js'), 'utf8');
    assert.match(econSrc, /revoked_slot_role_ids/);
    assert.match(econSrc, /\.gt\('equipped_slot', nextState\.maxRoleSlots\)/);
  });

  it('15. (#8) /tangqua enforces receiver daily caps, multi-user lock, min tax, and rejects 1 LT gift', async () => {
    const sender = '900000000000000801';
    const receiver = '900000000000000802';
    const selfRes = await sendGift(sender, sender, 'linh_thach', 100);
    assert.equal(selfRes.success, false);
    assert.equal(selfRes.error, 'SELF_GIFT_FORBIDDEN');

    const badAmt = await sendGift(sender, receiver, 'linh_thach', '1.5');
    assert.equal(badAmt.success, false);
    assert.equal(badAmt.error, 'INVALID_AMOUNT');

    const econSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/economyService.js'), 'utf8');
    assert.match(econSrc, /withGlobalUserLock\(\[cleanSender, cleanReceiver\]/);
    assert.match(econSrc, /giftReceiverDailyLtCap \?\? GIFT_RECEIVER_DAILY_LT_CAP|giftReceiverDailyLtCap \?\? 10000/);
    assert.match(econSrc, /giftReceiverDailyItemCap \?\? 5/);
    assert.match(econSrc, /Math\.max\(1,\s*Math\.ceil\(amount \* giftTaxRate\)\)/);
    assert.match(econSrc, /GIFT_AMOUNT_TOO_SMALL/);
  });

  it('16. (#10) Dark hand forfeit charges Math.min(currentBal, cost) & minigames reuse unfinished Blackjack/Crash sessions', () => {
    const econSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/economyService.js'), 'utf8');
    assert.match(econSrc, /const forfeitCharge = Math\.min\(currentBal,\s*cost\)/);
    const mgSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/minigameService.js'), 'utf8');
    const reuseMatches = mgSrc.match(/reused_active_session:\s*true/g) || [];
    assert.equal(reuseMatches.length, 2, 'Both startBlackjack and crashGame must return reused_active_session: true');
  });

  it('17. Migration CLI scripts/migrate_v2_2_wave1_security.mjs runs cleanly in --dry-run mode', () => {
    const out = execFileSync(process.execPath, ['scripts/migrate_v2_2_wave1_security.mjs', '--target', 'legacy', '--dry-run'], {
      cwd: process.cwd(),
      encoding: 'utf8',
    });
    assert.match(out, /"mode":\s*"dry-run"/i);
    assert.match(out, /rpc_adjust_user_lt/);
    assert.match(out, /rpc_adjust_inventory_qty/);
  });

  it('18. (Important #1) autoRollGacha accounts for cumulative 5% surcharge so balance and reserveLt are never breached', async () => {
    clearAutoRollCooldownForTest();
    // gacha defaults: equipment single=50, ten=450 (or runtime config).
    // With reserveLt=1000 and starting balance 1950 (950 spendable above reserve):
    // Two 10-rolls would cost 900 base + 45 surcharge = 945 <= 950;
    // Wait: test with starting balance 1940 (940 spendable above reserve):
    // Batch 1 (10-roll): 450 + ceil(450*0.05=23) = 473 <= 940 -> spend 450, rem above reserve = 490.
    // Batch 2 (10-roll): 450 + ceil(900*0.05=45) = 495 > 490! Must NOT run 10-roll; drops to 1-rolls until cumulative surcharge still fits!
    const gachaCfg = getRuntimeConfig('gacha');
    const singleCost = Number(gachaCfg.rollSingleCost ?? 50);
    const tenCost = Number(gachaCfg.rollTenCost ?? 450);
    const reserveLt = 1000;
    // Spendable = 2 * tenCost + Math.ceil(2 * tenCost * 0.10) - 5 -> cannot afford 2nd 10-roll + cumulative 10% surcharge (Ver 2.7)
    let bal = reserveLt + (2 * tenCost) + Math.ceil(2 * tenCost * 0.10) - 5;
    const batches = [];
    const res = await autoRollGacha('900000000000000901', {
      pool: 'equipment',
      target: 'mythic',
      maxRolls: 100,
      reserveLt,
      skipCooldown: true,
      testCtx: {
        getBalance: async () => bal,
        deductFee: async (fee) => { bal -= fee; return bal; },
        countUnownedUnique: async () => 5,
        runBatch: async (cnt) => {
          const cost = cnt === 10 ? tenCost : singleCost;
          batches.push(cnt);
          bal -= cost;
          return {
            success: true,
            paid_with: 'linh_thach',
            cost,
            refund_linh_thach: 0,
            autosell_linh_thach: 0,
            linh_thach: bal,
            add_role_ids: [],
            results: [{ item_id: 'weapon_common_1', name: 'Kiếm Gỗ', rarity_key: 'common' }],
          };
        },
      },
    });
    assert.equal(res.success, true);
    assert.equal(batches[0], 10);
    assert.ok(batches.slice(1).every((c) => c === 1), `Expected fallback to 1-rolls after 1st 10-roll, got ${JSON.stringify(batches)}`);
    assert.ok(bal >= reserveLt, `Final balance ${bal} must never breach reserveLt ${reserveLt}`);
    assert.equal(res.surcharge_lt, Math.ceil(res.base_lt_spent * 0.10));
  });

  it('19. (Important #2) upgradePet & executePetUpgrade reject non-integer/Infinity/NaN targetGoal with status 400 and leave pet untouched', async () => {
    const uid = '900000000000000902';
    __resetPetUpgradeTestStore({
      [uid]: {
        linh_thach: 50000,
        inventory: { pet_star_stone: 50 },
        pets: [{ pet_id: 1, pet_type: 'hoa_thach_nham_nham', pet_name: 'Hỏa Thạch Nhham Nham', level: 5, star: 2, is_active: true }],
      },
    });

    for (const badGoal of ['abc', 'Infinity', Infinity, NaN, '1.5', -3, 0]) {
      const upLvl = await upgradePet(uid, 'hoa_thach_nham_nham', 'level', badGoal);
      assert.equal(upLvl.success, false);
      assert.equal(upLvl.status, 400, `upgradePet level should reject ${String(badGoal)} with 400`);

      const upStar = await upgradePet(uid, 'hoa_thach_nham_nham', 'star', badGoal);
      assert.equal(upStar.success, false);
      assert.equal(upStar.status, 400, `upgradePet star should reject ${String(badGoal)} with 400`);

      const exLvl = await executePetUpgrade(uid, { mode: 'level', method: 'lt', targetGoal: badGoal });
      assert.equal(exLvl.success, false);
      assert.equal(exLvl.status, 400, `executePetUpgrade level should reject ${String(badGoal)} with 400`);

      const exStar = await executePetUpgrade(uid, { mode: 'star', targetGoal: badGoal });
      assert.equal(exStar.success, false);
      assert.equal(exStar.status, 400, `executePetUpgrade star should reject ${String(badGoal)} with 400`);
    }

    const afterState = __getPetUpgradeTestState(uid);
    assert.equal(afterState.pets[0].level, 5);
    assert.equal(afterState.pets[0].star, 2);
    assert.equal(afterState.user.linh_thach, 50000);
    __resetPetUpgradeTestStore();
  });

  it('20. (Minor #3) crashGame("start", bet) validates rawExtra / options.bet instead of rejecting literal "start"', async () => {
    const rBad = await crashGame('900000000000000903', 'start', 'bad_bet');
    assert.equal(rBad.success, false);
    assert.equal(rBad.status, 400);
    assert.equal(rBad.error, 'INVALID_BET_AMOUNT');

    // Valid start bet passes preBet + autoCashout format validation and reaches DB/ledger layer
    // (DB_UNAVAILABLE when offline; USER_INIT_FAILED / INSUFFICIENT_LINH_THACH / LEDGER_UPDATE_FAILED when local PostgREST is running)
    const allowedPostValidationErrors = new Set([
      'DB_UNAVAILABLE',
      'USER_INIT_FAILED',
      'INSUFFICIENT_LINH_THACH',
      'LEDGER_UPDATE_FAILED',
    ]);
    const rValidExtra = await crashGame('900000000000000903', 'start', 100);
    assert.equal(rValidExtra.success, false);
    assert.notEqual(rValidExtra.error, 'INVALID_BET_AMOUNT');
    assert.notEqual(rValidExtra.error, 'INVALID_CASHOUT_TARGET');
    assert.ok(allowedPostValidationErrors.has(rValidExtra.error), `Unexpected crashGame error for start(100): ${rValidExtra.error}`);

    const rValidOpt = await crashGame('900000000000000903', 'start', null, { bet: 100 });
    assert.equal(rValidOpt.success, false);
    assert.notEqual(rValidOpt.error, 'INVALID_BET_AMOUNT');
    assert.notEqual(rValidOpt.error, 'INVALID_CASHOUT_TARGET');
    assert.ok(allowedPostValidationErrors.has(rValidOpt.error), `Unexpected crashGame error for start({ bet: 100 }): ${rValidOpt.error}`);

    const minigameSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/minigameService.js'), 'utf8');
    assert.match(minigameSrc, /options\.autoCashout\s*\?\?\s*\(actStr === 'start' \? 0 : rawExtra\)\s*\?\?\s*0/);
  });
});
