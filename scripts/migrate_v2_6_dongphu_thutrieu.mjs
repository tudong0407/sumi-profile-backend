/**
 * scripts/migrate_v2_6_dongphu_thutrieu.mjs
 *
 * Idempotent 3-Node DB Migration for SuMi Ver 2.6 — Động Phủ Tiên Khí (/dongphu),
 * Shop Tab 8 ('potions') & Tổ Hợp 4 Minigame Linh Thú (/thutrieu):
 *  - Creates `public.user_dong_phu_profiles`
 *  - Creates `public.user_dong_phu_rentals`
 *  - Creates `public.user_pet_minigames`
 *  - Creates indexes `idx_dong_phu_active_chamber`, `idx_dong_phu_overflow_queue`,
 *    `idx_dong_phu_rentals_expires`, `idx_pet_minigames_wave_week`
 *  - Widens `public.daily_shop_purchases` `slot_index` CHECK constraint up to 1..50 idempotently
 *  - Grants PostgREST permissions (`service_role`, `anon`, `authenticated`) idempotently
 *
 * Usage:
 *   node scripts/migrate_v2_6_dongphu_thutrieu.mjs --dry-run                    (default — safe, prints SQL plan only)
 *   node scripts/migrate_v2_6_dongphu_thutrieu.mjs --target tuf --apply
 *   node scripts/migrate_v2_6_dongphu_thutrieu.mjs --target legacy --apply
 *   node scripts/migrate_v2_6_dongphu_thutrieu.mjs --target supa --apply
 *   node scripts/migrate_v2_6_dongphu_thutrieu.mjs --target all --apply
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import 'dotenv/config';
import { resolveTargetPgCandidates } from './migrate_v2_2_sync_triggers.mjs';

const { Client } = pg;
const __filename = fileURLToPath(import.meta.url);

export function buildV26DongPhuMigrationStatements() {
  return [
    // 1. Động Phủ Tiên Khí user cultivation & Trọc Khí profile table
    `CREATE TABLE IF NOT EXISTS public.user_dong_phu_profiles (
  user_id TEXT PRIMARY KEY REFERENCES public.users(user_id) ON DELETE CASCADE,
  active_chamber_id TEXT,
  active_channel_id TEXT,
  session_mode TEXT NOT NULL DEFAULT 'idle',
  session_started_at TIMESTAMPTZ,
  last_settled_at TIMESTAMPTZ,
  last_left_at TIMESTAMPTZ,
  last_left_chamber_id TEXT,
  continuous_minutes DOUBLE PRECISION NOT NULL DEFAULT 0,
  specialty_progress_minutes DOUBLE PRECISION NOT NULL DEFAULT 0,
  troc_khi_pct DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (troc_khi_pct >= 0 AND troc_khi_pct <= 100),
  troc_khi_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  meridian_shield_charges INTEGER NOT NULL DEFAULT 0 CHECK (meridian_shield_charges >= 0),
  slow_aura_until TIMESTAMPTZ,
  overdrive_until TIMESTAMPTZ,
  minigame_buff_until TIMESTAMPTZ,
  reflection_debuff_until TIMESTAMPTZ,
  lockout_until TIMESTAMPTZ,
  unclaimed_lt BIGINT NOT NULL DEFAULT 0 CHECK (unclaimed_lt >= 0),
  unclaimed_items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  assist_date_vn TEXT,
  assist_given_today INTEGER NOT NULL DEFAULT 0 CHECK (assist_given_today >= 0),
  assist_received_today INTEGER NOT NULL DEFAULT 0 CHECK (assist_received_today >= 0),
  last_assist_at TIMESTAMPTZ,
  pending_overflow_kick BOOLEAN NOT NULL DEFAULT FALSE,
  pending_overflow_at TIMESTAMPTZ,
  total_harvested_lt BIGINT NOT NULL DEFAULT 0,
  total_cultivation_minutes DOUBLE PRECISION NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`,

    // 2. Động Phủ Tiên Khí weekly rentals table (parallel multi-chamber rentals <= 28 days accumulated)
    `CREATE TABLE IF NOT EXISTS public.user_dong_phu_rentals (
  user_id TEXT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  chamber_id TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  rented_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, chamber_id)
);`,

    // 3. Tổ Hợp 4 Minigame Linh Thú (/thutrieu) user state, Ấu Linh Codex & Weekly Wave Leaderboard table
    `CREATE TABLE IF NOT EXISTS public.user_pet_minigames (
  user_id TEXT PRIMARY KEY REFERENCES public.users(user_id) ON DELETE CASCADE,
  play_date_vn TEXT,
  plays_today INTEGER NOT NULL DEFAULT 0 CHECK (plays_today >= 0),
  next_available_at TIMESTAMPTZ,
  active_mode TEXT,
  locked_pet_id BIGINT,
  active_run_json JSONB,
  egg_progress INTEGER NOT NULL DEFAULT 0 CHECK (egg_progress >= 0 AND egg_progress <= 5),
  egg_hatched_total INTEGER NOT NULL DEFAULT 0 CHECK (egg_hatched_total >= 0),
  au_linh_codex_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  wave_week_key TEXT,
  highest_wave_week INTEGER NOT NULL DEFAULT 0 CHECK (highest_wave_week >= 0),
  highest_wave_week_at TIMESTAMPTZ,
  highest_wave_alltime INTEGER NOT NULL DEFAULT 0 CHECK (highest_wave_alltime >= 0),
  total_minigame_clears INTEGER NOT NULL DEFAULT 0,
  total_earned_lt BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`,

    // 4. Performance indexes for active chamber peer counting, 2m overflow tick queue & weekly Wave leaderboard
    `CREATE INDEX IF NOT EXISTS idx_dong_phu_active_chamber
  ON public.user_dong_phu_profiles (active_chamber_id)
  WHERE active_chamber_id IS NOT NULL;`,

    `CREATE INDEX IF NOT EXISTS idx_dong_phu_overflow_queue
  ON public.user_dong_phu_profiles (pending_overflow_kick, active_chamber_id)
  WHERE pending_overflow_kick = TRUE OR active_chamber_id IS NOT NULL;`,

    `CREATE INDEX IF NOT EXISTS idx_dong_phu_rentals_expires
  ON public.user_dong_phu_rentals (user_id, expires_at DESC);`,

    `CREATE INDEX IF NOT EXISTS idx_pet_minigames_wave_week
  ON public.user_pet_minigames (wave_week_key, highest_wave_week DESC, highest_wave_week_at ASC);`,

    // 5. Idempotently widen daily_shop_purchases.slot_index CHECK constraint (1..50) for Shop Tab 8 daily limits
    `DO $$
DECLARE
  v_con RECORD;
BEGIN
  IF to_regclass('public.daily_shop_purchases') IS NOT NULL THEN
    FOR v_con IN
      SELECT c.conname
      FROM pg_constraint c
      WHERE c.conrelid = 'public.daily_shop_purchases'::regclass
        AND c.contype = 'c'
        AND pg_get_constraintdef(c.oid) ILIKE '%slot_index%'
    LOOP
      EXECUTE format('ALTER TABLE public.daily_shop_purchases DROP CONSTRAINT IF EXISTS %I', v_con.conname);
    END LOOP;
    ALTER TABLE public.daily_shop_purchases
      ADD CONSTRAINT daily_shop_purchases_slot_index_check CHECK (slot_index >= 1 AND slot_index <= 50);
  END IF;
END
$$;`,

    // 6. Idempotent PostgREST role grants (service_role, anon, authenticated) + default privileges
    `DO $$
DECLARE
  v_role TEXT;
BEGIN
  FOREACH v_role IN ARRAY ARRAY['service_role', 'anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN
      EXECUTE format(
        'GRANT ALL PRIVILEGES ON TABLE public.user_dong_phu_profiles, public.user_dong_phu_rentals, public.user_pet_minigames TO %I',
        v_role
      );
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO %I', v_role);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO %I', v_role);
    END IF;
  END LOOP;
END
$$;`,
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
  const statements = buildV26DongPhuMigrationStatements();
  const targets = target === 'all' ? ['tuf', 'legacy', 'supa'] : [target];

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
    const res = await applyToSingleTarget(t, statements, { pgUrl: targets.length === 1 ? pgUrl : null });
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
        `[migrate_v2_6_dongphu_thutrieu] Mode: ${res.mode.toUpperCase()} | Target: ${res.target} | Statements: ${res.statementCount}`,
      );
      if (res.mode === 'dry-run') {
        res.statements.forEach((sql, idx) => {
          console.log(`\n-- [${idx + 1}/${res.statementCount}]\n${sql}`);
        });
        console.log('\n[migrate_v2_6_dongphu_thutrieu] DRY-RUN complete. No database writes executed. Pass --apply to execute.');
      } else {
        console.log('[migrate_v2_6_dongphu_thutrieu] APPLY complete:', JSON.stringify(res.appliedResults));
      }
    })
    .catch((err) => {
      console.error('[migrate_v2_6_dongphu_thutrieu] FATAL:', err?.message || String(err));
      process.exit(1);
    });
}
