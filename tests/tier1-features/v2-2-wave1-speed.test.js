import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  getBalancedBetMatchup,
  resolveBetBattle,
  getBetHub,
  getBetEpochInfo,
  getBetCardBuffer,
  clearBetCardCache,
  startBetEpochPrewarmer,
  stopBetEpochPrewarmer,
  __resetBetTestStore,
} from '../../src/services/betService.js';
import {
  simulateBattle,
  simulateBattleFast,
  createRng,
  getCachedBattleFrame,
  clearBattleReportCache,
} from '../../src/services/battleEngine/battleService.js';
import { compileCombatant } from '../../src/services/battleEngine/statsCompiler.js';
import {
  settleUserShopsLazy,
  __resetQuanliTestStore,
  __setSupabaseMockForQuanli,
} from '../../src/services/quanliService.js';
import {
  CANVAS_RENDER_DEFAULTS,
  getRuntimeConfig,
  __setRuntimeConfigForTest,
} from '../../src/services/runtimeConfigService.js';
import { MOCK_ITEMS } from '../helpers/fixtures.js';

function makeMockQuanliSupabase({ userRow, profile, pets, shops, delayMs = 0 }) {
  const calls = {
    rpc: [],
    userSelects: 0,
    userUpdates: [],
    shopUpdates: [],
    profileUpdates: [],
    activeShopUpdates: 0,
    maxConcurrentShopUpdates: 0,
  };

  function makeBuilder(table) {
    let op = 'select';
    let payload = null;
    const filters = {};
    const builder = {
      select() {
        if (op === 'select' && table === 'users') calls.userSelects += 1;
        return builder;
      },
      update(patch) {
        op = 'update';
        payload = patch;
        return builder;
      },
      upsert(row) {
        op = 'upsert';
        payload = row;
        return builder;
      },
      eq(col, val) {
        filters[col] = val;
        return builder;
      },
      in(col, vals) {
        filters[col] = vals;
        return builder;
      },
      gte(col, val) {
        filters[`gte:${col}`] = val;
        return builder;
      },
      lte(col, val) {
        filters[`lte:${col}`] = val;
        return builder;
      },
      order() {
        return builder;
      },
      limit() {
        return builder;
      },
      async maybeSingle() {
        return exec();
      },
      async single() {
        return exec();
      },
      then(resolve, reject) {
        return exec().then(resolve, reject);
      },
    };

    async function exec() {
      if (delayMs > 0 && op === 'update' && table === 'user_shops') {
        calls.activeShopUpdates += 1;
        calls.maxConcurrentShopUpdates = Math.max(calls.maxConcurrentShopUpdates, calls.activeShopUpdates);
        await new Promise((r) => setTimeout(r, delayMs));
        calls.activeShopUpdates -= 1;
      }

      if (table === 'users') {
        if (op === 'update') {
          calls.userUpdates.push({ filters: { ...filters }, payload });
          if (payload.linh_thach !== undefined) userRow.linh_thach = payload.linh_thach;
          return { data: userRow, error: null };
        }
        return { data: { ...userRow }, error: null };
      }

      if (table === 'user_quanli_profiles') {
        if (op === 'update') {
          calls.profileUpdates.push({ filters: { ...filters }, payload });
          Object.assign(profile, payload);
          return { data: profile, error: null };
        }
        return { data: { ...profile }, error: null };
      }

      if (table === 'user_pets') {
        return { data: pets.map((p) => ({ ...p })), error: null };
      }

      if (table === 'user_shops') {
        if (op === 'update') {
          calls.shopUpdates.push({ shop_id: filters.shop_id, payload });
          const target = shops.find((s) => Number(s.shop_id) === Number(filters.shop_id));
          if (target) Object.assign(target, payload);
          return { data: target ? [target] : [], error: null };
        }
        return { data: shops.map((s) => ({ ...s })), error: null };
      }

      if (table === 'user_shop_staff' || table === 'shop_market_hourly_pool') {
        return { data: [], error: null };
      }

      return { data: [], error: null };
    }

    return builder;
  }

  const client = {
    calls,
    from(table) {
      return makeBuilder(table);
    },
    async rpc(fnName, args) {
      calls.rpc.push({ fnName, args });
      if (fnName === 'rpc_adjust_user_lt') {
        const nextBal = Number(userRow.linh_thach || 0) + Number(args.p_delta || 0);
        if (nextBal < 0) {
          return { data: [{ ok: false, new_balance: userRow.linh_thach, error: 'INSUFFICIENT_LT' }], error: null };
        }
        userRow.linh_thach = nextBal;
        return { data: [{ ok: true, new_balance: nextBal, error: null }], error: null };
      }
      return { data: null, error: { message: 'unknown rpc' } };
    },
  };

  return client;
}

describe('Ver 2.2 Wave 1 — Task 4 Backend Speed Optimizations', () => {
  beforeEach(() => {
    __setRuntimeConfigForTest(null);
    __resetBetTestStore(null);
    __resetQuanliTestStore();
    clearBetCardCache();
    clearBattleReportCache();
    stopBetEpochPrewarmer();
  });

  afterEach(() => {
    stopBetEpochPrewarmer();
    __setRuntimeConfigForTest(null);
    __resetBetTestStore(null);
    __resetQuanliTestStore();
    clearBetCardCache();
    clearBattleReportCache();
  });

  it('1. Fast /bet Monte Carlo uses compileCombatant + simulateBattleFast + createRng with full parity & fast timing', async () => {
    __resetBetTestStore({ users: {} });
    assert.equal(typeof createRng, 'function', 'createRng must be exported from battleService.js');

    const ep = 991234;
    const t0 = performance.now();
    const match = await getBalancedBetMatchup(ep);
    const elapsedMs = performance.now() - t0;

    assert.equal(match.epoch, ep);
    assert.equal(match.isMismatch, false);
    assert.equal(match.modeLabel, '100% Cân Sức');
    assert.ok(match.botA?.profile?.pet, 'botA profile must exist');
    assert.ok(match.botB?.profile?.pet, 'botB profile must exist');
    assert.notEqual(match.botA.profile.user_id, match.botB.profile.user_id);
    assert.ok(elapsedMs < 1500, `Expected fast Monte Carlo < 1500ms, got ${elapsedMs.toFixed(1)}ms`);

    // Verify simulateBattleFast + createRng(seed, true) parity with simulateBattle
    const seed = 123456789;
    const [cA, cB] = await Promise.all([
      compileCombatant(match.botA.profile, 'attacker', { ignoreDiscontent: true, skipExplorerCheck: true }),
      compileCombatant(match.botB.profile, 'defender', { ignoreDiscontent: true, skipExplorerCheck: true }),
    ]);
    const fastSim = simulateBattleFast(structuredClone(cA), structuredClone(cB), {
      maxTurns: 30,
      mode: 'bet_arena',
      rng: createRng(seed, true),
    });
    const fullSim = await simulateBattle(match.botA.profile, match.botB.profile, {
      seed,
      useStrongRng: true,
      mode: 'bet_arena',
      applyRewards: false,
      enforceCooldown: false,
      skipExplorerPetCheck: true,
      preRender: false,
      saveBattleLog: false,
    });
    const fullAttackerWon = fullSim.winner?.id === match.botA.profile.user_id;
    assert.equal(fastSim.attackerWon, fullAttackerWon, 'simulateBattleFast winner must match simulateBattle');
    assert.equal(fastSim.turnCount, fullSim.turnCount, 'simulateBattleFast turnCount must match simulateBattle');

    // Full resolveBetBattle continues to produce full logs/result
    const resolved = await resolveBetBattle(ep);
    assert.ok(['A', 'B'].includes(resolved.winnerSide));
    assert.ok(Array.isArray(resolved.battleResult?.turns) && resolved.battleResult.turns.length > 0);
  });

  it('2. getBetHub returns stable ?p= image_url without &t= cache-buster across calls', async () => {
    const uid = '888000000000000001';
    const { startMs, endMs } = getBetEpochInfo(1_800_000_000_000);
    // Test betting phase (50s into epoch)
    __resetBetTestStore({
      users: { [uid]: { user_id: uid, linh_thach: 5000, bet_chips: 1000 } },
      nowMs: startMs + 50_000,
    });
    const hubBetting1 = await getBetHub(uid);
    __resetBetTestStore({
      users: { [uid]: { user_id: uid, linh_thach: 5000, bet_chips: 1000 } },
      nowMs: startMs + 65_000,
    });
    const hubBetting2 = await getBetHub(uid);

    assert.equal(hubBetting1.phase, 'betting');
    assert.ok(!hubBetting1.image_url.includes('&t='), `image_url must not contain &t=: ${hubBetting1.image_url}`);
    assert.ok(!hubBetting1.image_url.includes('?t='), `image_url must not contain ?t=: ${hubBetting1.image_url}`);
    assert.match(hubBetting1.image_url, /\/api\/bet\/card\/\d+\.webp\?p=betting$/);
    assert.equal(hubBetting1.image_url, hubBetting2.image_url);

    // Test fighting phase (5s before epoch ends)
    __resetBetTestStore({
      users: { [uid]: { user_id: uid, linh_thach: 5000, bet_chips: 1000 } },
      nowMs: endMs - 5_000,
    });
    const hubFighting = await getBetHub(uid);
    assert.equal(hubFighting.phase, 'fighting');
    assert.match(hubFighting.image_url, /\/api\/bet\/card\/\d+\.webp\?p=fighting$/);
    assert.ok(!hubFighting.image_url.includes('&t='));
  });

  it('3. startBetEpochPrewarmer and stopBetEpochPrewarmer are exported, idempotent, and warm cleanly without leaked timers', async () => {
    assert.equal(typeof startBetEpochPrewarmer, 'function');
    assert.equal(typeof stopBetEpochPrewarmer, 'function');

    __resetBetTestStore({ users: {} });
    // Configure short epoch so prewarmer wakes quickly during test
    __setRuntimeConfigForTest('bet', { bettingSeconds: 1, cooldownSeconds: 1 });
    const { epoch } = getBetEpochInfo();
    const nextEpoch = epoch + 1;

    startBetEpochPrewarmer();
    // Idempotent second call must not throw or duplicate timers
    startBetEpochPrewarmer();

    // Wait briefly for prewarmer to warm nextEpoch (or warm up to 2.5s)
    const deadline = Date.now() + 2600;
    let warmed = false;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 120));
      // Check if preview card is cached by verifying getBetCardBuffer returns fast (<20ms) once warmed
      const t0 = performance.now();
      const buf = await getBetCardBuffer(nextEpoch, true, 'webp');
      const dt = performance.now() - t0;
      if (buf && buf.length > 16 && dt < 50) {
        warmed = true;
        break;
      }
    }
    assert.ok(warmed, 'Prewarmer should warm nextEpoch matchup & card');

    stopBetEpochPrewarmer();
    stopBetEpochPrewarmer(); // idempotent stop
  });

  it('4. compileCombatant supports skipExplorerCheck / preloadedBusyExp / preloadedDiscontentState, and simulateBattle pre-renders Final WebP into RAM cache', async () => {
    const profileWithWeapon = {
      user_id: '757091869183311872',
      username: 'TestUser',
      level: 80,
      pet: {
        name: 'Thanh Trúc Tiên Lộc',
        type: 'thanh_truc_tien_loc',
        rarity: 'Tiên Phẩm',
        element: 'Mộc',
        level: 60,
        star: 6,
        atk: 450,
        def: 500,
        spd: 320,
        equipment: {
          weapon: { ...MOCK_ITEMS.weaponMythic, quantity: 1 },
        },
      },
    };

    const stripped = await compileCombatant(profileWithWeapon, 'attacker', {
      ignoreDiscontent: true,
      preloadedBusyExp: {
        isExploring: true,
        busyEquipIds: new Set([MOCK_ITEMS.weaponMythic.item_id]),
        busyDomainIds: new Set(),
      },
    });
    assert.equal(stripped.equipment.weapon, null, 'preloadedBusyExp must strip locked weapon');

    const skipped = await compileCombatant(profileWithWeapon, 'attacker', {
      ignoreDiscontent: true,
      skipExplorerCheck: true,
      preloadedBusyExp: {
        isExploring: true,
        busyEquipIds: new Set([MOCK_ITEMS.weaponMythic.item_id]),
        busyDomainIds: new Set(),
      },
    });
    assert.ok(skipped.equipment.weapon, 'skipExplorerCheck must keep weapon even when preloadedBusyExp is passed');

    const penalized = await compileCombatant(profileWithWeapon, 'attacker', {
      skipExplorerCheck: true,
      preloadedDiscontentState: {
        hasPet: true,
        rawDiscontent: 80,
        discontent: 80,
        isFrozen: false,
        vacationMode: false,
      },
    });
    assert.equal(penalized.discontent, 80);
    assert.ok(penalized.discontent_penalty_pct > 0, 'preloadedDiscontentState must apply discontent penalty');

    // simulateBattle pre-renders Final frame into RAM cache even without awaitBackgroundTasks: true
    const tankA = {
      user_id: '910000000000000001',
      username: 'Đấu Sĩ A',
      level: 65,
      pet: {
        name: 'Thanh Trúc Tiên Lộc',
        type: 'thanh_truc_tien_loc',
        rarity: 'Tiên Phẩm',
        element: 'Mộc',
        level: 60,
        star: 6,
        atk: 450,
        def: 500,
        spd: 320,
      },
    };
    const tankB = {
      user_id: '910000000000000002',
      username: 'Đấu Sĩ B',
      level: 65,
      pet: {
        name: 'Thủy Tinh Huyền Ngao',
        type: 'thuy_tinh_huyen_ngao',
        rarity: 'Tiên Phẩm',
        element: 'Thủy',
        level: 60,
        star: 6,
        atk: 420,
        def: 540,
        spd: 300,
      },
    };

    const res = await simulateBattle(tankA, tankB, {
      maxTurns: 10,
      seed: 7,
      saveBattleLog: true,
    });
    assert.equal(res.success, true);
    const cachedFinal = getCachedBattleFrame(res.battleId, res.frameCount);
    assert.ok(cachedFinal && cachedFinal.length > 16, 'Final frame WebP must already be pre-rendered in RAM cache');
    assert.equal(cachedFinal.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.equal(cachedFinal.subarray(8, 12).toString('ascii'), 'WEBP');

    const tCache = performance.now();
    const fastBuf = getCachedBattleFrame(res.battleId, res.frameCount);
    const cacheMs = performance.now() - tCache;
    assert.ok(fastBuf && fastBuf.length === cachedFinal.length);
    assert.ok(cacheMs < 50, `Expected RAM cache hit < 50ms, got ${cacheMs.toFixed(1)}ms`);
  });

  it('5. settleUserShopsLazy settles 4 shops in parallel (active & vacation) and deducts auto-maintain wallet LT once atomically', async () => {
    const uid = '920000000000000001';
    const now = new Date('2026-12-04T12:00:00.000Z');
    const twoHoursAgo = new Date(now.getTime() - 2 * 3600_000).toISOString();

    const makeShops = (condPct = 40) => [
      { shop_id: 1, user_id: uid, slot_index: 1, shop_type: 'linh_dan', eff_level: 1, rep_level: 1, cap_level: 1, pending_lt: 0, pending_visits_count: 0, recent_visits: [], condition_pct: condPct, last_settled_at: twoHoursAgo, last_maintained_at: twoHoursAgo },
      { shop_id: 2, user_id: uid, slot_index: 2, shop_type: 'linh_khi', eff_level: 1, rep_level: 1, cap_level: 1, pending_lt: 0, pending_visits_count: 0, recent_visits: [], condition_pct: condPct, last_settled_at: twoHoursAgo, last_maintained_at: twoHoursAgo },
      { shop_id: 3, user_id: uid, slot_index: 3, shop_type: 'linh_thao', eff_level: 1, rep_level: 1, cap_level: 1, pending_lt: 0, pending_visits_count: 0, recent_visits: [], condition_pct: condPct, last_settled_at: twoHoursAgo, last_maintained_at: twoHoursAgo },
      { shop_id: 4, user_id: uid, slot_index: 4, shop_type: 'linh_tra', eff_level: 1, rep_level: 1, cap_level: 1, pending_lt: 0, pending_visits_count: 0, recent_visits: [], condition_pct: condPct, last_settled_at: twoHoursAgo, last_maintained_at: twoHoursAgo },
    ];

    // 5A. Active mode: 4 shops with auto_maintain=true and low condition_pct
    const activeUserRow = { user_id: uid, username: 'Merchant', level: 50, linh_thach: 50000 };
    const activeProfile = { user_id: uid, vacation_mode: false, auto_maintain: true, guestbook_json: {}, merchant_score: 0 };
    const activePets = [{ pet_id: 101, user_id: uid, pet_type: 'hoa_linh_tieu_ho', rarity_key: 'common', is_active: true, status: 'ready' }];
    const activeShops = makeShops(40);
    const activeMock = makeMockQuanliSupabase({
      userRow: activeUserRow,
      profile: activeProfile,
      pets: activePets,
      shops: activeShops,
      delayMs: 25,
    });

    __setSupabaseMockForQuanli(activeMock);
    const tActive0 = performance.now();
    const activeRes = await settleUserShopsLazy(uid, now, {
      profile: activeProfile,
      pets: activePets,
      shops: activeShops,
      persist: true,
    });
    const activeMs = performance.now() - tActive0;

    assert.equal(activeRes.frozenByVacation, false);
    assert.equal(activeMock.calls.shopUpdates.length, 4, 'All 4 shops must be updated');
    assert.ok(activeMock.calls.maxConcurrentShopUpdates >= 2, `Shop updates must run in parallel (saw maxConcurrent=${activeMock.calls.maxConcurrentShopUpdates})`);
    assert.ok(activeMs < 95, `Parallel 4x25ms shop updates should complete under 95ms, got ${activeMs.toFixed(1)}ms`);
    assert.equal(activeMock.calls.userSelects, 1, 'userRow must be loaded only ONCE before loop');
    assert.equal(activeMock.calls.rpc.length, 1, 'Wallet deduction must happen ONCE atomically via rpc_adjust_user_lt');
    assert.ok(activeMock.calls.rpc[0].args.p_delta < 0, 'Combined wallet deduction must be negative');
    assert.ok(activeUserRow.linh_thach < 50000, 'User linh_thach must be reduced by combined auto-maintain cost');
    for (const s of activeShops) {
      assert.equal(s.condition_pct, 100, `Shop ${s.shop_id} should be auto-maintained to 100%`);
    }
    assert.ok(activeMock.calls.profileUpdates.length <= 1, 'Profile guestbook/merchant_score update must run at most ONCE');

    // 5B. Vacation mode: 4 shops frozen and last_settled_at updated in parallel
    const vacUserRow = { user_id: uid, username: 'Vacationer', level: 50, linh_thach: 50000 };
    const vacProfile = { user_id: uid, vacation_mode: true, auto_maintain: true, guestbook_json: {}, merchant_score: 0 };
    const vacShops = makeShops(80);
    const vacMock = makeMockQuanliSupabase({
      userRow: vacUserRow,
      profile: vacProfile,
      pets: activePets,
      shops: vacShops,
      delayMs: 25,
    });

    __setSupabaseMockForQuanli(vacMock);
    const tVac0 = performance.now();
    const vacRes = await settleUserShopsLazy(uid, now, {
      profile: vacProfile,
      pets: activePets,
      shops: vacShops,
      persist: true,
    });
    const vacMs = performance.now() - tVac0;

    assert.equal(vacRes.frozenByVacation, true);
    assert.equal(vacMock.calls.shopUpdates.length, 4);
    assert.ok(vacMock.calls.maxConcurrentShopUpdates >= 2, 'Vacation mode shop updates must run in parallel');
    assert.ok(vacMs < 95, `Parallel vacation 4x25ms updates should complete under 95ms, got ${vacMs.toFixed(1)}ms`);
    for (const s of vacShops) {
      assert.equal(s.last_settled_at, now.toISOString());
    }
  });

  it('6. CANVAS_RENDER_DEFAULTS.profile is 1.5x / 1500x750 / webpQuality 82', () => {
    assert.equal(CANVAS_RENDER_DEFAULTS.profile.scale, 1.5);
    assert.equal(CANVAS_RENDER_DEFAULTS.profile.width, 1500);
    assert.equal(CANVAS_RENDER_DEFAULTS.profile.height, 750);
    assert.equal(CANVAS_RENDER_DEFAULTS.profile.webpQuality, 82);

    const cfg = getRuntimeConfig('canvas_render');
    assert.equal(cfg.targets.profile.scale, 1.5);
    assert.equal(cfg.targets.profile.width, 1500);
    assert.equal(cfg.targets.profile.height, 750);
    assert.equal(cfg.targets.profile.webpQuality, 82);
  });
});
