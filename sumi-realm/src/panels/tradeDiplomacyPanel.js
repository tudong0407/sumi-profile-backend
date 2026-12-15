/**
 * sumi-realm/src/panels/tradeDiplomacyPanel.js
 * 44 Refined Goods regional trade pricing (1.4x-1.7x high demand, Pure Tri Linh only),
 * Auto-Trade price band editor, 4h manual negotiation countdown, and Stage 2+ Diplomacy & Mercenaries.
 */

import { BIOMES_DATA } from '../mapEngine.js';
import {
  el,
  formatViNumber,
  makeMetricTile,
  makeNoticeBanner,
  makePanelCard,
  makeSpriteThumb,
} from './panelDom.js';

export const REFINED_GOODS_CATALOG = Object.freeze([
  { id: 'ref_01_luong_kho', codexId: 'vg_ref_01_luong_kho', name: 'Lương Khô Quân Nhu', sub: 'Quân Nhu', tier: 1, basePriceTl: 34 },
  { id: 'ref_02_thit_muoi', codexId: 'vg_ref_02_thit_muoi', name: 'Thịt Muối Hun Khói', sub: 'Quân Nhu', tier: 1, basePriceTl: 46 },
  { id: 'ref_03_khau_phan', codexId: 'vg_ref_03_khau_phan', name: 'Khẩu Phần Dinh Dưỡng', sub: 'Dinh Dưỡng', tier: 1, basePriceTl: 38 },
  { id: 'ref_04_tiec_dac_san', codexId: 'vg_ref_04_tiec_dac_san', name: 'Tiệc Đặc Sản', sub: 'Dinh Dưỡng', tier: 2, basePriceTl: 52 },
  { id: 'ref_05_da_thuoc', codexId: 'vg_ref_05_da_thuoc', name: 'Da Thuộc Tinh Chế', sub: 'Công Nghiệp', tier: 1, basePriceTl: 48 },
  { id: 'ref_06_bot_mi_tinh', codexId: 'vg_ref_06_bot_mi_tinh', name: 'Bột Mì Tinh', sub: 'Quân Nhu', tier: 1, basePriceTl: 32 },
  { id: 'ref_07_ca_muoi', codexId: 'vg_ref_07_ca_muoi', name: 'Cá Muối Bảo Quản', sub: 'Quân Nhu', tier: 1, basePriceTl: 40 },
  { id: 'ref_08_dau_ca', codexId: 'vg_ref_08_dau_ca', name: 'Dầu Cá Tinh Lọc', sub: 'Dược / Công', tier: 2, basePriceTl: 45 },
  { id: 'ref_09_dan_hoi_thuong', codexId: 'vg_ref_09_dan_hoi_thuong', name: 'Đan Hồi Thương Binh', sub: 'Dược Phẩm', tier: 2, basePriceTl: 74 },
  { id: 'ref_10_cao_duoc', codexId: 'vg_ref_10_cao_duoc', name: 'Cao Dược Phục Hồi', sub: 'Dược Phẩm', tier: 2, basePriceTl: 68 },
  { id: 'ref_11_thuoc_giai_doc', codexId: 'vg_ref_11_thuoc_giai_doc', name: 'Thuốc Giải Độc', sub: 'Dược Phẩm', tier: 2, basePriceTl: 78 },
  { id: 'ref_12_doc_tam_tien', codexId: 'vg_ref_12_doc_tam_tien', name: 'Độc Tẩm Tiễn', sub: 'Vũ Khí', tier: 2, basePriceTl: 82 },
  { id: 'ref_13_tra_tinh_tam', codexId: 'vg_ref_13_tra_tinh_tam', name: 'Trà Tĩnh Tâm', sub: 'Thương Phẩm', tier: 2, basePriceTl: 66 },
  { id: 'ref_14_ruou_linh_qua', codexId: 'vg_ref_14_ruou_linh_qua', name: 'Rượu Linh Quả', sub: 'Thương Phẩm', tier: 2, basePriceTl: 72 },
  { id: 'ref_15_mang_ngoc', codexId: 'vg_ref_15_mang_ngoc', name: 'Măng Ngọc Ngự Thiện', sub: 'Thương Phẩm', tier: 2, basePriceTl: 70 },
  { id: 'ref_16_vai_lua_quy', codexId: 'vg_ref_16_vai_lua_quy', name: 'Vải Lụa Quý', sub: 'Xa Xỉ', tier: 2, basePriceTl: 76 },
  { id: 'ref_17_thep_tinh_luyen', codexId: 'vg_ref_17_thep_tinh_luyen', name: 'Thép Tinh Luyện', sub: 'Kim Loại', tier: 2, basePriceTl: 62 },
  { id: 'ref_18_vu_khi_thep', codexId: 'vg_ref_18_vu_khi_thep', name: 'Vũ Khí Thép', sub: 'Vũ Khí', tier: 2, basePriceTl: 88 },
  { id: 'ref_19_vat_lieu_tuong', codexId: 'vg_ref_19_vat_lieu_tuong', name: 'Vật Liệu Tường Thành', sub: 'Xây Dựng', tier: 1, basePriceTl: 42 },
  { id: 'ref_20_da_khac_an', codexId: 'vg_ref_20_da_khac_an', name: 'Đá Khắc Ấn Thành', sub: 'Xây Dựng', tier: 2, basePriceTl: 64 },
  { id: 'ref_21_go_dong_xe', codexId: 'vg_ref_21_go_dong_xe', name: 'Gỗ Đóng Xe & Thuyền', sub: 'Hậu Cần', tier: 1, basePriceTl: 44 },
  { id: 'ref_22_banh_xe_gia_co', codexId: 'vg_ref_22_banh_xe_gia_co', name: 'Bánh Xe Gia Cố', sub: 'Hậu Cần', tier: 2, basePriceTl: 58 },
  { id: 'ref_23_than_tinh_luyen', codexId: 'vg_ref_23_than_tinh_luyen', name: 'Than Tinh Luyện', sub: 'Nhiên Liệu', tier: 2, basePriceTl: 54 },
  { id: 'ref_24_thuoc_no_cong_thanh', codexId: 'vg_ref_24_thuoc_no', name: 'Thuốc Nổ Công Thành', sub: 'Vũ Khí', tier: 2, basePriceTl: 92 },
  { id: 'ref_25_muoi_bao_quan', codexId: 'vg_ref_25_muoi_bao_quan', name: 'Muối Bảo Quản Tinh', sub: 'Hậu Cần', tier: 1, basePriceTl: 46 },
  { id: 'ref_26_nuoc_sach_dong_binh', codexId: 'vg_ref_26_nuoc_sach_binh', name: 'Nước Sạch Đóng Bình', sub: 'Hậu Cần', tier: 1, basePriceTl: 50 },
  { id: 'ref_27_thach_tinh_luyen', codexId: 'vg_ref_27_thach_tinh_luyen', name: 'Thạch Tinh Luyện', sub: 'Linh Thạch', tier: 3, basePriceTl: 115 },
  { id: 'ref_28_linh_an_bang', codexId: 'vg_ref_28_linh_an_bang', name: 'Linh Ấn Băng Bảo Quản', sub: 'Băng Tinh', tier: 3, basePriceTl: 125 },
  { id: 'ref_29_ngoc_bang_mai_giac', codexId: 'vg_ref_29_ngoc_bang', name: 'Ngọc Băng Mài Giác', sub: 'Băng Tinh', tier: 3, basePriceTl: 135 },
  { id: 'ref_30_vu_khi_hoa_tinh', codexId: 'vg_ref_30_vu_khi_hoa_tinh', name: 'Vũ Khí Hỏa Tinh', sub: 'Hỏa Tinh', tier: 3, basePriceTl: 140 },
  { id: 'ref_31_dan_linh_phao', codexId: 'vg_ref_31_dan_linh_phao', name: 'Đạn Linh Pháo', sub: 'Hỏa Tinh', tier: 3, basePriceTl: 130 },
  { id: 'ref_32_loi_ngoc_mai_giac', codexId: 'vg_ref_32_loi_ngoc', name: 'Lôi Ngọc Mài Giác', sub: 'Lôi Phách', tier: 3, basePriceTl: 145 },
  { id: 'ref_33_loi_toc_loi', codexId: 'vg_ref_33_loi_toc_loi', name: 'Lõi Tốc Lôi', sub: 'Lôi Phách', tier: 3, basePriceTl: 150 },
  { id: 'ref_34_trang_suc_vang_ngoc', codexId: 'vg_ref_34_trang_suc_vang', name: 'Trang Sức Vàng Ngọc', sub: 'Xa Xỉ', tier: 3, basePriceTl: 165 },
  { id: 'ref_35_thuong_bai_hoang_kim', codexId: 'vg_ref_35_thuong_bai_vang', name: 'Thương Bài Hoàng Kim', sub: 'Xa Xỉ', tier: 3, basePriceTl: 170 },
  { id: 'ref_36_vu_khi_quang_minh', codexId: 'vg_ref_36_vu_khi_quang', name: 'Vũ Khí Quang Minh', sub: 'Quang / Huyết', tier: 4, basePriceTl: 210 },
  { id: 'ref_37_phu_ho_menh_dem', codexId: 'vg_ref_37_phu_ho_menh', name: 'Phù Hộ Mệnh Đêm', sub: 'Quang / Huyết', tier: 4, basePriceTl: 195 },
  { id: 'ref_38_huyet_chau_tinh_che', codexId: 'vg_ref_38_huyet_chau', name: 'Huyết Châu Tinh Chế', sub: 'Quang / Huyết', tier: 4, basePriceTl: 215 },
  { id: 'ref_39_am_an_mai_phuc', codexId: 'vg_ref_39_am_an_mai_phuc', name: 'Ám Ấn Mai Phục', sub: 'Quang / Huyết', tier: 4, basePriceTl: 205 },
  { id: 'ref_40_loi_sach_ky_nang', codexId: 'vg_ref_40_sach_ky_nang', name: 'Lõi Sách Kỹ Năng', sub: 'Hư Không / Hồng Mông', tier: 4, basePriceTl: 260 },
  { id: 'ref_41_tinh_the_hu_khong', codexId: 'vg_ref_41_tinh_the_hukhong', name: 'Tinh Thể Hư Không', sub: 'Hư Không / Hồng Mông', tier: 4, basePriceTl: 270 },
  { id: 'ref_42_vu_khi_nguyen_to', codexId: 'vg_ref_42_vu_khi_nguyento', name: 'Vũ Khí Nguyên Tố', sub: 'Hư Không / Hồng Mông', tier: 4, basePriceTl: 290 },
  { id: 'ref_43_hong_mong_linh_loi', codexId: 'vg_ref_43_hong_mong_loi', name: 'Hồng Mông Linh Lõi', sub: 'Hư Không / Hồng Mông', tier: 4, basePriceTl: 340 },
  { id: 'ref_44_dong_tien_tri_linh', codexId: 'vg_ref_44_tri_linh', name: 'Đồng Tiền Tri Linh (TL)', sub: 'Tiền Tệ Web', tier: 3, basePriceTl: 100 },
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
  let selectedBiomeId = 16; // Bạch Kim Khoáng Mạch (1.7x Lương Khô)
  let selectedItemId = 'ref_01_luong_kho';
  let sellQty = 20;
  let minMult = 1.4;
  let maxMult = 1.8;
  let testOfferMult = 1.55;
  let mercCount = 10;
  let notice = null;
  let destroyed = false;

  function render() {
    if (destroyed) return;
    const stage = Math.max(1, Math.min(4, Math.floor(Number(state.currentStage || 1))));
    const alliances = state.alliances || {};
    const favorabilityMap = state.cityFavorability || {};
    const isAllied = Boolean(alliances[String(selectedBiomeId)]);
    const favorability = Number(favorabilityMap[String(selectedBiomeId)] ?? (selectedBiomeId === 1 ? 25 : 15));
    const commerceLevel = Number(state.commerceLevel ?? 2);

    const quote = computeTradeQuote({
      biomeId: selectedBiomeId,
      refinedItemId: selectedItemId,
      qty: sellQty,
      commerceLevel,
      isAllied,
    });

    const citySelect = el(
      'select',
      {
        className: 'panel-select',
        id: 'tradeCitySelect',
        ariaLabel: 'Chọn Thành Thương vùng',
        onChange: (ev) => {
          selectedBiomeId = Math.max(0, Math.min(20, Math.floor(Number(ev.target.value) || 0)));
          render();
        },
      },
      ...BIOMES_DATA.map((b) => el('option', {
        value: String(b.id),
        selected: b.id === selectedBiomeId ? 'selected' : null,
        text: `${b.id === 0 ? 'Đế Đô' : `Vùng ${b.id}`}: ${b.city} (${b.faction})`,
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
      ...REFINED_GOODS_CATALOG.map((g) => el('option', {
        value: g.id,
        selected: g.id === selectedItemId ? 'selected' : null,
        text: `${g.name} (Gốc ${g.basePriceTl} TL • Cấp ${g.tier})`,
      })),
    );
    itemSelect.value = selectedItemId;

    const qtyInput = el('input', {
      type: 'number',
      id: 'tradeQtyInput',
      className: 'panel-input tnum',
      min: '1',
      max: '500',
      value: String(sellQty),
      onChange: (ev) => {
        sellQty = Math.max(1, Math.min(500, Math.floor(Number(ev.target.value) || 1)));
        render();
      },
    });

    const selectedGood = GOOD_MAP[selectedItemId] || REFINED_GOODS_CATALOG[0];
    const cityCodexId = selectedBiomeId === 0 ? 'vg_capital_thien_do' : 'vg_bld_thanh_thuong';

    const tradeCard = makePanelCard(
      {
        eyebrow: '44 ĐẶC SẢN • THU MUA 1.4×–1.7×',
        title: 'Thương Hội 20 Thành Thương & Đế Đô',
        iconNode: makeSpriteThumb(cityCodexId, quote.cityName, { size: 36 }),
        badgeText: quote.isHighDemand ? `Giá Cao ${quote.multiplier}×` : `Cơ Bản ${quote.multiplier}×`,
        badgeTone: quote.isHighDemand ? 'jade' : 'neutral',
      },
      el('div', { className: 'field-group' },
        el('label', { className: 'field-label', for: 'tradeCitySelect', text: 'Thành Thương Đích' }),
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
            el('strong', { text: selectedGood.name }),
            el('span', { className: 'unit-row-meta tnum', text: `${selectedGood.sub} • Cấp ${selectedGood.tier} • Gốc ${selectedGood.basePriceTl} TL` }),
          ),
        ),
      ),
      el('div', { className: 'field-group' },
        el('label', { className: 'field-label', for: 'tradeQtyInput', text: 'Số Lượng Giao Dịch' }),
        qtyInput,
      ),
      el('div', { className: 'dual-metric-grid tnum' },
        makeMetricTile('Đơn Giá Thực Nhận', `${formatViNumber(quote.unitPriceTl)} TL`),
        makeMetricTile('Tổng Tri Linh Sạch', `+${formatViNumber(quote.totalPureTl)} TL`, 'jade'),
      ),
      el('div', { className: 'panel-btn-row' },
        el('button', {
          type: 'button',
          className: 'panel-btn panel-btn--gold',
          dataset: { action: 'trade-sell' },
          text: `Bán Tại ${quote.cityName} (+${formatViNumber(quote.totalPureTl)} TL)`,
          onClick: async () => {
            if (typeof ctx.onAction === 'function') {
              const res = await ctx.onAction('trade_sell', {
                biomeId: selectedBiomeId,
                refinedItemId: selectedItemId,
                qty: sellQty,
                totalPureTl: quote.totalPureTl,
              });
              if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
              render();
            }
          },
        }),
      ),
    );

    const bandResult = evaluateAutoTradeBand({ minMult, maxMult, offerMult: testOfferMult });
    const autoCard = makePanelCard(
      {
        eyebrow: 'STAGE 2+ • TỰ ĐỘNG KHỚP LỆNH',
        title: 'Biên Độ Auto-Trade & Hạn 4 Giờ',
        badgeText: bandResult.decision === 'AUTO_ACCEPT' ? 'Tự Khớp' : bandResult.decision === 'AUTO_REJECT' ? 'Từ Chối' : 'Lỗi Dải',
        badgeTone: bandResult.accepted ? 'jade' : 'cinnabar',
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
            onChange: (ev) => {
              minMult = Number(ev.target.value);
              render();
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
            onChange: (ev) => {
              maxMult = Number(ev.target.value);
              render();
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
          onChange: (ev) => {
            testOfferMult = Number(ev.target.value);
            render();
          },
        }),
      ),
      makeNoticeBanner(bandResult.reason, bandResult.accepted ? 'jade' : 'danger'),
      makeNoticeBanner('Thương Lượng Thủ Công: Phải phản hồi trong 04:00:00 trước khi thương nhân bỏ đi (-5 Uy Tín, -10 Thiện Cảm).', 'gold'),
      el('div', { className: 'panel-btn-row' },
        el('button', {
          type: 'button',
          className: 'panel-btn panel-btn--gold',
          disabled: stage < 2 || bandResult.decision === 'INVALID_BAND',
          dataset: { action: 'trade-auto-rule' },
          text: stage < 2 ? 'Mở Ở Stage 2 (Ngày 5+)' : 'Lưu Quy Tắc Auto-Trade',
          onClick: async () => {
            if (stage < 2 || bandResult.decision === 'INVALID_BAND') return;
            if (typeof ctx.onAction === 'function') {
              const res = await ctx.onAction('trade_auto_rule', { biomeId: selectedBiomeId, minMult, maxMult });
              if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
              render();
            }
          },
        }),
      ),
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
        ? makeNoticeBanner('Ký Đồng Minh & Hợp Đồng Dài Hạn mở khóa tại Stage 2 (Ngày 5+). Cần ≥ 20 Thiện Cảm.', 'gold')
        : (!isAllied && favorability < 20)
          ? makeNoticeBanner(`Thiện cảm hiện tại ${favorability}/20. Cần giao thương thêm hoặc trả phí để đạt ≥ 20.`, 'gold')
          : null,
      el('div', { className: 'dual-metric-grid tnum' },
        makeMetricTile('Lính Đánh Thuê Vùng', `${merc.unitLabel} (${merc.tier})`),
        makeMetricTile(`Chi Phí Thuê ${mercCount} Lính`, `${formatViNumber(mercCostTl)} TL`, 'gold'),
      ),
      el('div', { className: 'panel-btn-row' },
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
    nodes.push(tradeCard, autoCard, diplomacyCard);
    containerEl.replaceChildren(el('div', { className: 'panel-stack' }, ...nodes));
  }

  render();

  return {
    selectBiome(biomeId) {
      const nextId = Math.max(0, Math.min(20, Math.floor(Number(biomeId) || 0)));
      selectedBiomeId = nextId;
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
