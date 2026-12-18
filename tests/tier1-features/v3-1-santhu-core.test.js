/**
 * tests/tier1-features/v3-1-santhu-core.test.js
 * SuMi Ver 3.1 Task 2 — /santhu Catalog, 10 Elemental Zones x 3 Tiers,
 * 4h Địa Mạch Rotation (+25% MHT), 220 Thuần Linh Thú Pools, & Đồ Giám Ma Thú (A2: +1%..+15% PvE, 0% PvP).
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { ELEMENTS_10 } from '../../src/services/battleEngine/elementalMatrix.js';
import { __setSupabaseMockForDecay, __resetDecayTestStore } from '../../src/services/activePveDecayService.js';

import {
  SANTHU_ZONES,
  SANTHU_TIERS,
  SANTHU_ALPHA_BOSSES,
  SANTHU_CODEX_MILESTONES,
  SANTHU_PURE_PET_POOL,
  SANTHU_VEIN_ROTATION_MS,
  SANTHU_VEIN_MHT_BONUS_PCT,
  SANTHU_ITEMS,
  SANTHU_FURNACE_RECIPES,
  FORBIDDEN_FURNACE_ITEMS,
  getActiveVeinZone,
  computeSanthuCodexBonus,
} from '../../src/data/santhuCatalog.js';

import {
  __setSupabaseMockForSanthu,
  __resetSanthuTestStore,
  getSanthuHub,
  runSanthuHunt,
  getSanthuCodex,
} from '../../src/services/santhuService.js';

const RAW_UNICODE_PICTOGRAPH_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]|\p{Extended_Pictographic}/u;

function assertCleanEmbed(payload, label) {
  assert.ok(payload && typeof payload === 'object', `${label}: payload must be object`);
  const emb = payload.embed || payload.embeds?.[0];
  assert.ok(emb, `${label}: embed missing`);
  for (const field of [payload.title, payload.description, emb.title, emb.description, emb.footer?.text]) {
    if (!field) continue;
    const stripped = String(field).replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, '');
    const m = stripped.match(RAW_UNICODE_PICTOGRAPH_RE);
    assert.equal(Boolean(m), false, `${label}: raw Unicode pictograph '${m?.[0] || ''}' found`);
  }
  for (const line of String(emb.description || '').split('\n')) {
    assert.ok(!line.startsWith('\u00A0\u00A0\u00A0\u00A0↳'), `${label}: 2-level indent found`);
    assert.ok(!/^\s+•\s/.test(line), `${label}: indented top-level bullet found`);
  }
}

function createSanthuMockSupabase(seed = {}) {
  const users = new Map((seed.users || []).map((u) => [String(u.user_id), { ...u }]));
  const userPets = [...(seed.user_pets || [])];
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

  function filterList(list, filters) {
    return list.filter((row) => filters.every(([k, v]) => String(row[k]) === String(v)));
  }

  const client = {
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
          updated_at: new Date().toISOString(),
        });
        return { data: [{ fights_today: cur }], error: null };
      }
      if (fnName === 'rpc_adjust_user_lt') {
        const u = users.get(String(params.p_user_id));
        if (!u) return { data: [{ ok: false, new_balance: null, error: 'USER_NOT_FOUND' }], error: null };
        const next = Number(u.linh_thach || 0) + Number(params.p_delta);
        if (params.p_delta < 0 && next < 0) {
          return { data: [{ ok: false, new_balance: u.linh_thach, error: 'INSUFFICIENT_LT' }], error: null };
        }
        u.linh_thach = next;
        return { data: [{ ok: true, new_balance: next, error: null }], error: null };
      }
      return { data: null, error: { code: 'PGRST202', message: `Unknown mock RPC ${fnName}` } };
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
              return {
                async maybeSingle() {
                  const res = await runInsert();
                  return { data: res.data ? res.data[0] : null, error: res.error };
                },
                then(resolve, reject) {
                  return runInsert().then(resolve, reject);
                },
              };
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
            if (table === 'user_active_pve_daily') activeDaily.set(`${row.user_id}|${row.mode_key}|${row.vn_date}`, { ...row });
          };
          if (Array.isArray(payload)) payload.forEach(applyOne);
          else applyOne(payload);
          const res = { data: Array.isArray(payload) ? payload : [payload], error: null };
          return {
            select() {
              return {
                async maybeSingle() {
                  return { data: Array.isArray(payload) ? payload[0] : payload, error: null };
                },
                then(resolve, reject) {
                  return Promise.resolve(res).then(resolve, reject);
                },
              };
            },
            then(resolve, reject) {
              return Promise.resolve(res).then(resolve, reject);
            },
          };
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
              if (table === 'santhu_user_state') {
                const matched = [...santhuState.values()].filter(matchRow);
                const out = matched.map((r) => {
                  const next = { ...r, ...patch };
                  santhuState.set(String(next.user_id), next);
                  return { ...next };
                });
                return { data: out, error: null };
              }
              if (table === 'santhu_codex_progress') {
                const matched = [...codexProgress.values()].filter(matchRow);
                const out = matched.map((r) => {
                  const next = { ...r, ...patch };
                  codexProgress.set(`${next.user_id}|${next.zone_key}`, next);
                  return { ...next };
                });
                return { data: out, error: null };
              }
              if (table === 'user_pets') {
                const matched = userPets.filter(matchRow);
                matched.forEach((r) => Object.assign(r, patch));
                return { data: matched.map((r) => ({ ...r })), error: null };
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
  return client;
}

test('santhuCatalog defines 10 zones matching ELEMENTS_10, 10 unique Alpha bosses, 220 Pure Pets, and 3 tiers', () => {
  assert.deepEqual(Object.keys(SANTHU_ZONES), [...ELEMENTS_10]);
  assert.equal(Object.keys(SANTHU_ALPHA_BOSSES).length, 10);
  const alphaIds = new Set(Object.values(SANTHU_ALPHA_BOSSES).map((b) => b.id));
  assert.equal(alphaIds.size, 10);
  assert.equal(SANTHU_PURE_PET_POOL.length, 220);

  for (const el of ELEMENTS_10) {
    const z = SANTHU_ZONES[el];
    assert.ok(z, `Missing zone for ${el}`);
    assert.ok(z.purePetPool.length > 0, `Empty pure pet pool for ${el}`);
    assert.ok(SANTHU_ALPHA_BOSSES[z.alphaBossId], `Missing alpha boss for ${el}`);
  }

  assert.equal(SANTHU_TIERS[1].baseLt, 100);
  assert.equal(SANTHU_TIERS[2].baseLt, 130);
  assert.equal(SANTHU_TIERS[3].baseLt, 150);
  assert.equal(SANTHU_VEIN_ROTATION_MS, 4 * 60 * 60 * 1000);
  assert.equal(SANTHU_VEIN_MHT_BONUS_PCT, 25);

  // 4 item IDs & furnace prohibition check
  assert.ok(SANTHU_ITEMS.ma_hon_tinh);
  assert.ok(SANTHU_ITEMS.santhu_lure);
  assert.ok(SANTHU_ITEMS.santhu_bounty);
  assert.ok(SANTHU_ITEMS.santhu_omen);
  assert.ok(FORBIDDEN_FURNACE_ITEMS.includes('linh_nguyen_hon_nguyen'));
  assert.equal(SANTHU_FURNACE_RECIPES.linh_nguyen_hon_nguyen, undefined);
});

test('getActiveVeinZone rotates deterministically every 4h across all 10 elements', () => {
  const baseMs = Date.UTC(2026, 11, 18, 0, 0, 0);
  const seen = new Set();
  for (let i = 0; i < 10; i += 1) {
    const z = getActiveVeinZone(baseMs + i * SANTHU_VEIN_ROTATION_MS);
    assert.ok(ELEMENTS_10.includes(z));
    seen.add(z);
    // Mid-window must remain identical
    assert.equal(getActiveVeinZone(baseMs + i * SANTHU_VEIN_ROTATION_MS + 2 * 3600 * 1000), z);
  }
  assert.equal(seen.size, 10);
  // 10th rotation wraps back to slot 0
  assert.equal(getActiveVeinZone(baseMs + 10 * SANTHU_VEIN_ROTATION_MS), getActiveVeinZone(baseMs));
});

test('Đồ Giám Ma Thú bonus scales cleanly from +1% up to hard cap +15% PvE and strictly 0% PvP', () => {
  assert.ok(SANTHU_CODEX_MILESTONES.length >= 15);
  assert.equal(computeSanthuCodexBonus(0).pveEfficiencyBonusPct, 0);
  assert.equal(computeSanthuCodexBonus(0).pvpBonusPct, 0);

  let prevPct = 0;
  for (const m of SANTHU_CODEX_MILESTONES) {
    const b = computeSanthuCodexBonus(m.pointsRequired);
    assert.ok(b.pveEfficiencyBonusPct >= prevPct);
    assert.equal(b.pveEfficiencyBonusPct, m.pveEfficiencyBonusPct);
    assert.equal(b.pvpBonusPct, 0);
    prevPct = b.pveEfficiencyBonusPct;
  }
  assert.equal(prevPct, 15);
  // Overflow points remain strictly capped at 15% PvE & 0% PvP
  const capped = computeSanthuCodexBonus(999999);
  assert.equal(capped.pveEfficiencyBonusPct, 15);
  assert.equal(capped.pvpBonusPct, 0);
  assert.ok(capped.unlockedTitles.length >= 3);
});

test('runSanthuHunt applies exact 100/130/150 LT x Soft-Decay (0% Role %LT), +25% Vein MHT, and increments Đồ Giám', async () => {
  const fixedNow = Date.UTC(2026, 11, 18, 8, 0, 0); // 15:00 VN
  const activeVein = getActiveVeinZone(fixedNow);
  const nonVein = ELEMENTS_10.find((el) => el !== activeVein);

  const mock = createSanthuMockSupabase({
    users: [{ user_id: 'u_hunt_1', username: 'DaoHuu1', linh_thach: 1000, level: 30 }],
    user_pets: [{
      pet_id: 101,
      user_id: 'u_hunt_1',
      pet_type: 'hoa_thach_nham_nham',
      pet_name: 'Nham Nham',
      level: 50,
      star: 3,
      is_active: true,
      status: 'ready',
      affection_points: 10,
      affection_tier: 0,
    }],
  });
  __setSupabaseMockForDecay(mock);
  __setSupabaseMockForSanthu(mock);

  try {
    // Hub works embed-first with R2 thumbnail
    const hub = await getSanthuHub('u_hunt_1', { nowMs: fixedNow });
    assert.equal(hub.ok, true);
    assert.equal(hub.success, true);
    assert.equal(hub.external_role_lt_bonus_pct, 0);
    assert.equal(hub.hub.activeVeinZone, activeVein);
    assertCleanEmbed(hub, 'santhu.hub');

    // Tier 1 non-vein (Fight #1 -> 100% of 100 LT = 100 LT, ignores 250% external Role LT)
    const h1 = await runSanthuHunt('u_hunt_1', { zoneKey: nonVein, tier: 1 }, {
      nowMs: fixedNow,
      externalRoleLtPct: 250,
      rng: () => 0.1,
    });
    assert.equal(h1.ok, true);
    assert.equal(h1.rewards.ltEarned, 100);
    assert.equal(h1.rewards.decayMult, 1.0);
    assert.equal(h1.rewards.isActiveVein, false);
    assert.equal(h1.rewards.mhtEarned, SANTHU_TIERS[1].baseMht);
    assert.equal(h1.external_role_lt_bonus_pct, 0);
    assert.ok(h1.embed.thumbnail?.url?.startsWith('https://'));
    assertCleanEmbed(h1, 'santhu.hunt.tier1');

    // Tier 2 non-vein (Fight #2 -> 100% of 130 LT = 130 LT)
    const h2 = await runSanthuHunt('u_hunt_1', { zoneKey: nonVein, tier: 2 }, {
      nowMs: fixedNow,
      externalRoleLtPct: 300,
      rng: () => 0.2,
    });
    assert.equal(h2.ok, true);
    assert.equal(h2.rewards.ltEarned, 130);

    // Tier 3 on ACTIVE VEIN (Fight #3 -> 100% of 150 LT = 150 LT, +25% MHT = round(16 * 1.25) = 20)
    const h3 = await runSanthuHunt('u_hunt_1', { zoneKey: activeVein, tier: 3 }, {
      nowMs: fixedNow,
      externalRoleLtPct: 400,
      rng: () => 0.3,
    });
    assert.equal(h3.ok, true);
    assert.equal(h3.rewards.ltEarned, 150);
    assert.equal(h3.rewards.isActiveVein, true);
    assert.equal(h3.rewards.mhtEarned, Math.round(SANTHU_TIERS[3].baseMht * 1.25));

    // Verify Đồ Giám progress persisted across zones (1 + 2 + 3 = 6 codex pts)
    const codex = await getSanthuCodex('u_hunt_1', { nowMs: fixedNow });
    assert.equal(codex.ok, true);
    assert.equal(codex.codex.totalKills, 3);
    assert.equal(codex.codex.totalCodexPoints, 6);
    assert.equal(codex.codex.pvpBonusPct, 0);
    assertCleanEmbed(codex, 'santhu.codex');

    // Simulate fight #21 (Tier 2 Soft-Decay 60%) on Tier 3 (150 * 0.6 = 90 LT)
    mock._tables.activeDaily.set(`u_hunt_1|santhu|2026-12-18`, {
      user_id: 'u_hunt_1',
      mode_key: 'santhu',
      vn_date: '2026-12-18',
      fights_today: 20,
    });
    const h21 = await runSanthuHunt('u_hunt_1', { zoneKey: nonVein, tier: 3 }, {
      nowMs: fixedNow,
      externalRoleLtPct: 500,
      rng: () => 0.4,
    });
    assert.equal(h21.ok, true);
    assert.equal(h21.rewards.fightIndex, 21);
    assert.equal(h21.rewards.decayTier, 2);
    assert.equal(h21.rewards.decayMult, 0.6);
    assert.equal(h21.rewards.ltEarned, 90);
  } finally {
    __resetSanthuTestStore();
    __resetDecayTestStore();
  }
});
