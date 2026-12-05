/**
 * src/data/v23FishPondCatalog.js
 * Danh mục chuẩn Hệ Thống Hồ Nuôi Cá « Linh Ngư Trì » (8 Ô) & /exchange fish (SuMi Ver 2.3 — Track 6):
 * - 8 Ô nuôi (Mở miễn phí Ô #1–2 khi đạt Lv.10+ & total_catches >= 5; mở thêm Ô #3..#8 tổng 116.000 LT + 1.150 Ngư Phù + 6 Vảy Hải Vương)
 * - 3 Loại Thức Ăn Hồ Cá (+35% bán trong /shop SHOP_CONSUMABLES, max_stack: 200, cấm /tangqua)
 * - Bảng tốc độ sinh sản gốc theo bậc hiếm (calibrated cho 1.000 - 12.000 LT/ngày Net + 120 Ngư Phù/ngày Cap)
 * - Quy tắc Bỏ Đói 0..48h tạm ngưng, >48h giảm -25%/24h Thích Nghi -> 0% chết sạch ô (KHÔNG có vacation_mode)
 * Tuyệt đối KHÔNG dùng ký tự emoji Unicode Windows.
 */

import { FISH_BY_ID } from './v22FishingCatalog.js';
import { em } from '../config/emojiHelper.js';

export const POND_MAX_SLOTS = 8;
export const POND_STARTER_FREE_SLOTS = 2;
export const POND_STARTER_MIN_LEVEL = 10;
export const POND_STARTER_MIN_CATCHES = 5;

export const POND_BROODSTOCK_PER_SLOT = 2;
export const POND_MAX_OFFSPRING_PER_SLOT = 6;
export const POND_MAX_FISH_PER_SLOT = POND_BROODSTOCK_PER_SLOT + POND_MAX_OFFSPRING_PER_SLOT;

export const POND_FEED_HOURS_PER_BAG = 24;
export const POND_MAX_FEED_HOURS_PER_SLOT = 72;
export const POND_STARVE_GRACE_HOURS = 48;
export const POND_STARVE_DECAY_PCT_PER_DAY = 25;
export const POND_STARVE_DECAY_PCT_PER_HOUR = POND_STARVE_DECAY_PCT_PER_DAY / 24;

export const POND_ACCLIMATION_INITIAL_PCT = 40;
export const POND_ACCLIMATION_MAX_PCT = 100;
export const POND_ACCLIMATION_RECOVER_PCT_PER_DAY = 30;
export const POND_ACCLIMATION_RECOVER_PCT_PER_HOUR = POND_ACCLIMATION_RECOVER_PCT_PER_DAY / 24;

export const POND_SEASON_MATCH_BONUS_PCT = 15;
export const POND_SEASON_MATCH_MULT = 1 + POND_SEASON_MATCH_BONUS_PCT / 100;

export const POND_EXCHANGE_LT_SELL_MULT = 1.65;
export const POND_EXCHANGE_NP_SELL_MULT = 0.45;
export const POND_EXCHANGE_SHIMMER_MULT = 1.5;
export const POND_EXCHANGE_DAILY_LT_HARD_CAP = 17800;
export const POND_EXCHANGE_DAILY_NP_HARD_CAP = 120;

export const POND_FEED_MAX_STACK = 200;
export const POND_BANNER_FILE = 'assets/cdn_webp/banner_fish_pond.webp';

export const POND_SLOT_UNLOCK_SPECS = [
  { slot_index: 1, req_level: 10, req_catches: 5, cost_lt: 0, cost_np: 0, cost_scales: 0, is_starter_free: true },
  { slot_index: 2, req_level: 10, req_catches: 5, cost_lt: 0, cost_np: 0, cost_scales: 0, is_starter_free: true },
  { slot_index: 3, req_level: 20, req_catches: 5, cost_lt: 3000, cost_np: 20, cost_scales: 0, is_starter_free: false },
  { slot_index: 4, req_level: 35, req_catches: 5, cost_lt: 6000, cost_np: 50, cost_scales: 0, is_starter_free: false },
  { slot_index: 5, req_level: 50, req_catches: 5, cost_lt: 12000, cost_np: 100, cost_scales: 0, is_starter_free: false },
  { slot_index: 6, req_level: 65, req_catches: 5, cost_lt: 20000, cost_np: 180, cost_scales: 0, is_starter_free: false },
  { slot_index: 7, req_level: 80, req_catches: 5, cost_lt: 30000, cost_np: 300, cost_scales: 2, is_starter_free: false },
  { slot_index: 8, req_level: 95, req_catches: 5, cost_lt: 45000, cost_np: 500, cost_scales: 4, is_starter_free: false },
];

export const POND_SLOT_UNLOCK_BY_INDEX = Object.fromEntries(
  POND_SLOT_UNLOCK_SPECS.map((s) => [s.slot_index, s]),
);

/**
 * Tốc độ sinh sản gốc (số cá con/ngày ở 100% Thích Nghi, 1.0x thức ăn, ngoài mùa).
 * Được hiệu chuẩn chặt để:
 * - Ngày 1-2 khởi đầu (2 ô Phàm/Linh + Cám Linh Thảo): ~-150 đến +220 LT/ngày Net
 * - Đầu game (3-4 ô Hồ I-II + Cám Linh Thảo): ~1.000 - 1.800 LT/ngày Net
 * - Trung game (5-6 ô Hồ III-V + Tiên Tảo): ~2.900 - 5.500 LT/ngày Net
 * - Cuối game (8/8 ô Top 4 Vương Giả + Top 4 Thần Thoại + Long Tủy Hoàn): chạm trần 17.800 LT/ngày Gross (~10.200 - 12.096 LT/ngày Net)
 * - Tốc độ thực chiến mỗi ô <= ~5.32 con/ngày để gom 1-2 lần/ngày không chạm trần 6 con/ô.
 */
export const POND_BASE_OFFSPRING_PER_DAY = {
  common: 5.0,
  rare: 5.0,
  epic: 4.4,
  mythic: 3.7,
  sovereign: 3.8,
};

export const POND_FEEDS = [
  {
    feed_id: 'fish_feed_basic',
    item_id: 'fish_feed_basic',
    name: 'Cám Linh Thảo',
    short_name: 'Cám Linh Thảo',
    rarity_key: 'common',
    rarity: 'Phàm Phẩm',
    price: 165,
    max_stack: POND_FEED_MAX_STACK,
    hours_per_bag: POND_FEED_HOURS_PER_BAG,
    max_hours_per_slot: POND_MAX_FEED_HOURS_PER_SLOT,
    file: 'assets/items/fish_feed_basic.webp',
    emoji_key: 'fish_feed_basic',
    tier_effects: {
      common: { speed_mult: 1.0, shimmer_chance: 0 },
      rare: { speed_mult: 1.0, shimmer_chance: 0 },
      epic: { speed_mult: 0.4, shimmer_chance: 0 },
      mythic: { speed_mult: 0, shimmer_chance: 0 },
      sovereign: { speed_mult: 0, shimmer_chance: 0 },
    },
    description:
      'Thức ăn Linh Ngư Trì cơ bản (+24h/túi, trữ tối đa 72h/ô). Phù hợp cá Phàm & Linh Phẩm (1.0x), cá Tiên Phẩm chậm (0.4x), KHÔNG tương thích Thần Thoại & Vương Giả. Mua tại /shop (tối đa 200 túi).',
  },
  {
    feed_id: 'fish_feed_spirit',
    item_id: 'fish_feed_spirit',
    name: 'Tiên Tảo Dưỡng Ngư',
    short_name: 'Tiên Tảo',
    rarity_key: 'epic',
    rarity: 'Tiên Phẩm',
    price: 475,
    max_stack: POND_FEED_MAX_STACK,
    hours_per_bag: POND_FEED_HOURS_PER_BAG,
    max_hours_per_slot: POND_MAX_FEED_HOURS_PER_SLOT,
    file: 'assets/items/fish_feed_spirit.webp',
    emoji_key: 'fish_feed_spirit',
    tier_effects: {
      common: { speed_mult: 1.2, shimmer_chance: 0.08 },
      rare: { speed_mult: 1.2, shimmer_chance: 0.08 },
      epic: { speed_mult: 1.2, shimmer_chance: 0.08 },
      mythic: { speed_mult: 0.7, shimmer_chance: 0.04 },
      sovereign: { speed_mult: 0.35, shimmer_chance: 0.02 },
    },
    description:
      'Thức ăn Linh Ngư Trì bậc Tiên (+24h/túi, trữ tối đa 72h/ô). Phàm/Linh/Tiên: 1.2x + 8% Ánh Kim; Thần Thoại: 0.7x + 4% Ánh Kim; Vương Giả: 0.35x + 2% Ánh Kim. Mua tại /shop (tối đa 200 túi).',
  },
  {
    feed_id: 'fish_feed_mythic',
    item_id: 'fish_feed_mythic',
    name: 'Hồng Mông Long Tủy Hoàn',
    short_name: 'Long Tủy Hoàn',
    rarity_key: 'mythic',
    rarity: 'Thần Thoại',
    price: 950,
    max_stack: POND_FEED_MAX_STACK,
    hours_per_bag: POND_FEED_HOURS_PER_BAG,
    max_hours_per_slot: POND_MAX_FEED_HOURS_PER_SLOT,
    file: 'assets/items/fish_feed_mythic.webp',
    emoji_key: 'fish_feed_mythic',
    tier_effects: {
      common: { speed_mult: 1.4, shimmer_chance: 0.18 },
      rare: { speed_mult: 1.4, shimmer_chance: 0.18 },
      epic: { speed_mult: 1.4, shimmer_chance: 0.18 },
      mythic: { speed_mult: 1.4, shimmer_chance: 0.18 },
      sovereign: { speed_mult: 1.4, shimmer_chance: 0.18 },
    },
    description:
      'Thức ăn Linh Ngư Trì tối thượng (+24h/túi, trữ tối đa 72h/ô). Tăng tốc 1.4x & 18% cơ hội nở cá Ánh Kim (1.5x giá bán) cho MỌI bậc cá từ Phàm Phẩm đến Vương Giả. Mua tại /shop (tối đa 200 túi).',
  },
];

export const POND_FEED_BY_ID = Object.fromEntries(
  POND_FEEDS.map((f) => [f.feed_id, f]),
);

export function getPondFeedEffect(feedId, rarityKey) {
  const feed = POND_FEED_BY_ID[feedId];
  if (!feed) return { speed_mult: 0, shimmer_chance: 0 };
  const rk = String(rarityKey || 'common').toLowerCase();
  return feed.tier_effects[rk] || { speed_mult: 0, shimmer_chance: 0 };
}

export function resolvePondFeedInput(raw) {
  let s = String(raw ?? '').trim();
  if (!s) return null;
  const emojiMatch = s.match(/<a?:([a-zA-Z0-9_]+):\d+>/) || s.match(/^:([a-zA-Z0-9_]+):$/);
  if (emojiMatch) s = emojiMatch[1];

  const lower = s.toLowerCase();
  if (POND_FEED_BY_ID[lower]) return lower;
  if (POND_FEED_BY_ID[`fish_feed_${lower}`]) return `fish_feed_${lower}`;

  const folded = lower
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[«»`"'[\]()_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (folded === 'basic' || folded.includes('cam linh thao') || folded === 'cam') return 'fish_feed_basic';
  if (folded === 'spirit' || folded.includes('tien tao')) return 'fish_feed_spirit';
  if (folded === 'mythic' || folded.includes('long tuy') || folded.includes('hong mong long tuy')) return 'fish_feed_mythic';
  return null;
}

/**
 * Tính đơn giá quy đổi 1 con cá thu hoạch từ Linh Ngư Trì tại /exchange fish.
 * - LT: Math.round(fishMeta.base_lt * 1.65 * (isShimmer ? 1.5 : 1))
 * - Ngư Phù: Math.max(1, Math.round(fishMeta.base_ngu_phu * 0.45 * (isShimmer ? 1.5 : 1)))
 */
export function computePondFishSellUnitPrice(fishOrId, { currency = 'lt', isShimmer = false } = {}) {
  const meta = typeof fishOrId === 'string' ? FISH_BY_ID[fishOrId] : fishOrId;
  if (!meta) return 0;
  const shimmerMult = isShimmer ? POND_EXCHANGE_SHIMMER_MULT : 1;
  if (currency === 'ngu_phu') {
    return Math.max(1, Math.round(Number(meta.base_ngu_phu || 1) * POND_EXCHANGE_NP_SELL_MULT * shimmerMult));
  }
  return Math.max(1, Math.round(Number(meta.base_lt || 1) * POND_EXCHANGE_LT_SELL_MULT * shimmerMult));
}

export function buildShopPondFeedConsumables() {
  return POND_FEEDS.map((f) => ({
    item_id: f.item_id,
    name: f.name,
    category: 'consumable',
    price: f.price,
    max_stack: f.max_stack,
    icon: em(f.emoji_key, em('su_sparkle')),
    file: f.file,
    is_pond_feed: true,
    description: f.description,
  }));
}
