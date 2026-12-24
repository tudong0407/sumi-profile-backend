/**
 * scripts/backfill_v3_1_hn_backgrounds.mjs
 *
 * SuMi Ver 3.1 — Idempotent Hồn Nguyên Profile Background Backfill
 *
 * Guarantees (Review Focus #4):
 *  - Strictly grants missing `bg_hon_nguyen_<pet_type>.webp` ONLY to owners of pets with
 *    `is_hon_nguyen === true` (NEVER Base or Chân Thần pets).
 *  - Inserts with `item_category: 'background'`, `quantity: 1`, `onConflict: 'user_id,item_id'`
 *    (`ignoreDuplicates: true`).
 *  - Issues strictly `0` LT and `0` TT refunds (never mutates `users` balances).
 *  - Fully idempotent: running twice grants each missing background exactly once (`0` new inserts on run #2).
 *
 * Usage:
 *   node scripts/backfill_v3_1_hn_backgrounds.mjs --dry-run
 *   node scripts/backfill_v3_1_hn_backgrounds.mjs --apply
 *   node scripts/backfill_v3_1_hn_backgrounds.mjs --dry-run --only-v31
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import 'dotenv/config';

import { supabase as defaultSupabase } from '../src/config/supabase.js';
import { BACKGROUND_BY_ID } from '../src/data/catalog.js';

const __filename = fileURLToPath(import.meta.url);

export const V31_MISSING_HN_BG_PET_TYPES = Object.freeze([
  // Batch 1 (13 Ver 2.7 Pets)
  'ngoc_ho_tien_co',
  'huyen_ung_nu_de',
  'bich_loc_thanh_nu',
  'xich_long_nu_vuong',
  'ngan_lang_vuong_co',
  'han_suong_elf',
  'tram_nguyet_elf',
  'tinh_hai_elf',
  'thanh_linh_angel',
  'loi_phat_angel',
  'doa_lac_angel',
  'thanh_thu_angel',
  'tinh_khong_angel',
  // Batch 2 (15 Ver 3.0 Gen-2 Pets)
  'canh_kim_than_su_angel',
  'thanh_moc_sinh_menh_angel',
  'hai_trieu_thien_su_angel',
  'thien_hoa_chuc_phuc_angel',
  'hon_don_so_nguyen_angel',
  'canh_kim_tinh_linh_elf',
  'co_moc_u_lam_elf',
  'tan_hoa_tro_tan_elf',
  'hoang_tho_thach_vuong_elf',
  'thien_quang_doa_lac_elf',
  'quang_minh_linh_loc_co',
  'vinh_da_huyen_mieu_co',
  'hu_khong_ngan_diep_co',
  'hon_don_thai_co_long_co',
  'cuu_thien_loi_ung_co',
  // Batch 3 (5 Ver 3.0 Vampire Pets)
  'huyet_to_nu_so_vampire',
  'huyet_nguyet_ba_tuoc_vampire',
  'ngan_huyet_thanh_vuong_vampire',
  'xich_hong_cong_chua_vampire',
  'u_huyet_co_nuong_vampire',
]);

const V31_MISSING_SET = new Set(V31_MISSING_HN_BG_PET_TYPES);

export function parseBackfillCliArgs(argv = []) {
  let apply = false;
  let dryRun = true;
  let onlyV31Missing = false;

  for (const rawArg of argv) {
    const arg = String(rawArg || '').trim().toLowerCase();
    if (arg === '--apply') {
      apply = true;
      dryRun = false;
    } else if (arg === '--dry-run') {
      dryRun = true;
      apply = false;
    } else if (arg === '--only-v31' || arg === '--only-v31-33') {
      onlyV31Missing = true;
    }
  }
  return { apply, dryRun, onlyV31Missing };
}

/**
 * Pure deterministic planner for Hồn Nguyên profile background backfill.
 *
 * @param {Array<{ user_id: string, pet_type: string, is_hon_nguyen?: boolean }>} userPetsRows
 * @param {Array<{ user_id: string, item_id: string, quantity?: number }>} existingInventoryRows
 * @param {{ onlyV31Missing?: boolean, requireKnownCatalog?: boolean, nowIso?: string }} [opts]
 */
export function planHnBackgroundBackfill(userPetsRows = [], existingInventoryRows = [], opts = {}) {
  const onlyV31Missing = opts?.onlyV31Missing === true;
  const requireKnownCatalog = opts?.requireKnownCatalog !== false;
  const nowIso = opts?.nowIso || new Date().toISOString();

  const ownedKeys = new Set();
  for (const inv of existingInventoryRows || []) {
    if (!inv) continue;
    const uid = String(inv.user_id || '').trim();
    const itemId = String(inv.item_id || '').trim();
    const qty = inv.quantity === undefined || inv.quantity === null ? 1 : Number(inv.quantity);
    if (uid && itemId && Number.isFinite(qty) && qty > 0) {
      ownedKeys.add(`${uid}::${itemId}`);
    }
  }

  const plannedKeys = new Set();
  const inserts = [];
  const affectedUsers = new Set();

  let totalPetsScanned = 0;
  let eligibleHnPets = 0;
  let skippedNonHn = 0;
  let skippedAlreadyOwned = 0;
  let skippedDuplicatePet = 0;
  let skippedUnknownCatalog = 0;
  let skippedOutsideFilter = 0;
  let skippedZeroQty = 0;

  for (const pet of userPetsRows || []) {
    totalPetsScanned += 1;
    if (!pet || pet.is_hon_nguyen !== true) {
      skippedNonHn += 1;
      continue;
    }

    if (pet.quantity !== undefined && pet.quantity !== null && Number(pet.quantity) <= 0) {
      skippedZeroQty += 1;
      continue;
    }
    if (String(pet.status || '').trim().toLowerCase() === 'dead') {
      skippedZeroQty += 1;
      continue;
    }

    const uid = String(pet.user_id || '').trim();
    const petType = String(pet.pet_type || '').trim().toLowerCase();
    if (!uid || !petType) {
      skippedNonHn += 1;
      continue;
    }

    if (onlyV31Missing && !V31_MISSING_SET.has(petType)) {
      skippedOutsideFilter += 1;
      continue;
    }

    const bgId = `bg_hon_nguyen_${petType}.webp`;
    const catalogMeta = BACKGROUND_BY_ID[bgId];
    if (requireKnownCatalog && (!catalogMeta || catalogMeta.is_hon_nguyen_exclusive !== true)) {
      skippedUnknownCatalog += 1;
      continue;
    }

    eligibleHnPets += 1;
    const key = `${uid}::${bgId}`;
    if (ownedKeys.has(key)) {
      skippedAlreadyOwned += 1;
      continue;
    }
    if (plannedKeys.has(key)) {
      skippedDuplicatePet += 1;
      continue;
    }

    plannedKeys.add(key);
    affectedUsers.add(uid);
    inserts.push({
      user_id: uid,
      item_id: bgId,
      item_category: 'background',
      quantity: 1,
      updated_at: nowIso,
    });
  }

  return {
    inserts,
    skippedNonHn,
    skippedAlreadyOwned,
    skippedDuplicatePet,
    skippedUnknownCatalog,
    skippedOutsideFilter,
    skippedZeroQty,
    ltRefundTotal: 0,
    ttRefundTotal: 0,
    summary: {
      totalPetsScanned,
      eligibleHnPets,
      toGrantCount: inserts.length,
      uniqueUsersAffected: affectedUsers.size,
      ltRefundTotal: 0,
      ttRefundTotal: 0,
    },
  };
}

const BACKFILL_PAGE_SIZE = 1000;

async function fetchAllHonNguyenPets(db) {
  const allRows = [];
  let offset = 0;
  while (true) {
    let q = db
      .from('user_pets')
      .select('pet_id, user_id, pet_type, is_evolved, is_hon_nguyen, quantity, status')
      .eq('is_hon_nguyen', true);
    if (typeof q.gt === 'function') {
      q = q.gt('quantity', 0);
    }
    if (typeof q.order === 'function') {
      q = q.order('pet_id', { ascending: true });
    }
    const canRange = typeof q.range === 'function';
    if (canRange) {
      q = q.range(offset, offset + BACKFILL_PAGE_SIZE - 1);
    }
    const { data, error } = await q;
    if (error) {
      throw new Error(`Failed to fetch user_pets: ${error.message}`);
    }
    const batch = Array.isArray(data) ? data : [];
    allRows.push(...batch);
    if (!canRange || batch.length < BACKFILL_PAGE_SIZE) {
      break;
    }
    offset += BACKFILL_PAGE_SIZE;
  }
  return allRows;
}

async function fetchExistingBgInventory(db, userIds) {
  if (!userIds || userIds.length === 0) return [];
  const allRows = [];
  const CHUNK_SIZE = 200;
  for (let i = 0; i < userIds.length; i += CHUNK_SIZE) {
    const chunk = userIds.slice(i, i + CHUNK_SIZE);
    let offset = 0;
    while (true) {
      let q = db
        .from('user_inventory')
        .select('user_id, item_id, item_category, quantity')
        .in('user_id', chunk)
        .eq('item_category', 'background');
      if (typeof q.gt === 'function') {
        q = q.gt('quantity', 0);
      }
      if (typeof q.order === 'function') {
        q = q.order('user_id', { ascending: true }).order('item_id', { ascending: true });
      }
      const canRange = typeof q.range === 'function';
      if (canRange) {
        q = q.range(offset, offset + BACKFILL_PAGE_SIZE - 1);
      }
      const { data, error } = await q;
      if (error) {
        throw new Error(`Failed to fetch user_inventory: ${error.message}`);
      }
      const batch = Array.isArray(data) ? data : [];
      allRows.push(...batch);
      if (!canRange || batch.length < BACKFILL_PAGE_SIZE) {
        break;
      }
      offset += BACKFILL_PAGE_SIZE;
    }
  }
  return allRows;
}

export async function runHnBackgroundBackfill(opts = {}) {
  const apply = opts?.apply === true;
  const onlyV31Missing = opts?.onlyV31Missing === true;
  const db = opts?.supabase || defaultSupabase;
  if (!db) {
    throw new Error('SUPABASE_UNAVAILABLE');
  }

  const hnPets = await fetchAllHonNguyenPets(db);
  const uniqueUserIds = [...new Set(
    hnPets
      .filter((p) => p && p.is_hon_nguyen === true && p.user_id)
      .map((p) => String(p.user_id).trim()),
  )];
  const existingInv = await fetchExistingBgInventory(db, uniqueUserIds);
  const plan = planHnBackgroundBackfill(hnPets, existingInv, {
    onlyV31Missing,
    nowIso: opts?.nowIso,
  });

  if (!apply) {
    return {
      ok: true,
      mode: 'dry-run',
      plannedCount: plan.inserts.length,
      insertedCount: 0,
      ltRefundTotal: 0,
      ttRefundTotal: 0,
      plan,
    };
  }

  let insertedCount = 0;
  const BATCH_SIZE = 100;
  for (let i = 0; i < plan.inserts.length; i += BATCH_SIZE) {
    const batch = plan.inserts.slice(i, i + BATCH_SIZE);
    const { data, error } = await db
      .from('user_inventory')
      .upsert(batch, { onConflict: 'user_id,item_id', ignoreDuplicates: true });
    if (error) {
      throw new Error(`Backfill upsert failed at batch ${i}: ${error.message}`);
    }
    insertedCount += Array.isArray(data) ? data.length : batch.length;
  }

  return {
    ok: true,
    mode: 'apply',
    plannedCount: plan.inserts.length,
    insertedCount,
    ltRefundTotal: 0,
    ttRefundTotal: 0,
    plan,
  };
}

async function main() {
  const args = parseBackfillCliArgs(process.argv.slice(2));
  const result = await runHnBackgroundBackfill({
    apply: args.apply,
    onlyV31Missing: args.onlyV31Missing,
  });
  console.log(JSON.stringify({
    mode: result.mode,
    onlyV31Missing: args.onlyV31Missing,
    plannedCount: result.plannedCount,
    insertedCount: result.insertedCount,
    ltRefundTotal: result.ltRefundTotal,
    ttRefundTotal: result.ttRefundTotal,
    summary: result.plan.summary,
  }, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  main().catch((err) => {
    console.error('[backfill_v3_1_hn_backgrounds] Fatal:', err?.message || err);
    process.exitCode = 1;
  });
}
