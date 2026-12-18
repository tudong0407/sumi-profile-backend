/**
 * tests/tier1-features/v3-1-santhu-routes.test.js
 * SuMi Ver 3.1 Task 4 — `/api/v31` Express Router (`src/routes/v31SanthuRoutes.js`)
 *
 * Verifies:
 *  - Unresolved BotGhost template variables (`{user_id}`, `{zone}`) return HTTP 400
 *  - Missing / invalid `x-api-key` returns HTTP 401 + `Cache-Control: no-store`
 *  - `requireUpdateAck` middleware enforced on routes
 *  - All 7 `/api/v31/santhu/*` endpoints mounted on `src/server.js` delegate cleanly
 *    and return `{ ok: true, embed, components_meta }`
 *  - `?bg=1` BotGhost mode maps 4xx gameplay errors to HTTP 200 while keeping 401 intact
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

process.env.NODE_ENV = 'test';

import { createV31SanthuRouter } from '../../src/routes/v31SanthuRoutes.js';
import { __setSupabaseMockForDecay, __resetDecayTestStore } from '../../src/services/activePveDecayService.js';
import { __setSupabaseMockForPetBond, __resetPetBondTestStore } from '../../src/services/petBondService.js';
import { __setSupabaseMockForSanthu, __resetSanthuTestStore } from '../../src/services/santhuService.js';
import app from '../../src/server.js';

function createRoutesMockSupabase(uid) {
  const users = new Map([
    [uid, { user_id: uid, username: 'V31RouterUser', linh_thach: 50000, level: 40, signature_tickets: 0 }],
  ]);
  const userPets = [{
    pet_id: 301,
    user_id: uid,
    pet_type: 'hoa_thach_nham_nham',
    pet_name: 'Nham Nham',
    level: 40,
    star: 3,
    is_active: true,
    status: 'ready',
    affection_points: 0,
    affection_tier: 0,
  }];
  const userFrames = [];
  const activeDaily = new Map();
  const santhuState = new Map([
    [uid, {
      user_id: uid,
      ma_hon_tinh: 1000,
      selected_zone: 'Kim',
      selected_tier: 1,
      hunts_since_alpha: 0,
      next_alpha_threshold: 12,
      alpha_pending_counter: null,
      alpha_pending_zone: null,
      alpha_pending_tier: null,
      alpha_pending_boss_id: null,
      alpha_issued_at_ms: null,
      macro_strike_count: 0,
      soft_cd_until_ms: 0,
      lure_zone: null,
      lure_charges: 0,
      daily_date: null,
      bond_pts_today: 0,
      bounties_today: 0,
      active_bounty: null,
      furnace_week_key: null,
      furnace_weekly_counts: {},
      unlocked_titles: [],
      lifetime_hunts: 0,
      lifetime_alpha_wins: 0,
      lifetime_lt: 0,
      lifetime_mht: 0,
    }],
  ]);
  const codexProgress = new Map();
  const inventory = new Map();

  function filterList(list, filters) {
    return list.filter((row) => filters.every(([k, v]) => String(row[k]) === String(v)));
  }

  return {
    _tables: { users, userPets, activeDaily, santhuState, codexProgress, inventory },
    async rpc(fnName, params) {
      if (fnName === 'rpc_consume_active_pve_fight') {
        const key = `${params.p_user_id}|${params.p_mode_key}|${params.p_vn_date}`;
        const cur = Number(activeDaily.get(key)?.fights_today || 0) + 1;
        activeDaily.set(key, {
          user_id: params.p_user_id,
          mode_key: params.p_mode_key,
          vn_date: params.p_vn_date,
          fights_today: cur,
        });
        return { data: [{ fights_today: cur }], error: null };
      }
      if (fnName === 'rpc_adjust_user_lt') {
        const u = users.get(String(params.p_user_id));
        if (!u) return { data: [{ ok: false, new_balance: null, error: 'USER_NOT_FOUND' }], error: null };
        const next = Number(u.linh_thach || 0) + Number(params.p_delta);
        if (params.p_delta < 0 && next < 0) return { data: [{ ok: false, new_balance: u.linh_thach, error: 'INSUFFICIENT_LT' }], error: null };
        u.linh_thach = next;
        return { data: [{ ok: true, new_balance: next, error: null }], error: null };
      }
      if (fnName === 'rpc_adjust_user_signature_tickets') {
        const u = users.get(String(params.p_user_id));
        if (!u) return { data: [{ ok: false, new_balance: null, error: 'USER_NOT_FOUND' }], error: null };
        const next = Number(u.signature_tickets || 0) + Number(params.p_delta);
        u.signature_tickets = next;
        return { data: [{ ok: true, new_balance: next, error: null }], error: null };
      }
      if (fnName === 'rpc_adjust_inventory_qty') {
        const key = `${params.p_user_id}|${params.p_item_id}`;
        const cur = Number(inventory.get(key)?.quantity || 0);
        const next = cur + Number(params.p_delta);
        inventory.set(key, { user_id: params.p_user_id, item_id: params.p_item_id, quantity: next });
        return { data: [{ ok: true, new_qty: next, error: null }], error: null };
      }
      if (fnName === 'rpc_quanli_atomic_bond_add') {
        const p = userPets.find((x) => Number(x.pet_id) === Number(params.p_pet_id));
        if (!p) return { data: null, error: { message: 'PET_NOT_FOUND' } };
        p.affection_points = Math.min(Number(params.p_max_pts || 12000), Number(p.affection_points || 0) + Number(params.p_delta || 0));
        return { data: p.affection_points, error: null };
      }
      return { data: null, error: { code: 'PGRST202', message: `Unknown RPC ${fnName}` } };
    },
    from(table) {
      return {
        select() {
          const filters = [];
          const q = {
            eq(col, val) {
              filters.push([col, val]);
              return q;
            },
            in() {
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
              if (table === 'users') return filterList([...users.values()], filters);
              if (table === 'user_pets') return filterList(userPets, filters);
              if (table === 'user_frames') return filterList(userFrames, filters);
              if (table === 'user_active_pve_daily') return filterList([...activeDaily.values()], filters);
              if (table === 'santhu_user_state') return filterList([...santhuState.values()], filters);
              if (table === 'santhu_codex_progress') return filterList([...codexProgress.values()], filters);
              if (table === 'user_inventory') return filterList([...inventory.values()], filters);
              return [];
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
                if (santhuState.has(String(row.user_id))) {
                  return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
                }
                santhuState.set(String(row.user_id), { ...row });
              }
              if (table === 'santhu_codex_progress') {
                codexProgress.set(`${row.user_id}|${row.zone_key}`, { ...row });
              }
              inserted.push({ ...row });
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
          const applyOne = (row) => {
            if (table === 'santhu_user_state') santhuState.set(String(row.user_id), { ...row });
            if (table === 'santhu_codex_progress') codexProgress.set(`${row.user_id}|${row.zone_key}`, { ...row });
          };
          if (Array.isArray(payload)) payload.forEach(applyOne);
          else applyOne(payload);
          return Promise.resolve({ data: [payload], error: null });
        },
        update(patch) {
          const filters = [];
          const isFilters = [];
          const matchRow = (row) =>
            filters.every(([k, v]) => String(row[k]) === String(v)) &&
            isFilters.every(([k, v]) => (v === null ? (row[k] === null || row[k] === undefined) : row[k] === v));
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
                const matched = userPets.filter(matchRow);
                matched.forEach((r) => Object.assign(r, patch));
                return { data: matched, error: null };
              }
              if (table === 'santhu_user_state') {
                const matched = [...santhuState.values()].filter(matchRow);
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

test('createV31SanthuRouter enforces requireUpdateAck middleware on routes', async () => {
  const prevApiKey = process.env.BACKEND_API_KEY;
  process.env.BACKEND_API_KEY = 'v31-ack-test-key';
  let ackCalled = 0;

  const mini = express();
  mini.use(express.json());
  mini.use('/api/v31', createV31SanthuRouter({
    requireUpdateAck: (_req, res) => {
      ackCalled += 1;
      return res.status(200).json({ ok: false, success: false, update_required: 'true', needs_update_ack: 'true' });
    },
  }));

  const server = await new Promise((resolve) => {
    const s = mini.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const { port } = server.address();
    const res = await fetch(`http://127.0.0.1:${port}/api/v31/santhu/hub/900100200300400500`, {
      headers: { 'x-api-key': 'v31-ack-test-key' },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(ackCalled, 1);
    assert.equal(body.needs_update_ack, 'true');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (prevApiKey === undefined) delete process.env.BACKEND_API_KEY;
    else process.env.BACKEND_API_KEY = prevApiKey;
  }
});

test('Mounted /api/v31/santhu/* enforces API key, rejects {var} with 400, and delegates all 7 endpoints cleanly', async () => {
  const uid = '777888999111222333';
  const prevApiKey = process.env.BACKEND_API_KEY;
  process.env.BACKEND_API_KEY = 'v31-santhu-test-key';

  const db = createRoutesMockSupabase(uid);
  __setSupabaseMockForDecay(db);
  __setSupabaseMockForPetBond(db);
  __setSupabaseMockForSanthu(db);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;
    const authHeaders = { 'content-type': 'application/json', 'x-api-key': 'v31-santhu-test-key' };

    // 1. Missing API key on POST returns 401 + Cache-Control: no-store
    const unauthPost = await fetch(`${base}/api/v31/santhu/hunt`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId: uid, zoneKey: 'Kim', tier: 1 }),
    });
    assert.equal(unauthPost.status, 401);
    assert.equal(unauthPost.headers.get('cache-control'), 'no-store');

    // 2. Unresolved BotGhost template variable {user_id} returns 400 on GET and POST
    const badGet = await fetch(`${base}/api/v31/santhu/hub/%7Buser_id%7D`, { headers: authHeaders });
    assert.equal(badGet.status, 400);
    const badGetJson = await badGet.json();
    assert.equal(badGetJson.ok, false);
    assert.equal(badGetJson.error, 'UNRESOLVED_BOTGHOST_VAR');

    const badPost = await fetch(`${base}/api/v31/santhu/hunt`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: '{user_id}', zoneKey: 'Kim', tier: 1 }),
    });
    assert.equal(badPost.status, 400);
    const badPostJson = await badPost.json();
    assert.equal(badPostJson.ok, false);
    assert.equal(badPostJson.error, 'UNRESOLVED_BOTGHOST_VAR');

    // 3. GET /api/v31/santhu/hub/:userId
    const hubRes = await fetch(`${base}/api/v31/santhu/hub/${uid}`, { headers: authHeaders });
    assert.equal(hubRes.status, 200);
    const hubJson = await hubRes.json();
    assert.equal(hubJson.ok, true);
    assert.ok(hubJson.embed && hubJson.embed.title);
    assert.ok(hubJson.components_meta && typeof hubJson.components_meta === 'object');

    // 4. POST /api/v31/santhu/hunt
    const huntRes = await fetch(`${base}/api/v31/santhu/hunt`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid, zoneKey: 'Kim', tier: 2 }),
    });
    assert.equal(huntRes.status, 200);
    const huntJson = await huntRes.json();
    assert.equal(huntJson.ok, true);
    assert.ok(huntJson.embed);
    assert.ok(huntJson.components_meta);
    assert.equal(huntJson.rewards.ltEarned, 130);

    // 5. POST /api/v31/santhu/alpha-reply (seed pending alpha first)
    db._tables.santhuState.get(uid).alpha_pending_counter = 'pha_chieu';
    db._tables.santhuState.get(uid).alpha_pending_zone = 'Kim';
    db._tables.santhuState.get(uid).alpha_pending_tier = 1;
    db._tables.santhuState.get(uid).alpha_pending_boss_id = 'alpha_kim';
    db._tables.santhuState.get(uid).alpha_issued_at_ms = Date.now() - 3000;

    const alphaRes = await fetch(`${base}/api/v31/santhu/alpha-reply`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid, action: 'pha_chieu', responseMs: 2500 }),
    });
    assert.equal(alphaRes.status, 200);
    const alphaJson = await alphaRes.json();
    assert.equal(alphaJson.ok, true);
    assert.equal(alphaJson.alphaResult.victory, true);

    // 6. GET /api/v31/santhu/codex/:userId
    const codexRes = await fetch(`${base}/api/v31/santhu/codex/${uid}`, { headers: authHeaders });
    assert.equal(codexRes.status, 200);
    const codexJson = await codexRes.json();
    assert.equal(codexJson.ok, true);
    assert.ok(codexJson.embed);
    assert.ok(codexJson.components_meta);
    assert.equal(codexJson.codex.pvpBonusPct, 0);

    // 7. POST /api/v31/santhu/furnace (valid + forbidden linh_nguyen_hon_nguyen + ?bg=1)
    const furnaceRes = await fetch(`${base}/api/v31/santhu/furnace`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid, recipeId: 've_cau_tran', qty: 2 }),
    });
    assert.equal(furnaceRes.status, 200);
    const furnaceJson = await furnaceRes.json();
    assert.equal(furnaceJson.ok, true);
    assert.ok(furnaceJson.embed);
    assert.ok(furnaceJson.components_meta);
    assert.equal(furnaceJson.furnace.qty, 2);

    const forbiddenRes = await fetch(`${base}/api/v31/santhu/furnace`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid, recipeId: 'linh_nguyen_hon_nguyen', qty: 1 }),
    });
    assert.equal(forbiddenRes.status, 400);

    const forbiddenBgRes = await fetch(`${base}/api/v31/santhu/furnace?bg=1`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid, recipeId: 'linh_nguyen_hon_nguyen', qty: 1 }),
    });
    assert.equal(forbiddenBgRes.status, 200);
    const forbiddenBgJson = await forbiddenBgRes.json();
    assert.equal(forbiddenBgJson.ok, false);
    assert.equal(forbiddenBgJson.error, 'FORBIDDEN_FURNACE_RECIPE');

    // 8. POST /api/v31/santhu/lure
    const lureRes = await fetch(`${base}/api/v31/santhu/lure`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid, zoneKey: 'Hoa' }),
    });
    assert.equal(lureRes.status, 200);
    const lureJson = await lureRes.json();
    assert.equal(lureJson.ok, true);
    assert.equal(lureJson.lure.costLt, 1500);

    // 9. POST /api/v31/santhu/bounty
    const bountyRes = await fetch(`${base}/api/v31/santhu/bounty`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid, tier: 'normal' }),
    });
    assert.equal(bountyRes.status, 200);
    const bountyJson = await bountyRes.json();
    assert.equal(bountyJson.ok, true);
    assert.equal(bountyJson.bounty.costLt, 3500);
    assert.ok(typeof bountyJson.thumbnail_url === 'string' && bountyJson.thumbnail_url.startsWith('https://'));

    // 10. Combined selection param in POST /api/v31/santhu/hunt (`Hoa` & `tier:3`)
    const selZoneRes = await fetch(`${base}/api/v31/santhu/hunt`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid, selection: 'Hoa' }),
    });
    assert.equal(selZoneRes.status, 200);
    const selZoneJson = await selZoneRes.json();
    assert.equal(selZoneJson.ok, true);
    assert.equal(selZoneJson.zone.key, 'Hoa');

    const selTierRes = await fetch(`${base}/api/v31/santhu/hunt`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid, selection: 'tier:3' }),
    });
    assert.equal(selTierRes.status, 200);
    const selTierJson = await selTierRes.json();
    assert.equal(selTierJson.ok, true);
    assert.equal(selTierJson.tier, 3);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    __resetSanthuTestStore();
    __resetPetBondTestStore();
    __resetDecayTestStore();
    if (prevApiKey === undefined) delete process.env.BACKEND_API_KEY;
    else process.env.BACKEND_API_KEY = prevApiKey;
  }
});

test('I1 regression: GET /api/v31/santhu/hub/12345?bg=1&username={user_displayName} succeeds (200) while unresolved {user_id} returns 400', async () => {
  const uid = '12345';
  const prevApiKey = process.env.BACKEND_API_KEY;
  process.env.BACKEND_API_KEY = 'v31-i1-test-key';

  const db = createRoutesMockSupabase(uid);
  __setSupabaseMockForDecay(db);
  __setSupabaseMockForPetBond(db);
  __setSupabaseMockForSanthu(db);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;
    const authHeaders = { 'content-type': 'application/json', 'x-api-key': 'v31-i1-test-key' };

    // Optional unresolved display username MUST be stripped cleanly -> 200 ok: true
    const okRes = await fetch(
      `${base}/api/v31/santhu/hub/12345?bg=1&username=%7Buser_displayName%7D`,
      { headers: authHeaders },
    );
    assert.equal(okRes.status, 200);
    const okJson = await okRes.json();
    assert.equal(okJson.ok, true);
    assert.equal(okJson.success, true);
    assert.ok(typeof okJson.thumbnail_url === 'string' && okJson.thumbnail_url.startsWith('https://'));

    // Required/action unresolved template vars MUST still strictly fail with 400 UNRESOLVED_BOTGHOST_VAR
    const badUidRes = await fetch(`${base}/api/v31/santhu/hub/%7Buser_id%7D`, { headers: authHeaders });
    assert.equal(badUidRes.status, 400);
    const badUidJson = await badUidRes.json();
    assert.equal(badUidJson.ok, false);
    assert.equal(badUidJson.error, 'UNRESOLVED_BOTGHOST_VAR');

    const badActionRes = await fetch(`${base}/api/v31/santhu/hunt`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid, selection: '{st_zone_val}' }),
    });
    assert.equal(badActionRes.status, 400);
    const badActionJson = await badActionRes.json();
    assert.equal(badActionJson.ok, false);
    assert.equal(badActionJson.error, 'UNRESOLVED_BOTGHOST_VAR');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    __resetSanthuTestStore();
    __resetPetBondTestStore();
    __resetDecayTestStore();
    if (prevApiKey === undefined) delete process.env.BACKEND_API_KEY;
    else process.env.BACKEND_API_KEY = prevApiKey;
  }
});
