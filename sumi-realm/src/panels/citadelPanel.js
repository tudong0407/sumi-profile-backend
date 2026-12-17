/**
 * sumi-realm/src/panels/citadelPanel.js
 * Citadel placement verdict (including Lv.8 19-hex No-Base Core spill check),
 * Lv.1..8 upgrade stage locks, 4-slot tile facility builder, and Civic Unrest / Water / Nutrition telemetry.
 */

import {
  BIOMES_DATA,
  CITADEL_LEVELS,
  MIN_CITADEL_SPACING,
  OUTPOST_CONSTANTS,
  OUTPOST_LEVELS,
  OUTPOST_SPECIALTIES,
  RAW_RESOURCE_NAMES,
  WORLD_SIZE_DEFAULT,
  computeCitadelHexes,
  computeOutpostHexes,
  getMaxOutpostsForCitadelLevel,
  getOutpostVisionRadius,
  getTileData,
  hexDistance,
  isImperialCapitalHex,
  isInsideNoBaseCore,
} from '../mapEngine.js?v=302';
import {
  el,
  formatDurationMs,
  formatViNumber,
  makeMetricTile,
  makeNoticeBanner,
  makePanelCard,
  makeSpriteThumb,
} from './panelDom.js?v=302';

export { OUTPOST_CONSTANTS, OUTPOST_LEVELS, OUTPOST_SPECIALTIES };

export const CITADEL_STAGE_CAP = Object.freeze({
  1: 3,
  2: 5,
  3: 7,
  4: 8,
});

const FALLBACK_UPGRADE_COSTS = Object.freeze({
  2: 600,
  3: 1200,
  4: 2400,
  5: 4200,
  6: 7000,
  7: 11000,
  8: 16500,
});

const CLIENT_MATERIAL_NAMES = Object.freeze({
  ref_17_thep_tinh_luyen: 'Thép Tinh Luyện',
  ref_19_vat_lieu_tuong: 'Vật Liệu Tường Thành',
  ref_20_da_khac_an: 'Đá Khắc Ấn Thành',
  ref_21_go_dong_xe: 'Gỗ Đóng Xe & Thuyền',
  ref_27_thach_tinh_luyen: 'Thạch Tinh Luyện',
  ref_43_hong_mong_linh_loi: 'Hồng Mông Linh Lõi',
});

export const CLIENT_CITADEL_UPGRADE_REQUIREMENTS = Object.freeze({
  2: Object.freeze({
    targetLevel: 2,
    minStage: 1,
    triLinh: 600,
    materials: Object.freeze({ ref_19_vat_lieu_tuong: 6 }),
    requiredFacilities: Object.freeze([]),
    requiredAnyFacilities: Object.freeze([
      Object.freeze({
        key: 'any_farm_or_well',
        label: 'Nông Trại hoặc Giếng Mạch Ngầm',
        buildingIds: Object.freeze(['agr_01_ruong_lua', 'agr_02_vuon_linh_qua', 'agr_03_trai_gia_suc', 'bld_13_gieng_nuoc']),
        minCount: 1,
      }),
    ]),
    minNutritionGroups: 0,
    requireFruit: false,
    minStability: 0,
    maxUnrestLevel: null,
  }),
  3: Object.freeze({
    targetLevel: 3,
    minStage: 1,
    triLinh: 1200,
    materials: Object.freeze({ ref_19_vat_lieu_tuong: 12, ref_21_go_dong_xe: 8 }),
    requiredFacilities: Object.freeze(['bld_09_tuong_thanh', 'bld_18_lo_tinh_luyen']),
    requiredAnyFacilities: Object.freeze([]),
    minNutritionGroups: 2,
    requireFruit: false,
    minStability: 0,
    maxUnrestLevel: null,
  }),
  4: Object.freeze({
    targetLevel: 4,
    minStage: 2,
    triLinh: 2400,
    materials: Object.freeze({ ref_19_vat_lieu_tuong: 20, ref_21_go_dong_xe: 12, ref_20_da_khac_an: 10 }),
    requiredFacilities: Object.freeze(['bld_09_tuong_thanh', 'bld_12_kho_ham_bang', 'bld_10_thap_trinh_sat']),
    requiredAnyFacilities: Object.freeze([]),
    minNutritionGroups: 3,
    requireFruit: false,
    minStability: 0,
    maxUnrestLevel: null,
  }),
  5: Object.freeze({
    targetLevel: 5,
    minStage: 2,
    triLinh: 4200,
    materials: Object.freeze({ ref_19_vat_lieu_tuong: 30, ref_20_da_khac_an: 20, ref_17_thep_tinh_luyen: 15 }),
    requiredFacilities: Object.freeze(['bld_09_tuong_thanh', 'bld_12_kho_ham_bang', 'bld_10_thap_trinh_sat', 'bld_05_an_ninh', 'bld_06_thuong_mai']),
    requiredAnyFacilities: Object.freeze([]),
    minNutritionGroups: 3,
    requireFruit: false,
    minStability: 75,
    maxUnrestLevel: null,
  }),
  6: Object.freeze({
    targetLevel: 6,
    minStage: 3,
    triLinh: 7000,
    materials: Object.freeze({ ref_19_vat_lieu_tuong: 45, ref_20_da_khac_an: 32, ref_17_thep_tinh_luyen: 25 }),
    requiredFacilities: Object.freeze(['bld_09_tuong_thanh', 'bld_12_kho_ham_bang', 'bld_10_thap_trinh_sat', 'bld_05_an_ninh', 'bld_06_thuong_mai', 'bld_07_giai_tri', 'bld_08_san_xuat', 'bld_11_benh_vien']),
    requiredAnyFacilities: Object.freeze([]),
    minNutritionGroups: 3,
    requireFruit: true,
    minStability: 80,
    maxUnrestLevel: null,
  }),
  7: Object.freeze({
    targetLevel: 7,
    minStage: 3,
    triLinh: 11000,
    materials: Object.freeze({ ref_19_vat_lieu_tuong: 65, ref_20_da_khac_an: 48, ref_17_thep_tinh_luyen: 40, ref_27_thach_tinh_luyen: 12 }),
    requiredFacilities: Object.freeze(['bld_09_tuong_thanh', 'bld_12_kho_ham_bang', 'bld_10_thap_trinh_sat', 'bld_05_an_ninh', 'bld_06_thuong_mai', 'bld_07_giai_tri', 'bld_08_san_xuat', 'bld_11_benh_vien', 'bld_17_trai_luyen_binh']),
    requiredAnyFacilities: Object.freeze([]),
    minNutritionGroups: 3,
    requireFruit: true,
    minStability: 85,
    maxUnrestLevel: null,
  }),
  8: Object.freeze({
    targetLevel: 8,
    minStage: 4,
    triLinh: 16500,
    materials: Object.freeze({ ref_19_vat_lieu_tuong: 90, ref_20_da_khac_an: 70, ref_17_thep_tinh_luyen: 60, ref_27_thach_tinh_luyen: 25, ref_43_hong_mong_linh_loi: 5 }),
    requiredFacilities: Object.freeze(['bld_09_tuong_thanh', 'bld_12_kho_ham_bang', 'bld_10_thap_trinh_sat', 'bld_05_an_ninh', 'bld_06_thuong_mai', 'bld_07_giai_tri', 'bld_08_san_xuat', 'bld_11_benh_vien', 'bld_17_trai_luyen_binh']),
    requiredAnyFacilities: Object.freeze([]),
    minNutritionGroups: 3,
    requireFruit: true,
    minStability: 90,
    maxUnrestLevel: 10,
  }),
});

function formatCompactCountdownSec(totalSec) {
  const sec = Math.max(0, Math.floor(Number(totalSec) || 0));
  if (sec <= 0) return '0s';
  const days = Math.floor(sec / 86_400);
  const hours = Math.floor((sec % 86_400) / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const remSec = sec % 60;
  if (days > 0) return `${days}ng ${String(hours).padStart(2, '0')}g`;
  if (hours > 0) return `${hours}g ${String(mins).padStart(2, '0')}p`;
  if (mins > 0) return `${mins}p ${String(remSec).padStart(2, '0')}s`;
  return `${remSec}s`;
}

const WATER_LABELS_VI = Object.freeze({
  river: 'Sông',
  lake: 'Hồ',
  sea: 'Biển',
  oasis: 'Ốc Đảo',
});

export function computeFacilityDemolishCostTl(baseCostTl, currentLevel = 1) {
  const base = Math.max(0, Math.floor(Number(baseCostTl || 400)));
  const lv = Math.max(1, Math.min(10, Math.floor(Number(currentLevel || 1))));
  return Math.max(100, Math.round(base * 0.25 * lv));
}

export const CIVIC_FACILITIES = Object.freeze([
  { id: 'an_ninh', buildingId: 'bld_05_an_ninh', codexId: 'vg_bld_an_ninh', role: 'security', category: 'civic', name: 'Nha Môn An Ninh', sub: 'Đời Sống', unlockStage: 2, baseCostTl: 420, maxLevel: 10, stackRule: 'Cộng dồn theo tổng cấp', effect: '-6 Bất An / cấp; giữ sĩ khí phòng thủ' },
  { id: 'thuong_mai', buildingId: 'bld_06_thuong_mai', codexId: 'vg_bld_thuong_mai', role: 'trade', category: 'civic', name: 'Thương Hội Chợ Phiên', sub: 'Đời Sống', unlockStage: 2, baseCostTl: 480, maxLevel: 10, stackRule: 'Cộng dồn theo tổng cấp', effect: '+2,5% giá bán đặc sản / cấp' },
  { id: 'giai_tri', buildingId: 'bld_07_giai_tri', codexId: 'vg_bld_giai_tri', role: 'entertainment', category: 'civic', name: 'Tửu Lâu & Nhạc Đường', sub: 'Đời Sống', unlockStage: 2, baseCostTl: 450, maxLevel: 10, stackRule: 'Cộng dồn theo tổng cấp', effect: '-5 Bất An / cấp; tăng dân tâm' },
  { id: 'san_xuat', buildingId: 'bld_08_san_xuat', codexId: 'vg_bld_san_xuat', role: 'production', category: 'civic', name: 'Công Phường Chế Tác', sub: 'Đời Sống', unlockStage: 2, baseCostTl: 520, maxLevel: 10, stackRule: 'Cộng dồn chung Lò (trần 5 cấp = -50%)', effect: '+10% tốc tinh luyện (+2 Bất An / cấp)' },
  { id: 'tuong_thanh', buildingId: 'bld_09_tuong_thanh', codexId: 'vg_bld_tuong_thanh', role: 'defense', category: 'defense', name: 'Trường Thành & Pháo Đài', sub: 'Phòng Thủ', unlockStage: 1, baseCostTl: 650, maxLevel: 10, stackRule: 'Cộng dồn theo tổng cấp', effect: '+8% DEF thành & cửa cổng tự động' },
  { id: 'thap_trinh_sat', buildingId: 'bld_10_thap_trinh_sat', codexId: 'vg_bld_thap_trinh_sat', role: 'defense', category: 'defense', name: 'Tháp Canh Trinh Sát', sub: 'Phòng Thủ', unlockStage: 1, baseCostTl: 550, maxLevel: 10, stackRule: 'Mở tầm nhìn quanh vị trí đặt (không stack trùng ô)', effect: '+10 ô tầm nhìn mở sương mù' },
  { id: 'benh_vien', buildingId: 'bld_11_benh_vien', codexId: 'vg_bld_benh_vien', role: 'logistics', category: 'logistics', name: 'Y Quán Hồi Thương Binh', sub: 'Hậu Cần', unlockStage: 1, baseCostTl: 600, maxLevel: 10, stackRule: 'Cộng dồn cứu thương (+5%/cấp, trần 5 cấp = +25%)', effect: 'Hồi phục thương binh sau thủ thành' },
  { id: 'kho_ham_bang', buildingId: 'bld_12_kho_ham_bang', codexId: 'vg_bld_kho_bang', role: 'logistics', category: 'logistics', name: 'Kho Hầm Băng Bảo Quản', sub: 'Hậu Cần', unlockStage: 1, baseCostTl: 480, maxLevel: 10, stackRule: 'Thành: chỉ cần 1 (-50%) • Tiền Đồn: stack trần 5 cấp', effect: 'Giảm 50% hư hỏng lương thực & đặc sản' },
  { id: 'gieng_nuoc', buildingId: 'bld_13_gieng_nuoc', codexId: 'vg_bld_gieng_nuoc', role: 'well', category: 'logistics', name: 'Giếng Mạch Ngầm', sub: 'Hậu Cần', unlockStage: 1, baseCostTl: 350, maxLevel: 10, stackRule: 'Cộng dồn theo tổng cấp', effect: '+15 (+5/cấp) nước sạch/giờ ổn định' },
  { id: 'ben_song', buildingId: 'bld_14_ben_song', codexId: 'vg_bld_ben_song', role: 'logistics', category: 'logistics', name: 'Bến Sông & Đóng Thuyền', sub: 'Hậu Cần', unlockStage: 2, baseCostTl: 750, maxLevel: 10, stackRule: 'Mở khóa (chỉ cần 1 công trình)', effect: 'Chế tạo Linh Chu (×2 tốc, ×5 tải)' },
  { id: 'trai_luyen_binh', buildingId: 'bld_17_trai_luyen_binh', codexId: 'vg_bld_trai_tinh_nhue', role: 'military', category: 'military', name: 'Giáo Trường Tinh Nhuệ', sub: 'Quân Sự', unlockStage: 3, baseCostTl: 1400, maxLevel: 10, stackRule: 'Mở khóa (chỉ cần 1 công trình)', effect: 'Mở Huấn Luyện Tinh Nhuệ Lv.1–10 (±10%)' },
  { id: 'lo_tinh_luyen', buildingId: 'bld_18_lo_tinh_luyen', codexId: 'vg_bld_lo_tinh_luyen', role: 'refining', category: 'production', name: 'Lò Tinh Luyện & Rèn Ngọc', sub: 'Sản Xuất', unlockStage: 1, baseCostTl: 700, maxLevel: 10, stackRule: 'Cộng dồn tốc độ (-10%/cấp, trần 5 cấp = -50%)', effect: 'Tinh chế 22 thô → 44 đặc sản thương mại' },
  { id: 'ruong_lua', buildingId: 'agr_01_ruong_lua', codexId: 'vg_bld_ruong_lua', fallbackCodexId: 'vg_raw_01_lua_gao', role: 'farm_grain', category: 'agri', name: 'Linh Điền Ruộng Lúa', sub: 'Nông Nghiệp', unlockStage: 1, baseCostTl: 320, maxLevel: 10, stackRule: 'Cộng dồn toàn phần', effect: '+18 Lương & Lúa Gạo/giờ (Nhóm Tinh Bột • nhân theo Cấp Đất/Nước)' },
  { id: 'vuon_linh_qua', buildingId: 'agr_02_vuon_linh_qua', codexId: 'vg_bld_vuon_linh_qua', fallbackCodexId: 'vg_raw_07_linh_nhan_qua', role: 'farm_fruit', category: 'agri', name: 'Vườn Rau & Linh Quả', sub: 'Nông Nghiệp', unlockStage: 1, baseCostTl: 380, maxLevel: 10, stackRule: 'Cộng dồn toàn phần', effect: '+14 Rau & Linh Nhân Quả/giờ (Nhóm Rau + Cộng hưởng Linh Quả -15 Bất An)' },
  { id: 'trai_gia_suc', buildingId: 'agr_03_trai_gia_suc', codexId: 'vg_bld_trai_gia_suc', fallbackCodexId: 'vg_raw_03_gia_suc', role: 'ranch_livestock', category: 'agri', name: 'Trại Chăn Nuôi Gia Súc', sub: 'Chăn Nuôi', unlockStage: 1, baseCostTl: 420, maxLevel: 10, stackRule: 'Cộng dồn toàn phần', effect: '+16 Thịt Gia Súc & Đạm/giờ (Nhóm Đạm • tiêu Nước Sạch)' },
].map((f) => Object.freeze(f)));

export const FACILITY_STAGE_META = Object.freeze({
  1: Object.freeze({ stage: 1, title: 'Stage 1 • Khai Quốc', short: 'Stage 1', days: 'Ngày 1–3' }),
  2: Object.freeze({ stage: 2, title: 'Stage 2 • Thương Đạo', short: 'Stage 2', days: 'Ngày 4–6' }),
  3: Object.freeze({ stage: 3, title: 'Stage 3 • Tinh Nhuệ', short: 'Stage 3', days: 'Ngày 7–9' }),
});

export const FACILITY_CATEGORY_FILTERS = Object.freeze([
  Object.freeze({ id: 'all', label: 'Tất Cả' }),
  Object.freeze({ id: 'agri', label: 'Nông & Chăn' }),
  Object.freeze({ id: 'defense', label: 'Phòng Thủ' }),
  Object.freeze({ id: 'logistics', label: 'Hậu Cần' }),
  Object.freeze({ id: 'civic', label: 'Đời Sống' }),
  Object.freeze({ id: 'production', label: 'Sản Xuất' }),
  Object.freeze({ id: 'military', label: 'Quân Sự' }),
]);

function normalizeSearchVi(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .trim();
}

/**
 * Filters, sorts, and groups `CIVIC_FACILITIES` cleanly by Stage (1 -> 2 -> 3).
 */
export function filterAndGroupFacilities({
  stageFilter = 'all',
  categoryFilter = 'all',
  searchQuery = '',
  sortBy = 'stage_asc',
  currentStage = 1,
} = {}) {
  const safeStage = Math.max(1, Math.min(4, Math.floor(Number(currentStage) || 1)));
  const cleanStageFilter = String(stageFilter || 'all').trim().toLowerCase();
  const cleanCatFilter = String(categoryFilter || 'all').trim().toLowerCase();
  const cleanQuery = normalizeSearchVi(searchQuery);
  const cleanSort = String(sortBy || 'stage_asc').trim().toLowerCase();

  const stageCounts = { all: CIVIC_FACILITIES.length, unlocked: 0, 1: 0, 2: 0, 3: 0 };
  for (const f of CIVIC_FACILITIES) {
    if (f.unlockStage <= safeStage) stageCounts.unlocked += 1;
    if (Object.hasOwn(stageCounts, f.unlockStage)) stageCounts[f.unlockStage] += 1;
  }

  const stageMatched = CIVIC_FACILITIES.filter((f) => {
    if (cleanStageFilter === 'unlocked') return f.unlockStage <= safeStage;
    if (cleanStageFilter === '1' || cleanStageFilter === '2' || cleanStageFilter === '3') {
      return f.unlockStage === Number(cleanStageFilter);
    }
    return true;
  });

  const categoryCounts = { all: stageMatched.length };
  for (const cat of FACILITY_CATEGORY_FILTERS) {
    if (cat.id !== 'all') categoryCounts[cat.id] = 0;
  }
  for (const f of stageMatched) {
    if (Object.hasOwn(categoryCounts, f.category)) categoryCounts[f.category] += 1;
  }

  const filtered = stageMatched.filter((f) => {
    if (cleanCatFilter !== 'all' && f.category !== cleanCatFilter) return false;
    if (cleanQuery) {
      const hay = normalizeSearchVi(`${f.name} ${f.sub} ${f.effect} stage ${f.unlockStage}`);
      if (!hay.includes(cleanQuery)) return false;
    }
    return true;
  });

  const cmpWithinStage = (a, b) => {
    if (cleanSort === 'cost_asc') return a.baseCostTl - b.baseCostTl || a.name.localeCompare(b.name, 'vi');
    if (cleanSort === 'cost_desc') return b.baseCostTl - a.baseCostTl || a.name.localeCompare(b.name, 'vi');
    if (cleanSort === 'name_asc') return a.name.localeCompare(b.name, 'vi');
    return a.baseCostTl - b.baseCostTl || a.name.localeCompare(b.name, 'vi');
  };

  const groups = [];
  for (const stNum of [1, 2, 3]) {
    const stItems = filtered.filter((f) => f.unlockStage === stNum).sort(cmpWithinStage);
    if (stItems.length === 0) continue;
    const meta = FACILITY_STAGE_META[stNum] || { stage: stNum, title: `Stage ${stNum}`, short: `Stage ${stNum}`, days: '' };
    groups.push({
      stage: stNum,
      title: meta.title,
      short: meta.short,
      days: meta.days,
      unlocked: stNum <= safeStage,
      items: stItems,
    });
  }

  const items = groups.flatMap((g) => g.items);
  return {
    items,
    groups,
    stageCounts,
    categoryCounts,
    totalCount: CIVIC_FACILITIES.length,
    matchedCount: items.length,
  };
}

function isFiniteNumericInput(v) {
  if (v === null || v === undefined || typeof v === 'boolean') return false;
  if (typeof v === 'string' && v.trim() === '') return false;
  return Number.isFinite(Number(v));
}

const FACILITY_LOOKUP = new Map();
for (const fac of CIVIC_FACILITIES) {
  FACILITY_LOOKUP.set(fac.id, fac);
  FACILITY_LOOKUP.set(fac.buildingId, fac);
  if (!FACILITY_LOOKUP.has(fac.role)) FACILITY_LOOKUP.set(fac.role, fac);
}

function resolveFacility(facilityId) {
  const key = String(facilityId ?? '').trim();
  return FACILITY_LOOKUP.get(key) || null;
}

function checkFootprintIssues(q, r, level, worldSize, seasonSeed) {
  const cfg = { WORLD_GRID_SIZE: worldSize };
  const footprint = computeCitadelHexes(q, r, level);
  const reasons = [];
  let code = 'VALID';

  for (const hex of footprint) {
    if (hex.q < 0 || hex.q >= worldSize || hex.r < 0 || hex.r >= worldSize) {
      if (code === 'VALID') code = 'CITADEL_OUT_OF_BOUNDS';
      reasons.push(`Ô (${hex.q}, ${hex.r}) vượt biên bản đồ [0..${worldSize - 1}].`);
      continue;
    }
    if (isInsideNoBaseCore(hex.q, hex.r, cfg)) {
      const isSpill = !isInsideNoBaseCore(q, r, cfg);
      if (code === 'VALID') code = isSpill ? 'LV8_SPILLS_INTO_NO_BASE_CORE' : 'NO_BASE_CORE_FORBIDDEN';
      reasons.push(
        isSpill
          ? `Vành ngoài Lv.${level} tại (${hex.q}, ${hex.r}) tràn vào lõi cấm 250×250.`
          : `Ô (${hex.q}, ${hex.r}) nằm trong vùng cấm 250×250 quanh Đế Đô.`,
      );
      continue;
    }
    if (isImperialCapitalHex(hex.q, hex.r, cfg)) {
      if (code === 'VALID') code = 'CAPITAL_HEX_FORBIDDEN';
      reasons.push(`Ô (${hex.q}, ${hex.r}) chồng lấn 169 ô Vạn Giới Thiên Đô.`);
      continue;
    }
    const tile = getTileData(hex.q, hex.r, seasonSeed, cfg);
    if (tile.water) {
      if (code === 'VALID') code = 'WATER_HEX_FORBIDDEN';
      const waterVi = WATER_LABELS_VI[tile.water] || tile.water;
      reasons.push(`Ô (${hex.q}, ${hex.r}) là mặt nước (${waterVi}).`);
    }
  }

  return { footprint, code, reasons };
}

/**
 * Evaluates full Citadel placement/upgrade legality across every hex in its footprint.
 */
export function formatBasePlacementVerdict({
  inNoBaseCore,
  isWater,
  isCapital,
  q,
  r,
  level = 1,
  minDistanceToOther = Infinity,
  worldSize = WORLD_SIZE_DEFAULT,
  existingCitadels = [],
  seasonSeed,
  enforceLv8Reserve = false,
} = {}) {
  const safeLevel = Math.max(1, Math.min(8, Math.floor(Number(level) || 1)));
  const safeWorld = Math.max(WORLD_SIZE_DEFAULT, Math.floor(Number(worldSize) || WORLD_SIZE_DEFAULT));
  const reasons = [];
  let code = 'VALID';
  let footprintCount = (CITADEL_LEVELS[safeLevel] || CITADEL_LEVELS[1]).hexes;
  let lv8Safe = true;

  if (inNoBaseCore === true) {
    code = 'NO_BASE_CORE_FORBIDDEN';
    reasons.push('Nằm trong lõi cấm 250×250 quanh Vạn Giới Thiên Đô.');
  }
  if (isCapital === true) {
    if (code === 'VALID') code = 'CAPITAL_HEX_FORBIDDEN';
    reasons.push('Không thể đặt Thành Chính trên 169 ô Đế Đô.');
  }
  if (isWater === true) {
    if (code === 'VALID') code = 'WATER_HEX_FORBIDDEN';
    reasons.push('Không thể đặt Thành Chính trên ô sông, hồ hoặc biển.');
  }

  const hasCoords = isFiniteNumericInput(q) && isFiniteNumericInput(r);
  if (hasCoords) {
    const iq = Math.trunc(Number(q));
    const ir = Math.trunc(Number(r));
    const footprintCheck = checkFootprintIssues(iq, ir, safeLevel, safeWorld, seasonSeed);
    footprintCount = footprintCheck.footprint.length;
    if (footprintCheck.reasons.length > 0) {
      if (code === 'VALID') code = footprintCheck.code;
      reasons.push(...footprintCheck.reasons);
    }

    const lv8Check = safeLevel === 8
      ? footprintCheck
      : checkFootprintIssues(iq, ir, 8, safeWorld, seasonSeed);
    lv8Safe = lv8Check.reasons.length === 0;
    if (enforceLv8Reserve && !lv8Safe && safeLevel < 8 && reasons.length === 0) {
      code = lv8Check.code;
      reasons.push(...lv8Check.reasons);
    }

    if (Array.isArray(existingCitadels)) {
      for (const other of existingCitadels) {
        if (!other || other.ignoreSelf) continue;
        if (!isFiniteNumericInput(other.center_q ?? other.q) || !isFiniteNumericInput(other.center_r ?? other.r)) continue;
        const oq = Number(other.center_q ?? other.q);
        const or = Number(other.center_r ?? other.r);
        const d = hexDistance(iq, ir, oq, or);
        if (d < MIN_CITADEL_SPACING) {
          if (code === 'VALID') code = 'TOO_CLOSE_TO_CITADEL';
          reasons.push(`Cách thành khác (${oq}, ${or}) chỉ ${d} ô (< ${MIN_CITADEL_SPACING} ô tối thiểu).`);
          break;
        }
      }
    }
  }

  if (isFiniteNumericInput(minDistanceToOther) && Number(minDistanceToOther) < MIN_CITADEL_SPACING) {
    if (code === 'VALID') code = 'TOO_CLOSE_TO_CITADEL';
    reasons.push(`Khoảng cách tới thành gần nhất < ${MIN_CITADEL_SPACING} ô.`);
  }

  const allowed = reasons.length === 0;
  let label = 'Hợp Lệ Đặt Thành Chính';
  if (!allowed) {
    label = reasons[0];
  } else if (!lv8Safe) {
    label = 'Hợp lệ hiện tại (Cảnh báo: Lv.8 sẽ chạm vùng cấm)';
  }

  return {
    allowed,
    code,
    label,
    tone: allowed ? 'jade' : 'danger',
    reasons,
    footprintCount,
    lv8Safe,
  };
}

/**
 * Validates building one of the 4 tile facilities (`slotIndex 0..3`) on a territory hex.
 */
export function validateTileFacilityBuild({
  slotIndex,
  facilityId,
  existingSlots = [],
  currentStage = 1,
} = {}) {
  if (!isFiniteNumericInput(slotIndex)) {
    return {
      valid: false,
      code: 'INVALID_SLOT_INDEX',
      reason: 'Mỗi ô lãnh thổ chỉ có 4 vị trí công trình (Ô 1–4 / index 0..3).',
      facility: null,
      slotIndex: slotIndex ?? null,
    };
  }
  const slot = Number(slotIndex);
  if (!Number.isInteger(slot) || slot < 0 || slot > 3) {
    return {
      valid: false,
      code: 'INVALID_SLOT_INDEX',
      reason: 'Mỗi ô lãnh thổ chỉ có 4 vị trí công trình (Ô 1–4 / index 0..3).',
      facility: null,
      slotIndex: slotIndex ?? null,
    };
  }

  const facility = resolveFacility(facilityId);
  if (!facility) {
    return {
      valid: false,
      code: 'UNKNOWN_FACILITY',
      reason: `Không tìm thấy công trình "${String(facilityId ?? '')}".`,
      facility: null,
      slotIndex: slot,
    };
  }

  const stage = Math.max(1, Math.min(4, Math.floor(Number(currentStage) || 1)));
  if (stage < facility.unlockStage) {
    return {
      valid: false,
      code: 'STAGE_LOCKED',
      reason: `${facility.name} mở khóa tại Stage ${facility.unlockStage} (hiện tại Stage ${stage}).`,
      facility,
      slotIndex: slot,
    };
  }

  const slotsArr = Array.isArray(existingSlots) ? existingSlots : [];
  const occupied = slotsArr.find((entry) => {
    if (!entry) return false;
    const idx = Number(entry.slotIndex ?? entry.slot_index);
    return Number.isInteger(idx) && idx === slot && (entry.facilityId || entry.buildingId || entry.building_id);
  });
  if (occupied) {
    const occFac = resolveFacility(occupied.facilityKey || occupied.facilityId || occupied.buildingId || occupied.building_id);
    return {
      valid: false,
      code: 'SLOT_ALREADY_OCCUPIED',
      reason: `Ô ${slot + 1} đã xây công trình (${occFac?.name || occupied.name || 'Hạng mục hiện có'}).`,
      facility,
      slotIndex: slot,
    };
  }

  return {
    valid: true,
    code: 'VALID',
    reason: `Sẵn sàng xây ${facility.name} tại Ô ${slot + 1}.`,
    facility,
    slotIndex: slot,
  };
}

function collectNormalizedFacilities(citadel, facilitiesArr) {
  const map = new Map();
  const add = (q, r, entry) => {
    const iq = Math.trunc(Number(q));
    const ir = Math.trunc(Number(r));
    if (!Number.isFinite(iq) || !Number.isFinite(ir)) return;
    const slotIndex = Number(entry.slotIndex ?? entry.slot_index ?? entry.slot ?? 0);
    if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex > 3) return;
    const facKey = String(entry.facilityKey || entry.facilityId || entry.buildingId || entry.building_id || '').trim();
    if (!facKey) return;
    const meta = resolveFacility(facKey);
    const key = `${iq},${ir}:${slotIndex}`;
    map.set(key, {
      q: iq,
      r: ir,
      slotIndex,
      facilityId: meta?.id || facKey,
      buildingId: meta?.buildingId || String(entry.buildingId || entry.building_id || facKey),
      name: entry.name || meta?.name || 'Công Trình',
      level: Math.max(1, Math.floor(Number(entry.level ?? entry.buildingLevel ?? 1) || 1)),
      role: entry.role || entry.slotRole || meta?.role || null,
    });
  };
  const tilesObj = citadel?.buildingsJson?.tiles || citadel?.buildings_json?.tiles || null;
  if (tilesObj && typeof tilesObj === 'object') {
    for (const [k, list] of Object.entries(tilesObj)) {
      if (!Array.isArray(list)) continue;
      const parts = String(k).split(',');
      if (parts.length !== 2) continue;
      for (const item of list) {
        if (item && typeof item === 'object') add(parts[0], parts[1], item);
      }
    }
  }
  if (Array.isArray(facilitiesArr)) {
    for (const f of facilitiesArr) {
      if (f && typeof f === 'object') add(f.q, f.r, f);
    }
  }
  return [...map.values()];
}

function computeCivicSummary(citadel, facilities, centerTile, warehouse = null) {
  const lv = Math.max(1, Math.min(8, Math.floor(Number(citadel?.level || 1))));
  const levelPressure = 10 + (lv - 1) * 5;
  let secLv = 0;
  let entLv = 0;
  let prodLv = 0;
  let tradeLv = 0;
  let wellLv = 0;
  let iceVaultLv = 0;
  let grainLv = 0;
  let fruitLv = 0;
  let livestockLv = 0;

  for (const f of facilities || []) {
    if (!f) continue;
    const facId = String(f.facilityId || f.buildingId || f.building_id || '');
    const facMeta = resolveFacility(facId || f.slotRole || f.role);
    const role = f.role || f.slotRole || facMeta?.role;
    const bLv = Math.max(1, Math.floor(Number(f.level ?? f.buildingLevel ?? 1) || 1));
    if (role === 'security') secLv += bLv;
    else if (role === 'entertainment') entLv += bLv;
    else if (facId === 'san_xuat' || facId === 'bld_08_san_xuat' || (!facId && role === 'production')) prodLv += bLv;
    else if (role === 'trade') tradeLv += bLv;
    else if (role === 'well' || facId === 'gieng_nuoc' || facId === 'bld_13_gieng_nuoc') wellLv += bLv;
    else if (facId === 'kho_ham_bang' || facId === 'bld_12_kho_ham_bang') iceVaultLv += bLv;
    else if (role === 'farm_grain' || facId === 'ruong_lua' || facId === 'agr_01_ruong_lua') grainLv += bLv;
    else if (role === 'farm_fruit' || facId === 'vuon_linh_qua' || facId === 'agr_02_vuon_linh_qua') fruitLv += bLv;
    else if (role === 'ranch_livestock' || facId === 'trai_gia_suc' || facId === 'agr_03_trai_gia_suc') livestockLv += bLv;
  }

  let foodGroups;
  let hasSpiritFruit;
  if (citadel && citadel.foodGroups !== undefined && citadel.foodGroups !== null) {
    foodGroups = Math.max(0, Math.min(3, Math.floor(Number(citadel.foodGroups))));
    hasSpiritFruit = Boolean(citadel.hasSpiritFruit);
  } else {
    const rawMap = warehouse?.raw || warehouse?.items || {};
    const refMap = warehouse?.refined || warehouse?.items || {};
    const hasGrain = grainLv > 0 || Number(rawMap.raw_01_lua_gao || 0) > 0 || Number(rawMap.raw_02_ngo_lua_mach || 0) > 0 || Number(refMap.ref_01_luong_kho || 0) > 0 || Number(refMap.ref_06_bot_mi_tinh || 0) > 0;
    const hasVeg = fruitLv > 0 || Number(rawMap.raw_05_rau_xanh || 0) > 0 || Number(rawMap.raw_07_linh_nhan_qua || 0) > 0 || Number(refMap.ref_03_khau_phan || 0) > 0;
    const hasProtein = livestockLv > 0 || Number(rawMap.raw_03_gia_suc || 0) > 0 || Number(rawMap.raw_04_gia_cam || 0) > 0 || Number(rawMap.raw_06_ca_thuy_san || 0) > 0 || Number(refMap.ref_02_thit_muoi || 0) > 0 || Number(refMap.ref_07_ca_muoi || 0) > 0;
    foodGroups = (hasGrain ? 1 : 0) + (hasVeg ? 1 : 0) + (hasProtein ? 1 : 0);
    hasSpiritFruit = fruitLv > 0 || Number(rawMap.raw_07_linh_nhan_qua || 0) > 0 || Number(refMap.ref_14_ruou_linh_qua || 0) > 0;
  }
  const nutritionUnrestReduction = foodGroups >= 3 ? (hasSpiritFruit ? 15 : 5) : 0;

  const rawUnrest = levelPressure + prodLv * 2 - secLv * 6 - entLv * 5 - nutritionUnrestReduction;
  const unrest = Math.max(0, Math.min(100, Math.round(rawUnrest)));
  const stability = 100 - unrest;
  const tradeBonusPct = Math.min(25, tradeLv * 2.5);

  const biome = BIOMES_DATA[centerTile?.biomeId ?? citadel?.biomeId ?? 1] || BIOMES_DATA[1];
  let waterRate = biome.soilScore >= 4 ? 25 : (biome.soilScore >= 2 ? 12 : 5);
  let waterSource = 'Mạch Đất';
  if (centerTile?.water === 'river' || centerTile?.water === 'lake') {
    waterRate = 120;
    waterSource = centerTile.water === 'river' ? 'Sông' : 'Hồ';
  } else if (centerTile?.water === 'oasis') {
    waterRate = 80;
    waterSource = 'Ốc Đảo';
  } else if (wellLv > 0) {
    waterRate = 15 + 5 * wellLv;
    waterSource = 'Giếng Ngầm';
  }
  if (citadel && Number.isFinite(Number(citadel.waterPerHour)) && Number(citadel.waterPerHour) > 0) {
    waterRate = Math.round(Number(citadel.waterPerHour));
  }
  if (citadel?.waterSourceLabel) {
    const rawLbl = String(citadel.waterSourceLabel).trim();
    waterSource = WATER_LABELS_VI[rawLbl.toLowerCase()] || rawLbl;
  }

  const unrestStatus = unrest > 20 ? 'Cảnh Báo Bất An' : (unrest > 10 ? 'Cần Chú Ý' : 'Ổn Định');
  const unrestBadgeTone = unrest > 20 ? 'cinnabar' : (unrest > 10 ? 'gold' : 'jade');
  const unrestMetricTone = unrest > 20 ? 'danger' : (unrest > 10 ? 'gold' : 'jade');

  return {
    unrest,
    stability,
    tradeBonusPct,
    hasChaosRisk: unrest > 20,
    hasSecurityChaosPenalty: secLv === 0 || unrest >= 60,
    unrestStatus,
    unrestBadgeTone,
    unrestMetricTone,
    foodGroups,
    hasSpiritFruit,
    waterRate,
    waterSource,
    iceVaultLv,
    grainLv,
    fruitLv,
    livestockLv,
    farmCount: grainLv + fruitLv + livestockLv,
  };
}

/**
 * Mirrors backend `evaluateCitadelUpgradeReadiness` cleanly for Guest Preview & fallback rendering.
 */
export function evaluateClientCitadelUpgradeReadiness(state = {}) {
  const citadel = state?.citadel || null;
  if (!citadel) {
    return {
      canUpgrade: false,
      currentLevel: 0,
      targetLevel: 1,
      nextStageCountdownSec: Number(state?.stageTimeline?.nextStageCountdownSec || 0),
      nextStageUnlockAt: state?.stageTimeline?.nextStageUnlockAt || null,
      checks: [],
    };
  }
  const currentLevel = Math.max(1, Math.min(8, Math.floor(Number(citadel.level || 1))));
  const stage = Math.max(1, Math.min(4, Math.floor(Number(state.currentStage || state.stageTimeline?.currentStage || 1))));
  const timeline = state.stageTimeline || null;
  const baseNextCountdown = Math.max(0, Math.ceil(Number(timeline?.nextStageCountdownSec || 0)));
  const baseNextUnlockAt = timeline?.nextStageUnlockAt || null;

  if (currentLevel >= 8) {
    return {
      canUpgrade: false,
      currentLevel: 8,
      targetLevel: null,
      nextStageCountdownSec: baseNextCountdown,
      nextStageUnlockAt: baseNextUnlockAt,
      checks: [],
    };
  }

  const targetLevel = currentLevel + 1;
  const req = CLIENT_CITADEL_UPGRADE_REQUIREMENTS[targetLevel];
  const facilities = collectNormalizedFacilities(citadel, state.facilities);
  const facCountById = new Map();
  for (const f of facilities) {
    facCountById.set(f.buildingId, (facCountById.get(f.buildingId) || 0) + 1);
  }

  const centerTile = getTileData(citadel.center_q ?? 296, citadel.center_r ?? 558, state.seasonSeed);
  const civic = computeCivicSummary(citadel, facilities, centerTile, state.warehouse);
  const availableTl = Math.max(
    0,
    Math.floor(
      Number(state.economy?.pureTl ?? state.player?.tri_linh ?? 0)
      + Number(state.economy?.pvpLootTl ?? state.player?.pvp_spoils_tl ?? 0),
    ),
  );
  const inv = {
    ...(citadel.inventory_json || {}),
    ...(state.warehouse?.items || {}),
    ...(state.warehouse?.refined || {}),
  };

  let reqStageUnlockAt = baseNextUnlockAt;
  let reqStageCountdownSec = baseNextCountdown;
  if (stage < req.minStage && timeline) {
    const specificIso = timeline.stageUnlockDates?.[req.minStage]
      || (Array.isArray(timeline.stages) ? timeline.stages.find((s) => s.stage === req.minStage)?.unlockAt : null);
    if (specificIso) {
      const targetMs = Date.parse(specificIso);
      if (Number.isFinite(targetMs)) {
        reqStageUnlockAt = specificIso;
        reqStageCountdownSec = Math.max(0, Math.ceil((targetMs - Date.now()) / 1000));
      }
    }
  }

  const checks = [];
  const stageMet = stage >= req.minStage;
  checks.push({
    key: 'stage',
    category: 'stage',
    label: `Giai đoạn mùa giải (Stage ${req.minStage})`,
    current: stage,
    required: req.minStage,
    met: stageMet,
    ...(!stageMet && reqStageUnlockAt ? { unlockAt: reqStageUnlockAt, countdownSec: reqStageCountdownSec } : {}),
  });

  checks.push({
    key: 'tri_linh',
    category: 'tri_linh',
    label: 'Tri Linh (TL)',
    current: availableTl,
    required: req.triLinh,
    met: availableTl >= req.triLinh,
  });

  for (const [itemId, reqQty] of Object.entries(req.materials || {})) {
    const owned = Math.max(0, Math.floor(Number(inv[itemId] || 0)));
    const met = owned >= reqQty;
    checks.push({
      key: `material:${itemId}`,
      category: 'material',
      label: CLIENT_MATERIAL_NAMES[itemId] || itemId,
      current: owned,
      required: reqQty,
      met,
      ...(!met ? { missingItemId: itemId } : {}),
    });
  }

  for (const group of req.requiredAnyFacilities || []) {
    let matched = 0;
    for (const bId of group.buildingIds) matched += facCountById.get(bId) || 0;
    const met = matched >= group.minCount;
    checks.push({
      key: `facility:${group.key}`,
      category: 'facility',
      label: group.label,
      current: matched,
      required: group.minCount,
      met,
      ...(!met ? { missingBuildingId: group.buildingIds[0] } : {}),
    });
  }

  for (const bId of req.requiredFacilities || []) {
    const built = facCountById.get(bId) || 0;
    const met = built >= 1;
    const facMeta = resolveFacility(bId);
    checks.push({
      key: `facility:${bId}`,
      category: 'facility',
      label: facMeta?.name || bId,
      current: built,
      required: 1,
      met,
      ...(!met ? { missingBuildingId: bId } : {}),
    });
  }

  if (req.minNutritionGroups > 0) {
    checks.push({
      key: 'nutrition_groups',
      category: 'nutrition',
      label: 'Nhóm Dinh Dưỡng',
      current: civic.foodGroups,
      required: req.minNutritionGroups,
      met: civic.foodGroups >= req.minNutritionGroups,
    });
  }
  if (req.requireFruit) {
    const met = Boolean(civic.hasSpiritFruit);
    checks.push({
      key: 'nutrition_fruit',
      category: 'nutrition',
      label: 'Cộng Hưởng Linh Quả',
      current: met ? 1 : 0,
      required: 1,
      met,
      ...(!met ? { missingBuildingId: 'agr_02_vuon_linh_qua' } : {}),
    });
  }
  if (req.minStability > 0) {
    checks.push({
      key: 'stability',
      category: 'stability',
      label: 'Ổn Định Nội Thành',
      current: civic.stability,
      required: req.minStability,
      met: civic.stability >= req.minStability,
    });
  }
  if (req.maxUnrestLevel !== null && req.maxUnrestLevel !== undefined) {
    checks.push({
      key: 'unrest',
      category: 'unrest',
      label: 'Không Bất An Nghiêm Trọng',
      current: civic.unrest,
      required: req.maxUnrestLevel,
      met: civic.unrest <= req.maxUnrestLevel && !civic.hasSecurityChaosPenalty,
    });
  }

  return {
    canUpgrade: checks.every((c) => c.met),
    currentLevel,
    targetLevel,
    nextStageCountdownSec: reqStageCountdownSec,
    nextStageUnlockAt: reqStageUnlockAt,
    checks,
  };
}

/**
 * Filters `CIVIC_FACILITIES` strictly to the specialty's allowed building list
 * (excludes Citadel-only Refinery, Labyrinth, Elite Academy, and Civic Life buildings).
 */
export function getAllowedFacilitiesForOutpost(specialty) {
  const spec = OUTPOST_SPECIALTIES[String(specialty || 'farm_estate').trim()] || OUTPOST_SPECIALTIES.farm_estate;
  const allowSet = new Set(spec.allowedBuildings || []);
  return CIVIC_FACILITIES.filter((f) => allowSet.has(f.buildingId));
}

/**
 * Validates building a specialty-allowed facility on one of an Outpost's 4 slots/hex.
 */
export function validateOutpostTileFacilityBuild({
  specialty = 'farm_estate',
  slotIndex,
  facilityId,
  existingSlots = [],
  currentStage = 1,
} = {}) {
  if (!isFiniteNumericInput(slotIndex)) {
    return { valid: false, code: 'INVALID_SLOT_INDEX', reason: 'Mỗi ô Tiền Đồn chỉ có 4 slot (Ô 1–4).', facility: null };
  }
  const slot = Number(slotIndex);
  if (!Number.isInteger(slot) || slot < 0 || slot > 3) {
    return { valid: false, code: 'INVALID_SLOT_INDEX', reason: 'Mỗi ô Tiền Đồn chỉ có 4 slot (Ô 1–4).', facility: null };
  }
  const facility = resolveFacility(facilityId);
  if (!facility) {
    return { valid: false, code: 'UNKNOWN_FACILITY', reason: 'Công trình không tồn tại.', facility: null };
  }
  const allowed = getAllowedFacilitiesForOutpost(specialty);
  if (!allowed.some((f) => f.buildingId === facility.buildingId)) {
    const specName = OUTPOST_SPECIALTIES[specialty]?.shortName || specialty;
    return {
      valid: false,
      code: 'OUTPOST_SPECIALTY_BUILDING_FORBIDDEN',
      reason: `${facility.name} không được phép xây trong ${specName}.`,
      facility,
    };
  }
  const stage = Math.max(1, Math.min(4, Math.floor(Number(currentStage) || 1)));
  if (stage < facility.unlockStage) {
    return {
      valid: false,
      code: 'STAGE_LOCKED',
      reason: `${facility.name} mở khóa tại Stage ${facility.unlockStage} (hiện tại Stage ${stage}).`,
      facility,
    };
  }
  const occ = (Array.isArray(existingSlots) ? existingSlots : []).find((s) => {
    const idx = Number(s?.slotIndex ?? s?.slot_index);
    return Number.isInteger(idx) && idx === slot && (s.buildingId || s.building_id || s.facilityId);
  });
  if (occ) {
    const occFac = resolveFacility(occ.buildingId || occ.building_id || occ.facilityId);
    if (occFac && occFac.buildingId !== facility.buildingId) {
      return {
        valid: false,
        code: 'SLOT_ALREADY_OCCUPIED',
        reason: `Ô ${slot + 1} đã xây ${occFac.name}.`,
        facility,
      };
    }
    const curLv = Math.max(1, Math.floor(Number(occ.level ?? occ.building_level ?? 1) || 1));
    if (curLv >= (facility.maxLevel || 10)) {
      return { valid: false, code: 'BUILDING_MAX_LEVEL_REACHED', reason: `${facility.name} đã đạt cấp tối đa.`, facility };
    }
  }
  return { valid: true, code: 'VALID', reason: `Sẵn sàng xây ${facility.name} tại Ô ${slot + 1}.`, facility };
}

/**
 * Evaluates Lv.1 -> Lv.3 Outpost upgrade readiness checklist (Stage, Active Status, Tri Linh, Materials).
 */
export function evaluateOutpostUpgradeReadiness(outpost, state = {}) {
  if (!outpost) {
    return { canUpgrade: false, currentLevel: 0, targetLevel: 1, checks: [] };
  }
  const curLv = Math.max(1, Math.min(3, Math.floor(Number(outpost.level || 1))));
  if (curLv >= 3) {
    return { canUpgrade: false, currentLevel: 3, targetLevel: null, checks: [] };
  }
  const targetLv = curLv + 1;
  const req = OUTPOST_LEVELS[targetLv];
  const stage = Math.max(1, Math.min(4, Math.floor(Number(state.currentStage || 1))));
  const isActive = String(outpost.status || 'active') === 'active';
  const availableTl = Math.max(
    0,
    Math.floor(
      Number(state.economy?.pureTl ?? state.player?.tri_linh ?? 0)
      + Number(state.economy?.pvpLootTl ?? state.player?.pvp_spoils_tl ?? 0),
    ),
  );
  const citInv = {
    ...(state.citadel?.inventory_json || {}),
    ...(state.warehouse?.items || {}),
    ...(state.warehouse?.refined || {}),
  };
  const opInv = outpost.inventory_json && typeof outpost.inventory_json === 'object' ? outpost.inventory_json : {};

  const checks = [
    {
      key: 'status',
      category: 'status',
      label: 'Trạng thái Tiền Đồn hoạt động',
      current: isActive ? 1 : 0,
      required: 1,
      met: isActive,
    },
    {
      key: 'stage',
      category: 'stage',
      label: `Giai đoạn mùa giải (Stage ${req.minStage})`,
      current: stage,
      required: req.minStage,
      met: stage >= req.minStage,
    },
    {
      key: 'tri_linh',
      category: 'tri_linh',
      label: 'Tri Linh (TL)',
      current: availableTl,
      required: req.upgradeCostTl,
      met: availableTl >= req.upgradeCostTl,
    },
  ];
  for (const [matId, reqQty] of Object.entries(req.materials || {})) {
    const owned = Math.max(0, Math.floor(Number(citInv[matId] || 0))) + Math.max(0, Math.floor(Number(opInv[matId] || 0)));
    checks.push({
      key: `material:${matId}`,
      category: 'material',
      label: CLIENT_MATERIAL_NAMES[matId] || matId,
      current: owned,
      required: reqQty,
      met: owned >= reqQty,
      ...(owned < reqQty ? { missingItemId: matId } : {}),
    });
  }
  return {
    canUpgrade: checks.every((c) => c.met),
    currentLevel: curLv,
    targetLevel: targetLv,
    costTl: req.upgradeCostTl,
    checks,
  };
}

/**
 * Computes the 40% cumulative material refund preview when dismantling an Outpost.
 */
export function computeOutpostDismantleRefund(outpost) {
  const lv = Math.max(1, Math.min(3, Math.floor(Number(outpost?.level || 1))));
  const invested = {};
  for (let i = 1; i <= lv; i += 1) {
    const mats = OUTPOST_LEVELS[i]?.materials || {};
    for (const [k, qty] of Object.entries(mats)) {
      invested[k] = (invested[k] || 0) + Math.max(0, Math.floor(Number(qty || 0)));
    }
  }
  const refund = {};
  for (const [k, total] of Object.entries(invested)) {
    const r = Math.floor(total * OUTPOST_CONSTANTS.DISMANTLE_REFUND_RATIO);
    if (r > 0) refund[k] = r;
  }
  return refund;
}

function collectNormalizedOutpostFacilities(outpost) {
  const map = new Map();
  const add = (q, r, entry) => {
    const iq = Math.trunc(Number(q));
    const ir = Math.trunc(Number(r));
    if (!Number.isFinite(iq) || !Number.isFinite(ir)) return;
    const slotIndex = Number(entry.slotIndex ?? entry.slot_index ?? entry.slot ?? 0);
    if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex > 3) return;
    const facKey = String(entry.buildingId || entry.building_id || entry.facilityId || entry.facilityKey || '').trim();
    if (!facKey) return;
    const meta = resolveFacility(facKey);
    map.set(`${iq},${ir}:${slotIndex}`, {
      q: iq,
      r: ir,
      slotIndex,
      facilityId: meta?.id || facKey,
      buildingId: meta?.buildingId || facKey,
      name: entry.name || meta?.name || 'Công Trình',
      level: Math.max(1, Math.floor(Number(entry.level ?? entry.building_level ?? entry.buildingLevel ?? 1) || 1)),
    });
  };
  if (outpost?.tiles && typeof outpost.tiles === 'object') {
    for (const [k, list] of Object.entries(outpost.tiles)) {
      if (!Array.isArray(list)) continue;
      const parts = String(k).split(',');
      if (parts.length !== 2) continue;
      for (const item of list) {
        if (item && typeof item === 'object') add(parts[0], parts[1], item);
      }
    }
  }
  if (Array.isArray(outpost?.facilities)) {
    for (const f of outpost.facilities) {
      if (f && typeof f === 'object') add(f.q, f.r, f);
    }
  }
  return [...map.values()];
}

const OUTPOST_UNIT_LABELS = Object.freeze({
  infantry: 'Bộ Binh',
  cavalry: 'Kỵ Binh',
  archer: 'Xạ Binh',
  shield: 'Thuẫn Binh',
  mage: 'Pháp Sư',
  beast_tamer: 'Thuần Thú',
  scout: 'Trinh Sát',
  siege: 'Linh Pháo',
  worker: 'Dân Công',
});

/**
 * Mounts the Citadel & 4-Slot Territory Facility Builder panel inside `#panelSlotCitadel`.
 */
export function mountCitadelPanel(containerEl, ctx = {}) {
  if (!containerEl) return { update() {}, focusOutpost() {}, destroy() {} };

  let state = ctx.state || {};
  let viewMode = 'main';
  let selectedOutpostId = null;
  let selectedOutpostHexKey = null;
  let selectedOutpostSlotIndex = 0;
  let selectedOutpostFacilityId = null;
  const autoConvoyDraftByOutpost = new Map();
  let abandonArmedOutpostId = null;
  let armedDemolishKey = null;
  let armedReplaceKey = null;
  let selectedSlotIndex = 0;
  let selectedFacilityId = 'tuong_thanh'; // Stage 1 unlocked default
  let highlightedFacilityId = null;
  let stageFilter = 'all';
  let categoryFilter = 'all';
  let searchQuery = '';
  let sortBy = 'stage_asc';
  let notice = null;
  let destroyed = false;

  function normalizePersistedAutoConvoy(outpost) {
    const ac = (outpost?.autoConvoy && typeof outpost.autoConvoy === 'object')
      ? outpost.autoConvoy
      : ((outpost?.auto_convoy_json && typeof outpost.auto_convoy_json === 'object') ? outpost.auto_convoy_json : {});
    const safeItems = ac.items && typeof ac.items === 'object' && !Array.isArray(ac.items)
      ? { ...ac.items }
      : {};
    const safeEscortUnits = ac.escortUnits && typeof ac.escortUnits === 'object' && !Array.isArray(ac.escortUnits)
      ? { ...ac.escortUnits }
      : {};
    return {
      enabled: Boolean(ac.enabled),
      intervalHours: OUTPOST_CONSTANTS.AUTO_CONVOY_INTERVALS_HOURS.includes(Number(ac.intervalHours))
        ? Number(ac.intervalHours)
        : 6,
      safetyFloorPct: Math.max(
        OUTPOST_CONSTANTS.AUTO_CONVOY_SAFETY_FLOOR_PCT,
        Math.min(90, Math.floor(Number(ac.safetyFloorPct ?? OUTPOST_CONSTANTS.AUTO_CONVOY_SAFETY_FLOOR_PCT))),
      ),
      direction: String(ac.direction || 'to_citadel') === 'to_outpost' ? 'to_outpost' : 'to_citadel',
      foodQty: Math.max(0, Math.floor(Number(ac.foodQty ?? 80))),
      waterQty: Math.max(0, Math.floor(Number(ac.waterQty ?? 40))),
      workersCount: Math.max(1, Math.floor(Number(ac.workersCount ?? 5))),
      items: safeItems,
      escortUnits: safeEscortUnits,
      wagonsCount: Math.max(0, Math.min(3, Math.floor(Number(ac.wagonsCount ?? 0)))),
      useLinhChu: Boolean(ac.useLinhChu),
    };
  }

  function serializeAutoConvoySnap(ac) {
    return JSON.stringify([
      Boolean(ac.enabled),
      Number(ac.intervalHours),
      Number(ac.safetyFloorPct),
      String(ac.direction),
      Number(ac.foodQty),
      Number(ac.waterQty),
      Number(ac.workersCount),
      ac.items || {},
      ac.escortUnits || {},
      Number(ac.wagonsCount || 0),
      Boolean(ac.useLinhChu),
    ]);
  }

  function getOrInitAutoConvoyDraft(outpost) {
    const oid = String(outpost.outpost_id || '');
    const persisted = normalizePersistedAutoConvoy(outpost);
    const serverSig = serializeAutoConvoySnap(persisted);
    const cached = autoConvoyDraftByOutpost.get(oid);
    if (cached && cached.serverSig === serverSig) {
      return { draft: cached.draft, persisted };
    }
    const freshDraft = {
      ...persisted,
      items: { ...(persisted.items || {}) },
      escortUnits: { ...(persisted.escortUnits || {}) },
    };
    autoConvoyDraftByOutpost.set(oid, { draft: freshDraft, serverSig });
    return { draft: freshDraft, persisted };
  }

  function renderOutpostsView(stage, hasOwnCitadel, citadel, citLv, maxOutposts) {
    const outposts = Array.isArray(state.outposts) ? state.outposts : [];
    const activeCount = outposts.filter((o) => o && String(o.status || 'active') !== 'ruined').length;
    const nodes = [];
    if (notice) nodes.push(makeNoticeBanner(notice.message, notice.tone));

    if (outposts.length === 0) {
      const selHex = state.selectedHex || { q: citadel.center_q, r: citadel.center_r };
      const emptyCard = makePanelCard(
        {
          eyebrow: `HỆ THỐNG TIỀN ĐỒN VIỄN CHINH • ${activeCount}/${maxOutposts}`,
          title: 'Chưa Có Tiền Đồn Nào',
          badgeText: `0 / ${maxOutposts} Tiền Đồn`,
          badgeTone: 'neutral',
        },
        el('p', {
          className: 'ctrl-hint',
          text: 'Chuột phải vào bất kỳ ô đất trống đã mở tầm nhìn (kể cả trong lõi 250×250, cách tâm Đế Đô > 10 ô) để chọn Lập Tiền Đồn. Chi phí: 1.200 TL + 10 Vật Liệu Tường + 10 Gỗ Đóng Xe + ≥ 10 Dân Công.',
        }),
        el(
          'div',
          { className: 'dual-metric-grid tnum' },
          makeMetricTile('Đồn Điền', '+20% Lương/Nước • -30% Hỏng', 'jade'),
          makeMetricTile('Quân Trại', '+50% Đồn trú • +25% DEF Đêm', 'gold'),
          makeMetricTile('Trạm Khoáng', '+60% Kho Thô • -25% Tốc Mỏ', 'azure'),
          makeMetricTile('Trần Theo Thành', `Thành Lv.${citLv || 1} → Tối đa ${maxOutposts}`, ''),
        ),
        hasOwnCitadel && typeof ctx.openDispatchModal === 'function'
          ? el(
              'div',
              { className: 'panel-btn-row' },
              el('button', {
                type: 'button',
                className: 'panel-btn panel-btn--jade',
                dataset: { action: 'outpost-open-found-selected' },
                text: `Lập Tiền Đồn Tại Ô (${selHex.q}, ${selHex.r})`,
                onClick: () => {
                  const tile = getTileData(selHex.q, selHex.r, state.seasonSeed);
                  const biome = BIOMES_DATA[tile.biomeId] || BIOMES_DATA[1];
                  ctx.openDispatchModal({
                    missionType: 'found_outpost',
                    specialty: 'farm_estate',
                    target: { q: selHex.q, r: selHex.r, biomeId: tile.biomeId, title: `${biome.name} (${selHex.q}, ${selHex.r})` },
                  });
                },
              }),
            )
          : null,
      );
      nodes.push(emptyCard);
      return nodes;
    }

    if (!selectedOutpostId || !outposts.some((o) => String(o.outpost_id) === String(selectedOutpostId))) {
      selectedOutpostId = String(outposts[0].outpost_id);
      selectedOutpostHexKey = null;
      selectedOutpostSlotIndex = 0;
      selectedOutpostFacilityId = null;
      abandonArmedOutpostId = null;
    }
    const activeOpIdx = Math.max(0, outposts.findIndex((o) => String(o.outpost_id) === String(selectedOutpostId)));
    const outpost = outposts[activeOpIdx] || outposts[0];
    const oid = String(outpost.outpost_id);
    const opLv = Math.max(1, Math.min(3, Math.floor(Number(outpost.level || 1))));
    const spec = OUTPOST_SPECIALTIES[String(outpost.specialty || 'farm_estate')] || OUTPOST_SPECIALTIES.farm_estate;
    const lvMeta = OUTPOST_LEVELS[opLv] || OUTPOST_LEVELS[1];
    const status = String(outpost.status || 'active').toLowerCase();
    const isRuined = status === 'ruined';
    const isDecaying = status === 'decaying';
    const isActive = status === 'active';
    const isInCore = outpost.isInCore !== undefined
      ? Boolean(outpost.isInCore)
      : isInsideNoBaseCore(Number(outpost.center_q), Number(outpost.center_r));
    const upkeepTl = Number(
      outpost.upkeepTlPerDay
      ?? outpost.specs?.upkeepTlPerDay
      ?? (isInCore ? Math.round(lvMeta.upkeepTlPerDay * 1.3) : lvMeta.upkeepTlPerDay),
    );
    const garrisonCap = Number(
      outpost.specs?.garrisonCap
      ?? (spec.id === 'supply_fort' ? lvMeta.fortGarrisonCap : lvMeta.garrisonCap),
    );
    const rawCap = Number(
      outpost.specs?.rawCap
      ?? (spec.id === 'mining_camp' ? lvMeta.campRawCap : lvMeta.rawCap),
    );
    const foodCap = Number(outpost.specs?.foodCap ?? lvMeta.foodCap);
    const waterCap = Number(outpost.specs?.waterCap ?? lvMeta.waterCap);
    const defPower = Number(outpost.def_power ?? outpost.specs?.defPower ?? lvMeta.def);
    const hp = Number(outpost.hp ?? lvMeta.hp);
    const maxHp = Number(outpost.max_hp ?? lvMeta.hp);
    const foodStock = Math.max(0, Math.floor(Number(outpost.food_stock || 0)));
    const waterStock = Math.max(0, Math.floor(Number(outpost.water_stock || 0)));
    const visionRadius = getOutpostVisionRadius(outpost);
    const codexId = isRuined ? OUTPOST_CONSTANTS.RUIN_CODEX_ID : spec.codexId;
    const fallbackCodexId = isRuined ? 'vg_bld_thap_trinh_sat' : spec.fallbackCodexId;

    const garrisonMap = outpost.garrison_json && typeof outpost.garrison_json === 'object' ? outpost.garrison_json : {};
    const garrisonEntries = Object.entries(garrisonMap)
      .map(([k, v]) => [k, Math.max(0, Math.floor(Number(v || 0)))])
      .filter(([, v]) => v > 0);
    const garrisonTotal = garrisonEntries.reduce((s, [, v]) => s + v, 0);

    const invMap = outpost.inventory_json && typeof outpost.inventory_json === 'object' ? outpost.inventory_json : {};
    const rawEntries = Object.entries(invMap)
      .filter(([k, v]) => k.startsWith('raw_') && Number(v) > 0)
      .map(([k, v]) => [k, Math.floor(Number(v))]);
    const rawTotal = rawEntries.reduce((s, [, v]) => s + v, 0);

    // 1. Outpost Selector Strip (#1..#4)
    const opSelectorStrip = el(
      'div',
      { className: 'outpost-selector-strip tnum', role: 'group', ariaLabel: 'Chọn Tiền Đồn để quản lý' },
      ...outposts.map((op, idx) => {
        const opSpec = OUTPOST_SPECIALTIES[op.specialty] || OUTPOST_SPECIALTIES.farm_estate;
        const isSel = String(op.outpost_id) === oid;
        const st = String(op.status || 'active');
        return el('button', {
          type: 'button',
          className: `outpost-pill-btn${isSel ? ' is-active' : ''}${st === 'ruined' ? ' is-ruined' : (st === 'decaying' ? ' is-decaying' : '')}`,
          dataset: { selectOutpost: String(op.outpost_id) },
          ariaPressed: String(isSel),
          text: `#${idx + 1} ${op.name || opSpec.shortName} • Lv.${op.level || 1}`,
          onClick: () => {
            selectedOutpostId = String(op.outpost_id);
            selectedOutpostHexKey = null;
            selectedOutpostSlotIndex = 0;
            selectedOutpostFacilityId = null;
            abandonArmedOutpostId = null;
            render();
          },
        });
      }),
    );
    nodes.push(opSelectorStrip);

    // 2. Selected Outpost Overview Card
    const statusLabel = isRuined ? 'Phế Tích' : (isDecaying ? 'Suy Tàn (-50%)' : 'Hoạt Động');
    const statusTone = isRuined ? 'cinnabar' : (isDecaying ? 'gold' : 'jade');
    const overviewCard = makePanelCard(
      {
        eyebrow: `TIỀN ĐỒN #${activeOpIdx + 1} • (${outpost.center_q}, ${outpost.center_r}) • ${spec.shortName.toUpperCase()}`,
        title: `${outpost.name || spec.name} Lv.${opLv}`,
        iconNode: makeSpriteThumb(codexId, outpost.name || spec.name, { size: 44, fallbackCodexId }),
        badgeText: statusLabel,
        badgeTone: statusTone,
      },
      isInCore
        ? makeNoticeBanner(`+30% Bảo trì Lõi 250×250 • Phí duy trì: ${formatViNumber(upkeepTl)} TL/ngày`, 'gold')
        : null,
      makeNoticeBanner(`${spec.name}: ${spec.buffSummary}`, isRuined ? 'danger' : 'jade'),
      el(
        'div',
        { className: 'dual-metric-grid tnum' },
        makeMetricTile('Lương Cục Bộ', `${formatViNumber(foodStock)} / ${formatViNumber(foodCap)}t`, 'jade'),
        makeMetricTile('Nước Cục Bộ', `${formatViNumber(waterStock)} / ${formatViNumber(waterCap)}t`, 'azure'),
        makeMetricTile('Kho Nguyên Liệu Thô', `${formatViNumber(rawTotal)} / ${formatViNumber(rawCap)}`, 'gold'),
        makeMetricTile('Quân Đồn Trú', `${formatViNumber(garrisonTotal)} / ${formatViNumber(garrisonCap)}`, ''),
        makeMetricTile('Phòng Thủ / HP', `${formatViNumber(defPower)} DEF • ${formatViNumber(hp)}/${formatViNumber(maxHp)}`, ''),
        makeMetricTile('Bảo Trì / Tầm Nhìn', `${formatViNumber(upkeepTl)} TL/ng • ${visionRadius} Ô`, isInCore ? 'gold' : ''),
      ),
      rawEntries.length > 0
        ? el(
            'div',
            { className: 'tag-flow tnum' },
            ...rawEntries.slice(0, 6).map(([rk, qty]) => el('span', {
              className: 'res-chip',
              text: `${RAW_RESOURCE_NAMES[rk] || rk}: ${formatViNumber(qty)}`,
            })),
          )
        : null,
      garrisonEntries.length > 0
        ? el(
            'div',
            { className: 'tag-flow tnum' },
            ...garrisonEntries.map(([uk, qty]) => el('span', {
              className: 'res-chip res-chip--demand',
              text: `${OUTPOST_UNIT_LABELS[uk] || uk}: ${formatViNumber(qty)}`,
            })),
          )
        : el('p', { className: 'ctrl-hint', text: 'Chưa có quân đồn trú — bấm Điều Quân Đồn Trú hoặc Cử Đoàn Tiếp Tế.' }),
      el(
        'div',
        { className: 'panel-btn-row' },
        el('button', {
          type: 'button',
          className: 'panel-btn panel-btn--ghost panel-btn--sm',
          dataset: { action: 'outpost-focus-map' },
          text: `Xem Trên Map (${outpost.center_q}, ${outpost.center_r})`,
          onClick: () => ctx.onAction?.('focus_hex', { q: Number(outpost.center_q), r: Number(outpost.center_r), zoom: 24 }),
        }),
      ),
    );
    nodes.push(overviewCard);

    // 3. Lv.1 -> Lv.3 Upgrade Card & Checklist
    const upReadiness = evaluateOutpostUpgradeReadiness(outpost, state);
    const upChecks = upReadiness.checks || [];
    const upMetCount = upChecks.filter((c) => c.met).length;
    const upgradeCard = makePanelCard(
      {
        eyebrow: `MỞ RỘNG LÃNH THỔ TIỀN ĐỒN • ${lvMeta.hexes}/3 Ô`,
        title: opLv >= 3 ? 'Đã Đạt Cấp Tối Đa Lv.3' : `Nâng Cấp Lv.${opLv} → Lv.${opLv + 1}`,
        badgeText: opLv >= 3 ? 'Tối Đa (12 Slot)' : `${upMetCount}/${upChecks.length} Đạt`,
        badgeTone: opLv >= 3 || upReadiness.canUpgrade ? 'jade' : 'gold',
      },
      opLv < 3
        ? el(
            'div',
            { className: 'upgrade-checklist', dataset: { outpostUpgradeTarget: String(opLv + 1) } },
            el(
              'div',
              { className: 'upgrade-check-list' },
              ...upChecks.map((c) => {
                const prog = c.category === 'stage'
                  ? `(S${c.current}/S${c.required})`
                  : c.category === 'tri_linh'
                    ? `(${formatViNumber(c.current)}/${formatViNumber(c.required)} TL)`
                    : c.category === 'status'
                      ? (c.met ? '(Hoạt Động)' : '(Không Hoạt Động)')
                      : `(${formatViNumber(c.current)}/${formatViNumber(c.required)})`;
                return el(
                  'div',
                  { className: `upgrade-check-row ${c.met ? 'is-met' : 'is-unmet'}` },
                  el(
                    'span',
                    { className: 'upgrade-check-left' },
                    el('span', { className: 'upgrade-check-mark', ariaHidden: 'true', text: c.met ? '✓' : '✕' }),
                    el('span', { className: 'upgrade-check-label', text: c.label }),
                  ),
                  el('span', { className: 'upgrade-check-progress tnum', text: prog }),
                );
              }),
            ),
          )
        : makeNoticeBanner('Tiền Đồn đã mở tối đa 3 ô lục giác (12 slot công trình).', 'jade'),
      opLv < 3
        ? el(
            'div',
            { className: 'panel-btn-row' },
            el('button', {
              type: 'button',
              className: 'panel-btn panel-btn--gold',
              disabled: !upReadiness.canUpgrade,
              dataset: { action: 'outpost-upgrade', outpostId: oid },
              text: upReadiness.canUpgrade
                ? `Nâng Tiền Đồn Lv.${opLv + 1} (${OUTPOST_LEVELS[opLv + 1].hexes} Ô • ${formatViNumber(upReadiness.costTl)} TL)`
                : `Chưa Đủ Điều Kiện Lv.${opLv + 1} (${upMetCount}/${upChecks.length})`,
              onClick: async () => {
                if (!upReadiness.canUpgrade) return;
                const res = await ctx.onAction?.('outpost_upgrade', { outpostId: oid });
                if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
                render();
              },
            }),
          )
        : null,
    );
    nodes.push(upgradeCard);

    // 4. 4-Slot Building Picker (Strictly Filtered to Specialty Allowlist)
    const opFootprint = Array.isArray(outpost.hexes) && outpost.hexes.length > 0
      ? outpost.hexes.map((h) => ({ q: Math.trunc(Number(h.q)), r: Math.trunc(Number(h.r)) }))
      : computeOutpostHexes(Number(outpost.center_q), Number(outpost.center_r), opLv);
    const opFacilities = collectNormalizedOutpostFacilities(outpost);
    if (!selectedOutpostHexKey || !opFootprint.some((h) => `${h.q},${h.r}` === selectedOutpostHexKey)) {
      selectedOutpostHexKey = `${opFootprint[0].q},${opFootprint[0].r}`;
    }
    const [activeHexQ, activeHexR] = selectedOutpostHexKey.split(',').map(Number);
    const activeTileSlots = opFacilities.filter((f) => f.q === activeHexQ && f.r === activeHexR);

    const allowedFacs = getAllowedFacilitiesForOutpost(spec.id);
    if (!selectedOutpostFacilityId || !allowedFacs.some((f) => f.buildingId === selectedOutpostFacilityId || f.id === selectedOutpostFacilityId)) {
      selectedOutpostFacilityId = allowedFacs[0]?.buildingId || 'agr_01_ruong_lua';
    }
    const chosenOpFac = resolveFacility(selectedOutpostFacilityId) || allowedFacs[0];
    const opBuildCheck = validateOutpostTileFacilityBuild({
      specialty: spec.id,
      slotIndex: selectedOutpostSlotIndex,
      facilityId: chosenOpFac?.buildingId,
      existingSlots: activeTileSlots,
      currentStage: stage,
    });

    const opHexStrip = el(
      'div',
      { className: 'hex-selector-strip tnum', role: 'group', ariaLabel: 'Chọn ô lục giác Tiền Đồn' },
      ...opFootprint.map((h, idx) => {
        const hk = `${h.q},${h.r}`;
        const cnt = opFacilities.filter((f) => f.q === h.q && f.r === h.r).length;
        const isSel = hk === selectedOutpostHexKey;
        return el('button', {
          type: 'button',
          className: `hex-chip-btn${isSel ? ' is-active' : ''}${cnt > 0 ? ' is-built' : ''}`,
          dataset: { outpostHexKey: hk },
          text: idx === 0 ? `Tâm (${h.q},${h.r}) [${cnt}/4]` : `Ô #${idx + 1} (${h.q},${h.r}) [${cnt}/4]`,
          onClick: () => {
            selectedOutpostHexKey = hk;
            render();
          },
        });
      }),
    );

    const opSlotButtons = [0, 1, 2, 3].map((idx) => {
      const occ = activeTileSlots.find((s) => Number(s.slotIndex) === idx);
      const fac = occ ? resolveFacility(occ.buildingId || occ.facilityId) : null;
      const thumb = fac?.codexId ? makeSpriteThumb(fac.codexId, fac.name, { size: 26, fallbackCodexId: fac.fallbackCodexId }) : null;
      return el(
        'button',
        {
          type: 'button',
          className: `slot-btn${selectedOutpostSlotIndex === idx ? ' is-active' : ''}${occ ? ' is-occupied' : ''}`,
          dataset: { outpostSlotIdx: String(idx) },
          onClick: () => {
            selectedOutpostSlotIndex = idx;
            render();
          },
        },
        el(
          'div',
          { className: 'slot-btn-head' },
          thumb,
          el(
            'div',
            { className: 'slot-btn-meta-col' },
            el('span', { className: 'slot-btn-idx tnum', text: `Ô ${idx + 1}` }),
            el('span', { className: 'slot-btn-sub tnum', text: occ ? `Lv.${occ.level || 1}` : 'Trống' }),
          ),
        ),
        el('strong', { className: 'slot-btn-name', text: fac ? fac.name : 'Trống' }),
      );
    });

    const opFacSelect = el(
      'select',
      {
        id: 'outpostFacilitySelect',
        className: 'panel-select',
        ariaLabel: 'Chọn công trình được phép xây tại Tiền Đồn',
        onChange: (ev) => {
          selectedOutpostFacilityId = String(ev.target.value);
          render();
        },
      },
      ...allowedFacs.map((f) => el('option', {
        value: f.buildingId,
        selected: f.buildingId === chosenOpFac?.buildingId ? 'selected' : null,
        text: `${f.name} • ${formatViNumber(f.baseCostTl)} TL${f.unlockStage > stage ? ` (Khóa S${f.unlockStage})` : ''}`,
      })),
    );
    if (chosenOpFac) opFacSelect.value = chosenOpFac.buildingId;

    const opOccEntry = activeTileSlots.find((s) => Number(s.slotIndex) === selectedOutpostSlotIndex) || null;
    const opOccFac = opOccEntry ? resolveFacility(opOccEntry.buildingId || opOccEntry.facilityId) : null;
    const opOccLv = opOccEntry ? Math.max(1, Math.floor(Number(opOccEntry.level || 1))) : 0;
    const opDemolishFeeTl = opOccEntry ? computeFacilityDemolishCostTl(opOccFac?.baseCostTl ?? 350, opOccLv) : 0;
    const opIsSameFac = Boolean(opOccFac && chosenOpFac && opOccFac.buildingId === chosenOpFac.buildingId);
    const opIsDiffFac = Boolean(opOccEntry && chosenOpFac && !opIsSameFac);
    const opStageOk = Boolean(chosenOpFac && stage >= chosenOpFac.unlockStage);
    const opMaxLvReached = opIsSameFac && opOccLv >= (chosenOpFac?.maxLevel || 10);
    const opNextLv = opIsSameFac ? Math.min(chosenOpFac?.maxLevel || 10, opOccLv + 1) : 1;
    const opBuildCostTl = chosenOpFac ? Math.round(chosenOpFac.baseCostTl * opNextLv) : 0;
    const opReplaceTotalTl = opDemolishFeeTl + (chosenOpFac ? chosenOpFac.baseCostTl : 0);
    const opSlotActionKey = `op:${oid}:${activeHexQ},${activeHexR}:${selectedOutpostSlotIndex}`;
    const opDemolishArmed = armedDemolishKey === opSlotActionKey;
    const opReplaceArmed = armedReplaceKey === `${opSlotActionKey}:${chosenOpFac?.buildingId || ''}`;

    const opOccupiedBar = opOccEntry && isActive
      ? el(
          'div',
          { className: 'slot-occupied-bar' },
          el(
            'div',
            { className: 'slot-occupied-info' },
            opOccFac?.codexId ? makeSpriteThumb(opOccFac.codexId, opOccFac.name, { size: 24, fallbackCodexId: opOccFac.fallbackCodexId }) : null,
            el(
              'div',
              { className: 'slot-occupied-copy' },
              el('strong', { className: 'tnum', text: `Ô ${selectedOutpostSlotIndex + 1}: ${opOccFac?.name || opOccEntry.name} • Lv.${opOccLv}` }),
              el('span', { className: 'ctrl-hint', text: `Phí gỡ: -${formatViNumber(opDemolishFeeTl)} TL (không hoàn TL cũ)` }),
            ),
          ),
          el(
            'div',
            { className: 'slot-occupied-actions' },
            el('button', {
              type: 'button',
              className: `panel-btn panel-btn--sm ${opDemolishArmed ? 'panel-btn--danger' : 'panel-btn--ghost'}`,
              dataset: { action: 'outpost-facility-demolish', outpostId: oid },
              text: opDemolishArmed ? `Xác Nhận Gỡ (-${formatViNumber(opDemolishFeeTl)} TL)` : `Gỡ (-${formatViNumber(opDemolishFeeTl)} TL)`,
              onClick: async () => {
                if (!opDemolishArmed) {
                  armedDemolishKey = opSlotActionKey;
                  armedReplaceKey = null;
                  render();
                  return;
                }
                armedDemolishKey = null;
                const res = await ctx.onAction?.('outpost_facility_demolish', {
                  outpostId: oid,
                  q: activeHexQ,
                  r: activeHexR,
                  slotIndex: selectedOutpostSlotIndex,
                });
                if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
                render();
              },
            }),
            opDemolishArmed
              ? el('button', {
                  type: 'button',
                  className: 'panel-btn panel-btn--ghost panel-btn--sm',
                  text: 'Hủy',
                  onClick: () => {
                    armedDemolishKey = null;
                    render();
                  },
                })
              : null,
          ),
        )
      : null;

    const opCanSubmit = isActive && chosenOpFac && opStageOk && !opMaxLvReached && (opBuildCheck.valid || opIsDiffFac || opIsSameFac);
    const opActionText = !isActive
      ? 'Tiền Đồn Không Hoạt Động'
      : opMaxLvReached
        ? `Ô ${selectedOutpostSlotIndex + 1} Đã Đạt Tối Đa Lv.${opOccLv}`
        : opIsSameFac
          ? `Nâng Ô ${selectedOutpostSlotIndex + 1} → Lv.${opNextLv} (-${formatViNumber(opBuildCostTl)} TL)`
          : opIsDiffFac
            ? (opReplaceArmed
                ? `Xác Nhận Gỡ & Xây Lại (-${formatViNumber(opReplaceTotalTl)} TL)`
                : `Gỡ & Xây Lại Ô ${selectedOutpostSlotIndex + 1} (-${formatViNumber(opReplaceTotalTl)} TL)`)
            : `Xây Tại Ô ${selectedOutpostSlotIndex + 1} (-${formatViNumber(opBuildCostTl)} TL)`;

    const opBuildCard = makePanelCard(
      {
        eyebrow: `CÔNG TRÌNH TIỀN ĐỒN (${selectedOutpostHexKey}) • ${spec.shortName.toUpperCase()}`,
        title: 'Xây / Gỡ 4 Slot / Lục Giác',
        badgeText: `${activeTileSlots.length}/4 Ô`,
        badgeTone: 'gold',
      },
      opHexStrip,
      el('div', { className: 'slot-grid-4' }, ...opSlotButtons),
      opOccupiedBar,
      el(
        'div',
        { className: 'field-group' },
        el('label', { className: 'field-label', for: 'outpostFacilitySelect', text: `Công Trình Hỗ Trợ (${allowedFacs.length} loại)` }),
        opFacSelect,
        chosenOpFac
          ? el(
              'div',
              { className: 'selected-good-preview' },
              makeSpriteThumb(chosenOpFac.codexId, chosenOpFac.name, { size: 26, fallbackCodexId: chosenOpFac.fallbackCodexId }),
              el(
                'div',
                { className: 'selected-good-copy' },
                el('strong', { className: 'selected-good-title tnum', text: `${chosenOpFac.name} • ${formatViNumber(chosenOpFac.baseCostTl)} TL` }),
                el('p', { className: 'ctrl-hint', text: chosenOpFac.effect }),
                chosenOpFac.stackRule ? el('span', { className: 'stack-rule-chip', text: chosenOpFac.stackRule }) : null,
              ),
            )
          : null,
      ),
      !opStageOk && !opBuildCheck.valid ? makeNoticeBanner(opBuildCheck.reason, 'danger') : null,
      opIsDiffFac && opStageOk
        ? makeNoticeBanner(
            `Thay ${opOccFac?.name || 'công trình cũ'} Lv.${opOccLv} bằng ${chosenOpFac.name} Lv.1: Phí gỡ -${formatViNumber(opDemolishFeeTl)} TL + Xây mới -${formatViNumber(chosenOpFac.baseCostTl)} TL = -${formatViNumber(opReplaceTotalTl)} TL.`,
            'gold',
          )
        : null,
      el(
        'div',
        { className: 'panel-btn-row' },
        el('button', {
          type: 'button',
          className: `panel-btn ${opIsSameFac ? 'panel-btn--jade' : (opReplaceArmed ? 'panel-btn--danger' : 'panel-btn--gold')}`,
          disabled: !opCanSubmit,
          dataset: { action: 'outpost-build', outpostId: oid },
          text: opActionText,
          onClick: async () => {
            if (!opCanSubmit || !chosenOpFac) return;
            if (opIsDiffFac && !opReplaceArmed) {
              armedReplaceKey = `${opSlotActionKey}:${chosenOpFac.buildingId}`;
              armedDemolishKey = null;
              render();
              return;
            }
            armedReplaceKey = null;
            const res = await ctx.onAction?.('outpost_build', {
              outpostId: oid,
              q: activeHexQ,
              r: activeHexR,
              slotIndex: selectedOutpostSlotIndex,
              buildingId: chosenOpFac.buildingId,
              ...(opIsDiffFac ? { replaceExisting: true } : {}),
            });
            if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
            render();
          },
        }),
        opReplaceArmed
          ? el('button', {
              type: 'button',
              className: 'panel-btn panel-btn--ghost panel-btn--sm',
              text: 'Hủy',
              onClick: () => {
                armedReplaceKey = null;
                render();
              },
            })
          : null,
      ),
    );
    nodes.push(opBuildCard);

    // 5. Supply Convoy & Stage 2+ Auto-Convoy Card
    const { draft: acDraft, persisted: persistedAc } = getOrInitAutoConvoyDraft(outpost);
    const autoConvoyUnlocked = stage >= OUTPOST_CONSTANTS.AUTO_CONVOY_MIN_STAGE;

    const acEnabledCheck = el('input', {
      type: 'checkbox',
      id: 'outpostAutoConvoyEnabled',
      checked: acDraft.enabled,
      disabled: !autoConvoyUnlocked || !isActive,
      onChange: (ev) => {
        acDraft.enabled = Boolean(ev.target.checked);
        render();
      },
    });
    const acDirSelect = el(
      'select',
      {
        id: 'outpostAutoConvoyDir',
        className: 'panel-select',
        disabled: !autoConvoyUnlocked || !isActive,
        ariaLabel: 'Hướng tuyến Vận Lương Tự Động',
        onChange: (ev) => {
          acDraft.direction = String(ev.target.value) === 'to_outpost' ? 'to_outpost' : 'to_citadel';
          render();
        },
      },
      el('option', { value: 'to_citadel', selected: acDraft.direction === 'to_citadel' ? 'selected' : null, text: 'Tiền Đồn → Thành Chính (Rút Lương/Quặng)' }),
      el('option', { value: 'to_outpost', selected: acDraft.direction === 'to_outpost' ? 'selected' : null, text: 'Thành Chính → Tiền Đồn (Bơm Tiếp Tế)' }),
    );
    acDirSelect.value = acDraft.direction;

    const acIntervalStrip = el(
      'div',
      { className: 'fac-filter-strip tnum', role: 'group', ariaLabel: 'Chu kỳ Vận Lương Tự Động' },
      ...OUTPOST_CONSTANTS.AUTO_CONVOY_INTERVALS_HOURS.map((hrs) => el('button', {
        type: 'button',
        className: `fac-filter-pill${acDraft.intervalHours === hrs ? ' is-active' : ''}`,
        dataset: { autoConvoyInterval: String(hrs) },
        ariaPressed: String(acDraft.intervalHours === hrs),
        disabled: !autoConvoyUnlocked || !isActive,
        text: `${hrs} giờ`,
        onClick: () => {
          acDraft.intervalHours = hrs;
          render();
        },
      })),
    );

    const acFloorInput = el('input', {
      type: 'number',
      id: 'outpostAutoConvoyFloor',
      className: 'panel-input panel-input--compact tnum',
      min: String(OUTPOST_CONSTANTS.AUTO_CONVOY_SAFETY_FLOOR_PCT),
      max: '90',
      step: '5',
      value: String(acDraft.safetyFloorPct),
      disabled: !autoConvoyUnlocked || !isActive,
      ariaLabel: 'Sàn dự trữ an toàn kho gốc tối thiểu 25 phần trăm',
      onInput: (ev) => {
        const val = Math.floor(Number(ev.target.value) || OUTPOST_CONSTANTS.AUTO_CONVOY_SAFETY_FLOOR_PCT);
        acDraft.safetyFloorPct = Math.max(OUTPOST_CONSTANTS.AUTO_CONVOY_SAFETY_FLOOR_PCT, Math.min(90, val));
      },
    });
    const acFoodInput = el('input', {
      type: 'number',
      className: 'panel-input panel-input--compact tnum',
      min: '0',
      max: String(foodCap),
      step: '10',
      value: String(acDraft.foodQty),
      disabled: !autoConvoyUnlocked || !isActive,
      ariaLabel: 'Số tấn Lương Thực mỗi chuyến tự động',
      onInput: (ev) => { acDraft.foodQty = Math.max(0, Math.floor(Number(ev.target.value) || 0)); },
    });
    const acWaterInput = el('input', {
      type: 'number',
      className: 'panel-input panel-input--compact tnum',
      min: '0',
      max: String(waterCap),
      step: '10',
      value: String(acDraft.waterQty),
      disabled: !autoConvoyUnlocked || !isActive,
      ariaLabel: 'Số tấn Nước Sạch mỗi chuyến tự động',
      onInput: (ev) => { acDraft.waterQty = Math.max(0, Math.floor(Number(ev.target.value) || 0)); },
    });

    const logisticsCard = makePanelCard(
      {
        eyebrow: 'HẬU CẦN & TIẾP TẾ • STAGE 2+ AUTO-CONVOY',
        title: 'Đoàn Tiếp Tế & Vận Lương Tự Động',
        badgeText: persistedAc.enabled ? `Tự Động ${persistedAc.intervalHours}g` : 'Thủ Công',
        badgeTone: persistedAc.enabled ? 'jade' : 'neutral',
      },
      el(
        'div',
        { className: 'panel-btn-row' },
        el('button', {
          type: 'button',
          className: 'panel-btn panel-btn--jade panel-btn--sm',
          disabled: isRuined,
          dataset: { action: 'outpost-convoy-to', outpostId: oid },
          text: 'Cử Đoàn Tiếp Tế',
          onClick: () => {
            if (isRuined) return;
            ctx.openDispatchModal?.({
              missionType: 'supply_convoy',
              fromOutpostId: null,
              toOutpostId: oid,
              target: { q: Number(outpost.center_q), r: Number(outpost.center_r), biomeId: Number(outpost.biome_id || 1), title: `Tiếp Tế → ${outpost.name || spec.name}` },
            });
          },
        }),
        el('button', {
          type: 'button',
          className: 'panel-btn panel-btn--gold panel-btn--sm',
          disabled: !isActive,
          dataset: { action: 'outpost-convoy-back', outpostId: oid },
          text: 'Rút Hàng → Thành',
          onClick: () => {
            if (!isActive || !state.citadel) return;
            ctx.openDispatchModal?.({
              missionType: 'supply_convoy',
              fromOutpostId: oid,
              toOutpostId: null,
              target: { q: Number(state.citadel.center_q), r: Number(state.citadel.center_r), biomeId: Number(state.citadel.biomeId || 1), title: `Chuyển Về ${state.citadel.name || 'Thành Chính'}` },
            });
          },
        }),
        el('button', {
          type: 'button',
          className: 'panel-btn panel-btn--ghost panel-btn--sm',
          disabled: isRuined,
          dataset: { action: 'outpost-garrison-transfer', outpostId: oid },
          text: 'Điều Quân Đồn Trú',
          onClick: () => {
            if (isRuined) return;
            ctx.openDispatchModal?.({
              missionType: 'garrison_transfer',
              fromOutpostId: null,
              toOutpostId: oid,
              target: { q: Number(outpost.center_q), r: Number(outpost.center_r), biomeId: Number(outpost.biome_id || 1), title: `Đồn Trú → ${outpost.name || spec.name}` },
            });
          },
        }),
      ),
      !autoConvoyUnlocked
        ? makeNoticeBanner('Vận Lương Tự Động (Auto-Convoy 6h/12h/24h) mở khóa tại Stage 2 (Ngày 4+).', 'gold')
        : null,
      el(
        'div',
        { className: 'outpost-auto-convoy-box' },
        el('label', { className: 'check-row', for: 'outpostAutoConvoyEnabled' }, acEnabledCheck, el('span', { text: 'Bật Vận Lương Tự Động (giữ lại sàn an toàn ≥ 25% kho gốc)' })),
        el('div', { className: 'field-group' }, el('label', { className: 'field-label', for: 'outpostAutoConvoyDir', text: 'Hướng Tuyến Tự Động' }), acDirSelect),
        el('div', { className: 'field-group' }, el('span', { className: 'field-label', text: 'Chu Kỳ Xuất Đoàn (6h / 12h / 24h)' }), acIntervalStrip),
        el(
          'div',
          { className: 'outpost-inline-inputs tnum' },
          el('label', { className: 'outpost-mini-field' }, el('span', { text: 'Sàn Kho (≥25%)' }), acFloorInput),
          el('label', { className: 'outpost-mini-field' }, el('span', { text: 'Lương/Chuyến' }), acFoodInput),
          el('label', { className: 'outpost-mini-field' }, el('span', { text: 'Nước/Chuyến' }), acWaterInput),
        ),
        el(
          'div',
          { className: 'panel-btn-row' },
          el('button', {
            type: 'button',
            className: 'panel-btn panel-btn--gold panel-btn--sm',
            disabled: !autoConvoyUnlocked || !isActive,
            dataset: { action: 'outpost-auto-convoy', outpostId: oid },
            text: 'Lưu Vận Lương Tự Động',
            onClick: async () => {
              if (!autoConvoyUnlocked || !isActive) return;
              const safeFloor = Math.max(OUTPOST_CONSTANTS.AUTO_CONVOY_SAFETY_FLOOR_PCT, Math.min(90, Math.floor(Number(acDraft.safetyFloorPct || 25))));
              acDraft.safetyFloorPct = safeFloor;
              const res = await ctx.onAction?.('outpost_auto_convoy', {
                outpostId: oid,
                enabled: Boolean(acDraft.enabled),
                intervalHours: acDraft.intervalHours,
                safetyFloorPct: safeFloor,
                direction: acDraft.direction,
                foodQty: acDraft.foodQty,
                waterQty: acDraft.waterQty,
                workersCount: acDraft.workersCount,
                items: { ...(acDraft.items || {}) },
                escortUnits: { ...(acDraft.escortUnits || {}) },
                wagonsCount: acDraft.wagonsCount ?? 0,
                useLinhChu: Boolean(acDraft.useLinhChu),
              });
              if (res?.ok === false) {
                autoConvoyDraftByOutpost.delete(oid);
              }
              if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
              render();
            },
          }),
        ),
      ),
    );
    nodes.push(logisticsCard);

    // 6. Dismantle / Abandon Card (40% Material Refund + Garrison Evacuation)
    const refundMap = computeOutpostDismantleRefund(outpost);
    const refundText = Object.entries(refundMap)
      .map(([k, qty]) => `+${qty} ${CLIENT_MATERIAL_NAMES[k] || k}`)
      .join(', ');
    const isArmed = abandonArmedOutpostId === oid;
    const dismantleCard = makePanelCard(
      {
        eyebrow: 'THU HỒI VẬT LIỆU & DI TẢN ĐỒN TRÚ',
        title: 'Phá Dỡ & Thu Hồi (40%)',
        badgeText: isRuined ? 'Đã Thành Phế Tích' : 'Hoàn 40%',
        badgeTone: 'cinnabar',
      },
      el('p', {
        className: 'ctrl-hint',
        text: isRuined
          ? 'Tiền Đồn đã sụp đổ thành Phế Tích (tự dọn dẹp sau 24 giờ), không thể phá dỡ thu hồi vật liệu.'
          : `Thu hồi 40% vật liệu đã xây (${refundText || 'Vật liệu xây dựng'}) về Thành Chính; toàn bộ quân đồn trú & lương nước còn lại tự động hành quân rút an toàn.`,
      }),
      !isArmed
        ? el(
            'div',
            { className: 'panel-btn-row' },
            el('button', {
              type: 'button',
              className: 'panel-btn panel-btn--danger panel-btn--sm',
              disabled: isRuined,
              dataset: { action: 'outpost-abandon', outpostId: oid },
              text: 'Phá Dỡ & Thu Hồi 40%',
              onClick: () => {
                if (isRuined) return;
                abandonArmedOutpostId = oid;
                render();
              },
            }),
          )
        : el(
            'div',
            { className: 'panel-btn-row' },
            el('button', {
              type: 'button',
              className: 'panel-btn panel-btn--danger panel-btn--sm',
              dataset: { action: 'outpost-abandon-confirm', outpostId: oid },
              text: 'Xác Nhận Phá Dỡ Ngay',
              onClick: async () => {
                abandonArmedOutpostId = null;
                const res = await ctx.onAction?.('outpost_abandon', { outpostId: oid });
                if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
                render();
              },
            }),
            el('button', {
              type: 'button',
              className: 'panel-btn panel-btn--ghost panel-btn--sm',
              text: 'Hủy',
              onClick: () => {
                abandonArmedOutpostId = null;
                render();
              },
            }),
          ),
    );
    nodes.push(dismantleCard);
    return nodes;
  }

  function focusMissingBuilding(buildingId) {
    const fac = resolveFacility(buildingId);
    if (!fac) return false;
    stageFilter = 'all';
    categoryFilter = 'all';
    searchQuery = '';
    selectedFacilityId = fac.id;
    highlightedFacilityId = fac.id;
    const cit = state.citadel;
    if (cit) {
      const citLv = Math.max(1, Math.min(8, Math.floor(Number(cit.level || 1))));
      const footprint = computeCitadelHexes(cit.center_q, cit.center_r, citLv);
      const selHex = state.selectedHex || { q: cit.center_q, r: cit.center_r };
      const inside = footprint.some((h) => h.q === selHex.q && h.r === selHex.r);
      if (!inside) {
        ctx.onAction?.('focus_hex', { q: cit.center_q, r: cit.center_r, zoom: 22 });
      }
    }
    notice = { message: `Đã chọn công trình còn thiếu: ${fac.name} (chọn ô trống và bấm Xây).`, tone: 'gold' };
    render();
    const targetBtn = containerEl.querySelector?.(`[data-facility-id="${fac.id}"]`)
      || containerEl.querySelector?.('#citadelFacilitySelect');
    if (targetBtn && typeof targetBtn.scrollIntoView === 'function') {
      try { targetBtn.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch {}
    }
    return true;
  }

  function render() {
    if (destroyed) return;
    const prevActive = typeof document !== 'undefined' ? document.activeElement : null;
    const restoreSearchFocus = prevActive?.id === 'citadelFacilitySearch';
    const prevSelStart = restoreSearchFocus ? prevActive.selectionStart : null;
    const prevSelEnd = restoreSearchFocus ? prevActive.selectionEnd : null;
    const stage = Math.max(1, Math.min(4, Math.floor(Number(state.currentStage || 1))));
    const stageMaxLv = CITADEL_STAGE_CAP[stage] || 3;
    const hasOwnCitadel = Boolean(state.citadel);
    const citadel = hasOwnCitadel
      ? state.citadel
      : { center_q: 296, center_r: 558, level: 0, name: 'Chưa Đặt Thành Chính' };
    const citLv = hasOwnCitadel ? Math.max(1, Math.min(8, Math.floor(Number(citadel.level || 1)))) : 0;
    const lvMeta = hasOwnCitadel
      ? (CITADEL_LEVELS[citLv] || CITADEL_LEVELS[1])
      : { hexes: 0, garrison: 0, def: 0, aura: 0 };
    const nextLv = hasOwnCitadel ? Math.min(8, citLv + 1) : 1;
    const nextMeta = CITADEL_LEVELS[nextLv] || CITADEL_LEVELS[1];
    const selectedHex = state.selectedHex || { q: citadel.center_q, r: citadel.center_r };
    const selectedTile = getTileData(selectedHex.q, selectedHex.r, state.seasonSeed);

    const footprintHexes = hasOwnCitadel ? computeCitadelHexes(citadel.center_q, citadel.center_r, citLv) : [];
    const inOwnFootprint = footprintHexes.some((h) => h.q === selectedHex.q && h.r === selectedHex.r);
    const allFacilities = collectNormalizedFacilities(hasOwnCitadel ? citadel : null, state.facilities);
    const tileKey = `${selectedHex.q},${selectedHex.r}`;
    const tileSlots = allFacilities.filter((f) => Number(f.q) === selectedHex.q && Number(f.r) === selectedHex.r);
    const upgradeCostTl = Number(citadel.upgradeCostTl ?? citadel.upgrade_cost_tl ?? FALLBACK_UPGRADE_COSTS[nextLv] ?? 600);

    const isCurrentCenter = hasOwnCitadel && selectedHex.q === citadel.center_q && selectedHex.r === citadel.center_r;
    const placementVerdict = formatBasePlacementVerdict({
      q: selectedHex.q,
      r: selectedHex.r,
      level: 1,
      existingCitadels: state.otherCitadels || [],
      seasonSeed: state.seasonSeed,
      enforceLv8Reserve: true,
    });
    const canPlaceAtSelected = placementVerdict.allowed && !isCurrentCenter;

    const upgradeVerdict = formatBasePlacementVerdict({
      q: citadel.center_q,
      r: citadel.center_r,
      level: nextLv,
      seasonSeed: state.seasonSeed,
    });
    const rawServerReadiness = state.upgradeReadiness || citadel.upgradeReadiness || null;
    const readiness = (
      hasOwnCitadel
      && rawServerReadiness
      && Number(rawServerReadiness.currentLevel) === citLv
      && Array.isArray(rawServerReadiness.checks)
    )
      ? rawServerReadiness
      : evaluateClientCitadelUpgradeReadiness(state);
    const stageBlocksUpgrade = nextLv > stageMaxLv;
    const readinessAllows = citLv < 8 ? Boolean(readiness?.canUpgrade) : false;
    const canUpgrade = hasOwnCitadel && citLv < 8 && !stageBlocksUpgrade && upgradeVerdict.allowed && readinessAllows;

    const checks = Array.isArray(readiness?.checks) ? readiness.checks : [];
    const metChecksCount = checks.filter((c) => c.met).length;
    const firstMissingMaterial = checks.find((c) => !c.met && c.missingItemId) || null;
    const firstMissingBuilding = checks.find((c) => !c.met && c.missingBuildingId) || null;

    const upgradeChecklistNode = (hasOwnCitadel && citLv < 8 && checks.length > 0)
      ? el(
          'div',
          { className: 'upgrade-checklist', dataset: { upgradeTarget: String(nextLv) } },
          el(
            'div',
            { className: 'upgrade-checklist-head tnum' },
            el('span', { className: 'upgrade-checklist-title', text: `Điều Kiện Nâng Lv.${citLv} → Lv.${nextLv}` }),
            el('span', {
              className: `status-tag status-tag--${readiness.canUpgrade ? 'jade' : 'gold'}`,
              text: `${metChecksCount}/${checks.length} Đạt`,
            }),
          ),
          el(
            'div',
            { className: 'upgrade-check-list' },
            ...checks.map((c) => {
              let progressText = `(Có ${formatViNumber(c.current)} / Cần ${formatViNumber(c.required)})`;
              let liveCountdownEl = null;
              if (c.category === 'stage') {
                progressText = `(Có S${c.current} / Cần S${c.required})`;
                if (!c.met) {
                  const sec = Number(c.countdownSec ?? readiness.nextStageCountdownSec ?? 0);
                  const unlockAt = c.unlockAt || readiness.nextStageUnlockAt || '';
                  if (sec > 0 || unlockAt) {
                    liveCountdownEl = el('span', {
                      className: 'upgrade-stage-countdown tnum',
                      dataset: unlockAt ? { stageCountdownUntil: unlockAt } : {},
                      text: sec > 0 ? ` • Còn ${formatCompactCountdownSec(sec)}` : '',
                    });
                  }
                }
              } else if (c.category === 'tri_linh') {
                progressText = `(Có ${formatViNumber(c.current)} / Cần ${formatViNumber(c.required)} TL)`;
              } else if (c.category === 'stability') {
                progressText = `(Có ${c.current}% / Cần ${c.required}%)`;
              } else if (c.category === 'unrest') {
                progressText = `(Bất An ${c.current}% / ≤ ${c.required}%)`;
              }
              return el(
                'div',
                {
                  className: `upgrade-check-row ${c.met ? 'is-met' : 'is-unmet'}`,
                  dataset: { checkKey: c.key, checkMet: String(Boolean(c.met)) },
                },
                el(
                  'span',
                  { className: 'upgrade-check-left' },
                  el('span', { className: 'upgrade-check-mark', ariaHidden: 'true', text: c.met ? '✓' : '✕' }),
                  el('span', { className: 'upgrade-check-label', text: c.label }),
                ),
                el(
                  'span',
                  { className: 'upgrade-check-progress tnum' },
                  progressText,
                  liveCountdownEl,
                ),
              );
            }),
          ),
          (firstMissingMaterial || firstMissingBuilding)
            ? el(
                'div',
                { className: 'upgrade-checklist-actions' },
                firstMissingMaterial
                  ? el('button', {
                      type: 'button',
                      className: 'panel-btn panel-btn--jade panel-btn--sm',
                      dataset: {
                        action: 'jump-refine-material',
                        itemId: firstMissingMaterial.missingItemId,
                      },
                      text: 'Đi Tinh Luyện Vật Liệu',
                      onClick: () => {
                        ctx.onAction?.('open_refinery_item', { itemId: firstMissingMaterial.missingItemId });
                      },
                    })
                  : null,
                firstMissingBuilding
                  ? el('button', {
                      type: 'button',
                      className: 'panel-btn panel-btn--ghost panel-btn--sm',
                      dataset: {
                        action: 'jump-missing-building',
                        buildingId: firstMissingBuilding.missingBuildingId,
                      },
                      text: 'Xem Công Trình Thiếu',
                      onClick: () => {
                        focusMissingBuilding(firstMissingBuilding.missingBuildingId);
                      },
                    })
                  : null,
              )
            : null,
        )
      : null;

    const shieldRemainingMs = Math.max(0, Number(state.newbieShieldRemainingMs ?? 0));
    const citadelCenterTile = hasOwnCitadel
      ? getTileData(citadel.center_q, citadel.center_r, state.seasonSeed)
      : selectedTile;
    const civic = computeCivicSummary(citadel, allFacilities, citadelCenterTile, state.warehouse);

    const citCodexId = citLv >= 6 ? 'vg_bld_thanh_lv8' : citLv >= 3 ? 'vg_bld_thanh_lv4' : 'vg_bld_thanh_lv1';
    const citBaseName = citadel.name || 'Thành Chính';
    const ownerTag = hasOwnCitadel && citadel.ownerName ? String(citadel.ownerName).trim() : '';
    const ownerAlreadyInName = ownerTag && citBaseName.toLowerCase().includes(ownerTag.toLowerCase());
    const stageCardTitle = hasOwnCitadel
      ? `${ownerTag && !ownerAlreadyInName ? `${ownerTag} • ` : ''}${citBaseName} Lv.${citLv}`
      : 'Chưa Đặt Thành Chính';
    const stageCard = makePanelCard(
      {
        eyebrow: `STAGE ${stage}/4 • TRẦN LV.${stageMaxLv}${ownerTag ? ` • CHỦ: ${ownerTag.toUpperCase()}` : ''}`,
        title: stageCardTitle,
        iconNode: makeSpriteThumb(citCodexId, stageCardTitle, { size: 44 }),
        badgeText: !hasOwnCitadel
          ? 'Chưa Lập Quốc'
          : shieldRemainingMs > 0
            ? `Khiên Tân Thủ: ${formatDurationMs(shieldRemainingMs)}`
            : 'Hết Khiên Tân Thủ',
        badgeTone: !hasOwnCitadel ? 'gold' : shieldRemainingMs > 0 ? 'jade' : 'neutral',
      },
      el(
        'div',
        { className: 'dual-metric-grid tnum' },
        makeMetricTile('Lãnh Thổ Thành', `${lvMeta.hexes} / 19 Ô`),
        makeMetricTile('Sức Chứa Đồn Trú', `${formatViNumber(lvMeta.garrison)} Lính`),
        makeMetricTile('Phòng Thủ Tường', `${formatViNumber(lvMeta.def)} DEF`),
        makeMetricTile('Vùng Ảnh Hưởng', `${lvMeta.aura} Ô`),
      ),
      el(
        'div',
        { className: 'panel-btn-row' },
        el('button', {
          type: 'button',
          className: 'panel-btn panel-btn--gold',
          disabled: !canUpgrade,
          dataset: { action: 'citadel-upgrade' },
          text: !hasOwnCitadel
            ? 'Hãy Chọn Ô Hợp Lệ & Đặt Thành Chính Trước'
            : citLv >= 8
              ? 'Đã Đạt Cấp Tối Đa Lv.8'
              : stageBlocksUpgrade
                ? `Nâng Lv.${nextLv} (Mở Ở Stage ${nextLv <= 5 ? 2 : nextLv <= 7 ? 3 : 4})`
                : !upgradeVerdict.allowed
                  ? `Bị Chặn Nâng Lv.${nextLv}`
                  : !readinessAllows
                    ? `Chưa Đủ Điều Kiện Nâng Lv.${nextLv} (${metChecksCount}/${checks.length})`
                    : `Nâng Cấp Lv.${nextLv} (${nextMeta.hexes} Ô • ${formatViNumber(upgradeCostTl)} TL)`,
          onClick: async () => {
            if (!canUpgrade) return;
            notice = null;
            if (typeof ctx.onAction === 'function') {
              const res = await ctx.onAction('citadel_upgrade', { targetLevel: nextLv });
              if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
              render();
            }
          },
        }),
        hasOwnCitadel
          ? el('button', {
              type: 'button',
              className: 'panel-btn panel-btn--ghost panel-btn--sm',
              dataset: { action: 'return-home-citadel' },
              text: 'Về Thành Chính',
              onClick: () => ctx.onAction?.('focus_hex', { q: citadel.center_q, r: citadel.center_r, zoom: 22 }),
            })
          : null,
      ),
      upgradeChecklistNode,
    );

    const placementCard = !hasOwnCitadel
      ? makePanelCard(
          {
            eyebrow: `Ô ĐANG CHỌN (${selectedHex.q}, ${selectedHex.r})`,
            title: 'Đặt Thành Chính Lập Quốc',
            badgeText: placementVerdict.allowed ? 'Hợp Lệ' : 'Bị Chặn',
            badgeTone: placementVerdict.allowed ? 'jade' : 'cinnabar',
          },
          makeNoticeBanner(placementVerdict.label, placementVerdict.allowed ? 'jade' : 'danger'),
          el(
            'p',
            { className: 'ctrl-hint' },
            'Quy tắc nghiêm ngặt: Ngoài lõi 250×250, cách thành khác ≥ 12 ô và toàn bộ 19 ô Lv.8 không tràn vào vùng cấm hoặc mặt nước.',
          ),
          el(
            'div',
            { className: 'panel-btn-row' },
            el('button', {
              type: 'button',
              className: 'panel-btn panel-btn--jade',
              disabled: !canPlaceAtSelected,
              dataset: { action: 'citadel-place' },
              text: `Đặt Thành Chính Tại (${selectedHex.q}, ${selectedHex.r})`,
              onClick: async () => {
                if (!canPlaceAtSelected) return;
                if (typeof ctx.onAction === 'function') {
                  const res = await ctx.onAction('citadel_place', { q: selectedHex.q, r: selectedHex.r });
                  if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
                  render();
                }
              },
            }),
          ),
        )
      : null;

    const slotButtons = [0, 1, 2, 3].map((idx) => {
      const occ = tileSlots.find((s) => Number(s.slotIndex ?? s.slot_index) === idx);
      const fac = occ ? resolveFacility(occ.facilityId || occ.buildingId || occ.building_id) : null;
      const slotThumb = fac?.codexId ? makeSpriteThumb(fac.codexId, fac.name, { size: 26 }) : null;
      return el(
        'button',
        {
          type: 'button',
          className: `slot-btn${selectedSlotIndex === idx ? ' is-active' : ''}${occ ? ' is-occupied' : ''}`,
          dataset: { slotIdx: String(idx) },
          onClick: () => {
            selectedSlotIndex = idx;
            armedDemolishKey = null;
            armedReplaceKey = null;
            render();
          },
        },
        el(
          'div',
          { className: 'slot-btn-head' },
          slotThumb,
          el(
            'div',
            { className: 'slot-btn-meta-col' },
            el('span', { className: 'slot-btn-idx tnum', text: `Ô ${idx + 1}` }),
            el('span', { className: 'slot-btn-sub tnum', text: occ ? `Lv.${occ.level || 1}` : 'Chưa xây' }),
          ),
        ),
        el('strong', { className: 'slot-btn-name', text: fac ? fac.name : 'Trống' }),
      );
    });

    const facResult = filterAndGroupFacilities({
      stageFilter,
      categoryFilter,
      searchQuery,
      sortBy,
      currentStage: stage,
    });
    if (facResult.items.length > 0 && !facResult.items.some((f) => f.id === selectedFacilityId)) {
      const preferred = facResult.items.find((f) => f.unlockStage <= stage) || facResult.items[0];
      selectedFacilityId = preferred.id;
    }
    const pureTlAvailable = Math.max(0, Math.floor(Number(state.economy?.pureTl ?? state.player?.tri_linh ?? 0)));

    const stageFilterDefs = [
      { id: 'all', label: `Tất Cả (${facResult.stageCounts.all})`, locked: false },
      { id: 'unlocked', label: `Mở Ngay (${facResult.stageCounts.unlocked})`, locked: false },
      { id: '1', label: `Stage 1 (${facResult.stageCounts[1]})`, locked: false },
      { id: '2', label: `Stage 2 (${facResult.stageCounts[2]})`, locked: stage < 2 },
      { id: '3', label: `Stage 3 (${facResult.stageCounts[3]})`, locked: stage < 3 },
    ];
    const stageFilterStrip = el(
      'div',
      { className: 'fac-filter-strip tnum', role: 'group', ariaLabel: 'Lọc công trình theo Stage' },
      ...stageFilterDefs.map((sf) => el('button', {
        type: 'button',
        className: `fac-filter-pill${stageFilter === sf.id ? ' is-active' : ''}${sf.locked ? ' is-locked' : ''}`,
        dataset: { action: 'fac-filter-stage', stageFilter: sf.id },
        ariaPressed: String(stageFilter === sf.id),
        title: sf.locked ? `Chưa mở khóa (hiện tại Stage ${stage})` : sf.label,
        text: sf.locked ? `${sf.label} • Khóa` : sf.label,
        onClick: () => {
          stageFilter = sf.id;
          render();
        },
      })),
    );

    const categoryFilterStrip = el(
      'div',
      { className: 'fac-filter-strip fac-filter-strip--cat tnum', role: 'group', ariaLabel: 'Lọc công trình theo nhóm chức năng' },
      ...FACILITY_CATEGORY_FILTERS.map((cat) => {
        const cnt = Number(facResult.categoryCounts[cat.id] || 0);
        return el('button', {
          type: 'button',
          className: `fac-filter-pill fac-filter-pill--sub${categoryFilter === cat.id ? ' is-active' : ''}${cnt === 0 && cat.id !== 'all' ? ' is-empty' : ''}`,
          dataset: { action: 'fac-filter-cat', catFilter: cat.id },
          ariaPressed: String(categoryFilter === cat.id),
          text: `${cat.label} (${cnt})`,
          onClick: () => {
            categoryFilter = cat.id;
            render();
          },
        });
      }),
    );

    const searchInput = el('input', {
      type: 'search',
      id: 'citadelFacilitySearch',
      className: 'panel-input fac-search-input',
      value: searchQuery,
      placeholder: 'Tìm tên hoặc công dụng...',
      ariaLabel: 'Tìm công trình theo tên hoặc công dụng',
      onInput: (ev) => {
        searchQuery = String(ev.target.value || '');
        render();
      },
    });
    searchInput.value = searchQuery;

    const sortSelect = el(
      'select',
      {
        id: 'citadelFacilitySort',
        className: 'panel-select fac-sort-select',
        ariaLabel: 'Sắp xếp danh sách công trình',
        onChange: (ev) => {
          sortBy = String(ev.target.value || 'stage_asc');
          render();
        },
      },
      el('option', { value: 'stage_asc', selected: sortBy === 'stage_asc' ? 'selected' : null, text: 'Theo Stage' }),
      el('option', { value: 'cost_asc', selected: sortBy === 'cost_asc' ? 'selected' : null, text: 'Giá TL ↑' }),
      el('option', { value: 'cost_desc', selected: sortBy === 'cost_desc' ? 'selected' : null, text: 'Giá TL ↓' }),
      el('option', { value: 'name_asc', selected: sortBy === 'name_asc' ? 'selected' : null, text: 'Tên A → Z' }),
    );
    sortSelect.value = sortBy;

    const facSelect = el(
      'select',
      {
        className: 'panel-select sr-only',
        id: 'citadelFacilitySelect',
        ariaLabel: 'Chọn công trình xây dựng theo từng Stage',
        onChange: (ev) => {
          selectedFacilityId = String(ev.target.value);
          if (highlightedFacilityId && highlightedFacilityId !== selectedFacilityId) highlightedFacilityId = null;
          render();
        },
      },
      ...(facResult.groups.length > 0
        ? facResult.groups.map((grp) => el(
            'optgroup',
            {
              label: `${grp.title} (${grp.items.length} công trình • ${grp.unlocked ? 'Đã Mở' : `Khóa • ${grp.days}`})`,
            },
            ...grp.items.map((f) => el('option', {
              value: f.id,
              selected: f.id === selectedFacilityId ? 'selected' : null,
              text: `[${f.sub}] ${f.name} • ${formatViNumber(f.baseCostTl)} TL${grp.unlocked ? '' : ` (Khóa S${f.unlockStage})`}`,
            })),
          ))
        : [el('option', { value: '', disabled: true, text: 'Không có công trình khớp bộ lọc hiện tại' })]),
    );
    if (facResult.items.length > 0) {
      facSelect.value = selectedFacilityId;
    }

    const facilityCatalogList = facResult.groups.length > 0
      ? el(
          'div',
          { className: 'fac-catalog-list', role: 'listbox', ariaLabel: 'Danh sách công trình phân theo Stage' },
          ...facResult.groups.map((grp) => el(
            'div',
            { className: `fac-stage-group${grp.unlocked ? '' : ' is-locked-group'}`, dataset: { stageGroup: String(grp.stage) } },
            el(
              'div',
              { className: 'fac-stage-head tnum' },
              el('span', { className: 'fac-stage-head-title', text: `${grp.title} (${grp.items.length})` }),
              el('span', {
                className: `status-tag status-tag--${grp.unlocked ? 'jade' : 'cinnabar'}`,
                text: grp.unlocked ? 'Đã Mở' : `Mở ở Stage ${grp.stage}`,
              }),
            ),
            el(
              'div',
              { className: 'fac-stage-items' },
              ...grp.items.map((f) => {
                const isSelected = f.id === selectedFacilityId;
                const isHighlightedMissing = highlightedFacilityId === f.id;
                const isLocked = f.unlockStage > stage;
                const canAfford = pureTlAvailable >= f.baseCostTl;
                return el(
                  'button',
                  {
                    type: 'button',
                    role: 'option',
                    ariaSelected: String(isSelected),
                    className: `fac-item-btn${isSelected ? ' is-active' : ''}${isHighlightedMissing ? ' is-highlighted-missing' : ''}${isLocked ? ' is-locked' : ''}`,
                    dataset: { action: 'fac-pick-item', facilityId: f.id, unlockStage: String(f.unlockStage) },
                    onClick: () => {
                      selectedFacilityId = f.id;
                      if (highlightedFacilityId && highlightedFacilityId !== f.id) highlightedFacilityId = null;
                      render();
                    },
                  },
                  makeSpriteThumb(f.codexId, f.name, { size: 24, fallbackCodexId: f.fallbackCodexId }),
                  el(
                    'div',
                    { className: 'fac-item-copy' },
                    el('span', { className: 'fac-item-name', text: f.name }),
                    el('span', { className: 'fac-item-sub', text: f.sub }),
                  ),
                  el(
                    'div',
                    { className: 'fac-item-meta tnum' },
                    el('span', {
                      className: `fac-item-cost${canAfford ? '' : ' is-short'}`,
                      text: `${formatViNumber(f.baseCostTl)} TL`,
                    }),
                    el('span', {
                      className: `fac-stage-chip fac-stage-chip--s${f.unlockStage}${isLocked ? ' is-locked' : ''}`,
                      text: isLocked ? `Khóa S${f.unlockStage}` : `S${f.unlockStage}`,
                    }),
                  ),
                );
              }),
            ),
          )),
        )
      : el(
          'div',
          { className: 'fac-empty-state' },
          el('p', { className: 'ctrl-hint', text: 'Không tìm thấy công trình nào khớp bộ lọc đang chọn.' }),
          el('button', {
            type: 'button',
            className: 'panel-btn panel-btn--ghost panel-btn--sm',
            dataset: { action: 'fac-filter-reset' },
            text: 'Đặt Lại Bộ Lọc',
            onClick: () => {
              stageFilter = 'all';
              categoryFilter = 'all';
              searchQuery = '';
              sortBy = 'stage_asc';
              render();
            },
          }),
        );

    const buildCheck = validateTileFacilityBuild({
      slotIndex: selectedSlotIndex,
      facilityId: selectedFacilityId,
      existingSlots: tileSlots,
      currentStage: stage,
    });
    const selectedFac = resolveFacility(selectedFacilityId);

    const hexSelectorStrip = hasOwnCitadel && footprintHexes.length > 0
      ? el(
          'div',
          { className: 'hex-selector-strip tnum', role: 'group', ariaLabel: 'Chọn nhanh ô lãnh thổ Thành Chính' },
          ...footprintHexes.map((h, idx) => {
            const count = allFacilities.filter((f) => Number(f.q) === h.q && Number(f.r) === h.r).length;
            const isSel = h.q === selectedHex.q && h.r === selectedHex.r;
            return el('button', {
              type: 'button',
              className: `hex-chip-btn${isSel ? ' is-active' : ''}${count > 0 ? ' is-built' : ''}`,
              dataset: { action: 'select-citadel-hex', hexQ: String(h.q), hexR: String(h.r) },
              title: idx === 0 ? `Ô Tâm (${h.q}, ${h.r}) — ${count}/4 công trình` : `Ô Vệ Tinh #${idx} (${h.q}, ${h.r}) — ${count}/4 công trình`,
              text: idx === 0 ? `Tâm [${count}/4]` : `VT #${idx} [${count}/4]`,
              onClick: () => {
                ctx.onAction?.('focus_hex', { q: h.q, r: h.r });
              },
            });
          }),
        )
      : null;

    const occEntry = tileSlots.find((s) => Number(s.slotIndex ?? s.slot_index) === selectedSlotIndex) || null;
    const occFac = occEntry ? resolveFacility(occEntry.facilityId || occEntry.buildingId || occEntry.building_id) : null;
    const occLv = occEntry ? Math.max(1, Math.floor(Number(occEntry.level ?? occEntry.buildingLevel ?? 1))) : 0;
    const demolishFeeTl = occEntry ? computeFacilityDemolishCostTl(occFac?.baseCostTl ?? 400, occLv) : 0;
    const isSameFac = Boolean(occFac && selectedFac && occFac.buildingId === selectedFac.buildingId);
    const isDiffFac = Boolean(occEntry && selectedFac && !isSameFac);
    const facStageOk = Boolean(selectedFac && stage >= selectedFac.unlockStage);
    const maxLvReached = isSameFac && occLv >= (selectedFac?.maxLevel || 10);
    const slotNextLv = isSameFac ? Math.min(selectedFac?.maxLevel || 10, occLv + 1) : 1;
    const buildCostTl = selectedFac ? Math.round(selectedFac.baseCostTl * slotNextLv) : 0;
    const replaceTotalTl = demolishFeeTl + (selectedFac ? selectedFac.baseCostTl : 0);
    const slotActionKey = `cit:${selectedHex.q},${selectedHex.r}:${selectedSlotIndex}`;
    const isDemolishArmed = armedDemolishKey === slotActionKey;
    const isReplaceArmed = armedReplaceKey === `${slotActionKey}:${selectedFac?.id || ''}`;

    const occupiedSlotBar = occEntry && inOwnFootprint
      ? el(
          'div',
          { className: 'slot-occupied-bar' },
          el(
            'div',
            { className: 'slot-occupied-info' },
            occFac?.codexId ? makeSpriteThumb(occFac.codexId, occFac.name, { size: 26, fallbackCodexId: occFac.fallbackCodexId }) : null,
            el(
              'div',
              { className: 'slot-occupied-copy' },
              el('strong', { className: 'tnum', text: `Ô ${selectedSlotIndex + 1}: ${occFac?.name || occEntry.name} • Lv.${occLv}` }),
              el('span', { className: 'ctrl-hint', text: `Phí gỡ ô này: -${formatViNumber(demolishFeeTl)} TL (không hoàn TL cũ)` }),
            ),
          ),
          el(
            'div',
            { className: 'slot-occupied-actions' },
            el('button', {
              type: 'button',
              className: `panel-btn panel-btn--sm ${isDemolishArmed ? 'panel-btn--danger' : 'panel-btn--ghost'}`,
              dataset: { action: 'citadel-facility-demolish' },
              text: isDemolishArmed ? `Xác Nhận Gỡ (-${formatViNumber(demolishFeeTl)} TL)` : `Gỡ (-${formatViNumber(demolishFeeTl)} TL)`,
              onClick: async () => {
                if (!isDemolishArmed) {
                  armedDemolishKey = slotActionKey;
                  armedReplaceKey = null;
                  render();
                  return;
                }
                armedDemolishKey = null;
                if (typeof ctx.onAction === 'function') {
                  const res = await ctx.onAction('citadel_facility_demolish', {
                    q: selectedHex.q,
                    r: selectedHex.r,
                    slotIndex: selectedSlotIndex,
                  });
                  if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
                  render();
                }
              },
            }),
            isDemolishArmed
              ? el('button', {
                  type: 'button',
                  className: 'panel-btn panel-btn--ghost panel-btn--sm',
                  text: 'Hủy',
                  onClick: () => {
                    armedDemolishKey = null;
                    render();
                  },
                })
              : null,
          ),
        )
      : null;

    const canSubmitCitadelFacility = inOwnFootprint && Boolean(selectedFac) && facStageOk && !maxLvReached && (buildCheck.valid || isDiffFac || isSameFac);
    const primaryBtnText = maxLvReached
      ? `Ô ${selectedSlotIndex + 1} Đã Đạt Tối Đa Lv.${occLv}`
      : isSameFac
        ? `Nâng Ô ${selectedSlotIndex + 1} → Lv.${slotNextLv} (-${formatViNumber(buildCostTl)} TL)`
        : isDiffFac
          ? (isReplaceArmed
              ? `Xác Nhận Gỡ & Xây Lại (-${formatViNumber(replaceTotalTl)} TL)`
              : `Gỡ & Xây Lại Ô ${selectedSlotIndex + 1} (-${formatViNumber(replaceTotalTl)} TL)`)
          : `Xây Tại Ô ${selectedSlotIndex + 1} (-${formatViNumber(buildCostTl)} TL)`;

    const facilityCard = makePanelCard(
      {
        eyebrow: `CÔNG TRÌNH Ô LÃNH THỔ (${tileKey})`,
        title: 'Xây / Gỡ 4 Ô / Lục Giác',
        badgeText: `${tileSlots.length}/4 Ô`,
        badgeTone: inOwnFootprint ? 'gold' : 'neutral',
      },
      hexSelectorStrip,
      !inOwnFootprint
        ? el(
            'div',
            { className: 'panel-stack-inner' },
            makeNoticeBanner(`Ô (${selectedHex.q}, ${selectedHex.r}) nằm ngoài lãnh thổ ${citadel.name}. Chọn 1 ô trong danh sách phía trên hoặc bấm Về Thành để xây.`, 'gold'),
            hasOwnCitadel
              ? el('button', {
                  type: 'button',
                  className: 'panel-btn panel-btn--jade panel-btn--sm',
                  dataset: { action: 'return-home-citadel-inline' },
                  text: `Về Thành Chính (${citadel.center_q}, ${citadel.center_r})`,
                  onClick: () => ctx.onAction?.('focus_hex', { q: citadel.center_q, r: citadel.center_r, zoom: 22 }),
                })
              : null,
          )
        : null,
      el('div', { className: 'slot-grid-4' }, ...slotButtons),
      occupiedSlotBar,
      el(
        'div',
        { className: 'field-group' },
        el(
          'div',
          { className: 'fac-label-row' },
          el('label', { className: 'field-label', for: 'citadelFacilitySelect', text: 'Chọn Công Trình (Phân Theo Stage 1–3)' }),
          el('span', { className: 'fac-match-count tnum', text: `${facResult.matchedCount}/${facResult.totalCount}` }),
        ),
        stageFilterStrip,
        categoryFilterStrip,
        el('div', { className: 'fac-toolbar-row' }, searchInput, sortSelect),
        facSelect,
        facilityCatalogList,
        selectedFac
          ? el(
              'div',
              { className: 'selected-good-preview' },
              makeSpriteThumb(selectedFac.codexId, selectedFac.name, { size: 28, fallbackCodexId: selectedFac.fallbackCodexId }),
              el(
                'div',
                { className: 'selected-good-copy' },
                el('strong', {
                  className: 'selected-good-title tnum',
                  text: `${selectedFac.name} • Stage ${selectedFac.unlockStage} • ${formatViNumber(selectedFac.baseCostTl)} TL`,
                }),
                el('p', { className: 'ctrl-hint', text: selectedFac.effect }),
                selectedFac.stackRule ? el('span', { className: 'stack-rule-chip', text: selectedFac.stackRule }) : null,
              ),
            )
          : null,
      ),
      !facStageOk && !buildCheck.valid ? makeNoticeBanner(buildCheck.reason, 'danger') : null,
      isDiffFac && facStageOk
        ? makeNoticeBanner(
            `Thay ${occFac?.name || 'công trình cũ'} Lv.${occLv} bằng ${selectedFac.name} Lv.1: Phí gỡ -${formatViNumber(demolishFeeTl)} TL + Xây mới -${formatViNumber(selectedFac.baseCostTl)} TL = -${formatViNumber(replaceTotalTl)} TL.`,
            'gold',
          )
        : null,
      el(
        'div',
        { className: 'panel-btn-row' },
        el('button', {
          type: 'button',
          className: `panel-btn ${isSameFac ? 'panel-btn--jade' : (isReplaceArmed ? 'panel-btn--danger' : 'panel-btn--gold')}`,
          disabled: !canSubmitCitadelFacility,
          dataset: { action: 'citadel-facility' },
          text: primaryBtnText,
          onClick: async () => {
            if (!canSubmitCitadelFacility) return;
            if (isDiffFac && !isReplaceArmed) {
              armedReplaceKey = `${slotActionKey}:${selectedFac.id}`;
              armedDemolishKey = null;
              render();
              return;
            }
            armedReplaceKey = null;
            if (typeof ctx.onAction === 'function') {
              const res = await ctx.onAction('citadel_facility', {
                q: selectedHex.q,
                r: selectedHex.r,
                slotIndex: selectedSlotIndex,
                facilityId: selectedFacilityId,
                ...(isDiffFac ? { replaceExisting: true } : {}),
              });
              if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
              render();
            }
          },
        }),
        isReplaceArmed
          ? el('button', {
              type: 'button',
              className: 'panel-btn panel-btn--ghost panel-btn--sm',
              text: 'Hủy',
              onClick: () => {
                armedReplaceKey = null;
                render();
              },
            })
          : null,
      ),
    );

    const farmCdMs = Math.max(0, Number(state.farmHarvestCooldownRemainingMs || 0));
    const civicCard = makePanelCard(
      {
        eyebrow: 'ĐỜI SỐNG • NGUỒN NƯỚC • DINH DƯỠNG',
        title: 'Chỉ Số Nội Chính & Nông Trại',
        badgeText: civic.unrestStatus,
        badgeTone: civic.unrestBadgeTone,
      },
      el(
        'div',
        { className: 'dual-metric-grid tnum' },
        makeMetricTile('Bất An / Ổn Định', `${civic.unrest}% / ${civic.stability}%`, civic.unrestMetricTone),
        makeMetricTile('Nguồn Nước Sạch', `${civic.waterRate}/giờ (${civic.waterSource})`, 'azure'),
        makeMetricTile('Cộng Hưởng Dinh Dưỡng', `${civic.foodGroups}/3 Nhóm${civic.hasSpiritFruit ? ' + Linh Quả' : ''}`),
        makeMetricTile('Nông Trại & Thương Hội', `${civic.farmCount} Cấp Nông • +${civic.tradeBonusPct}% TL`, 'gold'),
        makeMetricTile(
          'Kho Hầm Băng',
          civic.iceVaultLv > 0 ? `-50% Hư Hỏng (Lv.${civic.iceVaultLv})` : 'Chưa Xây (0%)',
          civic.iceVaultLv > 0 ? 'azure' : '',
        ),
        makeMetricTile('Lương / Nước Trong Kho', `${formatViNumber(state.foodStock ?? citadel.food_stock ?? 0)}t / ${formatViNumber(state.waterStock ?? citadel.water_stock ?? 0)}t`, 'jade'),
      ),
      hasOwnCitadel
        ? el(
            'div',
            { className: 'panel-btn-row' },
            el('button', {
              type: 'button',
              className: 'panel-btn panel-btn--jade panel-btn--sm',
              disabled: farmCdMs > 0,
              dataset: { action: 'citadel-farm-harvest' },
              text: farmCdMs > 0
                ? `Hồi Thu Hoạch Nông Trại (${formatDurationMs(farmCdMs)})`
                : 'Thu Hoạch Nông Trại & Mạch Nước',
              onClick: async () => {
                if (farmCdMs > 0) return;
                if (typeof ctx.onAction === 'function') {
                  const res = await ctx.onAction('citadel_farm_harvest', {});
                  if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
                  render();
                }
              },
            }),
          )
        : null,
    );

    const outpostsArr = Array.isArray(state.outposts) ? state.outposts : [];
    const activeOutpostsCount = outpostsArr.filter((o) => o && String(o.status || 'active') !== 'ruined').length;
    const maxOutposts = Math.max(
      1,
      Math.floor(Number(state.maxOutposts ?? getMaxOutpostsForCitadelLevel(citLv || 1))),
    );
    const viewSwitchBar = el(
      'div',
      { className: 'citadel-view-switch hairline-ring tnum', role: 'group', ariaLabel: 'Chuyển giữa Thành Chính và Tiền Đồn' },
      el('button', {
        type: 'button',
        className: `citadel-switch-btn${viewMode === 'main' ? ' is-active' : ''}`,
        dataset: { citadelView: 'main' },
        ariaPressed: String(viewMode === 'main'),
        text: 'Thành Chính',
        onClick: () => {
          viewMode = 'main';
          render();
        },
      }),
      el('button', {
        type: 'button',
        className: `citadel-switch-btn${viewMode === 'outposts' ? ' is-active' : ''}`,
        dataset: { citadelView: 'outposts' },
        ariaPressed: String(viewMode === 'outposts'),
        text: `Tiền Đồn (${activeOutpostsCount}/${maxOutposts})`,
        onClick: () => {
          viewMode = 'outposts';
          render();
        },
      }),
    );

    if (viewMode === 'outposts') {
      const outpostNodes = renderOutpostsView(stage, hasOwnCitadel, citadel, citLv, maxOutposts);
      containerEl.replaceChildren(el('div', { className: 'panel-stack' }, viewSwitchBar, ...outpostNodes));
      return;
    }

    const nodes = [viewSwitchBar];
    if (notice) nodes.push(makeNoticeBanner(notice.message, notice.tone));
    nodes.push(stageCard);
    if (placementCard) nodes.push(placementCard);
    nodes.push(facilityCard, civicCard);

    containerEl.replaceChildren(el('div', { className: 'panel-stack' }, ...nodes));
    if (restoreSearchFocus) {
      const nextInput = containerEl.querySelector?.('#citadelFacilitySearch') || document.getElementById?.('citadelFacilitySearch');
      if (nextInput && typeof nextInput.focus === 'function') {
        nextInput.focus();
        if (typeof nextInput.setSelectionRange === 'function' && prevSelStart !== null) {
          try {
            nextInput.setSelectionRange(prevSelStart, prevSelEnd ?? prevSelStart);
          } catch {}
        }
      }
    }
  }

  render();

  return {
    highlightMissingFacility(buildingId) {
      viewMode = 'main';
      return focusMissingBuilding(buildingId);
    },
    focusOutpost(outpostId) {
      viewMode = 'outposts';
      if (outpostId) {
        selectedOutpostId = String(outpostId);
        selectedOutpostHexKey = null;
        selectedOutpostSlotIndex = 0;
        selectedOutpostFacilityId = null;
        abandonArmedOutpostId = null;
      }
      render();
    },
    update(nextState) {
      if (nextState) state = nextState;
      render();
    },
    destroy() {
      destroyed = true;
      containerEl.replaceChildren();
    },
  };
}
