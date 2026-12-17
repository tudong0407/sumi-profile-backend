/**
 * sumi-realm/src/panels/marchPanel.js
 * Troop composer (<= 100/hex locked stacks), Lv.10 Elite Training (Army & Pet Speed 2.05->1.845),
 * 3-compartment cargo & Xe Thồ / Linh Chu logistics, Rừng Elf/Cáo drift & Stage lock warnings,
 * and 5 Independent Pets Squadron routed strictly through the 2-step Pet Permadeath modal.
 */

import { BIOMES_DATA, OUTPOST_SPECIALTIES, hexDistance } from '../mapEngine.js?v=302';
import {
  el,
  formatDurationMs,
  formatPaceVi,
  formatViNumber,
  humanizeItemName,
  makeMetricTile,
  makeNoticeBanner,
  makePanelCard,
  makeSpriteThumb,
  setChildren,
  setStatusBadge,
} from './panelDom.js?v=302';

/**
 * Builds the list of selectable Origin Bases (Main Citadel + active own Outposts).
 */
export function buildOriginBaseOptions(state = {}) {
  const opts = [];
  const cit = state.citadel || null;
  const cq = cit ? Number(cit.center_q ?? 296) : 296;
  const cr = cit ? Number(cit.center_r ?? 558) : 558;
  opts.push({
    id: '',
    label: `Thành Chính (${cq}, ${cr})`,
    shortLabel: cit?.name || 'Thành Chính',
    isOutpost: false,
    outpost: null,
    q: cq,
    r: cr,
  });
  const outposts = Array.isArray(state.outposts) ? state.outposts : [];
  outposts.forEach((op, idx) => {
    if (!op || String(op.status || 'active') !== 'active') return;
    const spec = OUTPOST_SPECIALTIES[op.specialty] || OUTPOST_SPECIALTIES.farm_estate;
    const oq = Number(op.center_q ?? op.q ?? cq);
    const or = Number(op.center_r ?? op.r ?? cr);
    const opName = op.name || spec.shortName;
    opts.push({
      id: String(op.outpost_id),
      label: `Tiền Đồn #${idx + 1} • ${opName} (${oq}, ${or})`,
      shortLabel: `Tiền Đồn #${idx + 1} (${opName})`,
      isOutpost: true,
      outpost: op,
      q: oq,
      r: or,
    });
  });
  return opts;
}

/**
 * Resolves free/owned troops, supplies & coordinates for either Main Citadel (`!fromOutpostId`)
 * or a specific active own Outpost (`fromOutpostId`).
 */
export function resolveOriginStock(state = {}, fromOutpostId = null) {
  const isLive = Boolean(state.authenticated && state.hasServerInventory);
  const ownedWagons = Math.max(0, Math.floor(Number(state.warehouse?.wagons ?? (isLive ? 0 : 2))));
  const busyWagons = Math.max(0, Math.floor(Number(state.busyWagons || 0)));
  const freeWagons = isLive ? Math.max(0, ownedWagons - busyWagons) : ownedWagons;

  const ownedBoats = Math.max(0, Math.floor(Number(state.warehouse?.boats ?? (isLive ? 0 : 1))));
  const busyBoats = Math.max(0, Math.floor(Number(state.busyBoats || 0)));
  const freeBoats = isLive ? Math.max(0, ownedBoats - busyBoats) : ownedBoats;

  const opId = String(fromOutpostId || '').trim();
  const outpost = opId
    ? (Array.isArray(state.outposts) ? state.outposts.find((o) => o && String(o.outpost_id) === opId && String(o.status || 'active') === 'active') : null)
    : null;

  if (outpost) {
    const gar = outpost.garrison_json && typeof outpost.garrison_json === 'object' ? outpost.garrison_json : {};
    const freeUnits = {};
    const totalUnits = {};
    for (const u of UNITS_DATA) {
      const cnt = Math.max(0, Math.floor(Number(gar[u.id] || 0)));
      freeUnits[u.id] = cnt;
      totalUnits[u.id] = cnt;
    }
    const ownedFood = Math.max(0, Math.floor(Number(outpost.food_stock || 0)));
    const ownedWater = Math.max(0, Number(outpost.water_stock || 0));
    const rawItems = {};
    let rawTotal = 0;
    for (const [k, v] of Object.entries(outpost.inventory_json && typeof outpost.inventory_json === 'object' ? outpost.inventory_json : {})) {
      const n = Math.max(0, Math.floor(Number(v || 0)));
      if (k.startsWith('raw_') && n > 0) {
        rawItems[k] = n;
        rawTotal += n;
      }
    }
    return {
      isLive,
      isOutpost: true,
      outpost,
      fromOutpostId: String(outpost.outpost_id),
      origin: { q: Number(outpost.center_q), r: Number(outpost.center_r) },
      freeUnits,
      totalUnits,
      ownedWagons,
      freeWagons,
      ownedBoats,
      freeBoats,
      ownedFood,
      ownedWater,
      rawItems,
      rawTotal,
    };
  }

  const owned = state.armyUnits || {};
  const avail = state.availableUnits || null;
  const freeUnits = {};
  const totalUnits = {};
  for (const u of UNITS_DATA) {
    const own = Math.max(0, Math.floor(Number(owned[u.id] ?? (isLive ? 0 : 80))));
    const free = avail && avail[u.id] != null
      ? Math.max(0, Math.floor(Number(avail[u.id])))
      : own;
    totalUnits[u.id] = own;
    freeUnits[u.id] = isLive ? Math.min(own, free) : own;
  }
  const ownedFood = Math.max(0, Math.floor(Number(state.foodStock ?? state.citadel?.food_stock ?? (isLive ? 0 : 250))));
  const ownedWater = Math.max(0, Number(state.waterStock ?? state.citadel?.water_stock ?? (isLive ? 0 : 250)));
  const origin = state.citadel
    ? { q: Number(state.citadel.center_q), r: Number(state.citadel.center_r) }
    : { q: 296, r: 558 };

  return {
    isLive,
    isOutpost: false,
    outpost: null,
    fromOutpostId: null,
    origin,
    freeUnits,
    totalUnits,
    ownedWagons,
    freeWagons,
    ownedBoats,
    freeBoats,
    ownedFood,
    ownedWater,
    rawItems: state.warehouse?.raw || {},
    rawTotal: Number(state.warehouse?.rawTotal || 0),
  };
}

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

export function formatSurvivalDuration(hours) {
  if (hours === null || hours === undefined || !Number.isFinite(Number(hours))) return 'Vô hạn';
  const h = Math.max(0, Number(hours));
  if (h <= 0.01) return '0p (Cạn!)';
  if (h < 1) return `${Math.max(1, Math.round(h * 60))}p`;
  if (h < 24) {
    let wholeH = Math.floor(h);
    let remM = Math.round((h - wholeH) * 60);
    if (remM >= 60) {
      wholeH += 1;
      remM = 0;
    }
    if (wholeH >= 24) return '1 ngày';
    return remM > 0 ? `${wholeH}g ${String(remM).padStart(2, '0')}p` : `${wholeH}g`;
  }
  let days = Math.floor(h / 24);
  let remH = Math.round(h % 24);
  if (remH >= 24) {
    days += 1;
    remH = 0;
  }
  return remH > 0 ? `${days} ngày ${remH}g` : `${days} ngày`;
}

export function computeLiveMarchSupplyStatus(march, nowMs = Date.now(), worldCtx = {}) {
  const m = march || {};
  const missionType = String(m.missionType || m.mission_type || 'march');
  if (missionType === 'pet_skirmish' || m.supplies?.isPetMarch) {
    return {
      isPetMarch: true,
      totalUnits: 1,
      foodTonsLeft: 0,
      foodCapTons: 0,
      waterTonsLeft: 0,
      waterCapTons: 0,
      foodHoursLeft: null,
      waterHoursLeft: null,
      rationHoursLeft: null,
      survivalHoursLeft: null,
      willRunOutBeforeEta: false,
      isStarving: false,
      isDehydrated: false,
      survivingPct: 100,
    };
  }
  const totalUnits = Math.max(
    0,
    Math.floor(Number(m.supplies?.totalUnits ?? m.totalUnits ?? Object.values(m.units || {}).reduce((s, n) => s + Math.max(0, Number(n || 0)), 0)) || 0),
  );
  const season = String(worldCtx.season || 'spring');
  const biomeId = Math.trunc(Number(worldCtx.biomeId ?? 1) || 1);
  const winterFoodMult = season === 'winter' ? 1.25 : 1.0;
  const summerWaterMult = season === 'summer' ? 1.2 : 1.0;
  const biomeFoodMult = biomeId === 3 ? 1.25 : 1.0;
  const biomeWaterMult = biomeId === 10 ? 2.5 : (biomeId === 4 ? 2.0 : 1.0);

  const sup = (m.supplies && typeof m.supplies === 'object') ? m.supplies : null;
  const foodCapTons = Number((sup?.foodCapTons ?? totalUnits) || 0);
  const waterCapTons = Number((sup?.waterCapTons ?? Number((totalUnits * 0.1).toFixed(2))) || 0);
  const foodTonsStart = Number((sup?.foodTonsStart ?? sup?.foodTonsLeft ?? foodCapTons) || 0);
  const waterTonsStart = Number((sup?.waterTonsStart ?? sup?.waterTonsLeft ?? waterCapTons) || 0);
  const foodBurnPerHour = sup?.foodBurnPerHour != null
    ? Number(sup.foodBurnPerHour)
    : (totalUnits > 0 ? (totalUnits / 72) * winterFoodMult * biomeFoodMult : 0);
  const waterBurnPerHour = sup?.waterBurnPerHour != null
    ? Number(sup.waterBurnPerHour)
    : (totalUnits > 0 ? ((totalUnits * 0.1) / 48) * summerWaterMult * biomeWaterMult : 0);

  const startedMs = sup?.suppliesStartedAt
    ? Date.parse(sup.suppliesStartedAt)
    : (m.startedAt ? Date.parse(m.startedAt) : nowMs);
  const elapsedHours = Number.isFinite(startedMs) ? Math.max(0, (nowMs - startedMs) / 3_600_000) : 0;

  const edibleGoodsTons = Math.max(0, Number(sup?.edibleGoodsTons || 0));
  const eatTradeGoods = Boolean(sup?.eatTradeGoods);
  const rawFoodLeft = foodTonsStart - elapsedHours * foodBurnPerHour;
  const foodTonsLeft = Number(Math.max(0, rawFoodLeft).toFixed(2));
  const waterTonsLeft = Number(Math.max(0, waterTonsStart - elapsedHours * waterBurnPerHour).toFixed(2));
  const backupEdible = rawFoodLeft >= 0 ? edibleGoodsTons : Math.max(0, edibleGoodsTons + rawFoodLeft);
  const effectiveFoodPool = foodTonsLeft + (eatTradeGoods ? backupEdible : 0);
  const totalInitialFood = foodTonsStart + (eatTradeGoods ? edibleGoodsTons : 0);

  const foodHoursLeft = foodBurnPerHour > 0 ? Number((effectiveFoodPool / foodBurnPerHour).toFixed(2)) : 999;
  const waterHoursLeft = waterBurnPerHour > 0 ? Number((waterTonsLeft / waterBurnPerHour).toFixed(2)) : 999;
  const rationHoursLeft = Number(Math.min(foodHoursLeft, waterHoursLeft).toFixed(2));

  const starvedHoursSoFar = (foodBurnPerHour > 0 && effectiveFoodPool <= 0.0001)
    ? Math.max(0, elapsedHours - totalInitialFood / foodBurnPerHour)
    : 0;
  const dehydratedHoursSoFar = (waterBurnPerHour > 0 && waterTonsLeft <= 0.0001)
    ? Math.max(0, elapsedHours - waterTonsStart / waterBurnPerHour)
    : 0;
  const accruedAttrition = Math.min(1, starvedHoursSoFar * 0.01 + dehydratedHoursSoFar * 0.02);
  const remLife = Math.max(0, 1 - accruedAttrition);

  let survivalHoursLeft = 0;
  if (remLife > 0) {
    const minH = Math.min(foodHoursLeft, waterHoursLeft);
    const maxH = Math.max(foodHoursLeft, waterHoursLeft);
    const span = maxH - minH;
    const singleRate = waterHoursLeft < foodHoursLeft ? 0.02 : 0.01;
    if (span * singleRate >= remLife) {
      survivalHoursLeft = minH + remLife / singleRate;
    } else {
      survivalHoursLeft = maxH + (remLife - span * singleRate) / 0.03;
    }
  }
  survivalHoursLeft = Number(Math.max(0, survivalHoursLeft).toFixed(2));

  const etaMs = m.etaAt ? Date.parse(m.etaAt) : nowMs;
  const tripRemainingHours = Number.isFinite(etaMs) ? Math.max(0, (etaMs - nowMs) / 3_600_000) : 0;
  const isStarving = totalUnits > 0 && effectiveFoodPool <= 0.001;
  const isDehydrated = totalUnits > 0 && waterTonsLeft <= 0.001;
  const willRunOutBeforeEta = totalUnits > 0 && rationHoursLeft < tripRemainingHours;

  return {
    isPetMarch: false,
    totalUnits,
    foodTonsLeft,
    foodCapTons,
    waterTonsLeft,
    waterCapTons,
    foodHoursLeft,
    waterHoursLeft,
    rationHoursLeft,
    survivalHoursLeft,
    tripRemainingHours,
    willRunOutBeforeEta,
    isStarving,
    isDehydrated,
    survivingPct: Math.round(remLife * 100),
  };
}

export function formatMarchSupplySummaryText(sup) {
  if (!sup) return '';
  if (sup.isPetMarch) return 'Linh Thú Độc Lập • Tự rút lui khi HP <= 25%';
  const statusTag = (sup.isStarving || sup.isDehydrated)
    ? `ĐANG HAO QUÂN (${sup.survivingPct}%)`
    : (sup.willRunOutBeforeEta ? 'Thiếu Lương/Nước tới đích!' : 'An toàn');
  return `Lương: ${formatViNumber(sup.foodTonsLeft, 1)}/${formatViNumber(sup.foodCapTons, 1)}t (${formatSurvivalDuration(sup.foodHoursLeft)}) • Nước: ${formatViNumber(sup.waterTonsLeft, 1)}/${formatViNumber(sup.waterCapTons, 1)}t (${formatSurvivalDuration(sup.waterHoursLeft)}) • EST Sống: ${formatSurvivalDuration(sup.survivalHoursLeft)} (${statusTag})`;
}

/**
 * Computes march speed, locked 100/hex stack count, Lv.10 elite training bonus,
 * 3-compartment cargo caps, Linh Chu river speed, supply survival EST, and tactical warnings.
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
      message: 'Rừng Nguyên Sinh Vĩnh Diệp: 30% lạc ±60° khi hành quân ngoài Quan Đạo nếu thiếu Trinh Sát.',
    });
  } else if (bId === 6 && scoutCount <= 0 && mageCount <= 0) {
    hasForestDriftWarning = true;
    warnings.push({
      code: 'FOREST_DRIFT_FOX',
      tone: 'gold',
      message: 'Thanh Khâu Huyễn Cảnh: sương ảo gây lạc đường ±60° khi thiếu Trinh Sát hoặc Pháp Sư.',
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
      message: 'Huấn Luyện Tinh Nhuệ Quân & Linh Thú Lv.1–10 mở khóa ở Stage 3 (Ngày 7+).',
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

  if (season === 'summer') {
    warnings.push({
      code: 'SUMMER_WATER_NOTE',
      tone: 'gold',
      message: 'Mùa Hạ: +20% tiêu hao nước sạch hành quân (nên mang thêm Nước Sạch).',
    });
  } else if (season === 'winter') {
    warnings.push({
      code: 'WINTER_FROST_NOTE',
      tone: 'azure',
      message: 'Mùa Đông: +25% tiêu hao lương thực giữ ấm & Sông hồ đóng băng có thể vượt bộ.',
    });
  }

  if (anyOverCapacity) {
    warnings.push({
      code: 'CARGO_OVERLOAD',
      tone: 'danger',
      message: 'Vượt tải trọng khoang hậu cần (3 khoang Lương / Nước / Hàng tách biệt).',
    });
  }

  const workerSel = Math.max(0, Math.floor(Number(units?.worker || 0) || 0));
  const workerMult = totalUnits > 0 ? (1 + 0.25 * (workerSel / totalUnits)) : 1;
  const trainDrainMult = 1 - 0.01 * clampedEliteLv;
  const winterFoodMult = season === 'winter' ? 1.25 : 1.0;
  const summerWaterMult = season === 'summer' ? 1.2 : 1.0;
  const biomeFoodMult = bId === 3 ? 1.25 : 1.0;
  const biomeWaterMult = bId === 10 ? 2.5 : (bId === 4 ? 2.0 : 1.0);
  const foodBurnPerHourRaw = totalUnits > 0
    ? (totalUnits / 72) * trainDrainMult * winterFoodMult * biomeFoodMult * workerMult
    : 0;
  const waterBurnPerHourRaw = totalUnits > 0
    ? ((totalUnits * 0.1) / 48) * trainDrainMult * summerWaterMult * biomeWaterMult * workerMult
    : 0;
  const foodBurnPerHour = Number(foodBurnPerHourRaw.toFixed(4));
  const waterBurnPerHour = Number(waterBurnPerHourRaw.toFixed(4));
  const foodHoursLeft = foodBurnPerHourRaw > 0 ? Number((safeFoodTons / foodBurnPerHourRaw).toFixed(2)) : 0;
  const waterHoursLeft = waterBurnPerHourRaw > 0 ? Number((safeWaterTons / waterBurnPerHourRaw).toFixed(2)) : 0;
  const rationHoursLeft = totalUnits > 0 ? Number(Math.min(foodHoursLeft, waterHoursLeft).toFixed(2)) : 0;
  let survivalHoursLeft = 0;
  if (totalUnits > 0) {
    const minH = Math.min(foodHoursLeft, waterHoursLeft);
    const maxH = Math.max(foodHoursLeft, waterHoursLeft);
    const span = maxH - minH;
    const singleRate = waterHoursLeft < foodHoursLeft ? 0.02 : 0.01;
    survivalHoursLeft = span * singleRate >= 1
      ? minH + 1 / singleRate
      : maxH + (1 - span * singleRate) / 0.03;
    survivalHoursLeft = Number(Math.max(0, survivalHoursLeft).toFixed(2));
  }
  const willRunOutBeforeEta = totalUnits > 0 && etaMinutes > 0 && rationHoursLeft < (etaMinutes / 60);
  if (willRunOutBeforeEta) {
    warnings.push({
      code: 'LOW_SUPPLIES_FOR_ETA',
      tone: 'gold',
      message: `Lương/Nước chỉ đủ ${formatSurvivalDuration(rationHoursLeft)} (ngắn hơn EST hành quân) — quân sẽ hao hụt dọc đường!`,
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
    foodBurnPerHour,
    waterBurnPerHour,
    foodHoursLeft,
    waterHoursLeft,
    rationHoursLeft,
    survivalHoursLeft,
    willRunOutBeforeEta,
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
  let h = Math.floor(minutes / 60);
  let m = Math.round(minutes % 60);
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

const PET_TIER_FALLBACK_STATS = Object.freeze({
  'Hồn Nguyên': { atk: 4200, def: 3100, hp: 28000 },
  'Chân Thần': { atk: 3200, def: 2400, hp: 21000 },
  'Tối Thượng': { atk: 2400, def: 1850, hp: 16000 },
  'Thần Thoại': { atk: 1750, def: 1350, hp: 11500 },
  'Tiên Phẩm': { atk: 1200, def: 960, hp: 8200 },
});

function resolvePetDisplayStats(pet) {
  const tierStr = String(pet?.tier || '');
  const matchedKey = Object.keys(PET_TIER_FALLBACK_STATS).find((k) => tierStr.includes(k));
  const fb = PET_TIER_FALLBACK_STATS[matchedKey] || { atk: 1500, def: 1100, hp: 10000 };
  const statsObj = pet?.stats && typeof pet.stats === 'object' ? pet.stats : {};
  return {
    atk: Math.max(0, Math.round(Number(pet?.atk ?? statsObj.atk ?? fb.atk) || fb.atk)),
    def: Math.max(0, Math.round(Number(pet?.def ?? statsObj.def ?? fb.def) || fb.def)),
    hp: Math.max(0, Math.round(Number(pet?.hp ?? pet?.maxHp ?? statsObj.hp ?? fb.hp) || fb.hp)),
  };
}

function formatUnitBagSummary(bag) {
  if (!bag || typeof bag !== 'object') return '';
  const parts = [];
  for (const [k, v] of Object.entries(bag)) {
    const cnt = Math.max(0, Math.floor(Number(v) || 0));
    if (cnt <= 0) continue;
    const u = UNIT_MAP[k];
    parts.push(`${u ? u.name : k}: ${formatViNumber(cnt)}`);
  }
  return parts.join(', ');
}

/**
 * Mounts the March Composer, 3-Compartment Logistics & 5-Pet Squadron panel inside `#panelSlotMarch`.
 */
export function mountMarchPanel(containerEl, ctx = {}) {
  if (!containerEl) return { update() {}, destroy() {} };

  let state = ctx.state || {};
  let destroyed = false;
  let hasSyncedLiveDraft = false;
  let selectedOriginOutpostId = '';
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
  let hasSyncedTrainLv = false;
  let wagonsCount = 1;
  let isRiverBoat = false;
  let foodTons = 80;
  let waterTons = 8;
  let tradeTons = 120;
  let notice = null;

  function syncDraftToLiveStock() {
    if (state.authenticated && !hasSyncedTrainLv && (state.armyTrainLv != null || state.petTrainLv != null)) {
      hasSyncedTrainLv = true;
      eliteTrainLv = clampInt(state.armyTrainLv || 0, 0, MAX_ELITE_TRAIN_LV);
      petTrainLv = clampInt(state.petTrainLv || 0, 0, MAX_ELITE_TRAIN_LV);
    }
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

  function applyOriginSelection(outpostId, { notifyParent = false } = {}) {
    const cleanId = String(outpostId || '').trim();
    const validOpts = buildOriginBaseOptions(state);
    selectedOriginOutpostId = validOpts.some((o) => o.id === cleanId) ? cleanId : '';
    const nextStock = resolveOriginStock(state, selectedOriginOutpostId || null);
    for (const u of UNITS_DATA) {
      draftUnits[u.id] = Math.min(draftUnits[u.id] || 0, nextStock.freeUnits[u.id] || 0);
    }
    const sumAfter = Object.values(draftUnits).reduce((s, n) => s + Number(n || 0), 0);
    if (sumAfter === 0) {
      for (const uid of ['infantry', 'cavalry', 'archer', 'shield', 'scout', 'worker']) {
        if ((nextStock.freeUnits[uid] || 0) > 0) {
          draftUnits[uid] = Math.min(50, nextStock.freeUnits[uid]);
          break;
        }
      }
    }
    const newTotal = Object.values(draftUnits).reduce((s, n) => s + Number(n || 0), 0);
    foodTons = Math.min(newTotal, nextStock.ownedFood);
    waterTons = Math.min(Number((newTotal * 0.1).toFixed(2)), nextStock.ownedWater);
    tradeTons = 0;
    if (notifyParent && typeof ctx.onOriginChange === 'function') {
      ctx.onOriginChange(selectedOriginOutpostId || null);
    }
    render();
  }

  function render() {
    if (destroyed) return;
    syncDraftToLiveStock();
    const originOptions = buildOriginBaseOptions(state);
    if (selectedOriginOutpostId && !originOptions.some((o) => o.id === selectedOriginOutpostId)) {
      selectedOriginOutpostId = '';
    }
    const originStock = resolveOriginStock(state, selectedOriginOutpostId || null);
    const activeOriginMeta = originOptions.find((o) => o.id === selectedOriginOutpostId) || originOptions[0];
    const isLive = originStock.isLive;
    const isFromOutpost = originStock.isOutpost;
    const ownedUnits = originStock.totalUnits;
    const ownedFood = originStock.ownedFood;
    const ownedWater = Math.floor(originStock.ownedWater);
    const ownedWagons = originStock.ownedWagons;
    const ownedBoats = originStock.ownedBoats;
    const ownedCargoTotal = isFromOutpost
      ? originStock.rawTotal
      : Math.max(
          0,
          Math.floor(Number(
            state.warehouse?.refinedTotal
            ?? Object.values(state.warehouse?.refined || {}).reduce((s, n) => s + Number(n || 0), 0)
            ?? (isLive ? 0 : 65),
          )),
        );
    const stage = clampInt(state.currentStage || 1, 1, 4);
    const origin = originStock.origin;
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
      foodTons: Math.min(foodTons, Object.values(draftUnits).reduce((s, n) => s + Math.max(0, Number(n || 0)), 0)),
      waterTons: Math.min(waterTons, Number((Object.values(draftUnits).reduce((s, n) => s + Math.max(0, Number(n || 0)), 0) * 0.1).toFixed(2))),
      tradeTons,
      biomeId: targetBiomeId,
      season: state.season || 'spring',
      timeOfDay: state.timeOfDay || 'day',
      currentStage: stage,
    });
    foodTons = Math.min(foodTons, preview.foodCap);
    waterTons = Math.min(waterTons, preview.waterCap);

    const composerBadge = el('span', {
      className: `status-tag ${preview.totalUnits > 0 ? 'status-tag--gold' : ''} tnum`,
      text: `${preview.totalUnits} Quân (${preview.requiredHexStacks} Ô)`,
    });

    const unitStatNodes = new Map();
    const formatUnitStatsText = (u, trainLv, unlocked) => {
      const atkVal = Math.round(u.atk * (1 + 0.01 * trainLv));
      const defVal = Math.round(u.def * (1 + 0.01 * trainLv));
      const effPace = u.basePaceMin * (1 - 0.01 * trainLv);
      return `${formatPaceVi(effPace, 2)}p/ô • ATK ${atkVal} / DEF ${defVal}${unlocked ? '' : ` • Stage ${u.unlockStage}`}`;
    };

    const troopRows = UNITS_DATA.map((u) => {
      const unlocked = stage >= u.unlockStage;
      const val = draftUnits[u.id] || 0;
      const ownedQty = Math.max(0, Math.floor(Number(ownedUnits[u.id] ?? (isLive ? 0 : 80))));
      const freeQty = isFromOutpost
        ? Math.max(0, Math.floor(Number(originStock.freeUnits[u.id] || 0)))
        : (isLive && state.availableUnits && state.availableUnits[u.id] != null
          ? Math.max(0, Math.floor(Number(state.availableUnits[u.id])))
          : ownedQty);
      const inputMax = (isLive || isFromOutpost) ? Math.max(freeQty, val) : 800;
      const train10Label = formatSecShort((RECRUIT_SEC_PER_UNIT[u.id] || 20) * 10);
      const handleUnitQtyUpdate = (rawVal) => {
        draftUnits[u.id] = clampInt(rawVal, 0, (isLive || isFromOutpost) ? Math.max(freeQty, 0) : 800);
        refreshLivePreview({ clampSupplyToCap: true });
      };
      const numInput = el('input', {
        type: 'number',
        className: 'panel-input panel-input--unit tnum',
        min: '0',
        max: String(Math.max(0, inputMax)),
        step: '5',
        value: String(val),
        disabled: !unlocked,
        ariaLabel: `Số lượng ${u.name}`,
        onInput: (ev) => handleUnitQtyUpdate(ev.target.value),
        onChange: (ev) => handleUnitQtyUpdate(ev.target.value),
      });
      const recruitBtn = unlocked
        ? el('button', {
            type: 'button',
            className: 'mini-recruit-btn tnum',
            dataset: { action: 'army-recruit', unitType: u.id },
            title: `Chiêu mộ +10 ${u.name} (${formatViNumber(u.costTl * 10)} Tri Linh • Huấn luyện ${train10Label})`,
            text: `+10 (${formatViNumber(u.costTl * 10)} TL • ${train10Label})`,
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
      const statSpan = el('span', {
        className: 'unit-row-meta tnum',
        text: formatUnitStatsText(u, eliteTrainLv, unlocked),
      });
      unitStatNodes.set(u.id, { node: statSpan, unit: u, unlocked });

      return el(
        'div',
        { className: `unit-row unit-row--card${!unlocked ? ' is-locked' : ''}` },
        el(
          'div',
          { className: 'unit-row-top' },
          makeSpriteThumb(u.codexId, u.name, { size: 32 }),
          el('strong', { className: 'unit-row-name', text: u.name }),
          el('span', {
            className: `unit-owned-pill tnum${freeQty > 0 ? ' is-ready' : ' is-empty'}`,
            text: freeQty < ownedQty ? `Rảnh: ${freeQty}/${ownedQty}` : `Có: ${ownedQty}`,
          }),
        ),
        el(
          'div',
          { className: 'unit-row-bottom' },
          statSpan,
          el(
            'div',
            { className: 'unit-row-controls' },
            recruitBtn,
            numInput,
          ),
        ),
      );
    });

    const armyTrainReadout = el('strong', { text: `+${preview.eliteTrainLv}% ATK/DEF • -${preview.eliteTrainLv}% Thời Gian` });
    const armyTrainLabel = el('span', { text: `Huấn Luyện Tinh Nhuệ Quân: Lv.${preview.eliteTrainLv}/10` });
    const petTrainLabel = el('span', { text: `Tốc Độ Linh Thú: Lv.${preview.petTrainLv}/10` });
    const petTrainReadout = el('strong', { text: `Tự rút ${String(preview.petAutoRetreatPaceMin).replace('.', ',')}p/ô` });
    const wagonLabel = el('span', { text: `Xe Thồ: ${preview.wagonsCount}/${MAX_WAGONS} (Có: ${ownedWagons})` });
    const wagonReadout = el('strong', { text: `+${preview.wagonsCount * 100}t Hàng • -${preview.wagonSpeedPenaltyPct}% Tốc` });

    const liveLogisticsBox = el('div', { className: 'panel-stack-inner' });
    const logisticsBadge = el('span', {
      className: `status-tag ${preview.anyOverCapacity ? 'status-tag--cinnabar' : 'status-tag--azure'} tnum`,
      text: preview.anyOverCapacity ? `${preview.distanceHexes} Ô • Quá Tải` : `${preview.distanceHexes} Ô`,
    });
    let latestPreview = preview;
    let foodSlider = null;
    let waterSlider = null;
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
      const warehouseLabel = isFromOutpost ? 'kho Tiền Đồn' : 'kho Thành';
      if (foodTons > ownedFood) {
        issues.push(`Lương Thực mang theo (${formatViNumber(foodTons, 1)}t) vượt ${warehouseLabel} (${ownedFood}t).`);
      }
      if (waterTons > ownedWater) {
        issues.push(`Nước Sạch mang theo (${formatViNumber(waterTons, 1)}t) vượt ${warehouseLabel} (${ownedWater}t).`);
      }
      if (tradeTons > ownedCargoTotal) {
        issues.push(`Hàng Thương Mại (${tradeTons}t) vượt đặc sản hiện có trong ${warehouseLabel} (${ownedCargoTotal}t).`);
      }
      return issues;
    }

    function refreshLivePreview({ clampSupplyToCap = false } = {}) {
      const curTotalUnits = Object.values(draftUnits).reduce((s, n) => s + Math.max(0, Math.floor(Number(n || 0))), 0);
      const nextFoodCap = curTotalUnits;
      const nextWaterCap = Number((curTotalUnits * 0.1).toFixed(2));
      if (clampSupplyToCap) {
        foodTons = Math.min(foodTons, nextFoodCap);
        waterTons = Math.min(waterTons, nextWaterCap);
      } else {
        if (foodTons > nextFoodCap) foodTons = nextFoodCap;
        if (waterTons > nextWaterCap) waterTons = nextWaterCap;
      }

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

      setStatusBadge(
        composerBadge,
        `${next.totalUnits} Quân (${next.requiredHexStacks} Ô)`,
        next.totalUnits > 0 ? 'gold' : 'neutral',
      );
      for (const { node, unit, unlocked } of unitStatNodes.values()) {
        node.textContent = formatUnitStatsText(unit, next.eliteTrainLv, unlocked);
      }

      armyTrainLabel.textContent = `Huấn Luyện Tinh Nhuệ Quân: Lv.${next.eliteTrainLv}/10`;
      armyTrainReadout.textContent = `+${next.eliteTrainLv}% ATK/DEF • -${next.eliteTrainLv}% Thời Gian`;
      petTrainLabel.textContent = `Tốc Độ Linh Thú: Lv.${next.petTrainLv}/10`;
      petTrainReadout.textContent = `Tự rút ${String(next.petAutoRetreatPaceMin).replace('.', ',')}p/ô`;
      wagonLabel.textContent = `Xe Thồ: ${next.wagonsCount}/${MAX_WAGONS} (Có: ${ownedWagons})`;
      wagonReadout.textContent = `+${next.wagonsCount * 100}t Hàng • -${next.wagonSpeedPenaltyPct}% Tốc`;

      foodCargoReadout.textContent = `${formatViNumber(foodTons, 1)}/${formatViNumber(next.foodCap, 1)}t (Kho ${formatViNumber(ownedFood)}t)`;
      foodCargoReadout.className = (next.foodOver || (isLive && foodTons > ownedFood)) ? 'meta-v--danger' : '';
      waterCargoReadout.textContent = `${formatViNumber(waterTons, 1)}/${formatViNumber(next.waterCap, 1)}t (Kho ${formatViNumber(ownedWater)}t)`;
      waterCargoReadout.className = (next.waterOver || (isLive && waterTons > ownedWater)) ? 'meta-v--danger' : '';
      tradeCargoReadout.textContent = `${formatViNumber(tradeTons)}/${formatViNumber(next.tradeCap, 1)}t (Kho ${formatViNumber(ownedCargoTotal)}t)`;
      tradeCargoReadout.className = (next.tradeOver || (isLive && tradeTons > ownedCargoTotal)) ? 'meta-v--danger' : '';

      if (foodSlider) {
        const fMax = String(Math.max(0, next.foodCap));
        foodSlider.max = fMax;
        foodSlider.setAttribute('max', fMax);
        foodSlider.value = String(foodTons);
        foodSlider.setAttribute('value', String(foodTons));
      }
      if (waterSlider) {
        const wMax = String(Math.max(0, next.waterCap));
        waterSlider.max = wMax;
        waterSlider.setAttribute('max', wMax);
        waterSlider.value = String(waterTons);
        waterSlider.setAttribute('value', String(waterTons));
      }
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
          makeMetricTile('Tốc Độ & ETA', `${formatPaceVi(next.effectivePaceMinPerHex, 2)}p/ô • ${etaStr}`),
          makeMetricTile('Xe Thồ / Thủy Vận', isRiverBoat ? `Linh Chu (Có ${ownedBoats})` : `${next.wagonsCount}/3 (Có ${ownedWagons})`),
          makeMetricTile('Đủ Lương / Nước', next.totalUnits > 0 ? formatSurvivalDuration(next.rationHoursLeft) : '0p', next.willRunOutBeforeEta ? 'danger' : 'gold'),
          makeMetricTile('EST Sống Tối Đa', next.totalUnits > 0 ? formatSurvivalDuration(next.survivalHoursLeft) : '0p', next.willRunOutBeforeEta ? 'gold' : 'jade'),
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
                  ...(originStock.fromOutpostId ? { fromOutpostId: originStock.fromOutpostId } : {}),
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

    const serverArmyTrainLv = clampInt(state.armyTrainLv ?? eliteTrainLv, 0, MAX_ELITE_TRAIN_LV);
    const serverPetTrainLv = clampInt(state.petTrainLv ?? petTrainLv, 0, MAX_ELITE_TRAIN_LV);
    const nextArmyTrainCost = (serverArmyTrainLv + 1) * 600;
    const nextPetTrainCost = (serverPetTrainLv + 1) * 750;
    const trainActionRow = el(
      'div',
      { className: 'panel-btn-row' },
      el('button', {
        type: 'button',
        className: 'panel-btn panel-btn--ghost panel-btn--sm',
        disabled: stage < 3 || serverArmyTrainLv >= MAX_ELITE_TRAIN_LV,
        dataset: { action: 'train-army' },
        text: stage < 3
          ? 'Nâng Tinh Nhuệ Quân (Stage 3)'
          : serverArmyTrainLv >= MAX_ELITE_TRAIN_LV
            ? 'Tinh Nhuệ Quân Tối Đa Lv.10'
            : `Nâng Quân Lv.${serverArmyTrainLv + 1} (${formatViNumber(nextArmyTrainCost)} TL)`,
        onClick: async () => {
          if (stage < 3 || serverArmyTrainLv >= MAX_ELITE_TRAIN_LV) return;
          const res = await ctx.onAction?.('army_train', { target: 'army' });
          if (res?.ok !== false) {
            eliteTrainLv = Math.min(MAX_ELITE_TRAIN_LV, serverArmyTrainLv + 1);
          }
          if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
          render();
        },
      }),
      el('button', {
        type: 'button',
        className: 'panel-btn panel-btn--ghost panel-btn--sm',
        disabled: stage < 3 || serverPetTrainLv >= MAX_ELITE_TRAIN_LV,
        dataset: { action: 'train-pet' },
        text: stage < 3
          ? 'Nâng Tốc Pet (Stage 3)'
          : serverPetTrainLv >= MAX_ELITE_TRAIN_LV
            ? 'Tốc Pet Tối Đa Lv.10'
            : `Nâng Tốc Pet Lv.${serverPetTrainLv + 1} (${formatViNumber(nextPetTrainCost)} TL)`,
        onClick: async () => {
          if (stage < 3 || serverPetTrainLv >= MAX_ELITE_TRAIN_LV) return;
          const res = await ctx.onAction?.('army_train', { target: 'pet' });
          if (res?.ok !== false) {
            petTrainLv = Math.min(MAX_ELITE_TRAIN_LV, serverPetTrainLv + 1);
          }
          if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
          render();
        },
      }),
    );

    const originSelectEl = el(
      'select',
      {
        id: 'marchOriginSelect',
        className: 'panel-select',
        dataset: { field: 'origin-base' },
        ariaLabel: 'Chọn căn cứ xuất quân (Thành Chính hoặc Tiền Đồn)',
        onChange: (ev) => {
          applyOriginSelection(ev.target.value, { notifyParent: true });
        },
      },
      ...originOptions.map((opt) => el('option', {
        value: opt.id,
        selected: opt.id === selectedOriginOutpostId ? 'selected' : null,
        text: opt.label,
      })),
    );
    originSelectEl.value = selectedOriginOutpostId;

    const originSelectorField = el(
      'div',
      { className: 'field-group' },
      el('label', { className: 'field-label', for: 'marchOriginSelect', text: 'Xuất quân từ:' }),
      originSelectEl,
    );

    const composerCard = makePanelCard(
      {
        eyebrow: `XUẤT QUÂN TỪ ${activeOriginMeta.shortLabel.toUpperCase()} (${origin.q}, ${origin.r}) → (${target.q}, ${target.r})`,
        title: `Đội Hình & Khóa Stack ${MAX_UNITS_PER_HEX}/Ô`,
        badgeNode: composerBadge,
      },
      originSelectorField,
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
      trainActionRow,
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

    const makeCargoSlider = (label, curVal, maxVal, stepVal, readoutNode, aria, onChange) => {
      const slider = el('input', {
        type: 'range',
        className: 'panel-range',
        min: '0',
        max: String(Math.max(0, maxVal)),
        step: String(stepVal),
        value: String(Math.min(curVal, Math.max(0, maxVal))),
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

    const foodCargoCtrl = makeCargoSlider('Khoang 1: Lương Thực', foodTons, preview.foodCap, 1, foodCargoReadout, 'Tải trọng Lương Thực', (v) => { foodTons = v; });
    const waterCargoCtrl = makeCargoSlider('Khoang 2: Nước Sạch', waterTons, preview.waterCap, 0.5, waterCargoReadout, 'Tải trọng Nước Sạch', (v) => { waterTons = v; });
    const tradeCargoCtrl = makeCargoSlider('Khoang 3: Hàng Thương Mại', tradeTons, Math.max(10, Math.ceil(preview.tradeCap * 1.25)), 1, tradeCargoReadout, 'Tải trọng Hàng Thương Mại', (v) => { tradeTons = v; });
    foodSlider = foodCargoCtrl.slider;
    waterSlider = waterCargoCtrl.slider;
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
        ? 'Đang Xuất Trận'
        : isExplorerBusy
          ? 'Đang Đi Thám Hiểm'
          : isInjured
            ? 'Đang Thương'
            : 'Đang Rảnh';
      const statusToneClass = isDeployed
        ? 'status-tag--gold'
        : isExplorerBusy
          ? 'status-tag--azure'
          : isInjured
            ? 'status-tag--cinnabar'
            : 'status-tag--jade';
      const btnText = isDeployed
        ? 'Đang Ngoài Bản Đồ'
        : isExplorerBusy
          ? 'Đang Đi Thám Hiểm'
          : isInjured
            ? 'Đang Hồi Phục Thương Tích'
            : 'Điều Linh Thú Ra Trận (Sinh Tử)';

      const pStats = resolvePetDisplayStats(pet);
      const petEtaMin = Number((latestPreview.distanceHexes * latestPreview.petAutoRetreatPaceMin).toFixed(2));
      const petEtaStr = formatEtaLabel(petEtaMin);
      const equipped = Array.isArray(pet.equippedItems) ? pet.equippedItems : [];
      const gearChips = equipped.map((it) => {
        const itemId = String(it?.item_id ?? it?.itemId ?? it?.entity_id ?? it?.domain_id ?? it?.sense_id ?? it?.realm_id ?? it?.id ?? '').trim();
        const isSigDomain = Boolean(
          it?.isSignatureDomain
          || it?.is_signature_domain
          || /^sig_(?:domain|sense|realm)_/i.test(itemId),
        );
        const isSig = Boolean(it?.isSignature || it?.is_signature || isSigDomain);
        const itemLabel = humanizeItemName(
          it?.name || it?.label,
          isSigDomain ? 'Huyết Vực Cứu Cực' : (isSig ? 'Chuyên Vũ Cứu Cực' : 'Pháp Bảo Chân Thần'),
        );
        return el('span', {
          className: `pet-gear-chip${isSig ? ' pet-gear-chip--safe' : ' pet-gear-chip--risk'}`,
          title: isSig ? 'Cứu Cực — An toàn 100% khi tử trận' : 'Trang bị Chân Thần / Thần Thức — Mất nếu tử trận',
          text: `${itemLabel}${isSig ? ' • AN TOÀN 100%' : ''}`,
        });
      });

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
              {
                ...pet,
                autoRetreatPaceMin: latestPreview.petAutoRetreatPaceMin,
                target,
                targetName: `${targetBiome.name} (${target.q}, ${target.r})`,
                etaLabel: petEtaStr,
              },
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
            el('div', { className: 'pet-name-row' },
              el('strong', { text: pet.name }),
              el('span', { className: 'status-tag status-tag--gold', text: pet.tier || 'Thần Thú' }),
            ),
            el('span', {
              className: 'pet-card-sub tnum',
              text: `ATK ${formatViNumber(pStats.atk)} • DEF ${formatViNumber(pStats.def)} • HP ${formatViNumber(pStats.hp)} • Rút ${String(latestPreview.petAutoRetreatPaceMin).replace('.', ',')}p/ô`,
            }),
            el('span', {
              className: 'pet-card-sub tnum',
              text: `Sức chứa ${pet.commanderCap || 600} Quân • Ví Bé ${formatViNumber(pet.wallet_lt || 0)} LT`,
            }),
          ),
          el('span', {
            className: `status-tag ${statusToneClass}`,
            text: statusText,
          }),
        ),
        gearChips.length > 0
          ? el('div', { className: 'pet-gear-list' }, ...gearChips)
          : el('span', { className: 'ctrl-hint', text: 'Chưa mang Pháp Bảo / Chuyên Vũ nào.' }),
        deployBtn,
      );
    });

    const petsCard = makePanelCard(
      {
        eyebrow: '5 THẦN THÚ ĐỘC LẬP • STAGE 3+',
        title: 'Đội Hình Linh Thú Xuất Trận',
        badgeText: `${pets.length} / 5 Linh Thú`,
        badgeTone: preview.petSquadronUnlocked ? 'cinnabar' : 'neutral',
      },
      !preview.petSquadronUnlocked
        ? makeNoticeBanner('Điều 5 Linh Thú độc lập mở khóa tại Stage 3 (Ngày 7+). Mọi xuất trận đều qua Khế Ước Sinh Tử 2 bước.', 'gold')
        : makeNoticeBanner('Cảnh báo: Linh Thú tử trận ngoài Cổ Tháp Mê Cung sẽ XÓA VĨNH VIỄN khỏi kho Linh Thú Discord (chỉ giữ Chuyên Vũ Cứu Cực + Ví Bé LT).', 'danger'),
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
                ? 'Đang Về'
                : (mType === 'harvest'
                  ? 'Khai Thác'
                  : (mType === 'trade'
                    ? 'Đoàn Thương'
                    : (mType === 'found_outpost'
                      ? 'Lập Tiền Đồn'
                      : (mType === 'supply_convoy'
                        ? 'Tiếp Tế'
                        : (mType === 'garrison_transfer' ? 'Điều Quân' : 'Hành Quân')))));
              const tagTone = isRet || mType === 'trade' || mType === 'supply_convoy'
                ? 'gold'
                : (mType === 'garrison_transfer' ? 'azure' : 'jade');
              const fromTxt = m.from ? `(${m.from.q},${m.from.r})` : '?';
              const toTxt = m.to ? `(${m.to.q},${m.to.r})` : '?';
              const fromOpIdx = m.fromOutpostId
                ? (state.outposts || []).findIndex((o) => String(o?.outpost_id) === String(m.fromOutpostId))
                : -1;
              const toOpIdx = m.toOutpostId
                ? (state.outposts || []).findIndex((o) => String(o?.outpost_id) === String(m.toOutpostId))
                : -1;
              const relayTag = fromOpIdx >= 0
                ? ` [Tiền Đồn #${fromOpIdx + 1}]`
                : (toOpIdx >= 0 ? ` [→ Tiền Đồn #${toOpIdx + 1}]` : '');
              const detailTxt = isRet && m.harvestedCargo?.qty
                ? `Chở +${m.harvestedCargo.qty} ${m.harvestedCargo.rawName || 'nguyên liệu'} về${relayTag || ' Thành'}`
                : (isRet && m.tradeReturn?.earnedPureTl != null
                  ? `Áp tải +${formatViNumber(m.tradeReturn.earnedPureTl)} TL từ ${m.tradeReturn.cityName}`
                  : (mType === 'trade' && m.tradeOrder
                    ? `Chở ${m.tradeOrder.qty} ${m.tradeOrder.itemName} → ${m.tradeOrder.cityName}`
                    : (mType === 'harvest' && m.harvestTarget
                      ? `${m.harvestTarget.workers} Dân Công → Mỏ ${m.harvestTarget.rawName}${relayTag}`
                      : (mType === 'found_outpost'
                        ? `Đoàn Khai Hoang (${m.totalUnits || 0} Quân) → ${toTxt}`
                        : (mType === 'supply_convoy'
                          ? `Tiếp Tế (${m.totalUnits || 0} Quân) • ${fromTxt} → ${toTxt}${relayTag}`
                          : (mType === 'garrison_transfer'
                            ? `Điều ${m.totalUnits || 0} Quân • ${fromTxt} → ${toTxt}${relayTag}`
                            : `${m.totalUnits || 0} Quân • ${fromTxt} → ${toTxt}${relayTag}`))))));
              const pct = computeProgressPct(m.startedAt, m.etaAt);
              const liveSup = computeLiveMarchSupplyStatus(m, Date.now(), { season: state.season || 'spring' });
              const supToneClass = (liveSup.isStarving || liveSup.isDehydrated)
                ? ' is-danger'
                : (liveSup.willRunOutBeforeEta ? ' is-warn' : ' is-safe');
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
                el('div', {
                  className: `march-supply-strip tnum${supToneClass}`,
                  dataset: { marchSupplyId: String(m.march_id || '') },
                  text: formatMarchSupplySummaryText(liveSup),
                }),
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
              ...(originStock.fromOutpostId ? { fromOutpostId: originStock.fromOutpostId } : {}),
              target: { q: target.q, r: target.r, biomeId: targetBiomeId, title: `${targetBiome.name} (${target.q}, ${target.r})` },
            }),
          }),
        )
      : null;

    const totalWounded = Object.values(state.woundedUnits || {}).reduce((s, n) => s + Math.max(0, Math.floor(Number(n || 0))), 0);
    const woundedCard = totalWounded > 0
      ? makePanelCard(
          {
            eyebrow: 'Y QUÁN HỒI THƯƠNG BINH',
            title: 'Thương Binh Sau Chiến Trận',
            badgeText: `${formatViNumber(totalWounded)} Thương Binh`,
            badgeTone: 'cinnabar',
          },
          el('div', { className: 'panel-btn-row' },
            el('button', {
              type: 'button',
              className: 'panel-btn panel-btn--jade panel-btn--sm',
              dataset: { action: 'army-heal' },
              text: `Chữa Trị ${formatViNumber(totalWounded)} Thương Binh (${formatViNumber(totalWounded * 12)} TL)`,
              onClick: async () => {
                const res = await ctx.onAction?.('army_heal', {});
                if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
                render();
              },
            }),
          ),
        )
      : null;

    const vassalState = state.vassalState || null;
    const isVassal = Boolean(vassalState?.isVassal || vassalState?.overlordId || vassalState?.vassalLordId);
    const overlordName = vassalState?.overlordName || vassalState?.overlordId || vassalState?.vassalLordId || 'Tông Chủ';
    const tributePct = Number(vassalState?.tributePct ?? 15);
    const rebelAtMs = vassalState?.rebellionEligibleAt ? Date.parse(vassalState.rebellionEligibleAt) : 0;
    const rebelRemMs = Number.isFinite(rebelAtMs) && rebelAtMs > Date.now() ? (rebelAtMs - Date.now()) : 0;
    const canRebelNow = vassalState?.canRebel === true || (isVassal && rebelRemMs <= 0 && Boolean(vassalState?.rebellionEligibleAt));
    const myVassals = Array.isArray(vassalState?.vassals) ? vassalState.vassals : [];

    const vassalCard = (isVassal || myVassals.length > 0)
      ? makePanelCard(
          {
            eyebrow: 'CHƯ HẦU & TÔNG CHỦ • CỐNG NẠP 15%',
            title: 'Quan Hệ Chư Hầu',
            badgeText: isVassal
              ? `Đang Làm Chư Hầu (-${tributePct}%)`
              : `${myVassals.length} Chư Hầu (+15%)`,
            badgeTone: isVassal ? 'cinnabar' : 'jade',
          },
          isVassal
            ? el(
                'div',
                { className: 'panel-stack-inner' },
                makeNoticeBanner(
                  `Thành của bạn đang là Chư Hầu dưới quyền ${overlordName} (cống nạp ${tributePct}% sản lượng Tri Linh).${rebelRemMs > 0 ? ` Có thể Khởi Nghĩa sau ${formatDurationMs(rebelRemMs)}.` : ''}`,
                  'danger',
                ),
                el(
                  'div',
                  { className: 'panel-btn-row' },
                  el('button', {
                    type: 'button',
                    className: 'panel-btn panel-btn--danger panel-btn--sm',
                    disabled: !canRebelNow,
                    dataset: { action: 'vassal-rebel' },
                    text: canRebelNow
                      ? `Khởi Nghĩa Chống ${overlordName}`
                      : `Khóa Chư Hầu (${rebelRemMs > 0 ? formatDurationMs(rebelRemMs) : '5 Ngày'})`,
                    onClick: async () => {
                      if (!canRebelNow) return;
                      const res = await ctx.onAction?.('vassal_rebel', {});
                      if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
                      render();
                    },
                  }),
                ),
              )
            : null,
          myVassals.length > 0
            ? el(
                'div',
                { className: 'queue-list' },
                ...myVassals.map((v) => el(
                  'div',
                  { className: 'queue-row' },
                  el('div', { className: 'queue-row-head' },
                    el('strong', { className: 'queue-row-title', text: `${v.ownerName || 'Chư Hầu'} • ${v.citadelName || 'Thành'}` }),
                    el('span', { className: 'status-tag status-tag--jade tnum', text: `+${v.tributePct ?? 15}% TL` }),
                  ),
                  el('div', { className: 'queue-row-actions' },
                    el('span', { className: 'ctrl-hint tnum', text: Number.isFinite(Number(v.q)) ? `Tọa độ (${v.q}, ${v.r})` : 'Chư Hầu trực thuộc' }),
                    Number.isFinite(Number(v.q)) && Number.isFinite(Number(v.r))
                      ? el('button', {
                          type: 'button',
                          className: 'entity-mini-btn',
                          text: 'Xem Map',
                          onClick: () => ctx.onAction?.('focus_hex', { q: Number(v.q), r: Number(v.r), zoom: 20 }),
                        })
                      : null,
                  ),
                )),
              )
            : null,
        )
      : null;

    const battleReports = Array.isArray(state.battleReports) ? state.battleReports : [];
    const incomingHostiles = Array.isArray(state.incomingHostileMarches) ? state.incomingHostileMarches : [];
    const renderBattleReportNode = (br) => {
      const rType = String(br.type || br.kind || 'siege');
      const badgeLabel = rType === 'bandit_ambush'
        ? 'Sơn Tặc'
        : (rType === 'pet_skirmish' || rType === 'pet_permadeath')
          ? 'Linh Thú'
          : 'Công Thành';
      const badgeTone = rType === 'pet_permadeath' || rType === 'bandit_ambush'
        ? 'cinnabar'
        : (br.attackerWon === false ? 'gold' : 'jade');
      const titleText = br.title
        || (rType === 'pet_permadeath'
          ? `SINH TỬ: ${br.petName || 'Linh Thú'} tử trận trước ${br.defenderName || 'Địch'}`
          : rType === 'pet_skirmish'
            ? `Giao Tranh Linh Thú: ${br.petName || 'Linh Thú'} (${br.petOutcome || 'Hoàn tất'})`
            : rType === 'bandit_ambush'
              ? `Sơn Tặc Phục Kích Đoàn Thương`
              : `${br.attackerName || 'Công'} vs ${br.defenderName || 'Thủ'}: ${br.attackerWon ? 'THẮNG' : 'THẤT BẠI'}`);

      const detailLines = [];
      if (br.summary) detailLines.push(el('p', { className: 'battle-report-summary', text: br.summary }));
      const atkBagStr = formatUnitBagSummary(br.attackerUnits);
      const defBagStr = formatUnitBagSummary(br.defenderUnits);
      if (atkBagStr) detailLines.push(el('div', { className: 'battle-report-line tnum', text: `Lực lượng Công: ${atkBagStr}` }));
      if (defBagStr) detailLines.push(el('div', { className: 'battle-report-line tnum', text: `Lực lượng Thủ: ${defBagStr}` }));

      const atkLoss = typeof br.attackerLosses === 'object' ? formatUnitBagSummary(br.attackerLosses) : (br.attackerLosses != null ? `${formatViNumber(br.attackerLosses)} lính` : null);
      const defLoss = typeof br.defenderLosses === 'object' ? formatUnitBagSummary(br.defenderLosses) : (br.defenderLosses != null ? `${formatViNumber(br.defenderLosses)} lính` : null);
      if (atkLoss || defLoss) {
        detailLines.push(el('div', {
          className: 'battle-report-line tnum',
          text: `Tổn thất: Công ${atkLoss || '0'} • Thủ ${defLoss || '0'}`,
        }));
      }
      const capturedTl = Number(br.spoilsCapturedTl ?? br.netSpoils ?? 0);
      const burnedTl = Number(br.spoilsBurnedTl ?? 0);
      if (capturedTl > 0 || burnedTl > 0) {
        detailLines.push(el('div', {
          className: 'battle-report-line battle-report-line--gold tnum',
          text: `Chiến lợi phẩm: Thu +${formatViNumber(capturedTl)} TL${burnedTl > 0 ? ` • Đốt cháy 60%: ${formatViNumber(burnedTl)} TL` : ''}`,
        }));
      }
      if (Number(br.stolenTl || 0) > 0) {
        detailLines.push(el('div', {
          className: 'battle-report-line battle-report-line--danger tnum',
          text: `Bị Sơn Tặc cướp mất: -${formatViNumber(br.stolenTl)} TL`,
        }));
      }
      if (br.vassalized) {
        detailLines.push(el('div', {
          className: 'battle-report-line battle-report-line--gold',
          text: 'Kết quả chính trị: Đã thu phục làm Chư Hầu (+15% cống nạp)!',
        }));
      }
      if (br.petName || br.petOutcome || rType === 'pet_permadeath') {
        detailLines.push(el('div', {
          className: 'battle-report-line tnum',
          text: br.petOutcome
            ? `Linh Thú ${br.petName || ''}: ${br.petOutcome}`
            : `Bảo toàn Chuyên Vũ Cứu Cực (${(br.preservedSignatures || []).length}) + Ví Bé ${formatViNumber(br.refundedWalletLt || 0)} LT`,
        }));
      }

      return el(
        'details',
        { className: 'battle-report-details' },
        el(
          'summary',
          { className: 'battle-report-head' },
          el('span', { className: `status-tag status-tag--${badgeTone}`, text: badgeLabel }),
          el('strong', { className: 'queue-row-title', text: titleText }),
        ),
        el('div', { className: 'battle-report-body' }, ...detailLines),
      );
    };

    const warStatusCard = (battleReports.length > 0 || incomingHostiles.length > 0)
      ? makePanelCard(
          {
            eyebrow: 'RADAR & CHIẾN BÁO CHI TIẾT',
            title: 'Tình Báo Chiến Trường',
            badgeText: incomingHostiles.length > 0
              ? `${incomingHostiles.length} Địch Tới Gần`
              : `${battleReports.length} Chiến Báo`,
            badgeTone: incomingHostiles.length > 0 ? 'cinnabar' : 'gold',
          },
          incomingHostiles.length > 0
            ? makeNoticeBanner(`CẢNH BÁO RADAR: Phát hiện ${incomingHostiles.length} đoàn quân địch đang tiến công Thành Chính!`, 'danger')
            : null,
          battleReports.length > 0
            ? el('div', { className: 'queue-list' }, ...battleReports.slice(0, 8).map(renderBattleReportNode))
            : null,
        )
      : null;

    const nodes = [];
    if (notice) nodes.push(makeNoticeBanner(notice.message, notice.tone));
    if (warStatusCard) nodes.push(warStatusCard);
    if (vassalCard) nodes.push(vassalCard);
    if (woundedCard) nodes.push(woundedCard);
    if (quickModalRow) nodes.push(quickModalRow);
    if (activeMarchesCard) nodes.push(activeMarchesCard);
    if (recruitQueueCard) nodes.push(recruitQueueCard);
    nodes.push(composerCard, logisticsCard, petsCard);
    containerEl.replaceChildren(el('div', { className: 'panel-stack' }, ...nodes));
  }

  render();

  return {
    selectOriginOutpost(outpostId) {
      applyOriginSelection(outpostId, { notifyParent: false });
    },
    getSelectedOriginOutpostId() {
      return selectedOriginOutpostId || null;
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
