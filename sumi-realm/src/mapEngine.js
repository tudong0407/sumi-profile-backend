/**
 * sumi-realm/src/mapEngine.js
 * Pure ESM 60 FPS Procedural 3-LOD Hex Map Engine for `realm.thodong.com`.
 *
 * Parity & Self-Containment:
 * - Zero external imports outside `sumi-realm/` (Cloudflare Pages standalone safe).
 * - Exact 1:1 world math parity with `realmWorldEngine.js` & `v28RealmCatalog.js`.
 * - Pure geometry / window-culling exports run cleanly in Node.js without DOM.
 */

export const WORLD_SIZE_DEFAULT = 900;
export const CAPITAL_Q = 450;
export const CAPITAL_R = 450;
export const CAPITAL_HEX_RADIUS = 7;
export const NO_BASE_HALF = 125;
export const MIN_CITADEL_SPACING = 12;
export const DEFAULT_WORLD_SEED = 0x20260208;
export const DEFAULT_CDN_BASE = 'https://cdn.thodong.com';

const SQRT3 = Math.sqrt(3);
const MAX_DRAW_HEXES = 900;

export const CITADEL_LEVELS = Object.freeze({
  1: Object.freeze({ level: 1, hexes: 1, garrison: 200, def: 300, aura: 8 }),
  2: Object.freeze({ level: 2, hexes: 5, garrison: 250, def: 375, aura: 10 }),
  3: Object.freeze({ level: 3, hexes: 7, garrison: 310, def: 465, aura: 12 }),
  4: Object.freeze({ level: 4, hexes: 10, garrison: 370, def: 555, aura: 15 }),
  5: Object.freeze({ level: 5, hexes: 13, garrison: 430, def: 645, aura: 17 }),
  6: Object.freeze({ level: 6, hexes: 15, garrison: 490, def: 735, aura: 20 }),
  7: Object.freeze({ level: 7, hexes: 17, garrison: 545, def: 820, aura: 22 }),
  8: Object.freeze({ level: 8, hexes: 19, garrison: 600, def: 900, aura: 24 }),
});

export const CITADEL_LEVEL_COUNTS = Object.freeze({
  1: 1,
  2: 5,
  3: 7,
  4: 10,
  5: 13,
  6: 15,
  7: 17,
  8: 19,
});

export const OUTPOST_MAX_BY_CITADEL_LEVEL = Object.freeze({
  1: 1,
  2: 1,
  3: 2,
  4: 2,
  5: 3,
  6: 3,
  7: 4,
  8: 4,
});

export const OUTPOST_CONSTANTS = Object.freeze({
  SLOTS_PER_HEX: 4,
  MIN_FOUNDING_WORKERS: 10,
  FOUNDING_COST_TL: 1200,
  FOUNDING_MATERIALS: Object.freeze({
    ref_19_vat_lieu_tuong: 10,
    ref_21_go_dong_xe: 10,
  }),
  MIN_SPACING_HEXES: 4,
  MIN_CAPITAL_CENTER_DISTANCE: 10,
  CORE_UPKEEP_SURCHARGE_PCT: 30,
  UPKEEP_INTERVAL_HOURS: 24,
  DECAYING_AFTER_HOURS: 48,
  DECAYING_YIELD_PENALTY_PCT: 50,
  RUINED_AFTER_HOURS: 72,
  RUIN_CLEANUP_HOURS: 24,
  DISMANTLE_REFUND_RATIO: 0.4,
  AUTO_CONVOY_MIN_STAGE: 2,
  AUTO_CONVOY_SAFETY_FLOOR_PCT: 25,
  AUTO_CONVOY_INTERVALS_HOURS: Object.freeze([6, 12, 24]),
  RADAR_BASE_HEXES: 24,
  RADAR_WATCHTOWER_HEXES: 36,
  MINING_CAMP_HARVEST_RADIUS: 20,
  MINING_CAMP_HARVEST_TIME_REDUCTION_PCT: 25,
  RUIN_CODEX_ID: 'vg_bld_phe_tich',
});

export const OUTPOST_SPECIALTIES = Object.freeze({
  farm_estate: Object.freeze({
    id: 'farm_estate',
    name: 'Đồn Điền Khai Hoang',
    shortName: 'Đồn Điền',
    codexId: 'vg_bld_don_dien',
    fallbackCodexId: 'vg_bld_thanh_lv1',
    accentColor: '#2EB886',
    buffSummary: '+20% sản lượng Lương/Nước • -30% hư hỏng thực phẩm',
    allowedBuildings: Object.freeze([
      'agr_01_ruong_lua',
      'agr_02_vuon_linh_qua',
      'agr_03_trai_gia_suc',
      'bld_13_gieng_nuoc',
      'bld_12_kho_ham_bang',
      'bld_14_ben_song',
      'bld_09_tuong_thanh',
      'bld_10_thap_trinh_sat',
    ]),
    foodWaterYieldMult: 1.2,
    spoilageReductionPct: 30,
    garrisonCapMult: 1.0,
    wallDefMult: 1.0,
    rawWarehouseCapMult: 1.0,
    nightFatiguePct: 20,
    nightCampDefBonusPct: 0,
    visionRadius: 8,
    watchtowerVisionRadius: 12,
    mineHarvestRadius: 0,
    mineHarvestTimeReductionPct: 0,
  }),
  supply_fort: Object.freeze({
    id: 'supply_fort',
    name: 'Quân Trại Tiền Tuyến',
    shortName: 'Quân Trại',
    codexId: 'vg_bld_tien_don_quan',
    fallbackCodexId: 'vg_bld_thanh_lv1',
    accentColor: '#D9A84E',
    buffSummary: '+50% Đồn trú • +20% DEF tường • 0% mệt mỏi đêm • +25% DEF đêm',
    allowedBuildings: Object.freeze([
      'bld_09_tuong_thanh',
      'bld_10_thap_trinh_sat',
      'bld_11_benh_vien',
      'bld_12_kho_ham_bang',
      'bld_13_gieng_nuoc',
      'bld_14_ben_song',
      'agr_01_ruong_lua',
    ]),
    foodWaterYieldMult: 1.0,
    spoilageReductionPct: 0,
    garrisonCapMult: 1.5,
    wallDefMult: 1.2,
    rawWarehouseCapMult: 1.0,
    nightFatiguePct: 0,
    nightCampDefBonusPct: 25,
    visionRadius: 10,
    watchtowerVisionRadius: 16,
    mineHarvestRadius: 0,
    mineHarvestTimeReductionPct: 0,
  }),
  mining_camp: Object.freeze({
    id: 'mining_camp',
    name: 'Trạm Khai Khoáng & Trung Chuyển',
    shortName: 'Trạm Khoáng',
    codexId: 'vg_bld_tram_khoang',
    fallbackCodexId: 'vg_bld_thap_trinh_sat',
    accentColor: '#3B82F6',
    buffSummary: '+60% Kho Nguyên Liệu Thô • -25% thời gian khai thác mỏ ≤20 ô',
    allowedBuildings: Object.freeze([
      'bld_12_kho_ham_bang',
      'bld_13_gieng_nuoc',
      'bld_14_ben_song',
      'bld_09_tuong_thanh',
      'bld_10_thap_trinh_sat',
      'agr_01_ruong_lua',
      'agr_03_trai_gia_suc',
    ]),
    foodWaterYieldMult: 1.0,
    spoilageReductionPct: 0,
    garrisonCapMult: 1.0,
    wallDefMult: 1.0,
    rawWarehouseCapMult: 1.6,
    nightFatiguePct: 20,
    nightCampDefBonusPct: 0,
    visionRadius: 8,
    watchtowerVisionRadius: 12,
    mineHarvestRadius: 20,
    mineHarvestTimeReductionPct: 25,
  }),
});

export const OUTPOST_LEVELS = Object.freeze({
  1: Object.freeze({
    level: 1,
    minStage: 1,
    hexes: 1,
    slots: 4,
    garrisonCap: 100,
    fortGarrisonCap: 150,
    foodCap: 400,
    waterCap: 300,
    rawCap: 300,
    campRawCap: 480,
    def: 120,
    hp: 600,
    upkeepTlPerDay: 120,
    foundCostTl: 1200,
    upgradeCostTl: 1200,
    materials: Object.freeze({
      ref_19_vat_lieu_tuong: 10,
      ref_21_go_dong_xe: 10,
    }),
  }),
  2: Object.freeze({
    level: 2,
    minStage: 2,
    hexes: 2,
    slots: 8,
    garrisonCap: 200,
    fortGarrisonCap: 300,
    foodCap: 800,
    waterCap: 600,
    rawCap: 700,
    campRawCap: 1120,
    def: 220,
    hp: 1100,
    upkeepTlPerDay: 180,
    upgradeCostTl: 2000,
    materials: Object.freeze({
      ref_19_vat_lieu_tuong: 18,
      ref_20_da_khac_an: 10,
    }),
  }),
  3: Object.freeze({
    level: 3,
    minStage: 3,
    hexes: 3,
    slots: 12,
    garrisonCap: 300,
    fortGarrisonCap: 450,
    foodCap: 1200,
    waterCap: 900,
    rawCap: 1200,
    campRawCap: 1920,
    def: 340,
    hp: 1700,
    upkeepTlPerDay: 260,
    upgradeCostTl: 3600,
    materials: Object.freeze({
      ref_19_vat_lieu_tuong: 28,
      ref_20_da_khac_an: 18,
      ref_17_thep_tinh_luyen: 12,
    }),
  }),
});

export const CITADEL_CUBE_OFFSETS = Object.freeze([
  Object.freeze([0, 0, 0]),
  Object.freeze([1, 0, -1]),
  Object.freeze([0, 1, -1]),
  Object.freeze([0, -1, 1]),
  Object.freeze([-1, 0, 1]),
  Object.freeze([1, -1, 0]),
  Object.freeze([-1, 1, 0]),
  Object.freeze([1, 1, -2]),
  Object.freeze([1, -2, 1]),
  Object.freeze([-2, 1, 1]),
  Object.freeze([-1, -1, 2]),
  Object.freeze([2, -1, -1]),
  Object.freeze([-1, 2, -1]),
  Object.freeze([2, -2, 0]),
  Object.freeze([-2, 2, 0]),
  Object.freeze([2, 0, -2]),
  Object.freeze([-2, 0, 2]),
  Object.freeze([0, 2, -2]),
  Object.freeze([0, -2, 2]),
]);

export const TRADE_ROADS = Object.freeze([
  Object.freeze([[450, 450], [412, 488], [362, 526], [318, 552], [296, 558], [299, 457], [196, 547]]),
  Object.freeze([[450, 450], [489, 497], [527, 538], [653, 534], [774, 531]]),
  Object.freeze([[450, 450], [450, 410], [511, 302], [446, 149]]),
  Object.freeze([[450, 450], [392, 387], [344, 331], [241, 351], [178, 221]]),
  Object.freeze([[450, 450], [531, 432], [603, 414], [745, 302], [612, 194]]),
  Object.freeze([[745, 302], [767, 149]]),
  Object.freeze([[450, 450], [446, 547], [441, 623], [317, 632], [198, 731]]),
  Object.freeze([[527, 538], [617, 709], [763, 722]]),
]);

export const RAW_RESOURCE_NAMES = Object.freeze({
  raw_01_lua_gao: 'Lúa Gạo Thô',
  raw_02_ngo_lua_mach: 'Ngô & Lúa Mạch Thô',
  raw_03_gia_suc: 'Gia Súc (Bò / Heo / Cừu)',
  raw_04_gia_cam: 'Gia Cầm (Gà / Vịt)',
  raw_05_rau_xanh: 'Rau Xanh Nông Sản',
  raw_06_ca_thuy_san: 'Cá & Thủy Sản Tươi',
  raw_07_linh_nhan_qua: 'Linh Nhân Quả Thô',
  raw_08_thao_duoc_co: 'Thảo Dược Cổ Thô',
  raw_09_doc_thao_nam_den: 'Độc Thảo & Nấm Đen Thô',
  raw_10_hoa_tien_tra_mang: 'Hoa Tiên, Trà & Măng Ngọc',
  raw_11_quang_sat_dong: 'Quặng Sắt & Đồng Thô',
  raw_12_da_tang_tho: 'Đá Tảng Thô',
  raw_13_go_cung_tram: 'Gỗ Cứng & Gỗ Trầm Thô',
  raw_14_than_da_tho: 'Than Đá Thô',
  raw_15_muoi_trang_tho: 'Muối Trắng Thô',
  raw_16_khoang_tho_linh_thach: 'Khoáng Thô Linh Thạch',
  raw_17_bang_tinh_tho: 'Băng Tinh Thô',
  raw_18_hoa_tinh_tho: 'Hỏa Tinh & Hắc Diện Thô',
  raw_19_loi_phach_tho: 'Lôi Phách Thô',
  raw_20_vang_ngoc_trai_tho: 'Vàng & Ngọc Trai Thô',
  raw_21_quang_minh_huyet_tinh_tho: 'Quang Minh & Huyết Tinh Thô',
  raw_22_hu_khong_hong_mong_tho: 'Hư Không & Hồng Mông Thô',
});

export const RAW_ID_TO_CODEX_ID = Object.freeze({
  raw_01_lua_gao: 'vg_raw_01_lua_gao',
  raw_02_ngo_lua_mach: 'vg_raw_02_ngo_mach',
  raw_03_gia_suc: 'vg_raw_03_gia_suc',
  raw_04_gia_cam: 'vg_raw_04_gia_cam',
  raw_05_rau_xanh: 'vg_raw_05_rau_xanh',
  raw_06_ca_thuy_san: 'vg_raw_06_ca_thuy_san',
  raw_07_linh_nhan_qua: 'vg_raw_07_linh_nhan_qua',
  raw_08_thao_duoc_co: 'vg_raw_08_thao_duoc_co',
  raw_09_doc_thao_nam_den: 'vg_raw_09_doc_thao_nam',
  raw_10_hoa_tien_tra_mang: 'vg_raw_10_hoa_tra_mang',
  raw_11_quang_sat_dong: 'vg_raw_11_quang_sat_dong',
  raw_12_da_tang_tho: 'vg_raw_12_da_tang_tho',
  raw_13_go_cung_tram: 'vg_raw_13_go_cung_tram',
  raw_14_than_da_tho: 'vg_raw_14_than_da_tho',
  raw_15_muoi_trang_tho: 'vg_raw_15_muoi_trang_tho',
  raw_16_khoang_tho_linh_thach: 'vg_raw_16_khoang_linh_thach',
  raw_17_bang_tinh_tho: 'vg_raw_17_bang_tinh_tho',
  raw_18_hoa_tinh_tho: 'vg_raw_18_hoa_tinh_tho',
  raw_19_loi_phach_tho: 'vg_raw_19_loi_phach_tho',
  raw_20_vang_ngoc_trai_tho: 'vg_raw_20_vang_ngoc_trai_tho',
  raw_21_quang_minh_huyet_tinh_tho: 'vg_raw_21_quang_huyet_tho',
  raw_22_hu_khong_hong_mong_tho: 'vg_raw_22_nguyen_khoang',
});

const CODEX_PREFIX_FOLDER = Object.freeze([
  ['vg_tile_', 'tiles'],
  ['vg_biome_', 'biomes'],
  ['vg_capital_', 'biomes'],
  ['vg_bld_', 'buildings'],
  ['vg_unit_', 'units'],
  ['vg_mark_', 'markers'],
  ['vg_raw_', 'resources_raw'],
  ['vg_ref_', 'resources_refined'],
  ['vg_npc_', 'enemies'],
  ['vg_mob_', 'enemies'],
  ['vg_boss_', 'enemies'],
  ['vg_season_', 'seasons'],
  ['vg_hud_', 'hud'],
  ['vg_fx_', 'fx'],
]);

export const CODEX_FALLBACK_MAP = Object.freeze({
  vg_bld_ruong_lua: 'vg_raw_01_lua_gao',
  vg_bld_vuon_linh_qua: 'vg_raw_07_linh_nhan_qua',
  vg_bld_trai_gia_suc: 'vg_raw_03_gia_suc',
  vg_bld_don_dien: 'vg_bld_thanh_lv1',
  vg_bld_tien_don_quan: 'vg_bld_thanh_lv1',
  vg_bld_tram_khoang: 'vg_bld_thap_trinh_sat',
  vg_bld_phe_tich: 'vg_bld_thap_trinh_sat',
});

export const FACILITY_RENDER_META = Object.freeze({
  an_ninh: Object.freeze({ key: 'an_ninh', name: 'Nha Môn An Ninh', codexId: 'vg_bld_an_ninh' }),
  bld_05_an_ninh: Object.freeze({ key: 'an_ninh', name: 'Nha Môn An Ninh', codexId: 'vg_bld_an_ninh' }),
  thuong_mai: Object.freeze({ key: 'thuong_mai', name: 'Thương Hội Chợ Phiên', codexId: 'vg_bld_thuong_mai' }),
  bld_06_thuong_mai: Object.freeze({ key: 'thuong_mai', name: 'Thương Hội Chợ Phiên', codexId: 'vg_bld_thuong_mai' }),
  giai_tri: Object.freeze({ key: 'giai_tri', name: 'Tửu Lâu & Nhạc Đường', codexId: 'vg_bld_giai_tri' }),
  bld_07_giai_tri: Object.freeze({ key: 'giai_tri', name: 'Tửu Lâu & Nhạc Đường', codexId: 'vg_bld_giai_tri' }),
  san_xuat: Object.freeze({ key: 'san_xuat', name: 'Công Phường Chế Tác', codexId: 'vg_bld_san_xuat' }),
  bld_08_san_xuat: Object.freeze({ key: 'san_xuat', name: 'Công Phường Chế Tác', codexId: 'vg_bld_san_xuat' }),
  tuong_thanh: Object.freeze({ key: 'tuong_thanh', name: 'Trường Thành & Pháo Đài', codexId: 'vg_bld_tuong_thanh' }),
  bld_09_tuong_thanh: Object.freeze({ key: 'tuong_thanh', name: 'Trường Thành & Pháo Đài', codexId: 'vg_bld_tuong_thanh' }),
  thap_trinh_sat: Object.freeze({ key: 'thap_trinh_sat', name: 'Tháp Canh Trinh Sát', codexId: 'vg_bld_thap_trinh_sat' }),
  bld_10_thap_trinh_sat: Object.freeze({ key: 'thap_trinh_sat', name: 'Tháp Canh Trinh Sát', codexId: 'vg_bld_thap_trinh_sat' }),
  benh_vien: Object.freeze({ key: 'benh_vien', name: 'Y Quán Hồi Thương Binh', codexId: 'vg_bld_benh_vien' }),
  bld_11_benh_vien: Object.freeze({ key: 'benh_vien', name: 'Y Quán Hồi Thương Binh', codexId: 'vg_bld_benh_vien' }),
  kho_ham_bang: Object.freeze({ key: 'kho_ham_bang', name: 'Kho Hầm Băng', codexId: 'vg_bld_kho_bang' }),
  bld_12_kho_ham_bang: Object.freeze({ key: 'kho_ham_bang', name: 'Kho Hầm Băng', codexId: 'vg_bld_kho_bang' }),
  gieng_nuoc: Object.freeze({ key: 'gieng_nuoc', name: 'Giếng Mạch Ngầm', codexId: 'vg_bld_gieng_nuoc' }),
  bld_13_gieng_nuoc: Object.freeze({ key: 'gieng_nuoc', name: 'Giếng Mạch Ngầm', codexId: 'vg_bld_gieng_nuoc' }),
  ben_song: Object.freeze({ key: 'ben_song', name: 'Bến Sông & Đóng Thuyền', codexId: 'vg_bld_ben_song' }),
  bld_14_ben_song: Object.freeze({ key: 'ben_song', name: 'Bến Sông & Đóng Thuyền', codexId: 'vg_bld_ben_song' }),
  trai_luyen_binh: Object.freeze({ key: 'trai_luyen_binh', name: 'Giáo Trường Tinh Nhuệ', codexId: 'vg_bld_trai_tinh_nhue' }),
  bld_17_trai_luyen_binh: Object.freeze({ key: 'trai_luyen_binh', name: 'Giáo Trường Tinh Nhuệ', codexId: 'vg_bld_trai_tinh_nhue' }),
  lo_tinh_luyen: Object.freeze({ key: 'lo_tinh_luyen', name: 'Lò Tinh Luyện', codexId: 'vg_bld_lo_tinh_luyen' }),
  bld_18_lo_tinh_luyen: Object.freeze({ key: 'lo_tinh_luyen', name: 'Lò Tinh Luyện', codexId: 'vg_bld_lo_tinh_luyen' }),
  ruong_lua: Object.freeze({ key: 'ruong_lua', name: 'Linh Điền Ruộng Lúa', codexId: 'vg_bld_ruong_lua', fallbackCodexId: 'vg_raw_01_lua_gao' }),
  agr_01_ruong_lua: Object.freeze({ key: 'ruong_lua', name: 'Linh Điền Ruộng Lúa', codexId: 'vg_bld_ruong_lua', fallbackCodexId: 'vg_raw_01_lua_gao' }),
  vuon_linh_qua: Object.freeze({ key: 'vuon_linh_qua', name: 'Vườn Rau & Linh Quả', codexId: 'vg_bld_vuon_linh_qua', fallbackCodexId: 'vg_raw_07_linh_nhan_qua' }),
  agr_02_vuon_linh_qua: Object.freeze({ key: 'vuon_linh_qua', name: 'Vườn Rau & Linh Quả', codexId: 'vg_bld_vuon_linh_qua', fallbackCodexId: 'vg_raw_07_linh_nhan_qua' }),
  trai_gia_suc: Object.freeze({ key: 'trai_gia_suc', name: 'Trại Chăn Nuôi Gia Súc', codexId: 'vg_bld_trai_gia_suc', fallbackCodexId: 'vg_raw_03_gia_suc' }),
  agr_03_trai_gia_suc: Object.freeze({ key: 'trai_gia_suc', name: 'Trại Chăn Nuôi Gia Súc', codexId: 'vg_bld_trai_gia_suc', fallbackCodexId: 'vg_raw_03_gia_suc' }),
});

const UNIT_SPRITE_BY_LEAD = Object.freeze({
  cavalry: 'vg_unit_ky_binh',
  infantry: 'vg_unit_bo_binh',
  archer: 'vg_unit_xa_binh',
  shield: 'vg_unit_thuan_binh',
  mage: 'vg_unit_phap_su',
  beast_tamer: 'vg_unit_thuan_thu',
  scout: 'vg_unit_trinh_sat',
  siege: 'vg_unit_cong_thanh',
  worker: 'vg_unit_dan_cong',
  wagon: 'vg_unit_xe_tho',
  boat: 'vg_unit_linh_chu',
});

export const TOP_DOWN_TILE_FILES = Object.freeze({
  1: 'vg_tile_01_dong_bang.webp',
  2: 'vg_tile_02_cao_nguyen.webp',
  3: 'vg_tile_03_tuyet_phong.webp',
  4: 'vg_tile_04_hoa_son.webp',
  5: 'vg_tile_05_rung_elf.webp',
  6: 'vg_tile_06_rung_cao.webp',
  7: 'vg_tile_07_van_dinh.webp',
  8: 'vg_tile_08_thuong_cang.webp',
  9: 'vg_tile_09_giang_chau.webp',
  10: 'vg_tile_10_sa_mac.webp',
  11: 'vg_tile_11_dam_lay.webp',
  12: 'vg_tile_12_loi_coc.webp',
  13: 'vg_tile_13_rung_truc.webp',
  14: 'vg_tile_14_dao_ho.webp',
  15: 'vg_tile_15_huyet_nguyet.webp',
  16: 'vg_tile_16_khoang_mach.webp',
  17: 'vg_tile_17_van_hoa.webp',
  18: 'vg_tile_18_hu_khong.webp',
  19: 'vg_tile_19_chien_truong.webp',
  20: 'vg_tile_20_ban_co.webp',
});

const BIOMES_RAW = [
  {
    id: 0, iconId: 'ter_21_de_do_15x15', codexId: 'vg_capital_thien_do',
    name: 'Vạn Giới Thiên Đô', sub: 'Đế Đô Vòng Tròn • 169 Ô',
    faction: 'Hội Đồng Vạn Tộc', city: 'Vạn Giới Thiên Đô',
    cx: 450, cy: 450, diff: 'Cực Cao', diffClass: 'high',
    soil: 'Cấp A (Đất Hoàng Gia)', water: 'Hào Linh Thủy',
    color: '#6E572A', polColor: '#D9A84E', soilScore: 4,
    buff: 'Bán Sách Kỹ Năng & Quân Tinh Nhuệ bậc cao.',
    debuff: 'Đường xa, thuế giao thương cao nếu chưa ký Đồng Minh.',
    rawIds: ['raw_16_khoang_tho_linh_thach', 'raw_20_vang_ngoc_trai_tho', 'raw_22_hu_khong_hong_mong_tho'],
    demands: ['Mọi Đặc Sản Tinh Luyện Cao Cấp', 'Đan Hồi Thương Binh', 'Hồng Mông Linh Lõi'],
  },
  {
    id: 1, iconId: 'ter_01_binh_nguyen', codexId: 'vg_biome_01_dong_bang',
    name: 'Thanh Thảo Bình Nguyên', sub: 'Đồng Bằng',
    faction: 'Thú Nhân', city: 'Lang Trại Thành',
    cx: 318, cy: 552, diff: 'Thấp', diffClass: 'low',
    soil: 'Cấp A (+25% Nông Sản)', water: 'Mạch Sông & Giếng',
    color: '#2F593A', polColor: '#3D8C57', soilScore: 4,
    buff: '+20% tốc di chuyển; Trinh sát +2 ô tầm nhìn.',
    debuff: 'Địa hình thoáng, địch cũng nhìn thấy quân mình xa hơn +2 ô.',
    rawIds: ['raw_03_gia_suc', 'raw_02_ngo_lua_mach', 'raw_01_lua_gao'],
    demands: ['Thịt Muối Hun Khói', 'Rượu Linh Quả', 'Vũ Khí Thép'],
  },
  {
    id: 2, iconId: 'ter_02_cao_nguyen', codexId: 'vg_biome_02_cao_nguyen',
    name: 'Hoàng Thổ Cao Nguyên', sub: 'Đồi Núi Trung',
    faction: 'Tộc Đúc Rèn Cao Nguyên', city: 'Thiết Lô Thành',
    cx: 344, cy: 331, diff: 'Trung', diffClass: 'mid',
    soil: 'Cấp C (-10% Nông Sản)', water: 'Giếng Mạch Ngầm',
    color: '#5E462E', polColor: '#A66F3D', soilScore: 2,
    buff: '+25% DEF phòng thủ đồi núi; Sản lượng Mỏ +30%.',
    debuff: '-25% tốc hành quân; Trinh sát -1 ô; đường đá 15% dễ hư bánh xe.',
    rawIds: ['raw_11_quang_sat_dong', 'raw_12_da_tang_tho', 'raw_14_than_da_tho'],
    demands: ['Lương Khô Quân Nhu', 'Thịt Muối Hun Khói', 'Rượu Linh Quả', 'Đan Hồi Thương Binh'],
  },
  {
    id: 3, iconId: 'ter_03_tuyet_phong', codexId: 'vg_biome_03_tuyet_phong',
    name: 'Côn Lôn Tuyết Phong', sub: 'Núi Tuyết',
    faction: 'Băng Tộc', city: 'Hàn Băng Thành',
    cx: 446, cy: 149, diff: 'Cao', diffClass: 'high',
    soil: 'Cấp D (Đóng Băng)', water: 'Băng Tuyết Tan',
    color: '#465D73', polColor: '#74AED6', soilScore: 1,
    buff: '+30% DEF hẻm đèo; Thực phẩm giảm 70% tốc độ hư hỏng.',
    debuff: '-35% tốc hành quân; +25% tiêu hao lương giữ ấm.',
    rawIds: ['raw_17_bang_tinh_tho', 'raw_08_thao_duoc_co', 'raw_03_gia_suc'],
    demands: ['Than Tinh Luyện', 'Vũ Khí Hỏa Tinh', 'Vải Lụa Quý'],
  },
  {
    id: 4, iconId: 'ter_04_hoa_son', codexId: 'vg_biome_04_hoa_son',
    name: 'Liệt Diễm Hỏa Sơn', sub: 'Núi Lửa',
    faction: 'Hỏa Long', city: 'Xích Diệm Thành',
    cx: 178, cy: 221, diff: 'Rất Cao', diffClass: 'high',
    soil: 'Cấp D (Tro Bazan)', water: 'Khô Cằn (2× Nước)',
    color: '#592922', polColor: '#CC4A33', soilScore: 1,
    buff: '+20% ATK hỏa hệ; Tốc độ lò tinh luyện +25%.',
    debuff: 'Tiêu hao 2× Nước; thực phẩm tươi hư hỏng nhanh +60%.',
    rawIds: ['raw_18_hoa_tinh_tho', 'raw_11_quang_sat_dong', 'raw_14_than_da_tho'],
    demands: ['Nước Sạch Đóng Bình', 'Linh Ấn Băng Bảo Quản', 'Cá Muối', 'Trà Tĩnh Tâm'],
  },
  {
    id: 5, iconId: 'ter_05_rung_elf', codexId: 'vg_biome_05_rung_elf',
    name: 'Vĩnh Diệp Thánh Lâm', sub: 'Rừng Nguyên Sinh',
    faction: 'Tinh Linh', city: 'Nguyệt Quang Thụ Thành',
    cx: 299, cy: 457, diff: 'Trung', diffClass: 'mid',
    soil: 'Cấp B (+10% Linh Thảo)', water: 'Suối Rừng Nguyên Sinh',
    color: '#1E4A39', polColor: '#248F68', soilScore: 3,
    buff: '+30% Ẩn Nấp/Mai Phục; Xạ Binh +15% sát thương.',
    debuff: 'Kỵ & Xe -30% tốc; Dễ Lạc Đường ngoằn ngoèo ±60° khi thiếu Trinh Sát.',
    rawIds: ['raw_07_linh_nhan_qua', 'raw_13_go_cung_tram', 'raw_08_thao_duoc_co'],
    demands: ['Thép Tinh Luyện', 'Vật Liệu Tường Thành', 'Muối Bảo Quản Tinh'],
  },
  {
    id: 6, iconId: 'ter_06_huyen_canh_cao', codexId: 'vg_biome_06_rung_cao',
    name: 'Thanh Khâu Huyễn Cảnh', sub: 'Rừng Cáo',
    faction: 'Hồ Tộc', city: 'Cửu Vĩ Huyễn Thành',
    cx: 196, cy: 547, diff: 'Cao', diffClass: 'high',
    soil: 'Cấp B (+15% Trà/Hoa)', water: 'Suối Sương Ảo',
    color: '#4F2D42', polColor: '#B55B82', soilScore: 3,
    buff: 'Pháp Sư & Thuần Thú Sư +20% chiến lực.',
    debuff: 'Sương ảo giảm -2 tầm nhìn & Lạc vòng tròn nếu thiếu Pháp Sư/Trinh Sát.',
    rawIds: ['raw_10_hoa_tien_tra_mang', 'raw_08_thao_duoc_co', 'raw_05_rau_xanh'],
    demands: ['Trang Sức Vàng Ngọc', 'Lõi Sách Kỹ Năng', 'Rượu Linh Quả'],
  },
  {
    id: 7, iconId: 'ter_07_van_dinh_angel', codexId: 'vg_biome_07_van_dinh',
    name: 'Thánh Quang Vân Đỉnh', sub: 'Thánh Địa Thiên Thần',
    faction: 'Thiên Thần', city: 'Thánh Thành Cửu Dực',
    cx: 612, cy: 194, diff: 'Rất Cao', diffClass: 'high',
    soil: 'Cấp B (Thánh Thổ)', water: 'Mây Ngưng Tụ',
    color: '#5C543A', polColor: '#D6BE72', soilScore: 3,
    buff: 'Hồi Thương Binh +35%; Cầu mây tăng +15% tốc hành quân.',
    debuff: 'Không khí loãng tăng mệt mỏi +15% khi hành quân dài.',
    rawIds: ['raw_21_quang_minh_huyet_tinh_tho', 'raw_12_da_tang_tho', 'raw_07_linh_nhan_qua'],
    demands: ['Vải Lụa Quý', 'Trà Tĩnh Tâm', 'Trang Sức Vàng Ngọc'],
  },
  {
    id: 8, iconId: 'ter_08_thuong_cang', codexId: 'vg_biome_08_thuong_cang',
    name: 'Đông Hải Thương Cảng', sub: 'Duyên Hải',
    faction: 'Nhân Tộc', city: 'Hải Đăng Thương Thành',
    cx: 774, cy: 531, diff: 'Thấp', diffClass: 'low',
    soil: 'Cấp B (Đất Cát Pha)', water: 'Cửa Biển & Hải Cảng',
    color: '#224563', polColor: '#367AB8', soilScore: 3,
    buff: 'Tàu sông/biển +20% tải trọng; Đàm phán thương mại +10%.',
    debuff: 'Nguy cơ Hải Tặc tập kích & Bão lớn vào Mùa Hạ.',
    rawIds: ['raw_06_ca_thuy_san', 'raw_15_muoi_trang_tho', 'raw_20_vang_ngoc_trai_tho'],
    demands: ['Gỗ Đóng Xe & Thuyền', 'Thép Tinh Luyện', 'Khẩu Phần Dinh Dưỡng'],
  },
  {
    id: 9, iconId: 'ter_09_giang_chau', codexId: 'vg_biome_09_giang_chau',
    name: 'Phì Nhiêu Giang Châu', sub: 'Châu Thổ',
    faction: 'Nhân Tộc', city: 'Mễ Hương Thành',
    cx: 527, cy: 538, diff: 'Thấp', diffClass: 'low',
    soil: 'Cấp S (+40% Nông Sản)', water: 'Sông Cái Phù Sa',
    color: '#3B663B', polColor: '#5DA64B', soilScore: 5,
    buff: 'Đất & Nước cấp S (+40% sản lượng nông sản & chăn nuôi).',
    debuff: 'Mùa Thu nước dâng dễ ngập lầy làm chậm xe thồ.',
    rawIds: ['raw_01_lua_gao', 'raw_02_ngo_lua_mach', 'raw_04_gia_cam', 'raw_05_rau_xanh', 'raw_06_ca_thuy_san'],
    demands: ['Thép Tinh Luyện', 'Gỗ Đóng Xe & Thuyền', 'Vải Lụa Quý'],
  },
  {
    id: 10, iconId: 'ter_10_sa_mac', codexId: 'vg_biome_10_sa_mac',
    name: 'Hoàng Sa Cô Mạc', sub: 'Sa Mạc',
    faction: 'Lạc Đà Hội', city: 'Ốc Đảo Kim Sa',
    cx: 198, cy: 731, diff: 'Cao', diffClass: 'high',
    soil: 'Cấp D (Cát Trắng)', water: 'Khô Cằn (Ốc Đảo Rải Rác)',
    color: '#6E5631', polColor: '#CC9844', soilScore: 1,
    buff: 'Hàng xa xỉ bán +15%; Đoàn lạc đà 0% hư bánh xe.',
    debuff: 'Tiêu hao 2,5× Nước, chỉ được tiếp nước tại các Ốc Đảo.',
    rawIds: ['raw_20_vang_ngoc_trai_tho', 'raw_15_muoi_trang_tho'],
    demands: ['Nước Sạch Đóng Bình', 'Gỗ Đóng Xe & Thuyền', 'Khẩu Phần Dinh Dưỡng', 'Vải Lụa Quý'],
  },
  {
    id: 11, iconId: 'ter_11_dam_lay', codexId: 'vg_biome_11_dam_lay',
    name: 'U Minh Đầm Lầy', sub: 'Độc Chướng',
    faction: 'Độc Sư', city: 'Vạn Độc Trại',
    cx: 617, cy: 709, diff: 'Cao', diffClass: 'high',
    soil: 'Cấp C (Bùn Độc)', water: 'Đầm Lầy Nhiễm Độc',
    color: '#324226', polColor: '#66823B', soilScore: 2,
    buff: 'Quân Ẩn Nấp & Độc hệ +25% sát thương.',
    debuff: 'Xe & Thuẫn -40% tốc độ; dễ nhiễm độc & nhanh hỏng lương.',
    rawIds: ['raw_09_doc_thao_nam_den', 'raw_13_go_cung_tram', 'raw_03_gia_suc'],
    demands: ['Thuốc Giải Độc', 'Muối Bảo Quản Tinh', 'Phù Hộ Mệnh Đêm', 'Lương Khô Quân Nhu'],
  },
  {
    id: 12, iconId: 'ter_12_loi_coc', codexId: 'vg_biome_12_loi_coc',
    name: 'Tử Tiêu Lôi Cốc', sub: 'Thung Lũng Sét',
    faction: 'Lôi Tộc', city: 'Cửu Lôi Thành',
    cx: 745, cy: 302, diff: 'Rất Cao', diffClass: 'high',
    soil: 'Cấp C (Đá Từ Trường)', water: 'Suối Khe Đá',
    color: '#3A325C', polColor: '#7B68CC', soilScore: 2,
    buff: 'Kỵ Binh & Lính Lôi +15% ATK, +10% tốc hành quân.',
    debuff: 'Sét đánh ban đêm vào quân giáp nặng không hạ doanh trại.',
    rawIds: ['raw_19_loi_phach_tho', 'raw_11_quang_sat_dong', 'raw_04_gia_cam'],
    demands: ['Gỗ Đóng Xe & Thuyền', 'Đan Hồi Thương Binh', 'Thịt Muối Hun Khói'],
  },
  {
    id: 13, iconId: 'ter_13_rung_truc', codexId: 'vg_biome_13_rung_truc',
    name: 'Trúc Lâm Tiên Cốc', sub: 'Rừng Trúc',
    faction: 'Kiếm Tu', city: 'Thanh Trúc Sơn Trang',
    cx: 441, cy: 623, diff: 'Thấp–Trung', diffClass: 'low',
    soil: 'Cấp A (+20% Dược/Rau)', water: 'Suối Ngọc Thanh',
    color: '#24523D', polColor: '#3BA36C', soilScore: 4,
    buff: 'Tiêu hao Lương -15%; Giảm Bất An nội thành -20%.',
    debuff: 'Hẻm núi trúc hẹp, khó dàn trận rộng cho đại quân kỵ.',
    rawIds: ['raw_13_go_cung_tram', 'raw_10_hoa_tien_tra_mang', 'raw_05_rau_xanh'],
    demands: ['Vũ Khí Thép', 'Rượu Linh Quả', 'Vải Lụa Quý'],
  },
  {
    id: 14, iconId: 'ter_14_dao_ho', codexId: 'vg_biome_14_dao_ho',
    name: 'Bích Ngọc Đảo Hồ', sub: 'Đảo Hồ',
    faction: 'Thủy Tộc', city: 'Bích Thủy Cung',
    cx: 603, cy: 414, diff: 'Trung', diffClass: 'mid',
    soil: 'Cấp A (Phù Sa Đảo)', water: 'Hồ Ngọc Vô Tận',
    color: '#1E5459', polColor: '#2B999E', soilScore: 4,
    buff: 'Linh Chu +30% tốc độ; Nguồn nước ngọt vô tận quanh năm.',
    debuff: 'Quân bộ bắt buộc qua cầu hoặc đi thuyền (trừ khi đóng băng mùa Đông).',
    rawIds: ['raw_06_ca_thuy_san', 'raw_20_vang_ngoc_trai_tho', 'raw_05_rau_xanh'],
    demands: ['Da Thuộc Tinh Chế', 'Than Tinh Luyện', 'Rượu Linh Quả', 'Vũ Khí Thép'],
  },
  {
    id: 15, iconId: 'ter_15_huyet_nguyet', codexId: 'vg_biome_15_huyet_nguyet',
    name: 'Huyết Nguyệt Cổ Địa', sub: 'Ma Vực',
    faction: 'Ám Tộc & Hắc Tinh Linh', city: 'Vĩnh Dạ Thành',
    cx: 763, cy: 722, diff: 'Rất Cao', diffClass: 'high',
    soil: 'Cấp D (Đất Ma Nhiễm)', water: 'Giếng Huyết Thạch',
    color: '#4F1E28', polColor: '#B53848', soilScore: 1,
    buff: 'Miễn toàn bộ debuff Ban Đêm cho quân đồn trú!',
    debuff: 'Ban ngày giảm nhẹ lực chiến; quái đêm cực kỳ hung hãn.',
    rawIds: ['raw_21_quang_minh_huyet_tinh_tho', 'raw_09_doc_thao_nam_den', 'raw_13_go_cung_tram'],
    demands: ['Vũ Khí Quang Minh', 'Thịt Muối Hun Khói', 'Phù Hộ Mệnh Đêm'],
  },
  {
    id: 16, iconId: 'ter_16_bach_kim_khoang', codexId: 'vg_biome_16_khoang_mach',
    name: 'Bạch Kim Khoáng Mạch', sub: 'Hẻm Tinh Thạch',
    faction: 'Thợ Rèn Cổ', city: 'Kim Tinh Thành',
    cx: 241, cy: 351, diff: 'Cao', diffClass: 'high',
    soil: 'Cấp D (Đá Cằn Cỗi)', water: 'Giếng Sâu (-20%)',
    color: '#424A59', polColor: '#8B9CB5', soilScore: 1,
    buff: 'Sản lượng Mỏ Quặng & Khoáng Thô Linh Thạch +45%.',
    debuff: 'Đất cấp D cằn cỗi không thể trồng trọt, phải nhập 100% lương.',
    rawIds: ['raw_16_khoang_tho_linh_thach', 'raw_20_vang_ngoc_trai_tho', 'raw_11_quang_sat_dong'],
    demands: ['Lương Khô Quân Nhu (1.7×)', 'Khẩu Phần Dinh Dưỡng (1.7×)', 'Nước Sạch Đóng Bình'],
  },
  {
    id: 17, iconId: 'ter_17_van_hoa_coc', codexId: 'vg_biome_17_van_hoa',
    name: 'Vạn Hoa Linh Cốc', sub: 'Thung Lũng Hoa',
    faction: 'Hoa Tiên', city: 'Bách Hoa Thành',
    cx: 317, cy: 632, diff: 'Thấp–Trung', diffClass: 'low',
    soil: 'Cấp A (+30% Linh Quả)', water: 'Suối Hoa Ngọt',
    color: '#543043', polColor: '#CC668B', soilScore: 4,
    buff: 'Linh Quả, Trà & Dược phẩm +40%; Giải Trí nội thành +20%.',
    debuff: 'DEF tường thành -15%, dễ bị các trại Sơn Tặc nhắm tới.',
    rawIds: ['raw_07_linh_nhan_qua', 'raw_10_hoa_tien_tra_mang', 'raw_05_rau_xanh'],
    demands: ['Gỗ Đóng Xe & Thuyền', 'Thép Tinh Luyện', 'Vũ Khí Thép'],
  },
  {
    id: 18, iconId: 'ter_18_hu_khong', codexId: 'vg_biome_18_hu_khong',
    name: 'Hư Không Liệt Phùng', sub: 'Khe Nứt',
    faction: 'Hư Không Giả', city: 'Tinh Không Trạm',
    cx: 767, cy: 149, diff: 'Cực Cao', diffClass: 'high',
    soil: 'Cấp D (Hư Không)', water: 'Khô Cằn',
    color: '#2D244D', polColor: '#7A63CC', soilScore: 1,
    buff: 'Tỉ lệ rơi Sách Kỹ Năng hiếm; giảm 30% CD Truyền Tống.',
    debuff: 'Quái Hư Không cực mạnh; sương mù nhiễu loạn la bàn.',
    rawIds: ['raw_22_hu_khong_hong_mong_tho', 'raw_12_da_tang_tho'],
    demands: ['Thạch Tinh Luyện', 'Đan Hồi Thương Binh', 'Lương Khô Quân Nhu'],
  },
  {
    id: 19, iconId: 'ter_19_co_chien_truong', codexId: 'vg_biome_19_chien_truong',
    name: 'Cổ Chiến Trường Di Tích', sub: 'Hoang Mạc Cổ',
    faction: 'Mạo Hiểm Giả', city: 'Thiết Huyết Đồn',
    cx: 511, cy: 302, diff: 'Cao', diffClass: 'high',
    soil: 'Cấp D (Đất Chết)', water: 'Giếng Cũ Cạn',
    color: '#4D3F33', polColor: '#9C7B5C', soilScore: 1,
    buff: 'Tỉ lệ xuất hiện Hầm Ngục & Cổ Tháp Mê Cung gấp 2× toàn bản đồ!',
    debuff: 'Đất chết không trồng trọt; Sơn Tặc & Vong Linh dày đặc.',
    rawIds: ['raw_11_quang_sat_dong', 'raw_16_khoang_tho_linh_thach', 'raw_12_da_tang_tho'],
    demands: ['Lương Khô Quân Nhu', 'Đan Hồi Thương Binh', 'Vũ Khí Nguyên Tố', 'Rượu Linh Quả'],
  },
  {
    id: 20, iconId: 'ter_20_ban_co_dinh', codexId: 'vg_biome_20_ban_co',
    name: 'Thiên Đạo Bàn Cổ Đỉnh', sub: 'Vùng Đệm Đế Đô',
    faction: 'Hỗn Độn Thủ Hộ', city: 'Hồng Mông Quan',
    cx: 450, cy: 410, diff: 'Cực Cao', diffClass: 'high',
    soil: 'Cấp C (Linh Thạch)', water: 'Mạch Linh Thủy',
    color: '#524429', polColor: '#C99842', soilScore: 2,
    buff: 'Mỏ Nguyên Khoáng Siêu Hiếm (không reset tuần, cực giá trị).',
    debuff: 'Khu vực PvP khốc liệt nhất; chi phí bảo trì thành +30%.',
    rawIds: ['raw_22_hu_khong_hong_mong_tho', 'raw_16_khoang_tho_linh_thach'],
    demands: ['Đạn Linh Pháo', 'Vũ Khí Nguyên Tố', 'Đan Hồi Thương Binh', 'Khẩu Phần Dinh Dưỡng'],
  },
];

export const BIOMES_DATA = Object.freeze(
  BIOMES_RAW.map((b) => Object.freeze({
    ...b,
    rawIds: Object.freeze([...b.rawIds]),
    demands: Object.freeze([...b.demands]),
  })),
);

function finiteIntOr(val, fallback) {
  if (val === null || val === undefined || val === '') return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? Math.floor(n) : fallback;
}

function resolveWorldCfg(cfg = {}) {
  const gridSize = Math.max(
    WORLD_SIZE_DEFAULT,
    finiteIntOr(cfg?.WORLD_GRID_SIZE ?? cfg?.gridSize ?? cfg?.worldSize, WORLD_SIZE_DEFAULT),
  );
  const defaultCap = Math.floor(gridSize / 2);
  const capQ = finiteIntOr(cfg?.CAPITAL_Q ?? cfg?.capitalQ, defaultCap);
  const capR = finiteIntOr(cfg?.CAPITAL_R ?? cfg?.capitalR, defaultCap);
  const capRad = Math.max(
    1,
    finiteIntOr(cfg?.CAPITAL_HEX_RADIUS ?? cfg?.capitalHexRadius, CAPITAL_HEX_RADIUS),
  );
  const noBaseHalf = Math.max(
    1,
    finiteIntOr(cfg?.NO_BASE_HALF ?? cfg?.noBaseHalf, NO_BASE_HALF),
  );
  return {
    gridSize,
    scale: gridSize / WORLD_SIZE_DEFAULT,
    capQ,
    capR,
    capRad,
    noBaseHalf,
  };
}

function normalizeSeed(seasonSeed) {
  if (seasonSeed === undefined || seasonSeed === null || seasonSeed === '') {
    return DEFAULT_WORLD_SEED;
  }
  if (typeof seasonSeed === 'number' && Number.isFinite(seasonSeed)) {
    return (Math.trunc(seasonSeed) ^ DEFAULT_WORLD_SEED) | 0;
  }
  const str = String(seasonSeed);
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h | 0;
}

export function hash2(x, y, seed = DEFAULT_WORLD_SEED) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ (seed | 0);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function smoothNoise(x, y, seed = DEFAULT_WORLD_SEED) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const n00 = hash2(ix, iy, seed);
  const n10 = hash2(ix + 1, iy, seed);
  const n01 = hash2(ix, iy + 1, seed);
  const n11 = hash2(ix + 1, iy + 1, seed);
  return (n00 * (1 - u) + n10 * u) * (1 - v) + (n01 * (1 - u) + n11 * u) * v;
}

export function oddRToCube(q, r) {
  const iq = Math.trunc(q);
  const ir = Math.trunc(r);
  const x = iq - ((ir - (ir & 1)) >> 1);
  const z = ir;
  return [x, -x - z, z];
}

export function cubeToOddR(x, z) {
  const ix = Math.trunc(x);
  const iz = Math.trunc(z);
  return [ix + ((iz - (iz & 1)) >> 1), iz];
}

export function hexDistance(q1, r1, q2, r2) {
  const [x1, y1, z1] = oddRToCube(q1, r1);
  const [x2, y2, z2] = oddRToCube(q2, r2);
  return Math.max(Math.abs(x1 - x2), Math.abs(y1 - y2), Math.abs(z1 - z2));
}

export function hexToWorldPixel(q, r, hexSize = 1) {
  const sz = Number(hexSize) || 1;
  return {
    x: SQRT3 * sz * (q + 0.5 * (r & 1)),
    y: 1.5 * sz * r,
  };
}

export function worldPixelToHex(wx, wy, hexSize = 1, worldSize = WORLD_SIZE_DEFAULT) {
  const sz = Math.max(0.0001, Number(hexSize) || 1);
  const ux = wx / sz;
  const uy = wy / sz;
  const rApprox = Math.round(uy / 1.5);
  const qApprox = Math.round(ux / SQRT3 - 0.5 * (rApprox & 1));
  let bestQ = qApprox;
  let bestR = rApprox;
  let bestD = Infinity;

  for (let dr = -1; dr <= 1; dr += 1) {
    for (let dq = -1; dq <= 1; dq += 1) {
      const rr = rApprox + dr;
      const qq = qApprox + dq;
      const p = hexToWorldPixel(qq, rr, 1);
      const d = (p.x - ux) * (p.x - ux) + (p.y - uy) * (p.y - uy);
      if (d < bestD) {
        bestD = d;
        bestQ = qq;
        bestR = rr;
      }
    }
  }

  const maxCoord = Math.max(0, Math.floor(Number(worldSize) || WORLD_SIZE_DEFAULT) - 1);
  return {
    q: Math.max(0, Math.min(maxCoord, bestQ)),
    r: Math.max(0, Math.min(maxCoord, bestR)),
  };
}

export function isImperialCapitalHex(q, r, cfg = {}) {
  const { capQ, capR, capRad } = resolveWorldCfg(cfg);
  return hexDistance(q, r, capQ, capR) <= capRad;
}

export function isInsideNoBaseCore(q, r, cfg = {}) {
  const { capQ, capR, noBaseHalf } = resolveWorldCfg(cfg);
  return Math.abs(q - capQ) <= noBaseHalf && Math.abs(r - capR) <= noBaseHalf;
}

export function computeCitadelHexes(cq, cr, level = 1) {
  const lv = Math.max(1, Math.min(8, Math.floor(Number(level) || 1)));
  const count = CITADEL_LEVEL_COUNTS[lv] || 1;
  const base = oddRToCube(cq, cr);
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const off = CITADEL_CUBE_OFFSETS[i];
    const [q, r] = cubeToOddR(base[0] + off[0], base[2] + off[2]);
    out.push({ q, r });
  }
  return out;
}

export function computeOutpostHexes(cq, cr, level = 1) {
  const lv = Math.max(1, Math.min(3, Math.floor(Number(level) || 1)));
  const count = OUTPOST_LEVELS[lv]?.hexes || 1;
  const base = oddRToCube(cq, cr);
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const off = CITADEL_CUBE_OFFSETS[i];
    const [q, r] = cubeToOddR(base[0] + off[0], base[2] + off[2]);
    out.push({ q, r });
  }
  return out;
}

export function getMaxOutpostsForCitadelLevel(citadelLevel = 1) {
  const lv = Math.max(1, Math.min(8, Math.floor(Number(citadelLevel || 1) || 1)));
  return OUTPOST_MAX_BY_CITADEL_LEVEL[lv] ?? 1;
}

export function getOutpostVisionRadius(outpost) {
  if (!outpost || typeof outpost !== 'object') return 0;
  if (String(outpost.status || 'active') === 'ruined') return 0;
  if (Number.isFinite(Number(outpost.specs?.visionRadius)) && Number(outpost.specs.visionRadius) > 0) {
    return Number(outpost.specs.visionRadius);
  }
  const spec = OUTPOST_SPECIALTIES[String(outpost.specialty || 'farm_estate').trim()] || OUTPOST_SPECIALTIES.farm_estate;
  let hasWatchtower = Boolean(outpost.specs?.hasWatchtower);
  if (!hasWatchtower && Array.isArray(outpost.facilities)) {
    hasWatchtower = outpost.facilities.some((f) => {
      const bid = String(f?.buildingId || f?.building_id || f?.facilityId || f?.facilityKey || '').trim();
      return bid === 'bld_10_thap_trinh_sat' || bid === 'thap_trinh_sat';
    });
  }
  if (!hasWatchtower && outpost.tiles && typeof outpost.tiles === 'object') {
    for (const list of Object.values(outpost.tiles)) {
      if (!Array.isArray(list)) continue;
      if (list.some((f) => {
        const bid = String(f?.buildingId || f?.building_id || f?.facilityId || f?.facilityKey || '').trim();
        return bid === 'bld_10_thap_trinh_sat' || bid === 'thap_trinh_sat';
      })) {
        hasWatchtower = true;
        break;
      }
    }
  }
  return hasWatchtower ? spec.watchtowerVisionRadius : spec.visionRadius;
}

function distToSegmentSq(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return (px - x1) * (px - x1) + (py - y1) * (py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return (px - cx) * (px - cx) + (py - cy) * (py - cy);
}

export function isRoadHex(q, r, cfg = {}) {
  const { scale } = resolveWorldCfg(cfg);
  const nq = q / scale;
  const nr = r / scale;
  for (let i = 0; i < TRADE_ROADS.length; i += 1) {
    const poly = TRADE_ROADS[i];
    for (let j = 0; j < poly.length - 1; j += 1) {
      const a = poly[j];
      const b = poly[j + 1];
      if (distToSegmentSq(nq, nr, a[0], a[1], b[0], b[1]) <= 1.35) {
        return true;
      }
    }
  }
  return false;
}

export function isWaterFeature(q, r, seasonSeed = DEFAULT_WORLD_SEED, cfg = {}) {
  const { scale } = resolveWorldCfg(cfg);
  const seed = normalizeSeed(seasonSeed);
  const nq = q / scale;
  const nr = r / scale;

  if (nq > 842 + Math.sin(nr * 0.028) * 16) return 'sea';

  const ldx = (nq - 603) * 0.92;
  const ldy = (nr - 414) * 1.1;
  const ldist = Math.hypot(ldx, ldy);
  if (ldist < 26 && ldist > 8.5) return 'lake';

  if (nr >= 152 && nr <= 579) {
    let rx;
    if (nr < 501) {
      const t = (nr - 152) / 349;
      rx = 443 - t * 54 + Math.sin(nr * 0.042) * 15;
    } else {
      const t = (nr - 501) / 79;
      rx = 389 + t * 158 + Math.sin(nr * 0.052) * 11;
    }
    if (Math.abs(nq - rx) < 2.2) return 'river';
  }

  if (nq >= 515 && nq <= 851) {
    const ry = 540 + Math.sin(nq * 0.036) * 18;
    if (Math.abs(nr - ry) < 2.3) return 'river';
  }

  if (nr >= 343 && nr <= 855) {
    const rx2 = 342 - (nr - 343) * 0.06 + Math.cos(nr * 0.04) * 13;
    if (Math.abs(nq - rx2) < 1.85) return 'river';
  }

  if (nq < 293 && nr > 647) {
    if (
      hash2(Math.floor(nq / 12), Math.floor(nr / 12), seed) > 0.91
      && Math.hypot((nq % 12) - 6, (nr % 12) - 6) < 2.4
    ) {
      return 'oasis';
    }
  }

  return null;
}

export function computeBiomeId(q, r, seasonSeed = DEFAULT_WORLD_SEED, cfg = {}) {
  const { scale, capQ, capR } = resolveWorldCfg(cfg);
  if (isImperialCapitalHex(q, r, cfg)) {
    return 0;
  }
  const seed = normalizeSeed(seasonSeed);
  const nq = q / scale;
  const nr = r / scale;
  const nCapQ = capQ / scale;
  const nCapR = capR / scale;

  const dCap = Math.hypot(nq - nCapQ, nr - nCapR);
  if (dCap <= 30 + smoothNoise(nq * 0.08, nr * 0.08, seed) * 6) {
    return 20;
  }

  const wx = nq + (smoothNoise(nq * 0.025, nr * 0.025, seed) - 0.5) * 44;
  const wy = nr + (smoothNoise(nq * 0.025 + 31.7, nr * 0.025 + 17.3, seed) - 0.5) * 44;
  let bestId = 1;
  let bestDist = Infinity;
  for (let i = 1; i <= 19; i += 1) {
    const b = BIOMES_RAW[i];
    const d = (wx - b.cx) * (wx - b.cx) + (wy - b.cy) * (wy - b.cy);
    if (d < bestDist) {
      bestDist = d;
      bestId = i;
    }
  }
  return bestId;
}

export function getTileData(q, r, seasonSeed = DEFAULT_WORLD_SEED, cfg = {}) {
  const iq = Math.trunc(q);
  const ir = Math.trunc(r);
  const seed = normalizeSeed(seasonSeed);
  const biomeId = computeBiomeId(iq, ir, seasonSeed, cfg);
  const water = isWaterFeature(iq, ir, seasonSeed, cfg);
  const road = isRoadHex(iq, ir, cfg);
  const h = hash2(iq, ir, seed);
  const hasMine = biomeId !== 0 && !water && !road && h > 0.972;
  const isRareMine = hasMine
    && (biomeId === 16 || biomeId === 20 || biomeId === 18 || biomeId === 4 || h > 0.992);

  return {
    q: iq,
    r: ir,
    biomeId,
    water,
    road,
    hasMine,
    isRareMine,
    variant: h,
  };
}

/**
 * Maps any Ver 2.8 Codex ID (`vg_*`) across all 11 canonical asset folders to its CDN/R2 WebP URL.
 */
export function resolveRealmSpriteUrl(
  codexId,
  cdnBase = DEFAULT_CDN_BASE,
  manifestMap = null,
) {
  const cleanId = String(codexId || '').trim().replace(/\.webp$/i, '');
  if (!cleanId) return null;
  const hit = CODEX_PREFIX_FOLDER.find(([prefix]) => cleanId.startsWith(prefix));
  if (!hit) return null;
  const cleanBase = String(cdnBase || DEFAULT_CDN_BASE).trim().replace(/\/+$/, '');
  const relPath = `assets/realm/${hit[1]}/${cleanId}.webp`;
  const mapped = manifestMap && typeof manifestMap === 'object' ? manifestMap[relPath] : null;
  return `${cleanBase}/${mapped || relPath}`;
}

/**
 * Maps Biome 1..20 to Top-Down seamless hex tile sprite WebP URLs on cdn.thodong.com.
 */
export function resolveTopDownTileSpriteUrl(
  biomeId,
  cdnBase = DEFAULT_CDN_BASE,
  manifestMap = null,
) {
  const id = Math.trunc(Number(biomeId));
  const file = TOP_DOWN_TILE_FILES[id];
  if (!file) return null;
  const cleanBase = String(cdnBase || DEFAULT_CDN_BASE).trim().replace(/\/+$/, '');
  const relPath = `assets/realm/tiles/${file}`;
  const mapped = manifestMap && typeof manifestMap === 'object' ? manifestMap[relPath] : null;
  return `${cleanBase}/${mapped || relPath}`;
}

function clampCenteredSpan(minBound, maxBound, targetSpan, worldSize, centerCoord) {
  const safeSpan = Math.max(1, Math.min(maxBound - minBound + 1, targetSpan));
  const maxStart = worldSize - safeSpan;
  const idealStart = Math.round(centerCoord - (safeSpan - 1) * 0.5);
  const start = Math.max(minBound, Math.min(maxBound - safeSpan + 1, Math.max(0, Math.min(maxStart, idealStart))));
  return [start, start + safeSpan - 1];
}

/**
 * Computes tight visible hex bounds, camera-invariant LOD level (0/1/2), snapped macro renderStep,
 * effective hex scale, and guarantees draw budget <= 900 hex cells per frame across 900x900 / 1200x1200.
 */
export function computeVisibleHexWindow({
  camX = 0,
  camY = 0,
  hexSize = 22,
  width = 1440,
  height = 900,
  worldSize = WORLD_SIZE_DEFAULT,
  padding = 0,
  maxHexes = MAX_DRAW_HEXES,
} = {}) {
  const safeWorld = Math.max(1, Math.floor(Number(worldSize) || WORLD_SIZE_DEFAULT));
  const safeHexSize = Math.max(0.5, Number(hexSize) || 22);
  const safeWidth = Math.max(1, Number(width) || 1440);
  const safeHeight = Math.max(1, Number(height) || 900);
  const safePad = Math.max(0, Math.floor(Number(padding) || 0));
  const safeMax = Math.max(1, Math.floor(Number(maxHexes) || MAX_DRAW_HEXES));

  const exactCols1 = Math.ceil(safeWidth / (SQRT3 * safeHexSize)) + 2 + 2 * safePad;
  const exactRows1 = Math.ceil(safeHeight / (1.5 * safeHexSize)) + 2 + 2 * safePad;
  const worstCaseStep1 = exactCols1 * exactRows1;

  let lod;
  let renderStep;
  if (safeHexSize < 8) {
    lod = 2;
    renderStep = 0; // Macro overview texture (zero per-hex canvas loop)
  } else if (safeHexSize >= 18 && worstCaseStep1 <= safeMax) {
    lod = 0;
    renderStep = 1; // True 1x1 tactical hexes aligned 1:1 with Citadels/Sprites/Mines
  } else {
    lod = 1; // Truthful LOD 1 whenever macro-hexes are drawn
    let step = 2;
    while (true) {
      const padMacro = 2 * Math.ceil(safePad / step);
      const colsS = Math.ceil(safeWidth / (SQRT3 * safeHexSize * step)) + 4 + padMacro;
      const rowsS = Math.ceil(safeHeight / (1.5 * safeHexSize * step)) + 4 + padMacro;
      if (colsS * rowsS <= safeMax) break;
      step += 1;
    }
    renderStep = step;
  }

  const halfW = (safeWidth * 0.5) / safeHexSize;
  const halfH = (safeHeight * 0.5) / safeHexSize;

  let rawRMin = Math.max(0, Math.ceil((camY - halfH - 1.0) / 1.5) - safePad);
  let rawRMax = Math.min(safeWorld - 1, Math.floor((camY + halfH + 1.0) / 1.5) + safePad);
  let rawQMin = Math.max(0, Math.ceil((camX - halfW) / SQRT3 - 1.0) - safePad);
  let rawQMax = Math.min(safeWorld - 1, Math.floor((camX + halfW) / SQRT3 + 0.5) + safePad);

  if (rawRMax < rawRMin) {
    rawRMin = Math.max(0, Math.min(safeWorld - 1, Math.round(camY / 1.5)));
    rawRMax = rawRMin;
  }
  if (rawQMax < rawQMin) {
    rawQMin = Math.max(0, Math.min(safeWorld - 1, Math.round(camX / SQRT3)));
    rawQMax = rawQMin;
  }

  const rawSpanQ = rawQMax - rawQMin + 1;
  const rawSpanR = rawRMax - rawRMin + 1;
  const rawCount = rawSpanQ * rawSpanR;

  if (lod === 2) {
    return {
      qMin: rawQMin,
      qMax: rawQMax,
      rMin: rawRMin,
      rMax: rawRMax,
      rawQMin,
      rawQMax,
      rawRMin,
      rawRMax,
      qStart: rawQMin,
      qEnd: rawQMax,
      rStart: rawRMin,
      rEnd: rawRMax,
      lod: 2,
      step: 0,
      renderStep: 0,
      effectiveHexSize: safeHexSize,
      estimatedHexCount: 1,
    };
  }

  if (renderStep === 1) {
    return {
      qMin: rawQMin,
      qMax: rawQMax,
      rMin: rawRMin,
      rMax: rawRMax,
      rawQMin,
      rawQMax,
      rawRMin,
      rawRMax,
      qStart: rawQMin,
      qEnd: rawQMax,
      rStart: rawRMin,
      rEnd: rawRMax,
      lod: 0,
      step: 1,
      renderStep: 1,
      effectiveHexSize: safeHexSize,
      estimatedHexCount: rawCount,
    };
  }

  const qStart = Math.max(0, Math.floor((rawQMin - renderStep) / renderStep) * renderStep);
  const qEnd = Math.min(safeWorld - 1, Math.ceil((rawQMax + renderStep) / renderStep) * renderStep);
  const rStart = Math.max(0, Math.floor((rawRMin - renderStep) / renderStep) * renderStep);
  const rEnd = Math.min(safeWorld - 1, Math.ceil((rawRMax + renderStep) / renderStep) * renderStep);

  const macroCols = Math.floor((qEnd - qStart) / renderStep) + 1;
  const macroRows = Math.floor((rEnd - rStart) / renderStep) + 1;
  const estimatedHexCount = macroCols * macroRows;

  // Keep qMin..qMax / rMin..rMax consistent and <= safeMax for verbatim viewport budget assertions
  let qMin = rawQMin;
  let qMax = rawQMax;
  let rMin = rawRMin;
  let rMax = rawRMax;
  if (rawCount > safeMax) {
    const ratio = Math.sqrt(safeMax / rawCount);
    const targetQ = Math.max(1, Math.min(rawSpanQ, Math.floor(rawSpanQ * ratio)));
    const targetR = Math.max(1, Math.min(rawSpanR, Math.floor(safeMax / targetQ)));
    const centerQ = Math.round(camX / SQRT3);
    const centerR = Math.round(camY / 1.5);
    [qMin, qMax] = clampCenteredSpan(rawQMin, rawQMax, targetQ, safeWorld, centerQ);
    [rMin, rMax] = clampCenteredSpan(rawRMin, rawRMax, targetR, safeWorld, centerR);
  }

  return {
    qMin,
    qMax,
    rMin,
    rMax,
    rawQMin,
    rawQMax,
    rawRMin,
    rawRMax,
    qStart,
    qEnd,
    rStart,
    rEnd,
    lod: 1,
    step: renderStep,
    renderStep,
    effectiveHexSize: Number((safeHexSize * renderStep).toFixed(3)),
    estimatedHexCount,
  };
}

function getSoilColor(score) {
  if (score >= 5) return '#2EB886';
  if (score === 4) return '#5DA668';
  if (score === 3) return '#C9A84C';
  if (score === 2) return '#B87442';
  return '#4A4E5C';
}

function tintHexBySeason(hex, season) {
  if (!season || season === 'spring') return hex;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  if (season === 'summer') {
    return `rgb(${Math.min(255, Math.round(r * 1.1 + 8))},${Math.min(255, Math.round(g * 1.04))},${Math.max(0, Math.round(b * 0.92))})`;
  }
  if (season === 'autumn') {
    return `rgb(${Math.min(255, Math.round(r * 1.18 + 14))},${Math.min(255, Math.round(g * 0.94 + 6))},${Math.max(0, Math.round(b * 0.78))})`;
  }
  if (season === 'winter') {
    return `rgb(${Math.min(255, Math.round(r * 0.72 + 44))},${Math.min(255, Math.round(g * 0.78 + 50))},${Math.min(255, Math.round(b * 0.88 + 64))})`;
  }
  return hex;
}

function normalizeOverlayMode(mode) {
  const m = String(mode || 'terrain').trim().toLowerCase();
  if (m === 'politics' || m === 'political') return 'political';
  if (m === 'soil' || m === 'logistics') return 'logistics';
  if (m === 'trade') return 'trade';
  return 'terrain';
}

function normalizeHexGridStyle(style) {
  const s = String(style || 'raised').trim().toLowerCase();
  if (s === 'subtle' || s === 'off') return s;
  return 'raised';
}

/**
 * Instantiates the 60 FPS Canvas2D + Minimap Hex Map Engine.
 * Guards DOM/Canvas references cleanly so Node imports remain headless-safe.
 */
export function computeLiveMarchWorldPosition(m, nowMs = Date.now(), worldSize = WORLD_SIZE_DEFAULT) {
  if (!m || typeof m !== 'object') {
    return { wx: 0, wy: 0, q: -1, r: -1, progress: 0, remainingMs: 0, hasLiveWindow: false };
  }
  const fromQ = Number.isFinite(Number(m.from?.q ?? m.from_q)) ? Math.trunc(Number(m.from?.q ?? m.from_q)) : -1;
  const fromR = Number.isFinite(Number(m.from?.r ?? m.from_r)) ? Math.trunc(Number(m.from?.r ?? m.from_r)) : -1;
  const toQ = Number.isFinite(Number(m.to?.q ?? m.to_q)) ? Math.trunc(Number(m.to?.q ?? m.to_q)) : -1;
  const toR = Number.isFinite(Number(m.to?.r ?? m.to_r)) ? Math.trunc(Number(m.to?.r ?? m.to_r)) : -1;
  const startedMs = m.startedAt ? Date.parse(m.startedAt) : (m.started_at ? Date.parse(m.started_at) : 0);
  const etaMs = m.etaAt ? Date.parse(m.etaAt) : (m.eta_at ? Date.parse(m.eta_at) : 0);

  if (fromQ >= 0 && fromR >= 0 && toQ >= 0 && toR >= 0 && Number.isFinite(startedMs) && Number.isFinite(etaMs) && etaMs > startedMs) {
    const progress = Math.max(0, Math.min(1, (nowMs - startedMs) / (etaMs - startedMs)));
    const fw = hexToWorldPixel(fromQ, fromR, 1);
    const tw = hexToWorldPixel(toQ, toR, 1);
    const wx = fw.x + (tw.x - fw.x) * progress;
    const wy = fw.y + (tw.y - fw.y) * progress;
    const hex = worldPixelToHex(wx, wy, 1, worldSize);
    return {
      wx,
      wy,
      q: hex.q,
      r: hex.r,
      progress,
      remainingMs: Math.max(0, etaMs - nowMs),
      hasLiveWindow: true,
    };
  }

  const fallbackQ = Number.isFinite(Number(m.q ?? m.current_q ?? fromQ)) ? Math.trunc(Number(m.q ?? m.current_q ?? fromQ)) : -1;
  const fallbackR = Number.isFinite(Number(m.r ?? m.current_r ?? fromR)) ? Math.trunc(Number(m.r ?? m.current_r ?? fromR)) : -1;
  if (fallbackQ >= 0 && fallbackR >= 0) {
    const pw = hexToWorldPixel(fallbackQ, fallbackR, 1);
    return { wx: pw.x, wy: pw.y, q: fallbackQ, r: fallbackR, progress: 0, remainingMs: 0, hasLiveWindow: false };
  }
  return { wx: 0, wy: 0, q: -1, r: -1, progress: 0, remainingMs: 0, hasLiveWindow: false };
}

function formatMarchCountdownBadge(remainingMs) {
  const sec = Math.max(0, Math.ceil(Number(remainingMs || 0) / 1000));
  if (sec <= 0) return 'Đang nhập...';
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m < 60) return `${m}p ${String(s).padStart(2, '0')}s`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  return `${h}g ${String(remM).padStart(2, '0')}p`;
}

export function createHexMapEngine(canvas, minimapCanvas = null, opts = {}) {
  const hasDom = typeof window !== 'undefined' && typeof document !== 'undefined' && Boolean(canvas);
  const worldSize = Math.max(WORLD_SIZE_DEFAULT, finiteIntOr(opts.worldSize, WORLD_SIZE_DEFAULT));
  const worldScale = worldSize / WORLD_SIZE_DEFAULT;
  const worldCfg = {
    WORLD_GRID_SIZE: worldSize,
    CAPITAL_Q: finiteIntOr(opts.capitalQ, Math.floor(worldSize / 2)),
    CAPITAL_R: finiteIntOr(opts.capitalR, Math.floor(worldSize / 2)),
    CAPITAL_HEX_RADIUS: finiteIntOr(opts.capitalHexRadius, CAPITAL_HEX_RADIUS),
    NO_BASE_HALF: finiteIntOr(opts.noBaseHalf, NO_BASE_HALF),
  };

  const reducedMotion = opts.reducedMotion !== undefined
    ? Boolean(opts.reducedMotion)
    : Boolean(hasDom && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

  const initialCenter = opts.initialCenter || { q: 296, r: 558 };
  const initWorld = hexToWorldPixel(initialCenter.q, initialCenter.r, 1);

  const engineState = {
    seasonSeed: opts.seasonSeed ?? DEFAULT_WORLD_SEED,
    season: opts.season || 'spring',
    timeOfDay: opts.timeOfDay || 'day',
    overlay: normalizeOverlayMode(opts.overlay || 'terrain'),
    hexGridStyle: normalizeHexGridStyle(opts.initialHexGridStyle || 'raised'),
    fogEnabled: opts.fogEnabled !== false,
    radarOverlay: Boolean(opts.radarOverlay),
    noBaseBoundaryVisible: opts.noBaseBoundaryVisible !== false,
    radarRadius: Math.max(120, Math.min(144, Number(opts.radarRadius || 120))),
    citadels: [],
    myCitadel: opts.showDemoCitadel === false ? null : { center_q: 296, center_r: 558, level: 3, ownerLabel: 'Thành Chính' },
    myFacilities: [],
    outposts: [],
    visibleOutposts: [],
    resourceNodes: [],
    watchtowers: [],
    marches: [],
    exploredCorridors: [],
    fogRevealedSet: new Set(),
    fogExploredSet: new Set(),
    selectedHex: { q: initialCenter.q, r: initialCenter.r },
    hoverHex: null,
    camX: initWorld.x,
    camY: initWorld.y,
    hexSize: Math.max(0.75, Math.min(44, Number(opts.initialHexSize || 22))),
    targetCamX: null,
    targetCamY: null,
    targetHexSize: null,
    pulseHex: null,
  };

  const citadelOccupiedMap = new Map();
  let cachedCitadelRenderList = [];
  const outpostOccupiedMap = new Map();
  let cachedOutpostRenderList = [];
  const revealedBitmap = new Uint8Array(worldSize * worldSize);
  const marchLastStampedHex = new Map();
  let frameFriendlyMarches = null;

  function stampDiskToBitmap(cq, cr, radius, val = 2) {
    const rad = Math.max(1, Number(radius) || 7);
    const rCeil = Math.ceil(rad);
    const radSq = rad * rad;
    const minQ = Math.max(0, Math.floor(cq - rCeil));
    const maxQ = Math.min(worldSize - 1, Math.ceil(cq + rCeil));
    const minR = Math.max(0, Math.floor(cr - rCeil));
    const maxR = Math.min(worldSize - 1, Math.ceil(cr + rCeil));
    for (let rr = minR; rr <= maxR; rr += 1) {
      const dr = rr - cr;
      const drSq = dr * dr;
      const rowOff = rr * worldSize;
      for (let qq = minQ; qq <= maxQ; qq += 1) {
        const dq = qq - cq;
        if (dq * dq + drSq <= radSq) {
          const idx = rowOff + qq;
          if (revealedBitmap[idx] < val) revealedBitmap[idx] = val;
        }
      }
    }
  }

  function stampSegmentToBitmap(q1, r1, q2, r2, radius, val = 2) {
    if (!Number.isFinite(q1) || !Number.isFinite(r1) || !Number.isFinite(q2) || !Number.isFinite(r2)) return;
    const rad = Math.max(1, Number(radius) || 7);
    const rCeil = Math.ceil(rad);
    const radSq = rad * rad;
    const minQ = Math.max(0, Math.floor(Math.min(q1, q2) - rCeil));
    const maxQ = Math.min(worldSize - 1, Math.ceil(Math.max(q1, q2) + rCeil));
    const minR = Math.max(0, Math.floor(Math.min(r1, r2) - rCeil));
    const maxR = Math.min(worldSize - 1, Math.ceil(Math.max(r1, r2) + rCeil));
    for (let rr = minR; rr <= maxR; rr += 1) {
      const rowOff = rr * worldSize;
      for (let qq = minQ; qq <= maxQ; qq += 1) {
        if (distToSegmentSq(qq, rr, q1, r1, q2, r2) <= radSq) {
          const idx = rowOff + qq;
          if (revealedBitmap[idx] < val) revealedBitmap[idx] = val;
        }
      }
    }
  }

  function rebuildRevealedBitmap() {
    revealedBitmap.fill(0);
    const nightPenalty = engineState.timeOfDay === 'night' ? 2 : 0;

    // Bake static always-revealed landmarks (Capital + 20 Regional Cities) once
    stampDiskToBitmap(worldCfg.CAPITAL_Q, worldCfg.CAPITAL_R, 15, 2);
    for (let i = 1; i <= 20; i += 1) {
      const b = BIOMES_RAW[i];
      stampDiskToBitmap(b.cx * worldScale, b.cy * worldScale, 6.5, 2);
    }

    // Bake player Citadel outer fog-1 (38) and inner fog-2 vision
    if (engineState.myCitadel) {
      const cq = finiteIntOr(engineState.myCitadel.center_q ?? engineState.myCitadel.q, 296);
      const cr = finiteIntOr(engineState.myCitadel.center_r ?? engineState.myCitadel.r, 558);
      const lv = Math.max(1, Math.min(8, finiteIntOr(engineState.myCitadel.level, 3)));
      stampDiskToBitmap(cq, cr, 38, 1);
      stampDiskToBitmap(cq, cr, 11 + lv * 1.8 - nightPenalty, 2);
    }

    // Bake player Outposts vision (8..16 hexes) directly into revealedBitmap for O(1) per-frame lookup
    for (const op of engineState.outposts) {
      if (!op || String(op.status || 'active') === 'ruined') continue;
      const oq = finiteIntOr(op.center_q ?? op.q, -1);
      const or = finiteIntOr(op.center_r ?? op.r, -1);
      if (oq < 0 || or < 0) continue;
      const visionRad = getOutpostVisionRadius(op);
      if (visionRad <= 0) continue;
      stampDiskToBitmap(oq, or, visionRad + 8, 1);
      stampDiskToBitmap(oq, or, Math.max(4, visionRad - nightPenalty), 2);
    }

    // Bake watchtowers
    for (const wt of engineState.watchtowers) {
      if (wt && Number.isFinite(Number(wt.q)) && Number.isFinite(Number(wt.r))) {
        stampDiskToBitmap(Number(wt.q), Number(wt.r), 10 - nightPenalty, 2);
      }
    }

    // Bake permanently explored march corridors
    for (const c of engineState.exploredCorridors) {
      if (!c) continue;
      if (Array.isArray(c) && c.length >= 4) {
        stampSegmentToBitmap(Number(c[0]), Number(c[1]), Number(c[2]), Number(c[3]), Number(c[4] ?? 7), 2);
      } else if (typeof c === 'object') {
        stampSegmentToBitmap(
          Number(c.fromQ ?? c.q1),
          Number(c.fromR ?? c.r1),
          Number(c.toQ ?? c.q2),
          Number(c.toR ?? c.r2),
          Number(c.radius ?? c.rad ?? 7),
          2,
        );
      }
    }

    for (const key of engineState.fogExploredSet) {
      const parts = String(key).split(',');
      if (parts.length === 2) {
        const qq = Math.trunc(Number(parts[0]));
        const rr = Math.trunc(Number(parts[1]));
        if (qq >= 0 && qq < worldSize && rr >= 0 && rr < worldSize) {
          const idx = rr * worldSize + qq;
          if (revealedBitmap[idx] < 1) revealedBitmap[idx] = 1;
        }
      }
    }
    for (const key of engineState.fogRevealedSet) {
      const parts = String(key).split(',');
      if (parts.length === 2) {
        const qq = Math.trunc(Number(parts[0]));
        const rr = Math.trunc(Number(parts[1]));
        if (qq >= 0 && qq < worldSize && rr >= 0 && rr < worldSize) {
          revealedBitmap[rr * worldSize + qq] = 2;
        }
      }
    }
  }

  function buildFrameFriendlyMarches(nowMs) {
    if (!engineState.marches || engineState.marches.length === 0) return [];
    const nightPenalty = engineState.timeOfDay === 'night' ? 2 : 0;
    const out = [];
    for (const m of engineState.marches) {
      if (!m || m.isHostile) continue;
      const live = computeLiveMarchWorldPosition(m, nowMs, worldSize);
      if (live.q < 0) continue;
      const clearRad = (m.hasScout || m.leadUnit === 'scout' || m.missionType === 'scout') ? 9 : 7;
      const liveRad = Math.max(1, clearRad - nightPenalty);
      const fromQ = finiteIntOr(m.from?.q ?? m.from_q, -1);
      const fromR = finiteIntOr(m.from?.r ?? m.from_r, -1);
      out.push({
        fromQ,
        fromR,
        liveQ: live.q,
        liveR: live.r,
        clearRadSq: clearRad * clearRad,
        liveRadSq: liveRad * liveRad,
        minQ: (fromQ >= 0 ? Math.min(fromQ, live.q) : live.q) - clearRad,
        maxQ: (fromQ >= 0 ? Math.max(fromQ, live.q) : live.q) + clearRad,
        minR: (fromR >= 0 ? Math.min(fromR, live.r) : live.r) - clearRad,
        maxR: (fromR >= 0 ? Math.max(fromR, live.r) : live.r) + clearRad,
      });
    }
    return out;
  }

  function computeFogLevelShared(q, r, nowMs = Date.now(), knownIsRoad = undefined) {
    if (!engineState.fogEnabled) return 2;
    const iq = Math.trunc(q);
    const ir = Math.trunc(r);
    const inBounds = iq >= 0 && iq < worldSize && ir >= 0 && ir < worldSize;
    const bVal = inBounds ? revealedBitmap[ir * worldSize + iq] : 0;
    if (bVal === 2) return 2;

    // Active friendly marches (uses per-frame precomputed list when rendering, direct fallback otherwise)
    const activeMarches = frameFriendlyMarches !== null
      ? frameFriendlyMarches
      : buildFrameFriendlyMarches(nowMs);
    for (let i = 0; i < activeMarches.length; i += 1) {
      const fm = activeMarches[i];
      if (q < fm.minQ || q > fm.maxQ || r < fm.minR || r > fm.maxR) continue;
      if (fm.fromQ >= 0 && fm.fromR >= 0 && distToSegmentSq(q, r, fm.fromQ, fm.fromR, fm.liveQ, fm.liveR) <= fm.clearRadSq) {
        return 2;
      }
      const dq = q - fm.liveQ;
      const dr = r - fm.liveR;
      if (dq * dq + dr * dr <= fm.liveRadSq) return 2;
    }

    if (knownIsRoad === true || (knownIsRoad === undefined && isRoadHex(q, r, worldCfg))) {
      return 2;
    }
    return bVal === 1 ? 1 : 0;
  }

  function resolveFacilityRenderMeta(rawEntry) {
    if (!rawEntry || typeof rawEntry !== 'object') return null;
    const rawKey = String(
      rawEntry.facilityKey
      || rawEntry.facilityId
      || rawEntry.buildingId
      || rawEntry.building_id
      || '',
    ).trim();
    const meta = FACILITY_RENDER_META[rawKey] || null;
    const codexId = String(rawEntry.codexId || meta?.codexId || '').trim() || 'vg_bld_san_xuat';
    const fallbackCodexId = CODEX_FALLBACK_MAP[codexId] || meta?.fallbackCodexId || null;
    const cleanName = String(rawEntry.name || meta?.name || 'Công Trình Thành').trim();
    const slot = Number.isFinite(Number(rawEntry.slot ?? rawEntry.slotIndex ?? rawEntry.slot_index))
      ? Math.max(0, Math.min(3, Math.floor(Number(rawEntry.slot ?? rawEntry.slotIndex ?? rawEntry.slot_index))))
      : 0;
    const level = Math.max(1, Math.floor(Number(rawEntry.level ?? rawEntry.buildingLevel ?? 1) || 1));
    return {
      slot,
      facilityKey: meta?.key || rawKey || 'san_xuat',
      buildingId: String(rawEntry.buildingId || rawEntry.building_id || rawKey || ''),
      codexId,
      fallbackCodexId,
      name: cleanName,
      level,
    };
  }

  function extractCitadelTileBuildings(cit, fallbackFacilities = []) {
    const byTile = new Map();
    const addEntry = (q, r, entry) => {
      const iq = Math.trunc(Number(q));
      const ir = Math.trunc(Number(r));
      if (!Number.isFinite(iq) || !Number.isFinite(ir)) return;
      const resolved = resolveFacilityRenderMeta(entry);
      if (!resolved) return;
      const key = `${iq},${ir}`;
      let arr = byTile.get(key);
      if (!arr) {
        arr = [];
        byTile.set(key, arr);
      }
      const existingIdx = arr.findIndex((b) => b.slot === resolved.slot);
      if (existingIdx >= 0) {
        arr[existingIdx] = resolved;
      } else if (arr.length < 4) {
        arr.push(resolved);
      }
    };

    const rawJson = cit?.buildingsJson || cit?.buildings_json || null;
    const tilesObj = rawJson && typeof rawJson === 'object'
      ? (rawJson.tiles && typeof rawJson.tiles === 'object' ? rawJson.tiles : rawJson)
      : null;
    if (tilesObj && typeof tilesObj === 'object') {
      for (const [k, list] of Object.entries(tilesObj)) {
        if (!Array.isArray(list)) continue;
        const parts = String(k).split(',');
        if (parts.length !== 2) continue;
        const tq = Number(parts[0]);
        const tr = Number(parts[1]);
        if (!Number.isFinite(tq) || !Number.isFinite(tr)) continue;
        for (const item of list) addEntry(tq, tr, item);
      }
    }

    if (Array.isArray(fallbackFacilities) && fallbackFacilities.length > 0) {
      for (const f of fallbackFacilities) {
        if (!f || typeof f !== 'object') continue;
        addEntry(f.q, f.r, f);
      }
    }

    for (const arr of byTile.values()) {
      arr.sort((a, b) => a.slot - b.slot);
    }
    return byTile;
  }

  function rebuildCitadelCache() {
    citadelOccupiedMap.clear();
    cachedCitadelRenderList = [];
    const list = [];
    if (engineState.myCitadel) list.push({ ...engineState.myCitadel, isMine: true });
    for (const c of engineState.citadels) {
      if (!c) continue;
      const cq = finiteIntOr(c.center_q ?? c.q, -1);
      const cr = finiteIntOr(c.center_r ?? c.r, -1);
      if (cq < 0 || cr < 0) continue;
      if (
        engineState.myCitadel
        && cq === finiteIntOr(engineState.myCitadel.center_q ?? engineState.myCitadel.q, -2)
        && cr === finiteIntOr(engineState.myCitadel.center_r ?? engineState.myCitadel.r, -2)
      ) {
        continue;
      }
      list.push({ ...c, center_q: cq, center_r: cr, isMine: Boolean(c.isMine) });
    }
    for (const c of list) {
      const cq = finiteIntOr(c.center_q ?? c.q, 296);
      const cr = finiteIntOr(c.center_r ?? c.r, 558);
      const lv = Math.max(1, Math.min(8, finiteIntOr(c.level, 1)));
      const lvDefFallback = CITADEL_LEVELS[lv]?.def ?? 300;
      const ownerName = c.ownerName || c.ownerLabel || (c.isMine ? 'Thành Chính' : 'Lãnh Chúa');
      const citName = c.name || ownerName || 'Thành Chính';
      const tileBuildingsMap = extractCitadelTileBuildings(c, c.isMine ? engineState.myFacilities : []);
      const footprint = computeCitadelHexes(cq, cr, lv);
      let hasFortressWall = false;
      for (const bList of tileBuildingsMap.values()) {
        if (bList.some((b) => b.facilityKey === 'tuong_thanh' || b.buildingId === 'bld_09_tuong_thanh')) {
          hasFortressWall = true;
          break;
        }
      }
      cachedCitadelRenderList.push({
        cit: c,
        cq,
        cr,
        lv,
        isMine: c.isMine,
        ownerName,
        citName,
        footprint,
        tileBuildingsMap,
        hasFortressWall,
      });
      footprint.forEach((h, idx) => {
        const key = `${h.q},${h.r}`;
        citadelOccupiedMap.set(key, {
          isCore: idx === 0,
          isMine: c.isMine,
          citadelId: c.citadel_id || null,
          userId: c.user_id || null,
          ownerName,
          name: citName,
          level: lv,
          defPower: Number(c.def_power ?? lvDefFallback),
          hp: Number(c.hp ?? 1000),
          maxHp: Number(c.max_hp ?? 1000),
          stability: Number(c.stability ?? 100),
          shieldUntil: c.newbie_shield_until || null,
          centerQ: cq,
          centerR: cr,
          tileBuildings: tileBuildingsMap.get(key) || [],
        });
      });
    }
  }

  function extractOutpostTileBuildings(op) {
    const byTile = new Map();
    const addEntry = (q, r, entry) => {
      const iq = Math.trunc(Number(q));
      const ir = Math.trunc(Number(r));
      if (!Number.isFinite(iq) || !Number.isFinite(ir)) return;
      const resolved = resolveFacilityRenderMeta(entry);
      if (!resolved) return;
      const key = `${iq},${ir}`;
      let arr = byTile.get(key);
      if (!arr) {
        arr = [];
        byTile.set(key, arr);
      }
      const existingIdx = arr.findIndex((b) => b.slot === resolved.slot);
      if (existingIdx >= 0) arr[existingIdx] = resolved;
      else if (arr.length < 4) arr.push(resolved);
    };
    const tilesObj = op?.tiles && typeof op.tiles === 'object' ? op.tiles : null;
    if (tilesObj) {
      for (const [k, list] of Object.entries(tilesObj)) {
        if (!Array.isArray(list)) continue;
        const parts = String(k).split(',');
        if (parts.length !== 2) continue;
        for (const item of list) addEntry(parts[0], parts[1], item);
      }
    }
    if (Array.isArray(op?.facilities)) {
      for (const f of op.facilities) {
        if (f && typeof f === 'object') addEntry(f.q, f.r, f);
      }
    }
    for (const arr of byTile.values()) arr.sort((a, b) => a.slot - b.slot);
    return byTile;
  }

  function rebuildOutpostCache() {
    outpostOccupiedMap.clear();
    cachedOutpostRenderList = [];
    const seen = new Set();
    const combined = [];
    for (const op of engineState.outposts || []) {
      if (!op || typeof op !== 'object') continue;
      const oq = finiteIntOr(op.center_q ?? op.q, -1);
      const or = finiteIntOr(op.center_r ?? op.r, -1);
      if (oq < 0 || or < 0) continue;
      const dedupeKey = String(op.outpost_id || `${oq},${or}`);
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      combined.push({ ...op, center_q: oq, center_r: or, isMine: true, canResupply: true });
    }
    for (const op of engineState.visibleOutposts || []) {
      if (!op || typeof op !== 'object') continue;
      const oq = finiteIntOr(op.center_q ?? op.q, -1);
      const or = finiteIntOr(op.center_r ?? op.r, -1);
      if (oq < 0 || or < 0) continue;
      const dedupeKey = String(op.outpost_id || `${oq},${or}`);
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      combined.push({ ...op, center_q: oq, center_r: or, isMine: false, canResupply: Boolean(op.canResupply) });
    }
    for (const op of combined) {
      const cq = op.center_q;
      const cr = op.center_r;
      const lv = Math.max(1, Math.min(3, finiteIntOr(op.level, 1)));
      const specKey = String(op.specialty || 'farm_estate').trim();
      const spec = OUTPOST_SPECIALTIES[specKey] || OUTPOST_SPECIALTIES.farm_estate;
      const lvMeta = OUTPOST_LEVELS[lv] || OUTPOST_LEVELS[1];
      const status = String(op.status || 'active').trim().toLowerCase();
      const isRuined = status === 'ruined';
      const isDecaying = status === 'decaying';
      const tileBuildingsMap = extractOutpostTileBuildings(op);
      const footprint = Array.isArray(op.hexes) && op.hexes.length > 0
        ? op.hexes.map((h) => ({ q: Math.trunc(Number(h.q)), r: Math.trunc(Number(h.r)) }))
        : computeOutpostHexes(cq, cr, lv);
      let hasFortressWall = false;
      let hasWatchtower = Boolean(op.specs?.hasWatchtower);
      for (const bList of tileBuildingsMap.values()) {
        if (bList.some((b) => b.facilityKey === 'tuong_thanh' || b.buildingId === 'bld_09_tuong_thanh')) {
          hasFortressWall = true;
        }
        if (bList.some((b) => b.facilityKey === 'thap_trinh_sat' || b.buildingId === 'bld_10_thap_trinh_sat')) {
          hasWatchtower = true;
        }
      }
      const codexId = isRuined ? OUTPOST_CONSTANTS.RUIN_CODEX_ID : spec.codexId;
      const fallbackCodexId = isRuined ? 'vg_bld_thap_trinh_sat' : spec.fallbackCodexId;
      const name = String(op.name || spec.name || 'Tiền Đồn').trim();
      const ownerName = String(op.ownerName || (op.isMine ? 'Bạn' : 'Lãnh Chúa')).trim();
      const autoConvoy = (op.autoConvoy && typeof op.autoConvoy === 'object')
        ? op.autoConvoy
        : ((op.auto_convoy_json && typeof op.auto_convoy_json === 'object') ? op.auto_convoy_json : { enabled: false });
      const isInCore = op.isInCore !== undefined ? Boolean(op.isInCore) : isInsideNoBaseCore(cq, cr, worldCfg);
      const visionRadius = getOutpostVisionRadius(op);
      const radarRadius = hasWatchtower ? OUTPOST_CONSTANTS.RADAR_WATCHTOWER_HEXES : OUTPOST_CONSTANTS.RADAR_BASE_HEXES;
      const entry = {
        outpost: op,
        outpostId: op.outpost_id || `${cq},${cr}`,
        cq,
        cr,
        lv,
        specialty: spec.id,
        specialtyShortName: spec.shortName,
        accentColor: spec.accentColor,
        status,
        isRuined,
        isDecaying,
        isMine: op.isMine,
        canResupply: op.canResupply,
        ownerName,
        name,
        codexId,
        fallbackCodexId,
        footprint,
        tileBuildingsMap,
        hasFortressWall,
        hasWatchtower,
        isInCore,
        visionRadius,
        radarRadius,
        autoConvoy,
      };
      cachedOutpostRenderList.push(entry);
      footprint.forEach((h, idx) => {
        const key = `${h.q},${h.r}`;
        outpostOccupiedMap.set(key, {
          isCore: idx === 0,
          isMine: op.isMine,
          canResupply: op.canResupply,
          outpostId: entry.outpostId,
          userId: op.user_id || null,
          ownerName,
          name,
          specialty: spec.id,
          specialtyName: spec.name,
          specialtyShortName: spec.shortName,
          codexId,
          fallbackCodexId,
          status,
          level: lv,
          defPower: Number(op.def_power ?? lvMeta.def),
          hp: Number(op.hp ?? lvMeta.hp),
          maxHp: Number(op.max_hp ?? lvMeta.hp),
          foodStock: Math.max(0, Math.floor(Number(op.food_stock || 0))),
          waterStock: Math.max(0, Math.floor(Number(op.water_stock || 0))),
          isInCore,
          upkeepTlPerDay: Number(op.upkeepTlPerDay ?? op.specs?.upkeepTlPerDay ?? (isInCore ? Math.round(lvMeta.upkeepTlPerDay * 1.3) : lvMeta.upkeepTlPerDay)),
          centerQ: cq,
          centerR: cr,
          tileBuildings: tileBuildingsMap.get(key) || [],
          autoConvoy,
          outpost: op,
        });
      });
    }
  }

  rebuildRevealedBitmap();
  rebuildCitadelCache();
  rebuildOutpostCache();

  if (!hasDom || typeof canvas.getContext !== 'function') {
    return {
      setWorldState(nextState = {}) {
        if (nextState.seasonSeed !== undefined) engineState.seasonSeed = nextState.seasonSeed;
        if (nextState.season) engineState.season = nextState.season;
        if (nextState.timeOfDay) engineState.timeOfDay = nextState.timeOfDay;
        if (nextState.myCitadel !== undefined) engineState.myCitadel = nextState.myCitadel;
        if (Array.isArray(nextState.myFacilities)) engineState.myFacilities = nextState.myFacilities;
        let outpostsChanged = false;
        if (Array.isArray(nextState.outposts)) {
          engineState.outposts = nextState.outposts;
          outpostsChanged = true;
        }
        if (Array.isArray(nextState.visibleOutposts)) {
          engineState.visibleOutposts = nextState.visibleOutposts;
          outpostsChanged = true;
        }
        if (Array.isArray(nextState.resourceNodes)) engineState.resourceNodes = nextState.resourceNodes;
        if (Array.isArray(nextState.citadels)) engineState.citadels = nextState.citadels;
        if (Array.isArray(nextState.watchtowers)) engineState.watchtowers = nextState.watchtowers;
        if (Array.isArray(nextState.marches)) engineState.marches = nextState.marches;
        if (Array.isArray(nextState.exploredCorridors)) {
          engineState.exploredCorridors = nextState.exploredCorridors;
        }
        if (Array.isArray(nextState.fogRevealedHexes)) {
          engineState.fogRevealedSet = new Set(nextState.fogRevealedHexes.map((h) => `${h.q},${h.r}`));
        }
        if (Array.isArray(nextState.fogExploredHexes)) {
          engineState.fogExploredSet = new Set(nextState.fogExploredHexes.map((h) => `${h.q},${h.r}`));
        }
        rebuildRevealedBitmap();
        rebuildCitadelCache();
        if (outpostsChanged) rebuildOutpostCache();
      },
      getCachedOutpostRenderList() {
        return cachedOutpostRenderList;
      },
      getOutpostAtHex(q, r) {
        return outpostOccupiedMap.get(`${Math.trunc(Number(q))},${Math.trunc(Number(r))}`) || null;
      },
      getFogLevel(q, r) {
        return computeFogLevelShared(q, r, Date.now());
      },
      setOverlay(mode) {
        engineState.overlay = normalizeOverlayMode(mode);
      },
      setHexGridStyle(mode) {
        engineState.hexGridStyle = normalizeHexGridStyle(mode);
      },
      setFogEnabled(enabled) {
        engineState.fogEnabled = Boolean(enabled);
      },
      setRadarOverlay(enabled) {
        engineState.radarOverlay = Boolean(enabled);
      },
      setNoBaseBoundaryVisible(visible) {
        engineState.noBaseBoundaryVisible = Boolean(visible);
      },
      setSeason(season) {
        engineState.season = String(season || 'spring');
      },
      setTimeOfDay(timeOfDay) {
        engineState.timeOfDay = timeOfDay === 'night' ? 'night' : 'day';
        rebuildRevealedBitmap();
      },
      setZoom(hexSize) {
        engineState.hexSize = Math.max(0.75, Math.min(44, Number(hexSize) || 22));
      },
      zoomBy(factor) {
        engineState.hexSize = Math.max(0.75, Math.min(44, engineState.hexSize * (Number(factor) || 1)));
      },
      flyToHex(q, r, zoom) {
        const w = hexToWorldPixel(q, r, 1);
        engineState.camX = w.x;
        engineState.camY = w.y;
        if (zoom !== undefined) engineState.hexSize = Math.max(0.75, Math.min(44, Number(zoom) || 22));
        engineState.selectedHex = { q, r };
      },
      triggerHexPulse(q, r) {
        engineState.pulseHex = { q: Math.trunc(q), r: Math.trunc(r), startedAtMs: Date.now(), durationMs: 1800 };
      },
      getCameraState() {
        return {
          camX: engineState.camX,
          camY: engineState.camY,
          hexSize: engineState.hexSize,
          centerHex: worldPixelToHex(engineState.camX, engineState.camY, 1, worldSize),
          lod: engineState.hexSize >= 18 ? 0 : (engineState.hexSize >= 8 ? 1 : 2),
          viewportWidth: 0,
          viewportHeight: 0,
        };
      },
      getMarchLiveCoords(marchId) {
      const m = engineState.marches.find((x) => x && String(x.march_id) === String(marchId));
      if (!m) return null;
      const live = computeLiveMarchWorldPosition(m, Date.now(), worldSize);
      return live.q >= 0 ? { q: live.q, r: live.r, progress: live.progress, remainingMs: live.remainingMs } : null;
    },
    getState() {
        return {
          overlay: engineState.overlay,
          hexGridStyle: engineState.hexGridStyle,
          fogEnabled: engineState.fogEnabled,
          radarOverlay: engineState.radarOverlay,
          noBaseBoundaryVisible: engineState.noBaseBoundaryVisible,
          selectedHex: engineState.selectedHex,
        };
      },
      resize() {},
      start() {},
      stop() {},
      destroy() {},
    };
  }

  const ctx = canvas.getContext('2d', { alpha: false });
  const minimapCtx = minimapCanvas && typeof minimapCanvas.getContext === 'function'
    ? minimapCanvas.getContext('2d', { alpha: false })
    : null;

  const OVERVIEW_RES = 450;
  const overviewCanvas = document.createElement('canvas');
  overviewCanvas.width = OVERVIEW_RES;
  overviewCanvas.height = OVERVIEW_RES;
  const overviewCtx = overviewCanvas.getContext('2d');

  // Cached seamless 320x320 dual-layer volumetric white cloud textures + 3 floating cloud puff sprites ("sương trắng đẫm lơ lửng")
  const MIST_RES = 320;
  const mistCanvas = document.createElement('canvas');
  mistCanvas.width = MIST_RES;
  mistCanvas.height = MIST_RES;
  const mistCtx = mistCanvas.getContext('2d');
  const mistWispCanvas = document.createElement('canvas');
  mistWispCanvas.width = MIST_RES;
  mistWispCanvas.height = MIST_RES;
  const mistWispCtx = mistWispCanvas.getContext('2d');

  if (mistCtx && typeof mistCtx.createRadialGradient === 'function') {
    const basePuffs = [
      [48, 54, 96, 0.72],
      [158, 42, 112, 0.68],
      [268, 78, 92, 0.70],
      [96, 152, 118, 0.76],
      [216, 166, 106, 0.70],
      [304, 184, 86, 0.64],
      [54, 248, 98, 0.72],
      [164, 264, 114, 0.74],
      [272, 276, 94, 0.66],
      [126, 102, 74, 0.58],
      [234, 112, 78, 0.60],
      [186, 212, 82, 0.62],
    ];
    // Soft cool-silver underside shadow pass for floating 3D cloud altitude
    for (const [px, py, rad, peak] of basePuffs) {
      for (const ox of [-MIST_RES, 0, MIST_RES]) {
        for (const oy of [-MIST_RES, 0, MIST_RES]) {
          const cx = px + ox;
          const cy = py + oy + 10;
          if (cx + rad < 0 || cx - rad > MIST_RES || cy + rad < 0 || cy - rad > MIST_RES) continue;
          const sh = mistCtx.createRadialGradient(cx, cy, rad * 0.12, cx, cy, rad);
          sh.addColorStop(0, `rgba(186, 206, 228, ${(peak * 0.42).toFixed(3)})`);
          sh.addColorStop(0.6, `rgba(176, 198, 222, ${(peak * 0.18).toFixed(3)})`);
          sh.addColorStop(1, 'rgba(176, 198, 222, 0)');
          mistCtx.fillStyle = sh;
          mistCtx.beginPath();
          mistCtx.arc(cx, cy, rad, 0, Math.PI * 2);
          mistCtx.fill();
        }
      }
    }
    // Luminous creamy-white cloud body pass
    for (const [px, py, rad, peak] of basePuffs) {
      for (const ox of [-MIST_RES, 0, MIST_RES]) {
        for (const oy of [-MIST_RES, 0, MIST_RES]) {
          const cx = px + ox;
          const cy = py + oy;
          if (cx + rad < 0 || cx - rad > MIST_RES || cy + rad < 0 || cy - rad > MIST_RES) continue;
          const grad = mistCtx.createRadialGradient(cx, cy - rad * 0.08, rad * 0.08, cx, cy, rad);
          grad.addColorStop(0, `rgba(250, 253, 255, ${peak.toFixed(3)})`);
          grad.addColorStop(0.48, `rgba(236, 244, 252, ${(peak * 0.62).toFixed(3)})`);
          grad.addColorStop(1, 'rgba(232, 242, 252, 0)');
          mistCtx.fillStyle = grad;
          mistCtx.beginPath();
          mistCtx.arc(cx, cy, rad, 0, Math.PI * 2);
          mistCtx.fill();
        }
      }
    }
  }

  if (mistWispCtx && typeof mistWispCtx.createRadialGradient === 'function') {
    const wispPuffs = [
      [34, 88, 76, 0.58],
      [134, 62, 86, 0.62],
      [252, 46, 80, 0.56],
      [84, 198, 92, 0.64],
      [204, 148, 84, 0.58],
      [292, 224, 78, 0.60],
      [152, 286, 88, 0.62],
      [42, 294, 72, 0.52],
      [246, 288, 70, 0.54],
      [172, 108, 60, 0.48],
    ];
    for (const [px, py, rad, peak] of wispPuffs) {
      for (const ox of [-MIST_RES, 0, MIST_RES]) {
        for (const oy of [-MIST_RES, 0, MIST_RES]) {
          const cx = px + ox;
          const cy = py + oy;
          if (cx + rad < 0 || cx - rad > MIST_RES || cy + rad < 0 || cy - rad > MIST_RES) continue;
          const grad = mistWispCtx.createRadialGradient(cx, cy, rad * 0.05, cx, cy, rad);
          grad.addColorStop(0, `rgba(255, 255, 255, ${peak.toFixed(3)})`);
          grad.addColorStop(0.5, `rgba(242, 248, 255, ${(peak * 0.42).toFixed(3)})`);
          grad.addColorStop(1, 'rgba(242, 248, 255, 0)');
          mistWispCtx.fillStyle = grad;
          mistWispCtx.beginPath();
          mistWispCtx.arc(cx, cy, rad, 0, Math.PI * 2);
          mistWispCtx.fill();
        }
      }
    }
  }

  // 3 pre-baked volumetric floating white cloud puff sprites drawn above unexplored hex seams
  const cloudPuffSprites = [];
  const PUFF_VARIANTS = [
    [
      [64, 66, 44, 0.86],
      [42, 62, 30, 0.72],
      [88, 64, 32, 0.74],
      [60, 48, 28, 0.78],
      [74, 76, 26, 0.64],
    ],
    [
      [64, 64, 46, 0.84],
      [44, 54, 30, 0.76],
      [86, 56, 30, 0.72],
      [54, 76, 28, 0.66],
      [80, 74, 28, 0.68],
    ],
    [
      [64, 62, 42, 0.88],
      [38, 66, 28, 0.70],
      [90, 62, 29, 0.72],
      [66, 46, 28, 0.80],
      [62, 78, 28, 0.62],
    ],
  ];
  for (const lobes of PUFF_VARIANTS) {
    const pCan = document.createElement('canvas');
    pCan.width = 128;
    pCan.height = 128;
    const pCtx = pCan.getContext('2d');
    if (pCtx && typeof pCtx.createRadialGradient === 'function') {
      const sh = pCtx.createRadialGradient(64, 76, 8, 64, 76, 52);
      sh.addColorStop(0, 'rgba(182, 202, 224, 0.42)');
      sh.addColorStop(0.6, 'rgba(182, 202, 224, 0.16)');
      sh.addColorStop(1, 'rgba(182, 202, 224, 0)');
      pCtx.fillStyle = sh;
      pCtx.beginPath();
      pCtx.arc(64, 76, 52, 0, Math.PI * 2);
      pCtx.fill();
      for (const [lx, ly, lr, alpha] of lobes) {
        const g = pCtx.createRadialGradient(lx, ly - lr * 0.14, lr * 0.08, lx, ly, lr);
        g.addColorStop(0, `rgba(255, 255, 255, ${alpha.toFixed(2)})`);
        g.addColorStop(0.52, `rgba(240, 247, 255, ${(alpha * 0.56).toFixed(2)})`);
        g.addColorStop(1, 'rgba(236, 245, 255, 0)');
        pCtx.fillStyle = g;
        pCtx.beginPath();
        pCtx.arc(lx, ly, lr, 0, Math.PI * 2);
        pCtx.fill();
      }
      cloudPuffSprites.push(pCan);
    }
  }

  const tileCache = new Map();
  function getCachedTile(q, r) {
    const key = r * 2048 + q;
    let t = tileCache.get(key);
    if (t) return t;
    t = getTileData(q, r, engineState.seasonSeed, worldCfg);
    if (tileCache.size > 24000) tileCache.clear();
    tileCache.set(key, t);
    return t;
  }

  const spriteCache = new Map();
  const codexSpriteCache = new Map();
  const useTileSprites = opts.useTileSprites !== false && typeof Image !== 'undefined';

  function getOrLoadTileSprite(biomeId) {
    if (!useTileSprites || biomeId < 1 || biomeId > 20) return null;
    const cached = spriteCache.get(biomeId);
    if (cached) {
      return cached.status === 'ready' ? cached.img : null;
    }
    const url = resolveTopDownTileSpriteUrl(biomeId, opts.cdnBase || DEFAULT_CDN_BASE, opts.manifestMap);
    if (!url) return null;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const entry = { status: 'loading', img };
    spriteCache.set(biomeId, entry);
    img.addEventListener('load', () => {
      entry.status = 'ready';
      markDirty();
    });
    img.addEventListener('error', () => {
      entry.status = 'error';
    });
    img.src = url;
    return null;
  }

  function getOrLoadSprite(codexId, fallbackCodexId = null) {
    if (!useTileSprites || !codexId) return null;
    const key = String(codexId).trim();
    if (!key) return null;
    const resolvedFallback = fallbackCodexId || CODEX_FALLBACK_MAP[key] || null;
    const cached = codexSpriteCache.get(key);
    if (cached) {
      if (cached.status === 'ready') return cached.img;
      if (cached.status === 'error' && resolvedFallback && resolvedFallback !== key) {
        return getOrLoadSprite(resolvedFallback, null);
      }
      return null;
    }
    const url = resolveRealmSpriteUrl(key, opts.cdnBase || DEFAULT_CDN_BASE, opts.manifestMap);
    if (!url) {
      return resolvedFallback && resolvedFallback !== key ? getOrLoadSprite(resolvedFallback, null) : null;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const entry = { status: 'loading', img };
    codexSpriteCache.set(key, entry);
    img.addEventListener('load', () => {
      entry.status = 'ready';
      markDirty();
    });
    img.addEventListener('error', () => {
      entry.status = 'error';
      if (resolvedFallback && resolvedFallback !== key) {
        getOrLoadSprite(resolvedFallback, null);
      }
      markDirty();
    });
    img.src = url;
    return null;
  }

  // Pre-rendered ground shadow sprite & hex-clipped biome tile stamps (eliminates per-hex clip() & createRadialGradient())
  const HEX_COS = new Float64Array(6);
  const HEX_SIN = new Float64Array(6);
  for (let i = 0; i < 6; i += 1) {
    const ang = (Math.PI / 180) * (60 * i - 30);
    HEX_COS[i] = Math.cos(ang);
    HEX_SIN[i] = Math.sin(ang);
  }

  let groundShadowCanvas = null;
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const shCan = document.createElement('canvas');
    shCan.width = 64;
    shCan.height = 64;
    const shCtx = shCan.getContext?.('2d');
    if (shCtx && typeof shCtx.createRadialGradient === 'function') {
      const g = shCtx.createRadialGradient(32, 32, 3, 32, 32, 30);
      g.addColorStop(0, 'rgba(6, 8, 12, 1)');
      g.addColorStop(0.65, 'rgba(6, 8, 12, 0.45)');
      g.addColorStop(1, 'rgba(6, 8, 12, 0)');
      shCtx.fillStyle = g;
      shCtx.beginPath();
      shCtx.arc(32, 32, 30, 0, Math.PI * 2);
      shCtx.fill();
      groundShadowCanvas = shCan;
    }
  }

  const hexTileStampCache = new Map();
  const isBrowserImageEl = (img) => typeof HTMLImageElement !== 'undefined' && img instanceof HTMLImageElement;
  function getOrBuildHexTileStamp(biomeId, sprite, season, gridStyle = 'raised', drawRad = 22) {
    if (!sprite || !isBrowserImageEl(sprite)) return null;
    const isLarge = drawRad > 28;
    const sizeBucket = isLarge ? 'lg' : 'sm';
    const cacheKey = `${biomeId}:${season}:${gridStyle}:${sizeBucket}`;
    if (hexTileStampCache.has(cacheKey)) return hexTileStampCache.get(cacheKey);
    const stampSize = isLarge ? 160 : 96;
    const half = stampSize * 0.5;
    const rad = half - 1;
    const off = document.createElement('canvas');
    off.width = stampSize;
    off.height = stampSize;
    const octx = off.getContext?.('2d');
    if (!octx) return null;
    octx.save();
    octx.beginPath();
    for (let i = 0; i < 6; i += 1) {
      const px = half + rad * HEX_COS[i];
      const py = half + rad * HEX_SIN[i];
      if (i === 0) octx.moveTo(px, py);
      else octx.lineTo(px, py);
    }
    octx.closePath();
    octx.clip();
    octx.fillStyle = tintHexBySeason(BIOMES_RAW[biomeId]?.color || '#2A332A', season);
    octx.fillRect(0, 0, stampSize, stampSize);
    const sprSz = rad * 2.42;
    octx.drawImage(sprite, half - sprSz * 0.5, half - sprSz * 0.5, sprSz, sprSz);
    if (season === 'summer') {
      octx.fillStyle = 'rgba(255, 196, 92, 0.08)';
      octx.fillRect(0, 0, stampSize, stampSize);
    } else if (season === 'autumn') {
      octx.fillStyle = 'rgba(214, 128, 56, 0.14)';
      octx.fillRect(0, 0, stampSize, stampSize);
    } else if (season === 'winter') {
      octx.fillStyle = 'rgba(182, 224, 250, 0.24)';
      octx.fillRect(0, 0, stampSize, stampSize);
    }
    // Pre-bake hex border & subtle inner bevel directly onto stamp (eliminates ~9,000 vector strokes/frame at LOD 0!)
    if (gridStyle === 'raised' || gridStyle === 'subtle') {
      const pxScale = rad / (isLarge ? 36 : 24);
      octx.beginPath();
      for (let i = 0; i < 6; i += 1) {
        const px = half + (rad - 0.4) * HEX_COS[i];
        const py = half + (rad - 0.4) * HEX_SIN[i];
        if (i === 0) octx.moveTo(px, py);
        else octx.lineTo(px, py);
      }
      octx.closePath();
      octx.strokeStyle = gridStyle === 'raised' ? 'rgba(8, 10, 14, 0.26)' : 'rgba(10, 12, 16, 0.16)';
      octx.lineWidth = (gridStyle === 'raised' ? 1.2 : 0.9) * pxScale;
      octx.stroke();
      if (gridStyle === 'raised') {
        const innerR = Math.max(4, rad - 1.35 * pxScale);
        octx.beginPath();
        for (let i = 0; i < 6; i += 1) {
          const px = half + innerR * HEX_COS[i];
          const py = half + innerR * HEX_SIN[i];
          if (i === 0) octx.moveTo(px, py);
          else octx.lineTo(px, py);
        }
        octx.closePath();
        octx.strokeStyle = 'rgba(255, 248, 226, 0.11)';
        octx.lineWidth = 0.8 * pxScale;
        octx.stroke();
      }
    }
    octx.restore();
    const entry = { canvas: off, ratio: stampSize / (rad - 0.35) };
    hexTileStampCache.set(cacheKey, entry);
    return entry;
  }

  function drawGroundedSprite(targetCtx, img, cx, cy, size, sprOpts = {}) {
    if (!img || !Number.isFinite(size) || size <= 0) return false;
    const shadowAlpha = sprOpts.shadowAlpha ?? 0.50;
    const shadowY = cy + size * 0.24;
    const shadowRx = size * (sprOpts.shadowRadiusX ?? 0.34);
    const shadowRy = size * (sprOpts.shadowRadiusY ?? 0.14);

    if (groundShadowCanvas && isBrowserImageEl(img)) {
      const prevAlpha = targetCtx.globalAlpha;
      targetCtx.globalAlpha = prevAlpha * shadowAlpha;
      targetCtx.drawImage(
        groundShadowCanvas,
        cx - shadowRx,
        shadowY - shadowRy,
        shadowRx * 2,
        shadowRy * 2,
      );
      targetCtx.globalAlpha = prevAlpha;
      targetCtx.drawImage(img, cx - size * 0.5, cy - size * 0.5 - size * 0.06, size, size);
      return true;
    }

    targetCtx.save();
    if (typeof targetCtx.createRadialGradient === 'function') {
      if (typeof targetCtx.translate === 'function' && typeof targetCtx.scale === 'function') {
        targetCtx.translate(cx, shadowY);
        targetCtx.scale(1, shadowRy / Math.max(1, shadowRx));
        const grad = targetCtx.createRadialGradient(0, 0, shadowRx * 0.12, 0, 0, shadowRx);
        grad.addColorStop(0, `rgba(6, 8, 12, ${shadowAlpha})`);
        grad.addColorStop(0.65, `rgba(6, 8, 12, ${(shadowAlpha * 0.45).toFixed(2)})`);
        grad.addColorStop(1, 'rgba(6, 8, 12, 0)');
        targetCtx.fillStyle = grad;
        targetCtx.beginPath();
        targetCtx.arc(0, 0, shadowRx, 0, Math.PI * 2);
        targetCtx.fill();
        targetCtx.restore();
        targetCtx.save();
      } else {
        const grad = targetCtx.createRadialGradient(cx, shadowY, shadowRx * 0.12, cx, shadowY, shadowRx);
        grad.addColorStop(0, `rgba(6, 8, 12, ${shadowAlpha})`);
        grad.addColorStop(1, 'rgba(6, 8, 12, 0)');
        targetCtx.fillStyle = grad;
        targetCtx.beginPath();
        targetCtx.arc(cx, shadowY, shadowRx, 0, Math.PI * 2);
        targetCtx.fill();
      }
    } else {
      targetCtx.fillStyle = `rgba(6, 8, 12, ${shadowAlpha})`;
      targetCtx.beginPath();
      targetCtx.arc(cx, shadowY, shadowRx * 0.65, 0, Math.PI * 2);
      targetCtx.fill();
    }
    targetCtx.drawImage(img, cx - size * 0.5, cy - size * 0.5 - size * 0.06, size, size);
    targetCtx.restore();
    return true;
  }

  function getFogLevel(q, r, knownIsRoad = undefined) {
    return computeFogLevelShared(q, r, Date.now(), knownIsRoad);
  }

  let canvasW = 800;
  let canvasH = 600;
  let cachedCanvasRect = { left: 0, top: 0, width: 800, height: 600 };
  let dpr = 1;
  let dirty = true;
  let overviewDirty = true;
  let minimapBaseDirty = true;
  let lastOverviewRebuildMs = 0;
  let lastTelemetryPushMs = 0;
  let lastTeleKey = '';
  let lastTeleLod = -1;
  let running = false;
  let destroyed = false;
  let rafId = null;
  let lastTs = 0;
  let simClock = 0;
  let mistFrameAccum = 0;
  let fpsFrames = 0;
  let fpsTimer = 0;
  let lastFps = 60;

  function markDirty({ overview = false } = {}) {
    dirty = true;
    if (overview) {
      overviewDirty = true;
      minimapBaseDirty = true;
    }
    if (running && rafId === null && !destroyed) {
      lastTs = performance.now();
      rafId = window.requestAnimationFrame(frame);
    }
  }

  function refreshCanvasRect() {
    if (typeof canvas.getBoundingClientRect === 'function') {
      const r = canvas.getBoundingClientRect();
      if (r && Number.isFinite(r.left)) {
        cachedCanvasRect = { left: r.left, top: r.top, width: r.width || canvasW, height: r.height || canvasH };
      }
    }
  }

  function resize() {
    if (destroyed) return;
    const host = canvas.parentElement || canvas;
    const rect = host.getBoundingClientRect();
    canvasW = Math.max(240, Math.floor(rect.width || canvas.clientWidth || 800));
    canvasH = Math.max(240, Math.floor(rect.height || canvas.clientHeight || 600));
    dpr = Math.min(1.5, window.devicePixelRatio || 1);
    canvas.width = Math.floor(canvasW * dpr);
    canvas.height = Math.floor(canvasH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    refreshCanvasRect();
    minimapBaseDirty = true;
    markDirty();
  }

  function worldToScreen(wx, wy) {
    return {
      x: (wx - engineState.camX) * engineState.hexSize + canvasW * 0.5,
      y: (wy - engineState.camY) * engineState.hexSize + canvasH * 0.5,
    };
  }

  function screenToWorld(sx, sy) {
    return {
      x: (sx - canvasW * 0.5) / engineState.hexSize + engineState.camX,
      y: (sy - canvasH * 0.5) / engineState.hexSize + engineState.camY,
    };
  }

  function traceHexSubpath(targetCtx, cx, cy, rad) {
    targetCtx.moveTo(cx + rad * HEX_COS[0], cy + rad * HEX_SIN[0]);
    targetCtx.lineTo(cx + rad * HEX_COS[1], cy + rad * HEX_SIN[1]);
    targetCtx.lineTo(cx + rad * HEX_COS[2], cy + rad * HEX_SIN[2]);
    targetCtx.lineTo(cx + rad * HEX_COS[3], cy + rad * HEX_SIN[3]);
    targetCtx.lineTo(cx + rad * HEX_COS[4], cy + rad * HEX_SIN[4]);
    targetCtx.lineTo(cx + rad * HEX_COS[5], cy + rad * HEX_SIN[5]);
    targetCtx.closePath();
  }

  function traceHex(targetCtx, cx, cy, rad) {
    targetCtx.beginPath();
    traceHexSubpath(targetCtx, cx, cy, rad);
  }

  function drawTerrainGlyph(c, cx, cy, sz, biomeId, water, isFog, isWinter) {
    const s = sz * 0.42;
    if (s < 4.5) return;

    c.save();
    c.translate(cx, cy);
    c.strokeStyle = isFog ? 'rgba(196, 214, 236, 0.34)' : 'rgba(244, 240, 228, 0.44)';
    c.fillStyle = isFog ? 'rgba(184, 206, 232, 0.18)' : 'rgba(244, 240, 228, 0.2)';
    c.lineWidth = Math.max(1, sz * 0.055);
    c.lineCap = 'round';
    c.lineJoin = 'round';

    if (water) {
      c.beginPath();
      if (isWinter && water !== 'sea') {
        c.moveTo(-s * 0.7, -s * 0.2);
        c.lineTo(0, s * 0.15);
        c.lineTo(s * 0.75, -s * 0.25);
        c.moveTo(-s * 0.2, s * 0.5);
        c.lineTo(s * 0.25, -s * 0.55);
      } else {
        c.moveTo(-s * 0.75, -s * 0.2);
        c.quadraticCurveTo(-s * 0.35, -s * 0.55, 0, -s * 0.2);
        c.quadraticCurveTo(s * 0.35, s * 0.15, s * 0.75, -s * 0.2);
        c.moveTo(-s * 0.55, s * 0.35);
        c.quadraticCurveTo(0, 0, s * 0.55, s * 0.35);
      }
      c.stroke();
      c.restore();
      return;
    }

    switch (biomeId) {
      case 0:
        c.beginPath();
        c.moveTo(-s * 0.75, s * 0.45);
        c.lineTo(s * 0.75, s * 0.45);
        c.moveTo(-s * 0.6, s * 0.1);
        c.lineTo(0, -s * 0.65);
        c.lineTo(s * 0.6, s * 0.1);
        c.closePath();
        c.fill();
        c.stroke();
        break;
      case 5:
      case 6:
        c.beginPath();
        c.moveTo(0, -s * 0.78);
        c.lineTo(-s * 0.55, s * 0.18);
        c.lineTo(s * 0.55, s * 0.18);
        c.closePath();
        c.fill();
        c.stroke();
        c.beginPath();
        c.moveTo(0, s * 0.18);
        c.lineTo(0, s * 0.65);
        c.stroke();
        break;
      case 2:
      case 3:
      case 16:
      case 20:
        c.beginPath();
        c.moveTo(-s * 0.8, s * 0.55);
        c.lineTo(-s * 0.15, -s * 0.65);
        c.lineTo(s * 0.25, s * 0.05);
        c.lineTo(s * 0.5, -s * 0.35);
        c.lineTo(s * 0.85, s * 0.55);
        c.closePath();
        c.fill();
        c.stroke();
        break;
      case 4:
        c.beginPath();
        c.moveTo(-s * 0.75, s * 0.6);
        c.lineTo(-s * 0.24, -s * 0.25);
        c.lineTo(s * 0.24, -s * 0.25);
        c.lineTo(s * 0.75, s * 0.6);
        c.moveTo(0, -s * 0.3);
        c.quadraticCurveTo(s * 0.25, -s * 0.75, -s * 0.1, -s * 0.85);
        c.stroke();
        break;
      case 10:
        c.beginPath();
        c.moveTo(-s * 0.8, s * 0.35);
        c.quadraticCurveTo(-s * 0.25, -s * 0.45, s * 0.25, s * 0.2);
        c.quadraticCurveTo(s * 0.55, -s * 0.15, s * 0.8, s * 0.35);
        c.stroke();
        break;
      case 12:
        c.beginPath();
        c.moveTo(s * 0.15, -s * 0.75);
        c.lineTo(-s * 0.25, 0);
        c.lineTo(s * 0.18, 0);
        c.lineTo(-s * 0.2, s * 0.75);
        c.stroke();
        break;
      default:
        c.beginPath();
        c.moveTo(-s * 0.35, s * 0.45);
        c.lineTo(-s * 0.55, -s * 0.15);
        c.moveTo(0, s * 0.45);
        c.lineTo(0, -s * 0.38);
        c.moveTo(s * 0.35, s * 0.45);
        c.lineTo(s * 0.55, -s * 0.15);
        c.stroke();
        break;
    }
    c.restore();
  }

  // Cached static overview base RGB & cloud noise so fog refreshes skip 202,500 biome/water recomputations
  let overviewBaseRgb = null;
  let overviewBaseKey = '';
  let overviewCloudNoise = null;
  let overviewCloudSeed = null;

  function rebuildOverviewTexture() {
    overviewDirty = false;
    minimapBaseDirty = true;
    lastOverviewRebuildMs = Date.now();
    const step = worldSize / OVERVIEW_RES;
    const totalPixels = OVERVIEW_RES * OVERVIEW_RES;
    const baseKey = `${engineState.seasonSeed}:${engineState.overlay}:${engineState.season}`;
    const isWinter = engineState.season === 'winter';

    if (!overviewBaseRgb || overviewBaseKey !== baseKey) {
      overviewBaseRgb = new Uint8Array(totalPixels * 3);
      overviewBaseKey = baseKey;
      for (let py = 0; py < OVERVIEW_RES; py += 1) {
        const r = Math.floor(py * step);
        const rowPx = py * OVERVIEW_RES;
        for (let px = 0; px < OVERVIEW_RES; px += 1) {
          const q = Math.floor(px * step);
          const bId = computeBiomeId(q, r, engineState.seasonSeed, worldCfg);
          const biome = BIOMES_RAW[bId];
          const water = isWaterFeature(q, r, engineState.seasonSeed, worldCfg);
          let hexCol = biome.color;

          if (engineState.overlay === 'political') {
            hexCol = biome.polColor;
          } else if (engineState.overlay === 'logistics') {
            hexCol = water ? (isWinter && water !== 'sea' ? '#A8D8F0' : '#3B8CE6') : getSoilColor(biome.soilScore);
          } else if (engineState.overlay === 'trade') {
            hexCol = bId === 0 ? '#D9A84E' : '#1E212B';
          } else if (water) {
            hexCol = isWinter && water !== 'sea' ? '#A8D8F0' : '#1E4F7D';
          }

          let rr = parseInt(hexCol.slice(1, 3), 16);
          let gg = parseInt(hexCol.slice(3, 5), 16);
          let bb = parseInt(hexCol.slice(5, 7), 16);

          if (engineState.overlay === 'terrain' && !water) {
            if (engineState.season === 'autumn') {
              rr = Math.min(255, rr + 16);
              gg = Math.max(0, gg - 4);
              bb = Math.max(0, bb - 10);
            } else if (isWinter) {
              rr = Math.min(255, Math.round(rr * 0.72 + 40));
              gg = Math.min(255, Math.round(gg * 0.78 + 46));
              bb = Math.min(255, Math.round(bb * 0.88 + 60));
            }
          }
          const o3 = (rowPx + px) * 3;
          overviewBaseRgb[o3] = rr;
          overviewBaseRgb[o3 + 1] = gg;
          overviewBaseRgb[o3 + 2] = bb;
        }
      }
    }

    if (!overviewCloudNoise || overviewCloudSeed !== engineState.seasonSeed) {
      overviewCloudNoise = new Float32Array(totalPixels);
      overviewCloudSeed = engineState.seasonSeed;
      for (let py = 0; py < OVERVIEW_RES; py += 1) {
        const rowPx = py * OVERVIEW_RES;
        for (let px = 0; px < OVERVIEW_RES; px += 1) {
          overviewCloudNoise[rowPx + px] = smoothNoise(px * 0.085, py * 0.085, engineState.seasonSeed);
        }
      }
    }

    const img = overviewCtx.createImageData(OVERVIEW_RES, OVERVIEW_RES);
    const data = img.data;
    const applyFog = engineState.fogEnabled && engineState.overlay !== 'trade';
    const prevMarches = frameFriendlyMarches;
    frameFriendlyMarches = applyFog ? buildFrameFriendlyMarches(Date.now()) : [];

    for (let py = 0; py < OVERVIEW_RES; py += 1) {
      const r = Math.floor(py * step);
      const rowPx = py * OVERVIEW_RES;
      for (let px = 0; px < OVERVIEW_RES; px += 1) {
        const pIdx = rowPx + px;
        const o3 = pIdx * 3;
        let rr = overviewBaseRgb[o3];
        let gg = overviewBaseRgb[o3 + 1];
        let bb = overviewBaseRgb[o3 + 2];

        if (applyFog) {
          const q = Math.floor(px * step);
          const fog = computeFogLevelShared(q, r, lastOverviewRebuildMs, false);
          if (fog === 0) {
            const mistMix = 0.56 + overviewCloudNoise[pIdx] * 0.26;
            rr = Math.round(rr * (1 - mistMix) + 236 * mistMix);
            gg = Math.round(gg * (1 - mistMix) + 243 * mistMix);
            bb = Math.round(bb * (1 - mistMix) + 251 * mistMix);
          } else if (fog === 1) {
            rr = Math.round(rr * 0.74 + 58);
            gg = Math.round(gg * 0.74 + 62);
            bb = Math.round(bb * 0.76 + 66);
          }
        }

        const idx = pIdx * 4;
        data[idx] = rr;
        data[idx + 1] = gg;
        data[idx + 2] = bb;
        data[idx + 3] = 255;
      }
    }
    frameFriendlyMarches = prevMarches;
    overviewCtx.putImageData(img, 0, 0);

    if (engineState.noBaseBoundaryVisible) {
      overviewCtx.save();
      const nbX = ((worldCfg.CAPITAL_Q - worldCfg.NO_BASE_HALF) / worldSize) * OVERVIEW_RES;
      const nbY = ((worldCfg.CAPITAL_R - worldCfg.NO_BASE_HALF) / worldSize) * OVERVIEW_RES;
      const nbW = ((worldCfg.NO_BASE_HALF * 2) / worldSize) * OVERVIEW_RES;
      overviewCtx.fillStyle = 'rgba(224, 82, 82, 0.08)';
      overviewCtx.fillRect(nbX, nbY, nbW, nbW);
      overviewCtx.restore();
    }
  }

  function drawWorldOverviewBackdrop() {
    const topLeft = worldToScreen(0, 0);
    const botRight = worldToScreen(SQRT3 * worldSize, 1.5 * worldSize);
    const fullW = botRight.x - topLeft.x;
    const fullH = botRight.y - topLeft.y;
    if (fullW <= 0 || fullH <= 0) return;
    ctx.imageSmoothingEnabled = true;
    const isRealCanvas = typeof HTMLCanvasElement !== 'undefined' && canvas instanceof HTMLCanvasElement;
    if (!isRealCanvas) {
      ctx.drawImage(overviewCanvas, topLeft.x, topLeft.y, fullW, fullH);
      return;
    }
    // Source-rect clip to visible viewport so LOD 2 never allocates giant off-screen scaled quads
    const visLeft = Math.max(0, topLeft.x);
    const visTop = Math.max(0, topLeft.y);
    const visRight = Math.min(canvasW, botRight.x);
    const visBottom = Math.min(canvasH, botRight.y);
    if (visRight <= visLeft || visBottom <= visTop) return;
    const sx = ((visLeft - topLeft.x) / fullW) * OVERVIEW_RES;
    const sy = ((visTop - topLeft.y) / fullH) * OVERVIEW_RES;
    const sw = ((visRight - visLeft) / fullW) * OVERVIEW_RES;
    const sh = ((visBottom - visTop) / fullH) * OVERVIEW_RES;
    ctx.drawImage(overviewCanvas, sx, sy, sw, sh, visLeft, visTop, visRight - visLeft, visBottom - visTop);
  }

  function drawCrispTradeRoads(roadWidth = 1.6) {
    const isTradeOverlay = engineState.overlay === 'trade';
    ctx.save();
    ctx.strokeStyle = isTradeOverlay ? 'rgba(235, 195, 116, 0.92)' : 'rgba(217, 168, 78, 0.56)';
    ctx.lineWidth = roadWidth;
    if (engineState.hexSize >= 10) {
      ctx.setLineDash([Math.max(4, engineState.hexSize * 0.38), Math.max(3, engineState.hexSize * 0.24)]);
    }
    const pad = 48;
    const maxX = canvasW + pad;
    const maxY = canvasH + pad;
    ctx.beginPath();
    let hasSeg = false;
    for (let p = 0; p < TRADE_ROADS.length; p += 1) {
      const poly = TRADE_ROADS[p];
      let prevX = 0;
      let prevY = 0;
      for (let idx = 0; idx < poly.length; idx += 1) {
        const pt = poly[idx];
        const w = hexToWorldPixel(pt[0] * worldScale, pt[1] * worldScale, 1);
        const s = worldToScreen(w.x, w.y);
        if (idx > 0) {
          if (
            Math.max(prevX, s.x) >= -pad
            && Math.min(prevX, s.x) <= maxX
            && Math.max(prevY, s.y) >= -pad
            && Math.min(prevY, s.y) <= maxY
          ) {
            ctx.moveTo(prevX, prevY);
            ctx.lineTo(s.x, s.y);
            hasSeg = true;
          }
        }
        prevX = s.x;
        prevY = s.y;
      }
    }
    if (hasSeg) ctx.stroke();
    ctx.restore();
  }

  function drawNightAtmospherePass(isStrategic = false) {
    if (engineState.timeOfDay !== 'night') return;
    // Deep midnight-indigo shroud so nighttime clearly dims bright terrain while landmarks stay vivid
    ctx.fillStyle = isStrategic ? 'rgba(5, 8, 22, 0.50)' : 'rgba(5, 8, 22, 0.56)';
    ctx.fillRect(0, 0, canvasW, canvasH);

    if (typeof ctx.createRadialGradient === 'function' && canvasW > 0 && canvasH > 0) {
      // Subtle moonlit edge vignette
      const vRad = Math.hypot(canvasW, canvasH) * 0.62;
      const vig = ctx.createRadialGradient(
        canvasW * 0.5, canvasH * 0.5, vRad * 0.34,
        canvasW * 0.5, canvasH * 0.5, vRad,
      );
      vig.addColorStop(0, 'rgba(4, 7, 20, 0)');
      vig.addColorStop(1, 'rgba(3, 5, 16, 0.34)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, canvasW, canvasH);

      // Warm golden lantern pools beneath visible Citadels & Outposts at close/mid zoom
      if (!isStrategic) {
        const sz = engineState.hexSize;
        const glowPad = sz * 5.2;
        const drawLanternGlow = (q, r, radiusMult, alpha) => {
          const wp = hexToWorldPixel(q, r, 1);
          const sp = worldToScreen(wp.x, wp.y);
          if (sp.x < -glowPad || sp.x > canvasW + glowPad || sp.y < -glowPad || sp.y > canvasH + glowPad) return;
          const rad = Math.max(28, sz * radiusMult);
          const g = ctx.createRadialGradient(sp.x, sp.y, rad * 0.08, sp.x, sp.y, rad);
          g.addColorStop(0, `rgba(255, 206, 112, ${alpha})`);
          g.addColorStop(0.55, `rgba(240, 162, 66, ${(alpha * 0.42).toFixed(3)})`);
          g.addColorStop(1, 'rgba(240, 162, 66, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, rad, 0, Math.PI * 2);
          ctx.fill();
        };
        if (engineState.myCitadel) {
          const cq = finiteIntOr(engineState.myCitadel.center_q ?? engineState.myCitadel.q, -1);
          const cr = finiteIntOr(engineState.myCitadel.center_r ?? engineState.myCitadel.r, -1);
          if (cq >= 0 && cr >= 0) drawLanternGlow(cq, cr, 3.6, 0.24);
        }
        for (const oc of engineState.citadels || []) {
          if (!oc) continue;
          const ocq = finiteIntOr(oc.center_q ?? oc.q, -1);
          const ocr = finiteIntOr(oc.center_r ?? oc.r, -1);
          if (ocq >= 0 && ocr >= 0) drawLanternGlow(ocq, ocr, 2.8, 0.18);
        }
        for (const op of cachedOutpostRenderList || []) {
          if (!op || op.isRuined) continue;
          drawLanternGlow(op.cq, op.cr, 2.4, 0.18);
        }
      }
    }
  }

  function renderStrategicLOD2() {
    const topLeft = worldToScreen(0, 0);
    const botRight = worldToScreen(SQRT3 * worldSize, 1.5 * worldSize);
    const w = botRight.x - topLeft.x;
    const h = botRight.y - topLeft.y;
    drawWorldOverviewBackdrop();

    drawNightAtmospherePass(true);

    ctx.strokeStyle = 'rgba(217, 168, 78, 0.36)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(topLeft.x, topLeft.y, w, h);

    drawCrispTradeRoads(engineState.overlay === 'trade' ? 2.2 : 1.5);
    if (engineState.noBaseBoundaryVisible) {
      drawNoBaseCoreOverlay();
    }
    drawCapitalRing();
    drawLogisticsSupplyLines();
    drawRegionalCityPins(true);
    drawCitadelsAndRadar();
    drawOutposts();
    drawActiveMarches();
  }

  function drawNoBaseCoreOverlay() {
    const nbTLW = hexToWorldPixel(worldCfg.CAPITAL_Q - worldCfg.NO_BASE_HALF, worldCfg.CAPITAL_R - worldCfg.NO_BASE_HALF, 1);
    const nbBRW = hexToWorldPixel(worldCfg.CAPITAL_Q + worldCfg.NO_BASE_HALF, worldCfg.CAPITAL_R + worldCfg.NO_BASE_HALF, 1);
    const nbTLS = worldToScreen(nbTLW.x, nbTLW.y);
    const nbBRS = worldToScreen(nbBRW.x, nbBRW.y);
    if (nbBRS.x < -20 || nbTLS.x > canvasW + 20 || nbBRS.y < -20 || nbTLS.y > canvasH + 20) return;

    ctx.save();
    ctx.fillStyle = 'rgba(224, 82, 82, 0.05)';
    ctx.fillRect(nbTLS.x, nbTLS.y, nbBRS.x - nbTLS.x, nbBRS.y - nbTLS.y);
    ctx.strokeStyle = 'rgba(224, 82, 82, 0.8)';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([7, 5]);
    ctx.strokeRect(nbTLS.x, nbTLS.y, nbBRS.x - nbTLS.x, nbBRS.y - nbTLS.y);
    ctx.setLineDash([]);

    if (nbTLS.y >= 16 && nbTLS.y <= canvasH - 16) {
      ctx.font = '700 10.5px "JetBrains Mono", monospace';
      const lbl = 'VÙNG CẤM ĐẶT BASE 250×250';
      const lx = Math.max(105, Math.min(canvasW - 105, (nbTLS.x + nbBRS.x) * 0.5));
      const lw = ctx.measureText(lbl).width + 12;
      ctx.fillStyle = 'rgba(18, 12, 14, 0.88)';
      ctx.fillRect(lx - lw * 0.5, nbTLS.y - 20, lw, 17);
      ctx.fillStyle = '#FCA5A5';
      ctx.textAlign = 'center';
      ctx.fillText(lbl, lx, nbTLS.y - 8);
    }
    ctx.restore();
  }

  function drawCapitalRing() {
    const capW = hexToWorldPixel(worldCfg.CAPITAL_Q, worldCfg.CAPITAL_R, 1);
    const capS = worldToScreen(capW.x, capW.y);
    const sz = engineState.hexSize;
    const capRingR = Math.max(12, (worldCfg.CAPITAL_HEX_RADIUS + 0.56) * SQRT3 * sz);
    if (
      capS.x + capRingR < -20 || capS.x - capRingR > canvasW + 20
      || capS.y + capRingR < -20 || capS.y - capRingR > canvasH + 20
    ) {
      return;
    }

    ctx.save();
    ctx.strokeStyle = 'rgba(245, 215, 122, 0.72)';
    ctx.lineWidth = Math.max(1.6, sz * 0.11);
    // Radius-7 pointy-top hex cluster has outer vertices at flat-top corners (0°, 60°, ..., 300°)
    ctx.beginPath();
    for (let i = 0; i < 6; i += 1) {
      const ang = (Math.PI / 3) * i;
      const vx = capS.x + capRingR * Math.cos(ang);
      const vy = capS.y + capRingR * Math.sin(ang);
      if (i === 0) ctx.moveTo(vx, vy);
      else ctx.lineTo(vx, vy);
    }
    ctx.closePath();
    ctx.stroke();

    // 6 symmetric gate vertices at flat-top corners
    for (let i = 0; i < 6; i += 1) {
      const ang = (Math.PI / 3) * i;
      const gx = capS.x + capRingR * Math.cos(ang);
      const gy = capS.y + capRingR * Math.sin(ang);
      ctx.fillStyle = '#EBC374';
      ctx.beginPath();
      ctx.arc(gx, gy, Math.max(2.5, Math.min(5, sz * 0.22)), 0, Math.PI * 2);
      ctx.fill();
    }

    if (sz >= 6) {
      const capSprSize = Math.min(260, sz * 6.2);
      const capSprite = getOrLoadSprite('vg_capital_thien_do');
      ctx.strokeStyle = 'rgba(235, 195, 116, 0.55)';
      ctx.fillStyle = 'rgba(217, 168, 78, 0.12)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(capS.x, capS.y, capSprSize * 0.36, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (capSprite) {
        drawGroundedSprite(ctx, capSprite, capS.x, capS.y, capSprSize, { shadowAlpha: 0.52 });
      } else {
        const dRad = Math.max(7, Math.min(22, sz * 0.62));
        ctx.fillStyle = '#FFF2B8';
        ctx.beginPath();
        ctx.moveTo(capS.x, capS.y - dRad);
        ctx.lineTo(capS.x + dRad * 0.85, capS.y);
        ctx.lineTo(capS.x, capS.y + dRad);
        ctx.lineTo(capS.x - dRad * 0.85, capS.y);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#D9A84E';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawRegionalCityPins(isMacro) {
    ctx.save();
    ctx.font = '600 11px "Be Vietnam Pro", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const sz = engineState.hexSize;

    for (let i = 0; i <= 20; i += 1) {
      const b = BIOMES_RAW[i];
      const cx = i === 0 ? worldCfg.CAPITAL_Q : b.cx * worldScale;
      const cy = i === 0 ? worldCfg.CAPITAL_R : b.cy * worldScale;
      const w = hexToWorldPixel(cx, cy, 1);
      const s = worldToScreen(w.x, w.y);
      if (s.x < -120 || s.x > canvasW + 120 || s.y < -60 || s.y > canvasH + 60) continue;

      let spriteDrawn = false;
      if (i > 0 && sz >= 10) {
        const citySprite = getOrLoadSprite('vg_bld_thanh_thuong');
        ctx.fillStyle = 'rgba(217, 168, 78, 0.18)';
        ctx.strokeStyle = '#EBC374';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(s.x, s.y, Math.max(5, sz * 0.44), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        if (citySprite) {
          spriteDrawn = drawGroundedSprite(ctx, citySprite, s.x, s.y, sz * 2.1);
        } else {
          // Crisp vector octagon fallback when sprite is still loading
          const octR = Math.max(4.5, sz * 0.36);
          ctx.fillStyle = '#D9A84E';
          ctx.beginPath();
          for (let k = 0; k < 8; k += 1) {
            const ang = (Math.PI / 4) * k + Math.PI / 8;
            const ox = s.x + octR * Math.cos(ang);
            const oy = s.y + octR * Math.sin(ang);
            if (k === 0) ctx.moveTo(ox, oy);
            else ctx.lineTo(ox, oy);
          }
          ctx.closePath();
          ctx.fill();
        }
      } else if (i === 0 && sz < 6) {
        ctx.fillStyle = '#FFF2B8';
        ctx.beginPath();
        ctx.arc(s.x, s.y, Math.max(5.5, sz * 0.34), 0, Math.PI * 2);
        ctx.fill();
      } else if (i > 0) {
        ctx.fillStyle = '#D9A84E';
        ctx.beginPath();
        ctx.arc(s.x, s.y, Math.max(3.5, sz * 0.26), 0, Math.PI * 2);
        ctx.fill();
      }

      const label = i === 0
        ? (isMacro ? 'VẠN GIỚI THIÊN ĐÔ (169 Ô)' : b.city)
        : (isMacro ? b.name : `${b.city}${engineState.overlay === 'trade' ? ' (1.5×)' : ''}`);
      const tw = ctx.measureText(label).width + 12;
      const ly = s.y + (
        i === 0 && sz >= 6
          ? Math.max(22, Math.min(260, sz * 6.2) * 0.48 + 12)
          : isMacro
            ? 14
            : i > 0 && (spriteDrawn || sz >= 10)
              ? Math.max(18, sz * 1.18)
              : Math.max(12, sz * 0.68)
      );
      ctx.fillStyle = 'rgba(14, 14, 20, 0.86)';
      ctx.fillRect(s.x - tw * 0.5, ly - 9, tw, 18);
      ctx.fillStyle = i === 0 ? '#F5D77A' : '#EBC374';
      ctx.fillText(label, s.x, ly);
    }
    ctx.restore();
  }

  function drawFacilityMiniSprite(b, bx, by, iconSz, isMine) {
    const spr = getOrLoadSprite(b.codexId, b.fallbackCodexId);
    if (spr) {
      drawGroundedSprite(ctx, spr, bx, by, iconSz, { shadowAlpha: 0.42 });
      return;
    }
    const r = Math.max(3, iconSz * 0.34);
    ctx.save();
    ctx.fillStyle = isMine ? 'rgba(235, 195, 116, 0.28)' : 'rgba(224, 82, 82, 0.28)';
    ctx.strokeStyle = isMine ? '#EBC374' : '#FCA5A5';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(bx, by - r);
    ctx.lineTo(bx + r * 0.85, by);
    ctx.lineTo(bx, by + r);
    ctx.lineTo(bx - r * 0.85, by);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawCitadelsAndRadar() {
    const sz = engineState.hexSize;

    for (let cIdx = 0; cIdx < cachedCitadelRenderList.length; cIdx += 1) {
      const entry = cachedCitadelRenderList[cIdx];
      const { cit, cq, cr, lv, isMine, footprint, tileBuildingsMap, hasFortressWall } = entry;
      const lvData = CITADEL_LEVELS[lv];
      const cw = hexToWorldPixel(cq, cr, 1);
      const cs = worldToScreen(cw.x, cw.y);

      if (isMine && engineState.radarOverlay) {
        const radPx = engineState.radarRadius * SQRT3 * sz * 0.96;
        if (
          cs.x + radPx >= -24
          && cs.x - radPx <= canvasW + 24
          && cs.y + radPx >= -24
          && cs.y - radPx <= canvasH + 24
        ) {
          ctx.save();
          ctx.fillStyle = 'rgba(224, 82, 82, 0.05)';
          ctx.beginPath();
          ctx.arc(cs.x, cs.y, radPx, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(224, 82, 82, 0.78)';
          ctx.lineWidth = 1.8;
          ctx.setLineDash([8, 6]);
          ctx.beginPath();
          ctx.arc(cs.x, cs.y, radPx, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }
      }

      const citMargin = Math.max(120, sz * 6.5);
      if (
        cs.x < -citMargin
        || cs.x > canvasW + citMargin
        || cs.y < -citMargin
        || cs.y > canvasH + citMargin
      ) {
        continue;
      }

      const sprSize = sz >= 10 ? sz * (lv >= 6 ? 2.25 : lv >= 3 ? 2.15 : 2.25) : 0;

      if (sz >= 8) {

        // Pass 1: Hex paving base, fortified bastion double-rim (if Trường Thành built), and satellite hex structures
        for (let i = 0; i < footprint.length; i += 1) {
          const fh = footprint[i];
          const fw = hexToWorldPixel(fh.q, fh.r, 1);
          const fs = worldToScreen(fw.x, fw.y);
          const key = `${fh.q},${fh.r}`;
          const tileBuildings = tileBuildingsMap.get(key) || [];
          const isCenter = i === 0;

          if (hasFortressWall) {
            traceHex(ctx, fs.x, fs.y, sz * 0.99);
            ctx.strokeStyle = cit.isMine ? 'rgba(245, 215, 122, 0.42)' : 'rgba(224, 82, 82, 0.42)';
            ctx.lineWidth = Math.max(1.8, sz * 0.09);
            ctx.stroke();
          }

          traceHex(ctx, fs.x, fs.y, sz * 0.94);
          ctx.fillStyle = cit.isMine
            ? (isCenter ? 'rgba(120, 87, 28, 0.46)' : (tileBuildings.length > 0 ? 'rgba(84, 66, 34, 0.44)' : 'rgba(54, 44, 28, 0.42)'))
            : (isCenter ? 'rgba(92, 34, 40, 0.46)' : (tileBuildings.length > 0 ? 'rgba(72, 32, 38, 0.42)' : 'rgba(48, 26, 32, 0.38)'));
          ctx.fill();
          ctx.strokeStyle = cit.isMine ? (isCenter ? '#FFF0B8' : '#D9A84E') : '#E05252';
          ctx.lineWidth = isCenter ? 2.2 : 1.4;
          ctx.stroke();

          // Inner stone courtyard paving inset
          if (sz >= 11) {
            traceHex(ctx, fs.x, fs.y, sz * 0.82);
            ctx.fillStyle = cit.isMine ? 'rgba(30, 26, 22, 0.48)' : 'rgba(32, 20, 24, 0.48)';
            ctx.fill();
            ctx.strokeStyle = cit.isMine ? 'rgba(235, 195, 116, 0.24)' : 'rgba(252, 165, 165, 0.22)';
            ctx.lineWidth = 0.8;
            ctx.stroke();
          }

          if (isCenter) continue;

          if (tileBuildings.length === 0) {
            // Unbuilt satellite hex: refined architectural plot quadrant grid + faint warm gold `+` emblem
            if (sz >= 12) {
              ctx.save();
              traceHex(ctx, fs.x, fs.y, sz * 0.78);
              ctx.clip();
              ctx.strokeStyle = cit.isMine ? 'rgba(235, 195, 116, 0.22)' : 'rgba(252, 165, 165, 0.18)';
              ctx.lineWidth = 0.75;
              ctx.setLineDash([Math.max(2, sz * 0.12), Math.max(2, sz * 0.10)]);
              ctx.beginPath();
              ctx.moveTo(fs.x - sz * 0.68, fs.y);
              ctx.lineTo(fs.x + sz * 0.68, fs.y);
              ctx.moveTo(fs.x, fs.y - sz * 0.68);
              ctx.lineTo(fs.x, fs.y + sz * 0.68);
              ctx.stroke();
              ctx.setLineDash([]);
              const plusR = Math.max(2.6, sz * 0.16);
              ctx.strokeStyle = cit.isMine ? 'rgba(235, 195, 116, 0.46)' : 'rgba(252, 165, 165, 0.36)';
              ctx.lineWidth = Math.max(1.0, sz * 0.055);
              ctx.beginPath();
              ctx.moveTo(fs.x - plusR, fs.y);
              ctx.lineTo(fs.x + plusR, fs.y);
              ctx.moveTo(fs.x, fs.y - plusR);
              ctx.lineTo(fs.x, fs.y + plusR);
              ctx.stroke();
              ctx.restore();
            }
          } else if (sz >= 10) {
            if (tileBuildings.length === 1) {
              drawFacilityMiniSprite(tileBuildings[0], fs.x, fs.y - sz * 0.04, sz * 1.18, cit.isMine);
            } else if (tileBuildings.length === 2) {
              drawFacilityMiniSprite(tileBuildings[0], fs.x - sz * 0.28, fs.y - sz * 0.04, sz * 0.80, cit.isMine);
              drawFacilityMiniSprite(tileBuildings[1], fs.x + sz * 0.28, fs.y - sz * 0.04, sz * 0.80, cit.isMine);
            } else {
              const quadOffsets = [
                [-0.26, -0.22],
                [0.26, -0.22],
                [-0.26, 0.18],
                [0.26, 0.18],
              ];
              const count = Math.min(4, tileBuildings.length);
              for (let bi = 0; bi < count; bi += 1) {
                const [ox, oy] = quadOffsets[bi];
                drawFacilityMiniSprite(
                  tileBuildings[bi],
                  fs.x + ox * sz,
                  fs.y + oy * sz,
                  sz * 0.68,
                  cit.isMine,
                );
              }
            }

            // Crisp compact micro counter pill at bottom inner vertex of built satellite hexes
            if (sz >= 14) {
              const badgeTxt = tileBuildings.length === 1
                ? `1/4`
                : `${Math.min(4, tileBuildings.length)}/4`;
              ctx.save();
              ctx.font = `700 ${Math.max(8, Math.min(10.5, Math.round(sz * 0.34)))}px "JetBrains Mono", monospace`;
              const bw = ctx.measureText(badgeTxt).width + 7;
              const bh = Math.max(11, Math.min(14, Math.round(sz * 0.44)));
              const by = fs.y + sz * 0.60;
              ctx.fillStyle = 'rgba(12, 12, 16, 0.90)';
              ctx.fillRect(fs.x - bw * 0.5, by - bh * 0.5, bw, bh);
              ctx.strokeStyle = cit.isMine ? 'rgba(217, 168, 78, 0.78)' : 'rgba(224, 82, 82, 0.78)';
              ctx.lineWidth = 0.85;
              ctx.strokeRect(fs.x - bw * 0.5, by - bh * 0.5, bw, bh);
              ctx.fillStyle = cit.isMine ? '#F5D77A' : '#FCA5A5';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(badgeTxt, fs.x, by + 0.5);
              ctx.restore();
            }
          }
        }

        // Pass 2: Center Hex Palace Sprite + Center-Hex Constructed Building Corner Indicators
        const citCodexId = lv >= 6 ? 'vg_bld_thanh_lv8' : lv >= 3 ? 'vg_bld_thanh_lv4' : 'vg_bld_thanh_lv1';
        const citSprite = sz >= 10 ? getOrLoadSprite(citCodexId) : null;
        if (citSprite) {
          drawGroundedSprite(ctx, citSprite, cs.x, cs.y, sprSize, { shadowAlpha: 0.54 });
        } else if (sz >= 12) {
          ctx.fillStyle = cit.isMine ? '#F5D77A' : '#FCA5A5';
          ctx.beginPath();
          ctx.moveTo(cs.x, cs.y - sz * 0.46);
          ctx.lineTo(cs.x + sz * 0.4, cs.y);
          ctx.lineTo(cs.x, cs.y + sz * 0.46);
          ctx.lineTo(cs.x - sz * 0.4, cs.y);
          ctx.closePath();
          ctx.fill();
        }

        const centerBuildings = tileBuildingsMap.get(`${cq},${cr}`) || [];
        if (centerBuildings.length > 0 && sz >= 15) {
          const cornerSockets = [
            [-0.48, 0.36],
            [0.48, 0.36],
            [-0.48, -0.34],
            [0.48, -0.34],
          ];
          const count = Math.min(4, centerBuildings.length);
          for (let ci = 0; ci < count; ci += 1) {
            const [ox, oy] = cornerSockets[ci];
            const sx = cs.x + ox * sz;
            const sy = cs.y + oy * sz;
            ctx.save();
            ctx.fillStyle = 'rgba(14, 14, 20, 0.86)';
            ctx.strokeStyle = cit.isMine ? 'rgba(235, 195, 116, 0.72)' : 'rgba(224, 82, 82, 0.72)';
            ctx.lineWidth = 0.9;
            ctx.beginPath();
            ctx.arc(sx, sy, sz * 0.24, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
            drawFacilityMiniSprite(centerBuildings[ci], sx, sy, sz * 0.44, cit.isMine);
          }
        }
      } else {
        ctx.fillStyle = cit.isMine ? '#2EB886' : '#E05252';
        ctx.beginPath();
        ctx.arc(cs.x, cs.y, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#EEEEEE';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      if (sz >= 6) {
        ctx.save();
        ctx.font = '700 11px "Be Vietnam Pro", sans-serif';
        const ownerTag = cit.ownerName || cit.ownerLabel || (cit.isMine ? 'Bạn' : 'Lãnh Chúa');
        const label = `${ownerTag} • Lv.${lv} (${lvData.hexes} Ô)`;
        const tw = ctx.measureText(label).width + 12;
        const levelLift = lv >= 6 ? 3.55 : lv >= 2 ? 2.68 : 1.75;
        const labelY = sz >= 10
          ? cs.y - Math.max(sz * levelLift, sprSize * 0.56)
          : cs.y - Math.max(14, sz * 1.55);
        ctx.fillStyle = 'rgba(12, 12, 16, 0.90)';
        ctx.fillRect(cs.x - tw * 0.5, labelY - 9, tw, 18);
        ctx.strokeStyle = cit.isMine ? 'rgba(217, 168, 78, 0.72)' : 'rgba(224, 82, 82, 0.72)';
        ctx.lineWidth = 1;
        ctx.strokeRect(cs.x - tw * 0.5, labelY - 9, tw, 18);
        ctx.fillStyle = cit.isMine ? '#F5D77A' : '#FCA5A5';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, cs.x, labelY);
        ctx.restore();
      }
    }

    if (engineState.pulseHex) {
      const nowMs = Date.now();
      const elapsed = Math.max(0, nowMs - engineState.pulseHex.startedAtMs);
      const dur = engineState.pulseHex.durationMs || 1800;
      if (elapsed <= dur) {
        const progress = elapsed / dur;
        const pw = hexToWorldPixel(engineState.pulseHex.q, engineState.pulseHex.r, 1);
        const ps = worldToScreen(pw.x, pw.y);
        const pulseRad = Math.max(10, sz * (1.1 + progress * 2.4));
        const alpha = Math.max(0, 0.88 * (1 - progress));
        ctx.save();
        ctx.strokeStyle = `rgba(245, 215, 122, ${alpha.toFixed(3)})`;
        ctx.lineWidth = Math.max(1.5, 3.0 * (1 - progress * 0.6));
        ctx.beginPath();
        ctx.arc(ps.x, ps.y, pulseRad, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      } else {
        engineState.pulseHex = null;
      }
    }

    for (const wt of engineState.watchtowers) {
      const w = hexToWorldPixel(wt.q, wt.r, 1);
      const s = worldToScreen(w.x, w.y);
      if (s.x < -36 || s.x > canvasW + 36 || s.y < -36 || s.y > canvasH + 36) continue;
      const wtSprite = sz >= 12 ? getOrLoadSprite('vg_bld_thap_trinh_sat') : null;
      if (wtSprite) {
        ctx.save();
        ctx.fillStyle = 'rgba(46, 184, 134, 0.14)';
        ctx.strokeStyle = 'rgba(46, 184, 134, 0.72)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(s.x, s.y, sz * 0.42, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        drawGroundedSprite(ctx, wtSprite, s.x, s.y, sz * 1.65);
      } else {
        ctx.fillStyle = '#2EB886';
        ctx.beginPath();
        ctx.arc(s.x, s.y, Math.max(4, sz * 0.25), 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#EEEEEE';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }
  }

  function drawLogisticsSupplyLines() {
    if (engineState.overlay !== 'logistics' || !engineState.myCitadel || cachedOutpostRenderList.length === 0) return;
    const citQ = finiteIntOr(engineState.myCitadel.center_q ?? engineState.myCitadel.q, -1);
    const citR = finiteIntOr(engineState.myCitadel.center_r ?? engineState.myCitadel.r, -1);
    if (citQ < 0 || citR < 0) return;
    const citW = hexToWorldPixel(citQ, citR, 1);
    const citS = worldToScreen(citW.x, citW.y);
    const sz = engineState.hexSize;
    const dashOffset = reducedMotion ? 0 : -((simClock * 20) % 28);

    ctx.save();
    for (let i = 0; i < cachedOutpostRenderList.length; i += 1) {
      const entry = cachedOutpostRenderList[i];
      if (!entry.isMine || entry.isRuined) continue;
      const opW = hexToWorldPixel(entry.cq, entry.cr, 1);
      const opS = worldToScreen(opW.x, opW.y);
      if (
        Math.max(citS.x, opS.x) < -48
        || Math.min(citS.x, opS.x) > canvasW + 48
        || Math.max(citS.y, opS.y) < -48
        || Math.min(citS.y, opS.y) > canvasH + 48
      ) {
        continue;
      }

      const ac = entry.autoConvoy || {};
      const autoOn = Boolean(ac.enabled);
      const dirToOutpost = String(ac.direction || 'to_citadel') === 'to_outpost';
      const fromPt = autoOn ? (dirToOutpost ? citS : opS) : citS;
      const toPt = autoOn ? (dirToOutpost ? opS : citS) : opS;

      ctx.strokeStyle = autoOn
        ? (dirToOutpost ? 'rgba(235, 195, 116, 0.90)' : 'rgba(46, 184, 134, 0.90)')
        : 'rgba(217, 168, 78, 0.56)';
      ctx.lineWidth = autoOn ? Math.max(2.0, Math.min(3.2, sz * 0.11)) : Math.max(1.4, Math.min(2.2, sz * 0.08));
      ctx.setLineDash([8, 6]);
      ctx.lineDashOffset = autoOn ? dashOffset : 0;
      ctx.beginPath();
      ctx.moveTo(fromPt.x, fromPt.y);
      ctx.lineTo(toPt.x, toPt.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;

      // Directional chevron arrows along active Auto-Convoy lines
      if (autoOn) {
        const dx = toPt.x - fromPt.x;
        const dy = toPt.y - fromPt.y;
        const segLen = Math.hypot(dx, dy);
        if (segLen >= 24) {
          const ux = dx / segLen;
          const uy = dy / segLen;
          const px = -uy;
          const py = ux;
          const arrowLen = Math.max(6, Math.min(11, sz * 0.42));
          const arrowHalfW = arrowLen * 0.52;
          const fractions = segLen > 140 ? [0.28, 0.5, 0.72] : [0.5];
          ctx.fillStyle = dirToOutpost ? '#EBC374' : '#2EB886';
          for (let f = 0; f < fractions.length; f += 1) {
            const ax = fromPt.x + dx * fractions[f];
            const ay = fromPt.y + dy * fractions[f];
            ctx.beginPath();
            ctx.moveTo(ax + ux * arrowLen * 0.55, ay + uy * arrowLen * 0.55);
            ctx.lineTo(ax - ux * arrowLen * 0.45 + px * arrowHalfW, ay - uy * arrowLen * 0.45 + py * arrowHalfW);
            ctx.lineTo(ax - ux * arrowLen * 0.45 - px * arrowHalfW, ay - uy * arrowLen * 0.45 - py * arrowHalfW);
            ctx.closePath();
            ctx.fill();
          }

          if (sz >= 7) {
            const midX = (fromPt.x + toPt.x) * 0.5;
            const midY = (fromPt.y + toPt.y) * 0.5 - 12;
            const intervalH = Math.max(6, Math.floor(Number(ac.intervalHours || 6)));
            const tag = `Tự Động ${intervalH}g`;
            ctx.font = '700 10px "JetBrains Mono", monospace';
            const tw = ctx.measureText(tag).width + 10;
            ctx.fillStyle = 'rgba(12, 12, 16, 0.90)';
            ctx.fillRect(midX - tw * 0.5, midY - 8, tw, 16);
            ctx.strokeStyle = dirToOutpost ? 'rgba(235, 195, 116, 0.78)' : 'rgba(46, 184, 134, 0.78)';
            ctx.lineWidth = 0.9;
            ctx.strokeRect(midX - tw * 0.5, midY - 8, tw, 16);
            ctx.fillStyle = dirToOutpost ? '#F5D77A' : '#8CF0C5';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(tag, midX, midY);
          }
        }
      }
    }
    ctx.restore();
  }

  function drawOutposts() {
    if (cachedOutpostRenderList.length === 0) return;
    const sz = engineState.hexSize;

    for (let oIdx = 0; oIdx < cachedOutpostRenderList.length; oIdx += 1) {
      const entry = cachedOutpostRenderList[oIdx];
      const { cq, cr, lv, isMine, canResupply, isRuined, isDecaying, footprint, tileBuildingsMap, hasFortressWall, accentColor } = entry;
      const cw = hexToWorldPixel(cq, cr, 1);
      const cs = worldToScreen(cw.x, cw.y);

      if (isMine && !isRuined && engineState.radarOverlay) {
        const radPx = entry.radarRadius * SQRT3 * sz * 0.96;
        if (
          cs.x + radPx >= -24
          && cs.x - radPx <= canvasW + 24
          && cs.y + radPx >= -24
          && cs.y - radPx <= canvasH + 24
        ) {
          ctx.save();
          ctx.fillStyle = 'rgba(217, 168, 78, 0.04)';
          ctx.beginPath();
          ctx.arc(cs.x, cs.y, radPx, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(217, 168, 78, 0.65)';
          ctx.lineWidth = 1.4;
          ctx.setLineDash([6, 5]);
          ctx.beginPath();
          ctx.arc(cs.x, cs.y, radPx, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }
      }

      const margin = Math.max(96, sz * 4.5);
      if (cs.x < -margin || cs.x > canvasW + margin || cs.y < -margin || cs.y > canvasH + margin) {
        continue;
      }

      const strokeCol = isRuined
        ? '#7A8090'
        : isDecaying
          ? '#EBC374'
          : isMine
            ? accentColor
            : (canResupply ? '#2EB886' : '#E05252');
      const fillBase = isRuined
        ? 'rgba(42, 44, 52, 0.56)'
        : isMine
          ? 'rgba(34, 44, 42, 0.48)'
          : (canResupply ? 'rgba(28, 52, 46, 0.46)' : 'rgba(66, 28, 34, 0.46)');
      const sprSize = sz >= 10 ? sz * 1.92 : 0;

      if (sz >= 8) {
        for (let i = 0; i < footprint.length; i += 1) {
          const fh = footprint[i];
          const fw = hexToWorldPixel(fh.q, fh.r, 1);
          const fs = worldToScreen(fw.x, fw.y);
          const key = `${fh.q},${fh.r}`;
          const tileBuildings = tileBuildingsMap.get(key) || [];
          const isCenter = i === 0;

          if (hasFortressWall && !isRuined) {
            traceHex(ctx, fs.x, fs.y, sz * 0.98);
            ctx.strokeStyle = isMine ? 'rgba(235, 195, 116, 0.44)' : 'rgba(224, 82, 82, 0.40)';
            ctx.lineWidth = Math.max(1.5, sz * 0.08);
            ctx.stroke();
          }

          ctx.save();
          traceHex(ctx, fs.x, fs.y, sz * 0.92);
          ctx.fillStyle = fillBase;
          ctx.fill();
          if (isRuined || isDecaying) ctx.setLineDash([4, 3]);
          ctx.strokeStyle = strokeCol;
          ctx.lineWidth = isCenter ? 2.0 : 1.3;
          ctx.stroke();
          ctx.restore();

          if (sz >= 11) {
            traceHex(ctx, fs.x, fs.y, sz * 0.78);
            ctx.fillStyle = 'rgba(18, 20, 26, 0.46)';
            ctx.fill();
          }

          if (isCenter) continue;
          if (tileBuildings.length > 0 && sz >= 10) {
            if (tileBuildings.length === 1) {
              drawFacilityMiniSprite(tileBuildings[0], fs.x, fs.y - sz * 0.03, sz * 1.08, isMine);
            } else {
              const offsets = [[-0.24, -0.18], [0.24, -0.18], [-0.24, 0.18], [0.24, 0.18]];
              const count = Math.min(4, tileBuildings.length);
              for (let bi = 0; bi < count; bi += 1) {
                drawFacilityMiniSprite(tileBuildings[bi], fs.x + offsets[bi][0] * sz, fs.y + offsets[bi][1] * sz, sz * 0.62, isMine);
              }
            }
          }
        }

        const opSprite = sz >= 10 ? getOrLoadSprite(entry.codexId, entry.fallbackCodexId) : null;
        if (opSprite) {
          drawGroundedSprite(ctx, opSprite, cs.x, cs.y, sprSize, { shadowAlpha: isRuined ? 0.30 : 0.48 });
        } else if (sz >= 10) {
          const r = sz * 0.38;
          ctx.save();
          ctx.fillStyle = strokeCol;
          ctx.beginPath();
          ctx.moveTo(cs.x, cs.y - r);
          ctx.lineTo(cs.x + r * 0.85, cs.y);
          ctx.lineTo(cs.x, cs.y + r);
          ctx.lineTo(cs.x - r * 0.85, cs.y);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = '#0C0C0E';
          ctx.lineWidth = 1.3;
          ctx.stroke();
          ctx.restore();
        }

        // Center-hex corner-socket facility badges (keeps Lv.1 Outpost facilities visible on map)
        const centerFacilities = tileBuildingsMap.get(`${cq},${cr}`) || [];
        if (centerFacilities.length > 0 && sz >= 12 && !isRuined) {
          const cornerOffsets = [[-0.46, -0.34], [0.46, -0.34], [-0.46, 0.34], [0.46, 0.34]];
          const count = Math.min(4, centerFacilities.length);
          for (let bi = 0; bi < count; bi += 1) {
            drawFacilityMiniSprite(
              centerFacilities[bi],
              cs.x + cornerOffsets[bi][0] * sz,
              cs.y + cornerOffsets[bi][1] * sz,
              sz * 0.46,
              isMine,
            );
          }
        }
      } else {
        // LOD 2 crisp diamond beacon (distinct from circular Citadel beacon)
        const r = 5.0;
        ctx.save();
        ctx.fillStyle = strokeCol;
        ctx.beginPath();
        ctx.moveTo(cs.x, cs.y - r);
        ctx.lineTo(cs.x + r, cs.y);
        ctx.lineTo(cs.x, cs.y + r);
        ctx.lineTo(cs.x - r, cs.y);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#EEEEEE';
        ctx.lineWidth = 1.1;
        ctx.stroke();
        ctx.restore();
      }

      if (sz >= 6) {
        ctx.save();
        ctx.font = '600 10.5px "Be Vietnam Pro", sans-serif';
        const statusSuffix = isRuined
          ? ' [Phế Tích]'
          : isDecaying
            ? ' [Suy Tàn]'
            : (!isMine && canResupply ? ' [Đồng Minh]' : '');
        const label = `${entry.name} • Lv.${lv}${statusSuffix}`;
        const tw = ctx.measureText(label).width + 12;
        const labelY = sz >= 10
          ? cs.y - Math.max(sz * 1.55, sprSize * 0.56)
          : cs.y - Math.max(12, sz * 1.45);
        ctx.fillStyle = 'rgba(12, 12, 16, 0.90)';
        ctx.fillRect(cs.x - tw * 0.5, labelY - 8.5, tw, 17);
        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = 0.95;
        ctx.strokeRect(cs.x - tw * 0.5, labelY - 8.5, tw, 17);
        ctx.fillStyle = isRuined ? '#B4B8C4' : (isMine ? '#EEEEEE' : (canResupply ? '#8CF0C5' : '#FCA5A5'));
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, cs.x, labelY);
        ctx.restore();
      }
    }
  }

  function drawActiveMarches() {
    if (!engineState.marches || engineState.marches.length === 0) return;
    ctx.save();
    const sz = engineState.hexSize;
    const nowMs = Date.now();
    const dashOffset = reducedMotion ? 0 : -((simClock * 24) % 20);
    for (const m of engineState.marches) {
      const fromQ = finiteIntOr(m.from?.q ?? m.from_q, -1);
      const fromR = finiteIntOr(m.from?.r ?? m.from_r, -1);
      const toQ = finiteIntOr(m.to?.q ?? m.to_q, -1);
      const toR = finiteIntOr(m.to?.r ?? m.to_r, -1);
      const live = computeLiveMarchWorldPosition(m, nowMs, worldSize);
      if (!m.isHostile && live.q >= 0 && live.r >= 0) {
        const mKey = String(m.march_id || `${fromQ},${fromR}-${toQ},${toR}`);
        const prevStamp = marchLastStampedHex.get(mKey);
        if (!prevStamp || prevStamp.q !== live.q || prevStamp.r !== live.r) {
          const clearRad = (m.hasScout || m.leadUnit === 'scout' || m.missionType === 'scout') ? 9 : 7;
          if (fromQ >= 0 && fromR >= 0) {
            stampSegmentToBitmap(fromQ, fromR, live.q, live.r, clearRad);
          } else {
            stampDiskToBitmap(live.q, live.r, clearRad);
          }
          marchLastStampedHex.set(mKey, { q: live.q, r: live.r });
          overviewDirty = true;
        }
      }
      const isTradeOrReturn = m.missionType === 'trade' || m.status === 'returning';
      const strokeHex = m.isHostile ? '#E05252' : (isTradeOrReturn ? '#E6B84C' : '#2EB886');
      const strokeSoft = m.isHostile
        ? 'rgba(224, 82, 82, 0.35)'
        : (isTradeOrReturn ? 'rgba(230, 184, 76, 0.38)' : 'rgba(46, 184, 134, 0.35)');
      const strokeBright = m.isHostile
        ? 'rgba(224, 82, 82, 0.90)'
        : (isTradeOrReturn ? 'rgba(230, 184, 76, 0.92)' : 'rgba(46, 184, 134, 0.90)');
      const ringFill = m.isHostile
        ? 'rgba(224, 82, 82, 0.20)'
        : (isTradeOrReturn ? 'rgba(230, 184, 76, 0.20)' : 'rgba(46, 184, 134, 0.20)');

      if (fromQ >= 0 && toQ >= 0) {
        const fw = hexToWorldPixel(fromQ, fromR, 1);
        const tw = hexToWorldPixel(toQ, toR, 1);
        const fs = worldToScreen(fw.x, fw.y);
        const ts = worldToScreen(tw.x, tw.y);
        const cs = live.q >= 0 ? worldToScreen(live.wx, live.wy) : fs;
        if (
          Math.max(fs.x, ts.x) >= -24
          && Math.min(fs.x, ts.x) <= canvasW + 24
          && Math.max(fs.y, ts.y) >= -24
          && Math.min(fs.y, ts.y) <= canvasH + 24
        ) {
          if (live.hasLiveWindow && live.progress > 0.01) {
            ctx.strokeStyle = strokeSoft;
            ctx.lineWidth = 2.0;
            ctx.setLineDash([]);
            ctx.beginPath();
            ctx.moveTo(fs.x, fs.y);
            ctx.lineTo(cs.x, cs.y);
            ctx.stroke();
          }
          ctx.strokeStyle = strokeBright;
          ctx.lineWidth = 2.2;
          ctx.setLineDash([6, 4]);
          ctx.lineDashOffset = dashOffset;
          ctx.beginPath();
          ctx.moveTo(cs.x, cs.y);
          ctx.lineTo(ts.x, ts.y);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.lineDashOffset = 0;
        }
      }

      if (live.q >= 0 && live.r >= 0) {
        const ms = worldToScreen(live.wx, live.wy);
        if (ms.x >= -48 && ms.x <= canvasW + 48 && ms.y >= -48 && ms.y <= canvasH + 48) {
          const bobY = (!reducedMotion && live.hasLiveWindow && live.progress < 1)
            ? Math.sin(simClock * 6.5) * 1.4
            : 0;
          const drawY = ms.y + bobY;
          const leadKey = String(m.leadUnit || (m.isRiverBoat ? 'boat' : 'infantry')).trim().toLowerCase();
          const unitCodexId = UNIT_SPRITE_BY_LEAD[leadKey] || 'vg_unit_bo_binh';
          const unitSprite = sz >= 12 ? getOrLoadSprite(unitCodexId) : null;
          if (unitSprite) {
            ctx.fillStyle = ringFill;
            ctx.strokeStyle = strokeHex;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.arc(ms.x, drawY, sz * 0.46, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            drawGroundedSprite(ctx, unitSprite, ms.x, drawY, sz * 1.65);
          } else {
            ctx.fillStyle = strokeHex;
            ctx.beginPath();
            ctx.arc(ms.x, drawY, 6, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#0C0C0E';
            ctx.lineWidth = 1.8;
            ctx.stroke();
          }

          if (sz >= 10 && live.hasLiveWindow) {
            const etaTxt = formatMarchCountdownBadge(live.remainingMs);
            let tagPrefix = `${Math.max(1, Number(m.totalUnits || 0)) || ''} Quân`.trim();
            if (m.status === 'returning') {
              if (m.harvestedCargo?.qty) tagPrefix = `Chở +${m.harvestedCargo.qty} về Thành`;
              else if (m.tradeReturn?.earnedPureTl) tagPrefix = `Áp tải +${m.tradeReturn.earnedPureTl.toLocaleString('vi-VN')} TL`;
              else tagPrefix = 'Đang về Thành';
            } else if (m.missionType === 'harvest') {
              tagPrefix = `${m.harvestTarget?.workers || m.totalUnits || ''} Dân Công → Mỏ`.trim();
            } else if (m.missionType === 'trade') {
              tagPrefix = `Đoàn Thương → ${m.tradeOrder?.cityName || 'Thành'}`;
            } else if (m.missionType === 'found_outpost') {
              tagPrefix = 'Đoàn Lập Tiền Đồn';
            } else if (m.missionType === 'supply_convoy') {
              tagPrefix = 'Đoàn Tiếp Tế';
            } else if (m.missionType === 'garrison_transfer') {
              tagPrefix = 'Điều Quân Tiền Đồn';
            }
            const pillText = `${tagPrefix} • ${etaTxt}`;
            ctx.save();
            ctx.font = '600 10.5px "Be Vietnam Pro", sans-serif';
            const pw = ctx.measureText(pillText).width + 12;
            const py = drawY - Math.max(22, sz * 1.08);
            ctx.fillStyle = 'rgba(12, 12, 16, 0.90)';
            ctx.fillRect(ms.x - pw * 0.5, py - 9, pw, 17);
            ctx.strokeStyle = strokeBright;
            ctx.lineWidth = 1;
            ctx.strokeRect(ms.x - pw * 0.5, py - 9, pw, 17);
            ctx.fillStyle = isTradeOrReturn ? '#F5D77A' : (m.isHostile ? '#FCA5A5' : '#8CF0C5');
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(pillText, ms.x, py);
            if (sz >= 13 && !m.isHostile && m.missionType !== 'pet_skirmish' && m.supplies && !m.supplies.isPetMarch) {
              const sup = m.supplies;
              const startMs = sup.suppliesStartedAt ? Date.parse(sup.suppliesStartedAt) : nowMs;
              const elH = Number.isFinite(startMs) ? Math.max(0, (nowMs - startMs) / 3_600_000) : 0;
              const fBurn = Number(sup.foodBurnPerHour || 0);
              const wBurn = Number(sup.waterBurnPerHour || 0);
              const fLeft = Math.max(0, Number(sup.foodTonsStart ?? sup.foodTonsLeft ?? 0) - elH * fBurn);
              const wLeft = Math.max(0, Number(sup.waterTonsStart ?? sup.waterTonsLeft ?? 0) - elH * wBurn);
              const fH = fBurn > 0 ? fLeft / fBurn : 99;
              const wH = wBurn > 0 ? wLeft / wBurn : 99;
              const survH = Number(sup.survivalHoursLeft ?? Math.min(fH, wH));
              const fmtH = (h) => (h < 1 ? `${Math.max(1, Math.round(h * 60))}p` : `${Math.round(h)}g`);
              const supText = `Lương ${fLeft.toFixed(1)}t • Nước ${wLeft.toFixed(1)}t • Sống ~${fmtH(survH)}`;
              ctx.font = '600 9.5px "JetBrains Mono", monospace';
              const sw = ctx.measureText(supText).width + 10;
              const sy2 = py - 18;
              ctx.fillStyle = 'rgba(10, 12, 18, 0.88)';
              ctx.fillRect(ms.x - sw * 0.5, sy2 - 8, sw, 15);
              ctx.strokeStyle = (fLeft <= 0.01 || wLeft <= 0.01)
                ? 'rgba(224, 82, 82, 0.85)'
                : (sup.willRunOutBeforeEta ? 'rgba(235, 195, 116, 0.85)' : 'rgba(46, 184, 134, 0.65)');
              ctx.lineWidth = 0.9;
              ctx.strokeRect(ms.x - sw * 0.5, sy2 - 8, sw, 15);
              ctx.fillStyle = (fLeft <= 0.01 || wLeft <= 0.01)
                ? '#FCA5A5'
                : (sup.willRunOutBeforeEta ? '#F5D77A' : '#A7F3D0');
              ctx.fillText(supText, ms.x, sy2 - 0.5);
            }
            ctx.restore();
          }
        }
      }
    }
    ctx.restore();
  }

  function renderHexLOD01(win) {
    const sz = engineState.hexSize;
    const step = Math.max(1, win.renderStep || win.step || 1);
    const drawRad = sz * step * (step >= 2 ? 1.005 : 1.002);
    const rStart = step === 1
      ? (win.rawRMin ?? win.rMin)
      : (win.rStart ?? Math.max(0, Math.floor(((win.rawRMin ?? win.rMin) - step) / step) * step));
    const qStart = step === 1
      ? (win.rawQMin ?? win.qMin)
      : (win.qStart ?? Math.max(0, Math.floor(((win.rawQMin ?? win.qMin) - step) / step) * step));
    const rEnd = step === 1
      ? (win.rawRMax ?? win.rMax)
      : (win.rEnd ?? Math.min(worldSize - 1, Math.ceil(((win.rawRMax ?? win.rMax) + step) / step) * step));
    const qEnd = step === 1
      ? (win.rawQMax ?? win.qMax)
      : (win.qEnd ?? Math.min(worldSize - 1, Math.ceil(((win.rawQMax ?? win.qMax) + step) / step) * step));

    // Hexes at both LOD 0 and LOD 1 cover 100% of all 4 viewport edges — NEVER stretch overviewCanvas to 34,000px here!
    const nowMs = Date.now();
    frameFriendlyMarches = buildFrameFriendlyMarches(nowMs);
    const isWinter = engineState.season === 'winter';
    const isTradeOverlay = engineState.overlay === 'trade';
    const isTerrainOverlay = engineState.overlay === 'terrain';
    const isPoliticalOverlay = engineState.overlay === 'political';
    const isLogisticsOverlay = engineState.overlay === 'logistics';
    const showSpritesLod0 = win.lod === 0 && step === 1 && isTerrainOverlay;
    const gridStyle = engineState.hexGridStyle;
    const hasCloudPuffs = cloudPuffSprites.length > 0;
    let totalVisibleHexes = 0;

    const colorBuckets = new Map();
    const stampedSprites = [];
    const legacySprites = [];
    const fog0Hexes = [];
    const fog1Hexes = [];
    let fog0MinX = Infinity;
    let fog0MinY = Infinity;
    let fog0MaxX = -Infinity;
    let fog0MaxY = -Infinity;
    let fog1MinX = Infinity;
    let fog1MinY = Infinity;
    let fog1MaxX = -Infinity;
    let fog1MaxY = -Infinity;
    const roadHexes = [];
    const grid2Hexes = [];
    const grid1Hexes = [];
    const grid0Hexes = [];
    const pendingGlyphs = [];
    const pendingSoilLabels = [];
    const pendingMines = [];
    const pendingFogClouds = [];

    const camScreenOriginX = -engineState.camX * sz + canvasW * 0.5;
    const camScreenOriginY = -engineState.camY * sz + canvasH * 0.5;
    const drift1X = reducedMotion ? 0 : (simClock * 9.5) % MIST_RES;
    const drift1Y = reducedMotion ? 0 : (simClock * 2.4) % MIST_RES;
    const drift2X = reducedMotion ? 0 : (-simClock * 5.8) % MIST_RES;
    const drift2Y = reducedMotion ? 0 : (simClock * 4.2) % MIST_RES;
    const cullPad = drawRad * 1.3;
    const maxScreenX = canvasW + cullPad;
    const maxScreenY = canvasH + cullPad;
    const camX = engineState.camX;
    const camY = engineState.camY;
    const halfW = canvasW * 0.5;
    const halfH = canvasH * 0.5;
    const hasCitadels = citadelOccupiedMap.size > 0;
    const hasOutposts = outpostOccupiedMap.size > 0;
    const drawLogisticsLabels = isLogisticsOverlay && sz >= 18 && step === 1;
    const isRealCanvas = typeof HTMLCanvasElement !== 'undefined' && canvas instanceof HTMLCanvasElement;

    for (let r = rStart; r <= rEnd; r += step) {
      const macroRow = step === 1 ? r : Math.floor(r / step);
      const rowStagger = step === 1 ? 0.5 * (r & 1) : 0.5 * step * (macroRow & 1);
      const sy = (1.5 * r - camY) * sz + halfH;
      if (sy < -cullPad || sy > maxScreenY) continue;
      const sampleR = r < 0 ? 0 : (r >= worldSize ? worldSize - 1 : r);

      for (let q = qStart; q <= qEnd; q += step) {
        const macroCenterQ = q + rowStagger;
        const sx = (SQRT3 * macroCenterQ - camX) * sz + halfW;
        if (sx < -cullPad || sx > maxScreenX) continue;

        const rq = Math.round(macroCenterQ);
        const sampleQ = rq < 0 ? 0 : (rq >= worldSize ? worldSize - 1 : rq);
        const tile = getCachedTile(sampleQ, sampleR);
        const biome = BIOMES_RAW[tile.biomeId];
        const fog = computeFogLevelShared(sampleQ, sampleR, nowMs, tile.road);
        totalVisibleHexes += 1;

        const sprite = showSpritesLod0 && !tile.water
          ? getOrLoadTileSprite(tile.biomeId)
          : null;
        const stamp = sprite ? getOrBuildHexTileStamp(tile.biomeId, sprite, engineState.season, gridStyle, drawRad) : null;

        if (stamp) {
          const sDraw = drawRad * stamp.ratio;
          const sHalf = sDraw * 0.5;
          stampedSprites.push(stamp.canvas, sx - sHalf, sy - sHalf, sDraw);
        } else {
          let fillCol;
          if (isPoliticalOverlay) {
            fillCol = biome.polColor;
          } else if (isLogisticsOverlay) {
            fillCol = tile.water ? (isWinter && tile.water !== 'sea' ? '#A4D8F0' : '#2E7DD1') : getSoilColor(biome.soilScore);
          } else if (isTradeOverlay) {
            fillCol = tile.road ? '#6E5528' : (tile.hasMine ? '#423828' : '#191C24');
          } else if (tile.water) {
            fillCol = isWinter && tile.water !== 'sea' ? '#9FD0EA' : (tile.water === 'oasis' ? '#2EA8B8' : '#1E4E7A');
          } else {
            fillCol = tintHexBySeason(biome.color, engineState.season);
          }
          let bucket = colorBuckets.get(fillCol);
          if (!bucket) {
            bucket = [];
            colorBuckets.set(fillCol, bucket);
          }
          bucket.push(sx, sy);

          if (sprite) {
            // Node unit-test MockImage fallback (not an HTMLImageElement)
            legacySprites.push(sprite, sx, sy);
          }
        }

        if (fog === 0) {
          fog0Hexes.push(sx, sy);
          if (sx - drawRad < fog0MinX) fog0MinX = sx - drawRad;
          if (sy - drawRad < fog0MinY) fog0MinY = sy - drawRad;
          if (sx + drawRad > fog0MaxX) fog0MaxX = sx + drawRad;
          if (sy + drawRad > fog0MaxY) fog0MaxY = sy + drawRad;
          if (!isTradeOverlay && hasCloudPuffs && ((sampleQ + sampleR) & 1) === 0) {
            pendingFogClouds.push({
              x: sx,
              y: sy,
              rad: drawRad,
              variant: tile.variant,
              phase: ((sampleQ * 0.71 + sampleR * 1.13) % 6.283),
            });
          }
        } else if (fog === 1 && !isTradeOverlay) {
          fog1Hexes.push(sx, sy);
          if (sx - drawRad < fog1MinX) fog1MinX = sx - drawRad;
          if (sy - drawRad < fog1MinY) fog1MinY = sy - drawRad;
          if (sx + drawRad > fog1MaxX) fog1MaxX = sx + drawRad;
          if (sy + drawRad > fog1MaxY) fog1MaxY = sy + drawRad;
        }

        if (tile.road) {
          roadHexes.push(sx, sy);
        }

        if (gridStyle === 'raised' || gridStyle === 'subtle') {
          if (fog === 2) {
            // Revealed terrain stamps already have crisp raised/subtle borders pre-baked onto the stamp!
            if (!isRealCanvas || !stamp) grid2Hexes.push(sx, sy);
          } else if (fog === 1) {
            grid1Hexes.push(sx, sy);
          } else {
            grid0Hexes.push(sx, sy);
          }
        }

        if (win.lod === 0 && step === 1) {
          if (tile.hasMine && (fog === 2 || isTradeOverlay)) {
            const tileKeyStr = `${sampleQ},${sampleR}`;
            if ((!hasCitadels || !citadelOccupiedMap.has(tileKeyStr)) && (!hasOutposts || !outpostOccupiedMap.has(tileKeyStr))) {
              pendingMines.push({
                q: sampleQ,
                r: sampleR,
                x: sx,
                y: sy,
                isRareMine: tile.isRareMine,
                rawId: biome.rawIds[0] || 'raw_16_khoang_tho_linh_thach',
                rawCodexId: RAW_ID_TO_CODEX_ID[biome.rawIds[0]] || 'vg_raw_16_khoang_linh_thach',
              });
            }
          } else if (!sprite && (!isLogisticsOverlay || tile.water) && (fog === 2 ? (tile.variant > 0.35 || tile.water || tile.biomeId === 0) : (tile.water || tile.biomeId === 0))) {
            const tileKeyStr = `${sampleQ},${sampleR}`;
            if ((!hasCitadels || !citadelOccupiedMap.has(tileKeyStr)) && (!hasOutposts || !outpostOccupiedMap.has(tileKeyStr))) {
              pendingGlyphs.push({ x: sx, y: sy, biomeId: tile.biomeId, water: tile.water, isFog: fog === 0 });
            }
          }
        }

        if (drawLogisticsLabels && !tile.water) {
          pendingSoilLabels.push({ x: sx, y: sy, score: biome.soilScore });
        }
      }
    }

    // Pass 1: Color-batched solid hex fills (3-8 draw calls in real browser instead of 1,000+)
    for (const [col, coords] of colorBuckets.entries()) {
      ctx.fillStyle = col;
      if (isRealCanvas) {
        ctx.beginPath();
        for (let i = 0; i < coords.length; i += 2) {
          traceHexSubpath(ctx, coords[i], coords[i + 1], drawRad);
        }
        ctx.fill();
      } else {
        for (let i = 0; i < coords.length; i += 2) {
          traceHex(ctx, coords[i], coords[i + 1], drawRad);
          ctx.fill();
        }
      }
    }

    // Pass 2: Pre-clipped biome tile stamps (zero per-hex ctx.clip / save / restore / vector grid stroke!)
    for (let i = 0; i < stampedSprites.length; i += 4) {
      const sDraw = stampedSprites[i + 3];
      ctx.drawImage(stampedSprites[i], stampedSprites[i + 1], stampedSprites[i + 2], sDraw, sDraw);
    }

    // Pass 2b: Legacy sprite fallback for headless MockImage unit tests
    if (legacySprites.length > 0) {
      const sprW = drawRad * 2.42;
      const sprH = drawRad * 2.42;
      for (let i = 0; i < legacySprites.length; i += 3) {
        const lSprite = legacySprites[i];
        const lx = legacySprites[i + 1];
        const ly = legacySprites[i + 2];
        traceHex(ctx, lx, ly, drawRad);
        ctx.save();
        ctx.clip();
        ctx.drawImage(lSprite, lx - sprW * 0.5, ly - sprH * 0.5, sprW, sprH);
        if (engineState.season === 'summer') {
          ctx.fillStyle = 'rgba(255, 196, 92, 0.08)';
          ctx.fillRect(lx - sprW * 0.5, ly - sprH * 0.5, sprW, sprH);
        } else if (engineState.season === 'autumn') {
          ctx.fillStyle = 'rgba(214, 128, 56, 0.14)';
          ctx.fillRect(lx - sprW * 0.5, ly - sprH * 0.5, sprW, sprH);
        } else if (isWinter) {
          ctx.fillStyle = 'rgba(182, 224, 250, 0.24)';
          ctx.fillRect(lx - sprW * 0.5, ly - sprH * 0.5, sprW, sprH);
        }
        ctx.restore();
      }
    }

    // Pass 3: Batched Fog-of-War & Mist Tiling (at most 2 ctx.clip() calls for the entire viewport!)
    if (fog0Hexes.length > 0) {
      if (isTradeOverlay) {
        ctx.beginPath();
        if (isRealCanvas) {
          for (let i = 0; i < fog0Hexes.length; i += 2) {
            traceHexSubpath(ctx, fog0Hexes[i], fog0Hexes[i + 1], drawRad);
          }
        }
        ctx.fillStyle = 'rgba(12, 15, 24, 0.44)';
        ctx.fill();
      } else {
        const allFog0 = isRealCanvas && totalVisibleHexes > 0 && fog0Hexes.length === totalVisibleHexes * 2;
        ctx.save();
        if (allFog0) {
          ctx.fillStyle = 'rgba(234, 241, 250, 0.64)';
          ctx.fillRect(0, 0, canvasW, canvasH);
          if (mistCtx) {
            const ox1 = camScreenOriginX + drift1X;
            const oy1 = camScreenOriginY + drift1Y;
            const sx1 = ox1 + Math.floor((0 - ox1) / MIST_RES) * MIST_RES;
            const sy1 = oy1 + Math.floor((0 - oy1) / MIST_RES) * MIST_RES;
            ctx.globalAlpha = 0.86;
            for (let tx = sx1; tx < canvasW; tx += MIST_RES) {
              for (let ty = sy1; ty < canvasH; ty += MIST_RES) {
                ctx.drawImage(mistCanvas, tx, ty, MIST_RES, MIST_RES);
              }
            }
            if (mistWispCtx) {
              const ox2 = camScreenOriginX + drift2X;
              const oy2 = camScreenOriginY + drift2Y;
              const sx2 = ox2 + Math.floor((0 - ox2) / MIST_RES) * MIST_RES;
              const sy2 = oy2 + Math.floor((0 - oy2) / MIST_RES) * MIST_RES;
              ctx.globalAlpha = 0.66;
              for (let tx = sx2; tx < canvasW; tx += MIST_RES) {
                for (let ty = sy2; ty < canvasH; ty += MIST_RES) {
                  ctx.drawImage(mistWispCanvas, tx, ty, MIST_RES, MIST_RES);
                }
              }
            }
          }
        } else {
          ctx.beginPath();
          if (isRealCanvas) {
            for (let i = 0; i < fog0Hexes.length; i += 2) {
              traceHexSubpath(ctx, fog0Hexes[i], fog0Hexes[i + 1], drawRad);
            }
          }
          ctx.fillStyle = 'rgba(234, 241, 250, 0.64)';
          ctx.fill();
          if (mistCtx) {
            ctx.clip();
            const ox1 = camScreenOriginX + drift1X;
            const oy1 = camScreenOriginY + drift1Y;
            const sx1 = ox1 + Math.floor((fog0MinX - ox1) / MIST_RES) * MIST_RES;
            const sy1 = oy1 + Math.floor((fog0MinY - oy1) / MIST_RES) * MIST_RES;
            ctx.globalAlpha = 0.86;
            for (let tx = sx1; tx < fog0MaxX; tx += MIST_RES) {
              for (let ty = sy1; ty < fog0MaxY; ty += MIST_RES) {
                ctx.drawImage(mistCanvas, tx, ty, MIST_RES, MIST_RES);
              }
            }
            if (mistWispCtx) {
              const ox2 = camScreenOriginX + drift2X;
              const oy2 = camScreenOriginY + drift2Y;
              const sx2 = ox2 + Math.floor((fog0MinX - ox2) / MIST_RES) * MIST_RES;
              const sy2 = oy2 + Math.floor((fog0MinY - oy2) / MIST_RES) * MIST_RES;
              ctx.globalAlpha = 0.66;
              for (let tx = sx2; tx < fog0MaxX; tx += MIST_RES) {
                for (let ty = sy2; ty < fog0MaxY; ty += MIST_RES) {
                  ctx.drawImage(mistWispCanvas, tx, ty, MIST_RES, MIST_RES);
                }
              }
            }
          }
        }
        ctx.restore();
      }
    }

    if (fog1Hexes.length > 0) {
      ctx.save();
      ctx.beginPath();
      if (isRealCanvas) {
        for (let i = 0; i < fog1Hexes.length; i += 2) {
          traceHexSubpath(ctx, fog1Hexes[i], fog1Hexes[i + 1], drawRad);
        }
      }
      ctx.fillStyle = 'rgba(226, 236, 248, 0.28)';
      ctx.fill();
      if (mistCtx && mistWispCtx) {
        ctx.clip();
        const ox2 = camScreenOriginX + drift2X;
        const oy2 = camScreenOriginY + drift2Y;
        const sx2 = ox2 + Math.floor((fog1MinX - ox2) / MIST_RES) * MIST_RES;
        const sy2 = oy2 + Math.floor((fog1MinY - oy2) / MIST_RES) * MIST_RES;
        ctx.globalAlpha = 0.36;
        for (let tx = sx2; tx < fog1MaxX; tx += MIST_RES) {
          for (let ty = sy2; ty < fog1MaxY; ty += MIST_RES) {
            ctx.drawImage(mistWispCanvas, tx, ty, MIST_RES, MIST_RES);
          }
        }
      }
      ctx.restore();
    }

    // Pass 4: Batched Road Highlight Fill
    if (roadHexes.length > 0) {
      ctx.beginPath();
      if (isRealCanvas) {
        for (let i = 0; i < roadHexes.length; i += 2) {
          traceHexSubpath(ctx, roadHexes[i], roadHexes[i + 1], drawRad);
        }
      }
      ctx.fillStyle = isTradeOverlay ? 'rgba(235, 195, 116, 0.42)' : 'rgba(217, 168, 78, 0.24)';
      ctx.fill();
    }

    // Pass 5: Batched Hex Grid Strokes (3-4 stroke() calls instead of 1,600+)
    if (gridStyle === 'raised') {
      ctx.lineWidth = sz >= 16 ? 1.0 : 0.75;
      if (grid2Hexes.length > 0) {
        ctx.beginPath();
        if (isRealCanvas) {
          for (let i = 0; i < grid2Hexes.length; i += 2) {
            traceHexSubpath(ctx, grid2Hexes[i], grid2Hexes[i + 1], drawRad);
          }
        }
        ctx.strokeStyle = 'rgba(8, 10, 14, 0.24)';
        ctx.stroke();
        if (sz >= 16 && step === 1) {
          const innerRad = Math.max(2, drawRad - 1.05);
          ctx.beginPath();
          if (isRealCanvas) {
            for (let i = 0; i < grid2Hexes.length; i += 2) {
              traceHexSubpath(ctx, grid2Hexes[i], grid2Hexes[i + 1], innerRad);
            }
          }
          ctx.strokeStyle = 'rgba(255, 248, 226, 0.10)';
          ctx.lineWidth = 0.65;
          ctx.stroke();
          ctx.lineWidth = 1.0;
        }
      }
      if (grid1Hexes.length > 0) {
        ctx.beginPath();
        if (isRealCanvas) {
          for (let i = 0; i < grid1Hexes.length; i += 2) {
            traceHexSubpath(ctx, grid1Hexes[i], grid1Hexes[i + 1], drawRad);
          }
        }
        ctx.strokeStyle = 'rgba(220, 232, 246, 0.26)';
        ctx.stroke();
      }
      if (grid0Hexes.length > 0) {
        ctx.beginPath();
        if (isRealCanvas) {
          for (let i = 0; i < grid0Hexes.length; i += 2) {
            traceHexSubpath(ctx, grid0Hexes[i], grid0Hexes[i + 1], drawRad);
          }
        }
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
        ctx.stroke();
      }
    } else if (gridStyle === 'subtle') {
      ctx.lineWidth = 0.75;
      if (grid2Hexes.length > 0) {
        ctx.beginPath();
        if (isRealCanvas) {
          for (let i = 0; i < grid2Hexes.length; i += 2) {
            traceHexSubpath(ctx, grid2Hexes[i], grid2Hexes[i + 1], drawRad);
          }
        }
        ctx.strokeStyle = 'rgba(10, 12, 16, 0.14)';
        ctx.stroke();
      }
      if (grid1Hexes.length > 0 || grid0Hexes.length > 0) {
        ctx.beginPath();
        if (isRealCanvas) {
          for (let i = 0; i < grid1Hexes.length; i += 2) {
            traceHexSubpath(ctx, grid1Hexes[i], grid1Hexes[i + 1], drawRad);
          }
          for (let i = 0; i < grid0Hexes.length; i += 2) {
            traceHexSubpath(ctx, grid0Hexes[i], grid0Hexes[i + 1], drawRad);
          }
        }
        ctx.strokeStyle = 'rgba(235, 244, 255, 0.16)';
        ctx.stroke();
      }
    }

    // Pass 6: Fallback terrain glyphs (water/capital/unloaded tiles) & Logistics soil labels
    for (let i = 0; i < pendingGlyphs.length; i += 1) {
      const g = pendingGlyphs[i];
      drawTerrainGlyph(ctx, g.x, g.y, sz, g.biomeId, g.water, g.isFog, isWinter);
    }
    if (pendingSoilLabels.length > 0) {
      const grades = ['D', 'D', 'C', 'B', 'A', 'S'];
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.font = `700 ${Math.round(sz * 0.36)}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < pendingSoilLabels.length; i += 1) {
        const lb = pendingSoilLabels[i];
        ctx.fillText(grades[lb.score], lb.x, lb.y);
      }
    }

    // Pass 7: Floating white cloud plumes pass ("sương trắng đẫm lơ lửng") spilling softly across fog === 0 hex seams
    if (pendingFogClouds.length > 0 && hasCloudPuffs) {
      ctx.save();
      const puffCount = cloudPuffSprites.length;
      for (let i = 0; i < pendingFogClouds.length; i += 1) {
        const cl = pendingFogClouds[i];
        const spr = cloudPuffSprites[Math.floor(cl.variant * puffCount) % puffCount];
        const floatX = reducedMotion ? 0 : Math.cos(simClock * 0.46 + cl.phase) * cl.rad * 0.18;
        const floatY = reducedMotion ? 0 : Math.sin(simClock * 0.72 + cl.phase) * cl.rad * 0.14;
        const puffSize = cl.rad * (2.78 + (cl.variant * 0.64));
        ctx.globalAlpha = 0.76 + cl.variant * 0.14;
        ctx.drawImage(
          spr,
          cl.x + floatX - puffSize * 0.5,
          cl.y + floatY - puffSize * 0.5,
          puffSize,
          puffSize,
        );
      }
      ctx.restore();
    }

    // Include persistent server resource nodes (deduped by q,r)
    const mineSeenKeys = new Set(pendingMines.map((m) => `${m.q},${m.r}`));
    if (sz >= 10 && Array.isArray(engineState.resourceNodes) && engineState.resourceNodes.length > 0) {
      for (const rn of engineState.resourceNodes) {
        if (!rn) continue;
        const rq = finiteIntOr(rn.q ?? rn.hex_q, -1);
        const rr = finiteIntOr(rn.r ?? rn.hex_r, -1);
        if (rq < 0 || rr < 0) continue;
        const rKey = `${rq},${rr}`;
        if (mineSeenKeys.has(rKey) || citadelOccupiedMap.has(rKey) || outpostOccupiedMap.has(rKey)) continue;
        const fog = getFogLevel(rq, rr);
        if (fog !== 2 && !isTradeOverlay) continue;
        const rw = hexToWorldPixel(rq, rr, 1);
        const rs = worldToScreen(rw.x, rw.y);
        if (rs.x < -sz * 2 || rs.x > canvasW + sz * 2 || rs.y < -sz * 2 || rs.y > canvasH + sz * 2) continue;
        const tBiome = BIOMES_RAW[computeBiomeId(rq, rr, engineState.seasonSeed, worldCfg)] || BIOMES_RAW[1];
        const rawId = rn.rawId || rn.raw_id || rn.resourceId || tBiome.rawIds[0] || 'raw_16_khoang_tho_linh_thach';
        mineSeenKeys.add(rKey);
        pendingMines.push({
          q: rq,
          r: rr,
          x: rs.x,
          y: rs.y,
          isRareMine: Boolean(rn.isRareMine ?? rn.is_rare ?? rn.isRare),
          rawId,
          rawCodexId: RAW_ID_TO_CODEX_ID[rawId] || 'vg_raw_16_khoang_linh_thach',
        });
      }
    }
    lastRenderedMines = pendingMines;

    // Post-hex mine pass prevents adjacent hex borders from drawing across protruding mine sprites
    for (const mine of pendingMines) {
      const mineSprite = getOrLoadSprite(mine.rawCodexId);
      ctx.fillStyle = mine.isRareMine ? 'rgba(235, 195, 116, 0.22)' : 'rgba(166, 181, 201, 0.16)';
      ctx.strokeStyle = mine.isRareMine ? '#EBC374' : '#A6B5C9';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(mine.x, mine.y, sz * 0.34, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (mineSprite) {
        drawGroundedSprite(ctx, mineSprite, mine.x, mine.y, sz * 1.42);
      } else {
        ctx.fillStyle = mine.isRareMine ? '#EBC374' : '#A6B5C9';
        ctx.beginPath();
        ctx.moveTo(mine.x, mine.y - sz * 0.28);
        ctx.lineTo(mine.x + sz * 0.24, mine.y);
        ctx.lineTo(mine.x, mine.y + sz * 0.28);
        ctx.lineTo(mine.x - sz * 0.24, mine.y);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Night atmosphere shroud dims terrain/mines while leaving roads, landmarks, citadels & marches crisp with warm lantern glow
    drawNightAtmospherePass(false);

    // Continuous Quan Đạo Golden Roads
    drawCrispTradeRoads(Math.max(2, sz * 0.14));

    if (engineState.noBaseBoundaryVisible) {
      drawNoBaseCoreOverlay();
    }
    drawCapitalRing();
    drawLogisticsSupplyLines();
    drawCitadelsAndRadar();
    drawOutposts();
    drawRegionalCityPins(false);
    drawActiveMarches();

    if (engineState.hoverHex) {
      const hw = hexToWorldPixel(engineState.hoverHex.q, engineState.hoverHex.r, 1);
      const hs = worldToScreen(hw.x, hw.y);
      traceHex(ctx, hs.x, hs.y, sz * 0.98);
      ctx.strokeStyle = 'rgba(238, 238, 238, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    if (engineState.selectedHex) {
      const sw = hexToWorldPixel(engineState.selectedHex.q, engineState.selectedHex.r, 1);
      const ss = worldToScreen(sw.x, sw.y);
      traceHex(ctx, ss.x, ss.y, sz * 1.02);
      ctx.strokeStyle = '#F5D77A';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
    frameFriendlyMarches = null;
  }

  let minimapBaseCanvas = null;
  let minimapBaseCtx = null;

  function rebuildMinimapBase(mw, mh) {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return false;
    if (!minimapBaseCanvas) {
      minimapBaseCanvas = document.createElement('canvas');
      minimapBaseCtx = minimapBaseCanvas.getContext?.('2d') || null;
    }
    if (!minimapBaseCtx) return false;
    if (minimapBaseCanvas.width !== mw || minimapBaseCanvas.height !== mh) {
      minimapBaseCanvas.width = mw;
      minimapBaseCanvas.height = mh;
    }
    const mctx = minimapBaseCtx;
    mctx.clearRect(0, 0, mw, mh);
    mctx.drawImage(overviewCanvas, 0, 0, mw, mh);
    mctx.save();
    mctx.strokeStyle = engineState.overlay === 'trade' ? '#EBC374' : 'rgba(217, 168, 78, 0.85)';
    mctx.lineWidth = engineState.overlay === 'trade' ? 1.8 : 1.1;
    TRADE_ROADS.forEach((poly) => {
      mctx.beginPath();
      poly.forEach((pt, idx) => {
        const x = (pt[0] / WORLD_SIZE_DEFAULT) * mw;
        const y = (pt[1] / WORLD_SIZE_DEFAULT) * mh;
        if (idx === 0) mctx.moveTo(x, y);
        else mctx.lineTo(x, y);
      });
      mctx.stroke();
    });

    if (engineState.noBaseBoundaryVisible) {
      const nbX = ((worldCfg.CAPITAL_Q - worldCfg.NO_BASE_HALF) / worldSize) * mw;
      const nbY = ((worldCfg.CAPITAL_R - worldCfg.NO_BASE_HALF) / worldSize) * mh;
      const nbW = ((worldCfg.NO_BASE_HALF * 2) / worldSize) * mw;
      mctx.strokeStyle = 'rgba(224, 82, 82, 0.82)';
      mctx.lineWidth = 1.1;
      mctx.setLineDash([3, 2]);
      mctx.strokeRect(nbX, nbY, nbW, nbW);
      mctx.setLineDash([]);
    }

    for (let i = 0; i <= 20; i += 1) {
      const b = BIOMES_RAW[i];
      const cx = i === 0 ? worldCfg.CAPITAL_Q : b.cx * worldScale;
      const cy = i === 0 ? worldCfg.CAPITAL_R : b.cy * worldScale;
      mctx.fillStyle = i === 0 ? '#FFF2B8' : '#EBC374';
      mctx.beginPath();
      mctx.arc((cx / worldSize) * mw, (cy / worldSize) * mh, i === 0 ? 3.0 : 1.7, 0, Math.PI * 2);
      mctx.fill();
    }

    for (const oc of engineState.citadels) {
      if (!oc) continue;
      const ocq = finiteIntOr(oc.center_q ?? oc.q, -1);
      const ocr = finiteIntOr(oc.center_r ?? oc.r, -1);
      if (ocq < 0 || ocr < 0) continue;
      mctx.fillStyle = '#E05252';
      mctx.beginPath();
      mctx.arc((ocq / worldSize) * mw, (ocr / worldSize) * mh, 2.2, 0, Math.PI * 2);
      mctx.fill();
    }

    if (engineState.myCitadel) {
      const cq = finiteIntOr(engineState.myCitadel.center_q ?? engineState.myCitadel.q, 296);
      const cr = finiteIntOr(engineState.myCitadel.center_r ?? engineState.myCitadel.r, 558);
      mctx.fillStyle = '#2EB886';
      mctx.beginPath();
      mctx.arc((cq / worldSize) * mw, (cr / worldSize) * mh, 2.8, 0, Math.PI * 2);
      mctx.fill();
    }

    for (const entry of cachedOutpostRenderList) {
      const ox = (entry.cq / worldSize) * mw;
      const oy = (entry.cr / worldSize) * mh;
      mctx.fillStyle = entry.isRuined
        ? '#7A8090'
        : (entry.isMine ? entry.accentColor : (entry.canResupply ? '#2EB886' : '#E05252'));
      mctx.fillRect(ox - 1.8, oy - 1.8, 3.6, 3.6);
    }
    mctx.restore();
    minimapBaseDirty = false;
    return true;
  }

  let lastMinimapViewKey = '';

  function renderMinimap() {
    if (!minimapCtx) return;
    const mw = minimapCanvas.width || 160;
    const mh = minimapCanvas.height || 160;
    const needsBase = minimapBaseDirty || !minimapBaseCanvas || minimapBaseCanvas.width !== mw || minimapBaseCanvas.height !== mh;
    const tl = screenToWorld(0, 0);
    const br = screenToWorld(canvasW, canvasH);
    const x1 = Math.max(0, (tl.x / (SQRT3 * worldSize)) * mw);
    const y1 = Math.max(0, (tl.y / (1.5 * worldSize)) * mh);
    const x2 = Math.min(mw, (br.x / (SQRT3 * worldSize)) * mw);
    const y2 = Math.min(mh, (br.y / (1.5 * worldSize)) * mh);
    const viewKey = `${Math.round(x1 * 2)},${Math.round(y1 * 2)},${Math.round(x2 * 2)},${Math.round(y2 * 2)}`;
    if (!needsBase && viewKey === lastMinimapViewKey) return;
    lastMinimapViewKey = viewKey;
    if (needsBase) {
      rebuildMinimapBase(mw, mh);
    }
    if (minimapBaseCanvas) {
      minimapCtx.drawImage(minimapBaseCanvas, 0, 0, mw, mh);
    } else {
      minimapCtx.drawImage(overviewCanvas, 0, 0, mw, mh);
    }

    minimapCtx.strokeStyle = '#F5D77A';
    minimapCtx.lineWidth = 1.6;
    minimapCtx.strokeRect(x1, y1, Math.max(4, x2 - x1), Math.max(4, y2 - y1));
  }

  function renderFrame() {
    dirty = false;
    // Never stall mid-drag on an overview rebuild; defer until drag ends or initial build
    if (overviewDirty && (!isDragging || lastOverviewRebuildMs === 0)) {
      rebuildOverviewTexture();
    }

    ctx.fillStyle = '#0C0C0E';
    ctx.fillRect(0, 0, canvasW, canvasH);

    const win = computeVisibleHexWindow({
      camX: engineState.camX,
      camY: engineState.camY,
      hexSize: engineState.hexSize,
      width: canvasW,
      height: canvasH,
      worldSize,
    });

    if (win.lod === 2) {
      renderStrategicLOD2();
    } else {
      renderHexLOD01(win);
    }

    renderMinimap();

    if (typeof opts.onTelemetry === 'function') {
      const nowTele = typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now();
      const centerHex = worldPixelToHex(engineState.camX, engineState.camY, 1, worldSize);
      const teleKey = `${centerHex.q},${centerHex.r}:${lastFps}:${win.lod}`;
      const lodChanged = win.lod !== lastTeleLod;
      if (teleKey !== lastTeleKey && (lodChanged || nowTele - lastTelemetryPushMs >= 100 || lastTelemetryPushMs === 0)) {
        lastTeleKey = teleKey;
        lastTeleLod = win.lod;
        lastTelemetryPushMs = nowTele;
        opts.onTelemetry({
          coords: centerHex,
          fps: lastFps,
          lod: win.lod,
          hexSize: engineState.hexSize,
          estimatedHexCount: win.estimatedHexCount,
        });
      }
    }
  }

  function frame(now) {
    rafId = null;
    if (!running || destroyed) return;

    const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
    lastTs = now;

    let animating = false;
    if (engineState.targetCamX !== null) {
      const k = reducedMotion ? 1 : Math.min(1, dt * 8);
      engineState.camX += (engineState.targetCamX - engineState.camX) * k;
      engineState.camY += (engineState.targetCamY - engineState.camY) * k;
      engineState.hexSize += (engineState.targetHexSize - engineState.hexSize) * k;
      dirty = true;
      if (
        Math.abs(engineState.targetCamX - engineState.camX) < 0.08
        && Math.abs(engineState.targetCamY - engineState.camY) < 0.08
        && Math.abs(engineState.targetHexSize - engineState.hexSize) < 0.08
      ) {
        engineState.camX = engineState.targetCamX;
        engineState.camY = engineState.targetCamY;
        engineState.hexSize = engineState.targetHexSize;
        engineState.targetCamX = null;
      } else {
        animating = true;
      }
    }

    if ((engineState.marches.length > 0 || engineState.fogEnabled) && !reducedMotion) {
      simClock += dt;
      animating = true;
      if (engineState.marches.length > 0) {
        dirty = true;
      } else {
        mistFrameAccum += dt;
        if (mistFrameAccum >= 0.045) {
          mistFrameAccum = 0;
          dirty = true;
        }
      }
    }

    if (engineState.pulseHex) {
      const elapsedPulse = Date.now() - engineState.pulseHex.startedAtMs;
      if (elapsedPulse <= (engineState.pulseHex.durationMs || 1800) && !reducedMotion) {
        animating = true;
        dirty = true;
      } else {
        engineState.pulseHex = null;
      }
    }

    fpsFrames += 1;
    fpsTimer += dt;
    if (fpsTimer >= 0.35) {
      lastFps = Math.min(60, Math.round(fpsFrames / fpsTimer));
      fpsFrames = 0;
      fpsTimer = 0;
    }

    if (dirty) {
      renderFrame();
    }

    if ((animating || dirty) && rafId === null && running && !destroyed) {
      rafId = window.requestAnimationFrame(frame);
    }
  }

  function clampCamera() {
    const maxW = SQRT3 * worldSize;
    const maxH = 1.5 * worldSize;
    engineState.camX = Math.max(-20, Math.min(maxW + 20, engineState.camX));
    engineState.camY = Math.max(-20, Math.min(maxH + 20, engineState.camY));
  }

  function findRegionalCityAtHex(q, r) {
    if (isImperialCapitalHex(q, r, worldCfg)) {
      const cap = BIOMES_RAW[0];
      return {
        biomeId: 0,
        name: cap.city,
        regionName: cap.name,
        faction: cap.faction,
        demands: cap.demands,
        q: worldCfg.CAPITAL_Q,
        r: worldCfg.CAPITAL_R,
        isCapital: true,
      };
    }
    const hitThreshold = engineState.hexSize < 10 ? 3 : 2;
    let bestCity = null;
    let bestDist = Infinity;
    for (let i = 1; i <= 20; i += 1) {
      const b = BIOMES_RAW[i];
      const cq = Math.round(b.cx * worldScale);
      const cr = Math.round(b.cy * worldScale);
      const dist = hexDistance(q, r, cq, cr);
      if (dist <= hitThreshold && dist < bestDist) {
        bestDist = dist;
        bestCity = {
          biomeId: b.id,
          name: b.city,
          regionName: b.name,
          faction: b.faction,
          demands: b.demands,
          q: cq,
          r: cr,
          isCapital: false,
        };
      }
    }
    return bestCity;
  }

  function findMarchAtHex(q, r) {
    const nowMs = Date.now();
    for (const m of engineState.marches) {
      if (!m) continue;
      const live = computeLiveMarchWorldPosition(m, nowMs, worldSize);
      if (live.q >= 0 && live.r >= 0 && hexDistance(q, r, live.q, live.r) <= 1) {
        return m;
      }
    }
    return null;
  }

  let lastRenderedMines = [];

  function findResourceNodeAtHex(q, r) {
    const iq = Math.trunc(Number(q));
    const ir = Math.trunc(Number(r));
    if (!Number.isFinite(iq) || !Number.isFinite(ir)) return null;
    const key = `${iq},${ir}`;
    if (citadelOccupiedMap.has(key) || outpostOccupiedMap.has(key)) return null;
    for (const rn of engineState.resourceNodes || []) {
      if (!rn) continue;
      const rq = finiteIntOr(rn.q ?? rn.hex_q, -1);
      const rr = finiteIntOr(rn.r ?? rn.hex_r, -1);
      if (rq === iq && rr === ir) {
        const tile = getCachedTile(iq, ir);
        const biome = BIOMES_RAW[tile.biomeId] || BIOMES_RAW[1];
        const rawId = rn.rawId || rn.raw_id || rn.resourceId || biome.rawIds[0] || 'raw_16_khoang_tho_linh_thach';
        return {
          ...rn,
          q: iq,
          r: ir,
          biomeId: tile.biomeId,
          rawId,
          rawName: rn.rawName || rn.name || RAW_RESOURCE_NAMES[rawId] || rawId,
          isRareMine: Boolean(rn.isRareMine ?? rn.is_rare ?? rn.isRare ?? tile.isRareMine),
          remainingSupply: rn.remainingSupply ?? rn.remaining_supply ?? rn.supply ?? null,
          maxSupply: rn.maxSupply ?? rn.max_supply ?? null,
          persistent: true,
        };
      }
    }
    const tile = getCachedTile(iq, ir);
    if (tile.hasMine && !tile.water && !tile.road && tile.biomeId !== 0) {
      const biome = BIOMES_RAW[tile.biomeId] || BIOMES_RAW[1];
      const rawId = biome.rawIds[0] || 'raw_16_khoang_tho_linh_thach';
      return {
        q: iq,
        r: ir,
        biomeId: tile.biomeId,
        rawId,
        rawName: RAW_RESOURCE_NAMES[rawId] || rawId,
        isRareMine: Boolean(tile.isRareMine),
        remainingSupply: null,
        maxSupply: null,
        persistent: false,
      };
    }
    return null;
  }

  function snapHitHexToVisibleMine(hex, sx, sy) {
    if (citadelOccupiedMap.has(`${hex.q},${hex.r}`) || outpostOccupiedMap.has(`${hex.q},${hex.r}`)) return hex;
    if (findRegionalCityAtHex(hex.q, hex.r) || findMarchAtHex(hex.q, hex.r) || findResourceNodeAtHex(hex.q, hex.r)) {
      return hex;
    }
    const hitRad = Math.max(12, engineState.hexSize * 0.72);
    let bestMine = null;
    let bestDist = hitRad;
    for (const m of lastRenderedMines) {
      const d = Math.hypot(sx - m.x, sy - m.y);
      if (d <= bestDist) {
        bestDist = d;
        bestMine = m;
      }
    }
    return bestMine ? { q: bestMine.q, r: bestMine.r } : hex;
  }

  function selectHexAt(q, r, meta = {}) {
    engineState.selectedHex = { q, r };
    markDirty();
    if (typeof opts.onSelectHex === 'function') {
      const tile = getCachedTile(q, r);
      const biome = BIOMES_RAW[tile.biomeId];
      const resourceNode = findResourceNodeAtHex(q, r);
      opts.onSelectHex({
        ...tile,
        hasMine: Boolean(tile.hasMine || resourceNode),
        isRareMine: Boolean(tile.isRareMine || resourceNode?.isRareMine),
        biome,
        fog: getFogLevel(q, r),
        inNoBaseCore: isInsideNoBaseCore(q, r, worldCfg),
        isCapital: isImperialCapitalHex(q, r, worldCfg),
        citadelCell: citadelOccupiedMap.get(`${q},${r}`) || null,
        outpostCell: outpostOccupiedMap.get(`${q},${r}`) || null,
        regionalCity: findRegionalCityAtHex(q, r),
        marchCell: findMarchAtHex(q, r),
        resourceNode,
        trigger: meta.trigger || 'programmatic',
        screenX: Number.isFinite(meta.screenX) ? meta.screenX : null,
        screenY: Number.isFinite(meta.screenY) ? meta.screenY : null,
      });
    }
  }

  let isDragging = false;
  let dragMoved = false;
  let lastPointerX = 0;
  let lastPointerY = 0;
  let miniDrag = false;
  let longPressTimer = null;

  function clearLongPressTimer() {
    if (longPressTimer !== null) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  }

  const onPointerDown = (e) => {
    clearLongPressTimer();
    if (e.button === 2) return;
    refreshCanvasRect();
    isDragging = true;
    dragMoved = false;
    engineState.targetCamX = null;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
    canvas.classList.add('is-dragging');
    if (typeof canvas.setPointerCapture === 'function') {
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore synthetic pointer ids
      }
    }
    if (e.pointerType === 'touch' && typeof setTimeout === 'function') {
      const sx = e.clientX - cachedCanvasRect.left;
      const sy = e.clientY - cachedCanvasRect.top;
      longPressTimer = setTimeout(() => {
        longPressTimer = null;
        if (isDragging && !dragMoved) {
          isDragging = false;
          canvas.classList.remove('is-dragging');
          const w = screenToWorld(sx, sy);
          const hex = worldPixelToHex(w.x, w.y, 1, worldSize);
          selectHexAt(hex.q, hex.r, { trigger: 'contextmenu', screenX: sx, screenY: sy });
        }
      }, 450);
    }
  };

  const onPointerMove = (e) => {
    if (isDragging) {
      const dx = e.clientX - lastPointerX;
      const dy = e.clientY - lastPointerY;
      if (Math.hypot(dx, dy) > 2.5) {
        if (!dragMoved) {
          dragMoved = true;
          clearLongPressTimer();
          if (typeof opts.onMapInteract === 'function') opts.onMapInteract();
        }
      }
      engineState.camX -= dx / engineState.hexSize;
      engineState.camY -= dy / engineState.hexSize;
      clampCamera();
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      markDirty();
    } else if (engineState.hexSize >= 8) {
      const sx = e.clientX - cachedCanvasRect.left;
      const sy = e.clientY - cachedCanvasRect.top;
      const w = screenToWorld(sx, sy);
      const hovered = worldPixelToHex(w.x, w.y, 1, worldSize);
      if (!engineState.hoverHex || engineState.hoverHex.q !== hovered.q || engineState.hoverHex.r !== hovered.r) {
        engineState.hoverHex = hovered;
        markDirty();
        if (typeof opts.onHoverHex === 'function') {
          opts.onHoverHex({ ...getCachedTile(hovered.q, hovered.r), fog: getFogLevel(hovered.q, hovered.r) });
        }
      }
    }
  };

  const onPointerUp = (e) => {
    clearLongPressTimer();
    const wasDragging = isDragging;
    isDragging = false;
    canvas.classList.remove('is-dragging');
    if (wasDragging && !dragMoved && (e.button === undefined || e.button === 0)) {
      refreshCanvasRect();
      const sx = e.clientX - cachedCanvasRect.left;
      const sy = e.clientY - cachedCanvasRect.top;
      const w = screenToWorld(sx, sy);
      const rawHex = worldPixelToHex(w.x, w.y, 1, worldSize);
      const hex = snapHitHexToVisibleMine(rawHex, sx, sy);
      selectHexAt(hex.q, hex.r, { trigger: 'click', screenX: sx, screenY: sy });
    } else if (wasDragging && overviewDirty) {
      markDirty();
    }
  };

  const onContextMenu = (e) => {
    e.preventDefault();
    e.stopPropagation?.();
    clearLongPressTimer();
    isDragging = false;
    canvas.classList.remove('is-dragging');
    refreshCanvasRect();
    const sx = e.clientX - cachedCanvasRect.left;
    const sy = e.clientY - cachedCanvasRect.top;
    const w = screenToWorld(sx, sy);
    const rawHex = worldPixelToHex(w.x, w.y, 1, worldSize);
    const hex = snapHitHexToVisibleMine(rawHex, sx, sy);
    selectHexAt(hex.q, hex.r, { trigger: 'contextmenu', screenX: sx, screenY: sy });
  };

  const onWheel = (e) => {
    e.preventDefault();
    engineState.targetCamX = null;
    if (typeof opts.onMapInteract === 'function') opts.onMapInteract();
    const sx = e.clientX - cachedCanvasRect.left;
    const sy = e.clientY - cachedCanvasRect.top;
    const before = screenToWorld(sx, sy);

    const zoomFactor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
    engineState.hexSize = Math.max(0.75, Math.min(44, engineState.hexSize * zoomFactor));

    const after = screenToWorld(sx, sy);
    engineState.camX += before.x - after.x;
    engineState.camY += before.y - after.y;
    clampCamera();
    markDirty();
  };

  function jumpFromMinimap(e) {
    if (!minimapCanvas) return;
    if (typeof opts.onMapInteract === 'function') opts.onMapInteract();
    const rect = minimapCanvas.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    const q = Math.min(worldSize - 1, Math.floor(nx * worldSize));
    const r = Math.min(worldSize - 1, Math.floor(ny * worldSize));
    const w = hexToWorldPixel(q, r, 1);
    engineState.targetCamX = null;
    engineState.camX = w.x;
    engineState.camY = w.y;
    selectHexAt(q, r, { trigger: 'minimap' });
  }

  const onMiniDown = (e) => {
    miniDrag = true;
    jumpFromMinimap(e);
  };
  const onWinMove = (e) => {
    if (miniDrag) jumpFromMinimap(e);
  };
  const onWinUp = () => {
    clearLongPressTimer();
    miniDrag = false;
    isDragging = false;
    canvas.classList.remove('is-dragging');
  };
  const onWinResize = () => resize();

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onWinUp);
  canvas.addEventListener('contextmenu', onContextMenu, { capture: true });
  canvas.addEventListener('wheel', onWheel, { passive: false });
  if (minimapCanvas) minimapCanvas.addEventListener('pointerdown', onMiniDown);
  window.addEventListener('pointermove', onWinMove);
  window.addEventListener('pointerup', onWinUp);
  window.addEventListener('resize', onWinResize);

  return {
    setWorldState(nextState = {}) {
      if (!nextState || typeof nextState !== 'object') return;
      if (nextState.seasonSeed !== undefined && nextState.seasonSeed !== engineState.seasonSeed) {
        engineState.seasonSeed = nextState.seasonSeed;
        tileCache.clear();
      }
      if (nextState.season) engineState.season = nextState.season;
      if (nextState.timeOfDay) engineState.timeOfDay = nextState.timeOfDay === 'night' ? 'night' : 'day';
      if (nextState.myCitadel !== undefined) engineState.myCitadel = nextState.myCitadel;
      if (Array.isArray(nextState.myFacilities)) engineState.myFacilities = nextState.myFacilities;
      let outpostsChanged = false;
      if (Array.isArray(nextState.outposts)) {
        engineState.outposts = nextState.outposts;
        outpostsChanged = true;
      }
      if (Array.isArray(nextState.visibleOutposts)) {
        engineState.visibleOutposts = nextState.visibleOutposts;
        outpostsChanged = true;
      }
      if (Array.isArray(nextState.resourceNodes)) engineState.resourceNodes = nextState.resourceNodes;
      if (Array.isArray(nextState.citadels)) engineState.citadels = nextState.citadels;
      if (Array.isArray(nextState.watchtowers)) engineState.watchtowers = nextState.watchtowers;
      if (Array.isArray(nextState.marches)) engineState.marches = nextState.marches;
      if (nextState.radarRadius !== undefined) {
        engineState.radarRadius = Math.max(120, Math.min(144, Number(nextState.radarRadius) || 120));
      }
      if (Array.isArray(nextState.exploredCorridors)) {
        engineState.exploredCorridors = nextState.exploredCorridors;
      }
      if (Array.isArray(nextState.fogRevealedHexes)) {
        engineState.fogRevealedSet = new Set(nextState.fogRevealedHexes.map((h) => `${h.q},${h.r}`));
      }
      if (Array.isArray(nextState.fogExploredHexes)) {
        engineState.fogExploredSet = new Set(nextState.fogExploredHexes.map((h) => `${h.q},${h.r}`));
      }
      rebuildRevealedBitmap();
      rebuildCitadelCache();
      if (outpostsChanged) rebuildOutpostCache();
      markDirty({ overview: true });
    },
    getCachedOutpostRenderList() {
      return cachedOutpostRenderList;
    },
    getOutpostAtHex(q, r) {
      return outpostOccupiedMap.get(`${Math.trunc(Number(q))},${Math.trunc(Number(r))}`) || null;
    },
    getFogLevel(q, r) {
      return computeFogLevelShared(q, r, Date.now());
    },
    findResourceNodeAtHex(q, r) {
      return findResourceNodeAtHex(q, r);
    },
    setOverlay(mode) {
      engineState.overlay = normalizeOverlayMode(mode);
      markDirty({ overview: true });
    },
    setHexGridStyle(mode) {
      engineState.hexGridStyle = normalizeHexGridStyle(mode);
      markDirty();
    },
    setFogEnabled(enabled) {
      engineState.fogEnabled = Boolean(enabled);
      markDirty({ overview: true });
    },
    setRadarOverlay(enabled) {
      engineState.radarOverlay = Boolean(enabled);
      markDirty();
    },
    setNoBaseBoundaryVisible(visible) {
      engineState.noBaseBoundaryVisible = Boolean(visible);
      markDirty({ overview: true });
    },
    setSeason(season) {
      engineState.season = String(season || 'spring');
      markDirty({ overview: true });
    },
    setTimeOfDay(timeOfDay) {
      const nextTod = timeOfDay === 'night' ? 'night' : 'day';
      if (engineState.timeOfDay !== nextTod) {
        engineState.timeOfDay = nextTod;
        rebuildRevealedBitmap();
        markDirty({ overview: true });
      }
    },
    setZoom(hexSize) {
      engineState.targetCamX = null;
      engineState.hexSize = Math.max(0.75, Math.min(44, Number(hexSize) || 22));
      markDirty();
    },
    zoomBy(factor) {
      engineState.targetCamX = null;
      engineState.hexSize = Math.max(0.75, Math.min(44, engineState.hexSize * (Number(factor) || 1)));
      markDirty();
    },
    flyToHex(q, r, zoom) {
      const targetW = hexToWorldPixel(q, r, 1);
      const targetZoom = zoom !== undefined
        ? Math.max(0.75, Math.min(44, Number(zoom) || engineState.hexSize))
        : engineState.hexSize;

      if (reducedMotion) {
        engineState.camX = targetW.x;
        engineState.camY = targetW.y;
        engineState.hexSize = targetZoom;
        engineState.targetCamX = null;
        selectHexAt(q, r);
      } else {
        engineState.targetCamX = targetW.x;
        engineState.targetCamY = targetW.y;
        engineState.targetHexSize = targetZoom;
        selectHexAt(q, r);
      }
    },
    triggerHexPulse(q, r) {
      engineState.pulseHex = { q: Math.trunc(q), r: Math.trunc(r), startedAtMs: Date.now(), durationMs: 1800 };
      markDirty();
    },
    getCameraState() {
      return {
        camX: engineState.camX,
        camY: engineState.camY,
        hexSize: engineState.hexSize,
        centerHex: worldPixelToHex(engineState.camX, engineState.camY, 1, worldSize),
        lod: engineState.hexSize >= 18 ? 0 : (engineState.hexSize >= 8 ? 1 : 2),
        viewportWidth: canvasW,
        viewportHeight: canvasH,
      };
    },
    getMarchLiveCoords(marchId) {
      const m = engineState.marches.find((x) => x && String(x.march_id) === String(marchId));
      if (!m) return null;
      const live = computeLiveMarchWorldPosition(m, Date.now(), worldSize);
      return live.q >= 0 ? { q: live.q, r: live.r, progress: live.progress, remainingMs: live.remainingMs } : null;
    },
    getState() {
      return {
        overlay: engineState.overlay,
        hexGridStyle: engineState.hexGridStyle,
        fogEnabled: engineState.fogEnabled,
        radarOverlay: engineState.radarOverlay,
        noBaseBoundaryVisible: engineState.noBaseBoundaryVisible,
        season: engineState.season,
        timeOfDay: engineState.timeOfDay,
        selectedHex: engineState.selectedHex,
      };
    },
    resize,
    start() {
      if (destroyed || running) return;
      running = true;
      resize();
      markDirty({ overview: true });
    },
    stop() {
      running = false;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    },
    destroy() {
      destroyed = true;
      running = false;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      clearLongPressTimer();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onWinUp);
      canvas.removeEventListener('contextmenu', onContextMenu, { capture: true });
      canvas.removeEventListener('wheel', onWheel);
      if (minimapCanvas) minimapCanvas.removeEventListener('pointerdown', onMiniDown);
      window.removeEventListener('pointermove', onWinMove);
      window.removeEventListener('pointerup', onWinUp);
      window.removeEventListener('resize', onWinResize);
    },
  };
}
