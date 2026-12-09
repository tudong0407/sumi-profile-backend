/**
 * src/data/v26DongPhuCatalog.js
 * Danh mục chuẩn SuMi Ver 2.6 — Động Phủ Tiên Khí (/dongphu), Linh Dược Tab 8 (/shop)
 * & Tổ Hợp 4 Minigame Linh Thú (/thutrieu).
 *
 * Quy chuẩn bắt buộc:
 * - TUYỆT ĐỐI KHÔNG chứa raw Unicode emoji trong mọi chuỗi hiển thị Bot/Embed/Wiki (chỉ riêng `channelName` của Discord Voice Room mang ký hiệu trang trí tên kênh).
 * - Không gọi `em(...)` ở top-level khi nạp module để triệt tiêu 100% chu trình khởi tạo ESM với `emojiHelper.js`.
 */

import { em } from '../config/emojiHelper.js';

export const DONG_PHU_CONSTANTS = Object.freeze({
  RENT_PRICE_LT: 18000,
  RENT_DAYS: 7,
  MAX_RENT_ACCUMULATED_DAYS: 28,
  SWITCH_FEE_LT: 3000,

  PHASE_SPLIT_MINUTES: 480,
  GRACE_RECONNECT_MINUTES: 15,

  SPECIALTY_DROP_MINUTES: 120,
  LINH_TRIEU_DROP_MINUTES: 80,
  LINH_TRIEU_LT_MULT: 1.25,

  MAX_UNCLAIMED_LT: 25000,
  MAX_UNCLAIMED_ITEMS: 30,

  FREE_RESONANCE_CAP_PCT: 0.37,
  OVERDRIVE_BONUS_PCT: 0.20,
  OVERDRIVE_TROC_KHI_MULT: 1.25,
  SLOW_AURA_TROC_KHI_MULT: 0.70,

  ELEM_SYNERGY_LT_PCT: 0.10,
  ELEM_SYNERGY_TROC_KHI_MULT: 0.85,

  PEER_BONUS_PER_USER_PCT: 0.03,
  PEER_BONUS_CAP_PCT: 0.12,

  MINIGAME_BUFF_LT_PCT: 0.10,
  MINIGAME_BUFF_HOURS: 2,
  MINIGAME_BUFF_MAX_HOURS: 6,
  MINIGAME_VENT_PCT: 18,

  OFF_VOICE_DECAY_PCT_PER_HOUR: 20,

  OVERFLOW_LT_BURN_RATIO: 0.25,
  OVERFLOW_PET_DISCONTENT_ADD: 25,
  OVERFLOW_LUCK_PENALTY_PCT: 15,
  OVERFLOW_LUCK_DEBUFF_HOURS: 2,
  OVERFLOW_LOCKOUT_MINUTES: 30,
  OVERFLOW_RESET_TROC_KHI_PCT: 40,
  SHIELD_SAVE_TROC_KHI_PCT: 75,

  ASSIST_REDUCE_PCT: 10,
  ASSIST_MIN_TARGET_PCT: 15,
  ASSIST_REWARD_LT: 80,
  ASSIST_REWARD_BOND: 15,
  ASSIST_COOLDOWN_MINUTES: 60,
  ASSIST_GIVE_DAILY_MAX: 5,
  ASSIST_RECEIVE_DAILY_MAX: 3,
});

export const TROC_KHI_CAPACITY_MINUTES_BY_TIER = Object.freeze({
  solo: 180,
  common: 240,
  rare: 300,
  epic: 360,
  mythic: 450,
  unique_supreme: 540,
  evolved_supreme: 630,
  hon_nguyen: 720,
});

function freezeDrops(drops) {
  return Object.freeze(drops.map((d) => Object.freeze({ ...d })));
}

export const DONG_PHU_CHAMBERS = Object.freeze([
  Object.freeze({
    chamber_id: 'dp_1_thanh_van',
    id: 'dp_1_thanh_van',
    order: 1,
    name: 'Thanh Vân Linh Tuyền',
    channelName: '⸤🌱⸣・thanh-vân-linh-tuyền',
    channelSlug: 'thanh-vân-linh-tuyền',
    group: 'short',
    groupLabel: 'Tốc Tu (0–8h mạnh)',
    rateFirst8h: 420,
    rateAfter8h: 220,
    elements: Object.freeze(['Mộc', 'Thủy']),
    emoji_key: 'dp_1_thanh_van',
    file: 'assets/dong_phu/dp_1_thanh_van.webp',
    description: 'Suối linh tuyền Mộc • Thủy thanh lọc kinh mạch, tối ưu phiên tọa thiền ngắn 0–8h kèm lương thảo Thám Hiểm (/explorer).',
    specialtySummary: '40% Hộ Mệnh Linh Đan • 35% Tụ Bảo Tiên Trà • 25% Ngự Phong Tốc Quả',
    drops: freezeDrops([
      { item_id: 'food_survival_pill', qty: 1, weight: 0.40 },
      { item_id: 'food_yield_tea', qty: 1, weight: 0.35 },
      { item_id: 'food_speed_fruit', qty: 1, weight: 0.25 },
    ]),
  }),
  Object.freeze({
    chamber_id: 'dp_2_than_nong',
    id: 'dp_2_than_nong',
    order: 2,
    name: 'Thần Nông Bách Thảo Cốc',
    channelName: '⸤🌾⸣・thần-nông-bách-thảo',
    channelSlug: 'thần-nông-bách-thảo',
    group: 'short',
    groupLabel: 'Tốc Tu (0–8h mạnh)',
    rateFirst8h: 420,
    rateAfter8h: 220,
    elements: Object.freeze(['Mộc', 'Thổ']),
    emoji_key: 'dp_2_than_nong',
    file: 'assets/dong_phu/dp_2_than_nong.webp',
    description: 'Thung lũng bách thảo Mộc • Thổ trù phú linh dược canh tác, tối ưu phiên ngắn 0–8h kèm phụ trợ Nông Trại (/farm).',
    specialtySummary: '48% Thẻ Bảo Vệ Cây • 24% Thuốc Tăng Trưởng • 23% Tinh Bột Sản Lượng • 5% Thẻ Auto 24h',
    drops: freezeDrops([
      { item_id: 'farm_protect_card', qty: 1, weight: 0.48 },
      { item_id: 'farm_growth_med', qty: 1, weight: 0.24 },
      { item_id: 'farm_yield_starch', qty: 1, weight: 0.23 },
      { item_id: 'farm_auto_card', qty: 1, weight: 0.05 },
    ]),
  }),
  Object.freeze({
    chamber_id: 'dp_3_tu_tieu',
    id: 'dp_3_tu_tieu',
    order: 3,
    name: 'Tử Tiêu Lôi Trì',
    channelName: '⸤⚡⸣・tử-tiêu-lôi-trì',
    channelSlug: 'tử-tiêu-lôi-trì',
    group: 'short',
    groupLabel: 'Tốc Tu (0–8h mạnh)',
    rateFirst8h: 420,
    rateAfter8h: 220,
    elements: Object.freeze(['Lôi', 'Kim']),
    emoji_key: 'dp_3_tu_tieu',
    file: 'assets/dong_phu/dp_3_tu_tieu.webp',
    description: 'Hồ thiên lôi Lôi • Kim rèn giũa thần binh, tối ưu phiên ngắn 0–8h kèm đá nâng sao, đá khắc ấn và vé triệu hồi.',
    specialtySummary: '38% Tinh Thạch Nâng Sao x2 • 32% Đá Khắc Ấn • 15% Vé Pháp Bảo • 15% Vé Linh Thú',
    drops: freezeDrops([
      { item_id: 'pet_star_stone', qty: 2, weight: 0.38 },
      { item_id: 'enchant_stone', qty: 1, weight: 0.32 },
      { item_id: 'gacha_ticket_equip', qty: 1, weight: 0.15 },
      { item_id: 'gacha_ticket_pet', qty: 1, weight: 0.15 },
    ]),
  }),
  Object.freeze({
    chamber_id: 'dp_4_luu_ly',
    id: 'dp_4_luu_ly',
    order: 4,
    name: 'Lưu Ly Tinh Hà Đài',
    channelName: '⸤✨⸣・lưu-ly-tinh-hà',
    channelSlug: 'lưu-ly-tinh-hà',
    group: 'short',
    groupLabel: 'Tốc Tu (0–8h mạnh)',
    rateFirst8h: 420,
    rateAfter8h: 220,
    elements: Object.freeze(['Quang', 'Hư Không']),
    emoji_key: 'dp_4_luu_ly',
    file: 'assets/dong_phu/dp_4_luu_ly.webp',
    description: 'Đài quan tinh Quang • Hư Không hội tụ tinh quang, tối ưu phiên ngắn 0–8h kèm vé Linh Vực, thức ăn Linh Ngư Trì và bình Khí Vận.',
    specialtySummary: '38% Vé Linh Vực • 32% Cám Tiên Tảo • 20% Cám Long Tủy • 10% Tiểu Vận Linh Lộ',
    drops: freezeDrops([
      { item_id: 'gacha_ticket_domain', qty: 1, weight: 0.38 },
      { item_id: 'fish_feed_spirit', qty: 1, weight: 0.32 },
      { item_id: 'fish_feed_mythic', qty: 1, weight: 0.20 },
      { item_id: 'potion_luck_minor', qty: 1, weight: 0.10 },
    ]),
  }),
  Object.freeze({
    chamber_id: 'dp_5_xich_diem',
    id: 'dp_5_xich_diem',
    order: 5,
    name: 'Xích Diễm Đan Hỏa Động',
    channelName: '⸤🔥⸣・xích-diễm-đan-động',
    channelSlug: 'xích-diễm-đan-động',
    group: 'long',
    groupLabel: 'Bế Quan (>8h bứt phá)',
    rateFirst8h: 200,
    rateAfter8h: 400,
    elements: Object.freeze(['Hỏa', 'Thổ']),
    emoji_key: 'dp_5_xich_diem',
    file: 'assets/dong_phu/dp_5_xich_diem.webp',
    description: 'Động mạch địa tâm Hỏa • Thổ bứt phá sản lượng sau mốc 8h bế quan, rơi kèm phụ trợ Luyện Đan, Tháp Đơn và Tịnh Thế Ngọc Lộ.',
    specialtySummary: '46% Thẻ Bảo Vệ Đan • 34% Thẻ Reset Tháp • 14% Cá Nướng Hoàng Kim • 6% Tịnh Thế Ngọc Lộ',
    drops: freezeDrops([
      { item_id: 'alchemy_protect_card', qty: 1, weight: 0.46 },
      { item_id: 'tower_reset_card', qty: 1, weight: 0.34 },
      { item_id: 'dish_hoang_kim_ca_nuong', qty: 1, weight: 0.14 },
      { item_id: 'potion_dp_calm_major', qty: 1, weight: 0.06 },
    ]),
  }),
  Object.freeze({
    chamber_id: 'dp_6_huyen_bang',
    id: 'dp_6_huyen_bang',
    order: 6,
    name: 'Huyền Băng Trấn Tháp Cung',
    channelName: '⸤❄️⸣・huyền-băng-trấn-tháp',
    channelSlug: 'huyền-băng-trấn-tháp',
    group: 'long',
    groupLabel: 'Bế Quan (>8h bứt phá)',
    rateFirst8h: 200,
    rateAfter8h: 400,
    elements: Object.freeze(['Thủy', 'Quang']),
    emoji_key: 'dp_6_huyen_bang',
    file: 'assets/dong_phu/dp_6_huyen_bang.webp',
    description: 'Cung điện băng tuyết Thủy • Quang ngưng tụ hàn nguyên sâu sau 8h bế quan, rơi kèm thẻ Tháp Đơn, Đá Khắc Ấn, Thẻ Thiện Cảm và Tam Thú.',
    specialtySummary: '48% Thẻ Reset Tháp • 28% Đá Khắc Ấn x2 • 14% Thẻ Thiện Cảm • 10% Thẻ Tẩy Tủy Tam Thú',
    drops: freezeDrops([
      { item_id: 'tower_reset_card', qty: 1, weight: 0.48 },
      { item_id: 'enchant_stone', qty: 2, weight: 0.28 },
      { item_id: 'pet_bond_card', qty: 1, weight: 0.14 },
      { item_id: 'team_tower_reset_card', qty: 1, weight: 0.10 },
    ]),
  }),
  Object.freeze({
    chamber_id: 'dp_7_u_minh',
    id: 'dp_7_u_minh',
    order: 7,
    name: 'U Minh Huyết Nguyệt Cốc',
    channelName: '⸤🌙⸣・u-minh-huyết-nguyệt',
    channelSlug: 'u-minh-huyết-nguyệt',
    group: 'long',
    groupLabel: 'Bế Quan (>8h bứt phá)',
    rateFirst8h: 200,
    rateAfter8h: 400,
    elements: Object.freeze(['Ám', 'Hỏa']),
    emoji_key: 'dp_7_u_minh',
    file: 'assets/dong_phu/dp_7_u_minh.webp',
    description: 'Thâm cốc huyết nguyệt Ám • Hỏa đại thành sau 8h bế quan, rơi kèm tốc quả, hoàn hồn lộ, Thiên Cơ Thụy Lộ và Thẻ Bí Cảnh.',
    specialtySummary: '45% Ngự Phong Tốc Quả x2 • 27% Cửu Chuyển Hoàn Hồn Lộ • 18% Thiên Cơ Thụy Lộ • 10% Thẻ Bí Cảnh',
    drops: freezeDrops([
      { item_id: 'food_speed_fruit', qty: 2, weight: 0.45 },
      { item_id: 'explorer_revive_elixir', qty: 1, weight: 0.27 },
      { item_id: 'potion_luck_major', qty: 1, weight: 0.18 },
      { item_id: 'dungeon_reset_card', qty: 1, weight: 0.10 },
    ]),
  }),
  Object.freeze({
    chamber_id: 'dp_8_thai_hu',
    id: 'dp_8_thai_hu',
    order: 8,
    name: 'Thái Hư Hỗn Độn Điện',
    channelName: '⸤🌌⸣・thái-hư-hỗn-độn',
    channelSlug: 'thái-hư-hỗn-độn',
    group: 'long',
    groupLabel: 'Bế Quan (>8h bứt phá)',
    rateFirst8h: 200,
    rateAfter8h: 400,
    elements: Object.freeze(['Hư Không', 'Ám', 'Hỗn Độn']),
    emoji_key: 'dp_8_thai_hu',
    file: 'assets/dong_phu/dp_8_thai_hu.webp',
    description: 'Đại điện Thái Hư Hư Không • Ám • Hỗn Độn bùng nổ linh khí sau 8h bế quan, chuyên rơi Vé Cầu Trấn (/quaytran) và Bùa Khắc Ấn Tuyệt Đối.',
    specialtySummary: '52% Vé Cầu Trấn x2 • 33% Đá Khắc Ấn x2 • 13.5% Vé Cầu Trấn x4 • 1.5% Bùa Khắc Ấn Tuyệt Đối',
    drops: freezeDrops([
      { item_id: 've_cau_tran', qty: 2, weight: 0.52 },
      { item_id: 'enchant_stone', qty: 2, weight: 0.33 },
      { item_id: 've_cau_tran', qty: 4, weight: 0.135 },
      { item_id: 'abs_enchant_charm', qty: 1, weight: 0.015 },
    ]),
  }),
]);

export const DONG_PHU_BY_ID = Object.freeze(
  Object.fromEntries(DONG_PHU_CHAMBERS.map((c) => [c.chamber_id, c])),
);

const LINH_TRIEU_PERMUTATION = Object.freeze([0, 5, 2, 7, 1, 4, 3, 6]);
const VN_UTC_OFFSET_MS = 7 * 3600_000;
const LINH_TRIEU_WINDOW_MS = 4 * 3600_000;

/**
 * Xoay vòng Kỳ Ngộ Linh Triều mỗi 4 giờ UTC+7 (00h / 04h / 08h / 12h / 16h / 20h),
 * dùng hoán vị [0, 5, 2, 7, 1, 4, 3, 6] để mỗi 32h cả 8 Động Phủ đều nhận đúng 1 lượt và luân phiên Map Ngắn ↔ Map Dài.
 */
export function getActiveLinhTrieuChamber(now = new Date()) {
  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  const slotIdx = Math.floor((safeNowMs + VN_UTC_OFFSET_MS) / LINH_TRIEU_WINDOW_MS);
  const permPos = ((slotIdx % 8) + 8) % 8;
  const chamberIndex = LINH_TRIEU_PERMUTATION[permPos];
  const chamber = DONG_PHU_CHAMBERS[chamberIndex];

  const startsAtMs = slotIdx * LINH_TRIEU_WINDOW_MS - VN_UTC_OFFSET_MS;
  const endsAtMs = (slotIdx + 1) * LINH_TRIEU_WINDOW_MS - VN_UTC_OFFSET_MS;
  const vnStart = new Date(startsAtMs + VN_UTC_OFFSET_MS);
  const datePart = vnStart.toISOString().slice(0, 10);
  const hourPart = String(vnStart.getUTCHours()).padStart(2, '0');
  const slotKey = `${datePart}_H${hourPart}`;

  return {
    slotIdx,
    slotKey,
    chamberId: chamber.chamber_id,
    chamber,
    startsAtIso: new Date(startsAtMs).toISOString(),
    endsAtIso: new Date(endsAtMs).toISOString(),
  };
}

function makeDongPhuPotion(spec) {
  const obj = {
    item_id: spec.item_id,
    name: spec.name,
    category: 'consumable',
    shop_category: 'potions',
    is_dong_phu_potion: true,
    usable: true,
    price: spec.price,
    daily_limit: spec.daily_limit,
    max_stack: spec.max_stack,
    rarity: spec.rarity,
    rarity_key: spec.rarity_key,
    effect_kind: spec.effect_kind,
    ...(spec.vent_pct !== undefined ? { vent_pct: spec.vent_pct } : {}),
    ...(spec.duration_hours !== undefined ? { duration_hours: spec.duration_hours } : {}),
    ...(spec.max_hours !== undefined ? { max_hours: spec.max_hours } : {}),
    ...(spec.charges !== undefined ? { charges: spec.charges } : {}),
    emoji_key: spec.item_id,
    file: `items/${spec.item_id}.webp`,
    effect_desc: spec.effect_desc,
    description: spec.description,
  };
  Object.defineProperty(obj, 'icon', {
    enumerable: true,
    get() {
      return em(spec.item_id);
    },
  });
  return Object.freeze(obj);
}

export const DONG_PHU_POTIONS = Object.freeze([
  makeDongPhuPotion({
    item_id: 'potion_dp_calm_minor',
    name: 'Thanh Tâm Tán',
    price: 450,
    daily_limit: 10,
    max_stack: 50,
    rarity: 'Linh Phẩm',
    rarity_key: 'rare',
    effect_kind: 'vent_instant',
    vent_pct: 25,
    effect_desc: 'Xả tức thì -25% Trọc Khí Động Phủ.',
    description: 'Linh dược thanh lọc kinh mạch Động Phủ (/dongphu hoặc /use): Xả tức thì -25% Trọc Khí. Giới hạn mua 10/ngày tại /shop, tối đa 50 trong túi.',
  }),
  makeDongPhuPotion({
    item_id: 'potion_dp_calm_major',
    name: 'Tịnh Thế Ngọc Lộ',
    price: 950,
    daily_limit: 6,
    max_stack: 50,
    rarity: 'Tiên Phẩm',
    rarity_key: 'epic',
    effect_kind: 'vent_instant',
    vent_pct: 55,
    effect_desc: 'Xả tức thì -55% Trọc Khí Động Phủ.',
    description: 'Ngọc lộ tiên gia tịnh hóa sâu kinh mạch Động Phủ (/dongphu hoặc /use): Xả tức thì -55% Trọc Khí. Giới hạn mua 6/ngày tại /shop, tối đa 50 trong túi.',
  }),
  makeDongPhuPotion({
    item_id: 'potion_dp_nirvana',
    name: 'Cửu Chuyển Định Thần Đan',
    price: 2200,
    daily_limit: 3,
    max_stack: 30,
    rarity: 'Thần Thoại',
    rarity_key: 'mythic',
    effect_kind: 'nirvana_cleanse',
    vent_pct: 100,
    effect_desc: 'Xả sạch -100% Trọc Khí, hóa giải Phản Phệ -15% Luck và mở khóa phòng 30 phút.',
    description: 'Thần đan định thần tối thượng cho Động Phủ (/dongphu hoặc /use): Xả sạch -100% Trọc Khí, xóa ngay debuff Phản Phệ -15% Luck và gỡ Khóa phòng 30 phút. Giới hạn mua 3/ngày, tối đa 30 trong túi.',
  }),
  makeDongPhuPotion({
    item_id: 'potion_dp_slow_aura',
    name: 'Quy Nguyên Bảo Dịch',
    price: 850,
    daily_limit: 5,
    max_stack: 30,
    rarity: 'Tiên Phẩm',
    rarity_key: 'epic',
    effect_kind: 'slow_aura',
    duration_hours: 4,
    max_hours: 12,
    effect_desc: 'Giảm -30% tốc độ tích tụ Trọc Khí trong 4 giờ (cộng dồn tối đa 12 giờ).',
    description: 'Bảo dịch ổn định chu thiên Động Phủ (/dongphu hoặc /use): Giảm -30% tốc độ tăng Trọc Khí trong 4 giờ (cộng dồn tối đa 12 giờ). Giới hạn mua 5/ngày, tối đa 30 trong túi.',
  }),
  makeDongPhuPotion({
    item_id: 'potion_dp_meridian_shield',
    name: 'Hộ Mạch Linh Dịch',
    price: 1400,
    daily_limit: 3,
    max_stack: 20,
    rarity: 'Thần Thoại',
    rarity_key: 'mythic',
    effect_kind: 'meridian_shield',
    charges: 1,
    effect_desc: 'Tạo +1 tầng Khiên Hộ Mạch chặn Tẩu Hỏa Nhập Ma khi chạm 100% Trọc Khí (hạ về 75%).',
    description: 'Linh dịch hộ thể bảo vệ tâm mạch Động Phủ (/dongphu hoặc /use): Tạo 1 tầng Khiên Hộ Mạch tự động chặn đá khỏi phòng & Phản Phệ khi Trọc Khí chạm 100% (kéo Trọc Khí về 75%). Giới hạn mua 3/ngày, tối đa 20 trong túi.',
  }),
  makeDongPhuPotion({
    item_id: 'potion_dp_overdrive',
    name: 'Tụ Linh Bạo Khí Đan',
    price: 1100,
    daily_limit: 4,
    max_stack: 30,
    rarity: 'Tiên Phẩm',
    rarity_key: 'epic',
    effect_kind: 'overdrive',
    duration_hours: 3,
    max_hours: 9,
    effect_desc: 'Tăng +20% tốc độ Linh Thạch Động Phủ trong 3 giờ (cộng dồn tối đa 9 giờ), đánh đổi +25% tốc độ Trọc Khí.',
    description: 'Đan dược bứt phá giới hạn Động Phủ (/dongphu hoặc /use): Kích hoạt +20% tốc độ Linh Thạch vượt trên trần cộng hưởng miễn phí trong 3 giờ (cộng dồn tối đa 9 giờ), đổi lại tăng +25% tốc độ tích tụ Trọc Khí. Giới hạn mua 4/ngày, tối đa 30 trong túi.',
  }),
]);

export const DONG_PHU_POTION_BY_ID = Object.freeze(
  Object.fromEntries(DONG_PHU_POTIONS.map((p) => [p.item_id, p])),
);

export const AU_LINH_CODEX_CAP_PCT = 0.05;

export const AU_LINH_CODEX_SPECIES = Object.freeze([
  Object.freeze({ species_id: 'au_linh_01', id: 'au_linh_01', order: 1, name: 'Ấu Linh Bạch Hổ Con', element: 'Kim', bonus_lt_pct: 0.005, emoji_key: 'au_linh_01', file: 'assets/au_linh/au_linh_01.webp', description: 'Hổ trắng sơ sinh ngậm kiếm khí canh kim, cộng +0.5% tốc độ Linh Thạch Động Phủ vĩnh viễn.' }),
  Object.freeze({ species_id: 'au_linh_02', id: 'au_linh_02', order: 2, name: 'Ấu Linh Kim Sí Chim Non', element: 'Kim', bonus_lt_pct: 0.005, emoji_key: 'au_linh_02', file: 'assets/au_linh/au_linh_02.webp', description: 'Chim non lông cánh ánh hoàng kim sắc bén, cộng +0.5% tốc độ Linh Thạch Động Phủ vĩnh viễn.' }),
  Object.freeze({ species_id: 'au_linh_03', id: 'au_linh_03', order: 3, name: 'Ấu Linh Thanh Lộc Non', element: 'Mộc', bonus_lt_pct: 0.005, emoji_key: 'au_linh_03', file: 'assets/au_linh/au_linh_03.webp', description: 'Hươu ngọc chồi non tỏa hương xuân mộc, cộng +0.5% tốc độ Linh Thạch Động Phủ vĩnh viễn.' }),
  Object.freeze({ species_id: 'au_linh_04', id: 'au_linh_04', order: 4, name: 'Ấu Linh Đào Hoa Hồ', element: 'Mộc', bonus_lt_pct: 0.005, emoji_key: 'au_linh_04', file: 'assets/au_linh/au_linh_04.webp', description: 'Tiểu hồ ly vương cánh hoa đào thanh mộc, cộng +0.5% tốc độ Linh Thạch Động Phủ vĩnh viễn.' }),
  Object.freeze({ species_id: 'au_linh_05', id: 'au_linh_05', order: 5, name: 'Ấu Linh Huyền Quy Nhỏ', element: 'Thủy', bonus_lt_pct: 0.005, emoji_key: 'au_linh_05', file: 'assets/au_linh/au_linh_05.webp', description: 'Rùa ngọc mai xanh chở giọt nước tiên tuyền, cộng +0.5% tốc độ Linh Thạch Động Phủ vĩnh viễn.' }),
  Object.freeze({ species_id: 'au_linh_06', id: 'au_linh_06', order: 6, name: 'Ấu Linh Băng Tuyết Thỏ', element: 'Thủy', bonus_lt_pct: 0.005, emoji_key: 'au_linh_06', file: 'assets/au_linh/au_linh_06.webp', description: 'Thỏ ngọc sương hàn ôm bông tuyết lưu ly, cộng +0.5% tốc độ Linh Thạch Động Phủ vĩnh viễn.' }),
  Object.freeze({ species_id: 'au_linh_07', id: 'au_linh_07', order: 7, name: 'Ấu Linh Chu Tước Non', element: 'Hỏa', bonus_lt_pct: 0.005, emoji_key: 'au_linh_07', file: 'assets/au_linh/au_linh_07.webp', description: 'Linh điểu đỏ thắm ấp ủ đan hỏa ấm áp, cộng +0.5% tốc độ Linh Thạch Động Phủ vĩnh viễn.' }),
  Object.freeze({ species_id: 'au_linh_08', id: 'au_linh_08', order: 8, name: 'Ấu Linh Xích Viêm Sư', element: 'Hỏa', bonus_lt_pct: 0.005, emoji_key: 'au_linh_08', file: 'assets/au_linh/au_linh_08.webp', description: 'Sư tử con bờm lửa xích diễm kiêu hãnh, cộng +0.5% tốc độ Linh Thạch Động Phủ vĩnh viễn.' }),
  Object.freeze({ species_id: 'au_linh_09', id: 'au_linh_09', order: 9, name: 'Ấu Linh Hoàng Ngọc Lân', element: 'Thổ', bonus_lt_pct: 0.005, emoji_key: 'au_linh_09', file: 'assets/au_linh/au_linh_09.webp', description: 'Kỳ lân non kết tinh từ hậu thổ hoàng ngọc, cộng +0.5% tốc độ Linh Thạch Động Phủ vĩnh viễn.' }),
  Object.freeze({ species_id: 'au_linh_10', id: 'au_linh_10', order: 10, name: 'Ấu Linh Sơn Nhạc Hùng', element: 'Thổ', bonus_lt_pct: 0.005, emoji_key: 'au_linh_10', file: 'assets/au_linh/au_linh_10.webp', description: 'Gấu đá nhỏ hiền lành trấn giữ long mạch, cộng +0.5% tốc độ Linh Thạch Động Phủ vĩnh viễn.' }),
  Object.freeze({ species_id: 'au_linh_11', id: 'au_linh_11', order: 11, name: 'Ấu Linh Tử Điện Hồ', element: 'Lôi', bonus_lt_pct: 0.005, emoji_key: 'au_linh_11', file: 'assets/au_linh/au_linh_11.webp', description: 'Cáo nhỏ đuôi tím lấp lánh tia chớp tử tiêu, cộng +0.5% tốc độ Linh Thạch Động Phủ vĩnh viễn.' }),
  Object.freeze({ species_id: 'au_linh_12', id: 'au_linh_12', order: 12, name: 'Ấu Linh Kinh Lôi Giao', element: 'Lôi', bonus_lt_pct: 0.005, emoji_key: 'au_linh_12', file: 'assets/au_linh/au_linh_12.webp', description: 'Rồng non sừng điện quấn mây lôi đình, cộng +0.5% tốc độ Linh Thạch Động Phủ vĩnh viễn.' }),
  Object.freeze({ species_id: 'au_linh_13', id: 'au_linh_13', order: 13, name: 'Ấu Linh Lưu Ly Điệp', element: 'Quang', bonus_lt_pct: 0.005, emoji_key: 'au_linh_13', file: 'assets/au_linh/au_linh_13.webp', description: 'Hồ điệp ánh sáng rắc bụi tinh hà rực rỡ, cộng +0.5% tốc độ Linh Thạch Động Phủ vĩnh viễn.' }),
  Object.freeze({ species_id: 'au_linh_14', id: 'au_linh_14', order: 14, name: 'Ấu Linh Thánh Quang Miêu', element: 'Quang', bonus_lt_pct: 0.005, emoji_key: 'au_linh_14', file: 'assets/au_linh/au_linh_14.webp', description: 'Mèo linh đeo chuông nhật quang tinh khiết, cộng +0.5% tốc độ Linh Thạch Động Phủ vĩnh viễn.' }),
  Object.freeze({ species_id: 'au_linh_15', id: 'au_linh_15', order: 15, name: 'Ấu Linh Dạ Nguyệt Lang', element: 'Ám', bonus_lt_pct: 0.005, emoji_key: 'au_linh_15', file: 'assets/au_linh/au_linh_15.webp', description: 'Sói con lông bạc ngước nhìn trăng non u tịch, cộng +0.5% tốc độ Linh Thạch Động Phủ vĩnh viễn.' }),
  Object.freeze({ species_id: 'au_linh_16', id: 'au_linh_16', order: 16, name: 'Ấu Linh U Minh Xà', element: 'Ám', bonus_lt_pct: 0.005, emoji_key: 'au_linh_16', file: 'assets/au_linh/au_linh_16.webp', description: 'Linh xà huyền ngọc ẩn mình dưới sương đêm, cộng +0.5% tốc độ Linh Thạch Động Phủ vĩnh viễn.' }),
]);

export const AU_LINH_BY_ID = Object.freeze((() => {
  const map = {};
  for (const sp of AU_LINH_CODEX_SPECIES) {
    map[sp.species_id] = sp;
    map[`au_linh_${sp.order}`] = sp;
  }
  return map;
})());

export function normalizeAuLinhId(rawId) {
  const s = String(rawId || '').trim().toLowerCase();
  if (!s) return '';
  const hit = AU_LINH_BY_ID[s];
  return hit ? hit.species_id : '';
}

export function computeAuLinhCodexBonusPct(unlockedIds = []) {
  const list = Array.isArray(unlockedIds) ? unlockedIds : [];
  const uniq = new Set();
  for (const raw of list) {
    const id = normalizeAuLinhId(typeof raw === 'object' ? (raw?.species_id || raw?.id) : raw);
    if (id) uniq.add(id);
  }
  return Math.min(AU_LINH_CODEX_CAP_PCT, uniq.size * 0.005);
}

const SPECIES_TAG_TO_ALIASES = Object.freeze({
  fox: Object.freeze(['fox']),
  dragon: Object.freeze(['dragon']),
  phoenix_bird: Object.freeze(['phoenix_bird', 'bird']),
  tiger_lion: Object.freeze(['tiger_lion']),
  feline_rabbit: Object.freeze(['feline_rabbit', 'cat', 'rabbit']),
  wolf_hound: Object.freeze(['wolf_hound', 'wolf_dog']),
  qilin_herbivore: Object.freeze(['qilin_herbivore', 'deer_ungulate']),
  aquatic_turtle: Object.freeze(['aquatic_turtle', 'turtle_aquatic']),
  serpent: Object.freeze(['serpent']),
  flora_insect: Object.freeze(['flora_insect', 'butterfly_moth', 'spirit_plant']),
  titan_ape_bear: Object.freeze(['titan_ape_bear']),
  elf: Object.freeze(['elf']),
});

function makeVanDuEncounter({
  order,
  title,
  prompt,
  species_tag,
  species_tags,
  is_elf = false,
  bloodline_label,
  safeLabel,
  safeDesc,
  riskLabel,
  riskDesc,
  bloodlineLabel,
  bloodlineDesc,
}) {
  const encounter_id = `van_du_${String(order).padStart(2, '0')}`;
  const tags = Object.freeze([...new Set([species_tag, ...(species_tags || SPECIES_TAG_TO_ALIASES[species_tag] || [])])]);
  return Object.freeze({
    encounter_id,
    order,
    title,
    prompt,
    species_tag,
    species_tags: tags,
    is_elf: Boolean(is_elf || species_tag === 'elf'),
    bloodline_label,
    choices: Object.freeze({
      safe: Object.freeze({
        key: 'safe',
        label: safeLabel,
        desc: safeDesc,
        success_rate: 1.0,
        lt_min: 210,
        lt_max: 245,
        item_drop_chance: 0.03,
      }),
      risk: Object.freeze({
        key: 'risk',
        label: riskLabel,
        desc: riskDesc,
        success_rate: 0.68,
        lt_success_min: 270,
        lt_success_max: 305,
        lt_fail_min: 185,
        lt_fail_max: 205,
        item_drop_chance: 0.10,
      }),
      bloodline: Object.freeze({
        key: 'bloodline',
        label: bloodlineLabel,
        desc: bloodlineDesc,
        requires_bloodline: true,
        success_rate: 1.0,
        lt_min: 285,
        lt_max: 310,
        item_drop_chance: 0.15,
      }),
    }),
  });
}

export const VAN_DU_ENCOUNTERS = Object.freeze([
  makeVanDuEncounter({
    order: 1,
    title: 'Mê Trận Thanh Khâu Cổ Cảnh',
    prompt: 'Sương hồng chín tầng phủ kín lối vào di tích cổ, ảo ảnh chồng lấp khiến la bàn tầm bảo xoay tròn không dứt.',
    species_tag: 'fox',
    species_tags: ['fox'],
    bloodline_label: 'Hồ Tộc',
    safeLabel: 'Đi vòng rìa sương',
    safeDesc: 'Chậm rãi men theo khe đá ngoài rìa để gom mảnh linh thạch rơi vãi.',
    riskLabel: 'Phá thẳng tâm trận',
    riskDesc: 'Dồn linh lực xé màn sương mù để tranh lấy rương ngọc giữa đài.',
    bloodlineLabel: 'Hồ Nhãn Thấu Huyễn',
    bloodlineDesc: 'Huyết mạch Hồ Tộc nhìn thấu ảo trận, bước thẳng vào kho báu cổ Thanh Khâu.',
  }),
  makeVanDuEncounter({
    order: 2,
    title: 'Long Uyên Hoài Châu Đàm',
    prompt: 'Đáy đầm hàn uyên phát sáng viên minh châu cổ đại nhưng dòng xoáy áp lực đang cuộn xiết quanh vách đá.',
    species_tag: 'dragon',
    species_tags: ['dragon'],
    bloodline_label: 'Long Tộc',
    safeLabel: 'Vớt ngọc ven bờ',
    safeDesc: 'Thu lượm vảy linh thạch trôi dạt lên bãi đá nông an toàn.',
    riskLabel: 'Lặn sâu đoạt châu',
    riskDesc: 'Lao thẳng xuống tâm xoáy nước trước khi mạch ngầm khép lại.',
    bloodlineLabel: 'Chân Long Uy Áp',
    bloodlineDesc: 'Long ngâm chấn tĩnh xoáy nước, minh châu tự bay lên dâng chủ.',
  }),
  makeVanDuEncounter({
    order: 3,
    title: 'Vân Tiêu Ngô Đồng Đỉnh',
    prompt: 'Ngọn cây Ngô Đồng ngàn trượng rực cháy tàn hỏa phượng hoàng, trên cành cao treo túi linh bảo cổ xưa.',
    species_tag: 'phoenix_bird',
    species_tags: ['phoenix_bird', 'bird'],
    bloodline_label: 'Phượng • Linh Điểu',
    safeLabel: 'Nhặt lông vũ dưới gốc',
    safeDesc: 'Thu gom linh vũ và toái ngọc rụng quanh gốc cổ thụ.',
    riskLabel: 'Vượt gió leo ngọn',
    riskDesc: 'Bất chấp cuồng phong trên đỉnh mây để chộp túi linh bảo.',
    bloodlineLabel: 'Tung Cánh Cửu Tiêu',
    bloodlineDesc: 'Linh Điểu vỗ cánh cưỡi gió lướt thẳng lên đỉnh Ngô Đồng lấy trọn bảo vật.',
  }),
  makeVanDuEncounter({
    order: 4,
    title: 'Bạch Đế Kiếm Khê Hiệp Cốc',
    prompt: 'Hẻm núi chất đầy cổ kiếm gãy phát ra sát khí sắc lạnh chặn ngang cây cầu đá dẫn tới thạch thất.',
    species_tag: 'tiger_lion',
    species_tags: ['tiger_lion'],
    bloodline_label: 'Hổ • Sư • Báo',
    safeLabel: 'Tìm đường hẻm phụ',
    safeDesc: 'Đi đường vòng qua vách núi đá tránh luồng kiếm khí chính diện.',
    riskLabel: 'Ngạnh kháng kiếm phong',
    riskDesc: 'Vận hộ thể chân khí xông thẳng qua cầu đá đoạt bảo.',
    bloodlineLabel: 'Bách Thú Vương Hống',
    bloodlineDesc: 'Tiếng gầm vương giả chấn tan tàn niệm cổ kiếm, mở toang cửa thạch thất.',
  }),
  makeVanDuEncounter({
    order: 5,
    title: 'Dạ Ảnh Lưu Ly Các',
    prompt: ' Hành lang lầu cổ treo đầy chuông bạc cảm ứng linh khí, chỉ cần chạm nhẹ sẽ đóng sập cửa kho tàng.',
    species_tag: 'feline_rabbit',
    species_tags: ['feline_rabbit', 'cat'],
    bloodline_label: 'Miêu Tộc',
    safeLabel: 'Mở hòm ngoài hiên',
    safeDesc: 'Chỉ lấy phần linh thạch đặt sẵn nơi tiền sảnh an toàn.',
    riskLabel: 'Lách người qua chuông',
    riskDesc: 'Thử thân pháp luồn qua mạng tơ chuông bạc trong chớp mắt.',
    bloodlineLabel: 'Vô Ảnh Miêu Bộ',
    bloodlineDesc: 'Bước chân Linh Miêu êm như bóng trăng, lướt qua ngàn chuông không vang nửa tiếng.',
  }),
  makeVanDuEncounter({
    order: 6,
    title: 'Quảng Hàn Quế Nguyệt Đình',
    prompt: 'Bậc thềm ngọc dẫn lên đình trăng chỉ hiện ra trong vài nhịp thở mỗi khi ánh nguyệt quang chiếu rọi.',
    species_tag: 'feline_rabbit',
    species_tags: ['feline_rabbit', 'rabbit'],
    bloodline_label: 'Ngọc Thỏ • Miêu',
    safeLabel: 'Hứng sương trăng dưới sân',
    safeDesc: 'Thu thập giọt nguyệt lộ kết tinh trên phiến đá xanh.',
    riskLabel: 'Nhảy vọt qua bậc ảo',
    riskDesc: 'Dốc sức bật nhảy qua các bậc thềm ngọc đang mờ dần.',
    bloodlineLabel: 'Ngọc Thỏ Vọng Nguyệt',
    bloodlineDesc: 'Huyết mạch Ngọc Thỏ cộng hưởng ánh trăng, kết nối cầu ngân hà dẫn thẳng tới bảo đình.',
  }),
  makeVanDuEncounter({
    order: 7,
    title: 'Hoang Nguyên Phong Hầu Trủng',
    prompt: 'Bão cát che lấp toàn bộ dấu vết đoàn thương buôn cổ, ba luồng linh hương thoắt ẩn thoắt hiện trong gió.',
    species_tag: 'wolf_hound',
    species_tags: ['wolf_hound', 'wolf_dog'],
    bloodline_label: 'Lang • Khuyển',
    safeLabel: 'Đào hố cát gần ốc đảo',
    safeDesc: 'Tìm kiếm túi linh thạch vùi nông cạnh mạch nước cũ.',
    riskLabel: 'Đuổi theo bóng bão cát',
    riskDesc: 'Lao vào tâm gió cát đặt cược vào luồng sáng xa nhất.',
    bloodlineLabel: 'Thiên Lang Truy Hương',
    bloodlineDesc: 'Khứu giác Thiên Lang khóa chặt mùi linh bảo cổ giữa vạn dặm bão cát.',
  }),
  makeVanDuEncounter({
    order: 8,
    title: 'Thụy Khí Thần Lộc Lâm',
    prompt: 'Khu rừng cổ thụ phủ sương ngũ sắc giấu một mạch linh tuyền cổ, nhưng gai mộc chằng chịt khép kín lối đi.',
    species_tag: 'qilin_herbivore',
    species_tags: ['qilin_herbivore', 'deer_ungulate'],
    bloodline_label: 'Kỳ Lân • Linh Lộc',
    safeLabel: 'Hái nấm linh ven rừng',
    safeDesc: 'Thu gom nấm ngọc mọc dọc theo bìa rừng sáng sủa.',
    riskLabel: 'Rẽ bụi gai mở lối',
    riskDesc: 'Chấp nhận trầy xước để mở đường xuyên qua rặng gai cổ.',
    bloodlineLabel: 'Thụy Thú Khai Lâm',
    bloodlineDesc: 'Thụy khí Kỳ Lân • Linh Lộc lan tỏa khiến hàng ngàn dây leo tự động cúi rạp nhường đường.',
  }),
  makeVanDuEncounter({
    order: 9,
    title: 'Trầm Châu San Hô Hải Quật',
    prompt: 'Hang động ngầm dưới rặng san hô phát sáng rương châu báu cổ nhưng thủy triều đang dâng lên rất nhanh.',
    species_tag: 'aquatic_turtle',
    species_tags: ['aquatic_turtle', 'turtle_aquatic'],
    bloodline_label: 'Thủy Tộc • Huyền Quy',
    safeLabel: 'Nhặt ngọc trai cửa hang',
    safeDesc: 'Rút lui sớm cùng nắm trai ngọc nhặt ngay bậc đá cửa hang.',
    riskLabel: 'Chạy đua với con nước',
    riskDesc: 'Lao sâu vào đáy động mở khóa rương trước khi nước ngập tràn.',
    bloodlineLabel: 'Bắc Hải Ngự Thủy',
    bloodlineDesc: 'Thủy Tộc tự tại rẽ sóng dưới đáy biển sâu, thong dong mở trọn kho báu san hô.',
  }),
  makeVanDuEncounter({
    order: 10,
    title: 'U Cốc Độc Chướng Đàm',
    prompt: 'Làn chướng khí tím biếc bao phủ bàn đá cổ đặt hộp ngọc linh đan giữa khe vực sâu hun hút.',
    species_tag: 'serpent',
    species_tags: ['serpent'],
    bloodline_label: 'Huyền Xà',
    safeLabel: 'Dùng dây móc từ xa',
    safeDesc: 'Đứng trên vách đá cao kéo lấy túi linh thạch nhỏ ngoài rìa.',
    riskLabel: 'Nín thở xông qua sương',
    riskDesc: 'Bịt kín kinh mạch lao nhanh qua màn sương tím chộp hộp ngọc.',
    bloodlineLabel: 'Bách Độc Bất Xâm',
    bloodlineDesc: 'Huyền Xà hấp thu chướng khí thành linh nguyên, lướt thẳng lên bàn đá lấy trọn bảo hộp.',
  }),
  makeVanDuEncounter({
    order: 11,
    title: 'Lưu Quang Huyễn Điệp Viên',
    prompt: 'Hàng vạn cánh bướm linh quang bay lượn tạo thành mê cung hoa đăng che giấu gốc linh thảo ngàn năm.',
    species_tag: 'flora_insect',
    species_tags: ['flora_insect', 'butterfly_moth'],
    bloodline_label: 'Tinh Điệp • Hoa Linh',
    safeLabel: 'Gom phấn sáng đầu vườn',
    safeDesc: 'Thu nhặt bụi tinh quang kết hạt trên những đóa hoa ngoài cổng.',
    riskLabel: 'Đuổi theo bướm đầu đàn',
    riskDesc: 'Phóng theo đàn bướm lấp lánh giữa mê cung sương hoa.',
    bloodlineLabel: 'Linh Điệp Dẫn Lộ',
    bloodlineDesc: 'Đàn bướm linh quang nhận ra đồng tộc, kết thành dải lụa dẫn thẳng tới gốc tiên thảo.',
  }),
  makeVanDuEncounter({
    order: 12,
    title: 'Thái Ất Cổ Mộc Linh Đàn',
    prompt: 'Tế đàn rễ cây hóa thạch khóa chặt khối linh tủy xanh biếc, đòi hỏi sinh cơ thuần khiết để đánh thức.',
    species_tag: 'flora_insect',
    species_tags: ['flora_insect', 'spirit_plant'],
    bloodline_label: 'Hoa Linh • Thảo Mộc',
    safeLabel: 'Cạo nhựa ngọc quanh rễ',
    safeDesc: 'Thu lấy lớp hổ phách linh thạch kết tụ ngoài vỏ cây cổ.',
    riskLabel: 'Truyền chân nguyên cưỡng mở',
    riskDesc: 'Bơm mạnh linh lực vào lõi gỗ với nguy cơ dội ngược chấn động.',
    bloodlineLabel: 'Vạn Mộc Đồng Nguyên',
    bloodlineDesc: 'Sinh cơ Hoa Linh hòa quyện cùng cổ mộc, rễ cây tự hé mở dâng trọn khối linh tủy.',
  }),
  makeVanDuEncounter({
    order: 13,
    title: 'Thái Sơn Vạn Cân Thạch Môn',
    prompt: 'Cánh cửa đá nguyên khối nặng hàng vạn cân trấn giữ kho tàng chiến thần cổ đại đã phủ rêu phong.',
    species_tag: 'titan_ape_bear',
    species_tags: ['titan_ape_bear'],
    bloodline_label: 'Cự Viên • Thái Sơn Hùng',
    safeLabel: 'Khai thác mạch quặng ngoài cửa',
    safeDesc: 'Tách lấy các viên linh thạch lộ thiên khảm quanh khung cửa.',
    riskLabel: 'Kích hoạt cơ quan cổ',
    riskDesc: 'Xoay bánh răng đá rỉ sét với rủi ro sập bẫy cát ngầm.',
    bloodlineLabel: 'Thần Lực Bạt Sơn',
    bloodlineDesc: 'Cự Viên • Sơn Hùng vận thần lực nhấc bổng thạch môn vạn cân nhẹ tựa lông hồng.',
  }),
  makeVanDuEncounter({
    order: 14,
    title: 'Tinh Linh Cổ Thụ Thánh Điện',
    prompt: 'Cổ ngữ Tinh Linh khắc trên vòm cung pha lê chỉ mở phong ấn cho kẻ mang huyết thống vương tộc Tinh Linh.',
    species_tag: 'elf',
    species_tags: ['elf'],
    is_elf: true,
    bloodline_label: 'Tinh Linh (Elf)',
    safeLabel: 'Nhặt tinh thể hành lang',
    safeDesc: 'Thu gom mảnh pha lê linh thạch rải rác ngoài bậc thềm.',
    riskLabel: 'Giải mã cổ tự bằng linh thức',
    riskDesc: 'Mạo hiểm chạm tay vào bia pha lê để cưỡng chế mở ấn.',
    bloodlineLabel: 'Vương Quyền Tinh Linh',
    bloodlineDesc: 'Nữ Vương Tinh Linh niệm một âm tiết cổ ngữ, cả vòm thánh điện cúi chào dâng kho báu.',
  }),
  makeVanDuEncounter({
    order: 15,
    title: 'Hồng Trần Huyễn Nguyệt Lâu',
    prompt: 'Chiếc gương đồng cổ trong mật thất phản chiếu ba cánh cửa giống hệt nhau, chỉ một cửa thông tới tàng bảo khố.',
    species_tag: 'fox',
    species_tags: ['fox'],
    bloodline_label: 'Hồ Tộc',
    safeLabel: 'Thu ngọc bội trên bàn gương',
    safeDesc: 'Lấy chiếc ngọc bội nhỏ đặt trước gương rồi rút lui chắc chắn.',
    riskLabel: 'Bước đại vào cửa giữa',
    riskDesc: 'Đặt cược vận khí mở toang cánh cửa chính giữa.',
    bloodlineLabel: 'Cửu Vĩ Tâm Kính',
    bloodlineDesc: 'Linh giác Hồ Tộc soi ngược bóng gương đồng, mở đúng chân môn tàng bảo khố.',
  }),
  makeVanDuEncounter({
    order: 16,
    title: 'Cửu Tiêu Lôi Vân Long Trụ',
    prompt: 'Cột đá chạm rồng trên đỉnh đèo tích tụ lôi vân dữ dội, trung tâm trụ giấu ấn tín linh thạch thượng cổ.',
    species_tag: 'dragon',
    species_tags: ['dragon'],
    bloodline_label: 'Long Tộc',
    safeLabel: 'Thu mảnh lôi thạch chân trụ',
    safeDesc: 'Nhặt các mảnh tinh thạch kết tụ dưới chân cột đá.',
    riskLabel: 'Vươn tay rút ấn giữa sét',
    riskDesc: 'Chớp thời cơ giữa hai tia chớp để giật lấy ấn tín.',
    bloodlineLabel: 'Long Tộc Quy Ấn',
    bloodlineDesc: 'Long khí tương thông khiến lôi vân hóa thành mây lành, long trụ tự dâng ấn cổ.',
  }),
  makeVanDuEncounter({
    order: 17,
    title: 'Xích Kim Cổ Chiến Đài',
    prompt: 'Pho tượng chiến tướng bằng đồng khổng lồ vẫn giữ tư thế thủ đài, dưới chân tượng là hòm quân lương linh thạch.',
    species_tag: 'tiger_lion',
    species_tags: ['tiger_lion'],
    bloodline_label: 'Hổ • Sư • Báo',
    safeLabel: 'Gom chiến lợi phẩm bậc đài',
    safeDesc: 'Thu thập linh thạch rơi quanh bậc đá dưới chân đài.',
    riskLabel: 'Đột kích lướt qua pho tượng',
    riskDesc: 'Phóng nhanh vào tầm kích hoạt của tượng đồng để kéo hòm lương.',
    bloodlineLabel: 'Chúa Sơn Lâm Uy Thế',
    bloodlineDesc: 'Khí phách Chúa Sơn Lâm được chiến hồn cổ tượng công nhận, dâng trọn hòm quân lương.',
  }),
  makeVanDuEncounter({
    order: 18,
    title: 'Vĩnh Dạ Tinh Hà Cung Khuyết',
    prompt: 'Đàn cầm bạc treo lơ lửng giữa hư không phát ra khúc nhạc phong ấn bảo khố của hoàng thất Tinh Linh cổ.',
    species_tag: 'elf',
    species_tags: ['elf'],
    is_elf: true,
    bloodline_label: 'Tinh Linh (Elf)',
    safeLabel: 'Thu tinh sa dưới chân đài',
    safeDesc: 'Gom những hạt cát ngân hà lắng đọng dưới chân cung khuyết.',
    riskLabel: 'Gảy thử dây đàn phong ấn',
    riskDesc: 'Mạo hiểm điểm ngón tay lên dây đàn bạc để phá khúc nhạc cổ.',
    bloodlineLabel: 'Huyết Thống Nữ Vương Elf',
    bloodlineDesc: 'Đàn bạc tự ngân vang khúc ca thần phục trước Tinh Linh Nữ Vương, mở trọn bảo khố.',
  }),
]);

export const VAN_DU_BY_ID = Object.freeze(
  Object.fromEntries(VAN_DU_ENCOUNTERS.map((e) => [e.encounter_id, e])),
);

/**
 * Kiểm tra Linh Thú có khớp Huyết Mạch kỳ ngộ Vân Du không.
 * Hỗ trợ đầy đủ 5 Nữ Hoàng Elf (`is_elf: true` / `*_elf`) tách bạch với 11 Tộc Thú (`SPECIES_TAGS_11`) + alias.
 */
export function doesPetMatchVanDuBloodline(encounter, pet, resolvedSpeciesTag = '') {
  if (!encounter || !pet) return false;
  const petType = String(pet.pet_type || '').trim();
  const rawTag = String(resolvedSpeciesTag || pet.species_tag || '').trim().toLowerCase();
  const isElfPet = Boolean(pet.is_elf === true || rawTag === 'elf' || /_elf$/i.test(petType));

  if (encounter.is_elf || encounter.species_tag === 'elf') {
    return isElfPet;
  }
  if (isElfPet) {
    return false;
  }

  const accepted = new Set((encounter.species_tags || [encounter.species_tag]).map((t) => String(t).toLowerCase()));
  if (rawTag && accepted.has(rawTag)) return true;
  const aliases = SPECIES_TAG_TO_ALIASES[rawTag] || [];
  for (const al of aliases) {
    if (accepted.has(al)) return true;
  }
  return false;
}

export const THU_TRIEU_WAVE_CONFIG = Object.freeze({
  PLAYS_PER_DAY: 10,
  COOLDOWN_MINUTES: 90,
  HO_DAO_DURATION_MINUTES: 25,
  EGG_STEPS_TO_HATCH: 5,
  APEX_DOUBLE_PROGRESS_CHANCE: 0.25,
  VAN_DU_TOTAL_STEPS: 3,

  WAVE_STEP_SIZE: 5,
  WAVE_CHECKPOINTS: Object.freeze([5, 10, 15, 20, 25, 30]),
  LT_REWARD_BY_WAVE: Object.freeze({
    5: 600,
    10: 720,
    15: 820,
    20: 880,
    25: 920,
    30: 960,
  }),
  DEFEAT_LT_RATIO: 0.75,
  DEFEAT_MIN_LT: 550,

  COMPLETION_VENT_TROC_KHI_PCT: 18,
  COMPLETION_DP_BUFF_LT_PCT: 0.10,
  COMPLETION_DP_BUFF_HOURS: 2,
  COMPLETION_PET_BOND_ADD: 12,
  COMPLETION_PET_DISCONTENT_REDUCE: 3,

  DROP_CHANCE_BY_WAVE: Object.freeze({
    15: 0.12,
    20: 0.18,
    25: 0.24,
    30: 0.30,
  }),
  BONUS_DROP_POOL: freezeDrops([
    { item_id: 'pet_star_stone', qty: 1, weight: 0.36 },
    { item_id: 'enchant_stone', qty: 1, weight: 0.34 },
    { item_id: 'potion_dp_calm_minor', qty: 1, weight: 0.18 },
    { item_id: 've_cau_tran', qty: 1, weight: 0.12 },
  ]),

  // Chống lách khóa: TUYỆT ĐỐI 0% rơi linh_nguyen_hon_nguyen (trần cứng tối đa linh_nguyen_chan_than 1.5%)
  EGG_HATCH_POOL: freezeDrops([
    { item_id: 'pet_star_stone', qty: 3, weight: 0.26 },
    { item_id: 'enchant_stone', qty: 2, weight: 0.24 },
    { item_id: 'potion_dp_calm_minor', qty: 2, weight: 0.18 },
    { item_id: 'potion_dp_calm_major', qty: 1, weight: 0.10 },
    { item_id: 'pet_bond_card', qty: 1, weight: 0.085 },
    { item_id: 've_cau_tran', qty: 2, weight: 0.08 },
    { item_id: 'linh_nguyen_doc_nhat', qty: 1, weight: 0.04 },
    { item_id: 'linh_nguyen_chan_than', qty: 1, weight: 0.015 },
  ]),

  BOSS_TEMPLATES: Object.freeze([
    Object.freeze({
      boss_id: 'tt_boss_kim_ho',
      name: 'Canh Kim Liệt Nha Thú Vương',
      element: 'Kim',
      trait_key: 'armor_rend',
      trait_label: 'Phá Giáp Trảm',
      trait_desc: 'Đòn bổ mạnh nhưng để lộ sơ hở trước thế thủ phản chấn hoặc hệ Hỏa khắc chế.',
      favored_action: 'guard',
    }),
    Object.freeze({
      boss_id: 'tt_boss_moc_vien',
      name: 'Cổ Mộc Cuồng Viên Thú Vương',
      element: 'Mộc',
      trait_key: 'vine_regen',
      trait_label: 'Đằng Giáp Hồi Sinh',
      trait_desc: 'Tự hồi phục chậm nếu kéo dài, dễ bị xuyên thủng bởi đòn Công Phá Trực Diện.',
      favored_action: 'strike',
    }),
    Object.freeze({
      boss_id: 'tt_boss_thuy_giao',
      name: 'Hàn Uyên Độc Giao Thú Vương',
      element: 'Thủy',
      trait_key: 'frost_coil',
      trait_label: 'Hàn Triều Cuốn Xiết',
      trait_desc: 'Dồn áp lực sóng lạnh liên hồi, khắc chế hiệu quả bằng Hồi Nguyên Bộc Phát.',
      favored_action: 'burst',
    }),
    Object.freeze({
      boss_id: 'tt_boss_hoa_su',
      name: 'Xích Viêm Cuồng Sư Thú Vương',
      element: 'Hỏa',
      trait_key: 'blazing_rush',
      trait_label: 'Phần Thiên Xung Kích',
      trait_desc: 'Bộc phát hỏa lực đầu chặng cực gắt, Linh Giáp Thủ Vững giúp hóa giải gọn gàng.',
      favored_action: 'guard',
    }),
    Object.freeze({
      boss_id: 'tt_boss_tho_quy',
      name: 'Hậu Thổ Thiết Giáp Thú Vương',
      element: 'Thổ',
      trait_key: 'stone_bastion',
      trait_label: 'Bàn Thạch Cố Thủ',
      trait_desc: 'Lớp mai đá dày nặng nề, cần Hồi Nguyên Bộc Phát hoặc Công Phá xuyên thủng.',
      favored_action: 'burst',
    }),
    Object.freeze({
      boss_id: 'tt_boss_loi_ung',
      name: 'Tử Điện Thiên Ưng Thú Vương',
      element: 'Lôi',
      trait_key: 'thunder_dive',
      trait_label: 'Lôi Kích Lao Dốc',
      trait_desc: 'Tốc độ chớp giật nhưng phòng ngự mỏng, Công Phá Trực Diện áp đảo nhanh.',
      favored_action: 'strike',
    }),
    Object.freeze({
      boss_id: 'tt_boss_quang_lan',
      name: 'Lưu Quang Huyễn Lân Thú Vương',
      element: 'Quang',
      trait_key: 'radiant_veil',
      trait_label: 'Quang Ảnh Hộ Màn',
      trait_desc: 'Màn sáng phản chiếu đòn vội vã, cần tích nộ qua Linh Giáp Thủ Vững.',
      favored_action: 'guard',
    }),
    Object.freeze({
      boss_id: 'tt_boss_am_lang',
      name: 'Huyết Nguyệt Ma Lang Thú Vương',
      element: 'Ám',
      trait_key: 'shadow_fang',
      trait_label: 'Ám Ảnh Phệ Hồn',
      trait_desc: 'Rình rập cắn lén trong sương tối, Công Phá Trực Diện hoặc hệ Quang khắc chế mạnh.',
      favored_action: 'strike',
    }),
  ]),
});

export function getWaveSurvivalLtReward(clearedWave = 0) {
  const w = Math.floor(Number(clearedWave) || 0);
  if (w < 5) return 0;
  if (w >= 30) return THU_TRIEU_WAVE_CONFIG.LT_REWARD_BY_WAVE[30];
  if (w >= 25) return THU_TRIEU_WAVE_CONFIG.LT_REWARD_BY_WAVE[25];
  if (w >= 20) return THU_TRIEU_WAVE_CONFIG.LT_REWARD_BY_WAVE[20];
  if (w >= 15) return THU_TRIEU_WAVE_CONFIG.LT_REWARD_BY_WAVE[15];
  if (w >= 10) return THU_TRIEU_WAVE_CONFIG.LT_REWARD_BY_WAVE[10];
  return THU_TRIEU_WAVE_CONFIG.LT_REWARD_BY_WAVE[5];
}

/**
 * Exact 36 placeholder emoji fallback mappings (6 potions + 8 chambers + 16 Ấu Linh + 4 Thú Triều UI + 2 Động Phủ UI).
 * Mọi target value đều tồn tại sẵn trong `src/config/custom_emojis.json`; khi tải 36 art Ver 2.6 thật vào `custom_emojis.json`,
 * `getEmojiEntry` tự động ưu tiên đọc key thật trước tiên.
 */
export const V26_PLACEHOLDER_EMOJI_FALLBACKS = Object.freeze({
  // 6 Linh Dược Động Phủ mới
  potion_dp_calm_minor: 'potion_luck_minor',
  potion_dp_calm_major: 'potion_luck_major',
  potion_dp_nirvana: 'potion_luck_supreme',
  potion_dp_slow_aura: 'pill_ess_1',
  potion_dp_meridian_shield: 'su_shield_def',
  potion_dp_overdrive: 'pill_ess_2',

  // 8 Động Phủ Tiên Khí
  dp_1_thanh_van: 'su_el_moc',
  dp_2_than_nong: 'seed_than_moc',
  dp_3_tu_tieu: 'su_el_loi',
  dp_4_luu_ly: 'su_el_quang',
  dp_5_xich_diem: 'su_el_hoa',
  dp_6_huyen_bang: 'su_el_thuy',
  dp_7_u_minh: 'su_el_am',
  dp_8_thai_hu: 'su_el_hondon',

  // 16 Loài Sổ Ấu Linh (2 loài × 8 hệ cơ bản)
  au_linh_01: 'su_el_kim',
  au_linh_02: 'su_el_kim',
  au_linh_03: 'su_el_moc',
  au_linh_04: 'su_el_moc',
  au_linh_05: 'su_el_thuy',
  au_linh_06: 'su_el_thuy',
  au_linh_07: 'su_el_hoa',
  au_linh_08: 'su_el_hoa',
  au_linh_09: 'su_el_tho',
  au_linh_10: 'su_el_tho',
  au_linh_11: 'su_el_loi',
  au_linh_12: 'su_el_loi',
  au_linh_13: 'su_el_quang',
  au_linh_14: 'su_el_quang',
  au_linh_15: 'su_el_am',
  au_linh_16: 'su_el_am',

  // 4 Biểu tượng chế độ /thutrieu
  thutrieu_wave: 'su_thunder_hax',
  thutrieu_egg: 'egg_than_thu',
  thutrieu_vandu: 'ui_compass_dir',
  thutrieu_hodao: 'vein_mine_s',

  // 2 Biểu tượng trạng thái /dongphu
  dp_troc_khi: 'dao_ap_crest',
  dp_linh_trieu: 'su_realm_star',
});
