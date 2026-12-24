/**
 * tests/tier1-features/v3-1-santhu-alpha-and-sink.test.js
 * SuMi Ver 3.1 Task 3 — Alpha Đột Kích Anti-Macro, Bond Gain (+1/+3, caps +25/+40),
 * Lò Hồn Tinh weekly caps (forbids linh_nguyen_hon_nguyen), Hương Dụ (1,500 LT / 20 fights),
 * & Lệnh Truy Nã (3,500 / 7,500 LT, <=3/ngày).
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { __setSupabaseMockForDecay, __resetDecayTestStore } from '../../src/services/activePveDecayService.js';
import { __setSupabaseMockForPetBond, __resetPetBondTestStore } from '../../src/services/petBondService.js';
import { SANTHU_TIERS } from '../../src/data/santhuCatalog.js';
import {
  __setSupabaseMockForSanthu,
  __resetSanthuTestStore,
  runSanthuHunt,
  resolveAlphaAmbush,
  craftSoulFurnace,
  buySanthuLure,
  acceptSanthuBounty,
} from '../../src/services/santhuService.js';

function createTask3MockSupabase(seed = {}, hooks = {}) {
  const users = new Map((seed.users || []).map((u) => [String(u.user_id), { signature_tickets: 0, ...u }]));
  const userPets = [...(seed.user_pets || [])];
  const userFrames = [...(seed.user_frames || [])];
  const activeDaily = new Map();
  for (const r of seed.user_active_pve_daily || []) {
    activeDaily.set(`${r.user_id}|${r.mode_key}|${r.vn_date}`, { ...r });
  }
  const santhuState = new Map((seed.santhu_user_state || []).map((s) => [String(s.user_id), { ...s }]));
  const codexProgress = new Map();
  for (const c of seed.santhu_codex_progress || []) {
    codexProgress.set(`${c.user_id}|${c.zone_key}`, { ...c });
  }
  const inventory = new Map();
  for (const item of seed.user_inventory || []) {
    inventory.set(`${item.user_id}|${item.item_id}`, { ...item });
  }

  function filterList(list, filters, isFilters = []) {
    return list.filter(
      (row) =>
        filters.every(([k, v]) => String(row[k]) === String(v)) &&
        isFilters.every(([k, v]) => (v === null ? (row[k] === null || row[k] === undefined) : row[k] === v)),
    );
  }

  return {
    _tables: { users, userPets, activeDaily, santhuState, codexProgress, inventory },
    _hooks: hooks,
    async rpc(fnName, params) {
      if (fnName === 'rpc_consume_active_pve_fight') {
        const key = `${params.p_user_id}|${params.p_mode_key}|${params.p_vn_date}`;
        const cur = Number(activeDaily.get(key)?.fights_today || 0) + 1;
        activeDaily.set(key, {
          user_id: params.p_user_id,
          mode_key: params.p_mode_key,
          vn_date: params.p_vn_date,
          fights_today: cur,
          updated_at: new Date().toISOString(),
        });
        return { data: [{ fights_today: cur }], error: null };
      }
      if (fnName === 'rpc_adjust_user_lt') {
        if (hooks.ltAdjustFailError) {
          const errCode = typeof hooks.ltAdjustFailError === 'function'
            ? hooks.ltAdjustFailError(params)
            : hooks.ltAdjustFailError;
          if (errCode) {
            return { data: [{ ok: false, new_balance: null, error: errCode }], error: null };
          }
        }
        const u = users.get(String(params.p_user_id));
        if (!u) return { data: [{ ok: false, new_balance: null, error: 'USER_NOT_FOUND' }], error: null };
        const next = Number(u.linh_thach || 0) + Number(params.p_delta);
        if (params.p_delta < 0 && next < 0) {
          return { data: [{ ok: false, new_balance: u.linh_thach, error: 'INSUFFICIENT_LT' }], error: null };
        }
        u.linh_thach = next;
        return { data: [{ ok: true, new_balance: next, error: null }], error: null };
      }
      if (fnName === 'rpc_adjust_user_signature_tickets') {
        const u = users.get(String(params.p_user_id));
        if (!u) return { data: [{ ok: false, new_balance: null, error: 'USER_NOT_FOUND' }], error: null };
        const next = Number(u.signature_tickets || 0) + Number(params.p_delta);
        if (params.p_delta < 0 && next < 0) {
          return { data: [{ ok: false, new_balance: u.signature_tickets, error: 'INSUFFICIENT_SIGNATURE_TICKETS' }], error: null };
        }
        u.signature_tickets = next;
        return { data: [{ ok: true, new_balance: next, error: null }], error: null };
      }
      if (fnName === 'rpc_adjust_inventory_qty') {
        const key = `${params.p_user_id}|${params.p_item_id}`;
        const cur = Number(inventory.get(key)?.quantity || 0);
        const next = cur + Number(params.p_delta);
        if (params.p_delta < 0 && next < 0) {
          return { data: [{ ok: false, new_qty: cur, error: 'INSUFFICIENT_ITEM' }], error: null };
        }
        if (params.p_max_stack !== null && params.p_max_stack !== undefined && next > Number(params.p_max_stack)) {
          return { data: [{ ok: false, new_qty: cur, error: 'MAX_STACK_EXCEEDED' }], error: null };
        }
        inventory.set(key, {
          user_id: params.p_user_id,
          item_id: params.p_item_id,
          item_category: params.p_item_category || 'consumable',
          quantity: next,
        });
        return { data: [{ ok: true, new_qty: next, error: null }], error: null };
      }
      if (fnName === 'rpc_quanli_atomic_bond_add') {
        const p = userPets.find((x) => Number(x.pet_id) === Number(params.p_pet_id));
        if (!p) return { data: null, error: { message: 'PET_NOT_FOUND' } };
        const next = Math.min(Number(params.p_max_pts || 12000), Number(p.affection_points || 0) + Number(params.p_delta || 0));
        p.affection_points = next;
        return { data: next, error: null };
      }
      return { data: null, error: { code: 'PGRST202', message: `Unknown mock RPC ${fnName}` } };
    },
    from(table) {
      return {
        select() {
          const filters = [];
          const inFilters = [];
          const q = {
            eq(col, val) {
              filters.push([col, val]);
              return q;
            },
            in(col, vals) {
              inFilters.push([col, new Set(vals.map(String))]);
              return q;
            },
            order() {
              return q;
            },
            limit() {
              return q;
            },
            async maybeSingle() {
              const rows = await q._exec();
              return { data: rows[0] ? { ...rows[0] } : null, error: null };
            },
            then(resolve, reject) {
              return q._exec().then((rows) => ({ data: rows.map((r) => ({ ...r })), error: null })).then(resolve, reject);
            },
            async _exec() {
              let list = [];
              if (table === 'users') list = [...users.values()];
              else if (table === 'user_pets') list = userPets;
              else if (table === 'user_frames') list = userFrames;
              else if (table === 'user_active_pve_daily') list = [...activeDaily.values()];
              else if (table === 'santhu_user_state') list = [...santhuState.values()];
              else if (table === 'santhu_codex_progress') list = [...codexProgress.values()];
              else if (table === 'user_inventory') list = [...inventory.values()];
              return filterList(list, filters).filter((r) =>
                inFilters.every(([k, set]) => set.has(String(r[k]))),
              );
            },
          };
          return q;
        },
        insert(payload) {
          const runInsert = async () => {
            const rows = Array.isArray(payload) ? payload : [payload];
            const inserted = [];
            for (const row of rows) {
              if (table === 'santhu_user_state') {
                if (typeof hooks.onBeforeSanthuInsert === 'function') {
                  hooks.onBeforeSanthuInsert({ row, santhuState });
                }
                if (santhuState.has(String(row.user_id))) {
                  return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "santhu_user_state_pkey"' } };
                }
                santhuState.set(String(row.user_id), { ...row });
                inserted.push({ ...row });
              } else if (table === 'santhu_codex_progress') {
                codexProgress.set(`${row.user_id}|${row.zone_key}`, { ...row });
                inserted.push({ ...row });
              } else if (table === 'user_active_pve_daily') {
                activeDaily.set(`${row.user_id}|${row.mode_key}|${row.vn_date}`, { ...row });
                inserted.push({ ...row });
              } else {
                inserted.push({ ...row });
              }
            }
            return { data: inserted, error: null };
          };
          return {
            select() {
              return runInsert();
            },
            then(resolve, reject) {
              return runInsert().then(resolve, reject);
            },
          };
        },
        upsert(payload) {
          if (table === 'santhu_codex_progress' && hooks.codexUpsertError) {
            const errObj = typeof hooks.codexUpsertError === 'string'
              ? { message: hooks.codexUpsertError }
              : hooks.codexUpsertError;
            const errRes = { data: null, error: errObj };
            return {
              select() {
                return Promise.resolve(errRes);
              },
              then(resolve, reject) {
                return Promise.resolve(errRes).then(resolve, reject);
              },
            };
          }
          const applyOne = (row) => {
            if (table === 'santhu_user_state') santhuState.set(String(row.user_id), { ...row });
            if (table === 'santhu_codex_progress') codexProgress.set(`${row.user_id}|${row.zone_key}`, { ...row });
            if (table === 'user_active_pve_daily') activeDaily.set(`${row.user_id}|${row.mode_key}|${row.vn_date}`, { ...row });
          };
          if (Array.isArray(payload)) payload.forEach(applyOne);
          else applyOne(payload);
          const res = { data: Array.isArray(payload) ? payload : [payload], error: null };
          return {
            select() {
              return Promise.resolve(res);
            },
            then(resolve, reject) {
              return Promise.resolve(res).then(resolve, reject);
            },
          };
        },
        update(patch) {
          const filters = [];
          const isFilters = [];
          const q = {
            eq(col, val) {
              filters.push([col, val]);
              return q;
            },
            is(col, val) {
              isFilters.push([col, val]);
              return q;
            },
            select() {
              return q._exec();
            },
            then(resolve, reject) {
              return q._exec().then(resolve, reject);
            },
            async _exec() {
              if (table === 'user_pets') {
                const matched = filterList(userPets, filters, isFilters);
                matched.forEach((r) => Object.assign(r, patch));
                return { data: matched.map((r) => ({ ...r })), error: null };
              }
              if (table === 'santhu_user_state') {
                if (typeof hooks.onBeforeSanthuUpdate === 'function') {
                  hooks.onBeforeSanthuUpdate({ patch, filters, isFilters, santhuState });
                }
                const matched = filterList([...santhuState.values()], filters, isFilters);
                const out = matched.map((r) => {
                  const next = { ...r, ...patch };
                  santhuState.set(String(next.user_id), next);
                  return { ...next };
                });
                return { data: out, error: null };
              }
              return { data: [], error: null };
            },
          };
          return q;
        },
        delete() {
          const filters = [];
          const q = {
            eq(col, val) {
              filters.push([col, val]);
              return q;
            },
            then(resolve, reject) {
              if (table === 'santhu_user_state') {
                for (const [k, row] of santhuState.entries()) {
                  if (filters.every(([col, val]) => String(row[col]) === String(val))) {
                    santhuState.delete(k);
                  }
                }
              }
              return Promise.resolve({ data: [], error: null }).then(resolve, reject);
            },
          };
          return q;
        },
      };
    },
  };
}

test('Alpha triggers every 12-15 hunts normally and 6-8 hunts with Hương Dụ, rewarding 1.5x LT + 2x MHT + 3 Bond', async () => {
  const nowMs = Date.UTC(2026, 11, 18, 5, 0, 0);
  const mock = createTask3MockSupabase({
    users: [{ user_id: 'u_alpha_1', username: 'AlphaHunter', linh_thach: 20000, level: 50 }],
    user_pets: [{
      pet_id: 201,
      user_id: 'u_alpha_1',
      pet_type: 'hoa_thach_nham_nham',
      pet_name: 'Nham Nham',
      level: 50,
      star: 3,
      is_active: true,
      status: 'ready',
      affection_points: 0,
      affection_tier: 0,
    }],
  });
  __setSupabaseMockForDecay(mock);
  __setSupabaseMockForPetBond(mock);
  __setSupabaseMockForSanthu(mock);

  try {
    // 1. Normal cadence: rng = 0.0 -> threshold = 12 hunts (within 12..15)
    let triggerCount = 0;
    let triggeredAt = 0;
    let alphaEvent = null;
    for (let i = 1; i <= 15; i += 1) {
      const res = await runSanthuHunt('u_alpha_1', { zoneKey: 'Kim', tier: 1 }, {
        nowMs: nowMs + i * 3000,
        rng: () => 0.0,
      });
      assert.equal(res.ok, true);
      if (res.alphaTriggered) {
        triggerCount += 1;
        triggeredAt = i;
        alphaEvent = res.alphaEvent;
        break;
      }
    }
    assert.equal(triggerCount, 1);
    assert.ok(triggeredAt >= 12 && triggeredAt <= 15, `Expected trigger in 12..15, got ${triggeredAt}`);
    assert.ok(alphaEvent && alphaEvent.omenText);
    assert.equal(alphaEvent.requiredAction, undefined, 'requiredAction must NOT leak on wire payload');

    const storedAlpha = JSON.parse(mock._tables.santhuState.get('u_alpha_1').alpha_pending_counter);
    assert.ok(storedAlpha.action, 'Expected alpha action persisted server-side');

    // While Alpha is pending, regular hunt must block cleanly with 409 ALPHA_PENDING
    const blocked = await runSanthuHunt('u_alpha_1', { zoneKey: 'Kim', tier: 1 }, { nowMs: nowMs + 60000 });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.status, 409);
    assert.equal(blocked.error, 'ALPHA_PENDING');

    // Correct human counter (>= 1200ms) awards 1.5x LT (100 * 1.5 = 150) + 2x MHT + 3 Bond
    const resolved = await resolveAlphaAmbush('u_alpha_1', {
      action: storedAlpha.action,
      responseMs: 2400,
    }, { nowMs: nowMs + 65000 });
    assert.equal(resolved.ok, true);
    assert.equal(resolved.alphaResult.victory, true);
    assert.equal(resolved.alphaResult.ltEarned, Math.round(SANTHU_TIERS[1].baseLt * 1.5));
    assert.ok(resolved.alphaResult.mhtEarned >= SANTHU_TIERS[1].baseMht * 2);
    assert.equal(resolved.alphaResult.bondGained, 3);

    // 2. Buy Hương Dụ (1,500 LT / 20 fights) -> Alpha triggers within 6..8 hunts!
    const ltBeforeLure = mock._tables.users.get('u_alpha_1').linh_thach;
    const lure = await buySanthuLure('u_alpha_1', { zoneKey: 'Kim' }, { nowMs: nowMs + 70000, rng: () => 0.5 });
    assert.equal(lure.ok, true);
    assert.equal(lure.lure.costLt, 1500);
    assert.equal(lure.lure.charges, 20);
    assert.equal(mock._tables.users.get('u_alpha_1').linh_thach, ltBeforeLure - 1500);

    let lureTriggeredAt = 0;
    for (let i = 1; i <= 8; i += 1) {
      const res = await runSanthuHunt('u_alpha_1', { zoneKey: 'Kim', tier: 1 }, {
        nowMs: nowMs + 75000 + i * 3000,
        rng: () => 0.5,
      });
      assert.equal(res.ok, true);
      if (res.alphaTriggered) {
        lureTriggeredAt = i;
        break;
      }
    }
    assert.ok(lureTriggeredAt >= 6 && lureTriggeredAt <= 8, `Expected lure trigger in 6..8, got ${lureTriggeredAt}`);
  } finally {
    __resetSanthuTestStore();
    __resetPetBondTestStore();
    __resetDecayTestStore();
  }
});

test('Anti-macro: 3 consecutive misses OR <1200ms robotic click applies soft +8s cooldown (never bans/freezes)', async () => {
  const nowMs = Date.UTC(2026, 11, 18, 6, 0, 0);
  const mock = createTask3MockSupabase({
    users: [{ user_id: 'u_macro', username: 'MacroTester', linh_thach: 5000, level: 20 }],
    user_pets: [{
      pet_id: 202,
      user_id: 'u_macro',
      pet_type: 'hoa_thach_nham_nham',
      pet_name: 'Nham Nham',
      level: 30,
      star: 2,
      is_active: true,
      status: 'ready',
      affection_points: 0,
      affection_tier: 0,
    }],
  });
  __setSupabaseMockForDecay(mock);
  __setSupabaseMockForPetBond(mock);
  __setSupabaseMockForSanthu(mock);

  try {
    // 1. Three consecutive wrong answers (human speed 2000ms) -> 3rd triggers soft +8s CD
    for (let miss = 1; miss <= 3; miss += 1) {
      mock._tables.santhuState.set('u_macro', {
        user_id: 'u_macro',
        ma_hon_tinh: 50,
        selected_zone: 'Kim',
        selected_tier: 1,
        hunts_since_alpha: 0,
        next_alpha_threshold: 12,
        alpha_pending_counter: 'pha_chieu',
        alpha_pending_zone: 'Kim',
        alpha_pending_tier: 1,
        alpha_pending_boss_id: 'alpha_kim',
        alpha_issued_at_ms: nowMs,
        macro_strike_count: miss - 1,
        soft_cd_until_ms: 0,
        lure_charges: 0,
        daily_date: '2026-12-18',
        bond_pts_today: 0,
        bounties_today: 0,
        furnace_week_key: '2026-W51',
        furnace_weekly_counts: {},
      });
      const r = await resolveAlphaAmbush('u_macro', { action: 'ne_tranh', responseMs: 2500 }, { nowMs: nowMs + 2500 });
      assert.equal(r.ok, true);
      assert.equal(r.alphaResult.victory, false);
      assert.equal(r.alphaResult.accountBanned, false);
      assert.equal(r.alphaResult.accountFrozen, false);
      if (miss < 3) {
        assert.equal(r.alphaResult.softCooldownApplied, false);
      } else {
        assert.equal(r.alphaResult.softCooldownApplied, true);
        assert.equal(r.alphaResult.softCooldownMs, 8000);
      }
    }

    // Immediate hunt during 8s soft CD returns 429 SOFT_COOLDOWN_ACTIVE
    const cdRes = await runSanthuHunt('u_macro', { zoneKey: 'Kim', tier: 1 }, { nowMs: nowMs + 5000 });
    assert.equal(cdRes.ok, false);
    assert.equal(cdRes.status, 429);
    assert.equal(cdRes.error, 'SOFT_COOLDOWN_ACTIVE');

    // After 8s expires, hunting resumes normally (never banned/frozen!)
    const resumed = await runSanthuHunt('u_macro', { zoneKey: 'Kim', tier: 1 }, { nowMs: nowMs + 11000 });
    assert.equal(resumed.ok, true);

    // 2. Robotic click (<1200ms) even with matching action triggers soft +8s CD immediately & 0 reward
    mock._tables.santhuState.set('u_macro', {
      ...mock._tables.santhuState.get('u_macro'),
      alpha_pending_counter: 'phan_kich',
      alpha_pending_zone: 'Kim',
      alpha_pending_tier: 1,
      alpha_pending_boss_id: 'alpha_kim',
      alpha_issued_at_ms: nowMs + 20000,
      macro_strike_count: 0,
      soft_cd_until_ms: 0,
    });
    const robo = await resolveAlphaAmbush('u_macro', { action: 'phan_kich', responseMs: 450 }, { nowMs: nowMs + 20450 });
    assert.equal(robo.ok, true);
    assert.equal(robo.alphaResult.victory, false);
    assert.equal(robo.alphaResult.isRobotic, true);
    assert.equal(robo.alphaResult.ltEarned, 0);
    assert.equal(robo.alphaResult.softCooldownApplied, true);
    assert.equal(robo.alphaResult.softCooldownMs, 8000);
    assert.equal(robo.alphaResult.accountBanned, false);
    assert.equal(robo.alphaResult.accountFrozen, false);
  } finally {
    __resetSanthuTestStore();
    __resetPetBondTestStore();
    __resetDecayTestStore();
  }
});

test('Bond daily cap strictly enforces +25/day without Hương Dụ and +40/day with Hương Dụ', async () => {
  const nowMs = Date.UTC(2026, 11, 18, 7, 0, 0);
  const mock = createTask3MockSupabase({
    users: [{ user_id: 'u_bond', username: 'BondKeeper', linh_thach: 20000, level: 40 }],
    user_pets: [{
      pet_id: 203,
      user_id: 'u_bond',
      pet_type: 'hoa_thach_nham_nham',
      pet_name: 'Nham Nham',
      level: 40,
      star: 3,
      is_active: true,
      status: 'ready',
      affection_points: 0,
      affection_tier: 0,
    }],
    santhu_user_state: [{
      user_id: 'u_bond',
      ma_hon_tinh: 0,
      selected_zone: 'Kim',
      selected_tier: 1,
      hunts_since_alpha: 0,
      next_alpha_threshold: 99,
      lure_charges: 0,
      daily_date: '2026-12-18',
      bond_pts_today: 24,
      bounties_today: 0,
      furnace_week_key: '2026-W51',
      furnace_weekly_counts: {},
    }],
  });
  __setSupabaseMockForDecay(mock);
  __setSupabaseMockForPetBond(mock);
  __setSupabaseMockForSanthu(mock);

  try {
    // 25th bond point succeeds
    const h25 = await runSanthuHunt('u_bond', { zoneKey: 'Kim', tier: 1 }, { nowMs });
    assert.equal(h25.ok, true);
    assert.equal(h25.rewards.bondGained, 1);
    assert.equal(h25.rewards.bondPtsToday, 25);
    assert.equal(h25.rewards.bondDailyCap, 25);

    // 26th bond point without lure is strictly capped at 0
    const h26 = await runSanthuHunt('u_bond', { zoneKey: 'Kim', tier: 1 }, { nowMs: nowMs + 2000 });
    assert.equal(h26.ok, true);
    assert.equal(h26.rewards.bondGained, 0);
    assert.equal(h26.rewards.bondPtsToday, 25);

    // Activate Hương Dụ -> raises daily cap to +40/day!
    const lure = await buySanthuLure('u_bond', { zoneKey: 'Kim' }, { nowMs: nowMs + 4000 });
    assert.equal(lure.ok, true);

    // Jump to 39 bond pts today and verify 40th succeeds, 41st is 0
    mock._tables.santhuState.get('u_bond').bond_pts_today = 39;
    mock._tables.santhuState.get('u_bond').next_alpha_threshold = 99;
    const h40 = await runSanthuHunt('u_bond', { zoneKey: 'Kim', tier: 1 }, { nowMs: nowMs + 6000 });
    assert.equal(h40.rewards.bondGained, 1);
    assert.equal(h40.rewards.bondPtsToday, 40);
    assert.equal(h40.rewards.bondDailyCap, 40);

    const h41 = await runSanthuHunt('u_bond', { zoneKey: 'Kim', tier: 1 }, { nowMs: nowMs + 8000 });
    assert.equal(h41.rewards.bondGained, 0);
    assert.equal(h41.rewards.bondPtsToday, 40);
  } finally {
    __resetSanthuTestStore();
    __resetPetBondTestStore();
    __resetDecayTestStore();
  }
});

test('Lò Hồn Tinh enforces weekly caps (3 Reset Tháp, 1 Linh Nguyên thường, 5 Vé Cầu Trấn) and FORBIDS linh_nguyen_hon_nguyen', async () => {
  const nowMs = Date.UTC(2026, 11, 18, 9, 0, 0);
  const mock = createTask3MockSupabase({
    users: [{ user_id: 'u_furnace', username: 'Smith', linh_thach: 50000, signature_tickets: 0 }],
    santhu_user_state: [{
      user_id: 'u_furnace',
      ma_hon_tinh: 5000,
      selected_zone: 'Kim',
      selected_tier: 1,
      daily_date: '2026-12-18',
      furnace_week_key: '2026-W51',
      furnace_weekly_counts: {},
    }],
  });
  __setSupabaseMockForSanthu(mock);

  try {
    // FORBIDDEN: linh_nguyen_hon_nguyen MUST be rejected explicitly
    const forbidden = await craftSoulFurnace('u_furnace', { recipeId: 'linh_nguyen_hon_nguyen', qty: 1 }, { nowMs });
    assert.equal(forbidden.ok, false);
    assert.equal(forbidden.error, 'FORBIDDEN_FURNACE_RECIPE');

    // Reset Tháp: cap 3/week
    const rReset3 = await craftSoulFurnace('u_furnace', { recipeId: 'tower_reset_card', qty: 3 }, { nowMs });
    assert.equal(rReset3.ok, true);
    assert.equal(mock._tables.inventory.get('u_furnace|tower_reset_card').quantity, 3);
    const rReset4 = await craftSoulFurnace('u_furnace', { recipeId: 'tower_reset_card', qty: 1 }, { nowMs });
    assert.equal(rReset4.ok, false);
    assert.equal(rReset4.error, 'FURNACE_WEEKLY_CAP_EXCEEDED');

    // Linh Nguyên thường: cap 1/week (shared across normal Linh Nguyên tiers)
    const rLn1 = await craftSoulFurnace('u_furnace', { recipeId: 'linh_nguyen_than_thoai', qty: 1 }, { nowMs });
    assert.equal(rLn1.ok, true);
    assert.equal(mock._tables.inventory.get('u_furnace|linh_nguyen_than_thoai').quantity, 1);
    const rLn2 = await craftSoulFurnace('u_furnace', { recipeId: 'linh_nguyen_tien', qty: 1 }, { nowMs });
    assert.equal(rLn2.ok, false);
    assert.equal(rLn2.error, 'FURNACE_WEEKLY_CAP_EXCEEDED');

    // Vé Cầu Trấn: cap 5/week -> credits users.signature_tickets
    const rTkt5 = await craftSoulFurnace('u_furnace', { recipeId: 've_cau_tran', qty: 5 }, { nowMs });
    assert.equal(rTkt5.ok, true);
    assert.equal(mock._tables.users.get('u_furnace').signature_tickets, 5);
    const rTkt6 = await craftSoulFurnace('u_furnace', { recipeId: 've_cau_tran', qty: 1 }, { nowMs });
    assert.equal(rTkt6.ok, false);
    assert.equal(rTkt6.error, 'FURNACE_WEEKLY_CAP_EXCEEDED');
  } finally {
    __resetSanthuTestStore();
  }
});

test('Lệnh Truy Nã deducts 3,500 (normal) / 7,500 (elite) LT and enforces <=3/day cap', async () => {
  const nowMs = Date.UTC(2026, 11, 18, 10, 0, 0);
  const mock = createTask3MockSupabase({
    users: [{ user_id: 'u_bounty', username: 'BountyHunter', linh_thach: 30000 }],
    santhu_user_state: [{
      user_id: 'u_bounty',
      ma_hon_tinh: 0,
      selected_zone: 'Hoa',
      selected_tier: 2,
      daily_date: '2026-12-18',
      bounties_today: 0,
      active_bounty: null,
    }],
  });
  __setSupabaseMockForSanthu(mock);

  try {
    // 1. Normal bounty: -3,500 LT
    const b1 = await acceptSanthuBounty('u_bounty', { tier: 'normal' }, { nowMs });
    assert.equal(b1.ok, true);
    assert.equal(b1.bounty.costLt, 3500);
    assert.equal(mock._tables.users.get('u_bounty').linh_thach, 26500);

    // Cannot accept second while active
    const dup = await acceptSanthuBounty('u_bounty', { tier: 'normal' }, { nowMs });
    assert.equal(dup.ok, false);
    assert.equal(dup.error, 'BOUNTY_ALREADY_ACTIVE');

    // Clear active bounty (simulate completion) and accept Elite (-7,500 LT)
    mock._tables.santhuState.get('u_bounty').active_bounty = null;
    const b2 = await acceptSanthuBounty('u_bounty', { tier: 'elite' }, { nowMs });
    assert.equal(b2.ok, true);
    assert.equal(b2.bounty.costLt, 7500);
    assert.equal(mock._tables.users.get('u_bounty').linh_thach, 19000);

    // 3rd bounty succeeds
    mock._tables.santhuState.get('u_bounty').active_bounty = null;
    const b3 = await acceptSanthuBounty('u_bounty', { tier: 'normal' }, { nowMs });
    assert.equal(b3.ok, true);
    assert.equal(b3.bounty.bountiesToday, 3);

    // 4th bounty on same day MUST reject with BOUNTY_DAILY_CAP_EXCEEDED
    mock._tables.santhuState.get('u_bounty').active_bounty = null;
    const b4 = await acceptSanthuBounty('u_bounty', { tier: 'normal' }, { nowMs });
    assert.equal(b4.ok, false);
    assert.equal(b4.error, 'BOUNTY_DAILY_CAP_EXCEEDED');
  } finally {
    __resetSanthuTestStore();
  }
});

test('C2 regression: optimistic CAS blocks cross-node double-claim on resolveAlphaAmbush, rolls back state on LT failure, and guards craftSoulFurnace & acceptSanthuBounty', async () => {
  const nowMs = Date.UTC(2026, 11, 18, 11, 0, 0);
  const initialUpdatedAt = '2026-12-18T10:59:00.000Z';

  // 1. Cross-node CAS conflict on resolveAlphaAmbush -> 409 CONCURRENT_STATE_CONFLICT, 0 LT/Bond/MHT/Codex granted
  let simulatedRivalWin = false;
  const mockAlphaRace = createTask3MockSupabase(
    {
      users: [{ user_id: 'u_cas_alpha', username: 'CasAlpha', linh_thach: 1000, level: 40 }],
      user_pets: [{
        pet_id: 401,
        user_id: 'u_cas_alpha',
        pet_type: 'hoa_thach_nham_nham',
        pet_name: 'Nham Nham',
        level: 40,
        star: 3,
        is_active: true,
        status: 'ready',
        affection_points: 10,
        affection_tier: 0,
      }],
      santhu_user_state: [{
        user_id: 'u_cas_alpha',
        ma_hon_tinh: 100,
        selected_zone: 'Kim',
        selected_tier: 2,
        hunts_since_alpha: 0,
        next_alpha_threshold: 12,
        alpha_pending_counter: 'pha_chieu',
        alpha_pending_zone: 'Kim',
        alpha_pending_tier: 2,
        alpha_pending_boss_id: 'alpha_kim',
        alpha_issued_at_ms: nowMs - 3000,
        macro_strike_count: 0,
        soft_cd_until_ms: 0,
        lure_charges: 0,
        daily_date: '2026-12-18',
        bond_pts_today: 0,
        bounties_today: 0,
        furnace_week_key: '2026-W51',
        furnace_weekly_counts: {},
        updated_at: initialUpdatedAt,
      }],
    },
    {
      onBeforeSanthuUpdate({ santhuState }) {
        if (!simulatedRivalWin) {
          simulatedRivalWin = true;
          // Rival node commits first and clears alpha_pending_counter + advances updated_at
          const row = santhuState.get('u_cas_alpha');
          santhuState.set('u_cas_alpha', {
            ...row,
            alpha_pending_counter: null,
            updated_at: '2026-12-18T11:00:00.500Z',
          });
        }
      },
    },
  );

  __setSupabaseMockForDecay(mockAlphaRace);
  __setSupabaseMockForPetBond(mockAlphaRace);
  __setSupabaseMockForSanthu(mockAlphaRace);

  try {
    const res = await resolveAlphaAmbush('u_cas_alpha', { action: 'pha_chieu', responseMs: 2500 }, { nowMs });
    assert.equal(res.ok, false);
    assert.equal(res.status, 409);
    assert.equal(res.error, 'CONCURRENT_STATE_CONFLICT');
    // Losing node MUST NOT touch LT, pet affection, MHT, or codex
    assert.equal(mockAlphaRace._tables.users.get('u_cas_alpha').linh_thach, 1000);
    assert.equal(mockAlphaRace._tables.userPets[0].affection_points, 10);
    assert.equal(mockAlphaRace._tables.santhuState.get('u_cas_alpha').ma_hon_tinh, 100);
    assert.equal(mockAlphaRace._tables.codexProgress.size, 0);
  } finally {
    __resetSanthuTestStore();
    __resetPetBondTestStore();
    __resetDecayTestStore();
  }

  // 2. LT settlement failure in resolveAlphaAmbush rolls back alpha_pending_counter safely
  const mockAlphaRollback = createTask3MockSupabase(
    {
      users: [{ user_id: 'u_cas_rb', username: 'CasRollback', linh_thach: 1000, level: 40 }],
      user_pets: [{
        pet_id: 402,
        user_id: 'u_cas_rb',
        pet_type: 'hoa_thach_nham_nham',
        pet_name: 'Nham Nham',
        level: 40,
        star: 3,
        is_active: true,
        status: 'ready',
        affection_points: 10,
        affection_tier: 0,
      }],
      santhu_user_state: [{
        user_id: 'u_cas_rb',
        ma_hon_tinh: 100,
        selected_zone: 'Kim',
        selected_tier: 1,
        alpha_pending_counter: 'phan_kich',
        alpha_pending_zone: 'Kim',
        alpha_pending_tier: 1,
        alpha_pending_boss_id: 'alpha_kim',
        alpha_issued_at_ms: nowMs - 3000,
        daily_date: '2026-12-18',
        bond_pts_today: 0,
        bounties_today: 0,
        furnace_week_key: '2026-W51',
        furnace_weekly_counts: {},
        updated_at: initialUpdatedAt,
      }],
    },
    { ltAdjustFailError: 'LT_SETTLEMENT_FAILED' },
  );
  __setSupabaseMockForDecay(mockAlphaRollback);
  __setSupabaseMockForPetBond(mockAlphaRollback);
  __setSupabaseMockForSanthu(mockAlphaRollback);

  try {
    const rbRes = await resolveAlphaAmbush('u_cas_rb', { action: 'phan_kich', responseMs: 2500 }, { nowMs });
    assert.equal(rbRes.ok, false);
    assert.equal(rbRes.status, 500);
    assert.equal(rbRes.error, 'LT_SETTLEMENT_FAILED');
    const restored = mockAlphaRollback._tables.santhuState.get('u_cas_rb');
    assert.equal(restored.alpha_pending_counter, 'phan_kich');
    assert.equal(restored.ma_hon_tinh, 100);
    assert.equal(restored.updated_at, initialUpdatedAt);
  } finally {
    __resetSanthuTestStore();
    __resetPetBondTestStore();
    __resetDecayTestStore();
  }

  // 3. Cross-node CAS conflict on craftSoulFurnace -> 409 CONCURRENT_STATE_CONFLICT, 0 items granted
  let furnaceRaceFired = false;
  const mockFurnaceRace = createTask3MockSupabase(
    {
      users: [{ user_id: 'u_cas_furnace', username: 'CasSmith', linh_thach: 5000, signature_tickets: 0 }],
      santhu_user_state: [{
        user_id: 'u_cas_furnace',
        ma_hon_tinh: 120,
        selected_zone: 'Kim',
        selected_tier: 1,
        daily_date: '2026-12-18',
        furnace_week_key: '2026-W51',
        furnace_weekly_counts: {},
        updated_at: initialUpdatedAt,
      }],
    },
    {
      onBeforeSanthuUpdate({ santhuState }) {
        if (!furnaceRaceFired) {
          furnaceRaceFired = true;
          const row = santhuState.get('u_cas_furnace');
          santhuState.set('u_cas_furnace', {
            ...row,
            ma_hon_tinh: 0,
            furnace_weekly_counts: { linh_nguyen_normal: 1 },
            updated_at: '2026-12-18T11:00:00.900Z',
          });
        }
      },
    },
  );
  __setSupabaseMockForSanthu(mockFurnaceRace);
  try {
    const fRes = await craftSoulFurnace('u_cas_furnace', { recipeId: 'linh_nguyen_tien', qty: 1 }, { nowMs });
    assert.equal(fRes.ok, false);
    assert.equal(fRes.status, 409);
    assert.equal(fRes.error, 'CONCURRENT_STATE_CONFLICT');
    assert.equal(mockFurnaceRace._tables.inventory.size, 0);
  } finally {
    __resetSanthuTestStore();
  }

  // 4. Cross-node CAS conflict on acceptSanthuBounty -> 409 CONCURRENT_STATE_CONFLICT, 0 LT debited
  let bountyRaceFired = false;
  const mockBountyRace = createTask3MockSupabase(
    {
      users: [{ user_id: 'u_cas_bounty', username: 'CasBounty', linh_thach: 20000 }],
      santhu_user_state: [{
        user_id: 'u_cas_bounty',
        ma_hon_tinh: 0,
        selected_zone: 'Kim',
        selected_tier: 1,
        daily_date: '2026-12-18',
        bounties_today: 2,
        active_bounty: null,
        updated_at: initialUpdatedAt,
      }],
    },
    {
      onBeforeSanthuUpdate({ santhuState }) {
        if (!bountyRaceFired) {
          bountyRaceFired = true;
          const row = santhuState.get('u_cas_bounty');
          santhuState.set('u_cas_bounty', {
            ...row,
            bounties_today: 3,
            updated_at: '2026-12-18T11:00:00.950Z',
          });
        }
      },
    },
  );
  __setSupabaseMockForSanthu(mockBountyRace);
  try {
    const bRes = await acceptSanthuBounty('u_cas_bounty', { tier: 'elite' }, { nowMs });
    assert.equal(bRes.ok, false);
    assert.equal(bRes.status, 409);
    assert.equal(bRes.error, 'CONCURRENT_STATE_CONFLICT');
    assert.equal(mockBountyRace._tables.users.get('u_cas_bounty').linh_thach, 20000);
  } finally {
    __resetSanthuTestStore();
  }
});

test('M3 regression: 20th-charge Hương Dụ-triggered Alpha preserves 40/day Bond cap even after lure_charges reaches 0', async () => {
  const nowMs = Date.UTC(2026, 11, 18, 12, 0, 0);
  const mock = createTask3MockSupabase({
    users: [{ user_id: 'u_m3_lure', username: 'LureFinisher', linh_thach: 10000, level: 50 }],
    user_pets: [{
      pet_id: 403,
      user_id: 'u_m3_lure',
      pet_type: 'hoa_thach_nham_nham',
      pet_name: 'Nham Nham',
      level: 50,
      star: 3,
      is_active: true,
      status: 'ready',
      affection_points: 100,
      affection_tier: 1,
    }],
    santhu_user_state: [{
      user_id: 'u_m3_lure',
      ma_hon_tinh: 0,
      selected_zone: 'Kim',
      selected_tier: 1,
      hunts_since_alpha: 6,
      next_alpha_threshold: 7,
      lure_zone: 'Kim',
      lure_charges: 1,
      daily_date: '2026-12-18',
      bond_pts_today: 36,
      bounties_today: 0,
      furnace_week_key: '2026-W51',
      furnace_weekly_counts: {},
      updated_at: '2026-12-18T11:59:00.000Z',
    }],
  });
  __setSupabaseMockForDecay(mock);
  __setSupabaseMockForPetBond(mock);
  __setSupabaseMockForSanthu(mock);

  try {
    // 20th lure charge hunt triggers Alpha & drops lure_charges to 0
    const huntRes = await runSanthuHunt('u_m3_lure', { zoneKey: 'Kim', tier: 1 }, { nowMs, rng: () => 0.0 });
    assert.equal(huntRes.ok, true);
    assert.equal(huntRes.alphaTriggered, true);
    assert.equal(huntRes.rewards.bondGained, 1);
    assert.equal(huntRes.rewards.bondPtsToday, 37);
    assert.equal(mock._tables.santhuState.get('u_m3_lure').lure_charges, 0);

    // Resolving that lure-triggered Alpha MUST still honor the 40/day Bond cap (+3 -> 40/40)
    const m3StoredAlpha = JSON.parse(mock._tables.santhuState.get('u_m3_lure').alpha_pending_counter);
    const alphaRes = await resolveAlphaAmbush('u_m3_lure', {
      action: m3StoredAlpha.action,
      responseMs: 2500,
    }, { nowMs: nowMs + 3000 });
    assert.equal(alphaRes.ok, true);
    assert.equal(alphaRes.alphaResult.victory, true);
    assert.equal(alphaRes.alphaResult.bondDailyCap, 40);
    assert.equal(alphaRes.alphaResult.bondGained, 3);
    assert.equal(alphaRes.alphaResult.bondPtsToday, 40);
  } finally {
    __resetSanthuTestStore();
    __resetPetBondTestStore();
    __resetDecayTestStore();
  }
});

test('I3 regression: santhu_codex_progress upsert error is NOT silently swallowed in runSanthuHunt or resolveAlphaAmbush', async () => {
  const nowMs = Date.UTC(2026, 11, 18, 13, 0, 0);
  const mockHuntCodexErr = createTask3MockSupabase(
    {
      users: [{ user_id: 'u_codex_err_1', username: 'CodexErr1', linh_thach: 1000, level: 30 }],
      user_pets: [{
        pet_id: 404,
        user_id: 'u_codex_err_1',
        pet_type: 'hoa_thach_nham_nham',
        pet_name: 'Nham Nham',
        level: 30,
        star: 2,
        is_active: true,
        status: 'ready',
        affection_points: 0,
        affection_tier: 0,
      }],
    },
    { codexUpsertError: 'CODEX_UPSERT_DB_FAILURE_HUNT' },
  );
  __setSupabaseMockForDecay(mockHuntCodexErr);
  __setSupabaseMockForPetBond(mockHuntCodexErr);
  __setSupabaseMockForSanthu(mockHuntCodexErr);

  try {
    await assert.rejects(
      () => runSanthuHunt('u_codex_err_1', { zoneKey: 'Kim', tier: 1 }, { nowMs }),
      /CODEX_UPSERT_DB_FAILURE_HUNT/,
    );
  } finally {
    __resetSanthuTestStore();
    __resetPetBondTestStore();
    __resetDecayTestStore();
  }

  const mockAlphaCodexErr = createTask3MockSupabase(
    {
      users: [{ user_id: 'u_codex_err_2', username: 'CodexErr2', linh_thach: 1000, level: 30 }],
      user_pets: [{
        pet_id: 405,
        user_id: 'u_codex_err_2',
        pet_type: 'hoa_thach_nham_nham',
        pet_name: 'Nham Nham',
        level: 30,
        star: 2,
        is_active: true,
        status: 'ready',
        affection_points: 0,
        affection_tier: 0,
      }],
      santhu_user_state: [{
        user_id: 'u_codex_err_2',
        ma_hon_tinh: 50,
        selected_zone: 'Kim',
        selected_tier: 1,
        alpha_pending_counter: 'pha_chieu',
        alpha_pending_zone: 'Kim',
        alpha_pending_tier: 1,
        alpha_pending_boss_id: 'alpha_kim',
        alpha_issued_at_ms: nowMs - 3000,
        daily_date: '2026-12-18',
        bond_pts_today: 0,
        bounties_today: 0,
        furnace_week_key: '2026-W51',
        furnace_weekly_counts: {},
        updated_at: '2026-12-18T12:59:00.000Z',
      }],
    },
    { codexUpsertError: 'CODEX_UPSERT_DB_FAILURE_ALPHA' },
  );
  __setSupabaseMockForDecay(mockAlphaCodexErr);
  __setSupabaseMockForPetBond(mockAlphaCodexErr);
  __setSupabaseMockForSanthu(mockAlphaCodexErr);

  try {
    await assert.rejects(
      () => resolveAlphaAmbush('u_codex_err_2', { action: 'pha_chieu', responseMs: 2500 }, { nowMs }),
      /CODEX_UPSERT_DB_FAILURE_ALPHA/,
    );
  } finally {
    __resetSanthuTestStore();
    __resetPetBondTestStore();
    __resetDecayTestStore();
  }
});
