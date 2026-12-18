/**
 * src/data/v26PhapTuongCatalog.js
 * Canonical Catalog for SuMi Ver 2.5/2.6 Expansion Pack 4 (138 entries):
 *  - 7 Linh Nguyên Tiers (`linh_nguyen_pham` .. `linh_nguyen_hon_nguyen`) with STRICT Hồn Nguyên synthesis hard-lock
 *  - 1 Vé Cầu Trấn (`ve_cau_tran`)
 *  - 30 Non-Overlapping Proportional/Multiplicative Mini-HAX Branches (`10` Elements × `3` Branches `b1/b2/b3`)
 *  - 120 Visual Realm Icons (`4` stages × `10` elements × `3` branches) + `10` Thái Sơ 3/3 Apex Icons
 *  - Exact 1:1 `id`, `name_vi`, `element`, `stage`, `target_asset_path`, and `emoji_key` parity with Pack 4 JSON.
 *  - ZERO Unicode pictograph emojis.
 */

import { em } from '../config/emojiHelper.js';

export const PHAP_TUONG_MAX_UPGRADE_LEVEL = 10;
export const THAI_SO_MAX_UPGRADE_LEVEL = 10;
export const PHAP_TUONG_BASE_POWER_PCT = 100;
export const PHAP_TUONG_MAX_BASE_POWER_PCT = 200;
export const THAI_SO_BASE_POWER_PCT = 300;
export const THAI_SO_MAX_POWER_PCT = 400;
export const PHAP_TUONG_STEP_POWER_PCT = 10;

export const LINH_NGUYEN_SYNTHESIS_RATIOS = Object.freeze({
  1: 5, // +1 tier: 5 : 1
  2: 25, // +2 tiers: 25 : 1
});

export const PHAP_TUONG_TIER_MULTIPLIER = Object.freeze({
  common: 1.0,
  rare: 1.15,
  epic: 1.35,
  mythic: 1.65,
  unique_supreme: 2.0,
  evolved_supreme: 2.45,
  hon_nguyen: 3.0,
  supreme: 3.0,
});

export const PHAP_TUONG_TIER_RANK = Object.freeze({
  common: 0,
  rare: 1,
  epic: 2,
  mythic: 3,
  unique_supreme: 4,
  evolved_supreme: 5,
  hon_nguyen: 6,
  supreme: 6,
});

export function getPhapTuongTierRank(tierKey) {
  const tk = String(tierKey || 'common').trim().toLowerCase();
  return PHAP_TUONG_TIER_RANK[tk] ?? 0;
}

export const LINH_NGUYEN_TIERS = Object.freeze([
  Object.freeze({
    id: 'linh_nguyen_pham',
    item_id: 'linh_nguyen_pham',
    tier_key: 'common',
    rank: 0,
    name_vi: 'Linh Nguyên • Phàm Phẩm',
    name: 'Linh Nguyên • Phàm Phẩm',
    element: 'Vạn Hệ / Tiêu Hao',
    rarity: 'Phàm Phẩm',
    rarity_key: 'common',
    stage: 'Linh Nguyên Bậc 1',
    lt_equivalent: 1000,
    canCraftFromLower: false,
    target_asset_path: 'assets/consumables/linh_nguyen_pham.webp',
    file: 'assets/consumables/linh_nguyen_pham.webp',
    emoji_key: 'linh_nguyen_pham',
    max_stack: 9999,
    description: 'Tinh chất Linh Nguyên bậc Phàm Phẩm (~1.000 LT tương đương) dùng thức tỉnh & cường hóa Pháp Tướng cho Linh Thú Phàm Phẩm hoặc tinh luyện lên bậc cao hơn.',
  }),
  Object.freeze({
    id: 'linh_nguyen_linh',
    item_id: 'linh_nguyen_linh',
    tier_key: 'rare',
    rank: 1,
    name_vi: 'Linh Nguyên • Linh Phẩm',
    name: 'Linh Nguyên • Linh Phẩm',
    element: 'Vạn Hệ / Tiêu Hao',
    rarity: 'Linh Phẩm',
    rarity_key: 'rare',
    stage: 'Linh Nguyên Bậc 2',
    lt_equivalent: 5000,
    canCraftFromLower: true,
    target_asset_path: 'assets/consumables/linh_nguyen_linh.webp',
    file: 'assets/consumables/linh_nguyen_linh.webp',
    emoji_key: 'linh_nguyen_linh',
    max_stack: 9999,
    description: 'Tinh chất Linh Nguyên bậc Linh Phẩm (ghép 5:1 từ Phàm Phẩm) dùng thức tỉnh & cường hóa Pháp Tướng Linh Phẩm.',
  }),
  Object.freeze({
    id: 'linh_nguyen_tien',
    item_id: 'linh_nguyen_tien',
    tier_key: 'epic',
    rank: 2,
    name_vi: 'Linh Nguyên • Tiên Phẩm',
    name: 'Linh Nguyên • Tiên Phẩm',
    element: 'Vạn Hệ / Tiêu Hao',
    rarity: 'Tiên Phẩm',
    rarity_key: 'epic',
    stage: 'Linh Nguyên Bậc 3',
    lt_equivalent: 25000,
    canCraftFromLower: true,
    target_asset_path: 'assets/consumables/linh_nguyen_tien.webp',
    file: 'assets/consumables/linh_nguyen_tien.webp',
    emoji_key: 'linh_nguyen_tien',
    max_stack: 9999,
    description: 'Tinh chất Linh Nguyên bậc Tiên Phẩm (ghép 5:1 từ Linh Phẩm hoặc 25:1 từ Phàm Phẩm) dùng thức tỉnh & cường hóa Pháp Tướng Tiên Phẩm.',
  }),
  Object.freeze({
    id: 'linh_nguyen_than_thoai',
    item_id: 'linh_nguyen_than_thoai',
    tier_key: 'mythic',
    rank: 3,
    name_vi: 'Linh Nguyên • Thần Thoại',
    name: 'Linh Nguyên • Thần Thoại',
    element: 'Vạn Hệ / Tiêu Hao',
    rarity: 'Thần Thoại',
    rarity_key: 'mythic',
    stage: 'Linh Nguyên Bậc 4',
    lt_equivalent: 125000,
    canCraftFromLower: true,
    target_asset_path: 'assets/consumables/linh_nguyen_than_thoai.webp',
    file: 'assets/consumables/linh_nguyen_than_thoai.webp',
    emoji_key: 'linh_nguyen_than_thoai',
    max_stack: 9999,
    description: 'Tinh chất Linh Nguyên bậc Thần Thoại (ghép 5:1 từ Tiên Phẩm hoặc 25:1 từ Linh Phẩm) dùng thức tỉnh & cường hóa Pháp Tướng Thần Thoại.',
  }),
  Object.freeze({
    id: 'linh_nguyen_doc_nhat',
    item_id: 'linh_nguyen_doc_nhat',
    tier_key: 'unique_supreme',
    rank: 4,
    name_vi: 'Linh Nguyên • Tối Thượng Độc Nhất',
    name: 'Linh Nguyên • Tối Thượng Độc Nhất',
    element: 'Vạn Hệ / Tiêu Hao',
    rarity: 'Tối Thượng Độc Nhất',
    rarity_key: 'unique_supreme',
    stage: 'Linh Nguyên Bậc 5',
    lt_equivalent: 625000,
    canCraftFromLower: true,
    target_asset_path: 'assets/consumables/linh_nguyen_doc_nhat.webp',
    file: 'assets/consumables/linh_nguyen_doc_nhat.webp',
    emoji_key: 'linh_nguyen_doc_nhat',
    max_stack: 9999,
    description: 'Tinh chất Linh Nguyên bậc Tối Thượng Độc Nhất (ghép 5:1 từ Thần Thoại hoặc 25:1 từ Tiên Phẩm) dùng thức tỉnh & cường hóa Pháp Tướng Độc Nhất.',
  }),
  Object.freeze({
    id: 'linh_nguyen_chan_than',
    item_id: 'linh_nguyen_chan_than',
    tier_key: 'evolved_supreme',
    rank: 5,
    name_vi: 'Linh Nguyên • Chân Thần',
    name: 'Linh Nguyên • Chân Thần',
    element: 'Vạn Hệ / Tiêu Hao',
    rarity: 'Chân Thần',
    rarity_key: 'evolved_supreme',
    stage: 'Linh Nguyên Bậc 6',
    lt_equivalent: 3125000,
    canCraftFromLower: true,
    target_asset_path: 'assets/consumables/linh_nguyen_chan_than.webp',
    file: 'assets/consumables/linh_nguyen_chan_than.webp',
    emoji_key: 'linh_nguyen_chan_than',
    max_stack: 9999,
    description: 'Tinh chất Linh Nguyên bậc Chân Thần (ghép 5:1 từ Độc Nhất hoặc 25:1 từ Thần Thoại) dùng thức tỉnh & cường hóa Pháp Tướng Chân Thần.',
  }),
  Object.freeze({
    id: 'linh_nguyen_hon_nguyen',
    item_id: 'linh_nguyen_hon_nguyen',
    tier_key: 'hon_nguyen',
    rank: 6,
    name_vi: 'Linh Nguyên • Hồn Nguyên',
    name: 'Linh Nguyên • Hồn Nguyên',
    element: 'Vạn Hệ / Tiêu Hao',
    rarity: 'Hồn Nguyên',
    rarity_key: 'hon_nguyen',
    stage: 'Linh Nguyên Bậc 7',
    lt_equivalent: null,
    canCraftFromLower: false, // STRICT HARD LOCK: lower tiers can NEVER synthesize Hồn Nguyên Linh Nguyên!
    target_asset_path: 'assets/consumables/linh_nguyen_hon_nguyen.webp',
    file: 'assets/consumables/linh_nguyen_hon_nguyen.webp',
    emoji_key: 'linh_nguyen_hon_nguyen',
    max_stack: 9999,
    description: 'Tinh chất Linh Nguyên tối thượng bậc Hồn Nguyên — KHÓA CỨNG KHÔNG THỂ GHÉP TỪ BẬC THẤP; chỉ tích lũy trực tiếp từ Linh Thú Hồn Nguyên (0% Khó Chịu, Ví >= 10 phút) và hoạt động đỉnh cao.',
  }),
]);

export const LINH_NGUYEN_BY_ID = Object.freeze(
  Object.fromEntries(LINH_NGUYEN_TIERS.map((t) => [t.id, t])),
);

export const LINH_NGUYEN_BY_TIER_KEY = Object.freeze(
  Object.fromEntries(LINH_NGUYEN_TIERS.map((t) => [t.tier_key, t])),
);

export const LINH_NGUYEN_BY_RANK = Object.freeze(
  Object.fromEntries(LINH_NGUYEN_TIERS.map((t) => [t.rank, t])),
);

export const VE_CAU_TRAN_CONSUMABLE = Object.freeze({
  id: 've_cau_tran',
  item_id: 've_cau_tran',
  name_vi: 'Vé Cầu Trấn — Cứu Cực Thần Khí',
  name: 'Vé Cầu Trấn — Cứu Cực Thần Khí',
  category: 'consumable',
  element: 'Vạn Hệ / Tiêu Hao',
  rarity: 'Cứu Cực Thần Khí',
  rarity_key: 'cuu_cuc',
  stage: 'Thần Phù Đặc Biệt',
  price: 225,
  max_stack: 9999,
  target_asset_path: 'assets/consumables/ve_cau_tran.webp',
  file: 'assets/consumables/ve_cau_tran.webp',
  emoji_key: 've_cau_tran',
  description: 'Thần phù triệu hồi tại Đài Quay Trấn PA B2 (3 TT = 15 Vé không giới hạn ngày, hoặc 225 LT/Vé • 10× = 9 Vé = 2.000 LT • Gói 15 Vé = 3.375 LT, tối đa 15 Vé/ngày bằng LT).',
});

export function buildV26PhapTuongConsumables() {
  return [
    ...LINH_NGUYEN_TIERS.map((t) => ({
      item_id: t.item_id,
      name: t.name_vi,
      category: 'consumable',
      price: 0,
      max_stack: t.max_stack,
      rarity: t.rarity,
      rarity_key: t.rarity_key,
      tier_key: t.tier_key,
      rank: t.rank,
      canCraftFromLower: t.canCraftFromLower,
      lt_equivalent: t.lt_equivalent,
      is_linh_nguyen: true,
      icon: em(t.emoji_key, em('su_sparkle')),
      emoji_key: t.emoji_key,
      file: t.target_asset_path,
      target_asset_path: t.target_asset_path,
      description: t.description,
    })),
    {
      ...VE_CAU_TRAN_CONSUMABLE,
      icon: em(VE_CAU_TRAN_CONSUMABLE.emoji_key, em('su_gacha_dice')),
    },
  ];
}

export const PHAP_TUONG_ELEMENTS = Object.freeze([
  Object.freeze({ slug: 'kim', label: 'Kim' }),
  Object.freeze({ slug: 'moc', label: 'Mộc' }),
  Object.freeze({ slug: 'thuy', label: 'Thủy' }),
  Object.freeze({ slug: 'hoa', label: 'Hỏa' }),
  Object.freeze({ slug: 'tho', label: 'Thổ' }),
  Object.freeze({ slug: 'loi', label: 'Lôi' }),
  Object.freeze({ slug: 'quang', label: 'Quang' }),
  Object.freeze({ slug: 'am', label: 'Ám' }),
  Object.freeze({ slug: 'hu_khong', label: 'Hư Không' }),
  Object.freeze({ slug: 'hon_don', label: 'Hỗn Độn' }),
]);

export const PHAP_TUONG_ELEMENT_BY_SLUG = Object.freeze(
  Object.fromEntries(PHAP_TUONG_ELEMENTS.map((e) => [e.slug, e])),
);

export function normalizeElementSlug(element) {
  const folded = String(element || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[\s-]+/g, '_')
    .trim();
  if (folded === 'kim' || folded.includes('kim')) return 'kim';
  if (folded === 'moc' || folded.includes('moc')) return 'moc';
  if (folded === 'thuy' || folded.includes('thuy')) return 'thuy';
  if (folded === 'hoa' || folded.includes('hoa')) return 'hoa';
  if (folded === 'tho' || folded.includes('tho')) return 'tho';
  if (folded === 'loi' || folded.includes('loi')) return 'loi';
  if (folded === 'quang' || folded.includes('quang')) return 'quang';
  if (folded === 'am' || folded.includes('am')) return 'am';
  if (folded === 'hu_khong' || folded.includes('hukhong') || folded.includes('hu_khong')) return 'hu_khong';
  if (folded === 'hon_don' || folded.includes('hondon') || folded.includes('hon_don')) return 'hon_don';
  return 'hon_don';
}

export function resolvePetLinhNguyenTierKey(pet = {}) {
  if (!pet) return 'common';
  if (pet.is_hon_nguyen || pet.isHonNguyen || pet.rarity_key === 'hon_nguyen') return 'hon_nguyen';
  if (pet.is_evolved || pet.isEvolved || pet.rarity_key === 'evolved_supreme') return 'evolved_supreme';
  if (pet.is_exclusive_fuyumi || pet.rarity_key === 'supreme') return 'hon_nguyen';
  if (pet.is_unique || pet.rarity_key === 'unique_supreme') return 'unique_supreme';
  const rk = String(pet.rarity_key || pet.display_rarity_key || pet.pet_rarity || pet.rarity || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();
  if (rk === 'hon_nguyen' || rk.includes('hon nguyen')) return 'hon_nguyen';
  if (rk === 'evolved_supreme' || rk.includes('chan than')) return 'evolved_supreme';
  if (rk === 'unique_supreme' || rk.includes('doc nhat') || rk.includes('toi thuong')) return 'unique_supreme';
  if (rk === 'mythic' || rk.includes('than thoai')) return 'mythic';
  if (rk === 'epic' || rk.includes('tien pham')) return 'epic';
  if (rk === 'rare' || rk.includes('linh pham')) return 'rare';
  return 'common';
}

export const PHAP_TUONG_REALM_STAGES = Object.freeze([
  Object.freeze({
    realm_key: 'pham_tran',
    title_prefix: 'Pháp Tướng Phàm Trần',
    stage: 'Phàm Trần (Bậc 1)',
    rarity: 'Phàm / Linh / Tiên',
    tier_keys: Object.freeze(['common', 'rare', 'epic']),
  }),
  Object.freeze({
    realm_key: 'than_thoai',
    title_prefix: 'Pháp Tướng Thần Thoại',
    stage: 'Thần Thoại (Bậc 2)',
    rarity: 'Thần Thoại / Độc Nhất',
    tier_keys: Object.freeze(['mythic', 'unique_supreme']),
  }),
  Object.freeze({
    realm_key: 'chan_than',
    title_prefix: 'Pháp Tướng Chân Thần',
    stage: 'Chân Thần (Bậc 3)',
    rarity: 'Chân Thần',
    tier_keys: Object.freeze(['evolved_supreme']),
  }),
  Object.freeze({
    realm_key: 'hon_nguyen',
    title_prefix: 'Pháp Tướng Hồn Nguyên',
    stage: 'Hồn Nguyên (Bậc 4)',
    rarity: 'Hồn Nguyên',
    tier_keys: Object.freeze(['hon_nguyen', 'supreme']),
  }),
]);

export function resolvePhapTuongRealmStage(tierKey) {
  const tk = String(tierKey || 'common').trim().toLowerCase();
  if (tk === 'hon_nguyen' || tk === 'supreme') return 'hon_nguyen';
  if (tk === 'evolved_supreme') return 'chan_than';
  if (tk === 'mythic' || tk === 'unique_supreme') return 'than_thoai';
  return 'pham_tran';
}

/**
 * 30 Non-Overlapping Proportional/Multiplicative Mini-HAX Branches (10 Elements × 3 Branches).
 * Every branch scales EXISTING Pet + Gear stats/mechanics multiplicatively: `existing * (1 + baseRate * tierMult * powerPct / 100)`.
 * Every single branch has a unique `mechanic_key` — ZERO overlap across elements!
 */
export const PHAP_TUONG_BRANCHES = Object.freeze([
  // 1. KIM
  Object.freeze({
    element_slug: 'kim', element: 'Kim', branch_key: 'b1',
    name_vi: 'Kiếm Khí Xuyên Giáp',
    mechanic_key: 'defPierceScalePct',
    base_rate: 0.05, // Phàm 100% = +5% proportional DEF pierce -> HN 400% = +60% proportional (pre-cap <= 72%)
    theme_en: 'Piercing Sword Intent',
    desc_vi: 'Khuếch đại theo tỉ lệ chỉ số Xuyên Giáp (DEF Pierce) sẵn có của Linh Thú & Pháp Bảo (áp dụng trước trần 72%).',
  }),
  Object.freeze({
    element_slug: 'kim', element: 'Kim', branch_key: 'b2',
    name_vi: 'Bạo Kiếm Đỉnh Phong',
    mechanic_key: 'critDmgScalePct',
    secondary_mechanic_key: 'critRateScalePct',
    base_rate: 0.045,
    secondary_base_rate: 0.025, // proportional critRate amplifier (pre-cap <= 95%)
    theme_en: 'Crit Multiplier Edge',
    desc_vi: 'Khuếch đại theo tỉ lệ hệ số Sát Thương Bạo Kích và Tỉ Lệ Bạo Kích hiện có (trần Crit 95%).',
  }),
  Object.freeze({
    element_slug: 'kim', element: 'Kim', branch_key: 'b3',
    name_vi: 'Kim Cang Phá Trận',
    mechanic_key: 'atkScalePct',
    base_rate: 0.03,
    theme_en: 'ATK Armor-Shatter Crest',
    desc_vi: 'Khuếch đại theo tỉ lệ tổng Công Kích (ATK) đã biên dịch từ Linh Thú, Pháp Bảo & Cộng Hưởng.',
  }),

  // 2. MỘC
  Object.freeze({
    element_slug: 'moc', element: 'Mộc', branch_key: 'b1',
    name_vi: 'Sinh Mệnh Phồn Vinh',
    mechanic_key: 'healAmplifyPct',
    base_rate: 0.05,
    theme_en: 'Healing Amplification Lotus',
    desc_vi: 'Khuếch đại theo tỉ lệ toàn bộ lượng Hồi Máu thực nhận trong chiến đấu.',
  }),
  Object.freeze({
    element_slug: 'moc', element: 'Mộc', branch_key: 'b2',
    name_vi: 'Độc Đằng Trùng Điệp',
    mechanic_key: 'poisonDotScalePct',
    base_rate: 0.055,
    theme_en: 'Poison DoT Amplification Vine',
    desc_vi: 'Khuếch đại theo tỉ lệ hiệu lực Trúng Độc (Poison DoT) gây lên đối thủ (áp dụng trước trần DoT).',
  }),
  Object.freeze({
    element_slug: 'moc', element: 'Mộc', branch_key: 'b3',
    name_vi: 'Thanh Mộc Tịnh Tâm',
    mechanic_key: 'regenCleanseScalePct',
    base_rate: 0.05,
    theme_en: 'Regen & Cleanse Willow Seal',
    desc_vi: 'Khuếch đại theo tỉ lệ Hồi Phục đầu hiệp và sức chống chịu thanh tẩy hiệu ứng bất lợi.',
  }),

  // 3. THỦY
  Object.freeze({
    element_slug: 'thuy', element: 'Thủy', branch_key: 'b1',
    name_vi: 'Huyền Băng Hộ Thuẫn',
    mechanic_key: 'shieldCapacityScalePct',
    base_rate: 0.05, // Proportional: +20% turns 100% shield -> 120%, 10% shield -> 12%
    theme_en: 'Shield Strength Amplification Crest',
    desc_vi: 'Nhân tỉ lệ trực tiếp vào dung lượng Khiên Chắn sẵn có (VD: +20% biến khiên 100% -> 120%, khiên 10% -> 12%).',
  }),
  Object.freeze({
    element_slug: 'thuy', element: 'Thủy', branch_key: 'b2',
    name_vi: 'Hàn Lưu Trì Trệ',
    mechanic_key: 'slowControlScalePct',
    base_rate: 0.05,
    theme_en: 'Slow & Control Tide Seal',
    desc_vi: 'Khuếch đại theo tỉ lệ hiệu ứng Giảm Tốc (Slow) và Đóng Băng khống chế đối thủ.',
  }),
  Object.freeze({
    element_slug: 'thuy', element: 'Thủy', branch_key: 'b3',
    name_vi: 'Thương Hải Phản Chấn',
    mechanic_key: 'waterReflectScalePct',
    base_rate: 0.05,
    theme_en: 'Water Barrier Reflection Wave',
    desc_vi: 'Khuếch đại theo tỉ lệ Sát Thương Phản Chấn khi mang thủy thuẫn/phản đòn (áp dụng trước trần 65%).',
  }),

  // 4. HỎA
  Object.freeze({
    element_slug: 'hoa', element: 'Hỏa', branch_key: 'b1',
    name_vi: 'Phần Thiên Địa Ngục',
    mechanic_key: 'burnDotScalePct',
    base_rate: 0.055,
    theme_en: 'Burn DoT Amplification Flame',
    desc_vi: 'Khuếch đại theo tỉ lệ hiệu lực Thiêu Đốt (Burn DoT) gây lên đối thủ (áp dụng trước trần DoT).',
  }),
  Object.freeze({
    element_slug: 'hoa', element: 'Hỏa', branch_key: 'b2',
    name_vi: 'Cửu Dương Phá Khiên',
    mechanic_key: 'shieldMeltScalePct',
    base_rate: 0.05,
    theme_en: 'Shield-Melt Solar Flare',
    desc_vi: 'Khuếch đại theo tỉ lệ Xuyên Khiên & Phá Khiên sẵn có (áp dụng trước trần 65% / Tru Tiên 75%).',
  }),
  Object.freeze({
    element_slug: 'hoa', element: 'Hỏa', branch_key: 'b3',
    name_vi: 'Phượng Hoàng Niết Bàn',
    mechanic_key: 'antiHealReviveScalePct',
    base_rate: 0.05,
    theme_en: 'Anti-Heal & Revival Ember',
    desc_vi: 'Khuếch đại theo tỉ lệ hiệu ứng Giảm Hồi Máu lên địch và tỉ lệ phục hồi khi Niết Bàn/Cấp Cứu.',
  }),

  // 5. THỔ
  Object.freeze({
    element_slug: 'tho', element: 'Thổ', branch_key: 'b1',
    name_vi: 'Bất Động Sơn Hà',
    mechanic_key: 'defDmgRedScalePct',
    base_rate: 0.035,
    theme_en: 'DEF & Damage Reduction Bastion',
    desc_vi: 'Khuếch đại theo tỉ lệ Phòng Thủ (DEF) và Giảm Sát Thương nhận vào hiện có.',
  }),
  Object.freeze({
    element_slug: 'tho', element: 'Thổ', branch_key: 'b2',
    name_vi: 'Địa Mạch Phản Kích',
    mechanic_key: 'counterStrikeScalePct',
    base_rate: 0.05,
    theme_en: 'Counter & Thorns Earth Stele',
    desc_vi: 'Khuếch đại theo tỉ lệ Sát Thương Phản Trảm & Gai Địa Mạch khi chịu đòn.',
  }),
  Object.freeze({
    element_slug: 'tho', element: 'Thổ', branch_key: 'b3',
    name_vi: 'Hậu Thổ Cố Bản',
    mechanic_key: 'maxHpTrueResScalePct',
    base_rate: 0.035,
    theme_en: 'MaxHP & True-Dmg Resist Monolith',
    desc_vi: 'Khuếch đại theo tỉ lệ Sinh Lực Tối Đa (MaxHP) và Kháng Sát Thương Chuẩn (áp dụng trước trần 75%).',
  }),

  // 6. LÔI
  Object.freeze({
    element_slug: 'loi', element: 'Lôi', branch_key: 'b1',
    name_vi: 'Cửu Tiêu Tật Điện',
    mechanic_key: 'spdScalePct',
    base_rate: 0.03,
    theme_en: 'SPD Scaling Bolt',
    desc_vi: 'Khuếch đại theo tỉ lệ Tốc Độ (SPD) tổng hợp của Linh Thú & Pháp Bảo.',
  }),
  Object.freeze({
    element_slug: 'loi', element: 'Lôi', branch_key: 'b2',
    name_vi: 'Lôi Ảnh Huyễn Bộ',
    mechanic_key: 'evasionScalePct',
    base_rate: 0.05,
    theme_en: 'Evasion Scaling Arc',
    desc_vi: 'Khuếch đại theo tỉ lệ Né Tránh (Evasion) sẵn có (áp dụng trước trần cứng 55%).',
  }),
  Object.freeze({
    element_slug: 'loi', element: 'Lôi', branch_key: 'b3',
    name_vi: 'Thiên Kiếp Phán Quyết',
    mechanic_key: 'shockStunScalePct',
    base_rate: 0.05,
    theme_en: 'Shock Chain & Stun Sigil',
    desc_vi: 'Khuếch đại theo tỉ lệ xác suất Choáng/Tê Liệt và sát thương lôi kích liên hoàn.',
  }),

  // 7. QUANG
  Object.freeze({
    element_slug: 'quang', element: 'Quang', branch_key: 'b1',
    name_vi: 'Thánh Quang Hộ Thể',
    mechanic_key: 'debuffWardScalePct',
    base_rate: 0.05,
    theme_en: 'True Damage & Debuff Resistance Halo',
    desc_vi: 'Khuếch đại theo tỉ lệ Kháng Khống Chế, Kháng DoT và Hộ Thể Kháng ST Chuẩn (trần 75%).',
  }),
  Object.freeze({
    element_slug: 'quang', element: 'Quang', branch_key: 'b2',
    name_vi: 'Diệu Nhật Thẩm Phán',
    mechanic_key: 'skillPurityScalePct',
    base_rate: 0.045,
    theme_en: 'Skill Power & Buff Purity Sun',
    desc_vi: 'Khuếch đại theo tỉ lệ Sát Thương Kỹ Năng / HAX thuần khiết khi xuất chiêu.',
  }),
  Object.freeze({
    element_slug: 'quang', element: 'Quang', branch_key: 'b3',
    name_vi: 'Vạn Pháp Tịnh Hóa',
    mechanic_key: 'teamBlessingScalePct',
    base_rate: 0.045,
    theme_en: 'Team Blessing & Cleanse Radiance',
    desc_vi: 'Khuếch đại theo tỉ lệ hào quang Thanh Tẩy & Chúc Phúc đồng đội trong 1v1 và 3v3.',
  }),

  // 8. ÁM
  Object.freeze({
    element_slug: 'am', element: 'Ám', branch_key: 'b1',
    name_vi: 'Huyết Nguyệt Hấp Hồn',
    mechanic_key: 'lifestealScalePct',
    base_rate: 0.05,
    theme_en: 'Lifesteal Amplification Fang',
    desc_vi: 'Khuếch đại theo tỉ lệ Hút Máu (Lifesteal) hiện có (áp dụng trước trần 65%).',
  }),
  Object.freeze({
    element_slug: 'am', element: 'Ám', branch_key: 'b2',
    name_vi: 'U Minh Tước Đoạt',
    mechanic_key: 'statDrainDebuffScalePct',
    base_rate: 0.05,
    theme_en: 'Debuff Potency & Stat Drain Crescent',
    desc_vi: 'Khuếch đại theo tỉ lệ hiệu lực Tước Đoạt ATK/DEF và debuff áp lên địch.',
  }),
  Object.freeze({
    element_slug: 'am', element: 'Ám', branch_key: 'b3',
    name_vi: 'Vĩnh Dạ Trảm Sát',
    mechanic_key: 'executeLowHpScalePct',
    base_rate: 0.05,
    theme_en: 'Execute Low-HP Shadow Scythe',
    desc_vi: 'Khuếch đại theo tỉ lệ sát thương Trảm Sát mục tiêu thấp máu & xác suất Kết Liễu.',
  }),

  // 9. HƯ KHÔNG
  Object.freeze({
    element_slug: 'hu_khong', element: 'Hư Không', branch_key: 'b1',
    name_vi: 'Thứ Nguyên Đoạn Mạch',
    mechanic_key: 'veinDisruptCooldownScalePct',
    base_rate: 0.05,
    theme_en: 'Cooldown & Vein Disruption Rift',
    desc_vi: 'Khuếch đại theo tỉ lệ hiệu ứng Đoạn Mạch / nhiễu loạn kỹ năng & HAX mục tiêu.',
  }),
  Object.freeze({
    element_slug: 'hu_khong', element: 'Hư Không', branch_key: 'b2',
    name_vi: 'Hư Vô Chuyển Hóa',
    mechanic_key: 'entropyStripScalePct',
    base_rate: 0.05,
    theme_en: 'Buff Strip & Entropy Hourglass',
    desc_vi: 'Khuếch đại theo tỉ lệ sát thương chuyển hóa khi bóc giáp / bào mòn khiên & buff địch.',
  }),
  Object.freeze({
    element_slug: 'hu_khong', element: 'Hư Không', branch_key: 'b3',
    name_vi: 'Tinh Không Chớp Ảnh',
    mechanic_key: 'phaseTempoScalePct',
    base_rate: 0.045,
    theme_en: 'Phase Dodge & Turn Tempo Astrolabe',
    desc_vi: 'Khuếch đại theo tỉ lệ Pha Ảo Né Tránh (trần cứng 55%) và Chính Xác vượt tốc độ.',
  }),

  // 10. HỖN ĐỘN
  Object.freeze({
    element_slug: 'hon_don', element: 'Hỗn Độn', branch_key: 'b1',
    name_vi: 'Hồng Mông Phá Đạo',
    mechanic_key: 'primordialPierceScalePct',
    base_rate: 0.04,
    theme_en: 'Universal Armor/Shield Pierce Vortex',
    desc_vi: 'Khuếch đại đồng thời theo tỉ lệ cả Xuyên Giáp (<= 72%) lẫn Xuyên Khiên (<= 65% / Tru Tiên 75%).',
  }),
  Object.freeze({
    element_slug: 'hon_don', element: 'Hỗn Độn', branch_key: 'b2',
    name_vi: 'Thái Sơ Vạn Tượng',
    mechanic_key: 'allStatHarmonyScalePct',
    base_rate: 0.02,
    theme_en: 'All-Stat Primordial Harmony Taiji',
    desc_vi: 'Khuếch đại cân bằng theo tỉ lệ cả 4 chỉ số ATK / DEF / SPD / MaxHP.',
  }),
  Object.freeze({
    element_slug: 'hon_don', element: 'Hỗn Độn', branch_key: 'b3',
    name_vi: 'Hỗn Độn Vĩnh Hằng',
    mechanic_key: 'ultimateGenesisScalePct',
    base_rate: 0.05,
    theme_en: 'Ultimate & Genesis Power Core',
    desc_vi: 'Khuếch đại theo tỉ lệ uy lực Tuyệt Kỹ Chân Thần và Thần Kỹ Sáng Thế Hồn Nguyên.',
  }),
]);

export const PHAP_TUONG_BRANCHES_BY_ELEMENT = Object.freeze(
  PHAP_TUONG_ELEMENTS.reduce((acc, el) => {
    acc[el.slug] = Object.freeze(PHAP_TUONG_BRANCHES.filter((b) => b.element_slug === el.slug));
    return acc;
  }, {}),
);

export const PHAP_TUONG_BRANCH_BY_KEY = Object.freeze(
  Object.fromEntries(PHAP_TUONG_BRANCHES.map((b) => [`${b.element_slug}_${b.branch_key}`, b])),
);

/**
 * 120 Pháp Tướng Visual Realm Icons (4 stages × 10 elements × 3 branches) matching Pack 4 JSON 1:1.
 */
export const V26_PHAP_TUONG_REALM_ICONS = Object.freeze(
  PHAP_TUONG_REALM_STAGES.flatMap((st) =>
    PHAP_TUONG_BRANCHES.map((br) => {
      const id = `phap_tuong_${st.realm_key}_${br.element_slug}_${br.branch_key}`;
      return Object.freeze({
        id,
        sub_category: `phap_tuong_${st.realm_key}`,
        realm_key: st.realm_key,
        element_slug: br.element_slug,
        element: br.element,
        branch_key: br.branch_key,
        branch_name_vi: br.name_vi,
        mechanic_key: br.mechanic_key,
        rarity: st.rarity,
        stage: st.stage,
        name_vi: `${st.title_prefix} • ${br.element} — ${br.name_vi}`,
        target_asset_path: `assets/phap_tuong/${id}.webp`,
        emoji_key: `pt_${st.realm_key}_${br.element_slug}_${br.branch_key}`,
      });
    }),
  ),
);

/**
 * 10 Thái Sơ Pháp Tướng 3/3 Apex Icons matching Pack 4 JSON 1:1.
 */
export const V26_PHAP_TUONG_THAI_SO_ICONS = Object.freeze(
  PHAP_TUONG_ELEMENTS.map((el) => {
    const branches = PHAP_TUONG_BRANCHES_BY_ELEMENT[el.slug];
    const id = `phap_tuong_thai_so_${el.slug}`;
    return Object.freeze({
      id,
      sub_category: 'phap_tuong_thai_so_merged',
      realm_key: 'thai_so',
      element_slug: el.slug,
      element: el.label,
      rarity: 'Thái Sơ Hợp Nhất 3/3',
      stage: 'Thái Sơ 3/3 (Cực Đỉnh)',
      name_vi: `Thái Sơ Pháp Tướng • ${el.label} (Hợp Nhất 3/3: ${branches.map((b) => b.name_vi).join(' + ')})`,
      target_asset_path: `assets/phap_tuong/${id}.webp`,
      emoji_key: `pt_thai_so_${el.slug}`,
      branch_keys: Object.freeze(branches.map((b) => b.branch_key)),
    });
  }),
);

/**
 * All 138 Pack 4 entries (120 Realm Icons + 10 Thái Sơ Icons + 7 Linh Nguyên + 1 Vé Cầu Trấn).
 */
export const V26_PACK4_ALL_ENTRIES = Object.freeze([
  ...V26_PHAP_TUONG_REALM_ICONS,
  ...V26_PHAP_TUONG_THAI_SO_ICONS,
  ...LINH_NGUYEN_TIERS,
  VE_CAU_TRAN_CONSUMABLE,
]);

export const V26_PACK4_BY_ID = Object.freeze(
  Object.fromEntries(V26_PACK4_ALL_ENTRIES.map((e) => [e.id, e])),
);

export function getPhapTuongIconMeta({ element, tierKey = 'common', branchKey = 'b1', isThaiSo = false }) {
  const elSlug = normalizeElementSlug(element);
  if (isThaiSo) {
    return V26_PACK4_BY_ID[`phap_tuong_thai_so_${elSlug}`] || null;
  }
  const realm = resolvePhapTuongRealmStage(tierKey);
  const bk = ['b1', 'b2', 'b3'].includes(String(branchKey)) ? String(branchKey) : 'b1';
  return V26_PACK4_BY_ID[`phap_tuong_${realm}_${elSlug}_${bk}`] || null;
}

/**
 * Escalating upgrade cost table:
 * - Standard branch (`100% -> 200%`, steps `1..10`): easy entry at step 1, steep sink toward step 10.
 * - Thái Sơ (`300% -> 400%`, steps `1..10`): heavy endgame Linh Nguyên + LT + TT sink.
 */
const BASE_UPGRADE_LN_STEPS = [1, 1, 1, 2, 2, 2, 3, 3, 4, 5];
const THAI_SO_UPGRADE_LN_STEPS = [2, 2, 3, 3, 4, 4, 5, 6, 7, 8];

const UPGRADE_TIER_LT_BASE = Object.freeze({
  common: 300,
  rare: 700,
  epic: 1500,
  mythic: 3500,
  unique_supreme: 7000,
  evolved_supreme: 12000,
  hon_nguyen: 20000,
  supreme: 20000,
});

const UPGRADE_TIER_TT_BASE = Object.freeze({
  common: 0,
  rare: 0,
  epic: 0,
  mythic: 1,
  unique_supreme: 2,
  evolved_supreme: 4,
  hon_nguyen: 6,
  supreme: 6,
});

export function getPhapTuongUpgradeCost(tierKey, nextStep, isThaiSo = false) {
  const step = Math.max(1, Math.min(10, Math.floor(Number(nextStep) || 1)));
  const tk = LINH_NGUYEN_BY_TIER_KEY[tierKey] ? tierKey : 'common';
  const lnTier = LINH_NGUYEN_BY_TIER_KEY[tk];
  const lnCount = isThaiSo ? THAI_SO_UPGRADE_LN_STEPS[step - 1] : BASE_UPGRADE_LN_STEPS[step - 1];
  const baseLt = UPGRADE_TIER_LT_BASE[tk] || 300;
  const baseTt = UPGRADE_TIER_TT_BASE[tk] || 0;
  const ltCurve = isThaiSo ? (2.0 + step * 0.65) : (0.5 + step * step * 0.16);
  const ltCost = Math.round((baseLt * ltCurve) / 10) * 10;
  const ttCost = isThaiSo
    ? Math.max(2, Math.round((baseTt + 2) * (1 + step * 0.35)))
    : (step >= 6 ? Math.round(baseTt * (step - 4) * 0.5) : 0);

  return {
    step,
    is_thai_so: Boolean(isThaiSo),
    linh_nguyen_id: lnTier.id,
    linh_nguyen_qty: lnCount,
    lt_cost: ltCost,
    tt_cost: ttCost,
  };
}

/**
 * « Thái Sơ Pháp Tướng » Apex Ascension Cost:
 *  - Always requires 5 same-tier Linh Nguyên
 *  - Fodder Pets (1-of-1 Server Protection Rule):
 *    + common / rare / epic / mythic -> 2 same-tier (!is_unique) fodder Pets
 *    + unique_supreme / evolved_supreme / hon_nguyen / supreme -> 2 Mythic (!is_unique) fodder Pets + ascension stones + large TT!
 */
export function getThaiSoAscensionCost(tierKey) {
  const tk = LINH_NGUYEN_BY_TIER_KEY[tierKey] ? tierKey : 'common';
  const lnTier = LINH_NGUYEN_BY_TIER_KEY[tk];
  const isProtectedTopTier = tk === 'unique_supreme' || tk === 'evolved_supreme' || tk === 'hon_nguyen' || tk === 'supreme';

  const ttByTier = {
    common: 10,
    rare: 20,
    epic: 40,
    mythic: 80,
    unique_supreme: 150,
    evolved_supreme: 240,
    hon_nguyen: 360,
    supreme: 360,
  };

  const stones = [];
  if (tk === 'unique_supreme') {
    stones.push({ item_id: 'evo_crystal', qty: 3, label: 'Hồng Mông Tiến Hóa Tinh' });
  } else if (tk === 'evolved_supreme') {
    stones.push({ item_id: 'evo_crystal', qty: 6, label: 'Hồng Mông Tiến Hóa Tinh' });
  } else if (tk === 'hon_nguyen' || tk === 'supreme') {
    stones.push({ item_id: 'evo_crystal', qty: 10, label: 'Hồng Mông Tiến Hóa Tinh' });
    stones.push({ item_id: 'hon_nguyen_dao_tinh', qty: 2, label: 'Hồn Nguyên Đạo Tinh' });
  }

  return {
    tier_key: tk,
    linh_nguyen_id: lnTier.id,
    linh_nguyen_qty: 5,
    fodder_count: 2,
    fodder_required_tier_key: isProtectedTopTier ? 'mythic' : tk,
    fodder_allow_unique: false,
    is_protected_top_tier: isProtectedTopTier,
    stones,
    tt_cost: ttByTier[tk] ?? 10,
  };
}

/**
 * Computes exact cumulative resources invested in a Pháp Tướng from Awaken (100%)
 * up through the current state (`upgradeLevel`, `isThaiSo`, `thaiSoLevel`) at a given tier.
 */
export function getPhapTuongCumulativeCost(tierKey, { upgradeLevel = 0, isThaiSo = false, thaiSoLevel = 0 } = {}) {
  const rawTk = String(tierKey || 'common').trim().toLowerCase();
  const normalizedTk = rawTk === 'supreme' ? 'hon_nguyen' : rawTk;
  const tk = LINH_NGUYEN_BY_TIER_KEY[normalizedTk] ? normalizedTk : 'common';
  const thaiSo = Boolean(isThaiSo);
  const upLv = thaiSo
    ? PHAP_TUONG_MAX_UPGRADE_LEVEL
    : Math.max(0, Math.min(PHAP_TUONG_MAX_UPGRADE_LEVEL, Math.floor(Number(upgradeLevel) || 0)));
  const tsLv = thaiSo
    ? Math.max(0, Math.min(THAI_SO_MAX_UPGRADE_LEVEL, Math.floor(Number(thaiSoLevel) || 0)))
    : 0;

  let lnQty = 1; // Initial Awaken (100%)
  let ltCost = 0;
  let ttCost = 0;
  const stones = {};

  for (let s = 1; s <= upLv; s += 1) {
    const c = getPhapTuongUpgradeCost(tk, s, false);
    lnQty += c.linh_nguyen_qty;
    ltCost += c.lt_cost;
    ttCost += c.tt_cost;
  }

  if (thaiSo) {
    const asc = getThaiSoAscensionCost(tk);
    lnQty += asc.linh_nguyen_qty;
    ttCost += asc.tt_cost;
    for (const st of asc.stones) {
      stones[st.item_id] = {
        item_id: st.item_id,
        qty: (stones[st.item_id]?.qty || 0) + st.qty,
        label: st.label,
      };
    }
    for (let s = 1; s <= tsLv; s += 1) {
      const c = getPhapTuongUpgradeCost(tk, s, true);
      lnQty += c.linh_nguyen_qty;
      ltCost += c.lt_cost;
      ttCost += c.tt_cost;
    }
  }

  return {
    tier_key: tk,
    lnQty,
    ltCost,
    ttCost,
    stones,
  };
}

/**
 * « Thăng Bậc Pháp Tướng » Delta Promotion Cost (Hướng 1):
 * - Preserves 100% unlocked branch, upgrade_level, is_thai_so, thai_so_level, power_pct & sacrificed fodder pets (`fodder_count: 0`).
 * - Charges exact telescopic cumulative delta for LT, TT, and Thái Sơ Ascension Stones (`cumTo - cumFrom`).
 * - Anti-Exploit Linh Nguyên Lock:
 *   + Promoting to synthesis-locked `hon_nguyen` requires full `cumTo.lnQty` of `linh_nguyen_hon_nguyen` (0 bypass of HON_NGUYEN_SYNTHESIS_LOCKED).
 *   + Promoting to craftable tiers (e.g. `unique_supreme -> evolved_supreme`) credits exact 5:1 synthesis equivalence: `ceil(cumTo.lnQty * (1 - 0.2^rankGap))`.
 */
export function getPhapTuongTierPromotionCost(fromTierKey, toTierKey, progress = {}) {
  const norm = (k) => {
    const s = String(k || 'common').trim().toLowerCase();
    const mapped = s === 'supreme' ? 'hon_nguyen' : s;
    return LINH_NGUYEN_BY_TIER_KEY[mapped] ? mapped : 'common';
  };
  const fromTk = norm(fromTierKey);
  const toTk = norm(toTierKey);
  if (getPhapTuongTierRank(toTk) <= getPhapTuongTierRank(fromTk)) return null;

  const cumFrom = getPhapTuongCumulativeCost(fromTk, progress);
  const cumTo = getPhapTuongCumulativeCost(toTk, progress);
  const fromLnMeta = LINH_NGUYEN_BY_TIER_KEY[fromTk];
  const toLnMeta = LINH_NGUYEN_BY_TIER_KEY[toTk];
  const rankGap = Math.max(1, Number(toLnMeta?.rank || 0) - Number(fromLnMeta?.rank || 0));

  const lnQty = (!toLnMeta.canCraftFromLower || toTk === 'hon_nguyen')
    ? cumTo.lnQty
    : Math.max(1, Math.ceil(cumTo.lnQty * (1 - Math.pow(0.2, rankGap))));

  const ltCost = Math.max(0, cumTo.ltCost - cumFrom.ltCost);
  const ttCost = Math.max(0, cumTo.ttCost - cumFrom.ttCost);
  const stones = [];
  for (const st of Object.values(cumTo.stones)) {
    const prevQty = Number(cumFrom.stones[st.item_id]?.qty || 0);
    const deltaQty = Math.max(0, st.qty - prevQty);
    if (deltaQty > 0) {
      stones.push({ item_id: st.item_id, qty: deltaQty, label: st.label });
    }
  }

  return {
    from_tier_key: fromTk,
    to_tier_key: toTk,
    from_mult: PHAP_TUONG_TIER_MULTIPLIER[fromTk] ?? 1.0,
    to_mult: PHAP_TUONG_TIER_MULTIPLIER[toTk] ?? 1.0,
    linh_nguyen_id: toLnMeta.id,
    linh_nguyen_name: toLnMeta.name_vi,
    linh_nguyen_rarity: toLnMeta.rarity,
    linh_nguyen_qty: lnQty,
    lt_cost: ltCost,
    tt_cost: ttCost,
    stones,
    fodder_count: 0,
  };
}

/**
 * Pure proportional multiplier helper:
 * Scales any existing stat/mechanic value by `(1 + scalePct)`.
 * Example: scaleProportionalStat(1.00, 0.20) === 1.20; scaleProportionalStat(0.10, 0.20) === 0.12.
 */
export function scaleProportionalStat(baseValue, scalePct = 0) {
  const base = Number(baseValue) || 0;
  const pct = Number(scalePct) || 0;
  if (!Number.isFinite(base) || !Number.isFinite(pct) || base <= 0) return Math.max(0, base || 0);
  return base * (1 + Math.max(0, pct));
}

/**
 * Computes active proportional Mini-HAX bonuses from a Pet's Pháp Tướng / Thái Sơ state.
 * - Normal Pháp Tướng: activates ONLY the 1 permanently locked branch (`b1 | b2 | b3`) at `power_pct` (`100..200`).
 * - Thái Sơ (`is_thai_so: true`): activates ALL `3/3` branches (`b1 + b2 + b3`) simultaneously at `power_pct` (`300..400`).
 */
export function computePhapTuongEffects(phapTuong = null) {
  if (!phapTuong || !phapTuong.element) {
    return { active: false, isThaiSo: false, powerPct: 0, tierMult: 1, activeBranches: [], mods: {} };
  }
  const elSlug = normalizeElementSlug(phapTuong.element);
  const branches = PHAP_TUONG_BRANCHES_BY_ELEMENT[elSlug] || [];
  if (!branches.length) {
    return { active: false, isThaiSo: false, powerPct: 0, tierMult: 1, activeBranches: [], mods: {} };
  }

  const isThaiSo = Boolean(phapTuong.is_thai_so || phapTuong.isThaiSo);
  const rawPowerPct = Number(phapTuong.power_pct ?? phapTuong.powerPct ?? (isThaiSo ? THAI_SO_BASE_POWER_PCT : PHAP_TUONG_BASE_POWER_PCT));
  const clampedPowerPct = isThaiSo
    ? Math.max(THAI_SO_BASE_POWER_PCT, Math.min(THAI_SO_MAX_POWER_PCT, rawPowerPct))
    : Math.max(PHAP_TUONG_BASE_POWER_PCT, Math.min(PHAP_TUONG_MAX_BASE_POWER_PCT, rawPowerPct));

  const tierKey = String(phapTuong.tier_key || phapTuong.tierKey || 'common').trim().toLowerCase();
  const tierMult = PHAP_TUONG_TIER_MULTIPLIER[tierKey] ?? 1.0;
  const powerScale = (clampedPowerPct / 100) * tierMult;

  const selectedKeys = isThaiSo
    ? ['b1', 'b2', 'b3']
    : [String(phapTuong.branch_key || phapTuong.branchKey || '')].filter((k) => ['b1', 'b2', 'b3'].includes(k));

  if (selectedKeys.length === 0) {
    return { active: false, isThaiSo, powerPct: 0, tierMult, activeBranches: [], mods: {} };
  }

  const activeBranches = [];
  const mods = {};
  for (const bk of selectedKeys) {
    const br = branches.find((b) => b.branch_key === bk);
    if (!br) continue;
    const val = Number((br.base_rate * powerScale).toFixed(4));
    mods[br.mechanic_key] = (mods[br.mechanic_key] || 0) + val;
    if (br.secondary_mechanic_key && br.secondary_base_rate) {
      const secVal = Number((br.secondary_base_rate * powerScale).toFixed(4));
      mods[br.secondary_mechanic_key] = (mods[br.secondary_mechanic_key] || 0) + secVal;
    }
    activeBranches.push({
      ...br,
      effective_scale_pct: val,
    });
  }

  return {
    active: activeBranches.length > 0,
    isThaiSo,
    elementSlug: elSlug,
    tierKey,
    tierMult,
    powerPct: clampedPowerPct,
    activeBranches,
    mods,
  };
}
