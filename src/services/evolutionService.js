/**
 * src/services/evolutionService.js
 * Hệ thống Tiến Hóa Pet Tối Thượng Chân Thần (/tienhoa) — SuMi Family Ver 1.7:
 * - Áp dụng cho toàn bộ 40 Pet Độc Nhất (V17_PET_EVOLUTIONS: 10 gốc + 20 Linh Thú mới + 10 Thú Nhân mới).
 * - Tab 1: Tiến Hóa Chân Thần (Lv.40 & 8★ + 2 Hồng Mông Tiến Hóa Tinh + 5.000..30.000 LT cho 60%..100%).
 *   + Giữ nguyên Lv / Sao / Khắc Ấn; nâng cấp chỉ số & mở khóa Skill Ultimate tái kích hoạt.
 *   + Thất bại CHỈ mất LT, GIỮ NGUYÊN Hồng Mông Tiến Hóa Tinh!
 * - Tab 2: Chế Tạo Hồng Mông Tiến Hóa Tinh (3 Mảnh Tinh Hoa Hỗn Độn + 1 Đồ Thần Thoại thường: Pet / Vũ Khí / Bảo Ngọc / Chiến Hồn / Linh Vực / Thần Thức / Thần Cảnh + 10.000 LT, xác nhận 2 lớp).
 * - KHÔNG hỗ trợ hiến đồ Độc Nhất /hiente.
 * Tuyệt đối KHÔNG dùng emoji Unicode Windows.
 */

import { supabase as _supabase } from '../config/supabase.js';
let supabase = _supabase;
import { withGlobalUserLock } from '../utils/userMutex.js';
import { adjustUserLinhThachAtomic, adjustInventoryQtyAtomic } from '../utils/atomicLedger.js';
import {
  PUBLIC_BASE_URL,
  PET_BY_TYPE,
  EQUIPMENT_BY_ID,
  DOMAIN_BY_ID,
  DIVINE_SENSE_BY_ID,
  DIVINE_REALM_BY_ID,
  MYTHIC_UNIQUE_ITEM_IDS,
  ALL_PET_EVOLUTIONS,
  ALL_WEAPON_EVOLUTIONS,
  ALL_GEM_EVOLUTIONS,
  ALL_SOUL_EVOLUTIONS,
  ALL_EQUIP_EVOLUTIONS,
  ALL_V20_HON_NGUYEN_BY_PET,
  BACKGROUND_BY_ID,
  FUYUMI_SUPREME_EVOLUTION,
  upgradeHonNguyenUltimateDef,
  getHonNguyenPortraitUrl,
  FUYUMI_USER_ID,
} from '../data/catalog.js';
import {
  em,
  petEmoji,
  itemEmoji,
  domainEmoji,
  senseEmoji,
  realmEmojiById,
  tierEmoji,
  uiEm,
} from '../config/emojiHelper.js';
import { sanitizeUserId, ensureUserInitialized, pickCleanDisplayValue } from './profileService.js';
import { computeScaledPetBaseStats, invalidateInventoryCache, normalizeEmojiAwareQuery } from './inventoryService.js';
import { getUserBusyExplorationAssets } from './explorerService.js';
import { getLockedThuTrieuPetId } from './thuTrieuService.js';
import { invalidateUniqueItemCard, invalidateUniquePetCard } from './staticAssetCacheService.js';
import { appendUniqueCacheParams } from './wikiService.js';
import { PET_BOND_EVOLUTION_BONUS_POINTS, computeBondTierState, getBondFrameIdForPet, V18_BOND_FRAME_BY_PET } from '../data/v18PetBondCatalog.js';
import { getRuntimeConfig } from './runtimeConfigService.js';
import { assertPetNotStaffBeforeDismantle, onActivePetOrPowerChanged } from './quanliService.js';

function getRuntimeEvolutionTiers() {
  const cfg = getRuntimeConfig('evolution');
  return [
    { tier: 1, lt: Number(cfg.tier1Lt ?? 5000), chance: Number(cfg.tier1Prob ?? 0.60) },
    { tier: 2, lt: Number(cfg.tier2Lt ?? 10000), chance: Number(cfg.tier2Prob ?? 0.70) },
    { tier: 3, lt: Number(cfg.tier3Lt ?? 15000), chance: Number(cfg.tier3Prob ?? 0.80) },
    { tier: 4, lt: Number(cfg.tier4Lt ?? 22000), chance: Number(cfg.tier4Prob ?? 0.90) },
    { tier: 5, lt: Number(cfg.tier5Lt ?? 30000), chance: Number(cfg.tier5Prob ?? 1.00) },
  ].map((t) => ({
    ...t,
    label: `${t.lt.toLocaleString('vi-VN')} LT (${Math.round(t.chance * 100)}%)`,
  }));
}

export const EVOLUTION_MIN_LEVEL = 40;
export const EVOLUTION_MIN_STAR = 8;
export const EVOLUTION_CRYSTAL_COST = 2;
export const CRAFT_EVO_CRYSTAL_SHARDS = 3;
export const CRAFT_EVO_CRYSTAL_LT = 10000;
export const WEAPON_EVO_MIN_GRADE = 'B';
export const WEAPON_EVO_STONE_COST = 2;
export const WEAPON_EVO_LT_COST = 20000;
export const CRAFT_BINH_TINH_SHARDS = 3;
export const CRAFT_BINH_TINH_LT = 8000;
export const HON_NGUYEN_DAO_TINH_COST = 1;
export const HON_NGUYEN_EVO_CRYSTAL_COST = 5;
export const HON_NGUYEN_LT_COST = 60000;
export const HON_NGUYEN_DEFAULT_CHANCE = 0.70;
const GRADE_RANK = { D: 0, C: 1, B: 2, A: 3, S: 4 };

export const EVOLUTION_LT_TIERS = [
  { tier: 1, lt: 5000, chance: 0.60, label: '5.000 LT (60%)' },
  { tier: 2, lt: 10000, chance: 0.70, label: '10.000 LT (70%)' },
  { tier: 3, lt: 15000, chance: 0.80, label: '15.000 LT (80%)' },
  { tier: 4, lt: 22000, chance: 0.90, label: '22.000 LT (90%)' },
  { tier: 5, lt: 30000, chance: 1.00, label: '30.000 LT (100%)' },
];

export const EVOLUTION_TIER_BY_KEY = Object.fromEntries(EVOLUTION_LT_TIERS.map((t) => [String(t.tier), t]));

const memEvoStore = {
  users: new Map(),
  pets: new Map(),
  items: new Map(),
  domains: new Map(),
  inventory: new Map(),
  loadouts: new Map(),
  teamTower: new Map(),
};

export function __resetEvolutionTestStore(seedUsers = null) {
  supabase = seedUsers !== null ? null : _supabase;
  memEvoStore.users.clear();
  memEvoStore.pets.clear();
  memEvoStore.items.clear();
  memEvoStore.domains.clear();
  memEvoStore.inventory.clear();
  memEvoStore.loadouts.clear();
  memEvoStore.teamTower.clear();
  if (seedUsers && typeof seedUsers === 'object') {
    for (const [uid, data] of Object.entries(seedUsers)) {
      const id = String(uid);
      memEvoStore.users.set(id, {
        user_id: id,
        username: data.username || `TuSi_${id}`,
        level: Number(data.level || 1),
        linh_thach: Number(data.linh_thach ?? data.coins ?? 0),
      });
      memEvoStore.pets.set(id, Array.isArray(data.pets) ? data.pets.map((p) => ({ ...p })) : []);
      memEvoStore.items.set(id, Array.isArray(data.items) ? data.items.map((it) => ({ ...it })) : []);
      memEvoStore.domains.set(id, Array.isArray(data.domains) ? data.domains.map((d) => ({ ...d })) : []);
      memEvoStore.inventory.set(id, { ...(data.inventory || {}) });
      memEvoStore.loadouts.set(id, Array.isArray(data.loadouts) ? data.loadouts.map((l) => ({ ...l })) : []);
      if (data.teamTower && typeof data.teamTower === 'object') {
        memEvoStore.teamTower.set(id, { ...data.teamTower });
      }
    }
  }
}

export function __getEvolutionTestState(userId) {
  const id = String(userId);
  return {
    user: memEvoStore.users.get(id) || null,
    pets: memEvoStore.pets.get(id) || [],
    items: memEvoStore.items.get(id) || [],
    domains: memEvoStore.domains.get(id) || [],
    inventory: memEvoStore.inventory.get(id) || {},
    loadouts: memEvoStore.loadouts.get(id) || [],
    teamTower: memEvoStore.teamTower.get(id) || null,
  };
}

function normSearchText(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[«»`"'[\]()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractEvoQueryTokens(rawInput) {
  let s = String(rawInput ?? '').trim();
  if (!s) return { cleanId: '', lower: '', baseKey: '', norm: '', normCompact: '' };
  const inlineEmoji = s.match(/<a?:([a-zA-Z0-9_]+):\d+>/);
  if (inlineEmoji) {
    s = inlineEmoji[1];
  } else {
    s = normalizeEmojiAwareQuery(s);
  }
  const cleanId = String(s || '').trim().replace(/^(?:pet:|item:|domain:)?#?/i, '').trim();
  const lower = cleanId.toLowerCase();
  const baseKey = lower.replace(/_(evo|hn|hon_nguyen)$/, '');
  const norm = normSearchText(cleanId);
  const normCompact = norm.replace(/\s+/g, '');
  return { cleanId, lower, baseKey, norm, normCompact };
}

function collectOwnedPetMatches(pets = [], rawInput = '') {
  const list = Array.isArray(pets) ? pets : [];
  const { cleanId, lower, baseKey, norm, normCompact } = extractEvoQueryTokens(rawInput);
  if (!cleanId) return { exactRow: null, matches: [] };

  const exactRow = list.find((r) => String(r.pet_id ?? r.id ?? '') === cleanId) || null;
  if (exactRow) return { exactRow, matches: [exactRow] };

  const getNames = (p) => {
    const pt = String(p?.pet_type || '');
    const meta = PET_BY_TYPE[pt] || {};
    const evo = pt === 'cuu_vi_hong_ho' ? FUYUMI_SUPREME_EVOLUTION : ALL_PET_EVOLUTIONS[pt];
    const hn = ALL_V20_HON_NGUYEN_BY_PET[pt];
    return [
      normSearchText(pt),
      normSearchText(pt.replace(/_/g, ' ')),
      normSearchText(p?.pet_name),
      normSearchText(meta.pet_name),
      normSearchText(evo?.evolved_name),
      normSearchText(hn?.hon_nguyen_name),
    ].filter(Boolean);
  };

  const exactMatches = list.filter((p) => {
    const pt = String(p?.pet_type || '').toLowerCase();
    if (pt === lower || (baseKey && pt === baseKey)) return true;
    if (!norm) return false;
    return getNames(p).some((n) => n === norm || (normCompact && n.replace(/\s+/g, '') === normCompact));
  });
  if (exactMatches.length > 0) return { exactRow: null, matches: exactMatches };

  if (norm.length >= 2) {
    const prefixMatches = list.filter((p) =>
      getNames(p).some((n) => n.startsWith(norm) || (normCompact.length >= 2 && n.replace(/\s+/g, '').startsWith(normCompact))));
    if (prefixMatches.length > 0) return { exactRow: null, matches: prefixMatches };

    const containsMatches = list.filter((p) =>
      getNames(p).some((n) => n.includes(norm) || (normCompact.length >= 3 && n.replace(/\s+/g, '').includes(normCompact))));
    if (containsMatches.length > 0) return { exactRow: null, matches: containsMatches };
  }

  return { exactRow: null, matches: [] };
}

export function resolveOwnedPetQuery(pets = [], rawInputs = '', optsOrPreferFn = {}) {
  const { preferFn = null, fallbackFn = null } = typeof optsOrPreferFn === 'function'
    ? { preferFn: optsOrPreferFn }
    : (optsOrPreferFn || {});
  const list = Array.isArray(pets) ? pets : [];
  const candidates = (Array.isArray(rawInputs) ? rawInputs : [rawInputs])
    .map((v) => String(v ?? '').trim())
    .filter(Boolean);

  if (candidates.length === 0) {
    return typeof fallbackFn === 'function' ? (fallbackFn(list) || null) : null;
  }

  for (const raw of candidates) {
    const { exactRow, matches } = collectOwnedPetMatches(list, raw);
    if (exactRow) return exactRow;
    if (matches.length > 0) {
      if (typeof preferFn === 'function') {
        const preferred = matches.find(preferFn);
        if (preferred) return preferred;
      }
      return matches[0];
    }
  }
  return null;
}

function collectOwnedWeaponMatches(items = [], rawInput = '') {
  const list = Array.isArray(items) ? items : [];
  const { cleanId, lower, baseKey, norm, normCompact } = extractEvoQueryTokens(rawInput);
  if (!cleanId) return { exactRow: null, matches: [] };

  const exactRow = list.find((r) => r.id !== undefined && r.id !== null && String(r.id) === cleanId) || null;
  if (exactRow) return { exactRow, matches: [exactRow] };

  const getNames = (it) => {
    const iid = String(it?.item_id || '');
    const meta = EQUIPMENT_BY_ID[iid] || {};
    const evo = ALL_EQUIP_EVOLUTIONS[iid];
    return [
      normSearchText(iid),
      normSearchText(iid.replace(/_/g, ' ')),
      normSearchText(it?.item_name),
      normSearchText(meta.item_name),
      normSearchText(evo?.evolved_name),
    ].filter(Boolean);
  };

  const exactMatches = list.filter((it) => {
    const iid = String(it?.item_id || '').toLowerCase();
    if (iid === lower || (baseKey && iid === baseKey)) return true;
    if (!norm) return false;
    return getNames(it).some((n) => n === norm || (normCompact && n.replace(/\s+/g, '') === normCompact));
  });
  if (exactMatches.length > 0) return { exactRow: null, matches: exactMatches };

  if (norm.length >= 2) {
    const prefixMatches = list.filter((it) =>
      getNames(it).some((n) => n.startsWith(norm) || (normCompact.length >= 2 && n.replace(/\s+/g, '').startsWith(normCompact))));
    if (prefixMatches.length > 0) return { exactRow: null, matches: prefixMatches };

    const containsMatches = list.filter((it) =>
      getNames(it).some((n) => n.includes(norm) || (normCompact.length >= 3 && n.replace(/\s+/g, '').includes(normCompact))));
    if (containsMatches.length > 0) return { exactRow: null, matches: containsMatches };
  }

  return { exactRow: null, matches: [] };
}

export function resolveOwnedWeaponQuery(items = [], rawInputs = '', optsOrPreferFn = {}) {
  const { preferFn = null, fallbackFn = null } = typeof optsOrPreferFn === 'function'
    ? { preferFn: optsOrPreferFn }
    : (optsOrPreferFn || {});
  const list = Array.isArray(items) ? items : [];
  const candidates = (Array.isArray(rawInputs) ? rawInputs : [rawInputs])
    .map((v) => String(v ?? '').trim())
    .filter(Boolean);

  if (candidates.length === 0) {
    return typeof fallbackFn === 'function' ? (fallbackFn(list) || null) : null;
  }

  for (const raw of candidates) {
    const { exactRow, matches } = collectOwnedWeaponMatches(list, raw);
    if (exactRow) return exactRow;
    if (matches.length > 0) {
      if (typeof preferFn === 'function') {
        const preferred = matches.find(preferFn);
        if (preferred) return preferred;
      }
      return matches[0];
    }
  }
  return null;
}

function getDomainMetaByRow(row) {
  if (!row) return null;
  if (row.entity_kind === 'domain') return DOMAIN_BY_ID[row.entity_id] || null;
  if (row.entity_kind === 'sense') return DIVINE_SENSE_BY_ID[row.entity_id] || null;
  if (row.entity_kind === 'realm') return DIVINE_REALM_BY_ID[row.entity_id] || null;
  return DOMAIN_BY_ID[row.entity_id] || DIVINE_SENSE_BY_ID[row.entity_id] || DIVINE_REALM_BY_ID[row.entity_id] || null;
}

function getDomainKindLabel(kind) {
  if (kind === 'domain') return 'Linh Vực';
  if (kind === 'sense') return 'Thần Thức';
  if (kind === 'realm') return 'Thần Cảnh';
  return 'Lãnh Địa';
}

function getItemSlotLabel(slot) {
  if (slot === 'weapon') return 'Vũ Khí';
  if (slot === 'gem') return 'Bảo Ngọc';
  if (slot === 'soul') return 'Chiến Hồn';
  return 'Pháp Bảo';
}

function getAssetEmoji(kind, id, fallback = '') {
  if (kind === 'pet') return petEmoji(id, fallback);
  if (kind === 'item') return itemEmoji(id, fallback);
  if (kind === 'domain') return domainEmoji(id, fallback);
  if (kind === 'sense') return senseEmoji(id, fallback);
  if (kind === 'realm') return realmEmojiById(id, fallback);
  return fallback;
}

function isNormalMythicPet(p) {
  const meta = PET_BY_TYPE[p?.pet_type];
  if (!meta) return false;
  const isFuyumi = p.pet_type === 'cuu_vi_hong_ho' || Boolean(meta.is_exclusive_fuyumi);
  const isUnique = Boolean(p.is_unique || meta.is_unique || p.is_evolved || ALL_PET_EVOLUTIONS[p.pet_type]);
  return meta.rarity_key === 'mythic' && !isUnique && !isFuyumi;
}

function isNormalMythicItem(row) {
  const meta = EQUIPMENT_BY_ID[row?.item_id];
  if (!meta) return false;
  const isUnique = Boolean(row.is_unique || meta.is_unique || meta.is_exclusive_fuyumi || MYTHIC_UNIQUE_ITEM_IDS.has(row.item_id));
  return meta.rarity_key === 'mythic' && !isUnique;
}

function isNormalMythicDomain(row) {
  const meta = getDomainMetaByRow(row);
  if (!meta) return false;
  const isUnique = Boolean(row.is_unique || meta.is_unique || meta.is_exclusive_fuyumi);
  return meta.rarity_key === 'mythic' && !isUnique;
}

async function withEvoLock(userId, fn) {
  return withGlobalUserLock(userId || 'global', fn);
}

export function resolveEvolutionLtTier(rawTierOrLt = 5) {
  const tiers = getRuntimeEvolutionTiers();
  const num = Number(rawTierOrLt);
  if (num >= 1000) {
    return tiers.find((t) => t.lt === num) || tiers[4];
  }
  const key = Math.floor(num);
  return tiers.find((t) => t.tier === key) || tiers[4];
}

function assertEvoDbOk(res, ctx = 'DB') {
  if (res?.error) {
    throw new Error(`[EvolutionService:${ctx}] ${res.error.message || JSON.stringify(res.error)}`);
  }
  return res;
}

function isOptionalTeamTowerTableMissing(err) {
  if (!err) return false;
  const code = String(err.code || '').trim().toUpperCase();
  if (code === '42P01' || code === 'PGRST205') return true;
  const msg = String(err.message || err || '');
  return /relation .* does not exist|could not find the table .* in the schema cache|no such table/i.test(msg);
}

function extractTeamTowerLockSets(towerRow) {
  const teamTowerPetIds = new Set(
    [towerRow?.slot1_pet_id, towerRow?.slot2_pet_id, towerRow?.slot3_pet_id]
      .filter((v) => v !== null && v !== undefined)
      .map(String),
  );
  const teamTowerWeaponIds = new Set(
    [towerRow?.slot1_weapon_id, towerRow?.slot2_weapon_id, towerRow?.slot3_weapon_id]
      .filter(Boolean)
      .map(String),
  );
  const teamTowerEquipIds = new Set(
    [
      towerRow?.slot1_weapon_id, towerRow?.slot1_gem_id, towerRow?.slot1_soul_id,
      towerRow?.slot2_weapon_id, towerRow?.slot2_gem_id, towerRow?.slot2_soul_id,
      towerRow?.slot3_weapon_id, towerRow?.slot3_gem_id, towerRow?.slot3_soul_id,
    ].filter(Boolean).map(String),
  );
  const teamTowerDomainIds = new Set(
    [
      towerRow?.domain_id, towerRow?.sense_id, towerRow?.realm_id,
      towerRow?.slot1_domain_id, towerRow?.slot1_sense_id, towerRow?.slot1_realm_id,
    ].filter(Boolean).map(String),
  );
  return { teamTowerPetIds, teamTowerWeaponIds, teamTowerEquipIds, teamTowerDomainIds };
}

async function loadEvolutionContext(cleanId, options = {}) {
  if (supabase) {
    const [{ user }, petsRes, itemsRes, domainsRes, invRes, loadoutsRes, teamTowerRes, busyAssets, lockedThuTrieuPetId] = await Promise.all([
      ensureUserInitialized(cleanId, {
        username: pickCleanDisplayValue(options.username, options.fallbackUsername),
        avatarUrl: pickCleanDisplayValue(options.avatarUrl),
      }),
      supabase.from('user_pets').select('*').eq('user_id', cleanId).order('power_score', { ascending: false }),
      supabase.from('user_pet_items').select('*').eq('user_id', cleanId),
      supabase.from('user_domains').select('*').eq('user_id', cleanId),
      supabase.from('user_inventory').select('item_id, quantity').eq('user_id', cleanId).in('item_id', ['evo_crystal', 'chaos_essence_shard', 'hon_nguyen_dao_tinh', 'chan_than_binh_tinh', 'chan_than_binh_manh']),
      supabase.from('user_loadouts').select('slot_index, pet_id, pet_type, weapon_id, gem_id, soul_id, domain_id, sense_id, realm_id').eq('user_id', cleanId),
      Promise.resolve()
        .then(() => {
          const tbl = supabase.from('user_team_tower');
          return tbl ? tbl.select('*').eq('user_id', cleanId).maybeSingle() : { data: null, error: null };
        })
        .catch((err) => ({ data: null, error: err })),
      getUserBusyExplorationAssets(cleanId).catch(() => null),
      getLockedThuTrieuPetId(cleanId, { supabase, failClosed: true }),
    ]);
    assertEvoDbOk(petsRes, 'loadEvolutionContext:user_pets');
    assertEvoDbOk(itemsRes, 'loadEvolutionContext:user_pet_items');
    assertEvoDbOk(domainsRes, 'loadEvolutionContext:user_domains');
    assertEvoDbOk(invRes, 'loadEvolutionContext:user_inventory');
    assertEvoDbOk(loadoutsRes, 'loadEvolutionContext:user_loadouts');
    if (teamTowerRes?.error && !isOptionalTeamTowerTableMissing(teamTowerRes.error)) {
      assertEvoDbOk(teamTowerRes, 'loadEvolutionContext:user_team_tower');
    }
    const pets = petsRes.data || [];
    const items = itemsRes.data || [];
    const domains = domainsRes.data || [];
    const invRows = invRes.data || [];
    const loadouts = loadoutsRes.data || [];
    const teamTowerLocks = extractTeamTowerLockSets(teamTowerRes?.data || null);
    const inv = Object.fromEntries(invRows.map((r) => [r.item_id, Number(r.quantity || 0)]));
    const loadoutPetIds = new Set(loadouts.map((l) => l?.pet_id).filter(Boolean).map(String));
    const loadoutWeaponIds = new Set(loadouts.map((l) => l?.weapon_id).filter(Boolean).map(String));
    const loadoutEquipIds = new Set(loadouts.flatMap((l) => [l?.weapon_id, l?.gem_id, l?.soul_id]).filter(Boolean).map(String));
    const loadoutDomainIds = new Set(loadouts.flatMap((l) => [l?.domain_id, l?.sense_id, l?.realm_id]).filter(Boolean).map(String));
    return {
      user,
      pets,
      items,
      domains,
      inv,
      loadouts,
      loadoutPetIds,
      loadoutWeaponIds,
      loadoutEquipIds,
      loadoutDomainIds,
      ...teamTowerLocks,
      lockedThuTrieuPetId: lockedThuTrieuPetId ?? null,
      busyAssets: busyAssets || { isExploring: false, busyPetId: null, busyPetType: null, busyEquipIds: new Set(), busyDomainIds: new Set() },
    };
  }
  const loadouts = memEvoStore.loadouts.get(cleanId) || [];
  const teamTowerLocks = extractTeamTowerLockSets(memEvoStore.teamTower.get(cleanId) || null);
  const lockedThuTrieuPetId = await getLockedThuTrieuPetId(cleanId, { supabase: null, failClosed: true });
  return {
    user: memEvoStore.users.get(cleanId) || { user_id: cleanId, linh_thach: 0 },
    pets: memEvoStore.pets.get(cleanId) || [],
    items: memEvoStore.items.get(cleanId) || [],
    domains: memEvoStore.domains.get(cleanId) || [],
    inv: memEvoStore.inventory.get(cleanId) || {},
    loadouts,
    loadoutPetIds: new Set(loadouts.map((l) => l?.pet_id).filter(Boolean).map(String)),
    loadoutWeaponIds: new Set(loadouts.map((l) => l?.weapon_id).filter(Boolean).map(String)),
    loadoutEquipIds: new Set(loadouts.flatMap((l) => [l?.weapon_id, l?.gem_id, l?.soul_id]).filter(Boolean).map(String)),
    loadoutDomainIds: new Set(loadouts.flatMap((l) => [l?.domain_id, l?.sense_id, l?.realm_id]).filter(Boolean).map(String)),
    ...teamTowerLocks,
    lockedThuTrieuPetId: lockedThuTrieuPetId ?? null,
    busyAssets: { isExploring: false, busyPetId: null, busyPetType: null, busyEquipIds: new Set(), busyDomainIds: new Set() },
  };
}

export function withEvolutionBotGhostContract(
  payload = {},
  { defaultTitle = `${tierEmoji('evolved_supreme')} TIẾN HÓA CHÂN THẦN`, evolvedImageUrl = '' } = {},
) {
  const description = String(payload.description || payload.message || '');
  const message = String(payload.message || payload.description || '');
  return {
    ...payload,
    title: payload.title || defaultTitle,
    description,
    message,
    evolved_image_url: payload.evolved_image_url ?? evolvedImageUrl ?? '',
  };
}

function normalizeEvolutionHubTab(rawTab) {
  const t = String(rawTab || '').trim().toLowerCase();
  if (t === 'pet_evo' || t === 'pet' || t === '1') return 'pet_evo';
  if (t === 'weapon_evo' || t === 'weapon' || t === 'vukhi' || t === 'gem' || t === 'baongoc' || t === 'soul' || t === 'chienhon' || t === 'equip' || t === '2') return 'weapon_evo';
  if (t === 'hon_nguyen' || t === 'hn' || t === '3') return 'hon_nguyen';
  if (t === 'craft' || t === 'ren' || t === '4') return 'craft';
  return 'overview';
}

function resolvePetEvoDefForDisplay(petType) {
  if (petType === 'cuu_vi_hong_ho') return FUYUMI_SUPREME_EVOLUTION;
  return ALL_PET_EVOLUTIONS[petType] || null;
}

export async function getEvolutionHub(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return withEvolutionBotGhostContract({
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      message: 'ID người dùng không hợp lệ.',
    }, { defaultTitle: `${uiEm('ui_warn')} LỖI ĐỊNH DANH NGƯỜI DÙNG` });
  }

  const tab = normalizeEvolutionHubTab(options.tab);
  const {
    user,
    pets,
    items,
    domains,
    inv,
    loadoutPetIds,
    loadoutWeaponIds,
    loadoutEquipIds,
    loadoutDomainIds,
    teamTowerPetIds,
    teamTowerWeaponIds,
    teamTowerEquipIds,
    teamTowerDomainIds,
    lockedThuTrieuPetId,
    busyAssets,
  } = await loadEvolutionContext(cleanId, options);
  const bal = Number(user?.linh_thach || 0);
  const crystals = Number(inv.evo_crystal || 0);
  const shards = Number(inv.chaos_essence_shard || 0);
  const binhTinh = Number(inv.chan_than_binh_tinh || 0);
  const binhManh = Number(inv.chan_than_binh_manh || 0);
  const daoTinh = Number(inv.hon_nguyen_dao_tinh || 0);

  const uniquePets = pets.filter((p) => Boolean(resolvePetEvoDefForDisplay(p.pet_type)));
  const evolvableEquips = items.filter((it) => Boolean(ALL_EQUIP_EVOLUTIONS[it.item_id]));
  const evolvableWeapons = evolvableEquips.filter((it) => (EQUIPMENT_BY_ID[it.item_id]?.item_type || it.slot) === 'weapon');
  const evolvableGems = evolvableEquips.filter((it) => (EQUIPMENT_BY_ID[it.item_id]?.item_type || it.slot) === 'gem');
  const evolvableSouls = evolvableEquips.filter((it) => (EQUIPMENT_BY_ID[it.item_id]?.item_type || it.slot) === 'soul');
  const honNguyenCandidates = pets.filter((p) => Boolean(ALL_V20_HON_NGUYEN_BY_PET[p.pet_type]));

  const totalOwnedPetRows = pets.filter((p) => Number(p.quantity || 1) >= 1).length;
  const sacrificePetPool = pets.filter((p) => (
    isNormalMythicPet(p)
    && !p.is_active
    && p.status === 'ready'
    && !(loadoutPetIds?.has(String(p.pet_id)) && Number(p.quantity || 1) <= 1)
    && !(teamTowerPetIds?.has(String(p.pet_id)) && Number(p.quantity || 1) <= 1)
    && !(busyAssets?.isExploring && busyAssets.busyPetId != null && String(p.pet_id) === String(busyAssets.busyPetId) && Number(p.quantity || 1) <= 1)
    && !(lockedThuTrieuPetId !== null && String(p.pet_id) === String(lockedThuTrieuPetId) && Number(p.quantity || 1) <= 1)
    && !(totalOwnedPetRows <= 1 && Number(p.quantity || 1) <= 1)
  ));
  const sacrificeItemPool = items.filter((it) => {
    if (!isNormalMythicItem(it)) return false;
    const qty = Math.max(1, Number(it.quantity || 1));
    const isEq = Boolean(it.equipped_to_pet || it.slot);
    if (isEq && qty <= 1) return false;
    if (loadoutEquipIds?.has(String(it.item_id)) && qty <= 1) return false;
    if (teamTowerEquipIds?.has(String(it.item_id)) && qty <= 1) return false;
    if (busyAssets?.isExploring && busyAssets.busyEquipIds?.has(it.item_id) && qty <= 1) return false;
    return true;
  });
  const spareMythicWeapons = items.filter((it) => {
    const meta = EQUIPMENT_BY_ID[it.item_id];
    if (!meta || meta.item_type !== 'weapon' || meta.rarity_key !== 'mythic') return false;
    if (it.is_unique || meta.is_unique || meta.is_exclusive_fuyumi || it.is_signature || meta.is_signature || MYTHIC_UNIQUE_ITEM_IDS.has(it.item_id)) return false;
    if (it.is_locked || it.locked) return false;
    const qty = Math.max(1, Number(it.quantity || 1));
    const isEq = Boolean(it.equipped_to_pet || it.slot);
    if (isEq && qty <= 1) return false;
    if (loadoutWeaponIds?.has(String(it.item_id)) && qty <= 1) return false;
    if (teamTowerWeaponIds?.has(String(it.item_id)) && qty <= 1) return false;
    if (busyAssets?.isExploring && busyAssets.busyEquipIds?.has(it.item_id) && qty <= 1) return false;
    return true;
  });
  const spareMythicGems = items.filter((it) => {
    const meta = EQUIPMENT_BY_ID[it.item_id];
    if (!meta || meta.item_type !== 'gem' || meta.rarity_key !== 'mythic') return false;
    if (it.is_unique || meta.is_unique || meta.is_exclusive_fuyumi || it.is_signature || meta.is_signature || MYTHIC_UNIQUE_ITEM_IDS.has(it.item_id)) return false;
    if (it.is_locked || it.locked) return false;
    const qty = Math.max(1, Number(it.quantity || 1));
    const isEq = Boolean(it.equipped_to_pet || it.slot);
    if (isEq && qty <= 1) return false;
    if (loadoutEquipIds?.has(String(it.item_id)) && qty <= 1) return false;
    if (teamTowerEquipIds?.has(String(it.item_id)) && qty <= 1) return false;
    if (busyAssets?.isExploring && busyAssets.busyEquipIds?.has(it.item_id) && qty <= 1) return false;
    return true;
  });
  const spareMythicSouls = items.filter((it) => {
    const meta = EQUIPMENT_BY_ID[it.item_id];
    if (!meta || meta.item_type !== 'soul' || meta.rarity_key !== 'mythic') return false;
    if (it.is_unique || meta.is_unique || meta.is_exclusive_fuyumi || it.is_signature || meta.is_signature || MYTHIC_UNIQUE_ITEM_IDS.has(it.item_id)) return false;
    if (it.is_locked || it.locked) return false;
    const qty = Math.max(1, Number(it.quantity || 1));
    const isEq = Boolean(it.equipped_to_pet || it.slot);
    if (isEq && qty <= 1) return false;
    if (loadoutEquipIds?.has(String(it.item_id)) && qty <= 1) return false;
    if (teamTowerEquipIds?.has(String(it.item_id)) && qty <= 1) return false;
    if (busyAssets?.isExploring && busyAssets.busyEquipIds?.has(it.item_id) && qty <= 1) return false;
    return true;
  });
  const sacrificeDomainPool = domains.filter((d) => {
    if (!isNormalMythicDomain(d)) return false;
    const qty = Math.max(1, Number(d.quantity || 1));
    if (d.is_equipped && qty <= 1) return false;
    if (loadoutDomainIds?.has(String(d.entity_id)) && qty <= 1) return false;
    if (teamTowerDomainIds?.has(String(d.entity_id)) && qty <= 1) return false;
    if (busyAssets?.isExploring && busyAssets.busyDomainIds?.has(d.entity_id) && qty <= 1) return false;
    return true;
  });

  const evoCfg = getRuntimeConfig('evolution');
  const minLevel = Number(evoCfg.minLevel ?? EVOLUTION_MIN_LEVEL);
  const minStar = Number(evoCfg.minStar ?? EVOLUTION_MIN_STAR);
  const crystalsReq = Number(evoCfg.crystalsRequired ?? EVOLUTION_CRYSTAL_COST);
  const craftShards = Number(evoCfg.craftShardCost ?? CRAFT_EVO_CRYSTAL_SHARDS);
  const craftLt = Number(evoCfg.craftLtCost ?? CRAFT_EVO_CRYSTAL_LT);
  const ltTiers = getRuntimeEvolutionTiers();

  const headerLines = [
    `• ${em('su_linhthach')} **Linh Thạch:** **${bal.toLocaleString('vi-VN')} LT** • ${em('evo_crystal')} **Hồng Mông Tinh:** \`${crystals}\` • ${em('chaos_essence_shard')} **Mảnh Hỗn Độn:** \`${shards}\``,
    `• ${em('chan_than_binh_tinh')} **Chân Thần Binh Tinh:** \`${binhTinh}\` • ${em('chan_than_binh_manh')} **Mảnh Binh Tinh:** \`${binhManh}\` • ${em('hon_nguyen_dao_tinh')} **Hồn Nguyên Đạo Tinh:** \`${daoTinh}\``,
  ];

  const indent = '\u00A0\u00A0↳';
  const evoLines = uniquePets.length > 0
    ? uniquePets.slice(0, 12).map((p) => {
      const evo = resolvePetEvoDefForDisplay(p.pet_type);
      const eligible = !p.is_evolved && Number(p.level || 1) >= minLevel && Number(p.star || 1) >= minStar && p.status === 'ready';
      const statusBadge = p.is_hon_nguyen
        ? `${em('su_tier_honnguyen', tierEmoji('evolved_supreme'))} **TỐI THƯỢNG HỒN NGUYÊN**`
        : p.is_evolved
          ? `${tierEmoji('evolved_supreme')} **ĐÃ CHÂN THẦN** *(Ult: ${evo?.ultimate?.name || 'Đã mở'})*`
          : eligible
            ? `${uiEm('ui_check')} Sẵn sàng tiến hóa`
            : `*(Cần Lv.${minLevel} & ${minStar}★ — hiện Lv.${p.level || 1} • ${p.star || 1}★)*`;
      return `• ${petEmoji(p.pet_type, '', Boolean(p.is_evolved), Boolean(p.is_hon_nguyen))} \`#${p.pet_id}\` \`${p.pet_type}\` **${p.pet_name}**: ${statusBadge}`;
    })
    : [`• Bạn chưa sở hữu Linh Thú Độc Nhất nào trong ${Object.keys(ALL_PET_EVOLUTIONS).length} chủng loại có thể Tiến Hóa.`];

  const weaponLines = evolvableEquips.length > 0
    ? evolvableEquips.slice(0, 14).map((it) => {
      const meta = EQUIPMENT_BY_ID[it.item_id] || {};
      const evoDef = ALL_EQUIP_EVOLUTIONS[it.item_id];
      const slotTag = meta.item_type === 'gem' ? '[Bảo Ngọc]' : (meta.item_type === 'soul' ? '[Chiến Hồn]' : '[Vũ Khí]');
      const grade = String(it.enchant_grade || 'D').toUpperCase();
      const gradeOk = (GRADE_RANK[grade] ?? 0) >= (GRADE_RANK[WEAPON_EVO_MIN_GRADE] ?? 2);
      const stBadge = it.is_evolved
        ? `${tierEmoji('evolved_supreme')} **ĐÃ CHÂN THẦN**`
        : gradeOk
          ? `${uiEm('ui_check')} Sẵn sàng *(Khắc Ấn ${grade})*`
          : `*(Cần Khắc Ấn ${WEAPON_EVO_MIN_GRADE}+ — hiện ${grade})*`;
      return `• ${itemEmoji(it.item_id, '', Boolean(it.is_evolved))} \`${it.item_id}\` ${slotTag} **${it.is_evolved ? evoDef.evolved_name : (meta.item_name || it.item_id)}**: ${stBadge}`;
    })
    : [`• Bạn chưa sở hữu Vũ Khí, Bảo Ngọc hoặc Chiến Hồn Độc Nhất nào trong ${Object.keys(ALL_EQUIP_EVOLUTIONS).length} Pháp Bảo có thể Tiến Hóa Chân Thần.`];

  const hnLines = honNguyenCandidates.length > 0
    ? honNguyenCandidates.slice(0, 12).map((p) => {
      const hnEntry = ALL_V20_HON_NGUYEN_BY_PET[p.pet_type];
      const minL = Number(hnEntry?.min_level ?? (p.pet_type === 'cuu_vi_hong_ho' ? 99 : 100));
      const minS = Number(hnEntry?.min_star ?? 10);
      const minB = Number(hnEntry?.min_bond_tier ?? 9);
      const bondTier = Math.max(
        Number(p.affection_tier || 0),
        computeBondTierState(p.pet_type, Number(p.affection_points || 0), true).tier,
      );
      const stBadge = p.is_hon_nguyen
        ? `${em('su_tier_honnguyen', tierEmoji('evolved_supreme'))} **ĐÃ HỒN NGUYÊN**`
        : !p.is_evolved
          ? `*(Cần Tiến Hóa Chân Thần trước)*`
          : (Number(p.level || 1) >= minL && Number(p.star || 1) >= minS && bondTier >= minB)
            ? `${uiEm('ui_check')} Sẵn sàng đột phá`
            : `*(Cần Lv.${minL} • ${minS}★ • Thiện Cảm Bậc ${minB}+ — hiện Lv.${p.level || 1} • ${p.star || 1}★ • Bậc ${bondTier})*`;
      return `• ${petEmoji(p.pet_type, '', Boolean(p.is_evolved), Boolean(p.is_hon_nguyen))} \`#${p.pet_id}\` \`${p.pet_type}\` **${p.pet_name}**: ${stBadge}`;
    })
    : [`• Bạn chưa sở hữu linh thú nào trong ${Object.keys(ALL_V20_HON_NGUYEN_BY_PET).length} Thú Nhân, Tinh Linh, Thiên Thần & Huyết Tộc Vampire mở cảnh giới Hồn Nguyên.`];

  const totalSacrificeCount = sacrificePetPool.length + sacrificeItemPool.length + sacrificeDomainPool.length;
  const readySummary = totalSacrificeCount > 0
    ? `${sacrificePetPool.length} Pet • ${sacrificeItemPool.length} Pháp Bảo • ${sacrificeDomainPool.length} Vực/Thức/Cảnh`
    : '0 món sẵn sàng';

  let title = `${tierEmoji('evolved_supreme')} ĐIỆN TIẾN HÓA CHÂN THẦN (/tienhoa)`;
  let bodyLines = [];
  let color = '#fb7185';

  if (tab === 'pet_evo') {
    title = `${tierEmoji('evolved_supreme')} TAB 1 — TIẾN HÓA LINH THÚ CHÂN THẦN`;
    bodyLines = [
      ...headerLines,
      '',
      `• **Điều kiện:** \`Lv.${minLevel} & ${minStar}★\` + \`${crystalsReq} Hồng Mông Tiến Hóa Tinh\` + Phí LT *(Xịt CHỈ mất LT, GIỮ nguyên Hồng Mông)*`,
      `${indent} Mức phí LT: ${ltTiers.map((t) => `\`${t.label}\``).join(' • ')}`,
      '',
      `**Danh sách Linh Thú Độc Nhất của bạn (${uniquePets.length}):**`,
      ...evoLines,
    ];
  } else if (tab === 'weapon_evo') {
    title = `${em('su_crossed_swords')} TAB 2 — TIẾN HÓA PHÁP BẢO CHÂN THẦN (VŨ KHÍ, BẢO NGỌC & CHIẾN HỒN)`;
    color = '#8b5cf6';
    bodyLines = [
      ...headerLines,
      '',
      `• **Công thức (100% Thành Công, giữ nguyên Khắc Ấn):**`,
      `${indent} Vũ Khí/Bảo Ngọc/Chiến Hồn Độc Nhất **Khắc Ấn ${WEAPON_EVO_MIN_GRADE}+** + **\`${WEAPON_EVO_STONE_COST}\` ${em('chan_than_binh_tinh')} Chân Thần Binh Tinh** + **\`1\` Phôi Thần Thoại thường cùng loại chưa mặc** *(Vũ Khí dư: \`${spareMythicWeapons.length}\` • Bảo Ngọc dư: \`${spareMythicGems.length}\` • Chiến Hồn dư: \`${spareMythicSouls.length}\`)* + **\`${WEAPON_EVO_LT_COST.toLocaleString('vi-VN')} LT\`**`,
      `• **Lưu ý:** *Áp dụng cho ${Object.keys(ALL_WEAPON_EVOLUTIONS).length} Vũ Khí Độc Nhất, ${Object.keys(ALL_GEM_EVOLUTIONS).length} Bảo Ngọc Độc Nhất & ${Object.keys(ALL_SOUL_EVOLUTIONS).length} Chiến Hồn Độc Nhất (Chân Thần Binh Tinh rèn tại Tab 4 — Xưởng Rèn Đá).*`,
      '',
      `**Pháp Bảo Độc Nhất có thể Tiến Hóa của bạn (${evolvableEquips.length} — ${evolvableWeapons.length} Vũ Khí • ${evolvableGems.length} Bảo Ngọc • ${evolvableSouls.length} Chiến Hồn):**`,
      ...weaponLines,
    ];
  } else if (tab === 'hon_nguyen') {
    title = `${em('su_tier_honnguyen', tierEmoji('evolved_supreme'))} TAB 3 — ĐỘT PHÁ TỐI THƯỢNG HỒN NGUYÊN`;
    color = '#ec4899';
    bodyLines = [
      ...headerLines,
      '',
      `• **Công thức (${Math.round(HON_NGUYEN_DEFAULT_CHANCE * 100)}% Thành Công — Xịt GIỮ 100% nguyên liệu):**`,
      `${indent} ${Object.keys(ALL_V20_HON_NGUYEN_BY_PET).length} Thú Nhân, Tinh Linh, Thiên Thần & Huyết Tộc Vampire **Đã Chân Thần** (` + '`Lv.100 • 10★ • Thiện Cảm Bậc 9+`' + `) + **\`${HON_NGUYEN_DAO_TINH_COST}\` Hồn Nguyên Đạo Tinh** + **\`${HON_NGUYEN_EVO_CRYSTAL_COST}\` Hồng Mông Tinh** + **\`${HON_NGUYEN_LT_COST.toLocaleString('vi-VN')} LT\`**`,
      `• **Phần thưởng:** Mở khóa Kỹ Năng Sáng Thế (Genesis Law 1 & 2) + Khung Avatar (\`+55%\`) & Ảnh Nền (\`+12%\`) Hồn Nguyên độc quyền.`,
      '',
      `**Linh Thú mở Hồn Nguyên của bạn (${honNguyenCandidates.length}/${Object.keys(ALL_V20_HON_NGUYEN_BY_PET).length} Thú Nhân, Tinh Linh, Thiên Thần & Huyết Tộc Vampire):**`,
      ...hnLines,
    ];
  } else if (tab === 'craft') {
    title = `${em('evo_crystal')} TAB 4 — XƯỞNG RÈN ĐÁ TIẾN HÓA`;
    color = '#10b981';
    bodyLines = [
      ...headerLines,
      '',
      `• **1. ${em('evo_crystal')} Hồng Mông Tiến Hóa Tinh** *(dùng nâng Linh Thú Chân Thần & Hồn Nguyên)*:`,
      `${indent} Công thức: **\`${craftShards}\` Mảnh Hỗn Độn + \`1\` Đồ Thần Thoại thường** *(Pet/Pháp Bảo/Vực)* **+ \`${craftLt.toLocaleString('vi-VN')} LT\`** *(Phôi sẵn sàng: ${readySummary})*`,
      `• **2. ${em('chan_than_binh_tinh')} Chân Thần Binh Tinh** *(dùng nâng ${Object.keys(ALL_WEAPON_EVOLUTIONS).length} Vũ Khí, ${Object.keys(ALL_GEM_EVOLUTIONS).length} Bảo Ngọc & ${Object.keys(ALL_SOUL_EVOLUTIONS).length} Chiến Hồn Chân Thần)*:`,
      `${indent} Công thức: **\`${CRAFT_BINH_TINH_SHARDS}\` Mảnh Chân Thần Binh Tinh + \`1\` Vũ Khí Thần Thoại thường chưa mặc + \`${CRAFT_BINH_TINH_LT.toLocaleString('vi-VN')} LT\`** *(Vũ khí phôi dư: \`${spareMythicWeapons.length}\`)*`,
      '',
      '• *Mẹo:* Khi bấm **Rèn Chân Thần Binh Tinh**, bạn có thể **bỏ trống ô phôi** để hệ thống tự chọn Vũ Khí Thần Thoại thường đang dư chưa mặc!',
    ];
  } else {
    bodyLines = [
      ...headerLines,
      '',
      `**Chọn Tab bên dưới để xem chi tiết & thao tác trực tiếp:**`,
      `• **1. Pet Chân Thần** — Nâng **${uniquePets.length}** Linh Thú Độc Nhất đang có *(cần Lv.${minLevel} • ${minStar}★ • ${crystalsReq} Hồng Mông Tinh)*`,
      `${indent} ${uniquePets.slice(0, 3).map((p) => `${petEmoji(p.pet_type, '', Boolean(p.is_evolved), Boolean(p.is_hon_nguyen))} \`${p.pet_type}\``).join(' • ') || '*Chưa có Pet Độc Nhất*'}`,
      `• **2. Pháp Bảo Chân Thần** — Nâng **${evolvableEquips.length}** Pháp Bảo Độc Nhất đang có *(${evolvableWeapons.length} Vũ Khí • ${evolvableGems.length} Bảo Ngọc • ${evolvableSouls.length} Chiến Hồn • cần Khắc Ấn ${WEAPON_EVO_MIN_GRADE}+ • ${WEAPON_EVO_STONE_COST} Chân Thần Binh Tinh • 100%)*`,
      `• **3. Hồn Nguyên** — Đột phá **${honNguyenCandidates.length}** linh thú *(74 Thú Nhân, Tinh Linh, Thiên Thần & Huyết Tộc Vampire)* lên cảnh giới Tối Thượng Hồn Nguyên *(mở Genesis + Khung/Nền)*`,
      `• **4. Xưởng Rèn Đá** — Rèn **Hồng Mông Tinh** *(${readySummary})* hoặc **Chân Thần Binh Tinh** *(${spareMythicWeapons.length} Vũ Khí phôi dư)*`,
      `• **5. Dung Luyện Độc Nhất** — Hợp nhất **35 phôi Thần Thoại thường + 120.000 LT** đúc **1 Linh Thú / Vạn Bảo Độc Nhất** chưa có chủ *(CD 14 ngày)*`,
    ];
  }

  const featuredHnPet = pets.find((p) => p.is_active && (p.is_hon_nguyen || p.hon_nguyen_at))
    || pets.find((p) => p.is_hon_nguyen || p.hon_nguyen_at)
    || null;
  const hubHnPortraitUrl = featuredHnPet ? getHonNguyenPortraitUrl(featuredHnPet.pet_type) : null;

  return withEvolutionBotGhostContract({
    success: true,
    tab,
    linh_thach: bal,
    evo_crystal: crystals,
    chaos_essence_shard: shards,
    chan_than_binh_tinh: binhTinh,
    chan_than_binh_manh: binhManh,
    hon_nguyen_dao_tinh: daoTinh,
    unique_pets_count: uniquePets.length,
    evolvable_weapons_count: evolvableWeapons.length,
    evolvable_gems_count: evolvableGems.length,
    evolvable_souls_count: evolvableSouls.length,
    evolvable_equips_count: evolvableEquips.length,
    hon_nguyen_candidates_count: honNguyenCandidates.length,
    sacrifice_candidates_count: totalSacrificeCount,
    spare_mythic_weapons_count: spareMythicWeapons.length,
    spare_mythic_gems_count: spareMythicGems.length,
    spare_mythic_souls_count: spareMythicSouls.length,
    sacrifice_counts: {
      pets: sacrificePetPool.length,
      items: sacrificeItemPool.length,
      domains: sacrificeDomainPool.length,
    },
    lt_tiers: ltTiers,
    ...(hubHnPortraitUrl ? { thumbnail_url: hubHnPortraitUrl, author_icon_url: hubHnPortraitUrl } : {}),
    title,
    description: bodyLines.join('\n'),
    color,
    footer: '',
  });
}

export async function evolveUniquePet(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return withEvolutionBotGhostContract({
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      message: 'ID người dùng không hợp lệ.',
    }, { defaultTitle: `${uiEm('ui_warn')} LỖI ĐỊNH DANH NGƯỜI DÙNG` });
  }

  const rng = typeof options.rng === 'function' ? options.rng : Math.random;
  const now = options.now instanceof Date ? options.now : new Date();
  const nowIso = now.toISOString();
  const ltTier = resolveEvolutionLtTier(options.ltTier ?? options.ltAmount ?? 5);
  const errTitle = `${uiEm('ui_warn')} KHÔNG THỂ TIẾN HÓA CHÂN THẦN`;

  return withEvoLock(cleanId, async () => {
    const { user, pets, inv, busyAssets, lockedThuTrieuPetId } = await loadEvolutionContext(cleanId, options);
    const target = resolveOwnedPetQuery(
      pets,
      [options.petId, options.pet_id, options.petRef, options.pet_ref, options.petType, options.pet_type],
      {
        preferFn: (p) => Boolean(ALL_PET_EVOLUTIONS[p.pet_type] && !p.is_evolved && p.status !== 'exploring' && p.status !== 'injured')
          || Boolean(ALL_PET_EVOLUTIONS[p.pet_type] && !p.is_evolved),
      },
    );
    if (!target) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'PET_NOT_FOUND',
        message: 'Không tìm thấy Linh Thú cần tiến hóa trong kho của bạn.',
      }, { defaultTitle: errTitle });
    }

    const evoDef = ALL_PET_EVOLUTIONS[target.pet_type];
    if (!evoDef) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'PET_NOT_EVOLVABLE',
        message: `${petEmoji(target.pet_type)} **${target.pet_name}** không nằm trong ${Object.keys(ALL_PET_EVOLUTIONS).length} Linh Thú Độc Nhất có thể Tiến Hóa Chân Thần!`,
      }, { defaultTitle: errTitle });
    }

    if (target.is_evolved) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'ALREADY_EVOLVED',
        message: `${tierEmoji('evolved_supreme')} **${target.pet_name}** đã tiến hóa lên **Tối Thượng Chân Thần** rồi!`,
      }, { defaultTitle: errTitle });
    }

    const isBusyExp = Boolean(busyAssets?.isExploring && busyAssets.busyPetId != null && String(target.pet_id) === String(busyAssets.busyPetId));
    const isBusyThuTrieu = Boolean(lockedThuTrieuPetId != null && String(target.pet_id) === String(lockedThuTrieuPetId));
    if (isBusyThuTrieu) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'PET_BUSY_THUTRIEU',
        message: `${em('thutrieu_wave', uiEm('ui_lock'))} Linh Thú **${target.pet_name}** đang khóa trong phiên \`/thutrieu\`, không thể tiến hóa lúc này!`,
      }, { defaultTitle: errTitle });
    }
    if (target.status === 'exploring' || target.status === 'injured' || isBusyExp) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'PET_UNAVAILABLE',
        message: `Linh Thú **${target.pet_name}** đang ở trạng thái \`${isBusyExp ? 'exploring' : target.status}\`, không thể tiến hóa lúc này!`,
      }, { defaultTitle: errTitle });
    }

    const evoCfg = getRuntimeConfig('evolution');
    const minLevel = Number(evoCfg.minLevel ?? EVOLUTION_MIN_LEVEL);
    const minStar = Number(evoCfg.minStar ?? EVOLUTION_MIN_STAR);
    const crystalsReq = Number(evoCfg.crystalsRequired ?? EVOLUTION_CRYSTAL_COST);
    const lvl = Number(target.level || 1);
    const star = Number(target.star || 1);
    if (lvl < minLevel || star < minStar) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'REQUIREMENTS_NOT_MET',
        message: `Cần đạt tối thiểu **Lv.${minLevel} & ${minStar}★** để tiến hóa *(Hiện tại: **Lv.${lvl} • ${star}★**)*!`,
      }, { defaultTitle: errTitle });
    }

    const crystalQty = Number(inv.evo_crystal || 0);
    if (crystalQty < crystalsReq) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'MISSING_EVO_CRYSTAL',
        message: `Cần **${crystalsReq} ${em('evo_crystal')} Hồng Mông Tiến Hóa Tinh** để tiến hóa *(Hiện có: \`${crystalQty}\` — Hãy chế tạo ở Tab 2 hoặc mua ở \`/shop_dacbiet\`)*!`,
      }, { defaultTitle: errTitle });
    }

    const bal = Number(user.linh_thach || 0);
    if (bal < ltTier.lt) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'INSUFFICIENT_FUNDS',
        message: `Cần **${ltTier.lt.toLocaleString('vi-VN')}** ${em('su_linhthach')} **LT** cho gói **${ltTier.label}** *(Hiện có: ${bal.toLocaleString('vi-VN')} LT)*!`,
      }, { defaultTitle: errTitle });
    }

    let nextBal = bal - ltTier.lt;
    const succeeded = options.forceSuccess === true ? true : options.forceFail === true ? false : rng() < ltTier.chance;

    if (!succeeded) {
      // THẤT BẠI: CHỈ trừ Linh Thạch, GIỮ NGUYÊN Hồng Mông Tiến Hóa Tinh!
      if (supabase) {
        const ltRes = await adjustUserLinhThachAtomic(cleanId, -ltTier.lt, { client: supabase });
        if (!ltRes.ok) {
          return withEvolutionBotGhostContract({
            success: false,
            status: 200,
            error: 'INSUFFICIENT_FUNDS',
            message: `Cần **${ltTier.lt.toLocaleString('vi-VN')}** ${em('su_linhthach')} **LT** cho gói **${ltTier.label}**!`,
          }, { defaultTitle: errTitle });
        }
        nextBal = Number(ltRes.newBalance ?? nextBal);
      } else {
        user.linh_thach = nextBal;
      }

      return withEvolutionBotGhostContract({
        success: true,
        status: 200,
        evolved: false,
        pet_type: target.pet_type,
        lt_spent: ltTier.lt,
        linh_thach: nextBal,
        evo_crystal_remaining: crystalQty,
        chance_pct: Math.round(ltTier.chance * 100),
        title: `${uiEm('ui_warn')} TIẾN HÓA TẠM THỜI THẤT BẠI!`,
        description: `Ngọn lửa Hồng Mông chưa đủ ngưng tụ (${Math.round(ltTier.chance * 100)}%)!\n• Đã tiêu hao **-${ltTier.lt.toLocaleString('vi-VN')} LT** *(còn **${nextBal.toLocaleString('vi-VN')} LT**)*\n• ${em('evo_crystal')} **Hồng Mông Tiến Hóa Tinh ĐƯỢC GIỮ NGUYÊN (${crystalQty})!**`,
        color: '#f59e0b',
      });
    }

    // THÀNH CÔNG: Trừ LT + evo_crystal, nâng cấp is_evolved = true, tăng stats + +15% (+1800) Thiện Cảm & mở khóa Viền nếu đạt 10/10
    const baseMeta = PET_BY_TYPE[target.pet_type] || {
      pet_type: target.pet_type,
      base_atk: target.atk || 500,
      base_def: target.def || 500,
      base_spd: target.spd || 500,
    };
    const scaled = computeScaledPetBaseStats(baseMeta, lvl, star, true);
    let nextCrystal = crystalQty - crystalsReq;
    const prevAffPts = Number(target.affection_points || 0);
    const nextAffPts = Math.min(12000, prevAffPts + PET_BOND_EVOLUTION_BONUS_POINTS);
    const nextBondState = computeBondTierState(target.pet_type, nextAffPts, true);
    const bondPtsGained = Math.max(0, nextAffPts - prevAffPts);
    const bondFrameId = nextBondState.tier >= 10 ? getBondFrameIdForPet(target.pet_type) : null;
    const bondFrameMeta = bondFrameId ? V18_BOND_FRAME_BY_PET[target.pet_type] : null;
    let unlockedBondFrameNow = false;

    if (supabase) {
      const ltRes = await adjustUserLinhThachAtomic(cleanId, -ltTier.lt, { client: supabase });
      if (!ltRes.ok) {
        return withEvolutionBotGhostContract({
          success: false,
          status: 200,
          error: 'INSUFFICIENT_FUNDS',
          message: `Cần **${ltTier.lt.toLocaleString('vi-VN')}** ${em('su_linhthach')} **LT** cho gói **${ltTier.label}**!`,
        }, { defaultTitle: errTitle });
      }
      nextBal = Number(ltRes.newBalance ?? nextBal);

      const cryRes = await adjustInventoryQtyAtomic(cleanId, 'evo_crystal', 'consumable', -crystalsReq, null, { client: supabase });
      if (!cryRes.ok) {
        await adjustUserLinhThachAtomic(cleanId, ltTier.lt, { client: supabase }).catch(() => {});
        return withEvolutionBotGhostContract({
          success: false,
          status: 200,
          error: 'MISSING_EVO_CRYSTAL',
          message: `Cần **${crystalsReq} ${em('evo_crystal')} Hồng Mông Tiến Hóa Tinh** để tiến hóa!`,
        }, { defaultTitle: errTitle });
      }
      nextCrystal = Number(cryRes.newQty ?? nextCrystal);

      try {
        assertEvoDbOk(
          await supabase.from('user_pets').update({
            is_evolved: true,
            evolved_at: nowIso,
            pet_rarity: 'Tối Thượng Chân Thần',
            pet_name: evoDef.evolved_name,
            atk: scaled.atk,
            def: scaled.def,
            spd: scaled.spd,
            power_score: scaled.power_score,
            affection_points: nextAffPts,
            affection_tier: nextBondState.tier,
            ...(bondFrameId ? { bond_frame_unlocked: true } : {}),
          }).eq('pet_id', target.pet_id),
          'evolveUniquePet:user_pets',
        );
        if (bondFrameId) {
          unlockedBondFrameNow = true;
          assertEvoDbOk(
            await supabase.from('user_frames').upsert(
              { user_id: cleanId, frame_id: bondFrameId, purchased_at: nowIso },
              { onConflict: 'user_id,frame_id' },
            ),
            'evolveUniquePet:user_frames',
          );
        }
      } catch (err) {
        await Promise.all([
          adjustInventoryQtyAtomic(cleanId, 'evo_crystal', 'consumable', crystalsReq, null, { client: supabase }).catch(() => {}),
          adjustUserLinhThachAtomic(cleanId, ltTier.lt, { client: supabase }).catch(() => {}),
        ]);
        throw err;
      }
      invalidateInventoryCache(cleanId);
      invalidateUniqueItemCard(target.pet_type);
      invalidateUniquePetCard(target.pet_type);
    } else {
      user.linh_thach = nextBal;
      inv.evo_crystal = nextCrystal;
      target.is_evolved = true;
      target.evolved_at = nowIso;
      target.pet_rarity = 'Tối Thượng Chân Thần';
      target.pet_name = evoDef.evolved_name;
      target.atk = scaled.atk;
      target.def = scaled.def;
      target.spd = scaled.spd;
      target.power_score = scaled.power_score;
      target.affection_points = nextAffPts;
      target.affection_tier = nextBondState.tier;
      if (bondFrameId) {
        target.bond_frame_unlocked = true;
        user.owned_frames = Array.isArray(user.owned_frames) ? user.owned_frames : [];
        if (!user.owned_frames.includes(bondFrameId)) user.owned_frames.push(bondFrameId);
        unlockedBondFrameNow = true;
      }
    }
    if (target.is_active && supabase) {
      await onActivePetOrPowerChanged(cleanId, { now });
    }

    const evolvedImageUrl = appendUniqueCacheParams(
      `${PUBLIC_BASE_URL}/api/wiki/pet/${encodeURIComponent(target.pet_type)}.webp?form=evo`,
      { owner: { user_id: cleanId, is_evolved: true, is_hon_nguyen: Boolean(target.is_hon_nguyen) }, kind: 'pet', id: target.pet_type },
    );
    const successDescription = [
      `${petEmoji(target.pet_type, '', true)} **${evoDef.evolved_name}** chính thức bước vào cảnh giới **Tối Thượng Chân Thần**!`,
      `• **Giữ nguyên:** \`Lv.${lvl}\` • \`${star}★\` • Khắc Ấn \`${target.enchant_grade || 'D'}\``,
      `• **Chỉ số mới:** ATK **${scaled.atk.toLocaleString('vi-VN')}** • DEF **${scaled.def.toLocaleString('vi-VN')}** • SPD **${scaled.spd.toLocaleString('vi-VN')}** • Lực **${scaled.power_score.toLocaleString('vi-VN')}**`,
      `• **Mở khóa Skill Ultimate Tái Kích Hoạt:** **${evoDef.ultimate.name}** — *${evoDef.ultimate.desc}*`,
      `• ${em('bond_tier_high', em('su_sparkle'))} **Thiện Cảm Tiến Hóa:** **+${bondPtsGained.toLocaleString('vi-VN')} điểm** → **Bậc ${nextBondState.tier}/${nextBondState.maxTier} (${nextBondState.tierLabel})**`,
      unlockedBondFrameNow && bondFrameMeta
        ? `• ${em('bond_tier_max', em('su_sparkle'))} **Mở khóa Viền Độc Quyền:** **${bondFrameMeta.name}** *(+50% LT Điểm danh/Nghề & +50% EXP Chat/Voice)*!`
        : '',
    ].filter(Boolean).join('\n');

    return withEvolutionBotGhostContract({
      success: true,
      status: 200,
      evolved: true,
      pet_type: target.pet_type,
      evolved_name: evoDef.evolved_name,
      level: lvl,
      star,
      enchant_grade: target.enchant_grade || 'D',
      new_stats: { atk: scaled.atk, def: scaled.def, spd: scaled.spd, power_score: scaled.power_score },
      ultimate: evoDef.ultimate,
      lt_spent: ltTier.lt,
      linh_thach: nextBal,
      evo_crystal_remaining: nextCrystal,
      bond_points_gained: bondPtsGained,
      affection_points: nextAffPts,
      affection_tier: nextBondState.tier,
      bond_frame_unlocked: unlockedBondFrameNow ? bondFrameId : null,
      evolved_image_url: evolvedImageUrl,
      title: `${tierEmoji('evolved_supreme')} TIẾN HÓA CHÂN THẦN THÀNH CÔNG!!`,
      description: successDescription,
      message: successDescription,
      color: '#fb7185',
    }, { evolvedImageUrl });
  });
}

export async function craftEvoCrystal(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  const craftErrTitle = `${uiEm('ui_warn')} KHÔNG THỂ CHẾ TẠO TINH HÓA`;
  if (!cleanId) {
    return withEvolutionBotGhostContract({
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      message: 'ID người dùng không hợp lệ.',
    }, { defaultTitle: craftErrTitle });
  }

  const now = options.now instanceof Date ? options.now : new Date();
  const nowIso = now.toISOString();

  return withEvoLock(cleanId, async () => {
    const {
      user,
      pets,
      items,
      domains,
      inv,
      loadoutPetIds,
      loadoutEquipIds,
      loadoutDomainIds,
      teamTowerPetIds,
      teamTowerEquipIds,
      teamTowerDomainIds,
      lockedThuTrieuPetId,
      busyAssets,
    } = await loadEvolutionContext(cleanId, options);
    const reqRefRaw = options.targetPetId ? String(options.targetPetId).trim() : null;
    const rawQuery = options.targetAsset ?? options.targetPetType ?? '';
    const emojiNormalized = normalizeEmojiAwareQuery(rawQuery);
    const normQ = normSearchText(emojiNormalized || rawQuery);

    // Xây dựng danh sách ứng viên từ cả 3 kho: Pet, Pháp Bảo (Vũ Khí/Bảo Ngọc/Chiến Hồn), Vực/Thức/Cảnh
    let matched = null; // { kind: 'pet'|'item'|'domain', row, id, name, categoryLabel, subKind, icon }

    if (reqRefRaw) {
      if (reqRefRaw.startsWith('pet:')) {
        const pid = reqRefRaw.slice(4).replace(/^#/, '').trim();
        const r = pets.find((p) => String(p.pet_id) === pid);
        if (r) matched = { kind: 'pet', row: r, id: r.pet_type, name: r.pet_name || PET_BY_TYPE[r.pet_type]?.pet_name || r.pet_type, categoryLabel: 'Pet Thần Thoại', subKind: 'pet', icon: petEmoji(r.pet_type) };
      } else if (reqRefRaw.startsWith('item:')) {
        const iid = reqRefRaw.slice(5).replace(/^#/, '').trim();
        const r = items.find((it) => String(it.id ?? it.item_id) === iid || it.item_id === iid);
        const meta = r ? EQUIPMENT_BY_ID[r.item_id] : null;
        if (r) matched = { kind: 'item', row: r, id: r.item_id, name: meta?.item_name || r.item_id, categoryLabel: `${getItemSlotLabel(meta?.item_type || r.slot)} Thần Thoại`, subKind: meta?.item_type || r.slot || 'weapon', icon: itemEmoji(r.item_id) };
      } else if (reqRefRaw.startsWith('domain:')) {
        const did = reqRefRaw.slice(7).replace(/^#/, '').trim();
        const r = domains.find((d) => String(d.id ?? `${d.entity_kind}_${d.entity_id}`) === did || d.entity_id === did);
        const meta = r ? getDomainMetaByRow(r) : null;
        if (r) matched = { kind: 'domain', row: r, id: r.entity_id, name: meta?.name || r.entity_id, categoryLabel: `${getDomainKindLabel(r.entity_kind)} Thần Thoại`, subKind: r.entity_kind, icon: getAssetEmoji(r.entity_kind, r.entity_id) };
      } else {
        // Legacy raw targetPetId (with optional leading #)
        const cleanPid = reqRefRaw.replace(/^#/, '').trim();
        const r = pets.find((p) => String(p.pet_id) === cleanPid);
        if (r) matched = { kind: 'pet', row: r, id: r.pet_type, name: r.pet_name || PET_BY_TYPE[r.pet_type]?.pet_name || r.pet_type, categoryLabel: 'Pet Thần Thoại', subKind: 'pet', icon: petEmoji(r.pet_type) };
      }
    }

    const searchInput = String(rawQuery || reqRefRaw || '').trim();
    const { cleanId: searchCleanId, lower: searchLower, norm: searchNorm } = extractEvoQueryTokens(searchInput);

    if (!matched && searchCleanId) {
      const petMatches = collectOwnedPetMatches(pets, searchInput).matches;
      const itemMatches = collectOwnedWeaponMatches(items, searchInput).matches;
      const domMatches = domains.filter((d) => {
        if (d.id !== undefined && d.id !== null && String(d.id) === searchCleanId) return true;
        if (String(d.entity_id || '').toLowerCase() === searchLower) return true;
        const meta = getDomainMetaByRow(d);
        return searchNorm && (normSearchText(d.entity_id) === searchNorm || normSearchText(meta?.name) === searchNorm);
      });

      const isUnlockedPetCopy = (p) => {
        const qty = Math.max(1, Number(p.quantity || 1));
        if (qty > 1) return true;
        if (loadoutPetIds?.has(String(p.pet_id))) return false;
        if (teamTowerPetIds?.has(String(p.pet_id))) return false;
        if (busyAssets?.isExploring && busyAssets.busyPetId != null && String(p.pet_id) === String(busyAssets.busyPetId)) return false;
        if (lockedThuTrieuPetId !== null && String(p.pet_id) === String(lockedThuTrieuPetId)) return false;
        return true;
      };
      const isUnlockedItemCopy = (it) => {
        const qty = Math.max(1, Number(it.quantity || 1));
        if (qty > 1) return true;
        if (it.equipped_to_pet || it.slot) return false;
        if (loadoutEquipIds?.has(String(it.item_id))) return false;
        if (teamTowerEquipIds?.has(String(it.item_id))) return false;
        if (busyAssets?.isExploring && busyAssets.busyEquipIds?.has(it.item_id)) return false;
        return true;
      };
      const isUnlockedDomCopy = (d) => {
        const qty = Math.max(1, Number(d.quantity || 1));
        if (qty > 1) return true;
        if (d.is_equipped) return false;
        if (loadoutDomainIds?.has(String(d.entity_id))) return false;
        if (teamTowerDomainIds?.has(String(d.entity_id))) return false;
        if (busyAssets?.isExploring && busyAssets.busyDomainIds?.has(d.entity_id)) return false;
        return true;
      };

      const bestPet = petMatches.find((p) => isNormalMythicPet(p) && !p.is_active && p.status === 'ready' && isUnlockedPetCopy(p))
        || petMatches.find((p) => isNormalMythicPet(p) && !p.is_active && p.status === 'ready')
        || petMatches[0];
      const bestItem = itemMatches.find((it) => isNormalMythicItem(it) && isUnlockedItemCopy(it))
        || itemMatches.find((it) => isNormalMythicItem(it) && (!(it.equipped_to_pet || it.slot) || Number(it.quantity || 1) > 1))
        || itemMatches[0];
      const bestDom = domMatches.find((d) => isNormalMythicDomain(d) && isUnlockedDomCopy(d))
        || domMatches.find((d) => isNormalMythicDomain(d) && (!d.is_equipped || Number(d.quantity || 1) > 1))
        || domMatches[0];

      if (bestPet && isNormalMythicPet(bestPet)) {
        matched = { kind: 'pet', row: bestPet, id: bestPet.pet_type, name: bestPet.pet_name || PET_BY_TYPE[bestPet.pet_type]?.pet_name || bestPet.pet_type, categoryLabel: 'Pet Thần Thoại', subKind: 'pet', icon: petEmoji(bestPet.pet_type) };
      } else if (bestItem && isNormalMythicItem(bestItem)) {
        const meta = EQUIPMENT_BY_ID[bestItem.item_id];
        matched = { kind: 'item', row: bestItem, id: bestItem.item_id, name: meta?.item_name || bestItem.item_id, categoryLabel: `${getItemSlotLabel(meta?.item_type || bestItem.slot)} Thần Thoại`, subKind: meta?.item_type || bestItem.slot || 'weapon', icon: itemEmoji(bestItem.item_id) };
      } else if (bestDom && isNormalMythicDomain(bestDom)) {
        const meta = getDomainMetaByRow(bestDom);
        matched = { kind: 'domain', row: bestDom, id: bestDom.entity_id, name: meta?.name || bestDom.entity_id, categoryLabel: `${getDomainKindLabel(bestDom.entity_kind)} Thần Thoại`, subKind: bestDom.entity_kind, icon: getAssetEmoji(bestDom.entity_kind, bestDom.entity_id) };
      } else if (bestPet) {
        matched = { kind: 'pet', row: bestPet, id: bestPet.pet_type, name: bestPet.pet_name || bestPet.pet_type, categoryLabel: 'Pet', subKind: 'pet', icon: petEmoji(bestPet.pet_type) };
      } else if (bestItem) {
        const meta = EQUIPMENT_BY_ID[bestItem.item_id];
        matched = { kind: 'item', row: bestItem, id: bestItem.item_id, name: meta?.item_name || bestItem.item_id, categoryLabel: getItemSlotLabel(meta?.item_type || bestItem.slot), subKind: meta?.item_type || bestItem.slot || 'weapon', icon: itemEmoji(bestItem.item_id) };
      } else if (bestDom) {
        const meta = getDomainMetaByRow(bestDom);
        matched = { kind: 'domain', row: bestDom, id: bestDom.entity_id, name: meta?.name || bestDom.entity_id, categoryLabel: getDomainKindLabel(bestDom.entity_kind), subKind: bestDom.entity_kind, icon: getAssetEmoji(bestDom.entity_kind, bestDom.entity_id) };
      }
    }

    if (!matched) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'SACRIFICE_PET_NOT_FOUND',
        message: 'Không tìm thấy **Đồ Thần Thoại thường** *(Pet / Vũ Khí / Bảo Ngọc / Chiến Hồn / Linh Vực / Thần Thức / Thần Cảnh)* hợp lệ trong kho của bạn! Hãy nhập đúng mã ID hoặc tên món đồ ở tham số `linh_thu`.',
      }, { defaultTitle: craftErrTitle });
    }

    // Kiểm tra bảo vệ từng loại
    if (matched.kind === 'pet') {
      const target = matched.row;
      const meta = PET_BY_TYPE[target.pet_type];
      const isFuyumiPet = target.pet_type === 'cuu_vi_hong_ho' || Boolean(meta?.is_exclusive_fuyumi);
      if (isFuyumiPet || (cleanId === FUYUMI_USER_ID && target.pet_type === 'cuu_vi_hong_ho')) {
        return withEvolutionBotGhostContract({
          success: false,
          status: 200,
          error: 'PROTECTED_FUYUMI_PET',
          message: 'Không thể dùng Linh Thú độc quyền Tiểu thư làm nguyên liệu!',
        }, { defaultTitle: craftErrTitle });
      }
      const qty = Math.max(1, Number(target.quantity || 1));
      if (qty <= 1 && lockedThuTrieuPetId !== null && String(target.pet_id) === String(lockedThuTrieuPetId)) {
        return withEvolutionBotGhostContract({
          success: false,
          status: 200,
          error: 'PET_BUSY_THUTRIEU',
          message: `Linh Thú **${matched.name}** đang khóa trong phiên \`/thutrieu\`, không thể dùng làm nguyên liệu!`,
        }, { defaultTitle: craftErrTitle });
      }
      if (!isNormalMythicPet(target)) {
        return withEvolutionBotGhostContract({
          success: false,
          status: 200,
          error: 'INVALID_SACRIFICE_RARITY',
          message: 'Chỉ được dùng **Đồ Thần Thoại thường (KHÔNG Độc Nhất, chưa Tiến Hóa)** — gồm Pet, Pháp Bảo hoặc Linh Vực / Thần Thức / Thần Cảnh — để chế tạo Hồng Mông Tiến Hóa Tinh!',
        }, { defaultTitle: craftErrTitle });
      }
      if (target.is_active) {
        return withEvolutionBotGhostContract({
          success: false,
          status: 200,
          error: 'PET_IS_ACTIVE',
          message: `Không thể dùng **${matched.name}** khi đang đặt làm **Pet Chính**! Hãy đổi Pet Chính khác trước.`,
        }, { defaultTitle: craftErrTitle });
      }
      if (target.status === 'exploring' || target.status === 'injured' || (busyAssets?.isExploring && busyAssets.busyPetId != null && String(target.pet_id) === String(busyAssets.busyPetId) && qty <= 1)) {
        return withEvolutionBotGhostContract({
          success: false,
          status: 200,
          error: 'PET_BUSY',
          message: `Linh Thú **${matched.name}** đang bận Khám Phá / Bị Thương (\`${target.status}\`), không thể dùng làm nguyên liệu!`,
        }, { defaultTitle: craftErrTitle });
      }
      const totalOwnedRows = pets.filter((p) => Number(p.quantity || 1) >= 1).length;
      if (totalOwnedRows <= 1 && qty <= 1) {
        return withEvolutionBotGhostContract({
          success: false,
          status: 200,
          error: 'CANNOT_SACRIFICE_LAST_PET',
          message: 'Không thể tiêu hao con Linh Thú duy nhất còn lại trong kho!',
        }, { defaultTitle: craftErrTitle });
      }
      if (qty <= 1 && loadoutPetIds?.has(String(target.pet_id))) {
        return withEvolutionBotGhostContract({
          success: false,
          status: 200,
          error: 'PET_IN_LOADOUT',
          message: `Linh Thú **${matched.name}** đang nằm trong Bộ Đội Hình (\`/loadout\`)! Hãy tháo khỏi bộ trước khi dùng chế tạo.`,
        }, { defaultTitle: craftErrTitle });
      }
      if (qty <= 1 && teamTowerPetIds?.has(String(target.pet_id))) {
        return withEvolutionBotGhostContract({
          success: false,
          status: 200,
          error: 'PET_IN_TEAM_TOWER',
          message: `Linh Thú **${matched.name}** đang nằm trong đội hình **Tam Thú Thần Tháp** (\`/nhiemvu\`)! Hãy đổi đội hình tháp trước khi dùng chế tạo.`,
        }, { defaultTitle: craftErrTitle });
      }
      if (qty <= 1) {
        const staffCheck = await assertPetNotStaffBeforeDismantle(cleanId, target.pet_id);
        if (staffCheck.blocked) {
          return withEvolutionBotGhostContract({
            success: false,
            status: 200,
            error: 'PET_STAFF_PROTECTED',
            message: staffCheck.message,
          }, { defaultTitle: craftErrTitle });
        }
      }
    } else if (matched.kind === 'item') {
      const target = matched.row;
      const meta = EQUIPMENT_BY_ID[target.item_id];
      if (meta?.is_exclusive_fuyumi) {
        return withEvolutionBotGhostContract({
          success: false,
          status: 200,
          error: 'PROTECTED_FUYUMI_ASSET',
          message: 'Không thể dùng Pháp Bảo độc quyền Tiểu thư làm nguyên liệu!',
        }, { defaultTitle: craftErrTitle });
      }
      if (!isNormalMythicItem(target)) {
        return withEvolutionBotGhostContract({
          success: false,
          status: 200,
          error: 'INVALID_SACRIFICE_RARITY',
          message: 'Chỉ được dùng **Đồ Thần Thoại thường (KHÔNG Độc Nhất)** — gồm Pet, Pháp Bảo hoặc Linh Vực / Thần Thức / Thần Cảnh — để chế tạo Hồng Mông Tiến Hóa Tinh!',
        }, { defaultTitle: craftErrTitle });
      }
      const qty = Math.max(1, Number(target.quantity || 1));
      const isEq = Boolean(target.equipped_to_pet || target.slot);
      if (isEq && qty <= 1) {
        return withEvolutionBotGhostContract({
          success: false,
          status: 200,
          error: 'ITEM_EQUIPPED',
          message: `Pháp Bảo **${matched.name}** hiện đang được trang bị! Hãy tháo ra bằng \`/unequip loai:item ma_id:${target.item_id}\` trước khi dùng chế tạo.`,
        }, { defaultTitle: craftErrTitle });
      }
      if (busyAssets?.isExploring && busyAssets.busyEquipIds?.has(target.item_id) && qty <= 1) {
        return withEvolutionBotGhostContract({
          success: false,
          status: 200,
          error: 'ITEM_BUSY',
          message: `Pháp Bảo **${matched.name}** đang khóa trong chuyến Khám Phá (\`/explorer\`), không thể dùng lúc này!`,
        }, { defaultTitle: craftErrTitle });
      }
      if (loadoutEquipIds?.has(String(target.item_id)) && qty <= 1) {
        return withEvolutionBotGhostContract({
          success: false,
          status: 200,
          error: 'ITEM_IN_LOADOUT',
          message: `Pháp Bảo **${matched.name}** đang nằm trong Bộ Đội Hình (\`/loadout\`)! Hãy tháo khỏi bộ trước khi dùng chế tạo.`,
        }, { defaultTitle: craftErrTitle });
      }
      if (teamTowerEquipIds?.has(String(target.item_id)) && qty <= 1) {
        return withEvolutionBotGhostContract({
          success: false,
          status: 200,
          error: 'ITEM_IN_TEAM_TOWER',
          message: `Pháp Bảo **${matched.name}** đang nằm trong đội hình **Tam Thú Thần Tháp** (\`/nhiemvu\`)! Hãy tháo khỏi đội hình tháp trước khi dùng chế tạo.`,
        }, { defaultTitle: craftErrTitle });
      }
    } else if (matched.kind === 'domain') {
      const target = matched.row;
      const meta = getDomainMetaByRow(target);
      if (meta?.is_exclusive_fuyumi) {
        return withEvolutionBotGhostContract({
          success: false,
          status: 200,
          error: 'PROTECTED_FUYUMI_ASSET',
          message: 'Không thể dùng bảo vật Độc Tôn làm nguyên liệu!',
        }, { defaultTitle: craftErrTitle });
      }
      if (!isNormalMythicDomain(target)) {
        return withEvolutionBotGhostContract({
          success: false,
          status: 200,
          error: 'INVALID_SACRIFICE_RARITY',
          message: 'Chỉ được dùng **Đồ Thần Thoại thường (KHÔNG Độc Nhất)** — gồm Pet, Pháp Bảo hoặc Linh Vực / Thần Thức / Thần Cảnh — để chế tạo Hồng Mông Tiến Hóa Tinh!',
        }, { defaultTitle: craftErrTitle });
      }
      const qty = Math.max(1, Number(target.quantity || 1));
      if (target.is_equipped && qty <= 1) {
        return withEvolutionBotGhostContract({
          success: false,
          status: 200,
          error: 'DOMAIN_EQUIPPED',
          message: `**${matched.name}** hiện đang được trang bị ở \`/linhvuc\`! Hãy tháo ra trước khi dùng chế tạo.`,
        }, { defaultTitle: craftErrTitle });
      }
      if (busyAssets?.isExploring && busyAssets.busyDomainIds?.has(target.entity_id) && qty <= 1) {
        return withEvolutionBotGhostContract({
          success: false,
          status: 200,
          error: 'DOMAIN_BUSY',
          message: `**${matched.name}** đang khóa trong chuyến Khám Phá (\`/explorer\`), không thể dùng lúc này!`,
        }, { defaultTitle: craftErrTitle });
      }
      if (loadoutDomainIds?.has(String(target.entity_id)) && qty <= 1) {
        return withEvolutionBotGhostContract({
          success: false,
          status: 200,
          error: 'DOMAIN_IN_LOADOUT',
          message: `**${matched.name}** đang nằm trong Bộ Đội Hình (\`/loadout\`)! Hãy tháo khỏi bộ trước khi dùng chế tạo.`,
        }, { defaultTitle: craftErrTitle });
      }
      if (teamTowerDomainIds?.has(String(target.entity_id)) && qty <= 1) {
        return withEvolutionBotGhostContract({
          success: false,
          status: 200,
          error: 'DOMAIN_IN_TEAM_TOWER',
          message: `**${matched.name}** đang nằm trong đội hình **Tam Thú Thần Tháp** (\`/nhiemvu\`)! Hãy tháo khỏi đội hình tháp trước khi dùng chế tạo.`,
        }, { defaultTitle: craftErrTitle });
      }
    }

    const evoCfg = getRuntimeConfig('evolution');
    const craftShards = Number(evoCfg.craftShardCost ?? CRAFT_EVO_CRYSTAL_SHARDS);
    const craftLt = Number(evoCfg.craftLtCost ?? CRAFT_EVO_CRYSTAL_LT);
    const shardQty = Number(inv.chaos_essence_shard || 0);
    if (shardQty < craftShards) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'INSUFFICIENT_CHAOS_SHARDS',
        message: `Cần **${craftShards} ${em('chaos_essence_shard')} Mảnh Tinh Hoa Hỗn Độn** *(hiện có: **${shardQty}**)*!`,
      }, { defaultTitle: craftErrTitle });
    }
    const bal = Number(user.linh_thach || 0);
    if (bal < craftLt) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'INSUFFICIENT_FUNDS',
        message: `Cần **${craftLt.toLocaleString('vi-VN')}** ${em('su_linhthach')} **LT** *(hiện có: ${bal.toLocaleString('vi-VN')} LT)*!`,
      }, { defaultTitle: craftErrTitle });
    }

    const targetRow = matched.row;
    const prevQty = Math.max(1, Number(targetRow.quantity || 1));
    const prevNonGachaQty = Math.max(0, Number(targetRow.non_gacha_qty || 0));
    const clampNonGachaPatch = prevNonGachaQty > (prevQty - 1)
      ? { non_gacha_qty: Math.max(0, prevQty - 1) }
      : {};
    const restoreNonGachaPatch = prevNonGachaQty > (prevQty - 1)
      ? { non_gacha_qty: prevNonGachaQty }
      : {};
    const encodedTargetId = matched.kind === 'pet'
      ? `pet:${targetRow.pet_id}`
      : matched.kind === 'item'
        ? `item:${targetRow.id ?? targetRow.item_id}`
        : `domain:${targetRow.id ?? targetRow.entity_id}`;
    const detailSub = matched.kind === 'pet'
      ? `Lv.${targetRow.level || 1} • ${targetRow.star || 1}★ • đang có SL ${prevQty}`
      : `${matched.categoryLabel}${targetRow.enchant_grade ? ` • Ấn ${targetRow.enchant_grade}` : ''} • đang có SL ${prevQty}`;

    // Xác nhận 2 lớp
    if (options.confirmed !== true) {
      const previewMsg = [
        `Thao tác này sẽ **TIÊU HAO VĨNH VIỄN** các nguyên liệu sau:`,
        `• **1×** ${matched.icon} **${matched.name}** *(${detailSub})*`,
        `• **${craftShards}×** ${em('chaos_essence_shard')} **Mảnh Tinh Hoa Hỗn Độn**`,
        `• **${craftLt.toLocaleString('vi-VN')}** ${em('su_linhthach')} **Linh Thạch**`,
        '',
        `→ Thu về: **+1 ${em('evo_crystal')} Hồng Mông Tiến Hóa Tinh**. Bấm **Xác Nhận Chế Tạo** để hoàn tất!`,
      ].join('\n');
      return withEvolutionBotGhostContract({
        success: true,
        status: 200,
        requires_confirmation: true,
        target_pet_id: encodedTargetId,
        target_kind: matched.kind,
        target_id: matched.id,
        pet_id: matched.kind === 'pet' ? String(targetRow.pet_id) : encodedTargetId,
        pet_type: matched.id,
        pet_name: matched.name,
        title: `${uiEm('ui_warn')} XÁC NHẬN CHẾ TẠO HỒNG MÔNG TIẾN HÓA TINH`,
        description: previewMsg,
        message: previewMsg,
        color: '#f59e0b',
      });
    }

    const sacrificedPetWalletRefund = (matched.kind === 'pet' && prevQty <= 1)
      ? Math.max(0, Math.floor(Number(targetRow.wallet_lt || 0)))
      : 0;
    let nextBal = bal - craftLt + sacrificedPetWalletRefund;
    let nextShards = shardQty - craftShards;
    let nextCrystals = Number(inv.evo_crystal || 0) + 1;

    if (supabase) {
      const ltDedRes = await adjustUserLinhThachAtomic(cleanId, -craftLt, { client: supabase });
      if (!ltDedRes.ok) {
        return withEvolutionBotGhostContract({
          success: false,
          status: 200,
          error: 'INSUFFICIENT_FUNDS',
          message: `Cần **${craftLt.toLocaleString('vi-VN')}** ${em('su_linhthach')} **LT**!`,
        }, { defaultTitle: craftErrTitle });
      }
      nextBal = Number(ltDedRes.newBalance ?? (bal - craftLt));

      const shardRes = await adjustInventoryQtyAtomic(cleanId, 'chaos_essence_shard', 'consumable', -craftShards, null, { client: supabase });
      if (!shardRes.ok) {
        await adjustUserLinhThachAtomic(cleanId, craftLt, { client: supabase }).catch(() => {});
        return withEvolutionBotGhostContract({
          success: false,
          status: 200,
          error: 'INSUFFICIENT_CHAOS_SHARDS',
          message: `Cần **${craftShards} ${em('chaos_essence_shard')} Mảnh Tinh Hoa Hỗn Độn**!`,
        }, { defaultTitle: craftErrTitle });
      }
      nextShards = Number(shardRes.newQty ?? nextShards);

      const restoreConsumedSacrifice = async () => {
        try {
          if (matched.kind === 'pet') {
            if (prevQty > 1) {
              await supabase.from('user_pets').update({ quantity: prevQty, ...restoreNonGachaPatch }).eq('pet_id', targetRow.pet_id);
            } else {
              const { pet_id: _pid, ...petCopy } = targetRow;
              await supabase.from('user_pets').insert(petCopy);
            }
          } else if (matched.kind === 'item') {
            if (prevQty > 1) {
              await supabase.from('user_pet_items').update({ quantity: prevQty, ...restoreNonGachaPatch }).eq('id', targetRow.id);
            } else {
              const { id: _id, ...itemCopy } = targetRow;
              await supabase.from('user_pet_items').insert(itemCopy);
            }
          } else if (matched.kind === 'domain') {
            if (prevQty > 1) {
              await supabase.from('user_domains').update({ quantity: prevQty, ...restoreNonGachaPatch, updated_at: nowIso }).eq('id', targetRow.id);
            } else {
              const { id: _id, ...domCopy } = targetRow;
              await supabase.from('user_domains').insert(domCopy);
            }
          }
        } catch {
          // best-effort rollback
        }
      };

      let sacrificeConsumed = false;
      try {
        if (matched.kind === 'pet') {
          if (prevQty > 1) {
            assertEvoDbOk(
              await supabase.from('user_pets').update({ quantity: prevQty - 1, ...clampNonGachaPatch }).eq('pet_id', targetRow.pet_id),
              'craftEvoCrystal:pet:update',
            );
            sacrificeConsumed = true;
          } else {
            assertEvoDbOk(
              await supabase.from('user_pets').delete().eq('pet_id', targetRow.pet_id),
              'craftEvoCrystal:pet:delete',
            );
            sacrificeConsumed = true;
            assertEvoDbOk(
              await supabase
                .from('user_loadouts')
                .update({ pet_id: null, pet_type: null, updated_at: nowIso })
                .eq('user_id', cleanId)
                .eq('pet_id', String(targetRow.pet_id)),
              'craftEvoCrystal:pet:loadout',
            );
          }
        } else if (matched.kind === 'item') {
          if (prevQty > 1) {
            assertEvoDbOk(
              await supabase.from('user_pet_items').update({ quantity: prevQty - 1, ...clampNonGachaPatch }).eq('id', targetRow.id),
              'craftEvoCrystal:item:update',
            );
            sacrificeConsumed = true;
          } else {
            assertEvoDbOk(
              await supabase.from('user_pet_items').delete().eq('id', targetRow.id),
              'craftEvoCrystal:item:delete',
            );
            sacrificeConsumed = true;
            const slotCol = matched.subKind === 'gem' ? 'gem_id' : matched.subKind === 'soul' ? 'soul_id' : 'weapon_id';
            assertEvoDbOk(
              await supabase
                .from('user_loadouts')
                .update({ [slotCol]: null, updated_at: nowIso })
                .eq('user_id', cleanId)
                .eq(slotCol, matched.id),
              'craftEvoCrystal:item:loadout',
            );
          }
        } else if (matched.kind === 'domain') {
          if (prevQty > 1) {
            assertEvoDbOk(
              await supabase.from('user_domains').update({ quantity: prevQty - 1, ...clampNonGachaPatch, updated_at: nowIso }).eq('id', targetRow.id),
              'craftEvoCrystal:domain:update',
            );
            sacrificeConsumed = true;
          } else {
            assertEvoDbOk(
              await supabase.from('user_domains').delete().eq('id', targetRow.id),
              'craftEvoCrystal:domain:delete',
            );
            sacrificeConsumed = true;
            const domCol = matched.subKind === 'sense' ? 'sense_id' : matched.subKind === 'realm' ? 'realm_id' : 'domain_id';
            assertEvoDbOk(
              await supabase
                .from('user_loadouts')
                .update({ [domCol]: null, updated_at: nowIso })
                .eq('user_id', cleanId)
                .eq(domCol, matched.id),
              'craftEvoCrystal:domain:loadout',
            );
          }
        }
      } catch (err) {
        await Promise.all([
          sacrificeConsumed ? restoreConsumedSacrifice() : Promise.resolve(),
          adjustInventoryQtyAtomic(cleanId, 'chaos_essence_shard', 'consumable', craftShards, null, { client: supabase }).catch(() => {}),
          adjustUserLinhThachAtomic(cleanId, craftLt, { client: supabase }).catch(() => {}),
        ]);
        throw err;
      }

      let walletRefundApplied = 0;
      if (sacrificedPetWalletRefund > 0) {
        const refRes = await adjustUserLinhThachAtomic(cleanId, sacrificedPetWalletRefund, { client: supabase });
        if (!refRes.ok) {
          await Promise.all([
            restoreConsumedSacrifice(),
            adjustInventoryQtyAtomic(cleanId, 'chaos_essence_shard', 'consumable', craftShards, null, { client: supabase }).catch(() => {}),
            adjustUserLinhThachAtomic(cleanId, craftLt, { client: supabase }).catch(() => {}),
          ]);
          throw new Error(`[EvolutionService:craftEvoCrystal:pet_wallet_refund] ${refRes.error || 'WALLET_REFUND_FAILED'}`);
        }
        walletRefundApplied = sacrificedPetWalletRefund;
        if (refRes.newBalance !== null) nextBal = Number(refRes.newBalance);
      }

      const crRes = await adjustInventoryQtyAtomic(cleanId, 'evo_crystal', 'consumable', 1, null, { client: supabase });
      if (!crRes.ok) {
        const netLtRollback = craftLt - walletRefundApplied;
        await Promise.all([
          restoreConsumedSacrifice(),
          adjustInventoryQtyAtomic(cleanId, 'chaos_essence_shard', 'consumable', craftShards, null, { client: supabase }).catch(() => {}),
          netLtRollback !== 0
            ? adjustUserLinhThachAtomic(cleanId, netLtRollback, { client: supabase }).catch(() => {})
            : Promise.resolve(),
        ]);
        throw new Error(`[EvolutionService:craftEvoCrystal:evo_crystal] ${crRes.error || 'GRANT_FAILED'}`);
      }
      nextCrystals = Number(crRes.newQty ?? nextCrystals);
      invalidateInventoryCache(cleanId);
    } else {
      user.linh_thach = nextBal;
      inv.chaos_essence_shard = nextShards;
      inv.evo_crystal = nextCrystals;
      if (matched.kind === 'pet') {
        if (prevQty > 1) {
          targetRow.quantity = prevQty - 1;
          if (prevNonGachaQty > (prevQty - 1)) targetRow.non_gacha_qty = Math.max(0, prevQty - 1);
        } else {
          const list = memEvoStore.pets.get(cleanId) || [];
          memEvoStore.pets.set(cleanId, list.filter((p) => String(p.pet_id) !== String(targetRow.pet_id)));
          for (const lo of memEvoStore.loadouts.get(cleanId) || []) {
            if (String(lo.pet_id) === String(targetRow.pet_id)) {
              lo.pet_id = null;
              lo.pet_type = null;
            }
          }
        }
      } else if (matched.kind === 'item') {
        if (prevQty > 1) {
          targetRow.quantity = prevQty - 1;
          if (prevNonGachaQty > (prevQty - 1)) targetRow.non_gacha_qty = Math.max(0, prevQty - 1);
        } else {
          const list = memEvoStore.items.get(cleanId) || [];
          memEvoStore.items.set(cleanId, list.filter((it) => String(it.id ?? it.item_id) !== String(targetRow.id ?? targetRow.item_id)));
          const slotCol = matched.subKind === 'gem' ? 'gem_id' : matched.subKind === 'soul' ? 'soul_id' : 'weapon_id';
          for (const lo of memEvoStore.loadouts.get(cleanId) || []) {
            if (lo[slotCol] === matched.id) lo[slotCol] = null;
          }
        }
      } else if (matched.kind === 'domain') {
        if (prevQty > 1) {
          targetRow.quantity = prevQty - 1;
          if (prevNonGachaQty > (prevQty - 1)) targetRow.non_gacha_qty = Math.max(0, prevQty - 1);
        } else {
          const list = memEvoStore.domains.get(cleanId) || [];
          memEvoStore.domains.set(cleanId, list.filter((d) => String(d.id ?? d.entity_id) !== String(targetRow.id ?? targetRow.entity_id)));
          const domCol = matched.subKind === 'sense' ? 'sense_id' : matched.subKind === 'realm' ? 'realm_id' : 'domain_id';
          for (const lo of memEvoStore.loadouts.get(cleanId) || []) {
            if (lo[domCol] === matched.id) lo[domCol] = null;
          }
        }
      }
    }

    const successMsg = [
      `Đã dung hợp thành công **1 ${em('evo_crystal')} Hồng Mông Tiến Hóa Tinh**!`,
      `• **Đã tiêu hao:** \`${craftShards}\` Mảnh Hỗn Độn + ${matched.icon} **${matched.name}** *(${matched.categoryLabel})* + \`${craftLt.toLocaleString('vi-VN')} LT\``,
      `• **Hiện có:** ${em('evo_crystal')} \`${nextCrystals}\` • ${em('chaos_essence_shard')} \`${nextShards}\` • **${nextBal.toLocaleString('vi-VN')} LT**`,
    ].join('\n');

    return withEvolutionBotGhostContract({
      success: true,
      status: 200,
      crafted: 1,
      evo_crystal: nextCrystals,
      chaos_essence_shard: nextShards,
      linh_thach: nextBal,
      consumed_asset: { kind: matched.kind, sub_kind: matched.subKind, id: matched.id, name: matched.name },
      consumed_pet: { pet_id: encodedTargetId, pet_type: matched.id, pet_name: matched.name },
      title: `${em('evo_crystal')} CHẾ TẠO HỒNG MÔNG TIẾN HÓA TINH THÀNH CÔNG!`,
      description: successMsg,
      message: successMsg,
      color: '#10b981',
    });
  });
}

async function consumeInventoryQty(cleanId, inv, itemId, amount, nowIso) {
  if (supabase) {
    const res = await adjustInventoryQtyAtomic(cleanId, itemId, 'consumable', -amount, null, { client: supabase });
    if (!res.ok) {
      throw new Error(`[EvolutionService:consumeInventoryQty:${itemId}] ${res.error || 'INSUFFICIENT_QTY'}`);
    }
    inv[itemId] = res.newQty;
    return res.newQty;
  }
  const nextQty = Math.max(0, Number(inv[itemId] || 0) - amount);
  inv[itemId] = nextQty;
  return nextQty;
}

async function addInventoryQty(cleanId, inv, itemId, amount, nowIso) {
  if (supabase) {
    const res = await adjustInventoryQtyAtomic(cleanId, itemId, 'consumable', amount, null, { client: supabase });
    if (!res.ok) {
      throw new Error(`[EvolutionService:addInventoryQty:${itemId}] ${res.error || 'ADD_FAILED'}`);
    }
    inv[itemId] = res.newQty;
    return res.newQty;
  }
  const nextQty = Number(inv[itemId] || 0) + amount;
  inv[itemId] = nextQty;
  return nextQty;
}

function findSpareMythicEquipSacrifice(items, busyAssets, {
  itemType = 'weapon',
  excludeRowId = null,
  excludeItemId = null,
  requestedId = null,
  loadoutWeaponIds = null,
  teamTowerWeaponIds = null,
  loadoutEquipIds = null,
  teamTowerEquipIds = null,
} = {}) {
  const targetType = String(itemType || 'weapon').toLowerCase();
  const lockedLoadoutIds = targetType === 'weapon' ? (loadoutWeaponIds || loadoutEquipIds) : loadoutEquipIds;
  const lockedTowerIds = targetType === 'weapon' ? (teamTowerWeaponIds || teamTowerEquipIds) : teamTowerEquipIds;
  const candidates = (items || []).filter((it) => {
    const meta = EQUIPMENT_BY_ID[it.item_id];
    if (!meta || meta.item_type !== targetType) return false;
    if (meta.rarity_key !== 'mythic') return false;
    if (it.is_unique || meta.is_unique || meta.is_exclusive_fuyumi || it.is_signature || meta.is_signature || MYTHIC_UNIQUE_ITEM_IDS.has(it.item_id)) return false;
    if (it.is_locked || it.locked) return false;
    const qty = Math.max(1, Number(it.quantity || 1));
    const sameRow = excludeRowId !== null && String(it.id ?? it.item_id) === String(excludeRowId);
    if (sameRow && qty <= 1) return false;
    if (excludeItemId && it.item_id === excludeItemId && !it.id && qty <= 1) return false;
    const isEquipped = Boolean(it.equipped_to_pet || it.slot);
    if (isEquipped && qty <= 1) return false;
    if (lockedLoadoutIds?.has(String(it.item_id)) && qty <= 1) return false;
    if (lockedTowerIds?.has(String(it.item_id)) && qty <= 1) return false;
    if (busyAssets?.isExploring && busyAssets.busyEquipIds?.has(it.item_id) && qty <= 1) return false;
    return true;
  });

  if (requestedId) {
    return resolveOwnedWeaponQuery(candidates, requestedId, {
      preferFn: (it) => !(it.equipped_to_pet || it.slot) && (excludeRowId === null || String(it.id ?? it.item_id) !== String(excludeRowId)),
    });
  }
  return candidates.find((it) => !(it.equipped_to_pet || it.slot) && (excludeRowId === null || String(it.id ?? it.item_id) !== String(excludeRowId))) || candidates[0] || null;
}

function findSpareMythicWeaponSacrifice(items, busyAssets, opts = {}) {
  return findSpareMythicEquipSacrifice(items, busyAssets, { ...opts, itemType: 'weapon' });
}

async function consumeOneItemRow(cleanId, targetRow, nowIso) {
  const prevQty = Math.max(1, Number(targetRow.quantity || 1));
  const prevNonGachaQty = Math.max(0, Number(targetRow.non_gacha_qty || 0));
  const clampNonGachaPatch = prevNonGachaQty > (prevQty - 1)
    ? { non_gacha_qty: Math.max(0, prevQty - 1) }
    : {};
  const itemType = EQUIPMENT_BY_ID[targetRow.item_id]?.item_type || 'weapon';
  const loadoutCol = itemType === 'gem' ? 'gem_id' : itemType === 'soul' ? 'soul_id' : 'weapon_id';
  if (supabase) {
    if (prevQty > 1) {
      assertEvoDbOk(
        await supabase.from('user_pet_items').update({ quantity: prevQty - 1, ...clampNonGachaPatch }).eq('id', targetRow.id),
        'consumeOneItemRow:update',
      );
    } else {
      assertEvoDbOk(
        await supabase.from('user_pet_items').delete().eq('id', targetRow.id),
        'consumeOneItemRow:delete',
      );
      assertEvoDbOk(
        await supabase
          .from('user_loadouts')
          .update({ [loadoutCol]: null, updated_at: nowIso })
          .eq('user_id', cleanId)
          .eq(loadoutCol, targetRow.item_id),
        'consumeOneItemRow:loadoutClear',
      );
    }
  } else if (prevQty > 1) {
    targetRow.quantity = prevQty - 1;
    if (prevNonGachaQty > (prevQty - 1)) targetRow.non_gacha_qty = Math.max(0, prevQty - 1);
  } else {
    const list = memEvoStore.items.get(cleanId) || [];
    memEvoStore.items.set(
      cleanId,
      list.filter((it) => String(it.id ?? it.item_id) !== String(targetRow.id ?? targetRow.item_id)),
    );
    for (const lo of memEvoStore.loadouts.get(cleanId) || []) {
      if (lo[loadoutCol] === targetRow.item_id) lo[loadoutCol] = null;
    }
  }
}

export async function craftChanThanBinhTinh(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  const errTitle = `${uiEm('ui_warn')} KHÔNG THỂ CHẾ TẠO CHÂN THẦN BINH TINH`;
  if (!cleanId) {
    return withEvolutionBotGhostContract({
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      message: 'ID người dùng không hợp lệ.',
    }, { defaultTitle: errTitle });
  }

  const now = options.now instanceof Date ? options.now : new Date();
  const nowIso = now.toISOString();

  return withEvoLock(cleanId, async () => {
    const { user, items, inv, loadoutWeaponIds, teamTowerWeaponIds, busyAssets } = await loadEvolutionContext(cleanId, options);
    const manhQty = Number(inv.chan_than_binh_manh || 0);
    if (manhQty < CRAFT_BINH_TINH_SHARDS) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'MISSING_BINH_MANH',
        message: `Cần **${CRAFT_BINH_TINH_SHARDS} ${em('chan_than_binh_manh')} Mảnh Chân Thần Binh Tinh** *(Hiện có: \`${manhQty}/${CRAFT_BINH_TINH_SHARDS}\`)*!`,
      }, { defaultTitle: errTitle });
    }

    const rawSac = String(options.sacrificeItemId ?? options.targetAsset ?? '').trim();
    const reqSacrifice = rawSac || null;
    const sacrifice = findSpareMythicWeaponSacrifice(items, busyAssets, { requestedId: reqSacrifice, loadoutWeaponIds, teamTowerWeaponIds });
    if (!sacrifice) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'MISSING_SACRIFICE_WEAPON',
        message: 'Cần **1 Pháp Bảo Vũ Khí Thần Thoại thường (chưa trang bị)** làm phôi hiến tế để rèn Chân Thần Binh Tinh!',
      }, { defaultTitle: errTitle });
    }

    const bal = Number(user?.linh_thach || 0);
    if (bal < CRAFT_BINH_TINH_LT) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'INSUFFICIENT_FUNDS',
        message: `Cần **${CRAFT_BINH_TINH_LT.toLocaleString('vi-VN')}** ${em('su_linhthach')} **LT** *(Hiện có: \`${bal.toLocaleString('vi-VN')} LT\`)*!`,
      }, { defaultTitle: errTitle });
    }

    let nextBal = bal - CRAFT_BINH_TINH_LT;
    let nextManh;
    let nextBinhTinh;
    if (supabase) {
      const ltRes = await adjustUserLinhThachAtomic(cleanId, -CRAFT_BINH_TINH_LT, { client: supabase });
      if (!ltRes.ok) {
        return withEvolutionBotGhostContract({
          success: false,
          status: 200,
          error: 'INSUFFICIENT_FUNDS',
          message: `Cần **${CRAFT_BINH_TINH_LT.toLocaleString('vi-VN')}** ${em('su_linhthach')} **LT**!`,
        }, { defaultTitle: errTitle });
      }
      nextBal = Number(ltRes.newBalance ?? nextBal);
      try {
        nextManh = await consumeInventoryQty(cleanId, inv, 'chan_than_binh_manh', CRAFT_BINH_TINH_SHARDS, nowIso);
      } catch (err) {
        await adjustUserLinhThachAtomic(cleanId, CRAFT_BINH_TINH_LT, { client: supabase }).catch(() => {});
        throw err;
      }
      try {
        await consumeOneItemRow(cleanId, sacrifice, nowIso);
      } catch (err) {
        await Promise.all([
          adjustInventoryQtyAtomic(cleanId, 'chan_than_binh_manh', 'consumable', CRAFT_BINH_TINH_SHARDS, null, { client: supabase }).catch(() => {}),
          adjustUserLinhThachAtomic(cleanId, CRAFT_BINH_TINH_LT, { client: supabase }).catch(() => {}),
        ]);
        throw err;
      }
      try {
        nextBinhTinh = await addInventoryQty(cleanId, inv, 'chan_than_binh_tinh', 1, nowIso);
      } catch (err) {
        const sacPrevQty = Math.max(1, Number(sacrifice.quantity || 1));
        const sacPrevNonGachaQty = Math.max(0, Number(sacrifice.non_gacha_qty || 0));
        if (sacPrevQty > 1) {
          const restorePatch = {
            quantity: sacPrevQty,
            ...(sacPrevNonGachaQty > (sacPrevQty - 1) ? { non_gacha_qty: sacPrevNonGachaQty } : {}),
          };
          try { await supabase.from('user_pet_items').update(restorePatch).eq('id', sacrifice.id); } catch {}
        } else {
          const { id: _id, ...sacCopy } = sacrifice;
          try { await supabase.from('user_pet_items').insert(sacCopy); } catch {}
        }
        await Promise.all([
          adjustInventoryQtyAtomic(cleanId, 'chan_than_binh_manh', 'consumable', CRAFT_BINH_TINH_SHARDS, null, { client: supabase }).catch(() => {}),
          adjustUserLinhThachAtomic(cleanId, CRAFT_BINH_TINH_LT, { client: supabase }).catch(() => {}),
        ]);
        throw err;
      }
      invalidateInventoryCache(cleanId);
    } else {
      nextManh = await consumeInventoryQty(cleanId, inv, 'chan_than_binh_manh', CRAFT_BINH_TINH_SHARDS, nowIso);
      await consumeOneItemRow(cleanId, sacrifice, nowIso);
      nextBinhTinh = await addInventoryQty(cleanId, inv, 'chan_than_binh_tinh', 1, nowIso);
      user.linh_thach = nextBal;
    }

    const sacMeta = EQUIPMENT_BY_ID[sacrifice.item_id] || {};
    const msg = [
      `Đã rèn thành công **1 ${em('chan_than_binh_tinh')} Chân Thần Binh Tinh**!`,
      `• **Tiêu hao:** \`${CRAFT_BINH_TINH_SHARDS}\` Mảnh Chân Thần Binh Tinh + ${itemEmoji(sacrifice.item_id)} **${sacMeta.item_name || sacrifice.item_id}** + \`${CRAFT_BINH_TINH_LT.toLocaleString('vi-VN')} LT\``,
      `• **Hiện có:** ${em('chan_than_binh_tinh')} \`${nextBinhTinh}\` • ${em('chan_than_binh_manh')} \`${nextManh}\` • **${nextBal.toLocaleString('vi-VN')} LT**`,
    ].join('\n');

    return withEvolutionBotGhostContract({
      success: true,
      status: 200,
      crafted: 1,
      chan_than_binh_tinh: nextBinhTinh,
      chan_than_binh_manh: nextManh,
      linh_thach: nextBal,
      consumed_weapon: { item_id: sacrifice.item_id, item_name: sacMeta.item_name || sacrifice.item_id },
      title: `${em('chan_than_binh_tinh')} CHẾ TẠO CHÂN THẦN BINH TINH THÀNH CÔNG!`,
      description: msg,
      message: msg,
      color: '#10b981',
    });
  });
}

export async function evolveWeapon(userId, itemIdOrOpts, maybeOpts = {}) {
  const isObjArg = itemIdOrOpts && typeof itemIdOrOpts === 'object';
  const options = isObjArg ? itemIdOrOpts : { ...(maybeOpts || {}), itemId: itemIdOrOpts };
  const cleanId = sanitizeUserId(userId);
  const errTitle = `${uiEm('ui_warn')} KHÔNG THỂ TIẾN HÓA PHÁP BẢO`;
  if (!cleanId) {
    return withEvolutionBotGhostContract({
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      message: 'ID người dùng không hợp lệ.',
    }, { defaultTitle: errTitle });
  }

  const now = options.now instanceof Date ? options.now : new Date();
  const nowIso = now.toISOString();

  return withEvoLock(cleanId, async () => {
    const { user, items, inv, loadoutWeaponIds, loadoutEquipIds, teamTowerWeaponIds, teamTowerEquipIds, busyAssets } = await loadEvolutionContext(cleanId, options);
    const target = resolveOwnedWeaponQuery(
      items,
      [options.itemId, options.item_id, options.weaponId, options.weapon_id, options.gemId, options.gem_id, options.soulId, options.soul_id, options.weaponRef, options.weapon_ref],
      {
        preferFn: (it) => Boolean(ALL_EQUIP_EVOLUTIONS[it.item_id] && !it.is_evolved),
        fallbackFn: (list) => list.find((it) => ALL_EQUIP_EVOLUTIONS[it.item_id] && !it.is_evolved) || null,
      },
    );
    if (!target) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'WEAPON_NOT_FOUND',
        message: 'Không tìm thấy Pháp Bảo Độc Nhất cần tiến hóa trong kho của bạn.',
      }, { defaultTitle: errTitle });
    }

    const catMeta = EQUIPMENT_BY_ID[target.item_id];
    const evoDef = ALL_EQUIP_EVOLUTIONS[target.item_id];
    if (!catMeta || catMeta.is_signature || target.is_signature || !catMeta.is_unique || !evoDef) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'WEAPON_NOT_EVOLVABLE',
        message: `${itemEmoji(target.item_id)} **${catMeta?.item_name || target.item_id}** không nằm trong ${Object.keys(ALL_EQUIP_EVOLUTIONS).length} Pháp Bảo Độc Nhất (${Object.keys(ALL_WEAPON_EVOLUTIONS).length} Vũ Khí, ${Object.keys(ALL_GEM_EVOLUTIONS).length} Bảo Ngọc & ${Object.keys(ALL_SOUL_EVOLUTIONS).length} Chiến Hồn) có thể Tiến Hóa Chân Thần!`,
      }, { defaultTitle: errTitle });
    }

    const isGemTarget = catMeta.item_type === 'gem';
    const isSoulTarget = catMeta.item_type === 'soul';
    const slotLabelVi = isGemTarget ? 'Bảo Ngọc' : (isSoulTarget ? 'Chiến Hồn' : 'Vũ Khí');
    const slotTitleVi = isGemTarget ? 'BẢO NGỌC' : (isSoulTarget ? 'CHIẾN HỒN' : 'VŨ KHÍ');

    if (target.is_evolved) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'ALREADY_EVOLVED',
        message: `${tierEmoji('evolved_supreme')} **${evoDef.evolved_name}** đã ở cảnh giới **Chân Thần** rồi!`,
      }, { defaultTitle: errTitle });
    }

    const qty = Math.max(1, Number(target.quantity || 1));
    if (qty !== 1) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'INVALID_UNIQUE_QUANTITY',
        message: 'Pháp Bảo Độc Nhất phải có số lượng duy nhất (`quantity = 1`) mới có thể Tiến Hóa Chân Thần!',
      }, { defaultTitle: errTitle });
    }
    if (busyAssets?.isExploring && busyAssets.busyEquipIds?.has(target.item_id) && qty <= 1) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'WEAPON_BUSY_EXPLORING',
        message: `Pháp Bảo **${catMeta.item_name}** đang đi Khám Phá, hãy thu hồi trước khi tiến hóa!`,
      }, { defaultTitle: errTitle });
    }

    const grade = String(target.enchant_grade || 'D').trim().toUpperCase();
    if ((GRADE_RANK[grade] ?? 0) < (GRADE_RANK[WEAPON_EVO_MIN_GRADE] ?? 2)) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'GRADE_TOO_LOW',
        message: `Cần Khắc Ấn tối thiểu bậc **${WEAPON_EVO_MIN_GRADE}** trở lên để tiến hóa ${slotLabelVi} Chân Thần *(Hiện tại: bậc **${grade}**)*!`,
      }, { defaultTitle: errTitle });
    }

    const binhTinhQty = Number(inv.chan_than_binh_tinh || 0);
    if (binhTinhQty < WEAPON_EVO_STONE_COST) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'MISSING_CHAN_THAN_BINH_TINH',
        message: `Cần **${WEAPON_EVO_STONE_COST} ${em('chan_than_binh_tinh')} Chân Thần Binh Tinh** để tiến hóa ${slotLabelVi} *(Hiện có: \`${binhTinhQty}\`)*!`,
      }, { defaultTitle: errTitle });
    }

    const rawSacEquip = String(options.sacrificeItemId ?? '').trim();
    const sacrifice = findSpareMythicEquipSacrifice(items, busyAssets, {
      itemType: catMeta.item_type,
      excludeRowId: target.id ?? target.item_id,
      excludeItemId: target.item_id,
      requestedId: rawSacEquip || null,
      loadoutWeaponIds,
      teamTowerWeaponIds,
      loadoutEquipIds,
      teamTowerEquipIds,
    });
    if (!sacrifice) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: isGemTarget ? 'MISSING_SACRIFICE_GEM' : (isSoulTarget ? 'MISSING_SACRIFICE_SOUL' : 'MISSING_SACRIFICE_WEAPON'),
        message: isGemTarget
          ? 'Cần **1 Bảo Ngọc Thần Thoại thường (chưa trang bị)** làm phôi dung hợp!'
          : isSoulTarget
            ? 'Cần **1 Chiến Hồn Thần Thoại thường (chưa trang bị)** làm phôi dung hợp!'
            : 'Cần **1 Pháp Bảo Vũ Khí Thần Thoại thường (chưa trang bị)** làm phôi dung hợp!',
      }, { defaultTitle: errTitle });
    }

    const rawLtOverride = Number(options.ltCost);
    const ltCost = (Number.isFinite(rawLtOverride) && rawLtOverride > 0) ? Math.floor(rawLtOverride) : WEAPON_EVO_LT_COST;
    const bal = Number(user?.linh_thach || 0);
    if (bal < ltCost) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'INSUFFICIENT_FUNDS',
        message: `Cần **${ltCost.toLocaleString('vi-VN')}** ${em('su_linhthach')} **LT** để tiến hóa ${slotLabelVi} *(Hiện có: \`${bal.toLocaleString('vi-VN')} LT\`)*!`,
      }, { defaultTitle: errTitle });
    }

    let nextBal = bal - ltCost;
    let nextBinhTinh;
    if (supabase) {
      const ltRes = await adjustUserLinhThachAtomic(cleanId, -ltCost, { client: supabase });
      if (!ltRes.ok) {
        return withEvolutionBotGhostContract({
          success: false,
          status: 200,
          error: 'INSUFFICIENT_FUNDS',
          message: `Cần **${ltCost.toLocaleString('vi-VN')}** ${em('su_linhthach')} **LT** để tiến hóa ${slotLabelVi}!`,
        }, { defaultTitle: errTitle });
      }
      nextBal = Number(ltRes.newBalance ?? nextBal);
      try {
        nextBinhTinh = await consumeInventoryQty(cleanId, inv, 'chan_than_binh_tinh', WEAPON_EVO_STONE_COST, nowIso);
      } catch (err) {
        await adjustUserLinhThachAtomic(cleanId, ltCost, { client: supabase }).catch(() => {});
        throw err;
      }
      try {
        await consumeOneItemRow(cleanId, sacrifice, nowIso);
      } catch (err) {
        await Promise.all([
          adjustInventoryQtyAtomic(cleanId, 'chan_than_binh_tinh', 'consumable', WEAPON_EVO_STONE_COST, null, { client: supabase }).catch(() => {}),
          adjustUserLinhThachAtomic(cleanId, ltCost, { client: supabase }).catch(() => {}),
        ]);
        throw err;
      }
      try {
        const itRes = await supabase.from('user_pet_items').update({ is_evolved: true, evolved_at: nowIso }).eq('id', target.id);
        assertEvoDbOk(itRes, 'evolveWeapon:item');
      } catch (err) {
        const sacPrevQty = Math.max(1, Number(sacrifice.quantity || 1));
        const sacPrevNonGachaQty = Math.max(0, Number(sacrifice.non_gacha_qty || 0));
        if (sacPrevQty > 1) {
          const restorePatch = {
            quantity: sacPrevQty,
            ...(sacPrevNonGachaQty > (sacPrevQty - 1) ? { non_gacha_qty: sacPrevNonGachaQty } : {}),
          };
          try { await supabase.from('user_pet_items').update(restorePatch).eq('id', sacrifice.id); } catch {}
        } else {
          const { id: _id, ...sacCopy } = sacrifice;
          try { await supabase.from('user_pet_items').insert(sacCopy); } catch {}
        }
        await Promise.all([
          adjustInventoryQtyAtomic(cleanId, 'chan_than_binh_tinh', 'consumable', WEAPON_EVO_STONE_COST, null, { client: supabase }).catch(() => {}),
          adjustUserLinhThachAtomic(cleanId, ltCost, { client: supabase }).catch(() => {}),
        ]);
        throw err;
      }
      invalidateInventoryCache(cleanId);
      invalidateUniqueItemCard(target.item_id);
    } else {
      nextBinhTinh = await consumeInventoryQty(cleanId, inv, 'chan_than_binh_tinh', WEAPON_EVO_STONE_COST, nowIso);
      await consumeOneItemRow(cleanId, sacrifice, nowIso);
      user.linh_thach = nextBal;
      target.is_evolved = true;
      target.evolved_at = nowIso;
    }

    const evolvedStats = {
      bonus_atk: Math.round(Number(catMeta.bonus_atk || 0) * Number(evoDef.stat_mult?.atk || 1)),
      bonus_def: Math.round(Number(catMeta.bonus_def || 0) * Number(evoDef.stat_mult?.def || 1)),
      bonus_spd: Math.round(Number(catMeta.bonus_spd || 0) * Number(evoDef.stat_mult?.spd || 1)),
      bonus_hp: Math.round(Number(catMeta.bonus_hp || 0) * Number(evoDef.stat_mult?.hp || 1)),
    };
    const evolvedImageUrl = appendUniqueCacheParams(
      `${PUBLIC_BASE_URL}/api/wiki/item/${encodeURIComponent(target.item_id)}.webp?form=evo`,
      { owner: { user_id: cleanId, is_evolved: true }, kind: 'item', id: target.item_id },
    );
    const statLineParts = [
      `ATK **${evolvedStats.bonus_atk.toLocaleString('vi-VN')}**`,
      `DEF **${evolvedStats.bonus_def.toLocaleString('vi-VN')}**`,
      `SPD **${evolvedStats.bonus_spd.toLocaleString('vi-VN')}**`,
      ...(evolvedStats.bonus_hp > 0 ? [`HP **${evolvedStats.bonus_hp.toLocaleString('vi-VN')}**`] : []),
    ].join(' • ');
    const msg = [
      `${itemEmoji(target.item_id, '', true)} **${evoDef.evolved_name}** chính thức thăng hoa lên **Pháp Bảo Chân Thần**!`,
      `• **Giữ nguyên:** Khắc Ấn bậc \`${grade}\` • **Chỉ số mới:** ${statLineParts}`,
      catMeta.hax_skill ? `• **Nội Tại Gốc (HAX):** **${catMeta.hax_skill}** — *${catMeta.hax_description || ''}*` : '',
      `• **Ultimate Chân Thần:** **${evoDef.hax_skill}** — *${evoDef.hax_description}*`,
    ].filter(Boolean).join('\n');

    return withEvolutionBotGhostContract({
      success: true,
      status: 200,
      evolved: true,
      item_id: target.item_id,
      item_type: catMeta.item_type,
      evolved_name: evoDef.evolved_name,
      enchant_grade: grade,
      new_stats: evolvedStats,
      base_hax_skill: catMeta.hax_skill || null,
      base_hax_description: catMeta.hax_description || null,
      hax_skill: catMeta.hax_skill || evoDef.hax_skill,
      hax_description: catMeta.hax_description || evoDef.hax_description,
      evo_hax_skill: evoDef.hax_skill,
      evo_hax_description: evoDef.hax_description,
      lt_spent: ltCost,
      linh_thach: nextBal,
      chan_than_binh_tinh_remaining: nextBinhTinh,
      evolved_image_url: evolvedImageUrl,
      title: `${tierEmoji('evolved_supreme')} TIẾN HÓA ${slotTitleVi} CHÂN THẦN THÀNH CÔNG!!`,
      description: msg,
      message: msg,
      color: '#fb7185',
    }, { evolvedImageUrl });
  });
}

export const evolveGem = evolveWeapon;
export const evolveSoul = evolveWeapon;
export const evolveEquipment = evolveWeapon;

export async function evolveHonNguyen(userId, petIdOrOpts, maybeOpts = {}) {
  const isObjArg = petIdOrOpts && typeof petIdOrOpts === 'object';
  const options = isObjArg ? petIdOrOpts : { ...(maybeOpts || {}), petId: petIdOrOpts };
  const cleanId = sanitizeUserId(userId);
  const errTitle = `${uiEm('ui_warn')} KHÔNG THỂ ĐỘT PHÁ HỒN NGUYÊN`;
  if (!cleanId) {
    return withEvolutionBotGhostContract({
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      message: 'ID người dùng không hợp lệ.',
    }, { defaultTitle: errTitle });
  }

  const rng = typeof options.rng === 'function' ? options.rng : Math.random;
  const now = options.now instanceof Date ? options.now : new Date();
  const nowIso = now.toISOString();

  return withEvoLock(cleanId, async () => {
    const { user, pets, inv, busyAssets, lockedThuTrieuPetId } = await loadEvolutionContext(cleanId, options);
    const target = resolveOwnedPetQuery(
      pets,
      [options.petId, options.pet_id, options.petRef, options.pet_ref, options.petType, options.pet_type],
      {
        preferFn: (p) => Boolean(ALL_V20_HON_NGUYEN_BY_PET[p.pet_type] && p.is_evolved && !p.is_hon_nguyen),
        fallbackFn: (list) => (
          list.find((p) => ALL_V20_HON_NGUYEN_BY_PET[p.pet_type] && p.is_evolved && !p.is_hon_nguyen)
          || list.find((p) => ALL_V20_HON_NGUYEN_BY_PET[p.pet_type] && !p.is_hon_nguyen)
          || list.find((p) => p.is_active)
          || list[0]
          || null
        ),
      },
    );

    if (!target) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'PET_NOT_FOUND',
        message: 'Không tìm thấy Thú Nhân cần đột phá Hồn Nguyên trong kho của bạn.',
      }, { defaultTitle: errTitle });
    }

    const hnEntry = ALL_V20_HON_NGUYEN_BY_PET[target.pet_type];
    if (!hnEntry) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'NOT_ELIGIBLE_HON_NGUYEN',
        message: `${petEmoji(target.pet_type)} **${target.pet_name}** chưa mở cảnh giới **Tối Thượng Hồn Nguyên** *(áp dụng cho ${Object.keys(ALL_V20_HON_NGUYEN_BY_PET).length} Thú Nhân, Tinh Linh, Thiên Thần & Huyết Tộc Vampire)*!`,
      }, { defaultTitle: errTitle });
    }

    if (target.is_hon_nguyen) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'ALREADY_HON_NGUYEN',
        message: `${em('su_tier_honnguyen', em('su_tier_toithuong'))} **${target.pet_name}** đã đạt cảnh giới **Tối Thượng Hồn Nguyên** rồi!`,
      }, { defaultTitle: errTitle });
    }

    if (!target.is_evolved) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'NOT_CHAN_THAN',
        message: `Cần tiến hóa **${target.pet_name}** lên **Tối Thượng Chân Thần** trước khi đột phá **Hồn Nguyên**!`,
      }, { defaultTitle: errTitle });
    }

    const isBusyExp = Boolean(busyAssets?.isExploring && busyAssets.busyPetId != null && String(target.pet_id) === String(busyAssets.busyPetId));
    const isBusyThuTrieu = Boolean(lockedThuTrieuPetId != null && String(target.pet_id) === String(lockedThuTrieuPetId));
    if (isBusyThuTrieu) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'PET_BUSY_THUTRIEU',
        message: `${em('thutrieu_wave', uiEm('ui_lock'))} Thú Nhân **${target.pet_name}** đang khóa trong phiên \`/thutrieu\`, không thể đột phá lúc này!`,
      }, { defaultTitle: errTitle });
    }
    if (target.status === 'exploring' || target.status === 'injured' || isBusyExp) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'PET_UNAVAILABLE',
        message: `Thú Nhân **${target.pet_name}** đang ở trạng thái \`${isBusyExp ? 'exploring' : target.status}\`, không thể đột phá lúc này!`,
      }, { defaultTitle: errTitle });
    }

    const minLevel = Number(hnEntry.min_level ?? (target.pet_type === 'cuu_vi_hong_ho' ? 99 : 100));
    const minStar = Number(hnEntry.min_star ?? 10);
    const minBondTier = Number(hnEntry.min_bond_tier ?? 9);
    const lvl = Number(target.level || 1);
    const star = Number(target.star || 1);
    const bondTier = Math.max(
      Number(target.affection_tier || 0),
      computeBondTierState(target.pet_type, Number(target.affection_points || 0), true).tier,
    );

    if (lvl < minLevel || star < minStar || bondTier < minBondTier) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'REQUIREMENTS_NOT_MET',
        message: `Cần **Lv.${minLevel} • ${minStar}★ • Thiện Cảm Bậc ${minBondTier}+** để đột phá Hồn Nguyên *(Hiện tại: **Lv.${lvl} • ${star}★ • Bậc ${bondTier}**)*!`,
      }, { defaultTitle: errTitle });
    }

    const daoTinhQty = Number(inv.hon_nguyen_dao_tinh || 0);
    if (daoTinhQty < HON_NGUYEN_DAO_TINH_COST) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'MISSING_HON_NGUYEN_DAO_TINH',
        message: `Cần **${HON_NGUYEN_DAO_TINH_COST} ${em('hon_nguyen_dao_tinh')} Hồn Nguyên Đạo Tinh** *(Hiện có: \`${daoTinhQty}\`)*!`,
      }, { defaultTitle: errTitle });
    }

    const evoCrystalQty = Number(inv.evo_crystal || 0);
    if (evoCrystalQty < HON_NGUYEN_EVO_CRYSTAL_COST) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'MISSING_EVO_CRYSTAL',
        message: `Cần **${HON_NGUYEN_EVO_CRYSTAL_COST} ${em('evo_crystal')} Hồng Mông Tiến Hóa Tinh** *(Hiện có: \`${evoCrystalQty}\`)*!`,
      }, { defaultTitle: errTitle });
    }

    const rawLtOverride = Number(options.ltCost);
    const ltCost = (Number.isFinite(rawLtOverride) && rawLtOverride > 0) ? Math.floor(rawLtOverride) : HON_NGUYEN_LT_COST;
    const bal = Number(user?.linh_thach || 0);
    if (bal < ltCost) {
      return withEvolutionBotGhostContract({
        success: false,
        status: 200,
        error: 'INSUFFICIENT_FUNDS',
        message: `Cần **${ltCost.toLocaleString('vi-VN')}** ${em('su_linhthach')} **LT** để đột phá Hồn Nguyên *(Hiện có: \`${bal.toLocaleString('vi-VN')} LT\`)*!`,
      }, { defaultTitle: errTitle });
    }

    let nextBal = bal - ltCost;
    const chance = Number(options.chance ?? HON_NGUYEN_DEFAULT_CHANCE);
    const succeeded = options.forceSuccess === true ? true : options.forceFail === true ? false : rng() < chance;

    if (!succeeded) {
      // THẤT BẠI: CHỈ trừ Linh Thạch; GIỮ NGUYÊN Hồn Nguyên Đạo Tinh & Hồng Mông Tiến Hóa Tinh!
      if (supabase) {
        const ltRes = await adjustUserLinhThachAtomic(cleanId, -ltCost, { client: supabase });
        if (!ltRes.ok) {
          return withEvolutionBotGhostContract({
            success: false,
            status: 200,
            error: 'INSUFFICIENT_FUNDS',
            message: `Cần **${ltCost.toLocaleString('vi-VN')}** ${em('su_linhthach')} **LT** để đột phá Hồn Nguyên!`,
          }, { defaultTitle: errTitle });
        }
        nextBal = Number(ltRes.newBalance ?? nextBal);
      } else {
        user.linh_thach = nextBal;
      }

      const failMsg = `Lôi kiếp Hồn Nguyên chưa ngưng tụ (${Math.round(chance * 100)}%)!\n• Đã tiêu hao **-${ltCost.toLocaleString('vi-VN')} LT** *(còn **${nextBal.toLocaleString('vi-VN')} LT**)*\n• **GIỮ NGUYÊN 100% nguyên liệu:** ${em('hon_nguyen_dao_tinh')} \`${daoTinhQty}\` Đạo Tinh & ${em('evo_crystal')} \`${evoCrystalQty}\` Hồng Mông!`;
      return withEvolutionBotGhostContract({
        success: true,
        status: 200,
        evolved: false,
        is_hon_nguyen: false,
        pet_type: target.pet_type,
        lt_spent: ltCost,
        linh_thach: nextBal,
        hon_nguyen_dao_tinh_remaining: daoTinhQty,
        evo_crystal_remaining: evoCrystalQty,
        title: `${uiEm('ui_warn')} ĐỘT PHÁ HỒN NGUYÊN TẠM THẤT BẠI!`,
        description: failMsg,
        message: failMsg,
        color: '#f59e0b',
      });
    }

    const baseMeta = PET_BY_TYPE[target.pet_type] || {
      pet_type: target.pet_type,
      base_atk: target.atk || 650,
      base_def: target.def || 650,
      base_spd: target.spd || 650,
    };
    const scaled = computeScaledPetBaseStats(baseMeta, lvl, star, true, true);
    const hnMultAvg = Number(hnEntry?.stat_mult?.atk || 1.48);
    const nextPowerScore = Math.max(scaled.power_score, Math.round(Number(target.power_score || 0) * hnMultAvg));
    const baseEvo = target.pet_type === 'cuu_vi_hong_ho' ? FUYUMI_SUPREME_EVOLUTION : ALL_PET_EVOLUTIONS[target.pet_type];
    const upgradedUlt = baseEvo?.ultimate ? upgradeHonNguyenUltimateDef(baseEvo.ultimate) : null;

    const hnFrameId = `frame_hon_nguyen_${target.pet_type}`;
    const hnBgId = `bg_hon_nguyen_${target.pet_type}.webp`;
    const hnBgMeta = BACKGROUND_BY_ID[hnBgId] || null;
    const hasHnBg = Boolean(hnBgMeta && hnBgMeta.available !== false);
    let nextDaoTinh;
    let nextEvoCrystal;

    if (supabase) {
      const ltRes = await adjustUserLinhThachAtomic(cleanId, -ltCost, { client: supabase });
      if (!ltRes.ok) {
        return withEvolutionBotGhostContract({
          success: false,
          status: 200,
          error: 'INSUFFICIENT_FUNDS',
          message: `Cần **${ltCost.toLocaleString('vi-VN')}** ${em('su_linhthach')} **LT** để đột phá Hồn Nguyên!`,
        }, { defaultTitle: errTitle });
      }
      nextBal = Number(ltRes.newBalance ?? nextBal);
      try {
        nextDaoTinh = await consumeInventoryQty(cleanId, inv, 'hon_nguyen_dao_tinh', HON_NGUYEN_DAO_TINH_COST, nowIso);
      } catch (err) {
        await adjustUserLinhThachAtomic(cleanId, ltCost, { client: supabase }).catch(() => {});
        throw err;
      }
      try {
        nextEvoCrystal = await consumeInventoryQty(cleanId, inv, 'evo_crystal', HON_NGUYEN_EVO_CRYSTAL_COST, nowIso);
      } catch (err) {
        await Promise.all([
          adjustInventoryQtyAtomic(cleanId, 'hon_nguyen_dao_tinh', 'consumable', HON_NGUYEN_DAO_TINH_COST, null, { client: supabase }).catch(() => {}),
          adjustUserLinhThachAtomic(cleanId, ltCost, { client: supabase }).catch(() => {}),
        ]);
        throw err;
      }
      try {
        const writePromises = [
          supabase.from('user_pets').update({
            is_hon_nguyen: true,
            hon_nguyen_at: nowIso,
            hon_nguyen_tier: 1,
            pet_rarity: 'Tối Thượng Hồn Nguyên',
            pet_name: hnEntry.hon_nguyen_name,
            atk: scaled.atk,
            def: scaled.def,
            spd: scaled.spd,
            power_score: nextPowerScore,
          }).eq('pet_id', target.pet_id),
          supabase.from('user_frames').upsert(
            { user_id: cleanId, frame_id: hnFrameId, purchased_at: nowIso },
            { onConflict: 'user_id,frame_id' },
          ),
        ];
        if (hasHnBg) {
          writePromises.push(
            supabase.from('user_inventory').upsert(
              { user_id: cleanId, item_id: hnBgId, item_category: 'background', quantity: 1, updated_at: nowIso },
              { onConflict: 'user_id,item_id' },
            ),
          );
        }
        const [petRes, frameRes, bgRes] = await Promise.all(writePromises);
        assertEvoDbOk(petRes, 'evolveHonNguyen:pet');
        assertEvoDbOk(frameRes, 'evolveHonNguyen:frame');
        if (hasHnBg) assertEvoDbOk(bgRes, 'evolveHonNguyen:bg');
      } catch (err) {
        await Promise.all([
          adjustInventoryQtyAtomic(cleanId, 'evo_crystal', 'consumable', HON_NGUYEN_EVO_CRYSTAL_COST, null, { client: supabase }).catch(() => {}),
          adjustInventoryQtyAtomic(cleanId, 'hon_nguyen_dao_tinh', 'consumable', HON_NGUYEN_DAO_TINH_COST, null, { client: supabase }).catch(() => {}),
          adjustUserLinhThachAtomic(cleanId, ltCost, { client: supabase }).catch(() => {}),
        ]);
        throw err;
      }
      invalidateInventoryCache(cleanId);
      invalidateUniquePetCard(target.pet_type);
    } else {
      nextDaoTinh = await consumeInventoryQty(cleanId, inv, 'hon_nguyen_dao_tinh', HON_NGUYEN_DAO_TINH_COST, nowIso);
      nextEvoCrystal = await consumeInventoryQty(cleanId, inv, 'evo_crystal', HON_NGUYEN_EVO_CRYSTAL_COST, nowIso);
      user.linh_thach = nextBal;
      target.is_hon_nguyen = true;
      target.hon_nguyen_at = nowIso;
      target.hon_nguyen_tier = 1;
      target.pet_rarity = 'Tối Thượng Hồn Nguyên';
      target.pet_name = hnEntry.hon_nguyen_name;
      target.atk = scaled.atk;
      target.def = scaled.def;
      target.spd = scaled.spd;
      target.power_score = nextPowerScore;
      user.owned_frames = Array.isArray(user.owned_frames) ? user.owned_frames : [];
      if (!user.owned_frames.includes(hnFrameId)) user.owned_frames.push(hnFrameId);
      if (hasHnBg) {
        inv[hnBgId] = Math.max(1, Number(inv[hnBgId] || 0));
      }
    }
    if (target.is_active && supabase) {
      await onActivePetOrPowerChanged(cleanId, { now });
    }

    const hnPortraitUrl = getHonNguyenPortraitUrl(target.pet_type);
    const evolvedImageUrl = appendUniqueCacheParams(
      `${PUBLIC_BASE_URL}/api/wiki/pet/${encodeURIComponent(target.pet_type)}.webp?form=hn`,
      { owner: { user_id: cleanId, is_evolved: true, is_hon_nguyen: true }, kind: 'pet', id: target.pet_type },
    );
    const rewardLine = hasHnBg
      ? `• **Quà Độc Quyền Hồn Nguyên:** Mở khóa **\`${hnFrameId}\`** *(Khung Avatar +55%)* & **\`${hnBgId}\`** *(Ảnh Nền +12%)* — trang bị ngay tại \`/frames\`!`
      : `• **Quà Độc Quyền Hồn Nguyên:** Mở khóa **\`${hnFrameId}\`** *(Khung Avatar +55%)* — trang bị ngay tại \`/frames\`!`;
    const msg = [
      `${petEmoji(target.pet_type, '', { isEvolved: true, isHonNguyen: true })} **${hnEntry.hon_nguyen_name}** chính thức chứng đạo **TỐI THƯỢNG HỒN NGUYÊN**!`,
      `• **Chỉ số mới:** ATK **${scaled.atk.toLocaleString('vi-VN')}** • DEF **${scaled.def.toLocaleString('vi-VN')}** • SPD **${scaled.spd.toLocaleString('vi-VN')}** • +28% Trần MaxHP`,
      upgradedUlt ? `• **Ultimate Hồn Nguyên:** **${upgradedUlt.name}** — *${upgradedUlt.desc}*` : '',
      rewardLine,
    ].filter(Boolean).join('\n');

    return withEvolutionBotGhostContract({
      success: true,
      status: 200,
      evolved: true,
      is_hon_nguyen: true,
      hon_nguyen_tier: 1,
      pet_type: target.pet_type,
      pet_rarity: 'Tối Thượng Hồn Nguyên',
      hon_nguyen_name: hnEntry.hon_nguyen_name,
      new_stats: scaled,
      ultimate: upgradedUlt,
      unlocked_frame_id: hnFrameId,
      unlocked_bg_id: hasHnBg ? hnBgId : null,
      lt_spent: ltCost,
      linh_thach: nextBal,
      hon_nguyen_dao_tinh_remaining: nextDaoTinh,
      evo_crystal_remaining: nextEvoCrystal,
      evolved_image_url: evolvedImageUrl,
      ...(hnPortraitUrl ? { thumbnail_url: hnPortraitUrl, author_icon_url: hnPortraitUrl } : {}),
      title: `${em('su_tier_honnguyen', em('su_tier_toithuong'))} ĐỘT PHÁ TỐI THƯỢNG HỒN NGUYÊN THÀNH CÔNG!!`,
      description: msg,
      message: msg,
      color: '#ec4899',
    }, { evolvedImageUrl });
  });
}
