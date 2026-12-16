import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import {
  SEPAY_QR_TABLES,
  buildSepayQrMigrationStatements,
  parseCliArgs,
  runMigration as runSepayQrMigration,
} from '../../scripts/migrate_sepay_qr.mjs';
import {
  SEPAY_QR_SYNC_TABLES,
  SEPAY_QR_SUPPLEMENTAL_SQL,
  parseSchemaMetaFromSql,
  buildSyncSchemaSql,
  runMigration as runSyncTriggersMigration,
} from '../../scripts/migrate_v2_2_sync_triggers.mjs';

test('SEPAY_QR_TABLES defines exact frozen deterministic PKs for 3-node sync', () => {
  assert.equal(Object.isFrozen(SEPAY_QR_TABLES), true);
  assert.deepEqual(SEPAY_QR_TABLES, [
    { tableName: 'sepay_qr_orders', pkColumn: 'order_code' },
    { tableName: 'sepay_webhook_events', pkColumn: 'sepay_tx_id' },
    { tableName: 'sepay_discord_outbox', pkColumn: 'job_id' },
  ]);
  for (const entry of SEPAY_QR_TABLES) {
    assert.equal(Object.isFrozen(entry), true);
  }
});

test('buildSepayQrMigrationStatements emits idempotent DDL for all 3 tables, constraints, 5 indexes, RLS + restricted role grants, and sync triggers', () => {
  const statements = buildSepayQrMigrationStatements('tuf');
  assert.ok(Array.isArray(statements));
  assert.equal(statements.length, 16);

  const fullSql = statements.join('\n\n');

  // 1. public.sepay_qr_orders DDL & exact columns/constraints
  assert.match(fullSql, /CREATE TABLE IF NOT EXISTS public\.sepay_qr_orders\s*\(/i);
  const ordersSql = statements.find((s) => /CREATE TABLE IF NOT EXISTS public\.sepay_qr_orders\b/i.test(s));
  assert.ok(ordersSql, 'Missing sepay_qr_orders CREATE TABLE statement');
  for (const pattern of [
    /\border_code\s+TEXT\s+PRIMARY\s+KEY\b/i,
    /\bguild_id\s+TEXT\s+NOT\s+NULL\b/i,
    /\bchannel_id\s+TEXT\s+NOT\s+NULL\b/i,
    /\bmessage_id\s+TEXT\b/i,
    /\bstaff_id\s+TEXT\s+NOT\s+NULL\b/i,
    /\bstaff_name\s+TEXT\b/i,
    /\bnote\s+TEXT\b/i,
    /\bbank_code\s+TEXT\s+NOT\s+NULL\b/i,
    /\baccount_number\s+TEXT\s+NOT\s+NULL\b/i,
    /\baccount_name\s+TEXT\s+NOT\s+NULL\b/i,
    /\bexpected_amount\s+BIGINT\s+NOT\s+NULL\s+CHECK\s*\(\s*expected_amount\s*>\s*0\s*\)/i,
    /\bstatus\s+TEXT\s+NOT\s+NULL\s+DEFAULT\s+'pending'\s+CHECK\s*\(\s*status\s+IN\s*\(\s*'pending'\s*,\s*'paid'\s*,\s*'expired'\s*,\s*'paid_late'\s*,\s*'amount_mismatch'\s*\)\s*\)/i,
    /\bqr_url\s+TEXT\s+NOT\s+NULL\b/i,
    /\bexpires_at\s+TIMESTAMPTZ\s+NOT\s+NULL\b/i,
    /\bpaid_at\s+TIMESTAMPTZ\b/i,
    /\bpaid_amount\s+BIGINT\b/i,
    /\bsepay_tx_id\s+TEXT\b/i,
    /\breference_code\s+TEXT\b/i,
    /\bmetadata\s+JSONB\s+NOT\s+NULL\s+DEFAULT\s+'\{\}'::jsonb\b/i,
    /\bcreated_at\s+TIMESTAMPTZ\s+NOT\s+NULL\s+DEFAULT\s+NOW\(\)/i,
    /\bupdated_at\s+TIMESTAMPTZ\s+NOT\s+NULL\s+DEFAULT\s+NOW\(\)/i,
  ]) {
    assert.match(ordersSql, pattern);
  }

  // 2. public.sepay_webhook_events DDL & exact columns/constraints
  const eventsSql = statements.find((s) => /CREATE TABLE IF NOT EXISTS public\.sepay_webhook_events\b/i.test(s));
  assert.ok(eventsSql, 'Missing sepay_webhook_events CREATE TABLE statement');
  for (const pattern of [
    /\bsepay_tx_id\s+TEXT\s+PRIMARY\s+KEY\b/i,
    /\border_code\s+TEXT\b/i,
    /\bgateway\s+TEXT\b/i,
    /\baccount_last4\s+TEXT\b/i,
    /\btransfer_type\s+TEXT\b/i,
    /\btransfer_amount\s+BIGINT\b/i,
    /\breference_code\s+TEXT\b/i,
    /\btransaction_date_utc\s+TIMESTAMPTZ\b/i,
    /\bverdict_success\s+BOOLEAN\s+NOT\s+NULL\b/i,
    /\boutcome\s+TEXT\s+NOT\s+NULL\b/i,
    /\braw_payload\s+JSONB\s+NOT\s+NULL\s+DEFAULT\s+'\{\}'::jsonb\b/i,
    /\bcreated_at\s+TIMESTAMPTZ\s+NOT\s+NULL\s+DEFAULT\s+NOW\(\)/i,
  ]) {
    assert.match(eventsSql, pattern);
  }

  // 3. public.sepay_discord_outbox DDL & exact columns/constraints
  const outboxSql = statements.find((s) => /CREATE TABLE IF NOT EXISTS public\.sepay_discord_outbox\b/i.test(s));
  assert.ok(outboxSql, 'Missing sepay_discord_outbox CREATE TABLE statement');
  for (const pattern of [
    /\bjob_id\s+TEXT\s+PRIMARY\s+KEY\b/i,
    /\border_code\s+TEXT\s+NOT\s+NULL\b/i,
    /\bevent_type\s+TEXT\s+NOT\s+NULL\s+CHECK\s*\(\s*event_type\s+IN\s*\(\s*'paid'\s*,\s*'amount_mismatch'\s*,\s*'paid_late'\s*,\s*'expired'\s*,\s*'duplicate_payment'\s*\)\s*\)/i,
    /\bchannel_id\s+TEXT\s+NOT\s+NULL\b/i,
    /\bmessage_id\s+TEXT\b/i,
    /\baccounting_channel_id\s+TEXT\s+NOT\s+NULL\b/i,
    /\bedit_payload\s+JSONB\b/i,
    /\bchannel_notice_payload\s+JSONB\b/i,
    /\baccounting_payload\s+JSONB\b/i,
    /\bstatus\s+TEXT\s+NOT\s+NULL\s+DEFAULT\s+'pending'\s+CHECK\s*\(\s*status\s+IN\s*\(\s*'pending'\s*,\s*'claimed'\s*,\s*'done'\s*,\s*'failed'\s*\)\s*\)/i,
    /\battempts\s+INTEGER\s+NOT\s+NULL\s+DEFAULT\s+0\s+CHECK\s*\(\s*attempts\s*>=\s*0\s*\)/i,
    /\blast_error\s+TEXT\b/i,
    /\bnext_retry_at\s+TIMESTAMPTZ\s+NOT\s+NULL\s+DEFAULT\s+NOW\(\)/i,
    /\bcreated_at\s+TIMESTAMPTZ\s+NOT\s+NULL\s+DEFAULT\s+NOW\(\)/i,
    /\bupdated_at\s+TIMESTAMPTZ\s+NOT\s+NULL\s+DEFAULT\s+NOW\(\)/i,
  ]) {
    assert.match(outboxSql, pattern);
  }

  // 4. All 5 performance indexes
  for (const idxPattern of [
    /CREATE INDEX IF NOT EXISTS idx_sepay_qr_orders_status_expires\s+ON public\.sepay_qr_orders\s*\(\s*status\s*,\s*expires_at\s*\)/i,
    /CREATE INDEX IF NOT EXISTS idx_sepay_qr_orders_channel_created\s+ON public\.sepay_qr_orders\s*\(\s*channel_id\s*,\s*created_at DESC\s*\)/i,
    /CREATE INDEX IF NOT EXISTS idx_sepay_webhook_events_order_code\s+ON public\.sepay_webhook_events\s*\(\s*order_code\s*,\s*created_at DESC\s*\)/i,
    /CREATE INDEX IF NOT EXISTS idx_sepay_discord_outbox_status_retry\s+ON public\.sepay_discord_outbox\s*\(\s*status\s*,\s*next_retry_at\s*\)/i,
    /CREATE INDEX IF NOT EXISTS idx_sepay_discord_outbox_order_code\s+ON public\.sepay_discord_outbox\s*\(\s*order_code\s*,\s*created_at DESC\s*\)/i,
  ]) {
    assert.match(fullSql, idxPattern);
  }

  // 5. RLS enabled on all 3 tables + REVOKE PUBLIC/anon/authenticated + GRANT postgres/service_role ONLY
  for (const { tableName } of SEPAY_QR_TABLES) {
    assert.match(
      fullSql,
      new RegExp(`ALTER TABLE public\\.${tableName} ENABLE ROW LEVEL SECURITY;`, 'i'),
      `Missing RLS enablement for ${tableName}`,
    );
  }
  assert.match(
    fullSql,
    /REVOKE ALL ON TABLE public\.sepay_qr_orders,\s*public\.sepay_webhook_events,\s*public\.sepay_discord_outbox FROM PUBLIC;/i,
  );
  const roleBlockSql = statements.find(
    (s) => /SELECT 1 FROM pg_roles WHERE rolname = 'anon'/i.test(s),
  );
  assert.ok(roleBlockSql, 'Missing guarded pg_roles privilege block');
  assert.match(
    roleBlockSql,
    /IF EXISTS \(SELECT 1 FROM pg_roles WHERE rolname = 'anon'\)[\s\S]*?REVOKE ALL ON TABLE public\.sepay_qr_orders,\s*public\.sepay_webhook_events,\s*public\.sepay_discord_outbox FROM anon/i,
  );
  assert.match(
    roleBlockSql,
    /IF EXISTS \(SELECT 1 FROM pg_roles WHERE rolname = 'authenticated'\)[\s\S]*?REVOKE ALL ON TABLE public\.sepay_qr_orders,\s*public\.sepay_webhook_events,\s*public\.sepay_discord_outbox FROM authenticated/i,
  );
  assert.match(
    roleBlockSql,
    /IF EXISTS \(SELECT 1 FROM pg_roles WHERE rolname = 'postgres'\)[\s\S]*?GRANT ALL ON TABLE public\.sepay_qr_orders,\s*public\.sepay_webhook_events,\s*public\.sepay_discord_outbox TO postgres/i,
  );
  assert.match(
    roleBlockSql,
    /IF EXISTS \(SELECT 1 FROM pg_roles WHERE rolname = 'service_role'\)[\s\S]*?GRANT ALL ON TABLE public\.sepay_qr_orders,\s*public\.sepay_webhook_events,\s*public\.sepay_discord_outbox TO service_role/i,
  );
  assert.equal(/GRANT\s+ALL[\s\S]*?TO\s+(?:anon|authenticated)\b/i.test(fullSql), false, 'Must NEVER grant table privileges to anon or authenticated');
  assert.equal(/ALTER\s+DEFAULT\s+PRIVILEGES[\s\S]*?TO\s+(?:anon|authenticated)\b/i.test(fullSql), false, 'Must NEVER alter default privileges for anon or authenticated');
  assert.equal(/ALTER\s+DEFAULT\s+PRIVILEGES/i.test(fullSql), false, 'Must NOT emit ALTER DEFAULT PRIVILEGES in SePay migration');

  // 6. Sync triggers trg_sumi_sync_capture on all 3 tables guarded by fn_sumi_capture_sync_change()
  for (const { tableName, pkColumn } of SEPAY_QR_TABLES) {
    const trigSql = statements.find(
      (s) => s.includes(`public.${tableName}`) && /trg_sumi_sync_capture/i.test(s),
    );
    assert.ok(trigSql, `Missing trg_sumi_sync_capture statement for ${tableName}`);
    assert.match(trigSql, /to_regprocedure\('public\.fn_sumi_capture_sync_change\(\)'\) IS NOT NULL/i);
    assert.match(trigSql, new RegExp(`to_regclass\\('public\\.${tableName}'\\) IS NOT NULL`, 'i'));
    assert.match(trigSql, new RegExp(`DROP TRIGGER IF EXISTS "trg_sumi_sync_capture" ON public\\."${tableName}";`, 'i'));
    assert.match(
      trigSql,
      new RegExp(
        `CREATE TRIGGER "trg_sumi_sync_capture"[\\s\\S]*?AFTER INSERT OR UPDATE OR DELETE ON public\\."${tableName}"[\\s\\S]*?FOR EACH ROW[\\s\\S]*?EXECUTE FUNCTION public\\.fn_sumi_capture_sync_change\\('${pkColumn}', 'tuf'\\);`,
        'i',
      ),
    );
  }

  // Node name sanitization and propagation
  const legacySql = buildSepayQrMigrationStatements('LEGACY!@#').join('\n');
  assert.match(legacySql, /fn_sumi_capture_sync_change\('order_code', 'legacy'\)/);
  assert.match(legacySql, /fn_sumi_capture_sync_change\('sepay_tx_id', 'legacy'\)/);
  assert.match(legacySql, /fn_sumi_capture_sync_change\('job_id', 'legacy'\)/);
});

test('migrate_sepay_qr CLI parses flags, defaults to dry-run, rejects invalid targets, and exits 0 on --dry-run without touching DBs', async () => {
  assert.deepEqual(parseCliArgs([]), {
    target: 'tuf',
    apply: false,
    dryRun: true,
    pgUrl: null,
  });
  assert.deepEqual(parseCliArgs(['--target', 'legacy', '--apply']), {
    target: 'legacy',
    apply: true,
    dryRun: false,
    pgUrl: null,
  });
  assert.deepEqual(parseCliArgs(['--target=all', '--dry-run']), {
    target: 'all',
    apply: false,
    dryRun: true,
    pgUrl: null,
  });

  await assert.rejects(() => runSepayQrMigration(['--target', 'unknown']), /Invalid --target/i);

  const dryAll = await runSepayQrMigration(['--target', 'all', '--dry-run']);
  assert.equal(dryAll.mode, 'dry-run');
  assert.equal(dryAll.applied, false);
  assert.deepEqual(dryAll.targets, ['tuf', 'legacy', 'supa']);
  assert.equal(dryAll.statementCount, 16);
  assert.equal(dryAll.statements.length, 16);
  assert.equal(dryAll.syncTriggerReminder.length, 3);

  const scriptPath = path.resolve('scripts/migrate_sepay_qr.mjs');
  const cliTargetPath = process.platform === 'win32' ? scriptPath.toLowerCase() : scriptPath;
  const stdout = execFileSync(process.execPath, [cliTargetPath, '--dry-run'], {
    encoding: 'utf8',
    timeout: 15_000,
  });
  assert.match(stdout, /\[migrate_sepay_qr\] Mode: DRY-RUN \| Target: tuf \| Statements: 16/);
  assert.match(stdout, /CREATE TABLE IF NOT EXISTS public\.sepay_qr_orders/i);
  assert.match(stdout, /CREATE TABLE IF NOT EXISTS public\.sepay_webhook_events/i);
  assert.match(stdout, /CREATE TABLE IF NOT EXISTS public\.sepay_discord_outbox/i);
  assert.match(stdout, /DRY-RUN complete\. No database writes executed\./);
  assert.equal(/postgresql:\/\//i.test(stdout), false, 'CLI output must never leak DB URLs or credentials');
});

test('migrate_v2_2_sync_triggers registers SEPAY_QR_SYNC_TABLES and SEPAY_QR_SUPPLEMENTAL_SQL cleanly', async () => {
  assert.equal(Object.isFrozen(SEPAY_QR_SYNC_TABLES), true);
  assert.deepEqual(SEPAY_QR_SYNC_TABLES, [
    'sepay_qr_orders',
    'sepay_webhook_events',
    'sepay_discord_outbox',
  ]);
  assert.equal(typeof SEPAY_QR_SUPPLEMENTAL_SQL, 'string');

  const parsed = parseSchemaMetaFromSql(SEPAY_QR_SUPPLEMENTAL_SQL);
  const parsedFromMigration = parseSchemaMetaFromSql(buildSepayQrMigrationStatements().slice(0, 3).join('\n'));
  assert.deepEqual(parsedFromMigration, parsed, 'SEPAY_QR_SUPPLEMENTAL_SQL must match buildSepayQrMigrationStatements() CREATE TABLE DDL');
  assert.deepEqual(parsed.tables, [
    'sepay_discord_outbox',
    'sepay_qr_orders',
    'sepay_webhook_events',
  ]);
  const byName = new Map(parsed.tableDetails.map((t) => [t.tableName, t]));
  assert.deepEqual(byName.get('sepay_qr_orders').pkColumns, ['order_code']);
  assert.equal(byName.get('sepay_qr_orders').columns.length, 21);
  assert.deepEqual(byName.get('sepay_webhook_events').pkColumns, ['sepay_tx_id']);
  assert.equal(byName.get('sepay_webhook_events').columns.length, 12);
  assert.deepEqual(byName.get('sepay_discord_outbox').pkColumns, ['job_id']);
  assert.equal(byName.get('sepay_discord_outbox').columns.length, 15);

  const built = buildSyncSchemaSql({
    nodeName: 'tuf',
    tableMetaList: parsed.tableDetails,
    sequences: parsed.sequences,
    fks: parsed.fks,
  });
  assert.equal(built.triggers.length, 3);
  assert.match(built.functionsSql, /ON CONFLICT \("order_code"\) DO UPDATE/i);
  assert.match(built.functionsSql, /ON CONFLICT \("sepay_tx_id"\) DO UPDATE/i);
  assert.match(built.functionsSql, /ON CONFLICT \("job_id"\) DO UPDATE/i);
  assert.match(
    built.triggersSql,
    /ON public\."sepay_qr_orders"[\s\S]*?fn_sumi_capture_sync_change\('order_code', 'tuf'\)/,
  );
  assert.match(
    built.triggersSql,
    /ON public\."sepay_webhook_events"[\s\S]*?fn_sumi_capture_sync_change\('sepay_tx_id', 'tuf'\)/,
  );
  assert.match(
    built.triggersSql,
    /ON public\."sepay_discord_outbox"[\s\S]*?fn_sumi_capture_sync_change\('job_id', 'tuf'\)/,
  );

  // Dry-run via hermetic baseline SQL file verifies default vs --include-sepay-qr vs --include-v27 + --include-sepay-qr
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sumi-sepay-sync-'));
  const tmpSqlPath = path.join(tmpDir, 'baseline.sql');
  try {
    fs.writeFileSync(
      tmpSqlPath,
      `CREATE TABLE public.users (\n  user_id TEXT PRIMARY KEY,\n  display_name TEXT\n);\n`,
      'utf8',
    );

    const baselineDry = await runSyncTriggersMigration([
      '--target',
      'tuf',
      '--dry-run',
      '--sql-file',
      tmpSqlPath,
    ]);
    assert.equal(baselineDry.tableCount, 1);
    assert.equal(baselineDry.triggerCount, 1);

    const sepayDry = await runSyncTriggersMigration([
      '--target',
      'tuf',
      '--dry-run',
      '--sql-file',
      tmpSqlPath,
      '--include-sepay-qr',
      '--print-sql',
    ]);
    assert.equal(sepayDry.tableCount, 4);
    assert.equal(sepayDry.triggerCount, 4);
    assert.match(sepayDry.fullSql, /ON public\."sepay_qr_orders"[\s\S]*?fn_sumi_capture_sync_change\('order_code', 'tuf'\)/);
    assert.match(sepayDry.fullSql, /ON public\."sepay_webhook_events"[\s\S]*?fn_sumi_capture_sync_change\('sepay_tx_id', 'tuf'\)/);
    assert.match(sepayDry.fullSql, /ON public\."sepay_discord_outbox"[\s\S]*?fn_sumi_capture_sync_change\('job_id', 'tuf'\)/);

    const combinedDry = await runSyncTriggersMigration([
      '--target',
      'tuf',
      '--dry-run',
      '--sql-file',
      tmpSqlPath,
      '--include-v27',
      '--include-sepay-qr',
    ]);
    assert.equal(combinedDry.tableCount, 7);
    assert.equal(combinedDry.triggerCount, 7);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
