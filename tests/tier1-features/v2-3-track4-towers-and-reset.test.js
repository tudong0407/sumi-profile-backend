/**
 * tests/tier1-features/v2-3-track4-towers-and-reset.test.js
 * Ver 2.3 Wave 3B (Track 4 Tasks 13 & 14):
 * - Task 13: 3 Reset Cards in SPECIAL_CONSUMABLES (price 0, max_stack 10, excluded from shop/exchange/gift),
 *   /use (USABLE_ITEM_IDS 17 -> 20 + aliases) & /equip dispatch, strict anti-exploit preconditions,
 *   UTC+7 midnight rollover, weekly caps, preserved best_stage, never deleting dungeon_runs (no 23505),
 *   retreatDungeonRun F1 weekly quest block, atomic rollback on DB failure, and real max_stack enforcement.
 * - Task 14: Centralized v23ResetDropCatalog.js + Monte Carlo statistical check (N = 20,000 trials/mode,
 *   strict 0% self-drop on tournament/dungeon/team_tower) + per-service drop wiring across all 10 modes
 *   (including all 4 Sinh Hoạt events: /quanli, /farm 24h, /luyendan Tier 4, /linhmach S+).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

import {
  SPECIAL_CONSUMABLES,
  SHOP_CONSUMABLES,
  SHOP_CONSUMABLE_BY_ID,
  ALL_CONSUMABLE_BY_ID,
  EXCHANGE_ITEMS,
  EXCHANGE_ITEM_BY_ID,
  resolveItemMaxStack,
} from '../../src/data/catalog.js';
import { em } from '../../src/config/emojiHelper.js';
import { lookupInfo } from '../../src/services/infoService.js';
import { GIFT_ALLOWED_ITEMS, sendGift } from '../../src/services/economyService.js';
import {
  CROSS_MODE_RESET_DROP_MATRIX,
  RESET_CARD_IDS,
  RESET_CARD_MAX_STACK,
  SPIRIT_VEIN_SP_PLUS_TIERS,
  rollCrossModeResetCard,
  grantInventoryItemCapped,
  tryGrantResetCardDrop,
} from '../../src/data/v23ResetDropCatalog.js';
import {
  USABLE_ITEM_IDS,
  normalizeUseItemId,
  useConsumableItem,
  __setSupabaseMockForUse,
} from '../../src/services/useService.js';
import { equipTarget, __setSupabaseMockForInventory } from '../../src/services/inventoryService.js';
import {
  getTeamTowerHub,
  challengeTeamTower,
  resetTeamTowerAttempts,
} from '../../src/services/teamTowerService.js';
import {
  getDungeonHub,
  startDungeonRun,
  chooseDungeonDoor,
  retreatDungeonRun,
  useDungeonResetCard,
  __resetDungeonTestStore,
  __setSupabaseMockForDungeon,
} from '../../src/services/dungeonService.js';
import {
  getOrResumeTournamentHub,
  startTournamentRun,
  cashoutTournamentRun,
  useTournamentResetCard,
} from '../../src/services/tournamentService.js';
import {
  __resetQuestTestStore,
  __getQuestTestState,
  __setSupabaseMockForQuest,
  getVnDateKey,
  getVnWeekKey,
  addInventoryItem,
  challengeTower,
  claimWeeklyQuests,
} from '../../src/services/questService.js';
import { claimExpedition, __setSupabaseMockForExplorer } from '../../src/services/explorerService.js';
import { fightSeaBoss } from '../../src/services/fishingService.js';
import {
  __resetQuanliTestStore,
  __setSupabaseMockForQuanli,
  startQuanliActiveShift,
  resolveQuanliActiveShift,
  __getQuanliTestState,
} from '../../src/services/quanliService.js';
import { harvestAllPlots, __setSupabaseMockForFarm } from '../../src/services/farmService.js';
import {
  __resetAlchemyTestStore,
  __setSupabaseMockForAlchemy,
  __getAlchemyTestInventory,
  startBrew,
  harvestBatch,
} from '../../src/services/alchemyService.js';
import { ALCHEMY_RECIPE_BY_ID, computeBrewDurationMs } from '../../src/data/v161AlchemyCatalog.js';
import {
  settleVeinIncomeSegment,
  settleExpiredSpiritVeins,
  __setSupabaseMockForSpiritVein,
} from '../../src/services/spiritVeinService.js';
import {
  buyDailyShopSlot,
  __setSupabaseMockForDailyShop,
} from '../../src/services/dailyShopService.js';
import { DUNGEON_BOSSES } from '../../src/data/v19DungeonCatalog.js';

const UNICODE_EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

/**
 * Self-contained Supabase mock supporting chained filters, insert/upsert/update/delete,
 * dungeon_runs UNIQUE(user_id, date_key, run_number) 23505 enforcement, atomic ledger RPCs,
 * and injectable per-table write failures for atomic rollback verification.
 */
function createMockSupabase(initialTables = {}, opts = {}) {
  const state = {
    users: [],
    user_profiles: [],
    user_pets: [],
    user_pet_items: [],
    user_domains: [],
    user_inventory: [],
    user_roles: [],
    user_frames: [],
    user_loadouts: [],
    user_quests: [],
    user_team_tower: [],
    user_shop_staff: [],
    dungeon_runs: [],
    dungeon_pity_claims: [],
    tournament_runs: [],
    tournament_participants: [],
    user_tournament_daily: [],
    explorer_expeditions: [],
    explorer_map_drops: [],
    user_fishing_profiles: [],
    user_fish_dex: [],
    server_fish_records: [],
    user_quanli_profiles: [],
    user_farm_plots: [],
    user_alchemy_profiles: [],
    user_alchemy_slots: [],
    spirit_vein_sessions: [],
    clans: [],
    daily_shop_rotations: [],
    daily_shop_purchases: [],
    battle_logs: [],
    v20_pity_claims: [],
  };
  for (const [k, rows] of Object.entries(initialTables)) {
    state[k] = (rows || []).map((r) => structuredClone(r));
  }

  let autoSeq = 1000;
  const writeHooks = opts.writeHooks || {};
  const rpcHandlers = opts.rpcHandlers || {};
  const writeLog = [];

  const CONFLICTS = {
    users: ['user_id'],
    user_inventory: ['user_id', 'item_id'],
    user_quests: ['user_id'],
    user_team_tower: ['user_id'],
    user_tournament_daily: ['user_id', 'date_key'],
    dungeon_runs: ['id'],
    dungeon_pity_claims: ['user_id'],
    user_frames: ['user_id', 'frame_id'],
    v20_pity_claims: ['user_id'],
    daily_shop_rotations: ['date_key'],
    daily_shop_purchases: ['date_key', 'user_id', 'slot_index'],
    user_fishing_profiles: ['user_id'],
    user_fish_dex: ['user_id', 'fish_id'],
    server_fish_records: ['fish_id'],
    user_quanli_profiles: ['user_id'],
  };

  function getRows(table) {
    if (!state[table]) state[table] = [];
    return state[table];
  }

  function cloneRows(rows) {
    return rows.map((r) => structuredClone(r));
  }

  function applyOp(table, op, payload, filters, extra = {}) {
    writeLog.push({ table, op, payload: structuredClone(payload), filters: structuredClone(filters) });
    if (typeof writeHooks[table] === 'function') {
      const hookRes = writeHooks[table]({ table, op, payload, filters, state });
      if (hookRes?.throwError) throw new Error(hookRes.throwError);
      if (hookRes?.error) return { data: null, error: hookRes.error };
    }

    const rows = getRows(table);
    const matchRow = (r) => filters.every((f) => {
      const val = r?.[f.col];
      if (f.kind === 'eq') return String(val ?? '') === String(f.val ?? '') || val === f.val;
      if (f.kind === 'neq') return !(String(val ?? '') === String(f.val ?? '') || val === f.val);
      if (f.kind === 'in') return (f.vals || []).some((v) => String(val ?? '') === String(v ?? '') || val === v);
      if (f.kind === 'gte') return val >= f.val;
      if (f.kind === 'lte') return val <= f.val;
      if (f.kind === 'gt') return val > f.val;
      if (f.kind === 'lt') return val < f.val;
      return true;
    });

    if (op === 'insert') {
      const list = Array.isArray(payload) ? payload : [payload];
      const inserted = [];
      for (const item of list) {
        const rec = structuredClone(item);
        if (table === 'dungeon_runs') {
          if (rec.id === undefined) rec.id = ++autoSeq;
          const dup = rows.find(
            (r) => String(r.user_id) === String(rec.user_id)
              && String(r.date_key) === String(rec.date_key)
              && Number(r.run_number) === Number(rec.run_number),
          );
          if (dup) {
            return {
              data: null,
              error: { code: '23505', message: 'duplicate key value violates unique constraint "dungeon_runs_user_id_date_key_run_number_key"' },
            };
          }
        }
        if (table === 'user_inventory') {
          const dup = rows.find((r) => String(r.user_id) === String(rec.user_id) && String(r.item_id) === String(rec.item_id));
          if (dup) {
            return { data: null, error: { code: '23505', message: 'duplicate user_inventory' } };
          }
        }
        rows.push(rec);
        inserted.push(rec);
      }
      return { data: cloneRows(inserted), error: null };
    }

    if (op === 'upsert') {
      const list = Array.isArray(payload) ? payload : [payload];
      const conflictCols = String(extra.onConflict || (CONFLICTS[table] || ['id']).join(','))
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const saved = [];
      for (const item of list) {
        const rec = structuredClone(item);
        const existingIdx = rows.findIndex((r) => conflictCols.every((c) => String(r?.[c] ?? '') === String(rec?.[c] ?? '')));
        if (existingIdx >= 0) {
          rows[existingIdx] = { ...rows[existingIdx], ...rec };
          saved.push(rows[existingIdx]);
        } else {
          if (table === 'dungeon_runs' && rec.id === undefined) rec.id = ++autoSeq;
          rows.push(rec);
          saved.push(rec);
        }
      }
      return { data: cloneRows(saved), error: null };
    }

    if (op === 'update') {
      const matched = [];
      for (let i = 0; i < rows.length; i += 1) {
        if (matchRow(rows[i])) {
          rows[i] = { ...rows[i], ...structuredClone(payload) };
          matched.push(rows[i]);
        }
      }
      return { data: cloneRows(matched), error: null };
    }

    if (op === 'delete') {
      const kept = [];
      const deleted = [];
      for (const r of rows) {
        if (matchRow(r)) deleted.push(r);
        else kept.push(r);
      }
      state[table] = kept;
      return { data: cloneRows(deleted), error: null };
    }

    let matched = rows.filter(matchRow);
    if (extra.orderBy) {
      const { col, ascending } = extra.orderBy;
      matched = [...matched].sort((a, b) => {
        const av = a?.[col];
        const bv = b?.[col];
        if (av === bv) return 0;
        const cmp = av < bv ? -1 : 1;
        return ascending ? cmp : -cmp;
      });
    }
    if (Number.isFinite(extra.limitNum)) {
      matched = matched.slice(0, extra.limitNum);
    }
    return { data: cloneRows(matched), error: null };
  }

  function makeQuery(table) {
    let op = 'select';
    let payload = null;
    let extra = {};
    const filters = [];
    let expectSingle = null; // null | 'single' | 'maybeSingle'

    const q = {
      select() {
        return q;
      },
      insert(data) {
        op = 'insert';
        payload = data;
        return q;
      },
      upsert(data, optsArg = {}) {
        op = 'upsert';
        payload = data;
        extra = { ...extra, ...optsArg };
        return q;
      },
      update(data) {
        op = 'update';
        payload = data;
        return q;
      },
      delete() {
        op = 'delete';
        return q;
      },
      eq(col, val) {
        filters.push({ kind: 'eq', col, val });
        return q;
      },
      neq(col, val) {
        filters.push({ kind: 'neq', col, val });
        return q;
      },
      in(col, vals) {
        filters.push({ kind: 'in', col, vals });
        return q;
      },
      gte(col, val) {
        filters.push({ kind: 'gte', col, val });
        return q;
      },
      lte(col, val) {
        filters.push({ kind: 'lte', col, val });
        return q;
      },
      gt(col, val) {
        filters.push({ kind: 'gt', col, val });
        return q;
      },
      lt(col, val) {
        filters.push({ kind: 'lt', col, val });
        return q;
      },
      order(col, optsArg = {}) {
        extra.orderBy = { col, ascending: optsArg.ascending !== false };
        return q;
      },
      limit(n) {
        extra.limitNum = Number(n);
        return q;
      },
      maybeSingle() {
        expectSingle = 'maybeSingle';
        return q;
      },
      single() {
        expectSingle = 'single';
        return q;
      },
      then(resolve, reject) {
        try {
          const res = applyOp(table, op, payload, filters, extra);
          if (res.error) {
            return Promise.resolve(res).then(resolve, reject);
          }
          if (expectSingle === 'maybeSingle') {
            const first = Array.isArray(res.data) ? (res.data[0] || null) : res.data;
            return Promise.resolve({ data: first, error: null }).then(resolve, reject);
          }
          if (expectSingle === 'single') {
            const first = Array.isArray(res.data) ? (res.data[0] || null) : res.data;
            return Promise.resolve(first ? { data: first, error: null } : { data: null, error: { code: 'PGRST116', message: 'not found' } }).then(resolve, reject);
          }
          return Promise.resolve(res).then(resolve, reject);
        } catch (err) {
          return Promise.reject(err).then(resolve, reject);
        }
      },
    };
    return q;
  }

  return {
    state,
    writeLog,
    from(table) {
      return makeQuery(table);
    },
    async rpc(fnName, params = {}) {
      if (typeof rpcHandlers[fnName] === 'function') {
        return rpcHandlers[fnName](params, state);
      }
      if (fnName === 'rpc_quanli_atomic_bond_add') {
        const pet = state.user_pets.find((p) => Number(p.pet_id) === Number(params.p_pet_id) && String(p.user_id) === String(params.p_user_id));
        if (!pet) return { data: [{ ok: false, error: 'PET_NOT_FOUND' }], error: null };
        const pts = Number(pet.affection_points || 0) + Number(params.p_points || 0);
        pet.affection_points = pts;
        return { data: [{ ok: true, affection_points: pts, affection_tier: Number(pet.affection_tier || 1) }], error: null };
      }
      return {
        data: null,
        error: { code: 'PGRST202', message: `Could not find the function public.${fnName} in the schema cache` },
      };
    },
  };
}

function createMulberry32(seed = 20261205) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function getInvQty(sb, uid, itemId) {
  const row = (sb.state.user_inventory || []).find(
    (r) => String(r.user_id) === String(uid) && String(r.item_id) === String(itemId),
  );
  return Math.max(0, Number(row?.quantity || 0));
}

function buildStrongPetsAndLoadout(uid) {
  return {
    user_pets: [
      { pet_id: 11, user_id: uid, pet_type: 'hon_don_chi_to_long', pet_name: 'ToLong', element: 'Hỗn Độn', pet_rarity: 'Tối Thượng', level: 100, star: 10, atk: 60000, def: 40000, spd: 40000, power_score: 5000000, enchant_grade: 'S', is_evolved: true, is_hon_nguyen: true, is_active: true, status: 'ready', discontent: 0, quantity: 1, affection_points: 100, affection_tier: 1 },
      { pet_id: 12, user_id: uid, pet_type: 'thai_so_cuu_phuong_hoang', pet_name: 'CuuPhuong', element: 'Hỏa', pet_rarity: 'Tối Thượng', level: 100, star: 10, atk: 55000, def: 35000, spd: 38000, power_score: 4500000, enchant_grade: 'S', is_evolved: true, is_hon_nguyen: true, is_active: false, status: 'ready', discontent: 0, quantity: 1, affection_points: 100, affection_tier: 1 },
      { pet_id: 13, user_id: uid, pet_type: 'van_kiem_de_ton_ho', pet_name: 'BachHo', element: 'Kim', pet_rarity: 'Tối Thượng', level: 100, star: 10, atk: 52000, def: 34000, spd: 39000, power_score: 4200000, enchant_grade: 'S', is_evolved: true, is_hon_nguyen: true, is_active: false, status: 'ready', discontent: 0, quantity: 1, affection_points: 100, affection_tier: 1 },
    ],
    user_pet_items: [
      { id: 301, user_id: uid, item_id: 'weapon_mythic_1', item_type: 'weapon', enchant_grade: 'S', is_evolved: true, quantity: 1 },
      { id: 302, user_id: uid, item_id: 'weapon_mythic_2', item_type: 'weapon', enchant_grade: 'S', is_evolved: true, quantity: 1 },
      { id: 303, user_id: uid, item_id: 'weapon_unique_1', item_type: 'weapon', enchant_grade: 'S', is_evolved: false, quantity: 1 },
      { id: 304, user_id: uid, item_id: 'gem_mythic_1', item_type: 'gem', enchant_grade: 'S', quantity: 1 },
      { id: 305, user_id: uid, item_id: 'gem_mythic_2', item_type: 'gem', enchant_grade: 'S', quantity: 1 },
      { id: 306, user_id: uid, item_id: 'gem_unique_1', item_type: 'gem', enchant_grade: 'S', quantity: 1 },
      { id: 307, user_id: uid, item_id: 'soul_mythic_1', item_type: 'soul', enchant_grade: 'S', quantity: 1 },
      { id: 308, user_id: uid, item_id: 'soul_mythic_2', item_type: 'soul', enchant_grade: 'S', quantity: 1 },
      { id: 309, user_id: uid, item_id: 'soul_unique_1', item_type: 'soul', enchant_grade: 'S', quantity: 1 },
    ],
    user_domains: [
      { id: 401, user_id: uid, entity_kind: 'domain', entity_id: 'domain_unique_1', quantity: 1 },
      { id: 402, user_id: uid, entity_kind: 'sense', entity_id: 'sense_unique_1', quantity: 1 },
      { id: 403, user_id: uid, entity_kind: 'realm', entity_id: 'realm_unique_1', quantity: 1 },
    ],
  };
}

function resetAllTestMocks() {
  __setSupabaseMockForUse(undefined);
  __setSupabaseMockForInventory(undefined);
  __setSupabaseMockForDungeon(undefined);
  __resetDungeonTestStore(null);
  __resetQuestTestStore(null);
  __setSupabaseMockForQuest(undefined);
  __setSupabaseMockForExplorer(undefined);
  __resetQuanliTestStore(null);
  __setSupabaseMockForQuanli(undefined);
  __setSupabaseMockForFarm(undefined);
  __resetAlchemyTestStore(null);
  __setSupabaseMockForAlchemy(undefined);
  __setSupabaseMockForSpiritVein(undefined);
  __setSupabaseMockForDailyShop(undefined);
}

test('Task 13a: Catalog membership, exclusions (/shop, /exchange, /tangqua), assets & /use aliases (20 usable items)', async (t) => {
  t.after(() => resetAllTestMocks());

  // 1. Catalog & files check
  for (const id of RESET_CARD_IDS) {
    const special = SPECIAL_CONSUMABLES.find((x) => x.item_id === id);
    assert.ok(special, `${id} must exist in SPECIAL_CONSUMABLES`);
    assert.ok(ALL_CONSUMABLE_BY_ID[id], `${id} must exist in ALL_CONSUMABLE_BY_ID`);
    assert.equal(special.price, 0, `${id} price must be 0`);
    assert.equal(special.max_stack, 10, `${id} max_stack must be 10`);
    assert.equal(resolveItemMaxStack(id), 10, `resolveItemMaxStack(${id}) === 10`);
    assert.equal(special.file, `assets/items/${id}.webp`);
    assert.ok(fs.existsSync(path.join(ROOT_DIR, special.file)), `Asset file ${special.file} must exist on disk`);
    assert.equal(special.icon, em(id), `${id} icon must match em('${id}')`);
    assert.ok(/^<a?:[a-zA-Z0-9_]+:\d+>$/.test(em(id)), `em('${id}') must be a real Discord custom emoji`);
    assert.equal(UNICODE_EMOJI_RE.test(special.icon), false, `${id} icon must contain zero Unicode emojis`);
    assert.equal(UNICODE_EMOJI_RE.test(special.description), false, `${id} description must contain zero Unicode emojis`);

    // Exclusions: NEVER in SHOP_CONSUMABLES, EXCHANGE_ITEMS, or GIFT_ALLOWED_ITEMS
    assert.equal(SHOP_CONSUMABLES.some((x) => x.item_id === id), false, `${id} must NOT be in SHOP_CONSUMABLES`);
    assert.equal(Boolean(SHOP_CONSUMABLE_BY_ID[id]), false, `${id} must NOT be in SHOP_CONSUMABLE_BY_ID`);
    assert.equal(EXCHANGE_ITEMS.some((x) => x.item_id === id || x.id === id), false, `${id} must NOT be in EXCHANGE_ITEMS`);
    assert.equal(Boolean(EXCHANGE_ITEM_BY_ID[id]), false, `${id} must NOT be in EXCHANGE_ITEM_BY_ID`);
    assert.equal(GIFT_ALLOWED_ITEMS.has(id), false, `${id} must NOT be in GIFT_ALLOWED_ITEMS`);

    // /info check
    const info = await lookupInfo(id);
    assert.equal(info.success, true, `lookupInfo(${id}) must find item`);
    assert.equal(info.description.includes('0 LT'), false, `lookupInfo(${id}) must not display 0 LT shop price`);
    assert.equal(UNICODE_EMOJI_RE.test(info.description), false, `lookupInfo(${id}) must contain zero Unicode emojis`);
  }

  // 2. /tangqua explicit rejection
  const sbGift = createMockSupabase({
    users: [
      { user_id: '920000000000000001', username: 'Sender', level: 40, linh_thach: 50000 },
      { user_id: '920000000000000002', username: 'Receiver', level: 40, linh_thach: 5000 },
    ],
    user_inventory: [
      { user_id: '920000000000000001', item_id: 'team_tower_reset_card', category: 'consumable', quantity: 2 },
      { user_id: '920000000000000001', item_id: 'dungeon_reset_card', category: 'consumable', quantity: 2 },
      { user_id: '920000000000000001', item_id: 'tournament_reset_card', category: 'consumable', quantity: 2 },
    ],
  });
  for (const cardId of RESET_CARD_IDS) {
    const gRes = await sendGift('920000000000000001', '920000000000000002', cardId, 1);
    assert.equal(gRes.success, false, `sendGift must block ${cardId}`);
    assert.equal(gRes.error, 'INVALID_GIFT_TYPE');
    assert.equal(getInvQty(sbGift, '920000000000000001', cardId), 2, `${cardId} inventory must remain untouched`);
  }

  // 3. USABLE_ITEM_IDS (17 -> 20+ items including all 3 Reset Cards) & normalizeUseItemId aliases
  assert.ok(USABLE_ITEM_IDS.size >= 20, `USABLE_ITEM_IDS must have >= 20 items, got ${USABLE_ITEM_IDS.size}`);
  for (const id of RESET_CARD_IDS) {
    assert.equal(USABLE_ITEM_IDS.has(id), true, `USABLE_ITEM_IDS must contain ${id}`);
  }

  const aliasCases = [
    ['team_tower_reset_card', 'team_tower_reset_card'],
    ['<:team_tower_reset_card:123456789>', 'team_tower_reset_card'],
    ['the reset thap 3v3', 'team_tower_reset_card'],
    ['Thẻ Reset Tháp 3v3', 'team_tower_reset_card'],
    ['Thẻ Tẩy Tủy Tam Thú', 'team_tower_reset_card'],
    ['dungeon_reset_card', 'dungeon_reset_card'],
    ['<:dungeon_reset_card:123456789>', 'dungeon_reset_card'],
    ['the reset dungeon', 'dungeon_reset_card'],
    ['Thẻ Khai Mở Bí Cảnh', 'dungeon_reset_card'],
    ['tournament_reset_card', 'tournament_reset_card'],
    ['<:tournament_reset_card:123456789>', 'tournament_reset_card'],
    ['the reset tournament', 'tournament_reset_card'],
    ['Thẻ Chiêu Chiến Vạn Giới', 'tournament_reset_card'],
  ];
  for (const [raw, expected] of aliasCases) {
    assert.equal(normalizeUseItemId(raw), expected, `Alias '${raw}' must map to '${expected}'`);
  }

  // 4. Reject quantity > 1 via useConsumableItem
  __setSupabaseMockForUse(sbGift);
  for (const cardId of RESET_CARD_IDS) {
    const qtyRes = await useConsumableItem('920000000000000001', { itemId: cardId, category: 'consumable', quantity: 2 });
    assert.equal(qtyRes.success, false);
    assert.equal(qtyRes.status, 400);
    assert.equal(qtyRes.error, 'SINGLE_USE_ONLY');
    assert.equal(getInvQty(sbGift, '920000000000000001', cardId), 2);
  }
});

test('Task 13b: Team Tower Reset Card (/use & /equip) enforces F300 cap, unused-attempt guard, 1/day, UTC+7 rollover & rollback', async (t) => {
  t.after(() => resetAllTestMocks());
  const uid = '920000000000000010';
  const assets = buildStrongPetsAndLoadout(uid);
  const nowDay1 = new Date('2026-12-05T16:50:00.000Z'); // 23:50 UTC+7 on 2026-12-05
  const day1Key = getVnDateKey(nowDay1);
  const nowDay2 = new Date('2026-12-05T17:01:00.000Z'); // 00:01 UTC+7 on 2026-12-06

  const sb = createMockSupabase({
    users: [{ user_id: uid, username: 'TTTester', level: 60, linh_thach: 20000, farm_essence: 100 }],
    ...assets,
    user_inventory: [
      { user_id: uid, item_id: 'team_tower_reset_card', category: 'consumable', quantity: 3 },
    ],
    user_team_tower: [{
      user_id: uid,
      slot1_pet_id: 11, slot1_weapon_id: 'weapon_mythic_1', slot1_gem_id: 'gem_mythic_1', slot1_soul_id: 'soul_mythic_1',
      slot2_pet_id: 12, slot2_weapon_id: 'weapon_mythic_2', slot2_gem_id: 'gem_mythic_2', slot2_soul_id: 'soul_mythic_2',
      slot3_pet_id: 13, slot3_weapon_id: 'weapon_unique_1', slot3_gem_id: 'gem_unique_1', slot3_soul_id: 'soul_unique_1',
      domain_id: 'domain_unique_1', sense_id: 'sense_unique_1', realm_id: 'realm_unique_1',
      team_tower_floor: 300,
      total_clears: 300,
      team_tower_attempts_today: 5,
      team_tower_attempts_date: day1Key,
      resets_used_today: 0,
      resets_date: null,
    }],
  });

  __setSupabaseMockForUse(sb);
  __setSupabaseMockForInventory(sb);

  // 1. Block floor >= 300
  const maxErr = await useConsumableItem(uid, { itemId: 'the reset thap 3v3' }, { now: nowDay1 });
  assert.equal(maxErr.success, false);
  assert.equal(maxErr.error, 'TEAM_TOWER_MAXED');
  assert.equal(getInvQty(sb, uid, 'team_tower_reset_card'), 3);

  // 2. Block when attempts_remaining > 0 (both 0/5 used and partial 3/5 used)
  sb.state.user_team_tower[0].team_tower_floor = 50;
  sb.state.user_team_tower[0].team_tower_attempts_today = 0;
  const unusedErr = await resetTeamTowerAttempts(uid, { supabase: sb, now: nowDay1 });
  assert.equal(unusedErr.success, false);
  assert.equal(unusedErr.error, 'ATTEMPTS_REMAINING');
  assert.equal(getInvQty(sb, uid, 'team_tower_reset_card'), 3);

  sb.state.user_team_tower[0].team_tower_attempts_today = 4; // 1 left
  const partialErr = await resetTeamTowerAttempts(uid, { supabase: sb, now: nowDay1 });
  assert.equal(partialErr.success, false);
  assert.equal(partialErr.error, 'ATTEMPTS_REMAINING');
  assert.equal(getInvQty(sb, uid, 'team_tower_reset_card'), 3);

  // 3. Exhaust 5/5 -> succeed via useConsumableItem Vietnamese alias
  sb.state.user_team_tower[0].team_tower_attempts_today = 5;
  const ok1 = await useConsumableItem(uid, { itemId: 'Thẻ Tẩy Tủy Tam Thú' }, { now: nowDay1 });
  assert.equal(ok1.success, true);
  assert.equal(ok1.daily_limit, 10);
  assert.equal(ok1.attempts_remaining, 5);
  assert.equal(ok1.resets_used_today, 1);
  assert.equal(getInvQty(sb, uid, 'team_tower_reset_card'), 2);
  assert.equal(UNICODE_EMOJI_RE.test(ok1.description), false, '3v3 reset embed must contain zero Unicode emojis');

  // Verify hub & live 6th battle entry work cleanly
  const hubAfter = await getTeamTowerHub(uid, { supabase: sb, now: nowDay1 });
  assert.equal(hubAfter.daily_limit, 10);
  assert.equal(hubAfter.attempts_remaining, 5);
  const f51 = await challengeTeamTower(uid, { supabase: sb, now: nowDay1, preRender: false, rng: () => 0.99 });
  assert.equal(f51.success, true);
  assert.equal(f51.attempts_used, 6);
  assert.equal(f51.daily_limit, 10);
  assert.equal(f51.attempts_remaining, 4);

  // 4. Block 2nd reset same VN day (even if attempts reach 10/10)
  sb.state.user_team_tower[0].team_tower_attempts_today = 10;
  const dupDayErr = await useConsumableItem(uid, { itemId: 'team_tower_reset_card' }, { now: nowDay1 });
  assert.equal(dupDayErr.success, false);
  assert.equal(dupDayErr.error, 'DAILY_RESET_LIMIT_REACHED');
  assert.equal(getInvQty(sb, uid, 'team_tower_reset_card'), 2);

  // 5. Midnight UTC+7 rollover (00:01+07:00) resets daily attempts & resets_used_today cleanly
  const hubDay2 = await getTeamTowerHub(uid, { supabase: sb, now: nowDay2 });
  assert.equal(hubDay2.daily_limit, 5);
  assert.equal(hubDay2.attempts_today, 0);
  assert.equal(hubDay2.attempts_remaining, 5);
  assert.equal(hubDay2.resets_used_today, 0);

  // Use 5 attempts on Day 2, then test atomic rollback when DB write fails!
  sb.state.user_team_tower[0].team_tower_attempts_today = 5;
  sb.state.user_team_tower[0].team_tower_attempts_date = getVnDateKey(nowDay2);

  let failNextTTWrite = true;
  const sbFail = createMockSupabase(sb.state, {
    writeHooks: {
      user_team_tower: ({ op }) => {
        if (failNextTTWrite && (op === 'upsert' || op === 'update')) {
          failNextTTWrite = false;
          return { error: { message: 'SIMULATED_TT_WRITE_FAIL' } };
        }
        return null;
      },
    },
  });
  const rbRes = await resetTeamTowerAttempts(uid, { supabase: sbFail, now: nowDay2 });
  assert.equal(rbRes.success, false);
  assert.equal(rbRes.status, 500);
  assert.equal(rbRes.rolled_back, true);
  assert.equal(getInvQty(sbFail, uid, 'team_tower_reset_card'), 2, 'Reset card must be refunded 100% on DB failure');

  // 6. Retry Day 2 reset via /equip target -> succeeds!
  const equipRes = await equipTarget(uid, { targetId: 'team_tower_reset_card', category: 'consumable', now: nowDay2, supabase: sbFail });
  assert.equal(equipRes.success, true);
  assert.equal(equipRes.resets_used_today, 1);
  assert.equal(equipRes.daily_limit, 10);
  assert.equal(getInvQty(sbFail, uid, 'team_tower_reset_card'), 1);
});

test('Task 13c: Dungeon Reset Card enforces active-run block, 0-runs block, 1/day, zero row deletion (no 23505), retreat F1 weekly block & rollback', async (t) => {
  t.after(() => resetAllTestMocks());
  const uid = '920000000000000020';
  const assets = buildStrongPetsAndLoadout(uid);
  const nowDay1 = new Date('2026-12-05T16:50:00.000Z'); // 23:50+07 on 2026-12-05
  const day1Key = getVnDateKey(nowDay1);
  const weekKey = getVnWeekKey(nowDay1);
  const nowDay2 = new Date('2026-12-05T17:01:00.000Z'); // 00:01+07 on 2026-12-06

  const sb = createMockSupabase({
    users: [{ user_id: uid, username: 'DungeonRunner', level: 50, linh_thach: 20000 }],
    ...assets,
    user_loadouts: [
      { user_id: uid, slot_index: 1, pet_id: 11, pet_type: 'hon_don_chi_to_long', weapon_id: 'weapon_mythic_1', gem_id: 'gem_mythic_1', soul_id: 'soul_mythic_1', domain_id: 'domain_unique_1', is_initialized: true },
    ],
    user_inventory: [
      { user_id: uid, item_id: 'dungeon_reset_card', category: 'consumable', quantity: 3 },
    ],
    user_quests: [{
      user_id: uid,
      quest_date: day1Key,
      weekly_week_key: weekKey,
      weekly_dungeon_explorer_done: 0,
      dungeon_bonus_runs: 0,
      dungeon_bonus_date: null,
      dungeon_resets_today: 0,
    }],
  });

  __setSupabaseMockForUse(sb);
  __setSupabaseMockForInventory(sb);
  __setSupabaseMockForDungeon(sb);
  __setSupabaseMockForQuest(sb);

  // 1. Block when 0 runs used today
  const zeroRunsErr = await useConsumableItem(uid, { itemId: 'the reset dungeon' }, { now: nowDay1 });
  assert.equal(zeroRunsErr.success, false);
  assert.equal(zeroRunsErr.error, 'NO_RUNS_USED_TODAY');
  assert.equal(getInvQty(sb, uid, 'dungeon_reset_card'), 3);

  // 2. Start Run #1 -> retreat at F1 (0 minibosses, floor 1) -> active check first, then retreat must NOT count weekly quest!
  const run1 = await startDungeonRun(uid, { now: nowDay1 });
  assert.equal(run1.success, true);

  const activeErr = await useConsumableItem(uid, { itemId: 'dungeon_reset_card' }, { now: nowDay1 });
  assert.equal(activeErr.success, false);
  assert.equal(activeErr.error, 'DUNGEON_RUN_ACTIVE');
  assert.equal(getInvQty(sb, uid, 'dungeon_reset_card'), 3);

  const ret1 = await retreatDungeonRun(uid, { now: nowDay1 });
  assert.equal(ret1.success, true);
  assert.equal(ret1.status, 'retreated');
  assert.equal(ret1.weekly_quest_counted, false, 'Retreat at F1 with 0 miniboss kills MUST NOT count toward weekly quest');
  assert.equal(Number(sb.state.user_quests[0].weekly_dungeon_explorer_done || 0), 0);

  // 3. Start Run #2 -> retreat at floor >= 3 (or miniboss >= 1) -> DOES count weekly quest!
  const run2 = await startDungeonRun(uid, { now: nowDay1 });
  assert.equal(run2.success, true);
  sb.state.dungeon_runs[1].floor = 3; // simulated cleared to F3
  const ret2 = await retreatDungeonRun(uid, { now: nowDay1 });
  assert.equal(ret2.success, true);
  assert.equal(ret2.weekly_quest_counted, true, 'Retreat at F3 must count toward weekly quest');
  assert.equal(Number(sb.state.user_quests[0].weekly_dungeon_explorer_done || 0), 1);

  // Daily limit reached (2/2)
  const capRes = await startDungeonRun(uid, { now: nowDay1 });
  assert.equal(capRes.success, false);
  assert.equal(capRes.status, 'ended');
  assert.equal(capRes.runsToday, 2);
  assert.equal(capRes.maxRuns, 2);

  // 4. Atomic rollback on user_quests write failure
  let failQuestOnce = true;
  const sbFail = createMockSupabase(sb.state, {
    writeHooks: {
      user_quests: ({ op }) => {
        if (failQuestOnce && (op === 'update' || op === 'upsert')) {
          failQuestOnce = false;
          return { error: { message: 'SIMULATED_DUNG_QUEST_FAIL' } };
        }
        return null;
      },
    },
  });
  __setSupabaseMockForDungeon(sbFail);
  const rbRes = await useDungeonResetCard(uid, { supabase: sbFail, now: nowDay1 });
  assert.equal(rbRes.success, false);
  assert.equal(rbRes.rolled_back, true);
  assert.equal(getInvQty(sbFail, uid, 'dungeon_reset_card'), 3, 'Dungeon reset card refunded on DB failure');

  // 5. Use card via /use -> bonus run unlocked WITHOUT deleting dungeon_runs; 3rd run gets run_number = 3 (zero 23505!)
  __setSupabaseMockForDungeon(sb);
  const okReset = await useConsumableItem(uid, { itemId: 'Thẻ Khai Mở Bí Cảnh' }, { now: nowDay1 });
  assert.equal(okReset.success, true);
  assert.equal(okReset.max_runs, 3);
  assert.equal(okReset.runs_remaining, 1);
  assert.equal(okReset.dungeon_bonus_runs, 1);
  assert.equal(okReset.dungeon_resets_today, 1);
  assert.equal(getInvQty(sb, uid, 'dungeon_reset_card'), 2);
  assert.equal(UNICODE_EMOJI_RE.test(okReset.description), false);

  const deleteWrites = sb.writeLog.filter((w) => w.table === 'dungeon_runs' && w.op === 'delete');
  assert.equal(deleteWrites.length, 0, 'dungeon_runs rows MUST NEVER be deleted on reset');

  // Block 2nd reset same VN day
  const dupDayErr = await useDungeonResetCard(uid, { now: nowDay1 });
  assert.equal(dupDayErr.success, false);
  assert.equal(dupDayErr.error, 'DAILY_RESET_LIMIT_REACHED');
  assert.equal(getInvQty(sb, uid, 'dungeon_reset_card'), 2);

  // Start Run #3 -> succeeds cleanly with run_number === 3 (no 23505 collision!)
  const run3 = await startDungeonRun(uid, { now: nowDay1 });
  assert.equal(run3.success, true);
  assert.equal(sb.state.dungeon_runs.length, 3);
  assert.deepEqual(sb.state.dungeon_runs.map((r) => r.run_number), [1, 2, 3]);

  // Finish run3 via retreat, then check midnight UTC+7 rollover resets max_runs back to 2 on Day 2
  sb.state.dungeon_runs[2].status = 'retreated';
  const statusDay2 = await getDungeonHub(uid, { now: nowDay2 });
  assert.equal(statusDay2.maxRuns, 2, 'Bonus run from previous VN day must expire at 00:00 UTC+7');
  assert.equal(statusDay2.runsToday, 0);

  // Start & finish 1 run on Day 2, then use card via /equip
  const d2Run1 = await startDungeonRun(uid, { now: nowDay2 });
  assert.equal(d2Run1.success, true);
  sb.state.dungeon_runs[3].status = 'retreated';
  const eqReset = await equipTarget(uid, { targetId: 'dungeon_reset_card', category: 'consumable', now: nowDay2, supabase: sb });
  assert.equal(eqReset.success, true);
  assert.equal(eqReset.max_runs, 3);
  assert.equal(getInvQty(sb, uid, 'dungeon_reset_card'), 1);
});

test('Task 13d: Tournament Reset Card enforces Lv.25+, active-run block, runs_used=0 block, 1/day, 2/week, best_stage preserved & rollback', async (t) => {
  t.after(() => resetAllTestMocks());
  const uid = '920000000000000030';
  const assets = buildStrongPetsAndLoadout(uid);
  // 2026-12-07 = Monday (week 50), 2026-12-08 = Tuesday (week 50), 2026-12-09 = Wednesday (week 50), 2026-12-14 = Monday (week 51)
  const monW50 = new Date('2026-12-07T05:00:00.000Z');
  const tueW50 = new Date('2026-12-08T05:00:00.000Z');
  const wedW50 = new Date('2026-12-09T05:00:00.000Z');
  const monW51 = new Date('2026-12-14T05:00:00.000Z');

  const monKey = getVnDateKey(monW50);
  const tueKey = getVnDateKey(tueW50);
  const wedKey = getVnDateKey(wedW50);
  const monW51Key = getVnDateKey(monW51);

  const sb = createMockSupabase({
    users: [{ user_id: uid, username: 'TournMaster', level: 24, linh_thach: 20000 }],
    ...assets,
    user_inventory: [
      { user_id: uid, item_id: 'tournament_reset_card', category: 'consumable', quantity: 5 },
    ],
    user_tournament_daily: [
      { user_id: uid, date_key: monKey, runs_used: 2, best_stage: 27, resets_used: 0, weekly_resets_used: 0, weekly_reset_key: null },
    ],
  });

  __setSupabaseMockForUse(sb);

  // 1. Block Lv < 25
  const lowLv = await useTournamentResetCard(uid, { supabase: sb, now: monW50 });
  assert.equal(lowLv.success, false);
  assert.equal(lowLv.error, 'TOURNAMENT_LEVEL_TOO_LOW');
  assert.equal(getInvQty(sb, uid, 'tournament_reset_card'), 5);

  // Bump to Lv.25
  sb.state.users[0].level = 25;

  // 2. Block when active/drafting run exists
  sb.state.tournament_runs.push({ run_id: 'tourn_active_1', leader_user_id: uid, party_size: 1, status: 'active', current_stage: 12, started_date: monKey });
  sb.state.tournament_participants.push({ run_id: 'tourn_active_1', user_id: uid, slot_index: 0, status: 'active' });
  const activeErr = await useTournamentResetCard(uid, { supabase: sb, now: monW50 });
  assert.equal(activeErr.success, false);
  assert.equal(activeErr.error, 'TOURNAMENT_RUN_ACTIVE');
  assert.equal(getInvQty(sb, uid, 'tournament_reset_card'), 5);
  sb.state.tournament_runs[0].status = 'finished';
  sb.state.tournament_participants[0].status = 'finished';

  // 3. Block when runs_used === 0 (e.g., Tuesday before running)
  const noRunTue = await useTournamentResetCard(uid, { supabase: sb, now: tueW50 });
  assert.equal(noRunTue.success, false);
  assert.equal(noRunTue.error, 'NO_RUNS_USED_TODAY');
  assert.equal(getInvQty(sb, uid, 'tournament_reset_card'), 5);

  // 4. Atomic rollback on user_tournament_daily update failure
  let failTournWriteOnce = true;
  const sbFail = createMockSupabase(sb.state, {
    writeHooks: {
      user_tournament_daily: ({ op }) => {
        if (failTournWriteOnce && (op === 'update' || op === 'upsert')) {
          failTournWriteOnce = false;
          return { error: { message: 'SIMULATED_TOURN_DAILY_ERR' } };
        }
        return null;
      },
    },
  });
  const rbRes = await useTournamentResetCard(uid, { supabase: sbFail, now: monW50 });
  assert.equal(rbRes.success, false);
  assert.equal(rbRes.rolled_back, true);
  assert.equal(getInvQty(sbFail, uid, 'tournament_reset_card'), 5, 'Tournament reset card refunded on DB failure');

  // 5. Succeed on Monday via /use Vietnamese alias; preserves best_stage=27!
  const okMon = await useConsumableItem(uid, { itemId: 'the reset tournament' }, { supabase: sb, now: monW50 });
  assert.equal(okMon.success, true);
  assert.equal(okMon.daily_limit, 3);
  assert.equal(okMon.runs_remaining_today, 1);
  assert.equal(okMon.resets_used, 1);
  assert.equal(okMon.weekly_resets_used, 1);
  assert.equal(okMon.weekly_reset_key, getVnWeekKey(monW50));
  assert.equal(okMon.best_stage_today, 27);
  assert.equal(sb.state.user_tournament_daily[0].best_stage, 27, 'best_stage MUST be preserved on reset');
  assert.equal(getInvQty(sb, uid, 'tournament_reset_card'), 4);
  assert.equal(UNICODE_EMOJI_RE.test(okMon.description), false);

  // Verify hub & startTournamentRun allows 3rd run and preserves reset columns!
  const hubMon = await getOrResumeTournamentHub(uid, { supabase: sb, now: monW50 });
  assert.equal(hubMon.daily_limit, 3);
  assert.equal(hubMon.runs_remaining_today, 1);
  const run3 = await startTournamentRun(uid, { supabase: sb, now: monW50 });
  assert.equal(run3.success, true);
  assert.equal(run3.runs_used_today, 3);
  assert.equal(run3.daily_limit, 3);
  assert.equal(sb.state.user_tournament_daily[0].resets_used, 1, 'startTournamentRun must preserve resets_used');
  assert.equal(sb.state.user_tournament_daily[0].weekly_reset_key, getVnWeekKey(monW50), 'startTournamentRun must preserve weekly_reset_key');
  // Close run3 so further tests aren't blocked by active run
  const run3Id = run3.run_id || run3.run?.run_id;
  sb.state.tournament_runs.find((r) => r.run_id === run3Id).status = 'finished';
  sb.state.tournament_participants.filter((p) => p.run_id === run3Id).forEach((p) => { p.status = 'finished'; });

  // 6. Block 2nd reset same day (Monday)
  const dupMon = await useTournamentResetCard(uid, { supabase: sb, now: monW50 });
  assert.equal(dupMon.success, false);
  assert.equal(dupMon.error, 'DAILY_RESET_LIMIT_REACHED');
  assert.equal(getInvQty(sb, uid, 'tournament_reset_card'), 4);

  // 7. Tuesday (same week): run 2 -> reset #2/week succeeds -> weekly_resets_used === 2!
  sb.state.user_tournament_daily.push({
    user_id: uid,
    date_key: tueKey,
    runs_used: 2,
    best_stage: 22,
    resets_used: 0,
    weekly_resets_used: 0,
    weekly_reset_key: null,
  });
  const okTue = await useConsumableItem(uid, { itemId: 'Thẻ Chiêu Chiến Vạn Giới' }, { supabase: sb, now: tueW50 });
  assert.equal(okTue.success, true);
  assert.equal(okTue.resets_used, 1);
  assert.equal(okTue.weekly_resets_used, 2);
  assert.equal(okTue.best_stage_today, 22);
  assert.equal(getInvQty(sb, uid, 'tournament_reset_card'), 3);

  // 8. Wednesday (same week): blocked by 2/week cap!
  sb.state.user_tournament_daily.push({
    user_id: uid,
    date_key: wedKey,
    runs_used: 2,
    best_stage: 15,
    resets_used: 0,
    weekly_resets_used: 0,
    weekly_reset_key: null,
  });
  const wedBlock = await useTournamentResetCard(uid, { supabase: sb, now: wedW50 });
  assert.equal(wedBlock.success, false);
  assert.equal(wedBlock.error, 'WEEKLY_RESET_LIMIT_REACHED');
  assert.equal(getInvQty(sb, uid, 'tournament_reset_card'), 3);

  // 9. Next Monday (Week 51): weekly cap resets -> succeeds!
  sb.state.user_tournament_daily.push({
    user_id: uid,
    date_key: monW51Key,
    runs_used: 1,
    best_stage: 18,
    resets_used: 0,
    weekly_resets_used: 0,
    weekly_reset_key: null,
  });
  const okNextWeek = await useTournamentResetCard(uid, { supabase: sb, now: monW51 });
  assert.equal(okNextWeek.success, true);
  assert.equal(okNextWeek.weekly_resets_used, 1);
  assert.equal(okNextWeek.weekly_reset_key, getVnWeekKey(monW51));
  assert.equal(getInvQty(sb, uid, 'tournament_reset_card'), 2);
});

test('Task 13e: Strict max_stack: 10 enforcement across all drop paths and dailyShopService', async (t) => {
  t.after(() => resetAllTestMocks());
  const uid = '920000000000000040';
  const now = new Date('2026-12-05T05:00:00.000Z');
  const dateKey = getVnDateKey(now);

  // 1. grantInventoryItemCapped & tryGrantResetCardDrop never overflow 10
  const sb = createMockSupabase({
    users: [{ user_id: uid, username: 'StackCap', level: 50, linh_thach: 500000 }],
    user_inventory: [
      { user_id: uid, item_id: 'team_tower_reset_card', category: 'consumable', quantity: 9 },
      { user_id: uid, item_id: 'dungeon_reset_card', category: 'consumable', quantity: 10 },
      { user_id: uid, item_id: 'unique_forge_reset_card', category: 'consumable', quantity: 10 },
    ],
    daily_shop_rotations: [{
      date_key: dateKey,
      slots: [
        {
          slot_index: 1,
          kind: 'consumable',
          item_id: 'unique_forge_reset_card',
          name: 'Thẻ Tẩy Trần Dung Luyện',
          price: 20000,
          bundle_qty: 1,
          daily_limit: 5,
        },
      ],
    }],
  });

  const capPartial = await grantInventoryItemCapped(sb, uid, 'team_tower_reset_card', 3);
  assert.equal(capPartial.ok, true);
  assert.equal(capPartial.grantedQty, 1, 'Quantity 9 + 3 must clamp to +1 (max_stack 10)');
  assert.equal(capPartial.newQty, 10);
  assert.equal(getInvQty(sb, uid, 'team_tower_reset_card'), 10);

  const dropCapped = await tryGrantResetCardDrop(sb, uid, 'weekly_contract', { rng: () => 0.6 }); // dungeon_reset_card [0.45, 0.80)
  assert.equal(dropCapped.dropped, true);
  assert.equal(dropCapped.itemId, 'dungeon_reset_card');
  assert.equal(dropCapped.granted, false);
  assert.equal(dropCapped.capped, true);
  assert.equal(getInvQty(sb, uid, 'dungeon_reset_card'), 10);

  // 2. questService.addInventoryItem respects max_stack: 10
  __setSupabaseMockForQuest(sb);
  const questAfter = await addInventoryItem(uid, 'dungeon_reset_card', 'consumable', 2);
  assert.equal(questAfter, 10);
  assert.equal(getInvQty(sb, uid, 'dungeon_reset_card'), 10);

  // 3. dailyShopService rejects exceeding max_stack cleanly & refunds Linh Thach
  __setSupabaseMockForDailyShop(sb);
  const shopBlocked = await buyDailyShopSlot(uid, 1, { now });
  assert.equal(shopBlocked.success, false);
  assert.equal(shopBlocked.status, 400);
  assert.equal(shopBlocked.error, 'EXCEEDS_MAX_STACK');
  assert.equal(Number(sb.state.users[0].linh_thach), 500000, 'LT must be refunded on EXCEEDS_MAX_STACK');
  assert.equal(sb.state.daily_shop_purchases.length, 0, 'Purchase log must be rolled back');
});

test('Task 14a: Monte Carlo N = 20,000 trials/mode across all 10 modes verifies rates, mutual exclusivity & STRICT 0% self-drop', () => {
  const N = 20000;
  const rng = createMulberry32(987654321);
  const modes = Object.keys(CROSS_MODE_RESET_DROP_MATRIX);
  assert.equal(modes.length, 10, 'CROSS_MODE_RESET_DROP_MATRIX must define exactly 10 modes');

  for (const mode of modes) {
    const spec = CROSS_MODE_RESET_DROP_MATRIX[mode];
    const counts = {
      team_tower_reset_card: 0,
      dungeon_reset_card: 0,
      tournament_reset_card: 0,
      none: 0,
    };

    for (let i = 0; i < N; i += 1) {
      const picked = rollCrossModeResetCard(mode, rng);
      if (picked === null) {
        counts.none += 1;
      } else {
        assert.ok(RESET_CARD_IDS.includes(picked), `Single-draw must return valid card ID, got ${picked}`);
        counts[picked] += 1;
      }
    }

    assert.equal(
      counts.team_tower_reset_card + counts.dungeon_reset_card + counts.tournament_reset_card + counts.none,
      N,
      `Every roll in ${mode} must produce at most 1 outcome`,
    );

    for (const cardId of RESET_CARD_IDS) {
      const p = Number(spec[cardId] || 0);
      const emp = counts[cardId] / N;
      if (p === 0) {
        assert.equal(counts[cardId], 0, `${mode} MUST have strict 0% drop for ${cardId}`);
      } else {
        const sigma = Math.sqrt((p * (1 - p)) / N);
        const tol = Math.max(0.0025, 4.5 * sigma);
        assert.ok(
          Math.abs(emp - p) <= tol,
          `${mode}.${cardId}: expected ~${(p * 100).toFixed(2)}%, got ${(emp * 100).toFixed(2)}% (tol ${(tol * 100).toFixed(2)}%)`,
        );
      }
    }

    if (mode === 'weekly_contract') {
      assert.equal(counts.none, 0, 'weekly_contract must guarantee 100% 1 card');
    }
  }

  // Explicitly assert strict 0% self-drop on tournament, dungeon, and team_tower modes
  assert.equal(CROSS_MODE_RESET_DROP_MATRIX.tournament_20_29.tournament_reset_card, 0);
  assert.equal(CROSS_MODE_RESET_DROP_MATRIX.tournament_30.tournament_reset_card, 0);
  assert.equal(CROSS_MODE_RESET_DROP_MATRIX.dungeon_f12.dungeon_reset_card, 0);
  assert.equal(CROSS_MODE_RESET_DROP_MATRIX.team_tower_boss.team_tower_reset_card, 0);
});

test('Task 14b: Per-service live drop wiring verification across all 10 modes (including all 4 Sinh Hoạt events)', async (t) => {
  t.after(() => resetAllTestMocks());

  // 1 & 2. Explorer 6h survived vs 12h survived vs 3h survived
  {
    const uid = '920000000000000051';
    const baseUser = { user_id: uid, username: 'ExpHero', level: 60, linh_thach: 1000 };
    for (const [durHours, expRateCheck] of [[3, null], [6, 'team_tower_reset_card'], [12, 'tournament_reset_card']]) {
      const expId = `exp_${durHours}h`;
      const sbExp = createMockSupabase({
        users: [baseUser],
        user_pets: [{ pet_id: 1, user_id: uid, pet_type: 'bach_kim_ho_tu', pet_name: 'Ho', level: 60, power_score: 50000, status: 'exploring' }],
        explorer_expeditions: [{
          expedition_id: expId,
          user_id: uid,
          map_id: 'map_1',
          pet_id: 1,
          pet_type: 'bach_kim_ho_tu',
          pet_name: 'Ho',
          pet_power: 50000,
          map_power: 10000,
          duration_hours: durHours,
          status: 'active',
          ends_at: '2026-12-05T00:00:00.000Z',
          locked_item_ids: [],
          locked_domain_ids: [],
        }],
      });
      __setSupabaseMockForExplorer(sbExp);
      __setSupabaseMockForQuest(sbExp);
      // explorer_6h: [0, 0.02), [0.02, 0.035), [0.035, 0.041) -> 0.01 picks team_tower_reset_card
      // explorer_12h: [0, 0.045), [0.045, 0.080), [0.080, 0.095) -> 0.090 picks tournament_reset_card
      const dropRoll = durHours === 12 ? 0.090 : 0.010;
      const res = await claimExpedition(uid, {
        forceComplete: true,
        forceOutcome: 'survive',
        now: new Date('2026-12-05T01:00:00.000Z'),
        rng: () => 0.99,
        dropRng: () => dropRoll,
      });
      assert.equal(res.success, true, `claimExpedition(${durHours}h) failed: ${JSON.stringify(res)}`);
      assert.equal(res.survived, true);
      if (expRateCheck === null) {
        assert.equal(res.outcome.crossResetCard, null, 'Explorer 3h must never drop reset cards');
      } else {
        assert.equal(res.outcome.crossResetCard, expRateCheck, `Explorer ${durHours}h drop mismatch`);
        assert.equal(getInvQty(sbExp, uid, expRateCheck), 1);
      }
    }
  }

  // 3. /cauca Sea Boss victory (cauca_seaboss)
  {
    const uid = '920000000000000052';
    const assets = buildStrongPetsAndLoadout(uid);
    const sbFish = createMockSupabase({
      users: [{ user_id: uid, username: 'SeaFisher', level: 80, linh_thach: 50000 }],
      ...assets,
      user_fishing_profiles: [{
        user_id: uid,
        rod_tier: 6,
        total_catches: 100,
        sea_boss_kills: 0,
        sea_boss_scales: 0,
        ngu_phu: 0,
        last_sea_boss_at: null,
        pending_boss_json: {
          boss_id: 'sea_boss_1_bich_thuy_giao_co',
          spawned_at: '2026-12-05T04:55:00.000Z',
        },
      }],
    });
    const seaRes = await fightSeaBoss(uid, {
      supabase: sbFish,
      now: new Date('2026-12-05T05:00:00.000Z'),
      rng: () => 0.001,
      dropRng: () => 0.030, // [0.025, 0.055) -> dungeon_reset_card
    });
    assert.equal(seaRes.success, true, `fightSeaBoss failed: ${JSON.stringify(seaRes)}`);
    assert.equal(seaRes.won, true);
    assert.equal(seaRes.dropped_reset_card, true, 'unique_forge_reset_card still works at 0.001');
    assert.equal(seaRes.cross_reset_card_drop, 'dungeon_reset_card');
    assert.equal(getInvQty(sbFish, uid, 'dungeon_reset_card'), 1);
  }

  // 4 & 5. Tournament settlement Stage 25 (tournament_20_29) & Stage 30 (tournament_30)
  {
    const uid = '920000000000000053';
    for (const [stage, dropRoll, expectedCard] of [
      [25, 0.050, 'dungeon_reset_card'],   // tournament_20_29: [0.04, 0.07)
      [30, 0.050, 'team_tower_reset_card'], // tournament_30: [0, 0.08)
    ]) {
      const runId = `tourn_s${stage}`;
      const sbTourn = createMockSupabase({
        users: [{ user_id: uid, username: 'Champ', level: 80, linh_thach: 10000 }],
        tournament_runs: [{
          run_id: runId,
          leader_user_id: uid,
          party_size: 1,
          status: 'active',
          current_stage: stage,
          started_date: '2026-12-05',
          state_json: { party_total_damage: 100000 },
        }],
        tournament_participants: [{
          run_id: runId,
          user_id: uid,
          slot_index: 0,
          status: 'active',
          rewards_claimed: false,
          picked_pet_type: 'hon_don_chi_to_long',
          participant_json: { username: 'Champ', pet: { pet_name: 'ToLong' }, auto_pick_streak: 0, total_damage_dealt: 100000 },
        }],
        user_tournament_daily: [{ user_id: uid, date_key: '2026-12-05', runs_used: 1, best_stage: 0 }],
      });
      const summary = await cashoutTournamentRun(uid, {
        supabase: sbTourn,
        now: new Date('2026-12-05T05:00:00.000Z'),
        rng: () => 0.99,
        dropRng: () => dropRoll,
      });
      assert.equal(summary.success, true);
      assert.equal(summary.summary.players[0].granted_items[expectedCard], 1);
      assert.equal(summary.summary.players[0].granted_items.tournament_reset_card, undefined, '0% self-drop on tournament');
      assert.equal(getInvQty(sbTourn, uid, expectedCard), 1);
    }
  }

  // 6. /dungeon Boss F12 victory (dungeon_f12): requires miniboss_kills >= 3
  {
    const uid = '920000000000000054';
    const assets = buildStrongPetsAndLoadout(uid);
    for (const [mbKills, expectDrop] of [[2, null], [3, 'tournament_reset_card']]) {
      const sbDung = createMockSupabase({
        users: [{ user_id: uid, username: 'Delver', level: 80, linh_thach: 10000 }],
        ...assets,
        user_loadouts: [
          { user_id: uid, slot_index: 1, pet_id: 11, pet_type: 'hon_don_chi_to_long', weapon_id: 'weapon_mythic_1', gem_id: 'gem_mythic_1', soul_id: 'soul_mythic_1', domain_id: 'domain_unique_1', is_initialized: true },
        ],
        dungeon_runs: [{
          id: 777,
          user_id: uid,
          date_key: '2026-12-05',
          run_number: 1,
          status: 'active',
          floor: 12,
          hp_pct: 100,
          bag_lt: 1000,
          miniboss_kills: mbKills,
          buffs_json: { atk: 50000, def: 40000, crit: 0.5, maxHp: 500000, atkBuff: 3.0, power_score: 5000000 },
          debuffs_json: {},
          bag_items_json: { list: [] },
          current_doors_json: {
            boss: {
              ...DUNGEON_BOSSES[0],
              powerRatio: 0.02,
              hpRatio: 0.02,
            },
          },
        }],
      });
      __setSupabaseMockForDungeon(sbDung);
      __setSupabaseMockForQuest(sbDung);
      // dungeon_f12: [0, 0.05) 3v3 / 0% Dungeon / [0.05, 0.075) Tourn -> 0.060 picks tournament_reset_card
      const res = await chooseDungeonDoor(uid, 0, {
        now: new Date('2026-12-05T05:00:00.000Z'),
        forceBossWon: true,
        rng: () => 0.99,
        dropRng: () => 0.060,
      });
      assert.equal(res.status, 'cleared');
      assert.equal(res.dropped_reset_card, expectDrop);
      assert.equal(getInvQty(sbDung, uid, 'tournament_reset_card'), expectDrop ? 1 : 0);
    }
  }

  // 7. Solo Tower Boss *10 at F500+ (solo_tower_boss): F490 & F501 blocked, F500 & F510 drop!
  {
    const uid = '920000000000000055';
    const assets = buildStrongPetsAndLoadout(uid);
    const strongAttacker = {
      user_id: uid,
      username: 'SoloKing',
      level: 100,
      pet: {
        name: 'ToLong',
        pet_type: 'hon_don_chi_to_long',
        rarity: 'Tối Thượng',
        element: 'Hỗn Độn',
        level: 100,
        star: 10,
        is_evolved: true,
        is_hon_nguyen: true,
        atk: 500000,
        def: 200000,
        spd: 50000,
        bonus_hp: 5000000,
        equipment: {},
      },
    };
    for (const [startFloor, expectDrop] of [
      [489, null],
      [500, null],
      [499, 'team_tower_reset_card'],
      [509, 'team_tower_reset_card'],
    ]) {
      __resetQuestTestStore({
        users: { [uid]: { user_id: uid, username: 'SoloKing', level: 100, linh_thach: 10000 } },
        pets: { [uid]: assets.user_pets },
        profiles: { [uid]: strongAttacker },
        quests: {
          [uid]: {
            user_id: uid,
            quest_date: '2026-12-05',
            tower_floor: startFloor,
            tower_attempts_today: 0,
            tower_attempts_date: '2026-12-05',
            weekly_week_key: '2026-W49',
          },
        },
        inventory: { [uid]: {} },
      });
      const res = await challengeTower(uid, {
        now: new Date('2026-12-05T05:00:00.000Z'),
        attackerProfile: strongAttacker,
        enforceCooldown: false,
        disableFuyumiCameo: true,
        preRender: false,
        rng: () => 0.99,
        dropRng: () => 0.010, // solo_tower_boss: [0, 0.035) -> team_tower_reset_card
        saveBattleLog: false,
      });
      assert.equal(res.won, true, `challengeTower(${startFloor + 1}) failed: ${JSON.stringify(res)}`);
      assert.equal(res.reward_cross_reset_card, expectDrop);
      if (expectDrop) {
        assert.equal(res.floor, startFloor + 1);
        assert.equal(getQuestMemCheck(uid, expectDrop), 1);
      }
    }
    function getQuestMemCheck(userId, itemId) {
      return Number(resFromQuestStore(userId)[itemId] || 0);
    }
    function resFromQuestStore(userId) {
      return __getMemQuestInvHelper(userId);
    }
  }
});

// Separate clean test block for Team Tower Boss, Weekly Contract & all 4 Sinh Hoạt events
test('Task 14b (cont): Team Tower Boss *10, Weekly Contract 5/5 & 4 Sinh Hoạt (life_skill) events', async (t) => {
  t.after(() => resetAllTestMocks());

  // 8. Team Tower Boss *10 (team_tower_boss): F10 drops Dungeon/Tourn (0% 3v3!), F11 does not!
  {
    const uid = '920000000000000056';
    const assets = buildStrongPetsAndLoadout(uid);
    const sbTT = createMockSupabase({
      users: [{ user_id: uid, username: 'TriBoss', level: 100, linh_thach: 10000, farm_essence: 100 }],
      ...assets,
      user_team_tower: [{
        user_id: uid,
        slot1_pet_id: 11, slot1_weapon_id: 'weapon_mythic_1', slot1_gem_id: 'gem_mythic_1', slot1_soul_id: 'soul_mythic_1',
        slot2_pet_id: 12, slot2_weapon_id: 'weapon_mythic_2', slot2_gem_id: 'gem_mythic_2', slot2_soul_id: 'soul_mythic_2',
        slot3_pet_id: 13, slot3_weapon_id: 'weapon_unique_1', slot3_gem_id: 'gem_unique_1', slot3_soul_id: 'soul_unique_1',
        domain_id: 'domain_unique_1', sense_id: 'sense_unique_1', realm_id: 'realm_unique_1',
        team_tower_floor: 9,
        total_clears: 9,
        team_tower_attempts_today: 0,
        team_tower_attempts_date: '2026-12-05',
      }],
    });
    const f10 = await challengeTeamTower(uid, {
      supabase: sbTT,
      now: new Date('2026-12-05T05:00:00.000Z'),
      preRender: false,
      rng: () => 0.99,
      dropRng: () => 0.010, // team_tower_boss: [0, 0.04) dungeon_reset_card
    });
    assert.equal(f10.won, true);
    assert.equal(f10.floor, 10);
    assert.equal(f10.reward_cross_reset_card, 'dungeon_reset_card');
    assert.equal(getInvQty(sbTT, uid, 'dungeon_reset_card'), 1);

    const f11 = await challengeTeamTower(uid, {
      supabase: sbTT,
      now: new Date('2026-12-05T05:00:00.000Z'),
      preRender: false,
      rng: () => 0.99,
      dropRng: () => 0.010,
    });
    assert.equal(f11.won, true);
    assert.equal(f11.floor, 11);
    assert.equal(f11.reward_cross_reset_card, null, 'Non-boss floor must NOT roll team_tower_boss');
  }

  // 9. Weekly Contract 5/5 (weekly_contract): guaranteed 1 card on 5/5 bonus, 0 on partial
  {
    const uid = '920000000000000057';
    const now = new Date('2026-12-05T05:00:00.000Z');
    const sbWeekly = createMockSupabase({
      users: [{ user_id: uid, username: 'WeeklyHero', level: 50, linh_thach: 5000 }],
      user_quests: [{
        user_id: uid,
        quest_date: getVnDateKey(now),
        weekly_week_key: getVnWeekKey(now),
        weekly_jobs_done: 99,
        weekly_battle_wins: 99,
        weekly_exp_earned: 999999,
        weekly_dungeon_explorer_done: 99,
        weekly_quanli_done: 99,
        weekly_bonus_claimed: false,
      }],
    });
    const wRes = await claimWeeklyQuests(uid, {
      supabase: sbWeekly,
      now,
      rng: () => 0.85, // weekly_contract: [0.80, 1.0) -> tournament_reset_card
    });
    assert.equal(wRes.success, true);
    assert.equal(wRes.reward_cross_reset_card, 'tournament_reset_card');
    assert.equal(getInvQty(sbWeekly, uid, 'tournament_reset_card'), 1);

    // Partial claim (only 4/5 done) -> NO reset card!
    const sbPartial = createMockSupabase({
      users: [{ user_id: uid, username: 'WeeklyPartial', level: 50, linh_thach: 5000 }],
      user_quests: [{
        user_id: uid,
        quest_date: getVnDateKey(now),
        weekly_week_key: getVnWeekKey(now),
        weekly_jobs_done: 99,
        weekly_battle_wins: 0,
        weekly_exp_earned: 0,
        weekly_dungeon_explorer_done: 0,
        weekly_quanli_done: 0,
        weekly_bonus_claimed: false,
      }],
    });
    const pRes = await claimWeeklyQuests(uid, { supabase: sbPartial, now, rng: () => 0.1 });
    assert.equal(pRes.success, true);
    assert.equal(pRes.reward_cross_reset_card, null);
  }

  // 10a. Sinh Hoạt 1: /quanli Active Shift win drops life_skill; wrong answer does NOT drop
  {
    const uid = '920000000000000058';
    const now = new Date('2026-12-05T05:00:00.000Z');
    __resetQuanliTestStore({
      [uid]: {
        username: 'ShopBoss',
        level: 50,
        linh_thach: 50000,
        farm_essence: 200,
        pets: [
          { pet_id: 2001, pet_type: 'hon_don_chi_to_long', pet_name: 'ToLong', level: 80, star: 9, is_active: true, is_evolved: true },
        ],
        shops: [
          { shop_id: 1, slot_index: 1, shop_type: 'linh_dan_thu', eff_level: 3, rep_level: 3, cap_level: 3, last_settled_at: now.toISOString() },
        ],
        staff: [],
        inventory: {},
      },
    });

    const shiftStart = await startQuanliActiveShift(uid, 'chef', { now });
    assert.equal(shiftStart.success, true, `startQuanliActiveShift failed: ${JSON.stringify(shiftStart)}`);
    const correctIdx = Number(__getQuanliTestState(uid).profile.active_shift_nonce_json.correctIdx);
    const winShift = await resolveQuanliActiveShift(uid, correctIdx, {
      now,
      nonce: shiftStart.nonce,
      dropRng: () => 0.002, // life_skill: [0, 0.006) -> team_tower_reset_card
    });
    assert.equal(winShift.is_correct, true);
    assert.equal(winShift.cross_reset_card_drop, 'team_tower_reset_card');
    assert.equal(__getQuanliTestState(uid).inventory.team_tower_reset_card, 1);

    // Wrong answer after cooldown -> must NOT drop even with dropRng=0.001
    const later = new Date(now.getTime() + 31 * 60000);
    const shiftStart2 = await startQuanliActiveShift(uid, 'chef', { now: later });
    assert.equal(shiftStart2.success, true);
    const wrongIdx = (Number(__getQuanliTestState(uid).profile.active_shift_nonce_json.correctIdx) + 1) % 3;
    const loseShift = await resolveQuanliActiveShift(uid, wrongIdx, {
      now: later,
      nonce: shiftStart2.nonce,
      dropRng: () => 0.001,
    });
    assert.equal(loseShift.is_correct, false);
    assert.equal(loseShift.cross_reset_card_drop, null);
    assert.equal(__getQuanliTestState(uid).inventory.team_tower_reset_card, 1);

    // Festival promo active shift win also rolls life_skill
    const later2 = new Date(later.getTime() + 31 * 60000);
    const festWin = await startQuanliActiveShift(uid, 'festival', {
      now: later2,
      dropRng: () => 0.008, // life_skill: [0.006, 0.010) -> dungeon_reset_card
    });
    assert.equal(festWin.success, true);
    assert.equal(festWin.is_correct, true);
    assert.equal(festWin.cross_reset_card_drop, 'dungeon_reset_card');
    assert.equal(__getQuanliTestState(uid).inventory.dungeon_reset_card, 1);
  }

  // 10b. Sinh Hoạt 2: /farm 24h crop harvest drops life_skill; 2h crop does NOT drop
  {
    const uid = '920000000000000059';
    const now = new Date('2026-12-05T12:00:00.000Z');
    const sbFarm = createMockSupabase({
      users: [{ user_id: uid, username: 'Farmer24', level: 50, linh_thach: 1000, farm_essence: 10, farm_slots_unlocked: 2 }],
      user_farm_plots: [
        {
          id: 1,
          user_id: uid,
          slot_index: 1,
          plot_type: 'linh_dien',
          seed_id: 'seed_than_moc', // 24h tier
          status: 'ready',
          planted_at: '2026-12-04T00:00:00.000Z',
          last_cared_at: '2026-12-04T12:00:00.000Z',
          care_count: 1,
        },
        {
          id: 2,
          user_id: uid,
          slot_index: 2,
          plot_type: 'linh_dien',
          seed_id: 'seed_linh_thao', // 2h tier
          status: 'ready',
          planted_at: '2026-12-05T08:00:00.000Z',
          last_cared_at: '2026-12-05T09:00:00.000Z',
          care_count: 1,
        },
      ],
    });
    const harv = await harvestAllPlots(uid, {
      supabase: sbFarm,
      now,
      dropRng: () => 0.007, // life_skill: [0.006, 0.010) -> dungeon_reset_card
    });
    assert.equal(harv.success, true);
    assert.equal(harv.harvested_count, 2);
    assert.equal(harv.cross_reset_card_drops.length, 1, 'Only the single 24h plot rolls life_skill, not the 2h plot');
    assert.equal(harv.cross_reset_card_drop, 'dungeon_reset_card');
    assert.equal(getInvQty(sbFarm, uid, 'dungeon_reset_card'), 1);
  }

  // 10c. Sinh Hoạt 3: /luyendan Tier 4 pill refine drops life_skill; Tier 1 does NOT drop
  {
    const uid = '920000000000000060';
    const startNow = new Date('2026-12-05T04:00:00.000Z');
    __resetAlchemyTestStore({
      [uid]: {
        username: 'Alchemist4',
        level: 60,
        exp: 0,
        coins: 20000,
        linh_thach: 20000,
        farm_essence: 100,
      },
    });
    const b1 = await startBrew(uid, 'pill_t4', { now: startNow });
    assert.equal(b1.success, true, `startBrew pill_t4 failed: ${JSON.stringify(b1)}`);
    const harvT4 = new Date(startNow.getTime() + computeBrewDurationMs(ALCHEMY_RECIPE_BY_ID.pill_t4, 1) + 60000);
    const alchT4 = await harvestBatch(uid, {
      now: harvT4,
      rng: () => 0.99,
      dropRng: () => 0.011, // life_skill: [0.010, 0.012) -> tournament_reset_card
    });
    assert.equal(alchT4.harvest_summary.completed_count, 1);
    assert.equal(alchT4.harvest_summary.reset_card_drops.length, 1, 'Tier 4 batch rolls life_skill');
    assert.equal(alchT4.cross_reset_card_drop, 'tournament_reset_card');
    assert.equal(__getAlchemyTestInventory(uid).tournament_reset_card, 1);
    assert.equal(UNICODE_EMOJI_RE.test(alchT4.harvest_description || ''), false, 'Alchemy harvest description must have 0 Unicode emojis');

    // Tier 1 recipe MUST NOT roll life_skill even with dropRng=0.001
    const startT1 = new Date(harvT4.getTime() + 60000);
    const b2 = await startBrew(uid, 'pill_t1', { now: startT1 });
    assert.equal(b2.success, true);
    const harvT1 = new Date(startT1.getTime() + computeBrewDurationMs(ALCHEMY_RECIPE_BY_ID.pill_t1, 1) + 60000);
    const alchT1 = await harvestBatch(uid, {
      now: harvT1,
      rng: () => 0.99,
      dropRng: () => 0.001,
    });
    assert.equal(alchT1.harvest_summary.completed_count, 1);
    assert.equal(alchT1.harvest_summary.reset_card_drops.length, 0, 'Tier 1 batch must NEVER drop reset card');
    assert.equal(__getAlchemyTestInventory(uid).tournament_reset_card, 1);
  }

  // 10d. Sinh Hoạt 4: /linhmach S+ rank vein settle/claim drops life_skill; Rank S does NOT drop
  {
    const uid1 = '920000000000000061';
    const uid2 = '920000000000000062';
    assert.ok(SPIRIT_VEIN_SP_PLUS_TIERS.has('S+'));
    assert.ok(SPIRIT_VEIN_SP_PLUS_TIERS.has('SSS+'));
    assert.equal(SPIRIT_VEIN_SP_PLUS_TIERS.has('S'), false);

    const sbVein = createMockSupabase({
      users: [
        { user_id: uid1, username: 'VeinLeader', level: 80, linh_thach: 1000 },
        { user_id: uid2, username: 'VeinAlly', level: 80, linh_thach: 1000 },
      ],
      spirit_vein_sessions: [
        {
          session_id: 'vein_sp_1',
          slot_key: 'slot_1',
          tier_code: 'S+',
          status: 'active',
          lt_per_min: 56,
          holder_member_ids: [uid1, uid2],
          captured_at: '2026-12-05T12:00:00.000Z',
          last_settled_at: '2026-12-05T12:00:00.000Z',
          ends_at: '2026-12-05T13:00:00.000Z',
          total_lt_paid: 0,
        },
        {
          session_id: 'vein_s_2',
          slot_key: 'slot_2',
          tier_code: 'S',
          status: 'active',
          lt_per_min: 40,
          holder_member_ids: [uid1],
          captured_at: '2026-12-05T12:00:00.000Z',
          last_settled_at: '2026-12-05T12:00:00.000Z',
          ends_at: '2026-12-05T13:00:00.000Z',
          total_lt_paid: 0,
        },
      ],
    });
    const settled = await settleExpiredSpiritVeins(new Date('2026-12-05T13:01:00.000Z'), {
      supabase: sbVein,
      dropRng: () => 0.003, // life_skill: [0, 0.006) -> team_tower_reset_card
    });
    assert.equal(settled.length, 2);
    const spResult = settled.find((x) => x.session_id === 'vein_sp_1');
    const sResult = settled.find((x) => x.session_id === 'vein_s_2');
    assert.equal(spResult.resetCardDrops.length, 2, 'Both S+ vein holders receive life_skill roll');
    assert.equal(sResult.resetCardDrops.length, 0, 'Rank S vein must NOT drop reset cards');
    assert.equal(getInvQty(sbVein, uid1, 'team_tower_reset_card'), 1);
    assert.equal(getInvQty(sbVein, uid2, 'team_tower_reset_card'), 1);
  }
});

// Helper used inside test block 7 (read from questService memory store cleanly)
function __getMemQuestInvHelper(uid) {
  return __getQuestTestState(uid)?.inventory || {};
}
