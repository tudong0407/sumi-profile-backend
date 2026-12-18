import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getProfileData, sanitizeUserId, isUnresolvedBotGhostVar } from './services/profileService.js';
import { getGenesisSkillMeta } from './services/battleEngine/genesisEngine.js';
import {
  getWikiData,
  getWikiCatalogSummary,
  getWikiItemDetail,
  getWikiPetDetail,
  getWikiDomainDetail,
  getWikiDongPhuDetail,
  getPublicUniqueOwnersMap,
  resolveMythicPetOwner,
} from './services/wikiService.js';
import {
  getQuanliLiveMeta,
  verifyWikiEdgeAuthHeaders,
  getWikiMeSnapshot,
} from './services/wikiMeService.js';
import {
  simulateBattle,
  getCachedBattleReport,
  loadBattleReport,
  getCachedBattleFrame,
  setCachedBattleFrame,
  getBattleFrameMeta,
  getBattleLogPayload,
  renderBattleLogHtml,
  renderPreBattleLoadoutHtml,
  renderSingleBattleTurnOnDemand,
  renderAllBattleTurnsOnDemand,
  renderBattleCardQueued,
  clearBattleReportCache,
  getBattleCacheStats,
} from './services/battleService.js';
import { runBuildTest } from './services/buildTestService.js';
import {
  cleanupExpiredBattleLogs,
  clearBattleLogStoreMemory,
  getBattleLogStoreStats,
  getCachedTurnBuffer,
  setCachedTurnBuffer,
} from './services/battleEngine/battleLogStore.js';
import * as drawUtils from './canvas/drawUtils.js';
import { getImageCacheStats, renderFramePreviewBuffer, withCanvasRenderSlot } from './canvas/drawUtils.js';
import { createCanvas } from '@napi-rs/canvas';
import { em, uiEm, tierEmoji } from './config/emojiHelper.js';
import {
  RUNTIME_CONFIG_SCHEMA,
  RUNTIME_CONFIG_PRESETS,
  CANVAS_RENDER_DEFAULTS,
  getRuntimeConfig,
  getRuntimeConfigRevision,
  warmRuntimeConfigCache,
  invalidateRuntimeConfigCache,
  updateRuntimeConfig,
  rollbackRuntimeConfig,
  computeMinigameRtp,
} from './services/runtimeConfigService.js';
import { grantChatExp, handleVoiceExp, processVoiceHeartbeat, getUserExpBoostSummary } from './services/expService.js';
import {
  claimDaily,
  convertExpToLinhThach,
  rollGacha,
  claimDarkHandRoll,
  autoRollGacha,
  sendGift,
  cleanupExpiredRoles,
  getAutoSellConfig,
  updateAutoSellConfig,
} from './services/economyService.js';
import {
  BET_LOCK_SECONDS,
  getBetEpochInfo,
  buildBetPreviewResult,
  resolveBetBattle,
  getBetCardBuffer,
  clearBetCardCache,
  getBetHub,
  convertBetChips,
  placeBetWager,
  buyBetShopItem,
  getBetHistoryAndLeaderboard,
  startBetEpochPrewarmer,
  stopBetEpochPrewarmer,
} from './services/betService.js';
import {
  getDungeonHub,
  startDungeonRun,
  chooseDungeonDoor,
  retreatDungeonRun,
  getDungeonBossPreviewBattle,
  getDungeonBossPreviewBuffer,
  clearDungeonPreviewCache,
} from './services/dungeonService.js';
import {
  getUseHub,
  useConsumableItem,
} from './services/useService.js';
import {
  getAutoFarmSettings,
  updateAutoFarmSettings,
} from './services/farmService.js';
import { getServerLeaderboard, settleWeeklyPowerLeaderboard, settleDailyActivityLeaderboard, EXCLUDED_LEADERBOARD_IDS } from './services/leaderboardService.js';
import {
  getQuestStatus,
  claimDailyQuests,
  claimWeeklyQuests,
  challengeTower,
  resetTowerAttempts,
  claimTower500VeteranBonus,
} from './services/questService.js';
import {
  getTeamTowerHub,
  saveTeamTowerLoadout,
  autoFillTeamTower,
  copyFromLoadouts123,
  clearTeamTowerLoadout,
  challengeTeamTower,
  getTeamTowerLineupCardImage,
} from './services/teamTowerService.js';
import {
  getEffectiveLuckAndFortune,
  activateLuckPotion,
  drawDailyFortune,
  rerollDailyFortune,
  lightSpiritIncense,
} from './services/luckAndFortuneService.js';
import {
  brewTea,
  joinTeaPot,
} from './services/teaHouseService.js';
import {
  getStoneStall,
  previewStallStone,
  rerollStoneStall,
  cutStallStone,
  claimSupremeStonePick,
} from './services/stoneCuttingService.js';
import {
  getAlchemyStatus,
  startBrew,
  harvestBatch,
  upgradeFurnace,
  unlockSecondFurnace,
  repairFurnace,
  claimNextAlchemyDmNotification,
} from './services/alchemyService.js';
import {
  getInventory,
  getFramesOverview,
  previewPetBondFrame,
  getUserPets,
  getUserEquipment,
  getUserRoles,
  equipTarget,
  unequipTarget,
  dismantleTarget,
  setActivePet,
  upgradePet,
  previewPetUpgrade,
  executePetUpgrade,
  enchantTarget,
  invalidateInventoryCache,
} from './services/inventoryService.js';
import {
  getConvertTargetsForUser,
  previewSameTierRoleConversion,
  convertSameTierRoleDays,
  toggleEquipRoleFromHub,
} from './services/roleConvertService.js';
import { switchLoadout } from './services/loadoutService.js';
import { getJobStatus, doJob } from './services/jobService.js';
import {
  getPetBondHub,
  interactWithPet,
  giftToPet,
} from './services/petBondService.js';
import {
  preparePetAiChat,
  savePetAiChatReply,
} from './services/petChatService.js';
import {
  handleAiMention,
  resetAiMemory,
} from './services/aiMentionService.js';
import { checkUpdateGate, acknowledgeUpdate } from './services/updateGateService.js';
import { lookupInfo, lookupInfoWithLiveOwner } from './services/infoService.js';
import { getChangelogPayload, LATEST_VERSION } from './data/changelogs.js';
import {
  PET_BY_TYPE,
  ALL_PET_EVOLUTIONS,
  FUYUMI_SUPREME_EVOLUTION,
  ALL_V20_HON_NGUYEN_BY_PET,
  upgradeHonNguyenUltimateDef,
  ENABLE_R2_CDN,
  R2_PUBLIC_BASE_URL,
  ASSET_CDN_BASE_URL,
  publicAssetUrl,
} from './data/catalog.js';
import {
  getStaticElementChartBuffer,
  getStaticPetCardBuffer,
  getStaticNonUniqueItemCardBuffer,
  getCachedUniqueItemCard,
  getCachedUniquePetCard,
  warmStaticAssetsInBackground,
  getPrerenderStatus,
  computeDynamicDataHash,
  getOrRenderDynamicCard,
  invalidateUniqueItemCard,
  invalidateUniquePetCard,
  clearAllRenderCaches,
} from './services/staticAssetCacheService.js';
import {
  getShopCatalog,
  previewShopItem,
  buyShopItem,
} from './services/shopService.js';
import {
  getMarriageStatus,
  proposeMarriage,
  respondMarriage,
  upgradeMarriageRing,
  requestDivorceConfirmation,
  cancelDivorceConfirmation,
  divorceMarriage,
} from './services/marryService.js';
import {
  scanCloneClusters,
  listAntiCloneFlags,
  resolveAntiCloneFlag,
} from './services/antiCloneService.js';
import {
  getClanInfo,
  getClanLeaderboard,
  createClan,
  requestJoinClan,
  listJoinRequests,
  respondJoinRequest,
  leaveClan,
  kickClanMember,
  donateToClan,
  upgradeClan,
  declareClanWar,
  respondClanWar,
  getClanWarStatus,
  transferClanLeader,
  getClanUiPanel,
  selectClanUiSlot,
  executeClanUiAction,
} from './services/clanService.js';
import {
  getDailyShopCatalog,
  buyDailyShopSlot,
} from './services/dailyShopService.js';
import {
  getPartyStatus,
  inviteToParty,
  respondPartyInvite,
  leaveOrDisbandParty,
  kickPartyMember,
  transferPartyLeader,
} from './services/partyService.js';
import {
  getSpiritVeinsOverview,
  challengeSpiritVein,
  settleExpiredSpiritVeins,
} from './services/spiritVeinService.js';
import * as teamBattleService from './services/battleEngine/teamBattleService.js';
import {
  getCachedTeamBattle,
  loadTeamBattleReport,
  getTeamBattleLogPayload,
  renderTeamBattleLogHtml,
  renderSingleTeamBattleTurnOnDemand,
  renderAllTeamBattleTurnsOnDemand,
  getTeamBattleCacheStats,
} from './services/battleEngine/teamBattleService.js';
import { renderTeamBattleCard } from './canvas/teamBattleRenderer.js';
import {
  getExplorerHub,
  getExplorerLoadoutEditor,
  saveExplorerLoadout,
  selectExplorerPlanStep,
  buyAndSelectExplorerFood,
  startExpedition,
  claimExpedition,
  reviveInjuredUniquePet,
  getExplorerMapBoard,
  switchExplorerLoadoutSlot,
} from './services/explorerService.js';
import {
  getDomainInventory,
  equipDomainEntity,
  unequipDomainEntity,
  dismantleDomainEntity,
} from './services/domainService.js';
import {
  playCoinflip,
} from './services/minigameService.js';
import {
  getFarmStatus,
  plantFarmPlot,
  careAllPlots,
  harvestAllPlots,
  clearWiltedPlots,
  claimNextFarmDmNotification,
  getExchangeCatalog,
  buyExchangeItem,
  activateFarmAutoCard,
  useFarmGrowthMed,
  useFarmYieldStarch,
} from './services/farmService.js';
import {
  getEvolutionHub,
  evolveUniquePet,
  craftEvoCrystal,
  evolveWeapon,
  craftChanThanBinhTinh,
  evolveHonNguyen,
} from './services/evolutionService.js';
import {
  getSpecialShopCatalog,
  convertLtToCrystals,
  buySpecialShopItem,
  openMythicSelectorCard,
} from './services/specialShopService.js';
import {
  getSignatureGachaHub,
  setSignatureWishlistPet,
  buySignatureTickets,
  rollSignatureGacha,
  awakenSignatureRelic,
  getSignatureRelicCatalogSummary,
} from './services/signatureRelicService.js';
import {
  getPhapTuongHub,
  accrueLinhNguyenFromPetWallet,
  synthesizeLinhNguyen,
  awakenPhapTuong,
  upgradePhapTuong,
  promotePhapTuongTier,
  ascendThaiSoPhapTuong,
} from './services/phapTuongService.js';
import {
  getDongPhuCatalogSummary,
  getDongPhuHub,
  rentDongPhu,
  switchDongPhuRental,
  harvestDongPhu,
  useDongPhuPotion,
  assistPeerTruyenCong,
  ventTrocKhiFromMinigame,
  handleDongPhuVoiceEvent,
  processDongPhuTick,
  reconcileDongPhuVoiceState,
} from './services/dongPhuService.js';
import {
  getThuTrieuCatalogSummary,
  getThuTrieuHub,
  getThuTrieuLeaderboard,
  startWaveSurvival,
  actWaveSurvival,
  careLinhDanEgg,
  startVanDu,
  chooseVanDuStep,
  startHoDao,
  harvestHoDao,
} from './services/thuTrieuService.js';
import {
  getWishHub,
  makeWishOffering,
  claimWishTreeBloom,
  buyWishShopItem,
  equipWishTitle,
  getWishDonors,
} from './services/wishTreeService.js';
import {
  getQuanliHub,
  performQuanliAction,
  getQuanliLogs,
  getQuanliWiki,
  depositPetWallet,
  withdrawPetWallet,
  togglePetAllowance,
  getPetShoppingLogs,
  getAdminQuanliOverview,
  adminUpdateQuanliUser,
} from './services/quanliService.js';
import { renderProfileCard } from './canvas/profileRenderer.js';
import { renderRankCard } from './canvas/rankRenderer.js';
import { renderBattleCard } from './canvas/battleRenderer.js';
import {
  supabase,
  getSupabaseHealthMeta,
  refreshDbControlState,
  resolveNodeRole,
  startDbControlStatePoller,
  stopDbControlStatePoller,
} from './config/supabase.js';
import {
  runInstantOrPeriodicSync,
  runLegacyStartupCatchup,
  startDbSyncLoops,
  stopDbSyncLoops,
  getDbSyncStatus,
} from './services/dbSyncService.js';
import { parsePositiveSafeInt } from './utils/userMutex.js';
import {
  getBootGitSha,
  performSelfUpdate,
  startAutoSyncPoller,
  stopAutoSyncPoller,
  verifySyncToken,
} from './services/autoSyncService.js';
import {
  applyExpressRealmCors,
  mountRealmRoutes,
} from './services/realm/realmGatewayMiddleware.js';
import {
  startRealmLanSyncLoop,
  stopRealmLanSyncLoop,
} from './services/realm/realmSyncService.js';
import { mountSepayQrRoutes } from './routes/sepayQrRoutes.js';
import {
  startSePayQrBackgroundLoops,
  stopSePayQrBackgroundLoops,
} from './services/sepayQrService.js';
import { createV30EconomyRouter } from './routes/v30EconomyRoutes.js';
import { createV31SanthuRouter } from './routes/v31SanthuRoutes.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../');

const app = express();
const PORT = process.env.PORT || 3000;

// Middlewares
const WIKI_CORS_ORIGIN = 'https://wiki.thodong.com';

function normalizeExpressPathnameLower(rawPath = '/') {
  let decoded;
  try {
    decoded = decodeURIComponent(String(rawPath || '/'));
  } catch {
    return null;
  }
  const collapsed = decoded.replace(/\/{2,}/g, '/');
  const trimmed = collapsed.length > 1 ? collapsed.replace(/\/+$/, '') : collapsed;
  return trimmed.toLowerCase();
}

function isAllowedExpressWikiCorsOrigin(origin) {
  const raw = String(origin || '').trim();
  if (!raw) return false;
  if (raw === WIKI_CORS_ORIGIN) return true;
  try {
    const parsed = new URL(raw);
    if (parsed.origin !== raw || parsed.username || parsed.password) return false;
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') return false;
    if (parsed.port !== '') {
      const portNum = Number(parsed.port);
      if (!/^\d+$/.test(parsed.port) || !Number.isInteger(portNum) || portNum < 1 || portNum > 65535) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function applyExpressWikiCors(req, res) {
  for (const headerName of [
    'access-control-allow-origin',
    'access-control-allow-credentials',
    'access-control-allow-methods',
    'access-control-allow-headers',
    'access-control-max-age',
  ]) {
    res.removeHeader(headerName);
  }
  res.vary('Origin');
  const origin = String(req.headers.origin || '').trim();
  if (isAllowedExpressWikiCorsOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    return true;
  }
  return false;
}

const defaultCorsMiddleware = cors();
app.use((req, res, next) => {
  const normLower = normalizeExpressPathnameLower(req.path);
  if (normLower === null) {
    return res.status(400).json({ ok: false, error: 'INVALID_PATH' });
  }
  const isWikiMe = normLower === '/api/wiki/me' || normLower.startsWith('/api/wiki/me/');
  const isLiveMeta = normLower === '/api/quanli/live-meta';
  const isUniqueOwners = normLower === '/api/wiki/unique-owners';
  const isRealm = normLower === '/api/realm' || normLower.startsWith('/api/realm/');
  if (isRealm) {
    const allowed = applyExpressRealmCors(req, res, {
      allowMethods: 'GET, POST, OPTIONS',
      isPreflight: req.method === 'OPTIONS',
    });
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') {
      if (allowed) res.setHeader('Access-Control-Max-Age', '600');
      return res.status(204).end();
    }
    return next();
  }
  if (isWikiMe || isLiveMeta || isUniqueOwners) {
    const allowed = applyExpressWikiCors(req, res);
    if (isWikiMe) {
      res.setHeader('Cache-Control', 'no-store');
    }
    if (req.method === 'OPTIONS') {
      if (allowed) res.setHeader('Access-Control-Max-Age', '600');
      return res.status(204).end();
    }
    if ((isWikiMe || isUniqueOwners) && req.method !== 'GET') {
      return res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED_READ_ONLY' });
    }
    if (isWikiMe && normLower !== '/api/wiki/me') {
      return res.status(404).json({ ok: false, error: 'NOT_FOUND' });
    }
    const canonicalPath = isWikiMe ? '/api/wiki/me' : (isUniqueOwners ? '/api/wiki/unique-owners' : '/api/quanli/live-meta');
    if (req.path !== canonicalPath) {
      const qIdx = req.url.indexOf('?');
      const qs = qIdx >= 0 ? req.url.slice(qIdx) : '';
      req.url = canonicalPath + qs;
    }
    return next();
  }
  return defaultCorsMiddleware(req, res, next);
});
app.use(express.json({
  verify: (req, _res, buf) => {
    req.rawBody = buf;
  },
}));
app.use(express.urlencoded({ extended: true }));
app.use((err, req, res, next) => {
  if (!err) return next();
  const normPathLower = normalizeExpressPathnameLower(req.path);
  if (normPathLower === '/api/sepay/webhook' || normPathLower.startsWith('/api/sepay/webhook/')) {
    const rawStatus = Number(err.status || err.statusCode || 400);
    const status = Number.isInteger(rawStatus) && rawStatus >= 400
      ? (rawStatus >= 500 ? 500 : rawStatus)
      : 400;
    res.set('Cache-Control', 'no-store');
    return res.status(status).json({ success: false });
  }
  const isMalformedJson = err.type === 'entity.parse.failed'
    || (err instanceof SyntaxError && (err.status === 400 || err.statusCode === 400));
  if (isMalformedJson) {
    const basePayload = {
      ok: false,
      success: false,
      error: 'INVALID_JSON',
      message: 'Dữ liệu JSON gửi lên không hợp lệ.',
    };
    const out = isBotGhostExpressApiPath(req.path)
      ? backfillBotGhostErrorFields(basePayload, req.path || req.originalUrl || '')
      : basePayload;
    res.set('Cache-Control', 'no-store');
    return res.status(400).json(out);
  }
  return next(err);
});

const CANVAS_IMAGE_URL_RE = /\/api\/(?:profile|rank|battle\/report|vein\/battle|bet\/card|dungeon\/boss-preview|wiki|info\/pet|shop\/frame-preview|tournament\/deck-card|team-tower\/card|fishing\/pond-card)(?:[/?#.]|$)/i;
export const IMAGE_URL_FIELD_KEYS = new Set([
  'image_url',
  'imageUrl',
  'previewImageUrl',
  'report_image_url',
  'avatar_frame_preview',
  'evolved_image_url',
  'battle_image_url',
  'banner_image_url',
]);
const IMAGE_URL_ARRAY_KEYS = new Set(['frames', 'turnUrls']);

/**
 * Gắn query `rc=<rev>` vào các URL ảnh Canvas để tự động bust Discord CDN cache khi cấu hình canvas_render thay đổi.
 * Giữ nguyên placeholder dạng `{turn}` và không đụng các URL ngoài 8 nhóm route ảnh Canvas.
 */
export function appendRenderRevisionToUrl(urlStr, rev = getRuntimeConfigRevision('canvas_render')) {
  if (typeof urlStr !== 'string') return urlStr;
  const trimmed = urlStr.trim();
  if (!trimmed) return urlStr;

  const hashIdx = trimmed.indexOf('#');
  const baseAndQuery = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed;
  const hashPart = hashIdx >= 0 ? trimmed.slice(hashIdx) : '';

  const qIdx = baseAndQuery.indexOf('?');
  const pathPart = qIdx >= 0 ? baseAndQuery.slice(0, qIdx) : baseAndQuery;
  const queryPart = qIdx >= 0 ? baseAndQuery.slice(qIdx + 1) : '';

  if (!CANVAS_IMAGE_URL_RE.test(pathPart)) {
    return urlStr;
  }

  const hasExplicitRev =
    rev !== null &&
    rev !== undefined &&
    typeof rev !== 'boolean' &&
    String(rev).trim() !== '' &&
    Number.isFinite(Number(rev)) &&
    Number(rev) >= 0;
  const revVal = hasExplicitRev
    ? Math.floor(Number(rev))
    : getRuntimeConfigRevision('canvas_render');
  const nextParams = queryPart
    ? queryPart.split('&').filter((part) => part.length > 0 && !/^rc=/i.test(part))
    : [];
  nextParams.push(`rc=${revVal}`);

  return `${pathPart}?${nextParams.join('&')}${hashPart}`;
}

export function attachRenderRevisionToPayload(value, rev, visiting = new WeakSet()) {
  if (!value || typeof value !== 'object') return value;
  if (Buffer.isBuffer(value) || value instanceof Date || value instanceof RegExp) return value;
  if (visiting.has(value)) return value;

  if (Array.isArray(value)) {
    visiting.add(value);
    let changed = false;
    const mapped = value.map((item) => {
      const next = attachRenderRevisionToPayload(item, rev, visiting);
      if (next !== item) changed = true;
      return next;
    });
    visiting.delete(value);
    return changed ? mapped : value;
  }

  const proto = Object.getPrototypeOf(value);
  if (proto !== null && proto !== Object.prototype) return value;

  visiting.add(value);
  let changed = false;
  const out = {};
  for (const [key, val] of Object.entries(value)) {
    let nextVal = val;
    if (IMAGE_URL_FIELD_KEYS.has(key) && typeof val === 'string') {
      nextVal = appendRenderRevisionToUrl(val, rev);
    } else if (IMAGE_URL_ARRAY_KEYS.has(key) && Array.isArray(val)) {
      let arrChanged = false;
      const nextArr = val.map((item) => {
        if (typeof item === 'string') {
          const updated = appendRenderRevisionToUrl(item, rev);
          if (updated !== item) arrChanged = true;
          return updated;
        }
        const updated = attachRenderRevisionToPayload(item, rev, visiting);
        if (updated !== item) arrChanged = true;
        return updated;
      });
      nextVal = arrChanged ? nextArr : val;
    } else if (val && typeof val === 'object') {
      nextVal = attachRenderRevisionToPayload(val, rev, visiting);
    }
    if (nextVal !== val) changed = true;
    out[key] = nextVal;
  }
  visiting.delete(value);
  return changed ? out : value;
}

function clearAllImageAndRenderCaches() {
  clearAllRenderCaches();
  clearBetCardCache();
  clearDungeonPreviewCache();
  clearBattleLogStoreMemory();
  clearBattleReportCache();
  if (typeof drawUtils.clearAllDecodedImageCaches === 'function') {
    drawUtils.clearAllDecodedImageCaches();
  } else if (typeof drawUtils.clearAssetPathCache === 'function') {
    drawUtils.clearAssetPathCache();
  }
  if (typeof teamBattleService.clearTeamBattleCache === 'function') {
    teamBattleService.clearTeamBattleCache();
  }
}

export function isBotGhostExpressApiPath(rawPath = '/') {
  const normLower = normalizeExpressPathnameLower(rawPath) || String(rawPath || '').toLowerCase();
  if (!normLower.startsWith('/api/')) return false;
  if (normLower === '/api/realm/discord' || normLower.startsWith('/api/realm/discord/')) {
    return true;
  }
  if (
    normLower === '/api/wiki' || normLower.startsWith('/api/wiki/')
    || normLower === '/api/auth' || normLower.startsWith('/api/auth/')
    || normLower === '/api/admin' || normLower.startsWith('/api/admin/')
    || normLower === '/api/realm' || normLower.startsWith('/api/realm/')
    || normLower === '/api/quanli/live-meta'
    || normLower === '/api/sepay/webhook' || normLower.startsWith('/api/sepay/webhook/')
    || normLower === '/_router' || normLower.startsWith('/_router/')
    || normLower === '/health'
  ) {
    return false;
  }
  return true;
}

const SAFE_FALLBACK_THUMB = `${ASSET_CDN_BASE_URL}/v1_9/banner_dungeon_hall.webp`;
const SAFE_FALLBACK_BET_BANNER = `${ASSET_CDN_BASE_URL}/v1_9/banner_bet_arena.webp`;
const SAFE_FALLBACK_DUNGEON_BANNER = `${ASSET_CDN_BASE_URL}/v1_9/banner_dungeon_hall.webp`;
const SAFE_FALLBACK_STONES_IMAGE = 'https://api.thodong.com/assets/stones/stone_c1.webp?v=1.6';

const PUBLIC_DB_ERROR_REPLACEMENT = 'Hệ thống dữ liệu đang đồng bộ hoặc bận tạm thời, đạo hữu vui lòng thử lại sau ít giây nhé!';
const INTERNAL_DB_ERROR_PATTERNS_RE = /(?:violates foreign key|duplicate key value|insert or update on table|update or delete on table|relation\s+(?:"[^"]+"|[\w.]+)\s+does not exist|column\s+(?:"[^"]+"|[\w.]+)\s+(?:of relation\s+(?:"[^"]+"|[\w.]+)\s+)?does not exist|function\s+[\w."()]+\s+does not exist|operator does not exist|null value in column|value too long for type|syntax error at or near|PGRST\d+|invalid input syntax|Pet insert failed:|UniqueForge insert failed:|Failed to insert|ReferenceError:)/i;

export function sanitizePublicErrorMessage(raw) {
  if (typeof raw !== 'string') return raw;
  if (INTERNAL_DB_ERROR_PATTERNS_RE.test(raw)) {
    return PUBLIC_DB_ERROR_REPLACEMENT;
  }
  return raw;
}

const SANITIZABLE_ERROR_STRING_FIELDS = [
  'message',
  'description',
  'view_description',
  'embed',
  'error_message',
  'top_text',
  'body_text',
  'summary',
  'summary_text',
  'summary_results',
  'details',
];

function sanitizePayloadErrorFieldsInPlace(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  for (const field of SANITIZABLE_ERROR_STRING_FIELDS) {
    if (typeof obj[field] === 'string') {
      obj[field] = sanitizePublicErrorMessage(obj[field]);
    }
  }
  return obj;
}

function resolvePathScopedErrorImageUrl(reqPath = '') {
  const raw = String(reqPath || '').trim();
  const qIdx = raw.indexOf('?');
  const cleanPath = qIdx >= 0 ? raw.slice(0, qIdx) : raw;
  if (!/^\/api\/(bet|dungeon|stones)\b/i.test(cleanPath)) {
    return '';
  }
  if (/^\/api\/bet\b/i.test(cleanPath)) {
    return SAFE_FALLBACK_BET_BANNER;
  }
  if (/^\/api\/dungeon\b/i.test(cleanPath)) {
    return SAFE_FALLBACK_DUNGEON_BANNER;
  }
  if (/^\/api\/stones\b/i.test(cleanPath)) {
    return SAFE_FALLBACK_STONES_IMAGE;
  }
  return '';
}

export function backfillBotGhostErrorFields(payload, reqPath = '') {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || Buffer.isBuffer(payload)) {
    return payload;
  }
  const proto = Object.getPrototypeOf(payload);
  if (proto !== null && proto !== Object.prototype) {
    return payload;
  }

  const out = { ...payload };
  sanitizePayloadErrorFieldsInPlace(out);

  const pickNonEmptyStr = (...vals) => {
    for (const v of vals) {
      if (typeof v === 'string' && v.trim()) return sanitizePublicErrorMessage(v.trim());
    }
    return '';
  };

  const fallbackTitle = pickNonEmptyStr(
    out.title,
    out.view_title,
    out.embed_title,
    out.error_title,
    'THÔNG BÁO HỆ THỐNG',
  );
  const fallbackMsg = pickNonEmptyStr(
    out.message,
    out.description,
    out.view_description,
    typeof out.embed === 'string' ? out.embed : '',
    out.error_message,
    out.error,
    'Không thể thực hiện thao tác lúc này, vui lòng thử lại.',
  );

  const scopedFallbackImg = resolvePathScopedErrorImageUrl(reqPath);
  const existingImg = typeof out.image_url === 'string' ? out.image_url.trim() : '';
  const resolvedImg = existingImg || scopedFallbackImg;
  const cleanThumbPath = String(reqPath || '').split('?')[0].trim();
  const scopedFallbackThumb = /^\/api\/(bet|dungeon)\b/i.test(cleanThumbPath) ? SAFE_FALLBACK_THUMB : '';
  const existingThumb = typeof out.thumbnail_url === 'string' ? out.thumbnail_url.trim() : '';
  const resolvedThumb = existingThumb || scopedFallbackThumb;

  const defaults = {
    title: fallbackTitle,
    description: fallbackMsg,
    message: fallbackMsg,
    view_title: fallbackTitle,
    view_description: fallbackMsg,
    embed_title: out.title || 'THÔNG BÁO HỆ THỐNG',
    error_title: fallbackTitle,
    error_message: fallbackMsg,
    harvest_title: '',
    harvest_description: '',
    top_text: fallbackMsg,
    body_text: fallbackMsg,
    f1_name: '\u200b',
    f1_value: '\u200b',
    f2_name: '\u200b',
    f2_value: '\u200b',
    f3_name: '\u200b',
    f3_value: '\u200b',
    f4_name: '\u200b',
    f4_value: '\u200b',
    f5_name: '\u200b',
    f5_value: '\u200b',
    f6_name: '\u200b',
    f6_value: '\u200b',
    footer: '',
    summary: fallbackMsg,
    summary_text: fallbackMsg,
    summary_results: fallbackMsg,
    summary_pets: fallbackMsg,
    summary_equipment: fallbackMsg,
    summary_leaderboard: fallbackMsg,
    filter_summary: '',
    needs_update_ack: 'false',
    has_dark_hand: 'false',
    has_roles: 'false',
    add_role_csv: '',
    remove_role_csv: '',
    has_image: resolvedImg ? 'true' : 'false',
    image_url: resolvedImg,
    thumbnail_url: resolvedThumb,
    map_image_url: '',
    evolved_image_url: '',
    battle_image_url: '',
    banner_image_url: '',
    web_log_url: '',
    webLogUrl: 'https://wiki.thodong.com/',
  };

  for (const [key, defVal] of Object.entries(defaults)) {
    if (out[key] === undefined) {
      out[key] = defVal;
    }
  }

  if (out.embed === undefined) {
    out.embed = fallbackMsg;
  }
  out.user = (!out.user || typeof out.user !== 'object' || Array.isArray(out.user))
    ? { username: 'Tu Sĩ' }
    : out.user;
  out.embed_title = out.embed_title || out.title || 'THÔNG BÁO HỆ THỐNG';
  out.thumbnail_url = (typeof out.thumbnail_url === 'string' && out.thumbnail_url.trim())
    ? out.thumbnail_url.trim()
    : scopedFallbackThumb;
  if (!existingImg) {
    out.image_url = scopedFallbackImg;
    out.has_image = scopedFallbackImg ? 'true' : 'false';
  }
  if (typeof out.map_image_url !== 'string') {
    out.map_image_url = '';
  }
  if (typeof out.summary_text !== 'string' || !out.summary_text.trim()) {
    out.summary_text = fallbackMsg;
  }
  if (typeof out.webLogUrl !== 'string' || !/^https?:\/\//i.test(out.webLogUrl.trim())) {
    out.webLogUrl = 'https://wiki.thodong.com/';
  }

  sanitizePayloadErrorFieldsInPlace(out);
  return out;
}

app.use((req, res, next) => {
  if (req.path && req.path.startsWith('/api/admin')) {
    return next();
  }
  const isBotGhostPath = isBotGhostExpressApiPath(req.path);
  const origJson = res.json.bind(res);
  res.json = (body) => {
    const rev = getRuntimeConfigRevision('canvas_render');
    let patched = attachRenderRevisionToPayload(body, rev);
    if (
      isBotGhostPath
      && patched
      && typeof patched === 'object'
      && !Array.isArray(patched)
      && !Buffer.isBuffer(patched)
      && (patched.success === false || res.statusCode >= 400)
    ) {
      patched = backfillBotGhostErrorFields(patched, req.path || req.originalUrl || '');
    }
    return origJson(patched);
  };
  return next();
});
const ASSETS_PUBLIC_DIR = path.join(PROJECT_ROOT, 'assets');
const PUBLIC_ASSET_EXT_FALLBACK = ['.webp', '.gif', '.png', '.jpg', '.jpeg'];

app.use('/assets', (req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  try {
    const cleanRel = decodeURIComponent(req.path || '').replace(/^\/+/, '');
    if (!cleanRel) return next();
    const resolved = path.resolve(ASSETS_PUBLIC_DIR, cleanRel);
    if (!resolved.startsWith(ASSETS_PUBLIC_DIR + path.sep)) {
      return res.status(403).end();
    }
    if (!fs.existsSync(resolved) && /\.(png|webp|gif|jpe?g)$/i.test(cleanRel)) {
      const stem = resolved.replace(/\.(png|webp|gif|jpe?g)$/i, '');
      const relStem = cleanRel.replace(/\.(png|webp|gif|jpe?g)$/i, '');
      for (const ext of PUBLIC_ASSET_EXT_FALLBACK) {
        if (fs.existsSync(`${stem}${ext}`)) {
          const qsIdx = req.url.indexOf('?');
          const qs = qsIdx >= 0 ? req.url.slice(qsIdx) : '';
          req.url = `/${relStem}${ext}${qs}`;
          break;
        }
      }
    }
  } catch {
    // ignore malformed path encoding
  }
  return next();
});
app.use('/assets', express.static(ASSETS_PUBLIC_DIR, { maxAge: '30d', etag: true }));

function safeDecodeParam(s) {
  if (!s || /^https?:\/\//i.test(s) || !/%[0-9A-Fa-f]{2}/.test(s)) return s;
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function cleanScalarParam(val) {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? String(val) : null;
  }
  if (typeof val === 'boolean') {
    return String(val);
  }
  if (typeof val === 'string') {
    const trimmed = safeDecodeParam(val.trim());
    if (trimmed && !isUnresolvedBotGhostVar(trimmed)) return trimmed;
  }
  return null;
}

function getCleanParam(val, fallback) {
  return cleanScalarParam(val) ?? cleanScalarParam(fallback);
}

function escapeHtmlServer(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function shouldFailClosedWhenApiKeyUnset() {
  const nodeEnv = String(process.env.NODE_ENV || '').trim().toLowerCase();
  if (nodeEnv === 'test' || String(process.env.ALLOW_UNAUTH_LOCAL_TEST || '').trim() === '1') {
    return false;
  }
  if (Boolean(process.env.RENDER) || String(process.env.REQUIRE_BACKEND_API_KEY || '').trim() === '1') {
    return true;
  }
  const nodeRole = String(process.env.NODE_ROLE || '').trim().toLowerCase();
  if (nodeRole === 'legacy' || nodeRole === 'tuf') {
    return false;
  }
  return nodeEnv === 'production';
}

function isSyntheticBattleAllowed() {
  const nodeEnv = String(process.env.NODE_ENV || '').trim().toLowerCase();
  if (nodeEnv === 'production' || Boolean(process.env.RENDER)) {
    return false;
  }
  if (nodeEnv === 'test' || String(process.env.ALLOW_SYNTHETIC_BATTLE_PAYLOAD || '').trim() === '1') {
    return true;
  }
  return Boolean(process.env.NODE_TEST_CONTEXT) || process.execArgv.includes('--test');
}

function hasValidBackendApiKey(req) {
  const configuredKey = String(process.env.BACKEND_API_KEY || '').trim();
  if (!configuredKey) return false;
  const provided = String(req?.headers?.['x-api-key'] || req?.query?.api_key || '');
  const a = Buffer.from(configuredKey, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Middleware xác thực x-api-key cho các endpoint ghi dữ liệu & nội bộ.
 * Fail-closed (503) khi BACKEND_API_KEY chưa cấu hình ở production/Render/REQUIRE_BACKEND_API_KEY=1.
 */
function requireBackendApiKey(req, res, next) {
  const configuredKey = String(process.env.BACKEND_API_KEY || '').trim();
  if (!configuredKey) {
    if (!shouldFailClosedWhenApiKeyUnset()) return next();
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).json({
      success: false,
      error: 'BACKEND_API_KEY_NOT_CONFIGURED',
      message: 'Máy chủ chưa cấu hình khóa xác thực BACKEND_API_KEY.',
    });
  }

  if (!hasValidBackendApiKey(req)) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(401).json({
      success: false,
      error: 'Unauthorized',
      message: 'Thiếu hoặc sai khóa xác thực x-api-key.',
    });
  }
  return next();
}

export function extractGateUserId(req) {
  const body = req.body || {};
  const candidates = [
    req.params?.userId,
    body.userId,
    body.user_id,
    body.guestUserId,
    body.guest_user_id,
    body.attackerId,
    body.attacker_id,
    body.attacker,
    body.proposerId,
    body.responderId,
    body.leaderId,
    body.senderId,
    req.query?.userId,
    req.query?.user_id,
  ];
  for (const c of candidates) {
    const str = typeof c === 'string'
      ? c
      : (c && typeof c === 'object' ? (c.user_id || c.userId || '') : '');
    const clean = sanitizeUserId(str);
    if (clean) return clean;
  }
  return '';
}

let checkUpdateGateImpl = checkUpdateGate;
export function __setCheckUpdateGateForTest(fn) {
  checkUpdateGateImpl = typeof fn === 'function' ? fn : checkUpdateGate;
}

/**
 * Cổng xác nhận cập nhật v1.2 lần đầu cho 18 lệnh gameplay (không chặn EXP, /wiki, /info, /updates, /profile, /rank, /top).
 */
async function requireUpdateAck(req, res, next) {
  try {
    const uid = extractGateUserId(req);
    if (!uid) return next();
    const gate = await checkUpdateGateImpl(uid);
    if (gate.blocked) {
      return res.status(200).json(gate.payload);
    }
    return next();
  } catch (err) {
    console.warn('[UpdateGate] Check warning:', err.message);
    return next();
  }
}

/**
 * Root directory info endpoint
 */
app.get('/', (req, res) => {
  res.json({
    service: 'SuMi Family Profile & Canvas Backend',
    bot: 'Nhiễm Nhiễm (916469360401453067)',
    owner: 'Fuyumi (757091869183311872)',
    version: `2.5.0-v${LATEST_VERSION}`,
    resolution: {
      profile: `${CANVAS_RENDER_DEFAULTS.profile.width}x${CANVAS_RENDER_DEFAULTS.profile.height}`,
      rank: `${CANVAS_RENDER_DEFAULTS.rank.width}x${CANVAS_RENDER_DEFAULTS.rank.height}`,
      battle: `${CANVAS_RENDER_DEFAULTS.battle_final.width}x${CANVAS_RENDER_DEFAULTS.battle_final.height} (.png/.webp final) & ${CANVAS_RENDER_DEFAULTS.battle_mid.width}x${CANVAS_RENDER_DEFAULTS.battle_mid.height} mid (.webp)`,
      wiki: `${CANVAS_RENDER_DEFAULTS.wiki_cards.width}x${CANVAS_RENDER_DEFAULTS.wiki_cards.height}`,
    },
    endpoints: {
      health: 'GET /health',
      update: 'GET /api/update[/:version]',
      update_ack: 'POST /api/update/ack',
      info: 'GET /api/info/:query',
      info_pet: 'GET /api/info/pet/:petType[.webp|.png|.json]',
      wiki: 'GET /api/wiki[?category=overview|realms|battle|equipment|pets|economy]',
      wiki_catalog: 'GET /api/wiki/catalog',
      wiki_chart_elements: 'GET /api/wiki/chart/elements[.png|.webp]',
      wiki_item: 'GET /api/wiki/item/:itemId[.png|.webp]',
      wiki_pet: 'GET /api/wiki/pet/:petType[.png|.webp]',
      battle_simulate: 'POST /api/battle/simulate',
      battle_report_frame: 'GET /api/battle/report/:battleId/:frame[.webp|.png]',
      battle_logs: 'POST /api/battle/logs',
      battle_logs_render_all: 'POST /api/battle/logs/:battleId/render-all',
      battle_logs_turn_img: 'GET /api/battle/logs/:battleId/turn/:turn.webp',
      battle_report_png: 'GET /api/battle/report/:battleId[.png|.webp]',
      battle_report_stateless_png: 'GET /api/battle/report.png?attacker=...&defender=...',
      battle_render_custom: 'POST /api/battle/render',
      exp_chat: 'POST /api/exp/chat',
      exp_voice: 'POST /api/exp/voice',
      exp_voice_heartbeat: 'POST /api/exp/voice-heartbeat',
      exp_boost: 'GET /api/exp/boost/:userId',
      economy_daily: 'POST /api/economy/daily',
      economy_doiqua: 'POST /api/economy/doiqua',
      economy_roll: 'POST /api/economy/roll',
      economy_autosell: 'GET /api/economy/autosell/:userId | POST /api/economy/autosell',
      economy_gift: 'POST /api/economy/gift',
      roles_cleanup_expired: 'POST /api/roles/cleanup-expired',
      leaderboard: 'GET /api/leaderboard[?type=level|power|wealth|marry|chat|voice|merchant|fishing&limit=10]',
      quest_status: 'GET /api/quest/status/:userId | GET /api/quests/status/:userId',
      quest_claim: 'POST /api/quest/claim',
      quest_claim_weekly: 'POST /api/quest/claim-weekly',
      quest_tower: 'POST /api/quest/tower',
      quest_tower_reset: 'POST /api/quest/tower/reset',
      job_status: 'GET /api/job/status/:userId',
      job_work: 'POST /api/job/work',
      inventory: 'GET /api/inv/:userId[?view=overview|items|pets|roles|resources]',
      frames_list: 'GET /api/frames/:userId[?tab=owned|backgrounds|shop_frames|bond_frames&page=1]',
      equipment_list: 'GET /api/equipment/:userId[?sort=rarity_desc|rarity_asc|equipped&slot=all|weapon|gem|soul|equipped]',
      roles_list: 'GET /api/roles/:userId[?filter=all|equipped|permanent|timed&sort=rarity_desc|duration_desc]',
      roles_convert_targets: 'GET /api/roles/convert-targets/:userId?sourceRoleId=...',
      roles_convert_preview: 'POST /api/roles/convert-preview',
      roles_convert_days: 'POST /api/roles/convert-days',
      roles_toggle_equip: 'POST /api/roles/toggle-equip',
      equip: 'POST /api/equip',
      unequip: 'POST /api/unequip',
      dismantle: 'POST /api/dismantle',
      enchant: 'POST /api/enchant',
      pet_list: 'GET /api/pet/:userId[?sort=power_desc|rarity_desc|rarity_asc|level_desc|star_desc]',
      pet_active: 'POST /api/pet/active',
      pet_upgrade: 'POST /api/pet/upgrade',
      shop_catalog: 'GET /api/shop/catalog[?category=...&page=1]',
      shop_preview: 'POST /api/shop/preview',
      shop_buy: 'POST /api/shop/buy',
      domain_inventory: 'GET /api/domain/inventory/:userId[?view=overview|domain|sense|realm]',
      domain_equip: 'POST /api/domain/equip',
      domain_unequip: 'POST /api/domain/unequip',
      domain_dismantle: 'POST /api/domain/dismantle',
      minigame_coinflip: 'POST /api/minigame/coinflip',
      farm_status: 'GET /api/farm/status/:userId',
      farm_plant: 'POST /api/farm/plant',
      farm_care: 'POST /api/farm/care',
      farm_harvest: 'POST /api/farm/harvest',
      farm_clear: 'POST /api/farm/clear',
      exchange_catalog: 'GET /api/exchange/catalog[?userId=...]',
      exchange_buy: 'POST /api/exchange/buy',
      marry_status: 'GET /api/marry/status/:userId',
      marry_propose: 'POST /api/marry/propose',
      marry_respond: 'POST /api/marry/respond',
      marry_upgrade_ring: 'POST /api/marry/upgrade-ring',
      marry_divorce: 'POST /api/marry/divorce',
      clan_leaderboard: 'GET /api/clan/leaderboard',
      clan_info: 'GET /api/clan/info/:userId',
      clan_create: 'POST /api/clan/create',
      clan_join: 'POST /api/clan/join',
      clan_requests: 'GET /api/clan/requests/:userId',
      clan_approve: 'POST /api/clan/approve',
      clan_leave: 'POST /api/clan/leave',
      clan_kick: 'POST /api/clan/kick',
      clan_donate: 'POST /api/clan/donate',
      clan_upgrade: 'POST /api/clan/upgrade',
      clan_war_declare: 'POST /api/clan/war/declare',
      clan_war_respond: 'POST /api/clan/war/respond',
      clan_war_status: 'GET /api/clan/war/status/:userId',
      profile_png: 'GET /api/profile/:userId[.png|.webp]',
      profile_json: 'GET /api/profile/:userId?format=json',
      profile_render_custom: 'POST /api/profile/render',
      rank_png: 'GET /api/rank/:userId[.png|.webp]',
      rank_json: 'GET /api/rank/:userId?format=json',
      rank_render_custom: 'POST /api/rank/render',
      tienhoa_unique_forge_hub: 'GET /api/tienhoa/unique-forge/hub/:userId',
      tienhoa_unique_forge_execute: 'POST /api/tienhoa/unique-forge/execute',
      tienhoa_unique_forge_reset_card: 'POST /api/tienhoa/unique-forge/reset-card',
      team_tower_hub: 'GET /api/team-tower/hub/:userId',
      team_tower_setup: 'POST /api/team-tower/setup',
      team_tower_auto_fill: 'POST /api/team-tower/auto-fill',
      team_tower_copy_loadouts: 'POST /api/team-tower/copy-loadouts',
      team_tower_challenge: 'POST /api/team-tower/challenge',
      quanli_shift_start: 'POST /api/quanli/shift/start',
      quanli_shift_resolve: 'POST /api/quanli/shift/resolve',
      fishing_hub: 'GET /api/fishing/hub/:userId',
      fishing_records: 'GET /api/fishing/records',
      fishing_gear: 'POST /api/fishing/gear',
      fishing_cast: 'POST /api/fishing/cast',
      fishing_reel: 'POST /api/fishing/reel',
      fishing_boss_fight: 'POST /api/fishing/boss-fight',
      fishing_traps: 'POST /api/fishing/traps',
      fishing_sell: 'POST /api/fishing/sell',
      fishing_shop: 'POST /api/fishing/shop',
      fishing_cook: 'POST /api/fishing/cook',
      fishing_gift_pet: 'POST /api/fishing/gift-pet',
      fishing_aquarium: 'POST /api/fishing/aquarium',
      fishing_pond_hub: 'GET /api/fishing/pond/hub/:userId',
      fishing_pond_unlock: 'POST /api/fishing/pond/unlock',
      fishing_pond_stock: 'POST /api/fishing/pond/stock',
      fishing_pond_feed: 'POST /api/fishing/pond/feed',
      fishing_pond_harvest: 'POST /api/fishing/pond/harvest',
      fishing_pond_clear: 'POST /api/fishing/pond/clear',
      fishing_pond_card: 'GET /api/fishing/pond-card/:userId.webp',
      exchange_fish_hub: 'GET /api/exchange/fish/:userId',
      exchange_fish_sell: 'POST /api/exchange/fish/sell',
      tournament_hub: 'GET /api/tournament/hub/:userId',
      tournament_start: 'POST /api/tournament/start',
      tournament_deck: 'POST /api/tournament/deck',
      tournament_pick: 'POST /api/tournament/pick',
      tournament_reroll: 'POST /api/tournament/reroll',
      tournament_advance: 'POST /api/tournament/advance',
      tournament_cashout: 'POST /api/tournament/cashout',
      uocnguyen_hub: 'GET /api/uocnguyen/hub/:userId',
      uocnguyen_offer: 'POST /api/uocnguyen/offer',
      uocnguyen_claim_bloom: 'POST /api/uocnguyen/claim-bloom',
      uocnguyen_shop_buy: 'POST /api/uocnguyen/shop-buy',
      uocnguyen_equip_title: 'POST /api/uocnguyen/equip-title',
      uocnguyen_donors: 'GET /api/uocnguyen/donors',
      ai_mention: 'POST /api/ai/mention',
      ai_reset_memory: 'POST /api/ai/reset-memory',
    },
  });
});

/**
 * Health check endpoint
 */
app.get('/health', (req, res) => {
  const mem = process.memoryUsage();
  const toMb = (bytes) => Number((Number(bytes || 0) / (1024 * 1024)).toFixed(2));
  const prerender = getPrerenderStatus();
  const bootGitSha = getBootGitSha(PROJECT_ROOT);
  res.setHeader('X-Node-Version', `${LATEST_VERSION}-${bootGitSha}`);
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    status: 'healthy',
    service: 'sumi-profile-backend',
    version: '1.0.0',
    update_version: LATEST_VERSION,
    git_sha: bootGitSha,
    prerender,
    r2: {
      enabled: Boolean(ENABLE_R2_CDN),
      cdnBase: R2_PUBLIC_BASE_URL,
    },
    memory: {
      rss_mb: toMb(mem.rss),
      heap_used_mb: toMb(mem.heapUsed),
      heap_total_mb: toMb(mem.heapTotal),
      external_mb: toMb(mem.external),
      array_buffers_mb: toMb(mem.arrayBuffers),
    },
    caches: {
      images: getImageCacheStats(),
      staticAssets: {
        staticRam: prerender.staticRamEntries,
        uniqueRam: prerender.uniqueRamEntries,
        dynamicRam: prerender.dynamicRamEntries,
      },
      battleLogs: getBattleLogStoreStats(),
      battles: getBattleCacheStats(),
      teamBattles: getTeamBattleCacheStats(),
    },
    uptime: process.uptime(),
    supabase_connected: !!supabase,
    db: getSupabaseHealthMeta(),
    db_sync: getDbSyncStatus(),
    timestamp: new Date().toISOString(),
  });
});

// ============================================================================
// TRỤ CỘT 1: HỆ THỐNG /WIKI, /INFO & /UPDATES
// ============================================================================

app.get(['/api/update', '/api/update/:version'], (req, res) => {
  const ver = getCleanParam(req.params.version || req.query.version, '');
  const page = getCleanParam(req.query.page, '1');
  const result = getChangelogPayload(ver || LATEST_VERSION, page);
  return res.status(result.status || 200).json(result);
});

app.post('/api/update/ack', requireBackendApiKey, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await acknowledgeUpdate(body.userId || body.user_id || '');
    return respondSafe200(res, result, 'Xác Nhận Cập Nhật');
  } catch (err) {
    console.error('[Server] /api/update/ack error:', err);
    return respondSafe200(res, {
      success: false,
      error: 'UPDATE_ACK_FAILED',
      title: `${uiEm('ui_warn')} CHƯA THỂ XÁC NHẬN CẬP NHẬT`,
      message: err.message,
    }, 'Lỗi Xác Nhận Cập Nhật');
  }
});

function buildPetFormRenderData(pet, form = 'base') {
  const cleanForm = String(form || 'base').toLowerCase();
  const evoMeta = pet?.pet_type === 'cuu_vi_hong_ho'
    ? FUYUMI_SUPREME_EVOLUTION
    : (ALL_PET_EVOLUTIONS?.[pet?.pet_type] || null);
  const hnMeta = ALL_V20_HON_NGUYEN_BY_PET?.[pet?.pet_type] || null;
  if (cleanForm === 'hn' && hnMeta) {
    const baseAtk = Math.round(Number(pet.base_atk || 0) * Number(evoMeta?.stat_mult?.atk || 1) * Number(hnMeta.stat_mult?.atk || 1));
    const baseDef = Math.round(Number(pet.base_def || 0) * Number(evoMeta?.stat_mult?.def || 1) * Number(hnMeta.stat_mult?.def || 1));
    const baseSpd = Math.round(Number(pet.base_spd || 0) * Number(evoMeta?.stat_mult?.spd || 1) * Number(hnMeta.stat_mult?.spd || 1));
    const baseHp = Math.round(Number(pet.base_hp || 0) * Number(evoMeta.stat_mult?.hp || 1) * Number(hnMeta.hp_mult || 1));
    const upgradedEvoMeta = evoMeta
      ? { ...evoMeta, ultimate: evoMeta.ultimate ? upgradeHonNguyenUltimateDef(evoMeta.ultimate) : null }
      : null;
    const genesisMeta = getGenesisSkillMeta({ petType: pet.pet_type, isHonNguyen: true, isEvolved: true });
    return {
      ...pet,
      requested_form: 'hn',
      is_evolved: true,
      is_hon_nguyen: true,
      pet_name: hnMeta.hon_nguyen_name,
      rarity: 'Tối Thượng Hồn Nguyên',
      display_rarity_key: 'hon_nguyen',
      evo_data: upgradedEvoMeta,
      genesis: genesisMeta,
      image_file: hnMeta.hn_image_file || evoMeta?.evo_image_file || pet.image_file,
      base_atk: baseAtk,
      base_def: baseDef,
      base_spd: baseSpd,
      base_hp: baseHp,
      base_power: baseAtk * 3 + baseDef * 2 + baseSpd * 2 + 50,
    };
  }
  if (cleanForm === 'evo' && evoMeta) {
    const baseAtk = Math.round(Number(pet.base_atk || 0) * Number(evoMeta.stat_mult?.atk || 1));
    const baseDef = Math.round(Number(pet.base_def || 0) * Number(evoMeta.stat_mult?.def || 1));
    const baseSpd = Math.round(Number(pet.base_spd || 0) * Number(evoMeta.stat_mult?.spd || 1));
    const baseHp = Math.round(Number(pet.base_hp || 0) * Number(evoMeta.stat_mult?.hp || 1));
    return {
      ...pet,
      is_evolved: true,
      pet_name: evoMeta.evolved_name,
      rarity: pet.is_exclusive_fuyumi ? pet.rarity : 'Tối Thượng Chân Thần',
      display_rarity_key: pet.is_exclusive_fuyumi ? 'supreme' : 'evolved_supreme',
      evo_data: evoMeta,
      image_file: evoMeta.evo_image_file || pet.image_file,
      base_atk: baseAtk,
      base_def: baseDef,
      base_spd: baseSpd,
      base_hp: baseHp,
      base_power: baseAtk * 3 + baseDef * 2 + baseSpd * 2 + 50,
    };
  }
  return { ...pet, is_evolved: false, force_base_image: true };
}

function computeUniqueOwnerTag(owner) {
  if (!owner?.user_id) return 'none';
  return `${owner.user_id}${owner.is_hon_nguyen ? '_hn' : owner.is_evolved ? '_evo' : ''}`;
}

app.get('/api/info/pet/:petType', async (req, res) => {
  try {
    const rawParam = String(req.params.petType || '').trim();
    const lower = rawParam.toLowerCase();
    const wantJson = lower.endsWith('.json') || req.query.format === 'json';
    const wantPng = lower.endsWith('.png') || req.query.format === 'png';
    const cleanType = lower.replace(/\.(png|webp|json)$/i, '');

    if (!Object.prototype.hasOwnProperty.call(PET_BY_TYPE, cleanType)) {
      return res.status(404).json({
        success: false,
        error: 'Pet not found',
        message: `Linh Thú '${rawParam}' không tồn tại.`,
      });
    }

    const rawForm = String(req.query.form || 'base').toLowerCase();
    const form = (rawForm === 'evo' || rawForm === 'hn') ? rawForm : 'base';
    const pet = PET_BY_TYPE[cleanType];
    if (wantJson) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.status(200).json({ success: true, form, data: buildPetFormRenderData(pet, form) });
    }

    const fmt = wantPng ? 'png' : 'webp';
    const isUniquePet = Boolean(pet.is_unique || pet.is_exclusive_fuyumi);
    const owner = isUniquePet ? await resolveMythicPetOwner(pet.pet_type) : null;
    const baseRenderPet = buildPetFormRenderData(pet, form);
    const renderPet = owner ? { ...baseRenderPet, current_owner: owner } : baseRenderPet;
    const useDynamicCache = isUniquePet || form === 'evo' || form === 'hn';
    const imgBuffer = useDynamicCache
      ? await getCachedUniquePetCard(renderPet, fmt)
      : await getStaticPetCardBuffer(renderPet, fmt);
    const actualOwnTag = computeUniqueOwnerTag(owner);
    const cacheable = !isUniquePet || (req.query.own !== undefined && String(req.query.own) === actualOwnTag);
    res.setHeader('Content-Type', fmt === 'png' ? 'image/png' : 'image/webp');
    res.setHeader('Content-Length', imgBuffer.length);
    res.setHeader(
      'Cache-Control',
      cacheable ? 'public, max-age=1800' : 'no-cache, max-age=0, must-revalidate',
    );
    return res.end(imgBuffer);
  } catch (err) {
    console.error('[Server] Lỗi tra cứu /api/info/pet:', err);
    return res.status(500).json({ success: false, error: 'INFO_PET_FAILED', message: err.message });
  }
});

app.get('/api/info/:query', async (req, res) => {
  try {
    const q = getCleanParam(req.params.query, '');
    const requesterId = sanitizeUserId(req.query.requesterId || req.query.userId || '');
    const form = getCleanParam(req.query.form, '');
    const result = await lookupInfoWithLiveOwner(q || '', { requesterId, form });
    res.setHeader('Cache-Control', 'no-cache, max-age=0, must-revalidate');
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/info error:', err);
    return res.status(500).json({ success: false, error: 'INFO_FAILED', message: err.message });
  }
});

app.get('/api/wiki', (req, res) => {
  try {
    const rawCategory = req.query.category || req.query.cat || null;
    const rawPage = req.query.page || 1;
    const rawSubhub = req.query.subhub || null;
    const wikiResult = getWikiData(rawCategory, rawPage, rawSubhub);

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');

    if (!wikiResult.success) {
      return res.status(404).json(wikiResult);
    }

    return res.status(200).json(wikiResult);
  } catch (err) {
    console.error('[Server] Lỗi khi xử lý yêu cầu Wiki:', err);
    return res.status(500).json({
      success: false,
      error: 'Internal Server Error',
      message: 'Đã xảy ra lỗi nội bộ khi truy vấn cẩm nang tu tiên.',
      details: err.message,
    });
  }
});

app.get('/api/wiki/catalog', (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300');
  return res.status(200).json(getWikiCatalogSummary());
});

let liveOwnersCache = { expiresAt: 0, payload: null };
app.get('/api/wiki/live-owners', async (_req, res) => {
  try {
    if (liveOwnersCache.payload && liveOwnersCache.expiresAt > Date.now()) {
      return res.status(200).json(liveOwnersCache.payload);
    }
    const { data: topUsers } = await supabase
      .from('users')
      .select('user_id, username, level, power_score')
      .not('user_id', 'in', `(${[...EXCLUDED_LEADERBOARD_IDS].join(',')})`)
      .order('power_score', { ascending: false })
      .limit(50);
    const [{ data: uPets }, { data: uEquips }] = await Promise.all([
      supabase.from('user_pets').select('pet_type, user_id').eq('is_unique', true),
      supabase.from('user_pet_items').select('item_id, user_id').eq('is_unique', true),
    ]);
    const uniquePetOwners = Object.fromEntries((uPets || []).map((r) => [r.pet_type, r.user_id]));
    const uniqueEquipOwners = Object.fromEntries((uEquips || []).map((r) => [r.item_id, r.user_id]));
    const payload = { ok: true, cachedAt: new Date().toISOString(), top50: topUsers || [], uniquePetOwners, uniqueEquipOwners };
    liveOwnersCache = { expiresAt: Date.now() + 5 * 60 * 1000, payload };
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.status(200).json(payload);
  } catch (err) {
    return res.status(200).json({ ok: false, top50: [], error: err.message });
  }
});

app.get('/api/wiki/unique-owners', async (req, res) => {
  applyExpressWikiCors(req, res);
  try {
    const payload = await getPublicUniqueOwnersMap();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=60');
    return res.status(200).json(payload);
  } catch (err) {
    console.error('[Server] /api/wiki/unique-owners error:', err);
    return res.status(500).json({ ok: false, error: 'UNIQUE_OWNERS_FAILED', message: 'Không thể tải danh sách chủ sở hữu Độc Nhất.' });
  }
});

app.get('/api/quanli/live-meta', (req, res) => {
  applyExpressWikiCors(req, res);
  try {
    const meta = getQuanliLiveMeta();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=30');
    return res.status(200).json(meta);
  } catch (err) {
    console.error('[Server] /api/quanli/live-meta error:', err);
    return res.status(500).json({ ok: false, error: 'QUANLI_LIVE_META_FAILED', message: 'Không thể tải trạng thái mùa Phố Thương Mại.' });
  }
});

app.all(['/api/wiki/me', '/api/wiki/me/*'], (req, res, next) => {
  applyExpressWikiCors(req, res);
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'OPTIONS') {
    return res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED_READ_ONLY' });
  }
  if (req.path !== '/api/wiki/me') {
    return res.status(404).json({ ok: false, error: 'NOT_FOUND' });
  }
  return next();
});

app.get('/api/wiki/me', async (req, res) => {
  applyExpressWikiCors(req, res);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  try {
    const edgeSecret = String(process.env.ROUTER_ADMIN_SECRET || '').trim();
    const edgeAuth = verifyWikiEdgeAuthHeaders(req.headers, edgeSecret);

    let targetUserId = edgeAuth.ok ? edgeAuth.userId : '';
    let discordMeta = edgeAuth.ok
      ? { username: edgeAuth.username, globalName: edgeAuth.globalName, avatar: edgeAuth.avatar }
      : {};

    if (!edgeAuth.ok) {
      const configuredKey = String(process.env.BACKEND_API_KEY || '').trim();
      const providedKey = String(req.headers['x-api-key'] || '').trim();
      if (providedKey) {
        let apiKeyValid = false;
        if (configuredKey) {
          const a = Buffer.from(configuredKey, 'utf8');
          const b = Buffer.from(providedKey, 'utf8');
          apiKeyValid = a.length === b.length && crypto.timingSafeEqual(a, b);
        }
        if (!apiKeyValid) {
          return res.status(401).json({ ok: false, error: 'INVALID_API_KEY', reason: 'INVALID_API_KEY' });
        }
        const rawQueryId = String(req.query.user_id || req.query.userId || '').trim();
        const cleanQueryId = sanitizeUserId(rawQueryId);
        if (!cleanQueryId || !/^\d{17,20}$/.test(cleanQueryId)) {
          return res.status(400).json({ ok: false, error: 'INVALID_USER_ID', reason: 'INVALID_USER_ID' });
        }
        targetUserId = cleanQueryId;
      }
    }

    if (!targetUserId) {
      return res.status(401).json({ ok: false, error: 'UNAUTHORIZED', reason: edgeAuth.error || 'UNAUTHENTICATED' });
    }

    const snapshot = await getWikiMeSnapshot(targetUserId, discordMeta);
    return res.status(snapshot?.status || 200).json(snapshot);
  } catch (err) {
    console.error('[Server] /api/wiki/me error:', err);
    return res.status(500).json({ ok: false, error: 'WIKI_ME_FAILED', message: 'Không thể đồng bộ dữ liệu Tiên Phủ lúc này.' });
  }
});

app.get('/api/wiki/domain/:entityId', async (req, res) => {
  try {
    const rawParam = String(req.params.entityId || '');
    const result = await getWikiDomainDetail(rawParam);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    if (!result.success) {
      return res.status(404).json(result);
    }
    return res.status(200).json(result);
  } catch (err) {
    console.error('[Server] Lỗi tra cứu chi tiết Linh Vực:', err);
    return res.status(500).json({ success: false, error: 'Internal Server Error', message: err.message });
  }
});

app.get('/api/wiki/dongphu/:entityId', (req, res) => {
  try {
    const rawParam = String(req.params.entityId || '');
    const result = getWikiDongPhuDetail(rawParam);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    if (!result.success) {
      return res.status(404).json(result);
    }
    return res.status(200).json(result);
  } catch (err) {
    console.error('[Server] Lỗi tra cứu chi tiết Động Phủ Wiki:', err);
    return res.status(500).json({ success: false, error: 'Internal Server Error', message: err.message });
  }
});

app.get(['/api/wiki/chart/elements.png', '/api/wiki/chart/elements.webp', '/api/wiki/chart/elements'], async (req, res) => {
  try {
    const isWebp = req.path.toLowerCase().endsWith('.webp') || req.query.format === 'webp';
    const imgBuffer = await getStaticElementChartBuffer(isWebp ? 'webp' : 'png');
    res.setHeader('Content-Type', isWebp ? 'image/webp' : 'image/png');
    res.setHeader('Content-Length', imgBuffer.length);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.end(imgBuffer);
  } catch (err) {
    console.error('[Server] Lỗi kết xuất sơ đồ Ngũ Hành:', err);
    return res.status(500).json({ success: false, error: 'Lỗi kết xuất sơ đồ Ngũ Hành', message: err.message });
  }
});

app.get('/api/wiki/item/:itemId', async (req, res) => {
  try {
    const rawParam = String(req.params.itemId || '');
    const wantWebp = rawParam.toLowerCase().endsWith('.webp') || req.query.format === 'webp';
    const wantPng = rawParam.toLowerCase().endsWith('.png') || req.query.format === 'png';
    const wantImg = wantWebp || wantPng;
    const detail = await getWikiItemDetail(rawParam, { form: req.query.form });

    if (!detail.success) {
      return res.status(404).json(detail);
    }

    if (wantImg) {
      const fmt = wantWebp ? 'webp' : 'png';
      const isUniqueItem = Boolean(detail.data?.is_unique);
      const isUniqueOrEvo = Boolean(isUniqueItem || detail.data?.is_evolved);
      const imgBuffer = isUniqueOrEvo
        ? await getCachedUniqueItemCard(detail.data, fmt)
        : await getStaticNonUniqueItemCardBuffer(detail.data, fmt);
      const actualOwnTag = computeUniqueOwnerTag(detail.data?.current_owner);
      const cacheable = !isUniqueItem || (req.query.own !== undefined && String(req.query.own) === actualOwnTag);
      res.setHeader('Content-Type', wantWebp ? 'image/webp' : 'image/png');
      res.setHeader('Content-Length', imgBuffer.length);
      res.setHeader(
        'Cache-Control',
        cacheable ? 'public, max-age=1800' : 'no-cache, max-age=0, must-revalidate',
      );
      return res.end(imgBuffer);
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', (detail.data?.is_unique || detail.data?.is_evolved) ? 'no-cache, max-age=0, must-revalidate' : 'public, max-age=300');
    return res.status(200).json(detail);
  } catch (err) {
    console.error('[Server] Lỗi tra cứu Wiki Trang Bị:', err);
    return res.status(500).json({ success: false, error: 'Internal Server Error', message: err.message });
  }
});

app.get('/api/wiki/pet/:petType', async (req, res) => {
  try {
    const rawParam = String(req.params.petType || '');
    const wantWebp = rawParam.toLowerCase().endsWith('.webp') || req.query.format === 'webp';
    const wantPng = rawParam.toLowerCase().endsWith('.png') || req.query.format === 'png';
    const wantImg = wantWebp || wantPng;
    const detail = await getWikiPetDetail(rawParam, { form: req.query.form });

    if (!detail.success) {
      return res.status(404).json(detail);
    }

    if (wantImg) {
      const fmt = wantWebp ? 'webp' : 'png';
      const reqForm = String(req.query.form || '').toLowerCase();
      const petRenderData = reqForm === 'base'
        ? { ...detail.data, is_evolved: false, is_hon_nguyen: false, force_base_image: true }
        : detail.data;
      const isUniquePet = Boolean(petRenderData?.is_unique || petRenderData?.is_exclusive_fuyumi);
      const useDynamicPetCard = Boolean(isUniquePet || reqForm === 'evo' || reqForm === 'hn');
      const owner = petRenderData?.current_owner
        || (petRenderData?.is_exclusive_fuyumi ? await resolveMythicPetOwner(petRenderData.pet_type) : null);
      const imgBuffer = useDynamicPetCard
        ? await getCachedUniquePetCard(owner ? { ...petRenderData, current_owner: owner } : petRenderData, fmt)
        : await getStaticPetCardBuffer(petRenderData, fmt);
      const actualOwnTag = computeUniqueOwnerTag(owner);
      const cacheable = !isUniquePet || (req.query.own !== undefined && String(req.query.own) === actualOwnTag);
      res.setHeader('Content-Type', wantWebp ? 'image/webp' : 'image/png');
      res.setHeader('Content-Length', imgBuffer.length);
      res.setHeader(
        'Cache-Control',
        cacheable ? 'public, max-age=1800' : 'no-cache, max-age=0, must-revalidate',
      );
      return res.end(imgBuffer);
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', detail.data?.is_unique ? 'no-cache, max-age=0, must-revalidate' : 'public, max-age=300');
    return res.status(200).json(detail);
  } catch (err) {
    console.error('[Server] Lỗi tra cứu Wiki Linh Thú:', err);
    return res.status(500).json({ success: false, error: 'Internal Server Error', message: err.message });
  }
});

// ============================================================================
// TRỤ CỘT 2: CỘNG EXP CHAT & VOICE THỰC TẾ VÀO SUPABASE
// ============================================================================

app.post('/api/exp/chat', requireBackendApiKey, async (req, res) => {
  try {
    const result = await grantChatExp(req.body || {});
    const status = result.status || (result.success ? 200 : 400);
    return res.status(status).json(result);
  } catch (err) {
    console.error('[Server] Lỗi xử lý /api/exp/chat:', err);
    return res.status(500).json({ success: false, error: 'Internal Server Error', message: err.message });
  }
});

app.post('/api/exp/voice', requireBackendApiKey, async (req, res) => {
  try {
    const result = await handleVoiceExp(req.body || {});
    const status = result.status || (result.success ? 200 : 400);
    return res.status(status).json(result);
  } catch (err) {
    console.error('[Server] Lỗi xử lý /api/exp/voice:', err);
    return res.status(500).json({ success: false, error: 'Internal Server Error', message: err.message });
  }
});

app.post('/api/exp/voice-heartbeat', requireBackendApiKey, async (req, res) => {
  try {
    const [result] = await Promise.all([
      processVoiceHeartbeat(),
      cleanupExpiredBattleLogs().catch(() => null),
    ]);
    return res.status(200).json(result);
  } catch (err) {
    console.error('[Server] Lỗi xử lý /api/exp/voice-heartbeat:', err);
    return res.status(500).json({ success: false, error: 'VOICE_HEARTBEAT_FAILED', message: err.message });
  }
});

async function handleExpBoostReq(req, res) {
  try {
    const targetUserId = getCleanParam(req.params.userId) || getCleanParam(req.query.userId);
    const fallbackUserId = getCleanParam(req.query.fallbackUserId);
    const fallbackName = getCleanParam(req.query.fallbackName) || getCleanParam(req.query.username);
    const result = await getUserExpBoostSummary(targetUserId || fallbackUserId, {
      fallbackUserId,
      fallbackName,
    });
    return res.status(result.status || 200).json(result);
  } catch (err) {
    console.error('[Server] Lỗi xử lý /api/exp/boost:', err);
    return res.status(500).json({
      success: false,
      error: 'EXP_BOOST_FAILED',
      title: `${uiEm('ui_warn')} LỖI TRA CỨU EXP BOOST`,
      description: sanitizePublicErrorMessage(err.message),
    });
  }
}

app.get('/api/exp/boost', handleExpBoostReq);
app.get('/api/exp/boost/:userId', handleExpBoostReq);
app.get('/api/buff', handleExpBoostReq);
app.get('/api/buff/:userId', handleExpBoostReq);

// ============================================================================
// TRỤ CỘT 3: ĐẤU TRƯỜNG /BATTLE 1V1 & PvE TỰ DO
// ============================================================================

app.post('/api/battle/simulate', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const { attackerId, defenderId, attacker, defender, options } = req.body || {};

    const actId = attackerId || req.body?.attacker_id || attacker;
    const defId = defenderId || req.body?.defender_id || defender;
    const reqMode = getCleanParam(req.body?.mode, '')?.toLowerCase() || '';
    const isFreePve = reqMode === 'pve_free' || String(defId || '').trim().toLowerCase() === 'pve_free';

    if (!actId || (!defId && !isFreePve)) {
      return res.status(400).json({
        success: false,
        error: 'Bad Request',
        message: 'Thiếu thông tin người tấn công (attackerId) hoặc người phòng thủ (defenderId).',
      });
    }

    const allowSynthetic = isSyntheticBattleAllowed();
    const isTrustedCaller = allowSynthetic || hasValidBackendApiKey(req);
    const hasSyntheticObject =
      (typeof actId !== 'string' && typeof actId !== 'number')
      || (!isFreePve && typeof defId !== 'string' && typeof defId !== 'number');

    if (hasSyntheticObject && !allowSynthetic) {
      return res.status(400).json({
        success: false,
        error: 'INVALID_COMBATANT_ID',
        message: 'attackerId và defenderId phải là ID người dùng hợp lệ.',
      });
    }

    const cleanAttackerId = (typeof actId === 'string' || typeof actId === 'number')
      ? sanitizeUserId(String(actId))
      : actId;
    const cleanDefenderId = isFreePve
      ? 'pve_free'
      : ((typeof defId === 'string' || typeof defId === 'number') ? sanitizeUserId(String(defId)) : defId);

    if (!cleanAttackerId || (!cleanDefenderId && !isFreePve)) {
      return res.status(400).json({
        success: false,
        error: 'INVALID_COMBATANT_ID',
        message: 'ID người tấn công hoặc phòng thủ không hợp lệ.',
      });
    }

    const channelId = getCleanParam(req.body?.channelId || req.body?.channel_id, null);
    const resolvedMode = isFreePve ? 'pve_free' : 'pvp';
    const safeRawOptions = options && typeof options === 'object' && !Array.isArray(options) ? options : {};
    const rawMaxTurns = Number(safeRawOptions.maxTurns);
    const sanitizedOptions = {};
    if (Number.isFinite(rawMaxTurns) && rawMaxTurns > 0) {
      sanitizedOptions.maxTurns = Math.min(60, Math.floor(rawMaxTurns));
    }
    if (safeRawOptions.seed !== undefined && Number.isFinite(Number(safeRawOptions.seed))) {
      sanitizedOptions.seed = Number(safeRawOptions.seed);
    }
    if (safeRawOptions.preRender !== undefined) {
      sanitizedOptions.preRender = Boolean(safeRawOptions.preRender);
    }

    const applyRewards = isTrustedCaller && req.body?.applyRewards !== undefined
      ? Boolean(req.body.applyRewards)
      : (isFreePve || reqMode === 'pvp');
    const rawEnforce = req.body?.enforceCooldown ?? safeRawOptions.enforceCooldown;
    const enforceCooldown = isTrustedCaller && rawEnforce !== undefined
      ? Boolean(rawEnforce)
      : true;

    const mergedOptions = {
      ...sanitizedOptions,
      ...(channelId ? { channelId } : {}),
      mode: resolvedMode,
      applyRewards,
      enforceCooldown,
    };

    const battleResult = await simulateBattle(cleanAttackerId, cleanDefenderId, mergedOptions);

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.status(battleResult.status || 200).json(battleResult);
  } catch (err) {
    console.error('[Server] Lỗi khi xử lý mô phỏng chiến đấu:', err);
    return res.status(500).json({
      success: false,
      error: 'Internal Server Error',
      message: 'Đã xảy ra lỗi nội bộ trong quá trình mô phỏng trận chiến.',
      details: err.message,
    });
  }
});

app.post('/api/battle/test-build', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const userId = getCleanParam(req.body?.userId || req.body?.user_id, '');
    const slotA = getCleanParam(req.body?.slotA ?? req.body?.slot_a ?? req.body?.bo_1, '1');
    const slotB = getCleanParam(req.body?.slotB ?? req.body?.slot_b ?? req.body?.bo_2, '2');
    const mode = getCleanParam(req.body?.mode || req.body?.che_do, 'single');
    const channelId = getCleanParam(req.body?.channelId || req.body?.channel_id, null);
    const username = getCleanParam(req.body?.username, null);

    if (!userId) {
      return res.status(400).json({
        success: false,
        message: 'Thiếu ID người dùng (userId).',
      });
    }

    const result = await runBuildTest(userId, { slotA, slotB, mode, channelId, username });
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.status(result.status || 200).json(result);
  } catch (err) {
    console.error('[Server] Lỗi /api/battle/test-build:', err);
    return res.status(500).json({
      success: false,
      message: 'Đã xảy ra lỗi khi mô phỏng đấu thử bộ trang bị.',
      details: err.message,
    });
  }
});

app.get(['/api/battle/report.png', '/api/battle/report.webp'], async (req, res) => {
  try {
    const actId = sanitizeUserId(req.query.attacker || req.query.attackerId || '');
    const defId = sanitizeUserId(req.query.defender || req.query.defenderId || '');
    if (!actId || !defId) {
      return res.status(400).json({
        success: false,
        error: 'Bad Request',
        message: 'Cần truyền query attacker và defender để xuất ảnh chiến báo.',
      });
    }
    const rawMaxTurns = Number(req.query.maxTurns);
    const maxTurns = Number.isFinite(rawMaxTurns) && rawMaxTurns > 0
      ? Math.min(60, Math.floor(rawMaxTurns))
      : 60;
    const seed = req.query.seed !== undefined ? Number(req.query.seed) : undefined;
    const isWebp = req.path.toLowerCase().endsWith('.webp') || req.query.format === 'webp';
    const battleResult = await simulateBattle(actId, defId, {
      maxTurns,
      ...(Number.isFinite(seed) ? { seed } : {}),
      preRender: false,
      applyRewards: false,
      skipQuestTracking: true,
      skipClanWar: true,
      saveBattleLog: false,
      enforceCooldown: false,
    });
    const imgBuffer = await renderBattleCard(battleResult, { format: isWebp ? 'webp' : 'png', explicitScale: 1.8 });
    res.setHeader('Content-Type', isWebp ? 'image/webp' : 'image/png');
    res.setHeader('Content-Length', imgBuffer.length);
    res.setHeader('Cache-Control', 'no-cache');
    return res.end(imgBuffer);
  } catch (err) {
    console.error('[Server] Lỗi kết xuất ảnh chiến báo stateless:', err);
    return res.status(500).json({ success: false, error: 'Lỗi kết xuất ảnh chiến báo', message: err.message });
  }
});

function getCurrentBetLockSeconds() {
  const raw = getRuntimeConfig('bet')?.cooldownSeconds;
  const n = Number(raw);
  return raw !== null && raw !== undefined && Number.isFinite(n) && n >= 0 ? n : BET_LOCK_SECONDS;
}

function getBetBattleLockState(battleId) {
  const m = /^bet_(\d+)$/i.exec(String(battleId || '').trim());
  if (!m) return { isBet: false, locked: false, epoch: null, curEp: null, remainingSec: 0 };
  const ep = Number(m[1]);
  const { epoch: curEp, remainingSec } = getBetEpochInfo();
  const lockSec = getCurrentBetLockSeconds();
  const locked = ep > curEp || (ep === curEp && remainingSec > lockSec);
  return { isBet: true, locked, epoch: ep, curEp, remainingSec };
}

function respondBetLocked(res, lockState) {
  const msg = `Phiên cược #${lockState.epoch} đang mở, kết quả được bảo mật tới khi đóng sổ!`;
  return res.status(403).json({
    success: false,
    locked: true,
    epoch: lockState.epoch,
    remainingSec: lockState.remainingSec,
    title: `${uiEm('ui_warn')} PHIÊN CƯỢC ĐANG BẢO MẬT`,
    description: msg,
    message: msg,
    webLogUrl: 'https://wiki.thodong.com/',
  });
}

app.post('/api/battle/logs', requireBackendApiKey, async (req, res) => {
  try {
    const battleId = getCleanParam(req.body?.battleId || req.body?.battle_id, null);
    const lockState = getBetBattleLockState(battleId);
    if (lockState.locked) return respondBetLocked(res, lockState);
    const channelId = getCleanParam(req.body?.channelId || req.body?.channel_id, null);
    const rawUser = getCleanParam(req.body?.userId || req.body?.user_id, null);
    const userId = rawUser ? sanitizeUserId(rawUser) : null;
    const payload = await getBattleLogPayload({ battleId, channelId, userId });
    return res.status(200).json(payload);
  } catch (err) {
    console.error('[Server] Lỗi tra cứu nhật ký trận đấu:', err);
    const safeMsg = sanitizePublicErrorMessage(err?.message || 'Không thể tải nhật ký trận đấu lúc này.');
    return res.status(500).json({
      success: false,
      error: 'Lỗi tra cứu nhật ký trận đấu',
      title: `${uiEm('ui_warn')} KHÔNG THỂ TẢI NHẬT KÝ TRẬN ĐẤU`,
      description: safeMsg,
      message: safeMsg,
      webLogUrl: 'https://wiki.thodong.com/',
    });
  }
});

app.get('/api/battle/logs', async (req, res) => {
  try {
    const battleId = getCleanParam(req.query.battleId || req.query.battle_id, null);
    const lockState = getBetBattleLockState(battleId);
    if (lockState.locked) return respondBetLocked(res, lockState);
    const channelId = getCleanParam(req.query.channelId || req.query.channel_id, null);
    const rawUser = getCleanParam(req.query.userId || req.query.user_id, null);
    const userId = rawUser ? sanitizeUserId(rawUser) : null;
    if (String(req.query.format || '').toLowerCase() === 'html' && battleId) {
      const rendered = await renderBattleLogHtml(battleId);
      res.set('Content-Type', 'text/html; charset=utf-8');
      return res.status(200).send(rendered.html);
    }
    const payload = await getBattleLogPayload({ battleId, channelId, userId });
    return res.status(200).json(payload);
  } catch (err) {
    console.error('[Server] Lỗi tra cứu nhật ký trận đấu:', err);
    const safeMsg = sanitizePublicErrorMessage(err?.message || 'Không thể tải nhật ký trận đấu lúc này.');
    return res.status(500).json({
      success: false,
      error: 'Lỗi tra cứu nhật ký trận đấu',
      title: `${uiEm('ui_warn')} KHÔNG THỂ TẢI NHẬT KÝ TRẬN ĐẤU`,
      description: safeMsg,
      message: safeMsg,
      webLogUrl: 'https://wiki.thodong.com/',
    });
  }
});

app.post('/api/battle/logs/:battleId/render-all', async (req, res) => {
  try {
    const battleId = String(req.params.battleId || '').trim();
    const lockState = getBetBattleLockState(battleId);
    if (lockState.locked) return respondBetLocked(res, lockState);
    const out = await renderAllBattleTurnsOnDemand(battleId);
    return res.status(out.found ? 200 : 404).json(out);
  } catch (err) {
    console.error('[Server] Lỗi render full hiệp on-demand:', err);
    return res.status(500).json({ success: false, error: 'RENDER_ALL_TURNS_FAILED', message: err.message });
  }
});

app.get('/api/battle/logs/:battleId/turn/:turnSpec', async (req, res) => {
  try {
    const battleId = String(req.params.battleId || '').trim();
    const lockState = getBetBattleLockState(battleId);
    if (lockState.locked) return respondBetLocked(res, lockState);
    const rawTurn = String(req.params.turnSpec || '').replace(/\.(webp|png)$/i, '').trim();
    const turnNum = Math.max(0, parseInt(rawTurn, 10) || 0);
    const imgBuffer = await renderSingleBattleTurnOnDemand(battleId, turnNum);
    if (!imgBuffer) {
      return res.status(404).json({ success: false, error: 'TURN_NOT_FOUND', message: 'Không tìm thấy hiệp đấu hoặc đã hết hạn lưu 6 giờ.' });
    }
    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('Content-Length', imgBuffer.length);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.end(imgBuffer);
  } catch (err) {
    console.error('[Server] Lỗi render turn 1v1 on-demand:', err);
    return res.status(500).json({ success: false, error: 'TURN_RENDER_FAILED', message: err.message });
  }
});

app.get(['/api/battle/logs/:battleId/view', '/api/battle/logs/:battleId', '/battle/logs/:battleId'], async (req, res) => {
  try {
    const battleId = String(req.params.battleId || '').trim();
    const betMatch = /^bet_(\d+)$/i.exec(battleId);
    if (betMatch) {
      const ep = Number(betMatch[1]);
      const { epoch: curEp, remainingSec } = getBetEpochInfo();
      const lockSec = getCurrentBetLockSeconds();
      if (ep > curEp || (ep === curEp && remainingSec > lockSec)) {
        if (String(req.query.format || '').toLowerCase() === 'json') {
          return res.status(200).json({ success: true, locked: true, phase: 'betting', epoch: ep, remainingSec });
        }
        if (ep > curEp) {
          return res.status(200).send('<html><body style="background:#0f172a;color:#e2e8f0;font-family:sans-serif;padding:32px;text-align:center;"><h2>Phiên cược #' + ep + ' chưa mở!</h2><p>Vui lòng quay lại khi phiên bắt đầu.</p></body></html>');
        }
        const preview = await buildBetPreviewResult(ep);
        const lockInSec = Math.max(0, remainingSec - lockSec);
        const html = renderPreBattleLoadoutHtml(preview?.battleResult, {
          title: `Soi Cửa Phiên Cược #${ep}`,
          subtitle: `${preview?.battleResult?.combatants?.attacker?.name || 'Cửa A'} vs ${preview?.battleResult?.combatants?.defender?.name || 'Cửa B'}`,
          badgeText: `Phiên #${ep} • Đang Mở Cược`,
          statusBanner: 'Chế độ soi Full HAX & Trang Bị trước trận. Kết quả và diễn biến trận đấu được mở khóa khi đóng sổ cược (sau đó chờ 30s mới qua trận tiếp theo)!',
          previewImageUrl: `/api/bet/card/${ep}.webp?p=betting`,
          countdownSec: lockInSec,
          themeAccent: '#8b5cf6',
        });
        res.set('Content-Type', 'text/html; charset=utf-8');
        res.set('Cache-Control', 'no-cache');
        return res.status(200).send(html);
      }
      await resolveBetBattle(ep);
    }
    if (String(req.query.format || '').toLowerCase() === 'json') {
      const payload = await getBattleLogPayload({ battleId });
      return res.status(200).json(payload);
    }
    const rendered = await renderBattleLogHtml(battleId);
    res.set('Content-Type', 'text/html; charset=utf-8');
    res.set('Cache-Control', 'public, max-age=300');
    return res.status(200).send(rendered.html);
  } catch (err) {
    console.error('[Server] Lỗi render HTML nhật ký trận đấu:', err);
    return res.status(500).send('Lỗi hiển thị nhật ký trận đấu.');
  }
});

app.get('/api/battle/report/:battleId/:frameSpec', async (req, res) => {
  try {
    const cleanId = String(req.params.battleId || '').trim();
    const lockState = getBetBattleLockState(cleanId);
    if (lockState.locked) return respondBetLocked(res, lockState);
    const rawSpec = String(req.params.frameSpec || '').trim().toLowerCase();
    const cached = await loadBattleReport(cleanId);
    if (!cached) {
      return res.status(404).json({
        success: false,
        error: 'Battle report not found',
        message: `Không tìm thấy chiến báo '${cleanId}' hoặc chiến báo đã hết hạn.`,
      });
    }

    const isWebp = rawSpec.endsWith('.webp') || req.query.format === 'webp';
    const baseSpec = rawSpec.replace(/\.(png|webp)$/i, '');
    const frameIndex = baseSpec === 'final'
      ? (cached.framesMeta?.[cached.framesMeta.length - 1]?.index || 1)
      : (parseInt(baseSpec, 10) || 1);

    if (isWebp) {
      const ramBuf = getCachedBattleFrame(cleanId, frameIndex);
      if (ramBuf) {
        res.setHeader('Content-Type', 'image/webp');
        res.setHeader('Content-Length', ramBuf.length);
        res.setHeader('Cache-Control', 'public, max-age=300');
        return res.end(ramBuf);
      }
    }

    const frameMeta = getBattleFrameMeta(cleanId, frameIndex, cached);
    const frameTarget = frameMeta && !frameMeta.isFinal ? 'battle_mid' : 'battle_final';
    const imgBuffer = await renderBattleCardQueued(`battle:${cleanId}:${frameIndex}:${isWebp ? 'webp' : 'png'}`, cached, {
      renderTarget: frameTarget,
      format: isWebp ? 'webp' : 'png',
      frame: frameMeta,
    });
    if (isWebp) {
      setCachedBattleFrame(cleanId, frameIndex, imgBuffer);
    }

    res.setHeader('Content-Type', isWebp ? 'image/webp' : 'image/png');
    res.setHeader('Content-Length', imgBuffer.length);
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.end(imgBuffer);
  } catch (err) {
    console.error('[Server] Lỗi kết xuất frame chiến báo:', err);
    return res.status(500).json({ success: false, error: 'Lỗi kết xuất frame chiến báo', message: err.message });
  }
});

app.get('/api/battle/report/:battleId', async (req, res) => {
  try {
    const rawParam = String(req.params.battleId || '');
    const isWebp = rawParam.toLowerCase().endsWith('.webp') || req.query.format === 'webp';
    const cleanId = rawParam.replace(/\.(png|webp)$/i, '').trim();
    const lockState = getBetBattleLockState(cleanId);
    if (lockState.locked) return respondBetLocked(res, lockState);
    const cached = await loadBattleReport(cleanId);
    if (!cached) {
      return res.status(404).json({
        success: false,
        error: 'Battle report not found',
        message: `Không tìm thấy chiến báo '${cleanId}' hoặc chiến báo đã hết hạn.`,
      });
    }

    const isFast = req.query.q === 'fast';
    const finalMeta = cached.framesMeta?.length ? cached.framesMeta[cached.framesMeta.length - 1] : null;
    const cacheSlot = isFast ? 'fast' : (finalMeta?.index || 'default');
    if (isWebp) {
      const ramBuf = getCachedBattleFrame(cleanId, cacheSlot);
      if (ramBuf) {
        res.setHeader('Content-Type', 'image/webp');
        res.setHeader('Content-Length', ramBuf.length);
        res.setHeader('Cache-Control', 'public, max-age=300');
        return res.end(ramBuf);
      }
    }

    const imgBuffer = await renderBattleCardQueued(`battle:${cleanId}:${cacheSlot}:${isWebp ? 'webp' : 'png'}`, cached, {
      renderTarget: isFast ? 'dungeon_card' : 'battle_final',
      format: isWebp ? 'webp' : 'png',
      frame: isFast ? null : finalMeta,
    });
    if (isWebp && imgBuffer) {
      setCachedBattleFrame(cleanId, cacheSlot, imgBuffer);
    }
    res.setHeader('Content-Type', isWebp ? 'image/webp' : 'image/png');
    res.setHeader('Content-Length', imgBuffer.length);
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.end(imgBuffer);
  } catch (err) {
    console.error('[Server] Lỗi kết xuất ảnh chiến báo theo battleId:', err);
    return res.status(500).json({ success: false, error: 'Lỗi kết xuất ảnh chiến báo', message: err.message });
  }
});

app.post('/api/battle/render', async (req, res) => {
  try {
    const pngBuffer = await renderBattleCard(req.body || {});
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Content-Length', pngBuffer.length);
    return res.end(pngBuffer);
  } catch (err) {
    console.error('[Server] Lỗi kết xuất ảnh chiến báo tùy biến:', err);
    return res.status(500).json({ success: false, error: 'Lỗi kết xuất ảnh chiến báo', message: err.message });
  }
});

// ============================================================================
// TRỤ CỘT 4: THẺ /PROFILE (1500x750) & /RANK (2000x410)
// ============================================================================

app.get('/api/profile/:userId', async (req, res) => {
  const rawUserId = req.params.userId || req.query.user_id || req.query.userId || req.query.user || req.query.fallback_id || '';
  let cleanUserId = sanitizeUserId(rawUserId);
  const fallbackRaw = req.query.fallback_id || req.query.user_id || req.query.userId || req.query.user || req.query.target || '';
  const fallbackUserId = sanitizeUserId(fallbackRaw);
  if (!cleanUserId || cleanUserId.startsWith('{')) {
    if (fallbackUserId) {
      cleanUserId = fallbackUserId;
    }
  }
  const isFallbackUser = !fallbackUserId || !cleanUserId || cleanUserId === fallbackUserId;
  const { format } = req.query;

  try {
    const overrides = {
      username: getCleanParam(req.query.username || req.query.name, null),
      avatar_url: getCleanParam(req.query.avatar || req.query.avatar_url, null),
      fallback_name: getCleanParam(req.query.fallback_name, null),
      fallback_avatar: getCleanParam(req.query.fallback_avatar, null),
      is_fallback_user: isFallbackUser,
      allow_db_persist: hasValidBackendApiKey(req),
      custom_title: getCleanParam(req.query.title || req.query.custom_title, null),
      background_url: getCleanParam(req.query.bg || req.query.background_url, null),
    };

    const profileData = await getProfileData(cleanUserId, overrides);

    const lowerRawUserId = rawUserId.toLowerCase();
    const hasImageExt = lowerRawUserId.endsWith('.webp') || lowerRawUserId.endsWith('.png');
    const isExtensionless = !hasImageExt && !lowerRawUserId.endsWith('.json');
    if (isExtensionless) {
      res.setHeader('Vary', 'Accept');
    }

    const isExplicitJson = lowerRawUserId.endsWith('.json') ||
                           format === 'json' ||
                           (!hasImageExt && format !== 'png' && format !== 'webp' && req.headers.accept?.includes('application/json'));

    if (isExplicitJson) {
      return res.json({
        success: true,
        data: profileData,
      });
    }

    const isWebp = lowerRawUserId.endsWith('.webp') || format === 'webp';
    const fmt = isWebp ? 'webp' : 'png';
    const scaleRaw = req.query.scale !== undefined && req.query.scale !== null && req.query.scale !== '' ? Number(req.query.scale) : undefined;
    const scaleOverride = Number.isFinite(scaleRaw) && scaleRaw > 0 ? scaleRaw : undefined;
    const canvasRev = getRuntimeConfigRevision('canvas_render');
    const cardHash = computeDynamicDataHash({ fmt, canvasRev, scale: scaleOverride ?? null, v: '1.6', ...profileData });
    const renderOptions = { format: fmt, ...(scaleOverride !== undefined ? { scale: scaleOverride } : {}) };
    const imgBuffer = await getOrRenderDynamicCard(
      `profile:${cleanUserId}:${fmt}:${scaleOverride ?? 'cfg'}`,
      cardHash,
      () => renderProfileCard(profileData, renderOptions),
    );

    res.setHeader('Content-Type', isWebp ? 'image/webp' : 'image/png');
    res.setHeader('Content-Length', imgBuffer.length);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.setHeader('CDN-Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    return res.end(imgBuffer);
  } catch (err) {
    console.error(`[Server] Error rendering profile for ${rawUserId}:`, err);
    return res.status(500).json({
      success: false,
      error: 'Lỗi khi kết xuất ảnh hồ sơ',
      message: err.message,
    });
  }
});

let _cachedRankFallbackWebp = null;
let _cachedRankFallbackPng = null;

async function getRankFallbackImageBuffer(isWebp = true) {
  if (isWebp && _cachedRankFallbackWebp) return _cachedRankFallbackWebp;
  if (!isWebp && _cachedRankFallbackPng) return _cachedRankFallbackPng;
  try {
    const canvas = createCanvas(800, 164);
    const ctx = canvas.getContext('2d');
    const grad = ctx.createLinearGradient(0, 0, 800, 164);
    grad.addColorStop(0, '#121024');
    grad.addColorStop(1, '#1e1b38');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 800, 164);
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(6, 6, 788, 152);
    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText('SUMI FAMILY • THẺ CẢNH GIỚI TU SĨ', 32, 72);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '18px sans-serif';
    ctx.fillText('Hệ thống đang đồng bộ dữ liệu tu vi, vui lòng thử lại sau ít giây.', 32, 110);
    const buf = isWebp ? await canvas.encode('webp', 78) : await canvas.encode('png');
    if (isWebp) _cachedRankFallbackWebp = buf;
    else _cachedRankFallbackPng = buf;
    return buf;
  } catch {
    return isWebp
      ? Buffer.from('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==', 'base64')
      : Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  }
}

app.get('/api/rank/:userId', async (req, res) => {
  const rawUserId = req.params.userId || req.query.user_id || req.query.userId || req.query.user || req.query.fallback_id || '';
  let cleanUserId = sanitizeUserId(rawUserId);
  const fallbackRaw = req.query.fallback_id || req.query.user_id || req.query.userId || req.query.user || req.query.target || '';
  const fallbackUserId = sanitizeUserId(fallbackRaw);
  if (!cleanUserId || cleanUserId.startsWith('{')) {
    if (fallbackUserId) {
      cleanUserId = fallbackUserId;
    }
  }
  const isFallbackUser = !fallbackUserId || !cleanUserId || cleanUserId === fallbackUserId;
  const { format } = req.query;
  const lowerRawUserId = String(rawUserId || '').toLowerCase();
  const hasImageExt = lowerRawUserId.endsWith('.webp') || lowerRawUserId.endsWith('.png');
  const isExtensionless = !hasImageExt && !lowerRawUserId.endsWith('.json');
  const isExplicitJson = lowerRawUserId.endsWith('.json') ||
                         format === 'json' ||
                         (!hasImageExt && format !== 'png' && format !== 'webp' && req.headers.accept?.includes('application/json'));
  const isWebp = lowerRawUserId.endsWith('.webp') || format === 'webp';

  try {
    const overrides = {
      username: getCleanParam(req.query.username || req.query.name, null),
      avatar_url: getCleanParam(req.query.avatar || req.query.avatar_url, null),
      fallback_name: getCleanParam(req.query.fallback_name, null),
      fallback_avatar: getCleanParam(req.query.fallback_avatar, null),
      is_fallback_user: isFallbackUser,
      allow_db_persist: hasValidBackendApiKey(req),
      custom_title: getCleanParam(req.query.title || req.query.custom_title, null),
      background_url: getCleanParam(req.query.bg || req.query.background_url, null),
    };

    const profileData = await getProfileData(cleanUserId, overrides);

    if (isExtensionless) {
      res.setHeader('Vary', 'Accept');
    }

    if (isExplicitJson) {
      return res.json({
        success: true,
        data: {
          user_id: profileData.user_id,
          username: profileData.username,
          level: profileData.level,
          exp: profileData.exp,
          next_level_exp: profileData.next_level_exp,
          realm: profileData.realm,
          custom_title: profileData.custom_title,
          linh_thach: profileData.linh_thach,
          clan: profileData.clan,
          married: profileData.married,
        },
      });
    }

    const fmt = isWebp ? 'webp' : 'png';
    const scaleRaw = req.query.scale !== undefined && req.query.scale !== null && req.query.scale !== '' ? Number(req.query.scale) : undefined;
    const scaleOverride = Number.isFinite(scaleRaw) && scaleRaw > 0 ? scaleRaw : undefined;
    const canvasRev = getRuntimeConfigRevision('canvas_render');
    const cardHash = computeDynamicDataHash({
      fmt,
      canvasRev,
      scale: scaleOverride ?? null,
      v: '1.2',
      user_id: profileData.user_id,
      username: profileData.username,
      avatar_url: profileData.avatar_url,
      level: profileData.level,
      exp: profileData.exp,
      next_level_exp: profileData.next_level_exp,
      realm: profileData.realm,
      custom_title: profileData.custom_title,
      linh_thach: profileData.linh_thach,
      clan: profileData.clan,
      married: profileData.married,
      frame_id: profileData.frame_id,
      background_url: profileData.background_url,
    });
    const renderOptions = { format: fmt, ...(scaleOverride !== undefined ? { scale: scaleOverride } : {}) };
    const imgBuffer = await getOrRenderDynamicCard(
      `rank:${cleanUserId}:${fmt}:${scaleOverride ?? 'cfg'}`,
      cardHash,
      () => renderRankCard(profileData, renderOptions),
    );

    res.setHeader('Content-Type', isWebp ? 'image/webp' : 'image/png');
    res.setHeader('Content-Length', imgBuffer.length);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.setHeader('CDN-Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    return res.end(imgBuffer);
  } catch (err) {
    console.error(`[Server] Error rendering rank for ${rawUserId}:`, err);
    if (!isExplicitJson) {
      const fbBuffer = await getRankFallbackImageBuffer(isWebp);
      res.setHeader('Content-Type', isWebp ? 'image/webp' : 'image/png');
      res.setHeader('Content-Length', fbBuffer.length);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).end(fbBuffer);
    }
    return res.status(500).json({
      success: false,
      error: 'Lỗi khi kết xuất ảnh Rank Mini',
      message: sanitizePublicErrorMessage(err.message),
    });
  }
});

app.post('/api/rank/render', async (req, res) => {
  try {
    const customData = req.body || {};
    const pngBuffer = await renderRankCard(customData);

    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Content-Length', pngBuffer.length);
    return res.end(pngBuffer);
  } catch (err) {
    console.error('[Server] Error rendering custom rank card:', err);
    return res.status(500).json({
      success: false,
      error: 'Lỗi khi kết xuất ảnh Rank tùy biến',
      message: err.message,
    });
  }
});

app.post('/api/profile/render', async (req, res) => {
  try {
    const customData = req.body || {};
    const pngBuffer = await renderProfileCard(customData);

    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Content-Length', pngBuffer.length);
    return res.end(pngBuffer);
  } catch (err) {
    console.error('[Server] Error rendering custom profile:', err);
    return res.status(500).json({
      success: false,
      error: 'Lỗi khi kết xuất ảnh tùy biến',
      message: err.message,
    });
  }
});

// ============================================================================
// PHASE 1: ECONOMY (/daily, /doiqua, /roll) & INVENTORY/LOADOUT (/inv, /equip, /unequip, /pet)
// ============================================================================
app.post('/api/economy/daily', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await claimDaily(body.userId, {
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/economy/daily error:', err);
    return res.status(500).json({ success: false, error: 'DAILY_FAILED', message: err.message });
  }
});

app.post('/api/economy/doiqua', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await convertExpToLinhThach(body.userId, body.amountExp ?? body.amount, {
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/economy/doiqua error:', err);
    return res.status(500).json({ success: false, error: 'DOIQUA_FAILED', message: err.message });
  }
});

app.post('/api/economy/roll', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const skipDarkHand = typeof body.skipDarkHand === 'string'
      ? ['true', '1', 'yes'].includes(body.skipDarkHand.trim().toLowerCase())
      : Boolean(body.skipDarkHand);
    const result = await rollGacha(body.userId, {
      pool: body.pool,
      count: body.count,
      useTicket: body.useTicket,
      skipDarkHand,
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/economy/roll error:', err);
    return res.status(500).json({ success: false, error: 'ROLL_FAILED', message: sanitizePublicErrorMessage(err.message) });
  }
});

app.get('/api/economy/autosell/:userId', requireUpdateAck, async (req, res) => {
  try {
    const result = await getAutoSellConfig(req.params.userId, {
      username: getCleanParam(req.query.username),
      fallbackUsername: getCleanParam(req.query.fallback_name),
      avatarUrl: getCleanParam(req.query.avatar),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] GET /api/economy/autosell error:', err);
    return res.status(500).json({ success: false, error: 'AUTOSELL_STATUS_FAILED', message: err.message });
  }
});

app.post('/api/economy/autosell', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await updateAutoSellConfig(body.userId || body.user_id, {
      common: body.common ?? body.pham_pham ?? body.phampham,
      rare: body.rare ?? body.linh_pham ?? body.linhpham,
      epic: body.epic ?? body.tien_pham ?? body.tienpham,
      keep_new: body.keep_new ?? body.keepNew ?? body.giu_mon_moi ?? body.giumonmoi,
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] POST /api/economy/autosell error:', err);
    return res.status(500).json({ success: false, error: 'AUTOSELL_UPDATE_FAILED', message: err.message });
  }
});

app.get('/api/inv/:userId', requireUpdateAck, async (req, res) => {
  try {
    const result = await getInventory(req.params.userId, {
      view: getCleanParam(req.query.view, 'overview') || 'overview',
      page: getCleanParam(req.query.page, ''),
      includeRaw: req.query.include_raw === '1',
      username: getCleanParam(req.query.username),
      fallbackUsername: getCleanParam(req.query.fallback_name),
      avatarUrl: getCleanParam(req.query.avatar),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/inv error:', err);
    return res.status(500).json({ success: false, error: 'INV_FAILED', message: err.message });
  }
});

app.post('/api/frames/bond-preview', requireBackendApiKey, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await previewPetBondFrame(getCleanParam(body.query || body.pet || body.q, '') || '', {
      userId: getCleanParam(body.userId),
    });
    return res.status(200).json(result);
  } catch (err) {
    console.error('[Server] /api/frames/bond-preview error:', err);
    return res.status(200).json({ success: false, error: 'BOND_FRAME_PREVIEW_FAILED', message: err.message });
  }
});

app.get('/api/frames/bond-preview', async (req, res) => {
  try {
    const result = await previewPetBondFrame(getCleanParam(req.query.query || req.query.pet || req.query.q, '') || '', {
      userId: getCleanParam(req.query.userId),
    });
    return res.status(200).json(result);
  } catch (err) {
    console.error('[Server] GET /api/frames/bond-preview error:', err);
    return res.status(200).json({ success: false, error: 'BOND_FRAME_PREVIEW_FAILED', message: err.message });
  }
});

app.get('/api/frames/:userId', requireUpdateAck, async (req, res) => {
  try {
    const result = await getFramesOverview(req.params.userId, {
      tab: getCleanParam(req.query.tab || req.query.loai, 'frames') || 'frames',
      sort: getCleanParam(req.query.sort || req.query.sap_xep, 'rarity_desc') || 'rarity_desc',
      filter: getCleanParam(req.query.filter || req.query.bo_loc, '') || '',
      page: getCleanParam(req.query.page || req.query.trang, '1') || '1',
      username: getCleanParam(req.query.username),
      fallbackUsername: getCleanParam(req.query.fallback_name),
      avatarUrl: getCleanParam(req.query.avatar),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/frames error:', err);
    return res.status(500).json({ success: false, error: 'FRAMES_FAILED', message: err.message });
  }
});

app.post('/api/inv/loadout/switch', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await switchLoadout(body.userId, body.slot, {
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/inv/loadout/switch error:', err);
    return res.status(500).json({ success: false, error: 'LOADOUT_SWITCH_FAILED', message: err.message });
  }
});

app.post('/api/equip', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await equipTarget(body.userId, {
      category: body.category,
      targetId: body.targetId,
      slot: body.slot,
      quantity: body.quantity,
      extra_text: body.extra_text ?? body.extraText,
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/equip error:', err);
    return res.status(500).json({ success: false, error: 'EQUIP_FAILED', message: err.message });
  }
});

app.post('/api/unequip', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await unequipTarget(body.userId, {
      category: body.category,
      targetId: body.targetId,
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/unequip error:', err);
    return res.status(500).json({ success: false, error: 'UNEQUIP_FAILED', message: err.message });
  }
});

app.post('/api/dismantle', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await dismantleTarget(body.userId, {
      category: body.category || body.loai,
      targetId: body.targetId || body.maId,
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/dismantle error:', err);
    return res.status(500).json({ success: false, error: 'DISMANTLE_FAILED', message: err.message });
  }
});

app.get('/api/equipment/:userId', requireUpdateAck, async (req, res) => {
  try {
    const filter = getCleanParam(req.query.filter, '') || '';
    let sort = getCleanParam(req.query.sort, '') || 'rarity_desc';
    let slot = getCleanParam(req.query.slot, '') || 'all';
    let page = getCleanParam(req.query.page, '') || '1';
    const pageMatch = String(filter).match(/^page[:_](\d+)$/i);
    if (pageMatch) {
      page = pageMatch[1];
      slot = 'all';
      sort = 'rarity_desc';
    } else if (['weapon', 'gem', 'soul', 'equipped', 'all'].includes(filter)) {
      slot = filter;
    } else if (['rarity_desc', 'rarity_asc', 'power_desc', 'slot', 'equipped'].includes(filter)) {
      sort = filter;
    }
    const result = await getUserEquipment(req.params.userId, {
      sort,
      slot,
      page,
      username: getCleanParam(req.query.username),
      fallbackUsername: getCleanParam(req.query.fallback_name),
      avatarUrl: getCleanParam(req.query.avatar),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/equipment error:', err);
    return res.status(500).json({ success: false, error: 'EQUIPMENT_LIST_FAILED', message: err.message });
  }
});

app.get('/api/roles/convert-targets/:userId', requireUpdateAck, async (req, res) => {
  try {
    const sourceRoleId = getCleanParam(req.query.sourceRoleId, req.query.source_role_id);
    const result = await getConvertTargetsForUser(req.params.userId, sourceRoleId);
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/roles/convert-targets error:', err);
    return res.status(500).json({ success: false, error: 'ROLE_CONVERT_TARGETS_FAILED', message: sanitizePublicErrorMessage(err.message) });
  }
});

app.post('/api/roles/convert-preview', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const userId = getCleanParam(body.userId, body.user_id);
    const sourceRoleId = getCleanParam(body.sourceRoleId, body.source_role_id);
    const targetRoleId = getCleanParam(body.targetRoleId, body.target_role_id);
    const result = await previewSameTierRoleConversion(userId, { sourceRoleId, targetRoleId });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/roles/convert-preview error:', err);
    return res.status(500).json({ success: false, error: 'ROLE_CONVERT_PREVIEW_FAILED', message: sanitizePublicErrorMessage(err.message) });
  }
});

app.post('/api/roles/convert-days', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const userId = getCleanParam(body.userId, body.user_id);
    const sourceRoleId = getCleanParam(body.sourceRoleId, body.source_role_id);
    const targetRoleId = getCleanParam(body.targetRoleId, body.target_role_id);
    const mode = getCleanParam(body.mode, 'half') || 'half';
    const customDays = getCleanParam(body.customDays, body.custom_days);
    const result = await convertSameTierRoleDays(userId, { sourceRoleId, targetRoleId, mode, customDays });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/roles/convert-days error:', err);
    return res.status(500).json({ success: false, error: 'ROLE_CONVERT_DAYS_FAILED', message: sanitizePublicErrorMessage(err.message) });
  }
});

app.post('/api/roles/toggle-equip', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const userId = getCleanParam(body.userId, body.user_id);
    const roleId = getCleanParam(body.roleId, body.role_id);
    const result = await toggleEquipRoleFromHub(userId, { roleId });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/roles/toggle-equip error:', err);
    return res.status(500).json({ success: false, error: 'ROLE_TOGGLE_EQUIP_FAILED', message: sanitizePublicErrorMessage(err.message) });
  }
});

app.get('/api/roles/:userId', requireUpdateAck, async (req, res) => {
  try {
    const rawFilter = getCleanParam(req.query.filter, 'all') || 'all';
    let filter = rawFilter;
    let sort = getCleanParam(req.query.sort, 'equipped_desc') || 'equipped_desc';
    let page = getCleanParam(req.query.page, '') || '1';
    const pageMatch = String(rawFilter).match(/^page[:_](\d+)$/i);
    if (pageMatch) {
      page = pageMatch[1];
      filter = 'all';
      sort = 'equipped_desc';
    } else if (['equipped_desc', 'rarity_desc', 'expiry_asc'].includes(rawFilter)) {
      sort = rawFilter;
      filter = 'all';
    }
    const result = await getUserRoles(req.params.userId, {
      filter,
      sort,
      page,
      username: getCleanParam(req.query.username),
      fallbackUsername: getCleanParam(req.query.fallback_name),
      avatarUrl: getCleanParam(req.query.avatar),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/roles error:', err);
    return res.status(500).json({ success: false, error: 'ROLES_LIST_FAILED', message: err.message });
  }
});

app.get('/api/pet/:userId', requireUpdateAck, async (req, res) => {
  try {
    const sort = getCleanParam(req.query.sort, 'power_desc') || 'power_desc';
    const page = getCleanParam(req.query.page, '1') || '1';
    const result = await getUserPets(req.params.userId, {
      sort,
      page,
      username: getCleanParam(req.query.username),
      fallbackUsername: getCleanParam(req.query.fallback_name),
      avatarUrl: getCleanParam(req.query.avatar),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/pet error:', err);
    return res.status(500).json({ success: false, error: 'PET_LIST_FAILED', message: err.message });
  }
});

app.post('/api/pet/active', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await setActivePet(body.userId, body.petId || body.petType);
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/pet/active error:', err);
    return res.status(500).json({ success: false, error: 'PET_ACTIVE_FAILED', message: err.message });
  }
});

app.post('/api/pet/upgrade', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const targetGoal = body.muc_dich ?? body.mucDich ?? body.target ?? body.targetLevel ?? body.targetStar ?? null;
    const result = await upgradePet(body.userId, body.petId || body.petType, body.mode || 'level', targetGoal);
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/pet/upgrade error:', err);
    return res.status(500).json({ success: false, error: 'PET_UPGRADE_FAILED', message: err.message });
  }
});

app.post('/api/pet/upgrade/preview', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await previewPetUpgrade(body.userId, {
      mode: body.mode || body.loai || 'level',
      targetGoal: body.targetGoal ?? body.muc_tieu ?? body.mucTieu ?? body.muc_dich ?? null,
      petIdentifier: body.petId || body.petType || body.linh_thu || '',
    });
    return res.status(200).json(result);
  } catch (err) {
    console.error('[Server] /api/pet/upgrade/preview error:', err);
    return res.status(500).json({ success: false, error: 'PET_UPGRADE_PREVIEW_FAILED', message: err.message });
  }
});

app.post('/api/pet/upgrade/execute', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await executePetUpgrade(body.userId, {
      mode: body.mode || body.loai || 'level',
      method: body.method || 'lt',
      targetGoal: body.targetGoal ?? body.muc_tieu ?? body.mucTieu ?? body.muc_dich ?? null,
      petIdentifier: body.petId || body.petType || body.linh_thu || '',
    });
    return res.status(200).json(result);
  } catch (err) {
    console.error('[Server] /api/pet/upgrade/execute error:', err);
    return res.status(500).json({ success: false, error: 'PET_UPGRADE_EXECUTE_FAILED', message: err.message });
  }
});

app.post('/api/enchant', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await enchantTarget(body.userId, {
      targetType: body.targetType || body.loai || body.category || '',
      targetId: body.targetId || body.mucTieu || body.maId || '',
      stoneType: getCleanParam(body.stoneType, body.loaiDa || body.daTuyetDoi) || '',
      useAbsoluteStone: Boolean(body.useAbsoluteStone || body.use_absolute),
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/enchant error:', err);
    return res.status(500).json({ success: false, error: 'ENCHANT_FAILED', message: err.message });
  }
});

app.get('/api/job/status/:userId', requireUpdateAck, async (req, res) => {
  try {
    const result = await getJobStatus(req.params.userId, {
      username: getCleanParam(req.query.username),
      fallbackUsername: getCleanParam(req.query.fallback_name),
      avatarUrl: getCleanParam(req.query.avatar),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/job/status error:', err);
    return res.status(500).json({ success: false, error: 'JOB_STATUS_FAILED', message: err.message });
  }
});

app.post('/api/job/work', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await doJob(body.userId, body.jobId || body.nghe || body.job || '', {
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/job/work error:', err);
    return res.status(500).json({ success: false, error: 'JOB_WORK_FAILED', message: err.message });
  }
});

// ============================================================================
// PHASE 2: SHOP (/shop) & TIÊN LỮ (/marry, /divorce)
// ============================================================================
app.get('/api/shop/frame-preview/:frameId.png', async (req, res) => {
  try {
    const cleanFrameId = String(req.params.frameId || 'default').replace(/[^a-z0-9_]/gi, '').slice(0, 64);
    const scaleRaw = req.query.scale !== undefined && req.query.scale !== null && req.query.scale !== '' ? Number(req.query.scale) : undefined;
    const scaleOverride = Number.isFinite(scaleRaw) && scaleRaw > 0 ? scaleRaw : undefined;
    const buf = await renderFramePreviewBuffer(
      cleanFrameId,
      scaleOverride !== undefined ? { scale: scaleOverride } : {},
    );
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.send(buf);
  } catch (err) {
    console.error('[Server] /api/shop/frame-preview error:', err);
    return res.status(500).json({ success: false, error: 'FRAME_PREVIEW_FAILED', message: err.message });
  }
});

app.get('/api/shop/catalog', async (req, res) => {
  try {
    const result = await getShopCatalog(req.query.category || 'all', {
      userId: req.query.userId,
      page: req.query.page,
      username: getCleanParam(req.query.username),
      avatarUrl: getCleanParam(req.query.avatar),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/shop/catalog error:', err);
    return res.status(500).json({ success: false, error: 'SHOP_CATALOG_FAILED', message: err.message });
  }
});

app.post('/api/shop/preview', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await previewShopItem(body.userId, body.category, body.itemId, {
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
      messageId: getCleanParam(body.messageId),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/shop/preview error:', err);
    return res.status(500).json({ success: false, error: 'SHOP_PREVIEW_FAILED', message: sanitizePublicErrorMessage(err.message) });
  }
});

app.post('/api/shop/buy', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await buyShopItem(body.userId, {
      category: getCleanParam(body.category),
      itemId: getCleanParam(body.itemId),
      duration: body.duration,
      quantity: body.quantity,
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
      messageId: getCleanParam(body.messageId),
    });
    return res.status(result?.status || (result?.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/shop/buy error:', err);
    return res.status(500).json({ success: false, error: 'SHOP_BUY_FAILED', message: sanitizePublicErrorMessage(err.message) });
  }
});

app.get('/api/marry/status/:userId', requireUpdateAck, async (req, res) => {
  try {
    const result = await getMarriageStatus(req.params.userId, {
      username: getCleanParam(req.query.username),
      fallbackUsername: getCleanParam(req.query.fallback_name),
      avatarUrl: getCleanParam(req.query.avatar),
    });
    return respondSafe200(res, result, 'Nhân Duyên Tiên Lữ');
  } catch (err) {
    console.error('[Server] /api/marry/status error:', err);
    return respondSafe200(res, { success: false, error: 'MARRY_STATUS_FAILED', message: err.message }, 'Lỗi Nhân Duyên');
  }
});

app.post('/api/marry/propose', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await proposeMarriage(
      body.proposerId || body.userId,
      getCleanParam(body.targetId) || body.targetId,
      getCleanParam(body.ringId) || 'ring_common',
      {
        proposerName: getCleanParam(body.proposerName || body.username),
        proposerAvatar: getCleanParam(body.proposerAvatar || body.avatarUrl),
        targetName: getCleanParam(body.targetName),
        targetAvatar: getCleanParam(body.targetAvatar),
      },
    );
    return respondSafe200(res, result, 'Cầu Hôn Tiên Lữ');
  } catch (err) {
    console.error('[Server] /api/marry/propose error:', err);
    return respondSafe200(res, { success: false, error: 'MARRY_PROPOSE_FAILED', message: err.message }, 'Lỗi Cầu Hôn');
  }
});

app.post('/api/marry/respond', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await respondMarriage(body.responderId || body.userId, body.decision, {
      proposalId: body.proposalId,
    });
    return respondSafe200(res, result, 'Phản Hồi Cầu Hôn');
  } catch (err) {
    console.error('[Server] /api/marry/respond error:', err);
    return respondSafe200(res, { success: false, error: 'MARRY_RESPOND_FAILED', message: err.message }, 'Lỗi Phản Hồi Cầu Hôn');
  }
});

app.post('/api/marry/upgrade-ring', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await upgradeMarriageRing(body.userId, getCleanParam(body.ringId || body.newRingId) || '');
    return respondSafe200(res, result, 'Nâng Cấp Nhẫn Cưới');
  } catch (err) {
    console.error('[Server] /api/marry/upgrade-ring error:', err);
    return respondSafe200(res, { success: false, error: 'MARRY_UPGRADE_FAILED', message: err.message }, 'Lỗi Nâng Cấp Nhẫn');
  }
});

app.post('/api/marry/divorce-confirm', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const uid = getCleanParam(body.userId, body.user_id) || body.userId;
    const result = await requestDivorceConfirmation(uid);
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${uiEm('ui_warn')} XÁC NHẬN LY HÔN TIÊN LỮ`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ YÊU CẦU LY HÔN`,
      okColor: '#f59e0b',
    });
  } catch (err) {
    console.error('[Server] /api/marry/divorce-confirm error:', err);
    return sendBotGhostCatchError(req, res, 'MARRY_DIVORCE_CONFIRM_FAILED', err, `${uiEm('ui_warn')} LỖI XÁC NHẬN LY HÔN`);
  }
});

app.post('/api/marry/divorce-cancel', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const uid = getCleanParam(body.userId, body.user_id) || body.userId;
    const result = cancelDivorceConfirmation(uid);
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('su_sparkle')} ĐÃ HỦY LY HÔN`,
      err: `${uiEm('ui_warn')} LỖI HỦY LY HÔN`,
      okColor: '#10b981',
    });
  } catch (err) {
    console.error('[Server] /api/marry/divorce-cancel error:', err);
    return sendBotGhostCatchError(req, res, 'MARRY_DIVORCE_CANCEL_FAILED', err, `${uiEm('ui_warn')} LỖI HỦY LY HÔN`);
  }
});

app.post('/api/marry/divorce-execute', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const uid = getCleanParam(body.userId, body.user_id) || body.userId;
    const result = await divorceMarriage(uid);
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${uiEm('ui_heart_broken')} ĐOẠN TUYỆT NHÂN DUYÊN`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ LY HÔN`,
      okColor: '#ef4444',
    });
  } catch (err) {
    console.error('[Server] /api/marry/divorce-execute error:', err);
    return sendBotGhostCatchError(req, res, 'MARRY_DIVORCE_FAILED', err, `${uiEm('ui_warn')} LỖI LY HÔN`);
  }
});

app.post('/api/marry/divorce', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const uid = getCleanParam(body.userId, body.user_id) || body.userId;
    const rawAction = String(body.action || '').trim().toLowerCase();
    let result;
    if (rawAction === 'confirm' || rawAction === 'divorce_confirm' || rawAction === 'request') {
      result = await requestDivorceConfirmation(uid);
    } else if (rawAction === 'cancel' || rawAction === 'divorce_cancel') {
      result = cancelDivorceConfirmation(uid);
    } else {
      result = await divorceMarriage(uid);
    }
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${uiEm('ui_heart_broken')} ĐOẠN TUYỆT NHÂN DUYÊN`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ LY HÔN`,
      okColor: rawAction === 'cancel' || rawAction === 'divorce_cancel' ? '#10b981' : '#f59e0b',
      always200On4xx: true,
    });
  } catch (err) {
    console.error('[Server] /api/marry/divorce error:', err);
    return sendBotGhostCatchError(req, res, 'MARRY_DIVORCE_FAILED', err, `${uiEm('ui_warn')} LỖI LY HÔN`);
  }
});

// ============================================================================
// PHASE 3: GIA TỘC (/giatoc) & CLAN WARS 24H
// ============================================================================
app.get('/api/clan/leaderboard', async (req, res) => {
  try {
    const result = await getClanLeaderboard(req.query.limit || 10);
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/clan/leaderboard error:', err);
    return res.status(500).json({ success: false, error: 'CLAN_TOP_FAILED', message: err.message });
  }
});

app.get('/api/clan/info/:userId', requireUpdateAck, async (req, res) => {
  try {
    const result = await getClanInfo(req.params.userId, getCleanParam(req.query.clan), {
      username: getCleanParam(req.query.username),
      fallbackUsername: getCleanParam(req.query.fallback_name),
      avatarUrl: getCleanParam(req.query.avatar),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/clan/info error:', err);
    return res.status(500).json({ success: false, error: 'CLAN_INFO_FAILED', message: err.message });
  }
});

app.post('/api/clan/create', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await createClan(body.userId, {
      clanName: getCleanParam(body.clanName),
      clanTag: getCleanParam(body.clanTag),
      description: getCleanParam(body.description),
    }, {
      username: getCleanParam(body.username),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/clan/create error:', err);
    return res.status(500).json({ success: false, error: 'CLAN_CREATE_FAILED', message: err.message });
  }
});

app.post('/api/clan/join', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await requestJoinClan(body.userId, getCleanParam(body.clanQuery || body.clanId || body.clanName), {
      username: getCleanParam(body.username),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/clan/join error:', err);
    return res.status(500).json({ success: false, error: 'CLAN_JOIN_FAILED', message: err.message });
  }
});

app.get('/api/clan/requests/:userId', requireUpdateAck, async (req, res) => {
  try {
    const result = await listJoinRequests(req.params.userId);
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/clan/requests error:', err);
    return res.status(500).json({ success: false, error: 'CLAN_REQUESTS_FAILED', message: err.message });
  }
});

app.post('/api/clan/approve', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await respondJoinRequest(body.leaderId || body.userId, body.applicantId || body.targetId, body.decision || 'approve');
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/clan/approve error:', err);
    return res.status(500).json({ success: false, error: 'CLAN_APPROVE_FAILED', message: err.message });
  }
});

app.post('/api/clan/leave', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const result = await leaveClan(req.body?.userId);
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/clan/leave error:', err);
    return res.status(500).json({ success: false, error: 'CLAN_LEAVE_FAILED', message: err.message });
  }
});

app.post('/api/clan/kick', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await kickClanMember(body.leaderId || body.userId, body.targetId);
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/clan/kick error:', err);
    return res.status(500).json({ success: false, error: 'CLAN_KICK_FAILED', message: err.message });
  }
});

app.post('/api/clan/donate', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await donateToClan(body.userId, body.amount);
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/clan/donate error:', err);
    return res.status(500).json({ success: false, error: 'CLAN_DONATE_FAILED', message: err.message });
  }
});

app.post('/api/clan/upgrade', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const result = await upgradeClan(req.body?.userId);
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/clan/upgrade error:', err);
    return res.status(500).json({ success: false, error: 'CLAN_UPGRADE_FAILED', message: err.message });
  }
});

app.post('/api/clan/war/declare', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await declareClanWar(body.leaderId || body.userId, getCleanParam(body.targetClan || body.targetQuery), body.betAmount);
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/clan/war/declare error:', err);
    return res.status(500).json({ success: false, error: 'CLAN_WAR_DECLARE_FAILED', message: err.message });
  }
});

app.post('/api/clan/war/respond', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await respondClanWar(body.leaderId || body.userId, body.decision || 'accept');
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/clan/war/respond error:', err);
    return res.status(500).json({ success: false, error: 'CLAN_WAR_RESPOND_FAILED', message: err.message });
  }
});

app.get('/api/clan/war/status/:userId', requireUpdateAck, async (req, res) => {
  try {
    const result = await getClanWarStatus(req.params.userId);
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/clan/war/status error:', err);
    return res.status(500).json({ success: false, error: 'CLAN_WAR_STATUS_FAILED', message: err.message });
  }
});

// ============================================================================
// PHASE 4+: LEADERBOARD (/top), QUESTS & TOWER (/nhiemvu), GIFT (/tangqua), ROLE CLEANUP CRON
// ============================================================================
app.get('/api/leaderboard', async (req, res) => {
  try {
    const result = await getServerLeaderboard(req.query.type || 'level', req.query.limit || 10);
    if (!result?.success) {
      const msg = result?.summary_leaderboard || result?.message || 'Thiên Bảng tạm thời gián đoạn, vui lòng thử lại sau.';
      const status = Number(result?.status) >= 500 ? Number(result.status) : 200;
      return res.status(status).json({
        ...result,
        title: result?.title || 'THIÊN BẢNG TẠM GIÁN ĐOẠN',
        summary_leaderboard: msg,
        message: result?.message || msg,
      });
    }
    return res.status(200).json(result);
  } catch (err) {
    console.error('[Server] /api/leaderboard error:', err);
    const msg = err?.message || 'Thiên Bảng tạm thời gián đoạn, vui lòng thử lại sau.';
    return res.status(200).json({
      success: false,
      error: 'LEADERBOARD_FAILED',
      title: 'THIÊN BẢNG TẠM GIÁN ĐOẠN',
      summary_leaderboard: msg,
      message: msg,
    });
  }
});

app.get(['/api/quest/status/:userId', '/api/quests/status/:userId'], requireUpdateAck, async (req, res) => {
  try {
    const result = await getQuestStatus(req.params.userId, {
      tab: getCleanParam(req.query.tab) || 'daily',
      username: getCleanParam(req.query.username),
      fallbackUsername: getCleanParam(req.query.fallback_name),
      avatarUrl: getCleanParam(req.query.avatar),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/quest/status error:', err);
    return res.status(500).json({ success: false, error: 'QUEST_STATUS_FAILED', message: err.message });
  }
});

app.post('/api/quest/claim', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await claimDailyQuests(body.userId, {
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/quest/claim error:', err);
    return res.status(500).json({ success: false, error: 'QUEST_CLAIM_FAILED', message: err.message });
  }
});

app.post(['/api/quest/claim-weekly', '/api/quests/claim-weekly'], requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await claimWeeklyQuests(body.userId, {
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/quest/claim-weekly error:', err);
    return res.status(500).json({ success: false, error: 'QUEST_WEEKLY_CLAIM_FAILED', message: err.message });
  }
});

app.post('/api/quest/tower', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await challengeTower(body.userId, {
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/quest/tower error:', err);
    return res.status(500).json({ success: false, error: 'QUEST_TOWER_FAILED', message: err.message });
  }
});

app.post('/api/quest/tower/reset', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await resetTowerAttempts(body.userId, {
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/quest/tower/reset error:', err);
    return res.status(500).json({ success: false, error: 'QUEST_TOWER_RESET_FAILED', message: err.message });
  }
});

app.post('/api/economy/gift', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await sendGift(
      body.senderId || body.userId,
      body.receiverId || body.targetId,
      body.giftType || body.loaiQua || body.type,
      body.amount ?? body.soLuong,
      {
        senderName: getCleanParam(body.senderName || body.username),
        fallbackSenderName: getCleanParam(body.fallbackSenderName),
        senderAvatar: getCleanParam(body.senderAvatar || body.avatarUrl),
        receiverName: getCleanParam(body.receiverName || body.targetName),
        fallbackReceiverName: getCleanParam(body.fallbackReceiverName),
        receiverAvatar: getCleanParam(body.receiverAvatar),
      },
    );
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/economy/gift error:', err);
    return res.status(500).json({ success: false, error: 'GIFT_FAILED', message: err.message });
  }
});

app.post('/api/roles/cleanup-expired', requireBackendApiKey, async (req, res) => {
  try {
    const result = await cleanupExpiredRoles();
    cleanupExpiredBattleLogs().catch(() => null);
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/roles/cleanup-expired error:', err);
    return res.status(500).json({ success: false, error: 'ROLE_CLEANUP_FAILED', message: err.message });
  }
});

// ============================================================================
// V1.3 EXPANSION: LINH VỰC (/linhvuc), MINIGAMES, NÔNG TRẠI (/farm, /exchange)
// ============================================================================
app.get('/api/domain/inventory/:userId', requireUpdateAck, async (req, res) => {
  try {
    const result = await getDomainInventory(req.params.userId, {
      view: getCleanParam(req.query.view, 'overview') || 'overview',
      page: getCleanParam(req.query.page, ''),
      username: getCleanParam(req.query.username),
      fallbackUsername: getCleanParam(req.query.fallback_name),
      avatarUrl: getCleanParam(req.query.avatar),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/domain/inventory error:', err);
    return res.status(500).json({ success: false, error: 'DOMAIN_INV_FAILED', message: err.message });
  }
});

app.post('/api/domain/equip', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await equipDomainEntity(body.userId, getCleanParam(body.targetId, body.entityId), {
      username: getCleanParam(body.username),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/domain/equip error:', err);
    return res.status(500).json({ success: false, error: 'DOMAIN_EQUIP_FAILED', message: err.message });
  }
});

app.post('/api/domain/unequip', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await unequipDomainEntity(body.userId, getCleanParam(body.slot, 'all') || 'all');
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/domain/unequip error:', err);
    return res.status(500).json({ success: false, error: 'DOMAIN_UNEQUIP_FAILED', message: err.message });
  }
});

app.post('/api/domain/dismantle', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await dismantleDomainEntity(body.userId, getCleanParam(body.targetId, body.entityId));
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/domain/dismantle error:', err);
    return res.status(500).json({ success: false, error: 'DOMAIN_DISMANTLE_FAILED', message: err.message });
  }
});

app.post('/api/minigame/coinflip', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await playCoinflip(body.userId, body.bet ?? body.amount, getCleanParam(body.choice, 'heads') || 'heads', {
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/minigame/coinflip error:', err);
    return res.status(500).json({ success: false, error: 'COINFLIP_FAILED', message: err.message });
  }
});

function handleRetiredMinigameRoute(gameName) {
  return (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const isBg = String(req.query?.bg || '').trim() === '1';
    const title = `${uiEm('ui_warn')} TÍNH NĂNG ĐÃ NGỪNG HOẠT ĐỘNG`;
    const desc = `Trò chơi **${gameName}** đã chính thức ngừng hoạt động theo quy chuẩn kinh tế SuMi Family. Đạo hữu hãy trải nghiệm các chế độ mới tại **/truytinh**, **/batdiep**, **/thuongdoan**, **/tulong** hoặc **/coinflip** nhé!`;
    return res.status(isBg ? 200 : 410).json({
      ok: false,
      success: false,
      retired: true,
      error: 'MINIGAME_RETIRED',
      title,
      description: desc,
      message: desc,
      color: '#ef4444',
      footer: 'SuMi Family • Tính năng đã đóng',
      thumbnail_url: SAFE_FALLBACK_THUMB,
      image_url: SAFE_FALLBACK_THUMB,
      update_required: 'false',
      needs_update_ack: 'false',
    });
  };
}

app.post('/api/minigame/slots', requireBackendApiKey, handleRetiredMinigameRoute('Vòng Quay Slots'));
app.post('/api/minigame/blackjack', requireBackendApiKey, handleRetiredMinigameRoute('Xì Dách (Blackjack)'));
app.post('/api/minigame/crash', requireBackendApiKey, handleRetiredMinigameRoute('Phi Thăng Crash'));

app.get('/api/farm/status/:userId', requireUpdateAck, async (req, res) => {
  try {
    const result = await getFarmStatus(req.params.userId, {
      username: getCleanParam(req.query.username),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/farm/status error:', err);
    return res.status(500).json({ success: false, error: 'FARM_STATUS_FAILED', message: err.message });
  }
});

app.post('/api/farm/plant', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await plantFarmPlot(body.userId, getCleanParam(body.seedId, body.targetId), {
      slotIndex: body.slotIndex,
      plantAll: body.plantAll === true || body.plantAll === 'true' || body.plant_all === true || body.plant_all === 'true',
      username: getCleanParam(body.username),
    });
    return res.status(200).json(result);
  } catch (err) {
    console.error('[Server] /api/farm/plant error:', err);
    return res.status(200).json({ success: false, error: 'FARM_PLANT_FAILED', title: 'Lỗi Nông Trại', description: err.message, message: err.message });
  }
});

app.post('/api/farm/care', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await careAllPlots(body.userId, {
      username: getCleanParam(body.username),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/farm/care error:', err);
    return res.status(500).json({ success: false, error: 'FARM_CARE_FAILED', message: err.message });
  }
});

app.post('/api/farm/harvest', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await harvestAllPlots(body.userId, {
      username: getCleanParam(body.username),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/farm/harvest error:', err);
    return res.status(500).json({ success: false, error: 'FARM_HARVEST_FAILED', message: err.message });
  }
});

app.post('/api/farm/clear', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await clearWiltedPlots(body.userId, {
      username: getCleanParam(body.username),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/farm/clear error:', err);
    return res.status(500).json({ success: false, error: 'FARM_CLEAR_FAILED', message: err.message });
  }
});

app.post('/api/farm/notifications/next', requireBackendApiKey, async (req, res) => {
  try {
    const result = await claimNextFarmDmNotification();
    return res.status(result.status || 200).json(result);
  } catch (err) {
    console.error('[Server] /api/farm/notifications/next error:', err);
    return res.status(500).json({ success: false, has_notification: false, error: 'FARM_DM_POLL_FAILED', message: err.message });
  }
});

app.get('/api/exchange/catalog', async (req, res) => {
  try {
    const result = await getExchangeCatalog(req.query.userId || null);
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/exchange/catalog error:', err);
    return res.status(500).json({ success: false, error: 'EXCHANGE_CATALOG_FAILED', message: err.message });
  }
});

app.post('/api/exchange/buy', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await buyExchangeItem(body.userId, getCleanParam(body.exchangeId, body.itemId), body.quantity ?? 1, {
      username: getCleanParam(body.username),
    });
    return res.status(200).json(result);
  } catch (err) {
    console.error('[Server] /api/exchange/buy error:', err);
    return res.status(500).json({ success: false, error: 'EXCHANGE_BUY_FAILED', message: err.message });
  }
});

// ============================================================================
// v1.4 ROUTES: WEEKLY LEADERBOARD, CLAN V2, DAILY SHOP, PARTY, SPIRIT VEINS, EXPLORER
// ============================================================================

app.post('/api/leaderboard/settle-daily-activity', requireBackendApiKey, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await settleDailyActivityLeaderboard(new Date(), {
      force: Boolean(body.force),
      targetDateKey: body.dateKey || body.date_key || null,
    });
    return res.status(result.status || 200).json(result);
  } catch (err) {
    console.error('[Server] /api/leaderboard/settle-daily-activity error:', err);
    return res.status(500).json({ success: false, error: 'DAILY_SETTLE_FAILED', message: err.message });
  }
});

app.post('/api/leaderboard/weekly-settle', requireBackendApiKey, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await settleWeeklyPowerLeaderboard({
      force: Boolean(body.force),
      dryRun: Boolean(body.dryRun),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/leaderboard/weekly-settle error:', err);
    return res.status(500).json({ success: false, error: 'WEEKLY_SETTLE_FAILED', message: err.message });
  }
});

// Clan Component V2 Interactive Routes
app.get('/api/clan/panel/:userId', requireUpdateAck, async (req, res) => {
  try {
    const result = await getClanUiPanel(req.params.userId, req.query.view || 'overview', {
      username: getCleanParam(req.query.username),
      fallbackUsername: getCleanParam(req.query.fallback_name),
      avatarUrl: getCleanParam(req.query.avatar),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/clan/panel error:', err);
    return res.status(500).json({ success: false, error: 'CLAN_PANEL_FAILED', message: err.message });
  }
});

app.post('/api/clan/ui/select', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await selectClanUiSlot(body.userId, body.view || 'requests', body.slot || body.targetId);
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/clan/ui/select error:', err);
    return res.status(500).json({ success: false, error: 'CLAN_UI_SELECT_FAILED', message: err.message });
  }
});

app.post('/api/clan/ui/action', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await executeClanUiAction(body.userId, body.action);
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/clan/ui/action error:', err);
    return res.status(500).json({ success: false, error: 'CLAN_UI_ACTION_FAILED', message: err.message });
  }
});

app.post('/api/clan/transfer-leader', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await transferClanLeader(body.leaderId || body.userId, body.targetUserId);
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/clan/transfer-leader error:', err);
    return res.status(500).json({ success: false, error: 'CLAN_TRANSFER_FAILED', message: err.message });
  }
});

// Daily Shop (Server-Wide)
app.get('/api/shop/daily', async (req, res) => {
  try {
    const result = await getDailyShopCatalog(req.query.userId || null, {
      username: getCleanParam(req.query.username),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/shop/daily error:', err);
    return res.status(500).json({ success: false, error: 'DAILY_SHOP_FAILED', message: err.message });
  }
});

app.post('/api/shop/daily/buy', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await buyDailyShopSlot(body.userId, body.slotIndex ?? body.slot, {
      username: getCleanParam(body.username),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/shop/daily/buy error:', err);
    return res.status(500).json({ success: false, error: 'DAILY_SHOP_BUY_FAILED', message: err.message });
  }
});

// Party System (/party)
app.get('/api/party/status/:userId', requireUpdateAck, async (req, res) => {
  try {
    const result = await getPartyStatus(req.params.userId, {
      username: getCleanParam(req.query.username),
    });
    return res.status(result.status >= 500 ? result.status : 200).json(result);
  } catch (err) {
    console.error('[Server] /api/party/status error:', err);
    return res.status(500).json({ success: false, error: 'PARTY_STATUS_FAILED', message: err.message });
  }
});

app.post('/api/party/invite', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await inviteToParty(body.userId || body.leaderId, body.targetUserId || body.target, {
      username: getCleanParam(body.username),
    });
    return res.status(result.status >= 500 ? result.status : 200).json(result);
  } catch (err) {
    console.error('[Server] /api/party/invite error:', err);
    return res.status(500).json({ success: false, error: 'PARTY_INVITE_FAILED', message: err.message });
  }
});

app.post('/api/party/respond', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await respondPartyInvite(
      body.userId,
      body.decision || 'accept',
      getCleanParam(body.inviteId) || null,
      {
        expectedUserId: getCleanParam(body.expectedUserId) || null,
        ownerId: getCleanParam(body.ownerId) || null,
      },
    );
    return res.status(result.status >= 500 ? result.status : 200).json(result);
  } catch (err) {
    console.error('[Server] /api/party/respond error:', err);
    return res.status(500).json({ success: false, error: 'PARTY_RESPOND_FAILED', message: err.message });
  }
});

app.post('/api/party/leave', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await leaveOrDisbandParty(body.userId, {
      ownerId: getCleanParam(body.ownerId) || null,
    });
    return res.status(result.status >= 500 ? result.status : 200).json(result);
  } catch (err) {
    console.error('[Server] /api/party/leave error:', err);
    return res.status(500).json({ success: false, error: 'PARTY_LEAVE_FAILED', message: err.message });
  }
});

app.post('/api/party/kick', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await kickPartyMember(body.userId || body.leaderId, body.targetUserId || body.target, {
      ownerId: getCleanParam(body.ownerId) || null,
    });
    return res.status(result.status >= 500 ? result.status : 200).json(result);
  } catch (err) {
    console.error('[Server] /api/party/kick error:', err);
    return res.status(500).json({ success: false, error: 'PARTY_KICK_FAILED', message: err.message });
  }
});

app.post('/api/party/transfer', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await transferPartyLeader(body.userId || body.leaderId, body.targetUserId || body.target, {
      ownerId: getCleanParam(body.ownerId) || null,
    });
    return res.status(result.status >= 500 ? result.status : 200).json(result);
  } catch (err) {
    console.error('[Server] /api/party/transfer error:', err);
    return res.status(500).json({ success: false, error: 'PARTY_TRANSFER_FAILED', message: err.message });
  }
});

// Spirit Veins (/linhmach) & Team Battle Canvas
app.get('/api/vein/overview', async (req, res) => {
  try {
    const forceOpen = req.query.force === '1' && hasValidBackendApiKey(req);
    const result = await getSpiritVeinsOverview(req.query.userId || null, {
      forceOpen,
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/vein/overview error:', err);
    return res.status(500).json({ success: false, error: 'VEIN_OVERVIEW_FAILED', message: err.message });
  }
});

app.post('/api/vein/challenge', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await challengeSpiritVein(body.userId, body.slotIndex ?? body.slot ?? body.tierGroup ?? body.group ?? 1, {
      forceOpen: Boolean(body.forceOpen),
      ownerId: getCleanParam(body.ownerId) || null,
    });
    return res.status(result.status >= 500 ? result.status : 200).json(result);
  } catch (err) {
    console.error('[Server] /api/vein/challenge error:', err);
    return res.status(500).json({ success: false, error: 'VEIN_CHALLENGE_FAILED', message: err.message });
  }
});

app.post('/api/vein/settle-expired', requireBackendApiKey, async (req, res) => {
  try {
    const settled = await settleExpiredSpiritVeins();
    return res.json({ success: true, settled_count: settled.length, settled });
  } catch (err) {
    console.error('[Server] /api/vein/settle-expired error:', err);
    return res.status(500).json({ success: false, error: 'VEIN_SETTLE_FAILED', message: err.message });
  }
});

app.post('/api/vein/battle/:battleId/render-all', async (req, res) => {
  try {
    const cleanBid = String(req.params.battleId || '').trim();
    const out = await renderAllTeamBattleTurnsOnDemand(cleanBid);
    return res.status(out.found ? 200 : 404).json(out);
  } catch (err) {
    console.error('[Server] /api/vein/battle/:battleId/render-all error:', err);
    return res.status(500).json({ success: false, error: 'VEIN_RENDER_ALL_FAILED', message: err.message });
  }
});

app.get('/api/vein/battle/:battleId/turn/:turnSpec', async (req, res) => {
  try {
    const cleanBid = String(req.params.battleId || '').trim();
    const turnNum = Math.max(0, parseInt(String(req.params.turnSpec || '').replace(/\.(webp|png)$/i, ''), 10) || 0);
    const buf = await renderSingleTeamBattleTurnOnDemand(cleanBid, turnNum);
    if (!buf) {
      return res.status(404).json({ success: false, error: 'VEIN_TURN_NOT_FOUND', message: 'Không tìm thấy hiệp chiến báo Linh Mạch hoặc đã hết hạn 6 giờ.' });
    }
    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('Content-Length', buf.length);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.send(buf);
  } catch (err) {
    console.error('[Server] /api/vein/battle/:battleId/turn error:', err);
    return res.status(500).json({ success: false, error: 'VEIN_TURN_RENDER_FAILED', message: err.message });
  }
});

app.get('/api/vein/battle/:battleId/view', async (req, res) => {
  try {
    const cleanBid = String(req.params.battleId || '').replace(/\.(html|json)$/i, '').trim();
    const { found, html } = await renderTeamBattleLogHtml(cleanBid);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=1800');
    return res.status(found ? 200 : 404).send(html);
  } catch (err) {
    console.error('[Server] /api/vein/battle/:battleId/view error:', err);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    const safeErrText = escapeHtmlServer(sanitizePublicErrorMessage(err?.message || 'Lỗi máy chủ nội bộ.'));
    return res.status(500).send(`<h1>Lỗi hiển thị Nhật Ký Chiến Báo Linh Mạch</h1><p>${safeErrText}</p>`);
  }
});

app.post('/api/vein/logs', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const battleId = getCleanParam(body.battleId);
    const lockState = getBetBattleLockState(battleId);
    if (lockState.locked) return respondBetLocked(res, lockState);
    const payload = await getTeamBattleLogPayload({
      battleId,
      userId: getCleanParam(body.userId),
    });
    return res.status(200).json(payload);
  } catch (err) {
    console.error('[Server] /api/vein/logs error:', err);
    const safeMsg = sanitizePublicErrorMessage(err?.message || 'Không thể tải nhật ký chiến báo Linh Mạch.');
    return res.status(500).json({
      success: false,
      error: 'VEIN_LOGS_FAILED',
      title: `${uiEm('ui_warn')} KHÔNG THỂ TẢI NHẬT KÝ LINH MẠCH`,
      description: safeMsg,
      message: safeMsg,
      webLogUrl: 'https://wiki.thodong.com/',
    });
  }
});

app.get('/api/vein/battle/:battleId', async (req, res) => {
  try {
    const raw = String(req.params.battleId || '');
    const isPng = raw.toLowerCase().endsWith('.png');
    const cleanBid = raw.replace(/\.(webp|png)$/i, '');
    const cacheSlot = isPng ? 'team_final_png' : 'team_final';
    const cachedBuf = getCachedTurnBuffer(cleanBid, cacheSlot);
    if (cachedBuf) {
      res.setHeader('Content-Type', isPng ? 'image/png' : 'image/webp');
      res.setHeader('Cache-Control', 'public, max-age=1800');
      return res.send(cachedBuf);
    }
    const report = await loadTeamBattleReport(cleanBid);
    if (!report) {
      return res.status(404).json({ success: false, error: 'TEAM_BATTLE_NOT_FOUND', message: 'Chiến báo tổ đội đã hết hạn lưu trữ (tối đa 6 giờ).' });
    }
    const buf = await withCanvasRenderSlot(`vein:${cleanBid}:${isPng ? 'png' : 'webp'}`, async () => {
      const lateHit = getCachedTurnBuffer(cleanBid, cacheSlot);
      if (lateHit) return lateHit;
      const rendered = await renderTeamBattleCard(report, { format: isPng ? 'png' : 'webp', renderTarget: 'team_battle' });
      if (rendered) {
      const remTtlMs = report?.expiresAtMs ? Math.max(60_000, Number(report.expiresAtMs) - Date.now()) : undefined;
      setCachedTurnBuffer(cleanBid, cacheSlot, rendered, remTtlMs);
    }
      return rendered;
    });
    res.setHeader('Content-Type', isPng ? 'image/png' : 'image/webp');
    res.setHeader('Cache-Control', 'public, max-age=1800');
    return res.send(buf);
  } catch (err) {
    console.error('[Server] /api/vein/battle error:', err);
    return res.status(500).json({ success: false, error: 'TEAM_BATTLE_RENDER_FAILED', message: err.message });
  }
});

// Explorer Map Exploration (/explorer)
app.get('/api/explorer/map.webp', (req, res) => {
  if (ENABLE_R2_CDN) {
    return res.redirect(302, publicAssetUrl('assets/maps/explorer_world_map_v14.webp'));
  }
  const mapPath = path.join(PROJECT_ROOT, 'assets', 'maps', 'explorer_world_map_v14.webp');
  res.setHeader('Content-Type', 'image/webp');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  return res.sendFile(mapPath);
});

function ensureExplorerMapImageUrl(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return payload;
  const rawMap = typeof payload.map_image_url === 'string' ? payload.map_image_url.trim() : '';
  return {
    ...payload,
    map_image_url: /^https?:\/\//i.test(rawMap) ? rawMap : '',
  };
}

function ensureStonesMediaFields(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return payload;
  const rawImg = typeof payload.image_url === 'string' ? payload.image_url.trim() : '';
  const rawThumb = typeof payload.thumbnail_url === 'string' ? payload.thumbnail_url.trim() : '';
  const imageUrl = /^https?:\/\//i.test(rawImg) ? rawImg : SAFE_FALLBACK_STONES_IMAGE;
  const thumbnailUrl = /^https?:\/\//i.test(rawThumb) ? rawThumb : SAFE_FALLBACK_THUMB;
  return {
    ...payload,
    image_url: imageUrl,
    thumbnail_url: thumbnailUrl,
    has_image: 'true',
  };
}

function ensureAlchemyErrorFields(payload, fallbackErrTitle = `${uiEm('ui_warn')} KHÔNG THỂ THỰC HIỆN`) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return payload;
  if (payload.success !== false) return payload;
  const cleanMsg = sanitizePublicErrorMessage(
    String(payload.error_message || payload.message || payload.description || 'Hệ thống Đan Phòng đang bận tạm thời, đạo hữu vui lòng thử lại sau ít giây nhé!').trim(),
  );
  const cleanTitle = String(payload.error_title || payload.title || fallbackErrTitle).trim();
  const hasRealF1Name = typeof payload.f1_name === 'string' && payload.f1_name.trim() && payload.f1_name !== '\u200b';
  const hasRealF1Value = typeof payload.f1_value === 'string' && payload.f1_value.trim() && payload.f1_value !== '\u200b';
  const hasRealF2Name = typeof payload.f2_name === 'string' && payload.f2_name.trim() && payload.f2_name !== '\u200b';
  const hasRealF2Value = typeof payload.f2_value === 'string' && payload.f2_value.trim() && payload.f2_value !== '\u200b';
  return {
    ...payload,
    title: payload.title || cleanTitle,
    description: sanitizePublicErrorMessage(payload.description || cleanMsg),
    message: sanitizePublicErrorMessage(payload.message || cleanMsg),
    ui_variant: payload.ui_variant || 'error',
    f1_name: hasRealF1Name ? payload.f1_name : 'Trạng Thái',
    f1_value: hasRealF1Value ? sanitizePublicErrorMessage(payload.f1_value) : cleanMsg,
    f2_name: hasRealF2Name ? payload.f2_name : 'Hướng Dẫn',
    f2_value: hasRealF2Value ? payload.f2_value : 'Đạo hữu vui lòng kiểm tra lại thao tác hoặc gõ `/luyendan` sau ít giây.',
    footer: (typeof payload.footer === 'string' && payload.footer.trim()) ? payload.footer : 'Đan Phòng SuMi',
    has_error_msg: 'true',
    error_title: cleanTitle,
    error_message: cleanMsg,
  };
}

app.get('/api/explorer/hub/:userId', requireUpdateAck, async (req, res) => {
  try {
    const avatar = getCleanParam(req.query.avatar, req.query.avatarUrl);
    const result = await getExplorerHub(req.params.userId, {
      username: getCleanParam(req.query.username),
      fallbackUsername: getCleanParam(req.query.fallback_name),
      avatar,
      avatarUrl: avatar,
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(ensureExplorerMapImageUrl(result));
  } catch (err) {
    console.error('[Server] /api/explorer/hub error:', err);
    const status = Number(err?.status) >= 500 ? Number(err.status) : 500;
    return res.status(status).json({
      success: false,
      error: 'EXPLORER_HUB_FAILED',
      message: sanitizePublicErrorMessage(err.message),
      map_image_url: '',
    });
  }
});

app.get('/api/explorer/loadout/:userId', requireUpdateAck, async (req, res) => {
  try {
    const result = await getExplorerLoadoutEditor(req.params.userId, req.query.tab || 'pet');
    return res.status(result.status || (result.success ? 200 : 400)).json(ensureExplorerMapImageUrl(result));
  } catch (err) {
    console.error('[Server] /api/explorer/loadout GET error:', err);
    const status = Number(err?.status) >= 500 ? Number(err.status) : 500;
    return res.status(status).json({
      success: false,
      error: 'EXPLORER_LOADOUT_GET_FAILED',
      message: sanitizePublicErrorMessage(err.message),
      map_image_url: '',
    });
  }
});

app.post('/api/explorer/loadout', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await saveExplorerLoadout(body.userId, {
      slotType: body.slotType,
      slotValue: body.slotValue,
      petId: body.petId,
      weaponId: body.weaponId,
      gemId: body.gemId,
      soulId: body.soulId,
      domainId: body.domainId,
    });
    return res.status(200).json(ensureExplorerMapImageUrl(result));
  } catch (err) {
    console.error('[Server] /api/explorer/loadout POST error:', err);
    return respondSafe200(res, {
      success: false,
      error: 'EXPLORER_LOADOUT_SAVE_FAILED',
      message: err.message,
      map_image_url: '',
    }, 'Lỗi Trang Bị Thám Hiểm');
  }
});

app.post('/api/explorer/select-step', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await selectExplorerPlanStep(body.userId, body.step || 'duration', body.value);
    return res.status(200).json(ensureExplorerMapImageUrl(result));
  } catch (err) {
    console.error('[Server] /api/explorer/select-step error:', err);
    return respondSafe200(res, {
      success: false,
      error: 'EXPLORER_STEP_FAILED',
      message: err.message,
      map_image_url: '',
    }, 'Lỗi Chọn Bước Thám Hiểm');
  }
});

app.post('/api/explorer/buy-food', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await buyAndSelectExplorerFood(body.userId, body.foodId || body.itemId);
    return res.status(200).json(ensureExplorerMapImageUrl(result));
  } catch (err) {
    console.error('[Server] /api/explorer/buy-food error:', err);
    return respondSafe200(res, {
      success: false,
      error: 'EXPLORER_BUY_FOOD_FAILED',
      message: err.message,
      map_image_url: '',
    }, 'Lỗi Mua Lương Thực');
  }
});

app.post('/api/explorer/start', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await startExpedition(body.userId, {
      durationHours: body.durationHours,
      mapId: body.mapId,
      foodId: body.foodId,
    });
    return res.status(200).json(ensureExplorerMapImageUrl(result));
  } catch (err) {
    console.error('[Server] /api/explorer/start error:', err);
    return respondSafe200(res, {
      success: false,
      error: 'EXPLORER_START_FAILED',
      message: err.message,
      map_image_url: '',
    }, 'Lỗi Xuất Phát Thám Hiểm');
  }
});

app.post('/api/explorer/claim', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await claimExpedition(body.userId, {});
    return res.status(200).json(ensureExplorerMapImageUrl(result));
  } catch (err) {
    console.error('[Server] /api/explorer/claim error:', err);
    return respondSafe200(res, {
      success: false,
      error: 'EXPLORER_CLAIM_FAILED',
      message: err.message,
      map_image_url: '',
    }, 'Lỗi Nhận Thưởng Thám Hiểm');
  }
});

app.post('/api/explorer/revive', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await reviveInjuredUniquePet(body.userId);
    return res.status(200).json(ensureExplorerMapImageUrl(result));
  } catch (err) {
    console.error('[Server] /api/explorer/revive error:', err);
    return respondSafe200(res, {
      success: false,
      error: 'EXPLORER_REVIVE_FAILED',
      message: err.message,
      map_image_url: '',
    }, 'Lỗi Hồi Phục Linh Thú');
  }
});

app.get('/api/explorer/map-board', async (req, res) => {
  try {
    const result = await getExplorerMapBoard(req.query.userId || null);
    return res.status(result.status || (result.success ? 200 : 400)).json(ensureExplorerMapImageUrl(result));
  } catch (err) {
    console.error('[Server] /api/explorer/map-board error:', err);
    const status = Number(err?.status) >= 500 ? Number(err.status) : 500;
    return res.status(status).json({
      success: false,
      error: 'EXPLORER_MAP_BOARD_FAILED',
      message: sanitizePublicErrorMessage(err.message),
      map_image_url: '',
    });
  }
});

// ==========================================
// VER 1.6 EXPANSION ROUTES (LUCK POTION, /gieoque & /dothach)
// ==========================================

app.get('/api/luck/status/:userId', requireUpdateAck, async (req, res) => {
  try {
    const cleanId = sanitizeUserId(req.params.userId);
    if (!cleanId) return res.status(400).json({ success: false, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' });
    const data = await getEffectiveLuckAndFortune(cleanId);
    return res.status(200).json({ success: true, user_id: cleanId, ...data });
  } catch (err) {
    console.error('[Server] /api/luck/status error:', err);
    return res.status(500).json({ success: false, error: 'LUCK_STATUS_FAILED', message: err.message });
  }
});

app.post('/api/luck/incense', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await lightSpiritIncense(body.userId, {
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return respondSafe200(res, result, 'Thắp Linh Hương');
  } catch (err) {
    console.error('[Server] /api/luck/incense error:', err);
    return respondSafe200(res, {
      success: false,
      error: 'LUCK_INCENSE_FAILED',
      title: 'KHÔNG THỂ THẮP LINH HƯƠNG LÚC NÀY',
      description: err.message || 'Máy chủ đang tạm bận, vui lòng thử lại sau!',
      message: err.message || 'Máy chủ đang tạm bận, vui lòng thử lại sau!',
    }, 'KHÔNG THỂ THẮP LINH HƯƠNG LÚC NÀY');
  }
});

app.post('/api/tea/brew', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await brewTea(body.userId, {
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return respondSafe200(res, result, 'Trà Đạo Tiên Giới');
  } catch (err) {
    console.error('[Server] /api/tea/brew error:', err);
    return respondSafe200(res, {
      success: false,
      error: 'TEA_BREW_FAILED',
      title: 'KHÔNG THỂ PHA TRÀ LÚC NÀY',
      description: err.message || 'Máy chủ đang tạm bận, vui lòng thử lại sau!',
      message: err.message || 'Máy chủ đang tạm bận, vui lòng thử lại sau!',
    }, 'KHÔNG THỂ PHA TRÀ LÚC NÀY');
  }
});

app.post('/api/tea/join', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await joinTeaPot(body.sessionId || body.sessionKey, body.userId || body.guestUserId, {
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return respondSafe200(res, result, 'Ké Chén Linh Trà');
  } catch (err) {
    console.error('[Server] /api/tea/join error:', err);
    return respondSafe200(res, {
      success: false,
      error: 'TEA_JOIN_FAILED',
      title: 'KHÔNG THỂ KÉ CHÉN LÚC NÀY',
      description: err.message || 'Máy chủ đang tạm bận, vui lòng thử lại sau!',
      message: err.message || 'Máy chủ đang tạm bận, vui lòng thử lại sau!',
    }, 'KHÔNG THỂ KÉ CHÉN LÚC NÀY');
  }
});

app.post('/api/potion/use', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await activateLuckPotion(body.userId, body.potionId);
    return res.status(result.status || (result.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/potion/use error:', err);
    return res.status(500).json({ success: false, error: 'POTION_USE_FAILED', message: err.message });
  }
});

const handleGieoQueIncense = async (req, res) => {
  try {
    const body = req.body || {};
    const uid = getCleanParam(body.userId, body.user_id) || body.userId;
    const result = await lightSpiritIncense(uid, {
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('spirit_incense_burner', em('su_sparkle'))} THẮP LINH HƯƠNG`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ THẮP LINH HƯƠNG`,
      okColor: '#ec4899',
    });
  } catch (err) {
    console.error('[Server] /api/gieoque/incense error:', err);
    return sendBotGhostCatchError(req, res, 'LUCK_INCENSE_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ THẮP LINH HƯƠNG`);
  }
};

const handleGieoQueMain = async (req, res) => {
  try {
    const body = req.body || {};
    const uid = getCleanParam(body.userId, body.user_id) || body.userId;
    const rawAction = String(body.action || '').trim().toLowerCase();
    const userOpts = {
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    };
    if (rawAction === 'incense' || rawAction === 'thaplinhhuong' || rawAction === 'light_incense') {
      const result = await lightSpiritIncense(uid, userOpts);
      return sendBotGhostCompatibleJson(req, res, result, {
        ok: `${em('spirit_incense_burner', em('su_sparkle'))} THẮP LINH HƯƠNG`,
        err: `${uiEm('ui_warn')} KHÔNG THỂ THẮP LINH HƯƠNG`,
        okColor: '#ec4899',
      });
    }
    if (rawAction === 'reroll') {
      const result = await rerollDailyFortune(uid, userOpts);
      return sendBotGhostCompatibleJson(req, res, result, {
        ok: `${em('su_realm_star')} CẦU AN GIẢI HẠN`,
        err: `${uiEm('ui_warn')} KHÔNG THỂ CẦU AN GIẢI HẠN`,
      });
    }
    const result = await drawDailyFortune(uid, userOpts);
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('su_realm_star')} GIEO QUẺ ĐẦU NGÀY`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ GIEO QUẺ`,
    });
  } catch (err) {
    console.error('[Server] /api/fortune/draw error:', err);
    return sendBotGhostCatchError(req, res, 'FORTUNE_DRAW_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ GIEO QUẺ`);
  }
};

app.post('/api/fortune/draw', requireBackendApiKey, requireUpdateAck, handleGieoQueMain);
app.post('/api/gieoque', requireBackendApiKey, requireUpdateAck, handleGieoQueMain);
app.post('/api/gieoque/incense', requireBackendApiKey, requireUpdateAck, handleGieoQueIncense);
app.post('/api/fortune/incense', requireBackendApiKey, requireUpdateAck, handleGieoQueIncense);

app.post('/api/fortune/reroll', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await rerollDailyFortune(body.userId || body.user_id, {
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('su_realm_star')} CẦU AN GIẢI HẠN`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ CẦU AN GIẢI HẠN`,
    });
  } catch (err) {
    console.error('[Server] /api/fortune/reroll error:', err);
    return sendBotGhostCatchError(req, res, 'FORTUNE_REROLL_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ CẦU AN GIẢI HẠN`);
  }
});

app.get('/api/stones/stall/:userId', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const result = await getStoneStall(req.params.userId, req.query.tier, {
      username: getCleanParam(req.query.username),
      fallbackUsername: getCleanParam(req.query.fallback_name),
      avatarUrl: getCleanParam(req.query.avatar),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(ensureStonesMediaFields(result));
  } catch (err) {
    console.error('[Server] /api/stones/stall error:', err);
    return res.status(500).json(ensureStonesMediaFields({
      success: false,
      error: 'STONES_STALL_FAILED',
      message: sanitizePublicErrorMessage(err.message),
    }));
  }
});

app.post('/api/stones/preview', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await previewStallStone(body.userId, body.tier, stripAutorollPlaceholder(body.slotIndex) ?? body.slotIndex, {
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(ensureStonesMediaFields(result));
  } catch (err) {
    console.error('[Server] /api/stones/preview error:', err);
    return res.status(500).json(ensureStonesMediaFields({
      success: false,
      error: 'STONES_PREVIEW_FAILED',
      message: sanitizePublicErrorMessage(err.message),
    }));
  }
});

app.post('/api/stones/reroll', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await rerollStoneStall(body.userId, body.tier, {
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(ensureStonesMediaFields(result));
  } catch (err) {
    console.error('[Server] /api/stones/reroll error:', err);
    return res.status(500).json(ensureStonesMediaFields({
      success: false,
      error: 'STONES_REROLL_FAILED',
      message: sanitizePublicErrorMessage(err.message),
    }));
  }
});

app.post('/api/stones/cut', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await cutStallStone(body.userId, body.tier, stripAutorollPlaceholder(body.slotIndex) ?? body.slotIndex, {
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(ensureStonesMediaFields(result));
  } catch (err) {
    console.error('[Server] /api/stones/cut error:', err);
    return res.status(500).json(ensureStonesMediaFields({
      success: false,
      error: 'STONES_CUT_FAILED',
      message: sanitizePublicErrorMessage(err.message),
    }));
  }
});

app.post('/api/stones/claim-supreme', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await claimSupremeStonePick(body.userId, body.category, {
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return res.status(result.status || (result.success ? 200 : 400)).json(ensureStonesMediaFields(result));
  } catch (err) {
    console.error('[Server] /api/stones/claim-supreme error:', err);
    return res.status(500).json(ensureStonesMediaFields({
      success: false,
      error: 'STONES_CLAIM_SUPREME_FAILED',
      message: sanitizePublicErrorMessage(err.message),
    }));
  }
});

// ==========================================
// VER 1.6.1 ALCHEMY ROUTES (LÒ LUYỆN ĐAN /luyendan)
// ==========================================

app.get('/api/alchemy/status/:userId', requireUpdateAck, async (req, res) => {
  try {
    const result = await getAlchemyStatus(req.params.userId, {
      username: getCleanParam(req.query.username),
      fallbackUsername: getCleanParam(req.query.fallback_name),
      avatarUrl: getCleanParam(req.query.avatar),
    });
    return res.status(result.status || 200).json(ensureAlchemyErrorFields(result));
  } catch (err) {
    console.error('[Server] /api/alchemy/status error:', err);
    return res.status(500).json(ensureAlchemyErrorFields({
      success: false,
      error: 'ALCHEMY_STATUS_FAILED',
      message: err.message,
    }));
  }
});

app.post('/api/alchemy/brew', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const cleanBrewSlot = stripAutorollPlaceholder(body.slotIndex);
    const result = await startBrew(body.userId, body.recipeId, {
      slotIndex: cleanBrewSlot !== null ? Number(cleanBrewSlot) : undefined,
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return res.status(result.status || 200).json(ensureAlchemyErrorFields(result));
  } catch (err) {
    console.error('[Server] /api/alchemy/brew error:', err);
    return res.status(500).json(ensureAlchemyErrorFields({
      success: false,
      error: 'ALCHEMY_BREW_FAILED',
      message: err.message,
    }));
  }
});

app.post('/api/alchemy/harvest', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await harvestBatch(body.userId, {
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return res.status(result.status || 200).json(ensureAlchemyErrorFields(result));
  } catch (err) {
    console.error('[Server] /api/alchemy/harvest error:', err);
    return res.status(500).json(ensureAlchemyErrorFields({
      success: false,
      error: 'ALCHEMY_HARVEST_FAILED',
      message: err.message,
    }));
  }
});

app.post('/api/alchemy/upgrade', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await upgradeFurnace(body.userId, {
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return res.status(result.status || 200).json(ensureAlchemyErrorFields(result));
  } catch (err) {
    console.error('[Server] /api/alchemy/upgrade error:', err);
    return res.status(500).json(ensureAlchemyErrorFields({
      success: false,
      error: 'ALCHEMY_UPGRADE_FAILED',
      message: err.message,
    }));
  }
});

app.post('/api/alchemy/unlock-slot2', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await unlockSecondFurnace(body.userId, {
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return res.status(result.status || 200).json(ensureAlchemyErrorFields(result));
  } catch (err) {
    console.error('[Server] /api/alchemy/unlock-slot2 error:', err);
    return res.status(500).json(ensureAlchemyErrorFields({
      success: false,
      error: 'ALCHEMY_UNLOCK_SLOT2_FAILED',
      message: err.message,
    }));
  }
});

app.post('/api/alchemy/repair', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await repairFurnace(body.userId, {
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return res.status(result.status || 200).json(ensureAlchemyErrorFields(result));
  } catch (err) {
    console.error('[Server] /api/alchemy/repair error:', err);
    return res.status(500).json(ensureAlchemyErrorFields({
      success: false,
      error: 'ALCHEMY_REPAIR_FAILED',
      message: err.message,
    }));
  }
});

app.post('/api/alchemy/notifications/next', requireBackendApiKey, async (req, res) => {
  try {
    const result = await claimNextAlchemyDmNotification();
    return res.status(200).json(result);
  } catch (err) {
    console.error('[Server] /api/alchemy/notifications/next error:', err);
    return res.status(500).json({ success: false, has_notification: false, error: err.message });
  }
});

// ==================== TIẾN HÓA CHÂN THẦN (/tienhoa — Ver 1.7) ====================
function normalizeEvolutionEndpointPayload(result = {}) {
  const description = String(result?.description || result?.message || '');
  const message = String(result?.message || result?.description || '');
  return {
    ...result,
    title: result?.title || 'TIẾN HÓA CHÂN THẦN',
    description,
    message,
    evolved_image_url: result?.evolved_image_url ?? '',
  };
}

app.get('/api/tienhoa/hub/:userId', requireUpdateAck, async (req, res) => {
  try {
    const tab = getCleanParam(req.query.tab) || 'overview';
    const result = await getEvolutionHub(req.params.userId, { tab });
    const httpStatus = result?.error === 'INVALID_USER_ID' ? (result.status || 400) : (result.status || 200);
    return res.status(httpStatus).json(normalizeEvolutionEndpointPayload(result));
  } catch (err) {
    console.error('[Server] /api/tienhoa/hub error:', err);
    return res.status(500).json(normalizeEvolutionEndpointPayload({ success: false, error: 'EVO_HUB_FAILED', message: err.message }));
  }
});

app.post('/api/tienhoa/evolve', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await evolveUniquePet(body.userId, {
      petId: body.petId,
      petType: getCleanParam(body.petType),
      ltTier: body.ltTier,
      ltAmount: body.ltAmount,
    });
    const httpStatus = result?.error === 'INVALID_USER_ID' ? (result.status || 400) : 200;
    return res.status(httpStatus).json(normalizeEvolutionEndpointPayload(result));
  } catch (err) {
    console.error('[Server] /api/tienhoa/evolve error:', err);
    return res.status(500).json(normalizeEvolutionEndpointPayload({ success: false, error: 'EVO_EVOLVE_FAILED', message: err.message }));
  }
});

app.post('/api/tienhoa/craft-crystal', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await craftEvoCrystal(body.userId, {
      targetPetId: body.targetPetId,
      targetPetType: getCleanParam(body.targetPetType),
      targetAsset: getCleanParam(body.targetAsset || body.targetPetType),
      confirmed: Boolean(body.confirmed),
    });
    const httpStatus = result?.error === 'INVALID_USER_ID' ? (result.status || 400) : 200;
    return res.status(httpStatus).json(normalizeEvolutionEndpointPayload(result));
  } catch (err) {
    console.error('[Server] /api/tienhoa/craft-crystal error:', err);
    return res.status(500).json(normalizeEvolutionEndpointPayload({ success: false, error: 'EVO_CRAFT_FAILED', message: err.message }));
  }
});

// ==================== VER 2.0 / 2.6 TIẾN HÓA VŨ KHÍ & BẢO NGỌC & HỒN NGUYÊN & THÁP TẦNG 500 ====================
app.post(['/api/evolution/weapon', '/api/evolution/gem', '/api/evolution/soul', '/api/evolution/equip'], requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const itemRef = getCleanParam(body.itemId ?? body.weaponId ?? body.gemId ?? body.soulId ?? body.id);
    const result = await evolveWeapon(body.userId, itemRef, {
      sacrificeItemId: getCleanParam(body.sacrificeItemId),
    });
    const httpStatus = result?.error === 'INVALID_USER_ID' ? (result.status || 400) : 200;
    return res.status(httpStatus).json(normalizeEvolutionEndpointPayload(result));
  } catch (err) {
    console.error('[Server] /api/evolution/weapon error:', err);
    return res.status(500).json(normalizeEvolutionEndpointPayload({ success: false, error: 'EVO_WEAPON_FAILED', message: err.message }));
  }
});

app.post('/api/evolution/craft-binh-tinh', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await craftChanThanBinhTinh(body.userId, {
      sacrificeItemId: getCleanParam(body.sacrificeItemId),
      targetAsset: getCleanParam(body.targetAsset),
    });
    const httpStatus = result?.error === 'INVALID_USER_ID' ? (result.status || 400) : 200;
    return res.status(httpStatus).json(normalizeEvolutionEndpointPayload(result));
  } catch (err) {
    console.error('[Server] /api/evolution/craft-binh-tinh error:', err);
    return res.status(500).json(normalizeEvolutionEndpointPayload({ success: false, error: 'CRAFT_BINH_TINH_FAILED', message: err.message }));
  }
});

app.post('/api/evolution/hon-nguyen', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await evolveHonNguyen(body.userId, body.petId, {
      petType: getCleanParam(body.petType),
    });
    const httpStatus = result?.error === 'INVALID_USER_ID' ? (result.status || 400) : 200;
    return res.status(httpStatus).json(normalizeEvolutionEndpointPayload(result));
  } catch (err) {
    console.error('[Server] /api/evolution/hon-nguyen error:', err);
    return res.status(500).json(normalizeEvolutionEndpointPayload({ success: false, error: 'EVO_HON_NGUYEN_FAILED', message: err.message }));
  }
});

app.post('/api/quest/tower500-claim', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await claimTower500VeteranBonus(body.userId);
    const httpStatus = result?.error === 'INVALID_USER_ID' ? (result.status || 400) : 200;
    return res.status(httpStatus).json(normalizeEvolutionEndpointPayload(result));
  } catch (err) {
    console.error('[Server] /api/quest/tower500-claim error:', err);
    return res.status(500).json(normalizeEvolutionEndpointPayload({ success: false, error: 'TOWER500_CLAIM_FAILED', message: err.message }));
  }
});

// =========================================================================
// ĐÀI QUAY TRẤN & CỨU CỰC TRẤN BẢO 3 DẠNG (SuMi Ver 2.6 Expansion)
// =========================================================================
function sendBotGhostCompatibleJson(req, res, result, defaultTitle = {}) {
  const safeRes = result && typeof result === 'object' ? { ...result } : { success: false, status: 500, message: 'Lỗi không xác định.' };
  sanitizePayloadErrorFieldsInPlace(safeRes);
  const isOk = Boolean(safeRes.success);
  const safeDesc = sanitizePublicErrorMessage(safeRes.description || safeRes.message || '');
  const safeMsg = sanitizePublicErrorMessage(safeRes.message || safeRes.description || '');
  const enriched = {
    ...safeRes,
    update_required: String(safeRes.update_required || 'false'),
    needs_update_ack: String(safeRes.needs_update_ack || 'false'),
    title: sanitizePublicErrorMessage(safeRes.title || (isOk ? (defaultTitle.ok || `${em('su_realm_star')} THAO TÁC THÀNH CÔNG`) : (defaultTitle.err || `${uiEm('ui_warn')} THAO TÁC CHƯA THÀNH CÔNG`))),
    description: safeDesc,
    message: safeMsg || safeDesc,
    color: safeRes.color || (isOk ? (defaultTitle.okColor || '#f59e0b') : '#ef4444'),
  };
  sanitizePayloadErrorFieldsInPlace(enriched);
  const rawStatus = Number(safeRes.status || 200);
  const isBg = defaultTitle.always200On4xx === true || String(req.query?.bg || '') === '1';
  const httpStatus = isBg && rawStatus >= 400 && rawStatus < 500 ? 200 : rawStatus;
  return res.status(httpStatus).json(enriched);
}

function sendBotGhostCatchError(req, res, errorCode, err, errTitle = `${uiEm('ui_warn')} LỖI HỆ THỐNG`) {
  const safeMessage = sanitizePublicErrorMessage(String(err?.message || '')) || PUBLIC_DB_ERROR_REPLACEMENT;
  return sendBotGhostCompatibleJson(req, res, {
    success: false,
    status: 500,
    error: errorCode,
    message: safeMessage,
    description: safeMessage,
  }, { err: errTitle });
}

app.get('/api/signature-gacha/hub/:userId', requireUpdateAck, async (req, res) => {
  try {
    const result = await getSignatureGachaHub(req.params.userId);
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${tierEmoji('cuu_cuc')} ĐÀI QUAY TRẤN BỂ MỞ — CỨU CỰC TRẤN BẢO`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ MỞ ĐÀI QUAY TRẤN`,
    });
  } catch (err) {
    console.error('[Server] /api/signature-gacha/hub error:', err);
    return sendBotGhostCatchError(req, res, 'SIGNATURE_HUB_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ MỞ ĐÀI QUAY TRẤN`);
  }
});

app.post('/api/signature-gacha/buy-tickets', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await buySignatureTickets(body.userId || body.user_id, {
      method: body.method || body.currency || 'tt',
      bundles: body.bundles ?? body.quantity,
      tickets: body.tickets,
      amount: body.amount,
    });
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${tierEmoji('cuu_cuc')} ĐỔI VÉ CẦU TRẤN THÀNH CÔNG`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ ĐỔI VÉ CẦU TRẤN`,
      okColor: '#10b981',
    });
  } catch (err) {
    console.error('[Server] /api/signature-gacha/buy-tickets error:', err);
    return sendBotGhostCatchError(req, res, 'SIGNATURE_BUY_TICKETS_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ ĐỔI VÉ CẦU TRẤN`);
  }
});

app.post('/api/signature-gacha/wishlist', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await setSignatureWishlistPet(body.userId || body.user_id, {
      petType: body.petType ?? body.pet_type ?? body.wishlistPet ?? body.wishlist_pet,
    });
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${tierEmoji('cuu_cuc')} ĐÃ CẬP NHẬT PET TÂM NGUYỆN`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ CHỌN PET TÂM NGUYỆN`,
      okColor: '#10b981',
    });
  } catch (err) {
    console.error('[Server] /api/signature-gacha/wishlist error:', err);
    return sendBotGhostCatchError(req, res, 'SIGNATURE_WISHLIST_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ CHỌN PET TÂM NGUYỆN`);
  }
});

app.post('/api/signature-gacha/roll', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await rollSignatureGacha(body.userId || body.user_id, {
      count: body.count ?? 1,
      payWith: body.payWith || body.payment || 'auto',
      wishlistPet: body.wishlistPet ?? body.wishlist_pet ?? body.petType ?? body.pet_type,
    });
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${tierEmoji('cuu_cuc')} KẾT QUẢ ĐÀI QUAY TRẤN`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ QUAY ĐÀI QUAY TRẤN`,
      okColor: '#10b981',
    });
  } catch (err) {
    console.error('[Server] /api/signature-gacha/roll error:', err);
    return sendBotGhostCatchError(req, res, 'SIGNATURE_ROLL_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ QUAY ĐÀI QUAY TRẤN`);
  }
});

app.post('/api/signature-relic/awaken', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await awakenSignatureRelic(body.userId || body.user_id, {
      itemId: body.itemId || body.item_id,
    });
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${tierEmoji('cuu_cuc')} THỨC TỈNH TRẤN BẢO THÀNH CÔNG`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ THỨC TỈNH TRẤN BẢO`,
      okColor: '#10b981',
    });
  } catch (err) {
    console.error('[Server] /api/signature-relic/awaken error:', err);
    return sendBotGhostCatchError(req, res, 'SIGNATURE_AWAKEN_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ THỨC TỈNH TRẤN BẢO`);
  }
});

app.get('/api/signature-relic/catalog', async (req, res) => {
  try {
    const result = getSignatureRelicCatalogSummary({
      ownerPetId: getCleanParam(req.query.ownerPetId || req.query.pet_type),
      slot: getCleanParam(req.query.slot),
    });
    return res.status(200).json(result);
  } catch (err) {
    console.error('[Server] /api/signature-relic/catalog error:', err);
    return sendBotGhostCatchError(req, res, 'SIGNATURE_CATALOG_FAILED', err);
  }
});

// =========================================================================
// PHÁP TƯỚNG THỨC TỈNH, LINH NGUYÊN & THÁI SƠ PHÁP TƯỚNG (SuMi Ver 2.5/2.6)
// =========================================================================
app.get('/api/phap-tuong/hub/:userId', requireUpdateAck, async (req, res) => {
  try {
    const result = await getPhapTuongHub(req.params.userId);
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('su_realm_star')} PHÁP TƯỚNG THỨC TỈNH & LINH NGUYÊN`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ MỞ BẢNG PHÁP TƯỚNG`,
    });
  } catch (err) {
    console.error('[Server] /api/phap-tuong/hub error:', err);
    return sendBotGhostCatchError(req, res, 'PHAP_TUONG_HUB_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ MỞ BẢNG PHÁP TƯỚNG`);
  }
});

app.post('/api/phap-tuong/accrue', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await accrueLinhNguyenFromPetWallet(body.userId || body.user_id, {
      petId: body.petId ?? body.pet_id,
      amount: body.amount,
    });
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('su_realm_star')} TÍCH LŨY LINH NGUYÊN THÀNH CÔNG`,
      err: `${uiEm('ui_warn')} CHƯA ĐỦ ĐIỀU KIỆN TÍCH LŨY LINH NGUYÊN`,
      okColor: '#10b981',
    });
  } catch (err) {
    console.error('[Server] /api/phap-tuong/accrue error:', err);
    return sendBotGhostCatchError(req, res, 'PHAP_TUONG_ACCRUE_FAILED', err, `${uiEm('ui_warn')} CHƯA ĐỦ ĐIỀU KIỆN TÍCH LŨY LINH NGUYÊN`);
  }
});

app.post('/api/phap-tuong/synthesize', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await synthesizeLinhNguyen(body.userId || body.user_id, {
      sourceItemId: body.sourceItemId || body.sourceTier || body.from,
      targetItemId: body.targetItemId || body.targetTier || body.to,
      quantity: body.quantity ?? 1,
    });
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('su_realm_star')} TINH LUYỆN LINH NGUYÊN THÀNH CÔNG`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ TINH LUYỆN LINH NGUYÊN`,
      okColor: '#10b981',
    });
  } catch (err) {
    console.error('[Server] /api/phap-tuong/synthesize error:', err);
    return sendBotGhostCatchError(req, res, 'PHAP_TUONG_SYNTHESIZE_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ TINH LUYỆN LINH NGUYÊN`);
  }
});

app.post('/api/phap-tuong/awaken', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await awakenPhapTuong(body.userId || body.user_id, {
      petId: body.petId ?? body.pet_id,
      branchKey: body.branchKey || body.branch_key,
    });
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('su_realm_star')} THỨC TỈNH PHÁP TƯỚNG THÀNH CÔNG`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ THỨC TỈNH PHÁP TƯỚNG`,
      okColor: '#10b981',
    });
  } catch (err) {
    console.error('[Server] /api/phap-tuong/awaken error:', err);
    return sendBotGhostCatchError(req, res, 'PHAP_TUONG_AWAKEN_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ THỨC TỈNH PHÁP TƯỚNG`);
  }
});

app.post('/api/phap-tuong/upgrade', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await upgradePhapTuong(body.userId || body.user_id, {
      petId: body.petId ?? body.pet_id,
      promoteTier: Boolean(body.promoteTier || body.promote_tier),
    });
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: result?.promoted
        ? `${em('su_realm_star')} THĂNG BẬC PHÁP TƯỚNG THÀNH CÔNG`
        : `${em('su_realm_star')} CƯỜNG HÓA PHÁP TƯỚNG THÀNH CÔNG`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ CƯỜNG HÓA PHÁP TƯỚNG`,
      okColor: '#10b981',
    });
  } catch (err) {
    console.error('[Server] /api/phap-tuong/upgrade error:', err);
    return sendBotGhostCatchError(req, res, 'PHAP_TUONG_UPGRADE_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ CƯỜNG HÓA PHÁP TƯỚNG`);
  }
});

app.post('/api/phap-tuong/promote-tier', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await promotePhapTuongTier(body.userId || body.user_id, {
      petId: body.petId ?? body.pet_id,
    });
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('su_realm_star')} THĂNG BẬC PHÁP TƯỚNG THÀNH CÔNG`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ THĂNG BẬC PHÁP TƯỚNG`,
      okColor: '#10b981',
    });
  } catch (err) {
    console.error('[Server] /api/phap-tuong/promote-tier error:', err);
    return sendBotGhostCatchError(req, res, 'PHAP_TUONG_PROMOTE_TIER_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ THĂNG BẬC PHÁP TƯỚNG`);
  }
});

app.post('/api/phap-tuong/ascend-thai-so', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const rawFodder = body.fodderPetIds ?? body.fodder_pet_ids ?? [];
    const fodderPetIds = typeof rawFodder === 'string'
      ? (rawFodder.includes(',') || rawFodder.includes(';') || rawFodder.includes('\n')
        ? rawFodder.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean)
        : rawFodder.split(/\s+/).map((s) => s.trim()).filter(Boolean))
      : (Array.isArray(rawFodder) ? rawFodder : []);
    const result = await ascendThaiSoPhapTuong(body.userId || body.user_id, {
      petId: body.petId ?? body.pet_id,
      fodderPetIds,
    });
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('su_realm_star')} THĂNG HOA THÁI SƠ PHÁP TƯỚNG`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ THĂNG HOA THÁI SƠ`,
      okColor: '#10b981',
    });
  } catch (err) {
    console.error('[Server] /api/phap-tuong/ascend-thai-so error:', err);
    return sendBotGhostCatchError(req, res, 'PHAP_TUONG_ASCEND_THAI_SO_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ THĂNG HOA THÁI SƠ`);
  }
});

// =========================================================================
// ĐỘNG PHỦ TIÊN KHÍ (/dongphu — SuMi Ver 2.6)
// =========================================================================
app.get('/api/dongphu/catalog', (_req, res) => {
  try {
    const result = getDongPhuCatalogSummary();
    return res.status(200).json(result);
  } catch (err) {
    console.error('[Server] /api/dongphu/catalog error:', err);
    return sendBotGhostCatchError(_req, res, 'DONG_PHU_CATALOG_FAILED', err);
  }
});

app.get('/api/dongphu/hub/:userId', requireUpdateAck, async (req, res) => {
  try {
    const result = await getDongPhuHub(getCleanParam(req.params.userId) || req.params.userId);
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('su_mountain')} ĐỘNG PHỦ TIÊN KHÍ — TỌA THIỀN & TỤ BẢO BỒN`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ MỞ ĐỘNG PHỦ TIÊN KHÍ`,
      okColor: '#10b981',
    });
  } catch (err) {
    console.error('[Server] /api/dongphu/hub error:', err);
    return sendBotGhostCatchError(req, res, 'DONG_PHU_HUB_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ MỞ ĐỘNG PHỦ TIÊN KHÍ`);
  }
});

app.post('/api/dongphu/rent', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id);
    const chamberId = getCleanParam(b.chamberId, b.chamber_id) ?? getCleanParam(b.dong_phu);
    const weeks = b.weeks ?? b.so_tuan ?? 1;
    const result = await rentDongPhu(uid, chamberId, weeks);
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('su_mountain')} KHAI MỞ ĐỘNG PHỦ TIÊN KHÍ THÀNH CÔNG`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ THUÊ ĐỘNG PHỦ`,
      okColor: '#10b981',
    });
  } catch (err) {
    console.error('[Server] /api/dongphu/rent error:', err);
    return sendBotGhostCatchError(req, res, 'DONG_PHU_RENT_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ THUÊ ĐỘNG PHỦ`);
  }
});

app.post('/api/dongphu/switch', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id);
    const fromChamberId = getCleanParam(b.fromChamberId, b.from_chamber_id) ?? getCleanParam(b.from);
    const toChamberId = getCleanParam(b.toChamberId, b.to_chamber_id) ?? getCleanParam(b.to);
    const result = await switchDongPhuRental(uid, fromChamberId, toChamberId, {
      userRoleIds: b.userRoleIds ?? b.user_role_ids ?? b.roleIds ?? b.roles,
      permissions: b.permissions ?? b.memberPermissions,
      isStaffPatrol: b.isStaffPatrol ?? b.is_staff_patrol,
      isAdmin: b.isAdmin ?? b.is_admin,
    });
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('su_mountain')} CHUYỂN ĐỔI ĐỘNG PHỦ THÀNH CÔNG`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ CHUYỂN ĐỔI ĐỘNG PHỦ`,
      okColor: '#10b981',
    });
  } catch (err) {
    console.error('[Server] /api/dongphu/switch error:', err);
    return sendBotGhostCatchError(req, res, 'DONG_PHU_SWITCH_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ CHUYỂN ĐỔI ĐỘNG PHỦ`);
  }
});

app.post('/api/dongphu/harvest', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id);
    const result = await harvestDongPhu(uid);
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('su_chest')} THU HOẠCH TỤ BẢO BỒN ĐỘNG PHỦ`,
      err: `${uiEm('ui_warn')} CHƯA THỂ THU HOẠCH TỤ BẢO BỒN`,
      okColor: '#10b981',
    });
  } catch (err) {
    console.error('[Server] /api/dongphu/harvest error:', err);
    return sendBotGhostCatchError(req, res, 'DONG_PHU_HARVEST_FAILED', err, `${uiEm('ui_warn')} CHƯA THỂ THU HOẠCH TỤ BẢO BỒN`);
  }
});

app.post('/api/dongphu/use-potion', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id);
    const itemId = getCleanParam(b.itemId, b.item_id) ?? getCleanParam(b.potionId, b.potion_id);
    const result = await useDongPhuPotion(uid, itemId);
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('potion_dp_calm_minor')} SỬ DỤNG LINH DƯỢC ĐỘNG PHỦ`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ SỬ DỤNG LINH DƯỢC`,
      okColor: '#10b981',
    });
  } catch (err) {
    console.error('[Server] /api/dongphu/use-potion error:', err);
    return sendBotGhostCatchError(req, res, 'DONG_PHU_USE_POTION_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ SỬ DỤNG LINH DƯỢC`);
  }
});

app.post('/api/dongphu/assist', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id);
    const targetUserId = getCleanParam(b.targetUserId, b.target_user_id) ?? getCleanParam(b.targetId, b.target_id);
    const result = await assistPeerTruyenCong(uid, targetUserId);
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('su_sparkle')} TRUYỀN CÔNG ĐỒNG ĐẠO THÀNH CÔNG`,
      err: `${uiEm('ui_warn')} CHƯA THỂ TRUYỀN CÔNG ĐỒNG ĐẠO`,
      okColor: '#10b981',
    });
  } catch (err) {
    console.error('[Server] /api/dongphu/assist error:', err);
    return sendBotGhostCatchError(req, res, 'DONG_PHU_ASSIST_FAILED', err, `${uiEm('ui_warn')} CHƯA THỂ TRUYỀN CÔNG ĐỒNG ĐẠO`);
  }
});

app.post('/api/dongphu/vent-minigame', requireBackendApiKey, async (req, res) => {
  try {
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id);
    const result = await ventTrocKhiFromMinigame(uid, {
      ventPct: b.ventPct ?? b.vent_pct,
      buffHours: b.buffHours ?? b.buff_hours,
    });
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('su_sparkle')} TỊNH HÓA TRỌC KHÍ TỪ MINIGAME`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ TỊNH HÓA TRỌC KHÍ`,
      okColor: '#10b981',
    });
  } catch (err) {
    console.error('[Server] /api/dongphu/vent-minigame error:', err);
    return sendBotGhostCatchError(req, res, 'DONG_PHU_VENT_MINIGAME_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ TỊNH HÓA TRỌC KHÍ`);
  }
});

app.post('/api/dongphu/voice-event', requireBackendApiKey, async (req, res) => {
  try {
    const result = await handleDongPhuVoiceEvent(req.body || {});
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('su_mountain')} CẬP NHẬT PHIÊN ĐỘNG PHỦ`,
      err: `${uiEm('ui_warn')} TỪ CHỐI VÀO ĐỘNG PHỦ`,
      okColor: '#10b981',
    });
  } catch (err) {
    console.error('[Server] /api/dongphu/voice-event error:', err);
    return sendBotGhostCatchError(req, res, 'DONG_PHU_VOICE_EVENT_FAILED', err, `${uiEm('ui_warn')} TỪ CHỐI VÀO ĐỘNG PHỦ`);
  }
});

app.post('/api/dongphu/tick', requireBackendApiKey, async (req, res) => {
  try {
    const b = req.body || {};
    const result = await processDongPhuTick({
      limit: b.limit ?? req.query?.limit ?? 8,
    });
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('su_mountain')} CHU KỲ TUẦN TRA ĐỘNG PHỦ`,
      err: `${uiEm('ui_warn')} LỖI CHU KỲ ĐỘNG PHỦ`,
      okColor: '#10b981',
    });
  } catch (err) {
    console.error('[Server] /api/dongphu/tick error:', err);
    return sendBotGhostCatchError(req, res, 'DONG_PHU_TICK_FAILED', err, `${uiEm('ui_warn')} LỖI CHU KỲ ĐỘNG PHỦ`);
  }
});

app.post('/api/dongphu/reconcile', requireBackendApiKey, async (req, res) => {
  try {
    const result = await reconcileDongPhuVoiceState(req.body || {});
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('su_mountain')} ĐỐI SOÁT TRẠNG THÁI ĐỘNG PHỦ`,
      err: `${uiEm('ui_warn')} LỖI ĐỐI SOÁT ĐỘNG PHỦ`,
      okColor: '#10b981',
    });
  } catch (err) {
    console.error('[Server] /api/dongphu/reconcile error:', err);
    return sendBotGhostCatchError(req, res, 'DONG_PHU_RECONCILE_FAILED', err, `${uiEm('ui_warn')} LỖI ĐỐI SOÁT ĐỘNG PHỦ`);
  }
});

// =========================================================================
// TỔ HỢP 4 MINIGAME LINH THÚ (/thutrieu — SuMi Ver 2.6)
// =========================================================================
app.get('/api/thutrieu/catalog', (_req, res) => {
  try {
    const result = getThuTrieuCatalogSummary();
    return res.status(200).json(result);
  } catch (err) {
    console.error('[Server] /api/thutrieu/catalog error:', err);
    return sendBotGhostCatchError(_req, res, 'THU_TRIEU_CATALOG_FAILED', err);
  }
});

app.get('/api/thutrieu/hub/:userId', requireUpdateAck, async (req, res) => {
  try {
    const uid = getCleanParam(req.params.userId) || req.params.userId;
    const result = await getThuTrieuHub(uid);
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('thutrieu_wave')} ĐÀI THÚ TRIỀU & DU NGOẠN LINH THÚ`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ MỞ ĐÀI THÚ TRIỀU`,
      okColor: '#f59e0b',
    });
  } catch (err) {
    console.error('[Server] /api/thutrieu/hub error:', err);
    return sendBotGhostCatchError(req, res, 'THU_TRIEU_HUB_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ MỞ ĐÀI THÚ TRIỀU`);
  }
});

app.post('/api/thutrieu/hub', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id);
    const result = await getThuTrieuHub(uid);
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('thutrieu_wave')} ĐÀI THÚ TRIỀU & DU NGOẠN LINH THÚ`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ MỞ ĐÀI THÚ TRIỀU`,
      okColor: '#f59e0b',
    });
  } catch (err) {
    console.error('[Server] /api/thutrieu/hub POST error:', err);
    return sendBotGhostCatchError(req, res, 'THU_TRIEU_HUB_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ MỞ ĐÀI THÚ TRIỀU`);
  }
});

app.get('/api/thutrieu/leaderboard', requireUpdateAck, async (req, res) => {
  try {
    const uid = getCleanParam(req.query?.userId, req.query?.user_id);
    const result = await getThuTrieuLeaderboard(uid);
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('thutrieu_wave')} BẢNG XẾP HẠNG THÚ TRIỀU SINH TỒN`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ TẢI BẢNG XẾP HẠNG`,
      okColor: '#f59e0b',
    });
  } catch (err) {
    console.error('[Server] /api/thutrieu/leaderboard error:', err);
    return sendBotGhostCatchError(req, res, 'THU_TRIEU_LEADERBOARD_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ TẢI BẢNG XẾP HẠNG`);
  }
});

app.get('/api/thutrieu/leaderboard/:userId', requireUpdateAck, async (req, res) => {
  try {
    const uid = getCleanParam(req.params.userId) || req.params.userId;
    const result = await getThuTrieuLeaderboard(uid);
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('thutrieu_wave')} BẢNG XẾP HẠNG THÚ TRIỀU SINH TỒN`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ TẢI BẢNG XẾP HẠNG`,
      okColor: '#f59e0b',
    });
  } catch (err) {
    console.error('[Server] /api/thutrieu/leaderboard/:userId error:', err);
    return sendBotGhostCatchError(req, res, 'THU_TRIEU_LEADERBOARD_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ TẢI BẢNG XẾP HẠNG`);
  }
});

app.post('/api/thutrieu/wave/start', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id);
    const result = await startWaveSurvival(uid);
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('thutrieu_wave')} THÚ TRIỀU SINH TỒN — KHAI CHIẾN`,
      err: `${uiEm('ui_warn')} CHƯA THỂ KHAI CHIẾN THÚ TRIỀU`,
      okColor: '#f59e0b',
    });
  } catch (err) {
    console.error('[Server] /api/thutrieu/wave/start error:', err);
    return sendBotGhostCatchError(req, res, 'THU_TRIEU_WAVE_START_FAILED', err, `${uiEm('ui_warn')} CHƯA THỂ KHAI CHIẾN THÚ TRIỀU`);
  }
});

app.post('/api/thutrieu/wave/act', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id);
    const action = getCleanParam(b.action, b.card) ?? getCleanParam(b.choice, b.hanh_dong);
    const result = await actWaveSurvival(uid, action);
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('thutrieu_wave')} THÚ TRIỀU SINH TỒN`,
      err: `${uiEm('ui_warn')} THAO TÁC THÚ TRIỀU CHƯA THÀNH CÔNG`,
      okColor: '#10b981',
    });
  } catch (err) {
    console.error('[Server] /api/thutrieu/wave/act error:', err);
    return sendBotGhostCatchError(req, res, 'THU_TRIEU_WAVE_ACT_FAILED', err, `${uiEm('ui_warn')} THAO TÁC THÚ TRIỀU CHƯA THÀNH CÔNG`);
  }
});

app.post('/api/thutrieu/egg/care', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id);
    const careAction = getCleanParam(b.careAction, b.care_action) ?? getCleanParam(b.action, b.hanh_dong) ?? 'qi';
    const result = await careLinhDanEgg(uid, careAction);
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('thutrieu_egg')} ẤP LINH ĐẢN & DƯỠNG ẤU THÚ`,
      err: `${uiEm('ui_warn')} CHƯA THỂ CHĂM SÓC LINH ĐẢN`,
      okColor: '#10b981',
    });
  } catch (err) {
    console.error('[Server] /api/thutrieu/egg/care error:', err);
    return sendBotGhostCatchError(req, res, 'THU_TRIEU_EGG_CARE_FAILED', err, `${uiEm('ui_warn')} CHƯA THỂ CHĂM SÓC LINH ĐẢN`);
  }
});

app.post('/api/thutrieu/vandu/start', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id);
    const result = await startVanDu(uid);
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('thutrieu_vandu')} VÂN DU TẦM BẢO — KHỞI HÀNH`,
      err: `${uiEm('ui_warn')} CHƯA THỂ KHỞI HÀNH VÂN DU`,
      okColor: '#38bdf8',
    });
  } catch (err) {
    console.error('[Server] /api/thutrieu/vandu/start error:', err);
    return sendBotGhostCatchError(req, res, 'THU_TRIEU_VANDU_START_FAILED', err, `${uiEm('ui_warn')} CHƯA THỂ KHỞI HÀNH VÂN DU`);
  }
});

const handleVanDuChooseRoute = async (req, res) => {
  try {
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id);
    const choiceKey = getCleanParam(b.choiceKey, b.choice_key) ?? getCleanParam(b.choice, b.lua_chon);
    const result = await chooseVanDuStep(uid, choiceKey);
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('thutrieu_vandu')} VÂN DU TẦM BẢO`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ CHỌN HƯỚNG VÂN DU`,
      okColor: '#10b981',
    });
  } catch (err) {
    console.error('[Server] /api/thutrieu/vandu/choose error:', err);
    return sendBotGhostCatchError(req, res, 'THU_TRIEU_VANDU_CHOOSE_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ CHỌN HƯỚNG VÂN DU`);
  }
};
app.post('/api/thutrieu/vandu/choose', requireBackendApiKey, requireUpdateAck, handleVanDuChooseRoute);
app.post('/api/thutrieu/vandu/step', requireBackendApiKey, requireUpdateAck, handleVanDuChooseRoute);

app.post('/api/thutrieu/hodao/start', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id);
    const result = await startHoDao(uid);
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('thutrieu_hodao')} KHỞI ĐỘNG HỘ ĐẠO TRẤN MẠCH`,
      err: `${uiEm('ui_warn')} CHƯA THỂ TRẤN MẠCH HỘ ĐẠO`,
      okColor: '#10b981',
    });
  } catch (err) {
    console.error('[Server] /api/thutrieu/hodao/start error:', err);
    return sendBotGhostCatchError(req, res, 'THU_TRIEU_HODAO_START_FAILED', err, `${uiEm('ui_warn')} CHƯA THỂ TRẤN MẠCH HỘ ĐẠO`);
  }
});

const handleHoDaoHarvestRoute = async (req, res) => {
  try {
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id);
    const result = await harvestHoDao(uid);
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('thutrieu_hodao')} THU HOẠCH HỘ ĐẠO TRẤN MẠCH`,
      err: `${uiEm('ui_warn')} CHƯA THỂ THU HOẠCH HỘ ĐẠO`,
      okColor: '#10b981',
    });
  } catch (err) {
    console.error('[Server] /api/thutrieu/hodao/harvest error:', err);
    return sendBotGhostCatchError(req, res, 'THU_TRIEU_HODAO_HARVEST_FAILED', err, `${uiEm('ui_warn')} CHƯA THỂ THU HOẠCH HỘ ĐẠO`);
  }
};
app.post('/api/thutrieu/hodao/harvest', requireBackendApiKey, requireUpdateAck, handleHoDaoHarvestRoute);
app.post('/api/thutrieu/hodao/claim', requireBackendApiKey, requireUpdateAck, handleHoDaoHarvestRoute);

// =========================================================================
// LINH THỤ ƯỚC NGUYỆN & THẢ HOA ĐĂNG (/uocnguyen — SuMi Ver 2.7)
// =========================================================================
const handleWishHubRoute = async (req, res) => {
  try {
    const b = req.body || {};
    const uid = getCleanParam(req.params?.userId)
      || getCleanParam(b.userId, b.user_id)
      || getCleanParam(req.query?.userId, req.query?.user_id);
    const result = await getWishHub(uid);
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('wish_tree_idle')} LINH THỤ ƯỚC NGUYỆN & THẢ HOA ĐĂNG`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ MỞ LINH THỤ ƯỚC NGUYỆN`,
      okColor: '#f472b6',
    });
  } catch (err) {
    console.error('[Server] /api/uocnguyen/hub error:', err);
    return sendBotGhostCatchError(req, res, 'UOC_NGUYEN_HUB_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ MỞ LINH THỤ ƯỚC NGUYỆN`);
  }
};
app.get('/api/uocnguyen/hub', requireUpdateAck, handleWishHubRoute);
app.get('/api/uocnguyen/hub/:userId', requireUpdateAck, handleWishHubRoute);
app.post('/api/uocnguyen/hub', requireBackendApiKey, requireUpdateAck, handleWishHubRoute);

app.post('/api/uocnguyen/offer', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id);
    const tier = getCleanParam(b.tier, b.tier_id) ?? getCleanParam(b.tierId, b.loai) ?? getCleanParam(b.offering);
    const buffType = getCleanParam(b.buffType, b.buff_type) ?? getCleanParam(b.buff, b.phuc_loi);
    const payWith = getCleanParam(b.payWith, b.pay_with);
    const username = getCleanParam(b.username, b.displayName) ?? getCleanParam(b.display_name);
    const result = await makeWishOffering(uid, tier, {
      buffType,
      payWith,
      username,
    });
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('wish_sky_lantern')} DÂNG LỄ ƯỚC NGUYỆN THÀNH CÔNG`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ DÂNG LỄ ƯỚC NGUYỆN`,
      okColor: '#f472b6',
    });
  } catch (err) {
    console.error('[Server] /api/uocnguyen/offer error:', err);
    return sendBotGhostCatchError(req, res, 'UOC_NGUYEN_OFFER_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ DÂNG LỄ ƯỚC NGUYỆN`);
  }
});

app.post('/api/uocnguyen/claim-bloom', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id);
    const result = await claimWishTreeBloom(uid);
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('wish_tree_bloom')} HÁI LỘC LINH THỤ THÀNH CÔNG`,
      err: `${uiEm('ui_warn')} CHƯA THỂ HÁI LỘC LINH THỤ`,
      okColor: '#ec4899',
    });
  } catch (err) {
    console.error('[Server] /api/uocnguyen/claim-bloom error:', err);
    return sendBotGhostCatchError(req, res, 'UOC_NGUYEN_CLAIM_BLOOM_FAILED', err, `${uiEm('ui_warn')} CHƯA THỂ HÁI LỘC LINH THỤ`);
  }
});

app.post('/api/uocnguyen/shop-buy', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id);
    const shopId = getCleanParam(b.shopId, b.shop_id) ?? getCleanParam(b.itemId, b.item_id) ?? getCleanParam(b.targetId);
    const result = await buyWishShopItem(uid, shopId);
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('wish_blessing_point')} ĐỔI QUẦY PHÚC DUYÊN THÀNH CÔNG`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ ĐỔI QUẦY PHÚC DUYÊN`,
      okColor: '#10b981',
    });
  } catch (err) {
    console.error('[Server] /api/uocnguyen/shop-buy error:', err);
    return sendBotGhostCatchError(req, res, 'UOC_NGUYEN_SHOP_BUY_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ ĐỔI QUẦY PHÚC DUYÊN`);
  }
});

app.post('/api/uocnguyen/equip-title', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id);
    const titleId = getCleanParam(b.titleId, b.title_id) ?? getCleanParam(b.equippedTitle, b.equipped_title) ?? getCleanParam(b.targetId, b.danh_hieu);
    const result = await equipWishTitle(uid, titleId);
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('wish_blessing_point')} ĐEO DANH HIỆU LINH THỤ`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ ĐEO DANH HIỆU`,
      okColor: '#ec4899',
    });
  } catch (err) {
    console.error('[Server] /api/uocnguyen/equip-title error:', err);
    return sendBotGhostCatchError(req, res, 'UOC_NGUYEN_EQUIP_TITLE_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ ĐEO DANH HIỆU`);
  }
});

const handleWishDonorsRoute = async (req, res) => {
  try {
    const result = await getWishDonors();
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('wish_celestial_lantern')} BẢNG CÔNG ĐỨC ĐÈN THIÊN HÀ`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ TẢI BẢNG CÔNG ĐỨC`,
      okColor: '#a855f7',
    });
  } catch (err) {
    console.error('[Server] /api/uocnguyen/donors error:', err);
    return sendBotGhostCatchError(req, res, 'UOC_NGUYEN_DONORS_FAILED', err, `${uiEm('ui_warn')} KHÔNG THỂ TẢI BẢNG CÔNG ĐỨC`);
  }
};
app.get('/api/uocnguyen/donors', requireUpdateAck, handleWishDonorsRoute);
app.get('/api/uocnguyen/donors/:userId', requireUpdateAck, handleWishDonorsRoute);

// ==================== DUNG LUYỆN ĐỘC NHẤT (/tienhoa Tab 5 — Ver 2.2) ====================
let _uniqueForgeServiceMod = null;
async function loadUniqueForgeService() {
  if (_uniqueForgeServiceMod) return _uniqueForgeServiceMod;
  _uniqueForgeServiceMod = await import('./services/uniqueForgeService.js');
  return _uniqueForgeServiceMod;
}

function normalizeUniqueForgePayload(result = {}) {
  const base = normalizeEvolutionEndpointPayload(result);
  const img = result?.image_url || result?.evolved_image_url || result?.banner_image_url || '';
  return {
    ...base,
    needs_confirm: Boolean(result?.needs_confirm ?? result?.requires_confirmation),
    image_url: img,
    evolved_image_url: img,
  };
}

export function resolveWave3HttpStatus(result) {
  if (result?.error === 'INVALID_USER_ID') return result.status || 400;
  if (Number(result?.status) >= 500) return Number(result.status);
  return 200;
}

function getWave3UserOptsFromQuery(query = {}) {
  return {
    username: getCleanParam(query.username),
    fallbackUsername: getCleanParam(query.fallbackUsername, query.fallback_name),
    avatarUrl: getCleanParam(query.avatarUrl, query.avatar),
  };
}

function getWave3UserOptsFromBody(body = {}) {
  return {
    username: getCleanParam(body.username),
    fallbackUsername: getCleanParam(body.fallbackUsername, body.fallback_name),
    avatarUrl: getCleanParam(body.avatarUrl, body.avatar),
  };
}

export function sanitizeTeamTowerSelection(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const cleaned = {
    domain_id: getCleanParam(src.domain_id, src.slot1_domain_id),
    sense_id: getCleanParam(src.sense_id, src.slot1_sense_id),
    realm_id: getCleanParam(src.realm_id, src.slot1_realm_id),
  };
  if (Array.isArray(src.slots)) {
    cleaned.slots = src.slots.map((slot) => {
      const s = slot && typeof slot === 'object' ? slot : {};
      return {
        pet_id: getCleanParam(s.pet_id),
        weapon_id: getCleanParam(s.weapon_id),
        gem_id: getCleanParam(s.gem_id),
        soul_id: getCleanParam(s.soul_id),
        domain_id: getCleanParam(s.domain_id),
        sense_id: getCleanParam(s.sense_id),
        realm_id: getCleanParam(s.realm_id),
      };
    });
  } else {
    for (const num of [1, 2, 3]) {
      cleaned[`slot${num}_pet_id`] = getCleanParam(src[`slot${num}_pet_id`]);
      cleaned[`slot${num}_weapon_id`] = getCleanParam(src[`slot${num}_weapon_id`]);
      cleaned[`slot${num}_gem_id`] = getCleanParam(src[`slot${num}_gem_id`]);
      cleaned[`slot${num}_soul_id`] = getCleanParam(src[`slot${num}_soul_id`]);
    }
    cleaned.slot1_domain_id = cleaned.domain_id;
    cleaned.slot1_sense_id = cleaned.sense_id;
    cleaned.slot1_realm_id = cleaned.realm_id;
  }
  return cleaned;
}

app.get('/api/tienhoa/unique-forge/hub/:userId', requireUpdateAck, async (req, res) => {
  try {
    const { getUniqueForgeHub } = await loadUniqueForgeService();
    const userId = getCleanParam(req.params.userId) || req.params.userId;
    const result = await getUniqueForgeHub(userId, {
      tab: getCleanParam(req.query.tab) || 'all',
      ...getWave3UserOptsFromQuery(req.query),
    });
    return res.status(resolveWave3HttpStatus(result)).json(normalizeUniqueForgePayload(result));
  } catch (err) {
    const status = err?.code === 'ERR_MODULE_NOT_FOUND' ? 503 : 500;
    console.error('[Server] /api/tienhoa/unique-forge/hub error:', err);
    return res.status(status).json(normalizeUniqueForgePayload({
      success: false,
      error: status === 503 ? 'UNIQUE_FORGE_UNAVAILABLE' : 'UNIQUE_FORGE_HUB_FAILED',
      message: err.message,
    }));
  }
});

app.post('/api/tienhoa/unique-forge/execute', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const { executeUniqueForge } = await loadUniqueForgeService();
    const body = req.body || {};
    const userId = getCleanParam(body.userId, body.user_id) || '';
    const door = getCleanParam(body.door, body.targetType) ?? getCleanParam(body.forgeType, body.kind) ?? '';
    const confirmedHighValue = (
      body.confirmedHighValue === true
      || String(body.confirmedHighValue || '').toLowerCase() === 'true'
      || body.confirmed === true
      || String(body.confirmed || '').toLowerCase() === 'true'
    );
    const result = await executeUniqueForge(userId, door, {
      confirmedHighValue,
      ...getWave3UserOptsFromBody(body),
    });
    return res.status(resolveWave3HttpStatus(result)).json(normalizeUniqueForgePayload(result));
  } catch (err) {
    const status = err?.code === 'ERR_MODULE_NOT_FOUND' ? 503 : 500;
    console.error('[Server] /api/tienhoa/unique-forge/execute error:', err);
    return res.status(status).json(normalizeUniqueForgePayload({
      success: false,
      error: status === 503 ? 'UNIQUE_FORGE_UNAVAILABLE' : 'UNIQUE_FORGE_EXECUTE_FAILED',
      message: err.message,
    }));
  }
});

app.post('/api/tienhoa/unique-forge/reset-card', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const { useUniqueForgeResetCard } = await loadUniqueForgeService();
    const body = req.body || {};
    const userId = getCleanParam(body.userId, body.user_id) || '';
    const result = await useUniqueForgeResetCard(userId, getWave3UserOptsFromBody(body));
    return res.status(resolveWave3HttpStatus(result)).json(normalizeUniqueForgePayload(result));
  } catch (err) {
    const status = err?.code === 'ERR_MODULE_NOT_FOUND' ? 503 : 500;
    console.error('[Server] /api/tienhoa/unique-forge/reset-card error:', err);
    return res.status(status).json(normalizeUniqueForgePayload({
      success: false,
      error: status === 503 ? 'UNIQUE_FORGE_UNAVAILABLE' : 'UNIQUE_FORGE_RESET_FAILED',
      message: err.message,
    }));
  }
});

// ==================== TAM THÚ THẦN THÁP (/nhiemvu — Ver 2.2) ====================
function normalizeTeamTowerPayload(result = {}) {
  const description = String(result?.description || result?.message || '');
  const message = String(result?.message || result?.description || '');
  return {
    ...result,
    title: result?.title || 'TAM THÚ THẦN THÁP',
    description,
    message,
    banner_image_url: result?.banner_image_url ?? '',
    battle_image_url: result?.battle_image_url ?? '',
    battle_log_url: result?.battle_log_url ?? '',
  };
}

app.get('/api/team-tower/hub/:userId', requireUpdateAck, async (req, res) => {
  try {
    const userId = getCleanParam(req.params.userId) || req.params.userId;
    const result = await getTeamTowerHub(userId, getWave3UserOptsFromQuery(req.query));
    return res.status(resolveWave3HttpStatus(result)).json(normalizeTeamTowerPayload(result));
  } catch (err) {
    console.error('[Server] /api/team-tower/hub error:', err);
    return res.status(500).json(normalizeTeamTowerPayload({ success: false, error: 'TEAM_TOWER_HUB_FAILED', message: err.message }));
  }
});

app.post('/api/team-tower/setup', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const userId = getCleanParam(body.userId, body.user_id) || '';
    const selection = sanitizeTeamTowerSelection(body.selection || body);
    const result = await saveTeamTowerLoadout(userId, selection, getWave3UserOptsFromBody(body));
    return res.status(resolveWave3HttpStatus(result)).json(normalizeTeamTowerPayload(result));
  } catch (err) {
    console.error('[Server] /api/team-tower/setup error:', err);
    return res.status(500).json(normalizeTeamTowerPayload({ success: false, error: 'TEAM_TOWER_SETUP_FAILED', message: err.message }));
  }
});

app.post('/api/team-tower/auto-fill', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const userId = getCleanParam(body.userId, body.user_id) || '';
    const result = await autoFillTeamTower(userId, getWave3UserOptsFromBody(body));
    return res.status(resolveWave3HttpStatus(result)).json(normalizeTeamTowerPayload(result));
  } catch (err) {
    console.error('[Server] /api/team-tower/auto-fill error:', err);
    return res.status(500).json(normalizeTeamTowerPayload({ success: false, error: 'TEAM_TOWER_AUTOFILL_FAILED', message: err.message }));
  }
});

app.post('/api/team-tower/copy-loadouts', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const userId = getCleanParam(body.userId, body.user_id) || '';
    const result = await copyFromLoadouts123(userId, getWave3UserOptsFromBody(body));
    return res.status(resolveWave3HttpStatus(result)).json(normalizeTeamTowerPayload(result));
  } catch (err) {
    console.error('[Server] /api/team-tower/copy-loadouts error:', err);
    return res.status(500).json(normalizeTeamTowerPayload({ success: false, error: 'TEAM_TOWER_COPY_FAILED', message: err.message }));
  }
});

app.get('/api/team-tower/card/:userId.webp', async (req, res) => {
  try {
    const userId = getCleanParam(req.params.userId) || req.params.userId || '';
    const result = await getTeamTowerLineupCardImage(userId, getWave3UserOptsFromQuery(req.query));
    if (!result?.ok || !result?.buffer) {
      return res.status(result?.status || 404).json({
        success: false,
        error: result?.error || 'TEAM_TOWER_CARD_NOT_FOUND',
        message: result?.message || 'Không tìm thấy ảnh đội hình Tam Thú Thần Tháp.',
      });
    }
    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('Content-Length', result.buffer.length);
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.end(result.buffer);
  } catch (err) {
    console.error('[Server] /api/team-tower/card error:', err);
    return res.status(500).json({
      success: false,
      error: 'TEAM_TOWER_CARD_FAILED',
      message: err?.message || 'Lỗi kết xuất ảnh đội hình Tam Thú Thần Tháp.',
    });
  }
});

app.post('/api/team-tower/clear', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const userId = getCleanParam(body.userId, body.user_id) || '';
    const result = await clearTeamTowerLoadout(userId, getWave3UserOptsFromBody(body));
    return res.status(resolveWave3HttpStatus(result)).json(normalizeTeamTowerPayload(result));
  } catch (err) {
    console.error('[Server] /api/team-tower/clear error:', err);
    return res.status(500).json(normalizeTeamTowerPayload({ success: false, error: 'TEAM_TOWER_CLEAR_FAILED', message: err.message }));
  }
});

app.post('/api/team-tower/challenge', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const userId = getCleanParam(body.userId, body.user_id) || '';
    const result = await challengeTeamTower(userId, getWave3UserOptsFromBody(body));
    return res.status(resolveWave3HttpStatus(result)).json(normalizeTeamTowerPayload(result));
  } catch (err) {
    console.error('[Server] /api/team-tower/challenge error:', err);
    return res.status(500).json(normalizeTeamTowerPayload({ success: false, error: 'TEAM_TOWER_CHALLENGE_FAILED', message: err.message }));
  }
});

// ==================== SHOP ĐẶC BIỆT CHỦ NHẬT (/shop_dacbiet — Ver 1.7) ====================
app.get('/api/special-shop/:userId', requireUpdateAck, async (req, res) => {
  try {
    const result = await getSpecialShopCatalog(req.params.userId);
    return res.status(result.status || 200).json(result);
  } catch (err) {
    console.error('[Server] /api/special-shop error:', err);
    return res.status(500).json({ success: false, error: 'SPECIAL_SHOP_FAILED', message: err.message });
  }
});

app.post('/api/special-shop/convert', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await convertLtToCrystals(body.userId, body.ttAmount ?? body.amount);
    return res.status(result?.status || (result?.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/special-shop/convert error:', err);
    return res.status(500).json({ success: false, error: 'SPECIAL_SHOP_CONVERT_FAILED', message: err.message });
  }
});

app.post('/api/special-shop/buy', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await buySpecialShopItem(body.userId, getCleanParam(body.itemId), body.qty ?? 1);
    return res.status(result?.status || (result?.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/special-shop/buy error:', err);
    return res.status(500).json({ success: false, error: 'SPECIAL_SHOP_BUY_FAILED', message: err.message });
  }
});

app.post('/api/special-shop/open-selector', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await openMythicSelectorCard(body.userId, getCleanParam(body.category || body.group), body.qty ?? body.quantity ?? 1);
    return res.status(result?.status || (result?.success ? 200 : 400)).json(result);
  } catch (err) {
    console.error('[Server] /api/special-shop/open-selector error:', err);
    return res.status(500).json({ success: false, error: 'SELECTOR_OPEN_FAILED', message: err.message });
  }
});

app.post('/api/explorer/switch-loadout', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const slotArg = stripAutorollPlaceholder(body.slotIndex) ?? stripAutorollPlaceholder(body.slot) ?? 1;
    const result = await switchExplorerLoadoutSlot(body.userId, slotArg);
    return respondSafe200(res, ensureExplorerMapImageUrl(result), 'Đổi Bộ Trang Bị Thám Hiểm');
  } catch (err) {
    console.error('[Server] /api/explorer/switch-loadout error:', err);
    return respondSafe200(res, {
      success: false,
      error: 'EXPLORER_SWITCH_LOADOUT_FAILED',
      message: err.message,
      map_image_url: '',
    }, 'Lỗi Đổi Bộ Trang Bị');
  }
});

app.post('/api/farm/use-item', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const itemId = String(getCleanParam(body.itemId) || '').toLowerCase();
    const result = itemId === 'farm_auto_card'
      ? await activateFarmAutoCard(body.userId)
      : itemId === 'farm_growth_med'
        ? await useFarmGrowthMed(body.userId)
        : itemId === 'farm_yield_starch'
          ? await useFarmYieldStarch(body.userId)
          : { success: false, status: 400, error: 'UNKNOWN_FARM_ITEM', message: 'Vật phẩm nông trại không hợp lệ.' };
    return res.status(result.status || 200).json(result);
  } catch (err) {
    console.error('[Server] /api/farm/use-item error:', err);
    return res.status(500).json({ success: false, error: 'FARM_USE_ITEM_FAILED', message: err.message });
  }
});

app.post('/api/pet/hub', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await getPetBondHub(body.userId, {
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return res.status(200).json(result);
  } catch (err) {
    console.error('[Server] /api/pet/hub error:', err);
    const errMsg = sanitizePublicErrorMessage(err.message) || 'Không thể tải dữ liệu Linh Thú lúc này, vui lòng thử lại sau ít giây.';
    return res.status(200).json({
      success: false,
      has_pet: false,
      error: 'PET_HUB_FAILED',
      title: `${uiEm('ui_warn')} KHÔNG THỂ TẢI LINH THÚ`,
      description: errMsg,
      message: errMsg,
    });
  }
});

app.post('/api/pet/interact', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await interactWithPet(body.userId, body.action || 'pat', {
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return res.status(200).json(result);
  } catch (err) {
    console.error('[Server] /api/pet/interact error:', err);
    return res.status(200).json({ success: false, error: 'PET_INTERACT_FAILED', message: err.message });
  }
});

app.post('/api/pet/gift', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await giftToPet(body.userId, body.itemId || body.giftId, body.quantity ?? 1, {
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return res.status(200).json(result);
  } catch (err) {
    console.error('[Server] /api/pet/gift error:', err);
    return res.status(200).json({ success: false, error: 'PET_GIFT_FAILED', message: err.message });
  }
});

app.post('/api/pet/chat/prepare', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await preparePetAiChat(body.userId, body.message || body.userMessage || '', {
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return res.status(200).json(result);
  } catch (err) {
    console.error('[Server] /api/pet/chat/prepare error:', err);
    return res.status(200).json({ success: false, error: 'PET_CHAT_PREPARE_FAILED', message: err.message });
  }
});

const PET_CHAT_GEMINI_MODELS = Object.freeze([
  Object.freeze({ id: 'gemini-3.1-flash-lite', supportsThinking: false, maxTimeoutMs: 8500 }),
  Object.freeze({ id: 'gemini-3-flash-preview', supportsThinking: true, maxTimeoutMs: 9000 }),
]);
const PET_CHAT_GENERATE_DEADLINE_MS = 15_000;

function extractPetChatGenerateInputs(body = {}) {
  const b = body && typeof body === 'object' ? body : {};
  const sysFromGeminiObj = (obj) => {
    if (!obj || typeof obj !== 'object') return '';
    const parts = Array.isArray(obj.parts) ? obj.parts : [];
    return parts
      .map((p) => (p && typeof p === 'object' ? String(p.text || '') : String(p || '')))
      .filter(Boolean)
      .join('\n')
      .trim();
  };

  const systemPrompt = String(
    getCleanParam(b.systemPrompt, b.system_prompt)
    || sysFromGeminiObj(b.systemInstruction)
    || sysFromGeminiObj(b.system_instruction)
    || '',
  ).trim();

  let geminiContents = null;
  let combinedUserPrompt = '';
  if (Array.isArray(b.contents) && b.contents.length > 0) {
    const normalizedContents = [];
    const promptLines = [];
    for (const turn of b.contents) {
      if (!turn || typeof turn !== 'object') continue;
      const role = turn.role === 'model' || turn.role === 'assistant' ? 'model' : 'user';
      const rawParts = Array.isArray(turn.parts) ? turn.parts : [];
      const textParts = rawParts
        .map((p) => (p && typeof p === 'object' ? String(p.text || '') : String(p || '')))
        .map((s) => s.trim())
        .filter(Boolean);
      if (textParts.length === 0) continue;
      normalizedContents.push({ role, parts: textParts.map((t) => ({ text: t })) });
      promptLines.push(textParts.join('\n'));
    }
    if (normalizedContents.length > 0) {
      geminiContents = normalizedContents;
      combinedUserPrompt = promptLines.join('\n\n');
    }
  }

  if (!geminiContents) {
    const historyText = getCleanParam(b.historyText, b.history_text) || '';
    const userMsg = getCleanParam(b.userMessage, b.user_message)
      || getCleanParam(b.message, '')
      || 'Hôm nay thế nào rồi?';
    combinedUserPrompt = historyText
      ? `Lịch sử trò chuyện gần đây:\n${historyText}\n\nLời nhắn mới từ chủ nhân:\n${userMsg}`
      : userMsg;
    geminiContents = [{ role: 'user', parts: [{ text: combinedUserPrompt }] }];
  }

  const rawTemp = Number(b.temperature ?? b.generationConfig?.temperature ?? 0.85);
  const temperature = Number.isFinite(rawTemp) ? Math.max(0, Math.min(1.5, rawTemp)) : 0.85;
  const rawMaxOut = Number(
    b.maxOutputTokens ?? b.max_output_tokens ?? b.generationConfig?.maxOutputTokens ?? 1024,
  );
  const maxOutputTokens = Number.isFinite(rawMaxOut) && rawMaxOut > 0
    ? Math.max(256, Math.min(2048, Math.floor(rawMaxOut)))
    : 1024;

  return { systemPrompt, geminiContents, combinedUserPrompt, temperature, maxOutputTokens };
}

function extractOpenAiContentText(data) {
  const msg = data?.choices?.[0]?.message;
  if (!msg) return '';
  if (typeof msg.content === 'string') return msg.content.trim();
  if (Array.isArray(msg.content)) {
    return msg.content
      .map((item) => (typeof item === 'string' ? item : String(item?.text || '')))
      .filter(Boolean)
      .join('\n')
      .trim();
  }
  return '';
}

async function generatePetChatAiReply(body = {}) {
  const {
    systemPrompt,
    geminiContents,
    combinedUserPrompt,
    temperature,
    maxOutputTokens,
  } = extractPetChatGenerateInputs(body);

  const deadlineMs = Date.now() + PET_CHAT_GENERATE_DEADLINE_MS;
  const geminiKey = String(process.env.GEMINI_API_KEY || '').trim();
  const openAiKey = String(process.env.AI_OPENAI_API_KEY || '').trim();
  const openAiBase = String(process.env.AI_OPENAI_BASE_URL || 'https://api.shopdonk.com/v1').trim().replace(/\/+$/, '');
  const openAiModel = String(process.env.AI_OPENAI_MODEL || 'gemini-4-hydrogen').trim() || 'gemini-4-hydrogen';

  let lastError = null;

  if (geminiKey) {
    for (const spec of PET_CHAT_GEMINI_MODELS) {
      const remainingMs = deadlineMs - Date.now();
      if (remainingMs < 1200) break;
      const attemptTimeout = Math.min(spec.maxTimeoutMs, remainingMs);
      const effectiveMaxTokens = spec.supportsThinking
        ? Math.max(1024, maxOutputTokens)
        : Math.max(512, maxOutputTokens);

      const url = `https://generativelanguage.googleapis.com/v1beta/models/${spec.id}:generateContent`;
      const payload = {
        ...(systemPrompt ? { systemInstruction: { parts: [{ text: systemPrompt }] } } : {}),
        contents: geminiContents,
        generationConfig: {
          temperature,
          maxOutputTokens: effectiveMaxTokens,
          ...(spec.supportsThinking ? { thinkingConfig: { thinkingLevel: 'low' } } : {}),
        },
      };

      try {
        const resp = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': geminiKey,
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(attemptTimeout),
        });
        const rawText = await resp.text();
        let data = null;
        try { data = JSON.parse(rawText); } catch { data = null; }
        if (!resp.ok) {
          lastError = `${spec.id}:${resp.status}`;
          continue;
        }
        const candParts = Array.isArray(data?.candidates?.[0]?.content?.parts)
          ? data.candidates[0].content.parts
          : [];
        const textSegments = candParts
          .filter((p) => !p?.thought && typeof p?.text === 'string')
          .map((p) => p.text.trim())
          .filter(Boolean);
        const fullText = textSegments.join(' ').replace(/[ \t]{2,}/g, ' ').trim();
        if (!fullText) {
          lastError = `${spec.id}:empty_parts`;
          continue;
        }
        return {
          ok: true,
          success: true,
          text: fullText,
          parts: [fullText],
          model_used: spec.id,
          provider_used: 'google_gemini',
          candidates: [{ content: { role: 'model', parts: [{ text: fullText }] } }],
        };
      } catch (err) {
        const isTimeout = err?.name === 'AbortError' || err?.name === 'TimeoutError';
        lastError = `${spec.id}:${isTimeout ? 'timeout' : (err?.message || 'network_error')}`;
      }
    }
  } else {
    lastError = 'MISSING_GEMINI_API_KEY';
  }

  // Fallback to ShopDonk OpenAI-compatible gateway if within deadline
  const remainingForFallback = deadlineMs - Date.now();
  if (openAiKey && remainingForFallback >= 1500) {
    const endpoint = /\/chat\/completions$/i.test(openAiBase)
      ? openAiBase
      : `${openAiBase}/chat/completions`;
    const messages = [];
    if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });
    messages.push({ role: 'user', content: combinedUserPrompt });

    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${openAiKey}`,
        },
        body: JSON.stringify({
          model: openAiModel,
          messages,
          temperature,
          max_tokens: Math.max(512, maxOutputTokens),
        }),
        signal: AbortSignal.timeout(remainingForFallback),
      });
      const rawText = await resp.text();
      let data = null;
      try { data = JSON.parse(rawText); } catch { data = null; }
      if (resp.ok) {
        const fullText = extractOpenAiContentText(data);
        if (fullText) {
          return {
            ok: true,
            success: true,
            text: fullText,
            parts: [fullText],
            model_used: String(data?.model || openAiModel),
            provider_used: 'openai_compat',
            candidates: [{ content: { role: 'model', parts: [{ text: fullText }] } }],
          };
        }
        lastError = `${openAiModel}:empty_choices`;
      } else {
        lastError = `${openAiModel}:${resp.status}`;
      }
    } catch (err) {
      const isTimeout = err?.name === 'AbortError' || err?.name === 'TimeoutError';
      lastError = `${openAiModel}:${isTimeout ? 'timeout' : (err?.message || 'network_error')}`;
    }
  }

  console.warn('[Server] /api/pet/chat/generate fallback failed:', lastError || 'UNAVAILABLE');
  return {
    ok: false,
    success: false,
    text: '',
    parts: [],
    model_used: 'none',
    provider_used: 'none',
    error: lastError || 'PET_CHAT_AI_UNAVAILABLE',
    candidates: [],
  };
}

app.post('/api/pet/chat/generate', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const out = await generatePetChatAiReply(req.body || {});
    return res.status(200).json(out);
  } catch (err) {
    console.error('[Server] /api/pet/chat/generate error:', err?.message || 'UNKNOWN');
    return res.status(200).json({
      ok: false,
      success: false,
      text: '',
      parts: [],
      model_used: 'none',
      provider_used: 'none',
      error: 'PET_CHAT_GENERATE_FAILED',
      candidates: [],
    });
  }
});

app.post('/api/pet/chat/save', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await savePetAiChatReply(body.userId, {
      userMessage: body.userMessage || body.user_message || '',
      petReply: body.petReply || body.pet_reply || '',
      petParts: Array.isArray(body.petParts)
        ? body.petParts
        : (Array.isArray(body.pet_parts) ? body.pet_parts : undefined),
      usedAi: body.usedAi ?? body.used_ai,
      petId: body.petId || body.pet_id,
    }, {
      username: getCleanParam(body.username),
      fallbackUsername: getCleanParam(body.fallbackUsername),
      avatarUrl: getCleanParam(body.avatarUrl),
    });
    return res.status(200).json(result);
  } catch (err) {
    console.error('[Server] /api/pet/chat/save error:', err);
    return res.status(200).json({ success: false, error: 'PET_CHAT_SAVE_FAILED', message: err.message });
  }
});

app.get('/api/admin/runtime-config', requireBackendApiKey, async (req, res) => {
  try {
    const configs = {};
    const revisions = {};
    for (const moduleKey of Object.keys(RUNTIME_CONFIG_SCHEMA)) {
      configs[moduleKey] = getRuntimeConfig(moduleKey);
      revisions[moduleKey] = getRuntimeConfigRevision(moduleKey);
    }
    return res.status(200).json({
      ok: true,
      schema: RUNTIME_CONFIG_SCHEMA,
      presets: RUNTIME_CONFIG_PRESETS,
      renderDefaults: CANVAS_RENDER_DEFAULTS,
      configs,
      revisions,
      rtp: computeMinigameRtp(configs.minigames),
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: 'RUNTIME_CONFIG_READ_FAILED',
      message: `Lỗi đọc cấu hình runtime: ${err.message}`,
    });
  }
});

app.get('/api/admin/runtime-config/audit', requireBackendApiKey, async (req, res) => {
  try {
    if (!supabase) {
      return res.status(200).json({ ok: true, audit: [] });
    }
    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.floor(rawLimit))) : 50;
    const moduleKey = String(req.query.moduleKey || req.query.config_key || '').trim();
    let query = supabase
      .from('server_runtime_config_audit')
      .select('*')
      .order('changed_at', { ascending: false })
      .limit(limit);
    if (moduleKey) {
      query = query.eq('config_key', moduleKey);
    }
    const { data: rows, error } = await query;
    if (error) {
      return res.status(500).json({
        ok: false,
        error: 'RUNTIME_CONFIG_AUDIT_FAILED',
        message: `Lỗi truy vấn lịch sử chỉnh sửa cấu hình: ${error.message}`,
      });
    }
    return res.status(200).json({ ok: true, audit: rows || [] });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: 'RUNTIME_CONFIG_AUDIT_FAILED',
      message: `Lỗi truy vấn lịch sử chỉnh sửa cấu hình: ${err.message}`,
    });
  }
});

app.put('/api/admin/runtime-config/:moduleKey', requireBackendApiKey, async (req, res) => {
  try {
    const moduleKey = String(req.params.moduleKey || '').trim();
    if (!RUNTIME_CONFIG_SCHEMA[moduleKey]) {
      return res.status(404).json({
        ok: false,
        error: 'UNKNOWN_MODULE',
        message: `Không tìm thấy nhóm cấu hình '${moduleKey}'.`,
      });
    }
    const patch = req.body?.patch ?? req.body ?? {};
    const changedBy = req.body?.changedBy || 'admin-api';
    const result = await updateRuntimeConfig(moduleKey, patch, changedBy);
    if (!result.ok) {
      const details = Array.isArray(result.errors) && result.errors.length > 0
        ? result.errors.join('; ')
        : (result.message || result.error || 'Dữ liệu cấu hình không hợp lệ.');
      return res.status(400).json({
        ok: false,
        error: result.error || 'VALIDATION_FAILED',
        errors: result.errors || [details],
        message: result.message || `Cấu hình '${moduleKey}' không hợp lệ: ${details}`,
      });
    }
    if (moduleKey === 'canvas_render') {
      clearAllImageAndRenderCaches();
    }
    return res.status(200).json({
      ok: true,
      moduleKey,
      revision: result.revision,
      config: result.config,
      ...(moduleKey === 'minigames' ? { rtp: computeMinigameRtp(result.config) } : {}),
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: 'RUNTIME_CONFIG_UPDATE_FAILED',
      message: `Lỗi cập nhật cấu hình runtime: ${err.message}`,
    });
  }
});

app.post('/api/admin/runtime-config/:moduleKey/rollback', requireBackendApiKey, async (req, res) => {
  try {
    const moduleKey = String(req.params.moduleKey || '').trim();
    if (!RUNTIME_CONFIG_SCHEMA[moduleKey]) {
      return res.status(404).json({
        ok: false,
        error: 'UNKNOWN_MODULE',
        message: `Không tìm thấy nhóm cấu hình '${moduleKey}'.`,
      });
    }
    const changedBy = req.body?.changedBy || 'admin-api';
    const result = await rollbackRuntimeConfig(moduleKey, changedBy);
    if (!result.ok) {
      const fallbackMsg = result.error === 'NO_AUDIT_HISTORY'
        ? `Chưa có lịch sử chỉnh sửa cho '${moduleKey}' để khôi phục.`
        : (result.message || `Khôi phục cấu hình '${moduleKey}' thất bại.`);
      return res.status(400).json({
        ok: false,
        error: result.error || 'ROLLBACK_FAILED',
        errors: result.errors,
        message: fallbackMsg,
      });
    }
    if (moduleKey === 'canvas_render') {
      clearAllImageAndRenderCaches();
    }
    return res.status(200).json({
      ok: true,
      moduleKey,
      revision: result.revision,
      config: result.config,
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: 'RUNTIME_CONFIG_ROLLBACK_FAILED',
      message: `Lỗi khôi phục cấu hình runtime: ${err.message}`,
    });
  }
});

app.post('/api/admin/invalidate-cache', requireDbAdminAuth, async (req, res) => {
  try {
    const body = req.body || {};
    const userIds = Array.isArray(body.userIds) ? body.userIds : (body.userId ? [body.userId] : []);
    for (const uid of userIds) {
      const cleanId = sanitizeUserId(uid);
      if (cleanId) invalidateInventoryCache(cleanId);
    }
    if (Array.isArray(body.itemIds)) {
      for (const iid of body.itemIds) {
        if (iid) invalidateUniqueItemCard(String(iid));
      }
    }
    if (Array.isArray(body.petTypes)) {
      for (const pt of body.petTypes) {
        if (pt) invalidateUniquePetCard(String(pt));
      }
    }

    const shouldClearRuntimeConfig = Boolean(body.clearRuntimeConfig) || Array.isArray(body.configKeys);
    const shouldClearRenderCaches = Boolean(body.clearRenderCaches)
      || (Array.isArray(body.configKeys) && body.configKeys.includes('canvas_render'));

    if (shouldClearRuntimeConfig) {
      await invalidateRuntimeConfigCache(Array.isArray(body.configKeys) ? body.configKeys : null);
    }
    if (shouldClearRenderCaches) {
      clearAllImageAndRenderCaches();
    }
    if (shouldClearRuntimeConfig || shouldClearRenderCaches) {
      await warmRuntimeConfigCache().catch(() => null);
    }
    const shouldRefreshDbState = Boolean(body.refreshDbState);
    if (shouldRefreshDbState) {
      await refreshDbControlState(true).catch(() => null);
    } else if (process.env.NODE_ENV !== 'test' && process.env.DISABLE_BG_SYNC !== '1') {
      refreshDbControlState(true).catch(() => null);
    }

    return res.status(200).json({
      success: true,
      cleared_users: userIds.length,
      cleared_runtime_config: shouldClearRuntimeConfig,
      cleared_render_caches: shouldClearRenderCaches,
      db_state_refreshed: shouldRefreshDbState,
      render_revision: getRuntimeConfigRevision('canvas_render'),
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'INVALIDATE_CACHE_FAILED', message: err.message });
  }
});

function constantTimeEqualSecret(aStr, bStr) {
  const aClean = String(aStr || '').trim();
  const bClean = String(bStr || '').trim();
  if (!aClean || !bClean) return false;
  const aBuf = Buffer.from(aClean, 'utf8');
  const bBuf = Buffer.from(bClean, 'utf8');
  return aBuf.length === bBuf.length && crypto.timingSafeEqual(aBuf, bBuf);
}

function requireDbAdminAuth(req, res, next) {
  const authHeader = String(req.headers['authorization'] || '').trim();
  const bearer = /^Bearer\s+(.+)$/i.test(authHeader) ? authHeader.replace(/^Bearer\s+/i, '').trim() : '';
  const syncKey = String(req.headers['x-sync-key'] || '').trim();
  const apiKey = String(req.headers['x-api-key'] || req.query?.api_key || '').trim();

  const routerSecret = String(process.env.ROUTER_ADMIN_SECRET || '').trim();
  const backendKey = String(process.env.BACKEND_API_KEY || '').trim();
  const syncSecret = String(process.env.SYNC_API_KEY || '').trim();

  const candidates = [bearer, syncKey, apiKey].filter(Boolean);
  if (candidates.length === 0) {
    return res.status(401).json({
      ok: false,
      success: false,
      error: 'UNAUTHORIZED',
      message: 'Thiếu khóa xác thực DB Admin/Sync.',
    });
  }

  const authorized = candidates.some((tok) =>
    (routerSecret && constantTimeEqualSecret(tok, routerSecret))
    || (backendKey && constantTimeEqualSecret(tok, backendKey))
    || (syncSecret && constantTimeEqualSecret(tok, syncSecret))
    || verifySyncToken(tok),
  );

  if (!authorized) {
    return res.status(401).json({
      ok: false,
      success: false,
      error: 'UNAUTHORIZED',
      message: 'Sai khóa xác thực DB Admin/Sync.',
    });
  }
  return next();
}

async function notifyLocalPostgrestProxyControl(payload = {}) {
  const role = resolveNodeRole();
  const supaKey = String(process.env.SUPABASE_KEY || '').trim();
  if (
    role === 'render' ||
    !supaKey ||
    process.env.NODE_ENV === 'test' ||
    process.env.DISABLE_BG_SYNC === '1'
  ) {
    return false;
  }
  const proxyPort = Number(process.env.POSTGREST_PROXY_PORT || 5435);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  timer.unref?.();
  try {
    const resp = await fetch(`http://127.0.0.1:${proxyPort}/_sync/control`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supaKey,
        Authorization: `Bearer ${supaKey}`,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    return resp.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

app.post('/api/admin/db-state-refresh', requireDbAdminAuth, async (req, res) => {
  try {
    const pushedState = req.body?.state && typeof req.body.state === 'object' && !Array.isArray(req.body.state)
      ? req.body.state
      : null;
    const state = await refreshDbControlState(true, pushedState ? { state: pushedState } : {});
    await notifyLocalPostgrestProxyControl(pushedState ? { state } : { refreshDbState: true, state });
    return res.status(200).json({ ok: true, success: true, state });
  } catch (err) {
    return res.status(500).json({ ok: false, success: false, error: 'DB_STATE_REFRESH_FAILED', message: err.message });
  }
});

app.post('/api/admin/db-sync-now', requireDbAdminAuth, async (req, res) => {
  try {
    const result = await runInstantOrPeriodicSync({
      force: true,
      reason: String(req.body?.reason || 'manual-sync-now'),
      target: req.body?.target ? String(req.body.target).toLowerCase() : null,
    });
    const status = result.ok ? 200 : (result.busy ? 409 : 500);
    return res.status(status).json({ success: Boolean(result.ok), ...result });
  } catch (err) {
    return res.status(500).json({ ok: false, success: false, error: 'DB_SYNC_NOW_FAILED', message: err.message });
  }
});

app.post('/api/admin/db-catchup', requireDbAdminAuth, async (req, res) => {
  try {
    const nodeRole = resolveNodeRole();
    if (nodeRole !== 'legacy') {
      return res.status(400).json({
        ok: false,
        success: false,
        error: 'CATCHUP_REQUIRES_LEGACY_ROLE',
        nodeRole,
        message: 'Chỉ node LEGACY mới được phép thực hiện db-catchup.',
      });
    }
    const result = await runLegacyStartupCatchup({
      reason: String(req.body?.reason || 'manual-catchup'),
      restoreWriter: req.body?.restoreWriter !== false,
      onMaintenanceMode: async (flag) => {
        await notifyLocalPostgrestProxyControl({ maintenanceSyncing: Boolean(flag), refreshDbState: !flag });
      },
    });
    const status = result.ok ? 200 : (result.busy ? 409 : 500);
    return res.status(status).json({ success: Boolean(result.ok), ...result });
  } catch (err) {
    return res.status(500).json({ ok: false, success: false, error: 'DB_CATCHUP_FAILED', message: err.message });
  }
});

app.post('/api/admin/self-update', async (req, res) => {
  const token = req.headers['x-sync-key'] || req.headers['x-api-key'] || '';
  if (!verifySyncToken(token)) {
    return res.status(403).json({
      ok: false,
      success: false,
      error: 'FORBIDDEN',
      message: 'Thiếu hoặc sai khóa đồng bộ x-sync-key.',
    });
  }
  const result = await performSelfUpdate({
    repoRoot: PROJECT_ROOT,
    reason: String(req.body?.reason || 'remote-exe'),
    scheduleExit: !process.env.RENDER,
  });
  return res.status(result.ok ? 200 : 500).json(result);
});

const ALLOWED_AI_SYNC_ENV_KEYS = new Set([
  'GEMINI_API_KEY',
  'AI_OPENAI_BASE_URL',
  'AI_OPENAI_API_KEY',
  'AI_OPENAI_MODEL',
  'AI_OPENAI_REASONING_EFFORT',
  'AI_OPENAI_TIMEOUT_MS',
  'AI_MAX_CONTEXT_TOKENS',
]);

app.post('/api/admin/sync-ai-env', async (req, res) => {
  const token = req.headers['x-sync-key'] || req.headers['x-api-key'] || '';
  if (!verifySyncToken(token)) {
    return res.status(403).json({
      ok: false,
      success: false,
      error: 'FORBIDDEN',
      message: 'Thiếu hoặc sai khóa đồng bộ x-sync-key.',
    });
  }
  if (process.env.RENDER) {
    return res.status(400).json({ ok: false, error: 'UNSUPPORTED_ON_RENDER' });
  }
  const vars = req.body?.vars;
  if (!vars || typeof vars !== 'object' || Array.isArray(vars)) {
    return res.status(400).json({ ok: false, error: 'INVALID_VARS_PAYLOAD' });
  }
  const updates = [];
  for (const [k, rawVal] of Object.entries(vars)) {
    if (!ALLOWED_AI_SYNC_ENV_KEYS.has(k)) {
      return res.status(400).json({ ok: false, error: 'DISALLOWED_ENV_KEY', key: k });
    }
    const val = String(rawVal ?? '').trim();
    if (!val || val.length > 256 || /[\r\n\0]/.test(val)) {
      return res.status(400).json({ ok: false, error: 'INVALID_ENV_VALUE', key: k });
    }
    updates.push([k, val]);
  }
  if (updates.length === 0) {
    return res.status(400).json({ ok: false, error: 'EMPTY_UPDATES' });
  }
  try {
    const envPath = path.join(PROJECT_ROOT, '.env');
    let raw = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
    const lines = raw ? raw.split(/\r?\n/) : [];
    for (const [k, val] of updates) {
      const idx = lines.findIndex((l) => l.startsWith(`${k}=`));
      if (idx >= 0) lines[idx] = `${k}=${val}`;
      else lines.push(`${k}=${val}`);
      process.env[k] = val;
    }
    const cleanOut = `${lines.join('\n').replace(/\n+$/, '')}\n`;
    fs.writeFileSync(envPath, cleanOut, 'utf8');
    return res.status(200).json({
      ok: true,
      success: true,
      nodeRole: String(process.env.NODE_ROLE || '').trim().toLowerCase() || 'unknown',
      updated_keys: updates.map(([k]) => k),
      live_applied: true,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: 'SYNC_AI_ENV_FAILED', message: err?.message || String(err) });
  }
});

app.post('/api/admin/migrate-local-db', async (req, res) => {
  const token = req.headers['x-sync-key'] || req.headers['x-api-key'] || '';
  if (!verifySyncToken(token)) {
    return res.status(403).json({
      ok: false,
      success: false,
      error: 'FORBIDDEN',
      message: 'Thiếu hoặc sai khóa đồng bộ x-sync-key.',
    });
  }
  if (process.env.RENDER) {
    return res.status(400).json({ ok: false, error: 'UNSUPPORTED_ON_RENDER' });
  }
  const nodeRole = String(process.env.NODE_ROLE || '').trim().toLowerCase();
  if (nodeRole !== 'legacy' && nodeRole !== 'tuf') {
    return res.status(400).json({ ok: false, error: 'INVALID_NODE_ROLE', nodeRole });
  }
  try {
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const execFileAsync = promisify(execFile);
    const runScript = async (scriptName) => {
      const { stdout, stderr } = await execFileAsync(
        process.execPath,
        [path.join(PROJECT_ROOT, 'scripts', scriptName), '--target', nodeRole, '--apply'],
        { cwd: PROJECT_ROOT, timeout: 90_000, windowsHide: true },
      );
      return { stdout: String(stdout || '').trim(), stderr: String(stderr || '').trim() };
    };
    const v26 = await runScript('migrate_v2_6_expansion.mjs');
    const v26DongPhu = await runScript('migrate_v2_6_dongphu_thutrieu.mjs');
    const v27 = await runScript('migrate_v2_7_mega.mjs');
    const sepayQr = await runScript('migrate_sepay_qr.mjs');
    const v30Economy = await runScript('migrate_v3_0_economy_modes.mjs');
    const v30VampireDomains = await runScript('migrate_v3_0_vampire_domains.mjs');
    const v31Santhu = await runScript('migrate_v3_1_santhu_and_decay.mjs');
    const triggers = await runScript('migrate_v2_2_sync_triggers.mjs');
    return res.status(200).json({
      ok: true,
      success: true,
      nodeRole,
      migrateV26: v26.stdout,
      migrateV26DongPhu: v26DongPhu.stdout,
      migrateV27: v27.stdout,
      migrateSepayQr: sepayQr.stdout,
      migrateV30Economy: v30Economy.stdout,
      migrateV30VampireDomains: v30VampireDomains.stdout,
      migrateV31Santhu: v31Santhu.stdout,
      syncTriggers: triggers.stdout,
    });
  } catch (err) {
    console.error('[Server] /api/admin/migrate-local-db error:', err);
    return res.status(500).json({
      ok: false,
      success: false,
      error: 'LOCAL_MIGRATION_FAILED',
      message: err?.message || String(err),
      stderr: String(err?.stderr || '').slice(-1000),
    });
  }
});

mountRealmRoutes(app);
mountSepayQrRoutes(app, {
  requireBackendApiKey,
  verifySyncToken,
  projectRoot: PROJECT_ROOT,
});
app.use('/api/v30', createV30EconomyRouter({ requireUpdateAck }));
app.use('/api/v31', createV31SanthuRouter({ requireUpdateAck }));

// =========================================================================
// VER 1.9 ROUTES: /bet, /dungeon, /use, /autofarm, Tay Hắc Ám
// =========================================================================
function respondSafe200(res, result, fallbackTitle = 'Thông Báo') {
  const rawPayload = result && typeof result === 'object' ? result : { success: false, message: 'Lỗi không xác định' };
  const payload = { ...rawPayload };
  sanitizePayloadErrorFieldsInPlace(payload);

  const reqPath = res?.req?.path || res?.req?.originalUrl || '';
  const msg = sanitizePublicErrorMessage(payload.message || payload.description || '');
  const desc = sanitizePublicErrorMessage(payload.description || payload.message || '');
  const rawImageUrl = typeof payload.image_url === 'string' ? payload.image_url.trim() : '';
  const fallbackErrImage = payload.success === false ? resolvePathScopedErrorImageUrl(reqPath) : '';
  const effectiveImageUrl = rawImageUrl || fallbackErrImage;
  const imageUrl = effectiveImageUrl ? appendRenderRevisionToUrl(effectiveImageUrl) : '';
  const rawThumb = typeof payload.thumbnail_url === 'string' ? payload.thumbnail_url.trim() : '';
  const thumbnailUrl = /^https?:\/\//i.test(rawThumb) ? rawThumb : (imageUrl || SAFE_FALLBACK_THUMB);
  const safeTitle = payload.title || fallbackTitle;
  const topText = sanitizePublicErrorMessage(payload.top_text || `## ${safeTitle}`);
  const bodyText = sanitizePublicErrorMessage(payload.body_text || desc || msg || safeTitle);
  const out = {
    ...payload,
    title: safeTitle,
    description: desc,
    message: msg || desc,
    top_text: topText,
    body_text: bodyText,
    thumbnail_url: thumbnailUrl,
    image_url: imageUrl,
    has_image: imageUrl ? 'true' : 'false',
  };
  sanitizePayloadErrorFieldsInPlace(out);
  return res.status(200).json(out);
}

function slimBetHttpPayload(payload) {
  if (!payload || typeof payload !== 'object') return payload;
  const slim = { ...payload };
  delete slim.shopItems;
  if (slim.match && typeof slim.match === 'object') {
    const { botA, botB, winnerBot, ...restMatch } = slim.match;
    const isFighting = slim.phase === 'fighting';
    if (!isFighting) {
      delete restMatch.winnerSide;
      delete restMatch.winProbA;
      delete restMatch.winProbB;
      delete restMatch.rounds;
    }
    const stripBot = (b) => {
      if (!b || typeof b !== 'object') return b;
      const { profile, ...restBot } = b;
      return restBot;
    };
    slim.match = {
      ...restMatch,
      ...(botA ? { botA: stripBot(botA) } : {}),
      ...(botB ? { botB: stripBot(botB) } : {}),
      ...(isFighting && winnerBot ? { winnerBot: stripBot(winnerBot) } : {}),
    };
  }
  return slim;
}

const BET_FEATURE_ENABLED = String(process.env.BET_FEATURE_ENABLED ?? 'true').toLowerCase() !== 'false';

function respondBetPaused(res) {
  const msg = 'Đấu Trường Cá Cược Huyền Vũ (`/bet`) hiện đang **tạm tắt bảo trì**. Các tính năng khác vẫn hoạt động bình thường!';
  const bannerUrl = `${ASSET_CDN_BASE_URL}/v1_9/banner_bet_arena.webp`;
  return res.status(200).json({
    success: false,
    paused: true,
    title: 'Đấu Trường Cá Cược Tạm Bảo Trì',
    description: msg,
    top_text: `## Đấu Trường Cá Cược Tạm Bảo Trì\n• ${msg}`,
    body_text: msg,
    thumbnail_url: bannerUrl,
    image_url: bannerUrl,
    has_image: 'true',
  });
}

app.get('/api/bet/hub/:userId', requireUpdateAck, async (req, res) => {
  try {
    if (!BET_FEATURE_ENABLED) return respondBetPaused(res);
    return respondSafe200(res, slimBetHttpPayload(await getBetHub(req.params.userId)), 'Đấu Trường Cá Cược');
  } catch (err) {
    return respondSafe200(res, {
      success: false,
      message: err.message,
      image_url: SAFE_FALLBACK_BET_BANNER,
      thumbnail_url: SAFE_FALLBACK_BET_BANNER,
    }, 'Lỗi Cá Cược');
  }
});

app.post('/api/bet/convert', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    if (!BET_FEATURE_ENABLED) return respondBetPaused(res);
    const b = req.body || {};
    const result = await convertBetChips(b.userId, getCleanParam(b.direction, b.mode), b.amount);
    if (result?.status === 400) return res.status(400).json(slimBetHttpPayload(result));
    return respondSafe200(res, slimBetHttpPayload(result), 'Quy Đổi Chip');
  } catch (err) {
    return respondSafe200(res, {
      success: false,
      message: err.message,
      image_url: SAFE_FALLBACK_BET_BANNER,
      thumbnail_url: SAFE_FALLBACK_BET_BANNER,
    }, 'Lỗi Quy Đổi Chip');
  }
});

app.post('/api/bet/wager', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    if (!BET_FEATURE_ENABLED) return respondBetPaused(res);
    const b = req.body || {};
    const result = await placeBetWager(b.userId, getCleanParam(b.side), b.amount);
    if (result?.status === 400) return res.status(400).json(slimBetHttpPayload(result));
    return respondSafe200(res, slimBetHttpPayload(result), 'Đặt Cược');
  } catch (err) {
    return respondSafe200(res, {
      success: false,
      message: err.message,
      image_url: SAFE_FALLBACK_BET_BANNER,
      thumbnail_url: SAFE_FALLBACK_BET_BANNER,
    }, 'Lỗi Đặt Cược');
  }
});

app.post('/api/bet/shop', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    if (!BET_FEATURE_ENABLED) return respondBetPaused(res);
    const b = req.body || {};
    const result = await buyBetShopItem(b.userId, getCleanParam(b.itemId, b.item_id), b.quantity ?? 1);
    if (result?.status === 400) return res.status(400).json(result);
    return respondSafe200(res, result, 'Quầy Đổi Chip');
  } catch (err) {
    return respondSafe200(res, {
      success: false,
      message: err.message,
      image_url: SAFE_FALLBACK_BET_BANNER,
      thumbnail_url: SAFE_FALLBACK_BET_BANNER,
    }, 'Lỗi Quầy Đổi Chip');
  }
});

app.get('/api/bet/history/:userId', requireUpdateAck, async (req, res) => {
  try {
    if (!BET_FEATURE_ENABLED) return respondBetPaused(res);
    return respondSafe200(res, await getBetHistoryAndLeaderboard(req.params.userId), 'BXH Cá Cược');
  } catch (err) {
    return respondSafe200(res, {
      success: false,
      message: err.message,
      image_url: SAFE_FALLBACK_BET_BANNER,
      thumbnail_url: SAFE_FALLBACK_BET_BANNER,
    }, 'Lỗi BXH Cá Cược');
  }
});

app.get('/api/bet/card/:epochSpec', async (req, res) => {
  try {
    const raw = String(req.params.epochSpec || '').trim();
    const isPng = raw.toLowerCase().endsWith('.png');
    const ep = Number(raw.replace(/\.(webp|png)$/i, ''));
    if (!Number.isFinite(ep) || ep <= 0) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(400).json({ success: false, message: 'Invalid bet epoch' });
    }
    const { epoch: curEp, remainingSec } = getBetEpochInfo();
    if (ep > curEp) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(403).json({ success: false, message: 'Phiên cược này chưa mở!' });
    }
    const lockSec = getCurrentBetLockSeconds();
    const p = String(req.query.p || '').toLowerCase();
    if (p === 'fighting' && ep === curEp && remainingSec > lockSec) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(403).json({
        success: false,
        locked: true,
        epoch: ep,
        remainingSec,
        message: `Phiên cược #${ep} đang mở, kết quả được bảo mật tới khi đóng sổ!`,
      });
    }
    const isPreview = ep === curEp && remainingSec > lockSec;
    const buf = await getBetCardBuffer(ep, isPreview, isPng ? 'png' : 'webp');
    res.setHeader('Content-Type', isPng ? 'image/png' : 'image/webp');
    res.setHeader('Content-Length', buf.length);
    if (isPreview && p === 'betting') {
      res.setHeader('Cache-Control', `public, max-age=${Math.max(1, Math.floor(remainingSec - lockSec))}`);
    } else if (!isPreview) {
      res.setHeader('Cache-Control', 'public, max-age=300');
    } else {
      res.setHeader('Cache-Control', 'no-store');
    }
    return res.end(buf);
  } catch (err) {
    console.error('[Server] Lỗi render /api/bet/card:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
});

app.get('/api/dungeon/boss-preview/:runIdSpec', async (req, res) => {
  try {
    const raw = String(req.params.runIdSpec || '').trim();
    const isPng = raw.toLowerCase().endsWith('.png');
    const runId = raw.replace(/\.(webp|png)$/i, '');
    const buf = await getDungeonBossPreviewBuffer(runId, isPng ? 'png' : 'webp');
    if (!buf) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy lượt Bí Cảnh.' });
    }
    res.setHeader('Content-Type', isPng ? 'image/png' : 'image/webp');
    res.setHeader('Content-Length', buf.length);
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.end(buf);
  } catch (err) {
    console.error('[Server] Lỗi render /api/dungeon/boss-preview:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
});

app.get('/dungeon/boss-loadout/:runId', async (req, res) => {
  try {
    const runId = String(req.params.runId || '').trim();
    const battleResult = await getDungeonBossPreviewBattle(runId);
    if (!battleResult) {
      return res.status(404).send('<html><body style="background:#0f172a;color:#e2e8f0;font-family:sans-serif;padding:32px;text-align:center;"><h2>Không tìm thấy lượt Bí Cảnh!</h2><p>Lượt Bí Cảnh này đã kết thúc hoặc không tồn tại.</p></body></html>');
    }
    const html = renderPreBattleLoadoutHtml(battleResult, {
      title: `Soi Trùm Cuối Bí Cảnh — ${battleResult?.combatants?.defender?.name || 'Boss'}`,
      subtitle: `${battleResult?.combatants?.attacker?.name || 'Tu Sĩ'} vs ${battleResult?.combatants?.defender?.name || 'Boss Tầng 12'}`,
      badgeText: 'Bí Cảnh Tầng 12 • Trùm Cuối',
      statusBanner: 'Soi trước chỉ số, Pet HAX, Pháp Bảo & Lãnh Địa của Trùm Cuối trước khi quyết định Khiêu Chiến hoặc Rút Lui.',
      previewImageUrl: `/api/dungeon/boss-preview/${encodeURIComponent(runId)}.webp`,
      themeAccent: '#f59e0b',
    });
    res.set('Content-Type', 'text/html; charset=utf-8');
    res.set('Cache-Control', 'no-cache');
    return res.status(200).send(html);
  } catch (err) {
    console.error('[Server] Lỗi render /dungeon/boss-loadout:', err);
    return res.status(500).send('Lỗi hiển thị thông tin Trùm Cuối.');
  }
});

app.get('/api/dungeon/hub/:userId', requireUpdateAck, async (req, res) => {
  try {
    return respondSafe200(res, await getDungeonHub(req.params.userId), 'Bí Cảnh Cổ Mộ');
  } catch (err) {
    return respondSafe200(res, {
      success: false,
      message: err.message,
      image_url: SAFE_FALLBACK_DUNGEON_BANNER,
      thumbnail_url: SAFE_FALLBACK_DUNGEON_BANNER,
    }, 'Lỗi Bí Cảnh');
  }
});

app.post('/api/dungeon/start', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const b = req.body || {};
    return respondSafe200(res, await startDungeonRun(b.userId), 'Bắt Đầu Bí Cảnh');
  } catch (err) {
    return respondSafe200(res, {
      success: false,
      message: err.message,
      image_url: SAFE_FALLBACK_DUNGEON_BANNER,
      thumbnail_url: SAFE_FALLBACK_DUNGEON_BANNER,
    }, 'Lỗi Bí Cảnh');
  }
});

app.post('/api/dungeon/door', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const b = req.body || {};
    return respondSafe200(res, await chooseDungeonDoor(b.userId, Number(b.doorIdx ?? b.door_idx ?? 0)), 'Bí Cảnh Cổ Mộ');
  } catch (err) {
    return respondSafe200(res, {
      success: false,
      message: err.message,
      image_url: SAFE_FALLBACK_DUNGEON_BANNER,
      thumbnail_url: SAFE_FALLBACK_DUNGEON_BANNER,
    }, 'Lỗi Bí Cảnh');
  }
});

app.post('/api/dungeon/retreat', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const b = req.body || {};
    return respondSafe200(res, await retreatDungeonRun(b.userId), 'Rút Lui Bí Cảnh');
  } catch (err) {
    return respondSafe200(res, {
      success: false,
      message: err.message,
      image_url: SAFE_FALLBACK_DUNGEON_BANNER,
      thumbnail_url: SAFE_FALLBACK_DUNGEON_BANNER,
    }, 'Lỗi Bí Cảnh');
  }
});

app.get('/api/use/hub/:userId', requireUpdateAck, async (req, res) => {
  try {
    return respondSafe200(res, await getUseHub(req.params.userId), 'Vật Phẩm Tiêu Hao');
  } catch (err) {
    return respondSafe200(res, { success: false, message: err.message }, 'Lỗi /use');
  }
});

app.post('/api/use/item', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const b = req.body || {};
    const rawQty = b.quantity === undefined || b.quantity === null
      ? 1
      : (typeof b.quantity === 'string' && /^\{.+\}$/.test(b.quantity.trim()) ? 1 : b.quantity);
    const result = await useConsumableItem(b.userId, {
      itemId: getCleanParam(b.itemId, b.item_id) || getCleanParam(b.targetId),
      category: getCleanParam(b.category, b.nhom) || 'pet',
      quantity: rawQty,
      extraText: getCleanParam(b.extraText, b.extra_text),
    });
    if (!result?.success && result?.status >= 400 && result?.status < 500) {
      return res.status(result.status).json(backfillBotGhostErrorFields({
        image_url: '',
        has_image: 'false',
        ...result,
      }, req.path));
    }
    return respondSafe200(res, result, 'Sử Dụng Vật Phẩm');
  } catch (err) {
    return respondSafe200(res, { success: false, message: err.message }, 'Lỗi /use');
  }
});

app.get('/api/farm/autofarm/:userId', requireUpdateAck, async (req, res) => {
  try {
    const dbOpts = req.app?.locals?.supabase ? { supabase: req.app.locals.supabase } : undefined;
    return respondSafe200(res, await getAutoFarmSettings(getCleanParam(req.params.userId), dbOpts), 'AutoFarm');
  } catch (err) {
    return respondSafe200(res, { success: false, message: err.message }, 'Lỗi AutoFarm');
  }
});

app.post('/api/farm/autofarm', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const b = req.body || {};
    const userId = getCleanParam(b.userId, b.user_id);
    const rawToggle = typeof b.enabled === 'boolean'
      ? b.enabled
      : (b.enabled !== undefined && b.enabled !== null && typeof b.enabled !== 'string'
          ? 'INVALID'
          : (getCleanParam(b.enabled, b.trang_thai) ?? undefined));
    const dbOpts = req.app?.locals?.supabase ? { supabase: req.app.locals.supabase } : undefined;
    return respondSafe200(res, await updateAutoFarmSettings(userId, {
      enabled: rawToggle,
      seedId: getCleanParam(b.seedId, b.hat_giong) ?? undefined,
      eggId: getCleanParam(b.eggId, b.trung) ?? undefined,
    }, dbOpts), 'Cập Nhật AutoFarm');
  } catch (err) {
    return respondSafe200(res, { success: false, message: err.message }, 'Lỗi AutoFarm');
  }
});

app.post('/api/roll/dark-hand/claim', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const b = req.body || {};
    return respondSafe200(res, await claimDarkHandRoll(b.userId, getCleanParam(b.escrowId, b.escrow_id)), 'Đẩy Lùi Tay Hắc Ám');
  } catch (err) {
    return respondSafe200(res, { success: false, message: err.message }, 'Lỗi Tay Hắc Ám');
  }
});

function stripAutorollPlaceholder(val) {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : NaN;
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const trimmed = safeDecodeParam(val.trim());
    if (!trimmed || /^\{.*\}$/.test(trimmed) || isUnresolvedBotGhostVar(trimmed)) return null;
    return trimmed;
  }
  return val;
}

const handleAutorollRequest = async (req, res) => {
  const abortController = new AbortController();
  const onPrematureClose = () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  };
  const onReqClose = () => {
    if (!res.writableEnded && (!req.complete || req.aborted || req.socket?.destroyed)) {
      abortController.abort();
    }
  };
  req.on('aborted', onPrematureClose);
  req.on('close', onReqClose);
  res.on('close', onPrematureClose);

  try {
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id);

    const rawMaxRolls = stripAutorollPlaceholder(b.maxRolls) ?? stripAutorollPlaceholder(b.toi_da);
    let maxRolls = 350;
    if (rawMaxRolls !== null) {
      const parsedMax = parsePositiveSafeInt(rawMaxRolls, { min: 1 });
      if (parsedMax === null) {
        return sendBotGhostCompatibleJson(req, res, {
          success: false,
          status: 400,
          error: 'INVALID_MAX_ROLLS',
          message: 'Giá trị số lượt quay tối đa không hợp lệ.',
        }, { err: `${uiEm('ui_warn')} LỖI AUTO-ROLL` });
      }
      maxRolls = parsedMax;
    }

    const rawReserveLt = stripAutorollPlaceholder(b.reserveLt) ?? stripAutorollPlaceholder(b.giu_lai_lt);
    let reserveLt = 0;
    if (rawReserveLt !== null) {
      const parsedReserve = parsePositiveSafeInt(rawReserveLt, { min: 0 });
      if (parsedReserve === null) {
        return sendBotGhostCompatibleJson(req, res, {
          success: false,
          status: 400,
          error: 'INVALID_RESERVE_LT',
          message: 'Giá trị giữ lại Linh Thạch không hợp lệ.',
        }, { err: `${uiEm('ui_warn')} LỖI AUTO-ROLL` });
      }
      reserveLt = parsedReserve;
    }

    const rawUseTicket = stripAutorollPlaceholder(b.useTicket) ?? stripAutorollPlaceholder(b.dung_ve);
    let useTicket = false;
    if (typeof rawUseTicket === 'boolean') {
      useTicket = rawUseTicket;
    } else if (typeof rawUseTicket === 'number') {
      useTicket = rawUseTicket === 1;
    } else if (typeof rawUseTicket === 'string') {
      const normTicket = rawUseTicket.trim().toLowerCase();
      useTicket = ['true', '1', 'yes', 'on', 'co', 'có', 've', 'vé', 'ticket', 'tickets'].includes(normTicket);
    }

    const poolVal = stripAutorollPlaceholder(b.pool) ?? stripAutorollPlaceholder(b.loai) ?? 'equipment';
    const targetVal = stripAutorollPlaceholder(b.target) ?? stripAutorollPlaceholder(b.muc_tieu);
    const autosellVal = stripAutorollPlaceholder(b.autosellPreset) ?? stripAutorollPlaceholder(b.tu_ban_rac) ?? 'default';
    const wishlistVal = stripAutorollPlaceholder(b.wishlistPet)
      ?? stripAutorollPlaceholder(b.wishlist_pet)
      ?? stripAutorollPlaceholder(b.signature_wishlist)
      ?? stripAutorollPlaceholder(b.petType)
      ?? stripAutorollPlaceholder(b.pet_type);

    const result = await autoRollGacha(uid, {
      pool: typeof poolVal === 'string' ? poolVal : 'equipment',
      ...(typeof targetVal === 'string' && targetVal ? { target: targetVal } : {}),
      maxRolls,
      reserveLt,
      autosellPreset: typeof autosellVal === 'string' ? autosellVal : 'default',
      useTicket,
      ...(typeof wishlistVal === 'string' && wishlistVal ? { wishlistPet: wishlistVal } : {}),
      username: getCleanParam(b.username),
      fallbackUsername: getCleanParam(b.fallbackUsername),
      avatarUrl: getCleanParam(b.avatarUrl),
      signal: abortController.signal,
    });
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${em('su_sparkle')} KẾT QUẢ AUTO-ROLL GACHA`,
      err: `${uiEm('ui_warn')} CHƯA THỂ AUTO-ROLL`,
      okColor: '#10b981',
      always200On4xx: true,
    });
  } catch (err) {
    console.error('[Server] /api/roll/autoroll error:', err);
    return sendBotGhostCatchError(req, res, 'AUTOROLL_FAILED', err, `${uiEm('ui_warn')} LỖI AUTO-ROLL`);
  } finally {
    req.off?.('aborted', onPrematureClose);
    req.off?.('close', onReqClose);
    res.off?.('close', onPrematureClose);
  }
};

app.post('/api/roll/autoroll', requireBackendApiKey, requireUpdateAck, handleAutorollRequest);
app.post('/api/autoroll', requireBackendApiKey, requireUpdateAck, handleAutorollRequest);
app.post('/api/gacha/autoroll', requireBackendApiKey, requireUpdateAck, handleAutorollRequest);

// =========================================================================
// VER 2.0 ROUTES: /quanli, Ví Tiêu Vặt Pet & fuyumi-admin /quanli Sync
// =========================================================================
app.post('/api/quanli/hub', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id);
    const result = await getQuanliHub(uid, {
      username: getCleanParam(b.username),
      fallbackUsername: getCleanParam(b.fallbackUsername),
      avatarUrl: getCleanParam(b.avatarUrl),
    });
    return respondSafe200(res, result, 'Phố Thương Mại Tiên Giới');
  } catch (err) {
    return respondSafe200(res, { success: false, error: 'QUANLI_HUB_FAILED', message: err.message }, 'Lỗi /quanli');
  }
});

app.post('/api/quanli/action', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id);
    const result = await performQuanliAction(uid, {
      action: getCleanParam(b.action, b.hanh_dong),
      shop_id: stripAutorollPlaceholder(b.shopId) ?? stripAutorollPlaceholder(b.shop_id) ?? undefined,
      slot_index: stripAutorollPlaceholder(b.slotIndex) ?? stripAutorollPlaceholder(b.slot_index) ?? undefined,
      shop_type: getCleanParam(b.shopType, b.shop_type),
      new_shop_type: getCleanParam(b.newShopType, b.new_shop_type),
      axis: getCleanParam(b.axis, b.truc),
      steps: stripAutorollPlaceholder(b.steps) ?? stripAutorollPlaceholder(b.so_cap) ?? 1,
      pet_id: stripAutorollPlaceholder(b.petId) ?? stripAutorollPlaceholder(b.pet_id) ?? undefined,
      slot_pos: stripAutorollPlaceholder(b.slotPos) ?? stripAutorollPlaceholder(b.slot_pos) ?? 1,
      tier: stripAutorollPlaceholder(b.tier) ?? stripAutorollPlaceholder(b.goi) ?? 1,
      payment_method: getCleanParam(b.paymentMethod, b.payment_method) || 'essence',
      amount_lt: stripAutorollPlaceholder(b.amountLt) ?? stripAutorollPlaceholder(b.amount_lt) ?? stripAutorollPlaceholder(b.amount) ?? undefined,
      mode: getCleanParam(b.mode, b.allowance_mode, b.che_do),
      vacation_mode: b.vacationMode ?? b.vacation_mode,
    });
    if (result?.status === 400) return res.status(400).json(result);
    return respondSafe200(res, result, 'Phố Thương Mại Tiên Giới');
  } catch (err) {
    return respondSafe200(res, { success: false, error: 'QUANLI_ACTION_FAILED', message: err.message }, 'Lỗi Thao Tác /quanli');
  }
});

app.post('/api/quanli/logs', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id);
    return respondSafe200(res, await getQuanliLogs(uid), 'Sổ Khách Quý & Nhật Ký');
  } catch (err) {
    return respondSafe200(res, { success: false, error: 'QUANLI_LOGS_FAILED', message: err.message }, 'Lỗi Sổ Khách Quý');
  }
});

app.post('/api/quanli/wiki', requireBackendApiKey, async (req, res) => {
  try {
    return respondSafe200(res, await getQuanliWiki(), 'Cẩm Nang /quanli');
  } catch (err) {
    return respondSafe200(res, { success: false, error: 'QUANLI_WIKI_FAILED', message: err.message }, 'Lỗi Cẩm Nang /quanli');
  }
});

app.post('/api/pet/allowance/deposit', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id);
    const amount = b.amountLt ?? b.amount_lt ?? b.amount ?? b.so_luong;
    const petId = b.petId ?? b.pet_id ?? null;
    const rawMode = String(getCleanParam(b.mode, b.action) || 'deposit').trim().toLowerCase();
    const isWithdraw = ['withdraw', 'withdraw_free', 'withdraw_emergency'].includes(rawMode);
    const result = isWithdraw
      ? await withdrawPetWallet(uid, amount, petId)
      : await depositPetWallet(uid, amount, petId);
    if (result?.status === 400) return res.status(400).json(result);
    return respondSafe200(res, result, 'Ví Tiêu Vặt Linh Thú');
  } catch (err) {
    return respondSafe200(res, { success: false, error: 'PET_ALLOWANCE_DEPOSIT_FAILED', message: err.message }, 'Lỗi Ví Tiêu Vặt');
  }
});

app.post('/api/pet/allowance/toggle', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id);
    const mode = getCleanParam(b.mode, b.che_do) || 'off';
    const petId = b.petId ?? b.pet_id ?? null;
    return respondSafe200(res, await togglePetAllowance(uid, mode, petId), 'Tự Động Cấp Tiêu Vặt');
  } catch (err) {
    return respondSafe200(res, { success: false, error: 'PET_ALLOWANCE_TOGGLE_FAILED', message: err.message }, 'Lỗi Tự Động Cấp Tiêu Vặt');
  }
});

app.get('/api/pet/shopping-logs/:userId', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    return respondSafe200(res, await getPetShoppingLogs(req.params.userId), 'Nhật Ký Dạo Phố Pet');
  } catch (err) {
    return respondSafe200(res, { success: false, error: 'PET_SHOPPING_LOGS_FAILED', message: err.message }, 'Lỗi Nhật Ký Dạo Phố');
  }
});

app.get('/api/admin/quanli/overview', requireBackendApiKey, async (req, res) => {
  try {
    const result = await getAdminQuanliOverview();
    return res.status(200).json(result);
  } catch (err) {
    return res.status(500).json({ ok: false, success: false, error: 'ADMIN_QUANLI_OVERVIEW_FAILED', message: err.message });
  }
});

app.post('/api/admin/quanli/user/:userId', requireBackendApiKey, async (req, res) => {
  try {
    const result = await adminUpdateQuanliUser(req.params.userId, req.body || {});
    return res.status(result.status || 200).json(result);
  } catch (err) {
    return res.status(500).json({ ok: false, success: false, error: 'ADMIN_QUANLI_UPDATE_FAILED', message: err.message });
  }
});

// =========================================================================
// VER 2.7 ADMIN SECURITY ROUTES: 4-Layer Anti-Clone Cluster Radar
// =========================================================================
app.get('/api/admin/anti-clone/flags', requireBackendApiKey, async (req, res) => {
  try {
    const result = await listAntiCloneFlags({
      status: getCleanParam(req.query.status),
      frozenOnly: req.query.frozenOnly ?? req.query.frozen_only,
      minScore: req.query.minScore ?? req.query.min_score,
      limit: req.query.limit,
    });
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${uiEm('ui_shield')} DANH SÁCH ANTI-CLONE FLAGS`,
      err: `${uiEm('ui_warn')} LỖI TẢI ANTI-CLONE FLAGS`,
    });
  } catch (err) {
    console.error('[Server] /api/admin/anti-clone/flags error:', err);
    return sendBotGhostCatchError(req, res, 'ANTI_CLONE_LIST_FAILED', err, `${uiEm('ui_warn')} LỖI TẢI ANTI-CLONE FLAGS`);
  }
});

app.post('/api/admin/anti-clone/scan', requireBackendApiKey, async (req, res) => {
  try {
    const b = req.body || {};
    const result = await scanCloneClusters({
      lookbackDays: b.lookbackDays ?? b.lookback_days,
      dryRun: b.dryRun === true || b.dry_run === true || b.persist === false,
      forceReopen: b.forceReopen === true || b.force_reopen === true,
    });
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${uiEm('ui_shield')} QUÉT ANTI-CLONE HOÀN TẤT`,
      err: `${uiEm('ui_warn')} LỖI QUÉT ANTI-CLONE`,
      okColor: '#10b981',
    });
  } catch (err) {
    console.error('[Server] /api/admin/anti-clone/scan error:', err);
    return sendBotGhostCatchError(req, res, 'ANTI_CLONE_SCAN_FAILED', err, `${uiEm('ui_warn')} LỖI QUÉT ANTI-CLONE`);
  }
});

app.post('/api/admin/anti-clone/resolve', requireBackendApiKey, async (req, res) => {
  try {
    const b = req.body || {};
    const clusterKey = getCleanParam(b.clusterKey, b.cluster_key) || '';
    const result = await resolveAntiCloneFlag(clusterKey, {
      action: getCleanParam(b.action) || 'unfreeze',
      resolvedBy: getCleanParam(b.resolvedBy, b.resolved_by) || 'admin',
      note: getCleanParam(b.note) || '',
    });
    return sendBotGhostCompatibleJson(req, res, result, {
      ok: `${uiEm('ui_shield')} ĐÃ XỬ LÝ CỜ ANTI-CLONE`,
      err: `${uiEm('ui_warn')} KHÔNG THỂ XỬ LÝ CỜ ANTI-CLONE`,
      okColor: '#10b981',
    });
  } catch (err) {
    console.error('[Server] /api/admin/anti-clone/resolve error:', err);
    return sendBotGhostCatchError(req, res, 'ANTI_CLONE_RESOLVE_FAILED', err, `${uiEm('ui_warn')} LỖI XỬ LÝ ANTI-CLONE`);
  }
});

// =========================================================================
// VER 2.2 WAVE 4 ROUTES: /quanli Active Shifts & /cauca (Tiên Hồ Thùy Điếu)
// =========================================================================
let _quanliWave4Mod = null;
async function loadQuanliWave4Service() {
  if (_quanliWave4Mod) return _quanliWave4Mod;
  _quanliWave4Mod = await import('./services/quanliService.js');
  return _quanliWave4Mod;
}

let _fishingServiceMod = null;
async function loadFishingService() {
  if (_fishingServiceMod) return _fishingServiceMod;
  _fishingServiceMod = await import('./services/fishingService.js');
  return _fishingServiceMod;
}

let _fishPondServiceMod = null;
async function loadFishPondService() {
  if (_fishPondServiceMod) return _fishPondServiceMod;
  _fishPondServiceMod = await import('./services/fishPondService.js');
  return _fishPondServiceMod;
}

function getWave4UserOptsFromQuery(query = {}) {
  return {
    username: getCleanParam(query.username),
    fallbackUsername: getCleanParam(query.fallbackUsername, query.fallback_name),
    avatarUrl: getCleanParam(query.avatarUrl, query.avatar),
  };
}

function getWave4UserOptsFromBody(body = {}) {
  return {
    username: getCleanParam(body.username),
    fallbackUsername: getCleanParam(body.fallbackUsername, body.fallback_name),
    avatarUrl: getCleanParam(body.avatarUrl, body.avatar),
  };
}

function respondWave4Json(res, result, fallbackTitle = 'Tiên Hồ Thùy Điếu') {
  const payload = result && typeof result === 'object' ? result : { success: false, message: 'Lỗi không xác định' };
  const statusNum = Number(payload.status);
  const httpStatus = payload.error === 'INVALID_USER_ID'
    ? 400
    : (statusNum >= 500 ? statusNum : 200);
  const msg = payload.message || payload.description || '';
  const desc = payload.description || payload.message || '';
  const rawImageUrl = typeof payload.image_url === 'string' ? payload.image_url.trim() : '';
  const rawBannerUrl = typeof payload.banner_image_url === 'string' ? payload.banner_image_url.trim() : '';
  const rawThumb = typeof payload.thumbnail_url === 'string' ? payload.thumbnail_url.trim() : '';
  const isErrorPayload = payload.success === false || Boolean(payload.error);
  const effectiveImg = rawImageUrl || rawBannerUrl;
  const fallbackImgUrl = /^https?:\/\//i.test(rawThumb) ? rawThumb : SAFE_FALLBACK_THUMB;
  const imageUrl = effectiveImg
    ? appendRenderRevisionToUrl(effectiveImg)
    : (isErrorPayload ? fallbackImgUrl : '');
  const bannerUrl = rawBannerUrl
    ? appendRenderRevisionToUrl(rawBannerUrl)
    : (imageUrl || (isErrorPayload ? fallbackImgUrl : ''));
  const thumbnailUrl = /^https?:\/\//i.test(rawThumb) ? rawThumb : (imageUrl || SAFE_FALLBACK_THUMB);
  const safeTitle = payload.title || fallbackTitle;
  const topText = payload.top_text || `## ${safeTitle}`;
  const bodyText = payload.body_text || payload.description || msg || safeTitle;
  const rev = getRuntimeConfigRevision('canvas_render');
  const enriched = attachRenderRevisionToPayload({
    ...payload,
    title: safeTitle,
    description: desc,
    message: msg || desc,
    top_text: topText,
    body_text: bodyText,
    thumbnail_url: thumbnailUrl,
    banner_image_url: bannerUrl,
    image_url: imageUrl,
    has_image: imageUrl ? 'true' : 'false',
  }, rev);
  return res.status(httpStatus).json(enriched);
}

function respondWave4Error(res, err, errorCode, fallbackTitle) {
  const status = err?.code === 'ERR_MODULE_NOT_FOUND'
    ? 503
    : (Number(err?.status) >= 500 ? Number(err.status) : 500);
  return respondWave4Json(res, {
    success: false,
    status,
    error: errorCode,
    message: err?.message || 'Lỗi máy chủ nội bộ.',
  }, fallbackTitle);
}

app.post('/api/quanli/shift/start', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const mod = await loadQuanliWave4Service();
    if (typeof mod.startQuanliActiveShift !== 'function') {
      return respondWave4Json(res, {
        success: false,
        status: 503,
        error: 'QUANLI_SHIFT_UNAVAILABLE',
        message: 'Tính năng Ca Trực Chủ Động đang khởi tạo.',
      }, 'Ca Trực Vàng Chủ Quán');
    }
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id) || '';
    const shiftType = getCleanParam(b.shiftType, b.shift_type)
      ?? getCleanParam(b.mode, b.action)
      ?? getCleanParam(b.type, b.loai_ca)
      ?? 'chef';
    const fishId = getCleanParam(b.fishId, b.fish_id) ?? getCleanParam(b.ca_id);
    const useFreshFish = b.useFreshFish === true
      || b.use_fresh_fish === true
      || String(getCleanParam(b.useFreshFish, b.use_fresh_fish) || '').toLowerCase() === 'true'
      || Boolean(fishId);
    const shiftOpts = {
      fishId,
      fish_id: fishId,
      useFreshFish,
      use_fresh_fish: useFreshFish,
      shopId: getCleanParam(b.shopId, b.shop_id),
      slotIndex: b.slotIndex ?? b.slot_index,
      ...getWave4UserOptsFromBody(b),
    };
    const result = await mod.startQuanliActiveShift(uid, shiftType, shiftOpts);
    return respondWave4Json(res, result, 'Ca Trực Vàng Chủ Quán');
  } catch (err) {
    console.error('[Server] /api/quanli/shift/start error:', err);
    return respondWave4Error(res, err, 'QUANLI_SHIFT_START_FAILED', 'Lỗi Ca Trực /quanli');
  }
});

app.post('/api/quanli/shift/resolve', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const mod = await loadQuanliWave4Service();
    if (typeof mod.resolveQuanliActiveShift !== 'function') {
      return respondWave4Json(res, {
        success: false,
        status: 503,
        error: 'QUANLI_SHIFT_UNAVAILABLE',
        message: 'Tính năng Ca Trực Chủ Động đang khởi tạo.',
      }, 'Ca Trực Vàng Chủ Quán');
    }
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id) || '';
    const rawChoiceVal = b.choiceIndex
      ?? b.choice_index
      ?? getCleanParam(b.choice, b.lua_chon)
      ?? getCleanParam(b.optionId, b.option_id)
      ?? 0;
    let choiceIdxArg = rawChoiceVal;
    if (typeof rawChoiceVal === 'string') {
      const mOpt = rawChoiceVal.trim().match(/^(?:option|choice|phuong_an)_?([1-3])$/i);
      if (mOpt) {
        choiceIdxArg = Number(mOpt[1]) - 1;
      } else if (/^-?\d+$/.test(rawChoiceVal.trim())) {
        choiceIdxArg = Number(rawChoiceVal.trim());
      }
    }
    const shiftNonce = getCleanParam(b.shiftNonce, b.shift_nonce) ?? getCleanParam(b.nonce);
    const shiftType = getCleanParam(b.shiftType, b.shift_type) ?? getCleanParam(b.mode, b.type);
    const fishId = getCleanParam(b.fishId, b.fish_id) ?? getCleanParam(b.ca_id);
    const useFreshFish = b.useFreshFish === true
      || b.use_fresh_fish === true
      || String(getCleanParam(b.useFreshFish, b.use_fresh_fish) || '').toLowerCase() === 'true'
      || Boolean(fishId);
    const resolveOpts = {
      nonce: shiftNonce,
      shiftNonce,
      shift_nonce: shiftNonce,
      shiftType,
      shift_type: shiftType,
      fishId,
      fish_id: fishId,
      useFreshFish,
      use_fresh_fish: useFreshFish,
      ...getWave4UserOptsFromBody(b),
    };
    const result = await mod.resolveQuanliActiveShift(uid, choiceIdxArg, resolveOpts);
    return respondWave4Json(res, result, 'Ca Trực Vàng Chủ Quán');
  } catch (err) {
    console.error('[Server] /api/quanli/shift/resolve error:', err);
    return respondWave4Error(res, err, 'QUANLI_SHIFT_RESOLVE_FAILED', 'Lỗi Ca Trực /quanli');
  }
});

app.get('/api/fishing/hub/:userId', requireUpdateAck, async (req, res) => {
  try {
    const { getFishingHub } = await loadFishingService();
    const userId = getCleanParam(req.params.userId) || req.params.userId;
    const result = await getFishingHub(userId, getWave4UserOptsFromQuery(req.query));
    return respondWave4Json(res, result, 'Tiên Hồ Thùy Điếu');
  } catch (err) {
    console.error('[Server] /api/fishing/hub error:', err);
    return respondWave4Error(res, err, 'FISHING_HUB_FAILED', 'Lỗi Tiên Hồ Thùy Điếu');
  }
});

app.get('/api/fishing/records', requireUpdateAck, async (req, res) => {
  try {
    const { getFishingRecords } = await loadFishingService();
    const result = await getFishingRecords({
      limit: getCleanParam(req.query.limit),
      fishId: getCleanParam(req.query.fishId, req.query.fish_id),
      ...getWave4UserOptsFromQuery(req.query),
    });
    return respondWave4Json(res, result, 'Kỷ Lục Ngư Phổ Toàn Server');
  } catch (err) {
    console.error('[Server] /api/fishing/records error:', err);
    return respondWave4Error(res, err, 'FISHING_RECORDS_FAILED', 'Lỗi Kỷ Lục Câu Cá');
  }
});

app.post('/api/fishing/gear', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const { selectFishingGear } = await loadFishingService();
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id) || '';
    const groundId = getCleanParam(b.groundId, b.ground_id) ?? getCleanParam(b.ngu_truong, b.pond_id);
    const baitId = getCleanParam(b.baitId, b.bait_id) ?? getCleanParam(b.moi_cau, b.bait);
    const result = await selectFishingGear(uid, { groundId, baitId }, getWave4UserOptsFromBody(b));
    return respondWave4Json(res, result, 'Trang Bị Câu Cá');
  } catch (err) {
    console.error('[Server] /api/fishing/gear error:', err);
    return respondWave4Error(res, err, 'FISHING_GEAR_FAILED', 'Lỗi Chọn Ngư Trường & Mồi');
  }
});

app.post('/api/fishing/cast', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const { castFishingLine } = await loadFishingService();
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id) || '';
    const result = await castFishingLine(uid, {
      groundId: getCleanParam(b.groundId, b.ground_id),
      baitId: getCleanParam(b.baitId, b.bait_id),
      ...getWave4UserOptsFromBody(b),
    });
    return respondWave4Json(res, result, 'Quăng Cần Thùy Điếu');
  } catch (err) {
    console.error('[Server] /api/fishing/cast error:', err);
    return respondWave4Error(res, err, 'FISHING_CAST_FAILED', 'Lỗi Quăng Cần');
  }
});

app.post('/api/fishing/reel', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const { reelFishingLine } = await loadFishingService();
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id) || '';
    const action = getCleanParam(b.action, b.hanh_dong) ?? getCleanParam(b.tension, b.the_keo);
    const castNonce = getCleanParam(b.castNonce, b.cast_nonce) ?? getCleanParam(b.nonce);
    const result = await reelFishingLine(uid, { action, castNonce }, getWave4UserOptsFromBody(b));
    return respondWave4Json(res, result, 'Thu Cần Bắt Cá');
  } catch (err) {
    console.error('[Server] /api/fishing/reel error:', err);
    return respondWave4Error(res, err, 'FISHING_REEL_FAILED', 'Lỗi Thu Cần');
  }
});

app.post('/api/fishing/boss-fight', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const { fightSeaBoss } = await loadFishingService();
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id) || '';
    const result = await fightSeaBoss(uid, getWave4UserOptsFromBody(b));
    return respondWave4Json(res, result, 'Quyết Đấu Thủy Quái Hải Vương');
  } catch (err) {
    console.error('[Server] /api/fishing/boss-fight error:', err);
    return respondWave4Error(res, err, 'FISHING_BOSS_FIGHT_FAILED', 'Lỗi Quyết Đấu Hải Vương');
  }
});

app.post('/api/fishing/traps', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const { manageFishTraps } = await loadFishingService();
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id) || '';
    const mode = getCleanParam(b.mode, b.action) ?? getCleanParam(b.hanh_dong, b.che_do);
    const result = await manageFishTraps(uid, { mode }, getWave4UserOptsFromBody(b));
    return respondWave4Json(res, result, 'Ngư Lung Bát Quái');
  } catch (err) {
    console.error('[Server] /api/fishing/traps error:', err);
    return respondWave4Error(res, err, 'FISHING_TRAPS_FAILED', 'Lỗi Ngư Lung');
  }
});

app.post('/api/fishing/sell', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const { sellFishMarket } = await loadFishingService();
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id) || '';
    const fishId = getCleanParam(b.fishId, b.fish_id) ?? getCleanParam(b.ca_id, b.targetId);
    const sellAllRaw = getCleanParam(b.sellAll, b.sell_all) ?? getCleanParam(b.ban_het, b.mode);
    const sellAll = b.sellAll === true
      || b.sell_all === true
      || ['true', '1', 'all', 'sell_all'].includes(String(sellAllRaw || '').toLowerCase())
      || String(fishId || '').toLowerCase() === 'all';
    const qty = stripAutorollPlaceholder(b.qty) ?? stripAutorollPlaceholder(b.quantity) ?? stripAutorollPlaceholder(b.so_luong) ?? undefined;
    const result = await sellFishMarket(uid, { fishId: sellAll ? null : fishId, sellAll, qty }, getWave4UserOptsFromBody(b));
    return respondWave4Json(res, result, 'Chợ Linh Ngư');
  } catch (err) {
    console.error('[Server] /api/fishing/sell error:', err);
    return respondWave4Error(res, err, 'FISHING_SELL_FAILED', 'Lỗi Chợ Cá');
  }
});

app.post('/api/fishing/shop', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const { fishingShopAction } = await loadFishingService();
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id) || '';
    const action = getCleanParam(b.action, b.hanh_dong) ?? getCleanParam(b.mode);
    const targetId = getCleanParam(b.targetId, b.target_id)
      ?? getCleanParam(b.itemId, b.item_id)
      ?? getCleanParam(b.rodId, b.baitId);
    const qty = stripAutorollPlaceholder(b.qty) ?? stripAutorollPlaceholder(b.quantity) ?? stripAutorollPlaceholder(b.so_luong) ?? 1;
    const paymentMethod = getCleanParam(b.paymentMethod, b.payment_method);
    const result = await fishingShopAction(uid, { action, targetId, qty, paymentMethod }, getWave4UserOptsFromBody(b));
    return respondWave4Json(res, result, 'Ngư Cụ Các');
  } catch (err) {
    console.error('[Server] /api/fishing/shop error:', err);
    return respondWave4Error(res, err, 'FISHING_SHOP_FAILED', 'Lỗi Ngư Cụ Các');
  }
});

app.post('/api/fishing/cook', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const { cookTienTruDish } = await loadFishingService();
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id) || '';
    const dishId = getCleanParam(b.dishId, b.dish_id)
      ?? getCleanParam(b.targetId, b.item_id)
      ?? getCleanParam(b.mon_an);
    const result = await cookTienTruDish(uid, { dishId }, getWave4UserOptsFromBody(b));
    return respondWave4Json(res, result, 'Tiên Trù Linh Thiện');
  } catch (err) {
    console.error('[Server] /api/fishing/cook error:', err);
    return respondWave4Error(res, err, 'FISHING_COOK_FAILED', 'Lỗi Tiên Trù');
  }
});

app.post('/api/fishing/gift-pet', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const { giftFishToPet } = await loadFishingService();
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id) || '';
    const fishId = getCleanParam(b.fishId, b.fish_id) ?? getCleanParam(b.targetId, b.ca_id);
    const result = await giftFishToPet(uid, { fishId }, getWave4UserOptsFromBody(b));
    return respondWave4Json(res, result, 'Đút Cá Cho Linh Thú');
  } catch (err) {
    console.error('[Server] /api/fishing/gift-pet error:', err);
    return respondWave4Error(res, err, 'FISHING_GIFT_PET_FAILED', 'Lỗi Đút Cá Linh Thú');
  }
});

app.post('/api/fishing/aquarium', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const { manageAquarium } = await loadFishingService();
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id) || '';
    const action = getCleanParam(b.action, b.hanh_dong) ?? getCleanParam(b.mode);
    const fishId = getCleanParam(b.fishId, b.fish_id) ?? getCleanParam(b.targetId, b.ca_id);
    const slotIndex = stripAutorollPlaceholder(b.slotIndex) ?? stripAutorollPlaceholder(b.slot_index) ?? stripAutorollPlaceholder(b.slot) ?? stripAutorollPlaceholder(b.o_so) ?? undefined;
    const result = await manageAquarium(uid, { action, fishId, slotIndex }, getWave4UserOptsFromBody(b));
    return respondWave4Json(res, result, 'Bể Thủy Cung Tiên Phủ');
  } catch (err) {
    console.error('[Server] /api/fishing/aquarium error:', err);
    return respondWave4Error(res, err, 'FISHING_AQUARIUM_FAILED', 'Lỗi Bể Thủy Cung');
  }
});

// =========================================================================
// VER 2.3 TRACK 6 ROUTES: Linh Ngư Trì (8-Slot Fish Pond) & /exchange fish
// =========================================================================
app.get('/api/fishing/pond/hub/:userId', requireUpdateAck, async (req, res) => {
  try {
    const { getFishPondHub } = await loadFishPondService();
    const userId = getCleanParam(req.params.userId) || req.params.userId;
    const result = await getFishPondHub(userId, getWave4UserOptsFromQuery(req.query));
    return respondWave4Json(res, result, 'Linh Ngư Trì (Hồ Nuôi 8 Ô)');
  } catch (err) {
    console.error('[Server] /api/fishing/pond/hub error:', err);
    return respondWave4Error(res, err, 'FISH_POND_HUB_FAILED', 'Lỗi Linh Ngư Trì');
  }
});

app.post('/api/fishing/pond/unlock', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const { unlockFishPondSlot } = await loadFishPondService();
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id) || '';
    const result = await unlockFishPondSlot(uid, getWave4UserOptsFromBody(b));
    return respondWave4Json(res, result, 'Mở Ô Linh Ngư Trì');
  } catch (err) {
    console.error('[Server] /api/fishing/pond/unlock error:', err);
    return respondWave4Error(res, err, 'FISH_POND_UNLOCK_FAILED', 'Lỗi Mở Ô Linh Ngư Trì');
  }
});

app.post('/api/fishing/pond/stock', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const { stockFishPondSlot } = await loadFishPondService();
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id) || '';
    const fishId = getCleanParam(b.fishId, b.fish_id) ?? getCleanParam(b.ca_id, b.targetId);
    const slotIndex = stripAutorollPlaceholder(b.slotIndex) ?? stripAutorollPlaceholder(b.slot_index) ?? stripAutorollPlaceholder(b.slot) ?? stripAutorollPlaceholder(b.o_so) ?? null;
    const result = await stockFishPondSlot(uid, { fishId, slotIndex }, getWave4UserOptsFromBody(b));
    return respondWave4Json(res, result, 'Thả Cá Vào Linh Ngư Trì');
  } catch (err) {
    console.error('[Server] /api/fishing/pond/stock error:', err);
    return respondWave4Error(res, err, 'FISH_POND_STOCK_FAILED', 'Lỗi Thả Cá Hồ Nuôi');
  }
});

app.post('/api/fishing/pond/feed', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const { feedFishPondSlots } = await loadFishPondService();
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id) || '';
    const feedId = getCleanParam(b.feedId, b.feed_id) ?? getCleanParam(b.thuc_an, b.targetId) ?? getCleanParam(b.itemId, b.item_id);
    const slotIndex = getCleanParam(b.slotIndex, b.slot_index) ?? getCleanParam(b.slot, b.o_so) ?? null;
    const bags = stripAutorollPlaceholder(b.bags) ?? stripAutorollPlaceholder(b.so_tui) ?? stripAutorollPlaceholder(b.qty) ?? stripAutorollPlaceholder(b.quantity) ?? 1;
    const result = await feedFishPondSlots(uid, { feedId, slotIndex, bags }, getWave4UserOptsFromBody(b));
    return respondWave4Json(res, result, 'Cho Ăn Linh Ngư Trì');
  } catch (err) {
    console.error('[Server] /api/fishing/pond/feed error:', err);
    return respondWave4Error(res, err, 'FISH_POND_FEED_FAILED', 'Lỗi Cho Ăn Hồ Cá');
  }
});

app.post('/api/fishing/pond/harvest', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const { harvestFishPond } = await loadFishPondService();
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id) || '';
    const slotIndex = getCleanParam(b.slotIndex, b.slot_index) ?? getCleanParam(b.slot, b.o_so) ?? null;
    const result = await harvestFishPond(uid, { slotIndex }, getWave4UserOptsFromBody(b));
    return respondWave4Json(res, result, 'Thu Hoạch Linh Ngư Trì');
  } catch (err) {
    console.error('[Server] /api/fishing/pond/harvest error:', err);
    return respondWave4Error(res, err, 'FISH_POND_HARVEST_FAILED', 'Lỗi Thu Hoạch Hồ Cá');
  }
});

app.post('/api/fishing/pond/clear', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const { clearFishPondSlot } = await loadFishPondService();
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id) || '';
    const slotIndex = stripAutorollPlaceholder(b.slotIndex) ?? stripAutorollPlaceholder(b.slot_index) ?? stripAutorollPlaceholder(b.slot) ?? stripAutorollPlaceholder(b.o_so) ?? null;
    const result = await clearFishPondSlot(uid, { slotIndex }, getWave4UserOptsFromBody(b));
    return respondWave4Json(res, result, 'Xả Ô Linh Ngư Trì');
  } catch (err) {
    console.error('[Server] /api/fishing/pond/clear error:', err);
    return respondWave4Error(res, err, 'FISH_POND_CLEAR_FAILED', 'Lỗi Xả Ô Hồ Cá');
  }
});

app.get('/api/fishing/pond-card/:userId.webp', async (req, res) => {
  try {
    const { getFishPondCardImage } = await loadFishPondService();
    const userId = getCleanParam(req.params.userId) || req.params.userId || '';
    const result = await getFishPondCardImage(userId, {
      sig: getCleanParam(req.query.sig),
      ...getWave4UserOptsFromQuery(req.query),
    });
    if (!result?.ok || !result?.buffer) {
      return res.status(result?.status || 404).json({
        success: false,
        error: result?.error || 'FISH_POND_CARD_NOT_FOUND',
        message: result?.message || 'Không tìm thấy thẻ ảnh Linh Ngư Trì.',
      });
    }
    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('Content-Length', result.buffer.length);
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.end(result.buffer);
  } catch (err) {
    console.error('[Server] /api/fishing/pond-card error:', err);
    return res.status(500).json({
      success: false,
      error: 'FISH_POND_CARD_FAILED',
      message: err?.message || 'Lỗi kết xuất thẻ ảnh Linh Ngư Trì.',
    });
  }
});

app.get('/api/exchange/fish/:userId', requireUpdateAck, async (req, res) => {
  try {
    const { getExchangeFishHub } = await loadFishPondService();
    const userId = getCleanParam(req.params.userId) || req.params.userId;
    const result = await getExchangeFishHub(userId, getWave4UserOptsFromQuery(req.query));
    return respondWave4Json(res, result, 'Thương Hội Thu Mua Cá Hồ (/exchange fish)');
  } catch (err) {
    console.error('[Server] /api/exchange/fish error:', err);
    return respondWave4Error(res, err, 'EXCHANGE_FISH_HUB_FAILED', 'Lỗi Thương Hội Cá Hồ');
  }
});

app.post('/api/exchange/fish/sell', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const { sellExchangeFish } = await loadFishPondService();
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id) || '';
    const fishId = getCleanParam(b.fishId, b.fish_id) ?? getCleanParam(b.ca_id, b.targetId);
    const currency = getCleanParam(b.currency, b.don_vi) ?? getCleanParam(b.loai_tien) ?? 'lt';
    const sellAllRaw = getCleanParam(b.sellAll, b.sell_all) ?? getCleanParam(b.ban_het, b.mode);
    const hasSellAllFlag = b.sellAll !== undefined || b.sell_all !== undefined || sellAllRaw !== undefined;
    const sellAll = hasSellAllFlag
      ? (b.sellAll === true || b.sell_all === true || ['true', '1', 'all', 'sell_all'].includes(String(sellAllRaw || '').toLowerCase()))
      : true;
    const qty = stripAutorollPlaceholder(b.qty) ?? stripAutorollPlaceholder(b.quantity) ?? stripAutorollPlaceholder(b.so_luong) ?? null;
    const result = await sellExchangeFish(uid, {
      fishId: String(fishId || '').toLowerCase() === 'all' ? null : fishId,
      currency,
      sellAll,
      qty,
    }, getWave4UserOptsFromBody(b));
    return respondWave4Json(res, result, 'Quy Đổi Cá Hồ Nuôi (/exchange fish)');
  } catch (err) {
    console.error('[Server] /api/exchange/fish/sell error:', err);
    return respondWave4Error(res, err, 'EXCHANGE_FISH_SELL_FAILED', 'Lỗi Quy Đổi Cá Hồ Nuôi');
  }
});

// =========================================================================
// VER 2.2 WAVE 5 ROUTES: /Tournament (Đấu Trường Roguelike 30 Ải Đội Hình Ảo)
// =========================================================================
let _tournamentServiceMod = null;
async function loadTournamentService() {
  if (_tournamentServiceMod) return _tournamentServiceMod;
  _tournamentServiceMod = await import('./services/tournamentService.js');
  return _tournamentServiceMod;
}

function respondTournamentJson(res, result, fallbackTitle = 'Đấu Trường Luân Hồi (/tournament)') {
  const payload = result && typeof result === 'object' ? result : { success: false, message: 'Lỗi không xác định' };
  const statusNum = Number(payload.status);
  const httpStatus = payload.error === 'INVALID_USER_ID'
    ? 400
    : (statusNum >= 500 ? statusNum : 200);
  const msg = payload.message || payload.description || '';
  const desc = payload.description || payload.message || '';
  const rawImageUrl = typeof payload.image_url === 'string' ? payload.image_url.trim() : '';
  const rawBattleUrl = typeof payload.battle_image_url === 'string' ? payload.battle_image_url.trim() : '';
  const rawBannerUrl = typeof payload.banner_image_url === 'string' ? payload.banner_image_url.trim() : '';
  const effectiveImg = rawImageUrl || rawBattleUrl || rawBannerUrl;
  const imageUrl = effectiveImg ? appendRenderRevisionToUrl(effectiveImg) : '';
  const bannerUrl = rawBannerUrl ? appendRenderRevisionToUrl(rawBannerUrl) : imageUrl;
  const battleImageUrl = rawBattleUrl ? appendRenderRevisionToUrl(rawBattleUrl) : imageUrl;
  const rawThumb = typeof payload.thumbnail_url === 'string' ? payload.thumbnail_url.trim() : '';
  const thumbnailUrl = /^https?:\/\//i.test(rawThumb) ? rawThumb : (imageUrl || SAFE_FALLBACK_THUMB);
  const safeTitle = payload.title || fallbackTitle;
  const topText = payload.top_text || `## ${safeTitle}`;
  const bodyText = payload.body_text || payload.description || msg || safeTitle;
  return res.status(httpStatus).json({
    ...payload,
    title: safeTitle,
    description: desc,
    message: msg || desc,
    top_text: topText,
    body_text: bodyText,
    thumbnail_url: thumbnailUrl,
    banner_image_url: bannerUrl,
    battle_image_url: battleImageUrl,
    image_url: imageUrl,
    has_image: imageUrl ? 'true' : 'false',
    web_log_url: typeof payload.web_log_url === 'string' ? payload.web_log_url : '',
  });
}

function respondTournamentError(res, err, errorCode, fallbackTitle) {
  const status = err?.code === 'ERR_MODULE_NOT_FOUND'
    ? 503
    : (Number(err?.status) >= 500 ? Number(err.status) : 500);
  return respondTournamentJson(res, {
    success: false,
    status,
    error: errorCode,
    message: err?.message || 'Lỗi máy chủ nội bộ.',
  }, fallbackTitle);
}

app.get('/api/tournament/deck-card/:runId/:userId/:stage/:rev.webp', async (req, res) => {
  try {
    const { getTournamentDeckCardImage } = await loadTournamentService();
    const result = await getTournamentDeckCardImage({
      runId: req.params.runId,
      userId: req.params.userId,
      stage: req.params.stage,
      rev: req.params.rev,
    });
    if (!result?.ok || !result?.buffer) {
      return res.status(result?.status || 404).json({
        success: false,
        error: result?.error || 'DECK_CARD_NOT_FOUND',
        message: result?.message || 'Không tìm thấy ảnh bộ thẻ Đấu Trường.',
      });
    }
    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('Content-Length', result.buffer.length);
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.end(result.buffer);
  } catch (err) {
    console.error('[Server] /api/tournament/deck-card error:', err);
    return res.status(500).json({
      success: false,
      error: 'TOURNAMENT_DECK_CARD_FAILED',
      message: err?.message || 'Lỗi kết xuất ảnh bộ thẻ Đấu Trường.',
    });
  }
});

app.get('/api/tournament/hub/:userId', requireUpdateAck, async (req, res) => {
  try {
    const { getOrResumeTournamentHub } = await loadTournamentService();
    const userId = getCleanParam(req.params.userId) || req.params.userId || '';
    const userOpts = getWave4UserOptsFromQuery(req.query);
    const result = await getOrResumeTournamentHub(userId, {
      runId: getCleanParam(req.query.runId, req.query.run_id),
      ...userOpts,
    });
    return respondTournamentJson(res, result, 'Đấu Trường Luân Hồi');
  } catch (err) {
    console.error('[Server] /api/tournament/hub error:', err);
    return respondTournamentError(res, err, 'TOURNAMENT_HUB_FAILED', 'Lỗi Đấu Trường Luân Hồi');
  }
});

app.post('/api/tournament/start', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const { startTournamentRun } = await loadTournamentService();
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id) || '';
    const userOpts = getWave4UserOptsFromBody(b);
    const mode = getCleanParam(b.mode, b.che_do) ?? getCleanParam(b.type);
    const partyId = getCleanParam(b.partyId, b.party_id);
    const memberIds = Array.isArray(b.memberIds)
      ? b.memberIds
      : (Array.isArray(b.member_ids) ? b.member_ids : undefined);
    const startOpts = {
      mode,
      partyId,
      party_id: partyId,
      partyMode: b.partyMode ?? b.party_mode,
      useParty: b.useParty ?? b.use_party,
      memberIds,
      member_ids: memberIds,
      forceRestart: b.forceRestart === true || b.force_restart === true,
      ...userOpts,
    };
    const result = await startTournamentRun(uid, startOpts, userOpts);
    return respondTournamentJson(res, result, 'Khởi Tạo Đấu Trường Luân Hồi');
  } catch (err) {
    console.error('[Server] /api/tournament/start error:', err);
    return respondTournamentError(res, err, 'TOURNAMENT_START_FAILED', 'Lỗi Bắt Đầu Đấu Trường');
  }
});

app.post('/api/tournament/deck', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const { openTournamentPersonalDeck } = await loadTournamentService();
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id) || '';
    const userOpts = getWave4UserOptsFromBody(b);
    const runId = getCleanParam(b.runId, b.run_id);
    const tab = getCleanParam(b.tab, b.view);
    const deckOpts = {
      runId,
      run_id: runId,
      tab,
      ...userOpts,
    };
    const result = await openTournamentPersonalDeck(uid, deckOpts, userOpts);
    return respondTournamentJson(res, result, 'Bộ Thẻ Cá Nhân (/tournament)');
  } catch (err) {
    console.error('[Server] /api/tournament/deck error:', err);
    return respondTournamentError(res, err, 'TOURNAMENT_DECK_FAILED', 'Lỗi Mở Bộ Thẻ');
  }
});

app.post('/api/tournament/pick', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const { pickTournamentCard } = await loadTournamentService();
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id) || '';
    const userOpts = getWave4UserOptsFromBody(b);
    const rawIdx = b.cardIndex ?? b.card_index ?? b.choiceIndex ?? b.choice_index ?? b.pickIndex ?? b.pick_index ?? b.index ?? b.idx;
    let cardIndex = rawIdx;
    if (typeof rawIdx === 'string' && /^-?\d+$/.test(rawIdx.trim())) {
      cardIndex = Number(rawIdx.trim());
    }
    const rawSlotNum = b.slot ?? b.slot_num;
    const slotNum = typeof rawSlotNum === 'string' && /^-?\d+$/.test(rawSlotNum.trim())
      ? Number(rawSlotNum.trim())
      : rawSlotNum;
    const cardId = getCleanParam(b.cardId, b.card_id)
      ?? getCleanParam(b.optionId, b.option_id)
      ?? getCleanParam(b.targetId, b.target_id);
    const choice = getCleanParam(b.choice, b.lua_chon) ?? cardId;
    const replaceSlot = getCleanParam(b.replaceSlot, b.replace_slot)
      ?? getCleanParam(b.equipSlot, b.equip_slot)
      ?? getCleanParam(b.slotType, b.slot_type);
    const petSlot = b.petSlot ?? b.pet_slot ?? b.targetPetIndex ?? b.target_pet_index;
    const runId = getCleanParam(b.runId, b.run_id);
    const deckNonce = getCleanParam(b.deckNonce, b.deck_nonce) ?? getCleanParam(b.nonce);
    const pickPayload = {
      cardIndex,
      card_index: cardIndex,
      choiceIndex: cardIndex,
      choice_index: cardIndex,
      pickIndex: cardIndex,
      pick_index: cardIndex,
      slot: slotNum,
      cardId,
      card_id: cardId,
      optionId: cardId,
      option_id: cardId,
      choice,
      replaceSlot,
      replace_slot: replaceSlot,
      slotType: replaceSlot,
      petSlot,
      pet_slot: petSlot,
      runId,
      run_id: runId,
      deckNonce,
      deck_nonce: deckNonce,
      nonce: deckNonce,
      ...userOpts,
    };
    const result = await pickTournamentCard(uid, pickPayload, userOpts);
    return respondTournamentJson(res, result, 'Chọn Thẻ Đấu Trường');
  } catch (err) {
    console.error('[Server] /api/tournament/pick error:', err);
    return respondTournamentError(res, err, 'TOURNAMENT_PICK_FAILED', 'Lỗi Chọn Thẻ');
  }
});

app.post('/api/tournament/reroll', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const { rerollTournamentDeck } = await loadTournamentService();
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id) || '';
    const userOpts = getWave4UserOptsFromBody(b);
    const runId = getCleanParam(b.runId, b.run_id);
    const deckNonce = getCleanParam(b.deckNonce, b.deck_nonce) ?? getCleanParam(b.nonce);
    const rerollOpts = {
      runId,
      run_id: runId,
      deckNonce,
      deck_nonce: deckNonce,
      nonce: deckNonce,
      ...userOpts,
    };
    const result = await rerollTournamentDeck(uid, rerollOpts, userOpts);
    return respondTournamentJson(res, result, 'Đổi Thẻ Đấu Trường');
  } catch (err) {
    console.error('[Server] /api/tournament/reroll error:', err);
    return respondTournamentError(res, err, 'TOURNAMENT_REROLL_FAILED', 'Lỗi Đổi Thẻ');
  }
});

app.post('/api/tournament/advance', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const { advanceTournamentStage } = await loadTournamentService();
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id) || '';
    const userOpts = getWave4UserOptsFromBody(b);
    const runId = getCleanParam(b.runId, b.run_id);
    const advanceOpts = {
      runId,
      run_id: runId,
      autoPickExpired: b.autoPickExpired === true || b.auto_pick_expired === true,
      ...userOpts,
    };
    const result = await advanceTournamentStage(uid, advanceOpts, userOpts);
    return respondTournamentJson(res, result, 'Khiêu Chiến Ải Đấu Trường');
  } catch (err) {
    console.error('[Server] /api/tournament/advance error:', err);
    return respondTournamentError(res, err, 'TOURNAMENT_ADVANCE_FAILED', 'Lỗi Khiêu Chiến Ải');
  }
});

app.post('/api/tournament/cashout', requireBackendApiKey, requireUpdateAck, async (req, res) => {
  try {
    const { cashoutTournamentRun } = await loadTournamentService();
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id) || '';
    const userOpts = getWave4UserOptsFromBody(b);
    const runId = getCleanParam(b.runId, b.run_id);
    const cashoutOpts = {
      runId,
      run_id: runId,
      confirm: b.confirm !== false,
      ...userOpts,
    };
    const result = await cashoutTournamentRun(uid, cashoutOpts, userOpts);
    return respondTournamentJson(res, result, 'Tổng Kết Đấu Trường Luân Hồi');
  } catch (err) {
    console.error('[Server] /api/tournament/cashout error:', err);
    return respondTournamentError(res, err, 'TOURNAMENT_CASHOUT_FAILED', 'Lỗi Chốt Thưởng Đấu Trường');
  }
});

// ============================================================================
// TRỤ CỘT AI MENTION (NHIỄM NHIỄM — VER 2.3 TRACK 5)
// ============================================================================

app.post('/api/ai/mention', requireBackendApiKey, async (req, res) => {
  try {
    const b = req.body || {};
    const rawMsg = getCleanParam(b.raw_message, b.message) || getCleanParam(b.content, '') || '';
    const result = await handleAiMention({
      userId: getCleanParam(b.userId, b.user_id) || '',
      username: getCleanParam(b.username, b.authorName) || getCleanParam(b.author_name),
      channelId: getCleanParam(b.channelId, b.channel_id) || '',
      messageId: getCleanParam(b.messageId, b.message_id),
      raw_message: rawMsg,
      message: rawMsg,
      replyToMessageId: getCleanParam(b.replyToMessageId, b.reply_to_message_id),
      replyToUserId: getCleanParam(b.replyToUserId, b.reply_to_user_id),
      replyContent: getCleanParam(b.replyContent, b.reply_content) || '',
      replyAuthor: getCleanParam(b.replyAuthor, b.reply_author) || '',
    });
    const status = result?.status && Number.isInteger(result.status) ? result.status : 200;
    const replyText = String(result?.reply_content ?? result?.reply ?? '');
    return res.status(status).json({
      ok: Boolean(result?.ok ?? result?.success),
      success: Boolean(result?.success),
      ignore: Boolean(result?.ignore),
      should_reply: result?.should_reply !== undefined ? Boolean(result.should_reply) : !result?.ignore,
      reply_content: replyText,
      reply: String(result?.reply ?? replyText),
      thinking_level: result?.thinking_level || 'medium',
      model: result?.model || result?.model_used || 'none',
      model_used: result?.model_used || result?.model || 'none',
      ...(result?.provider_used ? { provider_used: result.provider_used } : {}),
      ...(result?.context_tokens_est != null ? { context_tokens_est: result.context_tokens_est } : {}),
      used_search: Boolean(result?.used_search),
      fallback_used: Boolean(result?.fallback_used),
      reset_performed: Boolean(result?.reset_performed),
      ...(result?.reason ? { reason: result.reason } : {}),
      ...(result?.rate_limited ? { rate_limited: true } : {}),
      ...(result?.error ? { error: result.error } : {}),
    });
  } catch (err) {
    console.error('[Server] /api/ai/mention error:', err);
    const errReply = 'Hệ thống tư duy vừa gián đoạn một nhịp, thử gọi lại sau. <:fox_SilvervaleCool:1571059509642919966>';
    return res.status(200).json({
      ok: false,
      success: false,
      ignore: false,
      should_reply: true,
      reply_content: errReply,
      reply: errReply,
      thinking_level: 'none',
      model: 'error_fallback',
      model_used: 'error_fallback',
      used_search: false,
      fallback_used: true,
      reset_performed: false,
      error: 'AI_MENTION_FAILED',
    });
  }
});

app.post('/api/ai/reset-memory', requireBackendApiKey, async (req, res) => {
  try {
    const b = req.body || {};
    const uid = getCleanParam(b.userId, b.user_id) || '';
    const result = await resetAiMemory(uid);
    const status = result?.status && Number.isInteger(result.status) ? result.status : 200;
    const replyText = String(result?.reply_content ?? result?.reply ?? '');
    return res.status(status).json({
      ok: Boolean(result?.ok ?? result?.success),
      success: Boolean(result?.success),
      reply_content: replyText,
      reply: String(result?.reply ?? replyText),
      thinking_level: result?.thinking_level || 'none',
      model_used: result?.model_used || 'memory_reset',
      used_search: false,
      reset_performed: Boolean(result?.reset_performed),
      ...(result?.error ? { error: result.error } : {}),
    });
  } catch (err) {
    console.error('[Server] /api/ai/reset-memory error:', err);
    const errReply = 'Chưa thể xóa ký ức lúc này, thử lại sau một nhịp. <:fox_SilvervaleCool:1571059509642919966>';
    return res.status(200).json({
      ok: false,
      success: false,
      reply_content: errReply,
      reply: errReply,
      thinking_level: 'none',
      model_used: 'memory_reset_error',
      used_search: false,
      reset_performed: false,
      error: 'AI_RESET_MEMORY_FAILED',
    });
  }
});

async function ensureLocalV26SchemaAndBackfill() {
  if (process.env.RENDER || process.env.VERCEL || process.env.NODE_ENV === 'test') return;
  const nodeRole = String(process.env.NODE_ROLE || '').trim().toLowerCase();
  if (nodeRole !== 'legacy' && nodeRole !== 'tuf') return;
  const rawDbUrl = String(process.env.DATABASE_URL || '').trim();
  const explicitNodePgUrl =
    nodeRole === 'legacy'
      ? String(process.env.LOCAL_LEGACY_PG_URL || '').trim()
      : String(process.env.LOCAL_TUF_PG_URL || '').trim();
  const localPgUrl =
    explicitNodePgUrl ||
    String(process.env.LOCAL_PG_URL || '').trim() ||
    (rawDbUrl && !/supabase\.(co|com)/i.test(rawDbUrl) ? rawDbUrl : '') ||
    'postgresql://postgres@127.0.0.1:5432/sumi';

  let pgClient = null;
  try {
    const { default: pg } = await import('pg');
    pgClient = new pg.Client({ connectionString: localPgUrl });
    await pgClient.connect();
    const checkRes = await pgClient.query(`SELECT to_regclass('public.user_dong_phu_profiles') AS reg;`);
    if (checkRes.rows?.[0]?.reg) {
      return;
    }

    console.log(`[BootV26Migrate] Missing public.user_dong_phu_profiles on node=${nodeRole} — running Ver 2.6 DDL & trigger migration...`);
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const execFileAsync = promisify(execFile);
    const runScript = async (scriptName) => {
      await execFileAsync(
        process.execPath,
        [path.join(PROJECT_ROOT, 'scripts', scriptName), '--target', nodeRole, '--apply'],
        { cwd: PROJECT_ROOT, timeout: 90_000, windowsHide: true },
      );
    };
    await runScript('migrate_v2_6_dongphu_thutrieu.mjs');
    await runScript('migrate_v2_2_sync_triggers.mjs');
    console.log(`[BootV26Migrate] DDL & sync triggers applied on node=${nodeRole}.`);

    const supabaseKey = String(process.env.SUPABASE_KEY || '').trim();
    if (nodeRole === 'legacy' && supabaseKey) {
      const { getDbNodeUrlMap } = await import('./config/supabase.js');
      const urlMap = getDbNodeUrlMap() || {};
      const peerUrls = [];
      for (const peerKey of ['DB_URL_TUF', 'DB_URL_TUF_FALLBACK', 'DB_URL_SUPA', 'tuf', 'supa']) {
        const val = urlMap[peerKey];
        if (Array.isArray(val)) peerUrls.push(...val.filter(Boolean));
        else if (typeof val === 'string' && val.trim()) peerUrls.push(val.trim());
      }
      const tablesToBackfill = ['user_dong_phu_profiles', 'user_dong_phu_rentals', 'user_pet_minigames'];
      let pulledByTable = null;
      for (const baseUrl of peerUrls) {
        try {
          const cleanBase = baseUrl.replace(/\/+$/, '');
          const tmp = {};
          let allOk = true;
          for (const tbl of tablesToBackfill) {
            const resp = await fetch(`${cleanBase}/rest/v1/${tbl}?select=*&limit=10000`, {
              method: 'GET',
              headers: {
                apikey: supabaseKey,
                Authorization: `Bearer ${supabaseKey}`,
                Accept: 'application/json',
              },
              signal: AbortSignal.timeout(10_000),
            });
            if (!resp.ok) {
              allOk = false;
              break;
            }
            const rows = await resp.json();
            tmp[tbl] = Array.isArray(rows) ? rows : [];
          }
          if (allOk) {
            pulledByTable = tmp;
            break;
          }
        } catch {
          // Try next peer URL
        }
      }

      if (pulledByTable) {
        const changes = [];
        let maxRentalId = 0;
        let seq = 1;
        for (const tbl of tablesToBackfill) {
          for (const row of pulledByTable[tbl] || []) {
            if (tbl === 'user_dong_phu_rentals') {
              const idNum = Number(row?.id || 0);
              if (Number.isFinite(idNum) && idNum > maxRentalId) maxRentalId = idNum;
              changes.push({
                seq: seq++,
                table_name: tbl,
                op: 'I',
                pk_json: { id: row.id },
                row_json: row,
              });
            } else {
              changes.push({
                seq: seq++,
                table_name: tbl,
                op: 'I',
                pk_json: { user_id: row.user_id },
                row_json: row,
              });
            }
          }
        }
        if (changes.length > 0) {
          const sequences = maxRentalId > 0 ? { user_dong_phu_rentals_id_seq: maxRentalId } : {};
          await pgClient.query(
            `SELECT public.rpc_sumi_sync_apply($1::jsonb, $2::jsonb, '[]'::jsonb, false, 'tuf');`,
            [JSON.stringify(changes), JSON.stringify(sequences)],
          );
          console.log(`[BootV26Migrate] Backfilled ${changes.length} Ver 2.6 row(s) onto legacy (maxRentalId=${maxRentalId}).`);
        }
      }
    }
  } catch (err) {
    console.warn('[BootV26Migrate] Self-healing Ver 2.6 migration warning:', err?.message || String(err));
  } finally {
    if (pgClient) {
      await pgClient.end().catch(() => {});
    }
  }
}

const isMain = (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) || process.env.pm_id !== undefined;
if (isMain) {
  let cleanupBattleLogsTimer = null;
  const server = app.listen(PORT, () => {
    console.log(`====================================================`);
    console.log(`[SuMi] SuMi Family Profile Backend v${LATEST_VERSION} running on port ${PORT}`);
    console.log(`  -> Health check: http://localhost:${PORT}/health`);
    console.log(`  -> Fuyumi Profile Card (${CANVAS_RENDER_DEFAULTS.profile.width}x${CANVAS_RENDER_DEFAULTS.profile.height}): http://localhost:${PORT}/api/profile/757091869183311872`);
    console.log(`====================================================`);
    if (!String(process.env.BACKEND_API_KEY || '').trim() && String(process.env.NODE_ENV || '').trim().toLowerCase() !== 'test') {
      console.warn(
        `[Security][WARN] BACKEND_API_KEY is NOT set (NODE_ENV=${process.env.NODE_ENV || 'unset'}). ` +
        (shouldFailClosedWhenApiKeyUnset()
          ? 'Protected endpoints will FAIL CLOSED (HTTP 503) until BACKEND_API_KEY is configured.'
          : 'Configure BACKEND_API_KEY in .env to enable strict x-api-key authentication.'),
      );
    }
    setTimeout(async () => {
      warmRuntimeConfigCache().catch((err) => {
        console.warn('[RuntimeConfig] Boot warm error:', err.message);
      });
      warmStaticAssetsInBackground().catch((err) => {
        console.warn('[StaticCache] Boot warm error:', err.message);
      });
      cleanupExpiredBattleLogs({ force: true }).catch(() => null);
      startAutoSyncPoller({ repoRoot: PROJECT_ROOT });
      if (!process.env.VERCEL && process.env.DISABLE_BG_SYNC !== '1' && process.env.NODE_ENV !== 'test') {
        await ensureLocalV26SchemaAndBackfill();
        startDbControlStatePoller();
        startBetEpochPrewarmer();
        if (String(process.env.DISABLE_BACKEND_SYNC_LOOPS || '').trim() === '1') {
          console.log('[Server] DISABLE_BACKEND_SYNC_LOOPS=1 — periodic backend DB sync loops disabled (local proxy manages instant mirror).');
        } else {
          startDbSyncLoops();
        }
        startRealmLanSyncLoop();
        if (String(process.env.SEPAY_ENABLE_LOCAL_LOOPS || '').trim() === '1') {
          startSePayQrBackgroundLoops();
        }
      }
    }, 250);
    cleanupBattleLogsTimer = setInterval(() => {
      cleanupExpiredBattleLogs().catch(() => null);
    }, 60 * 60 * 1000);
    cleanupBattleLogsTimer.unref();
  });

  let shuttingDown = false;
  const shutdownGracefully = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[Server] Received ${signal}, stopping background prewarmer & DB sync loops...`);
    try { if (cleanupBattleLogsTimer) clearInterval(cleanupBattleLogsTimer); } catch {}
    try { stopAutoSyncPoller(); } catch {}
    try { stopDbControlStatePoller(); } catch {}
    try { stopBetEpochPrewarmer(); } catch {}
    try { stopDbSyncLoops(); } catch {}
    try { stopRealmLanSyncLoop(); } catch {}
    try { stopSePayQrBackgroundLoops(); } catch {}
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', () => shutdownGracefully('SIGINT'));
  process.on('SIGTERM', () => shutdownGracefully('SIGTERM'));
}

export default app;
