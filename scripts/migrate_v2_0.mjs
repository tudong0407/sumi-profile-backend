/**
 * scripts/migrate_v2_0.mjs
 * Migration DB cho SuMi Family Ver 2.0 Core (Mặc định --dry-run; truyền --apply để ghi DB):
 *   1. Bổ sung is_hon_nguyen, hon_nguyen_at, hon_nguyen_tier trên public.user_pets
 *   2. Chuẩn hóa public.user_pet_items (is_unique = TRUE => quantity = 1),
 *      gắn CHECK chk_unique_item_qty_one (idempotent qua pg_constraint),
 *      và bổ sung is_evolved, evolved_at cho Vũ Khí Chân Thần
 *   3. Tạo bảng public.v20_pity_claims (pity Hồn Nguyên Bí Cảnh, Tháp F500, Shop Đặc Biệt 14 ngày)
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

export function buildV20DdlStatements() {
  return [
    `ALTER TABLE public.user_pets
      ADD COLUMN IF NOT EXISTS is_hon_nguyen BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS hon_nguyen_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS hon_nguyen_tier SMALLINT NOT NULL DEFAULT 0;`,

    `UPDATE public.user_pet_items
      SET quantity = 1
      WHERE is_unique = TRUE AND quantity <> 1;`,

    `DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'chk_unique_item_qty_one'
          AND conrelid = 'public.user_pet_items'::regclass
      ) THEN
        ALTER TABLE public.user_pet_items
          ADD CONSTRAINT chk_unique_item_qty_one CHECK (is_unique = FALSE OR quantity = 1);
      END IF;
    END
    $$;`,

    `ALTER TABLE public.user_pet_items
      ADD COLUMN IF NOT EXISTS is_evolved BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS evolved_at TIMESTAMPTZ;`,

    `CREATE TABLE IF NOT EXISTS public.v20_pity_claims (
      user_id VARCHAR(32) PRIMARY KEY REFERENCES public.users(user_id) ON DELETE CASCADE,
      hon_nguyen_dungeon_pity INT NOT NULL DEFAULT 0,
      hon_nguyen_weekly_drop_key TEXT,
      hon_nguyen_tower500_claimed BOOLEAN NOT NULL DEFAULT FALSE,
      hon_nguyen_shop_last_buy TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
  const ddlStatements = buildV20DdlStatements();

  if (!isApply) {
    return {
      mode: 'dry-run',
      ddl_count: ddlStatements.length,
      ddl_preview: ddlStatements,
    };
  }

  const client = await connectWithFallback();
  try {
    await client.query('BEGIN');
    for (const sql of ddlStatements) {
      await client.query(sql);
    }
    await client.query('COMMIT');
    await client.query("NOTIFY pgrst, 'reload schema';").catch(() => {});

    const petCols = await client.query(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'user_pets'
        AND column_name IN ('is_hon_nguyen', 'hon_nguyen_at', 'hon_nguyen_tier')
      ORDER BY column_name;
    `);
    const itemCols = await client.query(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'user_pet_items'
        AND column_name IN ('is_evolved', 'evolved_at')
      ORDER BY column_name;
    `);
    const itemConstraint = await client.query(`
      SELECT conname
      FROM pg_constraint
      WHERE conname = 'chk_unique_item_qty_one'
        AND conrelid = 'public.user_pet_items'::regclass;
    `);
    const tables = await client.query(`
      SELECT
        to_regclass('public.v20_pity_claims') IS NOT NULL AS v20_pity_claims;
    `);

    return {
      mode: 'apply',
      ddl_count: ddlStatements.length,
      user_pets_columns_verified: petCols.rows.map((r) => r.column_name),
      user_pet_items_columns_verified: itemCols.rows.map((r) => r.column_name),
      constraints_verified: itemConstraint.rows.map((r) => r.conname),
      tables_verified: tables.rows[0],
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    await client.end().catch(() => {});
  }
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isCli) {
  runMigration(process.argv.slice(2))
    .then((res) => {
      console.log('[migrate_v2_0] OK:', JSON.stringify(res, null, 2));
    })
    .catch((err) => {
      console.error('[migrate_v2_0] FAILED:', err?.message || String(err));
      process.exit(1);
    });
}
