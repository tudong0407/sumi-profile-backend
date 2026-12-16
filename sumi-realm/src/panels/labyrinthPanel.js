/**
 * sumi-realm/src/panels/labyrinthPanel.js
 * Tempest Slime Labyrinth (Stage 2+ unlock):
 * - Mandatory Jade Vòng Tay Hồi Sinh (0% Permadeath).
 * - Self-Raid 7-day big chest cooldown (`tri_linh`).
 * - Gate Town passive NPC/player traffic manager (0-5.000 TL fee, blocks /explorer busy & injured pets).
 */

import {
  el,
  formatDurationMs,
  formatViNumber,
  makeMetricTile,
  makeNoticeBanner,
  makePanelCard,
  makeSpriteThumb,
  setChildren,
} from './panelDom.js?v=292';

export const LABYRINTH_UNLOCK_STAGE = 2;
export const MAX_ENTRANCE_FEE_TL = 5000;
export const LABYRINTH_CHEST_COOLDOWN_MS = 7 * 86_400_000;

export const LABYRINTH_PRESETS = Object.freeze([
  { id: 'lab_preset_slime_sanctuary', name: 'Cổ Tháp Sơ Khai — Tầng 3', floorDepth: 3, recommendedPower: 1800, defaultEntryFeeTl: 250, npcVisitorsPerHour: 6, reviveBraceletProtected: true },
  { id: 'lab_preset_crystal_cavern', name: 'Hang Động Tinh Thạch Lam', floorDepth: 5, recommendedPower: 4200, defaultEntryFeeTl: 500, npcVisitorsPerHour: 10, reviveBraceletProtected: true },
  { id: 'lab_preset_phantom_shrine', name: 'Ảo Ảnh Huyễn Điện', floorDepth: 7, recommendedPower: 8500, defaultEntryFeeTl: 900, npcVisitorsPerHour: 14, reviveBraceletProtected: true },
  { id: 'lab_preset_dragon_abyss', name: 'Long Uyên Thử Thách', floorDepth: 9, recommendedPower: 15000, defaultEntryFeeTl: 1500, npcVisitorsPerHour: 18, reviveBraceletProtected: true },
  { id: 'lab_preset_supreme_vault', name: 'Vạn Giới Ma Tháp Tầng 10', floorDepth: 10, recommendedPower: 25000, defaultEntryFeeTl: 2400, npcVisitorsPerHour: 24, reviveBraceletProtected: true },
].map((p) => Object.freeze(p)));

const PRESET_MAP = Object.freeze(Object.fromEntries(LABYRINTH_PRESETS.map((p) => [p.id, p])));

/**
 * Evaluates Stage 2 access & 7-day chest cooldown for Tempest Labyrinth while locking
 * mandatory Vòng Tay Hồi Sinh (0% permanent death risk).
 */
export function evaluateLabyrinthAccess({
  currentStage = 1,
  lastChestClaimedAt = null,
  chestOnCooldown = false,
  nextChestAvailableAt = null,
  chestCooldownRemainingMs = null,
  nowMs = Date.now(),
} = {}) {
  const stage = Math.max(1, Math.min(4, Math.floor(Number(currentStage) || 1)));
  const unlocked = stage >= LABYRINTH_UNLOCK_STAGE;
  const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const lastMs = lastChestClaimedAt == null || lastChestClaimedAt === ''
    ? null
    : (typeof lastChestClaimedAt === 'number' ? lastChestClaimedAt : Date.parse(String(lastChestClaimedAt)));

  let cooldownRemainingMs = 0;
  if (chestCooldownRemainingMs != null && Number.isFinite(Number(chestCooldownRemainingMs)) && Number(chestCooldownRemainingMs) > 0) {
    cooldownRemainingMs = Math.max(0, Math.floor(Number(chestCooldownRemainingMs)));
  } else if (nextChestAvailableAt) {
    const nextMs = Date.parse(String(nextChestAvailableAt));
    if (Number.isFinite(nextMs) && nextMs > now) {
      cooldownRemainingMs = Math.max(0, nextMs - now);
    }
  } else if (lastMs !== null && Number.isFinite(lastMs)) {
    const elapsed = Math.max(0, now - lastMs);
    cooldownRemainingMs = Math.max(0, LABYRINTH_CHEST_COOLDOWN_MS - elapsed);
  }
  const onCooldown = Boolean(chestOnCooldown) || cooldownRemainingMs > 0;
  const chestReady = unlocked && !onCooldown;

  return {
    unlocked,
    requiredStage: LABYRINTH_UNLOCK_STAGE,
    currentStage: stage,
    chestReady,
    chestOnCooldown: onCooldown,
    nextChestAvailableAt: nextChestAvailableAt || (cooldownRemainingMs > 0 ? new Date(now + cooldownRemainingMs).toISOString() : null),
    cooldownRemainingMs,
    cooldownLabel: cooldownRemainingMs > 0 ? formatDurationMs(cooldownRemainingMs) : (onCooldown ? 'Đang hồi 7 ngày' : 'Rương Lớn Sẵn Sàng'),
    reviveBraceletActive: true,
    permanentDeathRisk: false,
  };
}

/**
 * Computes Gate Town passive Tri Linh revenue projection and validates Pet idle eligibility.
 */
export function computeGateTownProjection({
  presetId = LABYRINTH_PRESETS[0].id,
  entranceFeeTl = 500,
  petBusyInExplorer = false,
  petInjured = false,
  petDeployed = false,
} = {}) {
  const preset = PRESET_MAP[String(presetId || '').trim()] || LABYRINTH_PRESETS[0];
  const rawFee = Number(entranceFeeTl);
  const safeFee = Number.isFinite(rawFee)
    ? Math.max(0, Math.min(MAX_ENTRANCE_FEE_TL, Math.floor(rawFee)))
    : 0;

  if (petBusyInExplorer) {
    return {
      allowed: false,
      code: 'PET_BUSY_IN_EXPLORER',
      reason: 'Linh Thú đang đi Thám Hiểm — không thể trấn giữ Cổng Mê Cung.',
      preset,
      entranceFeeTl: safeFee,
      visitorsPerHour: 0,
      hourlyRevenueTl: 0,
      dailyRevenueTl: 0,
    };
  }
  if (petInjured) {
    return {
      allowed: false,
      code: 'PET_INJURED',
      reason: 'Linh Thú đang bị thương — cần hồi phục trước khi trấn giữ Cổng Mê Cung.',
      preset,
      entranceFeeTl: safeFee,
      visitorsPerHour: 0,
      hourlyRevenueTl: 0,
      dailyRevenueTl: 0,
    };
  }
  if (petDeployed) {
    return {
      allowed: false,
      code: 'PET_DEPLOYED_ON_MAP',
      reason: 'Linh Thú đang hành quân ngoài bản đồ — không thể đồng thời trấn giữ Thị Trấn.',
      preset,
      entranceFeeTl: safeFee,
      visitorsPerHour: 0,
      hourlyRevenueTl: 0,
      dailyRevenueTl: 0,
    };
  }

  const visitorsPerHour = Math.floor(preset.npcVisitorsPerHour * (1 + (preset.floorDepth - 1) * 0.05));
  const hourlyRevenueTl = visitorsPerHour * safeFee;
  const dailyRevenueTl = hourlyRevenueTl * 24;

  return {
    allowed: true,
    code: 'VALID',
    reason: `Dự kiến ${visitorsPerHour} lữ khách/giờ • +${formatViNumber(hourlyRevenueTl)} TL/giờ.`,
    preset,
    entranceFeeTl: safeFee,
    visitorsPerHour,
    hourlyRevenueTl,
    dailyRevenueTl,
    reviveBraceletActive: true,
    permanentDeathRisk: false,
  };
}

/**
 * Mounts the Tempest Slime Labyrinth panel inside `#panelSlotLabyrinth`.
 */
export function mountLabyrinthPanel(containerEl, ctx = {}) {
  if (!containerEl) return { update() {}, destroy() {} };

  let state = ctx.state || {};
  let mode = 'raid'; // 'raid' | 'gate'
  let selectedPresetId = LABYRINTH_PRESETS[1].id;
  let entranceFeeTl = 500;
  let selectedPetId = null;
  let notice = null;
  let destroyed = false;

  function render() {
    if (destroyed) return;
    const stage = Math.max(1, Math.min(4, Math.floor(Number(state.currentStage || 1))));
    const labState = state.labyrinth || {};
    const access = evaluateLabyrinthAccess({
      currentStage: stage,
      lastChestClaimedAt: labState.lastChestClaimedAt,
      chestOnCooldown: Boolean(labState.chestOnCooldown),
      nextChestAvailableAt: labState.nextChestAvailableAt || null,
      chestCooldownRemainingMs: labState.chestCooldownRemainingMs ?? null,
    });
    const pets = Array.isArray(state.pets) ? state.pets : [];
    if (selectedPetId === null && pets.length > 0) {
      const firstIdle = pets.find((p) => !p.busyInExplorer && !p.injured && p.status !== 'deployed') || pets[0];
      selectedPetId = firstIdle?.pet_id ?? null;
    }
    const activePet = pets.find((p) => String(p.pet_id) === String(selectedPetId)) || pets[0] || null;
    const preset = PRESET_MAP[selectedPresetId] || LABYRINTH_PRESETS[0];

    const braceletBanner = el(
      'div',
      { className: 'effect-card effect-card--buff bracelet-banner' },
      makeSpriteThumb('vg_bld_vong_hoi_sinh', 'Linh Hoàn Hồi Sinh', { size: 32 }),
      el(
        'div',
        { className: 'bracelet-banner-copy' },
        el('span', { className: 'effect-tag', text: '0% CHẾT THẬT' }),
        el('span', {
          text: 'Linh Hoàn Hồi Sinh: 0% Chết Thật. Mọi Linh Thú & pháp bảo bại trận trong Cổ Tháp Mê Cung đều tự động truyền tống an toàn về Thành.',
        }),
      ),
    );

    const stageLockBanner = !access.unlocked
      ? makeNoticeBanner('Cổ Tháp Mê Cung mở khóa ở Stage 2 (Ngày 5+ của mùa giải).', 'danger')
      : null;

    const modeSwitcher = el(
      'div',
      { className: 'seg-group', role: 'group', ariaLabel: 'Chọn chế độ Cổ Tháp Mê Cung' },
      el('button', {
        type: 'button',
        className: `seg-btn${mode === 'raid' ? ' is-active' : ''}`,
        dataset: { labMode: 'raid' },
        text: 'Tự Đánh Rương 7 Ngày',
        onClick: () => {
          mode = 'raid';
          render();
        },
      }),
      el('button', {
        type: 'button',
        className: `seg-btn${mode === 'gate' ? ' is-active' : ''}`,
        dataset: { labMode: 'gate' },
        text: 'Thị Trấn Cổng Mê Cung',
        onClick: () => {
          mode = 'gate';
          render();
        },
      }),
    );

    const presetSelect = el(
      'select',
      {
        className: 'panel-select',
        id: 'labPresetSelect',
        ariaLabel: 'Chọn tầng Cổ Tháp Mê Cung',
        onChange: (ev) => {
          selectedPresetId = String(ev.target.value);
          render();
        },
      },
      ...LABYRINTH_PRESETS.map((p) => el('option', {
        value: p.id,
        selected: p.id === selectedPresetId ? 'selected' : null,
        text: `Tầng ${p.floorDepth}: ${p.name} (Lực ${formatViNumber(p.recommendedPower)})`,
      })),
    );
    presetSelect.value = selectedPresetId;

    const bigChestRewardTl = Math.floor(preset.recommendedPower * 0.45) + preset.floorDepth * 250;

    let bodyCard;
    if (mode === 'raid') {
      bodyCard = makePanelCard(
        {
          eyebrow: 'PVE RƯƠNG LỚN CHU KỲ 7 NGÀY',
          title: preset.name,
          badgeText: access.chestReady ? 'Rương Sẵn Sàng' : access.cooldownLabel,
          badgeTone: access.chestReady ? 'jade' : 'gold',
        },
        el('div', { className: 'field-group' },
          el('label', { className: 'field-label', for: 'labPresetSelect', text: 'Chọn Tầng Khiêu Chiến' }),
          presetSelect,
        ),
        el('div', { className: 'dual-metric-grid tnum' },
          makeMetricTile('Độ Sâu / Lực Đề Xuất', `Tầng ${preset.floorDepth} • ${formatViNumber(preset.recommendedPower)}`),
          makeMetricTile('Thưởng Rương 7 Ngày', `+${formatViNumber(bigChestRewardTl)} TL Sạch`, 'jade'),
        ),
        access.chestOnCooldown
          ? makeNoticeBanner(
              `Rương Lớn 7 ngày đang trong thời gian hồi — mở lại sau: ${access.cooldownLabel}.`,
              'gold',
            )
          : null,
        el('div', { className: 'panel-btn-row' },
          el('button', {
            type: 'button',
            className: 'panel-btn panel-btn--jade',
            disabled: !access.unlocked || !access.chestReady,
            dataset: { action: 'labyrinth-raid' },
            text: access.chestReady
              ? `Vào Mê Cung & Mở Rương (+${formatViNumber(bigChestRewardTl)} TL)`
              : `Rương 7 Ngày Đang Hồi (${access.cooldownLabel})`,
            onClick: async () => {
              if (!access.unlocked || !access.chestReady) return;
              if (typeof ctx.onAction === 'function') {
                const res = await ctx.onAction('labyrinth_raid', {
                  presetId: selectedPresetId,
                  rewardTl: bigChestRewardTl,
                });
                if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
                render();
              }
            },
          }),
        ),
      );
    } else {
      const petSelect = el(
        'select',
        {
          className: 'panel-select',
          id: 'labBossPetSelect',
          ariaLabel: 'Chọn Linh Thú trấn giữ Cổng Mê Cung',
          onChange: (ev) => {
            selectedPetId = String(ev.target.value);
            render();
          },
        },
        ...pets.map((p) => {
          const tag = p.busyInExplorer
            ? ' [Đang đi Thám Hiểm]'
            : p.injured
              ? ' [Đang Thương]'
              : p.status === 'deployed'
                ? ' [Ngoài Map]'
                : ' [Rảnh]';
          return el('option', {
            value: String(p.pet_id),
            selected: String(p.pet_id) === String(activePet?.pet_id) ? 'selected' : null,
            text: `${p.name} (${p.tier})${tag}`,
          });
        }),
      );
      if (activePet) petSelect.value = String(activePet.pet_id);

      const projection = computeGateTownProjection({
        presetId: selectedPresetId,
        entranceFeeTl,
        petBusyInExplorer: Boolean(activePet?.busyInExplorer),
        petInjured: Boolean(activePet?.injured),
        petDeployed: activePet?.status === 'deployed',
      });

      const feeReadout = el('strong', { text: `${formatViNumber(projection.entranceFeeTl)} TL` });
      const labSummaryBox = el('div', { className: 'panel-stack-inner' });
      const pendingRevenueTl = Math.max(0, Math.floor(Number(labState.pendingRevenueTl ?? projection.hourlyRevenueTl)));

      function refreshGateSummary() {
        const nextProj = computeGateTownProjection({
          presetId: selectedPresetId,
          entranceFeeTl,
          petBusyInExplorer: Boolean(activePet?.busyInExplorer),
          petInjured: Boolean(activePet?.injured),
          petDeployed: activePet?.status === 'deployed',
        });
        feeReadout.textContent = `${formatViNumber(nextProj.entranceFeeTl)} TL`;
        setChildren(
          labSummaryBox,
          !nextProj.allowed
            ? makeNoticeBanner(nextProj.reason, 'danger')
            : el('div', { className: 'dual-metric-grid tnum' },
                makeMetricTile('Doanh Thu Dự Kiến', `+${formatViNumber(nextProj.hourlyRevenueTl)} TL/giờ`),
                makeMetricTile('Ước Tính 24 Giờ', `+${formatViNumber(nextProj.dailyRevenueTl)} TL/ngày`, 'jade'),
              ),
          el('div', { className: 'panel-btn-row' },
            el('button', {
              type: 'button',
              className: 'panel-btn panel-btn--gold',
              disabled: !access.unlocked || !nextProj.allowed || !activePet,
              dataset: { action: 'labyrinth-open-gate' },
              text: 'Mở Cổng Đón Lữ Khách',
              onClick: async () => {
                if (!access.unlocked || !nextProj.allowed || !activePet) return;
                if (typeof ctx.onAction === 'function') {
                  const res = await ctx.onAction('labyrinth_gate', {
                    mode: 'configure',
                    presetId: selectedPresetId,
                    petId: activePet.pet_id,
                    entranceFeeTl: nextProj.entranceFeeTl,
                  });
                  if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
                  render();
                }
              },
            }),
            el('button', {
              type: 'button',
              className: 'panel-btn panel-btn--jade',
              disabled: !access.unlocked || pendingRevenueTl <= 0,
              dataset: { action: 'labyrinth-claim-revenue' },
              text: `Thu Doanh Thu Tri Linh (+${formatViNumber(pendingRevenueTl)} TL)`,
              onClick: async () => {
                if (!access.unlocked || pendingRevenueTl <= 0) return;
                if (typeof ctx.onAction === 'function') {
                  const res = await ctx.onAction('labyrinth_gate', {
                    mode: 'settle',
                    revenueTl: pendingRevenueTl,
                  });
                  if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
                  render();
                }
              },
            }),
          ),
        );
      }

      const feeSlider = el('input', {
        type: 'range',
        className: 'panel-range',
        min: '0',
        max: String(MAX_ENTRANCE_FEE_TL),
        step: '50',
        value: String(entranceFeeTl),
        ariaLabel: 'Phí vé vào Cổng Mê Cung (0 đến 5.000 Tri Linh)',
        onInput: (ev) => {
          entranceFeeTl = Math.max(0, Math.min(MAX_ENTRANCE_FEE_TL, Math.floor(Number(ev.target.value) || 0)));
          refreshGateSummary();
        },
      });

      refreshGateSummary();

      bodyCard = makePanelCard(
        {
          eyebrow: 'THỊ TRẤN CỔNG MÊ CUNG • THU THỤ ĐỘNG',
          title: 'Boss Trấn Ải & Phí Vé Tri Linh',
          badgeText: projection.allowed ? `${projection.visitorsPerHour} Khách/Giờ` : 'Chặn Pet Bận',
          badgeTone: projection.allowed ? 'jade' : 'cinnabar',
        },
        el('div', { className: 'field-group' },
          el('label', { className: 'field-label', for: 'labPresetSelect', text: 'Mẫu Mê Cung Mở Cửa' }),
          presetSelect,
        ),
        el('div', { className: 'field-group' },
          el('label', { className: 'field-label', for: 'labBossPetSelect', text: 'Linh Thú Trấn Giữ (Chặn Linh Thú đang đi Thám Hiểm)' }),
          petSelect,
        ),
        el('div', { className: 'slider-block' },
          el('div', { className: 'slider-head tnum' },
            el('span', { text: `Phí Vé Lữ Khách (0 – ${formatViNumber(MAX_ENTRANCE_FEE_TL)} TL)` }),
            feeReadout,
          ),
          feeSlider,
        ),
        labSummaryBox,
      );
    }

    const headerCard = makePanelCard(
      {
        eyebrow: `CỔ THÁP MÊ CUNG • STAGE ${stage}/4`,
        title: 'Bảo Hộ Linh Hoàn Hồi Sinh',
        iconNode: makeSpriteThumb('vg_bld_me_cung_gate', 'Cổng Cổ Tháp Mê Cung', { size: 36 }),
        badgeText: access.unlocked ? 'Đang Mở' : 'Khóa (S2)',
        badgeTone: access.unlocked ? 'jade' : 'cinnabar',
      },
      stageLockBanner,
      braceletBanner,
      modeSwitcher,
    );

    const nodes = [];
    if (notice) nodes.push(makeNoticeBanner(notice.message, notice.tone));
    nodes.push(headerCard, bodyCard);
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
