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
  createHexMapEngine,
  getTileData,
  hexDistance,
  isInsideNoBaseCore,
} from './mapEngine.js';
import { makeSpriteThumb, setChildren } from './panels/panelDom.js';
import {
  apiGet,
  apiPost,
  buildDiscordLoginUrl,
  fetchRealmSession,
  logoutRealmSession,
} from './authClient.js';
import { connectRealmHubWs } from './wsClient.js';
import { mountPetPermadeathModal } from './panels/petPermadeathModal.js';
import { mountCitadelPanel } from './panels/citadelPanel.js';
import { mountMarchPanel } from './panels/marchPanel.js';
import { mountTradeDiplomacyPanel } from './panels/tradeDiplomacyPanel.js';
import { mountLabyrinthPanel } from './panels/labyrinthPanel.js';
import { mountBridgeShopPanel } from './panels/bridgeShopPanel.js';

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

    refreshAllPanels();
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

  async function handlePanelAction(actionType, payload = {}) {
    const guestSuffix = appState.authenticated
      ? ''
      : ' (Chế độ mô phỏng — Đăng nhập Discord để lưu thật)';

    if (appState.authenticated) {
      const idemKey = payload.idempotencyKey || makeClientIdemKey(actionType);
      const endpointMap = {
        citadel_place: '/api/realm/citadel/place',
        citadel_upgrade: '/api/realm/citadel/upgrade',
        citadel_facility: '/api/realm/citadel/facility',
        march_dispatch: '/api/realm/marches/dispatch',
        pet_deploy: '/api/realm/marches/dispatch',
        trade_sell: '/api/realm/trade/sell',
        trade_auto_rule: '/api/realm/trade/auto-rule',
        trade_alliance: '/api/realm/trade/alliance',
        labyrinth_raid: '/api/realm/labyrinth/raid',
        labyrinth_gate: '/api/realm/labyrinth/gate-town',
        bridge_deposit: '/api/realm/bridge/deposit',
        bridge_convert: '/api/realm/bridge/convert',
        shop_buy: '/api/realm/shop/buy',
      };
      const apiPath = endpointMap[actionType];
      if (apiPath) {
        try {
          const serverRes = await apiPost(apiPath, payload, {
            idempotencyKey: idemKey,
            fetchImpl: opts.fetchImpl,
          });
          if (serverRes?.state) {
            Object.assign(appState, serverRes.state);
          } else if (serverRes && typeof serverRes === 'object' && appState.economy) {
            if (actionType === 'bridge_deposit' && !serverRes.alreadyProcessed) {
              if (serverRes.newPureTl != null) appState.economy.pureTl = Number(serverRes.newPureTl);
              else appState.economy.pureTl += Number(serverRes.tlCredited || 0);
              if (serverRes.newNonBridgeableTl != null) appState.economy.nonBridgeableTl = Number(serverRes.newNonBridgeableTl);
              else appState.economy.nonBridgeableTl = Number(appState.economy.nonBridgeableTl || 0) + Number(serverRes.tlCredited || 0);
              if (serverRes.dailyUsedTlAfter != null) appState.economy.depositDailyUsedTl = Number(serverRes.dailyUsedTlAfter);
              if (serverRes.weeklyUsedTlAfter != null) appState.economy.depositWeeklyUsedTl = Number(serverRes.weeklyUsedTlAfter);
            } else if (actionType === 'bridge_convert' && !serverRes.alreadyProcessed) {
              const totalDed = Number(serverRes.totalTlDeducted ?? serverRes.tlConsumed ?? 0);
              appState.economy.pureTl = Math.max(0, appState.economy.pureTl - totalDed);
              appState.economy.nonBridgeableTl = Math.min(appState.economy.nonBridgeableTl || 0, appState.economy.pureTl);
              if (serverRes.claimedWeekLtAfter != null) appState.economy.claimedWeekLt = Number(serverRes.claimedWeekLtAfter);
            } else if (actionType === 'shop_buy' && !serverRes.alreadyProcessed) {
              const pvpSpent = Number(serverRes.pvpSpoilsSpentTl || 0);
              const pureSpent = Number(serverRes.pureTlSpentTl || 0);
              appState.economy.pvpLootTl = Math.max(0, appState.economy.pvpLootTl - pvpSpent);
              appState.economy.pureTl = Math.max(0, appState.economy.pureTl - pureSpent);
              appState.economy.nonBridgeableTl = Math.max(0, Number(appState.economy.nonBridgeableTl || 0) - pureSpent);
              appState.economy.weeklySpentTl = Number(appState.economy.weeklySpentTl || 0) + pureSpent;
              appState.economy.weeklyShopPurchases = appState.economy.weeklyShopPurchases || {};
              if (serverRes.itemId && serverRes.weeklyBoughtAfter != null) {
                appState.economy.weeklyShopPurchases[serverRes.itemId] = Number(serverRes.weeklyBoughtAfter);
              }
            }
          }
          const okMsg = serverRes?.message || 'Đã đồng bộ máy chủ Thành Công!';
          showToast(okMsg, 'jade');
          syncEngineFromState();
          if (actionType === 'citadel_place' && appState.selectedTile) {
            renderInspector(appState.selectedTile);
          } else {
            refreshAllPanels();
          }
          return { ok: true, message: okMsg, serverRes };
        } catch (err) {
          const errMsg = err?.message || 'Yêu cầu thất bại.';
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
        appState.marches.push({
          from: payload.origin,
          to: payload.target,
          q: payload.origin.q,
          r: payload.origin.r,
          leadUnit,
          isRiverBoat,
          isHostile: false,
        });
        message = `Đã xuất quân hướng (${payload.target.q}, ${payload.target.r})${guestSuffix}`;
        break;
      }
      case 'pet_deploy': {
        const p = appState.pets.find((x) => String(x.pet_id) === String(payload.petId));
        if (p) p.status = 'deployed';
        message = `Đã ký Khế Ước Sinh Tử & điều ${p?.name || 'Linh Thú'} xuất trận${guestSuffix}`;
        break;
      }
      case 'trade_sell': {
        const earned = Math.max(0, Math.floor(Number(payload.totalPureTl || 0)));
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

    syncEngineFromState();
    if (actionType === 'citadel_place' && appState.selectedTile) {
      renderInspector(appState.selectedTile);
    } else {
      refreshAllPanels();
    }
    showToast(message, 'jade');
    return { ok: true, message };
  }

  const panelCtx = {
    state: appState,
    onAction: handlePanelAction,
    openPetPermadeathModal,
  };

  const mountedPanels = [
    mountCitadelPanel(document.getElementById('panelSlotCitadel'), panelCtx),
    mountMarchPanel(document.getElementById('panelSlotMarch'), panelCtx),
    mountTradeDiplomacyPanel(document.getElementById('panelSlotTrade'), panelCtx),
    mountLabyrinthPanel(document.getElementById('panelSlotLabyrinth'), panelCtx),
    mountBridgeShopPanel(document.getElementById('panelSlotBridge'), panelCtx),
  ];

  function refreshAllPanels() {
    for (const p of mountedPanels) {
      p.update(appState);
    }
  }

  function syncEngineFromState() {
    engine.setWorldState({
      seasonSeed: appState.seasonSeed,
      season: appState.season,
      timeOfDay: appState.timeOfDay,
      myCitadel: appState.citadel ? { ...appState.citadel, ownerLabel: appState.citadel.name || 'Thành Chính' } : null,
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

  function activateRailTab(key) {
    document.querySelectorAll('[data-rail-tab]').forEach((btn) => {
      const active = btn.dataset.railTab === key;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('[data-rail-target]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.railTarget === key);
    });
    Object.entries(slotMap).forEach(([k, id]) => {
      const elNode = document.getElementById(id);
      if (elNode) elNode.hidden = k !== key;
    });
  }

  document.querySelectorAll('[data-rail-tab]').forEach((btn) => {
    btn.addEventListener('click', () => activateRailTab(btn.dataset.railTab));
  });
  document.querySelectorAll('[data-rail-target]').forEach((btn) => {
    btn.addEventListener('click', () => activateRailTab(btn.dataset.railTarget));
  });

  // Dock open / collapse
  const dock = document.getElementById('tacticalDock');
  const toggleDockBtn = document.getElementById('toggleDockBtn');
  const syncDock = (collapsed) => {
    if (!dock || !toggleDockBtn) return;
    dock.classList.toggle('is-collapsed', collapsed);
    dock.inert = Boolean(collapsed);
    toggleDockBtn.setAttribute('aria-expanded', String(!collapsed));
  };
  let lastNarrow = typeof window !== 'undefined' ? window.innerWidth < 1024 : false;
  syncDock(lastNarrow);
  const onViewportResize = () => {
    if (typeof window === 'undefined') return;
    const isNarrow = window.innerWidth < 1024;
    if (isNarrow && !lastNarrow) {
      syncDock(true);
    }
    lastNarrow = isNarrow;
  };
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('resize', onViewportResize);
  }
  document.getElementById('closeDockBtn')?.addEventListener('click', () => syncDock(true));
  toggleDockBtn?.addEventListener('click', () => syncDock(!dock?.classList.contains('is-collapsed')));

  // Quick Jumps & Zoom (Ruling 12: #jumpCapital -> flyToHex(CAPITAL_Q, CAPITAL_R, 22))
  document.getElementById('jumpCapital')?.addEventListener('click', () => engine.flyToHex(CAPITAL_Q, CAPITAL_R, 22));
  document.getElementById('jumpCitadel')?.addEventListener('click', () => {
    if (!appState.citadel) {
      const fallback = appState.selectedHex || { q: 296, r: 558 };
      engine.flyToHex(fallback.q, fallback.r, 22);
      showToast('Bạn chưa đặt Thành Chính — hãy chọn ô hợp lệ trong tab Thành', 'gold');
      return;
    }
    engine.flyToHex(appState.citadel.center_q, appState.citadel.center_r, 22);
  });
  document.getElementById('jumpElf')?.addEventListener('click', () => engine.flyToHex(308, 459, 22));
  document.getElementById('zoomInBtn')?.addEventListener('click', () => engine.zoomBy(1.35));
  document.getElementById('zoomOutBtn')?.addEventListener('click', () => engine.zoomBy(1 / 1.35));
  document.getElementById('zoomOverviewBtn')?.addEventListener('click', () => engine.flyToHex(CAPITAL_Q, CAPITAL_R, 1.05));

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

    // Lock / unlock Fog of War toggle (LIVE strictly forces 3-Layer Fog)
    document.querySelectorAll('[data-fog]').forEach((b) => {
      const isOffBtn = b.dataset.fog === 'off';
      if (isLive) {
        b.disabled = isOffBtn;
        b.setAttribute('aria-disabled', String(isOffBtn));
        b.classList.toggle('is-active', !isOffBtn);
      } else {
        b.disabled = false;
        b.removeAttribute('aria-disabled');
      }
    });
    const fogBadge = document.getElementById('fogStateBadge');
    if (fogBadge && isLive) {
      fogBadge.textContent = '3 LỚP • LIVE';
    } else if (fogBadge && !isLive && fogBadge.textContent === '3 LỚP • LIVE') {
      fogBadge.textContent = '3 LỚP';
    }

    // Lock / unlock Day/Night & 4-Season buttons (LIVE follows real UTC+7 server clock)
    document.querySelectorAll('[data-time]').forEach((b) => {
      const active = b.dataset.time === appState.timeOfDay;
      b.classList.toggle('is-active', active);
      b.disabled = isLive;
      if (isLive) b.setAttribute('aria-disabled', 'true');
      else b.removeAttribute('aria-disabled');
    });
    document.querySelectorAll('[data-season]').forEach((b) => {
      const active = b.dataset.season === appState.season;
      b.classList.toggle('is-active', active);
      b.disabled = isLive;
      if (isLive) b.setAttribute('aria-disabled', 'true');
      else b.removeAttribute('aria-disabled');
    });

    const legWater = document.getElementById('legendWaterText');
    if (legWater) legWater.textContent = appState.season === 'winter' ? 'Sông Băng' : 'Sông / Hồ';

    const clockBadge = document.getElementById('worldClockBadge');
    const clockHint = document.getElementById('worldClockHint');
    if (isLive && liveClock) {
      const hh = String(liveClock.hourUtc7).padStart(2, '0');
      const mm = String(liveClock.minUtc7).padStart(2, '0');
      if (clockBadge) clockBadge.textContent = `${hh}:${mm} GMT+7 • N${liveClock.dayInSeason}`;
      if (clockHint) {
        clockHint.textContent = 'Đồng bộ thời gian thực máy chủ (06:00–18:00 Ban Ngày, chu kỳ 4 Mùa tự động — không chỉnh tay ở bản Live).';
      }
    } else {
      if (clockBadge) clockBadge.textContent = 'MÔ PHỎNG';
      if (clockHint) clockHint.textContent = 'Chế độ Quan Sát: có thể bấm thử Ngày/Đêm và 4 Mùa.';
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
    appState.player = src.player || null;
    appState.citadel = src.citadel || null;
    appState.otherCitadels = Array.isArray(src.otherCitadels) ? src.otherCitadels : [];
    appState.facilities = Array.isArray(src.facilities) ? src.facilities : [];
    appState.watchtowers = Array.isArray(src.watchtowers) ? src.watchtowers : [];
    appState.marches = Array.isArray(src.marches) ? src.marches : [];
    appState.pets = Array.isArray(src.pets) ? src.pets : [];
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
  }

  // Fog, Overlays, Season, Time, Rings
  document.querySelectorAll('[data-fog]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (appState.authenticated) {
        showToast('Bản Live luôn bật Sương Mù 3 Lớp — không thể tắt bằng tay!', 'gold');
        return;
      }
      const on = btn.dataset.fog === 'on';
      document.querySelectorAll('[data-fog]').forEach((b) => b.classList.toggle('is-active', b === btn));
      const badge = document.getElementById('fogStateBadge');
      if (badge) badge.textContent = on ? '3 LỚP' : 'SÁNG';
      engine.setFogEnabled(on);
    });
  });

  const overlayLabels = { terrain: 'Địa Hình', political: 'Chính Trị', logistics: 'Hậu Cần', trade: 'Thương Mại' };
  document.querySelectorAll('[data-overlay]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.overlay;
      document.querySelectorAll('[data-overlay]').forEach((b) => b.classList.toggle('is-active', b === btn));
      const miniLbl = document.getElementById('minimapOverlayLabel');
      if (miniLbl) miniLbl.textContent = overlayLabels[mode] || 'Địa Hình';
      engine.setOverlay(mode);
    });
  });

  const hexGridLabels = { raised: 'NỔI', subtle: 'MẢNH', off: 'TẮT' };
  document.querySelectorAll('[data-hex-grid]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.hexGrid || 'raised';
      document.querySelectorAll('[data-hex-grid]').forEach((b) => b.classList.toggle('is-active', b === btn));
      const badge = document.getElementById('hexGridBadge');
      if (badge) badge.textContent = hexGridLabels[mode] || 'NỔI';
      engine.setHexGridStyle(mode);
    });
  });

  document.querySelectorAll('[data-time]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (appState.authenticated) {
        showToast('Ngày / Đêm đồng bộ theo giờ thật máy chủ (GMT+7) — không thể tự chỉnh ở bản Live!', 'gold');
        return;
      }
      appState.timeOfDay = btn.dataset.time === 'night' ? 'night' : 'day';
      document.querySelectorAll('[data-time]').forEach((b) => b.classList.toggle('is-active', b === btn));
      engine.setTimeOfDay(appState.timeOfDay);
      refreshAllPanels();
    });
  });

  document.querySelectorAll('[data-season]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (appState.authenticated) {
        showToast('Chu kỳ 4 Mùa chạy tự động theo lịch mùa giải máy chủ — không thể tự chỉnh ở bản Live!', 'gold');
        return;
      }
      const season = btn.dataset.season || 'spring';
      appState.season = season;
      document.querySelectorAll('[data-season]').forEach((b) => b.classList.toggle('is-active', b === btn));
      const legWater = document.getElementById('legendWaterText');
      if (legWater) legWater.textContent = season === 'winter' ? 'Sông Băng' : 'Sông / Hồ';
      engine.setSeason(season);
      refreshAllPanels();
    });
  });

  const radarBtn = document.getElementById('toggleRadarBtn');
  radarBtn?.addEventListener('click', () => {
    const next = radarBtn.getAttribute('aria-pressed') !== 'true';
    radarBtn.setAttribute('aria-pressed', String(next));
    radarBtn.classList.toggle('is-active', next);
    const rb = document.getElementById('radarBadge');
    if (rb) rb.textContent = next ? 'BẬT' : 'TẮT';
    engine.setRadarOverlay(next);
  });

  const noBaseBtn = document.getElementById('toggleNoBaseBtn');
  noBaseBtn?.addEventListener('click', () => {
    const next = noBaseBtn.getAttribute('aria-pressed') !== 'true';
    noBaseBtn.setAttribute('aria-pressed', String(next));
    noBaseBtn.classList.toggle('is-active', next);
    const nb = document.getElementById('noBaseBadge');
    if (nb) nb.textContent = next ? 'HIỆN' : 'ẨN';
    engine.setNoBaseBoundaryVisible(next);
  });

  // Boot initial map & inspector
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
  };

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
        engine.flyToHex(appState.citadel.center_q, appState.citadel.center_r, 22);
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
    }
    syncStageBadge();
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
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('resize', onViewportResize);
      }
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
