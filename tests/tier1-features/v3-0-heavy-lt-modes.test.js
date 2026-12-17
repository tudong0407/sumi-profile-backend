/**
 * tests/tier1-features/v3-0-heavy-lt-modes.test.js
 * SuMi Ver 3.0 Task 5 — Heavy Investment LT Modes:
 *  - /thuongdoan (« Vân Hải Tiên Chu Thương Đoàn », Lv.45+, CapEx 55k -> 220k LT, OpEx 7,500 -> 9,375 LT/24h)
 *  - /tulong     (« Long Mạch Tụ Linh Đại Trận »,   Lv.75+, CapEx 65k -> 250k LT, OpEx 7,300 -> 9,125 LT/24h, 100% Private PvE)
 *
 * Verifies:
 * 1. Catalog invariants: exact unlock levels (45 & 75), HEAVY_MODE_MAX_MULT === 1.25, 0% external %LT role leakage,
 *    4 Ship Tiers & 4 Array Tiers, exact incremental CapEx & OpEx tables, combined 470,000 LT CapEx sink, 0 raw Unicode.
 * 2. Level gates strictly reject Lv.44 on /thuongdoan (`yêu cầu Lv.45+`) and Lv.74 on /tulong (`yêu cầu Lv.75+`),
 *    and accept Lv.45 and Lv.75.
 * 3. Incremental CapEx upgrades (`55k -> 105k -> 160k -> 220k` & `65k -> 120k -> 185k -> 250k`),
 *    single active 24h cycle guard (no double-dispatch / no double-claim), Captain Pet validation,
 *    mid-cycle event spawn at >= 4h, rollback safety, and mutex race serialization.
 * 4. `test_unhandled_event_never_reduces_payout_below_opex_or_damages_capex`: after 72h & 168h offline with
 *    unresolved event, tier & capex_invested are unchanged and grossPayout >= opexPaid + Math.round(baseNet * 0.65).
 * 5. Deterministic 10,000-week Monte Carlo calibration (-25% calibrated):
 *    - /thuongdoan: Tier 1 33,750 +- 900 LT/wk -> Tier 4 42,188 +- 1,200 LT/wk (+25.0% +- 1.0%)
 *    - /tulong:     Tier 1 33,750 +- 900 LT/wk -> Tier 4 42,188 +- 1,200 LT/wk (+25.0% +- 1.0%)
 *    - Combined:    Tier 1 67,500 +- 1,800 LT/wk -> Tier 4 84,375 +- 2,400 LT/wk (+25.0% +- 1.0%)
 *    - External %LT role bonus (3.0x vs 1.0x) has exact 0.00% effect.
 * 6. Discord Embed Guardrail: 0 raw Unicode pictographs, flush `•` & single-level `\u00A0\u00A0↳`.
 * 7. Migration SQL dry-run: public.user_thuongdoan_state, public.user_tulong_state, RLS, REVOKE/GRANT, sync triggers.
 * 8. Express router smoke test for all 10 `/api/v30/{thuongdoan,tulong}/*` endpoints + 401 `no-store` + `?bg=1` + 500 sanitization.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';

import {
  THUONGDOAN_UNLOCK_LEVEL,
  TULONG_UNLOCK_LEVEL,
  HEAVY_MODE_MAX_MULT,
  HEAVY_MODE_EXTERNAL_ROLE_LT_FACTOR,
  HEAVY_CYCLE_DURATION_HOURS,
  HEAVY_EVENT_SPAWN_DELAY_HOURS,
  HEAVY_UNHANDLED_EVENT_MIN_NET_RATIO,
  HEAVY_COMBINED_CAPEX_TOTAL_LT,
  THUONGDOAN_SHIP_TIERS,
  THUONGDOAN_ROUTES,
  THUONGDOAN_EVENTS,
  TULONG_ARRAY_TIERS,
  TULONG_VEINS,
  TULONG_EVENTS,
  checkCaptainRouteSynergy,
  getHeavyUpgradeQuote,
  computeHeavyModeInternalMultiplier,
  resolveHeavyCycleSettlement,
} from '../../src/data/v30HeavyModesCatalog.js';

import { createSeededRng } from '../../src/data/v30DailyModesCatalog.js';

import {
  __setSupabaseMockForThuongdoan,
  __resetThuongdoanTestStore,
  getThuongdoanHub,
  upgradeThuongdoanShip,
  dispatchThuongdoanVoyage,
  resolveThuongdoanEvent,
  claimThuongdoanVoyage,
  simulateThuongdoanWeek,
} from '../../src/services/thuongdoanService.js';

import {
  __setSupabaseMockForTulong,
  __resetTulongTestStore,
  getTulongHub,
  upgradeTulongArray,
  activateTulongArray,
  stabilizeTulongArray,
  harvestTulongArray,
  simulateTulongWeek,
} from '../../src/services/tulongService.js';

import {
  V30_HEAVY_ECONOMY_TABLES,
  V30_ECONOMY_TABLES,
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

function createHeavyModesMockSupabase(seed = {}) {
  const tables = {
    users: new Map((seed.users || []).map((r) => [String(r.user_id), { ...r }])),
    user_pets: [...(seed.user_pets || [])],
    user_roles: [...(seed.user_roles || [])],
    user_thuongdoan_state: new Map((seed.user_thuongdoan_state || []).map((r) => [String(r.user_id), { ...r }])),
    user_tulong_state: new Map((seed.user_tulong_state || []).map((r) => [String(r.user_id), { ...r }])),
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
    const orderSpecs = [];
    let limitCount = null;
    let isSingle = false;
    let isMaybeSingle = false;

    const builder = {
      select() { return builder; },
      eq(col, val) { filters.push({ op: 'eq', col, val }); return builder; },
      is(col, val) { filters.push({ op: 'is', col, val }); return builder; },
      order(col, opts = {}) { orderSpecs.push({ col, asc: opts?.ascending !== false }); return builder; },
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
      if (
        tables.throwOnTable
        && tables.throwOnTable === tableName
        && (!tables.throwOnAction || tables.throwOnAction === action)
      ) {
        const msg = tables.throwMessage || `Mock DB error on ${tableName}`;
        return { data: null, error: { code: 'MOCK_ERR', message: msg } };
      }
      if (action === 'select') {
        let rows = getRows(tableName).filter(matchesFilters);
        if (orderSpecs.length > 0) {
          rows.sort((a, b) => {
            for (const spec of orderSpecs) {
              if (a[spec.col] === b[spec.col]) continue;
              const cmp = a[spec.col] > b[spec.col] ? 1 : -1;
              return spec.asc ? cmp : -cmp;
            }
            return 0;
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

test('1. Catalog invariants: Lv.45/Lv.75 locks, 1.250x cap, exact CapEx/OpEx tiers, 0% role leakage & 0 raw Unicode', () => {
  assert.equal(THUONGDOAN_UNLOCK_LEVEL, 45);
  assert.equal(TULONG_UNLOCK_LEVEL, 75);
  assert.equal(HEAVY_MODE_MAX_MULT, 1.25);
  assert.equal(HEAVY_MODE_EXTERNAL_ROLE_LT_FACTOR, 0);
  assert.equal(HEAVY_CYCLE_DURATION_HOURS, 24);
  assert.equal(HEAVY_EVENT_SPAWN_DELAY_HOURS, 4);
  assert.equal(HEAVY_UNHANDLED_EVENT_MIN_NET_RATIO, 0.65);
  assert.equal(HEAVY_COMBINED_CAPEX_TOTAL_LT, 470_000);

  // /thuongdoan Ship Tiers
  assert.equal(THUONGDOAN_SHIP_TIERS.length, 4);
  assert.deepEqual(THUONGDOAN_SHIP_TIERS.map((t) => t.capexTotal), [55_000, 105_000, 160_000, 220_000]);
  assert.deepEqual(THUONGDOAN_SHIP_TIERS.map((t) => t.capexIncremental), [55_000, 50_000, 55_000, 60_000]);
  assert.deepEqual(THUONGDOAN_SHIP_TIERS.map((t) => t.opexPerCycle), [7_500, 8_125, 8_750, 9_375]);
  assert.equal(THUONGDOAN_SHIP_TIERS[0].multiplier, 1.0);
  assert.equal(THUONGDOAN_SHIP_TIERS[3].multiplier, 1.25);
  for (const t of THUONGDOAN_SHIP_TIERS) {
    assertNoRawUnicode(t.name, `thuongdoan.tier.${t.tier}`);
  }

  // /thuongdoan Routes & Events
  assert.equal(THUONGDOAN_ROUTES.length, 3);
  assert.equal(THUONGDOAN_EVENTS.length, 3);
  for (const r of THUONGDOAN_ROUTES) assertNoRawUnicode(r.name, `thuongdoan.route.${r.id}`);
  for (const ev of THUONGDOAN_EVENTS) {
    assertNoRawUnicode(ev.name, `thuongdoan.event.${ev.id}`);
    assertNoRawUnicode(ev.hint, `thuongdoan.event.hint.${ev.id}`);
    assert.ok(ev.choices.length >= 2 && ev.choices.length <= 3);
    for (const c of ev.choices) assertNoRawUnicode(c.name, `thuongdoan.choice.${c.id}`);
  }

  // /tulong Array Tiers
  assert.equal(TULONG_ARRAY_TIERS.length, 4);
  assert.deepEqual(TULONG_ARRAY_TIERS.map((t) => t.capexTotal), [65_000, 120_000, 185_000, 250_000]);
  assert.deepEqual(TULONG_ARRAY_TIERS.map((t) => t.capexIncremental), [65_000, 55_000, 65_000, 65_000]);
  assert.deepEqual(TULONG_ARRAY_TIERS.map((t) => t.opexPerCycle), [7_300, 7_908, 8_517, 9_125]);
  assert.equal(TULONG_ARRAY_TIERS[0].multiplier, 1.0);
  assert.equal(TULONG_ARRAY_TIERS[3].multiplier, 1.25);
  for (const t of TULONG_ARRAY_TIERS) {
    assertNoRawUnicode(t.name, `tulong.tier.${t.tier}`);
  }

  // /tulong Veins & Events
  assert.equal(TULONG_VEINS.length, 3);
  assert.equal(TULONG_EVENTS.length, 3);
  for (const v of TULONG_VEINS) assertNoRawUnicode(v.name, `tulong.vein.${v.id}`);
  for (const ev of TULONG_EVENTS) {
    assertNoRawUnicode(ev.name, `tulong.event.${ev.id}`);
    assertNoRawUnicode(ev.hint, `tulong.event.hint.${ev.id}`);
    assert.ok(ev.actions.length >= 2 && ev.actions.length <= 3);
    for (const a of ev.actions) assertNoRawUnicode(a.name, `tulong.action.${a.id}`);
  }

  // Incremental CapEx quote helper
  assert.deepEqual(
    [0, 1, 2, 3].map((tier) => getHeavyUpgradeQuote('thuongdoan', tier).incrementalCost),
    [55_000, 50_000, 55_000, 60_000],
  );
  assert.equal(getHeavyUpgradeQuote('thuongdoan', 4).isMaxTier, true);
  assert.deepEqual(
    [0, 1, 2, 3].map((tier) => getHeavyUpgradeQuote('tulong', tier).incrementalCost),
    [65_000, 55_000, 65_000, 65_000],
  );
  assert.equal(getHeavyUpgradeQuote('tulong', 4).isMaxTier, true);

  // Strict internal multiplier clamp <= 1.250 & 0% role bonus
  const m1 = computeHeavyModeInternalMultiplier({ mode: 'thuongdoan', tier: 1, roleLtMultiplier: 3.0 });
  const m4 = computeHeavyModeInternalMultiplier({ mode: 'thuongdoan', tier: 4, roleLtMultiplier: 3.0 });
  const mOver = computeHeavyModeInternalMultiplier({ mode: 'tulong', tier: 99, roleLtMultiplier: 5.0 });
  assert.equal(m1.multiplier, 1.0);
  assert.equal(m4.multiplier, 1.25);
  assert.equal(mOver.multiplier, 1.25);
  assert.equal(mOver.externalRoleLtBonusPct, 0);

  // All 10 SuMi Pet elements (including Hư Không) match at least one trade route
  const all10PetElements = ['Mộc', 'Thủy', 'Kim', 'Thổ', 'Hỏa', 'Lôi', 'Quang', 'Ám', 'Hỗn Độn', 'Hư Không'];
  for (const el of all10PetElements) {
    const matchesAny = THUONGDOAN_ROUTES.some((r) => checkCaptainRouteSynergy(el, r.id));
    assert.equal(matchesAny, true, `Pet element '${el}' must match at least one /thuongdoan route`);
  }
  assert.equal(checkCaptainRouteSynergy('Hư Không', 'chu_tuoc_van_khung'), true);

  // Numeric eventFactor === 0 must clamp to 0.65 (NOT fall back to 1.0 via falsy ||)
  const zeroFactorRes = resolveHeavyCycleSettlement({
    mode: 'thuongdoan',
    tier: 1,
    opexPaid: 7_500,
    spread: 0,
    eventResolved: true,
    eventFactor: 0,
    hasCaptainSynergy: false,
    rng: () => 0.5,
  });
  assert.equal(zeroFactorRes.effectiveEventFactor, 0.65);
});

test('2. Strict user-locked level gates: reject Lv.44 (/thuongdoan) & Lv.74 (/tulong), accept Lv.45 & Lv.75', async () => {
  const uid44 = '440000000000000001';
  const uid45 = '450000000000000001';
  const uid74 = '740000000000000001';
  const uid75 = '750000000000000001';
  const now = new Date('2026-12-17T08:00:00.000Z');

  const db = createHeavyModesMockSupabase({
    users: [
      { user_id: uid44, username: 'Lv44User', level: 44, linh_thach: 500_000 },
      { user_id: uid45, username: 'Lv45User', level: 45, linh_thach: 500_000 },
      { user_id: uid74, username: 'Lv74User', level: 74, linh_thach: 500_000 },
      { user_id: uid75, username: 'Lv75User', level: 75, linh_thach: 500_000 },
    ],
  });
  __setSupabaseMockForThuongdoan(db);
  __setSupabaseMockForTulong(db);

  try {
    // Invalid snowflake rejected cleanly
    const badIdTd = await getThuongdoanHub('12345');
    assert.equal(badIdTd.success, false);
    assert.equal(badIdTd.status, 400);
    assert.equal(badIdTd.error, 'INVALID_USER_ID');

    const badIdTl = await getTulongHub('not_a_snowflake');
    assert.equal(badIdTl.success, false);
    assert.equal(badIdTl.status, 400);
    assert.equal(badIdTl.error, 'INVALID_USER_ID');

    // /thuongdoan strictly rejects Lv.44 across all endpoints
    for (const fn of [
      () => getThuongdoanHub(uid44, { now }),
      () => upgradeThuongdoanShip(uid44, { now }),
      () => dispatchThuongdoanVoyage(uid44, { routeId: 'thanh_long_hai_dao', now }),
      () => resolveThuongdoanEvent(uid44, { choice: '1', now }),
      () => claimThuongdoanVoyage(uid44, { now }),
    ]) {
      const res = await fn();
      assert.equal(res.success, false);
      assert.equal(res.status, 403);
      assert.equal(res.error, 'LEVEL_LOCKED');
      assert.match(res.description, /yêu cầu\s*\*{0,2}Lv\.45\+/i);
      assertCleanDiscordPayload(res, 'thuongdoan.lv44_locked');
    }
    assert.equal(db._tables.users.get(uid44).linh_thach, 500_000);
    assert.equal(db._tables.user_thuongdoan_state.has(uid44), false);

    // /thuongdoan accepts Lv.45
    const hub45 = await getThuongdoanHub(uid45, { now });
    assert.equal(hub45.success, true);
    assert.equal(hub45.status, 200);
    assertCleanDiscordPayload(hub45, 'thuongdoan.lv45_hub');

    // /tulong strictly rejects Lv.74 across all endpoints
    for (const fn of [
      () => getTulongHub(uid74, { now }),
      () => upgradeTulongArray(uid74, { now }),
      () => activateTulongArray(uid74, { veinId: 'huyen_bang_mach', now }),
      () => stabilizeTulongArray(uid74, { action: '1', now }),
      () => harvestTulongArray(uid74, { now }),
    ]) {
      const res = await fn();
      assert.equal(res.success, false);
      assert.equal(res.status, 403);
      assert.equal(res.error, 'LEVEL_LOCKED');
      assert.match(res.description, /yêu cầu\s*\*{0,2}Lv\.75\+/i);
      assertCleanDiscordPayload(res, 'tulong.lv74_locked');
    }
    assert.equal(db._tables.users.get(uid74).linh_thach, 500_000);
    assert.equal(db._tables.user_tulong_state.has(uid74), false);

    // /tulong accepts Lv.75
    const hub75 = await getTulongHub(uid75, { now });
    assert.equal(hub75.success, true);
    assert.equal(hub75.status, 200);
    assertCleanDiscordPayload(hub75, 'tulong.lv75_hub');
  } finally {
    __resetThuongdoanTestStore();
    __resetTulongTestStore();
  }
});

test('3. /thuongdoan full loop: incremental CapEx (55k->105k->160k->220k), Captain Pet, single-cycle guard, event window & 0% role leakage', async () => {
  const uid = '551122334455667788';
  const t0 = new Date('2026-12-17T00:00:00.000Z');
  const t2h = new Date(t0.getTime() + 2 * 3_600_000);
  const t5h = new Date(t0.getTime() + 5 * 3_600_000);
  const t20h = new Date(t0.getTime() + 20 * 3_600_000);
  const t24h = new Date(t0.getTime() + 24 * 3_600_000);

  const db = createHeavyModesMockSupabase({
    users: [{ user_id: uid, username: 'MerchantLord', level: 60, linh_thach: 300_000 }],
    user_pets: [
      { pet_id: 'pet-water-1', user_id: uid, pet_type: 'bac_hai_huyen_vu_de', pet_name: 'Bắc Hải Huyền Vũ Đế', element: 'Thủy', level: 80, is_active: true },
      { pet_id: 'pet-fire-2', user_id: uid, pet_type: 'chu_tuoc_au_dieu', pet_name: 'Chu Tước Âu Điểu', element: 'Hỏa', level: 55, is_active: false },
    ],
    user_roles: [{ user_id: uid, role_id: '1573185998857183253', is_equipped: true }],
  });
  __setSupabaseMockForThuongdoan(db);

  try {
    // Cannot dispatch before building Tier 1 ship
    const preDispatch = await dispatchThuongdoanVoyage(uid, { routeId: 'thanh_long_hai_dao', captainPetId: 'pet-water-1', now: t0 });
    assert.equal(preDispatch.success, false);
    assert.equal(preDispatch.error, 'SHIP_NOT_BUILT');
    assertCleanDiscordPayload(preDispatch, 'thuongdoan.ship_not_built');

    // Incremental CapEx upgrades: 55k -> 105k -> 160k -> 220k (charges 55k, 50k, 55k, 60k)
    const expectedIncremental = [55_000, 50_000, 55_000, 60_000];
    const expectedCumulative = [55_000, 105_000, 160_000, 220_000];
    let expectedBalance = 300_000;

    for (let i = 0; i < 4; i += 1) {
      const up = await upgradeThuongdoanShip(uid, { now: t0 });
      assert.equal(up.success, true, `Upgrade to tier ${i + 1} failed: ${up.error}`);
      assert.equal(up.new_tier, i + 1);
      assert.equal(up.capex_charged, expectedIncremental[i]);
      assert.equal(up.capex_invested, expectedCumulative[i]);
      expectedBalance -= expectedIncremental[i];
      assert.equal(db._tables.users.get(uid).linh_thach, expectedBalance);
      assertCleanDiscordPayload(up, `thuongdoan.upgrade.t${i + 1}`);
    }
    assert.equal(expectedBalance, 80_000);

    // Tier 5 rejected cleanly
    const maxUp = await upgradeThuongdoanShip(uid, { now: t0 });
    assert.equal(maxUp.success, false);
    assert.equal(maxUp.error, 'MAX_SHIP_TIER');
    assert.equal(db._tables.users.get(uid).linh_thach, 80_000);

    // Reject unowned captain pet
    const badPet = await dispatchThuongdoanVoyage(uid, { routeId: 'thanh_long_hai_dao', captainPetId: 'pet-not-owned', now: t0 });
    assert.equal(badPet.success, false);
    assert.equal(badPet.error, 'PET_NOT_OWNED');
    assert.equal(db._tables.users.get(uid).linh_thach, 80_000);

    // Dispatch Tier 4 voyage (OpEx 9,375 LT)
    const rng = createSeededRng(5001);
    const disp = await dispatchThuongdoanVoyage(uid, {
      routeId: 'thanh_long_hai_dao',
      captainPetId: 'pet-water-1',
      now: t0,
      rng,
    });
    assert.equal(disp.success, true);
    assert.equal(disp.opex_paid, 9_375);
    assert.equal(disp.captain_pet.pet_id, 'pet-water-1');
    assert.equal(disp.captain_pet.has_route_synergy, true);
    assert.equal(db._tables.users.get(uid).linh_thach, 80_000 - 9_375);
    assertCleanDiscordPayload(disp, 'thuongdoan.dispatch');

    // Double-dispatch rejected
    const disp2 = await dispatchThuongdoanVoyage(uid, { routeId: 'bach_ho_thuong_lo', captainPetId: 'pet-fire-2', now: t2h });
    assert.equal(disp2.success, false);
    assert.equal(disp2.error, 'CYCLE_ALREADY_ACTIVE');
    assert.equal(db._tables.users.get(uid).linh_thach, 80_000 - 9_375);

    // Resolve event before 4h rejected
    const earlyEv = await resolveThuongdoanEvent(uid, { choice: '1', now: t2h });
    assert.equal(earlyEv.success, false);
    assert.equal(earlyEv.error, 'EVENT_NOT_SPAWNED');

    // Resolve event at +5h with optimal choice
    const evRes = await resolveThuongdoanEvent(uid, { choice: 'optimal', now: t5h, rng });
    assert.equal(evRes.success, true);
    assert.equal(evRes.event_quality, 'optimal');
    assert.equal(evRes.event_factor, 1.0);
    assertCleanDiscordPayload(evRes, 'thuongdoan.resolve_event');

    // Duplicate event resolve rejected
    const evDup = await resolveThuongdoanEvent(uid, { choice: 'optimal', now: t5h });
    assert.equal(evDup.success, false);
    assert.equal(evDup.error, 'EVENT_ALREADY_RESOLVED');

    // Claim before 24h rejected
    const earlyClaim = await claimThuongdoanVoyage(uid, { now: t20h });
    assert.equal(earlyClaim.success, false);
    assert.equal(earlyClaim.error, 'CYCLE_NOT_READY');

    // Claim at +24h settles OpEx + Net Profit atomically
    const balBeforeClaim = db._tables.users.get(uid).linh_thach;
    const claim = await claimThuongdoanVoyage(uid, { now: t24h, rng, roleLtMultiplier: 3.0 });
    assert.equal(claim.success, true);
    assert.equal(claim.opex_paid, 9_375);
    assert.ok(claim.net_profit > 0);
    assert.equal(claim.gross_payout, claim.opex_paid + claim.net_profit);
    assert.equal(claim.external_role_lt_bonus_pct, 0);
    assert.equal(db._tables.users.get(uid).linh_thach, balBeforeClaim + claim.gross_payout);
    assertCleanDiscordPayload(claim, 'thuongdoan.claim');

    // Double-claim rejected
    const claimDup = await claimThuongdoanVoyage(uid, { now: t24h });
    assert.equal(claimDup.success, false);
    assert.equal(claimDup.error, 'NO_ACTIVE_CYCLE');

    // Parallel race guard on dispatch & claim
    const raceUid = '551122334455667799';
    db._tables.users.set(raceUid, { user_id: raceUid, username: 'RaceMerchant', level: 50, linh_thach: 200_000 });
    await upgradeThuongdoanShip(raceUid, { now: t0 }); // Tier 1 (55k), remaining 145k
    const dispatchRace = await Promise.all([
      dispatchThuongdoanVoyage(raceUid, { routeId: 'thanh_long_hai_dao', now: t0, rng: createSeededRng(701) }),
      dispatchThuongdoanVoyage(raceUid, { routeId: 'bach_ho_thuong_lo', now: t0, rng: createSeededRng(702) }),
      dispatchThuongdoanVoyage(raceUid, { routeId: 'chu_tuoc_van_khung', now: t0, rng: createSeededRng(703) }),
    ]);
    assert.equal(dispatchRace.filter((r) => r.success).length, 1);
    assert.equal(dispatchRace.filter((r) => r.error === 'CYCLE_ALREADY_ACTIVE').length, 2);
    assert.equal(db._tables.users.get(raceUid).linh_thach, 145_000 - 7_500);

    const claimRace = await Promise.all([
      claimThuongdoanVoyage(raceUid, { now: t24h, rng: createSeededRng(704) }),
      claimThuongdoanVoyage(raceUid, { now: t24h, rng: createSeededRng(705) }),
    ]);
    assert.equal(claimRace.filter((r) => r.success).length, 1);
    assert.equal(claimRace.filter((r) => r.error === 'NO_ACTIVE_CYCLE').length, 1);

    // 0.00% external %LT Role bonus leakage check (identical seeded runs role 1.0 vs 3.0)
    const uidA = '550000000000000001';
    const uidB = '550000000000000002';
    db._tables.users.set(uidA, { user_id: uidA, username: 'TdNoRole', level: 60, linh_thach: 200_000 });
    db._tables.users.set(uidB, { user_id: uidB, username: 'TdMaxRole', level: 60, linh_thach: 200_000 });
    db._tables.user_roles.push({ user_id: uidB, role_id: '1573185998857183253', is_equipped: true });
    await upgradeThuongdoanShip(uidA, { now: t0 });
    await upgradeThuongdoanShip(uidB, { now: t0 });
    await dispatchThuongdoanVoyage(uidA, { routeId: 'bach_ho_thuong_lo', now: t0, rng: createSeededRng(900) });
    await dispatchThuongdoanVoyage(uidB, { routeId: 'bach_ho_thuong_lo', now: t0, rng: createSeededRng(900) });
    await resolveThuongdoanEvent(uidA, { choice: 'optimal', now: t5h, rng: createSeededRng(901) });
    await resolveThuongdoanEvent(uidB, { choice: 'optimal', now: t5h, rng: createSeededRng(901) });
    const cA = await claimThuongdoanVoyage(uidA, { now: t24h, rng: createSeededRng(902), roleLtMultiplier: 1.0 });
    const cB = await claimThuongdoanVoyage(uidB, { now: t24h, rng: createSeededRng(902), roleLtMultiplier: 3.0 });
    assert.equal(cA.gross_payout, cB.gross_payout);
    assert.equal(cA.net_profit, cB.net_profit);

    // Targeted 25ms hub-init-vs-upgrade concurrency regression test (proves withGlobalUserLock serializes hub writes)
    const hubRaceUid = '550000000000000088';
    db._tables.users.set(hubRaceUid, { user_id: hubRaceUid, username: 'TdHubRacer', level: 55, linh_thach: 200_000 });
    let tdDelayedHubInit = 0;
    db._tables.delayOnTable = 'user_thuongdoan_state';
    db._tables.delayOnAction = 'insert';
    db._tables.delayMs = 25;
    db._tables.delayPredicate = (payload) => {
      if (payload?.ship_tier === 0) {
        tdDelayedHubInit += 1;
        return true;
      }
      return false;
    };
    const [tdHubR, tdUpR] = await Promise.all([
      getThuongdoanHub(hubRaceUid, { now: t0 }),
      upgradeThuongdoanShip(hubRaceUid, { now: t0 }),
    ]);
    assert.equal(tdHubR.success, true);
    assert.equal(tdUpR.success, true);
    assert.equal(tdDelayedHubInit, 1, 'Expected 25ms delay to fire on /thuongdoan hub init upsert');
    assert.equal(db._tables.user_thuongdoan_state.get(hubRaceUid).ship_tier, 1, 'Hub init must NEVER clobber concurrent upgrade!');
    assert.equal(db._tables.user_thuongdoan_state.get(hubRaceUid).capex_invested, 55_000);
    db._tables.delayOnTable = null;
    db._tables.delayOnAction = null;
    db._tables.delayPredicate = null;

    // Rollback check if DB state persist fails during upgrade (must refund exact CapEx)
    const rbUid = '550000000000000099';
    db._tables.users.set(rbUid, { user_id: rbUid, username: 'RollbackMerchant', level: 55, linh_thach: 100_000 });
    db._tables.throwOnTable = 'user_thuongdoan_state';
    db._tables.throwOnAction = 'insert';
    await assert.rejects(() => upgradeThuongdoanShip(rbUid, { now: t0 }));
    assert.equal(db._tables.users.get(rbUid).linh_thach, 100_000, 'CapEx must roll back cleanly on DB upsert failure');
    db._tables.throwOnTable = null;
    db._tables.throwOnAction = null;
  } finally {
    __resetThuongdoanTestStore();
  }
});

test('4. /tulong full loop: incremental CapEx (65k->120k->185k->250k), 100% private PvE, single-cycle guard, stabilize & 0% role leakage', async () => {
  const uid = '751122334455667788';
  const t0 = new Date('2026-12-17T00:00:00.000Z');
  const t2h = new Date(t0.getTime() + 2 * 3_600_000);
  const t5h = new Date(t0.getTime() + 5 * 3_600_000);
  const t20h = new Date(t0.getTime() + 20 * 3_600_000);
  const t24h = new Date(t0.getTime() + 24 * 3_600_000);

  const db = createHeavyModesMockSupabase({
    users: [{ user_id: uid, username: 'ArrayGrandmaster', level: 85, linh_thach: 350_000 }],
    user_roles: [{ user_id: uid, role_id: '1573185998857183253', is_equipped: true }],
  });
  __setSupabaseMockForTulong(db);

  try {
    // Cannot activate before establishing Tier 1 array
    const preAct = await activateTulongArray(uid, { veinId: 'huyen_bang_mach', now: t0 });
    assert.equal(preAct.success, false);
    assert.equal(preAct.error, 'ARRAY_NOT_BUILT');
    assertCleanDiscordPayload(preAct, 'tulong.array_not_built');

    // Incremental CapEx upgrades: 65k -> 120k -> 185k -> 250k (charges 65k, 55k, 65k, 65k)
    const expectedIncremental = [65_000, 55_000, 65_000, 65_000];
    const expectedCumulative = [65_000, 120_000, 185_000, 250_000];
    let expectedBalance = 350_000;

    for (let i = 0; i < 4; i += 1) {
      const up = await upgradeTulongArray(uid, { now: t0 });
      assert.equal(up.success, true, `Upgrade to tier ${i + 1} failed: ${up.error}`);
      assert.equal(up.new_tier, i + 1);
      assert.equal(up.capex_charged, expectedIncremental[i]);
      assert.equal(up.capex_invested, expectedCumulative[i]);
      expectedBalance -= expectedIncremental[i];
      assert.equal(db._tables.users.get(uid).linh_thach, expectedBalance);
      assertCleanDiscordPayload(up, `tulong.upgrade.t${i + 1}`);
    }
    assert.equal(expectedBalance, 100_000);

    // Tier 5 rejected
    const maxUp = await upgradeTulongArray(uid, { now: t0 });
    assert.equal(maxUp.success, false);
    assert.equal(maxUp.error, 'MAX_ARRAY_TIER');

    // Activate Tier 4 array on Hon Don Tuy Mach (OpEx 9,125 LT)
    const rng = createSeededRng(6001);
    const act = await activateTulongArray(uid, { veinId: 'hon_don_tuy_mach', now: t0, rng });
    assert.equal(act.success, true);
    assert.equal(act.opex_paid, 9_125);
    assert.equal(act.pve_protected, true);
    assert.equal(db._tables.users.get(uid).linh_thach, 100_000 - 9_125);
    assertCleanDiscordPayload(act, 'tulong.activate');

    // Double-activate rejected
    const actDup = await activateTulongArray(uid, { veinId: 'xich_hoa_mach', now: t2h });
    assert.equal(actDup.success, false);
    assert.equal(actDup.error, 'CYCLE_ALREADY_ACTIVE');

    // Stabilize before 4h rejected
    const earlyStab = await stabilizeTulongArray(uid, { action: 'optimal', now: t2h });
    assert.equal(earlyStab.success, false);
    assert.equal(earlyStab.error, 'EVENT_NOT_SPAWNED');

    // Stabilize at +5h succeeds
    const stab = await stabilizeTulongArray(uid, { action: 'optimal', now: t5h, rng });
    assert.equal(stab.success, true);
    assert.equal(stab.event_quality, 'optimal');
    assert.equal(stab.event_factor, 1.0);
    assertCleanDiscordPayload(stab, 'tulong.stabilize');

    // Duplicate stabilize rejected
    const stabDup = await stabilizeTulongArray(uid, { action: 'optimal', now: t5h });
    assert.equal(stabDup.success, false);
    assert.equal(stabDup.error, 'EVENT_ALREADY_RESOLVED');

    // Harvest before 24h rejected
    const earlyHarv = await harvestTulongArray(uid, { now: t20h });
    assert.equal(earlyHarv.success, false);
    assert.equal(earlyHarv.error, 'CYCLE_NOT_READY');

    // Harvest at +24h settles atomically
    const balBeforeHarv = db._tables.users.get(uid).linh_thach;
    const harv = await harvestTulongArray(uid, { now: t24h, rng, roleLtMultiplier: 3.0 });
    assert.equal(harv.success, true);
    assert.equal(harv.opex_paid, 9_125);
    assert.ok(harv.net_profit > 0);
    assert.equal(harv.gross_payout, harv.opex_paid + harv.net_profit);
    assert.equal(harv.external_role_lt_bonus_pct, 0);
    assert.equal(db._tables.users.get(uid).linh_thach, balBeforeHarv + harv.gross_payout);
    assertCleanDiscordPayload(harv, 'tulong.harvest');

    // Double-harvest rejected
    const harvDup = await harvestTulongArray(uid, { now: t24h });
    assert.equal(harvDup.success, false);
    assert.equal(harvDup.error, 'NO_ACTIVE_CYCLE');

    // Concurrent race guard: Hub + Activate serialized under withGlobalUserLock
    const raceUid = '751122334455667799';
    db._tables.users.set(raceUid, { user_id: raceUid, username: 'RaceArray', level: 80, linh_thach: 200_000 });
    await upgradeTulongArray(raceUid, { now: t0 }); // Tier 1 (65k), remaining 135k
    const actRace = await Promise.all([
      getTulongHub(raceUid, { now: t0 }),
      activateTulongArray(raceUid, { veinId: 'huyen_bang_mach', now: t0, rng: createSeededRng(801) }),
      activateTulongArray(raceUid, { veinId: 'xich_hoa_mach', now: t0, rng: createSeededRng(802) }),
    ]);
    assert.equal(actRace[0].success, true);
    assert.equal(actRace.slice(1).filter((r) => r.success).length, 1);
    assert.equal(actRace.slice(1).filter((r) => r.error === 'CYCLE_ALREADY_ACTIVE').length, 1);
    assert.equal(db._tables.users.get(raceUid).linh_thach, 135_000 - 7_300);

    const harvRace = await Promise.all([
      harvestTulongArray(raceUid, { now: t24h, rng: createSeededRng(803) }),
      harvestTulongArray(raceUid, { now: t24h, rng: createSeededRng(804) }),
    ]);
    assert.equal(harvRace.filter((r) => r.success).length, 1);
    assert.equal(harvRace.filter((r) => r.error === 'NO_ACTIVE_CYCLE').length, 1);

    // 0.00% external %LT Role bonus leakage check
    const uidA = '750000000000000001';
    const uidB = '750000000000000002';
    db._tables.users.set(uidA, { user_id: uidA, username: 'TlNoRole', level: 85, linh_thach: 200_000 });
    db._tables.users.set(uidB, { user_id: uidB, username: 'TlMaxRole', level: 85, linh_thach: 200_000 });
    await upgradeTulongArray(uidA, { now: t0 });
    await upgradeTulongArray(uidB, { now: t0 });
    await activateTulongArray(uidA, { veinId: 'xich_hoa_mach', now: t0, rng: createSeededRng(950) });
    await activateTulongArray(uidB, { veinId: 'xich_hoa_mach', now: t0, rng: createSeededRng(950) });
    await stabilizeTulongArray(uidA, { action: 'optimal', now: t5h, rng: createSeededRng(951) });
    await stabilizeTulongArray(uidB, { action: 'optimal', now: t5h, rng: createSeededRng(951) });
    const hA = await harvestTulongArray(uidA, { now: t24h, rng: createSeededRng(952), roleLtMultiplier: 1.0 });
    const hB = await harvestTulongArray(uidB, { now: t24h, rng: createSeededRng(952), roleLtMultiplier: 3.0 });
    assert.equal(hA.gross_payout, hB.gross_payout);
    assert.equal(hA.net_profit, hB.net_profit);

    // Targeted 25ms hub-init-vs-upgrade concurrency regression test for /tulong
    const tlHubRaceUid = '750000000000000088';
    db._tables.users.set(tlHubRaceUid, { user_id: tlHubRaceUid, username: 'TlHubRacer', level: 85, linh_thach: 200_000 });
    let tlDelayedHubInit = 0;
    db._tables.delayOnTable = 'user_tulong_state';
    db._tables.delayOnAction = 'insert';
    db._tables.delayMs = 25;
    db._tables.delayPredicate = (payload) => {
      if (payload?.array_tier === 0) {
        tlDelayedHubInit += 1;
        return true;
      }
      return false;
    };
    const [tlHubR, tlUpR] = await Promise.all([
      getTulongHub(tlHubRaceUid, { now: t0 }),
      upgradeTulongArray(tlHubRaceUid, { now: t0 }),
    ]);
    assert.equal(tlHubR.success, true);
    assert.equal(tlUpR.success, true);
    assert.equal(tlDelayedHubInit, 1, 'Expected 25ms delay to fire on /tulong hub init upsert');
    assert.equal(db._tables.user_tulong_state.get(tlHubRaceUid).array_tier, 1, 'Hub init must NEVER clobber concurrent upgrade!');
    assert.equal(db._tables.user_tulong_state.get(tlHubRaceUid).capex_invested, 65_000);
    db._tables.delayOnTable = null;
    db._tables.delayOnAction = null;
    db._tables.delayPredicate = null;

    // Rollback check if DB state persist fails during /tulong upgrade
    const tlRbUid = '750000000000000099';
    db._tables.users.set(tlRbUid, { user_id: tlRbUid, username: 'RollbackArray', level: 85, linh_thach: 100_000 });
    db._tables.throwOnTable = 'user_tulong_state';
    db._tables.throwOnAction = 'insert';
    await assert.rejects(() => upgradeTulongArray(tlRbUid, { now: t0 }));
    assert.equal(db._tables.users.get(tlRbUid).linh_thach, 100_000, 'CapEx must roll back cleanly on DB upsert failure');
    db._tables.throwOnTable = null;
    db._tables.throwOnAction = null;
  } finally {
    __resetTulongTestStore();
  }
});

test('5. test_unhandled_event_never_reduces_payout_below_opex_or_damages_capex (72h & 168h offline across all tiers)', async () => {
  const t0 = new Date('2026-12-17T00:00:00.000Z');
  const t72h = new Date(t0.getTime() + 72 * 3_600_000);
  const t168h = new Date(t0.getTime() + 168 * 3_600_000);

  const db = createHeavyModesMockSupabase({ users: [] });
  __setSupabaseMockForThuongdoan(db);
  __setSupabaseMockForTulong(db);

  try {
    // Live service verification across ALL 4 tiers of BOTH modes after 72h and 168h offline
    for (const tier of [1, 2, 3, 4]) {
      const tdUid = `88000000000000000${tier}`;
      const tlUid = `89000000000000000${tier}`;
      const tdMeta = THUONGDOAN_SHIP_TIERS[tier - 1];
      const tlMeta = TULONG_ARRAY_TIERS[tier - 1];

      db._tables.users.set(tdUid, { user_id: tdUid, username: `OfflineTdT${tier}`, level: 80, linh_thach: 500_000 });
      db._tables.users.set(tlUid, { user_id: tlUid, username: `OfflineTlT${tier}`, level: 90, linh_thach: 500_000 });

      for (let k = 0; k < tier; k += 1) {
        await upgradeThuongdoanShip(tdUid, { now: t0 });
        await upgradeTulongArray(tlUid, { now: t0 });
      }

      const offlineTime = tier % 2 === 1 ? t72h : t168h;

      // /thuongdoan: launch -> go offline 72h/168h WITHOUT resolving event -> claim
      const tdDisp = await dispatchThuongdoanVoyage(tdUid, { routeId: 'chu_tuoc_van_khung', now: t0, rng: createSeededRng(100 + tier) });
      assert.equal(tdDisp.success, true);

      // Resolving event after 24h cycle already ended must return EVENT_WINDOW_CLOSED
      const tdLateEv = await resolveThuongdoanEvent(tdUid, { choice: 'optimal', now: offlineTime });
      assert.equal(tdLateEv.success, false);
      assert.equal(tdLateEv.error, 'EVENT_WINDOW_CLOSED');

      const tdClaim = await claimThuongdoanVoyage(tdUid, { now: offlineTime, rng: () => 0.0 }); // worst-case RNG draw!
      assert.equal(tdClaim.success, true);
      assert.equal(tdClaim.event_resolved, false);
      const tdMinGross = tdMeta.opexPerCycle + Math.round(tdMeta.expectedDailyNet * 0.65);
      assert.ok(
        tdClaim.gross_payout >= tdMinGross,
        `ThuongDoan T${tier}: gross_payout ${tdClaim.gross_payout} < ${tdMinGross}`,
      );
      assert.equal(db._tables.user_thuongdoan_state.get(tdUid).ship_tier, tier, 'CapEx Ship Tier must NEVER downgrade!');
      assert.equal(db._tables.user_thuongdoan_state.get(tdUid).capex_invested, tdMeta.capexTotal, 'CapEx invested must NEVER decrease!');
      assertCleanDiscordPayload(tdClaim, `thuongdoan.offline_t${tier}`);

      // /tulong: activate -> go offline 72h/168h WITHOUT stabilizing -> harvest
      const tlAct = await activateTulongArray(tlUid, { veinId: 'hon_don_tuy_mach', now: t0, rng: createSeededRng(200 + tier) });
      assert.equal(tlAct.success, true);

      const tlLateStab = await stabilizeTulongArray(tlUid, { action: 'optimal', now: offlineTime });
      assert.equal(tlLateStab.success, false);
      assert.equal(tlLateStab.error, 'EVENT_WINDOW_CLOSED');

      const tlHarv = await harvestTulongArray(tlUid, { now: offlineTime, rng: () => 0.0 }); // worst-case RNG draw!
      assert.equal(tlHarv.success, true);
      assert.equal(tlHarv.event_resolved, false);
      const tlMinGross = tlMeta.opexPerCycle + Math.round(tlMeta.expectedDailyNet * 0.65);
      assert.ok(
        tlHarv.gross_payout >= tlMinGross,
        `TuLong T${tier}: gross_payout ${tlHarv.gross_payout} < ${tlMinGross}`,
      );
      assert.equal(db._tables.user_tulong_state.get(tlUid).array_tier, tier, 'CapEx Array Tier must NEVER downgrade!');
      assert.equal(db._tables.user_tulong_state.get(tlUid).capex_invested, tlMeta.capexTotal, 'CapEx invested must NEVER decrease!');
      assertCleanDiscordPayload(tlHarv, `tulong.offline_t${tier}`);
    }

    // 500-draw stress test on pure settlement helper for unhandled events
    const stressRng = createSeededRng(9999);
    for (let i = 0; i < 500; i += 1) {
      const tier = (i % 4) + 1;
      const tdMeta = THUONGDOAN_SHIP_TIERS[tier - 1];
      const sTd = resolveHeavyCycleSettlement({
        mode: 'thuongdoan',
        tier,
        opexPaid: tdMeta.opexPerCycle,
        spread: 0.10,
        eventResolved: false,
        eventFactor: null,
        hasCaptainSynergy: false,
        rng: stressRng,
      });
      assert.ok(sTd.grossPayout >= tdMeta.opexPerCycle + Math.round(sTd.expectedBaseNet * 0.65));

      const tlMeta = TULONG_ARRAY_TIERS[tier - 1];
      const sTl = resolveHeavyCycleSettlement({
        mode: 'tulong',
        tier,
        opexPaid: tlMeta.opexPerCycle,
        spread: 0.10,
        eventResolved: false,
        eventFactor: null,
        hasCaptainSynergy: false,
        rng: stressRng,
      });
      assert.ok(sTl.grossPayout >= tlMeta.opexPerCycle + Math.round(sTl.expectedBaseNet * 0.65));
    }
  } finally {
    __resetThuongdoanTestStore();
    __resetTulongTestStore();
  }
});

test('6. Deterministic 10,000-week Monte Carlo calibration (-25%): 33.75k +- 0.9k -> 42.188k +- 1.2k (+25.0% +- 1.0%) & 0% role leakage', () => {
  const WEEKS = 10_000;

  let tdT1Sum = 0;
  let tdT4Sum = 0;
  let tdT4Role3xSum = 0;
  let tlT1Sum = 0;
  let tlT4Sum = 0;
  let tlT4Role3xSum = 0;

  const rngTdT1 = createSeededRng(51001);
  const rngTdT4A = createSeededRng(52002);
  const rngTdT4B = createSeededRng(52002);
  const rngTlT1 = createSeededRng(61001);
  const rngTlT4A = createSeededRng(62002);
  const rngTlT4B = createSeededRng(62002);

  for (let w = 0; w < WEEKS; w += 1) {
    const routeId = THUONGDOAN_ROUTES[w % THUONGDOAN_ROUTES.length].id;
    const veinId = TULONG_VEINS[w % TULONG_VEINS.length].id;

    tdT1Sum += simulateThuongdoanWeek({ shipTier: 1, routeId, rng: rngTdT1 }).totalNetLt;
    tdT4Sum += simulateThuongdoanWeek({ shipTier: 4, routeId, roleLtMultiplier: 1.0, rng: rngTdT4A }).totalNetLt;
    tdT4Role3xSum += simulateThuongdoanWeek({ shipTier: 4, routeId, roleLtMultiplier: 3.0, rng: rngTdT4B }).totalNetLt;

    tlT1Sum += simulateTulongWeek({ arrayTier: 1, veinId, rng: rngTlT1 }).totalNetLt;
    tlT4Sum += simulateTulongWeek({ arrayTier: 4, veinId, roleLtMultiplier: 1.0, rng: rngTlT4A }).totalNetLt;
    tlT4Role3xSum += simulateTulongWeek({ arrayTier: 4, veinId, roleLtMultiplier: 3.0, rng: rngTlT4B }).totalNetLt;
  }

  const tdT1Mean = tdT1Sum / WEEKS;
  const tdT4Mean = tdT4Sum / WEEKS;
  const tdLiftPct = ((tdT4Mean - tdT1Mean) / tdT1Mean) * 100;

  const tlT1Mean = tlT1Sum / WEEKS;
  const tlT4Mean = tlT4Sum / WEEKS;
  const tlLiftPct = ((tlT4Mean - tlT1Mean) / tlT1Mean) * 100;

  const combinedT1Mean = tdT1Mean + tlT1Mean;
  const combinedT4Mean = tdT4Mean + tlT4Mean;
  const combinedLiftPct = ((combinedT4Mean - combinedT1Mean) / combinedT1Mean) * 100;

  // Individual modes (-25% calibrated: 33,750 +- 900 -> 42,188 +- 1,200 (+25.0% +- 1.0%))
  assert.ok(tdT1Mean >= 32_850 && tdT1Mean <= 34_650, `/thuongdoan T1 net mean out of bounds: ${tdT1Mean.toFixed(1)}`);
  assert.ok(tdT4Mean >= 40_988 && tdT4Mean <= 43_388, `/thuongdoan T4 net mean out of bounds: ${tdT4Mean.toFixed(1)}`);
  assert.ok(tdLiftPct >= 24.0 && tdLiftPct <= 26.0, `/thuongdoan lift out of bounds: +${tdLiftPct.toFixed(2)}%`);

  assert.ok(tlT1Mean >= 32_850 && tlT1Mean <= 34_650, `/tulong T1 net mean out of bounds: ${tlT1Mean.toFixed(1)}`);
  assert.ok(tlT4Mean >= 40_988 && tlT4Mean <= 43_388, `/tulong T4 net mean out of bounds: ${tlT4Mean.toFixed(1)}`);
  assert.ok(tlLiftPct >= 24.0 && tlLiftPct <= 26.0, `/tulong lift out of bounds: +${tlLiftPct.toFixed(2)}%`);

  // Combined (-25% calibrated: 67,500 +- 1,800 -> 84,375 +- 2,400 (+25.0% +- 1.0%))
  assert.ok(combinedT1Mean >= 65_700 && combinedT1Mean <= 69_300, `Combined T1 net mean out of bounds: ${combinedT1Mean.toFixed(1)}`);
  assert.ok(combinedT4Mean >= 81_975 && combinedT4Mean <= 86_775, `Combined T4 net mean out of bounds: ${combinedT4Mean.toFixed(1)}`);
  assert.ok(combinedLiftPct >= 24.0 && combinedLiftPct <= 26.0, `Combined lift out of bounds: +${combinedLiftPct.toFixed(2)}%`);

  // Zero external %LT role leakage
  assert.equal(tdT4Role3xSum, tdT4Sum, '/thuongdoan roleLtMultiplier: 3.0 must equal 1.0');
  assert.equal(tlT4Role3xSum, tlT4Sum, '/tulong roleLtMultiplier: 3.0 must equal 1.0');
});

test('7. Migration dry-run SQL: public.user_thuongdoan_state & public.user_tulong_state with RLS, grants & sync triggers', async () => {
  assert.deepEqual(
    V30_HEAVY_ECONOMY_TABLES.map((t) => t.tableName),
    ['user_thuongdoan_state', 'user_tulong_state'],
  );
  assert.equal(V30_ECONOMY_TABLES.length, 4);

  const dryRes = await runV30EconomyMigration(['--target', 'tuf', '--dry-run']);
  assert.equal(dryRes.mode, 'dry-run');
  assert.equal(dryRes.applied, false);
  assert.ok(dryRes.statementCount >= 16);

  const fullSql = buildV30EconomyModesMigrationStatements('tuf').join('\n');
  assert.match(fullSql, /CREATE TABLE IF NOT EXISTS public\.user_thuongdoan_state/i);
  assert.match(fullSql, /CREATE TABLE IF NOT EXISTS public\.user_tulong_state/i);
  assert.match(fullSql, /ALTER TABLE public\.user_thuongdoan_state ENABLE ROW LEVEL SECURITY/i);
  assert.match(fullSql, /ALTER TABLE public\.user_tulong_state ENABLE ROW LEVEL SECURITY/i);
  assert.match(fullSql, /REVOKE ALL ON TABLE[\s\S]*public\.user_thuongdoan_state[\s\S]*public\.user_tulong_state[\s\S]*FROM PUBLIC/i);
  assert.match(fullSql, /FROM anon/i);
  assert.match(fullSql, /FROM authenticated/i);
  assert.match(fullSql, /TO postgres/i);
  assert.match(fullSql, /TO service_role/i);
  assert.match(fullSql, /ON public\."user_thuongdoan_state"[\s\S]*fn_sumi_capture_sync_change\('user_id', 'tuf'\)/i);
  assert.match(fullSql, /ON public\."user_tulong_state"[\s\S]*fn_sumi_capture_sync_change\('user_id', 'tuf'\)/i);
});

test('8. Express router smoke tests for all 10 /api/v30/{thuongdoan,tulong}/* endpoints + 401 no-store + ?bg=1 + 500 sanitization', async () => {
  const uid = '999888777666555444';
  const prevApiKey = process.env.BACKEND_API_KEY;
  process.env.BACKEND_API_KEY = 'v30-task5-test-key';

  const db = createHeavyModesMockSupabase({
    users: [{ user_id: uid, username: 'HeavyRouterTester', level: 80, linh_thach: 500_000 }],
    user_pets: [
      { pet_id: 'pet-cap-1', user_id: uid, pet_type: 'bac_hai_huyen_vu_de', pet_name: 'Huyền Vũ Đế', element: 'Thủy', level: 85, is_active: true },
    ],
  });
  __setSupabaseMockForThuongdoan(db);
  __setSupabaseMockForTulong(db);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;
    const authHeaders = { 'content-type': 'application/json', 'x-api-key': 'v30-task5-test-key' };

    // Unauthorized POST blocked with 401 + Cache-Control: no-store
    const unauth = await fetch(`${base}/api/v30/thuongdoan/upgrade`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId: uid }),
    });
    assert.equal(unauth.status, 401);
    assert.equal(unauth.headers.get('cache-control'), 'no-store');

    const unauthTl = await fetch(`${base}/api/v30/tulong/upgrade`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId: uid }),
    });
    assert.equal(unauthTl.status, 401);
    assert.equal(unauthTl.headers.get('cache-control'), 'no-store');

    // HTTP Level gate checks (403 standard, 200 on ?bg=1)
    const uid44Http = '449999999999999944';
    const uid74Http = '749999999999999974';
    db._tables.users.set(uid44Http, { user_id: uid44Http, username: 'HttpLv44', level: 44, linh_thach: 500_000 });
    db._tables.users.set(uid74Http, { user_id: uid74Http, username: 'HttpLv74', level: 74, linh_thach: 500_000 });
    const lock44Unauth = await fetch(`${base}/api/v30/thuongdoan/hub/${uid44Http}`);
    assert.equal(lock44Unauth.status, 401);
    const lock44 = await fetch(`${base}/api/v30/thuongdoan/hub/${uid44Http}`, { headers: authHeaders });
    assert.equal(lock44.status, 403);
    const lock44Bg = await fetch(`${base}/api/v30/thuongdoan/hub/${uid44Http}?bg=1`, { headers: authHeaders });
    assert.equal(lock44Bg.status, 200);
    assert.equal((await lock44Bg.json()).error, 'LEVEL_LOCKED');
    const lock74 = await fetch(`${base}/api/v30/tulong/hub/${uid74Http}`, { headers: authHeaders });
    assert.equal(lock74.status, 403);
    const lock74Bg = await fetch(`${base}/api/v30/tulong/hub/${uid74Http}?bg=1`, { headers: authHeaders });
    assert.equal(lock74Bg.status, 200);
    assert.equal((await lock74Bg.json()).error, 'LEVEL_LOCKED');

    // --- /thuongdoan (5 endpoints) ---
    // 1. GET /api/v30/thuongdoan/hub/:userId
    const td1 = await fetch(`${base}/api/v30/thuongdoan/hub/${uid}`, { headers: authHeaders });
    assert.equal(td1.status, 200);
    const td1Json = await td1.json();
    assert.equal(td1Json.success, true);
    assertCleanDiscordPayload(td1Json, 'HTTP thuongdoan/hub');

    // 2. POST /api/v30/thuongdoan/upgrade
    const td2 = await fetch(`${base}/api/v30/thuongdoan/upgrade`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid }),
    });
    assert.equal(td2.status, 200);
    const td2Json = await td2.json();
    assert.equal(td2Json.success, true);
    assert.equal(td2Json.new_tier, 1);
    assert.equal(td2Json.capex_charged, 55_000);
    assertCleanDiscordPayload(td2Json, 'HTTP thuongdoan/upgrade');

    // 3. POST /api/v30/thuongdoan/dispatch
    const td3 = await fetch(`${base}/api/v30/thuongdoan/dispatch`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid, routeId: 'thanh_long_hai_dao', captainPetId: 'pet-cap-1' }),
    });
    assert.equal(td3.status, 200);
    const td3Json = await td3.json();
    assert.equal(td3Json.success, true);
    assert.equal(td3Json.opex_paid, 7_500);
    assertCleanDiscordPayload(td3Json, 'HTTP thuongdoan/dispatch');

    // Fast-forward active cycle timestamps by 5h so event window is open
    const tdState = db._tables.user_thuongdoan_state.get(uid);
    tdState.active_cycle.started_at = new Date(Date.now() - 5 * 3_600_000).toISOString();
    tdState.active_cycle.event_spawns_at = new Date(Date.now() - 1 * 3_600_000).toISOString();
    tdState.active_cycle.ends_at = new Date(Date.now() + 19 * 3_600_000).toISOString();
    db._tables.user_thuongdoan_state.set(uid, tdState);

    // 4. POST /api/v30/thuongdoan/resolve-event
    const td4 = await fetch(`${base}/api/v30/thuongdoan/resolve-event`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid, choice: 'optimal' }),
    });
    assert.equal(td4.status, 200);
    const td4Json = await td4.json();
    assert.equal(td4Json.success, true);
    assertCleanDiscordPayload(td4Json, 'HTTP thuongdoan/resolve-event');

    // Early claim with ?bg=1 returns HTTP 200 with CYCLE_NOT_READY
    const tdEarlyBg = await fetch(`${base}/api/v30/thuongdoan/claim?bg=1`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid }),
    });
    assert.equal(tdEarlyBg.status, 200);
    const tdEarlyBgJson = await tdEarlyBg.json();
    assert.equal(tdEarlyBgJson.success, false);
    assert.equal(tdEarlyBgJson.error, 'CYCLE_NOT_READY');

    // Fast-forward to +24h so claim succeeds
    const tdStateReady = db._tables.user_thuongdoan_state.get(uid);
    tdStateReady.active_cycle.ends_at = new Date(Date.now() - 60_000).toISOString();
    db._tables.user_thuongdoan_state.set(uid, tdStateReady);

    // 5. POST /api/v30/thuongdoan/claim
    const td5 = await fetch(`${base}/api/v30/thuongdoan/claim`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid }),
    });
    assert.equal(td5.status, 200);
    const td5Json = await td5.json();
    assert.equal(td5Json.success, true);
    assert.ok(td5Json.gross_payout > 7_500);
    assertCleanDiscordPayload(td5Json, 'HTTP thuongdoan/claim');

    // --- /tulong (5 endpoints) ---
    // 6. GET /api/v30/tulong/hub/:userId
    const tl1 = await fetch(`${base}/api/v30/tulong/hub/${uid}`, { headers: authHeaders });
    assert.equal(tl1.status, 200);
    const tl1Json = await tl1.json();
    assert.equal(tl1Json.success, true);
    assertCleanDiscordPayload(tl1Json, 'HTTP tulong/hub');

    // 7. POST /api/v30/tulong/upgrade
    const tl2 = await fetch(`${base}/api/v30/tulong/upgrade`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid }),
    });
    assert.equal(tl2.status, 200);
    const tl2Json = await tl2.json();
    assert.equal(tl2Json.success, true);
    assert.equal(tl2Json.new_tier, 1);
    assert.equal(tl2Json.capex_charged, 65_000);
    assertCleanDiscordPayload(tl2Json, 'HTTP tulong/upgrade');

    // 8. POST /api/v30/tulong/activate
    const tl3 = await fetch(`${base}/api/v30/tulong/activate`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid, veinId: 'huyen_bang_mach' }),
    });
    assert.equal(tl3.status, 200);
    const tl3Json = await tl3.json();
    assert.equal(tl3Json.success, true);
    assert.equal(tl3Json.opex_paid, 7_300);
    assertCleanDiscordPayload(tl3Json, 'HTTP tulong/activate');

    // Fast-forward 5h for stabilize window
    const tlState = db._tables.user_tulong_state.get(uid);
    tlState.active_cycle.started_at = new Date(Date.now() - 5 * 3_600_000).toISOString();
    tlState.active_cycle.event_spawns_at = new Date(Date.now() - 1 * 3_600_000).toISOString();
    tlState.active_cycle.ends_at = new Date(Date.now() + 19 * 3_600_000).toISOString();
    db._tables.user_tulong_state.set(uid, tlState);

    // 9. POST /api/v30/tulong/stabilize
    const tl4 = await fetch(`${base}/api/v30/tulong/stabilize`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid, action: 'optimal' }),
    });
    assert.equal(tl4.status, 200);
    const tl4Json = await tl4.json();
    assert.equal(tl4Json.success, true);
    assertCleanDiscordPayload(tl4Json, 'HTTP tulong/stabilize');

    // Fast-forward to +24h so harvest succeeds
    const tlStateReady = db._tables.user_tulong_state.get(uid);
    tlStateReady.active_cycle.ends_at = new Date(Date.now() - 60_000).toISOString();
    db._tables.user_tulong_state.set(uid, tlStateReady);

    // 10. POST /api/v30/tulong/harvest
    const tl5 = await fetch(`${base}/api/v30/tulong/harvest`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userId: uid }),
    });
    assert.equal(tl5.status, 200);
    const tl5Json = await tl5.json();
    assert.equal(tl5Json.success, true);
    assert.ok(tl5Json.gross_payout > 7_300);
    assertCleanDiscordPayload(tl5Json, 'HTTP tulong/harvest');

    // DB & infra 500 error sanitization check on both modes (zero leakage)
    for (const [tableName, endpoint, expectedErr] of [
      ['user_thuongdoan_state', `/api/v30/thuongdoan/hub/${uid}`, 'THUONGDOAN_HUB_FAILED'],
      ['user_tulong_state', `/api/v30/tulong/hub/${uid}`, 'TULONG_HUB_FAILED'],
    ]) {
      db._tables.throwOnTable = tableName;
      db._tables.throwMessage = `connect ECONNREFUSED 127.0.0.1:5435 on ${tableName}`;
      const errRes = await fetch(`${base}${endpoint}`, { headers: authHeaders });
      assert.equal(errRes.status, 500);
      const errJson = await errRes.json();
      assert.equal(errJson.success, false);
      assert.equal(errJson.error, expectedErr);
      for (const field of ['message', 'description', 'body_text']) {
        const val = String(errJson[field] || '');
        assert.ok(!val.includes(tableName), `${endpoint} leaked table name in ${field}`);
        assert.ok(!val.includes('ECONNREFUSED'), `${endpoint} leaked ECONNREFUSED in ${field}`);
        assert.ok(!val.includes('127.0.0.1:5435'), `${endpoint} leaked internal port in ${field}`);
      }
      assertCleanDiscordPayload(errJson, `HTTP ${endpoint} 500`);
    }
    db._tables.throwOnTable = null;
    db._tables.throwMessage = null;

    // rpc_adjust_user_lt Postgres/TCP failure sanitization across ALL 6 heavy-mode settlement paths
    const rpcErrPayload = { code: '08006', message: 'connect ECONNREFUSED 127.0.0.1:5435 on rpc_adjust_user_lt' };
    const assertSanitizedSettlement500 = async (path, body, label) => {
      const res = await fetch(`${base}${path}`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(body),
      });
      assert.equal(res.status, 500, `${label}: expected HTTP 500`);
      const json = await res.json();
      assert.equal(json.success, false, `${label}: expected success=false`);
      assert.equal(json.error, 'LT_SETTLEMENT_FAILED', `${label}: expected safe error code LT_SETTLEMENT_FAILED`);
      for (const field of ['error', 'message', 'description', 'body_text']) {
        const val = String(json[field] || '');
        assert.ok(!val.includes('ECONNREFUSED'), `${label} leaked ECONNREFUSED in ${field}`);
        assert.ok(!val.includes('127.0.0.1'), `${label} leaked host in ${field}`);
        assert.ok(!val.includes('5435'), `${label} leaked port in ${field}`);
        assert.ok(!val.includes('rpc_adjust_user_lt'), `${label} leaked RPC name in ${field}`);
      }
      assertCleanDiscordPayload(json, label);
    };

    db._tables.rpcError = rpcErrPayload;
    db._tables.rpcErrorFn = 'rpc_adjust_user_lt';

    // 1) /thuongdoan upgrade & dispatch
    await assertSanitizedSettlement500('/api/v30/thuongdoan/upgrade', { userId: uid }, 'HTTP rpcErr thuongdoan/upgrade');
    await assertSanitizedSettlement500(
      '/api/v30/thuongdoan/dispatch',
      { userId: uid, routeId: 'thanh_long_hai_dao', captainPetId: 'pet-cap-1' },
      'HTTP rpcErr thuongdoan/dispatch',
    );
    // 2) /tulong upgrade & activate
    await assertSanitizedSettlement500('/api/v30/tulong/upgrade', { userId: uid }, 'HTTP rpcErr tulong/upgrade');
    await assertSanitizedSettlement500(
      '/api/v30/tulong/activate',
      { userId: uid, veinId: 'huyen_bang_mach' },
      'HTTP rpcErr tulong/activate',
    );

    // 3) Seed ready-to-claim & ready-to-harvest active cycles, then trigger rpc error on claim & harvest
    const readyPastIso = new Date(Date.now() - 25 * 3_600_000).toISOString();
    const readyEndsIso = new Date(Date.now() - 60_000).toISOString();
    const tdClaimRow = db._tables.user_thuongdoan_state.get(uid);
    tdClaimRow.active_cycle = {
      cycle_tier: 1,
      tier_multiplier: 1.0,
      opex_paid: 7_500,
      expected_base_net: 6_429,
      route_id: 'thanh_long_hai_dao',
      route_spread: 0.04,
      captain_pet: { pet_id: 'pet-cap-1', pet_name: 'Huyền Vũ Đế', has_route_synergy: true },
      started_at: readyPastIso,
      event_spawns_at: readyPastIso,
      ends_at: readyEndsIso,
      event_id: 'bao_linh_khi',
      event_resolved: true,
      event_factor: 1.0,
    };
    db._tables.user_thuongdoan_state.set(uid, tdClaimRow);

    const tlHarvRow = db._tables.user_tulong_state.get(uid);
    tlHarvRow.active_cycle = {
      cycle_tier: 1,
      tier_multiplier: 1.0,
      opex_paid: 7_300,
      expected_base_net: 6_429,
      vein_id: 'huyen_bang_mach',
      vein_spread: 0.04,
      pve_protected: true,
      started_at: readyPastIso,
      event_spawns_at: readyPastIso,
      ends_at: readyEndsIso,
      event_id: 'dia_hoa_xung_mach',
      event_resolved: true,
      event_factor: 1.0,
    };
    db._tables.user_tulong_state.set(uid, tlHarvRow);

    await assertSanitizedSettlement500('/api/v30/thuongdoan/claim', { userId: uid }, 'HTTP rpcErr thuongdoan/claim');
    await assertSanitizedSettlement500('/api/v30/tulong/harvest', { userId: uid }, 'HTTP rpcErr tulong/harvest');

    db._tables.rpcError = null;
    db._tables.rpcErrorFn = null;
  } finally {
    await new Promise((resolve) => server.close(resolve));
    __resetThuongdoanTestStore();
    __resetTulongTestStore();
    if (prevApiKey === undefined) delete process.env.BACKEND_API_KEY;
    else process.env.BACKEND_API_KEY = prevApiKey;
  }
});

test('9. Write-Ahead Optimistic CAS concurrency guard on /thuongdoan & /tulong: 409 CONCURRENT_STATE_CONFLICT with 0 double LT minted & 0 double LT debited', async () => {
  const t0 = new Date('2026-12-17T00:00:00.000Z');
  const t24h = new Date(t0.getTime() + 24 * 3_600_000);
  const uid = '919191919191919191';
  const freshUid = '919191919191919192';

  const readyCycleTd = {
    cycle_tier: 1,
    tier_multiplier: 1.0,
    opex_paid: 7_500,
    expected_base_net: 4_821,
    route_id: 'thanh_long_hai_dao',
    route_spread: 0.04,
    captain_pet: { pet_id: null, pet_name: 'Thuyền Phó Thương Hội', has_route_synergy: false },
    started_at: t0.toISOString(),
    event_spawns_at: new Date(t0.getTime() + 4 * 3_600_000).toISOString(),
    ends_at: t24h.toISOString(),
    event_id: 'bao_linh_khi',
    event_resolved: true,
    event_factor: 1.0,
  };
  const readyCycleTl = {
    cycle_tier: 1,
    tier_multiplier: 1.0,
    opex_paid: 7_300,
    expected_base_net: 4_821,
    vein_id: 'huyen_bang_mach',
    vein_spread: 0.04,
    pve_protected: true,
    started_at: t0.toISOString(),
    event_spawns_at: new Date(t0.getTime() + 4 * 3_600_000).toISOString(),
    ends_at: t24h.toISOString(),
    event_id: 'dia_hoa_xung_mach',
    event_resolved: true,
    event_factor: 1.0,
  };

  const db = createHeavyModesMockSupabase({
    users: [
      { user_id: uid, username: 'CasHeavyTester', level: 85, linh_thach: 300_000 },
      { user_id: freshUid, username: 'CasFreshHeavy', level: 85, linh_thach: 300_000 },
    ],
    user_thuongdoan_state: [{
      user_id: uid,
      ship_tier: 1,
      capex_invested: 55_000,
      active_cycle: readyCycleTd,
      lifetime_cycles: 0,
      lifetime_opex_paid: 0,
      lifetime_gross_lt: 0,
      lifetime_net_lt: 0,
      updated_at: '2026-12-17T00:00:00.000Z',
    }],
    user_tulong_state: [{
      user_id: uid,
      array_tier: 1,
      capex_invested: 65_000,
      active_cycle: readyCycleTl,
      lifetime_cycles: 0,
      lifetime_opex_paid: 0,
      lifetime_gross_lt: 0,
      lifetime_net_lt: 0,
      updated_at: '2026-12-17T00:00:00.000Z',
    }],
  });
  __setSupabaseMockForThuongdoan(db);
  __setSupabaseMockForTulong(db);

  try {
    const bumpUpdatedAtOnUpdate = (targetTable) => {
      let fired = false;
      db._tables.onBeforeWrite = ({ tableName, action, tables }) => {
        if (!fired && tableName === targetTable && action === 'update') {
          fired = true;
          const row = tables[tableName].get(uid);
          if (row) {
            row.updated_at = '2026-12-17T23:59:59.999Z';
            tables[tableName].set(uid, row);
          }
        }
      };
    };

    // 9a. Payout paths: stale updated_at -> 409 CONCURRENT_STATE_CONFLICT with ZERO LT minted and ZERO RPC calls!
    const rpcCountBeforeTdClaim = db._rpcCalls.length;
    bumpUpdatedAtOnUpdate('user_thuongdoan_state');
    const tdClaimConflict = await claimThuongdoanVoyage(uid, { now: t24h, rng: createSeededRng(10) });
    assert.equal(tdClaimConflict.ok, false);
    assert.equal(tdClaimConflict.success, false);
    assert.equal(tdClaimConflict.status, 409);
    assert.equal(tdClaimConflict.error, 'CONCURRENT_STATE_CONFLICT');
    assert.equal(db._tables.users.get(uid).linh_thach, 300_000, 'Conflicted claimThuongdoanVoyage MUST mint 0 LT');
    assert.equal(db._rpcCalls.length, rpcCountBeforeTdClaim, 'Write-Ahead CAS must block BEFORE calling rpc_adjust_user_lt');
    assertCleanDiscordPayload(tdClaimConflict, 'thuongdoan.claim.conflict');

    const rpcCountBeforeTlHarv = db._rpcCalls.length;
    bumpUpdatedAtOnUpdate('user_tulong_state');
    const tlHarvConflict = await harvestTulongArray(uid, { now: t24h, rng: createSeededRng(11) });
    assert.equal(tlHarvConflict.ok, false);
    assert.equal(tlHarvConflict.success, false);
    assert.equal(tlHarvConflict.status, 409);
    assert.equal(tlHarvConflict.error, 'CONCURRENT_STATE_CONFLICT');
    assert.equal(db._tables.users.get(uid).linh_thach, 300_000, 'Conflicted harvestTulongArray MUST mint 0 LT');
    assert.equal(db._rpcCalls.length, rpcCountBeforeTlHarv);

    // 9b. Debit paths (upgrade + dispatch/activate): stale updated_at -> 409 AND immediate LT refund (0 net LT debited)!
    db._tables.user_thuongdoan_state.get(uid).active_cycle = null;
    db._tables.user_thuongdoan_state.get(uid).updated_at = '2026-12-17T01:00:00.000Z';
    bumpUpdatedAtOnUpdate('user_thuongdoan_state');
    const tdUpConflict = await upgradeThuongdoanShip(uid, { now: t24h });
    assert.equal(tdUpConflict.ok, false);
    assert.equal(tdUpConflict.status, 409);
    assert.equal(tdUpConflict.error, 'CONCURRENT_STATE_CONFLICT');
    assert.equal(db._tables.users.get(uid).linh_thach, 300_000, 'Conflicted upgradeThuongdoanShip MUST refund CapEx');
    assert.equal(db._tables.user_thuongdoan_state.get(uid).ship_tier, 1);

    db._tables.user_thuongdoan_state.get(uid).updated_at = '2026-12-17T02:00:00.000Z';
    bumpUpdatedAtOnUpdate('user_thuongdoan_state');
    const tdDispConflict = await dispatchThuongdoanVoyage(uid, { routeId: 'thanh_long_hai_dao', now: t24h, rng: createSeededRng(12) });
    assert.equal(tdDispConflict.ok, false);
    assert.equal(tdDispConflict.status, 409);
    assert.equal(tdDispConflict.error, 'CONCURRENT_STATE_CONFLICT');
    assert.equal(db._tables.users.get(uid).linh_thach, 300_000, 'Conflicted dispatchThuongdoanVoyage MUST refund OpEx');
    assert.equal(db._tables.user_thuongdoan_state.get(uid).active_cycle, null);

    db._tables.user_tulong_state.get(uid).active_cycle = null;
    db._tables.user_tulong_state.get(uid).updated_at = '2026-12-17T01:00:00.000Z';
    bumpUpdatedAtOnUpdate('user_tulong_state');
    const tlUpConflict = await upgradeTulongArray(uid, { now: t24h });
    assert.equal(tlUpConflict.ok, false);
    assert.equal(tlUpConflict.status, 409);
    assert.equal(tlUpConflict.error, 'CONCURRENT_STATE_CONFLICT');
    assert.equal(db._tables.users.get(uid).linh_thach, 300_000, 'Conflicted upgradeTulongArray MUST refund CapEx');
    assert.equal(db._tables.user_tulong_state.get(uid).array_tier, 1);

    db._tables.user_tulong_state.get(uid).updated_at = '2026-12-17T02:00:00.000Z';
    bumpUpdatedAtOnUpdate('user_tulong_state');
    const tlActConflict = await activateTulongArray(uid, { veinId: 'huyen_bang_mach', now: t24h, rng: createSeededRng(13) });
    assert.equal(tlActConflict.ok, false);
    assert.equal(tlActConflict.status, 409);
    assert.equal(tlActConflict.error, 'CONCURRENT_STATE_CONFLICT');
    assert.equal(db._tables.users.get(uid).linh_thach, 300_000, 'Conflicted activateTulongArray MUST refund OpEx');
    assert.equal(db._tables.user_tulong_state.get(uid).active_cycle, null);

    // 9c. Brand-new user insert 23505 race on upgrade -> 409 + immediate LT refund (0 double debit)!
    db._tables.onBeforeWrite = ({ tableName, action, tables }) => {
      if (tableName === 'user_thuongdoan_state' && action === 'insert') {
        tables.user_thuongdoan_state.set(freshUid, {
          user_id: freshUid, ship_tier: 1, capex_invested: 55_000, active_cycle: null,
          lifetime_cycles: 0, lifetime_opex_paid: 0, lifetime_gross_lt: 0, lifetime_net_lt: 0,
          updated_at: '2026-12-17T00:00:00.001Z',
        });
      }
      if (tableName === 'user_tulong_state' && action === 'insert') {
        tables.user_tulong_state.set(freshUid, {
          user_id: freshUid, array_tier: 1, capex_invested: 65_000, active_cycle: null,
          lifetime_cycles: 0, lifetime_opex_paid: 0, lifetime_gross_lt: 0, lifetime_net_lt: 0,
          updated_at: '2026-12-17T00:00:00.001Z',
        });
      }
    };
    const tdInsRace = await upgradeThuongdoanShip(freshUid, { now: t0 });
    assert.equal(tdInsRace.status, 409);
    assert.equal(tdInsRace.error, 'CONCURRENT_STATE_CONFLICT');
    const tlInsRace = await upgradeTulongArray(freshUid, { now: t0 });
    assert.equal(tlInsRace.status, 409);
    assert.equal(tlInsRace.error, 'CONCURRENT_STATE_CONFLICT');
    assert.equal(db._tables.users.get(freshUid).linh_thach, 300_000, 'Insert 23505 race on CapEx upgrade MUST refund LT');

    // 9d. Payout ledger failure AFTER Write-Ahead CAS commit -> compensating restore preserves active_cycle!
    db._tables.onBeforeWrite = null;
    db._tables.user_thuongdoan_state.get(uid).active_cycle = readyCycleTd;
    db._tables.user_tulong_state.get(uid).active_cycle = readyCycleTl;
    db._tables.rpcError = { code: '08006', message: 'ledger down' };
    db._tables.rpcErrorFn = 'rpc_adjust_user_lt';
    const failTdClaim = await claimThuongdoanVoyage(uid, { now: t24h, rng: createSeededRng(14) });
    assert.equal(failTdClaim.success, false);
    assert.equal(failTdClaim.status, 500);
    assert.ok(db._tables.user_thuongdoan_state.get(uid).active_cycle, 'Compensating restore must restore /thuongdoan active_cycle');
    const failTlHarv = await harvestTulongArray(uid, { now: t24h, rng: createSeededRng(15) });
    assert.equal(failTlHarv.success, false);
    assert.equal(failTlHarv.status, 500);
    assert.ok(db._tables.user_tulong_state.get(uid).active_cycle, 'Compensating restore must restore /tulong active_cycle');
    db._tables.rpcError = null;
    db._tables.rpcErrorFn = null;
  } finally {
    __resetThuongdoanTestStore();
    __resetTulongTestStore();
  }
});
