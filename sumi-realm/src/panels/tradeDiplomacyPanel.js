/**
 * sumi-realm/src/panels/tradeDiplomacyPanel.js
 * 44 Refined Goods regional trade pricing (1.4x-1.7x high demand, Pure Tri Linh only),
 * Auto-Trade price band editor, 4h manual negotiation countdown, and Stage 2+ Diplomacy & Mercenaries.
 */

import { BIOMES_DATA, RAW_RESOURCE_NAMES, hexDistance } from '../mapEngine.js?v=302';
import {
  el,
  formatViNumber,
  makeMetricTile,
  makeNoticeBanner,
  makePanelCard,
  makeSpriteThumb,
  setChildren,
  setStatusBadge,
} from './panelDom.js?v=302';

export const REFINED_GOODS_CATALOG = Object.freeze([
  { id: 'ref_01_luong_kho', codexId: 'vg_ref_01_luong_kho', rawId: 'raw_01_lua_gao', name: 'Lương Khô Quân Nhu', sub: 'Quân Nhu', tier: 1, basePriceTl: 34 },
  { id: 'ref_02_thit_muoi', codexId: 'vg_ref_02_thit_muoi', rawId: 'raw_03_gia_suc', name: 'Thịt Muối Hun Khói', sub: 'Quân Nhu', tier: 1, basePriceTl: 46 },
  { id: 'ref_03_khau_phan', codexId: 'vg_ref_03_khau_phan', rawId: 'raw_05_rau_xanh', name: 'Khẩu Phần Dinh Dưỡng', sub: 'Dinh Dưỡng', tier: 1, basePriceTl: 38 },
  { id: 'ref_04_tiec_dac_san', codexId: 'vg_ref_04_tiec_dac_san', rawId: 'raw_04_gia_cam', name: 'Tiệc Đặc Sản', sub: 'Dinh Dưỡng', tier: 2, basePriceTl: 52 },
  { id: 'ref_05_da_thuoc', codexId: 'vg_ref_05_da_thuoc', rawId: 'raw_03_gia_suc', name: 'Da Thuộc Tinh Chế', sub: 'Công Nghiệp', tier: 1, basePriceTl: 48 },
  { id: 'ref_06_bot_mi_tinh', codexId: 'vg_ref_06_bot_mi_tinh', rawId: 'raw_02_ngo_lua_mach', name: 'Bột Mì Tinh', sub: 'Quân Nhu', tier: 1, basePriceTl: 32 },
  { id: 'ref_07_ca_muoi', codexId: 'vg_ref_07_ca_muoi', rawId: 'raw_06_ca_thuy_san', name: 'Cá Muối Bảo Quản', sub: 'Quân Nhu', tier: 1, basePriceTl: 40 },
  { id: 'ref_08_dau_ca', codexId: 'vg_ref_08_dau_ca', rawId: 'raw_06_ca_thuy_san', name: 'Dầu Cá Tinh Lọc', sub: 'Dược / Công', tier: 2, basePriceTl: 45 },
  { id: 'ref_09_dan_hoi_thuong', codexId: 'vg_ref_09_dan_hoi_thuong', rawId: 'raw_08_thao_duoc_co', name: 'Đan Hồi Thương Binh', sub: 'Dược Phẩm', tier: 2, basePriceTl: 74 },
  { id: 'ref_10_cao_duoc', codexId: 'vg_ref_10_cao_duoc', rawId: 'raw_08_thao_duoc_co', name: 'Cao Dược Phục Hồi', sub: 'Dược Phẩm', tier: 2, basePriceTl: 68 },
  { id: 'ref_11_thuoc_giai_doc', codexId: 'vg_ref_11_thuoc_giai_doc', rawId: 'raw_09_doc_thao_nam_den', name: 'Thuốc Giải Độc', sub: 'Dược Phẩm', tier: 2, basePriceTl: 78 },
  { id: 'ref_12_doc_tam_tien', codexId: 'vg_ref_12_doc_tam_tien', rawId: 'raw_09_doc_thao_nam_den', name: 'Độc Tẩm Tiễn', sub: 'Vũ Khí', tier: 2, basePriceTl: 82 },
  { id: 'ref_13_tra_tinh_tam', codexId: 'vg_ref_13_tra_tinh_tam', rawId: 'raw_10_hoa_tien_tra_mang', name: 'Trà Tĩnh Tâm', sub: 'Thương Phẩm', tier: 2, basePriceTl: 66 },
  { id: 'ref_14_ruou_linh_qua', codexId: 'vg_ref_14_ruou_linh_qua', rawId: 'raw_07_linh_nhan_qua', name: 'Rượu Linh Quả', sub: 'Thương Phẩm', tier: 2, basePriceTl: 72 },
  { id: 'ref_15_mang_ngoc', codexId: 'vg_ref_15_mang_ngoc', rawId: 'raw_10_hoa_tien_tra_mang', name: 'Măng Ngọc Ngự Thiện', sub: 'Thương Phẩm', tier: 2, basePriceTl: 70 },
  { id: 'ref_16_vai_lua_quy', codexId: 'vg_ref_16_vai_lua_quy', rawId: 'raw_05_rau_xanh', name: 'Vải Lụa Quý', sub: 'Xa Xỉ', tier: 2, basePriceTl: 76 },
  { id: 'ref_17_thep_tinh_luyen', codexId: 'vg_ref_17_thep_tinh_luyen', rawId: 'raw_11_quang_sat_dong', name: 'Thép Tinh Luyện', sub: 'Kim Loại', tier: 2, basePriceTl: 62 },
  { id: 'ref_18_vu_khi_thep', codexId: 'vg_ref_18_vu_khi_thep', rawId: 'raw_11_quang_sat_dong', name: 'Vũ Khí Thép', sub: 'Vũ Khí', tier: 2, basePriceTl: 88 },
  { id: 'ref_19_vat_lieu_tuong', codexId: 'vg_ref_19_vat_lieu_tuong', rawId: 'raw_12_da_tang_tho', name: 'Vật Liệu Tường Thành', sub: 'Xây Dựng', tier: 1, basePriceTl: 42 },
  { id: 'ref_20_da_khac_an', codexId: 'vg_ref_20_da_khac_an', rawId: 'raw_12_da_tang_tho', name: 'Đá Khắc Ấn Thành', sub: 'Xây Dựng', tier: 2, basePriceTl: 64 },
  { id: 'ref_21_go_dong_xe', codexId: 'vg_ref_21_go_dong_xe', rawId: 'raw_13_go_cung_tram', name: 'Gỗ Đóng Xe & Thuyền', sub: 'Hậu Cần', tier: 1, basePriceTl: 44 },
  { id: 'ref_22_banh_xe_gia_co', codexId: 'vg_ref_22_banh_xe_gia_co', rawId: 'raw_13_go_cung_tram', name: 'Bánh Xe Gia Cố', sub: 'Hậu Cần', tier: 2, basePriceTl: 58 },
  { id: 'ref_23_than_tinh_luyen', codexId: 'vg_ref_23_than_tinh_luyen', rawId: 'raw_14_than_da_tho', name: 'Than Tinh Luyện', sub: 'Nhiên Liệu', tier: 2, basePriceTl: 54 },
  { id: 'ref_24_thuoc_no_cong_thanh', codexId: 'vg_ref_24_thuoc_no', rawId: 'raw_14_than_da_tho', name: 'Thuốc Nổ Công Thành', sub: 'Vũ Khí', tier: 2, basePriceTl: 92 },
  { id: 'ref_25_muoi_bao_quan', codexId: 'vg_ref_25_muoi_bao_quan', rawId: 'raw_15_muoi_trang_tho', name: 'Muối Bảo Quản Tinh', sub: 'Hậu Cần', tier: 1, basePriceTl: 46 },
  { id: 'ref_26_nuoc_sach_dong_binh', codexId: 'vg_ref_26_nuoc_sach_binh', rawId: 'raw_15_muoi_trang_tho', name: 'Nước Sạch Đóng Bình', sub: 'Hậu Cần', tier: 1, basePriceTl: 50 },
  { id: 'ref_27_thach_tinh_luyen', codexId: 'vg_ref_27_thach_tinh_luyen', rawId: 'raw_16_khoang_tho_linh_thach', name: 'Thạch Tinh Luyện', sub: 'Linh Thạch', tier: 3, basePriceTl: 115 },
  { id: 'ref_28_linh_an_bang', codexId: 'vg_ref_28_linh_an_bang', rawId: 'raw_17_bang_tinh_tho', name: 'Linh Ấn Băng Bảo Quản', sub: 'Băng Tinh', tier: 3, basePriceTl: 125 },
  { id: 'ref_29_ngoc_bang_mai_giac', codexId: 'vg_ref_29_ngoc_bang', rawId: 'raw_17_bang_tinh_tho', name: 'Ngọc Băng Mài Giác', sub: 'Băng Tinh', tier: 3, basePriceTl: 135 },
  { id: 'ref_30_vu_khi_hoa_tinh', codexId: 'vg_ref_30_vu_khi_hoa_tinh', rawId: 'raw_18_hoa_tinh_tho', name: 'Vũ Khí Hỏa Tinh', sub: 'Hỏa Tinh', tier: 3, basePriceTl: 140 },
  { id: 'ref_31_dan_linh_phao', codexId: 'vg_ref_31_dan_linh_phao', rawId: 'raw_18_hoa_tinh_tho', name: 'Đạn Linh Pháo', sub: 'Hỏa Tinh', tier: 3, basePriceTl: 130 },
  { id: 'ref_32_loi_ngoc_mai_giac', codexId: 'vg_ref_32_loi_ngoc', rawId: 'raw_19_loi_phach_tho', name: 'Lôi Ngọc Mài Giác', sub: 'Lôi Phách', tier: 3, basePriceTl: 145 },
  { id: 'ref_33_loi_toc_loi', codexId: 'vg_ref_33_loi_toc_loi', rawId: 'raw_19_loi_phach_tho', name: 'Lõi Tốc Lôi', sub: 'Lôi Phách', tier: 3, basePriceTl: 150 },
  { id: 'ref_34_trang_suc_vang_ngoc', codexId: 'vg_ref_34_trang_suc_vang', rawId: 'raw_20_vang_ngoc_trai_tho', name: 'Trang Sức Vàng Ngọc', sub: 'Xa Xỉ', tier: 3, basePriceTl: 165 },
  { id: 'ref_35_thuong_bai_hoang_kim', codexId: 'vg_ref_35_thuong_bai_vang', rawId: 'raw_20_vang_ngoc_trai_tho', name: 'Thương Bài Hoàng Kim', sub: 'Xa Xỉ', tier: 3, basePriceTl: 170 },
  { id: 'ref_36_vu_khi_quang_minh', codexId: 'vg_ref_36_vu_khi_quang', rawId: 'raw_21_quang_minh_huyet_tinh_tho', name: 'Vũ Khí Quang Minh', sub: 'Quang / Huyết', tier: 4, basePriceTl: 210 },
  { id: 'ref_37_phu_ho_menh_dem', codexId: 'vg_ref_37_phu_ho_menh', rawId: 'raw_21_quang_minh_huyet_tinh_tho', name: 'Phù Hộ Mệnh Đêm', sub: 'Quang / Huyết', tier: 4, basePriceTl: 195 },
  { id: 'ref_38_huyet_chau_tinh_che', codexId: 'vg_ref_38_huyet_chau', rawId: 'raw_21_quang_minh_huyet_tinh_tho', name: 'Huyết Châu Tinh Chế', sub: 'Quang / Huyết', tier: 4, basePriceTl: 215 },
  { id: 'ref_39_am_an_mai_phuc', codexId: 'vg_ref_39_am_an_mai_phuc', rawId: 'raw_21_quang_minh_huyet_tinh_tho', name: 'Ám Ấn Mai Phục', sub: 'Quang / Huyết', tier: 4, basePriceTl: 205 },
  { id: 'ref_40_loi_sach_ky_nang', codexId: 'vg_ref_40_sach_ky_nang', rawId: 'raw_22_hu_khong_hong_mong_tho', name: 'Lõi Sách Kỹ Năng', sub: 'Hư Không / Hồng Mông', tier: 4, basePriceTl: 260 },
  { id: 'ref_41_tinh_the_hu_khong', codexId: 'vg_ref_41_tinh_the_hukhong', rawId: 'raw_22_hu_khong_hong_mong_tho', name: 'Tinh Thể Hư Không', sub: 'Hư Không / Hồng Mông', tier: 4, basePriceTl: 270 },
  { id: 'ref_42_vu_khi_nguyen_to', codexId: 'vg_ref_42_vu_khi_nguyento', rawId: 'raw_22_hu_khong_hong_mong_tho', name: 'Vũ Khí Nguyên Tố', sub: 'Hư Không / Hồng Mông', tier: 4, basePriceTl: 290 },
  { id: 'ref_43_hong_mong_linh_loi', codexId: 'vg_ref_43_hong_mong_loi', rawId: 'raw_22_hu_khong_hong_mong_tho', name: 'Hồng Mông Linh Lõi', sub: 'Hư Không / Hồng Mông', tier: 4, basePriceTl: 340 },
  { id: 'ref_44_dong_tien_tri_linh', codexId: 'vg_ref_44_tri_linh', rawId: 'raw_16_khoang_tho_linh_thach', name: 'Đồng Tiền Tri Linh (TL)', sub: 'Tiền Tệ Web', tier: 3, basePriceTl: 100 },
].map((g) => Object.freeze(g)));

const GOOD_MAP = Object.freeze(Object.fromEntries(REFINED_GOODS_CATALOG.map((g) => [g.id, g])));

const MERCENARY_BY_BIOME = Object.freeze({
  19: { tier: 'Tinh Nhuệ', unitLabel: 'Bộ Binh Cổ Chiến Trường', unitType: 'infantry', unitCostTl: 65, qualityMult: 1.35 },
  20: { tier: 'Tinh Nhuệ', unitLabel: 'Cấm Vệ Bàn Cổ', unitType: 'shield', unitCostTl: 80, qualityMult: 1.35 },
  1: { tier: 'Kỳ Cựu', unitLabel: 'Kỵ Sĩ Lang Trại', unitType: 'cavalry', unitCostTl: 85, qualityMult: 1.25 },
  2: { tier: 'Kỳ Cựu', unitLabel: 'Thuẫn Binh Thiết Lô', unitType: 'shield', unitCostTl: 72, qualityMult: 1.25 },
  18: { tier: 'Kỳ Cựu', unitLabel: 'Hư Không Pháp Sư', unitType: 'mage', unitCostTl: 95, qualityMult: 1.25 },
  0: { tier: 'Hoàng Gia', unitLabel: 'Linh Pháo Thiên Đô', unitType: 'siege', unitCostTl: 120, qualityMult: 1.30 },
});

function normalizeLabel(raw) {
  return String(raw || '')
    .normalize('NFC')
    .replace(/\([^)]*\)/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function matchBiomeDemand(biomeId, biome, good) {
  const demands = Array.isArray(biome?.demands) ? biome.demands : [];
  const normGoodName = normalizeLabel(good.name);
  let matched = false;
  let explicit17x = false;

  if (biomeId === 0 && good.tier >= 3 && good.id !== 'ref_44_dong_tien_tri_linh') {
    matched = true;
  }

  for (const rawDemand of demands) {
    const rawStr = String(rawDemand || '');
    const normDemand = normalizeLabel(rawStr);
    if (!normDemand) continue;
    const isMatch = (
      normGoodName === normDemand
      || good.id === rawStr.trim()
      || (normDemand.length >= 6 && normGoodName.startsWith(normDemand))
    );
    if (isMatch) {
      matched = true;
      if (/1\.7×|1\.7x/i.test(rawStr)) {
        explicit17x = true;
      }
    }
  }

  return { isHighDemand: matched, explicit17x };
}

/**
 * Computes exact Regional Trade City sale price quote (`1.4×–1.7×` high demand,
 * up to `+12%` commerce negotiation, Coastal `+10%`, Alliance `+8%`, Pure Tri Linh output).
 */
export function computeTradeQuote({
  biomeId = 1,
  refinedItemId = 'ref_01_luong_kho',
  qty = 1,
  commerceLevel = 0,
  isAllied = false,
  hasMerchantPass = false,
} = {}) {
  const bId = Math.max(0, Math.min(20, Math.floor(Number(biomeId) || 0)));
  const biome = BIOMES_DATA[bId] || BIOMES_DATA[1];
  const good = GOOD_MAP[String(refinedItemId || '').trim()] || REFINED_GOODS_CATALOG[0];
  const cleanQty = Math.max(1, Math.floor(Number(qty) || 1));

  const { isHighDemand, explicit17x } = matchBiomeDemand(bId, biome, good);
  let baseDemandMult;
  if (isHighDemand) {
    if (explicit17x) {
      baseDemandMult = 1.7;
    } else if (bId === 0) {
      baseDemandMult = good.tier >= 4 ? 1.7 : good.tier === 3 ? 1.55 : 1.5;
    } else {
      baseDemandMult = good.tier >= 4 ? 1.65 : good.tier === 3 ? 1.58 : good.tier === 2 ? 1.5 : 1.45;
      if (bId === 10 && good.sub === 'Xa Xỉ') {
        baseDemandMult = Math.min(1.7, Number((baseDemandMult + 0.15).toFixed(4)));
      }
    }
  } else {
    baseDemandMult = good.tier >= 3 ? 1.15 : good.tier === 2 ? 1.08 : 1.0;
    if (bId === 10 && good.sub === 'Xa Xỉ') {
      baseDemandMult = Math.min(1.15, Number((baseDemandMult + 0.07).toFixed(4)));
    }
  }

  const clampedCommerce = Math.max(0, Math.min(10, Math.floor(Number(commerceLevel) || 0)));
  const commerceBonusPct = Number((clampedCommerce * 1.2).toFixed(2)); // Up to +12%
  const coastalBonusPct = bId === 8 ? 10 : 0;
  const allianceBonusPct = isAllied ? 8 : 0;
  const bonusMult = 1 + (commerceBonusPct + coastalBonusPct + allianceBonusPct) / 100;

  let taxRate = 0;
  if (bId === 0) {
    taxRate = (isAllied || hasMerchantPass) ? 0.03 : 0.12;
  }

  const multiplier = Number((baseDemandMult * bonusMult * (1 - taxRate)).toFixed(4));
  const unitPriceTl = Math.max(1, Math.round(good.basePriceTl * multiplier));
  const totalPureTl = Math.floor(good.basePriceTl * multiplier * cleanQty);

  return {
    biomeId: bId,
    biomeName: biome.name,
    cityName: biome.city,
    refinedItemId: good.id,
    itemName: good.name,
    basePriceTl: good.basePriceTl,
    qty: cleanQty,
    isHighDemand,
    baseDemandMult,
    commerceBonusPct,
    coastalBonusPct,
    allianceBonusPct,
    taxRate,
    multiplier,
    unitPriceTl,
    totalPureTl,
    tlBucket: 'tri_linh',
  };
}

/**
 * Evaluates an Auto-Trade price band rule (`1.0 <= minMult <= maxMult <= 2.5`).
 */
export function evaluateAutoTradeBand({ minMult, maxMult, offerMult } = {}) {
  const min = Number(minMult);
  const max = Number(maxMult);
  const offer = Number(offerMult);

  if (!Number.isFinite(min) || !Number.isFinite(max) || min < 1.0 || max > 2.5 || min > max) {
    return {
      accepted: false,
      decision: 'INVALID_BAND',
      reason: 'Dải Auto-Trade phải nằm trong 1,0× – 2,5× và Min ≤ Max.',
    };
  }
  if (!Number.isFinite(offer) || offer <= 0) {
    return {
      accepted: false,
      decision: 'INVALID_BAND',
      reason: 'Hệ số đề nghị không hợp lệ.',
    };
  }
  if (offer < min) {
    return {
      accepted: false,
      decision: 'AUTO_REJECT',
      reason: `Đề nghị ${offer.toFixed(2)}× thấp hơn sàn ${min.toFixed(2)}×.`,
    };
  }
  if (offer > max) {
    return {
      accepted: false,
      decision: 'AUTO_REJECT',
      reason: `Đề nghị ${offer.toFixed(2)}× vượt trần ${max.toFixed(2)}×.`,
    };
  }
  return {
    accepted: true,
    decision: 'AUTO_ACCEPT',
    reason: `Đề nghị ${offer.toFixed(2)}× khớp dải [${min.toFixed(2)}×..${max.toFixed(2)}×].`,
  };
}

/**
 * Mounts the Regional Trade & Diplomacy panel inside `#panelSlotTrade`.
 */
export function mountTradeDiplomacyPanel(containerEl, ctx = {}) {
  if (!containerEl) return { update() {}, destroy() {} };

  let state = ctx.state || {};
  let selectedBiomeId = null;
  let userPickedBiome = false;
  let selectedItemId = 'ref_01_luong_kho';
  let sellQty = 20;
  let refineItemId = 'ref_13_tra_tinh_tam';
  let userPickedRefineItem = false;
  let refineQty = 10;
  let minMult = 1.4;
  let maxMult = 1.8;
  let autoRuleHydrated = false;
  let testOfferMult = 1.55;
  let mercCount = 10;
  let notice = null;
  let destroyed = false;

  function formatCountdownShort(untilIso) {
    const ms = untilIso ? Date.parse(untilIso) - Date.now() : 0;
    const sec = Math.max(0, Math.ceil(ms / 1000));
    if (sec <= 0) return 'Hoàn tất...';
    if (sec < 60) return `${sec}s`;
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    if (m < 60) return `${m}p ${String(s).padStart(2, '0')}s`;
    const h = Math.floor(m / 60);
    return `${h}g ${String(m % 60).padStart(2, '0')}p`;
  }

  function computeProgressPct(startIso, endIso) {
    const s = startIso ? Date.parse(startIso) : 0;
    const e = endIso ? Date.parse(endIso) : 0;
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) return 100;
    return Math.max(0, Math.min(100, Math.round(((Date.now() - s) / (e - s)) * 100)));
  }

  function formatShortEta(minutes) {
    const mins = Math.max(0, Math.round(Number(minutes) || 0));
    if (mins <= 0) return '0p';
    if (mins < 60) return `${mins}p`;
    let h = Math.floor(mins / 60);
    let m = mins % 60;
    if (m >= 60) {
      h += 1;
      m = 0;
    }
    if (h >= 24) {
      const days = Math.floor(h / 24);
      const remH = h % 24;
      return remH > 0 ? `${days} ngày ${remH}g` : `${days} ngày`;
    }
    return m > 0 ? `${h}g ${String(m).padStart(2, '0')}p` : `${h}g`;
  }

  function render() {
    if (destroyed) return;
    const isLive = Boolean(state.authenticated && state.hasServerInventory);
    const stage = Math.max(1, Math.min(4, Math.floor(Number(state.currentStage || 1))));
    const alliances = state.alliances || {};
    const favorabilityMap = state.cityFavorability || {};
    const commerceLevel = Number(state.commerceLevel ?? 2);
    const rawStock = state.warehouse?.raw || {};
    const refStock = state.warehouse?.refined || {};

    if (!autoRuleHydrated && state.autoTradeRule && typeof state.autoTradeRule === 'object') {
      const srvMin = Number(state.autoTradeRule.minMult);
      const srvMax = Number(state.autoTradeRule.maxMult);
      if (Number.isFinite(srvMin) && Number.isFinite(srvMax) && srvMin >= 1.0 && srvMax <= 2.5 && srvMin <= srvMax) {
        minMult = srvMin;
        maxMult = srvMax;
        autoRuleHydrated = true;
      }
    }

    const originCoord = state.citadel
      ? { q: Number(state.citadel.center_q), r: Number(state.citadel.center_r) }
      : { q: 296, r: 558 };

    // Sort all 20 Trade Cities + Đế Đô by nearest distance from player's Citadel
    const sortedCities = BIOMES_DATA.map((b) => ({
      biome: b,
      dist: hexDistance(originCoord.q, originCoord.r, b.cx, b.cy),
    })).sort((a, b) => a.dist - b.dist || a.biome.id - b.biome.id);

    if (!userPickedBiome && (selectedBiomeId === null || selectedBiomeId === undefined)) {
      selectedBiomeId = sortedCities[0]?.biome?.id ?? 1;
    }
    if (selectedBiomeId === null || selectedBiomeId === undefined) selectedBiomeId = 1;

    const isAllied = Boolean(alliances[String(selectedBiomeId)]);
    const favorability = Number(favorabilityMap[String(selectedBiomeId)] ?? 15);
    const hasMerchantPass = Boolean(Number(refStock.ref_35_thuong_bai_hoang_kim || 0) > 0);

    // Auto-focus refining recipe onto a raw material the player actually owns only if not explicitly picked
    const curRefRecipe = GOOD_MAP[refineItemId] || REFINED_GOODS_CATALOG[0];
    if (!userPickedRefineItem && Number(rawStock[curRefRecipe.rawId] || 0) <= 0) {
      const ownedRawKey = Object.keys(rawStock).find((k) => Number(rawStock[k] || 0) > 0);
      if (ownedRawKey) {
        const matchGood = REFINED_GOODS_CATALOG.find((g) => g.rawId === ownedRawKey);
        if (matchGood) refineItemId = matchGood.id;
      }
    }
    const activeRefineGood = GOOD_MAP[refineItemId] || REFINED_GOODS_CATALOG[0];
    const ownedRawForRecipe = Math.max(0, Math.floor(Number(rawStock[activeRefineGood.rawId] || 0)));

    const rawEntries = Object.entries(rawStock).filter(([, v]) => Number(v) > 0);
    const refEntries = Object.entries(refStock).filter(([, v]) => Number(v) > 0);
    const warehousePills = [
      ...rawEntries.map(([id, qty]) => el('span', { className: 'warehouse-item-pill tnum' },
        el('span', { text: RAW_RESOURCE_NAMES[id] || id }),
        el('strong', { text: `×${formatViNumber(qty)}` }),
      )),
      ...refEntries.map(([id, qty]) => el('span', { className: 'warehouse-item-pill tnum' },
        el('span', { text: GOOD_MAP[id]?.name || id }),
        el('strong', { text: `×${formatViNumber(qty)}` }),
      )),
    ];

    const refineSelect = el(
      'select',
      {
        className: 'panel-select',
        id: 'refineItemSelect',
        ariaLabel: 'Chọn công thức tinh luyện đặc sản',
        onChange: (ev) => {
          userPickedRefineItem = true;
          refineItemId = String(ev.target.value);
          render();
        },
      },
      ...REFINED_GOODS_CATALOG.map((g) => {
        const haveRaw = Math.max(0, Math.floor(Number(rawStock[g.rawId] || 0)));
        return el('option', {
          value: g.id,
          selected: g.id === refineItemId ? 'selected' : null,
          text: `${g.name} ← ${RAW_RESOURCE_NAMES[g.rawId] || g.rawId} (Có: ${haveRaw})`,
        });
      }),
    );
    refineSelect.value = refineItemId;

    const refineFeeTileSlot = el('div', null);
    const refineSubmitBtn = el('button', {
      type: 'button',
      className: 'panel-btn panel-btn--jade',
      dataset: { action: 'goods-refine' },
      text: 'Tinh Luyện',
      onClick: async () => {
        const feeTl = Math.max(1, Math.ceil(activeRefineGood.basePriceTl * 0.12)) * refineQty;
        if (ownedRawForRecipe < refineQty) return;
        if (typeof ctx.onAction === 'function') {
          const res = await ctx.onAction('goods_refine', {
            refinedItemId: activeRefineGood.id,
            rawId: activeRefineGood.rawId,
            itemName: activeRefineGood.name,
            qty: refineQty,
            feeTl,
          });
          if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
          render();
        }
      },
    });

    function refreshRefineLive() {
      const feeTl = Math.max(1, Math.ceil(activeRefineGood.basePriceTl * 0.12)) * refineQty;
      const canNow = ownedRawForRecipe >= refineQty;
      const estSec = Math.max(15, (activeRefineGood.tier >= 4 ? 75 : activeRefineGood.tier === 3 ? 45 : activeRefineGood.tier === 2 ? 25 : 15) * refineQty);
      const estLabel = estSec < 60 ? `${estSec}s` : `${Math.floor(estSec / 60)}p ${String(estSec % 60).padStart(2, '0')}s`;
      setChildren(
        refineFeeTileSlot,
        makeMetricTile(
          'Nguyên Liệu / Phí Lò',
          `Có ${formatViNumber(ownedRawForRecipe)}/${refineQty} • -${formatViNumber(feeTl)} TL`,
          canNow ? 'jade' : 'danger',
        ),
      );
      refineSubmitBtn.disabled = !canNow;
      refineSubmitBtn.textContent = canNow
        ? `Tinh Luyện +${refineQty} ${activeRefineGood.name} (${estLabel})`
        : `Thiếu ${RAW_RESOURCE_NAMES[activeRefineGood.rawId] || 'Nguyên Liệu Thô'} (${ownedRawForRecipe}/${refineQty})`;
    }

    const refineQtyInput = el('input', {
      type: 'number',
      id: 'refineQtyInput',
      className: 'panel-input tnum',
      min: '1',
      max: '200',
      value: String(refineQty),
      onInput: (ev) => {
        refineQty = Math.max(1, Math.min(200, Math.floor(Number(ev.target.value) || 1)));
        refreshRefineLive();
      },
      onChange: (ev) => {
        refineQty = Math.max(1, Math.min(200, Math.floor(Number(ev.target.value) || 1)));
        ev.target.value = String(refineQty);
        refreshRefineLive();
      },
    });
    refreshRefineLive();

    const refineQueue = Array.isArray(state.refineQueue) ? state.refineQueue : [];
    const refineQueueBlock = refineQueue.length > 0
      ? el(
          'div',
          { className: 'queue-list' },
          ...refineQueue.map((job) => {
            const pct = computeProgressPct(job.startedAt, job.readyAt);
            return el(
              'div',
              { className: 'queue-row' },
              el(
                'div',
                { className: 'queue-row-head' },
                el('strong', { className: 'queue-row-title', text: `Đang luyện +${job.qty} ${job.itemName || GOOD_MAP[job.refinedItemId]?.name || 'Đặc Sản'}` }),
                el('span', {
                  className: 'queue-countdown tnum',
                  dataset: { countdownUntil: job.readyAt || '' },
                  text: formatCountdownShort(job.readyAt),
                }),
              ),
              el(
                'div',
                { className: 'queue-progress-track' },
                el('div', {
                  className: 'queue-progress-fill queue-progress-fill--jade',
                  dataset: { progressStart: job.startedAt || '', progressEnd: job.readyAt || '' },
                  style: `width:${pct}%`,
                }),
              ),
            );
          }),
        )
      : null;

    const refineCard = makePanelCard(
      {
        eyebrow: 'BƯỚC 1–2 • KHO THÀNH & LÒ TINH LUYỆN',
        title: 'Kho Hàng & Tinh Luyện Đặc Sản',
        iconNode: makeSpriteThumb('vg_bld_lo_tinh_luyen', 'Lò Tinh Luyện', { size: 32 }),
        badgeText: refineQueue.length > 0 ? `Lò: ${refineQueue.length}/5` : `${rawEntries.length + refEntries.length} Loại`,
        badgeTone: warehousePills.length > 0 || refineQueue.length > 0 ? 'jade' : 'neutral',
      },
      warehousePills.length > 0
        ? el('div', { className: 'warehouse-pill-list' }, ...warehousePills)
        : makeNoticeBanner('Kho Thành đang trống — hãy bấm vào biểu tượng Mỏ Tài Nguyên gần Thành để cử Dân Công khai thác nguyên liệu thô trước!', 'gold'),
      refineQueueBlock,
      el('div', { className: 'field-group' },
        el('label', { className: 'field-label', for: 'refineItemSelect', text: 'Công Thức Tinh Luyện (1 Thô → 1 Đặc Sản)' }),
        refineSelect,
      ),
      el('div', { className: 'dual-metric-grid tnum' },
        el('div', { className: 'field-group' },
          el('label', { className: 'field-label', for: 'refineQtyInput', text: 'Số Lượng Tinh Luyện' }),
          refineQtyInput,
        ),
        refineFeeTileSlot,
      ),
      el('div', { className: 'panel-btn-row' }, refineSubmitBtn),
    );

    const destBiome = BIOMES_DATA[selectedBiomeId] || BIOMES_DATA[1];
    const cityDist = hexDistance(originCoord.q, originCoord.r, destBiome.cx, destBiome.cy);
    const caravanEtaLabel = formatShortEta(cityDist * 3.1);
    const ownedSelectedGood = Math.max(0, Math.floor(Number(refStock[selectedItemId] ?? (isLive ? 0 : 40))));
    const selectedGood = GOOD_MAP[selectedItemId] || REFINED_GOODS_CATALOG[0];
    const cityCodexId = selectedBiomeId === 0 ? 'vg_capital_thien_do' : 'vg_bld_thanh_thuong';

    const citySelect = el(
      'select',
      {
        className: 'panel-select',
        id: 'tradeCitySelect',
        ariaLabel: 'Chọn Thành Thương vùng (xếp theo gần nhất)',
        onChange: (ev) => {
          userPickedBiome = true;
          selectedBiomeId = Math.max(0, Math.min(20, Math.floor(Number(ev.target.value) || 0)));
          render();
        },
      },
      ...sortedCities.map(({ biome: b, dist }) => el('option', {
        value: String(b.id),
        selected: b.id === selectedBiomeId ? 'selected' : null,
        text: `${b.id === 0 ? 'Đế Đô' : `Vùng ${b.id}`}: ${b.city} (${b.faction}) • Cách ${dist} ô`,
      })),
    );
    citySelect.value = String(selectedBiomeId);

    const itemSelect = el(
      'select',
      {
        className: 'panel-select',
        id: 'tradeItemSelect',
        ariaLabel: 'Chọn đặc sản tinh luyện',
        onChange: (ev) => {
          selectedItemId = String(ev.target.value);
          render();
        },
      },
      ...REFINED_GOODS_CATALOG.map((g) => {
        const have = Math.max(0, Math.floor(Number(refStock[g.id] ?? (isLive ? 0 : 40))));
        return el('option', {
          value: g.id,
          selected: g.id === selectedItemId ? 'selected' : null,
          text: `${g.name} (Kho: ${have} • Gốc ${g.basePriceTl} TL)`,
        });
      }),
    );
    itemSelect.value = selectedItemId;

    const tradeBadge = el('span', { className: 'status-tag tnum', text: '' });
    const tradeLiveBody = el('div', { className: 'panel-stack-inner' });
    let latestQuote = null;

    function refreshTradeLive() {
      const qQuote = computeTradeQuote({
        biomeId: selectedBiomeId,
        refinedItemId: selectedItemId,
        qty: sellQty,
        commerceLevel,
        isAllied,
        hasMerchantPass,
      });
      latestQuote = qQuote;
      const lacksGoods = isLive && ownedSelectedGood < sellQty;
      setStatusBadge(
        tradeBadge,
        qQuote.isHighDemand ? `Giá Cao ${qQuote.multiplier}×` : `Cơ Bản ${qQuote.multiplier}×`,
        qQuote.isHighDemand ? 'jade' : 'neutral',
      );
      const imperialTaxBanner = selectedBiomeId === 0
        ? makeNoticeBanner(
            isAllied || hasMerchantPass
              ? 'Thuế Giao Dịch Đế Đô: 3% (đã kích hoạt ưu đãi Đồng Minh / Thương Bài Hoàng Kim).'
              : 'Thuế Giao Dịch Đế Đô: 12% (chưa ký Đồng Minh — giảm xuống còn 3% khi ký Đồng Minh hoặc sở hữu Thương Bài Hoàng Kim).',
            isAllied || hasMerchantPass ? 'jade' : 'gold',
          )
        : null;
      setChildren(
        tradeLiveBody,
        imperialTaxBanner,
        lacksGoods
          ? makeNoticeBanner(`Kho hiện chỉ có ${ownedSelectedGood}/${sellQty} ${selectedGood.name}. Hãy khai thác mỏ & tinh luyện ở Lò phía trên trước khi giao thương!`, 'gold')
          : null,
        el('div', { className: 'dual-metric-grid tnum' },
          makeMetricTile('Đơn Giá Thực Nhận', `${formatViNumber(qQuote.unitPriceTl)} TL`),
          makeMetricTile('Tổng Tri Linh Sạch', `+${formatViNumber(qQuote.totalPureTl)} TL`, 'jade'),
        ),
        el('div', { className: 'panel-btn-row' },
          el('button', {
            type: 'button',
            className: 'panel-btn panel-btn--gold',
            disabled: lacksGoods,
            dataset: { action: 'trade-dispatch' },
            text: lacksGoods
              ? `Chưa Đủ Hàng (${ownedSelectedGood}/${sellQty})`
              : `Cử Đoàn Thương Bán (+${formatViNumber(qQuote.totalPureTl)} TL • Đi ${caravanEtaLabel})`,
            onClick: async () => {
              if (lacksGoods || !latestQuote) return;
              if (typeof ctx.openDispatchModal === 'function') {
                ctx.openDispatchModal({
                  missionType: 'trade',
                  target: {
                    q: destBiome.cx,
                    r: destBiome.cy,
                    biomeId: selectedBiomeId,
                    title: latestQuote.cityName,
                  },
                  tradeInfo: {
                    biomeId: selectedBiomeId,
                    cityName: latestQuote.cityName,
                    refinedItemId: selectedItemId,
                    itemName: selectedGood.name,
                    qty: sellQty,
                    unitPriceTl: latestQuote.unitPriceTl,
                    totalPureTl: latestQuote.totalPureTl,
                    multiplier: latestQuote.multiplier,
                  },
                });
                return;
              }
              if (typeof ctx.onAction === 'function') {
                const res = await ctx.onAction('trade_send_caravan', { biomeId: selectedBiomeId });
                if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
                render();
              }
            },
          }),
        ),
      );
    }

    const qtyInput = el('input', {
      type: 'number',
      id: 'tradeQtyInput',
      className: 'panel-input tnum',
      min: '1',
      max: '500',
      value: String(sellQty),
      onInput: (ev) => {
        sellQty = Math.max(1, Math.min(500, Math.floor(Number(ev.target.value) || 1)));
        refreshTradeLive();
      },
      onChange: (ev) => {
        sellQty = Math.max(1, Math.min(500, Math.floor(Number(ev.target.value) || 1)));
        ev.target.value = String(sellQty);
        refreshTradeLive();
      },
    });
    refreshTradeLive();
    const quote = latestQuote;

    const tradeCard = makePanelCard(
      {
        eyebrow: `BƯỚC 3 • CÁCH ${cityDist} Ô • EST ĐOÀN THƯƠNG ~${caravanEtaLabel}`,
        title: 'Thương Hội 20 Thành Thương & Đế Đô',
        iconNode: makeSpriteThumb(cityCodexId, quote.cityName, { size: 36 }),
        badgeNode: tradeBadge,
      },
      el('div', { className: 'field-group' },
        el('label', { className: 'field-label', for: 'tradeCitySelect', text: 'Thành Thương Đích (Xếp Từ Gần Nhất)' }),
        citySelect,
      ),
      el('div', { className: 'field-group' },
        el('label', { className: 'field-label', for: 'tradeItemSelect', text: 'Đặc Sản Tinh Luyện' }),
        itemSelect,
        el(
          'div',
          { className: 'selected-good-preview' },
          makeSpriteThumb(selectedGood.codexId, selectedGood.name, { size: 36 }),
          el(
            'div',
            { className: 'selected-good-copy' },
            el('strong', { text: `${selectedGood.name} • Kho: ${formatViNumber(ownedSelectedGood)}` }),
            el('span', { className: 'unit-row-meta tnum', text: `${selectedGood.sub} • Cấp ${selectedGood.tier} • Gốc ${selectedGood.basePriceTl} TL` }),
          ),
        ),
      ),
      el('div', { className: 'field-group' },
        el('label', { className: 'field-label', for: 'tradeQtyInput', text: 'Số Lượng Giao Dịch' }),
        qtyInput,
      ),
      tradeLiveBody,
    );

    const autoBadge = el('span', { className: 'status-tag tnum', text: '' });
    const autoFeedbackSlot = el('div', { className: 'panel-stack-inner' });
    const autoSaveBtn = el('button', {
      type: 'button',
      className: 'panel-btn panel-btn--gold',
      dataset: { action: 'trade-auto-rule' },
      text: stage < 2 ? 'Mở Ở Stage 2 (Ngày 4+)' : 'Lưu Quy Tắc Auto-Trade',
      onClick: async () => {
        const curBand = evaluateAutoTradeBand({ minMult, maxMult, offerMult: testOfferMult });
        if (stage < 2 || curBand.decision === 'INVALID_BAND') return;
        if (typeof ctx.onAction === 'function') {
          const res = await ctx.onAction('trade_auto_rule', { biomeId: selectedBiomeId, minMult, maxMult });
          if (res?.ok !== false) autoRuleHydrated = true;
          if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
          render();
        }
      },
    });

    function refreshAutoLive() {
      const bandResult = evaluateAutoTradeBand({ minMult, maxMult, offerMult: testOfferMult });
      setStatusBadge(
        autoBadge,
        bandResult.decision === 'AUTO_ACCEPT' ? 'Tự Khớp' : bandResult.decision === 'AUTO_REJECT' ? 'Từ Chối' : 'Lỗi Dải',
        bandResult.accepted ? 'jade' : 'cinnabar',
      );
      setChildren(
        autoFeedbackSlot,
        makeNoticeBanner(bandResult.reason, bandResult.accepted ? 'jade' : 'danger'),
      );
      autoSaveBtn.disabled = stage < 2 || bandResult.decision === 'INVALID_BAND';
    }
    refreshAutoLive();

    const autoCard = makePanelCard(
      {
        eyebrow: 'STAGE 2+ • TỰ ĐỘNG KHỚP LỆNH',
        title: 'Biên Độ Auto-Trade & Hạn 4 Giờ',
        badgeNode: autoBadge,
      },
      el('div', { className: 'dual-metric-grid' },
        el('div', { className: 'field-group' },
          el('label', { className: 'field-label', for: 'autoMinInput', text: 'Sàn Min (1.0–2.5)' }),
          el('input', {
            type: 'number',
            id: 'autoMinInput',
            className: 'panel-input tnum',
            step: '0.05',
            min: '1.0',
            max: '2.5',
            value: String(minMult),
            onInput: (ev) => {
              minMult = Number(ev.target.value);
              autoRuleHydrated = true;
              refreshAutoLive();
            },
            onChange: (ev) => {
              minMult = Number(ev.target.value);
              autoRuleHydrated = true;
              refreshAutoLive();
            },
          }),
        ),
        el('div', { className: 'field-group' },
          el('label', { className: 'field-label', for: 'autoMaxInput', text: 'Trần Max (1.0–2.5)' }),
          el('input', {
            type: 'number',
            id: 'autoMaxInput',
            className: 'panel-input tnum',
            step: '0.05',
            min: '1.0',
            max: '2.5',
            value: String(maxMult),
            onInput: (ev) => {
              maxMult = Number(ev.target.value);
              autoRuleHydrated = true;
              refreshAutoLive();
            },
            onChange: (ev) => {
              maxMult = Number(ev.target.value);
              autoRuleHydrated = true;
              refreshAutoLive();
            },
          }),
        ),
      ),
      el('div', { className: 'field-group' },
        el('label', { className: 'field-label', for: 'autoOfferInput', text: 'Thử Đề Nghị Đối Tác (Hệ số ×)' }),
        el('input', {
          type: 'number',
          id: 'autoOfferInput',
          className: 'panel-input tnum',
          step: '0.05',
          min: '0.5',
          max: '3.0',
          value: String(testOfferMult),
          onInput: (ev) => {
            testOfferMult = Number(ev.target.value);
            refreshAutoLive();
          },
          onChange: (ev) => {
            testOfferMult = Number(ev.target.value);
            refreshAutoLive();
          },
        }),
      ),
      autoFeedbackSlot,
      makeNoticeBanner('Thương Lượng Thủ Công: Phải phản hồi trong 04:00:00 trước khi thương nhân bỏ đi (-5 Uy Tín, -10 Thiện Cảm).', 'gold'),
      el('div', { className: 'panel-btn-row' }, autoSaveBtn),
    );

    const merc = MERCENARY_BY_BIOME[selectedBiomeId] || {
      tier: 'Tiêu Chuẩn',
      unitLabel: 'Lính Đánh Thuê Vùng',
      unitType: 'infantry',
      unitCostTl: 55,
      qualityMult: 1.0,
    };
    const mercCostTl = Math.floor(mercCount * merc.unitCostTl * (isAllied ? 0.9 : 1.0));
    const canSignAlliance = stage >= 2 && favorability >= 20 && !isAllied;

    const diplomacyCard = makePanelCard(
      {
        eyebrow: `NGOẠI GIAO & LÍNH ĐÁNH THUÊ • STAGE ${stage >= 2 ? 'MỞ' : 'KHÓA (S2)'}`,
        title: `${quote.cityName} • Thiện Cảm ${favorability}/20`,
        badgeText: isAllied ? 'Đồng Minh (+8%)' : 'Trung Lập',
        badgeTone: isAllied ? 'jade' : 'neutral',
      },
      stage < 2
        ? makeNoticeBanner('Ký Đồng Minh & Hợp Đồng Dài Hạn mở khóa tại Stage 2 (Ngày 4+). Cần ≥ 20 Thiện Cảm.', 'gold')
        : (!isAllied && favorability < 20)
          ? makeNoticeBanner(`Thiện cảm hiện tại ${favorability}/20. Giao thương thêm hoặc Tặng Lễ (+5 Thiện Cảm • 300 TL) để đạt ≥ 20.`, 'gold')
          : null,
      el('div', { className: 'dual-metric-grid tnum' },
        makeMetricTile('Lính Đánh Thuê Vùng', `${merc.unitLabel} (${merc.tier})`),
        makeMetricTile(`Chi Phí Thuê ${mercCount} Lính`, `${formatViNumber(mercCostTl)} TL`, 'gold'),
      ),
      el('div', { className: 'panel-btn-row' },
        el('button', {
          type: 'button',
          className: 'panel-btn panel-btn--gold panel-btn--sm',
          dataset: { action: 'trade-gift' },
          text: 'Tặng Lễ (+5 Thiện Cảm • 300 TL)',
          onClick: async () => {
            if (typeof ctx.onAction === 'function') {
              const res = await ctx.onAction('trade_gift', { biomeId: selectedBiomeId });
              if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
              render();
            }
          },
        }),
        el('button', {
          type: 'button',
          className: 'panel-btn panel-btn--jade',
          disabled: !canSignAlliance,
          dataset: { action: 'trade-alliance' },
          text: isAllied ? 'Đã Ký Đồng Minh' : 'Ký Hiệp Ước Đồng Minh',
          onClick: async () => {
            if (!canSignAlliance) return;
            if (typeof ctx.onAction === 'function') {
              const res = await ctx.onAction('trade_alliance', { biomeId: selectedBiomeId, contractType: 'alliance' });
              if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
              render();
            }
          },
        }),
        el('button', {
          type: 'button',
          className: 'panel-btn panel-btn--ghost',
          dataset: { action: 'trade-hire-merc' },
          text: `Thuê ${mercCount} Lính (${formatViNumber(mercCostTl)} TL)`,
          onClick: async () => {
            if (typeof ctx.onAction === 'function') {
              const res = await ctx.onAction('trade_alliance', {
                biomeId: selectedBiomeId,
                contractType: 'hire_mercenaries',
                count: mercCount,
                costTl: mercCostTl,
              });
              if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
              render();
            }
          },
        }),
      ),
    );

    const nodes = [];
    if (notice) nodes.push(makeNoticeBanner(notice.message, notice.tone));
    nodes.push(refineCard, tradeCard, autoCard, diplomacyCard);
    containerEl.replaceChildren(el('div', { className: 'panel-stack' }, ...nodes));
  }

  render();

  return {
    selectBiome(biomeId) {
      userPickedBiome = true;
      const nextId = Math.max(0, Math.min(20, Math.floor(Number(biomeId) || 0)));
      selectedBiomeId = nextId;
      render();
    },
    selectRefineItem(itemId) {
      const cleanId = String(itemId || '').trim();
      if (!Object.hasOwn(GOOD_MAP, cleanId)) return false;
      userPickedRefineItem = true;
      refineItemId = cleanId;
      notice = {
        message: `Đã chọn công thức tinh luyện ${GOOD_MAP[cleanId].name} (cần ${RAW_RESOURCE_NAMES[GOOD_MAP[cleanId].rawId] || GOOD_MAP[cleanId].rawId}).`,
        tone: 'gold',
      };
      render();
      const selEl = containerEl.querySelector?.('#refineItemSelect');
      if (selEl && typeof selEl.scrollIntoView === 'function') {
        try { selEl.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch {}
      }
      return true;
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
