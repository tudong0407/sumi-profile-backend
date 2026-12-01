/**
 * scripts/migrate_v2_0_runtime_config.mjs
 * Migration DB cho Fuyumi Royal Studio v2.0.0 (Mặc định --dry-run; truyền --apply để ghi DB):
 *   1. Tạo bảng public.server_runtime_config
 *   2. Tạo bảng public.server_runtime_config_audit
 *   3. Tạo index idx_runtime_config_audit_key_time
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

export function buildV20RuntimeConfigDdlStatements() {
  return [
    `CREATE TABLE IF NOT EXISTS public.server_runtime_config (
      config_key TEXT PRIMARY KEY,
      config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      revision INTEGER NOT NULL DEFAULT 1
    );`,

    `CREATE TABLE IF NOT EXISTS public.server_runtime_config_audit (
      id BIGSERIAL PRIMARY KEY,
      config_key TEXT NOT NULL,
      prev_json JSONB,
      next_json JSONB NOT NULL,
      changed_by TEXT,
      changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,

    `CREATE INDEX IF NOT EXISTS idx_runtime_config_audit_key_time
      ON public.server_runtime_config_audit (config_key, changed_at DESC);`,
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
  const ddlStatements = buildV20RuntimeConfigDdlStatements();

  if (!isApply) {
    return {
      mode: 'dry-run',
      ddl_count: ddlStatements.length,
      ddl_preview: ddlStatements,
    };
  }

  const client = await connectWithFallback();
  try {
    for (const sql of ddlStatements) {
      await client.query(sql);
    }

    const tables = await client.query(`
      SELECT
        to_regclass('public.server_runtime_config') IS NOT NULL AS server_runtime_config,
        to_regclass('public.server_runtime_config_audit') IS NOT NULL AS server_runtime_config_audit,
        to_regclass('public.idx_runtime_config_audit_key_time') IS NOT NULL AS idx_runtime_config_audit_key_time;
    `);

    return {
      mode: 'apply',
      ddl_count: ddlStatements.length,
      tables_verified: tables.rows[0],
    };
  } finally {
    await client.end().catch(() => {});
  }
}

const isCli =
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isCli) {
  runMigration(process.argv.slice(2))
    .then((res) => {
      console.log('[migrate_v2_0_runtime_config] OK:', JSON.stringify(res, null, 2));
    })
    .catch((err) => {
      console.error('[migrate_v2_0_runtime_config] FAILED:', err);
      process.exit(1);
    });
}
