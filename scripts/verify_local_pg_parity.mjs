/**
 * scripts/verify_local_pg_parity.mjs
 * Compare row counts of all 59 tables between output/supabase_row_counts.json
 * and local PostgreSQL, plus smoke-check PostgREST REST API & measure latency.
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

async function main() {
  const pgUrl = process.env.LOCAL_PG_URL || process.env.DATABASE_URL || 'postgresql://postgres@127.0.0.1:5432/sumi';
  const summaryPath = path.join(PROJECT_ROOT, 'output', 'supabase_row_counts.json');
  if (!fs.existsSync(summaryPath)) {
    throw new Error(`Missing ${summaryPath}. Run export_supabase_dump.mjs first.`);
  }
  const expected = JSON.parse(fs.readFileSync(summaryPath, 'utf8'));

  const client = new Client({ connectionString: pgUrl });
  await client.connect();
  const mismatches = [];
  let localTotal = 0;

  try {
    for (const [tbl, expCount] of Object.entries(expected.rowCounts || {})) {
      const r = await client.query(`SELECT COUNT(*)::int AS cnt FROM public."${tbl.replace(/"/g, '""')}"`);
      const got = r.rows[0]?.cnt ?? -1;
      localTotal += got;
      if (got !== expCount) {
        mismatches.push({ table: tbl, expected: expCount, got });
      }
    }
    const viewCheck = await client.query("SELECT viewname FROM pg_views WHERE schemaname='public' ORDER BY viewname");
    const fnCheck = await client.query("SELECT proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' ORDER BY proname");

    console.log(JSON.stringify({
      ok: mismatches.length === 0,
      tablesChecked: Object.keys(expected.rowCounts || {}).length,
      expectedTotalRows: expected.totalRows,
      localTotalRows: localTotal,
      views: viewCheck.rows.map((r) => r.viewname),
      functions: fnCheck.rows.map((r) => r.proname),
      mismatches,
    }, null, 2));

    if (mismatches.length > 0) process.exit(1);
  } finally {
    await client.end().catch(() => {});
  }

  // Also smoke-test local PostgREST proxy if running
  const restUrl = process.env.LOCAL_POSTGREST_TEST_URL || 'http://127.0.0.1:5435';
  const key = process.env.SUPABASE_KEY || '';
  if (key) {
    try {
      const t0 = Date.now();
      const resp = await fetch(`${restUrl}/rest/v1/users?select=user_id&limit=3`, {
        headers: { apikey: key, Authorization: `Bearer ${key}` },
      });
      const rows = await resp.json();
      console.log(`[PostgREST Smoke] HTTP ${resp.status} (${Date.now() - t0}ms) sampleRows=${Array.isArray(rows) ? rows.length : 0}`);
      if (!resp.ok) process.exit(1);
    } catch (e) {
      console.warn('[PostgREST Smoke] Skipped or failed:', e.message);
    }
  }
}

main().catch((err) => {
  console.error('[Parity ERROR]', err);
  process.exit(1);
});
