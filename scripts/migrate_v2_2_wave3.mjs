/**
 * scripts/migrate_v2_2_wave3.mjs
 *
 * Ver 2.2 Wave 3 Migration:
 *  - Adds non_gacha_qty INTEGER NOT NULL DEFAULT 0 to user_pets, user_pet_items, user_domains
 *  - Backfills non_gacha_qty for historical daily_shop / explorer_salvage rows idempotently
 *  - Adds unique_forge_next_at TIMESTAMPTZ to public.users
 *  - Creates public.shop_weekly_claims (with explicit composite PRIMARY KEY & FK -> users)
 *  - Creates public.user_team_tower (with explicit PRIMARY KEY & FK -> users)
 *  - Adds 5 one-time milestone claim columns on public.v20_pity_claims
 *
 * Usage:
 *   node scripts/migrate_v2_2_wave3.mjs --target legacy --dry-run
 *   node scripts/migrate_v2_2_wave3.mjs --target tuf --apply
 *   node scripts/migrate_v2_2_wave3.mjs --target supa --apply
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import 'dotenv/config';
import { resolveTargetPgCandidates } from './migrate_v2_2_sync_triggers.mjs';

const { Client } = pg;
const __filename = fileURLToPath(import.meta.url);

export function buildWave3Sql() {
  return [
    `ALTER TABLE public.user_pets ADD COLUMN IF NOT EXISTS non_gacha_qty INTEGER NOT NULL DEFAULT 0;`,

    `ALTER TABLE public.user_pet_items ADD COLUMN IF NOT EXISTS non_gacha_qty INTEGER NOT NULL DEFAULT 0;`,

    `ALTER TABLE public.user_domains ADD COLUMN IF NOT EXISTS non_gacha_qty INTEGER NOT NULL DEFAULT 0;`,

    `UPDATE public.user_pets SET non_gacha_qty = GREATEST(non_gacha_qty, COALESCE(quantity, 1)) WHERE source IN ('daily_shop', 'explorer_salvage') AND non_gacha_qty = 0;`,

    `UPDATE public.user_pet_items SET non_gacha_qty = GREATEST(non_gacha_qty, COALESCE(quantity, 1)) WHERE source IN ('daily_shop', 'explorer_salvage') AND non_gacha_qty = 0;`,

    `UPDATE public.user_domains SET non_gacha_qty = GREATEST(non_gacha_qty, COALESCE(quantity, 1)) WHERE source IN ('daily_shop', 'explorer_salvage') AND non_gacha_qty = 0;`,

    `ALTER TABLE public.users ADD COLUMN IF NOT EXISTS unique_forge_next_at TIMESTAMPTZ;`,

    `CREATE TABLE IF NOT EXISTS public.shop_weekly_claims (
  user_id TEXT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  week_key TEXT NOT NULL,
  purchased_qty INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, item_id, week_key)
);`,

    `CREATE TABLE IF NOT EXISTS public.user_team_tower (
  user_id TEXT PRIMARY KEY REFERENCES public.users(user_id) ON DELETE CASCADE,
  team_tower_floor INTEGER NOT NULL DEFAULT 0,
  team_tower_attempts_today INTEGER NOT NULL DEFAULT 0,
  team_tower_attempts_date TEXT,
  slot1_pet_id BIGINT,
  slot1_weapon_id TEXT,
  slot1_gem_id TEXT,
  slot1_soul_id TEXT,
  slot2_pet_id BIGINT,
  slot2_weapon_id TEXT,
  slot2_gem_id TEXT,
  slot2_soul_id TEXT,
  slot3_pet_id BIGINT,
  slot3_weapon_id TEXT,
  slot3_gem_id TEXT,
  slot3_soul_id TEXT,
  domain_id TEXT,
  sense_id TEXT,
  realm_id TEXT,
  total_clears INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`,

    `ALTER TABLE public.user_team_tower
  ADD COLUMN IF NOT EXISTS team_tower_attempts_date TEXT,
  ADD COLUMN IF NOT EXISTS domain_id TEXT,
  ADD COLUMN IF NOT EXISTS sense_id TEXT,
  ADD COLUMN IF NOT EXISTS realm_id TEXT;`,

    `ALTER TABLE public.user_team_tower ADD COLUMN IF NOT EXISTS total_clears INTEGER NOT NULL DEFAULT 0;`,

    `DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'user_team_tower' AND column_name = 'attempts_date'
  ) THEN
    EXECUTE 'UPDATE public.user_team_tower SET team_tower_attempts_date = COALESCE(team_tower_attempts_date, attempts_date) WHERE team_tower_attempts_date IS NULL AND attempts_date IS NOT NULL';
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'user_team_tower' AND column_name = 'slot1_domain_id'
  ) THEN
    EXECUTE 'UPDATE public.user_team_tower SET domain_id = COALESCE(domain_id, slot1_domain_id) WHERE domain_id IS NULL AND slot1_domain_id IS NOT NULL';
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'user_team_tower' AND column_name = 'slot1_sense_id'
  ) THEN
    EXECUTE 'UPDATE public.user_team_tower SET sense_id = COALESCE(sense_id, slot1_sense_id) WHERE sense_id IS NULL AND slot1_sense_id IS NOT NULL';
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'user_team_tower' AND column_name = 'slot1_realm_id'
  ) THEN
    EXECUTE 'UPDATE public.user_team_tower SET realm_id = COALESCE(realm_id, slot1_realm_id) WHERE realm_id IS NULL AND slot1_realm_id IS NOT NULL';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.shop_weekly_claims'::regclass AND contype = 'f'
  ) THEN
    ALTER TABLE public.shop_weekly_claims
      ADD CONSTRAINT shop_weekly_claims_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES public.users(user_id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.user_team_tower'::regclass AND contype = 'f'
  ) THEN
    ALTER TABLE public.user_team_tower
      ADD CONSTRAINT user_team_tower_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES public.users(user_id) ON DELETE CASCADE;
  END IF;
END $$;`,

    `ALTER TABLE public.v20_pity_claims
  ADD COLUMN IF NOT EXISTS team_tower_300_hn BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS tower_750_hn BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS tower_1000_hn BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS tower_650_forge_reset BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS tower_900_forge_reset BOOLEAN NOT NULL DEFAULT FALSE;`,

    `GRANT ALL PRIVILEGES ON TABLE public.shop_weekly_claims, public.user_team_tower TO postgres;`,

    `DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT ALL PRIVILEGES ON TABLE public.shop_weekly_claims, public.user_team_tower TO service_role';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'GRANT ALL PRIVILEGES ON TABLE public.shop_weekly_claims, public.user_team_tower TO authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'GRANT ALL PRIVILEGES ON TABLE public.shop_weekly_claims, public.user_team_tower TO anon';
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
  const sql = buildWave3Sql();

  if (!opts.apply) {
    return {
      mode: 'dry-run',
      target: opts.target,
      bytes: Buffer.byteLength(sql, 'utf8'),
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
    return {
      mode: 'apply',
      target: opts.target,
      applied: true,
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
      console.log('[migrate_v2_2_wave3] OK:', JSON.stringify(res, null, 2));
    })
    .catch((err) => {
      console.error('[migrate_v2_2_wave3] FAILED:', err?.message || String(err));
      process.exit(1);
    });
}
