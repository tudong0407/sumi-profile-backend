/**
 * tests/tier1-features/v2-6-dongphu-engine.test.js
 * Ver 2.6 Task 2 TDD Suite — Động Phủ Tiên Khí Engine (`dongPhuService.js`),
 * Phản Phệ -15% Luck Hook, `/use` 6 Linh Dược, `/info` & `/wiki` Lookups,
 * and `/api/dongphu/*` HTTP Routes (`?bg=1` & `checkUpdateGate`).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DONG_PHU_CONSTANTS,
  DONG_PHU_CHAMBERS,
  DONG_PHU_BY_ID,
  DONG_PHU_POTIONS,
  getActiveLinhTrieuChamber,
} from '../../src/data/v26DongPhuCatalog.js';
import { FUYUMI_USER_ID } from '../../src/data/catalog.js';
import {
  SERVER_OWNER_USER_ID,
  STAFF_PATROL_ROLE_IDS,
  DEFAULT_DONG_PHU_CHANNELS_CONFIG_PATH,
  __resetDongPhuTestStore,
  __setSupabaseMockForDongPhu,
  __setDongPhuChannelMapForTest,
  __setDongPhuChannelConfigPathForTest,
  resolveVoiceChamber,
  resolveChamberChannelId,
  formatChamberChannelMention,
  registerAuLinhBonusProvider,
  isPetAvailableForDongPhu,
  computePiecewiseBaseLt,
  getDongPhuReflectionLuckPenalty,
  getDongPhuHub,
  rentDongPhu,
  switchDongPhuRental,
  harvestDongPhu,
  useDongPhuPotion,
  assistPeerTruyenCong,
  ventTrocKhiFromMinigame,
  handleDongPhuVoiceEvent,
  processDongPhuTick,
  reconcileDongPhuVoiceState,
} from '../../src/services/dongPhuService.js';
import {
  __setLuckTestStore,
  getEffectiveLuckAndFortune,
  formatLuckSummaryLines,
} from '../../src/services/luckAndFortuneService.js';
import {
  USABLE_ITEM_IDS,
  __setSupabaseMockForUse,
  useConsumableItem,
  getUseHub,
} from '../../src/services/useService.js';
import { lookupInfo } from '../../src/services/infoService.js';
import {
  getWikiData,
  getWikiCatalogSummary,
  getWikiDongPhuDetail,
} from '../../src/services/wikiService.js';
import {
  __resetUpdateGateTestStore,
  checkUpdateGate,
  markUserAckedInCache,
  clearUpdateGateCache,
} from '../../src/services/updateGateService.js';
import app from '../../src/server.js';

function assertEmbedGuardrails(text, label) {
  const s = String(text || '');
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

  // Enforce Discord Embed Formatting Guardrail:
  // - Zero 2-level (\u00A0\u00A0\u00A0\u00A0↳) nesting
  // - Every \u00A0\u00A0↳ line must follow a top-level '• ' parent or previous '\u00A0\u00A0↳' sibling
  assert.equal(
    /\u00A0{3,}↳/.test(s),
    false,
    `${label}: contains 2-level '↳' nesting`,
  );
  assert.equal(
    /^[ ]+↳/m.test(s),
    false,
    `${label}: uses regular spaces instead of '\\u00A0\\u00A0↳'`,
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
 * In-memory PostgREST + RPC mock covering users, user_pets, user_inventory,
 * user_dong_phu_profiles, user_dong_phu_rentals, and user_pet_minigames.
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

function createDongPhuMockDb(seed = {}) {
  const state = {
    users: new Map((seed.users || []).map((u) => [String(u.user_id), { ...u }])),
    user_pets: (seed.user_pets || []).map((p, idx) => ({
      pet_id: p.pet_id ?? idx + 1,
      is_active: p.is_active ?? true,
      status: p.status ?? 'ready',
      discontent: p.discontent ?? 0,
      affection_points: p.affection_points ?? 0,
      affection_tier: p.affection_tier ?? 0,
      ...p,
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
  };

  function getRows(table) {
    if (table === 'users') return [...state.users.values()];
    if (table === 'user_pets') return state.user_pets;
    if (table === 'user_inventory') return [...state.user_inventory.values()];
    if (table === 'user_dong_phu_profiles') return [...state.user_dong_phu_profiles.values()];
    if (table === 'user_dong_phu_rentals') return [...state.user_dong_phu_rentals.values()];
    if (table === 'user_pet_minigames') return [...state.user_pet_minigames.values()];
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
      if (table === 'user_inventory') {
        const k = `${r.user_id}:${r.item_id}`;
        state.user_inventory.set(k, { ...(state.user_inventory.get(k) || {}), ...r });
        return state.user_inventory.get(k);
      }
      if (table === 'user_dong_phu_profiles') {
        const k = String(r.user_id);
        const defaults = {
          active_chamber_id: null,
          active_channel_id: null,
          session_mode: 'idle',
          session_started_at: null,
          last_settled_at: null,
          last_left_at: null,
          last_left_chamber_id: null,
          continuous_minutes: 0,
          specialty_progress_minutes: 0,
          troc_khi_pct: 0,
          troc_khi_updated_at: new Date().toISOString(),
          meridian_shield_charges: 0,
          slow_aura_until: null,
          overdrive_until: null,
          minigame_buff_until: null,
          reflection_debuff_until: null,
          lockout_until: null,
          unclaimed_lt: 0,
          unclaimed_items_json: [],
          assist_date_vn: null,
          assist_given_today: 0,
          assist_received_today: 0,
          last_assist_at: null,
          pending_overflow_kick: false,
          pending_overflow_at: null,
          total_harvested_lt: 0,
          total_cultivation_minutes: 0,
        };
        const prev = state.user_dong_phu_profiles.get(k) || defaults;
        const merged = { ...prev, ...r };
        state.user_dong_phu_profiles.set(k, merged);
        return merged;
      }
      if (table === 'user_dong_phu_rentals') {
        const k = `${r.user_id}:${r.chamber_id}`;
        state.user_dong_phu_rentals.set(k, { ...(state.user_dong_phu_rentals.get(k) || {}), ...r });
        return state.user_dong_phu_rentals.get(k);
      }
      if (table === 'user_pet_minigames') {
        const k = String(r.user_id);
        state.user_pet_minigames.set(k, { ...(state.user_pet_minigames.get(k) || {}), ...r });
        return state.user_pet_minigames.get(k);
      }
      return r;
    };

    const deleteMatched = () => {
      const matched = getRows(table).filter(matches);
      if (table === 'user_dong_phu_rentals') {
        for (const r of matched) state.user_dong_phu_rentals.delete(`${r.user_id}:${r.chamber_id}`);
      } else if (table === 'user_inventory') {
        for (const r of matched) state.user_inventory.delete(`${r.user_id}:${r.item_id}`);
      } else if (table === 'user_dong_phu_profiles') {
        for (const r of matched) state.user_dong_phu_profiles.delete(String(r.user_id));
      } else if (table === 'users') {
        for (const r of matched) state.users.delete(String(r.user_id));
      } else if (table === 'user_pets') {
        state.user_pets = state.user_pets.filter((r) => !matches(r));
      }
      return matched;
    };

    const exec = async (singleMode = null) => {
      if (selectError) {
        return { data: null, error: selectError };
      }
      if (op === 'insert' || op === 'upsert') {
        const list = Array.isArray(payload) ? payload : [payload];
        const written = list.map((item) => writeRow(item));
        if (singleMode) return { data: written[0] || null, error: null };
        return { data: written, error: null };
      }
      if (op === 'update') {
        const matched = getRows(table).filter(matches);
        for (const row of matched) Object.assign(row, payload);
        if (singleMode) return { data: matched[0] || null, error: null };
        return { data: matched, error: null };
      }
      if (op === 'delete') {
        const deleted = deleteMatched();
        if (singleMode) return { data: deleted[0] || null, error: null };
        return { data: deleted, error: null };
      }

      let matched = getRows(table).filter(matches);
      if (orderSpecs.length > 0) {
        matched = [...matched].sort((a, b) => {
          for (const { col, asc } of orderSpecs) {
            const va = a[col];
            const vb = b[col];
            if (va === vb) continue;
            if (va === null || va === undefined) return 1;
            if (vb === null || vb === undefined) return -1;
            return (va < vb ? -1 : 1) * (asc ? 1 : -1);
          }
          return 0;
        });
      }
      if (limitNum !== null) matched = matched.slice(0, limitNum);
      if (singleMode) return { data: matched[0] || null, error: null };
      return { data: matched, error: null };
    };

    const builder = {
      select(cols = '*') {
        if (table === 'users') {
          const err = validateUsersSelectColumns(cols);
          if (err) selectError = err;
        }
        return builder;
      },
      eq(col, val) {
        predicates.push((r) => String(r[col] ?? '') === String(val ?? ''));
        return builder;
      },
      neq(col, val) {
        predicates.push((r) => String(r[col] ?? '') !== String(val ?? ''));
        return builder;
      },
      is(col, val) {
        predicates.push((r) => (val === null ? (r[col] === null || r[col] === undefined) : r[col] === val));
        return builder;
      },
      not(col, opName, val) {
        if (opName === 'is' && val === null) {
          predicates.push((r) => r[col] !== null && r[col] !== undefined);
        } else if (opName === 'eq') {
          predicates.push((r) => String(r[col] ?? '') !== String(val ?? ''));
        }
        return builder;
      },
      in(col, vals) {
        const set = new Set((vals || []).map((v) => String(v)));
        predicates.push((r) => set.has(String(r[col] ?? '')));
        return builder;
      },
      gt(col, val) {
        predicates.push((r) => {
          if (typeof val === 'number') return Number(r[col] || 0) > val;
          return String(r[col] || '') > String(val);
        });
        return builder;
      },
      gte(col, val) {
        predicates.push((r) => {
          if (typeof val === 'number') return Number(r[col] || 0) >= val;
          return String(r[col] || '') >= String(val);
        });
        return builder;
      },
      lt(col, val) {
        predicates.push((r) => {
          if (typeof val === 'number') return Number(r[col] || 0) < val;
          return String(r[col] || '') < String(val);
        });
        return builder;
      },
      lte(col, val) {
        predicates.push((r) => {
          if (typeof val === 'number') return Number(r[col] || 0) <= val;
          return String(r[col] || '') <= String(val);
        });
        return builder;
      },
      or(expr) {
        const clauses = String(expr || '').split(',').map((s) => s.trim()).filter(Boolean);
        predicates.push((r) => clauses.some((cl) => {
          if (cl === 'pending_overflow_kick.eq.true') return r.pending_overflow_kick === true;
          if (cl === 'active_chamber_id.not.is.null') return r.active_chamber_id !== null && r.active_chamber_id !== undefined;
          return true;
        }));
        return builder;
      },
      order(col, opts = {}) {
        orderSpecs.push({ col, asc: opts.ascending !== false });
        return builder;
      },
      limit(n) {
        limitNum = Number(n);
        return builder;
      },
      insert(data) { op = 'insert'; payload = data; return builder; },
      upsert(data) { op = 'upsert'; payload = data; return builder; },
      update(data) { op = 'update'; payload = data; return builder; },
      delete() { op = 'delete'; return builder; },
      maybeSingle() { return exec('maybeSingle'); },
      single() { return exec('single'); },
      then(onFulfilled, onRejected) { return exec(null).then(onFulfilled, onRejected); },
    };
    return builder;
  }

  return {
    state,
    from(table) {
      return makeBuilder(table);
    },
    async rpc(fnName, params = {}) {
      if (fnName === 'rpc_adjust_user_lt' || fnName === 'rpc_adjust_user_linh_thach') {
        const uid = String(params.p_user_id || '');
        const delta = Number(params.p_delta || 0);
        const u = state.users.get(uid);
        if (!u) return { data: [{ ok: false, new_balance: null, error: 'USER_NOT_FOUND' }], error: null };
        const cur = Number(u.linh_thach || 0);
        if (delta < 0 && cur + delta < 0) {
          return { data: [{ ok: false, new_balance: cur, error: 'INSUFFICIENT_LT' }], error: null };
        }
        u.linh_thach = cur + delta;
        return { data: [{ ok: true, new_balance: u.linh_thach, error: null }], error: null };
      }
      if (fnName === 'rpc_adjust_inventory_qty') {
        const uid = String(params.p_user_id || '');
        const itemId = String(params.p_item_id || '');
        const itemCat = String(params.p_item_category || 'consumable');
        const delta = Number(params.p_delta || 0);
        const maxStack = params.p_max_stack !== null && params.p_max_stack !== undefined
          ? Number(params.p_max_stack)
          : null;
        const k = `${uid}:${itemId}`;
        const prev = state.user_inventory.get(k) || {
          user_id: uid,
          item_id: itemId,
          item_category: itemCat,
          quantity: 0,
        };
        const cur = Number(prev.quantity || 0);
        const next = cur + delta;
        if (next < 0) {
          return { data: [{ ok: false, new_qty: cur, error: 'INSUFFICIENT_QTY' }], error: null };
        }
        if (maxStack !== null && delta > 0 && next > maxStack) {
          return { data: [{ ok: false, new_qty: cur, error: 'EXCEEDS_MAX_STACK' }], error: null };
        }
        if (next === 0) {
          state.user_inventory.delete(k);
        } else {
          prev.quantity = next;
          state.user_inventory.set(k, prev);
        }
        return { data: [{ ok: true, new_qty: next, error: null }], error: null };
      }
      return { data: null, error: { code: 'PGRST202', message: `Could not find the function ${fnName}` } };
    },
  };
}

test('1. [Review Focus #1] Piecewise 2-phase cross-8h LT integration, telescoping 2m ticks, 15m reconnect grace & -20%/h off-voice decay', async (t) => {
  t.after(() => {
    __setSupabaseMockForDongPhu(undefined);
    __setDongPhuChannelMapForTest(null);
    registerAuLinhBonusProvider(null);
  });

  // 1a. Pure piecewise integration across 480m (8h) boundary: [420m, 540m] = 60m first8h + 60m after8h
  const shortCh = DONG_PHU_BY_ID.dp_1_thanh_van; // 420 -> 220
  const longCh = DONG_PHU_BY_ID.dp_5_xich_diem;  // 200 -> 400
  assert.equal(computePiecewiseBaseLt(shortCh, 420, 120), 640);
  assert.equal(computePiecewiseBaseLt(longCh, 420, 120), 600);
  assert.equal(computePiecewiseBaseLt(longCh, 0, 480), 1600);
  assert.equal(computePiecewiseBaseLt(longCh, 480, 120), 800);

  // 1b. Live voice cultivation across 8h boundary + 15m reconnect grace + -20%/h off-voice decay
  const uid = '961000000000000001';
  const t0 = new Date('2026-12-09T00:00:00.000Z');
  // Find a timestamp where Linh Triều is NOT on dp_5_xich_diem so base multiplier = 1.0
  let baseTs = t0.getTime();
  while (getActiveLinhTrieuChamber(new Date(baseTs)).chamberId === 'dp_5_xich_diem') {
    baseTs += 4 * 3600_000;
  }

  __setDongPhuChannelMapForTest({
    dp_5_xich_diem: '1581000000000000005',
    dp_1_thanh_van: '1581000000000000001',
  });

  const mockDb = createDongPhuMockDb({
    users: [{ user_id: uid, username: 'PiecewiseDaoHuu', linh_thach: 50000 }],
    user_pets: [{
      pet_id: 101,
      user_id: uid,
      pet_type: 'bach_kim_ho_tu', // Kim (no element match with Hỏa/Thổ dp_5_xich_diem),hon_nguyen=true for 720m capacity
      element: 'Kim',
      is_active: true,
      is_evolved: true,
      is_hon_nguyen: true,
      status: 'ready',
      discontent: 0,
    }],
    user_dong_phu_rentals: [{
      user_id: uid,
      chamber_id: 'dp_5_xich_diem',
      expires_at: new Date(baseTs + 7 * 86400_000).toISOString(),
    }, {
      user_id: uid,
      chamber_id: 'dp_1_thanh_van',
      expires_at: new Date(baseTs + 7 * 86400_000).toISOString(),
    }],
  });
  __setSupabaseMockForDongPhu(mockDb);

  // Join dp_5_xich_diem via mapped Discord channel ID
  const joinRes = await handleDongPhuVoiceEvent({
    userId: uid,
    eventType: 'join',
    channelId: '1581000000000000005',
    now: new Date(baseTs),
  });
  assert.equal(joinRes.success, true);
  assert.equal(joinRes.action, 'cultivating');
  assert.equal(joinRes.kick_voice, false);

  // 30 ticks of 2 minutes (60m total at 200 LT/h) -> emits periodic_voice_verify every 30m,
  // and once confirmed via reconcile(inExpectedVoiceChannel: true), telescoping sum equals exact 200 LT!
  let periodicVerifyCount = 0;
  for (let step = 1; step <= 30; step += 1) {
    const tickNow = new Date(baseTs + step * 2 * 60_000);
    const tickOut = await processDongPhuTick({ now: tickNow });
    if (tickOut.has_task) {
      periodicVerifyCount += 1;
      const recOut = await reconcileDongPhuVoiceState({
        userId: uid,
        inExpectedVoiceChannel: true,
        now: tickNow,
      });
      assert.equal(recOut.action, 'verified_active');
    }
  }
  assert.equal(periodicVerifyCount, 2, 'Expected periodic_voice_verify at 30m and 60m under 2m ticks');
  const profAt60 = mockDb.state.user_dong_phu_profiles.get(uid);
  assert.equal(profAt60.unclaimed_lt, 200);
  assert.equal(Math.round(profAt60.continuous_minutes), 60);

  // Fast-forward profile state to 420m (7h) at baseTs + 7h, reset troc_khi_pct = 10% so we cross 480m cleanly
  profAt60.continuous_minutes = 420;
  profAt60.unclaimed_lt = 1400;
  profAt60.troc_khi_pct = 10;
  profAt60.last_settled_at = new Date(baseTs + 420 * 60_000).toISOString();
  profAt60.troc_khi_updated_at = profAt60.last_settled_at;

  // Choose an interval [420m, 540m] where Linh Triều is not on dp_5_xich_diem at settle time
  const settleCrossMs = baseTs + 540 * 60_000;
  const expectedMult = getActiveLinhTrieuChamber(new Date(settleCrossMs)).chamberId === 'dp_5_xich_diem' ? 1.25 : 1.0;

  const leaveAt540 = await handleDongPhuVoiceEvent({
    userId: uid,
    eventType: 'leave',
    oldChannelId: '1581000000000000005',
    now: new Date(settleCrossMs),
  });
  assert.equal(leaveAt540.success, true);
  assert.equal(mockDb.state.user_dong_phu_profiles.get(uid).unclaimed_lt, 1400 + Math.floor(600 * expectedMult));
  assert.equal(Math.round(mockDb.state.user_dong_phu_profiles.get(uid).continuous_minutes), 540);
  assert.equal(mockDb.state.user_dong_phu_profiles.get(uid).active_chamber_id, null);

  // Rejoin SAME chamber after 12 minutes (<= 15m grace) -> preserves continuous_minutes = 540!
  const rejoin12m = await handleDongPhuVoiceEvent({
    userId: uid,
    eventType: 'join',
    channelId: '1581000000000000005',
    now: new Date(settleCrossMs + 12 * 60_000),
  });
  assert.equal(rejoin12m.success, true);
  assert.equal(Math.round(mockDb.state.user_dong_phu_profiles.get(uid).continuous_minutes), 540);

  // Leave again with troc_khi_pct = 60%, wait 90 minutes (1.5h > 15m grace):
  // - troc_khi_pct must decay by 1.5 * 20% = -30% -> 30%!
  // - continuous_minutes must reset to 0!
  mockDb.state.user_dong_phu_profiles.get(uid).troc_khi_pct = 60;
  mockDb.state.user_dong_phu_profiles.get(uid).last_settled_at = new Date(settleCrossMs + 12 * 60_000).toISOString();
  await handleDongPhuVoiceEvent({
    userId: uid,
    eventType: 'leave',
    oldChannelId: '1581000000000000005',
    now: new Date(settleCrossMs + 12 * 60_000),
  });

  const rejoin90m = await handleDongPhuVoiceEvent({
    userId: uid,
    eventType: 'join',
    channelId: '1581000000000000005',
    now: new Date(settleCrossMs + 102 * 60_000),
  });
  assert.equal(rejoin90m.success, true);
  assert.equal(mockDb.state.user_dong_phu_profiles.get(uid).continuous_minutes, 0);
  assert.ok(Math.abs(mockDb.state.user_dong_phu_profiles.get(uid).troc_khi_pct - 30) < 1e-6);
});

test('2. Resonance +37% free cap + +20% Overdrive (+57%) + x1.25 Linh Triều, Trọc Khí multipliers & 80m/120m specialty drop buffer caps', async (t) => {
  t.after(() => {
    __setSupabaseMockForDongPhu(undefined);
    registerAuLinhBonusProvider(null);
  });

  // Pick a timestamp and find the active Linh Triều chamber!
  const now0 = new Date('2026-12-09T02:00:00.000Z');
  const ltSlot = getActiveLinhTrieuChamber(now0);
  const targetCh = ltSlot.chamber; // Guaranteed Linh Triều active!
  const uid = '961000000000000002';

  // Seed 5 peers cultivating in the same chamber (+ 1 patrol + 1 observer who must NOT count; 5 peers * 3% = 15% -> capped at 12%)
  const peerProfiles = [];
  for (let i = 1; i <= 5; i += 1) {
    peerProfiles.push({
      user_id: `96100000000000010${i}`,
      active_chamber_id: targetCh.chamber_id,
      session_mode: 'cultivating',
      last_settled_at: now0.toISOString(),
      troc_khi_pct: 10,
      troc_khi_updated_at: now0.toISOString(),
    });
  }
  peerProfiles.push({
    user_id: '961000000000000198',
    active_chamber_id: targetCh.chamber_id,
    session_mode: 'patrol',
  });
  peerProfiles.push({
    user_id: SERVER_OWNER_USER_ID,
    active_chamber_id: targetCh.chamber_id,
    session_mode: 'observer',
  });

  const mockDb = createDongPhuMockDb({
    users: [{ user_id: uid, username: 'MaxResonance', linh_thach: 10000 }],
    user_pets: [{
      pet_id: 202,
      user_id: uid,
      pet_type: 'hon_don_chi_to_long',
      element: 'Hỗn Độn', // Wildcard element match -> +10% LT & x0.85 Trọc Khí
      is_active: true,
      is_evolved: true,
      is_hon_nguyen: true, // 720m capacity
      status: 'ready',
      discontent: 0,
    }],
    user_dong_phu_rentals: [{
      user_id: uid,
      chamber_id: targetCh.chamber_id,
      expires_at: new Date(now0.getTime() + 7 * 86400_000).toISOString(),
    }],
    user_dong_phu_profiles: [
      ...peerProfiles,
      {
        user_id: uid,
        active_chamber_id: targetCh.chamber_id,
        session_mode: 'cultivating',
        session_started_at: now0.toISOString(),
        last_settled_at: now0.toISOString(),
        troc_khi_updated_at: now0.toISOString(),
        continuous_minutes: 0,
        specialty_progress_minutes: 0,
        troc_khi_pct: 0,
        minigame_buff_until: new Date(now0.getTime() + 2 * 3600_000).toISOString(), // +10%
        overdrive_until: new Date(now0.getTime() + 3 * 3600_000).toISOString(),     // +20% LT & x1.25 Trọc Khí
        slow_aura_until: new Date(now0.getTime() + 4 * 3600_000).toISOString(),     // x0.70 Trọc Khí
        unclaimed_lt: 0,
        unclaimed_items_json: [],
      },
    ],
  });
  __setSupabaseMockForDongPhu(mockDb);

  // Register custom Ấu Linh provider returning 0.10 (above 0.05 cap) to verify freeResonance strictly caps at 0.37!
  // peer(0.12) + elem(0.10) + minigame(0.10) + auLinh(0.10) = 0.42 -> clamped to 0.37!
  // + overdrive(0.20) = 1.57; * Linh Triều(1.25) = 1.9625!
  registerAuLinhBonusProvider(() => 0.10);

  // Settle 90 minutes (1.5h) via leave event (exceeds 80m Linh Triều specialty drop threshold, < 120m normal threshold!)
  const now90 = new Date(now0.getTime() + 90 * 60_000);
  await handleDongPhuVoiceEvent({
    userId: uid,
    eventType: 'leave',
    oldChannelId: targetCh.chamber_id,
    now: now90,
  });

  const prof = mockDb.state.user_dong_phu_profiles.get(uid);
  const expectedBase90 = (90 * targetCh.rateFirst8h) / 60;
  const expectedLt90 = Math.floor(expectedBase90 * 1.57 * 1.25 + 1e-9);
  assert.equal(prof.unclaimed_lt, expectedLt90);

  // Trọc Khí accrual: (100 / 720) * 0.85 * 0.70 * 1.25 * 90
  const expectedTrocKhi90 = (100 / 720) * 0.85 * 0.70 * 1.25 * 90;
  assert.ok(Math.abs(prof.troc_khi_pct - expectedTrocKhi90) < 1e-4, `Expected troc_khi_pct=${expectedTrocKhi90}, got ${prof.troc_khi_pct}`);

  // Specialty drop triggered once at 80m (Linh Triều threshold), leaving 10m remainder!
  assert.ok(Array.isArray(prof.unclaimed_items_json) && prof.unclaimed_items_json.length === 1);
  assert.ok(Math.abs(prof.specialty_progress_minutes - 10) < 1e-4);
});

test('3. [Review Focus #2] Hard /explorer Pet separation: solo 180m fallback, Hub reminder & ZERO overflow discontent on exploring Pet', async (t) => {
  t.after(() => __setSupabaseMockForDongPhu(undefined));

  assert.equal(isPetAvailableForDongPhu(null), false);
  assert.equal(isPetAvailableForDongPhu({ pet_id: 1, status: 'exploring', discontent: 0 }), false);
  assert.equal(isPetAvailableForDongPhu({ pet_id: 1, status: 'injured', discontent: 0 }), false);
  assert.equal(isPetAvailableForDongPhu({ pet_id: 1, status: 'ready', discontent: 100 }), false);
  assert.equal(isPetAvailableForDongPhu({ pet_id: 1, status: 'ready', discontent: 99 }), true);

  const uidExploring = '961000000000000003';
  const uidAvailable = '961000000000000004';
  const now0 = new Date('2026-12-09T04:00:00.000Z');

  const mockDb = createDongPhuMockDb({
    users: [
      { user_id: uidExploring, username: 'ExplorerUser', linh_thach: 10000 },
      { user_id: uidAvailable, username: 'IdlePetUser', linh_thach: 10000 },
    ],
    user_pets: [
      {
        pet_id: 301,
        user_id: uidExploring,
        pet_type: 'hoa_linh_tieu_ho', // Mộc/Hỏa
        element: 'Mộc',
        is_active: true,
        status: 'exploring', // Currently in /explorer!
        discontent: 12,
      },
      {
        pet_id: 302,
        user_id: uidAvailable,
        pet_type: 'hoa_linh_tieu_ho',
        element: 'Kim',
        is_active: true,
        status: 'ready',
        discontent: 10,
      },
    ],
    user_dong_phu_rentals: [
      { user_id: uidExploring, chamber_id: 'dp_1_thanh_van', expires_at: new Date(now0.getTime() + 7 * 86400_000).toISOString() },
      { user_id: uidAvailable, chamber_id: 'dp_1_thanh_van', expires_at: new Date(now0.getTime() + 7 * 86400_000).toISOString() },
    ],
    user_dong_phu_profiles: [
      {
        user_id: uidExploring,
        active_chamber_id: 'dp_1_thanh_van',
        session_mode: 'cultivating',
        session_started_at: now0.toISOString(),
        last_settled_at: now0.toISOString(),
        troc_khi_updated_at: now0.toISOString(),
        troc_khi_pct: 0,
        unclaimed_lt: 1000,
      },
      {
        user_id: uidAvailable,
        active_chamber_id: 'dp_1_thanh_van',
        session_mode: 'cultivating',
        session_started_at: now0.toISOString(),
        last_settled_at: now0.toISOString(),
        troc_khi_updated_at: now0.toISOString(),
        troc_khi_pct: 90,
        unclaimed_lt: 1000,
      },
    ],
  });
  __setSupabaseMockForDongPhu(mockDb);

  // Check Hub for uidExploring: solo 180m capacity, 0% elem match, friendly /linhthu reminder
  const hubRes = await getDongPhuHub(uidExploring, { now: now0 });
  assert.equal(hubRes.success, true);
  assert.equal(hubRes.capacity_minutes, 180);
  assert.equal(hubRes.has_element_match, false);
  assert.match(hubRes.description, /\/linhthu/);
  assertEmbedGuardrails(hubRes.title, 'hub:exploring:title');
  assertEmbedGuardrails(hubRes.description, 'hub:exploring:description');

  // After 185 minutes (> 180m solo capacity!), both hit >= 100% Trọc Khí and get reconciled as inExpectedVoiceChannel = true
  const now185 = new Date(now0.getTime() + 185 * 60_000);
  const recExploring = await reconcileDongPhuVoiceState({
    userId: uidExploring,
    inExpectedVoiceChannel: true,
    now: now185,
  });
  assert.equal(recExploring.action, 'kicked_overflow');
  // CRITICAL Review Focus #2: exploring pet #301 MUST NOT receive +25 discontent!
  const exploringPetAfter = mockDb.state.user_pets.find((p) => p.pet_id === 301);
  assert.equal(exploringPetAfter.discontent, 12, 'Exploring pet must receive ZERO overflow discontent!');

  const recAvailable = await reconcileDongPhuVoiceState({
    userId: uidAvailable,
    inExpectedVoiceChannel: true,
    now: now185,
  });
  assert.equal(recAvailable.action, 'kicked_overflow');
  const availPetAfter = mockDb.state.user_pets.find((p) => p.pet_id === 302);
  assert.equal(availPetAfter.discontent, 35, 'Available active pet must receive +25 discontent (10 -> 35)');
});

test('4. [Review Focus #3] Ghost-session 404 closes cleanly with 0 penalty, Shield saves at 75%, and Unshielded Overflow burns 25% LT + 30m lockout', async (t) => {
  t.after(() => __setSupabaseMockForDongPhu(undefined));

  const uidGhost = '961000000000000010';
  const uidShield = '961000000000000011';
  const uidBurn = '961000000000000012';
  const t0 = new Date('2026-12-09T06:00:00.000Z');

  const mockDb = createDongPhuMockDb({
    users: [
      { user_id: uidGhost, username: 'GhostDaoHuu', linh_thach: 5000 },
      { user_id: uidShield, username: 'ShieldDaoHuu', linh_thach: 5000 },
      { user_id: uidBurn, username: 'BurnDaoHuu', linh_thach: 5000 },
    ],
    user_pets: [],
    user_dong_phu_rentals: [
      { user_id: uidGhost, chamber_id: 'dp_1_thanh_van', expires_at: new Date(t0.getTime() + 7 * 86400_000).toISOString() },
      { user_id: uidShield, chamber_id: 'dp_2_than_nong', expires_at: new Date(t0.getTime() + 7 * 86400_000).toISOString() },
      { user_id: uidBurn, chamber_id: 'dp_3_tu_tieu', expires_at: new Date(t0.getTime() + 7 * 86400_000).toISOString() },
    ],
    user_dong_phu_profiles: [
      {
        user_id: uidGhost,
        active_chamber_id: 'dp_1_thanh_van',
        active_channel_id: 'vc_1',
        session_mode: 'cultivating',
        session_started_at: t0.toISOString(),
        last_settled_at: t0.toISOString(),
        troc_khi_updated_at: t0.toISOString(),
        troc_khi_pct: 70,
        unclaimed_lt: 4000,
      },
      {
        user_id: uidShield,
        active_chamber_id: 'dp_2_than_nong',
        active_channel_id: 'vc_2',
        session_mode: 'cultivating',
        session_started_at: t0.toISOString(),
        last_settled_at: new Date(t0.getTime() + 290 * 60_000).toISOString(),
        troc_khi_updated_at: new Date(t0.getTime() + 290 * 60_000).toISOString(),
        troc_khi_pct: 96,
        meridian_shield_charges: 1,
        continuous_minutes: 120,
        unclaimed_lt: 2000,
      },
      {
        user_id: uidBurn,
        active_chamber_id: 'dp_3_tu_tieu',
        active_channel_id: 'vc_3',
        session_mode: 'cultivating',
        session_started_at: t0.toISOString(),
        last_settled_at: new Date(t0.getTime() + 290 * 60_000).toISOString(),
        troc_khi_updated_at: new Date(t0.getTime() + 290 * 60_000).toISOString(),
        troc_khi_pct: 96,
        meridian_shield_charges: 0,
        continuous_minutes: 120,
        unclaimed_lt: 2000,
      },
    ],
  });
  __setSupabaseMockForDongPhu(mockDb);

  // 5 hours after t0 (10 minutes after uidShield/uidBurn last_settled_at -> +5.55% Trọc Khí -> 101.55% >= 100%)
  const t5h = new Date(t0.getTime() + 300 * 60_000);
  const tickRes = await processDongPhuTick({ now: t5h });
  assert.equal(tickRes.success, true);
  assert.equal(tickRes.has_task, true);
  assert.equal(tickRes.tasks.length, 3);

  // Before reconcile, NO destructive 25% LT burn or debuff may have occurred!
  assert.equal(mockDb.state.user_dong_phu_profiles.get(uidGhost).unclaimed_lt >= 4000, true);
  assert.equal(mockDb.state.user_dong_phu_profiles.get(uidGhost).reflection_debuff_until, null);
  assert.equal(mockDb.state.user_dong_phu_profiles.get(uidBurn).reflection_debuff_until, null);

  // 4a. Ghost session 404 -> inExpectedVoiceChannel: false
  const ghostRec = await reconcileDongPhuVoiceState({
    userId: uidGhost,
    inExpectedVoiceChannel: false,
    actualChannelId: null,
    now: t5h,
  });
  assert.equal(ghostRec.success, true);
  assert.equal(ghostRec.action, 'ghost_closed');
  assert.equal(ghostRec.kick_voice, false);
  const ghostProf = mockDb.state.user_dong_phu_profiles.get(uidGhost);
  assert.equal(ghostProf.active_chamber_id, null);
  assert.equal(ghostProf.reflection_debuff_until, null);
  assert.equal(ghostProf.lockout_until, null);
  // Ghost user earned <= 30m of grace LT on top of 4000 (0 burn!)
  assert.ok(ghostProf.unclaimed_lt > 4000 && ghostProf.unclaimed_lt <= 4300, `Ghost LT=${ghostProf.unclaimed_lt}`);

  // 4b. Shielded user in voice -> shield_saved (troc_khi_pct = 75, shield 1 -> 0, keeps active_chamber_id)
  const shieldRec = await reconcileDongPhuVoiceState({
    userId: uidShield,
    inExpectedVoiceChannel: true,
    now: t5h,
  });
  assert.equal(shieldRec.success, true);
  assert.equal(shieldRec.action, 'shield_saved');
  assert.equal(shieldRec.kick_voice, false);
  assert.equal(shieldRec.send_dm, true);
  assertEmbedGuardrails(shieldRec.dm_title, 'shieldRec:dm_title');
  assertEmbedGuardrails(shieldRec.dm_description, 'shieldRec:dm_description');
  const shieldProf = mockDb.state.user_dong_phu_profiles.get(uidShield);
  assert.equal(shieldProf.meridian_shield_charges, 0);
  assert.equal(shieldProf.troc_khi_pct, 75);
  assert.equal(shieldProf.active_chamber_id, 'dp_2_than_nong');
  assert.ok(shieldProf.unclaimed_lt > 2000);

  // 4c. Unshielded user in voice -> kicked_overflow (25% burn, -15% Luck 2h, 30m lockout, troc_khi_pct = 40)
  const burnRec = await reconcileDongPhuVoiceState({
    userId: uidBurn,
    inExpectedVoiceChannel: true,
    now: t5h,
  });
  assert.equal(burnRec.success, true);
  assert.equal(burnRec.action, 'kicked_overflow');
  assert.equal(burnRec.kick_voice, true);
  assert.equal(burnRec.send_dm, true);
  assertEmbedGuardrails(burnRec.dm_title, 'burnRec:dm_title');
  assertEmbedGuardrails(burnRec.dm_description, 'burnRec:dm_description');
  const burnProf = mockDb.state.user_dong_phu_profiles.get(uidBurn);
  assert.equal(burnProf.active_chamber_id, null);
  assert.equal(burnProf.troc_khi_pct, 40);
  assert.equal(burnProf.continuous_minutes, 0);
  assert.equal(Date.parse(burnProf.reflection_debuff_until), t5h.getTime() + 2 * 3600_000);
  assert.equal(Date.parse(burnProf.lockout_until), t5h.getTime() + 30 * 60_000);
  // Clamped ~7.2m earned at 420 LT/h (~50 LT -> ~2050) then 75% retained (~1537 LT)
  assert.ok(burnProf.unclaimed_lt >= 1500 && burnProf.unclaimed_lt < 1600, `Expected ~75% retained, got ${burnProf.unclaimed_lt}`);

  // Trying to rejoin 10m later (still locked out) -> denied_lockout + kick_voice: true
  const lockedJoin = await handleDongPhuVoiceEvent({
    userId: uidBurn,
    eventType: 'join',
    channelId: 'dp_3_tu_tieu',
    now: new Date(t5h.getTime() + 10 * 60_000),
  });
  assert.equal(lockedJoin.success, false);
  assert.equal(lockedJoin.error, 'CHAMBER_LOCKOUT');
  assert.equal(lockedJoin.kick_voice, true);
});

test('5. Sovereign Fuyumi (757091869183311872), Server Owner (511187329889861651) & Staff Patrol (pos >= 124) exemptions', async (t) => {
  t.after(() => __setSupabaseMockForDongPhu(undefined));

  const staffUid = '961000000000000020';
  const juniorModUid = '961000000000000021'; // Tiểu Băng Hồ pos=123 (< 124)
  const renterUid = '961000000000000022';
  const now0 = new Date('2026-12-09T08:00:00.000Z');

  const mockDb = createDongPhuMockDb({
    users: [
      { user_id: FUYUMI_USER_ID, username: 'Fuyumi', linh_thach: 100000 },
      { user_id: SERVER_OWNER_USER_ID, username: 'ServerOwner', linh_thach: 50000 },
      { user_id: staffUid, username: 'ChapPhapStaff', linh_thach: 50000 },
      { user_id: juniorModUid, username: 'TieuBangHo', linh_thach: 50000 },
      { user_id: renterUid, username: 'NormalRenter', linh_thach: 50000 },
    ],
    user_dong_phu_rentals: [
      { user_id: renterUid, chamber_id: 'dp_1_thanh_van', expires_at: new Date(now0.getTime() + 7 * 86400_000).toISOString() },
      { user_id: SERVER_OWNER_USER_ID, chamber_id: 'dp_2_than_nong', expires_at: new Date(now0.getTime() + 7 * 86400_000).toISOString() },
    ],
  });
  __setSupabaseMockForDongPhu(mockDb);

  // 5a. Fuyumi owns 8/8 chambers complimentary (0 LT rent) & auto-purifies 100% Trọc Khí to 0 seamlessly!
  const fuyumiRent = await rentDongPhu(FUYUMI_USER_ID, 'dp_8_thai_hu', 2, { now: now0 });
  assert.equal(fuyumiRent.success, true);
  assert.equal(fuyumiRent.cost_lt, 0);
  assert.equal(mockDb.state.users.get(FUYUMI_USER_ID).linh_thach, 100000);

  const fuyumiJoin = await handleDongPhuVoiceEvent({
    userId: FUYUMI_USER_ID,
    eventType: 'join',
    channelId: 'dp_8_thai_hu',
    now: now0,
  });
  assert.equal(fuyumiJoin.success, true);
  assert.equal(fuyumiJoin.session_mode, 'cultivating');

  // After 10 hours (would exceed 180m solo capacity 3x over), Fuyumi earns full 10h LT and troc_khi_pct auto-purifies to 0!
  const tickFuyumi = await processDongPhuTick({ now: new Date(now0.getTime() + 600 * 60_000) });
  assert.equal(tickFuyumi.tasks.some((tk) => tk.user_id === FUYUMI_USER_ID), false);
  const fuyumiProf = mockDb.state.user_dong_phu_profiles.get(FUYUMI_USER_ID);
  assert.equal(fuyumiProf.troc_khi_pct, 0);
  assert.ok(fuyumiProf.unclaimed_lt >= 2400); // 8h*200 + 2h*400 = 2400 base

  // 5b. Server Owner (511187329889861651):
  // Entering unrented dp_1_thanh_van -> observer mode, kick_voice: false, 0 peer bonus contribution
  const ownerObs = await handleDongPhuVoiceEvent({
    userId: SERVER_OWNER_USER_ID,
    eventType: 'join',
    channelId: 'dp_1_thanh_van',
    now: now0,
  });
  assert.equal(ownerObs.success, true);
  assert.equal(ownerObs.session_mode, 'observer');
  assert.equal(ownerObs.kick_voice, false);

  // Entering rented dp_2_than_nong and hitting 100% overflow -> active_chamber_id = null, kick_voice MUST STILL BE FALSE!
  await handleDongPhuVoiceEvent({
    userId: SERVER_OWNER_USER_ID,
    eventType: 'join',
    channelId: 'dp_2_than_nong',
    now: now0,
  });
  const ownerOverflow = await reconcileDongPhuVoiceState({
    userId: SERVER_OWNER_USER_ID,
    inExpectedVoiceChannel: true,
    now: new Date(now0.getTime() + 240 * 60_000),
  });
  assert.equal(ownerOverflow.action, 'kicked_overflow');
  assert.equal(ownerOverflow.kick_voice, false, 'Discord 403 guard: kick_voice must NEVER be true for Server Owner');
  assert.equal(mockDb.state.user_dong_phu_profiles.get(SERVER_OWNER_USER_ID).active_chamber_id, null);

  // 5c. Staff Patrol (pos >= 124) in unrented dp_1_thanh_van -> patrol mode, 0 LT, 0 peer resonance
  assert.equal(STAFF_PATROL_ROLE_IDS.includes('1027173664069795921'), true);
  const staffJoin = await handleDongPhuVoiceEvent({
    userId: staffUid,
    eventType: 'join',
    channelId: 'dp_1_thanh_van',
    userRoleIds: ['1264915703438381099'], // Chấp Pháp Linh Hồ pos=124
    now: now0,
  });
  assert.equal(staffJoin.success, true);
  assert.equal(staffJoin.session_mode, 'patrol');
  assert.equal(staffJoin.kick_voice, false);

  // Renter joins dp_1_thanh_van alongside Staff Patrol -> peer_count must be 0 (patrol excluded!)
  await handleDongPhuVoiceEvent({
    userId: renterUid,
    eventType: 'join',
    channelId: 'dp_1_thanh_van',
    now: now0,
  });
  const renterHub = await getDongPhuHub(renterUid, { now: now0 });
  assert.equal(renterHub.peer_count, 0);

  // Tiểu Băng Hồ (1467018309059870812, pos=123 < 124) without rental -> denied_unrented + kick_voice: true
  const juniorJoin = await handleDongPhuVoiceEvent({
    userId: juniorModUid,
    eventType: 'join',
    channelId: 'dp_1_thanh_van',
    userRoleIds: ['1467018309059870812'],
    now: now0,
  });
  assert.equal(juniorJoin.success, false);
  assert.equal(juniorJoin.error, 'CHAMBER_NOT_RENTED');
  assert.equal(juniorJoin.kick_voice, true);

  // Staff member who DOES rent dp_3_tu_tieu cultivates normally as 'cultivating' (not 'patrol')
  await rentDongPhu(staffUid, 'dp_3_tu_tieu', 1, { now: now0 });
  const staffRentedJoin = await handleDongPhuVoiceEvent({
    userId: staffUid,
    eventType: 'join',
    channelId: 'dp_3_tu_tieu',
    userRoleIds: ['1027173664069795921'],
    now: now0,
  });
  assert.equal(staffRentedJoin.success, true);
  assert.equal(staffRentedJoin.session_mode, 'cultivating');
});

test('6. Rentals (18k LT, 28d cap), Switch (3k LT), Harvest (max_stack overflow kept), Truyền Công limits & Minigame Vent', async (t) => {
  t.after(() => __setSupabaseMockForDongPhu(undefined));

  const uidA = '961000000000000030';
  const uidB = '961000000000000031';
  const now0 = new Date('2026-12-09T10:00:00.000Z');

  const mockDb = createDongPhuMockDb({
    users: [
      { user_id: uidA, username: 'DaoHuuA', linh_thach: 200000 },
      { user_id: uidB, username: 'DaoHuuB', linh_thach: 200000 },
    ],
    user_pets: [
      { pet_id: 601, user_id: uidA, pet_type: 'hoa_linh_tieu_ho', is_active: true, status: 'ready', affection_points: 20 },
    ],
    user_inventory: [
      // tower_reset_card has max_stack: 15 -> already holding 14!
      { user_id: uidA, item_id: 'tower_reset_card', item_category: 'consumable', quantity: 14 },
    ],
  });
  __setSupabaseMockForDongPhu(mockDb);

  // 6a. Rent 2 weeks (36,000 LT) + 2 weeks (36,000 LT) = 28 days; 5th week -> RENT_CAP_EXCEEDED
  const r1 = await rentDongPhu(uidA, 'dp_1_thanh_van', 2, { now: now0 });
  assert.equal(r1.success, true);
  assert.equal(r1.cost_lt, 36000);
  const r2 = await rentDongPhu(uidA, 'dp_1_thanh_van', 2, { now: now0 });
  assert.equal(r2.success, true);
  const capRes = await rentDongPhu(uidA, 'dp_1_thanh_van', 1, { now: now0 });
  assert.equal(capRes.success, false);
  assert.equal(capRes.error, 'RENT_CAP_EXCEEDED');
  assert.equal(mockDb.state.users.get(uidA).linh_thach, 200000 - 72000);

  const origExpiresAt = mockDb.state.user_dong_phu_rentals.get(`${uidA}:dp_1_thanh_van`).expires_at;

  // 6b. Switch dp_1_thanh_van -> dp_6_huyen_bang (3,000 LT) while actively cultivating in dp_1_thanh_van
  await handleDongPhuVoiceEvent({ userId: uidA, eventType: 'join', channelId: 'dp_1_thanh_van', now: now0 });
  const swTime = new Date(now0.getTime() + 60 * 60_000);
  const swRes = await switchDongPhuRental(uidA, 'dp_1_thanh_van', 'dp_6_huyen_bang', { now: swTime });
  assert.equal(swRes.success, true);
  assert.equal(swRes.fee_lt, 3000);
  assert.equal(mockDb.state.user_dong_phu_rentals.has(`${uidA}:dp_1_thanh_van`), false);
  assert.equal(mockDb.state.user_dong_phu_rentals.get(`${uidA}:dp_6_huyen_bang`)?.expires_at, origExpiresAt);
  assert.equal(mockDb.state.user_dong_phu_profiles.get(uidA).active_chamber_id, null);
  assert.ok(mockDb.state.user_dong_phu_profiles.get(uidA).unclaimed_lt >= 420);

  // 6c. Harvest with max_stack overflow preservation (14 + 3 tower_reset_card -> grants 1 to hit 15, keeps 2 buffered!)
  const profA = mockDb.state.user_dong_phu_profiles.get(uidA);
  profA.unclaimed_lt = 1500;
  profA.unclaimed_items_json = [
    { item_id: 'tower_reset_card', qty: 3 },
    { item_id: 'enchant_stone', qty: 2 },
  ];
  const balBeforeHarvest = mockDb.state.users.get(uidA).linh_thach;
  const harvRes = await harvestDongPhu(uidA, { now: swTime });
  assert.equal(harvRes.success, true);
  assert.equal(harvRes.harvested_lt, 1500);
  assert.equal(mockDb.state.users.get(uidA).linh_thach, balBeforeHarvest + 1500);
  assert.equal(mockDb.state.user_inventory.get(`${uidA}:tower_reset_card`)?.quantity, 15);
  assert.equal(mockDb.state.user_inventory.get(`${uidA}:enchant_stone`)?.quantity, 2);
  assert.deepEqual(mockDb.state.user_dong_phu_profiles.get(uidA).unclaimed_items_json, [
    { item_id: 'tower_reset_card', qty: 2 },
  ]);

  // 6d. Truyền Công (assistPeerTruyenCong): both cultivating in dp_6_huyen_bang
  await rentDongPhu(uidB, 'dp_6_huyen_bang', 1, { now: swTime });
  await handleDongPhuVoiceEvent({ userId: uidA, eventType: 'join', channelId: 'dp_6_huyen_bang', now: swTime });
  await handleDongPhuVoiceEvent({ userId: uidB, eventType: 'join', channelId: 'dp_6_huyen_bang', now: swTime });
  mockDb.state.user_dong_phu_profiles.get(uidB).troc_khi_pct = 40;

  const balBeforeAssist = mockDb.state.users.get(uidA).linh_thach;
  const assistOk = await assistPeerTruyenCong(uidA, uidB, { now: swTime });
  assert.equal(assistOk.success, true);
  assert.equal(mockDb.state.user_dong_phu_profiles.get(uidB).troc_khi_pct, 30);
  assert.equal(mockDb.state.users.get(uidA).linh_thach, balBeforeAssist + 80);
  assert.equal(mockDb.state.user_pets.find((p) => p.pet_id === 601).affection_points, 35); // 20 + 15

  // Cooldown 60m check
  const assistCd = await assistPeerTruyenCong(uidA, uidB, { now: new Date(swTime.getTime() + 10 * 60_000) });
  assert.equal(assistCd.success, false);
  assert.equal(assistCd.error, 'ASSIST_COOLDOWN');

  // Target settled Trọc Khí < 15% check (at t = swTime + 65m with settled troc_khi_pct = 12%)
  const t65 = new Date(swTime.getTime() + 65 * 60_000);
  mockDb.state.user_dong_phu_profiles.get(uidB).troc_khi_pct = 12;
  mockDb.state.user_dong_phu_profiles.get(uidB).last_settled_at = t65.toISOString();
  mockDb.state.user_dong_phu_profiles.get(uidB).troc_khi_updated_at = t65.toISOString();
  const assistLow = await assistPeerTruyenCong(uidA, uidB, { now: t65 });
  assert.equal(assistLow.success, false);
  assert.equal(assistLow.error, 'TARGET_TROC_KHI_TOO_LOW');

  // Cross-day UTC+7 reset bug guard: if uidA had assist_received_today = 3 on yesterday and gives an assist today,
  // uidA's assist_received_today must reset to 0 so uidA can still receive assists today!
  const nextDay = new Date(swTime.getTime() + 24 * 3600_000);
  mockDb.state.user_dong_phu_profiles.get(uidA).assist_date_vn = '2026-12-09';
  mockDb.state.user_dong_phu_profiles.get(uidA).assist_given_today = 5;
  mockDb.state.user_dong_phu_profiles.get(uidA).assist_received_today = 3;
  mockDb.state.user_dong_phu_profiles.get(uidA).troc_khi_pct = 30;
  mockDb.state.user_dong_phu_profiles.get(uidA).last_settled_at = nextDay.toISOString();
  mockDb.state.user_dong_phu_profiles.get(uidB).troc_khi_pct = 35;
  mockDb.state.user_dong_phu_profiles.get(uidB).last_settled_at = nextDay.toISOString();

  const giveNextDay = await assistPeerTruyenCong(uidA, uidB, { now: nextDay });
  assert.equal(giveNextDay.success, true);
  assert.equal(mockDb.state.user_dong_phu_profiles.get(uidA).assist_given_today, 1);
  assert.equal(mockDb.state.user_dong_phu_profiles.get(uidA).assist_received_today, 0);
  const recvNextDay = await assistPeerTruyenCong(uidB, uidA, { now: nextDay });
  assert.equal(recvNextDay.success, true);

  // 6e. ventTrocKhiFromMinigame (-18% Trọc Khí, +2h buff capped at +6h)
  mockDb.state.user_dong_phu_profiles.get(uidA).troc_khi_pct = 50;
  mockDb.state.user_dong_phu_profiles.get(uidA).last_settled_at = swTime.toISOString();
  for (let k = 0; k < 4; k += 1) {
    await ventTrocKhiFromMinigame(uidA, { now: swTime });
  }
  const afterVent = mockDb.state.user_dong_phu_profiles.get(uidA);
  assert.equal(afterVent.troc_khi_pct, 0); // 50 - 72 -> clamped 0
  assert.equal(Date.parse(afterVent.minigame_buff_until) - swTime.getTime(), 6 * 3600_000); // capped at 6h
});

test('7. Phản Phệ -15% Luck hook, /use 6 potions, /info & /wiki lookups, and /api/dongphu/* ?bg=1 HTTP 200 contract', async (t) => {
  const uid = '961000000000000040';
  const unackedUid = '961000000000000041';
  const now0 = new Date('2026-12-09T12:00:00.000Z');

  const mockDb = createDongPhuMockDb({
    users: [
      { user_id: uid, username: 'PotionMaster', linh_thach: 100000, last_seen_update_version: '99.9' },
      { user_id: unackedUid, username: 'NewbieUnacked', linh_thach: 50000, last_seen_update_version: '2.4' },
    ],
    user_inventory: [
      { user_id: uid, item_id: 'potion_dp_calm_minor', quantity: 2 },
      { user_id: uid, item_id: 'potion_dp_calm_major', quantity: 2 },
      { user_id: uid, item_id: 'potion_dp_nirvana', quantity: 2 },
      { user_id: uid, item_id: 'potion_dp_slow_aura', quantity: 5 },
      { user_id: uid, item_id: 'potion_dp_meridian_shield', quantity: 3 },
      { user_id: uid, item_id: 'potion_dp_overdrive', quantity: 5 },
    ],
    user_dong_phu_profiles: [{
      user_id: uid,
      troc_khi_pct: 90,
      troc_khi_updated_at: now0.toISOString(),
      reflection_debuff_until: new Date(now0.getTime() + 2 * 3600_000).toISOString(),
      lockout_until: new Date(now0.getTime() + 30 * 60_000).toISOString(),
      meridian_shield_charges: 0,
    }],
  });

  __setSupabaseMockForDongPhu(mockDb);
  __setSupabaseMockForUse(mockDb);
  __setLuckTestStore({
    [uid]: {
      linh_thach: 100000,
      potion: { potion_id: 'potion_luck_major', luck_bonus_pct: 25, remaining_charges: 10 },
    },
  });
  __resetUpdateGateTestStore({
    [uid]: { linh_thach: 100000, last_seen_update_version: '99.9' },
    [unackedUid]: { linh_thach: 50000, last_seen_update_version: null },
  });
  markUserAckedInCache(uid, '99.9');

  const server = app.listen(0);
  t.after(() => {
    server.close();
    __setSupabaseMockForDongPhu(undefined);
    __setSupabaseMockForUse(undefined);
    __setLuckTestStore(null);
    __resetUpdateGateTestStore(null);
    clearUpdateGateCache();
  });

  // 7a. Live -15% Phản Phệ Luck hook in getEffectiveLuckAndFortune
  const luckDuringDebuff = await getEffectiveLuckAndFortune(uid, now0);
  assert.equal(luckDuringDebuff.dongPhuReflectionActive, true);
  assert.equal(luckDuringDebuff.dongPhuReflectionPenaltyPct, 15);
  const luckSummaryText = formatLuckSummaryLines(luckDuringDebuff);
  assertEmbedGuardrails(luckSummaryText, 'luckSummary:duringDebuff');

  // 7b. All 6 potion_dp_* in USABLE_ITEM_IDS & getUseHub & useConsumableItem
  for (const p of DONG_PHU_POTIONS) {
    assert.equal(USABLE_ITEM_IDS.has(p.item_id), true, `USABLE_ITEM_IDS missing ${p.item_id}`);
  }
  const useHub = await getUseHub(uid);
  assert.equal(useHub.success, true);
  assert.equal(useHub.items.length, 6);

  // Calm minor (-25%: 90 -> 65) & Calm major (-55%: 65 -> 10)
  const pMinor = await useConsumableItem(uid, { itemId: 'potion_dp_calm_minor' }, { now: now0 });
  assert.equal(pMinor.success, true);
  assert.equal(mockDb.state.user_dong_phu_profiles.get(uid).troc_khi_pct, 65);

  const pMajor = await useConsumableItem(uid, { itemId: 'potion_dp_calm_major' }, { now: now0 });
  assert.equal(pMajor.success, true);
  assert.equal(mockDb.state.user_dong_phu_profiles.get(uid).troc_khi_pct, 10);

  // Nirvana (-100%: 10 -> 0, clears reflection_debuff_until & lockout_until!)
  const pNirvana = await useConsumableItem(uid, { itemId: 'potion_dp_nirvana' }, { now: now0 });
  assert.equal(pNirvana.success, true);
  assert.equal(mockDb.state.user_dong_phu_profiles.get(uid).troc_khi_pct, 0);
  assert.equal(mockDb.state.user_dong_phu_profiles.get(uid).reflection_debuff_until, null);
  assert.equal(mockDb.state.user_dong_phu_profiles.get(uid).lockout_until, null);

  // Verify Luck penalty is immediately cleared!
  const luckAfterNirvana = await getEffectiveLuckAndFortune(uid, now0);
  assert.equal(luckAfterNirvana.dongPhuReflectionActive, false);
  assert.equal(luckAfterNirvana.dongPhuReflectionPenaltyPct, 0);
  assert.equal(luckAfterNirvana.totalLuckPct, luckDuringDebuff.totalLuckPct + 15);

  // Meridian shield: 1st succeeds (qty 3 -> 2, charges = 1); 2nd rejects SHIELD_ALREADY_ACTIVE BEFORE consuming (qty stays 2!)
  const pShield1 = await useConsumableItem(uid, { itemId: 'potion_dp_meridian_shield' }, { now: now0 });
  assert.equal(pShield1.success, true);
  assert.equal(mockDb.state.user_dong_phu_profiles.get(uid).meridian_shield_charges, 1);
  assert.equal(mockDb.state.user_inventory.get(`${uid}:potion_dp_meridian_shield`).quantity, 2);

  const pShield2 = await useConsumableItem(uid, { itemId: 'potion_dp_meridian_shield' }, { now: now0 });
  assert.equal(pShield2.success, false);
  assert.equal(pShield2.error, 'SHIELD_ALREADY_ACTIVE');
  assert.equal(mockDb.state.user_inventory.get(`${uid}:potion_dp_meridian_shield`).quantity, 2);

  // Slow aura (+4h max 12h) & Overdrive (+3h max 9h)
  for (let i = 0; i < 4; i += 1) {
    const rSlow = await useDongPhuPotion(uid, 'potion_dp_slow_aura', { now: now0 });
    assert.equal(rSlow.success, true);
    const rOver = await useDongPhuPotion(uid, 'potion_dp_overdrive', { now: now0 });
    assert.equal(rOver.success, true);
  }
  assert.equal(Date.parse(mockDb.state.user_dong_phu_profiles.get(uid).slow_aura_until) - now0.getTime(), 12 * 3600_000);
  assert.equal(Date.parse(mockDb.state.user_dong_phu_profiles.get(uid).overdrive_until) - now0.getTime(), 9 * 3600_000);

  // 7c. /info & /wiki support for dp_1_thanh_van..dp_8_thai_hu and potion_dp_*
  for (const ch of DONG_PHU_CHAMBERS) {
    const infoRes = lookupInfo(ch.chamber_id);
    assert.equal(infoRes.success, true, `lookupInfo(${ch.chamber_id}) failed`);
    assertEmbedGuardrails(infoRes.title, `info:${ch.chamber_id}:title`);
    assertEmbedGuardrails(infoRes.description, `info:${ch.chamber_id}:desc`);

    const wikiDetail = getWikiDongPhuDetail(ch.chamber_id);
    assert.equal(wikiDetail.success, true);
    assertEmbedGuardrails(wikiDetail.embed.title, `wiki:${ch.chamber_id}:title`);
    assertEmbedGuardrails(wikiDetail.embed.description, `wiki:${ch.chamber_id}:desc`);
  }
  for (const pot of DONG_PHU_POTIONS) {
    const infoRes = lookupInfo(pot.item_id);
    assert.equal(infoRes.success, true, `lookupInfo(${pot.item_id}) failed`);
    assertEmbedGuardrails(infoRes.title, `info:${pot.item_id}:title`);
    assertEmbedGuardrails(infoRes.description, `info:${pot.item_id}:desc`);

    const wikiDetail = getWikiDongPhuDetail(pot.item_id);
    assert.equal(wikiDetail.success, true);
    assertEmbedGuardrails(wikiDetail.embed.title, `wiki:${pot.item_id}:title`);
    assertEmbedGuardrails(wikiDetail.embed.description, `wiki:${pot.item_id}:desc`);
  }
  assert.equal(getWikiData('dongphu').success, true);
  assert.equal(getWikiCatalogSummary().dong_phu.chambers.length, 8);
  assert.equal(getWikiCatalogSummary().dong_phu.potions.length, 6);

  // 7d. Express HTTP /api/dongphu/* routes: UpdateGate wiring + ?bg=1 HTTP 200 contract
  const gateCheck = await checkUpdateGate(unackedUid, { supabase: mockDb });
  assert.equal(gateCheck.blocked, true);
  assert.equal(String(gateCheck.payload.needs_update_ack), 'true');

  // Verify requireUpdateAck middleware attachment on all 6 interactive routes & absence on background routes
  const routerStack = app._router?.stack || app.router?.stack || [];
  const getRouteMiddlewares = (routePath) => {
    const layer = routerStack.find((l) => l?.route?.path === routePath);
    assert.ok(layer, `Missing Express route ${routePath}`);
    return (layer.route.stack || []).map((s) => s.name);
  };
  for (const interactivePath of [
    '/api/dongphu/hub/:userId',
    '/api/dongphu/rent',
    '/api/dongphu/switch',
    '/api/dongphu/harvest',
    '/api/dongphu/use-potion',
    '/api/dongphu/assist',
  ]) {
    assert.equal(
      getRouteMiddlewares(interactivePath).includes('requireUpdateAck'),
      true,
      `${interactivePath} must enforce requireUpdateAck`,
    );
  }
  for (const bgPath of [
    '/api/dongphu/voice-event',
    '/api/dongphu/tick',
    '/api/dongphu/reconcile',
  ]) {
    assert.equal(
      getRouteMiddlewares(bgPath).includes('requireUpdateAck'),
      false,
      `${bgPath} background route must NOT be blocked by requireUpdateAck`,
    );
  }

  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  const apiHeaders = {
    'content-type': 'application/json',
    ...(process.env.BACKEND_API_KEY ? { 'x-api-key': process.env.BACKEND_API_KEY } : {}),
  };

  // Catalog route
  const catResp = await fetch(`${baseUrl}/api/dongphu/catalog`);
  assert.equal(catResp.status, 200);
  const catJson = await catResp.json();
  assert.equal(catJson.success, true);
  assert.equal(catJson.chambers.length, 8);

  // Background voice-event route
  const bgVoiceResp = await fetch(`${baseUrl}/api/dongphu/voice-event?bg=1`, {
    method: 'POST',
    headers: apiHeaders,
    body: JSON.stringify({ userId: unackedUid, eventType: 'leave', oldChannelId: 'non_dp_vc' }),
  });
  assert.equal(bgVoiceResp.status, 200);
  const bgVoiceJson = await bgVoiceResp.json();
  assert.equal(bgVoiceJson.success, true);
  assert.notEqual(String(bgVoiceJson.needs_update_ack), 'true');

  // Acked user hub succeeds cleanly
  const hubResp = await fetch(`${baseUrl}/api/dongphu/hub/${uid}?bg=1`);
  assert.equal(hubResp.status, 200);
  const hubJson = await hubResp.json();
  assert.equal(hubJson.success, true);
  assertEmbedGuardrails(hubJson.title, 'http:hub:title');
  assertEmbedGuardrails(hubJson.description, 'http:hub:desc');

  // Business error WITH ?bg=1 returns HTTP 200 (SHIELD_ALREADY_ACTIVE)
  const errBgResp = await fetch(`${baseUrl}/api/dongphu/use-potion?bg=1`, {
    method: 'POST',
    headers: apiHeaders,
    body: JSON.stringify({ userId: uid, itemId: 'potion_dp_meridian_shield' }),
  });
  assert.equal(errBgResp.status, 200);
  const errBgJson = await errBgResp.json();
  assert.equal(errBgJson.success, false);
  assert.equal(errBgJson.error, 'SHIELD_ALREADY_ACTIVE');
  assertEmbedGuardrails(errBgJson.title, 'http:errBg:title');
  assertEmbedGuardrails(errBgJson.description, 'http:errBg:desc');

  // Business error WITHOUT ?bg=1 returns 409
  const errRawResp = await fetch(`${baseUrl}/api/dongphu/use-potion`, {
    method: 'POST',
    headers: apiHeaders,
    body: JSON.stringify({ userId: uid, itemId: 'potion_dp_meridian_shield' }),
  });
  assert.equal(errRawResp.status, 409);
});

test('8. [Fix Round 1] 2m ticks emit periodic_voice_verify at 30m capping ghost LT <= 30m, and harvestDongPhu zeroes profile BEFORE crediting LT/items with rollback', async (t) => {
  t.after(() => __setSupabaseMockForDongPhu(undefined));

  // 8a. 2-minute tick ghost-session verification at 30m (Critical finding #1)
  const ghostUid = '961000000000000081';
  let baseTs = Date.UTC(2026, 11, 9, 0, 0, 0);
  while (getActiveLinhTrieuChamber(new Date(baseTs)).chamberId === 'dp_5_xich_diem') {
    baseTs += 4 * 3600_000;
  }

  const mockDb = createDongPhuMockDb({
    users: [{ user_id: ghostUid, username: 'Ghost2mTick', linh_thach: 10000 }],
    user_pets: [{
      pet_id: 801,
      user_id: ghostUid,
      pet_type: 'bach_kim_ho_tu',
      element: 'Kim',
      is_active: true,
      is_evolved: true,
      is_hon_nguyen: true, // 720m capacity so Trọc Khí stays well below 100% at 30m–60m
      status: 'ready',
      discontent: 0,
    }],
    user_dong_phu_rentals: [{
      user_id: ghostUid,
      chamber_id: 'dp_5_xich_diem', // 200 LT/h in first 8h -> 30m = exact 100 LT
      expires_at: new Date(baseTs + 7 * 86400_000).toISOString(),
    }],
  });
  __setSupabaseMockForDongPhu(mockDb);

  // User joins voice at t=0, then Discord drops voiceChannelLeave
  const joinRes = await handleDongPhuVoiceEvent({
    userId: ghostUid,
    eventType: 'join',
    channelId: 'dp_5_xich_diem',
    now: new Date(baseTs),
  });
  assert.equal(joinRes.success, true);

  // Ticks 1..14 (2m..28m): < 30m since last voice verification -> no task yet
  for (let step = 1; step <= 14; step += 1) {
    const tickRes = await processDongPhuTick({ now: new Date(baseTs + step * 2 * 60_000) });
    assert.equal(tickRes.has_task, false, `Unexpected task at ${step * 2}m`);
  }

  // Tick 15 (30m): MUST emit periodic_voice_verify!
  const tick30 = await processDongPhuTick({ now: new Date(baseTs + 30 * 60_000) });
  assert.equal(tick30.has_task, true, '30m tick must emit periodic_voice_verify task');
  assert.equal(tick30.tasks[0]?.user_id, ghostUid);
  assert.equal(tick30.tasks[0]?.reason, 'periodic_voice_verify');

  // Even if 7 more ticks (32m..44m) + Hub poll run before BotGhost calls /reconcile, unverified LT must stop accruing!
  for (let step = 16; step <= 22; step += 1) {
    const lateTick = await processDongPhuTick({ now: new Date(baseTs + step * 2 * 60_000) });
    assert.equal(lateTick.has_task, true);
  }
  await getDongPhuHub(ghostUid, { now: new Date(baseTs + 44 * 60_000) });

  // Reconcile with 404 (inExpectedVoiceChannel: false) at t=44m -> closes cleanly with <= 30m LT (<= 100 LT) and 0 penalty
  const recGhost = await reconcileDongPhuVoiceState({
    userId: ghostUid,
    inExpectedVoiceChannel: false,
    actualChannelId: null,
    now: new Date(baseTs + 44 * 60_000),
  });
  assert.equal(recGhost.success, true);
  assert.equal(recGhost.action, 'ghost_closed');
  assert.equal(recGhost.kick_voice, false);
  assert.equal(recGhost.burned_lt, 0);

  const ghostProf = mockDb.state.user_dong_phu_profiles.get(ghostUid);
  assert.equal(ghostProf.active_chamber_id, null);
  assert.equal(ghostProf.reflection_debuff_until, null);
  assert.equal(ghostProf.lockout_until, null);
  assert.ok(
    ghostProf.unclaimed_lt <= 100,
    `Ghost session under 2m ticks must accrue <= 30m LT (<= 100 LT), got ${ghostProf.unclaimed_lt}`,
  );
  assert.ok(ghostProf.continuous_minutes <= 30 + 1e-6);

  // 8b. harvestDongPhu zero-before-credit order & failure safety (Important finding #2)
  const harvUid = '961000000000000082';
  const harvDb = createDongPhuMockDb({
    users: [{ user_id: harvUid, username: 'SafeHarvester', linh_thach: 1000 }],
    user_dong_phu_profiles: [{
      user_id: harvUid,
      unclaimed_lt: 2500,
      unclaimed_items_json: [{ item_id: 'enchant_stone', qty: 3 }],
      total_harvested_lt: 500,
      troc_khi_pct: 0,
      troc_khi_updated_at: new Date(baseTs).toISOString(),
    }],
  });
  __setSupabaseMockForDongPhu(harvDb);

  const origFrom = harvDb.from.bind(harvDb);
  const origRpc = harvDb.rpc.bind(harvDb);

  // Case 1: Transient DB error when zeroing user_dong_phu_profiles -> fail-closed BEFORE crediting LT or items!
  let failProfileSave = true;
  harvDb.from = (table) => {
    const b = origFrom(table);
    if (table === 'user_dong_phu_profiles' && failProfileSave) {
      const origUpsert = b.upsert.bind(b);
      const origUpdate = b.update.bind(b);
      const makeFailBuilder = () => {
        const failRes = () => Promise.resolve({ data: null, error: { message: 'simulated_zero_write_error' } });
        const fb = {
          eq: () => fb,
          is: () => fb,
          select: () => fb,
          then: (onFulfilled, onRejected) => failRes().then(onFulfilled, onRejected),
        };
        return fb;
      };
      b.upsert = (data, opts) => {
        if (Number(data?.unclaimed_lt ?? -1) === 0) return makeFailBuilder();
        return origUpsert(data, opts);
      };
      b.update = (data) => {
        if (Number(data?.unclaimed_lt ?? -1) === 0) return makeFailBuilder();
        return origUpdate(data);
      };
    }
    return b;
  };

  const failedZeroRes = await harvestDongPhu(harvUid, { now: new Date(baseTs) });
  assert.equal(failedZeroRes.success, false);
  assert.equal(harvDb.state.users.get(harvUid).linh_thach, 1000, 'Must NOT credit LT if profile zero-write fails');
  assert.equal(harvDb.state.user_inventory.has(`${harvUid}:enchant_stone`), false, 'Must NOT grant items if profile zero-write fails');
  assert.equal(harvDb.state.user_dong_phu_profiles.get(harvUid).unclaimed_lt, 2500);

  // Case 2: Credit LT RPC failure -> compensating rollback restores unclaimed_lt & unclaimed_items_json!
  failProfileSave = false;
  let failLtRpcOnce = true;
  const profileStateAtCreditCall = [];
  harvDb.rpc = async (fnName, params) => {
    if (fnName === 'rpc_adjust_user_lt') {
      const snap = harvDb.state.user_dong_phu_profiles.get(harvUid);
      profileStateAtCreditCall.push({
        unclaimed_lt: snap.unclaimed_lt,
        items_len: (snap.unclaimed_items_json || []).length,
      });
      if (failLtRpcOnce) {
        failLtRpcOnce = false;
        return { data: [{ ok: false, new_balance: null, error: 'SIMULATED_RPC_LT_FAILURE' }], error: null };
      }
    }
    return origRpc(fnName, params);
  };

  const failedCreditRes = await harvestDongPhu(harvUid, { now: new Date(baseTs) });
  assert.equal(failedCreditRes.success, false);
  assert.deepEqual(profileStateAtCreditCall[0], { unclaimed_lt: 0, items_len: 0 }, 'Profile must be zeroed BEFORE rpc_adjust_user_lt runs');
  assert.equal(harvDb.state.user_dong_phu_profiles.get(harvUid).unclaimed_lt, 2500, 'Compensating rollback must restore unclaimed_lt');
  assert.deepEqual(harvDb.state.user_dong_phu_profiles.get(harvUid).unclaimed_items_json, [{ item_id: 'enchant_stone', qty: 3 }]);
  assert.equal(harvDb.state.user_dong_phu_profiles.get(harvUid).total_harvested_lt, 500);

  // Case 3: Normal harvest succeeds with zero-before-credit order verified
  const okHarv = await harvestDongPhu(harvUid, { now: new Date(baseTs) });
  assert.equal(okHarv.success, true);
  assert.deepEqual(profileStateAtCreditCall[1], { unclaimed_lt: 0, items_len: 0 });
  assert.equal(harvDb.state.users.get(harvUid).linh_thach, 3500);
  assert.equal(harvDb.state.user_inventory.get(`${harvUid}:enchant_stone`)?.quantity, 3);
  assert.equal(harvDb.state.user_dong_phu_profiles.get(harvUid).unclaimed_lt, 0);
  assert.equal(harvDb.state.user_dong_phu_profiles.get(harvUid).total_harvested_lt, 3000);
});

test('9. Unreplaced BotGhost placeholder resilience on voiceChannelSwitch & reconcileDongPhuVoiceState', async (t) => {
  t.after(() => __setSupabaseMockForDongPhu(undefined));

  const uid = '961000000000000099';
  const now0 = new Date('2026-12-10T01:00:00.000Z');
  const mockDb = createDongPhuMockDb({
    users: [{ user_id: uid, username: 'SwitchTester', linh_thach: 90000 }],
    user_dong_phu_rentals: [
      {
        user_id: uid,
        chamber_id: 'dp_1_thanh_van',
        expires_at: new Date(now0.getTime() + 7 * 86400_000).toISOString(),
      },
      {
        user_id: uid,
        chamber_id: 'dp_2_than_nong',
        expires_at: new Date(now0.getTime() + 7 * 86400_000).toISOString(),
      },
    ],
  });
  __setSupabaseMockForDongPhu(mockDb);

  // 9a. Switching from a normal voice room INTO dp_1_thanh_van when {VoiceState.channelId} is unreplaced!
  const swIntoRes = await handleDongPhuVoiceEvent({
    userId: uid,
    action: 'switch',
    channelId: '{VoiceState.channelId}',
    newChannelId: 'dp_1_thanh_van',
    oldChannelId: '1026096141273661999',
    now: now0,
  });
  assert.equal(swIntoRes.success, true);
  assert.equal(swIntoRes.action, 'cultivating');
  assert.equal(swIntoRes.session_mode, 'cultivating');
  assert.equal(swIntoRes.chamber_id, 'dp_1_thanh_van');
  assert.equal(mockDb.state.user_dong_phu_profiles.get(uid).active_chamber_id, 'dp_1_thanh_van');

  // 9b. Switching directly from dp_1_thanh_van -> dp_2_than_nong with unreplaced {VoiceState.channelId}
  const t30m = new Date(now0.getTime() + 30 * 60_000);
  const swBetweenRes = await handleDongPhuVoiceEvent({
    userId: uid,
    action: 'switch',
    channelId: '{VoiceState.channelId}',
    newChannelId: 'dp_2_than_nong',
    oldChannelId: 'dp_1_thanh_van',
    now: t30m,
  });
  assert.equal(swBetweenRes.success, true);
  assert.equal(mockDb.state.user_dong_phu_profiles.get(uid).active_chamber_id, 'dp_2_than_nong');
  assert.ok(mockDb.state.user_dong_phu_profiles.get(uid).unclaimed_lt >= 200);

  // 9c. Reconcile when Discord GET /voice-states/{uid} returns 404 and BotGhost passes literal "{dpt_vs_res.response.channel_id}"
  const t310m = new Date(now0.getTime() + 310 * 60_000);
  const rec404 = await reconcileDongPhuVoiceState({
    userId: uid,
    actualChannelId: '{dpt_vs_res.response.channel_id}',
    now: t310m,
  });
  assert.equal(rec404.success, true);
  assert.equal(rec404.action, 'ghost_closed');
  assert.equal(rec404.kick_voice, false);
  assert.equal(mockDb.state.user_dong_phu_profiles.get(uid).active_chamber_id, null);

  // 9d. Re-enter dp_2_than_nong, then switch OUT to a non-Động-Phủ room with unreplaced {NewVoiceState.channelId}
  const t320m = new Date(now0.getTime() + 320 * 60_000);
  await handleDongPhuVoiceEvent({
    userId: uid,
    action: 'join',
    channelId: 'dp_2_than_nong',
    now: t320m,
  });
  const swOutRes = await handleDongPhuVoiceEvent({
    userId: uid,
    action: 'switch',
    channelId: '{VoiceState.channelId}',
    newChannelId: '1026096141273661999',
    oldChannelId: 'dp_2_than_nong',
    now: new Date(t320m.getTime() + 10 * 60_000),
  });
  assert.equal(swOutRes.success, true);
  assert.equal(swOutRes.action, 'left_dongphu');
  assert.equal(mockDb.state.user_dong_phu_profiles.get(uid).active_chamber_id, null);
});

test('10. [C1] Tracked dong_phu_channels.json loading, hot-reload without restart, and DONG_PHU_CHANNELS_JSON override', (t) => {
  const prevEnv = process.env.DONG_PHU_CHANNELS_JSON;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sumi-dp-c1-'));
  t.after(() => {
    if (prevEnv === undefined) delete process.env.DONG_PHU_CHANNELS_JSON;
    else process.env.DONG_PHU_CHANNELS_JSON = prevEnv;
    __resetDongPhuTestStore();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // 10a. Verify git-tracked src/config/dong_phu_channels.json exists and starts clean
  assert.equal(fs.existsSync(DEFAULT_DONG_PHU_CHANNELS_CONFIG_PATH), true);
  const trackedJson = JSON.parse(fs.readFileSync(DEFAULT_DONG_PHU_CHANNELS_CONFIG_PATH, 'utf8'));
  assert.equal(trackedJson.guild_id, '1026096141273661450');
  if (trackedJson.category_id !== null) {
    assert.match(String(trackedJson.category_id), /^\d{17,21}$/);
    assert.equal(Object.keys(trackedJson.channel_map || {}).length, 8);
  } else {
    assert.deepEqual(trackedJson.channel_map, {});
  }

  // 10b. Load provisioned Snowflakes from config file and hot-reload on update without restart
  delete process.env.DONG_PHU_CHANNELS_JSON;
  const cfgPath = path.join(tmpDir, 'dong_phu_channels.json');
  fs.writeFileSync(
    cfgPath,
    JSON.stringify({
      guild_id: '1026096141273661450',
      category_id: '1960000000000000000',
      channel_map: {
        dp_1_thanh_van: '1960000000000000001',
        dp_8_thai_hu: '1960000000000000008',
      },
    }),
    'utf8',
  );
  __setDongPhuChannelConfigPathForTest(cfgPath);

  assert.equal(resolveVoiceChamber('1960000000000000001')?.chamber_id, 'dp_1_thanh_van');
  assert.equal(resolveVoiceChamber('1960000000000000008')?.chamber_id, 'dp_8_thai_hu');
  assert.equal(resolveVoiceChamber('1960000000000000099'), null);

  // Hot-reload update on disk (same byte length snowflake replacement!)
  fs.writeFileSync(
    cfgPath,
    JSON.stringify({
      guild_id: '1026096141273661450',
      category_id: '1960000000000000000',
      channel_map: {
        dp_1_thanh_van: '1960000000000000099',
        dp_8_thai_hu: '1960000000000000008',
      },
    }),
    'utf8',
  );
  assert.equal(resolveVoiceChamber('1960000000000000001'), null);
  assert.equal(resolveVoiceChamber('1960000000000000099')?.chamber_id, 'dp_1_thanh_van');

  // 10c. process.env.DONG_PHU_CHANNELS_JSON overrides tracked config file
  process.env.DONG_PHU_CHANNELS_JSON = JSON.stringify({
    dp_1_thanh_van: '1960000000000000777',
  });
  assert.equal(resolveVoiceChamber('1960000000000000777')?.chamber_id, 'dp_1_thanh_van');
});

test('11. [I1] reconcileDongPhuVoiceState defers transient Discord 429 / 5xx / 0 / unreplaced voiceStatus vs 200 & 404', async (t) => {
  t.after(() => {
    __setSupabaseMockForDongPhu(undefined);
    __resetDongPhuTestStore();
  });

  const uid = '961000000000000111';
  const now0 = new Date('2026-12-10T03:00:00.000Z');
  const mockDb = createDongPhuMockDb({
    users: [{ user_id: uid, username: 'VoiceDeferUser', linh_thach: 50000 }],
    user_dong_phu_rentals: [
      {
        user_id: uid,
        chamber_id: 'dp_1_thanh_van',
        expires_at: new Date(now0.getTime() + 7 * 86400_000).toISOString(),
      },
    ],
  });
  __setSupabaseMockForDongPhu(mockDb);
  __setDongPhuChannelMapForTest({ dp_1_thanh_van: '1961000000000000001' });

  await handleDongPhuVoiceEvent({
    userId: uid,
    action: 'join',
    channelId: '1961000000000000001',
    now: now0,
  });

  const t32m = new Date(now0.getTime() + 32 * 60_000);

  // Transient statuses MUST return voice_verify_deferred without closing session!
  for (const transientStatus of [429, '429', 503, '502', 0, '{dpt_vs_res.status}']) {
    const defRes = await reconcileDongPhuVoiceState({
      userId: uid,
      actualChannelId: '{dpt_vs_res.response.channel_id}',
      voiceStatus: transientStatus,
      now: t32m,
    });
    assert.equal(defRes.success, true);
    assert.equal(defRes.ok, true);
    assert.equal(defRes.action, 'voice_verify_deferred');
    assert.equal(defRes.kick_voice, false);
    assert.equal(defRes.send_dm, false);
    const prof = mockDb.state.user_dong_phu_profiles.get(uid);
    assert.equal(prof.active_chamber_id, 'dp_1_thanh_van');
    assert.equal(prof.session_mode, 'cultivating');
  }

  // Next 2m tick retries and Discord returns 200 with live channel snowflake -> verified_active!
  const t34m = new Date(now0.getTime() + 34 * 60_000);
  const ok200 = await reconcileDongPhuVoiceState({
    userId: uid,
    actualChannelId: '1961000000000000001',
    voiceStatus: '200',
    now: t34m,
  });
  assert.equal(ok200.success, true);
  assert.equal(ok200.action, 'verified_active');
  assert.equal(mockDb.state.user_dong_phu_profiles.get(uid).active_chamber_id, 'dp_1_thanh_van');
  assert.ok(mockDb.state.user_dong_phu_profiles.get(uid).unclaimed_lt > 0);

  // Later Discord returns 404 (user genuinely left Voice while event was dropped) -> ghost_closed!
  const t70m = new Date(now0.getTime() + 70 * 60_000);
  const rec404 = await reconcileDongPhuVoiceState({
    userId: uid,
    actualChannelId: '{dpt_vs_res.response.channel_id}',
    voiceStatus: '404',
    now: t70m,
  });
  assert.equal(rec404.success, true);
  assert.equal(rec404.action, 'ghost_closed');
  assert.equal(rec404.kick_voice, false);
  assert.equal(mockDb.state.user_dong_phu_profiles.get(uid).active_chamber_id, null);
  assert.equal(mockDb.state.user_dong_phu_profiles.get(uid).session_mode, 'idle');
});

test('12. [I3] Auto-promote active observer/patrol on rentDongPhu & switchDongPhuRental, and settle vacated chamber cleanly', async (t) => {
  t.after(() => {
    __setSupabaseMockForDongPhu(undefined);
    __resetDongPhuTestStore();
  });

  const staffUid = '961000000000000121';
  const regUid = '961000000000000122';
  const now0 = new Date('2026-12-10T06:00:00.000Z');

  const mockDb = createDongPhuMockDb({
    users: [
      { user_id: SERVER_OWNER_USER_ID, username: 'ServerOwner', linh_thach: 200000 },
      { user_id: staffUid, username: 'StaffPatrol', linh_thach: 200000 },
      { user_id: regUid, username: 'RegularCultivator', linh_thach: 200000 },
    ],
  });
  __setSupabaseMockForDongPhu(mockDb);

  // 12a. Staff Patrol in unrented dp_4_luu_ly ('patrol') rents dp_4_luu_ly -> auto-promoted to 'cultivating'
  const staffJoin = await handleDongPhuVoiceEvent({
    userId: staffUid,
    eventType: 'join',
    channelId: 'dp_4_luu_ly',
    userRoleIds: ['1027173664069795921'],
    now: now0,
  });
  assert.equal(staffJoin.session_mode, 'patrol');

  const t10m = new Date(now0.getTime() + 10 * 60_000);
  const staffRent = await rentDongPhu(staffUid, 'dp_4_luu_ly', 1, { now: t10m });
  assert.equal(staffRent.success, true);
  assert.equal(staffRent.promoted_session, true);
  assert.equal(staffRent.session_mode, 'cultivating');
  assertEmbedGuardrails(staffRent.description, 'staffRent auto-promote');
  const staffProf = mockDb.state.user_dong_phu_profiles.get(staffUid);
  assert.equal(staffProf.session_mode, 'cultivating');
  assert.equal(staffProf.session_started_at, t10m.toISOString());
  assert.equal(staffProf.last_settled_at, t10m.toISOString());
  assert.equal(staffProf.continuous_minutes, 0);

  // 12b. Staff cultivates 60m in dp_4_luu_ly, then switches contract away to dp_8_thai_hu while still in dp_4_luu_ly -> settles LT & downgrades to 'patrol'
  const t70m = new Date(now0.getTime() + 70 * 60_000);
  const staffSw = await switchDongPhuRental(staffUid, 'dp_4_luu_ly', 'dp_8_thai_hu', {
    now: t70m,
    userRoleIds: ['1027173664069795921'],
  });
  assert.equal(staffSw.success, true);
  assert.equal(staffSw.was_in_old_chamber, true);
  assert.equal(staffSw.vacated_transition, 'patrol');
  assert.equal(staffSw.kick_voice, false);
  assertEmbedGuardrails(staffSw.description, 'staffSw vacated patrol');
  assert.equal(mockDb.state.user_dong_phu_profiles.get(staffUid).active_chamber_id, 'dp_4_luu_ly');
  assert.equal(mockDb.state.user_dong_phu_profiles.get(staffUid).session_mode, 'patrol');
  assert.ok(mockDb.state.user_dong_phu_profiles.get(staffUid).unclaimed_lt >= 200);

  // 12c. Server Owner rents dp_1_thanh_van, enters unrented dp_5_xich_diem ('observer'), switches contract dp_1 -> dp_5 -> auto-promotes to 'cultivating'
  await rentDongPhu(SERVER_OWNER_USER_ID, 'dp_1_thanh_van', 1, { now: now0 });
  const ownerJoin = await handleDongPhuVoiceEvent({
    userId: SERVER_OWNER_USER_ID,
    eventType: 'join',
    channelId: 'dp_5_xich_diem',
    now: now0,
  });
  assert.equal(ownerJoin.session_mode, 'observer');

  const ownerSwInto = await switchDongPhuRental(SERVER_OWNER_USER_ID, 'dp_1_thanh_van', 'dp_5_xich_diem', { now: t10m });
  assert.equal(ownerSwInto.success, true);
  assert.equal(ownerSwInto.promoted_session, true);
  assert.equal(ownerSwInto.session_mode, 'cultivating');
  assert.equal(ownerSwInto.kick_voice, false);
  assertEmbedGuardrails(ownerSwInto.description, 'ownerSwInto auto-promote');
  assert.equal(mockDb.state.user_dong_phu_profiles.get(SERVER_OWNER_USER_ID).session_mode, 'cultivating');

  // Server Owner cultivates 60m in dp_5_xich_diem, switches contract away dp_5 -> dp_7_u_minh -> settles LT & reverts to 'observer' (kick_voice: false)
  const ownerSwAway = await switchDongPhuRental(SERVER_OWNER_USER_ID, 'dp_5_xich_diem', 'dp_7_u_minh', { now: t70m });
  assert.equal(ownerSwAway.success, true);
  assert.equal(ownerSwAway.vacated_transition, 'observer');
  assert.equal(ownerSwAway.kick_voice, false);
  assertEmbedGuardrails(ownerSwAway.description, 'ownerSwAway observer');
  assert.equal(mockDb.state.user_dong_phu_profiles.get(SERVER_OWNER_USER_ID).active_chamber_id, 'dp_5_xich_diem');
  assert.equal(mockDb.state.user_dong_phu_profiles.get(SERVER_OWNER_USER_ID).session_mode, 'observer');
  assert.ok(mockDb.state.user_dong_phu_profiles.get(SERVER_OWNER_USER_ID).unclaimed_lt >= 200);

  // 12d. Regular user cultivating in dp_2_than_nong switches contract away -> settles LT, closes session, kick_voice: true
  await rentDongPhu(regUid, 'dp_2_than_nong', 1, { now: now0 });
  await handleDongPhuVoiceEvent({ userId: regUid, eventType: 'join', channelId: 'dp_2_than_nong', now: now0 });
  const regSw = await switchDongPhuRental(regUid, 'dp_2_than_nong', 'dp_3_tu_tieu', { now: t70m });
  assert.equal(regSw.success, true);
  assert.equal(regSw.vacated_transition, 'closed');
  assert.equal(regSw.kick_voice, true);
  assertEmbedGuardrails(regSw.description, 'regSw closed');
  assert.equal(mockDb.state.user_dong_phu_profiles.get(regUid).active_chamber_id, null);
  assert.equal(mockDb.state.user_dong_phu_profiles.get(regUid).session_mode, 'idle');
  assert.ok(mockDb.state.user_dong_phu_profiles.get(regUid).unclaimed_lt >= 420);
});

test('13. Clickable Discord Voice Channel mentions (<#channelId>) render in Hub, Rent, Switch & Unrented DM with zero Unicode emojis', async (t) => {
  t.after(() => {
    __setSupabaseMockForDongPhu(undefined);
    __resetDongPhuTestStore();
  });

  const uid = '961000000000000131';
  const now0 = new Date('2026-12-10T12:00:00.000Z');
  const dp8ChannelId = '1580508719844954283';
  const dp1ChannelId = '1580508617315287061';

  __setDongPhuChannelMapForTest({
    dp_1_thanh_van: dp1ChannelId,
    dp_8_thai_hu: dp8ChannelId,
  });

  assert.equal(resolveChamberChannelId('dp_8_thai_hu'), dp8ChannelId);
  assert.equal(formatChamberChannelMention('dp_8_thai_hu'), `<#${dp8ChannelId}>`);

  const mockDb = createDongPhuMockDb({
    users: [
      { user_id: uid, username: 'RenterClickTest', linh_thach: 100000 },
      { user_id: FUYUMI_USER_ID, username: 'Fuyumi', linh_thach: 100000 },
    ],
  });
  __setSupabaseMockForDongPhu(mockDb);

  const rentRes = await rentDongPhu(uid, 'dp_8_thai_hu', 1, { now: now0 });
  assert.equal(rentRes.success, true);
  assert.equal(rentRes.channel_id, dp8ChannelId);
  assert.ok(rentRes.description.includes(`<#${dp8ChannelId}>`), 'rentDongPhu must include clickable voice channel link');
  assert.ok(rentRes.description.includes('Hiển thị tất cả kênh'), 'rentDongPhu must include sidebar visibility guidance');
  assertEmbedGuardrails(rentRes.description, 'rentRes clickable');

  const hubRes = await getDongPhuHub(uid, { now: now0 });
  assert.equal(hubRes.success, true);
  assert.ok(hubRes.description.includes(`<#${dp8ChannelId}>`), 'getDongPhuHub must include clickable rented room link');
  assert.ok(hubRes.description.includes('Hiển thị tất cả kênh'), 'idle hub with active rental must include visibility tip');
  assertEmbedGuardrails(hubRes.description, 'hubRes clickable');

  const fuyumiHub = await getDongPhuHub(FUYUMI_USER_ID, { now: now0 });
  assert.equal(fuyumiHub.success, true);
  assert.ok(fuyumiHub.description.includes(`<#${dp8ChannelId}>`), 'Fuyumi hub must include quick voice links');
  assertEmbedGuardrails(fuyumiHub.description, 'fuyumiHub clickable');

  const swRes = await switchDongPhuRental(uid, 'dp_8_thai_hu', 'dp_1_thanh_van', { now: now0 });
  assert.equal(swRes.success, true);
  assert.equal(swRes.to_channel_id, dp1ChannelId);
  assert.ok(swRes.description.includes(`<#${dp1ChannelId}>`), 'switchDongPhuRental must include clickable new room link');
  assertEmbedGuardrails(swRes.description, 'swRes clickable');

  const deniedRes = await handleDongPhuVoiceEvent({
    userId: uid,
    eventType: 'join',
    channelId: dp8ChannelId,
    now: now0,
  });
  assert.equal(deniedRes.success, false);
  assert.equal(deniedRes.error, 'CHAMBER_NOT_RENTED');
  assert.ok(deniedRes.dm_description.includes(`<#${dp8ChannelId}>`), 'unrented DM must include clickable room link');
  assertEmbedGuardrails(deniedRes.dm_description, 'deniedRes clickable');
});
