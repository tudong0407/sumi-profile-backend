/**
 * src/data/v30DailyModesCatalog.js
 * SuMi Ver 3.0 — Daily LT Economy Modes Catalog & Progression Calibration:
 *  - /truytinh (« Quan Tinh Trích Nguyệt » — Lv.1+, 0 LT capital, 8 turns/day, 12h Bình Lưu Ly, 28 Constellations)
 *  - /batdiep  (« Bách Hoa Bộ Điệp »       — Lv.1+, 0 LT capital, 12 turns/day, Twin 6h Chuông Gió, 40 Seasonal Butterflies)
 *
 * Invariants:
 *  - Hard internal progression ceiling: DAILY_MODE_MAX_MULT = 1.350 (+35.0% max Endgame vs Early).
 *  - Strict 0.00% external Discord %LT Role bonus leakage (DAILY_MODE_EXTERNAL_ROLE_LT_FACTOR = 0).
 *  - Secondary tool currencies ONLY (`tinh_huy` & `phan_tien`), strictly 0 LT spent on upgrades.
 *  - Zero raw Windows Unicode pictographs; pure ESM with zero circular imports.
 */

export const DAILY_MODE_UNLOCK_LEVEL = 1;
export const DAILY_MODE_INITIAL_CAPITAL_LT = 0;
export const DAILY_MODE_MAX_MULT = 1.35;
export const DAILY_MODE_EXTERNAL_ROLE_LT_FACTOR = 0;
export const DAILY_MODE_RESET_TZ = 'Asia/Ho_Chi_Minh';
export const VN_UTC_OFFSET_MS = 7 * 3600_000;

export const INTERNAL_MULT_WEIGHTS = Object.freeze({
  toolStepPerTier: 0.045, // Tier 1..5 -> +0.000 .. +0.180
  codexSmoothMax: 0.08,   // 0..100% Codex -> +0.000 .. +0.080
  codexMilestoneStep: 0.01, // 4 milestones -> +0.000 .. +0.040 (total codex max +0.120)
  levelScaleMax: 0.05,    // Lv.1..100+ -> +0.000 .. +0.050
});

// Safe Ver 3.0 emoji fallback keys (verified live keys in src/config/custom_emojis.json)
// Once Task 12 uploads the 24 Batch-6 economy icons, `em(key)` resolves directly to the uploaded icon.
export const V30_DAILY_EMOJI_FALLBACKS = Object.freeze({
  tt_kinh_tinh_ban: 'su_realm_star',
  tt_binh_luu_ly: 'potion_luck_major',
  tt_tinh_huy: 'su_sparkle',
  tt_sao_bang: 'su_realm_star',
  tt_nguyet_hoa: 'su_el_quang',
  tt_tinh_van: 'su_el_hondon',
  bd_vot_to_tien: 'ui_compass_dir',
  bd_chuong_gio: 'shop_flower_tea',
  bd_phan_tien: 'su_sparkle',
  bd_diep_xuan_ha: 'su_sakura',
  bd_diep_thu_dong: 'su_el_thuy',
  bd_linh_mat: 'potion_luck_supreme',
});

export const DAILY_RARITY_META = Object.freeze({
  common: Object.freeze({ key: 'common', label: 'Phàm Phẩm', weight: 52 }),
  rare: Object.freeze({ key: 'rare', label: 'Linh Phẩm', weight: 30 }),
  epic: Object.freeze({ key: 'epic', label: 'Tiên Phẩm', weight: 13 }),
  mythic: Object.freeze({ key: 'mythic', label: 'Thần Phẩm', weight: 5 }),
});

// =========================================================================
// 1. /truytinh — « QUAN TINH TRÍCH NGUYỆT »
// =========================================================================
export const TRUYTINH_DAILY_TURNS = 8;
export const TRUYTINH_JAR_CAP_HOURS = 12;
export const TRUYTINH_JAR_MIN_CLAIM_HOURS = 1;
export const TRUYTINH_JAR_LT_PER_HOUR = 33;         // 12h = 396 LT, 2x12h/day = 792 LT/day (5,544 LT/wk — -25% calibrated)
export const TRUYTINH_JAR_TINH_HUY_PER_HOUR = 2;    // 12h = 24 Tinh Huy
export const TRUYTINH_FIRST_DISCOVERY_TINH_HUY = 15;

export const TRUYTINH_RARITY_PAYOUTS = Object.freeze({
  common: Object.freeze({ baseLt: 162, tinhHuy: 4 }),
  rare: Object.freeze({ baseLt: 203, tinhHuy: 6 }),
  epic: Object.freeze({ baseLt: 259, tinhHuy: 10 }),
  mythic: Object.freeze({ baseLt: 356, tinhHuy: 16 }),
});

export const TRUYTINH_QUADRANTS = Object.freeze([
  Object.freeze({ id: 'thanh_long', name: 'Đông Phương Thanh Long', element: 'Mộc', emoji_key: 'su_el_moc' }),
  Object.freeze({ id: 'bach_ho', name: 'Tây Phương Bạch Hổ', element: 'Kim', emoji_key: 'su_el_kim' }),
  Object.freeze({ id: 'chu_tuoc', name: 'Nam Phương Chu Tước', element: 'Hỏa', emoji_key: 'su_el_hoa' }),
  Object.freeze({ id: 'huyen_vu', name: 'Bắc Phương Huyền Vũ', element: 'Thủy', emoji_key: 'su_el_thuy' }),
]);

export const TRUYTINH_QUADRANT_BY_ID = Object.freeze(
  Object.fromEntries(TRUYTINH_QUADRANTS.map((q) => [q.id, q])),
);

export const TRUYTINH_OMENS = Object.freeze([
  Object.freeze({
    id: 'sao_bang',
    name: 'Sao Băng Xẹt Đỉnh',
    short_name: 'Sao Băng',
    hint: 'Sao băng lao nhanh qua đỉnh kính — hợp dùng Thu Tinh Võng đón lấy quỹ đạo.',
    optimal_action: 'thu_tinh_vong',
    neutral_action: 'dan_thien_khi',
    mismatch_action: 'ngung_nguyet_kinh',
    emoji_key: 'tt_sao_bang',
  }),
  Object.freeze({
    id: 'nguyet_hoa',
    name: 'Nguyệt Hoa Tụ Kính',
    short_name: 'Nguyệt Hoa',
    hint: 'Ánh trăng ngưng tụ tâm kính — hợp dùng Ngưng Nguyệt Kính hội tụ ngân hoa.',
    optimal_action: 'ngung_nguyet_kinh',
    neutral_action: 'thu_tinh_vong',
    mismatch_action: 'dan_thien_khi',
    emoji_key: 'tt_nguyet_hoa',
  }),
  Object.freeze({
    id: 'tinh_van',
    name: 'Tinh Vân Xoáy',
    short_name: 'Tinh Vân',
    hint: 'Dải tinh vân cuộn xoáy vòm trời — hợp dùng Dẫn Thiên Khí điều hòa tinh mạch.',
    optimal_action: 'dan_thien_khi',
    neutral_action: 'ngung_nguyet_kinh',
    mismatch_action: 'thu_tinh_vong',
    emoji_key: 'tt_tinh_van',
  }),
]);

export const TRUYTINH_OMEN_BY_ID = Object.freeze(
  Object.fromEntries(TRUYTINH_OMENS.map((o) => [o.id, o])),
);

export const TRUYTINH_ACTIONS = Object.freeze([
  Object.freeze({
    id: 'thu_tinh_vong',
    name: 'Thu Tinh Võng',
    short_name: 'Thu Tinh Võng',
    counter_omen: 'sao_bang',
    aliases: Object.freeze(['thu_tinh_vong', 'thutinhvong', 'vong', 'thu_vong', 'sao_bang']),
  }),
  Object.freeze({
    id: 'ngung_nguyet_kinh',
    name: 'Ngưng Nguyệt Kính',
    short_name: 'Ngưng Nguyệt Kính',
    counter_omen: 'nguyet_hoa',
    aliases: Object.freeze(['ngung_nguyet_kinh', 'ngungnguyetkinh', 'kinh', 'nguyet_kinh', 'nguyet_hoa']),
  }),
  Object.freeze({
    id: 'dan_thien_khi',
    name: 'Dẫn Thiên Khí',
    short_name: 'Dẫn Thiên Khí',
    counter_omen: 'tinh_van',
    aliases: Object.freeze(['dan_thien_khi', 'danthienkhi', 'khi', 'thien_khi', 'tinh_van']),
  }),
]);

export const TRUYTINH_ACTION_BY_ID = Object.freeze(
  Object.fromEntries(TRUYTINH_ACTIONS.map((a) => [a.id, a])),
);

export const TRUYTINH_TOOL_TIERS = Object.freeze([
  Object.freeze({ tier: 1, id: 'kinh_tinh_ban_t1', name: 'Kính Tinh Bàn Đồng Cổ', cost_tinh_huy: 0, cost_lt: 0, bonus_mult: 0.0, tinh_huy_bonus: 0 }),
  Object.freeze({ tier: 2, id: 'kinh_tinh_ban_t2', name: 'Kính Tinh Bàn Ngân Quang', cost_tinh_huy: 180, cost_lt: 0, bonus_mult: 0.045, tinh_huy_bonus: 1 }),
  Object.freeze({ tier: 3, id: 'kinh_tinh_ban_t3', name: 'Kính Tinh Bàn Lưu Ly', cost_tinh_huy: 450, cost_lt: 0, bonus_mult: 0.09, tinh_huy_bonus: 2 }),
  Object.freeze({ tier: 4, id: 'kinh_tinh_ban_t4', name: 'Kính Tinh Bàn Tử Vi', cost_tinh_huy: 900, cost_lt: 0, bonus_mult: 0.135, tinh_huy_bonus: 3 }),
  Object.freeze({ tier: 5, id: 'kinh_tinh_ban_t5', name: 'Kính Tinh Bàn Thái Ất Chí Tôn', cost_tinh_huy: 1600, cost_lt: 0, bonus_mult: 0.18, tinh_huy_bonus: 4 }),
]);

export const TRUYTINH_TOOL_BY_TIER = Object.freeze(
  Object.fromEntries(TRUYTINH_TOOL_TIERS.map((t) => [t.tier, t])),
);

// Nhị Thập Bát Tú Đồ Giám — 28 Canonical Constellations (7 per quadrant: 3 common, 2 rare, 1 epic, 1 mythic)
export const TRUYTINH_CONSTELLATIONS = Object.freeze([
  // Đông Phương Thanh Long (7)
  Object.freeze({ id: 'giac_moc_giao', name: 'Giác Mộc Giao', quadrant: 'thanh_long', rarity: 'common', order: 1 }),
  Object.freeze({ id: 'cang_kim_long', name: 'Cang Kim Long', quadrant: 'thanh_long', rarity: 'common', order: 2 }),
  Object.freeze({ id: 'de_tho_lac', name: 'Đê Thổ Lạc', quadrant: 'thanh_long', rarity: 'common', order: 3 }),
  Object.freeze({ id: 'phong_nhat_tho', name: 'Phòng Nhật Thố', quadrant: 'thanh_long', rarity: 'rare', order: 4 }),
  Object.freeze({ id: 'tam_nguyet_ho', name: 'Tâm Nguyệt Hồ', quadrant: 'thanh_long', rarity: 'rare', order: 5 }),
  Object.freeze({ id: 'vi_hoa_ho', name: 'Vĩ Hỏa Hổ', quadrant: 'thanh_long', rarity: 'epic', order: 6 }),
  Object.freeze({ id: 'co_thuy_bao', name: 'Cơ Thủy Báo', quadrant: 'thanh_long', rarity: 'mythic', order: 7 }),
  // Tây Phương Bạch Hổ (7)
  Object.freeze({ id: 'khue_moc_lang', name: 'Khuê Mộc Lang', quadrant: 'bach_ho', rarity: 'common', order: 8 }),
  Object.freeze({ id: 'lau_kim_cau', name: 'Lâu Kim Cẩu', quadrant: 'bach_ho', rarity: 'common', order: 9 }),
  Object.freeze({ id: 'vi_tho_tri', name: 'Vị Thổ Trĩ', quadrant: 'bach_ho', rarity: 'common', order: 10 }),
  Object.freeze({ id: 'mao_nhat_ke', name: 'Mão Nhật Kê', quadrant: 'bach_ho', rarity: 'rare', order: 11 }),
  Object.freeze({ id: 'tat_nguyet_o', name: 'Tất Nguyệt Ô', quadrant: 'bach_ho', rarity: 'rare', order: 12 }),
  Object.freeze({ id: 'chuy_hoa_hau', name: 'Chủy Hỏa Hầu', quadrant: 'bach_ho', rarity: 'epic', order: 13 }),
  Object.freeze({ id: 'sam_thuy_vien', name: 'Sâm Thủy Viên', quadrant: 'bach_ho', rarity: 'mythic', order: 14 }),
  // Nam Phương Chu Tước (7)
  Object.freeze({ id: 'tinh_moc_han', name: 'Tỉnh Mộc Hãn', quadrant: 'chu_tuoc', rarity: 'common', order: 15 }),
  Object.freeze({ id: 'quy_kim_duong', name: 'Quỷ Kim Dương', quadrant: 'chu_tuoc', rarity: 'common', order: 16 }),
  Object.freeze({ id: 'lieu_tho_chuong', name: 'Liễu Thổ Chương', quadrant: 'chu_tuoc', rarity: 'common', order: 17 }),
  Object.freeze({ id: 'tinh_nhat_ma', name: 'Tinh Nhật Mã', quadrant: 'chu_tuoc', rarity: 'rare', order: 18 }),
  Object.freeze({ id: 'truong_nguyet_loc', name: 'Trương Nguyệt Lộc', quadrant: 'chu_tuoc', rarity: 'rare', order: 19 }),
  Object.freeze({ id: 'duc_hoa_xa', name: 'Dực Hỏa Xà', quadrant: 'chu_tuoc', rarity: 'epic', order: 20 }),
  Object.freeze({ id: 'chan_thuy_dan', name: 'Chẩn Thủy Dẫn', quadrant: 'chu_tuoc', rarity: 'mythic', order: 21 }),
  // Bắc Phương Huyền Vũ (7)
  Object.freeze({ id: 'dau_moc_giai', name: 'Đẩu Mộc Giải', quadrant: 'huyen_vu', rarity: 'common', order: 22 }),
  Object.freeze({ id: 'nguu_kim_nguu', name: 'Ngưu Kim Ngưu', quadrant: 'huyen_vu', rarity: 'common', order: 23 }),
  Object.freeze({ id: 'nu_tho_buc', name: 'Nữ Thổ Bức', quadrant: 'huyen_vu', rarity: 'common', order: 24 }),
  Object.freeze({ id: 'hu_nhat_thu', name: 'Hư Nhật Thử', quadrant: 'huyen_vu', rarity: 'rare', order: 25 }),
  Object.freeze({ id: 'nguy_nguyet_yen', name: 'Nguy Nguyệt Yến', quadrant: 'huyen_vu', rarity: 'rare', order: 26 }),
  Object.freeze({ id: 'that_hoa_tru', name: 'Thất Hỏa Trư', quadrant: 'huyen_vu', rarity: 'epic', order: 27 }),
  Object.freeze({ id: 'bich_thuy_du', name: 'Bích Thủy Du', quadrant: 'huyen_vu', rarity: 'mythic', order: 28 }),
]);

export const TRUYTINH_CONSTELLATION_BY_ID = Object.freeze(
  Object.fromEntries(TRUYTINH_CONSTELLATIONS.map((c) => [c.id, c])),
);

export const TRUYTINH_CONSTELLATIONS_BY_RARITY = Object.freeze({
  common: Object.freeze(TRUYTINH_CONSTELLATIONS.filter((c) => c.rarity === 'common')),
  rare: Object.freeze(TRUYTINH_CONSTELLATIONS.filter((c) => c.rarity === 'rare')),
  epic: Object.freeze(TRUYTINH_CONSTELLATIONS.filter((c) => c.rarity === 'epic')),
  mythic: Object.freeze(TRUYTINH_CONSTELLATIONS.filter((c) => c.rarity === 'mythic')),
});

export const TRUYTINH_CODEX_MILESTONES = Object.freeze([7, 14, 21, 28]);

// =========================================================================
// 2. /batdiep — « BÁCH HOA BỘ ĐIỆP »
// =========================================================================
export const BATDIEP_DAILY_TURNS = 12;
export const BATDIEP_CHIME_SLOTS = 2;
export const BATDIEP_CHIME_CAP_HOURS = 6;
export const BATDIEP_CHIME_MIN_CLAIM_HOURS = 1;
export const BATDIEP_CHIME_LT_PER_HOUR = 16.5;       // 2 chimes x 6h x 4 rounds/day = 792 LT/day (5,544 LT/wk — -25% calibrated)
export const BATDIEP_CHIME_PHAN_TIEN_PER_HOUR = 1;   // 2 chimes x 6h = 12 Phấn Tiên per 6h cycle
export const BATDIEP_FIRST_DISCOVERY_PHAN_TIEN = 12;

export const BATDIEP_RARITY_PAYOUTS = Object.freeze({
  common: Object.freeze({ baseLt: 108, phanTien: 3 }),
  rare: Object.freeze({ baseLt: 135, phanTien: 5 }),
  epic: Object.freeze({ baseLt: 173, phanTien: 8 }),
  mythic: Object.freeze({ baseLt: 238, phanTien: 14 }),
});

export const BATDIEP_SEASONS = Object.freeze([
  Object.freeze({ id: 'xuan', name: 'Xuân Hoa Tiên Cảnh', short_name: 'Mùa Xuân', emoji_key: 'bd_diep_xuan_ha', color: '#f472b6' }),
  Object.freeze({ id: 'ha', name: 'Hạ Nhật Liên Trì', short_name: 'Mùa Hạ', emoji_key: 'bd_diep_xuan_ha', color: '#f59e0b' }),
  Object.freeze({ id: 'thu', name: 'Thu Phong Phong Diệp', short_name: 'Mùa Thu', emoji_key: 'bd_diep_thu_dong', color: '#ea580c' }),
  Object.freeze({ id: 'dong', name: 'Đông Tuyết Hàn Mai', short_name: 'Mùa Đông', emoji_key: 'bd_diep_thu_dong', color: '#38bdf8' }),
]);

export const BATDIEP_SEASON_BY_ID = Object.freeze(
  Object.fromEntries(BATDIEP_SEASONS.map((s) => [s.id, s])),
);

export const BATDIEP_RHYTHMS = Object.freeze([
  Object.freeze({
    id: 'dau_nhuy',
    name: 'Đậu Nhụy',
    short_name: 'Đậu Nhụy',
    hint: 'Linh điệp đang khép cánh hút mật trên nhụy hoa — hợp dùng Vợt Nhẹ tiến gần êm ái.',
    optimal_action: 'vot_nhe',
    neutral_action: 'chieu_huong',
    mismatch_action: 'don_gio',
  }),
  Object.freeze({
    id: 'luon_gio',
    name: 'Lượn Gió',
    short_name: 'Lượn Gió',
    hint: 'Linh điệp lượn vòng theo luồng linh phong — hợp dùng Đón Gió bắt đúng nhịp cánh.',
    optimal_action: 'don_gio',
    neutral_action: 'vot_nhe',
    mismatch_action: 'chieu_huong',
  }),
  Object.freeze({
    id: 'an_suong',
    name: 'Ẩn Sương',
    short_name: 'Ẩn Sương',
    hint: 'Linh điệp ẩn bóng trong màn sương hoa — hợp dùng Chiếu Hương dẫn linh điệp hiện hình.',
    optimal_action: 'chieu_huong',
    neutral_action: 'don_gio',
    mismatch_action: 'vot_nhe',
  }),
]);

export const BATDIEP_RHYTHM_BY_ID = Object.freeze(
  Object.fromEntries(BATDIEP_RHYTHMS.map((r) => [r.id, r])),
);

export const BATDIEP_ACTIONS = Object.freeze([
  Object.freeze({
    id: 'vot_nhe',
    name: 'Vợt Nhẹ',
    short_name: 'Vợt Nhẹ',
    counter_rhythm: 'dau_nhuy',
    aliases: Object.freeze(['vot_nhe', 'votnhe', 'vot', 'nhe', 'dau_nhuy']),
  }),
  Object.freeze({
    id: 'don_gio',
    name: 'Đón Gió',
    short_name: 'Đón Gió',
    counter_rhythm: 'luon_gio',
    aliases: Object.freeze(['don_gio', 'dongio', 'gio', 'luon_gio']),
  }),
  Object.freeze({
    id: 'chieu_huong',
    name: 'Chiếu Hương',
    short_name: 'Chiếu Hương',
    counter_rhythm: 'an_suong',
    aliases: Object.freeze(['chieu_huong', 'chieuhuong', 'huong', 'chieu', 'an_suong']),
  }),
]);

export const BATDIEP_ACTION_BY_ID = Object.freeze(
  Object.fromEntries(BATDIEP_ACTIONS.map((a) => [a.id, a])),
);

export const BATDIEP_NET_TIERS = Object.freeze([
  Object.freeze({ tier: 1, id: 'vot_to_tien_t1', name: 'Vợt Tơ Trúc Thanh', cost_phan_tien: 0, cost_lt: 0, bonus_mult: 0.0, phan_tien_bonus: 0 }),
  Object.freeze({ tier: 2, id: 'vot_to_tien_t2', name: 'Vợt Tơ Ngọc Điệp', cost_phan_tien: 220, cost_lt: 0, bonus_mult: 0.045, phan_tien_bonus: 1 }),
  Object.freeze({ tier: 3, id: 'vot_to_tien_t3', name: 'Vợt Tơ Bách Hoa', cost_phan_tien: 550, cost_lt: 0, bonus_mult: 0.09, phan_tien_bonus: 2 }),
  Object.freeze({ tier: 4, id: 'vot_to_tien_t4', name: 'Vợt Tơ Lưu Quang', cost_phan_tien: 1100, cost_lt: 0, bonus_mult: 0.135, phan_tien_bonus: 3 }),
  Object.freeze({ tier: 5, id: 'vot_to_tien_t5', name: 'Vợt Tơ Tiên Đế Chí Tôn', cost_phan_tien: 1900, cost_lt: 0, bonus_mult: 0.18, phan_tien_bonus: 4 }),
]);

export const BATDIEP_NET_BY_TIER = Object.freeze(
  Object.fromEntries(BATDIEP_NET_TIERS.map((t) => [t.tier, t])),
);

// Bách Trùng Điệp Phổ — 40 Butterflies (10 per season: 4 common, 3 rare, 2 epic, 1 mythic)
export const BATDIEP_BUTTERFLIES = Object.freeze([
  // Mùa Xuân (10)
  Object.freeze({ id: 'bd_xuan_dao_hoa', name: 'Đào Hoa Phấn Điệp', season: 'xuan', rarity: 'common', order: 1 }),
  Object.freeze({ id: 'bd_xuan_thanh_lieu', name: 'Thanh Liễu Khinh Điệp', season: 'xuan', rarity: 'common', order: 2 }),
  Object.freeze({ id: 'bd_xuan_suong_mai', name: 'Sương Mai Bạch Điệp', season: 'xuan', rarity: 'common', order: 3 }),
  Object.freeze({ id: 'bd_xuan_luc_ngoc', name: 'Lục Ngọc Thảo Điệp', season: 'xuan', rarity: 'common', order: 4 }),
  Object.freeze({ id: 'bd_xuan_anh_dao', name: 'Anh Đào Lạc Điệp', season: 'xuan', rarity: 'rare', order: 5 }),
  Object.freeze({ id: 'bd_xuan_van_hanh', name: 'Vân Hạnh Linh Điệp', season: 'xuan', rarity: 'rare', order: 6 }),
  Object.freeze({ id: 'bd_xuan_linh_lan', name: 'Linh Lan Hương Điệp', season: 'xuan', rarity: 'rare', order: 7 }),
  Object.freeze({ id: 'bd_xuan_xuan_phong', name: 'Xuân Phong Kim Điệp', season: 'xuan', rarity: 'epic', order: 8 }),
  Object.freeze({ id: 'bd_xuan_bach_hoa', name: 'Bách Hoa Tiên Điệp', season: 'xuan', rarity: 'epic', order: 9 }),
  Object.freeze({ id: 'bd_xuan_thanh_de', name: 'Thanh Đế Phượng Điệp', season: 'xuan', rarity: 'mythic', order: 10 }),
  // Mùa Hạ (10)
  Object.freeze({ id: 'bd_ha_lien_hoa', name: 'Liên Hoa Phấn Điệp', season: 'ha', rarity: 'common', order: 11 }),
  Object.freeze({ id: 'bd_ha_nhat_quang', name: 'Nhật Quang Hoàng Điệp', season: 'ha', rarity: 'common', order: 12 }),
  Object.freeze({ id: 'bd_ha_bich_thuy', name: 'Bích Thủy Thanh Điệp', season: 'ha', rarity: 'common', order: 13 }),
  Object.freeze({ id: 'bd_ha_hoa_vu', name: 'Hỏa Vũ Chu Điệp', season: 'ha', rarity: 'common', order: 14 }),
  Object.freeze({ id: 'bd_ha_phuong_vi', name: 'Phượng Vĩ Xích Điệp', season: 'ha', rarity: 'rare', order: 15 }),
  Object.freeze({ id: 'bd_ha_quynh_hoa', name: 'Quỳnh Hoa Dạ Điệp', season: 'ha', rarity: 'rare', order: 16 }),
  Object.freeze({ id: 'bd_ha_kim_lien', name: 'Kim Liên Linh Điệp', season: 'ha', rarity: 'rare', order: 17 }),
  Object.freeze({ id: 'bd_ha_xich_duong', name: 'Xích Dương Lưu Điệp', season: 'ha', rarity: 'epic', order: 18 }),
  Object.freeze({ id: 'bd_ha_ha_vu', name: 'Hạ Vũ Cầu Vồng Điệp', season: 'ha', rarity: 'epic', order: 19 }),
  Object.freeze({ id: 'bd_ha_chu_tuoc', name: 'Chu Tước Viêm Điệp', season: 'ha', rarity: 'mythic', order: 20 }),
  // Mùa Thu (10)
  Object.freeze({ id: 'bd_thu_phong_diep', name: 'Phong Diệp Hồng Điệp', season: 'thu', rarity: 'common', order: 21 }),
  Object.freeze({ id: 'bd_thu_kim_cuc', name: 'Kim Cúc Hoàng Điệp', season: 'thu', rarity: 'common', order: 22 }),
  Object.freeze({ id: 'bd_thu_nguyet_anh', name: 'Nguyệt Ảnh Ngân Điệp', season: 'thu', rarity: 'common', order: 23 }),
  Object.freeze({ id: 'bd_thu_que_huong', name: 'Quế Hương Ngọc Điệp', season: 'thu', rarity: 'common', order: 24 }),
  Object.freeze({ id: 'bd_thu_thach_luu', name: 'Thạch Lựu Châu Điệp', season: 'thu', rarity: 'rare', order: 25 }),
  Object.freeze({ id: 'bd_thu_lam_thu', name: 'Lam Thu Bích Điệp', season: 'thu', rarity: 'rare', order: 26 }),
  Object.freeze({ id: 'bd_thu_ngan_hanh', name: 'Ngân Hạnh Linh Điệp', season: 'thu', rarity: 'rare', order: 27 }),
  Object.freeze({ id: 'bd_thu_thu_nguyet', name: 'Thu Nguyệt Lưu Ly Điệp', season: 'thu', rarity: 'epic', order: 28 }),
  Object.freeze({ id: 'bd_thu_hong_tran', name: 'Hồng Trần Huyễn Điệp', season: 'thu', rarity: 'epic', order: 29 }),
  Object.freeze({ id: 'bd_thu_bach_ho', name: 'Bạch Hổ Kim Điệp', season: 'thu', rarity: 'mythic', order: 30 }),
  // Mùa Đông (10)
  Object.freeze({ id: 'bd_dong_tuyet_hoa', name: 'Tuyết Hoa Băng Điệp', season: 'dong', rarity: 'common', order: 31 }),
  Object.freeze({ id: 'bd_dong_han_mai', name: 'Hàn Mai Bạch Điệp', season: 'dong', rarity: 'common', order: 32 }),
  Object.freeze({ id: 'bd_dong_suong_lam', name: 'Sương Lam Khinh Điệp', season: 'dong', rarity: 'common', order: 33 }),
  Object.freeze({ id: 'bd_dong_thuy_tinh', name: 'Thủy Tinh Minh Điệp', season: 'dong', rarity: 'common', order: 34 }),
  Object.freeze({ id: 'bd_dong_bach_ngoc', name: 'Bạch Ngọc Hàn Điệp', season: 'dong', rarity: 'rare', order: 35 }),
  Object.freeze({ id: 'bd_dong_ngan_tuyet', name: 'Ngân Tuyết Linh Điệp', season: 'dong', rarity: 'rare', order: 36 }),
  Object.freeze({ id: 'bd_dong_bang_tam', name: 'Băng Tâm Lam Điệp', season: 'dong', rarity: 'rare', order: 37 }),
  Object.freeze({ id: 'bd_dong_cuc_quang', name: 'Cực Quang Huyền Điệp', season: 'dong', rarity: 'epic', order: 38 }),
  Object.freeze({ id: 'bd_dong_tuyet_lien', name: 'Tuyết Liên Tiên Điệp', season: 'dong', rarity: 'epic', order: 39 }),
  Object.freeze({ id: 'bd_dong_huyen_vu', name: 'Huyền Vũ Băng Phượng Điệp', season: 'dong', rarity: 'mythic', order: 40 }),
]);

export const BATDIEP_BUTTERFLY_BY_ID = Object.freeze(
  Object.fromEntries(BATDIEP_BUTTERFLIES.map((b) => [b.id, b])),
);

export const BATDIEP_BUTTERFLIES_BY_SEASON_RARITY = Object.freeze(
  Object.fromEntries(
    BATDIEP_SEASONS.map((s) => [
      s.id,
      Object.freeze({
        common: Object.freeze(BATDIEP_BUTTERFLIES.filter((b) => b.season === s.id && b.rarity === 'common')),
        rare: Object.freeze(BATDIEP_BUTTERFLIES.filter((b) => b.season === s.id && b.rarity === 'rare')),
        epic: Object.freeze(BATDIEP_BUTTERFLIES.filter((b) => b.season === s.id && b.rarity === 'epic')),
        mythic: Object.freeze(BATDIEP_BUTTERFLIES.filter((b) => b.season === s.id && b.rarity === 'mythic')),
      }),
    ]),
  ),
);

export const BATDIEP_CODEX_MILESTONES = Object.freeze([10, 20, 30, 40]);

// =========================================================================
// 3. PURE DETERMINISTIC HELPERS (PRNG, UTC+7, SEASONS, RESONANCE, MULT CAP)
// =========================================================================

export function createSeededRng(seed = 1337) {
  let a = (Number(seed) >>> 0) || 1;
  return function nextRandom() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function toValidNowDate(rawNow) {
  if (rawNow instanceof Date && Number.isFinite(rawNow.getTime())) return rawNow;
  if (typeof rawNow === 'number' || typeof rawNow === 'string') {
    const d = new Date(rawNow);
    if (Number.isFinite(d.getTime())) return d;
  }
  return new Date();
}

export function getVnDateKey(now = new Date()) {
  const safe = toValidNowDate(now);
  return new Date(safe.getTime() + VN_UTC_OFFSET_MS).toISOString().slice(0, 10);
}

export function getVnMondayWeekKey(now = new Date()) {
  const safe = toValidNowDate(now);
  const vnDate = new Date(safe.getTime() + VN_UTC_OFFSET_MS);
  const vnDay = vnDate.getUTCDay();
  const diffToMonday = vnDay === 0 ? -6 : 1 - vnDay;
  const monday = new Date(Date.UTC(vnDate.getUTCFullYear(), vnDate.getUTCMonth(), vnDate.getUTCDate() + diffToMonday));
  const y = monday.getUTCFullYear();
  const m = String(monday.getUTCMonth() + 1).padStart(2, '0');
  const d = String(monday.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getCurrentBatdiepSeason(now = new Date(), seasonOverride = null) {
  if (seasonOverride && BATDIEP_SEASON_BY_ID[String(seasonOverride).trim().toLowerCase()]) {
    return BATDIEP_SEASON_BY_ID[String(seasonOverride).trim().toLowerCase()];
  }
  const weekKey = getVnMondayWeekKey(now);
  const [y, m, d] = weekKey.split('-').map(Number);
  const mondayEpochWeeks = Math.floor(Date.UTC(y, m - 1, d) / (7 * 86_400_000));
  const idx = ((mondayEpochWeeks % BATDIEP_SEASONS.length) + BATDIEP_SEASONS.length) % BATDIEP_SEASONS.length;
  return BATDIEP_SEASONS[idx];
}

export function foldViActionKey(raw) {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function resolveTruytinhActionId(raw) {
  const clean = foldViActionKey(raw);
  if (!clean) return null;
  if (TRUYTINH_ACTION_BY_ID[clean]) return clean;
  for (const a of TRUYTINH_ACTIONS) {
    if (a.aliases.includes(clean)) return a.id;
  }
  return null;
}

export function resolveBatdiepActionId(raw) {
  const clean = foldViActionKey(raw);
  if (!clean) return null;
  if (BATDIEP_ACTION_BY_ID[clean]) return clean;
  for (const a of BATDIEP_ACTIONS) {
    if (a.aliases.includes(clean)) return a.id;
  }
  return null;
}

export function resolveTruytinhActionResonance(omenId, actionId) {
  const omen = TRUYTINH_OMEN_BY_ID[omenId] || TRUYTINH_OMENS[0];
  if (actionId === omen.optimal_action) {
    return { quality: 'optimal', label: 'Thiên Nhân Hợp Nhất', multiplier: 1.2, tinhHuyBonus: 2 };
  }
  if (actionId === omen.neutral_action) {
    return { quality: 'neutral', label: 'Bình Ổn Quan Tinh', multiplier: 1.0, tinhHuyBonus: 1 };
  }
  return { quality: 'mismatch', label: 'Nghịch Quỹ Tinh Tượng', multiplier: 0.85, tinhHuyBonus: 0 };
}

export function resolveBatdiepActionResonance(rhythmId, actionId) {
  const rhythm = BATDIEP_RHYTHM_BY_ID[rhythmId] || BATDIEP_RHYTHMS[0];
  if (actionId === rhythm.optimal_action) {
    return { quality: 'optimal', label: 'Thuận Nhịp Linh Điệp', multiplier: 1.2, phanTienBonus: 2 };
  }
  if (actionId === rhythm.neutral_action) {
    return { quality: 'neutral', label: 'Nhịp Điệp Hài Hòa', multiplier: 1.0, phanTienBonus: 1 };
  }
  return { quality: 'mismatch', label: 'Lệch Nhịp Cánh Hoa', multiplier: 0.85, phanTienBonus: 0 };
}

export function rollRarityKey(rng = Math.random) {
  const draw = Math.min(0.999999999, Math.max(0, Number(rng()) || 0)) * 100;
  if (draw < DAILY_RARITY_META.common.weight) return 'common';
  if (draw < DAILY_RARITY_META.common.weight + DAILY_RARITY_META.rare.weight) return 'rare';
  if (draw < DAILY_RARITY_META.common.weight + DAILY_RARITY_META.rare.weight + DAILY_RARITY_META.epic.weight) return 'epic';
  return 'mythic';
}

/**
 * Computes the strictly-bounded internal progression multiplier [1.000 .. 1.350].
 * External Discord %LT Role bonuses are ALWAYS ignored (0.00% leakage).
 */
export function computeDailyModeInternalMultiplier({
  mode = 'truytinh',
  tier = 1,
  codexCount = 0,
  playerLevel = 1,
  petLevel = 1,
} = {}) {
  const isBatdiep = mode === 'batdiep';
  const maxCodex = isBatdiep ? BATDIEP_BUTTERFLIES.length : TRUYTINH_CONSTELLATIONS.length;
  const milestones = isBatdiep ? BATDIEP_CODEX_MILESTONES : TRUYTINH_CODEX_MILESTONES;

  const safeTier = Math.min(5, Math.max(1, Math.floor(Number(tier) || 1)));
  const safeCodex = Math.min(maxCodex, Math.max(0, Math.floor(Number(codexCount) || 0)));
  const safePlayerLevel = Math.max(1, Math.floor(Number(playerLevel) || 1));
  const safePetLevel = Math.max(1, Math.floor(Number(petLevel) || 1));
  const effectiveLevel = Math.max(safePlayerLevel, safePetLevel);

  const toolBonus = (safeTier - 1) * INTERNAL_MULT_WEIGHTS.toolStepPerTier;
  const codexSmooth = (safeCodex / maxCodex) * INTERNAL_MULT_WEIGHTS.codexSmoothMax;
  const milestonesReached = milestones.filter((m) => safeCodex >= m).length;
  const codexMilestoneBonus = milestonesReached * INTERNAL_MULT_WEIGHTS.codexMilestoneStep;
  const codexBonus = codexSmooth + codexMilestoneBonus;
  const levelBonus = Math.min(1, Math.max(0, (effectiveLevel - 1) / 99)) * INTERNAL_MULT_WEIGHTS.levelScaleMax;

  const rawMultiplier = 1.0 + toolBonus + codexBonus + levelBonus;
  const clampedVal = Math.min(DAILY_MODE_MAX_MULT, Math.max(1.0, Number(rawMultiplier.toFixed(6))));

  return {
    multiplier: clampedVal,
    rawMultiplier: Number(rawMultiplier.toFixed(6)),
    clamped: rawMultiplier > DAILY_MODE_MAX_MULT,
    maxCap: DAILY_MODE_MAX_MULT,
    externalRoleLtFactor: DAILY_MODE_EXTERNAL_ROLE_LT_FACTOR,
    externalRoleLtBonusPct: 0,
    milestonesReached,
    breakdown: {
      base: 1.0,
      toolBonus: Number(toolBonus.toFixed(4)),
      codexBonus: Number(codexBonus.toFixed(4)),
      levelBonus: Number(levelBonus.toFixed(4)),
    },
  };
}
