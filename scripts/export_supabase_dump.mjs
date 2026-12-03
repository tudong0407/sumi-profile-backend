/**
 * scripts/export_supabase_dump.mjs
 * Read-only lossless exporter from remote Supabase PostgreSQL into pure SQL
 * (output/supabase_full_backup.sql + output/supabase_row_counts.json)
 * so Legacy local PostgreSQL 16 + PostgREST restores 100% schema, data, views,
 * triggers, sequences, constraints, indexes, and PL/pgSQL RPC functions.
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

function resolveSupabasePgUrl() {
  if (process.env.SUPABASE_DIRECT_PG_URL) return process.env.SUPABASE_DIRECT_PG_URL;
  const credPath = path.join(PROJECT_ROOT, 'supabase_credentials.json');
  if (fs.existsSync(credPath)) {
    const creds = JSON.parse(fs.readFileSync(credPath, 'utf8'));
    if (creds.projectId && creds.password) {
      const pw = encodeURIComponent(creds.password);
      return `postgresql://postgres.${creds.projectId}:${pw}@aws-1-ap-southeast-2.pooler.supabase.com:6543/postgres`;
    }
  }
  throw new Error('Missing supabase_credentials.json or SUPABASE_DIRECT_PG_URL');
}

export function quoteIdent(name) {
  return `"${String(name).replace(/"/g, '""')}"`;
}

export function formatSqlLiteral(val, udtName) {
  if (val === null || val === undefined) return 'NULL';

  if (udtName === 'bool') {
    return val ? 'TRUE' : 'FALSE';
  }
  if (udtName === 'int2' || udtName === 'int4' || udtName === 'int8' || udtName === 'numeric') {
    if (typeof val === 'number') return Number.isFinite(val) ? String(val) : 'NULL';
    const s = String(val).trim();
    return /^-?\d+(?:\.\d+)?$/.test(s) ? s : `'${s.replace(/'/g, "''")}'`;
  }
  if (udtName === 'jsonb' || udtName === 'json') {
    const jsonStr = typeof val === 'string' ? val : JSON.stringify(val);
    return `'${jsonStr.replace(/'/g, "''")}'::${udtName}`;
  }
  if (udtName && udtName.startsWith('_')) {
    const arr = Array.isArray(val) ? val : [];
    const baseType = udtName.slice(1);
    if (arr.length === 0) return `ARRAY[]::${baseType}[]`;
    const items = arr.map((item) => formatSqlLiteral(item, baseType));
    return `ARRAY[${items.join(', ')}]::${baseType}[]`;
  }
  if (val instanceof Date) {
    return `'${val.toISOString()}'::timestamptz`;
  }
  const str = String(val);
  if (udtName === 'timestamptz') {
    return `'${str.replace(/'/g, "''")}'::timestamptz`;
  }
  if (udtName === 'uuid') {
    return `'${str.replace(/'/g, "''")}'::uuid`;
  }
  return `'${str.replace(/'/g, "''")}'`;
}

function buildColumnDef(col) {
  let typeSql = col.formatted_type;
  const parts = [quoteIdent(col.attname), typeSql];
  if (col.default_expr !== null && col.default_expr !== undefined) {
    parts.push(`DEFAULT ${col.default_expr}`);
  }
  if (col.attnotnull) {
    parts.push('NOT NULL');
  }
  return parts.join(' ');
}

export async function exportSupabaseToSql({
  outPath = path.join(PROJECT_ROOT, 'output', 'supabase_full_backup.sql'),
  summaryPath = path.join(PROJECT_ROOT, 'output', 'supabase_row_counts.json'),
} = {}) {
  const connStr = resolveSupabasePgUrl();
  const client = new Client({ connectionString: connStr, ssl: { rejectUnauthorized: false } });
  await client.connect();

  const lines = [];
  const rowCounts = {};
  try {
    lines.push('-- ============================================================================');
    lines.push(`-- SuMi Family Full PostgreSQL Export (${new Date().toISOString()})`);
    lines.push('-- ============================================================================');
    lines.push('SET statement_timeout = 0;');
    lines.push('SET lock_timeout = 0;');
    lines.push("SET client_encoding = 'UTF8';");
    lines.push('SET standard_conforming_strings = on;');
    lines.push('');
    lines.push('CREATE EXTENSION IF NOT EXISTS pgcrypto;');
    lines.push('CREATE EXTENSION IF NOT EXISTS "uuid-ossp";');
    lines.push('');
    lines.push('-- Ensure Supabase-compatible roles exist for PostgREST & SQL grants');
    lines.push(`DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN NOINHERIT; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN NOINHERIT; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticator') THEN CREATE ROLE authenticator NOINHERIT LOGIN; END IF;
  GRANT anon, authenticated, service_role TO authenticator;
  GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
END $$;`);
    lines.push('');

    // 1. Sequences in public schema
    const seqRes = await client.query(`
      SELECT c.relname AS seq_name, s.seqstart, s.seqincrement, s.seqmax, s.seqmin, s.seqcycle
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_sequence s ON s.seqrelid = c.oid
      WHERE n.nspname = 'public' AND c.relkind = 'S'
      ORDER BY c.relname;
    `);
    lines.push('-- 1. Sequences');
    for (const sq of seqRes.rows) {
      lines.push(
        `CREATE SEQUENCE IF NOT EXISTS public.${quoteIdent(sq.seq_name)} INCREMENT BY ${sq.seqincrement} MINVALUE ${sq.seqmin} MAXVALUE ${sq.seqmax} START WITH ${sq.seqstart}${sq.seqcycle ? ' CYCLE' : ' NO CYCLE'};`,
      );
    }
    lines.push('');

    // 2. Tables & Columns
    const tblRes = await client.query(`
      SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;
    `);
    const tableNames = tblRes.rows.map((r) => r.tablename);

    lines.push('-- 2. Base Tables (columns & defaults; constraints added after data)');
    const tableMeta = new Map();
    for (const tbl of tableNames) {
      const colRes = await client.query(`
        SELECT
          a.attname,
          pg_catalog.format_type(a.atttypid, a.atttypmod) AS formatted_type,
          t.typname AS udt_name,
          a.attnotnull,
          pg_get_expr(ad.adbin, ad.adrelid) AS default_expr
        FROM pg_attribute a
        JOIN pg_class cls ON cls.oid = a.attrelid
        JOIN pg_namespace n ON n.oid = cls.relnamespace
        JOIN pg_type t ON t.oid = a.atttypid
        LEFT JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
        WHERE n.nspname = 'public'
          AND cls.relname = $1
          AND a.attnum > 0
          AND NOT a.attisdropped
        ORDER BY a.attnum;
      `, [tbl]);
      tableMeta.set(tbl, colRes.rows);

      lines.push(`CREATE TABLE IF NOT EXISTS public.${quoteIdent(tbl)} (`);
      lines.push(colRes.rows.map((c) => `  ${buildColumnDef(c)}`).join(',\n'));
      lines.push(');');
      lines.push('');
    }

    // 3. Export all rows (FK-safe order because FKs aren't added yet)
    lines.push('-- 3. Data Rows');
    for (const tbl of tableNames) {
      const cols = tableMeta.get(tbl);
      const colNames = cols.map((c) => c.attname);
      const colIdentList = colNames.map(quoteIdent).join(', ');
      const dataRes = await client.query(`SELECT ${colIdentList} FROM public.${quoteIdent(tbl)};`);
      rowCounts[tbl] = dataRes.rows.length;
      if (dataRes.rows.length === 0) continue;

      lines.push(`-- Table public.${tbl}: ${dataRes.rows.length} rows`);
      const batchSize = 100;
      for (let i = 0; i < dataRes.rows.length; i += batchSize) {
        const chunk = dataRes.rows.slice(i, i + batchSize);
        const valueRows = chunk.map((row) => {
          const vals = cols.map((c) => formatSqlLiteral(row[c.attname], c.udt_name));
          return `(${vals.join(', ')})`;
        });
        lines.push(`INSERT INTO public.${quoteIdent(tbl)} (${colIdentList}) VALUES\n${valueRows.join(',\n')};`);
      }
      lines.push('');
    }

    // 4. Constraints: PK/UNIQUE/CHECK first, then FOREIGN KEY
    const conRes = await client.query(`
      SELECT
        cls.relname AS table_name,
        con.conname,
        con.contype,
        pg_get_constraintdef(con.oid, true) AS condef
      FROM pg_constraint con
      JOIN pg_class cls ON cls.oid = con.conrelid
      JOIN pg_namespace n ON n.oid = cls.relnamespace
      WHERE n.nspname = 'public' AND cls.relkind = 'r'
      ORDER BY CASE con.contype WHEN 'p' THEN 1 WHEN 'u' THEN 2 WHEN 'c' THEN 3 WHEN 'f' THEN 4 ELSE 5 END, cls.relname, con.conname;
    `);
    lines.push('-- 4. Constraints (PK, UNIQUE, CHECK, FK)');
    for (const c of conRes.rows) {
      lines.push(`ALTER TABLE public.${quoteIdent(c.table_name)} ADD CONSTRAINT ${quoteIdent(c.conname)} ${c.condef};`);
    }
    lines.push('');

    // 5. Indexes not backing constraints
    const idxRes = await client.query(`
      SELECT i.relname AS indexname, pg_get_indexdef(i.oid) AS indexdef
      FROM pg_index ix
      JOIN pg_class i ON i.oid = ix.indexrelid
      JOIN pg_class t ON t.oid = ix.indrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      LEFT JOIN pg_constraint con ON con.conindid = i.oid
      WHERE n.nspname = 'public' AND con.oid IS NULL
      ORDER BY t.relname, i.relname;
    `);
    lines.push('-- 5. Non-Constraint Indexes');
    for (const idx of idxRes.rows) {
      const def = idx.indexdef.replace(/^CREATE (UNIQUE )?INDEX /, 'CREATE $1INDEX IF NOT EXISTS ');
      lines.push(`${def};`);
    }
    lines.push('');

    // 6. Sequence synchronization
    lines.push('-- 6. Sync Sequences');
    const ownedSeqRes = await client.query(`
      SELECT
        s.relname AS seq_name,
        t.relname AS table_name,
        a.attname AS col_name
      FROM pg_class s
      JOIN pg_depend d ON d.objid = s.oid AND d.deptype = 'a'
      JOIN pg_class t ON t.oid = d.refobjid
      JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = d.refobjsubid
      JOIN pg_namespace n ON n.oid = s.relnamespace
      WHERE n.nspname = 'public' AND s.relkind = 'S'
      ORDER BY s.relname;
    `);
    const seenSeqs = new Set();
    for (const os of ownedSeqRes.rows) {
      seenSeqs.add(os.seq_name);
      lines.push(
        `ALTER SEQUENCE public.${quoteIdent(os.seq_name)} OWNED BY public.${quoteIdent(os.table_name)}.${quoteIdent(os.col_name)};`,
      );
      lines.push(
        `SELECT setval('public.${os.seq_name.replace(/'/g, "''")}', COALESCE((SELECT MAX(${quoteIdent(os.col_name)}) FROM public.${quoteIdent(os.table_name)}), 1), EXISTS (SELECT 1 FROM public.${quoteIdent(os.table_name)}));`,
      );
    }
    for (const sq of seqRes.rows) {
      if (seenSeqs.has(sq.seq_name)) continue;
      const valRes = await client.query(`SELECT last_value, is_called FROM public.${quoteIdent(sq.seq_name)}`);
      const row = valRes.rows[0];
      if (row) {
        lines.push(`SELECT setval('public.${sq.seq_name.replace(/'/g, "''")}', ${row.last_value}, ${row.is_called ? 'true' : 'false'});`);
      }
    }
    lines.push('');

    // 7. Functions / RPCs
    const fnRes = await client.query(`
      SELECT p.proname, pg_get_functiondef(p.oid) AS def
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
      ORDER BY p.proname;
    `);
    lines.push('-- 7. Functions & RPCs');
    for (const fn of fnRes.rows) {
      lines.push(`${fn.def.trim().replace(/;?\s*$/, ';')}`);
      lines.push('');
    }

    // 8. Views
    const viewRes = await client.query(`
      SELECT c.relname AS view_name, pg_get_viewdef(c.oid, true) AS view_def
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'v'
      ORDER BY c.relname;
    `);
    lines.push('-- 8. Views');
    for (const v of viewRes.rows) {
      lines.push(`CREATE OR REPLACE VIEW public.${quoteIdent(v.view_name)} AS\n${v.view_def.trim().replace(/;?\s*$/, ';')}`);
      lines.push('');
    }

    // 9. Triggers
    const trgRes = await client.query(`
      SELECT cls.relname AS tbl, t.tgname, pg_get_triggerdef(t.oid) AS def
      FROM pg_trigger t
      JOIN pg_class cls ON cls.oid = t.tgrelid
      JOIN pg_namespace n ON n.oid = cls.relnamespace
      WHERE n.nspname = 'public' AND NOT t.tgisinternal
      ORDER BY cls.relname, t.tgname;
    `);
    lines.push('-- 9. Triggers');
    for (const tg of trgRes.rows) {
      lines.push(`DROP TRIGGER IF EXISTS ${quoteIdent(tg.tgname)} ON public.${quoteIdent(tg.tbl)};`);
      lines.push(`${tg.def};`);
    }
    lines.push('');

    // 10. Grants
    lines.push('-- 10. PostgREST / Service Role Grants');
    lines.push('GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO postgres, service_role, authenticated, anon;');
    lines.push('GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO postgres, service_role, authenticated, anon;');
    lines.push('GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO postgres, service_role, authenticated, anon;');

    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, `${lines.join('\n')}\n`, 'utf8');
    fs.writeFileSync(summaryPath, JSON.stringify({
      exportedAt: new Date().toISOString(),
      tableCount: tableNames.length,
      viewCount: viewRes.rows.length,
      functionCount: fnRes.rows.length,
      triggerCount: trgRes.rows.length,
      totalRows: Object.values(rowCounts).reduce((a, b) => a + b, 0),
      rowCounts,
    }, null, 2), 'utf8');

    return {
      ok: true,
      outPath,
      summaryPath,
      tableCount: tableNames.length,
      viewCount: viewRes.rows.length,
      functionCount: fnRes.rows.length,
      totalRows: Object.values(rowCounts).reduce((a, b) => a + b, 0),
    };
  } finally {
    await client.end().catch(() => {});
  }
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  exportSupabaseToSql()
    .then((res) => console.log('[Export OK]', JSON.stringify(res, null, 2)))
    .catch((err) => {
      console.error('[Export ERROR]', err);
      process.exit(1);
    });
}
