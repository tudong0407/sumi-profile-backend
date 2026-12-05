/**
 * scripts/migrate_v2_3_ver23_all.mjs
 *
 * Unified Idempotent Ver 2.3 3-Node DB Migration (Tracks 4, 5, 6):
 *  - Track 4: Reset columns on public.user_team_tower, public.user_quests, public.user_tournament_daily
 *             + atomic RPC public.rpc_adjust_user_farm_essence(TEXT, BIGINT)
 *  - Track 5: AI Mention 3-tier memory tables public.ai_chat_messages (no FK -> users, excluded from sync)
 *             and public.ai_user_memory (no FK -> users so non-player Discord users are remembered cleanly)
 *  - Track 6: Linh Ngu Tri (Fish Pond) columns on public.user_fishing_profiles
 *
 * Usage:
 *   node scripts/migrate_v2_3_ver23_all.mjs --target tuf --dry-run
 *   node scripts/migrate_v2_3_ver23_all.mjs --target legacy --apply
 *   node scripts/migrate_v2_3_ver23_all.mjs --target supa --apply
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import 'dotenv/config';
import { resolveTargetPgCandidates } from './migrate_v2_2_sync_triggers.mjs';

const { Client } = pg;
const __filename = fileURLToPath(import.meta.url);

export function buildVer23Sql() {
  return [
    // ==================== TRACK 4: TOWER / DUNGEON / TOURNAMENT RESETS ====================
    `ALTER TABLE public.user_team_tower
  ADD COLUMN IF NOT EXISTS resets_used_today INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS resets_date TEXT;`,

    `ALTER TABLE public.user_quests
  ADD COLUMN IF NOT EXISTS dungeon_bonus_runs INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS dungeon_bonus_date TEXT,
  ADD COLUMN IF NOT EXISTS dungeon_resets_today INTEGER NOT NULL DEFAULT 0;`,

    `ALTER TABLE public.user_tournament_daily
  ADD COLUMN IF NOT EXISTS resets_used INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS weekly_resets_used INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS weekly_reset_key TEXT;`,

    `CREATE OR REPLACE FUNCTION public.rpc_adjust_user_farm_essence(
  p_user_id TEXT,
  p_delta BIGINT
) RETURNS TABLE(ok BOOLEAN, new_balance BIGINT, error TEXT)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_new_bal BIGINT;
  v_cur_bal BIGINT;
BEGIN
  IF p_user_id IS NULL OR btrim(p_user_id) = '' THEN
    RETURN QUERY SELECT false, NULL::BIGINT, 'INVALID_USER_ID'::TEXT;
    RETURN;
  END IF;
  IF p_delta IS NULL THEN
    RETURN QUERY SELECT false, NULL::BIGINT, 'INVALID_DELTA'::TEXT;
    RETURN;
  END IF;

  UPDATE public.users
  SET farm_essence = COALESCE(farm_essence, 0) + p_delta,
      updated_at = NOW()
  WHERE user_id = p_user_id
    AND (p_delta >= 0 OR COALESCE(farm_essence, 0) + p_delta >= 0)
  RETURNING farm_essence INTO v_new_bal;

  IF FOUND THEN
    RETURN QUERY SELECT true, v_new_bal, NULL::TEXT;
    RETURN;
  END IF;

  SELECT farm_essence INTO v_cur_bal
  FROM public.users
  WHERE user_id = p_user_id;

  IF NOT FOUND THEN
    RETURN QUERY SELECT false, NULL::BIGINT, 'USER_NOT_FOUND'::TEXT;
    RETURN;
  END IF;

  RETURN QUERY SELECT false, COALESCE(v_cur_bal, 0), 'INSUFFICIENT_FARM_ESSENCE'::TEXT;
END;
$$;`,

    // ==================== TRACK 5: AI MENTION 3-TIER MEMORY ====================
    `CREATE TABLE IF NOT EXISTS public.ai_chat_messages (
  id BIGSERIAL PRIMARY KEY,
  channel_id TEXT NOT NULL,
  message_id TEXT,
  user_id TEXT NOT NULL,
  author_name TEXT,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  reply_to_message_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`,

    `ALTER TABLE public.ai_chat_messages
  ADD COLUMN IF NOT EXISTS channel_id TEXT,
  ADD COLUMN IF NOT EXISTS message_id TEXT,
  ADD COLUMN IF NOT EXISTS user_id TEXT,
  ADD COLUMN IF NOT EXISTS author_name TEXT,
  ADD COLUMN IF NOT EXISTS role TEXT,
  ADD COLUMN IF NOT EXISTS content TEXT,
  ADD COLUMN IF NOT EXISTS reply_to_message_id TEXT,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();`,

    `CREATE INDEX IF NOT EXISTS idx_ai_chat_messages_channel_created
  ON public.ai_chat_messages (channel_id, created_at DESC);`,

    `CREATE INDEX IF NOT EXISTS idx_ai_chat_messages_user_created
  ON public.ai_chat_messages (user_id, created_at DESC);`,

    `CREATE INDEX IF NOT EXISTS idx_ai_chat_messages_message_id
  ON public.ai_chat_messages (message_id);`,

    `CREATE TABLE IF NOT EXISTS public.ai_user_memory (
  user_id TEXT PRIMARY KEY,
  facts_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  summary TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`,

    `ALTER TABLE public.ai_user_memory
  ADD COLUMN IF NOT EXISTS facts_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS summary TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();`,

    // ==================== TRACK 6: LINH NGU TRI (FISH POND) ====================
    `ALTER TABLE public.user_fishing_profiles
  ADD COLUMN IF NOT EXISTS pond_slots_unlocked INTEGER NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS pond_slots_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS pond_harvest_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS pond_exchange_date TEXT,
  ADD COLUMN IF NOT EXISTS pond_exchange_lt_today INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pond_exchange_np_today INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pond_death_log_json JSONB NOT NULL DEFAULT '[]'::jsonb;`,

    // ==================== GRANTS & PERMISSIONS ====================
    `GRANT ALL PRIVILEGES ON TABLE public.ai_chat_messages, public.ai_user_memory TO postgres;`,
    `GRANT USAGE, SELECT, UPDATE ON SEQUENCE public.ai_chat_messages_id_seq TO postgres;`,

    `DO $$
DECLARE
  r TEXT;
BEGIN
  FOREACH r IN ARRAY ARRAY['service_role', 'authenticated', 'anon'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT ALL ON TABLE public.ai_chat_messages, public.ai_user_memory TO %I', r);
      EXECUTE format('GRANT USAGE, SELECT, UPDATE ON SEQUENCE public.ai_chat_messages_id_seq TO %I', r);
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.rpc_adjust_user_farm_essence(TEXT, BIGINT) TO %I', r);
    END IF;
  END LOOP;
END $$;`,
  ].join('\n\n');
}

function parseCliArgs(argv = []) {
  let target = 'legacy';
  let apply = false;
  let pgUrl = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--apply') apply = true;
    else if (arg === '--dry-run') apply = false;
    else if (arg === '--target' && argv[i + 1]) target = argv[++i];
    else if (arg.startsWith('--target=')) target = arg.slice('--target='.length);
    else if (arg === '--pg-url' && argv[i + 1]) pgUrl = argv[++i];
    else if (arg.startsWith('--pg-url=')) pgUrl = arg.slice('--pg-url='.length);
  }
  return { target: String(target || 'legacy').trim().toLowerCase(), apply, pgUrl };
}

function assertSafeTargetResolution(opts, env = process.env) {
  if (!opts.apply) return;
  if (opts.pgUrl && String(opts.pgUrl).trim()) return;
  const nodeRole = String(env?.NODE_ROLE || '').trim().toLowerCase();
  const legacyPgUrl = String(env?.LOCAL_LEGACY_PG_URL || '').trim();
  if (opts.target === 'legacy' && nodeRole === 'tuf' && !legacyPgUrl) {
    throw new Error(
      'Refusing silent --target legacy -> 127.0.0.1:5432 fallback when NODE_ROLE=tuf and LOCAL_LEGACY_PG_URL is unset. Set LOCAL_LEGACY_PG_URL or pass --pg-url explicitly.',
    );
  }
}

async function connectPgWithFallback(candidates) {
  let lastErr;
  for (const cand of candidates) {
    const client = new Client(
      cand.ssl ? { connectionString: cand.connectionString, ssl: cand.ssl } : { connectionString: cand.connectionString },
    );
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

export async function runMigration(argv = process.argv.slice(2), runtimeOpts = {}) {
  const opts = parseCliArgs(argv);
  if (!['legacy', 'tuf', 'supa'].includes(opts.target)) {
    throw new Error(`Invalid --target "${opts.target}". Expected legacy | tuf | supa`);
  }
  const env = runtimeOpts.env || process.env;
  const sql = buildVer23Sql();

  if (!opts.apply) {
    return {
      mode: 'dry-run',
      target: opts.target,
      bytes: Buffer.byteLength(sql, 'utf8'),
      syncTriggerReminder: `node scripts/migrate_v2_2_sync_triggers.mjs --target ${opts.target} --apply`,
      sql,
    };
  }

  assertSafeTargetResolution(opts, env);

  const candidates = resolveTargetPgCandidates(opts.target, { env, pgUrl: opts.pgUrl, apply: opts.apply });
  const client = await connectPgWithFallback(candidates);
  try {
    await client.query('BEGIN');
    await client.query(sql);
    await client.query('COMMIT');
    await client.query("NOTIFY pgrst, 'reload schema';").catch(() => {});
    const syncTriggerReminder = `node scripts/migrate_v2_2_sync_triggers.mjs --target ${opts.target} --apply`;
    console.log(
      `[migrate_v2_3_ver23_all] REMINDER: Run "${syncTriggerReminder}" to attach 3-node sync triggers to public.ai_user_memory and Ver 2.3 columns.`,
    );
    return {
      mode: 'apply',
      target: opts.target,
      applied: true,
      syncTriggerReminder,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    await client.end().catch(() => {});
  }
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
      console.log('[migrate_v2_3_ver23_all] OK:', JSON.stringify(res, null, 2));
    })
    .catch((err) => {
      console.error('[migrate_v2_3_ver23_all] FAILED:', err?.message || String(err));
      process.exit(1);
    });
}
