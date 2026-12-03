import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import 'dotenv/config';

const { Client } = pg;
const __filename = fileURLToPath(import.meta.url);
const PROJECT_ROOT = path.resolve(path.dirname(__filename), '..');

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

export function buildV21QuanliMaintenanceDdl() {
  return [
    `ALTER TABLE public.user_shops
      ADD COLUMN IF NOT EXISTS condition_pct NUMERIC(5,2) NOT NULL DEFAULT 100.0 CHECK (condition_pct BETWEEN 0 AND 100),
      ADD COLUMN IF NOT EXISTS last_maintained_at TIMESTAMPTZ NOT NULL DEFAULT NOW();`,
    `ALTER TABLE public.user_quanli_profiles
      ADD COLUMN IF NOT EXISTS auto_maintain BOOLEAN NOT NULL DEFAULT FALSE;`,
  ];
}

export async function runMigration(argv = []) {
  const apply = argv.includes('--apply');
  const ddlStatements = buildV21QuanliMaintenanceDdl();
  if (!apply) {
    return { mode: 'dry-run', ddl_count: ddlStatements.length, ddlStatements };
  }

  const client = await connectWithFallback();
  try {
    await client.query('BEGIN');
    for (const stmt of ddlStatements) {
      await client.query(stmt);
    }
    await client.query('COMMIT');

    const shopCols = await client.query(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'user_shops'
        AND column_name IN ('condition_pct', 'last_maintained_at')
      ORDER BY column_name;
    `);
    const profCols = await client.query(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'user_quanli_profiles'
        AND column_name = 'auto_maintain';
    `);

    return {
      mode: 'apply',
      ddl_count: ddlStatements.length,
      user_shops_columns_verified: shopCols.rows.map((r) => r.column_name),
      user_quanli_profiles_columns_verified: profCols.rows.map((r) => r.column_name),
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
    .then((res) => console.log('[migrate_v2_1_quanli_maintenance] OK:', JSON.stringify(res, null, 2)))
    .catch((err) => {
      console.error('[migrate_v2_1_quanli_maintenance] FAILED:', err?.message || String(err));
      process.exit(1);
    });
}
