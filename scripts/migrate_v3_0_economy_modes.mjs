/**
 * scripts/migrate_v3_0_economy_modes.mjs
 *
 * Idempotent 3-Node DB Migration for SuMi Ver 3.0 Economy Modes:
 *  - Task 4 (Daily LT Modes, Lv.1+, 0 LT capital):
 *      - `public.user_truytinh_state` (/truytinh — Quan Tinh Trích Nguyệt)
 *      - `public.user_batdiep_state`  (/batdiep  — Bách Hoa Bộ Điệp)
 *  - Task 5 (Heavy Investment LT Modes — Lv.45+ / Lv.75+, 1.250x cap, 100% principal protection):
 *      - `public.user_thuongdoan_state` (/thuongdoan — Vân Hải Tiên Chu Thương Đoàn)
 *      - `public.user_tulong_state`     (/tulong     — Long Mạch Tụ Linh Đại Trận, 100% Private PvE)
 *  - Enables Row Level Security (`ENABLE ROW LEVEL SECURITY`) on all new tables
 *  - Revokes PostgREST public access (`PUBLIC`, `anon`, `authenticated`) and grants `postgres`, `service_role`
 *  - Installs `trg_sumi_sync_capture` sync triggers when `public.fn_sumi_capture_sync_change()` exists
 *
 * Usage:
 *   node scripts/migrate_v3_0_economy_modes.mjs --dry-run                    (default — safe, prints SQL plan only)
 *   node scripts/migrate_v3_0_economy_modes.mjs --target tuf --apply
 *   node scripts/migrate_v3_0_economy_modes.mjs --target legacy --apply
 *   node scripts/migrate_v3_0_economy_modes.mjs --target supa --apply
 *   node scripts/migrate_v3_0_economy_modes.mjs --target all --apply
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import 'dotenv/config';
import { resolveTargetPgCandidates } from './migrate_v2_2_sync_triggers.mjs';

const { Client } = pg;
const __filename = fileURLToPath(import.meta.url);

export const V30_DAILY_ECONOMY_TABLES = Object.freeze([
  Object.freeze({ tableName: 'user_truytinh_state', pkColumn: 'user_id' }),
  Object.freeze({ tableName: 'user_batdiep_state', pkColumn: 'user_id' }),
]);

// Task 5 Heavy Economy Modes (/thuongdoan, /tulong)
export const V30_HEAVY_ECONOMY_TABLES = Object.freeze([
  Object.freeze({ tableName: 'user_thuongdoan_state', pkColumn: 'user_id' }),
  Object.freeze({ tableName: 'user_tulong_state', pkColumn: 'user_id' }),
]);

export const V30_ECONOMY_TABLES = Object.freeze([
  ...V30_DAILY_ECONOMY_TABLES,
  ...V30_HEAVY_ECONOMY_TABLES,
]);

function buildHeavyEconomyTableStatements() {
  return [
    // /thuongdoan — Vân Hải Tiên Chu Thương Đoàn (Lv.45+, CapEx 55k -> 220k LT, OpEx 7,500 -> 9,375 LT/24h)
    `CREATE TABLE IF NOT EXISTS public.user_thuongdoan_state (
  user_id TEXT PRIMARY KEY REFERENCES public.users(user_id) ON DELETE CASCADE,
  ship_tier INTEGER NOT NULL DEFAULT 0 CHECK (ship_tier BETWEEN 0 AND 4),
  capex_invested BIGINT NOT NULL DEFAULT 0 CHECK (capex_invested >= 0),
  active_cycle JSONB DEFAULT NULL,
  lifetime_cycles INTEGER NOT NULL DEFAULT 0 CHECK (lifetime_cycles >= 0),
  lifetime_opex_paid BIGINT NOT NULL DEFAULT 0 CHECK (lifetime_opex_paid >= 0),
  lifetime_gross_lt BIGINT NOT NULL DEFAULT 0 CHECK (lifetime_gross_lt >= 0),
  lifetime_net_lt BIGINT NOT NULL DEFAULT 0 CHECK (lifetime_net_lt >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`,

    // /tulong — Long Mạch Tụ Linh Đại Trận (Lv.75+, CapEx 65k -> 250k LT, OpEx 7,300 -> 9,125 LT/24h, 100% Private PvE)
    `CREATE TABLE IF NOT EXISTS public.user_tulong_state (
  user_id TEXT PRIMARY KEY REFERENCES public.users(user_id) ON DELETE CASCADE,
  array_tier INTEGER NOT NULL DEFAULT 0 CHECK (array_tier BETWEEN 0 AND 4),
  capex_invested BIGINT NOT NULL DEFAULT 0 CHECK (capex_invested >= 0),
  active_cycle JSONB DEFAULT NULL,
  lifetime_cycles INTEGER NOT NULL DEFAULT 0 CHECK (lifetime_cycles >= 0),
  lifetime_opex_paid BIGINT NOT NULL DEFAULT 0 CHECK (lifetime_opex_paid >= 0),
  lifetime_gross_lt BIGINT NOT NULL DEFAULT 0 CHECK (lifetime_gross_lt >= 0),
  lifetime_net_lt BIGINT NOT NULL DEFAULT 0 CHECK (lifetime_net_lt >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`,

    `CREATE INDEX IF NOT EXISTS idx_user_thuongdoan_state_updated_at
  ON public.user_thuongdoan_state (updated_at DESC);`,

    `CREATE INDEX IF NOT EXISTS idx_user_tulong_state_updated_at
  ON public.user_tulong_state (updated_at DESC);`,
  ];
}

export function buildV30EconomyModesMigrationStatements(nodeName = 'tuf') {
  const safeNode = String(nodeName || 'tuf').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'tuf';
  const qualifiedTableList = V30_ECONOMY_TABLES.map(({ tableName }) => `public.${tableName}`).join(', ');

  const rlsStatements = V30_ECONOMY_TABLES.map(
    ({ tableName }) => `ALTER TABLE public.${tableName} ENABLE ROW LEVEL SECURITY;`,
  );

  const triggerStatements = V30_ECONOMY_TABLES.map(({ tableName, pkColumn }) => `DO $$
BEGIN
  IF to_regprocedure('public.fn_sumi_capture_sync_change()') IS NOT NULL
     AND to_regclass('public.${tableName}') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS "trg_sumi_sync_capture" ON public."${tableName}";
    CREATE TRIGGER "trg_sumi_sync_capture"
      AFTER INSERT OR UPDATE OR DELETE ON public."${tableName}"
      FOR EACH ROW
      EXECUTE FUNCTION public.fn_sumi_capture_sync_change('${pkColumn}', '${safeNode}');
  END IF;
END
$$;`);

  return [
    // 1. /truytinh — Quan Tinh Trích Nguyệt (Lv.1+, 0 LT capital, Tinh Huy tool progression)
    `CREATE TABLE IF NOT EXISTS public.user_truytinh_state (
  user_id TEXT PRIMARY KEY REFERENCES public.users(user_id) ON DELETE CASCADE,
  tool_tier INTEGER NOT NULL DEFAULT 1 CHECK (tool_tier BETWEEN 1 AND 5),
  tinh_huy BIGINT NOT NULL DEFAULT 0 CHECK (tinh_huy >= 0),
  daily_date TEXT,
  turns_used_today INTEGER NOT NULL DEFAULT 0 CHECK (turns_used_today >= 0),
  current_omen TEXT NOT NULL DEFAULT 'sao_bang' CHECK (current_omen IN ('sao_bang', 'nguyet_hoa', 'tinh_van')),
  jar_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  jar_claims_today INTEGER NOT NULL DEFAULT 0 CHECK (jar_claims_today >= 0),
  codex_unlocked JSONB NOT NULL DEFAULT '[]'::jsonb,
  lifetime_lt BIGINT NOT NULL DEFAULT 0 CHECK (lifetime_lt >= 0),
  lifetime_turns INTEGER NOT NULL DEFAULT 0 CHECK (lifetime_turns >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`,

    // 2. /batdiep — Bách Hoa Bộ Điệp (Lv.1+, 0 LT capital, Phấn Tiên net progression, twin 6h chimes)
    `CREATE TABLE IF NOT EXISTS public.user_batdiep_state (
  user_id TEXT PRIMARY KEY REFERENCES public.users(user_id) ON DELETE CASCADE,
  net_tier INTEGER NOT NULL DEFAULT 1 CHECK (net_tier BETWEEN 1 AND 5),
  phan_tien BIGINT NOT NULL DEFAULT 0 CHECK (phan_tien >= 0),
  daily_date TEXT,
  turns_used_today INTEGER NOT NULL DEFAULT 0 CHECK (turns_used_today >= 0),
  current_rhythm TEXT NOT NULL DEFAULT 'dau_nhuy' CHECK (current_rhythm IN ('dau_nhuy', 'luon_gio', 'an_suong')),
  chime_1_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  chime_2_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  chime_claims_today INTEGER NOT NULL DEFAULT 0 CHECK (chime_claims_today >= 0),
  codex_unlocked JSONB NOT NULL DEFAULT '[]'::jsonb,
  lifetime_lt BIGINT NOT NULL DEFAULT 0 CHECK (lifetime_lt >= 0),
  lifetime_turns INTEGER NOT NULL DEFAULT 0 CHECK (lifetime_turns >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`,

    // 3. Performance indexes for daily reset scans & leaderboard telemetry
    `CREATE INDEX IF NOT EXISTS idx_user_truytinh_state_daily_date
  ON public.user_truytinh_state (daily_date, updated_at DESC);`,

    `CREATE INDEX IF NOT EXISTS idx_user_batdiep_state_daily_date
  ON public.user_batdiep_state (daily_date, updated_at DESC);`,

    // 4. Task 5 Heavy Economy Tables Extension Hook (/thuongdoan, /tulong)
    ...buildHeavyEconomyTableStatements(),

    // 5. Enable RLS & restrict PostgREST access (server-only via `postgres` / `service_role`)
    ...rlsStatements,

    `REVOKE ALL ON TABLE ${qualifiedTableList} FROM PUBLIC;`,

    `DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE ${qualifiedTableList} FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE ${qualifiedTableList} FROM authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres') THEN
    EXECUTE 'GRANT ALL ON TABLE ${qualifiedTableList} TO postgres';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT ALL ON TABLE ${qualifiedTableList} TO service_role';
  END IF;
END
$$;`,

    // 6. Install delta sync triggers on all Ver 3.0 economy tables
    ...triggerStatements,
  ];
}

export function parseCliArgs(argv = []) {
  let target = 'tuf';
  let apply = false;
  let dryRun = true;
  let pgUrl = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--apply') {
      apply = true;
      dryRun = false;
    } else if (arg === '--dry-run') {
      dryRun = true;
      apply = false;
    } else if (arg === '--target' && argv[i + 1]) {
      target = String(argv[i + 1]).trim().toLowerCase();
      i += 1;
    } else if (arg.startsWith('--target=')) {
      target = String(arg.slice('--target='.length)).trim().toLowerCase();
    } else if (arg === '--pg-url' && argv[i + 1]) {
      pgUrl = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--pg-url=')) {
      pgUrl = arg.slice('--pg-url='.length);
    }
  }
  return { target, apply, dryRun, pgUrl };
}

async function applyToSingleTarget(targetName, statements, { pgUrl = null } = {}) {
  const worktreeRoot = path.resolve(path.dirname(__filename), '..');
  const prodRoot = path.resolve(worktreeRoot, '..', 'sumi-profile-backend');
  const projectRoot = fs.existsSync(path.join(worktreeRoot, 'supabase_credentials.json'))
    ? worktreeRoot
    : prodRoot;

  const candidates = resolveTargetPgCandidates(targetName, {
    projectRoot,
    pgUrl,
    apply: true,
  });
  if (!candidates || candidates.length === 0) {
    throw new Error(`No PostgreSQL connection candidates resolved for target '${targetName}'.`);
  }

  let client = null;
  let lastErr = null;
  for (const cand of candidates) {
    const c = new Client({
      connectionString: cand.connectionString || cand.url,
      ...(cand.ssl ? { ssl: cand.ssl } : {}),
    });
    try {
      await c.connect();
      client = c;
      break;
    } catch (err) {
      lastErr = err;
      await c.end().catch(() => {});
    }
  }
  if (!client) {
    throw new Error(`Failed to connect to PostgreSQL target '${targetName}': ${lastErr?.message || 'unknown error'}`);
  }

  try {
    await client.query('BEGIN');
    for (const sql of statements) {
      await client.query(sql);
    }
    await client.query('COMMIT');
    await client.query("NOTIFY pgrst, 'reload schema';").catch(() => {});
    return { target: targetName, appliedStatements: statements.length };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    await client.end().catch(() => {});
  }
}

export async function runMigration(argv = process.argv.slice(2)) {
  const { target, apply, dryRun, pgUrl } = parseCliArgs(argv);
  if (!['tuf', 'legacy', 'supa', 'all'].includes(target)) {
    throw new Error(`Invalid --target '${target}'. Expected tuf | legacy | supa | all.`);
  }
  const targets = target === 'all' ? ['tuf', 'legacy', 'supa'] : [target];
  const previewNode = targets[0] || 'tuf';
  const statements = buildV30EconomyModesMigrationStatements(previewNode);

  if (dryRun || !apply) {
    return {
      mode: 'dry-run',
      applied: false,
      target,
      targets,
      statementCount: statements.length,
      syncTriggerReminder: targets.map((t) => `node scripts/migrate_v2_2_sync_triggers.mjs --target ${t} --apply`),
      statements,
    };
  }

  const appliedResults = [];
  for (const t of targets) {
    const nodeStatements = buildV30EconomyModesMigrationStatements(t);
    const res = await applyToSingleTarget(t, nodeStatements, { pgUrl: targets.length === 1 ? pgUrl : null });
    appliedResults.push(res);
  }
  return {
    mode: 'apply',
    applied: true,
    target,
    targets,
    statementCount: statements.length,
    appliedResults,
    syncTriggerReminder: targets.map((t) => `node scripts/migrate_v2_2_sync_triggers.mjs --target ${t} --apply`),
  };
}

const isCli = (() => {
  if (!process.argv[1]) return false;
  const argPath = path.resolve(process.argv[1]);
  return process.platform === 'win32'
    ? argPath.toLowerCase() === __filename.toLowerCase()
    : argPath === __filename;
})();

if (isCli) {
  runMigration(process.argv.slice(2))
    .then((res) => {
      console.log(
        `[migrate_v3_0_economy_modes] Mode: ${res.mode.toUpperCase()} | Target: ${res.target} | Statements: ${res.statementCount}`,
      );
      if (res.mode === 'dry-run') {
        res.statements.forEach((sql, idx) => {
          console.log(`\n-- [${idx + 1}/${res.statementCount}]\n${sql}`);
        });
        console.log('\n[migrate_v3_0_economy_modes] DRY-RUN complete. No database writes executed. Pass --apply to execute.');
      } else {
        console.log('[migrate_v3_0_economy_modes] APPLY complete:', JSON.stringify(res.appliedResults));
      }
    })
    .catch((err) => {
      console.error('[migrate_v3_0_economy_modes] FATAL:', err?.message || String(err));
      process.exit(1);
    });
}
