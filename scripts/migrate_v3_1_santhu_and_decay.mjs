/**
 * scripts/migrate_v3_1_santhu_and_decay.mjs
 *
 * Idempotent 3-Node DB Migration for SuMi Ver 3.1 (/santhu, Soft-Decay, & PA B2 Daily Cap):
 *  - `public.user_active_pve_daily`     — Shared Soft-Decay daily fight counter (`user_id, mode_key, vn_date`)
 *  - `public.santhu_codex_progress`     — Đồ Giám Ma Thú zone progress (`user_id, zone_key`)
 *  - `public.santhu_user_state`         — `/santhu` player state (Ma Hồn Tinh, Alpha anti-macro, Hương Dụ, Truy Nã, Lò Hồn Tinh)
 *  - `public.signature_lt_ticket_daily` — `/quaytran` PA B2 hard `15 Vé/ngày` LT-buy cap (`user_id, vn_date`)
 *  - Atomic RPCs:
 *      - `public.rpc_consume_active_pve_fight(p_user_id, p_mode_key, p_vn_date)`
 *      - `public.rpc_consume_signature_lt_ticket_daily(p_user_id, p_vn_date, p_qty, p_cap)`
 *  - Enables Row Level Security (`ENABLE ROW LEVEL SECURITY`) on all 4 tables
 *  - Revokes PostgREST public access (`PUBLIC`, `anon`, `authenticated`) and grants `postgres`, `service_role`
 *  - Installs `trg_sumi_sync_capture` 3-node sync triggers when `public.fn_sumi_capture_sync_change()` exists
 *
 * Usage:
 *   node scripts/migrate_v3_1_santhu_and_decay.mjs --dry-run
 *   node scripts/migrate_v3_1_santhu_and_decay.mjs --target tuf --apply
 *   node scripts/migrate_v3_1_santhu_and_decay.mjs --target legacy --apply
 *   node scripts/migrate_v3_1_santhu_and_decay.mjs --target supa --apply
 *   node scripts/migrate_v3_1_santhu_and_decay.mjs --target all --apply
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import 'dotenv/config';
import { resolveTargetPgCandidates } from './migrate_v2_2_sync_triggers.mjs';

const { Client } = pg;
const __filename = fileURLToPath(import.meta.url);

export const V31_SANTHU_AND_DECAY_TABLES = Object.freeze([
  Object.freeze({ tableName: 'user_active_pve_daily', pkColumn: 'user_id,mode_key,vn_date' }),
  Object.freeze({ tableName: 'santhu_codex_progress', pkColumn: 'user_id,zone_key' }),
  Object.freeze({ tableName: 'santhu_user_state', pkColumn: 'user_id' }),
  Object.freeze({ tableName: 'signature_lt_ticket_daily', pkColumn: 'user_id,vn_date' }),
]);

export function buildV31SanthuAndDecayMigrationStatements(nodeName = 'tuf') {
  const safeNode = String(nodeName || 'tuf').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'tuf';
  const qualifiedTableList = V31_SANTHU_AND_DECAY_TABLES.map(({ tableName }) => `public.${tableName}`).join(', ');

  const rlsStatements = V31_SANTHU_AND_DECAY_TABLES.map(
    ({ tableName }) => `ALTER TABLE public.${tableName} ENABLE ROW LEVEL SECURITY;`,
  );

  const triggerStatements = V31_SANTHU_AND_DECAY_TABLES.map(({ tableName, pkColumn }) => `DO $$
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
    // 1. Shared Active PvE Soft-Decay daily counter (composite PK prevents midnight race)
    `CREATE TABLE IF NOT EXISTS public.user_active_pve_daily (
  user_id TEXT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  mode_key TEXT NOT NULL,
  vn_date TEXT NOT NULL,
  fights_today INTEGER NOT NULL DEFAULT 0 CHECK (fights_today >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, mode_key, vn_date)
);`,

    // 2. Đồ Giám Ma Thú per-zone progress (V3.1-A A2: +1%..+15% PvE efficiency + Titles)
    `CREATE TABLE IF NOT EXISTS public.santhu_codex_progress (
  user_id TEXT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  zone_key TEXT NOT NULL,
  kills INTEGER NOT NULL DEFAULT 0 CHECK (kills >= 0),
  alpha_kills INTEGER NOT NULL DEFAULT 0 CHECK (alpha_kills >= 0),
  codex_points INTEGER NOT NULL DEFAULT 0 CHECK (codex_points >= 0),
  discovered_species JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, zone_key)
);`,

    // 3. /santhu per-user state (Ma Hồn Tinh, Alpha anti-macro, Bond daily cap, Hương Dụ, Truy Nã, Lò Hồn Tinh)
    `CREATE TABLE IF NOT EXISTS public.santhu_user_state (
  user_id TEXT PRIMARY KEY REFERENCES public.users(user_id) ON DELETE CASCADE,
  ma_hon_tinh BIGINT NOT NULL DEFAULT 0 CHECK (ma_hon_tinh >= 0),
  selected_zone TEXT NOT NULL DEFAULT 'Kim',
  selected_tier INTEGER NOT NULL DEFAULT 1 CHECK (selected_tier BETWEEN 1 AND 3),
  hunts_since_alpha INTEGER NOT NULL DEFAULT 0 CHECK (hunts_since_alpha >= 0),
  next_alpha_threshold INTEGER NOT NULL DEFAULT 13 CHECK (next_alpha_threshold >= 1),
  alpha_pending_counter TEXT DEFAULT NULL,
  alpha_pending_zone TEXT DEFAULT NULL,
  alpha_pending_tier INTEGER DEFAULT NULL,
  alpha_pending_boss_id TEXT DEFAULT NULL,
  alpha_issued_at_ms BIGINT DEFAULT NULL,
  macro_strike_count INTEGER NOT NULL DEFAULT 0 CHECK (macro_strike_count >= 0),
  soft_cd_until_ms BIGINT NOT NULL DEFAULT 0 CHECK (soft_cd_until_ms >= 0),
  lure_zone TEXT DEFAULT NULL,
  lure_charges INTEGER NOT NULL DEFAULT 0 CHECK (lure_charges >= 0),
  daily_date TEXT DEFAULT NULL,
  bond_pts_today INTEGER NOT NULL DEFAULT 0 CHECK (bond_pts_today >= 0),
  bounties_today INTEGER NOT NULL DEFAULT 0 CHECK (bounties_today >= 0),
  active_bounty JSONB DEFAULT NULL,
  furnace_week_key TEXT DEFAULT NULL,
  furnace_weekly_counts JSONB NOT NULL DEFAULT '{}'::jsonb,
  unlocked_titles JSONB NOT NULL DEFAULT '[]'::jsonb,
  lifetime_hunts INTEGER NOT NULL DEFAULT 0 CHECK (lifetime_hunts >= 0),
  lifetime_alpha_wins INTEGER NOT NULL DEFAULT 0 CHECK (lifetime_alpha_wins >= 0),
  lifetime_lt BIGINT NOT NULL DEFAULT 0 CHECK (lifetime_lt >= 0),
  lifetime_mht BIGINT NOT NULL DEFAULT 0 CHECK (lifetime_mht >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`,

    // 4. /quaytran PA B2 hard daily LT->Ticket cap tracking (15 Vé/ngày)
    `CREATE TABLE IF NOT EXISTS public.signature_lt_ticket_daily (
  user_id TEXT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  vn_date TEXT NOT NULL,
  bought_today INTEGER NOT NULL DEFAULT 0 CHECK (bought_today >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, vn_date)
);`,

    // 5. Indexes
    `CREATE INDEX IF NOT EXISTS idx_user_active_pve_daily_vn_date
  ON public.user_active_pve_daily (vn_date, mode_key);`,

    `CREATE INDEX IF NOT EXISTS idx_santhu_codex_progress_user
  ON public.santhu_codex_progress (user_id, codex_points DESC);`,

    `CREATE INDEX IF NOT EXISTS idx_santhu_user_state_updated_at
  ON public.santhu_user_state (updated_at DESC);`,

    `CREATE INDEX IF NOT EXISTS idx_signature_lt_ticket_daily_date
  ON public.signature_lt_ticket_daily (vn_date);`,

    // 6. Atomic SQL RPC: Soft-Decay daily fight counter
    `CREATE OR REPLACE FUNCTION public.rpc_consume_active_pve_fight(
  p_user_id TEXT,
  p_mode_key TEXT,
  p_vn_date TEXT
) RETURNS TABLE(fights_today INTEGER)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_count INTEGER;
BEGIN
  INSERT INTO public.user_active_pve_daily (user_id, mode_key, vn_date, fights_today, updated_at)
  VALUES (p_user_id, p_mode_key, p_vn_date, 1, NOW())
  ON CONFLICT (user_id, mode_key, vn_date)
  DO UPDATE SET
    fights_today = public.user_active_pve_daily.fights_today + 1,
    updated_at = NOW()
  RETURNING public.user_active_pve_daily.fights_today INTO v_count;

  RETURN QUERY SELECT v_count;
END;
$$;`,

    // 7. Atomic SQL RPC: PA B2 Signature LT->Ticket daily cap (15 Vé/ngày)
    `CREATE OR REPLACE FUNCTION public.rpc_consume_signature_lt_ticket_daily(
  p_user_id TEXT,
  p_vn_date TEXT,
  p_qty INTEGER,
  p_cap INTEGER DEFAULT 15
) RETURNS TABLE(ok BOOLEAN, bought_today INTEGER, remaining INTEGER, error TEXT)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_cur INTEGER;
  v_new INTEGER;
BEGIN
  IF p_qty IS NULL OR p_qty <= 0 THEN
    RETURN QUERY SELECT false, 0, GREATEST(0, COALESCE(p_cap, 15)), 'INVALID_QTY'::TEXT;
    RETURN;
  END IF;

  INSERT INTO public.signature_lt_ticket_daily (user_id, vn_date, bought_today, updated_at)
  VALUES (p_user_id, p_vn_date, 0, NOW())
  ON CONFLICT (user_id, vn_date) DO NOTHING;

  SELECT s.bought_today INTO v_cur
  FROM public.signature_lt_ticket_daily s
  WHERE s.user_id = p_user_id AND s.vn_date = p_vn_date
  FOR UPDATE;

  v_cur := COALESCE(v_cur, 0);
  IF v_cur + p_qty > p_cap THEN
    RETURN QUERY SELECT false, v_cur, GREATEST(0, p_cap - v_cur), 'DAILY_LT_TICKET_CAP_EXCEEDED'::TEXT;
    RETURN;
  END IF;

  UPDATE public.signature_lt_ticket_daily
  SET bought_today = v_cur + p_qty,
      updated_at = NOW()
  WHERE user_id = p_user_id AND vn_date = p_vn_date
  RETURNING public.signature_lt_ticket_daily.bought_today INTO v_new;

  RETURN QUERY SELECT true, v_new, GREATEST(0, p_cap - v_new), NULL::TEXT;
END;
$$;`,

    // 8. Enable RLS & restrict PostgREST access (server-only via postgres / service_role)
    ...rlsStatements,

    `REVOKE ALL ON TABLE ${qualifiedTableList} FROM PUBLIC;`,
    `REVOKE ALL ON FUNCTION public.rpc_consume_active_pve_fight(TEXT, TEXT, TEXT) FROM PUBLIC;`,
    `REVOKE ALL ON FUNCTION public.rpc_consume_signature_lt_ticket_daily(TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC;`,

    `DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE ${qualifiedTableList} FROM anon';
    EXECUTE 'REVOKE ALL ON FUNCTION public.rpc_consume_active_pve_fight(TEXT, TEXT, TEXT) FROM anon';
    EXECUTE 'REVOKE ALL ON FUNCTION public.rpc_consume_signature_lt_ticket_daily(TEXT, TEXT, INTEGER, INTEGER) FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE ${qualifiedTableList} FROM authenticated';
    EXECUTE 'REVOKE ALL ON FUNCTION public.rpc_consume_active_pve_fight(TEXT, TEXT, TEXT) FROM authenticated';
    EXECUTE 'REVOKE ALL ON FUNCTION public.rpc_consume_signature_lt_ticket_daily(TEXT, TEXT, INTEGER, INTEGER) FROM authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres') THEN
    EXECUTE 'GRANT ALL ON TABLE ${qualifiedTableList} TO postgres';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.rpc_consume_active_pve_fight(TEXT, TEXT, TEXT) TO postgres';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.rpc_consume_signature_lt_ticket_daily(TEXT, TEXT, INTEGER, INTEGER) TO postgres';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT ALL ON TABLE ${qualifiedTableList} TO service_role';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.rpc_consume_active_pve_fight(TEXT, TEXT, TEXT) TO service_role';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.rpc_consume_signature_lt_ticket_daily(TEXT, TEXT, INTEGER, INTEGER) TO service_role';
  END IF;
END
$$;`,

    // 9. Install 3-node delta sync triggers on all Ver 3.1 tables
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
  const statements = buildV31SanthuAndDecayMigrationStatements(previewNode);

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
    const nodeStatements = buildV31SanthuAndDecayMigrationStatements(t);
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
  runMigration()
    .then((res) => {
      if (res.mode === 'dry-run') {
        console.log(`[migrate_v3_1_santhu_and_decay] DRY-RUN (${res.target}) — ${res.statementCount} statements ready.`);
        console.log(res.statements.join('\n\n'));
      } else {
        console.log(JSON.stringify(res, null, 2));
      }
    })
    .catch((err) => {
      console.error('[migrate_v3_1_santhu_and_decay] FAILED:', err?.message || err);
      process.exitCode = 1;
    });
}
