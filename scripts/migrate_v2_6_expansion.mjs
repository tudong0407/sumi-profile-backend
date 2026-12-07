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

export function buildVer26FullMigrationSql(options = {}) {
  const includeFuyumiGrant = options.includeFuyumiGrant !== false;
  return [
    ...buildVer26SchemaSql(),
    ...(includeFuyumiGrant ? buildFuyumiSignatureGrantSql(options.fuyumiUserId || FUYUMI_USER_ID) : []),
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
