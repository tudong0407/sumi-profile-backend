/**
 * tests/tier1-features/v3-1-decay-and-element10.test.js
 * SuMi Ver 3.1 Task 1 — Foundation:
 *  - ELEMENTS_10 & normalizeElement10() (legacy normalizeElement() 100% untouched)
 *  - activePveDecayService.js (100/60/30/15% permanent floor, 0% external Role %LT, UTC+7)
 *  - Review Focus #1: Concurrent CAS fight #20->#21 & midnight UTC+7 boundary race safety
 *  - migrate_v3_1_santhu_and_decay.mjs (4 tables, RPC, RLS, REVOKE/GRANT, 3-node triggers)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  normalizeElement,
  normalizeElement10,
  ELEMENTS_10,
  getElementalMultiplier,
} from '../../src/services/battleEngine/elementalMatrix.js';

import {
  getVnDateKey,
  getVnWeekKey,
  computeDecayMultiplier,
  applySoftDecayLt,
  consumeActivePveFightAtomic,
  getActivePveDailyCount,
  __setSupabaseMockForDecay,
  __resetDecayTestStore,
} from '../../src/services/activePveDecayService.js';

import {
  V31_SANTHU_AND_DECAY_TABLES,
  buildV31SanthuAndDecayMigrationStatements,
  runMigration as runV31Migration,
} from '../../scripts/migrate_v3_1_santhu_and_decay.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKTREE_ROOT = path.resolve(__dirname, '..', '..');

/**
 * Simulates a PostgreSQL-backed Supabase mock with artificial async delay
 * so concurrent callers actually interleave reads and writes, testing real CAS safety.
 */
function createAsyncCasDecayMockSupabase(initialRows = [], { useRpc = false, jitterMs = 6 } = {}) {
  const rows = new Map();
  for (const r of initialRows) {
    const key = `${r.user_id}|${r.mode_key}|${r.vn_date}`;
    rows.set(key, { ...r });
  }
  const delay = () => new Promise((resolve) => setTimeout(resolve, Math.floor(Math.random() * jitterMs) + 2));

  const mock = {
    _rows: rows,
    from(table) {
      assert.equal(table, 'user_active_pve_daily');
      return {
        select() {
          const filters = {};
          const q = {
            eq(col, val) {
              filters[col] = val;
              return q;
            },
            async maybeSingle() {
              await delay();
              const key = `${filters.user_id}|${filters.mode_key}|${filters.vn_date}`;
              const found = rows.get(key);
              return { data: found ? { ...found } : null, error: null };
            },
          };
          return q;
        },
        insert(payload) {
          return {
            select() {
              return {
                async maybeSingle() {
                  await delay();
                  const key = `${payload.user_id}|${payload.mode_key}|${payload.vn_date}`;
                  if (rows.has(key)) {
                    return {
                      data: null,
                      error: { code: '23505', message: 'duplicate key value violates unique constraint' },
                    };
                  }
                  const stored = { ...payload };
                  rows.set(key, stored);
                  return { data: { ...stored }, error: null };
                },
              };
            },
          };
        },
        update(patch) {
          const filters = {};
          const q = {
            eq(col, val) {
              filters[col] = val;
              return q;
            },
            select() {
              return (async () => {
                await delay();
                const key = `${filters.user_id}|${filters.mode_key}|${filters.vn_date}`;
                const existing = rows.get(key);
                if (!existing) return { data: [], error: null };
                if (filters.fights_today !== undefined && Number(existing.fights_today) !== Number(filters.fights_today)) {
                  return { data: [], error: null };
                }
                const updated = { ...existing, ...patch };
                rows.set(key, updated);
                return { data: [{ ...updated }], error: null };
              })();
            },
          };
          return q;
        },
      };
    },
  };

  if (useRpc) {
    mock.rpc = async (fnName, params) => {
      if (fnName !== 'rpc_consume_active_pve_fight') {
        return { data: null, error: { code: 'PGRST202', message: `Unknown mock RPC ${fnName}` } };
      }
      await delay();
      const key = `${params.p_user_id}|${params.p_mode_key}|${params.p_vn_date}`;
      const existing = rows.get(key);
      const nextCount = (existing ? Number(existing.fights_today) : 0) + 1;
      rows.set(key, {
        user_id: params.p_user_id,
        mode_key: params.p_mode_key,
        vn_date: params.p_vn_date,
        fights_today: nextCount,
        updated_at: new Date().toISOString(),
      });
      return { data: [{ fights_today: nextCount }], error: null };
    };
  }

  return mock;
}

test('normalizeElement10 separates HuKhong and HonDon while legacy normalizeElement stays unchanged', () => {
  assert.equal(ELEMENTS_10.length, 10);
  assert.deepEqual([...ELEMENTS_10], [
    'Kim', 'Moc', 'Tho', 'Thuy', 'Hoa', 'Loi', 'Am', 'Quang', 'HuKhong', 'HonDon',
  ]);
  assert.equal(normalizeElement10('Hư Không'), 'HuKhong');
  assert.equal(normalizeElement10('hu_khong'), 'HuKhong');
  assert.equal(normalizeElement10('void'), 'HuKhong');
  assert.equal(normalizeElement10('Hỗn Độn'), 'HonDon');
  assert.equal(normalizeElement10('hon_don'), 'HonDon');
  assert.equal(normalizeElement10('chaos'), 'HonDon');
  assert.equal(normalizeElement10('Kim'), 'Kim');
  assert.equal(normalizeElement10('Mộc'), 'Moc');
  assert.equal(normalizeElement10('Thổ'), 'Tho');
  assert.equal(normalizeElement10('Nham'), 'Tho');
  assert.equal(normalizeElement10('Thủy'), 'Thuy');
  assert.equal(normalizeElement10('Băng'), 'Thuy');
  assert.equal(normalizeElement10('Hỏa'), 'Hoa');
  assert.equal(normalizeElement10('Lôi'), 'Loi');
  assert.equal(normalizeElement10('Ám'), 'Am');
  assert.equal(normalizeElement10('dark'), 'Am');
  assert.equal(normalizeElement10('Quang'), 'Quang');
  // Legacy normalizeElement MUST remain 100% untouched
  assert.equal(normalizeElement('Hư Không'), 'HonDon');
  assert.equal(normalizeElement('Hỗn Độn'), 'HonDon');
  // Convenience multiplier helper
  assert.equal(getElementalMultiplier('Kim', 'Moc'), 1.3);
  assert.equal(getElementalMultiplier('Moc', 'Kim'), 0.8);
});

test('computeDecayMultiplier matches exact 100/60/30/15 tiers with 0% external Role LT', () => {
  assert.deepEqual(computeDecayMultiplier(1), { tier: 1, mult: 1.0, remainingInTier: 19 });
  assert.deepEqual(computeDecayMultiplier(20), { tier: 1, mult: 1.0, remainingInTier: 0 });
  assert.deepEqual(computeDecayMultiplier(21), { tier: 2, mult: 0.6, remainingInTier: 29 });
  assert.deepEqual(computeDecayMultiplier(50), { tier: 2, mult: 0.6, remainingInTier: 0 });
  assert.deepEqual(computeDecayMultiplier(51), { tier: 3, mult: 0.3, remainingInTier: 49 });
  assert.deepEqual(computeDecayMultiplier(100), { tier: 3, mult: 0.3, remainingInTier: 0 });
  assert.equal(computeDecayMultiplier(101).tier, 4);
  assert.equal(computeDecayMultiplier(101).mult, 0.15);
  assert.equal(computeDecayMultiplier(500).tier, 4);
  assert.equal(computeDecayMultiplier(500).mult, 0.15);
  assert.equal(applySoftDecayLt(150, 1, { externalRoleLtPct: 250 }), 150);
  assert.equal(applySoftDecayLt(150, 101, { externalRoleLtPct: 250 }), 23);
  assert.equal(applySoftDecayLt(100, 21, { externalRoleLtPct: 999 }), 60);
  assert.equal(applySoftDecayLt(130, 51, { externalRoleLtPct: 500 }), 39);
});

test('getVnDateKey and getVnWeekKey use UTC+7 midnight boundary cleanly', () => {
  assert.equal(getVnDateKey(Date.UTC(2026, 11, 18, 16, 59, 59)), '2026-12-18');
  assert.equal(getVnDateKey(Date.UTC(2026, 11, 18, 17, 0, 0)), '2026-12-19');
  // Sunday 23:59:59 VN vs Monday 00:00:00 VN must cross ISO week key
  const sunEnd = Date.UTC(2026, 11, 20, 16, 59, 59); // 2026-12-20 23:59:59 VN (Sun)
  const monStart = Date.UTC(2026, 11, 20, 17, 0, 0); // 2026-12-21 00:00:00 VN (Mon)
  assert.notEqual(getVnWeekKey(sunEnd), getVnWeekKey(monStart));
});

test('Review Focus #1: concurrent CAS crossing fight #20->#21 never awards double Tier-1 100%', async () => {
  const fixedNow = Date.UTC(2026, 11, 18, 10, 0, 0); // 2026-12-18 17:00 VN
  const dateKey = getVnDateKey(fixedNow);

  // Test fallback CAS path (without RPC) under concurrent calls
  const mockFallback = createAsyncCasDecayMockSupabase([
    { user_id: 'u_cas_1', mode_key: 'santhu', vn_date: dateKey, fights_today: 19 },
  ], { useRpc: false });
  __setSupabaseMockForDecay(mockFallback);

  try {
    const [rA, rB] = await Promise.all([
      consumeActivePveFightAtomic('u_cas_1', 'santhu', { nowMs: fixedNow }),
      consumeActivePveFightAtomic('u_cas_1', 'santhu', { nowMs: fixedNow }),
    ]);

    const indices = [rA.fightIndex, rB.fightIndex].sort((a, b) => a - b);
    const mults = [rA.mult, rB.mult].sort((a, b) => b - a);
    assert.deepEqual(indices, [20, 21]);
    assert.deepEqual(mults, [1.0, 0.6]);
    assert.equal(await getActivePveDailyCount('u_cas_1', 'santhu', { nowMs: fixedNow }), 21);

    // Burst 10 concurrent fights starting from 18 on RPC path
    const mockRpc = createAsyncCasDecayMockSupabase([
      { user_id: 'u_cas_2', mode_key: 'santhu', vn_date: dateKey, fights_today: 18 },
    ], { useRpc: true });
    __setSupabaseMockForDecay(mockRpc);

    const burst = await Promise.all(
      Array.from({ length: 10 }, () => consumeActivePveFightAtomic('u_cas_2', 'santhu', { nowMs: fixedNow })),
    );
    const burstIndices = burst.map((b) => b.fightIndex).sort((a, b) => a - b);
    assert.deepEqual(burstIndices, [19, 20, 21, 22, 23, 24, 25, 26, 27, 28]);
    assert.equal(burst.filter((b) => b.tier === 1).length, 2);
    assert.equal(burst.filter((b) => b.tier === 2).length, 8);
  } finally {
    __resetDecayTestStore();
  }
});

test('Review Focus #1: concurrent requests straddling 23:59:59->00:00:00 UTC+7 stay isolated per VN date', async () => {
  const beforeMidnight = Date.UTC(2026, 11, 18, 16, 59, 59); // 2026-12-18 23:59:59 VN
  const afterMidnight = Date.UTC(2026, 11, 18, 17, 0, 0);    // 2026-12-19 00:00:00 VN

  const mock = createAsyncCasDecayMockSupabase([
    { user_id: 'u_mid', mode_key: 'santhu', vn_date: '2026-12-18', fights_today: 100 },
  ], { useRpc: false });
  __setSupabaseMockForDecay(mock);

  try {
    const [oldDay, newDay1, newDay2] = await Promise.all([
      consumeActivePveFightAtomic('u_mid', 'santhu', { nowMs: beforeMidnight }),
      consumeActivePveFightAtomic('u_mid', 'santhu', { nowMs: afterMidnight }),
      consumeActivePveFightAtomic('u_mid', 'santhu', { nowMs: afterMidnight }),
    ]);

    assert.equal(oldDay.dateKey, '2026-12-18');
    assert.equal(oldDay.fightIndex, 101);
    assert.equal(oldDay.tier, 4);
    assert.equal(oldDay.mult, 0.15);

    const nextIndices = [newDay1.fightIndex, newDay2.fightIndex].sort((a, b) => a - b);
    assert.equal(newDay1.dateKey, '2026-12-19');
    assert.equal(newDay2.dateKey, '2026-12-19');
    assert.deepEqual(nextIndices, [1, 2]);
    assert.equal(newDay1.mult, 1.0);
    assert.equal(newDay2.mult, 1.0);
  } finally {
    __resetDecayTestStore();
  }
});

test('migrate_v3_1_santhu_and_decay.mjs generates idempotent DDL, RPC, RLS, and 3-node triggers & is hooked in server.js', async () => {
  const tableNames = V31_SANTHU_AND_DECAY_TABLES.map((t) => t.tableName);
  assert.deepEqual(tableNames, [
    'user_active_pve_daily',
    'santhu_codex_progress',
    'santhu_user_state',
    'signature_lt_ticket_daily',
  ]);

  const dry = await runV31Migration(['--target', 'tuf', '--dry-run']);
  assert.equal(dry.mode, 'dry-run');
  assert.equal(dry.applied, false);
  const fullSql = buildV31SanthuAndDecayMigrationStatements('tuf').join('\n');

  for (const tbl of tableNames) {
    assert.match(fullSql, new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${tbl}\\b`));
    assert.match(fullSql, new RegExp(`ALTER TABLE public\\.${tbl} ENABLE ROW LEVEL SECURITY`));
    assert.match(fullSql, new RegExp(`ON public\\."${tbl}"`));
  }
  assert.match(fullSql, /CREATE OR REPLACE FUNCTION public\.rpc_consume_active_pve_fight/);
  assert.match(fullSql, /ON CONFLICT \(user_id, mode_key, vn_date\)/);
  assert.match(fullSql, /fn_sumi_capture_sync_change\('user_id,mode_key,vn_date', 'tuf'\)/);
  assert.match(fullSql, /fn_sumi_capture_sync_change\('user_id,zone_key', 'tuf'\)/);
  assert.match(fullSql, /fn_sumi_capture_sync_change\('user_id', 'tuf'\)/);
  assert.match(fullSql, /fn_sumi_capture_sync_change\('user_id,vn_date', 'tuf'\)/);

  const serverSrc = fs.readFileSync(path.join(WORKTREE_ROOT, 'src', 'server.js'), 'utf8');
  assert.match(serverSrc, /migrate_v3_1_santhu_and_decay\.mjs/);
});
