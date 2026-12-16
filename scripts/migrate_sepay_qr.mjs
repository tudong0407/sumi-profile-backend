/**
 * scripts/migrate_sepay_qr.mjs
 *
 * Idempotent 3-Node DB Migration for SePay Auto-QR System:
 *  - Creates `public.sepay_qr_orders` (Auto-QR payment orders & reconciliation status)
 *  - Creates `public.sepay_webhook_events` (Idempotent SePay webhook audit log & verdicts)
 *  - Creates `public.sepay_discord_outbox` (Transactional Discord edit/notice/accounting outbox queue)
 *  - Creates 5 performance indexes for expiry sweeps, channel history, order audit, and outbox retries
 *  - Enables RLS and restricts PostgREST access (revokes `PUBLIC`, `anon`, `authenticated`; grants `postgres`, `service_role`)
 *  - Installs `trg_sumi_sync_capture` sync triggers on all 3 new tables when `fn_sumi_capture_sync_change()` exists
 *
 * Usage:
 *   node scripts/migrate_sepay_qr.mjs --dry-run                    (default — safe, prints SQL plan only)
 *   node scripts/migrate_sepay_qr.mjs --target tuf --apply
 *   node scripts/migrate_sepay_qr.mjs --target legacy --apply
 *   node scripts/migrate_sepay_qr.mjs --target supa --apply
 *   node scripts/migrate_sepay_qr.mjs --target all --apply
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import 'dotenv/config';
import { resolveTargetPgCandidates } from './migrate_v2_2_sync_triggers.mjs';

const { Client } = pg;
const __filename = fileURLToPath(import.meta.url);

export const SEPAY_QR_TABLES = Object.freeze([
  Object.freeze({ tableName: 'sepay_qr_orders', pkColumn: 'order_code' }),
  Object.freeze({ tableName: 'sepay_webhook_events', pkColumn: 'sepay_tx_id' }),
  Object.freeze({ tableName: 'sepay_discord_outbox', pkColumn: 'job_id' }),
]);

export function buildSepayQrMigrationStatements(nodeName = 'tuf') {
  const safeNode = String(nodeName || 'tuf').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'tuf';

  const triggerStatements = SEPAY_QR_TABLES.map(({ tableName, pkColumn }) => `DO $$
BEGIN
  IF to_regprocedure('public.fn_sumi_capture_sync_change()') IS NOT NULL
     AND to_regclass('public.${tableName}') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS "trg_sumi_sync_capture" ON public."${tableName}";
    CREATE TRIGGER "trg_sumi_sync_capture"
      AFTER INSERT OR UPDATE OR DELETE ON public."${tableName}"
      FOR EACH ROW
      EXECUTE FUNCTION public.fn_sumi_capture_sync_change('${pkColumn}', '${safeNode}');
  END IF;
END
$$;`);

  return [
    // 1. SePay Auto-QR Orders (deterministic PK: order_code)
    `CREATE TABLE IF NOT EXISTS public.sepay_qr_orders (
  order_code TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  message_id TEXT,
  staff_id TEXT NOT NULL,
  staff_name TEXT,
  note TEXT,
  bank_code TEXT NOT NULL,
  account_number TEXT NOT NULL,
  account_name TEXT NOT NULL,
  expected_amount BIGINT NOT NULL CHECK (expected_amount > 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','expired','paid_late','amount_mismatch')),
  qr_url TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  paid_at TIMESTAMPTZ,
  paid_amount BIGINT,
  sepay_tx_id TEXT,
  reference_code TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`,

    // 2. SePay Webhook Events (deterministic PK: sepay_tx_id)
    `CREATE TABLE IF NOT EXISTS public.sepay_webhook_events (
  sepay_tx_id TEXT PRIMARY KEY,
  order_code TEXT,
  gateway TEXT,
  account_last4 TEXT,
  transfer_type TEXT,
  transfer_amount BIGINT,
  reference_code TEXT,
  transaction_date_utc TIMESTAMPTZ,
  verdict_success BOOLEAN NOT NULL,
  outcome TEXT NOT NULL,
  raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`,

    // 3. SePay Discord Outbox (deterministic PK: job_id)
    `CREATE TABLE IF NOT EXISTS public.sepay_discord_outbox (
  job_id TEXT PRIMARY KEY,
  order_code TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('paid','amount_mismatch','paid_late','expired','duplicate_payment')),
  channel_id TEXT NOT NULL,
  message_id TEXT,
  accounting_channel_id TEXT NOT NULL,
  edit_payload JSONB,
  channel_notice_payload JSONB,
  accounting_payload JSONB,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','claimed','done','failed')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error TEXT,
  next_retry_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`,

    // 4. Performance indexes
    `CREATE INDEX IF NOT EXISTS idx_sepay_qr_orders_status_expires
  ON public.sepay_qr_orders (status, expires_at);`,

    `CREATE INDEX IF NOT EXISTS idx_sepay_qr_orders_channel_created
  ON public.sepay_qr_orders (channel_id, created_at DESC);`,

    `CREATE INDEX IF NOT EXISTS idx_sepay_webhook_events_order_code
  ON public.sepay_webhook_events (order_code, created_at DESC);`,

    `CREATE INDEX IF NOT EXISTS idx_sepay_discord_outbox_status_retry
  ON public.sepay_discord_outbox (status, next_retry_at);`,

    `CREATE INDEX IF NOT EXISTS idx_sepay_discord_outbox_order_code
  ON public.sepay_discord_outbox (order_code, created_at DESC);`,

    // 5. Enable RLS & restrict PostgREST access (server-only via `postgres` / `service_role`)
    `ALTER TABLE public.sepay_qr_orders ENABLE ROW LEVEL SECURITY;`,

    `ALTER TABLE public.sepay_webhook_events ENABLE ROW LEVEL SECURITY;`,

    `ALTER TABLE public.sepay_discord_outbox ENABLE ROW LEVEL SECURITY;`,

    `REVOKE ALL ON TABLE public.sepay_qr_orders, public.sepay_webhook_events, public.sepay_discord_outbox FROM PUBLIC;`,

    `DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE public.sepay_qr_orders, public.sepay_webhook_events, public.sepay_discord_outbox FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE public.sepay_qr_orders, public.sepay_webhook_events, public.sepay_discord_outbox FROM authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres') THEN
    EXECUTE 'GRANT ALL ON TABLE public.sepay_qr_orders, public.sepay_webhook_events, public.sepay_discord_outbox TO postgres';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT ALL ON TABLE public.sepay_qr_orders, public.sepay_webhook_events, public.sepay_discord_outbox TO service_role';
  END IF;
END
$$;`,

    // 6. Install delta sync triggers on all 3 SePay Auto-QR tables
    ...triggerStatements,
  ];
}

export function parseCliArgs(argv = []) {
  let target = 'tuf';
  let apply = false;
  let dryRun = true;
  let pgUrl = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--apply') {
      apply = true;
      dryRun = false;
    } else if (arg === '--dry-run') {
      dryRun = true;
      apply = false;
    } else if (arg === '--target' && argv[i + 1]) {
      target = String(argv[i + 1]).trim().toLowerCase();
      i += 1;
    } else if (arg.startsWith('--target=')) {
      target = String(arg.slice('--target='.length)).trim().toLowerCase();
    } else if (arg === '--pg-url' && argv[i + 1]) {
      pgUrl = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--pg-url=')) {
      pgUrl = arg.slice('--pg-url='.length);
    }
  }
  return { target, apply, dryRun, pgUrl };
}

async function applyToSingleTarget(targetName, statements, { pgUrl = null } = {}) {
  const worktreeRoot = path.resolve(path.dirname(__filename), '..');
  const prodRoot = path.resolve(worktreeRoot, '..', 'sumi-profile-backend');
  const projectRoot = fs.existsSync(path.join(worktreeRoot, 'supabase_credentials.json'))
    ? worktreeRoot
    : prodRoot;

  const candidates = resolveTargetPgCandidates(targetName, {
    projectRoot,
    pgUrl,
    apply: true,
  });
  if (!candidates || candidates.length === 0) {
    throw new Error(`No PostgreSQL connection candidates resolved for target '${targetName}'.`);
  }

  let client = null;
  let lastErr = null;
  for (const cand of candidates) {
    const c = new Client({
      connectionString: cand.connectionString || cand.url,
      ...(cand.ssl ? { ssl: cand.ssl } : {}),
    });
    try {
      await c.connect();
      client = c;
      break;
    } catch (err) {
      lastErr = err;
      await c.end().catch(() => {});
    }
  }
  if (!client) {
    throw new Error(`Failed to connect to PostgreSQL target '${targetName}': ${lastErr?.message || 'unknown error'}`);
  }

  try {
    await client.query('BEGIN');
    for (const sql of statements) {
      await client.query(sql);
    }
    await client.query('COMMIT');
    await client.query("NOTIFY pgrst, 'reload schema';").catch(() => {});
    return { target: targetName, appliedStatements: statements.length };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    await client.end().catch(() => {});
  }
}

export async function runMigration(argv = process.argv.slice(2)) {
  const { target, apply, dryRun, pgUrl } = parseCliArgs(argv);
  if (!['tuf', 'legacy', 'supa', 'all'].includes(target)) {
    throw new Error(`Invalid --target '${target}'. Expected tuf | legacy | supa | all.`);
  }
  const targets = target === 'all' ? ['tuf', 'legacy', 'supa'] : [target];
  const previewNode = targets[0] || 'tuf';
  const statements = buildSepayQrMigrationStatements(previewNode);

  if (dryRun || !apply) {
    return {
      mode: 'dry-run',
      applied: false,
      target,
      targets,
      statementCount: statements.length,
      syncTriggerReminder: targets.map((t) => `node scripts/migrate_v2_2_sync_triggers.mjs --target ${t} --apply`),
      statements,
    };
  }

  const appliedResults = [];
  for (const t of targets) {
    const nodeStatements = buildSepayQrMigrationStatements(t);
    const res = await applyToSingleTarget(t, nodeStatements, { pgUrl: targets.length === 1 ? pgUrl : null });
    appliedResults.push(res);
  }
  return {
    mode: 'apply',
    applied: true,
    target,
    targets,
    statementCount: statements.length,
    appliedResults,
    syncTriggerReminder: targets.map((t) => `node scripts/migrate_v2_2_sync_triggers.mjs --target ${t} --apply`),
  };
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
      console.log(
        `[migrate_sepay_qr] Mode: ${res.mode.toUpperCase()} | Target: ${res.target} | Statements: ${res.statementCount}`,
      );
      if (res.mode === 'dry-run') {
        res.statements.forEach((sql, idx) => {
          console.log(`\n-- [${idx + 1}/${res.statementCount}]\n${sql}`);
        });
        console.log('\n[migrate_sepay_qr] DRY-RUN complete. No database writes executed. Pass --apply to execute.');
      } else {
        console.log('[migrate_sepay_qr] APPLY complete:', JSON.stringify(res.appliedResults));
      }
    })
    .catch((err) => {
      console.error('[migrate_sepay_qr] FATAL:', err?.message || String(err));
      process.exit(1);
    });
}
