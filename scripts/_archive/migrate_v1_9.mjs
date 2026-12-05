/**
 * scripts/migrate_v1_9.mjs
 * Migration DB cho SuMi Family Ver 1.9 (Mặc định --dry-run; truyền --apply để ghi DB):
 *   1. Bổ sung các cột /bet & /autofarm trên public.users
 *   2. Bổ sung cột daily_claimed_q6..q7 & weekly_dungeon_explorer_* trên public.user_quests
 *   3. Tạo bảng public.bet_rounds, public.bet_wagers, public.bet_shop_purchases, public.dungeon_runs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import 'dotenv/config';

const { Client } = pg;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

export function buildV19DdlStatements() {
  return [
    `ALTER TABLE public.users
      ADD COLUMN IF NOT EXISTS bet_chips INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS bet_win_streak INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS bet_weekly_profit INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS bet_weekly_key TEXT,
      ADD COLUMN IF NOT EXISTS bet_daily_won_chips INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS bet_daily_won_date TEXT,
      ADD COLUMN IF NOT EXISTS autofarm_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS autofarm_seed_id TEXT,
      ADD COLUMN IF NOT EXISTS autofarm_egg_id TEXT;`,

    `ALTER TABLE public.user_quests
      ADD COLUMN IF NOT EXISTS daily_claimed_q6 BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS daily_claimed_q7 BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS weekly_dungeon_explorer_done INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS weekly_claimed_dungeon_explorer BOOLEAN NOT NULL DEFAULT FALSE;`,

    `CREATE TABLE IF NOT EXISTS public.bet_rounds (
      round_id BIGINT PRIMARY KEY,
      difficulty TEXT NOT NULL,
      bot_a_json JSONB NOT NULL,
      bot_b_json JSONB NOT NULL,
      winner_side TEXT,
      battle_summary_json JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      settled_at TIMESTAMPTZ
    );`,

    `CREATE TABLE IF NOT EXISTS public.bet_wagers (
      id BIGSERIAL PRIMARY KEY,
      round_id BIGINT NOT NULL,
      user_id TEXT NOT NULL,
      side TEXT NOT NULL CHECK (side IN ('A', 'B')),
      amount INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      payout INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (round_id, user_id)
    );`,

    `CREATE INDEX IF NOT EXISTS idx_bet_wagers_user_status
      ON public.bet_wagers (user_id, status);`,

    `CREATE TABLE IF NOT EXISTS public.bet_shop_purchases (
      user_id TEXT NOT NULL,
      date_key TEXT NOT NULL,
      item_id TEXT NOT NULL,
      qty INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, date_key, item_id)
    );`,

    `CREATE TABLE IF NOT EXISTS public.dungeon_runs (
      id BIGSERIAL PRIMARY KEY,
      user_id TEXT NOT NULL,
      date_key TEXT NOT NULL,
      run_number SMALLINT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      floor SMALLINT NOT NULL DEFAULT 1,
      max_floors SMALLINT NOT NULL DEFAULT 12,
      hp_pct NUMERIC NOT NULL DEFAULT 100,
      player_power INTEGER NOT NULL DEFAULT 0,
      bag_lt INTEGER NOT NULL DEFAULT 0,
      bag_items_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      buffs_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      debuffs_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      miniboss_kills SMALLINT NOT NULL DEFAULT 0,
      current_doors_json JSONB,
      last_event_text TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (user_id, date_key, run_number)
    );`,
  ];
}

function resolveConnectionCandidates() {
  if (process.env.DATABASE_URL) return [process.env.DATABASE_URL];
  if (process.env.SUPABASE_DB_PASSWORD && process.env.SUPABASE_PROJECT_REF) {
    const pw = encodeURIComponent(process.env.SUPABASE_DB_PASSWORD);
    const ref = process.env.SUPABASE_PROJECT_REF;
    return [
      `postgresql://postgres.${ref}:${pw}@aws-1-ap-southeast-2.pooler.supabase.com:6543/postgres`,
      `postgresql://postgres:${pw}@db.${ref}.supabase.co:5432/postgres`,
    ];
  }
  const credPath = path.join(PROJECT_ROOT, 'supabase_credentials.json');
  if (fs.existsSync(credPath)) {
    const creds = JSON.parse(fs.readFileSync(credPath, 'utf8'));
    if (creds.projectId && creds.password) {
      const pw = encodeURIComponent(creds.password);
      const ref = creds.projectId;
      return [
        `postgresql://postgres.${ref}:${pw}@aws-1-ap-southeast-2.pooler.supabase.com:6543/postgres`,
        `postgresql://postgres:${pw}@db.${ref}.supabase.co:5432/postgres`,
      ];
    }
  }
  throw new Error('Missing DATABASE_URL / SUPABASE_DB_PASSWORD or local supabase_credentials.json');
}

async function connectWithFallback() {
  let lastErr;
  for (const connStr of resolveConnectionCandidates()) {
    const client = new Client({ connectionString: connStr, ssl: { rejectUnauthorized: false } });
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
  const isApply = argv.includes('--apply');
  const ddlStatements = buildV19DdlStatements();
  const client = await connectWithFallback();

  try {
    if (!isApply) {
      return {
        mode: 'dry-run',
        ddl_count: ddlStatements.length,
        ddl_preview: ddlStatements,
      };
    }

    for (const sql of ddlStatements) {
      await client.query(sql);
    }

    const userCols = await client.query(`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'users'
        AND column_name IN ('bet_chips', 'bet_win_streak', 'bet_weekly_profit', 'autofarm_enabled', 'autofarm_seed_id', 'autofarm_egg_id')
      ORDER BY column_name;
    `);
    const questCols = await client.query(`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'user_quests'
        AND column_name IN ('daily_claimed_q6', 'daily_claimed_q7', 'weekly_dungeon_explorer_done', 'weekly_claimed_dungeon_explorer')
      ORDER BY column_name;
    `);
    const tables = await client.query(`
      SELECT
        to_regclass('public.bet_rounds') IS NOT NULL AS bet_rounds,
        to_regclass('public.bet_wagers') IS NOT NULL AS bet_wagers,
        to_regclass('public.bet_shop_purchases') IS NOT NULL AS bet_shop_purchases,
        to_regclass('public.dungeon_runs') IS NOT NULL AS dungeon_runs;
    `);

    return {
      mode: 'apply',
      ddl_count: ddlStatements.length,
      user_columns_verified: userCols.rows.map((r) => r.column_name),
      quest_columns_verified: questCols.rows.map((r) => r.column_name),
      tables_verified: tables.rows[0],
    };
  } finally {
    await client.end().catch(() => {});
  }
}

const isCli = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isCli) {
  runMigration(process.argv.slice(2))
    .then((res) => {
      console.log('[migrate_v1_9] OK:', JSON.stringify(res, null, 2));
    })
    .catch((err) => {
      console.error('[migrate_v1_9] FAILED:', err);
      process.exit(1);
    });
}
