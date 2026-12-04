/**
 * scripts/migrate_v2_2_wave4.mjs
 *
 * Ver 2.2 Wave 4 Migration:
 *  - Extends public.user_quanli_profiles with Active Shifts (« Ca Trực Vàng Chủ Quán »),
 *    promo/guestbook boosts, and 24h Tiên Ngư Sea Supply columns
 *  - Adds alchemy_fish_pearl_active BOOLEAN NOT NULL DEFAULT FALSE to public.users
 *  - Creates public.user_fishing_profiles (with explicit PRIMARY KEY & FK -> users)
 *  - Creates public.user_fish_dex (with explicit composite PRIMARY KEY & FK -> users)
 *  - Creates public.server_fish_records (with explicit PRIMARY KEY)
 *
 * Usage:
 *   node scripts/migrate_v2_2_wave4.mjs --target legacy --dry-run
 *   node scripts/migrate_v2_2_wave4.mjs --target tuf --apply
 *   node scripts/migrate_v2_2_wave4.mjs --target supa --apply
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import 'dotenv/config';
import { resolveTargetPgCandidates } from './migrate_v2_2_sync_triggers.mjs';

const { Client } = pg;
const __filename = fileURLToPath(import.meta.url);

export function buildWave4Sql() {
  return [
    `ALTER TABLE public.user_quanli_profiles
  ADD COLUMN IF NOT EXISTS active_shifts_date TEXT,
  ADD COLUMN IF NOT EXISTS active_shifts_used INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS free_promo_date TEXT,
  ADD COLUMN IF NOT EXISTS last_shift_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS active_shift_nonce_json JSONB,
  ADD COLUMN IF NOT EXISTS active_boost_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS active_boost_lt_pct INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS active_boost_rep_pct INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS active_promo_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS active_boost_visitors_pct INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS active_boost_vip_pct INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS active_guestbook_2x_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS sea_supply_until TIMESTAMPTZ;`,

    `ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS alchemy_fish_pearl_active BOOLEAN NOT NULL DEFAULT FALSE;`,

    `CREATE TABLE IF NOT EXISTS public.user_fishing_profiles (
  user_id TEXT PRIMARY KEY REFERENCES public.users(user_id) ON DELETE CASCADE,
  rod_tier INTEGER NOT NULL DEFAULT 1,
  selected_ground_id TEXT NOT NULL DEFAULT 'ground_1',
  selected_bait_id TEXT NOT NULL DEFAULT 'bait_linh_thao',
  ngu_phu INTEGER NOT NULL DEFAULT 0,
  sea_boss_scales INTEGER NOT NULL DEFAULT 0,
  casts_date TEXT,
  casts_used INTEGER NOT NULL DEFAULT 0,
  traps_used INTEGER NOT NULL DEFAULT 0,
  huyet_long_bought_today INTEGER NOT NULL DEFAULT 0,
  market_lt_date TEXT,
  market_lt_today INTEGER NOT NULL DEFAULT 0,
  fish_bag_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  active_cast_json JSONB,
  pending_boss_json JSONB,
  active_traps_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  aquarium_slots_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  sashimi_used_date TEXT,
  total_catches INTEGER NOT NULL DEFAULT 0,
  total_boss_kills INTEGER NOT NULL DEFAULT 0,
  best_weight_kg NUMERIC(10,2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`,

    `ALTER TABLE public.user_fishing_profiles
  ADD COLUMN IF NOT EXISTS rod_tier INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS selected_ground_id TEXT NOT NULL DEFAULT 'ground_1',
  ADD COLUMN IF NOT EXISTS selected_bait_id TEXT NOT NULL DEFAULT 'bait_linh_thao',
  ADD COLUMN IF NOT EXISTS ngu_phu INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS sea_boss_scales INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS casts_date TEXT,
  ADD COLUMN IF NOT EXISTS casts_used INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS traps_used INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS huyet_long_bought_today INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS market_lt_date TEXT,
  ADD COLUMN IF NOT EXISTS market_lt_today INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS fish_bag_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS active_cast_json JSONB,
  ADD COLUMN IF NOT EXISTS pending_boss_json JSONB,
  ADD COLUMN IF NOT EXISTS active_traps_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS aquarium_slots_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS sashimi_used_date TEXT,
  ADD COLUMN IF NOT EXISTS total_catches INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_boss_kills INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS best_weight_kg NUMERIC(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();`,

    `CREATE TABLE IF NOT EXISTS public.user_fish_dex (
  user_id TEXT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  fish_id TEXT NOT NULL,
  catch_count INTEGER NOT NULL DEFAULT 0,
  best_weight_kg NUMERIC(10,2) NOT NULL DEFAULT 0,
  has_golden BOOLEAN NOT NULL DEFAULT FALSE,
  first_caught_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, fish_id)
);`,

    `ALTER TABLE public.user_fish_dex
  ADD COLUMN IF NOT EXISTS catch_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS best_weight_kg NUMERIC(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS has_golden BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS first_caught_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();`,

    `CREATE TABLE IF NOT EXISTS public.server_fish_records (
  fish_id TEXT PRIMARY KEY,
  holder_user_id TEXT NOT NULL,
  holder_name TEXT,
  record_weight_kg NUMERIC(10,2) NOT NULL,
  is_golden BOOLEAN NOT NULL DEFAULT FALSE,
  set_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`,

    `ALTER TABLE public.server_fish_records
  ADD COLUMN IF NOT EXISTS holder_user_id TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS holder_name TEXT,
  ADD COLUMN IF NOT EXISTS record_weight_kg NUMERIC(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_golden BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS set_at TIMESTAMPTZ NOT NULL DEFAULT NOW();`,

    `CREATE INDEX IF NOT EXISTS idx_fishing_profiles_leaderboard
  ON public.user_fishing_profiles (total_catches DESC, best_weight_kg DESC, total_boss_kills DESC);`,

    `DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.user_fishing_profiles'::regclass AND contype = 'f'
  ) THEN
    ALTER TABLE public.user_fishing_profiles
      ADD CONSTRAINT user_fishing_profiles_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES public.users(user_id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.user_fish_dex'::regclass AND contype = 'f'
  ) THEN
    ALTER TABLE public.user_fish_dex
      ADD CONSTRAINT user_fish_dex_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES public.users(user_id) ON DELETE CASCADE;
  END IF;
END $$;`,

    `GRANT ALL PRIVILEGES ON TABLE public.user_fishing_profiles, public.user_fish_dex, public.server_fish_records TO postgres;`,

    `DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT ALL PRIVILEGES ON TABLE public.user_fishing_profiles, public.user_fish_dex, public.server_fish_records TO service_role';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'GRANT ALL PRIVILEGES ON TABLE public.user_fishing_profiles, public.user_fish_dex, public.server_fish_records TO authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'GRANT ALL PRIVILEGES ON TABLE public.user_fishing_profiles, public.user_fish_dex, public.server_fish_records TO anon';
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
  return { target: target.toLowerCase(), apply, pgUrl };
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

export async function runMigration(argv = process.argv.slice(2)) {
  const opts = parseCliArgs(argv);
  const sql = buildWave4Sql();

  if (!opts.apply) {
    return {
      mode: 'dry-run',
      target: opts.target,
      bytes: Buffer.byteLength(sql, 'utf8'),
      syncTriggerReminder: `node scripts/migrate_v2_2_sync_triggers.mjs --target ${opts.target} --apply`,
      sql,
    };
  }

  const candidates = resolveTargetPgCandidates(opts.target, { pgUrl: opts.pgUrl, apply: opts.apply, argv });
  const client = await connectPgWithFallback(candidates);
  try {
    await client.query('BEGIN');
    await client.query(sql);
    await client.query('COMMIT');
    await client.query("NOTIFY pgrst, 'reload schema';").catch(() => {});
    const syncTriggerReminder = `node scripts/migrate_v2_2_sync_triggers.mjs --target ${opts.target} --apply`;
    console.log(
      `[migrate_v2_2_wave4] REMINDER: Run "${syncTriggerReminder}" to attach 3-node sync triggers to Wave 4 tables.`,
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
      console.log('[migrate_v2_2_wave4] OK:', JSON.stringify(res, null, 2));
    })
    .catch((err) => {
      console.error('[migrate_v2_2_wave4] FAILED:', err?.message || String(err));
      process.exit(1);
    });
}
