/**
 * scripts/migrate_v2_6_expansion.mjs
 *
 * Idempotent DB Migration for SuMi Ver 2.6 Expansion (123 Cứu Cực Signature Relics & Đài Quay Trấn):
 *  - Adds `signature_stage INTEGER NOT NULL DEFAULT 1` on `public.user_pet_items`
 *  - Adds `signature_tickets INTEGER NOT NULL DEFAULT 0` and `signature_pity INTEGER NOT NULL DEFAULT 0` on `public.users`
 *  - Adds atomic RPCs `public.rpc_adjust_user_red_gold_crystals(TEXT, BIGINT)` and `public.rpc_adjust_user_signature_tickets(TEXT, BIGINT)`
 *  - Safe Fuyumi 3/3 Cứu Cực transition:
 *    + ONLY unequips old `weapon_mythic_1`, `gem_mythic_3`, `soul_mythic_1` (`equipped_to_pet = NULL, slot = NULL`) into Fuyumi's bag!
 *    + NEVER deletes old Tru Tiên items and NEVER releases them into public `/roll` (`drop_rate = 0`)!
 *    + Upserts Fuyumi's 3 exclusive Stage-3 Cứu Cực Signature Relics (`sig_weapon_cuu_vi_hong_ho`, `sig_gem_cuu_vi_hong_ho`, `sig_soul_cuu_vi_hong_ho`) equipped on `cuu_vi_hong_ho`.
 *
 * Usage:
 *   node scripts/migrate_v2_6_expansion.mjs --dry-run   (default — safe, prints SQL plan only)
 *   node scripts/migrate_v2_6_expansion.mjs --target tuf --apply
 *   node scripts/migrate_v2_6_expansion.mjs --target legacy --apply
 *   node scripts/migrate_v2_6_expansion.mjs --target supa --apply
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import 'dotenv/config';
import { resolveTargetPgCandidates } from './migrate_v2_2_sync_triggers.mjs';
import { FUYUMI_USER_ID, FUYUMI_LEGACY_TRU_TIEN_IDS, V26_FUYUMI_SIGNATURE_RELICS } from '../src/data/catalog.js';

const { Client } = pg;
const __filename = fileURLToPath(import.meta.url);

export const EARLY_V25_ACK_USER_IDS = Object.freeze([
  '1573994047905861674',
  '470996182072819723',
  '1027878267325272155',
  '941676836142874694',
  '994613794405896232',
  '618368652269453323',
  '821912616774664223',
]);

export const EARLY_V25_ACK_DELTA_BUNDLE = Object.freeze({
  linh_thach: 2000, // Already received +2,000 LT on early 2.5 ack -> exact remaining delta +2,000 LT (total 4,000 LT)
  red_gold_crystals: 15,
  items: Object.freeze([
    Object.freeze({ item_id: 'dungeon_reset_card', item_category: 'consumable', quantity: 1, ignore_cap: true, label: 'Thẻ Reset Bí Cảnh (/dungeon)' }),
    Object.freeze({ item_id: 'team_tower_reset_card', item_category: 'consumable', quantity: 2, ignore_cap: true, label: 'Thẻ Reset Tam Thú Thần Tháp' }),
    Object.freeze({ item_id: 'tournament_reset_card', item_category: 'consumable', quantity: 1, ignore_cap: true, label: 'Thẻ Reset Đấu Trường (/tournament)' }),
  ]),
});

export function buildVer26SchemaSql() {
  return [
    // 1. Signature stage column on user_pet_items (1 = Nguyên Bản, 2 = Chân Thần, 3 = Hồn Nguyên)
    `ALTER TABLE public.user_pet_items
  ADD COLUMN IF NOT EXISTS signature_stage INTEGER NOT NULL DEFAULT 1;`,

    // 1b. Refresh v_user_equipped_items view to expose upi.signature_stage (preserving existing column order!)
    `CREATE OR REPLACE VIEW public.v_user_equipped_items AS
  SELECT upi.id AS user_item_id,
    upi.user_id,
    upi.equipped_to_pet,
    upi.slot,
    pi.item_id,
    pi.item_name,
    pi.item_type,
    pi.rarity,
    pi.element,
    pi.bonus_atk,
    pi.bonus_def,
    pi.bonus_spd,
    pi.bonus_hp,
    pi.bonus_crit,
    pi.hax_skill,
    pi.hax_description,
    pi.icon,
    upi.enchant_grade,
    upi.enchant_pity,
    upi.quantity,
    upi.signature_stage
  FROM public.user_pet_items upi
  JOIN public.pet_items pi ON upi.item_id::text = pi.item_id::text;`,

    // 2. Signature gacha ticket & hard pity columns on users
    `ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS signature_tickets INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS signature_pity INTEGER NOT NULL DEFAULT 0;`,

    // 3. Atomic RPC for red_gold_crystals (TT)
    `CREATE OR REPLACE FUNCTION public.rpc_adjust_user_red_gold_crystals(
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
  SET red_gold_crystals = COALESCE(red_gold_crystals, 0) + p_delta,
      updated_at = NOW()
  WHERE user_id = p_user_id
    AND (p_delta >= 0 OR COALESCE(red_gold_crystals, 0) + p_delta >= 0)
  RETURNING red_gold_crystals INTO v_new_bal;

  IF FOUND THEN
    RETURN QUERY SELECT true, v_new_bal, NULL::TEXT;
    RETURN;
  END IF;

  SELECT red_gold_crystals INTO v_cur_bal
  FROM public.users
  WHERE user_id = p_user_id;

  IF NOT FOUND THEN
    RETURN QUERY SELECT false, NULL::BIGINT, 'USER_NOT_FOUND'::TEXT;
    RETURN;
  END IF;

  RETURN QUERY SELECT false, COALESCE(v_cur_bal, 0), 'INSUFFICIENT_CRYSTALS'::TEXT;
END;
$$;`,

    // 4. Atomic RPC for signature_tickets (Vé Cầu Trấn)
    `CREATE OR REPLACE FUNCTION public.rpc_adjust_user_signature_tickets(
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
  SET signature_tickets = COALESCE(signature_tickets, 0) + p_delta,
      updated_at = NOW()
  WHERE user_id = p_user_id
    AND (p_delta >= 0 OR COALESCE(signature_tickets, 0) + p_delta >= 0)
  RETURNING signature_tickets INTO v_new_bal;

  IF FOUND THEN
    RETURN QUERY SELECT true, v_new_bal, NULL::TEXT;
    RETURN;
  END IF;

  SELECT signature_tickets INTO v_cur_bal
  FROM public.users
  WHERE user_id = p_user_id;

  IF NOT FOUND THEN
    RETURN QUERY SELECT false, NULL::BIGINT, 'USER_NOT_FOUND'::TEXT;
    RETURN;
  END IF;

  RETURN QUERY SELECT false, COALESCE(v_cur_bal, 0), 'INSUFFICIENT_SIGNATURE_TICKETS'::TEXT;
END;
$$;`,

    // 5. Pháp Tướng Thức Tỉnh & Thái Sơ Pháp Tướng table (idempotent)
    `CREATE TABLE IF NOT EXISTS public.user_pet_phap_tuong (
  user_id TEXT NOT NULL,
  pet_id BIGINT NOT NULL,
  pet_type TEXT NOT NULL,
  element TEXT NOT NULL,
  tier_key TEXT NOT NULL DEFAULT 'common',
  branch_key TEXT NOT NULL CHECK (branch_key IN ('b1', 'b2', 'b3')),
  branch_locked BOOLEAN NOT NULL DEFAULT TRUE,
  power_pct INTEGER NOT NULL DEFAULT 100 CHECK (power_pct >= 100 AND power_pct <= 400),
  upgrade_level INTEGER NOT NULL DEFAULT 0 CHECK (upgrade_level >= 0 AND upgrade_level <= 10),
  is_thai_so BOOLEAN NOT NULL DEFAULT FALSE,
  thai_so_level INTEGER NOT NULL DEFAULT 0 CHECK (thai_so_level >= 0 AND thai_so_level <= 10),
  awakened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ascended_thai_so_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, pet_id)
);`,

    `CREATE INDEX IF NOT EXISTS idx_user_pet_phap_tuong_user
  ON public.user_pet_phap_tuong (user_id);`,

    // 6. Linh Nguyên UTC+7 Daily Snapshot & Accrual Ledger (Anti-23:59 Pet Swap Guard 2)
    `CREATE TABLE IF NOT EXISTS public.user_linh_nguyen_ledger (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL,
  date_vn DATE NOT NULL,
  snapshot_pet_id BIGINT NOT NULL,
  pet_id BIGINT NOT NULL,
  tier_key TEXT NOT NULL DEFAULT 'common',
  linh_nguyen_item_id TEXT,
  amount INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'pet_wallet_daily',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, date_vn)
);`,

    // 7. Pet Wallet deposit maturity timestamp column on user_pets (Anti-0%-Tax Loop Guard 1)
    `ALTER TABLE public.user_pets
  ADD COLUMN IF NOT EXISTS wallet_deposited_at TIMESTAMPTZ;`,

    `DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'user_pets' AND column_name = 'last_deposit_at'
  ) THEN
    UPDATE public.user_pets
    SET wallet_deposited_at = GREATEST(COALESCE(wallet_deposited_at, last_deposit_at), last_deposit_at)
    WHERE last_deposit_at IS NOT NULL
      AND (wallet_deposited_at IS NULL OR wallet_deposited_at < last_deposit_at);
  END IF;
END
$$;`,

    // 7b. Keep user_pets.wallet_deposited_at automatically synced whenever last_deposit_at advances (RPC deposit safety)
    `CREATE OR REPLACE FUNCTION public.trg_sync_user_pets_wallet_deposited_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.last_deposit_at IS NOT NULL
     AND (NEW.wallet_deposited_at IS NULL OR NEW.last_deposit_at > NEW.wallet_deposited_at) THEN
    NEW.wallet_deposited_at := NEW.last_deposit_at;
  END IF;
  RETURN NEW;
END;
$$;`,

    `DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'user_pets' AND column_name = 'last_deposit_at'
  ) THEN
    DROP TRIGGER IF EXISTS trg_user_pets_sync_wallet_deposited_at ON public.user_pets;
    CREATE TRIGGER trg_user_pets_sync_wallet_deposited_at
      BEFORE INSERT OR UPDATE ON public.user_pets
      FOR EACH ROW
      EXECUTE FUNCTION public.trg_sync_user_pets_wallet_deposited_at();
  END IF;
END
$$;`,

    // 8. Idempotency guard table for 7-user Early-2.5-Ack Delta Reconciliation
    `CREATE TABLE IF NOT EXISTS public.v25_early_ack_delta_grants (
  user_id TEXT PRIMARY KEY,
  delta_lt INTEGER NOT NULL DEFAULT 2000,
  delta_tt INTEGER NOT NULL DEFAULT 15,
  items_summary TEXT NOT NULL DEFAULT '1x dungeon_reset_card, 2x team_tower_reset_card, 1x tournament_reset_card',
  granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`,
  ];
}

/**
 * Safe idempotent SQL for Fuyumi's 3/3 Cứu Cực grant:
 * - Unequips old Tru Tiên set (weapon_mythic_1, gem_mythic_3, soul_mythic_1) into personal bag (NEVER DELETE!).
 * - Inserts/updates Fuyumi's 3 exclusive Stage-3 Cứu Cực Signature Relics equipped on `cuu_vi_hong_ho`.
 */
export function buildFuyumiSignatureGrantSql(userId = FUYUMI_USER_ID) {
  const safeUid = String(userId || FUYUMI_USER_ID).replace(/[^0-9]/g, '') || FUYUMI_USER_ID;
  const legacyList = FUYUMI_LEGACY_TRU_TIEN_IDS.map((id) => `'${id}'`).join(', ');
  const stmts = [
    // Step A: ONLY unequip old Tru Tiên items into Fuyumi's personal bag (NEVER DELETE!)
    `UPDATE public.user_pet_items
SET equipped_to_pet = NULL,
    slot = NULL
WHERE user_id = '${safeUid}'
  AND item_id IN (${legacyList});`,
  ];

  // Step B: Idempotent grant & equip of Fuyumi's 3 exclusive Stage-3 Cứu Cực Signature Relics
  for (const relic of V26_FUYUMI_SIGNATURE_RELICS) {
    stmts.push(`DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.user_pet_items
    WHERE user_id = '${safeUid}' AND item_id = '${relic.item_id}'
  ) THEN
    UPDATE public.user_pet_items
    SET signature_stage = 3,
        enchant_grade = 'S',
        equipped_to_pet = 'cuu_vi_hong_ho',
        slot = '${relic.item_type}',
        quantity = GREATEST(COALESCE(quantity, 1), 1)
    WHERE user_id = '${safeUid}' AND item_id = '${relic.item_id}';
  ELSIF EXISTS (
    SELECT 1 FROM public.users WHERE user_id = '${safeUid}'
  ) THEN
    INSERT INTO public.user_pet_items (
      user_id, item_id, item_type, quantity, enchant_grade, is_unique, signature_stage, equipped_to_pet, slot
    ) VALUES (
      '${safeUid}', '${relic.item_id}', '${relic.item_type}', 1, 'S', false, 3, 'cuu_vi_hong_ho', '${relic.item_type}'
    );
  END IF;
END
$$;`);
  }

  return stmts;
}

/**
 * Pure simulation helper for tests & dry-run verification:
 * Given Fuyumi's existing `user_pet_items` rows, returns the exact transitioned rows:
 * - Old Tru Tiên items remain in bag (`equipped_to_pet: null, slot: null`), NEVER deleted.
 * - 3 exclusive Fuyumi Cứu Cực relics are granted/upgraded to Stage 3, grade S, equipped on `cuu_vi_hong_ho`.
 */
export function planFuyumiSignatureTransition(existingRows = [], userId = FUYUMI_USER_ID) {
  const legacySet = new Set(FUYUMI_LEGACY_TRU_TIEN_IDS);
  const nextRows = (existingRows || []).map((row) => {
    if (String(row.user_id || userId) === String(userId) && legacySet.has(row.item_id)) {
      return {
        ...row,
        equipped_to_pet: null,
        slot: null,
      };
    }
    return { ...row };
  });

  const unequippedLegacyIds = nextRows
    .filter((r) => legacySet.has(r.item_id))
    .map((r) => r.item_id);

  const grantedSignatureIds = [];
  for (const relic of V26_FUYUMI_SIGNATURE_RELICS) {
    const idx = nextRows.findIndex((r) => String(r.user_id || userId) === String(userId) && r.item_id === relic.item_id);
    const desired = {
      user_id: String(userId),
      item_id: relic.item_id,
      item_type: relic.item_type,
      quantity: 1,
      enchant_grade: 'S',
      is_unique: false,
      signature_stage: 3,
      equipped_to_pet: 'cuu_vi_hong_ho',
      slot: relic.item_type,
    };
    if (idx >= 0) {
      nextRows[idx] = { ...nextRows[idx], ...desired, quantity: Math.max(1, Number(nextRows[idx].quantity || 1)) };
    } else {
      nextRows.push(desired);
    }
    grantedSignatureIds.push(relic.item_id);
  }

  return {
    rows: nextRows,
    unequippedLegacyIds,
    deletedIds: [],
    grantedSignatureIds,
  };
}

export function buildEarlyV25AckDeltaReconciliationSql(userIds = EARLY_V25_ACK_USER_IDS) {
  const stmts = [];
  for (const rawUid of (userIds || [])) {
    const safeUid = String(rawUid || '').replace(/[^0-9]/g, '');
    if (!safeUid) continue;
    const itemUpserts = EARLY_V25_ACK_DELTA_BUNDLE.items.map((it) => `
    INSERT INTO public.user_inventory (user_id, item_id, item_category, quantity, updated_at)
    VALUES ('${safeUid}', '${it.item_id}', '${it.item_category}', ${it.quantity}, NOW())
    ON CONFLICT (user_id, item_id)
    DO UPDATE SET quantity = COALESCE(public.user_inventory.quantity, 0) + ${it.quantity},
                  updated_at = NOW();`).join('');

    stmts.push(`DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.users WHERE user_id = '${safeUid}')
     AND NOT EXISTS (SELECT 1 FROM public.v25_early_ack_delta_grants WHERE user_id = '${safeUid}') THEN
    UPDATE public.users
    SET linh_thach = COALESCE(linh_thach, 0) + ${EARLY_V25_ACK_DELTA_BUNDLE.linh_thach},
        red_gold_crystals = COALESCE(red_gold_crystals, 0) + ${EARLY_V25_ACK_DELTA_BUNDLE.red_gold_crystals},
        updated_at = NOW()
    WHERE user_id = '${safeUid}';
${itemUpserts}
    INSERT INTO public.v25_early_ack_delta_grants (user_id, delta_lt, delta_tt)
    VALUES ('${safeUid}', ${EARLY_V25_ACK_DELTA_BUNDLE.linh_thach}, ${EARLY_V25_ACK_DELTA_BUNDLE.red_gold_crystals});
  END IF;
END
$$;`);
  }
  return stmts;
}

/**
 * Pure simulation helper for Early-2.5-Ack Delta Reconciliation:
 * Ensures each of the 7 early-ack users receives EXACTLY the missing delta
 * (`+2,000 LT + 15 TT + 1× dungeon_reset_card + 2× team_tower_reset_card + 1× tournament_reset_card`, ignore_cap: true)
 * ONCE and ONLY ONCE (100% idempotent, zero double-pay, zero missed items).
 */
export function planEarlyV25AckDeltaReconciliation(usersMap = {}, inventoryMap = {}, alreadyGrantedIds = new Set(), targetUserIds = EARLY_V25_ACK_USER_IDS) {
  const grantedSet = alreadyGrantedIds instanceof Set ? new Set(alreadyGrantedIds) : new Set(alreadyGrantedIds || []);
  const nextUsers = {};
  const nextInventory = {};
  for (const [uid, u] of Object.entries(usersMap || {})) {
    nextUsers[uid] = { ...u };
  }
  for (const [uid, inv] of Object.entries(inventoryMap || {})) {
    nextInventory[uid] = { ...(inv || {}) };
  }

  const appliedUserIds = [];
  const skippedAlreadyGrantedIds = [];
  const skippedMissingUserIds = [];

  for (const uid of (targetUserIds || [])) {
    const cleanUid = String(uid);
    if (grantedSet.has(cleanUid)) {
      skippedAlreadyGrantedIds.push(cleanUid);
      continue;
    }
    if (!nextUsers[cleanUid]) {
      skippedMissingUserIds.push(cleanUid);
      continue;
    }
    nextUsers[cleanUid].linh_thach = Number(nextUsers[cleanUid].linh_thach || 0) + EARLY_V25_ACK_DELTA_BUNDLE.linh_thach;
    nextUsers[cleanUid].red_gold_crystals = Number(nextUsers[cleanUid].red_gold_crystals || 0) + EARLY_V25_ACK_DELTA_BUNDLE.red_gold_crystals;
    if (!nextInventory[cleanUid]) nextInventory[cleanUid] = {};
    for (const it of EARLY_V25_ACK_DELTA_BUNDLE.items) {
      // ignore_cap: true -> directly adds even if user already holds 10/10 reset cards!
      nextInventory[cleanUid][it.item_id] = Number(nextInventory[cleanUid][it.item_id] || 0) + it.quantity;
    }
    grantedSet.add(cleanUid);
    appliedUserIds.push(cleanUid);
  }

  return {
    users: nextUsers,
    inventory: nextInventory,
    grantedSet,
    appliedUserIds,
    skippedAlreadyGrantedIds,
    skippedMissingUserIds,
    deltaBundle: EARLY_V25_ACK_DELTA_BUNDLE,
  };
}

export function buildVer26FullMigrationSql(options = {}) {
  const includeFuyumiGrant = options.includeFuyumiGrant !== false;
  const includeEarlyV25Delta = options.includeEarlyV25Delta !== false;
  return [
    ...buildVer26SchemaSql(),
    ...(includeFuyumiGrant ? buildFuyumiSignatureGrantSql(options.fuyumiUserId || FUYUMI_USER_ID) : []),
    ...(includeEarlyV25Delta ? buildEarlyV25AckDeltaReconciliationSql(options.earlyV25AckUserIds || EARLY_V25_ACK_USER_IDS) : []),
  ];
}

function parseCliArgs(argv = []) {
  let target = 'tuf';
  let apply = false;
  let dryRun = true;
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
    }
  }
  return { target, apply, dryRun };
}

async function main() {
  const { target, apply, dryRun } = parseCliArgs(process.argv.slice(2));
  const statements = buildVer26FullMigrationSql({ includeFuyumiGrant: true });

  console.log(`[migrate_v2_6_expansion] Mode: ${apply ? 'APPLY' : 'DRY-RUN'} | Target: ${target} | Statements: ${statements.length}`);
  if (dryRun || !apply) {
    statements.forEach((sql, idx) => {
      console.log(`\n-- [${idx + 1}/${statements.length}]\n${sql}`);
    });
    console.log('\n[migrate_v2_6_expansion] DRY-RUN complete. No database writes executed. Pass --apply to execute.');
    return;
  }

  const candidates = resolveTargetPgCandidates(target);
  if (!candidates || candidates.length === 0) {
    throw new Error(`No PostgreSQL connection candidates resolved for target '${target}'.`);
  }

  let client = null;
  let lastErr = null;
  for (const cand of candidates) {
    const c = new Client({ connectionString: cand.url, ssl: cand.ssl });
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
    throw new Error(`Failed to connect to PostgreSQL target '${target}': ${lastErr?.message || 'unknown error'}`);
  }

  try {
    await client.query('BEGIN');
    for (const sql of statements) {
      await client.query(sql);
    }
    await client.query('COMMIT');
    console.log(`[migrate_v2_6_expansion] Successfully applied ${statements.length} statements to '${target}'.`);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    await client.end().catch(() => {});
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  main().catch((err) => {
    console.error('[migrate_v2_6_expansion] FATAL:', err.message);
    process.exit(1);
  });
}
