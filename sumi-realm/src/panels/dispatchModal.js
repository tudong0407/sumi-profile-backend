/**
 * sumi-realm/src/panels/dispatchModal.js
 * Centered Tactical Dispatch Modal for selecting free troops, Xe Thồ / Linh Chu,
 * and 3-compartment logistics before launching March, Attack, Scout, Mine Harvest,
 * or Regional Trade Caravan missions.
 */

import { BIOMES_DATA, RAW_ID_TO_CODEX_ID, hexDistance } from '../mapEngine.js?v=286';
import {
  MAX_WAGONS,
  UNITS_DATA,
  computeMarchPreview,
} from './marchPanel.js?v=286';
import {
  el,
  formatViNumber,
  makeMetricTile,
  makeNoticeBanner,
  makeSpriteThumb,
} from './panelDom.js';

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
});

function formatEtaShort(minutes) {
  const mins = Math.max(0, Number(minutes) || 0);
  if (mins <= 0.1) return '0p';
  if (mins < 1) return `${Math.max(15, Math.round(mins * 60))}s`;
  if (mins < 60) return `${Math.round(mins)}p`;
  const h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  return m > 0 ? `${h}g ${String(m).padStart(2, '0')}p` : `${h}g`;
}

function clampInt(val, min, max) {
  const n = Math.floor(Number(val));
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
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
  let wagonsCount = 0;
  let isRiverBoat = false;
  let errorMsg = null;

  function getLiveState() {
    return typeof ctx.getState === 'function' ? (ctx.getState() || {}) : (ctx.state || {});
  }

  function getFreeStock(state) {
    const isLive = Boolean(state.authenticated && state.hasServerInventory);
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
    const ownedWagons = Math.max(0, Math.floor(Number(state.warehouse?.wagons ?? (isLive ? 0 : 2))));
    const busyWagons = Math.max(0, Math.floor(Number(state.busyWagons || 0)));
    const freeWagons = isLive ? Math.max(0, ownedWagons - busyWagons) : ownedWagons;

    const ownedBoats = Math.max(0, Math.floor(Number(state.warehouse?.boats ?? (isLive ? 0 : 1))));
    const busyBoats = Math.max(0, Math.floor(Number(state.busyBoats || 0)));
    const freeBoats = isLive ? Math.max(0, ownedBoats - busyBoats) : ownedBoats;

    return { isLive, freeUnits, totalUnits, ownedWagons, freeWagons, ownedBoats, freeBoats };
  }

  function seedDefaultSelection(req, state) {
    const { freeUnits, freeWagons } = getFreeStock(state);
    const stage = clampInt(state.currentStage || 1, 1, 4);
    selectedUnits = {};
    for (const u of UNITS_DATA) selectedUnits[u.id] = 0;
    wagonsCount = 0;
    isRiverBoat = false;

    const mission = req?.missionType || 'march';
    if (mission === 'harvest') {
      selectedUnits.worker = Math.min(100, freeUnits.worker || 0);
      return;
    }
    if (mission === 'trade') {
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
      return;
    }
    if (mission === 'scout') {
      if ((freeUnits.scout || 0) > 0) selectedUnits.scout = Math.min(20, freeUnits.scout);
      else if ((freeUnits.cavalry || 0) > 0) selectedUnits.cavalry = Math.min(20, freeUnits.cavalry);
      else if ((freeUnits.infantry || 0) > 0) selectedUnits.infantry = Math.min(20, freeUnits.infantry);
      return;
    }
    // march / attack
    for (const uid of ['infantry', 'cavalry', 'archer', 'shield']) {
      if ((freeUnits[uid] || 0) > 0) {
        selectedUnits[uid] = Math.min(100, freeUnits[uid]);
        break;
      }
    }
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

  function render() {
    if (destroyed || !openFlag || !currentReq) return;
    const state = getLiveState();
    const stock = getFreeStock(state);
    const stage = clampInt(state.currentStage || 1, 1, 4);
    const mission = currentReq.missionType || 'march';
    const meta = MISSION_META[mission] || MISSION_META.march;

    const origin = state.citadel
      ? { q: Number(state.citadel.center_q), r: Number(state.citadel.center_r) }
      : { q: 296, r: 558 };
    const target = currentReq.target || state.selectedHex || { q: 308, r: 459 };
    const dist = hexDistance(origin.q, origin.r, Number(target.q), Number(target.r));
    const targetBiome = BIOMES_DATA[Number(target.biomeId ?? 1)] || BIOMES_DATA[1];

    const totalSel = Object.values(selectedUnits).reduce((s, n) => s + Math.max(0, Number(n || 0)), 0);
    const combatEscortCount = Object.entries(selectedUnits)
      .filter(([k]) => k !== 'worker')
      .reduce((s, [, n]) => s + Math.max(0, Number(n || 0)), 0);
    const workersSel = Math.max(0, Math.floor(Number(selectedUnits.worker || 0)));

    const tradeQty = mission === 'trade' ? Math.max(1, Math.floor(Number(currentReq.tradeInfo?.qty || 1))) : 0;
    const preview = computeMarchPreview({
      origin,
      target,
      units: selectedUnits,
      wagonsCount,
      isRiverBoat,
      foodTons: Math.min(totalSel, Math.max(0, Number(state.foodStock ?? 100))),
      waterTons: Math.min(Number((totalSel * 0.1).toFixed(2)), Math.max(0, Number(state.waterStock ?? 100))),
      tradeTons: tradeQty,
      biomeId: targetBiome.id,
      season: state.season || 'spring',
      timeOfDay: state.timeOfDay || 'day',
      currentStage: stage,
    });

    const minSafeEscort = mission === 'trade' ? Math.max(5, Math.ceil(tradeQty / 5)) : 0;
    const ambushRiskPct = mission === 'trade'
      ? (combatEscortCount >= minSafeEscort ? 0 : (combatEscortCount === 0 ? 45 : Math.max(15, Math.round(35 * (1 - combatEscortCount / minSafeEscort)))))
      : 0;

    const unitCards = UNITS_DATA.filter((u) => stage >= u.unlockStage).map((u) => {
      const freeQty = stock.freeUnits[u.id] || 0;
      const totalQty = stock.totalUnits[u.id] || 0;
      const curVal = clampInt(selectedUnits[u.id] || 0, 0, Math.max(freeQty, 0));
      selectedUnits[u.id] = curVal;

      const setUnit = (nextVal) => {
        selectedUnits[u.id] = clampInt(nextVal, 0, freeQty);
        errorMsg = null;
        render();
      };

      return el(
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
              text: `${String(u.basePaceMin).replace('.', ',')}p/ô • ATK ${u.atk}/DEF ${u.def}`,
            }),
          ),
          el('span', {
            className: `unit-owned-pill tnum${freeQty > 0 ? ' is-ready' : ' is-empty'}`,
            text: freeQty < totalQty ? `Rảnh ${freeQty}/${totalQty}` : `Có: ${freeQty}`,
          }),
        ),
        el(
          'div',
          { className: 'dispatch-stepper tnum' },
          el('button', {
            type: 'button',
            className: 'dispatch-step-btn',
            disabled: curVal <= 0,
            text: '-10',
            onClick: () => setUnit(curVal - 10),
          }),
          el('input', {
            type: 'number',
            className: 'panel-input panel-input--compact tnum',
            min: '0',
            max: String(freeQty),
            value: String(curVal),
            disabled: freeQty <= 0,
            ariaLabel: `Chọn số lượng ${u.name}`,
            onChange: (ev) => setUnit(ev.target.value),
          }),
          el('button', {
            type: 'button',
            className: 'dispatch-step-btn',
            disabled: curVal >= freeQty,
            text: '+10',
            onClick: () => setUnit(curVal + 10),
          }),
          el('button', {
            type: 'button',
            className: 'dispatch-step-btn dispatch-step-btn--max',
            disabled: freeQty <= 0 || curVal === freeQty,
            text: 'Max',
            onClick: () => setUnit(Math.min(100, freeQty)),
          }),
        ),
      );
    });

    const missionContextNodes = [];
    if (mission === 'harvest' && currentReq.harvestInfo) {
      const hi = currentReq.harvestInfo;
      const estYield = workersSel * 2;
      missionContextNodes.push(
        el(
          'div',
          { className: 'dispatch-mission-box' },
          makeSpriteThumb(RAW_ID_TO_CODEX_ID[hi.rawId] || targetBiome.codexId, hi.rawName, { size: 36 }),
          el(
            'div',
            { className: 'dispatch-mission-copy' },
            el('strong', { text: `Khai thác ${hi.rawName} • Dự kiến +${formatViNumber(estYield)} thô` }),
            el('span', {
              text: 'Dân Công sẽ hành quân tới mỏ rồi gùi tài nguyên về Thành mới nhập kho. Có thể cử thêm quân chiến đấu hộ tống.',
            }),
          ),
        ),
      );
    } else if (mission === 'trade' && currentReq.tradeInfo) {
      const ti = currentReq.tradeInfo;
      const capOk = preview.tradeCap >= tradeQty;
      missionContextNodes.push(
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
              text: `Tải trọng Đoàn: ${formatViNumber(preview.tradeCap)} / ${formatViNumber(tradeQty)}t (${capOk ? 'Đủ tải' : 'Thiếu tải — thêm lính hoặc Xe Thồ'}) • Hộ tống chiến đấu: ${combatEscortCount}/${minSafeEscort}`,
            }),
          ),
        ),
      );
      if (ambushRiskPct > 0) {
        missionContextNodes.push(
          makeNoticeBanner(
            `Cảnh báo sơn tặc (${ambushRiskPct}% nguy cơ): Hộ tống chiến đấu hiện có ${combatEscortCount}/${minSafeEscort}. Nếu bị phục kích có thể mất 25% hàng hóa!`,
            'gold',
          ),
        );
      } else {
        missionContextNodes.push(
          makeNoticeBanner(`Hộ tống an toàn (${combatEscortCount}/${minSafeEscort} quân chiến đấu): 0% nguy cơ sơn tặc cướp hàng.`, 'jade'),
        );
      }
    }

    const validationIssues = [];
    if (dist <= 0) validationIssues.push('Điểm đến trùng với Thành Chính.');
    if (totalSel <= 0) validationIssues.push('Vui lòng chọn ít nhất 1 binh sĩ để xuất phát.');
    if (mission === 'harvest' && workersSel <= 0) validationIssues.push('Nhiệm vụ Khai Thác cần ít nhất 1 Dân Công Khai Khoáng.');
    if (mission === 'trade' && preview.tradeCap < tradeQty) {
      validationIssues.push(`Tải trọng hiện tại (${preview.tradeCap}t) nhỏ hơn lượng hàng (${tradeQty}t). Hãy chọn thêm lính hoặc Xe Thồ!`);
    }
    const canSubmit = !submitting && validationIssues.length === 0;

    const legLabel = formatEtaShort(preview.etaMinutes);
    const roundTripLabel = formatEtaShort(preview.etaMinutes * 2);
    const ctaText = submitting
      ? 'Đang xuất phát...'
      : meta.roundTrip
        ? `${meta.ctaVerb} (Đi ${legLabel} • Về ${legLabel})`
        : `${meta.ctaVerb} (${totalSel} Quân • ${legLabel})`;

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
      ...missionContextNodes,
      el(
        'div',
        { className: 'dispatch-section-head' },
        el('span', { className: 'insp-section-title', text: 'Chọn Binh Chủng Tham Gia (Lính Đang Rảnh Tại Thành)' }),
        el('span', { className: 'coord-badge tnum', text: `${totalSel} Quân • ${preview.requiredHexStacks} Ô` }),
      ),
      el('div', { className: 'dispatch-unit-grid' }, ...unitCards),
      el(
        'div',
        { className: 'dispatch-logistics-bar tnum' },
        el(
          'div',
          { className: 'dispatch-vehicle-ctrl' },
          makeSpriteThumb('vg_unit_xe_tho', 'Xe Thồ', { size: 22 }),
          el('span', { text: `Xe Thồ (+100t/xe): ${wagonsCount}/${stock.freeWagons}` }),
          el('button', {
            type: 'button',
            className: 'dispatch-step-btn',
            disabled: isRiverBoat || wagonsCount <= 0,
            text: '-',
            onClick: () => { wagonsCount = Math.max(0, wagonsCount - 1); render(); },
          }),
          el('button', {
            type: 'button',
            className: 'dispatch-step-btn',
            disabled: isRiverBoat || wagonsCount >= Math.min(MAX_WAGONS, stock.freeWagons),
            text: '+',
            onClick: () => { wagonsCount = Math.min(MAX_WAGONS, stock.freeWagons, wagonsCount + 1); render(); },
          }),
        ),
        el('button', {
          type: 'button',
          className: `dispatch-step-btn${isRiverBoat ? ' is-active' : ''}`,
          disabled: stage < 2 || stock.freeBoats <= 0,
          text: stage < 2 ? 'Linh Chu (Stage 2)' : `Linh Chu (${stock.freeBoats}): ${isRiverBoat ? 'BẬT' : 'TẮT'}`,
          onClick: () => {
            isRiverBoat = !isRiverBoat;
            if (isRiverBoat) wagonsCount = 0;
            render();
          },
        }),
      ),
      el(
        'div',
        { className: 'dispatch-summary-strip tnum' },
        makeMetricTile('Tốc Độ Đoàn', `${String(preview.effectivePaceMinPerHex).replace('.', ',')}p/ô`, 'azure'),
        makeMetricTile('EST Lượt Đi', legLabel, 'gold'),
        meta.roundTrip
          ? makeMetricTile('Tổng Khứ Hồi', roundTripLabel, 'jade')
          : makeMetricTile('Tải Trọng Hàng', `${formatViNumber(preview.tradeCap)} tấn`, 'jade'),
      ),
      ...(errorMsg ? [makeNoticeBanner(errorMsg, 'danger')] : []),
      ...(validationIssues.length > 0 && !errorMsg ? [makeNoticeBanner(validationIssues[0], 'gold')] : []),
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
        el('button', {
          type: 'button',
          className: `panel-btn ${mission === 'attack' ? 'panel-btn--danger' : (mission === 'trade' ? 'panel-btn--gold' : 'panel-btn--jade')}`,
          disabled: !canSubmit,
          dataset: { action: 'dispatch-confirm' },
          text: ctaText,
          onClick: async () => {
            if (!canSubmit || typeof onSubmitCb !== 'function') return;
            submitting = true;
            errorMsg = null;
            render();
            try {
              const res = await onSubmitCb({
                missionType: mission,
                origin,
                target,
                units: { ...selectedUnits },
                wagonsCount,
                isRiverBoat,
                useLinhChu: isRiverBoat,
                etaMinutes: preview.etaMinutes,
                harvestInfo: currentReq.harvestInfo || null,
                tradeInfo: currentReq.tradeInfo || null,
              });
              if (res?.ok === false) {
                submitting = false;
                errorMsg = res.message || 'Không thể xuất quân.';
                render();
                return;
              }
              close();
            } catch (err) {
              submitting = false;
              errorMsg = err?.message || 'Xuất quân thất bại.';
              render();
            }
          },
        }),
      ),
    );

    backdropEl.replaceChildren(modalCard);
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
      render();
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
