/**
 * tests/tier1-features/v3-0-daily-lt-modes.test.js
 * SuMi Ver 3.0 Task 4 — Daily LT Economy Modes: /truytinh (Lv.1+) & /batdiep (Lv.1+)
 *
 * Verifies:
 * 1. Catalog invariants: 28 Constellations (4x7), 40 Butterflies (4x10), 5 Tool/Net Tiers each,
 *    DAILY_MODE_MAX_MULT === 1.35, Lv.1+ unlock, 0 LT initial capital, 0% external %LT role leakage.
 * 2. /truytinh full loop: 8 turns/day, omen resonance (1.20 / 1.00 / 0.85), 12h passive Binh Luu Ly,
 *    Tinh Huy tool upgrades (0 LT spent), codex milestones, UTC+7 lazy daily reset.
 * 3. /batdiep full loop: 12 turns/day, 4 rotating seasons (xuan/ha/thu/dong), wing rhythm resonance,
 *    twin 6h passive Chuong Gio slots, Phan Tien net upgrades (0 LT spent), UTC+7 lazy daily reset.
 * 4. Strict internal multiplier clamp <= 1.350 & 0.00% external %LT Discord Role multiplier leakage.
 * 5. Deterministic 10,000-week Monte Carlo calibration (-25% calibrated):
 *    - /truytinh: Early 18,750 +- 600 LT/wk -> Endgame 25,313 +- 800 LT/wk (+35.0% +- 1.5%)
 *    - /batdiep:  Early 18,750 +- 600 LT/wk -> Endgame 25,313 +- 800 LT/wk (+35.0% +- 1.5%)
 *    - Combined:  Early 37,500 +- 1,200 LT/wk -> Endgame 50,625 +- 1,600 LT/wk (+35.0% +- 1.5%)
 * 6. Discord Embed Guardrail: 0 raw Unicode pictographs, flush `•` & single-level `\u00A0\u00A0↳`.
 * 7. Migration SQL dry-run: public.user_truytinh_state, public.user_batdiep_state, RLS, REVOKE/GRANT, sync triggers.
 * 8. Express router smoke tests for all 8 `/api/v30/{truytinh,batdiep}/*` endpoints + `?bg=1` & `x-api-key`.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';

import {
  DAILY_MODE_UNLOCK_LEVEL,
  DAILY_MODE_INITIAL_CAPITAL_LT,
  DAILY_MODE_MAX_MULT,
  DAILY_MODE_EXTERNAL_ROLE_LT_FACTOR,
  DAILY_MODE_RESET_TZ,
  TRUYTINH_DAILY_TURNS,
  TRUYTINH_JAR_CAP_HOURS,
  TRUYTINH_JAR_MIN_CLAIM_HOURS,
  TRUYTINH_JAR_LT_PER_HOUR,
  TRUYTINH_QUADRANTS,
  TRUYTINH_CONSTELLATIONS,
  TRUYTINH_OMENS,
  TRUYTINH_ACTIONS,
  TRUYTINH_TOOL_TIERS,
  BATDIEP_DAILY_TURNS,
  BATDIEP_CHIME_SLOTS,
  BATDIEP_CHIME_CAP_HOURS,
  BATDIEP_CHIME_MIN_CLAIM_HOURS,
  BATDIEP_SEASONS,
  BATDIEP_BUTTERFLIES,
  BATDIEP_RHYTHMS,
  BATDIEP_ACTIONS,
  BATDIEP_NET_TIERS,
  createSeededRng,
  getCurrentBatdiepSeason,
  resolveTruytinhActionResonance,
  resolveBatdiepActionResonance,
  computeDailyModeInternalMultiplier,
} from '../../src/data/v30DailyModesCatalog.js';

import {
  __setSupabaseMockForTruytinh,
  __resetTruytinhTestStore,
  getTruytinhHub,
  observeTruytinh,
  claimTruytinhJar,
  upgradeTruytinhTool,
  simulateTruytinhWeek,
} from '../../src/services/truytinhService.js';

import {
  __setSupabaseMockForBatdiep,
  __resetBatdiepTestStore,
  getBatdiepHub,
  catchBatdiep,
  claimBatdiepChime,
  upgradeBatdiepNet,
  simulateBatdiepWeek,
} from '../../src/services/batdiepService.js';

import {
  V30_DAILY_ECONOMY_TABLES,
  buildV30EconomyModesMigrationStatements,
  runMigration as runV30EconomyMigration,
} from '../../scripts/migrate_v3_0_economy_modes.mjs';

import app from '../../src/server.js';

const RAW_UNICODE_PICTOGRAPH_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]|\p{Extended_Pictographic}/u;

function assertNoRawUnicode(text, label) {
  const s = String(text || '');
  assert.ok(!/\bundefined\b/i.test(s), `${label}: contains undefined`);
  assert.ok(!/\bNaN\b/.test(s), `${label}: contains NaN`);
  const stripped = s.replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, '');
  const match = stripped.match(RAW_UNICODE_PICTOGRAPH_RE);
  assert.equal(Boolean(match), false, `${label}: raw Unicode pictograph '${match?.[0] || ''}' found in "${s.slice(0, 120)}"`);
}

function assertCleanDiscordPayload(payload, label) {
  assert.ok(payload && typeof payload === 'object', `${label}: payload must be object`);
  assertNoRawUnicode(payload.title, `${label}.title`);
  assertNoRawUnicode(payload.description, `${label}.description`);
  assertNoRawUnicode(payload.message, `${label}.message`);

  for (const line of String(payload.description || '').split('\n')) {
    assert.ok(!line.startsWith('\u00A0\u00A0\u00A0\u00A0↳'), `${label}: 2-level indent found in line '${line}'`);
    assert.ok(!/^\s+•\s/.test(line), `${label}: indented top-level bullet found in line '${line}'`);
  }

  if (Array.isArray(payload.embeds)) {
    for (let i = 0; i < payload.embeds.length; i += 1) {
      const emb = payload.embeds[i];
      assertNoRawUnicode(emb?.title, `${label}.embeds[${i}].title`);
      assertNoRawUnicode(emb?.description, `${label}.embeds[${i}].description`);
      if (emb?.footer?.text) assertNoRawUnicode(emb.footer.text, `${label}.embeds[${i}].footer`);
      if (Array.isArray(emb?.fields)) {
        for (let j = 0; j < emb.fields.length; j += 1) {
          assertNoRawUnicode(emb.fields[j]?.name, `${label}.embeds[${i}].fields[${j}].name`);
          assertNoRawUnicode(emb.fields[j]?.value, `${label}.embeds[${i}].fields[${j}].value`);
        }
      }
    }
  }

  if (Array.isArray(payload.components)) {
    for (let i = 0; i < payload.components.length; i += 1) {
      const row = payload.components[i];
      for (let j = 0; j < (row?.components || []).length; j += 1) {
        const comp = row.components[j];
        if (comp?.label) assertNoRawUnicode(comp.label, `${label}.components[${i}][${j}].label`);
      }
    }
  }
}

function createDailyModesMockSupabase(seed = {}) {
  const tables = {
    users: new Map((seed.users || []).map((r) => [String(r.user_id), { ...r }])),
    user_pets: [...(seed.user_pets || [])],
    user_roles: [...(seed.user_roles || [])],
    user_truytinh_state: new Map((seed.user_truytinh_state || []).map((r) => [String(r.user_id), { ...r }])),
    user_batdiep_state: new Map((seed.user_batdiep_state || []).map((r) => [String(r.user_id), { ...r }])),
  };
  const rpcCalls = [];

  function clone(v) {
    return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
  }

  function getRows(tableName) {
    const store = tables[tableName];
    if (!store) return [];
    if (store instanceof Map) return [...store.values()].map(clone);
    return store.map(clone);
  }

  function upsertRow(tableName, row) {
    const store = tables[tableName];
    if (!store) return clone(row);
    if (store instanceof Map) {
      const key = String(row.user_id);
      const prev = store.get(key) || null;
      const merged = prev ? { ...prev, ...clone(row) } : clone(row);
      store.set(key, merged);
      return clone(merged);
    }
    const copy = clone(row);
    store.push(copy);
    return clone(copy);
  }

  function makeQuery(tableName) {
    const filters = [];
    let action = 'select';
    let writePayload = null;
    let orderCol = null;
    let orderAsc = true;
    let limitCount = null;
    let isSingle = false;
    let isMaybeSingle = false;

    const builder = {
      select() { return builder; },
      eq(col, val) { filters.push({ op: 'eq', col, val }); return builder; },
      is(col, val) { filters.push({ op: 'is', col, val }); return builder; },
      order(col, opts = {}) { orderCol = col; orderAsc = opts?.ascending !== false; return builder; },
      limit(n) { limitCount = Number(n); return builder; },
      insert(payload) { action = 'insert'; writePayload = payload; return builder; },
      upsert(payload) { action = 'upsert'; writePayload = payload; return builder; },
      update(payload) { action = 'update'; writePayload = payload; return builder; },
      delete() { action = 'delete'; return builder; },
      single() { isSingle = true; return exec(); },
      maybeSingle() { isMaybeSingle = true; return exec(); },
      then(resolve, reject) { return exec().then(resolve, reject); },
    };

    function matchesFilters(row) {
      return filters.every((f) => {
        if (f.op === 'eq') return row[f.col] === f.val || String(row[f.col]) === String(f.val);
        if (f.op === 'is') return f.val === null ? (row[f.col] === null || row[f.col] === undefined) : row[f.col] === f.val;
        return true;
      });
    }

    async function exec() {
      const firstRow = Array.isArray(writePayload) ? writePayload[0] : writePayload;
      if (
        typeof tables.onBeforeWrite === 'function'
        && (action === 'insert' || action === 'upsert' || action === 'update' || action === 'delete')
      ) {
        await tables.onBeforeWrite({ tableName, action, payload: firstRow, filters, tables });
      }
      if (
        tables.delayOnTable
        && tables.delayOnTable === tableName
        && (!tables.delayOnAction || tables.delayOnAction === action)
        && (typeof tables.delayPredicate !== 'function' || tables.delayPredicate(firstRow, action, tableName))
      ) {
        await new Promise((resolve) => setTimeout(resolve, Number(tables.delayMs || 25)));
      }
      if (tables.throwOnTable && tables.throwOnTable === tableName) {
        const msg = tables.throwMessage || `Mock DB error on ${tableName}`;
        return { data: null, error: { code: 'MOCK_ERR', message: msg } };
      }
      if (action === 'select') {
        let rows = getRows(tableName).filter(matchesFilters);
        if (orderCol) {
          rows.sort((a, b) => {
            if (a[orderCol] === b[orderCol]) return 0;
            const cmp = a[orderCol] > b[orderCol] ? 1 : -1;
            return orderAsc ? cmp : -cmp;
          });
        }
        if (limitCount !== null && Number.isFinite(limitCount)) rows = rows.slice(0, limitCount);
        if (isSingle) {
          if (rows.length === 0) return { data: null, error: { code: 'PGRST116', message: 'Not found' } };
          return { data: rows[0], error: null };
        }
        if (isMaybeSingle) return { data: rows[0] || null, error: null };
        return { data: rows, error: null };
      }
      if (action === 'insert') {
        const list = Array.isArray(writePayload) ? writePayload : [writePayload];
        const store = tables[tableName];
        if (store instanceof Map) {
          for (const row of list) {
            const key = String(row.user_id);
            if (store.has(key)) {
              return { data: null, error: { code: '23505', message: `duplicate key value violates unique constraint "${tableName}_pkey"` } };
            }
          }
        }
        const saved = list.map((row) => upsertRow(tableName, row));
        return { data: isSingle || isMaybeSingle ? (saved[0] || null) : saved, error: null };
      }
      if (action === 'upsert') {
        const list = Array.isArray(writePayload) ? writePayload : [writePayload];
        const saved = list.map((row) => upsertRow(tableName, row));
        return { data: isSingle || isMaybeSingle ? (saved[0] || null) : saved, error: null };
      }
      if (action === 'update') {
        const store = tables[tableName];
        const updated = [];
        if (store instanceof Map) {
          for (const [k, row] of store.entries()) {
            if (matchesFilters(row)) {
              const next = { ...row, ...clone(writePayload) };
              store.set(k, next);
              updated.push(clone(next));
            }
          }
        }
        return { data: isSingle || isMaybeSingle ? (updated[0] || null) : updated, error: null };
      }
      if (action === 'delete') {
        const store = tables[tableName];
        const deleted = [];
        if (store instanceof Map) {
          for (const [k, row] of [...store.entries()]) {
            if (matchesFilters(row)) {
              deleted.push(clone(row));
              store.delete(k);
            }
          }
        }
        return { data: deleted, error: null };
      }
      return { data: [], error: null };
    }

    return builder;
  }

  return {
    _tables: tables,
    _rpcCalls: rpcCalls,
    from(tableName) {
      return makeQuery(tableName);
    },
    async rpc(fnName, params) {
      rpcCalls.push({ fnName, params: clone(params) });
      if (tables.rpcError && (!tables.rpcErrorFn || tables.rpcErrorFn === fnName)) {
        return { data: null, error: clone(tables.rpcError) };
      }
      if (fnName === 'rpc_adjust_user_lt') {
        const uid = String(params.p_user_id);
        const delta = Number(params.p_delta);
        const user = tables.users.get(uid);
        if (!user) return { data: [{ ok: false, new_balance: null, error: 'USER_NOT_FOUND' }], error: null };
        const next = Number(user.linh_thach || 0) + delta;
        if (delta < 0 && next < 0) return { data: [{ ok: false, new_balance: Number(user.linh_thach || 0), error: 'INSUFFICIENT_LT' }], error: null };
        user.linh_thach = next;
        tables.users.set(uid, user);
        return { data: [{ ok: true, new_balance: next, error: null }], error: null };
      }
      return { data: null, error: { code: 'PGRST202', message: `Unknown mock RPC ${fnName}` } };
    },
  };
}

test('1. Catalog invariants: exact counts, Lv.1+ 0 LT capital, 1.350x hard cap & 0 raw Unicode', () => {
  assert.equal(DAILY_MODE_UNLOCK_LEVEL, 1);
  assert.equal(DAILY_MODE_INITIAL_CAPITAL_LT, 0);
  assert.equal(DAILY_MODE_MAX_MULT, 1.35);
  assert.equal(DAILY_MODE_EXTERNAL_ROLE_LT_FACTOR, 0);
  assert.equal(DAILY_MODE_RESET_TZ, 'Asia/Ho_Chi_Minh');

  assert.equal(TRUYTINH_DAILY_TURNS, 8);
  assert.equal(TRUYTINH_JAR_CAP_HOURS, 12);
  assert.equal(TRUYTINH_JAR_MIN_CLAIM_HOURS, 1);
  assert.equal(TRUYTINH_QUADRANTS.length, 4);
  assert.equal(TRUYTINH_CONSTELLATIONS.length, 28);
  assert.equal(new Set(TRUYTINH_CONSTELLATIONS.map((c) => c.id)).size, 28);
  for (const q of TRUYTINH_QUADRANTS) {
    assert.equal(TRUYTINH_CONSTELLATIONS.filter((c) => c.quadrant === q.id).length, 7);
    assertNoRawUnicode(q.name, `quadrant.${q.id}`);
  }
  assert.equal(TRUYTINH_OMENS.length, 3);
  assert.equal(TRUYTINH_ACTIONS.length, 3);
  assert.equal(TRUYTINH_TOOL_TIERS.length, 5);
  for (let i = 0; i < TRUYTINH_TOOL_TIERS.length; i += 1) {
    assert.equal(TRUYTINH_TOOL_TIERS[i].tier, i + 1);
    assert.equal(TRUYTINH_TOOL_TIERS[i].cost_lt, 0);
    assertNoRawUnicode(TRUYTINH_TOOL_TIERS[i].name, `truytinh.tier.${i + 1}`);
  }

  // Omen counter-action resonance matrix (1.20 optimal / 1.00 neutral / 0.85 mismatch)
  assert.equal(resolveTruytinhActionResonance('sao_bang', 'thu_tinh_vong').multiplier, 1.2);
  assert.equal(resolveTruytinhActionResonance('nguyet_hoa', 'ngung_nguyet_kinh').multiplier, 1.2);
  assert.equal(resolveTruytinhActionResonance('tinh_van', 'dan_thien_khi').multiplier, 1.2);
  for (const omen of TRUYTINH_OMENS) {
    const mults = TRUYTINH_ACTIONS.map((a) => resolveTruytinhActionResonance(omen.id, a.id).multiplier).sort((a, b) => a - b);
    assert.deepEqual(mults, [0.85, 1.0, 1.2], `Omen ${omen.id} must have 0.85/1.00/1.20 resonances`);
  }

  assert.equal(BATDIEP_DAILY_TURNS, 12);
  assert.equal(BATDIEP_CHIME_SLOTS, 2);
  assert.equal(BATDIEP_CHIME_CAP_HOURS, 6);
  assert.equal(BATDIEP_CHIME_MIN_CLAIM_HOURS, 1);
  assert.equal(BATDIEP_SEASONS.length, 4);
  assert.deepEqual(BATDIEP_SEASONS.map((s) => s.id), ['xuan', 'ha', 'thu', 'dong']);
  assert.equal(BATDIEP_BUTTERFLIES.length, 40);
  assert.equal(new Set(BATDIEP_BUTTERFLIES.map((b) => b.id)).size, 40);
  for (const s of BATDIEP_SEASONS) {
    assert.equal(BATDIEP_BUTTERFLIES.filter((b) => b.season === s.id).length, 10);
    assertNoRawUnicode(s.name, `season.${s.id}`);
  }
  assert.equal(BATDIEP_RHYTHMS.length, 3);
  assert.equal(BATDIEP_ACTIONS.length, 3);
  assert.equal(BATDIEP_NET_TIERS.length, 5);
  for (let i = 0; i < BATDIEP_NET_TIERS.length; i += 1) {
    assert.equal(BATDIEP_NET_TIERS[i].tier, i + 1);
    assert.equal(BATDIEP_NET_TIERS[i].cost_lt, 0);
    assertNoRawUnicode(BATDIEP_NET_TIERS[i].name, `batdiep.tier.${i + 1}`);
  }

  assert.equal(resolveBatdiepActionResonance('dau_nhuy', 'vot_nhe').multiplier, 1.2);
  assert.equal(resolveBatdiepActionResonance('luon_gio', 'don_gio').multiplier, 1.2);
  assert.equal(resolveBatdiepActionResonance('an_suong', 'chieu_huong').multiplier, 1.2);
  for (const r of BATDIEP_RHYTHMS) {
    const mults = BATDIEP_ACTIONS.map((a) => resolveBatdiepActionResonance(r.id, a.id).multiplier).sort((a, b) => a - b);
    assert.deepEqual(mults, [0.85, 1.0, 1.2], `Rhythm ${r.id} must have 0.85/1.00/1.20 resonances`);
  }

  // Internal multiplier bounds & clamping
  const earlyTt = computeDailyModeInternalMultiplier({ mode: 'truytinh', tier: 1, codexCount: 0, playerLevel: 1 });
  const endTt = computeDailyModeInternalMultiplier({ mode: 'truytinh', tier: 5, codexCount: 28, playerLevel: 100 });
  const overTt = computeDailyModeInternalMultiplier({ mode: 'truytinh', tier: 99, codexCount: 999, playerLevel: 999, roleLtMultiplier: 3.0 });
  assert.equal(earlyTt.multiplier, 1.0);
  assert.equal(endTt.multiplier, 1.35);
  assert.equal(overTt.multiplier, 1.35);

  const earlyBd = computeDailyModeInternalMultiplier({ mode: 'batdiep', tier: 1, codexCount: 0, playerLevel: 1 });
  const endBd = computeDailyModeInternalMultiplier({ mode: 'batdiep', tier: 5, codexCount: 40, playerLevel: 100 });
  const overBd = computeDailyModeInternalMultiplier({ mode: 'batdiep', tier: 99, codexCount: 999, playerLevel: 999, roleLtMultiplier: 3.0 });
  assert.equal(earlyBd.multiplier, 1.0);
  assert.equal(endBd.multiplier, 1.35);
  assert.equal(overBd.multiplier, 1.35);
});

test('2. /truytinh gameplay loop: Lv.1 0 LT access, 8 turns/day, 12h jar, Tinh Huy upgrades (0 LT), UTC+7 reset & 0% role bonus', async () => {
  const uid = '111222333444555666';
  const day1 = new Date('2026-12-16T16:50:00.000Z'); // 2026-12-16 23:50 UTC+7
  const day1Plus6h = new Date(day1.getTime() + 6 * 3600_000);
  const day1Plus20h = new Date(day1.getTime() + 20 * 3600_000);
  const day2 = new Date('2026-12-16T17:05:00.000Z'); // 2026-12-17 00:05 UTC+7

  const db = createDailyModesMockSupabase({
    users: [{ user_id: uid, username: 'StarNewbie', level: 1, linh_thach: 0 }],
    user_roles: [{ user_id: uid, role_id: '1573185998857183253', is_equipped: true }], // High %LT Discord role
  });
  __setSupabaseMockForTruytinh(db);

  try {
    const hub = await getTruytinhHub(uid, { now: day1 });
    assert.equal(hub.success, true);
    assert.equal(hub.state.tool_tier, 1);
    assert.equal(hub.state.turns_remaining, 8);
    assert.equal(hub.internal_multiplier, 1.0);
    assert.equal(hub.external_role_lt_bonus_pct, 0);
    assertCleanDiscordPayload(hub, 'truytinh.hub');

    // Run 8 active turns with 0 initial LT
    let totalEarnedLt = 0;
    const rng = createSeededRng(20260401);
    for (let i = 0; i < 8; i += 1) {
      const res = await observeTruytinh(uid, 'thu_tinh_vong', { now: day1, rng, roleLtMultiplier: 3.0 });
      assert.equal(res.success, true, `Turn ${i + 1} failed: ${res.error}`);
      assert.ok(res.lt_gained > 0);
      assert.ok(res.tinh_huy_gained > 0);
      assert.equal(res.external_role_lt_bonus_pct, 0);
      totalEarnedLt += res.lt_gained;
      assertCleanDiscordPayload(res, `truytinh.observe.${i + 1}`);
    }
    assert.equal(db._tables.users.get(uid).linh_thach, totalEarnedLt);

    // 9th turn on same UTC+7 day must be blocked
    const turn9 = await observeTruytinh(uid, 'thu_tinh_vong', { now: day1, rng });
    assert.equal(turn9.success, false);
    assert.equal(turn9.error, 'DAILY_TURNS_EXHAUSTED');
    assert.equal(db._tables.users.get(uid).linh_thach, totalEarnedLt);
    assertCleanDiscordPayload(turn9, 'truytinh.exhausted');

    // Passive jar < 1h rejected
    const jarEarly = await claimTruytinhJar(uid, { now: new Date(day1.getTime() + 30 * 60_000) });
    assert.equal(jarEarly.success, false);
    assert.equal(jarEarly.error, 'JAR_NOT_READY');
    assertCleanDiscordPayload(jarEarly, 'truytinh.jar_not_ready');

    // Passive jar at 6h pays proportional 6h
    const jar6h = await claimTruytinhJar(uid, { now: day1Plus6h });
    assert.equal(jar6h.success, true);
    assert.equal(jar6h.hours_claimed, 6);
    assert.ok(jar6h.lt_gained > 0);
    assertCleanDiscordPayload(jar6h, 'truytinh.jar_6h');

    // Passive jar at +20h after last claim is strictly capped at 12h
    const jar20h = await claimTruytinhJar(uid, { now: new Date(day1Plus6h.getTime() + 20 * 3600_000) });
    assert.equal(jar20h.success, true);
    assert.equal(jar20h.hours_claimed, 12);
    assert.equal(jar20h.lt_gained, Math.round(12 * TRUYTINH_JAR_LT_PER_HOUR * jar20h.internal_multiplier));
    assert.ok(Math.abs(jar20h.lt_gained - jar6h.lt_gained * 2) <= 1);

    // Upgrade tool consumes ONLY tinh_huy (0 LT spent!)
    const ltBeforeUpgrade = db._tables.users.get(uid).linh_thach;
    const stateRow = db._tables.user_truytinh_state.get(uid);
    stateRow.tinh_huy = 10;
    db._tables.user_truytinh_state.set(uid, stateRow);
    const upFail = await upgradeTruytinhTool(uid, { now: day1Plus20h });
    assert.equal(upFail.success, false);
    assert.equal(upFail.error, 'INSUFFICIENT_TINH_HUY');
    assert.equal(upFail.cost_lt, 0);
    assertCleanDiscordPayload(upFail, 'truytinh.upgrade_insufficient');

    stateRow.tinh_huy = 5000;
    db._tables.user_truytinh_state.set(uid, stateRow);

    const upRes = await upgradeTruytinhTool(uid, { now: day1Plus20h });
    assert.equal(upRes.success, true);
    assert.equal(upRes.new_tier, 2);
    assert.equal(upRes.cost_lt, 0);
    assert.ok(upRes.cost_tinh_huy > 0);
    assert.equal(db._tables.users.get(uid).linh_thach, ltBeforeUpgrade, 'Upgrade must spend 0 LT');
    assertCleanDiscordPayload(upRes, 'truytinh.upgrade');

    // Upgrade through Tier 5 -> Tier 6 must reject MAX_TOOL_TIER with 0 LT spent
    for (let t = 3; t <= 5; t += 1) {
      const r = await upgradeTruytinhTool(uid, { now: day1Plus20h });
      assert.equal(r.success, true);
      assert.equal(r.new_tier, t);
      assert.equal(r.cost_lt, 0);
    }
    const maxTierErr = await upgradeTruytinhTool(uid, { now: day1Plus20h });
    assert.equal(maxTierErr.success, false);
    assert.equal(maxTierErr.error, 'MAX_TOOL_TIER');
    assert.equal(db._tables.users.get(uid).linh_thach, ltBeforeUpgrade);
    assertCleanDiscordPayload(maxTierErr, 'truytinh.upgrade_max');

    // Reset tier back to 2 for day2 assertion below
    const stResetTier = db._tables.user_truytinh_state.get(uid);
    stResetTier.tool_tier = 2;
    db._tables.user_truytinh_state.set(uid, stResetTier);

    // UTC+7 lazy daily reset resets turns while preserving tool_tier, tinh_huy, codex
    const hubDay2 = await getTruytinhHub(uid, { now: day2 });
    assert.equal(hubDay2.success, true);
    assert.equal(hubDay2.state.turns_used_today, 0);
    assert.equal(hubDay2.state.turns_remaining, 8);
    assert.equal(hubDay2.state.tool_tier, 2);

    // Verify 0.00% external %LT role bonus leakage by comparing identical seeded runs (role 1.0 vs 3.0)
    const uidA = '100000000000000001';
    const uidB = '100000000000000002';
    db._tables.users.set(uidA, { user_id: uidA, username: 'NoRole', level: 1, linh_thach: 0 });
    db._tables.users.set(uidB, { user_id: uidB, username: 'MaxRole', level: 1, linh_thach: 0 });
    db._tables.user_roles.push({ user_id: uidB, role_id: '1573185998857183253', is_equipped: true });

    const rA = await observeTruytinh(uidA, 'thu_tinh_vong', { now: day1, rng: createSeededRng(777), roleLtMultiplier: 1.0 });
    const rB = await observeTruytinh(uidB, 'thu_tinh_vong', { now: day1, rng: createSeededRng(777), roleLtMultiplier: 3.0 });
    assert.equal(rA.lt_gained, rB.lt_gained, 'External %LT Role multiplier must have 0.00% effect on /truytinh');
  } finally {
    __resetTruytinhTestStore();
  }
});

test('3. /batdiep gameplay loop: Lv.1 0 LT access, 12 turns/day, 4 seasons, twin 6h chimes, Phan Tien upgrades (0 LT) & 0% role bonus', async () => {
  const uid = '222333444555666777';
  const day1 = new Date('2026-12-16T16:50:00.000Z'); // 2026-12-16 23:50 UTC+7
  const day2 = new Date('2026-12-16T17:05:00.000Z'); // 2026-12-17 00:05 UTC+7

  const db = createDailyModesMockSupabase({
    users: [{ user_id: uid, username: 'ButterflyNewbie', level: 1, linh_thach: 0 }],
    user_roles: [{ user_id: uid, role_id: '1573185998857183253', is_equipped: true }],
  });
  __setSupabaseMockForBatdiep(db);

  try {
    // Verify 4-season weekly rotation covers all 4 seasons
    const seenSeasons = new Set();
    for (let w = 0; w < 4; w += 1) {
      const s = getCurrentBatdiepSeason(new Date(day1.getTime() + w * 7 * 86400_000));
      seenSeasons.add(s.id);
    }
    assert.deepEqual([...seenSeasons].sort(), ['dong', 'ha', 'thu', 'xuan']);

    const hub = await getBatdiepHub(uid, { now: day1 });
    assert.equal(hub.success, true);
    assert.equal(hub.state.net_tier, 1);
    assert.equal(hub.state.turns_remaining, 12);
    assert.equal(hub.internal_multiplier, 1.0);
    assert.equal(hub.external_role_lt_bonus_pct, 0);
    assertCleanDiscordPayload(hub, 'batdiep.hub');

    let totalEarnedLt = 0;
    const rng = createSeededRng(20260402);
    for (let i = 0; i < 12; i += 1) {
      const res = await catchBatdiep(uid, 'vot_nhe', { now: day1, rng, roleLtMultiplier: 3.0 });
      assert.equal(res.success, true, `Catch ${i + 1} failed: ${res.error}`);
      assert.ok(res.lt_gained > 0);
      assert.ok(res.phan_tien_gained > 0);
      assert.equal(res.butterfly.season, hub.season.id);
      assert.equal(res.external_role_lt_bonus_pct, 0);
      totalEarnedLt += res.lt_gained;
      assertCleanDiscordPayload(res, `batdiep.catch.${i + 1}`);
    }
    assert.equal(db._tables.users.get(uid).linh_thach, totalEarnedLt);

    // 13th turn rejected
    const turn13 = await catchBatdiep(uid, 'vot_nhe', { now: day1, rng });
    assert.equal(turn13.success, false);
    assert.equal(turn13.error, 'DAILY_TURNS_EXHAUSTED');
    assertCleanDiscordPayload(turn13, 'batdiep.exhausted');

    // Twin chimes < 1h rejected
    const chimeEarly = await claimBatdiepChime(uid, { now: new Date(day1.getTime() + 20 * 60_000) });
    assert.equal(chimeEarly.success, false);
    assert.equal(chimeEarly.error, 'CHIME_NOT_READY');
    assertCleanDiscordPayload(chimeEarly, 'batdiep.chime_not_ready');

    // Twin chimes at +10h strictly capped at 6h each (12 chime-hours total)
    const chime10h = await claimBatdiepChime(uid, { now: new Date(day1.getTime() + 10 * 3600_000) });
    assert.equal(chime10h.success, true);
    assert.equal(chime10h.chimes_claimed.length, 2);
    assert.equal(chime10h.total_hours_claimed, 12);
    assert.ok(chime10h.lt_gained > 0);
    assertCleanDiscordPayload(chime10h, 'batdiep.chime_10h');

    // Upgrade net consumes ONLY phan_tien (0 LT spent!)
    const ltBeforeUpgrade = db._tables.users.get(uid).linh_thach;
    const st = db._tables.user_batdiep_state.get(uid);
    st.phan_tien = 6000;
    db._tables.user_batdiep_state.set(uid, st);

    const upRes = await upgradeBatdiepNet(uid, { now: day1 });
    assert.equal(upRes.success, true);
    assert.equal(upRes.new_tier, 2);
    assert.equal(upRes.cost_lt, 0);
    assert.ok(upRes.cost_phan_tien > 0);
    assert.equal(db._tables.users.get(uid).linh_thach, ltBeforeUpgrade, 'Net upgrade must spend 0 LT');
    assertCleanDiscordPayload(upRes, 'batdiep.upgrade');

    // UTC+7 lazy reset
    const hubDay2 = await getBatdiepHub(uid, { now: day2 });
    assert.equal(hubDay2.success, true);
    assert.equal(hubDay2.state.turns_used_today, 0);
    assert.equal(hubDay2.state.turns_remaining, 12);
    assert.equal(hubDay2.state.net_tier, 2);

    // 0.00% external %LT role bonus leakage verification
    const uidA = '200000000000000001';
    const uidB = '200000000000000002';
    db._tables.users.set(uidA, { user_id: uidA, username: 'NoRole', level: 1, linh_thach: 0 });
    db._tables.users.set(uidB, { user_id: uidB, username: 'MaxRole', level: 1, linh_thach: 0 });
    const cA = await catchBatdiep(uidA, 'vot_nhe', { now: day1, rng: createSeededRng(888), roleLtMultiplier: 1.0 });
    const cB = await catchBatdiep(uidB, 'vot_nhe', { now: day1, rng: createSeededRng(888), roleLtMultiplier: 3.0 });
    assert.equal(cA.lt_gained, cB.lt_gained, 'External %LT Role multiplier must have 0.00% effect on /batdiep');
  } finally {
    __resetBatdiepTestStore();
  }
});

test('4. Deterministic 10,000-week Monte Carlo calibration (-25%): Early 37.5k +- 1.2k -> Endgame 50.625k +- 1.6k (+35.0% +- 1.5%) & 0% role leakage', () => {
  const WEEKS = 10_000;

  let ttEarlySum = 0;
  let ttEndSum = 0;
  let ttEndRole3xSum = 0;
  let bdEarlySum = 0;
  let bdEndSum = 0;
  let bdEndRole3xSum = 0;

  const rngTtEarly = createSeededRng(10101);
  const rngTtEndA = createSeededRng(20202);
  const rngTtEndB = createSeededRng(20202);
  const rngBdEarly = createSeededRng(30303);
  const rngBdEndA = createSeededRng(40404);
  const rngBdEndB = createSeededRng(40404);

  for (let w = 0; w < WEEKS; w += 1) {
    const seasonId = BATDIEP_SEASONS[w % 4].id;
    ttEarlySum += simulateTruytinhWeek({ playerLevel: 1, toolTier: 1, codexCount: 0, rng: rngTtEarly }).totalLt;
    ttEndSum += simulateTruytinhWeek({ playerLevel: 100, toolTier: 5, codexCount: 28, roleLtMultiplier: 1.0, rng: rngTtEndA }).totalLt;
    ttEndRole3xSum += simulateTruytinhWeek({ playerLevel: 100, toolTier: 5, codexCount: 28, roleLtMultiplier: 3.0, rng: rngTtEndB }).totalLt;

    bdEarlySum += simulateBatdiepWeek({ playerLevel: 1, netTier: 1, codexCount: 0, seasonId, rng: rngBdEarly }).totalLt;
    bdEndSum += simulateBatdiepWeek({ playerLevel: 100, netTier: 5, codexCount: 40, seasonId, roleLtMultiplier: 1.0, rng: rngBdEndA }).totalLt;
    bdEndRole3xSum += simulateBatdiepWeek({ playerLevel: 100, netTier: 5, codexCount: 40, seasonId, roleLtMultiplier: 3.0, rng: rngBdEndB }).totalLt;
  }

  const ttEarlyMean = ttEarlySum / WEEKS;
  const ttEndMean = ttEndSum / WEEKS;
  const bdEarlyMean = bdEarlySum / WEEKS;
  const bdEndMean = bdEndSum / WEEKS;
  const combinedEarlyMean = ttEarlyMean + bdEarlyMean;
  const combinedEndMean = ttEndMean + bdEndMean;
  const liftPct = ((combinedEndMean - combinedEarlyMean) / combinedEarlyMean) * 100;

  // Individual modes (-25% calibrated: 18,750 -> 25,313 LT/wk)
  assert.ok(ttEarlyMean >= 18_150 && ttEarlyMean <= 19_350, `/truytinh Early mean out of bounds: ${ttEarlyMean.toFixed(1)}`);
  assert.ok(ttEndMean >= 24_500 && ttEndMean <= 26_150, `/truytinh Endgame mean out of bounds: ${ttEndMean.toFixed(1)}`);
  assert.ok(bdEarlyMean >= 18_150 && bdEarlyMean <= 19_350, `/batdiep Early mean out of bounds: ${bdEarlyMean.toFixed(1)}`);
  assert.ok(bdEndMean >= 24_500 && bdEndMean <= 26_150, `/batdiep Endgame mean out of bounds: ${bdEndMean.toFixed(1)}`);

  // Combined Early -> Endgame (-25% calibrated: 37,500 -> 50,625 LT/wk)
  assert.ok(combinedEarlyMean >= 36_300 && combinedEarlyMean <= 38_700, `Combined Early mean out of bounds: ${combinedEarlyMean.toFixed(1)}`);
  assert.ok(combinedEndMean >= 49_000 && combinedEndMean <= 52_250, `Combined Endgame mean out of bounds: ${combinedEndMean.toFixed(1)}`);
  assert.ok(liftPct >= 33.5 && liftPct <= 36.5, `Combined Endgame lift out of bounds: +${liftPct.toFixed(2)}%`);

  // Zero external %LT role leakage
  assert.equal(ttEndRole3xSum, ttEndSum, '/truytinh roleLtMultiplier: 3.0 must equal 1.0');
  assert.equal(bdEndRole3xSum, bdEndSum, '/batdiep roleLtMultiplier: 3.0 must equal 1.0');
});

test('5. Migration dry-run SQL: tables, RLS, REVOKE/GRANT, sync triggers', async () => {
  assert.deepEqual(
    V30_DAILY_ECONOMY_TABLES.map((t) => t.tableName),
    ['user_truytinh_state', 'user_batdiep_state'],
  );

  const dryRes = await runV30EconomyMigration(['--target', 'tuf', '--dry-run']);
  assert.equal(dryRes.mode, 'dry-run');
  assert.equal(dryRes.applied, false);
  assert.ok(dryRes.statementCount >= 8);

  const fullSql = buildV30EconomyModesMigrationStatements('tuf').join('\n');
  assert.match(fullSql, /CREATE TABLE IF NOT EXISTS public\.user_truytinh_state/i);
  assert.match(fullSql, /CREATE TABLE IF NOT EXISTS public\.user_batdiep_state/i);
  assert.match(fullSql, /ALTER TABLE public\.user_truytinh_state ENABLE ROW LEVEL SECURITY/i);
  assert.match(fullSql, /ALTER TABLE public\.user_batdiep_state ENABLE ROW LEVEL SECURITY/i);
  assert.match(fullSql, /REVOKE ALL ON TABLE[\s\S]*public\.user_truytinh_state[\s\S]*FROM PUBLIC/i);
  assert.match(fullSql, /FROM anon/i);
  assert.match(fullSql, /FROM authenticated/i);
  assert.match(fullSql, /TO postgres/i);
  assert.match(fullSql, /TO service_role/i);
  assert.match(fullSql, /trg_sumi_sync_capture/i);
  assert.match(fullSql, /fn_sumi_capture_sync_change\('user_id', 'tuf'\)/i);
});

test('6. Express router smoke test for all 8 /api/v30/{truytinh,batdiep}/* endpoints + ?bg=1 + x-api-key', async () => {
  const uid = '333444555666777888';
  const prevApiKey = process.env.BACKEND_API_KEY;
  process.env.BACKEND_API_KEY = 'v30-task4-test-key';

  const past14h = new Date(Date.now() - 14 * 3600_000).toISOString();
  const db = createDailyModesMockSupabase({
    users: [{ user_id: uid, username: 'RouterTester', level: 1, linh_thach: 0 }],
    user_truytinh_state: [{
      user_id: uid,
      tool_tier: 1,
      tinh_huy: 500,
      daily_date: null,
      turns_used_today: 0,
      current_omen: 'sao_bang',
      jar_started_at: past14h,
      jar_claims_today: 0,
      codex_unlocked: [],
      lifetime_lt: 0,
      lifetime_turns: 0,
    }],
    user_batdiep_state: [{
      user_id: uid,
      net_tier: 1,
      phan_tien: 600,
      daily_date: null,
      turns_used_today: 0,
      current_rhythm: 'dau_nhuy',
      chime_1_started_at: past14h,
      chime_2_started_at: past14h,
      chime_claims_today: 0,
      codex_unlocked: [],
      lifetime_lt: 0,
      lifetime_turns: 0,
    }],
  });
  __setSupabaseMockForTruytinh(db);
  __setSupabaseMockForBatdiep(db);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;
    const authHeaders = { 'content-type': 'application/json', 'x-api-key': 'v30-task4-test-key' };

    // Unauthorized POST blocked with 401 + Cache-Control: no-store
    const unauth = await fetch(`${base}/api/v30/truytinh/observe`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId: uid, action: 'thu_tinh_vong' }),
    });
    assert.equal(unauth.status, 401);
    assert.equal(unauth.headers.get('cache-control'), 'no-store');

    // 1. GET /api/v30/truytinh/hub/:userId (requires x-api-key)
    const r1Unauth = await fetch(`${base}/api/v30/truytinh/hub/${uid}`);
    assert.equal(r1Unauth.status, 401);
    const r1 = await fetch(`${base}/api/v30/truytinh/hub/${uid}`, { headers: authHeaders });
    assert.equal(r1.status, 200);
    const j1 = await r1.json();
    assert.equal(j1.success, true);
    assertCleanDiscordPayload(j1, 'HTTP truytinh/hub');

    // 2. POST /api/v30/truytinh/observe
    const r2 = await fetch(`${base}/api/v30/truytinh/observe`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid, action: 'thu_tinh_vong' }),
    });
    assert.equal(r2.status, 200);
    const j2 = await r2.json();
    assert.equal(j2.success, true);
    assert.ok(j2.lt_gained > 0);
    assertCleanDiscordPayload(j2, 'HTTP truytinh/observe');

    // 3. POST /api/v30/truytinh/claim-jar (first ready -> 200, immediate second -> 400 non-bg / 200 on ?bg=1)
    const r3 = await fetch(`${base}/api/v30/truytinh/claim-jar`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid }),
    });
    assert.equal(r3.status, 200);
    const j3 = await r3.json();
    assert.equal(j3.success, true);
    assert.equal(j3.hours_claimed, 12);
    assertCleanDiscordPayload(j3, 'HTTP truytinh/claim-jar');

    const r3Err = await fetch(`${base}/api/v30/truytinh/claim-jar`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid }),
    });
    assert.equal(r3Err.status, 400);

    const r3Bg = await fetch(`${base}/api/v30/truytinh/claim-jar?bg=1`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid }),
    });
    assert.equal(r3Bg.status, 200);
    const j3Bg = await r3Bg.json();
    assert.equal(j3Bg.success, false);
    assert.equal(j3Bg.error, 'JAR_NOT_READY');
    assertCleanDiscordPayload(j3Bg, 'HTTP truytinh/claim-jar?bg=1');

    // 4. POST /api/v30/truytinh/upgrade-tool
    const r4 = await fetch(`${base}/api/v30/truytinh/upgrade-tool`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid }),
    });
    assert.equal(r4.status, 200);
    const j4 = await r4.json();
    assert.equal(j4.success, true);
    assert.equal(j4.new_tier, 2);
    assert.equal(j4.cost_lt, 0);
    assertCleanDiscordPayload(j4, 'HTTP truytinh/upgrade-tool');

    // 5. GET /api/v30/batdiep/hub/:userId (requires x-api-key)
    const r5Unauth = await fetch(`${base}/api/v30/batdiep/hub/${uid}`);
    assert.equal(r5Unauth.status, 401);
    const r5 = await fetch(`${base}/api/v30/batdiep/hub/${uid}`, { headers: authHeaders });
    assert.equal(r5.status, 200);
    const j5 = await r5.json();
    assert.equal(j5.success, true);
    assertCleanDiscordPayload(j5, 'HTTP batdiep/hub');

    // 6. POST /api/v30/batdiep/catch
    const r6 = await fetch(`${base}/api/v30/batdiep/catch`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid, action: 'vot_nhe' }),
    });
    assert.equal(r6.status, 200);
    const j6 = await r6.json();
    assert.equal(j6.success, true);
    assert.ok(j6.lt_gained > 0);
    assertCleanDiscordPayload(j6, 'HTTP batdiep/catch');

    // 7. POST /api/v30/batdiep/claim-chime (first ready -> 200, second ?bg=1 -> 200 with error)
    const r7 = await fetch(`${base}/api/v30/batdiep/claim-chime`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid }),
    });
    assert.equal(r7.status, 200);
    const j7 = await r7.json();
    assert.equal(j7.success, true);
    assert.equal(j7.total_hours_claimed, 12);
    assertCleanDiscordPayload(j7, 'HTTP batdiep/claim-chime');

    const r7Bg = await fetch(`${base}/api/v30/batdiep/claim-chime?bg=1`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid }),
    });
    assert.equal(r7Bg.status, 200);
    const j7Bg = await r7Bg.json();
    assert.equal(j7Bg.success, false);
    assert.equal(j7Bg.error, 'CHIME_NOT_READY');
    assertCleanDiscordPayload(j7Bg, 'HTTP batdiep/claim-chime?bg=1');

    // 8. POST /api/v30/batdiep/upgrade-net
    const r8 = await fetch(`${base}/api/v30/batdiep/upgrade-net`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid }),
    });
    assert.equal(r8.status, 200);
    const j8 = await r8.json();
    assert.equal(j8.success, true);
    assert.equal(j8.new_tier, 2);
    assert.equal(j8.cost_lt, 0);
    assertCleanDiscordPayload(j8, 'HTTP batdiep/upgrade-net');

    // Concurrency & Rollback safety check:
    // 10 parallel /truytinh/observe requests on a fresh Lv.1 user must settle strictly <= 8 turns!
    const raceUid = '444555666777888999';
    db._tables.users.set(raceUid, { user_id: raceUid, username: 'RaceTester', level: 1, linh_thach: 0 });
    const raceResults = await Promise.all(
      Array.from({ length: 10 }, () => observeTruytinh(raceUid, 'thu_tinh_vong', { rng: createSeededRng(42) })),
    );
    const okCount = raceResults.filter((r) => r.success).length;
    const exhaustedCount = raceResults.filter((r) => !r.success && r.error === 'DAILY_TURNS_EXHAUSTED').length;
    assert.equal(okCount, 8);
    assert.equal(exhaustedCount, 2);
    assert.equal(db._tables.user_truytinh_state.get(raceUid).turns_used_today, 8);

    // Concurrent Hub + Action UTC+7 midnight rollover regression test (must serialize via withGlobalUserLock -> zero lost updates!)
    const rolloverUid = '555666777888999111';
    const prevDay = '2026-12-16';
    const nextMidnight = new Date('2026-12-16T17:05:00.000Z'); // 2026-12-17 00:05 UTC+7
    db._tables.users.set(rolloverUid, { user_id: rolloverUid, username: 'MidnightRacer', level: 50, linh_thach: 0 });
    db._tables.user_truytinh_state.set(rolloverUid, {
      user_id: rolloverUid,
      tool_tier: 2,
      tinh_huy: 100,
      daily_date: prevDay,
      turns_used_today: 8,
      current_omen: 'sao_bang',
      jar_started_at: past14h,
      jar_claims_today: 2,
      codex_unlocked: ['giac_moc_giao'],
      lifetime_lt: 1000,
      lifetime_turns: 8,
    });
    db._tables.user_batdiep_state.set(rolloverUid, {
      user_id: rolloverUid,
      net_tier: 2,
      phan_tien: 120,
      daily_date: prevDay,
      turns_used_today: 12,
      current_rhythm: 'dau_nhuy',
      chime_1_started_at: past14h,
      chime_2_started_at: past14h,
      chime_claims_today: 4,
      codex_unlocked: ['bd_xuan_dao_hoa'],
      lifetime_lt: 1200,
      lifetime_turns: 12,
    });
    // Targeted delay ONLY on hub rollover upsert (`turns_used_today === 0`), while action upserts
    // (`turns_used_today > 0`) execute in 0ms. An unlocked hub would wake after 25ms and clobber
    // the committed action back to `turns_used_today === 0`.
    let ttDelayedHubUpserts = 0;
    db._tables.delayOnTable = 'user_truytinh_state';
    db._tables.delayOnAction = 'update';
    db._tables.delayMs = 25;
    db._tables.delayPredicate = (payload) => {
      if (payload?.turns_used_today === 0) {
        ttDelayedHubUpserts += 1;
        return true;
      }
      return false;
    };
    const [ttHubRace, ttObsRace] = await Promise.all([
      getTruytinhHub(rolloverUid, { now: nextMidnight, rng: createSeededRng(501) }),
      observeTruytinh(rolloverUid, 'thu_tinh_vong', { now: nextMidnight, rng: createSeededRng(502) }),
    ]);
    assert.equal(ttHubRace.success, true);
    assert.equal(ttObsRace.success, true);
    assert.equal(ttDelayedHubUpserts, 1, 'Expected targeted 25ms delay to fire on /truytinh hub rollover upsert');
    const ttAfter = db._tables.user_truytinh_state.get(rolloverUid);
    assert.equal(ttAfter.daily_date, '2026-12-17');
    assert.equal(ttAfter.turns_used_today, 1, 'Hub rollover must NEVER clobber concurrent observeTruytinh turn!');
    assert.equal(ttAfter.lifetime_turns, 9);
    assert.ok(ttAfter.tinh_huy > 100, 'Hub rollover must NEVER clobber newly earned tinh_huy!');

    let bdDelayedHubUpserts = 0;
    db._tables.delayOnTable = 'user_batdiep_state';
    db._tables.delayPredicate = (payload) => {
      if (payload?.turns_used_today === 0) {
        bdDelayedHubUpserts += 1;
        return true;
      }
      return false;
    };
    const [bdHubRace, bdCatchRace] = await Promise.all([
      getBatdiepHub(rolloverUid, { now: nextMidnight, rng: createSeededRng(601) }),
      catchBatdiep(rolloverUid, 'vot_nhe', { now: nextMidnight, rng: createSeededRng(602) }),
    ]);
    assert.equal(bdHubRace.success, true);
    assert.equal(bdCatchRace.success, true);
    assert.equal(bdDelayedHubUpserts, 1, 'Expected targeted 25ms delay to fire on /batdiep hub rollover upsert');
    const bdAfter = db._tables.user_batdiep_state.get(rolloverUid);
    assert.equal(bdAfter.daily_date, '2026-12-17');
    assert.equal(bdAfter.turns_used_today, 1, 'Hub rollover must NEVER clobber concurrent catchBatdiep turn!');
    assert.equal(bdAfter.lifetime_turns, 13);
    assert.ok(bdAfter.phan_tien > 120, 'Hub rollover must NEVER clobber newly earned phan_tien!');
    db._tables.delayOnTable = null;
    db._tables.delayOnAction = null;
    db._tables.delayPredicate = null;

    // DB & infra failure sanitization check on HTTP endpoint (must NEVER leak internal DB/network error text)
    for (const rawInternalMsg of [
      'Mock DB error on user_truytinh_state',
      'connect ECONNREFUSED 127.0.0.1:5435',
    ]) {
      db._tables.throwOnTable = 'user_truytinh_state';
      db._tables.throwMessage = rawInternalMsg;
      const errRes = await fetch(`${base}/api/v30/truytinh/hub/${uid}`, { headers: authHeaders });
      assert.equal(errRes.status, 500);
      const errJson = await errRes.json();
      assert.equal(errJson.success, false);
      assert.equal(errJson.error, 'TRUYTINH_HUB_FAILED');
      for (const field of ['message', 'description', 'body_text']) {
        const val = String(errJson[field] || '');
        assert.ok(!val.includes('Mock DB error'), `HTTP 500 ${field} leaked Mock DB error`);
        assert.ok(!val.includes('user_truytinh_state'), `HTTP 500 ${field} leaked table name`);
        assert.ok(!val.includes('ECONNREFUSED'), `HTTP 500 ${field} leaked ECONNREFUSED`);
        assert.ok(!val.includes('127.0.0.1:5435'), `HTTP 500 ${field} leaked internal port`);
      }
      assertCleanDiscordPayload(errJson, 'HTTP truytinh/hub 500');
    }
    db._tables.throwOnTable = null;
    db._tables.throwMessage = null;
  } finally {
    await new Promise((resolve) => server.close(resolve));
    __resetTruytinhTestStore();
    __resetBatdiepTestStore();
    if (prevApiKey === undefined) delete process.env.BACKEND_API_KEY;
    else process.env.BACKEND_API_KEY = prevApiKey;
  }
});

test('7. Write-Ahead Optimistic CAS concurrency guard on /truytinh & /batdiep: 409 CONCURRENT_STATE_CONFLICT with 0 double LT minted/debited + compensating restore', async () => {
  const now = new Date('2026-12-17T10:00:00.000Z');
  const past6h = new Date(now.getTime() - 6 * 3_600_000).toISOString();
  const uid = '777888999000111222';
  const freshUid = '777888999000111223';

  const db = createDailyModesMockSupabase({
    users: [
      { user_id: uid, username: 'CasDailyTester', level: 50, linh_thach: 10_000 },
      { user_id: freshUid, username: 'CasFreshDaily', level: 10, linh_thach: 5_000 },
    ],
    user_truytinh_state: [{
      user_id: uid,
      tool_tier: 1,
      tinh_huy: 500,
      daily_date: '2026-12-17',
      turns_used_today: 0,
      current_omen: 'sao_bang',
      jar_started_at: past6h,
      jar_claims_today: 0,
      codex_unlocked: [],
      lifetime_lt: 0,
      lifetime_turns: 0,
      updated_at: '2026-12-17T09:00:00.000Z',
    }],
    user_batdiep_state: [{
      user_id: uid,
      net_tier: 1,
      phan_tien: 500,
      daily_date: '2026-12-17',
      turns_used_today: 0,
      current_rhythm: 'dau_nhuy',
      chime_1_started_at: past6h,
      chime_2_started_at: past6h,
      chime_claims_today: 0,
      codex_unlocked: [],
      lifetime_lt: 0,
      lifetime_turns: 0,
      updated_at: '2026-12-17T09:00:00.000Z',
    }],
  });
  __setSupabaseMockForTruytinh(db);
  __setSupabaseMockForBatdiep(db);

  try {
    // Helper: simulate concurrent node advancing updated_at right before CAS update
    const bumpUpdatedAtOnUpdate = (targetTable) => {
      let fired = false;
      db._tables.onBeforeWrite = ({ tableName, action, tables }) => {
        if (!fired && tableName === targetTable && action === 'update') {
          fired = true;
          const row = tables[tableName].get(uid);
          if (row) {
            row.updated_at = '2026-12-17T09:59:59.999Z';
            tables[tableName].set(uid, row);
          }
        }
      };
    };

    // 7a. observeTruytinh stale updated_at -> 409 CONCURRENT_STATE_CONFLICT, 0 LT minted, 0 RPC calls!
    const rpcCountBeforeObs = db._rpcCalls.length;
    bumpUpdatedAtOnUpdate('user_truytinh_state');
    const obsConflict = await observeTruytinh(uid, 'thu_tinh_vong', { now, rng: createSeededRng(1) });
    assert.equal(obsConflict.ok, false);
    assert.equal(obsConflict.success, false);
    assert.equal(obsConflict.status, 409);
    assert.equal(obsConflict.error, 'CONCURRENT_STATE_CONFLICT');
    assert.equal(db._tables.users.get(uid).linh_thach, 10_000, 'Conflicted observeTruytinh MUST mint 0 LT');
    assert.equal(db._rpcCalls.length, rpcCountBeforeObs, 'Write-Ahead CAS must reject BEFORE calling rpc_adjust_user_lt');
    assertCleanDiscordPayload(obsConflict, 'truytinh.observe.conflict');

    // 7b. claimTruytinhJar stale updated_at -> 409, 0 LT minted!
    db._tables.user_truytinh_state.get(uid).updated_at = '2026-12-17T09:10:00.000Z';
    bumpUpdatedAtOnUpdate('user_truytinh_state');
    const jarConflict = await claimTruytinhJar(uid, { now });
    assert.equal(jarConflict.ok, false);
    assert.equal(jarConflict.success, false);
    assert.equal(jarConflict.status, 409);
    assert.equal(jarConflict.error, 'CONCURRENT_STATE_CONFLICT');
    assert.equal(db._tables.users.get(uid).linh_thach, 10_000, 'Conflicted claimTruytinhJar MUST mint 0 LT');

    // 7c. upgradeTruytinhTool stale updated_at -> 409, 0 Tinh Huy debited!
    db._tables.user_truytinh_state.get(uid).updated_at = '2026-12-17T09:20:00.000Z';
    bumpUpdatedAtOnUpdate('user_truytinh_state');
    const ttUpConflict = await upgradeTruytinhTool(uid, { now });
    assert.equal(ttUpConflict.ok, false);
    assert.equal(ttUpConflict.success, false);
    assert.equal(ttUpConflict.status, 409);
    assert.equal(ttUpConflict.error, 'CONCURRENT_STATE_CONFLICT');
    assert.equal(db._tables.user_truytinh_state.get(uid).tool_tier, 1);
    assert.equal(db._tables.user_truytinh_state.get(uid).tinh_huy, 500);

    // 7d. catchBatdiep, claimBatdiepChime, upgradeBatdiepNet stale updated_at -> 409, 0 LT minted, 0 Phấn Tiên debited!
    const rpcCountBeforeBd = db._rpcCalls.length;
    bumpUpdatedAtOnUpdate('user_batdiep_state');
    const catchConflict = await catchBatdiep(uid, 'vot_nhe', { now, rng: createSeededRng(2) });
    assert.equal(catchConflict.ok, false);
    assert.equal(catchConflict.success, false);
    assert.equal(catchConflict.status, 409);
    assert.equal(catchConflict.error, 'CONCURRENT_STATE_CONFLICT');
    assert.equal(db._tables.users.get(uid).linh_thach, 10_000);
    assert.equal(db._rpcCalls.length, rpcCountBeforeBd);

    db._tables.user_batdiep_state.get(uid).updated_at = '2026-12-17T09:10:00.000Z';
    bumpUpdatedAtOnUpdate('user_batdiep_state');
    const chimeConflict = await claimBatdiepChime(uid, { now });
    assert.equal(chimeConflict.ok, false);
    assert.equal(chimeConflict.status, 409);
    assert.equal(chimeConflict.error, 'CONCURRENT_STATE_CONFLICT');
    assert.equal(db._tables.users.get(uid).linh_thach, 10_000);

    db._tables.user_batdiep_state.get(uid).updated_at = '2026-12-17T09:20:00.000Z';
    bumpUpdatedAtOnUpdate('user_batdiep_state');
    const bdUpConflict = await upgradeBatdiepNet(uid, { now });
    assert.equal(bdUpConflict.ok, false);
    assert.equal(bdUpConflict.status, 409);
    assert.equal(bdUpConflict.error, 'CONCURRENT_STATE_CONFLICT');
    assert.equal(db._tables.user_batdiep_state.get(uid).net_tier, 1);
    assert.equal(db._tables.user_batdiep_state.get(uid).phan_tien, 500);

    // 7e. Brand-new user insert 23505 race on observeTruytinh & catchBatdiep -> 409 with 0 LT minted!
    db._tables.onBeforeWrite = ({ tableName, action, tables }) => {
      if (tableName === 'user_truytinh_state' && action === 'insert') {
        tables.user_truytinh_state.set(freshUid, {
          user_id: freshUid, tool_tier: 1, tinh_huy: 0, daily_date: '2026-12-17',
          turns_used_today: 1, current_omen: 'sao_bang', jar_started_at: now.toISOString(),
          jar_claims_today: 0, codex_unlocked: [], lifetime_lt: 100, lifetime_turns: 1,
          updated_at: '2026-12-17T10:00:00.001Z',
        });
      }
      if (tableName === 'user_batdiep_state' && action === 'insert') {
        tables.user_batdiep_state.set(freshUid, {
          user_id: freshUid, net_tier: 1, phan_tien: 0, daily_date: '2026-12-17',
          turns_used_today: 1, current_rhythm: 'dau_nhuy', chime_1_started_at: now.toISOString(),
          chime_2_started_at: now.toISOString(), chime_claims_today: 0, codex_unlocked: [],
          lifetime_lt: 100, lifetime_turns: 1, updated_at: '2026-12-17T10:00:00.001Z',
        });
      }
    };
    const insRaceTt = await observeTruytinh(freshUid, 'thu_tinh_vong', { now, rng: createSeededRng(3) });
    assert.equal(insRaceTt.status, 409);
    assert.equal(insRaceTt.error, 'CONCURRENT_STATE_CONFLICT');
    const insRaceBd = await catchBatdiep(freshUid, 'vot_nhe', { now, rng: createSeededRng(4) });
    assert.equal(insRaceBd.status, 409);
    assert.equal(insRaceBd.error, 'CONCURRENT_STATE_CONFLICT');
    assert.equal(db._tables.users.get(freshUid).linh_thach, 5_000, 'Insert 23505 race MUST mint 0 LT');

    // 7f. Payout ledger failure AFTER Write-Ahead CAS commit -> compensating restore preserves turns & jar!
    db._tables.onBeforeWrite = null;
    db._tables.rpcError = { code: '08006', message: 'ledger down' };
    db._tables.rpcErrorFn = 'rpc_adjust_user_lt';
    const prevTtTurns = db._tables.user_truytinh_state.get(uid).turns_used_today;
    const prevBdTurns = db._tables.user_batdiep_state.get(uid).turns_used_today;
    const failObs = await observeTruytinh(uid, 'thu_tinh_vong', { now, rng: createSeededRng(5) });
    assert.equal(failObs.success, false);
    assert.equal(failObs.status, 500);
    assert.equal(db._tables.user_truytinh_state.get(uid).turns_used_today, prevTtTurns, 'Compensating restore must revert turns_used_today');
    const failCatch = await catchBatdiep(uid, 'vot_nhe', { now, rng: createSeededRng(6) });
    assert.equal(failCatch.success, false);
    assert.equal(failCatch.status, 500);
    assert.equal(db._tables.user_batdiep_state.get(uid).turns_used_today, prevBdTurns, 'Compensating restore must revert turns_used_today');
    db._tables.rpcError = null;
    db._tables.rpcErrorFn = null;
  } finally {
    __resetTruytinhTestStore();
    __resetBatdiepTestStore();
  }
});
