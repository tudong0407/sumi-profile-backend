/**
 * src/data/v27WishCatalog.js
 * Danh mục chuẩn SuMi Ver 2.7 — /uocnguyen (« Linh Thụ Ước Nguyện & Thả Hoa Đăng »).
 *
 * Quy chuẩn bắt buộc:
 * - TUYỆT ĐỐI KHÔNG chứa raw Unicode pictograph emoji trong mọi chuỗi hiển thị.
 * - KHÔNG gọi `em(...)` ở top-level khi nạp module để tránh chu trình ESM với `emojiHelper.js`.
 * - Bảo toàn tuyệt đối cân bằng PvP & Hồn Nguyên: 0% sức mạnh PvP, 0% `linh_nguyen_hon_nguyen`, 0% `hon_nguyen_dao_tinh`.
 */

export const WISH_CONSTANTS = Object.freeze({
  DAILY_RESET_HOUR_VN: 0,
  DAILY_LT_CAP: 46000, // 5 * 2.000 + 3 * 6.000 + 1 * 18.000 = 46.000 LT/ngày
  SERVER_TREE_THRESHOLD: 50,
  SERVER_BLOOM_DURATION_HOURS: 2,
  SERVER_BLOOM_DURATION_MS: 2 * 3600_000,
  SERVER_RAIN_EXP_PCT: 12,
  SERVER_RAIN_TROC_KHI_REDUCE_PCT: 15,
  MAX_LIFESTYLE_BUFF_HOURS: 12,
  MAX_LIFESTYLE_BUFF_MS: 12 * 3600_000,
  DONG_PHU_INSTANT_VENT_PCT: 18,
  DONOR_BOARD_LIMIT: 20,
});

export const WISH_FORBIDDEN_DROP_IDS = Object.freeze([
  'linh_nguyen_hon_nguyen',
  'hon_nguyen_dao_tinh',
  'pet_star_stone',
  'evo_crystal',
  'enchant_stone',
  'enchant_stone_absolute',
  'abs_enchant_charm',
  'chaos_essence_shard',
  'unique_selector_card',
  'mythic_selector_card',
  'team_tower_reset_card',
  'dungeon_reset_card',
  'tournament_reset_card',
]);

export const WISH_FORBIDDEN_DROP_SET = new Set(WISH_FORBIDDEN_DROP_IDS);

function freezeList(items) {
  return Object.freeze(items.map((x) => Object.freeze({ ...x })));
}

/**
 * 12 Asset Batch 1 ánh xạ 1:1 với SuMi_Ver2_7_Batch1_UocNguyen_12_Prompts.json.
 */
export const V27_WISH_BATCH1_ASSETS = Object.freeze([
  Object.freeze({ id: 'wish_silk_ribbon', emoji_key: 'wish_silk_ribbon', name_vi: 'Dải Lụa Cầu Phúc', sub_category: 'wish_offering', target_rel_path: 'assets/items/wish_silk_ribbon.webp' }),
  Object.freeze({ id: 'wish_sky_lantern', emoji_key: 'wish_sky_lantern', name_vi: 'Hoa Đăng Tiên Giới', sub_category: 'wish_offering', target_rel_path: 'assets/items/wish_sky_lantern.webp' }),
  Object.freeze({ id: 'wish_celestial_lantern', emoji_key: 'wish_celestial_lantern', name_vi: 'Đèn Thiên Hà Chí Tôn', sub_category: 'wish_offering', target_rel_path: 'assets/items/wish_celestial_lantern.webp' }),
  Object.freeze({ id: 'wish_blessing_point', emoji_key: 'wish_blessing_point', name_vi: 'Ấn Ký Phúc Duyên', sub_category: 'wish_currency', target_rel_path: 'assets/badges/wish_blessing_point.webp' }),
  Object.freeze({ id: 'wish_buff_exp', emoji_key: 'wish_buff_exp', name_vi: 'Hương Hoa Tĩnh Tâm', sub_category: 'wish_buff_badge', target_rel_path: 'assets/badges/wish_buff_exp.webp' }),
  Object.freeze({ id: 'wish_buff_explorer', emoji_key: 'wish_buff_explorer', name_vi: 'Thuận Phong Tầm Bảo', sub_category: 'wish_buff_badge', target_rel_path: 'assets/badges/wish_buff_explorer.webp' }),
  Object.freeze({ id: 'wish_buff_fishing', emoji_key: 'wish_buff_fishing', name_vi: 'Ngư Thủy Đồng Điệu', sub_category: 'wish_buff_badge', target_rel_path: 'assets/badges/wish_buff_fishing.webp' }),
  Object.freeze({ id: 'wish_buff_dongphu', emoji_key: 'wish_buff_dongphu', name_vi: 'Thanh Khí Dưỡng Thần', sub_category: 'wish_buff_badge', target_rel_path: 'assets/badges/wish_buff_dongphu.webp' }),
  Object.freeze({ id: 'wish_tree_idle', emoji_key: 'wish_tree_idle', name_vi: 'Linh Thụ Ước Nguyện (Tích Điểm)', sub_category: 'wish_tree_badge', target_rel_path: 'assets/badges/wish_tree_idle.webp' }),
  Object.freeze({ id: 'wish_tree_bloom', emoji_key: 'wish_tree_bloom', name_vi: 'Mưa Hoa Tiên Giới (Nở Hoa 50/50)', sub_category: 'wish_tree_badge', target_rel_path: 'assets/badges/wish_tree_bloom.webp' }),
  Object.freeze({ id: 'frame_hoa_dang_linh_thu', emoji_key: null, name_vi: 'Khung Hoa Đăng Linh Thụ', sub_category: 'wish_avatar_frame', target_rel_path: 'assets/frames/frame_hoa_dang_linh_thu.png' }),
  Object.freeze({ id: 'bg_linh_thu_uoc_nguyen', emoji_key: null, name_vi: 'Linh Thụ Hoa Đăng Dạ Cảnh', sub_category: 'wish_background', target_rel_path: 'assets/backgrounds/bg_linh_thu_uoc_nguyen.png' }),
]);

/**
 * 4 Phúc Lợi Sinh Hoạt (/uocnguyen) — cộng dồn tối đa 12 giờ.
 */
export const WISH_LIFESTYLE_BUFFS = Object.freeze([
  Object.freeze({
    buff_id: 'exp',
    key: 'exp',
    column: 'buff_exp_until',
    emoji_key: 'wish_buff_exp',
    asset_path: 'assets/badges/wish_buff_exp.webp',
    name: 'Hương Hoa Tĩnh Tâm',
    short_name: 'Phúc Lợi EXP',
    effect_value_pct: 10,
    effect_summary: '+10% EXP Chat & Voice',
    description: 'Tăng +10% EXP nhận được từ Chat & Voice (cộng dồn tối đa 12 giờ).',
    aliases: Object.freeze(['exp', 'huong hoa', 'tinh tam', 'chat', 'voice', 'buff_exp']),
  }),
  Object.freeze({
    buff_id: 'explorer',
    key: 'explorer',
    column: 'buff_explorer_until',
    emoji_key: 'wish_buff_explorer',
    asset_path: 'assets/badges/wish_buff_explorer.webp',
    name: 'Thuận Phong Tầm Bảo',
    short_name: 'Phúc Lợi Thám Hiểm',
    effect_value_pct: 12,
    effect_summary: '-12% thời gian /explorer',
    description: 'Rút ngắn -12% thời gian các chuyến /explorer mới khởi hành (cộng dồn tối đa 12 giờ).',
    aliases: Object.freeze(['explorer', 'tham hiem', 'thuan phong', 'tam bao', 'buff_explorer']),
  }),
  Object.freeze({
    buff_id: 'fishing',
    key: 'fishing',
    column: 'buff_fishing_until',
    emoji_key: 'wish_buff_fishing',
    asset_path: 'assets/badges/wish_buff_fishing.webp',
    name: 'Ngư Thủy Đồng Điệu',
    short_name: 'Phúc Lợi Câu Cá',
    effect_value_pct: 12,
    effect_summary: '+12% tỉ lệ cá Hiếm & Thần Thoại (/cauca)',
    description: 'Tăng +12% tỉ lệ gặp cá Hiếm & Thần Thoại khi quăng cần hoặc thu Ngư Lung tại /cauca (cộng dồn tối đa 12 giờ).',
    aliases: Object.freeze(['fishing', 'cau ca', 'cauca', 'ngu thuy', 'buff_fishing']),
  }),
  Object.freeze({
    buff_id: 'dongphu',
    key: 'dongphu',
    column: 'buff_dongphu_until',
    emoji_key: 'wish_buff_dongphu',
    asset_path: 'assets/badges/wish_buff_dongphu.webp',
    name: 'Thanh Khí Dưỡng Thần',
    short_name: 'Phúc Lợi Động Phủ',
    instant_vent_pct: 18,
    effect_value_pct: 12,
    effect_summary: 'Xả ngay -18% Trọc Khí & -12% tốc độ tích Trọc Khí (/dongphu)',
    description: 'Kích hoạt xả ngay -18% Trọc Khí Động Phủ (tối thiểu 0%) và giảm -12% tốc độ tích tụ Trọc Khí khi tu luyện (cộng dồn tối đa 12 giờ).',
    aliases: Object.freeze(['dongphu', 'dong phu', 'thanh khi', 'troc khi', 'buff_dongphu']),
  }),
]);

export const WISH_LIFESTYLE_BUFF_BY_ID = Object.freeze(
  Object.fromEntries(WISH_LIFESTYLE_BUFFS.map((b) => [b.buff_id, b])),
);

/**
 * 3 Nấc Dâng Lễ (/uocnguyen) — 0% PvP, 0% Linh Nguyên HN, 0% Đạo Tinh.
 */
export const WISH_OFFERING_TIERS = Object.freeze([
  Object.freeze({
    tier_id: 'silk_ribbon',
    order: 1,
    item_id: 'wish_silk_ribbon',
    emoji_key: 'wish_silk_ribbon',
    asset_path: 'assets/items/wish_silk_ribbon.webp',
    name: 'Treo Dải Lụa',
    cost_lt: 2000,
    daily_limit: 5,
    counter_col: 'silk_used',
    supports_voucher_item_id: 'wish_silk_ribbon',
    blessing_points: 1,
    tree_points: 1,
    bond_points: 6,
    gift_rolls: 1,
    buff_hours: 0,
    allow_all_round_buff: false,
    records_donor_board: false,
    rarity: 'Linh Phẩm',
    rarity_key: 'rare',
    description: 'Lễ vật Nấc 1 (2.000 LT hoặc 1 Dải Lụa Cầu Phúc Miễn Phí, tối đa 5/ngày): nhận quà tiêu hao sinh hoạt, +1 Phúc Duyên, +6 Thiện Cảm Pet & +1 điểm Linh Thụ.',
    drops: freezeList([
      { item_id: 'food_survival_pill', qty: 1, weight: 0.16, name: 'Hộ Mệnh Linh Đan' },
      { item_id: 'food_yield_tea', qty: 1, weight: 0.14, name: 'Tụ Bảo Tiên Trà' },
      { item_id: 'food_speed_fruit', qty: 1, weight: 0.12, name: 'Ngự Phong Tốc Quả' },
      { item_id: 'farm_growth_med', qty: 1, weight: 0.14, name: 'Thuốc Tăng Trưởng' },
      { item_id: 'farm_yield_starch', qty: 1, weight: 0.12, name: 'Tinh Bột Tăng Sản Lượng' },
      { item_id: 'farm_protect_card', qty: 1, weight: 0.10, name: 'Thẻ Bảo Vệ Cây & Trứng' },
      { item_id: 'bait_ngu_sac', qty: 1, weight: 0.12, name: 'Mồi Linh Quả Ngũ Sắc' },
      { item_id: 'potion_dp_calm_minor', qty: 1, weight: 0.10, name: 'Thanh Tâm Tán' },
    ]),
  }),
  Object.freeze({
    tier_id: 'sky_lantern',
    order: 2,
    item_id: 'wish_sky_lantern',
    emoji_key: 'wish_sky_lantern',
    asset_path: 'assets/items/wish_sky_lantern.webp',
    name: 'Thả Hoa Đăng',
    cost_lt: 6000,
    daily_limit: 3,
    counter_col: 'sky_used',
    supports_voucher_item_id: null,
    blessing_points: 3,
    tree_points: 3,
    bond_points: 0,
    gift_rolls: 1,
    buff_hours: 3,
    allow_all_round_buff: false,
    records_donor_board: false,
    rarity: 'Tiên Phẩm',
    rarity_key: 'epic',
    description: 'Lễ vật Nấc 2 (6.000 LT, tối đa 3/ngày): nhận quà tiêu hao nấc cao, kích hoạt 1 Phúc Lợi sinh hoạt 3 giờ (tự chọn hoặc ngẫu nhiên), +3 Phúc Duyên & +3 điểm Linh Thụ.',
    drops: freezeList([
      { item_id: 'food_speed_fruit', qty: 2, weight: 0.15, name: 'Ngự Phong Tốc Quả' },
      { item_id: 'food_yield_tea', qty: 2, weight: 0.14, name: 'Tụ Bảo Tiên Trà' },
      { item_id: 'farm_auto_card', qty: 1, weight: 0.12, name: 'Thẻ Tự Động Thu/Tưới' },
      { item_id: 'alchemy_protect_card', qty: 1, weight: 0.12, name: 'Thẻ Bảo Vệ Đan' },
      { item_id: 'bait_dan_huong', qty: 2, weight: 0.13, name: 'Mồi Đan Hương Tinh Hoa' },
      { item_id: 'potion_luck_minor', qty: 1, weight: 0.12, name: 'Tiểu Vận Linh Lộ' },
      { item_id: 'potion_dp_calm_major', qty: 1, weight: 0.11, name: 'Tịnh Thế Ngọc Lộ' },
      { item_id: 'potion_dp_slow_aura', qty: 1, weight: 0.11, name: 'Quy Nguyên Bảo Dịch' },
    ]),
  }),
  Object.freeze({
    tier_id: 'celestial_lantern',
    order: 3,
    item_id: 'wish_celestial_lantern',
    emoji_key: 'wish_celestial_lantern',
    asset_path: 'assets/items/wish_celestial_lantern.webp',
    name: 'Dâng Đèn Thiên Hà',
    cost_lt: 18000,
    daily_limit: 1,
    counter_col: 'celestial_used',
    supports_voucher_item_id: null,
    blessing_points: 10,
    tree_points: 10,
    bond_points: 0,
    gift_rolls: 3,
    buff_hours: 6,
    allow_all_round_buff: true,
    records_donor_board: true,
    rarity: 'Thần Thoại',
    rarity_key: 'mythic',
    description: 'Lễ vật Nấc 3 (18.000 LT, tối đa 1/ngày): mở 3 gói quà Hoa Đăng, kích hoạt 6 giờ Phúc Lợi (1 loại tự chọn hoặc Toàn Diện cả 4 loại), +10 Phúc Duyên, +10 điểm Linh Thụ & ghi danh Bảng Công Đức.',
    drops: freezeList([
      { item_id: 'food_speed_fruit', qty: 2, weight: 0.14, name: 'Ngự Phong Tốc Quả' },
      { item_id: 'food_yield_tea', qty: 2, weight: 0.13, name: 'Tụ Bảo Tiên Trà' },
      { item_id: 'farm_auto_card', qty: 1, weight: 0.12, name: 'Thẻ Tự Động Thu/Tưới' },
      { item_id: 'alchemy_protect_card', qty: 1, weight: 0.10, name: 'Thẻ Bảo Vệ Đan' },
      { item_id: 'bait_dan_huong', qty: 2, weight: 0.13, name: 'Mồi Đan Hương Tinh Hoa' },
      { item_id: 'potion_luck_minor', qty: 1, weight: 0.12, name: 'Tiểu Vận Linh Lộ' },
      { item_id: 'potion_dp_calm_major', qty: 1, weight: 0.11, name: 'Tịnh Thế Ngọc Lộ' },
      { item_id: 'potion_dp_slow_aura', qty: 1, weight: 0.08, name: 'Quy Nguyên Bảo Dịch' },
      { item_id: 'potion_luck_major', qty: 1, weight: 0.07, name: 'Thiên Cơ Thụy Lộ' },
    ]),
  }),
]);

export const WISH_OFFERING_BY_ID = Object.freeze(
  Object.fromEntries(WISH_OFFERING_TIERS.map((t) => [t.tier_id, t])),
);

/**
 * Bể quà [Hái Lộc Linh Thụ] khi Cây Server chạm 50/50 (1 lần/ngày cho người có đóng góp trong ngày).
 * Thuần tiện ích sinh hoạt & Linh Quả/tiêu hao không PvP.
 */
export const WISH_BLOOM_LOOT_POOL = freezeList([
  { item_id: 'food_yield_tea', qty: 2, weight: 0.18, name: 'Tụ Bảo Tiên Trà' },
  { item_id: 'food_speed_fruit', qty: 2, weight: 0.16, name: 'Ngự Phong Tốc Quả' },
  { item_id: 'farm_growth_med', qty: 2, weight: 0.16, name: 'Thuốc Tăng Trưởng' },
  { item_id: 'farm_yield_starch', qty: 2, weight: 0.16, name: 'Tinh Bột Tăng Sản Lượng' },
  { item_id: 'potion_dp_calm_major', qty: 1, weight: 0.14, name: 'Tịnh Thế Ngọc Lộ' },
  { item_id: 'bait_dan_huong', qty: 2, weight: 0.12, name: 'Mồi Đan Hương Tinh Hoa' },
  { item_id: 'potion_luck_minor', qty: 1, weight: 0.08, name: 'Tiểu Vận Linh Lộ' },
]);

export const WISH_BLOOM_BONUS_REWARDS = Object.freeze({
  blessing_points: 2,
  linh_thach: 600,
  farm_essence: 4,
});

/**
 * 3 Danh hiệu độc quyền Quầy Đổi Phúc Duyên (25 / 60 / 120 Phúc Duyên).
 */
export const WISH_TITLES = Object.freeze([
  Object.freeze({
    title_id: 'wish_title_hoa_dang',
    shop_id: 'wish_title_hoa_dang',
    name: 'Danh Hiệu: Thắp Sáng Hoa Đăng',
    title_label: 'Thắp Sáng Hoa Đăng',
    cost_points: 25,
    rarity: 'Linh Phẩm',
    rarity_key: 'rare',
    emoji_key: 'wish_sky_lantern',
    description: 'Danh hiệu độc quyền bậc 1 của Quầy Đổi Phúc Duyên (/uocnguyen), hiển thị trang nhã trên /profile.',
  }),
  Object.freeze({
    title_id: 'wish_title_van_nhan_nguyen',
    shop_id: 'wish_title_van_nhan_nguyen',
    name: 'Danh Hiệu: Vạn Nhân Nguyện Đắc',
    title_label: 'Vạn Nhân Nguyện Đắc',
    cost_points: 60,
    rarity: 'Tiên Phẩm',
    rarity_key: 'epic',
    emoji_key: 'wish_blessing_point',
    description: 'Danh hiệu độc quyền bậc 2 của Quầy Đổi Phúc Duyên (/uocnguyen), lưu giữ vĩnh viễn và đổi dùng tùy ý.',
  }),
  Object.freeze({
    title_id: 'wish_title_linh_thu_chi_ton',
    shop_id: 'wish_title_linh_thu_chi_ton',
    name: 'Danh Hiệu: Linh Thụ Chí Tôn Hộ Mệnh',
    title_label: 'Linh Thụ Chí Tôn Hộ Mệnh',
    cost_points: 120,
    rarity: 'Thần Thoại',
    rarity_key: 'mythic',
    emoji_key: 'wish_tree_bloom',
    description: 'Danh hiệu chí tôn bậc 3 của Linh Thụ Ước Nguyện (/uocnguyen), biểu tượng công đức chiếu sáng Tiên Giới.',
  }),
]);

export const WISH_TITLE_BY_ID = Object.freeze(
  Object.fromEntries(WISH_TITLES.map((t) => [t.title_id, t])),
);

/**
 * Trang Trí Độc Quyền từ Batch 1 để đăng ký vào AVATAR_FRAMES & BACKGROUND_CATALOG.
 */
export const V27_WISH_AVATAR_FRAMES = Object.freeze([
  Object.freeze({
    frame_id: 'frame_hoa_dang_linh_thu',
    name: 'Khung Hoa Đăng Linh Thụ',
    rarity: 'Thần Thoại',
    rarity_key: 'mythic',
    price: 0,
    blessing_price: 140,
    token_required: false,
    source: 'uocnguyen_shop',
    exp_bonus_pct: 12,
    lt_bonus_pct: 12,
    file: 'assets/frames/frame_hoa_dang_linh_thu.png',
    unlock_desc: 'Đổi tại Quầy Đổi Phúc Duyên (/uocnguyen) với 140 Phúc Duyên.',
    description: 'Khung Avatar Độc Quyền của Linh Thụ Ước Nguyện (/uocnguyen): +12% EXP Chat/Voice & +12% LT /daily + /job.',
  }),
]);

export const V27_WISH_BACKGROUNDS = Object.freeze([
  Object.freeze({
    bg_id: 'bg_linh_thu_uoc_nguyen',
    name: 'Linh Thụ Hoa Đăng Dạ Cảnh',
    rarity: 'Tiên Phẩm',
    rarity_key: 'epic',
    price: 0,
    blessing_price: 90,
    source: 'uocnguyen_shop',
    file: 'backgrounds/bg_linh_thu_uoc_nguyen.png',
    available: true,
    unlock_desc: 'Đổi tại Quầy Đổi Phúc Duyên (/uocnguyen) với 90 Phúc Duyên.',
    description: 'Đạo Cảnh Ảnh Nền /profile Độc Quyền đổi tại Quầy Đổi Phúc Duyên (/uocnguyen) với 90 Phúc Duyên.',
  }),
]);

/**
 * Phiếu Treo Dải Lụa Miễn Phí (quà gói /updates Ver 2.7 hoặc sự kiện, không bán trong Shop).
 */
export const WISH_SILK_RIBBON_VOUCHER = Object.freeze({
  item_id: 'wish_silk_ribbon',
  name: 'Dải Lụa Cầu Phúc Miễn Phí',
  category: 'consumable',
  price: 0,
  max_stack: 20,
  usable: true,
  is_wish_voucher: true,
  emoji_key: 'wish_silk_ribbon',
  file: 'assets/items/wish_silk_ribbon.webp',
  description: 'Lễ vật miễn phí dùng tại /uocnguyen hoặc /use để Treo Dải Lụa (tiết kiệm 2.000 LT): nhận quà tiêu hao sinh hoạt, +1 Phúc Duyên, +6 Thiện Cảm Pet & +1 điểm Linh Thụ.',
});

/**
 * Danh mục đầy đủ Quầy Đổi Phúc Duyên (3 Danh hiệu + 1 Đạo Cảnh + 1 Khung Avatar + 5 Vật phẩm tiện ích 1/tuần).
 */
export const WISH_BLESSING_SHOP_ITEMS = Object.freeze([
  ...WISH_TITLES.map((t) => Object.freeze({
    shop_id: t.title_id,
    kind: 'title',
    title_id: t.title_id,
    title_label: t.title_label,
    name: t.name,
    cost_points: t.cost_points,
    weekly_limit: null,
    one_time: true,
    rarity: t.rarity,
    rarity_key: t.rarity_key,
    emoji_key: t.emoji_key,
    description: t.description,
  })),
  Object.freeze({
    shop_id: 'bg_linh_thu_uoc_nguyen',
    kind: 'background',
    bg_id: 'bg_linh_thu_uoc_nguyen',
    name: 'Đạo Cảnh: Linh Thụ Hoa Đăng Dạ Cảnh',
    cost_points: 90,
    weekly_limit: null,
    one_time: true,
    rarity: 'Tiên Phẩm',
    rarity_key: 'epic',
    emoji_key: 'wish_tree_idle',
    asset_path: 'assets/backgrounds/bg_linh_thu_uoc_nguyen.png',
    description: 'Đạo Cảnh Ảnh Nền /profile Độc Quyền của Linh Thụ Ước Nguyện (mở khóa vĩnh viễn).',
  }),
  Object.freeze({
    shop_id: 'frame_hoa_dang_linh_thu',
    kind: 'frame',
    frame_id: 'frame_hoa_dang_linh_thu',
    name: 'Khung Avatar: Hoa Đăng Linh Thụ',
    cost_points: 140,
    weekly_limit: null,
    one_time: true,
    rarity: 'Thần Thoại',
    rarity_key: 'mythic',
    emoji_key: 'wish_tree_bloom',
    asset_path: 'assets/frames/frame_hoa_dang_linh_thu.png',
    description: 'Khung Avatar Độc Quyền Hoa Đăng Linh Thụ (+12% EXP & +12% LT /daily + /job, mở khóa vĩnh viễn).',
  }),
  Object.freeze({
    shop_id: 'team_tower_reset_card',
    kind: 'consumable',
    item_id: 'team_tower_reset_card',
    qty: 1,
    name: 'Thẻ Tẩy Tủy Tam Thú',
    cost_points: 14,
    weekly_limit: 1,
    one_time: false,
    rarity: 'Tiên Phẩm',
    rarity_key: 'epic',
    emoji_key: 'team_tower_reset_card',
    description: 'Cộng +5 lượt khiêu chiến Tam Thú Thần Tháp trong ngày (giới hạn đổi 1/tuần).',
  }),
  Object.freeze({
    shop_id: 'dungeon_reset_card',
    kind: 'consumable',
    item_id: 'dungeon_reset_card',
    qty: 1,
    name: 'Thẻ Khai Mở Bí Cảnh',
    cost_points: 16,
    weekly_limit: 1,
    one_time: false,
    rarity: 'Tiên Phẩm',
    rarity_key: 'epic',
    emoji_key: 'dungeon_reset_card',
    description: 'Cộng +1 lượt Bí Cảnh Cổ Mộ (/dungeon) trong ngày (giới hạn đổi 1/tuần).',
  }),
  Object.freeze({
    shop_id: 'tournament_reset_card',
    kind: 'consumable',
    item_id: 'tournament_reset_card',
    qty: 1,
    name: 'Thẻ Chiêu Chiến Vạn Giới',
    cost_points: 20,
    weekly_limit: 1,
    one_time: false,
    rarity: 'Thần Thoại',
    rarity_key: 'mythic',
    emoji_key: 'tournament_reset_card',
    description: 'Cộng +1 lượt Đấu Trường Vạn Giới (/tournament) trong ngày (giới hạn đổi 1/tuần).',
  }),
  Object.freeze({
    shop_id: 'abs_enchant_charm',
    kind: 'consumable',
    item_id: 'abs_enchant_charm',
    qty: 1,
    name: 'Bùa Khắc Ấn Tuyệt Đối',
    cost_points: 12,
    weekly_limit: 1,
    one_time: false,
    rarity: 'Tiên Phẩm',
    rarity_key: 'epic',
    emoji_key: 'abs_enchant_charm',
    description: 'Tăng +20% tỉ lệ rơi Thiên Đạo Tuyệt Ấn Thạch cho 5 chuyến /explorer (giới hạn đổi 1/tuần).',
  }),
  Object.freeze({
    shop_id: 'enchant_stone_absolute',
    kind: 'consumable',
    item_id: 'enchant_stone_absolute',
    qty: 1,
    name: 'Thiên Đạo Tuyệt Ấn Thạch',
    cost_points: 24,
    weekly_limit: 1,
    one_time: false,
    rarity: 'Thần Thoại',
    rarity_key: 'mythic',
    emoji_key: 'enchant_stone_absolute',
    description: 'Đảm bảo Khắc Ấn thành công 100% ở mọi bậc D đến S (giới hạn đổi 1/tuần).',
  }),
]);

export const WISH_BLESSING_SHOP_BY_ID = Object.freeze(
  Object.fromEntries(WISH_BLESSING_SHOP_ITEMS.map((item) => [item.shop_id, item])),
);

function normalizeLookupText(raw = '') {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim();
}

export function resolveWishOfferingTier(rawTier) {
  const raw = String(rawTier || '').trim();
  if (!raw) return null;
  if (WISH_OFFERING_BY_ID[raw]) return WISH_OFFERING_BY_ID[raw];
  const folded = normalizeLookupText(raw);
  if (['1', 'ribbon', 'silk', 'silk_ribbon', 'wish_silk_ribbon', 'dai lua', 'treo dai lua'].includes(folded) || folded.includes('dai lua') || folded.includes('silk')) {
    return WISH_OFFERING_BY_ID.silk_ribbon;
  }
  if (['2', 'sky', 'lantern', 'sky_lantern', 'wish_sky_lantern', 'hoa dang', 'tha hoa dang'].includes(folded) || folded.includes('hoa dang') || folded.includes('sky')) {
    return WISH_OFFERING_BY_ID.sky_lantern;
  }
  if (['3', 'celestial', 'thien ha', 'celestial_lantern', 'wish_celestial_lantern', 'den thien ha', 'dang den'].includes(folded) || folded.includes('thien ha') || folded.includes('celestial')) {
    return WISH_OFFERING_BY_ID.celestial_lantern;
  }
  return null;
}

export function resolveWishBuffType(rawBuff) {
  const raw = String(rawBuff || '').trim();
  if (!raw) return null;
  if (WISH_LIFESTYLE_BUFF_BY_ID[raw]) return raw;
  const folded = normalizeLookupText(raw);
  if (['all', 'all_round', 'all-round', 'toan dien', 'tat ca', 'all_buffs'].includes(folded)) {
    return 'all';
  }
  for (const b of WISH_LIFESTYLE_BUFFS) {
    if (b.buff_id === folded || b.aliases.some((alias) => folded === alias || folded.includes(alias))) {
      return b.buff_id;
    }
  }
  return null;
}

export function resolveWishTitleMeta(rawTitleId) {
  const raw = String(rawTitleId || '').trim();
  if (!raw) return null;
  if (WISH_TITLE_BY_ID[raw]) return WISH_TITLE_BY_ID[raw];
  const folded = normalizeLookupText(raw);
  return WISH_TITLES.find(
    (t) => normalizeLookupText(t.title_id) === folded
      || normalizeLookupText(t.title_label) === folded
      || normalizeLookupText(t.name).includes(folded),
  ) || null;
}

export function resolveWishShopItem(rawShopId) {
  const raw = String(rawShopId || '').trim();
  if (!raw) return null;
  if (WISH_BLESSING_SHOP_BY_ID[raw]) return WISH_BLESSING_SHOP_BY_ID[raw];
  const folded = normalizeLookupText(raw);
  return WISH_BLESSING_SHOP_ITEMS.find(
    (item) => normalizeLookupText(item.shop_id) === folded
      || normalizeLookupText(item.name) === folded
      || normalizeLookupText(item.item_id || '') === folded
      || normalizeLookupText(item.title_label || '') === folded,
  ) || null;
}
