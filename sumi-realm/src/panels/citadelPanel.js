/**
 * sumi-realm/src/panels/citadelPanel.js
 * Citadel placement verdict (including Lv.8 19-hex No-Base Core spill check),
 * Lv.1..8 upgrade stage locks, 4-slot tile facility builder, and Civic Unrest / Water / Nutrition telemetry.
 */

import {
  BIOMES_DATA,
  CITADEL_LEVELS,
  MIN_CITADEL_SPACING,
  WORLD_SIZE_DEFAULT,
  computeCitadelHexes,
  getTileData,
  hexDistance,
  isImperialCapitalHex,
  isInsideNoBaseCore,
} from '../mapEngine.js?v=290';
import {
  el,
  formatDurationMs,
  formatViNumber,
  makeMetricTile,
  makeNoticeBanner,
  makePanelCard,
  makeSpriteThumb,
} from './panelDom.js?v=290';

export const CITADEL_STAGE_CAP = Object.freeze({
  1: 3,
  2: 5,
  3: 7,
  4: 8,
});

const FALLBACK_UPGRADE_COSTS = Object.freeze({
  2: 600,
  3: 1400,
  4: 2800,
  5: 5000,
  6: 8200,
  7: 12000,
  8: 16500,
});

const WATER_LABELS_VI = Object.freeze({
  river: 'Sông',
  lake: 'Hồ',
  sea: 'Biển',
  oasis: 'Ốc Đảo',
});

export const CIVIC_FACILITIES = Object.freeze([
  { id: 'an_ninh', buildingId: 'bld_05_an_ninh', codexId: 'vg_bld_an_ninh', role: 'security', name: 'Nha Môn An Ninh', sub: 'Đời Sống', unlockStage: 2, baseCostTl: 420, maxLevel: 10, effect: '-6 Bất An / cấp; giữ sĩ khí phòng thủ' },
  { id: 'thuong_mai', buildingId: 'bld_06_thuong_mai', codexId: 'vg_bld_thuong_mai', role: 'trade', name: 'Thương Hội Chợ Phiên', sub: 'Đời Sống', unlockStage: 2, baseCostTl: 480, maxLevel: 10, effect: '+2,5% giá bán đặc sản / cấp' },
  { id: 'giai_tri', buildingId: 'bld_07_giai_tri', codexId: 'vg_bld_giai_tri', role: 'entertainment', name: 'Tửu Lâu & Nhạc Đường', sub: 'Đời Sống', unlockStage: 2, baseCostTl: 450, maxLevel: 10, effect: '-5 Bất An / cấp; tăng dân tâm' },
  { id: 'san_xuat', buildingId: 'bld_08_san_xuat', codexId: 'vg_bld_san_xuat', role: 'production', name: 'Công Phường Chế Tác', sub: 'Đời Sống', unlockStage: 2, baseCostTl: 520, maxLevel: 10, effect: '+12% tốc tinh luyện (+2 Bất An / cấp)' },
  { id: 'tuong_thanh', buildingId: 'bld_09_tuong_thanh', codexId: 'vg_bld_tuong_thanh', role: 'defense', name: 'Trường Thành & Pháo Đài', sub: 'Phòng Thủ', unlockStage: 1, baseCostTl: 650, maxLevel: 10, effect: '+8% DEF thành & cửa cổng tự động' },
  { id: 'thap_trinh_sat', buildingId: 'bld_10_thap_trinh_sat', codexId: 'vg_bld_thap_trinh_sat', role: 'defense', name: 'Tháp Canh Trinh Sát', sub: 'Phòng Thủ', unlockStage: 1, baseCostTl: 550, maxLevel: 10, effect: '+10 ô tầm nhìn mở sương mù' },
  { id: 'benh_vien', buildingId: 'bld_11_benh_vien', codexId: 'vg_bld_benh_vien', role: 'logistics', name: 'Y Quán Hồi Thương Binh', sub: 'Hậu Cần', unlockStage: 1, baseCostTl: 600, maxLevel: 10, effect: 'Hồi phục thương binh sau thủ thành' },
  { id: 'kho_ham_bang', buildingId: 'bld_12_kho_ham_bang', codexId: 'vg_bld_kho_bang', role: 'logistics', name: 'Kho Hầm Băng Bảo Quản', sub: 'Hậu Cần', unlockStage: 1, baseCostTl: 480, maxLevel: 10, effect: 'Giảm 50% hư hỏng lương thực & đặc sản' },
  { id: 'gieng_nuoc', buildingId: 'bld_13_gieng_nuoc', codexId: 'vg_bld_gieng_nuoc', role: 'well', name: 'Giếng Mạch Ngầm', sub: 'Hậu Cần', unlockStage: 1, baseCostTl: 350, maxLevel: 10, effect: '+15 (+5/cấp) nước sạch/giờ ổn định' },
  { id: 'ben_song', buildingId: 'bld_14_ben_song', codexId: 'vg_bld_ben_song', role: 'logistics', name: 'Bến Sông & Đóng Thuyền', sub: 'Hậu Cần', unlockStage: 2, baseCostTl: 750, maxLevel: 10, effect: 'Chế tạo Linh Chu (×2 tốc, ×5 tải)' },
  { id: 'trai_luyen_binh', buildingId: 'bld_17_trai_luyen_binh', codexId: 'vg_bld_trai_tinh_nhue', role: 'military', name: 'Giáo Trường Tinh Nhuệ', sub: 'Quân Sự', unlockStage: 3, baseCostTl: 1400, maxLevel: 10, effect: 'Mở Huấn Luyện Tinh Nhuệ Lv.1–10 (±10%)' },
  { id: 'lo_tinh_luyen', buildingId: 'bld_18_lo_tinh_luyen', codexId: 'vg_bld_lo_tinh_luyen', role: 'refining', name: 'Lò Tinh Luyện & Rèn Ngọc', sub: 'Sản Xuất', unlockStage: 1, baseCostTl: 700, maxLevel: 10, effect: 'Tinh chế 22 thô → 44 đặc sản thương mại' },
  { id: 'ruong_lua', buildingId: 'agr_01_ruong_lua', codexId: 'vg_bld_ruong_lua', fallbackCodexId: 'vg_raw_01_lua_gao', role: 'farm_grain', name: 'Linh Điền Ruộng Lúa', sub: 'Nông Nghiệp', unlockStage: 1, baseCostTl: 320, maxLevel: 10, effect: '+18 Lương & Lúa Gạo/giờ (Nhóm Tinh Bột • nhân theo Cấp Đất/Nước)' },
  { id: 'vuon_linh_qua', buildingId: 'agr_02_vuon_linh_qua', codexId: 'vg_bld_vuon_linh_qua', fallbackCodexId: 'vg_raw_07_linh_nhan_qua', role: 'farm_fruit', name: 'Vườn Rau & Linh Quả', sub: 'Nông Nghiệp', unlockStage: 1, baseCostTl: 380, maxLevel: 10, effect: '+14 Rau & Linh Nhân Quả/giờ (Nhóm Rau + Cộng hưởng Linh Quả -15 Bất An)' },
  { id: 'trai_gia_suc', buildingId: 'agr_03_trai_gia_suc', codexId: 'vg_bld_trai_gia_suc', fallbackCodexId: 'vg_raw_03_gia_suc', role: 'ranch_livestock', name: 'Trại Chăn Nuôi Gia Súc', sub: 'Chăn Nuôi', unlockStage: 1, baseCostTl: 420, maxLevel: 10, effect: '+16 Thịt Gia Súc & Đạm/giờ (Nhóm Đạm • tiêu Nước Sạch)' },
].map((f) => Object.freeze(f)));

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
 * Mounts the Citadel & 4-Slot Territory Facility Builder panel inside `#panelSlotCitadel`.
 */
export function mountCitadelPanel(containerEl, ctx = {}) {
  if (!containerEl) return { update() {}, destroy() {} };

  let state = ctx.state || {};
  let selectedSlotIndex = 0;
  let selectedFacilityId = CIVIC_FACILITIES[4].id; // tuong_thanh (Stage 1 unlocked)
  let notice = null;
  let destroyed = false;

  function render() {
    if (destroyed) return;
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
    const stageBlocksUpgrade = nextLv > stageMaxLv;
    const canUpgrade = hasOwnCitadel && citLv < 8 && !stageBlocksUpgrade && upgradeVerdict.allowed;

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

    const facSelect = el(
      'select',
      {
        className: 'panel-select',
        id: 'citadelFacilitySelect',
        ariaLabel: 'Chọn công trình xây dựng',
        onChange: (ev) => {
          selectedFacilityId = String(ev.target.value);
          render();
        },
      },
      ...CIVIC_FACILITIES.map((f) => el('option', {
        value: f.id,
        selected: f.id === selectedFacilityId ? 'selected' : null,
        text: `${f.name} (Stage ${f.unlockStage} • ${formatViNumber(f.baseCostTl)} TL)`,
      })),
    );
    facSelect.value = selectedFacilityId;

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
              text: idx === 0 ? `Tâm (${h.q},${h.r}) [${count}/4]` : `Vệ Tinh #${idx} [${count}/4]`,
              onClick: () => {
                ctx.onAction?.('focus_hex', { q: h.q, r: h.r });
              },
            });
          }),
        )
      : null;

    const facilityCard = makePanelCard(
      {
        eyebrow: `CÔNG TRÌNH Ô LÃNH THỔ (${tileKey})`,
        title: 'Xây Dựng 4 Ô / Lục Giác',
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
      el(
        'div',
        { className: 'field-group' },
        el('label', { className: 'field-label', for: 'citadelFacilitySelect', text: 'Chọn Công Trình (Mở theo Stage 1–3)' }),
        facSelect,
        selectedFac
          ? el(
              'div',
              { className: 'selected-good-preview' },
              makeSpriteThumb(selectedFac.codexId, selectedFac.name, { size: 28, fallbackCodexId: selectedFac.fallbackCodexId }),
              el('p', { className: 'ctrl-hint', text: selectedFac.effect }),
            )
          : null,
      ),
      !buildCheck.valid ? makeNoticeBanner(buildCheck.reason, 'danger') : null,
      el(
        'div',
        { className: 'panel-btn-row' },
        el('button', {
          type: 'button',
          className: 'panel-btn panel-btn--gold',
          disabled: !inOwnFootprint || !buildCheck.valid,
          dataset: { action: 'citadel-facility' },
          text: `Xây Tại Ô ${selectedSlotIndex + 1}`,
          onClick: async () => {
            if (!inOwnFootprint || !buildCheck.valid) return;
            if (typeof ctx.onAction === 'function') {
              const res = await ctx.onAction('citadel_facility', {
                q: selectedHex.q,
                r: selectedHex.r,
                slotIndex: selectedSlotIndex,
                facilityId: selectedFacilityId,
              });
              if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
              render();
            }
          },
        }),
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

    const nodes = [];
    if (notice) nodes.push(makeNoticeBanner(notice.message, notice.tone));
    nodes.push(stageCard);
    if (placementCard) nodes.push(placementCard);
    nodes.push(facilityCard, civicCard);

    containerEl.replaceChildren(el('div', { className: 'panel-stack' }, ...nodes));
  }

  render();

  return {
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
