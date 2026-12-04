import { em } from '../config/emojiHelper.js';

export const BET_BETTING_SECONDS = 180;
export const BET_RESULT_COOLDOWN_SECONDS = 30;
export const BET_EPOCH_MS = (BET_BETTING_SECONDS + BET_RESULT_COOLDOWN_SECONDS) * 1000;
export const BET_MIN_WAGER = 50;
export const BET_MAX_WAGER = 5000;
export const BET_CASHOUT_FEE_RATE = 0.05;
export const BET_DAILY_WIN_CHIP_CAP = 5000;
export const BET_PAYOUT_MULTIPLIER = 1.95;

export const BET_BOT_FIGHTERS = [
  { id: 'bot_hoa_ho', name: 'Xích Diễm Yêu Hồ', realm: 'Hóa Thần Trung Kỳ', element: 'Hỏa', basePower: 42000, style: 'Bộc phát thiêu đốt', icon: em('dg_miniboss_1', em('su_fire')) },
  { id: 'bot_bang_phung', name: 'Hàn Sương Băng Phụng', realm: 'Hóa Thần Trung Kỳ', element: 'Băng', basePower: 42500, style: 'Đóng băng khống chế', icon: em('dg_miniboss_2', em('su_ice')) },
  { id: 'bot_loi_long', name: 'Cửu Tiêu Lôi Long', realm: 'Hóa Thần Hậu Kỳ', element: 'Lôi', basePower: 43200, style: 'Xuyên giáp bạo kích', icon: em('dg_miniboss_3', em('su_thunder')) },
  { id: 'bot_huyet_nguyet', name: 'Huyễn Nguyệt Hồ Cơ', realm: 'Hóa Thần Trung Kỳ', element: 'Ám', basePower: 41800, style: 'Né tránh phản kích', icon: em('dg_miniboss_4', em('su_dark')) },
  { id: 'bot_thanh_moc', name: 'Thanh Mộc Kiếm Tôn', realm: 'Hóa Thần Trung Kỳ', element: 'Mộc', basePower: 42100, style: 'Hồi phục bền bỉ', icon: em('su_sword', em('su_sprout')) },
  { id: 'bot_huyen_vu', name: 'Bắc Hải Huyền Vũ', realm: 'Hóa Thần Hậu Kỳ', element: 'Thủy', basePower: 42800, style: 'Khiên dày phản đòn', icon: em('su_shield', em('su_el_thuy')) },
  { id: 'bot_kim_quang', name: 'Thái Bạch Kim Sư', realm: 'Hóa Thần Trung Kỳ', element: 'Kim', basePower: 42400, style: 'Công thủ toàn diện', icon: em('su_crown', em('su_star')) },
  { id: 'bot_tho_ton', name: 'Hậu Thổ Thạch Hoàng', realm: 'Hóa Thần Trung Kỳ', element: 'Thổ', basePower: 41900, style: 'Trấn áp giảm tốc', icon: em('su_gem', em('su_shield')) },
  { id: 'bot_quang_vu', name: 'Thiên Quang Thần Hạc', realm: 'Hợp Thể Sơ Kỳ', element: 'Quang', basePower: 61500, style: 'Áp đảo cảnh giới & Pháp Bảo Thần Thoại', icon: em('dg_boss_1', em('su_sun')) },
  { id: 'bot_ma_de', name: 'U Minh Ma Đế', realm: 'Hợp Thể Sơ Kỳ', element: 'Ám', basePower: 62500, style: 'Áp đảo cảnh giới & Sát thương chuẩn', icon: em('dg_boss_2', em('su_dark')) },
];

export const BET_SHOP_ITEMS = [
  {
    item_id: 'pet_bond_card',
    name: 'Thẻ Thiện Cảm Linh Thú',
    chip_price: 3500,
    daily_limit: 1,
    icon: em('pet_bond_card', em('su_heart')),
    description: '+250đ Thiện Cảm Pet không giới hạn ngày (dùng tại /use). Giới hạn 1 thẻ/ngày.',
  },
  {
    item_id: 'pet_star_stone',
    name: 'Tinh Thạch Nâng Sao (-10%)',
    chip_price: 90,
    daily_limit: 5,
    icon: em('pet_star_stone', em('su_star')),
    description: 'Giảm 10% so với Shop LT (100 LT -> 90 Chip). Giới hạn 5/ngày.',
  },
  {
    item_id: 'enchant_stone',
    name: 'Đá Khắc Ấn (-10%)',
    chip_price: 135,
    daily_limit: 5,
    icon: em('enchant_stone', em('su_gem')),
    description: 'Giảm 10% so với Shop LT (150 LT -> 135 Chip). Giới hạn 5/ngày.',
  },
  {
    item_id: 'gacha_ticket_equip',
    name: 'Vé Rèn Pháp Bảo (-10%)',
    chip_price: 72,
    daily_limit: 5,
    icon: em('gacha_ticket_equip'),
    description: 'Giảm 10% so với Shop LT (80 LT -> 72 Chip). Giới hạn 5/ngày.',
  },
  {
    item_id: 'gacha_ticket_pet',
    name: 'Vé Triệu Hồi Linh Thú (-10%)',
    chip_price: 72,
    daily_limit: 5,
    icon: em('gacha_ticket_pet'),
    description: 'Giảm 10% so với Shop LT (80 LT -> 72 Chip). Giới hạn 5/ngày.',
  },
  {
    item_id: 'gacha_ticket_domain',
    name: 'Vé Khai Mở Linh Vực (-10%)',
    chip_price: 81,
    daily_limit: 5,
    icon: em('gacha_ticket_domain', em('su_gacha_dice')),
    description: 'Giảm 10% so với Shop LT (90 LT -> 81 Chip). Giới hạn 5/ngày.',
  },
  {
    item_id: 'tower_reset_card',
    name: 'Thẻ Reset Lượt Đi Tháp (-10%)',
    chip_price: 180,
    daily_limit: 2,
    icon: em('tower_reset_card'),
    description: 'Giảm 10% so với Shop LT (200 LT -> 180 Chip). Giới hạn 2/ngày.',
  },
  {
    item_id: 'food_survival_pill',
    name: 'Hộ Mệnh Linh Đan (-10%)',
    chip_price: 162,
    daily_limit: 5,
    icon: em('food_survival_pill'),
    description: 'Giảm 10% so với Shop LT (180 LT -> 162 Chip). Giới hạn 5/ngày.',
  },
  {
    item_id: 'food_yield_tea',
    name: 'Tụ Bảo Tiên Trà (-10%)',
    chip_price: 198,
    daily_limit: 5,
    icon: em('food_yield_tea'),
    description: 'Giảm 10% so với Shop LT (220 LT -> 198 Chip). Giới hạn 5/ngày.',
  },
  {
    item_id: 'food_speed_fruit',
    name: 'Ngự Phong Tốc Quả (-10%)',
    chip_price: 225,
    daily_limit: 5,
    icon: em('food_speed_fruit'),
    description: 'Giảm 10% so với Shop LT (250 LT -> 225 Chip). Giới hạn 5/ngày.',
  },
];

export const BET_SHOP_BY_ID = Object.fromEntries(BET_SHOP_ITEMS.map((item) => [item.item_id, item]));
