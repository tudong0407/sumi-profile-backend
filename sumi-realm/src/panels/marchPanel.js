/**
 * sumi-realm/src/panels/marchPanel.js
 * Troop composer (<= 100/hex locked stacks), Lv.10 Elite Training (Army & Pet Speed 2.05->1.845),
 * 3-compartment cargo & Xe Thồ / Linh Chu logistics, Rừng Elf/Cáo drift & Stage lock warnings,
 * and 5 Independent Pets Squadron routed strictly through the 2-step Pet Permadeath modal.
 */

import { BIOMES_DATA, hexDistance } from '../mapEngine.js';
import {
  el,
  formatViNumber,
  makeMetricTile,
  makeNoticeBanner,
  makePanelCard,
  makeSpriteThumb,
  setChildren,
  setStatusBadge,
} from './panelDom.js';

function isFiniteNumericInput(v) {
  if (v === null || v === undefined || typeof v === 'boolean') return false;
  if (typeof v === 'string' && v.trim() === '') return false;
  return Number.isFinite(Number(v));
}

export const MAX_UNITS_PER_HEX = 100;
export const MAX_ELITE_TRAIN_LV = 10;
export const MAX_WAGONS = 3;

export const UNITS_DATA = Object.freeze([
  { id: 'infantry', codexId: 'vg_unit_bo_binh', name: 'Bộ Binh Trường Thương', role: 'combat', basePaceMin: 3.0, atk: 100, def: 100, hp: 100, carry: 25, foodPerHour: 2, costTl: 45, unlockStage: 1 },
  { id: 'cavalry', codexId: 'vg_unit_ky_binh', name: 'Kỵ Binh Xung Kích', role: 'combat', basePaceMin: 2.0, atk: 130, def: 85, hp: 110, carry: 30, foodPerHour: 4, costTl: 75, unlockStage: 1 },
  { id: 'archer', codexId: 'vg_unit_xa_binh', name: 'Xạ Binh Liên Nỏ', role: 'combat', basePaceMin: 3.0, atk: 125, def: 65, hp: 85, carry: 18, foodPerHour: 2, costTl: 55, unlockStage: 1 },
  { id: 'shield', codexId: 'vg_unit_thuan_binh', name: 'Trọng Giáp Thuẫn Binh', role: 'combat', basePaceMin: 5.0, atk: 70, def: 165, hp: 150, carry: 20, foodPerHour: 3, costTl: 65, unlockStage: 1 },
  { id: 'mage', codexId: 'vg_unit_phap_su', name: 'Linh Trận Pháp Sư', role: 'combat', basePaceMin: 5.0, atk: 150, def: 60, hp: 80, carry: 15, foodPerHour: 3, costTl: 90, unlockStage: 2 },
  { id: 'beast_tamer', codexId: 'vg_unit_thuan_thu', name: 'Ngự Thú Thuần Thú Sư', role: 'combat', basePaceMin: 5.0, atk: 115, def: 95, hp: 105, carry: 22, foodPerHour: 3, costTl: 85, unlockStage: 2 },
  { id: 'scout', codexId: 'vg_unit_trinh_sat', name: 'Trinh Sát & Ám Sát', role: 'combat', basePaceMin: 2.5, atk: 90, def: 60, hp: 75, carry: 15, foodPerHour: 1, costTl: 50, unlockStage: 1 },
  { id: 'siege', codexId: 'vg_unit_cong_thanh', name: 'Linh Pháo & Công Thành', role: 'combat', basePaceMin: 5.0, atk: 185, def: 55, hp: 120, carry: 40, foodPerHour: 4, costTl: 130, unlockStage: 3 },
  { id: 'worker', codexId: 'vg_unit_dan_cong', name: 'Dân Công Khai Khoáng', role: 'logistics', basePaceMin: 5.0, atk: 0, def: 0, hp: 65, carry: 60, foodPerHour: 2.5, waterPerHour: 2.5, costTl: 30, unlockStage: 1 },
].map((u) => Object.freeze(u)));

const UNIT_MAP = Object.freeze(Object.fromEntries(UNITS_DATA.map((u) => [u.id, u])));

function clampInt(val, min, max) {
  const num = Number(val);
  if (!Number.isFinite(num)) return min;
  return Math.max(min, Math.min(max, Math.floor(num)));
}

/**
 * Computes march speed, locked 100/hex stack count, Lv.10 elite training bonus,
 * 3-compartment cargo caps, Linh Chu river speed, and tactical warnings.
 */
export function computeMarchPreview({
  origin,
  target,
  distanceHexes,
  units = {},
  eliteTrainLv = 0,
  petTrainLv = 0,
  wagonsCount = 0,
  isRiverBoat = false,
  foodTons = 0,
  waterTons = 0,
  tradeTons = 0,
  biomeId = 1,
  season = 'spring',
  timeOfDay = 'day',
  currentStage = 1,
} = {}) {
  const stage = clampInt(currentStage, 1, 4);
  const clampedEliteLv = clampInt(eliteTrainLv, 0, MAX_ELITE_TRAIN_LV);
  const clampedPetLv = clampInt(petTrainLv, 0, MAX_ELITE_TRAIN_LV);
  const petAutoRetreatPaceMin = Number((2.05 * (1 - 0.01 * clampedPetLv)).toFixed(4));

  const boat = Boolean(isRiverBoat);
  const effectiveWagons = boat ? 0 : clampInt(wagonsCount, 0, MAX_WAGONS);
  const wagonSpeedPenaltyPct = boat ? 0 : effectiveWagons * 3;
  const speedMultiplier = boat ? 2.0 : Number((1 - wagonSpeedPenaltyPct / 100).toFixed(4));

  let totalUnits = 0;
  let slowestBasePace = 0;
  const lockedUnitsSelected = [];

  for (const unitMeta of UNITS_DATA) {
    const count = Math.max(0, Math.floor(Number(units?.[unitMeta.id] || 0) || 0));
    if (count <= 0) continue;
    totalUnits += count;
    if (unitMeta.basePaceMin > slowestBasePace) {
      slowestBasePace = unitMeta.basePaceMin;
    }
    if (stage < unitMeta.unlockStage) {
      lockedUnitsSelected.push(`${unitMeta.name} (Stage ${unitMeta.unlockStage})`);
    }
  }

  if (slowestBasePace <= 0) slowestBasePace = 3.0;
  const requiredHexStacks = totalUnits > 0 ? Math.ceil(totalUnits / MAX_UNITS_PER_HEX) : 0;

  const foodCap = totalUnits;
  const waterCap = Number((totalUnits * 0.1).toFixed(2));
  const tradeCap = boat
    ? totalUnits * 5
    : totalUnits + effectiveWagons * 100;

  const safeFoodTons = Math.max(0, Number(foodTons || 0) || 0);
  const safeWaterTons = Math.max(0, Number(waterTons || 0) || 0);
  const safeTradeTons = Math.max(0, Number(tradeTons || 0) || 0);

  const foodOver = safeFoodTons > foodCap;
  const waterOver = safeWaterTons > waterCap;
  const tradeOver = safeTradeTons > tradeCap;
  const anyOverCapacity = foodOver || waterOver || tradeOver;

  let dist = isFiniteNumericInput(distanceHexes) ? Math.max(0, Number(distanceHexes)) : null;
  if (dist === null) {
    if (
      origin &&
      target &&
      isFiniteNumericInput(origin.q) &&
      isFiniteNumericInput(origin.r) &&
      isFiniteNumericInput(target.q) &&
      isFiniteNumericInput(target.r)
    ) {
      dist = hexDistance(Number(origin.q), Number(origin.r), Number(target.q), Number(target.r));
    } else {
      dist = 0;
    }
  }

  const trainedBasePace = slowestBasePace * (1 - 0.01 * clampedEliteLv);
  const effectivePaceMinPerHex = Number((trainedBasePace / Math.max(0.1, speedMultiplier)).toFixed(4));
  const etaMinutes = Number((dist * effectivePaceMinPerHex).toFixed(2));

  const scoutCount = Math.max(0, Math.floor(Number(units?.scout || 0) || 0));
  const mageCount = Math.max(0, Math.floor(Number(units?.mage || 0) || 0));
  const bId = clampInt(biomeId, 0, 20);

  const warnings = [];
  let hasForestDriftWarning = false;
  if (bId === 5 && scoutCount <= 0) {
    hasForestDriftWarning = true;
    warnings.push({
      code: 'FOREST_DRIFT_ELF',
      tone: 'gold',
      message: 'Rừng Elf (Vĩnh Diệp): 30% lạc ±60° khi hành quân ngoài Quan Đạo nếu thiếu Trinh Sát.',
    });
  } else if (bId === 6 && scoutCount <= 0 && mageCount <= 0) {
    hasForestDriftWarning = true;
    warnings.push({
      code: 'FOREST_DRIFT_FOX',
      tone: 'gold',
      message: 'Rừng Cáo (Thanh Khâu): sương ảo gây lạc đường ±60° khi thiếu Trinh Sát hoặc Pháp Sư.',
    });
  }

  let hasStageLockWarning = false;
  if (lockedUnitsSelected.length > 0) {
    hasStageLockWarning = true;
    warnings.push({
      code: 'UNIT_STAGE_LOCKED',
      tone: 'danger',
      message: `Chưa mở khóa: ${lockedUnitsSelected.join(', ')}.`,
    });
  }
  if ((clampedEliteLv > 0 || clampedPetLv > 0) && stage < 3) {
    hasStageLockWarning = true;
    warnings.push({
      code: 'ELITE_TRAINING_STAGE_LOCKED',
      tone: 'danger',
      message: 'Huấn Luyện Tinh Nhuệ Quân & Linh Thú Lv.1–10 mở khóa ở Stage 3 (Ngày 9+).',
    });
  }

  const hasNightFatigueWarning = timeOfDay === 'night' && bId !== 15;
  if (hasNightFatigueWarning) {
    warnings.push({
      code: 'NIGHT_MARCH_FATIGUE',
      tone: 'gold',
      message: 'Ban Đêm (18h–06h): tầm nhìn -35%, mệt mỏi +20% nếu không hạ doanh trại.',
    });
  }

  if (season === 'winter' && (bId === 3 || bId === 14)) {
    warnings.push({
      code: 'WINTER_FROST_NOTE',
      tone: 'azure',
      message: 'Mùa Đông: Sông hồ đóng băng có thể vượt bộ (+25% tiêu hao lương giữ ấm).',
    });
  }

  if (anyOverCapacity) {
    warnings.push({
      code: 'CARGO_OVERLOAD',
      tone: 'danger',
      message: 'Vượt tải trọng khoang hậu cần (3 khoang Lương / Nước / Hàng tách biệt).',
    });
  }

  return {
    totalUnits,
    requiredHexStacks,
    distanceHexes: dist,
    eliteTrainLv: clampedEliteLv,
    petTrainLv: clampedPetLv,
    petAutoRetreatPaceMin,
    wagonsCount: effectiveWagons,
    wagonSpeedPenaltyPct,
    isRiverBoat: boat,
    speedMultiplier,
    slowestBasePace,
    effectivePaceMinPerHex,
    etaMinutes,
    foodCap,
    waterCap,
    tradeCap,
    foodTons: safeFoodTons,
    waterTons: safeWaterTons,
    tradeTons: safeTradeTons,
    foodOver,
    waterOver,
    tradeOver,
    anyOverCapacity,
    hasForestDriftWarning,
    hasStageLockWarning,
    hasNightFatigueWarning,
    petSquadronUnlocked: stage >= 3,
    warnings,
  };
}

function formatEtaLabel(minutes) {
  if (minutes <= 0.1) return '0 phút';
  if (minutes < 60) return `${Math.round(minutes)} phút`;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return `${h}g ${String(m).padStart(2, '0')}p`;
}

/**
 * Mounts the March Composer, 3-Compartment Logistics & 5-Pet Squadron panel inside `#panelSlotMarch`.
 */
export function mountMarchPanel(containerEl, ctx = {}) {
  if (!containerEl) return { update() {}, destroy() {} };

  let state = ctx.state || {};
  let destroyed = false;
  const draftUnits = {
    infantry: 60,
    cavalry: 40,
    archer: 0,
    shield: 0,
    mage: 0,
    beast_tamer: 0,
    scout: 10,
    siege: 0,
    worker: 0,
  };
  let eliteTrainLv = 0;
  let petTrainLv = 0;
  let wagonsCount = 1;
  let isRiverBoat = false;
  let foodTons = 80;
  let waterTons = 8;
  let tradeTons = 120;
  let notice = null;

  function render() {
    if (destroyed) return;
    const stage = clampInt(state.currentStage || 1, 1, 4);
    const origin = state.citadel
      ? { q: state.citadel.center_q, r: state.citadel.center_r }
      : { q: 296, r: 558 };
    const target = state.selectedHex || { q: 308, r: 459 };
    const targetBiomeId = Number(state.selectedTile?.biomeId ?? 1);
    const targetBiome = BIOMES_DATA[targetBiomeId] || BIOMES_DATA[1];

    const preview = computeMarchPreview({
      origin,
      target,
      units: draftUnits,
      eliteTrainLv,
      petTrainLv,
      wagonsCount,
      isRiverBoat,
      foodTons,
      waterTons,
      tradeTons,
      biomeId: targetBiomeId,
      season: state.season || 'spring',
      timeOfDay: state.timeOfDay || 'day',
      currentStage: stage,
    });

    const troopRows = UNITS_DATA.map((u) => {
      const unlocked = stage >= u.unlockStage;
      const val = draftUnits[u.id] || 0;
      const numInput = el('input', {
        type: 'number',
        className: 'panel-input panel-input--compact tnum',
        min: '0',
        max: '800',
        step: '10',
        value: String(val),
        disabled: !unlocked,
        ariaLabel: `Số lượng ${u.name}`,
        onChange: (ev) => {
          draftUnits[u.id] = clampInt(ev.target.value, 0, 800);
          render();
        },
      });
      return el(
        'div',
        { className: `unit-row${!unlocked ? ' is-locked' : ''}` },
        makeSpriteThumb(u.codexId, u.name, { size: 26 }),
        el(
          'div',
          { className: 'unit-row-info' },
          el('strong', { text: u.name }),
          el('span', {
            className: 'unit-row-meta tnum',
            text: `${String(u.basePaceMin).replace('.', ',')}p/ô • ATK ${u.atk} / DEF ${u.def}${unlocked ? '' : ` • Mở Stage ${u.unlockStage}`}`,
          }),
        ),
        numInput,
      );
    });

    const armyTrainReadout = el('strong', { text: `+${preview.eliteTrainLv}% ATK/DEF • -${preview.eliteTrainLv}% Thời Gian` });
    const armyTrainLabel = el('span', { text: `Huấn Luyện Tinh Nhuệ Quân: Lv.${preview.eliteTrainLv}/10` });
    const petTrainLabel = el('span', { text: `Tốc Độ Linh Thú: Lv.${preview.petTrainLv}/10` });
    const petTrainReadout = el('strong', { text: `Auto-Retreat ${String(preview.petAutoRetreatPaceMin).replace('.', ',')}p/ô` });
    const wagonLabel = el('span', { text: `Xe Thồ Hậu Cần: ${preview.wagonsCount} / ${MAX_WAGONS}` });
    const wagonReadout = el('strong', { text: `+${preview.wagonsCount * 100}t Hàng • -${preview.wagonSpeedPenaltyPct}% Tốc` });

    const liveLogisticsBox = el('div', { className: 'panel-stack-inner' });
    const logisticsBadge = el('span', {
      className: `status-tag ${preview.anyOverCapacity ? 'status-tag--cinnabar' : 'status-tag--azure'} tnum`,
      text: preview.anyOverCapacity ? `${preview.distanceHexes} Ô • Quá Tải` : `${preview.distanceHexes} Ô`,
    });
    let latestPreview = preview;
    let tradeSlider = null;

    function refreshLivePreview() {
      const next = computeMarchPreview({
        origin,
        target,
        units: draftUnits,
        eliteTrainLv,
        petTrainLv,
        wagonsCount,
        isRiverBoat,
        foodTons,
        waterTons,
        tradeTons,
        biomeId: targetBiomeId,
        season: state.season || 'spring',
        timeOfDay: state.timeOfDay || 'day',
        currentStage: stage,
      });
      latestPreview = next;

      armyTrainLabel.textContent = `Huấn Luyện Tinh Nhuệ Quân: Lv.${next.eliteTrainLv}/10`;
      armyTrainReadout.textContent = `+${next.eliteTrainLv}% ATK/DEF • -${next.eliteTrainLv}% Thời Gian`;
      petTrainLabel.textContent = `Tốc Độ Linh Thú: Lv.${next.petTrainLv}/10`;
      petTrainReadout.textContent = `Auto-Retreat ${String(next.petAutoRetreatPaceMin).replace('.', ',')}p/ô`;
      wagonLabel.textContent = `Xe Thồ Hậu Cần: ${next.wagonsCount} / ${MAX_WAGONS}`;
      wagonReadout.textContent = `+${next.wagonsCount * 100}t Hàng • -${next.wagonSpeedPenaltyPct}% Tốc`;

      foodCargoReadout.textContent = `${formatViNumber(foodTons)} / ${formatViNumber(next.foodCap, 1)} tấn`;
      foodCargoReadout.className = next.foodOver ? 'meta-v--danger' : '';
      waterCargoReadout.textContent = `${formatViNumber(waterTons)} / ${formatViNumber(next.waterCap, 1)} tấn`;
      waterCargoReadout.className = next.waterOver ? 'meta-v--danger' : '';
      tradeCargoReadout.textContent = `${formatViNumber(tradeTons)} / ${formatViNumber(next.tradeCap, 1)} tấn`;
      tradeCargoReadout.className = next.tradeOver ? 'meta-v--danger' : '';

      if (tradeSlider) {
        const nextTradeMax = String(Math.max(10, Math.ceil(next.tradeCap * 1.25)));
        tradeSlider.max = nextTradeMax;
        tradeSlider.setAttribute('max', nextTradeMax);
        tradeSlider.value = String(tradeTons);
        tradeSlider.setAttribute('value', String(tradeTons));
      }
      setStatusBadge(
        logisticsBadge,
        next.anyOverCapacity ? `${next.distanceHexes} Ô • Quá Tải` : `${next.distanceHexes} Ô`,
        next.anyOverCapacity ? 'cinnabar' : 'azure',
      );

      const etaStr = formatEtaLabel(next.etaMinutes);
      setChildren(
        liveLogisticsBox,
        el(
          'div',
          { className: 'dual-metric-grid tnum' },
          makeMetricTile('Tốc Độ & ETA', `${String(next.effectivePaceMinPerHex).replace('.', ',')}p/ô • ${etaStr}`),
          makeMetricTile('Xe Thồ / Thủy Vận', isRiverBoat ? 'Linh Chu (×2)' : `${next.wagonsCount}/3 (-${next.wagonSpeedPenaltyPct}%)`),
        ),
        ...next.warnings.map((w) => makeNoticeBanner(w.message, w.tone)),
        el(
          'div',
          { className: 'panel-btn-row' },
          el('button', {
            type: 'button',
            className: 'panel-btn panel-btn--gold',
            disabled: next.totalUnits <= 0 || next.anyOverCapacity || next.hasStageLockWarning,
            dataset: { action: 'march-dispatch' },
            text: `Xuất Quân (${next.totalUnits} Lính • ${etaStr})`,
            onClick: async () => {
              if (next.totalUnits <= 0 || next.anyOverCapacity || next.hasStageLockWarning) return;
              if (typeof ctx.onAction === 'function') {
                const res = await ctx.onAction('march_dispatch', {
                  origin,
                  target,
                  units: { ...draftUnits },
                  eliteTrainLv: next.eliteTrainLv,
                  wagonsCount: next.wagonsCount,
                  isRiverBoat: next.isRiverBoat,
                  cargo: { foodTons, waterTons, tradeTons },
                  etaMinutes: next.etaMinutes,
                });
                if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
                render();
              }
            },
          }),
        ),
      );
    }

    const armyTrainRange = el('input', {
      type: 'range',
      className: 'panel-range',
      min: '0',
      max: '10',
      step: '1',
      value: String(eliteTrainLv),
      ariaLabel: 'Huấn luyện tinh nhuệ quân đội Lv.0 đến 10',
      onInput: (ev) => {
        eliteTrainLv = clampInt(ev.target.value, 0, 10);
        refreshLivePreview();
      },
    });
    const petTrainRange = el('input', {
      type: 'range',
      className: 'panel-range',
      min: '0',
      max: '10',
      step: '1',
      value: String(petTrainLv),
      ariaLabel: 'Huấn luyện tốc độ Linh Thú Lv.0 đến 10',
      onInput: (ev) => {
        petTrainLv = clampInt(ev.target.value, 0, 10);
        refreshLivePreview();
      },
    });

    const composerCard = makePanelCard(
      {
        eyebrow: `XUẤT QUÂN TỪ (${origin.q}, ${origin.r}) → (${target.q}, ${target.r})`,
        title: `Đội Hình & Khóa Stack ${MAX_UNITS_PER_HEX}/Ô`,
        badgeText: `${preview.totalUnits} Quân (${preview.requiredHexStacks} Ô)`,
        badgeTone: preview.totalUnits > 0 ? 'gold' : 'neutral',
      },
      el('div', { className: 'unit-list' }, ...troopRows),
      el(
        'div',
        { className: 'slider-block' },
        el('div', { className: 'slider-head tnum' }, armyTrainLabel, armyTrainReadout),
        armyTrainRange,
      ),
      el(
        'div',
        { className: 'slider-block' },
        el('div', { className: 'slider-head tnum' }, petTrainLabel, petTrainReadout),
        petTrainRange,
      ),
    );

    const wagonSlider = el('input', {
      type: 'range',
      className: 'panel-range',
      min: '0',
      max: String(MAX_WAGONS),
      step: '1',
      value: String(wagonsCount),
      disabled: isRiverBoat,
      ariaLabel: 'Số lượng Xe Thồ 0 đến 3',
      onInput: (ev) => {
        wagonsCount = clampInt(ev.target.value, 0, MAX_WAGONS);
        refreshLivePreview();
      },
    });

    const boatToggle = el('button', {
      type: 'button',
      className: `toggle-row-btn${isRiverBoat ? ' is-active' : ''}`,
      ariaPressed: String(isRiverBoat),
      onClick: () => {
        isRiverBoat = !isRiverBoat;
        render();
      },
    },
    el(
      'span',
      { className: 'inline-thumb-label' },
      makeSpriteThumb('vg_unit_linh_chu', 'Linh Chu Đường Thủy', { size: 24 }),
      el('span', { text: 'Dùng Linh Chu Đường Thủy (×2 Tốc, ×5 Tải)' }),
    ),
    el('span', { className: `status-tag${isRiverBoat ? ' status-tag--jade' : ''}`, text: isRiverBoat ? 'BẬT' : 'TẮT' }));

    const foodCargoReadout = el('strong', {
      className: preview.foodOver ? 'meta-v--danger' : '',
      text: `${formatViNumber(foodTons)} / ${formatViNumber(preview.foodCap, 1)} tấn`,
    });
    const waterCargoReadout = el('strong', {
      className: preview.waterOver ? 'meta-v--danger' : '',
      text: `${formatViNumber(waterTons)} / ${formatViNumber(preview.waterCap, 1)} tấn`,
    });
    const tradeCargoReadout = el('strong', {
      className: preview.tradeOver ? 'meta-v--danger' : '',
      text: `${formatViNumber(tradeTons)} / ${formatViNumber(preview.tradeCap, 1)} tấn`,
    });

    const makeCargoSlider = (label, curVal, capVal, readoutNode, aria, onChange) => {
      const slider = el('input', {
        type: 'range',
        className: 'panel-range',
        min: '0',
        max: String(Math.max(10, Math.ceil(capVal * 1.25))),
        step: '1',
        value: String(curVal),
        ariaLabel: aria,
        onInput: (ev) => {
          onChange(Math.max(0, Number(ev.target.value) || 0));
          refreshLivePreview();
        },
      });
      const wrap = el(
        'div',
        { className: 'slider-block' },
        el('div', { className: 'slider-head tnum' }, el('span', { text: label }), readoutNode),
        slider,
      );
      return { wrap, slider };
    };

    const foodCargoCtrl = makeCargoSlider('Khoang 1: Lương Thực', foodTons, preview.foodCap, foodCargoReadout, 'Tải trọng Lương Thực', (v) => { foodTons = v; });
    const waterCargoCtrl = makeCargoSlider('Khoang 2: Nước Sạch', waterTons, preview.waterCap, waterCargoReadout, 'Tải trọng Nước Sạch', (v) => { waterTons = v; });
    const tradeCargoCtrl = makeCargoSlider('Khoang 3: Hàng Thương Mại', tradeTons, preview.tradeCap, tradeCargoReadout, 'Tải trọng Hàng Thương Mại', (v) => { tradeTons = v; });
    tradeSlider = tradeCargoCtrl.slider;

    refreshLivePreview();

    const logisticsCard = makePanelCard(
      {
        eyebrow: `ĐÍCH: ${targetBiome.name.toUpperCase()}`,
        title: 'Hậu Cần 3 Khoang & ETA',
        badgeNode: logisticsBadge,
      },
      boatToggle,
      !isRiverBoat
        ? el(
            'div',
            { className: 'slider-block' },
            el(
              'div',
              { className: 'slider-head tnum' },
              el(
                'span',
                { className: 'inline-thumb-label' },
                makeSpriteThumb('vg_unit_xe_tho', 'Xe Thồ Hậu Cần', { size: 22 }),
                wagonLabel,
              ),
              wagonReadout,
            ),
            wagonSlider,
          )
        : null,
      foodCargoCtrl.wrap,
      waterCargoCtrl.wrap,
      tradeCargoCtrl.wrap,
      liveLogisticsBox,
    );

    const pets = Array.isArray(state.pets) ? state.pets : [];
    const petRows = pets.map((pet) => {
      const isDeployed = pet.status === 'deployed';
      const isExplorerBusy = Boolean(pet.busyInExplorer);
      const isInjured = Boolean(pet.injured);
      const isUnavailable = isDeployed || isExplorerBusy || isInjured;
      const statusText = isDeployed
        ? 'XUẤT TRẬN'
        : isExplorerBusy
          ? 'Bận /explorer'
          : isInjured
            ? 'Đang Thương'
            : 'SINH TỬ';
      const statusToneClass = isDeployed
        ? 'status-tag--gold'
        : (isExplorerBusy || isInjured)
          ? 'status-tag--azure'
          : 'status-tag--cinnabar';
      const btnText = isDeployed
        ? 'Đang Ngoài Bản Đồ'
        : isExplorerBusy
          ? 'Đang Bận /explorer'
          : isInjured
            ? 'Đang Hồi Phục Thương Tích'
            : 'Điều Pet Ra Trận (Sinh Tử)';

      const deployBtn = el('button', {
        type: 'button',
        className: `panel-btn ${isUnavailable ? 'panel-btn--ghost' : 'panel-btn--danger'} panel-btn--sm`,
        disabled: !preview.petSquadronUnlocked || isUnavailable,
        dataset: { petId: String(pet.pet_id), action: 'deploy-pet' },
        text: btnText,
        onClick: () => {
          if (!preview.petSquadronUnlocked || isUnavailable) return;
          if (typeof ctx.openPetPermadeathModal === 'function') {
            ctx.openPetPermadeathModal(
              { ...pet, autoRetreatPaceMin: latestPreview.petAutoRetreatPaceMin },
              async (confirmedPayload) => {
                if (typeof ctx.onAction === 'function') {
                  const res = await ctx.onAction('pet_deploy', {
                    petId: pet.pet_id,
                    target,
                    confirmedPhrase: confirmedPayload?.phrase,
                  });
                  if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
                  render();
                }
              },
            );
          }
        },
      });

      return el(
        'div',
        { className: 'pet-card' },
        el(
          'div',
          { className: 'pet-card-head' },
          el('div', null,
            el('strong', { text: pet.name }),
            el('span', { className: 'pet-card-sub tnum', text: `${pet.tier} • Sức chứa ${pet.commanderCap || 600} Quân • Ví Bé ${formatViNumber(pet.wallet_lt || 0)} LT` }),
          ),
          el('span', {
            className: `status-tag ${statusToneClass}`,
            text: statusText,
          }),
        ),
        deployBtn,
      );
    });

    const petsCard = makePanelCard(
      {
        eyebrow: '5 THẦN THÚ ĐỘC LẬP • STAGE 3+',
        title: 'Đội Hình Linh Thú Xuất Trận',
        badgeText: `${pets.length} / 5 Pet`,
        badgeTone: preview.petSquadronUnlocked ? 'cinnabar' : 'neutral',
      },
      !preview.petSquadronUnlocked
        ? makeNoticeBanner('Điều 5 Linh Thú độc lập mở khóa tại Stage 3 (Ngày 9+). Mọi xuất trận đều qua Khế Ước Sinh Tử 2 bước.', 'gold')
        : makeNoticeBanner('Cảnh báo: Pet tử trận ngoài Mê Cung Slime sẽ XÓA VĨNH VIỄN khỏi user_pets Discord (chỉ giữ Cứu Cực + Ví Bé).', 'danger'),
      el('div', { className: 'pet-list' }, ...petRows),
    );

    const nodes = [];
    if (notice) nodes.push(makeNoticeBanner(notice.message, notice.tone));
    nodes.push(composerCard, logisticsCard, petsCard);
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
