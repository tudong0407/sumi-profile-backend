/**
 * scripts/compensate_v2_2B_fk_felix.mjs
 *
 * Ver 2.2B Atomic & Idempotent Live Compensation for felix.tws (1311778045991850019)
 * following 6x user_pets_pet_type_fkey roll failures prior to 231-pet catalog sync:
 *   1. Grant 3 exact TUF Ver 2.0 pets:
 *      - thien_kiep_loi_ho_vuong (Unique; recognize if already owned by target user;
 *        fallback to +1x unique_selector_card ONLY if owned by someone else)
 *      - tinh_ha_ngan_long (Mythic; insert qty=1 grade='B' or atomic CAS +1 qty)
 *      - hong_mong_huyen_lang (Mythic; insert qty=1 grade='B' or atomic CAS +1 qty)
 *   2. Grant +2,604 LT atomically via adjustUserLinhThachAtomic (NEVER static overwrite!)
 *   3. Grant +3x mythic_selector_card atomically via adjustInventoryQtyAtomic
 *   4. Trigger 3-node db-sync-now & assert 100% 3-node parity (syncWatermarks equal, lastError: null)
 *
 * Double-guarded idempotency:
 *   - Durable DB audit record in public.server_runtime_config_audit (config_key = COMPENSATION_AUDIT_KEY)
 *   - Durable local step receipt in tmp/v2_2B_felix_compensation_receipt.json
 *
 * Usage:
 *   node scripts/compensate_v2_2B_fk_felix.mjs --dry-run
 *   node scripts/compensate_v2_2B_fk_felix.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import 'dotenv/config';
import { PET_CATALOG, EQUIPMENT_CATALOG, PET_BY_TYPE } from '../src/data/catalog.js';
import {
  supabase,
  refreshDbControlState,
  getDbNodeUrlMap,
  stopDbControlStatePoller,
} from '../src/config/supabase.js';
import { adjustUserLinhThachAtomic, adjustInventoryQtyAtomic } from '../src/utils/atomicLedger.js';
import { getValidSyncTokens } from '../src/services/autoSyncService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

export const TARGET_USER_ID = '1311778045991850019';
export const COMPENSATION_AUDIT_KEY = 'compensation_v2_2B_fk_1311778045991850019';
export const RECEIPT_PATH = path.join(PROJECT_ROOT, 'tmp', 'v2_2B_felix_compensation_receipt.json');

export const COMPENSATION_LT_DELTA = 2604;
export const COMPENSATION_MYTHIC_CARDS = 3;
export const TARGET_UNIQUE_PET = 'thien_kiep_loi_ho_vuong';
export const TARGET_MYTHIC_PETS = ['tinh_ha_ngan_long', 'hong_mong_huyen_lang'];

const ENCHANT_GRADE_RANK = { D: 0, C: 1, B: 2, A: 3, S: 4 };

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseExactCountFromContentRange(headerVal) {
  const m = String(headerVal || '').match(/\/(\d+)\s*$/);
  return m ? Number(m[1]) : null;
}

export function readLocalReceipt(receiptPath = RECEIPT_PATH) {
  try {
    if (!fs.existsSync(receiptPath)) return null;
    return JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
  } catch {
    return null;
  }
}

export function writeLocalReceipt(receipt, receiptPath = RECEIPT_PATH) {
  fs.mkdirSync(path.dirname(receiptPath), { recursive: true });
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`, 'utf8');
}

export async function readDbAuditReceipt(deps = {}) {
  const client = deps.client || supabase;
  const auditKey = deps.auditKey || COMPENSATION_AUDIT_KEY;
  const { data, error } = await client
    .from('server_runtime_config_audit')
    .select('id, config_key, prev_json, next_json, changed_by, changed_at')
    .eq('config_key', auditKey)
    .order('id', { ascending: false });
  if (error) {
    throw new Error(`Failed reading server_runtime_config_audit: ${error.message}`);
  }
  const rows = Array.isArray(data) ? data : [];
  if (rows.length === 0) return null;

  // Never allow a newer incomplete audit row to mask an already-completed audit row
  const completedRow = rows.find((r) => r?.next_json && typeof r.next_json === 'object' && r.next_json.status === 'completed');
  if (completedRow) {
    return completedRow;
  }

  // Merge any partial completed steps across all in_progress rows (oldest -> newest)
  const mergedSteps = {};
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const nj = rows[i]?.next_json;
    if (nj && typeof nj === 'object' && nj.steps && typeof nj.steps === 'object') {
      Object.assign(mergedSteps, nj.steps);
    }
  }

  const primary = rows[0];
  return {
    ...primary,
    next_json: {
      ...(primary.next_json && typeof primary.next_json === 'object' ? primary.next_json : {}),
      steps: mergedSteps,
    },
  };
}

export async function persistProgress(auditId, receipt, deps = {}) {
  const client = deps.client || supabase;
  const receiptPath = deps.receiptPath || RECEIPT_PATH;
  writeLocalReceipt(receipt, receiptPath);
  if (auditId !== null && auditId !== undefined) {
    const { error } = await client
      .from('server_runtime_config_audit')
      .update({
        next_json: receipt,
        changed_at: new Date().toISOString(),
      })
      .eq('id', auditId);
    if (error) {
      throw new Error(`Failed updating DB audit receipt (id=${auditId}): ${error.message}`);
    }
  }
}

export async function snapshotUserState(userId, deps = {}) {
  const client = deps.client || supabase;
  const [
    { data: userRow, error: userErr },
    { data: petRows, error: petErr },
    { data: globalUniqueRows, error: uniqErr },
    { data: invRows, error: invErr },
  ] = await Promise.all([
    client
      .from('users')
      .select('user_id, username, level, linh_thach, gacha_pity, updated_at')
      .eq('user_id', userId)
      .maybeSingle(),
    client
      .from('user_pets')
      .select('pet_id, user_id, pet_type, pet_name, pet_rarity, element, level, star, atk, def, spd, is_active, is_unique, enchant_grade, quantity, non_gacha_qty, source')
      .eq('user_id', userId)
      .in('pet_type', [TARGET_UNIQUE_PET, ...TARGET_MYTHIC_PETS]),
    client
      .from('user_pets')
      .select('pet_id, user_id, pet_type, quantity, is_unique')
      .eq('pet_type', TARGET_UNIQUE_PET),
    client
      .from('user_inventory')
      .select('id, item_id, item_category, quantity')
      .eq('user_id', userId)
      .in('item_id', ['mythic_selector_card', 'unique_selector_card']),
  ]);

  if (userErr) throw new Error(`Failed reading user ${userId}: ${userErr.message}`);
  if (petErr) throw new Error(`Failed reading user_pets for ${userId}: ${petErr.message}`);
  if (uniqErr) throw new Error(`Failed reading global ${TARGET_UNIQUE_PET}: ${uniqErr.message}`);
  if (invErr) throw new Error(`Failed reading user_inventory for ${userId}: ${invErr.message}`);

  return {
    capturedAt: new Date().toISOString(),
    user: userRow || null,
    targetPets: petRows || [],
    globalUniqueOwners: globalUniqueRows || [],
    selectorCards: invRows || [],
  };
}

export async function verifyCatalogPrerequisites(deps = {}) {
  const client = deps.client || supabase;
  const needed = [TARGET_UNIQUE_PET, ...TARGET_MYTHIC_PETS];
  const { data, error } = await client
    .from('pets')
    .select('pet_type, pet_name, rarity')
    .in('pet_type', needed);
  if (error) throw new Error(`Failed checking pets catalog prerequisite: ${error.message}`);
  const foundSet = new Set((data || []).map((r) => r.pet_type));
  const missing = needed.filter((id) => !foundSet.has(id));
  if (missing.length > 0) {
    throw new Error(`ABORT: public.pets is missing required Ver 2.0 rows: ${missing.join(', ')}. Run sync_all_catalogs_supabase.mjs first!`);
  }
}

export async function grantUniquePetOrFallbackCard(userId, deps = {}) {
  const client = deps.client || supabase;
  const adjustInvFn = deps.adjustInventoryQtyAtomic || adjustInventoryQtyAtomic;
  const meta = PET_BY_TYPE[TARGET_UNIQUE_PET];
  if (!meta) throw new Error(`Missing PET_BY_TYPE['${TARGET_UNIQUE_PET}']`);

  const { data: globalRows, error: globalErr } = await client
    .from('user_pets')
    .select('pet_id, user_id, pet_type, pet_name, enchant_grade, quantity, is_unique')
    .eq('pet_type', TARGET_UNIQUE_PET);
  if (globalErr) throw new Error(`Global unique check failed: ${globalErr.message}`);

  // Guard crash-resume / pre-existing target ownership: NEVER grant unique_selector_card if userId already owns it!
  const existingOwnedByTarget = (globalRows || []).find((r) => String(r.user_id) === String(userId));
  if (existingOwnedByTarget) {
    return {
      mode: 'already_owned_by_target',
      pet_type: TARGET_UNIQUE_PET,
      row: existingOwnedByTarget,
      completedAt: new Date().toISOString(),
    };
  }

  let latestGlobalOwners = globalRows || [];
  if (latestGlobalOwners.length === 0) {
    const insertPayload = {
      user_id: userId,
      pet_name: meta.pet_name,
      pet_type: meta.pet_type,
      pet_rarity: meta.rarity,
      element: meta.element,
      hax_skill: String(meta.hax_skill || 'Nội Tại Linh Thú'),
      hax_description: String(meta.hax_description || ''),
      level: 1,
      exp: 0,
      star: 1,
      atk: Number(meta.base_atk || 0),
      def: Number(meta.base_def || 0),
      spd: Number(meta.base_spd || 0),
      is_active: false,
      is_unique: true,
      source: 'gacha',
      paid_price: 0,
      enchant_grade: 'B',
      enchant_pity: 0,
      quantity: 1,
      non_gacha_qty: 0,
    };

    const { data: insRows, error: insErr } = await client
      .from('user_pets')
      .insert(insertPayload)
      .select('pet_id, user_id, pet_type, pet_name, enchant_grade, quantity, is_unique');

    if (!insErr) {
      return {
        mode: 'inserted_unique_pet',
        pet_type: TARGET_UNIQUE_PET,
        row: Array.isArray(insRows) ? insRows[0] : insRows,
        completedAt: new Date().toISOString(),
      };
    }

    if (String(insErr.code || '') !== '23505') {
      throw new Error(`Failed inserting ${TARGET_UNIQUE_PET}: ${insErr.message}`);
    }

    // Re-read after 23505 to verify whether userId or someone else won the unique constraint
    const { data: postRaceRows, error: postRaceErr } = await client
      .from('user_pets')
      .select('pet_id, user_id, pet_type, pet_name, enchant_grade, quantity, is_unique')
      .eq('pet_type', TARGET_UNIQUE_PET);
    if (postRaceErr) throw new Error(`Post-23505 unique check failed: ${postRaceErr.message}`);
    latestGlobalOwners = postRaceRows || [];

    const wonByTarget = latestGlobalOwners.find((r) => String(r.user_id) === String(userId));
    if (wonByTarget) {
      return {
        mode: 'already_owned_by_target',
        pet_type: TARGET_UNIQUE_PET,
        row: wonByTarget,
        completedAt: new Date().toISOString(),
      };
    }
  }

  // Owned by SOMEONE ELSE globally: grant +1x unique_selector_card instead
  const cardRes = await adjustInvFn(userId, 'unique_selector_card', 'consumable', 1, null, { client });
  if (!cardRes.ok) {
    throw new Error(`Failed granting fallback unique_selector_card: ${cardRes.error}`);
  }
  return {
    mode: 'fallback_unique_selector_card',
    reason: 'ALREADY_OWNED_BY_OTHER_USER',
    existingOwners: latestGlobalOwners,
    newUniqueSelectorCardQty: cardRes.newQty,
    completedAt: new Date().toISOString(),
  };
}

export async function grantMythicPetIdempotentStep(userId, petType, deps = {}) {
  const client = deps.client || supabase;
  const meta = PET_BY_TYPE[petType];
  if (!meta) throw new Error(`Missing PET_BY_TYPE['${petType}']`);

  const MAX_ATTEMPTS = 4;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const { data: existing, error: readErr } = await client
      .from('user_pets')
      .select('pet_id, quantity, enchant_grade')
      .eq('user_id', userId)
      .eq('pet_type', petType)
      .maybeSingle();
    if (readErr) throw new Error(`Failed reading ${petType} for ${userId}: ${readErr.message}`);

    if (existing) {
      const prevQty = Math.max(1, Number(existing.quantity || 1));
      const nextQty = prevQty + 1;
      const prevGrade = String(existing.enchant_grade || 'D').toUpperCase();
      const upgradeToB = (ENCHANT_GRADE_RANK.B ?? 2) > (ENCHANT_GRADE_RANK[prevGrade] ?? 0);
      const nextGrade = upgradeToB ? 'B' : prevGrade;

      const { data: updRows, error: updErr } = await client
        .from('user_pets')
        .update({
          quantity: nextQty,
          ...(upgradeToB ? { enchant_grade: nextGrade } : {}),
        })
        .eq('pet_id', existing.pet_id)
        .eq('quantity', existing.quantity)
        .select('pet_id, pet_type, quantity, enchant_grade');

      if (updErr) throw new Error(`Failed incrementing ${petType}: ${updErr.message}`);
      if (Array.isArray(updRows) && updRows.length === 0) {
        if (attempt < MAX_ATTEMPTS - 1) continue;
        throw new Error(`CAS conflict incrementing ${petType} after ${MAX_ATTEMPTS} attempts`);
      }
      return {
        mode: 'incremented_existing_pet',
        pet_type: petType,
        prevQty,
        newQty: nextQty,
        prevGrade,
        newGrade: nextGrade,
        row: Array.isArray(updRows) ? updRows[0] : updRows,
        completedAt: new Date().toISOString(),
      };
    }

    const insertPayload = {
      user_id: userId,
      pet_name: meta.pet_name,
      pet_type: meta.pet_type,
      pet_rarity: meta.rarity,
      element: meta.element,
      hax_skill: String(meta.hax_skill || 'Nội Tại Linh Thú'),
      hax_description: String(meta.hax_description || ''),
      level: 1,
      exp: 0,
      star: 1,
      atk: Number(meta.base_atk || 0),
      def: Number(meta.base_def || 0),
      spd: Number(meta.base_spd || 0),
      is_active: false,
      is_unique: false,
      source: 'gacha',
      paid_price: 0,
      enchant_grade: 'B',
      enchant_pity: 0,
      quantity: 1,
      non_gacha_qty: 0,
    };

    const { data: insRows, error: insErr } = await client
      .from('user_pets')
      .insert(insertPayload)
      .select('pet_id, user_id, pet_type, pet_name, enchant_grade, quantity, is_unique');

    if (!insErr) {
      return {
        mode: 'inserted_new_pet',
        pet_type: petType,
        row: Array.isArray(insRows) ? insRows[0] : insRows,
        completedAt: new Date().toISOString(),
      };
    }

    if (String(insErr.code || '') === '23505' && attempt < MAX_ATTEMPTS - 1) {
      continue;
    }
    throw new Error(`Failed inserting ${petType}: ${insErr.message}`);
  }

  throw new Error(`Exhausted retries granting ${petType}`);
}

async function postSyncEndpointWithBusyRetry(url, headers, bodyObj, maxAttempts = 6) {
  let last = null;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(bodyObj),
      });
      const body = await resp.json().catch(() => null);
      last = { status: resp.status, body };
      if (resp.status === 409 || body?.busy) {
        if (attempt < maxAttempts - 1) {
          await sleep(400 * (attempt + 1));
          continue;
        }
      }
      return last;
    } catch (err) {
      last = { error: err.message };
      if (attempt < maxAttempts - 1) {
        await sleep(300 * (attempt + 1));
      }
    }
  }
  return last;
}

export async function triggerAllNodesSync(activeWriter) {
  const syncKey = getValidSyncTokens()[0] || process.env.BACKEND_API_KEY || '';
  const headers = {
    'Content-Type': 'application/json',
    ...(syncKey ? { 'x-sync-key': syncKey } : {}),
    ...(process.env.BACKEND_API_KEY ? { 'x-api-key': process.env.BACKEND_API_KEY } : {}),
  };

  const results = {};
  for (const [nodeName, baseUrl] of [
    ['legacy', 'http://192.168.1.4:3000'],
    ['tuf', 'http://127.0.0.1:3000'],
  ]) {
    results[`${nodeName}_sync_now`] = await postSyncEndpointWithBusyRetry(
      `${baseUrl}/api/admin/db-sync-now`,
      headers,
      { reason: 'v2_2B-felix-compensation-sync' },
    );
  }

  if (activeWriter === 'tuf') {
    results.legacy_catchup = await postSyncEndpointWithBusyRetry(
      'http://192.168.1.4:3000/api/admin/db-catchup',
      headers,
      { restoreWriter: false, reason: 'v2_2B-felix-compensation-sync' },
    );
  }

  const invPayload = JSON.stringify({
    userIds: [TARGET_USER_ID],
    petTypes: [TARGET_UNIQUE_PET],
  });
  for (const [nodeName, baseUrl] of [
    ['legacy', 'http://192.168.1.4:3000'],
    ['tuf', 'http://127.0.0.1:3000'],
    ['router', 'https://api.thodong.com'],
  ]) {
    try {
      const resp = await fetch(`${baseUrl}/api/admin/invalidate-cache`, {
        method: 'POST',
        headers,
        body: invPayload,
      });
      results[`${nodeName}_invalidate_cache`] = { status: resp.status, body: await resp.json().catch(() => null) };
    } catch (err) {
      results[`${nodeName}_invalidate_cache`] = { error: err.message };
    }
  }

  return results;
}

export async function verifyThreeNodeParity(userId, options = {}) {
  const expectedPets = options.expectedPets ?? PET_CATALOG.length;
  const expectedItems = options.expectedItems ?? EQUIPMENT_CATALOG.length;
  const maxAttempts = options.maxAttempts ?? 10;
  const waitMs = options.waitMs ?? 800;

  const map = getDbNodeUrlMap(process.env);
  const supaKey = process.env.SUPABASE_KEY;
  const headers = {
    apikey: supaKey,
    Authorization: `Bearer ${supaKey}`,
    Prefer: 'count=exact',
  };
  const nodes = {
    legacy: map.DB_URL_LEGACY || 'http://192.168.1.4:5435',
    tuf: map.DB_URL_TUF || 'http://127.0.0.1:5435',
    supa: map.DB_URL_SUPA,
  };

  let lastResult = null;
  let lastFailureReason = null;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const out = {};
    let ok = true;
    let reason = null;

    for (const [name, base] of Object.entries(nodes)) {
      const [petsHead, itemsHead, felixUserResp, felixPetsResp, felixInvResp] = await Promise.all([
        fetch(`${base}/rest/v1/pets?select=pet_type&limit=1`, { headers }),
        fetch(`${base}/rest/v1/pet_items?select=item_id&limit=1`, { headers }),
        fetch(`${base}/rest/v1/users?user_id=eq.${userId}&select=user_id,username,linh_thach,gacha_pity`, { headers }),
        fetch(
          `${base}/rest/v1/user_pets?user_id=eq.${userId}&pet_type=in.(${[TARGET_UNIQUE_PET, ...TARGET_MYTHIC_PETS].join(',')})&select=pet_id,pet_type,pet_name,quantity,enchant_grade,is_unique`,
          { headers },
        ),
        fetch(
          `${base}/rest/v1/user_inventory?user_id=eq.${userId}&item_id=in.(mythic_selector_card,unique_selector_card)&select=item_id,quantity`,
          { headers },
        ),
      ]);

      const petsRange = petsHead.headers.get('content-range');
      const itemsRange = itemsHead.headers.get('content-range');
      const petsCount = parseExactCountFromContentRange(petsRange);
      const itemsCount = parseExactCountFromContentRange(itemsRange);
      const felixUser = felixUserResp.ok ? await felixUserResp.json() : [];
      const felixPets = felixPetsResp.ok ? await felixPetsResp.json() : [];
      const felixInv = felixInvResp.ok ? await felixInvResp.json() : [];

      out[name] = {
        endpoint: base,
        petsCountRange: petsRange,
        petsCount,
        petItemsCountRange: itemsRange,
        petItemsCount: itemsCount,
        user: Array.isArray(felixUser) ? felixUser[0] : felixUser,
        targetPets: felixPets,
        selectorCards: felixInv,
      };

      const ownedMythics = new Set((Array.isArray(felixPets) ? felixPets : []).map((p) => p.pet_type));
      const missingMythics = TARGET_MYTHIC_PETS.filter((pt) => !ownedMythics.has(pt));
      if (
        !petsHead.ok
        || !itemsHead.ok
        || petsCount !== expectedPets
        || itemsCount !== expectedItems
        || missingMythics.length > 0
      ) {
        ok = false;
        reason = `Node ${name} (${base}) failed parity: pets=${petsCount}/${expectedPets}, items=${itemsCount}/${expectedItems}, missingMythics=[${missingMythics.join(',')}]`;
      }
    }

    const [routerDbHealth, legacyHealth, tufHealth] = await Promise.all([
      fetch('https://api.thodong.com/_router/db-health').then((r) => r.json()),
      fetch('http://192.168.1.4:3000/health').then((r) => r.json()).catch(() => null),
      fetch('http://127.0.0.1:3000/health').then((r) => r.json()).catch(() => null),
    ]);

    const wm = routerDbHealth?.state?.syncWatermarks || {};
    const watermarksEqual = (
      typeof wm.legacy === 'number'
      && wm.legacy === wm.tuf
      && wm.legacy === wm.supa
    );
    const legacyLastErr = (legacyHealth?.dbSync || legacyHealth?.db)?.lastError ?? null;
    const tufLastErr = (tufHealth?.dbSync || tufHealth?.db)?.lastError ?? null;

    if (ok && (!routerDbHealth?.ok || routerDbHealth?.state?.syncLock !== null || !watermarksEqual || legacyLastErr !== null || tufLastErr !== null)) {
      ok = false;
      reason = `Sync health not converged: routerOk=${routerDbHealth?.ok}, syncLock=${routerDbHealth?.state?.syncLock}, watermarks=${JSON.stringify(wm)}, legacyLastErr=${legacyLastErr}, tufLastErr=${tufLastErr}`;
    }

    lastResult = {
      nodes: out,
      routerDbHealth,
      nodeLastErrors: { legacy: legacyLastErr, tuf: tufLastErr },
    };
    lastFailureReason = reason;

    if (ok) {
      return lastResult;
    }
    if (attempt < maxAttempts - 1) {
      await sleep(waitMs);
    }
  }

  throw new Error(`3-node parity assertion failed: ${lastFailureReason}`);
}

export async function main(deps = {}) {
  const client = deps.client || supabase;
  if (!client) throw new Error('Supabase client not initialized');
  const dryRun = deps.dryRun !== undefined ? Boolean(deps.dryRun) : process.argv.includes('--dry-run');
  const receiptPath = deps.receiptPath || RECEIPT_PATH;
  const userId = deps.targetUserId || TARGET_USER_ID;
  const auditKey = deps.auditKey || COMPENSATION_AUDIT_KEY;
  const refreshStateFn = deps.refreshDbControlState || refreshDbControlState;
  const adjustLtFn = deps.adjustUserLinhThachAtomic || adjustUserLinhThachAtomic;
  const adjustInvFn = deps.adjustInventoryQtyAtomic || adjustInventoryQtyAtomic;
  const syncFn = deps.triggerAllNodesSync || triggerAllNodesSync;
  const parityFn = deps.verifyThreeNodeParity || verifyThreeNodeParity;

  const controlState = await refreshStateFn(true);
  await verifyCatalogPrerequisites({ client });

  const localReceipt = readLocalReceipt(receiptPath);
  const dbAuditRow = await readDbAuditReceipt({ client, auditKey });
  const dbReceipt = dbAuditRow?.next_json && typeof dbAuditRow.next_json === 'object' ? dbAuditRow.next_json : null;

  const existingStatus = dbReceipt?.status === 'completed'
    ? 'completed'
    : (localReceipt?.status === 'completed' ? 'completed' : (dbReceipt?.status || localReceipt?.status || null));

  if (existingStatus === 'completed') {
    const finalReceipt = dbReceipt?.status === 'completed' ? dbReceipt : (localReceipt || dbReceipt);
    if ((!localReceipt || localReceipt.status !== 'completed') && finalReceipt) {
      writeLocalReceipt(finalReceipt, receiptPath);
    }
    const currentSnapshot = await snapshotUserState(userId, { client });
    const skippedResult = {
      ok: true,
      alreadyCompensated: true,
      skipped: true,
      auditRowId: dbAuditRow?.id || null,
      receiptPath,
      receipt: finalReceipt,
      currentSnapshot,
    };
    if (!deps.silent) {
      console.log(JSON.stringify(skippedResult, null, 2));
    }
    return skippedResult;
  }

  const beforeSnapshot = await snapshotUserState(userId, { client });
  if (!beforeSnapshot.user) {
    throw new Error(`Target user ${userId} not found in public.users`);
  }

  if (dryRun) {
    const ownedByTarget = beforeSnapshot.globalUniqueOwners.some((r) => String(r.user_id) === String(userId));
    const dryResult = {
      ok: true,
      dryRun: true,
      activeWriter: controlState?.activeWriter || 'unknown',
      alreadyCompensated: false,
      plannedGrants: {
        uniquePetOrFallbackCard: ownedByTarget
          ? { grant: 'none_already_owned_by_target', pet_type: TARGET_UNIQUE_PET }
          : (beforeSnapshot.globalUniqueOwners.length === 0
              ? { grant: TARGET_UNIQUE_PET, grade: 'B' }
              : { grant: 'unique_selector_card', qty: 1 }),
        mythicPets: TARGET_MYTHIC_PETS,
        linhThachDelta: COMPENSATION_LT_DELTA,
        mythicSelectorCardDelta: COMPENSATION_MYTHIC_CARDS,
      },
      beforeSnapshot,
    };
    if (!deps.silent) {
      console.log(JSON.stringify(dryResult, null, 2));
    }
    return dryResult;
  }

  // Initialize or resume step-level durable receipt
  const baseSteps = {
    ...(localReceipt?.steps || {}),
    ...(dbReceipt?.steps || {}),
  };

  const receipt = {
    compensationId: auditKey,
    targetUserId: userId,
    username: beforeSnapshot.user.username,
    status: 'in_progress',
    startedAt: dbReceipt?.startedAt || localReceipt?.startedAt || new Date().toISOString(),
    activeWriterAtStart: controlState?.activeWriter || 'unknown',
    beforeSnapshot: dbReceipt?.beforeSnapshot || localReceipt?.beforeSnapshot || beforeSnapshot,
    steps: baseSteps,
  };

  let auditRowId = dbAuditRow?.id ?? null;
  if (auditRowId === null) {
    const { data: createdAudit, error: createAuditErr } = await client
      .from('server_runtime_config_audit')
      .insert({
        config_key: auditKey,
        prev_json: beforeSnapshot,
        next_json: receipt,
        changed_by: 'compensate_v2_2B_fk_felix.mjs',
      })
      .select('id')
      .single();
    if (createAuditErr) {
      throw new Error(`Failed creating DB audit lock row: ${createAuditErr.message}`);
    }
    auditRowId = createdAudit.id;
  }
  await persistProgress(auditRowId, receipt, { client, receiptPath });

  // Step 1A: Unique pet thien_kiep_loi_ho_vuong (or +1 unique_selector_card ONLY if owned by another user)
  if (!receipt.steps.unique_pet_thien_kiep_loi_ho_vuong) {
    receipt.steps.unique_pet_thien_kiep_loi_ho_vuong = await grantUniquePetOrFallbackCard(userId, {
      client,
      adjustInventoryQtyAtomic: adjustInvFn,
    });
    await persistProgress(auditRowId, receipt, { client, receiptPath });
  }

  // Step 1B: Mythic pet tinh_ha_ngan_long
  if (!receipt.steps.mythic_pet_tinh_ha_ngan_long) {
    receipt.steps.mythic_pet_tinh_ha_ngan_long = await grantMythicPetIdempotentStep(userId, 'tinh_ha_ngan_long', { client });
    await persistProgress(auditRowId, receipt, { client, receiptPath });
  }

  // Step 1C: Mythic pet hong_mong_huyen_lang
  if (!receipt.steps.mythic_pet_hong_mong_huyen_lang) {
    receipt.steps.mythic_pet_hong_mong_huyen_lang = await grantMythicPetIdempotentStep(userId, 'hong_mong_huyen_lang', { client });
    await persistProgress(auditRowId, receipt, { client, receiptPath });
  }

  // Step 2: +2,604 LT atomically
  if (!receipt.steps.linh_thach_2604) {
    const ltRes = await adjustLtFn(userId, COMPENSATION_LT_DELTA, { client });
    if (!ltRes.ok) {
      throw new Error(`adjustUserLinhThachAtomic(${COMPENSATION_LT_DELTA}) failed: ${ltRes.error}`);
    }
    receipt.steps.linh_thach_2604 = {
      delta: COMPENSATION_LT_DELTA,
      newBalance: ltRes.newBalance,
      completedAt: new Date().toISOString(),
    };
    await persistProgress(auditRowId, receipt, { client, receiptPath });
  }

  // Step 3: +3x mythic_selector_card atomically
  if (!receipt.steps.mythic_selector_card_3) {
    const cardRes = await adjustInvFn(
      userId,
      'mythic_selector_card',
      'consumable',
      COMPENSATION_MYTHIC_CARDS,
      null,
      { client },
    );
    if (!cardRes.ok) {
      throw new Error(`adjustInventoryQtyAtomic(mythic_selector_card, +${COMPENSATION_MYTHIC_CARDS}) failed: ${cardRes.error}`);
    }
    receipt.steps.mythic_selector_card_3 = {
      item_id: 'mythic_selector_card',
      category: 'consumable',
      delta: COMPENSATION_MYTHIC_CARDS,
      newQty: cardRes.newQty,
      completedAt: new Date().toISOString(),
    };
    await persistProgress(auditRowId, receipt, { client, receiptPath });
  }

  const afterSnapshot = await snapshotUserState(userId, { client });
  receipt.status = 'completed';
  receipt.completedAt = new Date().toISOString();
  receipt.afterSnapshot = afterSnapshot;
  await persistProgress(auditRowId, receipt, { client, receiptPath });

  // Step 4: Force db-sync-now & assert 3-node parity
  const syncTriggerResults = await syncFn(controlState?.activeWriter);
  const parity = await parityFn(userId);

  const finalResult = {
    ok: true,
    alreadyCompensated: false,
    auditRowId,
    receiptPath,
    receipt,
    syncTriggerResults,
    parity,
  };
  if (!deps.silent) {
    console.log(JSON.stringify(finalResult, null, 2));
  }
  return finalResult;
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun) {
  main()
    .finally(() => {
      stopDbControlStatePoller();
    })
    .catch((err) => {
      console.error('[compensate_v2_2B_fk_felix] FATAL:', err);
      process.exit(1);
    });
}
