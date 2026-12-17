/**
 * sumi-realm/src/panels/dispatchModal.js
 * Centered Tactical Dispatch Modal for selecting free troops, Xe Thồ / Linh Chu,
 * live Lương Thực / Nước Sạch sliders, tactical warnings, and shield-break confirmation
 * before launching March, Siege, Scout, Mine Harvest, or Regional Trade Caravan missions.
 */

import {
  BIOMES_DATA,
  CAPITAL_Q,
  CAPITAL_R,
  OUTPOST_CONSTANTS,
  OUTPOST_SPECIALTIES,
  RAW_ID_TO_CODEX_ID,
  hexDistance,
  isInsideNoBaseCore,
} from '../mapEngine.js?v=302';
import {
  MAX_WAGONS,
  UNITS_DATA,
  buildOriginBaseOptions,
  computeMarchPreview,
  formatSurvivalDuration,
  resolveOriginStock,
} from './marchPanel.js?v=302';
import {
  el,
  formatPaceVi,
  formatViNumber,
  makeMetricTile,
  makeNoticeBanner,
  makeSpriteThumb,
  setChildren,
  setStatusBadge,
} from './panelDom.js?v=302';

const MISSION_META = Object.freeze({
  march: {
    eyebrow: 'XUẤT QUÂN HÀNH QUÂN',
    badgeTone: 'jade',
    ctaVerb: 'Xuất Quân',
    roundTrip: false,
  },
  attack: {
    eyebrow: 'CÔNG THÀNH & CHINH PHẠT',
    badgeTone: 'cinnabar',
    ctaVerb: 'Xuất Quân Công Thành',
    roundTrip: false,
  },
  siege: {
    eyebrow: 'CÔNG THÀNH & CHINH PHẠT',
    badgeTone: 'cinnabar',
    ctaVerb: 'Xuất Quân Công Thành',
    roundTrip: false,
  },
  scout: {
    eyebrow: 'TRINH SÁT MỞ SƯƠNG MÙ',
    badgeTone: 'azure',
    ctaVerb: 'Cử Quân Trinh Sát',
    roundTrip: false,
  },
  harvest: {
    eyebrow: 'CỬ DÂN CÔNG KHAI THÁC MỎ',
    badgeTone: 'jade',
    ctaVerb: 'Cử Dân Công Khai Thác',
    roundTrip: true,
  },
  trade: {
    eyebrow: 'CỬ ĐOÀN THƯƠNG GIAO DỊCH',
    badgeTone: 'gold',
    ctaVerb: 'Xuất Phát Đoàn Thương',
    roundTrip: true,
  },
  found_outpost: {
    eyebrow: 'ĐOÀN KHAI HOANG LẬP TIỀN ĐỒN',
    badgeTone: 'jade',
    ctaVerb: 'Cử Đoàn Lập Tiền Đồn',
    roundTrip: false,
  },
  supply_convoy: {
    eyebrow: 'ĐOÀN TIẾP TẾ HẬU CẦN',
    badgeTone: 'gold',
    ctaVerb: 'Cử Đoàn Tiếp Tế',
    roundTrip: false,
  },
  garrison_transfer: {
    eyebrow: 'ĐIỀU QUÂN ĐỒN TRÚ TIỀN ĐỒN',
    badgeTone: 'azure',
    ctaVerb: 'Điều Quân Đồn Trú',
    roundTrip: false,
  },
});

function formatEtaShort(minutes) {
  const mins = Math.max(0, Number(minutes) || 0);
  if (mins <= 0.1) return '0p';
  if (mins < 1) return `${Math.max(15, Math.round(mins * 60))}s`;
  if (mins < 60) return `${Math.round(mins)}p`;
  let h = Math.floor(mins / 60);
  let m = Math.round(mins % 60);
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

function clampInt(val, min, max) {
  const n = Math.floor(Number(val));
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function roundHalf(val) {
  return Math.round(Math.max(0, Number(val) || 0) * 2) / 2;
}

export function mountDispatchModal(backdropEl, ctx = {}) {
  if (!backdropEl) {
    return { open() {}, close() {}, isOpen() { return false; }, destroy() {} };
  }

  let destroyed = false;
  let openFlag = false;
  let submitting = false;
  let currentReq = null;
  let onSubmitCb = null;
  let selectedUnits = {};
  let selectedFromOutpostId = '';
  let selectedToOutpostId = '';
  let selectedSpecialty = 'farm_estate';
  let outpostNameInputVal = '';
  let convoyFoodQty = 100;
  let convoyWaterQty = 60;
  let convoyTransferRaw = false;
  let wagonsCount = 0;
  let isRiverBoat = false;
  let foodTons = 0;
  let waterTons = 0;
  let foodManual = false;
  let waterManual = false;
  let confirmBreakShieldChecked = false;
  let errorMsg = null;

  function getLiveState() {
    return typeof ctx.getState === 'function' ? (ctx.getState() || {}) : (ctx.state || {});
  }

  function getFreeStock(state) {
    return resolveOriginStock(state, selectedFromOutpostId || null);
  }

  function syncDefaultSupplies(state) {
    const stock = getFreeStock(state);
    const totalSel = Object.values(selectedUnits).reduce((s, n) => s + Math.max(0, Math.floor(Number(n || 0))), 0);
    const foodCap = totalSel;
    const waterCap = Number((totalSel * 0.1).toFixed(2));
    if (!foodManual) {
      foodTons = Math.min(foodCap, stock.ownedFood);
    } else {
      foodTons = Math.min(foodTons, foodCap);
    }
    if (!waterManual) {
      waterTons = Math.min(waterCap, stock.ownedWater);
    } else {
      waterTons = Math.min(waterTons, waterCap);
    }
    waterTons = Math.min(waterCap, roundHalf(waterTons));
  }

  function seedDefaultSelection(req, state) {
    const mission = req?.missionType || 'march';
    selectedFromOutpostId = mission === 'found_outpost' ? '' : String(req?.fromOutpostId || '').trim();
    selectedToOutpostId = String(req?.toOutpostId || '').trim();
    selectedSpecialty = Object.hasOwn(OUTPOST_SPECIALTIES, String(req?.specialty || ''))
      ? String(req.specialty)
      : 'farm_estate';
    const nextIdx = (Array.isArray(state.outposts) ? state.outposts.length : 0) + 1;
    outpostNameInputVal = String(req?.name || `${OUTPOST_SPECIALTIES[selectedSpecialty].shortName} #${nextIdx}`);

    const stock = getFreeStock(state);
    const { freeUnits, freeWagons } = stock;
    const stage = clampInt(state.currentStage || 1, 1, 4);
    selectedUnits = {};
    for (const u of UNITS_DATA) selectedUnits[u.id] = 0;
    wagonsCount = 0;
    isRiverBoat = false;
    foodManual = false;
    waterManual = false;
    confirmBreakShieldChecked = false;
    convoyFoodQty = stock.ownedFood > 0 ? Math.max(1, Math.min(100, Math.floor(stock.ownedFood * 0.5))) : 0;
    convoyWaterQty = Math.floor(stock.ownedWater) > 0 ? Math.max(1, Math.min(60, Math.floor(stock.ownedWater * 0.5))) : 0;
    convoyTransferRaw = Boolean(stock.isOutpost && stock.rawTotal > 0);

    if (mission === 'found_outpost') {
      selectedUnits.worker = Math.min(Math.max(OUTPOST_CONSTANTS.MIN_FOUNDING_WORKERS, 10), freeUnits.worker || 0);
    } else if (mission === 'supply_convoy') {
      if ((freeUnits.worker || 0) > 0) selectedUnits.worker = Math.min(10, freeUnits.worker);
      else if ((freeUnits.infantry || 0) > 0) selectedUnits.infantry = Math.min(10, freeUnits.infantry);
      else if ((freeUnits.cavalry || 0) > 0) selectedUnits.cavalry = Math.min(10, freeUnits.cavalry);
    } else if (mission === 'garrison_transfer') {
      for (const uid of ['infantry', 'cavalry', 'archer', 'shield', 'worker']) {
        if ((freeUnits[uid] || 0) > 0) {
          selectedUnits[uid] = Math.min(30, freeUnits[uid]);
          break;
        }
      }
    } else if (mission === 'harvest') {
      selectedUnits.worker = Math.min(100, freeUnits.worker || 0);
    } else if (mission === 'trade') {
      const qty = Math.max(1, Math.floor(Number(req?.tradeInfo?.qty || 10)));
      const minSafeEscort = Math.max(5, Math.ceil(qty / 5));
      let escortRem = minSafeEscort;
      for (const uid of ['cavalry', 'infantry', 'archer', 'shield']) {
        if (escortRem <= 0) break;
        const take = Math.min(escortRem, freeUnits[uid] || 0);
        selectedUnits[uid] = take;
        escortRem -= take;
      }
      let curTotal = Object.values(selectedUnits).reduce((s, n) => s + n, 0);
      if (curTotal < qty && freeWagons > 0) {
        wagonsCount = Math.min(MAX_WAGONS, freeWagons, Math.ceil((qty - curTotal) / 100));
      }
      if (curTotal + wagonsCount * 100 < qty) {
        const needMore = qty - (curTotal + wagonsCount * 100);
        for (const uid of ['worker', 'infantry', 'cavalry', 'archer', 'shield']) {
          const left = Math.max(0, (freeUnits[uid] || 0) - (selectedUnits[uid] || 0));
          if (left <= 0) continue;
          const add = Math.min(left, needMore);
          selectedUnits[uid] += add;
          curTotal += add;
          if (curTotal + wagonsCount * 100 >= qty) break;
        }
      }
      if (curTotal === 0) {
        for (const u of UNITS_DATA) {
          if (stage >= u.unlockStage && (freeUnits[u.id] || 0) > 0) {
            selectedUnits[u.id] = Math.min(20, freeUnits[u.id]);
            break;
          }
        }
      }
    } else if (mission === 'scout') {
      if ((freeUnits.scout || 0) > 0) selectedUnits.scout = Math.min(20, freeUnits.scout);
      else if ((freeUnits.cavalry || 0) > 0) selectedUnits.cavalry = Math.min(20, freeUnits.cavalry);
      else if ((freeUnits.infantry || 0) > 0) selectedUnits.infantry = Math.min(20, freeUnits.infantry);
    } else {
      for (const uid of ['infantry', 'cavalry', 'archer', 'shield', 'scout', 'worker']) {
        if ((freeUnits[uid] || 0) > 0) {
          selectedUnits[uid] = Math.min(100, freeUnits[uid]);
          break;
        }
      }
    }
    syncDefaultSupplies(state);
  }

  function close() {
    openFlag = false;
    submitting = false;
    currentReq = null;
    onSubmitCb = null;
    errorMsg = null;
    backdropEl.hidden = true;
    backdropEl.replaceChildren();
  }

  function buildModalDom() {
    if (destroyed || !openFlag || !currentReq) return;
    const state = getLiveState();
    const stock = getFreeStock(state);
    const stage = clampInt(state.currentStage || 1, 1, 4);
    const mission = currentReq.missionType || 'march';
    const isSiegeMission = mission === 'attack' || mission === 'siege';
    const isFoundOutpost = mission === 'found_outpost';
    const isSupplyConvoy = mission === 'supply_convoy';
    const isConvoyMission = isSupplyConvoy || mission === 'garrison_transfer';
    const meta = MISSION_META[mission] || MISSION_META.march;
    const shieldMs = Math.max(0, Number(state.newbieShieldRemainingMs || 0));
    const needsShieldConfirm = isSiegeMission && shieldMs > 0;

    const originOptions = buildOriginBaseOptions(state);
    if (selectedFromOutpostId && !originOptions.some((o) => o.id === selectedFromOutpostId)) {
      selectedFromOutpostId = '';
    }
    const origin = stock.origin;
    const target = currentReq.target || state.selectedHex || { q: 308, r: 459 };
    const dist = hexDistance(origin.q, origin.r, Number(target.q), Number(target.r));
    const targetBiome = BIOMES_DATA[Number(target.biomeId ?? 1)] || BIOMES_DATA[1];
    const tradeQty = mission === 'trade' ? Math.max(1, Math.floor(Number(currentReq.tradeInfo?.qty || 1))) : 0;
    const isTargetInCore = isInsideNoBaseCore(Number(target.q), Number(target.r))
      && hexDistance(Number(target.q), Number(target.r), CAPITAL_Q, CAPITAL_R) > OUTPOST_CONSTANTS.MIN_CAPITAL_CENTER_DISTANCE;
    const miningCampBonusActive = mission === 'harvest'
      && stock.isOutpost
      && stock.outpost?.specialty === 'mining_camp'
      && dist <= OUTPOST_CONSTANTS.MINING_CAMP_HARVEST_RADIUS;

    const originSelectEl = (!isFoundOutpost && mission !== 'trade')
      ? el(
          'select',
          {
            id: 'dispatchOriginSelect',
            className: 'panel-select',
            dataset: { field: 'origin-base' },
            ariaLabel: 'Chọn căn cứ xuất quân (Thành Chính hoặc Tiền Đồn)',
            onChange: (ev) => {
              selectedFromOutpostId = String(ev.target.value || '');
              const nextStock = getFreeStock(getLiveState());
              for (const u of UNITS_DATA) {
                selectedUnits[u.id] = Math.min(selectedUnits[u.id] || 0, nextStock.freeUnits[u.id] || 0);
              }
              const sum = Object.values(selectedUnits).reduce((s, n) => s + Number(n || 0), 0);
              if (sum === 0) {
                const prefOrder = mission === 'harvest'
                  ? ['worker']
                  : (mission === 'scout' ? ['scout', 'cavalry', 'infantry'] : ['infantry', 'cavalry', 'archer', 'shield', 'scout', 'worker']);
                for (const uid of prefOrder) {
                  if ((nextStock.freeUnits[uid] || 0) > 0) {
                    selectedUnits[uid] = Math.min(50, nextStock.freeUnits[uid]);
                    break;
                  }
                }
              }
              foodManual = false;
              waterManual = false;
              convoyFoodQty = nextStock.ownedFood > 0 ? Math.max(1, Math.min(100, Math.floor(nextStock.ownedFood * 0.5))) : 0;
              convoyWaterQty = Math.floor(nextStock.ownedWater) > 0 ? Math.max(1, Math.min(60, Math.floor(nextStock.ownedWater * 0.5))) : 0;
              convoyTransferRaw = Boolean(nextStock.isOutpost && nextStock.rawTotal > 0);
              syncDefaultSupplies(getLiveState());
              buildModalDom();
            },
          },
          ...originOptions.map((opt) => el('option', {
            value: opt.id,
            selected: opt.id === selectedFromOutpostId ? 'selected' : null,
            text: opt.label,
          })),
        )
      : null;
    if (originSelectEl) originSelectEl.value = selectedFromOutpostId;

    const originControlRow = originSelectEl
      ? el(
          'div',
          { className: 'dispatch-origin-bar' },
          el('label', { className: 'field-label', for: 'dispatchOriginSelect', text: 'Xuất quân từ:' }),
          originSelectEl,
        )
      : null;

    const foundSpecialtySlot = isFoundOutpost
      ? el(
          'div',
          { className: 'dispatch-outpost-setup' },
          el('span', { className: 'insp-section-title', text: 'Chọn Chuyên Hóa Tiền Đồn' }),
          el(
            'div',
            { className: 'outpost-spec-grid', role: 'group', ariaLabel: 'Chọn chuyên hóa Tiền Đồn' },
            ...Object.values(OUTPOST_SPECIALTIES).map((sp) => el(
              'button',
              {
                type: 'button',
                className: `outpost-spec-btn${selectedSpecialty === sp.id ? ' is-active' : ''}`,
                dataset: { foundSpecialty: sp.id },
                ariaPressed: String(selectedSpecialty === sp.id),
                onClick: () => {
                  const prevSpec = OUTPOST_SPECIALTIES[selectedSpecialty];
                  selectedSpecialty = sp.id;
                  if (!outpostNameInputVal || outpostNameInputVal.startsWith(prevSpec?.shortName || '')) {
                    const idx = (Array.isArray(state.outposts) ? state.outposts.length : 0) + 1;
                    outpostNameInputVal = `${sp.shortName} #${idx}`;
                  }
                  buildModalDom();
                },
              },
              makeSpriteThumb(sp.codexId, sp.name, { size: 28, fallbackCodexId: sp.fallbackCodexId }),
              el(
                'div',
                { className: 'outpost-spec-copy' },
                el('strong', { text: sp.shortName }),
                el('span', { text: sp.buffSummary }),
              ),
            )),
          ),
          el(
            'div',
            { className: 'field-group' },
            el('label', { className: 'field-label', for: 'dispatchOutpostName', text: 'Tên Tiền Đồn (tùy chọn)' }),
            el('input', {
              type: 'text',
              id: 'dispatchOutpostName',
              className: 'panel-input',
              maxlength: '48',
              value: outpostNameInputVal,
              placeholder: 'Ví dụ: Đồn Điền Giang Châu',
              onInput: (ev) => { outpostNameInputVal = String(ev.target.value || ''); },
            }),
          ),
        )
      : null;

    const convoySummaryEl = isSupplyConvoy
      ? el('span', { className: 'ctrl-hint tnum', text: '' })
      : null;

    const convoyCargoBox = isSupplyConvoy
      ? el(
          'div',
          { className: 'dispatch-supplies-box' },
          el('span', { className: 'insp-section-title', text: 'Hàng Hóa & Lương Nước Tiếp Tế' }),
          el(
            'div',
            { className: 'outpost-inline-inputs tnum' },
            el(
              'label',
              { className: 'outpost-mini-field' },
              el('span', { text: `Lương chuyển (≤${formatViNumber(stock.ownedFood)}t)` }),
              el('input', {
                type: 'number',
                id: 'convoyFoodInput',
                className: 'panel-input panel-input--compact tnum',
                min: '0',
                max: String(stock.ownedFood),
                step: '10',
                value: String(convoyFoodQty),
                onInput: (ev) => {
                  convoyFoodQty = Math.max(0, Math.floor(Number(ev.target.value) || 0));
                  refreshModalLive();
                },
              }),
            ),
            el(
              'label',
              { className: 'outpost-mini-field' },
              el('span', { text: `Nước chuyển (≤${formatViNumber(Math.floor(stock.ownedWater))}t)` }),
              el('input', {
                type: 'number',
                id: 'convoyWaterInput',
                className: 'panel-input panel-input--compact tnum',
                min: '0',
                max: String(Math.floor(stock.ownedWater)),
                step: '10',
                value: String(convoyWaterQty),
                onInput: (ev) => {
                  convoyWaterQty = Math.max(0, Math.floor(Number(ev.target.value) || 0));
                  refreshModalLive();
                },
              }),
            ),
          ),
          stock.isOutpost && stock.rawTotal > 0
            ? el(
                'label',
                { className: 'check-row', for: 'convoyTransferRawCheck' },
                el('input', {
                  type: 'checkbox',
                  id: 'convoyTransferRawCheck',
                  checked: convoyTransferRaw,
                  onChange: (ev) => {
                    convoyTransferRaw = Boolean(ev.target.checked);
                    refreshModalLive();
                  },
                }),
                el('span', { text: `Chuyển kèm ${formatViNumber(stock.rawTotal)} nguyên liệu thô về Thành Chính` }),
              )
            : null,
          convoySummaryEl,
        )
      : null;

    const missionContextSlot = el('div', { className: 'panel-stack-inner' });
    const stackCountBadge = el('span', { className: 'coord-badge tnum', text: '0 Quân • 0 Ô' });
    const wagonCountText = el('span', { text: '' });
    const wagonMinusBtn = el('button', {
      type: 'button',
      className: 'dispatch-step-btn',
      text: '-',
      onClick: () => {
        wagonsCount = Math.max(0, wagonsCount - 1);
        refreshModalLive();
      },
    });
    const wagonPlusBtn = el('button', {
      type: 'button',
      className: 'dispatch-step-btn',
      text: '+',
      onClick: () => {
        wagonsCount = Math.min(MAX_WAGONS, stock.freeWagons, wagonsCount + 1);
        refreshModalLive();
      },
    });
    const boatBtn = el('button', {
      type: 'button',
      className: 'dispatch-step-btn',
      disabled: stage < 2 || stock.freeBoats <= 0,
      onClick: () => {
        isRiverBoat = !isRiverBoat;
        if (isRiverBoat) wagonsCount = 0;
        refreshModalLive();
      },
    });

    const foodReadout = el('strong', { className: 'tnum', text: '0/0t' });
    const waterReadout = el('strong', { className: 'tnum', text: '0/0t' });
    const survivalBadge = el('span', { className: 'status-tag status-tag--jade tnum', text: 'An Toàn' });

    const foodSlider = el('input', {
      type: 'range',
      className: 'panel-range',
      min: '0',
      max: '0',
      step: '1',
      value: String(foodTons),
      ariaLabel: 'Lương Thực mang theo khi xuất quân',
      onInput: (ev) => {
        foodManual = true;
        foodTons = Math.max(0, Math.floor(Number(ev.target.value) || 0));
        refreshModalLive();
      },
    });
    const waterSlider = el('input', {
      type: 'range',
      className: 'panel-range',
      min: '0',
      max: '0',
      step: '0.5',
      value: String(waterTons),
      ariaLabel: 'Nước Sạch mang theo khi xuất quân',
      onInput: (ev) => {
        waterManual = true;
        waterTons = roundHalf(ev.target.value);
        refreshModalLive();
      },
    });

    const shieldCheckbox = needsShieldConfirm
      ? el('input', {
          type: 'checkbox',
          id: 'dispatchBreakShieldCheck',
          checked: confirmBreakShieldChecked,
          onChange: (ev) => {
            confirmBreakShieldChecked = Boolean(ev.target.checked);
            refreshModalLive();
          },
        })
      : null;

    const shieldConfirmRow = needsShieldConfirm
      ? el(
          'label',
          { className: 'check-row', for: 'dispatchBreakShieldCheck' },
          shieldCheckbox,
          el('span', { text: 'Tôi xác nhận tự động hủy Khiên Tân Thủ 5 ngày để tiến hành Công Thành!' }),
        )
      : null;

    const summaryStripSlot = el('div', { className: 'dispatch-summary-strip tnum' });
    const warningsSlot = el('div', { className: 'panel-stack-inner' });
    const submitBtn = el('button', {
      type: 'button',
      className: `panel-btn ${isSiegeMission ? 'panel-btn--danger' : (mission === 'trade' ? 'panel-btn--gold' : 'panel-btn--jade')}`,
      dataset: { action: 'dispatch-confirm' },
      text: meta.ctaVerb,
    });

    const unitUiMap = new Map();
    const unitCards = UNITS_DATA.filter((u) => stage >= u.unlockStage).map((u) => {
      const freeQty = stock.freeUnits[u.id] || 0;
      const totalQty = stock.totalUnits[u.id] || 0;
      const curVal = clampInt(selectedUnits[u.id] || 0, 0, Math.max(freeQty, 0));
      selectedUnits[u.id] = curVal;

      const inputNode = el('input', {
        type: 'number',
        className: 'panel-input panel-input--compact tnum',
        min: '0',
        max: String(freeQty),
        value: String(curVal),
        disabled: freeQty <= 0,
        ariaLabel: `Chọn số lượng ${u.name}`,
      });
      const minusBtn = el('button', { type: 'button', className: 'dispatch-step-btn', text: '-10' });
      const plusBtn = el('button', { type: 'button', className: 'dispatch-step-btn', text: '+10' });
      const maxBtn = el('button', { type: 'button', className: 'dispatch-step-btn dispatch-step-btn--max', text: 'Max' });

      const cardEl = el(
        'div',
        { className: `dispatch-unit-card${curVal > 0 ? ' is-selected' : ''}${freeQty <= 0 ? ' is-empty' : ''}` },
        el(
          'div',
          { className: 'dispatch-unit-head' },
          makeSpriteThumb(u.codexId, u.name, { size: 28 }),
          el(
            'div',
            { className: 'dispatch-unit-meta' },
            el('strong', { text: u.name }),
            el('span', {
              className: 'tnum',
              text: `${formatPaceVi(u.basePaceMin, 2)}p/ô • ATK ${u.atk}/DEF ${u.def}`,
            }),
          ),
          el('span', {
            className: `unit-owned-pill tnum${freeQty > 0 ? ' is-ready' : ' is-empty'}`,
            text: freeQty < totalQty ? `Rảnh ${freeQty}/${totalQty}` : `Có: ${freeQty}`,
          }),
        ),
        el('div', { className: 'dispatch-stepper tnum' }, minusBtn, inputNode, plusBtn, maxBtn),
      );

      const applyUnitVal = (nextVal, updateInput = true) => {
        const clamped = clampInt(nextVal, 0, freeQty);
        selectedUnits[u.id] = clamped;
        if (updateInput) inputNode.value = String(clamped);
        errorMsg = null;
        syncDefaultSupplies(getLiveState());
        refreshModalLive();
      };

      minusBtn.addEventListener('click', () => applyUnitVal((selectedUnits[u.id] || 0) - 10, true));
      plusBtn.addEventListener('click', () => applyUnitVal((selectedUnits[u.id] || 0) + 10, true));
      maxBtn.addEventListener('click', () => applyUnitVal(Math.min(100, freeQty), true));
      inputNode.addEventListener('input', (ev) => applyUnitVal(ev.target.value, false));
      inputNode.addEventListener('change', (ev) => applyUnitVal(ev.target.value, true));

      unitUiMap.set(u.id, { cardEl, inputNode, minusBtn, plusBtn, maxBtn, freeQty });
      return cardEl;
    });

    let latestPreview = null;
    let latestCanSubmit = false;

    function refreshModalLive() {
      const liveState = getLiveState();
      const liveStock = getFreeStock(liveState);
      const totalSel = Object.values(selectedUnits).reduce((s, n) => s + Math.max(0, Number(n || 0)), 0);
      const combatEscortCount = Object.entries(selectedUnits)
        .filter(([k]) => k !== 'worker')
        .reduce((s, [, n]) => s + Math.max(0, Number(n || 0)), 0);
      const workersSel = Math.max(0, Math.floor(Number(selectedUnits.worker || 0)));

      const foodCap = totalSel;
      const waterCap = Number((totalSel * 0.1).toFixed(2));
      foodTons = Math.max(0, Math.min(foodCap, foodTons));
      waterTons = Math.max(0, Math.min(waterCap, roundHalf(waterTons)));

      const preview = computeMarchPreview({
        origin,
        target,
        units: selectedUnits,
        eliteTrainLv: Number(liveState.armyTrainLv || 0),
        wagonsCount,
        isRiverBoat,
        foodTons,
        waterTons,
        tradeTons: tradeQty,
        biomeId: targetBiome.id,
        season: liveState.season || 'spring',
        timeOfDay: liveState.timeOfDay || 'day',
        currentStage: stage,
      });
      latestPreview = preview;

      for (const [uid, ui] of unitUiMap.entries()) {
        const val = clampInt(selectedUnits[uid] || 0, 0, ui.freeQty);
        ui.cardEl.classList.toggle('is-selected', val > 0);
        ui.minusBtn.disabled = val <= 0;
        ui.plusBtn.disabled = val >= ui.freeQty;
        ui.maxBtn.disabled = ui.freeQty <= 0 || val === Math.min(100, ui.freeQty);
      }

      stackCountBadge.textContent = `${totalSel} Quân • ${preview.requiredHexStacks} Ô`;
      wagonCountText.textContent = `Xe Thồ (+100t/xe): ${wagonsCount}/${liveStock.freeWagons}`;
      wagonMinusBtn.disabled = isRiverBoat || wagonsCount <= 0;
      wagonPlusBtn.disabled = isRiverBoat || wagonsCount >= Math.min(MAX_WAGONS, liveStock.freeWagons);
      boatBtn.className = `dispatch-step-btn${isRiverBoat ? ' is-active' : ''}`;
      boatBtn.textContent = stage < 2 ? 'Linh Chu (Stage 2)' : `Linh Chu (${liveStock.freeBoats}): ${isRiverBoat ? 'BẬT' : 'TẮT'}`;

      foodSlider.max = String(Math.max(0, foodCap));
      foodSlider.setAttribute('max', String(Math.max(0, foodCap)));
      foodSlider.value = String(foodTons);
      waterSlider.max = String(Math.max(0, waterCap));
      waterSlider.setAttribute('max', String(Math.max(0, waterCap)));
      waterSlider.value = String(waterTons);

      const foodOverStock = !isSupplyConvoy && liveStock.isLive && foodTons > liveStock.ownedFood;
      const waterOverStock = !isSupplyConvoy && liveStock.isLive && waterTons > liveStock.ownedWater;
      const stockLabel = liveStock.isOutpost ? 'kho Tiền Đồn' : 'kho Thành';
      const convoyRawCarried = (isSupplyConvoy && convoyTransferRaw && liveStock.isOutpost) ? liveStock.rawTotal : 0;
      const convoyTotalCargo = convoyFoodQty + convoyWaterQty + convoyRawCarried;
      if (convoySummaryEl) {
        const rawPart = convoyRawCarried > 0 ? ` • ${formatViNumber(convoyRawCarried)} thô` : '';
        convoySummaryEl.textContent = `Tổng hàng tiếp tế: ${formatViNumber(convoyFoodQty)}t Lương • ${formatViNumber(convoyWaterQty)}t Nước${rawPart}`;
      }
      foodReadout.textContent = `${formatViNumber(foodTons, 1)}/${formatViNumber(foodCap, 1)}t (Kho ${formatViNumber(liveStock.ownedFood)}t)`;
      foodReadout.className = foodOverStock ? 'tnum meta-v--danger' : 'tnum';
      waterReadout.textContent = `${formatViNumber(waterTons, 1)}/${formatViNumber(waterCap, 1)}t (Kho ${formatViNumber(liveStock.ownedWater, 1)}t)`;
      waterReadout.className = waterOverStock ? 'tnum meta-v--danger' : 'tnum';

      if (totalSel <= 0) {
        setStatusBadge(survivalBadge, 'Chưa Chọn Quân', 'neutral');
      } else if (foodTons <= 0 || waterTons <= 0) {
        setStatusBadge(survivalBadge, 'Cạn Lương/Nước!', 'cinnabar');
      } else if (preview.willRunOutBeforeEta) {
        setStatusBadge(survivalBadge, `Thiếu Dọc Đường (${formatSurvivalDuration(preview.rationHoursLeft)})`, 'gold');
      } else {
        setStatusBadge(survivalBadge, `An Toàn • Sống ${formatSurvivalDuration(preview.survivalHoursLeft)}`, 'jade');
      }

      const contextNodes = [];
      if (isFoundOutpost) {
        const sp = OUTPOST_SPECIALTIES[selectedSpecialty] || OUTPOST_SPECIALTIES.farm_estate;
        const upkeepDay = isTargetInCore ? Math.round(120 * 1.3) : 120;
        contextNodes.push(
          el(
            'div',
            { className: 'dispatch-mission-box' },
            makeSpriteThumb(sp.codexId, sp.name, { size: 36, fallbackCodexId: sp.fallbackCodexId }),
            el(
              'div',
              { className: 'dispatch-mission-copy' },
              el('strong', { text: `${sp.name} • Đất ${targetBiome.soil} • ${targetBiome.water}` }),
              el('span', {
                className: 'tnum',
                text: `Chi phí lập trại: 1.200 TL + 10 Vật Liệu Tường + 10 Gỗ Đóng Xe + ≥10 Dân Công • Bảo trì: ${upkeepDay} TL/ngày`,
              }),
            ),
          ),
        );
        if (isTargetInCore) {
          contextNodes.push(
            makeNoticeBanner('+30% Bảo trì Lõi 250×250: Vị trí nằm trong lõi trung tâm quanh Đế Đô (156 TL/ngày thay vì 120 TL/ngày).', 'gold'),
          );
        }
      } else if (mission === 'harvest' && currentReq.harvestInfo) {
        const hi = currentReq.harvestInfo;
        const estYield = workersSel * 2;
        contextNodes.push(
          el(
            'div',
            { className: 'dispatch-mission-box' },
            makeSpriteThumb(RAW_ID_TO_CODEX_ID[hi.rawId] || targetBiome.codexId, hi.rawName, { size: 36 }),
            el(
              'div',
              { className: 'dispatch-mission-copy' },
              el('strong', { text: `Khai thác ${hi.rawName} • Dự kiến +${formatViNumber(estYield)} thô` }),
              el('span', {
                text: miningCampBonusActive
                  ? 'Trạm Khai Khoáng ≤ 20 ô: Giảm 25% thời gian khai thác và tự động nhập kho cục bộ Tiền Đồn!'
                  : 'Dân Công hành quân tới mỏ rồi gùi tài nguyên về căn cứ mới nhập kho. Có thể cử thêm quân hộ tống.',
              }),
            ),
          ),
        );
        if (miningCampBonusActive) {
          contextNodes.push(makeNoticeBanner('Trạm Khai Khoáng: -25% thời gian hành quân & khai thác mỏ (≤ 20 ô).', 'jade'));
        }
      } else if (isConvoyMission) {
        contextNodes.push(
          makeNoticeBanner(
            mission === 'garrison_transfer'
              ? 'Quân điều chuyển sẽ đồn trú cố định tại căn cứ đích (tối đa theo sức chứa Tiền Đồn).'
              : 'Đoàn Tiếp Tế chở Lương, Nước và Nguyên Liệu Thô giữa Thành Chính và Tiền Đồn.',
            'jade',
          ),
        );
      } else if (mission === 'trade' && currentReq.tradeInfo) {
        const ti = currentReq.tradeInfo;
        const capOk = preview.tradeCap >= tradeQty;
        const minSafeEscort = Math.max(5, Math.ceil(tradeQty / 5));
        const ambushRiskPct = combatEscortCount >= minSafeEscort
          ? 0
          : (combatEscortCount === 0 ? 45 : Math.max(15, Math.round(35 * (1 - combatEscortCount / minSafeEscort))));
        contextNodes.push(
          el(
            'div',
            { className: 'dispatch-mission-box dispatch-mission-box--gold' },
            makeSpriteThumb('vg_bld_thanh_thuong', ti.cityName, { size: 36 }),
            el(
              'div',
              { className: 'dispatch-mission-copy' },
              el('strong', { text: `Chở ${formatViNumber(tradeQty)} ${ti.itemName} → ${ti.cityName} (+${formatViNumber(ti.totalPureTl)} TL)` }),
              el('span', {
                className: 'tnum',
                text: `Tải trọng Đoàn: ${formatViNumber(preview.tradeCap)} / ${formatViNumber(tradeQty)}t (${capOk ? 'Đủ tải' : 'Thiếu tải — thêm lính hoặc Xe Thồ'}) • Hộ tống: ${combatEscortCount}/${minSafeEscort}`,
              }),
            ),
          ),
        );
        contextNodes.push(
          ambushRiskPct > 0
            ? makeNoticeBanner(`Cảnh báo sơn tặc (${ambushRiskPct}% nguy cơ): Hộ tống ${combatEscortCount}/${minSafeEscort} quân chiến đấu — có thể mất 25% hàng nếu bị phục kích!`, 'gold')
            : makeNoticeBanner(`Hộ tống an toàn (${combatEscortCount}/${minSafeEscort} quân chiến đấu): 0% nguy cơ sơn tặc cướp hàng.`, 'jade'),
        );
      } else if (isSiegeMission) {
        contextNodes.push(
          makeNoticeBanner('Cảnh báo Radar: Xuất quân Công Thành sẽ phát tín hiệu Radar tới Thành địch.', 'gold'),
        );
      }
      setChildren(missionContextSlot, ...contextNodes);

      const effectiveEtaMin = miningCampBonusActive ? preview.etaMinutes * 0.75 : preview.etaMinutes;
      const legLabel = formatEtaShort(effectiveEtaMin);
      const roundTripLabel = formatEtaShort(effectiveEtaMin * 2);
      setChildren(
        summaryStripSlot,
        makeMetricTile('Tốc Độ Đoàn', `${formatPaceVi(preview.effectivePaceMinPerHex, 2)}p/ô`, 'azure'),
        makeMetricTile('EST Lượt Đi', legLabel, 'gold'),
        meta.roundTrip
          ? makeMetricTile('Tổng Khứ Hồi', roundTripLabel, 'jade')
          : makeMetricTile('Tải Trọng Hàng', `${formatViNumber(preview.tradeCap)} tấn`, 'jade'),
      );

      const validationIssues = [];
      if (dist <= 0) validationIssues.push('Điểm đến trùng với điểm xuất phát.');
      if (totalSel <= 0) validationIssues.push('Vui lòng chọn ít nhất 1 binh sĩ để xuất phát.');
      if (isFoundOutpost && workersSel < OUTPOST_CONSTANTS.MIN_FOUNDING_WORKERS) {
        validationIssues.push(`Lập Tiền Đồn yêu cầu tối thiểu ${OUTPOST_CONSTANTS.MIN_FOUNDING_WORKERS} Dân Công Khai Khoáng (đang chọn ${workersSel}).`);
      }
      if (isFoundOutpost && liveStock.isLive) {
        const availTl = Math.floor(Number(liveState.economy?.pureTl || 0)) + Math.floor(Number(liveState.economy?.pvpLootTl || 0));
        if (availTl < OUTPOST_CONSTANTS.FOUNDING_COST_TL) {
          validationIssues.push(`Thiếu Tri Linh lập Tiền Đồn (cần ${formatViNumber(OUTPOST_CONSTANTS.FOUNDING_COST_TL)} TL).`);
        }
        const inv = { ...(liveState.citadel?.inventory_json || {}), ...(liveState.warehouse?.items || {}), ...(liveState.warehouse?.refined || {}) };
        if (Number(inv.ref_19_vat_lieu_tuong || 0) < 10) {
          validationIssues.push('Thiếu Vật Liệu Tường Thành (cần 10) để lập Tiền Đồn.');
        }
        if (Number(inv.ref_21_go_dong_xe || 0) < 10) {
          validationIssues.push('Thiếu Gỗ Đóng Xe & Thuyền (cần 10) để lập Tiền Đồn.');
        }
      }
      if (isSiegeMission && stage < 3) validationIssues.push('Công Thành & Xâm Lược mở khóa ở Stage 3 (Ngày 7+).');
      if (isSiegeMission && combatEscortCount <= 0) validationIssues.push('Công Thành cần ít nhất 1 binh sĩ chiến đấu (không thể chỉ cử Dân Công).');
      if (mission === 'harvest' && workersSel <= 0) validationIssues.push('Nhiệm vụ Khai Thác cần ít nhất 1 Dân Công Khai Khoáng.');
      if (mission === 'harvest' && dist > 24) {
        validationIssues.push(`Mỏ cách điểm xuất phát ${dist} ô (> 24 ô tầm Dân Công). Hãy chọn Tiền Đồn gần hơn!`);
      }
      if (mission === 'trade' && preview.tradeCap < tradeQty) {
        validationIssues.push(`Tải trọng hiện tại (${preview.tradeCap}t) nhỏ hơn lượng hàng (${tradeQty}t). Hãy chọn thêm lính hoặc Xe Thồ!`);
      }
      if (isSupplyConvoy) {
        if (convoyTotalCargo <= 0) {
          validationIssues.push('Đoàn Tiếp Tế cần chở ít nhất 1 tấn Lương, 1 tấn Nước hoặc Nguyên Liệu Thô.');
        }
        if (liveStock.isLive && convoyFoodQty > liveStock.ownedFood) {
          validationIssues.push(`Lương Thực chuyển (${formatViNumber(convoyFoodQty)}t) vượt ${stockLabel} (${formatViNumber(liveStock.ownedFood)}t).`);
        }
        if (liveStock.isLive && convoyWaterQty > Math.floor(liveStock.ownedWater)) {
          validationIssues.push(`Nước Sạch chuyển (${formatViNumber(convoyWaterQty)}t) vượt ${stockLabel} (${formatViNumber(Math.floor(liveStock.ownedWater))}t).`);
        }
      }
      if (foodOverStock) validationIssues.push(`Lương Thực mang theo (${foodTons}t) vượt ${stockLabel} (${liveStock.ownedFood}t).`);
      if (waterOverStock) validationIssues.push(`Nước Sạch mang theo (${waterTons}t) vượt ${stockLabel} (${liveStock.ownedWater}t).`);
      if (needsShieldConfirm && !confirmBreakShieldChecked) {
        validationIssues.push('Cần đánh dấu xác nhận hủy Khiên Tân Thủ 5 ngày trước khi Công Thành.');
      }

      const tacticalNodes = [];
      for (const w of preview.warnings) {
        if (w.code === 'CARGO_OVERLOAD') continue;
        if (isSupplyConvoy && w.code === 'LOW_SUPPLIES_FOR_ETA') continue;
        tacticalNodes.push(makeNoticeBanner(w.message, w.tone));
      }
      if (errorMsg) {
        tacticalNodes.push(makeNoticeBanner(errorMsg, 'danger'));
      } else if (validationIssues.length > 0) {
        tacticalNodes.push(makeNoticeBanner(validationIssues[0], 'danger'));
      }
      setChildren(warningsSlot, ...tacticalNodes);

      latestCanSubmit = !submitting && validationIssues.length === 0;
      submitBtn.disabled = !latestCanSubmit;
      submitBtn.textContent = submitting
        ? 'Đang xuất phát...'
        : meta.roundTrip
          ? `${meta.ctaVerb} (Đi ${legLabel} • Về ${legLabel})`
          : `${meta.ctaVerb} (${totalSel} Quân • ${legLabel})`;
    }

    submitBtn.addEventListener('click', async () => {
      if (!latestCanSubmit || typeof onSubmitCb !== 'function' || !latestPreview) return;
      submitting = true;
      errorMsg = null;
      refreshModalLive();
      try {
        const liveStockNow = getFreeStock(getLiveState());
        const convoyItems = (mission === 'supply_convoy' && convoyTransferRaw && liveStockNow.isOutpost)
          ? { ...liveStockNow.rawItems }
          : {};
        const res = await onSubmitCb({
          missionType: isSiegeMission ? 'siege' : mission,
          confirmBreakShield: isSiegeMission && (confirmBreakShieldChecked || !needsShieldConfirm),
          origin,
          target,
          fromOutpostId: selectedFromOutpostId || null,
          toOutpostId: selectedToOutpostId || null,
          ...(isFoundOutpost ? {
            q: Number(target.q),
            r: Number(target.r),
            specialty: selectedSpecialty,
            name: String(outpostNameInputVal || '').trim() || undefined,
            keepWorkersAtOutpost: true,
          } : {}),
          ...(isConvoyMission ? {
            food: mission === 'supply_convoy' ? convoyFoodQty : 0,
            water: mission === 'supply_convoy' ? convoyWaterQty : 0,
            items: convoyItems,
            stayAtDestination: mission === 'garrison_transfer',
          } : {}),
          units: { ...selectedUnits },
          wagonsCount,
          isRiverBoat,
          useLinhChu: isRiverBoat,
          cargo: { foodTons, waterTons },
          etaMinutes: miningCampBonusActive ? Number((latestPreview.etaMinutes * 0.75).toFixed(2)) : latestPreview.etaMinutes,
          harvestInfo: currentReq.harvestInfo || null,
          tradeInfo: currentReq.tradeInfo || null,
        });
        if (res?.ok === false) {
          submitting = false;
          errorMsg = res.message || 'Không thể xuất quân.';
          refreshModalLive();
          return;
        }
        close();
      } catch (err) {
        submitting = false;
        errorMsg = err?.message || 'Xuất quân thất bại.';
        refreshModalLive();
      }
    });

    const suppliesBlock = el(
      'div',
      { className: 'dispatch-supplies-box' },
      el(
        'div',
        { className: 'dispatch-section-head' },
        el('span', { className: 'insp-section-title', text: 'Lương Thực & Nước Sạch Mang Theo' }),
        survivalBadge,
      ),
      el(
        'div',
        { className: 'dispatch-supply-sliders' },
        el('div', { className: 'slider-block' },
          el('div', { className: 'slider-head tnum' }, el('span', { text: 'Lương Thực' }), foodReadout),
          foodSlider,
        ),
        el('div', { className: 'slider-block' },
          el('div', { className: 'slider-head tnum' }, el('span', { text: 'Nước Sạch (bước 0,5t)' }), waterReadout),
          waterSlider,
        ),
      ),
    );

    const modalCard = el(
      'div',
      { className: 'modal-card dispatch-modal-card hairline-ring elevation-ambient' },
      el(
        'div',
        { className: 'modal-head' },
        el(
          'div',
          { className: 'modal-head-copy' },
          el('span', { className: 'eyebrow', text: `${meta.eyebrow} • (${origin.q}, ${origin.r}) → (${target.q}, ${target.r})` }),
          el('h2', {
            className: 'modal-title',
            text: target.title || `${targetBiome.name} (${target.q}, ${target.r})`,
          }),
        ),
        el('span', { className: `status-tag status-tag--${meta.badgeTone} tnum`, text: `Cách ${dist} Ô` }),
        el('button', {
          type: 'button',
          className: 'icon-btn modal-close-btn',
          ariaLabel: 'Đóng bảng chọn binh',
          text: '×',
          onClick: close,
        }),
      ),
      el(
        'div',
        { className: 'dispatch-modal-scroll' },
        originControlRow,
        foundSpecialtySlot,
        missionContextSlot,
        convoyCargoBox,
        el(
          'div',
          { className: 'dispatch-section-head' },
          el('span', { className: 'insp-section-title', text: stock.isOutpost ? 'Chọn Binh Chủng (Quân Đồn Trú Tại Tiền Đồn)' : 'Chọn Binh Chủng Tham Gia (Lính Đang Rảnh Tại Thành)' }),
          stackCountBadge,
        ),
        el('div', { className: 'dispatch-unit-grid' }, ...unitCards),
        el(
          'div',
          { className: 'dispatch-logistics-bar tnum' },
          el(
            'div',
            { className: 'dispatch-vehicle-ctrl' },
            makeSpriteThumb('vg_unit_xe_tho', 'Xe Thồ', { size: 22 }),
            wagonCountText,
            wagonMinusBtn,
            wagonPlusBtn,
          ),
          boatBtn,
        ),
        isSupplyConvoy ? null : suppliesBlock,
        summaryStripSlot,
        shieldConfirmRow,
        warningsSlot,
      ),
      el(
        'div',
        { className: 'panel-btn-row dispatch-footer-row' },
        el('button', {
          type: 'button',
          className: 'panel-btn panel-btn--ghost',
          dataset: { action: 'dispatch-cancel' },
          text: 'Hủy',
          onClick: close,
        }),
        submitBtn,
      ),
    );

    backdropEl.replaceChildren(modalCard);
    refreshModalLive();
  }

  const onBackdropClick = (ev) => {
    if (ev.target === backdropEl) close();
  };
  backdropEl.addEventListener('click', onBackdropClick);

  return {
    open(request, onSubmit) {
      if (destroyed) return;
      const state = getLiveState();
      currentReq = request || { missionType: 'march' };
      onSubmitCb = onSubmit || null;
      submitting = false;
      errorMsg = null;
      seedDefaultSelection(currentReq, state);
      openFlag = true;
      backdropEl.hidden = false;
      buildModalDom();
    },
    close,
    isOpen() {
      return openFlag;
    },
    destroy() {
      destroyed = true;
      backdropEl.removeEventListener('click', onBackdropClick);
      close();
    },
  };
}
