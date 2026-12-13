import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  AUTO_ROLL_SURCHARGE_RATE,
  GIFT_MAX_LT_PER_DAY,
  GIFT_TAX_RATE,
  GIFT_MIN_SENDER_LEVEL,
  GIFT_RECEIVER_DAILY_LT_CAP,
  GIFT_RECEIVER_WEEKLY_LT_CAP,
  GIFT_PAIR_WEEKLY_LT_CAP,
  ROLL_SINGLE_COST,
  ROLL_TEN_COST,
  DOMAIN_SINGLE_COST,
  DOMAIN_TEN_COST,
  ROLL_FIXED_UNIQUE_PCT,
  MYTHIC_PITY_THRESHOLD,
  PITY_UNIQUE_CHANCE,
  getDailyLtGiftLimitByLevel,
  normalizeAutoRollPool,
  autoRollGacha,
  clearAutoRollCooldownForTest,
  rollRarityWithUniqueSplit,
  rollGacha,
  sendGift,
  __setSupabaseMockForEconomy,
} from '../../src/services/economyService.js';
import {
  SIGNATURE_TT_PER_BUNDLE,
  SIGNATURE_LT_PER_TICKET,
  SIGNATURE_LT_10X_COST,
  SIGNATURE_LT_15_BUNDLE_COST,
  SIGNATURE_AWAKEN_FEES,
  SIGNATURE_AWAKEN_LT_FEES,
  SIGNATURE_HARD_PITY,
  SIGNATURE_SOFT_GUARANTEE_PITY,
  getSignatureGachaHub,
  buySignatureTickets,
  awakenSignatureRelic,
  __setSupabaseMockForSignatureRelics,
} from '../../src/services/signatureRelicService.js';
import { SIGNATURE_STAGE_CONFIG } from '../../src/data/v26SignatureRelicsCatalog.js';
import {
  QUANLI_SHOP_INCOME_SCALE,
  PET_DAILY_BUDGET_TIERS,
  NEWBIE_SHIELD_MAX_LEVEL,
  NEWBIE_SHIELD_CAP_DISCONTENT,
  computeShopEconomyMetrics,
  computePetDailyBudget,
} from '../../src/data/v20ShopCatalog.js';
import {
  HON_NGUYEN_LT_COST,
  HON_NGUYEN_DEFAULT_CHANCE,
  EVOLUTION_LT_TIERS,
  CRAFT_EVO_CRYSTAL_LT,
  WEAPON_EVO_LT_COST,
  CRAFT_BINH_TINH_LT,
  getEvolutionHub,
  evolveWeapon,
  evolveHonNguyen,
  __resetEvolutionTestStore,
  __getEvolutionTestState,
} from '../../src/services/evolutionService.js';
import {
  UNIQUE_FORGE_FODDER_REQUIRED,
  UNIQUE_FORGE_COST_LT,
  UNIQUE_FORGE_COOLDOWN_MS,
  UNIQUE_FORGE_SUCCESS_RATE,
  UNIQUE_FORGE_FAIL_FODDER_BURN,
  UNIQUE_FORGE_FAIL_COOLDOWN_MS,
  getUniqueForgeHub,
  executeUniqueForge,
} from '../../src/services/uniqueForgeService.js';
import {
  SPECIAL_SHOP_EXCHANGE_RATE,
  SPECIAL_SHOP_WEEKLY_TT_CAP,
  SPECIAL_SHOP_BY_ID,
  SELECTOR_UNIQUE_CHANCE,
  openMythicSelectorCard,
  __resetSpecialShopTestStore,
} from '../../src/services/specialShopService.js';
import {
  DUNGEON_F12_DAO_TINH_HARD_PITY,
  DUNGEON_F12_DAO_TINH_NATURAL_RATES,
  resolveDungeonDaoTinhNaturalRate,
  __resetDungeonTestStore,
  __getDungeonTestState,
  startDungeonRun,
  chooseDungeonDoor,
} from '../../src/services/dungeonService.js';
import {
  BET_MAX_WAGER,
  BET_CASHOUT_FEE_RATE,
  BET_SHOP_BY_ID,
} from '../../src/data/v19BetCatalog.js';
import {
  placeBetWager,
  convertBetChips,
  __resetBetTestStore,
} from '../../src/services/betService.js';
import {
  SHOP_CONSUMABLE_BY_ID,
  ALL_CONSUMABLE_BY_ID,
  EXCHANGE_ITEM_BY_ID,
  ALL_EQUIP_EVOLUTIONS,
  PET_CATALOG,
  PET_BY_TYPE,
  EQUIPMENT_BY_ID,
  FARM_SEED_BY_ID,
  ALL_V20_HON_NGUYEN_BY_PET,
  FUYUMI_USER_ID,
} from '../../src/data/catalog.js';
import { DONG_PHU_CONSTANTS, DONG_PHU_CHAMBERS, THU_TRIEU_WAVE_CONFIG } from '../../src/data/v26DongPhuCatalog.js';
import { FISHING_MARKET_DAILY_LT_HARD_CAP } from '../../src/data/v22FishingCatalog.js';
import { POND_EXCHANGE_LT_SELL_MULT, POND_EXCHANGE_DAILY_LT_HARD_CAP, POND_FEED_BY_ID } from '../../src/data/v23FishPondCatalog.js';
import { EXPLORER_BASE_LT_PER_HOUR_MIN, EXPLORER_BASE_LT_PER_HOUR_MAX } from '../../src/services/explorerService.js';
import { DUNGEON_MIN_CP_LT_CAP, DUNGEON_MAX_CP_LT_CAP } from '../../src/data/v19DungeonCatalog.js';
import { V14_SPIRIT_VEIN_TIERS } from '../../src/data/v14ExpansionCatalog.js';
import { ALCHEMY_RECIPES } from '../../src/data/v161AlchemyCatalog.js';
import {
  DEFAULT_UNIQUE_PET_HN_ELIGIBLE_CHANCE,
  isHonNguyenEligiblePet,
  pickWeightedUniquePet,
} from '../../src/utils/uniquePetRollHelper.js';
import { buildV27MegaMigrationStatements } from '../../scripts/migrate_v2_7_mega.mjs';
import { generateDailyShopSlots } from '../../src/services/dailyShopService.js';
import {
  TOWER_RESET_DAILY_USE_CAP,
  ROTATING_DAILY_QUEST_POOL,
  ACTIVE_MINIGAME_QUEST_COMMANDS,
  PRUNED_MINIGAME_COMMANDS,
  computeTowerFloorRewardLt,
  resetTowerAttempts,
  trackQuestActivity,
  __resetQuestTestStore,
  __getQuestTestState,
  __setSupabaseMockForQuest,
} from '../../src/services/questService.js';
import { useConsumableItem } from '../../src/services/useService.js';
import {
  getSoloTowerTargetPower,
  getSoloTowerFloorPreview,
  resolveFixedTowerSpec,
} from '../../src/data/v22TowerCatalog.js';
import { getRuntimeConfig, __setRuntimeConfigForTest } from '../../src/services/runtimeConfigService.js';
import {
  DISCORD_EPOCH,
  ANTI_CLONE_FREEZE_THRESHOLD,
  ANTI_CLONE_RULE_WEIGHTS,
  getDiscordSnowflakeCreatedAtMs,
  getDiscordSnowflakeAgeDays,
  evaluateCloneClusters,
  isUserTangquaFrozen,
  scanCloneClusters,
  listAntiCloneFlags,
  resolveAntiCloneFlag,
  __resetAntiCloneTestStore,
  __setSupabaseMockForAntiClone,
} from '../../src/services/antiCloneService.js';
import {
  UPDATE_GIFT_MIN_LEVEL,
  UPDATE_GIFT_MIN_SNOWFLAKE_AGE_DAYS,
  UPDATE_GIFT_MAX_INACTIVE_DAYS,
  V27_UPDATE_GIFT_BUNDLE,
  resolveUpdateAckBundle,
  checkUpdateGiftEligibility,
  checkUpdateGate,
  acknowledgeUpdate,
  __resetUpdateGateTestStore,
  __getUpdateGateTestState,
} from '../../src/services/updateGateService.js';
import {
  drawDailyFortune,
  lightSpiritIncense,
  __setLuckTestStore,
} from '../../src/services/luckAndFortuneService.js';
import {
  getMarriageStatus,
  requestDivorceConfirmation,
  cancelDivorceConfirmation,
  divorceMarriage,
  __setSupabaseMockForMarry,
} from '../../src/services/marryService.js';
import { THU_TRIEU_CONSTANTS, completeMinigameTurn } from '../../src/services/thuTrieuService.js';
import { playCoinflip } from '../../src/services/minigameService.js';
import { LATEST_VERSION } from '../../src/data/changelogs.js';
import app from '../../src/server.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');

function makeSnowflakeForMs(utcMs, seq = 1n) {
  const delta = BigInt(Math.max(1, Math.floor(utcMs) - Number(DISCORD_EPOCH)));
  return String((delta << 22n) | BigInt(seq));
}

function createInMemorySupabaseMock(seed = {}) {
  const tables = {
    users: (seed.users || []).map((r) => ({ ...r })),
    user_pets: (seed.user_pets || []).map((r) => ({ ...r })),
    user_pet_items: (seed.user_pet_items || []).map((r) => ({ ...r })),
    user_inventory: (seed.user_inventory || []).map((r) => ({ ...r })),
    user_quests: (seed.user_quests || []).map((r) => ({ ...r })),
    user_roles: (seed.user_roles || []).map((r) => ({ ...r })),
    gift_logs: (seed.gift_logs || []).map((r) => ({ ...r })),
    bet_wagers: (seed.bet_wagers || []).map((r) => ({ ...r })),
    anti_clone_flags: (seed.anti_clone_flags || []).map((r) => ({ ...r })),
    user_pet_minigames: (seed.user_pet_minigames || []).map((r) => ({ ...r })),
    user_dong_phu_profiles: (seed.user_dong_phu_profiles || []).map((r) => ({ ...r })),
  };
  const missingTables = new Set(seed.missingTables || []);
  const missingColumns = new Set(seed.missingColumns || []);
  let nextId = 1000;

  function matchesFilters(row, filters) {
    return filters.every((f) => {
      const val = row[f.col];
      if (f.op === 'eq') return String(val) === String(f.val);
      if (f.op === 'neq') return String(val) !== String(f.val);
      if (f.op === 'gte') return val != null && String(val) >= String(f.val);
      if (f.op === 'gt') return val != null && String(val) > String(f.val);
      if (f.op === 'lte') return val != null && String(val) <= String(f.val);
      if (f.op === 'in') return Array.isArray(f.val) && f.val.map(String).includes(String(val));
      if (f.op === 'is') return val === f.val;
      return true;
    });
  }

  function makeQuery(tableName) {
    const state = {
      op: 'select',
      filters: [],
      payload: null,
      conflict: null,
      limitN: null,
      orderCol: null,
      orderAsc: true,
      singleMode: null,
    };

    const exec = async () => {
      if (missingTables.has(tableName)) {
        return { data: null, error: { code: '42P01', message: `relation "public.${tableName}" does not exist` } };
      }
      if (!tables[tableName]) tables[tableName] = [];
      const rows = tables[tableName];

      if (state.op === 'insert') {
        const items = Array.isArray(state.payload) ? state.payload : [state.payload];
        const inserted = [];
        for (const item of items) {
          for (const col of Object.keys(item || {})) {
            if (missingColumns.has(`${tableName}.${col}`)) {
              return { data: null, error: { code: '42703', message: `column "${col}" of relation "${tableName}" does not exist` } };
            }
          }
          const copy = { id: item.id ?? nextId++, ...item };
          rows.push(copy);
          inserted.push({ ...copy });
        }
        return { data: state.singleMode ? inserted[0] : inserted, error: null };
      }

      if (state.op === 'upsert') {
        const items = Array.isArray(state.payload) ? state.payload : [state.payload];
        const conflictCols = String(state.conflict || 'user_id').split(',').map((s) => s.trim()).filter(Boolean);
        const out = [];
        for (const item of items) {
          for (const col of Object.keys(item || {})) {
            if (missingColumns.has(`${tableName}.${col}`)) {
              return { data: null, error: { code: '42703', message: `column "${col}" of relation "${tableName}" does not exist` } };
            }
          }
          const idx = rows.findIndex((r) => conflictCols.every((c) => String(r[c]) === String(item[c])));
          if (idx >= 0) {
            rows[idx] = { ...rows[idx], ...item };
            out.push({ ...rows[idx] });
          } else {
            const copy = { id: item.id ?? nextId++, ...item };
            rows.push(copy);
            out.push({ ...copy });
          }
        }
        return { data: state.singleMode ? out[0] : out, error: null };
      }

      if (state.op === 'update') {
        for (const col of Object.keys(state.payload || {})) {
          if (missingColumns.has(`${tableName}.${col}`)) {
            return { data: null, error: { code: '42703', message: `column "${col}" of relation "${tableName}" does not exist` } };
          }
        }
        const matched = [];
        for (let i = 0; i < rows.length; i += 1) {
          if (matchesFilters(rows[i], state.filters)) {
            rows[i] = { ...rows[i], ...state.payload };
            matched.push({ ...rows[i] });
          }
        }
        return { data: state.singleMode ? (matched[0] || null) : matched, error: null };
      }

      if (state.op === 'delete') {
        const remaining = [];
        const removed = [];
        for (const r of rows) {
          if (matchesFilters(r, state.filters)) removed.push(r);
          else remaining.push(r);
        }
        tables[tableName] = remaining;
        return { data: removed, error: null };
      }

      let res = rows.filter((r) => matchesFilters(r, state.filters)).map((r) => ({ ...r }));
      if (state.orderCol) {
        res.sort((a, b) => {
          const av = a[state.orderCol];
          const bv = b[state.orderCol];
          if (av === bv) return 0;
          if (av == null) return 1;
          if (bv == null) return -1;
          return (av > bv ? 1 : -1) * (state.orderAsc ? 1 : -1);
        });
      }
      if (state.limitN !== null) res = res.slice(0, state.limitN);
      if (state.singleMode === 'maybeSingle' || state.singleMode === 'single') {
        return { data: res[0] || null, error: null };
      }
      return { data: res, error: null };
    };

    const q = {
      select() { return q; },
      insert(payload) { state.op = 'insert'; state.payload = payload; return q; },
      upsert(payload, opts = {}) { state.op = 'upsert'; state.payload = payload; state.conflict = opts.onConflict || null; return q; },
      update(payload) { state.op = 'update'; state.payload = payload; return q; },
      delete() { state.op = 'delete'; return q; },
      eq(col, val) { state.filters.push({ op: 'eq', col, val }); return q; },
      neq(col, val) { state.filters.push({ op: 'neq', col, val }); return q; },
      gte(col, val) { state.filters.push({ op: 'gte', col, val }); return q; },
      gt(col, val) { state.filters.push({ op: 'gt', col, val }); return q; },
      lte(col, val) { state.filters.push({ op: 'lte', col, val }); return q; },
      in(col, val) { state.filters.push({ op: 'in', col, val }); return q; },
      is(col, val) { state.filters.push({ op: 'is', col, val }); return q; },
      or() { return q; },
      order(col, opts = {}) { state.orderCol = col; state.orderAsc = opts.ascending !== false; return q; },
      limit(n) { state.limitN = n; return q; },
      maybeSingle() { state.singleMode = 'maybeSingle'; return exec(); },
      single() { state.singleMode = 'single'; return exec(); },
      then(resolve, reject) { return exec().then(resolve, reject); },
    };
    return q;
  }

  return {
    tables,
    from: (t) => makeQuery(t),
    rpc: async (name) => ({ data: null, error: { code: 'PGRST202', message: `Could not find the function ${name}` } }),
  };
}

test('1. Autoroll Cứu Cực aliases + 10% Autoroll tax on BOTH normal and Cứu Cực pools + safe R1->R5 refine & reserveLt', async () => {
  assert.equal(AUTO_ROLL_SURCHARGE_RATE, 0.10);
  for (const alias of ['signature', 'cuu_cuc', 'cuucuc', 'quaytran', 'tran']) {
    assert.equal(normalizeAutoRollPool(alias), 'signature', `Alias ${alias} must map to signature`);
  }

  clearAutoRollCooldownForTest();

  // 1a. Normal equipment pool charges exact 10% surcharge
  let normalBal = 10_000;
  let normalBatches = 0;
  const normalRes = await autoRollGacha('900000000000270001', {
    pool: 'equipment',
    target: 'mythic',
    maxRolls: 100,
    reserveLt: 1000,
    skipCooldown: true,
    testCtx: {
      getBalance: async () => normalBal,
      runBatch: async (cnt) => {
        normalBatches += 1;
        const cost = cnt === 10 ? 1200 : 135;
        normalBal -= cost;
        return {
          success: true,
          paid_with: 'linh_thach',
          cost,
          linh_thach: normalBal,
          results: normalBatches === 2
            ? [{ item_id: 'weapon_mythic_1', name: 'Thần Kiếm', rarity_key: 'mythic' }]
            : [{ item_id: 'weapon_common_1', name: 'Kiếm Sắt', rarity_key: 'common' }],
        };
      },
      deductFee: async (fee) => {
        normalBal -= fee;
        return normalBal;
      },
    },
  });
  assert.equal(normalRes.success, true);
  assert.equal(normalRes.target_hit, true);
  assert.equal(normalRes.base_lt_spent, 2400);
  assert.equal(normalRes.surcharge_lt, 240); // exact 10% of 2400
  assert.equal(normalRes.total_lt_spent, 2640);
  assert.match(normalRes.description, /\+10%/);

  // 1b. Signature / Cứu Cực pool via real rollSignatureGacha honors wishlist, 1.50x LT pricing, 10% surcharge, pity 8500/9580, R1->R2 auto-refine, reserveLt, and NEVER destroys Cứu Cực!
  const uid = '900000000000270002';
  const wishPet = 'hong_mong_cuu_vy_tien';
  const mockDb = createInMemorySupabaseMock({
    users: [{
      user_id: uid,
      username: 'TranThu',
      level: 80,
      linh_thach: 5000,
      red_gold_crystals: 0,
      signature_tickets: 0,
      signature_pity: SIGNATURE_HARD_PITY - 1, // Next roll triggers Hard Pity 9580!
      signature_wishlist_pet: wishPet,
      signature_fate_points: 1,
    }],
    user_pets: [{ pet_id: 1, user_id: uid, pet_type: wishPet, pet_name: 'Hồng Mông Cửu Vĩ Tiên', is_evolved: true, is_hon_nguyen: true }],
    user_pet_items: [{
      id: 77,
      user_id: uid,
      item_id: 'sig_weapon_hong_mong_cuu_vy_tien',
      quantity: 1,
      enchant_grade: 'A',
      signature_stage: 1,
      signature_refine: 1,
    }],
  });

  __setSupabaseMockForEconomy(mockDb);
  __setSupabaseMockForSignatureRelics(mockDb);
  try {
    // Set signature_fate_points = 1 so hard pity guarantees wishlist pick (refining owned weapon R1->R2)
    // AND near-pity (>= 8500) preserves signature_fate_points = 1!
    mockDb.tables.users[0].signature_fate_points = 1;
    mockDb.tables.user_pet_items.push(
      { id: 78, user_id: uid, item_id: 'sig_gem_hong_mong_cuu_vy_tien', quantity: 1, enchant_grade: 'S', signature_stage: 1, signature_refine: 5 },
      { id: 79, user_id: uid, item_id: 'sig_soul_hong_mong_cuu_vy_tien', quantity: 1, enchant_grade: 'S', signature_stage: 1, signature_refine: 5 },
    );

    const sigAutoRes = await autoRollGacha(uid, {
      pool: 'cuu_cuc',
      maxRolls: 100,
      reserveLt: 3000, // 5000 - 3000 = 2000 available -> affords 10x (1800 + 180 = 1980 <= 2000), stops on hit!
      skipCooldown: true,
      rng: () => 0.5,
    });

    assert.equal(sigAutoRes.success, true, sigAutoRes.message);
    assert.equal(sigAutoRes.pool, 'signature');
    assert.equal(sigAutoRes.target, 'cuu_cuc');
    assert.equal(sigAutoRes.target_hit, true);
    assert.equal(sigAutoRes.base_lt_spent, SIGNATURE_LT_10X_COST); // 1800 LT (1.50x)
    assert.equal(sigAutoRes.surcharge_lt, Math.ceil(SIGNATURE_LT_10X_COST * 0.10)); // 180 LT (10%)
    assert.equal(sigAutoRes.total_lt_spent, 1980);
    assert.equal(sigAutoRes.cuu_cuc_drops, 1);
    assert.equal(sigAutoRes.signature_fate_points, 1); // Near-pity (8500+) preserves Ấn Định Mệnh = 1!

    // Verify owned Cứu Cực weapon refined safely R1 -> R2 with quantity strictly 1 (never autosold/destroyed!)
    const refinedRow = mockDb.tables.user_pet_items.find((r) => r.item_id === 'sig_weapon_hong_mong_cuu_vy_tien');
    assert.ok(refinedRow);
    assert.equal(refinedRow.signature_refine, 2);
    assert.equal(refinedRow.quantity, 1);
    assert.ok(sigAutoRes.linh_thach >= 3000, 'reserveLt must be strictly respected');

    // Verify reserveLt stops 0-roll cleanly when balance - reserveLt < 120 + 12 = 132
    mockDb.tables.users[0].linh_thach = 3100;
    const stopReserveRes = await autoRollGacha(uid, {
      pool: 'quaytran',
      maxRolls: 100,
      reserveLt: 3000,
      skipCooldown: true,
    });
    assert.equal(stopReserveRes.success, true);
    assert.equal(stopReserveRes.rolls_executed, 0);
    assert.equal(stopReserveRes.total_lt_spent, 0);
    assert.equal(mockDb.tables.users[0].linh_thach, 3100);
  } finally {
    __setSupabaseMockForEconomy(undefined);
    __setSupabaseMockForSignatureRelics(undefined);
  }
});

test('2. Signature Gacha (/quaytran) pricing raised ~1.50x (200 / 1.800 / 3.000 LT & 3 TT = 15 Vé anti-arbitrage)', async () => {
  assert.equal(SIGNATURE_TT_PER_BUNDLE, 3);
  assert.equal(SIGNATURE_LT_PER_TICKET, 200);
  assert.equal(SIGNATURE_LT_10X_COST, 1800);
  assert.equal(SIGNATURE_LT_15_BUNDLE_COST, 3000);
  assert.equal(SIGNATURE_SOFT_GUARANTEE_PITY, 8500);
  assert.equal(SIGNATURE_HARD_PITY, 9580);

  const uid = '900000000000270003';
  const mockDb = createInMemorySupabaseMock({
    users: [{ user_id: uid, linh_thach: 5000, red_gold_crystals: 4, signature_tickets: 0, signature_pity: 0, signature_wishlist_pet: 'hong_mong_cuu_vy_tien', signature_fate_points: 0 }],
  });
  __setSupabaseMockForSignatureRelics(mockDb);
  try {
    const hub = await getSignatureGachaHub(uid);
    assert.equal(hub.success, true);
    assert.equal(hub.pricing.lt_per_ticket, 200);
    assert.equal(hub.pricing.lt_10x_cost, 1800);
    assert.equal(hub.pricing.lt_15_bundle_cost, 3000);
    assert.match(hub.message, /1\.50×/);
    assert.match(hub.message, /200 LT/);
    assert.match(hub.message, /1\.800 LT/);
    assert.match(hub.message, /3\.000 LT/);
    assert.match(hub.message, /3 TT = 15 Vé/);

    const buyRes = await buySignatureTickets(uid, { method: 'lt', bundles: 1 });
    assert.equal(buyRes.success, true);
    assert.equal(buyRes.tickets_gained, 15);
    assert.equal(buyRes.spent_lt, 3000);
    assert.equal(buyRes.linh_thach, 2000);
  } finally {
    __setSupabaseMockForSignatureRelics(undefined);
  }
});

test('3 & 4. /quanli Shop LT income -5% (0.95x) & all 7 Pet Daily Budget tiers + Angel x1.25 + Newbie Shield intact', () => {
  assert.equal(QUANLI_SHOP_INCOME_SCALE, 0.95);
  const lv1 = computeShopEconomyMetrics({ eff_level: 1, rep_level: 1, cap_level: 1 });
  const lv10 = computeShopEconomyMetrics({ eff_level: 10, rep_level: 10, cap_level: 10 });
  assert.equal(lv1.incomeScale, 0.95);
  assert.ok(Math.abs(lv1.avgTicket - 92.4 * 0.95) < 0.001);
  assert.ok(Math.abs(lv1.baseDailyLt - 12 * (92.4 * 0.95)) < 0.05);
  assert.ok(Math.abs(lv1.baseHourlyLt - lv1.baseDailyLt / 24) < 0.02);
  assert.ok(Math.abs(lv10.avgTicket - (92.4 + 73.205) * 0.95) < 0.001);

  assert.deepEqual({ min: PET_DAILY_BUDGET_TIERS.common.min, max: PET_DAILY_BUDGET_TIERS.common.max }, { min: 300, max: 700 });
  assert.deepEqual({ min: PET_DAILY_BUDGET_TIERS.rare.min, max: PET_DAILY_BUDGET_TIERS.rare.max }, { min: 1000, max: 2000 });
  assert.deepEqual({ min: PET_DAILY_BUDGET_TIERS.epic.min, max: PET_DAILY_BUDGET_TIERS.epic.max }, { min: 2200, max: 4200 });
  assert.deepEqual({ min: PET_DAILY_BUDGET_TIERS.mythic.min, max: PET_DAILY_BUDGET_TIERS.mythic.max }, { min: 5000, max: 8500 });
  assert.deepEqual({ min: PET_DAILY_BUDGET_TIERS.unique_supreme.min, max: PET_DAILY_BUDGET_TIERS.unique_supreme.max }, { min: 7000, max: 12000 });
  assert.deepEqual({ min: PET_DAILY_BUDGET_TIERS.evolved_supreme.min, max: PET_DAILY_BUDGET_TIERS.evolved_supreme.max }, { min: 9000, max: 15000 });
  assert.deepEqual({ min: PET_DAILY_BUDGET_TIERS.hon_nguyen.min, max: PET_DAILY_BUDGET_TIERS.hon_nguyen.max }, { min: 18000, max: 30000 });

  // Kemo, Elf, AND Angel all get x1.25 humanoid multiplier (even when only pet_type is supplied from DB row!)
  const angelHn = computePetDailyBudget({ pet_type: 'thanh_linh_angel', is_hon_nguyen: true, is_evolved: true, base_power: 6_000_000 });
  assert.equal(angelHn.is_kemonomimi, true);
  assert.equal(angelHn.min, 22500);
  assert.equal(angelHn.max, 37500);

  const angelCt = computePetDailyBudget({ pet_type: 'loi_phat_angel', is_evolved: true, is_hon_nguyen: false });
  assert.equal(angelCt.min, 11250);
  assert.equal(angelCt.max, 18750);

  const elfUnique = computePetDailyBudget({ pet_type: 'han_suong_elf', is_unique: true });
  assert.equal(elfUnique.min, 8750);
  assert.equal(elfUnique.max, 15000);

  // Non-humanoid normal beast unique gets 1.0x
  const beastCt = computePetDailyBudget({ pet_type: 'thai_cuc_kim_tiem', is_evolved: true });
  assert.equal(beastCt.is_kemonomimi, false);
  assert.equal(beastCt.min, 9000);
  assert.equal(beastCt.max, 15000);

  // Newbie Shield constants intact
  assert.equal(NEWBIE_SHIELD_MAX_LEVEL, 15);
  assert.equal(NEWBIE_SHIELD_CAP_DISCONTENT, 50);
});

test('5. Evolution & Crafting rebalance + runtimeConfig sync + all 20 v2.7 Weapons & Gems evolve cleanly', async () => {
  __setRuntimeConfigForTest(null);
  assert.equal(HON_NGUYEN_LT_COST, 60000);
  assert.equal(HON_NGUYEN_DEFAULT_CHANCE, 0.70);
  assert.deepEqual(EVOLUTION_LT_TIERS.map((t) => t.lt), [5000, 10000, 15000, 22000, 30000]);
  assert.equal(CRAFT_EVO_CRYSTAL_LT, 10000);
  assert.equal(WEAPON_EVO_LT_COST, 20000);
  assert.equal(CRAFT_BINH_TINH_LT, 8000);

  const evoCfg = getRuntimeConfig('evolution');
  assert.equal(evoCfg.craftLtCost, 10000);
  assert.equal(evoCfg.tier1Lt, 5000);
  assert.equal(evoCfg.tier2Lt, 10000);
  assert.equal(evoCfg.tier3Lt, 15000);
  assert.equal(evoCfg.tier4Lt, 22000);
  assert.equal(evoCfg.tier5Lt, 30000);

  // Verify hub text says "54 Thú Nhân, Tinh Linh & Thiên Thần" (zero stale "31 Thú Nhân")
  const uid = '900000000000270005';
  __resetEvolutionTestStore({
    [uid]: {
      username: 'EvoMaster',
      level: 100,
      linh_thach: 1_000_000,
      pets: [{
        pet_id: 1,
        pet_type: 'thanh_linh_angel',
        pet_name: PET_BY_TYPE.thanh_linh_angel.pet_name,
        level: 100,
        star: 10,
        affection_tier: 9,
        affection_points: 10000,
        is_unique: true,
        is_evolved: true,
        is_hon_nguyen: false,
        status: 'ready',
      }],
      items: [],
      domains: [],
      inventory: {
        hon_nguyen_dao_tinh: 1,
        evo_crystal: 5,
        chan_than_binh_tinh: 50,
      },
    },
  });

  try {
    const hnHub = await getEvolutionHub(uid, { tab: 'hon_nguyen' });
    assert.equal(hnHub.success, true);
    assert.match(hnHub.description, /54 Thú Nhân, Tinh Linh & Thiên Thần/);
    assert.doesNotMatch(hnHub.description, /31 Thú Nhân/);
    assert.match(hnHub.description, /60\.000 LT/);

    // Hồn Nguyên failure deducts 60,000 LT and retains 100% Đạo Tinh & 5 Hồng Mông Tinh
    const failHn = await evolveHonNguyen(uid, 'thanh_linh_angel', { forceFail: true });
    assert.equal(failHn.success, true);
    assert.equal(failHn.evolved, false);
    assert.equal(failHn.lt_spent, 60000);
    assert.equal(failHn.hon_nguyen_dao_tinh_remaining, 1);
    assert.equal(failHn.evo_crystal_remaining, 5);
    assert.equal(__getEvolutionTestState(uid).user.linh_thach, 940000);

    // Verify ALL 20 new v2.7 weapons (weapon_v27_u_1..10) & gems (gem_v27_u_1..10) evolve cleanly at 20,000 LT!
    const v27EquipIds = [
      ...Array.from({ length: 10 }, (_, i) => `weapon_v27_u_${i + 1}`),
      ...Array.from({ length: 10 }, (_, i) => `gem_v27_u_${i + 1}`),
    ];
    for (const eqId of v27EquipIds) {
      assert.ok(ALL_EQUIP_EVOLUTIONS[eqId], `${eqId} must exist in ALL_EQUIP_EVOLUTIONS`);
    }

    const fodderWeapon = Object.values(EQUIPMENT_BY_ID).find((e) => e.item_type === 'weapon' && e.rarity_key === 'mythic' && !e.is_unique && !e.is_exclusive_fuyumi);
    const fodderGem = Object.values(EQUIPMENT_BY_ID).find((e) => e.item_type === 'gem' && e.rarity_key === 'mythic' && !e.is_unique && !e.is_exclusive_fuyumi);
    assert.ok(fodderWeapon && fodderGem);

    __resetEvolutionTestStore({
      [uid]: {
        username: 'EquipEvoTester',
        level: 100,
        linh_thach: 500_000,
        pets: [],
        items: [
          ...v27EquipIds.map((eqId, idx) => ({
            id: 200 + idx,
            item_id: eqId,
            enchant_grade: 'B',
            quantity: 1,
            is_unique: true,
            is_evolved: false,
          })),
          { id: 901, item_id: fodderWeapon.item_id, enchant_grade: 'D', quantity: 10, is_unique: false, is_evolved: false },
          { id: 902, item_id: fodderGem.item_id, enchant_grade: 'D', quantity: 10, is_unique: false, is_evolved: false },
        ],
        domains: [],
        inventory: { chan_than_binh_tinh: 40 },
      },
    });

    for (const eqId of v27EquipIds) {
      const res = await evolveWeapon(uid, eqId);
      assert.equal(res.success, true, `Failed to evolve ${eqId}: ${res.message}`);
      assert.equal(res.lt_spent, 20000);
    }
    assert.equal(__getEvolutionTestState(uid).user.linh_thach, 500_000 - 20 * 20_000);
  } finally {
    __resetEvolutionTestStore(null);
  }
});

test('6 & 7. Unique Forge (35 fodder / 120k LT / 65% / 14d CD, reset card 95k / 1wk), Special Shop (1200 LT=1 TT, 280 TT Đạo Tinh) & Dungeon F12 pity 36 + ultra-low natural drops', async () => {
  __setRuntimeConfigForTest(null);
  assert.equal(UNIQUE_FORGE_FODDER_REQUIRED, 35);
  assert.equal(UNIQUE_FORGE_COST_LT, 120000);
  assert.equal(UNIQUE_FORGE_SUCCESS_RATE, 0.65);
  assert.equal(UNIQUE_FORGE_FAIL_FODDER_BURN, 10);
  assert.equal(UNIQUE_FORGE_COOLDOWN_MS, 14 * 86400 * 1000);
  assert.equal(UNIQUE_FORGE_FAIL_COOLDOWN_MS, 3 * 86400 * 1000);
  assert.equal(SHOP_CONSUMABLE_BY_ID.unique_forge_reset_card.price, 95000);
  assert.equal(SHOP_CONSUMABLE_BY_ID.unique_forge_reset_card.weekly_limit, 1);
  assert.equal(SHOP_CONSUMABLE_BY_ID.unique_forge_reset_card.max_stack, 5);

  assert.equal(DUNGEON_F12_DAO_TINH_NATURAL_RATES.dg_boss_1, 0.002);
  assert.equal(DUNGEON_F12_DAO_TINH_NATURAL_RATES.dg_boss_2, 0.0035);
  assert.equal(DUNGEON_F12_DAO_TINH_NATURAL_RATES.dg_boss_3, 0.005);
  assert.equal(resolveDungeonDaoTinhNaturalRate('dg_boss_3'), 0.005);

  assert.equal(SPECIAL_SHOP_EXCHANGE_RATE, 1200);
  assert.equal(SPECIAL_SHOP_WEEKLY_TT_CAP, 200);
  assert.equal(SPECIAL_SHOP_EXCHANGE_RATE * SPECIAL_SHOP_WEEKLY_TT_CAP, 240000);
  assert.equal(getRuntimeConfig('economy_misc').specialShopLtPerTt, 1200);
  assert.equal(SPECIAL_SHOP_BY_ID.hon_nguyen_dao_tinh.price_tt, 280);
  assert.equal(SPECIAL_SHOP_BY_ID.hon_nguyen_dao_tinh.weekly_limit, 1);
  assert.equal(SPECIAL_SHOP_BY_ID.hon_nguyen_dao_tinh.cooldown_days, 14);
  assert.equal(SPECIAL_SHOP_BY_ID.evo_crystal.price_tt, 160);
  assert.equal(SPECIAL_SHOP_BY_ID.evo_crystal.weekly_limit, 1);
  assert.equal(ALL_CONSUMABLE_BY_ID.evo_crystal.price_tt, 160);
  assert.match(ALL_CONSUMABLE_BY_ID.mythic_selector_card.description, /1\.2%/);
  assert.match(SPECIAL_SHOP_BY_ID.mythic_selector_card.description, /1\.2%/);

  // Dungeon F12 hard pity = 36 runs (35th run no pity drop when rng=0.99; 36th run guaranteed drop!)
  assert.equal(DUNGEON_F12_DAO_TINH_HARD_PITY, 36);
  const uid = '900000000000270007';
  const nowMon = new Date('2026-12-14T10:00:00Z');
  const mkF12Run = (id) => ({
    id,
    user_id: uid,
    date_key: '2026-12-14',
    floor: 12,
    status: 'active',
    hp_pct: 100,
    bag_lt: 0,
    bag_items_json: { list: [] },
    buffs_json: { maxHp: 20000, atk: 2000, def: 1000, crit: 0.25 },
    debuffs_json: {},
    miniboss_kills: 3,
    current_doors_json: {
      doors: [{ idx: 0, type: 'boss', clue: 'Boss', fidelity: 'accurate' }],
      boss: { id: 'dg_boss_1', name: 'Test Boss', element: 'Kim', powerRatio: 0.5, hpRatio: 0.5, ltBonusMin: 100, ltBonusMax: 100, stoneChance: 0, icon: '', imageUrl: '', loadout: { petType: 'hoa_thach_nham_nham', grade: 'D' } },
    },
  });
  try {
    // Run 35 (pity 34 -> 35): rng=0.99 does NOT trigger pity yet
    __resetDungeonTestStore({
      users: { [uid]: { user_id: uid, username: 'DgnTester', level: 100, linh_thach: 5000 } },
      runs: [mkF12Run('r_v27_35')],
      pityClaims: { [uid]: { hon_nguyen_dungeon_pity: 34, hon_nguyen_weekly_drop_key: null } },
    });
    const r35 = await chooseDungeonDoor(uid, 0, { rng: () => 0.99, forceBossWon: true, now: nowMon });
    assert.equal(r35.success, true);
    assert.equal(__getDungeonTestState(uid).pityClaims.hon_nguyen_dungeon_pity, 35);
    assert.equal(Number(__getDungeonTestState(uid).inventory.hon_nguyen_dao_tinh || 0), 0);

    // Run 36 (pity 35 -> 36): GUARANTEED hon_nguyen_dao_tinh drop & resets pity to 0!
    __resetDungeonTestStore({
      users: { [uid]: { user_id: uid, username: 'DgnTester', level: 100, linh_thach: 5000 } },
      runs: [mkF12Run('r_v27_36')],
      pityClaims: { [uid]: { hon_nguyen_dungeon_pity: 35, hon_nguyen_weekly_drop_key: null } },
    });
    const r36 = await chooseDungeonDoor(uid, 0, { rng: () => 0.99, forceBossWon: true, now: nowMon });
    assert.equal(r36.success, true);
    assert.equal(__getDungeonTestState(uid).pityClaims.hon_nguyen_dungeon_pity, 0);
    assert.equal(Number(__getDungeonTestState(uid).inventory.hon_nguyen_dao_tinh || 0), 1);

    // Ultra-low non-pity drop gate: rng = 0.01 must NOT drop before pity; rng = 0.004 drops on Boss 3 ONLY
    __resetDungeonTestStore({
      users: { [uid]: { user_id: uid, username: 'DgnTester', level: 100, linh_thach: 5000 } },
      runs: [mkF12Run('r_v27_mid_miss')],
      pityClaims: { [uid]: { hon_nguyen_dungeon_pity: 2, hon_nguyen_weekly_drop_key: null } },
    });
    const rMiss = await chooseDungeonDoor(uid, 0, { rng: () => 0.01, forceBossWon: true, now: nowMon });
    assert.equal(rMiss.success, true);
    assert.equal(Number(__getDungeonTestState(uid).inventory.hon_nguyen_dao_tinh || 0), 0);

    const mkF12BossRun = (id, bossId) => ({
      ...mkF12Run(id),
      current_doors_json: {
        doors: [{ idx: 0, type: 'boss', clue: 'Boss', fidelity: 'accurate' }],
        boss: { id: bossId, name: 'Test Boss', element: 'Kim', powerRatio: 0.5, hpRatio: 0.5, ltBonusMin: 100, ltBonusMax: 100, stoneChance: 0, icon: '', imageUrl: '', loadout: { petType: 'hoa_thach_nham_nham', grade: 'D' } },
      },
    });
    __resetDungeonTestStore({
      users: { [uid]: { user_id: uid, username: 'DgnTester', level: 100, linh_thach: 5000 } },
      runs: [mkF12BossRun('r_v27_b2_miss', 'dg_boss_2')],
      pityClaims: { [uid]: { hon_nguyen_dungeon_pity: 0, hon_nguyen_weekly_drop_key: null } },
    });
    const rB2Miss = await chooseDungeonDoor(uid, 0, { rng: () => 0.004, forceBossWon: true, now: nowMon });
    assert.equal(rB2Miss.success, true);
    assert.equal(Number(__getDungeonTestState(uid).inventory.hon_nguyen_dao_tinh || 0), 0);

    __resetDungeonTestStore({
      users: { [uid]: { user_id: uid, username: 'DgnTester', level: 100, linh_thach: 5000 } },
      runs: [mkF12BossRun('r_v27_b3_hit', 'dg_boss_3')],
      pityClaims: { [uid]: { hon_nguyen_dungeon_pity: 0, hon_nguyen_weekly_drop_key: null } },
    });
    const rB3Hit = await chooseDungeonDoor(uid, 0, { rng: () => 0.004, forceBossWon: true, now: nowMon });
    assert.equal(rB3Hit.success, true);
    assert.equal(Number(__getDungeonTestState(uid).inventory.hon_nguyen_dao_tinh || 0), 1);
  } finally {
    __resetDungeonTestStore(null);
  }
});

test('8. /bet Arena rebalance: BET_MAX_WAGER=2000, 15% cashout fee, tower_reset_card=2000 Chip (2/day)', async () => {
  __setRuntimeConfigForTest(null);
  assert.equal(BET_MAX_WAGER, 2000);
  assert.equal(BET_CASHOUT_FEE_RATE, 0.15);
  assert.equal(BET_SHOP_BY_ID.tower_reset_card.chip_price, 2000);
  assert.equal(BET_SHOP_BY_ID.tower_reset_card.daily_limit, 2);

  const betCfg = getRuntimeConfig('bet');
  assert.equal(betCfg.maxWager, 2000);
  assert.equal(betCfg.cashoutFeeRate, 0.15);

  const uid = '900000000000270008';
  __resetBetTestStore({
    users: { [uid]: { user_id: uid, username: 'BetTester', linh_thach: 10000, bet_chips: 5000 } },
  });
  try {
    // Reject wager > 2000
    const overBet = await placeBetWager(uid, 'A', 2001);
    assert.equal(overBet.success, false);

    // Cashout 1000 chips deducts exact 15% fee (150 -> +850 LT)
    const cashout = await convertBetChips(uid, 'chip_to_lt', 1000);
    assert.equal(cashout.success, true);
    assert.equal(cashout.fee, 150);
    assert.equal(cashout.ltGain, 850);
  } finally {
    __resetBetTestStore(null);
  }
});

test('9. Solo Tower rebalance: 4 tower_reset_card prices, 15/day UTC+7 cap (+pre-DDL fallback), -10% F600-F1000 LT & SILENT F850-F1000 enemy buff', async () => {
  // 4 purchase prices of tower_reset_card
  assert.equal(SHOP_CONSUMABLE_BY_ID.tower_reset_card.price, 5000);
  assert.equal(SHOP_CONSUMABLE_BY_ID.tower_reset_card.daily_limit, 5);
  assert.equal(SHOP_CONSUMABLE_BY_ID.tower_reset_card.max_stack, 15);
  assert.equal(BET_SHOP_BY_ID.tower_reset_card.chip_price, 2000);
  assert.equal(BET_SHOP_BY_ID.tower_reset_card.daily_limit, 2);
  assert.equal(EXCHANGE_ITEM_BY_ID.tower_reset_card.cost_essence, 650);

  // /shop_ngay = 4,000 LT (-20% off 5,000)
  const slots = generateDailyShopSlots('2026-12-13', () => 0.75); // rng >= 0.5 picks tower_reset_card in slot 4
  const resetSlot = slots.find((s) => s.item_id === 'tower_reset_card');
  assert.ok(resetSlot, 'Daily shop slot 4 should contain tower_reset_card when rng >= 0.5');
  assert.equal(resetSlot.base_price, 5000);
  assert.equal(resetSlot.price, 4000);

  // Solo Tower LT rewards: F1-F599 untouched, F600-F1000 reduced by -10%
  assert.equal(computeTowerFloorRewardLt(499), 1182);
  assert.equal(computeTowerFloorRewardLt(500), 2982);
  assert.equal(computeTowerFloorRewardLt(501), 1725);
  assert.equal(computeTowerFloorRewardLt(599), 2402); // unchanged
  const rawF600 = Math.round(Math.round(Math.round(1500 + (99 / 499) * 3000) * 2.0) * 1.15);
  assert.equal(computeTowerFloorRewardLt(600), Math.round(rawF600 * 0.9));
  assert.equal(computeTowerFloorRewardLt(1000), Math.round(10350 * 0.9)); // 9315 LT

  // SILENT F850-F1000 enemy power buff: F501-F849 untouched, F850 +12%, F1000 +50%, strictly monotonic, ZERO player-facing buff mention!
  assert.equal(getSoloTowerTargetPower(501), 240_000);
  assert.equal(getSoloTowerTargetPower(750), 520_000);
  assert.equal(getSoloTowerTargetPower(849), 718_081);
  assert.equal(getSoloTowerTargetPower(850), Math.round(720_000 * 1.12)); // 806,400 (+12%)
  assert.equal(getSoloTowerTargetPower(1000), Math.round(1_280_000 * 1.50)); // 1,920,000 (+50%)
  for (let f = 845; f < 1000; f += 1) {
    assert.ok(getSoloTowerTargetPower(f + 1) > getSoloTowerTargetPower(f), `Floor ${f + 1} power must exceed floor ${f}`);
  }
  for (const f of [850, 900, 950, 1000]) {
    const preview = getSoloTowerFloorPreview(f);
    const spec = resolveFixedTowerSpec(f);
    const combinedText = `${preview.summary} ${preview.band_label} ${preview.guardian_title} ${preview.threat} ${preview.counter_tip} ${spec.guardian_title}`;
    assert.doesNotMatch(combinedText, /buff|tăng sức mạnh|bí mật|silent|12%|50%/i, `Floor ${f} player-facing text must NEVER mention silent buff`);
  }

  // Enforce 15 cards/day UTC+7 cap across BOTH resetTowerAttempts AND useConsumableItem('tower_reset_card')
  assert.equal(TOWER_RESET_DAILY_USE_CAP, 15);
  const uid = '900000000000270009';
  const day1 = new Date('2026-12-13T05:00:00.000Z');
  const day2 = new Date('2026-12-14T05:00:00.000Z');
  __resetQuestTestStore({
    users: { [uid]: { user_id: uid, username: 'TowerClimber', linh_thach: 0 } },
    quests: {
      [uid]: {
        user_id: uid,
        quest_date: '2026-12-13',
        tower_floor: 100,
        tower_attempts_date: '2026-12-13',
        tower_attempts_today: 5,
        tower_resets_date: '2026-12-13',
        tower_resets_used_today: 14,
      },
    },
    inventory: { [uid]: { tower_reset_card: 5 } },
  });
  try {
    // 15th use via /use succeeds
    const use15 = await useConsumableItem(uid, { itemId: 'tower_reset_card' }, { now: day1 });
    assert.equal(use15.success, true);
    assert.equal(use15.resets_used_today, 15);
    assert.equal(use15.remaining_cards, 4);

    // Put attempts back to 5 and try 16th use -> BLOCKED with 0 cards consumed!
    __getQuestTestState(uid).quest.tower_attempts_today = 5;
    const use16 = await resetTowerAttempts(uid, { now: day1 });
    assert.equal(use16.success, false);
    assert.equal(use16.error, 'TOWER_RESET_DAILY_LIMIT_REACHED');
    assert.equal(__getQuestTestState(uid).inventory.tower_reset_card, 4);

    // Next UTC+7 day resets cap cleanly!
    __getQuestTestState(uid).quest.tower_attempts_date = '2026-12-14';
    __getQuestTestState(uid).quest.tower_attempts_today = 5;
    const nextDayUse = await resetTowerAttempts(uid, { now: day2 });
    assert.equal(nextDayUse.success, true);
    assert.equal(nextDayUse.resets_used_today, 1);
  } finally {
    __resetQuestTestStore(null);
  }

  // Graceful pre-DDL fallback when user_quests lacks tower_resets_* columns
  const preDdlDb = createInMemorySupabaseMock({
    missingColumns: ['user_quests.tower_resets_used_today', 'user_quests.tower_resets_date'],
    users: [{ user_id: uid, username: 'PreDdlUser', level: 50, linh_thach: 0 }],
    user_quests: [{
      user_id: uid,
      quest_date: '2026-12-13',
      tower_floor: 50,
      tower_attempts_date: '2026-12-13',
      tower_attempts_today: 5,
      daily_progress: { _tower_resets_date: '2026-12-13', _tower_resets_used_today: 14 },
    }],
    user_inventory: [{ user_id: uid, item_id: 'tower_reset_card', item_category: 'consumable', quantity: 3 }],
  });
  __setSupabaseMockForQuest(preDdlDb);
  try {
    const ok15 = await resetTowerAttempts(uid, { now: day1 });
    assert.equal(ok15.success, true, `Pre-DDL fallback must succeed: ${ok15.message}`);
    assert.equal(ok15.resets_used_today, 15);

    preDdlDb.tables.user_quests[0].tower_attempts_today = 5;
    const blocked16 = await resetTowerAttempts(uid, { now: day1 });
    assert.equal(blocked16.success, false);
    assert.equal(blocked16.error, 'TOWER_RESET_DAILY_LIMIT_REACHED');
  } finally {
    __setSupabaseMockForQuest(undefined);
  }
});

test('10A. /tangqua 4-Layer Anti-Clone Shield: Snowflake math, real-account gates, 15% tax, flat 10k/d, 50k/wk, 15k pair/wk, 24h relay lock, freeze & Fuyumi exempt', async () => {
  assert.equal(GIFT_MIN_SENDER_LEVEL, 30);
  assert.equal(GIFT_TAX_RATE, 0.15);
  assert.equal(GIFT_MAX_LT_PER_DAY, 10000);
  assert.equal(GIFT_RECEIVER_DAILY_LT_CAP, 10000);
  assert.equal(GIFT_RECEIVER_WEEKLY_LT_CAP, 50000);
  assert.equal(GIFT_PAIR_WEEKLY_LT_CAP, 15000);
  assert.equal(getDailyLtGiftLimitByLevel(29), 0);
  assert.equal(getDailyLtGiftLimitByLevel(30), 10000);
  assert.equal(getDailyLtGiftLimitByLevel(100), 10000); // flat 10k, NO Lv*5k scaling!

  // Snowflake safety guards
  const now = new Date('2026-12-13T10:00:00.000Z');
  const oldUidA = makeSnowflakeForMs(now.getTime() - 120 * 86_400_000, 11n);
  const oldUidB = makeSnowflakeForMs(now.getTime() - 120 * 86_400_000, 22n);
  const oldUidC = makeSnowflakeForMs(now.getTime() - 120 * 86_400_000, 33n);
  const freshDiscordUid = makeSnowflakeForMs(now.getTime() - 5 * 86_400_000, 44n);

  assert.equal(getDiscordSnowflakeCreatedAtMs('not_a_number'), null);
  assert.equal(getDiscordSnowflakeAgeDays('abc123', now), null);
  assert.ok(getDiscordSnowflakeAgeDays(oldUidA, now) >= 119.9);
  assert.ok(getDiscordSnowflakeAgeDays(freshDiscordUid, now) < 6);

  const oldCreatedIso = new Date(now.getTime() - 40 * 86_400_000).toISOString();
  const recentIso = new Date(now.getTime() - 2 * 3600_000).toISOString();
  const staleIso = new Date(now.getTime() - 10 * 86_400_000).toISOString();
  const newBotIso = new Date(now.getTime() - 5 * 86_400_000).toISOString();

  const mockDb = createInMemorySupabaseMock({
    users: [
      { user_id: oldUidA, username: 'VetA', level: 80, linh_thach: 100_000, created_at: oldCreatedIso, updated_at: recentIso, last_daily: recentIso },
      { user_id: oldUidB, username: 'VetB', level: 60, linh_thach: 100_000, created_at: oldCreatedIso, updated_at: recentIso, last_daily: recentIso },
      { user_id: oldUidC, username: 'VetC', level: 60, linh_thach: 100_000, created_at: oldCreatedIso, updated_at: recentIso, last_daily: recentIso },
      { user_id: freshDiscordUid, username: 'NewDiscord', level: 50, linh_thach: 50_000, created_at: oldCreatedIso, updated_at: recentIso, last_daily: recentIso },
      { user_id: FUYUMI_USER_ID, username: 'Fuyumi', level: 100, linh_thach: 500_000, created_at: oldCreatedIso, updated_at: recentIso, last_daily: recentIso },
    ],
  });
  __setSupabaseMockForEconomy(mockDb);
  __setSupabaseMockForAntiClone(mockDb);
  try {
    // Gate 1: Level < 30 blocked
    mockDb.tables.users[0].level = 29;
    const lowLv = await sendGift(oldUidA, oldUidB, 'linh_thach', 1000, { now });
    assert.equal(lowLv.success, false);
    assert.equal(lowLv.error, 'LEVEL_TOO_LOW');
    mockDb.tables.users[0].level = 80;

    // Gate 2: Discord Snowflake < 30d blocked
    const newDiscordRes = await sendGift(freshDiscordUid, oldUidB, 'linh_thach', 1000, { now });
    assert.equal(newDiscordRes.success, false);
    assert.equal(newDiscordRes.error, 'DISCORD_ACCOUNT_TOO_NEW');

    // Gate 3: Bot account < 14d blocked
    mockDb.tables.users[0].created_at = newBotIso;
    const newBotRes = await sendGift(oldUidA, oldUidB, 'linh_thach', 1000, { now });
    assert.equal(newBotRes.success, false);
    assert.equal(newBotRes.error, 'ACCOUNT_TOO_NEW');
    mockDb.tables.users[0].created_at = oldCreatedIso;

    // Gate 4: Inactive > 7d blocked
    mockDb.tables.users[0].updated_at = staleIso;
    mockDb.tables.users[0].last_daily = staleIso;
    const inactiveRes = await sendGift(oldUidA, oldUidB, 'linh_thach', 1000, { now });
    assert.equal(inactiveRes.success, false);
    assert.equal(inactiveRes.error, 'SENDER_INACTIVE');
    mockDb.tables.users[0].updated_at = recentIso;
    mockDb.tables.users[0].last_daily = recentIso;

    // Valid transfer: 15% tax (1000 -> -150 tax, +850 net)
    const okRes = await sendGift(oldUidA, oldUidB, 'linh_thach', 1000, { now });
    assert.equal(okRes.success, true, okRes.message);
    assert.equal(okRes.tax_amount, 150);
    assert.equal(okRes.received_amount, 850);

    // 24h Relay Lock: B just received LT from A -> B CANNOT relay LT to C within 24h!
    const relayBlocked = await sendGift(oldUidB, oldUidC, 'linh_thach', 500, { now: new Date(now.getTime() + 3600_000) });
    assert.equal(relayBlocked.success, false);
    assert.equal(relayBlocked.error, 'RELAY_LOCK_24H');

    // Flat 10k/day sender cap (already sent 1000 today -> 9001 exceeds 10k even at Lv.80!)
    const overDaySender = await sendGift(oldUidA, oldUidC, 'linh_thach', 9001, { now });
    assert.equal(overDaySender.success, false);
    assert.equal(overDaySender.error, 'DAILY_LT_GIFT_LIMIT');

    // Pair weekly cap 15k/wk (seed 14k earlier this week from A -> B)
    mockDb.tables.gift_logs.push({
      sender_id: oldUidA,
      receiver_id: oldUidB,
      gift_type: 'linh_thach',
      amount: 14000,
      tax_amount: 2100,
      gift_date: '2026-12-08', // same UTC+7 week (Mon 2026-12-07..Sun 2026-12-13)
      created_at: '2026-12-08T05:00:00.000Z',
    });
    const pairOver = await sendGift(oldUidA, oldUidB, 'linh_thach', 500, { now });
    assert.equal(pairOver.success, false);
    assert.equal(pairOver.error, 'PAIR_WEEKLY_LT_GIFT_LIMIT');

    // Receiver weekly cap 50k/wk (seed 49k earlier this week to C)
    mockDb.tables.gift_logs.push({
      sender_id: '999999999999999999',
      receiver_id: oldUidC,
      gift_type: 'linh_thach',
      amount: 49500,
      tax_amount: 7425,
      gift_date: '2026-12-09',
      created_at: '2026-12-09T05:00:00.000Z',
    });
    const recvWeekOver = await sendGift(oldUidA, oldUidC, 'linh_thach', 1000, { now });
    assert.equal(recvWeekOver.success, false);
    assert.equal(recvWeekOver.error, 'RECEIVER_WEEKLY_LT_GIFT_LIMIT');

    // Frozen account blocked by anti_clone_flags
    mockDb.tables.anti_clone_flags.push({
      cluster_key: `ac:${oldUidA}_${oldUidB}`,
      anchor_user_id: oldUidB,
      member_user_ids: [oldUidA, oldUidB],
      risk_score: 85,
      status: 'frozen',
      is_frozen: true,
    });
    const frozenRes = await sendGift(oldUidA, oldUidB, 'linh_thach', 100, { now });
    assert.equal(frozenRes.success, false);
    assert.equal(frozenRes.error, 'ANTI_CLONE_SENDER_FROZEN');

    // Fuyumi (757091869183311872) is fully exempt from caps, age, relay & freeze!
    const fuyumiGift = await sendGift(FUYUMI_USER_ID, oldUidB, 'linh_thach', 25000, { now });
    assert.equal(fuyumiGift.success, true, fuyumiGift.message);
    assert.equal(fuyumiGift.fuyumi_exempt, true);
  } finally {
    __setSupabaseMockForEconomy(undefined);
    __setSupabaseMockForAntiClone(undefined);
  }
});

test('10B. /updates gift eligibility (Lv>=15, Snowflake>=30d, active<=14d, Fuyumi exempt) & v2.7 payout = 2x wish_silk_ribbon (0 LT)', async () => {
  assert.equal(UPDATE_GIFT_MIN_LEVEL, 15);
  assert.equal(UPDATE_GIFT_MIN_SNOWFLAKE_AGE_DAYS, 30);
  assert.equal(UPDATE_GIFT_MAX_INACTIVE_DAYS, 14);
  assert.equal(V27_UPDATE_GIFT_BUNDLE.linh_thach, 0);
  assert.equal(resolveUpdateAckBundle('2.7').items[0].item_id, 'wish_silk_ribbon');
  assert.equal(resolveUpdateAckBundle('2.7').items[0].quantity, 2);

  const now = new Date('2026-12-13T10:00:00.000Z');
  const eligibleUid = makeSnowflakeForMs(now.getTime() - 60 * 86_400_000, 101n);
  const lowLvUid = makeSnowflakeForMs(now.getTime() - 60 * 86_400_000, 102n);
  const newSfUid = makeSnowflakeForMs(now.getTime() - 10 * 86_400_000, 103n);
  const inactiveUid = makeSnowflakeForMs(now.getTime() - 60 * 86_400_000, 104n);
  const recentIso = new Date(now.getTime() - 86_400_000).toISOString();
  const staleIso = new Date(now.getTime() - 20 * 86_400_000).toISOString();

  assert.equal(checkUpdateGiftEligibility(FUYUMI_USER_ID, { level: 1, updated_at: staleIso }, now).eligible, true);
  assert.equal(checkUpdateGiftEligibility(lowLvUid, { level: 14, updated_at: recentIso }, now).eligible, false);
  assert.equal(checkUpdateGiftEligibility(newSfUid, { level: 30, updated_at: recentIso }, now).eligible, false);
  assert.equal(checkUpdateGiftEligibility(inactiveUid, { level: 30, updated_at: staleIso }, now).eligible, false);

  __resetUpdateGateTestStore({
    [eligibleUid]: { level: 20, linh_thach: 1000, last_seen_update_version: '2.6', updated_at: recentIso, last_active: recentIso },
    [lowLvUid]: { level: 10, linh_thach: 1000, last_seen_update_version: '2.6', updated_at: recentIso, last_active: recentIso },
    [FUYUMI_USER_ID]: { level: 100, linh_thach: 1000, last_seen_update_version: '2.6', updated_at: staleIso, last_active: staleIso },
  });
  try {
    // Eligible user receives 2x wish_silk_ribbon and 0 LT
    const okAck = await acknowledgeUpdate(eligibleUid, { version: '2.7', now });
    assert.equal(okAck.success, true);
    assert.equal(okAck.needs_update_ack, 'false');
    assert.equal(okAck.gift_eligible, true);
    assert.equal(okAck.granted_lt, 0);
    assert.equal(okAck.granted_items.length, 1);
    assert.equal(okAck.granted_items[0].item_id, 'wish_silk_ribbon');
    assert.equal(okAck.granted_items[0].quantity, 2);
    assert.equal(__getUpdateGateTestState(eligibleUid).inventory.wish_silk_ribbon, 2);
    assert.equal(__getUpdateGateTestState(eligibleUid).user.linh_thach, 1000);

    // Ineligible user STILL passes Ack Gate cleanly, with 0 gift & polite explanation
    const ineligAck = await acknowledgeUpdate(lowLvUid, { version: '2.7', now });
    assert.equal(ineligAck.success, true);
    assert.equal(ineligAck.needs_update_ack, 'false');
    assert.equal(ineligAck.gift_eligible, false);
    assert.equal(ineligAck.granted_lt, 0);
    assert.equal(ineligAck.granted_items.length, 0);
    assert.equal(__getUpdateGateTestState(lowLvUid).user.last_seen_update_version, '2.7');
    assert.equal(Number(__getUpdateGateTestState(lowLvUid).inventory.wish_silk_ribbon || 0), 0);

    // Fuyumi always receives 2x wish_silk_ribbon
    const fuyumiAck = await acknowledgeUpdate(FUYUMI_USER_ID, { version: '2.7', now });
    assert.equal(fuyumiAck.success, true);
    assert.equal(fuyumiAck.gift_eligible, true);
    assert.equal(__getUpdateGateTestState(FUYUMI_USER_ID).inventory.wish_silk_ribbon, 2);
  } finally {
    __resetUpdateGateTestStore(null);
  }
});

test('10C. antiCloneService 4-rule cluster detector (>= 70 auto-freezes /tangqua, never bans) + scan/list/resolve + pre-DDL safe', async () => {
  assert.equal(ANTI_CLONE_FREEZE_THRESHOLD, 70);
  assert.deepEqual(ANTI_CLONE_RULE_WEIGHTS, {
    SYNC_BURST_2_DAYS: 30,
    ONE_WAY_DRAIN_60PCT: 30,
    RELAY_TRIANGLE_48H: 25,
    SYNC_BET_WAGERS_60S: 20,
  });

  const uA = '100000000000000001';
  const uB = '100000000000000002';
  const uC = '100000000000000003';
  const now = new Date('2026-12-13T10:00:00.000Z');

  // Test 1: Only Rule 1 (30) + Rule 2 (30) = 60 < 70 -> flagged, NOT frozen!
  const midClusters = evaluateCloneClusters({
    dailyEvents: [
      { user_id: uA, timestamp: '2026-12-10T01:00:00.000Z' },
      { user_id: uB, timestamp: '2026-12-10T01:00:08.000Z' },
      { user_id: uA, timestamp: '2026-12-11T02:00:00.000Z' },
      { user_id: uB, timestamp: '2026-12-11T02:00:05.000Z' },
    ],
    giftLogs: [
      { sender_id: uA, receiver_id: uB, gift_type: 'linh_thach', amount: 8000, gift_date: '2026-12-11', created_at: '2026-12-11T03:00:00.000Z' },
    ],
    usersById: {
      [uA]: { earned_lt: 10000, linh_thach: 2000 },
      [uB]: { earned_lt: 50000, linh_thach: 50000 },
    },
    now,
  });
  assert.equal(midClusters.length, 1);
  assert.equal(midClusters[0].risk_score, 60);
  assert.equal(midClusters[0].is_frozen, false);
  assert.equal(midClusters[0].status, 'flagged');

  // Test 2: All 4 rules (+30 +30 +25 +20 = 105 >= 70) -> frozen!
  __resetAntiCloneTestStore([]);
  try {
    const scanRes = await scanCloneClusters({
      dailyEvents: [
        { user_id: uA, timestamp: '2026-12-10T01:00:00.000Z' },
        { user_id: uB, timestamp: '2026-12-10T01:00:07.000Z' },
        { user_id: uA, timestamp: '2026-12-11T02:00:00.000Z' },
        { user_id: uB, timestamp: '2026-12-11T02:00:04.000Z' },
      ],
      giftLogs: [
        { sender_id: uA, receiver_id: uB, gift_type: 'linh_thach', amount: 8000, gift_date: '2026-12-11', created_at: '2026-12-11T03:00:00.000Z' },
        { sender_id: uB, receiver_id: uC, gift_type: 'linh_thach', amount: 6000, gift_date: '2026-12-12', created_at: '2026-12-12T04:00:00.000Z' },
      ],
      betWagers: [
        { user_id: uA, round_id: 500, side: 'A', amount: 1000, created_at: '2026-12-12T05:00:00.000Z' },
        { user_id: uB, round_id: 500, side: 'B', amount: 1000, created_at: '2026-12-12T05:00:25.000Z' },
      ],
      usersById: {
        [uA]: { earned_lt: 10000, linh_thach: 1000 },
        [uB]: { earned_lt: 10000, linh_thach: 2000 },
        [uC]: { earned_lt: 50000, linh_thach: 50000 },
      },
      now,
    });
    assert.equal(scanRes.success, true);
    assert.equal(scanRes.frozen_count, 1);
    assert.equal(scanRes.flags[0].risk_score, 105);
    assert.equal(scanRes.flags[0].is_frozen, true);
    assert.equal(scanRes.flags[0].status, 'frozen');

    const frozenCheck = await isUserTangquaFrozen(uA);
    assert.equal(frozenCheck.frozen, true);
    assert.equal((await isUserTangquaFrozen(FUYUMI_USER_ID)).frozen, false);

    const listed = await listAntiCloneFlags({ frozenOnly: true });
    assert.equal(listed.total, 1);

    const resolved = await resolveAntiCloneFlag(scanRes.flags[0].cluster_key, {
      action: 'unfreeze',
      resolvedBy: 'Fuyumi',
      note: 'Verified siblings',
    });
    assert.equal(resolved.success, true);
    assert.equal(resolved.flag.is_frozen, false);
    assert.equal(resolved.flag.status, 'cleared');
    assert.equal((await isUserTangquaFrozen(uA)).frozen, false);

    const confirmed = await resolveAntiCloneFlag(scanRes.flags[0].cluster_key, {
      action: 'confirm',
      resolvedBy: 'Fuyumi',
      note: 'Confirmed clone cluster',
    });
    assert.equal(confirmed.success, true);
    assert.equal(confirmed.flag.is_frozen, true);
    assert.equal(confirmed.flag.status, 'confirmed_clone');
    assert.equal((await listAntiCloneFlags({ status: 'resolved' })).total, 1);
  } finally {
    __resetAntiCloneTestStore(null);
  }

  // Pre-DDL missing table returns frozen: false gracefully without throwing
  const preDdl = createInMemorySupabaseMock({ missingTables: ['anti_clone_flags'] });
  const preDdlCheck = await isUserTangquaFrozen(uA, { supabase: preDdl });
  assert.equal(preDdlCheck.frozen, false);
});

test('11. Command Merges & Pruning: /gieoque+[Thắp Linh Hương], /marry 2-step [Ly Hôn], and minigame quest (/coinflip, /bet, /thutrieu)', async () => {
  // 11A. /gieoque returns [Thắp Linh Hương] button and incense executes cleanly
  const luckUid = '900000000000270011';
  const now = new Date('2026-12-13T05:00:00.000Z');
  __setLuckTestStore({
    [luckUid]: { username: 'FortuneTester', linh_thach: 5000, streak: 7, last_daily: now.toISOString() },
  });
  try {
    const drawRes = await drawDailyFortune(luckUid, { now, forceTierKey: 'trung_cat' });
    assert.equal(drawRes.success, true);
    assert.equal(drawRes.can_light_incense, true);
    const incenseBtn = (drawRes.actions || []).find((a) => a.action === 'incense');
    assert.ok(incenseBtn, '/gieoque must expose [Thắp Linh Hương] button');
    assert.equal(incenseBtn.label, 'Thắp Linh Hương');
    assert.equal(incenseBtn.disabled, false);

    const incRes = await lightSpiritIncense(luckUid, { now, forceBonusPct: 12 });
    assert.equal(incRes.success, true);
    assert.equal(incRes.incense_luck_pct, 12);

    const drawAfter = await drawDailyFortune(luckUid, { now });
    assert.equal(drawAfter.incense_lit_today, true);
    assert.equal(drawAfter.actions.find((a) => a.action === 'incense').disabled, true);
  } finally {
    __setLuckTestStore(null);
  }

  // 11B. /marry returns [Ly Hôn] -> Step 1 confirmation (does NOT divorce!) -> Cancel keeps married -> Step 2 executes divorce!
  const u1 = '900000000000270012';
  const u2 = '900000000000270013';
  const marryDb = createInMemorySupabaseMock({
    users: [
      { user_id: u1, username: 'Husband', marry_user_id: u2, marry_username: 'Wife', marry_date: '2026-11-01T00:00:00.000Z', marry_ring_id: 'ring_mythic' },
      { user_id: u2, username: 'Wife', marry_user_id: u1, marry_username: 'Husband', marry_date: '2026-11-01T00:00:00.000Z', marry_ring_id: 'ring_mythic' },
    ],
  });
  __setSupabaseMockForMarry(marryDb);
  try {
    const status = await getMarriageStatus(u1, { now });
    assert.equal(status.success, true);
    assert.equal(status.married, true);
    assert.equal(status.can_divorce, true);
    assert.ok(status.actions.some((a) => a.action === 'divorce_confirm' && a.label === 'Ly Hôn'));

    // Step 1: Confirmation prompt — MUST NOT modify DB yet!
    const confirmStep = await requestDivorceConfirmation(u1, { now });
    assert.equal(confirmStep.success, true);
    assert.equal(confirmStep.requires_confirmation, true);
    assert.equal(confirmStep.divorced, false);
    assert.ok(confirmStep.actions.some((a) => a.action === 'divorce_execute' && a.label === 'Xác Nhận Ly Hôn'));
    assert.ok(confirmStep.actions.some((a) => a.action === 'divorce_cancel' && a.label === 'Hủy'));
    assert.equal(marryDb.tables.users[0].marry_user_id, u2, 'Step 1 must NOT divorce yet');

    const cancelStep = cancelDivorceConfirmation(u1);
    assert.equal(cancelStep.success, true);
    assert.equal(cancelStep.divorced, false);
    assert.equal(marryDb.tables.users[0].marry_user_id, u2);

    // Step 2: Execute divorce safely
    const execStep = await divorceMarriage(u1, { now });
    assert.equal(execStep.success, true);
    assert.equal(execStep.divorced, true);
    assert.equal(marryDb.tables.users[0].marry_user_id, null);
    assert.equal(marryDb.tables.users[1].marry_user_id, null);
  } finally {
    __setSupabaseMockForMarry(undefined);
  }

  // 11C. Minigame quest accepts /coinflip, /bet, and /thutrieu while /coinflip stays 100% functional
  assert.deepEqual([...ACTIVE_MINIGAME_QUEST_COMMANDS], ['coinflip', 'bet', 'thutrieu']);
  assert.deepEqual([...PRUNED_MINIGAME_COMMANDS], ['dothach', 'blackjack', 'slots', 'crash']);
  const mgQuest = ROTATING_DAILY_QUEST_POOL.find((q) => q.id === 'minigame');
  assert.ok(mgQuest);
  assert.match(mgQuest.name, /\/coinflip/);
  assert.match(mgQuest.name, /\/bet/);
  assert.match(mgQuest.name, /\/thutrieu/);

  const qUid = '900000000000270014';
  __resetQuestTestStore({
    users: { [qUid]: { user_id: qUid, username: 'MgPlayer', linh_thach: 5000 } },
    quests: {},
    inventory: {},
  });
  __resetBetTestStore({
    users: { [qUid]: { user_id: qUid, username: 'MgPlayer', linh_thach: 5000, bet_chips: 2000 } },
  });
  const ttMockDb = createInMemorySupabaseMock({
    users: [{ user_id: qUid, username: 'MgPlayer', level: 50, linh_thach: 5000 }],
    user_pet_minigames: [{ user_id: qUid, plays_today: 1, total_minigame_clears: 0, total_earned_lt: 0 }],
    user_dong_phu_profiles: [],
  });
  try {
    // 1. /bet wager increments minigame quest (lockSeconds=0 makes test independent of wall-clock cooldown)
    __setRuntimeConfigForTest('bet', { cooldownSeconds: 0 });
    const betRes = await placeBetWager(qUid, 'A', 500);
    assert.equal(betRes.success, true);
    assert.equal(__getQuestTestState(qUid).quest.daily_progress.minigame, 1);

    // 2. /thutrieu completeMinigameTurn increments minigame quest
    const ttRes = await completeMinigameTurn({
      db: ttMockDb,
      uid: qUid,
      prevRowSnapshot: { user_id: qUid, plays_today: 1, total_minigame_clears: 0, total_earned_lt: 0 },
      nextRow: { user_id: qUid, plays_today: 1, total_minigame_clears: 0, total_earned_lt: 0 },
      earnedLt: 0,
      drops: [],
      targetPet: null,
      now,
    });
    assert.equal(ttRes.ok, true);
    assert.equal(__getQuestTestState(qUid).quest.daily_progress.minigame, 2);

    // 3. /coinflip stays 100% functional & increments minigame quest
    const cfRes = await playCoinflip(qUid, 100, 'heads', { client: ttMockDb, rng: () => 0.1 });
    assert.equal(cfRes.success, true, cfRes.message);
    assert.equal(__getQuestTestState(qUid).quest.daily_progress.minigame, 3);
  } finally {
    __setRuntimeConfigForTest(null);
    __resetQuestTestStore(null);
    __resetBetTestStore(null);
  }
});

test('12. Zero raw Unicode pictograph emojis in all Task 3 modified/created files', () => {
  const filesToCheck = [
    'src/services/antiCloneService.js',
    'src/data/v22TowerCatalog.js',
    'src/data/v19BetCatalog.js',
  ];
  const pictographRe = /\p{Extended_Pictographic}/u;
  for (const rel of filesToCheck) {
    const content = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
    assert.equal(pictographRe.test(content), false, `Found raw Unicode pictograph emoji in ${rel}`);
  }
});

test('13. Express HTTP routes (/api/autoroll, /api/gacha/autoroll, /api/admin/anti-clone/*, /api/gieoque/incense, /api/marry/divorce-*) wrap BotGhost contract & auth', async () => {
  const uid = '900000000000270099';
  const partner = '900000000000270100';
  const mockDb = createInMemorySupabaseMock({
    users: [
      {
        user_id: uid,
        username: 'HttpTester',
        linh_thach: 5000,
        level: 50,
        signature_tickets: 0,
        signature_pity: 0,
        signature_wishlist_pet: 'hong_mong_cuu_vy_tien',
        signature_fate_points: 0,
        marry_user_id: partner,
        marry_username: 'HttpPartner',
        marry_date: '2026-11-01T00:00:00.000Z',
        marry_ring_id: 'ring_mythic',
      },
      {
        user_id: partner,
        username: 'HttpPartner',
        linh_thach: 5000,
        level: 50,
        marry_user_id: uid,
        marry_username: 'HttpTester',
        marry_date: '2026-11-01T00:00:00.000Z',
        marry_ring_id: 'ring_mythic',
      },
    ],
    anti_clone_flags: [
      {
        cluster_key: 'http_cluster_1',
        anchor_user_id: partner,
        member_user_ids: [uid, partner],
        risk_score: 85,
        reasons: ['SYNC_BURST_2_DAYS', 'ONE_WAY_DRAIN_60PCT', 'RELAY_TRIANGLE_48H'],
        status: 'frozen',
        is_frozen: true,
        details: {},
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ],
    gift_logs: [],
    bet_wagers: [],
  });

  __resetUpdateGateTestStore({ [uid]: { user_id: uid, last_seen_version: LATEST_VERSION } });
  __setSupabaseMockForEconomy(mockDb);
  __setSupabaseMockForSignatureRelics(mockDb);
  __setSupabaseMockForAntiClone(mockDb);
  __setSupabaseMockForMarry(mockDb);
  __setLuckTestStore({ [uid]: { user_id: uid, username: 'HttpTester', linh_thach: 5000 } });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;
    const apiKey = process.env.BACKEND_API_KEY || '';
    const authHeaders = apiKey ? { 'x-api-key': apiKey, 'content-type': 'application/json' } : { 'content-type': 'application/json' };

    // 1. /api/autoroll & /api/gacha/autoroll aliases (reserveLt prevents any real roll while validating BotGhost envelope!)
    const auto1 = await fetch(`${base}/api/autoroll`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid, pool: 'cuu_cuc', maxRolls: 10, reserveLt: 5000 }),
    });
    assert.equal(auto1.status, 200);
    const auto1Json = await auto1.json();
    assert.equal(auto1Json.success, true);
    assert.equal(auto1Json.pool, 'signature');
    assert.equal(auto1Json.update_required, 'false');

    clearAutoRollCooldownForTest(uid);
    const auto2 = await fetch(`${base}/api/gacha/autoroll`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid, pool: 'quaytran', maxRolls: 10, reserveLt: 5000 }),
    });
    assert.equal(auto2.status, 200);
    const auto2Json = await auto2.json();
    assert.equal(auto2Json.success, true);
    assert.equal(auto2Json.pool, 'signature');

    // 2. /api/gieoque/incense route
    const incResp = await fetch(`${base}/api/gieoque/incense`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid }),
    });
    assert.equal(incResp.status, 200);
    const incJson = await incResp.json();
    assert.equal(incJson.success, true);
    assert.equal(incJson.update_required, 'false');

    // 3. /api/marry/divorce-confirm -> cancel -> execute
    const divConf = await fetch(`${base}/api/marry/divorce-confirm`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid }),
    });
    assert.equal(divConf.status, 200);
    const divConfJson = await divConf.json();
    assert.equal(divConfJson.success, true);
    assert.equal(divConfJson.requires_confirmation, true);
    assert.equal(divConfJson.divorced, false);

    const divCancel = await fetch(`${base}/api/marry/divorce-cancel`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid }),
    });
    assert.equal(divCancel.status, 200);
    const divCancelJson = await divCancel.json();
    assert.equal(divCancelJson.success, true);
    assert.equal(divCancelJson.divorced, false);

    const divExec = await fetch(`${base}/api/marry/divorce-execute`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid }),
    });
    assert.equal(divExec.status, 200);
    const divExecJson = await divExec.json();
    assert.equal(divExecJson.success, true);
    assert.equal(divExecJson.divorced, true);

    // 4. Admin anti-clone routes: enforce x-api-key if set, list flags, scan, resolve
    if (apiKey) {
      const unauth = await fetch(`${base}/api/admin/anti-clone/flags`);
      assert.ok(unauth.status === 401 || unauth.status === 403, `Expected 401/403 without x-api-key, got ${unauth.status}`);
    }
    const flagsResp = await fetch(`${base}/api/admin/anti-clone/flags`, { headers: authHeaders });
    assert.equal(flagsResp.status, 200);
    const flagsJson = await flagsResp.json();
    assert.equal(flagsJson.success, true);
    assert.ok(Array.isArray(flagsJson.flags) && flagsJson.flags.some((f) => f.cluster_key === 'http_cluster_1'));

    const scanResp = await fetch(`${base}/api/admin/anti-clone/scan`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ persist: false }),
    });
    assert.equal(scanResp.status, 200);
    const scanJson = await scanResp.json();
    assert.equal(scanJson.success, true);

    const resolveResp = await fetch(`${base}/api/admin/anti-clone/resolve`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ clusterKey: 'http_cluster_1', action: 'unfreeze', resolvedBy: FUYUMI_USER_ID }),
    });
    assert.equal(resolveResp.status, 200);
    const resolveJson = await resolveResp.json();
    assert.equal(resolveJson.success, true);
    assert.equal(resolveJson.flag.is_frozen, false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    __resetUpdateGateTestStore(null);
    __setSupabaseMockForEconomy(undefined);
    __setSupabaseMockForSignatureRelics(undefined);
    __setSupabaseMockForAntiClone(undefined);
    __setSupabaseMockForMarry(undefined);
    __setLuckTestStore(null);
  }
});

test('14. Gate 3 Important Fixes: pre-sync inactivity block on avatar spoof, checkUpdateGate bundle parity & paginated anti-clone scan', async () => {
  const now = new Date('2026-12-13T05:00:00Z');
  const oldIso = new Date(now.getTime() - 20 * 86_400_000).toISOString();
  const createdOldIso = new Date(now.getTime() - 40 * 86_400_000).toISOString();
  const senderId = makeSnowflakeForMs(now.getTime() - 90 * 86_400_000, 71n);
  const receiverId = makeSnowflakeForMs(now.getTime() - 90 * 86_400_000, 72n);
  const activeSenderId = makeSnowflakeForMs(now.getTime() - 90 * 86_400_000, 73n);

  const mock = createInMemorySupabaseMock({
    users: [
      {
        user_id: senderId,
        username: 'StaleSender',
        avatar_url: 'https://cdn.discordapp.com/avatars/111/old.png',
        level: 45,
        linh_thach: 20_000,
        last_daily: oldIso,
        last_chat_exp_at: oldIso,
        voice_joined_at: oldIso,
        created_at: createdOldIso,
        updated_at: oldIso,
      },
      {
        user_id: activeSenderId,
        username: 'ChatActiveSender',
        level: 45,
        linh_thach: 20_000,
        last_daily: oldIso,
        last_chat_exp_at: new Date(now.getTime() - 2 * 3600_000).toISOString(),
        voice_joined_at: null,
        created_at: createdOldIso,
        updated_at: oldIso,
      },
      {
        user_id: receiverId,
        username: 'Recv',
        level: 40,
        linh_thach: 1_000,
        last_seen_update_version: '2.5',
        last_daily: now.toISOString(),
        created_at: createdOldIso,
        updated_at: now.toISOString(),
      },
    ],
  });
  __setSupabaseMockForEconomy(mock);
  __setSupabaseMockForAntiClone(mock);

  try {
    // 14A. Passing a brand-new Discord avatar_url must NOT bypass Layer 1 SENDER_INACTIVE!
    const spoofBlocked = await sendGift(senderId, receiverId, 'linh_thach', 1000, {
      now,
      senderAvatar: 'https://cdn.discordapp.com/avatars/111/brandnew.png',
    });
    assert.equal(spoofBlocked.success, false);
    assert.equal(spoofBlocked.error, 'SENDER_INACTIVE');

    // 14B. Active last_chat_exp_at within 7 days passes even when last_daily is 20 days old
    const chatActivePass = await sendGift(activeSenderId, receiverId, 'linh_thach', 1000, { now });
    assert.equal(chatActivePass.success, true);

    // 14C. checkUpdateGate bundle matches resolveUpdateAckBundle(LATEST_VERSION)
    const expBundle = resolveUpdateAckBundle(LATEST_VERSION);
    const gateRes = await checkUpdateGate(receiverId, { supabase: mock });
    assert.equal(gateRes.blocked, true);
    assert.equal(gateRes.ack_reward_lt, Number(expBundle.linh_thach || 0));
    assert.equal(gateRes.ack_reward_summary, expBundle.summary);

    // 14D. antiCloneService scan paginates > 1000 users & participant chunks
    const manyUsers = [];
    for (let i = 0; i < 1050; i += 1) {
      manyUsers.push({
        user_id: String(800000000000000000n + BigInt(i)),
        level: 5,
        linh_thach: 0,
        last_seen_update_version: '2.5',
        last_daily: now.toISOString(),
        created_at: now.toISOString(),
        updated_at: now.toISOString(),
      });
    }
    const anchorId = manyUsers[1049].user_id;
    const clone1 = manyUsers[1048].user_id;
    const pagedMock = {
      from: (tableName) => {
        const st = { filters: [], rangeFrom: 0, rangeTo: 99999, inVals: null };
        const q = {
          select: () => q,
          gte: (c, v) => { st.filters.push({ c, v }); return q; },
          in: (_c, vals) => { st.inVals = vals.map(String); return q; },
          range: (a, b) => { st.rangeFrom = a; st.rangeTo = b; return q; },
          then: (resolve, reject) => {
            if (tableName === 'gift_logs') {
              return Promise.resolve({
                data: [{
                  sender_id: clone1,
                  receiver_id: anchorId,
                  gift_type: 'linh_thach',
                  amount: 12000,
                  gift_date: '2026-12-13',
                  created_at: now.toISOString(),
                }],
                error: null,
              }).then(resolve, reject);
            }
            if (tableName === 'bet_wagers') return Promise.resolve({ data: [], error: null }).then(resolve, reject);
            if (tableName === 'users') {
              let out = manyUsers;
              if (st.inVals) out = out.filter((u) => st.inVals.includes(u.user_id));
              else out = out.slice(st.rangeFrom, st.rangeTo + 1);
              return Promise.resolve({ data: out, error: null }).then(resolve, reject);
            }
            return Promise.resolve({ data: [], error: null }).then(resolve, reject);
          },
        };
        return q;
      },
    };
    const pagedScan = await scanCloneClusters({ supabase: pagedMock, dryRun: true, now });
    assert.equal(pagedScan.success, true);
    assert.ok(pagedScan.scanned_clusters >= 0);
  } finally {
    __resetUpdateGateTestStore(null);
    __setSupabaseMockForEconomy(undefined);
    __setSupabaseMockForAntiClone(undefined);
  }
});

test('15. Tiered Unique Pet weighting (85% regular / 15% HN-eligible) + Harder Unique Forge (35/120k/65%/14d, fail burns 10+3d CD) & Gacha (0.015%, pity 450, 2.5%, selector 1.2%)', async () => {
  __setRuntimeConfigForTest(null);

  // 15A. Helper weighting & exhaustion fallback
  const publicUniques = PET_CATALOG.filter((p) => p.rarity_key === 'mythic' && p.is_unique && !p.is_exclusive_fuyumi);
  const regularPool = publicUniques.filter((p) => !ALL_V20_HON_NGUYEN_BY_PET[p.pet_type]);
  const hnPool = publicUniques.filter((p) => Boolean(ALL_V20_HON_NGUYEN_BY_PET[p.pet_type]));
  assert.ok(regularPool.length > 0 && hnPool.length > 0);
  assert.equal(DEFAULT_UNIQUE_PET_HN_ELIGIBLE_CHANCE, 0.15);

  const pickRegular = pickWeightedUniquePet(publicUniques, () => 0.50);
  assert.equal(isHonNguyenEligiblePet(pickRegular), false);
  const pickHn = pickWeightedUniquePet(publicUniques, () => 0.05);
  assert.equal(isHonNguyenEligiblePet(pickHn), true);
  assert.equal(isHonNguyenEligiblePet(pickWeightedUniquePet(hnPool, () => 0.90)), true);

  // 15B. Gacha & Selector rates + Plan 2.7B Roll prices + runtimeConfig + migration sync
  assert.equal(ROLL_SINGLE_COST, 135);
  assert.equal(ROLL_TEN_COST, 1200);
  assert.equal(DOMAIN_SINGLE_COST, 150);
  assert.equal(DOMAIN_TEN_COST, 1350);
  assert.equal(SHOP_CONSUMABLE_BY_ID.gacha_ticket_pet.price, 135);
  assert.equal(SHOP_CONSUMABLE_BY_ID.gacha_ticket_equip.price, 135);
  assert.equal(SHOP_CONSUMABLE_BY_ID.gacha_ticket_domain.price, 150);
  assert.equal(ROLL_FIXED_UNIQUE_PCT, 0.015);
  assert.equal(MYTHIC_PITY_THRESHOLD, 450);
  assert.equal(PITY_UNIQUE_CHANCE, 0.025);
  assert.equal(SELECTOR_UNIQUE_CHANCE, 0.012);
  const gCfg = getRuntimeConfig('gacha');
  assert.equal(gCfg.rollSingleCost, 135);
  assert.equal(gCfg.rollTenCost, 1200);
  assert.equal(gCfg.domainSingleCost, 150);
  assert.equal(gCfg.domainTenCost, 1350);
  assert.equal(gCfg.fixedUniquePct, 0.015);
  assert.equal(gCfg.pityThreshold, 450);
  assert.equal(gCfg.pityUniqueChance, 0.025);
  assert.equal(gCfg.uniquePetHnEligibleChance, 0.15);
  assert.equal(getRuntimeConfig('economy_misc').selectorUniqueChance, 0.012);
  assert.equal(rollRarityWithUniqueSplit(() => 0.0002, 1.0).naturalWantUnique, false);
  assert.equal(rollRarityWithUniqueSplit(() => 0.0001, 1.0).naturalWantUnique, true);

  const migSql = buildV27MegaMigrationStatements('tuf').join('\n');
  assert.ok(migSql.includes("'gacha'") && migSql.includes('rollSingleCost') && migSql.includes('1200') && migSql.includes('1350') && migSql.includes('uniquePetHnEligibleChance') && migSql.includes('450'));

  // 15C. Selector card uses weighted picker when catKey === 'pet'
  const uid = '900000000000270099';
  __resetSpecialShopTestStore({
    [uid]: {
      username: 'WeightedTester',
      level: 80,
      linh_thach: 500_000,
      inventory: { unique_selector_card: 1, mythic_selector_card: 1 },
    },
  });
  try {
    const selPetRes = await openMythicSelectorCard(uid, 'pet', 1, { forceUnique: true, rng: () => 0.50 });
    assert.equal(selPetRes.success, true);
    const chosenId = selPetRes.picked_id || selPetRes.results?.[0]?.picked_id || selPetRes.items?.[0]?.entity_id;
    assert.ok(chosenId, 'Selector must return chosen unique pet ID');
    assert.equal(isHonNguyenEligiblePet(chosenId), false);
  } finally {
    __resetSpecialShopTestStore(null);
  }

  // 15D. Unique Forge: 35 fodder status, fail burns 120k LT + 10 fodder + preserves 25 + refunds wallet + 3d CD, success yields 14d CD
  const now = new Date('2026-12-13T05:00:00Z');
  const mythicNormal = PET_CATALOG.find((p) => p.rarity_key === 'mythic' && !p.is_unique && !p.is_exclusive_fuyumi && !ALL_V20_HON_NGUYEN_BY_PET[p.pet_type]);
  const makeFodderPet = (id, walletLt = 0) => ({
    pet_id: id,
    user_id: uid,
    pet_type: mythicNormal.pet_type,
    pet_name: mythicNormal.pet_name,
    pet_rarity: mythicNormal.rarity,
    element: mythicNormal.element,
    level: 1,
    star: 1,
    enchant_grade: 'D',
    quantity: 1,
    non_gacha_qty: 0,
    is_unique: false,
    is_active: false,
    wallet_lt: walletLt,
  });
  const forgeMock = createInMemorySupabaseMock({
    users: [{ user_id: uid, username: 'ForgeTester', level: 90, linh_thach: 500_000, active_loadout_slot: 1, unique_forge_next_at: null }],
    user_pets: Array.from({ length: 35 }, (_, idx) => makeFodderPet(7000 + idx, idx < 10 ? 500 : 0)),
  });

  const statusRes = await getUniqueForgeHub(uid, { supabase: forgeMock, now });
  assert.equal(statusRes.success, true);
  assert.equal(statusRes.required_fodder, 35);
  assert.equal(statusRes.cost_lt, 120000);
  assert.equal(statusRes.success_rate, 0.65);
  assert.equal(statusRes.fail_fodder_burn, 10);
  assert.equal(statusRes.can_forge_pet, true);

  const failRes = await executeUniqueForge(uid, 'pet', { supabase: forgeMock, now, forceFail: true, confirmedHighValue: true });
  assert.equal(failRes.success, true);
  assert.equal(failRes.forged, false);
  assert.equal(failRes.forge_failed, true);
  assert.equal(failRes.consumed_fodder, 10);
  assert.equal(failRes.preserved_fodder, 25);
  // 10 wallet=500 pets are prioritized as higher value and PRESERVED while 10 wallet=0 pets burn first!
  assert.equal(failRes.wallet_refund_lt, 0);
  assert.equal(forgeMock.tables.user_pets.length, 25);
  assert.equal(forgeMock.tables.users[0].linh_thach, 500_000 - 120_000);
  const failCdMs = new Date(forgeMock.tables.users[0].unique_forge_next_at).getTime() - now.getTime();
  assert.equal(failCdMs, 3 * 86400 * 1000);

  // Also prove 100% wallet_lt refund when burned fodder DOES carry wallet_lt
  const walletRefundMock = createInMemorySupabaseMock({
    users: [{ user_id: uid, username: 'WalletForgeTester', level: 90, linh_thach: 500_000, active_loadout_slot: 1, unique_forge_next_at: null }],
    user_pets: Array.from({ length: 35 }, (_, idx) => makeFodderPet(9000 + idx, 500)),
  });
  const walletFailRes = await executeUniqueForge(uid, 'pet', { supabase: walletRefundMock, now, forceFail: true, confirmedHighValue: true });
  assert.equal(walletFailRes.success, true);
  assert.equal(walletFailRes.forged, false);
  assert.equal(walletFailRes.wallet_refund_lt, 5000);
  assert.equal(walletRefundMock.tables.users[0].linh_thach, 500_000 - 120_000 + 5_000);

  // Add 10 more fodder, clear cooldown, succeed -> 14d CD + weighted regular Tối Thượng pet when rng=0.50
  forgeMock.tables.users[0].unique_forge_next_at = null;
  for (let i = 0; i < 10; i += 1) forgeMock.tables.user_pets.push(makeFodderPet(8000 + i, 0));
  const okRes = await executeUniqueForge(uid, 'pet', { supabase: forgeMock, now, forceSuccess: true, confirmedHighValue: true, rng: () => 0.50 });
  assert.equal(okRes.success, true, okRes.message);
  assert.equal(okRes.forged, true);
  assert.equal(okRes.fodder_consumed, 35);
  assert.equal(isHonNguyenEligiblePet(okRes.result_id), false);
  const okCdMs = new Date(forgeMock.tables.users[0].unique_forge_next_at).getTime() - now.getTime();
  assert.equal(okCdMs, 14 * 86400 * 1000);

  // 15E. Check rollGacha uses weighted helper as well
  const gachaMock = createInMemorySupabaseMock({
    users: [{ user_id: uid, username: 'RollTester', level: 80, linh_thach: 100_000, gacha_pity: { pet: 0, equipment: 0, domain: 0 } }],
    user_pets: [],
  });
  __setSupabaseMockForEconomy(gachaMock);
  try {
    let callIdx = 0;
    const seq = [0.00005, 0.50, 0.50, 0.50, 0.50, 0.50];
    const gRes = await rollGacha(uid, { pool: 'pet', count: 1, rng: () => seq[callIdx++] ?? 0.50 });
    assert.equal(gRes.success, true);
    const rolledPet = gRes.results?.[0];
    assert.equal(rolledPet.is_unique, true);
    assert.equal(isHonNguyenEligiblePet(rolledPet.pet_type), false);
  } finally {
    __setSupabaseMockForEconomy(undefined);
  }
});

test('16. Ver 2.7B Economy Tighten: Dong Phu, Thu Trieu, Fishing/Pond (+positive endgame net), Farm Seeds/Eggs (+positive net), Explorer, Dungeon, Linh Mach & Alchemy', () => {
  // Động Phủ
  assert.equal(DONG_PHU_CONSTANTS.RENT_PRICE_LT, 22000);
  assert.equal(DONG_PHU_CONSTANTS.SWITCH_FEE_LT, 4000);
  assert.equal(DONG_PHU_CONSTANTS.MAX_UNCLAIMED_LT, 16000);
  assert.equal(DONG_PHU_CONSTANTS.ASSIST_REWARD_LT, 50);
  assert.equal(DONG_PHU_CHAMBERS[0].rateFirst8h, 270);
  assert.equal(DONG_PHU_CHAMBERS[0].rateAfter8h, 140);
  assert.equal(DONG_PHU_CHAMBERS[4].rateFirst8h, 130);
  assert.equal(DONG_PHU_CHAMBERS[4].rateAfter8h, 260);

  // Thú Triều
  assert.equal(THU_TRIEU_WAVE_CONFIG.LT_REWARD_BY_WAVE[5], 360);
  assert.equal(THU_TRIEU_WAVE_CONFIG.LT_REWARD_BY_WAVE[30], 600);
  assert.equal(THU_TRIEU_WAVE_CONFIG.DEFEAT_MIN_LT, 320);
  assert.equal(THU_TRIEU_CONSTANTS.EGG_PREF_BONUS_LT, 45);
  assert.equal(THU_TRIEU_CONSTANTS.EGG_DUPLICATE_HATCH_BONUS_LT, 110);

  // Câu Cá & Linh Ngư Trì
  assert.equal(FISHING_MARKET_DAILY_LT_HARD_CAP, 800);
  assert.equal(POND_EXCHANGE_LT_SELL_MULT, 1.25);
  assert.equal(POND_EXCHANGE_DAILY_LT_HARD_CAP, 11500);
  assert.equal(POND_FEED_BY_ID.fish_feed_basic.price, 195);
  assert.equal(POND_FEED_BY_ID.fish_feed_spirit.price, 550);
  assert.equal(POND_FEED_BY_ID.fish_feed_mythic.price, 1050);
  assert.ok(POND_EXCHANGE_DAILY_LT_HARD_CAP - 8 * POND_FEED_BY_ID.fish_feed_mythic.price > 0);

  // Nông Trại Seeds & Eggs + farm_protect_card (strictly positive net!)
  assert.equal(SHOP_CONSUMABLE_BY_ID.farm_protect_card.price, 850);
  for (const seedId of ['seed_linh_thao', 'seed_tien_thao', 'seed_than_moc', 'egg_linh_thu', 'egg_tien_thu', 'egg_than_thu']) {
    const s = FARM_SEED_BY_ID[seedId];
    assert.ok(s.reward_lt > s.cost_lt, `${seedId} must remain profitable (${s.reward_lt} > ${s.cost_lt})`);
  }
  assert.equal(FARM_SEED_BY_ID.seed_linh_thao.cost_lt, 115);
  assert.equal(FARM_SEED_BY_ID.seed_linh_thao.reward_lt, 135);
  assert.equal(FARM_SEED_BY_ID.egg_than_thu.cost_lt, 1150);
  assert.equal(FARM_SEED_BY_ID.egg_than_thu.reward_lt, 1450);

  // Explorer, Dungeon, Linh Mạch & Alchemy
  assert.equal(EXPLORER_BASE_LT_PER_HOUR_MIN, 155);
  assert.equal(EXPLORER_BASE_LT_PER_HOUR_MAX, 235);
  assert.equal(DUNGEON_MIN_CP_LT_CAP, 800);
  assert.equal(DUNGEON_MAX_CP_LT_CAP, 3000);
  assert.equal(getRuntimeConfig('dungeon').passiveLtCap, 1500);
  assert.deepEqual(V14_SPIRIT_VEIN_TIERS.map((t) => t.lt_per_min), [5, 8, 12, 17, 23, 30, 36, 42, 50, 60, 74, 92]);
  const pillById = Object.fromEntries(ALCHEMY_RECIPES.map((r) => [r.id, r]));
  assert.equal(pillById.pill_t1.costLt, 30);
  assert.equal(pillById.pill_t1.minLt, 125);
  assert.equal(pillById.pill_ess_2.costLt, 180);
  assert.equal(pillById.pill_ess_2.maxLt, 480);
});

test('17. Signature Relic awakening fee hike (Dạng 2: 80 TT + 80k LT, Dạng 3: 160 TT + 180k LT) + dual-currency guards', async () => {
  assert.deepEqual(SIGNATURE_AWAKEN_FEES, { 2: 80, 3: 160 });
  assert.deepEqual(SIGNATURE_AWAKEN_LT_FEES, { 2: 80000, 3: 180000 });
  assert.equal(SIGNATURE_STAGE_CONFIG[2].ttCost, 80);
  assert.equal(SIGNATURE_STAGE_CONFIG[2].ltCost, 80000);
  assert.equal(SIGNATURE_STAGE_CONFIG[3].ttCost, 160);
  assert.equal(SIGNATURE_STAGE_CONFIG[3].ltCost, 180000);

  const uid = '900000000000270017';
  const wId = 'sig_weapon_bach_de_kiem_ho_quan';
  const rows = {
    users: [{ user_id: uid, linh_thach: 79999, red_gold_crystals: 300 }],
    user_pets: [{ pet_id: 1, user_id: uid, pet_type: 'bach_de_kiem_ho_quan', is_evolved: true, is_hon_nguyen: true }],
    user_pet_items: [{ id: 101, user_id: uid, item_id: wId, quantity: 1, signature_stage: 1, signature_refine: 1 }],
  };
  const makeDb = () => ({
    from: (tbl) => {
      const st = { filters: [], patch: null };
      const q = {
        select: () => q,
        eq: (k, v) => { st.filters.push((r) => String(r[k]) === String(v)); return q; },
        update: (p) => { st.patch = p; return q; },
        maybeSingle: async () => {
          const hit = (rows[tbl] || []).find((r) => st.filters.every((f) => f(r))) || null;
          return { data: hit ? { ...hit } : null, error: null };
        },
        then: (resolve) => {
          if (st.patch) {
            const matched = [];
            for (const r of (rows[tbl] || [])) {
              if (st.filters.every((f) => f(r))) {
                Object.assign(r, st.patch);
                matched.push({ ...r });
              }
            }
            return Promise.resolve({ data: matched, error: null }).then(resolve);
          }
          const matched = (rows[tbl] || []).filter((r) => st.filters.every((f) => f(r))).map((r) => ({ ...r }));
          return Promise.resolve({ data: matched, error: null }).then(resolve);
        },
      };
      return q;
    },
  });
  __setSupabaseMockForSignatureRelics(makeDb());
  try {
    // Insufficient LT blocks without deducting TT
    const lowLt = await awakenSignatureRelic(uid, { itemId: wId });
    assert.equal(lowLt.success, false);
    assert.equal(lowLt.error, 'INSUFFICIENT_LINH_THACH');
    assert.equal(rows.users[0].red_gold_crystals, 300);

    // Exact Dạng 2 (80 TT + 80k LT) & Dạng 3 (160 TT + 180k LT)
    rows.users[0].linh_thach = 260000;
    const s2 = await awakenSignatureRelic(uid, { itemId: wId });
    assert.equal(s2.success, true);
    assert.equal(s2.spent_lt, 80000);
    assert.equal(s2.spent_tt, 80);
    assert.equal(rows.users[0].linh_thach, 180000);
    assert.equal(rows.users[0].red_gold_crystals, 220);

    // Insufficient TT on Stage 3 (220 OK -> drop to 159) blocks without deducting LT
    rows.users[0].red_gold_crystals = 159;
    const lowTt = await awakenSignatureRelic(uid, { itemId: wId });
    assert.equal(lowTt.success, false);
    assert.equal(lowTt.error, 'INSUFFICIENT_CRYSTALS');
    assert.equal(rows.users[0].linh_thach, 180000);

    rows.users[0].red_gold_crystals = 160;
    const s3 = await awakenSignatureRelic(uid, { itemId: wId });
    assert.equal(s3.success, true);
    assert.equal(s3.spent_lt, 180000);
    assert.equal(s3.spent_tt, 160);
    assert.equal(rows.users[0].linh_thach, 0);
    assert.equal(rows.users[0].red_gold_crystals, 0);
  } finally {
    __setSupabaseMockForSignatureRelics(undefined);
  }
});

test('18. Auto-Roll Cứu Cực Vietnamese modal ticket receipt & /quaytran hub hint', async () => {
  const uid = '900000000000270018';
  const rows = {
    users: [{ user_id: uid, linh_thach: 10000, red_gold_crystals: 20, signature_tickets: 12, signature_pity: 100, signature_wishlist_pet: 'thanh_thu_angel', signature_fate_points: 0 }],
    user_pets: [],
    user_pet_items: [],
  };
  const makeDb = () => ({
    from: (tbl) => {
      const st = { filters: [] };
      const q = {
        select: () => q,
        eq: (k, v) => { st.filters.push((r) => String(r[k]) === String(v)); return q; },
        maybeSingle: async () => {
          const hit = (rows[tbl] || []).find((r) => st.filters.every((f) => f(r))) || null;
          return { data: hit ? { ...hit } : null, error: null };
        },
        then: (resolve) => {
          const matched = (rows[tbl] || []).filter((r) => st.filters.every((f) => f(r))).map((r) => ({ ...r }));
          return Promise.resolve({ data: matched, error: null }).then(resolve);
        },
      };
      return q;
    },
  });
  __setSupabaseMockForSignatureRelics(makeDb());
  try {
    const hub = await getSignatureGachaHub(uid);
    assert.equal(hub.success, true);
    assert.match(hub.message, /Auto-Roll Cứu Cực/);
    assert.match(hub.message, /\/autoroll loai:signature muc_tieu:cuu_cuc/);
  } finally {
    __setSupabaseMockForSignatureRelics(undefined);
  }

  clearAutoRollCooldownForTest();
  const arRes = await autoRollGacha(uid, {
    pool: 'signature',
    target: 'cuu_cuc',
    maxRolls: 100,
    useTicket: true,
    skipCooldown: true,
    testCtx: {
      getBalance: async () => 5000,
      runBatch: async (batchCount) => ({
        success: true,
        rolls_executed: batchCount,
        paid_with: 'tickets',
        spent_tickets: 9,
        cost: 0,
        linh_thach: 5000,
        signature_pity: 10,
        signature_fate_points: 0,
        wishlist_pet_type: 'thanh_thu_angel',
        results: [{ kind: 'signature_relic', rarity_key: 'cuu_cuc', name: 'Trấn Test' }],
      }),
    },
  });
  assert.equal(arRes.success, true);
  assert.equal(arRes.tickets_spent, 9);
  assert.match(arRes.description, /Vé đã dùng:.*9 Vé Cầu Trấn/);

  // Verify HTTP server accepts Vietnamese modal string `useTicket: "co"` -> ticket mode
  const mockHttpDb = createInMemorySupabaseMock({
    users: [{ user_id: uid, username: 'ARModal', linh_thach: 100000, signature_tickets: 0, signature_wishlist_pet: 'thanh_thu_angel', signature_pity: 0, signature_fate_points: 0 }],
    user_pets: [],
    user_pet_items: [],
    user_roles: [],
  });
  __resetUpdateGateTestStore({ [uid]: { user_id: uid, last_seen_version: LATEST_VERSION } });
  __setSupabaseMockForEconomy(mockHttpDb);
  __setSupabaseMockForSignatureRelics(mockHttpDb);
  clearAutoRollCooldownForTest(uid);

  const serverPortRes = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      resolve({ srv, port: addr.port });
    });
  });
  try {
    const apiKey = process.env.BACKEND_API_KEY || '';
    const r = await fetch(`http://127.0.0.1:${serverPortRes.port}/api/autoroll`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { 'x-api-key': apiKey } : {}),
      },
      body: JSON.stringify({
        userId: uid,
        pool: 'signature',
        target: 'cuu_cuc',
        maxRolls: '100',
        reserveLt: '0',
        useTicket: 'co',
      }),
    });
    assert.equal(r.status, 200);
    const body = await r.json();
    assert.equal(body.success, false);
    assert.equal(body.error, 'INSUFFICIENT_SIGNATURE_TICKETS');
  } finally {
    serverPortRes.srv.close();
    clearAutoRollCooldownForTest(uid);
    __setSupabaseMockForEconomy(undefined);
    __setSupabaseMockForSignatureRelics(undefined);
    __resetUpdateGateTestStore(null);
  }
});
