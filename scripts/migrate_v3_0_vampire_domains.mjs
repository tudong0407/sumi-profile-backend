/**
 * scripts/migrate_v3_0_vampire_domains.mjs
 *
 * Idempotent 3-Node DB Migration for SuMi Ver 3.0 Task 9 (Vampire Faction & 15 Huyết Vực Cứu Cực):
 *  - Extends `public.user_domains` with Signature Domain progression columns:
 *      - `signature_stage SMALLINT NOT NULL DEFAULT 0` (0 = non-signature, 1..3 = Stage 1/2/3 Cứu Cực)
 *      - `signature_refine SMALLINT NOT NULL DEFAULT 0` (0 = non-signature, 1..5 = R1..R5)
 *      - `enchant_grade TEXT NOT NULL DEFAULT 'D'` ('D' | 'C' | 'B' | 'A' | 'S')
 *      - `enchant_pity INTEGER NOT NULL DEFAULT 0`
 *      - `is_signature_domain BOOLEAN NOT NULL DEFAULT false`
 *  - Clamps any dirty `sig_*` rows in `public.user_domains` before applying unique index & CHECK constraints
 *  - Creates partial unique index `uq_user_domains_signature_user_entity` on `(user_id, entity_id)` for signature domains
 *  - Adds 4 idempotent CHECK constraints guarding signature bounds, enchant grade, and `quantity = 1`
 *  - Creates ACID Postgres RPC `public.rpc_claim_signature_domain_drop(...)` sharing the exact `sig_gacha:<user_id>` advisory lock
 *    and `public.users(signature_pity, signature_fate_points)` CAS with `rpc_claim_signature_drop`
 *  - Locks PostgREST EXECUTE permissions (`REVOKE` from `PUBLIC`/`anon`/`authenticated`, `GRANT` to `postgres`/`service_role`)
 *  - Re-installs `trg_sumi_sync_capture` on `public.user_domains` when `public.fn_sumi_capture_sync_change()` exists
 *
 * Usage:
 *   node scripts/migrate_v3_0_vampire_domains.mjs --dry-run                    (default — safe, prints SQL plan only)
 *   node scripts/migrate_v3_0_vampire_domains.mjs --target tuf --apply
 *   node scripts/migrate_v3_0_vampire_domains.mjs --target legacy --apply
 *   node scripts/migrate_v3_0_vampire_domains.mjs --target supa --apply
 *   node scripts/migrate_v3_0_vampire_domains.mjs --target all --apply
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import 'dotenv/config';
import { resolveTargetPgCandidates } from './migrate_v2_2_sync_triggers.mjs';

const { Client } = pg;
const __filename = fileURLToPath(import.meta.url);

export function buildV30VampireDomainsMigrationStatements(nodeName = 'tuf') {
  const safeNode = String(nodeName || 'tuf').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'tuf';

  return [
    // 1. Add Signature Domain progression columns onto public.user_domains (idempotent)
    `ALTER TABLE public.user_domains
  ADD COLUMN IF NOT EXISTS signature_stage SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS signature_refine SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS enchant_grade TEXT NOT NULL DEFAULT 'D',
  ADD COLUMN IF NOT EXISTS enchant_pity INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_signature_domain BOOLEAN NOT NULL DEFAULT false;`,

    // 2. Clamp any dirty rows before adding unique index & CHECK constraints
    `DO $$
BEGIN
  PERFORM set_config('sumi.sync_applying', '1', true);

  UPDATE public.user_domains
  SET is_signature_domain = true,
      quantity = 1,
      signature_stage = LEAST(3, GREATEST(1, COALESCE(NULLIF(signature_stage, 0), 1))),
      signature_refine = LEAST(5, GREATEST(1, COALESCE(NULLIF(signature_refine, 0), 1))),
      enchant_grade = CASE
        WHEN UPPER(COALESCE(NULLIF(btrim(enchant_grade), ''), 'D')) IN ('D', 'C', 'B', 'A', 'S')
        THEN UPPER(COALESCE(NULLIF(btrim(enchant_grade), ''), 'D'))
        ELSE 'D'
      END,
      enchant_pity = GREATEST(0, COALESCE(enchant_pity, 0))
  WHERE is_signature_domain = true
     OR entity_id::text LIKE 'sig_%';

  UPDATE public.user_domains
  SET signature_stage = 0,
      signature_refine = 0,
      enchant_grade = CASE
        WHEN UPPER(COALESCE(NULLIF(btrim(enchant_grade), ''), 'D')) IN ('D', 'C', 'B', 'A', 'S')
        THEN UPPER(COALESCE(NULLIF(btrim(enchant_grade), ''), 'D'))
        ELSE 'D'
      END
  WHERE is_signature_domain = false
    AND entity_id::text NOT LIKE 'sig_%'
    AND (signature_stage <> 0 OR signature_refine <> 0 OR enchant_grade NOT IN ('D', 'C', 'B', 'A', 'S'));
END
$$;`,

    // 3. Partial unique index guaranteeing at most 1 row per (user_id, entity_id) for all Vampire Huyết Vực Cứu Cực
    `CREATE UNIQUE INDEX IF NOT EXISTS uq_user_domains_signature_user_entity
  ON public.user_domains (user_id, entity_id)
  WHERE (is_signature_domain = true OR entity_id::text LIKE 'sig_%');`,

    `CREATE INDEX IF NOT EXISTS idx_user_domains_user_signature
  ON public.user_domains (user_id, is_signature_domain)
  WHERE (is_signature_domain = true);`,

    // 4. Four idempotent CHECK constraints guarding signature bounds, enchant grade, and quantity = 1
    `DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_ud_signature_stage') THEN
    ALTER TABLE public.user_domains
      ADD CONSTRAINT chk_ud_signature_stage CHECK (
        (is_signature_domain = false AND signature_stage = 0)
        OR (is_signature_domain = true AND signature_stage >= 1 AND signature_stage <= 3)
      );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_ud_signature_refine') THEN
    ALTER TABLE public.user_domains
      ADD CONSTRAINT chk_ud_signature_refine CHECK (
        (is_signature_domain = false AND signature_refine = 0)
        OR (is_signature_domain = true AND signature_refine >= 1 AND signature_refine <= 5)
      );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_ud_enchant_grade') THEN
    ALTER TABLE public.user_domains
      ADD CONSTRAINT chk_ud_enchant_grade CHECK (enchant_grade IN ('D', 'C', 'B', 'A', 'S'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_ud_signature_qty_one') THEN
    ALTER TABLE public.user_domains
      ADD CONSTRAINT chk_ud_signature_qty_one CHECK (
        (is_signature_domain = false AND entity_id::text NOT LIKE 'sig_%')
        OR quantity = 1
      );
  END IF;
END
$$;`,

    // 5. ACID Postgres RPC for claiming a Vampire Huyết Vực Cứu Cực drop into public.user_domains
    `CREATE OR REPLACE FUNCTION public.rpc_claim_signature_domain_drop(
  p_user_id TEXT,
  p_entity_kind TEXT,
  p_entity_id TEXT,
  p_enchant_grade TEXT,
  p_expected_pity INTEGER,
  p_expected_fate INTEGER,
  p_next_pity INTEGER,
  p_next_fate INTEGER
) RETURNS TABLE(
  ok BOOLEAN,
  existed BOOLEAN,
  from_refine INTEGER,
  to_refine INTEGER,
  enchant_grade TEXT,
  grade_upgraded BOOLEAN,
  error TEXT
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clean_kind TEXT;
  v_clean_grade TEXT;
  v_cur_pity INTEGER;
  v_cur_fate INTEGER;
  v_existing_id TEXT;
  v_existed BOOLEAN := false;
  v_prev_refine INTEGER := 0;
  v_prev_grade TEXT := 'D';
  v_new_refine INTEGER := 1;
  v_final_grade TEXT;
BEGIN
  IF p_user_id IS NULL OR btrim(p_user_id) = '' THEN
    RETURN QUERY SELECT false, false, 0, 0, 'D'::TEXT, false, 'INVALID_USER_ID'::TEXT;
    RETURN;
  END IF;
  v_clean_kind := LOWER(COALESCE(btrim(p_entity_kind), ''));
  IF v_clean_kind NOT IN ('domain', 'sense', 'realm') THEN
    RETURN QUERY SELECT false, false, 0, 0, 'D'::TEXT, false, 'INVALID_ENTITY_KIND'::TEXT;
    RETURN;
  END IF;
  IF p_entity_id IS NULL OR p_entity_id NOT LIKE 'sig_%' THEN
    RETURN QUERY SELECT false, false, 0, 0, 'D'::TEXT, false, 'INVALID_SIGNATURE_DOMAIN_ID'::TEXT;
    RETURN;
  END IF;

  v_clean_grade := UPPER(COALESCE(NULLIF(btrim(p_enchant_grade), ''), 'D'));
  IF v_clean_grade NOT IN ('D', 'C', 'B', 'A', 'S') THEN
    v_clean_grade := 'D';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('sig_gacha:' || p_user_id));

  SELECT signature_pity, signature_fate_points
  INTO v_cur_pity, v_cur_fate
  FROM public.users
  WHERE user_id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT false, false, 0, 0, v_clean_grade, false, 'USER_NOT_FOUND'::TEXT;
    RETURN;
  END IF;

  IF COALESCE(v_cur_pity, 0) <> p_expected_pity OR COALESCE(v_cur_fate, 0) <> p_expected_fate THEN
    RETURN QUERY SELECT false, false, 0, 0, v_clean_grade, false, 'PITY_STATE_CONFLICT'::TEXT;
    RETURN;
  END IF;

  SELECT id::text,
         GREATEST(1, COALESCE(NULLIF(signature_refine, 0), 1)),
         UPPER(COALESCE(public.user_domains.enchant_grade, 'D'))
  INTO v_existing_id, v_prev_refine, v_prev_grade
  FROM public.user_domains
  WHERE user_id = p_user_id
    AND entity_id = p_entity_id
  FOR UPDATE;

  IF FOUND THEN
    v_existed := true;
    IF v_prev_refine >= 5 THEN
      RETURN QUERY SELECT false, true, v_prev_refine, v_prev_refine, v_prev_grade, false, 'SIGNATURE_RELIC_ALREADY_MAX_REFINE'::TEXT;
      RETURN;
    END IF;
  ELSE
    v_existed := false;
    v_prev_refine := 0;
    v_prev_grade := v_clean_grade;
  END IF;

  UPDATE public.users
  SET signature_pity = p_next_pity,
      signature_fate_points = p_next_fate,
      updated_at = NOW()
  WHERE user_id = p_user_id;

  INSERT INTO public.user_domains (
    user_id, entity_kind, entity_id, quantity, is_equipped, is_unique, source,
    is_signature_domain, signature_stage, signature_refine, enchant_grade, updated_at
  ) VALUES (
    p_user_id, v_clean_kind, p_entity_id, 1, false, false, 'signature_gacha',
    true, 1, 1, v_clean_grade, NOW()
  )
  ON CONFLICT (user_id, entity_id) WHERE (is_signature_domain = true OR entity_id::text LIKE 'sig_%')
  DO UPDATE SET
    is_signature_domain = true,
    signature_stage = LEAST(3, GREATEST(1, COALESCE(NULLIF(public.user_domains.signature_stage, 0), 1))),
    signature_refine = LEAST(5, GREATEST(1, COALESCE(NULLIF(public.user_domains.signature_refine, 0), 1)) + 1),
    quantity = 1,
    enchant_grade = CASE
      WHEN (CASE v_clean_grade WHEN 'S' THEN 4 WHEN 'A' THEN 3 WHEN 'B' THEN 2 WHEN 'C' THEN 1 ELSE 0 END)
         > (CASE UPPER(COALESCE(public.user_domains.enchant_grade, 'D')) WHEN 'S' THEN 4 WHEN 'A' THEN 3 WHEN 'B' THEN 2 WHEN 'C' THEN 1 ELSE 0 END)
      THEN v_clean_grade
      ELSE UPPER(COALESCE(public.user_domains.enchant_grade, 'D'))
    END,
    updated_at = NOW()
  RETURNING public.user_domains.signature_refine::INTEGER, public.user_domains.enchant_grade
  INTO v_new_refine, v_final_grade;

  RETURN QUERY SELECT
    true,
    v_existed,
    v_prev_refine,
    v_new_refine,
    v_final_grade,
    (v_existed AND v_final_grade <> v_prev_grade),
    NULL::TEXT;
END;
$$;`,

    // 6. Lock down RPC execution to server-only roles (postgres & service_role)
    `REVOKE ALL ON FUNCTION public.rpc_claim_signature_domain_drop(TEXT, TEXT, TEXT, TEXT, INTEGER, INTEGER, INTEGER, INTEGER) FROM PUBLIC;`,

    `DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.rpc_claim_signature_domain_drop(TEXT, TEXT, TEXT, TEXT, INTEGER, INTEGER, INTEGER, INTEGER) FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.rpc_claim_signature_domain_drop(TEXT, TEXT, TEXT, TEXT, INTEGER, INTEGER, INTEGER, INTEGER) FROM authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.rpc_claim_signature_domain_drop(TEXT, TEXT, TEXT, TEXT, INTEGER, INTEGER, INTEGER, INTEGER) TO postgres';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.rpc_claim_signature_domain_drop(TEXT, TEXT, TEXT, TEXT, INTEGER, INTEGER, INTEGER, INTEGER) TO service_role';
  END IF;
END
$$;`,

    // 7. Re-install delta sync trigger on public.user_domains when available
    `DO $$
BEGIN
  IF to_regprocedure('public.fn_sumi_capture_sync_change()') IS NOT NULL
     AND to_regclass('public.user_domains') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS "trg_sumi_sync_capture" ON public."user_domains";
    CREATE TRIGGER "trg_sumi_sync_capture"
      AFTER INSERT OR UPDATE OR DELETE ON public."user_domains"
      FOR EACH ROW
      EXECUTE FUNCTION public.fn_sumi_capture_sync_change('id', '${safeNode}');
  END IF;
END
$$;`,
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
    await client.query("SELECT set_config('sumi.sync_applying', '1', true);");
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
  const statements = buildV30VampireDomainsMigrationStatements(previewNode);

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
    const nodeStatements = buildV30VampireDomainsMigrationStatements(t);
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
        `[migrate_v3_0_vampire_domains] Mode: ${res.mode.toUpperCase()} | Target: ${res.target} | Statements: ${res.statementCount}`,
      );
      if (res.mode === 'dry-run') {
        res.statements.forEach((sql, idx) => {
          console.log(`\n-- [${idx + 1}/${res.statementCount}]\n${sql}`);
        });
        console.log('\n[migrate_v3_0_vampire_domains] DRY-RUN complete. No database writes executed. Pass --apply to execute.');
      } else {
        console.log('[migrate_v3_0_vampire_domains] APPLY complete:', JSON.stringify(res.appliedResults));
      }
    })
    .catch((err) => {
      console.error('[migrate_v3_0_vampire_domains] FATAL:', err?.message || String(err));
      process.exit(1);
    });
}
