/**
 * sumi-realm/src/app.js
 * Unified bootstrapper for Vạn Giới Chinh Đồ (`realm.thodong.com`):
 * - Boots 60 FPS 3-LOD Hex Engine, Minimap, Fog, Overlays, Inspector & Auth/WS.
 * - Mounts all 6 Task 8 interactive gameplay panels + 2-Step Pet Permadeath Modal.
 * - Runs clean Guest Preview simulation (zero unauthenticated 401 calls) or live `/api/realm/*` sync when authenticated.
 */

import {
  BIOMES_DATA,
  CAPITAL_Q,
  CAPITAL_R,
  CITADEL_LEVELS,
  DEFAULT_CDN_BASE,
  FACILITY_RENDER_META,
  OUTPOST_CONSTANTS,
  OUTPOST_LEVELS,
  OUTPOST_SPECIALTIES,
  RAW_ID_TO_CODEX_ID,
  RAW_RESOURCE_NAMES,
  computeCitadelHexes,
  computeOutpostHexes,
  createHexMapEngine,
  getMaxOutpostsForCitadelLevel,
  getTileData,
  hexDistance,
  isImperialCapitalHex,
  isInsideNoBaseCore,
} from './mapEngine.js?v=302';
import {
  el,
  formatDurationMs,
  formatPaceVi,
  formatViNumber,
  makeMetricTile,
  makeNoticeBanner,
  makeSpriteThumb,
  setChildren,
} from './panels/panelDom.js?v=302';
import { createSfxEngine } from './sfxEngine.js?v=302';
import {
  apiGet,
  apiPost,
  buildDiscordLoginUrl,
  fetchRealmSession,
  logoutRealmSession,
} from './authClient.js?v=302';
import { connectRealmHubWs } from './wsClient.js?v=302';
import { mountPetPermadeathModal } from './panels/petPermadeathModal.js?v=302';
import { mountDispatchModal } from './panels/dispatchModal.js?v=302';
import {
  CLIENT_CITADEL_UPGRADE_REQUIREMENTS,
  evaluateClientCitadelUpgradeReadiness,
  formatBasePlacementVerdict,
  mountCitadelPanel,
} from './panels/citadelPanel.js?v=302';
import {
  computeLiveMarchSupplyStatus,
  formatMarchSupplySummaryText,
  formatSurvivalDuration,
  mountMarchPanel,
} from './panels/marchPanel.js?v=302';
import { mountTradeDiplomacyPanel } from './panels/tradeDiplomacyPanel.js?v=302';
import { mountLabyrinthPanel } from './panels/labyrinthPanel.js?v=302';
import { mountBridgeShopPanel } from './panels/bridgeShopPanel.js?v=302';
import {
  createSandboxFetchWrapper,
  isSandboxModeEnabled,
  mountSandboxHarness,
  resolveSandboxAgentId,
} from './panels/sandboxHarness.js?v=302';

const STAGE_INTERVAL_DAYS_CLIENT = 3;
const STAGE_ROADMAP_CLIENT_DEFS = Object.freeze([
  { stage: 1, title: 'Stage 1 • Khai Quốc', shortTitle: 'Khai Quốc', daysLabel: 'N1–N3', citadelMaxLevel: 3, summary: 'Thành Lv.1–3, Nông Trại, Mỏ Tài Nguyên, Lò Tinh Luyện & quân cơ bản.' },
  { stage: 2, title: 'Stage 2 • Thương Đạo', shortTitle: 'Thương Đạo', daysLabel: 'N4–N6', citadelMaxLevel: 5, summary: 'Thành Lv.4–5, Nội Chính Đời Sống, Đồng Minh, Auto-Trade, Bến Sông & Cổ Tháp Mê Cung.' },
  { stage: 3, title: 'Stage 3 • Tinh Nhuệ', shortTitle: 'Tinh Nhuệ', daysLabel: 'N7–N9', citadelMaxLevel: 7, summary: 'Thành Lv.6–7, Giáo Trường Tinh Nhuệ, Công Thành PvP & điều 5 Linh Thú độc lập.' },
  { stage: 4, title: 'Stage 4 • Đế Đô Quyết Chiến', shortTitle: 'Đế Đô Quyết Chiến', daysLabel: 'N10+', citadelMaxLevel: 8, summary: 'Thành Lv.8 (19 Ô), Tranh Bá Vạn Giới Thiên Đô & Triều Cường Cuối Mùa.' },
]);

/**
 * Formats a stage countdown in compact Vietnamese (`1ng 20g`, `14g 35p`, `42p 10s`, `0s`).
 */
export function formatStageCountdownCompact(totalSec) {
  const sec = Math.max(0, Math.floor(Number(totalSec) || 0));
  if (sec <= 0) return '0s';
  const days = Math.floor(sec / 86_400);
  const hours = Math.floor((sec % 86_400) / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const remSec = sec % 60;
  if (days > 0) return `${days}ng ${String(hours).padStart(2, '0')}g`;
  if (hours > 0) return `${hours}g ${String(mins).padStart(2, '0')}p`;
  if (mins > 0) return `${mins}p ${String(remSec).padStart(2, '0')}s`;
  return `${remSec}s`;
}

function buildClientStageTimelineFallback(currentStage = 1, startsAt = null, nowMs = Date.now()) {
  const safeStage = Math.max(1, Math.min(4, Math.floor(Number(currentStage) || 1)));
  const intervalMs = STAGE_INTERVAL_DAYS_CLIENT * 86_400_000;
  const parsedStart = startsAt ? Date.parse(startsAt) : NaN;
  const startMs = Number.isFinite(parsedStart)
    ? parsedStart
    : (nowMs - ((safeStage - 1) * intervalMs + 28 * 3_600_000));
  const nextStage = safeStage < 4 ? safeStage + 1 : null;
  const nextUnlockMs = nextStage !== null ? startMs + (nextStage - 1) * intervalMs : null;
  const nextStageCountdownSec = nextUnlockMs !== null
    ? Math.max(0, Math.ceil((nextUnlockMs - nowMs) / 1000))
    : 0;
  const nextStageUnlockAt = nextUnlockMs !== null ? new Date(nextUnlockMs).toISOString() : null;
  const stageUnlockDates = {
    1: new Date(startMs).toISOString(),
    2: new Date(startMs + intervalMs).toISOString(),
    3: new Date(startMs + 2 * intervalMs).toISOString(),
    4: new Date(startMs + 3 * intervalMs).toISOString(),
  };
  return {
    stage: safeStage,
    currentStage: safeStage,
    intervalDays: STAGE_INTERVAL_DAYS_CLIENT,
    startsAt: new Date(startMs).toISOString(),
    nextStage,
    nextStageCountdownSec,
    nextStageUnlockAt,
    stageUnlockDates,
    stages: STAGE_ROADMAP_CLIENT_DEFS.map((def) => {
      const unlockAt = stageUnlockDates[def.stage];
      const uMs = Date.parse(unlockAt);
      return {
        ...def,
        unlockAt,
        countdownSec: def.stage <= safeStage ? 0 : Math.max(0, Math.ceil((uMs - nowMs) / 1000)),
        unlocked: def.stage <= safeStage,
        isCurrent: def.stage === safeStage,
      };
    }),
  };
}

const WATER_LABELS_VI = Object.freeze({
  river: 'Sông',
  lake: 'Hồ',
  sea: 'Biển',
  oasis: 'Ốc Đảo',
});

const SEASON_VI_LABELS = Object.freeze({
  spring: 'Xuân',
  summer: 'Hạ',
  autumn: 'Thu',
  winter: 'Đông',
});

function makeClientIdemKey(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function deriveLeadUnit(payload = {}) {
  if (payload.isRiverBoat) return 'boat';
  const units = payload.units && typeof payload.units === 'object' ? payload.units : {};
  let totalCombat = 0;
  let bestKey = 'infantry';
  let bestCount = 0;
  for (const [key, rawCount] of Object.entries(units)) {
    const cnt = Math.max(0, Math.floor(Number(rawCount) || 0));
    if (cnt <= 0) continue;
    if (key !== 'worker') totalCombat += cnt;
    if (cnt > bestCount) {
      bestCount = cnt;
      bestKey = key;
    }
  }
  if ((Number(payload.wagonsCount) || 0) > 0 && totalCombat === 0) {
    return 'wagon';
  }
  return bestKey;
}

/**
 * Creates a complete, realistic Vietnamese demo state for Guest Preview mode
 * so every panel & the 2-step Pet Permadeath modal work interactively with 0 network 401s.
 */
export function createInitialDemoState() {
  const initCoord = { q: 296, r: 558 };
  const initTile = getTileData(initCoord.q, initCoord.r);
  return {
    authenticated: false,
    mode: 'guest_preview',
    currentStage: 3,
    stageTimeline: buildClientStageTimelineFallback(3),
    upgradeReadiness: null,
    season: 'spring',
    timeOfDay: 'day',
    seasonSeed: undefined,
    newbieShieldRemainingMs: 4 * 86_400_000 + 6 * 3_600_000,
    citadel: {
      citadel_id: 'demo_cit_1',
      name: 'Thanh Thảo Thành',
      center_q: initCoord.q,
      center_r: initCoord.r,
      level: 3,
      biomeId: initTile.biomeId,
      foodGroups: 3,
      hasSpiritFruit: true,
    },
    otherCitadels: [
      { citadel_id: 'demo_npc_1', center_q: 265, center_r: 545, level: 4, ownerLabel: 'Huyết Lang Bang' },
      { citadel_id: 'demo_npc_2', center_q: 330, center_r: 585, level: 2, ownerLabel: 'Thiết Lô Trại' },
    ],
    outposts: [
      {
        outpost_id: 'demo_op_1',
        name: 'Đồn Điền Thanh Thảo',
        specialty: 'farm_estate',
        center_q: 309,
        center_r: 548,
        level: 1,
        status: 'active',
        hp: 600,
        max_hp: 600,
        def_power: 120,
        food_stock: 220,
        water_stock: 165,
        isInCore: false,
        upkeepTlPerDay: 120,
        garrison_json: { worker: 15, infantry: 15 },
        inventory_json: { raw_01_lua_gao: 40 },
        hexes: [{ q: 309, r: 548 }],
        facilities: [
          { q: 309, r: 548, slotIndex: 0, buildingId: 'agr_01_ruong_lua', facilityId: 'agr_01_ruong_lua', level: 1 },
        ],
        autoConvoy: { enabled: true, intervalHours: 6, safetyFloorPct: 25, direction: 'to_citadel', foodQty: 60, waterQty: 30, workersCount: 5 },
      },
    ],
    visibleOutposts: [],
    maxOutposts: 2,
    facilities: [
      { q: initCoord.q, r: initCoord.r, slotIndex: 0, facilityId: 'tuong_thanh', level: 2 },
      { q: initCoord.q, r: initCoord.r, slotIndex: 1, facilityId: 'gieng_nuoc', level: 2 },
      { q: initCoord.q, r: initCoord.r, slotIndex: 2, facilityId: 'an_ninh', level: 1 },
      { q: initCoord.q + 1, r: initCoord.r, slotIndex: 0, facilityId: 'ruong_lua', level: 2 },
      { q: initCoord.q + 1, r: initCoord.r, slotIndex: 1, facilityId: 'vuon_linh_qua', level: 1 },
      { q: initCoord.q, r: initCoord.r + 1, slotIndex: 0, facilityId: 'trai_gia_suc', level: 1 },
      { q: initCoord.q, r: initCoord.r + 1, slotIndex: 1, facilityId: 'lo_tinh_luyen', level: 2 },
      { q: initCoord.q, r: initCoord.r + 1, slotIndex: 2, facilityId: 'kho_ham_bang', level: 1 },
      { q: initCoord.q, r: initCoord.r + 1, slotIndex: 3, facilityId: 'thuong_mai', level: 1 },
      { q: initCoord.q - 1, r: initCoord.r, slotIndex: 0, facilityId: 'thap_trinh_sat', level: 1 },
    ],
    resourceNodes: [],
    autoTradeRule: { minMult: 1.4, maxMult: 1.8 },
    vassalState: { isVassal: false, overlordId: null, overlordName: null, tributePct: 0, rebellionEligibleAt: null, vassals: [] },
    battleReports: [],
    watchtowers: [
      { q: 292, r: 555, label: 'Tháp Canh Tây' },
      { q: 301, r: 554, label: 'Tháp Canh Bắc' },
    ],
    selectedHex: { ...initCoord },
    selectedTile: {
      ...initTile,
      biome: BIOMES_DATA[initTile.biomeId],
      fog: 2,
      inNoBaseCore: isInsideNoBaseCore(initCoord.q, initCoord.r),
    },
    marches: [
      {
        march_id: 'demo_march_cav',
        from: { q: 296, r: 558 },
        to: { q: 308, r: 550 },
        q: 302,
        r: 554,
        totalUnits: 60,
        leadUnit: 'cavalry',
        isHostile: false,
      },
      {
        march_id: 'demo_march_wagon',
        from: { q: 296, r: 558 },
        to: { q: 318, r: 552 },
        q: 309,
        r: 555,
        totalUnits: 40,
        leadUnit: 'wagon',
        isHostile: false,
      },
    ],
    exploredCorridors: [
      [296, 558, 302, 554, 7],
      [296, 558, 309, 555, 7],
    ],
    pets: [
      {
        pet_id: 101,
        name: 'Hồng Liên Hồ Đế',
        tier: 'Hồn Nguyên (Unique 1/1)',
        is_unique: true,
        commanderCap: 800,
        wallet_lt: 48500,
        status: 'idle',
        busyInExplorer: false,
        injured: false,
        equippedItems: [
          { item_id: 'weapon_chan_than_9', name: 'Thiên Hỏa Kiếm (Chân Thần)', category: 'weapon', is_signature: false, is_unique: false },
          { item_id: 'gem_unique_7', name: 'Hỗn Nguyên Châu 1/1', category: 'gem', is_signature: false, is_unique: true },
          { item_id: 'domain_than_canh_1', name: 'Thần Cảnh Cửu Vĩ', category: 'domain', is_signature: false, is_unique: false },
          { item_id: 'sig_hong_1', name: 'Hồng Liên Trấn (Cứu Cực)', category: 'signature', is_signature: true, is_unique: true },
        ],
      },
      {
        pet_id: 102,
        name: 'Vĩnh Dạ Tinh Linh',
        tier: 'Chân Thần',
        is_unique: false,
        commanderCap: 700,
        wallet_lt: 22000,
        status: 'idle',
        busyInExplorer: false,
        injured: false,
        equippedItems: [
          { item_id: 'weapon_chan_than_3', name: 'Nguyệt Quang Cung (Chân Thần)', category: 'weapon', is_signature: false, is_unique: false },
          { item_id: 'sig_vinh_da_1', name: 'Dạ Nguyệt Ấn (Cứu Cực)', category: 'signature', is_signature: true, is_unique: true },
        ],
      },
      {
        pet_id: 103,
        name: 'Hoàng Tuyền Minh Hậu',
        tier: 'Tối Thượng',
        is_unique: false,
        commanderCap: 600,
        wallet_lt: 15000,
        status: 'idle',
        busyInExplorer: true,
        injured: false,
        equippedItems: [
          { item_id: 'soul_chan_than_5', name: 'U Minh Hồn Thạch', category: 'soul', is_signature: false, is_unique: false },
        ],
      },
      {
        pet_id: 104,
        name: 'Bạch Trạch Thần Thú',
        tier: 'Thần Thoại',
        is_unique: false,
        commanderCap: 500,
        wallet_lt: 9500,
        status: 'idle',
        busyInExplorer: false,
        injured: false,
        equippedItems: [
          { item_id: 'gem_chan_than_2', name: 'Linh Tê Ngọc', category: 'gem', is_signature: false, is_unique: false },
        ],
      },
      {
        pet_id: 105,
        name: 'Băng Phượng Linh Tôn',
        tier: 'Tiên Phẩm',
        is_unique: false,
        commanderCap: 400,
        wallet_lt: 5200,
        status: 'idle',
        busyInExplorer: false,
        injured: false,
        equippedItems: [
          { item_id: 'weapon_tien_pham_1', name: 'Sương Hàn Phiến', category: 'weapon', is_signature: false, is_unique: false },
        ],
      },
    ],
    commerceLevel: 3,
    alliances: { 1: true },
    cityFavorability: { 1: 35, 16: 22, 8: 18, 0: 15 },
    armyUnits: {
      infantry: 80,
      cavalry: 60,
      archer: 20,
      shield: 20,
      mage: 0,
      beast_tamer: 0,
      scout: 20,
      siege: 0,
      worker: 40,
    },
    armyTotalCount: 240,
    foodStock: 250,
    waterStock: 250,
    warehouse: {
      items: {
        raw_01_lua_gao: 30,
        raw_10_hoa_tien_tra_mang: 25,
        ref_01_luong_kho: 40,
        ref_13_tra_tinh_tam: 25,
        ref_19_vat_lieu_tuong: 20,
        ref_21_go_dong_xe: 12,
        ref_20_da_khac_an: 10,
        wagon: 2,
        boat: 1,
      },
      raw: { raw_01_lua_gao: 30, raw_10_hoa_tien_tra_mang: 25 },
      refined: {
        ref_01_luong_kho: 40,
        ref_13_tra_tinh_tam: 25,
        ref_19_vat_lieu_tuong: 20,
        ref_21_go_dong_xe: 12,
        ref_20_da_khac_an: 10,
      },
      rawTotal: 55,
      refinedTotal: 107,
      wagons: 2,
      boats: 1,
    },
    harvestCooldownRemainingMs: 0,
    labyrinth: {
      lastChestClaimedAt: null,
      isOpen: true,
      pendingRevenueTl: 5500,
    },
    economy: {
      tierId: 'midgame',
      pureTl: 92000,
      nonBridgeableTl: 10000,
      pvpLootTl: 16500,
      claimedWeekLt: 24000,
      weeklyGrossTl: 140000,
      weeklySpentTl: 78000,
      depositDailyUsedTl: 0,
      depositWeeklyUsedTl: 0,
      activitySealPassed: true,
      weeklyShopPurchases: {},
    },
  };
}

function computeLiveWorldClockClient(seasonStartedAt = null, nowMs = Date.now()) {
  const UTC7_OFFSET_MS = 7 * 3_600_000;
  const MS_PER_DAY = 86_400_000;
  const vnDate = new Date(nowMs + UTC7_OFFSET_MS);
  const hourUtc7 = vnDate.getUTCHours();
  const minUtc7 = vnDate.getUTCMinutes();
  const isNight = !(hourUtc7 >= 6 && hourUtc7 < 18);
  const startMs = seasonStartedAt ? Date.parse(seasonStartedAt) : 0;
  const dayInSeason = Number.isFinite(startMs) && startMs > 0
    ? Math.max(0, Math.floor((nowMs - startMs) / MS_PER_DAY))
    : 0;
  const cycleDay = dayInSeason % 15;
  const season = cycleDay <= 3
    ? 'spring'
    : cycleDay <= 7
      ? 'summer'
      : cycleDay <= 11
        ? 'autumn'
        : 'winter';
  return {
    timeOfDay: isNight ? 'night' : 'day',
    isNight,
    season,
    hourUtc7,
    minUtc7,
    dayInSeason: dayInSeason + 1,
  };
}

function formatEta(minutes) {
  if (minutes <= 0.1) return 'Tại chỗ';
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

/**
 * Boots the unified Vạn Giới Chinh Đồ Web Portal application.
 */
export async function bootRealmApp(opts = {}) {
  const sandboxEnabled = isSandboxModeEnabled();
  const sandboxAgentId = sandboxEnabled ? resolveSandboxAgentId() : null;
  if (sandboxEnabled && typeof window !== 'undefined' && !window.__SUMI_REALM_API_BASE__ && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(window.location?.origin || '')) {
    window.__SUMI_REALM_API_BASE__ = window.location.origin;
  }
  const activeFetchImpl = sandboxEnabled && !opts.fetchImpl
    ? createSandboxFetchWrapper(globalThis.fetch, sandboxAgentId)
    : opts.fetchImpl;
  const appState = createInitialDemoState();
  const hexCanvas = document.getElementById('hexCanvas');
  const minimapCanvas = document.getElementById('minimapCanvas');
  const teleCoords = document.getElementById('teleCoords');
  const teleFps = document.getElementById('teleFps');
  const teleLod = document.getElementById('teleLod');
  const wsPill = document.getElementById('wsStatusPill');
  const wsText = document.getElementById('wsStatusText');
  const toastEl = document.getElementById('realmToast');
  const stageBadgeEl = document.getElementById('seasonStageBadge');
  const stageRoadmapPopoverEl = document.getElementById('stageRoadmapPopover');
  const stageBadgeAnchorEl = document.getElementById('stageBadgeAnchor');
  const foundingBannerEl = document.getElementById('foundingBanner');
  const mapStageEl = document.getElementById('mapStage');
  const mapWorkspaceEl = document.querySelector?.('.map-workspace') || null;
  const inspectorPanelEl = document.getElementById('hexInspector');
  const entityPopoverEl = document.getElementById('mapEntityPopover');
  const entityPopoverThumb = document.getElementById('entityPopoverThumb');
  const entityPopoverEyebrow = document.getElementById('entityPopoverEyebrow');
  const entityPopoverTitle = document.getElementById('entityPopoverTitle');
  const entityPopoverBadge = document.getElementById('entityPopoverBadge');
  const entityPopoverSub = document.getElementById('entityPopoverSub');
  const entityPopoverStats = document.getElementById('entityPopoverStats');
  const entityPopoverActions = document.getElementById('entityPopoverActions');
  const inspEntitySlot = document.getElementById('inspEntitySlot');
  const sfxToggleBtn = document.getElementById('sfxToggleBtn');
  const sfxToggleLabel = document.getElementById('sfxToggleLabel');

  const sfx = createSfxEngine();
  let mountedPanels = [];
  let citadelPanel = null;
  let marchPanel = null;
  let tradePanel = null;
  let contextOutpostSpecialty = 'farm_estate';
  let suppressNextSelectSfx = true;
  let activeRailKey = 'inspector';
  let drawerOpen = false;

  function syncSfxButton() {
    if (!sfxToggleBtn) return;
    const active = !sfx.isMuted();
    sfxToggleBtn.classList.toggle('is-active', active);
    sfxToggleBtn.setAttribute('aria-pressed', String(active));
    if (sfxToggleLabel) sfxToggleLabel.textContent = active ? 'SFX' : 'Tắt SFX';
  }
  syncSfxButton();

  const onFirstUnlock = () => { sfx.unlock(); };
  document.addEventListener?.('pointerdown', onFirstUnlock);
  document.addEventListener?.('keydown', onFirstUnlock);
  sfxToggleBtn?.addEventListener('click', () => {
    const nextMuted = sfx.toggleMute();
    syncSfxButton();
    if (!nextMuted) sfx.play('entity_open');
  });

  const onStageContextMenuGuard = (e) => {
    if (e.target === hexCanvas || e.target === mapStageEl) {
      e.preventDefault();
    }
  };
  mapStageEl?.addEventListener?.('contextmenu', onStageContextMenuGuard);

  function playActionSfx(actionType) {
    if (actionType === 'citadel_place') return sfx.play('citadel_place');
    if (actionType === 'citadel_upgrade' || actionType === 'outpost_upgrade') return sfx.play('citadel_upgrade');
    if (actionType === 'citadel_facility' || actionType === 'outpost_build') return sfx.play('facility_build');
    if (
      actionType === 'march_dispatch'
      || actionType === 'pet_deploy'
      || actionType === 'outpost_found'
      || actionType === 'outpost_convoy'
    ) {
      return sfx.play('march_dispatch');
    }
    if (
      actionType === 'trade_sell'
      || actionType === 'shop_buy'
      || actionType === 'bridge_deposit'
      || actionType === 'bridge_convert'
    ) {
      return sfx.play('trade_success');
    }
    return sfx.play('ui_click');
  }

  function getMyOwnerName() {
    return String(
      appState.citadel?.ownerName
      || appState.discord?.global_name
      || appState.discord?.username
      || appState.citadel?.name
      || 'Bạn',
    ).trim();
  }

  let initialLiveHydrated = false;
  let liveBootRetryTimer = null;

  function syncFoundingBanner() {
    if (!foundingBannerEl) return;
    foundingBannerEl.hidden = !(appState.authenticated && initialLiveHydrated && !appState.citadel);
  }

  let lastPopoverTileInfo = null;
  function closeEntityPopover() {
    lastPopoverTileInfo = null;
    if (entityPopoverEl) entityPopoverEl.hidden = true;
  }
  document.getElementById('closeEntityPopoverBtn')?.addEventListener('click', () => {
    sfx.play('ui_click');
    closeEntityPopover();
  });

  let toastTimer = null;
  function showToast(msg, tone = 'jade') {
    if (!toastEl) return;
    const cleanMsg = String(msg || '').trim();
    if (!cleanMsg) return;
    toastEl.textContent = cleanMsg;
    toastEl.dataset.tone = tone;
    toastEl.hidden = false;
    if (toastTimer !== null) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
      toastTimer = null;
    }, 4200);
    if (typeof toastTimer?.unref === 'function') toastTimer.unref();
  }

  function getResolvedStageTimeline(nowMs = getEffectiveWorldNowMs()) {
    if (appState.stageTimeline && Array.isArray(appState.stageTimeline.stages) && appState.stageTimeline.stages.length === 4) {
      return appState.stageTimeline;
    }
    return buildClientStageTimelineFallback(
      appState.currentStage,
      appState.seasonMeta?.starts_at || null,
      nowMs,
    );
  }

  let renderedStageRoadmapSig = null;

  function computeStageRoadmapSig(timeline, stage) {
    const stagePart = (timeline?.stages || STAGE_ROADMAP_CLIENT_DEFS)
      .map((s) => `${s.stage}:${s.stage <= stage ? 1 : 0}:${s.unlockAt || ''}`)
      .join(',');
    return `${stage}|${timeline?.startsAt || ''}|${timeline?.nextStageUnlockAt || ''}|${stagePart}`;
  }

  function formatStageRoadmapSubText(timeline, stage, nowMs) {
    const nextStage = stage < 4 ? stage + 1 : null;
    if (nextStage === null) return 'Stage 4/4 • Đã mở toàn bộ tính năng Đế Đô';
    const nextUnlockMs = timeline.nextStageUnlockAt ? Date.parse(timeline.nextStageUnlockAt) : NaN;
    const nextSec = Number.isFinite(nextUnlockMs)
      ? Math.max(0, Math.ceil((nextUnlockMs - nowMs) / 1000))
      : Math.max(0, Math.floor(Number(timeline.nextStageCountdownSec || 0)));
    return nextSec > 0
      ? `Stage ${stage}/4 • Còn ${formatStageCountdownCompact(nextSec)} đến Stage ${nextStage}`
      : `Stage ${stage}/4 • Sẵn sàng mở Stage ${nextStage}`;
  }

  function updateStageRoadmapSubInPlace(timeline, stage, nowMs) {
    if (!stageRoadmapPopoverEl || stageRoadmapPopoverEl.hidden) return;
    const subNode = stageRoadmapPopoverEl.querySelector?.('.stage-roadmap-sub');
    if (subNode) {
      subNode.textContent = formatStageRoadmapSubText(timeline, stage, nowMs);
    }
  }

  function closeStageRoadmapPopover() {
    if (stageRoadmapPopoverEl) stageRoadmapPopoverEl.hidden = true;
    stageBadgeEl?.setAttribute?.('aria-expanded', 'false');
  }

  function renderStageRoadmapPopover(nowMs = getEffectiveWorldNowMs()) {
    if (!stageRoadmapPopoverEl) return;
    const timeline = getResolvedStageTimeline(nowMs);
    const stage = Math.max(1, Math.min(4, Math.floor(Number(appState.currentStage || timeline.currentStage || 1))));
    renderedStageRoadmapSig = computeStageRoadmapSig(timeline, stage);

    const closeBtn = el('button', {
      type: 'button',
      className: 'icon-btn',
      ariaLabel: 'Đóng lộ trình Stage',
      title: 'Đóng',
      onClick: () => {
        sfx.play('ui_click');
        closeStageRoadmapPopover();
      },
    });
    const svgEl = document.createElement('span');
    svgEl.textContent = '×';
    svgEl.setAttribute('aria-hidden', 'true');
    closeBtn.appendChild(svgEl);

    const rows = (timeline.stages || STAGE_ROADMAP_CLIENT_DEFS).map((st) => {
      const unlocked = st.stage <= stage;
      const isCurrent = st.stage === stage;
      const uMs = st.unlockAt ? Date.parse(st.unlockAt) : NaN;
      const remSec = unlocked
        ? 0
        : (Number.isFinite(uMs) ? Math.max(0, Math.ceil((uMs - nowMs) / 1000)) : Math.max(0, Number(st.countdownSec || 0)));
      const tagText = isCurrent
        ? 'Hiện Tại'
        : unlocked
          ? 'Đã Mở'
          : (remSec > 0 ? `Còn ${formatStageCountdownCompact(remSec)}` : 'Sắp Mở');
      const tagTone = isCurrent ? 'gold' : unlocked ? 'jade' : 'neutral';
      return el(
        'div',
        {
          className: `stage-roadmap-row${isCurrent ? ' is-current' : ''}${unlocked ? ' is-unlocked' : ' is-locked'}`,
          dataset: { roadmapStage: String(st.stage) },
        },
        el(
          'div',
          { className: 'stage-roadmap-row-head' },
          el('span', { className: 'stage-roadmap-row-name', text: st.title }),
          el('span', {
            className: `status-tag status-tag--${tagTone} tnum`,
            dataset: !unlocked && st.unlockAt ? { stageCountdownUntil: st.unlockAt } : {},
            text: tagText,
          }),
        ),
        el('div', {
          className: 'stage-roadmap-row-meta tnum',
          text: `${st.daysLabel} • Trần Thành Lv.${st.citadelMaxLevel}`,
        }),
        el('p', { className: 'stage-roadmap-row-desc', text: st.summary }),
      );
    });

    setChildren(
      stageRoadmapPopoverEl,
      el(
        'div',
        { className: 'stage-roadmap-head' },
        el(
          'div',
          null,
          el('div', { className: 'stage-roadmap-title', text: 'Lộ Trình 4 Stage (3 Ngày / Stage)' }),
          el('div', {
            className: 'stage-roadmap-sub tnum',
            text: formatStageRoadmapSubText(timeline, stage, nowMs),
          }),
        ),
        closeBtn,
      ),
      el('div', { className: 'stage-roadmap-list' }, ...rows),
    );
  }

  function syncStageBadge(nowMs = getEffectiveWorldNowMs(), { rebuildPopoverIfChanged = true } = {}) {
    if (!stageBadgeEl) return;
    const timeline = getResolvedStageTimeline(nowMs);
    const stage = Math.max(1, Math.min(4, Math.floor(Number(appState.currentStage || timeline.currentStage || 1))));
    if (stage >= 4) {
      stageBadgeEl.textContent = 'STAGE 4/4 • ĐẾ ĐÔ';
    } else {
      const nextStage = stage + 1;
      const nextUnlockMs = timeline.nextStageUnlockAt ? Date.parse(timeline.nextStageUnlockAt) : NaN;
      const remSec = Number.isFinite(nextUnlockMs)
        ? Math.max(0, Math.ceil((nextUnlockMs - nowMs) / 1000))
        : Math.max(0, Math.floor(Number(timeline.nextStageCountdownSec || 0)));
      stageBadgeEl.textContent = remSec > 0
        ? `STAGE ${stage}/4 • S${nextStage}: ${formatStageCountdownCompact(remSec)}`
        : `STAGE ${stage}/4 • S${nextStage}: Sẵn Sàng`;
    }
    if (stageRoadmapPopoverEl && !stageRoadmapPopoverEl.hidden) {
      const nextSig = computeStageRoadmapSig(timeline, stage);
      if (rebuildPopoverIfChanged && nextSig !== renderedStageRoadmapSig) {
        renderStageRoadmapPopover(nowMs);
      } else {
        updateStageRoadmapSubInPlace(timeline, stage, nowMs);
      }
    }
  }

  const onStageBadgeClick = (ev) => {
    ev?.stopPropagation?.();
    sfx.play('ui_click');
    if (!stageRoadmapPopoverEl) return;
    const willOpen = stageRoadmapPopoverEl.hidden !== false;
    if (willOpen) {
      renderStageRoadmapPopover();
      stageRoadmapPopoverEl.hidden = false;
      stageBadgeEl?.setAttribute?.('aria-expanded', 'true');
    } else {
      closeStageRoadmapPopover();
    }
  };
  stageBadgeEl?.addEventListener?.('click', onStageBadgeClick);

  const onOutsideStagePopoverClick = (ev) => {
    if (!stageRoadmapPopoverEl || stageRoadmapPopoverEl.hidden) return;
    const target = ev?.target;
    if (
      target
      && (stageRoadmapPopoverEl.contains?.(target)
        || stageBadgeEl?.contains?.(target)
        || stageBadgeAnchorEl?.contains?.(target))
    ) {
      return;
    }
    closeStageRoadmapPopover();
  };
  document.addEventListener?.('click', onOutsideStagePopoverClick);

  syncStageBadge();

  function renderInspector(tileInfo) {
    if (!tileInfo) return;
    const biome = tileInfo.biome || BIOMES_DATA[tileInfo.biomeId] || BIOMES_DATA[1];
    appState.selectedHex = { q: tileInfo.q, r: tileInfo.r };
    appState.selectedTile = { ...tileInfo, biome };

    const setTxt = (id, txt) => {
      const node = document.getElementById(id);
      if (node) node.textContent = txt;
    };

    setTxt('inspBiome', biome.name);
    setTxt('inspCoords', `(${tileInfo.q}, ${tileInfo.r})`);

    const biomeThumbSlot = document.getElementById('inspBiomeThumb');
    if (biomeThumbSlot) {
      setChildren(biomeThumbSlot, makeSpriteThumb(biome.codexId, biome.name, { size: 40 }));
    }

    const diffEl = document.getElementById('inspDifficulty');
    if (diffEl) {
      diffEl.textContent = biome.diff;
      diffEl.className = `diff-pill diff-pill--${biome.diffClass}`;
    }

    const fogLabels = ['Sương Mờ (Lộ Bóng)', 'Đã Khám Phá', 'Sáng Trực Tiếp'];
    setTxt('inspFogState', fogLabels[tileInfo.fog ?? 2]);
    setTxt('inspFaction', biome.faction);
    setTxt('inspTradeCity', biome.city);

    const baseRuleEl = document.getElementById('inspBaseRule');
    if (baseRuleEl) {
      if (tileInfo.biomeId === 0) {
        baseRuleEl.textContent = 'Đế Đô (Cấm Đặt Base)';
        baseRuleEl.className = 'meta-v meta-v--danger';
      } else if (tileInfo.inNoBaseCore ?? isInsideNoBaseCore(tileInfo.q, tileInfo.r)) {
        baseRuleEl.textContent = 'Cấm Đặt Base (Lõi 250×250)';
        baseRuleEl.className = 'meta-v meta-v--danger';
      } else if (tileInfo.water) {
        baseRuleEl.textContent = 'Mặt Nước (Không Thể Đặt)';
        baseRuleEl.className = 'meta-v meta-v--danger';
      } else {
        baseRuleEl.textContent = 'Hợp Lệ Đặt Thành Chính';
        baseRuleEl.className = 'meta-v meta-v--jade';
      }
    }

    const waterLabels = { river: 'Sông', lake: 'Hồ', sea: 'Biển', oasis: 'Ốc Đảo' };
    setTxt('inspSoil', tileInfo.water ? 'Mặt Nước' : biome.soil);
    setTxt('inspWater', tileInfo.water ? (waterLabels[tileInfo.water] || tileInfo.water) : biome.water);
    setTxt('inspBuff', biome.buff);
    setTxt('inspDebuff', biome.debuff);

    const rawWrap = document.getElementById('inspRawList');
    if (rawWrap) {
      const rawChips = [];
      if (tileInfo.fog === 0) {
        const chip = document.createElement('span');
        chip.className = 'res-chip';
        chip.textContent = 'Phủ Sương Mù — Cần Trinh Sát mở ô';
        rawChips.push(chip);
      } else {
        for (const id of biome.rawIds) {
          const chip = document.createElement('span');
          chip.className = 'res-chip';
          const label = RAW_RESOURCE_NAMES[id] || id;
          const rawCodexId = RAW_ID_TO_CODEX_ID[id];
          const thumb = rawCodexId ? makeSpriteThumb(rawCodexId, label, { size: 18, className: 'sprite-thumb--chip' }) : null;
          if (thumb) chip.appendChild(thumb);
          const lbl = document.createElement('span');
          lbl.textContent = label;
          chip.appendChild(lbl);
          rawChips.push(chip);
        }
      }
      rawWrap.replaceChildren(...rawChips);
    }

    const demandWrap = document.getElementById('inspDemandList');
    if (demandWrap) {
      const demandChips = biome.demands.map((d) => {
        const chip = document.createElement('span');
        chip.className = 'res-chip res-chip--demand';
        chip.textContent = d;
        return chip;
      });
      demandWrap.replaceChildren(...demandChips);
    }

    const originQ = appState.citadel?.center_q ?? 296;
    const originR = appState.citadel?.center_r ?? 558;
    const dist = hexDistance(originQ, originR, tileInfo.q, tileInfo.r);
    const unifiedEtas = computeHexEtaSummary(dist, tileInfo);
    setTxt('inspDistance', `${dist} ô${tileInfo.road ? ' • Quan Đạo' : ''}`);
    setTxt('etaCav', unifiedEtas.cavFull);
    setTxt('etaPet', unifiedEtas.petFull);
    setTxt('etaScout', unifiedEtas.scoutFull);
    setTxt('etaInf', unifiedEtas.infFull);
    setTxt('etaOther', unifiedEtas.workerFull);

    renderEntityInteractions(tileInfo, biome, dist);
    refreshAllPanels();
  }

  function getCitadelHexBuildingsList(citCell, q, r) {
    if (Array.isArray(citCell?.tileBuildings) && citCell.tileBuildings.length > 0) {
      return citCell.tileBuildings;
    }
    const key = `${Math.trunc(Number(q))},${Math.trunc(Number(r))}`;
    const out = [];
    const seen = new Set();
    const pushItem = (item) => {
      if (!item || typeof item !== 'object') return;
      const facKey = String(item.facilityKey || item.facilityId || item.buildingId || item.building_id || '').trim();
      const meta = FACILITY_RENDER_META[facKey] || null;
      const slot = Number(item.slot ?? item.slotIndex ?? item.slot_index ?? out.length);
      if (seen.has(slot)) return;
      seen.add(slot);
      out.push({
        slot,
        name: item.name || meta?.name || 'Công Trình Thành',
        level: Math.max(1, Math.floor(Number(item.level ?? item.buildingLevel ?? 1) || 1)),
      });
    };
    const srcCit = citCell?.isMine
      ? appState.citadel
      : (appState.otherCitadels || []).find((c) => Number(c?.center_q ?? c?.q) === Number(citCell?.centerQ) && Number(c?.center_r ?? c?.r) === Number(citCell?.centerR));
    const tilesObj = srcCit?.buildingsJson?.tiles || srcCit?.buildings_json?.tiles || null;
    if (tilesObj && Array.isArray(tilesObj[key])) {
      for (const item of tilesObj[key]) pushItem(item);
    }
    if (citCell?.isMine && Array.isArray(appState.facilities)) {
      for (const f of appState.facilities) {
        if (Number(f?.q) === Math.trunc(Number(q)) && Number(f?.r) === Math.trunc(Number(r))) {
          pushItem(f);
        }
      }
    }
    out.sort((a, b) => a.slot - b.slot);
    return out;
  }

  function resolveClickedCitadel(tileInfo) {
    if (tileInfo?.citadelCell) return tileInfo.citadelCell;
    const q = Number(tileInfo?.q);
    const r = Number(tileInfo?.r);
    if (!Number.isFinite(q) || !Number.isFinite(r)) return null;
    if (appState.citadel) {
      const cq = Number(appState.citadel.center_q ?? appState.citadel.q);
      const cr = Number(appState.citadel.center_r ?? appState.citadel.r);
      const lv = Math.max(1, Math.min(8, Math.floor(Number(appState.citadel.level || 1))));
      const myHexes = computeCitadelHexes(cq, cr, lv);
      if (myHexes.some((h) => h.q === q && h.r === r)) {
        return {
          isCore: q === cq && r === cr,
          isMine: true,
          citadelId: appState.citadel.citadel_id || null,
          ownerName: getMyOwnerName(),
          name: appState.citadel.name || 'Thành Chính',
          level: lv,
          defPower: Number(appState.citadel.def_power ?? CITADEL_LEVELS[lv]?.def ?? 300),
          hp: Number(appState.citadel.hp ?? 1000),
          maxHp: Number(appState.citadel.max_hp ?? 1000),
          centerQ: cq,
          centerR: cr,
        };
      }
    }
    for (const oc of appState.otherCitadels || []) {
      if (!oc) continue;
      const cq = Number(oc.center_q ?? oc.q);
      const cr = Number(oc.center_r ?? oc.r);
      const lv = Math.max(1, Math.min(8, Math.floor(Number(oc.level || 1))));
      const hexes = computeCitadelHexes(cq, cr, lv);
      if (hexes.some((h) => h.q === q && h.r === r)) {
        return {
          isCore: q === cq && r === cr,
          isMine: false,
          citadelId: oc.citadel_id || null,
          userId: oc.user_id || null,
          ownerName: oc.ownerName || oc.ownerLabel || oc.name || 'Lãnh Chúa',
          name: oc.name || 'Thành Láng Giềng',
          level: lv,
          defPower: Number(oc.def_power ?? CITADEL_LEVELS[lv]?.def ?? 300),
          hp: Number(oc.hp ?? 1000),
          maxHp: Number(oc.max_hp ?? 1000),
          shieldUntil: oc.newbie_shield_until || null,
          centerQ: cq,
          centerR: cr,
        };
      }
    }
    return null;
  }

  function resolveClickedOutpost(tileInfo) {
    if (tileInfo?.outpostCell) return tileInfo.outpostCell;
    const q = Number(tileInfo?.q);
    const r = Number(tileInfo?.r);
    if (!Number.isFinite(q) || !Number.isFinite(r)) return null;
    if (engine.getOutpostAtHex) {
      const fromEngine = engine.getOutpostAtHex(q, r);
      if (fromEngine) return fromEngine;
    }
    for (const op of appState.outposts || []) {
      if (!op) continue;
      const hexes = Array.isArray(op.hexes) && op.hexes.length > 0
        ? op.hexes
        : computeOutpostHexes(Number(op.center_q), Number(op.center_r), Number(op.level || 1));
      if (hexes.some((h) => Number(h.q) === q && Number(h.r) === r)) {
        const spec = OUTPOST_SPECIALTIES[op.specialty] || OUTPOST_SPECIALTIES.farm_estate;
        return {
          isCore: Number(op.center_q) === q && Number(op.center_r) === r,
          isMine: true,
          canResupply: true,
          outpostId: op.outpost_id,
          name: op.name || spec.name,
          specialty: spec.id,
          specialtyName: spec.name,
          specialtyShortName: spec.shortName,
          codexId: op.status === 'ruined' ? OUTPOST_CONSTANTS.RUIN_CODEX_ID : spec.codexId,
          fallbackCodexId: op.status === 'ruined' ? 'vg_bld_thap_trinh_sat' : spec.fallbackCodexId,
          status: op.status || 'active',
          level: Number(op.level || 1),
          defPower: Number(op.def_power ?? OUTPOST_LEVELS[Number(op.level || 1)]?.def ?? 120),
          hp: Number(op.hp ?? 600),
          maxHp: Number(op.max_hp ?? 600),
          foodStock: Math.max(0, Math.floor(Number(op.food_stock || 0))),
          waterStock: Math.max(0, Math.floor(Number(op.water_stock || 0))),
          isInCore: op.isInCore ?? isInsideNoBaseCore(Number(op.center_q), Number(op.center_r)),
          centerQ: Number(op.center_q),
          centerR: Number(op.center_r),
          outpost: op,
        };
      }
    }
    return null;
  }

  function evaluateOutpostPlacementClient(tileInfo) {
    const q = Math.trunc(Number(tileInfo?.q));
    const r = Math.trunc(Number(tileInfo?.r));
    const capDist = hexDistance(q, r, CAPITAL_Q, CAPITAL_R);
    const isInCore = isInsideNoBaseCore(q, r) && capDist > OUTPOST_CONSTANTS.MIN_CAPITAL_CENTER_DISTANCE;
    const activeOwned = (appState.outposts || []).filter((o) => o && String(o.status || 'active') !== 'ruined').length;
    const inFlightFound = (appState.marches || []).filter((m) => m && m.missionType === 'found_outpost' && m.status === 'marching').length;
    const maxOps = Math.max(1, Number(appState.maxOutposts ?? getMaxOutpostsForCitadelLevel(appState.citadel?.level || 1)));

    if (!appState.citadel) return { allowed: false, isInCore, reason: 'Cần đặt Thành Chính trước.' };
    if ((tileInfo?.fog ?? 2) !== 2) return { allowed: false, isInCore, reason: 'Ô chưa mở tầm nhìn rõ (cần Trinh Sát).' };
    if (tileInfo?.water) return { allowed: false, isInCore, reason: 'Không thể lập Tiền Đồn trên mặt nước.' };
    if (tileInfo?.hasMine) return { allowed: false, isInCore, reason: 'Không thể lập Tiền Đồn đè lên Mỏ Tài Nguyên.' };
    if (isImperialCapitalHex(q, r) || capDist <= OUTPOST_CONSTANTS.MIN_CAPITAL_CENTER_DISTANCE) {
      return { allowed: false, isInCore: false, reason: 'Phải cách tâm Vạn Giới Thiên Đô > 10 ô.' };
    }
    if (activeOwned + inFlightFound >= maxOps) {
      return { allowed: false, isInCore, reason: `Đã đạt trần Tiền Đồn (${activeOwned + inFlightFound}/${maxOps}).` };
    }
    for (let i = 1; i < BIOMES_DATA.length; i += 1) {
      const b = BIOMES_DATA[i];
      if (hexDistance(q, r, b.cx, b.cy) < OUTPOST_CONSTANTS.MIN_SPACING_HEXES) {
        return { allowed: false, isInCore, reason: `Phải cách Thành Thương ${b.city} ≥ 4 ô.` };
      }
    }
    const allCits = [
      ...(appState.citadel ? [appState.citadel] : []),
      ...(appState.otherCitadels || []),
    ];
    for (const c of allCits) {
      const cq = Number(c?.center_q ?? c?.q);
      const cr = Number(c?.center_r ?? c?.r);
      if (!Number.isFinite(cq) || !Number.isFinite(cr)) continue;
      const hexes = computeCitadelHexes(cq, cr, Number(c.level || 1));
      if (hexes.some((h) => hexDistance(q, r, h.q, h.r) < OUTPOST_CONSTANTS.MIN_SPACING_HEXES)) {
        return { allowed: false, isInCore, reason: 'Phải cách Thành Chính tối thiểu 4 ô.' };
      }
    }
    const allOps = [...(appState.outposts || []), ...(appState.visibleOutposts || [])];
    for (const op of allOps) {
      const oq = Number(op?.center_q ?? op?.q);
      const or = Number(op?.center_r ?? op?.r);
      if (!Number.isFinite(oq) || !Number.isFinite(or)) continue;
      const hexes = computeOutpostHexes(oq, or, Number(op.level || 1));
      if (hexes.some((h) => hexDistance(q, r, h.q, h.r) < OUTPOST_CONSTANTS.MIN_SPACING_HEXES)) {
        return { allowed: false, isInCore, reason: 'Phải cách Tiền Đồn khác tối thiểu 4 ô.' };
      }
    }
    return { allowed: true, isInCore, reason: 'Hợp lệ lập Tiền Đồn.' };
  }

  function resolveClickedRegionalCity(tileInfo) {
    if (tileInfo?.regionalCity) return tileInfo.regionalCity;
    const q = Number(tileInfo?.q);
    const r = Number(tileInfo?.r);
    if (!Number.isFinite(q) || !Number.isFinite(r)) return null;
    if (isImperialCapitalHex(q, r)) {
      const cap = BIOMES_DATA[0];
      return {
        biomeId: 0,
        name: cap.city,
        regionName: cap.name,
        faction: cap.faction,
        demands: cap.demands,
        q: CAPITAL_Q,
        r: CAPITAL_R,
        isCapital: true,
      };
    }
    for (let i = 1; i < BIOMES_DATA.length; i += 1) {
      const b = BIOMES_DATA[i];
      if (hexDistance(q, r, b.cx, b.cy) <= 2) {
        return {
          biomeId: b.id,
          name: b.city,
          regionName: b.name,
          faction: b.faction,
          demands: b.demands,
          q: b.cx,
          r: b.cy,
          isCapital: false,
        };
      }
    }
    return null;
  }

  function applyEntityView({
    eyebrow,
    title,
    badgeText,
    badgeTone = 'gold',
    sub = '',
    stats = [],
    notice = null,
    codexId = null,
    fallbackCodexId = null,
    extraNodes = null,
    screenX = null,
    screenY = null,
    makeActions,
  }) {
    if (entityPopoverEl) {
      if (entityPopoverThumb) {
        setChildren(entityPopoverThumb, codexId ? makeSpriteThumb(codexId, title, { size: 34, fallbackCodexId }) : null);
      }
      if (entityPopoverEyebrow) entityPopoverEyebrow.textContent = eyebrow;
      if (entityPopoverTitle) entityPopoverTitle.textContent = title;
      if (entityPopoverBadge) {
        entityPopoverBadge.textContent = badgeText;
        entityPopoverBadge.className = `status-tag status-tag--${badgeTone}`;
      }
      if (entityPopoverSub) entityPopoverSub.textContent = sub;
      if (entityPopoverStats) {
        setChildren(
          entityPopoverStats,
          ...stats.map(([label, val, tone]) => makeMetricTile(label, val, tone)),
        );
      }
      let popExtras = [];
      if (entityPopoverActions) {
        popExtras = typeof extraNodes === 'function' ? extraNodes(true) : (Array.isArray(extraNodes) ? extraNodes : []);
        setChildren(entityPopoverActions, ...popExtras, ...(makeActions ? makeActions(true) : []));
      }
      entityPopoverEl.hidden = false;
      if (Number.isFinite(screenX) && Number.isFinite(screenY) && entityPopoverEl.style) {
        const stageRect = mapStageEl?.getBoundingClientRect?.() || { width: 1092, height: 800 };
        const stageW = Math.max(320, stageRect.width || 1092);
        const stageH = Math.max(260, stageRect.height || 800);
        const popW = Math.min(312, stageW - 24);
        const measuredH = Math.round(entityPopoverEl.getBoundingClientRect?.().height || 0);
        const fallbackH = popExtras.length > 0 ? 320 : 244;
        const popH = Math.max(228, measuredH > 0 ? measuredH : fallbackH);
        const winW = typeof window !== 'undefined' ? Number(window.innerWidth || stageW) : stageW;
        const drawerRectW = (drawerOpen && winW > 640 && inspectorPanelEl)
          ? Math.max(320, Math.round(inspectorPanelEl.getBoundingClientRect?.().width || 392)) + 20
          : 0;
        const safeRightEdge = Math.max(popW + 24, stageW - drawerRectW - 14);
        let desiredLeft = Math.round(screenX + 14);
        if (desiredLeft + popW > safeRightEdge) {
          desiredLeft = Math.round(screenX - popW - 14);
        }
        const left = Math.max(12, Math.min(safeRightEdge - popW, desiredLeft));
        const top = Math.max(58, Math.min(Math.max(58, stageH - popH - 18), Math.round(screenY - 24)));
        entityPopoverEl.classList.add('is-anchored');
        entityPopoverEl.style.left = `${left}px`;
        entityPopoverEl.style.top = `${top}px`;
      } else {
        entityPopoverEl.classList.remove('is-anchored');
        if (entityPopoverEl.style) {
          entityPopoverEl.style.left = '';
          entityPopoverEl.style.top = '';
        }
      }
    }

    if (inspEntitySlot) {
      const slotNodes = [
        el('div', { className: 'entity-popover-head' },
          el('div', { className: 'entity-popover-title-wrap' },
            el('span', { className: 'eyebrow', text: eyebrow }),
            el('div', { className: 'entity-popover-title-row' },
              el('strong', { className: 'entity-popover-title', text: title }),
              el('span', { className: `status-tag status-tag--${badgeTone}`, text: badgeText }),
            ),
          ),
        ),
      ];
      if (sub) slotNodes.push(el('p', { className: 'entity-popover-sub', text: sub }));
      if (notice) slotNodes.push(makeNoticeBanner(notice.message, notice.tone));
      if (stats.length > 0) {
        slotNodes.push(el('div', { className: 'dual-metric-grid tnum' }, ...stats.map(([l, v, t]) => makeMetricTile(l, v, t))));
      }
      const inspExtras = typeof extraNodes === 'function' ? extraNodes(false) : (Array.isArray(extraNodes) ? extraNodes : []);
      if (inspExtras.length > 0) slotNodes.push(...inspExtras.filter(Boolean));
      if (makeActions) {
        const btns = makeActions(false).filter(Boolean);
        if (btns.length > 0) slotNodes.push(el('div', { className: 'panel-btn-row' }, ...btns));
      }
      setChildren(inspEntitySlot, ...slotNodes);
      inspEntitySlot.hidden = false;
    }
  }

  function formatShortEta(minutes) {
    const mins = Math.max(0, Math.round(Number(minutes) || 0));
    if (mins <= 0) return 'Tại chỗ';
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

  function computeHexEtaSummary(dist, tileInfo) {
    const d = Math.max(0, Number(dist) || 0);
    const roadMult = tileInfo?.road ? 0.65 : 1.0;
    const cavMin = d * 2.0 * roadMult;
    const petMin = d * 2.05 * roadMult;
    const scoutMin = d * 2.5 * roadMult;
    const infMin = d * 3.0 * roadMult;
    const workerMin = d * 5.0 * roadMult;
    return {
      cavMin,
      petMin,
      scoutMin,
      infMin,
      workerMin,
      cavLabel: formatShortEta(cavMin),
      petLabel: formatShortEta(petMin),
      scoutLabel: formatShortEta(scoutMin),
      infLabel: formatShortEta(infMin),
      workerLabel: formatShortEta(workerMin),
      cavFull: formatEta(cavMin),
      petFull: formatEta(petMin),
      scoutFull: formatEta(scoutMin),
      infFull: formatEta(infMin),
      workerFull: formatEta(workerMin),
    };
  }

  function syncResourceHud() {
    const tlEl = document.getElementById('hudTriLinh');
    const armyEl = document.getElementById('hudArmyTotal');
    const armyChip = document.getElementById('hudArmyChip');
    const foodEl = document.getElementById('hudFoodStock');
    const waterEl = document.getElementById('hudWaterStock');
    const whEl = document.getElementById('hudWarehouseTotal');
    const whChip = document.getElementById('hudWarehouseChip');

    const totalTl = Math.max(0, Math.floor(Number(appState.economy?.pureTl || 0)))
      + Math.max(0, Math.floor(Number(appState.economy?.pvpLootTl || 0)));
    const units = appState.armyUnits || {};
    const armyTotal = Object.values(units).reduce((s, v) => s + Math.max(0, Math.floor(Number(v || 0))), 0);
    const food = Math.max(0, Math.floor(Number(appState.foodStock ?? appState.citadel?.food_stock ?? 0)));
    const water = Math.max(0, Math.floor(Number(appState.waterStock ?? appState.citadel?.water_stock ?? 0)));
    const wh = appState.warehouse || {};
    const rawTotal = Object.values(wh.raw || {}).reduce((s, v) => s + Math.max(0, Math.floor(Number(v || 0))), 0);
    const refTotal = Object.values(wh.refined || {}).reduce((s, v) => s + Math.max(0, Math.floor(Number(v || 0))), 0);

    if (tlEl) tlEl.textContent = `${formatViNumber(totalTl)} TL`;
    if (armyEl) armyEl.textContent = `${formatViNumber(armyTotal)} Lính`;
    if (armyChip) {
      const unitNames = {
        infantry: 'Bộ Binh',
        cavalry: 'Kỵ Binh',
        archer: 'Xạ Binh',
        shield: 'Thuẫn Binh',
        mage: 'Pháp Sư',
        beast_tamer: 'Thuần Thú',
        scout: 'Trinh Sát',
        siege: 'Linh Pháo',
        worker: 'Dân Công',
      };
      const parts = Object.entries(units)
        .filter(([, n]) => Number(n) > 0)
        .map(([k, n]) => `${unitNames[k] || k}: ${n}`);
      armyChip.title = parts.length > 0
        ? `Quân hiện có — ${parts.join(' • ')}`
        : 'Chưa có quân tại Thành (bấm để chiêu mộ)';
    }
    if (foodEl) foodEl.textContent = `${formatViNumber(food)}t`;
    if (waterEl) waterEl.textContent = `${formatViNumber(water)}t`;
    if (whEl) whEl.textContent = `${formatViNumber(rawTotal + refTotal)} món`;
    if (whChip) {
      whChip.title = `Kho Thành — Nguyên liệu thô: ${rawTotal} • Đặc sản tinh luyện: ${refTotal} • Xe Thồ: ${wh.wagons || 0}/3 • Linh Chu: ${wh.boats || 0}/3`;
    }
  }

  function renderEntityInteractions(tileInfo, biome, dist) {
    const citCell = resolveClickedCitadel(tileInfo);
    const outpostCell = !citCell ? resolveClickedOutpost(tileInfo) : null;
    const regCity = resolveClickedRegionalCity(tileInfo);
    const marchCell = tileInfo?.marchCell || null;
    const isContextClick = tileInfo?.trigger === 'contextmenu';
    const mineNode = tileInfo?.resourceNode || (
      tileInfo?.hasMine && !tileInfo?.water && !tileInfo?.road && tileInfo?.biomeId !== 0 && !citCell && !outpostCell && !regCity
        ? {
            q: tileInfo.q,
            r: tileInfo.r,
            rawId: biome.rawIds?.[0] || 'raw_16_khoang_tho_linh_thach',
            isRareMine: Boolean(tileInfo.isRareMine),
            remainingSupply: null,
            maxSupply: null,
          }
        : null
    );
    const isMineClick = Boolean(mineNode && ((tileInfo?.fog ?? 2) === 2 || engine.getState().overlay === 'trade') && !citCell && !outpostCell && !regCity);
    const eta = computeHexEtaSummary(dist, tileInfo);
    const sx = Number.isFinite(tileInfo?.screenX) ? tileInfo.screenX : null;
    const sy = Number.isFinite(tileInfo?.screenY) ? tileInfo.screenY : null;
    const wasSuppressed = suppressNextSelectSfx;
    suppressNextSelectSfx = false;

    if (!wasSuppressed) {
      if (citCell || outpostCell || regCity || marchCell || isMineClick || isContextClick) sfx.play('entity_open');
      else sfx.play('hex_select');
    }

    const openTabFromPopover = (tabKey) => {
      sfx.play('ui_click');
      closeEntityPopover();
      openDrawer(tabKey);
    };

    const rememberPopoverTile = () => {
      lastPopoverTileInfo = {
        q: tileInfo.q,
        r: tileInfo.r,
        trigger: tileInfo.trigger,
        screenX: sx,
        screenY: sy,
        fog: tileInfo.fog,
      };
    };

    if (citCell?.isMine) {
      rememberPopoverTile();
      const lv = Math.max(1, Math.min(8, Math.floor(Number(citCell.level || 1))));
      const lvMeta = CITADEL_LEVELS[lv] || CITADEL_LEVELS[1];
      const ownerName = citCell.ownerName || getMyOwnerName();
      const shieldMs = Math.max(0, Number(appState.newbieShieldRemainingMs || 0));
      const facCount = Array.isArray(appState.facilities) ? appState.facilities.length : 0;
      const hexBuildings = getCitadelHexBuildingsList(citCell, tileInfo.q, tileInfo.r);
      const hexDetailText = hexBuildings.length > 0
        ? `Ô (${tileInfo.q}, ${tileInfo.r}): ${hexBuildings.map((b) => `${b.name} Lv.${b.level}`).join(', ')}`
        : `Ô (${tileInfo.q}, ${tileInfo.r}): Đất trống (0/4 công trình)`;
      const citCodex = lv >= 6 ? 'vg_bld_thanh_lv8' : lv >= 3 ? 'vg_bld_thanh_lv4' : 'vg_bld_thanh_lv1';
      applyEntityView({
        eyebrow: `THÀNH CỦA BẠN • (${citCell.centerQ}, ${citCell.centerR})`,
        title: `${citCell.name || 'Thành Chính'}`,
        badgeText: `Lv.${lv} • ${lvMeta.hexes}/19 Ô`,
        badgeTone: 'jade',
        codexId: citCodex,
        screenX: sx,
        screenY: sy,
        sub: `Chủ: ${ownerName} • ${shieldMs > 0 ? `Khiên ${formatDurationMs(shieldMs)}` : 'Hết Khiên'} • ${hexDetailText}`,
        stats: [
          ['Phòng Thủ', `${formatViNumber(citCell.defPower ?? lvMeta.def)} DEF`, 'gold'],
          ['Công Trình Ô Này', `${hexBuildings.length}/4 • Tổng ${facCount}`, 'azure'],
        ],
        makeActions: (mini) => [
          el('button', {
            type: 'button',
            className: mini ? 'entity-mini-btn entity-mini-btn--gold' : 'panel-btn panel-btn--gold',
            dataset: { action: 'popover-open-citadel' },
            text: mini ? 'Quản Lý' : 'Quản Lý & Xây Dựng',
            onClick: () => openTabFromPopover('citadel'),
          }),
          el('button', {
            type: 'button',
            className: mini ? 'entity-mini-btn entity-mini-btn--jade' : 'panel-btn panel-btn--jade',
            dataset: { action: 'popover-build-tile' },
            text: 'Xây Ô Này',
            onClick: () => openTabFromPopover('citadel'),
          }),
          el('button', {
            type: 'button',
            className: mini ? 'entity-mini-btn' : 'panel-btn panel-btn--ghost',
            dataset: { action: 'popover-open-march' },
            text: 'Xuất Quân',
            onClick: () => openTabFromPopover('march'),
          }),
          mini
            ? el('button', {
                type: 'button',
                className: 'entity-mini-btn',
                dataset: { action: 'popover-open-inspector' },
                text: 'Soi Ô',
                onClick: () => openTabFromPopover('inspector'),
              })
            : null,
        ].filter(Boolean),
      });
      return;
    }

    if (citCell && !citCell.isMine) {
      rememberPopoverTile();
      const lv = Math.max(1, Math.min(8, Math.floor(Number(citCell.level || 1))));
      const lvMeta = CITADEL_LEVELS[lv] || CITADEL_LEVELS[1];
      const shieldMs = citCell.shieldUntil ? Math.max(0, Date.parse(citCell.shieldUntil) - Date.now()) : 0;
      const ownerName = citCell.ownerName || 'Lãnh Chúa';
      const hexBuildings = getCitadelHexBuildingsList(citCell, tileInfo.q, tileInfo.r);
      const hexDetailText = hexBuildings.length > 0
        ? ` • Ô (${tileInfo.q}, ${tileInfo.r}): ${hexBuildings.map((b) => `${b.name} Lv.${b.level}`).join(', ')}`
        : '';
      const citCodex = lv >= 6 ? 'vg_bld_thanh_lv8' : lv >= 3 ? 'vg_bld_thanh_lv4' : 'vg_bld_thanh_lv1';
      applyEntityView({
        eyebrow: `THÀNH LÁNG GIỀNG • (${citCell.centerQ}, ${citCell.centerR})`,
        title: `Thành của ${ownerName}`,
        badgeText: `Lv.${lv}`,
        badgeTone: 'cinnabar',
        codexId: citCodex,
        screenX: sx,
        screenY: sy,
        sub: `${citCell.name || 'Thành Chính'} • Cách ${dist} ô • EST Bộ ${eta.infLabel} | Kỵ ${eta.cavLabel}${hexDetailText}`,
        stats: [
          ['Phòng Thủ', `${formatViNumber(citCell.defPower ?? lvMeta.def)} DEF`],
          ['Bảo Hộ', shieldMs > 0 ? `Khiên ${formatDurationMs(shieldMs)}` : 'Có Thể Đánh', shieldMs > 0 ? 'jade' : 'danger'],
        ],
        makeActions: (mini) => [
          el('button', {
            type: 'button',
            className: mini ? 'entity-mini-btn entity-mini-btn--gold' : 'panel-btn panel-btn--gold',
            dataset: { action: 'popover-attack-march' },
            text: mini ? 'Công Thành' : 'Công Thành Địch',
            onClick: () => openDispatchModal({
              missionType: 'siege',
              target: { q: citCell.centerQ, r: citCell.centerR, biomeId: tileInfo.biomeId, title: `Thành của ${ownerName}` },
            }),
          }),
          el('button', {
            type: 'button',
            className: mini ? 'entity-mini-btn' : 'panel-btn panel-btn--ghost',
            dataset: { action: 'popover-scout-citadel' },
            text: 'Trinh Sát',
            onClick: () => openDispatchModal({
              missionType: 'scout',
              target: { q: citCell.centerQ, r: citCell.centerR, biomeId: tileInfo.biomeId, title: `Trinh sát ${ownerName}` },
            }),
          }),
          mini
            ? el('button', {
                type: 'button',
                className: 'entity-mini-btn',
                text: 'Soi Ô',
                onClick: () => openTabFromPopover('inspector'),
              })
            : null,
        ].filter(Boolean),
      });
      return;
    }

    if (outpostCell) {
      rememberPopoverTile();
      const isRuined = outpostCell.status === 'ruined';
      const isDecaying = outpostCell.status === 'decaying';
      const statusTxt = isRuined ? 'Phế Tích' : (isDecaying ? 'Suy Tàn' : (outpostCell.isMine ? 'Hoạt Động' : (outpostCell.canResupply ? 'Đồng Minh' : 'Địch')));
      const statusTone = isRuined ? 'cinnabar' : (isDecaying ? 'gold' : (outpostCell.isMine || outpostCell.canResupply ? 'jade' : 'cinnabar'));
      applyEntityView({
        eyebrow: `${outpostCell.isMine ? 'TIỀN ĐỒN CỦA BẠN' : (outpostCell.canResupply ? 'TIỀN ĐỒN ĐỒNG MINH' : 'TIỀN ĐỒN ĐỊCH')} • (${outpostCell.centerQ}, ${outpostCell.centerR})`,
        title: `${outpostCell.name} Lv.${outpostCell.level}`,
        badgeText: statusTxt,
        badgeTone: statusTone,
        codexId: outpostCell.codexId,
        fallbackCodexId: outpostCell.fallbackCodexId,
        screenX: sx,
        screenY: sy,
        sub: `${outpostCell.specialtyName}${outpostCell.isInCore ? ' • +30% Bảo trì Lõi 250×250' : ''} • Cách ${dist} ô`,
        stats: outpostCell.isMine
          ? [
              ['Lương / Nước', `${formatViNumber(outpostCell.foodStock)}t / ${formatViNumber(outpostCell.waterStock)}t`, 'jade'],
              ['Phòng Thủ / HP', `${formatViNumber(outpostCell.defPower)} DEF • ${formatViNumber(outpostCell.hp)}/${formatViNumber(outpostCell.maxHp)}`, 'gold'],
            ]
          : [
              ['Chủ Sở Hữu', outpostCell.ownerName || 'Lãnh Chúa'],
              ['Phòng Thủ / HP', `${formatViNumber(outpostCell.defPower)} DEF • ${formatViNumber(outpostCell.hp)} HP`, outpostCell.canResupply ? 'jade' : 'danger'],
            ],
        makeActions: (mini) => (
          outpostCell.isMine
            ? [
                el('button', {
                  type: 'button',
                  className: mini ? 'entity-mini-btn entity-mini-btn--gold' : 'panel-btn panel-btn--gold',
                  dataset: { action: 'popover-manage-outpost' },
                  text: 'Quản Lý Tiền Đồn',
                  onClick: () => {
                    citadelPanel?.focusOutpost?.(outpostCell.outpostId);
                    openTabFromPopover('citadel');
                  },
                }),
                !isRuined
                  ? el('button', {
                      type: 'button',
                      className: mini ? 'entity-mini-btn entity-mini-btn--jade' : 'panel-btn panel-btn--jade',
                      dataset: { action: 'popover-convoy-outpost' },
                      text: 'Tiếp Tế',
                      onClick: () => openDispatchModal({
                        missionType: 'supply_convoy',
                        fromOutpostId: null,
                        toOutpostId: outpostCell.outpostId,
                        target: { q: outpostCell.centerQ, r: outpostCell.centerR, biomeId: tileInfo.biomeId, title: `Tiếp Tế → ${outpostCell.name}` },
                      }),
                    })
                  : null,
                outpostCell.status === 'active'
                  ? el('button', {
                      type: 'button',
                      className: mini ? 'entity-mini-btn' : 'panel-btn panel-btn--ghost',
                      dataset: { action: 'popover-relay-outpost' },
                      text: 'Xuất Quân Từ Đây',
                      onClick: () => {
                        appState.preferredOriginOutpostId = outpostCell.outpostId;
                        marchPanel?.selectOriginOutpost?.(outpostCell.outpostId);
                        openTabFromPopover('march');
                        showToast('Đã chọn Tiền Đồn làm điểm xuất phát — chuột phải ô đích trên bản đồ hoặc nhập tọa độ để xuất quân', 'jade');
                      },
                    })
                  : null,
              ].filter(Boolean)
            : outpostCell.canResupply
              ? [
                  el('button', {
                    type: 'button',
                    className: mini ? 'entity-mini-btn entity-mini-btn--jade' : 'panel-btn panel-btn--jade',
                    text: 'Hành Quân Tiếp Tế',
                    onClick: () => openDispatchModal({
                      missionType: 'march',
                      target: { q: outpostCell.centerQ, r: outpostCell.centerR, biomeId: tileInfo.biomeId, title: `Tiếp tế tại ${outpostCell.name}` },
                    }),
                  }),
                ]
              : [
                  el('button', {
                    type: 'button',
                    className: mini ? 'entity-mini-btn entity-mini-btn--gold' : 'panel-btn panel-btn--gold',
                    text: 'Cắt Tiếp Tế / Đánh',
                    onClick: () => openDispatchModal({
                      missionType: 'siege',
                      target: { q: outpostCell.centerQ, r: outpostCell.centerR, biomeId: tileInfo.biomeId, title: `Tập kích ${outpostCell.name}` },
                    }),
                  }),
                  el('button', {
                    type: 'button',
                    className: mini ? 'entity-mini-btn' : 'panel-btn panel-btn--ghost',
                    text: 'Trinh Sát',
                    onClick: () => openDispatchModal({
                      missionType: 'scout',
                      target: { q: outpostCell.centerQ, r: outpostCell.centerR, biomeId: tileInfo.biomeId, title: `Trinh sát ${outpostCell.name}` },
                    }),
                  }),
                ]
        ),
      });
      return;
    }

    if (regCity) {
      rememberPopoverTile();
      const topDemands = Array.isArray(regCity.demands) ? regCity.demands.slice(0, 3).join(', ') : '';
      applyEntityView({
        eyebrow: regCity.isCapital ? 'ĐẾ ĐÔ TRUNG TÂM • 169 Ô' : `THÀNH THƯƠNG • ${regCity.regionName}`,
        title: regCity.name,
        badgeText: regCity.faction,
        badgeTone: 'gold',
        codexId: regCity.isCapital ? 'vg_capital_thien_do' : 'vg_bld_thanh_thuong',
        screenX: sx,
        screenY: sy,
        sub: `Mua giá cao 1.4×–1.7×: ${topDemands || 'Mọi đặc sản'} • Cách ${dist} ô`,
        stats: [
          ['Khoảng Cách', `${dist} ô`, 'gold'],
          ['EST Hành Quân', `Bộ ${eta.infLabel} • Kỵ ${eta.cavLabel}`, 'azure'],
        ],
        makeActions: (mini) => [
          el('button', {
            type: 'button',
            className: mini ? 'entity-mini-btn entity-mini-btn--gold' : 'panel-btn panel-btn--gold',
            dataset: { action: 'popover-open-trade' },
            text: mini ? 'Giao Thương' : 'Giao Thương Tại Đây',
            onClick: () => {
              tradePanel?.selectBiome?.(regCity.biomeId);
              openTabFromPopover('trade');
            },
          }),
          el('button', {
            type: 'button',
            className: mini ? 'entity-mini-btn' : 'panel-btn panel-btn--ghost',
            text: 'Đồng Minh',
            onClick: () => {
              tradePanel?.selectBiome?.(regCity.biomeId);
              openTabFromPopover('trade');
            },
          }),
          el('button', {
            type: 'button',
            className: mini ? 'entity-mini-btn' : 'panel-btn panel-btn--ghost',
            dataset: { action: 'popover-open-march' },
            text: 'Điều Quân',
            onClick: () => openDispatchModal({
              missionType: 'march',
              target: { q: regCity.q, r: regCity.r, biomeId: regCity.biomeId, title: regCity.name },
            }),
          }),
          mini
            ? el('button', {
                type: 'button',
                className: 'entity-mini-btn',
                text: 'Soi Ô',
                onClick: () => openTabFromPopover('inspector'),
              })
            : null,
        ].filter(Boolean),
      });
      return;
    }

    if (appState.authenticated && !appState.citadel) {
      rememberPopoverTile();
      const verdict = formatBasePlacementVerdict({
        q: tileInfo.q,
        r: tileInfo.r,
        level: 1,
        existingCitadels: appState.otherCitadels || [],
        seasonSeed: appState.seasonSeed,
        enforceLv8Reserve: true,
      });
      const waterVi = tileInfo.water ? (WATER_LABELS_VI[tileInfo.water] || tileInfo.water) : biome.water;
      applyEntityView({
        eyebrow: `KHAI QUỐC LẬP THÀNH • (${tileInfo.q}, ${tileInfo.r})`,
        title: biome.name,
        badgeText: verdict.allowed ? 'Hợp Lệ' : 'Bị Chặn',
        badgeTone: verdict.allowed ? 'jade' : 'cinnabar',
        codexId: biome.codexId,
        screenX: sx,
        screenY: sy,
        sub: verdict.allowed
          ? 'Lập thành nhận +10.000 Tri Linh, 40 Quân & Khiên Tân Thủ 5 ngày.'
          : verdict.label,
        notice: { message: verdict.label, tone: verdict.allowed ? 'jade' : 'danger' },
        stats: [
          ['Đất', tileInfo.water ? 'Mặt Nước' : biome.soil],
          ['Nước', waterVi, 'azure'],
        ],
        makeActions: (mini) => [
          el('button', {
            type: 'button',
            className: mini ? 'entity-mini-btn entity-mini-btn--jade' : 'panel-btn panel-btn--jade',
            disabled: !verdict.allowed,
            dataset: { action: 'citadel-place-quick' },
            text: `Đặt Thành (${tileInfo.q}, ${tileInfo.r})`,
            onClick: async () => {
              if (!verdict.allowed) {
                sfx.play('error');
                return;
              }
              closeEntityPopover();
              await handlePanelAction('citadel_place', { q: tileInfo.q, r: tileInfo.r });
            },
          }),
          mini
            ? el('button', {
                type: 'button',
                className: 'entity-mini-btn',
                text: 'Soi Ô',
                onClick: () => openTabFromPopover('inspector'),
              })
            : null,
        ].filter(Boolean),
      });
      return;
    }

    if (marchCell) {
      rememberPopoverTile();
      const fromTxt = marchCell.from ? `(${marchCell.from.q}, ${marchCell.from.r})` : '?';
      const toTxt = marchCell.to ? `(${marchCell.to.q}, ${marchCell.to.r})` : '?';
      const isRet = marchCell.status === 'returning';
      const effNowMs = getEffectiveWorldNowMs();
      const remMs = marchCell.etaAt ? Math.max(0, Date.parse(marchCell.etaAt) - effNowMs) : 0;
      const sup = computeLiveMarchSupplyStatus(marchCell, effNowMs, { season: appState.season || 'spring', biomeId: tileInfo.biomeId });
      const marchStats = sup.isPetMarch
        ? [
            ['Vị Trí & ETA', `(${tileInfo.q}, ${tileInfo.r}) • ${remMs > 0 ? formatDurationMs(remMs) : 'Đang nhập...'}`],
            ['Trạng Thái Linh Thú', 'Linh Thú Độc Lập (Tự rút <=25% HP)', 'gold'],
            ['Tốc Rút Lui', '2,05p/ô (tối đa 1,845p/ô)', 'azure'],
            ['Khế Ước', 'Sinh Tử Thật', 'danger'],
          ]
        : [
            ['Vị Trí & ETA', `(${tileInfo.q}, ${tileInfo.r}) • ${remMs > 0 ? formatDurationMs(remMs) : 'Đang nhập...'}`],
            ['Lương Thực Còn', `${formatViNumber(sup.foodTonsLeft, 1)}/${formatViNumber(sup.foodCapTons, 1)}t (${formatSurvivalDuration(sup.foodHoursLeft)})`, sup.isStarving ? 'danger' : 'gold'],
            ['Nước Sạch Còn', `${formatViNumber(sup.waterTonsLeft, 1)}/${formatViNumber(sup.waterCapTons, 1)}t (${formatSurvivalDuration(sup.waterHoursLeft)})`, sup.isDehydrated ? 'danger' : 'azure'],
            ['EST Còn Sống', `${formatSurvivalDuration(sup.survivalHoursLeft)} (${(sup.isStarving || sup.isDehydrated) ? 'Đang Hao Quân!' : (sup.willRunOutBeforeEta ? 'Thiếu Lương/Nước!' : 'An Toàn')})`, (sup.isStarving || sup.isDehydrated) ? 'danger' : (sup.willRunOutBeforeEta ? 'gold' : 'jade')],
          ];
      applyEntityView({
        eyebrow: marchCell.missionType === 'trade'
          ? 'ĐOÀN THƯƠNG GIAO DỊCH'
          : (marchCell.missionType === 'harvest' ? 'ĐOÀN DÂN CÔNG KHAI THÁC' : 'ĐOÀN QUÂN HÀNH QUÂN'),
        title: marchCell.tradeOrder?.cityName
          ? `Đoàn Thương → ${marchCell.tradeOrder.cityName}`
          : (marchCell.harvestTarget?.rawName
            ? `Dân Công • ${marchCell.harvestTarget.rawName}`
            : `Đội Hình ${marchCell.totalUnits || ''} Quân`.trim()),
        badgeText: isRet ? 'Đang Về Thành' : (marchCell.status === 'retreating' ? 'Đang Rút' : 'Đang Tiến'),
        badgeTone: isRet || marchCell.missionType === 'trade' ? 'gold' : (marchCell.isHostile ? 'cinnabar' : 'jade'),
        screenX: sx,
        screenY: sy,
        sub: `Tuyến: ${fromTxt} → ${toTxt}`,
        stats: marchStats,
        makeActions: (mini) => [
          !isRet && marchCell.march_id
            ? el('button', {
                type: 'button',
                className: mini ? 'entity-mini-btn entity-mini-btn--gold' : 'panel-btn panel-btn--gold',
                text: 'Thu Hồi',
                onClick: async () => {
                  closeEntityPopover();
                  await handlePanelAction('march_recall', { marchId: marchCell.march_id });
                },
              })
            : null,
          el('button', {
            type: 'button',
            className: mini ? 'entity-mini-btn' : 'panel-btn panel-btn--ghost',
            text: 'Xem Quân',
            onClick: () => openTabFromPopover('march'),
          }),
          mini
            ? el('button', {
                type: 'button',
                className: 'entity-mini-btn',
                text: 'Soi Ô',
                onClick: () => openTabFromPopover('inspector'),
              })
            : null,
        ].filter(Boolean),
      });
      return;
    }

    if (isMineClick) {
      rememberPopoverTile();
      const rawId = mineNode.rawId || biome.rawIds?.[0] || 'raw_16_khoang_tho_linh_thach';
      const rawName = mineNode.rawName || RAW_RESOURCE_NAMES[rawId] || 'Khoáng Sản Cổ Đại';
      const rawCodexId = RAW_ID_TO_CODEX_ID[rawId] || biome.codexId;
      const isRare = Boolean(mineNode.isRareMine || tileInfo.isRareMine);
      const ownedWorkers = Math.max(0, Math.floor(Number(appState.armyUnits?.worker || 0)));
      const freeWorkers = appState.authenticated && appState.availableUnits?.worker != null
        ? Math.max(0, Math.floor(Number(appState.availableUnits.worker)))
        : ownedWorkers;
      // Check active own Outposts within <= 24 hexes (prefer Mining Camp <= 20 hexes with stationed workers)
      let bestHarvestOutpost = null;
      let bestHarvestOpDist = Infinity;
      for (const op of appState.outposts || []) {
        if (!op || String(op.status || 'active') !== 'active') continue;
        const opWorkers = Math.max(0, Math.floor(Number(op.garrison_json?.worker || 0)));
        if (opWorkers <= 0) continue;
        const od = hexDistance(Number(op.center_q), Number(op.center_r), tileInfo.q, tileInfo.r);
        if (od <= 0 || od > 24) continue;
        const isCampBonus = op.specialty === 'mining_camp' && od <= OUTPOST_CONSTANTS.MINING_CAMP_HARVEST_RADIUS;
        const prevIsCamp = bestHarvestOutpost?.specialty === 'mining_camp' && bestHarvestOpDist <= OUTPOST_CONSTANTS.MINING_CAMP_HARVEST_RADIUS;
        if (!bestHarvestOutpost || (isCampBonus && !prevIsCamp) || (isCampBonus === prevIsCamp && od < bestHarvestOpDist)) {
          bestHarvestOutpost = op;
          bestHarvestOpDist = od;
        }
      }
      const citCanHarvest = Boolean(appState.citadel) && dist <= 24 && freeWorkers > 0;
      const preferOutpostForMine = Boolean(
        bestHarvestOutpost
        && (!citCanHarvest || (bestHarvestOutpost.specialty === 'mining_camp' && bestHarvestOpDist <= OUTPOST_CONSTANTS.MINING_CAMP_HARVEST_RADIUS)),
      );
      const effectiveHarvestDist = preferOutpostForMine ? bestHarvestOpDist : dist;
      const effectiveHarvestWorkers = preferOutpostForMine
        ? Math.max(0, Math.floor(Number(bestHarvestOutpost.garrison_json?.worker || 0)))
        : freeWorkers;
      const ownedRawQty = Math.max(0, Math.floor(Number(appState.warehouse?.raw?.[rawId] ?? appState.warehouse?.items?.[rawId] ?? 0)));
      const canHarvestHere = Boolean(appState.citadel) && (citCanHarvest || Boolean(bestHarvestOutpost));
      const harvestBtnLabel = !appState.citadel
        ? 'Đặt Thành Trước'
        : !canHarvestHere
          ? (dist > 24 ? `Quá Xa (${dist} > 24 Ô)` : 'Hết Dân Công Rảnh')
          : preferOutpostForMine
            ? `Khai Thác Từ Tiền Đồn (${effectiveHarvestWorkers})`
            : `Cử Dân Công (${freeWorkers})`;
      const supplyText = mineNode.remainingSupply != null
        ? (mineNode.maxSupply != null ? `${formatViNumber(mineNode.remainingSupply)} / ${formatViNumber(mineNode.maxSupply)}` : `${formatViNumber(mineNode.remainingSupply)} còn lại`)
        : (isRare ? 'Trữ Lượng Hiếm' : 'Dồi Dào • Reset T2');

      applyEntityView({
        eyebrow: `${isRare ? 'MỎ HIẾM CỔ ĐẠI' : 'MỎ TÀI NGUYÊN'} • (${tileInfo.q}, ${tileInfo.r})`,
        title: rawName,
        badgeText: isRare ? 'Hiếm • Không Reset' : 'Reset Thứ 2',
        badgeTone: isRare ? 'gold' : 'jade',
        codexId: rawCodexId,
        screenX: sx,
        screenY: sy,
        sub: `${biome.name} • Cách ${effectiveHarvestDist} ô${preferOutpostForMine ? ` từ ${bestHarvestOutpost.name || 'Tiền Đồn'}` : ''} • Trữ lượng: ${supplyText}`,
        stats: [
          ['Dân Công Rảnh', preferOutpostForMine ? `${formatViNumber(effectiveHarvestWorkers)} (Tiền Đồn)` : `${formatViNumber(freeWorkers)} / ${formatViNumber(ownedWorkers)}`, effectiveHarvestWorkers > 0 ? 'jade' : 'danger'],
          ['Kho Đang Có', `${formatViNumber(ownedRawQty)} thô`, 'gold'],
        ],
        makeActions: (mini) => [
          el('button', {
            type: 'button',
            className: mini ? 'entity-mini-btn entity-mini-btn--jade' : 'panel-btn panel-btn--jade',
            disabled: !canHarvestHere,
            dataset: { action: 'mine-harvest-quick' },
            text: mini ? (canHarvestHere ? 'Khai Thác' : harvestBtnLabel) : harvestBtnLabel,
            onClick: () => {
              if (!canHarvestHere) return;
              openDispatchModal({
                missionType: 'harvest',
                ...(preferOutpostForMine ? { fromOutpostId: bestHarvestOutpost.outpost_id } : {}),
                target: { q: tileInfo.q, r: tileInfo.r, biomeId: tileInfo.biomeId, title: `Mỏ ${rawName} (${tileInfo.q}, ${tileInfo.r})` },
                harvestInfo: { rawId, rawName, isRareMine: isRare },
              });
            },
          }),
          el('button', {
            type: 'button',
            className: mini ? 'entity-mini-btn entity-mini-btn--gold' : 'panel-btn panel-btn--gold',
            dataset: { action: 'mine-open-refine' },
            text: 'Tinh Luyện',
            onClick: () => openTabFromPopover('trade'),
          }),
          el('button', {
            type: 'button',
            className: mini ? 'entity-mini-btn' : 'panel-btn panel-btn--ghost',
            dataset: { action: 'mine-open-march' },
            text: 'Cử Quân',
            onClick: () => openDispatchModal({
              missionType: 'march',
              target: { q: tileInfo.q, r: tileInfo.r, biomeId: tileInfo.biomeId, title: `${biome.name} (${tileInfo.q}, ${tileInfo.r})` },
            }),
          }),
          mini
            ? el('button', {
                type: 'button',
                className: 'entity-mini-btn',
                text: 'Soi Ô',
                onClick: () => openTabFromPopover('inspector'),
              })
            : null,
        ].filter(Boolean),
      });
      return;
    }

    if (isContextClick) {
      rememberPopoverTile();
      const fogLabels = ['Sương Mù', 'Đã Khám Phá', 'Sáng Rõ'];
      const waterVi = tileInfo.water ? (WATER_LABELS_VI[tileInfo.water] || tileInfo.water) : biome.water;
      const isEmptyRevealedLand = Boolean(
        appState.citadel
        && (tileInfo.fog ?? 2) === 2
        && !tileInfo.water
        && !tileInfo.hasMine
        && !isImperialCapitalHex(tileInfo.q, tileInfo.r),
      );
      const foundCheck = isEmptyRevealedLand ? evaluateOutpostPlacementClient(tileInfo) : null;
      const capDist = hexDistance(tileInfo.q, tileInfo.r, CAPITAL_Q, CAPITAL_R);
      const isCoreOutpostZone = isInsideNoBaseCore(tileInfo.q, tileInfo.r) && capDist > OUTPOST_CONSTANTS.MIN_CAPITAL_CENTER_DISTANCE;

      applyEntityView({
        eyebrow: `Ô LỤC GIÁC • (${tileInfo.q}, ${tileInfo.r})`,
        title: biome.name,
        badgeText: fogLabels[tileInfo.fog ?? 2],
        badgeTone: tileInfo.fog === 2 ? 'jade' : 'neutral',
        codexId: biome.codexId,
        screenX: sx,
        screenY: sy,
        sub: `${tileInfo.water ? 'Mặt Nước' : biome.soil} • ${waterVi} • Cách ${dist} ô`,
        stats: [
          ['EST Bộ / Kỵ', `${eta.infLabel} / ${eta.cavLabel}`, 'gold'],
          ['EST Dân Công', eta.workerLabel, 'azure'],
        ],
        extraNodes: isEmptyRevealedLand
          ? () => {
              const barChildren = [];
              if (isCoreOutpostZone) {
                barChildren.push(
                  el('div', { className: 'popover-core-badge tnum', text: '+30% Bảo trì Lõi 250×250 (156 TL/ngày)' }),
                );
              }
              const specBtns = Object.values(OUTPOST_SPECIALTIES).map((sp) => el('button', {
                type: 'button',
                className: `popover-spec-chip${contextOutpostSpecialty === sp.id ? ' is-active' : ''}`,
                dataset: { popoverSpecialty: sp.id },
                ariaPressed: String(contextOutpostSpecialty === sp.id),
                text: sp.shortName,
                onClick: () => {
                  contextOutpostSpecialty = sp.id;
                  refreshOpenPopoverIfVisible();
                },
              }));
              barChildren.push(
                el('div', { className: 'popover-spec-row', role: 'group', ariaLabel: 'Chọn loại Tiền Đồn' }, ...specBtns),
              );
              if (foundCheck && !foundCheck.allowed) {
                barChildren.push(el('div', { className: 'popover-outpost-warn', text: foundCheck.reason }));
              }
              return [el('div', { className: 'popover-outpost-bar' }, ...barChildren)];
            }
          : null,
        makeActions: (mini) => [
          isEmptyRevealedLand
            ? el('button', {
                type: 'button',
                className: mini ? 'entity-mini-btn entity-mini-btn--jade' : 'panel-btn panel-btn--jade',
                disabled: !foundCheck?.allowed,
                dataset: { action: 'context-found-outpost' },
                text: 'Lập Tiền Đồn',
                onClick: () => {
                  if (!foundCheck?.allowed) return;
                  openDispatchModal({
                    missionType: 'found_outpost',
                    specialty: contextOutpostSpecialty,
                    target: { q: tileInfo.q, r: tileInfo.r, biomeId: tileInfo.biomeId, title: `${biome.name} (${tileInfo.q}, ${tileInfo.r})` },
                  });
                },
              })
            : null,
          el('button', {
            type: 'button',
            className: mini ? 'entity-mini-btn entity-mini-btn--gold' : 'panel-btn panel-btn--gold',
            dataset: { action: 'context-march-here' },
            text: 'Hành Quân',
            onClick: () => openDispatchModal({
              missionType: 'march',
              target: { q: tileInfo.q, r: tileInfo.r, biomeId: tileInfo.biomeId, title: `${biome.name} (${tileInfo.q}, ${tileInfo.r})` },
            }),
          }),
          el('button', {
            type: 'button',
            className: mini ? 'entity-mini-btn' : 'panel-btn panel-btn--ghost',
            dataset: { action: 'context-scout-here' },
            text: 'Trinh Sát',
            onClick: () => openDispatchModal({
              missionType: 'scout',
              target: { q: tileInfo.q, r: tileInfo.r, biomeId: tileInfo.biomeId, title: `Trinh sát (${tileInfo.q}, ${tileInfo.r})` },
            }),
          }),
          mini
            ? el('button', {
                type: 'button',
                className: 'entity-mini-btn',
                dataset: { action: 'context-inspect-here' },
                text: 'Soi Ô',
                onClick: () => openTabFromPopover('inspector'),
              })
            : null,
        ].filter(Boolean),
      });
      return;
    }

    closeEntityPopover();
    if (inspEntitySlot) inspEntitySlot.hidden = true;
  }

  function refreshOpenPopoverIfVisible() {
    if (!entityPopoverEl || entityPopoverEl.hidden || !lastPopoverTileInfo) return;
    const saved = lastPopoverTileInfo;
    const tile = getTileData(saved.q, saved.r, appState.seasonSeed);
    const biome = BIOMES_DATA[tile.biomeId] || BIOMES_DATA[1];
    const originQ = appState.citadel?.center_q ?? 296;
    const originR = appState.citadel?.center_r ?? 558;
    const dist = hexDistance(originQ, originR, tile.q, tile.r);
    suppressNextSelectSfx = true;
    renderEntityInteractions({
      ...tile,
      biome,
      fog: engine.getFogLevel ? engine.getFogLevel(tile.q, tile.r) : (saved.fog ?? 2),
      resourceNode: engine.findResourceNodeAtHex ? engine.findResourceNodeAtHex(tile.q, tile.r) : null,
      trigger: saved.trigger,
      screenX: saved.screenX,
      screenY: saved.screenY,
    }, biome, dist);
  }

  const cdnBase = (typeof window !== 'undefined' && window.__SUMI_REALM_CDN_BASE__) || DEFAULT_CDN_BASE;
  const manifestMap = (
    typeof window !== 'undefined'
    && window.__SUMI_REALM_MANIFEST_MAP__
    && typeof window.__SUMI_REALM_MANIFEST_MAP__ === 'object'
  ) ? window.__SUMI_REALM_MANIFEST_MAP__ : null;
  const engine = createHexMapEngine(hexCanvas, minimapCanvas, {
    cdnBase,
    manifestMap,
    initialCenter: { q: appState.citadel.center_q, r: appState.citadel.center_r },
    initialHexSize: 26,
    onSelectHex: renderInspector,
    onMapInteract: () => {
      closeEntityPopover();
      closeMobileLayersPopover();
      closeStageRoadmapPopover();
    },
    onTelemetry: ({ coords, fps, lod }) => {
      if (teleCoords) teleCoords.textContent = `(${coords.q}, ${coords.r})`;
      if (teleFps) teleFps.textContent = `${fps} FPS`;
      if (teleLod) teleLod.textContent = `LOD ${lod}`;
    },
  });

  // Panel & Modal Mounts
  const modalBackdrop = document.getElementById('modalSlotPermadeath');
  const permadeathModal = mountPetPermadeathModal(modalBackdrop);
  const openPetPermadeathModal = (petContext, onConfirm) => permadeathModal.open(petContext, onConfirm);

  const dispatchBackdrop = document.getElementById('modalSlotDispatch');
  const dispatchModal = mountDispatchModal(dispatchBackdrop, { getState: () => appState });
  const resolvePreferredOriginForRequest = (request) => {
    if (!request || request.fromOutpostId !== undefined) return request;
    const m = request.missionType || 'march';
    if (!['march', 'scout', 'siege', 'attack'].includes(m)) return request;
    const prefId = appState.preferredOriginOutpostId;
    if (!prefId) return request;
    const op = (appState.outposts || []).find((o) => String(o?.outpost_id) === String(prefId) && String(o?.status || 'active') === 'active');
    if (!op) {
      appState.preferredOriginOutpostId = null;
      return request;
    }
    const tq = Number(request.target?.q);
    const tr = Number(request.target?.r);
    if (Number.isFinite(tq) && Number.isFinite(tr) && tq === Number(op.center_q) && tr === Number(op.center_r)) {
      return request;
    }
    return { ...request, fromOutpostId: op.outpost_id };
  };

  const openDispatchModal = (request) => {
    sfx.play('entity_open');
    closeEntityPopover();
    dispatchModal.open(resolvePreferredOriginForRequest(request), async (dispatchPayload) => {
      if (dispatchPayload.missionType === 'found_outpost') {
        return handlePanelAction('outpost_found', {
          q: Number(dispatchPayload.q ?? dispatchPayload.target?.q),
          r: Number(dispatchPayload.r ?? dispatchPayload.target?.r),
          specialty: dispatchPayload.specialty || 'farm_estate',
          ...(dispatchPayload.name ? { name: dispatchPayload.name } : {}),
          units: dispatchPayload.units,
          wagonsCount: dispatchPayload.wagonsCount || 0,
          useLinhChu: Boolean(dispatchPayload.useLinhChu),
          keepWorkersAtOutpost: dispatchPayload.keepWorkersAtOutpost !== false,
          etaMinutes: dispatchPayload.etaMinutes,
        });
      }
      if (dispatchPayload.missionType === 'supply_convoy' || dispatchPayload.missionType === 'garrison_transfer') {
        return handlePanelAction('outpost_convoy', {
          missionType: dispatchPayload.missionType,
          ...(dispatchPayload.fromOutpostId ? { fromOutpostId: dispatchPayload.fromOutpostId } : {}),
          ...(dispatchPayload.toOutpostId ? { toOutpostId: dispatchPayload.toOutpostId } : {}),
          food: dispatchPayload.food || 0,
          water: dispatchPayload.water || 0,
          items: dispatchPayload.items && typeof dispatchPayload.items === 'object' ? dispatchPayload.items : {},
          units: dispatchPayload.units,
          wagonsCount: dispatchPayload.wagonsCount || 0,
          useLinhChu: Boolean(dispatchPayload.useLinhChu),
          stayAtDestination: dispatchPayload.missionType === 'garrison_transfer' || Boolean(dispatchPayload.stayAtDestination),
          origin: dispatchPayload.origin,
          target: dispatchPayload.target,
          etaMinutes: dispatchPayload.etaMinutes,
        });
      }
      if (dispatchPayload.missionType === 'harvest') {
        return handlePanelAction('mine_harvest', {
          q: dispatchPayload.target.q,
          r: dispatchPayload.target.r,
          ...(dispatchPayload.fromOutpostId ? { fromOutpostId: dispatchPayload.fromOutpostId } : {}),
          workersCount: dispatchPayload.units?.worker || 1,
          units: dispatchPayload.units,
          wagonsCount: dispatchPayload.wagonsCount || 0,
          cargo: dispatchPayload.cargo || null,
          rawId: dispatchPayload.harvestInfo?.rawId,
          rawName: dispatchPayload.harvestInfo?.rawName,
          etaMinutes: dispatchPayload.etaMinutes,
        });
      }
      if (dispatchPayload.missionType === 'trade') {
        return handlePanelAction('trade_dispatch', {
          biomeId: dispatchPayload.tradeInfo?.biomeId,
          refinedItemId: dispatchPayload.tradeInfo?.refinedItemId,
          itemName: dispatchPayload.tradeInfo?.itemName,
          cityName: dispatchPayload.tradeInfo?.cityName,
          qty: dispatchPayload.tradeInfo?.qty,
          totalPureTl: dispatchPayload.tradeInfo?.totalPureTl,
          units: dispatchPayload.units,
          wagonsCount: dispatchPayload.wagonsCount || 0,
          isRiverBoat: Boolean(dispatchPayload.isRiverBoat),
          useLinhChu: Boolean(dispatchPayload.useLinhChu),
          cargo: dispatchPayload.cargo || null,
          origin: dispatchPayload.origin,
          target: dispatchPayload.target,
          etaMinutes: dispatchPayload.etaMinutes,
        });
      }
      return handlePanelAction('march_dispatch', {
        missionType: dispatchPayload.missionType || 'march',
        marchType: dispatchPayload.missionType || 'march',
        confirmBreakShield: dispatchPayload.confirmBreakShield === true,
        ...(dispatchPayload.fromOutpostId ? { fromOutpostId: dispatchPayload.fromOutpostId } : {}),
        ...(dispatchPayload.toOutpostId ? { toOutpostId: dispatchPayload.toOutpostId } : {}),
        origin: dispatchPayload.origin,
        target: dispatchPayload.target,
        units: dispatchPayload.units,
        wagonsCount: dispatchPayload.wagonsCount || 0,
        isRiverBoat: Boolean(dispatchPayload.isRiverBoat),
        useLinhChu: Boolean(dispatchPayload.useLinhChu),
        cargo: dispatchPayload.cargo || null,
        etaMinutes: dispatchPayload.etaMinutes,
      });
    });
  };

  async function handlePanelAction(actionType, payload = {}) {
    const guestSuffix = appState.authenticated
      ? ''
      : ' (Chế độ mô phỏng — Đăng nhập Discord để lưu thật)';

    if (actionType === 'focus_hex') {
      const fq = Number(payload.q);
      const fr = Number(payload.r);
      const zoom = Number(payload.zoom || 22);
      if (Number.isFinite(fq) && Number.isFinite(fr)) {
        sfx.play('ui_click');
        const tile = getTileData(fq, fr, appState.seasonSeed);
        appState.selectedHex = { q: fq, r: fr };
        appState.selectedTile = {
          ...tile,
          biome: BIOMES_DATA[tile.biomeId],
          fog: engine.getFogLevel ? engine.getFogLevel(fq, fr) : 2,
          inNoBaseCore: isInsideNoBaseCore(fq, fr),
        };
        suppressNextSelectSfx = true;
        engine.flyToHex(fq, fr, zoom);
        refreshAllPanels();
      }
      return { ok: true };
    }

    if (actionType === 'march_focus') {
      const livePos = engine.getMarchLiveCoords?.(payload.marchId);
      const found = (appState.marches || []).find((m) => String(m.march_id) === String(payload.marchId));
      const fq = livePos?.q ?? found?.q ?? found?.from?.q;
      const fr = livePos?.r ?? found?.r ?? found?.from?.r;
      if (Number.isFinite(fq) && Number.isFinite(fr)) {
        sfx.play('ui_click');
        engine.flyToHex(fq, fr, 26);
      }
      return { ok: true };
    }

    if (actionType === 'open_refinery_item') {
      const itemId = String(payload.itemId || '').trim();
      sfx.play('ui_click');
      openDrawer('trade');
      if (itemId && typeof tradePanel?.selectRefineItem === 'function') {
        tradePanel.selectRefineItem(itemId);
      }
      return { ok: true };
    }

    if (appState.authenticated) {
      const idemKey = payload.idempotencyKey || makeClientIdemKey(actionType);
      const endpointMap = {
        citadel_place: '/api/realm/citadel/place',
        citadel_upgrade: '/api/realm/citadel/upgrade',
        citadel_facility: '/api/realm/citadel/facility',
        citadel_facility_demolish: '/api/realm/citadel/facility/demolish',
        citadel_farm_harvest: '/api/realm/citadel/farm-harvest',
        outpost_found: '/api/realm/outpost/found',
        outpost_upgrade: '/api/realm/outpost/upgrade',
        outpost_build: '/api/realm/outpost/build',
        outpost_facility_demolish: '/api/realm/outpost/facility/demolish',
        outpost_convoy: '/api/realm/outpost/convoy',
        outpost_auto_convoy: '/api/realm/outpost/auto-convoy',
        outpost_abandon: '/api/realm/outpost/abandon',
        march_dispatch: '/api/realm/marches/dispatch',
        march_recall: '/api/realm/marches/recall',
        pet_deploy: '/api/realm/pets/deploy',
        army_recruit: '/api/realm/army/recruit',
        army_train: '/api/realm/army/train',
        army_heal: '/api/realm/army/heal',
        vassal_rebel: '/api/realm/vassal/rebel',
        mine_harvest: '/api/realm/mine/harvest',
        goods_refine: '/api/realm/refine',
        trade_dispatch: '/api/realm/trade/dispatch',
        trade_sell: '/api/realm/trade/sell',
        trade_auto_rule: '/api/realm/trade/auto-rule',
        trade_gift: '/api/realm/trade/gift',
        trade_alliance: '/api/realm/trade/alliance',
        labyrinth_raid: '/api/realm/labyrinth/raid',
        labyrinth_gate: '/api/realm/labyrinth/gate-town',
        bridge_deposit: '/api/realm/bridge/deposit',
        bridge_convert: '/api/realm/bridge/convert',
        shop_buy: '/api/realm/shop/buy',
      };
      if (actionType === 'trade_send_caravan') {
        const destBiome = BIOMES_DATA[Number(payload.biomeId ?? 1)] || BIOMES_DATA[1];
        const destQ = destBiome.id === 0 ? CAPITAL_Q : destBiome.cx;
        const destR = destBiome.id === 0 ? CAPITAL_R : destBiome.cy;
        appState.selectedHex = { q: destQ, r: destR };
        suppressNextSelectSfx = true;
        engine.flyToHex(destQ, destR, 18);
        openDrawer('march');
        refreshAllPanels();
        const msg = `Đã chọn đích ${destBiome.city} (${destQ}, ${destR}) — hãy xếp quân & hàng thương mại để xuất phát!`;
        showToast(msg, 'jade');
        return { ok: true, message: msg };
      }
      const apiPath = endpointMap[actionType];
      if (apiPath) {
        try {
          const serverRes = await apiPost(apiPath, payload, {
            idempotencyKey: idemKey,
            fetchImpl: activeFetchImpl,
          });
          if (serverRes?.state) {
            hydrateLiveRealmState(serverRes);
          } else {
            try {
              const freshState = await apiGet('/api/realm/state', { fetchImpl: activeFetchImpl });
              if (freshState && typeof freshState === 'object') {
                hydrateLiveRealmState(freshState);
              }
            } catch {
              // Fall back gracefully if follow-up state pull is temporarily unavailable
            }
          }
          const actionLabels = {
            citadel_place: 'Đã đặt Thành Chính thành công (+10.000 Tri Linh Khai Quốc & 20 Dân Công + 20 Bộ Binh)!',
            citadel_upgrade: `Đã nâng cấp Thành Chính lên Lv.${appState.citadel?.level || payload.targetLevel || 2}!`,
            citadel_facility: 'Đã xây công trình trên ô lãnh thổ thành công!',
            citadel_facility_demolish: 'Đã gỡ công trình trên ô lãnh thổ thành công!',
            outpost_found: 'Đã cử Đoàn Khai Hoang lập Tiền Đồn thành công!',
            outpost_upgrade: 'Đã nâng cấp Tiền Đồn thành công!',
            outpost_build: 'Đã xây công trình tại Tiền Đồn thành công!',
            outpost_facility_demolish: 'Đã gỡ công trình tại Tiền Đồn thành công!',
            outpost_convoy: 'Đã cử Đoàn Tiếp Tế / Điều Quân Tiền Đồn thành công!',
            outpost_auto_convoy: 'Đã lưu cấu hình Vận Lương Tự Động thành công!',
            outpost_abandon: 'Đã phá dỡ Tiền Đồn & thu hồi 40% vật liệu về Thành Chính!',
            march_dispatch: 'Đã xuất quân hành quân thành công!',
            trade_gift: 'Đã gửi Lễ Vật Ngoại Giao (+5 Thiện Cảm)!',
            trade_auto_rule: 'Đã lưu Quy Tắc Auto-Trade thành công!',
            bridge_deposit: 'Đã nạp Linh Thạch → Tri Linh nội bộ thành công!',
            bridge_convert: 'Đã quy đổi Tri Linh → Linh Thạch thành công!',
            shop_buy: 'Đã mua vật phẩm Shop Web thành công!',
          };
          const okMsg = serverRes?.message || actionLabels[actionType] || 'Đã đồng bộ máy chủ thành công!';
          playActionSfx(actionType);
          showToast(okMsg, 'jade');
          syncFoundingBanner();
          syncEngineFromState();
          if (actionType === 'citadel_place' && appState.citadel) {
            engine.triggerHexPulse?.(appState.citadel.center_q, appState.citadel.center_r);
            suppressNextSelectSfx = true;
            engine.flyToHex(appState.citadel.center_q, appState.citadel.center_r, 26);
            activateRailTab('citadel');
          } else {
            if (actionType === 'citadel_upgrade' && appState.citadel) {
              engine.triggerHexPulse?.(appState.citadel.center_q, appState.citadel.center_r);
            }
            if (appState.selectedTile) {
              renderInspector({ ...appState.selectedTile, fog: appState.citadel ? 2 : appState.selectedTile.fog });
            } else {
              refreshAllPanels();
            }
            refreshOpenPopoverIfVisible();
          }
          return { ok: true, message: okMsg, serverRes };
        } catch (err) {
          const errMsg = err?.message || 'Yêu cầu thất bại.';
          sfx.play('error');
          showToast(errMsg, 'danger');
          return { ok: false, message: errMsg };
        }
      }
    }

    // Local preview simulation updates (zero 401 network calls in Guest Preview!)
    let message = 'Đã cập nhật mô phỏng.';
    switch (actionType) {
      case 'citadel_place': {
        const tile = getTileData(payload.q, payload.r, appState.seasonSeed);
        appState.citadel = {
          ...appState.citadel,
          center_q: payload.q,
          center_r: payload.r,
          level: 1,
          biomeId: tile.biomeId,
        };
        message = `Đã đặt Thành Chính tại (${payload.q}, ${payload.r})${guestSuffix}`;
        break;
      }
      case 'citadel_upgrade': {
        const readiness = evaluateClientCitadelUpgradeReadiness(appState);
        if (!readiness.canUpgrade) {
          const failed = readiness.checks.find((c) => !c.met);
          return {
            ok: false,
            message: failed
              ? `Chưa đủ điều kiện nâng cấp: ${failed.label} (Có ${failed.current} / Cần ${failed.required}).`
              : 'Chưa đủ điều kiện nâng cấp Thành Chính.',
          };
        }
        const lv = Math.min(8, Number(payload.targetLevel || (appState.citadel.level + 1)));
        const req = CLIENT_CITADEL_UPGRADE_REQUIREMENTS[lv];
        if (req) {
          const cost = Number(req.triLinh || 0);
          appState.economy.pureTl = Math.max(0, Number(appState.economy.pureTl || 0) - cost);
          appState.economy.nonBridgeableTl = Math.max(0, Number(appState.economy.nonBridgeableTl || 0) - cost);
          appState.economy.weeklySpentTl = Number(appState.economy.weeklySpentTl || 0) + cost;
          appState.warehouse ||= { items: {}, raw: {}, refined: {}, rawTotal: 0, refinedTotal: 0, wagons: 0, boats: 0 };
          appState.warehouse.refined ||= {};
          appState.warehouse.items ||= {};
          for (const [itemId, qty] of Object.entries(req.materials || {})) {
            const cur = Math.max(0, Number(appState.warehouse.refined[itemId] ?? appState.warehouse.items[itemId] ?? 0));
            const nextQty = Math.max(0, cur - qty);
            appState.warehouse.refined[itemId] = nextQty;
            appState.warehouse.items[itemId] = nextQty;
          }
          appState.warehouse.refinedTotal = Object.values(appState.warehouse.refined).reduce((s, n) => s + Math.max(0, Number(n || 0)), 0);
        }
        appState.citadel.level = lv;
        appState.citadel.upgradeReadiness = null;
        appState.upgradeReadiness = null;
        const lvInfo = CITADEL_LEVELS[lv] || CITADEL_LEVELS[1];
        message = `Đã nâng Thành Trì lên Lv.${lv} (${lvInfo.hexes} Ô)${guestSuffix}`;
        break;
      }
      case 'citadel_facility': {
        const idx = appState.facilities.findIndex((f) => (
          Number(f.q) === Number(payload.q)
          && Number(f.r) === Number(payload.r)
          && Number(f.slotIndex ?? f.slot_index) === Number(payload.slotIndex)
        ));
        if (idx >= 0) {
          const prev = appState.facilities[idx];
          if (payload.replaceExisting && (prev.facilityId || prev.buildingId) !== payload.facilityId) {
            appState.facilities[idx] = { q: payload.q, r: payload.r, slotIndex: payload.slotIndex, facilityId: payload.facilityId, level: 1 };
            appState.economy.pureTl = Math.max(0, Number(appState.economy.pureTl || 0) - 500);
            message = `Đã gỡ & xây lại công trình tại Ô ${payload.slotIndex + 1} (${payload.q}, ${payload.r})${guestSuffix}`;
          } else {
            prev.level = Math.min(10, Math.max(1, Number(prev.level || 1)) + 1);
            message = `Đã nâng công trình Ô ${payload.slotIndex + 1} lên Lv.${prev.level}${guestSuffix}`;
          }
        } else {
          appState.facilities.push({
            q: payload.q,
            r: payload.r,
            slotIndex: payload.slotIndex,
            facilityId: payload.facilityId,
            level: 1,
          });
          message = `Đã xây công trình tại Ô ${payload.slotIndex + 1} (${payload.q}, ${payload.r})${guestSuffix}`;
        }
        break;
      }
      case 'citadel_facility_demolish': {
        const idx = appState.facilities.findIndex((f) => (
          Number(f.q) === Number(payload.q)
          && Number(f.r) === Number(payload.r)
          && Number(f.slotIndex ?? f.slot_index) === Number(payload.slotIndex)
        ));
        if (idx >= 0) appState.facilities.splice(idx, 1);
        appState.economy.pureTl = Math.max(0, Number(appState.economy.pureTl || 0) - 100);
        message = `Đã gỡ công trình tại Ô ${Number(payload.slotIndex) + 1} (${payload.q}, ${payload.r}) (-100 TL)${guestSuffix}`;
        break;
      }
      case 'citadel_farm_harvest': {
        appState.foodStock = Number(appState.foodStock || 0) + 28;
        appState.waterStock = Number(appState.waterStock || 0) + 25;
        appState.warehouse ||= { items: {}, raw: {}, refined: {}, wagons: 0, boats: 0 };
        appState.warehouse.raw ||= {};
        appState.warehouse.raw.raw_01_lua_gao = (appState.warehouse.raw.raw_01_lua_gao || 0) + 18;
        appState.warehouse.raw.raw_03_gia_suc = (appState.warehouse.raw.raw_03_gia_suc || 0) + 14;
        message = `Đã thu hoạch nông trại & mạch nước: +28 Lương, +25 Nước${guestSuffix}`;
        break;
      }
      case 'outpost_found': {
        const specKey = Object.hasOwn(OUTPOST_SPECIALTIES, payload.specialty) ? payload.specialty : 'farm_estate';
        const spec = OUTPOST_SPECIALTIES[specKey];
        const oq = Math.trunc(Number(payload.q));
        const or = Math.trunc(Number(payload.r));
        const inCore = isInsideNoBaseCore(oq, or);
        const opId = `demo_op_${Date.now()}`;
        appState.outposts ||= [];
        appState.outposts.push({
          outpost_id: opId,
          name: payload.name || `${spec.shortName} #${appState.outposts.length + 1}`,
          specialty: specKey,
          center_q: oq,
          center_r: or,
          level: 1,
          status: 'active',
          hp: 600,
          max_hp: 600,
          def_power: 120,
          food_stock: 100,
          water_stock: 80,
          isInCore: inCore,
          upkeepTlPerDay: inCore ? 156 : 120,
          garrison_json: { ...(payload.units || { worker: 10 }) },
          inventory_json: {},
          hexes: computeOutpostHexes(oq, or, 1),
          facilities: [],
          autoConvoy: { enabled: false, intervalHours: 6, safetyFloorPct: 25, direction: 'to_citadel' },
        });
        appState.economy.pureTl = Math.max(0, Number(appState.economy.pureTl || 0) - OUTPOST_CONSTANTS.FOUNDING_COST_TL);
        message = `Đã lập ${spec.shortName} tại (${oq}, ${or})${guestSuffix}`;
        break;
      }
      case 'outpost_upgrade': {
        const op = (appState.outposts || []).find((o) => String(o.outpost_id) === String(payload.outpostId));
        if (op && Number(op.level || 1) < 3) {
          const nextLv = Number(op.level || 1) + 1;
          const lvMeta = OUTPOST_LEVELS[nextLv];
          op.level = nextLv;
          op.hp = lvMeta.hp;
          op.max_hp = lvMeta.hp;
          op.def_power = lvMeta.def;
          op.hexes = computeOutpostHexes(op.center_q, op.center_r, nextLv);
          appState.economy.pureTl = Math.max(0, Number(appState.economy.pureTl || 0) - lvMeta.upgradeCostTl);
          message = `Đã nâng cấp ${op.name} lên Lv.${nextLv} (${lvMeta.hexes} Ô)${guestSuffix}`;
        }
        break;
      }
      case 'outpost_build': {
        const op = (appState.outposts || []).find((o) => String(o.outpost_id) === String(payload.outpostId));
        if (op) {
          op.facilities ||= [];
          const existing = op.facilities.find((f) => (
            Number(f.q) === Number(payload.q)
            && Number(f.r) === Number(payload.r)
            && Number(f.slotIndex ?? f.slot_index) === Number(payload.slotIndex)
          ));
          if (existing) {
            if (payload.replaceExisting && (existing.buildingId || existing.facilityId) !== payload.buildingId) {
              existing.buildingId = payload.buildingId;
              existing.facilityId = payload.buildingId;
              existing.level = 1;
              appState.economy.pureTl = Math.max(0, Number(appState.economy.pureTl || 0) - 500);
              message = `Đã gỡ & xây lại công trình tại ${op.name} Ô ${Number(payload.slotIndex) + 1}${guestSuffix}`;
            } else {
              existing.level = Math.min(10, Math.max(1, Number(existing.level || 1)) + 1);
              message = `Đã nâng công trình tại ${op.name} Ô ${Number(payload.slotIndex) + 1} lên Lv.${existing.level}${guestSuffix}`;
            }
          } else {
            op.facilities.push({
              q: payload.q,
              r: payload.r,
              slotIndex: payload.slotIndex,
              buildingId: payload.buildingId,
              facilityId: payload.buildingId,
              level: 1,
            });
            message = `Đã xây công trình tại ${op.name} Ô ${Number(payload.slotIndex) + 1}${guestSuffix}`;
          }
        }
        break;
      }
      case 'outpost_facility_demolish': {
        const op = (appState.outposts || []).find((o) => String(o.outpost_id) === String(payload.outpostId));
        if (op && Array.isArray(op.facilities)) {
          const idx = op.facilities.findIndex((f) => (
            Number(f.q) === Number(payload.q)
            && Number(f.r) === Number(payload.r)
            && Number(f.slotIndex ?? f.slot_index) === Number(payload.slotIndex)
          ));
          if (idx >= 0) op.facilities.splice(idx, 1);
        }
        appState.economy.pureTl = Math.max(0, Number(appState.economy.pureTl || 0) - 100);
        message = `Đã gỡ công trình tại Tiền Đồn Ô ${Number(payload.slotIndex) + 1} (-100 TL)${guestSuffix}`;
        break;
      }
      case 'outpost_convoy': {
        const nowMs = Date.now();
        const durMs = Math.max(15_000, Math.round(Number(payload.etaMinutes || 1) * 60_000));
        const totalU = Object.values(payload.units || {}).reduce((s, n) => s + Math.max(0, Number(n || 0)), 0);
        appState.marches.push({
          march_id: `demo_convoy_${nowMs}`,
          missionType: payload.missionType || 'supply_convoy',
          status: 'marching',
          from: payload.origin || { q: appState.citadel.center_q, r: appState.citadel.center_r },
          to: payload.target,
          fromOutpostId: payload.fromOutpostId || null,
          toOutpostId: payload.toOutpostId || null,
          q: payload.origin?.q ?? appState.citadel.center_q,
          r: payload.origin?.r ?? appState.citadel.center_r,
          startedAt: new Date(nowMs).toISOString(),
          etaAt: new Date(nowMs + durMs).toISOString(),
          leadUnit: deriveLeadUnit(payload),
          totalUnits: totalU,
          isHostile: false,
        });
        message = `Đã cử đoàn ${payload.missionType === 'garrison_transfer' ? 'Điều Quân Đồn Trú' : 'Tiếp Tế Hậu Cần'}${guestSuffix}`;
        break;
      }
      case 'outpost_auto_convoy': {
        const op = (appState.outposts || []).find((o) => String(o.outpost_id) === String(payload.outpostId));
        if (op) {
          op.autoConvoy = {
            enabled: Boolean(payload.enabled),
            intervalHours: Number(payload.intervalHours || 6),
            safetyFloorPct: Math.max(25, Number(payload.safetyFloorPct || 25)),
            direction: payload.direction || 'to_citadel',
            foodQty: Number(payload.foodQty || 0),
            waterQty: Number(payload.waterQty || 0),
            workersCount: Number(payload.workersCount || 5),
          };
          message = op.autoConvoy.enabled
            ? `Đã bật Vận Lương Tự Động (${op.autoConvoy.intervalHours}g, sàn ${op.autoConvoy.safetyFloorPct}%)${guestSuffix}`
            : `Đã tắt Vận Lương Tự Động${guestSuffix}`;
        }
        break;
      }
      case 'outpost_abandon': {
        appState.outposts = (appState.outposts || []).filter((o) => String(o.outpost_id) !== String(payload.outpostId));
        if (String(appState.preferredOriginOutpostId || '') === String(payload.outpostId)) {
          appState.preferredOriginOutpostId = null;
          marchPanel?.selectOriginOutpost?.('');
        }
        message = `Đã phá dỡ Tiền Đồn & thu hồi 40% vật liệu về Thành Chính${guestSuffix}`;
        break;
      }
      case 'army_train': {
        const isPet = payload.target === 'pet';
        if (isPet) appState.petTrainLv = Math.min(10, Number(appState.petTrainLv || 0) + 1);
        else appState.armyTrainLv = Math.min(10, Number(appState.armyTrainLv || 0) + 1);
        message = isPet
          ? `Đã nâng Tốc Rút Lui Pet lên Lv.${appState.petTrainLv}/10${guestSuffix}`
          : `Đã nâng Huấn Luyện Tinh Nhuệ Quân lên Lv.${appState.armyTrainLv}/10${guestSuffix}`;
        break;
      }
      case 'army_heal': {
        appState.woundedUnits = {};
        message = `Y Quán đã chữa trị toàn bộ thương binh${guestSuffix}`;
        break;
      }
      case 'vassal_rebel': {
        appState.vassalState = { vassalLordId: null, tributePct: 0, canRebel: false, vassalsCount: 0 };
        message = `Đã khởi nghĩa thoát thân phận Chư Hầu${guestSuffix}`;
        break;
      }
      case 'march_dispatch': {
        const isRiverBoat = Boolean(payload.isRiverBoat);
        const leadUnit = deriveLeadUnit(payload);
        const nowMs = Date.now();
        const durMs = Math.max(15_000, Math.round(Number(payload.etaMinutes || 1) * 60_000));
        const totalU = Object.values(payload.units || {}).reduce((s, n) => s + Math.max(0, Number(n || 0)), 0);
        const hasScoutUnit = Number(payload.units?.scout || 0) > 0 || payload.marchType === 'scout';
        appState.marches.push({
          march_id: `demo_${nowMs}`,
          missionType: payload.marchType || 'march',
          status: 'marching',
          from: payload.origin,
          to: payload.target,
          q: payload.origin.q,
          r: payload.origin.r,
          startedAt: new Date(nowMs).toISOString(),
          etaAt: new Date(nowMs + durMs).toISOString(),
          leadUnit,
          hasScout: hasScoutUnit,
          totalUnits: totalU,
          isRiverBoat,
          isHostile: false,
        });
        message = `Đã xuất quân hướng (${payload.target.q}, ${payload.target.r})${guestSuffix}`;
        break;
      }
      case 'march_recall': {
        const m = (appState.marches || []).find((x) => String(x.march_id) === String(payload.marchId));
        if (m) {
          m.status = 'returning';
          const tmp = m.from;
          m.from = { q: m.q, r: m.r };
          m.to = tmp || { q: appState.citadel.center_q, r: appState.citadel.center_r };
          m.startedAt = new Date().toISOString();
          m.etaAt = new Date(Date.now() + 15_000).toISOString();
        }
        message = `Đã ra lệnh Thu Hồi đoàn quân về Thành Chính${guestSuffix}`;
        break;
      }
      case 'trade_dispatch': {
        const nowMs = Date.now();
        const durMs = Math.max(20_000, Math.round(Number(payload.etaMinutes || 1) * 60_000));
        const totalU = Object.values(payload.units || {}).reduce((s, n) => s + Math.max(0, Number(n || 0)), 0);
        appState.marches.push({
          march_id: `demo_trade_${nowMs}`,
          missionType: 'trade',
          status: 'marching',
          from: payload.origin || { q: appState.citadel.center_q, r: appState.citadel.center_r },
          to: payload.target,
          q: payload.origin?.q ?? appState.citadel.center_q,
          r: payload.origin?.r ?? appState.citadel.center_r,
          startedAt: new Date(nowMs).toISOString(),
          etaAt: new Date(nowMs + durMs).toISOString(),
          leadUnit: payload.wagonsCount > 0 ? 'wagon' : deriveLeadUnit(payload),
          totalUnits: totalU,
          tradeOrder: {
            cityName: payload.cityName || 'Thành Thương',
            itemName: payload.itemName || payload.refinedItemId,
            qty: payload.qty,
            expectedPureTl: payload.totalPureTl,
          },
          isHostile: false,
        });
        message = `Đã cử Đoàn Thương chở ${payload.qty} ${payload.itemName || 'đặc sản'} tới ${payload.cityName || 'Thành Thương'}${guestSuffix}`;
        break;
      }
      case 'pet_deploy': {
        const p = appState.pets.find((x) => String(x.pet_id) === String(payload.petId));
        if (p) p.status = 'deployed';
        message = `Đã ký Khế Ước Sinh Tử & điều ${p?.name || 'Linh Thú'} xuất trận${guestSuffix}`;
        break;
      }
      case 'trade_send_caravan': {
        const destBiome = BIOMES_DATA[Number(payload.biomeId ?? 1)] || BIOMES_DATA[1];
        const destQ = destBiome.id === 0 ? CAPITAL_Q : destBiome.cx;
        const destR = destBiome.id === 0 ? CAPITAL_R : destBiome.cy;
        appState.selectedHex = { q: destQ, r: destR };
        suppressNextSelectSfx = true;
        engine.flyToHex(destQ, destR, 18);
        openDrawer('march');
        message = `Đã chọn đích ${destBiome.city} (${destQ}, ${destR}) để cử đoàn thương${guestSuffix}`;
        break;
      }
      case 'army_recruit': {
        const ut = String(payload.unitType || '').trim();
        const qty = Math.max(1, Math.floor(Number(payload.qty || 10)));
        const costTl = Math.max(0, Math.floor(Number(payload.costTl || 45) * qty));
        if (appState.economy.pureTl < costTl) {
          return { ok: false, message: 'Không đủ Tri Linh để chiêu mộ.' };
        }
        appState.economy.pureTl -= costTl;
        appState.economy.nonBridgeableTl = Math.max(0, Number(appState.economy.nonBridgeableTl || 0) - costTl);
        appState.economy.weeklySpentTl += costTl;
        if (ut === 'wagon' || ut === 'boat') {
          appState.warehouse ||= { items: {}, raw: {}, refined: {}, wagons: 0, boats: 0 };
          const key = ut === 'wagon' ? 'wagons' : 'boats';
          appState.warehouse[key] = Math.min(3, Number(appState.warehouse[key] || 0) + qty);
          appState.warehouse.items[ut] = appState.warehouse[key];
        } else {
          appState.armyUnits ||= {};
          appState.armyUnits[ut] = Math.max(0, Number(appState.armyUnits[ut] || 0)) + qty;
        }
        message = `Đã chiêu mộ +${qty} ${payload.label || ut} (-${formatViNumber(costTl)} TL)${guestSuffix}`;
        break;
      }
      case 'mine_harvest': {
        const rawId = payload.rawId || 'raw_10_hoa_tien_tra_mang';
        const workers = Math.max(1, Math.floor(Number(payload.workersCount || appState.armyUnits?.worker || 20)));
        const gain = workers * 2;
        appState.warehouse ||= { items: {}, raw: {}, refined: {}, wagons: 0, boats: 0 };
        appState.warehouse.raw ||= {};
        appState.warehouse.items ||= {};
        appState.warehouse.raw[rawId] = (appState.warehouse.raw[rawId] || 0) + gain;
        appState.warehouse.items[rawId] = (appState.warehouse.items[rawId] || 0) + gain;
        appState.foodStock = Math.max(0, Number(appState.foodStock || 0) - 8);
        appState.waterStock = Math.max(0, Number(appState.waterStock || 0) - 6);
        message = `${workers} Dân Công đã khai thác +${gain} ${payload.rawName || rawId} đưa về Kho Thành${guestSuffix}`;
        break;
      }
      case 'goods_refine': {
        const refId = String(payload.refinedItemId || '');
        const rawId = String(payload.rawId || '');
        const qty = Math.max(1, Math.floor(Number(payload.qty || 10)));
        const fee = Math.max(1, Math.floor(Number(payload.feeTl || 50)));
        appState.warehouse ||= { items: {}, raw: {}, refined: {}, wagons: 0, boats: 0 };
        const ownedRaw = Math.max(0, Number(appState.warehouse.raw?.[rawId] || 0));
        if (ownedRaw < qty) {
          return { ok: false, message: `Không đủ nguyên liệu thô (cần ${qty}, kho có ${ownedRaw}).` };
        }
        appState.warehouse.raw[rawId] = ownedRaw - qty;
        appState.warehouse.items[rawId] = ownedRaw - qty;
        appState.warehouse.refined ||= {};
        appState.warehouse.refined[refId] = (appState.warehouse.refined[refId] || 0) + qty;
        appState.warehouse.items[refId] = (appState.warehouse.items[refId] || 0) + qty;
        appState.economy.pureTl = Math.max(0, appState.economy.pureTl - fee);
        message = `Đã tinh luyện +${qty} ${payload.itemName || refId} (-${formatViNumber(fee)} TL)${guestSuffix}`;
        break;
      }
      case 'trade_sell': {
        const earned = Math.max(0, Math.floor(Number(payload.totalPureTl || 0)));
        const refId = String(payload.refinedItemId || '');
        const qty = Math.max(1, Math.floor(Number(payload.qty || 1)));
        if (appState.warehouse?.refined && refId && appState.warehouse.refined[refId] != null) {
          appState.warehouse.refined[refId] = Math.max(0, Number(appState.warehouse.refined[refId]) - qty);
          if (appState.warehouse.items) appState.warehouse.items[refId] = appState.warehouse.refined[refId];
        }
        appState.economy.pureTl += earned;
        appState.economy.weeklyGrossTl += earned;
        message = `Giao thương thành công +${earned.toLocaleString('vi-VN')} Tri Linh sạch${guestSuffix}`;
        break;
      }
      case 'trade_auto_rule':
        appState.autoTradeRule = {
          minMult: Number(payload.minMult || 1.4),
          maxMult: Number(payload.maxMult || 1.8),
        };
        message = `Đã lưu biên độ Auto-Trade ${appState.autoTradeRule.minMult}×–${appState.autoTradeRule.maxMult}×${guestSuffix}`;
        break;
      case 'trade_gift': {
        const giftCost = 300;
        if (appState.economy.pureTl < giftCost) {
          return { ok: false, message: 'Không đủ 300 Tri Linh để tặng Lễ Vật Ngoại Giao.' };
        }
        const bKey = String(payload.biomeId ?? 1);
        appState.economy.pureTl -= giftCost;
        appState.economy.nonBridgeableTl = Math.max(0, Number(appState.economy.nonBridgeableTl || 0) - giftCost);
        appState.economy.weeklySpentTl += giftCost;
        appState.cityFavorability ||= {};
        const prevFav = Number(appState.cityFavorability[bKey] ?? 15);
        appState.cityFavorability[bKey] = Math.min(100, prevFav + 5);
        message = `Đã tặng Lễ Vật Ngoại Giao (+5 Thiện Cảm → ${appState.cityFavorability[bKey]} điểm)${guestSuffix}`;
        break;
      }
      case 'trade_alliance':
        if (payload.contractType === 'alliance') {
          appState.alliances[String(payload.biomeId)] = true;
          message = `Đã ký Hiệp Ước Đồng Minh với Vùng ${payload.biomeId}${guestSuffix}`;
        } else {
          const cost = Math.max(0, Math.floor(Number(payload.costTl || 0)));
          if (appState.economy.pureTl >= cost) {
            appState.economy.pureTl -= cost;
            appState.economy.nonBridgeableTl = Math.max(0, Math.floor(Number(appState.economy.nonBridgeableTl || 0)) - cost);
            appState.economy.weeklySpentTl += cost;
            message = `Đã thuê ${payload.count} lính đánh thuê (-${cost.toLocaleString('vi-VN')} TL)${guestSuffix}`;
          } else {
            return { ok: false, message: 'Không đủ Tri Linh để thuê lính đánh thuê.' };
          }
        }
        break;
      case 'labyrinth_raid': {
        const reward = Math.max(0, Math.floor(Number(payload.rewardTl || 0)));
        if (reward > 0) {
          appState.economy.pureTl += reward;
          appState.economy.weeklyGrossTl += reward;
          const nowMs = Date.now();
          appState.labyrinth.lastChestClaimedAt = nowMs;
          appState.labyrinth.chestOnCooldown = true;
          appState.labyrinth.chestCooldownRemainingMs = 7 * 86_400_000;
          appState.labyrinth.nextChestAvailableAt = new Date(nowMs + 7 * 86_400_000).toISOString();
        }
        message = reward > 0
          ? `Chinh phục Mê Cung & nhận Rương +${reward.toLocaleString('vi-VN')} TL (Vòng Tay Hồi Sinh bảo hộ)${guestSuffix}`
          : `Đã luyện tập an toàn trong Mê Cung (0% chết thật)${guestSuffix}`;
        break;
      }
      case 'labyrinth_gate':
        if (payload.mode === 'settle') {
          const rev = Math.max(0, Math.floor(Number(payload.revenueTl || 0)));
          appState.economy.pureTl += rev;
          appState.economy.weeklyGrossTl += rev;
          appState.labyrinth.pendingRevenueTl = 0;
          message = `Đã thu +${rev.toLocaleString('vi-VN')} Tri Linh từ Thị Trấn Cổng Mê Cung${guestSuffix}`;
        } else {
          appState.labyrinth.isOpen = true;
          message = `Đã mở Cổng Mê Cung phí ${payload.entranceFeeTl} TL (Vòng Tay Hồi Sinh 0% rủi ro)${guestSuffix}`;
        }
        break;
      case 'bridge_deposit': {
        const ltSpent = Math.max(0, Math.floor(Number(payload.ltAmount || 0)));
        const tlCredited = Math.max(0, Math.floor(Number(payload.tlCredited || Math.floor(ltSpent / 5))));
        appState.economy.pureTl += tlCredited;
        appState.economy.nonBridgeableTl = Math.max(0, Number(appState.economy.nonBridgeableTl || 0)) + tlCredited;
        appState.economy.depositDailyUsedTl = Math.max(0, Number(appState.economy.depositDailyUsedTl || 0)) + tlCredited;
        appState.economy.depositWeeklyUsedTl = Math.max(0, Number(appState.economy.depositWeeklyUsedTl || 0)) + tlCredited;
        message = `Đã nạp ${ltSpent.toLocaleString('vi-VN')} LT → +${tlCredited.toLocaleString('vi-VN')} Tri Linh nội bộ${guestSuffix}`;
        break;
      }
      case 'bridge_convert': {
        const tlUsed = Math.max(0, Math.floor(Number(payload.tlAmount || 0)));
        const ltOut = Math.max(0, Math.floor(Number(payload.ltOut || 0)));
        appState.economy.pureTl = Math.max(0, appState.economy.pureTl - tlUsed);
        appState.economy.nonBridgeableTl = Math.min(Number(appState.economy.nonBridgeableTl || 0), appState.economy.pureTl);
        appState.economy.claimedWeekLt += ltOut;
        message = `Đã quy đổi ${tlUsed.toLocaleString('vi-VN')} TL → +${ltOut.toLocaleString('vi-VN')} Linh Thạch${guestSuffix}`;
        break;
      }
      case 'shop_buy': {
        const price = Math.max(0, Math.floor(Number(payload.priceTl || 0)));
        if (appState.economy.pvpLootTl >= price) {
          appState.economy.pvpLootTl -= price;
        } else {
          const rem = price - appState.economy.pvpLootTl;
          appState.economy.pvpLootTl = 0;
          appState.economy.pureTl = Math.max(0, appState.economy.pureTl - rem);
          appState.economy.nonBridgeableTl = Math.max(0, Number(appState.economy.nonBridgeableTl || 0) - rem);
        }
        appState.economy.weeklySpentTl += price;
        appState.economy.weeklyShopPurchases[payload.itemId] =
          (appState.economy.weeklyShopPurchases[payload.itemId] || 0) + 1;
        message = `Đã mua vật phẩm Shop Web (-${price.toLocaleString('vi-VN')} TL)${guestSuffix}`;
        break;
      }
      default:
        break;
    }

    syncFoundingBanner();
    syncEngineFromState();
    if (actionType === 'citadel_place') {
      engine.triggerHexPulse?.(payload.q, payload.r);
      if (appState.selectedTile) {
        suppressNextSelectSfx = true;
        renderInspector(appState.selectedTile);
      }
      activateRailTab('citadel');
    } else {
      if (actionType === 'citadel_upgrade' && appState.citadel) {
        engine.triggerHexPulse?.(appState.citadel.center_q, appState.citadel.center_r);
      }
      refreshAllPanels();
      refreshOpenPopoverIfVisible();
    }
    playActionSfx(actionType);
    showToast(message, 'jade');
    return { ok: true, message };
  }

  const panelCtx = {
    state: appState,
    onAction: handlePanelAction,
    onOriginChange: (originOutpostId) => {
      appState.preferredOriginOutpostId = originOutpostId || null;
    },
    openPetPermadeathModal,
    openDispatchModal,
  };

  citadelPanel = mountCitadelPanel(document.getElementById('panelSlotCitadel'), panelCtx);
  marchPanel = mountMarchPanel(document.getElementById('panelSlotMarch'), panelCtx);
  tradePanel = mountTradeDiplomacyPanel(document.getElementById('panelSlotTrade'), panelCtx);
  mountedPanels = [
    citadelPanel,
    marchPanel,
    tradePanel,
    mountLabyrinthPanel(document.getElementById('panelSlotLabyrinth'), panelCtx),
    mountBridgeShopPanel(document.getElementById('panelSlotBridge'), panelCtx),
  ];

  function refreshAllPanels() {
    syncResourceHud();
    for (const p of mountedPanels) {
      p.update(appState);
    }
  }

  function syncEngineFromState() {
    const ownerName = getMyOwnerName();
    engine.setWorldState({
      seasonSeed: appState.seasonSeed,
      season: appState.season,
      timeOfDay: appState.timeOfDay,
      myCitadel: appState.citadel
        ? { ...appState.citadel, ownerName, ownerLabel: ownerName }
        : null,
      myFacilities: appState.facilities || [],
      citadels: appState.otherCitadels || [],
      outposts: appState.outposts || [],
      visibleOutposts: appState.visibleOutposts || [],
      watchtowers: appState.watchtowers || [],
      marches: appState.marches || [],
      resourceNodes: appState.resourceNodes || [],
      exploredCorridors: appState.exploredCorridors || [],
    });
  }

  const slotMap = {
    inspector: 'railViewInspector',
    citadel: 'panelSlotCitadel',
    march: 'panelSlotMarch',
    trade: 'panelSlotTrade',
    labyrinth: 'panelSlotLabyrinth',
    bridge: 'panelSlotBridge',
  };

  const mapToolsBarEl = document.getElementById('mapToolsBar');
  const mobileLayersToggleBtn = document.getElementById('mobileLayersToggleBtn');
  const mobileDrawerToggleBtn = document.getElementById('mobileDrawerToggleBtn');

  function closeMobileLayersPopover() {
    if (!mapToolsBarEl) return;
    mapToolsBarEl.classList.remove('is-mobile-open');
    mobileLayersToggleBtn?.setAttribute('aria-expanded', 'false');
    mobileLayersToggleBtn?.classList.remove('is-active');
  }

  mobileLayersToggleBtn?.addEventListener('click', () => {
    sfx.play('ui_click');
    const next = !mapToolsBarEl?.classList.contains('is-mobile-open');
    mapToolsBarEl?.classList.toggle('is-mobile-open', next);
    mobileLayersToggleBtn.setAttribute('aria-expanded', String(next));
    mobileLayersToggleBtn.classList.toggle('is-active', next);
  });

  function syncDrawerQuickButtons() {
    document.querySelectorAll('[data-drawer-open]').forEach((btn) => {
      const active = drawerOpen && btn.dataset.drawerOpen === activeRailKey;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    if (mobileDrawerToggleBtn) {
      mobileDrawerToggleBtn.classList.toggle('is-active', drawerOpen);
      mobileDrawerToggleBtn.setAttribute('aria-pressed', String(drawerOpen));
    }
  }

  function openDrawer(key) {
    closeMobileLayersPopover();
    drawerOpen = true;
    inspectorPanelEl?.classList.add('is-open');
    mapWorkspaceEl?.classList.add('is-drawer-open');
    activateRailTab(key || activeRailKey, { open: false });
    syncDrawerQuickButtons();
  }

  function closeDrawer() {
    drawerOpen = false;
    inspectorPanelEl?.classList.remove('is-open');
    mapWorkspaceEl?.classList.remove('is-drawer-open');
    syncDrawerQuickButtons();
  }

  mobileDrawerToggleBtn?.addEventListener('click', () => {
    sfx.play('ui_click');
    if (drawerOpen) {
      closeDrawer();
    } else {
      openDrawer(activeRailKey || 'citadel');
    }
  });

  function activateRailTab(key, { open = true } = {}) {
    activeRailKey = key || 'inspector';
    document.querySelectorAll('[data-rail-tab]').forEach((btn) => {
      const active = btn.dataset.railTab === activeRailKey;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    Object.entries(slotMap).forEach(([k, id]) => {
      const elNode = document.getElementById(id);
      if (elNode) elNode.hidden = k !== activeRailKey;
    });
    if (open) {
      drawerOpen = true;
      inspectorPanelEl?.classList.add('is-open');
      mapWorkspaceEl?.classList.add('is-drawer-open');
    }
    syncDrawerQuickButtons();
  }

  document.querySelectorAll('[data-rail-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sfx.play('ui_click');
      activateRailTab(btn.dataset.railTab);
    });
  });

  document.querySelectorAll('[data-drawer-open]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sfx.play('ui_click');
      const targetKey = btn.dataset.drawerOpen;
      if (drawerOpen && activeRailKey === targetKey) {
        closeDrawer();
      } else {
        openDrawer(targetKey);
      }
    });
  });

  document.getElementById('closeDrawerBtn')?.addEventListener('click', () => {
    sfx.play('ui_click');
    closeDrawer();
  });

  const onEscapeKey = (e) => {
    if (e.key !== 'Escape') return;
    if (dispatchModal.isOpen()) {
      sfx.play('ui_click');
      dispatchModal.close();
    } else if (stageRoadmapPopoverEl && !stageRoadmapPopoverEl.hidden) {
      sfx.play('ui_click');
      closeStageRoadmapPopover();
    } else if (mapToolsBarEl?.classList.contains('is-mobile-open')) {
      sfx.play('ui_click');
      closeMobileLayersPopover();
    } else if (entityPopoverEl && !entityPopoverEl.hidden) {
      sfx.play('ui_click');
      closeEntityPopover();
    } else if (drawerOpen) {
      sfx.play('ui_click');
      closeDrawer();
    }
  };
  document.addEventListener?.('keydown', onEscapeKey);

  // Zoom & Quick Return Home Controls
  document.getElementById('btnReturnHome')?.addEventListener('click', () => {
    sfx.play('ui_click');
    if (appState.citadel) {
      const cq = Number(appState.citadel.center_q ?? 296);
      const cr = Number(appState.citadel.center_r ?? 558);
      engine.flyToHex(cq, cr, 26);
      engine.triggerHexPulse?.(cq, cr);
    } else {
      openDrawer('citadel');
      showToast('Bạn chưa lập Thành Chính — chọn 1 ô đất phù hợp trên bản đồ để đặt thành!', 'gold');
    }
  });
  document.getElementById('zoomInBtn')?.addEventListener('click', () => {
    sfx.play('ui_click');
    engine.zoomBy(1.35);
  });
  document.getElementById('zoomOutBtn')?.addEventListener('click', () => {
    sfx.play('ui_click');
    engine.zoomBy(1 / 1.35);
  });
  document.getElementById('zoomOverviewBtn')?.addEventListener('click', () => {
    sfx.play('ui_click');
    engine.flyToHex(CAPITAL_Q, CAPITAL_R, 1.05);
  });

  let liveClockTimer = null;
  let activeOverlayMode = 'terrain';

  function updateMapLegend(mode = activeOverlayMode) {
    const legendEl = document.getElementById('mapLegend');
    if (!legendEl || typeof document === 'undefined') return;
    const isWinter = appState.season === 'winter';
    const waterLabel = isWinter ? 'Sông Băng' : 'Sông / Hồ';
    const itemsByMode = {
      terrain: [
        { swatch: 'swatch--crimson', text: 'Đất Sắc Đỏ' },
        { swatch: 'swatch--ochre', text: 'Đất Nâu Bồi' },
        { swatch: 'swatch--frost', text: 'Băng Tuyết' },
        { swatch: 'swatch--river', text: waterLabel, spanId: 'legendWaterText' },
        { swatch: 'swatch--road', text: 'Đường Mòn' },
        { swatch: 'swatch--capital', text: 'Đế Đô 169 Ô' },
      ],
      political: [
        { swatch: 'swatch--capital', text: 'Thành Của Bạn' },
        { swatch: 'swatch--cinnabar', text: 'Thành Người Khác' },
        { swatch: 'swatch--jade', text: 'Vùng Đồng Minh' },
        { swatch: 'swatch--crimson', text: 'Vùng Cấm Đế Đô' },
        { swatch: 'swatch--frost', text: 'Sương Mù' },
      ],
      logistics: [
        { swatch: 'swatch--soil-s', text: 'Đất Hạng S (1,3×)' },
        { swatch: 'swatch--soil-a', text: 'Đất Hạng A (1,15×)' },
        { swatch: 'swatch--soil-b', text: 'Đất Hạng B (1,0×)' },
        { swatch: 'swatch--soil-d', text: 'Đất Hạng D (0,6×)' },
        { swatch: 'swatch--river', text: isWinter ? 'Sông Băng' : 'Mạch Nước', spanId: 'legendWaterText' },
        { swatch: 'swatch--road', text: 'Tuyến Hậu Cần Tiền Đồn' },
      ],
      trade: [
        { swatch: 'swatch--capital', text: 'Đế Đô (Thuế 12%/3%)' },
        { swatch: 'swatch--jade', text: 'Chợ Thiện Cảm Cao' },
        { swatch: 'swatch--ochre', text: '20 Thành Thị Thương' },
        { swatch: 'swatch--road', text: 'Tuyến Giao Thương' },
      ],
    };
    const items = itemsByMode[mode] || itemsByMode.terrain;
    setChildren(
      legendEl,
      items.map((it) => {
        const sw = el('i', { className: `swatch ${it.swatch}` });
        const labelNode = it.spanId ? el('span', { id: it.spanId, text: it.text }) : document.createTextNode(it.text);
        return el('span', { className: 'legend-item' }, [sw, labelNode]);
      }),
    );
  }

  function getEffectiveWorldNowMs() {
    const serverClockMs = Number(appState.worldClock?.serverNowMs || 0);
    const clockSkewMs = serverClockMs > 0 && Number(appState._clockHydratedAtMs || 0) > 0
      ? (serverClockMs - appState._clockHydratedAtMs)
      : 0;
    return Date.now() + clockSkewMs;
  }

  function applyWorldClockUi() {
    const isLive = appState.authenticated === true;
    const effectiveNowMs = getEffectiveWorldNowMs();
    const liveClock = isLive
      ? computeLiveWorldClockClient(appState.seasonMeta?.starts_at || null, effectiveNowMs)
      : null;

    if (isLive && liveClock) {
      appState.timeOfDay = liveClock.timeOfDay;
      appState.season = liveClock.season;
      engine.setTimeOfDay(appState.timeOfDay);
      engine.setSeason(appState.season);
      engine.setFogEnabled(true);
    }

    updateMapLegend(activeOverlayMode);

    const clockBadge = document.getElementById('worldClockBadge');
    if (clockBadge) {
      if (isLive && liveClock) {
        const hh = String(liveClock.hourUtc7).padStart(2, '0');
        const mm = String(liveClock.minUtc7).padStart(2, '0');
        const phaseVi = liveClock.timeOfDay === 'night' ? 'Đêm' : 'Ngày';
        const seasonVi = SEASON_VI_LABELS[liveClock.season] || 'Xuân';
        clockBadge.textContent = `${phaseVi} ${hh}:${mm} • ${seasonVi} • N${liveClock.dayInSeason}`;
      } else {
        clockBadge.textContent = 'MÔ PHỎNG';
      }
    }
  }

  function hydrateLiveRealmState(liveRes) {
    const src = (liveRes && typeof liveRes === 'object' && liveRes.state && typeof liveRes.state === 'object')
      ? liveRes.state
      : (liveRes && typeof liveRes === 'object' ? liveRes : {});
    const seasonObj = (src.season && typeof src.season === 'object') ? src.season : null;
    appState.seasonMeta = seasonObj;
    appState.seasonSeed = Number(seasonObj?.seed) || undefined;
    appState.currentStage = Math.max(
      1,
      Math.min(4, Math.floor(Number(src.currentStage ?? src.stageTimeline?.currentStage ?? seasonObj?.current_stage ?? 1) || 1)),
    );
    appState.stageTimeline = (src.stageTimeline && typeof src.stageTimeline === 'object')
      ? src.stageTimeline
      : null;
    appState.upgradeReadiness = (src.upgradeReadiness && typeof src.upgradeReadiness === 'object')
      ? src.upgradeReadiness
      : (src.citadel?.upgradeReadiness && typeof src.citadel.upgradeReadiness === 'object' ? src.citadel.upgradeReadiness : null);
    appState.discord = src.discord || appState.discord || null;
    appState.player = src.player || null;
    appState.citadel = src.citadel || null;
    appState.otherCitadels = Array.isArray(src.otherCitadels) ? src.otherCitadels : [];
    appState.outposts = Array.isArray(src.outposts) ? src.outposts : [];
    appState.visibleOutposts = Array.isArray(src.visibleOutposts) ? src.visibleOutposts : [];
    if (
      appState.preferredOriginOutpostId
      && !appState.outposts.some((o) => String(o?.outpost_id) === String(appState.preferredOriginOutpostId) && String(o?.status || 'active') === 'active')
    ) {
      appState.preferredOriginOutpostId = null;
    }
    appState.maxOutposts = Math.max(
      1,
      Math.floor(Number(src.maxOutposts ?? getMaxOutpostsForCitadelLevel(src.citadel?.level || 1))),
    );
    appState.facilities = Array.isArray(src.facilities) ? src.facilities : [];
    appState.watchtowers = Array.isArray(src.watchtowers) ? src.watchtowers : [];
    appState.marches = Array.isArray(src.marches) ? src.marches : [];
    appState.resourceNodes = Array.isArray(src.resourceNodes) ? src.resourceNodes : [];
    appState.exploredCorridors = Array.isArray(src.exploredCorridors) ? src.exploredCorridors : [];
    appState.pets = Array.isArray(src.pets) ? src.pets : [];
    appState.hasServerInventory = Boolean(src.armyUnits && typeof src.armyUnits === 'object');
    appState.armyUnits = (src.armyUnits && typeof src.armyUnits === 'object')
      ? { ...src.armyUnits }
      : { infantry: 0, cavalry: 0, archer: 0, shield: 0, mage: 0, beast_tamer: 0, scout: 0, siege: 0, worker: 0 };
    appState.busyUnits = (src.busyUnits && typeof src.busyUnits === 'object') ? { ...src.busyUnits } : {};
    appState.availableUnits = (src.availableUnits && typeof src.availableUnits === 'object')
      ? { ...src.availableUnits }
      : { ...appState.armyUnits };
    appState.busyWagons = Math.max(0, Math.floor(Number(src.busyWagons || 0)));
    appState.busyBoats = Math.max(0, Math.floor(Number(src.busyBoats || 0)));
    appState.recruitQueue = Array.isArray(src.recruitQueue) ? src.recruitQueue : [];
    appState.refineQueue = Array.isArray(src.refineQueue) ? src.refineQueue : [];
    if (Array.isArray(src.recentEvents) && src.recentEvents.length > 0) {
      sfx.play('trade_ok');
      showToast(src.recentEvents[0], 'jade');
    }
    appState.armyTotalCount = Math.max(0, Math.floor(Number(src.armyTotalCount || 0)));
    appState.foodStock = Math.max(0, Math.floor(Number(src.foodStock ?? src.citadel?.food_stock ?? 0)));
    appState.waterStock = Math.max(0, Math.floor(Number(src.waterStock ?? src.citadel?.water_stock ?? 0)));
    appState.warehouse = (src.warehouse && typeof src.warehouse === 'object')
      ? {
          items: { ...(src.warehouse.items || {}) },
          raw: { ...(src.warehouse.raw || {}) },
          refined: { ...(src.warehouse.refined || {}) },
          rawTotal: Math.max(0, Math.floor(Number(src.warehouse.rawTotal || 0))),
          refinedTotal: Math.max(0, Math.floor(Number(src.warehouse.refinedTotal || 0))),
          wagons: Math.max(0, Math.floor(Number(src.warehouse.wagons || 0))),
          boats: Math.max(0, Math.floor(Number(src.warehouse.boats || 0))),
        }
      : { items: {}, raw: {}, refined: {}, rawTotal: 0, refinedTotal: 0, wagons: 0, boats: 0 };
    appState.harvestCooldownRemainingMs = Math.max(0, Math.floor(Number(src.harvestCooldownRemainingMs || 0)));
    appState.farmHarvestCooldownRemainingMs = Math.max(0, Math.floor(Number(src.farmHarvestCooldownRemainingMs || 0)));
    appState.alliances = (src.alliances && typeof src.alliances === 'object') ? src.alliances : {};
    appState.cityFavorability = (src.cityFavorability && typeof src.cityFavorability === 'object') ? src.cityFavorability : {};
    if (src.autoTradeRule && typeof src.autoTradeRule === 'object') {
      appState.autoTradeRule = {
        minMult: Number(src.autoTradeRule.minMult ?? 1.4),
        maxMult: Number(src.autoTradeRule.maxMult ?? 1.8),
      };
    }
    if (src.commerceLevel != null) appState.commerceLevel = Number(src.commerceLevel || 0);
    if (src.armyTrainLv != null) appState.armyTrainLv = Math.max(0, Math.min(10, Math.floor(Number(src.armyTrainLv || 0))));
    if (src.petTrainLv != null) appState.petTrainLv = Math.max(0, Math.min(10, Math.floor(Number(src.petTrainLv || 0))));
    appState.vassalState = (src.vassalState && typeof src.vassalState === 'object') ? src.vassalState : null;
    appState.battleReports = Array.isArray(src.battleReports) ? src.battleReports : [];
    appState.incomingHostileMarches = Array.isArray(src.incomingHostileMarches) ? src.incomingHostileMarches : [];
    appState.woundedUnits = (src.woundedUnits && typeof src.woundedUnits === 'object') ? { ...src.woundedUnits } : {};
    appState.worldClock = (src.worldClock && typeof src.worldClock === 'object') ? { ...src.worldClock } : null;
    appState._clockHydratedAtMs = Date.now();
    appState.labyrinth = (src.labyrinth && typeof src.labyrinth === 'object')
      ? src.labyrinth
      : { lastChestClaimedAt: null, isOpen: false, pendingRevenueTl: 0 };
    appState.newbieShieldRemainingMs = Math.max(0, Number(src.newbieShieldRemainingMs || 0));
    if (src.economy && typeof src.economy === 'object') {
      appState.economy = { ...src.economy };
    } else {
      appState.economy = {
        tierId: 'casual',
        pureTl: 0,
        nonBridgeableTl: 0,
        bridgeablePureTl: 0,
        pvpLootTl: 0,
        claimedWeekLt: 0,
        weeklyGrossTl: 0,
        weeklySpentTl: 0,
        activitySealPassed: false,
        depositDailyUsedTl: 0,
        depositDailyCapTl: 2000,
        depositWeeklyUsedTl: 0,
        depositWeeklyCapTl: 10000,
        starterGrantClaimed: false,
        weeklyShopPurchases: {},
      };
    }

    if (src.worldClock && typeof src.worldClock === 'object') {
      appState.timeOfDay = src.worldClock.timeOfDay === 'night' ? 'night' : 'day';
      if (['spring', 'summer', 'autumn', 'winter'].includes(src.worldClock.season)) {
        appState.season = src.worldClock.season;
      }
    }
    if (Object.keys(src).length > 0 && appState.authenticated) {
      initialLiveHydrated = true;
      restSyncHealthy = true;
      consecutiveFetchErrors = 0;
      if (liveBootRetryTimer !== null) {
        clearTimeout(liveBootRetryTimer);
        liveBootRetryTimer = null;
      }
      syncConnectionPill();
    }
    applyWorldClockUi();
    syncStageBadge();
    syncFoundingBanner();
    syncResourceHud();
  }

  const overlayLabels = { terrain: 'Địa Hình', political: 'Chính Trị', logistics: 'Hậu Cần', trade: 'Thương Mại' };
  document.querySelectorAll('[data-overlay]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sfx.play('ui_click');
      const mode = btn.dataset.overlay;
      activeOverlayMode = mode || 'terrain';
      document.querySelectorAll('[data-overlay]').forEach((b) => b.classList.toggle('is-active', b === btn));
      const miniLbl = document.getElementById('minimapOverlayLabel');
      if (miniLbl) miniLbl.textContent = overlayLabels[mode] || 'Địa Hình';
      engine.setOverlay(activeOverlayMode);
      updateMapLegend(activeOverlayMode);
      closeMobileLayersPopover();
    });
  });

  const HEX_GRID_ORDER = ['raised', 'subtle', 'off'];
  const hexGridLabels = { raised: 'NỔI', subtle: 'MẢNH', off: 'TẮT' };
  let hexGridMode = 'raised';
  const cycleHexGridBtn = document.getElementById('cycleHexGridBtn');
  cycleHexGridBtn?.addEventListener('click', () => {
    sfx.play('ui_click');
    const nextIdx = (HEX_GRID_ORDER.indexOf(hexGridMode) + 1) % HEX_GRID_ORDER.length;
    hexGridMode = HEX_GRID_ORDER[nextIdx];
    const badge = document.getElementById('hexGridBadge');
    if (badge) badge.textContent = hexGridLabels[hexGridMode] || 'NỔI';
    engine.setHexGridStyle(hexGridMode);
  });

  const radarBtn = document.getElementById('toggleRadarBtn');
  radarBtn?.addEventListener('click', () => {
    sfx.play('ui_click');
    const next = radarBtn.getAttribute('aria-pressed') !== 'true';
    radarBtn.setAttribute('aria-pressed', String(next));
    radarBtn.classList.toggle('is-active', next);
    const rb = document.getElementById('radarBadge');
    if (rb) rb.textContent = next ? 'BẬT' : 'TẮT';
    engine.setRadarOverlay(next);
  });

  const noBaseBtn = document.getElementById('toggleNoBaseBtn');
  noBaseBtn?.addEventListener('click', () => {
    sfx.play('ui_click');
    const next = noBaseBtn.getAttribute('aria-pressed') !== 'true';
    noBaseBtn.setAttribute('aria-pressed', String(next));
    noBaseBtn.classList.toggle('is-active', next);
    const nb = document.getElementById('noBaseBadge');
    if (nb) nb.textContent = next ? 'HIỆN' : 'ẨN';
    engine.setNoBaseBoundaryVisible(next);
  });

  // Boot initial map & inspector (quiet initial boot)
  syncEngineFromState();
  updateMapLegend(activeOverlayMode);
  renderInspector(appState.selectedTile);
  engine.start();

  // Discord Session & Live WS Boot
  const loginBtn = document.getElementById('authLoginBtn');
  const logoutBtn = document.getElementById('authLogoutBtn');
  const authPill = document.getElementById('authUserPill');
  const authLabel = document.getElementById('authUserLabel');
  if (loginBtn) loginBtn.href = buildDiscordLoginUrl();

  let wsCtrl = null;
  let wsStatus = 'offline';
  let restSyncHealthy = false;
  let consecutiveFetchErrors = 0;

  function syncConnectionPill() {
    if (!appState.authenticated) {
      if (wsPill) wsPill.dataset.wsState = 'offline';
      if (wsText) wsText.textContent = 'Khách';
      return;
    }
    if (consecutiveFetchErrors >= 2) {
      if (wsPill) wsPill.dataset.wsState = 'reconnecting';
      if (wsText) wsText.textContent = 'Thử lại';
      return;
    }
    if (wsStatus === 'open' || restSyncHealthy) {
      if (wsPill) wsPill.dataset.wsState = 'open';
      if (wsText) wsText.textContent = 'Trực tuyến';
      return;
    }
    if (wsStatus === 'connecting') {
      if (wsPill) wsPill.dataset.wsState = 'connecting';
      if (wsText) wsText.textContent = 'Đang nối';
      return;
    }
    if (wsPill) wsPill.dataset.wsState = 'reconnecting';
    if (wsText) wsText.textContent = 'Thử lại';
  }

  const shellApi = {
    engine,
    renderInspector,
    ws: null,
    appState,
    activateRailTab,
    openPetPermadeathModal,
    openDispatchModal,
  };

  let liveTickTimer = null;
  let lastAutoSettlePullMs = 0;
  let autoSettleInFlight = false;
  let lastStageBoundaryRefreshKey = null;

  function tickLiveCountdowns() {
    const nowMs = getEffectiveWorldNowMs();
    document.querySelectorAll?.('[data-countdown-until]')?.forEach?.((node) => {
      const until = node.dataset?.countdownUntil;
      if (!until) return;
      const remMs = Math.max(0, Date.parse(until) - nowMs);
      const sec = Math.ceil(remMs / 1000);
      if (sec <= 0) node.textContent = 'Hoàn tất...';
      else if (sec < 60) node.textContent = `${sec}s`;
      else if (sec < 3600) node.textContent = `${Math.floor(sec / 60)}p ${String(sec % 60).padStart(2, '0')}s`;
      else node.textContent = `${Math.floor(sec / 3600)}g ${String(Math.floor((sec % 3600) / 60)).padStart(2, '0')}p`;
    });
    document.querySelectorAll?.('[data-progress-start][data-progress-end]')?.forEach?.((bar) => {
      const s = Date.parse(bar.dataset?.progressStart || '');
      const e = Date.parse(bar.dataset?.progressEnd || '');
      if (Number.isFinite(s) && Number.isFinite(e) && e > s && bar.style) {
        const pct = Math.max(0, Math.min(100, Math.round(((nowMs - s) / (e - s)) * 100)));
        bar.style.width = `${pct}%`;
      }
    });
    document.querySelectorAll?.('[data-march-supply-id]')?.forEach?.((node) => {
      const mid = node.dataset?.marchSupplyId;
      const m = (appState.marches || []).find((x) => String(x?.march_id || '') === String(mid || ''));
      if (!m) return;
      const liveSup = computeLiveMarchSupplyStatus(m, nowMs, { season: appState.season || 'spring' });
      node.textContent = formatMarchSupplySummaryText(liveSup);
    });

    document.querySelectorAll?.('[data-stage-countdown-until]')?.forEach?.((node) => {
      const until = node.dataset?.stageCountdownUntil;
      if (!until) return;
      const remSec = Math.max(0, Math.ceil((Date.parse(until) - nowMs) / 1000));
      const isChecklist = node.classList?.contains?.('upgrade-stage-countdown');
      if (remSec <= 0) {
        node.textContent = isChecklist ? ' • Đã Mở' : 'Đã Mở';
      } else {
        node.textContent = isChecklist
          ? ` • Còn ${formatStageCountdownCompact(remSec)}`
          : `Còn ${formatStageCountdownCompact(remSec)}`;
      }
    });
    syncStageBadge(nowMs, { rebuildPopoverIfChanged: false });

    if (!appState.authenticated || autoSettleInFlight || nowMs - lastAutoSettlePullMs < 3500) return;
    const stageTimeline = getResolvedStageTimeline(nowMs);
    const nextStageUnlockMs = (
      appState.currentStage < 4
      && stageTimeline?.nextStageUnlockAt
    )
      ? Date.parse(stageTimeline.nextStageUnlockAt)
      : NaN;
    const stageBoundaryKey = Number.isFinite(nextStageUnlockMs)
      ? `${appState.currentStage}:${stageTimeline.nextStageUnlockAt}`
      : null;
    const stageBoundaryCrossed = Boolean(
      stageBoundaryKey
      && nowMs >= nextStageUnlockMs
      && lastStageBoundaryRefreshKey !== stageBoundaryKey,
    );
    const anyDue = stageBoundaryCrossed
      || (appState.marches || []).some((m) => m?.etaAt && Date.parse(m.etaAt) <= nowMs)
      || (appState.recruitQueue || []).some((j) => j?.readyAt && Date.parse(j.readyAt) <= nowMs)
      || (appState.refineQueue || []).some((j) => j?.readyAt && Date.parse(j.readyAt) <= nowMs);
    if (anyDue) {
      if (stageBoundaryCrossed) {
        lastStageBoundaryRefreshKey = stageBoundaryKey;
      }
      autoSettleInFlight = true;
      lastAutoSettlePullMs = nowMs;
      apiGet('/api/realm/state', { fetchImpl: activeFetchImpl })
        .then((fresh) => {
          if (fresh && typeof fresh === 'object') {
            hydrateLiveRealmState(fresh);
            syncEngineFromState();
            refreshAllPanels();
            refreshOpenPopoverIfVisible();
          }
        })
        .catch(() => {
          consecutiveFetchErrors += 1;
          syncConnectionPill();
        })
        .finally(() => {
          autoSettleInFlight = false;
        });
    }
  }

  if (typeof setInterval === 'function' && !opts.skipAutoNetwork) {
    liveTickTimer = setInterval(tickLiveCountdowns, 1000);
    if (typeof liveTickTimer?.unref === 'function') liveTickTimer.unref();
  }

  if (typeof window !== 'undefined') {
    window.__SUMI_REALM_APP_MOUNTED__ = true;
    window.__SUMI_REALM_SHELL__ = shellApi;
  }

  async function fetchLiveStateWithRetry(maxAttempts = 3) {
    let lastErr = null;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      if (attempt > 0) {
        await new Promise((resolve) => {
          const t = setTimeout(resolve, attempt === 1 ? 800 : 2000);
          if (typeof t?.unref === 'function') t.unref();
        });
      }
      try {
        const res = await apiGet('/api/realm/state', { fetchImpl: activeFetchImpl });
        if (res && typeof res === 'object') return res;
      } catch (err) {
        lastErr = err;
        if (Number(err?.status) === 401 || Number(err?.status) === 403) break;
      }
    }
    throw lastErr || new Error('REALM_STATE_UNAVAILABLE');
  }

  async function bootSession() {
    if (opts.skipAutoNetwork) return;
    const session = await fetchRealmSession({ fetchImpl: activeFetchImpl });
    if (session.authenticated && session.user) {
      appState.authenticated = true;
      appState.mode = 'live';
      appState.discord = session.user;
      authPill?.classList.add('is-authed');
      if (authLabel) authLabel.textContent = session.user.global_name || session.user.username || session.user.id;
      if (loginBtn) loginBtn.hidden = true;
      if (logoutBtn) logoutBtn.hidden = false;

      let hydratedOk = false;
      try {
        const liveRes = await fetchLiveStateWithRetry(3);
        hydrateLiveRealmState(liveRes);
        hydratedOk = true;
      } catch {
        consecutiveFetchErrors += 1;
        syncConnectionPill();
        showToast('Tạm mất kết nối máy chủ — đang tự động kết nối lại dữ liệu Thành Chính...', 'gold');
        if (liveBootRetryTimer !== null) clearTimeout(liveBootRetryTimer);
        liveBootRetryTimer = setTimeout(() => {
          liveBootRetryTimer = null;
          if (!appState.authenticated || initialLiveHydrated) return;
          apiGet('/api/realm/state', { fetchImpl: activeFetchImpl })
            .then((fresh) => {
              if (fresh && typeof fresh === 'object') {
                hydrateLiveRealmState(fresh);
                syncEngineFromState();
                if (appState.citadel) {
                  suppressNextSelectSfx = true;
                  engine.flyToHex(appState.citadel.center_q, appState.citadel.center_r, 26);
                }
                refreshAllPanels();
                refreshOpenPopoverIfVisible();
                showToast('Đã đồng bộ lại dữ liệu Thành Chính thành công!', 'jade');
              }
            })
            .catch(() => {
              consecutiveFetchErrors += 1;
              syncConnectionPill();
            });
        }, 6_000);
        if (typeof liveBootRetryTimer?.unref === 'function') liveBootRetryTimer.unref();
      }
      if (hydratedOk) {
        syncEngineFromState();
        if (appState.citadel) {
          suppressNextSelectSfx = true;
          engine.flyToHex(appState.citadel.center_q, appState.citadel.center_r, 26);
        } else if (appState.selectedTile) {
          suppressNextSelectSfx = true;
          renderInspector(appState.selectedTile);
        }
        refreshAllPanels();
        refreshOpenPopoverIfVisible();
      }
      if (liveClockTimer !== null) clearInterval(liveClockTimer);
      if (typeof setInterval === 'function') {
        liveClockTimer = setInterval(() => {
          if (appState.authenticated) {
            applyWorldClockUi();
            refreshAllPanels();
          }
        }, 60_000);
        if (typeof liveClockTimer?.unref === 'function') liveClockTimer.unref();
      }

      try {
        wsCtrl = connectRealmHubWs(
          'active',
          (evt) => {
            if (evt?.type === 'world_state' && evt.payload) {
              engine.setWorldState(evt.payload);
            }
          },
          {
            userId: session.user.id,
            onStatusChange: (status) => {
              wsStatus = status;
              syncConnectionPill();
            },
          },
        );
        shellApi.ws = wsCtrl;
      } catch {
        wsStatus = 'closed';
        syncConnectionPill();
      }
    } else {
      initialLiveHydrated = false;
      appState.authenticated = false;
      appState.mode = 'guest_preview';
      wsStatus = 'offline';
      restSyncHealthy = false;
      consecutiveFetchErrors = 0;
      if (liveBootRetryTimer !== null) {
        clearTimeout(liveBootRetryTimer);
        liveBootRetryTimer = null;
      }
      if (liveClockTimer !== null) {
        clearInterval(liveClockTimer);
        liveClockTimer = null;
      }
      shellApi.ws = null;
      authPill?.classList.remove('is-authed');
      if (authLabel) {
        authLabel.textContent = session.configured === false ? 'OAuth Đang Bảo Trì' : 'Chưa Đăng Nhập • Xem Thử';
      }
      if (loginBtn) loginBtn.hidden = session.configured === false;
      if (logoutBtn) logoutBtn.hidden = true;
      syncConnectionPill();
      applyWorldClockUi();
      syncFoundingBanner();
      if (session.configured !== false) {
        showToast('Đang ở chế độ Xem Thử (chưa đăng nhập) — bấm « Đăng Nhập Discord » góc phải để vào Thành Chính thật!', 'gold');
      }
    }
    syncStageBadge();
    syncResourceHud();
  }

  function resetAppStateToDemo() {
    const preservedHex = appState.selectedHex ? { ...appState.selectedHex } : null;
    const preservedFog = appState.selectedTile?.fog;
    const fresh = createInitialDemoState();
    for (const k of Object.keys(appState)) {
      delete appState[k];
    }
    Object.assign(appState, fresh);
    if (preservedHex) {
      const syncedTile = getTileData(preservedHex.q, preservedHex.r, appState.seasonSeed);
      appState.selectedHex = preservedHex;
      appState.selectedTile = {
        ...syncedTile,
        biome: BIOMES_DATA[syncedTile.biomeId],
        fog: preservedFog ?? 2,
        inNoBaseCore: isInsideNoBaseCore(preservedHex.q, preservedHex.r),
      };
    }
  }

  logoutBtn?.addEventListener('click', async () => {
    try {
      await logoutRealmSession({ fetchImpl: activeFetchImpl });
    } catch {
      // Ignore network errors on logout
    }
    if (wsCtrl) {
      wsCtrl.close();
      wsCtrl = null;
    }
    shellApi.ws = null;
    resetAppStateToDemo();
    await bootSession();
    syncEngineFromState();
    renderInspector(appState.selectedTile);
    refreshAllPanels();
  });

  await bootSession();

  let sandboxCtrl = null;
  if (sandboxEnabled) {
    sandboxCtrl = mountSandboxHarness({
      agentId: sandboxAgentId,
      appState,
      fetchImpl: activeFetchImpl,
      showToast,
      refreshLiveState: async () => {
        try {
          const fresh = await apiGet('/api/realm/state', { fetchImpl: activeFetchImpl });
          if (fresh && typeof fresh === 'object') {
            hydrateLiveRealmState(fresh);
            syncEngineFromState();
            if (appState.selectedTile) renderInspector(appState.selectedTile);
            refreshAllPanels();
            refreshOpenPopoverIfVisible();
            syncStageBadge();
          }
        } catch {
          consecutiveFetchErrors += 1;
          syncConnectionPill();
        }
      },
    });
  }

  return {
    engine,
    appState,
    renderInspector,
    activateRailTab,
    openPetPermadeathModal,
    openDispatchModal,
    tickLiveCountdowns,
    destroy() {
      sandboxCtrl?.destroy?.();
      if (toastTimer !== null) {
        clearTimeout(toastTimer);
        toastTimer = null;
      }
      if (liveBootRetryTimer !== null) {
        clearTimeout(liveBootRetryTimer);
        liveBootRetryTimer = null;
      }
      if (liveClockTimer !== null) {
        clearInterval(liveClockTimer);
        liveClockTimer = null;
      }
      if (liveTickTimer !== null) {
        clearInterval(liveTickTimer);
        liveTickTimer = null;
      }
      dispatchModal.destroy();
      document.removeEventListener?.('pointerdown', onFirstUnlock);
      document.removeEventListener?.('keydown', onFirstUnlock);
      document.removeEventListener?.('keydown', onEscapeKey);
      document.removeEventListener?.('click', onOutsideStagePopoverClick);
      stageBadgeEl?.removeEventListener?.('click', onStageBadgeClick);
      mapStageEl?.removeEventListener?.('contextmenu', onStageContextMenuGuard);
      sfx.destroy();
      if (wsCtrl) {
        wsCtrl.close();
        wsCtrl = null;
      }
      for (const p of mountedPanels) p.destroy();
      permadeathModal.destroy();
      engine.destroy();
    },
  };
}

if (typeof window !== 'undefined' && typeof document !== 'undefined' && document.getElementById('hexCanvas')) {
  bootRealmApp();
}
