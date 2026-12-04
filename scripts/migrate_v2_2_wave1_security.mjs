/**
 * scripts/migrate_v2_2_wave1_security.mjs
 *
 * Ver 2.2 Wave 1 Security & Atomic Ledger Migration:
 *  - Drops obsolete uq_explorer_active_user index if present
 *  - Adds grace_free_lt BIGINT NOT NULL DEFAULT 0 to public.user_pets
 *  - Adds idx_gift_logs_receiver_date on public.gift_logs (receiver_id, gift_date)
 *  - Creates public.rpc_adjust_user_lt(TEXT, BIGINT)
 *  - Creates public.rpc_adjust_inventory_qty(TEXT, TEXT, TEXT, INTEGER, INTEGER)
 *  - Updates public.rpc_quanli_deposit_pet_wallet(TEXT, BIGINT, BIGINT, TEXT) with grace_free_lt tracking
 *
 * Usage:
 *   node scripts/migrate_v2_2_wave1_security.mjs --target legacy --dry-run
 *   node scripts/migrate_v2_2_wave1_security.mjs --target tuf --apply
 *   node scripts/migrate_v2_2_wave1_security.mjs --target supa --apply
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import 'dotenv/config';
import { resolveTargetPgCandidates } from './migrate_v2_2_sync_triggers.mjs';

const { Client } = pg;
const __filename = fileURLToPath(import.meta.url);

export function buildWave1SecuritySql() {
  return [
    `DROP INDEX IF EXISTS public.uq_explorer_active_user;`,

    `ALTER TABLE public.user_pets ADD COLUMN IF NOT EXISTS grace_free_lt BIGINT NOT NULL DEFAULT 0;`,

    `CREATE INDEX IF NOT EXISTS idx_gift_logs_receiver_date ON public.gift_logs (receiver_id, gift_date);`,

    `CREATE OR REPLACE FUNCTION public.rpc_adjust_user_lt(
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
  SET linh_thach = COALESCE(linh_thach, 0) + p_delta,
      updated_at = NOW()
  WHERE user_id = p_user_id
    AND (p_delta >= 0 OR COALESCE(linh_thach, 0) + p_delta >= 0)
  RETURNING linh_thach INTO v_new_bal;

  IF FOUND THEN
    RETURN QUERY SELECT true, v_new_bal, NULL::TEXT;
    RETURN;
  END IF;

  SELECT linh_thach INTO v_cur_bal
  FROM public.users
  WHERE user_id = p_user_id;

  IF NOT FOUND THEN
    RETURN QUERY SELECT false, NULL::BIGINT, 'USER_NOT_FOUND'::TEXT;
    RETURN;
  END IF;

  RETURN QUERY SELECT false, COALESCE(v_cur_bal, 0), 'INSUFFICIENT_LT'::TEXT;
END;
$$;`,

    `CREATE OR REPLACE FUNCTION public.rpc_adjust_inventory_qty(
  p_user_id TEXT,
  p_item_id TEXT,
  p_item_category TEXT,
  p_delta INTEGER,
  p_max_stack INTEGER DEFAULT NULL
) RETURNS TABLE(ok BOOLEAN, new_qty INTEGER, error TEXT)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cur_qty INTEGER;
  v_new_qty INTEGER;
  v_cat TEXT;
BEGIN
  IF p_user_id IS NULL OR btrim(p_user_id) = '' OR p_item_id IS NULL OR btrim(p_item_id) = '' OR p_delta IS NULL THEN
    RETURN QUERY SELECT false, 0, 'INVALID_INPUT'::TEXT;
    RETURN;
  END IF;

  v_cat := COALESCE(NULLIF(btrim(p_item_category), ''), 'consumable');

  SELECT quantity INTO v_cur_qty
  FROM public.user_inventory
  WHERE user_id = p_user_id AND item_id = p_item_id
  FOR UPDATE;

  IF NOT FOUND THEN
    IF p_delta < 0 THEN
      RETURN QUERY SELECT false, 0, 'INSUFFICIENT_QTY'::TEXT;
      RETURN;
    END IF;
    IF p_delta = 0 THEN
      RETURN QUERY SELECT true, 0, NULL::TEXT;
      RETURN;
    END IF;
    IF p_max_stack IS NOT NULL AND p_delta > p_max_stack THEN
      RETURN QUERY SELECT false, 0, 'EXCEEDS_MAX_STACK'::TEXT;
      RETURN;
    END IF;

    INSERT INTO public.user_inventory (user_id, item_id, item_category, quantity, updated_at)
    VALUES (p_user_id, p_item_id, v_cat, p_delta, NOW())
    ON CONFLICT (user_id, item_id) DO UPDATE
      SET quantity = COALESCE(public.user_inventory.quantity, 0) + EXCLUDED.quantity,
          item_category = COALESCE(NULLIF(btrim(EXCLUDED.item_category), ''), public.user_inventory.item_category),
          updated_at = NOW()
    RETURNING quantity INTO v_new_qty;

    IF p_max_stack IS NOT NULL AND v_new_qty > p_max_stack THEN
      RAISE EXCEPTION 'EXCEEDS_MAX_STACK';
    END IF;

    RETURN QUERY SELECT true, v_new_qty, NULL::TEXT;
    RETURN;
  END IF;

  v_new_qty := COALESCE(v_cur_qty, 0) + p_delta;
  IF v_new_qty < 0 THEN
    RETURN QUERY SELECT false, COALESCE(v_cur_qty, 0), 'INSUFFICIENT_QTY'::TEXT;
    RETURN;
  END IF;
  IF p_delta > 0 AND p_max_stack IS NOT NULL AND v_new_qty > p_max_stack THEN
    RETURN QUERY SELECT false, COALESCE(v_cur_qty, 0), 'EXCEEDS_MAX_STACK'::TEXT;
    RETURN;
  END IF;

  IF v_new_qty <= 0 THEN
    DELETE FROM public.user_inventory
    WHERE user_id = p_user_id AND item_id = p_item_id;
    RETURN QUERY SELECT true, 0, NULL::TEXT;
    RETURN;
  END IF;

  UPDATE public.user_inventory
  SET quantity = v_new_qty,
      item_category = COALESCE(NULLIF(btrim(p_item_category), ''), item_category),
      updated_at = NOW()
  WHERE user_id = p_user_id AND item_id = p_item_id;

  RETURN QUERY SELECT true, v_new_qty, NULL::TEXT;
EXCEPTION
  WHEN OTHERS THEN
    IF SQLERRM = 'EXCEEDS_MAX_STACK' THEN
      SELECT quantity INTO v_cur_qty
      FROM public.user_inventory
      WHERE user_id = p_user_id AND item_id = p_item_id;
      RETURN QUERY SELECT false, COALESCE(v_cur_qty, 0), 'EXCEEDS_MAX_STACK'::TEXT;
    ELSE
      RAISE;
    END IF;
END;
$$;`,

    `CREATE OR REPLACE FUNCTION public.rpc_quanli_deposit_pet_wallet(
  p_user_id TEXT,
  p_pet_id BIGINT,
  p_amount_lt BIGINT,
  p_mode TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_lt BIGINT;
  v_pet RECORD;
  v_new_user_lt BIGINT;
  v_new_wallet_lt BIGINT;
  v_new_grace_free_lt BIGINT := 0;
  v_fee_lt BIGINT := 0;
  v_net_lt BIGINT := 0;
BEGIN
  IF p_user_id IS NULL OR btrim(p_user_id) = '' OR p_pet_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INVALID_INPUT');
  END IF;

  IF p_mode IS NULL OR p_mode NOT IN ('deposit', 'withdraw_free', 'withdraw_emergency') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INVALID_MODE');
  END IF;

  IF p_amount_lt IS NULL OR p_amount_lt <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INVALID_AMOUNT');
  END IF;

  -- Lock order 1: users
  SELECT linh_thach INTO v_user_lt
  FROM public.users
  WHERE user_id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'USER_NOT_FOUND');
  END IF;

  -- Lock order 2: user_pets ORDER BY pet_id ASC
  SELECT pet_id, wallet_lt, last_deposit_at, last_withdraw_at, COALESCE(grace_free_lt, 0) AS grace_free_lt
  INTO v_pet
  FROM public.user_pets
  WHERE pet_id = p_pet_id AND user_id = p_user_id
  ORDER BY pet_id ASC
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'PET_NOT_FOUND');
  END IF;

  IF p_mode = 'deposit' THEN
    IF COALESCE(v_user_lt, 0) < p_amount_lt THEN
      RETURN jsonb_build_object(
        'ok', false,
        'error', 'INSUFFICIENT_USER_LT',
        'user_linh_thach', COALESCE(v_user_lt, 0)
      );
    END IF;

    v_new_user_lt := COALESCE(v_user_lt, 0) - p_amount_lt;
    v_new_wallet_lt := COALESCE(v_pet.wallet_lt, 0) + p_amount_lt;
    v_net_lt := p_amount_lt;
    IF v_pet.last_deposit_at IS NOT NULL AND (NOW() - v_pet.last_deposit_at) <= INTERVAL '10 minutes' THEN
      v_new_grace_free_lt := COALESCE(v_pet.grace_free_lt, 0) + p_amount_lt;
    ELSE
      v_new_grace_free_lt := p_amount_lt;
    END IF;

    UPDATE public.users
    SET linh_thach = v_new_user_lt,
        updated_at = NOW()
    WHERE user_id = p_user_id;

    UPDATE public.user_pets
    SET wallet_lt = v_new_wallet_lt,
        grace_free_lt = v_new_grace_free_lt,
        last_deposit_at = NOW()
    WHERE pet_id = p_pet_id;
  ELSE
    -- Withdraw modes transfer only between user_pets.wallet_lt and users.linh_thach
    IF COALESCE(v_pet.wallet_lt, 0) < p_amount_lt THEN
      RETURN jsonb_build_object(
        'ok', false,
        'error', 'INSUFFICIENT_PET_WALLET',
        'pet_wallet_lt', COALESCE(v_pet.wallet_lt, 0)
      );
    END IF;

    IF p_mode = 'withdraw_free' THEN
      IF v_pet.last_deposit_at IS NULL OR (NOW() - v_pet.last_deposit_at) > INTERVAL '10 minutes' THEN
        RETURN jsonb_build_object(
          'ok', false,
          'error', 'GRACE_WINDOW_EXPIRED',
          'pet_wallet_lt', COALESCE(v_pet.wallet_lt, 0),
          'grace_free_lt', COALESCE(v_pet.grace_free_lt, 0)
        );
      END IF;
      IF COALESCE(v_pet.grace_free_lt, 0) < p_amount_lt THEN
        RETURN jsonb_build_object(
          'ok', false,
          'error', 'INSUFFICIENT_GRACE_FREE_LT',
          'pet_wallet_lt', COALESCE(v_pet.wallet_lt, 0),
          'grace_free_lt', COALESCE(v_pet.grace_free_lt, 0)
        );
      END IF;
      v_fee_lt := 0;
      v_new_wallet_lt := COALESCE(v_pet.wallet_lt, 0) - p_amount_lt;
      v_new_grace_free_lt := GREATEST(0, COALESCE(v_pet.grace_free_lt, 0) - p_amount_lt);
    ELSE
      v_fee_lt := LEAST(p_amount_lt, GREATEST(1, FLOOR(p_amount_lt * 0.05)::BIGINT));
      v_new_wallet_lt := COALESCE(v_pet.wallet_lt, 0) - p_amount_lt;
      v_new_grace_free_lt := LEAST(COALESCE(v_pet.grace_free_lt, 0), v_new_wallet_lt);
    END IF;

    v_net_lt := p_amount_lt - v_fee_lt;
    v_new_user_lt := COALESCE(v_user_lt, 0) + v_net_lt;

    UPDATE public.users
    SET linh_thach = v_new_user_lt,
        updated_at = NOW()
    WHERE user_id = p_user_id;

    UPDATE public.user_pets
    SET wallet_lt = v_new_wallet_lt,
        grace_free_lt = v_new_grace_free_lt,
        last_withdraw_at = CASE
          WHEN p_mode = 'withdraw_emergency' THEN NOW()
          ELSE last_withdraw_at
        END
    WHERE pet_id = p_pet_id;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'mode', p_mode,
    'pet_id', p_pet_id,
    'amount_lt', p_amount_lt,
    'fee_lt', v_fee_lt,
    'net_lt', v_net_lt,
    'user_linh_thach', v_new_user_lt,
    'pet_wallet_lt', v_new_wallet_lt,
    'grace_free_lt', v_new_grace_free_lt
  );
END;
$$;`,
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
  return { target: target.toLowerCase(), apply, pgUrl };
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

export async function runMigration(argv = process.argv.slice(2)) {
  const opts = parseCliArgs(argv);
  const sql = buildWave1SecuritySql();

  if (!opts.apply) {
    return {
      mode: 'dry-run',
      target: opts.target,
      bytes: Buffer.byteLength(sql, 'utf8'),
      sql,
    };
  }

  const candidates = resolveTargetPgCandidates(opts.target, { pgUrl: opts.pgUrl });
  const client = await connectPgWithFallback(candidates);
  try {
    await client.query('BEGIN');
    await client.query(sql);
    await client.query('COMMIT');
    await client.query("NOTIFY pgrst, 'reload schema';").catch(() => {});
    return {
      mode: 'apply',
      target: opts.target,
      applied: true,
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
      console.log('[migrate_v2_2_wave1_security] OK:', JSON.stringify(res, null, 2));
    })
    .catch((err) => {
      console.error('[migrate_v2_2_wave1_security] FAILED:', err?.message || String(err));
      process.exit(1);
    });
}
