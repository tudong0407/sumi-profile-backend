/**
 * src/services/inventoryService.js
 * Quản lý Túi Đồ (/inv), Mặc/Tháo Pháp Bảo, Role Quyền Năng & Background (/equip, /unequip),
 * và Quản lý/Nâng Cấp Linh Thú (/pet).
 */

import { supabase as _supabase } from '../config/supabase.js';
let supabase = _supabase;
export function __setSupabaseMockForInventory(mockClient) {
  supabase = mockClient === undefined ? _supabase : mockClient;
}
import {
  EQUIPMENT_BY_ID,
  PET_CATALOG,
  PET_BY_TYPE,
  ALL_PET_EVOLUTIONS,
  FUYUMI_SUPREME_EVOLUTION,
  ALL_V20_HON_NGUYEN_BY_PET,
  ALL_EQUIP_EVOLUTIONS,
  PUBLIC_BASE_URL,
  SHOP_EQUIPMENT,
  SHOP_PETS,
  SHOP_ROLE_BY_ID,
  ROLE_BY_ID,
  ROLE_BUFF_CONFIG,
  LEVEL_ROLE_MILESTONES,
  LEVEL_ROLE_BUFF_CONFIG,
  LEVEL_ROLE_DISCORD_PERMS,
  formatRoleBuffDetailedText,
  BACKGROUND_CATALOG,
  BACKGROUND_BY_ID,
  SHOP_CONSUMABLES,
  SPECIAL_CONSUMABLES,
  ALL_CONSUMABLE_BY_ID,
  MARRY_RING_BY_ID,
  AVATAR_FRAMES,
  AVATAR_FRAME_BY_ID,
  computeCosmeticBuffTotals,
  FUYUMI_USER_ID,
  MYTHIC_UNIQUE_ITEM_IDS,
  DOMAIN_BY_ID,
  DIVINE_SENSE_BY_ID,
  DIVINE_REALM_BY_ID,
  V30_VAMPIRE_SIG_DOMAIN_BY_ID,
  ENCHANT_GRADES,
  ENCHANT_UPGRADE_CONFIG,
  normalizeEnchantGrade,
  getEnchantBonusPct,
  getEnchantUpgradeQuote,
  formatRarityLabel,
  resolveEntityDisplayRarityKey,
  normalizeRarityKey,
  SIGNATURE_WRONG_PET_LABEL,
  SIGNATURE_OFF_OWNER_LABEL,
  normalizeSignatureStage,
  normalizeSignatureRefine,
  isSignatureRelicItem,
  isSignatureRelicOffOwner,
  isSignatureRelicDormantForPet,
  getSignatureRelicAssetPath,
  getSignatureRelicStageStats,
} from '../data/catalog.js';
import { em, itemEmoji, petEmoji, tierEmoji, roleTierEmoji, roleIconEmoji, elementEmoji, gradeEmoji, ringEmoji, domainEmoji, senseEmoji, realmEmojiById, farmEmoji, uiEm } from '../config/emojiHelper.js';
import { getConvertibleSourceRoles, formatDurationDaysHours } from './roleConvertService.js';
import { invalidateUniqueItemCard } from './staticAssetCacheService.js';
import { getEffectiveLuckAndFortune, formatLuckSummaryLines } from './luckAndFortuneService.js';
import { getUserBusyExplorationAssets } from './explorerService.js';
import { getLockedThuTrieuPetId } from './thuTrieuService.js';
import { dismantleDomainEntity } from './domainService.js';
import { trackQuestActivity } from './questService.js';
import { computeRoleBuffTotalsFromList } from './profileService.js';
import { computeBondTierState, computeBondBuffsForTier, V18_BOND_FRAME_BY_PET } from '../data/v18PetBondCatalog.js';
import { getRuntimeConfig } from './runtimeConfigService.js';
import { assertPetNotStaffBeforeDismantle, onActivePetOrPowerChanged } from './quanliService.js';
import { withGlobalUserLock, parsePositiveSafeInt } from '../utils/userMutex.js';
import { adjustUserLinhThachAtomic, adjustInventoryQtyAtomic } from '../utils/atomicLedger.js';

const RARITY_RANK = { cuu_cuc: 8, hon_nguyen: 7, evolved_supreme: 6, supreme: 5, unique_supreme: 5, mythic: 4, epic: 3, rare: 2, common: 1 };

const CONSUMABLE_EMOJI_ALIASES = {
  su_ticket_equip: 'gacha_ticket_equip',
  su_ticket_pet: 'gacha_ticket_pet',
  su_star_stone: 'pet_star_stone',
  su_tower_reset_card: 'tower_reset_card',
  su_enchant_stone: 'enchant_stone',
  su_title_card: 'title_rename_card',
  su_frame_token: 'frame_unlock_token',
  su_unique_forge_reset_card: 'unique_forge_reset_card',
  team_tower_reset_card: 'team_tower_reset_card',
  su_team_tower_reset_card: 'team_tower_reset_card',
  dungeon_reset_card: 'dungeon_reset_card',
  su_dungeon_reset_card: 'dungeon_reset_card',
  tournament_reset_card: 'tournament_reset_card',
  su_tournament_reset_card: 'tournament_reset_card',
  su_fox_mascot: 'cuu_vi_hong_ho',
  su_ring_pham: 'ring_common',
  su_ring_linh: 'ring_rare',
  su_ring_tien: 'ring_epic',
  su_ring_thanthoai: 'ring_mythic',
};

/**
 * Chuẩn hóa truy vấn hỗ trợ Emoji Discord (`<a?:su_...:id>`, `:su_...:`, `su_pet_...`, `su_...`)
 * thành mã UID chuẩn (VD: `weapon_epic_4`, `bach_kim_ho_tu`, `enchant_stone`, `cuu_vi_hong_ho`).
 */
export function normalizeEmojiAwareQuery(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';

  const fullEmojiMatch = s.match(/^<a?:([a-zA-Z0-9_]+):\d+>$/);
  if (fullEmojiMatch) {
    s = fullEmojiMatch[1];
  } else {
    const colonMatch = s.match(/^:([a-zA-Z0-9_]+):$/);
    if (colonMatch) s = colonMatch[1];
  }

  const lower = s.toLowerCase();
  if (CONSUMABLE_EMOJI_ALIASES[lower]) {
    return CONSUMABLE_EMOJI_ALIASES[lower];
  }
  if (lower.startsWith('su_pet_')) {
    return lower.slice('su_pet_'.length);
  }
  if (lower.startsWith('su_')) {
    const stripped = lower.slice('su_'.length);
    if (
      EQUIPMENT_BY_ID[stripped]
      || PET_BY_TYPE[stripped]
      || MARRY_RING_BY_ID[stripped]
      || DOMAIN_BY_ID[stripped]
      || DIVINE_SENSE_BY_ID[stripped]
      || DIVINE_REALM_BY_ID[stripped]
    ) {
      return stripped;
    }
    const matchedCons = ALL_CONSUMABLE_BY_ID[stripped] || null;
    if (matchedCons) return matchedCons.item_id;
  }
  return s;
}

export const GACHA_DISMANTLE_VALUES = {
  item: { common: 3, rare: 8, epic: 22, mythic: 55 },
  pet: { common: 5, rare: 12, epic: 30, mythic: 75 },
  role: {
    permanent: { common: 10, rare: 22, epic: 55, mythic: 140, supreme: 600 },
    timed_60d: { common: 6, rare: 15, epic: 38, mythic: 94, supreme: 320 },
    timed_30d: { common: 5, rare: 12, epic: 30, mythic: 75, supreme: 180 },
    timed_7d: { common: 3, rare: 7, epic: 18, mythic: 45, supreme: 90 },
  },
};

export function getGachaDismantleValue(category, rarityKey = 'common', opts = {}) {
  const rawRk = String(rarityKey || '').toLowerCase();
  if (rawRk === 'cuu_cuc') return 0;
  const rk = ['common', 'rare', 'epic', 'mythic', 'supreme'].includes(rawRk)
    ? rawRk
    : 'common';
  if (category === 'item') return GACHA_DISMANTLE_VALUES.item[rk === 'supreme' ? 'mythic' : rk];
  if (category === 'pet') return GACHA_DISMANTLE_VALUES.pet[rk === 'supreme' ? 'mythic' : rk];
  if (category === 'role') {
    if (opts.isPermanent) return GACHA_DISMANTLE_VALUES.role.permanent[rk];
    const remDays = Math.max(1, Number(opts.remDays) || 7);
    if (remDays <= 7) {
      return Math.max(2, Math.round(GACHA_DISMANTLE_VALUES.role.timed_7d[rk] * (remDays / 7)));
    }
    if (remDays <= 30) {
      return Math.max(2, Math.round(GACHA_DISMANTLE_VALUES.role.timed_30d[rk] * Math.max(0.4, remDays / 30)));
    }
    if (rk === 'supreme') {
      const t = Math.min(1, (remDays - 30) / 30);
      return Math.round(
        GACHA_DISMANTLE_VALUES.role.timed_30d.supreme
        + (GACHA_DISMANTLE_VALUES.role.timed_60d.supreme - GACHA_DISMANTLE_VALUES.role.timed_30d.supreme) * t,
      );
    }
    // 60d-90d: tối đa cap 1.25x mức 30d
    return Math.min(
      GACHA_DISMANTLE_VALUES.role.timed_60d[rk],
      Math.max(2, Math.round(GACHA_DISMANTLE_VALUES.role.timed_30d[rk] * Math.min(1.25, remDays / 30))),
    );
  }
  return 3;
}

export function getDismantleQuote(category, row, meta = {}, now = new Date()) {
  const rarityKey = meta.rarity_key || 'common';
  const paidPrice = Number(row?.paid_price || 0);
  const isShop = String(row?.source || '').toLowerCase() === 'shop' && paidPrice > 0;

  let remDays = 0;
  if (category === 'role' && !row?.is_permanent) {
    const remMs = row?.expires_at ? Math.max(0, new Date(row.expires_at).getTime() - now.getTime()) : 0;
    remDays = Math.max(1, Math.ceil(remMs / 86400000));
  }

  if (isShop) {
    let baseVal = paidPrice;
    if (category === 'role' && !row?.is_permanent) {
      const denomDays = remDays <= 7 ? 7 : 30;
      baseVal = Math.min(paidPrice, Math.max(2, Math.round(paidPrice * Math.min(1, remDays / denomDays))));
    }
    const shopRate = category === 'item' ? 0.20 : 0.25;
    const refund = Math.max(1, Math.floor(baseVal * shopRate));
    return { source: 'shop', baseValue: baseVal, refund, refundPct: Math.round(shopRate * 100), isShop: true };
  }

  const gachaRefund = getGachaDismantleValue(category, rarityKey, {
    isPermanent: Boolean(row?.is_permanent),
    remDays,
  });
  return { source: row?.source || 'gacha', baseValue: gachaRefund, refund: gachaRefund, refundPct: 0, isShop: false };
}

function sortPetList(pets, sort = 'power_desc') {
  const s = String(sort || 'power_desc').toLowerCase();
  const arr = [...pets];
  const rVal = (p) => RARITY_RANK[PET_BY_TYPE[p.pet_type]?.rarity_key || 'common'] || 1;
  arr.sort((a, b) => {
    if (s === 'rarity_desc') {
      return (rVal(b) - rVal(a)) || ((Number(b.power_score) || 0) - (Number(a.power_score) || 0));
    }
    if (s === 'rarity_asc') {
      return (rVal(a) - rVal(b)) || ((Number(b.power_score) || 0) - (Number(a.power_score) || 0));
    }
    if (s === 'level_desc') {
      return ((Number(b.level) || 1) - (Number(a.level) || 1)) || ((Number(b.power_score) || 0) - (Number(a.power_score) || 0));
    }
    if (s === 'star_desc') {
      return ((Number(b.star) || 1) - (Number(a.star) || 1)) || ((Number(b.power_score) || 0) - (Number(a.power_score) || 0));
    }
    if (s === 'element_asc') {
      return (String(a.element || 'Thổ').localeCompare(String(b.element || 'Thổ'), 'vi'))
        || (rVal(b) - rVal(a))
        || ((Number(b.power_score) || 0) - (Number(a.power_score) || 0));
    }
    return ((b.is_active ? 1 : 0) - (a.is_active ? 1 : 0)) || ((Number(b.power_score) || 0) - (Number(a.power_score) || 0));
  });
  return arr;
}
import {
  sanitizeUserId,
  ensureUserInitialized,
  ensureUserInitializedWithClient,
  pickCleanDisplayValue,
  getMaxRoleSlotsByLevel,
} from './profileService.js';

const SUPERSCRIPT_DIGITS = ['⁰', '¹', '²', '³', '⁴', '⁵', '⁶', '⁷', '⁸', '⁹'];

const INVENTORY_RAM_TTL_MS = 15000;
const INVENTORY_RAM_MAX = 500;
const inventoryRamCache = new Map();

export function invalidateInventoryCache(userId) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return;
  inventoryRamCache.delete(cleanId);
}

function getCachedInventory(userId) {
  const entry = inventoryRamCache.get(userId);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    inventoryRamCache.delete(userId);
    return null;
  }
  return entry.payload;
}

function setCachedInventory(userId, payload) {
  if (!userId || !payload) return;
  if (inventoryRamCache.has(userId)) inventoryRamCache.delete(userId);
  inventoryRamCache.set(userId, { payload, expiresAt: Date.now() + INVENTORY_RAM_TTL_MS });
  while (inventoryRamCache.size > INVENTORY_RAM_MAX) {
    const oldest = inventoryRamCache.keys().next().value;
    if (!oldest) break;
    inventoryRamCache.delete(oldest);
  }
}

export function toSuperscriptCount(n, minDigits = 3) {
  const val = Math.max(1, Math.floor(Number(n) || 1));
  const str = String(val).padStart(minDigits, '0');
  return [...str].map((ch) => SUPERSCRIPT_DIGITS[Number(ch)] || ch).join('');
}

function chunkEmojiGrid(tokens = [], perRow = 5, emptyText = '• Trống', maxChars = 1500, sep = '\u2003 ') {
  if (!tokens.length) return emptyText;
  const rows = [];
  for (let i = 0; i < tokens.length; i += perRow) {
    rows.push(tokens.slice(i, i + perRow).join(sep));
  }
  const joined = [];
  let len = 0;
  let shownItems = 0;
  for (let r = 0; r < rows.length; r += 1) {
    const line = rows[r];
    if (len + line.length + 1 > maxChars && joined.length > 0) {
      const rem = tokens.length - shownItems;
      if (rem > 0) joined.push(`*... (+${rem} mục nữa)*`);
      break;
    }
    joined.push(line);
    len += line.length + 1;
    shownItems += Math.min(perRow, tokens.length - r * perRow);
  }
  return joined.join('\n');
}

function buildDividerEmojiGrid(equippedTokens = [], storageTokens = [], perRow = 5, emptyText = '• Trống', maxChars = 1400) {
  if (!equippedTokens.length && !storageTokens.length) return emptyText;
  if (!equippedTokens.length) return chunkEmojiGrid(storageTokens, perRow, emptyText, maxChars);
  if (!storageTokens.length) return chunkEmojiGrid(equippedTokens, perRow, emptyText, maxChars);

  const firstStorageSlots = Math.max(1, perRow - equippedTokens.length);
  const firstStorageChunk = storageTokens.slice(0, firstStorageSlots);
  const remainingStorage = storageTokens.slice(firstStorageSlots);

  const firstLine = `${equippedTokens.join('\u2003 ')}\u2003 **|**\u2003 ${firstStorageChunk.join('\u2003 ')}`;
  if (!remainingStorage.length) return firstLine;
  const restGrid = chunkEmojiGrid(remainingStorage, perRow, '', Math.max(200, maxChars - firstLine.length - 2));
  return `${firstLine}\n${restGrid}`;
}

function formatRoleDurationLabel(r, now) {
  if (r.is_permanent) return 'Vĩnh Viễn';
  if (!r.expires_at) return '7d';
  const remMs = new Date(r.expires_at).getTime() - now.getTime();
  const remDays = Math.max(1, Math.ceil(remMs / 86400000));
  return `${remDays} ngày`;
}

/**
 * Chia danh sách item thành từng trang thỏa mãn ĐỒNG THỜI `pageSize` và `maxChars`
 * để không bao giờ bị cắt mất item nào do giới hạn 4.096 ký tự của Discord Embed.
 */
export function paginateFormattedLines(items = [], formatFn, { page = 1, pageSize = 15, maxChars = 3350 } = {}) {
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) {
    return {
      page: 1,
      totalPages: 1,
      pageItems: [],
      lines: [],
      startIndex: 0,
      endIndex: 0,
    };
  }
  const safeSize = Math.max(1, Number(pageSize) || 15);
  const safeMaxChars = Math.max(200, Number(maxChars) || 3350);
  const pages = [];
  let curItems = [];
  let curLines = [];
  let curChars = 0;

  for (let i = 0; i < list.length; i += 1) {
    const item = list[i];
    const line = String(formatFn(item, i) || '');
    const addLen = curLines.length > 0 ? line.length + 1 : line.length;
    if (curItems.length > 0 && (curItems.length >= safeSize || curChars + addLen > safeMaxChars)) {
      pages.push({ items: curItems, lines: curLines });
      curItems = [];
      curLines = [];
      curChars = 0;
    }
    curItems.push(item);
    curLines.push(line);
    curChars += (curLines.length > 1 ? line.length + 1 : line.length);
  }
  if (curItems.length > 0) {
    pages.push({ items: curItems, lines: curLines });
  }

  const totalPages = Math.max(1, pages.length);
  const parsedPage = Number.parseInt(String(page || '1'), 10);
  const safePage = Number.isFinite(parsedPage) ? Math.min(totalPages, Math.max(1, parsedPage)) : 1;
  const bucket = pages[safePage - 1] || { items: [], lines: [] };
  let startIndex = 0;
  for (let p = 0; p < safePage - 1; p += 1) {
    startIndex += pages[p].items.length;
  }

  return {
    page: safePage,
    totalPages,
    pageItems: bucket.items,
    lines: bucket.lines,
    startIndex,
    endIndex: startIndex + bucket.items.length,
  };
}

function buildRoleListText(roles, now, { maxChars = 3750, maxItems = null, overflowHint = 'gõ `/roles` để xem tất cả' } = {}) {
  if (!roles.length) return '• Chưa có Role Quyền Năng nào.';
  const lines = [];
  let charCount = 0;
  let omitted = 0;
  for (let i = 0; i < roles.length; i += 1) {
    if (maxItems && i >= maxItems) {
      omitted = roles.length - i;
      break;
    }
    const r = roles[i];
    const durTag = formatRoleDurationLabel(r, now);
    const slotTag = r.is_equipped ? ` **[Slot #${r.equipped_slot}]**` : '';
    const line = `• ${r.icon} **${r.role_name}** (\`${r.role_id}\`) • ${durTag}${slotTag}`;
    if (charCount + line.length + 1 > maxChars) {
      omitted = roles.length - i;
      break;
    }
    lines.push(line);
    charCount += line.length + 1;
  }
  if (omitted > 0) {
    lines.push(`• *... và ${omitted} Role nữa (${overflowHint})*`);
  }
  return lines.join('\n');
}

export async function buildUserLoadoutUsageMap(userId, opts = {}) {
  const mod = await import('./loadoutService.js');
  return mod.buildUserLoadoutUsageMap(userId, opts);
}

export async function getInventory(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  }
  if (!supabase) {
    return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Supabase chưa sẵn sàng.' };
  }

  const includeRaw = Boolean(options.includeRaw);
  const bannerText = String(options.bannerText || '').trim();
  if (!includeRaw) {
    const cached = getCachedInventory(cleanId);
    if (cached) {
      if (!bannerText) return cached;
      const bannerLine = /^<a?:/.test(bannerText) ? bannerText : `${em('su_sparkle')} ${bannerText}`;
      const nextViewDesc = cached.view_description
        ? `${bannerLine}\n\n${cached.view_description}`
        : bannerLine;
      const nextDesc = cached.description
        ? `${bannerLine}\n\n${cached.description}`
        : nextViewDesc;
      return {
        ...cached,
        view_description: nextViewDesc.slice(0, 3950),
        description: nextDesc.slice(0, 3950),
      };
    }
  }

  const fetchUserItemMetaRows = async () => {
    try {
      const res = await supabase
        .from('user_pet_items')
        .select('item_id, is_evolved, evolved_at, signature_stage, signature_refine')
        .eq('user_id', cleanId);
      if (!res?.error) return res;
      const errCode = String(res.error.code || '').trim().toUpperCase();
      const errText = `${res.error.message || ''} ${res.error.details || ''} ${res.error.hint || ''}`;
      if (errCode === '42703' || errCode === 'PGRST204' || /signature_refine|signature_stage/i.test(errText)) {
        const res2 = await supabase
          .from('user_pet_items')
          .select('item_id, is_evolved, evolved_at, signature_stage')
          .eq('user_id', cleanId);
        if (!res2?.error) return res2;
        return await supabase
          .from('user_pet_items')
          .select('item_id, is_evolved, evolved_at')
          .eq('user_id', cleanId);
      }
      return res;
    } catch {
      return { data: [], error: null };
    }
  };

  const fetchEquippedDomains = async () => {
    try {
      const res = await supabase
        .from('user_domains')
        .select('entity_kind, entity_id, is_equipped, enchant_grade, signature_stage, signature_refine, is_signature_domain')
        .eq('user_id', cleanId)
        .eq('is_equipped', true);
      if (res?.error && /column .* does not exist|schema cache/i.test(String(res.error.message || ''))) {
        return await supabase
          .from('user_domains')
          .select('entity_kind, entity_id, is_equipped')
          .eq('user_id', cleanId)
          .eq('is_equipped', true);
      }
      return res;
    } catch {
      return { data: [], error: null };
    }
  };

  const [userRes, petsRes, itemsRes, evoItemsRes, invRes, domainsRes, luckInfo] = await Promise.all([
    supabase.from('users').select('user_id, username, level, linh_thach, farm_essence, red_gold_crystals, active_loadout_slot').eq('user_id', cleanId).maybeSingle(),
    supabase.from('user_pets').select('pet_id, pet_type, pet_name, pet_rarity, element, level, star, power_score, enchant_grade, is_active, is_evolved, is_hon_nguyen, status, quantity').eq('user_id', cleanId).order('is_active', { ascending: false }).order('power_score', { ascending: false }),
    supabase.from('v_user_equipped_items').select('item_id, item_type, enchant_grade, equipped_to_pet, slot, quantity').eq('user_id', cleanId),
    fetchUserItemMetaRows(),
    supabase.from('user_inventory').select('item_id, item_category, quantity').eq('user_id', cleanId).gt('quantity', 0),
    fetchEquippedDomains(),
    getEffectiveLuckAndFortune(cleanId).catch(() => null),
  ]);

  let user = userRes?.data || null;
  let petsData = petsRes?.data || [];
  let itemsData = itemsRes?.data || [];
  if (!user) {
    const initRes = await ensureUserInitialized(cleanId, {
      username: pickCleanDisplayValue(options.username, options.fallbackUsername),
      avatarUrl: pickCleanDisplayValue(options.avatarUrl),
    });
    user = initRes?.user || null;
    if (user && petsData.length === 0) {
      const refetchPets = await supabase
        .from('user_pets')
        .select('pet_id, pet_type, pet_name, pet_rarity, element, level, star, power_score, enchant_grade, is_active, is_evolved, is_hon_nguyen, status, quantity')
        .eq('user_id', cleanId)
        .order('is_active', { ascending: false })
        .order('power_score', { ascending: false });
      petsData = refetchPets?.data || [];
    }
  }
  if (!user) return { success: false, status: 500, error: 'USER_INIT_FAILED', message: 'Không thể khởi tạo hồ sơ.' };

  const activePotionLine = luckInfo && (luckInfo.totalLuckPct !== 0 || luckInfo.potionCharges > 0 || luckInfo.fortuneName)
    ? formatLuckSummaryLines(luckInfo, { compact: true })
    : '';

  const equippedDomainsRaw = (domainsRes?.data || []).filter((d) => d && d.is_equipped !== false);
  const ALL_CONS_BY_ID = ALL_CONSUMABLE_BY_ID;
  const evolvedItemMap = new Map((evoItemsRes?.data || []).map((r) => [r.item_id, r]));

  const pets = sortPetList(petsData.map((p) => {
    const petMeta = PET_BY_TYPE[p.pet_type] || {};
    const grade = normalizeEnchantGrade(p.enchant_grade || 'D');
    return {
      ...p,
      enchant_grade: grade,
      grade_icon: gradeEmoji(grade),
      icon: petEmoji(p.pet_type, em('cuu_vi_hong_ho'), Boolean(p.is_evolved), Boolean(p.is_hon_nguyen)),
      tier_icon: tierEmoji(resolveEntityDisplayRarityKey(petMeta || p, Boolean(p.is_evolved), Boolean(p.is_hon_nguyen))),
    };
  }), options.petSort || 'power_desc');

  const items = itemsData.map((row) => {
    const catMeta = EQUIPMENT_BY_ID[row.item_id] || {};
    const grade = normalizeEnchantGrade(row.enchant_grade || 'D');
    const evolvedRow = evolvedItemMap.get(row.item_id) || null;
    const isSigEquip = Boolean(catMeta.is_signature || row.is_signature || isSignatureRelicItem(row.item_id));
    const sigStage = isSigEquip ? normalizeSignatureStage(row.signature_stage ?? evolvedRow?.signature_stage ?? 1) : 0;
    const sigRefine = isSigEquip ? normalizeSignatureRefine(row.signature_refine ?? evolvedRow?.signature_refine ?? 1) : 0;
    const isEvoEquip = !isSigEquip && Boolean((row.is_evolved || evolvedRow?.is_evolved) && ALL_EQUIP_EVOLUTIONS[row.item_id]);
    const wEvo = isEvoEquip ? ALL_EQUIP_EVOLUTIONS[row.item_id] : null;
    return {
      ...row,
      ...catMeta,
      is_signature: isSigEquip,
      signature_stage: isSigEquip ? sigStage : undefined,
      signature_refine: isSigEquip ? sigRefine : undefined,
      is_evolved: isEvoEquip,
      evolved_at: row.evolved_at || evolvedRow?.evolved_at || null,
      ...(wEvo ? {
        item_name: wEvo.evolved_name,
        file: wEvo.evo_image_file || catMeta.file,
        display_rarity_key: 'evolved_supreme',
        hax_skill: catMeta.hax_skill || row.hax_skill || null,
        hax_description: catMeta.hax_description || row.hax_description || null,
        evo_hax_skill: wEvo.hax_skill || null,
        evo_hax_description: wEvo.hax_description || null,
      } : {}),
      enchant_grade: grade,
      grade_icon: gradeEmoji(grade),
      icon: itemEmoji(row.item_id, em('su_crossed_swords'), isEvoEquip, sigStage),
      tier_icon: tierEmoji(isSigEquip ? 'cuu_cuc' : (isEvoEquip ? 'evolved_supreme' : (catMeta.rarity_key || 'common'))),
    };
  });

  const consumables = (invRes?.data || [])
    .filter((inv) => {
      const id = String(inv.item_id || '').trim();
      const cat = String(inv.item_category || '').trim().toLowerCase();
      if (!id) return false;
      if (cat === 'background' || cat === 'frame') return false;
      if (BACKGROUND_BY_ID[id]) return false;
      if (id === 'frame_unlock_token' || id.startsWith('frame_')) return false;
      return true;
    })
    .map((inv) => {
      const cMeta = ALL_CONS_BY_ID[inv.item_id] || MARRY_RING_BY_ID[inv.item_id];
      const domainMeta = DOMAIN_BY_ID[inv.item_id];
      const senseMeta = DIVINE_SENSE_BY_ID[inv.item_id];
      const realmMeta = DIVINE_REALM_BY_ID[inv.item_id];
      const icon = cMeta?.icon
        || em(inv.item_id)
        || (MARRY_RING_BY_ID[inv.item_id] ? ringEmoji(inv.item_id)
          : inv.item_id === 'farm_essence' ? farmEmoji('farm_essence', em('su_sprout'))
          : domainMeta ? domainEmoji(inv.item_id, em('su_arena'))
          : senseMeta ? senseEmoji(inv.item_id, em('su_sparkle'))
          : realmMeta ? realmEmojiById(inv.item_id, em('su_arena'))
          : em('su_pin_sigil'));
      return {
        ...inv,
        icon,
      };
    });

  const activePets = pets.filter((p) => p.is_active);
  const storagePets = pets.filter((p) => !p.is_active);
  const slotRank = { weapon: 1, gem: 2, soul: 3 };
  const equippedItems = items
    .filter((it) => it.equipped_to_pet || it.slot)
    .sort((a, b) => (slotRank[a.item_type] || 9) - (slotRank[b.item_type] || 9));
  const storageItems = items.filter((it) => !it.equipped_to_pet && !it.slot);

  const gridCellGap = '\u00A0\u00A0\u2002';
  const petGrid = chunkEmojiGrid(
    storagePets.map((p) => `${p.icon}${toSuperscriptCount(p.quantity || 1)}`),
    3,
    '• Trống',
    900,
    gridCellGap,
  );
  const itemGrid = chunkEmojiGrid(
    storageItems.map((it) => `${it.icon}${toSuperscriptCount(it.quantity || 1)}`),
    3,
    '• Trống',
    900,
    gridCellGap,
  );
  const consumableGrid = chunkEmojiGrid(
    consumables.map((c) => `${c.icon}${toSuperscriptCount(c.quantity || 1)}`),
    3,
    '• Trống',
    900,
    gridCellGap,
  );

  const activeSlot = [1, 2, 3].includes(Number(user.active_loadout_slot)) ? Number(user.active_loadout_slot) : 1;
  const farmEssence = Math.max(0, Number(user.farm_essence || 0));
  const redGoldCrystals = Math.max(0, Number(user.red_gold_crystals || 0));
  const mainPet = activePets[0] || null;

  const { buildUserLoadoutUsageMap } = await import('./loadoutService.js');
  const loadoutUsage = await buildUserLoadoutUsageMap(cleanId, {
    client: supabase,
    activeSlot,
    activePet: mainPet,
    equippedItems,
    equippedDomains: equippedDomainsRaw,
  }).catch(() => null);
  const hasActiveLoadoutRow = Boolean(loadoutUsage?.bySlot?.has(activeSlot));

  const formatSlotsInline = (slots) => (
    Array.isArray(slots) && slots.length > 0
      ? ` *(${slots.map((s) => `Bộ ${s}`).join(' • ')})*`
      : ''
  );

  for (const p of pets) {
    const mapped = loadoutUsage?.getPetSlots(p) || [];
    const slots = mapped.length > 0 ? mapped : (p.is_active && !hasActiveLoadoutRow ? [activeSlot] : []);
    p.loadout_slots = slots;
    p.loadout_label = slots.map((s) => `Bộ ${s}`).join(' • ');
  }
  for (const it of items) {
    const mapped = loadoutUsage?.getItemSlots(it.item_id) || [];
    const isEq = Boolean(it.equipped_to_pet || it.slot);
    const slots = mapped.length > 0 ? mapped : (isEq && !hasActiveLoadoutRow ? [activeSlot] : []);
    it.loadout_slots = slots;
    it.loadout_label = slots.map((s) => `Bộ ${s}`).join(' • ');
  }

  const equippedDomain = equippedDomainsRaw.find((d) => d.entity_kind === 'domain');
  const equippedSense = equippedDomainsRaw.find((d) => d.entity_kind === 'sense');
  const equippedRealm = equippedDomainsRaw.find((d) => d.entity_kind === 'realm');
  const getDomSlots = (row) => {
    if (!row?.entity_id) return [];
    const mapped = loadoutUsage?.getDomainSlots(row.entity_id) || [];
    return mapped.length > 0 ? mapped : (row.is_equipped !== false && !hasActiveLoadoutRow ? [activeSlot] : []);
  };
  const domIcon = equippedDomain ? domainEmoji(equippedDomain.entity_id, em('su_arena')) : '*Trống*';
  const senseIcon = equippedSense ? senseEmoji(equippedSense.entity_id, em('su_sparkle')) : '*Trống*';
  const realmIcon = equippedRealm ? realmEmojiById(equippedRealm.entity_id, em('su_arena')) : '*Trống*';
  const formatDomainGradeTag = (row) => {
    if (!row) return '';
    const isSigDom = Boolean(
      row.is_signature_domain
      || V30_VAMPIRE_SIG_DOMAIN_BY_ID[row.entity_id]
      || DOMAIN_BY_ID[row.entity_id]?.is_signature_domain
      || DIVINE_SENSE_BY_ID[row.entity_id]?.is_signature_domain
      || DIVINE_REALM_BY_ID[row.entity_id]?.is_signature_domain,
    );
    if (!isSigDom) return '';
    const grade = normalizeEnchantGrade(row.enchant_grade || 'D');
    return ` | ${gradeEmoji(grade)}`;
  };

  const f1Name = `${em('su_pet_paw')} Linh Thú`;
  const mainPetLoadoutTag = mainPet ? formatSlotsInline(mainPet.loadout_slots) : '';
  const f1Value = mainPet
    ? `${mainPet.icon} ${mainPet.grade_icon} Lv.${mainPet.level} • **${mainPet.star}★**\nLực: \`${(Number(mainPet.power_score) || 0).toLocaleString('vi-VN')}\`${mainPetLoadoutTag}`
    : '*Chưa xuất trận*';

  const eqBySlot = {
    weapon: equippedItems.find((it) => it.item_type === 'weapon') || null,
    gem: equippedItems.find((it) => it.item_type === 'gem') || null,
    soul: equippedItems.find((it) => it.item_type === 'soul') || null,
  };
  const f2Name = `${em('su_crossed_swords')} Pháp Bảo`;
  const f2Value = [
    `**Vũ Khí:** ${eqBySlot.weapon ? `${eqBySlot.weapon.icon} | ${eqBySlot.weapon.grade_icon}${formatSlotsInline(eqBySlot.weapon.loadout_slots)}` : '*Trống*'}`,
    `**Bảo Ngọc:** ${eqBySlot.gem ? `${eqBySlot.gem.icon} | ${eqBySlot.gem.grade_icon}${formatSlotsInline(eqBySlot.gem.loadout_slots)}` : '*Trống*'}`,
    `**Chiến Hồn:** ${eqBySlot.soul ? `${eqBySlot.soul.icon} | ${eqBySlot.soul.grade_icon}${formatSlotsInline(eqBySlot.soul.loadout_slots)}` : '*Trống*'}`,
  ].join('\n');

  const f3Name = `${em('su_realm_star')} Lãnh Địa`;
  const f3Value = [
    `**Linh Vực:** ${domIcon}${formatDomainGradeTag(equippedDomain)}${equippedDomain ? formatSlotsInline(getDomSlots(equippedDomain)) : ''}`,
    `\u00A0\u00A0↳ **Thần Thức:** ${senseIcon}${formatDomainGradeTag(equippedSense)}${equippedSense ? formatSlotsInline(getDomSlots(equippedSense)) : ''}`,
    `\u00A0\u00A0↳ **Thần Cảnh:** ${realmIcon}${formatDomainGradeTag(equippedRealm)}${equippedRealm ? formatSlotsInline(getDomSlots(equippedRealm)) : ''}`,
  ].join('\n');

  const colPad = '\u2800\u2800\u2800';
  const f4Name = `${em('su_pet_paw')} Kho Linh Thú (${storagePets.length})${colPad}`;
  const f4Value = petGrid.slice(0, 1020) || '• Trống';

  const f5Name = `${em('su_crossed_swords')} Kho Pháp Bảo (${storageItems.length})${colPad}`;
  const f5Value = itemGrid.slice(0, 1020) || '• Trống';

  const f6Name = `${em('enchant_stone')} Tiêu Hao (${consumables.length})`;
  const f6Value = consumableGrid.slice(0, 1020) || '• Trống';

  const displayName = pickCleanDisplayValue(options.username, options.fallbackUsername, user.username, `TuSi_${cleanId.slice(-4)}`);
  const balFmt = Number(user.linh_thach || 0).toLocaleString('vi-VN');
  const otherSlotsHint = [1, 2, 3].filter((s) => s !== activeSlot).map((s) => `Bộ ${s}`).join('/');
  const explorerLockLine = mainPet?.status === 'exploring'
    ? `${uiEm('ui_compass_dir')} **Bộ ${activeSlot}** đang khóa đi \`/explorer\` — bấm **${otherSlotsHint}** để dùng bộ khác.`
    : null;
  const descLines = [
    ...(bannerText ? [`${em('su_sparkle')} ${bannerText}`, ''] : []),
    `${em('su_linhthach')} \`${balFmt}\` • ${farmEmoji('farm_essence')} \`${farmEssence.toLocaleString('vi-VN')}\` • ${em('red_gold_crystal')} \`${redGoldCrystals.toLocaleString('vi-VN')}\``,
    ...(explorerLockLine ? [explorerLockLine] : []),
    ...(activePotionLine ? [activePotionLine] : []),
    `${em('su_crossed_swords')} Muốn so kèo 2 bộ trang bị? Dùng \`/testbuild\` (chọn **1 Trận** hoặc **10 Trận**).`,
  ];

  const payload = {
    success: true,
    active_loadout_slot: activeSlot,
    view_title: `${em('su_wiki_scroll')} TÚI ĐỒ TIÊN GIỚI — ${displayName} [Bộ ${activeSlot}]`,
    view_description: descLines.join('\n').slice(0, 3950),
    color: '#a855f7',
    footer: '',
    f1_name: f1Name,
    f1_value: f1Value.slice(0, 1024),
    f2_name: f2Name,
    f2_value: f2Value.slice(0, 1024),
    f3_name: f3Name,
    f3_value: f3Value.slice(0, 1024),
    f4_name: f4Name,
    f4_value: f4Value.slice(0, 1024),
    f5_name: f5Name,
    f5_value: f5Value.slice(0, 1024),
    f6_name: f6Name,
    f6_value: f6Value.slice(0, 1024),
    user: {
      user_id: cleanId,
      username: displayName,
      level: user.level,
      linh_thach: Number(user.linh_thach || 0),
      linh_thach_fmt: balFmt,
      farm_essence: farmEssence,
      red_gold_crystals: redGoldCrystals,
    },
  };

  if (includeRaw) {
    payload.pets = pets;
    payload.equipment_items = items;
    payload.consumables_and_unlocks = consumables;
  } else if (!bannerText) {
    setCachedInventory(cleanId, payload);
  }

  return payload;
}

/**
 * Kho Pháp Bảo chuyên biệt (/phapbao): Hiển thị đầy đủ không cắt ở dòng 12, hỗ trợ lọc & sắp xếp.
 */
export async function getUserEquipment(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Supabase chưa sẵn sàng.' };

  const { user } = await ensureUserInitializedWithClient(supabase, cleanId, {
    username: pickCleanDisplayValue(options.username, options.fallbackUsername),
    avatarUrl: pickCleanDisplayValue(options.avatarUrl),
  });
  if (!user) return { success: false, status: 500, error: 'USER_INIT_FAILED', message: 'Không thể khởi tạo hồ sơ.' };

  const [{ data: rows, error }, activePetRes] = await Promise.all([
    supabase
      .from('user_pet_items')
      .select('*')
      .eq('user_id', cleanId),
    Promise.resolve(
      supabase
        .from('user_pets')
        .select('pet_id, pet_type')
        .eq('user_id', cleanId)
        .eq('is_active', true)
        .maybeSingle(),
    ).catch(() => ({ data: null, error: null })),
  ]);
  if (error) throw new Error(`Failed loading equipment: ${error.message}`);
  const liveActivePetType = activePetRes?.data?.pet_type || null;

  const { buildUserLoadoutUsageMap, formatLoadoutUsageBadge } = await import('./loadoutService.js');
  const loadoutUsage = await buildUserLoadoutUsageMap(cleanId, {
    client: supabase,
    activeSlot: user?.active_loadout_slot,
    equippedItems: rows || [],
  }).catch(() => null);
  const activeSlotFallback = loadoutUsage?.activeSlot || 1;
  const hasActiveLoadoutRow = Boolean(loadoutUsage?.bySlot?.has(activeSlotFallback));

  const sortMode = String(options.sort || 'rarity_desc').toLowerCase();
  const slotFilter = String(options.slot || 'all').toLowerCase();

  let list = (rows || []).map((row) => {
    const meta = EQUIPMENT_BY_ID[row.item_id] || {};
    const grade = normalizeEnchantGrade(row.enchant_grade || 'D');
    const isSignature = Boolean(meta.is_signature || row.is_signature || isSignatureRelicItem(row.item_id));
    const sigStage = isSignature ? normalizeSignatureStage(row.signature_stage ?? 1) : 0;
    const sigRefine = isSignature ? normalizeSignatureRefine(row.signature_refine ?? 1) : 0;
    const effectiveEquippedPetType = row.slot ? (liveActivePetType || row.equipped_to_pet) : null;
    const sigOffOwner = isSignature && Boolean(effectiveEquippedPetType && isSignatureRelicOffOwner(row.item_id, effectiveEquippedPetType));
    const isFuyumiOffOwner = sigOffOwner && Boolean(meta.is_exclusive_fuyumi);
    const sigStageStats = isSignature ? getSignatureRelicStageStats(meta, sigStage, sigOffOwner, sigRefine) : null;
    const wEvo = !isSignature && row.is_evolved ? (ALL_EQUIP_EVOLUTIONS[row.item_id] || null) : null;
    const isEvoEquip = Boolean(wEvo);
    const dispRarityKey = isSignature ? 'cuu_cuc' : (isEvoEquip ? 'evolved_supreme' : (meta.rarity_key || 'common'));
    const isEq = Boolean(row.equipped_to_pet || row.slot);
    const mappedSlots = loadoutUsage?.getItemSlots(row.item_id) || [];
    const loadoutSlots = mappedSlots.length > 0 ? mappedSlots : (isEq && !hasActiveLoadoutRow ? [activeSlotFallback] : []);
    const baseName = wEvo?.evolved_name || meta.item_name || row.item_id;
    return {
      ...row,
      item_name: sigOffOwner ? `${baseName} ${SIGNATURE_OFF_OWNER_LABEL}` : baseName,
      item_type: meta.item_type || row.slot || 'weapon',
      rarity: isSignature
        ? (sigOffOwner ? `Cứu Cực (Bậc 1 • R${sigRefine})` : `Cứu Cực (Dạng ${sigStage} • R${sigRefine})`)
        : (isEvoEquip ? 'Tối Thượng Chân Thần' : (meta.rarity || 'Phàm Phẩm')),
      rarity_key: dispRarityKey,
      is_evolved: isEvoEquip,
      is_signature: isSignature,
      signature_pet_type: meta.signature_pet_type || null,
      signature_stage: isSignature ? sigStage : undefined,
      signature_effective_stage: isSignature ? (sigOffOwner ? 1 : sigStage) : undefined,
      signature_refine: isSignature ? sigRefine : undefined,
      signature_off_owner: sigOffOwner,
      signature_dormant: false,
      signature_seal_label: sigOffOwner ? SIGNATURE_OFF_OWNER_LABEL : null,
      file: isSignature ? getSignatureRelicAssetPath(row.item_id, sigStage) : (wEvo?.evo_image_file || meta.file || null),
      element: meta.element || 'Kim',
      enchant_grade: grade,
      enchant_bonus_pct: getEnchantBonusPct(grade),
      grade_icon: gradeEmoji(grade),
      bonus_atk: isSignature ? sigStageStats.bonus_atk : (isEvoEquip ? Math.round((meta.bonus_atk || 0) * Number(wEvo.stat_mult?.atk || 1)) : (meta.bonus_atk || 0)),
      bonus_def: isSignature ? sigStageStats.bonus_def : (isEvoEquip ? Math.round((meta.bonus_def || 0) * Number(wEvo.stat_mult?.def || 1)) : (meta.bonus_def || 0)),
      bonus_spd: isSignature ? sigStageStats.bonus_spd : (isEvoEquip ? Math.round((meta.bonus_spd || 0) * Number(wEvo.stat_mult?.spd || 1)) : (meta.bonus_spd || 0)),
      bonus_hp: isSignature ? sigStageStats.bonus_hp : (isEvoEquip ? Math.round((meta.bonus_hp || 0) * Number(wEvo.stat_mult?.hp || 1)) : (meta.bonus_hp || 0)),
      bonus_crit: isSignature ? (isFuyumiOffOwner ? 0 : Number(sigStageStats?.bonus_crit || 0)) : Number(meta.bonus_crit || 0),
      is_equipped: isEq,
      loadout_slots: loadoutSlots,
      loadout_label: loadoutSlots.map((s) => `Bộ ${s}`).join(' • '),
      icon: itemEmoji(row.item_id, em('su_crossed_swords'), isEvoEquip, sigStage),
      tier_icon: tierEmoji(dispRarityKey),
    };
  });

  if (['weapon', 'gem', 'soul'].includes(slotFilter)) {
    list = list.filter((it) => it.item_type === slotFilter);
  } else if (slotFilter === 'equipped') {
    list = list.filter((it) => it.is_equipped);
  }

  const itemScore = (it) => (Number(it.bonus_atk || 0) * 3) + (Number(it.bonus_def || 0) * 2) + (Number(it.bonus_spd || 0) * 2) + Math.floor(Number(it.bonus_hp || 0) / 5);
  const slotOrder = { weapon: 1, gem: 2, soul: 3 };
  list.sort((a, b) => {
    const ra = RARITY_RANK[a.rarity_key] || 1;
    const rb = RARITY_RANK[b.rarity_key] || 1;
    if (sortMode === 'rarity_asc') return (ra - rb) || a.item_name.localeCompare(b.item_name);
    if (sortMode === 'power_desc') return (itemScore(b) - itemScore(a)) || (rb - ra) || a.item_name.localeCompare(b.item_name);
    if (sortMode === 'slot') return ((slotOrder[a.item_type] || 9) - (slotOrder[b.item_type] || 9)) || (rb - ra) || a.item_name.localeCompare(b.item_name);
    if (sortMode === 'equipped') return ((b.is_equipped ? 1 : 0) - (a.is_equipped ? 1 : 0)) || (rb - ra);
    return (rb - ra) || ((b.is_equipped ? 1 : 0) - (a.is_equipped ? 1 : 0)) || a.item_name.localeCompare(b.item_name);
  });

  const filterLabelMap = {
    all: 'Tất Cả',
    weapon: 'Chỉ Vũ Khí',
    gem: 'Chỉ Bảo Ngọc',
    soul: 'Chỉ Chiến Hồn',
    equipped: 'Đang Trang Bị',
  };
  const sortLabelMap = {
    rarity_desc: 'Phẩm Cao → Thấp',
    rarity_asc: 'Phẩm Thấp → Cao',
    power_desc: 'Chiến Lực Cao → Thấp',
    slot: 'Theo Ô (Vũ Khí • Ngọc • Hồn)',
    equipped: 'Đang Trang Bị Lên Đầu',
  };

  const paged = paginateFormattedLines(
    list,
    (it) => {
      const slotTag = it.item_type === 'weapon' ? 'Vũ Khí' : it.item_type === 'gem' ? 'Bảo Ngọc' : 'Chiến Hồn';
      const eqTag = formatLoadoutUsageBadge(it.loadout_slots, { isCurrentlyActive: it.is_equipped });
      const qtyTag = (Number(it.quantity) || 1) > 1 ? ` ×**${it.quantity}**` : '';
      return `• ${it.icon} ${it.grade_icon} **${it.item_name}**${qtyTag} (\`${it.item_id}\`) • ${it.tier_icon} ${it.rarity} *(${slotTag})*${eqTag}`;
    },
    { page: options.page || 1, pageSize: 20, maxChars: 3350 },
  );

  const prevPage = paged.page > 1 ? paged.page - 1 : paged.totalPages;
  const nextPage = paged.page < paged.totalPages ? paged.page + 1 : 1;

  const summaryLines = [...paged.lines];
  if (paged.totalPages > 1) {
    summaryLines.push(`• *Trang ${paged.page}/${paged.totalPages} — Bấm nút **Trang Trước / Trang Sau** bên dưới hoặc gõ \`/phapbao trang:${nextPage}\` để xem tiếp!*`);
  }
  if (summaryLines.length === 0) {
    summaryLines.push('• Chưa có Pháp Bảo nào khớp bộ lọc. Hãy mua ở `/shop` hoặc quay `/roll loai:equipment`!');
  }

  return {
    success: true,
    user: {
      user_id: cleanId,
      username: user.username,
      level: user.level,
      linh_thach: Number(user.linh_thach || 0),
    },
    total_count: list.length,
    active_loadout_slot: activeSlotFallback,
    page: paged.page,
    total_pages: paged.totalPages,
    prev_page: prevPage,
    next_page: nextPage,
    page_size: 20,
    sort: sortMode,
    slot: slotFilter,
    items: list,
    filter_summary: `Bộ lọc: **${filterLabelMap[slotFilter] || 'Tất Cả'}** • Sắp xếp: **${sortLabelMap[sortMode] || 'Phẩm Cao → Thấp'}** • Tổng: **${list.length} món** • Trang **${paged.page}/${paged.totalPages}**`,
    summary_equipment: summaryLines.join('\n'),
  };
}

/**
 * Kho Linh Thú chuyên biệt (/linhthu hanh_dong:list & /api/pet/:userId).
 * Giữ nguyên định dạng chi tiết từng Linh Thú, hỗ trợ sắp xếp & phân trang độc lập khỏi /inv 2x3.
 */
export async function getUserPets(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Supabase chưa sẵn sàng.' };

  const { user } = await ensureUserInitializedWithClient(supabase, cleanId, {
    username: pickCleanDisplayValue(options.username, options.fallbackUsername),
    avatarUrl: pickCleanDisplayValue(options.avatarUrl),
  });
  if (!user) return { success: false, status: 500, error: 'USER_INIT_FAILED', message: 'Không thể khởi tạo hồ sơ.' };

  const { data: petRows, error } = await supabase
    .from('user_pets')
    .select('pet_id, pet_type, pet_name, pet_rarity, element, level, exp, star, power_score, enchant_grade, is_active, is_evolved, is_hon_nguyen, status, quantity')
    .eq('user_id', cleanId)
    .order('is_active', { ascending: false })
    .order('power_score', { ascending: false });
  if (error) throw new Error(`Failed loading user pets: ${error.message}`);

  const { buildUserLoadoutUsageMap, formatLoadoutUsageBadge } = await import('./loadoutService.js');
  const activePetRow = (petRows || []).find((p) => p.is_active) || null;
  const loadoutUsage = await buildUserLoadoutUsageMap(cleanId, {
    client: supabase,
    activeSlot: user?.active_loadout_slot,
    activePet: activePetRow,
  }).catch(() => null);
  const activeSlotFallback = loadoutUsage?.activeSlot || 1;
  const hasActiveLoadoutRow = Boolean(loadoutUsage?.bySlot?.has(activeSlotFallback));

  const sortMode = String(options.sort || 'power_desc').trim().toLowerCase() || 'power_desc';
  const mappedPets = sortPetList((petRows || []).map((p) => {
    const petMeta = PET_BY_TYPE[p.pet_type] || {};
    const grade = normalizeEnchantGrade(p.enchant_grade || 'D');
    const elemName = p.element || petMeta.element || 'Thổ';
    const rarityLabel = p.is_hon_nguyen
      ? 'Tối Thượng Hồn Nguyên'
      : (p.is_evolved && p.pet_type !== 'cuu_vi_hong_ho'
        ? 'Tối Thượng Chân Thần'
        : formatRarityLabel(p.pet_rarity || petMeta.rarity || 'Phàm Phẩm'));
    const lvl = Math.min(100, Math.max(1, Number(p.level || 1)));
    const curExp = Math.max(0, Number(p.exp || 0));
    const needExp = lvl >= 100 ? 0 : lvl * 100;
    const expPct = lvl >= 100 ? 100 : Math.min(99, Math.floor((curExp / Math.max(1, needExp)) * 100));
    const expBar = buildPetExpProgressBar(curExp, needExp, 8);
    const mappedSlots = loadoutUsage?.getPetSlots(p) || [];
    const loadoutSlots = mappedSlots.length > 0 ? mappedSlots : (p.is_active && !hasActiveLoadoutRow ? [activeSlotFallback] : []);
    return {
      ...p,
      exp: curExp,
      need_exp: needExp,
      exp_pct: expPct,
      exp_bar: expBar,
      pet_name: p.pet_name || petMeta.name || p.pet_type,
      element: elemName,
      element_icon: elementEmoji(elemName),
      rarity_label: rarityLabel,
      enchant_grade: grade,
      grade_icon: gradeEmoji(grade),
      loadout_slots: loadoutSlots,
      loadout_label: loadoutSlots.map((s) => `Bộ ${s}`).join(' • '),
      icon: petEmoji(p.pet_type, em('cuu_vi_hong_ho'), Boolean(p.is_evolved), Boolean(p.is_hon_nguyen)),
      tier_icon: tierEmoji(resolveEntityDisplayRarityKey(petMeta || p, Boolean(p.is_evolved), Boolean(p.is_hon_nguyen))),
    };
  }), sortMode);

  const formatPetDetailLine = (p) => {
    const qtyTag = (Number(p.quantity) || 1) > 1 ? ` ×**${p.quantity}**` : '';
    const statusTag = p.status === 'exploring'
      ? ` *[${uiEm('ui_compass_dir')} Đang Khám Phá]*`
      : p.status === 'injured'
        ? ` *[${uiEm('ui_heal_band')} Trọng Thương]*`
        : '';
    const loadoutTag = formatLoadoutUsageBadge(p.loadout_slots, { isCurrentlyActive: p.is_active });
    const expTag = Number(p.level || 1) >= 100
      ? ' • `MAX Lv.100`'
      : ` • \`EXP: ${p.exp.toLocaleString('vi-VN')}/${p.need_exp.toLocaleString('vi-VN')} (${p.exp_pct}%)\``;
    return `• ${p.icon} ${p.grade_icon} **${p.pet_name}**${qtyTag} (\`${p.pet_type}\`) • ${p.tier_icon} ${p.rarity_label} • ${p.element_icon} ${p.element} — Lv.${p.level} • **${p.star}★**${expTag} • Lực ${(Number(p.power_score) || 0).toLocaleString('vi-VN')}${loadoutTag}${statusTag}`;
  };

  const petsPaged = paginateFormattedLines(mappedPets, formatPetDetailLine, {
    page: options.page || 1,
    pageSize: 15,
    maxChars: 3350,
  });
  const prevPage = petsPaged.page > 1 ? petsPaged.page - 1 : petsPaged.totalPages;
  const nextPage = petsPaged.page < petsPaged.totalPages ? petsPaged.page + 1 : 1;

  const summaryPetsDetailed = mappedPets.length > 0
    ? [
        ...petsPaged.lines,
        ...(petsPaged.totalPages > 1 ? [`• *Trang ${petsPaged.page}/${petsPaged.totalPages} — Bấm nút Trang Trước / Trang Sau hoặc đổi bộ lọc sắp xếp bên dưới!*`] : []),
      ].join('\n')
    : '• Chưa có Linh Thú nào.';

  const summaryPetsCompact = mappedPets.length > 0
    ? `${chunkEmojiGrid(mappedPets.map((p) => `${p.icon}${toSuperscriptCount(p.quantity || 1)}`), 5, '• Trống', 900, ' ')}`
    : '• Chưa có Linh Thú nào.';

  const displayName = pickCleanDisplayValue(options.username, options.fallbackUsername, user.username, `TuSi_${cleanId.slice(-4)}`);
  const bal = Number(user.linh_thach || 0);

  return {
    success: true,
    active_loadout_slot: activeSlotFallback,
    sort: sortMode,
    page: petsPaged.page,
    total_pages: petsPaged.totalPages,
    prev_page: prevPage,
    next_page: nextPage,
    total_count: mappedPets.length,
    user: {
      user_id: cleanId,
      username: displayName,
      level: user.level,
      linh_thach: bal,
      linh_thach_fmt: bal.toLocaleString('vi-VN'),
      farm_essence: Math.max(0, Number(user.farm_essence || 0)),
    },
    pets: mappedPets,
    summary_pets: summaryPetsDetailed,
    summary_pets_detailed: summaryPetsDetailed,
    summary_pets_compact: summaryPetsCompact,
  };
}

/**
 * Kho Role Quyền Năng chuyên biệt (/roles): Hiển thị đầy đủ danh sách Role, slot, thời hạn còn lại & filter/sort.
 */
export async function getUserRoles(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Supabase chưa sẵn sàng.' };

  const { user } = await ensureUserInitializedWithClient(supabase, cleanId, {
    username: pickCleanDisplayValue(options.username, options.fallbackUsername),
    avatarUrl: pickCleanDisplayValue(options.avatarUrl),
  });
  if (!user) return { success: false, status: 500, error: 'USER_INIT_FAILED', message: 'Không thể khởi tạo hồ sơ.' };

  const { data: rawRoles, error } = await supabase
    .from('user_roles')
    .select('*')
    .eq('user_id', cleanId);
  if (error) throw new Error(`Failed loading user roles: ${error.message}`);

  const now = options.now instanceof Date && Number.isFinite(options.now.getTime()) ? options.now : new Date();
  const expiredEquippedIds = (rawRoles || [])
    .filter((r) => !r.is_permanent && r.expires_at && new Date(r.expires_at) <= now && r.is_equipped)
    .map((r) => r.id);
  if (expiredEquippedIds.length > 0) {
    await supabase.from('user_roles').update({ is_equipped: false, equipped_slot: null }).in('id', expiredEquippedIds);
  }

  const stripTags = (s) => String(s || '').replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, '').replace(/\s+/g, ' ').trim();
  const clampOpt = (s, maxLen = 100) => {
    const clean = stripTags(s);
    if (clean.length <= maxLen) return clean;
    return `${clean.slice(0, Math.max(1, maxLen - 3)).trimEnd()}...`;
  };

  const allActiveRoles = (rawRoles || [])
    .filter((r) => r.is_permanent || !r.expires_at || new Date(r.expires_at) > now)
    .map((r) => {
      const roleMeta = ROLE_BY_ID[r.role_id];
      const lvlMilestone = !roleMeta ? LEVEL_ROLE_MILESTONES.find((m) => m.roleId === r.role_id) : null;
      const lvlCfg = lvlMilestone ? LEVEL_ROLE_BUFF_CONFIG.find((c) => c.level === lvlMilestone.level) : null;
      let rarityKey = roleMeta?.rarity_key || 'common';
      let rarity = roleMeta?.rarity || 'Phàm Phẩm';
      let discordPerms = roleMeta?.discord_perms || null;
      let detailedBuff = roleMeta ? (ROLE_BUFF_CONFIG[r.role_id] ? formatRoleBuffDetailedText(r.role_id) : null) : null;
      let compactSummary = stripTags(roleMeta?.perk || r.role_perk || '');

      if (lvlMilestone) {
        const lvl = lvlMilestone.level;
        rarityKey = lvl >= 100 ? 'mythic' : lvl >= 60 ? 'epic' : lvl >= 20 ? 'rare' : 'common';
        rarity = `Cảnh Giới (Lv.${lvl})`;
        discordPerms = LEVEL_ROLE_DISCORD_PERMS[lvl] || null;
        const cParts = [];
        if (discordPerms) cParts.push(discordPerms.split(' (')[0]);
        if (lvlCfg) {
          const bParts = [];
          if (lvlCfg.expPct) {
            bParts.push(`+${lvlCfg.expPct}% EXP (Chat, Voice & /job)`);
            cParts.push(`+${lvlCfg.expPct}% EXP`);
          }
          if (lvlCfg.dailyLtPct) {
            bParts.push(`+${lvlCfg.dailyLtPct}% Daily LT (+${lvlCfg.dailyLtPct}% /daily & +${Math.round(lvlCfg.dailyLtPct * 0.25)}% /job)`);
            cParts.push(`+${lvlCfg.dailyLtPct}% Daily LT`);
          }
          if (lvlCfg.petPowerPct) {
            bParts.push(`+${lvlCfg.petPowerPct}% Chiến Lực Pet (ATK/DEF/SPD)`);
            cParts.push(`+${lvlCfg.petPowerPct}% Pet`);
          }
          detailedBuff = bParts.length ? bParts.join(' • ') : null;
        }
        compactSummary = cParts.join(' • ') || compactSummary;
      }

      const hasDiscordPerms = Boolean(discordPerms && !discordPerms.startsWith('Không cấp quyền'));
      const remMs = r.is_permanent ? Infinity : (r.expires_at ? Math.max(0, new Date(r.expires_at).getTime() - now.getTime()) : 0);
      const durationLabel = r.is_permanent
        ? 'Vĩnh Viễn'
        : (r.expires_at ? formatDurationDaysHours(remMs) : formatRoleDurationLabel(r, now));
      return {
        ...r,
        role_name: roleMeta?.name || lvlMilestone?.name || r.role_name,
        rarity_key: rarityKey,
        rarity,
        perk: roleMeta?.perk || r.role_perk || '',
        compact_summary: compactSummary,
        discord_perms: hasDiscordPerms ? discordPerms : null,
        detailed_buff: detailedBuff,
        icon: roleMeta ? roleIconEmoji(r.role_id) : roleTierEmoji(rarityKey),
        duration_label: durationLabel,
        remaining_ms: remMs,
      };
    });

  const maxSlots = getMaxRoleSlotsByLevel(user.level || 1);
  const equippedRoleIds = allActiveRoles
    .filter((r) => r.is_equipped && (r.equipped_slot === null || r.equipped_slot === undefined || Number(r.equipped_slot) <= maxSlots))
    .map((r) => r.role_id);
  const activeBuffs = computeRoleBuffTotalsFromList(equippedRoleIds, user.level || 1);

  const filterMode = String(options.filter || 'all').trim().toLowerCase();
  const sortMode = String(options.sort || 'equipped_desc').trim().toLowerCase();

  let roles = [...allActiveRoles];
  if (filterMode === 'equipped') roles = roles.filter((r) => r.is_equipped);
  else if (filterMode === 'unequipped') roles = roles.filter((r) => !r.is_equipped);
  else if (filterMode === 'permanent') roles = roles.filter((r) => r.is_permanent);
  else if (filterMode === 'timed') roles = roles.filter((r) => !r.is_permanent);

  roles.sort((a, b) => {
    const ra = RARITY_RANK[a.rarity_key] || 1;
    const rb = RARITY_RANK[b.rarity_key] || 1;
    if (sortMode === 'rarity_desc') {
      return (rb - ra) || ((b.is_equipped ? 1 : 0) - (a.is_equipped ? 1 : 0)) || String(a.role_name).localeCompare(String(b.role_name));
    }
    if (sortMode === 'expiry_asc') {
      return (a.remaining_ms - b.remaining_ms) || (rb - ra);
    }
    return ((b.is_equipped ? 1 : 0) - (a.is_equipped ? 1 : 0)) || ((Number(a.equipped_slot) || 99) - (Number(b.equipped_slot) || 99)) || (rb - ra);
  });

  const equippedCount = allActiveRoles.filter((r) => r.is_equipped).length;
  const convertibleRoles = getConvertibleSourceRoles(allActiveRoles, now);

  const ownedPowerRolesSorted = allActiveRoles
    .filter((r) => Boolean(ROLE_BY_ID[r.role_id]))
    .sort((a, b) => (
      ((b.is_equipped ? 1 : 0) - (a.is_equipped ? 1 : 0))
      || ((Number(a.equipped_slot) || 99) - (Number(b.equipped_slot) || 99))
      || ((RARITY_RANK[b.rarity_key] || 1) - (RARITY_RANK[a.rarity_key] || 1))
      || (b.remaining_ms - a.remaining_ms)
      || String(a.role_name).localeCompare(String(b.role_name), 'vi')
    ));

  const ownedOptions = ownedPowerRolesSorted.slice(0, 24).map((r) => {
    const prefix = r.is_equipped ? `[Đang Đeo #${r.equipped_slot ?? '?'}] ` : '';
    const actionHint = r.is_equipped ? 'Bấm để Tháo' : 'Bấm để Đeo';
    return {
      label: clampOpt(`${prefix}${r.role_name}`, 100),
      value: String(r.role_id),
      description: clampOpt(`${r.rarity} • ${r.duration_label} • ${actionHint}`, 100),
    };
  });

  const convertibleOptions = convertibleRoles.slice(0, 24).map((r) => ({
    label: clampOpt(r.role_name, 100),
    value: String(r.role_id),
    description: clampOpt(`${r.rarity} • Còn ${r.duration_label} • Chiết hạn 2:1 cùng cấp`, 100),
  }));

  const paged = paginateFormattedLines(
    roles,
    (r) => {
      const slotTag = r.is_equipped ? ` • **Slot #${r.equipped_slot}/${maxSlots}**` : '';
      const head = `• ${r.icon} **${r.role_name}** \`${r.role_id}\`${slotTag}`;
      const sub = `\u00A0\u00A0↳ ${r.rarity} • ${r.duration_label}${r.compact_summary ? ` • ${r.compact_summary}` : ''}`;
      return `${head}\n${sub}`;
    },
    { page: options.page || 1, pageSize: 10, maxChars: 3350 },
  );

  const prevPage = paged.page > 1 ? paged.page - 1 : paged.totalPages;
  const nextPage = paged.page < paged.totalPages ? paged.page + 1 : 1;

  const lines = [...paged.lines];
  if (paged.totalPages > 1) {
    lines.push(`-# *Trang ${paged.page}/${paged.totalPages} — Bấm **Trang Trước / Trang Sau** hoặc gõ \`/roles trang:${nextPage}\`.*`);
  }
  if (lines.length) {
    lines.push(`-# *Chi tiết các gói quyền (Full Voice/Chat...) & phạm vi Buff xem tại \`/wiki chuyen_muc:roles\` hoặc \`/info <tên role>\`.*`);
  } else {
    lines.push('• Chưa có Role Quyền Năng nào khớp bộ lọc. Mua tại `/shop` hoặc quay `/roll loai:role`!');
  }

  const activeBuffParts = [];
  if (activeBuffs.expBonusPct) activeBuffParts.push(`+${activeBuffs.expBonusPct}% EXP`);
  if (activeBuffs.dailyLtBonusPct) activeBuffParts.push(`+${activeBuffs.dailyLtBonusPct}% Daily LT`);
  if (activeBuffs.farmLtBonusPct) activeBuffParts.push(`+${activeBuffs.farmLtBonusPct}% LT /farm`);
  if (activeBuffs.quanliLtBonusPct) activeBuffParts.push(`+${activeBuffs.quanliLtBonusPct}% LT /quanli`);
  if (activeBuffs.explorerLtBonusPct) activeBuffParts.push(`+${activeBuffs.explorerLtBonusPct}% LT /explorer`);
  if (activeBuffs.petPowerBonusPct) activeBuffParts.push(`+${activeBuffs.petPowerBonusPct}% Chiến Lực Pet`);
  if (activeBuffs.shopDiscountPct) activeBuffParts.push(`-${activeBuffs.shopDiscountPct}% Shop`);
  if (activeBuffs.gachaDiscountPct) activeBuffParts.push(`-${activeBuffs.gachaDiscountPct}% /roll`);
  const activeBuffSummary = activeBuffParts.length ? activeBuffParts.join(' • ') : 'Chưa kích hoạt buff số';

  return {
    success: true,
    user: {
      user_id: cleanId,
      username: user.username,
      level: user.level,
      max_role_slots: maxSlots,
    },
    filter: filterMode,
    sort: sortMode,
    page: paged.page,
    total_pages: paged.totalPages,
    prev_page: prevPage,
    next_page: nextPage,
    page_size: 10,
    total_count: roles.length,
    equipped_count: equippedCount,
    max_role_slots: maxSlots,
    convertible_count: convertibleRoles.length,
    has_convertible: convertibleRoles.length > 0 ? 'true' : 'false',
    owned_options: ownedOptions,
    convertible_options: convertibleOptions,
    active_buffs: activeBuffs,
    roles,
    filter_summary: `Slot: **${equippedCount}/${maxSlots}** • Lọc: **${filterMode}** • Tổng: **${roles.length}** • Trang **${paged.page}/${paged.totalPages}**\n\u00A0\u00A0↳ Tổng Buff Role (gồm Cảnh Giới): ${activeBuffSummary}`,
    summary: lines.join('\n'),
  };
}

function findBackgroundMatch(rawQuery) {
  const q = String(rawQuery || '').trim();
  if (!q) return null;
  if (BACKGROUND_BY_ID[q]) return BACKGROUND_BY_ID[q];
  const normQ = normalizeTargetText(q);
  const foldQ = foldViText(q);
  const stripPathExt = (s) => String(s || '').replace(/^backgrounds\//i, '').replace(/\.[a-z0-9]+$/i, '').toLowerCase();
  const normStrip = stripPathExt(q).toLowerCase();
  return BACKGROUND_CATALOG.find((b) =>
    b.bg_id.toLowerCase() === normQ
    || b.file.toLowerCase() === normQ
    || stripPathExt(b.bg_id) === normStrip
    || stripPathExt(b.file) === normStrip
    || normalizeTargetText(b.name) === normQ
    || (foldQ && foldViText(b.name) === foldQ)) || null;
}

function findFrameKeyMatch(rawQuery) {
  const normQ = normalizeTargetText(rawQuery);
  if (!normQ) return null;
  if (normQ === 'celestial_fox_gold' || normQ === 'frame_celestial_fox_gold') return 'celestial_fox_gold';
  if (AVATAR_FRAME_BY_ID[normQ]) return normQ;
  const candidate = normQ.replace(/^frame_/, '');
  if (AVATAR_FRAME_BY_ID[candidate]) return candidate;
  if (AVATAR_FRAME_BY_ID[`frame_${normQ}`]) return `frame_${normQ}`;
  const foldQ = foldViText(rawQuery);
  const byName = Object.entries(AVATAR_FRAME_BY_ID).find(([, meta]) =>
    normalizeTargetText(meta.name) === normQ
    || (foldQ && foldViText(meta.name) === foldQ));
  return byName ? byName[0] : null;
}

function findDomainEntityMatch(rawQuery) {
  const q = String(rawQuery || '').trim();
  if (!q) return null;
  if (DOMAIN_BY_ID[q]) return DOMAIN_BY_ID[q];
  if (DIVINE_SENSE_BY_ID[q]) return DIVINE_SENSE_BY_ID[q];
  if (DIVINE_REALM_BY_ID[q]) return DIVINE_REALM_BY_ID[q];
  const normQ = normalizeTargetText(q);
  const foldQ = foldViText(q);
  const all = [
    ...Object.values(DOMAIN_BY_ID),
    ...Object.values(DIVINE_SENSE_BY_ID),
    ...Object.values(DIVINE_REALM_BY_ID),
  ];
  return all.find((x) =>
    x.id.toLowerCase() === normQ
    || normalizeTargetText(x.name) === normQ
    || foldViText(x.name) === foldQ) || null;
}

function findCatalogRoleId(rawQuery) {
  const cleaned = String(rawQuery || '').trim().replace(/^<@&(\d+)>$/, '$1');
  if (!cleaned) return null;
  if (/^[0-9]{15,22}$/.test(cleaned)) return cleaned;
  const normQ = normalizeTargetText(cleaned);
  const pools = [...Object.values(ROLE_BY_ID), ...Object.values(SHOP_ROLE_BY_ID)];
  const matched = pools.find((r) => r.role_id === cleaned || normalizeTargetText(r.name) === normQ);
  return matched ? matched.role_id : null;
}

const SPECIAL_RESET_CARD_MATCHERS = [
  ['unique_forge_reset_card', ['thetaytrandungluyen', 'taytrandungluyen']],
  ['team_tower_reset_card', ['thetaytuytamthu', 'taytuytamthu', 'theresetthap3v3', 'resetthap3v3']],
  ['dungeon_reset_card', ['thekhaimobicanh', 'khaimobicanh', 'theresetdungeon', 'resetdungeon', 'resetbicanh']],
  ['tournament_reset_card', ['thechieuchienvangioi', 'chieuchienvangioi', 'thekhieuchienvangioi', 'khieuchienvangioi', 'theresettournament', 'resettournament', 'resetdautruong']],
];

function resolveSpecialResetCardId(emojiNormalized, normEmoji, foldedCompact) {
  for (const [cardId, needles] of SPECIAL_RESET_CARD_MATCHERS) {
    if (emojiNormalized === cardId) return cardId;
    if (needles.some((n) => normEmoji.includes(n) || foldedCompact.includes(n))) return cardId;
  }
  return null;
}

async function dispatchSpecialResetCard(cleanId, cardId, payload) {
  if (Number(payload?.quantity || 1) > 1) {
    return {
      success: false,
      status: 400,
      error: 'SINGLE_USE_ONLY',
      category: 'consumable',
      message: `Vật phẩm \`${cardId}\` chỉ hỗ trợ dùng từng cái một (\`so_luong: 1\`).`,
    };
  }
  const clientOpt = payload.supabase !== undefined ? payload.supabase : (supabase !== _supabase ? supabase : undefined);
  const callOpts = {
    ...(clientOpt !== undefined ? { supabase: clientOpt } : {}),
    ...(payload.now !== undefined ? { now: payload.now } : {}),
  };
  if (cardId === 'unique_forge_reset_card') {
    const { useUniqueForgeResetCard } = await import('./uniqueForgeService.js');
    return { ...(await useUniqueForgeResetCard(cleanId, callOpts)), category: 'consumable' };
  }
  if (cardId === 'team_tower_reset_card') {
    const { resetTeamTowerAttempts } = await import('./teamTowerService.js');
    return { ...(await resetTeamTowerAttempts(cleanId, callOpts)), category: 'consumable' };
  }
  if (cardId === 'dungeon_reset_card') {
    const { useDungeonResetCard } = await import('./dungeonService.js');
    return { ...(await useDungeonResetCard(cleanId, callOpts)), category: 'consumable' };
  }
  if (cardId === 'tournament_reset_card') {
    const { useTournamentResetCard } = await import('./tournamentService.js');
    return { ...(await useTournamentResetCard(cleanId, callOpts)), category: 'consumable' };
  }
  return null;
}

export async function equipTarget(userId, payload = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Supabase chưa sẵn sàng.' };

  return withGlobalUserLock(cleanId, async () => {
  const rawCategory = String(payload.category || '').trim().toLowerCase();
  let category = rawCategory === 'auto' ? '' : rawCategory;
  const rawTargetId = String(payload.targetId || '').trim();
  if (!rawTargetId) {
    return {
      success: false,
      status: 400,
      error: 'MISSING_TARGET_ID',
      message: 'Vui lòng nhập **UID**, **Emoji**, **Role ID** hoặc **Tên** món muốn trang bị!',
    };
  }

  const emojiNormalized = normalizeEmojiAwareQuery(rawTargetId);
  const normEmoji = normalizeTargetText(emojiNormalized);
  const foldedCompact = foldViText(emojiNormalized).replace(/\s+/g, '');
  let targetId = (!category || category === 'role' || category === 'title') ? rawTargetId : emojiNormalized;

  const { user } = await ensureUserInitializedWithClient(supabase, cleanId);
  if (!user) return { success: false, status: 500, error: 'USER_INIT_FAILED', message: 'Không thể khởi tạo hồ sơ.' };

  if (category === 'consumable') {
    const { LUCK_POTION_BY_ID } = await import('../data/v16ExpansionCatalog.js');
    const matchedPotion = LUCK_POTION_BY_ID[emojiNormalized]
      || Object.values(LUCK_POTION_BY_ID).find(
        (p) => p.item_id.toLowerCase() === normEmoji || normalizeTargetText(p.name) === normEmoji,
      );
    if (matchedPotion) {
      const { activateLuckPotion } = await import('./luckAndFortuneService.js');
      const potRes = await activateLuckPotion(cleanId, matchedPotion.item_id);
      return { ...potRes, category: 'consumable' };
    }
    if (emojiNormalized === 'abs_enchant_charm' || normEmoji.includes('buatuyetan')) {
      const { activateAbsEnchantCharm } = await import('./luckAndFortuneService.js');
      return { ...(await activateAbsEnchantCharm(cleanId)), category: 'consumable' };
    }
    if (emojiNormalized === 'farm_auto_card' || normEmoji.includes('thetudongchamfarm')) {
      const { activateFarmAutoCard } = await import('./farmService.js');
      return { ...(await activateFarmAutoCard(cleanId)), category: 'consumable' };
    }
    if (emojiNormalized === 'farm_growth_med' || normEmoji.includes('thuockichthichtangtruong')) {
      const { useFarmGrowthMed } = await import('./farmService.js');
      return { ...(await useFarmGrowthMed(cleanId)), category: 'consumable' };
    }
    if (emojiNormalized === 'farm_yield_starch' || normEmoji.includes('bottangsanluong')) {
      const { useFarmYieldStarch } = await import('./farmService.js');
      return { ...(await useFarmYieldStarch(cleanId)), category: 'consumable' };
    }
    if (emojiNormalized === 'unique_selector_card' || normEmoji.includes('thetrieuhoidocnhat')) {
      const [{ openUniqueSelectorCard }, { normalizeUseCategory }] = await Promise.all([
        import('./specialShopService.js'),
        import('./useService.js'),
      ]);
      const normCat = normalizeUseCategory(payload.extra_text || 'pet');
      return { ...(await openUniqueSelectorCard(cleanId, normCat, payload.quantity || 1)), category: 'consumable' };
    }
    if (emojiNormalized === 'mythic_selector_card' || normEmoji.includes('thechonthanthoai')) {
      const [{ openMythicSelectorCard }, { normalizeUseCategory }] = await Promise.all([
        import('./specialShopService.js'),
        import('./useService.js'),
      ]);
      const normCat = normalizeUseCategory(payload.extra_text || 'pet');
      return { ...(await openMythicSelectorCard(cleanId, normCat, payload.quantity || 1)), category: 'consumable' };
    }
    if (emojiNormalized === 'pet_bond_card' || normEmoji.includes('thethiencamlinhthu')) {
      const { usePetBondCard } = await import('./petBondService.js');
      return { ...(await usePetBondCard(cleanId, payload.quantity || 1)), category: 'consumable' };
    }
    const matchedResetCardId = resolveSpecialResetCardId(emojiNormalized, normEmoji, foldedCompact);
    if (matchedResetCardId) {
      return dispatchSpecialResetCard(cleanId, matchedResetCardId, payload);
    }
  }

  if (!category) {
    const { LUCK_POTION_BY_ID } = await import('../data/v16ExpansionCatalog.js');
    const matchedPotion = LUCK_POTION_BY_ID[emojiNormalized]
      || Object.values(LUCK_POTION_BY_ID).find(
        (p) => p.item_id.toLowerCase() === normEmoji || normalizeTargetText(p.name) === normEmoji,
      );
    if (matchedPotion) {
      const { activateLuckPotion } = await import('./luckAndFortuneService.js');
      const potRes = await activateLuckPotion(cleanId, matchedPotion.item_id);
      return { ...potRes, category: 'consumable' };
    }
    if (emojiNormalized === 'abs_enchant_charm') {
      const { activateAbsEnchantCharm } = await import('./luckAndFortuneService.js');
      return { ...(await activateAbsEnchantCharm(cleanId)), category: 'consumable' };
    }
    if (emojiNormalized === 'farm_auto_card') {
      const { activateFarmAutoCard } = await import('./farmService.js');
      return { ...(await activateFarmAutoCard(cleanId)), category: 'consumable' };
    }
    if (emojiNormalized === 'farm_growth_med') {
      const { useFarmGrowthMed } = await import('./farmService.js');
      return { ...(await useFarmGrowthMed(cleanId)), category: 'consumable' };
    }
    if (emojiNormalized === 'farm_yield_starch') {
      const { useFarmYieldStarch } = await import('./farmService.js');
      return { ...(await useFarmYieldStarch(cleanId)), category: 'consumable' };
    }
    if (emojiNormalized === 'unique_selector_card') {
      const [{ openUniqueSelectorCard }, { normalizeUseCategory }] = await Promise.all([
        import('./specialShopService.js'),
        import('./useService.js'),
      ]);
      const normCat = normalizeUseCategory(payload.extra_text || 'pet');
      return { ...(await openUniqueSelectorCard(cleanId, normCat, payload.quantity || 1)), category: 'consumable' };
    }
    if (emojiNormalized === 'mythic_selector_card') {
      const [{ openMythicSelectorCard }, { normalizeUseCategory }] = await Promise.all([
        import('./specialShopService.js'),
        import('./useService.js'),
      ]);
      const normCat = normalizeUseCategory(payload.extra_text || 'pet');
      return { ...(await openMythicSelectorCard(cleanId, normCat, payload.quantity || 1)), category: 'consumable' };
    }
    if (emojiNormalized === 'pet_bond_card') {
      const { usePetBondCard } = await import('./petBondService.js');
      return { ...(await usePetBondCard(cleanId, payload.quantity || 1)), category: 'consumable' };
    }
    const matchedResetCardId = resolveSpecialResetCardId(emojiNormalized, normEmoji, foldedCompact);
    if (matchedResetCardId) {
      return dispatchSpecialResetCard(cleanId, matchedResetCardId, payload);
    }
    const titleMatch = rawTargetId.match(/^title\s*:\s*(.+)$/i);
    if (titleMatch) {
      category = 'title';
      targetId = titleMatch[1].trim();
    } else if (EQUIPMENT_BY_ID[emojiNormalized]) {
      category = 'item';
      targetId = emojiNormalized;
    } else {
      const matchedItem = Object.values(EQUIPMENT_BY_ID).find(
        (x) => x.item_id.toLowerCase() === normEmoji || normalizeTargetText(x.item_name) === normEmoji,
      );
      if (matchedItem) {
        category = 'item';
        targetId = matchedItem.item_id;
      } else {
        const matchedDom = findDomainEntityMatch(emojiNormalized);
        if (matchedDom) {
          const { equipDomainEntity } = await import('./domainService.js');
          const domRes = await equipDomainEntity(cleanId, matchedDom.id);
          return { ...domRes, category: 'domain' };
        }
        const matchedPet = PET_BY_TYPE[emojiNormalized] || Object.values(PET_BY_TYPE).find(
          (p) => p.pet_type.toLowerCase() === normEmoji || normalizeTargetText(p.pet_name) === normEmoji,
        );
        if (matchedPet) {
          const petRes = await setActivePet(cleanId, matchedPet.pet_type);
          return { ...petRes, category: 'pet' };
        }
        const matchedBg = findBackgroundMatch(emojiNormalized) || findBackgroundMatch(rawTargetId);
        if (matchedBg) {
          category = 'background';
          targetId = matchedBg.bg_id;
        } else {
          const matchedFrame = findFrameKeyMatch(emojiNormalized) || findFrameKeyMatch(rawTargetId);
          if (matchedFrame) {
            category = 'frame';
            targetId = matchedFrame;
          } else {
            const matchedRoleId = findCatalogRoleId(rawTargetId);
            if (matchedRoleId) {
              category = 'role';
              targetId = matchedRoleId;
            } else {
              const { data: userRoles } = await supabase.from('user_roles').select('role_id, role_name').eq('user_id', cleanId);
              const normRaw = normalizeTargetText(rawTargetId);
              const dbRole = (userRoles || []).find((r) => r.role_id === rawTargetId || normalizeTargetText(r.role_name) === normRaw);
              if (dbRole) {
                category = 'role';
                targetId = dbRole.role_id;
              } else {
                return {
                  success: false,
                  status: 404,
                  error: 'TARGET_NOT_FOUND',
                  message: `Không tìm thấy UID / Emoji / Tên \`${rawTargetId}\` khớp Pháp Bảo, Linh Vực, Linh Thú, Role, Ảnh Nền hay Khung Viền nào.\n• *(Muốn đổi danh hiệu, hãy gõ \`/equip ma_id:title:Tên Mới\`)*`,
                };
              }
            }
          }
        }
      }
    }
  } else {
    if (category === 'item' && !EQUIPMENT_BY_ID[targetId]) {
      const byName = Object.values(EQUIPMENT_BY_ID).find((x) => x.item_id.toLowerCase() === normEmoji || normalizeTargetText(x.item_name) === normEmoji);
      if (byName) targetId = byName.item_id;
    } else if (category === 'cosmetic') {
      const bg = findBackgroundMatch(targetId) || findBackgroundMatch(rawTargetId);
      if (bg) {
        category = 'background';
        targetId = bg.bg_id;
      } else {
        const fk = findFrameKeyMatch(targetId) || findFrameKeyMatch(rawTargetId);
        if (fk) {
          category = 'frame';
          targetId = fk;
        } else {
          const notFoundMsg = `Không tìm thấy Khung Viền hoặc Ảnh Nền khớp \`${rawTargetId}\`. Hãy xem mã ID đang sở hữu trong \`/frames\` (hoặc gõ \`default\` / \`default_background.png\` để về mặc định).`;
          return {
            success: false,
            status: 404,
            error: 'COSMETIC_NOT_FOUND',
            title: `${uiEm('ui_warn')} KHÔNG TÌM THẤY NGOẠI TRANG`,
            color: '#ef4444',
            description: notFoundMsg,
            message: notFoundMsg,
          };
        }
      }
    } else if (category === 'background') {
      const bg = findBackgroundMatch(targetId) || findBackgroundMatch(rawTargetId);
      if (bg) targetId = bg.bg_id;
    } else if (category === 'frame') {
      const fk = findFrameKeyMatch(targetId) || findFrameKeyMatch(rawTargetId);
      if (fk) targetId = fk;
    } else if (category === 'domain') {
      const { equipDomainEntity } = await import('./domainService.js');
      const domRes = await equipDomainEntity(cleanId, emojiNormalized);
      return { ...domRes, category: 'domain' };
    } else if (category === 'pet') {
      const petRes = await setActivePet(cleanId, emojiNormalized);
      return { ...petRes, category: 'pet' };
    } else if (category === 'role') {
      const resolvedRole = findCatalogRoleId(targetId);
      if (resolvedRole) targetId = resolvedRole;
    }
  }

  if (category === 'item') {
    const { withLoadoutLock, checkActiveLoadoutExplorerLock, syncActiveLoadoutFromCurrentGear } = await import('./loadoutService.js');
    return withLoadoutLock(cleanId, async () => {
      const loadoutLock = await checkActiveLoadoutExplorerLock(cleanId);
      if (loadoutLock.locked) {
        return { success: false, status: 400, error: loadoutLock.error, message: loadoutLock.message };
      }

      const itemMeta = EQUIPMENT_BY_ID[targetId];
      if (!itemMeta) return { success: false, status: 404, error: 'ITEM_NOT_FOUND', message: `Không tìm thấy pháp bảo '${targetId}'.` };

      const { data: own } = await supabase
        .from('user_pet_items')
        .select('id, equipped_to_pet, slot, quantity')
        .eq('user_id', cleanId)
        .eq('item_id', targetId)
        .maybeSingle();

      if (!own) return { success: false, status: 404, error: 'ITEM_NOT_OWNED', message: `Bạn chưa sở hữu **${itemMeta.item_name}**.` };

      const busyExp = await getUserBusyExplorationAssets(cleanId);
      if (busyExp?.isExploring && busyExp.busyEquipIds.has(targetId) && Number(own.quantity || 1) <= 1) {
        return {
          success: false,
          status: 400,
          error: 'ITEM_BUSY_EXPLORING',
          message: `${uiEm('ui_compass_dir')} Pháp bảo **${itemMeta.item_name}** hiện đang theo Linh Thú đi **Khám Phá Bản Đồ** (\`/explorer\`) nên tạm khóa! Hãy gắn món khác đang rảnh hoặc chờ chuyến khám phá hoàn tất.`,
        };
      }

      const { data: activePet } = await supabase
        .from('user_pets')
        .select('pet_type, pet_name')
        .eq('user_id', cleanId)
        .eq('is_active', true)
        .limit(1)
        .maybeSingle();

      const targetPetType = activePet?.pet_type || 'hoa_thach_nham_nham';

      // Tháo mọi món cùng slot (weapon/gem/soul) trước
      const sameTypeIds = Object.values(EQUIPMENT_BY_ID)
        .filter((x) => x.item_type === itemMeta.item_type)
        .map((x) => x.item_id);

      const { data: prevSlotItems } = await supabase
        .from('user_pet_items')
        .select('id, equipped_to_pet, slot')
        .eq('user_id', cleanId)
        .in('item_id', sameTypeIds);
      const prevEquippedRows = (prevSlotItems || []).filter((r) => r && (r.equipped_to_pet || r.slot));

      const { error: unequipPrevErr } = await supabase
        .from('user_pet_items')
        .update({ equipped_to_pet: null, slot: null })
        .eq('user_id', cleanId)
        .in('item_id', sameTypeIds);
      if (unequipPrevErr) {
        return { success: false, status: 500, error: 'EQUIP_ITEM_FAILED', message: 'Không thể tháo Pháp Bảo cũ cùng ô lúc này. Vui lòng thử lại!' };
      }

      const { error: equipNewErr } = await supabase
        .from('user_pet_items')
        .update({ equipped_to_pet: targetPetType, slot: itemMeta.item_type })
        .eq('id', own.id);
      if (equipNewErr) {
        for (const prev of prevEquippedRows) {
          try {
            await supabase
              .from('user_pet_items')
              .update({ equipped_to_pet: prev.equipped_to_pet || targetPetType, slot: prev.slot || itemMeta.item_type })
              .eq('id', prev.id);
          } catch {
            // best-effort rollback
          }
        }
        return { success: false, status: 500, error: 'EQUIP_ITEM_FAILED', message: 'Không thể trang bị Pháp Bảo lúc này. Đã giữ nguyên trạng thái cũ!' };
      }

      const syncedRow = await syncActiveLoadoutFromCurrentGear(cleanId).catch(() => null);
      invalidateInventoryCache(cleanId);
      const activeSlot = [1, 2, 3].includes(Number(syncedRow?.slot_index))
        ? Number(syncedRow.slot_index)
        : ([1, 2, 3].includes(Number(user?.active_loadout_slot)) ? Number(user.active_loadout_slot) : 1);

      return {
        success: true,
        category: 'item',
        equipped_id: targetId,
        slot: itemMeta.item_type,
        equipped_to_pet: targetPetType,
        active_loadout_slot: activeSlot,
        message: `${itemEmoji(targetId, em('su_crossed_swords'))} Đã trang bị vào **Bộ ${activeSlot}**: **${itemMeta.item_name}** (${itemMeta.item_type.toUpperCase()}) cho **${activePet?.pet_name || targetPetType}**!`.trim(),
      };
    });
  }

  if (category === 'role') {
    const { data: userRoles } = await supabase
      .from('user_roles')
      .select('*')
      .eq('user_id', cleanId);

    const now = new Date();
    const expiredEquippedIds = (userRoles || [])
      .filter((r) => !r.is_permanent && r.expires_at && new Date(r.expires_at) <= now && r.is_equipped)
      .map((r) => r.id);
    if (expiredEquippedIds.length > 0) {
      await supabase.from('user_roles').update({ is_equipped: false, equipped_slot: null }).in('id', expiredEquippedIds);
    }

    const normTarget = normalizeTargetText(targetId);
    const targetRole = (userRoles || []).find((r) =>
      r.role_id === targetId || r.role_name === targetId || normalizeTargetText(r.role_name) === normTarget);
    if (!targetRole) {
      return { success: false, status: 404, error: 'ROLE_NOT_OWNED', message: 'Bạn chưa sở hữu Role Quyền Năng này trong túi.' };
    }
    if (!targetRole.is_permanent && targetRole.expires_at && new Date(targetRole.expires_at) <= now) {
      return { success: false, status: 400, error: 'ROLE_EXPIRED', message: `Role **${targetRole.role_name}** đã hết hạn sử dụng.` };
    }
    if (targetRole.is_equipped) {
      return { success: true, category: 'role', already_equipped: true, add_role_id: targetRole.role_id, message: `Role **${targetRole.role_name}** đang được trang bị sẵn ở slot #${targetRole.equipped_slot}.` };
    }

    const maxSlots = getMaxRoleSlotsByLevel(user.level || 1);
    const usedSlots = new Set(
      (userRoles || [])
        .filter((r) => r.is_equipped && r.equipped_slot && (r.is_permanent || !r.expires_at || new Date(r.expires_at) > now))
        .map((r) => Number(r.equipped_slot)),
    );
    let freeSlot = null;
    for (let s = 1; s <= maxSlots; s += 1) {
      if (!usedSlots.has(s)) { freeSlot = s; break; }
    }
    if (!freeSlot) {
      return {
        success: false,
        status: 400,
        error: 'NO_FREE_ROLE_SLOT',
        message: `Đã dùng hết **${maxSlots}/${maxSlots}** Slot Role của cảnh giới hiện tại. Hãy tháo bớt bằng \`/unequip\`!`,
      };
    }

    await supabase
      .from('user_roles')
      .update({ is_equipped: true, equipped_slot: freeSlot })
      .eq('id', targetRole.id);

    return {
      success: true,
      category: 'role',
      slot: freeSlot,
      add_role_id: targetRole.role_id,
      role_name: targetRole.role_name,
      message: `${em('su_medal_role')} Đã trang bị **${targetRole.role_name}** vào Slot #${freeSlot}/${maxSlots}!`,
    };
  }

  if (category === 'background') {
    const bg = BACKGROUND_BY_ID[targetId];
    if (!bg) return { success: false, status: 404, error: 'BG_NOT_FOUND', message: `Không tìm thấy Background '${targetId}'.` };

    if (bg.price > 0 || bg.is_hon_nguyen_exclusive || bg.source === 'uocnguyen_shop') {
      if (cleanId !== FUYUMI_USER_ID) {
        const { data: ownBg } = await supabase
          .from('user_inventory')
          .select('quantity')
          .eq('user_id', cleanId)
          .eq('item_id', bg.bg_id)
          .maybeSingle();
        if (!ownBg || ownBg.quantity < 1) {
          return {
            success: false,
            status: 403,
            error: 'BG_NOT_OWNED',
            message: bg.is_hon_nguyen_exclusive
              ? `Bạn chưa mở khóa nền **${bg.name}**. Hãy đột phá **Tối Thượng Hồn Nguyên** trong \`/tienhoa\` để nhận vĩnh viễn!`
              : `Bạn chưa mở khóa nền **${bg.name}**. Hãy mua trong \`/shop\`!`,
          };
        }
      }
    }

    await supabase
      .from('users')
      .update({ background_url: bg.file, updated_at: new Date().toISOString() })
      .eq('user_id', cleanId);

    return {
      success: true,
      category: 'background',
      background_url: bg.file,
      message: `${em('frame_unlock_token')} Đã đổi ảnh nền Profile & Rank sang **${bg.name}**!`,
    };
  }

  if (category === 'frame') {
    const frameKey = targetId.toLowerCase();
    if (frameKey === 'celestial_fox_gold') {
      if (cleanId !== FUYUMI_USER_ID) {
        return { success: false, status: 403, error: 'EXCLUSIVE_FRAME', message: 'Khung viền **Cửu Vĩ Hoàng Kim** là đặc quyền độc tôn của Tiểu thư Fuyumi!' };
      }
      await supabase.from('users').update({ avatar_frame: 'celestial_fox_gold', updated_at: new Date().toISOString() }).eq('user_id', cleanId);
      return { success: true, category: 'frame', avatar_frame: 'celestial_fox_gold', message: `${em('frame_unlock_token')} Đã trang bị khung viền **Cửu Vĩ Hoàng Kim**!` };
    }

    const frameMeta = AVATAR_FRAME_BY_ID[frameKey];
    if (!frameMeta) {
      return {
        success: false,
        status: 404,
        error: 'FRAME_NOT_FOUND',
        title: `${uiEm('ui_warn')} KHÔNG TÌM THẤY KHUNG VIỀN`,
        color: '#ef4444',
        message: `Không tìm thấy khung viền \`${targetId}\`. Hãy xem mã ID các khung đang sở hữu trong \`/frames\` (hoặc gõ \`default\` để về mặc định).`,
      };
    }

    if (frameKey === 'default') {
      await supabase.from('users').update({ avatar_frame: 'default', updated_at: new Date().toISOString() }).eq('user_id', cleanId);
      return { success: true, category: 'frame', avatar_frame: 'default', message: `${em('frame_unlock_token', em('su_sparkle'))} Đã khôi phục khung viền Avatar mặc định theo cảnh giới.` };
    }

    const LEGACY_GRANTED_FRAMES = new Set(['frame_royal_legacy', 'jade_lotus', 'amethyst_celestial', 'crimson_phoenix', 'frost_crystal']);
    const isOwnerBypass = cleanId === FUYUMI_USER_ID;

    if (!isOwnerBypass) {
      const [{ data: ownedFrame }, { data: legacyUnlock }, { data: legacyToken }] = await Promise.all([
        supabase.from('user_frames').select('frame_id').eq('user_id', cleanId).eq('frame_id', frameKey).maybeSingle(),
        supabase.from('user_inventory').select('quantity').eq('user_id', cleanId).eq('item_id', `frame_${frameKey}`).gt('quantity', 0).maybeSingle(),
        supabase.from('user_inventory').select('quantity').eq('user_id', cleanId).eq('item_id', 'frame_unlock_token').gt('quantity', 0).maybeSingle(),
      ]);

      const hasAccess = Boolean(ownedFrame || legacyUnlock || (legacyToken && LEGACY_GRANTED_FRAMES.has(frameKey)));
      if (!hasAccess) {
        const notOwnedMsg = frameMeta.is_bond_exclusive
          ? `Bạn chưa mở khóa **${frameMeta.name}**! Hãy Tiến Hóa Chân Thần & đạt **Thiện Cảm Bậc 10/10** trong \`/pet\` để nhận vĩnh viễn khung này.`
          : frameMeta.is_merchant_exclusive
            ? `Bạn chưa mở khóa **${frameMeta.name}**! Hãy sưu tầm đủ Khách Quý trong Sổ Khách Quý của \`/quanli\` để mở khóa khung này.`
            : frameMeta.frame_id === 'frame_van_thu_chi_ton'
              ? `Bạn chưa mở khóa **${frameMeta.name}**! Hãy chinh phục **Tầng 300 Tam Thú Thần Tháp** để nhận vĩnh viễn khung này.`
              : (frameMeta.source === 'special_shop' || Number(frameMeta.price_tt || 0) > 0)
                ? `Bạn chưa sở hữu Viền Avatar **${frameMeta.name}**! Hãy đổi tại /shop_dacbiet (${Number(frameMeta.price_tt || 0)} TT) ${em('red_gold_crystal')}.`
                : frameMeta.unlock_desc
                  ? `Bạn chưa mở khóa **${frameMeta.name}**! ${frameMeta.unlock_desc}`
                  : `Bạn chưa sở hữu Viền Avatar **${frameMeta.name}**! Hãy vào \`/shop\` → **Quầy Viền Avatar** để mua (${Number(frameMeta.price || 0).toLocaleString('vi-VN')} ${em('su_linhthach')}).`;
        return {
          success: false,
          status: 403,
          error: 'FRAME_NOT_OWNED',
          title: `${uiEm('ui_lock')} CHƯA SỞ HỮU KHUNG VIỀN`,
          color: '#ef4444',
          message: notOwnedMsg,
        };
      }
      if (!ownedFrame) {
        await supabase.from('user_frames').upsert({
          user_id: cleanId,
          frame_id: frameKey,
          purchased_at: new Date().toISOString(),
        }, { onConflict: 'user_id,frame_id' });
      }
    }

    await supabase
      .from('users')
      .update({ avatar_frame: frameKey, updated_at: new Date().toISOString() })
      .eq('user_id', cleanId);

    return {
      success: true,
      category: 'frame',
      avatar_frame: frameKey,
      message: `${em('frame_unlock_token', em('su_sparkle'))} Đã trang bị khung Avatar **${frameMeta.name}** trên \`/profile\`, \`/rank\`, \`/battle\` & \`/linhmach\`!`,
    };
  }

  if (category === 'title') {
    const cleanTitle = targetId.replace(/[<>`\r\n]/g, '').replace(/\s+/g, ' ').trim();
    if (cleanTitle.length < 2 || cleanTitle.length > 36) {
      return { success: false, status: 400, error: 'INVALID_TITLE', message: 'Danh hiệu phải dài từ **2 đến 36 ký tự**.' };
    }

    const { data: cardRow } = await supabase
      .from('user_inventory')
      .select('quantity')
      .eq('user_id', cleanId)
      .eq('item_id', 'title_rename_card')
      .maybeSingle();

    if (!cardRow || Number(cardRow.quantity || 0) < 1) {
      return {
        success: false,
        status: 403,
        error: 'TITLE_CARD_REQUIRED',
        message: 'Bạn cần **1 Thẻ Đổi Danh Hiệu Tu Tiên** (`title_rename_card`) trong `/shop` để đổi danh hiệu!',
      };
    }

    const nowIso = new Date().toISOString();
    const cardRes = await adjustInventoryQtyAtomic(cleanId, 'title_rename_card', 'consumable', -1);
    if (!cardRes.ok) {
      return {
        success: false,
        status: 403,
        error: 'TITLE_CARD_REQUIRED',
        message: 'Bạn cần **1 Thẻ Đổi Danh Hiệu Tu Tiên** (`title_rename_card`) trong `/shop` để đổi danh hiệu!',
      };
    }
    const { error: titleUpdErr } = await supabase
      .from('users')
      .update({ custom_title: cleanTitle, updated_at: nowIso })
      .eq('user_id', cleanId);
    if (titleUpdErr) {
      await adjustInventoryQtyAtomic(cleanId, 'title_rename_card', 'consumable', 1).catch(() => {});
      return {
        success: false,
        status: 500,
        error: 'UPDATE_TITLE_FAILED',
        message: 'Không thể cập nhật Danh Hiệu Tu Tiên lúc này, đã hoàn lại thẻ.',
      };
    }
    invalidateInventoryCache(cleanId);

    return {
      success: true,
      category: 'title',
      custom_title: cleanTitle,
      message: `${em('title_rename_card')} Đã đổi Danh Hiệu Tu Tiên thành **« ${cleanTitle} »**!`,
    };
  }

  return { success: false, status: 400, error: 'INVALID_CATEGORY', message: 'Loại trang bị phải là `item`, `role`, `background`, `frame`, `cosmetic`, hoặc `title`.' };
  });
}

function finalizeUnequipPayload(res) {
  if (!res || typeof res !== 'object') return res;
  if (!res.success) {
    return {
      ...res,
      title: res.title || `${uiEm('ui_warn')} KHÔNG THỂ THÁO TRANG BỊ`,
      color: res.color || '#ef4444',
      description: res.description || res.message || '',
    };
  }
  const titleByCat = {
    item: `${em('su_crossed_swords')} ĐÃ THÁO PHÁP BẢO`,
    role: `${em('su_medal_role')} ĐÃ THÁO ROLE QUYỀN NĂNG`,
    background: `${em('frame_unlock_token')} ĐÃ KHÔI PHỤC ẢNH NỀN`,
    frame: `${em('frame_unlock_token')} ĐÃ THÁO KHUNG VIỀN`,
  };
  return {
    ...res,
    title: res.title || titleByCat[res.category] || `${uiEm('ui_check')} ĐÃ THÁO TRANG BỊ`,
    color: res.color || '#10b981',
    description: res.description || res.message || '',
  };
}

export async function unequipTarget(userId, payload = {}) {
  const rawRes = await unequipTargetCore(userId, payload);
  return finalizeUnequipPayload(rawRes);
}

async function unequipTargetCore(userId, payload = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Supabase chưa sẵn sàng.' };

  return withGlobalUserLock(cleanId, async () => {
    const category = String(payload.category || '').toLowerCase();
    const rawTargetId = String(payload.targetId || '').trim();
    const targetId = category === 'item' ? normalizeEmojiAwareQuery(rawTargetId) : rawTargetId;

    if (category === 'item') {
      const { withLoadoutLock, checkActiveLoadoutExplorerLock, syncActiveLoadoutFromCurrentGear } = await import('./loadoutService.js');
      return withLoadoutLock(cleanId, async () => {
        const loadoutLock = await checkActiveLoadoutExplorerLock(cleanId);
        if (loadoutLock.locked) {
          return { success: false, status: 400, error: loadoutLock.error, message: loadoutLock.message };
        }

        let itemMatchId = targetId;
        if (!['weapon', 'gem', 'soul'].includes(targetId.toLowerCase()) && !EQUIPMENT_BY_ID[targetId]) {
          const normIn = normalizeTargetText(targetId);
          const byName = Object.values(EQUIPMENT_BY_ID).find((x) => x.item_id.toLowerCase() === normIn || normalizeTargetText(x.item_name) === normIn);
          if (byName) itemMatchId = byName.item_id;
        }
        const isSlotTarget = ['weapon', 'gem', 'soul'].includes(itemMatchId.toLowerCase());
        const busyExp = await getUserBusyExplorationAssets(cleanId).catch(() => null);
        if (busyExp?.isExploring && busyExp.busyEquipIds?.size > 0) {
          const checkQ = supabase
            .from('user_pet_items')
            .select('id, item_id, slot, equipped_to_pet, quantity')
            .eq('user_id', cleanId);
          const { data: targetItemRows } = isSlotTarget
            ? await checkQ.eq('slot', itemMatchId.toLowerCase())
            : await checkQ.eq('item_id', itemMatchId);
          const busyRow = (targetItemRows || []).find((r) => (
            r
            && (r.equipped_to_pet || r.slot)
            && busyExp.busyEquipIds.has(r.item_id)
            && Number(r.quantity ?? 1) <= 1
          ));
          if (busyRow) {
            const busyMeta = EQUIPMENT_BY_ID[busyRow.item_id];
            return {
              success: false,
              status: 400,
              error: 'ITEM_BUSY_EXPLORING',
              message: `${uiEm('ui_compass_dir')} Pháp bảo **${busyMeta?.item_name || busyRow.item_id}** hiện đang theo Linh Thú đi **Khám Phá Bản Đồ** (\`/explorer\`) nên tạm khóa không thể tháo!`,
            };
          }
        }
        const query = supabase
          .from('user_pet_items')
          .update({ equipped_to_pet: null, slot: null })
          .eq('user_id', cleanId);

        const { error: itemErr } = isSlotTarget
          ? await query.eq('slot', itemMatchId.toLowerCase())
          : await query.eq('item_id', itemMatchId);

        if (itemErr) {
          return { success: false, status: 500, error: 'UNEQUIP_ITEM_FAILED', message: 'Không thể tháo Pháp Bảo lúc này.' };
        }

        await syncActiveLoadoutFromCurrentGear(cleanId).catch(() => {});
        invalidateInventoryCache(cleanId);

        return {
          success: true,
          category: 'item',
          message: `${em('su_crossed_swords')} Đã tháo pháp bảo **${targetId}** khỏi Linh Thú xuất trận.`,
        };
      });
    }

    if (category === 'role') {
      const { data: userRoles, error: roleReadErr } = await supabase
        .from('user_roles')
        .select('*')
        .eq('user_id', cleanId)
        .eq('is_equipped', true);
      if (roleReadErr) {
        return { success: false, status: 500, error: 'UNEQUIP_ROLE_FAILED', message: 'Không thể đọc danh sách Role.' };
      }

      const slotNum = Number(targetId);
      const targetRole = (userRoles || []).find((r) =>
        r.role_id === targetId || r.role_name === targetId || (Number.isInteger(slotNum) && r.equipped_slot === slotNum));

      if (!targetRole) {
        return { success: false, status: 404, error: 'ROLE_NOT_EQUIPPED', message: 'Không tìm thấy Role đang đeo khớp yêu cầu.' };
      }

      const { error: roleUpdErr } = await supabase
        .from('user_roles')
        .update({ is_equipped: false, equipped_slot: null })
        .eq('id', targetRole.id);
      if (roleUpdErr) {
        return { success: false, status: 500, error: 'UNEQUIP_ROLE_FAILED', message: 'Không thể tháo Role khỏi hồ sơ.' };
      }
      invalidateInventoryCache(cleanId);

      return {
        success: true,
        category: 'role',
        remove_role_id: targetRole.role_id,
        role_name: targetRole.role_name,
        message: `${em('su_medal_role')} Đã tháo Role **${targetRole.role_name}** khỏi hồ sơ!`,
      };
    }

    if (category === 'background') {
      const { error: bgErr } = await supabase
        .from('users')
        .update({ background_url: 'default_background.png', updated_at: new Date().toISOString() })
        .eq('user_id', cleanId);
      if (bgErr) {
        return { success: false, status: 500, error: 'UNEQUIP_BG_FAILED', message: 'Không thể khôi phục ảnh nền mặc định.' };
      }
      invalidateInventoryCache(cleanId);

      return {
        success: true,
        category: 'background',
        background_url: 'default_background.png',
        message: `${em('frame_unlock_token')} Đã khôi phục ảnh nền Đạo Cảnh Mặc Định.`,
      };
    }

    if (category === 'frame') {
      const { error: frameErr } = await supabase
        .from('users')
        .update({ avatar_frame: 'default', updated_at: new Date().toISOString() })
        .eq('user_id', cleanId);
      if (frameErr) {
        return { success: false, status: 500, error: 'UNEQUIP_FRAME_FAILED', message: 'Không thể tháo khung viền.' };
      }
      invalidateInventoryCache(cleanId);

      return {
        success: true,
        category: 'frame',
        avatar_frame: 'default',
        message: `${em('frame_unlock_token')} Đã tháo khung viền, khôi phục về khung mặc định theo cảnh giới.`,
      };
    }

    return { success: false, status: 400, error: 'INVALID_CATEGORY', message: 'Loại cần tháo phải là `item`, `role`, `background`, hoặc `frame`.' };
  });
}

const SHOP_EQUIP_BY_ID = Object.fromEntries(SHOP_EQUIPMENT.map((e) => [e.item_id, e]));
const SHOP_PET_BY_ID = Object.fromEntries(SHOP_PETS.map((p) => [p.pet_type, p]));

async function withDismantleLock(userId, fn) {
  return withGlobalUserLock(userId || 'global', fn);
}

export async function clearStaleLoadoutReferences(cleanId, {
  itemIds = [],
  petIds = [],
  domainIds = [],
  senseIds = [],
  realmIds = [],
  nowIso = new Date().toISOString(),
} = {}) {
  if (!supabase) return;
  const tasks = [];
  if (itemIds.length > 0) {
    for (const col of ['weapon_id', 'gem_id', 'soul_id']) {
      tasks.push(
        supabase
          .from('user_loadouts')
          .update({ [col]: null, updated_at: nowIso })
          .eq('user_id', cleanId)
          .in(col, itemIds),
      );
    }
  }
  if (petIds.length > 0) {
    tasks.push(
      supabase
        .from('user_loadouts')
        .update({ pet_id: null, pet_type: null, updated_at: nowIso })
        .eq('user_id', cleanId)
        .in('pet_id', petIds.map((id) => String(id))),
    );
  }
  for (const [col, ids] of [['domain_id', domainIds], ['sense_id', senseIds], ['realm_id', realmIds]]) {
    if (ids.length > 0) {
      tasks.push(
        supabase
          .from('user_loadouts')
          .update({ [col]: null, updated_at: nowIso })
          .eq('user_id', cleanId)
          .in(col, ids),
      );
    }
  }
  if (tasks.length > 0) {
    await Promise.all(tasks).catch(() => {});
  }
}

function normalizeTargetText(str) {
  return String(str || '')
    .replace(/[«»"'`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function getRoleBaseValue(roleRow, now) {
  const roleMeta = SHOP_ROLE_BY_ID[roleRow.role_id] || ROLE_BY_ID[roleRow.role_id];
  const prices = roleMeta?.prices || { '7d': 200, '30d': 650, permanent: 2000 };
  if (roleRow.is_permanent) {
    return Number(prices.permanent || 2000);
  }
  const remMs = roleRow.expires_at ? new Date(roleRow.expires_at).getTime() - now.getTime() : 0;
  const remDays = Math.max(1, Math.ceil(remMs / 86400000));
  if (remDays <= 7) {
    return Math.max(2, Math.round(Number(prices['7d'] || 200) * (remDays / 7)));
  }
  return Math.min(
    Number(prices.permanent || 2000),
    Math.max(2, Math.round(Number(prices['30d'] || 650) * (remDays / 30))),
  );
}

/**
 * Chủ động phân rã / hủy Role Quyền Năng, Pháp Bảo hoặc Linh Thú (/dismantle)
 * để thu hồi đúng 50% giá trị gốc dưới dạng Linh Thạch.
 */
function finalizeDismantlePayload(res) {
  if (!res || typeof res !== 'object') return res;
  const base = {
    remove_role_id: '',
    remove_role_csv: '',
    ...res,
  };
  if (!base.success) {
    return {
      ...base,
      title: base.title || `${uiEm('ui_warn')} KHÔNG THỂ PHÂN RÃ`,
      color: base.color || '#ef4444',
      description: base.description || base.message || '',
    };
  }
  const titleByCat = {
    role: `${em('su_medal_role')} PHÂN RÃ ROLE THÀNH CÔNG`,
    item: `${em('su_crossed_swords')} PHÂN RÃ PHÁP BẢO THÀNH CÔNG`,
    pet: `${em('su_pet_paw')} PHÂN RÃ LINH THÚ THÀNH CÔNG`,
    domain: `${em('su_arena')} PHÂN RÃ LÃNH ĐỊA THÀNH CÔNG`,
  };
  return {
    ...base,
    title: base.title || titleByCat[base.category] || `${em('su_sparkle')} PHÂN RÃ THÀNH CÔNG`,
    color: base.color || '#10b981',
    description: base.description || base.message || '',
  };
}

export async function dismantleTarget(userId, payload = {}) {
  const rawRes = await dismantleTargetCore(userId, payload);
  return finalizeDismantlePayload(rawRes);
}

async function dismantleTargetCore(userId, payload = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', remove_role_id: '', remove_role_csv: '', message: 'ID người dùng không hợp lệ.' };
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', remove_role_id: '', remove_role_csv: '', message: 'Supabase chưa sẵn sàng.' };

  const rawCat = String(payload.category || payload.loai || '').trim().toLowerCase();
  const normalizedCat = rawCat === 'linhvuc' ? 'domain' : rawCat;
  const category = ['role', 'item', 'pet', 'domain'].includes(normalizedCat) ? normalizedCat : '';
  const rawTarget = String(payload.targetId || payload.maId || '').trim();
  if (!rawTarget) {
    return {
      success: false,
      status: 400,
      error: 'MISSING_TARGET',
      remove_role_id: '',
      remove_role_csv: '',
      message: 'Vui lòng nhập Mã ID, tên Role/Pháp Bảo/Linh Thú/Linh Vực hoặc từ khóa (`all_dup`, `all_common`, `all_rare`, `all_epic`) muốn phá.',
    };
  }

  if (category === 'domain') {
    const domRes = await dismantleDomainEntity(cleanId, rawTarget);
    return { remove_role_id: '', remove_role_csv: '', ...domRes };
  }

  return withDismantleLock(cleanId, async () => {
    const [{ user }, busyExp, towerRowRes] = await Promise.all([
      ensureUserInitializedWithClient(supabase, cleanId, {
        username: pickCleanDisplayValue(payload.username, payload.fallbackUsername),
        avatarUrl: pickCleanDisplayValue(payload.avatarUrl),
      }),
      getUserBusyExplorationAssets(cleanId),
      Promise.resolve(
        supabase
          .from('user_team_tower')
          .select('slot1_pet_id, slot1_weapon_id, slot1_gem_id, slot1_soul_id, slot2_pet_id, slot2_weapon_id, slot2_gem_id, slot2_soul_id, slot3_pet_id, slot3_weapon_id, slot3_gem_id, slot3_soul_id')
          .eq('user_id', cleanId)
          .maybeSingle(),
      ).catch(() => ({ data: null })),
    ]);
    if (!user) {
      return { success: false, status: 500, error: 'USER_INIT_FAILED', remove_role_id: '', remove_role_csv: '', message: 'Không thể khởi tạo hồ sơ.' };
    }
    const towerRow = towerRowRes?.data || null;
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

    const now = payload.now instanceof Date ? payload.now : new Date();
    const resolvedSingle = rawTarget.includes(',') ? rawTarget : normalizeEmojiAwareQuery(rawTarget);
    const cleanRoleId = resolvedSingle.replace(/^<@&(\d+)>$/, '$1').trim();
    const normTarget = normalizeTargetText(resolvedSingle);
    const batchRarityMap = { all_common: 'common', all_rare: 'rare', all_epic: 'epic' };
    const isAllDup = normTarget === 'all_dup' || normTarget === 'all_duplicates';
    const isBatchMode = isAllDup || rawTarget.includes(',') || Object.prototype.hasOwnProperty.call(batchRarityMap, normTarget);
    const isProtectedHighTier = (meta, rowRarity = '') => {
      const rk = String(meta?.rarity_key || rowRarity || 'common').toLowerCase();
      return Boolean(
        meta?.is_unique
        || meta?.is_signature
        || meta?.is_exclusive_fuyumi
        || rk === 'mythic'
        || rk === 'supreme'
        || rk === 'unique_mythic'
        || rk === 'unique_supreme'
        || rk === 'evolved_supreme'
        || rk === 'hon_nguyen'
        || rk === 'cuu_cuc'
        || /thần thoại|tối thượng|chí tôn|hồn nguyên|cứu cực/i.test(String(meta?.rarity || rowRarity || '')),
      );
    };

    // Chặn phá nhầm Level Role (cần dùng /doiqua để tụt cấp)
    if ((category === '' || category === 'role') && !isAllDup) {
      const matchedMilestone = LEVEL_ROLE_MILESTONES.find((m) =>
        m.roleId === cleanRoleId || normalizeTargetText(m.name) === normTarget);
      if (matchedMilestone) {
        return {
          success: false,
          status: 400,
          error: 'LEVEL_ROLE_CANNOT_DISMANTLE',
          remove_role_id: '',
          remove_role_csv: '',
          message: `**${matchedMilestone.name}** là **Role Cấp Độ (Level Role)**, không thể phá bằng \`/dismantle\`!\n• Nếu muốn gỡ Level Role và nhận Linh Thạch, hãy dùng \`/doiqua\` để phế Tu Vi tụt cấp.`,
        };
      }

      const { data: userRoles } = await supabase
        .from('user_roles')
        .select('*')
        .eq('user_id', cleanId);
      const validBotRoles = (userRoles || []).filter((r) =>
        !LEVEL_ROLE_MILESTONES.some((m) => m.roleId === r.role_id)
        && Object.prototype.hasOwnProperty.call(ROLE_BY_ID, r.role_id)
        && (r.is_permanent || !r.expires_at || new Date(r.expires_at) > now));

      if (isBatchMode && (category === 'role' || (category === '' && !Object.prototype.hasOwnProperty.call(batchRarityMap, normTarget)))) {
        let matchedRoleRows = [];
        if (Object.prototype.hasOwnProperty.call(batchRarityMap, normTarget)) {
          const rkTarget = batchRarityMap[normTarget];
          matchedRoleRows = validBotRoles.filter((r) => (ROLE_BY_ID[r.role_id]?.rarity_key || 'common') === rkTarget);
        } else {
          const tokens = rawTarget.split(',').map((t) => normalizeTargetText(t.trim().replace(/^<@&(\d+)>$/, '$1'))).filter(Boolean);
          const seenIds = new Set();
          for (const tok of tokens) {
            const hit = validBotRoles.find((r) =>
              !seenIds.has(r.id)
              && (r.role_id === tok || normalizeTargetText(r.role_name) === tok));
            if (hit) {
              seenIds.add(hit.id);
              matchedRoleRows.push(hit);
            }
          }
        }

        if (matchedRoleRows.length > 0 || category === 'role') {
          if (matchedRoleRows.length === 0) {
            return {
              success: false,
              status: 404,
              error: 'ROLE_NOT_OWNED',
              remove_role_id: '',
              remove_role_csv: '',
              message: `Không tìm thấy Role Quyền Năng nào khớp \`${rawTarget}\` trong túi đồ \`/roles\` để phân rã.`,
            };
          }

          const protectedSupremeRoles = matchedRoleRows.filter((r) => (ROLE_BY_ID[r.role_id]?.rarity_key || 'common') === 'supreme');
          const eligibleRoleRows = matchedRoleRows.filter((r) => (ROLE_BY_ID[r.role_id]?.rarity_key || 'common') !== 'supreme');
          if (eligibleRoleRows.length === 0 && protectedSupremeRoles.length > 0) {
            return {
              success: false,
              status: 400,
              error: 'SUPREME_ROLES_PROTECTED_IN_BATCH',
              remove_role_id: '',
              remove_role_csv: '',
              skipped_supreme_count: protectedSupremeRoles.length,
              message: `Toàn bộ **${protectedSupremeRoles.length}** Role khớp yêu cầu thuộc bậc **Chí Tôn** nên đã được tự động bảo vệ khỏi phân rã hàng loạt! Nếu thực sự muốn phân rã, hãy nhập đích danh từng Role một.`,
            };
          }

          const equippedRoles = eligibleRoleRows.filter((r) => r.is_equipped);
          const unequippedRoles = eligibleRoleRows.filter((r) => !r.is_equipped);
          if (unequippedRoles.length === 0) {
            return {
              success: false,
              status: 400,
              error: 'EQUIPPED_ROLES_PROTECTED',
              remove_role_id: '',
              remove_role_csv: '',
              skipped_equipped_count: equippedRoles.length,
              skipped_supreme_count: protectedSupremeRoles.length,
              message: `Toàn bộ **${equippedRoles.length}** Role khớp yêu cầu hiện **đang được trang bị**, hệ thống đã tự động giữ lại! Hãy tháo bằng \`/unequip loai:role\` trước nếu muốn phá.`,
            };
          }

          let totalRefund = 0;
          let shopCount = 0;
          let gachaCount = 0;
          for (const row of unequippedRoles) {
            const meta = ROLE_BY_ID[row.role_id] || {};
            const q = getDismantleQuote('role', row, meta, now);
            totalRefund += q.refund;
            if (q.isShop) shopCount += 1;
            else gachaCount += 1;
          }

          const { error: delRolesErr } = await supabase
            .from('user_roles')
            .delete()
            .in('id', unequippedRoles.map((r) => r.id));
          if (delRolesErr) {
            return { success: false, status: 500, error: 'DISMANTLE_ROLE_FAILED', remove_role_id: '', remove_role_csv: '', message: 'Lỗi xóa Role khi phân rã.' };
          }
          const ltRes = totalRefund > 0 ? await adjustUserLinhThachAtomic(cleanId, totalRefund, { client: supabase }) : { ok: true, newBalance: Number(user.linh_thach || 0) };
          if (!ltRes.ok) {
            try { await supabase.from('user_roles').insert(unequippedRoles.map(({ id, ...rest }) => rest)); } catch {}
            return { success: false, status: 500, error: ltRes.error || 'DISMANTLE_LT_FAILED', remove_role_id: '', remove_role_csv: '', message: 'Lỗi cộng Linh Thạch khi phân rã Role.' };
          }
          const newBalance = ltRes.newBalance !== null ? Number(ltRes.newBalance) : (Number(user.linh_thach || 0) + totalRefund);

          const removeRoleIds = [...new Set(unequippedRoles.map((r) => String(r.role_id || '').trim()).filter(Boolean))];
          if (supabase === _supabase) {
            await trackQuestActivity(cleanId, { craftDelta: 1, now });
          }
          await invalidateInventoryCache(cleanId);

          const previewNames = unequippedRoles.slice(0, 6).map((r) => `**${r.role_name}**`).join(', ');
          const moreTxt = unequippedRoles.length > 6 ? ` *... (+${unequippedRoles.length - 6} role)*` : '';
          return {
            success: true,
            category: 'role',
            batch: true,
            dismantled_count: unequippedRoles.length,
            skipped_equipped_count: equippedRoles.length,
            skipped_supreme_count: protectedSupremeRoles.length,
            remove_role_id: removeRoleIds[0] || '',
            remove_role_ids: removeRoleIds,
            remove_role_csv: removeRoleIds.join(','),
            refund_linh_thach: totalRefund,
            linh_thach: newBalance,
            linh_thach_fmt: newBalance.toLocaleString('vi-VN'),
            message: [
              `${em('su_medal_role')} Đã phân rã hàng loạt **${unequippedRoles.length} Role Quyền Năng**: ${previewNames}${moreTxt}`,
              `• Tổng thu hồi: **+${totalRefund.toLocaleString('vi-VN')}** ${em('su_linhthach')} **Linh Thạch** *(Mua Shop 25%: ${shopCount} • Gacha chuẩn: ${gachaCount})*`,
              equippedRoles.length > 0 ? `• Đã tự động **giữ lại ${equippedRoles.length} Role đang trang bị**.` : '',
              protectedSupremeRoles.length > 0 ? `• Đã tự động **bảo vệ ${protectedSupremeRoles.length} Role Chí Tôn** khỏi phân rã hàng loạt.` : '',
              `• Số dư hiện tại: **${newBalance.toLocaleString('vi-VN')} Linh Thạch**`,
            ].filter(Boolean).join('\n'),
          };
        }
      }

      const slotNum = /^[1-5]$/.test(rawTarget) ? Number(rawTarget) : null;
      const targetRole = (userRoles || []).find((r) =>
        r.role_id === cleanRoleId
        || normalizeTargetText(r.role_name) === normTarget
        || (slotNum && r.is_equipped && Number(r.equipped_slot) === slotNum));

      if (targetRole) {
        const milestoneByRow = LEVEL_ROLE_MILESTONES.find((m) => m.roleId === targetRole.role_id);
        if (milestoneByRow) {
          return {
            success: false,
            status: 400,
            error: 'LEVEL_ROLE_CANNOT_DISMANTLE',
            remove_role_id: '',
            remove_role_csv: '',
            message: `**${milestoneByRow.name}** là **Role Cấp Độ (Level Role)**, không thể phá bằng \`/dismantle\`!\n• Nếu muốn gỡ Level Role và nhận Linh Thạch, hãy dùng \`/doiqua\` để phế Tu Vi tụt cấp.`,
          };
        }

        if (!Object.prototype.hasOwnProperty.call(ROLE_BY_ID, targetRole.role_id)) {
          return {
            success: false,
            status: 400,
            error: 'NON_BOT_ROLE_CANNOT_DISMANTLE',
            remove_role_id: '',
            remove_role_csv: '',
            message: `Role **${targetRole.role_name}** không thuộc danh mục Role Quyền Năng do Bot cấp qua \`/shop\` hoặc \`/roll\` nên không thể phân rã!`,
          };
        }

        if (!targetRole.is_permanent && targetRole.expires_at && new Date(targetRole.expires_at) <= now) {
          await supabase.from('user_roles').delete().eq('id', targetRole.id);
          return {
            success: false,
            status: 400,
            error: 'ROLE_EXPIRED',
            remove_role_id: targetRole.role_id,
            remove_role_csv: targetRole.role_id,
            message: `Role **${targetRole.role_name}** đã hết hạn sử dụng nên không còn giá trị hoàn trả (đã dọn khỏi túi).`,
          };
        }

        const quote = getDismantleQuote('role', targetRole, ROLE_BY_ID[targetRole.role_id], now);
        const baseValue = quote.baseValue;
        const refundLinhThach = quote.refund;
        const { error: delRoleErr } = await supabase.from('user_roles').delete().eq('id', targetRole.id);
        if (delRoleErr) {
          return { success: false, status: 500, error: 'DISMANTLE_ROLE_FAILED', remove_role_id: '', remove_role_csv: '', message: 'Lỗi xóa Role khi phân rã.' };
        }
        const ltRes = refundLinhThach > 0 ? await adjustUserLinhThachAtomic(cleanId, refundLinhThach, { client: supabase }) : { ok: true, newBalance: Number(user.linh_thach || 0) };
        if (!ltRes.ok) {
          const { id, ...restoreRow } = targetRole;
          try { await supabase.from('user_roles').insert(restoreRow); } catch {}
          return { success: false, status: 500, error: ltRes.error || 'DISMANTLE_LT_FAILED', remove_role_id: '', remove_role_csv: '', message: 'Lỗi cộng Linh Thạch khi phân rã Role.' };
        }
        const newBalance = ltRes.newBalance !== null ? Number(ltRes.newBalance) : (Number(user.linh_thach || 0) + refundLinhThach);
        if (supabase === _supabase) {
          await trackQuestActivity(cleanId, { craftDelta: 1, now });
        }
        await invalidateInventoryCache(cleanId);

        const quoteLine = quote.isShop
          ? `• Giá trị mua Shop: **${baseValue.toLocaleString('vi-VN')}** ${em('su_linhthach')} → Hoàn trả **${quote.refundPct}%**: **+${refundLinhThach.toLocaleString('vi-VN')}** ${em('su_linhthach')} **Linh Thạch**`
          : `• Nguồn **Gacha / Quà** *(giá phân rã chuẩn chống farm)*: **+${refundLinhThach.toLocaleString('vi-VN')}** ${em('su_linhthach')} **Linh Thạch**`;

        return {
          success: true,
          category: 'role',
          source: quote.source,
          role_id: targetRole.role_id,
          role_name: targetRole.role_name,
          remove_role_id: targetRole.role_id,
          remove_role_csv: targetRole.role_id,
          base_value: baseValue,
          refund_linh_thach: refundLinhThach,
          linh_thach: newBalance,
          linh_thach_fmt: newBalance.toLocaleString('vi-VN'),
          message: `${em('su_sparkle')} Đã phân rã Role **${targetRole.role_name}**!\n${quoteLine}\n• Số dư hiện tại: **${newBalance.toLocaleString('vi-VN')} Linh Thạch**${targetRole.is_equipped ? '\n• Đã giải phóng Slot trang bị & gỡ Role khỏi hồ sơ Discord.' : ''}`,
        };
      }

      if (category === 'role') {
        return {
          success: false,
          status: 404,
          error: 'ROLE_NOT_OWNED',
          remove_role_id: '',
          remove_role_csv: '',
          message: `Không tìm thấy Role Quyền Năng \`${rawTarget}\` trong túi đồ \`/roles\` của bạn.\n• *Lưu ý chống Bypass: Hệ thống chỉ cho phép phân rã những Role do chính Bot cấp và lưu trong cơ sở dữ liệu (\`/shop\` hoặc \`/roll loai:role\`). Mọi Role tự gắn tay ngoài Discord đều không có hiệu lực!*`,
        };
      }
    }

    const isBatchEquip = isBatchMode;

    if (category === 'item' || (category === '' && isBatchEquip && Object.prototype.hasOwnProperty.call(batchRarityMap, normTarget)) || category === '' || (category === '' && isBatchMode)) {
      const { data: userItems } = await supabase
        .from('user_pet_items')
        .select('*')
        .eq('user_id', cleanId);

      const allUserItems = userItems || [];

      if (isBatchEquip && (category === 'item' || category === '')) {
        let matchedRows = [];
        if (isAllDup) {
          matchedRows = allUserItems.filter((row) =>
            (Number(row.quantity) || 1) > 1
            && !isProtectedHighTier(EQUIPMENT_BY_ID[row.item_id] || SHOP_EQUIP_BY_ID[row.item_id]));
        } else if (Object.prototype.hasOwnProperty.call(batchRarityMap, normTarget)) {
          const rkTarget = batchRarityMap[normTarget];
          matchedRows = allUserItems.filter((row) => (EQUIPMENT_BY_ID[row.item_id]?.rarity_key || 'common') === rkTarget);
        } else {
          const tokens = rawTarget.split(',').map((t) => normalizeTargetText(normalizeEmojiAwareQuery(t))).filter(Boolean);
          const seenIds = new Set();
          for (const tok of tokens) {
            const hit = allUserItems.find((row) =>
              !seenIds.has(row.id)
              && (row.item_id.toLowerCase() === tok || normalizeTargetText(EQUIPMENT_BY_ID[row.item_id]?.item_name) === tok));
            if (hit) {
              seenIds.add(hit.id);
              matchedRows.push(hit);
            }
          }
        }

        if (matchedRows.length === 0 && category === 'item') {
          return {
            success: false,
            status: 404,
            error: 'ITEM_NOT_OWNED',
            remove_role_id: '',
            remove_role_csv: '',
            message: isAllDup
              ? 'Hiện không có Pháp Bảo bậc Phàm/Linh/Tiên nào có bản trùng (`> 1`) trong túi đồ `/phapbao` để phân rã *(bậc Thần Thoại trở lên được giữ lại)*.'
              : `Không tìm thấy Pháp Bảo nào khớp \`${rawTarget}\` trong túi đồ \`/phapbao\` để phân rã.`,
          };
        }

        if (matchedRows.length > 0) {
          const deleteEntries = [];
          const reduceEntries = [];
          let skippedEquippedCount = 0;
          let skippedSignatureCount = 0;

          for (const row of matchedRows) {
            const metaRow = EQUIPMENT_BY_ID[row.item_id] || {};
            if (metaRow.is_signature || row.is_signature || isSignatureRelicItem(row.item_id)) {
              skippedSignatureCount += 1;
              continue;
            }
            const qty = Math.max(1, Number(row.quantity) || 1);
            const isEq = Boolean(row.equipped_to_pet || row.slot);
            const isExpBusy = Boolean(busyExp?.isExploring && busyExp.busyEquipIds?.has(row.item_id));
            const isTowerLocked = towerItemIds.has(String(row.item_id));
            if (isAllDup || isEq || isExpBusy || isTowerLocked) {
              const extraCopies = Math.max(0, qty - 1);
              if (extraCopies > 0) {
                reduceEntries.push({ row, copies: extraCopies });
              } else if (isEq || isExpBusy || isTowerLocked) {
                skippedEquippedCount += 1;
              }
            } else {
              deleteEntries.push({ row, copies: qty });
            }
          }

          const allOps = [...deleteEntries, ...reduceEntries];
          if (allOps.length === 0) {
            if (skippedSignatureCount > 0 && skippedEquippedCount === 0 && (category === 'item' || !isAllDup)) {
              return {
                success: false,
                status: 400,
                error: 'SIGNATURE_RELIC_CANNOT_DISMANTLE',
                remove_role_id: '',
                remove_role_csv: '',
                message: `${uiEm('ui_lock')} **Trấn Bảo Cứu Cực** là bảo vật trói buộc vĩnh viễn, tuyệt đối không thể phân rã hoặc tự động bán!`,
              };
            }
            if (category === 'item' || !isAllDup) {
              return {
                success: false,
                status: 400,
                error: 'EQUIPPED_ITEMS_PROTECTED',
                remove_role_id: '',
                remove_role_csv: '',
                skipped_equipped_count: skippedEquippedCount,
                message: `Toàn bộ **${skippedEquippedCount}** Pháp Bảo khớp yêu cầu hiện **đang được trang bị, khóa Khám Phá hoặc khóa Tam Thú Thần Tháp** (không có bản trùng dư), hệ thống đã tự động giữ lại!`,
              };
            }
          } else {
            let totalRefund = 0;
            let totalCopies = 0;
            let shopCount = 0;
            let gachaCount = 0;
            for (const { row, copies } of allOps) {
              const meta = EQUIPMENT_BY_ID[row.item_id] || {};
              const q = getDismantleQuote('item', row, meta, now);
              totalRefund += q.refund * copies;
              totalCopies += copies;
              if (q.isShop) shopCount += copies;
              else gachaCount += copies;
            }

            const ltRes = totalRefund > 0 ? await adjustUserLinhThachAtomic(cleanId, totalRefund, { client: supabase }) : { ok: true, newBalance: Number(user.linh_thach || 0) };
            if (!ltRes.ok) {
              return { success: false, status: 500, error: ltRes.error || 'DISMANTLE_LT_FAILED', remove_role_id: '', remove_role_csv: '', message: 'Lỗi cộng Linh Thạch khi phân rã Pháp Bảo.' };
            }
            const newBalance = ltRes.newBalance !== null ? Number(ltRes.newBalance) : (Number(user.linh_thach || 0) + totalRefund);
            const dbPromises = [];
            if (deleteEntries.length > 0) {
              dbPromises.push(supabase.from('user_pet_items').delete().in('id', deleteEntries.map((e) => e.row.id)));
              dbPromises.push(clearStaleLoadoutReferences(cleanId, { itemIds: deleteEntries.map((e) => e.row.item_id), nowIso: now.toISOString() }));
            }
            for (const { row } of reduceEntries) {
              const patch = Number(row.non_gacha_qty || 0) > 1 ? { quantity: 1, non_gacha_qty: 1 } : { quantity: 1 };
              dbPromises.push(supabase.from('user_pet_items').update(patch).eq('id', row.id));
            }
            const dbResults = await Promise.all(dbPromises);
            const dbErr = dbResults.find((r) => r?.error)?.error;
            if (dbErr) {
              if (totalRefund > 0) await adjustUserLinhThachAtomic(cleanId, -totalRefund, { client: supabase }).catch(() => {});
              return { success: false, status: 500, error: 'DISMANTLE_ITEM_FAILED', remove_role_id: '', remove_role_csv: '', message: 'Lỗi cập nhật kho Pháp Bảo khi phân rã, đã hoàn tác Linh Thạch.' };
            }
            await trackQuestActivity(cleanId, { craftDelta: 1, now });
            await invalidateInventoryCache(cleanId);

            for (const { row } of deleteEntries) {
              if (EQUIPMENT_BY_ID[row.item_id]?.is_unique || MYTHIC_UNIQUE_ITEM_IDS.has(row.item_id)) {
                invalidateUniqueItemCard(row.item_id);
              }
            }

            const previewNames = allOps.slice(0, 6).map(({ row, copies }) => `**${EQUIPMENT_BY_ID[row.item_id]?.item_name || row.item_id}**${copies > 1 ? ` ×${copies}` : ''}`).join(', ');
            const moreTxt = allOps.length > 6 ? ` *... (+${allOps.length - 6} món)*` : '';
            return {
              success: true,
              category: 'item',
              batch: true,
              dismantled_count: totalCopies,
              skipped_equipped_count: skippedEquippedCount,
              remove_role_id: '',
              remove_role_csv: '',
              refund_linh_thach: totalRefund,
              linh_thach: newBalance,
              linh_thach_fmt: newBalance.toLocaleString('vi-VN'),
              message: [
                `${em('su_crossed_swords')} Đã phân rã hàng loạt **${totalCopies} Pháp Bảo**: ${previewNames}${moreTxt}`,
                `• Tổng thu hồi: **+${totalRefund.toLocaleString('vi-VN')}** ${em('su_linhthach')} **Linh Thạch** *(Mua Shop 20%: ${shopCount} • Gacha chuẩn: ${gachaCount})*`,
                (skippedEquippedCount > 0 || reduceEntries.length > 0) ? `• Đã tự động **giữ lại 1 bản gốc** cho các món đang trang bị / sưu tầm.` : '',
                `• Số dư hiện tại: **${newBalance.toLocaleString('vi-VN')} Linh Thạch**`,
              ].filter(Boolean).join('\n'),
            };
          }
        }
      }

      const matchedItem = allUserItems.find((row) =>
        row.item_id.toLowerCase() === normTarget
        || normalizeTargetText(EQUIPMENT_BY_ID[row.item_id]?.item_name) === normTarget);

      if (matchedItem) {
        const matchedMeta = EQUIPMENT_BY_ID[matchedItem.item_id] || SHOP_EQUIP_BY_ID[matchedItem.item_id] || {};
        if (matchedMeta.is_signature || matchedItem.is_signature || isSignatureRelicItem(matchedItem.item_id)) {
          return {
            success: false,
            status: 400,
            error: 'SIGNATURE_RELIC_CANNOT_DISMANTLE',
            remove_role_id: '',
            remove_role_csv: '',
            message: `${uiEm('ui_lock')} **${matchedMeta.item_name || matchedItem.item_id}** là **Trấn Bảo Cứu Cực**, tuyệt đối không thể phân rã!`,
          };
        }
        const qty = Math.max(1, Number(matchedItem.quantity) || 1);
        const isEq = Boolean(matchedItem.equipped_to_pet || matchedItem.slot);
        const isExpBusy = Boolean(busyExp?.isExploring && busyExp.busyEquipIds?.has(matchedItem.item_id));
        const isTowerLocked = towerItemIds.has(String(matchedItem.item_id));
        if (isExpBusy && qty <= 1) {
          return {
            success: false,
            status: 400,
            error: 'ITEM_BUSY_EXPLORING',
            remove_role_id: '',
            remove_role_csv: '',
            message: `${uiEm('ui_compass_dir')} Pháp Bảo **${EQUIPMENT_BY_ID[matchedItem.item_id]?.item_name || matchedItem.item_id}** đang khóa trong chuyến Khám Phá (\`/explorer\`) nên không thể phân rã!`,
          };
        }
        if (isTowerLocked && qty <= 1) {
          return {
            success: false,
            status: 400,
            error: 'ITEM_LOCKED_TEAM_TOWER',
            remove_role_id: '',
            remove_role_csv: '',
            message: `${uiEm('ui_lock')} Pháp Bảo **${EQUIPMENT_BY_ID[matchedItem.item_id]?.item_name || matchedItem.item_id}** đang khóa trong đội hình **Tam Thú Thần Tháp** (\`/nhiemvu\`) nên không thể phân rã! Hãy tháo khỏi đội hình Tháp trước.`,
          };
        }
        if (isEq && qty <= 1) {
          return {
            success: false,
            status: 400,
            error: 'EQUIPPED_ITEM_PROTECTED',
            remove_role_id: '',
            remove_role_csv: '',
            message: `Pháp Bảo **${EQUIPMENT_BY_ID[matchedItem.item_id]?.item_name || matchedItem.item_id}** hiện **đang được trang bị**! Hãy tháo ra bằng \`/unequip loai:item ma_id:${matchedItem.item_id}\` trước khi phá.`,
          };
        }

        const keepOne = isEq || isExpBusy || isTowerLocked;
        const copiesToDismantle = keepOne ? (qty - 1) : qty;
        const itemMeta = EQUIPMENT_BY_ID[matchedItem.item_id] || SHOP_EQUIP_BY_ID[matchedItem.item_id] || {};
        const quote = getDismantleQuote('item', matchedItem, itemMeta, now);
        const baseValue = quote.baseValue;
        const refundLinhThach = quote.refund * copiesToDismantle;
        const ltRes = refundLinhThach > 0 ? await adjustUserLinhThachAtomic(cleanId, refundLinhThach, { client: supabase }) : { ok: true, newBalance: Number(user.linh_thach || 0) };
        if (!ltRes.ok) {
          return { success: false, status: 500, error: ltRes.error || 'DISMANTLE_LT_FAILED', remove_role_id: '', remove_role_csv: '', message: 'Lỗi cộng Linh Thạch khi phân rã Pháp Bảo.' };
        }
        const newBalance = ltRes.newBalance !== null ? Number(ltRes.newBalance) : (Number(user.linh_thach || 0) + refundLinhThach);

        const keepItemPatch = Number(matchedItem.non_gacha_qty || 0) > 1 ? { quantity: 1, non_gacha_qty: 1 } : { quantity: 1 };
        const itemWriteRes = await (keepOne
          ? supabase.from('user_pet_items').update(keepItemPatch).eq('id', matchedItem.id)
          : supabase.from('user_pet_items').delete().eq('id', matchedItem.id));
        if (itemWriteRes?.error) {
          if (refundLinhThach > 0) await adjustUserLinhThachAtomic(cleanId, -refundLinhThach, { client: supabase }).catch(() => {});
          return { success: false, status: 500, error: 'DISMANTLE_ITEM_FAILED', remove_role_id: '', remove_role_csv: '', message: 'Lỗi cập nhật Pháp Bảo khi phân rã, đã hoàn tác Linh Thạch.' };
        }
        const postItemOps = [trackQuestActivity(cleanId, { craftDelta: 1, now })];
        if (!keepOne) {
          postItemOps.push(clearStaleLoadoutReferences(cleanId, { itemIds: [matchedItem.item_id], nowIso: now.toISOString() }));
        }
        await Promise.all(postItemOps);
        await invalidateInventoryCache(cleanId);

        const quoteLine = quote.isShop
          ? `• Giá trị mua Shop: **${baseValue.toLocaleString('vi-VN')}** ${em('su_linhthach')} → Hoàn trả **${quote.refundPct}%**${copiesToDismantle > 1 ? ` (×${copiesToDismantle} bản)` : ''}: **+${refundLinhThach.toLocaleString('vi-VN')}** ${em('su_linhthach')} **Linh Thạch**`
          : `• Nguồn **Gacha / Quà** *(giá phân rã chuẩn chống farm${copiesToDismantle > 1 ? ` ×${copiesToDismantle} bản` : ''})*: **+${refundLinhThach.toLocaleString('vi-VN')}** ${em('su_linhthach')} **Linh Thạch**`;
        if (!keepOne && (itemMeta.is_unique || MYTHIC_UNIQUE_ITEM_IDS.has(matchedItem.item_id))) {
          invalidateUniqueItemCard(matchedItem.item_id);
        }

        return {
          success: true,
          category: 'item',
          source: quote.source,
          item_id: matchedItem.item_id,
          item_name: itemMeta.item_name || matchedItem.item_id,
          dismantled_count: copiesToDismantle,
          remove_role_id: '',
          remove_role_csv: '',
          base_value: baseValue,
          refund_linh_thach: refundLinhThach,
          linh_thach: newBalance,
          linh_thach_fmt: newBalance.toLocaleString('vi-VN'),
          message: `${em('su_crossed_swords')} Đã phân rã **${copiesToDismantle > 1 ? `${copiesToDismantle}× ` : ''}${itemMeta.item_name || matchedItem.item_id}**${keepOne ? ' *(giữ lại 1 bản gốc)*' : ''}!\n${quoteLine}\n• Số dư hiện tại: **${newBalance.toLocaleString('vi-VN')} Linh Thạch**`,
        };
      }

      if (category === 'item') {
        return {
          success: false,
          status: 404,
          error: 'ITEM_NOT_OWNED',
          remove_role_id: '',
          remove_role_csv: '',
          message: `Không tìm thấy Pháp Bảo \`${rawTarget}\` trong túi đồ \`/phapbao\` của bạn.`,
        };
      }
    }

    if (category === 'pet' || category === '') {
      const fetchUserSigDomains = async () => {
        try {
          const res = await supabase
            .from('user_domains')
            .select('entity_id, entity_kind, quantity, is_signature_domain')
            .eq('user_id', cleanId);
          if (res?.error && /column .* does not exist|schema cache/i.test(String(res.error.message || ''))) {
            return await supabase
              .from('user_domains')
              .select('entity_id, entity_kind, quantity')
              .eq('user_id', cleanId);
          }
          return res;
        } catch (err) {
          return { data: null, error: err };
        }
      };

      const [
        { data: userPets },
        { data: userSigCheckItems, error: sigItemsErr },
        userSigDomainsRes,
        lockedThuTrieuPetId,
      ] = await Promise.all([
        supabase.from('user_pets').select('*').eq('user_id', cleanId),
        supabase.from('user_pet_items').select('item_id, quantity').eq('user_id', cleanId),
        fetchUserSigDomains(),
        getLockedThuTrieuPetId(cleanId, { supabase, failClosed: true }),
      ]);

      const isMissingTableErr = (err) => {
        if (!err) return false;
        const code = String(err.code || '').trim().toUpperCase();
        const msg = String(err.message || '');
        return code === '42P01' || code === 'PGRST205' || /relation .* does not exist|could not find the table|missing .* table|unknown .* table/i.test(msg);
      };
      if (sigItemsErr && !isMissingTableErr(sigItemsErr)) {
        return { success: false, status: 500, error: 'SIG_CHECK_FAILED', remove_role_id: '', remove_role_csv: '', message: 'Không thể kiểm tra khóa Trấn Bảo Cứu Cực lúc này, tạm khóa phân rã Linh Thú.' };
      }
      if (userSigDomainsRes?.error && !isMissingTableErr(userSigDomainsRes.error)) {
        return { success: false, status: 500, error: 'SIG_DOMAIN_CHECK_FAILED', remove_role_id: '', remove_role_csv: '', message: 'Không thể kiểm tra khóa Huyết Vực Cứu Cực lúc này, tạm khóa phân rã Linh Thú.' };
      }

      const allUserPets = userPets || [];
      const ownedSignaturePetTypes = new Set(
        (userSigCheckItems || [])
          .filter((it) => Number(it?.quantity ?? 1) > 0)
          .map((it) => EQUIPMENT_BY_ID[it.item_id]?.signature_pet_type)
          .filter(Boolean),
      );
      for (const dm of userSigDomainsRes?.data || []) {
        if (!dm || Number(dm.quantity ?? 1) <= 0) continue;
        const domId = dm.entity_id || dm.domain_id;
        if (!domId) continue;
        const sigDomMeta = V30_VAMPIRE_SIG_DOMAIN_BY_ID[domId]
          || DOMAIN_BY_ID[domId]
          || DIVINE_SENSE_BY_ID[domId]
          || DIVINE_REALM_BY_ID[domId]
          || null;
        if ((sigDomMeta?.is_signature_domain || dm.is_signature_domain) && sigDomMeta?.signature_pet_type) {
          ownedSignaturePetTypes.add(sigDomMeta.signature_pet_type);
        }
      }

      if (isBatchMode) {
        let matchedPets = [];
        if (isAllDup) {
          matchedPets = allUserPets.filter((p) =>
            (Number(p.quantity) || 1) > 1
            && !isProtectedHighTier(PET_BY_TYPE[p.pet_type] || SHOP_PET_BY_ID[p.pet_type], p.pet_rarity));
        } else if (Object.prototype.hasOwnProperty.call(batchRarityMap, normTarget)) {
          const rkTarget = batchRarityMap[normTarget];
          matchedPets = allUserPets.filter((p) => (PET_BY_TYPE[p.pet_type]?.rarity_key || 'common') === rkTarget);
        } else {
          const tokens = rawTarget.split(',').map((t) => normalizeTargetText(normalizeEmojiAwareQuery(t))).filter(Boolean);
          const seenPetIds = new Set();
          for (const tok of tokens) {
            const hit = allUserPets.find((p) =>
              !seenPetIds.has(p.pet_id)
              && (String(p.pet_id) === tok || p.pet_type.toLowerCase() === tok || normalizeTargetText(p.pet_name) === tok));
            if (hit) {
              seenPetIds.add(hit.pet_id);
              matchedPets.push(hit);
            }
          }
        }

        if (matchedPets.length === 0) {
          if (
            category === ''
            && !isAllDup
            && !Object.prototype.hasOwnProperty.call(batchRarityMap, normTarget)
            && rawTarget.includes(',')
            && rawTarget.split(',').some((t) => findDomainEntityMatch(normalizeEmojiAwareQuery(t.trim())))
          ) {
            const domRes = await dismantleDomainEntity(cleanId, rawTarget);
            return { remove_role_id: '', remove_role_csv: '', ...domRes };
          }
          return {
            success: false,
            status: 404,
            error: 'PET_NOT_OWNED',
            remove_role_id: '',
            remove_role_csv: '',
            message: isAllDup
              ? 'Hiện không có Linh Thú hay Pháp Bảo bậc Phàm/Linh/Tiên nào có bản trùng (`> 1`) trong kho để phân rã *(bậc Thần Thoại trở lên được tự động giữ lại)*.'
              : `Không tìm thấy Linh Thú nào khớp \`${rawTarget}\` trong kho \`/linhthu\` để phân rã.`,
          };
        }

        const deleteEntries = [];
        const reduceEntries = [];
        let skippedProtectedCount = 0;
        let remainingPetRows = allUserPets.length;

        const checkPetStaffBeforeDismantleSafe = async (petId) => {
          const cleanPetId = Number(petId || 0);
          if (!cleanPetId) return { blocked: false };
          if (supabase) {
            try {
              const { data: staffRow, error: staffDbErr } = await supabase
                .from('user_shop_staff')
                .select('shop_id, slot_pos')
                .eq('pet_id', cleanPetId)
                .maybeSingle();
              if (staffDbErr) {
                const errMsg = String(staffDbErr.message || '');
                const isMissingTable = staffDbErr.code === '42P01'
                  || staffDbErr.code === 'PGRST205'
                  || /does not exist|schema cache|could not find the table/i.test(errMsg);
                if (!isMissingTable) {
                  return {
                    blocked: true,
                    error: 'STAFF_CHECK_FAILED',
                    message: `${uiEm('ui_warn')} Không thể xác minh trạng thái nhân viên \`/quanli\` lúc này — tạm khóa phân rã để bảo vệ Linh Thú!`,
                  };
                }
              } else if (staffRow) {
                return {
                  blocked: true,
                  shop_id: Number(staffRow.shop_id),
                  slot_pos: Number(staffRow.slot_pos),
                  message: `Linh Thú \`#${cleanPetId}\` đang làm Nhân Viên trong quán \`/quanli\`! Hãy tháo khỏi quầy (\`/quanli\`) trước khi phân rã hoặc hiến tế.`,
                };
              }
            } catch {
              return {
                blocked: true,
                error: 'STAFF_CHECK_FAILED',
                message: `${uiEm('ui_warn')} Không thể xác minh trạng thái nhân viên \`/quanli\` lúc này — tạm khóa phân rã để bảo vệ Linh Thú!`,
              };
            }
          }
          return assertPetNotStaffBeforeDismantle(cleanId, cleanPetId).catch(() => ({
            blocked: true,
            error: 'STAFF_CHECK_FAILED',
            message: `${uiEm('ui_warn')} Không thể xác minh trạng thái nhân viên \`/quanli\` lúc này — tạm khóa phân rã để bảo vệ Linh Thú!`,
          }));
        };

        for (const p of matchedPets) {
          if (ownedSignaturePetTypes.has(p.pet_type)) {
            skippedProtectedCount += 1;
            continue;
          }
          const qty = Math.max(1, Number(p.quantity) || 1);
          const staffCheck = await checkPetStaffBeforeDismantleSafe(p.pet_id);
          const isStaffBlocked = Boolean(!staffCheck || staffCheck.blocked || staffCheck.error);
          const isPetBusyExp = Boolean(busyExp?.isExploring && busyExp.busyPetId != null && String(p.pet_id) === String(busyExp.busyPetId));
          const isPetBusyThuTrieu = Boolean(lockedThuTrieuPetId !== null && String(p.pet_id) === String(lockedThuTrieuPetId));
          const isTowerPet = towerPetIds.has(String(p.pet_id));
          const isBaseProtected = Boolean(p.is_active || p.status === 'exploring' || isPetBusyExp || isPetBusyThuTrieu || p.status === 'injured' || p.pet_type === 'hoa_thach_nham_nham' || p.pet_type === 'cuu_vi_hong_ho' || isStaffBlocked || isTowerPet);
          if (isAllDup || isBaseProtected || remainingPetRows <= 1) {
            const extraCopies = Math.max(0, qty - 1);
            if (extraCopies > 0) {
              reduceEntries.push({ row: p, copies: extraCopies });
            } else {
              skippedProtectedCount += 1;
            }
          } else {
            deleteEntries.push({ row: p, copies: qty });
            remainingPetRows -= 1;
          }
        }

        const allOps = [...deleteEntries, ...reduceEntries];
        if (allOps.length === 0) {
          if (
            lockedThuTrieuPetId !== null
            && matchedPets.some((p) => String(p.pet_id) === String(lockedThuTrieuPetId) && Math.max(1, Number(p.quantity) || 1) <= 1)
          ) {
            return {
              success: false,
              status: 400,
              error: 'PET_BUSY_THUTRIEU',
              remove_role_id: '',
              remove_role_csv: '',
              skipped_equipped_count: skippedProtectedCount,
              message: `${em('thutrieu_wave', uiEm('ui_lock'))} Không thể phân rã Linh Thú đang khóa trong phiên \`/thutrieu\`!`,
            };
          }
          return {
            success: false,
            status: 400,
            error: 'PROTECTED_PETS_ONLY',
            remove_role_id: '',
            remove_role_csv: '',
            skipped_equipped_count: skippedProtectedCount,
            message: `Toàn bộ **${skippedProtectedCount}** Linh Thú khớp yêu cầu đều được bảo vệ *(đang xuất trận, khóa Tam Thú Thần Tháp, nhân viên \`/quanli\`, Pet khởi đầu \`hoa_thach_nham_nham\`, Cửu Vĩ Hồng Hồ hoặc Pet cuối cùng và không có bản trùng dư)*!`,
          };
        }

        let totalRefund = 0;
        let totalWalletRefund = 0;
        let totalCopies = 0;
        let shopCount = 0;
        let gachaCount = 0;
        for (const { row, copies } of allOps) {
          const petMeta = PET_BY_TYPE[row.pet_type] || SHOP_PET_BY_ID[row.pet_type] || {};
          const q = getDismantleQuote('pet', row, petMeta, now);
          totalRefund += q.refund * copies;
          totalCopies += copies;
          if (q.isShop) shopCount += copies;
          else gachaCount += copies;
        }
        for (const { row } of deleteEntries) {
          totalWalletRefund += Math.max(0, Math.floor(Number(row.wallet_lt || 0)));
        }

        const totalPetCredit = totalRefund + totalWalletRefund;
        const ltRes = totalPetCredit > 0 ? await adjustUserLinhThachAtomic(cleanId, totalPetCredit, { client: supabase }) : { ok: true, newBalance: Number(user.linh_thach || 0) };
        if (!ltRes.ok) {
          return { success: false, status: 500, error: ltRes.error || 'DISMANTLE_LT_FAILED', remove_role_id: '', remove_role_csv: '', message: 'Lỗi cộng Linh Thạch khi phân rã Linh Thú.' };
        }
        const newBalance = ltRes.newBalance !== null ? Number(ltRes.newBalance) : (Number(user.linh_thach || 0) + totalPetCredit);
        const dbPromises = [];
        if (deleteEntries.length > 0) {
          const delPetIds = deleteEntries.map((e) => e.row.pet_id);
          const delPetTypes = deleteEntries.map((e) => e.row.pet_type);
          const delPetIdSet = new Set(delPetIds.map(String));
          const liveActivePet = allUserPets.find((p) => p.is_active && !delPetIdSet.has(String(p.pet_id))) || null;
          if (liveActivePet) {
            const rebindQ = supabase
              .from('user_pet_items')
              .update({ equipped_to_pet: liveActivePet.pet_type })
              .eq('user_id', cleanId)
              .in('equipped_to_pet', delPetTypes);
            dbPromises.push(
              typeof rebindQ.not === 'function'
                ? rebindQ.not('slot', 'is', null)
                : rebindQ.in('slot', ['weapon', 'gem', 'soul']),
            );
            const clearUnslottedQ = supabase
              .from('user_pet_items')
              .update({ equipped_to_pet: null, slot: null })
              .eq('user_id', cleanId)
              .in('equipped_to_pet', delPetTypes);
            if (typeof clearUnslottedQ.is === 'function') {
              dbPromises.push(clearUnslottedQ.is('slot', null));
            }
          } else {
            dbPromises.push(supabase.from('user_pet_items').update({ equipped_to_pet: null, slot: null }).eq('user_id', cleanId).in('equipped_to_pet', delPetTypes));
          }
          dbPromises.push(supabase.from('user_pets').delete().in('pet_id', delPetIds));
          dbPromises.push(clearStaleLoadoutReferences(cleanId, { petIds: delPetIds, nowIso: now.toISOString() }));
        }
        for (const { row } of reduceEntries) {
          const patch = Number(row.non_gacha_qty || 0) > 1 ? { quantity: 1, non_gacha_qty: 1 } : { quantity: 1 };
          dbPromises.push(supabase.from('user_pets').update(patch).eq('pet_id', row.pet_id));
        }
        const dbResults = await Promise.all(dbPromises);
        const dbErr = dbResults.find((r) => r?.error)?.error;
        if (dbErr) {
          if (totalPetCredit > 0) await adjustUserLinhThachAtomic(cleanId, -totalPetCredit, { client: supabase }).catch(() => {});
          return { success: false, status: 500, error: 'DISMANTLE_PET_FAILED', remove_role_id: '', remove_role_csv: '', message: 'Lỗi cập nhật kho Linh Thú khi phân rã, đã hoàn tác Linh Thạch.' };
        }
        await trackQuestActivity(cleanId, { craftDelta: 1, now });
        await invalidateInventoryCache(cleanId);

        const previewNames = allOps.slice(0, 6).map(({ row, copies }) => `**${row.pet_name}**${copies > 1 ? ` ×${copies}` : ''}`).join(', ');
        const moreTxt = allOps.length > 6 ? ` *... (+${allOps.length - 6} pet)*` : '';
        return {
          success: true,
          category: 'pet',
          batch: true,
          dismantled_count: totalCopies,
          skipped_equipped_count: skippedProtectedCount,
          remove_role_id: '',
          remove_role_csv: '',
          refund_linh_thach: totalRefund,
          linh_thach: newBalance,
          linh_thach_fmt: newBalance.toLocaleString('vi-VN'),
          message: [
            `${em('su_pet_paw')} Đã giải phóng / phân rã hàng loạt **${totalCopies} Linh Thú**: ${previewNames}${moreTxt}`,
            `• Tổng thu hồi: **+${totalRefund.toLocaleString('vi-VN')}** ${em('su_linhthach')} **Linh Thạch** *(Mua Shop 25%: ${shopCount} • Gacha chuẩn: ${gachaCount})*`,
            (skippedProtectedCount > 0 || reduceEntries.length > 0) ? `• Đã tự động **giữ lại bản chính** cho các Linh Thú đang xuất trận / tân thủ / sưu tầm.` : '',
            `• Số dư hiện tại: **${newBalance.toLocaleString('vi-VN')} Linh Thạch**`,
          ].filter(Boolean).join('\n'),
        };
      }

      const matchedPet = allUserPets.find((p) =>
        String(p.pet_id) === resolvedSingle
        || p.pet_type.toLowerCase() === normTarget
        || normalizeTargetText(p.pet_name) === normTarget);

      if (matchedPet) {
        if (ownedSignaturePetTypes.has(matchedPet.pet_type)) {
          return {
            success: false,
            status: 400,
            error: 'PET_LOCKED_BY_SIGNATURE_RELIC',
            remove_role_id: '',
            remove_role_csv: '',
            message: `${uiEm('ui_lock')} Không thể phân rã **${matchedPet.pet_name}** vì bạn đang sở hữu **Trấn Bảo / Huyết Vực Cứu Cực** chuyên dụng của Linh Thú này (khóa bảo vệ 2 chiều)!`,
          };
        }
        const qty = Math.max(1, Number(matchedPet.quantity) || 1);
        const isPetBusyExp = Boolean(busyExp?.isExploring && busyExp.busyPetId != null && String(matchedPet.pet_id) === String(busyExp.busyPetId));
        const isPetBusyThuTrieu = Boolean(lockedThuTrieuPetId !== null && String(matchedPet.pet_id) === String(lockedThuTrieuPetId));
        const staffCheck = await (async () => {
          const cleanPetId = Number(matchedPet.pet_id || 0);
          if (!cleanPetId) return { blocked: false };
          if (supabase) {
            try {
              const { data: staffRow, error: staffDbErr } = await supabase
                .from('user_shop_staff')
                .select('shop_id, slot_pos')
                .eq('pet_id', cleanPetId)
                .maybeSingle();
              if (staffDbErr) {
                const errMsg = String(staffDbErr.message || '');
                const isMissingTable = staffDbErr.code === '42P01'
                  || staffDbErr.code === 'PGRST205'
                  || /does not exist|schema cache|could not find the table/i.test(errMsg);
                if (!isMissingTable) {
                  return {
                    blocked: true,
                    error: 'STAFF_CHECK_FAILED',
                    message: `${uiEm('ui_warn')} Không thể xác minh trạng thái nhân viên \`/quanli\` lúc này — tạm khóa phân rã để bảo vệ Linh Thú!`,
                  };
                }
              } else if (staffRow) {
                return {
                  blocked: true,
                  shop_id: Number(staffRow.shop_id),
                  slot_pos: Number(staffRow.slot_pos),
                  message: `Linh Thú \`#${cleanPetId}\` đang làm Nhân Viên trong quán \`/quanli\`! Hãy tháo khỏi quầy (\`/quanli\`) trước khi phân rã hoặc hiến tế.`,
                };
              }
            } catch {
              return {
                blocked: true,
                error: 'STAFF_CHECK_FAILED',
                message: `${uiEm('ui_warn')} Không thể xác minh trạng thái nhân viên \`/quanli\` lúc này — tạm khóa phân rã để bảo vệ Linh Thú!`,
              };
            }
          }
          return assertPetNotStaffBeforeDismantle(cleanId, cleanPetId).catch(() => ({
            blocked: true,
            error: 'STAFF_CHECK_FAILED',
            message: `${uiEm('ui_warn')} Không thể xác minh trạng thái nhân viên \`/quanli\` lúc này — tạm khóa phân rã để bảo vệ Linh Thú!`,
          }));
        })();
        const isStaffBlocked = Boolean(!staffCheck || staffCheck.blocked || staffCheck.error);
        const isTowerPet = towerPetIds.has(String(matchedPet.pet_id));
        const isBaseProtected = Boolean(
          matchedPet.pet_type === 'hoa_thach_nham_nham'
          || matchedPet.pet_type === 'cuu_vi_hong_ho'
          || matchedPet.is_active
          || matchedPet.status === 'exploring'
          || isPetBusyExp
          || isPetBusyThuTrieu
          || matchedPet.status === 'injured'
          || isStaffBlocked
          || isTowerPet
          || allUserPets.length <= 1
        );

        if (qty <= 1) {
          if (matchedPet.status === 'exploring' || isPetBusyExp) {
            return { success: false, status: 400, error: 'PET_BUSY_EXPLORING', remove_role_id: '', remove_role_csv: '', message: `${uiEm('ui_compass_dir')} Không thể phân rã **${matchedPet.pet_name}** khi đang đi Khám Phá Bản Đồ (\`/explorer\`)!` };
          }
          if (isPetBusyThuTrieu) {
            return { success: false, status: 400, error: 'PET_BUSY_THUTRIEU', remove_role_id: '', remove_role_csv: '', message: `${em('thutrieu_wave', uiEm('ui_lock'))} Không thể phân rã **${matchedPet.pet_name}** khi đang tham gia phiên \`/thutrieu\`!` };
          }
          if (matchedPet.status === 'injured') {
            return { success: false, status: 400, error: 'PET_INJURED', remove_role_id: '', remove_role_csv: '', message: `${uiEm('ui_heal_band')} Không thể phân rã **${matchedPet.pet_name}** khi đang Trọng Thương!` };
          }
          if (matchedPet.pet_type === 'hoa_thach_nham_nham') {
            return { success: false, status: 400, error: 'STARTER_PET_PROTECTED', remove_role_id: '', remove_role_csv: '', message: 'Không thể phân rã Linh Thú khởi đầu **Hóa Thạch Nham Nham Thú**!' };
          }
          if (matchedPet.pet_type === 'cuu_vi_hong_ho') {
            return { success: false, status: 400, error: 'EXCLUSIVE_PET_PROTECTED', remove_role_id: '', remove_role_csv: '', message: 'Không thể phân rã Linh Thú độc tôn **Cửu Vĩ Hồng Hồ**!' };
          }
          if (matchedPet.is_active) {
            return { success: false, status: 400, error: 'ACTIVE_PET_PROTECTED', remove_role_id: '', remove_role_csv: '', message: `Không thể phân rã **${matchedPet.pet_name}** khi đang xuất trận! Hãy đổi sang Linh Thú khác bằng \`/linhthu hanh_dong:active\` trước.` };
          }
          if (allUserPets.length <= 1) {
            return { success: false, status: 400, error: 'LAST_PET_PROTECTED', remove_role_id: '', remove_role_csv: '', message: 'Không thể phân rã Linh Thú cuối cùng trong kho!' };
          }
          if (isTowerPet) {
            return { success: false, status: 400, error: 'PET_LOCKED_TEAM_TOWER', remove_role_id: '', remove_role_csv: '', message: `${uiEm('ui_lock')} Không thể phân rã **${matchedPet.pet_name}** khi đang khóa trong đội hình **Tam Thú Thần Tháp** (\`/nhiemvu\`)! Hãy tháo khỏi đội hình Tháp trước.` };
          }
          if (isStaffBlocked) {
            return { success: false, status: 400, error: staffCheck?.error || 'PET_STAFF_PROTECTED', remove_role_id: '', remove_role_csv: '', message: staffCheck?.message || `${uiEm('ui_warn')} Không thể phân rã Linh Thú đang làm Nhân Viên trong \`/quanli\`.` };
          }
        }

        const copiesToDismantle = isBaseProtected ? (qty - 1) : qty;
        const petMeta = PET_BY_TYPE[matchedPet.pet_type] || SHOP_PET_BY_ID[matchedPet.pet_type] || {};
        const quote = getDismantleQuote('pet', matchedPet, petMeta, now);
        const baseValue = quote.baseValue;
        const refundLinhThach = quote.refund * copiesToDismantle;
        const petWalletRefund = !isBaseProtected ? Math.max(0, Math.floor(Number(matchedPet.wallet_lt || 0))) : 0;
        const totalPetCredit = refundLinhThach + petWalletRefund;
        const ltRes = totalPetCredit > 0 ? await adjustUserLinhThachAtomic(cleanId, totalPetCredit, { client: supabase }) : { ok: true, newBalance: Number(user.linh_thach || 0) };
        if (!ltRes.ok) {
          return { success: false, status: 500, error: ltRes.error || 'DISMANTLE_LT_FAILED', remove_role_id: '', remove_role_csv: '', message: 'Lỗi cộng Linh Thạch khi phân rã Linh Thú.' };
        }
        const newBalance = ltRes.newBalance !== null ? Number(ltRes.newBalance) : (Number(user.linh_thach || 0) + totalPetCredit);

        const dbOps = [];
        if (isBaseProtected) {
          const keepPetPatch = Number(matchedPet.non_gacha_qty || 0) > 1 ? { quantity: 1, non_gacha_qty: 1 } : { quantity: 1 };
          dbOps.push(supabase.from('user_pets').update(keepPetPatch).eq('pet_id', matchedPet.pet_id));
        } else {
          const liveActivePet = allUserPets.find((p) => p.is_active && String(p.pet_id) !== String(matchedPet.pet_id)) || null;
          if (liveActivePet) {
            const rebindQ = supabase
              .from('user_pet_items')
              .update({ equipped_to_pet: liveActivePet.pet_type })
              .eq('user_id', cleanId)
              .eq('equipped_to_pet', matchedPet.pet_type);
            dbOps.push(
              typeof rebindQ.not === 'function'
                ? rebindQ.not('slot', 'is', null)
                : rebindQ.in('slot', ['weapon', 'gem', 'soul']),
            );
            const clearUnslottedQ = supabase
              .from('user_pet_items')
              .update({ equipped_to_pet: null, slot: null })
              .eq('user_id', cleanId)
              .eq('equipped_to_pet', matchedPet.pet_type);
            if (typeof clearUnslottedQ.is === 'function') {
              dbOps.push(clearUnslottedQ.is('slot', null));
            }
          } else {
            dbOps.push(supabase.from('user_pet_items').update({ equipped_to_pet: null, slot: null }).eq('user_id', cleanId).eq('equipped_to_pet', matchedPet.pet_type));
          }
          dbOps.push(supabase.from('user_pets').delete().eq('pet_id', matchedPet.pet_id));
          dbOps.push(clearStaleLoadoutReferences(cleanId, { petIds: [matchedPet.pet_id], nowIso: now.toISOString() }));
        }
        const dbResults = await Promise.all(dbOps);
        const dbErr = dbResults.find((r) => r?.error)?.error;
        if (dbErr) {
          if (totalPetCredit > 0) await adjustUserLinhThachAtomic(cleanId, -totalPetCredit, { client: supabase }).catch(() => {});
          return { success: false, status: 500, error: 'DISMANTLE_PET_FAILED', remove_role_id: '', remove_role_csv: '', message: 'Lỗi cập nhật Linh Thú khi phân rã, đã hoàn tác Linh Thạch.' };
        }
        await trackQuestActivity(cleanId, { craftDelta: 1, now });
        await invalidateInventoryCache(cleanId);

        const quoteLine = quote.isShop
          ? `• Giá trị mua Shop: **${baseValue.toLocaleString('vi-VN')}** ${em('su_linhthach')} → Hoàn trả **${quote.refundPct}%**${copiesToDismantle > 1 ? ` (×${copiesToDismantle} bản)` : ''}: **+${refundLinhThach.toLocaleString('vi-VN')}** ${em('su_linhthach')} **Linh Thạch**`
          : `• Nguồn **Gacha / Quà** *(giá phân rã chuẩn chống farm${copiesToDismantle > 1 ? ` ×${copiesToDismantle} bản` : ''})*: **+${refundLinhThach.toLocaleString('vi-VN')}** ${em('su_linhthach')} **Linh Thạch**`;

        return {
          success: true,
          category: 'pet',
          source: quote.source,
          pet_type: matchedPet.pet_type,
          pet_name: matchedPet.pet_name,
          dismantled_count: copiesToDismantle,
          remove_role_id: '',
          remove_role_csv: '',
          base_value: baseValue,
          refund_linh_thach: refundLinhThach,
          linh_thach: newBalance,
          linh_thach_fmt: newBalance.toLocaleString('vi-VN'),
          message: `${em('su_pet_paw')} Đã giải phóng / phân rã **${copiesToDismantle > 1 ? `${copiesToDismantle}× ` : ''}${matchedPet.pet_name}**${isBaseProtected ? ' *(giữ lại 1 bản chính đang dùng)*' : ''}!\n${quoteLine}\n• Số dư hiện tại: **${newBalance.toLocaleString('vi-VN')} Linh Thạch**`,
        };
      }
    }

    if (category === '') {
      const matchedDom = findDomainEntityMatch(resolvedSingle) || findDomainEntityMatch(rawTarget);
      if (matchedDom) {
        const domRes = await dismantleDomainEntity(cleanId, matchedDom.id);
        return { remove_role_id: '', remove_role_csv: '', ...domRes };
      }
    }

    return {
      success: false,
      status: 404,
      error: 'DISMANTLE_TARGET_NOT_FOUND',
      remove_role_id: '',
      remove_role_csv: '',
      message: `Không tìm thấy Role, Pháp Bảo hoặc Linh Thú nào khớp \`${rawTarget}\` trong túi đồ \`/inv\`.\n• *Lưu ý: Chỉ những Role/Vật phẩm do Bot cấp qua \`/shop\` hoặc \`/roll\` (có trong \`/inv\`) mới có thể phân rã!*`,
    };
  });
}

function extractPetQueryTokens(rawInput) {
  let s = String(rawInput || '').trim();
  if (!s) return { cleanRaw: '', idNeedle: '', lowerType: '', baseType: '', folded: '', foldedCompact: '' };
  const inlineEmoji = s.match(/<a?:([a-zA-Z0-9_]+):\d+>/);
  if (inlineEmoji) {
    s = inlineEmoji[1];
  }
  const emojiAware = normalizeEmojiAwareQuery(s);
  const idNeedle = String(emojiAware || '').trim().replace(/^#/, '').trim();
  const lowerType = idNeedle.toLowerCase();
  const baseType = lowerType.replace(/_(evo|hn|hon_nguyen)$/, '');
  const folded = foldViText(idNeedle);
  const foldedCompact = folded.replace(/[\s_]+/g, '');
  return { cleanRaw: s, idNeedle, lowerType, baseType, folded, foldedCompact };
}

function matchOwnedPetByQuery(pets = [], rawQuery = '', preferredPetId = '') {
  const list = Array.isArray(pets) ? pets : [];
  if (list.length === 0) return null;

  const cleanPreferredId = String(preferredPetId ?? '').trim().replace(/^#/, '').trim();
  if (cleanPreferredId) {
    const byPrefId = list.find((p) => String(p.pet_id) === cleanPreferredId);
    if (byPrefId) return byPrefId;
  }

  const { idNeedle, lowerType, baseType, folded, foldedCompact } = extractPetQueryTokens(rawQuery);
  if (!idNeedle) return null;

  const byId = list.find((p) => String(p.pet_id) === idNeedle);
  if (byId) return byId;

  const byType = list.find((p) => {
    const pt = String(p.pet_type || '').toLowerCase();
    return pt === lowerType || (baseType && pt === baseType);
  });
  if (byType) return byType;

  if (!folded) return null;

  const getCandidateNames = (p) => {
    const pt = String(p.pet_type || '');
    const meta = PET_BY_TYPE[pt] || {};
    const evo = pt === 'cuu_vi_hong_ho' ? FUYUMI_SUPREME_EVOLUTION : ALL_PET_EVOLUTIONS[pt];
    const hn = ALL_V20_HON_NGUYEN_BY_PET[pt];
    return [
      foldViText(p.pet_name || ''),
      foldViText(meta.pet_name || ''),
      foldViText(evo?.evolved_name || ''),
      foldViText(hn?.hon_nguyen_name || ''),
      foldViText(pt.replace(/_/g, ' ')),
    ].filter(Boolean);
  };

  const exactFolded = list.find((p) => getCandidateNames(p).some((n) => n === folded || n.replace(/\s+/g, '') === foldedCompact));
  if (exactFolded) return exactFolded;

  if (folded.length >= 2) {
    const sortBest = (candidates) => candidates.sort((a, b) =>
      ((b.is_active ? 1 : 0) - (a.is_active ? 1 : 0))
      || (String(a.pet_name || '').length - String(b.pet_name || '').length)
      || ((Number(b.power_score) || 0) - (Number(a.power_score) || 0)))[0] || null;

    const prefixHits = list.filter((p) =>
      getCandidateNames(p).some((n) => n.startsWith(folded) || n.replace(/\s+/g, '').startsWith(foldedCompact)));
    if (prefixHits.length > 0) return sortBest(prefixHits);

    const containsHits = list.filter((p) =>
      getCandidateNames(p).some((n) => n.includes(folded) || (foldedCompact.length >= 3 && n.replace(/\s+/g, '').includes(foldedCompact))));
    if (containsHits.length > 0) return sortBest(containsHits);
  }

  return null;
}

export async function setActivePet(userId, petIdentifier) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return {
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      title: `${uiEm('ui_warn')} ID KHÔNG HỢP LỆ`,
      color: '#ef4444',
      description: 'ID người dùng không hợp lệ.',
      message: 'ID người dùng không hợp lệ.',
    };
  }
  const { idNeedle } = extractPetQueryTokens(petIdentifier);
  if (!idNeedle) {
    const emptyMsg = 'Vui lòng nhập tên hoặc mã ID Linh Thú ở tham số linh_thu!';
    return {
      success: false,
      status: 400,
      error: 'MISSING_PET_IDENTIFIER',
      title: `${uiEm('ui_warn')} CHƯA NHẬP LINH THÚ`,
      color: '#ef4444',
      description: emptyMsg,
      message: emptyMsg,
    };
  }
  if (!supabase) {
    return {
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      title: `${uiEm('ui_warn')} HỆ THỐNG ĐANG BẬN`,
      color: '#ef4444',
      description: 'Supabase chưa sẵn sàng.',
      message: 'Supabase chưa sẵn sàng.',
    };
  }

  const { withLoadoutLock, syncActiveLoadoutFromCurrentGear } = await import('./loadoutService.js');
  return withLoadoutLock(cleanId, async () => {
    await ensureUserInitialized(cleanId);

    const { data: pets } = await supabase.from('user_pets').select('*').eq('user_id', cleanId);
    const target = matchOwnedPetByQuery(pets || [], petIdentifier);

    if (!target) {
      const notFoundMsg = `Bạn không sở hữu Linh Thú '${petIdentifier}'.`;
      return {
        success: false,
        status: 404,
        error: 'PET_NOT_FOUND',
        title: `${uiEm('ui_warn')} KHÔNG TÌM THẤY LINH THÚ`,
        color: '#ef4444',
        description: notFoundMsg,
        message: notFoundMsg,
      };
    }
    if (target.status === 'exploring') {
      const busyMsg = `${uiEm('ui_compass_dir')} Linh Thú **${target.pet_name}** hiện đang đi **Khám Phá Bản Đồ** (\`/explorer\`) nên chưa thể chọn làm Linh Thú xuất trận! Hãy chọn một Linh Thú khác đang rảnh.`;
      return {
        success: false,
        status: 400,
        error: 'PET_BUSY_EXPLORING',
        title: `${uiEm('ui_compass_dir')} LINH THÚ ĐANG KHÁM PHÁ`,
        color: '#ef4444',
        description: busyMsg,
        message: busyMsg,
      };
    }
    if (target.status === 'injured') {
      const injuredMsg = `${uiEm('ui_heal_band')} Linh Thú Độc Nhất **${target.pet_name}** đang bị **Trọng Thương**! Hãy dùng **Cửu Chuyển Hoàn Hồn Lộ** trong \`/explorer\` để hồi sinh trước khi xuất trận.`;
      return {
        success: false,
        status: 400,
        error: 'PET_INJURED',
        title: `${uiEm('ui_heal_band')} LINH THÚ TRỌNG THƯƠNG`,
        color: '#ef4444',
        description: injuredMsg,
        message: injuredMsg,
      };
    }

    const prevActivePet = (pets || []).find((p) => p.is_active);
    if (prevActivePet && String(prevActivePet.pet_id) !== String(target.pet_id)) {
      await onActivePetOrPowerChanged(cleanId, { previousActivePetId: prevActivePet.pet_id });
    }
    const { error: deactErr } = await supabase.from('user_pets').update({ is_active: false }).eq('user_id', cleanId);
    if (deactErr) {
      return { success: false, status: 500, error: 'SET_ACTIVE_PET_FAILED', message: 'Không thể cập nhật trạng thái Linh Thú xuất trận.' };
    }
    const { error: actErr } = await supabase.from('user_pets').update({ is_active: true }).eq('pet_id', target.pet_id);
    if (actErr) {
      if (prevActivePet?.pet_id) {
        try { await supabase.from('user_pets').update({ is_active: true }).eq('pet_id', prevActivePet.pet_id); } catch {}
      }
      return { success: false, status: 500, error: 'SET_ACTIVE_PET_FAILED', message: 'Không thể xuất trận Linh Thú này, đã giữ nguyên Linh Thú cũ.' };
    }

    // [RT3-03] Sync equipped_to_pet on all currently equipped items (slot != null) so /phapbao, /profile & dismantle stay 100% consistent
    const syncItemsQ = supabase
      .from('user_pet_items')
      .update({ equipped_to_pet: target.pet_type })
      .eq('user_id', cleanId);
    await Promise.resolve(
      typeof syncItemsQ.not === 'function'
        ? syncItemsQ.not('slot', 'is', null)
        : syncItemsQ.in('slot', ['weapon', 'gem', 'soul']),
    ).catch(() => {});

    await onActivePetOrPowerChanged(cleanId, { newActivePetId: target.pet_id, skipOutgoingSettle: true });
    const syncedRow = await syncActiveLoadoutFromCurrentGear(cleanId).catch(() => null);
    invalidateInventoryCache(cleanId);
    let activeSlot = [1, 2, 3].includes(Number(syncedRow?.slot_index)) ? Number(syncedRow.slot_index) : null;
    if (activeSlot === null) {
      try {
        const { data: uSlotRow } = await supabase.from('users').select('active_loadout_slot').eq('user_id', cleanId).maybeSingle();
        if ([1, 2, 3].includes(Number(uSlotRow?.active_loadout_slot))) {
          activeSlot = Number(uSlotRow.active_loadout_slot);
        }
      } catch {
        // ignore minimal mock error
      }
      if (activeSlot === null) activeSlot = 1;
    }

    const grade = normalizeEnchantGrade(target.enchant_grade || 'D');
    const okMsg = `${petEmoji(target.pet_type, em('su_pet_paw'), Boolean(target.is_evolved), Boolean(target.is_hon_nguyen))} ${gradeEmoji(grade)} Đã trang bị vào **Bộ ${activeSlot}**: Linh Thú **${target.pet_name}** (Lv.${target.level} • ${target.star} ${em('su_realm_star')})!`;
    return {
      success: true,
      active_loadout_slot: activeSlot,
      active_pet: { ...target, enchant_grade: grade, is_active: true },
      title: `${em('su_pet_paw')} ĐÃ ĐỔI LINH THÚ XUẤT TRẬN`,
      color: '#10b981',
      description: okMsg,
      message: okMsg,
    };
  });
}

export const PET_LEVEL_MAX_BONUS_PCT = 5.50; // Lv.1 -> Lv.100 = +550%
export const PET_LEVEL_GROWTH_STEP = PET_LEVEL_MAX_BONUS_PCT / 99; // ~+5.5556%/cấp
export const PET_STAR_GROWTH_STEP = 0.15; // 1★ -> 10★ = +135%
export const PET_EXP_PER_LEVEL_MULT = 100; // NeedEXP(Lv) = Lv * 100 (Lv.1 -> 100)
export const PET_EXP_PER_LQ = 8; // 1 Linh Qua = 8 EXP (Role/Realm EXP buffs NEVER apply)
export const PET_EXP_PER_PILL_ESS_1 = 1200; // Linh Qua Thanh Tam Dan
export const PET_EXP_PER_PILL_ESS_2 = 3000; // Hong Mong Tao Hoa Dan

export function getPetExpRequiredForLevel(level) {
  const lv = Math.min(100, Math.max(1, Math.floor(Number(level) || 1)));
  return lv >= 100 ? 0 : lv * PET_EXP_PER_LEVEL_MULT;
}

export function buildPetExpProgressBar(curExp, needExp, width = 10) {
  const w = Math.max(4, Math.min(20, Math.floor(Number(width) || 10)));
  const need = Math.max(0, Number(needExp) || 0);
  if (need <= 0) return '▓'.repeat(w);
  const ratio = Math.min(1, Math.max(0, Number(curExp || 0) / need));
  const filled = Math.min(w, Math.max(0, Math.round(ratio * w)));
  return `${'▓'.repeat(filled)}${'░'.repeat(w - filled)}`;
}

export function computePetExpBetweenLevels(curLv, curExp, targetLv) {
  const startLv = Math.min(100, Math.max(1, Math.floor(Number(curLv) || 1)));
  const goalLv = Math.min(100, Math.max(startLv, Math.floor(Number(targetLv) || startLv)));
  if (goalLv <= startLv || startLv >= 100) return 0;
  const needFirst = getPetExpRequiredForLevel(startLv);
  let total = Math.max(0, needFirst - Math.max(0, Number(curExp) || 0));
  for (let l = startLv + 1; l < goalLv; l += 1) {
    total += getPetExpRequiredForLevel(l);
  }
  return total;
}

export function computePetLevelLtCost(curLv, curExp, targetLv) {
  const startLv = Math.min(100, Math.max(1, Math.floor(Number(curLv) || 1)));
  const goalLv = Math.min(100, Math.max(startLv, Math.floor(Number(targetLv) || startLv)));
  if (goalLv <= startLv || startLv >= 100) return 0;
  const needFirst = Math.max(1, getPetExpRequiredForLevel(startLv));
  const curFrac = Math.min(0.95, Math.max(0, Number(curExp || 0) / needFirst));
  let ltCost = Math.max(1, Math.round((startLv * 50) * (1 - curFrac)));
  for (let lvl = startLv + 1; lvl < goalLv; lvl += 1) {
    ltCost += lvl * 50;
  }
  return ltCost;
}

export function simulatePetExpGain(curLv, curExp, addedExp) {
  let lv = Math.min(100, Math.max(1, Math.floor(Number(curLv) || 1)));
  let exp = Math.max(0, Math.floor(Number(curExp) || 0)) + Math.max(0, Math.floor(Number(addedExp) || 0));
  const startLv = lv;
  while (lv < 100) {
    const need = getPetExpRequiredForLevel(lv);
    if (exp < need) break;
    exp -= need;
    lv += 1;
  }
  let wastedExp = 0;
  if (lv >= 100) {
    wastedExp = exp;
    exp = 0;
  }
  const needNext = getPetExpRequiredForLevel(lv);
  const pct = lv >= 100 ? 100 : Math.min(99, Math.floor((exp / Math.max(1, needNext)) * 100));
  return {
    newLevel: lv,
    newExp: exp,
    needNext,
    pct,
    levelsGained: lv - startLv,
    wastedExp,
  };
}

// Offline mock store cho unit test Pet Upgrade (Ver 1.8A)
const memPetUpgradeStore = {
  users: new Map(),
  pets: new Map(),
  inventory: new Map(),
  frames: new Map(),
};

export function __resetPetUpgradeTestStore(seed = null) {
  supabase = seed !== null ? null : _supabase;
  memPetUpgradeStore.users.clear();
  memPetUpgradeStore.pets.clear();
  memPetUpgradeStore.inventory.clear();
  memPetUpgradeStore.frames.clear();
  if (seed && typeof seed === 'object') {
    for (const [uid, data] of Object.entries(seed)) {
      const id = String(uid);
      memPetUpgradeStore.users.set(id, {
        user_id: id,
        username: data.username || `TuSi_${id}`,
        linh_thach: Number(data.linh_thach ?? 0),
        farm_essence: Number(data.farm_essence ?? 0),
        avatar_frame: data.avatar_frame || 'default',
        background_url: data.background_url || 'default_background.png',
      });
      memPetUpgradeStore.pets.set(id, (data.pets || []).map((p, idx) => ({
        pet_id: p.pet_id || `${id}_pet_${idx + 1}`,
        user_id: id,
        level: 1,
        exp: 0,
        star: 1,
        atk: 100,
        def: 100,
        spd: 100,
        power_score: 750,
        is_active: idx === 0,
        ...p,
      })));
      memPetUpgradeStore.inventory.set(id, { ...(data.inventory || {}) });
      memPetUpgradeStore.frames.set(id, Array.isArray(data.owned_frames) ? [...data.owned_frames] : []);
    }
  }
}

export function __getPetUpgradeTestState(userId) {
  const id = String(userId);
  return {
    user: memPetUpgradeStore.users.get(id) || null,
    pets: (memPetUpgradeStore.pets.get(id) || []).map((p) => ({ ...p })),
    inventory: { ...(memPetUpgradeStore.inventory.get(id) || {}) },
  };
}

export function computeScaledPetBaseStats(baseMeta = {}, level = 1, star = 1, isEvolved = false, isHonNguyen = false) {
  const lvl = Math.min(100, Math.max(1, Number(level) || 1));
  const st = Math.min(10, Math.max(1, Number(star) || 1));
  const baseAtk = Math.max(10, Number(baseMeta.base_atk ?? baseMeta.atk ?? 100));
  const baseDef = Math.max(10, Number(baseMeta.base_def ?? baseMeta.def ?? 100));
  const baseSpd = Math.max(10, Number(baseMeta.base_spd ?? baseMeta.spd ?? 100));
  const mult = 1 + (lvl - 1) * PET_LEVEL_GROWTH_STEP + (st - 1) * PET_STAR_GROWTH_STEP;
  const evo = isEvolved && baseMeta?.pet_type
    ? (baseMeta.pet_type === 'cuu_vi_hong_ho' ? FUYUMI_SUPREME_EVOLUTION : ALL_PET_EVOLUTIONS[baseMeta.pet_type])
    : null;
  const hn = isHonNguyen && baseMeta?.pet_type ? ALL_V20_HON_NGUYEN_BY_PET[baseMeta.pet_type] : null;
  const evoAtkMult = (evo ? Number(evo.stat_mult?.atk || 1) : 1) * (hn ? Number(hn.stat_mult?.atk || 1) : 1);
  const evoDefMult = (evo ? Number(evo.stat_mult?.def || 1) : 1) * (hn ? Number(hn.stat_mult?.def || 1) : 1);
  const evoSpdMult = (evo ? Number(evo.stat_mult?.spd || 1) : 1) * (hn ? Number(hn.stat_mult?.spd || 1) : 1);
  const atk = Math.round(Math.max(baseAtk + (lvl - 1) * 5, Math.round(baseAtk * mult)) * evoAtkMult);
  const def = Math.round(Math.max(baseDef + (lvl - 1) * 5, Math.round(baseDef * mult)) * evoDefMult);
  const spd = Math.round(Math.max(baseSpd + (lvl - 1) * 4, Math.round(baseSpd * mult)) * evoSpdMult);
  const power_score = atk * 3 + def * 2 + spd * 2 + lvl * 50;
  return { atk, def, spd, power_score, multiplier: mult, is_evolved: Boolean(evo), is_hon_nguyen: Boolean(hn) };
}

function parsePetUpgradeGoal(rawGoal, mode = 'level', asUiEmbed = false) {
  const hasRawGoal = rawGoal !== null && rawGoal !== undefined && String(rawGoal).trim() !== '';
  if (!hasRawGoal) return { ok: true, goal: null };
  const parsedGoal = parsePositiveSafeInt(rawGoal, { min: 1 });
  if (parsedGoal !== null) return { ok: true, goal: parsedGoal };

  const isStar = mode === 'star';
  const errCode = isStar ? 'INVALID_TARGET_STAR' : 'INVALID_TARGET_LEVEL';
  const msg = isStar
    ? `Mục tiêu Sao (\`${rawGoal}\`) không hợp lệ! Vui lòng nhập số nguyên dương.`
    : `Mục tiêu Cấp (\`${rawGoal}\`) không hợp lệ! Vui lòng nhập số nguyên dương.`;
  if (!asUiEmbed) {
    return { ok: false, res: { success: false, status: 400, error: errCode, message: msg } };
  }
  return {
    ok: false,
    res: {
      success: false,
      status: 400,
      ui_variant: 'error',
      error: errCode,
      title: `${uiEm('ui_warn')} ${isStar ? 'Mục tiêu Sao không hợp lệ' : 'Mục tiêu Cấp không hợp lệ'}`,
      description: msg,
      message: msg,
      color: '#ef4444',
    },
  };
}

export async function upgradePet(userId, petIdentifier, mode = 'level', targetGoal = null) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  const normMode = String(mode || 'level').trim().toLowerCase() === 'star' ? 'star' : 'level';
  const goalCheck = parsePetUpgradeGoal(targetGoal, normMode, false);
  if (!goalCheck.ok) return goalCheck.res;
  const parsedGoal = goalCheck.goal;
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Supabase chưa sẵn sàng.' };

  return withGlobalUserLock(cleanId, async () => {
  const { user } = await ensureUserInitialized(cleanId);
  if (!user) return { success: false, status: 500, error: 'USER_INIT_FAILED', message: 'Không thể khởi tạo hồ sơ.' };
  const { data: pets } = await supabase.from('user_pets').select('*').eq('user_id', cleanId);

  const rawPetStr = String(petIdentifier || '').trim();
  const target = rawPetStr
    ? matchOwnedPetByQuery(pets || [], rawPetStr)
    : (pets || []).find((p) => p.is_active) || (pets || [])[0];

  if (!target) {
    return { success: false, status: 404, error: 'PET_NOT_FOUND', message: 'Không tìm thấy Linh Thú để nâng cấp.' };
  }

  const baseMeta = PET_BY_TYPE[target.pet_type] || { base_atk: target.atk, base_def: target.def, base_spd: target.spd };

  if (normMode === 'star') {
    const currentStar = Number(target.star || 1);
    const currentLvl = Number(target.level || 1);
    if (currentStar >= 10) {
      return { success: false, status: 400, error: 'MAX_STAR', message: `**${target.pet_name}** đã đạt tối đa **10 Sao** ${em('su_realm_star')}!` };
    }
    const nextStar = parsedGoal !== null
      ? Math.min(10, Math.max(currentStar + 1, parsedGoal))
      : currentStar + 1;

    if (parsedGoal !== null && parsedGoal <= currentStar) {
      return { success: false, status: 400, error: 'INVALID_TARGET_STAR', message: `Mục tiêu Sao (\`${parsedGoal}\`) phải lớn hơn bậc sao hiện tại (**${currentStar}★**)!` };
    }

    let stoneCost = 0;
    let ltCost = 0;
    for (let s = currentStar; s < nextStar; s += 1) {
      stoneCost += s;
      ltCost += s * 200;
    }
    const curScaled = computeScaledPetBaseStats(baseMeta, currentLvl, currentStar, Boolean(target.is_evolved), Boolean(target.is_hon_nguyen));
    const nextScaled = computeScaledPetBaseStats(baseMeta, currentLvl, nextStar, Boolean(target.is_evolved), Boolean(target.is_hon_nguyen));
    const newAtk = Math.max(nextScaled.atk, Number(target.atk || 0) + Math.max(0, nextScaled.atk - curScaled.atk));
    const newDef = Math.max(nextScaled.def, Number(target.def || 0) + Math.max(0, nextScaled.def - curScaled.def));
    const newSpd = Math.max(nextScaled.spd, Number(target.spd || 0) + Math.max(0, nextScaled.spd - curScaled.spd));

    const currentBal = Number(user.linh_thach || 0);
    const { data: stoneRow } = await supabase
      .from('user_inventory')
      .select('quantity')
      .eq('user_id', cleanId)
      .eq('item_id', 'pet_star_stone')
      .maybeSingle();

    const ownedStones = Number(stoneRow?.quantity || 0);
    if (ownedStones < stoneCost || currentBal < ltCost) {
      return {
        success: false,
        status: 400,
        error: 'INSUFFICIENT_MATERIALS',
        message: `Cần **${stoneCost.toLocaleString('vi-VN')}** ${em('pet_star_stone')} **Tinh Thạch Nâng Sao** (có ${ownedStones}) và **${ltCost.toLocaleString('vi-VN')}** ${em('su_linhthach')} **Linh Thạch** (có ${currentBal.toLocaleString('vi-VN')}) để đột phá **${currentStar}★ → ${nextStar}★** ${em('su_realm_star')}!`,
      };
    }

    const oldPower = Number(target.power_score || 0);
    const deltaPower = (newAtk - Number(target.atk || 0)) * 3
      + (newDef - Number(target.def || 0)) * 2
      + (newSpd - Number(target.spd || 0)) * 2;
    const calcPower = newAtk * 3 + newDef * 2 + newSpd * 2 + currentLvl * 50;
    const newPower = Math.max(calcPower, oldPower + Math.max(0, deltaPower));

    const [stoneRes, ltRes] = await Promise.all([
      adjustInventoryQtyAtomic(cleanId, 'pet_star_stone', 'consumable', -stoneCost),
      adjustUserLinhThachAtomic(cleanId, -ltCost),
    ]);
    if (!stoneRes.ok || !ltRes.ok) {
      if (stoneRes.ok) await adjustInventoryQtyAtomic(cleanId, 'pet_star_stone', 'consumable', stoneCost).catch(() => {});
      if (ltRes.ok) await adjustUserLinhThachAtomic(cleanId, ltCost).catch(() => {});
      return { success: false, status: 400, error: 'INSUFFICIENT_MATERIALS', message: 'Nguyên liệu hoặc Linh Thạch không đủ!' };
    }
    const nextBal = ltRes.newBalance !== null ? Number(ltRes.newBalance) : (currentBal - ltCost);
    const { error: petUpdErr } = await supabase
      .from('user_pets')
      .update({ star: nextStar, atk: newAtk, def: newDef, spd: newSpd, power_score: newPower })
      .eq('pet_id', target.pet_id);
    if (petUpdErr) {
      await Promise.all([
        adjustInventoryQtyAtomic(cleanId, 'pet_star_stone', 'consumable', stoneCost).catch(() => {}),
        adjustUserLinhThachAtomic(cleanId, ltCost).catch(() => {}),
      ]);
      return { success: false, status: 500, error: 'UPGRADE_PET_FAILED', message: 'Lỗi cập nhật sao Linh Thú, đã hoàn lại tài nguyên.' };
    }
    await invalidateInventoryCache(cleanId);
    if (target.is_active) await onActivePetOrPowerChanged(cleanId);

    return {
      success: true,
      mode: 'star',
      pet_name: target.pet_name,
      old_star: currentStar,
      new_star: nextStar,
      cost_lt: ltCost,
      cost_stones: stoneCost,
      linh_thach: nextBal,
      power_score: newPower,
      message: `${em('pet_star_stone')} Đột phá sao thành công! ${petEmoji(target.pet_type, em('su_pet_paw'), Boolean(target.is_evolved), Boolean(target.is_hon_nguyen))} **${target.pet_name}** (**${currentStar}★ → ${nextStar}★** ${em('su_realm_star')}) • Tiêu hao **${ltCost.toLocaleString('vi-VN')}** ${em('su_linhthach')} + **${stoneCost}** ${em('pet_star_stone')} • Chiến Lực: **${newPower.toLocaleString('vi-VN')}**.`,
    };
  }

  // mode === 'level'
  const currentLvl = Number(target.level || 1);
  const currentExp = Math.max(0, Number(target.exp || 0));
  const currentStar = Number(target.star || 1);
  if (currentLvl >= 100) {
    return { success: false, status: 400, error: 'MAX_PET_LEVEL', message: `**${target.pet_name}** đã đạt cấp tối đa **Lv.100**!` };
  }
  const nextLvl = parsedGoal !== null
    ? Math.min(100, Math.max(currentLvl + 1, parsedGoal))
    : currentLvl + 1;

  if (parsedGoal !== null && parsedGoal <= currentLvl) {
    return { success: false, status: 400, error: 'INVALID_TARGET_LEVEL', message: `Mục tiêu Cấp (\`${parsedGoal}\`) phải lớn hơn cấp hiện tại (**Lv.${currentLvl}**)!` };
  }

  const ltCost = computePetLevelLtCost(currentLvl, currentExp, nextLvl);
  const curScaled = computeScaledPetBaseStats(baseMeta, currentLvl, currentStar, Boolean(target.is_evolved), Boolean(target.is_hon_nguyen));
  const nextScaled = computeScaledPetBaseStats(baseMeta, nextLvl, currentStar, Boolean(target.is_evolved), Boolean(target.is_hon_nguyen));
  const newAtk = Math.max(nextScaled.atk, Number(target.atk || 0) + Math.max(0, nextScaled.atk - curScaled.atk));
  const newDef = Math.max(nextScaled.def, Number(target.def || 0) + Math.max(0, nextScaled.def - curScaled.def));
  const newSpd = Math.max(nextScaled.spd, Number(target.spd || 0) + Math.max(0, nextScaled.spd - curScaled.spd));

  const currentBal = Number(user.linh_thach || 0);
  if (currentBal < ltCost) {
    return {
      success: false,
      status: 400,
      error: 'INSUFFICIENT_LINH_THACH',
      message: `Cần **${ltCost.toLocaleString('vi-VN')}** ${em('su_linhthach')} **Linh Thạch** để nâng **${target.pet_name}** (**Lv.${currentLvl} → Lv.${nextLvl}**) *(hiện có ${currentBal.toLocaleString('vi-VN')})*.`,
    };
  }

  const oldPower = Number(target.power_score || 0);
  const deltaPower = (newAtk - Number(target.atk || 0)) * 3
    + (newDef - Number(target.def || 0)) * 2
    + (newSpd - Number(target.spd || 0)) * 2
    + (nextLvl - currentLvl) * 50;
  const calcPower = newAtk * 3 + newDef * 2 + newSpd * 2 + nextLvl * 50;
  const newPower = Math.max(calcPower, oldPower + Math.max(0, deltaPower));

  const ltRes = await adjustUserLinhThachAtomic(cleanId, -ltCost);
  if (!ltRes.ok) {
    return {
      success: false,
      status: 400,
      error: 'INSUFFICIENT_LINH_THACH',
      message: `Cần **${ltCost.toLocaleString('vi-VN')}** ${em('su_linhthach')} **Linh Thạch** để nâng **${target.pet_name}**!`,
    };
  }
  const nextBal = ltRes.newBalance !== null ? Number(ltRes.newBalance) : (currentBal - ltCost);
  const { error: petUpdErr } = await supabase
    .from('user_pets')
    .update({ level: nextLvl, exp: 0, atk: newAtk, def: newDef, spd: newSpd, power_score: newPower })
    .eq('pet_id', target.pet_id);
  if (petUpdErr) {
    await adjustUserLinhThachAtomic(cleanId, ltCost).catch(() => {});
    return { success: false, status: 500, error: 'UPGRADE_PET_FAILED', message: 'Lỗi cập nhật cấp Linh Thú, đã hoàn lại Linh Thạch.' };
  }
  await invalidateInventoryCache(cleanId);
  if (target.is_active) await onActivePetOrPowerChanged(cleanId);

  return {
    success: true,
    mode: 'level',
    pet_name: target.pet_name,
    old_level: currentLvl,
    new_level: nextLvl,
    exp: 0,
    cost_lt: ltCost,
    linh_thach: nextBal,
    power_score: newPower,
    message: `${em('su_level_up')} Thăng cấp thành công! ${petEmoji(target.pet_type, em('su_pet_paw'), Boolean(target.is_evolved), Boolean(target.is_hon_nguyen))} **${target.pet_name}** (**Lv.${currentLvl} → Lv.${nextLvl}**) • Tổng chi phí: **-${ltCost.toLocaleString('vi-VN')}** ${em('su_linhthach')} • Chiến Lực: **${newPower.toLocaleString('vi-VN')}**!`,
  };
  });
}

async function adjustUserFarmEssenceCas(client, cleanId, delta, nowIso = new Date().toISOString(), initialRow = null) {
  const MAX_TRIES = 3;
  for (let attempt = 0; attempt < MAX_TRIES; attempt += 1) {
    let rawCur;
    if (attempt === 0 && initialRow && initialRow.farm_essence !== undefined) {
      rawCur = initialRow.farm_essence;
    } else {
      const { data: freshRow, error: readErr } = await client
        .from('users')
        .select('farm_essence')
        .eq('user_id', cleanId)
        .maybeSingle();
      if (readErr) return { ok: false, newBalance: null, error: readErr.message || 'READ_ERROR' };
      if (!freshRow) return { ok: false, newBalance: null, error: 'USER_NOT_FOUND' };
      rawCur = freshRow.farm_essence;
    }
    const currentFe = Math.max(0, Math.floor(Number(rawCur || 0)));
    const nextFe = currentFe + delta;
    if (delta < 0 && nextFe < 0) {
      return { ok: false, newBalance: currentFe, error: 'INSUFFICIENT_ESSENCE' };
    }
    let updQuery = client
      .from('users')
      .update({ farm_essence: nextFe, updated_at: nowIso })
      .eq('user_id', cleanId);
    let usedCas = false;
    if (rawCur === null || rawCur === undefined) {
      if (updQuery && typeof updQuery.is === 'function') {
        updQuery = updQuery.is('farm_essence', null);
        usedCas = true;
      }
    } else if (updQuery && typeof updQuery.eq === 'function') {
      updQuery = updQuery.eq('farm_essence', currentFe);
      usedCas = true;
    }
    let usedSelect = false;
    if (updQuery && typeof updQuery.select === 'function') {
      updQuery = updQuery.select('farm_essence');
      usedSelect = true;
    }
    const updRes = await updQuery;
    if (updRes?.error) {
      return { ok: false, newBalance: null, error: updRes.error.message || 'UPDATE_ERROR' };
    }
    if (usedCas && usedSelect && Array.isArray(updRes?.data) && updRes.data.length === 0) {
      if (attempt < MAX_TRIES - 1) continue;
      return { ok: false, newBalance: null, error: 'CONCURRENT_ESSENCE_MODIFICATION' };
    }
    return { ok: true, newBalance: nextFe, error: null };
  }
  return { ok: false, newBalance: null, error: 'CONCURRENT_ESSENCE_MODIFICATION' };
}

async function loadUpgradeContext(cleanId, petIdentifier = '', options = {}) {
  const cleanPetId = String(options.petId ?? options.pet_id ?? '').trim().replace(/^#/, '').trim();
  const rawQuery = String(petIdentifier || '').trim();
  if (!supabase) {
    const user = memPetUpgradeStore.users.get(cleanId);
    if (!user) return { errorRes: { success: false, status: 200, ui_variant: 'error', error: 'USER_NOT_FOUND', title: `${uiEm('ui_warn')} Không tìm thấy hồ sơ`, description: 'Tu sĩ chưa khởi tạo hồ sơ.', color: '#ef4444' } };
    const pets = memPetUpgradeStore.pets.get(cleanId) || [];
    const bag = memPetUpgradeStore.inventory.get(cleanId) || {};
    const activePet = pets.find((p) => p.is_active) || pets[0] || null;
    const activeBondPct = activePet ? Number(computeBondBuffsForTier(computeBondTierState(activePet).tier, activePet).petExpPct || 0) : 0;
    const target = (cleanPetId || rawQuery)
      ? matchOwnedPetByQuery(pets, rawQuery, cleanPetId)
      : activePet;
    return {
      user,
      target,
      activeBondPct,
      ownedStones: Number(bag.pet_star_stone || 0),
      ownedPill1: Number(bag.pill_ess_1 || 0),
      ownedPill2: Number(bag.pill_ess_2 || 0),
      isMock: true,
    };
  }
  const { user } = await ensureUserInitialized(cleanId);
  if (!user) return { errorRes: { success: false, status: 200, ui_variant: 'error', error: 'USER_INIT_FAILED', title: `${uiEm('ui_warn')} Lỗi hồ sơ`, description: 'Không thể khởi tạo hồ sơ.', color: '#ef4444' } };
  const [{ data: pets }, { data: invRows }] = await Promise.all([
    supabase.from('user_pets').select('*').eq('user_id', cleanId),
    supabase.from('user_inventory').select('item_id, quantity').eq('user_id', cleanId).in('item_id', ['pet_star_stone', 'pill_ess_1', 'pill_ess_2']),
  ]);
  const invMap = Object.fromEntries((invRows || []).map((r) => [r.item_id, Number(r.quantity || 0)]));
  const petList = pets || [];
  const activePet = petList.find((p) => p.is_active) || petList[0] || null;
  const activeBondPct = activePet ? Number(computeBondBuffsForTier(computeBondTierState(activePet).tier, activePet).petExpPct || 0) : 0;
  const target = (cleanPetId || rawQuery)
    ? matchOwnedPetByQuery(petList, rawQuery, cleanPetId)
    : activePet;
  return {
    user,
    target,
    activeBondPct,
    ownedStones: Number(invMap.pet_star_stone || 0),
    ownedPill1: Number(invMap.pill_ess_1 || 0),
    ownedPill2: Number(invMap.pill_ess_2 || 0),
    isMock: false,
  };
}

function buildMethodLine(label, icon, needUnits, ownedUnits, unitLabel, expPerUnit, curLv, curExp) {
  const usedUnits = Math.min(ownedUnits, needUnits);
  const proj = usedUnits > 0 ? simulatePetExpGain(curLv, curExp, usedUnits * expPerUnit) : null;
  const projNote = ownedUnits <= 0
    ? '*(Chưa đủ nguyên liệu)*'
    : ownedUnits >= needUnits
      ? `→ Đủ lên **Lv.${proj.newLevel}** (${proj.pct}%)`
      : `→ Dùng hết **${usedUnits.toLocaleString('vi-VN')}** ${unitLabel} *(**+${(usedUnits * expPerUnit).toLocaleString('vi-VN')} EXP**)* → **Lv.${proj.newLevel}** (${proj.pct}%)`;
  return `• ${icon} **${label}:** Cần **${needUnits.toLocaleString('vi-VN')}** ${unitLabel} *(Có: \`${ownedUnits.toLocaleString('vi-VN')}\`)* ${projNote}`;
}

export async function previewPetUpgrade(userId, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return { success: false, status: 200, ui_variant: 'error', error: 'INVALID_USER_ID', title: `${uiEm('ui_warn')} ID không hợp lệ`, description: 'Không xác định được tu sĩ.', color: '#ef4444' };
  }
  const modeRaw = String(opts.mode || opts.loai || 'level').trim().toLowerCase();
  const mode = modeRaw === 'star' || modeRaw === 'sao' ? 'star' : 'level';
  const preferredPetId = opts.petId ?? opts.pet_id ?? '';
  const petIdentifier = opts.petIdentifier ?? opts.linh_thu ?? opts.petType ?? opts.pet_type ?? preferredPetId ?? '';
  const rawGoal = opts.targetGoal ?? opts.muc_tieu ?? opts.mucTieu ?? opts.muc_dich ?? null;
  const goalCheck = parsePetUpgradeGoal(rawGoal, mode, true);
  if (!goalCheck.ok) return goalCheck.res;
  const parsedGoal = goalCheck.goal;

  const ctx = await loadUpgradeContext(cleanId, petIdentifier, { petId: preferredPetId });
  if (ctx.errorRes) return ctx.errorRes;
  const { user, target, activeBondPct = 0, ownedStones, ownedPill1, ownedPill2 } = ctx;

  if (!target) {
    return {
      success: false,
      status: 200,
      ui_variant: 'error',
      error: 'PET_NOT_FOUND',
      title: `${uiEm('ui_warn')} Không tìm thấy Linh Thú`,
      description: 'Không tìm thấy Linh Thú để nâng cấp. Hãy dùng `/roll` hoặc chọn đúng tên/mã ID trong `/linhthu`.',
      color: '#ef4444',
    };
  }

  const baseMeta = PET_BY_TYPE[target.pet_type] || { base_atk: target.atk, base_def: target.def, base_spd: target.spd, pet_type: target.pet_type };
  const pIcon = petEmoji(target.pet_type, em('su_pet_paw'), Boolean(target.is_evolved), Boolean(target.is_hon_nguyen));
  const currentLvl = Math.min(100, Math.max(1, Number(target.level || 1)));
  const currentExp = Math.max(0, Number(target.exp || 0));
  const currentStar = Math.min(10, Math.max(1, Number(target.star || 1)));
  const currentBal = Number(user.linh_thach || 0);
  const currentLq = Number(user.farm_essence || 0);

  if (mode === 'star') {
    if (currentStar >= 10) {
      return {
        success: false,
        status: 200,
        ui_variant: 'error',
        error: 'MAX_STAR',
        title: `${em('su_realm_star')} ĐÃ ĐẠT TỐI ĐA 10 SAO`,
        description: `${pIcon} **${target.pet_name}** đã đạt tối đa **10★** ${em('su_realm_star')}!`,
        color: '#f59e0b',
      };
    }
    if (parsedGoal !== null && (Number.isNaN(parsedGoal) || parsedGoal <= currentStar)) {
      return {
        success: false,
        status: 200,
        ui_variant: 'error',
        error: 'INVALID_TARGET_STAR',
        title: `${uiEm('ui_warn')} Mục tiêu Sao không hợp lệ`,
        description: `Mục tiêu Sao (\`${rawGoal}\`) phải lớn hơn bậc sao hiện tại (**${currentStar}★**)!`,
        color: '#ef4444',
      };
    }
    const nextStar = parsedGoal !== null ? Math.min(10, Math.max(currentStar + 1, parsedGoal)) : currentStar + 1;
    let stoneCost = 0;
    let ltCost = 0;
    for (let s = currentStar; s < nextStar; s += 1) {
      stoneCost += s;
      ltCost += s * 200;
    }
    const curScaled = computeScaledPetBaseStats(baseMeta, currentLvl, currentStar, Boolean(target.is_evolved), Boolean(target.is_hon_nguyen));
    const nextScaled = computeScaledPetBaseStats(baseMeta, currentLvl, nextStar, Boolean(target.is_evolved), Boolean(target.is_hon_nguyen));
    const newAtk = Math.max(nextScaled.atk, Number(target.atk || 0) + Math.max(0, nextScaled.atk - curScaled.atk));
    const newDef = Math.max(nextScaled.def, Number(target.def || 0) + Math.max(0, nextScaled.def - curScaled.def));
    const newSpd = Math.max(nextScaled.spd, Number(target.spd || 0) + Math.max(0, nextScaled.spd - curScaled.spd));
    const oldPower = Number(target.power_score || 0);
    const deltaPower = (newAtk - Number(target.atk || 0)) * 3 + (newDef - Number(target.def || 0)) * 2 + (newSpd - Number(target.spd || 0)) * 2;
    const calcPower = newAtk * 3 + newDef * 2 + newSpd * 2 + currentLvl * 50;
    const newPower = Math.max(calcPower, oldPower + Math.max(0, deltaPower));

    return {
      success: true,
      ui_variant: 'star',
      mode: 'star',
      pet_id: String(target.pet_id),
      pet_type: target.pet_type,
      pet_name: target.pet_name,
      current_star: currentStar,
      target_goal: nextStar,
      stone_cost: stoneCost,
      lt_cost: ltCost,
      owned_stones: ownedStones,
      owned_lt: currentBal,
      title: `${em('pet_star_stone')} ĐỘT PHÁ SAO LINH THÚ — ${target.pet_name}`,
      description: [
        `${pIcon} **${target.pet_name}** (\`${target.pet_type}\`) • **Lv.${currentLvl}** • **${currentStar}★ → ${nextStar}★** ${em('su_realm_star')}`,
        `• **Chiến Lực:** \`${oldPower.toLocaleString('vi-VN')}\` → **\`${newPower.toLocaleString('vi-VN')}\`** *(+${Math.max(0, newPower - oldPower).toLocaleString('vi-VN')})*`,
        '',
        '**Nguyên liệu cần & Đang sở hữu:**',
        `• ${em('pet_star_stone')} **Tinh Thạch Nâng Sao:** Cần **${stoneCost.toLocaleString('vi-VN')}** *(Đang có: \`${ownedStones.toLocaleString('vi-VN')}\`)*`,
        `• ${em('su_linhthach')} **Linh Thạch:** Cần **${ltCost.toLocaleString('vi-VN')} LT** *(Đang có: \`${currentBal.toLocaleString('vi-VN')}\` LT)*`,
        '',
        '*Bấm nút **Đột Phá Sao** bên dưới để xác nhận.*',
      ].join('\n'),
      color: '#f59e0b',
    };
  }

  // mode === 'level'
  if (currentLvl >= 100) {
    return {
      success: false,
      status: 200,
      ui_variant: 'error',
      error: 'MAX_PET_LEVEL',
      title: `${em('su_level_up')} ĐÃ ĐẠT TỐI ĐA LV.100`,
      description: `${pIcon} **${target.pet_name}** đã đạt cấp tối đa **Lv.100**!`,
      color: '#10b981',
    };
  }
  if (parsedGoal !== null && (Number.isNaN(parsedGoal) || parsedGoal <= currentLvl)) {
    return {
      success: false,
      status: 200,
      ui_variant: 'error',
      error: 'INVALID_TARGET_LEVEL',
      title: `${uiEm('ui_warn')} Mục tiêu Cấp không hợp lệ`,
      description: `Mục tiêu Cấp (\`${rawGoal}\`) phải lớn hơn cấp hiện tại (**Lv.${currentLvl}**)!`,
      color: '#ef4444',
    };
  }

  const nextLvl = parsedGoal !== null ? Math.min(100, Math.max(currentLvl + 1, parsedGoal)) : currentLvl + 1;
  const needExp = getPetExpRequiredForLevel(currentLvl);
  const expPct = Math.min(99, Math.floor((currentExp / Math.max(1, needExp)) * 100));
  const expBar = buildPetExpProgressBar(currentExp, needExp, 10);
  const neededExpTotal = computePetExpBetweenLevels(currentLvl, currentExp, nextLvl);

  const expMult = 1 + (Number(activeBondPct || 0) / 100);
  const effLqExp = Math.round(PET_EXP_PER_LQ * expMult);
  const effPill1Exp = Math.round(PET_EXP_PER_PILL_ESS_1 * expMult);
  const effPill2Exp = Math.round(PET_EXP_PER_PILL_ESS_2 * expMult);
  const ltCost = computePetLevelLtCost(currentLvl, currentExp, nextLvl);
  const needLq = Math.ceil(neededExpTotal / effLqExp);
  const needPill1 = Math.ceil(neededExpTotal / effPill1Exp);
  const needPill2 = Math.ceil(neededExpTotal / effPill2Exp);

  const curScaled = computeScaledPetBaseStats(baseMeta, currentLvl, currentStar, Boolean(target.is_evolved), Boolean(target.is_hon_nguyen));
  const nextScaled = computeScaledPetBaseStats(baseMeta, nextLvl, currentStar, Boolean(target.is_evolved), Boolean(target.is_hon_nguyen));
  const newAtk = Math.max(nextScaled.atk, Number(target.atk || 0) + Math.max(0, nextScaled.atk - curScaled.atk));
  const newDef = Math.max(nextScaled.def, Number(target.def || 0) + Math.max(0, nextScaled.def - curScaled.def));
  const newSpd = Math.max(nextScaled.spd, Number(target.spd || 0) + Math.max(0, nextScaled.spd - curScaled.spd));
  const oldPower = Number(target.power_score || 0);
  const deltaPower = (newAtk - Number(target.atk || 0)) * 3 + (newDef - Number(target.def || 0)) * 2 + (newSpd - Number(target.spd || 0)) * 2 + (nextLvl - currentLvl) * 50;
  const calcPower = newAtk * 3 + newDef * 2 + newSpd * 2 + nextLvl * 50;
  const newPower = Math.max(calcPower, oldPower + Math.max(0, deltaPower));

  const lqIcon = farmEmoji('farm_essence') || em('su_sprout');
  const p1Icon = em('pill_ess_1', em('su_level_up'));
  const p2Icon = em('pill_ess_2', em('su_level_up'));

  return {
    success: true,
    ui_variant: 'level',
    mode: 'level',
    pet_id: String(target.pet_id),
    pet_type: target.pet_type,
    pet_name: target.pet_name,
    current_level: currentLvl,
    current_exp: currentExp,
    need_exp_current: needExp,
    exp_pct: expPct,
    target_goal: nextLvl,
    needed_exp_total: neededExpTotal,
    bond_pet_exp_pct: activeBondPct,
    quotes: {
      lt: { cost: ltCost, owned: currentBal, enough: currentBal >= ltCost },
      lq: { need: needLq, owned: currentLq, exp_per_unit: effLqExp },
      pill_ess_1: { need: needPill1, owned: ownedPill1, exp_per_unit: effPill1Exp },
      pill_ess_2: { need: needPill2, owned: ownedPill2, exp_per_unit: effPill2Exp },
    },
    title: `${em('su_level_up')} NÂNG CẤP LINH THÚ — ${target.pet_name}`,
    description: [
      `${pIcon} **${target.pet_name}** (\`${target.pet_type}\`) • **Lv.${currentLvl} → Lv.${nextLvl}** • **${currentStar}★**${activeBondPct > 0 ? ` • **+${activeBondPct}% EXP Thiện Cảm**` : ''}`,
      `• **EXP hiện tại:** \`${currentExp.toLocaleString('vi-VN')}/${needExp.toLocaleString('vi-VN')} EXP\` (**${expPct}%**) • Cần thêm **${neededExpTotal.toLocaleString('vi-VN')} EXP**`,
      `• **Chiến Lực dự kiến:** \`${oldPower.toLocaleString('vi-VN')}\` → **\`${newPower.toLocaleString('vi-VN')}\`** *(+${Math.max(0, newPower - oldPower).toLocaleString('vi-VN')})*`,
      '',
      '**4 Phương Án Nâng Cấp (Bấm nút chọn bên dưới):**',
      `• ${em('su_linhthach')} **Linh Thạch:** Cần **${ltCost.toLocaleString('vi-VN')} LT** *(Có: \`${currentBal.toLocaleString('vi-VN')}\`)* → Lên thẳng **Lv.${nextLvl}** *(đặt EXP về 0%)*`,
      buildMethodLine(`Linh Quả (${effLqExp} EXP/quả)`, lqIcon, needLq, currentLq, 'LQ', effLqExp, currentLvl, currentExp),
      buildMethodLine(`Thanh Tâm Đan (${effPill1Exp.toLocaleString('vi-VN')} EXP/viên)`, p1Icon, needPill1, ownedPill1, 'viên', effPill1Exp, currentLvl, currentExp),
      buildMethodLine(`Tạo Hóa Đan (${effPill2Exp.toLocaleString('vi-VN')} EXP/viên)`, p2Icon, needPill2, ownedPill2, 'viên', effPill2Exp, currentLvl, currentExp),
      '',
      `*${uiEm('ui_bulb_tip')} EXP Linh Thú KHÔNG nhận buff từ Role/Cảnh Giới (chỉ tăng theo **Thiện Cảm** \`/pet\`). Nếu LQ/Đan chưa đủ mục tiêu, bấm nút vẫn dùng hết số đang có để cộng EXP!*`,
    ].join('\n'),
    color: '#38bdf8',
  };
}

export async function executePetUpgrade(userId, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return { success: false, status: 200, ui_variant: 'error', error: 'INVALID_USER_ID', title: `${uiEm('ui_warn')} ID không hợp lệ`, description: 'Không xác định được tu sĩ.', color: '#ef4444' };
  }
  const modeRaw = String(opts.mode || opts.loai || 'level').trim().toLowerCase();
  const mode = modeRaw === 'star' || modeRaw === 'sao' ? 'star' : 'level';
  const rawGoal = opts.targetGoal ?? opts.muc_tieu ?? opts.mucTieu ?? opts.muc_dich ?? null;
  const goalCheck = parsePetUpgradeGoal(rawGoal, mode, true);
  if (!goalCheck.ok) return goalCheck.res;
  const parsedGoal = goalCheck.goal;
  return withGlobalUserLock(cleanId, async () => {
  const method = String(opts.method || 'lt').trim().toLowerCase();
  const preferredPetId = opts.petId ?? opts.pet_id ?? '';
  const petIdentifier = opts.petIdentifier ?? opts.linh_thu ?? opts.petType ?? opts.pet_type ?? preferredPetId ?? '';

  const ctx = await loadUpgradeContext(cleanId, petIdentifier, { petId: preferredPetId });
  if (ctx.errorRes) return ctx.errorRes;
  const { user, target, activeBondPct = 0, ownedStones, ownedPill1, ownedPill2, isMock } = ctx;

  if (!target) {
    return { success: false, status: 200, ui_variant: 'error', error: 'PET_NOT_FOUND', title: `${uiEm('ui_warn')} Không tìm thấy Linh Thú`, description: 'Không tìm thấy Linh Thú để nâng cấp.', color: '#ef4444' };
  }

  const baseMeta = PET_BY_TYPE[target.pet_type] || { base_atk: target.atk, base_def: target.def, base_spd: target.spd, pet_type: target.pet_type };
  const pIcon = petEmoji(target.pet_type, em('su_pet_paw'), Boolean(target.is_evolved), Boolean(target.is_hon_nguyen));
  const currentLvl = Math.min(100, Math.max(1, Number(target.level || 1)));
  const currentExp = Math.max(0, Number(target.exp || 0));
  const currentStar = Math.min(10, Math.max(1, Number(target.star || 1)));
  const nowIso = new Date().toISOString();

  if (mode === 'star') {
    if (currentStar >= 10) {
      return { success: false, status: 200, ui_variant: 'error', error: 'MAX_STAR', title: `${em('su_realm_star')} ĐÃ TỐI ĐA`, description: `**${target.pet_name}** đã đạt **10★**!`, color: '#f59e0b' };
    }
    const nextStar = parsedGoal !== null ? Math.min(10, Math.max(currentStar + 1, parsedGoal)) : currentStar + 1;
    if (parsedGoal !== null && parsedGoal <= currentStar) {
      return { success: false, status: 200, ui_variant: 'error', error: 'INVALID_TARGET_STAR', title: `${uiEm('ui_warn')} Sao không hợp lệ`, description: `Mục tiêu Sao (\`${parsedGoal}\`) phải lớn hơn **${currentStar}★**!`, color: '#ef4444' };
    }
    let stoneCost = 0;
    let ltCost = 0;
    for (let s = currentStar; s < nextStar; s += 1) {
      stoneCost += s;
      ltCost += s * 200;
    }
    const currentBal = Number(user.linh_thach || 0);
    if (ownedStones < stoneCost || currentBal < ltCost) {
      return {
        success: false,
        status: 200,
        ui_variant: 'error',
        error: 'INSUFFICIENT_MATERIALS',
        title: `${uiEm('ui_warn')} Chưa đủ nguyên liệu`,
        description: `Cần **${stoneCost.toLocaleString('vi-VN')}** ${em('pet_star_stone')} **Tinh Thạch Nâng Sao** *(có ${ownedStones})* và **${ltCost.toLocaleString('vi-VN')}** ${em('su_linhthach')} **LT** *(có ${currentBal.toLocaleString('vi-VN')})* để lên **${nextStar}★**!`,
        color: '#ef4444',
      };
    }
    const curScaled = computeScaledPetBaseStats(baseMeta, currentLvl, currentStar, Boolean(target.is_evolved), Boolean(target.is_hon_nguyen));
    const nextScaled = computeScaledPetBaseStats(baseMeta, currentLvl, nextStar, Boolean(target.is_evolved), Boolean(target.is_hon_nguyen));
    const newAtk = Math.max(nextScaled.atk, Number(target.atk || 0) + Math.max(0, nextScaled.atk - curScaled.atk));
    const newDef = Math.max(nextScaled.def, Number(target.def || 0) + Math.max(0, nextScaled.def - curScaled.def));
    const newSpd = Math.max(nextScaled.spd, Number(target.spd || 0) + Math.max(0, nextScaled.spd - curScaled.spd));
    const oldPower = Number(target.power_score || 0);
    const deltaPower = (newAtk - Number(target.atk || 0)) * 3 + (newDef - Number(target.def || 0)) * 2 + (newSpd - Number(target.spd || 0)) * 2;
    const calcPower = newAtk * 3 + newDef * 2 + newSpd * 2 + currentLvl * 50;
    const newPower = Math.max(calcPower, oldPower + Math.max(0, deltaPower));

    let resolvedBal = currentBal - ltCost;
    if (isMock) {
      user.linh_thach = resolvedBal;
      const bag = memPetUpgradeStore.inventory.get(cleanId) || {};
      bag.pet_star_stone = ownedStones - stoneCost;
      Object.assign(target, { star: nextStar, atk: newAtk, def: newDef, spd: newSpd, power_score: newPower });
    } else {
      const [stoneRes, ltRes] = await Promise.all([
        adjustInventoryQtyAtomic(cleanId, 'pet_star_stone', 'consumable', -stoneCost),
        adjustUserLinhThachAtomic(cleanId, -ltCost),
      ]);
      if (!stoneRes.ok || !ltRes.ok) {
        if (stoneRes.ok) await adjustInventoryQtyAtomic(cleanId, 'pet_star_stone', 'consumable', stoneCost).catch(() => {});
        if (ltRes.ok) await adjustUserLinhThachAtomic(cleanId, ltCost).catch(() => {});
        return { success: false, status: 200, ui_variant: 'error', error: 'INSUFFICIENT_MATERIALS', title: `${uiEm('ui_warn')} Chưa đủ nguyên liệu`, description: 'Không đủ nguyên liệu hoặc Linh Thạch!', color: '#ef4444' };
      }
      resolvedBal = ltRes.newBalance !== null ? Number(ltRes.newBalance) : resolvedBal;
      const { error: petUpdErr } = await supabase
        .from('user_pets')
        .update({ star: nextStar, atk: newAtk, def: newDef, spd: newSpd, power_score: newPower })
        .eq('pet_id', target.pet_id);
      if (petUpdErr) {
        await Promise.all([
          adjustInventoryQtyAtomic(cleanId, 'pet_star_stone', 'consumable', stoneCost).catch(() => {}),
          adjustUserLinhThachAtomic(cleanId, ltCost).catch(() => {}),
        ]);
        return { success: false, status: 500, ui_variant: 'error', error: 'UPGRADE_PET_FAILED', title: `${uiEm('ui_warn')} Lỗi cập nhật`, description: 'Không thể cập nhật sao Linh Thú, đã hoàn lại tài nguyên.', color: '#ef4444' };
      }
      invalidateInventoryCache(cleanId);
    }
    if (target.is_active && !isMock) await onActivePetOrPowerChanged(cleanId);

    return {
      success: true,
      mode: 'star',
      pet_id: String(target.pet_id),
      pet_type: target.pet_type,
      pet_name: target.pet_name,
      old_star: currentStar,
      new_star: nextStar,
      cost_lt: ltCost,
      cost_stones: stoneCost,
      linh_thach: resolvedBal,
      power_score: newPower,
      title: `${em('pet_star_stone')} ĐỘT PHÁ SAO THÀNH CÔNG!`,
      description: `${pIcon} **${target.pet_name}** (**${currentStar}★ → ${nextStar}★** ${em('su_realm_star')})\n• Tiêu hao: **-${ltCost.toLocaleString('vi-VN')}** ${em('su_linhthach')} & **-${stoneCost}** ${em('pet_star_stone')}\n• Chiến Lực: **${newPower.toLocaleString('vi-VN')}** *(LT còn: \`${resolvedBal.toLocaleString('vi-VN')}\`)*`,
      color: '#10b981',
    };
  }

  // mode === 'level'
  if (currentLvl >= 100) {
    return { success: false, status: 200, ui_variant: 'error', error: 'MAX_PET_LEVEL', title: `${em('su_level_up')} ĐÃ TỐI ĐA`, description: `**${target.pet_name}** đã đạt **Lv.100**!`, color: '#10b981' };
  }
  const nextLvl = parsedGoal !== null ? Math.min(100, Math.max(currentLvl + 1, parsedGoal)) : currentLvl + 1;
  if (parsedGoal !== null && parsedGoal <= currentLvl) {
    return { success: false, status: 200, ui_variant: 'error', error: 'INVALID_TARGET_LEVEL', title: `${uiEm('ui_warn')} Cấp không hợp lệ`, description: `Mục tiêu Cấp (\`${parsedGoal}\`) phải lớn hơn **Lv.${currentLvl}**!`, color: '#ef4444' };
  }

  if (method === 'lt' || method === 'linh_thach') {
    const ltCost = computePetLevelLtCost(currentLvl, currentExp, nextLvl);
    const currentBal = Number(user.linh_thach || 0);
    if (currentBal < ltCost) {
      return {
        success: false,
        status: 200,
        ui_variant: 'error',
        error: 'INSUFFICIENT_LINH_THACH',
        title: `${uiEm('ui_warn')} Không đủ Linh Thạch`,
        description: `Cần **${ltCost.toLocaleString('vi-VN')}** ${em('su_linhthach')} **LT** để nâng **${target.pet_name}** (**Lv.${currentLvl} → Lv.${nextLvl}**) *(đang có \`${currentBal.toLocaleString('vi-VN')} LT\`)*!`,
        color: '#ef4444',
      };
    }
    const curScaled = computeScaledPetBaseStats(baseMeta, currentLvl, currentStar, Boolean(target.is_evolved), Boolean(target.is_hon_nguyen));
    const nextScaled = computeScaledPetBaseStats(baseMeta, nextLvl, currentStar, Boolean(target.is_evolved), Boolean(target.is_hon_nguyen));
    const newAtk = Math.max(nextScaled.atk, Number(target.atk || 0) + Math.max(0, nextScaled.atk - curScaled.atk));
    const newDef = Math.max(nextScaled.def, Number(target.def || 0) + Math.max(0, nextScaled.def - curScaled.def));
    const newSpd = Math.max(nextScaled.spd, Number(target.spd || 0) + Math.max(0, nextScaled.spd - curScaled.spd));
    const oldPower = Number(target.power_score || 0);
    const deltaPower = (newAtk - Number(target.atk || 0)) * 3 + (newDef - Number(target.def || 0)) * 2 + (newSpd - Number(target.spd || 0)) * 2 + (nextLvl - currentLvl) * 50;
    const calcPower = newAtk * 3 + newDef * 2 + newSpd * 2 + nextLvl * 50;
    const newPower = Math.max(calcPower, oldPower + Math.max(0, deltaPower));

    let resolvedBal = currentBal - ltCost;
    if (isMock) {
      user.linh_thach = resolvedBal;
      Object.assign(target, { level: nextLvl, exp: 0, atk: newAtk, def: newDef, spd: newSpd, power_score: newPower });
    } else {
      const ltRes = await adjustUserLinhThachAtomic(cleanId, -ltCost);
      if (!ltRes.ok) {
        return { success: false, status: 200, ui_variant: 'error', error: 'INSUFFICIENT_LINH_THACH', title: `${uiEm('ui_warn')} Không đủ Linh Thạch`, description: 'Không đủ Linh Thạch để nâng cấp!', color: '#ef4444' };
      }
      resolvedBal = ltRes.newBalance !== null ? Number(ltRes.newBalance) : resolvedBal;
      const { error: petUpdErr } = await supabase
        .from('user_pets')
        .update({ level: nextLvl, exp: 0, atk: newAtk, def: newDef, spd: newSpd, power_score: newPower })
        .eq('pet_id', target.pet_id);
      if (petUpdErr) {
        await adjustUserLinhThachAtomic(cleanId, ltCost).catch(() => {});
        return { success: false, status: 500, ui_variant: 'error', error: 'UPGRADE_PET_FAILED', title: `${uiEm('ui_warn')} Lỗi cập nhật`, description: 'Không thể cập nhật cấp Linh Thú, đã hoàn lại Linh Thạch.', color: '#ef4444' };
      }
      invalidateInventoryCache(cleanId);
    }
    if (target.is_active && !isMock) await onActivePetOrPowerChanged(cleanId);

    return {
      success: true,
      mode: 'level',
      method: 'lt',
      pet_id: String(target.pet_id),
      pet_type: target.pet_type,
      pet_name: target.pet_name,
      old_level: currentLvl,
      new_level: nextLvl,
      new_exp: 0,
      cost_lt: ltCost,
      linh_thach: resolvedBal,
      power_score: newPower,
      title: `${em('su_level_up')} THĂNG CẤP LINH THÚ THÀNH CÔNG!`,
      description: [
        `${pIcon} **${target.pet_name}** (**Lv.${currentLvl} → Lv.${nextLvl}**)`,
        `• Tiêu hao: **-${ltCost.toLocaleString('vi-VN')}** ${em('su_linhthach')} *(LT còn: \`${resolvedBal.toLocaleString('vi-VN')}\`)*`,
        `• Thanh EXP đặt lại: \`0%\` • Chiến Lực mới: **${newPower.toLocaleString('vi-VN')}**`,
      ].join('\n'),
      color: '#10b981',
    };
  }

  // Method bằng EXP item: lq | pill_ess_1 | pill_ess_2 (được hưởng +3%/Bậc EXP Pet từ Thiện Cảm Pet Chính!)
  const expMult = 1 + (Number(activeBondPct || 0) / 100);
  const METHOD_CFG = {
    lq: { label: 'Linh Quả Tiên Giới', unit: 'LQ', expPerUnit: Math.round(PET_EXP_PER_LQ * expMult), icon: farmEmoji('farm_essence') || em('su_sprout'), owned: Number(user.farm_essence || 0), type: 'essence' },
    pill_ess_1: { label: 'Linh Quả Thanh Tâm Đan', unit: 'viên', expPerUnit: Math.round(PET_EXP_PER_PILL_ESS_1 * expMult), icon: em('pill_ess_1', em('su_level_up')), owned: ownedPill1, type: 'inv', itemId: 'pill_ess_1' },
    pill_ess_2: { label: 'Hồng Mông Tạo Hóa Đan', unit: 'viên', expPerUnit: Math.round(PET_EXP_PER_PILL_ESS_2 * expMult), icon: em('pill_ess_2', em('su_level_up')), owned: ownedPill2, type: 'inv', itemId: 'pill_ess_2' },
  };
  const cfg = METHOD_CFG[method];
  if (!cfg) {
    return { success: false, status: 200, ui_variant: 'error', error: 'INVALID_METHOD', title: `${uiEm('ui_warn')} Phương thức không hợp lệ`, description: 'Hãy chọn 1 trong 4 phương án trên bảng `/upgrade`.', color: '#ef4444' };
  }
  if (cfg.owned <= 0) {
    return {
      success: false,
      status: 200,
      ui_variant: 'error',
      error: 'INSUFFICIENT_MATERIALS',
      title: `${uiEm('ui_warn')} Chưa có ${cfg.label}`,
      description: `Bạn hiện có \`0\` ${cfg.label} ${cfg.icon}! Hãy thu hoạch tại \`/farm\` hoặc luyện tại \`/luyendan\`.`,
      color: '#ef4444',
    };
  }

  const neededExpTotal = computePetExpBetweenLevels(currentLvl, currentExp, nextLvl);
  const needUnits = Math.ceil(neededExpTotal / cfg.expPerUnit);
  const usedUnits = Math.max(1, Math.min(cfg.owned, needUnits));
  const gainedExp = usedUnits * cfg.expPerUnit;
  const sim = simulatePetExpGain(currentLvl, currentExp, gainedExp);

  const curScaled = computeScaledPetBaseStats(baseMeta, currentLvl, currentStar, Boolean(target.is_evolved), Boolean(target.is_hon_nguyen));
  const nextScaled = computeScaledPetBaseStats(baseMeta, sim.newLevel, currentStar, Boolean(target.is_evolved), Boolean(target.is_hon_nguyen));
  const newAtk = Math.max(nextScaled.atk, Number(target.atk || 0) + Math.max(0, nextScaled.atk - curScaled.atk));
  const newDef = Math.max(nextScaled.def, Number(target.def || 0) + Math.max(0, nextScaled.def - curScaled.def));
  const newSpd = Math.max(nextScaled.spd, Number(target.spd || 0) + Math.max(0, nextScaled.spd - curScaled.spd));
  const oldPower = Number(target.power_score || 0);
  const deltaPower = (newAtk - Number(target.atk || 0)) * 3 + (newDef - Number(target.def || 0)) * 2 + (newSpd - Number(target.spd || 0)) * 2 + sim.levelsGained * 50;
  const calcPower = newAtk * 3 + newDef * 2 + newSpd * 2 + sim.newLevel * 50;
  const newPower = Math.max(calcPower, oldPower + Math.max(0, deltaPower));
  const remOwned = cfg.owned - usedUnits;

  let resolvedRemOwned = remOwned;
  if (isMock) {
    if (cfg.type === 'essence') {
      user.farm_essence = remOwned;
    } else {
      const bag = memPetUpgradeStore.inventory.get(cleanId) || {};
      bag[cfg.itemId] = remOwned;
    }
    Object.assign(target, { level: sim.newLevel, exp: sim.newExp, atk: newAtk, def: newDef, spd: newSpd, power_score: newPower });
  } else {
    if (cfg.type === 'essence') {
      const essRes = await adjustUserFarmEssenceCas(supabase, cleanId, -usedUnits, nowIso, user);
      if (!essRes.ok) {
        if (essRes.error === 'INSUFFICIENT_ESSENCE') {
          return {
            success: false,
            status: 200,
            ui_variant: 'error',
            error: 'INSUFFICIENT_MATERIALS',
            title: `${uiEm('ui_warn')} Chưa đủ ${cfg.label}`,
            description: `Không đủ ${cfg.label} trong túi *(cần \`${usedUnits}\`, hiện có \`${Number(essRes.newBalance ?? 0)}\`)*.`,
            color: '#ef4444',
          };
        }
        return { success: false, status: 500, ui_variant: 'error', error: 'UPGRADE_PET_FAILED', title: `${uiEm('ui_warn')} Lỗi cập nhật`, description: 'Không thể trừ Linh Quả.', color: '#ef4444' };
      }
      resolvedRemOwned = Number(essRes.newBalance ?? remOwned);
    } else {
      const invRes = await adjustInventoryQtyAtomic(cleanId, cfg.itemId, 'consumable', -usedUnits);
      if (!invRes.ok) {
        return { success: false, status: 200, ui_variant: 'error', error: 'INSUFFICIENT_MATERIALS', title: `${uiEm('ui_warn')} Chưa đủ ${cfg.label}`, description: `Không đủ ${cfg.label} trong túi.`, color: '#ef4444' };
      }
      resolvedRemOwned = Number(invRes.newQty ?? remOwned);
    }
    const { error: petUpdErr } = await supabase
      .from('user_pets')
      .update({ level: sim.newLevel, exp: sim.newExp, atk: newAtk, def: newDef, spd: newSpd, power_score: newPower })
      .eq('pet_id', target.pet_id);
    if (petUpdErr) {
      if (cfg.type === 'essence') {
        await adjustUserFarmEssenceCas(supabase, cleanId, usedUnits, nowIso).catch(() => {});
      } else {
        await adjustInventoryQtyAtomic(cleanId, cfg.itemId, 'consumable', usedUnits).catch(() => {});
      }
      return { success: false, status: 500, ui_variant: 'error', error: 'UPGRADE_PET_FAILED', title: `${uiEm('ui_warn')} Lỗi cập nhật`, description: 'Không thể nâng cấp Linh Thú, đã hoàn lại nguyên liệu.', color: '#ef4444' };
    }
    invalidateInventoryCache(cleanId);
  }
  if (target.is_active && !isMock) await onActivePetOrPowerChanged(cleanId);

  const bar = buildPetExpProgressBar(sim.newExp, sim.needNext, 10);
  const expText = sim.newLevel >= 100
    ? '**MAX Lv.100**'
    : `\`${sim.newExp.toLocaleString('vi-VN')}/${sim.needNext.toLocaleString('vi-VN')} EXP\` (**${sim.pct}%**)`;

  return {
    success: true,
    mode: 'level',
    method,
    pet_id: String(target.pet_id),
    pet_type: target.pet_type,
    pet_name: target.pet_name,
    old_level: currentLvl,
    new_level: sim.newLevel,
    new_exp: sim.newExp,
    exp_pct: sim.pct,
    used_units: usedUnits,
    remaining_units: resolvedRemOwned,
    gained_exp: gainedExp,
    power_score: newPower,
    title: `${em('su_level_up')} ${sim.levelsGained > 0 ? 'THĂNG CẤP LINH THÚ!' : 'ĐÃ NẠP EXP LINH THÚ!'}`,
    description: [
      `${pIcon} **${target.pet_name}** (**Lv.${currentLvl} → Lv.${sim.newLevel}**)`,
      `• Tiêu hao: **-${usedUnits.toLocaleString('vi-VN')} ${cfg.unit}** ${cfg.icon} **${cfg.label}** *(Còn lại: \`${resolvedRemOwned.toLocaleString('vi-VN')}\`)*`,
      `• Cộng thẳng: **+${gainedExp.toLocaleString('vi-VN')} EXP** *(không áp dụng buff EXP Role/Cảnh Giới)*`,
      `• Tiến độ EXP: ${expText} • Chiến Lực: **${newPower.toLocaleString('vi-VN')}**`,
    ].join('\n'),
    color: '#10b981',
  };
  });
}

/**
 * Cường hóa Phẩm Chất Khắc Ấn D -> C -> B -> A -> S cho Linh Thú hoặc Pháp Bảo (/enchant)
 * - Dùng Đá Khắc Ấn (enchant_stone) + Linh Thạch
 * - Pity +5%/lần thất bại, KHÔNG BAO GIỜ rớt hạng khi thất bại
 */
export async function enchantTarget(userId, rawTypeOrPayload, rawTargetArg = '', optionsArg = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Supabase chưa sẵn sàng.' };

  let targetType = '';
  let rawTarget = '';
  let options = optionsArg || {};
  if (rawTypeOrPayload && typeof rawTypeOrPayload === 'object') {
    targetType = String(rawTypeOrPayload.targetType || rawTypeOrPayload.loai || rawTypeOrPayload.category || '').trim().toLowerCase();
    rawTarget = String(rawTypeOrPayload.targetId || rawTypeOrPayload.mucTieu || rawTypeOrPayload.maId || '').trim();
    options = rawTypeOrPayload;
  } else {
    targetType = String(rawTypeOrPayload || '').trim().toLowerCase();
    rawTarget = String(rawTargetArg || '').trim();
  }

  if (['item', 'equip', 'equipment', 'phapbao', 'weapon', 'gem', 'soul'].includes(targetType)) targetType = 'item';
  else if (['pet', 'linhthu'].includes(targetType)) targetType = 'pet';
  else if (['domain', 'linhvuc', 'lanhdia', 'sense', 'thanthuc', 'realm', 'thancanh', 'huyetvuc'].includes(targetType)) targetType = 'domain';
  else if (targetType !== '') {
    return { success: false, status: 400, error: 'INVALID_ENCHANT_TYPE', message: 'Loại khắc ấn phải là `pet` (Linh Thú), `item` (Pháp Bảo) hoặc `domain` (Huyết Vực Cứu Cực).' };
  }

  const normalizedQuery = normalizeEmojiAwareQuery(rawTarget);
  const normLower = normalizeTargetText(normalizedQuery);
  const rng = typeof options.rng === 'function' ? options.rng : Math.random;

  return withDismantleLock(cleanId, async () => {
    const { user } = await ensureUserInitializedWithClient(supabase, cleanId, {
      username: pickCleanDisplayValue(options.username, options.fallbackUsername),
      avatarUrl: pickCleanDisplayValue(options.avatarUrl),
    });
    if (!user) return { success: false, status: 500, error: 'USER_INIT_FAILED', message: 'Không thể khởi tạo hồ sơ.' };

    const [{ data: userPets }, { data: userItems }, userDomainsRes, { data: stoneRow }, { data: absStoneRow }, busyExp] = await Promise.all([
      supabase.from('user_pets').select('*').eq('user_id', cleanId),
      supabase.from('user_pet_items').select('*').eq('user_id', cleanId),
      Promise.resolve(supabase.from('user_domains').select('*').eq('user_id', cleanId)).catch(() => ({ data: [] })),
      supabase.from('user_inventory').select('quantity').eq('user_id', cleanId).eq('item_id', 'enchant_stone').maybeSingle(),
      supabase.from('user_inventory').select('quantity').eq('user_id', cleanId).eq('item_id', 'enchant_stone_absolute').maybeSingle(),
      getUserBusyExplorationAssets(cleanId),
    ]);

    const pets = userPets || [];
    const items = userItems || [];
    const domains = userDomainsRes?.data || [];

    let matchedKind = targetType;
    let targetRow = null;
    let targetName = '';
    let targetIcon = '';

    if (matchedKind === 'pet' || matchedKind === '') {
      const hit = normLower
        ? pets.find((p) =>
          String(p.pet_id) === normalizedQuery
          || p.pet_type.toLowerCase() === normLower
          || normalizeTargetText(p.pet_name) === normLower)
        : (pets.find((p) => p.is_active) || pets[0]);

      if (hit) {
        matchedKind = 'pet';
        targetRow = hit;
        targetName = hit.pet_name;
        targetIcon = petEmoji(hit.pet_type, em('su_pet_paw'), {
          isEvolved: Boolean(hit.is_evolved),
          isHonNguyen: Boolean(hit.is_hon_nguyen || hit.hon_nguyen_at),
        });
      }
    }

    if (!targetRow && (matchedKind === 'item' || matchedKind === '')) {
      const hit = normLower
        ? items.find((it) => {
          const evoMeta = it.is_evolved ? ALL_EQUIP_EVOLUTIONS[it.item_id] : null;
          return String(it.id) === normalizedQuery
            || it.item_id.toLowerCase() === normLower
            || normalizeTargetText(EQUIPMENT_BY_ID[it.item_id]?.item_name) === normLower
            || (evoMeta?.evolved_name && normalizeTargetText(evoMeta.evolved_name) === normLower);
        })
        : items[0];

      if (hit) {
        matchedKind = 'item';
        targetRow = hit;
        const meta = EQUIPMENT_BY_ID[hit.item_id] || {};
        const isSigItem = Boolean(meta.is_signature || hit.is_signature || isSignatureRelicItem(hit.item_id));
        const sigStage = isSigItem ? normalizeSignatureStage(hit.signature_stage ?? 1) : 0;
        const evoMeta = !isSigItem && hit.is_evolved ? ALL_EQUIP_EVOLUTIONS[hit.item_id] : null;
        const isEvoItem = Boolean(evoMeta);
        targetName = evoMeta?.evolved_name || meta.item_name || hit.item_id;
        targetIcon = itemEmoji(hit.item_id, em('su_crossed_swords'), isEvoItem, sigStage);
      }
    }

    if (!targetRow && (matchedKind === 'domain' || matchedKind === 'item' || matchedKind === '')) {
      const sigDomains = domains.filter((d) =>
        Boolean(d?.is_signature_domain || V30_VAMPIRE_SIG_DOMAIN_BY_ID[d?.entity_id]),
      );
      const hit = normLower
        ? sigDomains.find((d) => {
          const meta = V30_VAMPIRE_SIG_DOMAIN_BY_ID[d.entity_id]
            || DOMAIN_BY_ID[d.entity_id]
            || DIVINE_SENSE_BY_ID[d.entity_id]
            || DIVINE_REALM_BY_ID[d.entity_id]
            || {};
          return String(d.id) === normalizedQuery
            || String(d.entity_id || '').toLowerCase() === normLower
            || normalizeTargetText(meta.name) === normLower;
        })
        : sigDomains[0];

      if (hit) {
        matchedKind = 'domain';
        targetRow = hit;
        const meta = V30_VAMPIRE_SIG_DOMAIN_BY_ID[hit.entity_id]
          || DOMAIN_BY_ID[hit.entity_id]
          || DIVINE_SENSE_BY_ID[hit.entity_id]
          || DIVINE_REALM_BY_ID[hit.entity_id]
          || {};
        targetName = meta.name || hit.entity_id;
        const domKind = String(hit.entity_kind || meta.kind || '').toLowerCase();
        targetIcon = domKind === 'sense'
          ? senseEmoji(hit.entity_id, em('su_realm_star'))
          : (domKind === 'realm'
            ? realmEmojiById(hit.entity_id, em('su_realm_star'))
            : domainEmoji(hit.entity_id, em('su_realm_star')));
      } else if (matchedKind === 'domain' && normLower) {
        const nonSigHit = domains.find((d) => {
          const meta = DOMAIN_BY_ID[d.entity_id] || DIVINE_SENSE_BY_ID[d.entity_id] || DIVINE_REALM_BY_ID[d.entity_id] || {};
          return String(d.id) === normalizedQuery
            || String(d.entity_id || '').toLowerCase() === normLower
            || normalizeTargetText(meta.name) === normLower;
        });
        if (nonSigHit) {
          return {
            success: false,
            status: 400,
            error: 'DOMAIN_NOT_ENCHANTABLE',
            message: 'Chỉ có **Huyết Vực Cứu Cực** của Tộc Vampire mới hỗ trợ Khắc Ấn phẩm chất **D → S**!',
          };
        }
      }
    }

    if (!targetRow) {
      return {
        success: false,
        status: 404,
        error: 'ENCHANT_TARGET_NOT_FOUND',
        message: `Không tìm thấy Linh Thú, Pháp Bảo hay Huyết Vực Cứu Cực nào khớp \`${rawTarget}\` trong kho của bạn để Khắc Ấn.`,
      };
    }

    // Chặn khắc ấn tài sản đang bận đi Khám Phá (/explorer)
    if (busyExp?.isExploring) {
      if (matchedKind === 'pet' && String(targetRow.pet_id) === String(busyExp.busyPetId)) {
        return { success: false, status: 400, error: 'PET_BUSY_EXPLORING', message: `${uiEm('ui_compass_dir')} Linh Thú **${targetName}** đang đi Khám Phá Bản Đồ — vui lòng chờ hoàn thành rồi mới Khắc Ấn!` };
      }
      if (matchedKind === 'item' && busyExp.busyEquipIds.has(String(targetRow.item_id))) {
        return { success: false, status: 400, error: 'ITEM_BUSY_EXPLORING', message: `${uiEm('ui_compass_dir')} Pháp Bảo **${targetName}** đang được trang bị cho chuyến Khám Phá — vui lòng chờ hoàn thành rồi mới Khắc Ấn!` };
      }
      if (matchedKind === 'domain' && busyExp.busyDomainIds?.has(String(targetRow.entity_id))) {
        return { success: false, status: 400, error: 'DOMAIN_BUSY_EXPLORING', message: `${uiEm('ui_compass_dir')} Huyết Vực **${targetName}** đang được trang bị cho chuyến Khám Phá — vui lòng chờ hoàn thành rồi mới Khắc Ấn!` };
      }
    }

    const currentGrade = normalizeEnchantGrade(targetRow.enchant_grade || 'D');
    const pityCount = Math.max(0, Number(targetRow.enchant_pity) || 0);
    const quote = getEnchantUpgradeQuote(currentGrade, pityCount);

    if (!quote) {
      return {
        success: false,
        status: 400,
        error: 'ALREADY_MAX_GRADE',
        enchant_grade: currentGrade,
        message: `${targetIcon} ${gradeEmoji('S')} **${targetName}** đã đạt Phẩm Chất Khắc Ấn tối thượng **Hạng S (+50% chỉ số)** rồi!`,
      };
    }

    // Hỗ trợ dùng Thiên Đạo Tuyệt Ấn Thạch (enchant_stone_absolute — 100% mọi bậc D->S, khuyến cáo giữ dùng A->S!)
    const wantAbsolute = Boolean(
      options.useAbsoluteStone
      || options.use_absolute
      || ['absolute', 'tuyet_doi', '100', 'true', 'yes'].includes(String(options.stoneType || options.loai_da || options.da_tuyet_doi || '').trim().toLowerCase()),
    );
    const ownedAbsStones = Number(absStoneRow?.quantity || 0);

    if (wantAbsolute) {
      if (ownedAbsStones < 1) {
        return {
          success: false,
          status: 400,
          error: 'NO_ABSOLUTE_STONE',
          message: `Bạn hiện không có ${em('enchant_stone_absolute')} **Thiên Đạo Tuyệt Ấn Thạch** nào trong túi! *(Rơi 0.5% khi đi khám phá \`/explorer\`)*`,
        };
      }
      const newGrade = quote.to;
      const absRes = await adjustInventoryQtyAtomic(cleanId, 'enchant_stone_absolute', 'consumable', -1, null, { client: supabase });
      if (!absRes.ok) {
        return {
          success: false,
          status: 400,
          error: 'NO_ABSOLUTE_STONE',
          message: `Bạn hiện không có ${em('enchant_stone_absolute')} **Thiên Đạo Tuyệt Ấn Thạch** nào trong túi!`,
        };
      }
      const remainingAbs = Number(absRes.newQty ?? Math.max(0, ownedAbsStones - 1));
      const { error: enchErr } = matchedKind === 'pet'
        ? await supabase.from('user_pets').update({ enchant_grade: newGrade, enchant_pity: 0 }).eq('pet_id', targetRow.pet_id)
        : (matchedKind === 'domain'
          ? await supabase.from('user_domains').update({ enchant_grade: newGrade, enchant_pity: 0 }).eq('id', targetRow.id)
          : await supabase.from('user_pet_items').update({ enchant_grade: newGrade, enchant_pity: 0 }).eq('id', targetRow.id));
      if (enchErr) {
        await adjustInventoryQtyAtomic(cleanId, 'enchant_stone_absolute', 'consumable', 1, null, { client: supabase }).catch(() => {});
        return {
          success: false,
          status: 500,
          error: 'ENCHANT_FAILED',
          message: 'Lỗi cập nhật Khắc Ấn, đã hoàn lại Thiên Đạo Tuyệt Ấn Thạch.',
        };
      }
      if (supabase === _supabase) {
        await trackQuestActivity(cleanId, { craftDelta: 1 });
      }
      await invalidateInventoryCache(cleanId);
      if (matchedKind === 'pet' && supabase === _supabase) await onActivePetOrPowerChanged(cleanId);

      const oldBonus = getEnchantBonusPct(currentGrade);
      const newBonus = getEnchantBonusPct(newGrade);
      const advisory = currentGrade !== 'A'
        ? `\n• ${uiEm('ui_bulb_tip')} *Khuyến cáo: ${em('enchant_stone_absolute')} **Thiên Đạo Tuyệt Ấn Thạch** cực hiếm (0.5%) — lần sau đạo hữu nên ưu tiên giữ lại để đột phá bậc **A → S** nhé!*`
        : '';

      return {
        success: true,
        upgraded: true,
        used_absolute_stone: true,
        target_type: matchedKind,
        target_id: matchedKind === 'pet' ? targetRow.pet_type : (matchedKind === 'domain' ? targetRow.entity_id : targetRow.item_id),
        target_name: targetName,
        old_grade: currentGrade,
        new_grade: newGrade,
        enchant_grade: newGrade,
        enchant_bonus_pct: newBonus,
        pity_count: 0,
        applied_rate_pct: 100,
        remaining_absolute_stones: remainingAbs,
        message: [
          `${em('enchant_stone_absolute')} **THIÊN ĐẠO TUYỆT ẤN — ĐỘT PHÁ 100% THÀNH CÔNG!**`,
          `• ${targetIcon} **${targetName}**: ${gradeEmoji(currentGrade)} **Hạng ${currentGrade}** (+${oldBonus}%) → ${gradeEmoji(newGrade)} **Hạng ${newGrade}** (**+${newBonus}% chỉ số gốc**)!`,
          `• Tiêu hao: **-1** ${em('enchant_stone_absolute')} **Thiên Đạo Tuyệt Ấn Thạch** *(còn ${remainingAbs})* — Miễn phí Linh Thạch!`,
        ].join('\n') + advisory,
      };
    }

    const ownedStones = Number(stoneRow?.quantity || 0);
    const currentBal = Number(user.linh_thach || 0);
    if (ownedStones < quote.stones || currentBal < quote.lt) {
      return {
        success: false,
        status: 400,
        error: 'INSUFFICIENT_MATERIALS',
        required_stones: quote.stones,
        owned_stones: ownedStones,
        required_lt: quote.lt,
        linh_thach: currentBal,
        message: [
          `Không đủ nguyên liệu Khắc Ấn **${targetName}** (${gradeEmoji(currentGrade)} **${currentGrade}** → ${gradeEmoji(quote.to)} **${quote.to}** • Tỉ lệ **${quote.effectiveRate}%**)!`,
          `• Cần: **${quote.stones}** ${em('enchant_stone')} **Đá Khắc Ấn** *(hiện có ${ownedStones})* & **${quote.lt.toLocaleString('vi-VN')}** ${em('su_linhthach')} **Linh Thạch** *(hiện có ${currentBal.toLocaleString('vi-VN')})*`,
          `• Mua thêm Đá Khắc Ấn trong \`/shop\` (` + '`150 LT`' + `, tối đa 5/ngày) hoặc săn **Boss Tháp mỗi 5 tầng**!`,
        ].join('\n'),
      };
    }

    const rollPct = rng() * 100;
    const upgraded = rollPct < quote.effectiveRate;
    const newGrade = upgraded ? quote.to : currentGrade;
    const newPity = upgraded ? 0 : (pityCount + 1);
    const nextQuote = getEnchantUpgradeQuote(newGrade, newPity);

    const [stoneRes, ltRes] = await Promise.all([
      adjustInventoryQtyAtomic(cleanId, 'enchant_stone', 'consumable', -quote.stones, null, { client: supabase }),
      adjustUserLinhThachAtomic(cleanId, -quote.lt, { client: supabase }),
    ]);
    if (!stoneRes.ok || !ltRes.ok) {
      if (stoneRes.ok) await adjustInventoryQtyAtomic(cleanId, 'enchant_stone', 'consumable', quote.stones, null, { client: supabase }).catch(() => {});
      if (ltRes.ok) await adjustUserLinhThachAtomic(cleanId, quote.lt, { client: supabase }).catch(() => {});
      return {
        success: false,
        status: 400,
        error: 'INSUFFICIENT_MATERIALS',
        required_stones: quote.stones,
        owned_stones: ownedStones,
        required_lt: quote.lt,
        linh_thach: currentBal,
        message: 'Không đủ Đá Khắc Ấn hoặc Linh Thạch để Khắc Ấn!',
      };
    }

    const { error: enchErr } = matchedKind === 'pet'
      ? await supabase.from('user_pets').update({ enchant_grade: newGrade, enchant_pity: newPity }).eq('pet_id', targetRow.pet_id)
      : (matchedKind === 'domain'
        ? await supabase.from('user_domains').update({ enchant_grade: newGrade, enchant_pity: newPity }).eq('id', targetRow.id)
        : await supabase.from('user_pet_items').update({ enchant_grade: newGrade, enchant_pity: newPity }).eq('id', targetRow.id));
    if (enchErr) {
      await Promise.all([
        adjustInventoryQtyAtomic(cleanId, 'enchant_stone', 'consumable', quote.stones, null, { client: supabase }).catch(() => {}),
        adjustUserLinhThachAtomic(cleanId, quote.lt, { client: supabase }).catch(() => {}),
      ]);
      return {
        success: false,
        status: 500,
        error: 'ENCHANT_FAILED',
        message: 'Lỗi cập nhật Khắc Ấn, đã hoàn lại Đá Khắc Ấn và Linh Thạch.',
      };
    }

    const remainingStones = Number(stoneRes.newQty ?? Math.max(0, ownedStones - quote.stones));
    const remainingLt = ltRes.newBalance !== null ? Number(ltRes.newBalance) : Math.max(0, currentBal - quote.lt);
    if (supabase === _supabase) {
      await trackQuestActivity(cleanId, { craftDelta: 1 });
    }
    await invalidateInventoryCache(cleanId);
    if (matchedKind === 'pet' && supabase === _supabase) await onActivePetOrPowerChanged(cleanId);

    const oldBonus = getEnchantBonusPct(currentGrade);
    const newBonus = getEnchantBonusPct(newGrade);

    const message = upgraded
      ? [
          `${em('su_sparkle')} **KHẮC ẤN ĐỘT PHÁ THÀNH CÔNG!**`,
          `• ${targetIcon} **${targetName}**: ${gradeEmoji(currentGrade)} **Hạng ${currentGrade}** (+${oldBonus}%) → ${gradeEmoji(newGrade)} **Hạng ${newGrade}** (**+${newBonus}% chỉ số gốc**)!`,
          `• Tiêu hao: **-${quote.stones}** ${em('enchant_stone')} (${remainingStones} còn lại) • **-${quote.lt.toLocaleString('vi-VN')}** ${em('su_linhthach')} (${remainingLt.toLocaleString('vi-VN')} LT)`,
          nextQuote ? `• Lượt kế (**${newGrade} → ${nextQuote.to}**): Tỉ lệ **${nextQuote.effectiveRate}%** (${nextQuote.stones} Đá + ${nextQuote.lt} LT).` : `• ${gradeEmoji('S')} **ĐÃ ĐẠT ĐỈNH CAO HẠNG S (+50%)!**`,
        ].join('\n')
      : [
          `${em('enchant_stone')} **Khắc Ấn Thất Bại — Không Tụt Hạng!**`,
          `• ${targetIcon} **${targetName}** giữ nguyên ${gradeEmoji(currentGrade)} **Hạng ${currentGrade}** *(tỉ lệ vừa quay: ${quote.effectiveRate}%)*`,
          `• Tích lũy **Pity +${Number(getRuntimeConfig('enchant').pityStepPct ?? 5)}%** → Tỉ lệ lần kế (${quote.from} → ${quote.to}): **${nextQuote?.effectiveRate || quote.effectiveRate}%** *(Pity ×${newPity})*`,
          `• Tiêu hao: **-${quote.stones}** ${em('enchant_stone')} (${remainingStones} còn lại) • **-${quote.lt.toLocaleString('vi-VN')}** ${em('su_linhthach')} (${remainingLt.toLocaleString('vi-VN')} LT)`,
        ].join('\n');

    return {
      success: true,
      upgraded,
      target_type: matchedKind,
      target_id: matchedKind === 'pet' ? targetRow.pet_type : (matchedKind === 'domain' ? targetRow.entity_id : targetRow.item_id),
      target_name: targetName,
      old_grade: currentGrade,
      new_grade: newGrade,
      enchant_grade: newGrade,
      enchant_bonus_pct: newBonus,
      pity_count: newPity,
      applied_rate_pct: quote.effectiveRate,
      next_rate_pct: nextQuote ? nextQuote.effectiveRate : 100,
      stones_used: quote.stones,
      lt_spent: quote.lt,
      remaining_stones: remainingStones,
      linh_thach: remainingLt,
      linh_thach_fmt: remainingLt.toLocaleString('vi-VN'),
      message,
    };
  });
}

function resolveFramesTabAndSort(options = {}) {
  let rawTab = String(options.tab || options.loai || '').trim().toLowerCase();
  let rawSort = String(options.sort || options.sap_xep || '').trim().toLowerCase();
  const rawFilter = String(options.filter || options.bo_loc || '').trim().toLowerCase();

  if (rawFilter) {
    const parts = rawFilter.split(':').map((s) => s.trim());
    if (parts[0]) rawTab = parts[0];
    if (parts[1]) rawSort = parts[1];
  }

  let tab = 'frames';
  if (rawTab === 'bg' || rawTab === 'bgs' || rawTab === 'background' || rawTab === 'backgrounds' || rawTab === 'anh_nen' || rawTab === 'anhnen') {
    tab = 'backgrounds';
  }

  const sort = (rawSort === 'asc' || rawSort === 'rarity_asc' || rawSort === 'low_high' || rawSort === 'thap_cao')
    ? 'rarity_asc'
    : 'rarity_desc';

  return { tab, sort };
}

export function isPaidCosmeticItem(item) {
  return Boolean(item && (Number(item.price || 0) > 0 || Number(item.price_tt || 0) > 0 || item.source === 'special_shop' || item.source === 'uocnguyen_shop'));
}

function getCosmeticRarityScore(item) {
  if (!item) return 0;
  if (item.is_hon_nguyen_exclusive) return 7;
  if (item.is_bond_exclusive) return 6;
  const rk = String(item.rarity_key || '').trim().toLowerCase();
  const map = { hon_nguyen: 7, supreme: 5, mythic: 4, epic: 3, rare: 2, common: 1 };
  return map[rk] || (isPaidCosmeticItem(item) ? 1 : 0);
}

function getCosmeticBuffTag(item) {
  if (!item) return '';
  if (item.is_hon_nguyen_exclusive) return item.file ? '+12% EXP & LT' : '+55% LT & EXP';
  if (item.is_bond_exclusive) return '+50% LT & EXP';
  if (item.is_merchant_exclusive) return item.buff_desc || '+4%..+10% EXP & LT';
  if (Number(item.exp_bonus_pct || 0) > 0 || Number(item.lt_bonus_pct || 0) > 0) {
    return `+${Number(item.lt_bonus_pct || item.exp_bonus_pct || 0)}% LT & EXP`;
  }
  const rk = String(item.rarity_key || '').toLowerCase();
  const map = { common: '+2% EXP & LT', rare: '+4% EXP & LT', epic: '+7% EXP & LT', mythic: '+10% EXP & LT', hon_nguyen: '+12% EXP & LT' };
  return isPaidCosmeticItem(item) ? (map[rk] || '') : 'Mặc định';
}

/**
 * Lệnh /frames — Kho sở hữu Khung Viền Avatar & Ảnh Nền (tách riêng 2 nhóm, chỉ hiện đồ đã sở hữu,
 * hỗ trợ lọc & sắp xếp theo Hạng Cao -> Thấp / Thấp -> Cao và trang bị nhanh bằng ID).
 */
export async function getFramesOverview(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  }

  const { tab, sort } = resolveFramesTabAndSort(options);
  const reqPage = Math.max(1, Math.floor(Number(options.page || options.trang || 1) || 1));

  let user = null;
  let frameRows = [];
  let invRows = [];

  if (!supabase) {
    user = memPetUpgradeStore.users.get(cleanId) || null;
    if (!user) {
      return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Supabase chưa sẵn sàng.' };
    }
    frameRows = (memPetUpgradeStore.frames.get(cleanId) || []).map((fid) => ({ frame_id: fid }));
    const invObj = memPetUpgradeStore.inventory.get(cleanId) || {};
    invRows = Object.entries(invObj)
      .filter(([, qty]) => Number(qty) > 0)
      .map(([item_id, quantity]) => ({ item_id, quantity }));
  } else {
    const [userRes, frameRes, invRes] = await Promise.all([
      supabase
        .from('users')
        .select('user_id, username, avatar_frame, background_url')
        .eq('user_id', cleanId)
        .maybeSingle(),
      supabase
        .from('user_frames')
        .select('frame_id')
        .eq('user_id', cleanId),
      supabase
        .from('user_inventory')
        .select('item_id, item_category, quantity')
        .eq('user_id', cleanId)
        .gt('quantity', 0),
    ]);

    user = userRes?.data || null;
    if (!user) {
      const initRes = await ensureUserInitialized(cleanId, {
        username: pickCleanDisplayValue(options.username, options.fallbackUsername),
        avatarUrl: pickCleanDisplayValue(options.avatarUrl),
      });
      user = initRes?.user || null;
    }
    if (!user) {
      return { success: false, status: 500, error: 'USER_INIT_FAILED', message: 'Không thể khởi tạo hồ sơ.' };
    }
    frameRows = frameRes?.data || [];
    invRows = invRes?.data || [];
  }

  const displayName = pickCleanDisplayValue(options.username, options.fallbackUsername, user.username) || 'Tu Sĩ';
  const equippedFrameId = String(user.avatar_frame || 'default').trim() || 'default';
  const equippedBgRaw = String(user.background_url || 'default_background.png').trim() || 'default_background.png';
  const matchedEquippedBg = findBackgroundMatch(equippedBgRaw);
  const equippedBgId = matchedEquippedBg?.bg_id || equippedBgRaw;

  const LEGACY_GRANTED_FRAMES = new Set(['frame_royal_legacy', 'jade_lotus', 'amethyst_celestial', 'crimson_phoenix', 'frost_crystal']);
  const ownedFrameSet = new Set();
  for (const r of frameRows) {
    const fid = String(r?.frame_id || '').trim();
    if (fid && fid !== 'default') ownedFrameSet.add(fid);
  }
  if (equippedFrameId && equippedFrameId !== 'default' && AVATAR_FRAME_BY_ID[equippedFrameId]) {
    ownedFrameSet.add(equippedFrameId);
  }

  const ownedBgSet = new Set();
  let hasLegacyToken = false;
  for (const inv of invRows) {
    const itemId = String(inv?.item_id || '').trim();
    if (!itemId) continue;
    if (itemId !== 'default_background.png' && BACKGROUND_BY_ID[itemId]) ownedBgSet.add(itemId);
    if (itemId === 'frame_unlock_token') hasLegacyToken = true;
    if (itemId.startsWith('frame_')) {
      const stripped = itemId.slice(6);
      if (AVATAR_FRAME_BY_ID[itemId]) ownedFrameSet.add(itemId);
      else if (AVATAR_FRAME_BY_ID[stripped]) ownedFrameSet.add(stripped);
    }
  }
  if (hasLegacyToken) {
    for (const lf of LEGACY_GRANTED_FRAMES) ownedFrameSet.add(lf);
  }
  if (matchedEquippedBg?.bg_id && matchedEquippedBg.bg_id !== 'default_background.png') {
    ownedBgSet.add(matchedEquippedBg.bg_id);
  }

  const allFramesLookup = [...AVATAR_FRAMES];
  if (ownedFrameSet.has('celestial_fox_gold') || equippedFrameId === 'celestial_fox_gold') {
    allFramesLookup.push({
      frame_id: 'celestial_fox_gold',
      name: 'Cửu Vĩ Hoàng Kim',
      rarity: 'Thần Thoại',
      rarity_key: 'mythic',
      price: 5000,
    });
  }

  const sortCosmetics = (a, b, eqId, idField) => {
    const sa = getCosmeticRarityScore(a);
    const sb = getCosmeticRarityScore(b);
    if (sa !== sb) return sort === 'rarity_asc' ? sa - sb : sb - sa;
    const eqA = a[idField] === eqId ? 1 : 0;
    const eqB = b[idField] === eqId ? 1 : 0;
    if (eqA !== eqB) return eqB - eqA;
    return String(a.name || '').localeCompare(String(b.name || ''), 'vi');
  };

  const ownedFramesList = allFramesLookup
    .filter((f) => f.frame_id !== 'default' && (ownedFrameSet.has(f.frame_id) || f.frame_id === equippedFrameId))
    .sort((a, b) => sortCosmetics(a, b, equippedFrameId, 'frame_id'));

  const ownedBgsList = BACKGROUND_CATALOG
    .filter((b) => b.bg_id !== 'default_background.png' && (ownedBgSet.has(b.bg_id) || b.bg_id === equippedBgId))
    .sort((a, b) => sortCosmetics(a, b, equippedBgId, 'bg_id'));

  const buffTotals = computeCosmeticBuffTotals(equippedFrameId, equippedBgRaw);
  const eqFrameMeta = AVATAR_FRAME_BY_ID[equippedFrameId];
  const fallbackPaidFramePct = (
    eqFrameMeta
    && (Number(eqFrameMeta.price_tt || 0) > 0 || eqFrameMeta.source === 'special_shop' || eqFrameMeta.source === 'uocnguyen_shop')
    && Number(buffTotals.frameExpPct || 0) === 0
    && Number(buffTotals.frameLtPct || 0) === 0
    && Number(buffTotals.bondFrameDailyJobLtPct || 0) === 0
  )
    ? ({ common: 2, rare: 4, epic: 7, mythic: 10, hon_nguyen: 12 }[String(eqFrameMeta.rarity_key || '').toLowerCase()] || 0)
    : 0;
  const expPct = Number(buffTotals.expPct || 0) + fallbackPaidFramePct;
  const ltPct = Number(buffTotals.ltPct || 0) + fallbackPaidFramePct;
  const dailyJobLtPct = Number(buffTotals.bondFrameDailyJobLtPct || 0);

  const headerLines = [
    `• **Khung đang đeo:** ${em('frame_unlock_token', em('su_sparkle'))} **${buffTotals.frameName}** (\`${equippedFrameId}\`)`,
    `• **Nền đang đeo:** ${em('su_pin_sigil')} **${buffTotals.bgName}** (\`${equippedBgId}\`)`,
    `• **Buff Hiện Tại:** \`+${expPct}% EXP\` • \`+${ltPct}% LT\`${dailyJobLtPct > 0 ? ` • \`+${dailyJobLtPct}% LT Điểm danh/Nghề\`` : ''}`,
    `• **Kho Sở Hữu:** **${ownedFramesList.length}** Khung Viền • **${ownedBgsList.length}** Ảnh Nền`,
    `• **Trang bị nhanh:** Dùng bộ lọc bên dưới hoặc gõ \`/equip ma_id:<ID>\` *(dùng \`default\` / \`default_background.png\` để về mặc định)*`,
  ];

  const sortLabel = sort === 'rarity_asc' ? 'Hạng Thấp → Cao' : 'Hạng Cao → Thấp';
  let sectionTitle = '';
  let bodyLines = [];
  let page = 1;
  let totalPages = 1;

  if (tab === 'backgrounds') {
    const paged = paginateFormattedLines(ownedBgsList, (b) => {
      const isEquipped = b.bg_id === equippedBgId;
      const activeTag = isEquipped ? ` ${uiEm('ui_check')} **Đang đeo**` : '';
      const tierTxt = b.rarity || 'Thường';
      const buffTag = getCosmeticBuffTag(b);
      return `• ${tierEmoji(b.rarity_key || 'common')} **${b.name}**${activeTag} *(Hạng ${tierTxt} • ${buffTag})*\n\u00A0\u00A0↳ ID: \`${b.bg_id}\``;
    }, { page: reqPage, pageSize: 12, maxChars: 2900 });
    page = paged.page;
    totalPages = paged.totalPages;
    sectionTitle = `${em('frame_unlock_token', em('su_sparkle'))} ẢNH NỀN ĐÃ SỞ HỮU (${ownedBgsList.length} • ${sortLabel}${totalPages > 1 ? ` • Trang ${page}/${totalPages}` : ''})`;
    bodyLines = paged.lines.length > 0
      ? paged.lines
      : ['*(Chưa sở hữu Ảnh Nền riêng nào — mua thêm tại `/shop`)*'];
  } else {
    const paged = paginateFormattedLines(ownedFramesList, (f) => {
      const isEquipped = f.frame_id === equippedFrameId;
      const activeTag = isEquipped ? ` ${uiEm('ui_check')} **Đang đeo**` : '';
      const tierTxt = f.is_hon_nguyen_exclusive ? 'Hồn Nguyên' : f.is_bond_exclusive ? 'Chân Thần' : (f.rarity || 'Thường');
      const buffTag = getCosmeticBuffTag(f);
      const tEm = f.is_hon_nguyen_exclusive ? tierEmoji('hon_nguyen') : f.is_bond_exclusive ? tierEmoji('supreme') : tierEmoji(f.rarity_key || 'common');
      return `• ${tEm} **${f.name}**${activeTag} *(Hạng ${tierTxt} • ${buffTag})*\n\u00A0\u00A0↳ ID: \`${f.frame_id}\``;
    }, { page: reqPage, pageSize: 12, maxChars: 2900 });
    page = paged.page;
    totalPages = paged.totalPages;
    sectionTitle = `${em('frame_unlock_token', em('su_sparkle'))} KHUNG VIỀN ĐÃ SỞ HỮU (${ownedFramesList.length} • ${sortLabel}${totalPages > 1 ? ` • Trang ${page}/${totalPages}` : ''})`;
    bodyLines = paged.lines.length > 0
      ? paged.lines
      : ['*(Chưa sở hữu Khung Viền riêng nào — mua thêm tại `/shop`, `/shop_dacbiet` hoặc mở Chân Thần Bậc 10/10 ở `/pet`)*'];
  }

  const prevPage = page > 1 ? page - 1 : totalPages;
  const nextPage = page < totalPages ? page + 1 : 1;

  const description = [
    ...headerLines,
    '',
    `**${sectionTitle}**`,
    ...bodyLines,
  ].join('\n').slice(0, 3950);

  return {
    success: true,
    status: 200,
    user_id: cleanId,
    username: displayName,
    tab,
    sort,
    filter: `${tab}:${sort}`,
    page,
    total_pages: totalPages,
    prev_page: prevPage,
    next_page: nextPage,
    equipped: {
      frame_id: equippedFrameId,
      frame_name: buffTotals.frameName,
      bg_id: equippedBgId,
      bg_name: buffTotals.bgName,
      exp_pct: expPct,
      lt_pct: ltPct,
      daily_job_lt_pct: dailyJobLtPct,
    },
    counts: {
      owned_frames: ownedFramesList.length,
      owned_backgrounds: ownedBgsList.length,
    },
    title: `${em('frame_unlock_token', em('su_sparkle'))} KHO KHUNG VIỀN & ẢNH NỀN — ${displayName}`,
    description,
    message: description,
  };
}

function foldViText(str) {
  return normalizeTargetText(str)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();
}

/**
 * Xem trước Khung Viền Chân Thần Bậc 10 của một Linh Thú theo tên Pet, mã pet_type/frame_id hoặc UID (pet_id).
 */
export async function previewPetBondFrame(rawQuery, options = {}) {
  const cleanUserId = sanitizeUserId(options.userId);
  const raw = String(rawQuery || '').trim();
  const cleanMention = normalizeEmojiAwareQuery(raw).trim();
  const qNorm = foldViText(cleanMention);

  if (!qNorm) {
    return {
      success: false,
      status: 200,
      error: 'MISSING_QUERY',
      message: `${uiEm('ui_warn')} Vui lòng nhập tên Linh Thú, mã \`pet_type\` hoặc UID Pet (\`pet_id\`) cần xem khung Bậc 10!`,
    };
  }

  const isFuyumi = cleanUserId === FUYUMI_USER_ID;
  let matchedByUidRow = null;
  let matchedPet = null;

  // 1. Nếu nhập UID số (VD: 101 hoặc #101), ưu tiên tra trong user_pets của user trước rồi tới toàn server
  const numericToken = cleanMention.replace(/^#/, '').trim();
  if (/^\d+$/.test(numericToken)) {
    const pid = Number(numericToken);
    if (!supabase) {
      if (cleanUserId) {
        const ownPets = memPetUpgradeStore.pets.get(cleanUserId) || [];
        matchedByUidRow = ownPets.find((p) => Number(p.pet_id) === pid) || null;
      }
      if (!matchedByUidRow) {
        for (const list of memPetUpgradeStore.pets.values()) {
          const hit = (list || []).find((p) => Number(p.pet_id) === pid);
          if (hit) { matchedByUidRow = hit; break; }
        }
      }
    } else {
      if (cleanUserId) {
        const { data: ownRow } = await supabase
          .from('user_pets')
          .select('pet_id, user_id, pet_type, pet_name, pet_rarity, level, star, is_evolved, is_hon_nguyen, hon_nguyen_at, affection_points, affection_tier, bond_frame_unlocked')
          .eq('user_id', cleanUserId)
          .eq('pet_id', pid)
          .maybeSingle();
        matchedByUidRow = ownRow || null;
      }
      if (!matchedByUidRow) {
        const { data: globalRow } = await supabase
          .from('user_pets')
          .select('pet_id, user_id, pet_type, pet_name, pet_rarity, level, star, is_evolved, is_hon_nguyen, hon_nguyen_at, affection_points, affection_tier, bond_frame_unlocked')
          .eq('pet_id', pid)
          .limit(1)
          .maybeSingle();
        matchedByUidRow = globalRow || null;
      }
    }

    if (matchedByUidRow) {
      matchedPet = PET_BY_TYPE[matchedByUidRow.pet_type] || null;
    } else {
      return {
        success: false,
        status: 200,
        error: 'PET_UID_NOT_FOUND',
        message: `${uiEm('ui_cross')} Không tìm thấy Linh Thú nào có UID \`#${pid}\`! Bạn có thể nhập **tên Linh Thú** *(VD: \`Hỗn Độn Chi Tổ Long\`)* hoặc **mã \`pet_type\`** *(VD: \`hon_don_chi_to_long\`)* để xem trước khung Bậc 10.`,
      };
    }
  }

  // 2. Tra cứu theo mã frame_bond_<pet_type>, mã pet_type, tên gốc hoặc tên Tiến Hóa Chân Thần
  const visiblePets = PET_CATALOG.filter((p) => !p.is_exclusive_fuyumi || isFuyumi);
  if (!matchedPet) {
    const strippedFrame = qNorm.replace(/^frame_bond_/, '').replace(/^frame_/, '');
    const evoMap = {
      ...ALL_PET_EVOLUTIONS,
      ...(isFuyumi ? { [FUYUMI_SUPREME_EVOLUTION.base_pet_type]: FUYUMI_SUPREME_EVOLUTION } : {}),
    };

    const scorePet = (pet) => {
      const hasBond = Boolean(V18_BOND_FRAME_BY_PET[pet.pet_type]);
      const typeFold = foldViText(pet.pet_type);
      const nameFold = foldViText(pet.pet_name);
      const evoNameFold = foldViText(evoMap[pet.pet_type]?.evolved_name || '');
      const frameNameFold = foldViText(V18_BOND_FRAME_BY_PET[pet.pet_type]?.name || '');

      let matchTier = 0;
      if (typeFold === qNorm || typeFold === strippedFrame) matchTier = 6;
      else if (nameFold === qNorm || (evoNameFold && evoNameFold === qNorm) || (frameNameFold && frameNameFold === qNorm)) matchTier = 5;
      else if (nameFold.startsWith(qNorm) || typeFold.startsWith(strippedFrame) || (evoNameFold && evoNameFold.startsWith(qNorm))) matchTier = 4;
      else if (nameFold.includes(qNorm) || typeFold.includes(strippedFrame) || (evoNameFold && evoNameFold.includes(qNorm)) || (frameNameFold && frameNameFold.includes(qNorm))) matchTier = 3;

      if (!matchTier) return 0;
      // Ưu tiên Linh Thú có Viền Bậc 10 nếu trùng chuỗi con ngắn
      return matchTier * 10 + (hasBond ? 2 : 0);
    };

    let bestScore = 0;
    let bestPet = null;
    for (const p of visiblePets) {
      const s = scorePet(p);
      if (s > bestScore || (s === bestScore && s > 0 && bestPet && p.pet_name.length < bestPet.pet_name.length)) {
        bestScore = s;
        bestPet = p;
      }
    }
    matchedPet = bestPet;
  }

  if (!matchedPet || (matchedPet.is_exclusive_fuyumi && !isFuyumi)) {
    return {
      success: false,
      status: 200,
      error: 'PET_NOT_FOUND',
      message: `${uiEm('ui_cross')} Không tìm thấy Linh Thú nào khớp với \`${cleanMention}\`!\n• Hãy nhập **tên Linh Thú** *(VD: \`Hỗn Độn Chi Tổ Long\`, \`Nguyệt Ảnh Điệp\`)*, **mã \`pet_type\`** *(VD: \`hon_don_chi_to_long\`)* hoặc **UID Pet** số trong \`/linhthu\`.`,
    };
  }

  const bondFrame = V18_BOND_FRAME_BY_PET[matchedPet.pet_type] || null;
  const pEmInitial = petEmoji(matchedPet.pet_type, em('su_pet_paw'), {
    isEvolved: true,
    isHonNguyen: Boolean(matchedByUidRow?.is_hon_nguyen || matchedByUidRow?.hon_nguyen_at),
  });
  if (!bondFrame) {
    return {
      success: false,
      status: 200,
      error: 'NO_BOND_FRAME_FOR_PET',
      pet_type: matchedPet.pet_type,
      message: `${pEmInitial} **${matchedPet.pet_name}** *(${matchedPet.rarity})* chưa có Viền Chân Thần Bậc 10!\n• Chỉ **${Object.keys(ALL_PET_EVOLUTIONS).length} Linh Thú Độc Nhất (Tiến Hóa Chân Thần)** *(+ Cửu Vĩ Hồng Hồ)* mới sở hữu Khung Avatar Bậc 10/10 riêng.`,
    };
  }

  // 3. Đọc tiến độ Thiện Cảm / sở hữu viền của người đang bấm (nếu có userId)
  let userOwnedFrame = false;
  let userPetProgress = null;
  if (cleanUserId) {
    if (!supabase) {
      const ownedList = memPetUpgradeStore.frames.get(cleanUserId) || [];
      userOwnedFrame = ownedList.includes(bondFrame.frame_id);
      const userPets = memPetUpgradeStore.pets.get(cleanUserId) || [];
      userPetProgress = (matchedByUidRow && matchedByUidRow.user_id === cleanUserId)
        ? matchedByUidRow
        : (userPets.find((p) => p.pet_type === matchedPet.pet_type) || null);
    } else {
      const [frRes, petRes] = await Promise.all([
        supabase
          .from('user_frames')
          .select('frame_id')
          .eq('user_id', cleanUserId)
          .eq('frame_id', bondFrame.frame_id)
          .maybeSingle(),
        matchedByUidRow && matchedByUidRow.user_id === cleanUserId
          ? Promise.resolve({ data: matchedByUidRow })
          : supabase
              .from('user_pets')
              .select('pet_id, user_id, pet_type, pet_name, level, star, is_evolved, is_hon_nguyen, hon_nguyen_at, affection_points, affection_tier, bond_frame_unlocked')
              .eq('user_id', cleanUserId)
              .eq('pet_type', matchedPet.pet_type)
              .order('is_evolved', { ascending: false })
              .order('affection_points', { ascending: false })
              .limit(1)
              .maybeSingle(),
      ]);
      userOwnedFrame = Boolean(frRes?.data || petRes?.data?.bond_frame_unlocked);
      userPetProgress = petRes?.data || null;
    }
  }

  const evoInfo = matchedPet.pet_type === FUYUMI_SUPREME_EVOLUTION.base_pet_type
    ? FUYUMI_SUPREME_EVOLUTION
    : ALL_PET_EVOLUTIONS[matchedPet.pet_type];
  const cleanTitle = String(matchedPet.pet_name || matchedPet.pet_type).replace(/[«»]/g, '').trim();

  const statusLine = userOwnedFrame
    ? `• **Trạng thái của bạn:** ${uiEm('ui_check')} **Đã mở khóa!** Dùng \`/equip ma_id:${bondFrame.frame_id}\` để đeo ngay.`
    : userPetProgress
      ? (() => {
          const bond = computeBondTierState({ ...userPetProgress, pet_rarity: matchedPet.rarity });
          const evoTag = userPetProgress.is_evolved ? 'Đã Tiến Hóa Chân Thần' : 'Chưa Tiến Hóa';
          return `• **Tiến độ Pet của bạn (UID \`#${userPetProgress.pet_id}\`):** ${evoTag} • Thiện Cảm **Bậc ${bond.tier}/${bond.maxTier}** (\`${bond.points.toLocaleString('vi-VN')}/${bond.maxPoints.toLocaleString('vi-VN')}\`)`;
        })()
      : `• **Trạng thái của bạn:** ${uiEm('ui_lock')} Chưa mở khóa`;

  const pEm = petEmoji(matchedPet.pet_type, em('su_pet_paw'), {
    isEvolved: true,
    isHonNguyen: Boolean(matchedByUidRow?.is_hon_nguyen || matchedByUidRow?.hon_nguyen_at || userPetProgress?.is_hon_nguyen || userPetProgress?.hon_nguyen_at),
  });
  const description = [
    `${pEm} **${matchedPet.pet_name}**${evoInfo?.evolved_name ? ` → **${evoInfo.evolved_name}**` : ''}`,
    matchedByUidRow ? `• **Tra cứu từ UID Pet:** \`#${matchedByUidRow.pet_id}\`` : '',
    `• **Mã Khung (ID):** \`${bondFrame.frame_id}\` • ${tierEmoji('supreme')} **Chân Thần**`,
    `• **Tên Khung:** **${bondFrame.name}**`,
    `• **Buff khi đeo:** **${bondFrame.buff_desc}**`,
    `• **Điều kiện mở khóa:** ${bondFrame.unlock_desc}`,
    statusLine,
    `• **Lệnh trang bị nhanh:** \`/equip loai:frame ma_id:${bondFrame.frame_id}\``,
  ].filter(Boolean).join('\n');

  const imageUrl = `${PUBLIC_BASE_URL}/api/shop/frame-preview/${bondFrame.frame_id}.png?v=1.8c`;
  const thumbnailUrl = `${PUBLIC_BASE_URL}/assets/frames/${bondFrame.frame_id}.png`;

  return {
    success: true,
    status: 200,
    pet_type: matchedPet.pet_type,
    pet_name: matchedPet.pet_name,
    matched_uid: matchedByUidRow ? Number(matchedByUidRow.pet_id) : null,
    frame_id: bondFrame.frame_id,
    frame_name: bondFrame.name,
    owned: userOwnedFrame,
    image_url: imageUrl,
    thumbnail_url: thumbnailUrl,
    title: `${em('bond_tier_max', em('su_sparkle'))} VIỀN BẬC 10 — ${cleanTitle.toUpperCase()}`,
    description,
    message: description,
  };
}
