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
  RAW_ID_TO_CODEX_ID,
  RAW_RESOURCE_NAMES,
  computeCitadelHexes,
  createHexMapEngine,
  getTileData,
  hexDistance,
  isImperialCapitalHex,
  isInsideNoBaseCore,
} from './mapEngine.js?v=285';
import {
  el,
  formatDurationMs,
  formatViNumber,
  makeMetricTile,
  makeNoticeBanner,
  makeSpriteThumb,
  setChildren,
} from './panels/panelDom.js';
import { createSfxEngine } from './sfxEngine.js?v=285';
import {
  apiGet,
  apiPost,
  buildDiscordLoginUrl,
  fetchRealmSession,
  logoutRealmSession,
} from './authClient.js';
import { connectRealmHubWs } from './wsClient.js';
import { mountPetPermadeathModal } from './panels/petPermadeathModal.js';
import { mountDispatchModal } from './panels/dispatchModal.js?v=285';
import { formatBasePlacementVerdict, mountCitadelPanel } from './panels/citadelPanel.js?v=285';
import { mountMarchPanel } from './panels/marchPanel.js?v=285';
import { mountTradeDiplomacyPanel } from './panels/tradeDiplomacyPanel.js?v=285';
import { mountLabyrinthPanel } from './panels/labyrinthPanel.js?v=285';
import { mountBridgeShopPanel } from './panels/bridgeShopPanel.js';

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
    facilities: [
      { q: initCoord.q, r: initCoord.r, slotIndex: 0, facilityId: 'tuong_thanh', level: 2 },
      { q: initCoord.q, r: initCoord.r, slotIndex: 1, facilityId: 'gieng_nuoc', level: 2 },
      { q: initCoord.q, r: initCoord.r, slotIndex: 2, facilityId: 'an_ninh', level: 1 },
    ],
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
        leadUnit: 'cavalry',
        isHostile: false,
      },
      {
        march_id: 'demo_march_wagon',
        from: { q: 296, r: 558 },
        to: { q: 318, r: 552 },
        q: 309,
        r: 555,
        leadUnit: 'wagon',
        isHostile: false,
      },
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
    cityFavorability: { 1: 35, 16: 22, 8: 18, 0: 12 },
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
        wagon: 2,
        boat: 1,
      },
      raw: { raw_01_lua_gao: 30, raw_10_hoa_tien_tra_mang: 25 },
      refined: { ref_01_luong_kho: 40, ref_13_tra_tinh_tam: 25 },
      rawTotal: 55,
      refinedTotal: 65,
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
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return `${h}g ${String(m).padStart(2, '0')}p`;
}

/**
 * Boots the unified Vạn Giới Chinh Đồ Web Portal application.
 */
export async function bootRealmApp(opts = {}) {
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
  let tradePanel = null;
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
    if (actionType === 'citadel_upgrade') return sfx.play('citadel_upgrade');
    if (actionType === 'citadel_facility') return sfx.play('facility_build');
    if (actionType === 'march_dispatch' || actionType === 'pet_deploy') return sfx.play('march_dispatch');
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

  function syncFoundingBanner() {
    if (!foundingBannerEl) return;
    foundingBannerEl.hidden = !(appState.authenticated && !appState.citadel);
  }

  function closeEntityPopover() {
    if (entityPopoverEl) entityPopoverEl.hidden = true;
  }
  document.getElementById('closeEntityPopoverBtn')?.addEventListener('click', () => {
    sfx.play('ui_click');
    closeEntityPopover();
  });

  let toastTimer = null;
  function showToast(msg, tone = 'jade') {
    if (!toastEl) return;
    toastEl.textContent = String(msg || '');
    toastEl.dataset.tone = tone;
    toastEl.hidden = false;
    if (toastTimer !== null) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
      toastTimer = null;
    }, 4200);
  }

  function syncStageBadge() {
    if (!stageBadgeEl) return;
    const modeTag = appState.authenticated ? 'ĐỒNG BỘ LIVE' : 'MÔ PHỎNG';
    stageBadgeEl.textContent = `VER 2.8 • STAGE ${appState.currentStage}/4 • ${modeTag}`;
  }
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
    setTxt('inspDistance', `${dist} ô`);
    setTxt('etaCav', formatEta(dist * 2.0));
    setTxt('etaPet', formatEta(dist * 2.05));
    setTxt('etaScout', formatEta(dist * 2.5));
    setTxt('etaInf', formatEta(dist * 3.0));
    setTxt('etaOther', formatEta(dist * 5.0));

    renderEntityInteractions(tileInfo, biome, dist);
    refreshAllPanels();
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
    screenX = null,
    screenY = null,
    makeActions,
  }) {
    if (entityPopoverEl) {
      if (entityPopoverThumb) {
        setChildren(entityPopoverThumb, codexId ? makeSpriteThumb(codexId, title, { size: 34 }) : null);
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
      if (entityPopoverActions) {
        setChildren(entityPopoverActions, ...(makeActions ? makeActions(true) : []));
      }
      if (Number.isFinite(screenX) && Number.isFinite(screenY) && entityPopoverEl.style) {
        const stageRect = mapStageEl?.getBoundingClientRect?.() || { width: 1092, height: 800 };
        const stageW = Math.max(320, stageRect.width || 1092);
        const stageH = Math.max(260, stageRect.height || 800);
        const popW = Math.min(312, stageW - 24);
        const popH = 210;
        const left = Math.max(12, Math.min(stageW - popW - 12, Math.round(screenX + 14)));
        const top = Math.max(58, Math.min(stageH - popH - 18, Math.round(screenY - 24)));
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
      entityPopoverEl.hidden = false;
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
    if (mins <= 0) return '0p';
    if (mins < 60) return `${mins}p`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `${h}g ${String(m).padStart(2, '0')}p` : `${h}g`;
  }

  function computeHexEtaSummary(dist, tileInfo) {
    const d = Math.max(0, Number(dist) || 0);
    const roadMult = tileInfo?.road ? 0.65 : 1.0;
    const infMin = d * 3.0 * roadMult;
    const cavMin = d * 2.0 * roadMult;
    const workerMin = d * 5.0 * roadMult;
    return {
      infMin,
      cavMin,
      workerMin,
      infLabel: formatShortEta(infMin),
      cavLabel: formatShortEta(cavMin),
      workerLabel: formatShortEta(workerMin),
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
    const regCity = resolveClickedRegionalCity(tileInfo);
    const marchCell = tileInfo?.marchCell || null;
    const isContextClick = tileInfo?.trigger === 'contextmenu';
    const isMineClick = Boolean(tileInfo?.hasMine && (tileInfo?.fog ?? 2) === 2 && !citCell && !regCity);
    const eta = computeHexEtaSummary(dist, tileInfo);
    const sx = Number.isFinite(tileInfo?.screenX) ? tileInfo.screenX : null;
    const sy = Number.isFinite(tileInfo?.screenY) ? tileInfo.screenY : null;
    const wasSuppressed = suppressNextSelectSfx;
    suppressNextSelectSfx = false;

    if (!wasSuppressed) {
      if (citCell || regCity || marchCell || isMineClick || isContextClick) sfx.play('entity_open');
      else sfx.play('hex_select');
    }

    const openTabFromPopover = (tabKey) => {
      sfx.play('ui_click');
      closeEntityPopover();
      openDrawer(tabKey);
    };

    if (citCell?.isMine) {
      const lv = Math.max(1, Math.min(8, Math.floor(Number(citCell.level || 1))));
      const lvMeta = CITADEL_LEVELS[lv] || CITADEL_LEVELS[1];
      const ownerName = citCell.ownerName || getMyOwnerName();
      const shieldMs = Math.max(0, Number(appState.newbieShieldRemainingMs || 0));
      const facCount = Array.isArray(appState.facilities) ? appState.facilities.length : 0;
      const citCodex = lv >= 6 ? 'vg_bld_thanh_lv8' : lv >= 3 ? 'vg_bld_thanh_lv4' : 'vg_bld_thanh_lv1';
      applyEntityView({
        eyebrow: `THÀNH CỦA BẠN • (${citCell.centerQ}, ${citCell.centerR})`,
        title: `${citCell.name || 'Thành Chính'}`,
        badgeText: `Lv.${lv} • ${lvMeta.hexes}/19 Ô`,
        badgeTone: 'jade',
        codexId: citCodex,
        screenX: sx,
        screenY: sy,
        sub: `Chủ: ${ownerName} • ${shieldMs > 0 ? `Khiên ${formatDurationMs(shieldMs)}` : 'Hết Khiên'}`,
        stats: [
          ['Phòng Thủ', `${formatViNumber(citCell.defPower ?? lvMeta.def)} DEF`, 'gold'],
          ['Công Trình', `${facCount} Hạng Mục`, 'azure'],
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
          el('button', {
            type: 'button',
            className: mini ? 'entity-mini-btn' : 'panel-btn panel-btn--ghost',
            dataset: { action: 'popover-open-inspector' },
            text: 'Soi Ô',
            onClick: () => openTabFromPopover('inspector'),
          }),
        ],
      });
      return;
    }

    if (citCell && !citCell.isMine) {
      const lv = Math.max(1, Math.min(8, Math.floor(Number(citCell.level || 1))));
      const lvMeta = CITADEL_LEVELS[lv] || CITADEL_LEVELS[1];
      const shieldMs = citCell.shieldUntil ? Math.max(0, Date.parse(citCell.shieldUntil) - Date.now()) : 0;
      const ownerName = citCell.ownerName || 'Lãnh Chúa';
      const citCodex = lv >= 6 ? 'vg_bld_thanh_lv8' : lv >= 3 ? 'vg_bld_thanh_lv4' : 'vg_bld_thanh_lv1';
      applyEntityView({
        eyebrow: `THÀNH LÁNG GIỀNG • (${citCell.centerQ}, ${citCell.centerR})`,
        title: `Thành của ${ownerName}`,
        badgeText: `Lv.${lv}`,
        badgeTone: 'cinnabar',
        codexId: citCodex,
        screenX: sx,
        screenY: sy,
        sub: `${citCell.name || 'Thành Chính'} • Cách ${dist} ô • EST Bộ ${eta.infLabel} | Kỵ ${eta.cavLabel}`,
        stats: [
          ['Phòng Thủ', `${formatViNumber(citCell.defPower ?? lvMeta.def)} DEF`],
          ['Bảo Hộ', shieldMs > 0 ? `Khiên ${formatDurationMs(shieldMs)}` : 'Có Thể Đánh', shieldMs > 0 ? 'jade' : 'danger'],
        ],
        makeActions: (mini) => [
          el('button', {
            type: 'button',
            className: mini ? 'entity-mini-btn entity-mini-btn--gold' : 'panel-btn panel-btn--gold',
            dataset: { action: 'popover-attack-march' },
            text: mini ? 'Công Thành' : 'Xuất Quân Tới Đây',
            onClick: () => openDispatchModal({
              missionType: 'attack',
              target: { q: citCell.centerQ, r: citCell.centerR, biomeId: tileInfo.biomeId, title: `Thành của ${ownerName}` },
            }),
          }),
          el('button', {
            type: 'button',
            className: mini ? 'entity-mini-btn' : 'panel-btn panel-btn--ghost',
            text: 'Trinh Sát',
            onClick: () => openDispatchModal({
              missionType: 'scout',
              target: { q: citCell.centerQ, r: citCell.centerR, biomeId: tileInfo.biomeId, title: `Trinh sát ${ownerName}` },
            }),
          }),
          el('button', {
            type: 'button',
            className: mini ? 'entity-mini-btn' : 'panel-btn panel-btn--ghost',
            text: 'Soi Ô',
            onClick: () => openTabFromPopover('inspector'),
          }),
        ],
      });
      return;
    }

    if (regCity) {
      const topDemands = Array.isArray(regCity.demands) ? regCity.demands.slice(0, 3).join(', ') : '';
      applyEntityView({
        eyebrow: regCity.isCapital ? 'ĐẾ ĐÔ TRUNG TÂM • 15×15' : `THÀNH THƯƠNG • ${regCity.regionName}`,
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
          el('button', {
            type: 'button',
            className: mini ? 'entity-mini-btn' : 'panel-btn panel-btn--ghost',
            text: 'Soi Ô',
            onClick: () => openTabFromPopover('inspector'),
          }),
        ],
      });
      return;
    }

    if (appState.authenticated && !appState.citadel) {
      const verdict = formatBasePlacementVerdict({
        q: tileInfo.q,
        r: tileInfo.r,
        level: 1,
        existingCitadels: appState.otherCitadels || [],
        seasonSeed: appState.seasonSeed,
        enforceLv8Reserve: true,
      });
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
          ['Nước', tileInfo.water || biome.water, 'azure'],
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
          el('button', {
            type: 'button',
            className: mini ? 'entity-mini-btn' : 'panel-btn panel-btn--ghost',
            text: 'Soi Ô',
            onClick: () => openTabFromPopover('inspector'),
          }),
        ],
      });
      return;
    }

    if (marchCell) {
      const fromTxt = marchCell.from ? `(${marchCell.from.q}, ${marchCell.from.r})` : '?';
      const toTxt = marchCell.to ? `(${marchCell.to.q}, ${marchCell.to.r})` : '?';
      const isRet = marchCell.status === 'returning';
      const remMs = marchCell.etaAt ? Math.max(0, Date.parse(marchCell.etaAt) - Date.now()) : 0;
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
        stats: [
          ['Vị Trí', `(${tileInfo.q}, ${tileInfo.r})`],
          ['Còn Lại', remMs > 0 ? formatDurationMs(remMs) : 'Đang nhập...'],
        ],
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
          el('button', {
            type: 'button',
            className: mini ? 'entity-mini-btn' : 'panel-btn panel-btn--ghost',
            text: 'Soi Ô',
            onClick: () => openTabFromPopover('inspector'),
          }),
        ].filter(Boolean),
      });
      return;
    }

    if (isMineClick) {
      const rawId = biome.rawIds?.[0] || 'raw_16_khoang_tho_linh_thach';
      const rawName = RAW_RESOURCE_NAMES[rawId] || rawId;
      const rawCodexId = RAW_ID_TO_CODEX_ID[rawId] || biome.codexId;
      const ownedWorkers = Math.max(0, Math.floor(Number(appState.armyUnits?.worker || 0)));
      const freeWorkers = appState.authenticated && appState.availableUnits?.worker != null
        ? Math.max(0, Math.floor(Number(appState.availableUnits.worker)))
        : ownedWorkers;
      const ownedRawQty = Math.max(0, Math.floor(Number(appState.warehouse?.raw?.[rawId] ?? appState.warehouse?.items?.[rawId] ?? 0)));
      const canHarvestHere = Boolean(appState.citadel) && dist <= 24 && freeWorkers > 0;
      const harvestBtnLabel = !appState.citadel
        ? 'Đặt Thành Trước'
        : dist > 24
          ? `Quá Xa (${dist} > 24 Ô)`
          : freeWorkers <= 0
            ? 'Hết Dân Công Rảnh'
            : `Cử Dân Công (${freeWorkers})`;

      applyEntityView({
        eyebrow: `${tileInfo.isRareMine ? 'MỎ HIẾM CỔ ĐẠI' : 'MỎ TÀI NGUYÊN'} • (${tileInfo.q}, ${tileInfo.r})`,
        title: rawName,
        badgeText: tileInfo.isRareMine ? 'Hiếm • Không Reset' : 'Reset Thứ 2',
        badgeTone: tileInfo.isRareMine ? 'gold' : 'jade',
        codexId: rawCodexId,
        screenX: sx,
        screenY: sy,
        sub: `${biome.name} • Cách ${dist} ô • Khứ hồi: Đi ${eta.workerLabel} • Về ${eta.workerLabel}`,
        stats: [
          ['Dân Công Rảnh', `${formatViNumber(freeWorkers)} / ${formatViNumber(ownedWorkers)}`, freeWorkers > 0 ? 'jade' : 'danger'],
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
                target: { q: tileInfo.q, r: tileInfo.r, biomeId: tileInfo.biomeId, title: `Mỏ ${rawName} (${tileInfo.q}, ${tileInfo.r})` },
                harvestInfo: { rawId, rawName, isRareMine: Boolean(tileInfo.isRareMine) },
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
          el('button', {
            type: 'button',
            className: mini ? 'entity-mini-btn' : 'panel-btn panel-btn--ghost',
            text: 'Soi Ô',
            onClick: () => openTabFromPopover('inspector'),
          }),
        ],
      });
      return;
    }

    if (isContextClick) {
      const fogLabels = ['Sương Mù', 'Đã Khám Phá', 'Sáng Rõ'];
      applyEntityView({
        eyebrow: `Ô LỤC GIÁC • (${tileInfo.q}, ${tileInfo.r})`,
        title: biome.name,
        badgeText: fogLabels[tileInfo.fog ?? 2],
        badgeTone: tileInfo.fog === 2 ? 'jade' : 'neutral',
        codexId: biome.codexId,
        screenX: sx,
        screenY: sy,
        sub: `${tileInfo.water ? 'Mặt Nước' : biome.soil} • ${tileInfo.water || biome.water} • Cách ${dist} ô`,
        stats: [
          ['EST Bộ / Kỵ', `${eta.infLabel} / ${eta.cavLabel}`, 'gold'],
          ['EST Dân Công', eta.workerLabel, 'azure'],
        ],
        makeActions: (mini) => [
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
          el('button', {
            type: 'button',
            className: mini ? 'entity-mini-btn entity-mini-btn--jade' : 'panel-btn panel-btn--ghost',
            dataset: { action: 'context-inspect-here' },
            text: 'Soi Ô',
            onClick: () => openTabFromPopover('inspector'),
          }),
        ],
      });
      return;
    }

    closeEntityPopover();
    if (inspEntitySlot) inspEntitySlot.hidden = true;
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
    initialHexSize: 22,
    onSelectHex: renderInspector,
    onMapInteract: () => closeEntityPopover(),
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
  const openDispatchModal = (request) => {
    sfx.play('entity_open');
    closeEntityPopover();
    dispatchModal.open(request, async (dispatchPayload) => {
      if (dispatchPayload.missionType === 'harvest') {
        return handlePanelAction('mine_harvest', {
          q: dispatchPayload.target.q,
          r: dispatchPayload.target.r,
          workersCount: dispatchPayload.units?.worker || 1,
          units: dispatchPayload.units,
          wagonsCount: dispatchPayload.wagonsCount || 0,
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
          origin: dispatchPayload.origin,
          target: dispatchPayload.target,
          etaMinutes: dispatchPayload.etaMinutes,
        });
      }
      return handlePanelAction('march_dispatch', {
        marchType: dispatchPayload.missionType || 'march',
        origin: dispatchPayload.origin,
        target: dispatchPayload.target,
        units: dispatchPayload.units,
        wagonsCount: dispatchPayload.wagonsCount || 0,
        isRiverBoat: Boolean(dispatchPayload.isRiverBoat),
        useLinhChu: Boolean(dispatchPayload.useLinhChu),
        etaMinutes: dispatchPayload.etaMinutes,
      });
    });
  };

  async function handlePanelAction(actionType, payload = {}) {
    const guestSuffix = appState.authenticated
      ? ''
      : ' (Chế độ mô phỏng — Đăng nhập Discord để lưu thật)';

    if (actionType === 'march_focus') {
      const livePos = engine.getMarchLiveCoords?.(payload.marchId);
      const found = (appState.marches || []).find((m) => String(m.march_id) === String(payload.marchId));
      const fq = livePos?.q ?? found?.q ?? found?.from?.q;
      const fr = livePos?.r ?? found?.r ?? found?.from?.r;
      if (Number.isFinite(fq) && Number.isFinite(fr)) {
        sfx.play('ui_click');
        engine.flyToHex(fq, fr, 22);
      }
      return { ok: true };
    }

    if (appState.authenticated) {
      const idemKey = payload.idempotencyKey || makeClientIdemKey(actionType);
      const endpointMap = {
        citadel_place: '/api/realm/citadel/place',
        citadel_upgrade: '/api/realm/citadel/upgrade',
        citadel_facility: '/api/realm/citadel/facility',
        march_dispatch: '/api/realm/marches/dispatch',
        march_recall: '/api/realm/marches/recall',
        pet_deploy: '/api/realm/marches/dispatch',
        army_recruit: '/api/realm/army/recruit',
        mine_harvest: '/api/realm/mine/harvest',
        goods_refine: '/api/realm/refine',
        trade_dispatch: '/api/realm/trade/dispatch',
        trade_sell: '/api/realm/trade/sell',
        trade_auto_rule: '/api/realm/trade/auto-rule',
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
            fetchImpl: opts.fetchImpl,
          });
          if (serverRes?.state) {
            hydrateLiveRealmState(serverRes);
          } else {
            try {
              const freshState = await apiGet('/api/realm/state', { fetchImpl: opts.fetchImpl });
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
            march_dispatch: 'Đã xuất quân hành quân thành công!',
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
            engine.flyToHex(appState.citadel.center_q, appState.citadel.center_r, 22);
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
        const lv = Math.min(8, Number(payload.targetLevel || (appState.citadel.level + 1)));
        appState.citadel.level = lv;
        const lvInfo = CITADEL_LEVELS[lv] || CITADEL_LEVELS[1];
        message = `Đã nâng Thành Trì lên Lv.${lv} (${lvInfo.hexes} Ô)${guestSuffix}`;
        break;
      }
      case 'citadel_facility': {
        appState.facilities.push({
          q: payload.q,
          r: payload.r,
          slotIndex: payload.slotIndex,
          facilityId: payload.facilityId,
          level: 1,
        });
        message = `Đã xây công trình tại Ô ${payload.slotIndex + 1} (${payload.q}, ${payload.r})${guestSuffix}`;
        break;
      }
      case 'march_dispatch': {
        const isRiverBoat = Boolean(payload.isRiverBoat);
        const leadUnit = deriveLeadUnit(payload);
        const nowMs = Date.now();
        const durMs = Math.max(15_000, Math.round(Number(payload.etaMinutes || 1) * 60_000));
        const totalU = Object.values(payload.units || {}).reduce((s, n) => s + Math.max(0, Number(n || 0)), 0);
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
        message = `Đã lưu biên độ Auto-Trade ${payload.minMult}×–${payload.maxMult}×${guestSuffix}`;
        break;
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
          appState.labyrinth.lastChestClaimedAt = Date.now();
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
    }
    playActionSfx(actionType);
    showToast(message, 'jade');
    return { ok: true, message };
  }

  const panelCtx = {
    state: appState,
    onAction: handlePanelAction,
    openPetPermadeathModal,
    openDispatchModal,
  };

  tradePanel = mountTradeDiplomacyPanel(document.getElementById('panelSlotTrade'), panelCtx);
  mountedPanels = [
    mountCitadelPanel(document.getElementById('panelSlotCitadel'), panelCtx),
    mountMarchPanel(document.getElementById('panelSlotMarch'), panelCtx),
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
      citadels: appState.otherCitadels || [],
      watchtowers: appState.watchtowers || [],
      marches: appState.marches || [],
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

  function syncDrawerQuickButtons() {
    document.querySelectorAll('[data-drawer-open]').forEach((btn) => {
      const active = drawerOpen && btn.dataset.drawerOpen === activeRailKey;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  function openDrawer(key) {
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
    } else if (entityPopoverEl && !entityPopoverEl.hidden) {
      sfx.play('ui_click');
      closeEntityPopover();
    } else if (drawerOpen) {
      sfx.play('ui_click');
      closeDrawer();
    }
  };
  document.addEventListener?.('keydown', onEscapeKey);

  // Zoom Controls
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

  function applyWorldClockUi() {
    const isLive = appState.authenticated === true;
    const liveClock = isLive
      ? computeLiveWorldClockClient(appState.seasonMeta?.starts_at || null)
      : null;

    if (isLive && liveClock) {
      appState.timeOfDay = liveClock.timeOfDay;
      appState.season = liveClock.season;
      engine.setTimeOfDay(appState.timeOfDay);
      engine.setSeason(appState.season);
      engine.setFogEnabled(true);
    }

    const legWater = document.getElementById('legendWaterText');
    if (legWater) legWater.textContent = appState.season === 'winter' ? 'Sông Băng' : 'Sông / Hồ';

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
      Math.min(4, Math.floor(Number(src.currentStage ?? seasonObj?.current_stage ?? 1) || 1)),
    );
    appState.discord = src.discord || appState.discord || null;
    appState.player = src.player || null;
    appState.citadel = src.citadel || null;
    appState.otherCitadels = Array.isArray(src.otherCitadels) ? src.otherCitadels : [];
    appState.facilities = Array.isArray(src.facilities) ? src.facilities : [];
    appState.watchtowers = Array.isArray(src.watchtowers) ? src.watchtowers : [];
    appState.marches = Array.isArray(src.marches) ? src.marches : [];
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
    appState.alliances = (src.alliances && typeof src.alliances === 'object') ? src.alliances : {};
    appState.cityFavorability = (src.cityFavorability && typeof src.cityFavorability === 'object') ? src.cityFavorability : {};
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
    applyWorldClockUi();
    syncFoundingBanner();
    syncResourceHud();
  }

  const overlayLabels = { terrain: 'Địa Hình', political: 'Chính Trị', logistics: 'Hậu Cần', trade: 'Thương Mại' };
  document.querySelectorAll('[data-overlay]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sfx.play('ui_click');
      const mode = btn.dataset.overlay;
      document.querySelectorAll('[data-overlay]').forEach((b) => b.classList.toggle('is-active', b === btn));
      const miniLbl = document.getElementById('minimapOverlayLabel');
      if (miniLbl) miniLbl.textContent = overlayLabels[mode] || 'Địa Hình';
      engine.setOverlay(mode);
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
  renderInspector(appState.selectedTile);
  engine.start();

  // Discord Session & Live WS Boot
  const loginBtn = document.getElementById('authLoginBtn');
  const logoutBtn = document.getElementById('authLogoutBtn');
  const authPill = document.getElementById('authUserPill');
  const authLabel = document.getElementById('authUserLabel');
  if (loginBtn) loginBtn.href = buildDiscordLoginUrl();

  let wsCtrl = null;
  const wsLabels = {
    open: 'Trực tuyến',
    connecting: 'Đang nối',
    reconnecting: 'Thử lại',
    closed: 'Đã ngắt',
  };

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

  function tickLiveCountdowns() {
    const nowMs = Date.now();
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

    if (!appState.authenticated || autoSettleInFlight || nowMs - lastAutoSettlePullMs < 3500) return;
    const anyDue = (appState.marches || []).some((m) => m?.etaAt && Date.parse(m.etaAt) <= nowMs)
      || (appState.recruitQueue || []).some((j) => j?.readyAt && Date.parse(j.readyAt) <= nowMs)
      || (appState.refineQueue || []).some((j) => j?.readyAt && Date.parse(j.readyAt) <= nowMs);
    if (anyDue) {
      autoSettleInFlight = true;
      lastAutoSettlePullMs = nowMs;
      apiGet('/api/realm/state', { fetchImpl: opts.fetchImpl })
        .then((fresh) => {
          if (fresh && typeof fresh === 'object') {
            hydrateLiveRealmState(fresh);
            syncEngineFromState();
            refreshAllPanels();
          }
        })
        .catch(() => {})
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

  async function bootSession() {
    if (opts.skipAutoNetwork) return;
    const session = await fetchRealmSession({ fetchImpl: opts.fetchImpl });
    if (session.authenticated && session.user) {
      appState.authenticated = true;
      appState.mode = 'live';
      appState.discord = session.user;
      authPill?.classList.add('is-authed');
      if (authLabel) authLabel.textContent = session.user.global_name || session.user.username || session.user.id;
      if (loginBtn) loginBtn.hidden = true;
      if (logoutBtn) logoutBtn.hidden = false;

      try {
        const liveRes = await apiGet('/api/realm/state', { fetchImpl: opts.fetchImpl });
        hydrateLiveRealmState(liveRes);
      } catch {
        hydrateLiveRealmState({});
      }
      syncEngineFromState();
      if (appState.citadel) {
        suppressNextSelectSfx = true;
        engine.flyToHex(appState.citadel.center_q, appState.citadel.center_r, 22);
      } else if (appState.selectedTile) {
        suppressNextSelectSfx = true;
        renderInspector(appState.selectedTile);
      }
      refreshAllPanels();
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
              if (wsPill) wsPill.dataset.wsState = status;
              if (wsText) wsText.textContent = wsLabels[status] || status;
            },
          },
        );
        shellApi.ws = wsCtrl;
      } catch {
        if (wsPill) wsPill.dataset.wsState = 'closed';
        if (wsText) wsText.textContent = 'Ngoại tuyến';
      }
    } else {
      appState.authenticated = false;
      appState.mode = 'guest_preview';
      if (liveClockTimer !== null) {
        clearInterval(liveClockTimer);
        liveClockTimer = null;
      }
      if (liveTickTimer !== null) {
        clearInterval(liveTickTimer);
        liveTickTimer = null;
      }
      dispatchModal.destroy();
      shellApi.ws = null;
      authPill?.classList.remove('is-authed');
      if (authLabel) {
        authLabel.textContent = session.configured === false ? 'OAuth Đang Bảo Trì' : 'Chế Độ Quan Sát';
      }
      if (loginBtn) loginBtn.hidden = session.configured === false;
      if (logoutBtn) logoutBtn.hidden = true;
      if (wsPill) wsPill.dataset.wsState = 'offline';
      if (wsText) wsText.textContent = 'Khách';
      applyWorldClockUi();
      syncFoundingBanner();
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
      await logoutRealmSession({ fetchImpl: opts.fetchImpl });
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

  return {
    engine,
    appState,
    activateRailTab,
    openPetPermadeathModal,
    destroy() {
      if (toastTimer !== null) {
        clearTimeout(toastTimer);
        toastTimer = null;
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
