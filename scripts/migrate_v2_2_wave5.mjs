/**
 * scripts/migrate_v2_2_wave5.mjs
 *
 * Ver 2.2 Wave 5 Migration (/Tournament 30-Stage Virtual Roguelike Arena):
 *  - Creates public.tournament_runs (explicit PRIMARY KEY run_id & FK -> users ON DELETE CASCADE)
 *  - Creates public.tournament_participants (explicit composite PRIMARY KEY (run_id, user_id) & FKs -> tournament_runs, users ON DELETE CASCADE)
 *  - Creates public.user_tournament_daily (explicit composite PRIMARY KEY (user_id, date_key) & FK -> users ON DELETE CASCADE)
 *  - Adds lookup/leaderboard indexes & explicit role privileges (postgres, service_role, authenticated, anon)
 *
 * Usage:
 *   node scripts/migrate_v2_2_wave5.mjs --target legacy --dry-run
 *   node scripts/migrate_v2_2_wave5.mjs --target tuf --apply
 *   node scripts/migrate_v2_2_wave5.mjs --target supa --apply
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import 'dotenv/config';
import { resolveTargetPgCandidates } from './migrate_v2_2_sync_triggers.mjs';

const { Client } = pg;
const __filename = fileURLToPath(import.meta.url);

export function buildWave5Sql() {
  return [
    `CREATE TABLE IF NOT EXISTS public.tournament_runs (
  run_id TEXT PRIMARY KEY,
  leader_user_id TEXT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  party_size INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'drafting',
  current_stage INTEGER NOT NULL DEFAULT 0,
  stage_deadline_at TIMESTAMPTZ,
  started_date TEXT NOT NULL,
  state_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_summary_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`,

    `ALTER TABLE public.tournament_runs
  ADD COLUMN IF NOT EXISTS leader_user_id TEXT,
  ADD COLUMN IF NOT EXISTS party_size INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'drafting',
  ADD COLUMN IF NOT EXISTS current_stage INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS stage_deadline_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS started_date TEXT,
  ADD COLUMN IF NOT EXISTS state_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS last_summary_json JSONB,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();`,

    `CREATE TABLE IF NOT EXISTS public.tournament_participants (
  run_id TEXT NOT NULL REFERENCES public.tournament_runs(run_id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'active',
  picked_pet_type TEXT,
  auto_pick_streak INTEGER NOT NULL DEFAULT 0,
  frozen_reward_stage INTEGER,
  total_damage_dealt BIGINT NOT NULL DEFAULT 0,
  rewards_claimed BOOLEAN NOT NULL DEFAULT FALSE,
  participant_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (run_id, user_id)
);`,

    `ALTER TABLE public.tournament_participants
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS picked_pet_type TEXT,
  ADD COLUMN IF NOT EXISTS auto_pick_streak INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS frozen_reward_stage INTEGER,
  ADD COLUMN IF NOT EXISTS total_damage_dealt BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS rewards_claimed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS participant_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();`,

    `CREATE TABLE IF NOT EXISTS public.user_tournament_daily (
  user_id TEXT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  date_key TEXT NOT NULL,
  runs_used INTEGER NOT NULL DEFAULT 0,
  best_stage INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, date_key)
);`,

    `ALTER TABLE public.user_tournament_daily
  ADD COLUMN IF NOT EXISTS runs_used INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS best_stage INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();`,

    `CREATE INDEX IF NOT EXISTS idx_tournament_runs_leader_status
  ON public.tournament_runs (leader_user_id, status, updated_at DESC);`,

    `CREATE INDEX IF NOT EXISTS idx_tournament_runs_status_updated
  ON public.tournament_runs (status, updated_at DESC);`,

    `CREATE INDEX IF NOT EXISTS idx_tournament_participants_user_status
  ON public.tournament_participants (user_id, status, updated_at DESC);`,

    `CREATE INDEX IF NOT EXISTS idx_user_tournament_daily_best_stage
  ON public.user_tournament_daily (date_key, best_stage DESC, updated_at ASC);`,

    `DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.tournament_runs'::regclass
      AND contype = 'f'
      AND confrelid = 'public.users'::regclass
  ) THEN
    ALTER TABLE public.tournament_runs
      ADD CONSTRAINT tournament_runs_leader_user_id_fkey
      FOREIGN KEY (leader_user_id) REFERENCES public.users(user_id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.tournament_participants'::regclass
      AND contype = 'f'
      AND confrelid = 'public.tournament_runs'::regclass
  ) THEN
    ALTER TABLE public.tournament_participants
      ADD CONSTRAINT tournament_participants_run_id_fkey
      FOREIGN KEY (run_id) REFERENCES public.tournament_runs(run_id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.tournament_participants'::regclass
      AND contype = 'f'
      AND confrelid = 'public.users'::regclass
  ) THEN
    ALTER TABLE public.tournament_participants
      ADD CONSTRAINT tournament_participants_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES public.users(user_id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.user_tournament_daily'::regclass
      AND contype = 'f'
      AND confrelid = 'public.users'::regclass
  ) THEN
    ALTER TABLE public.user_tournament_daily
      ADD CONSTRAINT user_tournament_daily_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES public.users(user_id) ON DELETE CASCADE;
  END IF;
END $$;`,

    `GRANT ALL PRIVILEGES ON TABLE public.tournament_runs, public.tournament_participants, public.user_tournament_daily TO postgres;`,

    `DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT ALL PRIVILEGES ON TABLE public.tournament_runs, public.tournament_participants, public.user_tournament_daily TO service_role';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'GRANT ALL PRIVILEGES ON TABLE public.tournament_runs, public.tournament_participants, public.user_tournament_daily TO authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'GRANT ALL PRIVILEGES ON TABLE public.tournament_runs, public.tournament_participants, public.user_tournament_daily TO anon';
  END IF;
END $$;`,
  ].join('\n\n');
}

function parseCliArgs(argv = []) {
  let target = 'legacy';
  let apply = false;
  let pgUrl = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--apply') apply = true;
    else if (arg === '--dry-run') apply = false;
    else if (arg === '--target' && argv[i + 1]) target = argv[++i];
    else if (arg.startsWith('--target=')) target = arg.slice('--target='.length);
    else if (arg === '--pg-url' && argv[i + 1]) pgUrl = argv[++i];
    else if (arg.startsWith('--pg-url=')) pgUrl = arg.slice('--pg-url='.length);
  }
  return { target: String(target || 'legacy').trim().toLowerCase(), apply, pgUrl };
}

function assertSafeTargetResolution(opts, env = process.env) {
  if (!opts.apply) return;
  if (opts.pgUrl && String(opts.pgUrl).trim()) return;
  const nodeRole = String(env?.NODE_ROLE || '').trim().toLowerCase();
  const legacyPgUrl = String(env?.LOCAL_LEGACY_PG_URL || '').trim();
  if (opts.target === 'legacy' && nodeRole === 'tuf' && !legacyPgUrl) {
    throw new Error(
      'Refusing silent --target legacy -> 127.0.0.1:5432 fallback when NODE_ROLE=tuf and LOCAL_LEGACY_PG_URL is unset. Set LOCAL_LEGACY_PG_URL or pass --pg-url explicitly.',
    );
  }
}

async function connectPgWithFallback(candidates) {
  let lastErr;
  for (const cand of candidates) {
    const client = new Client(
      cand.ssl ? { connectionString: cand.connectionString, ssl: cand.ssl } : { connectionString: cand.connectionString },
    );
    try {
      await client.connect();
      return client;
    } catch (err) {
      lastErr = err;
      await client.end().catch(() => {});
    }
  }
  throw lastErr;
}

export async function runMigration(argv = process.argv.slice(2), runtimeOpts = {}) {
  const opts = parseCliArgs(argv);
  if (!['legacy', 'tuf', 'supa'].includes(opts.target)) {
    throw new Error(`Invalid --target "${opts.target}". Expected legacy | tuf | supa`);
  }
  const env = runtimeOpts.env || process.env;
  const sql = buildWave5Sql();

  if (!opts.apply) {
    return {
      mode: 'dry-run',
      target: opts.target,
      bytes: Buffer.byteLength(sql, 'utf8'),
      syncTriggerReminder: `node scripts/migrate_v2_2_sync_triggers.mjs --target ${opts.target} --apply`,
      sql,
    };
  }

  assertSafeTargetResolution(opts, env);

  const candidates = resolveTargetPgCandidates(opts.target, { env, pgUrl: opts.pgUrl, apply: opts.apply });
  const client = await connectPgWithFallback(candidates);
  try {
    await client.query('BEGIN');
    await client.query(sql);
    await client.query('COMMIT');
    await client.query("NOTIFY pgrst, 'reload schema';").catch(() => {});
    const syncTriggerReminder = `node scripts/migrate_v2_2_sync_triggers.mjs --target ${opts.target} --apply`;
    console.log(
      `[migrate_v2_2_wave5] REMINDER: Run "${syncTriggerReminder}" to attach 3-node sync triggers to Wave 5 tables.`,
    );
    return {
      mode: 'apply',
      target: opts.target,
      applied: true,
      syncTriggerReminder,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    await client.end().catch(() => {});
  }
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
      console.log('[migrate_v2_2_wave5] OK:', JSON.stringify(res, null, 2));
    })
    .catch((err) => {
      console.error('[migrate_v2_2_wave5] FAILED:', err?.message || String(err));
      process.exit(1);
    });
}
