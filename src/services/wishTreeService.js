/**
 * src/services/wishTreeService.js
 * SuMi Ver 2.7 — /uocnguyen (« Linh Thụ Ước Nguyện & Thả Hoa Đăng »).
 *
 * Quy chuẩn bắt buộc:
 * - Lazy reset 00:00 UTC+7 cho `user_wish_profiles` & `server_wish_tree_daily` + tuần cho Quầy Đổi Phúc Duyên.
 * - 0% sức mạnh PvP, 0% `linh_nguyen_hon_nguyen`, 0% `hon_nguyen_dao_tinh`.
 * - TUYỆT ĐỐI KHÔNG chứa raw Unicode pictograph emoji trong mọi chuỗi hiển thị.
 * - Đúng chuẩn Discord Embed Formatting Guardrail: đầu mục cấp 1 dùng `• **...**`, mục con 1 cấp `\u00A0\u00A0↳ ...`.
 */

import { supabase as _supabase } from '../config/supabase.js';
import {
  WISH_CONSTANTS,
  WISH_FORBIDDEN_DROP_SET,
  WISH_LIFESTYLE_BUFFS,
  WISH_LIFESTYLE_BUFF_BY_ID,
  WISH_OFFERING_TIERS,
  WISH_OFFERING_BY_ID,
  WISH_BLOOM_LOOT_POOL,
  WISH_BLOOM_BONUS_REWARDS,
  WISH_TITLES,
  WISH_TITLE_BY_ID,
  WISH_BLESSING_SHOP_ITEMS,
  resolveWishOfferingTier,
  resolveWishBuffType,
  resolveWishTitleMeta,
  resolveWishShopItem,
} from '../data/v27WishCatalog.js';
import {
  ALL_CONSUMABLE_BY_ID,
  PET_BY_TYPE,
  resolveItemMaxStack,
  publicAssetUrl,
} from '../data/catalog.js';
import { getQuanliWeekKey } from '../data/v20ShopCatalog.js';
import { grantInventoryItemCapped } from '../data/v23ResetDropCatalog.js';
import { computeBondTierState } from '../data/v18PetBondCatalog.js';
import { adjustUserLinhThachAtomic, adjustUserFarmEssenceAtomic, adjustInventoryQtyAtomic } from '../utils/atomicLedger.js';
import { withGlobalUserLock } from '../utils/userMutex.js';
import { sanitizeUserId } from './profileService.js';
import { invalidateInventoryCache } from './inventoryService.js';
import { ventTrocKhiInstantForWish } from './dongPhuService.js';
import { em, uiEm, itemEmoji } from '../config/emojiHelper.js';

const VN_UTC_OFFSET_MS = 7 * 3600_000;

let supabase = _supabase;
let mockExplicitlySet = false;

export function __setSupabaseMockForWishTree(mockClient) {
  if (mockClient === undefined) {
    supabase = _supabase;
    mockExplicitlySet = false;
  } else {
    supabase = mockClient;
    mockExplicitlySet = true;
  }
}

export function __resetWishTreeTestStore() {
  supabase = _supabase;
  mockExplicitlySet = false;
}

function getDb(opts = {}) {
  if (mockExplicitlySet) {
    if (opts?.supabase && opts.supabase !== _supabase) return opts.supabase;
    return supabase;
  }
  if (opts && opts.supabase !== undefined) {
    return opts.supabase;
  }
  return supabase;
}

function toNowDate(rawNow) {
  if (rawNow instanceof Date && Number.isFinite(rawNow.getTime())) return rawNow;
  if (typeof rawNow === 'number' || typeof rawNow === 'string') {
    const d = new Date(rawNow);
    if (Number.isFinite(d.getTime())) return d;
  }
  return new Date();
}

export function getVnDateKey(now = new Date()) {
  const safeNow = toNowDate(now);
  return new Date(safeNow.getTime() + VN_UTC_OFFSET_MS).toISOString().slice(0, 10);
}

export function getWishWeekKey(now = new Date()) {
  return getQuanliWeekKey(toNowDate(now));
}

function formatDurationShortVi(ms) {
  const safeMs = Math.max(0, Math.floor(Number(ms) || 0));
  const totalSec = Math.floor(safeMs / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  if (h > 0) return `${h}g ${String(m).padStart(2, '0')}p`;
  if (m > 0) return `${m}p`;
  return `${Math.max(1, totalSec)}s`;
}

function parseJsonArray(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function parseJsonObject(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return { ...raw };
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

function isFutureTs(ts, nowMs) {
  if (!ts) return false;
  const parsed = Date.parse(ts);
  return Number.isFinite(parsed) && parsed > nowMs;
}

function buildEmptyWishProfile(uid, todayKey, weekKey, nowIso) {
  return {
    user_id: uid,
    blessing_points: 0,
    lifetime_points: 0,
    owned_titles: [],
    equipped_title: null,
    daily_date: todayKey,
    silk_used: 0,
    silk_vouchers_used: 0,
    sky_used: 0,
    celestial_used: 0,
    tree_points_today: 0,
    bloom_claimed_date: null,
    buff_exp_until: null,
    buff_explorer_until: null,
    buff_fishing_until: null,
    buff_dongphu_until: null,
    weekly_shop_week: weekKey,
    weekly_shop_counts: {},
    updated_at: nowIso,
  };
}

function normalizeWishProfileRow(row, uid, todayKey, weekKey, nowIso) {
  const base = buildEmptyWishProfile(uid, todayKey, weekKey, nowIso);
  if (!row || typeof row !== 'object') {
    return { profile: base, needsPersist: false };
  }

  const sameDay = String(row.daily_date || '') === todayKey;
  const sameWeek = String(row.weekly_shop_week || '') === weekKey;

  const profile = {
    user_id: uid,
    blessing_points: Math.max(0, Math.floor(Number(row.blessing_points || 0))),
    lifetime_points: Math.max(0, Math.floor(Number(row.lifetime_points || 0))),
    owned_titles: [...new Set(parseJsonArray(row.owned_titles).map((x) => String(x || '').trim()).filter(Boolean))],
    equipped_title: row.equipped_title ? String(row.equipped_title).trim() : null,
    daily_date: todayKey,
    silk_used: sameDay ? Math.max(0, Math.floor(Number(row.silk_used || 0))) : 0,
    silk_vouchers_used: sameDay ? Math.max(0, Math.floor(Number(row.silk_vouchers_used || 0))) : 0,
    sky_used: sameDay ? Math.max(0, Math.floor(Number(row.sky_used || 0))) : 0,
    celestial_used: sameDay ? Math.max(0, Math.floor(Number(row.celestial_used || 0))) : 0,
    tree_points_today: sameDay ? Math.max(0, Math.floor(Number(row.tree_points_today || 0))) : 0,
    bloom_claimed_date: row.bloom_claimed_date ? String(row.bloom_claimed_date).trim() : null,
    buff_exp_until: row.buff_exp_until || null,
    buff_explorer_until: row.buff_explorer_until || null,
    buff_fishing_until: row.buff_fishing_until || null,
    buff_dongphu_until: row.buff_dongphu_until || null,
    weekly_shop_week: weekKey,
    weekly_shop_counts: sameWeek ? parseJsonObject(row.weekly_shop_counts) : {},
    updated_at: Object.prototype.hasOwnProperty.call(row, 'updated_at') ? row.updated_at : null,
  };

  return {
    profile,
    needsPersist: !sameDay || !sameWeek,
  };
}

function normalizeServerTreeRow(row, todayKey, nowMs, nowIso) {
  const totalPoints = row ? Math.max(0, Math.floor(Number(row.total_points || 0))) : 0;
  const threshold = WISH_CONSTANTS.SERVER_TREE_THRESHOLD;
  const bloomStartedAt = row?.bloom_started_at || null;
  const bloomExpiresAt = row?.bloom_expires_at || null;
  const rainActive = isFutureTs(bloomExpiresAt, nowMs);
  const rainRemainingMs = rainActive ? Math.max(0, Date.parse(bloomExpiresAt) - nowMs) : 0;
  const isFullBloom = totalPoints >= threshold;

  const donorsRaw = parseJsonArray(row?.top_donors);
  const topDonors = donorsRaw
    .filter((d) => d && typeof d === 'object' && d.user_id)
    .map((d) => ({
      user_id: String(d.user_id),
      username: String(d.username || `Tu Sĩ ${String(d.user_id).slice(-4)}`),
      celestial_count: Math.max(0, Math.floor(Number(d.celestial_count || 0))),
      tree_points: Math.max(0, Math.floor(Number(d.tree_points || 0))),
      blessing_points: Math.max(0, Math.floor(Number(d.blessing_points || 0))),
      last_offered_at: d.last_offered_at || nowIso,
    }))
    .sort((a, b) => (b.celestial_count - a.celestial_count) || (b.tree_points - a.tree_points))
    .slice(0, WISH_CONSTANTS.DONOR_BOARD_LIMIT);

  return {
    day_key: todayKey,
    total_points: totalPoints,
    threshold,
    progress_pct: Math.min(100, Math.floor((totalPoints / Math.max(1, threshold)) * 100)),
    bloom_started_at: bloomStartedAt,
    bloom_expires_at: bloomExpiresAt,
    is_full_bloom: isFullBloom,
    rain_active: rainActive,
    rain_remaining_ms: rainRemainingMs,
    rain_remaining_text: rainActive ? formatDurationShortVi(rainRemainingMs) : '',
    icon_key: isFullBloom ? 'wish_tree_bloom' : 'wish_tree_idle',
    top_donors: topDonors,
    updated_at: row?.updated_at || nowIso,
  };
}

function buildActiveBuffSummary(profile, nowMs) {
  const buffMap = {};
  const activeList = [];
  for (const meta of WISH_LIFESTYLE_BUFFS) {
    const until = profile?.[meta.column] || null;
    const active = isFutureTs(until, nowMs);
    const remainingMs = active ? Math.max(0, Date.parse(until) - nowMs) : 0;
    const entry = {
      buff_id: meta.buff_id,
      name: meta.name,
      short_name: meta.short_name,
      emoji_key: meta.emoji_key,
      active,
      expires_at: active ? new Date(Date.parse(until)).toISOString() : null,
      remaining_ms: remainingMs,
      remaining_text: active ? formatDurationShortVi(remainingMs) : '',
      effect_summary: meta.effect_summary,
    };
    buffMap[meta.buff_id] = entry;
    if (active) activeList.push(entry);
  }
  return { buffMap, activeList };
}

function computeDailyLtSpentToday(profile) {
  const silkUsed = Math.max(0, Number(profile?.silk_used || 0));
  const silkVouchers = Math.min(silkUsed, Math.max(0, Number(profile?.silk_vouchers_used || 0)));
  const paidSilkCount = silkUsed - silkVouchers;
  return (
    paidSilkCount * WISH_OFFERING_BY_ID.silk_ribbon.cost_lt
    + Math.max(0, Number(profile?.sky_used || 0)) * WISH_OFFERING_BY_ID.sky_lantern.cost_lt
    + Math.max(0, Number(profile?.celestial_used || 0)) * WISH_OFFERING_BY_ID.celestial_lantern.cost_lt
  );
}

function rollWeightedDrop(pool, rng = Math.random) {
  const safePool = Array.isArray(pool)
    ? pool.filter((d) => d && d.item_id && !WISH_FORBIDDEN_DROP_SET.has(d.item_id))
    : [];
  if (safePool.length === 0) return null;

  const totalWeight = safePool.reduce((acc, d) => acc + Math.max(0, Number(d.weight || 0)), 0);
  if (totalWeight <= 0) return safePool[0];

  const rawDraw = typeof rng === 'function' ? Number(rng()) : Math.random();
  const draw = (Number.isFinite(rawDraw) ? Math.min(0.999999999, Math.max(0, rawDraw)) : 0.5) * totalWeight;
  let acc = 0;
  for (const item of safePool) {
    acc += Math.max(0, Number(item.weight || 0));
    if (draw < acc) return item;
  }
  return safePool[safePool.length - 1];
}

function buildBotGhostEmbedResult({
  success = true,
  status = 200,
  error = null,
  title,
  description,
  color = '#f472b6',
  imageUrl = '',
  footer = '',
  components = [],
  extra = {},
}) {
  const cleanTitle = String(title || '').trim();
  const cleanDesc = String(description || '').trim();
  const cleanImage = String(imageUrl || '').trim();
  const embed = {
    title: cleanTitle,
    description: cleanDesc,
    color,
    ...(cleanImage ? { thumbnail: { url: cleanImage }, image: { url: cleanImage } } : {}),
    ...(footer ? { footer: { text: footer } } : {}),
  };
  return {
    success,
    status,
    ...(error ? { error } : {}),
    title: cleanTitle,
    description: cleanDesc,
    message: cleanDesc,
    color,
    image_url: cleanImage,
    has_image: cleanImage ? 'true' : 'false',
    content: '',
    embeds: [embed],
    components,
    ...extra,
  };
}

function buildWishHubComponents(profile, serverTree, hasVouchers) {
  const silkLeft = Math.max(0, WISH_OFFERING_BY_ID.silk_ribbon.daily_limit - Number(profile.silk_used || 0));
  const skyLeft = Math.max(0, WISH_OFFERING_BY_ID.sky_lantern.daily_limit - Number(profile.sky_used || 0));
  const celestialLeft = Math.max(0, WISH_OFFERING_BY_ID.celestial_lantern.daily_limit - Number(profile.celestial_used || 0));
  const canClaimBloom = serverTree.is_full_bloom
    && Number(profile.tree_points_today || 0) >= 1
    && profile.bloom_claimed_date !== serverTree.day_key;

  const row1 = {
    type: 1,
    components: [
      {
        type: 2,
        style: 3,
        custom_id: 'uocnguyen_offer_silk',
        label: hasVouchers ? `Treo Dải Lụa (Miễn Phí • ${silkLeft}/5)` : `Treo Dải Lụa (2.000 LT • ${silkLeft}/5)`,
        disabled: silkLeft <= 0,
      },
      {
        type: 2,
        style: 1,
        custom_id: 'uocnguyen_offer_sky',
        label: `Thả Hoa Đăng (6.000 LT • ${skyLeft}/3)`,
        disabled: skyLeft <= 0,
      },
      {
        type: 2,
        style: 2,
        custom_id: 'uocnguyen_offer_celestial',
        label: `Đèn Thiên Hà (18.000 LT • ${celestialLeft}/1)`,
        disabled: celestialLeft <= 0,
      },
    ],
  };

  const row2 = {
    type: 1,
    components: [
      {
        type: 2,
        style: canClaimBloom ? 3 : 2,
        custom_id: 'uocnguyen_claim_bloom',
        label: 'Hái Lộc Linh Thụ',
        disabled: !canClaimBloom,
      },
      {
        type: 2,
        style: 2,
        custom_id: 'uocnguyen_shop_open',
        label: `Quầy Phúc Duyên (${Number(profile.blessing_points || 0)}đ)`,
      },
      {
        type: 2,
        style: 2,
        custom_id: 'uocnguyen_donors',
        label: 'Bảng Công Đức',
      },
    ],
  };

  return [row1, row2];
}

function computeNextCasUpdatedAt(prevUpdatedAt, nowIso) {
  const nowMs = Date.parse(nowIso);
  const prevMs = prevUpdatedAt ? Date.parse(prevUpdatedAt) : NaN;
  const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  if (Number.isFinite(prevMs) && safeNowMs <= prevMs) {
    return new Date(prevMs + 1).toISOString();
  }
  return new Date(safeNowMs).toISOString();
}

function isAmbiguousNetworkError(errOrMsg) {
  const raw = typeof errOrMsg === 'string'
    ? errOrMsg
    : `${errOrMsg?.code || ''} ${errOrMsg?.message || ''} ${errOrMsg?.details || ''}`;
  return /timeout|timed out|etimedout|econnreset|econnrefused|epipe|08006|08001|57p01|524|504|502|503|fetch failed|network|socket hang up|aborted/i.test(raw);
}

function cloneWishProfile(profile) {
  return {
    ...profile,
    owned_titles: Array.isArray(profile?.owned_titles) ? [...profile.owned_titles] : [],
    weekly_shop_counts: profile?.weekly_shop_counts && typeof profile.weekly_shop_counts === 'object'
      ? { ...profile.weekly_shop_counts }
      : {},
  };
}

async function persistWishProfile(db, profile, nowIso) {
  const payload = {
    ...profile,
    owned_titles: Array.isArray(profile.owned_titles) ? profile.owned_titles : [],
    weekly_shop_counts: profile.weekly_shop_counts && typeof profile.weekly_shop_counts === 'object'
      ? profile.weekly_shop_counts
      : {},
    updated_at: nowIso,
  };
  const { error } = await db
    .from('user_wish_profiles')
    .upsert(payload, { onConflict: 'user_id' });
  if (error) throw error;
  return payload;
}

async function commitWishProfileCas(db, nextProfile, { prevUpdatedAt = null, nowIso, extraGuard = null } = {}) {
  const nextUpdatedAt = computeNextCasUpdatedAt(prevUpdatedAt, nowIso);
  const payload = {
    ...nextProfile,
    owned_titles: Array.isArray(nextProfile.owned_titles) ? nextProfile.owned_titles : [],
    weekly_shop_counts: nextProfile.weekly_shop_counts && typeof nextProfile.weekly_shop_counts === 'object'
      ? nextProfile.weekly_shop_counts
      : {},
    updated_at: nextUpdatedAt,
  };

  let updQuery = db
    .from('user_wish_profiles')
    .update(payload)
    .eq('user_id', nextProfile.user_id);

  if (prevUpdatedAt === null || prevUpdatedAt === undefined) {
    if (typeof updQuery.is === 'function') {
      updQuery = updQuery.is('updated_at', null);
    }
  } else {
    updQuery = updQuery.eq('updated_at', prevUpdatedAt);
  }
  if (typeof extraGuard === 'function') {
    updQuery = extraGuard(updQuery) || updQuery;
  }

  let attachedSelect = false;
  if (typeof updQuery.select === 'function') {
    updQuery = updQuery.select('user_id');
    attachedSelect = true;
  }

  const { data: rows, error } = await updQuery;
  if (error) throw error;
  if (attachedSelect && (!Array.isArray(rows) || rows.length === 0)) {
    return { ok: false, conflict: true, payload: null };
  }
  return { ok: true, conflict: false, payload };
}

async function restoreWishProfileSafe(db, prevProfile, committedUpdatedAt, actionLabel = 'restore') {
  try {
    if (!prevProfile || !prevProfile.user_id) return false;
    const payload = {
      ...prevProfile,
      owned_titles: Array.isArray(prevProfile.owned_titles) ? prevProfile.owned_titles : [],
      weekly_shop_counts: prevProfile.weekly_shop_counts && typeof prevProfile.weekly_shop_counts === 'object'
        ? prevProfile.weekly_shop_counts
        : {},
    };
    let updQuery = db
      .from('user_wish_profiles')
      .update(payload)
      .eq('user_id', prevProfile.user_id);
    if (committedUpdatedAt !== null && committedUpdatedAt !== undefined) {
      updQuery = updQuery.eq('updated_at', committedUpdatedAt);
    }
    const { error } = await updQuery;
    if (error) {
      console.error(`[WishTree] CRITICAL profile rollback failed (${actionLabel}):`, prevProfile.user_id, error.message || error);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`[WishTree] CRITICAL profile rollback exception (${actionLabel}):`, prevProfile?.user_id, err?.message || err);
    return false;
  }
}

async function fetchWishProfileOrThrow(db, uid, todayKey, weekKey, nowIso) {
  const { data: row, error } = await db
    .from('user_wish_profiles')
    .select('*')
    .eq('user_id', uid)
    .maybeSingle();
  if (error) throw error;
  const { profile, needsPersist } = normalizeWishProfileRow(row, uid, todayKey, weekKey, nowIso);
  if (!row || needsPersist) {
    return await persistWishProfile(db, profile, nowIso);
  }
  return profile;
}

async function fetchServerTreeOrThrow(db, todayKey, nowMs, nowIso) {
  const { data: row, error } = await db
    .from('server_wish_tree_daily')
    .select('*')
    .eq('day_key', todayKey)
    .maybeSingle();
  if (error) throw error;
  return normalizeServerTreeRow(row, todayKey, nowMs, nowIso);
}

async function persistServerTree(db, treeRow, nowIso) {
  const payload = {
    day_key: treeRow.day_key,
    total_points: Math.max(0, Math.floor(Number(treeRow.total_points || 0))),
    bloom_started_at: treeRow.bloom_started_at || null,
    bloom_expires_at: treeRow.bloom_expires_at || null,
    top_donors: Array.isArray(treeRow.top_donors) ? treeRow.top_donors : [],
    updated_at: nowIso,
  };
  const { error } = await db
    .from('server_wish_tree_daily')
    .upsert(payload, { onConflict: 'day_key' });
  if (error) throw error;
  return payload;
}

function buildEmptyWishMultipliers() {
  return {
    expPct: 0,
    serverRainExpPct: 0,
    totalExpPct: 0,
    explorerTimeReducePct: 0,
    fishingRareBonusPct: 0,
    dongPhuTrocKhiReducePct: 0,
    serverRainTrocKhiReducePct: 0,
    dongPhuTrocKhiMult: 1,
    serverRainActive: false,
    serverRainExpiresAt: null,
    serverRainRemainingMs: 0,
    serverTreePoints: 0,
    serverTreeThreshold: WISH_CONSTANTS.SERVER_TREE_THRESHOLD,
    activeBuffs: {},
    activeBuffList: [],
    equippedTitleId: null,
    equippedTitleLabel: null,
    equippedTitleMeta: null,
    blessingPoints: 0,
  };
}

/**
 * Tra cứu nhẹ hệ số Phúc Lợi /uocnguyen & Mưa Hoa Tiên Giới toàn server.
 * An toàn tuyệt đối nếu bảng Ver 2.7 chưa chạy DDL migration: tự trả về 0% mặc định.
 */
export async function getActiveWishMultipliers(userId, opts = {}) {
  const db = getDb(opts);
  const cleanId = sanitizeUserId(userId);
  if (!db) return buildEmptyWishMultipliers();

  const now = toNowDate(opts.now);
  const nowMs = now.getTime();
  const todayKey = getVnDateKey(now);

  try {
    const [profileRes, treeRes] = await Promise.all([
      cleanId
        ? Promise.resolve(db.from('user_wish_profiles').select('*').eq('user_id', cleanId).maybeSingle()).catch(() => ({ data: null, error: { code: 'QUERY_ERR' } }))
        : Promise.resolve({ data: null, error: null }),
      Promise.resolve(db.from('server_wish_tree_daily').select('*').eq('day_key', todayKey).maybeSingle()).catch(() => ({ data: null, error: { code: 'QUERY_ERR' } })),
    ]);

    const rawProfile = (!profileRes?.error && profileRes?.data) ? profileRes.data : null;
    const rawTree = (!treeRes?.error && treeRes?.data) ? treeRes.data : null;

    const { buffMap, activeList } = buildActiveBuffSummary(rawProfile, nowMs);
    const serverTree = normalizeServerTreeRow(rawTree, todayKey, nowMs, now.toISOString());

    const expPct = buffMap.exp?.active ? WISH_LIFESTYLE_BUFF_BY_ID.exp.effect_value_pct : 0;
    const serverRainExpPct = serverTree.rain_active ? WISH_CONSTANTS.SERVER_RAIN_EXP_PCT : 0;
    const explorerTimeReducePct = buffMap.explorer?.active ? WISH_LIFESTYLE_BUFF_BY_ID.explorer.effect_value_pct : 0;
    const fishingRareBonusPct = buffMap.fishing?.active ? WISH_LIFESTYLE_BUFF_BY_ID.fishing.effect_value_pct : 0;
    const dongPhuTrocKhiReducePct = buffMap.dongphu?.active ? WISH_LIFESTYLE_BUFF_BY_ID.dongphu.effect_value_pct : 0;
    const serverRainTrocKhiReducePct = serverTree.rain_active ? WISH_CONSTANTS.SERVER_RAIN_TROC_KHI_REDUCE_PCT : 0;
    const dongPhuTrocKhiMult = Number(
      ((1 - dongPhuTrocKhiReducePct / 100) * (1 - serverRainTrocKhiReducePct / 100)).toFixed(6),
    );

    const eqTitleMeta = rawProfile?.equipped_title ? resolveWishTitleMeta(rawProfile.equipped_title) : null;

    return {
      expPct,
      serverRainExpPct,
      totalExpPct: expPct + serverRainExpPct,
      explorerTimeReducePct,
      fishingRareBonusPct,
      dongPhuTrocKhiReducePct,
      serverRainTrocKhiReducePct,
      dongPhuTrocKhiMult,
      serverRainActive: serverTree.rain_active,
      serverRainExpiresAt: serverTree.rain_active ? serverTree.bloom_expires_at : null,
      serverRainRemainingMs: serverTree.rain_remaining_ms,
      serverTreePoints: serverTree.total_points,
      serverTreeThreshold: serverTree.threshold,
      activeBuffs: buffMap,
      activeBuffList: activeList,
      equippedTitleId: eqTitleMeta ? eqTitleMeta.title_id : null,
      equippedTitleLabel: eqTitleMeta ? eqTitleMeta.title_label : null,
      equippedTitleMeta: eqTitleMeta || null,
      blessingPoints: Math.max(0, Math.floor(Number(rawProfile?.blessing_points || 0))),
    };
  } catch {
    return buildEmptyWishMultipliers();
  }
}

/**
 * Định dạng hiển thị /uocnguyen cho /profile đúng chuẩn guardrail (`•` cấp 1, `\u00A0\u00A0↳` cấp con 1 lớp).
 */
export function formatWishProfileLines(wishInfo = {}) {
  const lines = [];
  const activeList = Array.isArray(wishInfo?.activeBuffList) ? wishInfo.activeBuffList : [];
  if (wishInfo?.equippedTitleLabel) {
    lines.push(`• **Danh Hiệu Linh Thụ:** **« ${wishInfo.equippedTitleLabel} »**`);
  }
  if (activeList.length > 0 || wishInfo?.serverRainActive) {
    lines.push(`• **Phúc Lợi Ước Nguyện (${em('wish_blessing_point')} /uocnguyen):**`);
    for (const b of activeList) {
      lines.push(`\u00A0\u00A0↳ ${em(b.emoji_key, em('su_sparkle'))} **${b.name}:** ${b.effect_summary} *(còn ${b.remaining_text})*`);
    }
    if (wishInfo?.serverRainActive) {
      const remText = wishInfo.serverRainRemainingMs > 0 ? ` *(còn ${formatDurationShortVi(wishInfo.serverRainRemainingMs)})*` : '';
      lines.push(`\u00A0\u00A0↳ ${em('wish_tree_bloom', em('su_sparkle'))} **Mưa Hoa Tiên Giới:** +${WISH_CONSTANTS.SERVER_RAIN_EXP_PCT}% EXP & -${WISH_CONSTANTS.SERVER_RAIN_TROC_KHI_REDUCE_PCT}% Trọc Khí${remText}`);
    }
  }
  return lines;
}

/**
 * GET /api/uocnguyen/hub
 */
export async function getWishHub(userId, opts = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) {
    return buildBotGhostEmbedResult({
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      title: `${uiEm('ui_cross')} ID KHÔNG HỢP LỆ`,
      description: '• ID người dùng không hợp lệ.',
      color: '#ef4444',
    });
  }
  const db = getDb(opts);
  if (!db) {
    return buildBotGhostEmbedResult({
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      title: `${uiEm('ui_warn')} HỆ THỐNG ĐANG BẢO TRÌ`,
      description: '• Cơ sở dữ liệu chưa sẵn sàng.',
      color: '#ef4444',
    });
  }

  const now = toNowDate(opts.now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const todayKey = getVnDateKey(now);
  const weekKey = getWishWeekKey(now);

  return withGlobalUserLock(uid, async () => {
    const [profile, serverTree, voucherRes] = await Promise.all([
      fetchWishProfileOrThrow(db, uid, todayKey, weekKey, nowIso),
      fetchServerTreeOrThrow(db, todayKey, nowMs, nowIso),
      Promise.resolve(
        db.from('user_inventory').select('quantity').eq('user_id', uid).eq('item_id', 'wish_silk_ribbon').maybeSingle(),
      ).catch(() => ({ data: null })),
    ]);

    const voucherQty = Math.max(0, Math.floor(Number(voucherRes?.data?.quantity || 0)));
    const { buffMap, activeList } = buildActiveBuffSummary(profile, nowMs);
    const ltSpentToday = computeDailyLtSpentToday(profile);
    const canClaimBloom = serverTree.is_full_bloom
      && profile.tree_points_today >= 1
      && profile.bloom_claimed_date !== todayKey;

    const treeIcon = em(serverTree.icon_key, em('su_sparkle'));
    const bpIcon = em('wish_blessing_point', em('su_sparkle'));
    const ltIcon = em('su_linhthach');

    const lines = [
      `• ${treeIcon} **Cây Linh Thụ Toàn Server (${todayKey}):** **${serverTree.total_points}/${serverTree.threshold} điểm** *(${serverTree.progress_pct}%)*`,
      serverTree.rain_active
        ? `\u00A0\u00A0↳ ${em('wish_tree_bloom')} **Mưa Hoa Tiên Giới đang kích hoạt:** +${WISH_CONSTANTS.SERVER_RAIN_EXP_PCT}% EXP & -${WISH_CONSTANTS.SERVER_RAIN_TROC_KHI_REDUCE_PCT}% Trọc Khí *(còn ${serverTree.rain_remaining_text})*`
        : serverTree.is_full_bloom
          ? `\u00A0\u00A0↳ Cây đã nở hoa rực rỡ hôm nay! Thành viên đã góp lễ vật có thể bấm **Hái Lộc Linh Thụ** (1/ngày).`
          : `\u00A0\u00A0↳ Còn thiếu **${Math.max(0, serverTree.threshold - serverTree.total_points)} điểm** để bật **Mưa Hoa Tiên Giới** 2 giờ cho toàn server.`,
      `• ${bpIcon} **Túi Phúc Duyên của bạn:** **${profile.blessing_points.toLocaleString('vi-VN')} điểm** *(Tích lũy: ${profile.lifetime_points.toLocaleString('vi-VN')})*`,
      `\u00A0\u00A0↳ Đóng góp Linh Thụ hôm nay: **${profile.tree_points_today} điểm** • Hái Lộc hôm nay: **${profile.bloom_claimed_date === todayKey ? 'Đã hái (1/1)' : (canClaimBloom ? 'Sẵn sàng!' : 'Chưa mở khóa')}**`,
      `• **Lượt dâng lễ hôm nay (Reset 00:00 UTC+7 • ${ltSpentToday.toLocaleString('vi-VN')}/46.000 ${ltIcon}):**`,
      `\u00A0\u00A0↳ ${em('wish_silk_ribbon')} **Treo Dải Lụa (2.000 LT):** **${WISH_OFFERING_BY_ID.silk_ribbon.daily_limit - profile.silk_used}/${WISH_OFFERING_BY_ID.silk_ribbon.daily_limit}** lượt${voucherQty > 0 ? ` *(Đang có **${voucherQty}** phiếu miễn phí)*` : ''}`,
      `\u00A0\u00A0↳ ${em('wish_sky_lantern')} **Thả Hoa Đăng (6.000 LT):** **${WISH_OFFERING_BY_ID.sky_lantern.daily_limit - profile.sky_used}/${WISH_OFFERING_BY_ID.sky_lantern.daily_limit}** lượt`,
      `\u00A0\u00A0↳ ${em('wish_celestial_lantern')} **Dâng Đèn Thiên Hà (18.000 LT):** **${WISH_OFFERING_BY_ID.celestial_lantern.daily_limit - profile.celestial_used}/${WISH_OFFERING_BY_ID.celestial_lantern.daily_limit}** lượt`,
    ];

    if (activeList.length > 0) {
      lines.push(`• **Phúc Lợi Sinh Hoạt đang bật (${activeList.length}/4 • Trần 12g):**`);
      for (const b of activeList) {
        lines.push(`\u00A0\u00A0↳ ${em(b.emoji_key)} **${b.name}:** ${b.effect_summary} *(còn ${b.remaining_text})*`);
      }
    } else {
      lines.push(`• **Phúc Lợi Sinh Hoạt đang bật:** Chưa có *(Thả Hoa Đăng hoặc Đèn Thiên Hà để kích hoạt 3–6 giờ)*.`);
    }

    const eqMeta = profile.equipped_title ? resolveWishTitleMeta(profile.equipped_title) : null;
    lines.push(
      eqMeta
        ? `• **Danh Hiệu Linh Thụ đang đeo:** **« ${eqMeta.title_label} »** *(Sở hữu ${profile.owned_titles.length}/3)*`
        : `• **Danh Hiệu Linh Thụ đang đeo:** Chưa đeo *(Sở hữu ${profile.owned_titles.length}/3 — đổi tại Quầy Phúc Duyên)*`,
    );

    const heroAsset = serverTree.is_full_bloom
      ? publicAssetUrl('assets/badges/wish_tree_bloom.webp')
      : publicAssetUrl('assets/badges/wish_tree_idle.webp');

    return buildBotGhostEmbedResult({
      success: true,
      status: 200,
      title: `${treeIcon} LINH THỤ ƯỚC NGUYỆN & THẢ HOA ĐĂNG`,
      description: lines.join('\n'),
      color: serverTree.is_full_bloom ? '#f472b6' : '#38bdf8',
      imageUrl: heroAsset,
      footer: '0% Sức mạnh PvP • Reset hàng ngày lúc 00:00 UTC+7',
      components: buildWishHubComponents(profile, serverTree, voucherQty > 0),
      extra: {
        user_id: uid,
        profile: {
          ...profile,
          voucher_qty: voucherQty,
          daily_lt_spent_today: ltSpentToday,
          daily_lt_cap: WISH_CONSTANTS.DAILY_LT_CAP,
          silk_remaining: Math.max(0, WISH_OFFERING_BY_ID.silk_ribbon.daily_limit - profile.silk_used),
          sky_remaining: Math.max(0, WISH_OFFERING_BY_ID.sky_lantern.daily_limit - profile.sky_used),
          celestial_remaining: Math.max(0, WISH_OFFERING_BY_ID.celestial_lantern.daily_limit - profile.celestial_used),
          can_claim_bloom: canClaimBloom,
          bloom_claimed_today: profile.bloom_claimed_date === todayKey,
          active_buffs: buffMap,
          active_buff_list: activeList,
        },
        server_tree: serverTree,
        tiers: WISH_OFFERING_TIERS,
        lifestyle_buffs: WISH_LIFESTYLE_BUFFS,
        shop_items: WISH_BLESSING_SHOP_ITEMS.map((item) => ({
          ...item,
          owned: item.kind === 'title' ? profile.owned_titles.includes(item.title_id) : false,
          weekly_bought: item.weekly_limit ? Number(profile.weekly_shop_counts?.[item.shop_id] || 0) : 0,
        })),
      },
    });
  });
}

/**
 * POST /api/uocnguyen/offer
 */
export async function makeWishOffering(userId, tierOrOpts, maybeOpts = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) {
    return buildBotGhostEmbedResult({
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      title: `${uiEm('ui_cross')} ID KHÔNG HỢP LỆ`,
      description: '• ID người dùng không hợp lệ.',
      color: '#ef4444',
    });
  }

  let tierInput = tierOrOpts;
  let opts = maybeOpts && typeof maybeOpts === 'object' ? { ...maybeOpts } : {};
  if (tierOrOpts && typeof tierOrOpts === 'object' && !Array.isArray(tierOrOpts)) {
    opts = { ...tierOrOpts };
    tierInput = opts.tier || opts.tierId || opts.tier_id || opts.offering || opts.loai;
  }

  const tier = resolveWishOfferingTier(tierInput);
  if (!tier) {
    return buildBotGhostEmbedResult({
      success: false,
      status: 400,
      error: 'INVALID_WISH_TIER',
      title: `${uiEm('ui_cross')} NẤC LỄ VẬT KHÔNG HỢP LỆ`,
      description: '• Vui lòng chọn 1 trong 3 lễ vật: `silk_ribbon` (Treo Dải Lụa), `sky_lantern` (Thả Hoa Đăng), hoặc `celestial_lantern` (Dâng Đèn Thiên Hà).',
      color: '#ef4444',
    });
  }

  const db = getDb(opts);
  if (!db) {
    return buildBotGhostEmbedResult({
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      title: `${uiEm('ui_warn')} HỆ THỐNG ĐANG BẢO TRÌ`,
      description: '• Cơ sở dữ liệu chưa sẵn sàng.',
      color: '#ef4444',
    });
  }

  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;
  const now = toNowDate(opts.now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const todayKey = getVnDateKey(now);
  const weekKey = getWishWeekKey(now);
  const payWith = String(opts.payWith || opts.pay_with || 'auto').trim().toLowerCase();

  const userOutcome = await withGlobalUserLock(uid, async () => {
    const [{ data: userRow, error: userErr }, profile] = await Promise.all([
      db.from('users').select('user_id, username, linh_thach').eq('user_id', uid).maybeSingle(),
      fetchWishProfileOrThrow(db, uid, todayKey, weekKey, nowIso),
    ]);
    if (userErr) throw userErr;
    if (!userRow) {
      return {
        earlyResponse: buildBotGhostEmbedResult({
          success: false,
          status: 404,
          error: 'USER_NOT_FOUND',
          title: `${uiEm('ui_cross')} KHÔNG TÌM THẤY HỒ SƠ TU SĨ`,
          description: '• Bạn chưa có hồ sơ tu tiên trong máy chủ.',
          color: '#ef4444',
        }),
      };
    }

    const usedCount = Math.max(0, Number(profile[tier.counter_col] || 0));
    if (usedCount >= tier.daily_limit) {
      return {
        earlyResponse: buildBotGhostEmbedResult({
          success: false,
          status: 200,
          error: 'DAILY_TIER_LIMIT_REACHED',
          title: `${uiEm('ui_clock_timer')} ĐÃ ĐẠT GIỚI HẠN NGÀY`,
          description: `• Bạn đã hoàn thành **${tier.daily_limit}/${tier.daily_limit}** lượt **${tier.name}** hôm nay (reset lúc **00:00 UTC+7**).`,
          color: '#f59e0b',
        }),
      };
    }

    let wantVoucher = false;
    let usedVoucher = false;
    let paidLt = 0;

    if (tier.supports_voucher_item_id && payWith !== 'lt') {
      const { data: vRow } = await db
        .from('user_inventory')
        .select('quantity')
        .eq('user_id', uid)
        .eq('item_id', tier.supports_voucher_item_id)
        .maybeSingle();
      const vQty = Math.max(0, Math.floor(Number(vRow?.quantity || 0)));

      if (vQty > 0) {
        wantVoucher = true;
      } else if (payWith === 'voucher') {
        return {
          earlyResponse: buildBotGhostEmbedResult({
            success: false,
            status: 400,
            error: 'VOUCHER_NOT_AVAILABLE',
            title: `${uiEm('ui_cross')} KHÔNG CÓ PHIẾU DẢI LỤA MIỄN PHÍ`,
            description: '• Bạn không có **Dải Lụa Cầu Phúc Miễn Phí** (`wish_silk_ribbon`) trong túi đồ. Hãy chọn dâng bằng **2.000 LT**!',
            color: '#ef4444',
          }),
        };
      }
    }

    if (!wantVoucher) {
      const spentToday = computeDailyLtSpentToday(profile);
      if (spentToday + tier.cost_lt > WISH_CONSTANTS.DAILY_LT_CAP) {
        return {
          earlyResponse: buildBotGhostEmbedResult({
            success: false,
            status: 200,
            error: 'DAILY_LT_CAP_REACHED',
            title: `${uiEm('ui_clock_timer')} ĐẠT TRẦN 46.000 LT/NGÀY`,
            description: `• Mức dâng lễ tự nguyện đã chạm trần **${WISH_CONSTANTS.DAILY_LT_CAP.toLocaleString('vi-VN')} LT/ngày**.`,
            color: '#f59e0b',
          }),
        };
      }
      if (Number(userRow.linh_thach || 0) < tier.cost_lt) {
        return {
          earlyResponse: buildBotGhostEmbedResult({
            success: false,
            status: 400,
            error: 'INSUFFICIENT_LINH_THACH',
            title: `${uiEm('ui_cross')} KHÔNG ĐỦ LINH THẠCH`,
            description: `• Cần **${tier.cost_lt.toLocaleString('vi-VN')}** ${em('su_linhthach')} để thực hiện **${tier.name}** (Hiện có: **${Number(userRow.linh_thach || 0).toLocaleString('vi-VN')}**).`,
            color: '#ef4444',
          }),
        };
      }
    }

    // Prepare Lifestyle Buff selection & next profile state BEFORE payment/drops so CAS commits quota atomically first
    const rawBuffInput = opts.buffType || opts.buff_type || opts.buff || opts.phuc_loi || opts.loai_buff;
    const requestedBuff = resolveWishBuffType(rawBuffInput);
    const appliedBuffIds = [];

    const prevProfile = cloneWishProfile(profile);
    const prevUpdatedAt = prevProfile.updated_at || null;
    const nextProfile = cloneWishProfile(profile);

    if (tier.buff_hours > 0) {
      if (tier.allow_all_round_buff && (requestedBuff === 'all' || !requestedBuff)) {
        for (const bMeta of WISH_LIFESTYLE_BUFFS) {
          appliedBuffIds.push(bMeta.buff_id);
        }
      } else if (requestedBuff && requestedBuff !== 'all') {
        appliedBuffIds.push(requestedBuff);
      } else {
        const idx = Math.min(
          WISH_LIFESTYLE_BUFFS.length - 1,
          Math.floor((Number(rng()) || 0) * WISH_LIFESTYLE_BUFFS.length),
        );
        appliedBuffIds.push(WISH_LIFESTYLE_BUFFS[idx].buff_id);
      }

      const addMs = tier.buff_hours * 3600_000;
      const capMs = nowMs + WISH_CONSTANTS.MAX_LIFESTYLE_BUFF_MS;
      for (const buffId of appliedBuffIds) {
        const bMeta = WISH_LIFESTYLE_BUFF_BY_ID[buffId];
        if (!bMeta) continue;
        const baseMs = isFutureTs(nextProfile[bMeta.column], nowMs) ? Date.parse(nextProfile[bMeta.column]) : nowMs;
        const nextMs = Math.min(capMs, baseMs + addMs);
        nextProfile[bMeta.column] = new Date(nextMs).toISOString();
      }
    }

    nextProfile[tier.counter_col] = usedCount + 1;
    if (wantVoucher && tier.tier_id === 'silk_ribbon') {
      nextProfile.silk_vouchers_used = Math.max(0, Number(nextProfile.silk_vouchers_used || 0)) + 1;
    }
    nextProfile.blessing_points += tier.blessing_points;
    nextProfile.lifetime_points += tier.blessing_points;
    nextProfile.tree_points_today += tier.tree_points;

    // Step 1: Write-Ahead Optimistic CAS reserves daily quota & profile counters across nodes
    const casRes = await commitWishProfileCas(db, nextProfile, { prevUpdatedAt, nowIso });
    if (!casRes.ok) {
      return {
        earlyResponse: buildBotGhostEmbedResult({
          success: false,
          status: 409,
          error: 'CONCURRENT_STATE_CONFLICT',
          title: `${uiEm('ui_clock_timer')} HỒ SƠ ĐANG CẬP NHẬT`,
          description: '• Trạng thái Linh Thụ vừa thay đổi trên phiên khác. Vui lòng thử lại sau giây lát!',
          color: '#f59e0b',
        }),
      };
    }
    const committedUpdatedAt = casRes.payload.updated_at;
    Object.assign(profile, casRes.payload);

    // Step 2: Debit voucher or LT after CAS commit (restore CAS on deterministic pre-commit debit rejection)
    if (wantVoucher) {
      const deductVoucher = await adjustInventoryQtyAtomic(
        uid,
        tier.supports_voucher_item_id,
        'consumable',
        -1,
        null,
        { client: db },
      );
      if (!deductVoucher?.ok) {
        if (!isAmbiguousNetworkError(deductVoucher?.error)) {
          await restoreWishProfileSafe(db, prevProfile, committedUpdatedAt, 'makeWishOffering:voucher_debit');
          Object.assign(profile, prevProfile);
        }
        return {
          earlyResponse: buildBotGhostEmbedResult({
            success: false,
            status: 400,
            error: 'VOUCHER_DEDUCT_FAILED',
            title: `${uiEm('ui_cross')} KHÔNG THỂ TRỪ PHIẾU DẢI LỤA`,
            description: '• Phiếu Dải Lụa Cầu Phúc Miễn Phí vừa hết hoặc đang thay đổi. Vui lòng thử lại.',
            color: '#ef4444',
          }),
        };
      }
      usedVoucher = true;
    } else {
      const ltRes = await adjustUserLinhThachAtomic(uid, -tier.cost_lt, { client: db });
      if (!ltRes?.ok) {
        if (!isAmbiguousNetworkError(ltRes?.error)) {
          await restoreWishProfileSafe(db, prevProfile, committedUpdatedAt, 'makeWishOffering:lt_debit');
          Object.assign(profile, prevProfile);
        }
        return {
          earlyResponse: buildBotGhostEmbedResult({
            success: false,
            status: 400,
            error: 'INSUFFICIENT_LINH_THACH',
            title: `${uiEm('ui_cross')} KHÔNG ĐỦ LINH THẠCH`,
            description: `• Cần **${tier.cost_lt.toLocaleString('vi-VN')}** ${em('su_linhthach')} để thực hiện **${tier.name}** (Hiện có: **${Number(ltRes?.newBalance ?? userRow.linh_thach ?? 0).toLocaleString('vi-VN')}**).`,
            color: '#ef4444',
          }),
        };
      }
      paidLt = tier.cost_lt;
    }

    const rollbackPayment = async () => {
      if (usedVoucher && tier.supports_voucher_item_id) {
        const rb = await adjustInventoryQtyAtomic(uid, tier.supports_voucher_item_id, 'consumable', 1, 20, { client: db }).catch((e) => ({ ok: false, error: e?.message || String(e) }));
        if (!rb?.ok) {
          console.error('[WishTree] CRITICAL voucher refund failed in makeWishOffering:', uid, rb?.error);
        }
      } else if (paidLt > 0) {
        const rb = await adjustUserLinhThachAtomic(uid, paidLt, { client: db }).catch((e) => ({ ok: false, error: e?.message || String(e) }));
        if (!rb?.ok) {
          console.error('[WishTree] CRITICAL LT refund failed in makeWishOffering:', uid, paidLt, rb?.error);
        }
      }
    };

    // Step 3: Roll and grant non-PvP consumable drops; revoke any earlier drops before refunding payment
    const rolledDrops = [];
    const grantedSummary = new Map();
    const actuallyGrantedDrops = [];
    for (let i = 0; i < tier.gift_rolls; i += 1) {
      const pick = rollWeightedDrop(tier.drops, rng);
      if (!pick || WISH_FORBIDDEN_DROP_SET.has(pick.item_id)) continue;
      const qty = Math.max(1, Math.floor(Number(pick.qty || 1)));
      rolledDrops.push({ item_id: pick.item_id, qty, name: pick.name || ALL_CONSUMABLE_BY_ID[pick.item_id]?.name || pick.item_id });
    }

    try {
      for (const drop of rolledDrops) {
        const grantRes = await grantInventoryItemCapped(db, uid, drop.item_id, drop.qty, { category: 'consumable' });
        const actualQty = Number(grantRes?.grantedQty || 0);
        if (!grantRes?.ok && !grantRes?.capped) {
          throw new Error(grantRes?.error || `GRANT_FAILED_${drop.item_id}`);
        }
        if (actualQty > 0) {
          actuallyGrantedDrops.push({ item_id: drop.item_id, qty: actualQty });
        }
        const prev = grantedSummary.get(drop.item_id) || {
          item_id: drop.item_id,
          name: drop.name,
          rolled_qty: 0,
          granted_qty: 0,
          capped: false,
        };
        prev.rolled_qty += drop.qty;
        prev.granted_qty += actualQty;
        if (grantRes?.capped) prev.capped = true;
        grantedSummary.set(drop.item_id, prev);
      }
    } catch (err) {
      let allRevoked = true;
      for (const granted of actuallyGrantedDrops) {
        const rev = await adjustInventoryQtyAtomic(uid, granted.item_id, 'consumable', -granted.qty, null, { client: db }).catch((e) => ({ ok: false, error: e?.message || String(e) }));
        if (!rev?.ok) {
          allRevoked = false;
          console.error('[WishTree] CRITICAL failed to revoke partial drop during rollback:', uid, granted, rev?.error);
        }
      }
      if (allRevoked) {
        await rollbackPayment();
        await restoreWishProfileSafe(db, prevProfile, committedUpdatedAt, 'makeWishOffering:drop_rollback');
        Object.assign(profile, prevProfile);
      } else {
        console.error('[WishTree] CRITICAL skipping payment refund because earlier drops could not be revoked:', uid, tier.tier_id, paidLt);
      }
      throw err;
    }

    // Step 4: Best-effort Active Pet Bond (+6 on Treo Dải Lụa) & Dong Phu instant vent (isolated so post-commit errors never lose/refund offering)
    let bondGranted = 0;
    let activePetName = null;
    if (tier.bond_points > 0) {
      try {
        const { data: activePet } = await db
          .from('user_pets')
          .select('pet_id, pet_type, pet_name, is_evolved, affection_points, affection_tier')
          .eq('user_id', uid)
          .eq('is_active', true)
          .limit(1)
          .maybeSingle();
        if (activePet && activePet.pet_id != null) {
          const petMeta = PET_BY_TYPE[activePet.pet_type] || {};
          const curAffection = Math.max(0, Math.floor(Number(activePet.affection_points || 0)));
          const nextBondPoints = curAffection + tier.bond_points;
          const bondState = computeBondTierState(activePet, nextBondPoints);
          const { error: petUpdateErr } = await db
            .from('user_pets')
            .update({
              affection_points: bondState.points,
              affection_tier: bondState.tier,
            })
            .eq('pet_id', activePet.pet_id);
          if (!petUpdateErr) {
            bondGranted = Math.max(0, bondState.points - curAffection);
            activePetName = activePet.pet_name || petMeta?.pet_name || activePet.pet_type;
          }
        }
      } catch {
        // Bỏ qua nếu test không mock bảng user_pets
      }
    }

    let dongPhuVentedPct = 0;
    if (appliedBuffIds.includes('dongphu')) {
      try {
        const ventRes = await ventTrocKhiInstantForWish(uid, {
          ventPct: WISH_CONSTANTS.DONG_PHU_INSTANT_VENT_PCT,
          now,
          supabase: db,
        });
        if (ventRes?.success) {
          dongPhuVentedPct = Number(ventRes.vented_pct || 0);
        }
      } catch {
        // Best-effort instant vent; offering already safely committed
      }
    }

    invalidateInventoryCache(uid);

    return {
      earlyResponse: null,
      userRow,
      profile,
      paidLt,
      usedVoucher,
      grantedSummary,
      bondGranted,
      activePetName,
      appliedBuffIds,
      dongPhuVentedPct,
    };
  });

  if (userOutcome.earlyResponse) {
    return userOutcome.earlyResponse;
  }

  const {
    userRow,
    profile,
    paidLt,
    usedVoucher,
    grantedSummary,
    bondGranted,
    activePetName,
    appliedBuffIds,
    dongPhuVentedPct,
  } = userOutcome;

  // Serialize Server Wish Tree increments across concurrent offerings outside the per-user lock
  const { updatedServerTree, triggeredServerBloom } = await withGlobalUserLock('__server_wish_tree__', async () => {
    const serverTree = await fetchServerTreeOrThrow(db, todayKey, nowMs, nowIso);
    const nextTreePoints = serverTree.total_points + tier.tree_points;
    let nextBloomStartedAt = serverTree.bloom_started_at;
    let nextBloomExpiresAt = serverTree.bloom_expires_at;
    let triggered = false;
    if (!nextBloomStartedAt && nextTreePoints >= WISH_CONSTANTS.SERVER_TREE_THRESHOLD) {
      nextBloomStartedAt = nowIso;
      nextBloomExpiresAt = new Date(nowMs + WISH_CONSTANTS.SERVER_BLOOM_DURATION_MS).toISOString();
      triggered = true;
    }

    let nextDonors = [...serverTree.top_donors];
    if (tier.records_donor_board) {
      const displayName = String(opts.username || userRow.username || `Tu Sĩ ${uid.slice(-4)}`).trim();
      const existingIdx = nextDonors.findIndex((d) => d.user_id === uid);
      if (existingIdx >= 0) {
        const prev = nextDonors[existingIdx];
        nextDonors[existingIdx] = {
          ...prev,
          username: displayName,
          celestial_count: prev.celestial_count + 1,
          tree_points: prev.tree_points + tier.tree_points,
          blessing_points: prev.blessing_points + tier.blessing_points,
          last_offered_at: nowIso,
        };
      } else {
        nextDonors.push({
          user_id: uid,
          username: displayName,
          celestial_count: 1,
          tree_points: tier.tree_points,
          blessing_points: tier.blessing_points,
          last_offered_at: nowIso,
        });
      }
      nextDonors = nextDonors
        .sort((a, b) => (b.celestial_count - a.celestial_count) || (b.tree_points - a.tree_points))
        .slice(0, WISH_CONSTANTS.DONOR_BOARD_LIMIT);
    }

    const updatedRaw = await persistServerTree(db, {
      day_key: todayKey,
      total_points: nextTreePoints,
      bloom_started_at: nextBloomStartedAt,
      bloom_expires_at: nextBloomExpiresAt,
      top_donors: nextDonors,
    }, nowIso);

    return {
      updatedServerTree: normalizeServerTreeRow(updatedRaw, todayKey, nowMs, nowIso),
      triggeredServerBloom: triggered,
    };
  });

  const dropLines = [...grantedSummary.values()].map((d) => {
    const icon = itemEmoji(d.item_id, em('su_sparkle'));
    const capTag = d.capped ? ' *(túi đã chạm trần)*' : '';
    return `\u00A0\u00A0↳ ${icon} **${d.name}** ×${d.granted_qty}${capTag}`;
  });

  const buffLines = appliedBuffIds.map((id) => {
    const meta = WISH_LIFESTYLE_BUFF_BY_ID[id];
    const remMs = Math.max(0, Date.parse(profile[meta.column]) - nowMs);
    const extraVent = id === 'dongphu' && dongPhuVentedPct > 0
      ? ` *(Xả ngay -${dongPhuVentedPct.toFixed(1).replace(/\.0$/, '')}% Trọc Khí)*`
      : '';
    return `\u00A0\u00A0↳ ${em(meta.emoji_key)} **${meta.name} (+${tier.buff_hours}g):** ${meta.effect_summary}${extraVent} *(còn ${formatDurationShortVi(remMs)} / tối đa 12g)*`;
  });

  const payText = usedVoucher
    ? `**1× ${tier.name} (Miễn Phí)**`
    : `**${paidLt.toLocaleString('vi-VN')}** ${em('su_linhthach')}`;

  const descLines = [
    `• ${em(tier.emoji_key)} Đã hoàn thành **${tier.name}** *(Chi phí: ${payText} • Lượt hôm nay: **${profile[tier.counter_col]}/${tier.daily_limit}**)*`,
    `• ${em('wish_blessing_point')} **Phúc Duyên nhận được:** **+${tier.blessing_points} điểm** *(Tổng hiện có: **${profile.blessing_points.toLocaleString('vi-VN')} điểm**)*`,
    `• ${em(updatedServerTree.icon_key)} **Cây Linh Thụ Toàn Server:** **+${tier.tree_points} điểm** → **${updatedServerTree.total_points}/${updatedServerTree.threshold} điểm**`,
  ];

  if (bondGranted > 0) {
    descLines.push(`\u00A0\u00A0↳ **Thiện Cảm Linh Thú (${activePetName}):** **+${bondGranted} điểm**`);
  }
  if (triggeredServerBloom) {
    descLines.push(`\u00A0\u00A0↳ ${em('wish_tree_bloom')} **CHẠM MỐC 50/50 — KÍCH HOẠT MƯA HOA TIÊN GIỚI 2 GIỜ!** *(+12% EXP & -15% Trọc Khí toàn server + mở Hái Lộc Linh Thụ)*`);
  }
  if (dropLines.length > 0) {
    descLines.push('• **Quà Tiêu Hao Sinh Hoạt nhận được:**');
    descLines.push(...dropLines);
  }
  if (buffLines.length > 0) {
    descLines.push(`• **Phúc Lợi Sinh Hoạt đã kích hoạt (+${tier.buff_hours}g):**`);
    descLines.push(...buffLines);
  }
  if (tier.records_donor_board) {
    descLines.push(`• **Bảng Công Đức:** Đã ghi danh **Dâng Đèn Thiên Hà** trong ngày ${todayKey}!`);
  }

  return buildBotGhostEmbedResult({
    success: true,
    status: 200,
    title: `${em(tier.emoji_key)} ${tier.name.toUpperCase()} THÀNH CÔNG`,
    description: descLines.join('\n'),
    color: triggeredServerBloom ? '#f472b6' : '#38bdf8',
    imageUrl: publicAssetUrl(tier.asset_path),
    footer: '0% Sức mạnh PvP • Chúc Tu Sĩ an nhiên đắc đạo',
    extra: {
      user_id: uid,
      tier_id: tier.tier_id,
      paid_lt: paidLt,
      used_voucher: usedVoucher,
      drops: [...grantedSummary.values()],
      buff_applied: appliedBuffIds,
      buff_hours_added: tier.buff_hours,
      dong_phu_vented_pct: dongPhuVentedPct,
      bond_granted: bondGranted,
      blessing_points_added: tier.blessing_points,
      blessing_points: profile.blessing_points,
      tree_points_added: tier.tree_points,
      triggered_server_bloom: triggeredServerBloom,
      server_tree: updatedServerTree,
      profile,
    },
  });
}

/**
 * POST /api/uocnguyen/claim-bloom
 */
export async function claimWishTreeBloom(userId, opts = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) {
    return buildBotGhostEmbedResult({
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      title: `${uiEm('ui_cross')} ID KHÔNG HỢP LỆ`,
      description: '• ID người dùng không hợp lệ.',
      color: '#ef4444',
    });
  }
  const db = getDb(opts);
  if (!db) {
    return buildBotGhostEmbedResult({
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      title: `${uiEm('ui_warn')} HỆ THỐNG ĐANG BẢO TRÌ`,
      description: '• Cơ sở dữ liệu chưa sẵn sàng.',
      color: '#ef4444',
    });
  }

  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;
  const now = toNowDate(opts.now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const todayKey = getVnDateKey(now);
  const weekKey = getWishWeekKey(now);

  return withGlobalUserLock(uid, async () => {
    const [profile, serverTree] = await Promise.all([
      fetchWishProfileOrThrow(db, uid, todayKey, weekKey, nowIso),
      fetchServerTreeOrThrow(db, todayKey, nowMs, nowIso),
    ]);

    if (!serverTree.is_full_bloom) {
      return buildBotGhostEmbedResult({
        success: false,
        status: 200,
        error: 'TREE_NOT_BLOOMED',
        title: `${em('wish_tree_idle')} LINH THỤ CHƯA NỞ HOA`,
        description: `• Cây Linh Thụ hôm nay mới đạt **${serverTree.total_points}/${serverTree.threshold} điểm** — hãy cùng đồng đạo thắp thêm Hoa Đăng đạt mốc **${serverTree.threshold}/50** để Hái Lộc!`,
        color: '#f59e0b',
      });
    }

    if (profile.tree_points_today < 1) {
      return buildBotGhostEmbedResult({
        success: false,
        status: 200,
        error: 'NOT_CONTRIBUTOR_TODAY',
        title: `${uiEm('ui_lock')} CHƯA ĐÓNG GÓP LỄ VẬT HÔM NAY`,
        description: '• Chỉ những Tu Sĩ đã dâng ít nhất **1 lễ vật** trong ngày hôm nay mới có thể **Hái Lộc Linh Thụ**!',
        color: '#ef4444',
      });
    }

    if (profile.bloom_claimed_date === todayKey) {
      return buildBotGhostEmbedResult({
        success: false,
        status: 200,
        error: 'BLOOM_ALREADY_CLAIMED',
        title: `${uiEm('ui_clock_timer')} ĐÃ HÁI LỘC HÔM NAY`,
        description: '• Bạn đã **Hái Lộc Linh Thụ** 1/1 lần hôm nay rồi. Hẹn ngày mai sau **00:00 UTC+7** nhé!',
        color: '#f59e0b',
      });
    }

    // Step 1: Commit daily bloom claim via Write-Ahead Optimistic CAS BEFORE granting LT, item drop, or essence
    const prevProfile = cloneWishProfile(profile);
    const prevUpdatedAt = prevProfile.updated_at || null;
    const nextProfile = cloneWishProfile(profile);
    nextProfile.blessing_points += WISH_BLOOM_BONUS_REWARDS.blessing_points;
    nextProfile.lifetime_points += WISH_BLOOM_BONUS_REWARDS.blessing_points;
    nextProfile.bloom_claimed_date = todayKey;

    const casRes = await commitWishProfileCas(db, nextProfile, { prevUpdatedAt, nowIso });
    if (!casRes.ok) {
      return buildBotGhostEmbedResult({
        success: false,
        status: 409,
        error: 'BLOOM_ALREADY_CLAIMED',
        title: `${uiEm('ui_clock_timer')} ĐÃ HÁI LỘC HÔM NAY`,
        description: '• Lượt **Hái Lộc Linh Thụ** hôm nay đã được ghi nhận ở phiên khác!',
        color: '#f59e0b',
      });
    }
    const committedUpdatedAt = casRes.payload.updated_at;
    Object.assign(profile, casRes.payload);

    // Step 2: Grant +600 LT and strictly verify result
    const ltRes = await adjustUserLinhThachAtomic(uid, WISH_BLOOM_BONUS_REWARDS.linh_thach, { client: db });
    if (!ltRes?.ok) {
      if (!isAmbiguousNetworkError(ltRes?.error)) {
        await restoreWishProfileSafe(db, prevProfile, committedUpdatedAt, 'claimWishTreeBloom:lt_failed');
        Object.assign(profile, prevProfile);
      } else {
        console.error('[WishTree] CRITICAL ambiguous LT timeout after bloom CAS commit — NOT reverting bloom_claimed_date:', uid, ltRes?.error);
      }
      return buildBotGhostEmbedResult({
        success: false,
        status: 500,
        error: ltRes?.error || 'BLOOM_LT_GRANT_FAILED',
        title: `${uiEm('ui_cross')} CỘNG LINH THẠCH HÁI LỘC THẤT BẠI`,
        description: '• Hệ thống chưa thể cộng Linh Thạch Hái Lộc. Vui lòng thử lại sau giây lát.',
        color: '#ef4444',
      });
    }

    // Step 3: Grant bloom drop (if deterministic grant fails, rollback LT + CAS cleanly)
    const pickedDrop = rollWeightedDrop(WISH_BLOOM_LOOT_POOL, rng);
    const dropQty = pickedDrop ? Math.max(1, Math.floor(Number(pickedDrop.qty || 1))) : 0;
    let grantedItem = null;

    if (pickedDrop && !WISH_FORBIDDEN_DROP_SET.has(pickedDrop.item_id)) {
      const grantRes = await grantInventoryItemCapped(db, uid, pickedDrop.item_id, dropQty, { category: 'consumable' });
      if (!grantRes?.ok && !grantRes?.capped) {
        const rbLt = await adjustUserLinhThachAtomic(uid, -WISH_BLOOM_BONUS_REWARDS.linh_thach, { client: db }).catch((e) => ({ ok: false, error: e?.message || String(e) }));
        if (rbLt?.ok) {
          await restoreWishProfileSafe(db, prevProfile, committedUpdatedAt, 'claimWishTreeBloom:drop_failed');
          Object.assign(profile, prevProfile);
        } else {
          console.error('[WishTree] CRITICAL bloom LT rollback failed after drop error — keeping bloom_claimed_date committed:', uid, rbLt?.error);
        }
        throw new Error(grantRes?.error || 'BLOOM_DROP_GRANT_FAILED');
      }
      grantedItem = {
        item_id: pickedDrop.item_id,
        name: pickedDrop.name,
        qty: Number(grantRes?.grantedQty || 0),
        capped: Boolean(grantRes?.capped),
      };
    }

    // Step 4: Atomic Linh Quả grant (best-effort if minimal test schema lacks farm_essence)
    try {
      const { data: uRow } = await db.from('users').select('user_id, farm_essence').eq('user_id', uid).maybeSingle();
      if (uRow && uRow.farm_essence !== undefined) {
        await adjustUserFarmEssenceAtomic(uid, WISH_BLOOM_BONUS_REWARDS.farm_essence, { client: db });
      }
    } catch {
      // Bỏ qua nếu schema rút gọn không có farm_essence
    }

    invalidateInventoryCache(uid);

    const lines = [
      `• ${em('wish_tree_bloom')} Bạn đã **Hái Lộc Linh Thụ** từ nhánh hoa rực rỡ hôm nay!`,
      `\u00A0\u00A0↳ ${em('su_linhthach')} **+${WISH_BLOOM_BONUS_REWARDS.linh_thach.toLocaleString('vi-VN')} Linh Thạch**`,
      `\u00A0\u00A0↳ ${em('wish_blessing_point')} **+${WISH_BLOOM_BONUS_REWARDS.blessing_points} Phúc Duyên** *(Tổng: **${profile.blessing_points.toLocaleString('vi-VN')} điểm**)*`,
      `\u00A0\u00A0↳ ${em('su_sprout')} **+${WISH_BLOOM_BONUS_REWARDS.farm_essence} Linh Quả**`,
      grantedItem
        ? `\u00A0\u00A0↳ ${itemEmoji(grantedItem.item_id, em('su_sparkle'))} **${grantedItem.name}** ×${grantedItem.qty}${grantedItem.capped ? ' *(túi chạm trần)*' : ''}`
        : null,
    ].filter(Boolean);

    return buildBotGhostEmbedResult({
      success: true,
      status: 200,
      title: `${em('wish_tree_bloom')} HÁI LỘC LINH THỤ THÀNH CÔNG`,
      description: lines.join('\n'),
      color: '#ec4899',
      imageUrl: publicAssetUrl('assets/badges/wish_tree_bloom.webp'),
      extra: {
        user_id: uid,
        rewards: {
          linh_thach: WISH_BLOOM_BONUS_REWARDS.linh_thach,
          blessing_points: WISH_BLOOM_BONUS_REWARDS.blessing_points,
          farm_essence: WISH_BLOOM_BONUS_REWARDS.farm_essence,
          item: grantedItem,
        },
        blessing_points: profile.blessing_points,
        bloom_claimed_date: todayKey,
      },
    });
  });
}

/**
 * POST /api/uocnguyen/shop-buy
 */
export async function buyWishShopItem(userId, shopIdOrOpts, maybeOpts = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) {
    return buildBotGhostEmbedResult({
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      title: `${uiEm('ui_cross')} ID KHÔNG HỢP LỆ`,
      description: '• ID người dùng không hợp lệ.',
      color: '#ef4444',
    });
  }

  let shopIdInput = shopIdOrOpts;
  let opts = maybeOpts && typeof maybeOpts === 'object' ? { ...maybeOpts } : {};
  if (shopIdOrOpts && typeof shopIdOrOpts === 'object' && !Array.isArray(shopIdOrOpts)) {
    opts = { ...shopIdOrOpts };
    shopIdInput = opts.shopId || opts.shop_id || opts.itemId || opts.item_id || opts.targetId;
  }

  const item = resolveWishShopItem(shopIdInput);
  if (!item) {
    return buildBotGhostEmbedResult({
      success: false,
      status: 404,
      error: 'WISH_SHOP_ITEM_NOT_FOUND',
      title: `${uiEm('ui_cross')} KHÔNG TÌM THẤY MÓN ĐỒ PHÚC DUYÊN`,
      description: '• Không tìm thấy vật phẩm hoặc trang trí phù hợp trong **Quầy Đổi Phúc Duyên** (`/uocnguyen`).',
      color: '#ef4444',
    });
  }

  const db = getDb(opts);
  if (!db) {
    return buildBotGhostEmbedResult({
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      title: `${uiEm('ui_warn')} HỆ THỐNG ĐANG BẢO TRÌ`,
      description: '• Cơ sở dữ liệu chưa sẵn sàng.',
      color: '#ef4444',
    });
  }

  const now = toNowDate(opts.now);
  const nowIso = now.toISOString();
  const todayKey = getVnDateKey(now);
  const weekKey = getWishWeekKey(now);

  return withGlobalUserLock(uid, async () => {
    const profile = await fetchWishProfileOrThrow(db, uid, todayKey, weekKey, nowIso);

    if (item.kind === 'title' && profile.owned_titles.includes(item.title_id)) {
      return buildBotGhostEmbedResult({
        success: false,
        status: 200,
        error: 'ALREADY_OWNED',
        title: `${uiEm('ui_check')} ĐÃ SỞ HỮU DANH HIỆU`,
        description: `• Bạn đã mở khóa danh hiệu **« ${item.title_label} »** trước đó rồi.`,
        color: '#f59e0b',
      });
    }

    if (item.kind === 'background') {
      const { data: ownBg } = await db
        .from('user_inventory')
        .select('quantity')
        .eq('user_id', uid)
        .eq('item_id', item.bg_id)
        .maybeSingle();
      if (Number(ownBg?.quantity || 0) >= 1) {
        return buildBotGhostEmbedResult({
          success: false,
          status: 200,
          error: 'ALREADY_OWNED',
          title: `${uiEm('ui_check')} ĐÃ SỞ HỮU ĐẠO CẢNH`,
          description: `• Bạn đã sở hữu Đạo Cảnh **${item.name}** rồi — dùng \`/equip loai:background ma_id:${item.bg_id}\` để trang bị!`,
          color: '#f59e0b',
        });
      }
    }

    if (item.kind === 'frame') {
      const { data: ownFr } = await db
        .from('user_frames')
        .select('frame_id')
        .eq('user_id', uid)
        .eq('frame_id', item.frame_id)
        .maybeSingle();
      if (ownFr) {
        return buildBotGhostEmbedResult({
          success: false,
          status: 200,
          error: 'ALREADY_OWNED',
          title: `${uiEm('ui_check')} ĐÃ SỞ HỮU KHUNG AVATAR`,
          description: `• Bạn đã sở hữu **${item.name}** rồi — dùng \`/equip loai:frame ma_id:${item.frame_id}\` để trang bị!`,
          color: '#f59e0b',
        });
      }
    }

    const weeklyBought = Number(profile.weekly_shop_counts?.[item.shop_id] || 0);
    if (item.weekly_limit && weeklyBought >= item.weekly_limit) {
      return buildBotGhostEmbedResult({
        success: false,
        status: 200,
        error: 'WEEKLY_LIMIT_REACHED',
        title: `${uiEm('ui_clock_timer')} ĐẠT GIỚI HẠN TUẦN (${weeklyBought}/${item.weekly_limit})`,
        description: `• **${item.name}** chỉ có thể đổi tối đa **${item.weekly_limit} lần/tuần** tại Quầy Đổi Phúc Duyên (reset Thứ Hai 00:00 UTC+7).`,
        color: '#f59e0b',
      });
    }

    if (profile.blessing_points < item.cost_points) {
      return buildBotGhostEmbedResult({
        success: false,
        status: 400,
        error: 'INSUFFICIENT_BLESSING_POINTS',
        title: `${uiEm('ui_cross')} KHÔNG ĐỦ ĐIỂM PHÚC DUYÊN`,
        description: `• Cần **${item.cost_points} điểm Phúc Duyên** để đổi **${item.name}** *(Hiện có: **${profile.blessing_points} điểm**)*.`,
        color: '#ef4444',
      });
    }

    if (item.kind === 'consumable') {
      const maxStack = resolveItemMaxStack(item.item_id);
      if (maxStack !== null) {
        const { data: invRow } = await db
          .from('user_inventory')
          .select('quantity')
          .eq('user_id', uid)
          .eq('item_id', item.item_id)
          .maybeSingle();
        if (Number(invRow?.quantity || 0) >= maxStack) {
          return buildBotGhostEmbedResult({
            success: false,
            status: 400,
            error: 'INVENTORY_MAX_STACK_REACHED',
            title: `${uiEm('ui_warn')} TÚI ĐỒ ĐÃ ĐẦY MÓN NÀY`,
            description: `• Túi đồ của bạn đã đạt trần **${maxStack}×** cho **${item.name}** *(chưa trừ Phúc Duyên)*.`,
            color: '#f59e0b',
          });
        }
      }
    }

    // Step 1: Deduct blessing_points & commit weekly_shop_counts / owned_titles via Atomic CAS FIRST
    const prevProfile = cloneWishProfile(profile);
    const prevUpdatedAt = prevProfile.updated_at || null;
    const nextProfile = cloneWishProfile(profile);
    nextProfile.blessing_points -= item.cost_points;
    if (item.kind === 'consumable') {
      nextProfile.weekly_shop_counts = {
        ...(nextProfile.weekly_shop_counts || {}),
        [item.shop_id]: weeklyBought + 1,
      };
    } else if (item.kind === 'title') {
      nextProfile.owned_titles = [...new Set([...nextProfile.owned_titles, item.title_id])];
    }

    const casRes = await commitWishProfileCas(db, nextProfile, { prevUpdatedAt, nowIso });
    if (!casRes.ok) {
      return buildBotGhostEmbedResult({
        success: false,
        status: 409,
        error: 'CONCURRENT_STATE_CONFLICT',
        title: `${uiEm('ui_clock_timer')} HỒ SƠ ĐANG CẬP NHẬT`,
        description: '• Điểm Phúc Duyên hoặc giới hạn tuần vừa thay đổi ở phiên khác. Vui lòng thử lại!',
        color: '#f59e0b',
      });
    }
    const committedUpdatedAt = casRes.payload.updated_at;
    Object.assign(profile, casRes.payload);

    // Step 2: Grant item / background / frame AFTER CAS commit, with rollback on failure
    if (item.kind === 'consumable') {
      let grantRes = null;
      try {
        grantRes = await grantInventoryItemCapped(db, uid, item.item_id, item.qty || 1, { category: 'consumable' });
      } catch (grantErr) {
        if (!isAmbiguousNetworkError(grantErr)) {
          await restoreWishProfileSafe(db, prevProfile, committedUpdatedAt, 'buyWishShopItem:consumable_throw');
          Object.assign(profile, prevProfile);
        }
        throw grantErr;
      }
      if (!grantRes?.ok || Number(grantRes?.grantedQty || 0) <= 0) {
        if (!isAmbiguousNetworkError(grantRes?.error)) {
          await restoreWishProfileSafe(db, prevProfile, committedUpdatedAt, 'buyWishShopItem:consumable');
          Object.assign(profile, prevProfile);
        }
        return buildBotGhostEmbedResult({
          success: false,
          status: 500,
          error: grantRes?.error || 'CONSUME_GRANT_FAILED',
          title: `${uiEm('ui_cross')} ĐỔI VẬT PHẨM THẤT BẠI`,
          description: '• Không thể thêm vật phẩm vào túi đồ. Chưa trừ điểm Phúc Duyên.',
          color: '#ef4444',
        });
      }
    } else if (item.kind === 'background') {
      let bgRes = null;
      try {
        bgRes = await grantInventoryItemCapped(db, uid, item.bg_id, 1, { category: 'background', maxStack: 1 });
      } catch (bgErr) {
        if (!isAmbiguousNetworkError(bgErr)) {
          await restoreWishProfileSafe(db, prevProfile, committedUpdatedAt, 'buyWishShopItem:bg_throw');
          Object.assign(profile, prevProfile);
        }
        throw bgErr;
      }
      if (!bgRes?.ok) {
        if (!isAmbiguousNetworkError(bgRes?.error)) {
          await restoreWishProfileSafe(db, prevProfile, committedUpdatedAt, 'buyWishShopItem:background');
          Object.assign(profile, prevProfile);
        }
        return buildBotGhostEmbedResult({
          success: false,
          status: 500,
          error: bgRes?.error || 'BG_GRANT_FAILED',
          title: `${uiEm('ui_cross')} MỞ KHÓA ĐẠO CẢNH THẤT BẠI`,
          description: '• Không thể ghi nhận Đạo Cảnh vào túi đồ. Chưa trừ điểm Phúc Duyên.',
          color: '#ef4444',
        });
      }
    } else if (item.kind === 'frame') {
      const { error: frErr } = await db
        .from('user_frames')
        .upsert({
          user_id: uid,
          frame_id: item.frame_id,
          purchased_at: nowIso,
        }, { onConflict: 'user_id,frame_id' });
      if (frErr) {
        if (!isAmbiguousNetworkError(frErr)) {
          await restoreWishProfileSafe(db, prevProfile, committedUpdatedAt, 'buyWishShopItem:frame');
          Object.assign(profile, prevProfile);
        }
        throw frErr;
      }
    }

    invalidateInventoryCache(uid);

    const equipHint = item.kind === 'title'
      ? `• **Trang bị ngay:** Dùng nút **Đeo Danh Hiệu** trong \`/uocnguyen\` hoặc \`/uocnguyen danh_hieu:${item.title_id}\`.`
      : item.kind === 'background'
        ? `• **Trang bị ngay:** \`/equip loai:background ma_id:${item.bg_id}\``
        : item.kind === 'frame'
          ? `• **Trang bị ngay:** \`/equip loai:frame ma_id:${item.frame_id}\``
          : `• **Sử dụng:** \`/use vat_pham:${item.item_id}\` *(Giới hạn tuần: **${profile.weekly_shop_counts[item.shop_id]}/${item.weekly_limit}**)*`;

    const desc = [
      `• ${em(item.emoji_key, em('wish_blessing_point'))} Đã đổi thành công **${item.name}**!`,
      `\u00A0\u00A0↳ Chi phí: **-${item.cost_points} Phúc Duyên** *(Còn lại: **${profile.blessing_points.toLocaleString('vi-VN')} điểm**)*`,
      equipHint,
    ].join('\n');

    return buildBotGhostEmbedResult({
      success: true,
      status: 200,
      title: `${em('wish_blessing_point')} ĐỔI QUẦY PHÚC DUYÊN THÀNH CÔNG`,
      description: desc,
      color: '#10b981',
      imageUrl: item.asset_path ? publicAssetUrl(item.asset_path) : '',
      extra: {
        user_id: uid,
        purchased: item,
        cost_points: item.cost_points,
        blessing_points: profile.blessing_points,
        profile,
      },
    });
  });
}

/**
 * POST /api/uocnguyen/equip-title
 */
export async function equipWishTitle(userId, titleIdOrOpts, maybeOpts = {}) {
  const uid = sanitizeUserId(userId);
  if (!uid) {
    return buildBotGhostEmbedResult({
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      title: `${uiEm('ui_cross')} ID KHÔNG HỢP LỆ`,
      description: '• ID người dùng không hợp lệ.',
      color: '#ef4444',
    });
  }

  let rawTitleInput = titleIdOrOpts;
  let opts = maybeOpts && typeof maybeOpts === 'object' ? { ...maybeOpts } : {};
  if (titleIdOrOpts && typeof titleIdOrOpts === 'object' && !Array.isArray(titleIdOrOpts)) {
    opts = { ...titleIdOrOpts };
    rawTitleInput = opts.titleId || opts.title_id || opts.equipped_title || opts.targetId;
  }

  const db = getDb(opts);
  if (!db) {
    return buildBotGhostEmbedResult({
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      title: `${uiEm('ui_warn')} HỆ THỐNG ĐANG BẢO TRÌ`,
      description: '• Cơ sở dữ liệu chưa sẵn sàng.',
      color: '#ef4444',
    });
  }

  const now = toNowDate(opts.now);
  const nowIso = now.toISOString();
  const todayKey = getVnDateKey(now);
  const weekKey = getWishWeekKey(now);
  const cleanRaw = String(rawTitleInput ?? '').trim();
  const isUnequip = !cleanRaw || ['none', 'default', 'off', 'clear', 'null'].includes(cleanRaw.toLowerCase());

  const titleMeta = isUnequip ? null : resolveWishTitleMeta(cleanRaw);
  if (!isUnequip && !titleMeta) {
    return buildBotGhostEmbedResult({
      success: false,
      status: 404,
      error: 'WISH_TITLE_NOT_FOUND',
      title: `${uiEm('ui_cross')} KHÔNG TÌM THẤY DANH HIỆU`,
      description: `• Không tìm thấy danh hiệu Linh Thụ nào khớp \`${cleanRaw}\`.`,
      color: '#ef4444',
    });
  }

  return withGlobalUserLock(uid, async () => {
    const profile = await fetchWishProfileOrThrow(db, uid, todayKey, weekKey, nowIso);
    if (titleMeta && !profile.owned_titles.includes(titleMeta.title_id)) {
      return buildBotGhostEmbedResult({
        success: false,
        status: 403,
        error: 'TITLE_NOT_OWNED',
        title: `${uiEm('ui_lock')} CHƯA SỞ HỮU DANH HIỆU`,
        description: `• Bạn chưa mở khóa danh hiệu **« ${titleMeta.title_label} »**. Hãy tích **${titleMeta.cost_points} Phúc Duyên** để đổi tại Quầy Đổi Phúc Duyên!`,
        color: '#ef4444',
      });
    }

    profile.equipped_title = titleMeta ? titleMeta.title_id : null;
    await persistWishProfile(db, profile, nowIso);

    // Đồng bộ best-effort sang `users.custom_title` để Card `/profile` & `/rank` hiển thị ngay lập tức
    try {
      await db
        .from('users')
        .update({
          custom_title: titleMeta ? titleMeta.title_label : null,
          updated_at: nowIso,
        })
        .eq('user_id', uid);
    } catch {
      // Không chặn nếu mock test không chứa bảng users
    }

    const msg = titleMeta
      ? `• ${em(titleMeta.emoji_key, em('wish_blessing_point'))} Đã trang bị danh hiệu **« ${titleMeta.title_label} »** lên hồ sơ \`/profile\`!`
      : `• ${em('wish_tree_idle')} Đã gỡ danh hiệu Linh Thụ khỏi \`/profile\`.`;

    return buildBotGhostEmbedResult({
      success: true,
      status: 200,
      title: titleMeta ? `${em('wish_blessing_point')} ĐEO DANH HIỆU LINH THỤ` : `${em('wish_tree_idle')} GỠ DANH HIỆU LINH THỤ`,
      description: msg,
      color: '#ec4899',
      extra: {
        user_id: uid,
        equipped_title: profile.equipped_title,
        equipped_title_label: titleMeta ? titleMeta.title_label : null,
        profile,
      },
    });
  });
}

/**
 * GET /api/uocnguyen/donors
 */
export async function getWishDonors(opts = {}) {
  const db = getDb(opts);
  if (!db) {
    return buildBotGhostEmbedResult({
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      title: `${uiEm('ui_warn')} HỆ THỐNG ĐANG BẢO TRÌ`,
      description: '• Cơ sở dữ liệu chưa sẵn sàng.',
      color: '#ef4444',
    });
  }

  const now = toNowDate(opts.now);
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const todayKey = getVnDateKey(now);

  const serverTree = await fetchServerTreeOrThrow(db, todayKey, nowMs, nowIso);
  const donors = serverTree.top_donors;
  const medalKeys = ['ui_medal_1', 'ui_medal_2', 'ui_medal_3'];

  const lines = [
    `• ${em(serverTree.icon_key)} **Cây Linh Thụ (${todayKey}):** **${serverTree.total_points}/${serverTree.threshold} điểm**`,
    donors.length > 0
      ? `• **Bảng Công Đức Dâng Đèn Thiên Hà (${donors.length} Tu Sĩ):**`
      : '• **Bảng Công Đức:** Hôm nay chưa có Tu Sĩ nào dâng **Đèn Thiên Hà**.',
    ...donors.map((d, idx) => {
      const rankPrefix = idx < 3 ? uiEm(medalKeys[idx]) : `**#${idx + 1}**`;
      return `\u00A0\u00A0↳ ${rankPrefix} **${d.username}** — **${d.celestial_count}×** Đèn Thiên Hà • **+${d.tree_points} điểm Linh Thụ**`;
    }),
  ];

  return buildBotGhostEmbedResult({
    success: true,
    status: 200,
    title: `${em('wish_celestial_lantern')} BẢNG CÔNG ĐỨC ĐÈN THIÊN HÀ`,
    description: lines.join('\n'),
    color: '#a855f7',
    imageUrl: publicAssetUrl('assets/items/wish_celestial_lantern.webp'),
    extra: {
      day_key: todayKey,
      server_tree: serverTree,
      donors,
    },
  });
}

export function getWishCatalogSummary() {
  return {
    constants: WISH_CONSTANTS,
    tiers: WISH_OFFERING_TIERS,
    buffs: WISH_LIFESTYLE_BUFFS,
    titles: WISH_TITLES,
    shop_items: WISH_BLESSING_SHOP_ITEMS,
  };
}
