/**
 * src/services/specialShopService.js
 * Shop Đặc Biệt Chủ Nhật (/shop_dacbiet) — SuMi Family Ver 1.7:
 * - Mở cố định Chủ Nhật 08:00–24:00 (UTC+7 / giờ Việt Nam, 16 tiếng).
 * - Quy đổi 1 chiều 1.200 LT = 1 Xích Kim Tinh Thạch (TT), tối thiểu 5 TT (6.000 LT), trần 200 TT/tuần (240.000 LT).
 * - 13 mặt hàng đặc biệt có giới hạn tuần / vĩnh viễn + Thẻ Chọn Thần Thoại ưu tiên món CHƯA SỞ HỮU.
 * Tuyệt đối KHÔNG dùng emoji Unicode Windows.
 */

import { supabase as _supabase } from '../config/supabase.js';
let supabase = _supabase;
import {
  PET_CATALOG,
  EQUIPMENT_CATALOG,
  DOMAIN_CATALOG,
  DIVINE_SENSE_CATALOG,
  DIVINE_REALM_CATALOG,
  CHITON_ROLES,
  AVATAR_FRAME_BY_ID,
  ALL_CONSUMABLE_BY_ID,
  PUBLIC_BASE_URL,
  rollDefaultEnchantGrade,
  ENCHANT_GRADE_ORDER,
  normalizeEnchantGrade,
} from '../data/catalog.js';
import { SUPREME_PICK_CATEGORIES } from '../data/v16ExpansionCatalog.js';
import { em, uiEm, petEmoji, itemEmoji, domainEmoji, tierEmoji } from '../config/emojiHelper.js';
import { sanitizeUserId, ensureUserInitialized, pickCleanDisplayValue } from './profileService.js';
import { invalidateInventoryCache } from './inventoryService.js';
import { getRuntimeConfig } from './runtimeConfigService.js';
import { pickWeightedUniquePet } from '../utils/uniquePetRollHelper.js';
import { withGlobalUserLock, parsePositiveSafeInt } from '../utils/userMutex.js';
import {
  adjustUserLinhThachAtomic,
  adjustUserRedGoldCrystalsAtomic,
  adjustInventoryQtyAtomic,
} from '../utils/atomicLedger.js';

export const SPECIAL_SHOP_EXCHANGE_RATE = 1200;
export const SPECIAL_SHOP_MIN_TT = 5;
export const SPECIAL_SHOP_WEEKLY_TT_CAP = 200;
export const SPECIAL_SHOP_OPEN_HOUR_VN = 8;

const memSpecialStore = {
  users: new Map(),
  inventory: new Map(),
  purchases: new Map(),
  ownedFrames: new Map(),
  pets: new Map(),
  items: new Map(),
  domains: new Map(),
  roles: new Map(),
  pityClaims: new Map(),
};

export function __setSupabaseMockForSpecialShop(mockClient) {
  supabase = mockClient === undefined ? _supabase : mockClient;
}

export function __resetSpecialShopTestStore(seedUsers = null) {
  supabase = seedUsers !== null ? null : _supabase;
  memSpecialStore.users.clear();
  memSpecialStore.inventory.clear();
  memSpecialStore.purchases.clear();
  memSpecialStore.ownedFrames.clear();
  memSpecialStore.pets.clear();
  memSpecialStore.items.clear();
  memSpecialStore.domains.clear();
  memSpecialStore.roles.clear();
  memSpecialStore.pityClaims.clear();
  if (seedUsers && typeof seedUsers === 'object') {
    for (const [uid, data] of Object.entries(seedUsers)) {
      const k = String(uid);
      memSpecialStore.users.set(k, {
        user_id: k,
        username: data.username || `TuSi_${uid}`,
        level: Number(data.level || 1),
        linh_thach: Number(data.linh_thach ?? data.coins ?? 0),
        red_gold_crystals: Number(data.red_gold_crystals || 0),
        weekly_tt_converted: Number(data.weekly_tt_converted || 0),
        weekly_tt_week_key: data.weekly_tt_week_key || null,
        ...data,
      });
      if (Array.isArray(data.pets)) {
        memSpecialStore.pets.set(k, data.pets.map((p) => ({ ...p })));
      }
      if (data.inventory && typeof data.inventory === 'object') {
        memSpecialStore.inventory.set(k, { ...data.inventory });
      }
      if (Array.isArray(data.items)) {
        memSpecialStore.items.set(k, data.items.map((it) => ({ ...it })));
      }
      if (Array.isArray(data.domains)) {
        memSpecialStore.domains.set(k, data.domains.map((d) => ({ ...d })));
      }
      if (Array.isArray(data.roles)) {
        memSpecialStore.roles.set(k, data.roles.map((r) => ({ ...r })));
      }
      if (data.pityClaims && typeof data.pityClaims === 'object') {
        memSpecialStore.pityClaims.set(k, { ...data.pityClaims });
      }
    }
  }
}

export function __getSpecialShopTestState(userId) {
  const uid = String(userId);
  return {
    user: memSpecialStore.users.get(uid) || null,
    inventory: memSpecialStore.inventory.get(uid) || {},
    purchases: memSpecialStore.purchases.get(uid) || {},
    frames: Array.from(memSpecialStore.ownedFrames.get(uid) || []),
    pets: memSpecialStore.pets.get(uid) || [],
    items: memSpecialStore.items.get(uid) || [],
    domains: memSpecialStore.domains.get(uid) || [],
    roles: memSpecialStore.roles.get(uid) || [],
    pityClaims: memSpecialStore.pityClaims.get(uid) || {},
  };
}

async function withSpecialShopLock(userId, fn) {
  return withGlobalUserLock(userId || 'global', fn);
}

function compareEnchantGrades(a, b) {
  return ENCHANT_GRADE_ORDER.indexOf(normalizeEnchantGrade(a)) - ENCHANT_GRADE_ORDER.indexOf(normalizeEnchantGrade(b));
}

/**
 * Trả về week_key cố định theo tuần thứ Hai → Chủ Nhật (giờ VN UTC+7), VD: '2026-11-23'.
 */
export function getVnWeekKey(now = new Date()) {
  const vnMs = now.getTime() + 7 * 3600000;
  const vnDate = new Date(vnMs);
  const vnDay = vnDate.getUTCDay(); // 0=Sun..6=Sat
  const daysSinceMonday = vnDay === 0 ? 6 : vnDay - 1;
  const mondayMs = vnMs - daysSinceMonday * 86400000;
  return new Date(mondayMs).toISOString().slice(0, 10);
}

/**
 * Kiểm tra trạng thái mở cửa Shop Đặc Biệt: Chủ Nhật 08:00–24:00 (UTC+7).
 */
export function getSpecialShopScheduleStatus(now = new Date()) {
  const vnMs = now.getTime() + 7 * 3600000;
  const vnDate = new Date(vnMs);
  const vnDay = vnDate.getUTCDay();
  const vnHour = vnDate.getUTCHours();
  const isOpen = vnDay === 0 && vnHour >= SPECIAL_SHOP_OPEN_HOUR_VN;

  let closesAtIso = null;
  let nextOpenIso = null;
  if (isOpen) {
    const midnightVnMs = Date.UTC(vnDate.getUTCFullYear(), vnDate.getUTCMonth(), vnDate.getUTCDate() + 1, 0, 0, 0) - 7 * 3600000;
    closesAtIso = new Date(midnightVnMs).toISOString();
  } else {
    const daysUntilSun = vnDay === 0 ? 0 : (7 - vnDay);
    const openVnMs = Date.UTC(vnDate.getUTCFullYear(), vnDate.getUTCMonth(), vnDate.getUTCDate() + daysUntilSun, SPECIAL_SHOP_OPEN_HOUR_VN, 0, 0) - 7 * 3600000;
    nextOpenIso = new Date(openVnMs).toISOString();
  }

  return {
    is_open: isOpen,
    vn_day: vnDay,
    vn_hour: vnHour,
    week_key: getVnWeekKey(now),
    closes_at_iso: closesAtIso,
    next_open_iso: nextOpenIso,
    schedule_text: 'Chủ Nhật 08:00–24:00 (UTC+7)',
  };
}

export const SPECIAL_SHOP_CATALOG = [
  {
    item_id: 'hon_nguyen_dao_tinh',
    name: 'Hồn Nguyên Đạo Tinh',
    category: 'consumable',
    price_tt: 280,
    weekly_limit: 1,
    lifetime_limit: null,
    cooldown_days: 14,
    min_level: 80,
    require_evolved_pet: true,
    icon: em('hon_nguyen_dao_tinh', em('su_tier_honnguyen')),
    description: ALL_CONSUMABLE_BY_ID.hon_nguyen_dao_tinh?.description || 'Đá đột phá 54 Thú Nhân, Tinh Linh & Thiên Thần Chân Thần lên Hồn Nguyên (280 TT, tối đa 1 viên / 2 tuần, yêu cầu Lv.80 & >= 1 Pet Chân Thần).',
  },
  {
    item_id: 'evo_crystal',
    name: 'Hồng Mông Tiến Hóa Tinh',
    category: 'consumable',
    price_tt: 160,
    weekly_limit: 1,
    lifetime_limit: null,
    icon: em('evo_crystal'),
    description: ALL_CONSUMABLE_BY_ID.evo_crystal?.description || 'Tinh thể tiến hóa 90 Pet Độc Nhất lên Tối Thượng Chân Thần (/tienhoa).',
  },
  {
    item_id: 'supreme_role_box_30d',
    name: '« Hộp Role Chí Tôn (30 Ngày) »',
    category: 'consumable',
    price_tt: 120,
    weekly_limit: 1,
    lifetime_limit: null,
    icon: em('supreme_role_box_30d', em('su_tier_supreme')),
    description: ALL_CONSUMABLE_BY_ID.supreme_role_box_30d?.description || 'Mở qua /use để nhận +30 Ngày ngẫu nhiên 1 trong 5 Role Chí Tôn (ưu tiên Role chưa sở hữu hoặc chưa Vĩnh Viễn).',
  },
  {
    item_id: 'chan_than_binh_manh',
    name: 'Mảnh Chân Thần Binh Tinh',
    category: 'consumable',
    price_tt: 14,
    weekly_limit: 5,
    lifetime_limit: null,
    icon: em('chan_than_binh_manh', em('chaos_essence_shard')),
    description: ALL_CONSUMABLE_BY_ID.chan_than_binh_manh?.description || '3 mảnh + 1 Vũ Khí Thần Thoại thường + 8.000 LT chế thành 1 Chân Thần Binh Tinh.',
  },
  {
    item_id: 'mythic_selector_card',
    name: 'Thẻ Chọn Thần Thoại',
    category: 'consumable',
    price_tt: 55,
    weekly_limit: 1,
    lifetime_limit: null,
    icon: em('mythic_selector_card'),
    description: ALL_CONSUMABLE_BY_ID.mythic_selector_card?.description || 'Chọn 1/7 nhóm nhận Thần Thoại chưa sở hữu (có 1.2% cơ hội ra Độc Nhất!).',
  },
  {
    item_id: 'enchant_stone_absolute',
    name: 'Thiên Đạo Tuyệt Ấn Thạch',
    category: 'consumable',
    price_tt: 40,
    weekly_limit: 1,
    lifetime_limit: null,
    icon: em('enchant_stone_absolute'),
    description: 'Đảm bảo Khắc Ấn thành công 100% ở mọi bậc D→S.',
  },
  {
    item_id: 'frame_v17_06_crimson_raven',
    name: `Viền: ${AVATAR_FRAME_BY_ID.frame_v17_06_crimson_raven?.name || 'Huyết Nha Thâm Uyên'}`,
    category: 'frame',
    price_tt: 25,
    weekly_limit: null,
    lifetime_limit: 1,
    icon: em('su_tier_toithuong'),
    description: 'Khung kỷ niệm Cánh Quạ Đỏ Huyết Cầu cao quý (Mua 1 lần sở hữu vĩnh viễn).',
  },
  {
    item_id: 'abs_enchant_charm',
    name: 'Bùa Đá Tuyệt Ấn',
    category: 'consumable',
    price_tt: 20,
    weekly_limit: 2,
    lifetime_limit: null,
    icon: em('abs_enchant_charm'),
    description: ALL_CONSUMABLE_BY_ID.abs_enchant_charm?.description || 'Tăng tỷ lệ rơi Đá Tuyệt Ấn /explorer từ 5% -> 25% cho 5 chuyến.',
  },
  {
    item_id: 'chaos_essence_shard',
    name: 'Mảnh Tinh Hoa Hỗn Độn',
    category: 'consumable',
    price_tt: 16,
    weekly_limit: 3,
    lifetime_limit: null,
    icon: em('chaos_essence_shard'),
    description: ALL_CONSUMABLE_BY_ID.chaos_essence_shard?.description || '3 mảnh + 1 Đồ Thần Thoại thường (Pet/Pháp Bảo/Vực/Thức/Cảnh) + 10.000 LT chế thành 1 Hồng Mông Tiến Hóa Tinh.',
  },
  {
    item_id: 'frame_v17_01_moon_fox',
    name: `Viền: ${AVATAR_FRAME_BY_ID.frame_v17_01_moon_fox?.name || 'Cửu Vĩ Nguyệt Hoa'}`,
    category: 'frame',
    price_tt: 20,
    weekly_limit: null,
    lifetime_limit: 1,
    icon: em('su_realm_star'),
    description: AVATAR_FRAME_BY_ID.frame_v17_01_moon_fox?.description || 'Khung Cửu Vĩ Nguyệt Hoa (Shop Đặc Biệt).',
  },
  {
    item_id: 'frame_v17_02_azure_dragon',
    name: `Viền: ${AVATAR_FRAME_BY_ID.frame_v17_02_azure_dragon?.name || 'Long Vân Thanh Sơn'}`,
    category: 'frame',
    price_tt: 18,
    weekly_limit: null,
    lifetime_limit: 1,
    icon: em('su_realm_star'),
    description: AVATAR_FRAME_BY_ID.frame_v17_02_azure_dragon?.description || 'Khung Long Vân Thanh Sơn (Shop Đặc Biệt).',
  },
  {
    item_id: 'frame_v17_04_lotus_feather',
    name: `Viền: ${AVATAR_FRAME_BY_ID.frame_v17_04_lotus_feather?.name || 'Liên Hoa Vũ Dực'}`,
    category: 'frame',
    price_tt: 14,
    weekly_limit: null,
    lifetime_limit: 1,
    icon: em('su_realm_star'),
    description: AVATAR_FRAME_BY_ID.frame_v17_04_lotus_feather?.description || 'Khung Liên Hoa Vũ Dực (Shop Đặc Biệt).',
  },
  {
    item_id: 'frame_v17_09_sapphire_butterfly',
    name: `Viền: ${AVATAR_FRAME_BY_ID.frame_v17_09_sapphire_butterfly?.name || 'Lam Điệp Tinh Lệ'}`,
    category: 'frame',
    price_tt: 10,
    weekly_limit: null,
    lifetime_limit: 1,
    icon: em('su_realm_star'),
    description: AVATAR_FRAME_BY_ID.frame_v17_09_sapphire_butterfly?.description || 'Khung Lam Điệp Tinh Lệ (Shop Đặc Biệt).',
  },
  {
    item_id: 'farm_auto_card',
    name: 'Thẻ Tự Động Chăm Farm 24h',
    category: 'consumable',
    price_tt: 4,
    weekly_limit: 3,
    lifetime_limit: null,
    icon: em('farm_auto_card'),
    description: ALL_CONSUMABLE_BY_ID.farm_auto_card?.description || 'Tự tưới & tự thu hoạch 24 giờ.',
  },
  {
    item_id: 'farm_growth_med',
    name: 'Thuốc Kích Thích Tăng Trưởng',
    category: 'consumable',
    price_tt: 4,
    weekly_limit: 4,
    lifetime_limit: null,
    icon: em('farm_growth_med'),
    description: ALL_CONSUMABLE_BY_ID.farm_growth_med?.description || 'Giảm -25% thời gian chín 1 chu kỳ /farm.',
  },
  {
    item_id: 'farm_yield_starch',
    name: 'Bột Tăng Sản Lượng',
    category: 'consumable',
    price_tt: 4,
    weekly_limit: 4,
    lifetime_limit: null,
    icon: em('farm_yield_starch'),
    description: ALL_CONSUMABLE_BY_ID.farm_yield_starch?.description || 'Tăng +30% LT & Linh Quả lần thu hoạch tới.',
  },
];

export const SPECIAL_SHOP_BY_ID = Object.fromEntries(SPECIAL_SHOP_CATALOG.map((it) => [it.item_id, it]));

async function loadUserRecord(cleanId, options = {}) {
  if (supabase) {
    if (supabase !== _supabase) {
      const { data, error } = await supabase.from('users').select('*').eq('user_id', cleanId).maybeSingle();
      if (error) throw new Error(`loadUserRecord failed: ${error.message}`);
      return data;
    }
    const { user } = await ensureUserInitialized(cleanId, {
      username: pickCleanDisplayValue(options.username, options.fallbackUsername),
      avatarUrl: pickCleanDisplayValue(options.avatarUrl),
    });
    return user;
  }
  let u = memSpecialStore.users.get(cleanId);
  if (!u) {
    u = {
      user_id: cleanId,
      username: options.username || `TuSi_${cleanId.slice(-4)}`,
      linh_thach: 0,
      red_gold_crystals: 0,
      weekly_tt_converted: 0,
      weekly_tt_week_key: null,
    };
    memSpecialStore.users.set(cleanId, u);
  }
  return u;
}

async function loadPurchaseMap(cleanId, weekKey) {
  if (!supabase) {
    return memSpecialStore.purchases.get(cleanId) || {};
  }
  const { data, error } = await supabase
    .from('special_shop_purchases')
    .select('item_id, week_key, quantity')
    .eq('user_id', cleanId);
  if (error) {
    throw new Error(`[SpecialShopService:loadPurchaseMap] ${error.message || JSON.stringify(error)}`);
  }
  const weekly = {};
  const lifetime = {};
  for (const row of data || []) {
    lifetime[row.item_id] = (lifetime[row.item_id] || 0) + Number(row.quantity || 0);
    if (row.week_key === weekKey) {
      weekly[row.item_id] = (weekly[row.item_id] || 0) + Number(row.quantity || 0);
    }
  }
  return { weekly, lifetime };
}

async function loadShopV20State(cleanId) {
  if (!supabase) {
    const pets = memSpecialStore.pets.get(cleanId) || [];
    const pity = memSpecialStore.pityClaims.get(cleanId) || {};
    return {
      hasEvolvedPet: pets.some((p) => Boolean(p?.is_evolved)),
      honNguyenLastBuy: pity.hon_nguyen_shop_last_buy || null,
    };
  }
  const [petsRes, pityRes] = await Promise.all([
    supabase.from('user_pets').select('pet_id').eq('user_id', cleanId).eq('is_evolved', true).limit(1),
    supabase.from('v20_pity_claims').select('hon_nguyen_shop_last_buy').eq('user_id', cleanId).maybeSingle(),
  ]);
  if (petsRes?.error) {
    throw new Error(`[SpecialShopService:loadShopV20State:pets] ${petsRes.error.message || JSON.stringify(petsRes.error)}`);
  }
  if (pityRes?.error) {
    throw new Error(`[SpecialShopService:loadShopV20State:pity] ${pityRes.error.message || JSON.stringify(pityRes.error)}`);
  }
  const evPets = petsRes?.data;
  const pityRow = pityRes?.data;
  return {
    hasEvolvedPet: Boolean(Array.isArray(evPets) && evPets.length > 0),
    honNguyenLastBuy: pityRow?.hon_nguyen_shop_last_buy || null,
  };
}

export async function getSpecialShopCatalog(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };

  const now = options.now instanceof Date ? options.now : new Date();
  const schedule = getSpecialShopScheduleStatus(now);
  const isOpen = options.bypassSchedule === true ? true : schedule.is_open;
  const user = await loadUserRecord(cleanId, options);
  if (!user) return { success: false, status: 500, error: 'USER_INIT_FAILED', message: 'Không thể khởi tạo hồ sơ.' };

  const crystals = Number(user.red_gold_crystals || 0);
  const balance = Number(user.linh_thach || 0);
  const convertedThisWeek = user.weekly_tt_week_key === schedule.week_key ? Number(user.weekly_tt_converted || 0) : 0;

  let weeklyMap = {};
  let lifetimeMap = {};
  let ownedFrames = new Set();
  let selectorQty = 0;

  if (supabase) {
    const [pMap, { data: frames }, { data: selRow }] = await Promise.all([
      loadPurchaseMap(cleanId, schedule.week_key),
      supabase.from('user_frames').select('frame_id').eq('user_id', cleanId),
      supabase.from('user_inventory').select('quantity').eq('user_id', cleanId).eq('item_id', 'mythic_selector_card').maybeSingle(),
    ]);
    weeklyMap = pMap.weekly;
    lifetimeMap = pMap.lifetime;
    ownedFrames = new Set((frames || []).map((f) => f.frame_id));
    selectorQty = Number(selRow?.quantity || 0);
  } else {
    const memPurch = memSpecialStore.purchases.get(cleanId) || {};
    weeklyMap = memPurch[schedule.week_key] || {};
    for (const wk of Object.values(memPurch)) {
      for (const [k, v] of Object.entries(wk)) lifetimeMap[k] = (lifetimeMap[k] || 0) + Number(v || 0);
    }
    ownedFrames = memSpecialStore.ownedFrames.get(cleanId) || new Set();
    selectorQty = Number((memSpecialStore.inventory.get(cleanId) || {}).mythic_selector_card || 0);
  }

  const items = SPECIAL_SHOP_CATALOG.map((it) => {
    const boughtWeek = Number(weeklyMap[it.item_id] || 0);
    const boughtLifetime = Number(lifetimeMap[it.item_id] || 0);
    const frameOwned = it.category === 'frame' && ownedFrames.has(it.item_id);
    const remainingWeek = it.weekly_limit ? Math.max(0, it.weekly_limit - boughtWeek) : null;
    const soldOut = frameOwned || (it.lifetime_limit && boughtLifetime >= it.lifetime_limit) || (it.weekly_limit && remainingWeek <= 0);
    return {
      ...it,
      bought_week: boughtWeek,
      bought_lifetime: boughtLifetime,
      remaining_week: remainingWeek,
      owned: frameOwned,
      sold_out: Boolean(soldOut),
    };
  });

  const ttIcon = em('red_gold_crystal');
  const ltIcon = em('su_linhthach');
  const statusBanner = isOpen
    ? `${em('su_sparkle')} **ĐANG MỞ CỬA** *(Chủ Nhật 08:00–24:00 UTC+7)*`
    : `${uiEm('ui_clock_timer')} **CHƯA TỚI GIỜ MỞ CỬA** — Chỉ mở **Chủ Nhật \`08:00–24:00\` (UTC+7)**!`;

  const econCfg = getRuntimeConfig('economy_misc');
  const exchangeRate = Number(econCfg.specialShopLtPerTt ?? SPECIAL_SHOP_EXCHANGE_RATE);
  const weeklyCap = Number(econCfg.specialShopWeeklyTtCap ?? SPECIAL_SHOP_WEEKLY_TT_CAP);

  const lines = [
    statusBanner,
    `• ${ttIcon} **Xích Kim Tinh Thạch (TT):** **${crystals.toLocaleString('vi-VN')} TT** • ${ltIcon} **Linh Thạch:** **${balance.toLocaleString('vi-VN')} LT**`,
    `• ${uiEm('ui_refresh')} **Quy Đổi Tuần Này:** \`${convertedThisWeek}/${weeklyCap} TT\` *(Tỷ giá: \`${exchangeRate} LT = 1 TT\`, tối thiểu \`${SPECIAL_SHOP_MIN_TT} TT\`, 1 chiều)*`,
    selectorQty > 0 ? `• ${em('mythic_selector_card')} **Bạn đang có \`${selectorQty}\` Thẻ Chọn Thần Thoại chờ mở!**` : '',
    '',
    '**Danh Sách Hàng Đặc Biệt:**',
    ...items.map((it) => {
      const limitTxt = it.category === 'frame'
        ? (it.owned ? '**[ĐÃ SỞ HỮU]**' : '*(Giới hạn: 1 lần)*')
        : it.cooldown_days
          ? `*(CD \`${it.cooldown_days} ngày\` • Yêu cầu \`Lv.${it.min_level || 80}+\` & Pet Chân Thần)*`
          : `*(Còn tuần: \`${it.remaining_week}/${it.weekly_limit}\`)*`;
      return `• ${it.icon} \`${it.item_id}\` — **${it.name}**: **${it.price_tt} TT** ${limitTxt}`;
    }),
  ].filter(Boolean);

  return {
    success: true,
    is_open: isOpen,
    schedule,
    crystals,
    linh_thach: balance,
    converted_this_week: convertedThisWeek,
    weekly_cap: weeklyCap,
    exchange_rate: exchangeRate,
    min_exchange_tt: SPECIAL_SHOP_MIN_TT,
    selector_card_qty: selectorQty,
    items,
    title: `${ttIcon} SHOP ĐẶC BIỆT CHỦ NHẬT (/shop_dacbiet)`,
    description: lines.join('\n'),
    color: isOpen ? '#f43f5e' : '#64748b',
    footer: '',
  };
}

export async function convertLtToCrystals(userId, rawTtAmount, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };

  const now = options.now instanceof Date ? options.now : new Date();
  const schedule = getSpecialShopScheduleStatus(now);
  if (!options.bypassSchedule && !schedule.is_open) {
    return {
      success: false,
      status: 403,
      error: 'SPECIAL_SHOP_CLOSED',
      message: `${uiEm('ui_clock_timer')} **Shop Đặc Biệt** chỉ mở vào **Chủ Nhật 08:00–24:00 (UTC+7)**! Hiện tại chưa thể quy đổi Xích Kim Tinh Thạch.`,
    };
  }

  const econCfg = getRuntimeConfig('economy_misc');
  const exchangeRate = Number(econCfg.specialShopLtPerTt ?? SPECIAL_SHOP_EXCHANGE_RATE);
  const weeklyCap = Number(econCfg.specialShopWeeklyTtCap ?? SPECIAL_SHOP_WEEKLY_TT_CAP);
  const ttAmount = parsePositiveSafeInt(rawTtAmount, { min: SPECIAL_SHOP_MIN_TT });
  if (ttAmount === null) {
    return {
      success: false,
      status: 400,
      error: 'BELOW_MIN_EXCHANGE',
      message: `Mỗi lần quy đổi cần số nguyên dương tối thiểu **${SPECIAL_SHOP_MIN_TT} TT** (**${(SPECIAL_SHOP_MIN_TT * exchangeRate).toLocaleString('vi-VN')} LT**).`,
    };
  }

  return withSpecialShopLock(cleanId, async () => {
    const user = await loadUserRecord(cleanId, options);
    const convertedThisWeek = user.weekly_tt_week_key === schedule.week_key ? Number(user.weekly_tt_converted || 0) : 0;
    if (convertedThisWeek + ttAmount > weeklyCap) {
      return {
        success: false,
        status: 400,
        error: 'WEEKLY_EXCHANGE_CAP_EXCEEDED',
        message: `Vượt quá giới hạn quy đổi tuần! Bạn đã đổi **${convertedThisWeek}/${weeklyCap} TT** tuần này *(tối đa còn **${Math.max(0, weeklyCap - convertedThisWeek)} TT**)*!`,
      };
    }

    const ltCost = ttAmount * exchangeRate;
    const bal = Number(user.linh_thach || 0);
    if (bal < ltCost) {
      return {
        success: false,
        status: 400,
        error: 'INSUFFICIENT_FUNDS',
        message: `Cần **${ltCost.toLocaleString('vi-VN')}** ${em('su_linhthach')} **LT** để đổi **${ttAmount} TT** *(Hiện có: ${bal.toLocaleString('vi-VN')} LT)*!`,
      };
    }

    let nextBal = bal - ltCost;
    let nextCrystals = Number(user.red_gold_crystals || 0) + ttAmount;
    const nextConverted = convertedThisWeek + ttAmount;
    const nowIso = now.toISOString();

    if (supabase) {
      const ltRes = await adjustUserLinhThachAtomic(cleanId, -ltCost, { client: supabase });
      if (!ltRes.ok) {
        if (ltRes.error === 'INSUFFICIENT_LT') {
          const actualBal = Number(ltRes.newBalance ?? bal);
          return {
            success: false,
            status: 400,
            error: 'INSUFFICIENT_FUNDS',
            message: `Cần **${ltCost.toLocaleString('vi-VN')}** ${em('su_linhthach')} **LT** để đổi **${ttAmount} TT** *(Hiện có: ${actualBal.toLocaleString('vi-VN')} LT)*!`,
          };
        }
        throw new Error(`Convert TT LT deduction failed: ${ltRes.error}`);
      }
      if (ltRes.newBalance !== null) nextBal = Number(ltRes.newBalance);

      const ttRes = await adjustUserRedGoldCrystalsAtomic(cleanId, ttAmount, { client: supabase });
      if (!ttRes.ok) {
        await adjustUserLinhThachAtomic(cleanId, ltCost, { client: supabase }).catch(() => {});
        throw new Error(`Convert TT crystal credit failed: ${ttRes.error}`);
      }
      if (ttRes.newBalance !== null) nextCrystals = Number(ttRes.newBalance);

      const { error } = await supabase
        .from('users')
        .update({
          weekly_tt_converted: nextConverted,
          weekly_tt_week_key: schedule.week_key,
          updated_at: nowIso,
        })
        .eq('user_id', cleanId);
      if (error) {
        await adjustUserRedGoldCrystalsAtomic(cleanId, -ttAmount, { client: supabase }).catch(() => {});
        await adjustUserLinhThachAtomic(cleanId, ltCost, { client: supabase }).catch(() => {});
        throw new Error(`Convert TT update failed: ${error.message}`);
      }
    } else {
      user.linh_thach = nextBal;
      user.red_gold_crystals = nextCrystals;
      user.weekly_tt_converted = nextConverted;
      user.weekly_tt_week_key = schedule.week_key;
    }

    return {
      success: true,
      tt_gained: ttAmount,
      lt_spent: ltCost,
      red_gold_crystals: nextCrystals,
      linh_thach: nextBal,
      converted_this_week: nextConverted,
      weekly_cap: weeklyCap,
      message: `${em('red_gold_crystal')} Quy đổi thành công **+${ttAmount} TT** *(trừ **-${ltCost.toLocaleString('vi-VN')} LT**)*!\n• Số dư: **${nextCrystals.toLocaleString('vi-VN')} TT** • **${nextBal.toLocaleString('vi-VN')} LT** • Hạn mức tuần: \`${nextConverted}/${weeklyCap} TT\``,
    };
  });
}

export async function buySpecialShopItem(userId, rawItemId, rawQty = 1, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };

  const now = options.now instanceof Date ? options.now : new Date();
  const schedule = getSpecialShopScheduleStatus(now);
  if (!options.bypassSchedule && !schedule.is_open) {
    return {
      success: false,
      status: 403,
      error: 'SPECIAL_SHOP_CLOSED',
      message: `${uiEm('ui_clock_timer')} **Shop Đặc Biệt** chỉ mở vào **Chủ Nhật 08:00–24:00 (UTC+7)**!`,
    };
  }

  const itemId = typeof rawItemId === 'string' || typeof rawItemId === 'number' ? String(rawItemId).trim().toLowerCase() : '';
  const item = SPECIAL_SHOP_BY_ID[itemId];
  if (!item) {
    const safeRawLabel = typeof rawItemId === 'string' || typeof rawItemId === 'number' ? String(rawItemId) : typeof rawItemId;
    return { success: false, status: 404, error: 'ITEM_NOT_FOUND', message: `Không tìm thấy mặt hàng \`${safeRawLabel}\` trong Shop Đặc Biệt.` };
  }

  const isBlankBuyQty = rawQty === undefined || (typeof rawQty === 'string' && rawQty.trim() === '');
  const qty = isBlankBuyQty ? 1 : parsePositiveSafeInt(rawQty, { min: 1, max: 100 });
  if (qty === null) {
    return { success: false, status: 400, error: 'INVALID_QTY', message: 'Số lượng mua phải là số nguyên dương hợp lệ!' };
  }

  return withSpecialShopLock(cleanId, async () => {
    const user = await loadUserRecord(cleanId, options);
    const nowIso = now.toISOString();

    let boughtWeek = 0;
    let boughtLifetime = 0;
    let frameAlreadyOwned = false;

    if (supabase) {
      const pMap = await loadPurchaseMap(cleanId, schedule.week_key);
      boughtWeek = Number(pMap.weekly[itemId] || 0);
      boughtLifetime = Number(pMap.lifetime[itemId] || 0);
      if (item.category === 'frame') {
        const { data: fRow, error: frameReadErr } = await supabase
          .from('user_frames')
          .select('frame_id')
          .eq('user_id', cleanId)
          .eq('frame_id', itemId)
          .maybeSingle();
        if (frameReadErr) {
          throw new Error(`[SpecialShopService:buySpecialShopItem:readFrame] ${frameReadErr.message || JSON.stringify(frameReadErr)}`);
        }
        frameAlreadyOwned = Boolean(fRow);
      }
    } else {
      const memPurch = memSpecialStore.purchases.get(cleanId) || {};
      boughtWeek = Number((memPurch[schedule.week_key] || {})[itemId] || 0);
      for (const wk of Object.values(memPurch)) boughtLifetime += Number(wk[itemId] || 0);
      frameAlreadyOwned = (memSpecialStore.ownedFrames.get(cleanId) || new Set()).has(itemId);
    }

    if (item.category === 'frame' && (frameAlreadyOwned || (item.lifetime_limit && boughtLifetime + qty > item.lifetime_limit))) {
      return {
        success: false,
        status: 409,
        error: 'FRAME_ALREADY_OWNED',
        message: `${item.icon} Bạn đã sở hữu vĩnh viễn **${item.name}** rồi!`,
      };
    }

    if (item.weekly_limit && boughtWeek + qty > item.weekly_limit) {
      return {
        success: false,
        status: 400,
        error: 'WEEKLY_LIMIT_REACHED',
        message: `${item.icon} **${item.name}** chỉ được mua tối đa **${item.weekly_limit} lần/tuần** *(đã mua: \`${boughtWeek}/${item.weekly_limit}\`)*!`,
      };
    }

    if (itemId === 'supreme_role_box_30d') {
      const supremeIds = CHITON_ROLES.map((r) => String(r.role_id));
      let permSupremeIds = new Set();
      if (supabase) {
        const { data: userRoleRows, error: roleErr } = await supabase
          .from('user_roles')
          .select('role_id, is_permanent')
          .eq('user_id', cleanId)
          .in('role_id', supremeIds);
        if (roleErr) {
          throw new Error(`[SpecialShopService:buySpecialShopItem:readRoles] ${roleErr.message || JSON.stringify(roleErr)}`);
        }
        permSupremeIds = new Set(
          (userRoleRows || [])
            .filter((r) => Boolean(r.is_permanent))
            .map((r) => String(r.role_id)),
        );
      } else {
        const memRoles = memSpecialStore.roles.get(cleanId) || [];
        permSupremeIds = new Set(
          memRoles
            .filter((r) => Boolean(r.is_permanent) && supremeIds.includes(String(r.role_id)))
            .map((r) => String(r.role_id)),
        );
      }
      if (supremeIds.length > 0 && supremeIds.every((id) => permSupremeIds.has(id))) {
        return {
          success: false,
          status: 400,
          error: 'ALL_SUPREME_ROLES_PERMANENT',
          message: `${item.icon} Đạo hữu đã sở hữu **Vĩnh Viễn cả ${supremeIds.length}/${supremeIds.length} Role Chí Tôn** rồi! Hệ thống đã chặn giao dịch (**0 TT bị trừ**) để tránh lãng phí Xích Kim Tinh Thạch.`,
        };
      }
    }

    if (item.min_level && Number(user.level || 1) < item.min_level) {
      return {
        success: false,
        status: 400,
        error: 'MIN_LEVEL_REQUIRED',
        message: `${item.icon} Cần đạt tối thiểu **Lv.${item.min_level}** mới có thể mua **${item.name}** *(Hiện tại: **Lv.${Number(user.level || 1)}**)*!`,
      };
    }

    if (item.require_evolved_pet || item.cooldown_days) {
      const v20State = await loadShopV20State(cleanId);
      if (item.require_evolved_pet && !v20State.hasEvolvedPet) {
        return {
          success: false,
          status: 400,
          error: 'REQUIRE_EVOLVED_PET',
          message: `${item.icon} Cần sở hữu ít nhất **1 Linh Thú đã Tiến Hóa Chân Thần** mới có thể mua **${item.name}**!`,
        };
      }
      if (item.cooldown_days) {
        if (qty > 1) {
          return {
            success: false,
            status: 400,
            error: 'COOLDOWN_SINGLE_QTY',
            message: `${item.icon} **${item.name}** chỉ được mua tối đa **1 viên** mỗi chu kỳ **${item.cooldown_days} ngày**!`,
          };
        }
        if (v20State.honNguyenLastBuy) {
          const lastMs = new Date(v20State.honNguyenLastBuy).getTime();
          const cdMs = item.cooldown_days * 24 * 3600 * 1000;
          const remMs = (lastMs + cdMs) - now.getTime();
          if (Number.isFinite(lastMs) && remMs > 0) {
            const remDays = Math.ceil(remMs / (24 * 3600 * 1000));
            return {
              success: false,
              status: 400,
              error: 'COOLDOWN_ACTIVE',
              retry_after_days: remDays,
              message: `${item.icon} **${item.name}** đang hồi chiêu **${item.cooldown_days} ngày** *(còn khoảng **${remDays} ngày**)*!`,
            };
          }
        }
      }
    }

    const totalCostTt = item.price_tt * qty;
    const crystals = Number(user.red_gold_crystals || 0);
    if (crystals < totalCostTt) {
      return {
        success: false,
        status: 400,
        error: 'INSUFFICIENT_CRYSTALS',
        message: `Cần **${totalCostTt} TT** ${em('red_gold_crystal')} để mua **${qty}× ${item.name}** *(Hiện có: **${crystals} TT** — Hãy quy đổi LT → TT trước!)*`,
      };
    }

    let nextCrystals = crystals - totalCostTt;
    if (supabase) {
      const rollbackCrystals = async () => {
        try {
          await adjustUserRedGoldCrystalsAtomic(cleanId, totalCostTt, { client: supabase });
        } catch {
          // ignore best-effort crystal rollback error
        }
      };
      const rollbackPurchases = async () => {
        try {
          if (boughtWeek > 0) {
            await supabase.from('special_shop_purchases').upsert({
              user_id: cleanId,
              item_id: itemId,
              week_key: schedule.week_key,
              quantity: boughtWeek,
              updated_at: nowIso,
            }, { onConflict: 'user_id,item_id,week_key' });
          } else {
            await supabase.from('special_shop_purchases')
              .delete()
              .eq('user_id', cleanId)
              .eq('item_id', itemId)
              .eq('week_key', schedule.week_key);
          }
        } catch {
          // ignore best-effort rollback
        }
      };

      const ttRes = await adjustUserRedGoldCrystalsAtomic(cleanId, -totalCostTt, { client: supabase });
      if (!ttRes.ok) {
        if (ttRes.error === 'INSUFFICIENT_CRYSTALS') {
          const actualCrystals = Number(ttRes.newBalance ?? crystals);
          return {
            success: false,
            status: 400,
            error: 'INSUFFICIENT_CRYSTALS',
            message: `Cần **${totalCostTt} TT** ${em('red_gold_crystal')} để mua **${qty}× ${item.name}** *(Hiện có: **${actualCrystals} TT** — Hãy quy đổi LT → TT trước!)*`,
          };
        }
        throw new Error(`[SpecialShopService:buySpecialShopItem:users] ${ttRes.error || 'UNKNOWN'}`);
      }
      if (ttRes.newBalance !== null) nextCrystals = Number(ttRes.newBalance);

      const { error: pUpErr } = await supabase.from('special_shop_purchases').upsert({
        user_id: cleanId,
        item_id: itemId,
        week_key: schedule.week_key,
        quantity: boughtWeek + qty,
        updated_at: nowIso,
      }, { onConflict: 'user_id,item_id,week_key' });
      if (pUpErr) {
        await rollbackCrystals();
        throw new Error(`[SpecialShopService:buySpecialShopItem:purchases] ${pUpErr.message || JSON.stringify(pUpErr)}`);
      }

      if (item.category === 'frame') {
        const { error: fUpErr } = await supabase.from('user_frames').upsert({
          user_id: cleanId,
          frame_id: itemId,
          purchased_at: nowIso,
        }, { onConflict: 'user_id,frame_id' });
        if (fUpErr) {
          await rollbackPurchases();
          await rollbackCrystals();
          throw new Error(`[SpecialShopService:buySpecialShopItem:frame] ${fUpErr.message || JSON.stringify(fUpErr)}`);
        }
      } else {
        const invRes = await adjustInventoryQtyAtomic(cleanId, itemId, 'consumable', qty, null, { client: supabase });
        if (!invRes.ok) {
          await rollbackPurchases();
          await rollbackCrystals();
          throw new Error(`[SpecialShopService:buySpecialShopItem:invAdjust] ${invRes.error}`);
        }
      }
      if (item.cooldown_days && itemId === 'hon_nguyen_dao_tinh') {
        const { error: hnUpErr } = await supabase
          .from('v20_pity_claims')
          .upsert({ user_id: cleanId, hon_nguyen_shop_last_buy: nowIso, updated_at: nowIso }, { onConflict: 'user_id' });
        if (hnUpErr) {
          if (item.category !== 'frame') {
            await adjustInventoryQtyAtomic(cleanId, itemId, 'consumable', -qty, null, { client: supabase }).catch(() => {});
          }
          await rollbackPurchases();
          await rollbackCrystals();
          throw new Error(`[SpecialShopService:buySpecialShopItem:pity] ${hnUpErr.message || JSON.stringify(hnUpErr)}`);
        }
      }
      invalidateInventoryCache(cleanId);
    } else {
      user.red_gold_crystals = nextCrystals;
      if (!memSpecialStore.purchases.has(cleanId)) memSpecialStore.purchases.set(cleanId, {});
      const uP = memSpecialStore.purchases.get(cleanId);
      if (!uP[schedule.week_key]) uP[schedule.week_key] = {};
      uP[schedule.week_key][itemId] = boughtWeek + qty;
      if (item.cooldown_days && itemId === 'hon_nguyen_dao_tinh') {
        const prev = memSpecialStore.pityClaims.get(cleanId) || {};
        memSpecialStore.pityClaims.set(cleanId, { ...prev, hon_nguyen_shop_last_buy: nowIso });
      }

      if (item.category === 'frame') {
        if (!memSpecialStore.ownedFrames.has(cleanId)) memSpecialStore.ownedFrames.set(cleanId, new Set());
        memSpecialStore.ownedFrames.get(cleanId).add(itemId);
      } else {
        if (!memSpecialStore.inventory.has(cleanId)) memSpecialStore.inventory.set(cleanId, {});
        const inv = memSpecialStore.inventory.get(cleanId);
        inv[itemId] = Number(inv[itemId] || 0) + qty;
      }
    }

    return {
      success: true,
      item_id: itemId,
      quantity: qty,
      cost_tt: totalCostTt,
      red_gold_crystals: nextCrystals,
      bought_week: boughtWeek + qty,
      weekly_limit: item.weekly_limit,
      message: `${item.icon} Mua thành công **${qty}× ${item.name}** với giá **${totalCostTt} TT** ${em('red_gold_crystal')} *(còn **${nextCrystals.toLocaleString('vi-VN')} TT**)*!`,
    };
  });
}

/**
 * Mở Thẻ Chọn Thần Thoại (chọn 1/7 nhóm nhận Thần Thoại, ƯU TIÊN món CHƯA SỞ HỮU trước, có 1.2% cơ hội ra Độc Nhất toàn server).
 * Hỗ trợ mở nhiều thẻ cùng lúc (1..10 thẻ/lượt).
 */
export const MAX_SELECTOR_OPEN_QTY = 10;
export const SELECTOR_UNIQUE_CHANCE = 0.012;

export async function openUniqueSelectorCard(userId, pickCategory = 'pet', qtyOrOptions = 1, maybeOptions = {}) {
  const opts = qtyOrOptions && typeof qtyOrOptions === 'object' ? { ...qtyOrOptions, forceUnique: true } : { ...maybeOptions, forceUnique: true };
  const qty = qtyOrOptions && typeof qtyOrOptions === 'object' ? 1 : qtyOrOptions;
  return openMythicSelectorCard(userId, pickCategory, qty, opts);
}

export async function openMythicSelectorCard(userId, pickCategory = 'pet', qtyOrOptions = 1, maybeOptions = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };

  let rawQty = qtyOrOptions;
  let options = maybeOptions;
  if (qtyOrOptions && typeof qtyOrOptions === 'object') {
    options = qtyOrOptions;
    rawQty = 1;
  }
  const forceUnique = Boolean(options?.forceUnique);
  const selectorItemId = forceUnique ? 'unique_selector_card' : 'mythic_selector_card';
  const selectorName = forceUnique ? 'Thẻ Triệu Hồi Độc Nhất' : 'Thẻ Chọn Thần Thoại';
  const isBlankSelQty = rawQty === undefined || (typeof rawQty === 'string' && rawQty.trim() === '');
  const qty = isBlankSelQty ? 1 : parsePositiveSafeInt(rawQty, { min: 1, max: MAX_SELECTOR_OPEN_QTY });
  if (qty === null) {
    return {
      success: false,
      status: 400,
      error: 'INVALID_QTY',
      message: `Số lượng thẻ muốn mở phải là số nguyên từ **1** đến **${MAX_SELECTOR_OPEN_QTY}** thẻ/lượt!`,
    };
  }

  const catKey = typeof pickCategory === 'string' ? pickCategory.trim().toLowerCase() : '';
  const catMeta = SUPREME_PICK_CATEGORIES.find((c) => c.key === catKey);
  if (!catMeta) {
    const safeCat = typeof pickCategory === 'string' || typeof pickCategory === 'number' ? String(pickCategory) : typeof pickCategory;
    return { success: false, status: 400, error: 'INVALID_CATEGORY', message: `Nhóm '${safeCat}' không hợp lệ.` };
  }
  const rng = typeof options.rng === 'function' ? options.rng : Math.random;
  const nowIso = (options.now instanceof Date ? options.now : new Date()).toISOString();

  return withSpecialShopLock(cleanId, async () => {
    await loadUserRecord(cleanId, options);

    let cardQty = 0;
    if (supabase) {
      const { data: cardRow } = await supabase
        .from('user_inventory')
        .select('quantity')
        .eq('user_id', cleanId)
        .eq('item_id', selectorItemId)
        .maybeSingle();
      cardQty = Number(cardRow?.quantity || 0);
    } else {
      cardQty = Number((memSpecialStore.inventory.get(cleanId) || {})[selectorItemId] || 0);
    }

    if (cardQty <= 0) {
      return {
        success: false,
        status: 400,
        error: 'NO_SELECTOR_CARD',
        message: forceUnique
          ? `Bạn chưa có ${em('unique_selector_card')} **${selectorName}** trong túi! (Vật phẩm đặc quyền từ Admin)`
          : `Bạn chưa có ${em('mythic_selector_card')} **${selectorName}** trong túi! Hãy mua tại \`/shop_dacbiet\` (55 TT).`,
      };
    }

    if (cardQty < qty) {
      return {
        success: false,
        status: 400,
        error: 'INSUFFICIENT_SELECTOR_CARD',
        message: `Bạn chỉ có **${cardQty}** ${em(selectorItemId)} **${selectorName}**, không đủ để mở **${qty}** thẻ! Hãy nhập số từ **1** đến **${Math.min(MAX_SELECTOR_OPEN_QTY, cardQty)}**.`,
      };
    }

    const getEntityId = (x) => x.pet_type || x.item_id || x.domain_id || x.sense_id || x.realm_id;

    let normalPool = [];
    let uniquePool = [];
    if (catKey === 'pet') {
      normalPool = PET_CATALOG.filter((p) => p.rarity_key === 'mythic' && !p.is_unique && !p.is_exclusive_fuyumi);
      uniquePool = PET_CATALOG.filter((p) => p.rarity_key === 'mythic' && p.is_unique && !p.is_exclusive_fuyumi);
    } else if (['weapon', 'gem', 'soul'].includes(catKey)) {
      normalPool = EQUIPMENT_CATALOG.filter((e) => e.item_type === catKey && e.rarity_key === 'mythic' && !e.is_unique && !e.is_exclusive_fuyumi && !e.is_retired_fuyumi_legacy && Number(e.drop_rate ?? 0) > 0);
      uniquePool = EQUIPMENT_CATALOG.filter((e) => e.item_type === catKey && e.rarity_key === 'mythic' && e.is_unique && !e.is_exclusive_fuyumi && !e.is_retired_fuyumi_legacy && Number(e.drop_rate ?? 0) > 0);
    } else if (catKey === 'domain') {
      normalPool = DOMAIN_CATALOG.filter((d) => d.rarity_key === 'mythic' && !d.is_unique && !d.is_exclusive_fuyumi);
      uniquePool = DOMAIN_CATALOG.filter((d) => d.rarity_key === 'mythic' && d.is_unique && !d.is_exclusive_fuyumi);
    } else if (catKey === 'sense') {
      normalPool = DIVINE_SENSE_CATALOG.filter((s) => s.rarity_key === 'mythic' && !s.is_unique && !s.is_exclusive_fuyumi);
      uniquePool = DIVINE_SENSE_CATALOG.filter((s) => s.rarity_key === 'mythic' && s.is_unique && !s.is_exclusive_fuyumi);
    } else if (catKey === 'realm') {
      normalPool = DIVINE_REALM_CATALOG.filter((r) => r.rarity_key === 'mythic' && !r.is_unique && !r.is_exclusive_fuyumi);
      uniquePool = DIVINE_REALM_CATALOG.filter((r) => r.rarity_key === 'mythic' && r.is_unique && !r.is_exclusive_fuyumi);
    }

    if (normalPool.length === 0) {
      return { success: false, status: 500, error: 'EMPTY_POOL', message: 'Không tìm thấy pool Thần Thoại phù hợp.' };
    }

    // Lấy danh sách đã sở hữu của user + Độc Nhất đã bị lấy toàn server
    const ownedSet = new Set();
    const ownedMap = new Map();
    const takenUniqueSet = new Set();
    const uniqueIds = uniquePool.map(getEntityId);

    if (supabase) {
      if (catKey === 'pet') {
        const [{ data }, { data: takenRows }] = await Promise.all([
          supabase.from('user_pets').select('pet_id, pet_type, quantity, enchant_grade').eq('user_id', cleanId),
          uniqueIds.length > 0 ? supabase.from('user_pets').select('pet_type').eq('is_unique', true).in('pet_type', uniqueIds) : Promise.resolve({ data: [] }),
        ]);
        for (const r of (data || [])) {
          ownedSet.add(r.pet_type);
          if (!ownedMap.has(r.pet_type)) ownedMap.set(r.pet_type, r);
        }
        for (const r of (takenRows || [])) takenUniqueSet.add(r.pet_type);
      } else if (['weapon', 'gem', 'soul'].includes(catKey)) {
        const [{ data }, { data: takenRows }] = await Promise.all([
          supabase.from('user_pet_items').select('id, item_id, quantity, enchant_grade').eq('user_id', cleanId),
          uniqueIds.length > 0 ? supabase.from('user_pet_items').select('item_id').eq('is_unique', true).in('item_id', uniqueIds) : Promise.resolve({ data: [] }),
        ]);
        for (const r of (data || [])) {
          ownedSet.add(r.item_id);
          if (!ownedMap.has(r.item_id)) ownedMap.set(r.item_id, r);
        }
        for (const r of (takenRows || [])) takenUniqueSet.add(r.item_id);
      } else {
        const [{ data }, { data: takenRows }] = await Promise.all([
          supabase.from('user_domains').select('id, entity_id, quantity').eq('user_id', cleanId).eq('entity_kind', catKey),
          uniqueIds.length > 0 ? supabase.from('user_domains').select('entity_id').eq('entity_kind', catKey).eq('is_unique', true).in('entity_id', uniqueIds) : Promise.resolve({ data: [] }),
        ]);
        for (const r of (data || [])) {
          ownedSet.add(r.entity_id);
          if (!ownedMap.has(r.entity_id)) ownedMap.set(r.entity_id, r);
        }
        for (const r of (takenRows || [])) takenUniqueSet.add(r.entity_id);
      }
    } else {
      const uniqueIdSet = new Set(uniqueIds);
      if (catKey === 'pet') {
        for (const r of (memSpecialStore.pets.get(cleanId) || [])) {
          ownedSet.add(r.pet_type);
          if (!ownedMap.has(r.pet_type)) ownedMap.set(r.pet_type, r);
        }
        for (const list of memSpecialStore.pets.values()) {
          for (const r of list) {
            if (uniqueIdSet.has(r.pet_type)) takenUniqueSet.add(r.pet_type);
          }
        }
      } else if (['weapon', 'gem', 'soul'].includes(catKey)) {
        for (const r of (memSpecialStore.items.get(cleanId) || [])) {
          ownedSet.add(r.item_id);
          if (!ownedMap.has(r.item_id)) ownedMap.set(r.item_id, r);
        }
        for (const list of memSpecialStore.items.values()) {
          for (const r of list) {
            if (uniqueIdSet.has(r.item_id)) takenUniqueSet.add(r.item_id);
          }
        }
      } else {
        for (const r of (memSpecialStore.domains.get(cleanId) || [])) {
          if (r.entity_kind !== catKey) continue;
          ownedSet.add(r.entity_id);
          if (!ownedMap.has(r.entity_id)) ownedMap.set(r.entity_id, r);
        }
        for (const list of memSpecialStore.domains.values()) {
          for (const r of list) {
            if (r.entity_kind === catKey && uniqueIdSet.has(r.entity_id)) takenUniqueSet.add(r.entity_id);
          }
        }
      }
    }

    const formatMeta = (item) => {
      const id = getEntityId(item);
      if (catKey === 'pet') {
        return {
          label: `${petEmoji(item.pet_type)} **${item.pet_name}**`,
          imageUrl: `${PUBLIC_BASE_URL}/api/wiki/pet/${item.pet_type}.webp`,
        };
      }
      if (['weapon', 'gem', 'soul'].includes(catKey)) {
        return {
          label: `${itemEmoji(item.item_id)} **${item.item_name}**`,
          imageUrl: `${PUBLIC_BASE_URL}/api/wiki/item/${item.item_id}.webp`,
        };
      }
      return {
        label: `${domainEmoji(id, em('su_realm_star'))} **${item.name}**`,
        imageUrl: `${PUBLIC_BASE_URL}/assets/domains/${id}.webp?v=1.5`,
      };
    };

    const batchSummary = new Map();
    let newTotal = 0;
    let dupTotal = 0;
    let uniqueTotal = 0;

    const selectorUniqueChance = Number(getRuntimeConfig('economy_misc').selectorUniqueChance ?? SELECTOR_UNIQUE_CHANCE);
    for (let i = 0; i < qty; i++) {
      const hitUniqueRoll = forceUnique ? true : (rng() < selectorUniqueChance);
      const availUniquePool = uniquePool.filter((x) => !takenUniqueSet.has(getEntityId(x)));
      let picked = null;
      let isUniquePick = false;

      if (forceUnique && availUniquePool.length === 0) {
        return {
          success: false,
          status: 400,
          error: 'NO_AVAILABLE_UNIQUE_IN_GROUP',
          message: `Toàn bộ vật phẩm **Độc Nhất** trong nhóm **${catMeta.label}** đã có chủ! Hãy chọn nhóm khác để không lãng phí ${em('unique_selector_card')} **Thẻ Triệu Hồi Độc Nhất**.`,
        };
      }

      if (hitUniqueRoll && availUniquePool.length > 0) {
        picked = catKey === 'pet'
          ? pickWeightedUniquePet(availUniquePool, rng)
          : availUniquePool[Math.floor(rng() * availUniquePool.length) % availUniquePool.length];
        isUniquePick = true;
        const uidPicked = getEntityId(picked);
        takenUniqueSet.add(uidPicked);
        ownedSet.add(uidPicked);
        uniqueTotal += 1;
        newTotal += 1;
      } else {
        const unownedPool = normalPool.filter((x) => !ownedSet.has(getEntityId(x)));
        const candidatePool = unownedPool.length > 0 ? unownedPool : normalPool;
        picked = candidatePool[Math.floor(rng() * candidatePool.length) % candidatePool.length];
      }

      const pickedId = getEntityId(picked);
      let isNewDraw = isUniquePick;
      if (!isUniquePick) {
        isNewDraw = !ownedSet.has(pickedId);
        ownedSet.add(pickedId);
        if (isNewDraw) newTotal += 1;
        else dupTotal += 1;
      }

      const { label, imageUrl } = formatMeta(picked);
      const grade = (catKey === 'pet' || ['weapon', 'gem', 'soul'].includes(catKey)) ? rollDefaultEnchantGrade(rng) : null;

      const prev = batchSummary.get(pickedId);
      if (prev) {
        prev.count += 1;
        if (isNewDraw) prev.newCount += 1;
        else prev.dupCount += 1;
        if (grade && (!prev.bestGrade || compareEnchantGrades(grade, prev.bestGrade) > 0)) {
          prev.bestGrade = grade;
        }
      } else {
        batchSummary.set(pickedId, {
          picked,
          pickedId,
          pickedName: picked.pet_name || picked.item_name || picked.name,
          label,
          imageUrl,
          isUnique: isUniquePick,
          count: 1,
          newCount: isNewDraw ? 1 : 0,
          dupCount: isNewDraw ? 0 : 1,
          bestGrade: grade,
        });
      }
    }

    const grantedRollbacks = [];
    const entries = Array.from(batchSummary.values());
    const persistNormalFallback = async (entry) => {
      const unownedNormal = normalPool.filter((x) => !ownedSet.has(getEntityId(x)));
      const fbPool = unownedNormal.length > 0 ? unownedNormal : normalPool;
      const fbPicked = fbPool[Math.floor(rng() * fbPool.length) % fbPool.length];
      const fbId = getEntityId(fbPicked);
      const fbWasOwned = ownedSet.has(fbId);
      ownedSet.add(fbId);
      const fbMeta = formatMeta(fbPicked);
      const fbGrade = entry.bestGrade || rollDefaultEnchantGrade(rng);

      if (supabase) {
        if (catKey === 'pet') {
          const { data: exFb, error: readFbErr } = await supabase.from('user_pets').select('pet_id, quantity, enchant_grade').eq('user_id', cleanId).eq('pet_type', fbId).maybeSingle();
          if (readFbErr) throw new Error(`Fallback pet lookup failed: ${readFbErr.message}`);
          if (exFb) {
            const merged = compareEnchantGrades(fbGrade, exFb.enchant_grade) > 0 ? fbGrade : exFb.enchant_grade;
            const { error: upFbErr } = await supabase.from('user_pets').update({ quantity: Number(exFb.quantity || 1) + entry.count, enchant_grade: merged }).eq('pet_id', exFb.pet_id);
            if (upFbErr) throw new Error(`Fallback pet update failed: ${upFbErr.message}`);
            grantedRollbacks.push({ table: 'user_pets', pkCol: 'pet_id', pkVal: exFb.pet_id, prevQty: Number(exFb.quantity || 1), prevGrade: exFb.enchant_grade });
          } else {
            const { error: insFbErr } = await supabase.from('user_pets').insert({
              user_id: cleanId, pet_type: fbPicked.pet_type, pet_name: fbPicked.pet_name, pet_rarity: fbPicked.rarity,
              element: fbPicked.element, level: 1, star: 1, atk: fbPicked.base_atk, def: fbPicked.base_def, spd: fbPicked.base_spd,
              is_active: false, is_unique: false, source: selectorItemId, paid_price: 0,
              hax_skill: fbPicked.hax_skill, hax_description: fbPicked.hax_description, enchant_grade: fbGrade, enchant_pity: 0, quantity: entry.count,
            });
            if (insFbErr) throw new Error(`Fallback pet insert failed: ${insFbErr.message}`);
            grantedRollbacks.push({ table: 'user_pets', match: { user_id: cleanId, pet_type: fbPicked.pet_type, source: selectorItemId } });
          }
        } else if (['weapon', 'gem', 'soul'].includes(catKey)) {
          const { data: exFb, error: readFbErr } = await supabase.from('user_pet_items').select('id, quantity, enchant_grade').eq('user_id', cleanId).eq('item_id', fbId).maybeSingle();
          if (readFbErr) throw new Error(`Fallback item lookup failed: ${readFbErr.message}`);
          if (exFb) {
            const merged = compareEnchantGrades(fbGrade, exFb.enchant_grade) > 0 ? fbGrade : exFb.enchant_grade;
            const { error: upFbErr } = await supabase.from('user_pet_items').update({ quantity: Number(exFb.quantity || 1) + entry.count, enchant_grade: merged }).eq('id', exFb.id);
            if (upFbErr) throw new Error(`Fallback item update failed: ${upFbErr.message}`);
            grantedRollbacks.push({ table: 'user_pet_items', pkCol: 'id', pkVal: exFb.id, prevQty: Number(exFb.quantity || 1), prevGrade: exFb.enchant_grade });
          } else {
            const { error: insFbErr } = await supabase.from('user_pet_items').insert({
              user_id: cleanId, item_id: fbId, equipped_to_pet: null, slot: null, source: selectorItemId,
              paid_price: 0, enchant_grade: fbGrade, enchant_pity: 0, quantity: entry.count, is_unique: false,
            });
            if (insFbErr) throw new Error(`Fallback item insert failed: ${insFbErr.message}`);
            grantedRollbacks.push({ table: 'user_pet_items', match: { user_id: cleanId, item_id: fbId, source: selectorItemId } });
          }
        } else {
          const { data: exFb, error: readFbErr } = await supabase.from('user_domains').select('id, quantity').eq('user_id', cleanId).eq('entity_kind', catKey).eq('entity_id', fbId).maybeSingle();
          if (readFbErr) throw new Error(`Fallback domain lookup failed: ${readFbErr.message}`);
          if (exFb) {
            const { error: upFbErr } = await supabase.from('user_domains').update({ quantity: Number(exFb.quantity || 1) + entry.count, updated_at: nowIso }).eq('id', exFb.id);
            if (upFbErr) throw new Error(`Fallback domain update failed: ${upFbErr.message}`);
            grantedRollbacks.push({ table: 'user_domains', pkCol: 'id', pkVal: exFb.id, prevQty: Number(exFb.quantity || 1) });
          } else {
            const { error: insFbErr } = await supabase.from('user_domains').insert({
              user_id: cleanId, entity_kind: catKey, entity_id: fbId, quantity: entry.count, is_equipped: false, is_unique: false, source: selectorItemId,
            });
            if (insFbErr) throw new Error(`Fallback domain insert failed: ${insFbErr.message}`);
            grantedRollbacks.push({ table: 'user_domains', match: { user_id: cleanId, entity_kind: catKey, entity_id: fbId, source: selectorItemId } });
          }
        }
      }

      entry.picked = fbPicked;
      entry.pickedId = fbId;
      entry.pickedName = fbPicked.pet_name || fbPicked.item_name || fbPicked.name;
      entry.label = fbMeta.label;
      entry.imageUrl = fbMeta.imageUrl;
      entry.isUnique = false;
      entry.newCount = fbWasOwned ? 0 : 1;
      entry.dupCount = fbWasOwned ? entry.count : Math.max(0, entry.count - 1);
      uniqueTotal = Math.max(0, uniqueTotal - 1);
    };

    const insertCandidateRow = async (candidate, candidateId, count, bestGrade, isUnique) => {
      if (catKey === 'pet') {
        const { error: e } = await supabase.from('user_pets').insert({
          user_id: cleanId,
          pet_type: candidate.pet_type,
          pet_name: candidate.pet_name,
          pet_rarity: candidate.rarity,
          element: candidate.element,
          level: 1,
          star: 1,
          atk: candidate.base_atk,
          def: candidate.base_def,
          spd: candidate.base_spd,
          is_active: false,
          is_unique: Boolean(isUnique),
          source: selectorItemId,
          paid_price: 0,
          hax_skill: candidate.hax_skill,
          hax_description: candidate.hax_description,
          enchant_grade: bestGrade,
          enchant_pity: 0,
          quantity: count,
        });
        return e || null;
      }
      if (['weapon', 'gem', 'soul'].includes(catKey)) {
        const { error: e } = await supabase.from('user_pet_items').insert({
          user_id: cleanId,
          item_id: candidate.item_id,
          equipped_to_pet: null,
          slot: null,
          source: selectorItemId,
          paid_price: 0,
          enchant_grade: bestGrade,
          enchant_pity: 0,
          quantity: count,
          is_unique: Boolean(isUnique),
        });
        return e || null;
      }
      const { error: e } = await supabase.from('user_domains').insert({
        user_id: cleanId,
        entity_kind: catKey,
        entity_id: candidateId,
        quantity: count,
        is_equipped: false,
        is_unique: Boolean(isUnique),
        source: selectorItemId,
      });
      return e || null;
    };

    const handleUniqueConflictWithRetries = async (entry) => {
      takenUniqueSet.add(entry.pickedId);
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const remaining = uniquePool.filter((x) => !takenUniqueSet.has(getEntityId(x)));
        if (remaining.length === 0) break;
        const alt = remaining[Math.floor(rng() * remaining.length) % remaining.length];
        const altId = getEntityId(alt);
        takenUniqueSet.add(altId);
        const err = await insertCandidateRow(alt, altId, entry.count, entry.bestGrade, true);
        if (!err) {
          ownedSet.add(altId);
          const altMeta = formatMeta(alt);
          entry.picked = alt;
          entry.pickedId = altId;
          entry.pickedName = alt.pet_name || alt.item_name || alt.name;
          entry.label = altMeta.label;
          entry.imageUrl = altMeta.imageUrl;
          entry.isUnique = true;
          if (catKey === 'pet') {
            grantedRollbacks.push({ table: 'user_pets', match: { user_id: cleanId, pet_type: altId, source: selectorItemId } });
          } else if (['weapon', 'gem', 'soul'].includes(catKey)) {
            grantedRollbacks.push({ table: 'user_pet_items', match: { user_id: cleanId, item_id: altId, source: selectorItemId } });
          } else {
            grantedRollbacks.push({ table: 'user_domains', match: { user_id: cleanId, entity_kind: catKey, entity_id: altId, source: selectorItemId } });
          }
          return { ok: true };
        }
        if (String(err.code) !== '23505') {
          throw new Error(`Selector unique retry insert failed: ${err.message}`);
        }
      }
      if (forceUnique) {
        return { ok: false, exhausted: true };
      }
      await persistNormalFallback(entry);
      return { ok: true };
    };

    const succeededEntries = [];
    let exhaustedUnique = false;

    const executeGrantedRollbacks = async () => {
      for (let rIdx = grantedRollbacks.length - 1; rIdx >= 0; rIdx -= 1) {
        const rb = grantedRollbacks[rIdx];
        try {
          if (typeof rb === 'function') {
            await rb();
          } else if (supabase && rb.pkCol) {
            const restoreFields = rb.prevGrade !== undefined
              ? { quantity: rb.prevQty, enchant_grade: rb.prevGrade }
              : { quantity: rb.prevQty };
            await supabase.from(rb.table).update(restoreFields).eq(rb.pkCol, rb.pkVal);
          } else if (supabase && rb.match) {
            let q = supabase.from(rb.table).delete();
            for (const [k, v] of Object.entries(rb.match)) q = q.eq(k, v);
            await q;
          }
        } catch {
          // ignore best-effort reward rollback
        }
      }
      if (supabase) invalidateInventoryCache(cleanId);
    };

    // Khấu trừ thẻ chọn TRƯỚC khi trao thưởng để chống race/double-open chéo node (hoàn lại nếu lỗi hoặc hết pool)
    let remainingCards = Math.max(0, cardQty - qty);
    if (supabase) {
      let cardDedRes;
      try {
        cardDedRes = await adjustInventoryQtyAtomic(cleanId, selectorItemId, 'consumable', -qty, null, { client: supabase });
      } catch (dedErr) {
        console.error('[SpecialShop] Selector card pre-deduction threw:', dedErr);
        cardDedRes = { ok: false, error: 'SELECTOR_CARD_DEDUCT_FAILED', newQty: cardQty };
      }
      if (!cardDedRes.ok) {
        return {
          success: false,
          status: 409,
          error: cardDedRes.error || 'SELECTOR_CARD_DEDUCT_FAILED',
          card_refunded: true,
          remaining_cards: Number(cardDedRes.newQty ?? cardQty),
          message: `Không thể khấu trừ ${em(selectorItemId)} **${selectorName}** *(có thể thẻ vừa được mở ở phiên khác)*, đã hủy lượt mở thẻ!`,
        };
      }
      remainingCards = Number(cardDedRes.newQty ?? Math.max(0, cardQty - qty));
    } else {
      memSpecialStore.inventory.get(cleanId)[selectorItemId] = remainingCards;
    }

    const refundSelectorCards = async (refundCount) => {
      const safeRefund = Math.max(0, Math.floor(Number(refundCount) || 0));
      if (safeRefund <= 0) return remainingCards;
      if (supabase) {
        try {
          const rfRes = await adjustInventoryQtyAtomic(cleanId, selectorItemId, 'consumable', safeRefund, null, { client: supabase });
          if (rfRes?.ok && rfRes.newQty !== null && rfRes.newQty !== undefined) {
            remainingCards = Number(rfRes.newQty);
          } else {
            remainingCards += safeRefund;
          }
        } catch (rfErr) {
          console.error('[SpecialShop] Selector card refund threw:', rfErr);
        }
        invalidateInventoryCache(cleanId);
      } else {
        const invObj = memSpecialStore.inventory.get(cleanId);
        if (invObj) {
          remainingCards = Number(invObj[selectorItemId] || 0) + safeRefund;
          invObj[selectorItemId] = remainingCards;
        }
      }
      return remainingCards;
    };

    try {
      for (const entry of entries) {
        const { picked, pickedId, count, bestGrade, isUnique } = entry;
        const ex = ownedMap.get(pickedId);
        if (catKey === 'pet') {
          if (supabase) {
            if (ex && !isUnique) {
              const mergedGrade = compareEnchantGrades(bestGrade, ex.enchant_grade) > 0 ? bestGrade : ex.enchant_grade;
              const { error: e } = await supabase
                .from('user_pets')
                .update({ quantity: Number(ex.quantity || 1) + count, enchant_grade: mergedGrade })
                .eq('pet_id', ex.pet_id);
              if (e) throw new Error(`Selector pet update failed: ${e.message}`);
              grantedRollbacks.push({ table: 'user_pets', pkCol: 'pet_id', pkVal: ex.pet_id, prevQty: Number(ex.quantity || 1), prevGrade: ex.enchant_grade });
            } else {
              const e = await insertCandidateRow(picked, pickedId, count, bestGrade, isUnique);
              if (e) {
                if (String(e.code) === '23505' && isUnique) {
                  const retryRes = await handleUniqueConflictWithRetries(entry);
                  if (!retryRes.ok) { exhaustedUnique = true; break; }
                } else {
                  throw new Error(`Selector pet insert failed: ${e.message}`);
                }
              } else {
                grantedRollbacks.push({ table: 'user_pets', match: { user_id: cleanId, pet_type: pickedId, source: selectorItemId } });
              }
            }
          } else {
            if (!memSpecialStore.pets.has(cleanId)) memSpecialStore.pets.set(cleanId, []);
            if (ex && !isUnique) {
              const prevQty = Number(ex.quantity || 1);
              const prevGrade = ex.enchant_grade;
              ex.quantity = prevQty + count;
              if (compareEnchantGrades(bestGrade, ex.enchant_grade) > 0) ex.enchant_grade = bestGrade;
              grantedRollbacks.push(() => { ex.quantity = prevQty; ex.enchant_grade = prevGrade; });
            } else {
              const list = memSpecialStore.pets.get(cleanId);
              const newRow = { pet_type: picked.pet_type, pet_name: picked.pet_name, enchant_grade: bestGrade, is_unique: Boolean(isUnique), quantity: count };
              list.push(newRow);
              grantedRollbacks.push(() => {
                const idx = list.indexOf(newRow);
                if (idx >= 0) list.splice(idx, 1);
              });
            }
          }
        } else if (['weapon', 'gem', 'soul'].includes(catKey)) {
          if (supabase) {
            if (ex && !isUnique) {
              const mergedGrade = compareEnchantGrades(bestGrade, ex.enchant_grade) > 0 ? bestGrade : ex.enchant_grade;
              const { error: e } = await supabase
                .from('user_pet_items')
                .update({ quantity: Number(ex.quantity || 1) + count, enchant_grade: mergedGrade })
                .eq('id', ex.id);
              if (e) throw new Error(`Selector item update failed: ${e.message}`);
              grantedRollbacks.push({ table: 'user_pet_items', pkCol: 'id', pkVal: ex.id, prevQty: Number(ex.quantity || 1), prevGrade: ex.enchant_grade });
            } else {
              const e = await insertCandidateRow(picked, pickedId, count, bestGrade, isUnique);
              if (e) {
                if (String(e.code) === '23505' && isUnique) {
                  const retryRes = await handleUniqueConflictWithRetries(entry);
                  if (!retryRes.ok) { exhaustedUnique = true; break; }
                } else {
                  throw new Error(`Selector item insert failed: ${e.message}`);
                }
              } else {
                grantedRollbacks.push({ table: 'user_pet_items', match: { user_id: cleanId, item_id: pickedId, source: selectorItemId } });
              }
            }
          } else {
            if (!memSpecialStore.items.has(cleanId)) memSpecialStore.items.set(cleanId, []);
            if (ex && !isUnique) {
              const prevQty = Number(ex.quantity || 1);
              const prevGrade = ex.enchant_grade;
              ex.quantity = prevQty + count;
              if (compareEnchantGrades(bestGrade, ex.enchant_grade) > 0) ex.enchant_grade = bestGrade;
              grantedRollbacks.push(() => { ex.quantity = prevQty; ex.enchant_grade = prevGrade; });
            } else {
              const list = memSpecialStore.items.get(cleanId);
              const newRow = { item_id: picked.item_id, enchant_grade: bestGrade, is_unique: Boolean(isUnique), quantity: count };
              list.push(newRow);
              grantedRollbacks.push(() => {
                const idx = list.indexOf(newRow);
                if (idx >= 0) list.splice(idx, 1);
              });
            }
          }
        } else {
          if (supabase) {
            if (ex && !isUnique) {
              const { error: e } = await supabase
                .from('user_domains')
                .update({ quantity: Number(ex.quantity || 1) + count, updated_at: nowIso })
                .eq('id', ex.id);
              if (e) throw new Error(`Selector domain update failed: ${e.message}`);
              grantedRollbacks.push({ table: 'user_domains', pkCol: 'id', pkVal: ex.id, prevQty: Number(ex.quantity || 1) });
            } else {
              const e = await insertCandidateRow(picked, pickedId, count, bestGrade, isUnique);
              if (e) {
                if (String(e.code) === '23505' && isUnique) {
                  const retryRes = await handleUniqueConflictWithRetries(entry);
                  if (!retryRes.ok) { exhaustedUnique = true; break; }
                } else {
                  throw new Error(`Selector domain insert failed: ${e.message}`);
                }
              } else {
                grantedRollbacks.push({ table: 'user_domains', match: { user_id: cleanId, entity_kind: catKey, entity_id: pickedId, source: selectorItemId } });
              }
            }
          } else {
            if (!memSpecialStore.domains.has(cleanId)) memSpecialStore.domains.set(cleanId, []);
            if (ex && !isUnique) {
              const prevQty = Number(ex.quantity || 1);
              ex.quantity = prevQty + count;
              grantedRollbacks.push(() => { ex.quantity = prevQty; });
            } else {
              const list = memSpecialStore.domains.get(cleanId);
              const newRow = { entity_kind: catKey, entity_id: pickedId, is_unique: Boolean(isUnique), quantity: count };
              list.push(newRow);
              grantedRollbacks.push(() => {
                const idx = list.indexOf(newRow);
                if (idx >= 0) list.splice(idx, 1);
              });
            }
          }
        }
        succeededEntries.push(entry);
      }
    } catch (loopErr) {
      console.error('[SpecialShop] Multi-quantity selector batch error, rolling back:', loopErr);
      await executeGrantedRollbacks();
      const restoredCards = await refundSelectorCards(qty);
      return {
        success: false,
        status: 500,
        error: 'SELECTOR_BATCH_FAILED',
        card_refunded: true,
        remaining_cards: restoredCards,
        title: `${uiEm('ui_warn')} MỞ THẺ TẠM GIÁN ĐOẠN`,
        description: `Hệ thống dữ liệu đang đồng bộ tạm thời — đã hủy lượt mở ${em(selectorItemId)} **${selectorName}** và bảo toàn nguyên vẹn **${restoredCards}** thẻ của đạo hữu!`,
        message: `Hệ thống dữ liệu đang đồng bộ tạm thời — đã hủy lượt mở ${em(selectorItemId)} **${selectorName}** và bảo toàn nguyên vẹn **${restoredCards}** thẻ của đạo hữu!`,
      };
    }

    if (exhaustedUnique && succeededEntries.length === 0) {
      await executeGrantedRollbacks();
      const restoredCards = await refundSelectorCards(qty);
      return {
        success: false,
        status: 409,
        error: 'NO_AVAILABLE_UNIQUE_IN_GROUP',
        card_refunded: true,
        remaining_cards: restoredCards,
        message: `Toàn bộ vật phẩm **Độc Nhất** trong nhóm **${catMeta.label}** vừa có người sở hữu trước! ${em('unique_selector_card')} **${selectorName}** đã được **hoàn trả nguyên vẹn** (\`${restoredCards}\` thẻ).`,
      };
    }

    const cardsConsumed = succeededEntries.reduce((sum, e) => sum + Number(e.count || 1), 0);
    const actualNewTotal = succeededEntries.reduce((sum, e) => sum + Number(e.newCount || 0), 0);
    const actualDupTotal = succeededEntries.reduce((sum, e) => sum + Number(e.dupCount || 0), 0);
    const actualUniqueTotal = succeededEntries.reduce((sum, e) => sum + (e.isUnique ? Number(e.count || 1) : 0), 0);
    const refundedCards = Math.max(0, qty - cardsConsumed);
    if (refundedCards > 0) {
      remainingCards = await refundSelectorCards(refundedCards);
    } else if (supabase) {
      invalidateInventoryCache(cleanId);
    }
    const partialRefund = Boolean(exhaustedUnique && refundedCards > 0);
    const partialRefundNote = partialRefund
      ? `\n• ${uiEm('ui_info')} Kho Độc Nhất nhóm **${catMeta.label}** đã hết sau **${cardsConsumed}** lượt — đã **hoàn nguyên vẹn ${refundedCards} thẻ** chưa mở!`
      : '';

    const finalEntries = succeededEntries;
    const first = finalEntries[0];
    const resultsPayload = finalEntries.map((e) => ({
      picked_id: e.pickedId,
      picked_name: e.pickedName,
      is_unique: Boolean(e.isUnique),
      count: e.count,
      new_count: e.newCount,
      dup_count: e.dupCount,
      was_unowned: e.newCount > 0,
      image_url: e.imageUrl,
    }));

    if (cardsConsumed === 1) {
      const wasUnowned = first.newCount > 0;
      const selectorPctLabel = `${Number((selectorUniqueChance * 100).toFixed(2))}%`;
      const titleText = first.isUnique
        ? `${em(selectorItemId)} NỔ HŨ ĐỘC NHẤT TỪ ${selectorName.toUpperCase()}!`
        : `${em(selectorItemId)} MỞ ${selectorName.toUpperCase()} THÀNH CÔNG!`;
      const descText = first.isUnique
        ? `${tierEmoji('mythic')} **CHÚC MỪNG ĐỘC NHẤT (${forceUnique ? '100%' : selectorPctLabel})!** Nhận được ${first.label} *(Thần Thoại Độc Nhất Toàn Server)*!`
        : `${tierEmoji('mythic')} Nhận được ${first.label} *(Thần Thoại • ${wasUnowned ? 'Món Mới Chưa Sở Hữu' : 'Đã full nhóm → cộng dồn'})*!`;
      return {
        success: true,
        category: catKey,
        picked_id: first.pickedId,
        picked_name: first.pickedName,
        is_unique: Boolean(first.isUnique),
        was_unowned: wasUnowned,
        opened_count: 1,
        new_count: actualNewTotal,
        dup_count: actualDupTotal,
        unique_count: actualUniqueTotal,
        partial_refund: partialRefund,
        refunded_cards: refundedCards,
        results: resultsPayload,
        remaining_cards: remainingCards,
        title: titleText,
        description: descText,
        message: `${descText}${partialRefundNote}\n• ${em(selectorItemId)} ${selectorName} còn lại: **${remainingCards}**`,
        image_url: first.imageUrl,
        color: '#f59e0b',
        footer: '',
      };
    }

    const selectorPctLabel = `${Number((selectorUniqueChance * 100).toFixed(2))}%`;
    const itemLines = finalEntries.map((e) => {
      if (e.isUnique) {
        return `• ${em('su_sparkle')} **[ĐỘC NHẤT ${forceUnique ? '100%' : selectorPctLabel}]** ${e.label} *(Độc Nhất Toàn Server)*`;
      }
      const statusTag = e.newCount > 0
        ? (e.dupCount > 0 ? `Mới +${e.dupCount} cộng dồn` : 'Mới')
        : 'Cộng dồn';
      return `• ${e.label}${e.count > 1 ? ` **×${e.count}**` : ''} *(${statusTag})*`;
    });
    const summaryLine = actualUniqueTotal > 0
      ? `• **Tổng Kết:** **${actualUniqueTotal}** Độc Nhất • **${Math.max(0, actualNewTotal - actualUniqueTotal)}** Thần Thoại mới • **${actualDupTotal}** cộng dồn`
      : `• **Tổng Kết:** **${actualNewTotal}** món mới • **${actualDupTotal}** cộng dồn`;
    const batchMessage = [
      `${tierEmoji('mythic')} Đã mở **${cardsConsumed}** ${em(selectorItemId)} **${selectorName}** (${catMeta.label}):`,
      ...itemLines,
      '',
      summaryLine,
      ...(partialRefund ? [`• ${uiEm('ui_info')} Kho Độc Nhất nhóm **${catMeta.label}** đã hết sau **${cardsConsumed}** lượt — đã **hoàn nguyên vẹn ${refundedCards} thẻ** chưa mở!`] : []),
      `• ${em(selectorItemId)} ${selectorName} còn lại: **${remainingCards}**`,
    ].join('\n');

    return {
      success: true,
      category: catKey,
      picked_id: first.pickedId,
      picked_name: first.pickedName,
      is_unique: Boolean(first.isUnique),
      was_unowned: actualNewTotal > 0,
      opened_count: cardsConsumed,
      new_count: actualNewTotal,
      dup_count: actualDupTotal,
      unique_count: actualUniqueTotal,
      partial_refund: partialRefund,
      refunded_cards: refundedCards,
      results: resultsPayload,
      remaining_cards: remainingCards,
      title: `${em(selectorItemId)} MỞ ${cardsConsumed} ${selectorName.toUpperCase()} THÀNH CÔNG!`,
      description: batchMessage,
      message: batchMessage,
      image_url: first.imageUrl,
      color: '#f59e0b',
      footer: '',
    };
  });
}
