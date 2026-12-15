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

const RECRUIT_SEC_PER_UNIT = Object.freeze({
  worker: 15,
  infantry: 20,
  archer: 20,
  scout: 20,
  shield: 25,
  cavalry: 30,
  mage: 40,
  beast_tamer: 40,
  siege: 60,
  wagon: 180,
  boat: 360,
});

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

function formatSecShort(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return r > 0 ? `${m}p${String(r).padStart(2, '0')}` : `${m}p`;
}

function computeProgressPct(startIso, endIso) {
  const s = startIso ? Date.parse(startIso) : 0;
  const e = endIso ? Date.parse(endIso) : 0;
  if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) return 100;
  return Math.max(0, Math.min(100, Math.round(((Date.now() - s) / (e - s)) * 100)));
}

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
  let hasSyncedLiveDraft = false;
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

  function syncDraftToLiveStock() {
    if (!state.authenticated || !state.hasServerInventory || hasSyncedLiveDraft) return;
    hasSyncedLiveDraft = true;
    const owned = state.armyUnits || {};
    for (const u of UNITS_DATA) {
      draftUnits[u.id] = 0;
    }
    const ownedInf = Math.max(0, Math.floor(Number(owned.infantry || 0)));
    const ownedCav = Math.max(0, Math.floor(Number(owned.cavalry || 0)));
    const ownedArch = Math.max(0, Math.floor(Number(owned.archer || 0)));
    const ownedScout = Math.max(0, Math.floor(Number(owned.scout || 0)));
    const ownedWorker = Math.max(0, Math.floor(Number(owned.worker || 0)));
    if (ownedInf > 0) draftUnits.infantry = Math.min(100, ownedInf);
    else if (ownedCav > 0) draftUnits.cavalry = Math.min(100, ownedCav);
    else if (ownedArch > 0) draftUnits.archer = Math.min(100, ownedArch);
    else if (ownedScout > 0) draftUnits.scout = Math.min(100, ownedScout);
    else if (ownedWorker > 0) draftUnits.worker = Math.min(100, ownedWorker);

    const totalSel = Object.values(draftUnits).reduce((s, n) => s + Number(n || 0), 0);
    const ownedWagons = Math.max(0, Math.floor(Number(state.warehouse?.wagons || 0)));
    const ownedFood = Math.max(0, Math.floor(Number(state.foodStock ?? state.citadel?.food_stock ?? 0)));
    const ownedWater = Math.max(0, Math.floor(Number(state.waterStock ?? state.citadel?.water_stock ?? 0)));
    const ownedRef = Math.max(0, Math.floor(Number(state.warehouse?.refinedTotal || 0)));
    wagonsCount = Math.min(MAX_WAGONS, ownedWagons);
    isRiverBoat = false;
    foodTons = Math.min(totalSel, ownedFood);
    waterTons = Math.min(Math.floor(totalSel * 0.1), ownedWater);
    tradeTons = Math.min(totalSel + wagonsCount * 100, ownedRef);
  }

  function render() {
    if (destroyed) return;
    syncDraftToLiveStock();
    const isLive = Boolean(state.authenticated && state.hasServerInventory);
    const ownedUnits = state.armyUnits || {};
    const ownedFood = Math.max(0, Math.floor(Number(state.foodStock ?? state.citadel?.food_stock ?? 250)));
    const ownedWater = Math.max(0, Math.floor(Number(state.waterStock ?? state.citadel?.water_stock ?? 250)));
    const ownedWagons = Math.max(0, Math.floor(Number(state.warehouse?.wagons ?? (isLive ? 0 : 2))));
    const ownedBoats = Math.max(0, Math.floor(Number(state.warehouse?.boats ?? (isLive ? 0 : 1))));
    const ownedCargoTotal = Math.max(
      0,
      Math.floor(Number(
        state.warehouse?.refinedTotal
        ?? Object.values(state.warehouse?.refined || {}).reduce((s, n) => s + Number(n || 0), 0)
        ?? (isLive ? 0 : 65),
      )),
    );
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
      const ownedQty = Math.max(0, Math.floor(Number(ownedUnits[u.id] ?? (isLive ? 0 : 80))));
      const freeQty = isLive && state.availableUnits && state.availableUnits[u.id] != null
        ? Math.max(0, Math.floor(Number(state.availableUnits[u.id])))
        : ownedQty;
      const inputMax = isLive ? Math.max(freeQty, val) : 800;
      const train10Label = formatSecShort((RECRUIT_SEC_PER_UNIT[u.id] || 20) * 10);
      const numInput = el('input', {
        type: 'number',
        className: 'panel-input panel-input--compact tnum',
        min: '0',
        max: String(Math.max(0, inputMax)),
        step: '5',
        value: String(val),
        disabled: !unlocked,
        ariaLabel: `Số lượng ${u.name}`,
        onChange: (ev) => {
          draftUnits[u.id] = clampInt(ev.target.value, 0, isLive ? Math.max(freeQty, 0) : 800);
          render();
        },
      });
      const recruitBtn = unlocked
        ? el('button', {
            type: 'button',
            className: 'mini-recruit-btn tnum',
            dataset: { action: 'army-recruit', unitType: u.id },
            title: `Chiêu mộ +10 ${u.name} (${formatViNumber(u.costTl * 10)} Tri Linh • Huấn luyện ${train10Label})`,
            text: `+10 (${formatViNumber(u.costTl * 10)} • ${train10Label})`,
            onClick: async () => {
              if (typeof ctx.onAction === 'function') {
                const res = await ctx.onAction('army_recruit', {
                  unitType: u.id,
                  qty: 10,
                  costTl: u.costTl,
                  label: u.name,
                });
                if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
                render();
              }
            },
          })
        : null;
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
            text: `${String(u.basePaceMin).replace('.', ',')}p/ô • ATK ${u.atk}/DEF ${u.def}${unlocked ? '' : ` • Stage ${u.unlockStage}`}`,
          }),
        ),
        el(
          'div',
          { className: 'unit-row-controls' },
          el('span', {
            className: `unit-owned-pill tnum${freeQty > 0 ? ' is-ready' : ' is-empty'}`,
            text: freeQty < ownedQty ? `Rảnh: ${freeQty}/${ownedQty}` : `Có: ${ownedQty}`,
          }),
          recruitBtn,
          numInput,
        ),
      );
    });

    const armyTrainReadout = el('strong', { text: `+${preview.eliteTrainLv}% ATK/DEF • -${preview.eliteTrainLv}% Thời Gian` });
    const armyTrainLabel = el('span', { text: `Huấn Luyện Tinh Nhuệ Quân: Lv.${preview.eliteTrainLv}/10` });
    const petTrainLabel = el('span', { text: `Tốc Độ Linh Thú: Lv.${preview.petTrainLv}/10` });
    const petTrainReadout = el('strong', { text: `Auto-Retreat ${String(preview.petAutoRetreatPaceMin).replace('.', ',')}p/ô` });
    const wagonLabel = el('span', { text: `Xe Thồ: ${preview.wagonsCount}/${MAX_WAGONS} (Có: ${ownedWagons})` });
    const wagonReadout = el('strong', { text: `+${preview.wagonsCount * 100}t Hàng • -${preview.wagonSpeedPenaltyPct}% Tốc` });

    const liveLogisticsBox = el('div', { className: 'panel-stack-inner' });
    const logisticsBadge = el('span', {
      className: `status-tag ${preview.anyOverCapacity ? 'status-tag--cinnabar' : 'status-tag--azure'} tnum`,
      text: preview.anyOverCapacity ? `${preview.distanceHexes} Ô • Quá Tải` : `${preview.distanceHexes} Ô`,
    });
    let latestPreview = preview;
    let tradeSlider = null;

    function computeLiveStockShortages(next) {
      if (!isLive) return [];
      const issues = [];
      for (const u of UNITS_DATA) {
        const want = Math.max(0, Math.floor(Number(draftUnits[u.id] || 0)));
        const have = Math.max(0, Math.floor(Number(ownedUnits[u.id] || 0)));
        if (want > have) {
          issues.push(`Thiếu ${want - have} ${u.name} (đang có ${have}) — bấm nút +10 để chiêu mộ.`);
        }
      }
      if (!next.isRiverBoat && next.wagonsCount > ownedWagons) {
        issues.push(`Chưa đủ Xe Thồ (chọn ${next.wagonsCount}, hiện có ${ownedWagons}) — bấm Đóng +1 Xe (180 TL).`);
      }
      if (next.isRiverBoat && ownedBoats <= 0) {
        issues.push('Chưa có Linh Chu trong bến (mở ở Stage 2 — 450 TL/thuyền).');
      }
      if (foodTons > ownedFood) {
        issues.push(`Lương Thực mang theo (${foodTons}t) vượt kho Thành (${ownedFood}t).`);
      }
      if (waterTons > ownedWater) {
        issues.push(`Nước Sạch mang theo (${waterTons}t) vượt kho Thành (${ownedWater}t).`);
      }
      if (tradeTons > ownedCargoTotal) {
        issues.push(`Hàng Thương Mại (${tradeTons}t) vượt đặc sản hiện có trong kho (${ownedCargoTotal}t).`);
      }
      return issues;
    }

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
      const stockIssues = computeLiveStockShortages(next);

      armyTrainLabel.textContent = `Huấn Luyện Tinh Nhuệ Quân: Lv.${next.eliteTrainLv}/10`;
      armyTrainReadout.textContent = `+${next.eliteTrainLv}% ATK/DEF • -${next.eliteTrainLv}% Thời Gian`;
      petTrainLabel.textContent = `Tốc Độ Linh Thú: Lv.${next.petTrainLv}/10`;
      petTrainReadout.textContent = `Auto-Retreat ${String(next.petAutoRetreatPaceMin).replace('.', ',')}p/ô`;
      wagonLabel.textContent = `Xe Thồ: ${next.wagonsCount}/${MAX_WAGONS} (Có: ${ownedWagons})`;
      wagonReadout.textContent = `+${next.wagonsCount * 100}t Hàng • -${next.wagonSpeedPenaltyPct}% Tốc`;

      foodCargoReadout.textContent = `${formatViNumber(foodTons)}/${formatViNumber(next.foodCap, 1)}t (Kho ${formatViNumber(ownedFood)}t)`;
      foodCargoReadout.className = (next.foodOver || (isLive && foodTons > ownedFood)) ? 'meta-v--danger' : '';
      waterCargoReadout.textContent = `${formatViNumber(waterTons)}/${formatViNumber(next.waterCap, 1)}t (Kho ${formatViNumber(ownedWater)}t)`;
      waterCargoReadout.className = (next.waterOver || (isLive && waterTons > ownedWater)) ? 'meta-v--danger' : '';
      tradeCargoReadout.textContent = `${formatViNumber(tradeTons)}/${formatViNumber(next.tradeCap, 1)}t (Kho ${formatViNumber(ownedCargoTotal)}t)`;
      tradeCargoReadout.className = (next.tradeOver || (isLive && tradeTons > ownedCargoTotal)) ? 'meta-v--danger' : '';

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
      const dispatchBlocked = next.totalUnits <= 0 || next.anyOverCapacity || next.hasStageLockWarning || stockIssues.length > 0;
      setChildren(
        liveLogisticsBox,
        el(
          'div',
          { className: 'dual-metric-grid tnum' },
          makeMetricTile('Tốc Độ & ETA', `${String(next.effectivePaceMinPerHex).replace('.', ',')}p/ô • ${etaStr}`),
          makeMetricTile('Xe Thồ / Thủy Vận', isRiverBoat ? `Linh Chu (Có ${ownedBoats})` : `${next.wagonsCount}/3 (Có ${ownedWagons})`),
        ),
        ...stockIssues.map((msg) => makeNoticeBanner(msg, 'danger')),
        ...next.warnings.map((w) => makeNoticeBanner(w.message, w.tone)),
        el(
          'div',
          { className: 'panel-btn-row' },
          el('button', {
            type: 'button',
            className: 'panel-btn panel-btn--gold',
            disabled: dispatchBlocked,
            dataset: { action: 'march-dispatch' },
            text: stockIssues.length > 0
              ? 'Thiếu Quân / Vật Tư Trong Kho'
              : `Xuất Quân (${next.totalUnits} Lính • ${etaStr})`,
            onClick: async () => {
              if (dispatchBlocked) return;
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
      el('span', { text: `Linh Chu Đường Thủy (×2 Tốc, ×5 Tải • Có ${ownedBoats}/3)` }),
    ),
    el('span', { className: `status-tag${isRiverBoat ? ' status-tag--jade' : ''}`, text: isRiverBoat ? 'BẬT' : 'TẮT' }));

    const craftLogisticsRow = el(
      'div',
      { className: 'panel-btn-row' },
      el('button', {
        type: 'button',
        className: 'panel-btn panel-btn--ghost panel-btn--sm',
        disabled: ownedWagons >= MAX_WAGONS,
        dataset: { action: 'craft-wagon' },
        text: ownedWagons >= MAX_WAGONS ? 'Xe Thồ Đầy (3/3)' : `Đóng +1 Xe Thồ (180 TL • ${ownedWagons}/3)`,
        onClick: async () => {
          if (ownedWagons >= MAX_WAGONS) return;
          if (typeof ctx.onAction === 'function') {
            const res = await ctx.onAction('army_recruit', { unitType: 'wagon', qty: 1, costTl: 180, label: 'Xe Thồ Hậu Cần' });
            if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
            render();
          }
        },
      }),
      el('button', {
        type: 'button',
        className: 'panel-btn panel-btn--ghost panel-btn--sm',
        disabled: stage < 2 || ownedBoats >= 3,
        dataset: { action: 'craft-boat' },
        text: stage < 2 ? 'Linh Chu (Mở Stage 2)' : (ownedBoats >= 3 ? 'Linh Chu Đầy (3/3)' : `Đóng +1 Linh Chu (450 TL • ${ownedBoats}/3)`),
        onClick: async () => {
          if (stage < 2 || ownedBoats >= 3) return;
          if (typeof ctx.onAction === 'function') {
            const res = await ctx.onAction('army_recruit', { unitType: 'boat', qty: 1, costTl: 450, label: 'Linh Chu Đường Thủy' });
            if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
            render();
          }
        },
      }),
    );

    const foodCargoReadout = el('strong', {
      className: (preview.foodOver || (isLive && foodTons > ownedFood)) ? 'meta-v--danger' : '',
      text: `${formatViNumber(foodTons)}/${formatViNumber(preview.foodCap, 1)}t (Kho ${formatViNumber(ownedFood)}t)`,
    });
    const waterCargoReadout = el('strong', {
      className: (preview.waterOver || (isLive && waterTons > ownedWater)) ? 'meta-v--danger' : '',
      text: `${formatViNumber(waterTons)}/${formatViNumber(preview.waterCap, 1)}t (Kho ${formatViNumber(ownedWater)}t)`,
    });
    const tradeCargoReadout = el('strong', {
      className: (preview.tradeOver || (isLive && tradeTons > ownedCargoTotal)) ? 'meta-v--danger' : '',
      text: `${formatViNumber(tradeTons)}/${formatViNumber(preview.tradeCap, 1)}t (Kho ${formatViNumber(ownedCargoTotal)}t)`,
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
      craftLogisticsRow,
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
        : makeNoticeBanner('Cảnh báo: Pet tử trận ngoài Cổ Tháp Mê Cung sẽ XÓA VĨNH VIỄN khỏi user_pets Discord (chỉ giữ Cứu Cực + Ví Bé).', 'danger'),
      el('div', { className: 'pet-list' }, ...petRows),
    );

    const activeMarches = Array.isArray(state.marches) ? state.marches : [];
    const activeMarchesCard = activeMarches.length > 0
      ? makePanelCard(
          {
            eyebrow: 'ĐANG HÀNH QUÂN THỜI GIAN THỰC',
            title: 'Đoàn Quân & Đoàn Thương',
            badgeText: `${activeMarches.length} Đoàn`,
            badgeTone: 'jade',
          },
          el(
            'div',
            { className: 'queue-list' },
            ...activeMarches.map((m) => {
              const isRet = m.status === 'returning';
              const mType = m.missionType || 'march';
              const tagLabel = isRet
                ? 'Đang Về Thành'
                : (mType === 'harvest' ? 'Khai Thác' : (mType === 'trade' ? 'Đoàn Thương' : 'Hành Quân'));
              const tagTone = isRet || mType === 'trade' ? 'gold' : 'jade';
              const fromTxt = m.from ? `(${m.from.q},${m.from.r})` : '?';
              const toTxt = m.to ? `(${m.to.q},${m.to.r})` : '?';
              const detailTxt = isRet && m.harvestedCargo?.qty
                ? `Chở +${m.harvestedCargo.qty} ${m.harvestedCargo.rawName || 'nguyên liệu'} về Thành`
                : (isRet && m.tradeReturn?.earnedPureTl != null
                  ? `Áp tải +${formatViNumber(m.tradeReturn.earnedPureTl)} TL từ ${m.tradeReturn.cityName}`
                  : (mType === 'trade' && m.tradeOrder
                    ? `Chở ${m.tradeOrder.qty} ${m.tradeOrder.itemName} → ${m.tradeOrder.cityName}`
                    : (mType === 'harvest' && m.harvestTarget
                      ? `${m.harvestTarget.workers} Dân Công → Mỏ ${m.harvestTarget.rawName}`
                      : `${m.totalUnits || 0} Quân • ${fromTxt} → ${toTxt}`)));
              const pct = computeProgressPct(m.startedAt, m.etaAt);
              return el(
                'div',
                { className: 'queue-row march-live-row' },
                el(
                  'div',
                  { className: 'queue-row-head' },
                  el('span', { className: `status-tag status-tag--${tagTone}`, text: tagLabel }),
                  el('strong', { className: 'queue-row-title', text: detailTxt }),
                  el('span', {
                    className: 'queue-countdown tnum',
                    dataset: { countdownUntil: m.etaAt || '' },
                    text: formatCountdownShort(m.etaAt),
                  }),
                ),
                el(
                  'div',
                  { className: 'queue-progress-track' },
                  el('div', {
                    className: `queue-progress-fill queue-progress-fill--${tagTone}`,
                    dataset: { progressStart: m.startedAt || '', progressEnd: m.etaAt || '' },
                    style: `width:${pct}%`,
                  }),
                ),
                el(
                  'div',
                  { className: 'queue-row-actions' },
                  el('button', {
                    type: 'button',
                    className: 'entity-mini-btn entity-mini-btn--gold',
                    dataset: { action: 'march-focus', marchId: String(m.march_id || '') },
                    text: 'Theo Dõi',
                    onClick: () => ctx.onAction?.('march_focus', { marchId: m.march_id }),
                  }),
                  !isRet && m.march_id
                    ? el('button', {
                        type: 'button',
                        className: 'entity-mini-btn',
                        dataset: { action: 'march-recall', marchId: String(m.march_id) },
                        text: 'Thu Hồi',
                        onClick: async () => {
                          const res = await ctx.onAction?.('march_recall', { marchId: m.march_id });
                          if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
                          render();
                        },
                      })
                    : null,
                ),
              );
            }),
          ),
        )
      : null;

    const recruitQueue = Array.isArray(state.recruitQueue) ? state.recruitQueue : [];
    const recruitQueueCard = recruitQueue.length > 0
      ? makePanelCard(
          {
            eyebrow: 'DOANH TRẠI & XƯỞNG ĐÓNG XE',
            title: 'Hàng Đợi Huấn Luyện',
            badgeText: `${recruitQueue.length}/5`,
            badgeTone: 'azure',
          },
          el(
            'div',
            { className: 'queue-list' },
            ...recruitQueue.map((job) => {
              const pct = computeProgressPct(job.startedAt, job.readyAt);
              return el(
                'div',
                { className: 'queue-row' },
                el(
                  'div',
                  { className: 'queue-row-head' },
                  el('strong', { className: 'queue-row-title', text: `+${job.qty} ${job.label || job.unitType}` }),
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
                    className: 'queue-progress-fill queue-progress-fill--azure',
                    dataset: { progressStart: job.startedAt || '', progressEnd: job.readyAt || '' },
                    style: `width:${pct}%`,
                  }),
                ),
              );
            }),
          ),
        )
      : null;

    const quickModalRow = typeof ctx.openDispatchModal === 'function'
      ? el(
          'div',
          { className: 'panel-btn-row' },
          el('button', {
            type: 'button',
            className: 'panel-btn panel-btn--gold',
            dataset: { action: 'open-dispatch-modal' },
            text: `Mở Bảng Chọn Binh & Xuất Quân (${target.q}, ${target.r})`,
            onClick: () => ctx.openDispatchModal({
              missionType: 'march',
              target: { q: target.q, r: target.r, biomeId: targetBiomeId, title: `${targetBiome.name} (${target.q}, ${target.r})` },
            }),
          }),
        )
      : null;

    const nodes = [];
    if (notice) nodes.push(makeNoticeBanner(notice.message, notice.tone));
    if (quickModalRow) nodes.push(quickModalRow);
    if (activeMarchesCard) nodes.push(activeMarchesCard);
    if (recruitQueueCard) nodes.push(recruitQueueCard);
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
