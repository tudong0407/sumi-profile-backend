/**
 * tests/tier1-features/v2-6-thutrieu-minigames.test.js
 * Ver 2.6 Task 3 TDD Suite — Tổ Hợp 4 Minigame Linh Thú (`thuTrieuService.js`),
 * Cross-System Busy-Pet Locks (`PET_BUSY_THUTRIEU`), Live Động Phủ Synergy
 * (`-18%` Trọc Khí + `+10%` 2h Buff + `<= +5.0%` Sổ Ấu Linh), Zero-Before-Credit Safety,
 * and `/api/thutrieu/*` HTTP Routes (`?bg=1` & `checkUpdateGate`).
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DONG_PHU_CONSTANTS,
  AU_LINH_CODEX_SPECIES,
  VAN_DU_ENCOUNTERS,
  THU_TRIEU_WAVE_CONFIG,
} from '../../src/data/v26DongPhuCatalog.js';
import { FUYUMI_USER_ID } from '../../src/data/catalog.js';
import {
  __setSupabaseMockForDongPhu,
  __resetDongPhuTestStore,
  getDongPhuHub,
} from '../../src/services/dongPhuService.js';
import {
  __setSupabaseMockForThuTrieu,
  __resetThuTrieuTestStore,
  THU_TRIEU_CONSTANTS,
  EGG_RARE_CHEST_POOLS,
  doesElementCounterBoss,
  doesPetMatchEncounterBloodline,
  getLockedThuTrieuPetId,
  getThuTrieuCatalogSummary,
  getThuTrieuHub,
  startWaveSurvival,
  actWaveSurvival,
  getThuTrieuLeaderboard,
  careLinhDanEgg,
  startVanDu,
  chooseVanDuStep,
  startHoDao,
  harvestHoDao,
} from '../../src/services/thuTrieuService.js';
import {
  __setSupabaseMockForExplorer,
  startExpedition,
} from '../../src/services/explorerService.js';
import {
  __setSupabaseMockForInventory,
  dismantleTarget,
} from '../../src/services/inventoryService.js';
import {
  __setSupabaseMockForPhapTuong,
  __resetPhapTuongTestStore,
  getPhapTuongHub,
  ascendThaiSoPhapTuong,
} from '../../src/services/phapTuongService.js';
import {
  __resetEvolutionTestStore,
  craftEvoCrystal,
} from '../../src/services/evolutionService.js';
import {
  getUniqueForgeHub,
  executeUniqueForge,
} from '../../src/services/uniqueForgeService.js';
import {
  __resetUpdateGateTestStore,
  checkUpdateGate,
  markUserAckedInCache,
  clearUpdateGateCache,
} from '../../src/services/updateGateService.js';
import app from '../../src/server.js';

function assertEmbedGuardrails(text, label) {
  const s = String(text || '');
  assert.ok(s.length > 0, `${label}: empty text`);
  assert.ok(!/\bundefined\b/i.test(s), `${label}: contains 'undefined' -> ${s}`);
  assert.ok(!/\bNaN\b/i.test(s), `${label}: contains 'NaN' -> ${s}`);
  assert.ok(!/\[object Object\]/.test(s), `${label}: contains '[object Object]'`);

  const stripped = s.replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, '');
  const emojiHit = stripped.match(/\p{Extended_Pictographic}/u);
  assert.equal(
    Boolean(emojiHit),
    false,
    `${label}: contains raw Unicode emoji '${emojiHit?.[0] || ''}' -> ${s}`,
  );

  assert.equal(
    /\u00A0{3,}↳/.test(s),
    false,
    `${label}: contains 2-level '↳' nesting -> ${s}`,
  );
  assert.equal(
    /^[ ]+↳/m.test(s),
    false,
    `${label}: uses regular spaces instead of '\\u00A0\\u00A0↳' -> ${s}`,
  );
  const lines = s.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.includes('↳')) {
      assert.ok(
        line.startsWith('\u00A0\u00A0↳ '),
        `${label} line ${i + 1}: sub-item must start with '\\u00A0\\u00A0↳ ' -> ${line}`,
      );
      assert.ok(
        i > 0 && (lines[i - 1].startsWith('• ') || lines[i - 1].startsWith('\u00A0\u00A0↳ ')),
        `${label} line ${i + 1}: '\\u00A0\\u00A0↳' must belong to an expandable '• ' parent directly above -> ${line}`,
      );
    }
  }
}

/**
 * In-memory PostgREST + RPC mock covering users, user_pets, user_pet_items,
 * user_inventory, user_dong_phu_profiles, user_dong_phu_rentals, user_pet_minigames,
 * explorer_expeditions, explorer_ui_selections, user_loadouts, user_team_tower,
 * user_shop_staff, user_pet_phap_tuong, user_linh_nguyen_ledger, user_quests.
 */
const LIVE_USERS_COLUMNS = new Set([
  'user_id', 'username', 'discriminator', 'avatar_url', 'exp', 'level', 'linh_thach',
  'avatar_frame', 'background_url', 'bio', 'custom_title', 'max_role_slots',
  'marry_user_id', 'marry_username', 'marry_date', 'clan_id', 'streak', 'last_daily',
  'created_at', 'updated_at', 'last_chat_exp_at', 'voice_joined_at', 'total_voice_minutes',
  'marry_ring_id', 'highest_rewarded_level', 'highest_level_claimed', 'last_seen_update_version',
  'farm_slots_unlocked', 'farm_essence', 'autosell_config', 'gacha_pity', 'active_loadout_slot',
  'red_gold_crystals', 'weekly_tt_converted', 'weekly_tt_week_key', 'farm_auto_until',
  'farm_growth_med_active', 'farm_yield_starch_active', 'abs_enchant_charm_runs',
  'pending_mythic_selectors', 'incense_date', 'incense_luck_pct', 'bet_chips', 'bet_win_streak',
  'bet_weekly_profit', 'bet_weekly_key', 'autofarm_enabled', 'autofarm_seed_id', 'autofarm_egg_id',
  'bet_daily_won_chips', 'bet_daily_won_date', 'unique_forge_next_at', 'alchemy_fish_pearl_active',
  'signature_tickets', 'signature_pity', 'signature_wishlist_pet', 'signature_fate_points',
]);

function validateUsersSelectColumns(cols) {
  if (!cols || String(cols).trim() === '*') return null;
  for (const raw of String(cols).split(',')) {
    const col = raw.trim().split(/\s+/)[0].replace(/^"|"$/g, '');
    if (!col || col === '*') continue;
    if (!LIVE_USERS_COLUMNS.has(col)) {
      return { message: `column users.${col} does not exist` };
    }
  }
  return null;
}

function createThuTrieuMockDb(seed = {}) {
  const state = {
    users: new Map((seed.users || []).map((u) => [String(u.user_id), { level: 30, linh_thach: 0, red_gold_crystals: 0, ...u }])),
    user_pets: (seed.user_pets || []).map((p, idx) => ({
      pet_id: p.pet_id ?? idx + 1,
      is_active: p.is_active ?? (idx === 0),
      status: p.status ?? 'ready',
      level: p.level ?? 1,
      star: p.star ?? 1,
      discontent: p.discontent ?? 10,
      affection_points: p.affection_points ?? 0,
      affection_tier: p.affection_tier ?? 0,
      quantity: p.quantity ?? 1,
      ...p,
    })),
    user_pet_items: (seed.user_pet_items || []).map((it, idx) => ({
      id: it.id ?? idx + 1,
      quantity: it.quantity ?? 1,
      ...it,
    })),
    user_domains: (seed.user_domains || []).map((d, idx) => ({
      id: d.id ?? idx + 1,
      quantity: d.quantity ?? 1,
      ...d,
    })),
    user_inventory: new Map(
      (seed.user_inventory || []).map((r) => [
        `${r.user_id}:${r.item_id}`,
        { item_category: 'consumable', ...r },
      ]),
    ),
    user_dong_phu_profiles: new Map(
      (seed.user_dong_phu_profiles || []).map((p) => [String(p.user_id), { ...p }]),
    ),
    user_dong_phu_rentals: new Map(
      (seed.user_dong_phu_rentals || []).map((r) => [`${r.user_id}:${r.chamber_id}`, { ...r }]),
    ),
    user_pet_minigames: new Map(
      (seed.user_pet_minigames || []).map((m) => [String(m.user_id), { ...m }]),
    ),
    explorer_expeditions: (seed.explorer_expeditions || []).map((e, idx) => ({
      id: e.id ?? idx + 1,
      ...e,
    })),
    explorer_ui_selections: new Map(
      (seed.explorer_ui_selections || []).map((u) => [String(u.user_id), { ...u }]),
    ),
    user_loadouts: (seed.user_loadouts || []).map((l) => ({ ...l })),
    user_team_tower: new Map(
      (seed.user_team_tower || []).map((t) => [String(t.user_id), { ...t }]),
    ),
    user_shop_staff: (seed.user_shop_staff || []).map((s) => ({ ...s })),
    user_pet_phap_tuong: (seed.user_pet_phap_tuong || []).map((pt) => ({ ...pt })),
    user_linh_nguyen_ledger: (seed.user_linh_nguyen_ledger || []).map((l, idx) => ({ id: l.id ?? idx + 1, ...l })),
    user_roles: (seed.user_roles || []).map((r) => ({ ...r })),
    user_quests: new Map(),
  };

  function getRows(table) {
    if (table === 'users') return [...state.users.values()];
    if (table === 'user_pets') return state.user_pets;
    if (table === 'user_pet_items') return state.user_pet_items;
    if (table === 'user_domains') return state.user_domains;
    if (table === 'user_inventory') return [...state.user_inventory.values()];
    if (table === 'user_dong_phu_profiles') return [...state.user_dong_phu_profiles.values()];
    if (table === 'user_dong_phu_rentals') return [...state.user_dong_phu_rentals.values()];
    if (table === 'user_pet_minigames') return [...state.user_pet_minigames.values()];
    if (table === 'explorer_expeditions') return state.explorer_expeditions;
    if (table === 'explorer_ui_selections') return [...state.explorer_ui_selections.values()];
    if (table === 'user_loadouts') return state.user_loadouts;
    if (table === 'user_team_tower') return [...state.user_team_tower.values()];
    if (table === 'user_shop_staff') return state.user_shop_staff;
    if (table === 'user_pet_phap_tuong') return state.user_pet_phap_tuong;
    if (table === 'user_linh_nguyen_ledger') return state.user_linh_nguyen_ledger;
    if (table === 'user_roles') return state.user_roles;
    if (table === 'user_quests') return [...state.user_quests.values()];
    return [];
  }

  function makeBuilder(table) {
    const predicates = [];
    let op = 'select';
    let payload = null;
    let limitNum = null;
    let selectError = null;
    const orderSpecs = [];

    const matches = (row) => row && predicates.every((fn) => fn(row));

    const writeRow = (r) => {
      if (table === 'users') {
        const k = String(r.user_id);
        state.users.set(k, { ...(state.users.get(k) || {}), ...r });
        return state.users.get(k);
      }
      if (table === 'user_pets') {
        const idx = state.user_pets.findIndex((p) => String(p.pet_id) === String(r.pet_id));
        if (idx >= 0) {
          state.user_pets[idx] = { ...state.user_pets[idx], ...r };
          return state.user_pets[idx];
        }
        const created = { pet_id: r.pet_id ?? state.user_pets.length + 1, ...r };
        state.user_pets.push(created);
        return created;
      }
      if (table === 'user_pet_items') {
        const created = { id: r.id ?? state.user_pet_items.length + 1, ...r };
        state.user_pet_items.push(created);
        return created;
      }
      if (table === 'user_domains') {
        const created = { id: r.id ?? state.user_domains.length + 1, ...r };
        state.user_domains.push(created);
        return created;
      }
      if (table === 'user_inventory') {
        const k = `${r.user_id}:${r.item_id}`;
        state.user_inventory.set(k, { ...(state.user_inventory.get(k) || {}), ...r });
        return state.user_inventory.get(k);
      }
      if (table === 'user_dong_phu_profiles') {
        const k = String(r.user_id);
        state.user_dong_phu_profiles.set(k, {
          active_chamber_id: null,
          session_mode: 'idle',
          continuous_minutes: 0,
          specialty_progress_minutes: 0,
          troc_khi_pct: 0,
          troc_khi_updated_at: new Date().toISOString(),
          meridian_shield_charges: 0,
          unclaimed_lt: 0,
          unclaimed_items_json: [],
          ...(state.user_dong_phu_profiles.get(k) || {}),
          ...r,
        });
        return state.user_dong_phu_profiles.get(k);
      }
      if (table === 'user_dong_phu_rentals') {
        const k = `${r.user_id}:${r.chamber_id}`;
        state.user_dong_phu_rentals.set(k, { ...(state.user_dong_phu_rentals.get(k) || {}), ...r });
        return state.user_dong_phu_rentals.get(k);
      }
      if (table === 'user_pet_minigames') {
        const k = String(r.user_id);
        state.user_pet_minigames.set(k, {
          play_date_vn: null,
          plays_today: 0,
          next_available_at: null,
          active_mode: null,
          locked_pet_id: null,
          active_run_json: null,
          egg_progress: 0,
          egg_hatched_total: 0,
          au_linh_codex_json: [],
          wave_week_key: null,
          highest_wave_week: 0,
          highest_wave_week_at: null,
          highest_wave_alltime: 0,
          total_minigame_clears: 0,
          total_earned_lt: 0,
          ...(state.user_pet_minigames.get(k) || {}),
          ...r,
        });
        return state.user_pet_minigames.get(k);
      }
      if (table === 'explorer_expeditions') {
        const created = { id: r.id ?? state.explorer_expeditions.length + 1, ...r };
        state.explorer_expeditions.push(created);
        return created;
      }
      if (table === 'explorer_ui_selections') {
        const k = String(r.user_id);
        state.explorer_ui_selections.set(k, { ...(state.explorer_ui_selections.get(k) || {}), ...r });
        return state.explorer_ui_selections.get(k);
      }
      if (table === 'user_quests') {
        const k = String(r.user_id);
        state.user_quests.set(k, { ...(state.user_quests.get(k) || {}), ...r });
        return state.user_quests.get(k);
      }
      return r;
    };

    const execute = () => {
      if (selectError) {
        return { data: null, error: selectError };
      }
      if (op === 'upsert' || op === 'insert') {
        const list = Array.isArray(payload) ? payload : [payload];
        const out = list.map((item) => writeRow(item));
        return { data: Array.isArray(payload) ? out : out[0], error: null };
      }
      if (op === 'update') {
        const matched = getRows(table).filter(matches);
        for (const row of matched) Object.assign(row, payload);
        return { data: matched, error: null };
      }
      if (op === 'delete') {
        if (table === 'user_pets') {
          const kept = [];
          const removed = [];
          for (const row of state.user_pets) {
            if (matches(row)) removed.push(row);
            else kept.push(row);
          }
          state.user_pets = kept;
          return { data: removed, error: null };
        }
        if (table === 'user_pet_items') {
          const kept = [];
          const removed = [];
          for (const row of state.user_pet_items) {
            if (matches(row)) removed.push(row);
            else kept.push(row);
          }
          state.user_pet_items = kept;
          return { data: removed, error: null };
        }
        if (table === 'user_domains') {
          const kept = [];
          const removed = [];
          for (const row of state.user_domains) {
            if (matches(row)) removed.push(row);
            else kept.push(row);
          }
          state.user_domains = kept;
          return { data: removed, error: null };
        }
        return { data: [], error: null };
      }
      let rows = getRows(table).filter(matches);
      if (orderSpecs.length > 0) {
        rows = [...rows].sort((a, b) => {
          for (const { col, ascending } of orderSpecs) {
            const av = a?.[col] ?? null;
            const bv = b?.[col] ?? null;
            if (av === bv) continue;
            if (av === null) return 1;
            if (bv === null) return -1;
            const cmp = av < bv ? -1 : 1;
            return ascending ? cmp : -cmp;
          }
          return 0;
        });
      }
      if (limitNum !== null) rows = rows.slice(0, limitNum);
      return { data: rows, error: null };
    };

    const builder = {
      select(cols = '*') {
        if (table === 'users') {
          const err = validateUsersSelectColumns(cols);
          if (err) selectError = err;
        }
        return builder;
      },
      upsert(data) { op = 'upsert'; payload = data; return builder; },
      insert(data) { op = 'insert'; payload = data; return builder; },
      update(data) { op = 'update'; payload = data; return builder; },
      delete() { op = 'delete'; return builder; },
      eq(col, val) { predicates.push((r) => String(r?.[col] ?? '') === String(val ?? '')); return builder; },
      neq(col, val) { predicates.push((r) => String(r?.[col] ?? '') !== String(val ?? '')); return builder; },
      gt(col, val) { predicates.push((r) => Number(r?.[col] ?? 0) > Number(val)); return builder; },
      gte(col, val) { predicates.push((r) => Number(r?.[col] ?? 0) >= Number(val)); return builder; },
      in(col, vals) {
        const set = new Set((vals || []).map((v) => String(v)));
        predicates.push((r) => set.has(String(r?.[col] ?? '')));
        return builder;
      },
      is(col, val) { predicates.push((r) => (r?.[col] ?? null) === val); return builder; },
      not(col, operator, val) {
        if (operator === 'is') predicates.push((r) => (r?.[col] ?? null) !== val);
        return builder;
      },
      or() { return builder; },
      order(col, { ascending = true } = {}) { orderSpecs.push({ col, ascending }); return builder; },
      limit(n) { limitNum = Number(n); return builder; },
      async maybeSingle() {
        const res = execute();
        const arr = Array.isArray(res.data) ? res.data : (res.data ? [res.data] : []);
        return { data: arr[0] || null, error: res.error };
      },
      async single() {
        const res = execute();
        const arr = Array.isArray(res.data) ? res.data : (res.data ? [res.data] : []);
        return { data: arr[0] || null, error: arr[0] ? null : { message: 'Row not found' } };
      },
      then(onFulfilled, onRejected) {
        return Promise.resolve(execute()).then(onFulfilled, onRejected);
      },
    };
    return builder;
  }

  return {
    state,
    from(table) {
      return makeBuilder(table);
    },
    async rpc(fnName, params = {}) {
      if (fnName === 'rpc_adjust_user_lt') {
        const uid = String(params.p_user_id);
        const delta = Number(params.p_delta || 0);
        const u = state.users.get(uid);
        if (!u) return { data: [{ ok: false, new_balance: null, error: 'USER_NOT_FOUND' }], error: null };
        const cur = Number(u.linh_thach || 0);
        if (cur + delta < 0) {
          return { data: [{ ok: false, new_balance: cur, error: 'INSUFFICIENT_LINH_THACH' }], error: null };
        }
        u.linh_thach = cur + delta;
        return { data: [{ ok: true, new_balance: u.linh_thach, error: null }], error: null };
      }
      if (fnName === 'rpc_adjust_inventory_qty') {
        const uid = String(params.p_user_id);
        const itemId = String(params.p_item_id);
        const cat = String(params.p_category || 'consumable');
        const delta = Number(params.p_delta || 0);
        const maxStack = params.p_max_stack === null || params.p_max_stack === undefined
          ? null
          : Number(params.p_max_stack);
        const key = `${uid}:${itemId}`;
        const cur = Number(state.user_inventory.get(key)?.quantity || 0);
        const next = cur + delta;
        if (next < 0) {
          return { data: [{ ok: false, new_qty: cur, error: 'INSUFFICIENT_ITEM' }], error: null };
        }
        if (delta > 0 && maxStack !== null && next > maxStack) {
          return { data: [{ ok: false, new_qty: cur, error: 'EXCEEDS_MAX_STACK' }], error: null };
        }
        if (next === 0) state.user_inventory.delete(key);
        else state.user_inventory.set(key, { user_id: uid, item_id: itemId, item_category: cat, quantity: next });
        return { data: [{ ok: true, new_qty: next, error: null }], error: null };
      }
      return { data: null, error: { message: `Unsupported mock RPC: ${fnName}` } };
    },
  };
}

test('1. Shared 10/day UTC+7 Quota, Immediate 90m Cooldown from Start, Active Pet Guards & Cross-Mode ACTIVE_RUN_IN_PROGRESS', async (t) => {
  t.after(() => {
    __setSupabaseMockForThuTrieu(undefined);
    __setSupabaseMockForDongPhu(undefined);
    __resetThuTrieuTestStore();
    __resetDongPhuTestStore();
  });

  const uid = '963000000000000001';
  // 2026-12-09 15:00 UTC = 2026-12-09 22:00 UTC+7
  const baseMs = Date.UTC(2026, 11, 9, 15, 0, 0);
  const mockDb = createThuTrieuMockDb({
    users: [{ user_id: uid, username: 'QuotaTester', linh_thach: 5000 }],
    user_pets: [],
  });
  __setSupabaseMockForThuTrieu(mockDb);
  __setSupabaseMockForDongPhu(mockDb);

  assert.equal(THU_TRIEU_CONSTANTS.PLAYS_PER_DAY, 10);
  assert.equal(THU_TRIEU_CONSTANTS.COOLDOWN_MINUTES, 90);

  // 1a. Missing active pet -> NO_ACTIVE_PET
  const noPetRes = await careLinhDanEgg(uid, 'qi', { now: new Date(baseMs) });
  assert.equal(noPetRes.success, false);
  assert.equal(noPetRes.error, 'NO_ACTIVE_PET');
  assertEmbedGuardrails(noPetRes.description, 'noPetRes:desc');

  // Seed pet and test PET_BUSY_EXPLORING, PET_INJURED, PET_DISCONTENT_STRIKE
  const pet = {
    pet_id: 101,
    user_id: uid,
    pet_type: 'hoa_thach_nham_nham',
    pet_name: 'Hóa Thạch Nham Nham',
    element: 'Thổ',
    level: 5,
    star: 1,
    is_active: true,
    status: 'exploring',
    discontent: 0,
    affection_points: 10,
  };
  mockDb.state.user_pets.push(pet);

  const expRes = await startWaveSurvival(uid, { now: new Date(baseMs) });
  assert.equal(expRes.success, false);
  assert.equal(expRes.error, 'PET_BUSY_EXPLORING');

  pet.status = 'injured';
  const injRes = await startVanDu(uid, { now: new Date(baseMs) });
  assert.equal(injRes.success, false);
  assert.equal(injRes.error, 'PET_INJURED');

  pet.status = 'ready';
  pet.discontent = 100;
  const strikeRes = await startHoDao(uid, { now: new Date(baseMs) });
  assert.equal(strikeRes.success, false);
  assert.equal(strikeRes.error, 'PET_DISCONTENT_STRIKE');

  // 1b. Start Mode 4 (Hộ Đạo 25m): consumes 1/10 quota AND starts 90m CD immediately from start!
  pet.discontent = 12;
  const hdStart = await startHoDao(uid, { now: new Date(baseMs) });
  assert.equal(hdStart.success, true);
  assertEmbedGuardrails(hdStart.title, 'hdStart:title');
  assertEmbedGuardrails(hdStart.description, 'hdStart:desc');

  const rowAfterStart = mockDb.state.user_pet_minigames.get(uid);
  assert.equal(rowAfterStart.plays_today, 1);
  assert.equal(rowAfterStart.play_date_vn, '2026-12-09');
  assert.equal(Date.parse(rowAfterStart.next_available_at), baseMs + 90 * 60_000);

  // Starting a DIFFERENT mode while ho_dao is active -> ACTIVE_RUN_IN_PROGRESS
  const crossWave = await startWaveSurvival(uid, { now: new Date(baseMs + 5 * 60_000) });
  assert.equal(crossWave.success, false);
  assert.equal(crossWave.error, 'ACTIVE_RUN_IN_PROGRESS');

  const crossEgg = await careLinhDanEgg(uid, 'qi', { now: new Date(baseMs + 5 * 60_000) });
  assert.equal(crossEgg.success, false);
  assert.equal(crossEgg.error, 'ACTIVE_RUN_IN_PROGRESS');

  // Calling startHoDao while ho_dao is already active resumes without charging a 2nd play
  const resumeHd = await startHoDao(uid, { now: new Date(baseMs + 5 * 60_000) });
  assert.equal(resumeHd.success, true);
  assert.equal(resumeHd.resumed, true);
  assert.equal(mockDb.state.user_pet_minigames.get(uid).plays_today, 1);

  // Harvest at +25m succeeds; next_available_at is STILL baseMs + 90m (only 65m left, NOT reset to 25m+90m!)
  const hdHarv = await harvestHoDao(uid, { now: new Date(baseMs + 25 * 60_000), rng: () => 0.99 });
  assert.equal(hdHarv.success, true);
  assert.equal(Date.parse(mockDb.state.user_pet_minigames.get(uid).next_available_at), baseMs + 90 * 60_000);

  // At +89m -> COOLDOWN_ACTIVE; at +90m -> allowed!
  const cdBlock = await careLinhDanEgg(uid, 'qi', { now: new Date(baseMs + 89 * 60_000) });
  assert.equal(cdBlock.success, false);
  assert.equal(cdBlock.error, 'COOLDOWN_ACTIVE');

  const play2 = await careLinhDanEgg(uid, 'qi', { now: new Date(baseMs + 90 * 60_000) });
  assert.equal(play2.success, true);
  assert.equal(mockDb.state.user_pet_minigames.get(uid).plays_today, 2);

  // 1c. Exhaust 10/10 daily quota on 2026-12-09 (UTC+7), then verify 11th play rejects DAILY_QUOTA_REACHED
  mockDb.state.user_pet_minigames.get(uid).plays_today = 10;
  mockDb.state.user_pet_minigames.get(uid).next_available_at = new Date(baseMs + 95 * 60_000).toISOString();
  const play11 = await careLinhDanEgg(uid, 'qi', { now: new Date(baseMs + 100 * 60_000) });
  assert.equal(play11.success, false);
  assert.equal(play11.error, 'DAILY_QUOTA_REACHED');

  // Crossing 00:00 UTC+7 (2026-12-09 17:05 UTC = 2026-12-10 00:05 UTC+7) resets daily quota to 1/10!
  const nextVnDayMs = Date.UTC(2026, 11, 9, 17, 5, 0);
  mockDb.state.user_pet_minigames.get(uid).next_available_at = new Date(nextVnDayMs - 60_000).toISOString();
  const nextDayPlay = await careLinhDanEgg(uid, 'qi', { now: new Date(nextVnDayMs) });
  assert.equal(nextDayPlay.success, true);
  assert.equal(mockDb.state.user_pet_minigames.get(uid).play_date_vn, '2026-12-10');
  assert.equal(mockDb.state.user_pet_minigames.get(uid).plays_today, 1);
});

test('2. Review Focus #4: getLockedThuTrieuPetId blocks /explorer start, /dismantle, /phaptuong fodder & /tienhoa fodder with PET_BUSY_THUTRIEU', async (t) => {
  t.after(() => {
    __setSupabaseMockForThuTrieu(undefined);
    __setSupabaseMockForExplorer(undefined);
    __setSupabaseMockForInventory(undefined);
    __setSupabaseMockForPhapTuong(undefined);
    __resetPhapTuongTestStore(null);
    __resetEvolutionTestStore(null);
    __resetThuTrieuTestStore();
  });

  const uid = '963000000000000002';
  const nowMs = Date.UTC(2026, 11, 10, 4, 0, 0);

  // Three normal non-unique Mythic pets (#201 initially active, #202 standby awakened to Lv.10 200% for Thái Sơ test, #203 extra fodder)
  const pet201 = {
    pet_id: 201,
    user_id: uid,
    pet_type: 'chu_tuoc_au_dieu',
    pet_name: 'Chu Tước Ấu Điểu',
    pet_rarity: 'Thần Thoại',
    element: 'Hỏa',
    level: 20,
    star: 3,
    atk: 450,
    def: 360,
    spd: 340,
    power_score: 5000,
    quantity: 1,
    is_active: true,
    status: 'ready',
    discontent: 0,
  };
  const pet202 = {
    pet_id: 202,
    user_id: uid,
    pet_type: 'han_bang_ky_lan',
    pet_name: 'Hàn Băng Kỳ Lân',
    pet_rarity: 'Thần Thoại',
    element: 'Thủy',
    level: 30,
    star: 5,
    atk: 550,
    def: 420,
    spd: 500,
    power_score: 7500,
    quantity: 1,
    is_active: false,
    status: 'ready',
    discontent: 0,
  };
  const pet203 = {
    pet_id: 203,
    user_id: uid,
    pet_type: 'loi_dinh_kim_ho',
    pet_name: 'Lôi Đình Kim Hồ',
    pet_rarity: 'Thần Thoại',
    element: 'Lôi',
    level: 10,
    star: 1,
    atk: 400,
    def: 300,
    spd: 350,
    power_score: 4000,
    quantity: 1,
    is_active: false,
    status: 'ready',
    discontent: 0,
  };

  const mockDb = createThuTrieuMockDb({
    users: [{ user_id: uid, username: 'LockGuardTester', linh_thach: 50000, red_gold_crystals: 200 }],
    user_pets: [pet201, pet202, pet203],
    user_inventory: [
      { user_id: uid, item_id: 'food_survival_pill', quantity: 5 },
      { user_id: uid, item_id: 'chaos_essence_shard', quantity: 10 },
      { user_id: uid, item_id: 'linh_nguyen_than_thoai', quantity: 20 },
    ],
    explorer_ui_selections: [{
      user_id: uid,
      selected_duration: 2,
      selected_map_id: 'map_01_truc_lam',
      selected_food_id: 'food_survival_pill',
      draft_pet_id: '201',
    }],
    user_pet_phap_tuong: [{
      user_id: uid,
      pet_id: 202,
      pet_type: 'han_bang_ky_lan',
      element: 'Thủy',
      tier_key: 'mythic',
      branch_key: 'b1',
      branch_locked: true,
      upgrade_level: 10,
      power_pct: 200,
      is_thai_so: false,
      thai_so_level: 0,
    }],
  });

  __setSupabaseMockForThuTrieu(mockDb);
  __setSupabaseMockForExplorer(mockDb);
  __setSupabaseMockForInventory(mockDb);
  __setSupabaseMockForPhapTuong(mockDb);

  // Before starting minigame: no pet locked
  assert.equal(await getLockedThuTrieuPetId(uid), null);

  // Start Mode 1 Wave Survival -> locks Pet #201
  const startRes = await startWaveSurvival(uid, { now: new Date(nowMs) });
  assert.equal(startRes.success, true);
  assert.equal(await getLockedThuTrieuPetId(uid), 201);

  // Even if user switches active pet to #202 afterwards, #201 MUST remain locked by locked_pet_id!
  pet201.is_active = false;
  pet202.is_active = true;

  // 2a. /explorer startExpedition with draft_pet_id=201 -> rejects PET_BUSY_THUTRIEU (and consumes 0 food!)
  const expStart = await startExpedition(uid, { mapId: 'map_01_truc_lam', durationHours: 2, foodId: 'food_survival_pill', now: new Date(nowMs) });
  assert.equal(expStart.success, false);
  assert.equal(expStart.error, 'PET_BUSY_THUTRIEU');
  assert.equal(mockDb.state.user_inventory.get(`${uid}:food_survival_pill`)?.quantity, 5);

  // 2b. /dismantle dismantleTarget on Pet #201 -> rejects PET_BUSY_THUTRIEU
  const disRes = await dismantleTarget(uid, { category: 'pet', targetId: '201', now: new Date(nowMs) });
  assert.equal(disRes.success, false);
  assert.equal(disRes.error, 'PET_BUSY_THUTRIEU');

  // 2c. /phaptuong ascendThaiSoPhapTuong on #202 consuming fodder [201, 203] -> rejects PET_BUSY_THUTRIEU
  const ptRes = await ascendThaiSoPhapTuong(uid, { petId: 202, fodderPetIds: [201, 203] });
  assert.equal(ptRes.success, false);
  assert.equal(ptRes.error, 'PET_BUSY_THUTRIEU');

  // 2d. /tienhoa craftEvoCrystal consuming fodder Pet #201 -> rejects PET_BUSY_THUTRIEU
  __resetEvolutionTestStore({
    [uid]: {
      linh_thach: 50000,
      inventory: { chaos_essence_shard: 10 },
      pets: [{ ...pet201, is_active: false }, { ...pet202, is_active: true }],
    },
  });
  const evoRes = await craftEvoCrystal(uid, { targetPetId: 'pet:201', confirmed: true, now: new Date(nowMs) });
  assert.equal(evoRes.success, false);
  assert.equal(evoRes.error, 'PET_BUSY_THUTRIEU');
  __resetEvolutionTestStore(null);

  // Clear Wave 5 and retreat -> unlocks Pet #201 (`getLockedThuTrieuPetId` returns null)
  const w5 = await actWaveSurvival(uid, 'guard', { now: new Date(nowMs + 10_000) });
  assert.equal(w5.success, true);
  const ret = await actWaveSurvival(uid, 'retreat', { now: new Date(nowMs + 20_000) });
  assert.equal(ret.success, true);
  assert.equal(await getLockedThuTrieuPetId(uid), null);
});

test('3. Mode 1 Wave Survival: Lv.1 Common clears W5 & W10, INSUFFICIENT_RAGE guard, Element Counter -35% dmg, Hon Nguyen Endless W35+, Defeat 75% Floor >= 550 LT & Weekly LB', async (t) => {
  t.after(() => {
    __setSupabaseMockForThuTrieu(undefined);
    __setSupabaseMockForDongPhu(undefined);
    __resetThuTrieuTestStore();
    __resetDongPhuTestStore();
  });

  const newbieUid = '963000000000000031';
  const apexUid = '963000000000000032';
  const oldWeekUid = '963000000000000033';
  const nowMs = Date.UTC(2026, 11, 10, 6, 0, 0);

  const mockDb = createThuTrieuMockDb({
    users: [
      { user_id: newbieUid, username: 'NewbieCommon', level: 1, linh_thach: 1000 },
      { user_id: apexUid, username: 'ApexHonNguyen', level: 100, linh_thach: 10000 },
      { user_id: oldWeekUid, username: 'StaleWeekHero', level: 80, linh_thach: 5000 },
    ],
    user_pets: [
      {
        pet_id: 301,
        user_id: newbieUid,
        pet_type: 'hoa_thach_nham_nham',
        pet_name: 'Hóa Thạch Nham Nham',
        element: 'Thổ',
        level: 1,
        star: 1,
        is_active: true,
        status: 'ready',
        discontent: 15,
        affection_points: 20,
      },
      {
        pet_id: 302,
        user_id: apexUid,
        pet_type: 'cuu_vi_hong_ho',
        pet_name: 'Cửu Vĩ Hồng Hồ',
        element: 'Hỗn Độn',
        level: 100,
        star: 10,
        atk: 2600,
        def: 2200,
        spd: 2400,
        power_score: 480000,
        is_active: true,
        is_evolved: true,
        is_hon_nguyen: true,
        status: 'ready',
        discontent: 10,
        affection_points: 100,
      },
      {
        pet_id: 303,
        user_id: oldWeekUid,
        pet_type: 'bach_kim_ho_tu',
        pet_name: 'Bạch Kim Hổ Tử',
        element: 'Kim',
        level: 50,
        star: 6,
        is_active: true,
        status: 'ready',
        discontent: 0,
      },
    ],
    user_dong_phu_profiles: [
      { user_id: newbieUid, troc_khi_pct: 50, troc_khi_updated_at: new Date(nowMs).toISOString() },
      { user_id: apexUid, troc_khi_pct: 40, troc_khi_updated_at: new Date(nowMs).toISOString() },
    ],
    user_pet_minigames: [
      {
        user_id: oldWeekUid,
        wave_week_key: '2026-W01',
        highest_wave_week: 99,
        highest_wave_alltime: 99,
      },
    ],
  });
  __setSupabaseMockForThuTrieu(mockDb);
  __setSupabaseMockForDongPhu(mockDb);

  // Verify element counter helper + behavioral -35% chunk damage reduction on 'strike' when countering Boss
  assert.equal(doesElementCounterBoss('Hỏa', 'Kim'), true);
  assert.equal(doesElementCounterBoss('Quang', 'Ám'), true);
  assert.equal(doesElementCounterBoss('Hỗn Độn', 'Lôi'), true);
  assert.equal(doesElementCounterBoss('Mộc', 'Kim'), false);

  // Behavioral check: seed two identical runs against a Kim Boss (favored_action='guard'), one with Hỏa (counters Kim -> -35% dmg) vs Thủy (no counter)
  const ctrTestBoss = {
    wave: 10,
    boss_id: 'tt_boss_kim_ho',
    name: 'Canh Kim Liệt Nha Thú Vương',
    element: 'Kim',
    trait: 'Phá Giáp Trảm',
    trait_desc: 'Test boss',
    favored_action: 'guard',
  };
  mockDb.state.user_pet_minigames.set(oldWeekUid, {
    user_id: oldWeekUid,
    active_mode: 'wave',
    locked_pet_id: 303,
    active_run_json: {
      mode: 'wave',
      locked_pet_id: 303,
      pet_type: 'bach_kim_ho_tu',
      pet_name: 'Hỏa Test',
      pet_element: 'Hỏa',
      pet_tier: 'mythic',
      power_score: 300,
      current_wave: 5,
      hp_pct: 100,
      rage_pct: 30,
      next_boss: ctrTestBoss,
      accumulated_lt: 600,
      drops: [],
    },
    wave_week_key: '2026-W01',
    highest_wave_week: 99,
    highest_wave_alltime: 99,
  });
  const counterStrikeRes = await actWaveSurvival(oldWeekUid, 'strike', { now: new Date(nowMs) });
  assert.equal(counterStrikeRes.success, true);

  mockDb.state.user_pet_minigames.get(oldWeekUid).active_run_json = {
    mode: 'wave',
    locked_pet_id: 303,
    pet_type: 'bach_kim_ho_tu',
    pet_name: 'Thủy Test',
    pet_element: 'Thủy',
    pet_tier: 'mythic',
    power_score: 300,
    current_wave: 5,
    hp_pct: 100,
    rage_pct: 30,
    next_boss: ctrTestBoss,
    accumulated_lt: 600,
    drops: [],
  };
  const neutralStrikeRes = await actWaveSurvival(oldWeekUid, 'strike', { now: new Date(nowMs) });
  assert.equal(neutralStrikeRes.success, true);
  assert.equal(
    counterStrikeRes.chunk_damage_pct,
    Math.round(neutralStrikeRes.chunk_damage_pct * 0.65),
    `Expected elemental counter 'strike' to take ~35% less damage (${counterStrikeRes.chunk_damage_pct} vs ${neutralStrikeRes.chunk_damage_pct})`,
  );
  // Restore oldWeekUid stale-week fixture for leaderboard check below
  mockDb.state.user_pet_minigames.set(oldWeekUid, {
    user_id: oldWeekUid,
    active_mode: null,
    locked_pet_id: null,
    active_run_json: null,
    wave_week_key: '2026-W01',
    highest_wave_week: 99,
    highest_wave_alltime: 99,
  });

  // 3a. Lv.1 Common Pet starts with rage=30 -> 'burst' (<50 rage) rejected with INSUFFICIENT_RAGE, retreat (<W5) rejected
  const s1 = await startWaveSurvival(newbieUid, { now: new Date(nowMs) });
  assert.equal(s1.success, true);
  assert.equal(s1.run.current_wave, 0);
  assert.equal(s1.run.hp_pct, 100);
  assert.equal(s1.run.rage_pct, 30);

  const earlyRetreat = await actWaveSurvival(newbieUid, 'retreat', { now: new Date(nowMs) });
  assert.equal(earlyRetreat.success, false);
  assert.equal(earlyRetreat.error, 'RETREAT_REQUIRES_WAVE_5');

  const noRage = await actWaveSurvival(newbieUid, 'burst', { now: new Date(nowMs) });
  assert.equal(noRage.success, false);
  assert.equal(noRage.error, 'INSUFFICIENT_RAGE');
  assert.equal(mockDb.state.user_pet_minigames.get(newbieUid).active_run_json.current_wave, 0);

  // Clear Wave 5 ('guard' -> +35 rage => 65 rage, 600 LT accumulated)
  const w5 = await actWaveSurvival(newbieUid, 'guard', { now: new Date(nowMs) });
  assert.equal(w5.success, true);
  assert.equal(w5.finished, false);
  assert.equal(w5.run.current_wave, 5);
  assert.equal(w5.run.accumulated_lt, 600);
  assert.ok(w5.run.hp_pct > 0);
  assert.equal(w5.run.rage_pct, 65);
  assertEmbedGuardrails(w5.description, 'w5:desc');

  // Clear Wave 10 ('burst' consumes 50 rage -> 15 rage, heals +35% HP before damage, reaches W10 = 720 LT!)
  const w10 = await actWaveSurvival(newbieUid, 'burst', { now: new Date(nowMs) });
  assert.equal(w10.success, true);
  assert.equal(w10.finished, false);
  assert.equal(w10.run.current_wave, 10);
  assert.equal(w10.run.accumulated_lt, 720);

  // Push further until defeated -> auto-ends run with Math.max(550, floor(milestoneLt * 0.75)) >= 550 LT + full Động Phủ synergy!
  let curRes = w10;
  let guardLoops = 0;
  while (!curRes.finished && guardLoops < 6) {
    curRes = await actWaveSurvival(newbieUid, 'strike', { now: new Date(nowMs), rng: () => 0.99 });
    guardLoops += 1;
  }
  assert.equal(curRes.success, true);
  assert.equal(curRes.finished, true);
  assert.equal(curRes.outcome, 'defeat');
  assert.ok(curRes.earned_lt >= 550, `Expected defeat safety floor >= 550 LT, got ${curRes.earned_lt}`);
  assert.ok(curRes.reached_wave > 10 && curRes.reached_wave % 5 !== 0, `Expected partial wave reached, got ${curRes.reached_wave}`);
  assert.equal(mockDb.state.user_pet_minigames.get(newbieUid).active_mode, null);

  // Verify Động Phủ vent (-18%: 50 -> 32), +2h minigame buff, -3 discontent (15 -> 12), +12 bond (20 -> 32)
  const newbieDp = mockDb.state.user_dong_phu_profiles.get(newbieUid);
  assert.equal(newbieDp.troc_khi_pct, 32);
  assert.equal(Date.parse(newbieDp.minigame_buff_until), nowMs + 2 * 3600_000);
  const newbiePetAfter = mockDb.state.user_pets.find((p) => p.pet_id === 301);
  assert.equal(newbiePetAfter.discontent, 12);
  assert.equal(newbiePetAfter.affection_points, 32);

  // Also test W1–5 defeat safety floor (`550 LT` minimum even when `milestoneLt === 0`)
  mockDb.state.user_pet_minigames.get(newbieUid).next_available_at = null;
  const s1b = await startWaveSurvival(newbieUid, { now: new Date(nowMs + 2 * 3600_000) });
  assert.equal(s1b.success, true);
  mockDb.state.user_pet_minigames.get(newbieUid).active_run_json.hp_pct = 1;
  const defEarly = await actWaveSurvival(newbieUid, 'strike', { now: new Date(nowMs + 2 * 3600_000) });
  assert.equal(defEarly.success, true);
  assert.equal(defEarly.finished, true);
  assert.equal(defEarly.outcome, 'defeat');
  assert.equal(defEarly.earned_lt, 550);
  assert.ok(defEarly.reached_wave >= 1 && defEarly.reached_wave <= 4);

  // 3b. Hồn Nguyên Apex Pet pushes W5 -> W10 -> W15 -> W20 -> W25 -> W30 -> W35 (Endless, LT capped at 960, max 2 drops) & retreats
  const sApex = await startWaveSurvival(apexUid, { now: new Date(nowMs) });
  assert.equal(sApex.success, true);
  for (const targetW of [5, 10, 15, 20, 25, 30, 35]) {
    const act = (mockDb.state.user_pet_minigames.get(apexUid).active_run_json.rage_pct >= 50 && targetW >= 20)
      ? 'burst'
      : 'strike';
    const step = await actWaveSurvival(apexUid, act, { now: new Date(nowMs), rng: () => 0.01 });
    assert.equal(step.success, true);
    assert.equal(step.finished, false, `Hon Nguyen pet should survive Wave ${targetW}`);
    assert.equal(step.run.current_wave, targetW);
  }
  const apexRunAt35 = mockDb.state.user_pet_minigames.get(apexUid).active_run_json;
  assert.equal(apexRunAt35.accumulated_lt, 960, 'Wave LT reward must cap at 960 LT even at W35+');
  assert.ok(apexRunAt35.drops.length >= 1 && apexRunAt35.drops.length <= 2, 'Bonus drops must cap at max 2/run');

  const apexRetreat = await actWaveSurvival(apexUid, 'retreat', { now: new Date(nowMs) });
  assert.equal(apexRetreat.success, true);
  assert.equal(apexRetreat.finished, true);
  assert.equal(apexRetreat.outcome, 'retreat');
  assert.equal(apexRetreat.earned_lt, 960);
  assert.equal(mockDb.state.users.get(apexUid).linh_thach, 10960);
  assertEmbedGuardrails(apexRetreat.title, 'apexRetreat:title');
  assertEmbedGuardrails(apexRetreat.description, 'apexRetreat:desc');

  // 3c. Weekly Wave Leaderboard shows current ISO week Top 10 (Apex W35 #1, Newbie #2) and excludes stale 2026-W01 row
  const lb = await getThuTrieuLeaderboard(newbieUid, { now: new Date(nowMs) });
  assert.equal(lb.success, true);
  assert.equal(lb.leaderboard.length, 2);
  assert.equal(lb.leaderboard[0].user_id, apexUid);
  assert.equal(lb.leaderboard[0].highest_wave_week, 35);
  assert.equal(lb.leaderboard[1].user_id, newbieUid);
  assert.equal(lb.caller.alltime_best, curRes.reached_wave);
  assertEmbedGuardrails(lb.title, 'lb:title');
  assertEmbedGuardrails(lb.description, 'lb:desc');
});

test('4. Mode 2 Egg Hatchery: 5/5 Hatch, +70 LT Pref Bonus, 25% Apex +2 Step, 16 Au Linh <= +5.0% Live in dongPhuService, Duplicate +180 LT & 0% Hon Nguyen Linh Nguyen', async (t) => {
  t.after(() => {
    __setSupabaseMockForThuTrieu(undefined);
    __setSupabaseMockForDongPhu(undefined);
    __setSupabaseMockForPhapTuong(undefined);
    __resetThuTrieuTestStore();
    __resetDongPhuTestStore();
  });

  // 4a. Static + 10,000-roll proof: 0% linh_nguyen_hon_nguyen across ALL Egg chest brackets!
  for (const [bracketKey, entries] of Object.entries(EGG_RARE_CHEST_POOLS)) {
    const sumW = entries.reduce((s, e) => s + e.weight, 0);
    assert.ok(Math.abs(sumW - 1.0) < 1e-9, `Egg chest bracket ${bracketKey} weights must sum to 1.0, got ${sumW}`);
    for (const entry of entries) {
      assert.notEqual(
        entry.item_id,
        'linh_nguyen_hon_nguyen',
        `STRICT HARD LOCK VIOLATION: ${bracketKey} contains linh_nguyen_hon_nguyen!`,
      );
    }
  }

  const uid = '963000000000000041';
  let curMs = Date.UTC(2026, 11, 10, 1, 0, 0);
  const mockDb = createThuTrieuMockDb({
    users: [{ user_id: uid, username: 'EggMaster', linh_thach: 0 }],
    user_pets: [{
      pet_id: 401,
      user_id: uid,
      pet_type: 'bach_kim_ho_tu',
      pet_name: 'Bạch Kim Hổ Tử',
      element: 'Kim',
      level: 100,
      star: 10,
      is_active: true,
      is_evolved: true,
      is_hon_nguyen: true, // tierKey = 'hon_nguyen' -> base 770 LT, +70 pref = 840 LT
      status: 'ready',
      discontent: 0,
    }],
    user_dong_phu_rentals: [{
      user_id: uid,
      chamber_id: 'dp_1_thanh_van',
      expires_at: new Date(curMs + 7 * 86400_000).toISOString(),
    }],
  });
  __setSupabaseMockForThuTrieu(mockDb);
  __setSupabaseMockForDongPhu(mockDb);
  __setSupabaseMockForPhapTuong(mockDb);

  // Hub initializes visible egg_pref_action before first play
  const hub0 = await getThuTrieuHub(uid, { now: new Date(curMs) });
  assert.equal(hub0.success, true);
  assertEmbedGuardrails(hub0.description, 'hub0:desc');
  const pref1 = hub0.egg.egg_pref_action;
  assert.ok(['qi', 'herb', 'groom'].includes(pref1));

  // Step 1: matching careAction + rng=0.10 (< 0.25 apex double progress) -> +2 progress (0 -> 2/5) and 770 + 70 = 840 LT!
  const c1 = await careLinhDanEgg(uid, pref1, { now: new Date(curMs), rng: () => 0.10 });
  assert.equal(c1.success, true);
  assert.equal(c1.hatched, false);
  assert.equal(c1.preferred_matched, true);
  assert.equal(c1.earned_lt, 840);
  assert.equal(c1.egg_progress, 2);
  assert.notEqual(c1.next_egg_pref_action, pref1, 'egg_pref_action must rotate for next turn');
  assertEmbedGuardrails(c1.description, 'c1:desc');

  // Step 2 (+91m): non-matching careAction + rng=0.80 (>= 0.25 -> +1 progress: 2 -> 3/5), 770 LT
  curMs += 91 * 60_000;
  const nonPref = ['qi', 'herb', 'groom'].find((a) => a !== c1.next_egg_pref_action);
  const c2 = await careLinhDanEgg(uid, nonPref, { now: new Date(curMs), rng: () => 0.80 });
  assert.equal(c2.success, true);
  assert.equal(c2.preferred_matched, false);
  assert.equal(c2.earned_lt, 770);
  assert.equal(c2.egg_progress, 3);

  // Step 3 (+91m): matching careAction + rng=0.10 (< 0.25 -> +2 progress: 3 -> 5/5 -> HATCH!!)
  // Force chest roll near 0.995 to hit the 1.5% `linh_nguyen_chan_than` bucket!
  curMs += 91 * 60_000;
  let callIdx = 0;
  const hatchRngSeq = [0.10, 0.20, 0.995]; // double-step, species pick, chest pick (1.5% chan_than)
  const c3 = await careLinhDanEgg(uid, c2.next_egg_pref_action, {
    now: new Date(curMs),
    rng: () => hatchRngSeq[Math.min(callIdx++, hatchRngSeq.length - 1)],
  });
  assert.equal(c3.success, true);
  assert.equal(c3.hatched, true);
  assert.equal(c3.egg_progress, 0);
  assert.equal(c3.hatch_result.is_new_species, true);
  assert.equal(c3.hatch_result.species.element, 'Kim');
  assert.equal(c3.hatch_result.chest_item.item_id, 'linh_nguyen_chan_than');
  assertEmbedGuardrails(c3.description, 'c3:desc');

  // Verify `linh_nguyen_chan_than` landed in user_inventory and is readable by phapTuongService.getPhapTuongHub!
  assert.equal(mockDb.state.user_inventory.get(`${uid}:linh_nguyen_chan_than`)?.quantity, 1);
  assert.equal(mockDb.state.user_inventory.has(`${uid}:linh_nguyen_hon_nguyen`), false);
  const ptHub = await getPhapTuongHub(uid);
  assert.equal(ptHub.success, true);
  const chanThanBal = ptHub.linh_nguyen_balances.find((b) => b.id === 'linh_nguyen_chan_than');
  assert.equal(chanThanBal?.quantity, 1);

  // Verify dongPhuService automatically reads +0.5% Ấu Linh bonus (+10% minigame buff + 0.5% Ấu Linh = 10.5% free resonance)!
  const dpHub1 = await getDongPhuHub(uid, { now: new Date(curMs) });
  assert.equal(dpHub1.success, true);
  assert.equal(dpHub1.free_resonance_pct, 10.5);
  assert.match(dpHub1.description, /Ấu Linh Đồ Giám `\+0\.5%`/);

  // 4b. Seed both Kim species unlocked, then hatch another Kim egg -> duplicate hatch adds +180 LT and increments count/stars!
  const row = mockDb.state.user_pet_minigames.get(uid);
  row.au_linh_codex_json = [
    { species_id: 'au_linh_01', count: 1, stars: 1 },
    { species_id: 'au_linh_02', count: 1, stars: 1 },
  ];
  row.egg_progress = 4;
  row.active_run_json = { egg_nest: { egg_element: 'Kim', egg_tier_key: 'hon_nguyen', egg_pref_action: 'qi' } };
  row.next_available_at = null;
  row.plays_today = 0;

  const dupHatch = await careLinhDanEgg(uid, 'qi', { now: new Date(curMs + 100 * 60_000), rng: () => 0.40 });
  assert.equal(dupHatch.success, true);
  assert.equal(dupHatch.hatched, true);
  assert.equal(dupHatch.hatch_result.is_new_species, false);
  assert.equal(dupHatch.hatch_result.duplicate_bonus_lt, 180);
  assert.equal(dupHatch.earned_lt, 770 + 70 + 180); // 1020 LT

  // 10,000 Monte Carlo rolls on hon_nguyen Egg chest: STRICTLY 0% linh_nguyen_hon_nguyen!
  let mcSeed = 1234567;
  const mcRng = () => {
    mcSeed = (mcSeed * 16807) % 2147483647;
    return (mcSeed - 1) / 2147483646;
  };
  for (let i = 0; i < 10000; i += 1) {
    const r = mcRng();
    let acc = 0;
    let picked = EGG_RARE_CHEST_POOLS.apex[0];
    for (const item of EGG_RARE_CHEST_POOLS.apex) {
      acc += item.weight;
      if (r < acc) { picked = item; break; }
    }
    assert.notEqual(picked.item_id, 'linh_nguyen_hon_nguyen');
  }

  // 4c. Unlock all 16/16 Ấu Linh species -> dongPhuService caps bonus strictly at +5.0% (10% minigame + 5.0% Ấu Linh = 15%)!
  const rowAfterDup = mockDb.state.user_pet_minigames.get(uid);
  rowAfterDup.au_linh_codex_json = AU_LINH_CODEX_SPECIES.map((sp) => ({ species_id: sp.species_id, count: 1, stars: 1 }));
  const dpHub16 = await getDongPhuHub(uid, { now: new Date(curMs + 100 * 60_000) });
  assert.equal(dpHub16.success, true);
  assert.equal(dpHub16.free_resonance_pct, 15);
  assert.match(dpHub16.description, /Ấu Linh Đồ Giám `\+5\.0%`/);
});

test('5. Mode 3 Van Du Tam Bao: 3-Step Encounters, Species / Female Elf / Fuyumi Sovereign Bloodline Critical Choice & 630-900 LT Completion', async (t) => {
  t.after(() => {
    __setSupabaseMockForThuTrieu(undefined);
    __setSupabaseMockForDongPhu(undefined);
    __resetThuTrieuTestStore();
    __resetDongPhuTestStore();
  });

  // Bloodline helper checks:
  const foxEnc = VAN_DU_ENCOUNTERS.find((e) => e.species_tag === 'fox');
  const elfEnc = VAN_DU_ENCOUNTERS.find((e) => e.species_tag === 'elf');
  const floraEnc = VAN_DU_ENCOUNTERS.find((e) => e.species_tag === 'flora_insect');
  const tigerEnc = VAN_DU_ENCOUNTERS.find((e) => e.species_tag === 'tiger_lion');

  // Female Elf matches 'elf', NEVER 'flora_insect'
  assert.equal(doesPetMatchEncounterBloodline(elfEnc, { pet_type: 'vinh_da_huyet_tinh_elf' }), true);
  assert.equal(doesPetMatchEncounterBloodline(floraEnc, { pet_type: 'vinh_da_huyet_tinh_elf' }), false);
  // Tiger matches 'tiger_lion', NEVER 'fox' or 'elf'
  assert.equal(doesPetMatchEncounterBloodline(tigerEnc, { pet_type: 'bach_kim_ho_tu' }), true);
  assert.equal(doesPetMatchEncounterBloodline(foxEnc, { pet_type: 'bach_kim_ho_tu' }), false);
  // Fuyumi sovereign fox matches BOTH 'fox' AND 'elf'
  assert.equal(doesPetMatchEncounterBloodline(foxEnc, { pet_type: 'cuu_vi_hong_ho' }), true);
  assert.equal(doesPetMatchEncounterBloodline(elfEnc, { pet_type: 'cuu_vi_hong_ho' }), true);

  const uid = '963000000000000051';
  const nowMs = Date.UTC(2026, 11, 10, 8, 0, 0);
  const mockDb = createThuTrieuMockDb({
    users: [{ user_id: uid, username: 'ElfWanderer', linh_thach: 2000 }],
    user_pets: [{
      pet_id: 501,
      user_id: uid,
      pet_type: 'vinh_da_huyet_tinh_elf',
      pet_name: 'Vĩnh Dạ Huyết Tinh Nữ Vương',
      element: 'Ám',
      is_active: true,
      is_evolved: true,
      is_hon_nguyen: true,
      status: 'ready',
      discontent: 6,
      affection_points: 50,
    }],
    user_dong_phu_profiles: [
      { user_id: uid, troc_khi_pct: 30, troc_khi_updated_at: new Date(nowMs).toISOString() },
    ],
  });
  __setSupabaseMockForThuTrieu(mockDb);
  __setSupabaseMockForDongPhu(mockDb);

  // Force 3 encounters: [foxEnc, elfEnc, tigerEnc]
  const startRes = await startVanDu(uid, {
    now: new Date(nowMs),
    encounterIds: [foxEnc.encounter_id, elfEnc.encounter_id, tigerEnc.encounter_id],
  });
  assert.equal(startRes.success, true);
  assert.equal(startRes.run.encounter_ids.length, 3);
  assert.equal(await getLockedThuTrieuPetId(uid), 501);
  assertEmbedGuardrails(startRes.description, 'vanduStart:desc');

  // Step 1 (foxEnc): Elf choosing 'bloodline' -> rejected with BLOODLINE_NOT_MATCHED without advancing step!
  const badBlood = await chooseVanDuStep(uid, 'bloodline', { now: new Date(nowMs) });
  assert.equal(badBlood.success, false);
  assert.equal(badBlood.error, 'BLOODLINE_NOT_MATCHED');
  assert.equal(mockDb.state.user_pet_minigames.get(uid).active_run_json.step_index, 0);

  // Step 1 (foxEnc): choose 'safe' -> 210..240 LT, advances to step_index = 1
  const step1 = await chooseVanDuStep(uid, 'safe', { now: new Date(nowMs), rng: () => 0.5 });
  assert.equal(step1.success, true);
  assert.equal(step1.finished, false);
  assert.ok(step1.step_lt >= 210 && step1.step_lt <= 240);

  // Step 2 (elfEnc): Elf choosing 'bloodline' -> guaranteed critical 280..300 LT!
  const step2 = await chooseVanDuStep(uid, 'bloodline', { now: new Date(nowMs), rng: () => 0.8 });
  assert.equal(step2.success, true);
  assert.equal(step2.finished, false);
  assert.ok(step2.step_lt >= 280 && step2.step_lt <= 300);

  // Step 3 (tigerEnc): choose 'risk' with rng=0.05 (60% great win 270..300 LT + 15% bonus drop hit!) -> finishes run!
  const step3 = await chooseVanDuStep(uid, 'risk', { now: new Date(nowMs), rng: () => 0.05 });
  assert.equal(step3.success, true);
  assert.equal(step3.finished, true);
  assert.ok(step3.earned_lt >= 630 && step3.earned_lt <= 900);
  assert.ok(step3.bonus_drops.length === 1);
  assert.equal(await getLockedThuTrieuPetId(uid), null);
  assert.equal(mockDb.state.users.get(uid).linh_thach, 2000 + step3.earned_lt);
  assert.equal(mockDb.state.user_dong_phu_profiles.get(uid).troc_khi_pct, 12); // 30 - 18 = 12%
  assertEmbedGuardrails(step3.description, 'vanduFinish:desc');
});

test('6. Mode 4 Ho Dao 25m Guard & Payout, Zero-Before-Credit Rollback Safety & /api/thutrieu/* ?bg=1 HTTP Contract', async (t) => {
  let server = null;
  t.after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    __setSupabaseMockForThuTrieu(undefined);
    __setSupabaseMockForDongPhu(undefined);
    __resetThuTrieuTestStore();
    __resetDongPhuTestStore();
    __resetUpdateGateTestStore();
    clearUpdateGateCache();
  });

  const uid = '963000000000000061';
  const nowMs = Date.UTC(2026, 11, 10, 10, 0, 0);
  const mockDb = createThuTrieuMockDb({
    users: [{ user_id: uid, username: 'HoDaoGuardian', linh_thach: 3000 }],
    user_pets: [{
      pet_id: 601,
      user_id: uid,
      pet_type: 'bach_kim_ho_tu',
      pet_name: 'Bạch Kim Hổ Tử',
      element: 'Kim',
      level: 60,
      star: 8,
      atk: 900,
      def: 750,
      spd: 820,
      power_score: 45000,
      is_active: true,
      is_evolved: true,
      status: 'ready',
      discontent: 5,
      affection_points: 40,
    }],
    user_dong_phu_profiles: [
      { user_id: uid, troc_khi_pct: 25, troc_khi_updated_at: new Date(nowMs + 25 * 60_000).toISOString() },
    ],
  });
  __setSupabaseMockForThuTrieu(mockDb);
  __setSupabaseMockForDongPhu(mockDb);

  // 6a. Start Hộ Đạo -> early harvest at +24m rejected with HO_DAO_NOT_READY
  const startRes = await startHoDao(uid, { now: new Date(nowMs) });
  assert.equal(startRes.success, true);
  assert.equal(await getLockedThuTrieuPetId(uid), 601);

  const earlyRes = await harvestHoDao(uid, { now: new Date(nowMs + 24 * 60_000) });
  assert.equal(earlyRes.success, false);
  assert.equal(earlyRes.error, 'HO_DAO_NOT_READY');
  assert.ok(earlyRes.remaining_seconds > 0);
  assert.equal(await getLockedThuTrieuPetId(uid), 601);

  // 6b. Zero-before-credit & compensating rollback safety when RPC LT credit fails!
  const origRpc = mockDb.rpc.bind(mockDb);
  let failLtOnce = true;
  const activeModeAtCreditMoment = [];
  mockDb.rpc = async (fnName, params) => {
    if (fnName === 'rpc_adjust_user_lt') {
      const snap = mockDb.state.user_pet_minigames.get(uid);
      activeModeAtCreditMoment.push(snap?.active_mode ?? null);
      if (failLtOnce) {
        failLtOnce = false;
        return { data: [{ ok: false, new_balance: null, error: 'SIMULATED_LT_RPC_FAIL' }], error: null };
      }
    }
    return origRpc(fnName, params);
  };

  const failedHarv = await harvestHoDao(uid, { now: new Date(nowMs + 25 * 60_000), rng: () => 0.05 });
  assert.equal(failedHarv.success, false);
  assert.equal(activeModeAtCreditMoment[0], null, 'active_mode must be cleared BEFORE rpc_adjust_user_lt executes');
  assert.equal(mockDb.state.user_pet_minigames.get(uid).active_mode, 'ho_dao', 'Compensating rollback must restore active_mode=ho_dao on LT credit failure');
  assert.equal(await getLockedThuTrieuPetId(uid), 601);
  assert.equal(mockDb.state.users.get(uid).linh_thach, 3000);

  // Retry succeeds cleanly: awards 640..880 LT + 12% bonus drop + -18% Trọc Khí vent!
  const okHarv = await harvestHoDao(uid, { now: new Date(nowMs + 25 * 60_000), rng: () => 0.05 });
  assert.equal(okHarv.success, true);
  assert.equal(activeModeAtCreditMoment[1], null);
  assert.ok(okHarv.earned_lt >= 640 && okHarv.earned_lt <= 880);
  assert.equal(okHarv.bonus_drops.length, 1);
  assert.equal(await getLockedThuTrieuPetId(uid), null);
  assert.equal(mockDb.state.users.get(uid).linh_thach, 3000 + okHarv.earned_lt);
  assert.equal(mockDb.state.user_dong_phu_profiles.get(uid).troc_khi_pct, 7); // 25 - 18 = 7%
  assertEmbedGuardrails(okHarv.description, 'okHarv:desc');

  // 6c. HTTP Routes `/api/thutrieu/*`: catalog, updateGate, ?bg=1 HTTP 200 on business error vs 400 without ?bg=1
  server = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  const apiKey = process.env.BACKEND_API_KEY || '';
  const apiHeaders = {
    'content-type': 'application/json',
    ...(apiKey ? { 'x-api-key': apiKey } : {}),
  };

  // Verify requireUpdateAck middleware attachment on all interactive /api/thutrieu/* routes
  const routerStack = app._router?.stack || app.router?.stack || [];
  const getRouteMiddlewares = (routePath) => {
    const layer = routerStack.find((l) => l?.route?.path === routePath);
    assert.ok(layer, `Missing Express route ${routePath}`);
    return (layer.route.stack || []).map((s) => s.name);
  };
  for (const interactivePath of [
    '/api/thutrieu/hub/:userId',
    '/api/thutrieu/hub',
    '/api/thutrieu/leaderboard',
    '/api/thutrieu/leaderboard/:userId',
    '/api/thutrieu/wave/start',
    '/api/thutrieu/wave/act',
    '/api/thutrieu/egg/care',
    '/api/thutrieu/vandu/start',
    '/api/thutrieu/vandu/choose',
    '/api/thutrieu/vandu/step',
    '/api/thutrieu/hodao/start',
    '/api/thutrieu/hodao/harvest',
    '/api/thutrieu/hodao/claim',
  ]) {
    assert.equal(
      getRouteMiddlewares(interactivePath).includes('requireUpdateAck'),
      true,
      `${interactivePath} must enforce requireUpdateAck`,
    );
  }

  // Public catalog route
  const catResp = await fetch(`${baseUrl}/api/thutrieu/catalog`);
  assert.equal(catResp.status, 200);
  const catJson = await catResp.json();
  assert.equal(catJson.success, true);

  // Un-acked user hits checkUpdateGate block before acking
  mockDb.state.users.get(uid).last_seen_update_version = '2.0';
  clearUpdateGateCache();
  const gateCheck = await checkUpdateGate(uid, { supabase: mockDb });
  assert.equal(gateCheck.blocked, true);
  assert.equal(String(gateCheck.payload.needs_update_ack), 'true');

  // Ack updateGate for uid
  markUserAckedInCache(uid);

  // Hub GET with ?bg=1
  const hubResp = await fetch(`${baseUrl}/api/thutrieu/hub/${uid}?bg=1`);
  assert.equal(hubResp.status, 200);
  const hubJson = await hubResp.json();
  assert.equal(hubJson.success, true);
  assertEmbedGuardrails(hubJson.title, 'httpHub:title');
  assertEmbedGuardrails(hubJson.description, 'httpHub:desc');

  // Leaderboard GET with ?bg=1
  const lbResp = await fetch(`${baseUrl}/api/thutrieu/leaderboard/${uid}?bg=1`);
  assert.equal(lbResp.status, 200);
  const lbJson = await lbResp.json();
  assert.equal(lbJson.success, true);
  assertEmbedGuardrails(lbJson.title, 'httpLb:title');
  assertEmbedGuardrails(lbJson.description, 'httpLb:desc');

  // Business error (COOLDOWN_ACTIVE or NO_ACTIVE_RUN) WITH ?bg=1 returns HTTP 200
  const errBgResp = await fetch(`${baseUrl}/api/thutrieu/hodao/harvest?bg=1`, {
    method: 'POST',
    headers: apiHeaders,
    body: JSON.stringify({ userId: uid }),
  });
  assert.equal(errBgResp.status, 200);
  const errBgJson = await errBgResp.json();
  assert.equal(errBgJson.success, false);
  assert.equal(errBgJson.error, 'NO_ACTIVE_RUN');
  assertEmbedGuardrails(errBgJson.title, 'httpErrBg:title');
  assertEmbedGuardrails(errBgJson.description, 'httpErrBg:desc');

  // Business error WITHOUT ?bg=1 returns HTTP 400
  const errRawResp = await fetch(`${baseUrl}/api/thutrieu/hodao/harvest`, {
    method: 'POST',
    headers: apiHeaders,
    body: JSON.stringify({ userId: uid }),
  });
  assert.equal(errRawResp.status, 400);
});

test('7. [Fix Round 1] Fail-closed getLockedThuTrieuPetId on DB errors, /tienhoa Tab 5 uniqueForge PET_BUSY_THUTRIEU lock, and Hon Don/Hu Khong 0/5 egg_nest element stability', async (t) => {
  t.after(() => {
    __setSupabaseMockForThuTrieu(undefined);
    __setSupabaseMockForDongPhu(undefined);
    __setSupabaseMockForExplorer(undefined);
    __setSupabaseMockForInventory(undefined);
    __setSupabaseMockForPhapTuong(undefined);
    __resetPhapTuongTestStore(null);
    __resetEvolutionTestStore(null);
    __resetThuTrieuTestStore();
    __resetDongPhuTestStore();
  });

  const uid = '963000000000000071';
  const nowMs = Date.UTC(2026, 11, 10, 12, 0, 0);

  const pet701 = {
    pet_id: 701,
    user_id: uid,
    pet_type: 'chu_tuoc_au_dieu',
    pet_name: 'Chu Tước Ấu Điểu',
    pet_rarity: 'Thần Thoại',
    element: 'Hỏa',
    level: 1,
    star: 1,
    atk: 420,
    def: 320,
    spd: 330,
    power_score: 4200,
    quantity: 1,
    non_gacha_qty: 0,
    is_active: true,
    status: 'ready',
    discontent: 0,
  };
  const pet702 = {
    pet_id: 702,
    user_id: uid,
    pet_type: 'han_bang_ky_lan',
    pet_name: 'Hàn Băng Kỳ Lân',
    pet_rarity: 'Thần Thoại',
    element: 'Thủy',
    level: 30,
    star: 5,
    atk: 550,
    def: 420,
    spd: 500,
    power_score: 7500,
    quantity: 1,
    non_gacha_qty: 0,
    is_active: false,
    status: 'ready',
    discontent: 0,
  };
  const pet703 = {
    pet_id: 703,
    user_id: uid,
    pet_type: 'loi_dinh_kim_ho',
    pet_name: 'Lôi Đình Kim Hồ',
    pet_rarity: 'Thần Thoại',
    element: 'Lôi',
    level: 10,
    star: 1,
    atk: 400,
    def: 300,
    spd: 350,
    power_score: 4000,
    quantity: 1,
    non_gacha_qty: 0,
    is_active: false,
    status: 'ready',
    discontent: 0,
  };

  // Seed 19 clean normal Mythic equipment items (`weapon_mythic_4`) so 19 items + 1 pet701 = 20 if pet701 were unlocked
  const spareItems19 = [{
    id: 9001,
    user_id: uid,
    item_id: 'weapon_mythic_4',
    quantity: 19,
    non_gacha_qty: 0,
    enchant_grade: 'D',
    equipped_to_pet: null,
    slot: null,
  }];

  const mockDb = createThuTrieuMockDb({
    users: [{ user_id: uid, username: 'FixRound1Tester', linh_thach: 100000, red_gold_crystals: 200 }],
    user_pets: [pet701, pet702, pet703],
    user_pet_items: spareItems19,
    user_inventory: [
      { user_id: uid, item_id: 'chaos_essence_shard', quantity: 10 },
      { user_id: uid, item_id: 'linh_nguyen_than_thoai', quantity: 20 },
    ],
    explorer_ui_selections: [{
      user_id: uid,
      selected_duration: 2,
      selected_map_id: 'map_01_truc_lam',
      selected_food_id: null,
      draft_pet_id: '701',
    }],
    user_pet_phap_tuong: [{
      user_id: uid,
      pet_id: 702,
      pet_type: 'han_bang_ky_lan',
      element: 'Thủy',
      tier_key: 'mythic',
      branch_key: 'b1',
      branch_locked: true,
      upgrade_level: 10,
      power_pct: 200,
      is_thai_so: false,
      thai_so_level: 0,
    }],
  });

  __setSupabaseMockForThuTrieu(mockDb);
  __setSupabaseMockForDongPhu(mockDb);
  __setSupabaseMockForExplorer(mockDb);
  __setSupabaseMockForInventory(mockDb);
  __setSupabaseMockForPhapTuong(mockDb);

  // Start Mode 1 Wave Survival -> locks Pet #701, then switch active pet to #702
  const wStart = await startWaveSurvival(uid, { now: new Date(nowMs) });
  assert.equal(wStart.success, true);
  assert.equal(await getLockedThuTrieuPetId(uid, { failClosed: true }), 701);

  const dbPet701 = mockDb.state.user_pets.find((p) => p.pet_id === 701);
  const dbPet702 = mockDb.state.user_pets.find((p) => p.pet_id === 702);
  const dbPet703 = mockDb.state.user_pets.find((p) => p.pet_id === 703);
  dbPet701.is_active = false;
  dbPet702.is_active = true;

  // 7a. [Finding #2] /tienhoa Tab 5 (`uniqueForgeService`):
  // With 19 spare Mythic items + locked Pet #701 (and #703 excluded temporarily to isolate 19+1=20):
  dbPet703.non_gacha_qty = 1; // exclude #703 from clean gacha fodder so total clean = 19 items + 1 locked #701
  const forgeHub = await getUniqueForgeHub(uid, { supabase: mockDb, now: new Date(nowMs) });
  assert.equal(forgeHub.success, true);
  assert.equal(forgeHub.usable_fodder_total, 19, 'Locked /thutrieu pet #701 must NOT be counted as usable fodder');

  const forgeBlocked = await executeUniqueForge(uid, 'vault', { supabase: mockDb, now: new Date(nowMs) });
  assert.equal(forgeBlocked.success, false);
  assert.equal(forgeBlocked.error, 'PET_BUSY_THUTRIEU', 'uniqueForge must surface PET_BUSY_THUTRIEU when blocked by locked pet');
  assert.ok(mockDb.state.user_pets.some((p) => p.pet_id === 701), 'Locked pet #701 must remain intact');

  // Even when 20 OTHER clean fodder exist (19 weapon_mythic_4 + 1 unlocked #703 = 20), executeUniqueForge must consume ONLY those 20 and keep #701 untouched!
  dbPet703.non_gacha_qty = 0;
  const forgeOkWithOther20 = await executeUniqueForge(uid, 'vault', { supabase: mockDb, confirmedHighValue: true, now: new Date(nowMs), rng: () => 0.1 });
  assert.equal(forgeOkWithOther20.success, true);
  assert.ok(mockDb.state.user_pets.some((p) => p.pet_id === 701), 'Locked pet #701 must survive uniqueForge when 20 other fodder exist');
  // Re-add #703 for the Phap Tuong fail-closed test below
  if (!mockDb.state.user_pets.some((p) => p.pet_id === 703)) {
    mockDb.state.user_pets.push({ ...pet703 });
  }

  // 7b. [Finding #1] Fail-closed `getLockedThuTrieuPetId({ failClosed: true })` on transient PostgREST error:
  // Missing-optional-table 42P01 degrades cleanly to null, whereas a real 502/timeout throws and blocks destructive callers!
  const missingTblDb = {
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        async maybeSingle() {
          return { data: null, error: { code: '42P01', message: 'relation "public.user_pet_minigames" does not exist' } };
        },
      };
    },
  };
  assert.equal(await getLockedThuTrieuPetId(uid, { supabase: missingTblDb, failClosed: true }), null);

  const origFrom = mockDb.from.bind(mockDb);
  let injectMinigameDbError = true;
  mockDb.from = (table) => {
    if (table === 'user_pet_minigames' && injectMinigameDbError) {
      return {
        select() { return this; },
        eq() { return this; },
        async maybeSingle() {
          return { data: null, error: { code: '502', message: '502 Bad Gateway PostgREST upstream timeout' } };
        },
      };
    }
    return origFrom(table);
  };

  await assert.rejects(
    () => getLockedThuTrieuPetId(uid, { supabase: mockDb, failClosed: true }),
    /user_pet_minigames.*502 Bad Gateway/i,
  );

  // Destructive callers MUST fail-closed (throw or return failure without deleting pet #701!)
  await assert.rejects(() => ascendThaiSoPhapTuong(uid, { petId: 702, fodderPetIds: [701, 703] }), /user_pet_minigames/i);
  await assert.rejects(() => dismantleTarget(uid, { category: 'pet', targetId: '701', now: new Date(nowMs) }), /user_pet_minigames/i);
  await assert.rejects(() => startExpedition(uid, { mapId: 'map_01_truc_lam', durationHours: 2, now: new Date(nowMs) }), /user_pet_minigames/i);
  await assert.rejects(() => executeUniqueForge(uid, 'vault', { supabase: mockDb, now: new Date(nowMs) }), /user_pet_minigames/i);

  __resetEvolutionTestStore({
    [uid]: {
      linh_thach: 50000,
      inventory: { chaos_essence_shard: 10 },
      pets: [{ ...pet701, is_active: false }, { ...pet702, is_active: true }],
    },
  });
  await assert.rejects(() => craftEvoCrystal(uid, { targetPetId: 'pet:701', confirmed: true, now: new Date(nowMs) }), /user_pet_minigames/i);
  __resetEvolutionTestStore(null);

  assert.ok(mockDb.state.user_pets.some((p) => p.pet_id === 701), 'Pet #701 must NEVER be deleted on fail-closed DB error');
  injectMinigameDbError = false;

  // 7c. [Finding #3] 'Hỗn Độn' / 'Hư Không' egg_nest element stability across Hub views & Step 1/5 careLinhDanEgg:
  const chaosUid = '963000000000000072';
  const chaosPet = {
    pet_id: 777,
    user_id: chaosUid,
    pet_type: 'cuu_vi_hong_ho',
    pet_name: 'Cửu Vĩ Hồng Hồ',
    element: 'Hỗn Độn',
    level: 99,
    star: 10,
    is_active: true,
    is_evolved: true,
    is_hon_nguyen: true,
    status: 'ready',
    discontent: 0,
  };
  const firePet = {
    pet_id: 778,
    user_id: chaosUid,
    pet_type: 'chu_tuoc_au_dieu',
    pet_name: 'Chu Tước Ấu Điểu',
    element: 'Hỏa',
    level: 20,
    star: 3,
    is_active: false,
    status: 'ready',
    discontent: 0,
  };
  mockDb.state.users.set(chaosUid, { user_id: chaosUid, username: 'ChaosEggUser', linh_thach: 5000 });
  mockDb.state.user_pets.push(chaosPet, firePet);

  // First Hub view at 0/5 with rng=0.0 -> rolls 'Kim' and persists it
  const hubView1 = await getThuTrieuHub(chaosUid, { now: new Date(nowMs), rng: () => 0.0 });
  assert.equal(hubView1.success, true);
  assert.equal(hubView1.egg.egg_element, 'Kim');
  const shownPref = hubView1.egg.egg_pref_action;

  // Second Hub view at 0/5 with rng=0.99 (would pick 'Ám' if re-rolled!) -> MUST stay 'Kim'!
  const hubView2 = await getThuTrieuHub(chaosUid, { now: new Date(nowMs + 1000), rng: () => 0.99 });
  assert.equal(hubView2.success, true);
  assert.equal(hubView2.egg.egg_element, 'Kim', 'Repeated Hub views at 0/5 must NOT re-roll Hỗn Độn egg_element');
  assert.equal(hubView2.egg.egg_pref_action, shownPref);

  // Switch activePet at 0/5 to firePet (#778, 'Hỏa') -> Hub rebinds and persists 'Hỏa'; switch back to #777 with rng=0.0 -> rebinds 'Kim'
  chaosPet.is_active = false;
  firePet.is_active = true;
  const hubSwitched = await getThuTrieuHub(chaosUid, { now: new Date(nowMs + 2000), rng: () => 0.99 });
  assert.equal(hubSwitched.egg.egg_element, 'Hỏa');
  assert.equal(mockDb.state.user_pet_minigames.get(chaosUid).active_run_json.egg_nest.egg_element, 'Hỏa');

  firePet.is_active = false;
  chaosPet.is_active = true;
  const hubBackToChaos = await getThuTrieuHub(chaosUid, { now: new Date(nowMs + 3000), rng: () => 0.0 });
  assert.equal(hubBackToChaos.egg.egg_element, 'Kim');
  const finalPref = hubBackToChaos.egg.egg_pref_action;

  // Step 1/5 careLinhDanEgg with rng=0.99 (would pick 'Ám' if re-rolled!) -> MUST keep 'Kim' matching Hub display!
  const step1Care = await careLinhDanEgg(chaosUid, finalPref, { now: new Date(nowMs + 4000), rng: () => 0.99 });
  assert.equal(step1Care.success, true);
  assert.equal(step1Care.egg_element, 'Kim', 'Step 1/5 careLinhDanEgg must preserve exact egg_element shown in Hub');
  assert.equal(step1Care.preferred_matched, true);
});

test('8. [I5] Post-credit side-effect fault injection in completeMinigameTurn preserves HTTP 200 & committed LT/quota without throwing 500', async (t) => {
  t.after(() => {
    __setSupabaseMockForThuTrieu(undefined);
    __setSupabaseMockForDongPhu(undefined);
    __resetThuTrieuTestStore();
    __resetDongPhuTestStore();
  });

  const uid = '963000000000008801';
  const now0 = new Date('2026-12-10T09:00:00.000Z');
  const mockDb = createThuTrieuMockDb({
    users: [{ user_id: uid, username: 'PostCreditFaultUser', linh_thach: 1000 }],
    user_pets: [
      {
        pet_id: 881,
        user_id: uid,
        pet_type: 'hoa_linh_tieu_ho',
        pet_name: 'Hỏa Linh Tiểu Hồ',
        element: 'Hỏa',
        level: 40,
        star: 6,
        is_active: true,
        status: 'ready',
        discontent: 15,
        affection_points: 50,
        affection_tier: 1,
      },
    ],
  });
  __setSupabaseMockForThuTrieu(mockDb);
  __setSupabaseMockForDongPhu(mockDb);

  // Start Wave Survival and clear Wave 1 -> Wave 3 so bonus drops + LT are earned before retreating
  const startRes = await startWaveSurvival(uid, { now: now0, rng: () => 0.1 });
  assert.equal(startRes.success, true);

  for (let step = 0; step < 3; step += 1) {
    const stepRes = await actWaveSurvival(uid, 'guard', {
      now: new Date(now0.getTime() + (step + 1) * 1000),
      rng: () => 0.05,
    });
    assert.equal(stepRes.success, true);
  }

  // Force at least one pending drop on the active run so Step 3 (grantInventoryItemCapped) executes
  const preRetreatRow = mockDb.state.user_pet_minigames.get(uid);
  preRetreatRow.active_run_json.drops = [{ item_id: 'enchant_stone', qty: 1 }];

  // Fault-inject Steps 3 (adjust_inventory_qty_atomic RPC + user_inventory), 4 (user_pets.update), and 5 (user_dong_phu_profiles) AFTER Step 1 & Step 2 commit!
  const origFrom = mockDb.from.bind(mockDb);
  const origRpc = mockDb.rpc.bind(mockDb);
  let injectPostCreditFaults = true;
  mockDb.rpc = async (fnName, params) => {
    if (injectPostCreditFaults && String(fnName).includes('inventory')) {
      throw new Error('Simulated Step-3 rpc_adjust_inventory_qty RPC 503 timeout');
    }
    return origRpc(fnName, params);
  };
  mockDb.from = (table) => {
    if (injectPostCreditFaults && table === 'user_inventory') {
      throw new Error('Simulated Step-3 user_inventory PostgREST 503 timeout');
    }
    if (injectPostCreditFaults && table === 'user_dong_phu_profiles') {
      throw new Error('Simulated Step-5 user_dong_phu_profiles PostgREST 502 error');
    }
    const baseBuilder = origFrom(table);
    if (injectPostCreditFaults && table === 'user_pets') {
      return {
        ...baseBuilder,
        update() {
          return {
            eq: async () => ({ data: null, error: { message: 'Simulated Step-4 user_pets update deadlock' } }),
          };
        },
      };
    }
    return baseBuilder;
  };

  const retreatRes = await actWaveSurvival(uid, 'retreat', {
    now: new Date(now0.getTime() + 10_000),
  });
  injectPostCreditFaults = false;

  assert.equal(retreatRes.success, true);
  assert.equal(retreatRes.status, 200);
  assert.equal(retreatRes.finished, true);
  assert.ok(retreatRes.earned_lt > 0, 'Expected positive earned_lt on Wave 4 retreat');
  assert.equal(mockDb.state.users.get(uid).linh_thach, 1000 + retreatRes.earned_lt);
  assert.equal(mockDb.state.user_pet_minigames.get(uid).active_mode, null);
  assert.equal(mockDb.state.user_pet_minigames.get(uid).plays_today, 1);

  assert.deepEqual(retreatRes.bonus_drops, [
    {
      item_id: 'enchant_stone',
      requested_qty: 1,
      granted_qty: 0,
      capped: false,
      failed: true,
    },
  ]);
  assert.equal(retreatRes.pet_synergy.pet_id, null);
  assert.equal(retreatRes.pet_synergy.failed, true);
  assert.equal(retreatRes.dong_phu_synergy, null);
  assertEmbedGuardrails(retreatRes.description, 'I5 post-credit fault fallback embed');
});

test('9. Strict live users schema guard (zero users.active_pet_id) & SQL error sanitization on /api/thutrieu/hub?bg=1', async (t) => {
  let server = null;
  t.after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    __setSupabaseMockForThuTrieu(undefined);
    __setSupabaseMockForDongPhu(undefined);
    __resetThuTrieuTestStore();
    __resetDongPhuTestStore();
    __resetUpdateGateTestStore();
    clearUpdateGateCache();
  });

  const uid = '963000000000009901';
  const mockDb = createThuTrieuMockDb({
    users: [{ user_id: uid, username: 'StrictSchemaUser', level: 43, linh_thach: 259525 }],
    user_pets: [{
      pet_id: 4346,
      user_id: uid,
      pet_type: 'thai_am_ngoc_tho_tien',
      pet_name: 'Thái Âm Ngọc Thố Tiên (Chân Thần)',
      element: 'Thủy',
      level: 80,
      star: 10,
      is_active: true,
      is_evolved: true,
      status: 'ready',
      discontent: 0,
      affection_points: 12000,
      affection_tier: 10,
    }],
  });
  __setSupabaseMockForThuTrieu(mockDb);
  __setSupabaseMockForDongPhu(mockDb);
  __resetUpdateGateTestStore({ [uid]: 'v2.6' });
  markUserAckedInCache(uid, 'v2.6');

  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  // 9a. Normal hub request succeeds with strict LIVE_USERS_COLUMNS validation
  const okRes = await fetch(`${baseUrl}/api/thutrieu/hub/${uid}?bg=1`);
  const okJson = await okRes.json();
  assert.equal(okRes.status, 200);
  assert.equal(okJson.success, true);
  assert.match(okJson.description, /Thái Âm Ngọc Thố Tiên/);
  assertEmbedGuardrails(okJson.description, 'strictUsersHub:desc');

  // 9b. Simulated raw PostgreSQL column error MUST be sanitized and NEVER leak to Discord embeds
  const brokenDb = {
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        order() { return this; },
        async maybeSingle() {
          return { data: null, error: { message: 'column users.active_pet_id does not exist' } };
        },
        then(resolve) {
          return Promise.resolve({ data: null, error: { message: 'column users.active_pet_id does not exist' } }).then(resolve);
        },
      };
    },
  };
  __setSupabaseMockForThuTrieu(brokenDb);

  const errRes = await fetch(`${baseUrl}/api/thutrieu/hub/${uid}?bg=1`);
  const errJson = await errRes.json();
  assert.equal(errJson.success, false);
  assert.ok(!/active_pet_id|column users/i.test(String(errJson.message || '')), `Raw SQL leaked in message: ${errJson.message}`);
  assert.ok(!/active_pet_id|column users/i.test(String(errJson.description || '')), `Raw SQL leaked in description: ${errJson.description}`);
  assert.match(String(errJson.message || ''), /Hệ thống dữ liệu đang đồng bộ/i);
});
