/**
 * src/services/uniqueForgeService.js
 * Hệ thống « Dung Luyện Độc Nhất » (SuMi Ver 2.2 — Đợt 3.1):
 * - 2 Cửa duy nhất:
 *   + 'pet': [Dung Luyện Linh Thú] -> 100% 1 Linh Thú Độc Nhất chưa ai sở hữu (loại trừ đồ Fuyumi).
 *   + 'vault': [Dung Luyện Vạn Bảo (Ngẫu Nhiên)] -> 1 món Độc Nhất chưa ai sở hữu từ bể gộp Pháp Bảo + Linh Vực/Thần Thức/Thần Cảnh.
 * - Chi phí: 35 phôi Thần Thoại thường hợp lệ trộn tự do (Pet + Pháp Bảo + Lãnh Địa) + 120.000 LT (tỉ lệ 65%).
 * - Khi thất bại (35%): tiêu hao 120.000 LT + 10 phôi giá trị thấp nhất (giữ lại 25 phôi), hồi chiêu 3 ngày.
 * - Chặn rửa đồ từ nguồn daily_shop & explorer_salvage qua cột non_gacha_qty.
 * - Loại trừ tài sản đang xuất trận, đang trang bị (giữ 1 bản nếu SL > 1), đang đi /explorer, Nhân Viên /quanli, và Tam Thú Thần Tháp.
 * - Sắp xếp phôi giá trị thấp nhất trước; xác nhận 2 bước nếu có phôi Lv > 1 || Star > 1 || Ấn > D || Ví Bé > 0; hoàn 100% wallet_lt Pet bị xóa.
 * - Hồi chiêu 14 ngày khi thành công (unique_forge_next_at) + Thẻ Tẩy Trần Dung Luyện (unique_forge_reset_card).
 * Tuyệt đối KHÔNG dùng emoji Unicode Windows.
 */

import { supabase as defaultSupabase } from '../config/supabase.js';
import { appendUniqueCacheParams, invalidateUniqueOwnersMapCache } from './wikiService.js';
import {
  PET_CATALOG,
  PET_BY_TYPE,
  EQUIPMENT_CATALOG,
  EQUIPMENT_BY_ID,
  DOMAIN_CATALOG,
  DOMAIN_BY_ID,
  DIVINE_SENSE_CATALOG,
  DIVINE_SENSE_BY_ID,
  DIVINE_REALM_CATALOG,
  DIVINE_REALM_BY_ID,
  MYTHIC_UNIQUE_PET_TYPES,
  MYTHIC_UNIQUE_ITEM_IDS,
  MYTHIC_UNIQUE_DOMAIN_IDS,
  MYTHIC_UNIQUE_SENSE_IDS,
  MYTHIC_UNIQUE_REALM_IDS,
  ALL_PET_EVOLUTIONS,
  ALL_EQUIP_EVOLUTIONS,
  PUBLIC_BASE_URL,
  publicAssetUrl,
  ENCHANT_GRADE_ORDER,
  normalizeEnchantGrade,
  rollDefaultEnchantGrade,
} from '../data/catalog.js';
import {
  em,
  uiEm,
  petEmoji,
  itemEmoji,
  domainEmoji,
  senseEmoji,
  realmEmojiById,
  gradeEmoji,
  tierEmoji,
} from '../config/emojiHelper.js';
import { withGlobalUserLock } from '../utils/userMutex.js';
import { adjustUserLinhThachAtomic, adjustInventoryQtyAtomic } from '../utils/atomicLedger.js';
import { sanitizeUserId, ensureUserInitializedWithClient, pickCleanDisplayValue } from './profileService.js';
import { clearStaleLoadoutReferences, invalidateInventoryCache } from './inventoryService.js';
import { getLockedThuTrieuPetId } from './thuTrieuService.js';
import { invalidateUniqueItemCard, invalidateUniquePetCard } from './staticAssetCacheService.js';
import { trackQuestActivity } from './questService.js';
import { pickWeightedUniquePet } from '../utils/uniquePetRollHelper.js';

export const UNIQUE_FORGE_FODDER_REQUIRED = 35;
export const UNIQUE_FORGE_COST_LT = 120000;
export const UNIQUE_FORGE_COOLDOWN_MS = 14 * 86400 * 1000;
export const UNIQUE_FORGE_SUCCESS_RATE = 0.65;
export const UNIQUE_FORGE_FAIL_FODDER_BURN = 10;
export const UNIQUE_FORGE_FAIL_COOLDOWN_MS = 3 * 86400 * 1000;

const MAX_CONFLICT_RETRIES = 3;

export function computeUsableFodderQty(row) {
  const qty = Math.max(0, Math.floor(Number(row?.quantity ?? 1)) || 0);
  const nonGacha = Math.max(0, Math.floor(Number(row?.non_gacha_qty || 0)) || 0);
  return Math.max(0, qty - nonGacha);
}

function getDomainMetaByRow(row) {
  if (!row) return null;
  if (row.entity_kind === 'domain') return DOMAIN_BY_ID[row.entity_id] || null;
  if (row.entity_kind === 'sense') return DIVINE_SENSE_BY_ID[row.entity_id] || null;
  if (row.entity_kind === 'realm') return DIVINE_REALM_BY_ID[row.entity_id] || null;
  return DOMAIN_BY_ID[row.entity_id] || DIVINE_SENSE_BY_ID[row.entity_id] || DIVINE_REALM_BY_ID[row.entity_id] || null;
}

function isCleanMythicFodderPet(row) {
  if (!row) return false;
  const meta = PET_BY_TYPE[row.pet_type];
  if (!meta) return false;
  if (meta.rarity_key !== 'mythic') return false;
  if (row.pet_type === 'cuu_vi_hong_ho' || meta.is_exclusive_fuyumi) return false;
  if (row.is_unique || meta.is_unique || MYTHIC_UNIQUE_PET_TYPES.has(row.pet_type)) return false;
  if (row.is_evolved || row.is_hon_nguyen || ALL_PET_EVOLUTIONS[row.pet_type]) return false;
  return true;
}

function isCleanMythicFodderItem(row) {
  if (!row) return false;
  const meta = EQUIPMENT_BY_ID[row.item_id];
  if (!meta) return false;
  if (meta.rarity_key !== 'mythic') return false;
  if (meta.is_exclusive_fuyumi || meta.is_hon_nguyen_only) return false;
  if (row.is_unique || meta.is_unique || MYTHIC_UNIQUE_ITEM_IDS.has(row.item_id)) return false;
  if (row.is_evolved) return false;
  return true;
}

function isCleanMythicFodderDomain(row) {
  if (!row) return false;
  const meta = getDomainMetaByRow(row);
  if (!meta) return false;
  if (meta.rarity_key !== 'mythic') return false;
  if (meta.is_exclusive_fuyumi) return false;
  const isUniqueCatalog = Boolean(
    meta.is_unique
    || MYTHIC_UNIQUE_DOMAIN_IDS.has(row.entity_id)
    || MYTHIC_UNIQUE_SENSE_IDS.has(row.entity_id)
    || MYTHIC_UNIQUE_REALM_IDS.has(row.entity_id),
  );
  if (row.is_unique || isUniqueCatalog) return false;
  return true;
}

function formatRemainingDurationVi(ms) {
  const safeMs = Math.max(0, Number(ms) || 0);
  if (safeMs <= 0) return '0 giây';
  const totalSec = Math.ceil(safeMs / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  if (days > 0) return `${days} ngày ${hours} giờ`;
  if (hours > 0) return `${hours} giờ ${mins} phút`;
  return `${Math.max(1, mins)} phút`;
}

function resolveForgePoolsCatalog() {
  const uniquePets = PET_CATALOG.filter(
    (p) => p.rarity_key === 'mythic' && p.is_unique && !p.is_exclusive_fuyumi && p.pet_type !== 'cuu_vi_hong_ho',
  );
  const uniqueEquips = EQUIPMENT_CATALOG.filter(
    (e) => e.rarity_key === 'mythic' && e.is_unique && !e.is_exclusive_fuyumi && !e.is_retired_fuyumi_legacy && Number(e.drop_rate ?? 0) > 0 && !e.is_hon_nguyen_only && ['weapon', 'gem', 'soul'].includes(e.item_type),
  );
  const uniqueDomains = DOMAIN_CATALOG.filter((d) => d.rarity_key === 'mythic' && d.is_unique && !d.is_exclusive_fuyumi);
  const uniqueSenses = DIVINE_SENSE_CATALOG.filter((s) => s.rarity_key === 'mythic' && s.is_unique && !s.is_exclusive_fuyumi);
  const uniqueRealms = DIVINE_REALM_CATALOG.filter((r) => r.rarity_key === 'mythic' && r.is_unique && !r.is_exclusive_fuyumi);

  return { uniquePets, uniqueEquips, uniqueDomains, uniqueSenses, uniqueRealms };
}

function isMissingOptionalTableError(err) {
  if (!err) return false;
  const code = String(err.code || '').trim().toUpperCase();
  if (code === '42P01' || code === 'PGRST205') return true;
  const msg = String(err.message || err || '');
  return /relation .* does not exist|could not find the table .* in the schema cache|no such table|table .* (?:does not exist|not found|missing)|(?:missing|unknown) .* table/i.test(msg);
}

async function safeOptionalSelect(queryOrFn, context = 'optionalSelect') {
  try {
    const builderOrPromise = typeof queryOrFn === 'function' ? queryOrFn() : queryOrFn;
    if (!builderOrPromise) return null;
    const res = await builderOrPromise;
    if (res?.error) {
      if (isMissingOptionalTableError(res.error)) return null;
      throw new Error(`UniqueForge ${context} failed: ${res.error.message || JSON.stringify(res.error)}`);
    }
    return res?.data ?? null;
  } catch (err) {
    if (isMissingOptionalTableError(err)) return null;
    throw err;
  }
}

async function loadForgeUserAndLocks(client, cleanId, opts = {}) {
  let user = null;
  if (opts.supabase !== undefined) {
    const { data: uRow, error: uErr } = await client
      .from('users')
      .select('*')
      .eq('user_id', cleanId)
      .maybeSingle();
    if (uErr) throw new Error(`UniqueForge read user failed: ${uErr.message}`);
    user = uRow;
  } else {
    const initRes = await ensureUserInitializedWithClient(client, cleanId, {
      username: pickCleanDisplayValue(opts.username, opts.fallbackUsername),
      avatarUrl: pickCleanDisplayValue(opts.avatarUrl),
    });
    user = initRes?.user || null;
  }

  const [petsRes, itemsRes, domainsRes, invRes, expRow, towerRow, loadoutRows, lockedThuTrieuPetId] = await Promise.all([
    client.from('user_pets').select('*').eq('user_id', cleanId),
    client.from('user_pet_items').select('*').eq('user_id', cleanId),
    client.from('user_domains').select('*').eq('user_id', cleanId),
    client.from('user_inventory').select('item_id, quantity').eq('user_id', cleanId).eq('item_id', 'unique_forge_reset_card').maybeSingle(),
    safeOptionalSelect(() => {
      const tbl = client.from('explorer_expeditions');
      return tbl ? tbl.select('*').eq('user_id', cleanId).eq('status', 'active').maybeSingle() : null;
    }, 'explorer_expeditions'),
    safeOptionalSelect(() => {
      const tbl = client.from('user_team_tower');
      return tbl ? tbl.select('*').eq('user_id', cleanId).maybeSingle() : null;
    }, 'user_team_tower'),
    safeOptionalSelect(() => {
      const tbl = client.from('user_loadouts');
      return tbl
        ? tbl
          .select('pet_id, weapon_id, gem_id, soul_id, domain_id, sense_id, realm_id, is_initialized')
          .eq('user_id', cleanId)
        : null;
    }, 'user_loadouts'),
    getLockedThuTrieuPetId(cleanId, { supabase: client, failClosed: true }),
  ]);

  if (petsRes?.error) throw new Error(`UniqueForge read user_pets failed: ${petsRes.error.message}`);
  if (itemsRes?.error) throw new Error(`UniqueForge read user_pet_items failed: ${itemsRes.error.message}`);
  if (domainsRes?.error) throw new Error(`UniqueForge read user_domains failed: ${domainsRes.error.message}`);
  if (invRes?.error) throw new Error(`UniqueForge read user_inventory failed: ${invRes.error.message}`);

  const userPetIds = (petsRes?.data || [])
    .map((p) => Number(p?.pet_id))
    .filter((id) => Number.isFinite(id) && id > 0);
  const staffRows = userPetIds.length > 0
    ? await safeOptionalSelect(() => {
      const tbl = client.from('user_shop_staff');
      return tbl ? tbl.select('pet_id').in('pet_id', userPetIds) : null;
    }, 'user_shop_staff')
    : [];

  const busyPetId = expRow?.pet_id != null ? String(expRow.pet_id) : null;
  const busyEquipIds = new Set((Array.isArray(expRow?.locked_equip_ids) ? expRow.locked_equip_ids : []).map(String));
  const busyDomainIds = new Set((Array.isArray(expRow?.locked_domain_ids) ? expRow.locked_domain_ids : []).map(String));

  const staffPetIds = new Set(
    (Array.isArray(staffRows) ? staffRows : [])
      .map((s) => s?.pet_id)
      .filter((v) => v !== null && v !== undefined)
      .map(String),
  );

  const towerPetIds = new Set(
    [towerRow?.slot1_pet_id, towerRow?.slot2_pet_id, towerRow?.slot3_pet_id]
      .filter((v) => v !== null && v !== undefined)
      .map(String),
  );
  const towerItemIds = new Set(
    [
      towerRow?.slot1_weapon_id, towerRow?.slot1_gem_id, towerRow?.slot1_soul_id,
      towerRow?.slot2_weapon_id, towerRow?.slot2_gem_id, towerRow?.slot2_soul_id,
      towerRow?.slot3_weapon_id, towerRow?.slot3_gem_id, towerRow?.slot3_soul_id,
    ].filter(Boolean).map(String),
  );
  const towerDomainKeys = new Set();
  const towerDomainRawIds = new Set();
  const towerDomainId = towerRow?.domain_id ?? towerRow?.slot1_domain_id;
  const towerSenseId = towerRow?.sense_id ?? towerRow?.slot1_sense_id;
  const towerRealmId = towerRow?.realm_id ?? towerRow?.slot1_realm_id;
  if (towerDomainId) {
    towerDomainKeys.add(`domain:${towerDomainId}`);
    towerDomainRawIds.add(String(towerDomainId));
  }
  if (towerSenseId) {
    towerDomainKeys.add(`sense:${towerSenseId}`);
    towerDomainRawIds.add(String(towerSenseId));
  }
  if (towerRealmId) {
    towerDomainKeys.add(`realm:${towerRealmId}`);
    towerDomainRawIds.add(String(towerRealmId));
  }

  const activeLoadouts = (Array.isArray(loadoutRows) ? loadoutRows : [])
    .filter((lo) => lo && lo.is_initialized !== false);
  const loadoutPetIds = new Set(
    activeLoadouts
      .map((lo) => lo.pet_id)
      .filter((v) => v !== null && v !== undefined && String(v).trim() !== '')
      .map(String),
  );
  const loadoutItemIds = new Set(
    activeLoadouts
      .flatMap((lo) => [lo.weapon_id, lo.gem_id, lo.soul_id])
      .filter((v) => v !== null && v !== undefined && String(v).trim() !== '')
      .map(String),
  );
  const loadoutDomainIds = new Set(
    activeLoadouts
      .flatMap((lo) => [lo.domain_id, lo.sense_id, lo.realm_id])
      .filter((v) => v !== null && v !== undefined && String(v).trim() !== '')
      .map(String),
  );

  return {
    user,
    pets: petsRes?.data || [],
    items: itemsRes?.data || [],
    domains: domainsRes?.data || [],
    resetCardQty: Number(invRes?.data?.quantity || 0),
    locks: {
      isExploring: Boolean(expRow),
      busyPetId,
      busyEquipIds,
      busyDomainIds,
      staffPetIds,
      towerPetIds,
      towerItemIds,
      towerDomainKeys,
      towerDomainRawIds,
      loadoutPetIds,
      loadoutItemIds,
      loadoutDomainIds,
      thuTrieuPetId: lockedThuTrieuPetId !== null ? String(lockedThuTrieuPetId) : null,
    },
  };
}

function buildEligibleFodderEntries(pets, items, domains, locks) {
  const entries = [];
  let nonGachaExcluded = 0;
  let lockedExcluded = 0;
  let thuTrieuExcluded = 0;

  for (const p of pets) {
    if (!isCleanMythicFodderPet(p)) continue;
    const qty = Math.max(0, Math.floor(Number(p.quantity ?? 1)) || 0);
    if (qty <= 0) continue;
    const usable = computeUsableFodderQty(p);
    nonGachaExcluded += Math.max(0, qty - usable);
    if (usable <= 0) continue;

    const isThuTrieuLocked = Boolean(locks.thuTrieuPetId != null && String(p.pet_id) === String(locks.thuTrieuPetId));
    if (p.is_active === true) {
      if (isThuTrieuLocked) thuTrieuExcluded += 1;
      lockedExcluded += usable;
      continue;
    }

    const isKeepOneLocked = Boolean(
      p.status === 'exploring'
      || p.status === 'injured'
      || (locks.isExploring && locks.busyPetId != null && String(p.pet_id) === locks.busyPetId)
      || isThuTrieuLocked
      || locks.staffPetIds.has(String(p.pet_id))
      || locks.towerPetIds.has(String(p.pet_id))
      || locks.loadoutPetIds?.has(String(p.pet_id)),
    );
    const maxConsumable = isKeepOneLocked ? Math.min(usable, Math.max(0, qty - 1)) : Math.min(usable, qty);
    if (maxConsumable <= 0) {
      if (isThuTrieuLocked) thuTrieuExcluded += usable;
      lockedExcluded += usable;
      continue;
    }
    if (maxConsumable < usable) {
      if (isThuTrieuLocked) thuTrieuExcluded += usable - maxConsumable;
      lockedExcluded += usable - maxConsumable;
    }

    const level = Math.max(1, Number(p.level || 1));
    const star = Math.max(1, Number(p.star || 1));
    const grade = normalizeEnchantGrade(p.enchant_grade || 'D');
    const gradeRank = Math.max(0, ENCHANT_GRADE_ORDER.indexOf(grade));
    const walletLt = Math.max(0, Math.floor(Number(p.wallet_lt || 0)));
    const isHighValue = level > 1 || star > 1 || grade !== 'D' || walletLt > 0;

    entries.push({
      kind: 'pet',
      kindOrder: 2,
      row: p,
      pkCol: 'pet_id',
      pkVal: p.pet_id,
      entityId: p.pet_type,
      name: p.pet_name || PET_BY_TYPE[p.pet_type]?.pet_name || p.pet_type,
      qty,
      nonGachaQty: Math.max(0, Number(p.non_gacha_qty || 0)),
      usable,
      keepOneLocked: isKeepOneLocked,
      maxConsumable,
      level,
      star,
      grade,
      gradeRank,
      walletLt,
      isHighValue,
    });
  }

  for (const it of items) {
    if (!isCleanMythicFodderItem(it)) continue;
    const qty = Math.max(0, Math.floor(Number(it.quantity ?? 1)) || 0);
    if (qty <= 0) continue;
    const usable = computeUsableFodderQty(it);
    nonGachaExcluded += Math.max(0, qty - usable);
    if (usable <= 0) continue;

    const isKeepOneLocked = Boolean(
      String(it.equipped_to_pet || '').trim()
      || String(it.slot || '').trim()
      || (locks.isExploring && locks.busyEquipIds.has(String(it.item_id)))
      || locks.towerItemIds.has(String(it.item_id))
      || locks.loadoutItemIds?.has(String(it.item_id)),
    );
    const maxConsumable = isKeepOneLocked ? Math.min(usable, Math.max(0, qty - 1)) : Math.min(usable, qty);
    if (maxConsumable <= 0) {
      lockedExcluded += usable;
      continue;
    }
    if (maxConsumable < usable) {
      lockedExcluded += usable - maxConsumable;
    }

    const grade = normalizeEnchantGrade(it.enchant_grade || 'D');
    const gradeRank = Math.max(0, ENCHANT_GRADE_ORDER.indexOf(grade));
    const isHighValue = grade !== 'D';

    entries.push({
      kind: 'item',
      kindOrder: 1,
      row: it,
      pkCol: 'id',
      pkVal: it.id,
      entityId: it.item_id,
      name: (it.is_evolved && ALL_EQUIP_EVOLUTIONS[it.item_id]?.evolved_name) || EQUIPMENT_BY_ID[it.item_id]?.item_name || it.item_id,
      subKind: EQUIPMENT_BY_ID[it.item_id]?.item_type || it.slot || 'weapon',
      qty,
      nonGachaQty: Math.max(0, Number(it.non_gacha_qty || 0)),
      usable,
      keepOneLocked: isKeepOneLocked,
      maxConsumable,
      level: 1,
      star: 1,
      grade,
      gradeRank,
      walletLt: 0,
      isHighValue,
    });
  }

  for (const dm of domains) {
    if (!isCleanMythicFodderDomain(dm)) continue;
    const qty = Math.max(0, Math.floor(Number(dm.quantity ?? 1)) || 0);
    if (qty <= 0) continue;
    const usable = computeUsableFodderQty(dm);
    nonGachaExcluded += Math.max(0, qty - usable);
    if (usable <= 0) continue;

    const isKeepOneLocked = Boolean(
      dm.is_equipped === true
      || (locks.isExploring && locks.busyDomainIds.has(String(dm.entity_id)))
      || locks.towerDomainKeys.has(`${dm.entity_kind}:${dm.entity_id}`)
      || locks.towerDomainRawIds.has(String(dm.entity_id))
      || locks.loadoutDomainIds?.has(String(dm.entity_id)),
    );
    const maxConsumable = isKeepOneLocked ? Math.min(usable, Math.max(0, qty - 1)) : Math.min(usable, qty);
    if (maxConsumable <= 0) {
      lockedExcluded += usable;
      continue;
    }
    if (maxConsumable < usable) {
      lockedExcluded += usable - maxConsumable;
    }

    const meta = getDomainMetaByRow(dm);
    entries.push({
      kind: 'domain',
      kindOrder: 0,
      row: dm,
      pkCol: 'id',
      pkVal: dm.id,
      entityId: dm.entity_id,
      subKind: dm.entity_kind || 'domain',
      name: meta?.name || dm.entity_id,
      qty,
      nonGachaQty: Math.max(0, Number(dm.non_gacha_qty || 0)),
      usable,
      keepOneLocked: isKeepOneLocked,
      maxConsumable,
      level: 1,
      star: 1,
      grade: 'D',
      gradeRank: 0,
      walletLt: 0,
      isHighValue: false,
    });
  }

  // Lowest-value first: level=1, star=1, grade='D', wallet_lt=0 before upgraded/enchanted/wallet rows
  entries.sort((a, b) => {
    const hvDiff = (a.isHighValue ? 1 : 0) - (b.isHighValue ? 1 : 0);
    if (hvDiff !== 0) return hvDiff;
    if (a.gradeRank !== b.gradeRank) return a.gradeRank - b.gradeRank;
    if (a.level !== b.level) return a.level - b.level;
    if (a.star !== b.star) return a.star - b.star;
    if (a.walletLt !== b.walletLt) return a.walletLt - b.walletLt;
    if (a.kindOrder !== b.kindOrder) return a.kindOrder - b.kindOrder;
    return String(a.entityId).localeCompare(String(b.entityId));
  });

  const breakdown = {
    pets: entries.filter((e) => e.kind === 'pet').reduce((s, e) => s + e.maxConsumable, 0),
    items: entries.filter((e) => e.kind === 'item').reduce((s, e) => s + e.maxConsumable, 0),
    domains: entries.filter((e) => e.kind === 'domain').reduce((s, e) => s + e.maxConsumable, 0),
  };
  const totalUsable = breakdown.pets + breakdown.items + breakdown.domains;

  return { entries, breakdown, totalUsable, nonGachaExcluded, lockedExcluded, thuTrieuExcluded };
}

async function queryAvailableUniqueCandidates(client, door) {
  const { uniquePets, uniqueEquips, uniqueDomains, uniqueSenses, uniqueRealms } = resolveForgePoolsCatalog();

  if (door === 'pet') {
    const petIds = uniquePets.map((p) => p.pet_type);
    const taken = new Set();
    if (petIds.length > 0) {
      const { data: rows, error } = await client
        .from('user_pets')
        .select('pet_type')
        .eq('is_unique', true)
        .in('pet_type', petIds);
      if (error) throw new Error(`UniqueForge query unique pets failed: ${error.message}`);
      for (const r of rows || []) {
        if (r?.pet_type) taken.add(String(r.pet_type));
      }
    }
    const avail = uniquePets
      .filter((p) => !taken.has(p.pet_type))
      .map((p) => ({ kind: 'pet', key: `pet:${p.pet_type}`, id: p.pet_type, meta: p }));
    return { total: uniquePets.length, avail };
  }

  const equipIds = uniqueEquips.map((e) => e.item_id);
  const allDomainEntities = [
    ...uniqueDomains.map((d) => ({ kind: 'domain', id: d.domain_id, meta: d })),
    ...uniqueSenses.map((s) => ({ kind: 'sense', id: s.sense_id, meta: s })),
    ...uniqueRealms.map((r) => ({ kind: 'realm', id: r.realm_id, meta: r })),
  ];
  const domainIds = allDomainEntities.map((x) => x.id);

  const [takenItemsRes, takenDomainsRes] = await Promise.all([
    equipIds.length > 0
      ? client.from('user_pet_items').select('item_id').eq('is_unique', true).in('item_id', equipIds)
      : Promise.resolve({ data: [], error: null }),
    domainIds.length > 0
      ? client.from('user_domains').select('entity_kind, entity_id').eq('is_unique', true).in('entity_id', domainIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (takenItemsRes?.error) throw new Error(`UniqueForge query unique items failed: ${takenItemsRes.error.message}`);
  if (takenDomainsRes?.error) throw new Error(`UniqueForge query unique domains failed: ${takenDomainsRes.error.message}`);

  const takenEquips = new Set((takenItemsRes?.data || []).map((r) => String(r.item_id)));
  const takenDomains = new Set();
  for (const r of takenDomainsRes?.data || []) {
    if (r?.entity_id) {
      takenDomains.add(`${r.entity_kind || 'domain'}:${r.entity_id}`);
      takenDomains.add(String(r.entity_id));
    }
  }

  const avail = [
    ...uniqueEquips
      .filter((e) => !takenEquips.has(e.item_id))
      .map((e) => ({ kind: 'item', key: `item:${e.item_id}`, id: e.item_id, meta: e })),
    ...allDomainEntities
      .filter((d) => !takenDomains.has(`${d.kind}:${d.id}`) && !takenDomains.has(d.id))
      .map((d) => ({ kind: d.kind, key: `${d.kind}:${d.id}`, id: d.id, meta: d.meta })),
  ];

  return {
    total: uniqueEquips.length + allDomainEntities.length,
    avail,
  };
}

function selectFodderPlan(entries, requiredQty = UNIQUE_FORGE_FODDER_REQUIRED) {
  let remaining = requiredQty;
  const chosen = [];
  for (const entry of entries) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, entry.maxConsumable);
    if (take <= 0) continue;
    const willDeleteRow = take >= entry.qty && !entry.keepOneLocked;
    chosen.push({
      ...entry,
      consumeQty: take,
      willDeleteRow,
      walletRefundLt: (entry.kind === 'pet' && willDeleteRow) ? entry.walletLt : 0,
    });
    remaining -= take;
  }
  const highValueFodder = chosen
    .filter((c) => c.isHighValue)
    .map((c) => ({
      kind: c.kind,
      id: c.entityId,
      name: c.name,
      consume_qty: c.consumeQty,
      level: c.level,
      star: c.star,
      enchant_grade: c.grade,
      wallet_lt: c.walletLt,
      will_delete_row: c.willDeleteRow,
    }));
  return { chosen, remaining, highValueFodder };
}

async function restoreFodderRollbacks(client, rollbacks = []) {
  let allRestored = true;
  let failedCount = 0;
  for (let i = rollbacks.length - 1; i >= 0; i -= 1) {
    const rb = rollbacks[i];
    try {
      if (rb.action === 'update') {
        const updRes = await client.from(rb.table).update({ quantity: rb.prevQty }).eq(rb.pkCol, rb.pkVal);
        if (updRes?.error) {
          allRestored = false;
          failedCount += 1;
          console.error(`[UniqueForge] Rollback update failed (${rb.table} ${rb.pkCol}=${rb.pkVal}):`, updRes.error);
        }
      } else if (rb.action === 'delete') {
        const res = await client.from(rb.table).insert({ ...rb.row });
        if (res?.error) {
          const clone = { ...rb.row };
          delete clone[rb.pkCol];
          const retryRes = await client.from(rb.table).insert(clone);
          if (retryRes?.error) {
            allRestored = false;
            failedCount += 1;
            console.error(`[UniqueForge] Rollback insert failed (${rb.table} ${rb.pkCol}=${rb.pkVal}):`, retryRes.error, 'initial:', res.error);
          }
        }
      }
    } catch (err) {
      allRestored = false;
      failedCount += 1;
      console.error(`[UniqueForge] Rollback exception (${rb.table} ${rb.pkCol}=${rb.pkVal}):`, err);
    }
  }
  return { ok: allRestored, failedCount };
}

async function insertUniqueCandidate(client, cleanId, cand, rng) {
  if (cand.kind === 'pet') {
    const p = cand.meta;
    const rolledGrade = rollDefaultEnchantGrade(rng);
    const { error } = await client.from('user_pets').insert({
      user_id: cleanId,
      pet_name: p.pet_name,
      pet_type: p.pet_type,
      pet_rarity: p.rarity,
      element: p.element,
      hax_skill: p.hax_skill || null,
      hax_description: p.hax_description || '',
      level: 1,
      star: 1,
      atk: Number(p.base_atk || 100),
      def: Number(p.base_def || 100),
      spd: Number(p.base_spd || 100),
      is_active: false,
      is_unique: true,
      status: 'ready',
      source: 'unique_forge',
      paid_price: 0,
      enchant_grade: rolledGrade,
      enchant_pity: 0,
      quantity: 1,
      non_gacha_qty: 0,
    });
    return { error: error || null, enchantGrade: rolledGrade };
  }

  if (cand.kind === 'item') {
    const eq = cand.meta;
    const rolledGrade = rollDefaultEnchantGrade(rng);
    const { error } = await client.from('user_pet_items').insert({
      user_id: cleanId,
      item_id: eq.item_id,
      equipped_to_pet: null,
      slot: null,
      source: 'unique_forge',
      paid_price: 0,
      enchant_grade: rolledGrade,
      enchant_pity: 0,
      quantity: 1,
      is_unique: true,
      non_gacha_qty: 0,
    });
    return { error: error || null, enchantGrade: rolledGrade };
  }

  const { error } = await client.from('user_domains').insert({
    user_id: cleanId,
    entity_kind: cand.kind,
    entity_id: cand.id,
    quantity: 1,
    is_equipped: false,
    is_unique: true,
    source: 'unique_forge',
    non_gacha_qty: 0,
  });
  return { error: error || null, enchantGrade: null };
}

function formatUniqueResultMeta(cand, enchantGrade = null, ownerId = null) {
  const ownerObj = ownerId ? { user_id: ownerId, is_evolved: false, is_hon_nguyen: false } : null;
  if (cand.kind === 'pet') {
    const p = cand.meta;
    const gTag = enchantGrade ? ` (${gradeEmoji(enchantGrade)} **Ấn ${enchantGrade}**)` : '';
    return {
      resultKind: 'pet',
      resultId: p.pet_type,
      resultName: p.pet_name,
      label: `${petEmoji(p.pet_type)} **${p.pet_name}**${gTag}`,
      imageUrl: appendUniqueCacheParams(
        `${PUBLIC_BASE_URL}/api/wiki/pet/${encodeURIComponent(p.pet_type)}.webp`,
        { owner: ownerObj, kind: 'pet', id: p.pet_type },
      ),
    };
  }
  if (cand.kind === 'item') {
    const eq = cand.meta;
    const gTag = enchantGrade ? ` (${gradeEmoji(enchantGrade)} **Ấn ${enchantGrade}**)` : '';
    return {
      resultKind: 'item',
      resultId: eq.item_id,
      resultName: eq.item_name,
      label: `${itemEmoji(eq.item_id)} **${eq.item_name}**${gTag}`,
      imageUrl: appendUniqueCacheParams(
        `${PUBLIC_BASE_URL}/api/wiki/item/${encodeURIComponent(eq.item_id)}.webp`,
        { owner: ownerObj, kind: 'item', id: eq.item_id },
      ),
    };
  }
  const d = cand.meta;
  const icon = cand.kind === 'domain'
    ? domainEmoji(cand.id, em('su_realm_star'))
    : cand.kind === 'sense'
      ? senseEmoji(cand.id, em('su_sparkle'))
      : realmEmojiById(cand.id, em('su_arena'));
  return {
    resultKind: cand.kind,
    resultId: cand.id,
    resultName: d.name,
    label: `${icon} **${d.name}**`,
    imageUrl: publicAssetUrl(d.file || `domains/${cand.id}.png`),
  };
}

function finalizeForgeError(res, defaultTitle = `${uiEm('ui_warn')} KHÔNG THỂ DUNG LUYỆN ĐỘC NHẤT`) {
  const msg = String(res.description || res.message || '');
  return {
    ...res,
    success: false,
    title: res.title || defaultTitle,
    color: res.needs_confirm ? (res.color || '#f59e0b') : '#ef4444',
    description: msg,
    message: String(res.message || msg),
  };
}

export async function getUniqueForgeHub(userId, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return finalizeForgeError({
      status: 400,
      error: 'INVALID_USER_ID',
      title: `${uiEm('ui_warn')} ID KHÔNG HỢP LỆ`,
      message: 'ID người dùng không hợp lệ.',
    });
  }
  const client = opts.supabase !== undefined ? opts.supabase : defaultSupabase;
  if (!client) {
    return finalizeForgeError({
      status: 503,
      error: 'DB_UNAVAILABLE',
      title: `${uiEm('ui_warn')} HỆ THỐNG ĐANG BẬN`,
      message: 'Supabase chưa sẵn sàng.',
    });
  }

  const now = opts.now instanceof Date ? opts.now : new Date();
  const nowMs = now.getTime();
  const [{ user, pets, items, domains, resetCardQty, locks }, petPoolInfo, vaultPoolInfo] = await Promise.all([
    loadForgeUserAndLocks(client, cleanId, opts),
    queryAvailableUniqueCandidates(client, 'pet'),
    queryAvailableUniqueCandidates(client, 'vault'),
  ]);
  if (!user) {
    return finalizeForgeError({
      status: 404,
      error: 'USER_NOT_FOUND',
      title: `${uiEm('ui_warn')} KHÔNG TÌM THẤY HỒ SƠ`,
      message: 'Không tìm thấy hồ sơ tu sĩ.',
    });
  }

  const fodder = buildEligibleFodderEntries(pets, items, domains, locks);
  const userLt = Number(user.linh_thach || 0);
  const nextAtIso = user.unique_forge_next_at || null;
  const nextAtMs = nextAtIso ? new Date(nextAtIso).getTime() : 0;
  const cooldownRemainingMs = Number.isFinite(nextAtMs) && nextAtMs > nowMs ? (nextAtMs - nowMs) : 0;
  const cooldownActive = cooldownRemainingMs > 0;

  const canForgePet = !cooldownActive
    && petPoolInfo.avail.length > 0
    && fodder.totalUsable >= UNIQUE_FORGE_FODDER_REQUIRED
    && userLt >= UNIQUE_FORGE_COST_LT;
  const canForgeVault = !cooldownActive
    && vaultPoolInfo.avail.length > 0
    && fodder.totalUsable >= UNIQUE_FORGE_FODDER_REQUIRED
    && userLt >= UNIQUE_FORGE_COST_LT;

  const ltIcon = em('su_linhthach');
  const cauldronIcon = em('v22_unique_forge_cauldron');
  const cardIcon = em('unique_forge_reset_card');
  const indent = '\u00A0\u00A0↳';

  const descLines = [
    `• **Công Thức Lò Luyện:** **${UNIQUE_FORGE_FODDER_REQUIRED} phôi Thần Thoại thường** *(trộn tự do Pet + Pháp Bảo + Lãnh Địa)* + **${UNIQUE_FORGE_COST_LT.toLocaleString('vi-VN')}** ${ltIcon}`,
    `• **Xác Suất Thành Công:** **${Math.round(UNIQUE_FORGE_SUCCESS_RATE * 100)}%** *(Nếu xịt: mất LT + **${UNIQUE_FORGE_FAIL_FODDER_BURN} phôi** thấp nhất, giữ **${UNIQUE_FORGE_FODDER_REQUIRED - UNIQUE_FORGE_FAIL_FODDER_BURN} phôi**, CD **3 ngày**)*`,
    `• **Phôi Sẵn Sàng:** **${fodder.totalUsable}/${UNIQUE_FORGE_FODDER_REQUIRED}** *(Pet: \`${fodder.breakdown.pets}\` • Pháp Bảo: \`${fodder.breakdown.items}\` • Lãnh Địa: \`${fodder.breakdown.domains}\`)*`,
    `${indent} Phôi Shop Ngày / Rớt Explorer bị chặn: \`${fodder.nonGachaExcluded}\` • Đang khóa/xuất trận: \`${fodder.lockedExcluded}\``,
    `• **Linh Thạch:** **${userLt.toLocaleString('vi-VN')}** ${ltIcon} • ${cardIcon} **Thẻ Tẩy Trần:** \`×${resetCardQty}\``,
    cooldownActive
      ? `• **Hồi Chiêu Lò:** Đang hồi chiêu còn **${formatRemainingDurationVi(cooldownRemainingMs)}** *(dùng ${cardIcon} để xóa ngay!)*`
      : `• **Hồi Chiêu Lò:** Sẵn sàng dung luyện *(CD 14 ngày nếu thành công • 3 ngày nếu xịt)*`,
    `• **Cửa 1 — [Dung Luyện Linh Thú]:** Còn **${petPoolInfo.avail.length}/${petPoolInfo.total}** Linh Thú Độc Nhất chưa có chủ`,
    `• **Cửa 2 — [Dung Luyện Vạn Bảo (Ngẫu Nhiên)]:** Còn **${vaultPoolInfo.avail.length}/${vaultPoolInfo.total}** Pháp Bảo / Lãnh Địa Độc Nhất chưa có chủ`,
  ];

  return {
    success: true,
    status: 200,
    usable_fodder_total: fodder.totalUsable,
    required_fodder: UNIQUE_FORGE_FODDER_REQUIRED,
    cost_lt: UNIQUE_FORGE_COST_LT,
    success_rate: UNIQUE_FORGE_SUCCESS_RATE,
    fail_fodder_burn: UNIQUE_FORGE_FAIL_FODDER_BURN,
    cooldown_days: 14,
    fail_cooldown_days: 3,
    linh_thach: userLt,
    fodder_breakdown: fodder.breakdown,
    non_gacha_excluded: fodder.nonGachaExcluded,
    locked_excluded: fodder.lockedExcluded,
    reset_cards: resetCardQty,
    cooldown_active: cooldownActive,
    cooldown_next_at: cooldownActive ? nextAtIso : null,
    cooldown_remaining_ms: cooldownRemainingMs,
    doors: {
      pet: {
        available_count: petPoolInfo.avail.length,
        total_count: petPoolInfo.total,
        exhausted: petPoolInfo.avail.length === 0,
      },
      vault: {
        available_count: vaultPoolInfo.avail.length,
        total_count: vaultPoolInfo.total,
        exhausted: vaultPoolInfo.avail.length === 0,
      },
    },
    can_forge_pet: canForgePet,
    can_forge_vault: canForgeVault,
    title: `${cauldronIcon} LÒ DUNG LUYỆN ĐỘC NHẤT`,
    description: descLines.join('\n'),
    message: descLines.join('\n'),
    image_url: publicAssetUrl('assets/cdn_webp/v22_unique_forge_cauldron.webp'),
    color: '#f43f5e',
    footer: '',
  };
}

export async function executeUniqueForge(userId, door, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return finalizeForgeError({
      status: 400,
      error: 'INVALID_USER_ID',
      title: `${uiEm('ui_warn')} ID KHÔNG HỢP LỆ`,
      message: 'ID người dùng không hợp lệ.',
    });
  }

  const cleanDoor = typeof door === 'string' ? door.trim().toLowerCase() : '';
  if (cleanDoor !== 'pet' && cleanDoor !== 'vault') {
    return finalizeForgeError({
      status: 400,
      error: 'INVALID_FORGE_DOOR',
      title: `${uiEm('ui_warn')} CỬA DUNG LUYỆN KHÔNG HỢP LỆ`,
      message: 'Cửa Dung Luyện Độc Nhất chỉ hỗ trợ `pet` (**Dung Luyện Linh Thú**) hoặc `vault` (**Dung Luyện Vạn Bảo Ngẫu Nhiên**).',
    });
  }

  const client = opts.supabase !== undefined ? opts.supabase : defaultSupabase;
  if (!client) {
    return finalizeForgeError({
      status: 503,
      error: 'DB_UNAVAILABLE',
      title: `${uiEm('ui_warn')} HỆ THỐNG ĐANG BẬN`,
      message: 'Supabase chưa sẵn sàng.',
    });
  }

  const now = opts.now instanceof Date ? opts.now : new Date();
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;

  return withGlobalUserLock(cleanId, async () => {
    const [{ user, pets, items, domains, locks }, poolInfo] = await Promise.all([
      loadForgeUserAndLocks(client, cleanId, opts),
      queryAvailableUniqueCandidates(client, cleanDoor),
    ]);

    if (!user) {
      return finalizeForgeError({
        status: 404,
        error: 'USER_NOT_FOUND',
        title: `${uiEm('ui_warn')} KHÔNG TÌM THẤY HỒ SƠ`,
        message: 'Không tìm thấy hồ sơ tu sĩ.',
      });
    }

    const nextAtMs = user.unique_forge_next_at ? new Date(user.unique_forge_next_at).getTime() : 0;
    if (Number.isFinite(nextAtMs) && nextAtMs > nowMs) {
      const remMs = nextAtMs - nowMs;
      return finalizeForgeError({
        status: 400,
        error: 'FORGE_COOLDOWN_ACTIVE',
        title: `${uiEm('ui_clock_timer')} LÒ DUNG LUYỆN ĐANG HỒI CHIÊU`,
        next_at: user.unique_forge_next_at,
        remaining_ms: remMs,
        message: `${em('v22_unique_forge_cauldron')} Lò **Dung Luyện Độc Nhất** đang hồi chiêu! Còn **${formatRemainingDurationVi(remMs)}** nữa *(hoặc dùng ${em('unique_forge_reset_card')} **Thẻ Tẩy Trần Dung Luyện** để xóa ngay)*.`,
      });
    }

    if (poolInfo.avail.length === 0) {
      return finalizeForgeError({
        status: 400,
        error: 'UNIQUE_POOL_EXHAUSTED',
        title: `${em('v22_unique_forge_cauldron')} BẢO VẬT ĐỘC NHẤT ĐÃ HẾT`,
        door: cleanDoor,
        message: `${em('v22_unique_forge_cauldron')} Toàn bộ vật phẩm **Độc Nhất** của cửa **${cleanDoor === 'pet' ? 'Linh Thú' : 'Vạn Bảo'}** trên server đều đã có chủ! Đã hủy dung luyện và giữ nguyên toàn bộ phôi + Linh Thạch.`,
      });
    }

    const fodder = buildEligibleFodderEntries(pets, items, domains, locks);
    if (fodder.totalUsable < UNIQUE_FORGE_FODDER_REQUIRED) {
      if (
        fodder.thuTrieuExcluded > 0
        && fodder.totalUsable + fodder.thuTrieuExcluded >= UNIQUE_FORGE_FODDER_REQUIRED
      ) {
        return finalizeForgeError({
          status: 400,
          error: 'PET_BUSY_THUTRIEU',
          title: `${em('thutrieu_wave', uiEm('ui_lock'))} LINH THÚ PHÔI ĐANG BẬN THÚ TRIỀU`,
          usable_count: fodder.totalUsable,
          required_count: UNIQUE_FORGE_FODDER_REQUIRED,
          locked_pet_id: Number(locks.thuTrieuPetId),
          message: `${em('thutrieu_wave', uiEm('ui_lock'))} Không thể tiêu hao Linh Thú \`#${locks.thuTrieuPetId}\` làm phôi Dung Luyện Độc Nhất vì đang khóa trong phiên \`/thutrieu\` *(hiện có **${fodder.totalUsable}/${UNIQUE_FORGE_FODDER_REQUIRED}** phôi rảnh ngoài phiên Thú Triều)*!`,
        });
      }
      return finalizeForgeError({
        status: 400,
        error: 'INSUFFICIENT_FODDER',
        title: `${uiEm('ui_warn')} CHƯA ĐỦ PHÔI THẦN THOẠI`,
        usable_count: fodder.totalUsable,
        required_count: UNIQUE_FORGE_FODDER_REQUIRED,
        message: `${uiEm('ui_warn')} Chưa đủ **${UNIQUE_FORGE_FODDER_REQUIRED}** phôi Thần Thoại thường hợp lệ! Hiện có **${fodder.totalUsable}/${UNIQUE_FORGE_FODDER_REQUIRED}** phôi sạch *(đã loại phôi Shop Ngày / nhặt xác Explorer & đồ đang khóa/xuất trận)*.`,
      });
    }

    const currentBal = Number(user.linh_thach || 0);
    if (currentBal < UNIQUE_FORGE_COST_LT) {
      return finalizeForgeError({
        status: 400,
        error: 'INSUFFICIENT_LINH_THACH',
        title: `${uiEm('ui_warn')} CHƯA ĐỦ LINH THẠCH`,
        required: UNIQUE_FORGE_COST_LT,
        balance: currentBal,
        message: `${uiEm('ui_warn')} Cần **${UNIQUE_FORGE_COST_LT.toLocaleString('vi-VN')}** ${em('su_linhthach')} để khai lò Dung Luyện Độc Nhất *(hiện có: **${currentBal.toLocaleString('vi-VN')} LT**)*.`,
      });
    }

    const plan = selectFodderPlan(fodder.entries, UNIQUE_FORGE_FODDER_REQUIRED);
    if (plan.remaining > 0) {
      return finalizeForgeError({
        status: 400,
        error: 'INSUFFICIENT_FODDER',
        title: `${uiEm('ui_warn')} CHƯA ĐỦ PHÔI THẦN THOẠI`,
        usable_count: fodder.totalUsable,
        required_count: UNIQUE_FORGE_FODDER_REQUIRED,
        message: `${uiEm('ui_warn')} Không đủ **${UNIQUE_FORGE_FODDER_REQUIRED}** phôi sạch khả dụng.`,
      });
    }

    if (plan.highValueFodder.length > 0 && opts.confirmedHighValue !== true) {
      const warnLines = plan.highValueFodder.slice(0, 8).map((h) => {
        const detailParts = h.kind === 'item'
          ? [`Ấn ${h.enchant_grade}`]
          : [
              `Lv.${h.level}`,
              `${h.star} Sao`,
              `Ấn ${h.enchant_grade}`,
              ...(h.wallet_lt > 0
                ? [h.will_delete_row
                  ? `Ví Bé +${h.wallet_lt.toLocaleString('vi-VN')} LT hoàn 100%`
                  : `Ví Bé ${h.wallet_lt.toLocaleString('vi-VN')} LT giữ nguyên`]
                : []),
            ];
        return `\u00A0\u00A0↳ **${h.name}** ×${h.consume_qty} *(${detailParts.join(' • ')})*`;
      });
      return {
        success: false,
        status: 200,
        needs_confirm: true,
        door: cleanDoor,
        high_value_fodder: plan.highValueFodder,
        chosen_fodder: plan.chosen.map((c) => ({
          kind: c.kind,
          id: c.entityId,
          name: c.name,
          consume_qty: c.consumeQty,
          level: c.level,
          star: c.star,
          enchant_grade: c.grade,
        })),
        title: `${uiEm('ui_warn')} XÁC NHẬN HIẾN TẾ PHÔI ĐÃ NÂNG CẤP`,
        description: [
          `• Trong **${UNIQUE_FORGE_FODDER_REQUIRED} phôi** được chọn tự động *(ưu tiên phôi Lv.1 • 1 Sao • Ấn D trước)* có **${plan.highValueFodder.length}** mục đã nâng cấp / Khắc Ấn / có Ví Bé:`,
          ...warnLines,
          `• Bấm **Xác Nhận Dung Luyện** để tiếp tục *(mọi Ví Bé của Pet bị hiến xóa dòng sẽ được hoàn **100%**)*!`,
        ].join('\n'),
        message: 'Cần xác nhận hiến tế phôi đã nâng cấp (Lv > 1 / Sao > 1 / Ấn > D / Ví Bé > 0).',
      };
    }

    // Step 1: Deduct UNIQUE_FORGE_COST_LT atomically
    const ltDed = await adjustUserLinhThachAtomic(cleanId, -UNIQUE_FORGE_COST_LT, { client });
    if (!ltDed.ok) {
      return finalizeForgeError({
        status: 400,
        error: ltDed.error === 'INSUFFICIENT_LT' ? 'INSUFFICIENT_LINH_THACH' : (ltDed.error || 'LT_DEDUCT_FAILED'),
        title: `${uiEm('ui_warn')} CHƯA ĐỦ LINH THẠCH`,
        required: UNIQUE_FORGE_COST_LT,
        balance: Number(ltDed.newBalance ?? currentBal),
        message: `${uiEm('ui_warn')} Không đủ **${UNIQUE_FORGE_COST_LT.toLocaleString('vi-VN')}** ${em('su_linhthach')} để dung luyện!`,
      });
    }
    let nextBal = Number(ltDed.newBalance ?? (currentBal - UNIQUE_FORGE_COST_LT));

    // Step 1.5: Determine 65% success before consuming 35 vs 10 fodder
    const forgeSucceeded = opts.forceSuccess === true
      ? true
      : (opts.forceFail === true ? false : rng() < UNIQUE_FORGE_SUCCESS_RATE);
    const activePlan = forgeSucceeded
      ? plan
      : selectFodderPlan(fodder.entries, UNIQUE_FORGE_FAIL_FODDER_BURN);

    // Step 2: Consume the selected fodder rows with full rollback records
    const rollbacks = [];
    const deletedPetRows = [];
    const deletedItemIds = [];
    const deletedDomainIds = [];
    const deletedSenseIds = [];
    const deletedRealmIds = [];

    try {
      for (const entry of activePlan.chosen) {
        const table = entry.kind === 'pet' ? 'user_pets' : entry.kind === 'item' ? 'user_pet_items' : 'user_domains';
        if (entry.willDeleteRow) {
          const { error: delErr } = await client
            .from(table)
            .delete()
            .eq(entry.pkCol, entry.pkVal);
          if (delErr) throw new Error(`Fodder delete failed (${table}): ${delErr.message}`);
          rollbacks.push({ action: 'delete', table, pkCol: entry.pkCol, pkVal: entry.pkVal, row: { ...entry.row } });
          if (entry.kind === 'pet') deletedPetRows.push(entry.row);
          else if (entry.kind === 'item') deletedItemIds.push(entry.entityId);
          else if (entry.subKind === 'sense') deletedSenseIds.push(entry.entityId);
          else if (entry.subKind === 'realm') deletedRealmIds.push(entry.entityId);
          else deletedDomainIds.push(entry.entityId);
        } else {
          const nextQty = entry.qty - entry.consumeQty;
          const updPatch = entry.kind === 'domain'
            ? { quantity: nextQty, updated_at: nowIso }
            : { quantity: nextQty };
          const { error: updErr } = await client
            .from(table)
            .update(updPatch)
            .eq(entry.pkCol, entry.pkVal);
          if (updErr) throw new Error(`Fodder update failed (${table}): ${updErr.message}`);
          rollbacks.push({ action: 'update', table, pkCol: entry.pkCol, pkVal: entry.pkVal, prevQty: entry.qty });
        }
      }
    } catch (fodderErr) {
      console.error(`[UniqueForge] Fodder consumption failed for user ${cleanId}:`, fodderErr);
      const rbRes = await restoreFodderRollbacks(client, rollbacks);
      if (!rbRes.ok) {
        console.error(`[UniqueForge] Fodder rollback incomplete (${rbRes.failedCount} failed) for user ${cleanId}`);
      }
      const refundRes = await adjustUserLinhThachAtomic(cleanId, UNIQUE_FORGE_COST_LT, { client }).catch((err) => ({ ok: false, error: err?.message || 'EXCEPTION' }));
      if (!refundRes?.ok) {
        console.error(`[UniqueForge] LT refund failed during fodder error for user ${cleanId}:`, refundRes?.error);
      }
      const rbFull = Boolean(rbRes.ok && refundRes?.ok);
      return finalizeForgeError({
        status: 500,
        error: 'FORGE_FODDER_UPDATE_FAILED',
        rolled_back: rbRes.ok,
        lt_refunded: Boolean(refundRes?.ok),
        title: `${uiEm('ui_warn')} GIÁN ĐOẠN TIÊU HAO PHÔI DUNG LUYỆN`,
        message: rbFull
          ? `${uiEm('ui_warn')} Quá trình thu nhận phôi gặp gián đoạn tạm thời! Hệ thống đã **hoàn trả đầy đủ phôi + ${UNIQUE_FORGE_COST_LT.toLocaleString('vi-VN')} ${em('su_linhthach')}** và không tính hồi chiêu.`
          : `${uiEm('ui_warn')} Quá trình thu nhận phôi gặp gián đoạn và hoàn tác chưa trọn vẹn — vui lòng liên hệ Quản trị viên để kiểm tra lại phôi/LT.`,
      });
    }

    if (!forgeSucceeded) {
      const failWalletRefund = deletedPetRows.reduce(
        (sum, row) => sum + Math.max(0, Math.floor(Number(row.wallet_lt || 0))),
        0,
      );
      let actualFailWalletRefund = 0;
      if (failWalletRefund > 0) {
        const wRes = await adjustUserLinhThachAtomic(cleanId, failWalletRefund, { client }).catch((err) => ({ ok: false, error: err?.message || 'EXCEPTION' }));
        if (wRes?.ok) {
          actualFailWalletRefund = failWalletRefund;
          if (wRes.newBalance !== null && wRes.newBalance !== undefined) nextBal = Number(wRes.newBalance);
          else nextBal += failWalletRefund;
        }
      }

      const deletedPetIdsFail = deletedPetRows.map((p) => p.pet_id).filter((v) => v !== null && v !== undefined);
      const deletedPetIdSetFail = new Set(deletedPetIdsFail.map(String));
      const survivingPetTypeSetFail = new Set(
        (pets || []).filter((p) => p && !deletedPetIdSetFail.has(String(p.pet_id))).map((p) => String(p.pet_type)),
      );
      const extinctPetTypesFail = [...new Set(
        deletedPetRows.map((p) => p.pet_type).filter((t) => t && !survivingPetTypeSetFail.has(String(t))),
      )];
      const nextFailCdIso = new Date(nowMs + UNIQUE_FORGE_FAIL_COOLDOWN_MS).toISOString();

      const runFailCleanup = async () => {
        const failPostOps = [];
        if (deletedPetIdsFail.length > 0) {
          failPostOps.push(
            client.from('user_pet_items').update({ equipped_to_pet: null, slot: null }).eq('user_id', cleanId).in('equipped_to_pet', deletedPetIdsFail.map(String)),
          );
        }
        if (extinctPetTypesFail.length > 0) {
          failPostOps.push(
            client.from('user_pet_items').update({ equipped_to_pet: null, slot: null }).eq('user_id', cleanId).in('equipped_to_pet', extinctPetTypesFail),
          );
        }
        if (opts.supabase === undefined) {
          failPostOps.push(
            clearStaleLoadoutReferences(cleanId, {
              itemIds: deletedItemIds,
              petIds: deletedPetIdsFail,
              domainIds: deletedDomainIds,
              senseIds: deletedSenseIds,
              realmIds: deletedRealmIds,
              nowIso,
            }),
          );
        } else if (deletedPetIdsFail.length > 0 || deletedItemIds.length > 0 || deletedDomainIds.length > 0 || deletedSenseIds.length > 0 || deletedRealmIds.length > 0) {
          if (deletedPetIdsFail.length > 0) {
            failPostOps.push(client.from('user_loadouts').update({ pet_id: null, pet_type: null, updated_at: nowIso }).eq('user_id', cleanId).in('pet_id', deletedPetIdsFail.map(String)));
          }
          if (deletedItemIds.length > 0) {
            for (const col of ['weapon_id', 'gem_id', 'soul_id']) {
              failPostOps.push(client.from('user_loadouts').update({ [col]: null, updated_at: nowIso }).eq('user_id', cleanId).in(col, deletedItemIds));
            }
          }
          for (const [col, ids] of [['domain_id', deletedDomainIds], ['sense_id', deletedSenseIds], ['realm_id', deletedRealmIds]]) {
            if (ids.length > 0) {
              failPostOps.push(client.from('user_loadouts').update({ [col]: null, updated_at: nowIso }).eq('user_id', cleanId).in(col, ids));
            }
          }
        }
        if (failPostOps.length > 0) {
          await Promise.all(failPostOps.map((p) => Promise.resolve(p).catch(() => {})));
        }
        invalidateInventoryCache(cleanId);
      };

      const { error: failCdErr } = await client
        .from('users')
        .update({ unique_forge_next_at: nextFailCdIso, updated_at: nowIso })
        .eq('user_id', cleanId);
      await runFailCleanup();
      if (failCdErr) {
        console.error(`[UniqueForge] Failed to update fail cooldown for user ${cleanId}:`, failCdErr);
        throw new Error(`UniqueForge fail cooldown update failed: ${failCdErr.message || JSON.stringify(failCdErr)}`);
      }

      const ltIconFail = em('su_linhthach');
      const cauldronIconFail = em('v22_unique_forge_cauldron');
      const preservedFodder = Math.max(0, UNIQUE_FORGE_FODDER_REQUIRED - UNIQUE_FORGE_FAIL_FODDER_BURN);
      const failDescLines = [
        `• ${uiEm('ui_warn')} Lò **Dung Luyện Độc Nhất** bạo nứt ở ngưỡng **${Math.round(UNIQUE_FORGE_SUCCESS_RATE * 100)}%** — chưa ngưng tụ được Độc Nhất!`,
        `• **Tiêu Hao Do Thất Bại:** **-${UNIQUE_FORGE_COST_LT.toLocaleString('vi-VN')}** ${ltIconFail} & cháy **${UNIQUE_FORGE_FAIL_FODDER_BURN} phôi** thấp nhất *(bảo toàn **${preservedFodder} phôi** còn lại!)*`,
        ...(actualFailWalletRefund > 0
          ? [`• **Hoàn 100% Ví Bé Pet Bị Cháy:** **+${actualFailWalletRefund.toLocaleString('vi-VN')}** ${ltIconFail}`]
          : []),
        `• **Số Dư Hiện Tại:** **${nextBal.toLocaleString('vi-VN')}** ${ltIconFail}`,
        `• **Hồi Chiêu Lò:** **3 ngày** *(hoặc dùng ${em('unique_forge_reset_card')} **Thẻ Tẩy Trần Dung Luyện**)*`,
      ];

      return {
        success: true,
        forged: false,
        forge_failed: true,
        status: 200,
        door: cleanDoor,
        success_rate: UNIQUE_FORGE_SUCCESS_RATE,
        fodder_consumed: UNIQUE_FORGE_FAIL_FODDER_BURN,
        consumed_fodder: UNIQUE_FORGE_FAIL_FODDER_BURN,
        preserved_fodder: preservedFodder,
        cost_lt: UNIQUE_FORGE_COST_LT,
        wallet_refund_lt: actualFailWalletRefund,
        wallet_refunded_lt: actualFailWalletRefund,
        linh_thach: nextBal,
        next_at: nextFailCdIso,
        unique_forge_next_at: nextFailCdIso,
        title: `${cauldronIconFail} DUNG LUYỆN ĐỘC NHẤT THẤT BẠI (65%)`,
        description: failDescLines.join('\n'),
        message: failDescLines.join('\n'),
        image_url: publicAssetUrl('assets/cdn_webp/v22_unique_forge_cauldron.webp'),
        color: '#f59e0b',
        footer: '',
      };
    }

    // Step 3: Insert 1 unowned Unique with up to 3 total attempts on Postgres 23505
    const triedKeys = new Set();
    let wonCandidate = null;
    let wonGrade = null;

    for (let attempt = 0; attempt < MAX_CONFLICT_RETRIES; attempt += 1) {
      const remainingPool = poolInfo.avail.filter((c) => !triedKeys.has(c.key));
      if (remainingPool.length === 0) break;
      const cand = cleanDoor === 'pet'
        ? pickWeightedUniquePet(remainingPool, rng)
        : remainingPool[Math.floor(rng() * remainingPool.length) % remainingPool.length];
      triedKeys.add(cand.key);

      const { error: insErr, enchantGrade } = await insertUniqueCandidate(client, cleanId, cand, rng);
      if (!insErr) {
        wonCandidate = cand;
        wonGrade = enchantGrade;
        break;
      }
      if (String(insErr.code) !== '23505') {
        console.error(`[UniqueForge] Insert candidate failed for user ${cleanId}:`, insErr);
        const rbRes = await restoreFodderRollbacks(client, rollbacks);
        if (!rbRes.ok) {
          console.error(`[UniqueForge] Fodder rollback incomplete (${rbRes.failedCount} failed) on insert error for user ${cleanId}`);
        }
        const refundRes = await adjustUserLinhThachAtomic(cleanId, UNIQUE_FORGE_COST_LT, { client }).catch((err) => ({ ok: false, error: err?.message || 'EXCEPTION' }));
        if (!refundRes?.ok) {
          console.error(`[UniqueForge] LT refund failed on insert error for user ${cleanId}:`, refundRes?.error);
        } else if (refundRes.newBalance !== null && refundRes.newBalance !== undefined) {
          nextBal = Number(refundRes.newBalance);
        } else {
          nextBal += UNIQUE_FORGE_COST_LT;
        }
        const rbFull = Boolean(rbRes.ok && refundRes?.ok);
        return finalizeForgeError({
          status: 500,
          error: 'FORGE_INSERT_FAILED',
          rolled_back: rbRes.ok,
          lt_refunded: Boolean(refundRes?.ok),
          rollback_failed_count: rbRes.failedCount,
          linh_thach: nextBal,
          title: `${uiEm('ui_warn')} LỖI KHỞI TẠO BẢO VẬT ĐỘC NHẤT`,
          message: rbFull
            ? `${uiEm('ui_warn')} Lò Dung Luyện gặp gián đoạn kết nối khi đúc bảo vật! Hệ thống đã **hoàn trả nguyên vẹn ${UNIQUE_FORGE_FODDER_REQUIRED} phôi + ${UNIQUE_FORGE_COST_LT.toLocaleString('vi-VN')} ${em('su_linhthach')}** và không tính hồi chiêu.`
            : `${uiEm('ui_warn')} Lò Dung Luyện gặp gián đoạn kết nối và quá trình hoàn tác chưa trọn vẹn — vui lòng liên hệ Quản trị viên để kiểm tra lại phôi/LT.`,
        });
      }
    }

    if (!wonCandidate) {
      const rbRes = await restoreFodderRollbacks(client, rollbacks);
      if (!rbRes.ok) {
        console.error(`[UniqueForge] Fodder rollback incomplete (${rbRes.failedCount} failed) on pool exhausted for user ${cleanId}`);
      }
      const refundRes = await adjustUserLinhThachAtomic(cleanId, UNIQUE_FORGE_COST_LT, { client }).catch((err) => ({ ok: false, error: err?.message || 'EXCEPTION' }));
      if (!refundRes?.ok) {
        console.error(`[UniqueForge] LT refund failed on pool exhausted for user ${cleanId}:`, refundRes?.error);
      } else if (refundRes.newBalance !== null && refundRes.newBalance !== undefined) {
        nextBal = Number(refundRes.newBalance);
      } else {
        nextBal += UNIQUE_FORGE_COST_LT;
      }
      const fullyRolledBack = Boolean(rbRes.ok && refundRes?.ok);
      return finalizeForgeError({
        status: 409,
        error: 'UNIQUE_POOL_EXHAUSTED',
        rolled_back: rbRes.ok,
        lt_refunded: Boolean(refundRes?.ok),
        rollback_failed_count: rbRes.failedCount,
        linh_thach: nextBal,
        title: `${em('v22_unique_forge_cauldron')} BẢO VẬT VỪA CÓ TU SĨ KHÁC SỞ HỮU`,
        message: fullyRolledBack
          ? `${em('v22_unique_forge_cauldron')} Vật phẩm Độc Nhất vừa có tu sĩ khác sở hữu trước! Hệ thống đã **hoàn trả nguyên vẹn ${UNIQUE_FORGE_FODDER_REQUIRED} phôi + ${UNIQUE_FORGE_COST_LT.toLocaleString('vi-VN')} ${em('su_linhthach')}** và không tính hồi chiêu.`
          : `${uiEm('ui_warn')} Vật phẩm Độc Nhất vừa có tu sĩ khác sở hữu trước! Quá trình hoàn tác gặp lỗi một phần — vui lòng liên hệ Quản trị viên để kiểm tra lại phôi/LT.`,
      });
    }

    // Step 4: 100% wallet_lt refund for deleted Pet rows
    const totalWalletRefund = deletedPetRows.reduce(
      (sum, row) => sum + Math.max(0, Math.floor(Number(row.wallet_lt || 0))),
      0,
    );
    let actualWalletRefunded = 0;
    if (totalWalletRefund > 0) {
      const wRes = await adjustUserLinhThachAtomic(cleanId, totalWalletRefund, { client }).catch((err) => ({ ok: false, error: err?.message || 'EXCEPTION' }));
      if (wRes?.ok) {
        actualWalletRefunded = totalWalletRefund;
        if (wRes.newBalance !== null && wRes.newBalance !== undefined) {
          nextBal = Number(wRes.newBalance);
        } else {
          nextBal += totalWalletRefund;
        }
      } else {
        console.error(`[UniqueForge] wallet_lt refund (${totalWalletRefund}) failed for user ${cleanId}:`, wRes?.error);
      }
    }

    // Step 5: Set 14d cooldown explicitly & clean stale equips/loadouts for fully deleted fodder rows
    const deletedPetIds = deletedPetRows.map((p) => p.pet_id).filter((v) => v !== null && v !== undefined);
    const deletedPetIdSet = new Set(deletedPetIds.map(String));
    const survivingPetTypeSet = new Set(
      (pets || []).filter((p) => p && !deletedPetIdSet.has(String(p.pet_id))).map((p) => String(p.pet_type)),
    );
    const extinctPetTypes = [...new Set(
      deletedPetRows.map((p) => p.pet_type).filter((t) => t && !survivingPetTypeSet.has(String(t))),
    )];
    const nextCooldownIso = new Date(nowMs + UNIQUE_FORGE_COOLDOWN_MS).toISOString();

    const runSuccessCleanup = async () => {
      const postOps = [];
      if (deletedPetIds.length > 0) {
        postOps.push(
          client.from('user_pet_items').update({ equipped_to_pet: null, slot: null }).eq('user_id', cleanId).in('equipped_to_pet', deletedPetIds.map(String)),
        );
      }
      if (extinctPetTypes.length > 0) {
        postOps.push(
          client.from('user_pet_items').update({ equipped_to_pet: null, slot: null }).eq('user_id', cleanId).in('equipped_to_pet', extinctPetTypes),
        );
      }
      if (opts.supabase === undefined) {
        postOps.push(
          clearStaleLoadoutReferences(cleanId, {
            itemIds: deletedItemIds,
            petIds: deletedPetIds,
            domainIds: deletedDomainIds,
            senseIds: deletedSenseIds,
            realmIds: deletedRealmIds,
            nowIso,
          }),
        );
      } else if (deletedPetIds.length > 0 || deletedItemIds.length > 0 || deletedDomainIds.length > 0 || deletedSenseIds.length > 0 || deletedRealmIds.length > 0) {
        if (deletedPetIds.length > 0) {
          postOps.push(
            client.from('user_loadouts').update({ pet_id: null, pet_type: null, updated_at: nowIso }).eq('user_id', cleanId).in('pet_id', deletedPetIds.map(String)),
          );
        }
        if (deletedItemIds.length > 0) {
          for (const col of ['weapon_id', 'gem_id', 'soul_id']) {
            postOps.push(client.from('user_loadouts').update({ [col]: null, updated_at: nowIso }).eq('user_id', cleanId).in(col, deletedItemIds));
          }
        }
        for (const [col, ids] of [['domain_id', deletedDomainIds], ['sense_id', deletedSenseIds], ['realm_id', deletedRealmIds]]) {
          if (ids.length > 0) {
            postOps.push(client.from('user_loadouts').update({ [col]: null, updated_at: nowIso }).eq('user_id', cleanId).in(col, ids));
          }
        }
      }
      if (postOps.length > 0) {
        const postResults = await Promise.all(postOps.map((p) => Promise.resolve(p).catch((err) => ({ error: err }))));
        for (const r of postResults) {
          if (r?.error) {
            console.error(`[UniqueForge] Post-forge cleanup error for user ${cleanId}:`, r.error);
          }
        }
      }
      if (wonCandidate.kind === 'pet') invalidateUniquePetCard(wonCandidate.id);
      if (wonCandidate.kind === 'item') invalidateUniqueItemCard(wonCandidate.id);
      invalidateUniqueOwnersMapCache();
      invalidateInventoryCache(cleanId);
    };

    const { error: cdErr } = await client
      .from('users')
      .update({ unique_forge_next_at: nextCooldownIso, updated_at: nowIso })
      .eq('user_id', cleanId);
    await runSuccessCleanup();
    if (cdErr) {
      console.error(`[UniqueForge] Failed to update unique_forge_next_at for user ${cleanId}:`, cdErr);
      throw new Error(`UniqueForge cooldown update failed: ${cdErr.message || JSON.stringify(cdErr)}`);
    }

    await trackQuestActivity(cleanId, { craftDelta: 1, now }).catch(() => {});

    const meta = formatUniqueResultMeta(wonCandidate, wonGrade, cleanId);
    const ltIcon = em('su_linhthach');
    const cauldronIcon = em('v22_unique_forge_cauldron');
    const descLines = [
      `• ${tierEmoji('unique_supreme')} **ĐỘC NHẤT TOÀN SERVER:** ${meta.label}`,
      `• **Nguyên Liệu Đã Hiến:** **${UNIQUE_FORGE_FODDER_REQUIRED} phôi Thần Thoại** • **-${UNIQUE_FORGE_COST_LT.toLocaleString('vi-VN')}** ${ltIcon}`,
      ...(actualWalletRefunded > 0
        ? [`• **Hoàn 100% Ví Bé Pet Đã Hiến:** **+${actualWalletRefunded.toLocaleString('vi-VN')}** ${ltIcon}`]
        : []),
      `• **Số Dư Hiện Tại:** **${nextBal.toLocaleString('vi-VN')}** ${ltIcon}`,
      `• **Hồi Chiêu Lò:** **14 ngày** *(sẵn sàng lại hoặc dùng ${em('unique_forge_reset_card')} **Thẻ Tẩy Trần Dung Luyện**)*`,
    ];

    return {
      success: true,
      forged: true,
      status: 200,
      door: cleanDoor,
      result_kind: meta.resultKind,
      result_id: meta.resultId,
      result_name: meta.resultName,
      enchant_grade: wonGrade,
      fodder_consumed: UNIQUE_FORGE_FODDER_REQUIRED,
      consumed_summary: activePlan.chosen.map((c) => ({
        kind: c.kind,
        id: c.entityId,
        name: c.name,
        consume_qty: c.consumeQty,
        will_delete_row: c.willDeleteRow,
      })),
      cost_lt: UNIQUE_FORGE_COST_LT,
      wallet_refunded_lt: actualWalletRefunded,
      linh_thach: nextBal,
      unique_forge_next_at: nextCooldownIso,
      title: `${cauldronIcon} DUNG LUYỆN ĐỘC NHẤT THÀNH CÔNG!!`,
      description: descLines.join('\n'),
      message: descLines.join('\n'),
      image_url: meta.imageUrl,
      color: '#f43f5e',
      footer: '',
    };
  });
}

export async function useUniqueForgeResetCard(userId, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  const resetErrTitle = `${uiEm('ui_warn')} KHÔNG THỂ DÙNG THẺ TẨY TRẦN`;
  if (!cleanId) {
    return finalizeForgeError({
      status: 400,
      error: 'INVALID_USER_ID',
      title: `${uiEm('ui_warn')} ID KHÔNG HỢP LỆ`,
      message: 'ID người dùng không hợp lệ.',
    }, resetErrTitle);
  }

  const client = opts.supabase !== undefined ? opts.supabase : defaultSupabase;
  if (!client) {
    return finalizeForgeError({
      status: 503,
      error: 'DB_UNAVAILABLE',
      title: `${uiEm('ui_warn')} HỆ THỐNG ĐANG BẬN`,
      message: 'Supabase chưa sẵn sàng.',
    }, resetErrTitle);
  }

  const now = opts.now instanceof Date ? opts.now : new Date();
  const nowMs = now.getTime();
  const nowIso = now.toISOString();

  return withGlobalUserLock(cleanId, async () => {
    let user = null;
    if (opts.supabase !== undefined) {
      const { data: uRow, error: uErr } = await client
        .from('users')
        .select('user_id, unique_forge_next_at')
        .eq('user_id', cleanId)
        .maybeSingle();
      if (uErr) {
        console.error(`[UniqueForge] Reset read user failed for ${cleanId}:`, uErr);
        return finalizeForgeError({
          status: 500,
          error: 'DB_READ_FAILED',
          title: resetErrTitle,
          message: 'Không thể đọc trạng thái hồi chiêu Lò Dung Luyện lúc này. Vui lòng thử lại sau ít giây!',
        }, resetErrTitle);
      }
      user = uRow;
    } else {
      const initRes = await ensureUserInitializedWithClient(client, cleanId, {
        username: pickCleanDisplayValue(opts.username, opts.fallbackUsername),
        avatarUrl: pickCleanDisplayValue(opts.avatarUrl),
      });
      user = initRes?.user || null;
    }

    if (!user) {
      return finalizeForgeError({
        status: 404,
        error: 'USER_NOT_FOUND',
        title: `${uiEm('ui_warn')} KHÔNG TÌM THẤY HỒ SƠ`,
        message: 'Không tìm thấy hồ sơ tu sĩ.',
      }, resetErrTitle);
    }

    const nextAtMs = user.unique_forge_next_at ? new Date(user.unique_forge_next_at).getTime() : 0;
    if (!Number.isFinite(nextAtMs) || nextAtMs <= nowMs) {
      return finalizeForgeError({
        status: 400,
        error: 'NO_ACTIVE_COOLDOWN',
        title: `${em('unique_forge_reset_card')} LÒ ĐANG SẴN SÀNG`,
        message: `${em('unique_forge_reset_card')} Lò **Dung Luyện Độc Nhất** hiện đang sẵn sàng, không có hồi chiêu để xóa *(chưa tiêu hao thẻ)*!`,
      }, resetErrTitle);
    }

    const dedRes = await adjustInventoryQtyAtomic(cleanId, 'unique_forge_reset_card', 'consumable', -1, null, { client });
    if (!dedRes.ok) {
      return finalizeForgeError({
        status: 400,
        error: 'NO_RESET_CARD',
        title: `${em('unique_forge_reset_card')} CHƯA CÓ THẺ TẨY TRẦN`,
        message: `${em('unique_forge_reset_card')} Bạn chưa có **Thẻ Tẩy Trần Dung Luyện** trong túi! Hãy mua tại \`/shop\` (**95.000 LT**, tối đa 1 thẻ/tuần) hoặc săn rớt hiếm tại Tháp F501+, Tam Thú F200+, Hải Vương & \`/Tournament\`.`,
      }, resetErrTitle);
    }

    const { error: clrErr } = await client
      .from('users')
      .update({ unique_forge_next_at: null, updated_at: nowIso })
      .eq('user_id', cleanId);

    if (clrErr) {
      console.error(`[UniqueForge] Clear cooldown failed for ${cleanId}:`, clrErr);
      await adjustInventoryQtyAtomic(cleanId, 'unique_forge_reset_card', 'consumable', 1, null, { client }).catch(() => {});
      return finalizeForgeError({
        status: 500,
        error: 'CLEAR_COOLDOWN_FAILED',
        title: resetErrTitle,
        message: 'Không thể xóa hồi chiêu Lò Dung Luyện lúc này *(đã tự động hoàn lại Thẻ Tẩy Trần Dung Luyện)*. Vui lòng thử lại!',
      }, resetErrTitle);
    }

    invalidateInventoryCache(cleanId);

    const cardIcon = em('unique_forge_reset_card');
    const cauldronIcon = em('v22_unique_forge_cauldron');
    const desc = [
      `• ${cardIcon} Đã tiêu hao **1× Thẻ Tẩy Trần Dung Luyện**!`,
      `• ${cauldronIcon} Hồi chiêu **14 ngày** của lò **Dung Luyện Độc Nhất** đã được **xóa bỏ hoàn toàn** — sẵn sàng khai lò ngay tại \`/tienhoa\`!`,
      `• **Thẻ còn lại trong túi:** \`×${dedRes.newQty}\``,
    ].join('\n');

    return {
      success: true,
      status: 200,
      item_id: 'unique_forge_reset_card',
      remaining_cards: dedRes.newQty,
      unique_forge_next_at: null,
      title: `${cardIcon} TẨY TRẦN LÒ DUNG LUYỆN THÀNH CÔNG!`,
      description: desc,
      message: desc,
      image_url: publicAssetUrl('assets/cdn_webp/v22_unique_forge_cauldron.webp'),
      color: '#f43f5e',
      footer: '',
    };
  });
}
