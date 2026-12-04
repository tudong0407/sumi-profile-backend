/**
 * scripts/migrate_v2_0_quanli.mjs
 * Migration DB cho SuMi Family Ver 2.0 — Hệ Sinh Thái /quanli (Mặc định --dry-run; truyền --apply để ghi DB):
 *   1. Bảng public.user_shops, public.user_shop_staff, public.user_quanli_profiles, public.shop_market_hourly_pool
 *   2. Bổ sung 13 cột Ví Tiêu Vặt / Độ Khó Chịu / Quà Mang Về trên public.user_pets
 *   3. 4 Atomic PL/pgSQL RPCs tuân thủ thứ tự khóa cứng:
 *      users -> user_quanli_profiles -> user_pets ORDER BY pet_id ASC -> user_shops ORDER BY shop_id ASC -> shop_market_hourly_pool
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

export function buildV20QuanliDdlStatements() {
  return [
    `CREATE TABLE IF NOT EXISTS public.user_shops (
      shop_id BIGSERIAL PRIMARY KEY,
      user_id VARCHAR(32) NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
      slot_index SMALLINT NOT NULL CHECK (slot_index BETWEEN 1 AND 4),
      shop_type VARCHAR(32) NOT NULL,
      eff_level SMALLINT NOT NULL DEFAULT 1 CHECK (eff_level BETWEEN 1 AND 10),
      rep_level SMALLINT NOT NULL DEFAULT 1 CHECK (rep_level BETWEEN 1 AND 10),
      cap_level SMALLINT NOT NULL DEFAULT 1 CHECK (cap_level BETWEEN 1 AND 10),
      pending_lt BIGINT NOT NULL DEFAULT 0 CHECK (pending_lt >= 0),
      pending_visits_count INT NOT NULL DEFAULT 0,
      total_earned_lt BIGINT NOT NULL DEFAULT 0,
      total_visits BIGINT NOT NULL DEFAULT 0,
      supply_tier SMALLINT NOT NULL DEFAULT 0 CHECK (supply_tier BETWEEN 0 AND 3),
      supply_expires_at TIMESTAMPTZ,
      recent_visits JSONB NOT NULL DEFAULT '[]'::jsonb,
      last_switched_at TIMESTAMPTZ,
      last_settled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_claimed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (user_id, slot_index),
      UNIQUE (user_id, shop_type)
    );`,

    `CREATE INDEX IF NOT EXISTS idx_user_shops_shop_type
      ON public.user_shops (shop_type);`,

    `CREATE TABLE IF NOT EXISTS public.user_shop_staff (
      shop_id BIGINT NOT NULL REFERENCES public.user_shops(shop_id) ON DELETE CASCADE,
      slot_pos SMALLINT NOT NULL CHECK (slot_pos IN (1, 2)),
      pet_id BIGINT NOT NULL UNIQUE REFERENCES public.user_pets(pet_id) ON DELETE CASCADE,
      assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (shop_id, slot_pos)
    );`,

    `CREATE TABLE IF NOT EXISTS public.user_quanli_profiles (
      user_id VARCHAR(32) PRIMARY KEY REFERENCES public.users(user_id) ON DELETE CASCADE,
      locked_pet_wallet_lt BIGINT NOT NULL DEFAULT 0 CHECK (locked_pet_wallet_lt >= 0),
      vacation_mode BOOLEAN NOT NULL DEFAULT FALSE,
      vacation_started_at TIMESTAMPTZ,
      peak_active_pet_id BIGINT,
      peak_active_rarity_key VARCHAR(32),
      peak_active_date TEXT,
      last_quanli_bond_date TEXT,
      guestbook_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      unlocked_merchant_titles JSONB NOT NULL DEFAULT '[]'::jsonb,
      merchant_score BIGINT NOT NULL DEFAULT 0,
      free_switch_used BOOLEAN NOT NULL DEFAULT FALSE,
      selected_slot_index SMALLINT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,

    `ALTER TABLE public.user_pets
      ADD COLUMN IF NOT EXISTS discontent SMALLINT NOT NULL DEFAULT 0 CHECK (discontent BETWEEN 0 AND 100),
      ADD COLUMN IF NOT EXISTS wallet_lt BIGINT NOT NULL DEFAULT 0 CHECK (wallet_lt >= 0),
      ADD COLUMN IF NOT EXISTS auto_allowance_mode VARCHAR(16) NOT NULL DEFAULT 'off',
      ADD COLUMN IF NOT EXISTS auto_allowance_daily BIGINT NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS auto_allowance_last_date TEXT,
      ADD COLUMN IF NOT EXISTS last_deposit_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS last_withdraw_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS total_spent_lt BIGINT NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS last_shopping_settled_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS last_shop_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
      ADD COLUMN IF NOT EXISTS daily_shop_bond_date TEXT,
      ADD COLUMN IF NOT EXISTS daily_shop_bond_pts SMALLINT NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS active_souvenir_buffs JSONB NOT NULL DEFAULT '[]'::jsonb;`,

    `CREATE TABLE IF NOT EXISTS public.shop_market_hourly_pool (
      hour_epoch BIGINT NOT NULL,
      shop_type VARCHAR(32) NOT NULL,
      real_pet_visits INT NOT NULL DEFAULT 0,
      real_pet_spend_lt BIGINT NOT NULL DEFAULT 0,
      active_shop_count INT NOT NULL DEFAULT 1 CHECK (active_shop_count >= 1),
      top_vip_visitors JSONB NOT NULL DEFAULT '[]'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (hour_epoch, shop_type)
    );`,

    // RPC 1: Claim shop revenue atomically with strict lock order & CAS on last_settled_at
    `CREATE OR REPLACE FUNCTION public.rpc_quanli_claim_shop(
      p_user_id TEXT,
      p_shop_id BIGINT,
      p_expected_settled_at TIMESTAMPTZ,
      p_new_settled_at TIMESTAMPTZ,
      p_delta_lt BIGINT,
      p_delta_visits INT,
      p_recent_visits JSONB,
      p_merchant_delta BIGINT,
      p_guestbook_patch JSONB
    ) RETURNS JSONB
    LANGUAGE plpgsql
    SECURITY INVOKER
    SET search_path = public, pg_temp
    AS $$
    DECLARE
      v_user_lt BIGINT;
      v_profile RECORD;
      v_shop RECORD;
      v_now TIMESTAMPTZ := date_trunc('milliseconds', COALESCE(p_new_settled_at, NOW()));
      v_delta_lt BIGINT := COALESCE(p_delta_lt, 0);
      v_delta_visits INT := COALESCE(p_delta_visits, 0);
      v_merchant_delta BIGINT := COALESCE(p_merchant_delta, 0);
      v_claim_lt BIGINT;
      v_claim_visits INT;
      v_new_user_lt BIGINT;
      v_new_total_earned BIGINT;
      v_new_total_visits BIGINT;
      v_new_merchant_score BIGINT;
      v_next_recent JSONB;
      v_next_guestbook JSONB;
      v_gb_key TEXT;
      v_gb_patch_val JSONB;
      v_gb_cur_val JSONB;
      v_gb_cur_obj JSONB;
      v_gb_visits BIGINT;
      v_gb_tip_lt BIGINT;
      v_gb_merged JSONB;
    BEGIN
      IF p_user_id IS NULL OR btrim(p_user_id) = '' OR p_shop_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'error', 'INVALID_INPUT');
      END IF;

      IF v_delta_lt < 0 OR v_delta_visits < 0 OR v_merchant_delta < 0 THEN
        RETURN jsonb_build_object('ok', false, 'error', 'INVALID_DELTA');
      END IF;

      -- Lock order 1: users
      SELECT linh_thach INTO v_user_lt
      FROM public.users
      WHERE user_id = p_user_id
      FOR UPDATE;

      IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'error', 'USER_NOT_FOUND');
      END IF;

      -- Lock order 2: user_quanli_profiles
      INSERT INTO public.user_quanli_profiles (user_id)
      VALUES (p_user_id)
      ON CONFLICT (user_id) DO NOTHING;

      SELECT merchant_score, guestbook_json
      INTO v_profile
      FROM public.user_quanli_profiles
      WHERE user_id = p_user_id
      FOR UPDATE;

      -- Lock order 3: user_shops ORDER BY shop_id ASC
      SELECT *
      INTO v_shop
      FROM public.user_shops
      WHERE shop_id = p_shop_id AND user_id = p_user_id
      ORDER BY shop_id ASC
      FOR UPDATE;

      IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'error', 'SHOP_NOT_FOUND');
      END IF;

      -- Optimistic CAS check on last_settled_at (millisecond-aligned for JS Date / Supabase JSON parity)
      IF p_expected_settled_at IS NULL
         OR date_trunc('milliseconds', v_shop.last_settled_at) IS DISTINCT FROM date_trunc('milliseconds', p_expected_settled_at) THEN
        RETURN jsonb_build_object(
          'ok', false,
          'error', 'CAS_MISMATCH',
          'current_settled_at', v_shop.last_settled_at
        );
      END IF;

      IF p_new_settled_at IS NULL AND v_now <= date_trunc('milliseconds', v_shop.last_settled_at) THEN
        v_now := date_trunc('milliseconds', v_shop.last_settled_at) + INTERVAL '1 millisecond';
      END IF;

      v_claim_lt := COALESCE(v_shop.pending_lt, 0) + v_delta_lt;
      v_claim_visits := COALESCE(v_shop.pending_visits_count, 0) + v_delta_visits;
      v_new_user_lt := COALESCE(v_user_lt, 0) + v_claim_lt;
      v_new_total_earned := COALESCE(v_shop.total_earned_lt, 0) + v_claim_lt;
      v_new_total_visits := COALESCE(v_shop.total_visits, 0) + v_claim_visits;
      v_new_merchant_score := COALESCE(v_profile.merchant_score, 0) + v_merchant_delta;

      IF p_recent_visits IS NOT NULL AND jsonb_typeof(p_recent_visits) = 'array' THEN
        IF jsonb_array_length(p_recent_visits) > 20 THEN
          SELECT COALESCE(jsonb_agg(elem), '[]'::jsonb)
          INTO v_next_recent
          FROM (
            SELECT elem
            FROM jsonb_array_elements(p_recent_visits) WITH ORDINALITY AS t(elem, ord)
            ORDER BY ord ASC
            LIMIT 20
          ) sub;
        ELSE
          v_next_recent := p_recent_visits;
        END IF;
      ELSE
        v_next_recent := COALESCE(v_shop.recent_visits, '[]'::jsonb);
      END IF;

      v_next_guestbook := COALESCE(v_profile.guestbook_json, '{}'::jsonb);
      IF p_guestbook_patch IS NOT NULL AND jsonb_typeof(p_guestbook_patch) = 'object' THEN
        FOR v_gb_key, v_gb_patch_val IN
          SELECT key, value FROM jsonb_each(p_guestbook_patch)
        LOOP
          v_gb_cur_val := v_next_guestbook -> v_gb_key;
          IF jsonb_typeof(v_gb_patch_val) = 'object' THEN
            v_gb_cur_obj := CASE
              WHEN jsonb_typeof(v_gb_cur_val) = 'object' THEN v_gb_cur_val
              ELSE '{}'::jsonb
            END;
            v_gb_visits := COALESCE((v_gb_cur_obj ->> 'visits')::NUMERIC::BIGINT, 0)
                         + COALESCE(
                             (v_gb_patch_val ->> 'visits_delta')::NUMERIC::BIGINT,
                             (v_gb_patch_val ->> 'visits')::NUMERIC::BIGINT,
                             0
                           );
            v_gb_tip_lt := COALESCE((v_gb_cur_obj ->> 'tip_lt')::NUMERIC::BIGINT, 0)
                         + COALESCE(
                             (v_gb_patch_val ->> 'tip_delta')::NUMERIC::BIGINT,
                             (v_gb_patch_val ->> 'tip_lt')::NUMERIC::BIGINT,
                             (v_gb_patch_val ->> 'tips')::NUMERIC::BIGINT,
                             0
                           );
            v_gb_merged := v_gb_cur_obj
              || (v_gb_patch_val - 'visits_delta' - 'tip_delta' - 'tips')
              || jsonb_build_object('visits', v_gb_visits, 'tip_lt', v_gb_tip_lt);
            v_next_guestbook := jsonb_set(v_next_guestbook, ARRAY[v_gb_key], v_gb_merged, true);
          ELSIF jsonb_typeof(v_gb_patch_val) = 'number' THEN
            v_gb_visits := CASE
              WHEN jsonb_typeof(v_gb_cur_val) = 'number' THEN (v_gb_cur_val #>> '{}')::NUMERIC::BIGINT
              ELSE 0
            END + (v_gb_patch_val #>> '{}')::NUMERIC::BIGINT;
            v_next_guestbook := jsonb_set(v_next_guestbook, ARRAY[v_gb_key], to_jsonb(v_gb_visits), true);
          ELSE
            v_next_guestbook := jsonb_set(v_next_guestbook, ARRAY[v_gb_key], v_gb_patch_val, true);
          END IF;
        END LOOP;
      END IF;

      UPDATE public.users
      SET linh_thach = v_new_user_lt,
          updated_at = NOW()
      WHERE user_id = p_user_id;

      UPDATE public.user_quanli_profiles
      SET merchant_score = v_new_merchant_score,
          guestbook_json = v_next_guestbook,
          updated_at = NOW()
      WHERE user_id = p_user_id;

      UPDATE public.user_shops
      SET pending_lt = 0,
          pending_visits_count = 0,
          total_earned_lt = v_new_total_earned,
          total_visits = v_new_total_visits,
          recent_visits = v_next_recent,
          last_settled_at = v_now,
          last_claimed_at = v_now
      WHERE shop_id = p_shop_id;

      RETURN jsonb_build_object(
        'ok', true,
        'shop_id', p_shop_id,
        'claimed_lt', v_claim_lt,
        'claimed_visits', v_claim_visits,
        'new_user_linh_thach', v_new_user_lt,
        'total_earned_lt', v_new_total_earned,
        'total_visits', v_new_total_visits,
        'last_settled_at', v_now,
        'last_claimed_at', v_now,
        'merchant_score', v_new_merchant_score,
        'guestbook_json', v_next_guestbook
      );
    END;
    $$;`,

    // RPC 2: Atomic pet wallet deposit / withdraw (NEVER touches locked_pet_wallet_lt!)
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
      SELECT pet_id, wallet_lt, last_deposit_at, last_withdraw_at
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

        UPDATE public.users
        SET linh_thach = v_new_user_lt,
            updated_at = NOW()
        WHERE user_id = p_user_id;

        UPDATE public.user_pets
        SET wallet_lt = v_new_wallet_lt,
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

        IF p_mode = 'withdraw_emergency' THEN
          v_fee_lt := LEAST(p_amount_lt, GREATEST(1, FLOOR(p_amount_lt * 0.05)::BIGINT));
        ELSE
          v_fee_lt := 0;
        END IF;

        v_net_lt := p_amount_lt - v_fee_lt;
        v_new_wallet_lt := COALESCE(v_pet.wallet_lt, 0) - p_amount_lt;
        v_new_user_lt := COALESCE(v_user_lt, 0) + v_net_lt;

        UPDATE public.users
        SET linh_thach = v_new_user_lt,
            updated_at = NOW()
        WHERE user_id = p_user_id;

        UPDATE public.user_pets
        SET wallet_lt = v_new_wallet_lt,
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
        'pet_wallet_lt', v_new_wallet_lt
      );
    END;
    $$;`,

    // RPC 3: Settle pet daily/lazy shopping, wallets, cashback, bond, discontent, souvenirs, and market pool
    `CREATE OR REPLACE FUNCTION public.rpc_quanli_settle_pet_shopping(
      p_user_id TEXT,
      p_pet_id BIGINT,
      p_spend_locked BIGINT,
      p_spend_wallet BIGINT,
      p_cashback_lt BIGINT,
      p_bond_delta INT,
      p_bond_date TEXT,
      p_new_discontent SMALLINT,
      p_settled_at TIMESTAMPTZ,
      p_summary_json JSONB,
      p_souvenir_json JSONB,
      p_pool_hour BIGINT,
      p_pool_shop_type TEXT,
      p_pool_vip_entry JSONB
    ) RETURNS JSONB
    LANGUAGE plpgsql
    SECURITY INVOKER
    SET search_path = public, pg_temp
    AS $$
    DECLARE
      v_user_lt BIGINT;
      v_profile RECORD;
      v_pet RECORD;
      v_pool RECORD;
      v_spend_locked BIGINT := COALESCE(p_spend_locked, 0);
      v_spend_wallet BIGINT := COALESCE(p_spend_wallet, 0);
      v_cashback BIGINT := COALESCE(p_cashback_lt, 0);
      v_bond_delta INT := COALESCE(p_bond_delta, 0);
      v_settled_at TIMESTAMPTZ := date_trunc('milliseconds', COALESCE(p_settled_at, NOW()));
      v_new_discontent SMALLINT;
      v_new_user_lt BIGINT;
      v_new_locked_lt BIGINT;
      v_new_wallet_lt BIGINT;
      v_new_affection INT;
      v_new_daily_bond_date TEXT;
      v_new_daily_bond_pts SMALLINT;
      v_next_souvenirs JSONB;
      v_active_shop_count INT := 1;
      v_next_vips JSONB;
      v_has_pool BOOLEAN;
    BEGIN
      IF p_user_id IS NULL OR btrim(p_user_id) = '' OR p_pet_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'error', 'INVALID_INPUT');
      END IF;

      IF v_spend_locked < 0 OR v_spend_wallet < 0 OR v_cashback < 0 OR v_bond_delta < 0 THEN
        RETURN jsonb_build_object('ok', false, 'error', 'NEGATIVE_AMOUNT');
      END IF;

      -- Lock order 1: users
      SELECT linh_thach INTO v_user_lt
      FROM public.users
      WHERE user_id = p_user_id
      FOR UPDATE;

      IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'error', 'USER_NOT_FOUND');
      END IF;

      -- Lock order 2: user_quanli_profiles
      INSERT INTO public.user_quanli_profiles (user_id)
      VALUES (p_user_id)
      ON CONFLICT (user_id) DO NOTHING;

      SELECT locked_pet_wallet_lt
      INTO v_profile
      FROM public.user_quanli_profiles
      WHERE user_id = p_user_id
      FOR UPDATE;

      -- Lock order 3: user_pets ORDER BY pet_id ASC
      SELECT *
      INTO v_pet
      FROM public.user_pets
      WHERE pet_id = p_pet_id AND user_id = p_user_id
      ORDER BY pet_id ASC
      FOR UPDATE;

      IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'error', 'PET_NOT_FOUND');
      END IF;

      IF p_settled_at IS NOT NULL
         AND v_pet.last_shopping_settled_at IS NOT NULL
         AND date_trunc('milliseconds', v_pet.last_shopping_settled_at) >= date_trunc('milliseconds', p_settled_at) THEN
        RETURN jsonb_build_object(
          'ok', false,
          'error', 'ALREADY_SETTLED',
          'last_shopping_settled_at', v_pet.last_shopping_settled_at
        );
      END IF;

      IF COALESCE(v_profile.locked_pet_wallet_lt, 0) < v_spend_locked THEN
        RETURN jsonb_build_object(
          'ok', false,
          'error', 'INSUFFICIENT_LOCKED_WALLET',
          'locked_pet_wallet_lt', COALESCE(v_profile.locked_pet_wallet_lt, 0)
        );
      END IF;

      IF COALESCE(v_pet.wallet_lt, 0) < v_spend_wallet THEN
        RETURN jsonb_build_object(
          'ok', false,
          'error', 'INSUFFICIENT_PET_WALLET',
          'wallet_lt', COALESCE(v_pet.wallet_lt, 0)
        );
      END IF;

      v_has_pool := (
        p_pool_hour IS NOT NULL
        AND p_pool_shop_type IS NOT NULL
        AND btrim(p_pool_shop_type) <> ''
      );

      IF v_has_pool THEN
        -- MVCC snapshot count on user_shops before locking shop_market_hourly_pool (strict lock order)
        SELECT GREATEST(1, COUNT(*)::INT)
        INTO v_active_shop_count
        FROM public.user_shops
        WHERE shop_type = p_pool_shop_type;

        -- Lock order 5: shop_market_hourly_pool
        INSERT INTO public.shop_market_hourly_pool (hour_epoch, shop_type, active_shop_count)
        VALUES (p_pool_hour, p_pool_shop_type, v_active_shop_count)
        ON CONFLICT (hour_epoch, shop_type) DO NOTHING;

        SELECT *
        INTO v_pool
        FROM public.shop_market_hourly_pool
        WHERE hour_epoch = p_pool_hour AND shop_type = p_pool_shop_type
        FOR UPDATE;
      END IF;

      v_new_discontent := LEAST(100, GREATEST(0, COALESCE(p_new_discontent, v_pet.discontent, 0)))::SMALLINT;
      v_new_user_lt := COALESCE(v_user_lt, 0) + v_cashback;
      v_new_locked_lt := COALESCE(v_profile.locked_pet_wallet_lt, 0) - v_spend_locked;
      v_new_wallet_lt := COALESCE(v_pet.wallet_lt, 0) - v_spend_wallet;
      v_new_affection := LEAST(12000, COALESCE(v_pet.affection_points, 0) + v_bond_delta);

      IF p_bond_date IS NOT NULL AND btrim(p_bond_date) <> '' THEN
        v_new_daily_bond_date := p_bond_date;
        IF v_pet.daily_shop_bond_date IS DISTINCT FROM p_bond_date THEN
          v_new_daily_bond_pts := LEAST(32767, v_bond_delta)::SMALLINT;
        ELSE
          v_new_daily_bond_pts := LEAST(32767, COALESCE(v_pet.daily_shop_bond_pts, 0) + v_bond_delta)::SMALLINT;
        END IF;
      ELSE
        v_new_daily_bond_date := v_pet.daily_shop_bond_date;
        v_new_daily_bond_pts := LEAST(32767, COALESCE(v_pet.daily_shop_bond_pts, 0) + v_bond_delta)::SMALLINT;
      END IF;

      IF p_souvenir_json IS NULL THEN
        v_next_souvenirs := COALESCE(v_pet.active_souvenir_buffs, '[]'::jsonb);
      ELSIF jsonb_typeof(p_souvenir_json) = 'array' THEN
        v_next_souvenirs := p_souvenir_json;
      ELSIF jsonb_typeof(p_souvenir_json) = 'object' AND p_souvenir_json <> '{}'::jsonb THEN
        v_next_souvenirs := COALESCE(v_pet.active_souvenir_buffs, '[]'::jsonb) || jsonb_build_array(p_souvenir_json);
      ELSE
        v_next_souvenirs := COALESCE(v_pet.active_souvenir_buffs, '[]'::jsonb);
      END IF;

      UPDATE public.users
      SET linh_thach = v_new_user_lt,
          updated_at = NOW()
      WHERE user_id = p_user_id;

      UPDATE public.user_quanli_profiles
      SET locked_pet_wallet_lt = v_new_locked_lt,
          updated_at = NOW()
      WHERE user_id = p_user_id;

      UPDATE public.user_pets
      SET wallet_lt = v_new_wallet_lt,
          grace_free_lt = LEAST(COALESCE(grace_free_lt, 0), v_new_wallet_lt),
          discontent = v_new_discontent,
          total_spent_lt = COALESCE(total_spent_lt, 0) + v_spend_locked + v_spend_wallet,
          last_shopping_settled_at = v_settled_at,
          last_shop_summary = COALESCE(p_summary_json, last_shop_summary),
          daily_shop_bond_date = v_new_daily_bond_date,
          daily_shop_bond_pts = v_new_daily_bond_pts,
          affection_points = v_new_affection,
          active_souvenir_buffs = v_next_souvenirs
      WHERE pet_id = p_pet_id;

      IF v_has_pool THEN
        IF p_pool_vip_entry IS NOT NULL
           AND jsonb_typeof(p_pool_vip_entry) = 'object'
           AND p_pool_vip_entry <> '{}'::jsonb THEN
          SELECT COALESCE(jsonb_agg(elem), '[]'::jsonb)
          INTO v_next_vips
          FROM (
            SELECT elem
            FROM jsonb_array_elements(
              jsonb_build_array(p_pool_vip_entry) || COALESCE(v_pool.top_vip_visitors, '[]'::jsonb)
            ) WITH ORDINALITY AS t(elem, ord)
            ORDER BY ord ASC
            LIMIT 12
          ) sub;
        ELSE
          v_next_vips := COALESCE(v_pool.top_vip_visitors, '[]'::jsonb);
        END IF;

        UPDATE public.shop_market_hourly_pool
        SET real_pet_visits = COALESCE(real_pet_visits, 0) + 1,
            real_pet_spend_lt = COALESCE(real_pet_spend_lt, 0) + v_spend_locked + v_spend_wallet,
            active_shop_count = GREATEST(1, v_active_shop_count),
            top_vip_visitors = v_next_vips,
            updated_at = NOW()
        WHERE hour_epoch = p_pool_hour AND shop_type = p_pool_shop_type;
      END IF;

      RETURN jsonb_build_object(
        'ok', true,
        'pet_id', p_pet_id,
        'user_linh_thach', v_new_user_lt,
        'locked_pet_wallet_lt', v_new_locked_lt,
        'pet_wallet_lt', v_new_wallet_lt,
        'discontent', v_new_discontent,
        'affection_points', v_new_affection,
        'daily_shop_bond_date', v_new_daily_bond_date,
        'daily_shop_bond_pts', v_new_daily_bond_pts,
        'last_shopping_settled_at', v_settled_at,
        'active_souvenir_buffs', v_next_souvenirs
      );
    END;
    $$;`,

    // RPC 4: Atomic affection_points increment capped at p_max_pts
    `CREATE OR REPLACE FUNCTION public.rpc_quanli_atomic_bond_add(
      p_pet_id BIGINT,
      p_delta INT,
      p_max_pts INT
    ) RETURNS INT
    LANGUAGE plpgsql
    SECURITY INVOKER
    SET search_path = public, pg_temp
    AS $$
    DECLARE
      v_cur INT;
      v_max INT := GREATEST(0, COALESCE(p_max_pts, 12000));
      v_delta INT := GREATEST(0, COALESCE(p_delta, 0));
      v_next INT;
    BEGIN
      IF p_pet_id IS NULL THEN
        RAISE EXCEPTION 'INVALID_PET_ID';
      END IF;

      -- Lock order 3: user_pets ORDER BY pet_id ASC
      SELECT affection_points
      INTO v_cur
      FROM public.user_pets
      WHERE pet_id = p_pet_id
      ORDER BY pet_id ASC
      FOR UPDATE;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'PET_NOT_FOUND: %', p_pet_id;
      END IF;

      v_next := LEAST(v_max, COALESCE(v_cur, 0) + v_delta);

      UPDATE public.user_pets
      SET affection_points = v_next
      WHERE pet_id = p_pet_id;

      RETURN v_next;
    END;
    $$;`,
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
  const ddlStatements = buildV20QuanliDdlStatements();

  if (!isApply) {
    return {
      mode: 'dry-run',
      ddl_count: ddlStatements.length,
      ddl_preview: ddlStatements,
    };
  }

  const client = await connectWithFallback();
  try {
    await client.query('BEGIN');
    for (const sql of ddlStatements) {
      await client.query(sql);
    }
    await client.query('COMMIT');
    await client.query("NOTIFY pgrst, 'reload schema';").catch(() => {});

    const tables = await client.query(`
      SELECT
        to_regclass('public.user_shops') IS NOT NULL AS user_shops,
        to_regclass('public.user_shop_staff') IS NOT NULL AS user_shop_staff,
        to_regclass('public.user_quanli_profiles') IS NOT NULL AS user_quanli_profiles,
        to_regclass('public.shop_market_hourly_pool') IS NOT NULL AS shop_market_hourly_pool,
        to_regclass('public.idx_user_shops_shop_type') IS NOT NULL AS idx_user_shops_shop_type;
    `);
    const petCols = await client.query(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'user_pets'
        AND column_name IN (
          'discontent', 'wallet_lt', 'auto_allowance_mode', 'auto_allowance_daily',
          'auto_allowance_last_date', 'last_deposit_at', 'last_withdraw_at',
          'total_spent_lt', 'last_shopping_settled_at', 'last_shop_summary',
          'daily_shop_bond_date', 'daily_shop_bond_pts', 'active_souvenir_buffs'
        )
      ORDER BY column_name;
    `);
    const rpcs = await client.query(`
      SELECT p.proname
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.proname IN (
          'rpc_quanli_claim_shop',
          'rpc_quanli_deposit_pet_wallet',
          'rpc_quanli_settle_pet_shopping',
          'rpc_quanli_atomic_bond_add'
        )
      ORDER BY p.proname;
    `);

    return {
      mode: 'apply',
      ddl_count: ddlStatements.length,
      tables_verified: tables.rows[0],
      user_pets_columns_verified: petCols.rows.map((r) => r.column_name),
      rpcs_verified: rpcs.rows.map((r) => r.proname),
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    await client.end().catch(() => {});
  }
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isCli) {
  runMigration(process.argv.slice(2))
    .then((res) => {
      console.log('[migrate_v2_0_quanli] OK:', JSON.stringify(res, null, 2));
    })
    .catch((err) => {
      console.error('[migrate_v2_0_quanli] FAILED:', err?.message || String(err));
      process.exit(1);
    });
}
