/**
 * scripts/sync_all_catalogs_supabase.mjs
 * Đồng bộ toàn bộ PET_CATALOG (241), EQUIPMENT_CATALOG (334), user_pets & user_roles lên Supabase/Local PG
 * qua batched .upsert() (chunks of 100), kích hoạt đồng bộ tức thì 3 nút (legacy, tuf, supa)
 * và xác minh đủ số bản ghi + 0 bản ghi lệch chuẩn trên cả 3 nút sau khi chạy.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import 'dotenv/config';
import { PET_CATALOG, PET_BY_TYPE, EQUIPMENT_CATALOG, ROLE_BY_ID } from '../src/data/catalog.js';
import { ROLE_PERKS_MAP } from '../src/services/profileService.js';
import {
  supabase,
  refreshDbControlState,
  getDbNodeUrlMap,
  stopDbControlStatePoller,
} from '../src/config/supabase.js';
import { getValidSyncTokens } from '../src/services/autoSyncService.js';

const __filename = fileURLToPath(import.meta.url);

export const UPSERT_CHUNK_SIZE = 100;
export const SELECT_PAGE_SIZE = 1000;
const MAX_PAGINATION_PAGES = 200;

export const REQUIRED_CANARY_PET_TYPES = [
  'thien_kiep_loi_ho_vuong',
  'tinh_ha_ngan_long',
  'hong_mong_huyen_lang',
  'kim_si_dai_bang_co',
  'hoang_tuyen_bi_ngan_elf',
];
export const REQUIRED_CANARY_ITEM_IDS = ['weapon_mythic_78'];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function sanitizeRolePerkForDb(raw) {
  return String(raw || '')
    .replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, '')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function chunkArray(arr, size = UPSERT_CHUNK_SIZE) {
  const chunks = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

export function validateCatalogBounds(pets = PET_CATALOG, items = EQUIPMENT_CATALOG) {
  const seenPets = new Set();
  for (const p of pets) {
    const id = String(p?.pet_type || '');
    if (!id || id.length > 50) {
      throw new Error(`Invalid pet_type length (expected 1..50): '${id}'`);
    }
    if (seenPets.has(id)) {
      throw new Error(`Duplicate pet_type in PET_CATALOG: '${id}'`);
    }
    seenPets.add(id);

    const name = String(p?.pet_name || '');
    if (!name || name.length > 100) {
      throw new Error(`Invalid pet_name length for '${id}' (expected 1..100): len=${name.length}`);
    }
    const rarity = String(p?.rarity || '');
    if (rarity.length > 30) {
      throw new Error(`Invalid rarity length for '${id}' (expected <=30): len=${rarity.length}`);
    }
    const element = String(p?.element || '');
    if (!element || element.length > 30) {
      throw new Error(`Invalid element length for '${id}' (expected 1..30): len=${element.length}`);
    }
    const skill = String(p?.hax_skill || 'Nội Tại Linh Thú');
    if (!skill || skill.length > 100) {
      throw new Error(`Invalid hax_skill length for '${id}' (expected 1..100): len=${skill.length}`);
    }
    for (const statKey of ['base_atk', 'base_def', 'base_spd']) {
      const val = Number(p?.[statKey] ?? 0);
      if (!Number.isFinite(val)) {
        throw new Error(`Non-finite ${statKey} for '${id}': ${p?.[statKey]}`);
      }
    }
  }

  const seenItems = new Set();
  for (const it of items) {
    const id = String(it?.item_id || '');
    if (!id || id.length > 50) {
      throw new Error(`Invalid item_id length (expected 1..50): '${id}'`);
    }
    if (seenItems.has(id)) {
      throw new Error(`Duplicate item_id in EQUIPMENT_CATALOG: '${id}'`);
    }
    seenItems.add(id);

    const name = String(it?.item_name || '');
    if (!name || name.length > 100) {
      throw new Error(`Invalid item_name length for '${id}' (expected 1..100): len=${name.length}`);
    }
    for (const col of ['item_type', 'rarity', 'element']) {
      const val = String(it?.[col] || '');
      if (!val || val.length > 30) {
        throw new Error(`Invalid ${col} length for '${id}' (expected 1..30): len=${val.length}`);
      }
    }
    if (it?.hax_skill && String(it.hax_skill).length > 100) {
      throw new Error(`Invalid hax_skill length for '${id}' (expected <=100): len=${String(it.hax_skill).length}`);
    }
    const dropRate = Number(it?.drop_rate ?? 0);
    if (!Number.isFinite(dropRate) || dropRate < 0) {
      throw new Error(`Invalid drop_rate for '${id}': ${it?.drop_rate}`);
    }
  }
}

export function buildPetUpsertRows(pets = PET_CATALOG) {
  return pets.map((p) => ({
    pet_type: p.pet_type,
    pet_name: p.pet_name,
    rarity: p.rarity,
    element: p.element,
    base_atk: Number(p.base_atk || 0),
    base_def: Number(p.base_def || 0),
    base_spd: Number(p.base_spd || 0),
    hax_skill: String(p.hax_skill || 'Nội Tại Linh Thú'),
    hax_description: String(p.hax_description || ''),
    icon: '',
  }));
}

export function buildItemUpsertRows(items = EQUIPMENT_CATALOG) {
  return items.map((it) => ({
    item_id: it.item_id,
    item_name: it.item_name,
    item_type: it.item_type,
    rarity: it.rarity,
    element: it.element,
    bonus_atk: Number(it.bonus_atk || 0),
    bonus_def: Number(it.bonus_def || 0),
    bonus_spd: Number(it.bonus_spd || 0),
    bonus_hp: Number(it.bonus_hp || 0),
    bonus_crit: Number(it.bonus_crit || 0),
    hax_skill: it.hax_skill || null,
    hax_description: String(it.hax_description || ''),
    drop_rate: Number(it.drop_rate ?? 0),
    icon: '',
  }));
}

export async function fetchAllRows(table, selectCols, orderCol, options = {}) {
  const client = options.client || supabase;
  const pageSize = options.pageSize || SELECT_PAGE_SIZE;
  const maxPages = options.maxPages || MAX_PAGINATION_PAGES;
  const out = [];
  let offset = 0;

  for (let page = 0; page < maxPages; page += 1) {
    let query = client
      .from(table)
      .select(selectCols);
    if (orderCol) {
      query = query.order(orderCol, { ascending: true });
    }
    query = query.range(offset, offset + pageSize - 1);
    const { data, error } = await query;
    if (error) throw new Error(`Failed reading ${table} (offset=${offset}): ${error.message}`);
    const rows = data || [];
    if (rows.length === 0) {
      return out;
    }
    out.push(...rows);
    offset += rows.length;
  }

  throw new Error(`Pagination limit (${maxPages} pages) exceeded while reading ${table} (fetched=${out.length})`);
}

function parseExactCountFromContentRange(headerVal) {
  const m = String(headerVal || '').match(/\/(\d+)\s*$/);
  return m ? Number(m[1]) : null;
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

export async function triggerCatalogThreeNodeSync(activeWriter) {
  const syncKey = getValidSyncTokens()[0] || process.env.BACKEND_API_KEY || '';
  const headers = {
    'Content-Type': 'application/json',
    ...(syncKey ? { 'x-sync-key': syncKey } : {}),
    ...(process.env.BACKEND_API_KEY ? { 'x-api-key': process.env.BACKEND_API_KEY } : {}),
  };

  const out = {};
  for (const [nodeName, baseUrl] of [
    ['legacy', 'http://192.168.1.4:3000'],
    ['tuf', 'http://127.0.0.1:3000'],
  ]) {
    out[`${nodeName}_sync_now`] = await postSyncEndpointWithBusyRetry(
      `${baseUrl}/api/admin/db-sync-now`,
      headers,
      { reason: 'catalog-upsert-sync' },
    );
  }

  if (activeWriter === 'tuf') {
    out.legacy_catchup = await postSyncEndpointWithBusyRetry(
      'http://192.168.1.4:3000/api/admin/db-catchup',
      headers,
      { restoreWriter: false, reason: 'catalog-upsert-sync' },
    );
  }

  return out;
}

export async function verifyCatalogThreeNodeParity({
  expectedPets = PET_CATALOG.length,
  expectedItems = EQUIPMENT_CATALOG.length,
  maxWaitAttempts = 10,
  waitDelayMs = 800,
} = {}) {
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

  let lastSnapshot = null;
  let lastMismatchReason = null;

  for (let attempt = 0; attempt < maxWaitAttempts; attempt += 1) {
    const perNode = {};
    let allMatch = true;
    let mismatch = null;

    for (const [name, base] of Object.entries(nodes)) {
      const [petsHead, itemsHead, canaryPetsResp, canaryItemsResp] = await Promise.all([
        fetch(`${base}/rest/v1/pets?select=pet_type&limit=1`, { headers }),
        fetch(`${base}/rest/v1/pet_items?select=item_id&limit=1`, { headers }),
        fetch(
          `${base}/rest/v1/pets?pet_type=in.(${REQUIRED_CANARY_PET_TYPES.join(',')})&select=pet_type`,
          { headers },
        ),
        fetch(
          `${base}/rest/v1/pet_items?item_id=in.(${REQUIRED_CANARY_ITEM_IDS.join(',')})&select=item_id`,
          { headers },
        ),
      ]);

      const petsRange = petsHead.headers.get('content-range');
      const itemsRange = itemsHead.headers.get('content-range');
      const petsCount = parseExactCountFromContentRange(petsRange);
      const itemsCount = parseExactCountFromContentRange(itemsRange);
      const canaryPets = canaryPetsResp.ok ? await canaryPetsResp.json() : [];
      const canaryItems = canaryItemsResp.ok ? await canaryItemsResp.json() : [];

      const foundCanaryPets = new Set((Array.isArray(canaryPets) ? canaryPets : []).map((r) => r.pet_type));
      const foundCanaryItems = new Set((Array.isArray(canaryItems) ? canaryItems : []).map((r) => r.item_id));
      const missingCanaryPets = REQUIRED_CANARY_PET_TYPES.filter((id) => !foundCanaryPets.has(id));
      const missingCanaryItems = REQUIRED_CANARY_ITEM_IDS.filter((id) => !foundCanaryItems.has(id));

      perNode[name] = {
        endpoint: base,
        petsCountRange: petsRange,
        petsCount,
        petItemsCountRange: itemsRange,
        petItemsCount: itemsCount,
        missingCanaryPets,
        missingCanaryItems,
      };

      if (
        !petsHead.ok
        || !itemsHead.ok
        || petsCount !== expectedPets
        || itemsCount !== expectedItems
        || missingCanaryPets.length > 0
        || missingCanaryItems.length > 0
      ) {
        allMatch = false;
        mismatch = `Node ${name} (${base}) parity mismatch: pets=${petsCount}/${expectedPets}, pet_items=${itemsCount}/${expectedItems}, missingPets=[${missingCanaryPets.join(',')}], missingItems=[${missingCanaryItems.join(',')}]`;
      }
    }

    lastSnapshot = perNode;
    lastMismatchReason = mismatch;
    if (allMatch) {
      return perNode;
    }
    if (attempt < maxWaitAttempts - 1) {
      await sleep(waitDelayMs);
    }
  }

  throw new Error(`3-node catalog parity verification failed: ${lastMismatchReason}`);
}

export async function main(options = {}) {
  const client = options.client || supabase;
  if (!client) throw new Error('Supabase client not initialized');
  const skipThreeNodeVerify = Boolean(options.skipThreeNodeVerify) || process.argv.includes('--skip-three-node-verify');

  validateCatalogBounds(PET_CATALOG, EQUIPMENT_CATALOG);

  let routerHealthBefore = null;
  if (!skipThreeNodeVerify) {
    try {
      routerHealthBefore = await fetch('https://api.thodong.com/_router/db-health').then((r) => r.json());
    } catch {
      routerHealthBefore = null;
    }
  }

  const controlState = await refreshDbControlState(true);
  const activeWriter = controlState?.activeWriter || routerHealthBefore?.state?.activeWriter || 'unknown';

  // 1. Sync public.pets (all 231 rows from PET_CATALOG) via batched .upsert()
  const petRows = buildPetUpsertRows(PET_CATALOG);
  let petUpserted = 0;
  for (const batch of chunkArray(petRows, UPSERT_CHUNK_SIZE)) {
    const { error } = await client
      .from('pets')
      .upsert(batch, { onConflict: 'pet_type' });
    if (error) throw new Error(`Failed upserting pets batch (offset=${petUpserted}): ${error.message}`);
    petUpserted += batch.length;
  }

  // 2. Sync public.pet_items (all 304 rows from EQUIPMENT_CATALOG) via batched .upsert()
  const itemRows = buildItemUpsertRows(EQUIPMENT_CATALOG);
  let itemUpserted = 0;
  for (const batch of chunkArray(itemRows, UPSERT_CHUNK_SIZE)) {
    const { error } = await client
      .from('pet_items')
      .upsert(batch, { onConflict: 'item_id' });
    if (error) throw new Error(`Failed upserting pet_items batch (offset=${itemUpserted}): ${error.message}`);
    itemUpserted += batch.length;
  }

  // 3. Sync public.user_pets
  const userPets = await fetchAllRows(
    'user_pets',
    'pet_id, pet_type, pet_rarity, element, hax_skill, hax_description',
    'pet_id',
    { client },
  );

  let userPetsUpdated = 0;
  for (const row of userPets) {
    const meta = PET_BY_TYPE[row.pet_type];
    if (!meta) continue;
    const targetSkill = String(meta.hax_skill || 'Nội Tại Linh Thú');
    const targetDesc = String(meta.hax_description || '');
    const needsUpdate = (
      (row.hax_skill || null) !== targetSkill
      || (row.hax_description || '') !== targetDesc
      || (row.pet_rarity || '') !== meta.rarity
      || (row.element || '') !== meta.element
    );
    if (needsUpdate) {
      const { error } = await client
        .from('user_pets')
        .update({
          pet_rarity: meta.rarity,
          element: meta.element,
          hax_skill: targetSkill,
          hax_description: targetDesc,
        })
        .eq('pet_id', row.pet_id);
      if (error) throw new Error(`Failed updating user_pets ${row.pet_id}: ${error.message}`);
      userPetsUpdated += 1;
    }
  }

  // 4. Sync public.user_roles
  const userRoles = await fetchAllRows(
    'user_roles',
    'id, role_id, role_name, role_perk',
    'id',
    { client },
  );

  let userRolesUpdated = 0;
  for (const row of userRoles) {
    const roleMeta = ROLE_BY_ID[row.role_id];
    const rawPerk = roleMeta?.perk || ROLE_PERKS_MAP[row.role_id];
    if (!rawPerk && !roleMeta) continue;

    const targetPerk = sanitizeRolePerkForDb(rawPerk || row.role_perk);
    const targetName = roleMeta?.name || row.role_name;
    if ((row.role_perk || '') !== targetPerk || (row.role_name || '') !== targetName) {
      const { error } = await client
        .from('user_roles')
        .update({
          role_name: targetName,
          role_perk: targetPerk,
        })
        .eq('id', row.id);
      if (error) throw new Error(`Failed updating user_roles ${row.id}: ${error.message}`);
      userRolesUpdated += 1;
    }
  }

  // 5. Post-sync verification on active writer
  const [
    { count: petsDbCount, error: petsCntErr },
    { count: petItemsDbCount, error: itemsCntErr },
    dbPetsList,
    dbItemsList,
    verifyUserPets,
    verifyUserRoles,
  ] = await Promise.all([
    client.from('pets').select('pet_type', { count: 'exact', head: true }),
    client.from('pet_items').select('item_id', { count: 'exact', head: true }),
    fetchAllRows('pets', 'pet_type', 'pet_type', { client }),
    fetchAllRows('pet_items', 'item_id', 'item_id', { client }),
    fetchAllRows('user_pets', 'pet_id, pet_type, pet_rarity, element, hax_skill, hax_description', 'pet_id', { client }),
    fetchAllRows('user_roles', 'id, role_id, role_name, role_perk', 'id', { client }),
  ]);

  if (petsCntErr) throw new Error(`Failed counting pets: ${petsCntErr.message}`);
  if (itemsCntErr) throw new Error(`Failed counting pet_items: ${itemsCntErr.message}`);

  const dbPetSet = new Set(dbPetsList.map((r) => r.pet_type));
  const dbItemSet = new Set(dbItemsList.map((r) => r.item_id));
  const missingPets = PET_CATALOG.filter((p) => !dbPetSet.has(p.pet_type)).map((p) => p.pet_type);
  const missingItems = EQUIPMENT_CATALOG.filter((it) => !dbItemSet.has(it.item_id)).map((it) => it.item_id);

  const staleUserPets = verifyUserPets.filter((r) => {
    const m = PET_BY_TYPE[r.pet_type];
    if (!m) return false;
    const expectedSkill = String(m.hax_skill || 'Nội Tại Linh Thú');
    const expectedDesc = String(m.hax_description || '');
    return (r.hax_skill || null) !== expectedSkill
      || (r.hax_description || '') !== expectedDesc
      || (r.pet_rarity || '') !== m.rarity
      || (r.element || '') !== m.element;
  });

  const staleUserRoles = verifyUserRoles.filter((r) => {
    const m = ROLE_BY_ID[r.role_id];
    const rawPerk = m?.perk || ROLE_PERKS_MAP[r.role_id];
    if (!rawPerk && !m) return false;
    return (r.role_perk || '') !== sanitizeRolePerkForDb(rawPerk || r.role_perk)
      || (m?.name && r.role_name !== m.name);
  });

  if (petsDbCount !== PET_CATALOG.length || missingPets.length > 0) {
    throw new Error(
      `Post-sync pets count mismatch: db=${petsDbCount}, expected=${PET_CATALOG.length}, missing=${missingPets.slice(0, 10).join(',')}`,
    );
  }
  if (petItemsDbCount !== EQUIPMENT_CATALOG.length || missingItems.length > 0) {
    throw new Error(
      `Post-sync pet_items count mismatch: db=${petItemsDbCount}, expected=${EQUIPMENT_CATALOG.length}, missing=${missingItems.slice(0, 10).join(',')}`,
    );
  }
  if (staleUserPets.length > 0 || staleUserRoles.length > 0) {
    throw new Error(`Post-sync verification failed: staleUserPets=${staleUserPets.length}, staleUserRoles=${staleUserRoles.length}`);
  }

  // 6. Force immediate 3-node mirror flush & verify all 3 PostgREST endpoints (legacy, tuf, supa)
  let threeNodeSync = null;
  let threeNodeParity = null;
  if (!skipThreeNodeVerify) {
    threeNodeSync = await triggerCatalogThreeNodeSync(activeWriter);
    threeNodeParity = await verifyCatalogThreeNodeParity({
      expectedPets: PET_CATALOG.length,
      expectedItems: EQUIPMENT_CATALOG.length,
    });
  }

  const summary = {
    activeWriter,
    petCatalogExpected: PET_CATALOG.length,
    petUpserted,
    petsDbCount,
    missingPetsCount: missingPets.length,
    itemCatalogExpected: EQUIPMENT_CATALOG.length,
    itemUpserted,
    petItemsDbCount,
    missingItemsCount: missingItems.length,
    userPetsTotal: userPets.length,
    userPetsUpdated,
    staleUserPetsAfter: staleUserPets.length,
    userRolesTotal: userRoles.length,
    userRolesUpdated,
    staleUserRolesAfter: staleUserRoles.length,
    threeNodeSync,
    threeNodeParity,
  };

  console.log(JSON.stringify(summary, null, 2));
  return summary;
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun) {
  main()
    .finally(() => {
      stopDbControlStatePoller();
    })
    .catch((err) => {
      console.error('[sync_all_catalogs_supabase] FATAL:', err);
      process.exit(1);
    });
}
