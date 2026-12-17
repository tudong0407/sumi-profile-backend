import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  getBalancedBetMatchup,
  resolveBetBattle,
  getBetHub,
  getBetEpochInfo,
  getBetCardBuffer,
  getBetLockSeconds,
  placeBetWager,
  isBetCardCached,
  clearBetCardCache,
  startBetEpochPrewarmer,
  stopBetEpochPrewarmer,
  __resetBetTestStore,
} from '../../src/services/betService.js';
import {
  BET_PAYOUT_MULTIPLIER,
  BET_STREAK_STEP_PCT,
  BET_STREAK_CAP_PCT,
  BET_SHOP_BY_ID,
} from '../../src/data/v19BetCatalog.js';
import {
  simulateBattle,
  simulateBattleFast,
  createRng,
  getCachedBattleFrame,
  clearBattleReportCache,
  __setSupabaseMockForBattle,
} from '../../src/services/battleEngine/battleService.js';
import { compileCombatant } from '../../src/services/battleEngine/statsCompiler.js';
import { __setSupabaseMockForExplorer } from '../../src/services/explorerService.js';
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
import { createTestServer } from '../helpers/testServer.js';
import {
  handleRouterRequest,
  createInMemoryControlState,
  __resetRoutingModeCacheForTest,
} from '../../cloudflare/sumi-api-router/routerCore.js';
import { MOCK_ITEMS } from '../helpers/fixtures.js';
import { validateGraph } from '../../scripts/ga_builder_lib.mjs';
import {
  rewriteRenderUrlsDeep,
  transformProfileRankCacheUrl,
  optimizeBattleGraphWaitActions,
  ensureDungeonImmediateAck,
  transformCommandTreeForSpeedSweep,
} from '../../scripts/deploy_v2_2_speed_sweep.mjs';

function makeMockQuanliSupabase({ userRow, profile, pets, shops, delayMs = 0, onBeforeWalletRpc = null }) {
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
        if (typeof onBeforeWalletRpc === 'function') onBeforeWalletRpc(args);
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
    __setSupabaseMockForBattle();
    __setSupabaseMockForExplorer();
    clearBetCardCache();
    clearBattleReportCache();
    stopBetEpochPrewarmer();
  });

  afterEach(() => {
    stopBetEpochPrewarmer();
    __setSupabaseMockForBattle();
    __setSupabaseMockForExplorer();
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
    assert.equal(typeof isBetCardCached, 'function');

    // Place nowMs 14s before epoch end (inside the 15s prewarm lead window) so delayMs = 50ms deterministically
    const baseInfo = getBetEpochInfo(1_900_000_000_000);
    __resetBetTestStore({ users: {}, nowMs: baseInfo.endMs - 14_000 });

    const { epoch } = getBetEpochInfo();
    const nextEpoch = epoch + 1;
    assert.equal(isBetCardCached(nextEpoch, true, 'webp'), false);
    assert.equal(isBetCardCached(nextEpoch, false, 'webp'), false);

    startBetEpochPrewarmer();
    // Idempotent second call must not throw or duplicate timers
    startBetEpochPrewarmer();

    // Poll pure RAM cache predicate WITHOUT calling getBetCardBuffer inside loop
    const deadline = Date.now() + 3000;
    let warmed = false;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 60));
      if (isBetCardCached(nextEpoch, true, 'webp') && isBetCardCached(nextEpoch, false, 'webp')) {
        warmed = true;
        break;
      }
    }
    assert.ok(warmed, 'Prewarmer should warm nextEpoch preview & final cards into RAM cache');
    assert.equal(isBetCardCached(nextEpoch, true, 'webp'), true);
    assert.equal(isBetCardCached(nextEpoch, false, 'webp'), true);

    const t0 = performance.now();
    const previewBuf = await getBetCardBuffer(nextEpoch, true, 'webp');
    const finalBuf = await getBetCardBuffer(nextEpoch, false, 'webp');
    const dt = performance.now() - t0;
    assert.ok(previewBuf && previewBuf.length > 16);
    assert.ok(finalBuf && finalBuf.length > 16);
    assert.ok(dt < 50, `Expected warm cache hit < 50ms, got ${dt.toFixed(1)}ms`);

    stopBetEpochPrewarmer();
    stopBetEpochPrewarmer(); // idempotent stop

    // Verify stopBetEpochPrewarmer halts future epochs even when inside the 15s lead window
    clearBetCardCache();
    const nextEpochInfo = getBetEpochInfo(baseInfo.endMs + 1000);
    const futureEpoch = nextEpochInfo.epoch + 1;
    __resetBetTestStore({ users: {}, nowMs: nextEpochInfo.endMs - 14_000 });
    startBetEpochPrewarmer();
    stopBetEpochPrewarmer();
    await new Promise((r) => setTimeout(r, 250));
    assert.equal(isBetCardCached(futureEpoch, true, 'webp'), false, 'stopBetEpochPrewarmer must halt warming future preview epochs');
    assert.equal(isBetCardCached(futureEpoch, false, 'webp'), false, 'stopBetEpochPrewarmer must halt warming future final epochs');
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
    let cachedFinal = getCachedBattleFrame(res.battleId, res.frameCount);
    const pollDeadline = Date.now() + 1500;
    while (!cachedFinal && Date.now() < pollDeadline) {
      await new Promise((r) => setTimeout(r, 20));
      cachedFinal = getCachedBattleFrame(res.battleId, res.frameCount);
    }
    assert.ok(cachedFinal && cachedFinal.length > 16, 'Final frame WebP must be pre-rendered in RAM cache in background');
    assert.equal(cachedFinal.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.equal(cachedFinal.subarray(8, 12).toString('ascii'), 'WEBP');

    const tCache = performance.now();
    const fastBuf = getCachedBattleFrame(res.battleId, res.frameCount);
    const cacheMs = performance.now() - tCache;
    assert.ok(fastBuf && fastBuf.length === cachedFinal.length);
    assert.ok(cacheMs < 50, `Expected RAM cache hit < 50ms, got ${cacheMs.toFixed(1)}ms`);

    // Stage 1 rejection order (exploring -> injured -> isStrike) & zero duplicate DB calls for preloaded explorer state
    const atkSnowflake = '757091869183311872';
    const defSnowflake = '910000000000000002';
    const stage1State = {
      petStatus: 'exploring',
      discontent: 100,
      explorerQueries: [],
      userPetStatusQueries: [],
      expeditionByUser: {
        [atkSnowflake]: {
          user_id: atkSnowflake,
          status: 'active',
          locked_equip_ids: [MOCK_ITEMS.weaponMythic.item_id],
          locked_domain_ids: [],
        },
        [defSnowflake]: null,
      },
    };

    const makeStage1Supabase = () => ({
      from(table) {
        const filters = {};
        const builder = {
          select() { return builder; },
          eq(col, val) { filters[col] = val; return builder; },
          in(col, vals) { filters[col] = vals; return builder; },
          order() { return builder; },
          limit() { return builder; },
          async maybeSingle() { return exec(); },
          async single() { return exec(); },
          then(resolve, reject) { return exec().then(resolve, reject); },
        };
        async function exec() {
          if (table === 'user_pets') {
            if (filters.is_active === true) {
              stage1State.userPetStatusQueries.push(filters.user_id);
              return { data: { pet_name: 'Thanh Trúc Tiên Lộc', status: stage1State.petStatus }, error: null };
            }
            const rows = [{
              pet_id: 1,
              user_id: filters.user_id,
              pet_type: 'thanh_truc_tien_loc',
              pet_name: 'Thanh Trúc Tiên Lộc',
              is_active: true,
              status: stage1State.petStatus,
              discontent: stage1State.discontent,
              power_score: 50000,
            }].filter((r) => !filters.status || r.status === filters.status);
            return { data: rows, error: null };
          }
          if (table === 'explorer_expeditions') {
            stage1State.explorerQueries.push(filters.user_id);
            return { data: stage1State.expeditionByUser[filters.user_id] || null, error: null };
          }
          if (table === 'users') {
            return { data: { user_id: filters.user_id, level: 80, linh_thach: 0 }, error: null };
          }
          if (table === 'user_quanli_profiles') {
            return { data: { user_id: filters.user_id, vacation_mode: false, locked_pet_wallet_lt: 0 }, error: null };
          }
          return { data: null, error: null };
        }
        return builder;
      },
    });

    const stage1Mock = makeStage1Supabase();
    __setSupabaseMockForBattle(stage1Mock);
    __setSupabaseMockForExplorer(stage1Mock);
    __setSupabaseMockForQuanli(stage1Mock);

    // 4A. exploring takes precedence over injured and isStrike
    stage1State.petStatus = 'exploring';
    stage1State.discontent = 100;
    const rejExploring = await simulateBattle(profileWithWeapon, tankB, { mode: 'pvp', preRender: false, saveBattleLog: false });
    assert.equal(rejExploring.success, false);
    assert.equal(rejExploring.error, 'PET_BUSY_EXPLORING');

    // 4B. injured takes precedence over isStrike
    stage1State.petStatus = 'injured';
    stage1State.discontent = 100;
    const rejInjured = await simulateBattle(profileWithWeapon, tankB, { mode: 'pvp', preRender: false, saveBattleLog: false });
    assert.equal(rejInjured.success, false);
    assert.equal(rejInjured.error, 'PET_INJURED');

    // 4C. ready + 100% discontent triggers isStrike
    stage1State.petStatus = 'ready';
    stage1State.discontent = 100;
    const rejStrike = await simulateBattle(profileWithWeapon, tankB, { mode: 'pvp', preRender: false, saveBattleLog: false });
    assert.equal(rejStrike.success, false);
    assert.equal(rejStrike.error, 'PET_DISCONTENT_STRIKE');

    // 4D. Ready state: simulateBattle queries explorer_expeditions ONCE per unique combatant (zero duplicate DB calls in compileCombatant)
    stage1State.explorerQueries = [];
    stage1State.discontent = 0;
    const simWithExplorer = await simulateBattle(profileWithWeapon, tankB, {
      mode: 'pvp',
      ignoreDiscontent: true,
      preRender: false,
      saveBattleLog: false,
    });
    assert.equal(simWithExplorer.success, true);
    assert.equal(
      stage1State.explorerQueries.filter((id) => id === atkSnowflake).length,
      1,
      'simulateBattle must query explorer_expeditions at most ONCE for attacker (not duplicated by compileCombatant)',
    );
    assert.equal(
      stage1State.explorerQueries.filter((id) => id === defSnowflake).length,
      1,
      'simulateBattle must query explorer_expeditions at most ONCE for defender (not duplicated by compileCombatant)',
    );
    assert.equal(simWithExplorer.combatants.attacker.equipment.weapon, null, 'Preloaded explorer state must still strip busy weapon during compileCombatant');

    // Direct compileCombatant with preloadedBusyExp must make ZERO explorer_expeditions DB calls
    stage1State.explorerQueries = [];
    const compiledNoDb = await compileCombatant(profileWithWeapon, 'attacker', {
      ignoreDiscontent: true,
      preloadedBusyExp: {
        isExploring: true,
        busyEquipIds: new Set([MOCK_ITEMS.weaponMythic.item_id]),
        busyDomainIds: new Set(),
      },
    });
    assert.equal(compiledNoDb.equipment.weapon, null);
    assert.equal(stage1State.explorerQueries.length, 0, 'compileCombatant with preloadedBusyExp must make ZERO explorer DB calls');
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
    assert.ok(activeMock.calls.userSelects <= 2, `userRow must not N+1 across 4 shops (saw ${activeMock.calls.userSelects})`);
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

    // 5C. Atomic rollback guard: if wallet RPC fails (ltRes.ok === false), revert auto-maintain fields on wallet-funded shops
    //     while preserving normal income/decay and keeping pending_lt-only shops maintained
    const raceUserRow = { user_id: uid, username: 'Racer', level: 50, linh_thach: 50000 };
    const raceProfile = { user_id: uid, vacation_mode: false, auto_maintain: true, guestbook_json: {}, merchant_score: 0 };
    const raceShops = makeShops(40).slice(0, 2);
    // Shop 1 has enough pending_lt to pay maintenance itself (fromWallet = 0)
    raceShops[0].pending_lt = 50000;
    // Shop 2 has 0 pending_lt and must pull from wallet (fromWallet > 0)
    raceShops[1].pending_lt = 0;
    const origMaintainedAt2 = raceShops[1].last_maintained_at;

    const raceMock = makeMockQuanliSupabase({
      userRow: raceUserRow,
      profile: raceProfile,
      pets: activePets,
      shops: raceShops,
      delayMs: 10,
      onBeforeWalletRpc: () => {
        // Simulate concurrent spend draining wallet before rpc_adjust_user_lt executes
        raceUserRow.linh_thach = 0;
      },
    });

    __setSupabaseMockForQuanli(raceMock);
    const raceRes = await settleUserShopsLazy(uid, now, {
      profile: raceProfile,
      pets: activePets,
      shops: raceShops,
      persist: true,
    });

    assert.equal(raceRes.frozenByVacation, false);
    assert.equal(raceMock.calls.rpc.length, 1, 'Wallet RPC must be attempted once');
    assert.equal(raceShops[0].condition_pct, 100, 'Shop funded purely from pending_lt stays maintained');
    assert.ok(raceShops[1].condition_pct < 40, `Wallet-funded shop must NOT get free 100% repair when RPC fails (got ${raceShops[1].condition_pct})`);
    assert.equal(raceShops[1].last_maintained_at, origMaintainedAt2, 'Wallet-funded shop last_maintained_at must be reverted');
    assert.equal(raceShops[1].last_settled_at, now.toISOString(), 'Normal settlement last_settled_at must remain intact');
    const shop2Update = raceMock.calls.shopUpdates.find((u) => Number(u.shop_id) === 2);
    assert.ok(shop2Update, 'Shop 2 normal income/decay settlement must still persist');
    assert.ok(shop2Update.payload.condition_pct < 40, 'DB write for shop 2 must NOT write condition_pct: 100');
    assert.equal(shop2Update.payload.last_maintained_at, origMaintainedAt2, 'DB write for shop 2 must preserve original last_maintained_at');
  });

  it('6. CANVAS_RENDER_DEFAULTS.profile is 1.6x / 1600x800 / webpQuality 86', () => {
    assert.equal(CANVAS_RENDER_DEFAULTS.profile.scale, 1.6);
    assert.equal(CANVAS_RENDER_DEFAULTS.profile.width, 1600);
    assert.equal(CANVAS_RENDER_DEFAULTS.profile.height, 800);
    assert.equal(CANVAS_RENDER_DEFAULTS.profile.webpQuality, 86);

    const cfg = getRuntimeConfig('canvas_render');
    assert.equal(cfg.targets.profile.scale, 1.6);
    assert.equal(cfg.targets.profile.width, 1600);
    assert.equal(cfg.targets.profile.height, 800);
    assert.equal(cfg.targets.profile.webpQuality, 86);
  });

  it('11. Prewarmer mid-flight abort & clearBetCardCache revision increment prevent stale cache writes', async () => {
    clearBetCardCache();
    stopBetEpochPrewarmer();
    const baseInfo = getBetEpochInfo(1_900_000_000_000);
    __resetBetTestStore({ users: {}, nowMs: baseInfo.endMs - 14_000 });
    const curEpoch = baseInfo.epoch;
    const nextEpoch = curEpoch + 1;

    try {
      // Case A: startBetEpochPrewarmer followed immediately by stopBetEpochPrewarmer + clearBetCardCache
      startBetEpochPrewarmer();
      stopBetEpochPrewarmer();
      clearBetCardCache();
      await new Promise((r) => setTimeout(r, 320));
      assert.equal(isBetCardCached(curEpoch, true, 'webp'), false, 'aborted curEpoch preview must not persist in RAM cache');
      assert.equal(isBetCardCached(curEpoch, false, 'webp'), false, 'aborted curEpoch final must not persist in RAM cache');
      assert.equal(isBetCardCached(nextEpoch, true, 'webp'), false, 'aborted nextEpoch preview must not persist in RAM cache');
      assert.equal(isBetCardCached(nextEpoch, false, 'webp'), false, 'aborted nextEpoch final must not persist in RAM cache');

      // Case B: direct getBetCardBuffer cleared mid-flight must return valid bytes to caller without writing stale entry to cache
      const inFlightPromise = getBetCardBuffer(nextEpoch, true, 'webp');
      clearBetCardCache();
      const buf = await inFlightPromise;
      assert.ok(buf && buf.length > 16);
      assert.equal(isBetCardCached(nextEpoch, true, 'webp'), false, 'mid-flight cache clear must block stale _betCardBufferCache write');
    } finally {
      stopBetEpochPrewarmer();
      clearBetCardCache();
      __resetBetTestStore(null);
    }
  });

  it('12. compileCombatant applies preloadedDiscontentState unconditionally even when real getProfileData fields pet.discontent and quanli_profile exist', async () => {
    const profileShapedLikeGetProfileData = {
      user_id: '757091869183311872',
      username: 'ProfileUser',
      level: 80,
      quanli_profile: {
        user_id: '757091869183311872',
        vacation_mode: false,
        discontent_frozen: false,
      },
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
        discontent: 10,
      },
    };

    const overriddenHigh = await compileCombatant(profileShapedLikeGetProfileData, 'attacker', {
      skipExplorerCheck: true,
      preloadedDiscontentState: {
        hasPet: true,
        rawDiscontent: 85,
        discontent: 85,
        isFrozen: false,
        vacationMode: false,
      },
    });
    assert.equal(overriddenHigh.discontent, 85, 'preloadedDiscontentState must override pet.discontent even when quanli_profile exists');
    assert.ok(overriddenHigh.discontent_penalty_pct > 0);

    const profileHighRaw = {
      ...profileShapedLikeGetProfileData,
      pet: { ...profileShapedLikeGetProfileData.pet, discontent: 90, status: 'ready' },
    };
    const overriddenVacation = await compileCombatant(profileHighRaw, 'attacker', {
      skipExplorerCheck: true,
      preloadedDiscontentState: {
        hasPet: true,
        rawDiscontent: 90,
        discontent: 90,
        isFrozen: true,
        vacationMode: true,
      },
    });
    assert.ok(overriddenVacation.discontent_penalty_pct > 0, 'vacationMode=true must NOT zero out active Discontent combat penalty for a ready pet');

    const overriddenExploringFrozen = await compileCombatant(profileHighRaw, 'attacker', {
      skipExplorerCheck: true,
      preloadedDiscontentState: {
        hasPet: true,
        rawDiscontent: 90,
        discontent: 90,
        isFrozen: true,
        vacationMode: false,
        pet: { status: 'exploring' },
      },
    });
    assert.equal(overriddenExploringFrozen.discontent_penalty_pct, 0, 'preloadedDiscontentState exploring/injured freeze must suppress discontent penalty even when quanli_profile.vacation_mode is false');
  });

  it('13. 2-account /bet hedging EV is strictly < 0 at 50 & 5000 Chips (p=0.50 & p=0.60), shop prices >= 100% LT parity, and getBetLockSeconds reads runtimeConfig', async () => {
    assert.equal(BET_PAYOUT_MULTIPLIER, 1.95);
    assert.equal(BET_STREAK_STEP_PCT, 0.02);
    assert.equal(BET_STREAK_CAP_PCT, 0.10);
    assert.equal(getBetLockSeconds(), getRuntimeConfig('bet').cooldownSeconds);

    // Exact Markov steady-state EV per round of 2 accounts betting w on opposite sides with probability p on the stronger side:
    // Win payout(w, sAfter) = Math.floor(w * 1.95) + (sAfter >= 3 ? Math.floor(w * Math.min(0.10, (sAfter - 2) * 0.02)) : 0)
    const computeOneAccountEvPerUnit = (w, p) => {
      // Streak distribution over states {0,1,2,3,4,5,6,7}
      const pi = Array(8).fill(0);
      pi[0] = 1 - p;
      let cur = p;
      for (let k = 1; k <= 6; k++) {
        pi[k] = cur * (1 - p);
        cur *= p;
      }
      pi[7] = cur;
      let expectedPayout = 0;
      for (let s = 0; s <= 7; s++) {
        const nextStreak = Math.min(7, s + 1);
        const basePay = Math.floor(w * BET_PAYOUT_MULTIPLIER);
        const streakPct = nextStreak >= 3 ? Math.min(BET_STREAK_CAP_PCT, (nextStreak - 2) * BET_STREAK_STEP_PCT) : 0;
        const streakBonus = Math.floor(w * streakPct);
        expectedPayout += pi[s] * p * (basePay + streakBonus);
      }
      return expectedPayout - w;
    };

    for (const w of [50, 5000]) {
      for (const p of [0.5, 0.6]) {
        const pairEv = computeOneAccountEvPerUnit(w, p) + computeOneAccountEvPerUnit(w, 1 - p);
        assert.ok(pairEv < 0, `2-account hedging EV must be strictly < 0 for w=${w}, p=${p}, got ${pairEv.toFixed(4)}`);
      }
    }

    // Verify BET_SHOP_ITEMS >= 100% LT parity (1 Chip = 1 LT; zero 10% cashout-fee bypass)
    const expectedMinChipPrices = {
      pet_star_stone: 100,
      enchant_stone: 150,
      gacha_ticket_equip: 80,
      gacha_ticket_pet: 80,
      gacha_ticket_domain: 90,
      tower_reset_card: 200,
      food_survival_pill: 180,
      food_yield_tea: 220,
      food_speed_fruit: 250,
    };
    for (const [itemId, minPrice] of Object.entries(expectedMinChipPrices)) {
      assert.ok(BET_SHOP_BY_ID[itemId], `Missing shop item ${itemId}`);
      assert.ok(BET_SHOP_BY_ID[itemId].chip_price >= minPrice, `${itemId} chip_price must be >= ${minPrice} LT parity`);
    }

    // Real _memStore verification for w = 50 and w = 2000 (Ver 2.7 BET_MAX_WAGER) opposite-side wagers using Math.floor payout
    const baseInfo = getBetEpochInfo(1_910_000_000_000);
    for (const stake of [50, 2000]) {
      try {
        __resetBetTestStore({
          users: {
            u_hedge_a: { user_id: 'u_hedge_a', linh_thach: 0, bet_chips: stake, bet_win_streak: 0, bet_weekly_profit: 0 },
            u_hedge_b: { user_id: 'u_hedge_b', linh_thach: 0, bet_chips: stake, bet_win_streak: 0, bet_weekly_profit: 0 },
          },
          nowMs: baseInfo.startMs + 5000,
        });
        const wa = await placeBetWager('u_hedge_a', 'A', stake);
        const wb = await placeBetWager('u_hedge_b', 'B', stake);
        assert.equal(wa.success, true);
        assert.equal(wb.success, true);

        // Advance past epoch end so getBetHub settles both accounts
        __resetBetTestStore({
          users: Object.fromEntries([...['u_hedge_a', 'u_hedge_b']].map((id) => [
            id,
            id === 'u_hedge_a'
              ? { user_id: id, linh_thach: 0, bet_chips: 0, bet_win_streak: 0, bet_weekly_profit: 0 }
              : { user_id: id, linh_thach: 0, bet_chips: 0, bet_win_streak: 0, bet_weekly_profit: 0 },
          ])),
          wagers: [
            { id: 1, user_id: 'u_hedge_a', round_id: baseInfo.epoch, side: 'A', amount: stake, status: 'open' },
            { id: 2, user_id: 'u_hedge_b', round_id: baseInfo.epoch, side: 'B', amount: stake, status: 'open' },
          ],
          nowMs: baseInfo.endMs + 5000,
        });
        const hubA = await getBetHub('u_hedge_a');
        const hubB = await getBetHub('u_hedge_b');
        const totalChips = hubA.user.bet_chips + hubB.user.bet_chips;
        assert.equal(totalChips, Math.floor(stake * BET_PAYOUT_MULTIPLIER));
        assert.ok(totalChips < stake * 2, `Settled opposite-side wagers at ${stake} Chips must strictly lose chips (${totalChips} < ${stake * 2})`);
      } finally {
        __resetBetTestStore(null);
      }
    }
  });

  it('14. GET /api/battle/report/:battleId.webp serves cached Final WebP directly from RAM', async () => {
    clearBattleReportCache();
    const a = {
      user_id: '920000000000000001',
      username: 'ReportA',
      level: 65,
      pet: { name: 'Thanh Trúc Tiên Lộc', type: 'thanh_truc_tien_loc', rarity: 'Tiên Phẩm', element: 'Mộc', level: 60, star: 6, atk: 450, def: 500, spd: 320 },
    };
    const b = {
      user_id: '920000000000000002',
      username: 'ReportB',
      level: 65,
      pet: { name: 'Thủy Tinh Huyền Ngao', type: 'thuy_tinh_huyen_ngao', rarity: 'Tiên Phẩm', element: 'Thủy', level: 60, star: 6, atk: 420, def: 540, spd: 300 },
    };
    const sim = await simulateBattle(a, b, { maxTurns: 6, seed: 11, saveBattleLog: true });
    assert.equal(sim.success, true);
    let cachedBuf = getCachedBattleFrame(sim.battleId, sim.frameCount);
    const pollEnd = Date.now() + 1500;
    while (!cachedBuf && Date.now() < pollEnd) {
      await new Promise((r) => setTimeout(r, 20));
      cachedBuf = getCachedBattleFrame(sim.battleId, sim.frameCount);
    }
    assert.ok(cachedBuf && cachedBuf.length > 16);

    const server = await createTestServer();
    try {
      const t0 = performance.now();
      const resp = await server.fetch(`/api/battle/report/${encodeURIComponent(sim.battleId)}.webp`);
      const elapsedMs = performance.now() - t0;
      assert.equal(resp.status, 200);
      assert.equal(resp.headers.get('content-type'), 'image/webp');
      assert.equal(resp.headers.get('cache-control'), 'public, max-age=300');
      const body = Buffer.from(await resp.arrayBuffer());
      assert.equal(body.subarray(0, 4).toString('ascii'), 'RIFF');
      assert.equal(body.subarray(8, 12).toString('ascii'), 'WEBP');
      assert.equal(body.length, cachedBuf.length);
      assert.ok(elapsedMs < 250, `Expected RAM-cached battle report fetch < 250ms, got ${elapsedMs.toFixed(1)}ms`);
    } finally {
      await server.close();
      clearBattleReportCache();
    }
  });

  it('15. routerCore.js honors Cache-Control: no-cache and does not store render responses in edge cache', async () => {
    const origFetch = globalThis.fetch;
    const putCalls = [];
    const mockEdgeCache = {
      match: async () => undefined,
      put: async (req, res) => {
        putCalls.push({ url: typeof req === 'string' ? req : req.url, cc: res.headers.get('cache-control') });
      },
    };
    const env = {
      CONTROL_STATE: createInMemoryControlState({ mode: 'HYBRID' }),
      __EDGE_CACHE: mockEdgeCache,
    };
    const sampleWebp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x01, 0x02, 0x03, 0x04]);

    globalThis.fetch = async () => new Response(sampleWebp, {
      status: 200,
      headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'no-cache' },
    });

    try {
      __resetRoutingModeCacheForTest();
      const res = await handleRouterRequest(new Request('https://api.thodong.com/api/battle/report/nocache-test.webp'), env);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('X-Sumi-Edge-Cache'), 'BYPASS');
      assert.equal(res.headers.get('Cache-Control'), 'no-cache');
      assert.equal(putCalls.length, 0, 'edgeCache.put must NOT be called when upstream returns Cache-Control: no-cache');
    } finally {
      __resetRoutingModeCacheForTest();
      globalThis.fetch = origFetch;
    }
  });
});

describe('Ver 2.2 Wave 1 — Task 5 BotGhost Speed Sweep Graph Transformers', () => {
  function assertNoDanglingEdgesOrOrphans(elements, { allowRootDisconnected = false } = {}) {
    const nodes = new Map();
    const edges = [];
    for (const el of elements) {
      if (el.source && el.target) edges.push(el);
      else nodes.set(el.id, el);
    }
    for (const e of edges) {
      assert.ok(nodes.has(e.source), `Dangling edge ${e.id}: missing source ${e.source}`);
      assert.ok(nodes.has(e.target), `Dangling edge ${e.id}: missing target ${e.target}`);
    }
    if (!allowRootDisconnected) {
      const incident = new Set();
      for (const e of edges) {
        incident.add(e.source);
        incident.add(e.target);
      }
      for (const [id, n] of nodes.entries()) {
        if (n.type === 'root' || n.type === 'option') continue;
        assert.ok(incident.has(id), `Orphan node detected: ${id}`);
      }
    }
  }

  function makeProfileRankTree(cmdName, { includeTimestampInText = false } = {}) {
    const endpoint = cmdName === 'rank' ? 'rank' : 'profile';
    return [
      { id: 'root', type: 'root', position: { x: 0, y: 0 }, data: { title: cmdName, data: { command_type: 'slash', validated: true } } },
      { id: 'error_handler', type: 'error', position: { x: -450, y: 0 }, data: { data: {} } },
      { id: 'err_wait', type: 'action', position: { x: -450, y: 200 }, data: { data: { type: 'wait_action', seconds: '1', validated: true } } },
      { id: 'reactflow__edge-error_handler-err_wait', source: 'error_handler', target: 'err_wait', type: 'custom' },
      {
        id: `action_${cmdName}_opt`,
        type: 'action',
        position: { x: 0, y: 220 },
        data: {
          node_options: { title: 'Send or Edit a Message', description: 'Send or edit a message', isActionBlock: false },
          data: {
            type: 'advanced_message',
            useComponentsV2: false,
            target: { reply: true },
            validated: true,
            message: {
              content: includeTimestampInText ? 'Cập nhật lúc <t:{time_now_unix}:R>' : '',
              embeds: [{
                title: `SUMI ${cmdName.toUpperCase()}`,
                description: includeTimestampInText ? 'Mốc <t:{time_now_unix}:F>' : '',
                image: { url: `https://sumi-profile-backend.onrender.com/api/${endpoint}/{option_user}.webp?fallback_id={option_user}&t={time_now_unix}` },
                thumbnail: { url: `https://sumi-profile-backend.onrender.com/api/${endpoint}/{user_id}.webp?t={time_now_unix}&v=2.2` },
              }],
            },
          },
        },
      },
      {
        id: `action_${cmdName}_v2`,
        type: 'action',
        position: { x: 250, y: 220 },
        data: {
          node_options: { title: 'Send or Edit a Message', description: 'Send or edit a message', isActionBlock: false },
          data: {
            type: 'advanced_message',
            useComponentsV2: true,
            target: { reply: true },
            validated: true,
            message: { content: '', embeds: [] },
            componentsV2Data: {
              version: 2,
              components: [
                { id: 'c1', type: 'container', parent_id: null, data: { accent_color: '#ff75b5' } },
                { id: 't1', type: 'text', parent_id: 'c1', data: { content: 'Rendered <t:{time_now_unix}:R>' } },
                { id: 'm1', type: 'media_gallery', parent_id: 'c1', data: { items: [{ url: `https://sumi-profile-backend.onrender.com/api/${endpoint}/{user_id}.webp?fallback_id={user_id}&t={time_now_unix}` }] } },
              ],
            },
          },
        },
      },
      { id: `reactflow__edge-root-action_${cmdName}_opt`, source: 'root', target: `action_${cmdName}_opt`, type: 'custom' },
      { id: `reactflow__edge-action_${cmdName}_opt-action_${cmdName}_v2`, source: `action_${cmdName}_opt`, target: `action_${cmdName}_v2`, type: 'custom' },
    ];
  }

  function makeBattleMultiFrameTree() {
    const els = [
      { id: 'root', type: 'root', position: { x: 0, y: 0 }, data: { title: 'battle', data: { command_type: 'slash', validated: true } } },
      { id: 'error_handler', type: 'error', position: { x: -450, y: 0 }, data: { data: {} } },
      { id: 'err_wait', type: 'action', position: { x: -450, y: 200 }, data: { data: { type: 'wait_action', seconds: '1', success_handles: false, validated: true } } },
      { id: 'reactflow__edge-error_handler-err_wait', source: 'error_handler', target: 'err_wait', type: 'custom' },

      {
        id: 'battle_ack',
        type: 'action',
        position: { x: 0, y: 150 },
        data: {
          node_options: { title: 'Send or Edit a Message', isActionBlock: false },
          data: {
            type: 'advanced_message',
            useComponentsV2: false,
            target: { reply: true },
            editId: 'battle_ack',
            validated: true,
            message: { content: '', embeds: [{ title: 'ĐANG TRIỆU HỒI...', description: '...' }] },
          },
        },
      },
      {
        id: 'battle_api',
        type: 'action',
        position: { x: 0, y: 300 },
        data: {
          node_options: { title: 'Send an API Request', isActionBlock: true },
          data: {
            type: 'api_action',
            name: 'battle_res',
            validated: true,
            request_options: {
              method: 'POST',
              url: 'https://sumi-profile-backend.onrender.com/api/battle/simulate',
              headers: [{ key: 'Content-Type', value: 'application/json' }],
              rawBody: '{"attackerId":"{user_id}"}',
            },
          },
        },
      },
      { id: 'b_is_ok', type: 'condition', position: { x: 0, y: 450 }, data: { data: { type: 'condition', condition_type: 'comparison', base_value: '{battle_res.response.success}', validated: true } } },
      { id: 'b_is_ok_yes', type: 'conditionChild', position: { x: -160, y: 580 }, data: { data: { type: 'equal_to', comparison_value: 'true', validated: true } } },
      { id: 'b_is_ok_no', type: 'conditionChild', position: { x: 160, y: 580 }, data: { data: { type: 'else' } } },
      {
        id: 'battle_edit_err',
        type: 'action',
        position: { x: 260, y: 740 },
        data: {
          data: {
            type: 'advanced_message',
            useComponentsV2: false,
            target: { editId: 'battle_ack' },
            action_id: 'battle_ack',
            validated: true,
            message: { content: '', embeds: [{ title: 'LỖI', description: '{battle_res.response.message}' }] },
          },
        },
      },
      // Intermediate Frame 1 -> Wait 1 -> Cond hasFrame3 -> (yes -> Mid Frame 2 -> Wait 2 -> Final; no -> Final)
      {
        id: 'battle_edit_f1',
        type: 'action',
        position: { x: -160, y: 740 },
        data: {
          data: {
            type: 'advanced_message',
            useComponentsV2: false,
            target: { editId: 'battle_ack' },
            action_id: 'battle_ack',
            validated: true,
            message: { content: '', embeds: [{ title: '{battle_res.response.frame1Title}', image: { url: '{battle_res.response.frame1Url}' } }] },
          },
        },
      },
      { id: 'battle_wait_1', type: 'action', position: { x: -160, y: 900 }, data: { data: { type: 'wait_action', seconds: '2', success_handles: false, validated: true } } },
      { id: 'b_has_f3', type: 'condition', position: { x: -160, y: 1060 }, data: { data: { type: 'condition', condition_type: 'comparison', base_value: '{battle_res.response.hasFrame3}', validated: true } } },
      { id: 'b_has_f3_yes', type: 'conditionChild', position: { x: -280, y: 1200 }, data: { data: { type: 'equal_to', comparison_value: 'true', validated: true } } },
      { id: 'b_has_f3_no', type: 'conditionChild', position: { x: 0, y: 1200 }, data: { data: { type: 'else' } } },
      {
        id: 'battle_edit_f2_mid',
        type: 'action',
        position: { x: -280, y: 1360 },
        data: {
          data: {
            type: 'advanced_message',
            useComponentsV2: false,
            target: { editId: 'battle_ack' },
            action_id: 'battle_ack',
            validated: true,
            message: { content: '', embeds: [{ title: '{battle_res.response.frame2Title}', image: { url: '{battle_res.response.frame2Url}' } }] },
          },
        },
      },
      { id: 'battle_wait_2', type: 'action', position: { x: -280, y: 1520 }, data: { data: { type: 'wait_action', seconds: '2', success_handles: false, validated: true } } },
      {
        id: 'battle_edit_final',
        type: 'action',
        position: { x: 0, y: 1700 },
        data: {
          data: {
            type: 'advanced_message',
            useComponentsV2: false,
            target: { editId: 'battle_ack' },
            action_id: 'battle_ack',
            validated: true,
            message: { content: '', embeds: [{ title: '{battle_res.response.headline}', description: '{battle_res.response.reward_summary}', image: { url: '{battle_res.response.finalImageWebpUrl}' } }] },
          },
        },
      },
      {
        id: 'btn_battle_logs',
        type: 'advMessageButton',
        position: { x: 0, y: 1860 },
        data: { data: { type: 'button', label: 'Xem Nhật Ký Trận Đấu', style: 'SECONDARY', validated: true } },
      },
      {
        id: 'api_battle_logs',
        type: 'action',
        position: { x: 0, y: 2020 },
        data: {
          data: {
            type: 'api_action',
            name: 'battle_logs_res',
            validated: true,
            request_options: { method: 'POST', url: 'https://sumi-profile-backend.onrender.com/api/battle/logs', rawBody: '{}' },
          },
        },
      },
      {
        id: 'msg_battle_logs',
        type: 'action',
        position: { x: 0, y: 2180 },
        data: { data: { type: 'advanced_message', useComponentsV2: false, target: { reply: true }, validated: true, message: { content: '', embeds: [{ title: 'Log' }] } } },
      },

      // Edges
      { id: 'e1', source: 'root', target: 'battle_ack', type: 'custom' },
      { id: 'e2', source: 'battle_ack', target: 'battle_api', type: 'custom' },
      { id: 'e3', source: 'battle_api', target: 'b_is_ok', type: 'custom' },
      { id: 'e4', source: 'b_is_ok', target: 'b_is_ok_yes', type: 'step' },
      { id: 'e5', source: 'b_is_ok', target: 'b_is_ok_no', type: 'step' },
      { id: 'e6', source: 'b_is_ok_no', target: 'battle_edit_err', type: 'custom' },
      { id: 'e7', source: 'b_is_ok_yes', target: 'battle_edit_f1', type: 'custom' },
      { id: 'e8', source: 'battle_edit_f1', target: 'battle_wait_1', type: 'custom' },
      { id: 'e9', source: 'battle_wait_1', target: 'b_has_f3', type: 'custom' },
      { id: 'e10', source: 'b_has_f3', target: 'b_has_f3_yes', type: 'step' },
      { id: 'e11', source: 'b_has_f3', target: 'b_has_f3_no', type: 'step' },
      { id: 'e12', source: 'b_has_f3_yes', target: 'battle_edit_f2_mid', type: 'custom' },
      { id: 'e13', source: 'battle_edit_f2_mid', target: 'battle_wait_2', type: 'custom' },
      { id: 'e14', source: 'battle_wait_2', target: 'battle_edit_final', type: 'custom' },
      { id: 'e15', source: 'b_has_f3_no', target: 'battle_edit_final', type: 'custom' },
      { id: 'e16', source: 'battle_edit_final', sourceHandle: 'components_source', target: 'btn_battle_logs', type: 'step' },
      { id: 'e17', source: 'btn_battle_logs', target: 'api_battle_logs', type: 'custom' },
      { id: 'e18', source: 'api_battle_logs', target: 'msg_battle_logs', type: 'custom' },
    ];
    return els;
  }

  function makeDungeonTree({ withInitialAck = false } = {}) {
    const els = [
      { id: 'root', type: 'root', position: { x: 0, y: 0 }, data: { title: 'dungeon', data: { command_type: 'slash', validated: true } } },
      { id: 'error_handler', type: 'error', position: { x: -450, y: 0 }, data: { data: {} } },
      { id: 'err_wait', type: 'action', position: { x: -450, y: 200 }, data: { data: { type: 'wait_action', seconds: '1', validated: true } } },
      { id: 'e_err', source: 'error_handler', target: 'err_wait', type: 'custom' },
    ];

    if (withInitialAck) {
      els.push({
        id: 'dg_existing_ack',
        type: 'action',
        position: { x: 0, y: 100 },
        data: {
          node_options: { title: 'Send or Edit a Message', isActionBlock: false },
          data: {
            type: 'advanced_message',
            useComponentsV2: true,
            ephemeral: false,
            target: { reply: true },
            editId: 'dg_main_msg_id',
            validated: true,
            message: { content: '', embeds: [] },
            componentsV2Data: { version: 2, components: [{ id: 'c_ack', type: 'container', parent_id: null, data: {} }] },
          },
        },
      });
      els.push({ id: 'e_root_ack', source: 'root', target: 'dg_existing_ack', type: 'custom' });
      els.push({ id: 'e_ack_api', source: 'dg_existing_ack', target: 'dg_hub_api', type: 'custom' });
    } else {
      els.push({ id: 'e_root_api', source: 'root', target: 'dg_hub_api', type: 'custom' });
    }

    els.push(
      {
        id: 'dg_hub_api',
        type: 'action',
        position: { x: 0, y: 200 },
        data: {
          node_options: { title: 'Send an API Request', isActionBlock: true },
          data: {
            type: 'api_action',
            name: 'dg_hub',
            validated: true,
            request_options: { method: 'GET', url: 'https://sumi-profile-backend.onrender.com/api/dungeon/hub/{user_id}' },
          },
        },
      },
      { id: 'dg_init_state', type: 'condition', position: { x: 0, y: 340 }, data: { data: { type: 'condition', condition_type: 'comparison', base_value: '{dg_hub.response.ui_state}', validated: true } } },
      { id: 'dg_b_hub', type: 'conditionChild', position: { x: -200, y: 460 }, data: { data: { type: 'equal_to', comparison_value: 'hub', validated: true } } },
      { id: 'dg_b_doors', type: 'conditionChild', position: { x: 200, y: 460 }, data: { data: { type: 'else' } } },
      {
        id: 'dg_hub_msg',
        type: 'action',
        position: { x: -200, y: 600 },
        data: {
          node_options: { title: 'Send or Edit a Message', isActionBlock: false },
          data: {
            type: 'advanced_message',
            useComponentsV2: true,
            ephemeral: false,
            target: withInitialAck ? { editId: 'dg_main_msg_id' } : { reply: true },
            ...(withInitialAck ? { action_id: 'dg_main_msg_id' } : { editId: 'dg_main_msg_id' }),
            validated: true,
            message: { content: '', embeds: [] },
            componentsV2Data: { version: 2, components: [{ id: 'c_hub', type: 'container', parent_id: null, data: {} }] },
          },
        },
      },
      {
        id: 'dg_init_doors_msg',
        type: 'action',
        position: { x: 200, y: 600 },
        data: {
          node_options: { title: 'Send or Edit a Message', isActionBlock: false },
          data: {
            type: 'advanced_message',
            useComponentsV2: true,
            ephemeral: false,
            target: withInitialAck ? { editId: 'dg_main_msg_id' } : { reply: true },
            ...(withInitialAck ? { action_id: 'dg_main_msg_id' } : { editId: 'dg_main_msg_id' }),
            validated: true,
            message: { content: '', embeds: [] },
            componentsV2Data: { version: 2, components: [{ id: 'c_doors', type: 'container', parent_id: null, data: {} }] },
          },
        },
      },
      { id: 'e_api_cnd', source: 'dg_hub_api', target: 'dg_init_state', type: 'custom' },
      { id: 'e_cnd_hub', source: 'dg_init_state', target: 'dg_b_hub', type: 'step' },
      { id: 'e_cnd_doors', source: 'dg_init_state', target: 'dg_b_doors', type: 'step' },
      { id: 'e_hub_msg', source: 'dg_b_hub', target: 'dg_hub_msg', type: 'custom' },
      { id: 'e_doors_msg', source: 'dg_b_doors', target: 'dg_init_doors_msg', type: 'custom' },
    );

    return els;
  }

  it('7. rewriteRenderUrlsDeep replaces nested onrender.com URLs across api_action, embeds, and V2 media without mutating input', () => {
    const input = {
      id: 'node_1',
      data: {
        data: {
          request_options: { url: 'https://sumi-profile-backend.onrender.com/api/battle/simulate' },
          message: {
            content: 'Keep https://api.thodong.com/health and <t:{time_now_unix}:R>',
            embeds: [{ image: { url: 'https://sumi-profile-backend.onrender.com/api/profile/123.webp' } }],
          },
          componentsV2Data: {
            version: 2,
            components: [
              { type: 'media_gallery', data: { items: [{ url: 'https://sumi-profile-backend.onrender.com/api/bet/card/1.webp' }] } },
            ],
          },
        },
      },
      count: 42,
      flag: true,
    };
    const snapshot = JSON.stringify(input);
    const res = rewriteRenderUrlsDeep(input);

    assert.equal(res.replacedCount, 3);
    assert.equal(res.value.data.data.request_options.url, 'https://api.thodong.com/api/battle/simulate');
    assert.equal(res.value.data.data.message.embeds[0].image.url, 'https://api.thodong.com/api/profile/123.webp');
    assert.equal(res.value.data.data.componentsV2Data.components[0].data.items[0].url, 'https://api.thodong.com/api/bet/card/1.webp');
    assert.equal(res.value.data.data.message.content, 'Keep https://api.thodong.com/health and <t:{time_now_unix}:R>');
    assert.equal(JSON.stringify(input), snapshot, 'rewriteRenderUrlsDeep must not mutate input');
  });

  it('8. transformCommandTreeForSpeedSweep strips &t={time_now_unix} on /profile and /rank URLs only, leaving giveaway_create <t:{time_now_unix}:R> untouched', () => {
    const profileRes = transformCommandTreeForSpeedSweep('profile', makeProfileRankTree('profile', { includeTimestampInText: true }), 'slash');
    assert.equal(profileRes.changed, true);
    const pJson = JSON.stringify(profileRes.elements);
    assert.ok(!pJson.includes('onrender.com'), '/profile must rewrite onrender.com URLs');
    const optMsg = profileRes.elements.find((e) => e.id === 'action_profile_opt');
    assert.equal(optMsg.data.data.message.embeds[0].image.url, 'https://api.thodong.com/api/profile/{option_user}.webp?fallback_id={option_user}');
    assert.equal(optMsg.data.data.message.embeds[0].thumbnail.url, 'https://api.thodong.com/api/profile/{user_id}.webp?v=2.2');
    assert.equal(optMsg.data.data.message.content, 'Cập nhật lúc <t:{time_now_unix}:R>');
    assert.equal(optMsg.data.data.message.embeds[0].description, 'Mốc <t:{time_now_unix}:F>');
    const v2Msg = profileRes.elements.find((e) => e.id === 'action_profile_v2');
    assert.equal(v2Msg.data.data.componentsV2Data.components[2].data.items[0].url, 'https://api.thodong.com/api/profile/{user_id}.webp?fallback_id={user_id}');
    assert.equal(v2Msg.data.data.componentsV2Data.components[1].data.content, 'Rendered <t:{time_now_unix}:R>');

    const rankRes = transformCommandTreeForSpeedSweep('rank', makeProfileRankTree('rank'), 'slash');
    assert.equal(rankRes.changed, true);
    const rankOpt = rankRes.elements.find((e) => e.id === 'action_rank_opt');
    assert.equal(rankOpt.data.data.message.embeds[0].image.url, 'https://api.thodong.com/api/rank/{option_user}.webp?fallback_id={option_user}');
    assert.equal(rankOpt.data.data.message.embeds[0].thumbnail.url, 'https://api.thodong.com/api/rank/{user_id}.webp?v=2.2');

    // Repeat call on /profile is idempotent
    const profileAgain = transformCommandTreeForSpeedSweep('profile', profileRes.elements, 'slash');
    assert.equal(profileAgain.changed, false);

    // giveaway_create with <t:{time_now_unix}:R> and even a query URL must leave <t:{time_now_unix}:R> untouched
    const giveawayTree = [
      { id: 'root', type: 'root', position: { x: 0, y: 0 }, data: { title: 'giveaway_create', data: { command_type: 'slash', validated: true } } },
      {
        id: 'ga_msg',
        type: 'action',
        position: { x: 0, y: 150 },
        data: {
          data: {
            type: 'advanced_message',
            useComponentsV2: false,
            validated: true,
            message: {
              content: 'Kết thúc sau <t:{time_now_unix}:R>',
              embeds: [{ title: 'Giveaway', description: 'Đếm ngược <t:{time_now_unix}:R>', image: { url: 'https://cdn.thodong.com/ga.png?t={time_now_unix}' } }],
            },
          },
        },
      },
      { id: 'e_ga', source: 'root', target: 'ga_msg', type: 'custom' },
    ];
    const gaRes = transformCommandTreeForSpeedSweep('giveaway_create', giveawayTree, 'slash');
    assert.equal(gaRes.changed, false);
    const gaMsg = gaRes.elements.find((e) => e.id === 'ga_msg');
    assert.equal(gaMsg.data.data.message.content, 'Kết thúc sau <t:{time_now_unix}:R>');
    assert.equal(gaMsg.data.data.message.embeds[0].description, 'Đếm ngược <t:{time_now_unix}:R>');
    assert.equal(gaMsg.data.data.message.embeds[0].image.url, 'https://cdn.thodong.com/ga.png?t={time_now_unix}');
  });

  it('9. transformCommandTreeForSpeedSweep("battle", ...) strips intermediate animation waits cleanly, retains ack/err_wait/final/logs, and is idempotent', () => {
    const battleTree = makeBattleMultiFrameTree();
    const res = transformCommandTreeForSpeedSweep('battle', battleTree, 'slash');

    assert.equal(res.changed, true);
    assert.ok(!JSON.stringify(res.elements).includes('onrender.com'));
    assertNoDanglingEdgesOrOrphans(res.elements);
    assert.deepEqual(validateGraph(res.elements), []);

    const ids = new Set(res.elements.filter((e) => !e.source).map((e) => e.id));
    // Preserved core nodes
    assert.ok(ids.has('battle_ack'), 'Initial ack must be retained');
    assert.ok(ids.has('battle_api'), 'battle_api must be retained');
    assert.ok(ids.has('err_wait'), 'error_handler err_wait must NEVER be touched');
    assert.ok(ids.has('battle_edit_err'), 'Error reply must be retained');
    assert.ok(ids.has('battle_edit_final'), 'Final result card must be retained');
    assert.ok(ids.has('btn_battle_logs'), 'Web Battle Log button must be retained');
    assert.ok(ids.has('api_battle_logs'), 'Battle logs api_action must be retained');
    assert.ok(ids.has('msg_battle_logs'), 'Battle logs reply must be retained');

    // Removed intermediate animation nodes
    for (const removed of ['battle_edit_f1', 'battle_wait_1', 'b_has_f3', 'b_has_f3_yes', 'b_has_f3_no', 'battle_edit_f2_mid', 'battle_wait_2']) {
      assert.ok(!ids.has(removed), `Intermediate node ${removed} must be removed`);
    }

    // b_is_ok_yes must wire directly to battle_edit_final
    const directFinalEdge = res.elements.find((e) => e.source === 'b_is_ok_yes' && e.target === 'battle_edit_final');
    assert.ok(directFinalEdge, 'b_is_ok_yes must connect directly to battle_edit_final');

    // Idempotent on repeat call
    const repeat = transformCommandTreeForSpeedSweep('battle', res.elements, 'slash');
    assert.equal(repeat.changed, false);
    assert.deepEqual(repeat.elements, res.elements);
  });

  it('10. transformCommandTreeForSpeedSweep("dungeon", ...) is idempotent when ack exists and inserts immediate ack + binds editId when missing', () => {
    // 10A. Missing ack -> inserts immediate ack before dg_hub_api and binds reply messages to editId
    const missingAckTree = makeDungeonTree({ withInitialAck: false });
    const fixed = transformCommandTreeForSpeedSweep('dungeon', missingAckTree, 'slash');

    assert.equal(fixed.changed, true);
    assert.ok(!JSON.stringify(fixed.elements).includes('onrender.com'));
    assertNoDanglingEdgesOrOrphans(fixed.elements);
    assert.deepEqual(validateGraph(fixed.elements), []);

    // Root must hit an immediate ack message BEFORE dg_hub_api
    const rootOut = fixed.elements.filter((e) => e.source === 'root');
    assert.equal(rootOut.length, 1);
    const ackNode = fixed.elements.find((e) => e.id === rootOut[0].target);
    assert.ok(ackNode && ackNode.data?.data?.type === 'advanced_message', 'First node off root must be immediate ack message');
    assert.deepEqual(ackNode.data.data.target, { reply: true });
    assert.equal(ackNode.data.data.editId, 'dg_main_msg_id');
    assert.equal(ackNode.data.data.useComponentsV2, true, 'Ack must match Components V2 mode of /dungeon');

    const ackToApi = fixed.elements.find((e) => e.source === ackNode.id && e.target === 'dg_hub_api');
    assert.ok(ackToApi, 'Ack node must link directly into dg_hub_api');

    // Subsequent reply messages must be bound to editId: 'dg_main_msg_id'
    for (const msgId of ['dg_hub_msg', 'dg_init_doors_msg']) {
      const m = fixed.elements.find((e) => e.id === msgId);
      assert.deepEqual(m.data.data.target, { editId: 'dg_main_msg_id' });
      assert.equal(m.data.data.action_id, 'dg_main_msg_id');
      assert.equal(m.data.data.editId, undefined);
    }

    // Idempotent on repeat call
    const fixedRepeat = transformCommandTreeForSpeedSweep('dungeon', fixed.elements, 'slash');
    assert.equal(fixedRepeat.changed, false);

    // 10B. Already has ack -> ensureDungeonImmediateAck returns changed: false
    const withAckTree = makeDungeonTree({ withInitialAck: true });
    const directAckCheck = ensureDungeonImmediateAck(withAckTree);
    assert.equal(directAckCheck.changed, false);

    // 10C. Basic embed /dungeon without anchor -> inserts basic embed ack and binds reply editId
    const basicDungeon = [
      { id: 'root', type: 'root', position: { x: 0, y: 0 }, data: { title: 'dungeon', data: { command_type: 'slash', validated: true } } },
      { id: 'dg_api', type: 'action', position: { x: 0, y: 120 }, data: { data: { type: 'api_action', name: 'dg_hub', validated: true, request_options: { method: 'GET', url: 'https://api.thodong.com/api/dungeon/hub/{user_id}' } } } },
      { id: 'dg_reply', type: 'action', position: { x: 0, y: 260 }, data: { data: { type: 'advanced_message', useComponentsV2: false, ephemeral: false, target: { reply: true }, validated: true, message: { content: '', embeds: [{ title: 'Dungeon' }] } } } },
      { id: 'e1', source: 'root', target: 'dg_api', type: 'custom' },
      { id: 'e2', source: 'dg_api', target: 'dg_reply', type: 'custom' },
    ];
    const basicFixed = transformCommandTreeForSpeedSweep('dungeon', basicDungeon, 'slash');
    assert.equal(basicFixed.changed, true);
    assertNoDanglingEdgesOrOrphans(basicFixed.elements);
    assert.deepEqual(validateGraph(basicFixed.elements), []);
    const basicAck = basicFixed.elements.find((e) => e.id === 'dg_ack_msg');
    assert.equal(basicAck.data.data.useComponentsV2, false);
    assert.equal(basicAck.data.data.editId, 'dg_main_msg_id');
    const basicReply = basicFixed.elements.find((e) => e.id === 'dg_reply');
    assert.deepEqual(basicReply.data.data.target, { editId: 'dg_main_msg_id' });
    assert.equal(basicReply.data.data.action_id, 'dg_main_msg_id');
  });

  it('16. transformCommandTreeForSpeedSweep("dungeon", ...) converts V1 dg_ack_gate_msg (embed + button) to Components V2 when /dungeon uses V2', () => {
    const els = makeDungeonTree({ withInitialAck: false });
    els.push(
      { id: 'dg_b_gate', type: 'conditionChild', position: { x: 450, y: 460 }, data: { data: { type: 'equal_to', comparison_value: 'gate', validated: true } } },
      {
        id: 'dg_ack_gate_msg',
        type: 'action',
        position: { x: 450, y: 600 },
        data: {
          node_options: { title: 'Send or Edit a Message', isActionBlock: false },
          data: {
            type: 'advanced_message',
            useComponentsV2: false,
            ephemeral: false,
            target: { reply: true },
            validated: true,
            message: {
              content: '',
              embeds: [{
                title: 'Bí Cảnh — Tầng 1',
                description: 'Chọn cánh cửa phía trước',
                color: '#8b5cf6',
                image: { url: 'https://api.thodong.com/assets/gate.webp' },
              }],
            },
          },
        },
      },
      {
        id: 'dg_btn_gate',
        type: 'advMessageButton',
        position: { x: 450, y: 740 },
        data: {
          node_options: { title: 'Button' },
          data: { type: 'button', label: 'Mở Cửa 1', custom_id: 'dg_open_0', style: 1, row: '1', weight: 1, validated: true },
        },
      },
      { id: 'e_cnd_gate', source: 'dg_init_state', target: 'dg_b_gate', type: 'step' },
      { id: 'e_gate_msg', source: 'dg_b_gate', target: 'dg_ack_gate_msg', type: 'custom' },
      { id: 'e_gate_btn', source: 'dg_ack_gate_msg', target: 'dg_btn_gate', sourceHandle: 'components_source', type: 'custom' },
    );

    const res = transformCommandTreeForSpeedSweep('dungeon', els, 'slash');
    assert.equal(res.changed, true);
    assertNoDanglingEdgesOrOrphans(res.elements);
    assert.deepEqual(validateGraph(res.elements), []);

    const gateMsg = res.elements.find((e) => e.id === 'dg_ack_gate_msg');
    assert.ok(gateMsg, 'dg_ack_gate_msg must exist');
    assert.equal(gateMsg.data.data.useComponentsV2, true, 'V1 dg_ack_gate_msg must be converted to Components V2');
    assert.deepEqual(gateMsg.data.data.target, { editId: 'dg_main_msg_id' });
    assert.equal(gateMsg.data.data.action_id, 'dg_main_msg_id');
    assert.equal(gateMsg.data.data.componentsV2Data?.version, 2);
    const v2Comps = gateMsg.data.data.componentsV2Data?.components || [];
    assert.ok(v2Comps.some((c) => c.type === 'text' && String(c.data?.content || '').includes('Bí Cảnh')));
    assert.ok(v2Comps.some((c) => c.type === 'media_gallery' && c.data?.items?.[0]?.url === 'https://api.thodong.com/assets/gate.webp'));
    assert.ok(v2Comps.some((c) => c.type === 'button' && c.data?.data?.custom_id === 'dg_open_0'));

    const idempotent = transformCommandTreeForSpeedSweep('dungeon', res.elements, 'slash');
    assert.equal(idempotent.changed, false);
  });
});
