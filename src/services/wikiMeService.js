/**
 * src/services/wikiMeService.js
 * Strictly 100% Read-Only Backend Service for Wiki `/me/` & `/quanli/live-meta`.
 * NEVER invokes .insert(), .update(), .upsert(), .delete(), or .rpc().
 */

import crypto from 'node:crypto';
import { supabase } from '../config/supabase.js';
import {
  sanitizeUserId,
  computeActiveRoleBuffTotals,
  computeRoleBuffTotalsFromList,
  getMaxRoleSlotsByLevel,
} from './profileService.js';
import { computeMarriageBuffs } from './marryService.js';
import { getRuntimeConfig } from './runtimeConfigService.js';
import { computePlotSnapshot } from './farmService.js';
import {
  ALCHEMY_RECIPE_BY_ID,
  ALCHEMY_DM_WARN_MINUTES,
  ALCHEMY_SLOT2_FREE_LEVEL,
} from '../data/v161AlchemyCatalog.js';
import { V14_EXPLORER_MAP_BY_ID } from '../data/v14ExpansionCatalog.js';
import { DOMAIN_TO_PET_ELEMENTS, doesDomainMatchElement, evaluateSetBonus } from './battleEngine/setBonusEngine.js';
import { computeBondTierState, computeBondBuffsForTier } from '../data/v18PetBondCatalog.js';
import {
  getCurrentQuanliSeason,
  getQuanliWeekKey,
  getQuanliVnDateKey,
  getWeeklyHotTrend,
  V20_SHOPS,
  V20_SHOP_BY_ID,
  V20_SEASON_BY_ID,
  computeShopDailyDecayPct,
  computeShopEconomyMetrics,
  getActivePetShopIncomeMult,
  resolvePetBudgetTierKey,
} from '../data/v20ShopCatalog.js';
import {
  simulateShopWindowDeterministic,
  summarizeGuestbookProgress,
  resolveEffectiveDiscontent,
  isActivePetFrozenFromDiscontent,
} from './quanliService.js';
import {
  PET_CATALOG,
  PET_BY_TYPE,
  EQUIPMENT_CATALOG,
  EQUIPMENT_BY_ID,
  DOMAIN_CATALOG,
  DOMAIN_BY_ID,
  DIVINE_SENSE_CATALOG,
  DIVINE_SENSE_BY_ID,
  DIVINE_REALM_CATALOG,
  DIVINE_REALM_BY_ID,
  AVATAR_FRAMES,
  AVATAR_FRAME_BY_ID,
  GACHA_ROLE_CATALOG,
  ROLE_FARM_LT_CAP_PCT,
  ROLE_QUANLI_LT_CAP_PCT,
  ROLE_EXPLORER_LT_CAP_PCT,
  ENCHANT_GRADE_ORDER,
  normalizeEnchantGrade,
  getEnchantMultiplier,
  ALL_EQUIP_EVOLUTIONS,
  ALL_PET_EVOLUTIONS,
  FUYUMI_SUPREME_EVOLUTION,
  ALL_V20_HON_NGUYEN_BY_PET,
  getHonNguyenPortraitUrl,
  isSignatureRelicItem,
  isSignatureRelicOffOwner,
  normalizeSignatureStage,
  normalizeSignatureRefine,
  getSignatureRelicStageStats,
  getSignatureRelicUltimateForStage,
  getSignatureRelicGenesisForStage,
} from '../data/catalog.js';
import {
  V22_SOLO_TOWER_ARCHETYPES,
  getSoloTowerFloorPreview,
} from '../data/v22TowerCatalog.js';
import {
  FISHING_DAILY_CASTS,
  FISHING_DAILY_TRAPS,
  FISHING_TRAP_DURATION_MS,
  FISHING_MARKET_DAILY_LT_HARD_CAP,
  AQUARIUM_MAX_SLOTS,
  FISHING_GROUND_BY_ID,
  FISHING_ROD_BY_TIER,
  FISHING_BAIT_BY_ID,
  FISH_CATALOG,
  FISH_BY_ID,
  FISH_RARITY_META,
  getFishingGoldenHourInfo,
  computeAquariumBuffs,
} from '../data/v22FishingCatalog.js';
import {
  POND_MAX_SLOTS,
  POND_STARTER_FREE_SLOTS,
  POND_MAX_OFFSPRING_PER_SLOT,
  POND_STARVE_GRACE_HOURS,
  POND_EXCHANGE_DAILY_LT_HARD_CAP,
  POND_EXCHANGE_DAILY_NP_HARD_CAP,
  POND_FEED_BY_ID,
} from '../data/v23FishPondCatalog.js';
import {
  settlePondSlotsState,
  normalizePondHarvest,
  normalizeDailyPondExchangeCounters,
} from './fishPondService.js';
import {
  TEAM_TOWER_MAX_FLOOR,
  TEAM_TOWER_DAILY_ATTEMPTS,
  TEAM_TOWER_DAILY_RESET_LIMIT,
} from './teamTowerService.js';

const VN_OFFSET_MS = 7 * 3600000;
const HOUR_MS = 3600000;
const DAY_MS = 86400000;
const GRACE_WITHDRAW_MS = 10 * 60 * 1000;
const EDGE_AUTH_MAX_SKEW_MS = 120_000;
const GRADE_ORDER = ENCHANT_GRADE_ORDER;
const LEGACY_GRANTED_FRAMES = new Set([
  'frame_royal_legacy',
  'jade_lotus',
  'amethyst_celestial',
  'crimson_phoenix',
  'frost_crystal',
]);
const RARITY_ORDER = {
  common: 1,
  rare: 2,
  epic: 3,
  mythic: 4,
  unique_supreme: 5,
  evolved_supreme: 6,
  supreme: 7,
  hon_nguyen: 8,
  cuu_cuc: 9,
};

function readHeaderCaseInsensitive(headers, targetName) {
  if (!headers) return '';
  if (typeof headers.get === 'function') {
    return String(headers.get(targetName) || '').trim();
  }
  const lower = targetName.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (String(k).toLowerCase() === lower) {
      return Array.isArray(v) ? String(v[0] || '').trim() : String(v ?? '').trim();
    }
  }
  return '';
}

function safeDecodeUri(raw) {
  const s = String(raw || '');
  if (!s) return '';
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

async function safeSelect(queryOrPromise) {
  if (!queryOrPromise) return { data: null, error: null };
  try {
    const res = await queryOrPromise;
    return { data: res?.data ?? null, error: res?.error ?? null };
  } catch (err) {
    return { data: null, error: err };
  }
}

function roundPct(owned, total) {
  if (!total || total <= 0) return 0;
  return Number(((owned / total) * 100).toFixed(2));
}

function pickHigherGrade(curGrade, nextGrade) {
  const curNorm = normalizeEnchantGrade(curGrade || 'D');
  const nextNorm = normalizeEnchantGrade(nextGrade || 'D');
  return GRADE_ORDER.indexOf(nextNorm) > GRADE_ORDER.indexOf(curNorm) ? nextNorm : curNorm;
}

function sanitizeDiscordText(raw) {
  return String(raw || '')
    .replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[*`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Compute live `/quanli` season, week key, weekly hot trend & strictly future Monday countdown.
 */
export function getQuanliLiveMeta(nowInput = new Date()) {
  const parsed = nowInput instanceof Date ? nowInput : new Date(nowInput ?? Date.now());
  const now = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const weekKey = getQuanliWeekKey(now);
  let rawOverride = 'auto';
  try {
    rawOverride = getRuntimeConfig('shop_street')?.seasonOverride || 'auto';
  } catch {
    rawOverride = 'auto';
  }
  const seasonOverride = (rawOverride && rawOverride !== 'auto' && V20_SEASON_BY_ID[rawOverride])
    ? rawOverride
    : null;
  const season = getCurrentQuanliSeason(now, seasonOverride || 'auto');
  const trend = getWeeklyHotTrend(now);

  const [y, m, d] = weekKey.split('-').map(Number);
  const thisMondayUtcMs = Date.UTC(y, m - 1, d) - VN_OFFSET_MS;
  const next_monday_ms = thisMondayUtcMs + 7 * DAY_MS;
  const countdown_ms = Math.max(0, next_monday_ms - now.getTime());

  return {
    ok: true,
    now_iso: now.toISOString(),
    week_key: weekKey,
    season_override: seasonOverride,
    season: { ...season },
    weekly_hot_trend: { ...trend },
    weekly_trend: { ...trend },
    next_monday_ms,
    next_monday_iso: new Date(next_monday_ms).toISOString(),
    countdown_ms,
  };
}

/**
 * Verify Cloudflare Worker signed identity headers (`x-sumi-wiki-*`) with constant-time HMAC-SHA256.
 */
export function verifyWikiEdgeAuthHeaders(headers, secret, nowMs = Date.now()) {
  const cleanSecret = String(secret || '').trim();
  if (!cleanSecret) {
    return { ok: false, error: 'SECRET_NOT_CONFIGURED' };
  }

  const userId = readHeaderCaseInsensitive(headers, 'x-sumi-wiki-user-id');
  if (!/^\d{17,20}$/.test(userId)) {
    return { ok: false, error: 'INVALID_USER_ID' };
  }

  const rawTs = readHeaderCaseInsensitive(headers, 'x-sumi-wiki-auth-ts');
  if (!/^\d{1,16}$/.test(rawTs)) {
    return { ok: false, error: 'INVALID_AUTH_TS' };
  }
  const ts = Number(rawTs);
  if (!Number.isSafeInteger(ts) || Math.abs(nowMs - ts) > EDGE_AUTH_MAX_SKEW_MS) {
    return { ok: false, error: 'EXPIRED_AUTH_TS' };
  }

  const providedHex = readHeaderCaseInsensitive(headers, 'x-sumi-wiki-auth-sig').toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(providedHex)) {
    return { ok: false, error: 'INVALID_AUTH_SIG' };
  }

  const expectedHex = crypto
    .createHmac('sha256', cleanSecret)
    .update(`${userId}:${rawTs}`)
    .digest('hex');

  const a = Buffer.from(providedHex, 'hex');
  const b = Buffer.from(expectedHex, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, error: 'SIGNATURE_MISMATCH' };
  }

  const username = safeDecodeUri(readHeaderCaseInsensitive(headers, 'x-sumi-wiki-username'));
  const globalName = safeDecodeUri(readHeaderCaseInsensitive(headers, 'x-sumi-wiki-global-name')) || username;
  const avatar = readHeaderCaseInsensitive(headers, 'x-sumi-wiki-avatar') || null;

  return {
    ok: true,
    userId,
    username,
    globalName,
    avatar,
    ts,
  };
}

function buildFarmSection(farmRows = [], user, now) {
  const nowMs = now.getTime();
  let careSpeedupMin = 30;
  try {
    careSpeedupMin = Number(getRuntimeConfig('farm_bond')?.careSpeedupMin ?? 30);
  } catch {
    careSpeedupMin = 30;
  }
  const careSpeedupMs = careSpeedupMin * 60000;

  const plots = (farmRows || []).map((row) => {
    const snap = computePlotSnapshot(row, now);
    const seed = snap.seed || null;
    const isEmpty = !row.seed_id || snap.computed_status === 'empty' || !seed;
    const plantedMs = row.planted_at ? new Date(row.planted_at).getTime() : NaN;
    const lastCaredMs = (row.last_cared_at || row.planted_at)
      ? new Date(row.last_cared_at || row.planted_at).getTime()
      : NaN;

    let matureAtIso = snap.mature_at_iso || null;
    if (!isEmpty && !matureAtIso && Number.isFinite(plantedMs)) {
      const matureMs = Math.max(
        plantedMs,
        plantedMs + Number(seed.growth_hours || 0) * HOUR_MS - Math.max(0, Number(row.care_count || 0)) * careSpeedupMs,
      );
      matureAtIso = new Date(matureMs).toISOString();
    }
    const wiltDeadlineIso = !isEmpty && Number.isFinite(lastCaredMs)
      ? new Date(lastCaredMs + Number(seed.wilt_hours || 0) * HOUR_MS).toISOString()
      : null;
    const careDueIso = !isEmpty && Number.isFinite(lastCaredMs)
      ? new Date(lastCaredMs + Number(seed.care_interval_hours || 0) * HOUR_MS).toISOString()
      : null;

    return {
      slot_index: Number(snap.slot_index || 0),
      plot_type: snap.plot_type || 'linh_dien',
      plot_label: snap.plot_label || 'Linh Điền',
      status: snap.status || 'empty',
      computed_status: snap.computed_status || 'empty',
      needs_care: Boolean(snap.needs_care),
      seed_id: snap.seed_id || null,
      seed_name: seed?.name || null,
      planted_at: snap.planted_at || null,
      last_cared_at: snap.last_cared_at || null,
      care_count: Number(snap.care_count || 0),
      reward_lt: isEmpty ? 0 : Number(seed.reward_lt || 0),
      reward_essence: isEmpty ? 0 : Number(seed.reward_essence || 0),
      mature_at_iso: matureAtIso,
      wilt_deadline_iso: wiltDeadlineIso,
      care_due_iso: careDueIso,
      summary: sanitizeDiscordText(snap.summary || ''),
    };
  });

  const summary = {
    total_plots: plots.length,
    growing: plots.filter((p) => p.computed_status === 'growing').length,
    ready: plots.filter((p) => p.computed_status === 'ready').length,
    wilted: plots.filter((p) => p.computed_status === 'wilted').length,
    needs_care: plots.filter((p) => p.needs_care).length,
    empty: plots.filter((p) => p.computed_status === 'empty').length,
  };

  const farmAutoUntil = user?.farm_auto_until || user?.auto_farm_until || null;
  const farmAutoMs = farmAutoUntil ? new Date(farmAutoUntil).getTime() : NaN;
  const autoFarmActive = Boolean(Number.isFinite(farmAutoMs) && farmAutoMs > nowMs);

  return {
    farm_auto_until: farmAutoUntil,
    auto_farm_until: farmAutoUntil,
    auto_farm_active: autoFarmActive,
    summary,
    plots,
  };
}

function buildAlchemySection(alcProfile, furnaceRows = [], user, now) {
  const nowMs = now.getTime();
  const warnWindowMs = ALCHEMY_DM_WARN_MINUTES * 60_000;
  const todayKey = getQuanliVnDateKey(now);
  let slot2FreeLevel = ALCHEMY_SLOT2_FREE_LEVEL;
  try {
    slot2FreeLevel = Number(getRuntimeConfig('alchemy')?.slot2FreeLevel ?? ALCHEMY_SLOT2_FREE_LEVEL);
  } catch {
    slot2FreeLevel = ALCHEMY_SLOT2_FREE_LEVEL;
  }

  const sorted = [...(furnaceRows || [])].sort(
    (a, b) => Number(a.slot_index ?? a.furnace_slot ?? 0) - Number(b.slot_index ?? b.furnace_slot ?? 0),
  );

  const furnaces = sorted.map((s) => {
    const slotIndex = Number(s.slot_index ?? s.furnace_slot ?? 1);
    const rawStatus = String(s.status || 'idle');
    const recipe = s.recipe_id ? (ALCHEMY_RECIPE_BY_ID[s.recipe_id] || null) : null;
    const readyAt = s.ready_at || s.finish_at || null;
    const burnAt = s.burn_at || s.explode_at || null;
    const repairUntil = s.repair_until || null;
    const protectedThisCycle = Boolean(s.protected_this_cycle);

    const readyMs = readyAt ? new Date(readyAt).getTime() : NaN;
    const burnMs = burnAt ? new Date(burnAt).getTime() : NaN;
    const repairMs = repairUntil ? new Date(repairUntil).getTime() : NaN;

    let computedStatus = rawStatus;
    if (rawStatus === 'exploded') {
      computedStatus = Number.isFinite(repairMs) && nowMs >= repairMs ? 'idle' : 'exploded';
    } else if (rawStatus === 'brewing') {
      if (Number.isFinite(burnMs) && nowMs >= burnMs) computedStatus = 'burned';
      else if (Number.isFinite(readyMs) && nowMs >= readyMs) computedStatus = 'ready';
      else computedStatus = 'brewing';
    }

    const msToReady = Number.isFinite(readyMs) ? Math.max(0, readyMs - nowMs) : null;
    const msToExplode = Number.isFinite(burnMs) ? Math.max(0, burnMs - nowMs) : null;
    const msToRepair = computedStatus === 'exploded' && Number.isFinite(repairMs)
      ? Math.max(0, repairMs - nowMs)
      : null;
    const nearingExplode = Boolean(
      rawStatus === 'brewing'
      && Number.isFinite(burnMs)
      && burnMs > nowMs
      && (burnMs - nowMs) <= warnWindowMs,
    );

    return {
      slot_index: slotIndex,
      status: rawStatus,
      computed_status: computedStatus,
      recipe_id: s.recipe_id || null,
      recipe_name: recipe?.name || s.recipe_id || null,
      started_at: s.started_at || null,
      ready_at: readyAt,
      burn_at: burnAt,
      repair_until: repairUntil,
      ms_to_repair: msToRepair,
      protected_this_cycle: protectedThisCycle,
      ms_to_ready: msToReady,
      ms_to_explode: msToExplode,
      nearing_explode: nearingExplode,
    };
  });

  const batchesToday = alcProfile?.daily_date === todayKey
    ? Number(alcProfile?.batches_today || 0)
    : 0;
  const slot2Unlocked = Boolean(alcProfile?.slot2_unlocked) || Number(user?.level || 1) >= slot2FreeLevel;

  return {
    furnace_level: Number(alcProfile?.furnace_level || 1),
    slot2_unlocked: slot2Unlocked,
    batches_today: batchesToday,
    total_batches_completed: Number(alcProfile?.total_batches_completed || 0),
    furnaces,
  };
}

function buildExplorerSection(expeditions = [], now, pets = []) {
  const nowMs = now.getTime();
  const petById = new Map((pets || []).map((p) => [String(p.pet_id), p]));

  const active_expeditions = (expeditions || []).map((exp) => {
    const startedMs = exp.started_at ? new Date(exp.started_at).getTime() : NaN;
    const endsMs = exp.ends_at ? new Date(exp.ends_at).getTime() : NaN;
    let progressPct = 0;
    if (Number.isFinite(startedMs) && Number.isFinite(endsMs) && endsMs > startedMs) {
      progressPct = Math.max(0, Math.min(100, Number((((nowMs - startedMs) / (endsMs - startedMs)) * 100).toFixed(2))));
    } else if (Number.isFinite(endsMs) && nowMs >= endsMs) {
      progressPct = 100;
    }
    const completed = Number.isFinite(endsMs) && nowMs >= endsMs;
    const remainingMs = Number.isFinite(endsMs) ? Math.max(0, endsMs - nowMs) : 0;
    const mapMeta = V14_EXPLORER_MAP_BY_ID[exp.map_id] || null;
    const matchedPet = exp.pet_id != null ? petById.get(String(exp.pet_id)) : null;
    const petMeta = exp.pet_type ? (PET_BY_TYPE[exp.pet_type] || null) : null;

    return {
      expedition_id: exp.expedition_id || exp.id || null,
      map_id: exp.map_id || null,
      map_name: mapMeta?.name || exp.map_id || 'Chưa rõ',
      map_power: Number(exp.map_power ?? mapMeta?.recommended_power ?? 0),
      pet_id: exp.pet_id ?? null,
      pet_type: exp.pet_type || null,
      pet_name: exp.pet_name || matchedPet?.pet_name || petMeta?.pet_name || exp.pet_type || null,
      pet_power: Number(exp.pet_power ?? matchedPet?.power_score ?? petMeta?.base_power ?? 0),
      duration_hours: Number(exp.duration_hours || 0),
      started_at: exp.started_at || null,
      ends_at: exp.ends_at || null,
      progress_pct: progressPct,
      completed,
      remaining_ms: remainingMs,
    };
  });

  return { active_expeditions };
}

function buildQuanliSection({
  cleanId,
  now,
  qlProfile,
  shopRows,
  staffRows,
  pets,
  activePet,
  poolMap = new Map(),
  aquariumBuffs = null,
  roleQuanliLtPct = 0,
}) {
  const nowMs = now.getTime();
  const profile = qlProfile || {};
  const vacationMode = Boolean(profile.vacation_mode);
  const guestbookSummary = summarizeGuestbookProgress(profile.guestbook_json || {});
  let shopCfg = {};
  try {
    shopCfg = getRuntimeConfig('shop_street') || {};
  } catch {
    shopCfg = {};
  }

  const petById = new Map((pets || []).map((p) => [Number(p.pet_id), p]));
  const staffByShop = new Map();
  for (const st of staffRows || []) {
    const sid = Number(st.shop_id);
    if (!staffByShop.has(sid)) staffByShop.set(sid, []);
    staffByShop.get(sid).push({
      ...st,
      pet: petById.get(Number(st.pet_id)) || null,
    });
  }
  for (const list of staffByShop.values()) {
    list.sort((a, b) => Number(a.slot_pos || 0) - Number(b.slot_pos || 0));
  }

  const isHnActive = resolvePetBudgetTierKey(activePet || {}) === 'hon_nguyen';
  const activePetMult = getActivePetShopIncomeMult(activePet);

  const shops = [...(shopRows || [])]
    .sort((a, b) => Number(a.slot_index || 0) - Number(b.slot_index || 0))
    .map((s) => {
      const shopMeta = V20_SHOP_BY_ID[s.shop_type] || null;
      const staffEntries = staffByShop.get(Number(s.shop_id)) || [];
      const prevSettledMs = s.last_settled_at ? new Date(s.last_settled_at).getTime() : nowMs;
      const rawElapsedHours = Math.max(0, (nowMs - prevSettledMs) / HOUR_MS);
      const prevCond = Math.max(0, Math.min(100, Number(s.condition_pct ?? 100)));
      const decayAmt = vacationMode ? 0 : rawElapsedHours * (computeShopDailyDecayPct(s.cap_level) / 24);
      const liveConditionPct = Math.max(0, Number((prevCond - decayAmt).toFixed(2)));

      const sim = vacationMode
        ? {
            delta_lt: 0,
            recent_visits: Array.isArray(s.recent_visits) ? s.recent_visits : [],
            metrics: computeShopEconomyMetrics(s, { cfg: shopCfg, isHonNguyenActive: isHnActive }),
          }
        : simulateShopWindowDeterministic(s, {
            userId: cleanId,
            now,
            activePet,
            staffEntries,
            guestbookSummary,
            shopCfg,
            poolMap,
            profile,
            aquariumBuffs,
            roleQuanliLtPct,
          });

      const capHours = Number(sim.metrics.capHours.toFixed(2));
      const elapsedHours = vacationMode ? 0 : Number(Math.min(capHours, rawElapsedHours).toFixed(2));
      const pendingBase = Number(s.pending_lt || 0);
      const deltaLt = Number(sim.delta_lt || 0);
      const projectedStoredLt = Number((pendingBase + deltaLt).toFixed(2));
      const estimatedCapLt = Math.max(1, Math.round(sim.metrics.baseDailyLt * (capHours / 24) * activePetMult));
      const timeFillPct = vacationMode ? 0 : (capHours > 0 ? (elapsedHours / capHours) * 100 : 0);
      const ltFillPct = (projectedStoredLt / estimatedCapLt) * 100;
      const capFillPct = Number(Math.min(100, Math.max(timeFillPct, ltFillPct)).toFixed(2));

      const supplyTier = Number(s.supply_tier || 0);
      const supplyExpiresMs = s.supply_expires_at ? new Date(s.supply_expires_at).getTime() : NaN;
      const supplyActive = supplyTier > 0 && Number.isFinite(supplyExpiresMs) && supplyExpiresMs > nowMs;
      const supplyExpiredRecent = Boolean(
        supplyTier > 0
        && Number.isFinite(supplyExpiresMs)
        && supplyExpiresMs <= nowMs
        && (nowMs - supplyExpiresMs) <= 7 * DAY_MS,
      );

      return {
        shop_id: Number(s.shop_id),
        slot_index: Number(s.slot_index || 1),
        shop_type: s.shop_type,
        shop_name: shopMeta?.name || s.shop_type || 'Chưa rõ',
        eff_level: Number(s.eff_level || 1),
        rep_level: Number(s.rep_level || 1),
        cap_level: Number(s.cap_level || 1),
        rank: sim.metrics.rankInfo?.rank || 1,
        rank_name: sim.metrics.rankInfo?.name || '',
        projected_stored_lt: projectedStoredLt,
        pending_lt_base: pendingBase,
        delta_lt: deltaLt,
        condition_pct: liveConditionPct,
        cap_hours: capHours,
        elapsed_hours: elapsedHours,
        cap_fill_pct: capFillPct,
        supply_tier: supplyTier,
        supply_expires_at: s.supply_expires_at || null,
        supply_active: supplyActive,
        supply_expired: supplyExpiredRecent,
        staff: staffEntries.map((st) => ({
          slot_pos: Number(st.slot_pos || 1),
          pet_id: Number(st.pet_id),
          pet_type: st.pet?.pet_type || null,
          pet_name: st.pet?.pet_name || null,
          element: st.pet?.element || null,
        })),
        recent_visits: Array.isArray(sim.recent_visits) ? sim.recent_visits : [],
      };
    });

  const lastDepMs = activePet?.last_deposit_at ? new Date(activePet.last_deposit_at).getTime() : NaN;
  const inGraceWindow = Number.isFinite(lastDepMs) && lastDepMs <= nowMs && (nowMs - lastDepMs) <= GRACE_WITHDRAW_MS;
  const rawGraceLt = Math.max(0, Number(activePet?.grace_free_lt || 0));
  const effectiveGraceLt = inGraceWindow ? Math.min(rawGraceLt, Number(activePet?.wallet_lt || 0)) : 0;
  const graceExpiresAt = inGraceWindow && effectiveGraceLt > 0
    ? new Date(lastDepMs + GRACE_WITHDRAW_MS).toISOString()
    : null;
  const todayKey = getQuanliVnDateKey(now);
  const shiftsUsedToday = profile.active_shifts_date === todayKey
    ? Math.max(0, Number(profile.active_shifts_used || 0))
    : 0;
  const boostUntilMs = profile.active_boost_until ? new Date(profile.active_boost_until).getTime() : NaN;
  const promoUntilMs = profile.active_promo_until ? new Date(profile.active_promo_until).getTime() : NaN;
  const gb2xUntilMs = profile.active_guestbook_2x_until ? new Date(profile.active_guestbook_2x_until).getTime() : NaN;
  const seaSupplyMs = profile.sea_supply_until ? new Date(profile.sea_supply_until).getTime() : NaN;
  const boostLtActive = Boolean(Number.isFinite(boostUntilMs) && boostUntilMs > nowMs);
  const promoActive = Boolean(Number.isFinite(promoUntilMs) && promoUntilMs > nowMs);
  const guestbook2xActive = Boolean(Number.isFinite(gb2xUntilMs) && gb2xUntilMs > nowMs);
  const seaSupplyActive = Boolean(Number.isFinite(seaSupplyMs) && seaSupplyMs > nowMs);

  return {
    shops,
    role_quanli_lt_pct: Number(roleQuanliLtPct || 0),
    pet_wallet_lt: Number(activePet?.wallet_lt || 0),
    locked_pet_wallet_lt: Number(profile.locked_pet_wallet_lt || 0),
    grace_free_lt: effectiveGraceLt,
    grace_expires_at: graceExpiresAt,
    vacation_mode: vacationMode,
    merchant_score: Number(profile.merchant_score || 0),
    guestbook_summary: guestbookSummary,
    active_shifts: {
      used_today: shiftsUsedToday,
      shifts_used: shiftsUsedToday,
      shifts_remaining: Math.max(0, 6 - shiftsUsedToday),
      max_daily: 6,
      max_shifts: 6,
      last_shift_at: profile.last_shift_at || null,
      cooldown_remaining_ms: profile.last_shift_at
        ? Math.max(0, 30 * 60 * 1000 - (nowMs - new Date(profile.last_shift_at).getTime()))
        : 0,
      boost_active: Boolean(boostLtActive || promoActive || guestbook2xActive),
      active_boost_until: profile.active_boost_until || null,
      active_promo_until: profile.active_promo_until || null,
      boost_lt_pct: boostLtActive ? Number(profile.active_boost_lt_pct || 30) : 0,
      boost_visitors_pct: promoActive ? Number(profile.active_boost_visitors_pct || 35) : 0,
      boost_vip_pct: promoActive ? Number(profile.active_boost_vip_pct || 10) : 0,
      guestbook_2x_active: guestbook2xActive,
      active_guestbook_2x_until: profile.active_guestbook_2x_until || null,
      sea_supply_active: seaSupplyActive,
      seafood_supply_active: seaSupplyActive,
      sea_supply_until: profile.sea_supply_until || null,
    },
    live_meta: getQuanliLiveMeta(now),
  };
}

function parseJsonSafe(val, fallback) {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val);
    } catch {
      return fallback;
    }
  }
  return val;
}

function normalizeWikiActiveTraps(rawTraps, nowMs, fallbackGroundId = 'ground_1') {
  const parsed = parseJsonSafe(rawTraps, []);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((tr) => tr && typeof tr === 'object')
    .slice(0, FISHING_DAILY_TRAPS)
    .map((tr, idx) => {
      const startMs = tr.started_at_ms !== undefined && tr.started_at_ms !== null
        ? Number(tr.started_at_ms)
        : (tr.started_at ? new Date(tr.started_at).getTime() : NaN);
      const readyMs = tr.ready_at_ms !== undefined && tr.ready_at_ms !== null
        ? Number(tr.ready_at_ms)
        : (tr.ready_at
          ? new Date(tr.ready_at).getTime()
          : (Number.isFinite(startMs) ? startMs + FISHING_TRAP_DURATION_MS : NaN));
      const effGroundId = FISHING_GROUND_BY_ID[tr.ground_id]
        ? tr.ground_id
        : (FISHING_GROUND_BY_ID[fallbackGroundId] ? fallbackGroundId : 'ground_1');
      const grMeta = FISHING_GROUND_BY_ID[effGroundId];
      const slotNum = Number(tr.trap_index ?? tr.slot ?? idx + 1);
      const ready = Number.isFinite(readyMs) && nowMs >= readyMs;
      const remainingMs = Number.isFinite(readyMs) ? Math.max(0, readyMs - nowMs) : 0;
      return {
        trap_id: String(tr.trap_id || `trap_${slotNum}_${Number.isFinite(startMs) ? startMs : nowMs}`),
        slot: slotNum,
        trap_index: slotNum,
        ground_id: effGroundId,
        ground_name: grMeta?.name || effGroundId || 'Nguyệt Ảnh Linh Trì',
        season_id: String(tr.season_id || 'spring'),
        started_at: Number.isFinite(startMs) ? new Date(startMs).toISOString() : null,
        ready_at: Number.isFinite(readyMs) ? new Date(readyMs).toISOString() : null,
        started_at_ms: Number.isFinite(startMs) ? startMs : null,
        ready_at_ms: Number.isFinite(readyMs) ? readyMs : null,
        ready,
        remaining_ms: remainingMs,
      };
    });
}

function normalizeWikiAquariumSlots(rawAquarium) {
  const parsed = parseJsonSafe(rawAquarium, []);
  const slots = new Array(AQUARIUM_MAX_SLOTS).fill(null);
  const seenSpecies = new Set();

  if (Array.isArray(parsed)) {
    for (let i = 0; i < parsed.length && seenSpecies.size < AQUARIUM_MAX_SLOTS; i += 1) {
      const raw = parsed[i];
      if (!raw) continue;
      const fid = typeof raw === 'string'
        ? raw.trim()
        : String(raw.fish_id || raw.id || '').trim();
      if (!fid || !FISH_BY_ID[fid] || seenSpecies.has(fid)) continue;
      const explicitSlot = typeof raw === 'object' && raw !== null && raw.slot_index !== undefined
        ? Math.max(1, Math.min(AQUARIUM_MAX_SLOTS, Math.floor(Number(raw.slot_index) || (i + 1)))) - 1
        : Math.min(AQUARIUM_MAX_SLOTS - 1, Math.max(0, i));
      const targetIdx = slots[explicitSlot] === null ? explicitSlot : slots.findIndex((s) => s === null);
      if (targetIdx === -1) break;
      seenSpecies.add(fid);
      const meta = FISH_BY_ID[fid];
      slots[targetIdx] = {
        slot_index: targetIdx + 1,
        occupied: true,
        fish_id: fid,
        fish_name: meta.name,
        rarity_key: meta.rarity_key || null,
        rarity: meta.rarity || null,
        weight_kg: typeof raw === 'object' && raw !== null ? Number(Number(raw.weight_kg || 0).toFixed(2)) : 0,
        is_golden: Boolean(typeof raw === 'object' && raw !== null && raw.is_golden),
      };
    }
  }

  return slots.map((entry, idx) => entry || {
    slot_index: idx + 1,
    occupied: false,
    fish_id: null,
    fish_name: null,
    rarity_key: null,
    rarity: null,
    weight_kg: 0,
    is_golden: false,
  });
}

function normalizeWikiFishBag(rawBag) {
  const parsed = parseJsonSafe(rawBag, {});
  const bag = {};
  if (Array.isArray(parsed)) {
    for (const item of parsed) {
      if (!item) continue;
      const fid = typeof item === 'string' ? item.trim() : String(item.fish_id || item.id || '').trim();
      if (!fid || !FISH_BY_ID[fid]) continue;
      const addQty = Math.max(1, Math.floor(Number(item.qty ?? item.count ?? 1)));
      const addGolden = item.is_golden ? addQty : Math.max(0, Math.floor(Number(item.golden_qty || 0)));
      const w = Math.max(0, Number(item.weight_kg ?? item.best_weight_kg ?? item.max_weight_kg ?? 0));
      if (!bag[fid]) bag[fid] = { qty: 0, golden_qty: 0, best_weight_kg: 0 };
      bag[fid].qty += addQty;
      bag[fid].golden_qty = Math.min(bag[fid].qty, bag[fid].golden_qty + addGolden);
      bag[fid].best_weight_kg = Number(Math.max(bag[fid].best_weight_kg, w).toFixed(2));
    }
  } else if (parsed && typeof parsed === 'object') {
    for (const [fid, val] of Object.entries(parsed)) {
      if (!FISH_BY_ID[fid]) continue;
      if (typeof val === 'number') {
        const q = Math.max(0, Math.floor(val));
        if (q > 0) {
          bag[fid] = { qty: q, golden_qty: 0, best_weight_kg: 0 };
        }
      } else if (val && typeof val === 'object') {
        const q = Math.max(0, Math.floor(Number(val.qty ?? val.count ?? 0)));
        if (q > 0) {
          const gq = Math.min(q, Math.max(0, Math.floor(Number(val.golden_qty || 0))));
          const bw = Math.max(0, Number(val.best_weight_kg ?? val.max_weight_kg ?? val.weight_kg ?? 0));
          bag[fid] = {
            qty: q,
            golden_qty: gq,
            best_weight_kg: Number(bw.toFixed(2)),
          };
        }
      }
    }
  }

  return Object.entries(bag).map(([fid, entry]) => {
    const meta = FISH_BY_ID[fid];
    return {
      fish_id: fid,
      fish_name: meta?.name || fid,
      qty: entry.qty,
      golden_qty: entry.golden_qty,
      best_weight_kg: entry.best_weight_kg,
      rarity_key: meta?.rarity_key || null,
      rarity: meta?.rarity || '',
    };
  });
}

function buildFishingPondSection({ fishingProfile, user = null, now }) {
  const todayKey = getQuanliVnDateKey(now);
  const fp = fishingProfile || {};
  const hasExplicitAliasUnlocked = fp.pond_slots_unlocked === undefined && fp.pond_unlocked_slots !== undefined;
  const rawUnlockedField = fp.pond_slots_unlocked ?? fp.pond_unlocked_slots;

  const normalizedProfile = {
    ...fp,
    pond_slots_unlocked: rawUnlockedField ?? POND_STARTER_FREE_SLOTS,
    pond_exchange_date: fp.pond_exchange_date ?? fp.pond_daily_day_key ?? null,
    pond_exchange_lt_today: fp.pond_exchange_lt_today ?? fp.pond_daily_lt_earned ?? 0,
    pond_exchange_np_today: fp.pond_exchange_np_today ?? fp.pond_daily_np_earned ?? 0,
  };

  // Pure in-memory projection at `now` (ZERO DB writes, deterministic no-new-shimmer rng for preview)
  const settled = settlePondSlotsState(normalizedProfile, user, now, () => 0.99);

  let maxOccupiedSlot = 0;
  for (const sl of settled.slots) {
    if ((sl.fish_id && Number(sl.broodstock_qty || 0) > 0) || sl.just_died) {
      maxOccupiedSlot = Math.max(maxOccupiedSlot, Number(sl.slot_index || 0));
    }
  }
  const rawExplicitNum = rawUnlockedField !== undefined && rawUnlockedField !== null
    ? Math.max(0, Math.min(POND_MAX_SLOTS, Math.floor(Number(rawUnlockedField) || 0)))
    : 0;

  let unlockedSlots = settled.gate.effectiveUnlockedSlots;
  if (unlockedSlots <= 0) {
    if (maxOccupiedSlot > 0) {
      unlockedSlots = Math.max(settled.gate.rawDbUnlocked, maxOccupiedSlot);
    } else if (rawExplicitNum > POND_STARTER_FREE_SLOTS || (hasExplicitAliasUnlocked && rawExplicitNum > 0)) {
      unlockedSlots = rawExplicitNum;
    }
  }

  const dailyEx = normalizeDailyPondExchangeCounters(normalizedProfile, todayKey);
  const harvestMap = normalizePondHarvest(fp.pond_harvest_json);
  let harvestBagQty = 0;
  let harvestBagShimmerQty = 0;
  for (const h of Object.values(harvestMap)) {
    harvestBagQty += Number(h?.qty || 0);
    harvestBagShimmerQty += Number(h?.shimmer_qty || 0);
  }

  const latestDeathBySlot = new Map();
  for (const d of settled.deathLog || []) {
    if (d?.slot_index) latestDeathBySlot.set(Number(d.slot_index), d);
  }

  let activeSlotsCount = 0;
  let totalBroodstock = 0;
  let totalOffspring = 0;
  let totalShimmer = 0;

  const slots = settled.slots.map((s, idx) => {
    const slotIndex = idx + 1;
    const unlocked = slotIndex <= unlockedSlots;
    const isActive = unlocked && Boolean(s.fish_id) && Number(s.broodstock_qty || 0) > 0;
    const fishMeta = isActive ? (FISH_BY_ID[s.fish_id] || null) : null;
    const rk = fishMeta?.rarity_key || null;
    const rarityLabel = rk ? (FISH_RARITY_META[rk]?.label || fishMeta?.rarity || rk) : null;
    const seasonalMatch = Boolean(isActive && fishMeta?.season_id && fishMeta.season_id === settled.season.season_id);
    const broodstockQty = isActive ? Number(s.broodstock_qty || 0) : 0;
    const offspringQty = isActive ? Number(s.offspring_qty || 0) : 0;
    const shimmerQty = isActive ? Number(s.shimmer_offspring_qty || 0) : 0;
    const feedId = isActive ? (s.feed_id || null) : null;
    const feedName = feedId ? (POND_FEED_BY_ID[feedId]?.name || feedId) : null;
    const feedHoursRem = isActive ? Number(Number(s.feed_hours_remaining || 0).toFixed(2)) : 0;
    const starvedHours = isActive ? Number(Number(s.starved_hours || 0).toFixed(2)) : 0;
    const acclimPct = isActive ? Number(Number(s.acclimation_pct || 0).toFixed(2)) : 0;

    let lastDeath = null;
    if (unlocked && !isActive) {
      const d = latestDeathBySlot.get(slotIndex);
      if (d) {
        const diedMs = Number(d.died_at_ms || (d.died_at ? new Date(d.died_at).getTime() : 0));
        const clearedMs = Number(s.last_cleared_at_ms || 0);
        if (diedMs >= clearedMs) {
          lastDeath = d;
        }
      }
    }

    let status = 'locked';
    if (!unlocked) {
      status = 'locked';
    } else if (!isActive) {
      status = s.just_died ? 'died' : 'empty';
    } else if (starvedHours >= POND_STARVE_GRACE_HOURS) {
      status = 'starving_critical';
    } else if (starvedHours > 0) {
      status = 'starving';
    } else if (offspringQty >= POND_MAX_OFFSPRING_PER_SLOT) {
      status = 'full';
    } else {
      status = 'breeding';
    }

    if (isActive) {
      activeSlotsCount += 1;
      totalBroodstock += broodstockQty;
      totalOffspring += offspringQty;
      totalShimmer += shimmerQty;
    }

    return {
      slot_index: slotIndex,
      unlocked,
      fish_id: isActive ? s.fish_id : null,
      fish_name: fishMeta?.name || null,
      rarity_key: rk,
      rarity_label: rarityLabel,
      broodstock_qty: broodstockQty,
      offspring_qty: offspringQty,
      shimmer_offspring_qty: shimmerQty,
      feed_id: feedId,
      feed_name: feedName,
      feed_hours_remaining: feedHoursRem,
      starved_hours: starvedHours,
      acclimation_pct: acclimPct,
      seasonal_match: seasonalMatch,
      status,
      just_died: Boolean(s.just_died),
      last_death: lastDeath,
    };
  });

  return {
    unlocked_slots: unlockedSlots,
    max_slots: POND_MAX_SLOTS,
    active_slots: activeSlotsCount,
    total_broodstock: totalBroodstock,
    total_offspring: totalOffspring,
    total_shimmer: totalShimmer,
    max_offspring_per_slot: POND_MAX_OFFSPRING_PER_SLOT,
    daily_lt_earned: dailyEx.ltToday,
    daily_lt_cap: POND_EXCHANGE_DAILY_LT_HARD_CAP,
    daily_np_earned: dailyEx.npToday,
    daily_np_cap: POND_EXCHANGE_DAILY_NP_HARD_CAP,
    harvest_bag_qty: harvestBagQty,
    harvest_bag_shimmer_qty: harvestBagShimmerQty,
    season_id: settled.season.season_id,
    season_name: settled.season.name,
    day_key: todayKey,
    slots,
  };
}

function buildFishingSection({ fishingProfile, fishDexRows = [], user = null, now }) {
  const nowMs = now.getTime();
  const todayKey = getQuanliVnDateKey(now);
  const fp = fishingProfile || {};

  const rodTier = Math.max(1, Math.min(6, Math.floor(Number(fp.rod_tier || 1))));
  const rodMeta = FISHING_ROD_BY_TIER[rodTier] || FISHING_ROD_BY_TIER[1];
  const groundId = FISHING_GROUND_BY_ID[fp.selected_ground_id] ? String(fp.selected_ground_id) : 'ground_1';
  const groundMeta = FISHING_GROUND_BY_ID[groundId] || FISHING_GROUND_BY_ID.ground_1;
  const baitId = FISHING_BAIT_BY_ID[fp.selected_bait_id] ? String(fp.selected_bait_id) : 'bait_linh_thao';
  const baitMeta = FISHING_BAIT_BY_ID[baitId] || FISHING_BAIT_BY_ID.bait_linh_thao;

  const castsUsed = fp.casts_date
    ? (fp.casts_date === todayKey ? Math.max(0, Number(fp.casts_used || 0)) : 0)
    : Math.max(0, Number(fp.casts_used || 0));
  const trapsUsed = fp.casts_date
    ? (fp.casts_date === todayKey ? Math.max(0, Number(fp.traps_used || 0)) : 0)
    : Math.max(0, Number(fp.traps_used || 0));
  const marketLtToday = Math.min(
    FISHING_MARKET_DAILY_LT_HARD_CAP,
    fp.market_lt_date
      ? (fp.market_lt_date === todayKey ? Math.max(0, Number(fp.market_lt_today || 0)) : 0)
      : Math.max(0, Number(fp.market_lt_today || 0)),
  );

  const activeTraps = normalizeWikiActiveTraps(fp.active_traps_json, nowMs, groundId);

  const dexOwnedMap = {};
  for (const row of fishDexRows || []) {
    const fid = String(row?.fish_id || '').trim();
    if (!fid || !FISH_BY_ID[fid]) continue;
    const cnt = Number(row?.catch_count ?? 1);
    if (cnt <= 0) continue;
    dexOwnedMap[fid] = {
      owned: true,
      catch_count: cnt,
      best_weight_kg: Number(Number(row?.best_weight_kg || 0).toFixed(2)),
      has_golden: Boolean(row?.has_golden),
    };
  }
  const dexOwnedCount = Object.keys(dexOwnedMap).length;
  const dexTotal = FISH_CATALOG.length;

  const slots = normalizeWikiAquariumSlots(fp.aquarium_slots_json ?? fp.aquarium_slots ?? fp.aquarium);
  const aqBuffs = computeAquariumBuffs(slots.filter((s) => s.occupied).map((s) => s.fish_id));
  const fishBagSummary = normalizeWikiFishBag(fp.fish_bag_json);

  return {
    rod_tier: rodTier,
    rod_id: rodMeta?.rod_id || 'rod_t1_thanh_truc',
    rod_name: rodMeta?.name || 'Thanh Trúc Linh Điếu',
    selected_ground_id: groundMeta?.ground_id || 'ground_1',
    selected_ground_name: groundMeta?.name || 'Nguyệt Ảnh Linh Trì',
    ground_name: groundMeta?.name || 'Nguyệt Ảnh Linh Trì',
    selected_bait_id: baitMeta?.bait_id || 'bait_linh_thao',
    bait_name: baitMeta?.name || 'Mồi Trùn Linh Thảo',
    casts_used: castsUsed,
    casts_max: FISHING_DAILY_CASTS,
    max_casts: FISHING_DAILY_CASTS,
    traps_used: trapsUsed,
    traps_max: FISHING_DAILY_TRAPS,
    max_traps: FISHING_DAILY_TRAPS,
    active_traps: activeTraps,
    market_lt_today: marketLtToday,
    market_lt_cap: FISHING_MARKET_DAILY_LT_HARD_CAP,
    ngu_phu: Math.max(0, Math.floor(Number(fp.ngu_phu || 0))),
    sea_boss_scales: Math.max(0, Math.floor(Number(fp.sea_boss_scales || 0))),
    total_catches: Math.max(0, Math.floor(Number(fp.total_catches || 0))),
    total_boss_kills: Math.max(0, Math.floor(Number(fp.total_boss_kills || 0))),
    best_weight_kg: Number(Number(fp.best_weight_kg || 0).toFixed(2)),
    dex_owned: dexOwnedCount,
    dex_total: dexTotal,
    dex_pct: roundPct(dexOwnedCount, dexTotal),
    dex_map: dexOwnedMap,
    fish_bag: fishBagSummary,
    aquarium: {
      active_slots: aqBuffs.activeSlots,
      max_slots: AQUARIUM_MAX_SLOTS,
      slots,
      buffs: {
        exp_pct: aqBuffs.expPct,
        luck_pct: aqBuffs.luckPct,
        seafood_shop_pct: aqBuffs.seafoodShopPct,
        pvp_stat_pct: 0,
      },
    },
    pond: buildFishingPondSection({ fishingProfile, user, now }),
    golden_hour: getFishingGoldenHourInfo(now),
  };
}

const TOURNAMENT_DAILY_MAX_RUNS = 2;
const TOURNAMENT_RESET_MAX_DAILY = 1;
const TOURNAMENT_RESET_MAX_WEEKLY = 2;
const TOURNAMENT_MAX_STAGE = 30;
const TOURNAMENT_LT_HARD_CAP = 15000;
const DUNGEON_DAILY_BASE_RUNS = 2;
const DUNGEON_RESET_MAX_DAILY = 1;
const ENDED_TOURNAMENT_STATUSES = new Set([
  'completed',
  'cashed_out',
  'wiped',
  'defeated',
  'failed',
  'ended',
  'abandoned',
  'cancelled',
]);

function buildTeamTowerSection(teamTowerRow, now) {
  const todayKey = getQuanliVnDateKey(now);
  const floor = Math.max(0, Math.min(TEAM_TOWER_MAX_FLOOR, Math.floor(Number(teamTowerRow?.team_tower_floor || 0))));
  const totalClears = Math.max(0, Math.floor(Number(teamTowerRow?.total_clears || 0)));
  const sameAttemptDay = String(teamTowerRow?.team_tower_attempts_date || '') === todayKey;
  const sameResetDay = String(teamTowerRow?.resets_date || '') === todayKey;
  const resetsUsedToday = sameResetDay ? Math.max(0, Math.floor(Number(teamTowerRow?.resets_used_today || 0))) : 0;
  const attemptsMax = TEAM_TOWER_DAILY_ATTEMPTS + resetsUsedToday * TEAM_TOWER_DAILY_ATTEMPTS;
  const attemptsUsed = sameAttemptDay ? Math.max(0, Math.floor(Number(teamTowerRow?.team_tower_attempts_today || 0))) : 0;
  const attemptsRemaining = Math.max(0, attemptsMax - attemptsUsed);
  const lineupPetCount = [
    teamTowerRow?.slot1_pet_id,
    teamTowerRow?.slot2_pet_id,
    teamTowerRow?.slot3_pet_id,
  ].filter((id) => id !== null && id !== undefined && String(id).trim() !== '').length;

  return {
    floor,
    max_floor: TEAM_TOWER_MAX_FLOOR,
    total_clears: totalClears,
    date_key: todayKey,
    attempts_used: attemptsUsed,
    attempts_max: attemptsMax,
    attempts_remaining: attemptsRemaining,
    resets_used_today: resetsUsedToday,
    resets_max_daily: TEAM_TOWER_DAILY_RESET_LIMIT,
    can_reset_today: floor < TEAM_TOWER_MAX_FLOOR && resetsUsedToday < TEAM_TOWER_DAILY_RESET_LIMIT,
    lineup_pet_count: lineupPetCount,
  };
}

function buildDungeonSection(questRow, dungeonTodayRows = [], now) {
  const todayKey = getQuanliVnDateKey(now);
  let baseDailyLimit = DUNGEON_DAILY_BASE_RUNS;
  try {
    baseDailyLimit = Number(getRuntimeConfig('dungeon')?.dailyLimit ?? DUNGEON_DAILY_BASE_RUNS);
  } catch {
    baseDailyLimit = DUNGEON_DAILY_BASE_RUNS;
  }
  const sameBonusDay = String(questRow?.dungeon_bonus_date || '') === todayKey;
  const bonusRunsToday = sameBonusDay ? Math.max(0, Math.floor(Number(questRow?.dungeon_bonus_runs || 0))) : 0;
  const resetsUsedToday = sameBonusDay ? Math.max(0, Math.floor(Number(questRow?.dungeon_resets_today || 0))) : 0;
  const runsUsedToday = Array.isArray(dungeonTodayRows)
    ? dungeonTodayRows.filter((r) => r && (!r.date_key || String(r.date_key) === todayKey)).length
    : 0;
  const runsMax = baseDailyLimit + bonusRunsToday;

  return {
    date_key: todayKey,
    runs_used: runsUsedToday,
    runs_max: runsMax,
    runs_remaining: Math.max(0, runsMax - runsUsedToday),
    bonus_runs_today: bonusRunsToday,
    resets_used_today: resetsUsedToday,
    resets_max_daily: DUNGEON_RESET_MAX_DAILY,
  };
}

function buildTournamentSection({ dailyRows = [], participantRows = [], runRows = [], cleanId, now }) {
  const nowMs = now.getTime();
  const todayKey = getQuanliVnDateKey(now);
  const weekKey = getQuanliWeekKey(now);

  let runsUsedToday = 0;
  let resetsUsedToday = 0;
  let todayBestStage = 0;
  let bestStageAllTime = 0;
  let weekResetSum = 0;
  let weekResetMaxStored = 0;

  for (const row of dailyRows || []) {
    if (!row || typeof row !== 'object') continue;
    const bs = Math.max(0, Math.min(TOURNAMENT_MAX_STAGE, Math.floor(Number(row.best_stage || 0))));
    if (bs > bestStageAllTime) bestStageAllTime = bs;
    const rowResets = Math.max(0, Math.floor(Number(row.resets_used || 0)));
    if (String(row.date_key || '') === todayKey) {
      runsUsedToday = Math.max(0, Math.floor(Number(row.runs_used || 0)));
      resetsUsedToday = rowResets;
      todayBestStage = Math.max(todayBestStage, bs);
    }
    if (String(row.weekly_reset_key || '') === weekKey) {
      weekResetSum += rowResets;
      weekResetMaxStored = Math.max(weekResetMaxStored, Math.max(0, Math.floor(Number(row.weekly_resets_used || 0))));
    }
  }
  const weeklyResetsUsed = Math.max(weekResetSum, weekResetMaxStored);
  const runsMaxToday = TOURNAMENT_DAILY_MAX_RUNS + resetsUsedToday;

  const partByRunId = new Map();
  for (const p of participantRows || []) {
    if (!p?.run_id) continue;
    if (p.user_id && String(p.user_id) !== String(cleanId)) continue;
    partByRunId.set(String(p.run_id), p);
  }

  const activeCandidates = (runRows || [])
    .filter((r) => {
      if (!r?.run_id) return false;
      const st = String(r.status || '').trim().toLowerCase();
      if (!st || ENDED_TOURNAMENT_STATUSES.has(st)) return false;
      return String(r.leader_user_id || '') === String(cleanId) || partByRunId.has(String(r.run_id));
    })
    .sort((a, b) => {
      const ta = a.updated_at ? new Date(a.updated_at).getTime() : 0;
      const tb = b.updated_at ? new Date(b.updated_at).getTime() : 0;
      return tb - ta;
    });

  for (const r of runRows || []) {
    const stg = Math.max(0, Math.min(TOURNAMENT_MAX_STAGE, Math.floor(Number(r?.current_stage || 0))));
    if (stg > bestStageAllTime && (partByRunId.has(String(r?.run_id)) || String(r?.leader_user_id || '') === String(cleanId))) {
      bestStageAllTime = stg;
    }
  }

  const activeRunRow = activeCandidates[0] || null;
  const myPart = activeRunRow ? (partByRunId.get(String(activeRunRow.run_id)) || null) : null;
  const pickedType = myPart?.picked_pet_type || null;
  const pickedMeta = pickedType ? (PET_BY_TYPE[pickedType] || null) : null;
  const deadlineMs = activeRunRow?.stage_deadline_at
    ? new Date(activeRunRow.stage_deadline_at).getTime()
    : NaN;
  const deadlineRemainingMs = Number.isFinite(deadlineMs) ? Math.max(0, deadlineMs - nowMs) : null;
  const activeStage = activeRunRow
    ? Math.max(0, Math.min(TOURNAMENT_MAX_STAGE, Math.floor(Number(activeRunRow.current_stage || 0))))
    : null;

  return {
    date_key: todayKey,
    runs_used: runsUsedToday,
    runs_max: runsMaxToday,
    max_runs: runsMaxToday,
    runs_remaining: Math.max(0, runsMaxToday - runsUsedToday),
    resets_used_today: resetsUsedToday,
    resets_max_daily: TOURNAMENT_RESET_MAX_DAILY,
    weekly_resets_used: weeklyResetsUsed,
    weekly_resets_max: TOURNAMENT_RESET_MAX_WEEKLY,
    weekly_reset_key: weekKey,
    best_stage: bestStageAllTime,
    today_best_stage: todayBestStage,
    max_stage: TOURNAMENT_MAX_STAGE,
    lt_cap_per_run: TOURNAMENT_LT_HARD_CAP,
    active_run_stage: activeStage,
    active_run: activeRunRow
      ? {
          run_id: String(activeRunRow.run_id),
          status: String(activeRunRow.status || 'active'),
          current_stage: activeStage,
          max_stage: TOURNAMENT_MAX_STAGE,
          party_size: Math.max(1, Math.floor(Number(activeRunRow.party_size || 1))),
          leader_user_id: activeRunRow.leader_user_id || null,
          started_date: activeRunRow.started_date || null,
          stage_deadline_at: activeRunRow.stage_deadline_at || null,
          deadline_remaining_ms: deadlineRemainingMs,
          picked_pet_type: pickedType,
          picked_pet_name: pickedMeta?.pet_name || pickedType || null,
          auto_pick_streak: Math.max(0, Math.floor(Number(myPart?.auto_pick_streak || 0))),
          frozen_reward_stage: myPart?.frozen_reward_stage !== null && myPart?.frozen_reward_stage !== undefined
            ? Number(myPart.frozen_reward_stage)
            : null,
          total_damage_dealt: Math.max(0, Number(myPart?.total_damage_dealt || 0)),
        }
      : null,
  };
}

function buildAlerts({ farm, alchemy, explorer, quanli, fishing, activePet, effectiveDiscontent = 0, discontentFrozen = false }) {
  const alerts = [];

  for (const p of farm.plots || []) {
    if (p.computed_status === 'wilted') {
      alerts.push({
        level: 'danger',
        system: 'farm',
        title: `Ô Nông Trại #${p.slot_index} đã héo`,
        detail: `${p.seed_name || 'Cây/Trứng'} tại ${p.plot_label} đã quá hạn chăm sóc.`,
      });
    } else if (p.computed_status === 'ready') {
      alerts.push({
        level: 'info',
        system: 'farm',
        title: `Ô Nông Trại #${p.slot_index} sẵn sàng thu hoạch`,
        detail: `${p.seed_name || 'Nông sản'} tại ${p.plot_label} đã chín muồi.`,
      });
    } else if (p.needs_care) {
      alerts.push({
        level: 'warn',
        system: 'farm',
        title: `Ô Nông Trại #${p.slot_index} cần chăm sóc`,
        detail: `${p.seed_name || 'Ô trồng'} cần tưới nước / cho ăn ngay.`,
      });
    }
  }

  for (const f of alchemy.furnaces || []) {
    if (f.computed_status === 'exploded') {
      alerts.push({
        level: 'danger',
        system: 'alchemy',
        title: `Lò Luyện Đan #${f.slot_index} đã nổ`,
        detail: `Cần chờ hết khóa hoặc dùng /luyendan để sửa lò.`,
      });
    } else if (f.computed_status === 'burned') {
      alerts.push({
        level: 'danger',
        system: 'alchemy',
        title: `Lò #${f.slot_index} bị cháy phế đan`,
        detail: `${f.recipe_name || 'Mẻ đan'} đã quá hạn ân hạn.`,
      });
    } else if (f.nearing_explode) {
      const minsLeft = Math.max(1, Math.ceil((f.ms_to_explode || 0) / 60_000));
      alerts.push({
        level: 'danger',
        system: 'alchemy',
        title: `Lò #${f.slot_index} sắp cháy nổ (${minsLeft}p)`,
        detail: `${f.recipe_name || 'Mẻ đan'} sắp hết ân hạn${f.protected_this_cycle ? '' : ' (chưa có Hộ Lò)'}.`,
      });
    } else if (f.computed_status === 'ready') {
      alerts.push({
        level: 'info',
        system: 'alchemy',
        title: `Lò #${f.slot_index} đã chín`,
        detail: `${f.recipe_name || 'Đan dược'} đã hoàn tất, vào thu hoạch ngay.`,
      });
    } else if (f.computed_status === 'brewing' && !f.protected_this_cycle) {
      alerts.push({
        level: 'warn',
        system: 'alchemy',
        title: `Lò #${f.slot_index} đang nấu chưa có bảo vệ`,
        detail: `${f.recipe_name || 'Mẻ đan'} chưa bật Hộ Lò chu kỳ này.`,
      });
    }
  }

  for (const exp of explorer.active_expeditions || []) {
    if (exp.completed) {
      alerts.push({
        level: 'info',
        system: 'explorer',
        title: `Chuyến thám hiểm ${exp.map_name} đã hoàn tất`,
        detail: `Dùng /explorer để nhận thưởng và giải phóng Linh Thú.`,
      });
    }
  }

  for (const s of quanli.shops || []) {
    if (s.condition_pct <= 50) {
      alerts.push({
        level: s.condition_pct <= 15 ? 'danger' : 'warn',
        system: 'quanli',
        title: `Quán #${s.slot_index} (${s.shop_name}) xuống cấp (${s.condition_pct}%)`,
        detail: `Độ bền còn ${s.condition_pct}%, cần bảo trì để tránh giảm danh tiếng.`,
      });
    }
    if (s.supply_expired) {
      alerts.push({
        level: 'warn',
        system: 'quanli',
        title: `Quán #${s.slot_index} (${s.shop_name}) hết hạn Tiếp Tế`,
        detail: `Gói Tiếp Tế đã hết hạn, hãy nạp lại tại /quanli.`,
      });
    }
    if (s.cap_fill_pct >= 90) {
      alerts.push({
        level: 'warn',
        system: 'quanli',
        title: `Quán #${s.slot_index} (${s.shop_name}) gần đầy trần (${s.cap_fill_pct}%)`,
        detail: `Đã tích lũy ~${Math.round(s.projected_stored_lt).toLocaleString('vi-VN')} LT (${s.elapsed_hours}/${s.cap_hours}h).`,
      });
    }
  }

  if (activePet && !discontentFrozen && effectiveDiscontent >= 70) {
    alerts.push({
      level: effectiveDiscontent >= 90 ? 'danger' : 'warn',
      system: 'pet',
      title: `${activePet.pet_name || activePet.pet_type} đang khó chịu (${effectiveDiscontent}%)`,
      detail: `Độ khó chịu đạt ${effectiveDiscontent}%, hãy nạp Ví Tiêu Vặt hoặc tương tác tại /pet & /quanli.`,
    });
  }

  for (const tr of fishing?.active_traps || []) {
    if (tr.ready) {
      alerts.push({
        level: 'info',
        system: 'fishing',
        title: `Ngư Lung #${tr.trap_index} tại ${tr.ground_name} đã đầy cá`,
        detail: `Dùng /cauca để thu mẻ cá tự động 6h.`,
      });
    }
  }

  for (const sl of fishing?.pond?.slots || []) {
    if (!sl.unlocked) continue;
    if (sl.just_died) {
      alerts.push({
        level: 'danger',
        system: 'fishing',
        title: `Linh Ngư Trì Ô #${sl.slot_index} (${sl.last_death?.fish_name || 'Cá nuôi'}) đã chết đói`,
        detail: `Ô cá bỏ đói quá 48h khiến độ Thích Nghi về 0% (Linh Ngư Trì không hỗ trợ Nghỉ Phép). Vào /cauca thả giống lại.`,
      });
      continue;
    }
    if (!sl.fish_id) continue;
    if (sl.starved_hours > 0) {
      if (sl.starved_hours >= POND_STARVE_GRACE_HOURS) {
        alerts.push({
          level: 'danger',
          system: 'fishing',
          title: `Linh Ngư Trì Ô #${sl.slot_index} (${sl.fish_name}) đang chết dần (${sl.starved_hours.toFixed(1)}h đói)`,
          detail: `Đã quá 48h bỏ đói, bị trừ -25%/ngày Thích Nghi (còn ${Math.round(sl.acclimation_pct)}%) và sẽ chết sạch ô ở 0%. Cho ăn ngay tại /cauca!`,
        });
      } else if (sl.starved_hours >= 24) {
        alerts.push({
          level: 'danger',
          system: 'fishing',
          title: `Linh Ngư Trì Ô #${sl.slot_index} (${sl.fish_name}) bỏ đói ${sl.starved_hours.toFixed(1)}h`,
          detail: `Sắp chạm ngưỡng 48h (-25%/ngày Thích Nghi dẫn tới chết cá, không hỗ trợ Nghỉ Phép). Vào /cauca rải thức ăn ngay!`,
        });
      } else {
        alerts.push({
          level: 'warn',
          system: 'fishing',
          title: `Linh Ngư Trì Ô #${sl.slot_index} (${sl.fish_name}) hết thức ăn (${sl.starved_hours.toFixed(1)}h)`,
          detail: `Ô đã tạm ngưng sinh sản; quá 48h sẽ giảm -25%/ngày Thích Nghi -> chết cá. Hãy cho ăn tại /cauca.`,
        });
      }
    }
    if (sl.offspring_qty >= POND_MAX_OFFSPRING_PER_SLOT) {
      alerts.push({
        level: 'info',
        system: 'fishing',
        title: `Linh Ngư Trì Ô #${sl.slot_index} (${sl.fish_name}) đã đầy cá con (${sl.offspring_qty}/${POND_MAX_OFFSPRING_PER_SLOT})`,
        detail: `Đã đầy trần ${POND_MAX_OFFSPRING_PER_SLOT} cá con${sl.shimmer_offspring_qty > 0 ? ` (${sl.shimmer_offspring_qty} Ánh Kim)` : ''}. Vào /cauca thu hoạch và đổi tại /exchange fish.`,
      });
    }
  }

  return alerts;
}

function buildCodexSection({ user, petRows, itemRows, domainRows, frameRows, roleRows, inventoryRows, fishDexMap = {}, now }) {
  const nowMs = now.getTime();
  const petsOwnedMap = {};
  for (const p of petRows || []) {
    const key = String(p.pet_type || '').trim();
    if (!key) continue;
    const prev = petsOwnedMap[key];
    const isHnOwned = Boolean(prev?.is_hon_nguyen || p.is_hon_nguyen || p.hon_nguyen_at);
    petsOwnedMap[key] = {
      owned: true,
      is_evolved: Boolean(prev?.is_evolved || p.is_evolved),
      is_hon_nguyen: isHnOwned,
      hon_nguyen_icon_url: isHnOwned ? getHonNguyenPortraitUrl(key) : null,
      max_level: Math.max(prev?.max_level || 0, Number(p.level || 1)),
      max_stars: Math.max(prev?.max_stars || 0, Number(p.star || 1)),
    };
  }

  const equipOwnedMap = {};
  for (const it of itemRows || []) {
    const key = String(it.item_id || '').trim();
    if (!key) continue;
    const prev = equipOwnedMap[key];
    const qty = Math.max(1, Number(it.quantity ?? 1));
    equipOwnedMap[key] = {
      owned: true,
      quantity: (prev?.quantity || 0) + qty,
      is_evolved: Boolean(prev?.is_evolved || it.is_evolved),
      best_grade: pickHigherGrade(prev?.best_grade, it.enchant_grade || 'D'),
    };
  }

  const domainsOwnedMap = {};
  for (const d of domainRows || []) {
    const key = String(d.entity_id || d.domain_id || '').trim();
    if (!key) continue;
    domainsOwnedMap[key] = {
      owned: true,
      entity_kind: d.entity_kind || (DOMAIN_BY_ID[key] ? 'domain' : DIVINE_SENSE_BY_ID[key] ? 'sense' : 'realm'),
    };
  }

  const frameSet = new Set();
  if (user) {
    frameSet.add('default');
    const equippedFrameId = String(user.avatar_frame || '').trim();
    if (equippedFrameId && (AVATAR_FRAME_BY_ID[equippedFrameId] || equippedFrameId === 'celestial_fox_gold')) {
      frameSet.add(equippedFrameId);
    }
  }
  for (const f of frameRows || []) {
    const fid = String(f.frame_id || '').trim();
    if (fid) frameSet.add(fid);
  }
  let hasLegacyToken = false;
  for (const inv of inventoryRows || []) {
    if (Number(inv?.quantity || 0) <= 0) continue;
    const itemId = String(inv.item_id || '').trim();
    if (!itemId) continue;
    if (itemId === 'frame_unlock_token') {
      hasLegacyToken = true;
    } else if (itemId.startsWith('frame_')) {
      const stripped = itemId.slice(6);
      if (AVATAR_FRAME_BY_ID[itemId]) frameSet.add(itemId);
      else if (AVATAR_FRAME_BY_ID[stripped]) frameSet.add(stripped);
    }
  }
  if (hasLegacyToken) {
    for (const lf of LEGACY_GRANTED_FRAMES) frameSet.add(lf);
  }
  const frames = [...frameSet];

  const roleSet = new Set();
  for (const r of roleRows || []) {
    const rid = String(r.role_id || '').trim();
    if (!rid) continue;
    const active = Boolean(r.is_permanent) || !r.expires_at || new Date(r.expires_at).getTime() > nowMs;
    if (active) roleSet.add(rid);
  }
  const roles = [...roleSet];

  const validDomainIds = new Set([
    ...DOMAIN_CATALOG.map((d) => d.domain_id),
    ...DIVINE_SENSE_CATALOG.map((s) => s.sense_id),
    ...DIVINE_REALM_CATALOG.map((r) => r.realm_id),
  ]);
  const validFrameIds = new Set(AVATAR_FRAMES.map((f) => f.frame_id));
  const validRoleIds = new Set(GACHA_ROLE_CATALOG.map((r) => r.role_id));

  const petOwnedCount = Object.keys(petsOwnedMap).filter((k) => Boolean(PET_BY_TYPE[k])).length;
  const equipOwnedCount = Object.keys(equipOwnedMap).filter((k) => Boolean(EQUIPMENT_BY_ID[k])).length;
  const domainOwnedCount = Object.keys(domainsOwnedMap).filter((k) => validDomainIds.has(k)).length;
  const frameOwnedCount = frames.filter((k) => validFrameIds.has(k)).length;
  const roleOwnedCount = roles.filter((k) => validRoleIds.has(k)).length;
  const fishOwnedCount = Object.keys(fishDexMap || {}).filter((k) => Boolean(FISH_BY_ID[k])).length;

  const totalPets = PET_CATALOG.length;
  const totalEquip = EQUIPMENT_CATALOG.length;
  const totalDomains = DOMAIN_CATALOG.length + DIVINE_SENSE_CATALOG.length + DIVINE_REALM_CATALOG.length;
  const totalFrames = AVATAR_FRAMES.length;
  const totalRoles = GACHA_ROLE_CATALOG.length;
  const totalFish = FISH_CATALOG.length;

  const overallOwned = petOwnedCount + equipOwnedCount + domainOwnedCount + frameOwnedCount + roleOwnedCount + fishOwnedCount;
  const overallTotal = totalPets + totalEquip + totalDomains + totalFrames + totalRoles + totalFish;

  return {
    owned: {
      pets: petsOwnedMap,
      equipment: equipOwnedMap,
      domains: domainsOwnedMap,
      frames,
      roles,
      fish: fishDexMap || {},
    },
    index_stats: {
      pets: { owned: petOwnedCount, total: totalPets, pct: roundPct(petOwnedCount, totalPets) },
      equipment: { owned: equipOwnedCount, total: totalEquip, pct: roundPct(equipOwnedCount, totalEquip) },
      domains: { owned: domainOwnedCount, total: totalDomains, pct: roundPct(domainOwnedCount, totalDomains) },
      frames: { owned: frameOwnedCount, total: totalFrames, pct: roundPct(frameOwnedCount, totalFrames) },
      roles: { owned: roleOwnedCount, total: totalRoles, pct: roundPct(roleOwnedCount, totalRoles) },
      fish: { owned: fishOwnedCount, total: totalFish, pct: roundPct(fishOwnedCount, totalFish) },
      overall: { owned: overallOwned, total: overallTotal, pct: roundPct(overallOwned, overallTotal) },
    },
  };
}

function getElementFitMultiplier(entityElement, counterSet, avoidSet) {
  if (!entityElement) return 1.0;
  if (counterSet.has(entityElement)) return 1.25;
  if (avoidSet.has(entityElement)) return 0.70;
  return 1.0;
}

function getDomainFitMultiplier(domainCatalogEntry, counterSet, avoidSet) {
  const mapped = DOMAIN_TO_PET_ELEMENTS[String(domainCatalogEntry?.element || '').trim()] || [];
  if (mapped.some((el) => counterSet.has(el))) return 1.25;
  if (mapped.length > 0 && mapped.every((el) => avoidSet.has(el))) return 0.70;
  return 1.0;
}

const EXACT_ELEMENT_COUNTERS = Object.freeze({
  Kim: { beats: ['Mộc'], weakTo: ['Hỏa', 'Lôi'] },
  Mộc: { beats: ['Thổ'], weakTo: ['Kim'] },
  Thổ: { beats: ['Thủy'], weakTo: ['Mộc'] },
  Thủy: { beats: ['Hỏa'], weakTo: ['Thổ', 'Lôi'] },
  Hỏa: { beats: ['Kim'], weakTo: ['Thủy'] },
  Lôi: { beats: ['Thủy', 'Kim'], weakTo: [] },
  Quang: { beats: ['Ám'], weakTo: ['Ám'] },
  Ám: { beats: ['Quang'], weakTo: ['Quang'] },
});

const ARCHETYPE_COUNTER_HAX_REGEXES = Object.freeze({
  loi_toc_pha_tran: [/miễn.*choáng|kháng.*choáng|kháng.*khống chế|miễn.*khống chế/i, /giảm.*sát thương|khiên|hộ thể/i, /hồi.*máu|hồi.*hp|sinh lực/i],
  tho_kim_phan_don: [/xuyên.*def|xuyên.*giáp|phá.*giáp/i, /sát thương chuẩn|true/i, /kháng.*phản|hút.*máu|kháng.*dot/i],
  hoa_doc_cam_hoi: [/thanh tẩy|xóa.*debuff|giải.*hiệu ứng/i, /kháng.*dot|kháng.*đốt|kháng.*độc/i, /khiên|hộ thể/i],
  bang_thuy_khong_che: [/miễn.*khống chế|kháng.*đóng băng|thanh tẩy|giải/i, /tăng.*spd|cướp.*spd|đoạt.*tốc/i],
  quang_am_thanh_tay: [/bất tử|diệt thần|chống.*tái sinh|tuyệt diệt/i, /giảm.*hồi máu|cấm.*hồi|đoạn hồi/i, /bạo kích|kết liễu/i],
  hu_khong_xuyen_khien: [/tất trúng|chính xác|không thể né/i, /hồi.*máu|hút.*máu|hồi phục/i, /cướp.*spd|đoạt.*tốc/i],
  hon_don_dao_ap: [/kháng.*chuẩn|kháng.*sát thương chuẩn/i, /bất tử|hộ mệnh|khiên/i, /đạo áp|hỗn độn|xuyên.*giáp/i],
  moc_doc_hoi_sinh: [/giảm.*hồi máu|cấm.*hồi|đoạn hồi/i, /kháng.*dot|kháng.*độc|thanh tẩy/i, /kết liễu|bạo kích/i],
  kiem_vuc_bao_kich: [/kháng.*bạo|giảm.*bạo|giảm.*atk/i, /phản.*đòn|phản.*trảm|khiên/i, /giảm.*sát thương/i],
  thien_dao_chung_cuc: [/bất tử|diệt thần/i, /thanh tẩy|kháng.*dot/i, /xuyên.*giáp|xuyên.*khiên|kháng.*chuẩn/i],
});

function computeExactElementFit(entityElement, bossElement) {
  const el = String(entityElement || '').trim();
  const boss = String(bossElement || '').trim();
  if (!el || !boss) return 1.0;
  if (el === 'Hỗn Độn' || el === 'Hư Không') return 1.20;
  if (boss === 'Hỗn Độn' || boss === 'Hư Không') return el === 'Quang' || el === 'Thổ' ? 1.08 : 1.0;
  const spec = EXACT_ELEMENT_COUNTERS[el];
  if (!spec) return 1.0;
  if (spec.beats.includes(boss)) return el === 'Lôi' ? 1.30 : 1.26;
  if (spec.weakTo.includes(boss)) return 0.72;
  return 1.0;
}

function computeExactDomainFit(domainEntry, bossElement) {
  const mapped = DOMAIN_TO_PET_ELEMENTS[String(domainEntry?.element || '').trim()] || [];
  if (!mapped.length || !bossElement) return 1.0;
  let best = 0;
  let allWeak = true;
  for (const el of mapped) {
    const mult = computeExactElementFit(el, bossElement);
    if (mult > best) best = mult;
    if (mult >= 0.9) allWeak = false;
  }
  if (best > 1.05) return best;
  if (allWeak) return 0.72;
  return 1.0;
}

function scoreHaxCounterFit(haxText, archetypeId) {
  const patterns = ARCHETYPE_COUNTER_HAX_REGEXES[archetypeId];
  if (!patterns || !haxText) return { mult: 1.0, hits: 0 };
  let hits = 0;
  for (const re of patterns) {
    if (re.test(haxText)) hits += 1;
  }
  if (hits >= 2) return { mult: 1.18, hits };
  if (hits === 1) return { mult: 1.10, hits };
  return { mult: 1.0, hits: 0 };
}

function describeElementMatchup(petElement, bossElement, counterSet) {
  const el = String(petElement || '').trim();
  if (!el) return 'Phối đội hình tiêu chuẩn';
  if (el === 'Hỗn Độn' || el === 'Hư Không') return 'Dị tố Hỗn Độn (x1.20 & xuyên 60% DEF)';
  if (bossElement) {
    const mult = computeExactElementFit(el, bossElement);
    if (mult >= 1.28) return `Khắc trực tiếp Hệ ${bossElement} (+30% ST)`;
    if (mult >= 1.20) return `Khắc trực tiếp Hệ ${bossElement} (+25% ST)`;
    if (mult <= 0.75) return `Lệch hệ ${bossElement} (bù bằng bậc/chỉ số)`;
    return `Kèo cân hệ với ${bossElement}`;
  }
  if (counterSet?.has(el)) return `Khắc hệ mục tiêu (${el})`;
  return 'Tối ưu lực chiến tổng';
}

function formatSetBonusSummary(setEval) {
  if (!setEval?.active) return 'Phối đồ rời ưu tiên bậc/chỉ số cao';
  const bits = [`+${setEval.statBonusPct}% chỉ số`];
  if (setEval.defPiercePct > 0) bits.push(`+${setEval.defPiercePct}% xuyên giáp`);
  if (setEval.bonusStartingLinhMach > 0) bits.push(`+${setEval.bonusStartingLinhMach} Linh Mạch`);
  return `${setEval.label} (${bits.join(', ')})`;
}

export function buildTowerAdvisor({
  petRows,
  itemRows,
  domainRows,
  towerFloor = 0,
  userPowerScore = 0,
  busyPetIds = null,
  busyEquipIds = null,
  busyDomainIds = null,
} = {}, options = {}) {
  const busyPetSet = busyPetIds instanceof Set ? busyPetIds : new Set(Array.isArray(busyPetIds) ? busyPetIds.map(String) : []);
  const busyEquipSet = busyEquipIds instanceof Set ? busyEquipIds : new Set(Array.isArray(busyEquipIds) ? busyEquipIds.map(String) : []);
  const busyDomainSet = busyDomainIds instanceof Set ? busyDomainIds : new Set(Array.isArray(busyDomainIds) ? busyDomainIds.map(String) : []);

  const enrichedPets = (petRows || [])
    .filter((p) => p && Number(p.quantity ?? 1) > 0)
    .map((p) => {
      const meta = PET_BY_TYPE[p.pet_type] || {};
      const isHn = Boolean(p.is_hon_nguyen || p.hon_nguyen_at);
      const isEvo = Boolean(p.is_evolved);
      const isUnique = Boolean(p.is_unique ?? meta.is_unique);
      const isFuyumi = p.pet_type === 'cuu_vi_hong_ho' || Boolean(meta.is_exclusive_fuyumi);
      const evoDef = isEvo ? (isFuyumi ? FUYUMI_SUPREME_EVOLUTION : (ALL_PET_EVOLUTIONS[p.pet_type] || null)) : null;
      const hnDef = isHn ? (ALL_V20_HON_NGUYEN_BY_PET[p.pet_type] || null) : null;
      const rk = isHn
        ? 'hon_nguyen'
        : (isFuyumi || meta.rarity_key === 'supreme')
          ? 'supreme'
          : isEvo
            ? 'evolved_supreme'
            : isUnique
              ? 'unique_supreme'
              : (meta.rarity_key || p.rarity_key || 'common');
      const st = String(p.status || 'ready').toLowerCase();
      const isBusy = st === 'exploring' || st === 'injured' || busyPetSet.has(String(p.pet_id));
      const haxText = [
        meta.hax_skill,
        meta.hax_description,
        evoDef?.ultimate_name,
        evoDef?.ultimate_description,
        hnDef?.genesis_name,
        hnDef?.genesis_description,
      ].filter(Boolean).join(' ');
      return {
        pet_id: p.pet_id,
        pet_type: p.pet_type,
        pet_name: p.pet_name || hnDef?.hon_nguyen_name || evoDef?.evolved_name || meta.pet_name || p.pet_type,
        element: p.element || meta.element || 'Kim',
        rarity_key: rk,
        level: Number(p.level || 1),
        star: Number(p.star || 1),
        enchant_grade: normalizeEnchantGrade(p.enchant_grade || 'D'),
        power_score: Number(p.power_score || meta.base_power || 0),
        is_unique: isUnique,
        is_evolved: isEvo,
        is_hon_nguyen: isHn,
        hon_nguyen_icon_url: isHn ? getHonNguyenPortraitUrl(p.pet_type) : null,
        is_busy: isBusy,
        _hax_text: haxText,
      };
    });

  const enrichedItems = (itemRows || [])
    .filter((row) => row && Number(row.quantity ?? 1) > 0)
    .map((row) => {
      const meta = EQUIPMENT_BY_ID[row.item_id] || {};
      const grade = normalizeEnchantGrade(row.enchant_grade || 'D');
      const isSignature = Boolean(meta.is_signature || row.is_signature || isSignatureRelicItem(row.item_id));
      const sigStage = isSignature ? normalizeSignatureStage(row.signature_stage ?? 1) : 0;
      const sigRefine = isSignature ? normalizeSignatureRefine(row.signature_refine ?? 1) : 0;
      const isEvolved = !isSignature && Boolean(row.is_evolved);
      const evoDef = isEvolved ? (ALL_EQUIP_EVOLUTIONS[row.item_id] || null) : null;
      const isUnique = Boolean(meta.is_unique);
      const rk = isSignature
        ? 'cuu_cuc'
        : evoDef
          ? 'evolved_supreme'
          : isUnique
            ? 'unique_supreme'
            : (meta.rarity_key || 'common');
      const isBusy = busyEquipSet.has(String(row.item_id)) && Number(row.quantity ?? 1) <= 1;
      const sigUlt = isSignature ? getSignatureRelicUltimateForStage(row.item_id, sigStage, false) : null;
      const sigGen = isSignature ? getSignatureRelicGenesisForStage(row.item_id, sigStage, false) : null;
      const haxText = [
        meta.hax_skill,
        meta.hax_description,
        evoDef?.hax_skill,
        evoDef?.hax_description,
        evoDef?.ultimate_name,
        evoDef?.ultimate_description,
        sigUlt?.name,
        sigUlt?.description || sigUlt?.desc,
        sigGen?.name,
        sigGen?.description || sigGen?.desc,
      ].filter(Boolean).join(' ');
      return {
        item_id: row.item_id,
        item_name: evoDef?.evolved_name || meta.item_name || row.item_id,
        item_type: meta.item_type || row.slot || 'weapon',
        element: meta.element || 'Kim',
        rarity_key: rk,
        is_unique: isUnique,
        is_evolved: isEvolved,
        is_signature: isSignature,
        signature_pet_type: meta.signature_pet_type || null,
        signature_stage: isSignature ? sigStage : undefined,
        signature_refine: isSignature ? sigRefine : undefined,
        enchant_grade: grade,
        grade_rank: GRADE_ORDER.indexOf(grade),
        is_busy: isBusy,
        _hax_text: haxText,
      };
    });

  const enrichedDomains = (domainRows || [])
    .filter((row) => row && Number(row.quantity ?? 1) > 0)
    .map((row) => {
      const id = row.entity_id || row.domain_id;
      const kind = row.entity_kind || (DOMAIN_BY_ID[id] ? 'domain' : DIVINE_SENSE_BY_ID[id] ? 'sense' : 'realm');
      const meta = kind === 'domain' ? DOMAIN_BY_ID[id] : kind === 'sense' ? DIVINE_SENSE_BY_ID[id] : DIVINE_REALM_BY_ID[id];
      const isUnique = Boolean(meta?.is_unique);
      const isFuyumi = Boolean(meta?.is_exclusive_fuyumi);
      const isBusy = busyDomainSet.has(String(id)) && Number(row.quantity ?? 1) <= 1;
      const haxText = [meta?.hax_skill, meta?.hax_description, meta?.effect, meta?.description].filter(Boolean).join(' ');
      return {
        entity_id: id,
        entity_kind: kind,
        name: meta?.name || id,
        element: meta?.element || '',
        rarity_key: isFuyumi ? 'supreme' : (isUnique ? 'unique_supreme' : (meta?.rarity_key || 'common')),
        is_unique: isUnique,
        is_exclusive_fuyumi: isFuyumi,
        is_busy: isBusy,
        _hax_text: haxText,
      };
    });

  const stripInternal = (obj) => {
    if (!obj) return null;
    const { _hax_text, ...pub } = obj;
    return pub;
  };

  const getPool = (list, filterFn) => {
    const all = filterFn ? list.filter(filterFn) : list;
    const ready = all.filter((x) => !x.is_busy);
    return ready.length > 0 ? ready : all;
  };

  const scoreSinglePet = (p, { bossElement, counterSet, avoidSet, archetypeId }) => {
    const tierRank = RARITY_ORDER[p.rarity_key] || 1;
    const gradeMult = getEnchantMultiplier(p.enchant_grade);
    const baseScore = (
      tierRank * 100_000
      + p.level * 1_000
      + p.star * 500
      + p.power_score
    ) * gradeMult;
    const elMult = bossElement
      ? computeExactElementFit(p.element, bossElement)
      : getElementFitMultiplier(p.element, counterSet, avoidSet);
    const hax = scoreHaxCounterFit(p._hax_text, archetypeId);
    return { score: baseScore * elMult * hax.mult, haxHits: hax.hits };
  };

  const scoreSingleItem = (it, { bossElement, counterSet, avoidSet, archetypeId, petType = null }) => {
    const tierRank = RARITY_ORDER[it.rarity_key] || 1;
    const isSig = Boolean(it.is_signature || it.rarity_key === 'cuu_cuc');
    const stageBonus = isSig ? (Number(it.signature_stage || 1) * 12_000) : 0;
    const refineBonus = isSig ? (Number(it.signature_refine || 1) * 3_500) : 0;
    const ownerAdj = isSig && petType
      ? (it.signature_pet_type === petType ? 50_000 : -35_000)
      : 0;
    const baseScore = (
      tierRank * 10_000
      + (it.is_evolved ? 40_000 : 0)
      + (it.is_unique ? 15_000 : 0)
      + it.grade_rank * 2_500
      + stageBonus
      + refineBonus
      + ownerAdj
    );
    const elMult = bossElement
      ? computeExactElementFit(it.element, bossElement)
      : getElementFitMultiplier(it.element, counterSet, avoidSet);
    const hax = scoreHaxCounterFit(it._hax_text, archetypeId);
    return { score: baseScore * elMult * hax.mult, haxHits: hax.hits };
  };

  const scoreSingleDomain = (d, { bossElement, counterSet, avoidSet, archetypeId }) => {
    const tierRank = RARITY_ORDER[d.rarity_key] || 1;
    const baseScore = tierRank * 10_000 + (d.is_unique ? 15_000 : 0) + (d.is_exclusive_fuyumi ? 25_000 : 0);
    const elMult = bossElement
      ? computeExactDomainFit(d, bossElement)
      : getDomainFitMultiplier(d, counterSet, avoidSet);
    const hax = scoreHaxCounterFit(d._hax_text, archetypeId);
    return { score: baseScore * elMult * hax.mult, haxHits: hax.hits };
  };

  const pickBestFromPool = (pool, scorer) => {
    if (!pool.length) return null;
    let best = pool[0];
    let bestVal = scorer(pool[0]).score;
    for (let i = 1; i < pool.length; i += 1) {
      const val = scorer(pool[i]).score;
      if (val > bestVal) {
        best = pool[i];
        bestVal = val;
      }
    }
    return best;
  };

  const buildOptimalRecommendation = ({
    bossElement = null,
    counterSet = new Set(),
    avoidSet = new Set(),
    archetypeId = '',
    targetPower = 0,
  }) => {
    const ctx = { bossElement, counterSet, avoidSet, archetypeId };
    const petPool = getPool(enrichedPets);
    const weaponPool = getPool(enrichedItems, (it) => it.item_type === 'weapon');
    const gemPool = getPool(enrichedItems, (it) => it.item_type === 'gem');
    const soulPool = getPool(enrichedItems, (it) => it.item_type === 'soul');
    const domainPool = getPool(enrichedDomains, (d) => d.entity_kind === 'domain');
    const sensePool = getPool(enrichedDomains, (d) => d.entity_kind === 'sense');
    const realmPool = getPool(enrichedDomains, (d) => d.entity_kind === 'realm');

    const bestSense = pickBestFromPool(sensePool, (d) => scoreSingleDomain(d, ctx));
    const bestRealm = pickBestFromPool(realmPool, (d) => scoreSingleDomain(d, ctx));
    const bestWeaponAny = pickBestFromPool(weaponPool, (it) => scoreSingleItem(it, ctx));
    const bestGemAny = pickBestFromPool(gemPool, (it) => scoreSingleItem(it, ctx));
    const bestSoulAny = pickBestFromPool(soulPool, (it) => scoreSingleItem(it, ctx));
    const bestDomainAny = pickBestFromPool(domainPool, (d) => scoreSingleDomain(d, ctx));

    if (!petPool.length) {
      return {
        pet: null,
        weapon: stripInternal(bestWeaponAny),
        gem: stripInternal(bestGemAny),
        soul: stripInternal(bestSoulAny),
        domain: stripInternal(bestDomainAny),
        sense: stripInternal(bestSense),
        realm: stripInternal(bestRealm),
        set_bonus_label: 'Chưa có Linh Thú phù hợp',
        set_bonus_pct: 0,
        element_matchup_label: 'Chưa có Linh Thú',
        hax_counter_hits: 0,
        readiness_label: null,
        has_busy_fallback: false,
      };
    }

    // Evaluate top 6 candidate Pets under (A) Best-per-slot, (B) Full Pet-Element Synergy, and (C) Best-Weapon + Element-Matched Support
    const rankedPets = petPool
      .map((p) => ({ pet: p, scored: scoreSinglePet(p, ctx) }))
      .sort((a, b) => b.scored.score - a.scored.score)
      .slice(0, 6);

    const evaluateCandidate = (pet, weapon, gem, soul, domain) => {
      const petCtx = { ...ctx, petType: pet?.pet_type || null };
      const petRes = scoreSinglePet(pet, ctx);
      const wRes = weapon ? scoreSingleItem(weapon, petCtx) : { score: 0, haxHits: 0 };
      const gRes = gem ? scoreSingleItem(gem, petCtx) : { score: 0, haxHits: 0 };
      const sRes = soul ? scoreSingleItem(soul, petCtx) : { score: 0, haxHits: 0 };
      const dRes = domain ? scoreSingleDomain(domain, ctx) : { score: 0, haxHits: 0 };
      const seRes = bestSense ? scoreSingleDomain(bestSense, ctx) : { score: 0, haxHits: 0 };
      const rRes = bestRealm ? scoreSingleDomain(bestRealm, ctx) : { score: 0, haxHits: 0 };
      const setEval = evaluateSetBonus({
        pet,
        equipment: { weapon, gem, soul },
        domainLoadout: { domain },
      });
      const setMult = setEval.active
        ? (1 + (setEval.statBonusPct || 0) / 100 + (setEval.defPiercePct || 0) * 0.008 + (setEval.bonusStartingLinhMach || 0) * 0.04)
        : 1.0;
      const totalRaw = petRes.score + wRes.score + gRes.score + sRes.score + dRes.score + seRes.score + rRes.score;
      const totalHaxHits = petRes.haxHits + wRes.haxHits + gRes.haxHits + sRes.haxHits + dRes.haxHits + seRes.haxHits + rRes.haxHits;
      return {
        pet,
        weapon,
        gem,
        soul,
        domain,
        sense: bestSense,
        realm: bestRealm,
        setEval,
        totalScore: totalRaw * setMult,
        totalHaxHits,
      };
    };

    let winner = null;
    for (const { pet } of rankedPets) {
      const el = pet.element;
      const petCtx = { ...ctx, petType: pet.pet_type || null };
      const bestWeaponForPet = pickBestFromPool(weaponPool, (it) => scoreSingleItem(it, petCtx)) || bestWeaponAny;
      const bestGemForPet = pickBestFromPool(gemPool, (it) => scoreSingleItem(it, petCtx)) || bestGemAny;
      const bestSoulForPet = pickBestFromPool(soulPool, (it) => scoreSingleItem(it, petCtx)) || bestSoulAny;
      const matchedWeapon = pickBestFromPool(weaponPool.filter((it) => it.element === el), (it) => scoreSingleItem(it, petCtx)) || bestWeaponForPet;
      const matchedGem = pickBestFromPool(gemPool.filter((it) => it.element === el), (it) => scoreSingleItem(it, petCtx)) || bestGemForPet;
      const matchedSoul = pickBestFromPool(soulPool.filter((it) => it.element === el), (it) => scoreSingleItem(it, petCtx)) || bestSoulForPet;
      const matchedDomain = pickBestFromPool(domainPool.filter((d) => doesDomainMatchElement(d, el)), (d) => scoreSingleDomain(d, ctx)) || bestDomainAny;

      const variants = [
        evaluateCandidate(pet, bestWeaponForPet, bestGemForPet, bestSoulForPet, bestDomainAny),
        evaluateCandidate(pet, matchedWeapon, matchedGem, matchedSoul, matchedDomain),
        evaluateCandidate(pet, bestWeaponForPet, matchedGem, matchedSoul, matchedDomain),
      ];
      for (const cand of variants) {
        if (!winner || cand.totalScore > winner.totalScore) {
          winner = cand;
        }
      }
    }

    const chosenPieces = [winner.pet, winner.weapon, winner.gem, winner.soul, winner.domain, winner.sense, winner.realm].filter(Boolean);
    const hasBusyFallback = chosenPieces.some((x) => Boolean(x.is_busy));

    let readinessLabel = null;
    if (targetPower > 0 && userPowerScore > 0) {
      const ratio = userPowerScore / targetPower;
      if (ratio >= 1.05) readinessLabel = 'Áp đảo (Tỉ lệ thắng cao)';
      else if (ratio >= 0.82) readinessLabel = 'Khả thi (Đủ lực vượt tầng)';
      else if (ratio >= 0.65) readinessLabel = 'Cân não (Nhờ khắc hệ/HAX)';
      else readinessLabel = 'Thiếu lực (Nên dợt /testbuild)';
    }

    return {
      pet: stripInternal(winner.pet),
      weapon: stripInternal(winner.weapon),
      gem: stripInternal(winner.gem),
      soul: stripInternal(winner.soul),
      domain: stripInternal(winner.domain),
      sense: stripInternal(winner.sense),
      realm: stripInternal(winner.realm),
      set_bonus_label: formatSetBonusSummary(winner.setEval),
      set_bonus_pct: Number(winner.setEval?.statBonusPct || 0),
      element_matchup_label: describeElementMatchup(winner.pet?.element, bossElement, counterSet),
      hax_counter_hits: winner.totalHaxHits,
      readiness_label: readinessLabel,
      has_busy_fallback: hasBusyFallback,
    };
  };

  const allArchetypes = V22_SOLO_TOWER_ARCHETYPES.map((arch) => {
    const counterSet = new Set(arch.counter_elements || []);
    const avoidSet = new Set(arch.avoid_elements || []);
    return {
      ...arch,
      tactic_note: arch.tactic_note || arch.counter_tip || '',
      recommended: buildOptimalRecommendation({
        bossElement: null,
        counterSet,
        avoidSet,
        archetypeId: arch.id,
      }),
    };
  });

  const nextFloor = Number(towerFloor || 0) + 1;
  const nextFloorPreview = (nextFloor >= 501 && nextFloor <= 1000)
    ? getSoloTowerFloorPreview(nextFloor)
    : null;
  const nextFloorRecommended = nextFloorPreview
    ? buildOptimalRecommendation({
      bossElement: nextFloorPreview.element,
      counterSet: new Set(nextFloorPreview.counter_elements || []),
      avoidSet: new Set(nextFloorPreview.avoid_elements || []),
      archetypeId: nextFloorPreview.archetype_id,
      targetPower: Number(nextFloorPreview.target_power || 0),
    })
    : null;

  return {
    floor_range: 'F501-F1000',
    archetype_count: allArchetypes.length,
    archetypes: options?.includeAllArchetypes ? allArchetypes : allArchetypes.slice(0, 6),
    all_archetypes: allArchetypes,
    extended_archetypes: allArchetypes.slice(6),
    next_floor_preview: nextFloorPreview,
    next_floor_recommended: nextFloorRecommended,
  };
}

function computeLivePowerScore({
  user,
  activePet,
  itemRows,
  domainRows,
  roleRows,
  loadoutRows,
  expeditionRows = [],
  effectiveDiscontent,
  discontentFrozen,
  now,
}) {
  if (!activePet) {
    return Number(user?.power_score || 0);
  }
  const catalogPet = PET_BY_TYPE[activePet.pet_type] || {};
  const userLevel = Math.max(1, Number(user?.level || 1));
  const petLevel = Math.max(1, Number(activePet.level || 1));
  const petGrade = normalizeEnchantGrade(activePet.enchant_grade || 'D');
  const petMult = activePet.enchant_applied ? 1.0 : getEnchantMultiplier(petGrade);

  const isEvolved = Boolean(activePet.is_evolved);
  const isHonNguyen = Boolean(activePet.is_hon_nguyen || activePet.hon_nguyen_at);
  const isFuyumiFox = activePet.pet_type === 'cuu_vi_hong_ho';
  const evoEntry = isEvolved
    ? (isFuyumiFox ? FUYUMI_SUPREME_EVOLUTION : (ALL_PET_EVOLUTIONS[activePet.pet_type] || null))
    : null;
  const hnEntry = isHonNguyen ? (ALL_V20_HON_NGUYEN_BY_PET[activePet.pet_type] || null) : null;
  const needEvoScale = Boolean(isEvolved && evoEntry && !activePet.evolved_at && !activePet.evo_stats_applied);
  const hnStatMult = activePet.hn_stat_mult || hnEntry?.stat_mult || evoEntry?.hon_nguyen_stat_mult || null;
  const needHnScale = Boolean(isHonNguyen && hnStatMult && !activePet.hon_nguyen_at && !activePet.hn_stats_applied);

  const hasRawStats = (
    activePet.atk !== undefined
    || activePet.base_atk !== undefined
    || activePet.def !== undefined
    || activePet.base_def !== undefined
    || activePet.spd !== undefined
    || activePet.base_spd !== undefined
  );

  const evoAtkMult = (needEvoScale ? Number(evoEntry?.stat_mult?.atk || 1) : 1) * (needHnScale ? Number(hnStatMult?.atk || 1) : 1);
  const evoDefMult = (needEvoScale ? Number(evoEntry?.stat_mult?.def || 1) : 1) * (needHnScale ? Number(hnStatMult?.def || 1) : 1);
  const evoSpdMult = (needEvoScale ? Number(evoEntry?.stat_mult?.spd || 1) : 1) * (needHnScale ? Number(hnStatMult?.spd || 1) : 1);

  const rawBaseAtk = Math.round(Number(activePet.base_atk ?? activePet.atk ?? catalogPet.base_atk ?? 0) * evoAtkMult);
  const rawBaseDef = Math.round(Number(activePet.base_def ?? activePet.def ?? catalogPet.base_def ?? 0) * evoDefMult);
  const rawBaseSpd = Math.round(Number(activePet.base_spd ?? activePet.spd ?? catalogPet.base_spd ?? 0) * evoSpdMult);

  const baseAtk = Math.round(rawBaseAtk * petMult);
  const baseDef = Math.round(rawBaseDef * petMult);
  const baseSpd = Math.round(rawBaseSpd * petMult);
  const computedBasePower = baseAtk * 3 + baseDef * 2 + baseSpd * 2 + petLevel * 50;

  let basePower;
  if (!hasRawStats && Number(activePet.power_score || 0) > 0) {
    basePower = Number(activePet.power_score);
  } else if (isFuyumiFox && Number(activePet.power_score || 0) > computedBasePower) {
    basePower = Math.round(Number(activePet.power_score) * petMult);
  } else {
    basePower = Math.max(computedBasePower, Number(activePet.power_score || 0));
  }

  const activeSlot = Number(user?.active_loadout_slot || 1);
  const activeLoadout = (loadoutRows || []).find((l) => Number(l.slot_index) === activeSlot) || null;
  const equipBySlot = { weapon: null, gem: null, soul: null };

  const busyEquipIds = new Set();
  const busyDomainIds = new Set();
  for (const exp of expeditionRows || []) {
    for (const eid of Array.isArray(exp?.locked_equip_ids) ? exp.locked_equip_ids : []) {
      busyEquipIds.add(String(eid));
    }
    for (const did of Array.isArray(exp?.locked_domain_ids) ? exp.locked_domain_ids : []) {
      busyDomainIds.add(String(did));
    }
  }
  const isBusyEquip = (row) => busyEquipIds.has(String(row?.item_id)) && Number(row?.quantity ?? 1) <= 1;
  const isBusyDomain = (row) => busyDomainIds.has(String(row?.entity_id || row?.domain_id)) && Number(row?.quantity ?? 1) <= 1;

  const resolveItemSlotKey = (row) => {
    const meta = EQUIPMENT_BY_ID[row.item_id] || {};
    const explicit = String(row.equipped_slot || row.slot || '').toLowerCase().trim();
    if (explicit === 'weapon' || explicit === 'gem' || explicit === 'soul') return explicit;
    const inferred = String(meta.item_type || '').toLowerCase().trim();
    if (inferred === 'weapon' || inferred === 'gem' || inferred === 'soul') return inferred;
    return '';
  };

  // Pass 1: Items explicitly equipped to the active pet
  for (const row of itemRows || []) {
    if (row.is_equipped === false || isBusyEquip(row)) continue;
    if (
      row.equipped_to_pet
      && (String(row.equipped_to_pet) === String(activePet.pet_id) || String(row.equipped_to_pet) === String(activePet.pet_type))
    ) {
      const slotKey = resolveItemSlotKey(row);
      if (slotKey && !equipBySlot[slotKey]) {
        equipBySlot[slotKey] = row;
      }
    }
  }
  // Pass 2: Fallback to rows carrying an active equipped_slot / slot (matches v_user_equipped_items in /profile)
  for (const row of itemRows || []) {
    if (row.is_equipped === false || isBusyEquip(row)) continue;
    const explicitSlot = String(row.equipped_slot || row.slot || '').toLowerCase().trim();
    if (explicitSlot !== 'weapon' && explicitSlot !== 'gem' && explicitSlot !== 'soul') continue;
    if (!equipBySlot[explicitSlot]) {
      equipBySlot[explicitSlot] = row;
    }
  }
  // Pass 3: Fallback to active loadout slot columns
  if (activeLoadout) {
    for (const [slotKey, col] of [['weapon', 'weapon_id'], ['gem', 'gem_id'], ['soul', 'soul_id']]) {
      if (!equipBySlot[slotKey] && activeLoadout[col]) {
        const matchRow = (itemRows || []).find((r) => String(r.item_id) === String(activeLoadout[col]) && !isBusyEquip(r));
        if (matchRow) equipBySlot[slotKey] = matchRow;
      }
    }
  }

  let bonusAtk = 0;
  let bonusDef = 0;
  let bonusSpd = 0;
  let bonusHp = 0;
  const compiledEquip = { weapon: null, gem: null, soul: null };

  for (const slotKey of ['weapon', 'gem', 'soul']) {
    const rawItem = equipBySlot[slotKey];
    if (!rawItem) continue;
    const cat = EQUIPMENT_BY_ID[rawItem.item_id] || {};
    const grade = normalizeEnchantGrade(rawItem.enchant_grade || 'D');
    const mult = rawItem.enchant_applied ? 1.0 : getEnchantMultiplier(grade);
    let atk = 0;
    let def = 0;
    let spd = 0;
    let hp = 0;
    if (cat.is_signature || rawItem.is_signature) {
      const stage = normalizeSignatureStage(rawItem.signature_stage ?? 1);
      const refine = normalizeSignatureRefine(rawItem.signature_refine ?? 1);
      const isOffOwner = Boolean(activePet?.pet_type && isSignatureRelicOffOwner(rawItem.item_id, activePet.pet_type));
      const stageStats = getSignatureRelicStageStats(cat, stage, isOffOwner, refine);
      atk = Math.round(Number(stageStats?.bonus_atk ?? cat.bonus_atk ?? 0) * mult);
      def = Math.round(Number(stageStats?.bonus_def ?? cat.bonus_def ?? 0) * mult);
      spd = Math.round(Number(stageStats?.bonus_spd ?? cat.bonus_spd ?? 0) * mult);
      hp = Math.round(Number(stageStats?.bonus_hp ?? cat.bonus_hp ?? 0) * mult);
    } else {
      const evo = rawItem.is_evolved ? (ALL_EQUIP_EVOLUTIONS[rawItem.item_id] || null) : null;
      const wAtkMult = evo && !rawItem.evo_stats_applied ? Number(evo.stat_mult?.atk || 1) : 1;
      const wDefMult = evo && !rawItem.evo_stats_applied ? Number(evo.stat_mult?.def || 1) : 1;
      const wSpdMult = evo && !rawItem.evo_stats_applied ? Number(evo.stat_mult?.spd || 1) : 1;
      const wHpMult = evo && !rawItem.evo_stats_applied ? Number(evo.stat_mult?.hp || 1) : 1;
      atk = Math.round(Number(rawItem.bonus_atk ?? cat.bonus_atk ?? 0) * wAtkMult * mult);
      def = Math.round(Number(rawItem.bonus_def ?? cat.bonus_def ?? 0) * wDefMult * mult);
      spd = Math.round(Number(rawItem.bonus_spd ?? cat.bonus_spd ?? 0) * wSpdMult * mult);
      hp = Math.round(Number(rawItem.bonus_hp ?? cat.bonus_hp ?? 0) * wHpMult * mult);
    }
    bonusAtk += atk;
    bonusDef += def;
    bonusSpd += spd;
    bonusHp += hp;
    compiledEquip[slotKey] = {
      item_id: rawItem.item_id,
      element: rawItem.element || cat.element,
      rarity_key: rawItem.rarity_key || cat.rarity_key || 'common',
    };
  }

  const equippedDomRows = (domainRows || []).filter((d) => Boolean(d.is_equipped) && !isBusyDomain(d));
  const findDomainEntry = (kind, fallbackId) => {
    const row = equippedDomRows.find((d) => (d.entity_kind || (DOMAIN_BY_ID[d.entity_id] ? 'domain' : DIVINE_SENSE_BY_ID[d.entity_id] ? 'sense' : 'realm')) === kind);
    const fbAllowed = fallbackId && !busyDomainIds.has(String(fallbackId)) ? fallbackId : null;
    const id = row?.entity_id || row?.domain_id || fbAllowed || null;
    if (!id) return null;
    return kind === 'domain' ? DOMAIN_BY_ID[id] : kind === 'sense' ? DIVINE_SENSE_BY_ID[id] : DIVINE_REALM_BY_ID[id];
  };
  const domainLoadout = {
    domain: findDomainEntry('domain', activeLoadout?.domain_id),
    sense: findDomainEntry('sense', activeLoadout?.sense_id),
    realm: findDomainEntry('realm', activeLoadout?.realm_id),
  };

  const setBonus = evaluateSetBonus({
    pet: {
      element: activePet.element || catalogPet.element,
      rarity_key: activePet.rarity_key || catalogPet.rarity_key || 'common',
    },
    equipment: compiledEquip,
    domainLoadout,
  });

  const nowMs = now.getTime();
  const maxRoleSlots = getMaxRoleSlotsByLevel(userLevel);
  const validRoleIds = (roleRows || [])
    .filter((r) => {
      if (r.is_equipped !== undefined && !Boolean(r.is_equipped)) return false;
      const rawSlot = r.equipped_slot ?? r.slot;
      if (rawSlot !== null && rawSlot !== undefined && rawSlot !== '') {
        const slotNum = Number(rawSlot);
        if (!Number.isFinite(slotNum) || slotNum < 1 || slotNum > maxRoleSlots) {
          return false;
        }
      }
      return Boolean(r.is_permanent) || !r.expires_at || new Date(r.expires_at).getTime() > nowMs;
    })
    .map((r) => r.role_id);
  const roleBuffs = computeRoleBuffTotalsFromList(validRoleIds, userLevel);
  const couplePowerPct = user?.marry_user_id
    ? Number(computeMarriageBuffs(user.marry_ring_id || 'ring_common', user.marry_date, now)?.total_power_bonus_pct || 0)
    : 0;
  const bondPowerPct = Number(computeBondBuffsForTier(computeBondTierState(activePet).tier, activePet)?.petPowerPct || 0);

  const bonusPower = bonusAtk * 3 + bonusDef * 2 + bonusSpd * 2 + Math.floor(bonusHp * 0.5);
  const rawTotalPower = basePower + bonusPower;
  const pctBoost = 1 + (couplePowerPct + Number(roleBuffs?.petPowerBonusPct || 0) + bondPowerPct) / 100;
  const setBoost = 1 + Number(setBonus?.statBonusPct || 0) / 100;
  const powerAfterBuffs = Math.round(rawTotalPower * pctBoost);
  const totalPower = setBoost > 1 ? Math.round(powerAfterBuffs * setBoost) : powerAfterBuffs;

  if (!discontentFrozen && effectiveDiscontent >= 40) {
    const penPct = effectiveDiscontent >= 100 ? 100
      : effectiveDiscontent >= 90 ? 80
      : effectiveDiscontent >= 80 ? 60
      : effectiveDiscontent >= 60 ? 30
      : 10;
    return Math.max(100, Math.round(totalPower * Math.max(0, 1 - penPct / 100)));
  }
  return Math.max(0, totalPower || Number(user?.power_score || activePet?.power_score || 0));
}

/**
 * Assemble complete read-only personal snapshot for `/me/` dashboard.
 * STRICTLY READ-ONLY: only `.select(...)` queries, zero writes or RPCs.
 */
export async function getWikiMeSnapshot(userId, discordMeta = {}, deps = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId || !/^\d{17,20}$/.test(cleanId)) {
    return { ok: false, status: 400, error: 'INVALID_USER_ID' };
  }

  const sb = deps.supabase || supabase;
  const now = deps.now ? new Date(deps.now) : new Date();

  let userRes = { data: null, error: null };
  let questsRes = { data: null, error: null };
  let teamTowerRes = { data: null, error: null };
  let dungeonRunsRes = { data: [], error: null };
  let petsRes = { data: [], error: null };
  let itemsRes = { data: [], error: null };
  let domainsRes = { data: [], error: null };
  let rolesRes = { data: [], error: null };
  let inventoryRes = { data: [], error: null };
  let loadoutsRes = { data: [], error: null };
  let farmRes = { data: [], error: null };
  let explorerRes = { data: [], error: null };
  let alcProfRes = { data: null, error: null };
  let alcFurnaceRes = { data: [], error: null };
  let qlProfRes = { data: null, error: null };
  let shopsRes = { data: [], error: null };
  let framesRes = { data: [], error: null };
  let fishProfRes = { data: null, error: null };
  let fishDexRes = { data: [], error: null };
  let tournDailyRes = { data: [], error: null };
  let tournPartRes = { data: [], error: null };
  let tournLeaderRunsRes = { data: [], error: null };
  let extraTournRuns = [];
  let staffRows = [];
  const poolMap = new Map();

  if (sb) {
    const todayKey = getQuanliVnDateKey(now);
    [
      userRes,
      questsRes,
      teamTowerRes,
      dungeonRunsRes,
      petsRes,
      itemsRes,
      domainsRes,
      rolesRes,
      inventoryRes,
      loadoutsRes,
      farmRes,
      explorerRes,
      alcProfRes,
      alcFurnaceRes,
      qlProfRes,
      shopsRes,
      framesRes,
      fishProfRes,
      fishDexRes,
      tournDailyRes,
      tournPartRes,
      tournLeaderRunsRes,
    ] = await Promise.all([
      safeSelect(sb.from('users').select('*').eq('user_id', cleanId).maybeSingle()),
      safeSelect(sb.from('user_quests').select('*').eq('user_id', cleanId).maybeSingle()),
      safeSelect(sb.from('user_team_tower').select('*').eq('user_id', cleanId).maybeSingle()),
      safeSelect(sb.from('dungeon_runs').select('id, date_key, run_number, status').eq('user_id', cleanId).eq('date_key', todayKey)),
      safeSelect(sb.from('user_pets').select('*').eq('user_id', cleanId)),
      safeSelect(sb.from('user_pet_items').select('*').eq('user_id', cleanId)),
      safeSelect(sb.from('user_domains').select('*').eq('user_id', cleanId)),
      safeSelect(sb.from('user_roles').select('*').eq('user_id', cleanId)),
      safeSelect(sb.from('user_inventory').select('*').eq('user_id', cleanId)),
      safeSelect(sb.from('user_loadouts').select('*').eq('user_id', cleanId)),
      safeSelect(sb.from('user_farm_plots').select('*').eq('user_id', cleanId).order('slot_index', { ascending: true })),
      safeSelect(sb.from('explorer_expeditions').select('*').eq('user_id', cleanId).eq('status', 'active')),
      safeSelect(sb.from('user_alchemy_profiles').select('*').eq('user_id', cleanId).maybeSingle()),
      safeSelect(sb.from('user_alchemy_furnaces').select('*').eq('user_id', cleanId).order('slot_index', { ascending: true })),
      safeSelect(sb.from('user_quanli_profiles').select('*').eq('user_id', cleanId).maybeSingle()),
      safeSelect(sb.from('user_shops').select('*').eq('user_id', cleanId).order('slot_index', { ascending: true })),
      safeSelect(sb.from('user_frames').select('*').eq('user_id', cleanId)),
      safeSelect(sb.from('user_fishing_profiles').select('*').eq('user_id', cleanId).maybeSingle()),
      safeSelect(sb.from('user_fish_dex').select('*').eq('user_id', cleanId)),
      safeSelect(sb.from('user_tournament_daily').select('*').eq('user_id', cleanId)),
      safeSelect(sb.from('tournament_participants').select('*').eq('user_id', cleanId)),
      safeSelect(sb.from('tournament_runs').select('*').eq('leader_user_id', cleanId)),
    ]);

    const knownRunIds = new Set((tournLeaderRunsRes.data || []).map((r) => String(r?.run_id || '')).filter(Boolean));
    const missingPartRunIds = [...new Set(
      (tournPartRes.data || [])
        .map((p) => String(p?.run_id || ''))
        .filter((rid) => rid && !knownRunIds.has(rid)),
    )];
    if (missingPartRunIds.length > 0) {
      let runQ = sb.from('tournament_runs').select('*');
      if (typeof runQ?.in === 'function') {
        const extraRes = await safeSelect(runQ.in('run_id', missingPartRunIds));
        extraTournRuns = extraRes.data || [];
      } else if (typeof runQ?.eq === 'function') {
        const extraArr = await Promise.all(
          missingPartRunIds.map((rid) => safeSelect(sb.from('tournament_runs').select('*').eq('run_id', rid).maybeSingle())),
        );
        extraTournRuns = extraArr.map((x) => x.data).filter(Boolean);
      }
    }

    if (userRes.error) {
      return {
        ok: false,
        status: 503,
        degraded: true,
        error: 'DATABASE_UNAVAILABLE',
        message: 'Không thể kết nối cơ sở dữ liệu lúc này.',
      };
    }

    const activeShopRows = shopsRes.data || [];
    const shopIds = activeShopRows
      .map((s) => Number(s.shop_id))
      .filter((id) => Number.isFinite(id) && id > 0);
    if (shopIds.length > 0) {
      const staffRes = await safeSelect(
        sb.from('user_shop_staff').select('*').in('shop_id', shopIds),
      );
      staffRows = staffRes.data || [];

      if (!qlProfRes.data?.vacation_mode) {
        const epochs = [];
        const shopTypes = [...new Set(activeShopRows.map((s) => s.shop_type).filter(Boolean))];
        for (const s of activeShopRows) {
          const startE = Math.floor(((s.last_settled_at ? new Date(s.last_settled_at).getTime() : now.getTime()) + VN_OFFSET_MS) / HOUR_MS);
          const endE = Math.floor((now.getTime() + VN_OFFSET_MS) / HOUR_MS);
          for (let e = Math.max(startE, endE - 40); e <= endE; e += 1) epochs.push(e);
        }
        if (epochs.length > 0 && shopTypes.length > 0) {
          const minH = Math.min(...epochs);
          const maxH = Math.max(...epochs);
          let poolQuery = sb.from('shop_market_hourly_pool').select('*');
          if (typeof poolQuery?.in === 'function') poolQuery = poolQuery.in('shop_type', shopTypes);
          if (typeof poolQuery?.gte === 'function') poolQuery = poolQuery.gte('hour_epoch', minH);
          if (typeof poolQuery?.lte === 'function') poolQuery = poolQuery.lte('hour_epoch', maxH);
          const poolRes = await safeSelect(poolQuery);
          for (const row of poolRes.data || []) {
            if (row?.hour_epoch !== undefined && row?.shop_type) {
              const ep = Number(row.hour_epoch);
              if (ep >= minH && ep <= maxH) {
                poolMap.set(`${ep}:${row.shop_type}`, row);
              }
            }
          }
        }
      }
    }
  }

  const user = userRes.data || null;
  const petRows = (petsRes.data || [])
    .filter((row) => Number(row?.quantity ?? 1) > 0)
    .map((p) => {
      const meta = PET_BY_TYPE[p.pet_type] || {};
      return {
        ...p,
        rarity_key: p.rarity_key || meta.rarity_key || 'common',
        is_kemonomimi: Boolean(p.is_kemonomimi ?? meta.is_kemonomimi),
        is_unique: Boolean(p.is_unique ?? meta.is_unique),
        element: p.element || meta.element || 'Kim',
        is_hon_nguyen: Boolean(p.is_hon_nguyen || p.hon_nguyen_at),
      };
    });
  const itemRows = (itemsRes.data || []).filter((row) => Number(row?.quantity ?? 1) > 0);
  const domainRows = (domainsRes.data || []).filter((row) => Number(row?.quantity ?? 1) > 0);
  const roleRows = rolesRes.data || [];
  const inventoryRows = (inventoryRes.data || []).filter((inv) => Number(inv?.quantity || 0) > 0);
  const loadoutRows = loadoutsRes.data || [];
  const farmRows = farmRes.data || [];
  const expeditionRows = explorerRes.data || [];
  const alcProfile = alcProfRes.data || null;
  const furnaceRows = alcFurnaceRes.data || [];
  const qlProfile = qlProfRes.data || null;
  const shopRows = shopsRes.data || [];
  const frameRows = framesRes.data || [];
  const fishingProfile = fishProfRes.data || null;
  const fishDexRows = fishDexRes.data || [];

  const activePet = petRows.find((p) => Boolean(p.is_active)) || petRows[0] || null;
  const userLevel = Number(user?.level || 1);
  const discResolved = activePet
    ? resolveEffectiveDiscontent(activePet.discontent, activePet, userLevel)
    : { effectiveDiscontent: 0, rawDiscontent: 0, isNewbieShielded: false };
  const discontentFrozen = activePet
    ? isActivePetFrozenFromDiscontent(activePet, qlProfile || null)
    : false;
  const effectiveDiscontent = discResolved.effectiveDiscontent;

  const farm = buildFarmSection(farmRows, user, now);
  const alchemy = buildAlchemySection(alcProfile, furnaceRows, user, now);
  const explorer = buildExplorerSection(expeditionRows, now, petRows);
  const fishing = buildFishingSection({
    fishingProfile,
    fishDexRows,
    user,
    now,
  });
  const team_tower = buildTeamTowerSection(teamTowerRes.data || null, now);
  const dungeon = buildDungeonSection(questsRes.data || null, dungeonRunsRes.data || [], now);
  const tournament = buildTournamentSection({
    dailyRows: Array.isArray(tournDailyRes.data) ? tournDailyRes.data : (tournDailyRes.data ? [tournDailyRes.data] : []),
    participantRows: Array.isArray(tournPartRes.data) ? tournPartRes.data : (tournPartRes.data ? [tournPartRes.data] : []),
    runRows: [
      ...(Array.isArray(tournLeaderRunsRes.data) ? tournLeaderRunsRes.data : (tournLeaderRunsRes.data ? [tournLeaderRunsRes.data] : [])),
      ...extraTournRuns,
    ],
    cleanId,
    now,
  });
  const aquariumBuffs = {
    activeSlots: Number(fishing.aquarium?.active_slots || 0),
    expPct: Number(fishing.aquarium?.buffs?.exp_pct || 0),
    luckPct: Number(fishing.aquarium?.buffs?.luck_pct || 0),
    seafoodShopPct: Number(fishing.aquarium?.buffs?.seafood_shop_pct || 0),
  };
  const roleBuffTotals = computeActiveRoleBuffTotals(roleRows, userLevel, now);
  const quanli = buildQuanliSection({
    cleanId,
    now,
    qlProfile,
    shopRows,
    staffRows,
    pets: petRows,
    activePet,
    poolMap,
    aquariumBuffs,
    roleQuanliLtPct: Number(roleBuffTotals?.quanliLtBonusPct || 0),
  });
  const alerts = buildAlerts({
    farm,
    alchemy,
    explorer,
    quanli,
    fishing,
    activePet,
    effectiveDiscontent,
    discontentFrozen,
  });
  const codex = buildCodexSection({
    user,
    petRows,
    itemRows,
    domainRows,
    frameRows,
    roleRows,
    inventoryRows,
    fishDexMap: fishing.dex_map,
    now,
  });
  const livePowerScore = computeLivePowerScore({
    user,
    activePet,
    itemRows,
    domainRows,
    roleRows,
    loadoutRows,
    expeditionRows,
    effectiveDiscontent,
    discontentFrozen,
    now,
  });
  const busyPetIds = new Set();
  const busyEquipIds = new Set();
  const busyDomainIds = new Set();
  for (const exp of expeditionRows || []) {
    if (exp?.pet_id != null) busyPetIds.add(String(exp.pet_id));
    for (const eid of Array.isArray(exp?.locked_equip_ids) ? exp.locked_equip_ids : []) {
      busyEquipIds.add(String(eid));
    }
    for (const did of Array.isArray(exp?.locked_domain_ids) ? exp.locked_domain_ids : []) {
      busyDomainIds.add(String(did));
    }
  }
  const towerFloor = Number(questsRes.data?.tower_floor ?? user?.tower_floor ?? 0);
  const tower_advisor = buildTowerAdvisor({
    petRows,
    itemRows,
    domainRows,
    towerFloor,
    userPowerScore: livePowerScore,
    busyPetIds,
    busyEquipIds,
    busyDomainIds,
  }, {
    includeAllArchetypes: Boolean(deps.includeAllTowerArchetypes),
  });

  const inventorySummary = {};
  for (const inv of inventoryRows) {
    if (inv?.item_id) {
      inventorySummary[inv.item_id] = Number(inv.quantity || 0);
    }
  }

  return {
    ok: true,
    read_only: true,
    generated_at: now.toISOString(),
    discord: {
      id: cleanId,
      username: discordMeta.username || user?.username || null,
      global_name: discordMeta.globalName || discordMeta.global_name || user?.username || null,
      avatar: discordMeta.avatar || null,
    },
    profile: {
      exists: Boolean(user),
      user_id: cleanId,
      username: user?.username || discordMeta.globalName || discordMeta.username || null,
      level: userLevel,
      exp: Number(user?.exp || 0),
      linh_thach: Number(user?.linh_thach ?? user?.coins ?? 0),
      farm_essence: Number(user?.farm_essence || 0),
      red_gold_crystals: Number(user?.red_gold_crystals || 0),
      power_score: livePowerScore,
      tower_floor: towerFloor,
      team_tower_floor: team_tower.floor,
      active_loadout_slot: Number(user?.active_loadout_slot || 1),
      avatar_frame: user?.avatar_frame || 'default',
      marry_user_id: user?.marry_user_id || null,
      clan_id: user?.clan_id || null,
      active_pet: activePet
        ? {
            pet_id: activePet.pet_id,
            pet_type: activePet.pet_type,
            pet_name: activePet.pet_name || PET_BY_TYPE[activePet.pet_type]?.pet_name || activePet.pet_type,
            element: activePet.element || PET_BY_TYPE[activePet.pet_type]?.element || 'Kim',
            rarity_key: (activePet.is_hon_nguyen || activePet.hon_nguyen_at)
              ? 'hon_nguyen'
              : (activePet.is_evolved && activePet.pet_type !== 'cuu_vi_hong_ho'
                ? 'evolved_supreme'
                : (activePet.rarity_key || PET_BY_TYPE[activePet.pet_type]?.rarity_key || 'common')),
            is_unique: Boolean(activePet.is_unique),
            is_kemonomimi: Boolean(activePet.is_kemonomimi),
            level: Number(activePet.level || 1),
            star: Number(activePet.star || 1),
            power_score: Number(activePet.power_score || 0),
            is_evolved: Boolean(activePet.is_evolved),
            is_hon_nguyen: Boolean(activePet.is_hon_nguyen || activePet.hon_nguyen_at),
            hon_nguyen_icon_url: Boolean(activePet.is_hon_nguyen || activePet.hon_nguyen_at)
              ? getHonNguyenPortraitUrl(activePet.pet_type)
              : null,
            discontent: effectiveDiscontent,
            discontent_frozen: discontentFrozen,
            wallet_lt: Number(activePet.wallet_lt || 0),
            grace_free_lt: quanli.grace_free_lt,
            grace_expires_at: quanli.grace_expires_at,
            affection_points: Number(activePet.affection_points || 0),
            affection_tier: Number(activePet.affection_tier || 0),
            status: activePet.status || 'ready',
          }
        : null,
      loadouts: [...loadoutRows].sort((a, b) => Number(a.slot_index || 0) - Number(b.slot_index || 0)),
      inventory_summary: inventorySummary,
      role_buffs: {
        exp_pct: Number(roleBuffTotals?.expBonusPct || 0),
        daily_lt_pct: Number(roleBuffTotals?.dailyLtBonusPct || 0),
        farm_lt_pct: Number(roleBuffTotals?.farmLtBonusPct || 0),
        quanli_lt_pct: Number(roleBuffTotals?.quanliLtBonusPct || 0),
        explorer_lt_pct: Number(roleBuffTotals?.explorerLtBonusPct || 0),
        farm_lt_cap_pct: ROLE_FARM_LT_CAP_PCT,
        quanli_lt_cap_pct: ROLE_QUANLI_LT_CAP_PCT,
        explorer_lt_cap_pct: ROLE_EXPLORER_LT_CAP_PCT,
        pet_power_pct: Number(roleBuffTotals?.petPowerBonusPct || 0),
        shop_discount_pct: Number(roleBuffTotals?.shopDiscountPct || 0),
        gacha_discount_pct: Number(roleBuffTotals?.gachaDiscountPct || 0),
      },
    },
    alerts,
    farm,
    alchemy,
    explorer,
    quanli,
    fishing,
    team_tower,
    dungeon,
    tournament,
    codex,
    tower_advisor,
  };
}
