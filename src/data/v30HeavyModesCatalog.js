/**
 * src/data/v30HeavyModesCatalog.js
 * SuMi Ver 3.0 — Heavy Investment LT Economy Modes Catalog & Calibration:
 *  - /thuongdoan (« Vân Hải Tiên Chu Thương Đoàn » — Lv.45+, CapEx 55k -> 220k LT, OpEx 7,500 -> 9,375 LT/24h)
 *  - /tulong     (« Long Mạch Tụ Linh Đại Trận »   — Lv.75+, CapEx 65k -> 250k LT, OpEx 7,300 -> 9,125 LT/24h, 100% Private PvE)
 *
 * Core Invariants (User-Locked):
 *  - THUONGDOAN_UNLOCK_LEVEL = 45 (strictly reject Lv. <= 44)
 *  - TULONG_UNLOCK_LEVEL     = 75 (strictly reject Lv. <= 74)
 *  - HEAVY_MODE_MAX_MULT     = 1.250 (exact +25.0% spread Tier 1 -> Tier 4)
 *  - External Discord %LT Role multipliers have 0.00% effect (HEAVY_MODE_EXTERNAL_ROLE_LT_FACTOR = 0)
 *  - 100% Principal Protection: CapEx tier is NEVER damaged/downgraded; unhandled offline events ALWAYS settle
 *    grossPayout >= opexPaid + Math.round(expectedBaseNet * 0.65) (0% principal loss).
 *  - Zero raw Windows Unicode pictographs; pure ESM with zero circular imports.
 */

import { foldViActionKey, toValidNowDate } from './v30DailyModesCatalog.js';

export { foldViActionKey, toValidNowDate };

export const THUONGDOAN_UNLOCK_LEVEL = 45;
export const TULONG_UNLOCK_LEVEL = 75;
export const HEAVY_MODE_MAX_MULT = 1.25;
export const HEAVY_MODE_EXTERNAL_ROLE_LT_FACTOR = 0;

export const HEAVY_CYCLE_DURATION_HOURS = 24;
export const HEAVY_CYCLE_DURATION_MS = HEAVY_CYCLE_DURATION_HOURS * 3_600_000;
export const HEAVY_EVENT_SPAWN_DELAY_HOURS = 4;
export const HEAVY_EVENT_SPAWN_DELAY_MS = HEAVY_EVENT_SPAWN_DELAY_HOURS * 3_600_000;

export const HEAVY_BASE_WEEKLY_NET_LT = 33_750; // -25% calibrated (was 45,000 -> 33,750 LT/wk T1; 42,188 LT/wk T4)
export const HEAVY_BASE_DAILY_NET_FLOAT = HEAVY_BASE_WEEKLY_NET_LT / 7; // 4,821.4285... LT/day -> 33,750 LT/wk
export const HEAVY_UNHANDLED_EVENT_MIN_NET_RATIO = 0.65;
export const HEAVY_UNHANDLED_EVENT_BASE_FACTOR = 0.68;
export const THUONGDOAN_CAPTAIN_SYNERGY_RECOVERY = 0.04;
export const HEAVY_COMBINED_CAPEX_TOTAL_LT = 470_000; // 220,000 + 250,000

// Safe Ver 3.0 Batch-6 emoji fallback keys (verified live in src/config/custom_emojis.json)
// Once Task 12 ingests Batch-6 economy icons, `em(key)` resolves directly to the uploaded icon.
export const V30_HEAVY_EMOJI_FALLBACKS = Object.freeze({
  td_phi_thuyen_t1: 'ui_compass_dir',
  td_phi_thuyen_t4: 'dao_ap_crest',
  td_kien_hang_si: 'dungeon_chest_buff',
  td_hai_do_cuu_chau: 'su_wiki_scroll',
  td_bao_linh_khi: 'su_el_loi',
  td_an_thuong_hoi: 'daily_shop_emblem',
  tl_tran_ban_bat_quai: 'ui_compass_dir',
  tl_linh_thach_moi: 'su_linhthach',
  tl_tran_ky: 'dao_ap_crest',
  tl_dia_hoa_xung: 'su_el_hoa',
  tl_nguyen_khoi_cuc_pham: 'su_el_hondon',
  tl_long_mach_cuc: 'su_realm_star',
});

// =========================================================================
// 1. /thuongdoan — « VÂN HẢI TIÊN CHU THƯƠNG ĐOÀN » (Lv.45+)
// =========================================================================
export const THUONGDOAN_SHIP_TIERS = Object.freeze([
  Object.freeze({
    tier: 1,
    id: 'td_ship_t1',
    name: 'Linh Chu Mộc Lan',
    capexTotal: 55_000,
    capexIncremental: 55_000,
    opexPerCycle: 7_500,
    opexPerWeek: 52_500,
    multiplier: 1.0,
    displayMult: '1.000x',
    expectedDailyNet: 4_821,
    expectedWeeklyNet: 33_750,
    emoji_key: 'td_phi_thuyen_t1',
  }),
  Object.freeze({
    tier: 2,
    id: 'td_ship_t2',
    name: 'Bích Ngọc Phi Chu',
    capexTotal: 105_000,
    capexIncremental: 50_000,
    opexPerCycle: 8_125,
    opexPerWeek: 56_875,
    multiplier: 13 / 12,
    displayMult: '1.083x',
    expectedDailyNet: 5_223,
    expectedWeeklyNet: 36_563,
    emoji_key: 'td_phi_thuyen_t1',
  }),
  Object.freeze({
    tier: 3,
    id: 'td_ship_t3',
    name: 'Vân Hải Bảo Hạm',
    capexTotal: 160_000,
    capexIncremental: 55_000,
    opexPerCycle: 8_750,
    opexPerWeek: 61_250,
    multiplier: 14 / 12,
    displayMult: '1.167x',
    expectedDailyNet: 5_625,
    expectedWeeklyNet: 39_375,
    emoji_key: 'td_phi_thuyen_t4',
  }),
  Object.freeze({
    tier: 4,
    id: 'td_ship_t4',
    name: 'Hoàng Kim Thiên Chu Chí Tôn',
    capexTotal: 220_000,
    capexIncremental: 60_000,
    opexPerCycle: 9_375,
    opexPerWeek: 65_625,
    multiplier: 1.25,
    displayMult: '1.250x',
    expectedDailyNet: 6_027,
    expectedWeeklyNet: 42_188,
    emoji_key: 'td_phi_thuyen_t4',
  }),
]);

export const THUONGDOAN_SHIP_BY_TIER = Object.freeze(
  Object.fromEntries(THUONGDOAN_SHIP_TIERS.map((t) => [t.tier, t])),
);

export const THUONGDOAN_ROUTES = Object.freeze([
  Object.freeze({
    id: 'thanh_long_hai_dao',
    name: 'Thanh Long Hải Đạo',
    region: 'Đông Hải -> Thanh Long Châu',
    description: 'Thủy lộ hiền hòa qua vùng biển Đông Thanh Long, sóng êm gió thuận.',
    affinityElements: Object.freeze(['moc', 'thuy']),
    affinityLabel: 'Mộc / Thủy',
    spread: 0.04,
    riskLabel: 'Ổn Định (±4%)',
    emoji_key: 'su_el_moc',
    aliases: Object.freeze(['thanh_long_hai_dao', 'thanh_long', 'hai_dao', '1']),
  }),
  Object.freeze({
    id: 'bach_ho_thuong_lo',
    name: 'Bạch Hổ Thương Lộ',
    region: 'Tây Mạc -> Bạch Hổ Thành',
    description: 'Không lộ băng qua thương cảng Tây Mạc, biên độ giao thương cân bằng.',
    affinityElements: Object.freeze(['kim', 'tho']),
    affinityLabel: 'Kim / Thổ',
    spread: 0.07,
    riskLabel: 'Cân Bằng (±7%)',
    emoji_key: 'su_el_kim',
    aliases: Object.freeze(['bach_ho_thuong_lo', 'bach_ho', 'thuong_lo', '2']),
  }),
  Object.freeze({
    id: 'chu_tuoc_van_khung',
    name: 'Chu Tước Vân Khung',
    region: 'Nam Viêm -> Chu Tước Thiên Cung',
    description: 'Tầng mây cao rực lửa Nam Viêm, luồng khí biến hóa mạnh nhưng lãi đỉnh cao.',
    affinityElements: Object.freeze(['hoa', 'loi', 'quang', 'am', 'hon_don', 'hu_khong']),
    affinityLabel: 'Hỏa / Lôi / Quang / Ám / Hỗn Độn / Hư Không',
    spread: 0.10,
    riskLabel: 'Biến Động (±10%)',
    emoji_key: 'su_el_hoa',
    aliases: Object.freeze(['chu_tuoc_van_khung', 'chu_tuoc', 'van_khung', '3']),
  }),
]);

export const THUONGDOAN_ROUTE_BY_ID = Object.freeze(
  Object.fromEntries(THUONGDOAN_ROUTES.map((r) => [r.id, r])),
);

export const THUONGDOAN_EVENTS = Object.freeze([
  Object.freeze({
    id: 'bao_linh_khi',
    name: 'Bão Linh Khí',
    hint: 'Lốc linh khí cuộn xoáy trước mũi tiên chu — hạ buồm định tâm trận pháp để giữ trọn kiện hàng.',
    emoji_key: 'td_bao_linh_khi',
    choices: Object.freeze([
      Object.freeze({
        id: 'ha_buom_dinh_than',
        name: 'Hạ Buồm Định Thần',
        quality: 'optimal',
        label: 'Hóa Giải Hoàn Hảo',
        factor: 1.0,
        aliases: Object.freeze(['ha_buom_dinh_than', 'ha_buom', 'dinh_than', 'optimal', '1']),
      }),
      Object.freeze({
        id: 'vong_duong_an_toan',
        name: 'Vòng Đường An Toàn',
        quality: 'cautious',
        label: 'Bảo Toàn An Toàn',
        factor: 0.90,
        aliases: Object.freeze(['vong_duong_an_toan', 'vong_duong', 'an_toan', 'cautious', '2']),
      }),
      Object.freeze({
        id: 'xong_pha_bao_to',
        name: 'Xông Pha Bão Tố',
        quality: 'risky',
        label: 'Mạo Hiểm Vượt Bão',
        factorMin: 0.76,
        factorMax: 0.98,
        aliases: Object.freeze(['xong_pha_bao_to', 'xong_pha', 'bao_to', 'risky', '3']),
      }),
    ]),
  }),
  Object.freeze({
    id: 'thuong_doi_gap_suong',
    name: 'Thương Đội Gặp Sương',
    hint: 'Sương mù ảo ảnh phủ kín hải đồ Cửu Châu — thắp linh đăng dẫn lộ giúp thương đoàn không lạc hướng.',
    emoji_key: 'td_hai_do_cuu_chau',
    choices: Object.freeze([
      Object.freeze({
        id: 'thap_den_dan_lo',
        name: 'Thắp Đèn Dẫn Lộ',
        quality: 'optimal',
        label: 'Hóa Giải Hoàn Hảo',
        factor: 1.0,
        aliases: Object.freeze(['thap_den_dan_lo', 'thap_den', 'dan_lo', 'optimal', '1']),
      }),
      Object.freeze({
        id: 'neo_thuyen_cho_tan',
        name: 'Neo Thuyền Chờ Tan',
        quality: 'cautious',
        label: 'Bảo Toàn An Toàn',
        factor: 0.90,
        aliases: Object.freeze(['neo_thuyen_cho_tan', 'neo_thuyen', 'cho_tan', 'cautious', '2']),
      }),
      Object.freeze({
        id: 're_suong_bang_tat',
        name: 'Rẽ Sương Băng Tắt',
        quality: 'risky',
        label: 'Mạo Hiểm Băng Sương',
        factorMin: 0.76,
        factorMax: 0.98,
        aliases: Object.freeze(['re_suong_bang_tat', 're_suong', 'bang_tat', 'risky', '3']),
      }),
    ]),
  }),
  Object.freeze({
    id: 'phien_cho_dot_bien',
    name: 'Phiên Chợ Đột Biến',
    hint: 'Tỷ giá linh bảo tại bến Cửu Châu đảo chiều nhanh — chốt đơn đúng nhịp giữ trọn lãi thương hội.',
    emoji_key: 'td_an_thuong_hoi',
    choices: Object.freeze([
      Object.freeze({
        id: 'chot_don_linh_bao',
        name: 'Chốt Đơn Linh Bảo',
        quality: 'optimal',
        label: 'Giao Dịch Chuẩn Xác',
        factor: 1.0,
        aliases: Object.freeze(['chot_don_linh_bao', 'chot_don', 'linh_bao', 'optimal', '1']),
      }),
      Object.freeze({
        id: 'ban_le_an_toan',
        name: 'Bán Lẻ An Toàn',
        quality: 'cautious',
        label: 'Giữ Biên An Toàn',
        factor: 0.90,
        aliases: Object.freeze(['ban_le_an_toan', 'ban_le', 'an_toan', 'cautious', '2']),
      }),
      Object.freeze({
        id: 'om_hang_cho_gia',
        name: 'Ôm Hàng Chờ Giá',
        quality: 'risky',
        label: 'Đầu Cơ Mạo Hiểm',
        factorMin: 0.76,
        factorMax: 0.98,
        aliases: Object.freeze(['om_hang_cho_gia', 'om_hang', 'cho_gia', 'risky', '3']),
      }),
    ]),
  }),
]);

export const THUONGDOAN_EVENT_BY_ID = Object.freeze(
  Object.fromEntries(THUONGDOAN_EVENTS.map((e) => [e.id, e])),
);

// =========================================================================
// 2. /tulong — « LONG MẠCH TỤ LINH ĐẠI TRẬN » (Lv.75+, 100% Private PvE)
// =========================================================================
export const TULONG_ARRAY_TIERS = Object.freeze([
  Object.freeze({
    tier: 1,
    id: 'tl_array_t1',
    name: 'Tụ Linh Trận Sơ Khai',
    capexTotal: 65_000,
    capexIncremental: 65_000,
    opexPerCycle: 7_300,
    opexPerWeek: 51_100,
    multiplier: 1.0,
    displayMult: '1.000x',
    expectedDailyNet: 4_821,
    expectedWeeklyNet: 33_750,
    emoji_key: 'tl_tran_ban_bat_quai',
  }),
  Object.freeze({
    tier: 2,
    id: 'tl_array_t2',
    name: 'Bát Quái Long Mạch Trận',
    capexTotal: 120_000,
    capexIncremental: 55_000,
    opexPerCycle: 7_908,
    opexPerWeek: 55_356,
    multiplier: 13 / 12,
    displayMult: '1.083x',
    expectedDailyNet: 5_223,
    expectedWeeklyNet: 36_563,
    emoji_key: 'tl_tran_ky',
  }),
  Object.freeze({
    tier: 3,
    id: 'tl_array_t3',
    name: 'Cửu Cung Khai Tủy Đại Trận',
    capexTotal: 185_000,
    capexIncremental: 65_000,
    opexPerCycle: 8_517,
    opexPerWeek: 59_619,
    multiplier: 14 / 12,
    displayMult: '1.167x',
    expectedDailyNet: 5_625,
    expectedWeeklyNet: 39_375,
    emoji_key: 'tl_nguyen_khoi_cuc_pham',
  }),
  Object.freeze({
    tier: 4,
    id: 'tl_array_t4',
    name: 'Thái Cổ Đế Long Tụ Linh Trận',
    capexTotal: 250_000,
    capexIncremental: 65_000,
    opexPerCycle: 9_125,
    opexPerWeek: 63_875,
    multiplier: 1.25,
    displayMult: '1.250x',
    expectedDailyNet: 6_027,
    expectedWeeklyNet: 42_188,
    emoji_key: 'tl_long_mach_cuc',
  }),
]);

export const TULONG_ARRAY_BY_TIER = Object.freeze(
  Object.fromEntries(TULONG_ARRAY_TIERS.map((t) => [t.tier, t])),
);

export const TULONG_VEINS = Object.freeze([
  Object.freeze({
    id: 'huyen_bang_mach',
    name: 'Huyền Băng Mạch',
    depth: 'Tầng Hàn Thạch -300 trượng (PvE Cá Nhân)',
    description: 'Mạch hàn ngọc ngầm tĩnh lặng, tinh thể kết tụ đều đặn ít dao động.',
    spread: 0.04,
    riskLabel: 'Tĩnh Lặng (±4%)',
    emoji_key: 'su_el_thuy',
    aliases: Object.freeze(['huyen_bang_mach', 'huyen_bang', 'bang_mach', '1']),
  }),
  Object.freeze({
    id: 'xich_hoa_mach',
    name: 'Xích Hỏa Mạch',
    depth: 'Tầng Địa Hỏa -600 trượng (PvE Cá Nhân)',
    description: 'Mạch xích diễm sâu trong lòng đất, nhiệt áp sôi trào tạo tinh thể đậm đặc.',
    spread: 0.07,
    riskLabel: 'Sôi Trào (±7%)',
    emoji_key: 'su_el_hoa',
    aliases: Object.freeze(['xich_hoa_mach', 'xich_hoa', 'hoa_mach', '2']),
  }),
  Object.freeze({
    id: 'hon_don_tuy_mach',
    name: 'Hỗn Độn Tủy Mạch',
    depth: 'Tầng Cổ Tủy -900 trượng (PvE Cá Nhân)',
    description: 'Long mạch cổ sơ ẩn sâu trong mật thất riêng, biến động mạnh và nguyên khối rực rỡ.',
    spread: 0.10,
    riskLabel: 'Biến Hóa (±10%)',
    emoji_key: 'su_el_hondon',
    aliases: Object.freeze(['hon_don_tuy_mach', 'hon_don', 'tuy_mach', '3']),
  }),
]);

export const TULONG_VEIN_BY_ID = Object.freeze(
  Object.fromEntries(TULONG_VEINS.map((v) => [v.id, v])),
);

export const TULONG_EVENTS = Object.freeze([
  Object.freeze({
    id: 'dia_hoa_xung_mach',
    name: 'Địa Hỏa Xung Mạch',
    hint: 'Địa hỏa tầng sâu bùng lên áp sát trận nhãn — rót Hàn Ngọc Trấn Hỏa để điều hòa áp suất.',
    emoji_key: 'tl_dia_hoa_xung',
    actions: Object.freeze([
      Object.freeze({
        id: 'han_ngoc_tran_hoa',
        name: 'Hàn Ngọc Trấn Hỏa',
        quality: 'optimal',
        label: 'Trấn Áp Chuẩn Xác',
        factor: 1.0,
        aliases: Object.freeze(['han_ngoc_tran_hoa', 'han_ngoc', 'tran_hoa', 'optimal', '1']),
      }),
      Object.freeze({
        id: 'xa_ap_tu_tu',
        name: 'Xả Áp Từ Từ',
        quality: 'cautious',
        label: 'Ổn Định An Toàn',
        factor: 0.90,
        aliases: Object.freeze(['xa_ap_tu_tu', 'xa_ap', 'tu_tu', 'cautious', '2']),
      }),
      Object.freeze({
        id: 'ep_linh_tinh_nhanh',
        name: 'Ép Linh Tinh Nhanh',
        quality: 'risky',
        label: 'Cưỡng Ép Mạo Hiểm',
        factorMin: 0.76,
        factorMax: 0.98,
        aliases: Object.freeze(['ep_linh_tinh_nhanh', 'ep_linh', 'nhanh', 'risky', '3']),
      }),
    ]),
  }),
  Object.freeze({
    id: 'mach_linh_tac_nghen',
    name: 'Mạch Linh Tắc Nghẽn',
    hint: 'Tạp thạch làm nghẽn dòng dẫn long khí — xoay Bát Quái Thông Mạch để khơi thông trận tuyến.',
    emoji_key: 'tl_tran_ban_bat_quai',
    actions: Object.freeze([
      Object.freeze({
        id: 'bat_quai_thong_mach',
        name: 'Bát Quái Thông Mạch',
        quality: 'optimal',
        label: 'Khơi Thông Hoàn Hảo',
        factor: 1.0,
        aliases: Object.freeze(['bat_quai_thong_mach', 'bat_quai', 'thong_mach', 'optimal', '1']),
      }),
      Object.freeze({
        id: 'loc_cham_an_toan',
        name: 'Lọc Chậm An Toàn',
        quality: 'cautious',
        label: 'Lọc Mạch An Toàn',
        factor: 0.90,
        aliases: Object.freeze(['loc_cham_an_toan', 'loc_cham', 'an_toan', 'cautious', '2']),
      }),
      Object.freeze({
        id: 'xung_kich_pha_da',
        name: 'Xung Kích Phá Đá',
        quality: 'risky',
        label: 'Phá Đá Mạo Hiểm',
        factorMin: 0.76,
        factorMax: 0.98,
        aliases: Object.freeze(['xung_kich_pha_da', 'xung_kich', 'pha_da', 'risky', '3']),
      }),
    ]),
  }),
  Object.freeze({
    id: 'hoi_tu_long_khi',
    name: 'Hội Tụ Long Khí',
    hint: 'Luồng Long Khí cực phẩm tràn vào trung tâm đại trận — lập Cửu Cung Tụ Tinh để khóa chặt nguyên khối.',
    emoji_key: 'tl_nguyen_khoi_cuc_pham',
    actions: Object.freeze([
      Object.freeze({
        id: 'cuu_cung_tu_tinh',
        name: 'Cửu Cung Tụ Tinh',
        quality: 'optimal',
        label: 'Ngưng Tụ Hoàn Hảo',
        factor: 1.0,
        aliases: Object.freeze(['cuu_cung_tu_tinh', 'cuu_cung', 'tu_tinh', 'optimal', '1']),
      }),
      Object.freeze({
        id: 'thu_nhe_bao_toan',
        name: 'Thu Nhẹ Bảo Toàn',
        quality: 'cautious',
        label: 'Thu Nhẹ An Toàn',
        factor: 0.90,
        aliases: Object.freeze(['thu_nhe_bao_toan', 'thu_nhe', 'bao_toan', 'cautious', '2']),
      }),
      Object.freeze({
        id: 'hut_kiet_mach_sau',
        name: 'Hút Kiệt Mạch Sâu',
        quality: 'risky',
        label: 'Cưỡng Hút Mạo Hiểm',
        factorMin: 0.76,
        factorMax: 0.98,
        aliases: Object.freeze(['hut_kiet_mach_sau', 'hut_kiet', 'mach_sau', 'risky', '3']),
      }),
    ]),
  }),
]);

export const TULONG_EVENT_BY_ID = Object.freeze(
  Object.fromEntries(TULONG_EVENTS.map((e) => [e.id, e])),
);

// =========================================================================
// 3. PURE RESOLUTION, CAPEX QUOTE, MULTIPLIER & SETTLEMENT HELPERS
// =========================================================================

export function resolveThuongdoanRouteId(raw) {
  const clean = foldViActionKey(raw);
  if (!clean) return null;
  if (THUONGDOAN_ROUTE_BY_ID[clean]) return clean;
  for (const r of THUONGDOAN_ROUTES) {
    if (r.aliases.includes(clean)) return r.id;
  }
  return null;
}

export function resolveThuongdoanEventChoice(eventId, choiceRaw) {
  const ev = THUONGDOAN_EVENT_BY_ID[eventId];
  if (!ev) return null;
  const clean = foldViActionKey(choiceRaw);
  if (!clean) return null;
  for (const c of ev.choices) {
    if (c.id === clean || c.aliases.includes(clean)) return c;
  }
  return null;
}

export function resolveTulongVeinId(raw) {
  const clean = foldViActionKey(raw);
  if (!clean) return null;
  if (TULONG_VEIN_BY_ID[clean]) return clean;
  for (const v of TULONG_VEINS) {
    if (v.aliases.includes(clean)) return v.id;
  }
  return null;
}

export function resolveTulongEventAction(eventId, actionRaw) {
  const ev = TULONG_EVENT_BY_ID[eventId];
  if (!ev) return null;
  const clean = foldViActionKey(actionRaw);
  if (!clean) return null;
  for (const a of ev.actions) {
    if (a.id === clean || a.aliases.includes(clean)) return a;
  }
  return null;
}

export function checkCaptainRouteSynergy(petElement, routeId) {
  const route = THUONGDOAN_ROUTE_BY_ID[routeId];
  if (!route || !petElement) return false;
  const foldedEl = foldViActionKey(petElement);
  return Boolean(foldedEl && route.affinityElements.includes(foldedEl));
}

export function getHeavyUpgradeQuote(mode, currentTier = 0) {
  const isTulong = mode === 'tulong';
  const tiers = isTulong ? TULONG_ARRAY_TIERS : THUONGDOAN_SHIP_TIERS;
  const safeCurrent = Math.min(4, Math.max(0, Math.floor(Number(currentTier) || 0)));
  const currentMeta = safeCurrent >= 1 ? tiers[safeCurrent - 1] : null;
  const nextMeta = safeCurrent < 4 ? tiers[safeCurrent] : null;

  if (!nextMeta) {
    return {
      isMaxTier: true,
      currentTier: safeCurrent,
      nextTier: null,
      currentMeta,
      nextMeta: null,
      currentCapexTotal: currentMeta ? currentMeta.capexTotal : 0,
      nextCapexTotal: currentMeta ? currentMeta.capexTotal : 0,
      incrementalCost: 0,
    };
  }

  const currentCapexTotal = currentMeta ? currentMeta.capexTotal : 0;
  const incrementalCost = nextMeta.capexTotal - currentCapexTotal;

  return {
    isMaxTier: false,
    currentTier: safeCurrent,
    nextTier: nextMeta.tier,
    currentMeta,
    nextMeta,
    currentCapexTotal,
    nextCapexTotal: nextMeta.capexTotal,
    incrementalCost,
  };
}

/**
 * Strictly-bounded internal heavy-mode multiplier [1.000 .. 1.250].
 * External Discord %LT Role bonuses are ALWAYS ignored (0.00% leakage).
 */
export function computeHeavyModeInternalMultiplier({ mode = 'thuongdoan', tier = 1 } = {}) {
  const tiers = mode === 'tulong' ? TULONG_ARRAY_TIERS : THUONGDOAN_SHIP_TIERS;
  const safeTier = Math.min(4, Math.max(1, Math.floor(Number(tier) || 1)));
  const meta = tiers[safeTier - 1] || tiers[0];
  const rawMultiplier = meta.multiplier;
  const clampedVal = Math.min(HEAVY_MODE_MAX_MULT, Math.max(1.0, rawMultiplier));

  return {
    tier: safeTier,
    multiplier: clampedVal,
    displayMult: meta.displayMult,
    rawMultiplier,
    clamped: rawMultiplier > HEAVY_MODE_MAX_MULT || tier > 4,
    maxCap: HEAVY_MODE_MAX_MULT,
    externalRoleLtFactor: HEAVY_MODE_EXTERNAL_ROLE_LT_FACTOR,
    externalRoleLtBonusPct: 0,
  };
}

export function rollHeavyEvent(mode = 'thuongdoan', rng = Math.random) {
  const pool = mode === 'tulong' ? TULONG_EVENTS : THUONGDOAN_EVENTS;
  const draw = Math.min(0.999999999, Math.max(0, Number(rng()) || 0));
  const idx = Math.floor(draw * pool.length);
  return pool[idx] || pool[0];
}

export function evaluateEventChoiceFactor(choiceMeta, rng = Math.random) {
  if (!choiceMeta) return HEAVY_UNHANDLED_EVENT_BASE_FACTOR;
  if (typeof choiceMeta.factor === 'number' && Number.isFinite(choiceMeta.factor)) {
    return choiceMeta.factor;
  }
  const minF = Number(choiceMeta.factorMin ?? 0.76);
  const maxF = Number(choiceMeta.factorMax ?? 0.98);
  const draw = Math.min(0.999999999, Math.max(0, Number(rng()) || 0));
  return Number((minF + draw * (maxF - minF)).toFixed(4));
}

/**
 * Pure deterministic settlement engine shared by live claim/harvest AND 10,000-week Monte Carlo.
 * Guarantees:
 *  - 0.00% external Discord %LT Role leakage.
 *  - Hard progression ceiling HEAVY_MODE_MAX_MULT = 1.250.
 *  - 100% Principal Protection: grossPayout ALWAYS >= opexPaid + Math.round(expectedBaseNet * 0.65).
 */
export function resolveHeavyCycleSettlement({
  mode = 'thuongdoan',
  tier = 1,
  opexPaid = null,
  spread = 0.07,
  eventResolved = true,
  eventFactor = 1.0,
  hasCaptainSynergy = false,
  rng = Math.random,
} = {}) {
  const tiers = mode === 'tulong' ? TULONG_ARRAY_TIERS : THUONGDOAN_SHIP_TIERS;
  const safeTier = Math.min(4, Math.max(1, Math.floor(Number(tier) || 1)));
  const tierMeta = tiers[safeTier - 1] || tiers[0];
  const multInfo = computeHeavyModeInternalMultiplier({ mode, tier: safeTier });

  const safeOpex = opexPaid !== null && opexPaid !== undefined && Number.isFinite(Number(opexPaid))
    ? Math.max(0, Math.floor(Number(opexPaid)))
    : tierMeta.opexPerCycle;

  const expectedBaseNet = Math.round(HEAVY_BASE_DAILY_NET_FLOAT * multInfo.multiplier);
  const guaranteedMinNet = Math.round(expectedBaseNet * HEAVY_UNHANDLED_EVENT_MIN_NET_RATIO);

  const synergyActive = mode === 'thuongdoan' && Boolean(hasCaptainSynergy);
  let effectiveEventFactor;
  if (eventResolved) {
    const parsedEventFactor = (eventFactor !== null && eventFactor !== undefined && eventFactor !== '')
      ? Number(eventFactor)
      : NaN;
    const safeRawFactor = Number.isFinite(parsedEventFactor) ? parsedEventFactor : 1.0;
    const baseF = Math.min(1.0, Math.max(HEAVY_UNHANDLED_EVENT_MIN_NET_RATIO, safeRawFactor));
    effectiveEventFactor = synergyActive && baseF < 1.0
      ? Math.min(1.0, baseF + THUONGDOAN_CAPTAIN_SYNERGY_RECOVERY)
      : baseF;
  } else {
    effectiveEventFactor = Math.min(
      1.0,
      HEAVY_UNHANDLED_EVENT_BASE_FACTOR + (synergyActive ? THUONGDOAN_CAPTAIN_SYNERGY_RECOVERY : 0),
    );
  }

  const safeSpread = Math.min(0.15, Math.max(0, Number(spread) || 0));
  const effectiveSpread = synergyActive ? safeSpread * 0.75 : safeSpread;
  const draw = Math.min(0.999999999, Math.max(0, Number(rng()) || 0));
  const varianceFactor = 1.0 + ((draw * 2) - 1) * effectiveSpread;

  const rawNet = Math.round(
    HEAVY_BASE_DAILY_NET_FLOAT * multInfo.multiplier * effectiveEventFactor * varianceFactor,
  );
  const netProfit = Math.max(guaranteedMinNet, rawNet);
  const grossPayout = safeOpex + netProfit;

  return {
    mode,
    tier: safeTier,
    internalMultiplier: multInfo.multiplier,
    displayMult: multInfo.displayMult,
    opexPaid: safeOpex,
    expectedBaseNet,
    guaranteedMinNet,
    eventResolved: Boolean(eventResolved),
    effectiveEventFactor: Number(effectiveEventFactor.toFixed(4)),
    varianceFactor: Number(varianceFactor.toFixed(4)),
    hasCaptainSynergy: synergyActive,
    netProfit,
    grossPayout,
    principalProtected: grossPayout >= safeOpex + guaranteedMinNet,
    externalRoleLtBonusPct: 0,
  };
}
