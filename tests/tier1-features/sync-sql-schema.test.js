import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  computeTopologicalTableOrder,
  parseSchemaMetaFromSql,
  introspectSchemaMetaFromDb,
  buildSyncSchemaSql,
  resolveTargetPgCandidates,
  runMigration,
  splitIdentList,
} from '../../scripts/migrate_v2_2_sync_triggers.mjs';

test('computeTopologicalTableOrder places parents before children for UPSERT & reverse for DELETE (Review Focus #2)', () => {
  const sql = fs.readFileSync('output/supabase_full_backup.sql', 'utf8');
  const meta = parseSchemaMetaFromSql(sql);
  assert.equal(meta.tables.length, 58);
  assert.equal(meta.fks.length, 31);
  assert.equal(meta.sequences.length, 16);

  const compositeTables = meta.tableDetails.filter((t) => t.pkColumns.length > 1);
  const singlePkTables = meta.tableDetails.filter((t) => t.pkColumns.length === 1);
  assert.equal(compositeTables.length, 10);
  assert.equal(singlePkTables.length, 48);
  assert.ok(!meta.tables.includes('sumi_sync_log'));
  assert.ok(!meta.tables.includes('sumi_sync_state'));
  assert.ok(!meta.tables.includes('battle_logs'));

  const { upsertOrder, deleteOrder } = computeTopologicalTableOrder(meta.tables, meta.fks);
  assert.equal(upsertOrder.length, 58);
  assert.ok(upsertOrder.indexOf('clans') < upsertOrder.indexOf('users'));
  assert.ok(upsertOrder.indexOf('users') < upsertOrder.indexOf('user_pets'));
  assert.ok(upsertOrder.indexOf('users') < upsertOrder.indexOf('user_shops'));
  assert.ok(upsertOrder.indexOf('user_shops') < upsertOrder.indexOf('user_shop_staff'));
  assert.ok(upsertOrder.indexOf('user_pets') < upsertOrder.indexOf('user_shop_staff'));
  assert.ok(upsertOrder.indexOf('parties') < upsertOrder.indexOf('party_members'));
  assert.deepEqual(deleteOrder, [...upsertOrder].reverse());

  for (const fk of meta.fks) {
    if (fk.table === fk.refTable) continue;
    assert.ok(
      upsertOrder.indexOf(fk.refTable) < upsertOrder.indexOf(fk.table),
      `Expected parent ${fk.refTable} before child ${fk.table} in upsertOrder`,
    );
    assert.ok(
      deleteOrder.indexOf(fk.table) < deleteOrder.indexOf(fk.refTable),
      `Expected child ${fk.table} before parent ${fk.refTable} in deleteOrder`,
    );
  }
});

test('buildSyncSchemaSql handles composite PKs, sumi.sync_applying guard, p_revert_deletes, and GREATEST sequence bump', () => {
  const sql = fs.readFileSync('output/supabase_full_backup.sql', 'utf8');
  const meta = parseSchemaMetaFromSql(sql);
  const built = buildSyncSchemaSql({
    nodeName: 'legacy',
    tableMetaList: meta.tableDetails,
    sequences: meta.sequences,
  });

  // DDL tables & indexes
  assert.match(built.ddlSql, /CREATE TABLE IF NOT EXISTS public\.sumi_sync_state/i);
  assert.match(built.ddlSql, /CREATE TABLE IF NOT EXISTS public\.sumi_sync_log/i);
  assert.match(built.ddlSql, /CREATE INDEX IF NOT EXISTS .* ON public\.sumi_sync_log \(created_at\)/i);

  // Trigger function & RPCs
  assert.match(built.functionsSql, /current_setting\('sumi\.sync_applying', true\) = '1'/);
  assert.match(built.functionsSql, /set_config\('sumi\.sync_applying', '1', true\)/);
  assert.match(built.functionsSql, /public\.fn_sumi_capture_sync_change\(\)/);
  assert.match(
    built.functionsSql,
    /public\.rpc_sumi_sync_apply\(\s*p_changes jsonb DEFAULT '\[\]'::jsonb,\s*p_sequences jsonb DEFAULT '\{\}'::jsonb,\s*p_revert_deletes jsonb DEFAULT '\[\]'::jsonb,\s*p_record_log boolean DEFAULT false,\s*p_origin_node text DEFAULT NULL\s*\)/i,
  );
  assert.match(built.functionsSql, /public\.rpc_sumi_sync_pull\(\s*p_after_seq bigint DEFAULT 0,\s*p_limit integer DEFAULT 500\s*\)/i);
  assert.match(built.functionsSql, /ON CONFLICT \("shop_id", "slot_pos"\) DO UPDATE/i);
  assert.match(built.functionsSql, /ON CONFLICT \("user_id", "date_key", "item_id"\) DO UPDATE/i);
  assert.match(built.functionsSql, /ON CONFLICT \("party_id", "user_id"\) DO UPDATE/i);
  assert.match(built.functionsSql, /ON CONFLICT \("hour_epoch", "shop_type"\) DO UPDATE/i);
  assert.match(built.functionsSql, /ON CONFLICT \("user_id", "message_id"\) DO UPDATE/i);
  assert.match(built.functionsSql, /ON CONFLICT \("user_id", "frame_id"\) DO UPDATE/i);
  assert.match(built.functionsSql, /ON CONFLICT \("user_id", "slot_index"\) DO UPDATE/i);
  assert.match(built.functionsSql, /ON CONFLICT \("user_id", "tier_key"\) DO UPDATE/i);
  assert.match(built.functionsSql, /ON CONFLICT \("user_id", "date_key"\) DO UPDATE/i);
  assert.match(built.functionsSql, /ON CONFLICT \("date_key", "user_id"\) DO UPDATE/i);
  assert.match(built.functionsSql, /jsonb_populate_record\(NULL::public\."user_shop_staff"/);
  assert.match(built.functionsSql, /setval\(/);
  assert.match(built.functionsSql, /GREATEST\(/);
  assert.match(built.functionsSql, /REVOKE ALL ON FUNCTION public\.rpc_sumi_sync_apply\(jsonb, jsonb, jsonb, boolean, text\) FROM PUBLIC;/i);
  assert.match(built.functionsSql, /GRANT EXECUTE ON FUNCTION public\.rpc_sumi_sync_apply\(jsonb, jsonb, jsonb, boolean, text\) TO postgres;/i);
  assert.match(built.functionsSql, /GRANT EXECUTE ON FUNCTION public\.rpc_sumi_sync_pull\(bigint, integer\) TO postgres;/i);
  assert.match(built.functionsSql, /IF EXISTS \(SELECT 1 FROM pg_roles WHERE rolname = 'service_role'\)/i);
  assert.match(built.functionsSql, /EXECUTE 'GRANT EXECUTE ON FUNCTION public\.rpc_sumi_sync_apply\(jsonb, jsonb, jsonb, boolean, text\) TO service_role';/i);
  assert.match(built.functionsSql, /EXECUTE 'GRANT EXECUTE ON FUNCTION public\.rpc_sumi_sync_pull\(bigint, integer\) TO service_role';/i);
  assert.ok(!built.functionsSql.includes('sumi_sync_log_seq_seq'));

  // All 16 BIGSERIAL sequences appear in setval & rpc_sumi_sync_pull snapshot
  for (const seq of meta.sequences) {
    assert.equal(seq.incrementBy, 1, `Sequence ${seq.seqName} must preserve INCREMENT BY 1`);
    assert.ok(built.functionsSql.includes(seq.seqName), `Missing sequence ${seq.seqName} in functionsSql`);
  }

  // Triggers on all 58 gameplay tables, excluding sync tables & ephemeral battle_logs
  assert.equal(built.triggers.length, 58);
  assert.ok(!built.triggersSql.includes('ON public."sumi_sync_log"'));
  assert.ok(!built.triggersSql.includes('ON public."sumi_sync_state"'));
  assert.ok(!built.triggersSql.includes('ON public."battle_logs"'));
  assert.match(built.ddlSql, /DROP TRIGGER IF EXISTS "trg_sumi_sync_capture" ON public\.%I/);
  assert.match(built.ddlSql, /DELETE FROM public\.sumi_sync_log[\s\S]*battle_logs/);
  assert.match(built.functionsSql, /v_max_bytes CONSTANT BIGINT := 8388608;/);
  assert.match(built.functionsSql, /v_excluded_tables TEXT\[\] := ARRAY\[.*'battle_logs'.*\]/);
  assert.match(built.functionsSql, /WHEN foreign_key_violation THEN/);
  assert.match(built.functionsSql, /'skipped_fk',\s*v_skipped_fk_count/);
  assert.match(built.triggersSql, /ON public\."user_shop_staff"[\s\S]*?fn_sumi_capture_sync_change\('shop_id,slot_pos', 'legacy'\)/);
});

test('rpc_sumi_sync_apply sections preserve topological order for p_revert_deletes, UPSERT, and DELETE', () => {
  const sql = fs.readFileSync('output/supabase_full_backup.sql', 'utf8');
  const meta = parseSchemaMetaFromSql(sql);
  const built = buildSyncSchemaSql({ nodeName: 'tuf', tableMetaList: meta.tableDetails });

  const revertSection = built.functionsSql.split('-- STEP 1: REVERT')[1].split('-- STEP 2A: UPSERT')[0];
  const upsertSection = built.functionsSql.split('-- STEP 2A: UPSERT')[1].split('-- STEP 2B: DELETE')[0];
  const deleteSection = built.functionsSql.split('-- STEP 2B: DELETE')[1].split('-- STEP 3: SEQUENCES')[0];

  // Revert deletes: child before parent
  assert.ok(revertSection.indexOf('"user_shop_staff"') < revertSection.indexOf('"user_pets"'));
  assert.ok(revertSection.indexOf('"user_pets"') < revertSection.indexOf('"users"'));
  assert.ok(revertSection.indexOf('"users"') < revertSection.indexOf('"clans"'));

  // Upserts: parent before child
  assert.ok(upsertSection.indexOf('"clans"') < upsertSection.indexOf('"users"'));
  assert.ok(upsertSection.indexOf('"users"') < upsertSection.indexOf('"user_pets"'));
  assert.ok(upsertSection.indexOf('"user_pets"') < upsertSection.indexOf('"user_shop_staff"'));

  // Deletes: child before parent
  assert.ok(deleteSection.indexOf('"user_shop_staff"') < deleteSection.indexOf('"user_pets"'));
  assert.ok(deleteSection.indexOf('"user_pets"') < deleteSection.indexOf('"users"'));
  assert.ok(deleteSection.indexOf('"users"') < deleteSection.indexOf('"clans"'));
});

test('parseSchemaMetaFromSql extracts jsonb, arrays, timestamptz, and composite PK metadata cleanly', () => {
  const sql = fs.readFileSync('output/supabase_full_backup.sql', 'utf8');
  const meta = parseSchemaMetaFromSql(sql);
  const byName = new Map(meta.tableDetails.map((t) => [t.tableName, t]));

  // Ephemeral battle_logs is excluded from sync metadata to prevent 256MB JSONB overflow
  assert.equal(byName.has('battle_logs'), false);

  const betShop = byName.get('bet_shop_purchases');
  assert.deepEqual(betShop.pkColumns, ['user_id', 'date_key', 'item_id']);

  const users = byName.get('users');
  assert.equal(users.columns.find((c) => c.name === 'autosell_config')?.type, 'jsonb');
  assert.equal(users.columns.find((c) => c.name === 'farm_auto_until')?.notNull, false);
  assert.equal(users.columns.find((c) => c.name === 'bet_chips')?.notNull, true);
});

test('computeTopologicalTableOrder handles self-FKs and rejects cyclic FKs', () => {
  const selfOk = computeTopologicalTableOrder(['nodes', 'leaves'], [
    { table: 'nodes', refTable: 'nodes' },
    { table: 'leaves', refTable: 'nodes' },
  ]);
  assert.deepEqual(selfOk.upsertOrder, ['nodes', 'leaves']);
  assert.deepEqual(selfOk.deleteOrder, ['leaves', 'nodes']);

  assert.throws(
    () => computeTopologicalTableOrder(['a', 'b'], [
      { table: 'a', refTable: 'b' },
      { table: 'b', refTable: 'a' },
    ]),
    /cycle/i,
  );
});

test('buildSyncSchemaSql uses DO NOTHING for all-PK tables and escapes quotes cleanly', () => {
  const built = buildSyncSchemaSql({
    nodeName: 'supa',
    tableMetaList: [
      {
        tableName: 'link_pairs',
        columns: [
          { name: 'left_id', type: 'text', notNull: true, defaultExpr: null },
          { name: 'right_id', type: 'bigint', notNull: true, defaultExpr: null },
        ],
        pkColumns: ['left_id', 'right_id'],
        fks: [],
      },
    ],
    sequences: [],
  });
  assert.match(built.functionsSql, /ON CONFLICT \("left_id", "right_id"\) DO NOTHING/);
  assert.equal(built.triggers.length, 1);
});

test('introspectSchemaMetaFromDb builds identical tableMetaList shape from mock pg_catalog queries', async () => {
  const mockClient = {
    async query(sql) {
      if (sql.includes('FROM pg_class cls') && sql.includes("cls.relkind = 'r'") && !sql.includes('pg_attribute') && !sql.includes('pg_constraint') && !sql.includes('pg_index')) {
        return { rows: [{ table_name: 'clans' }, { table_name: 'users' }] };
      }
      if (sql.includes('FROM pg_attribute a') && !sql.includes('pg_constraint') && !sql.includes('pg_index')) {
        return {
          rows: [
            { table_name: 'clans', column_name: 'clan_id', formatted_type: 'character varying(50)', udt_name: 'varchar', not_null: true, default_expr: null },
            { table_name: 'clans', column_name: 'clan_name', formatted_type: 'character varying(100)', udt_name: 'varchar', not_null: true, default_expr: null },
            { table_name: 'users', column_name: 'user_id', formatted_type: 'character varying(32)', udt_name: 'varchar', not_null: true, default_expr: null },
            { table_name: 'users', column_name: 'clan_id', formatted_type: 'character varying(50)', udt_name: 'varchar', not_null: false, default_expr: null },
          ],
        };
      }
      if (sql.includes("con.contype = 'p'")) {
        return {
          rows: [
            { table_name: 'clans', constraint_name: 'clans_pkey', pk_columns: ['clan_id'] },
            { table_name: 'users', constraint_name: 'users_pkey', pk_columns: ['user_id'] },
          ],
        };
      }
      if (sql.includes("con.contype = 'f'")) {
        return {
          rows: [
            { table_name: 'users', constraint_name: 'users_clan_id_fkey', ref_table: 'clans', columns: ['clan_id'], ref_columns: ['clan_id'] },
          ],
        };
      }
      if (sql.includes("con.contype = 'u'") || sql.includes('FROM pg_index')) {
        return { rows: [] };
      }
      if (sql.includes("s.relkind = 'S'")) {
        return { rows: [] };
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
  };

  const meta = await introspectSchemaMetaFromDb(mockClient);
  assert.deepEqual(meta.tables, ['clans', 'users']);
  assert.equal(meta.fks.length, 1);
  assert.equal(meta.fks[0].refTable, 'clans');
  assert.deepEqual(meta.tableDetails[0].pkColumns, ['clan_id']);
});

test('resolveTargetPgCandidates resolves tuf, legacy, and supa targets and runMigration defaults to dry-run', async () => {
  const tufSpecific = resolveTargetPgCandidates('tuf', {
    env: { LOCAL_TUF_PG_URL: 'postgresql://postgres@127.0.0.1:5432/sumi_tuf', LOCAL_PG_URL: 'postgresql://postgres@127.0.0.1:5432/sumi' },
  });
  assert.equal(tufSpecific[0].connectionString, 'postgresql://postgres@127.0.0.1:5432/sumi_tuf');
  assert.equal(tufSpecific[0].ssl, false);

  const tufFallback = resolveTargetPgCandidates('tuf', {
    env: { LOCAL_TUF_PG_URL: '   ', LOCAL_PG_URL: 'postgresql://postgres@127.0.0.1:5432/sumi' },
  });
  assert.equal(tufFallback[0].connectionString, 'postgresql://postgres@127.0.0.1:5432/sumi');

  const legacyCands = resolveTargetPgCandidates('legacy', {
    env: { LOCAL_PG_URL: 'postgresql://postgres@127.0.0.1:5432/sumi' },
  });
  assert.equal(legacyCands[0].connectionString, 'postgresql://postgres@127.0.0.1:5432/sumi');

  const supaCands = resolveTargetPgCandidates('supa', {
    env: { SUPABASE_PROJECT_REF: 'proj123', SUPABASE_DB_PASSWORD: 'pw@1' },
  });
  assert.equal(supaCands.length, 2);
  assert.match(supaCands[0].connectionString, /postgres\.proj123:pw%401@/);
  assert.deepEqual(supaCands[0].ssl, { rejectUnauthorized: false });

  const dry = await runMigration(['--target', 'tuf']);
  assert.equal(dry.mode, 'dry-run');
  assert.equal(dry.target, 'tuf');
  assert.equal(dry.tableCount, 58);
  assert.equal(dry.sequenceCount, 16);
  assert.equal(dry.triggerCount, 58);
});

test('Finding 1: unique_violation retry delete-flush uses (seq, ord) ordering and v_flushed_delete_keys instead of suppressing the table', () => {
  const sql = fs.readFileSync('output/supabase_full_backup.sql', 'utf8');
  const meta = parseSchemaMetaFromSql(sql);
  const built = buildSyncSchemaSql({ nodeName: 'legacy', tableMetaList: meta.tableDetails, sequences: meta.sequences });

  assert.match(built.functionsSql, /v_flushed_delete_keys TEXT\[\] := ARRAY\[\]::TEXT\[\];/);
  assert.ok(!built.functionsSql.includes('v_flushed_delete_tables'));

  const upsertSection = built.functionsSql.split('-- STEP 2A: UPSERT')[1].split('-- STEP 2B: DELETE')[0];
  const deleteSection = built.functionsSql.split('-- STEP 2B: DELETE')[1].split('-- STEP 3: SEQUENCES')[0];

  // Step 2A captures e.ord and only flushes strictly earlier D entries with no intervening I/U
  assert.match(upsertSection, /FOR v_item, v_item_ord IN\s+SELECT e\.value, e\.ord/i);
  assert.match(
    upsertSection,
    /\(COALESCE\(NULLIF\(btrim\(COALESCE\(d\.value ->> 'seq', ''\)\), ''\)::bigint, 0\), d\.ord\) < \(COALESCE\(NULLIF\(btrim\(COALESCE\(v_item ->> 'seq', ''\)\), ''\)::bigint, 0\), v_item_ord\)/,
  );
  assert.match(
    upsertSection,
    /\(COALESCE\(NULLIF\(btrim\(COALESCE\(u\.value ->> 'seq', ''\)\), ''\)::bigint, 0\), u\.u_ord\) < \(COALESCE\(NULLIF\(btrim\(COALESCE\(v_item ->> 'seq', ''\)\), ''\)::bigint, 0\), v_item_ord\)/,
  );
  assert.match(upsertSection, /v_flushed_delete_keys := array_append\(v_flushed_delete_keys, \(v_del_seq \|\| ':' \|\| v_del_ord\)\);/);

  // Step 2B skips only individual flushed keys so later D entries still run
  assert.match(
    deleteSection,
    /NOT \(\(COALESCE\(NULLIF\(btrim\(COALESCE\(d\.value ->> 'seq', ''\)\), ''\)::bigint, 0\) \|\| ':' \|\| d\.ord\) = ANY\(v_flushed_delete_keys\)\)/,
  );
});

test('Finding 2: introspectSchemaMetaFromDb casts attname::text and splitIdentList parses raw PG array literal strings', async () => {
  assert.deepEqual(splitIdentList('{shop_id,slot_pos}'), ['shop_id', 'slot_pos']);
  assert.deepEqual(splitIdentList('{"user_id", "date_key", "item_id"}'), ['user_id', 'date_key', 'item_id']);
  assert.deepEqual(splitIdentList('{}'), []);

  const seenQueries = [];
  const mockClient = {
    async query(sql) {
      seenQueries.push(sql);
      if (sql.includes('FROM pg_class cls') && sql.includes("cls.relkind = 'r'") && !sql.includes('pg_attribute') && !sql.includes('pg_constraint') && !sql.includes('pg_index')) {
        return { rows: [{ table_name: 'user_shops' }, { table_name: 'user_shop_staff' }] };
      }
      if (sql.includes('FROM pg_attribute a') && !sql.includes('pg_constraint') && !sql.includes('pg_index')) {
        return {
          rows: [
            { table_name: 'user_shops', column_name: 'shop_id', formatted_type: 'bigint', udt_name: 'int8', not_null: true, default_expr: null },
            { table_name: 'user_shop_staff', column_name: 'shop_id', formatted_type: 'bigint', udt_name: 'int8', not_null: true, default_expr: null },
            { table_name: 'user_shop_staff', column_name: 'slot_pos', formatted_type: 'smallint', udt_name: 'int2', not_null: true, default_expr: null },
          ],
        };
      }
      if (sql.includes("con.contype = 'p'")) {
        return {
          rows: [
            { table_name: 'user_shops', constraint_name: 'user_shops_pkey', pk_columns: '{shop_id}' },
            { table_name: 'user_shop_staff', constraint_name: 'user_shop_staff_pkey', pk_columns: '{shop_id,slot_pos}' },
          ],
        };
      }
      if (sql.includes("con.contype = 'f'")) {
        return {
          rows: [
            {
              table_name: 'user_shop_staff',
              constraint_name: 'user_shop_staff_shop_id_fkey',
              ref_table: 'user_shops',
              columns: '{shop_id}',
              ref_columns: '{shop_id}',
            },
          ],
        };
      }
      if (sql.includes("con.contype = 'u'") || sql.includes('FROM pg_index')) {
        return { rows: [] };
      }
      if (sql.includes("s.relkind = 'S'")) {
        return { rows: [] };
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
  };

  const meta = await introspectSchemaMetaFromDb(mockClient);
  const pkQuery = seenQueries.find((q) => q.includes("con.contype = 'p'"));
  const fkQuery = seenQueries.find((q) => q.includes("con.contype = 'f'"));
  assert.match(pkQuery, /ARRAY_AGG\(a\.attname::text ORDER BY k\.ord\)/);
  assert.match(fkQuery, /ARRAY_AGG\(a\.attname::text ORDER BY k\.ord\)/);
  assert.match(fkQuery, /ARRAY_AGG\(ref_a\.attname::text ORDER BY k\.ord\)/);

  const staff = meta.tableDetails.find((t) => t.tableName === 'user_shop_staff');
  assert.deepEqual(staff.pkColumns, ['shop_id', 'slot_pos']);
  assert.deepEqual(meta.fks[0].columns, ['shop_id']);
  assert.deepEqual(meta.fks[0].refColumns, ['shop_id']);
});

test('Finding 3: REVOKE/GRANT statements guard optional Supabase roles and revoke sequence from PUBLIC/anon/authenticated', () => {
  const sql = fs.readFileSync('output/supabase_full_backup.sql', 'utf8');
  const meta = parseSchemaMetaFromSql(sql);
  const built = buildSyncSchemaSql({ nodeName: 'tuf', tableMetaList: meta.tableDetails, sequences: meta.sequences });

  // Unconditional PUBLIC & postgres statements
  assert.match(built.ddlSql, /REVOKE ALL ON TABLE public\.sumi_sync_state FROM PUBLIC;/);
  assert.match(built.ddlSql, /REVOKE ALL ON TABLE public\.sumi_sync_log FROM PUBLIC;/);
  assert.match(built.ddlSql, /REVOKE ALL ON SEQUENCE public\.sumi_sync_log_seq_seq FROM PUBLIC;/);
  assert.match(built.ddlSql, /GRANT ALL PRIVILEGES ON TABLE public\.sumi_sync_state TO postgres;/);
  assert.match(built.ddlSql, /GRANT ALL PRIVILEGES ON TABLE public\.sumi_sync_log TO postgres;/);
  assert.match(built.ddlSql, /GRANT USAGE, SELECT, UPDATE ON SEQUENCE public\.sumi_sync_log_seq_seq TO postgres;/);

  // Guarded DO $$ blocks for anon, authenticated, and service_role in both ddlSql and functionsSql
  for (const role of ['anon', 'authenticated']) {
    assert.match(built.ddlSql, new RegExp(`IF EXISTS \\(SELECT 1 FROM pg_roles WHERE rolname = '${role}'\\)`, 'i'));
    assert.match(built.ddlSql, new RegExp(`REVOKE ALL ON SEQUENCE public\\.sumi_sync_log_seq_seq FROM ${role}`, 'i'));
    assert.match(built.functionsSql, new RegExp(`IF EXISTS \\(SELECT 1 FROM pg_roles WHERE rolname = '${role}'\\)`, 'i'));
    assert.match(built.functionsSql, new RegExp(`REVOKE ALL ON FUNCTION public\\.rpc_sumi_sync_apply\\(jsonb, jsonb, jsonb, boolean, text\\) FROM ${role}`, 'i'));
  }
  assert.match(built.ddlSql, /IF EXISTS \(SELECT 1 FROM pg_roles WHERE rolname = 'service_role'\)/i);
  assert.match(built.ddlSql, /GRANT USAGE, SELECT, UPDATE ON SEQUENCE public\.sumi_sync_log_seq_seq TO service_role/i);
  assert.match(built.functionsSql, /IF EXISTS \(SELECT 1 FROM pg_roles WHERE rolname = 'service_role'\)/i);
  assert.match(built.functionsSql, /GRANT EXECUTE ON FUNCTION public\.fn_sumi_capture_sync_change\(\) TO service_role/i);

  // No unguarded multi-role REVOKE/GRANT referencing anon, authenticated, or service_role
  assert.ok(!/FROM PUBLIC,\s*anon/i.test(built.ddlSql));
  assert.ok(!/FROM PUBLIC,\s*anon/i.test(built.functionsSql));
  assert.ok(!/TO postgres,\s*service_role/i.test(built.ddlSql));
  assert.ok(!/TO postgres,\s*service_role/i.test(built.functionsSql));
});

test('Final Review Critical #1 (SQL): p_record_log, sumi.sync_origin override, and old overload drops prevent PGRST203 & TUF->SUPA log loss', () => {
  const sql = fs.readFileSync('output/supabase_full_backup.sql', 'utf8');
  const meta = parseSchemaMetaFromSql(sql);
  const built = buildSyncSchemaSql({ nodeName: 'supa', tableMetaList: meta.tableDetails, sequences: meta.sequences });

  // fn_sumi_capture_sync_change prefers sumi.sync_origin GUC before TG_ARGV[1]
  const triggerFnSection = built.functionsSql.split('CREATE OR REPLACE FUNCTION public.fn_sumi_capture_sync_change()')[1].split('DROP FUNCTION IF EXISTS')[0];
  const gucIdx = triggerFnSection.indexOf("current_setting('sumi.sync_origin', true)");
  const argvIdx = triggerFnSection.indexOf('TG_ARGV[1]');
  assert.ok(gucIdx !== -1, 'Expected sumi.sync_origin lookup in fn_sumi_capture_sync_change');
  assert.ok(argvIdx !== -1 && gucIdx < argvIdx, 'Expected sumi.sync_origin to be checked before TG_ARGV[1]');

  // Drops BOTH legacy 2-arg and 3-arg signatures to prevent PostgREST PGRST203 ambiguity
  assert.match(built.functionsSql, /DROP FUNCTION IF EXISTS public\.rpc_sumi_sync_apply\(jsonb, jsonb\);/i);
  assert.match(built.functionsSql, /DROP FUNCTION IF EXISTS public\.rpc_sumi_sync_apply\(jsonb, jsonb, jsonb\);/i);

  // Keeps sumi.sync_applying = '1' during STEP 1, 2A, and 2B so explicit p_record_log preserves origin_seq & created_at without double trigger logging
  const preStep2 = built.functionsSql.split('-- STEP 1: REVERT')[1].split('-- STEP 2A: UPSERT')[0];
  assert.match(preStep2, /set_config\('sumi\.sync_origin',\s*COALESCE\(NULLIF\(btrim\(COALESCE\(p_origin_node, ''\)\), ''\), ''\),\s*true\)/i);
  assert.match(preStep2, /set_config\('sumi\.sync_applying',\s*'1',\s*true\)/i);
  assert.match(built.functionsSql, /INSERT INTO public\.sumi_sync_log\s*\(table_name,\s*op,\s*pk_json,\s*row_json,\s*origin_node,\s*origin_seq,\s*created_at\)/i);

  const postStep3 = built.functionsSql.split('-- STEP 3: SEQUENCES')[1];
  assert.match(postStep3, /set_config\('sumi\.sync_applying',\s*'0',\s*true\)/i);
  assert.match(postStep3, /set_config\('sumi\.sync_origin',\s*'',\s*true\)/i);
});

test('Final Review Important #2: supa PG candidates clean whitespace env vars and support SUPABASE_POOLER_PG_URL', () => {
  const poolerOnly = resolveTargetPgCandidates('supa', {
    env: {
      SUPABASE_DIRECT_PG_URL: '   ',
      DATABASE_URL: '   ',
      SUPABASE_POOLER_PG_URL: '  postgresql://postgres.ref:pw@aws-1-ap-southeast-2.pooler.supabase.com:6543/postgres  ',
      SUPABASE_DB_PASSWORD: '   ',
      SUPABASE_PROJECT_REF: '   ',
    },
  });
  assert.equal(poolerOnly.length, 1);
  assert.equal(poolerOnly[0].connectionString, 'postgresql://postgres.ref:pw@aws-1-ap-southeast-2.pooler.supabase.com:6543/postgres');
  assert.deepEqual(poolerOnly[0].ssl, { rejectUnauthorized: false });

  const trimmedCreds = resolveTargetPgCandidates('supa', {
    env: {
      SUPABASE_PROJECT_REF: '  projxyz  ',
      SUPABASE_DB_PASSWORD: '  p@ss  ',
    },
  });
  assert.equal(trimmedCreds.length, 2);
  assert.match(trimmedCreds[0].connectionString, /postgres\.projxyz:p%40ss@/);

  // Windows case-insensitive isCli check
  const scriptPath = path.resolve('scripts/migrate_v2_2_sync_triggers.mjs');
  const cliTargetPath = process.platform === 'win32' ? scriptPath.toLowerCase() : scriptPath;
  const stdout = execFileSync(process.execPath, [cliTargetPath, '--target', 'tuf', '--dry-run'], {
    encoding: 'utf8',
    timeout: 15_000,
  });
  assert.match(stdout, /\[migrate_v2_2_sync_triggers\] OK:/);
  assert.match(stdout, /"mode":\s*"dry-run"/);
});

test('Task 2: 59-table unique & partial-unique introspection, ddlSql drops uq_explorer_active_user + adds origin_seq, 3-stage unique_violation recovery, and log preservation', async () => {
  const sql = fs.readFileSync('output/supabase_full_backup.sql', 'utf8');
  const meta = parseSchemaMetaFromSql(sql);
  const byName = new Map(meta.tableDetails.map((t) => [t.tableName, t]));

  // Secondary unique constraints parsed across all unique tables
  assert.ok(byName.get('user_shop_staff').uniqueConstraints.some((u) => u.columns.join(',') === 'pet_id'));
  assert.equal(byName.get('user_shops').uniqueConstraints.length, 2);
  assert.ok(byName.get('user_domains').uniqueConstraints.some((u) => u.columns.join(',') === 'user_id,entity_kind,entity_id'));

  // Partial unique indexes parsed cleanly & duplicate uq_explorer_active_user excluded
  const expIdxs = byName.get('explorer_expeditions').partialUniqueIndexes;
  assert.equal(expIdxs.length, 1);
  assert.equal(expIdxs[0].indexName, 'uq_explorer_active_per_user');
  assert.deepEqual(expIdxs[0].columns, ['user_id']);
  assert.match(expIdxs[0].predicate, /status.*active/i);

  assert.equal(byName.get('user_domains').partialUniqueIndexes.length, 2);
  assert.equal(byName.get('user_pet_items').partialUniqueIndexes.length, 2);
  assert.equal(byName.get('user_pets').partialUniqueIndexes.length, 1);
  assert.equal(byName.get('user_roles').partialUniqueIndexes.length, 1);

  // Inline & table-level UNIQUE in CREATE TABLE
  const inlineMeta = parseSchemaMetaFromSql(`
    CREATE TABLE public.custom_pairs (
      id bigint PRIMARY KEY,
      code text NOT NULL UNIQUE,
      user_id text NOT NULL,
      slot int NOT NULL,
      CONSTRAINT uq_custom_slot UNIQUE (user_id, slot)
    );
    CREATE UNIQUE INDEX uq_custom_active ON public.custom_pairs (user_id) WHERE (slot > 0);
  `);
  const custom = inlineMeta.tableDetails[0];
  assert.equal(custom.uniqueConstraints.length, 2);
  assert.equal(custom.partialUniqueIndexes.length, 1);

  // introspectSchemaMetaFromDb collects contype = 'u' and pg_index partial unique indexes
  const dbMeta = await introspectSchemaMetaFromDb({
    async query(q) {
      if (q.includes('FROM pg_class cls') && q.includes("cls.relkind = 'r'") && !q.includes('pg_attribute') && !q.includes('pg_constraint') && !q.includes('pg_index')) {
        return { rows: [{ table_name: 'user_roles' }] };
      }
      if (q.includes('FROM pg_attribute a') && !q.includes('pg_constraint') && !q.includes('pg_index')) {
        return {
          rows: [
            { table_name: 'user_roles', column_name: 'id', formatted_type: 'bigint', udt_name: 'int8', not_null: true, default_expr: null },
            { table_name: 'user_roles', column_name: 'user_id', formatted_type: 'text', udt_name: 'text', not_null: true, default_expr: null },
            { table_name: 'user_roles', column_name: 'equipped_slot', formatted_type: 'integer', udt_name: 'int4', not_null: false, default_expr: null },
            { table_name: 'user_roles', column_name: 'is_equipped', formatted_type: 'boolean', udt_name: 'bool', not_null: false, default_expr: null },
          ],
        };
      }
      if (q.includes("con.contype = 'p'")) {
        return { rows: [{ table_name: 'user_roles', constraint_name: 'user_roles_pkey', pk_columns: ['id'] }] };
      }
      if (q.includes("con.contype = 'f'")) {
        return { rows: [] };
      }
      if (q.includes("con.contype = 'u'")) {
        return { rows: [{ table_name: 'user_roles', constraint_name: 'uq_role_pair', columns: ['user_id', 'equipped_slot'] }] };
      }
      if (q.includes('FROM pg_index')) {
        return {
          rows: [
            {
              table_name: 'user_roles',
              index_name: 'idx_user_equipped_slot',
              columns: ['user_id', 'equipped_slot'],
              predicate: '(equipped_slot IS NOT NULL)',
            },
          ],
        };
      }
      if (q.includes("s.relkind = 'S'")) {
        return { rows: [] };
      }
      throw new Error(`Unexpected query: ${q}`);
    },
  });
  assert.equal(dbMeta.tableDetails[0].uniqueConstraints.length, 1);
  assert.equal(dbMeta.tableDetails[0].partialUniqueIndexes.length, 1);
  assert.equal(dbMeta.tableDetails[0].partialUniqueIndexes[0].indexName, 'idx_user_equipped_slot');

  // Build full SQL from 59 tables and verify DDL + rpc_sumi_sync_apply + rpc_sumi_sync_pull
  const built = buildSyncSchemaSql({ nodeName: 'legacy', tableMetaList: meta.tableDetails, sequences: meta.sequences });

  assert.match(built.ddlSql, /DROP INDEX IF EXISTS public\.uq_explorer_active_user;/i);
  assert.match(built.ddlSql, /origin_seq BIGINT/i);
  assert.match(built.ddlSql, /ALTER TABLE public\.sumi_sync_log ADD COLUMN IF NOT EXISTS origin_seq BIGINT;/i);
  assert.match(built.ddlSql, /CREATE INDEX IF NOT EXISTS idx_sumi_sync_log_origin_seq ON public\.sumi_sync_log \(origin_node, origin_seq\);/i);

  assert.match(built.functionsSql, /v_applied_upsert_ords integer\[\] := ARRAY\[\]::integer\[\];/i);
  assert.match(built.functionsSql, /v_item_ord::integer = ANY\(v_applied_upsert_ords\)/i);

  // explorer_expeditions has partialUniqueIndexes but NO uniqueConstraints -> MUST still have EXCEPTION WHEN unique_violation WITHOUT v_has_table_deletes gate!
  const upsertSection = built.functionsSql.split('-- STEP 2A: UPSERT')[1].split('-- STEP 2B: DELETE')[0];
  const expBlock = upsertSection.split("IF 'explorer_expeditions' = ANY(v_upsert_tables) THEN")[1].split('END IF;\n    IF ')[0];
  assert.ok(!expBlock.includes('IF v_has_table_deletes THEN'), 'explorer_expeditions must not gate unique_violation on v_has_table_deletes');
  assert.match(expBlock, /EXCEPTION WHEN unique_violation THEN/);
  assert.match(expBlock, /UPDATE public\."explorer_expeditions"\s+SET "status" = 'claimed'/i);

  const domainsBlock = upsertSection.split("IF 'user_domains' = ANY(v_upsert_tables) THEN")[1].split('END IF;\n    IF ')[0];
  assert.match(domainsBlock, /UPDATE public\."user_domains"\s+SET "is_equipped" = false/i);
  assert.match(domainsBlock, /DELETE FROM public\."user_domains"/i);

  const rolesBlock = upsertSection.split("IF 'user_roles' = ANY(v_upsert_tables) THEN")[1].split('END IF;\n    IF ')[0];
  assert.match(rolesBlock, /UPDATE public\."user_roles"\s+SET "equipped_slot" = NULL/i);

  // STEP 2B delete also logs when p_record_log = true
  const deleteSection = built.functionsSql.split('-- STEP 2B: DELETE')[1].split('-- STEP 3: SEQUENCES')[0];
  assert.match(deleteSection, /IF COALESCE\(p_record_log, false\) THEN/i);
  assert.match(deleteSection, /INSERT INTO public\.sumi_sync_log\s*\(table_name,\s*op,\s*pk_json,\s*row_json,\s*origin_node,\s*origin_seq,\s*created_at\)/i);

  // rpc_sumi_sync_pull includes origin_node and origin_seq
  const pullSection = built.functionsSql.split('CREATE OR REPLACE FUNCTION public.rpc_sumi_sync_pull')[1];
  assert.match(pullSection, /'origin_node',\s*s\.origin_node/i);
  assert.match(pullSection, /'origin_seq',\s*s\.origin_seq/i);

  // Minor #3: every ->> 'seq' cast in rpc_sumi_sync_apply uses NULLIF(btrim(COALESCE(...)), '')::bigint
  const applySection = built.functionsSql.split('CREATE OR REPLACE FUNCTION public.rpc_sumi_sync_apply')[1].split('CREATE OR REPLACE FUNCTION public.rpc_sumi_sync_pull')[0];
  const unguardedSeqCasts = applySection.match(/\([^)]*->>\s*'seq'\)::bigint/g) || [];
  assert.deepEqual(unguardedSeqCasts, []);
  assert.ok((applySection.match(/NULLIF\(btrim\(COALESCE\([^)]*->>\s*'seq',\s*''\)\),\s*''\)::bigint/g) || []).length >= 8);
});

test('buildSyncSchemaSql handles bare boolean partial-index predicates without false positives', () => {
  const meta = parseSchemaMetaFromSql(`
    CREATE TABLE public.bare_bool_test (
      id bigint PRIMARY KEY,
      user_id text NOT NULL,
      is_equipped boolean NOT NULL DEFAULT false,
      is_active boolean NOT NULL DEFAULT false,
      is_custom_flag boolean NOT NULL DEFAULT false
    );
    CREATE UNIQUE INDEX uq_bare_equipped ON public.bare_bool_test (user_id) WHERE (is_equipped);
    CREATE UNIQUE INDEX uq_bare_active ON public.bare_bool_test (user_id) WHERE is_active;
    CREATE UNIQUE INDEX uq_bare_custom ON public.bare_bool_test (user_id) WHERE (is_custom_flag AND user_id <> '');
  `);

  const built = buildSyncSchemaSql({
    nodeName: 'legacy',
    tableMetaList: meta.tableDetails,
    sequences: meta.sequences,
  });

  const applySection = built.functionsSql.split('-- STEP 2A: UPSERT')[1].split('-- STEP 2B: DELETE')[0];
  assert.match(applySection, /SET "is_equipped" = false\s+WHERE \(\(is_equipped\)\)/i);
  assert.match(applySection, /SET "is_active" = false\s+WHERE \(is_active\)/i);
  assert.match(applySection, /SET "is_custom_flag" = false\s+WHERE \(\(is_custom_flag AND user_id <> ''\)\)/i);

  const negMeta = parseSchemaMetaFromSql(`
    CREATE TABLE public.neg_bool_test (
      id bigint PRIMARY KEY,
      user_id text NOT NULL,
      is_equipped boolean NOT NULL DEFAULT false
    );
    CREATE UNIQUE INDEX uq_neg_equipped ON public.neg_bool_test (user_id) WHERE (is_equipped = false);
    CREATE UNIQUE INDEX uq_not_equipped ON public.neg_bool_test (user_id) WHERE (NOT is_equipped);
  `);
  const negBuilt = buildSyncSchemaSql({
    nodeName: 'legacy',
    tableMetaList: negMeta.tableDetails,
    sequences: negMeta.sequences,
  });
  const negUpsert = negBuilt.functionsSql.split('-- STEP 2A: UPSERT')[1].split('-- STEP 2B: DELETE')[0];
  assert.ok(!negUpsert.includes('SET "is_equipped" = false'), 'negative boolean predicates must not generate SET is_equipped = false');
});

test('B-C2, B-I6, B-M2, B-M3, B-M6: safe vacating pre-apply SQL, standalone unique index introspection, guarded casts, $sumi_sync_fn$, and Stage 3 user_pet_items/user_pets', async () => {
  const sql = fs.readFileSync('output/supabase_full_backup.sql', 'utf8');
  const meta = parseSchemaMetaFromSql(sql);
  const built = buildSyncSchemaSql({ nodeName: 'legacy', tableMetaList: meta.tableDetails, sequences: meta.sequences });

  // 1. B-M3: $sumi_sync_fn$ delimiter across all functions (no $function$) & no v_has_table_deletes on non-unique tables
  assert.ok(!built.functionsSql.includes('$function$'), 'must replace $function$ with $sumi_sync_fn$');
  assert.ok((built.functionsSql.match(/\$sumi_sync_fn\$/g) || []).length >= 6);
  const upsertSection = built.functionsSql.split('-- STEP 2A: UPSERT')[1].split('-- STEP 2B: DELETE')[0];
  const usersBlock = upsertSection.split("IF 'users' = ANY(v_upsert_tables) THEN")[1].split('END IF;\n    IF ')[0];
  assert.ok(!usersBlock.includes('guardedLoopLines') && !usersBlock.includes('v_has_table_deletes') && !usersBlock.includes('EXCEPTION WHEN unique_violation'));

  // 2. B-M2: guarded boolean & timestamptz casts (no raw unguarded (v_row ->> ...)::boolean or (v_seq_raw ->> ...)::boolean or NULLIF(...)::timestamptz)
  const applySection = built.functionsSql.split('CREATE OR REPLACE FUNCTION public.rpc_sumi_sync_apply')[1].split('CREATE OR REPLACE FUNCTION public.rpc_sumi_sync_pull')[0];
  assert.equal((applySection.match(/\(v_row\s*->>\s*'[^']+'\)::boolean/g) || []).length, 0);
  assert.equal((applySection.match(/\(v_seq_raw\s*->>\s*'is_called'\)::boolean/g) || []).length, 0);
  assert.match(applySection, /NULLIF\(btrim\(COALESCE\(v_seq_raw ->> 'is_called', ''\)\), ''\)::boolean/);
  assert.match(applySection, /NULLIF\(btrim\(COALESCE\(v_item ->> 'created_at', ''\)\), ''\)::timestamptz/);

  // 3. B-C2: buildPreApplyUpdatesSql excludes same-PK, excludes intervening un-applied I/U/D, and restricts to vacating updates
  const domainsBlock = upsertSection.split("IF 'user_domains' = ANY(v_upsert_tables) THEN")[1].split('END IF;\n    IF ')[0];
  assert.match(domainsBlock, /COALESCE\(u\.value -> 'pk_json', u\.value -> 'pk', '\{\}'::jsonb\) IS DISTINCT FROM v_pk/);
  assert.match(domainsBlock, /NOT EXISTS\s*\(\s*SELECT 1 FROM jsonb_array_elements\(v_changes\) WITH ORDINALITY AS mid/i);
  assert.match(domainsBlock, /upper\(btrim\(COALESCE\(mid\.value ->> 'op', ''\)\)\) IN \('I', 'U', 'D'\)/i);
  assert.match(domainsBlock, /'is_equipped'.*IS FALSE/i);

  const staffBlock = upsertSection.split("IF 'user_shop_staff' = ANY(v_upsert_tables) THEN")[1].split('END IF;\n    IF ')[0];
  assert.match(staffBlock, /'pet_id'.*IS DISTINCT FROM/i);

  // 4. B-M6: Stage 3 neutralization for user_pet_items (idx_unique_mythic_owner + uq_user_pet_items_unique_item) and user_pets (uq_user_pets_unique_global)
  const petItemsBlock = upsertSection.split("IF 'user_pet_items' = ANY(v_upsert_tables) THEN")[1].split('END IF;\n    IF ')[0];
  assert.match(petItemsBlock, /DELETE FROM public\."user_pet_items"[\s\S]*weapon_mythic_1/);
  assert.match(petItemsBlock, /DELETE FROM public\."user_pet_items"[\s\S]*is_unique = true/);

  const petsBlock = upsertSection.split("IF 'user_pets' = ANY(v_upsert_tables) THEN")[1].split('END IF;\n    IF ')[0];
  assert.match(petsBlock, /DELETE FROM public\."user_pets"[\s\S]*is_unique = true/);

  // 5. B-I6: standalone non-partial CREATE UNIQUE INDEX captured in both parseSchemaMetaFromSql and introspectSchemaMetaFromDb
  const standaloneMeta = parseSchemaMetaFromSql(`
    CREATE TABLE public.stand_idx_test (
      id bigint PRIMARY KEY,
      email text NOT NULL,
      org_id text NOT NULL,
      slug text NOT NULL
    );
    CREATE UNIQUE INDEX uq_stand_email ON public.stand_idx_test (email);
    CREATE UNIQUE INDEX uq_stand_org_slug ON public.stand_idx_test (org_id, slug DESC);
    CREATE UNIQUE INDEX uq_stand_partial ON public.stand_idx_test (org_id) WHERE (slug <> '');
  `);
  const standTbl = standaloneMeta.tableDetails[0];
  assert.deepEqual(
    standTbl.uniqueConstraints.map((u) => ({ name: u.constraintName, cols: u.columns })),
    [
      { name: 'uq_stand_email', cols: ['email'] },
      { name: 'uq_stand_org_slug', cols: ['org_id', 'slug'] },
    ],
  );
  assert.equal(standTbl.partialUniqueIndexes.length, 1);
  assert.equal(standTbl.partialUniqueIndexes[0].indexName, 'uq_stand_partial');

  let capturedIdxQuery = '';
  const dbStandaloneMeta = await introspectSchemaMetaFromDb({
    async query(q) {
      if (q.includes('FROM pg_class cls') && q.includes("cls.relkind = 'r'") && !q.includes('pg_attribute') && !q.includes('pg_constraint') && !q.includes('pg_index')) {
        return { rows: [{ table_name: 'stand_idx_test' }] };
      }
      if (q.includes('FROM pg_attribute a') && !q.includes('pg_constraint') && !q.includes('pg_index')) {
        return {
          rows: [
            { table_name: 'stand_idx_test', column_name: 'id', formatted_type: 'bigint', udt_name: 'int8', not_null: true, default_expr: null },
            { table_name: 'stand_idx_test', column_name: 'email', formatted_type: 'text', udt_name: 'text', not_null: true, default_expr: null },
          ],
        };
      }
      if (q.includes("con.contype = 'p'")) {
        return { rows: [{ table_name: 'stand_idx_test', constraint_name: 'stand_idx_test_pkey', pk_columns: ['id'] }] };
      }
      if (q.includes("con.contype = 'f'") || q.includes("con.contype = 'u'") || q.includes("s.relkind = 'S'")) {
        return { rows: [] };
      }
      if (q.includes('FROM pg_index')) {
        capturedIdxQuery = q;
        return {
          rows: [
            { table_name: 'stand_idx_test', index_name: 'uq_stand_email', columns: ['email'], predicate: null },
            { table_name: 'stand_idx_test', index_name: 'uq_stand_partial', columns: ['email'], predicate: "(email <> '')" },
          ],
        };
      }
      throw new Error(`Unexpected query: ${q}`);
    },
  });
  assert.match(capturedIdxQuery, /LEFT JOIN pg_constraint con ON con\.conindid = ix\.indexrelid/i);
  assert.match(capturedIdxQuery, /con\.oid IS NULL/i);
  assert.match(capturedIdxQuery, /k\.ord <= ix\.indnkeyatts/i);
  assert.equal(dbStandaloneMeta.tableDetails[0].uniqueConstraints.length, 1);
  assert.equal(dbStandaloneMeta.tableDetails[0].uniqueConstraints[0].constraintName, 'uq_stand_email');
  assert.equal(dbStandaloneMeta.tableDetails[0].partialUniqueIndexes.length, 1);
  assert.equal(dbStandaloneMeta.tableDetails[0].partialUniqueIndexes[0].indexName, 'uq_stand_partial');
});
