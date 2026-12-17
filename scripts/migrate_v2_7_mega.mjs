/**
 * scripts/migrate_v2_7_mega.mjs
 *
 * Idempotent 3-Node DB Migration for SuMi Ver 2.7 Mega-Expansion:
 *  - Creates `public.user_wish_profiles` (/uocnguyen user daily offerings, Blessing Points, titles & lifestyle buffs)
 *  - Creates `public.server_wish_tree_daily` (/uocnguyen 50-pt server Wish Tree & 2h Mưa Hoa Tiên Giới)
 *  - Creates `public.anti_clone_flags` (Anti-clone gifting/betting cluster security radar & freeze state)
 *  - Adds `tower_resets_used_today` & `tower_resets_date` onto `public.user_quests` (Solo Tower 15/day cap)
 *  - Updates `public.server_runtime_config` ('bet' & 'gacha') `config_json` for Ver 2.7B balance & Unique tightening
 *  - Grants PostgREST role privileges (`anon`, `authenticated`, `service_role`)
 *  - Installs `trg_sumi_sync_capture` sync triggers on all 3 new tables when `fn_sumi_capture_sync_change()` exists
 *
 * Usage:
 *   node scripts/migrate_v2_7_mega.mjs --dry-run                    (default — safe, prints SQL plan only)
 *   node scripts/migrate_v2_7_mega.mjs --target tuf --apply
 *   node scripts/migrate_v2_7_mega.mjs --target legacy --apply
 *   node scripts/migrate_v2_7_mega.mjs --target supa --apply
 *   node scripts/migrate_v2_7_mega.mjs --target all --apply
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import 'dotenv/config';
import { resolveTargetPgCandidates } from './migrate_v2_2_sync_triggers.mjs';

const { Client } = pg;
const __filename = fileURLToPath(import.meta.url);

export const V27_MEGA_NEW_TABLES = Object.freeze([
  Object.freeze({ tableName: 'user_wish_profiles', pkColumn: 'user_id' }),
  Object.freeze({ tableName: 'server_wish_tree_daily', pkColumn: 'day_key' }),
  Object.freeze({ tableName: 'anti_clone_flags', pkColumn: 'cluster_key' }),
]);

export function buildV27MegaMigrationStatements(nodeName = 'tuf') {
  const safeNode = String(nodeName || 'tuf').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'tuf';

  const triggerStatements = V27_MEGA_NEW_TABLES.map(({ tableName, pkColumn }) => `DO $$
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
    // 1. /uocnguyen — User Wish Profiles
    `CREATE TABLE IF NOT EXISTS public.user_wish_profiles (
  user_id TEXT PRIMARY KEY REFERENCES public.users(user_id) ON DELETE CASCADE,
  blessing_points INTEGER NOT NULL DEFAULT 0 CHECK (blessing_points >= 0),
  lifetime_points INTEGER NOT NULL DEFAULT 0 CHECK (lifetime_points >= 0),
  owned_titles JSONB NOT NULL DEFAULT '[]'::jsonb,
  equipped_title TEXT,
  daily_date TEXT,
  silk_used INTEGER NOT NULL DEFAULT 0 CHECK (silk_used >= 0),
  silk_vouchers_used INTEGER NOT NULL DEFAULT 0 CHECK (silk_vouchers_used >= 0),
  sky_used INTEGER NOT NULL DEFAULT 0 CHECK (sky_used >= 0),
  celestial_used INTEGER NOT NULL DEFAULT 0 CHECK (celestial_used >= 0),
  tree_points_today INTEGER NOT NULL DEFAULT 0 CHECK (tree_points_today >= 0),
  bloom_claimed_date TEXT,
  buff_exp_until TIMESTAMPTZ,
  buff_explorer_until TIMESTAMPTZ,
  buff_fishing_until TIMESTAMPTZ,
  buff_dongphu_until TIMESTAMPTZ,
  weekly_shop_week TEXT,
  weekly_shop_counts JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`,

    // 2. /uocnguyen — Server Daily Wish Tree (50 pts -> 2h Mưa Hoa Tiên Giới)
    `CREATE TABLE IF NOT EXISTS public.server_wish_tree_daily (
  day_key TEXT PRIMARY KEY,
  total_points INTEGER NOT NULL DEFAULT 0 CHECK (total_points >= 0),
  bloom_started_at TIMESTAMPTZ,
  bloom_expires_at TIMESTAMPTZ,
  top_donors JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`,

    // 3. Security — Anti-Clone Detection Cluster Flags (deterministic PK across all nodes)
    `CREATE TABLE IF NOT EXISTS public.anti_clone_flags (
  cluster_key TEXT PRIMARY KEY,
  anchor_user_id TEXT NOT NULL,
  member_user_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  risk_score INTEGER NOT NULL DEFAULT 0 CHECK (risk_score >= 0),
  reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'flagged',
  is_frozen BOOLEAN NOT NULL DEFAULT TRUE,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  resolved_by TEXT
);`,

    // 4. Performance indexes for /uocnguyen & Security radar
    `CREATE INDEX IF NOT EXISTS idx_user_wish_profiles_daily_date
  ON public.user_wish_profiles (daily_date, tree_points_today DESC);`,

    `CREATE INDEX IF NOT EXISTS idx_server_wish_tree_daily_bloom
  ON public.server_wish_tree_daily (bloom_expires_at DESC);`,

    `CREATE INDEX IF NOT EXISTS idx_anti_clone_flags_status_score
  ON public.anti_clone_flags (status, risk_score DESC, updated_at DESC);`,

    `CREATE INDEX IF NOT EXISTS idx_anti_clone_flags_anchor
  ON public.anti_clone_flags (anchor_user_id);`,

    // 5. Solo Tower 15 resets/day ledger columns on public.user_quests & idempotent column checks
    `ALTER TABLE IF EXISTS public.user_wish_profiles
  ADD COLUMN IF NOT EXISTS silk_vouchers_used INTEGER NOT NULL DEFAULT 0;`,

    `ALTER TABLE IF EXISTS public.user_quests
  ADD COLUMN IF NOT EXISTS tower_resets_used_today INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tower_resets_date TEXT;`,

    // 6. Sync live runtime config override for /bet (maxWager: 2000, cashoutFeeRate: 0.15)
    `DO $$
BEGIN
  PERFORM set_config('sumi.sync_applying', '1', true);
  IF to_regclass('public.server_runtime_config') IS NOT NULL THEN
    INSERT INTO public.server_runtime_config (config_key, config_json, updated_by, updated_at)
    VALUES (
      'bet',
      jsonb_build_object('maxWager', 2000, 'cashoutFeeRate', 0.15),
      'migrate_v2_7_mega',
      NOW()
    )
    ON CONFLICT (config_key) DO UPDATE SET
      config_json = jsonb_set(
        jsonb_set(COALESCE(public.server_runtime_config.config_json, '{}'::jsonb), '{maxWager}', '2000'::jsonb, true),
        '{cashoutFeeRate}',
        '0.15'::jsonb,
        true
      ),
      updated_by = 'migrate_v2_7_mega',
      updated_at = NOW(),
      revision = COALESCE(public.server_runtime_config.revision, 1) + 1;
  END IF;
END
$$;`,

    // 6b. Sync live runtime config override for gacha (roll costs 135/1200/150/1350 + tighter Unique 0.015%/450/2.5%/15% HN)
    `DO $$
BEGIN
  PERFORM set_config('sumi.sync_applying', '1', true);
  IF to_regclass('public.server_runtime_config') IS NOT NULL THEN
    INSERT INTO public.server_runtime_config (config_key, config_json, updated_by, updated_at)
    VALUES (
      'gacha',
      jsonb_build_object(
        'rollSingleCost', 135,
        'rollTenCost', 1200,
        'domainSingleCost', 150,
        'domainTenCost', 1350,
        'fixedUniquePct', 0.015,
        'pityThreshold', 450,
        'pityUniqueChance', 0.025,
        'uniquePetHnEligibleChance', 0.15
      ),
      'migrate_v2_7_mega',
      NOW()
    )
    ON CONFLICT (config_key) DO UPDATE SET
      config_json = COALESCE(public.server_runtime_config.config_json, '{}'::jsonb) || jsonb_build_object(
        'rollSingleCost', 135,
        'rollTenCost', 1200,
        'domainSingleCost', 150,
        'domainTenCost', 1350,
        'fixedUniquePct', 0.015,
        'pityThreshold', 450,
        'pityUniqueChance', 0.025,
        'uniquePetHnEligibleChance', 0.15
      ),
      updated_by = 'migrate_v2_7_mega',
      updated_at = NOW(),
      revision = COALESCE(public.server_runtime_config.revision, 1) + 1;
  END IF;
END
$$;`,

    // 7. Idempotent PostgREST role grants (`anon`, `authenticated`, `service_role`) + default privileges
    `DO $$
DECLARE
  v_role TEXT;
BEGIN
  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN
      EXECUTE format(
        'GRANT ALL ON TABLE public.user_wish_profiles, public.server_wish_tree_daily, public.anti_clone_flags TO %I',
        v_role
      );
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO %I', v_role);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO %I', v_role);
    END IF;
  END LOOP;
END
$$;`,

    // 8. Install delta sync triggers on the 3 new Ver 2.7 tables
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
    await client.query("SELECT set_config('sumi.sync_applying', '1', true);");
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
  const statements = buildV27MegaMigrationStatements(previewNode);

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
    const nodeStatements = buildV27MegaMigrationStatements(t);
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
        `[migrate_v2_7_mega] Mode: ${res.mode.toUpperCase()} | Target: ${res.target} | Statements: ${res.statementCount}`,
      );
      if (res.mode === 'dry-run') {
        res.statements.forEach((sql, idx) => {
          console.log(`\n-- [${idx + 1}/${res.statementCount}]\n${sql}`);
        });
        console.log('\n[migrate_v2_7_mega] DRY-RUN complete. No database writes executed. Pass --apply to execute.');
      } else {
        console.log('[migrate_v2_7_mega] APPLY complete:', JSON.stringify(res.appliedResults));
      }
    })
    .catch((err) => {
      console.error('[migrate_v2_7_mega] FATAL:', err?.message || String(err));
      process.exit(1);
    });
}
