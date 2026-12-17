/**
 * tests/tier1-features/v3-0-dungeon-tourn-bet-fixes.test.js
 * Comprehensive Group 2 Regression Suite for /dungeon, /tournament & /bet fixes:
 *  - CRITICAL #3: /dungeon cross-node stale cache & unconditional saveRun() resurrection + double payout CAS
 *  - HIGH #10: /bet claim-first settlement race & PostgREST-accurate (no .catch) rollback paths
 *  - HIGH #11: /bet shop buyBetShopItem max_stack enforcement (tower_reset_card 15, enchant_stone 99)
 *  - HIGH #12: /dungeon mid-run loadout-swap enemy up-scaling & lockedCombatant enforcement
 *  - HIGH #13: /dungeon F12 Hon Nguyen Dao Tinh pity preserved when settlement rolls back
 *  - HIGH #14: /tournament fail-closed rewards_claimed CAS & full rollback on LT/item grant failure
 *  - HIGH #15: /tournament atomic stage advance CAS, participant CAS & startTournamentRun runs_used CAS
 *  - MEDIUM #22: /bet Genesis Tier equipment/domain pool filter (0 common/rare/epic, 0 off-owner Cuu Cuc)
 *  - MEDIUM #24: /tournament 24 non-boss stages maxTurns=60 + Sudden Death Turn 51 + anti-lifesteal/immortal stack
 *  - MEDIUM #26: /tournament Deck Canvas revision hash includes picked/picked_index & rejects stale rev (404)
 *  - MEDIUM #27: Cross-node Reset Card double-burn DB CAS in useDungeonResetCard & useTournamentResetCard
 *  - LOW #34: Ver 3.0 Vampire Huyet Vuc Cuu Cuc in /tournament Tier-2/3 decks + stale copy cleanup
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  PET_BY_TYPE,
  EQUIPMENT_BY_ID,
  DOMAIN_BY_ID,
  DIVINE_SENSE_BY_ID,
  DIVINE_REALM_BY_ID,
  ALL_V20_HON_NGUYEN_BY_PET,
} from '../../src/data/catalog.js';
import { DUNGEON_BOSSES } from '../../src/data/v19DungeonCatalog.js';
import {
  __resetBetTestStore,
  __setSupabaseMockForBet,
  buildFullBotLoadout,
  getBetHub,
  buyBetShopItem,
  getBetEpochInfo,
} from '../../src/services/betService.js';
import {
  __resetDungeonTestStore,
  __setSupabaseMockForDungeon,
  startDungeonRun,
  chooseDungeonDoor,
  retreatDungeonRun,
  useDungeonResetCard,
} from '../../src/services/dungeonService.js';
import {
  TOURNAMENT_MAX_STAGE,
  createSeededTournamentRng,
  buildTournamentEnemyWaveSpecs,
  drawTournamentCoDuyenDeck,
  applyTournamentCardChoice,
} from '../../src/data/v22TournamentCatalog.js';
import {
  resolveTournamentStageBattleOptions,
  buildTournamentDeckRevisionHash,
  compileTournamentVirtualParticipant,
  getOrResumeTournamentHub,
  startTournamentRun,
  openTournamentPersonalDeck,
  pickTournamentCard,
  rerollTournamentDeck,
  advanceTournamentStage,
  cashoutTournamentRun,
  getTournamentDeckCardImage,
  useTournamentResetCard,
} from '../../src/services/tournamentService.js';
import { clearBattleLogStoreMemory } from '../../src/services/battleEngine/battleLogStore.js';
import { renderTournamentDeckCard } from '../../src/canvas/tournamentDeckRenderer.js';
import { getVnDateKey, getVnWeekKey } from '../../src/services/questService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');

/**
 * PostgREST-faithful mock Supabase client:
 * - Query builder is a thenable ONLY (explicitly NO `.catch` property!) matching `@supabase/postgrest-js` PostgrestFilterBuilder.
 * - Supports `.eq`, `.neq`, `.in`, `.is`, `.or`, `.gte`, `.lte`, `.gt`, `.lt`, `.order`, `.limit`, `.select`, `.single`, `.maybeSingle`.
 * - Supports injectable hooks on every write/read to simulate cross-node CAS races & transient DB faults.
 */
function createPostgrestMock(initialTables = {}, opts = {}) {
  const state = {};
  for (const [k, rows] of Object.entries(initialTables)) {
    state[k] = (rows || []).map((r) => structuredClone(r));
  }
  const writeHooks = opts.writeHooks || {};
  const beforeWriteHooks = opts.beforeWriteHooks || {};
  let autoId = 500;

  const CONFLICTS = {
    users: ['user_id'],
    user_inventory: ['user_id', 'item_id'],
    user_quests: ['user_id'],
    dungeon_runs: ['id'],
    v20_pity_claims: ['user_id'],
    bet_wagers: ['id'],
    bet_rounds: ['round_id'],
    bet_shop_purchases: ['user_id', 'date_key', 'item_id'],
    tournament_runs: ['run_id'],
    tournament_participants: ['run_id', 'user_id'],
    user_tournament_daily: ['user_id', 'date_key'],
  };

  const getRows = (t) => {
    if (!state[t]) state[t] = [];
    return state[t];
  };

  function matchFilters(row, filters) {
    return filters.every((f) => {
      const rv = row?.[f.col];
      if (f.kind === 'eq') return rv === f.val || String(rv ?? '') === String(f.val ?? '');
      if (f.kind === 'neq') return !(rv === f.val || String(rv ?? '') === String(f.val ?? ''));
      if (f.kind === 'in') return (f.vals || []).some((v) => rv === v || String(rv ?? '') === String(v ?? ''));
      if (f.kind === 'is') return f.val === null ? (rv === null || rv === undefined) : rv === f.val;
      if (f.kind === 'or') {
        const clauses = String(f.expr || '').split(',').map((s) => s.trim()).filter(Boolean);
        return clauses.some((cl) => {
          const m = cl.match(/^([^.]+)\.eq\.(.+)$/);
          if (!m) return false;
          return String(row?.[m[1]] ?? '') === String(m[2]);
        });
      }
      if (f.kind === 'gte') return Number(rv) >= Number(f.val);
      if (f.kind === 'lte') return Number(rv) <= Number(f.val);
      if (f.kind === 'gt') return Number(rv) > Number(f.val);
      if (f.kind === 'lt') return Number(rv) < Number(f.val);
      return true;
    });
  }

  function exec(table, op, payload, filters, extra) {
    if (op !== 'select' && typeof beforeWriteHooks[table] === 'function') {
      beforeWriteHooks[table]({ table, op, payload, filters, state });
    }
    if (op !== 'select' && typeof writeHooks[table] === 'function') {
      const hookRes = writeHooks[table]({ table, op, payload, filters, state });
      if (hookRes?.throwError) throw new Error(hookRes.throwError);
      if (hookRes !== null && hookRes !== undefined) return hookRes;
    }

    const rows = getRows(table);
    if (op === 'select') {
      let out = rows.filter((r) => matchFilters(r, filters)).map((r) => structuredClone(r));
      if (extra.orderBy) {
        const { col, ascending } = extra.orderBy;
        out.sort((a, b) => {
          const av = a?.[col];
          const bv = b?.[col];
          if (av === bv) return 0;
          const cmp = av < bv ? -1 : 1;
          return ascending ? cmp : -cmp;
        });
      }
      if (Number.isFinite(extra.limitNum)) out = out.slice(0, extra.limitNum);
      return { data: out, error: null };
    }

    if (op === 'insert') {
      const list = Array.isArray(payload) ? payload : [payload];
      const conflictCols = CONFLICTS[table] || [];
      const inserted = [];
      for (const item of list) {
        const rec = structuredClone(item);
        if (table === 'dungeon_runs' && rec.id === undefined) rec.id = ++autoId;
        if (table === 'bet_wagers' && rec.id === undefined) rec.id = ++autoId;
        if (conflictCols.length > 0) {
          const dup = rows.find((r) => conflictCols.every((c) => rec[c] !== undefined && String(r?.[c] ?? '') === String(rec[c] ?? '')));
          if (dup) {
            return { data: null, error: { code: '23505', message: `duplicate key on ${table}` } };
          }
        }
        rows.push(rec);
        inserted.push(structuredClone(rec));
      }
      return { data: inserted, error: null };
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
        const idx = rows.findIndex((r) => conflictCols.every((c) => String(r?.[c] ?? '') === String(rec?.[c] ?? '')));
        if (idx >= 0) {
          if (!extra.ignoreDuplicates) rows[idx] = { ...rows[idx], ...rec };
          saved.push(structuredClone(rows[idx]));
        } else {
          rows.push(rec);
          saved.push(structuredClone(rec));
        }
      }
      return { data: saved, error: null };
    }

    if (op === 'update') {
      const matched = [];
      for (let i = 0; i < rows.length; i += 1) {
        if (matchFilters(rows[i], filters)) {
          rows[i] = { ...rows[i], ...structuredClone(payload) };
          matched.push(structuredClone(rows[i]));
        }
      }
      return { data: matched, error: null };
    }

    if (op === 'delete') {
      const kept = [];
      const deleted = [];
      for (const r of rows) {
        if (matchFilters(r, filters)) deleted.push(structuredClone(r));
        else kept.push(r);
      }
      state[table] = kept;
      return { data: deleted, error: null };
    }

    return { data: [], error: null };
  }

  function makeBuilder(table) {
    let op = 'select';
    let payload = null;
    const filters = [];
    let extra = {};
    let mode = null;

    // Deliberately NO `.catch` method — matches real @supabase/postgrest-js PostgrestFilterBuilder!
    const q = {
      select() { return q; },
      insert(d) { op = 'insert'; payload = d; return q; },
      upsert(d, o = {}) { op = 'upsert'; payload = d; extra = { ...extra, ...o }; return q; },
      update(d) { op = 'update'; payload = d; return q; },
      delete() { op = 'delete'; return q; },
      eq(col, val) { filters.push({ kind: 'eq', col, val }); return q; },
      neq(col, val) { filters.push({ kind: 'neq', col, val }); return q; },
      in(col, vals) { filters.push({ kind: 'in', col, vals }); return q; },
      is(col, val) { filters.push({ kind: 'is', col, val }); return q; },
      or(expr) { filters.push({ kind: 'or', expr }); return q; },
      gte(col, val) { filters.push({ kind: 'gte', col, val }); return q; },
      lte(col, val) { filters.push({ kind: 'lte', col, val }); return q; },
      gt(col, val) { filters.push({ kind: 'gt', col, val }); return q; },
      lt(col, val) { filters.push({ kind: 'lt', col, val }); return q; },
      order(col, o = {}) { extra.orderBy = { col, ascending: o.ascending !== false }; return q; },
      limit(n) { extra.limitNum = Number(n); return q; },
      maybeSingle() { mode = 'maybeSingle'; return q; },
      single() { mode = 'single'; return q; },
      then(resolve, reject) {
        try {
          const res = exec(table, op, payload, filters, extra);
          if (res?.error) return Promise.resolve(res).then(resolve, reject);
          if (mode === 'maybeSingle') {
            const first = Array.isArray(res?.data) ? (res.data[0] || null) : res?.data;
            return Promise.resolve({ data: first, error: null }).then(resolve, reject);
          }
          if (mode === 'single') {
            const first = Array.isArray(res?.data) ? (res.data[0] || null) : res?.data;
            return Promise.resolve(
              first ? { data: first, error: null } : { data: null, error: { code: 'PGRST116', message: 'not found' } },
            ).then(resolve, reject);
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
    from: (t) => makeBuilder(t),
  };
}

test('1. CRITICAL #3: /dungeon saveRun & finalizeTerminalRun CAS prevent cross-node run resurrection & double payout', async (t) => {
  t.after(() => {
    __resetDungeonTestStore(null);
    __setSupabaseMockForDungeon(undefined);
  });
  const uid = '940000000000000001';
  const now = new Date('2026-12-17T08:00:00.000Z');
  const todayKey = getVnDateKey(now);

  let peerRetreated = false;
  const db = createPostgrestMock({
    users: [{ user_id: uid, linh_thach: 0 }],
    user_quests: [{ user_id: uid, weekly_dungeon_explorer_done: 0, dungeon_bonus_runs: 0, dungeon_bonus_date: null, dungeon_resets_today: 0 }],
    dungeon_runs: [{
      id: 701,
      user_id: uid,
      date_key: todayKey,
      run_number: 1,
      status: 'active',
      floor: 11,
      max_floors: 12,
      hp_pct: 100,
      player_power: 200000,
      bag_lt: 2800,
      bag_items_json: { list: [] },
      buffs_json: { maxHp: 10000, maxLtCap: 3000, atk: 1500, def: 800, crit: 0.2, atkBuff: 0, defBuff: 0, critBuff: 0 },
      debuffs_json: { atkDebuff: 0, defDebuff: 0 },
      miniboss_kills: 2,
      current_doors_json: {
        doors: [
          { idx: 0, type: 'chest_buff', clue: 'chest', fidelity: 'accurate' },
          { idx: 1, type: 'chest_buff', clue: 'chest', fidelity: 'accurate' },
          { idx: 2, type: 'chest_buff', clue: 'chest', fidelity: 'accurate' },
        ],
        boss: DUNGEON_BOSSES[0],
      },
      updated_at: now.toISOString(),
    }],
  }, {
    beforeWriteHooks: {
      dungeon_runs: ({ op, state }) => {
        // Simulate peer Node B finalizing (retreat) right before Node A executes saveRun()!
        if (op === 'update' && !peerRetreated) {
          peerRetreated = true;
          state.dungeon_runs[0].status = 'retreated';
          state.users[0].linh_thach += 2800;
        }
      },
    },
  });

  await assert.rejects(
    () => chooseDungeonDoor(uid, 0, { supabase: db, now, rng: () => 0.1 }),
    /DUNGEON_RUN_STALE_OR_ENDED|tiến trình khác/i,
    'Stale saveRun() MUST fail CAS when peer node already finalized run',
  );
  assert.equal(db.state.dungeon_runs[0].status, 'retreated', 'Finalized run MUST NEVER be resurrected back to active');
  assert.equal(db.state.users[0].linh_thach, 2800, 'LT must stay 2800 (zero double payout)');

  // Subsequent retreat click sees no active run and pays 0 extra LT
  const retAfter = await retreatDungeonRun(uid, { supabase: db, now });
  assert.equal(retAfter.success, false);
  assert.equal(db.state.users[0].linh_thach, 2800);
});

test('2. HIGH #10 & #11: /bet claim-first settlement race, PostgREST (no .catch) rollback safety & max_stack enforcement', async (t) => {
  t.after(() => {
    __resetBetTestStore(null);
    __setSupabaseMockForBet(undefined);
  });

  const uid = '940000000000000002';
  const curEpoch = getBetEpochInfo().epoch;
  const pastEpoch = curEpoch - 2;
  const todayKey = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);

  // 2a. Concurrent settlement race: peer node wins bet_wagers claim and credits +195; losing node MUST NOT subtract payout or throw .catch TypeError
  let simulatedPeerClaim = false;
  const raceDb = createPostgrestMock({
    users: [{
      user_id: uid,
      linh_thach: 5000,
      bet_chips: 100,
      bet_win_streak: 0,
      bet_weekly_profit: 0,
      bet_weekly_key: null,
      bet_daily_won_chips: 0,
      bet_daily_won_date: todayKey,
    }],
    bet_rounds: [{
      round_id: pastEpoch,
      bot_a_json: buildFullBotLoadout(111, { isUniqueTier: true }, 'A'),
      bot_b_json: buildFullBotLoadout(222, { isUniqueTier: true }, 'B'),
      winner_side: 'A',
      battle_summary_json: { combatants: { attacker: {}, defender: {} }, turnCount: 5 },
    }],
    bet_wagers: [{
      id: 901,
      user_id: uid,
      round_id: pastEpoch,
      side: 'A',
      amount: 100,
      status: 'open',
      payout: 0,
    }],
  }, {
    beforeWriteHooks: {
      bet_wagers: ({ op, state }) => {
        if (op === 'update' && !simulatedPeerClaim) {
          simulatedPeerClaim = true;
          // Peer Node A atomically claimed wager #901 & credited +195 chips!
          state.bet_wagers[0].status = 'won';
          state.bet_wagers[0].payout = 195;
          state.users[0].bet_chips = 295;
        }
      },
    },
  });
  __setSupabaseMockForBet(raceDb);
  const hubRace = await getBetHub(uid);
  assert.equal(hubRace.success, true);
  assert.equal(raceDb.state.users[0].bet_chips, 295, 'Losing settlement node MUST preserve winning 295 bet_chips (never subtract 195)');
  assert.equal(hubRace.user.bet_chips, 295, 'Hub must reflect fresh 295 bet_chips settled by peer node');

  // 2b. Rollback on users update failure after wager claim (PostgREST builder has NO .catch!) -> wager cleanly reverts to open without TypeError
  let failUserUpdOnce = true;
  const rbDb = createPostgrestMock({
    users: [{
      user_id: uid,
      linh_thach: 5000,
      bet_chips: 100,
      bet_win_streak: 0,
      bet_weekly_profit: 0,
      bet_weekly_key: null,
      bet_daily_won_chips: 0,
      bet_daily_won_date: todayKey,
    }],
    bet_rounds: raceDb.state.bet_rounds,
    bet_wagers: [{
      id: 902,
      user_id: uid,
      round_id: pastEpoch,
      side: 'A',
      amount: 100,
      status: 'open',
      payout: 0,
    }],
  }, {
    writeHooks: {
      users: ({ op, payload }) => {
        if (op === 'update' && payload?.bet_chips !== undefined && failUserUpdOnce) {
          failUserUpdOnce = false;
          return { data: null, error: { message: 'SIMULATED_USERS_UPD_ERR' } };
        }
        return null;
      },
    },
  });
  __setSupabaseMockForBet(rbDb);
  await assert.rejects(() => getBetHub(uid), { message: /SIMULATED_USERS_UPD_ERR/ });
  assert.equal(rbDb.state.bet_wagers[0].status, 'open', 'Wager MUST roll back to open when users update fails (with zero .catch TypeError)');
  assert.equal(rbDb.state.users[0].bet_chips, 100);

  // Retry succeeds cleanly and credits winning payout!
  const hubOk = await getBetHub(uid);
  assert.equal(hubOk.success, true);
  assert.equal(rbDb.state.bet_wagers[0].status, 'won');
  assert.ok(rbDb.state.users[0].bet_chips > 100);

  // 2c. HIGH #11: buyBetShopItem enforces max_stack (tower_reset_card = 15, enchant_stone = 99) + rollback with no .catch crash!
  const shopDb = createPostgrestMock({
    users: [{ user_id: uid, linh_thach: 0, bet_chips: 20000, bet_win_streak: 0, bet_weekly_profit: 0, bet_daily_won_chips: 0, bet_daily_won_date: todayKey }],
    bet_wagers: [],
    bet_shop_purchases: [],
    user_inventory: [
      { user_id: uid, item_id: 'tower_reset_card', category: 'consumable', quantity: 15 },
      { user_id: uid, item_id: 'enchant_stone', category: 'consumable', quantity: 99 },
    ],
  });
  __setSupabaseMockForBet(shopDb);
  const cappedTower = await buyBetShopItem(uid, 'tower_reset_card', 1);
  assert.equal(cappedTower.success, false);
  assert.equal(cappedTower.error, 'EXCEEDS_MAX_STACK');
  assert.equal(shopDb.state.users[0].bet_chips, 20000, 'Chips must not be deducted when at max_stack');
  assert.equal(shopDb.state.user_inventory.find((r) => r.item_id === 'tower_reset_card').quantity, 15);

  const cappedStone = await buyBetShopItem(uid, 'enchant_stone', 1);
  assert.equal(cappedStone.success, false);
  assert.equal(cappedStone.error, 'EXCEEDS_MAX_STACK');

  // 2d. Simulate atomic race where inventory reaches 15 between pre-check and adjustInventoryQtyAtomic -> rolls back bet_shop_purchases (delete) & chips cleanly without .catch TypeError!
  shopDb.state.user_inventory.find((r) => r.item_id === 'tower_reset_card').quantity = 14;
  let bumpBeforeInv = true;
  const shopRaceDb = createPostgrestMock(shopDb.state, {
    beforeWriteHooks: {
      bet_shop_purchases: ({ op, state }) => {
        if (op === 'upsert' && bumpBeforeInv) {
          bumpBeforeInv = false;
          state.user_inventory.find((r) => r.item_id === 'tower_reset_card').quantity = 15;
        }
      },
    },
  });
  __setSupabaseMockForBet(shopRaceDb);
  const raceBuy = await buyBetShopItem(uid, 'tower_reset_card', 1);
  assert.equal(raceBuy.success, false);
  assert.equal(raceBuy.error, 'EXCEEDS_MAX_STACK');
  assert.equal(shopRaceDb.state.users[0].bet_chips, 20000, 'Chips must be refunded on EXCEEDS_MAX_STACK rollback');
  assert.equal(shopRaceDb.state.bet_shop_purchases.length, 0, 'bet_shop_purchases must be rolled back without .catch TypeError');
});

test('3. HIGH #12 & #13: /dungeon loadout-swap anti-1-turn scaling & F12 pity preserved on rollback', async (t) => {
  t.after(() => {
    __resetDungeonTestStore(null);
    __setSupabaseMockForDungeon(undefined);
  });

  const uid = '940000000000000003';
  const now = new Date('2026-12-17T09:00:00.000Z');
  const todayKey = getVnDateKey(now);
  const weekKey = getVnWeekKey(now);

  // 3a. HIGH #12: Weak start snapshot (hp=2500, atk=350, def=200) vs swapped-in maxed Hon Nguyen profile
  const swapDb = createPostgrestMock({
    users: [{ user_id: uid, linh_thach: 0 }],
    user_quests: [{ user_id: uid, weekly_dungeon_explorer_done: 0 }],
    v20_pity_claims: [{ user_id: uid, hon_nguyen_dungeon_pity: 0, hon_nguyen_weekly_drop_key: null }],
    dungeon_runs: [{
      id: 702,
      user_id: uid,
      date_key: todayKey,
      run_number: 1,
      status: 'active',
      floor: 12,
      max_floors: 12,
      hp_pct: 100,
      player_power: 5000,
      bag_lt: 700,
      bag_items_json: { list: [] },
      buffs_json: { maxHp: 2500, maxLtCap: 800, atk: 350, def: 200, spd: 200, crit: 0.15, atkBuff: 0, defBuff: 0, critBuff: 0 },
      debuffs_json: { atkDebuff: 0, defDebuff: 0 },
      miniboss_kills: 3,
      current_doors_json: { doors: [], boss: DUNGEON_BOSSES[0] },
      updated_at: now.toISOString(),
    }],
  });

  const hnPetMeta = PET_BY_TYPE.hon_don_so_nguyen_angel;
  const swappedHnProfile = {
    user_id: uid,
    username: 'Swapper',
    level: 100,
    pet: {
      pet_type: hnPetMeta.pet_type,
      pet_name: ALL_V20_HON_NGUYEN_BY_PET[hnPetMeta.pet_type]?.hon_nguyen_name || hnPetMeta.pet_name,
      rarity: 'Tối Thượng Hồn Nguyên',
      rarity_key: 'hon_nguyen',
      element: hnPetMeta.element,
      level: 100,
      star: 10,
      enchant_grade: 'S',
      is_evolved: true,
      evo_stats_applied: true,
      is_hon_nguyen: true,
      hn_stats_applied: true,
      base_atk: 55000,
      base_def: 32000,
      base_spd: 18000,
      bonus_hp: 180000,
      equipment: {},
    },
  };

  const swapRes = await chooseDungeonDoor(uid, 0, {
    supabase: swapDb,
    now,
    rng: () => 0.5,
    playerProfile: swappedHnProfile,
  });
  assert.equal(swapRes.success, true);
  assert.equal(swapRes.status, 'defeated', 'Mid-run loadout swap into weak snapshot MUST scale Boss UP against live HN stats & defeat 2500-HP exploiter (zero 1-turn F12 clear!)');

  // 3b. HIGH #13: F12 Dao Tinh pity=35 MUST NOT burn when grantDungeonRewards rolls back (transient user_quests failure)
  let failQuestOnce = true;
  const pityDb = createPostgrestMock({
    users: [{ user_id: uid, linh_thach: 0 }],
    user_quests: [{ user_id: uid, weekly_dungeon_explorer_done: 0 }],
    user_inventory: [],
    v20_pity_claims: [{ user_id: uid, hon_nguyen_dungeon_pity: 35, hon_nguyen_weekly_drop_key: null }],
    dungeon_runs: [{
      id: 703,
      user_id: uid,
      date_key: todayKey,
      run_number: 2,
      status: 'active',
      floor: 12,
      max_floors: 12,
      hp_pct: 100,
      player_power: 200000,
      bag_lt: 2000,
      bag_items_json: { list: [] },
      buffs_json: { maxHp: 50000, maxLtCap: 3000, atk: 8000, def: 4000, crit: 0.25, atkBuff: 0, defBuff: 0, critBuff: 0 },
      debuffs_json: { atkDebuff: 0, defDebuff: 0 },
      miniboss_kills: 3,
      current_doors_json: { doors: [], boss: DUNGEON_BOSSES[2] },
      updated_at: now.toISOString(),
    }],
  }, {
    writeHooks: {
      user_quests: ({ op }) => {
        if (op === 'update' && failQuestOnce) {
          failQuestOnce = false;
          return { data: null, error: { message: 'SIMULATED_QUEST_TRANSIENT_FAIL' } };
        }
        return null;
      },
    },
  });

  await assert.rejects(
    () => chooseDungeonDoor(uid, 0, { supabase: pityDb, now, rng: () => 0.99, forceBossWon: true }),
    /SIMULATED_QUEST_TRANSIENT_FAIL/,
  );
  assert.equal(pityDb.state.dungeon_runs[0].status, 'active', 'Run must revert to active on rollback');
  assert.equal(pityDb.state.v20_pity_claims[0].hon_nguyen_dungeon_pity, 35, 'Pity 35 MUST NOT be burned on rollback');
  assert.equal(pityDb.state.v20_pity_claims[0].hon_nguyen_weekly_drop_key, null, 'Weekly drop key MUST NOT lock out on rollback');
  assert.equal(
    Number(pityDb.state.user_inventory.find((r) => r.item_id === 'hon_nguyen_dao_tinh')?.quantity || 0),
    0,
  );

  // Retry succeeds -> grants 1x hon_nguyen_dao_tinh via hard pity 36 AND persists pity=0 + weekly key
  const retryClear = await chooseDungeonDoor(uid, 0, { supabase: pityDb, now, rng: () => 0.99, forceBossWon: true });
  assert.equal(retryClear.success, true);
  assert.equal(retryClear.status, 'cleared');
  assert.equal(
    Number(pityDb.state.user_inventory.find((r) => r.item_id === 'hon_nguyen_dao_tinh')?.quantity || 0),
    1,
    'Retry after rollback MUST award hard-pity Hon Nguyen Dao Tinh',
  );
  assert.equal(pityDb.state.v20_pity_claims[0].hon_nguyen_dungeon_pity, 0);
  assert.equal(pityDb.state.v20_pity_claims[0].hon_nguyen_weekly_drop_key, weekKey);
});

test('4. HIGH #14: /tournament fail-closed rewards_claimed & full rollback on LT or inventory grant failure', async () => {
  const uid = '940000000000000004';
  const now = new Date('2026-12-17T09:00:00.000Z');
  const todayKey = getVnDateKey(now);

  // 4a. Transient users LT failure rolls back rewards_claimed=false & run.status='drafting' so retry pays full 15,000 LT
  let failLtOnce = true;
  const dbLtFail = createPostgrestMock({
    users: [{ user_id: uid, username: 'TournRetry', level: 80, linh_thach: 0 }],
    user_inventory: [],
    user_tournament_daily: [{ user_id: uid, date_key: todayKey, runs_used: 1, best_stage: 30, resets_used: 0 }],
    tournament_runs: [{
      run_id: 'tourn_rb_lt_1',
      leader_user_id: uid,
      party_size: 1,
      status: 'drafting',
      current_stage: 30,
      started_date: todayKey,
      state_json: { cleared_stage: 30 },
      updated_at: now.toISOString(),
    }],
    tournament_participants: [{
      run_id: 'tourn_rb_lt_1',
      user_id: uid,
      status: 'active',
      picked_pet_type: 'bach_kim_ho_tu',
      auto_pick_streak: 0,
      frozen_reward_stage: null,
      total_damage_dealt: 999999,
      rewards_claimed: false,
      participant_json: { slot_index: 0, username: 'TournRetry', pet: { pet_type: 'bach_kim_ho_tu', pet_name: 'Bach Kim', level: 100, star: 10, enchant_grade: 'S' } },
      updated_at: now.toISOString(),
    }],
  }, {
    writeHooks: {
      users: ({ op }) => {
        if (op === 'update' && failLtOnce) {
          failLtOnce = false;
          return { data: null, error: { message: 'SIMULATED_LT_TRANSIENT_ERR' } };
        }
        return null;
      },
    },
  });

  await assert.rejects(
    () => cashoutTournamentRun(uid, { supabase: dbLtFail, now, rng: () => 0.99, allSourceLtBonusPct: 0 }),
    /grantLt|SIMULATED_LT_TRANSIENT_ERR/i,
  );
  assert.equal(dbLtFail.state.tournament_participants[0].rewards_claimed, false, 'rewards_claimed MUST roll back to false on LT grant failure');
  assert.equal(dbLtFail.state.tournament_runs[0].status, 'drafting', 'Run status MUST roll back to drafting so player can retry');
  assert.equal(dbLtFail.state.users[0].linh_thach, 0);

  // Retry succeeds and pays full 15,000 LT!
  const retryCash = await cashoutTournamentRun(uid, { supabase: dbLtFail, now, rng: () => 0.99, allSourceLtBonusPct: 0 });
  assert.equal(retryCash.success, true);
  assert.equal(retryCash.settled, true);
  assert.equal(dbLtFail.state.users[0].linh_thach, 15000, 'Retry must pay full 15,000 LT');
  assert.equal(dbLtFail.state.tournament_participants[0].rewards_claimed, true);
  assert.equal(dbLtFail.state.tournament_runs[0].status, 'cashed_out');

  // 4b. Fail-open guard check: null claimedRows MUST fail closed (0 LT paid!)
  const dbNullClaim = createPostgrestMock({
    users: [{ user_id: uid, username: 'NullClaim', level: 80, linh_thach: 0 }],
    user_inventory: [],
    user_tournament_daily: [{ user_id: uid, date_key: todayKey, runs_used: 1, best_stage: 20, resets_used: 0 }],
    tournament_runs: [{
      run_id: 'tourn_null_claim',
      leader_user_id: uid,
      party_size: 1,
      status: 'drafting',
      current_stage: 20,
      started_date: todayKey,
      state_json: { cleared_stage: 20 },
      updated_at: now.toISOString(),
    }],
    tournament_participants: [{
      run_id: 'tourn_null_claim',
      user_id: uid,
      status: 'active',
      rewards_claimed: false,
      total_damage_dealt: 50000,
      participant_json: { slot_index: 0, username: 'NullClaim' },
      updated_at: now.toISOString(),
    }],
  }, {
    writeHooks: {
      tournament_participants: ({ op, payload }) => {
        if (op === 'update' && payload?.rewards_claimed === true) {
          return { data: null, error: null };
        }
        return null;
      },
    },
  });
  await assert.rejects(
    () => cashoutTournamentRun(uid, { supabase: dbNullClaim, now, rng: () => 0.99, allSourceLtBonusPct: 0 }),
    /CAS_UNCONFIRMED_NULL_RESULT/,
  );
  assert.equal(dbNullClaim.state.users[0].linh_thach, 0, 'Null claimedRows MUST NEVER pay LT');

  // 4c. Item grant failure after LT grant rolls back BOTH LT AND rewards_claimed!
  let failInvOnce = true;
  const dbInvFail = createPostgrestMock({
    users: [{ user_id: uid, username: 'InvFail', level: 80, linh_thach: 100 }],
    user_inventory: [],
    user_tournament_daily: [{ user_id: uid, date_key: todayKey, runs_used: 1, best_stage: 30, resets_used: 0 }],
    tournament_runs: [{
      run_id: 'tourn_inv_fail',
      leader_user_id: uid,
      party_size: 1,
      status: 'drafting',
      current_stage: 30,
      started_date: todayKey,
      state_json: { cleared_stage: 30 },
      updated_at: now.toISOString(),
    }],
    tournament_participants: [{
      run_id: 'tourn_inv_fail',
      user_id: uid,
      status: 'active',
      rewards_claimed: false,
      total_damage_dealt: 100000,
      participant_json: { slot_index: 0, username: 'InvFail' },
      updated_at: now.toISOString(),
    }],
  }, {
    writeHooks: {
      user_inventory: ({ op }) => {
        if ((op === 'insert' || op === 'update' || op === 'upsert') && failInvOnce) {
          failInvOnce = false;
          return { data: null, error: { message: 'SIMULATED_INV_FAIL' } };
        }
        return null;
      },
    },
  });
  await assert.rejects(
    () => cashoutTournamentRun(uid, { supabase: dbInvFail, now, rng: () => 0.99, allSourceLtBonusPct: 0 }),
    /grantItem|SIMULATED_INV_FAIL/i,
  );
  assert.equal(dbInvFail.state.users[0].linh_thach, 100, 'LT must be rolled back when item grant fails');
  assert.equal(dbInvFail.state.tournament_participants[0].rewards_claimed, false);
  assert.equal(dbInvFail.state.tournament_runs[0].status, 'drafting');
});

test('5. HIGH #15: /tournament atomic stage advance CAS, mid-loop rollback, pick/reroll CAS & runs_used CAS', async () => {
  const uid1 = '940000000000000005';
  const uid2 = '940000000000000006';
  const now = new Date('2026-12-17T10:00:00.000Z');
  const todayKey = getVnDateKey(now);

  // 5a. Concurrent startTournamentRun runs_used CAS conflict rejects cleanly without opening duplicate run
  let peerStarted = false;
  const startRaceDb = createPostgrestMock({
    users: [{ user_id: uid1, username: 'StartRace', level: 80, linh_thach: 0 }],
    user_tournament_daily: [{ user_id: uid1, date_key: todayKey, runs_used: 1, best_stage: 0, resets_used: 0 }],
    tournament_runs: [],
    tournament_participants: [],
  }, {
    beforeWriteHooks: {
      user_tournament_daily: ({ op, state }) => {
        if (op === 'update' && !peerStarted) {
          peerStarted = true;
          state.user_tournament_daily[0].runs_used = 2; // Peer node consumed last run!
        }
      },
    },
  });
  const startConflict = await startTournamentRun(uid1, { supabase: startRaceDb, now, rng: () => 0.2 });
  assert.equal(startConflict.success, false);
  assert.equal(startConflict.error, 'CONCURRENT_RUN_START');
  assert.equal(startRaceDb.state.tournament_runs.length, 0, 'No duplicate tournament_runs row may be created on CAS loss');

  // 5b. Concurrent advanceTournamentStage CAS conflict: peer node already advanced stage 0 -> 1
  const dbAdv = createPostgrestMock({
    users: [{ user_id: uid1, username: 'AdvRace', level: 80, linh_thach: 0 }],
    user_tournament_daily: [],
    tournament_runs: [],
    tournament_participants: [],
  });
  const st = await startTournamentRun(uid1, { supabase: dbAdv, now, rng: () => 0.2 });
  assert.equal(st.success, true);
  await pickTournamentCard(uid1, { choiceIndex: 0 }, { supabase: dbAdv, now });
  dbAdv.state.tournament_participants[0].participant_json.blessings.atkPct = 500;
  dbAdv.state.tournament_participants[0].participant_json.blessings.hpPct = 500;

  let peerAdvanced = false;
  const dbAdvRace = createPostgrestMock(dbAdv.state, {
    beforeWriteHooks: {
      tournament_runs: ({ op, state }) => {
        if (op === 'update' && !peerAdvanced) {
          peerAdvanced = true;
          state.tournament_runs[0].current_stage = 1;
          state.tournament_participants[0].total_damage_dealt = 12345;
        }
      },
    },
  });
  const advConflict = await advanceTournamentStage(uid1, { supabase: dbAdvRace, now, rng: () => 0.2, preRender: false });
  assert.equal(advConflict.success, false);
  assert.equal(advConflict.error, 'TOURNAMENT_STAGE_ALREADY_ADVANCED');
  assert.equal(dbAdvRace.state.tournament_participants[0].total_damage_dealt, 12345, 'Losing node MUST NOT double-add damage');

  // 5c. Mid-loop 2p participant write failure rolls back member 1 AND tournament_runs.current_stage
  const db2p = createPostgrestMock({
    users: [
      { user_id: uid1, username: 'Leader2p', level: 80, linh_thach: 0 },
      { user_id: uid2, username: 'Ally2p', level: 80, linh_thach: 0 },
    ],
    parties: [{ party_id: 'p_rb', leader_id: uid1 }],
    party_members: [
      { party_id: 'p_rb', user_id: uid1, joined_at: '2026-12-17T01:00:00.000Z' },
      { party_id: 'p_rb', user_id: uid2, joined_at: '2026-12-17T01:01:00.000Z' },
    ],
    user_tournament_daily: [],
    tournament_runs: [],
    tournament_participants: [],
  });
  const st2p = await startTournamentRun(uid1, { supabase: db2p, now, rng: () => 0.2 });
  assert.equal(st2p.success, true);
  await pickTournamentCard(uid1, { choiceIndex: 0 }, { supabase: db2p, now });
  await pickTournamentCard(uid2, { choiceIndex: 0 }, { supabase: db2p, now });
  for (const p of db2p.state.tournament_participants) {
    p.participant_json.blessings.atkPct = 500;
    p.participant_json.blessings.hpPct = 500;
  }

  let failMember2Once = true;
  const db2pFail = createPostgrestMock(db2p.state, {
    writeHooks: {
      tournament_participants: ({ op, filters }) => {
        const isUid2 = filters.some((f) => f.col === 'user_id' && String(f.val) === uid2);
        if (op === 'update' && isUid2 && failMember2Once) {
          failMember2Once = false;
          return { data: null, error: { message: 'SIMULATED_PART2_WRITE_FAIL' } };
        }
        return null;
      },
    },
  });
  await assert.rejects(
    () => advanceTournamentStage(uid1, { supabase: db2pFail, now, rng: () => 0.2, preRender: false }),
    /SIMULATED_PART2_WRITE_FAIL/,
  );
  assert.equal(db2pFail.state.tournament_runs[0].current_stage, 0, 'tournament_runs.current_stage must roll back to 0');
  assert.equal(db2pFail.state.tournament_participants[0].total_damage_dealt, 0, 'Member 1 damage must roll back to 0');
  assert.equal(db2pFail.state.tournament_participants[0].participant_json.pending_deck.picked, true, 'Member 1 pending_deck must NOT be left unpicked at stage 0');

  // 5d. Concurrent pickTournamentCard CAS prevents clobbering Stage N+1 deck
  const dbPickRace = createPostgrestMock(dbAdv.state, {
    beforeWriteHooks: {
      tournament_participants: ({ op, state }) => {
        if (op === 'update') {
          state.tournament_participants[0].updated_at = '2026-12-17T10:05:00.000Z';
        }
      },
    },
  });
  dbPickRace.state.tournament_participants[0].participant_json.pending_deck.picked = false;
  const pickRaceRes = await pickTournamentCard(uid1, { choiceIndex: 1 }, { supabase: dbPickRace, now });
  assert.equal(pickRaceRes.success, false);
  assert.equal(pickRaceRes.error, 'TOURNAMENT_STATE_CHANGED');
});

test('6. MEDIUM #22: /bet Genesis Tier equipment & domain pools have ZERO common/rare/epic & ZERO off-owner Cuu Cuc', () => {
  const vampireTypes = new Set([
    'huyet_to_nu_so_vampire',
    'huyet_nguyet_ba_tuoc_vampire',
    'ngan_huyet_thanh_vuong_vampire',
    'xich_hong_cong_chua_vampire',
    'u_huyet_co_nuong_vampire',
  ]);
  const forbiddenRarities = new Set(['common', 'rare', 'epic']);

  for (let i = 0; i < 200; i += 1) {
    const forced = i < 5 ? [...vampireTypes][i] : null;
    const bot = buildFullBotLoadout(50000 + i * 97, { isGenesisTier: true, forcedPetType: forced }, i % 2 === 0 ? 'A' : 'B');
    const eq = bot.profile.pet.equipment;
    const dl = bot.profile.domain_loadout;
    const isVamp = vampireTypes.has(bot.petType);

    for (const slot of ['weapon', 'gem', 'soul']) {
      const piece = eq[slot];
      assert.ok(piece?.item_id, `Genesis bot ${bot.petType} missing ${slot}`);
      assert.equal(forbiddenRarities.has(piece.rarity_key), false, `Genesis ${slot} leaked ${piece.rarity_key}: ${piece.item_id}`);
      if (piece.is_signature) {
        assert.equal(piece.owner_pet_id, bot.petType, `Genesis ${slot} leaked off-owner Cuu Cuc ${piece.item_id} onto ${bot.petType}`);
      }
      if (!isVamp) {
        assert.equal(Boolean(piece.is_signature), true, `Non-Vampire HN bot ${bot.petType} should equip own Cuu Cuc ${slot}`);
      } else {
        assert.equal(Boolean(piece.is_signature), false, `Vampire HN bot ${bot.petType} should equip unique mythic ${slot}`);
        assert.equal(piece.rarity_key, 'mythic');
        assert.equal(Boolean(piece.is_unique), true);
      }
    }

    for (const [slot, idKey] of [['domain', 'domain_id'], ['sense', 'sense_id'], ['realm', 'realm_id']]) {
      const d = dl[slot];
      assert.ok(d?.[idKey], `Genesis bot ${bot.petType} missing ${slot}`);
      assert.equal(forbiddenRarities.has(d.rarity_key), false, `Genesis ${slot} leaked ${d.rarity_key}: ${d[idKey]}`);
      if (d.is_signature) {
        assert.equal(d.owner_pet_id, bot.petType, `Genesis ${slot} leaked off-owner Cuu Cuc ${d[idKey]} onto ${bot.petType}`);
      }
      if (isVamp) {
        assert.equal(Boolean(d.is_signature), true, `Vampire HN bot ${bot.petType} should equip own Huyet Vuc Cuu Cuc ${slot}`);
      } else {
        assert.equal(Boolean(d.is_signature), false, `Non-Vampire HN bot ${bot.petType} should equip unique mythic ${slot}`);
        assert.equal(d.rarity_key, 'mythic');
        assert.equal(Boolean(d.is_unique), true);
      }
    }
  }

  // Non-Genesis Unique & Mythic tiers must also leak ZERO signatures
  for (let i = 0; i < 60; i += 1) {
    const bot = buildFullBotLoadout(90000 + i * 31, { isUniqueTier: i % 2 === 0 }, 'A');
    for (const slot of ['weapon', 'gem', 'soul']) {
      assert.equal(Boolean(bot.profile.pet.equipment[slot]?.is_signature), false);
      assert.equal(bot.profile.pet.equipment[slot]?.rarity_key, 'mythic');
    }
    for (const slot of ['domain', 'sense', 'realm']) {
      assert.equal(Boolean(bot.profile.domain_loadout[slot]?.is_signature), false);
      assert.equal(bot.profile.domain_loadout[slot]?.rarity_key, 'mythic');
    }
  }
});

test('7. MEDIUM #24 & #26: /tournament 24 non-boss maxTurns=60+SD51 & Deck Canvas rev hash/validation after pick', async () => {
  // 7a. MEDIUM #24: All 24 non-boss stages use maxTurns=60, suddenDeathStartTurn=51, symmetricSuddenDeath=true
  for (let s = 1; s <= TOURNAMENT_MAX_STAGE; s += 1) {
    const opt = resolveTournamentStageBattleOptions(s);
    if (s % 5 === 0) {
      assert.equal(opt.maxTurns, 45);
      assert.equal(opt.suddenDeathStartTurn, 36);
      assert.equal(opt.symmetricSuddenDeath, true);
    } else {
      assert.equal(opt.maxTurns, 60, `Non-boss stage ${s} must use maxTurns=60`);
      assert.equal(opt.suddenDeathStartTurn, 51, `Non-boss stage ${s} must enable Sudden Death at Turn 51`);
      assert.equal(opt.symmetricSuddenDeath, true, `Non-boss stage ${s} must use symmetric Sudden Death`);
    }
  }

  // 7b. MEDIUM #26: Deck rev changes after pick & stale rev URL returns 404 (no CDN cache poisoning)
  clearBattleLogStoreMemory();
  const uid = '940000000000000007';
  const now = new Date('2026-12-17T10:30:00.000Z');
  const db = createPostgrestMock({
    users: [{ user_id: uid, username: 'DeckRevUser', level: 80, linh_thach: 0 }],
    user_tournament_daily: [],
    tournament_runs: [],
    tournament_participants: [],
  });
  const start = await startTournamentRun(uid, { supabase: db, now, rng: () => 0.15 });
  assert.equal(start.success, true);

  const deckBefore = await openTournamentPersonalDeck(uid, { supabase: db, now, preRender: false });
  assert.equal(deckBefore.success, true);
  assert.equal(deckBefore.picked, false);
  const revBefore = deckBefore.deck_revision;

  const pickRes = await pickTournamentCard(uid, { choiceIndex: 1 }, { supabase: db, now });
  assert.equal(pickRes.success, true);

  const deckAfter = await openTournamentPersonalDeck(uid, { supabase: db, now, preRender: false });
  assert.equal(deckAfter.success, true);
  assert.equal(deckAfter.picked, true);
  assert.equal(deckAfter.picked_index, 1);
  const revAfter = deckAfter.deck_revision;

  assert.notEqual(revAfter, revBefore, 'Deck revision hash MUST change after picking a card!');
  assert.notEqual(deckAfter.image_url, deckBefore.image_url, 'Deck image_url MUST change after picking a card!');
  assert.notEqual(
    buildTournamentDeckRevisionHash(deckAfter.choices, { picked: true, picked_index: 0 }),
    buildTournamentDeckRevisionHash(deckAfter.choices, { picked: true, picked_index: 1 }),
  );

  // Valid current rev renders 200 WebP; stale pre-pick rev returns 404 DECK_CARD_REVISION_MISMATCH!
  clearBattleLogStoreMemory();
  const okImg = await getTournamentDeckCardImage({
    runId: start.run_id,
    userId: uid,
    stage: 0,
    rev: revAfter,
  }, { supabase: db });
  assert.equal(okImg.ok, true);
  assert.equal(okImg.status, 200);

  clearBattleLogStoreMemory();
  const staleImg = await getTournamentDeckCardImage({
    runId: start.run_id,
    userId: uid,
    stage: 0,
    rev: revBefore,
  }, { supabase: db });
  assert.equal(staleImg.ok, false);
  assert.equal(staleImg.status, 404);
  assert.equal(staleImg.error, 'DECK_CARD_REVISION_MISMATCH');
});

test('8. MEDIUM #27: Cross-node Reset Card double-burn DB CAS in useDungeonResetCard & useTournamentResetCard', async (t) => {
  t.after(() => {
    __resetDungeonTestStore(null);
    __setSupabaseMockForDungeon(undefined);
  });

  const uid = '940000000000000008';
  const now = new Date('2026-12-17T11:00:00.000Z');
  const todayKey = getVnDateKey(now);

  // 8a. Dungeon reset card CAS conflict refunds card cleanly
  let peerDungeonReset = false;
  const dgDb = createPostgrestMock({
    users: [{ user_id: uid, linh_thach: 0 }],
    user_inventory: [{ user_id: uid, item_id: 'dungeon_reset_card', category: 'consumable', quantity: 2 }],
    user_quests: [{ user_id: uid, quest_date: todayKey, dungeon_bonus_runs: 0, dungeon_bonus_date: null, dungeon_resets_today: 0 }],
    dungeon_runs: [{ id: 801, user_id: uid, date_key: todayKey, run_number: 1, status: 'cleared', floor: 12 }],
  }, {
    beforeWriteHooks: {
      user_quests: ({ op, state }) => {
        if (op === 'update' && !peerDungeonReset) {
          peerDungeonReset = true;
          state.user_quests[0].dungeon_resets_today = 1;
          state.user_quests[0].dungeon_bonus_runs = 1;
          state.user_quests[0].dungeon_bonus_date = todayKey;
        }
      },
    },
  });
  const dgRaceRes = await useDungeonResetCard(uid, { supabase: dgDb, now });
  assert.equal(dgRaceRes.success, false);
  assert.equal(dgRaceRes.error, 'DAILY_RESET_LIMIT_REACHED');
  assert.equal(dgRaceRes.rolled_back, true);
  assert.equal(dgDb.state.user_inventory[0].quantity, 2, 'Dungeon reset card MUST be refunded on cross-node CAS conflict');

  // 8b. Tournament reset card CAS conflict refunds card cleanly
  let peerTournReset = false;
  const tnDb = createPostgrestMock({
    users: [{ user_id: uid, username: 'ResetRace', level: 50, linh_thach: 0 }],
    user_inventory: [{ user_id: uid, item_id: 'tournament_reset_card', category: 'consumable', quantity: 2 }],
    user_tournament_daily: [{ user_id: uid, date_key: todayKey, runs_used: 2, best_stage: 10, resets_used: 0, weekly_resets_used: 0, weekly_reset_key: null }],
    tournament_runs: [],
    tournament_participants: [],
  }, {
    beforeWriteHooks: {
      user_tournament_daily: ({ op, state }) => {
        if (op === 'update' && !peerTournReset) {
          peerTournReset = true;
          state.user_tournament_daily[0].resets_used = 1;
          state.user_tournament_daily[0].weekly_resets_used = 1;
          state.user_tournament_daily[0].weekly_reset_key = getVnWeekKey(now);
        }
      },
    },
  });
  const tnRaceRes = await useTournamentResetCard(uid, { supabase: tnDb, now });
  assert.equal(tnRaceRes.success, false);
  assert.equal(tnRaceRes.error, 'DAILY_RESET_LIMIT_REACHED');
  assert.equal(tnRaceRes.rolled_back, true);
  assert.equal(tnDb.state.user_inventory[0].quantity, 2, 'Tournament reset card MUST be refunded on cross-node CAS conflict');
});

test('9. LOW #34: Ver 3.0 Vampire Huyet Vuc Cuu Cuc in /tournament Tier-3 decks & stale copy fixes', async () => {
  const vampireTypes = [
    'huyet_to_nu_so_vampire',
    'huyet_nguyet_ba_tuoc_vampire',
    'ngan_huyet_thanh_vuong_vampire',
    'xich_hong_cong_chua_vampire',
    'u_huyet_co_nuong_vampire',
  ];

  const rng = createSeededTournamentRng('vampire_tourn_sig_test');
  for (const vType of vampireTypes) {
    const petMeta = PET_BY_TYPE[vType];
    let state = {
      username: 'VampTester',
      pet: {
        pet_type: vType,
        pet_name: petMeta.pet_name,
        element: petMeta.element,
        level: 100,
        star: 10,
        enchant_grade: 'S',
        is_evolved: true,
        is_hon_nguyen: true,
        rarity_key: 'hon_nguyen',
      },
      equipment: { weapon: null, gem: null, soul: null },
      domain_loadout: { domain: null, sense: null, realm: null },
    };

    let sigDomCard = null;
    for (let i = 0; i < 60 && !sigDomCard; i += 1) {
      const deck = drawTournamentCoDuyenDeck(26, state, rng);
      sigDomCard = deck.find((c) => c.effect?.kind === 'equip_signature_domain') || null;
    }
    assert.ok(sigDomCard, `Vampire ${vType} MUST be able to draw own Huyet Vuc Cuu Cuc in Tier-3 deck`);

    state = applyTournamentCardChoice(state, sigDomCard);
    const slot = sigDomCard.effect.slot;
    const equipped = state.domain_loadout[slot];
    assert.equal(equipped?.is_signature_domain, true);
    assert.equal(equipped?.owner_pet_id, vType);
    assert.equal(equipped?.signature_stage, 1);

    // Awaken Huyet Vuc D1 -> D2
    let awakenCard = null;
    for (let i = 0; i < 60 && !awakenCard; i += 1) {
      const deck = drawTournamentCoDuyenDeck(27, state, rng);
      awakenCard = deck.find((c) => c.effect?.kind === 'awaken_signature_domain') || null;
    }
    assert.ok(awakenCard, `Vampire ${vType} MUST be able to awaken Huyet Vuc Cuu Cuc D1->D2`);
    state = applyTournamentCardChoice(state, awakenCard);
    assert.equal(state.domain_loadout[slot].signature_stage, 2);

    // Normal domain triad must NOT overwrite equipped Huyet Vuc Cuu Cuc
    const beforeId = state.domain_loadout[slot].domain_id || state.domain_loadout[slot].sense_id || state.domain_loadout[slot].realm_id;
    state = applyTournamentCardChoice(state, {
      card_id: 't3_triad_test',
      effect: { kind: 'equip_domain_triad', domain_id: 'domain_unique_1', sense_id: 'sense_unique_1', realm_id: 'realm_unique_1' },
    });
    const afterId = state.domain_loadout[slot].domain_id || state.domain_loadout[slot].sense_id || state.domain_loadout[slot].realm_id;
    assert.equal(afterId, beforeId, 'Normal domain triad must never overwrite Vampire Huyet Vuc Cuu Cuc');

    // Compiles cleanly with signature_stage=2 preserved
    const compiled = await compileTournamentVirtualParticipant('940000000000000009', state);
    assert.equal(compiled.domainLoadout?.[slot]?.is_signature_domain, true);
    assert.equal(compiled.domainLoadout?.[slot]?.signature_stage, 2);

    // Renders cleanly on Deck Canvas!
    const buf = await renderTournamentDeckCard({
      deck_kind: 'co_duyen',
      stage: 26,
      next_stage: 27,
      username: 'VampTester',
      pet: state.pet,
      choices: [sigDomCard, awakenCard, drawTournamentCoDuyenDeck(27, state, rng)[2]],
    }, { format: 'webp' });
    assert.ok(Buffer.isBuffer(buf) && buf.length > 5000);
  }

  // Enemy waves across all 30 stages MUST NEVER leak Vampire signature domains
  for (let s = 1; s <= TOURNAMENT_MAX_STAGE; s += 1) {
    const wave = buildTournamentEnemyWaveSpecs(s, 1);
    for (const u of wave.units) {
      if (u.domain?.domain_id) assert.equal(Boolean(DOMAIN_BY_ID[u.domain.domain_id]?.is_signature), false);
      if (u.sense?.sense_id) assert.equal(Boolean(DIVINE_SENSE_BY_ID[u.sense.sense_id]?.is_signature), false);
      if (u.realm?.realm_id) assert.equal(Boolean(DIVINE_REALM_BY_ID[u.realm.realm_id]?.is_signature), false);
    }
  }

  // Verify stale copy fixes
  const clueBankSrc = fs.readFileSync(path.join(ROOT, 'src/data/v19DungeonClueBank.js'), 'utf8');
  assert.equal(clueBankSrc.includes('4.000 LT'), false, 'v19DungeonClueBank must not say 4.000 LT');
  assert.equal(clueBankSrc.includes('3.000 LT'), true);

  const deckRendererSrc = fs.readFileSync(path.join(ROOT, 'src/canvas/tournamentDeckRenderer.js'), 'utf8');
  assert.equal(deckRendererSrc.includes('Lv.50 • 5 Sao'), false, 'tournamentDeckRenderer must say Lv.60 • 6 Sao');

  const idleDb = createPostgrestMock({
    users: [{ user_id: '940000000000000010', username: 'IdleCopyCheck', level: 80, linh_thach: 0 }],
    user_tournament_daily: [],
    tournament_runs: [],
    tournament_participants: [],
    parties: [],
    party_members: [],
  });
  const idleHub = await getOrResumeTournamentHub('940000000000000010', { supabase: idleDb });
  assert.equal(idleHub.description.includes('Lv.60 • 6 Sao • Ấn B'), true);
  assert.equal(idleHub.description.includes('Lv.50 • 5 Sao • Ấn C'), false);
});

test('10. Group 3 HIGH #12 (#147): /dungeon rejects exploring and injured active pets on startDungeonRun & chooseDungeonDoor', async (t) => {
  t.after(() => {
    __resetDungeonTestStore(null);
    __setSupabaseMockForDungeon(undefined);
  });

  const uid = '940000000000000011';
  const now = new Date('2026-12-17T12:00:00.000Z');
  const todayKey = getVnDateKey(now);

  // 10a. Exploring pet blocked from starting a new dungeon run (0 dungeon_runs created!)
  const expDb = createPostgrestMock({
    users: [{ user_id: uid, linh_thach: 0 }],
    user_quests: [{ user_id: uid, dungeon_bonus_runs: 0, dungeon_bonus_date: null, dungeon_resets_today: 0 }],
    user_pets: [{ id: 1, user_id: uid, pet_name: 'Huyền Vũ Thần Quy', pet_type: 'huyen_vu_than_quy', is_active: true, status: 'exploring' }],
    dungeon_runs: [],
  });
  const startExp = await startDungeonRun(uid, { supabase: expDb, now });
  assert.equal(startExp.success, false);
  assert.equal(startExp.error, 'PET_BUSY_EXPLORING');
  assert.equal(expDb.state.dungeon_runs.length, 0, 'Exploring pet must NOT open a dungeon run');

  // 10b. Injured pet blocked from starting a new dungeon run
  expDb.state.user_pets[0].status = 'injured';
  const startInj = await startDungeonRun(uid, { supabase: expDb, now });
  assert.equal(startInj.success, false);
  assert.equal(startInj.error, 'PET_INJURED');
  assert.equal(expDb.state.dungeon_runs.length, 0, 'Injured pet must NOT open a dungeon run');

  // 10c. Active run started with idle pet, then pet becomes exploring or injured -> chooseDungeonDoor blocked cleanly without advancing floor!
  expDb.state.user_pets[0].status = 'idle';
  const startedOk = await startDungeonRun(uid, { supabase: expDb, now });
  assert.equal(startedOk.success, true);
  assert.equal(expDb.state.dungeon_runs.length, 1);

  expDb.state.user_pets[0].status = 'exploring';
  const doorExp = await chooseDungeonDoor(uid, 0, { supabase: expDb, now, rng: () => 0.1 });
  assert.equal(doorExp.success, false);
  assert.equal(doorExp.error, 'PET_BUSY_EXPLORING');
  assert.equal(expDb.state.dungeon_runs[0].floor, 1, 'Floor must NOT advance when pet is exploring');

  expDb.state.user_pets[0].status = 'injured';
  const doorInj = await chooseDungeonDoor(uid, 0, { supabase: expDb, now, rng: () => 0.1 });
  assert.equal(doorInj.success, false);
  assert.equal(doorInj.error, 'PET_INJURED');
  assert.equal(expDb.state.dungeon_runs[0].floor, 1, 'Floor must NOT advance when pet is injured');
});
