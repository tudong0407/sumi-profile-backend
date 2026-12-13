/**
 * src/services/shopService.js
 * Hệ thống Cửa Hàng Tiên Giới (/shop):
 * - 7 Danh Mục: Nhẫn Cưới (4), Linh Thú Phàm/Linh (26), Pháp Bảo Phàm/Linh (44),
 *   Role Quyền Năng Tiện Ích (21 gói x 7d/30d/Vĩnh Viễn), Vật Phẩm Tiêu Hao (20: Vé Gacha, Luck Potion, Thức Ăn Explorer, Thức Ăn Hồ Cá, Thẻ Tẩy Trần Dung Luyện, ...), Background Profile/Rank (20), Viền Avatar (20).
 * - Lưu tạm lựa chọn vào Supabase shop_selections để Button [Mua Ngay] / [Thuê 7/30 Ngày / Vĩnh Viễn]
 *   thực thi chính xác theo {user_id}, kèm per-user async lock chống bấm đúp.
 */

import { supabase as _supabase } from '../config/supabase.js';
let supabase = _supabase;
export function __setSupabaseMockForShop(mockClient) {
  supabase = mockClient === undefined ? _supabase : mockClient;
}
import { withGlobalUserLock, parsePositiveSafeInt } from '../utils/userMutex.js';
import { adjustUserLinhThachAtomic, adjustInventoryQtyAtomic } from '../utils/atomicLedger.js';
import {
  MARRY_RINGS,
  MARRY_RING_BY_ID,
  SHOP_PETS,
  SHOP_EQUIPMENT,
  SHOP_CONSUMABLES,
  SHOP_CONSUMABLE_BY_ID,
  SHOP_POTIONS,
  SHOP_POTION_BY_ID,
  SHOP_ROLE_PACKAGES,
  SHOP_ROLE_BY_ID,
  ROLE_BY_ID,
  MAX_ROLE_ACCUMULATED_DAYS,
  formatRoleBuffDetailedText,
  BACKGROUND_CATALOG,
  BACKGROUND_BY_ID,
  AVATAR_FRAMES,
  AVATAR_FRAME_BY_ID,
  PUBLIC_BASE_URL,
  publicAssetUrl,
  rollDefaultEnchantGrade,
  getCosmeticBuffByRarity,
} from '../data/catalog.js';
import {
  em,
  ringEmoji,
  tierEmoji,
  tierEmojiKey,
  roleTierEmoji,
  petEmoji,
  itemEmoji,
  elementEmoji,
  gradeEmoji,
} from '../config/emojiHelper.js';
import { resolvePublicAssetPath } from '../canvas/drawUtils.js';

function getVnDateKey(date = new Date()) {
  const vnTime = new Date(date.getTime() + 7 * 3600 * 1000);
  return vnTime.toISOString().slice(0, 10);
}
import {
  ROLE_PERKS_MAP,
  sanitizeUserId,
  ensureUserInitialized,
  ensureUserInitializedWithClient,
  pickCleanDisplayValue,
  getMaxRoleSlotsByLevel,
  computeRoleBuffTotals,
  getUserActiveRoleBuffTotals,
  sanitizeRolePerkForDb,
} from './profileService.js';
import { trackQuestActivity } from './questService.js';
import { invalidateInventoryCache } from './inventoryService.js';
import { getOrCreateDailyShopRotation } from './dailyShopService.js';
import { getQuanliWeekKey } from '../data/v20ShopCatalog.js';

function applyShopDiscount(price, discountPct) {
  const p = Number(price || 0);
  const pct = Number(discountPct || 0);
  if (p <= 0 || pct <= 0) return p;
  return Math.max(1, Math.round(p * (1 - pct / 100)));
}

export const SHOP_CATEGORIES = ['rings', 'pets', 'equipment', 'roles', 'consumables', 'potions', 'backgrounds', 'frames'];

const SHOP_PETS_BY_ID = Object.fromEntries(SHOP_PETS.map((p) => [p.pet_type, p]));
const SHOP_EQUIP_BY_ID = Object.fromEntries(SHOP_EQUIPMENT.map((e) => [e.item_id, e]));
const SHOP_NON_POTION_CONSUMABLE_BY_ID = Object.fromEntries(SHOP_CONSUMABLES.map((c) => [c.item_id, c]));

const memSelections = new Map();
const memMessageSelections = new Map();

function sanitizeShopMessageId(rawId) {
  const s = String(rawId || '').trim();
  if (!s || /^\{.+\}$/.test(s) || s.length > 64) return '';
  return s;
}

async function withShopLock(userId, fn) {
  return withGlobalUserLock(userId || 'global', fn);
}

export function resolveShopEntry(category, itemId) {
  const rawCat = String(category || '').trim().toLowerCase();
  const rawId = String(itemId || '').trim();
  if (!rawId) return null;

  const searchOrder = ['rings', 'pets', 'equipment', 'roles', 'potions', 'consumables', 'backgrounds', 'frames'];
  const tryCats = rawCat && SHOP_CATEGORIES.includes(rawCat) ? [rawCat] : searchOrder;
  for (const c of tryCats) {
    if (c === 'rings' && MARRY_RING_BY_ID[rawId]) {
      return { category: 'rings', item_id: rawId, item: MARRY_RING_BY_ID[rawId] };
    }
    if (c === 'pets' && SHOP_PETS_BY_ID[rawId]) {
      return { category: 'pets', item_id: rawId, item: SHOP_PETS_BY_ID[rawId] };
    }
    if (c === 'equipment' && SHOP_EQUIP_BY_ID[rawId]) {
      return { category: 'equipment', item_id: rawId, item: SHOP_EQUIP_BY_ID[rawId] };
    }
    if (c === 'roles' && SHOP_ROLE_BY_ID[rawId]) {
      return { category: 'roles', item_id: rawId, item: SHOP_ROLE_BY_ID[rawId] };
    }
    if (c === 'potions' && SHOP_POTION_BY_ID[rawId]) {
      return { category: 'potions', item_id: rawId, item: SHOP_POTION_BY_ID[rawId] };
    }
    if (c === 'consumables') {
      if (SHOP_NON_POTION_CONSUMABLE_BY_ID[rawId]) {
        return { category: 'consumables', item_id: rawId, item: SHOP_NON_POTION_CONSUMABLE_BY_ID[rawId] };
      }
      if (rawCat === 'consumables' && SHOP_POTION_BY_ID[rawId]) {
        return { category: 'potions', item_id: rawId, item: SHOP_POTION_BY_ID[rawId] };
      }
    }
    if (c === 'backgrounds' && BACKGROUND_BY_ID[rawId] && BACKGROUND_BY_ID[rawId].price > 0) {
      return { category: 'backgrounds', item_id: rawId, item: BACKGROUND_BY_ID[rawId] };
    }
    if (c === 'frames' && AVATAR_FRAME_BY_ID[rawId] && AVATAR_FRAME_BY_ID[rawId].price > 0) {
      return { category: 'frames', item_id: rawId, item: AVATAR_FRAME_BY_ID[rawId] };
    }
  }
  return null;
}

function normalizeEquippedBgId(rawBg) {
  const raw = String(rawBg || '').trim();
  if (!raw) return 'default_background.png';
  if (BACKGROUND_BY_ID[raw]) return raw;
  const matched = BACKGROUND_CATALOG.find((b) => b.file === raw || `assets/${b.file}` === raw);
  return matched?.bg_id || raw;
}

function buildCategorySummary(cat, page = 1, ownershipCtx = {}) {
  const lt = em('su_linhthach');
  const ownedBgSet = ownershipCtx.ownedBgSet || new Set();
  const equippedBgId = ownershipCtx.equippedBgId || '';
  const ownedFrameSet = ownershipCtx.ownedFrameSet || new Set();
  const equippedFrameId = ownershipCtx.equippedFrameId || '';

  if (cat === 'rings') {
    return MARRY_RINGS.map((r) =>
      `• ${ringEmoji(r.item_id)} **${r.name}** *(${r.rarity})* — **${r.price.toLocaleString('vi-VN')}** ${lt} • +${r.exp_bonus_pct}% EXP & +${r.power_bonus_pct}% Chiến Lực`
    ).join('\n');
  }
  if (cat === 'pets') {
    const pageSize = 24;
    const totalPages = Math.max(1, Math.ceil(SHOP_PETS.length / pageSize));
    const safePage = Math.min(Math.max(1, Number(page) || 1), totalPages);
    const slice = SHOP_PETS.slice((safePage - 1) * pageSize, safePage * pageSize);
    const footer = totalPages > 1 ? `\n• *Trang **${safePage}/${totalPages}** (tổng ${SHOP_PETS.length} Linh Thú • tối đa 24 mục/trang)*` : '';
    return slice.map((p) =>
      `• ${petEmoji(p.pet_type)} **${p.pet_name}** *(${p.rarity} • ${p.element})* — **${p.price.toLocaleString('vi-VN')}** ${lt} • \`${p.base_atk}/${p.base_def}/${p.base_spd}\``
    ).join('\n') + footer;
  }
  if (cat === 'equipment') {
    const pageSize = 12;
    const totalPages = Math.max(1, Math.ceil(SHOP_EQUIPMENT.length / pageSize));
    const safePage = Math.min(Math.max(1, Number(page) || 1), totalPages);
    const slice = SHOP_EQUIPMENT.slice((safePage - 1) * pageSize, safePage * pageSize);
    return slice.map((e) =>
      `• ${itemEmoji(e.item_id)} **${e.item_name}** *(${e.rarity} • ${e.item_type})* — **${e.price.toLocaleString('vi-VN')}** ${lt}`
    ).join('\n') + `\n• *Trang **${safePage}/${totalPages}** — tổng cộng ${SHOP_EQUIPMENT.length} Pháp Bảo Phàm & Linh Phẩm*`;
  }
  if (cat === 'roles') {
    return SHOP_ROLE_PACKAGES.map((r) =>
      `• ${roleTierEmoji(r.rarity_key)} **${r.name}** — ${r.perk} • \`7d: ${r.prices['7d']}\` | \`30d: ${r.prices['30d']}\` | \`Vĩnh viễn: ${r.prices.permanent.toLocaleString('vi-VN')}\` ${lt}`
    ).join('\n');
  }
  if (cat === 'consumables' || cat === 'potions') {
    const sourceList = cat === 'potions' ? SHOP_POTIONS : SHOP_CONSUMABLES;
    const lines = sourceList.map((c) => {
      const firstSentence = String(c.effect_desc || c.description || '').split(/(?<=\.)\s+/)[0].trim();
      const shortDesc = firstSentence.length > 120 ? `${firstSentence.slice(0, 117).trimEnd()}...` : firstSentence;
      const limitTag = c.weekly_limit
        ? ` *(Tối đa ${c.weekly_limit}/tuần)*`
        : c.daily_limit
          ? ` *(Tối đa ${c.daily_limit}/ngày)*`
          : '';
      return `• ${c.icon} **${c.name}** (\`${c.item_id}\`) — **${c.price.toLocaleString('vi-VN')}** ${lt}${limitTag}\n  *${shortDesc}*`;
    });
    let out = lines.join('\n');
    if (out.length >= 3900) {
      out = sourceList.map((c) =>
        `• ${c.icon} **${c.name}** (\`${c.item_id}\`) — **${c.price.toLocaleString('vi-VN')}** ${lt}`,
      ).join('\n').slice(0, 3900);
    }
    return out;
  }
  if (cat === 'backgrounds') {
    const bgs = BACKGROUND_CATALOG.filter((b) => b.price > 0);
    const pageSize = 10;
    const totalPages = Math.max(1, Math.ceil(bgs.length / pageSize));
    const safePage = Math.min(Math.max(1, Number(page) || 1), totalPages);
    const slice = bgs.slice((safePage - 1) * pageSize, safePage * pageSize);
    return slice.map((b) => {
      const bBuff = getCosmeticBuffByRarity(b.rarity_key, true);
      const buffTag = ` (+${bBuff.expPct}% EXP/LT)`;
      const statusTag = b.bg_id === equippedBgId
        ? ' • **[Đang trang bị]**'
        : ownedBgSet.has(b.bg_id)
          ? ' • **[Đã sở hữu]**'
          : ` — **${b.price.toLocaleString('vi-VN')}** ${lt}`;
      return `• ${tierEmoji(b.rarity_key)} **${b.name}**${buffTag}${statusTag}`;
    }).join('\n') + `\n\n• *Trang **${safePage}/${totalPages}** — Buff trang bị: Phàm +2% • Linh +4% • Tiên +7% • Thần Thoại +10% EXP & LT (cộng dồn Viền + Nền tới +20%)*`;
  }
  if (cat === 'frames') {
    const frames = AVATAR_FRAMES.filter((f) => f.price > 0);
    const pageSize = 10;
    const totalPages = Math.max(1, Math.ceil(frames.length / pageSize));
    const safePage = Math.min(Math.max(1, Number(page) || 1), totalPages);
    const slice = frames.slice((safePage - 1) * pageSize, safePage * pageSize);
    return slice.map((f) => {
      const fBuff = getCosmeticBuffByRarity(f.rarity_key, true);
      const buffTag = ` (+${fBuff.expPct}% EXP/LT)`;
      const statusTag = f.frame_id === equippedFrameId
        ? ' • **[Đang trang bị]**'
        : ownedFrameSet.has(f.frame_id)
          ? ' • **[Đã sở hữu]**'
          : ` — **${f.price.toLocaleString('vi-VN')}** ${lt}`;
      return `• ${tierEmoji(f.rarity_key)} **${f.name}**${buffTag}${statusTag}`;
    }).join('\n') + `\n\n• *Trang **${safePage}/${totalPages}** — Buff trang bị: Phàm +2% • Linh +4% • Tiên +7% • Thần Thoại +10% EXP & LT (cộng dồn Viền + Nền tới +20%)*`;
  }
  return '';
}

/**
 * Lấy danh mục hàng hóa /shop
 */
export async function getShopCatalog(category = 'all', options = {}) {
  const cat = String(category || 'all').trim().toLowerCase();
  const cleanUserId = sanitizeUserId(options.userId || '');
  let balance = null;
  const ownershipCtx = {
    ownedBgSet: new Set(),
    equippedBgId: '',
    ownedFrameSet: new Set(),
    equippedFrameId: '',
  };

  if (cleanUserId && supabase) {
    const { user } = await ensureUserInitializedWithClient(supabase, cleanUserId, {
      username: pickCleanDisplayValue(options.username, options.fallbackUsername),
      avatarUrl: pickCleanDisplayValue(options.avatarUrl),
    });
    if (user) {
      balance = Number(user.linh_thach || 0);
      ownershipCtx.equippedBgId = normalizeEquippedBgId(user.background_url);
      ownershipCtx.equippedFrameId = String(user.avatar_frame || 'default').trim();
      if (cat === 'backgrounds') {
        const { data: bgRows } = await supabase
          .from('user_inventory')
          .select('item_id')
          .eq('user_id', cleanUserId)
          .gt('quantity', 0);
        for (const r of bgRows || []) {
          if (BACKGROUND_BY_ID[r.item_id]) ownershipCtx.ownedBgSet.add(r.item_id);
        }
        if (ownershipCtx.equippedBgId && ownershipCtx.equippedBgId !== 'default_background.png') {
          ownershipCtx.ownedBgSet.add(ownershipCtx.equippedBgId);
        }
      } else if (cat === 'frames') {
        const [{ data: frRows }, { data: tokRow }] = await Promise.all([
          supabase.from('user_frames').select('frame_id').eq('user_id', cleanUserId),
          supabase.from('user_inventory').select('quantity').eq('user_id', cleanUserId).eq('item_id', 'frame_unlock_token').gt('quantity', 0).maybeSingle(),
        ]);
        for (const r of frRows || []) {
          if (r.frame_id) ownershipCtx.ownedFrameSet.add(r.frame_id);
        }
        if (tokRow) {
          for (const lf of ['frame_royal_legacy', 'jade_lotus', 'amethyst_celestial', 'crimson_phoenix', 'frost_crystal']) {
            ownershipCtx.ownedFrameSet.add(lf);
          }
        }
        if (ownershipCtx.equippedFrameId && AVATAR_FRAME_BY_ID[ownershipCtx.equippedFrameId]) {
          ownershipCtx.ownedFrameSet.add(ownershipCtx.equippedFrameId);
        }
      }
    }
  }

  const paidBgs = BACKGROUND_CATALOG.filter((b) => b.price > 0);
  const paidFrames = AVATAR_FRAMES.filter((f) => f.price > 0);
  const catalogData = {
    rings: MARRY_RINGS,
    pets: SHOP_PETS,
    equipment: SHOP_EQUIPMENT,
    roles: SHOP_ROLE_PACKAGES,
    consumables: SHOP_CONSUMABLES,
    potions: SHOP_POTIONS,
    backgrounds: paidBgs,
    frames: paidFrames,
  };

  if (cat && cat !== 'all' && !SHOP_CATEGORIES.includes(cat)) {
    return { success: false, status: 404, error: 'CATEGORY_NOT_FOUND', message: `Danh mục '${category}' không tồn tại.` };
  }

  const pageSize = cat === 'equipment' ? 12 : (cat === 'backgrounds' || cat === 'frames') ? 10 : 24;
  const fullCatItems = (cat && cat !== 'all') ? (catalogData[cat] || []) : [];
  const totalPages = Math.max(1, Math.ceil(fullCatItems.length / pageSize));
  const safePage = Math.min(Math.max(1, parseInt(options.page || '1', 10) || 1), totalPages);
  const pageItems = fullCatItems.slice((safePage - 1) * pageSize, safePage * pageSize).slice(0, 25);

  const summaryText = cat === 'all' || !cat
    ? [
        `${em('su_linhthach')} **CHÀO MỪNG ĐẾN VỚI TIÊN BẢO CÁC (SHOP SUMI FAMILY)**`,
        balance !== null ? `• Số dư hiện tại: **${balance.toLocaleString('vi-VN')}** ${em('su_linhthach')} **Linh Thạch**` : '',
        '',
        `• **Nhẫn Cưới (4 cấp)**: Kết duyên Tiên Lữ, tăng EXP & Chiến Lực đôi.`,
        `• **Linh Thú (${SHOP_PETS.length} loài)**: Mua thẳng Pet Phàm Phẩm & Linh Phẩm.`,
        `• **Pháp Bảo (${SHOP_EQUIPMENT.length} món)**: Vũ Khí, Bảo Ngọc, Chiến Hồn Phàm & Linh Phẩm.`,
        `• **Role Quyền Năng (${SHOP_ROLE_PACKAGES.length} gói)**: Thuê \`7 Ngày\`, \`30 Ngày\` hoặc mua \`Vĩnh Viễn\`.`,
        `• **Vật Phẩm Tiêu Hao (${SHOP_CONSUMABLES.length} món)**: Vé Gacha, Tinh Thạch Nâng Sao, Đá Khắc Ấn, Thẻ Reset Tháp, Thẻ Đổi Danh Hiệu, **Thẻ Tẩy Trần Dung Luyện**, **3 Thức Ăn Hồ Cá**.`,
        `• **Linh Dược & Đan Lộ (${SHOP_POTIONS.length} món)**: **3 Lọ Khí Vận (Luck Potion)** & **6 Linh Dược Động Phủ Tiên Khí** (\`/dongphu\`).`,
        `• **Background Hồ Sơ (${paidBgs.length} mẫu)**: Đổi ảnh nền thẻ \`/profile\` & \`/rank\`.`,
        `• **Viền Avatar (${paidFrames.length} mẫu)**: Đổi khung viền trên \`/profile\`, \`/rank\`, \`/battle\` & \`/linhmach\`.`,
        `• **Phường Đổ Thạch (40 Nguyên Thạch)**: Mua & cắt Đá Thô săn Linh Thạch / Tối Thượng tại \`/dothach\`.`,
      ].filter((x) => x !== undefined).join('\n')
    : buildCategorySummary(cat, safePage, ownershipCtx);

  return {
    success: true,
    category: cat || 'all',
    balance,
    balance_fmt: balance !== null ? balance.toLocaleString('vi-VN') : '',
    summary_text: summaryText,
    ...(cat && cat !== 'all'
      ? {
          items: fullCatItems,
          page: safePage,
          total_pages: totalPages,
          prev_page: safePage > 1 ? safePage - 1 : totalPages,
          next_page: safePage < totalPages ? safePage + 1 : 1,
          page_items: pageItems,
          dropdown_options: pageItems.slice(0, 25).map((it) => ({
            label: String(it.name || it.item_name || it.pet_name || it.item_id || it.pet_type || '').slice(0, 100),
            value: String(it.item_id || it.pet_type || it.role_id || it.bg_id || it.frame_id || '').slice(0, 100),
            emoji_key: (cat === 'backgrounds' || cat === 'frames') ? tierEmojiKey(it.rarity_key) : undefined,
          })),
        }
      : { categories: catalogData }),
  };
}

/**
 * Xem trước chi tiết 1 vật phẩm trong /shop & lưu lựa chọn vào shop_selections
 */
export async function previewShopItem(userId, category, itemId, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };

  const resolved = resolveShopEntry(category, itemId);
  if (!resolved) {
    return {
      success: false,
      status: 404,
      error: 'SHOP_ITEM_NOT_FOUND',
      message: `Vật phẩm '${itemId}' không được bán trong Cửa Hàng (hoặc là vật phẩm độc quyền Gacha /roll).`,
    };
  }

  let balance = 0;
  let alreadyOwned = false;
  let ownedNote = '';
  let shopDiscountPct = 0;

  let weeklyLimitNote = '';
  if (supabase) {
    const { user } = await ensureUserInitializedWithClient(supabase, cleanId, {
      username: pickCleanDisplayValue(opts.username, opts.fallbackUsername),
      avatarUrl: pickCleanDisplayValue(opts.avatarUrl),
    });
    if (!user) return { success: false, status: 500, error: 'USER_INIT_FAILED', message: 'Không thể khởi tạo hồ sơ.' };
    balance = Number(user.linh_thach || 0);
    const previewNow = opts.now instanceof Date ? opts.now : new Date();
    const roleBuffs = supabase === _supabase
      ? await computeRoleBuffTotals(cleanId, Number(user.level || 1), [], previewNow)
      : await getUserActiveRoleBuffTotals(cleanId, { db: supabase, now: previewNow, userLevel: Number(user.level || 1) });
    shopDiscountPct = Number(roleBuffs?.shopDiscountPct || 0);

    const cleanMsgId = sanitizeShopMessageId(opts.messageId);
    if (cleanMsgId) {
      try {
        await supabase
          .from('shop_message_selections')
          .upsert({
            user_id: cleanId,
            message_id: cleanMsgId,
            category: resolved.category,
            item_id: resolved.item_id,
            created_at: new Date().toISOString(),
          }, { onConflict: 'user_id,message_id' });
      } catch {
        memMessageSelections.set(`${cleanId}:${cleanMsgId}`, { category: resolved.category, item_id: resolved.item_id });
      }
    }

    await supabase
      .from('shop_selections')
      .upsert({
        user_id: cleanId,
        category: resolved.category,
        item_id: resolved.item_id,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'user_id' });

    if (resolved.category === 'pets') {
      const { data: own } = await supabase.from('user_pets').select('pet_id').eq('user_id', cleanId).eq('pet_type', resolved.item_id).maybeSingle();
      if (own) { alreadyOwned = true; ownedNote = '*(Đã sở hữu Linh Thú này)*'; }
    } else if (resolved.category === 'equipment') {
      const { data: own } = await supabase.from('user_pet_items').select('id').eq('user_id', cleanId).eq('item_id', resolved.item_id).maybeSingle();
      if (own) { alreadyOwned = true; ownedNote = '*(Đã sở hữu Pháp Bảo này)*'; }
    } else if (resolved.category === 'backgrounds') {
      const { data: own } = await supabase.from('user_inventory').select('quantity').eq('user_id', cleanId).eq('item_id', resolved.item_id).gt('quantity', 0).maybeSingle();
      const isEquipped = normalizeEquippedBgId(user.background_url) === resolved.item_id;
      if (isEquipped) {
        alreadyOwned = true;
        ownedNote = '*(Đang trang bị)*';
      } else if (own) {
        alreadyOwned = true;
        ownedNote = '*(Đã sở hữu — bấm Mua Ngay để Trang Bị 0 LT hoặc dùng `/equip`)*';
      }
    } else if (resolved.category === 'frames') {
      const [{ data: ownFrame }, { data: legacyTok }] = await Promise.all([
        supabase.from('user_frames').select('frame_id').eq('user_id', cleanId).eq('frame_id', resolved.item_id).maybeSingle(),
        supabase.from('user_inventory').select('quantity').eq('user_id', cleanId).eq('item_id', 'frame_unlock_token').gt('quantity', 0).maybeSingle(),
      ]);
      const LEGACY_GRANTED = new Set(['frame_royal_legacy', 'jade_lotus', 'amethyst_celestial', 'crimson_phoenix', 'frost_crystal']);
      const isEquipped = String(user.avatar_frame || '').trim() === resolved.item_id;
      if (isEquipped) {
        alreadyOwned = true;
        ownedNote = '*(Đang trang bị)*';
      } else if (ownFrame || (legacyTok && LEGACY_GRANTED.has(resolved.item_id))) {
        alreadyOwned = true;
        ownedNote = '*(Đã sở hữu — bấm Mua Ngay để Trang Bị 0 LT hoặc dùng `/equip`)*';
      }
    } else if (resolved.category === 'roles') {
      const { data: own } = await supabase.from('user_roles').select('*').eq('user_id', cleanId).eq('role_id', resolved.item_id).maybeSingle();
      if (own?.is_permanent) {
        alreadyOwned = true;
        ownedNote = '*(Đã sở hữu Vĩnh Viễn)*';
      } else if (own?.expires_at && new Date(own.expires_at) > new Date()) {
        const expDate = new Date(new Date(own.expires_at).getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10);
        ownedNote = `*(Đang có hiệu lực đến ${expDate} — mua thêm để cộng dồn)*`;
      }
    } else {
      const { data: own } = await supabase.from('user_inventory').select('quantity').eq('user_id', cleanId).eq('item_id', resolved.item_id).maybeSingle();
      if (own && own.quantity > 0) {
        ownedNote = `*(Trong túi đang có ×${own.quantity})*`;
      }
      if (resolved.category === 'consumables' && Number(resolved.item?.weekly_limit || 0) > 0) {
        const weekKey = getQuanliWeekKey(opts.now instanceof Date ? opts.now : new Date());
        const { data: wkRow } = await supabase
          .from('shop_weekly_claims')
          .select('purchased_qty')
          .eq('user_id', cleanId)
          .eq('item_id', resolved.item_id)
          .eq('week_key', weekKey)
          .maybeSingle();
        const wkBought = Number(wkRow?.purchased_qty || 0);
        weeklyLimitNote = `\n${em('su_sparkle')} **Giới hạn tuần:** \`${wkBought}/${resolved.item.weekly_limit}\` *(reset Thứ Hai 00:00 UTC+7)*`;
      }
    }
  } else {
    const cleanMsgId = sanitizeShopMessageId(opts.messageId);
    if (cleanMsgId) {
      memMessageSelections.set(`${cleanId}:${cleanMsgId}`, { category: resolved.category, item_id: resolved.item_id });
    }
    memSelections.set(cleanId, { category: resolved.category, item_id: resolved.item_id });
  }

  const lt = em('su_linhthach');
  const it = resolved.item;
  const disc = (base) => applyShopDiscount(base, shopDiscountPct);
  const discTag = shopDiscountPct > 0 ? ` *(Giảm ${shopDiscountPct}% Role)*` : '';
  let title = '';
  let description = '';
  let imageUrl = '';
  let price = 0;
  let color = '#ec4899';

  if (resolved.category === 'rings') {
    price = disc(it.price);
    title = `${ringEmoji(it.item_id)} ${it.name}`;
    imageUrl = publicAssetUrl(resolvePublicAssetPath(`rings/${it.item_id}.png`));
    color = it.rarity_key === 'mythic' ? '#f59e0b' : it.rarity_key === 'epic' ? '#a855f7' : it.rarity_key === 'rare' ? '#3b82f6' : '#94a3b8';
    description = [
      `${tierEmoji(it.rarity_key)} **Phẩm Cấp**: **${it.rarity}** ${ownedNote}`.trim(),
      `${lt} **Giá bán**: **${price.toLocaleString('vi-VN')} Linh Thạch**${discTag} *(Số dư: ${balance.toLocaleString('vi-VN')})*`,
      `${em('su_sparkle')} **Hiệu ứng**: ${it.description}`,
      `${em('su_wiki_scroll')} Dùng cho \`/marry\` hoặc nâng cấp nhẫn đang đeo.`,
    ].join('\n');
  } else if (resolved.category === 'pets') {
    price = disc(it.price);
    title = `${petEmoji(it.pet_type)} ${it.pet_name}`;
    imageUrl = `${PUBLIC_BASE_URL}/api/wiki/pet/${it.pet_type}.webp`;
    color = it.rarity_key === 'rare' ? '#3b82f6' : '#94a3b8';
    description = [
      `${tierEmoji(it.rarity_key)} **${it.rarity}** • ${elementEmoji(it.element)} Hệ **${it.element}** ${ownedNote}`.trim(),
      `${lt} **Giá bán**: **${price.toLocaleString('vi-VN')} Linh Thạch**${discTag} *(Số dư: ${balance.toLocaleString('vi-VN')})*`,
      `${em('su_stats_chart')} **Chỉ số gốc**: \`ATK ${it.base_atk} | DEF ${it.base_def} | SPD ${it.base_spd} | HP ${it.base_hp.toLocaleString('vi-VN')}\``,
      `${em('su_thunder_hax')} **HAX (${it.hax_skill})**: ${it.hax_description}`,
    ].join('\n');
  } else if (resolved.category === 'equipment') {
    price = disc(it.price);
    title = `${itemEmoji(it.item_id)} ${it.item_name}`;
    imageUrl = `${PUBLIC_BASE_URL}/api/wiki/item/${it.item_id}.webp`;
    color = it.rarity_key === 'rare' ? '#3b82f6' : '#94a3b8';
    const statParts = [
      it.bonus_atk ? `ATK+${it.bonus_atk}` : '',
      it.bonus_def ? `DEF+${it.bonus_def}` : '',
      it.bonus_spd ? `SPD${it.bonus_spd > 0 ? '+' : ''}${it.bonus_spd}` : '',
      it.bonus_hp ? `HP+${it.bonus_hp.toLocaleString('vi-VN')}` : '',
      it.bonus_crit ? `CRIT+${it.bonus_crit}%` : '',
    ].filter(Boolean).join(' • ');
    description = [
      `${tierEmoji(it.rarity_key)} **${it.rarity}** • ${elementEmoji(it.element)} Hệ **${it.element}** ${ownedNote}`.trim(),
      `${lt} **Giá bán**: **${price.toLocaleString('vi-VN')} Linh Thạch**${discTag} *(Số dư: ${balance.toLocaleString('vi-VN')})*`,
      `${em('su_stats_chart')} **Chỉ số**: \`${statParts}\``,
      `${em('su_sparkle')} ${it.hax_description}`,
    ].join('\n');
  } else if (resolved.category === 'roles') {
    price = disc(it.prices['7d']);
    const fullRoleMeta = ROLE_BY_ID[it.role_id] || it;
    title = `${roleTierEmoji(it.rarity_key)} ${it.name}`;
    color = '#a855f7';
    description = [
      `${roleTierEmoji(it.rarity_key)} **${it.rarity}** ${ownedNote}`.trim(),
      `• **Quyền Discord:** ${fullRoleMeta.discord_perms || 'Theo cấu hình Role server'}`,
      `• **Buff Tu Tiên:** ${formatRoleBuffDetailedText(it.role_id)}`,
      `• **Hiển thị Profile:** ${it.perk}`,
      `${lt} **Bảng giá gói Role**${discTag} *(Số dư: ${balance.toLocaleString('vi-VN')})*:`,
      `• **7 Ngày**: \`${disc(it.prices['7d']).toLocaleString('vi-VN')}\` Linh Thạch`,
      `• **30 Ngày**: \`${disc(it.prices['30d']).toLocaleString('vi-VN')}\` Linh Thạch`,
      `• **Vĩnh Viễn**: \`${disc(it.prices.permanent).toLocaleString('vi-VN')}\` Linh Thạch`,
      `${em('su_wiki_scroll')} Tự động đeo vào Slot trống & cấp Role trên Discord.`,
    ].join('\n');
  } else if (resolved.category === 'consumables' || resolved.category === 'potions') {
    price = disc(it.price);
    title = `${it.icon} ${it.name}`;
    imageUrl = it.image_file
      ? publicAssetUrl(`${it.image_file}?v=1.6`)
      : it.file
        ? publicAssetUrl(it.file)
        : publicAssetUrl(resolvePublicAssetPath(`shop/${it.item_id}.png`));
    color = resolved.category === 'potions'
      ? (it.rarity_key === 'mythic' ? '#f59e0b' : it.rarity_key === 'epic' ? '#a855f7' : '#38bdf8')
      : '#38bdf8';
    const headerLabel = resolved.category === 'potions'
      ? `${tierEmoji(it.rarity_key || 'rare')} **Linh Dược & Đan Lộ${it.rarity ? ` (${it.rarity})` : ''}**`
      : `${em('pet_star_stone')} **Vật Phẩm Tu Tiên**`;
    const dailyCapNote = (resolved.category === 'potions' && Number(it.daily_limit || 0) > 0)
      ? `\n${em('su_sparkle')} **Giới hạn mua:** Tối đa \`${it.daily_limit}/ngày\` • Trần túi \`${it.max_stack}\` *(reset 00:00 UTC+7)*`
      : '';
    description = [
      `${headerLabel} ${ownedNote}`.trim(),
      `${lt} **Giá bán**: **${price.toLocaleString('vi-VN')} Linh Thạch**${discTag} *(Số dư: ${balance.toLocaleString('vi-VN')})*`,
      `${em('su_sparkle')} ${it.description}${weeklyLimitNote}${dailyCapNote}`,
    ].join('\n');
  } else if (resolved.category === 'backgrounds') {
    const bgBuff = getCosmeticBuffByRarity(it.rarity_key, it.price > 0);
    price = disc(it.price);
    title = `${tierEmoji(it.rarity_key)} ${it.name}`;
    imageUrl = publicAssetUrl(resolvePublicAssetPath(it.file));
    color = it.rarity_key === 'mythic' ? '#f59e0b' : it.rarity_key === 'epic' ? '#a855f7' : '#3b82f6';
    description = [
      `${tierEmoji(it.rarity_key)} Ảnh Nền \`/profile\` & \`/rank\` ${ownedNote}`.trim(),
      `${em('su_level_up')} **Buff khi trang bị**: **+${bgBuff.expPct}% EXP & +${bgBuff.ltPct}% Linh Thạch** *(cộng dồn với Viền Avatar)*`,
      alreadyOwned
        ? `${lt} **Trạng thái**: **Đã sở hữu** *(Bấm **Mua Ngay** để đổi sang mẫu này với giá **0 LT**)*`
        : `${lt} **Giá bán**: **${price.toLocaleString('vi-VN')} Linh Thạch**${discTag} *(Số dư: ${balance.toLocaleString('vi-VN')})*`,
      `${em('su_wiki_scroll')} Hoặc dùng lệnh: \`/equip ma_id:${it.bg_id}\``,
    ].join('\n');
  } else if (resolved.category === 'frames') {
    const frBuff = getCosmeticBuffByRarity(it.rarity_key, it.price > 0);
    price = disc(it.price);
    title = `${tierEmoji(it.rarity_key)} ${it.name}`;
    imageUrl = `${PUBLIC_BASE_URL}/api/shop/frame-preview/${it.frame_id}.png`;
    color = it.rarity_key === 'mythic' ? '#f59e0b' : it.rarity_key === 'epic' ? '#a855f7' : '#3b82f6';
    description = [
      `${tierEmoji(it.rarity_key)} Khung Viền Avatar \`/profile\`, \`/rank\`, \`/battle\`, \`/linhmach\` ${ownedNote}`.trim(),
      `${em('su_level_up')} **Buff khi trang bị**: **+${frBuff.expPct}% EXP & +${frBuff.ltPct}% Linh Thạch** *(cộng dồn với Ảnh Nền)*`,
      alreadyOwned
        ? `${lt} **Trạng thái**: **Đã sở hữu** *(Bấm **Mua Ngay** để đeo viền này với giá **0 LT**)*`
        : `${lt} **Giá bán**: **${price.toLocaleString('vi-VN')} Linh Thạch**${discTag} *(Số dư: ${balance.toLocaleString('vi-VN')})*`,
      `${em('su_sparkle')} ${it.description}`,
      `${em('su_wiki_scroll')} Hoặc dùng lệnh: \`/equip ma_id:${it.frame_id}\``,
    ].join('\n');
  }

  return {
    success: true,
    category: resolved.category,
    item_id: resolved.item_id,
    title,
    description,
    color,
    image_url: imageUrl,
    price: alreadyOwned && (resolved.category === 'backgrounds' || resolved.category === 'frames') ? 0 : price,
    shop_discount_pct: shopDiscountPct,
    balance,
    balance_fmt: balance.toLocaleString('vi-VN'),
    already_owned: alreadyOwned,
    can_afford: alreadyOwned && (resolved.category === 'backgrounds' || resolved.category === 'frames') ? true : balance >= price,
    is_role_package: resolved.category === 'roles',
  };
}

/**
 * Mua vật phẩm trong /shop (nhận itemId trực tiếp hoặc đọc từ shop_selections đã xem trước)
 */
export async function buyShopItem(userId, payload = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  const rawQtyPre = payload.quantity;
  const isBlankPreQty = rawQtyPre === undefined
    || (typeof rawQtyPre === 'string' && (rawQtyPre.trim() === '' || /^\{[^{}"]+\}$/.test(rawQtyPre.trim())));
  if (!isBlankPreQty && parsePositiveSafeInt(rawQtyPre, { min: 1, max: 50 }) === null) {
    return {
      success: false,
      status: 400,
      error: 'INVALID_QUANTITY',
      message: 'Số lượng mua phải là số nguyên dương từ 1 đến 50!',
    };
  }
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Supabase chưa sẵn sàng.' };

  return withShopLock(cleanId, async () => {
    const { user } = await ensureUserInitializedWithClient(supabase, cleanId, {
      username: pickCleanDisplayValue(payload.username, payload.fallbackUsername),
      avatarUrl: pickCleanDisplayValue(payload.avatarUrl),
    });
    if (!user) return { success: false, status: 500, error: 'USER_INIT_FAILED', message: 'Không thể khởi tạo hồ sơ.' };

    let targetCategory = payload.category || '';
    let targetItemId = payload.itemId || '';
    const cleanMsgId = sanitizeShopMessageId(payload.messageId);

    if (!targetItemId && cleanMsgId) {
      const { data: msgSel } = await supabase
        .from('shop_message_selections')
        .select('category, item_id')
        .eq('user_id', cleanId)
        .eq('message_id', cleanMsgId)
        .maybeSingle();
      if (msgSel?.item_id) {
        targetCategory = msgSel.category;
        targetItemId = msgSel.item_id;
      } else if (memMessageSelections.has(`${cleanId}:${cleanMsgId}`)) {
        const ms = memMessageSelections.get(`${cleanId}:${cleanMsgId}`);
        targetCategory = ms.category;
        targetItemId = ms.item_id;
      }
    }

    if (!targetItemId) {
      const { data: sel } = await supabase
        .from('shop_selections')
        .select('category, item_id')
        .eq('user_id', cleanId)
        .maybeSingle();
      if (sel?.item_id) {
        targetCategory = sel.category;
        targetItemId = sel.item_id;
      } else if (memSelections.has(cleanId)) {
        const ms = memSelections.get(cleanId);
        targetCategory = ms.category;
        targetItemId = ms.item_id;
      }
    }

    if (!targetItemId) {
      return {
        success: false,
        status: 400,
        error: 'NO_SELECTION',
        message: 'Bạn chưa chọn vật phẩm nào! Hãy chọn danh mục và món đồ ở menu phía trên trước.',
      };
    }

    const resolved = resolveShopEntry(targetCategory, targetItemId);
    if (!resolved) {
      return {
        success: false,
        status: 404,
        error: 'SHOP_ITEM_NOT_FOUND',
        message: `Vật phẩm '${targetItemId}' không được bán trong Cửa Hàng.`,
      };
    }

    const it = resolved.item;
    const isConsumableOrPotion = resolved.category === 'consumables' || resolved.category === 'potions';
    const isStackable = resolved.category === 'rings' || isConsumableOrPotion;
    const rawQty = payload.quantity;
    const isBlankRawQty = rawQty === undefined
      || (typeof rawQty === 'string' && (rawQty.trim() === '' || /^\{[^{}"]+\}$/.test(rawQty.trim())));
    let quantity = 1;
    if (!isBlankRawQty) {
      const parsedQty = parsePositiveSafeInt(rawQty, { min: 1, max: 50 });
      if (parsedQty === null) {
        return {
          success: false,
          status: 400,
          error: 'INVALID_QUANTITY',
          message: 'Số lượng mua phải là số nguyên dương từ 1 đến 50!',
        };
      }
      quantity = isStackable ? parsedQty : 1;
    }
    const durationRaw = String(payload.duration || '7d').trim().toLowerCase();
    const duration = ['7d', '30d', 'permanent'].includes(durationRaw) ? durationRaw : '7d';

    let totalCost = 0;
    let displayName = '';

    if (resolved.category === 'roles') {
      totalCost = it.prices[duration];
      displayName = `${it.name} (${duration === 'permanent' ? 'Vĩnh Viễn' : duration === '30d' ? '30 Ngày' : '7 Ngày'})`;

      const { data: existingRole, error: exRoleErr } = await supabase
        .from('user_roles')
        .select('*')
        .eq('user_id', cleanId)
        .eq('role_id', it.role_id)
        .maybeSingle();
      if (exRoleErr) {
        console.error('[Shop] user_roles check failed:', exRoleErr);
        throw new Error('Kiểm tra Role trong kho thất bại, vui lòng thử lại sau.');
      }

      if (existingRole?.is_permanent) {
        return { success: false, status: 400, error: 'ALREADY_OWNED', message: `Bạn đã sở hữu Role **${it.name}** Vĩnh Viễn rồi!` };
      }
    } else if (resolved.category === 'pets') {
      totalCost = it.price;
      displayName = it.pet_name;
      const { data: existingPet, error: exPetErr } = await supabase
        .from('user_pets')
        .select('pet_id')
        .eq('user_id', cleanId)
        .eq('pet_type', it.pet_type)
        .maybeSingle();
      if (exPetErr) {
        console.error('[Shop] user_pets check failed:', exPetErr);
        throw new Error('Kiểm tra Linh Thú trong kho thất bại, vui lòng thử lại sau.');
      }
      if (existingPet) {
        return { success: false, status: 400, error: 'ALREADY_OWNED', message: `Bạn đã sở hữu Linh Thú **${it.pet_name}** trong kho rồi!` };
      }
    } else if (resolved.category === 'equipment') {
      totalCost = it.price;
      displayName = it.item_name;
      const { data: existingEq, error: exEqErr } = await supabase
        .from('user_pet_items')
        .select('id')
        .eq('user_id', cleanId)
        .eq('item_id', it.item_id)
        .maybeSingle();
      if (exEqErr) {
        console.error('[Shop] user_pet_items check failed:', exEqErr);
        throw new Error('Kiểm tra Pháp Bảo trong kho thất bại, vui lòng thử lại sau.');
      }
      if (existingEq) {
        return { success: false, status: 400, error: 'ALREADY_OWNED', message: `Bạn đã sở hữu Pháp Bảo **${it.item_name}** rồi!` };
      }
    } else if (resolved.category === 'backgrounds') {
      totalCost = it.price;
      displayName = it.name;
      const { data: existingBg, error: exBgErr } = await supabase
        .from('user_inventory')
        .select('quantity')
        .eq('user_id', cleanId)
        .eq('item_id', it.bg_id)
        .gt('quantity', 0)
        .maybeSingle();
      if (exBgErr) {
        console.error('[Shop] user_inventory bg check failed:', exBgErr);
        throw new Error('Kiểm tra Ảnh Nền trong kho thất bại, vui lòng thử lại sau.');
      }
      if (existingBg || normalizeEquippedBgId(user.background_url) === it.bg_id) {
        const nowIsoEquip = new Date().toISOString();
        const { error: bgEqErr } = await supabase
          .from('users')
          .update({ background_url: it.bg_id, updated_at: nowIsoEquip })
          .eq('user_id', cleanId);
        if (bgEqErr) {
          console.error('[Shop] Equip owned background failed:', bgEqErr);
          throw new Error('Trang bị Ảnh Nền thất bại, vui lòng thử lại sau.');
        }
        const balNow = Number(user.linh_thach || 0);
        return {
          success: true,
          equipped: true,
          already_owned: true,
          category: 'backgrounds',
          item_id: it.bg_id,
          item_name: it.name,
          quantity: 1,
          cost: 0,
          linh_thach: balNow,
          linh_thach_fmt: balNow.toLocaleString('vi-VN'),
          message: `${em('su_sparkle')} Đã trang bị Ảnh Nền **${it.name}** lên \`/profile\` & \`/rank\` *(Miễn phí **0 LT** vì bạn đã sở hữu)*!\n• Số dư hiện tại: **${balNow.toLocaleString('vi-VN')} Linh Thạch**`,
        };
      }
    } else if (resolved.category === 'frames') {
      totalCost = it.price;
      displayName = it.name;
      const [{ data: existingFrame, error: exFrErr }, { data: legacyTok, error: tokErr }] = await Promise.all([
        supabase.from('user_frames').select('frame_id').eq('user_id', cleanId).eq('frame_id', it.frame_id).maybeSingle(),
        supabase.from('user_inventory').select('quantity').eq('user_id', cleanId).eq('item_id', 'frame_unlock_token').gt('quantity', 0).maybeSingle(),
      ]);
      if (exFrErr) {
        console.error('[Shop] user_frames check failed:', exFrErr);
        throw new Error('Kiểm tra Viền Avatar thất bại, vui lòng thử lại sau.');
      }
      if (tokErr) {
        console.error('[Shop] legacy token check failed:', tokErr);
        throw new Error('Kiểm tra Lệnh Bài Viền thất bại, vui lòng thử lại sau.');
      }
      const LEGACY_GRANTED = new Set(['frame_royal_legacy', 'jade_lotus', 'amethyst_celestial', 'crimson_phoenix', 'frost_crystal']);
      if (existingFrame || (legacyTok && LEGACY_GRANTED.has(it.frame_id)) || String(user.avatar_frame || '').trim() === it.frame_id) {
        const nowIsoEquip = new Date().toISOString();
        const [uUpRes, fUpRes] = await Promise.all([
          supabase.from('users').update({ avatar_frame: it.frame_id, updated_at: nowIsoEquip }).eq('user_id', cleanId),
          supabase.from('user_frames').upsert({ user_id: cleanId, frame_id: it.frame_id, purchased_at: nowIsoEquip }, { onConflict: 'user_id,frame_id' }),
        ]);
        if (uUpRes.error) {
          console.error('[Shop] Equip owned frame user update failed:', uUpRes.error);
          throw new Error('Trang bị Viền Avatar thất bại, vui lòng thử lại sau.');
        }
        if (fUpRes.error) {
          console.error('[Shop] Equip owned frame upsert failed:', fUpRes.error);
          throw new Error('Lưu Viền Avatar thất bại, vui lòng thử lại sau.');
        }
        const balNow = Number(user.linh_thach || 0);
        return {
          success: true,
          equipped: true,
          already_owned: true,
          category: 'frames',
          item_id: it.frame_id,
          item_name: it.name,
          quantity: 1,
          cost: 0,
          linh_thach: balNow,
          linh_thach_fmt: balNow.toLocaleString('vi-VN'),
          message: `${em('su_sparkle')} Đã trang bị Viền Avatar **${it.name}** lên \`/profile\`, \`/rank\`, \`/battle\` & \`/linhmach\` *(Miễn phí **0 LT** vì bạn đã sở hữu)*!\n• Số dư hiện tại: **${balNow.toLocaleString('vi-VN')} Linh Thạch**`,
        };
      }
    } else {
      totalCost = it.price * quantity;
      displayName = it.name;
    }

    const now = payload.now instanceof Date ? payload.now : new Date();
    const todayKey = getVnDateKey(now);
    const weekKey = getQuanliWeekKey(now);
    const CONSUMABLE_DAILY_CAPS = {
      tower_reset_card: {
        store: 'quests',
        dateCol: 'tower_reset_buy_date',
        countCol: 'tower_reset_buys_today',
        defaultDaily: 5,
        defaultStack: 15,
      },
      enchant_stone: {
        store: 'quests',
        dateCol: 'enchant_stone_buy_date',
        countCol: 'enchant_stone_buys_today',
        defaultDaily: 5,
        defaultStack: 99,
      },
      food_survival_pill: {
        store: 'daily_purchases',
        slotIndex: 11,
        defaultDaily: 10,
        defaultStack: 99,
      },
      food_yield_tea: {
        store: 'daily_purchases',
        slotIndex: 12,
        defaultDaily: 10,
        defaultStack: 99,
      },
      food_speed_fruit: {
        store: 'daily_purchases',
        slotIndex: 13,
        defaultDaily: 10,
        defaultStack: 99,
      },
      explorer_revive_elixir: {
        store: 'daily_purchases',
        slotIndex: 14,
        defaultDaily: 3,
        defaultStack: 10,
      },
      potion_dp_calm_minor: {
        store: 'daily_purchases',
        slotIndex: 15,
        defaultDaily: 10,
        defaultStack: 50,
      },
      potion_dp_calm_major: {
        store: 'daily_purchases',
        slotIndex: 16,
        defaultDaily: 6,
        defaultStack: 50,
      },
      potion_dp_nirvana: {
        store: 'daily_purchases',
        slotIndex: 17,
        defaultDaily: 3,
        defaultStack: 30,
      },
      potion_dp_slow_aura: {
        store: 'daily_purchases',
        slotIndex: 18,
        defaultDaily: 5,
        defaultStack: 30,
      },
      potion_dp_meridian_shield: {
        store: 'daily_purchases',
        slotIndex: 19,
        defaultDaily: 3,
        defaultStack: 20,
      },
      potion_dp_overdrive: {
        store: 'daily_purchases',
        slotIndex: 20,
        defaultDaily: 4,
        defaultStack: 30,
      },
    };
    const dailyCapCfg = isConsumableOrPotion ? CONSUMABLE_DAILY_CAPS[resolved.item_id] : null;
    const weeklyLimit = (isConsumableOrPotion && Number(it.weekly_limit || 0) > 0)
      ? Number(it.weekly_limit)
      : 0;
    let weeklyBought = 0;
    let cappedBoughtToday = 0;

    if (weeklyLimit > 0) {
      const { data: wkRow, error: wkReadErr } = await supabase
        .from('shop_weekly_claims')
        .select('purchased_qty')
        .eq('user_id', cleanId)
        .eq('item_id', resolved.item_id)
        .eq('week_key', weekKey)
        .maybeSingle();
      if (wkReadErr) {
        console.error('[Shop] weekly cap query failed:', wkReadErr);
        throw new Error('Kiểm tra giới hạn mua tuần thất bại, vui lòng thử lại sau.');
      }
      weeklyBought = Number(wkRow?.purchased_qty || 0);
      if (weeklyBought + quantity > weeklyLimit) {
        return {
          success: false,
          status: 400,
          error: 'WEEKLY_BUY_LIMIT',
          weekly_bought: weeklyBought,
          weekly_limit: weeklyLimit,
          message: `Tuần này chỉ được mua tối đa **${weeklyLimit}** **${it.name}** *(đã mua \`${weeklyBought}/${weeklyLimit}\` — reset Thứ Hai 00:00 UTC+7)*!`,
        };
      }
    }

    if (dailyCapCfg) {
      const dailyLimit = Number(it.daily_limit || dailyCapCfg.defaultDaily);
      const maxStack = Number(it.max_stack || dailyCapCfg.defaultStack);
      let invRes = null;

      if (dailyCapCfg.store === 'quests') {
        const [qRes, iRes] = await Promise.all([
          supabase.from('user_quests').select(`${dailyCapCfg.dateCol}, ${dailyCapCfg.countCol}`).eq('user_id', cleanId).maybeSingle(),
          supabase.from('user_inventory').select('quantity').eq('user_id', cleanId).eq('item_id', resolved.item_id).maybeSingle(),
        ]);
        if (qRes.error) {
          console.error('[Shop] daily cap query failed:', qRes.error);
          throw new Error('Kiểm tra giới hạn mua ngày thất bại, vui lòng thử lại sau.');
        }
        if (iRes.error) {
          console.error('[Shop] inventory cap query failed:', iRes.error);
          throw new Error('Kiểm tra số lượng túi đồ thất bại, vui lòng thử lại sau.');
        }
        const qRow = qRes.data;
        invRes = iRes;
        cappedBoughtToday = qRow?.[dailyCapCfg.dateCol] === todayKey ? Number(qRow?.[dailyCapCfg.countCol] || 0) : 0;
      } else {
        if (supabase === _supabase) {
          await getOrCreateDailyShopRotation(now);
        } else {
          try {
            await supabase.from('daily_shop_rotations').upsert({ date_key: todayKey, slots: [] }, { onConflict: 'date_key' });
          } catch {
            // isolated mock client without daily_shop_rotations
          }
        }
        const [pRes, iRes] = await Promise.all([
          supabase.from('daily_shop_purchases')
            .select('bought_count')
            .eq('date_key', todayKey)
            .eq('user_id', cleanId)
            .eq('slot_index', dailyCapCfg.slotIndex)
            .maybeSingle(),
          supabase.from('user_inventory').select('quantity').eq('user_id', cleanId).eq('item_id', resolved.item_id).maybeSingle(),
        ]);
        if (pRes.error) {
          console.error('[Shop] daily purchase cap query failed:', pRes.error);
          throw new Error('Kiểm tra giới hạn mua ngày thất bại, vui lòng thử lại sau.');
        }
        if (iRes.error) {
          console.error('[Shop] inventory cap query failed:', iRes.error);
          throw new Error('Kiểm tra số lượng túi đồ thất bại, vui lòng thử lại sau.');
        }
        invRes = iRes;
        cappedBoughtToday = Number(pRes.data?.bought_count || 0);
      }

      const ownedQty = Number(invRes?.data?.quantity || 0);

      if (ownedQty + quantity > maxStack) {
        return {
          success: false,
          status: 400,
          error: 'INVENTORY_STACK_LIMIT',
          message: `Bạn chỉ có thể giữ tối đa **${maxStack}** **${it.name}** trong túi đồ (hiện có \`${ownedQty}/${maxStack}\`)!`,
        };
      }
      if (cappedBoughtToday + quantity > dailyLimit) {
        return {
          success: false,
          status: 400,
          error: 'DAILY_BUY_LIMIT',
          message: `Hôm nay chỉ được mua tối đa **${dailyLimit}** **${it.name}** mỗi ngày (đã mua \`${cappedBoughtToday}/${dailyLimit}\` — reset 00:00 UTC+7)!`,
        };
      }
    } else if (isConsumableOrPotion && it.max_stack) {
      const maxStack = Number(it.max_stack);
      const { data: invRow, error: invStackErr } = await supabase
        .from('user_inventory')
        .select('quantity')
        .eq('user_id', cleanId)
        .eq('item_id', resolved.item_id)
        .maybeSingle();
      if (invStackErr) {
        console.error('[Shop] inventory stack query failed:', invStackErr);
        throw new Error('Kiểm tra số lượng túi đồ thất bại, vui lòng thử lại sau.');
      }
      const ownedQty = Number(invRow?.quantity || 0);
      if (ownedQty + quantity > maxStack) {
        return {
          success: false,
          status: 400,
          error: 'INVENTORY_STACK_LIMIT',
          message: `Bạn chỉ có thể giữ tối đa **${maxStack}** **${it.name}** trong túi đồ (hiện có \`${ownedQty}/${maxStack}\`)!`,
        };
      }
    }

    let preloadedUserRoles = null;
    if (resolved.category === 'roles') {
      const { data: roleRowsPre, error: rolesPreErr } = await supabase
        .from('user_roles')
        .select('*')
        .eq('user_id', cleanId);
      if (rolesPreErr) {
        console.error('[Shop] user_roles pre-check read failed:', rolesPreErr);
        throw new Error('Kiểm tra kho Role thất bại, vui lòng thử lại sau.');
      }
      preloadedUserRoles = roleRowsPre || [];
      if (duration !== 'permanent') {
        const existingRole = preloadedUserRoles.find((r) => r.role_id === it.role_id);
        if (existingRole && !existingRole.is_permanent && existingRole.expires_at) {
          const remDays = Math.max(0, (new Date(existingRole.expires_at).getTime() - now.getTime()) / 86_400_000);
          const addDays = duration === '30d' ? 30 : 7;
          if (remDays >= MAX_ROLE_ACCUMULATED_DAYS || remDays + addDays > MAX_ROLE_ACCUMULATED_DAYS) {
            return {
              success: false,
              status: 400,
              error: 'ROLE_ACCUMULATION_CAP_365D',
              remaining_days: Math.ceil(remDays),
              max_days: MAX_ROLE_ACCUMULATED_DAYS,
              message: `Role **${it.name}** hiện còn **${Math.ceil(remDays)} ngày** — mua thêm **+${addDays} ngày** sẽ vượt trần tích lũy tối đa **${MAX_ROLE_ACCUMULATED_DAYS} ngày**! Giao dịch bị chặn và chưa trừ Linh Thạch.`,
            };
          }
        }
      }
    }

    const roleBuffs = supabase === _supabase
      ? await computeRoleBuffTotals(cleanId, Number(user.level || 1), [], now)
      : await getUserActiveRoleBuffTotals(cleanId, { db: supabase, now, userLevel: Number(user.level || 1) });
    const shopDiscountPct = Number(roleBuffs?.shopDiscountPct || 0);
    if (shopDiscountPct > 0) {
      totalCost = applyShopDiscount(totalCost, shopDiscountPct);
    }

    const currentBal = Number(user.linh_thach || 0);
    if (currentBal < totalCost) {
      return {
        success: false,
        status: 400,
        error: 'INSUFFICIENT_LINH_THACH',
        required: totalCost,
        balance: currentBal,
        message: `Không đủ Linh Thạch để mua **${displayName}**! Cần **${totalCost.toLocaleString('vi-VN')}**, hiện có **${currentBal.toLocaleString('vi-VN')}** ${em('su_linhthach')}.`,
      };
    }

    const nowIso = now.toISOString();
    const ltRes = await adjustUserLinhThachAtomic(cleanId, -totalCost, { client: supabase });
    if (!ltRes.ok) {
      if (ltRes.error === 'INSUFFICIENT_LT') {
        const bal = Number(ltRes.newBalance ?? currentBal);
        return {
          success: false,
          status: 400,
          error: 'INSUFFICIENT_LINH_THACH',
          required: totalCost,
          balance: bal,
          message: `Không đủ Linh Thạch để mua **${displayName}**! Cần **${totalCost.toLocaleString('vi-VN')}**, hiện có **${bal.toLocaleString('vi-VN')}** ${em('su_linhthach')}.`,
        };
      }
      console.error('[Shop] Balance deduction failed:', ltRes.error);
      throw new Error('Khấu trừ Linh Thạch thất bại, vui lòng thử lại sau.');
    }
    const nextBalance = Number(ltRes.newBalance ?? (currentBal - totalCost));

    let addRoleId = '';
    let extraNote = '';
    let rolledGrade = null;

    if (resolved.category === 'rings' || isConsumableOrPotion || resolved.category === 'backgrounds') {
      const invCat = resolved.category === 'rings' ? 'ring' : resolved.category === 'backgrounds' ? 'background' : 'consumable';
      const maxStackCap = isConsumableOrPotion
        ? (dailyCapCfg ? Number(it.max_stack || dailyCapCfg.defaultStack) : (it.max_stack ? Number(it.max_stack) : null))
        : null;
      const invRes = await adjustInventoryQtyAtomic(cleanId, resolved.item_id, invCat, quantity, maxStackCap, { client: supabase });
      if (!invRes.ok) {
        await adjustUserLinhThachAtomic(cleanId, totalCost, { client: supabase }).catch(() => {});
        const stackHint = maxStackCap ? ` (tối đa **${maxStackCap}** món trong túi)` : '';
        return {
          success: false,
          status: 400,
          error: 'INVENTORY_STACK_LIMIT',
          message: `Không thể thêm **${it.name}** vào túi đồ${stackHint} — đã hoàn lại Linh Thạch!`,
        };
      }
      const nextQty = invRes.newQty;
      if (dailyCapCfg) {
        const nextBuyCount = cappedBoughtToday + quantity;
        const dailyLimit = Number(it.daily_limit || dailyCapCfg.defaultDaily);
        const maxStack = Number(it.max_stack || dailyCapCfg.defaultStack);
        let capWriteErr = null;
        if (dailyCapCfg.store === 'quests') {
          const { error: qUpErr } = await supabase.from('user_quests').upsert({
            user_id: cleanId,
            [dailyCapCfg.dateCol]: todayKey,
            [dailyCapCfg.countCol]: nextBuyCount,
            updated_at: nowIso,
          }, { onConflict: 'user_id' });
          capWriteErr = qUpErr;
        } else {
          const { error: dpUpErr } = await supabase.from('daily_shop_purchases').upsert({
            date_key: todayKey,
            user_id: cleanId,
            slot_index: dailyCapCfg.slotIndex,
            bought_count: nextBuyCount,
            updated_at: nowIso,
          }, { onConflict: 'date_key,user_id,slot_index' });
          capWriteErr = dpUpErr;
        }
        if (capWriteErr) {
          console.error('[Shop] daily cap update failed:', capWriteErr);
          await adjustInventoryQtyAtomic(cleanId, resolved.item_id, invCat, -quantity, null, { client: supabase }).catch(() => {});
          await adjustUserLinhThachAtomic(cleanId, totalCost, { client: supabase }).catch(() => {});
          throw new Error('Cập nhật giới hạn mua ngày thất bại, đã hoàn lại Linh Thạch.');
        }
        if (resolved.item_id === 'tower_reset_card') {
          extraNote = `\n• Dùng \`/nhiemvu hanh_dong:reset\` để hồi \`5/5\` lượt Tháp! *(Đã mua hôm nay: ${nextBuyCount}/${dailyLimit} • Túi: ${nextQty}/${maxStack})*`;
        } else if (resolved.item_id === 'enchant_stone') {
          extraNote = `\n• Dùng \`/enchant\` để cường hóa Phẩm Chất **D → S** cho Linh Thú & Pháp Bảo! *(Đã mua hôm nay: ${nextBuyCount}/${dailyLimit} • Túi: ${nextQty}/${maxStack})*`;
        } else {
          extraNote = `\n• *(Đã mua hôm nay: ${nextBuyCount}/${dailyLimit} • Túi: ${nextQty}/${maxStack})*`;
        }
      }
      if (weeklyLimit > 0) {
        const nextWeeklyBought = weeklyBought + quantity;
        const { error: wkUpErr } = await supabase.from('shop_weekly_claims').upsert({
          user_id: cleanId,
          item_id: resolved.item_id,
          week_key: weekKey,
          purchased_qty: nextWeeklyBought,
          updated_at: nowIso,
        }, { onConflict: 'user_id,item_id,week_key' });
        if (wkUpErr) {
          if (dailyCapCfg) {
            try {
              if (dailyCapCfg.store === 'quests') {
                await supabase.from('user_quests').upsert({
                  user_id: cleanId,
                  [dailyCapCfg.dateCol]: todayKey,
                  [dailyCapCfg.countCol]: cappedBoughtToday,
                  updated_at: nowIso,
                }, { onConflict: 'user_id' });
              } else {
                await supabase.from('daily_shop_purchases').upsert({
                  date_key: todayKey,
                  user_id: cleanId,
                  slot_index: dailyCapCfg.slotIndex,
                  bought_count: cappedBoughtToday,
                  updated_at: nowIso,
                }, { onConflict: 'date_key,user_id,slot_index' });
              }
            } catch {
              // ignore best-effort cap rollback error
            }
          }
          console.error('[Shop] weekly cap update failed:', wkUpErr);
          await adjustInventoryQtyAtomic(cleanId, resolved.item_id, invCat, -quantity, null, { client: supabase }).catch(() => {});
          await adjustUserLinhThachAtomic(cleanId, totalCost, { client: supabase }).catch(() => {});
          throw new Error('Cập nhật giới hạn mua tuần thất bại, đã hoàn lại Linh Thạch.');
        }
        if (!dailyCapCfg) {
          const stackTag = it.max_stack ? ` • Túi: ${nextQty}/${it.max_stack}` : '';
          if (resolved.item_id === 'unique_forge_reset_card') {
            extraNote = `\n• Dùng \`/use vat_pham:unique_forge_reset_card\` hoặc bấm tại \`/tienhoa\` để xóa ngay hồi chiêu 14 ngày Dung Luyện Độc Nhất!\n• *(Đã mua tuần này: ${nextWeeklyBought}/${weeklyLimit}${stackTag} — reset Thứ Hai 00:00 UTC+7)*`;
          } else {
            extraNote = `\n• *(Đã mua tuần này: ${nextWeeklyBought}/${weeklyLimit}${stackTag} — reset Thứ Hai 00:00 UTC+7)*`;
          }
        }
      } else if (!dailyCapCfg && resolved.category === 'backgrounds') {
        extraNote = `\n• Dùng \`/equip loai:background ma_id:${resolved.item_id}\` để áp dụng ngay lên \`/profile\` & \`/rank\`!`;
      } else if (resolved.category === 'rings') {
        extraNote = `\n• Dùng \`/marry hanh_dong:propose nhan:${resolved.item_id}\` để cầu hôn hoặc \`/marry hanh_dong:upgrade_ring\` để nâng nhẫn!`;
      }
    } else if (resolved.category === 'frames') {
      const { error: frameUpErr } = await supabase.from('user_frames').upsert({
        user_id: cleanId,
        frame_id: resolved.item_id,
        purchased_at: nowIso,
      }, { onConflict: 'user_id,frame_id' });
      if (frameUpErr) {
        console.error('[Shop] user_frames upsert failed:', frameUpErr);
        await adjustUserLinhThachAtomic(cleanId, totalCost, { client: supabase }).catch(() => {});
        throw new Error('Lưu Viền Avatar thất bại, đã hoàn lại Linh Thạch.');
      }
      extraNote = `\n• Dùng \`/equip ma_id:${resolved.item_id}\` để đeo ngay lên \`/profile\`, \`/rank\`, \`/battle\` & \`/linhmach\`!`;
    } else if (resolved.category === 'pets') {
      rolledGrade = rollDefaultEnchantGrade();
      const { error: petInsErr } = await supabase.from('user_pets').insert({
        user_id: cleanId,
        pet_name: it.pet_name,
        pet_type: it.pet_type,
        pet_rarity: it.rarity,
        element: it.element,
        hax_skill: it.hax_skill,
        hax_description: it.hax_description,
        level: 1,
        star: 1,
        atk: it.base_atk,
        def: it.base_def,
        spd: it.base_spd,
        power_score: it.base_power,
        is_active: false,
        source: 'shop',
        paid_price: totalCost,
        enchant_grade: rolledGrade,
        enchant_pity: 0,
      });
      if (petInsErr) {
        console.error('[Shop] user_pets insert failed:', petInsErr);
        await adjustUserLinhThachAtomic(cleanId, totalCost, { client: supabase }).catch(() => {});
        throw new Error('Lưu Linh Thú thất bại, đã hoàn lại Linh Thạch.');
      }
      extraNote = `\n• Phẩm Chất Khắc Ấn: ${gradeEmoji(rolledGrade)} **Hạng ${rolledGrade}**\n• Dùng \`/linhthu hanh_dong:active linh_thu:${it.pet_type}\` để cho Linh Thú xuất trận!`;
    } else if (resolved.category === 'equipment') {
      rolledGrade = rollDefaultEnchantGrade();
      const { error: eqInsErr } = await supabase.from('user_pet_items').insert({
        user_id: cleanId,
        item_id: it.item_id,
        equipped_to_pet: null,
        slot: null,
        source: 'shop',
        paid_price: totalCost,
        enchant_grade: rolledGrade,
        enchant_pity: 0,
      });
      if (eqInsErr) {
        console.error('[Shop] user_pet_items insert failed:', eqInsErr);
        await adjustUserLinhThachAtomic(cleanId, totalCost, { client: supabase }).catch(() => {});
        throw new Error('Lưu Pháp Bảo thất bại, đã hoàn lại Linh Thạch.');
      }
      extraNote = `\n• Phẩm Chất Khắc Ấn: ${gradeEmoji(rolledGrade)} **Hạng ${rolledGrade}**\n• Dùng \`/equip loai:item ma_id:${it.item_id}\` để trang bị cho Linh Thú đang xuất trận!`;
    } else if (resolved.category === 'roles') {
      let userRoles = preloadedUserRoles;
      if (!userRoles) {
        const { data: fetchedRoles, error: rolesReadErr } = await supabase.from('user_roles').select('*').eq('user_id', cleanId);
        if (rolesReadErr) {
          console.error('[Shop] user_roles read failed:', rolesReadErr);
          await adjustUserLinhThachAtomic(cleanId, totalCost, { client: supabase }).catch(() => {});
          throw new Error('Đọc Role thất bại, đã hoàn lại Linh Thạch.');
        }
        userRoles = fetchedRoles || [];
      }
      const existing = (userRoles || []).find((r) => r.role_id === it.role_id);
      const isPermanent = duration === 'permanent';
      let expiresAt = null;
      if (!isPermanent) {
        const addDays = duration === '30d' ? 30 : 7;
        const baseTime = existing?.expires_at && new Date(existing.expires_at) > now
          ? new Date(existing.expires_at).getTime()
          : now.getTime();
        expiresAt = new Date(baseTime + addDays * 86400000).toISOString();
      }

      const perk = ROLE_PERKS_MAP[it.role_id] || it.perk;
      const dbPerk = sanitizeRolePerkForDb(perk);
      const maxSlots = getMaxRoleSlotsByLevel(user.level || 1);
      const usedSlots = new Set((userRoles || [])
        .filter((r) => r.is_equipped && r.equipped_slot && (r.is_permanent || !r.expires_at || new Date(r.expires_at) > now))
        .map((r) => Number(r.equipped_slot)));

      let isEquipped = Boolean(existing?.is_equipped);
      let equippedSlot = existing?.equipped_slot || null;
      if (!isEquipped) {
        for (let s = 1; s <= maxSlots; s += 1) {
          if (!usedSlots.has(s)) {
            isEquipped = true;
            equippedSlot = s;
            break;
          }
        }
      }

      const nextPaidPrice = existing?.source === 'shop'
        ? Number(existing.paid_price || 0) + totalCost
        : totalCost;

      if (existing) {
        const { error: roleWriteErr } = await supabase
          .from('user_roles')
          .update({
            role_name: it.name,
            role_perk: dbPerk,
            is_permanent: isPermanent,
            expires_at: expiresAt,
            is_equipped: isEquipped,
            equipped_slot: equippedSlot,
            source: 'shop',
            paid_price: nextPaidPrice,
          })
          .eq('id', existing.id);
        if (roleWriteErr) {
          console.error('[Shop] user_roles update failed:', roleWriteErr);
          await adjustUserLinhThachAtomic(cleanId, totalCost, { client: supabase }).catch(() => {});
          throw new Error('Lưu Role thất bại, đã hoàn lại Linh Thạch.');
        }
      } else {
        const { error: roleWriteErr } = await supabase.from('user_roles').insert({
          user_id: cleanId,
          role_id: it.role_id,
          role_name: it.name,
          role_perk: dbPerk,
          is_permanent: isPermanent,
          expires_at: expiresAt,
          is_equipped: isEquipped,
          equipped_slot: equippedSlot,
          source: 'shop',
          paid_price: totalCost,
        });
        if (roleWriteErr) {
          console.error('[Shop] user_roles insert failed:', roleWriteErr);
          await adjustUserLinhThachAtomic(cleanId, totalCost, { client: supabase }).catch(() => {});
          throw new Error('Lưu Role thất bại, đã hoàn lại Linh Thạch.');
        }
      }

      if (isEquipped) {
        addRoleId = it.role_id;
        extraNote = `\n• Đã tự động trang bị vào **Slot #${equippedSlot}/${maxSlots}** & kích hoạt Role trên Discord!`;
      } else {
        extraNote = `\n• Role đã được lưu vào \`/inv\`. Các Slot (${maxSlots}/${maxSlots}) đang đầy — hãy dùng \`/unequip\` rồi \`/equip loai:role ma_id:${it.role_id}\`.`;
      }
    }

    invalidateInventoryCache(cleanId);
    if (supabase === _supabase) {
      await trackQuestActivity(cleanId, { shopDelta: 1, now });
    }

    return {
      success: true,
      category: resolved.category,
      item_id: resolved.item_id,
      item_name: displayName,
      quantity,
      duration: resolved.category === 'roles' ? duration : null,
      enchant_grade: rolledGrade,
      cost: totalCost,
      linh_thach: nextBalance,
      linh_thach_fmt: nextBalance.toLocaleString('vi-VN'),
      add_role_id: addRoleId,
      message: `${em('su_sparkle')} Mua thành công **${displayName}**${quantity > 1 ? ` × **${quantity}**` : ''} với giá **-${totalCost.toLocaleString('vi-VN')}** ${em('su_linhthach')} **Linh Thạch**!\n• Số dư còn lại: **${nextBalance.toLocaleString('vi-VN')} Linh Thạch**${extraNote}`,
    };
  });
}

export const selectShopItem = previewShopItem;
export const buySelectedShopItem = buyShopItem;
