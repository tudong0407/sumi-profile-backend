/**
 * sumi-realm/src/panels/bridgeShopPanel.js
 * Progressive Tri Linh -> Linh Thach Bridge (60k/120k/180k/225k weekly caps,
 * 1.25 -> 1.65 -> 2.05 -> 2.50 ladder), Activity Seal (-65%), 70% Operating Floor guard,
 * PvP spoils burn rule (cannot bridge), and 11-item Web Shop (0 Dao Tinh/HM/TT/Cuu Cuc).
 */

import {
  el,
  formatViNumber,
  makeMetricTile,
  makeNoticeBanner,
  makePanelCard,
  makeSpriteThumb,
  setChildren,
  setStatusBadge,
} from './panelDom.js?v=294';

export const OPERATING_FLOOR_RATIO = 0.70;
export const PVP_LOOT_BURN_RATIO = 0.60;
const OPERATING_FLOOR_PENALTY_RATE = 10;

export const DEPOSIT_CONFIG = Object.freeze({
  ltPerTl: 5,
  unitLt: 10000,
  unitTl: 2000,
  minLt: 500,
  dailyCapTl: 2000,
  weeklyCapTl: 10000,
});

const BANNED_WEB_SHOP_PATTERN = /dao_tinh|hong_mong|than_thach|cuu_cuc|signature|^sig_/i;

export const ECONOMY_TIERS_DATA = Object.freeze({
  casual: Object.freeze({ id: 'casual', label: 'Casual (Lv.15–29)', weeklyCapLt: 60000 }),
  midgame: Object.freeze({ id: 'midgame', label: 'Midgame (Lv.30–69)', weeklyCapLt: 120000 }),
  hardcore: Object.freeze({ id: 'hardcore', label: 'Hardcore (Lv.70–99)', weeklyCapLt: 180000 }),
  endgame: Object.freeze({ id: 'endgame', label: 'Endgame HN (Lv.100+)', weeklyCapLt: 225000 }),
});

export const BRIDGE_BRACKETS_DATA = Object.freeze([
  Object.freeze({ index: 0, label: 'Bậc 1 (0–25%)', share: 0.25, rate: 1.25 }),
  Object.freeze({ index: 1, label: 'Bậc 2 (25–55%)', share: 0.30, rate: 1.65 }),
  Object.freeze({ index: 2, label: 'Bậc 3 (55–80%)', share: 0.25, rate: 2.05 }),
  Object.freeze({ index: 3, label: 'Bậc 4 (80–100%)', share: 0.20, rate: 2.50 }),
]);

export const WEB_SHOP_CATALOG = Object.freeze([
  { id: 'tower_reset_card', category: 'reset_card', name: 'Thẻ Reset Lượt Đi Tháp', priceTl: 12500, weeklyLimit: 3, description: 'Hồi đầy 5/5 lượt khiêu chiến Tháp Thí Luyện trong ngày.' },
  { id: 'team_tower_reset_card', category: 'reset_card', name: 'Thẻ Tẩy Tủy Tam Thú', priceTl: 18000, weeklyLimit: 2, description: 'Cộng +5 lượt khiêu chiến Tam Thú Thần Tháp trong ngày.' },
  { id: 'dungeon_reset_card', category: 'reset_card', name: 'Thẻ Khai Mở Bí Cảnh', priceTl: 16000, weeklyLimit: 2, description: 'Cộng +1 lượt Bí Cảnh Cổ Mộ (/dungeon) trong ngày.' },
  { id: 'tournament_reset_card', category: 'reset_card', name: 'Thẻ Chiêu Chiến Vạn Giới', priceTl: 22000, weeklyLimit: 2, description: 'Cộng +1 lượt cá nhân Đấu Trường Vạn Giới (/tournament).' },
  { id: 'enchant_stone', category: 'enchant_stone', name: 'Đá Khắc Ấn', priceTl: 1400, weeklyLimit: 25, description: 'Cường hóa phẩm chất D→C→B→A→S cho Linh Thú & Pháp Bảo.' },
  { id: 'pet_star_stone', category: 'enchant_stone', name: 'Tinh Thạch Nâng Sao', priceTl: 1100, weeklyLimit: 30, description: 'Nguyên liệu đột phá cấp Sao cho Linh Thú.' },
  { id: 'pet_bond_card', category: 'pet_gift', name: 'Thẻ Thiện Cảm Linh Thú', priceTl: 4500, weeklyLimit: 10, description: 'Tặng +250 điểm Thiện Cảm cho Linh Thú.' },
  { id: 'pill_ess_1', category: 'pet_gift', name: 'Linh Quả Thanh Tâm Đan', priceTl: 2800, weeklyLimit: 15, description: 'Tăng +1.200 EXP trực tiếp hoặc +45 Thiện Cảm cho Linh Thú.' },
  { id: 'title_van_gioi_vuong_gia', category: 'royal_title', name: 'Danh Hiệu Hoàng Gia: Vạn Giới Vương Giả', priceTl: 95000, weeklyLimit: 1, description: 'Danh hiệu độc quyền mùa giải Vạn Giới Chinh Đồ hiển thị trên hồ sơ.' },
  { id: 'title_thien_do_thuong_ho', category: 'royal_title', name: 'Danh Hiệu Hoàng Gia: Thiên Đô Thương Hầu', priceTl: 65000, weeklyLimit: 1, description: 'Danh hiệu thương hội Vạn Giới Thiên Đô dành cho đại thương nhân.' },
  { id: 'frame_thien_do_hoang_kim', category: 'royal_frame', name: 'Khung Viền Hoàng Gia: Thiên Đô Hoàng Kim', priceTl: 120000, weeklyLimit: 1, description: 'Khung trang trí Hoàng Gia Vạn Giới Chinh Đồ (thuần thẩm mỹ chiến lược).' },
].map((it) => Object.freeze(it)));

/**
 * Computes 1-way Discord LT -> Tri Linh deposit preview (`10.000 LT = 2.000 TL`,
 * daily cap `2.000 TL`, weekly cap `10.000 TL`, non-bridgeable internal capital).
 */
export function computeDepositPreview({
  ltRequested = 2000,
  dailyUsedTl = 0,
  weeklyUsedTl = 0,
} = {}) {
  const step = DEPOSIT_CONFIG.minLt;
  const rawReq = Math.max(0, Math.floor(Number(ltRequested) || 0));
  const alignedReq = Math.floor(rawReq / step) * step;
  const rawTlCredited = Math.floor(alignedReq / DEPOSIT_CONFIG.ltPerTl);

  const safeDailyUsed = Math.max(0, Math.floor(Number(dailyUsedTl) || 0));
  const safeWeeklyUsed = Math.max(0, Math.floor(Number(weeklyUsedTl) || 0));
  const dailyRemainingTl = Math.max(0, DEPOSIT_CONFIG.dailyCapTl - safeDailyUsed);
  const weeklyRemainingTl = Math.max(0, DEPOSIT_CONFIG.weeklyCapTl - safeWeeklyUsed);
  const maxAllowedTl = Math.min(dailyRemainingTl, weeklyRemainingTl);
  const maxAllowedLt = maxAllowedTl * DEPOSIT_CONFIG.ltPerTl;

  const exceedsCap = rawTlCredited > maxAllowedTl;
  const tlCredited = exceedsCap ? 0 : rawTlCredited;
  const ltSpent = exceedsCap ? 0 : alignedReq;
  const canSubmit = alignedReq >= step && !exceedsCap && tlCredited > 0;

  return {
    ltRequested: alignedReq,
    ltSpent,
    tlCredited,
    dailyUsedTl: safeDailyUsed,
    dailyCapTl: DEPOSIT_CONFIG.dailyCapTl,
    dailyRemainingTl,
    weeklyUsedTl: safeWeeklyUsed,
    weeklyCapTl: DEPOSIT_CONFIG.weeklyCapTl,
    weeklyRemainingTl,
    maxAllowedTl,
    maxAllowedLt,
    exceedsCap,
    canSubmit,
  };
}

/**
 * Computes progressive TL -> LT preview, Activity Seal cap, Operating Floor breach flag,
 * non-bridgeable starter/deposit guard, and PvP spoils isolation parity with `realmBridgeAndShopService.js`.
 */
export function computeProgressiveBridgePreview({
  tlRequested = 0,
  alreadyClaimedLt = 0,
  tierId = 'midgame',
  pureTl = 0,
  nonBridgeableTl = 0,
  pvpLootTl = 0,
  weeklyGrossTl = 0,
  weeklySpentTl = 0,
  activitySealPassed = true,
} = {}) {
  const tierKey = String(tierId || 'midgame').toLowerCase();
  const tierMeta = Object.hasOwn(ECONOMY_TIERS_DATA, tierKey)
    ? ECONOMY_TIERS_DATA[tierKey]
    : ECONOMY_TIERS_DATA.midgame;

  const baseCapLt = tierMeta.weeklyCapLt;
  const sealOk = activitySealPassed !== false;
  const effectiveCapLt = sealOk ? baseCapLt : Math.floor(baseCapLt * 0.35);

  const safePureTl = Math.max(0, Math.floor(Number(pureTl) || 0));
  const safeNonBridgeableTl = Math.min(safePureTl, Math.max(0, Math.floor(Number(nonBridgeableTl) || 0)));
  const safeBridgeablePureTl = Math.max(0, safePureTl - safeNonBridgeableTl);
  const safePvpLootTl = Math.max(0, Math.floor(Number(pvpLootTl) || 0));
  const pvpRetainedAfterBurn = Math.floor(safePvpLootTl * (1 - PVP_LOOT_BURN_RATIO));

  const claimed = Math.max(0, Math.min(effectiveCapLt, Math.floor(Number(alreadyClaimedLt) || 0)));
  const remainingCapLt = Math.max(0, effectiveCapLt - claimed);
  const rawReqTl = Math.max(0, Math.floor(Number(tlRequested) || 0));
  const reqTl = Math.min(rawReqTl, safeBridgeablePureTl);

  const safeGrossTl = Math.max(0, Math.floor(Number(weeklyGrossTl) || 0));
  const safeSpentTl = Math.max(0, Math.floor(Number(weeklySpentTl) || 0));
  const requiredFloorTl = Math.floor(safeGrossTl * OPERATING_FLOOR_RATIO);
  const reservedOperating = Math.max(0, safePureTl - reqTl);
  const operatingFloorBreach = safeGrossTl > 0 && (safeSpentTl + reservedOperating) < requiredFloorTl;

  const breakdown = [];
  let ltOut = 0;
  let tlConsumed = 0;

  if (operatingFloorBreach) {
    ltOut = Math.min(remainingCapLt, Math.floor(reqTl / OPERATING_FLOOR_PENALTY_RATE));
    tlConsumed = Math.min(reqTl, ltOut * OPERATING_FLOOR_PENALTY_RATE);
  } else {
    let remain = reqTl;
    let cumShare = 0;
    let prevEnd = 0;

    for (let i = 0; i < BRIDGE_BRACKETS_DATA.length; i += 1) {
      const br = BRIDGE_BRACKETS_DATA[i];
      cumShare += br.share;
      const isLast = i === BRIDGE_BRACKETS_DATA.length - 1;
      const bracketEnd = isLast ? effectiveCapLt : Math.round(effectiveCapLt * cumShare);
      const bracketStart = prevEnd;
      prevEnd = bracketEnd;

      const cursor = Math.max(claimed, bracketStart);
      const availLt = Math.max(0, bracketEnd - cursor);
      let takeLt = 0;
      let tlCost = 0;

      if (claimed < bracketEnd && remain > 0 && availLt > 0) {
        const ratePct = Math.round(br.rate * 100);
        const affordLt = Math.floor((remain * 100) / ratePct);
        takeLt = Math.min(availLt, affordLt);
        if (takeLt > 0) {
          tlCost = Math.ceil((takeLt * ratePct) / 100);
          ltOut += takeLt;
          tlConsumed += tlCost;
          remain -= tlCost;
        }
      }

      breakdown.push({
        index: i,
        label: br.label,
        rate: br.rate,
        capSliceLt: Math.max(0, bracketEnd - bracketStart),
        ltOut: takeLt,
        tlConsumed: tlCost,
      });
    }
  }

  return {
    tierId: tierMeta.id,
    tierLabel: tierMeta.label,
    activitySealPassed: sealOk,
    baseCapLt,
    effectiveCapLt,
    alreadyClaimedLt: claimed,
    remainingCapLt,
    pureTl: safePureTl,
    nonBridgeableTl: safeNonBridgeableTl,
    bridgeablePureTl: safeBridgeablePureTl,
    pvpLootTl: safePvpLootTl,
    pvpLootBlocked: true,
    pvpRetainedAfterBurn,
    tlRequested: rawReqTl,
    tlConsumed,
    ltOut,
    operatingFloorBreach,
    requiredFloorTl,
    currentOperatingCoverageTl: safeSpentTl + reservedOperating,
    citadelLevelPenalty: operatingFloorBreach ? -2 : 0,
    bridgeLockDays: operatingFloorBreach ? 7 : 0,
    operatingWarning: operatingFloorBreach
      ? 'VI PHẠM SÀN VẬN HÀNH 70%: Bị phạt tỷ giá 10 TL = 1 LT, cháy 35% dự trữ, sụp -2 cấp Thành & khóa cầu 7 ngày!'
      : null,
    breakdown,
  };
}

/**
 * Filters Web Shop items by category while enforcing zero banned endgame currencies/relics.
 */
export function filterWebShopItems(category = 'all') {
  const cat = String(category || 'all').trim().toLowerCase();
  return WEB_SHOP_CATALOG.filter((item) => {
    if (BANNED_WEB_SHOP_PATTERN.test(item.id)) return false;
    if (cat === 'all') return true;
    if (cat === 'royal') return item.category === 'royal_title' || item.category === 'royal_frame';
    return item.category === cat;
  });
}

function makeIdempotencyKey(prefix) {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

/**
 * Mounts the Progressive Bridge & Web Shop panel inside `#panelSlotBridge`.
 */
export function mountBridgeShopPanel(containerEl, ctx = {}) {
  if (!containerEl) return { update() {}, destroy() {} };

  let state = ctx.state || {};
  let tlRequested = 15000;
  let depositLtRequested = 2000;
  let shopCategory = 'all';
  let notice = null;
  let destroyed = false;

  function render() {
    if (destroyed) return;
    const econ = state.economy || {};
    const isAuth = state.authenticated === true;
    const pureTl = Math.max(0, Math.floor(Number(econ.pureTl ?? (isAuth ? 0 : 85000))));
    const nonBridgeableTl = Math.min(pureTl, Math.max(0, Math.floor(Number(econ.nonBridgeableTl ?? 0))));
    const pvpLootTl = Math.max(0, Math.floor(Number(econ.pvpLootTl ?? (isAuth ? 0 : 14000))));
    const tierId = econ.tierId || (isAuth ? 'casual' : 'midgame');
    const claimedLt = Math.max(0, Math.floor(Number(econ.claimedWeekLt ?? (isAuth ? 0 : 18000))));
    const weeklyGrossTl = Math.max(0, Math.floor(Number(econ.weeklyGrossTl ?? (isAuth ? 0 : 120000))));
    const weeklySpentTl = Math.max(0, Math.floor(Number(econ.weeklySpentTl ?? (isAuth ? 0 : 62000))));
    const activitySealPassed = isAuth ? econ.activitySealPassed === true : econ.activitySealPassed !== false;
    const depositDailyUsedTl = Math.max(0, Math.floor(Number(econ.depositDailyUsedTl ?? 0)));
    const depositWeeklyUsedTl = Math.max(0, Math.floor(Number(econ.depositWeeklyUsedTl ?? 0)));
    const weeklyPurchases = econ.weeklyShopPurchases || {};

    const bridgeableCapTl = Math.max(0, pureTl - nonBridgeableTl);
    if (tlRequested > bridgeableCapTl) tlRequested = bridgeableCapTl;

    const preview = computeProgressiveBridgePreview({
      tlRequested,
      alreadyClaimedLt: claimedLt,
      tierId,
      pureTl,
      nonBridgeableTl,
      pvpLootTl,
      weeklyGrossTl,
      weeklySpentTl,
      activitySealPassed,
    });

    const capPct = Math.min(100, Math.round((preview.alreadyClaimedLt / Math.max(1, preview.effectiveCapLt)) * 100));

    const walletCard = makePanelCard(
      {
        eyebrow: `${preview.tierLabel.toUpperCase()} • TRẦN TUẦN`,
        title: 'Ngân Khố Tri Linh & Dấu Hoạt Động',
        badgeText: preview.activitySealPassed ? 'Đạt Dấu Hoạt Động' : 'Thiếu Dấu (-65%)',
        badgeTone: preview.activitySealPassed ? 'jade' : 'cinnabar',
      },
      el('div', { className: 'dual-metric-grid tnum' },
        makeMetricTile('Tri Linh Sạch (Đổi LT)', `${formatViNumber(preview.bridgeablePureTl)} TL`, 'jade'),
        makeMetricTile('Chiến Lợi Phẩm PvP (Khóa Cầu)', `${formatViNumber(preview.pvpLootTl)} TL`, 'danger'),
      ),
      el('div', { className: 'eta-table' },
        el('div', { className: 'eta-row tnum' },
          el('span', { text: 'Vốn Khóa Nội Bộ (10k Khai Quốc + Nạp LT)' }),
          el('strong', { text: `${formatViNumber(preview.nonBridgeableTl)} TL` }),
        ),
      ),
      el('div', { className: 'cap-progress-wrap' },
        el('div', { className: 'slider-head tnum' },
          el('span', { text: 'Hạn Mức Linh Thạch Tuần' }),
          el('strong', { text: `${formatViNumber(preview.alreadyClaimedLt)} / ${formatViNumber(preview.effectiveCapLt)} LT (${capPct}%)` }),
        ),
        el('div', { className: 'cap-bar-track' },
          el('div', { className: 'cap-bar-fill', style: `width: ${capPct}%` }),
        ),
      ),
      el('p', {
        className: 'ctrl-hint',
        text: 'Vốn Khai Quốc (+10.000 TL) và Tri Linh nạp từ Discord được ưu tiên chi tiêu nội bộ trước nhưng không thể rút ngược ra LT. Chiến lợi phẩm PvP đốt 60% khi cướp.',
      }),
      makeNoticeBanner(
        preview.activitySealPassed
          ? 'Dấu Hoạt Động: Đã đạt chuẩn tuần (hưởng 100% trần rút LT). Kiếm Tri Linh Sạch qua: Khai thác → Tinh luyện → Bán tại 20 Thành Thương, Rương Cổ Tháp Mê Cung 7 ngày hoặc thu phí Thị Trấn Cổng Mê Cung.'
          : 'Dấu Hoạt Động (Thiếu Dấu -65%): Cần hoàn thành hoạt động thực tế trong tuần (khai thác, giao thương hoặc chinh chiến tại Vạn Giới) để mở lại 100% trần rút LT. Kiếm Tri Linh Sạch qua giao thương 20 Thành Thương & Cổ Tháp Mê Cung.',
        preview.activitySealPassed ? 'jade' : 'gold',
      ),
    );

    const depPreviewInit = computeDepositPreview({
      ltRequested: depositLtRequested,
      dailyUsedTl: depositDailyUsedTl,
      weeklyUsedTl: depositWeeklyUsedTl,
    });
    const depReadout = el('strong', {
      text: `${formatViNumber(depPreviewInit.ltRequested)} LT → +${formatViNumber(Math.floor(depPreviewInit.ltRequested / DEPOSIT_CONFIG.ltPerTl))} TL`,
    });
    const depBadge = el('span', {
      className: `status-tag ${depPreviewInit.canSubmit ? 'status-tag--jade' : 'status-tag--cinnabar'} tnum`,
      text: `+${formatViNumber(depPreviewInit.tlCredited)} TL`,
    });
    const depLiveBox = el('div', { className: 'panel-stack-inner' });

    function refreshDepositSummary() {
      const nextDep = computeDepositPreview({
        ltRequested: depositLtRequested,
        dailyUsedTl: depositDailyUsedTl,
        weeklyUsedTl: depositWeeklyUsedTl,
      });
      const projectedTl = Math.floor(nextDep.ltRequested / DEPOSIT_CONFIG.ltPerTl);
      depReadout.textContent = `${formatViNumber(nextDep.ltRequested)} LT → +${formatViNumber(projectedTl)} TL`;
      setStatusBadge(
        depBadge,
        nextDep.exceedsCap ? 'Vượt Trần Nạp' : `+${formatViNumber(nextDep.tlCredited)} TL`,
        nextDep.canSubmit ? 'jade' : 'cinnabar',
      );
      setChildren(
        depLiveBox,
        nextDep.exceedsCap
          ? makeNoticeBanner(
              `Vượt hạn mức nạp cho phép (còn tối đa +${formatViNumber(nextDep.maxAllowedTl)} TL = ${formatViNumber(nextDep.maxAllowedLt)} LT).`,
              'cinnabar',
            )
          : null,
        el('div', { className: 'eta-table' },
          el('div', { className: 'eta-row tnum' },
            el('span', { text: 'Trần Nạp Ngày (UTC+7)' }),
            el('strong', { text: `${formatViNumber(nextDep.dailyUsedTl)} / ${formatViNumber(nextDep.dailyCapTl)} TL` }),
          ),
          el('div', { className: 'eta-row tnum' },
            el('span', { text: 'Trần Nạp Tuần (Thứ 2 UTC+7)' }),
            el('strong', { text: `${formatViNumber(nextDep.weeklyUsedTl)} / ${formatViNumber(nextDep.weeklyCapTl)} TL` }),
          ),
        ),
        el('div', { className: 'panel-btn-row' },
          el('button', {
            type: 'button',
            className: 'panel-btn panel-btn--jade',
            disabled: !nextDep.canSubmit,
            dataset: { action: 'bridge-deposit' },
            text: `Nạp Vào Vạn Giới (+${formatViNumber(nextDep.tlCredited)} TL)`,
            onClick: async () => {
              if (!nextDep.canSubmit) return;
              if (typeof ctx.onAction === 'function') {
                const res = await ctx.onAction('bridge_deposit', {
                  ltAmount: nextDep.ltSpent,
                  tlCredited: nextDep.tlCredited,
                  idempotencyKey: makeIdempotencyKey('deposit'),
                });
                if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
                render();
              }
            },
          }),
        ),
      );
    }

    const depSlider = el('input', {
      type: 'range',
      className: 'panel-range',
      min: String(DEPOSIT_CONFIG.minLt),
      max: String(DEPOSIT_CONFIG.unitLt),
      step: String(DEPOSIT_CONFIG.minLt),
      value: String(Math.max(DEPOSIT_CONFIG.minLt, Math.min(DEPOSIT_CONFIG.unitLt, depositLtRequested))),
      ariaLabel: 'Số Linh Thạch Discord muốn nạp sang Tri Linh Vạn Giới',
      onInput: (ev) => {
        depositLtRequested = Math.max(
          DEPOSIT_CONFIG.minLt,
          Math.min(DEPOSIT_CONFIG.unitLt, Math.floor(Number(ev.target.value) || DEPOSIT_CONFIG.minLt)),
        );
        refreshDepositSummary();
      },
    });
    refreshDepositSummary();

    const depositCard = makePanelCard(
      {
        eyebrow: 'NẠP 1 CHIỀU • 10.000 LT = 2.000 TRI LINH',
        title: 'Nạp Vốn Khai Quốc (LT Discord → Tri Linh)',
        iconNode: makeSpriteThumb('vg_ref_44_tri_linh', 'Nạp Tri Linh', { size: 36 }),
        badgeNode: depBadge,
      },
      el('div', { className: 'slider-block' },
        el('div', { className: 'slider-head tnum' },
          el('span', { text: 'Số Linh Thạch Muốn Nạp' }),
          depReadout,
        ),
        depSlider,
      ),
      depLiveBox,
      el('p', {
        className: 'ctrl-hint',
        text: 'Tỉ lệ cố định 10.000 LT = 2.000 TL (tối thiểu 500 LT), giới hạn 2.000 TL/ngày & 10.000 TL/tuần; vốn nạp khóa nội bộ, không rút ngược về Discord LT.',
      }),
    );

    const tlReadout = el('strong', { text: `${formatViNumber(preview.tlRequested)} TL → ${formatViNumber(preview.ltOut)} LT` });
    const bridgeBadge = el('span', {
      className: `status-tag ${preview.operatingFloorBreach ? 'status-tag--cinnabar' : 'status-tag--gold'} tnum`,
      text: `+${formatViNumber(preview.ltOut)} LT`,
    });
    const bridgeLiveBox = el('div', { className: 'panel-stack-inner' });

    function refreshBridgeSummary() {
      const next = computeProgressiveBridgePreview({
        tlRequested,
        alreadyClaimedLt: claimedLt,
        tierId,
        pureTl,
        nonBridgeableTl,
        pvpLootTl,
        weeklyGrossTl,
        weeklySpentTl,
        activitySealPassed,
      });
      tlReadout.textContent = `${formatViNumber(next.tlRequested)} TL → ${formatViNumber(next.ltOut)} LT`;
      setStatusBadge(
        bridgeBadge,
        next.operatingFloorBreach ? `+${formatViNumber(next.ltOut)} LT • Phạt Sàn 70%` : `+${formatViNumber(next.ltOut)} LT`,
        next.operatingFloorBreach ? 'cinnabar' : 'gold',
      );
      const rows = (next.breakdown.length > 0 ? next.breakdown : BRIDGE_BRACKETS_DATA.map((b) => ({
        label: b.label,
        rate: b.rate,
        ltOut: 0,
      }))).map((row) => el(
        'div',
        { className: 'eta-row tnum' },
        el('span', { text: `${row.label} • ${String(row.rate).replace('.', ',')} TL = 1 LT` }),
        el('strong', { text: row.ltOut > 0 ? `+${formatViNumber(row.ltOut)} LT` : '0 LT' }),
      ));

      setChildren(
        bridgeLiveBox,
        next.operatingFloorBreach ? makeNoticeBanner(next.operatingWarning, 'danger') : null,
        el('div', { className: 'eta-table' }, ...rows),
        el('div', { className: 'panel-btn-row' },
          el('button', {
            type: 'button',
            className: `panel-btn ${next.operatingFloorBreach ? 'panel-btn--danger' : 'panel-btn--gold'}`,
            disabled: next.ltOut <= 0 || next.remainingCapLt <= 0,
            dataset: { action: 'bridge-convert' },
            text: `Quy Đổi Sang Ví Discord (+${formatViNumber(next.ltOut)} LT)`,
            onClick: async () => {
              if (next.ltOut <= 0 || next.remainingCapLt <= 0) return;
              if (typeof ctx.onAction === 'function') {
                const res = await ctx.onAction('bridge_convert', {
                  tlAmount: next.tlConsumed || next.tlRequested,
                  ltOut: next.ltOut,
                  idempotencyKey: makeIdempotencyKey('bridge'),
                });
                if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
                render();
              }
            },
          }),
        ),
      );
    }

    const tlSlider = el('input', {
      type: 'range',
      className: 'panel-range',
      min: '0',
      max: String(Math.max(100, preview.bridgeablePureTl)),
      step: '500',
      value: String(tlRequested),
      disabled: preview.bridgeablePureTl <= 0,
      ariaLabel: 'Số Tri Linh sạch muốn quy đổi sang Linh Thạch',
      onInput: (ev) => {
        tlRequested = Math.max(0, Math.min(preview.bridgeablePureTl, Math.floor(Number(ev.target.value) || 0)));
        refreshBridgeSummary();
      },
    });

    refreshBridgeSummary();

    const bridgeCard = makePanelCard(
      {
        eyebrow: 'CẦU NỐI LŨY TIẾN • 4 BẬC CHỐNG LẠM PHÁT',
        title: 'Quy Đổi Tri Linh → Linh Thạch',
        iconNode: makeSpriteThumb('vg_ref_44_tri_linh', 'Đồng Tiền Tri Linh', { size: 36 }),
        badgeNode: bridgeBadge,
      },
      makeNoticeBanner(
        `Quy Tắc Sàn Vận Hành 70%: Cần giữ lại hoặc đã chi ít nhất 70% thu nhập Tri Linh tuần vào vận hành Thành/Quân (${formatViNumber(preview.currentOperatingCoverageTl)} / ${formatViNumber(preview.requiredFloorTl)} TL). Rút quá sàn 70% sẽ bị phạt tỷ giá 10 TL = 1 LT, cháy 35% dự trữ, sụp -2 cấp Thành và khóa cầu 7 ngày.`,
        'azure',
      ),
      el('div', { className: 'slider-block' },
        el('div', { className: 'slider-head tnum' },
          el('span', { text: 'Số Tri Linh Quy Đổi' }),
          tlReadout,
        ),
        tlSlider,
      ),
      bridgeLiveBox,
    );

    const catButtons = [
      { key: 'all', label: 'Tất Cả' },
      { key: 'reset_card', label: 'Thẻ Reset' },
      { key: 'enchant_stone', label: 'Cường Hóa' },
      { key: 'pet_gift', label: 'Quà Pet' },
      { key: 'royal', label: 'Danh Hiệu / Khung' },
    ].map((c) => el('button', {
      type: 'button',
      className: `chip-btn${shopCategory === c.key ? ' is-active' : ''}`,
      dataset: { shopCat: c.key },
      text: c.label,
      onClick: () => {
        shopCategory = c.key;
        render();
      },
    }));

    const totalSpendableTl = pureTl + pvpLootTl;
    const shopItems = filterWebShopItems(shopCategory).map((item) => {
      const bought = Math.max(0, Math.floor(Number(weeklyPurchases[item.id] || 0)));
      const remainLimit = Math.max(0, item.weeklyLimit - bought);
      const canBuy = remainLimit > 0 && totalSpendableTl >= item.priceTl;

      return el(
        'div',
        { className: 'shop-item-card' },
        el('div', { className: 'shop-item-head' },
          el('strong', { text: item.name }),
          el('span', { className: 'status-tag status-tag--gold tnum', text: `${formatViNumber(item.priceTl)} TL` }),
        ),
        el('p', { className: 'ctrl-hint', text: item.description }),
        el('div', { className: 'shop-item-foot' },
          el('span', { className: 'shop-limit tnum', text: `Tuần: ${bought}/${item.weeklyLimit}` }),
          el('button', {
            type: 'button',
            className: 'panel-btn panel-btn--jade panel-btn--sm',
            disabled: !canBuy,
            dataset: { action: 'shop-buy', itemId: item.id },
            text: remainLimit === 0 ? 'Hết Lượt Tuần' : 'Mua Vật Phẩm',
            onClick: async () => {
              if (!canBuy) return;
              if (typeof ctx.onAction === 'function') {
                const res = await ctx.onAction('shop_buy', {
                  itemId: item.id,
                  qty: 1,
                  priceTl: item.priceTl,
                  idempotencyKey: makeIdempotencyKey(`shop_${item.id}`),
                });
                if (res?.message) notice = { message: res.message, tone: res.ok === false ? 'danger' : 'jade' };
                render();
              }
            },
          }),
        ),
      );
    });

    const shopCard = makePanelCard(
      {
        eyebrow: 'Thuần Hỗ Trợ • Không Bán Đạo Tinh / Cứu Cực',
        title: 'Cửa Hàng Hỗ Trợ & Danh Hiệu Hoàng Gia',
        badgeText: `${shopItems.length} Vật Phẩm`,
        badgeTone: 'jade',
      },
      el('div', { className: 'shop-filter-row', role: 'group', ariaLabel: 'Lọc danh mục Shop Web Tri Linh' }, ...catButtons),
      el('div', { className: 'shop-grid' }, ...shopItems),
    );

    const nodes = [];
    if (notice) nodes.push(makeNoticeBanner(notice.message, notice.tone));
    nodes.push(walletCard, depositCard, bridgeCard, shopCard);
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
