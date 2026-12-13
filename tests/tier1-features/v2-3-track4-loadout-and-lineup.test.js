/**
 * tests/tier1-features/v2-3-track4-loadout-and-lineup.test.js
 * Ver 2.3 Wave 3A (DB Migration + Track 4 Tasks 11 & 12) Comprehensive Suite:
 * - Part A: Unified idempotent Ver 2.3 migration SQL (Tracks 4, 5, 6) + sync trigger exclusion parity
 * - Part B (Task 11): Solo Tower +15% (f >= 500), Team Tower +20% (F1..F300), and 6 audited fixes
 * - Part C (Task 12): 1600x800 WebP Team Tower Lineup Card, clearTeamTowerLoadout, Edge cache prewarm,
 *   (Đang trang bị: Bộ 1 / Bộ 1 • Bộ 2) across /inv, /phapbao, /linhthu, /linhvuc, /equip,
 *   and deploy_v2_3_track4_botghost.mjs offline verification.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import LZString from 'lz-string';
import { loadImage } from '@napi-rs/canvas';

import {
  computeTowerFloorRewardLt,
  TOWER_MILESTONE_BONUSES,
  getQuestStatus,
  resetTowerAttempts,
  __resetQuestTestStore,
} from '../../src/services/questService.js';
import { compileCombatant } from '../../src/services/battleEngine/statsCompiler.js';
import {
  adjustUserFarmEssenceAtomic,
  __resetAtomicLedgerWarningsForTest,
} from '../../src/utils/atomicLedger.js';
import * as tt from '../../src/services/teamTowerService.js';
import * as petBond from '../../src/services/petBondService.js';
import * as invSvc from '../../src/services/inventoryService.js';
import {
  renderTeamTowerLineupCard,
  computeTeamTowerCardSignature,
} from '../../src/canvas/teamTowerLineupRenderer.js';
import {
  buildUserLoadoutUsageMap,
  __setSupabaseMockForLoadout,
} from '../../src/services/loadoutService.js';
import {
  getDomainInventory,
  equipDomainEntity,
  dismantleDomainEntity,
  __setSupabaseMockForDomain,
} from '../../src/services/domainService.js';
import {
  EXCLUDED_SYNC_TABLES,
  EXCLUDED_SYNC_SEQUENCES,
  computeTopologicalTableOrder,
} from '../../scripts/migrate_v2_2_sync_triggers.mjs';
import { buildVer23Sql } from '../../scripts/migrate_v2_3_ver23_all.mjs';
import {
  patchInvLoadoutButtonWeights,
  patchNhiemvuTeamTowerClearButtons,
  buildPatchedTrack4FromInventory,
  assertStrictBotGhostGraph,
} from '../../scripts/deploy_v2_3_track4_botghost.mjs';
import { validateGraph } from '../../scripts/ga_builder_lib.mjs';
import {
  isEdgeCacheableImageRoute,
  buildBotGhostSafeRouterErrorPayload,
} from '../../cloudflare/sumi-api-router/routerCore.js';
import {
  IMAGE_URL_FIELD_KEYS,
  appendRenderRevisionToUrl,
} from '../../src/server.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

function createMockSupabase(initial = {}) {
  const state = {
    users: (initial.users || []).map((r) => ({ ...r })),
    user_pets: (initial.user_pets || []).map((r) => ({ ...r })),
    user_pet_items: (initial.user_pet_items || []).map((r) => ({ ...r })),
    user_domains: (initial.user_domains || []).map((r) => ({ ...r })),
    user_roles: (initial.user_roles || []).map((r) => ({ ...r })),
    user_inventory: (initial.user_inventory || []).map((r) => ({ ...r })),
    user_loadouts: initial.user_loadouts === undefined ? [] : initial.user_loadouts.map((r) => ({ ...r })),
    user_team_tower: (initial.user_team_tower || []).map((r) => ({ ...r })),
    user_shop_staff: (initial.user_shop_staff || []).map((r) => ({ ...r })),
    user_quanli_profiles: (initial.user_quanli_profiles || []).map((r) => ({ ...r })),
    user_shops: (initial.user_shops || []).map((r) => ({ ...r })),
    explorer_expeditions: (initial.explorer_expeditions || []).map((r) => ({ ...r })),
    v20_pity_claims: (initial.v20_pity_claims || []).map((r) => ({ ...r })),
    user_frames: (initial.user_frames || []).map((r) => ({ ...r })),
    user_quests: (initial.user_quests || []).map((r) => ({ ...r })),
    user_backgrounds: (initial.user_backgrounds || []).map((r) => ({ ...r })),
  };

  const omitMissingLoadouts = Boolean(initial.omitUserLoadoutsTable);

  const conflictMap = {
    users: ['user_id'],
    user_team_tower: ['user_id'],
    v20_pity_claims: ['user_id'],
    user_quests: ['user_id'],
    user_quanli_profiles: ['user_id'],
    user_inventory: ['user_id', 'item_id'],
    user_frames: ['user_id', 'frame_id'],
    user_loadouts: ['user_id', 'slot_index'],
  };

  function makeBuilder(table) {
    const filters = [];
    const orders = [];
    let limitN = null;
    let mode = 'select';
    let payload = null;
    let upsertOpts = null;

    const applyFilters = (rows) => rows.filter((row) => filters.every((f) => f(row)));

    const execute = () => {
      if (omitMissingLoadouts && table === 'user_loadouts') {
        return { data: null, error: { code: '42P01', message: 'relation "public.user_loadouts" does not exist' } };
      }
      if (!state[table]) state[table] = [];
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
            const cmp = va > vb ? 1 : -1;
            return ord.ascending ? cmp : -cmp;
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
        const keep = [];
        const deleted = [];
        for (const r of rows) {
          if (filters.every((f) => f(r))) deleted.push(r);
          else keep.push(r);
        }
        state[table] = keep;
        return { data: deleted, error: null };
      }

      if (mode === 'insert' || mode === 'upsert') {
        const items = Array.isArray(payload) ? payload : [payload];
        const onCols = upsertOpts?.onConflict
          ? String(upsertOpts.onConflict).split(',').map((s) => s.trim())
          : (conflictMap[table] || ['id']);
        const out = [];
        for (const it of items) {
          const idx = rows.findIndex((r) => onCols.every((c) => String(r[c]) === String(it[c])));
          if (idx >= 0 && mode === 'upsert') {
            rows[idx] = { ...rows[idx], ...it };
            out.push({ ...rows[idx] });
          } else if (idx >= 0 && mode === 'insert') {
            return { data: null, error: { code: '23505', message: 'duplicate key value' } };
          } else {
            const next = { ...it };
            rows.push(next);
            out.push({ ...next });
          }
        }
        return { data: out, error: null };
      }
      return { data: null, error: null };
    };

    const builder = {
      select() { return builder; },
      insert(val) { mode = 'insert'; payload = val; return builder; },
      upsert(val, opts = {}) { mode = 'upsert'; payload = val; upsertOpts = opts; return builder; },
      update(val) { mode = 'update'; payload = val; return builder; },
      delete() { mode = 'delete'; return builder; },
      eq(col, val) { filters.push((r) => String(r[col]) === String(val)); return builder; },
      is(col, val) { filters.push((r) => (val === null ? (r[col] === null || r[col] === undefined) : r[col] === val)); return builder; },
      gt(col, val) { filters.push((r) => Number(r[col] || 0) > Number(val)); return builder; },
      in(col, vals) {
        const s = new Set((vals || []).map(String));
        filters.push((r) => s.has(String(r[col])));
        return builder;
      },
      order(col, opts = {}) { orders.push({ col, ascending: opts.ascending !== false }); return builder; },
      limit(n) { limitN = n; return builder; },
      maybeSingle() {
        const res = execute();
        if (res.error) return Promise.resolve({ data: null, error: res.error });
        return Promise.resolve({ data: Array.isArray(res.data) ? (res.data[0] || null) : res.data, error: null });
      },
      single() {
        const res = execute();
        if (res.error) return Promise.resolve({ data: null, error: res.error });
        return Promise.resolve({ data: Array.isArray(res.data) ? (res.data[0] || null) : res.data, error: null });
      },
      then(resolve, reject) {
        return Promise.resolve(execute()).then(resolve, reject);
      },
    };
    return builder;
  }

  return {
    state,
    from(table) {
      if (table === 'v_user_equipped_items') {
        const b = makeBuilder('user_pet_items');
        b.eq('user_id', state.users[0]?.user_id || '');
        return makeBuilder('user_pet_items');
      }
      return makeBuilder(table);
    },
    async rpc(fnName, params = {}) {
      if (fnName === 'rpc_adjust_user_lt') {
        const u = state.users.find((x) => String(x.user_id) === String(params.p_user_id));
        if (!u) return { data: [{ ok: false, new_balance: null, error: 'USER_NOT_FOUND' }], error: null };
        const cur = Number(u.linh_thach || 0);
        const next = cur + Number(params.p_delta || 0);
        if (Number(params.p_delta) < 0 && next < 0) return { data: [{ ok: false, new_balance: cur, error: 'INSUFFICIENT_LT' }], error: null };
        u.linh_thach = next;
        return { data: [{ ok: true, new_balance: next, error: null }], error: null };
      }
      if (fnName === 'rpc_adjust_user_farm_essence') {
        const u = state.users.find((x) => String(x.user_id) === String(params.p_user_id));
        if (!u) return { data: [{ ok: false, new_balance: null, error: 'USER_NOT_FOUND' }], error: null };
        const cur = Number(u.farm_essence || 0);
        const next = cur + Number(params.p_delta || 0);
        if (Number(params.p_delta) < 0 && next < 0) return { data: [{ ok: false, new_balance: cur, error: 'INSUFFICIENT_FARM_ESSENCE' }], error: null };
        u.farm_essence = next;
        return { data: [{ ok: true, new_balance: next, error: null }], error: null };
      }
      if (fnName === 'rpc_adjust_inventory_qty') {
        const uid = String(params.p_user_id);
        const iid = String(params.p_item_id);
        const delta = Number(params.p_delta || 0);
        const row = state.user_inventory.find((r) => String(r.user_id) === uid && String(r.item_id) === iid);
        const cur = Number(row?.quantity || 0);
        const next = cur + delta;
        if (next < 0) return { data: [{ ok: false, new_qty: cur, error: 'INSUFFICIENT_QTY' }], error: null };
        if (next === 0 && row) {
          state.user_inventory = state.user_inventory.filter((r) => !(String(r.user_id) === uid && String(r.item_id) === iid));
        } else if (!row && next > 0) {
          state.user_inventory.push({ user_id: uid, item_id: iid, item_category: params.p_item_category || 'consumable', quantity: next });
        } else if (row) {
          row.quantity = next;
        }
        return { data: [{ ok: true, new_qty: next, error: null }], error: null };
      }
      if (fnName === 'rpc_quanli_atomic_bond_add') {
        const p = state.user_pets.find((x) => Number(x.pet_id) === Number(params.p_pet_id));
        if (!p) return { data: 0, error: null };
        const maxPts = Number(params.p_max_pts || 12000);
        p.affection_points = Math.min(maxPts, Number(p.affection_points || 0) + Number(params.p_delta || 0));
        return { data: p.affection_points, error: null };
      }
      return { data: null, error: { code: 'PGRST202', message: `Could not find the function ${fnName}` } };
    },
  };
}

test('1. Part A — Unified Ver 2.3 migration SQL covers Tracks 4/5/6 & sync triggers exclude ai_chat_messages only', () => {
  const sql = buildVer23Sql();
  const expectedSnippets = [
    'ALTER TABLE public.user_team_tower',
    'resets_used_today INTEGER NOT NULL DEFAULT 0',
    'resets_date TEXT',
    'ALTER TABLE public.user_quests',
    'dungeon_bonus_runs INTEGER NOT NULL DEFAULT 0',
    'dungeon_bonus_date TEXT',
    'dungeon_resets_today INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE public.user_tournament_daily',
    'resets_used INTEGER NOT NULL DEFAULT 0',
    'weekly_resets_used INTEGER NOT NULL DEFAULT 0',
    'weekly_reset_key TEXT',
    'rpc_adjust_user_farm_essence',
    'CREATE TABLE IF NOT EXISTS public.ai_chat_messages',
    'CREATE INDEX IF NOT EXISTS idx_ai_chat_messages_channel_created',
    'CREATE INDEX IF NOT EXISTS idx_ai_chat_messages_user_created',
    'CREATE INDEX IF NOT EXISTS idx_ai_chat_messages_message_id',
    'CREATE TABLE IF NOT EXISTS public.ai_user_memory',
    'facts_json JSONB NOT NULL',
    'summary TEXT NOT NULL',
    'ALTER TABLE public.user_fishing_profiles',
    'pond_slots_unlocked INTEGER NOT NULL DEFAULT 2',
    'pond_slots_json JSONB NOT NULL',
    'pond_harvest_json JSONB NOT NULL',
    'pond_exchange_date TEXT',
    'pond_exchange_lt_today INTEGER NOT NULL DEFAULT 0',
    'pond_exchange_np_today INTEGER NOT NULL DEFAULT 0',
    'pond_death_log_json JSONB NOT NULL',
    'ai_chat_messages_id_seq',
  ];
  for (const snippet of expectedSnippets) {
    assert.ok(sql.includes(snippet), `buildVer23Sql() missing expected snippet: ${snippet}`);
  }
  assert.equal(/ai_chat_messages[\s\S]*REFERENCES\s+public\.users/i.test(sql), false, 'ai_chat_messages must NOT FK to users');
  assert.equal(/ai_user_memory[\s\S]*REFERENCES\s+public\.users/i.test(sql), false, 'ai_user_memory must NOT FK to users');

  assert.equal(EXCLUDED_SYNC_TABLES.has('ai_chat_messages'), true);
  assert.equal(EXCLUDED_SYNC_SEQUENCES.has('ai_chat_messages_id_seq'), true);
  assert.equal(EXCLUDED_SYNC_TABLES.has('ai_user_memory'), false, 'ai_user_memory must remain synced across nodes');

  const topo = computeTopologicalTableOrder(
    ['users', 'ai_user_memory', 'user_pets'],
    [{ table: 'user_pets', refTable: 'users' }],
  );
  assert.ok(topo.upsertOrder.includes('ai_user_memory'));
});

test('2. Task 11a — Solo Tower +15% (f>=500), Team Tower +20% (F1..F300), resetTowerAttempts F1000 block & getQuestStatus nextFloorRewardLt', async (t) => {
  assert.equal(computeTowerFloorRewardLt(499), 1182);
  assert.equal(computeTowerFloorRewardLt(500), 2982);
  assert.equal(TOWER_MILESTONE_BONUSES[500].lt, 17250);
  assert.equal(computeTowerFloorRewardLt(501), 1725);
  assert.equal(computeTowerFloorRewardLt(1000), 9315); // Ver 2.7: -10% on F600-F1000 (Math.round(10350 * 0.9))

  const uidMax = '910000000000000001';
  const uidMid = '910000000000000002';
  const today = new Date('2026-12-05T05:00:00.000Z');
  t.after(() => __resetQuestTestStore(null));

  __resetQuestTestStore({
    users: {
      [uidMax]: { user_id: uidMax, username: 'MaxTower', level: 100, linh_thach: 5000 },
      [uidMid]: { user_id: uidMid, username: 'MidTower', level: 50, linh_thach: 5000 },
    },
    quests: {
      [uidMax]: { user_id: uidMax, tower_floor: 1000, tower_attempts_today: 3, tower_attempts_date: '2026-12-05' },
      [uidMid]: { user_id: uidMid, tower_floor: 499, tower_attempts_today: 2, tower_attempts_date: '2026-12-05' },
    },
    inventory: {
      [uidMax]: { tower_reset_card: 3 },
      [uidMid]: { tower_reset_card: 3 },
    },
    pets: {
      [uidMax]: { pet_id: 1, pet_type: 'hoa_thach_nham_nham', pet_name: 'Nham', level: 100, star: 10, atk: 5000, def: 3000, spd: 3000 },
      [uidMid]: { pet_id: 2, pet_type: 'hoa_thach_nham_nham', pet_name: 'Nham', level: 50, star: 5, atk: 2000, def: 1200, spd: 1200 },
    },
  });

  // Bug 1: resetTowerAttempts blocked at F1000 without consuming card
  const resetMaxRes = await resetTowerAttempts(uidMax, { now: today });
  assert.equal(resetMaxRes.success, false);
  assert.equal(resetMaxRes.error, 'TOWER_MAXED');

  // Mid floor F499 with attempts_used=2 resets cleanly
  const resetMidRes = await resetTowerAttempts(uidMid, { now: today });
  assert.equal(resetMidRes.success, true);
  assert.equal(resetMidRes.remaining_cards, 2);

  // Full 5/5 attempts blocked without burning card
  const resetFullRes = await resetTowerAttempts(uidMid, { now: today });
  assert.equal(resetFullRes.success, false);
  assert.equal(resetFullRes.error, 'TOWER_ATTEMPTS_FULL');

  // Bug 2: getQuestStatus displays exact computeTowerFloorRewardLt(500) = 2,982 LT instead of +10 LT
  const stMid = await getQuestStatus(uidMid, { now: today });
  assert.equal(stMid.success, true);
  assert.ok(stMid.tower_text.includes('2.982') || stMid.tower_text.includes('2,982'), `Expected 2982 LT in tower_text, got: ${stMid.tower_text}`);
  assert.equal(stMid.tower_text.includes('Win `+10 LT`'), false);

  // Team Tower Ver 2.5 smooth curve checks: F1=74, F100=1842, F300=6162 + F100 one-time milestone (+6000 LT)
  assert.equal(tt.computeTeamTowerFloorBaseLt(1), 74);
  assert.equal(tt.computeTeamTowerFloorBaseLt(100), 1842);
  assert.equal(tt.computeTeamTowerFloorBaseLt(300), 6162);

  const sbTeam = createMockSupabase({
    users: [{ user_id: uidMid, username: 'TeamBoost', level: 100, linh_thach: 0, farm_essence: 0 }],
    user_pets: [
      { pet_id: 11, user_id: uidMid, pet_type: 'hon_don_chi_to_long', element: 'Hỗn Độn', level: 100, star: 10, atk: 80000, def: 50000, spd: 50000, enchant_grade: 'S', is_evolved: true, is_hon_nguyen: true, affection_points: 0, affection_tier: 0, status: 'ready', quantity: 1 },
      { pet_id: 12, user_id: uidMid, pet_type: 'thai_so_cuu_phuong_hoang', element: 'Hỏa', level: 100, star: 10, atk: 80000, def: 50000, spd: 50000, enchant_grade: 'S', is_evolved: true, is_hon_nguyen: true, affection_points: 0, affection_tier: 0, status: 'ready', quantity: 1 },
      { pet_id: 13, user_id: uidMid, pet_type: 'van_kiem_de_ton_ho', element: 'Kim', level: 100, star: 10, atk: 80000, def: 50000, spd: 50000, enchant_grade: 'S', is_evolved: true, is_hon_nguyen: true, affection_points: 0, affection_tier: 0, status: 'ready', quantity: 1 },
    ],
    user_team_tower: [{ user_id: uidMid, team_tower_floor: 0, team_tower_attempts_today: 0, slot1_pet_id: 11, slot2_pet_id: 12, slot3_pet_id: 13 }],
  });

  const f1 = await tt.challengeTeamTower(uidMid, { supabase: sbTeam, now: today, preRender: false, rng: () => 0.99 });
  assert.equal(f1.reward_linh_thach, Math.round(74 * 1.015));

  sbTeam.state.user_team_tower[0].team_tower_floor = 99;
  sbTeam.state.user_team_tower[0].team_tower_attempts_today = 0;
  const f100 = await tt.challengeTeamTower(uidMid, { supabase: sbTeam, now: today, preRender: false, rng: () => 0.99 });
  assert.equal(f100.reward_linh_thach, Math.round((1842 + 6000) * 1.015));

  sbTeam.state.user_team_tower[0].team_tower_floor = 299;
  sbTeam.state.user_team_tower[0].team_tower_attempts_today = 0;
  const f300 = await tt.challengeTeamTower(uidMid, { supabase: sbTeam, now: today, preRender: false, rng: () => 0.99 });
  assert.equal(f300.reward_linh_thach, Math.round((6162 + 60000) * 1.015));
});

test('3. Task 11b — Audited Fixes: compileCombatant qty>1 exploring domains, persistence order/rollback & atomic farm_essence, Vacation strike block, Bond swap guard', async (t) => {
  // Bug 3: compileCombatant preserves exploring domain when quantity > 1, strips when quantity <= 1
  const domKeep = await compileCombatant({
    user_id: '910000000000000010',
    username: 'Qty2Domain',
    level: 50,
    domain_loadout: {
      domain: { domain_id: 'domain_unique_1', name: 'A', element: 'Hỏa', base_energy: 3, quantity: 2 },
      sense: { sense_id: 'sense_unique_1', name: 'B', bonus_energy: 2, quantity: 1 },
      realm: null,
    },
    pet: { pet_type: 'hoa_thach_nham_nham', level: 50, star: 5, base_atk: 1000, base_def: 500, base_spd: 500 },
  }, 'attacker', {
    ignoreDiscontent: true,
    preloadedBusyExp: {
      isExploring: true,
      busyPetIds: new Set(),
      busyPetTypes: new Set(),
      busyEquipIds: new Set(),
      busyDomainIds: new Set(['domain_unique_1', 'sense_unique_1']),
    },
  });
  assert.equal(domKeep.domainLoadout?.domain?.domain_id, 'domain_unique_1', 'quantity=2 exploring domain must NOT be stripped');
  assert.equal(domKeep.domainLoadout?.sense, null, 'quantity=1 exploring sense MUST be stripped');

  // Bug 4: Team Tower persistence order + rollback + atomic farm_essence (with CAS fallback as well)
  __resetAtomicLedgerWarningsForTest();
  const uidOrder = '910000000000000011';
  const now = new Date('2026-12-05T05:00:00.000Z');
  const sbAbort = createMockSupabase({
    users: [{ user_id: uidOrder, username: 'OrderGuard', level: 100, linh_thach: 1000, farm_essence: 25 }],
    user_pets: [
      { pet_id: 21, user_id: uidOrder, pet_type: 'hon_don_chi_to_long', element: 'Hỗn Độn', level: 100, star: 10, atk: 500000, def: 300000, spd: 300000, is_evolved: true, is_hon_nguyen: true, status: 'ready', quantity: 1 },
      { pet_id: 22, user_id: uidOrder, pet_type: 'thai_so_cuu_phuong_hoang', element: 'Hỏa', level: 100, star: 10, atk: 500000, def: 300000, spd: 300000, is_evolved: true, is_hon_nguyen: true, status: 'ready', quantity: 1 },
      { pet_id: 23, user_id: uidOrder, pet_type: 'van_kiem_de_ton_ho', element: 'Kim', level: 100, star: 10, atk: 500000, def: 300000, spd: 300000, is_evolved: true, is_hon_nguyen: true, status: 'ready', quantity: 1 },
    ],
    user_team_tower: [{ user_id: uidOrder, team_tower_floor: 299, team_tower_attempts_today: 0, slot1_pet_id: 21, slot2_pet_id: 22, slot3_pet_id: 23 }],
  });
  const origFrom = sbAbort.from.bind(sbAbort);
  sbAbort.from = (tbl) => {
    const b = origFrom(tbl);
    if (tbl === 'v20_pity_claims') {
      b.upsert = async () => ({ data: null, error: { code: '42501', message: 'simulated f300 write error' } });
    }
    return b;
  };
  await assert.rejects(
    () => tt.challengeTeamTower(uidOrder, { supabase: sbAbort, now, preRender: false, rng: () => 0.99 }),
    /f300UpsertPity/,
  );
  assert.equal(sbAbort.state.user_team_tower[0].team_tower_floor, 299, 'team_tower_floor MUST NOT advance when F300 pity write fails');
  assert.equal(sbAbort.state.users[0].linh_thach, 1000, 'LT MUST NOT leak on aborted F300 claim');
  assert.equal(sbAbort.state.users[0].farm_essence, 25, 'farm_essence MUST NOT leak on aborted F300 claim');

  // Verify adjustUserFarmEssenceAtomic CAS fallback (no .rpc) concurrency safety
  const sbCas = {
    users: [{ user_id: 'u_cas', farm_essence: 10 }],
    from() {
      const filters = [];
      let mode = 'select';
      let patch = null;
      const b = {
        select() { return b; },
        update(p) { mode = 'update'; patch = p; return b; },
        eq(c, v) { filters.push((r) => String(r[c]) === String(v)); return b; },
        is(c, v) { filters.push((r) => r[c] === v); return b; },
        maybeSingle() {
          const hit = sbCas.users.find((r) => filters.every((f) => f(r)));
          return Promise.resolve({ data: hit ? { ...hit } : null, error: null });
        },
        then(res) {
          const matches = sbCas.users.filter((r) => filters.every((f) => f(r)));
          if (mode === 'update') for (const m of matches) Object.assign(m, patch);
          return Promise.resolve({ data: matches.map((m) => ({ ...m })), error: null }).then(res);
        },
      };
      return b;
    },
  };
  const [fe1, fe2] = await Promise.all([
    adjustUserFarmEssenceAtomic('u_cas', 7, { client: sbCas }),
    adjustUserFarmEssenceAtomic('u_cas', 8, { client: sbCas }),
  ]);
  assert.equal(fe1.ok && fe2.ok, true);
  assert.equal(sbCas.users[0].farm_essence, 25);

  // Bug 5: Vacation mode does NOT bypass 100% Đình Công in Team Tower
  const sbVac = createMockSupabase({
    users: [{ user_id: '910000000000000012', username: 'VacBypass', level: 80, linh_thach: 5000 }],
    user_quanli_profiles: [{ user_id: '910000000000000012', vacation_mode: true }],
    user_pets: [
      { pet_id: 31, user_id: '910000000000000012', pet_type: 'hoa_linh_tieu_ho', element: 'Hỏa', level: 80, star: 5, discontent: 100, is_active: true, status: 'ready', quantity: 1 },
      { pet_id: 32, user_id: '910000000000000012', pet_type: 'bang_tuyet_ho', element: 'Thủy', level: 80, star: 5, discontent: 0, status: 'ready', quantity: 1 },
      { pet_id: 33, user_id: '910000000000000012', pet_type: 'cuu_tieu_kim_long', element: 'Kim', level: 80, star: 5, discontent: 0, status: 'ready', quantity: 1 },
    ],
    user_team_tower: [{ user_id: '910000000000000012', team_tower_floor: 0, team_tower_attempts_today: 0, slot1_pet_id: 31, slot2_pet_id: 32, slot3_pet_id: 33 }],
  });
  const vacStrikeRes = await tt.challengeTeamTower('910000000000000012', { supabase: sbVac, now, preRender: false });
  assert.equal(vacStrikeRes.success, false);
  assert.equal(vacStrikeRes.error, 'PET_DISCONTENT_STRIKE', 'Vacation mode must NOT bypass 100% Discontent Strike in Team Tower');

  // Bug 6: Bond active-pet swap must NOT allow multiple Daily Companion Gifts on same day
  const bondUid = '910000000000000013';
  t.after(() => petBond.__resetPetBondTestStore(null));
  petBond.__resetPetBondTestStore({
    [bondUid]: {
      username: 'SwapGuard',
      pets: [
        { pet_id: 1, pet_type: 'hon_don_chi_to_long', is_active: true, affection_points: 1100, affection_tier: 4 },
        { pet_id: 2, pet_type: 'thai_so_cuu_phuong_hoang', is_active: false, affection_points: 1100, affection_tier: 4 },
      ],
    },
  });
  const iFirst = await petBond.interactWithPet(bondUid, 'pat', { now, rng: () => 0.5 });
  assert.ok(iFirst.companion_gift, 'First active pet Tier 4+ gets Daily Companion Gift');
  const mem = petBond.__getPetBondTestState(bondUid);
  mem.pets[0].is_active = false;
  mem.pets[1].is_active = true;
  const iSecond = await petBond.interactWithPet(bondUid, 'pat', { now, rng: () => 0.5 });
  assert.equal(iSecond.companion_gift, null, 'Swapping active pet on same day must NOT trigger 2nd Daily Companion Gift');
});

test('4. Task 12a — 1600x800 WebP Lineup Card, clearTeamTowerLoadout, banner_image_url Edge Prewarm & Express Routes', async () => {
  const uid = '910000000000000020';
  const now = new Date('2026-12-05T05:00:00.000Z');
  const sb = createMockSupabase({
    users: [{ user_id: uid, username: 'LineupUser', level: 100, linh_thach: 5000, farm_essence: 50 }],
    user_pets: [
      { pet_id: 101, user_id: uid, pet_type: 'hong_mong_dao_lien_co', pet_name: 'Hồng Mông Đạo Liên Cơ', element: 'Mộc', level: 100, star: 10, atk: 80000, def: 60000, spd: 60000, power_score: 500000, enchant_grade: 'S', is_evolved: true, is_hon_nguyen: true, status: 'ready', quantity: 1 },
      { pet_id: 102, user_id: uid, pet_type: 'hon_don_chi_to_long', pet_name: 'Tổ Long', element: 'Hỗn Độn', level: 100, star: 10, atk: 75000, def: 50000, spd: 55000, power_score: 450000, enchant_grade: 'S', is_evolved: true, is_hon_nguyen: true, status: 'ready', quantity: 1 },
      { pet_id: 103, user_id: uid, pet_type: 'van_kiem_de_ton_ho', pet_name: 'Kiếm Hổ', element: 'Kim', level: 95, star: 9, atk: 70000, def: 45000, spd: 50000, power_score: 400000, enchant_grade: 'A', is_evolved: true, status: 'ready', quantity: 1 },
    ],
    user_pet_items: [
      { id: 1, user_id: uid, item_id: 'weapon_mythic_1', item_type: 'weapon', enchant_grade: 'S', quantity: 1 },
      { id: 2, user_id: uid, item_id: 'gem_mythic_1', item_type: 'gem', enchant_grade: 'S', quantity: 1 },
      { id: 3, user_id: uid, item_id: 'soul_mythic_1', item_type: 'soul', enchant_grade: 'S', quantity: 1 },
    ],
    user_domains: [
      { id: 10, user_id: uid, entity_kind: 'domain', entity_id: 'domain_unique_1', quantity: 1 },
      { id: 11, user_id: uid, entity_kind: 'sense', entity_id: 'sense_unique_1', quantity: 1 },
      { id: 12, user_id: uid, entity_kind: 'realm', entity_id: 'realm_unique_1', quantity: 1 },
    ],
    user_team_tower: [{
      user_id: uid,
      team_tower_floor: 120,
      total_clears: 45,
      team_tower_attempts_today: 2,
      team_tower_attempts_date: '2026-12-05',
      slot1_pet_id: 101,
      slot1_weapon_id: 'weapon_mythic_1',
      slot1_gem_id: 'gem_mythic_1',
      slot1_soul_id: 'soul_mythic_1',
      slot2_pet_id: 102,
      slot3_pet_id: 103,
      domain_id: 'domain_unique_1',
      sense_id: 'sense_unique_1',
      realm_id: 'realm_unique_1',
    }],
  });

  // Hub banner_image_url points to stateless card endpoint with sig
  const hubRes = await tt.getTeamTowerHub(uid, { supabase: sb, now });
  assert.equal(hubRes.success, true);
  assert.equal(hubRes.setup_ready, true);
  assert.match(hubRes.banner_image_url, new RegExp(`^https://api\\.thodong\\.com/api/team-tower/card/${uid}\\.webp\\?sig=[a-f0-9]+$`));

  // Render card & verify 1600x800 WebP dimensions
  const cardRes = await tt.getTeamTowerLineupCardImage(uid, { supabase: sb, now });
  assert.equal(cardRes.ok, true);
  assert.equal(cardRes.buffer.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(cardRes.buffer.subarray(8, 12).toString('ascii'), 'WEBP');
  const loadedImg = await loadImage(cardRes.buffer);
  assert.equal(loadedImg.width, 1600);
  assert.equal(loadedImg.height, 800);

  // Router Edge Cache & server.js revision rewrite checks
  assert.equal(isEdgeCacheableImageRoute(`/api/team-tower/card/${uid}.webp`), true);
  assert.ok(IMAGE_URL_FIELD_KEYS.has('banner_image_url'));
  const rcUrl = appendRenderRevisionToUrl(hubRes.banner_image_url, 7);
  assert.ok(rcUrl.includes('rc=7') && rcUrl.includes('sig='), `appendRenderRevisionToUrl failed: ${rcUrl}`);
  const staticUrl = appendRenderRevisionToUrl('https://cdn.thodong.com/cdn_webp/banner_tri_beast_tower.webp', 7);
  assert.equal(staticUrl.includes('rc='), false, 'Static CDN banner URLs must NOT receive canvas rc=');
  const safeErr = buildBotGhostSafeRouterErrorPayload({ message: 'err', pathname: '/api/team-tower/hub/123' });
  assert.equal(typeof safeErr.banner_image_url, 'string');

  const serverSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/server.js'), 'utf8');
  assert.ok(serverSrc.includes("app.get('/api/team-tower/card/:userId.webp'"));
  assert.ok(serverSrc.includes("app.post('/api/team-tower/clear'"));

  const routerSrc = fs.readFileSync(path.join(ROOT_DIR, 'cloudflare/sumi-api-router/routerCore.js'), 'utf8');
  assert.ok(routerSrc.includes("'/api/team-tower/card/'"));
  assert.ok(routerSrc.includes('payload.banner_image_url'));

  // clearTeamTowerLoadout clears slots + domains while preserving floor, clears & attempts
  const clearRes = await tt.clearTeamTowerLoadout(uid, { supabase: sb, now });
  assert.equal(clearRes.success, true);
  assert.equal(clearRes.current_floor, 120);
  assert.equal(clearRes.total_clears, 45);
  assert.equal(clearRes.attempts_today, 2);
  assert.equal(sb.state.user_team_tower[0].slot1_pet_id, null);
  assert.equal(sb.state.user_team_tower[0].domain_id, null);

  // Dismantle unlocked item/domain immediately after clearTeamTowerLoadout
  invSvc.__setSupabaseMockForInventory(sb);
  __setSupabaseMockForDomain(sb);
  try {
    const disItem = await invSvc.dismantleTarget(uid, { category: 'item', targetId: 'weapon_mythic_1' });
    assert.equal(disItem.success, true, `Cleared Team Tower item should be dismantlable: ${disItem?.message}`);
    const disDom = await dismantleDomainEntity(uid, 'domain_unique_1');
    assert.equal(disDom.success, true, `Cleared Team Tower domain should be dismantlable: ${disDom?.message}`);
  } finally {
    invSvc.__setSupabaseMockForInventory(undefined);
    __setSupabaseMockForDomain(undefined);
    invSvc.invalidateInventoryCache(uid);
  }

  // Hub after clear falls back to static banner & setup_ready = false
  const afterClearHub = await tt.getTeamTowerHub(uid, { supabase: sb, now });
  assert.equal(afterClearHub.setup_ready, false);
  assert.equal(afterClearHub.banner_image_url.includes('/api/team-tower/card/'), false);

  // Verify card sig changes cleanly with loadout mutations
  const sigA = computeTeamTowerCardSignature({ userId: uid, current_floor: 120, domain_id: 'domain_unique_1', slots: [{ pet_id: 101 }] });
  const sigB = computeTeamTowerCardSignature({ userId: uid, current_floor: 121, domain_id: 'domain_unique_1', slots: [{ pet_id: 101 }] });
  assert.notEqual(sigA, sigB);

  // Also test direct renderTeamTowerLineupCard helper without DB
  const directBuf = await renderTeamTowerLineupCard({ userId: uid, username: 'Direct', current_floor: 1, slots: [] });
  assert.equal(directBuf.subarray(8, 12).toString('ascii'), 'WEBP');
});

test('5. Task 12b — (Đang trang bị: Bộ 1 / Bộ 1 • Bộ 2) Labels Across /inv, /phapbao, /linhthu, /linhvuc, /equip & Mock Fallback', async (t) => {
  const uid = '910000000000000030';
  const sb = createMockSupabase({
    users: [{ user_id: uid, username: 'LoadoutTagUser', level: 80, linh_thach: 5000, farm_essence: 20, active_loadout_slot: 1 }],
    user_pets: [
      { pet_id: 201, user_id: uid, pet_type: 'hon_don_chi_to_long', pet_name: 'Tổ Long #1', element: 'Hỗn Độn', level: 80, star: 8, power_score: 250000, enchant_grade: 'S', is_active: true, is_evolved: true, status: 'ready', quantity: 1 },
      { pet_id: 202, user_id: uid, pet_type: 'hon_don_chi_to_long', pet_name: 'Tổ Long #2 (Rảnh)', element: 'Hỗn Độn', level: 1, star: 1, power_score: 1000, enchant_grade: 'D', is_active: false, is_evolved: false, status: 'ready', quantity: 1 },
    ],
    user_pet_items: [
      { id: 301, user_id: uid, item_id: 'weapon_mythic_1', item_type: 'weapon', enchant_grade: 'S', equipped_to_pet: 'hon_don_chi_to_long', slot: 'weapon', quantity: 1 },
      { id: 302, user_id: uid, item_id: 'gem_mythic_1', item_type: 'gem', enchant_grade: 'A', equipped_to_pet: null, slot: null, quantity: 1 },
    ],
    user_domains: [
      { id: 401, user_id: uid, entity_kind: 'domain', entity_id: 'domain_unique_1', is_equipped: true, quantity: 1 },
      { id: 402, user_id: uid, entity_kind: 'sense', entity_id: 'sense_unique_1', is_equipped: false, quantity: 1 },
    ],
    user_loadouts: [
      { user_id: uid, slot_index: 1, pet_id: 201, pet_type: 'hon_don_chi_to_long', weapon_id: 'weapon_mythic_1', domain_id: 'domain_unique_1', is_initialized: true },
      { user_id: uid, slot_index: 2, pet_id: 201, pet_type: 'hon_don_chi_to_long', weapon_id: 'weapon_mythic_1', gem_id: 'gem_mythic_1', sense_id: 'sense_unique_1', is_initialized: true },
      { user_id: uid, slot_index: 3, pet_id: null, weapon_id: null, is_initialized: false },
    ],
  });

  t.after(() => {
    invSvc.__setSupabaseMockForInventory(undefined);
    __setSupabaseMockForDomain(undefined);
    __setSupabaseMockForLoadout(undefined);
    invSvc.invalidateInventoryCache(uid);
  });

  invSvc.__setSupabaseMockForInventory(sb);
  __setSupabaseMockForDomain(sb);
  __setSupabaseMockForLoadout(sb);

  // buildUserLoadoutUsageMap directly
  const usage = await buildUserLoadoutUsageMap(uid, { client: sb });
  assert.deepEqual(usage.getItemSlots('weapon_mythic_1'), [1, 2]);
  assert.deepEqual(usage.getItemSlots('gem_mythic_1'), [2]);
  assert.deepEqual(usage.getPetSlots({ pet_id: 201, pet_type: 'hon_don_chi_to_long' }), [1, 2]);
  assert.deepEqual(usage.getPetSlots({ pet_id: 202, pet_type: 'hon_don_chi_to_long' }), []);
  assert.deepEqual(usage.getDomainSlots('domain_unique_1'), [1]);
  assert.deepEqual(usage.getDomainSlots('sense_unique_1'), [2]);

  // /phapbao
  const eqList = await invSvc.getUserEquipment(uid);
  assert.equal(eqList.success, true);
  assert.ok(eqList.summary_equipment.includes('(Bộ 1 • Bộ 2)'), `Expected (Bộ 1 • Bộ 2) in /phapbao: ${eqList.summary_equipment}`);
  assert.ok(eqList.summary_equipment.includes('(Bộ 2)'), `Expected (Bộ 2) in /phapbao: ${eqList.summary_equipment}`);
  assert.equal(eqList.summary_equipment.includes('Đang trang bị:'), false, 'Should omit verbose Đang trang bị: prefix');

  // /linhthu
  const petList = await invSvc.getUserPets(uid);
  assert.equal(petList.success, true);
  assert.ok(petList.summary_pets.includes('(Bộ 1 • Bộ 2)'), `Expected (Bộ 1 • Bộ 2) in /linhthu: ${petList.summary_pets}`);
  assert.equal(petList.summary_pets.includes('Đang trang bị:'), false, 'Should omit verbose Đang trang bị: prefix');
  const copy202 = petList.pets.find((p) => Number(p.pet_id) === 202);
  assert.deepEqual(copy202.loadout_slots, [], 'Duplicate unequipped copy #202 must NOT claim Bộ 1 • Bộ 2');

  // /inv
  const invView = await invSvc.getInventory(uid, { includeRaw: true });
  assert.equal(invView.success, true);
  assert.ok(invView.f1_value.includes('(Bộ 1 • Bộ 2)'));
  assert.ok(invView.f2_value.includes('(Bộ 1 • Bộ 2)'));
  assert.ok(invView.f3_value.includes('(Bộ 1)'));
  assert.equal(invView.f1_value.includes('Đang trang bị'), false);
  assert.equal(invView.f2_value.includes('Đang trang bị'), false);
  assert.equal(invView.f3_value.includes('Đang trang bị'), false);

  // /equip item confirms Đã trang bị vào **Bộ ${activeSlot}**
  const eqRes = await invSvc.equipTarget(uid, { category: 'item', targetId: 'gem_mythic_1' });
  assert.equal(eqRes.success, true);
  assert.ok(eqRes.message.includes('Đã trang bị vào **Bộ 1**'), `Expected Bộ 1 confirmation: ${eqRes.message}`);

  // /linhvuc & /equip domain
  const domList = await getDomainInventory(uid);
  assert.equal(domList.success, true);
  assert.ok(domList.description.includes('(Bộ 1)'), `Expected (Bộ 1) in /linhvuc: ${domList.description}`);
  assert.ok(domList.description.includes('(Bộ 2)'), `Expected (Bộ 2) in /linhvuc: ${domList.description}`);
  assert.equal(domList.description.includes('Đang trang bị:'), false, 'Should omit verbose Đang trang bị: prefix');
  const eqDom = await equipDomainEntity(uid, 'sense_unique_1');
  assert.equal(eqDom.success, true);
  assert.ok(eqDom.message.includes('Đã trang bị vào **Bộ 1**'), `Expected Bộ 1 confirmation for domain: ${eqDom.message}`);

  // /linhvuc (using live mock not easily swappable on domainService since domainService uses config/supabase, test buildUserLoadoutUsageMap missing table fallback!)
  const sbNoLoadouts = createMockSupabase({
    omitUserLoadoutsTable: true,
    users: [{ user_id: uid, username: 'MockNoLoadouts', level: 50, active_loadout_slot: 1 }],
    user_pets: [{ pet_id: 201, user_id: uid, pet_type: 'hon_don_chi_to_long', is_active: true, status: 'ready' }],
    user_pet_items: [{ id: 301, user_id: uid, item_id: 'weapon_mythic_1', equipped_to_pet: 'hon_don_chi_to_long', slot: 'weapon', quantity: 1 }],
  });
  const fallbackUsage = await buildUserLoadoutUsageMap(uid, {
    client: sbNoLoadouts,
    activePet: sbNoLoadouts.state.user_pets[0],
    equippedItems: sbNoLoadouts.state.user_pet_items,
  });
  assert.deepEqual(fallbackUsage.getItemSlots('weapon_mythic_1'), [1]);
  assert.deepEqual(fallbackUsage.getPetSlots(sbNoLoadouts.state.user_pets[0]), [1]);
});

test('6. Task 12c — deploy_v2_3_track4_botghost.mjs fixes /inv Bộ 1/2/3 weights & adds [Tháo Đội Hình] cleanly', () => {
  const backupPath = path.join(ROOT_DIR, 'tmp/botghost_v2_2B_pre_apply_backup.json');
  assert.ok(fs.existsSync(backupPath), 'Missing tmp/botghost_v2_2B_pre_apply_backup.json');
  const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));

  const patched = buildPatchedTrack4FromInventory(backup);
  assert.equal(patched.inv.patchedWeightsCount, 54);
  assert.equal(patched.nhiemvu.hubMessagesFound, 43);
  assert.equal(patched.nhiemvu.addedHubsCount, 43);

  // Verify /inv Bộ 1=3, Bộ 2=2, Bộ 3=1
  const invToS = patched.inv.elements.filter((e) => e.type === 'advMessageButton' && /_to_s[123]$/.test(String(e.id || '')));
  assert.equal(invToS.length, 54);
  for (const btn of invToS) {
    if (btn.id.endsWith('_to_s1')) assert.equal(btn.data.data.weight, '3');
    if (btn.id.endsWith('_to_s2')) assert.equal(btn.data.data.weight, '2');
    if (btn.id.endsWith('_to_s3')) assert.equal(btn.data.data.weight, '1');
  }

  // Verify idempotency when running patchNhiemvuTeamTowerClearButtons a second time
  const secondRun = patchNhiemvuTeamTowerClearButtons(patched.nhiemvu.elements);
  assert.equal(secondRun.addedHubsCount, 0, 'Patcher must be idempotent when hubs already have Tháo Đội Hình');
  assert.equal(secondRun.elements.length, patched.nhiemvu.elements.length);

  const invSecondRun = patchInvLoadoutButtonWeights(patched.inv.elements);
  assert.equal(invSecondRun.patchedCount, 54);

  // Verify 1 shared Team Tower clear pipeline (`tt_clear_api` / `tt_clear_res`) + 43 buttons converging onto it
  const nvEls = patched.nhiemvu.elements;
  assert.ok(nvEls.length <= 3900, `Expected /nhiemvu elements <= 3900, got ${nvEls.length}`);

  const clearApis = nvEls.filter(
    (e) => e.type === 'action' && e.data?.data?.type === 'api_action' && e.id === 'tt_clear_api',
  );
  assert.equal(clearApis.length, 1);
  assert.equal(clearApis[0].data.data.name, 'tt_clear_res');
  assert.equal(clearApis[0].data.data.request_options.url, 'https://api.thodong.com/api/team-tower/clear');
  assert.equal(clearApis[0].data.data.request_options.method, 'POST');

  const clearBtns = nvEls.filter(
    (e) => e.type === 'advMessageButton' && String(e.id || '').startsWith('btn_ttclear_'),
  );
  assert.equal(clearBtns.length, 43);

  const incomingClearApiEdges = nvEls.filter(
    (e) => e.source && e.target === 'tt_clear_api' && e.type === 'custom' && e.sourceHandle === 'action' && e.targetHandle === 'action',
  );
  assert.equal(incomingClearApiEdges.length, 43);
  const clearBtnIds = new Set(clearBtns.map((b) => b.id));
  assert.equal(incomingClearApiEdges.every((e) => clearBtnIds.has(e.source)), true);

  const okReply = nvEls.find((e) => e.id === 'tt_clear_msg');
  const errReply = nvEls.find((e) => e.id === 'msg_ttclear_err');
  assert.ok(okReply && errReply);
  assert.deepEqual(okReply.data.data.target, { reply: true });
  assert.equal(okReply.data.data.ephemeral, false);
  assert.deepEqual(errReply.data.data.target, { reply: true });
  assert.equal(errReply.data.data.ephemeral, true);

  // Verify strict validation (`validateGraph === []`) + LZ roundtrip
  assert.deepEqual(validateGraph(patched.inv.elements), []);
  assert.deepEqual(validateGraph(nvEls), []);
  const invChk = assertStrictBotGhostGraph(patched.inv.elements, 'test:/inv');
  const nvChk = assertStrictBotGhostGraph(nvEls, 'test:/nhiemvu');
  assert.ok(LZString.decompressFromBase64(invChk.comp));
  assert.ok(LZString.decompressFromBase64(nvChk.comp));
});
