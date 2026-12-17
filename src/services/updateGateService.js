/**
 * src/services/updateGateService.js
 * Cổng xác nhận Nhật Ký Cập Nhật lần đầu (First-Command Update Ack Gate — v1.2):
 * - Cache RAM `ackVersionCache` cho 0ms overhead sau khi user đã bấm Xác Nhận.
 * - Chỉ chặn 18 lệnh gameplay (KHÔNG bao giờ chặn Chat/Voice EXP, /updates, /wiki, /info, /profile, /rank, /top, /health).
 */

import { supabase as _supabase } from '../config/supabase.js';
import { withGlobalUserLock } from '../utils/userMutex.js';
import { adjustUserLinhThachAtomic, adjustInventoryQtyAtomic } from '../utils/atomicLedger.js';
import { V19_CDN_BASE } from '../data/v19DungeonCatalog.js';
let supabase = _supabase;
import { LATEST_VERSION, getChangelogPayload, getUpdateAckReward, getUpdateAckBundle } from '../data/changelogs.js';
import { em, farmEmoji, uiEm } from '../config/emojiHelper.js';
import { sanitizeUserId, ensureUserInitialized } from './profileService.js';
import { invalidateInventoryCache } from './inventoryService.js';
import { grantLockedPetWalletLt, __getQuanliTestState } from './quanliService.js';
import { isFuyumiExempt, getDiscordSnowflakeAgeDays } from './antiCloneService.js';
import { grantStarterTriLinhForV28 } from './realm/realmBridgeAndShopService.js';

export const UPDATE_GIFT_MIN_LEVEL = 15;
export const UPDATE_GIFT_MIN_SNOWFLAKE_AGE_DAYS = 30;
export const UPDATE_GIFT_MAX_INACTIVE_DAYS = 14;

export const V27_UPDATE_GIFT_BUNDLE = Object.freeze({
  linh_thach: 0,
  locked_pet_wallet_lt: 0,
  red_gold_crystals: 0,
  farm_essence: 0,
  items: Object.freeze([
    Object.freeze({
      item_id: 'wish_silk_ribbon',
      item_category: 'consumable',
      quantity: 2,
      ignore_cap: true,
      label: 'Dải Lụa Cầu Phúc Miễn Phí',
    }),
  ]),
  summary: '+2× Dải Lụa Cầu Phúc Miễn Phí',
});

export const V30_UPDATE_GIFT_BUNDLE = Object.freeze({
  linh_thach: 50000,
  locked_pet_wallet_lt: 0,
  realm_starter_tl: 0,
  red_gold_crystals: 0,
  farm_essence: 0,
  items: Object.freeze([
    Object.freeze({
      item_id: 'tower_reset_card',
      item_category: 'consumable',
      quantity: 5,
      ignore_cap: true,
      label: 'Thẻ Tẩy Tủy Tháp Thí Luyện',
    }),
    Object.freeze({
      item_id: 'team_tower_reset_card',
      item_category: 'consumable',
      quantity: 5,
      ignore_cap: true,
      label: 'Thẻ Tẩy Tủy Tam Thú',
    }),
    Object.freeze({
      item_id: 'tournament_reset_card',
      item_category: 'consumable',
      quantity: 1,
      ignore_cap: true,
      label: 'Thẻ Chiêu Chiến Vạn Giới',
    }),
  ]),
  summary: '+50.000 LT + 5× Thẻ Reset Tháp Đơn + 5× Thẻ Reset Tháp 3 + 1× Thẻ Reset Tournament',
});

export function resolveUpdateAckBundle(version = LATEST_VERSION) {
  const cleanVer = String(version || LATEST_VERSION).trim().replace(/^v/i, '');
  if (cleanVer === '3.0') {
    const fromLog = getUpdateAckBundle(cleanVer);
    const ids = new Set((Array.isArray(fromLog?.items) ? fromLog.items : []).map((it) => it?.item_id));
    if (
      Number(fromLog?.linh_thach || 0) === 50000
      && ids.has('tower_reset_card')
      && ids.has('team_tower_reset_card')
      && ids.has('tournament_reset_card')
    ) {
      return fromLog;
    }
    return {
      ...V30_UPDATE_GIFT_BUNDLE,
      items: V30_UPDATE_GIFT_BUNDLE.items.map((it) => ({ ...it })),
    };
  }
  if (cleanVer === '2.7') {
    const fromLog = getUpdateAckBundle(cleanVer);
    const hasRibbon = Array.isArray(fromLog?.items)
      && fromLog.items.some((it) => it?.item_id === 'wish_silk_ribbon');
    if (hasRibbon && Number(fromLog.linh_thach || 0) === 0) {
      return fromLog;
    }
    return {
      ...V27_UPDATE_GIFT_BUNDLE,
      items: V27_UPDATE_GIFT_BUNDLE.items.map((it) => ({ ...it })),
    };
  }
  return getUpdateAckBundle(cleanVer);
}

/**
 * Ver 2.7 Anti-Clone Update Gift Eligibility:
 * - Fuyumi (`757091869183311872`) is always exempt.
 * - Requires `level >= 15`, Discord Snowflake age `>= 30 days`, and activity within the last `14 days`.
 * - Ineligible accounts STILL pass the Ack Gate cleanly (unlocked gameplay) with `0` gift payout.
 */
export function checkUpdateGiftEligibility(userId, user = null, now = new Date()) {
  const cleanId = sanitizeUserId(userId);
  if (isFuyumiExempt(cleanId)) {
    return { eligible: true, exempt: true, reasons: [], level: Number(user?.level || 100), snowflake_age_days: null, inactive_days: 0 };
  }

  const nowMs = now instanceof Date ? now.getTime() : Date.now();
  const reasons = [];
  const level = Number(user?.level ?? 1);
  if (!Number.isFinite(level) || level < UPDATE_GIFT_MIN_LEVEL) {
    reasons.push(`Cần tối thiểu Lv.${UPDATE_GIFT_MIN_LEVEL} (hiện Lv.${Math.max(1, Math.floor(Number.isFinite(level) ? level : 1))})`);
  }

  const snowflakeAgeDays = getDiscordSnowflakeAgeDays(cleanId, now);
  if (snowflakeAgeDays === null || snowflakeAgeDays < UPDATE_GIFT_MIN_SNOWFLAKE_AGE_DAYS) {
    reasons.push(`Tài khoản Discord cần tối thiểu ${UPDATE_GIFT_MIN_SNOWFLAKE_AGE_DAYS} ngày tuổi`);
  }

  const activityCandidates = [
    user?.last_active,
    user?.last_active_at,
    user?.last_chat_exp_at,
    user?.voice_joined_at,
    user?.last_daily,
    user?.updated_at,
  ]
    .map((v) => (v ? Date.parse(v) : NaN))
    .filter((ms) => Number.isFinite(ms));
  const latestActiveMs = activityCandidates.length > 0 ? Math.max(...activityCandidates) : NaN;
  const inactiveDays = Number.isFinite(latestActiveMs) ? (nowMs - latestActiveMs) / 86_400_000 : Infinity;
  if (!Number.isFinite(inactiveDays) || inactiveDays > UPDATE_GIFT_MAX_INACTIVE_DAYS) {
    reasons.push(`Cần có hoạt động trong ${UPDATE_GIFT_MAX_INACTIVE_DAYS} ngày gần nhất`);
  }

  return {
    eligible: reasons.length === 0,
    exempt: false,
    reasons,
    level,
    snowflake_age_days: snowflakeAgeDays === null ? null : Math.floor(snowflakeAgeDays),
    inactive_days: Number.isFinite(inactiveDays) ? Math.max(0, Math.floor(inactiveDays)) : null,
  };
}

let memUpdateUsers = null;
let memUpdateInventory = null;

export function __resetUpdateGateTestStore(seedUsers = null) {
  ackVersionCache.clear();
  if (seedUsers === null) {
    supabase = _supabase;
    memUpdateUsers = null;
    memUpdateInventory = null;
    return;
  }
  supabase = null;
  memUpdateUsers = new Map();
  memUpdateInventory = new Map();
  for (const [uid, data] of Object.entries(seedUsers || {})) {
    memUpdateUsers.set(String(uid), {
      user_id: String(uid),
      level: Number(data.level ?? 30),
      linh_thach: Number(data.linh_thach || 0),
      red_gold_crystals: Number(data.red_gold_crystals || 0),
      farm_essence: Number(data.farm_essence || 0),
      last_seen_update_version: data.last_seen_update_version || null,
      last_active: data.last_active !== undefined ? data.last_active : (data.updated_at !== undefined ? data.updated_at : new Date().toISOString()),
      last_daily: data.last_daily ?? null,
      updated_at: data.updated_at !== undefined ? data.updated_at : new Date().toISOString(),
    });
    memUpdateInventory.set(String(uid), { ...(data.inventory || {}) });
  }
}

export function __getUpdateGateTestState(userId) {
  const uid = String(userId);
  return {
    user: memUpdateUsers?.get(uid) || null,
    inventory: memUpdateInventory?.get(uid) || {},
    quanli: __getQuanliTestState(uid),
  };
}

const ackVersionCache = new Map();
const MAX_ACK_CACHE = 2000;

async function withAckLock(userId, fn) {
  return withGlobalUserLock(userId || 'global', fn);
}

function setAckCache(userId, version) {
  if (!userId) return;
  if (ackVersionCache.has(userId)) ackVersionCache.delete(userId);
  ackVersionCache.set(userId, String(version || ''));
  while (ackVersionCache.size > MAX_ACK_CACHE) {
    const oldest = ackVersionCache.keys().next().value;
    if (!oldest) break;
    ackVersionCache.delete(oldest);
  }
}

export function clearUpdateGateCache(userId = null) {
  if (userId) {
    ackVersionCache.delete(String(userId).trim());
  } else {
    ackVersionCache.clear();
  }
}

export function markUserAckedInCache(userId, version = LATEST_VERSION) {
  const cleanId = sanitizeUserId(userId);
  if (cleanId) setAckCache(cleanId, version);
}

export function compareVersionTuple(a, b) {
  const toParts = (v) =>
    String(v || '')
      .trim()
      .replace(/^v/i, '')
      .split('.')
      .map((seg) => {
        const n = parseInt(seg, 10);
        return Number.isFinite(n) ? n : 0;
      });
  const partsA = toParts(a);
  const partsB = toParts(b);
  const len = Math.max(partsA.length, partsB.length);
  for (let i = 0; i < len; i += 1) {
    const va = partsA[i] || 0;
    const vb = partsB[i] || 0;
    if (va !== vb) return va > vb ? 1 : -1;
  }
  return 0;
}

/**
 * Kiểm tra user đã xác nhận bản cập nhật LATEST_VERSION hay chưa.
 * Trả về `{ blocked: false }` nếu hợp lệ hoặc chưa tồn tại user (user mới tạo ở 1.2).
 */
export async function checkUpdateGate(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  const db = options?.supabase || supabase;
  if (!cleanId || !db) {
    return { blocked: false, version: LATEST_VERSION };
  }

  const cachedVer = ackVersionCache.get(cleanId);
  if (cachedVer && (cachedVer === LATEST_VERSION || compareVersionTuple(cachedVer, LATEST_VERSION) >= 0)) {
    return { blocked: false, version: cachedVer };
  }

  try {
    const { data: user, error } = await db
      .from('users')
      .select('last_seen_update_version')
      .eq('user_id', cleanId)
      .maybeSingle();

    if (error) {
      // Nếu lỗi transient DB, không chặn gameplay nhầm
      return { blocked: false, version: LATEST_VERSION };
    }

    if (!user) {
      // User hoàn toàn mới (sẽ được ensureUserInitialized khởi tạo ở LATEST_VERSION)
      setAckCache(cleanId, LATEST_VERSION);
      return { blocked: false, version: LATEST_VERSION };
    }

    const userVer = String(user.last_seen_update_version || '1.1').trim();
    if (userVer === LATEST_VERSION || compareVersionTuple(userVer, LATEST_VERSION) >= 0) {
      setAckCache(cleanId, userVer);
      return { blocked: false, version: userVer };
    }

    const logPayload = getChangelogPayload(LATEST_VERSION, 1);
    const bundle = resolveUpdateAckBundle(LATEST_VERSION);
    const rewardLt = Number(bundle.linh_thach || 0);
    const gateTitle = `${em('su_sparkle')} CẬP NHẬT MỚI v${LATEST_VERSION} — ĐỌC & NHẬN GÓI QUÀ LỚN!`;
    const gateDesc = `Tiên Giới đã cập nhật lên **v${LATEST_VERSION}**! Hãy bấm **Xác Nhận Cập Nhật** hoặc gõ /updates để nhận **${bundle.summary}** và tiếp tục chơi.`;
    const gateImageUrl = `${V19_CDN_BASE}/banner_dungeon_hall.webp`;
    return {
      blocked: true,
      user_version: userVer,
      latest_version: LATEST_VERSION,
      ack_reward_lt: rewardLt,
      ack_reward_summary: bundle.summary,
      payload: {
        success: false,
        status: 200,
        error: 'UPDATE_ACK_REQUIRED',
        color: '#f59e0b',
        needs_update_ack: 'true',
        update_required: 'true',
        update_version: LATEST_VERSION,
        ack_reward_lt: rewardLt,
        ack_reward_summary: bundle.summary,
        update_title: gateTitle,
        update_description: [
          `Tiên Giới SuMi vừa nâng cấp lên **v${LATEST_VERSION}**! Hãy đọc tóm tắt bên dưới rồi bấm nút **Xác Nhận Cập Nhật** hoặc gõ /updates để nhận ngay **${bundle.summary}** và mở khóa tiếp tục tu luyện.`,
          `*(Dùng \`/updates\` để xem đủ ${logPayload.total_pages} trang chi tiết)*`,
          '',
          logPayload.description,
        ].join('\n').slice(0, 3950),
        title: gateTitle,
        description: gateDesc,
        message: `Tiên Giới đã cập nhật lên **v${LATEST_VERSION}**! Hãy bấm nút **Tôi Đã Đọc & Xác Nhận Cập Nhật** hoặc gõ /updates để nhận **${bundle.summary}** và tiếp tục chơi.`,
        view_title: gateTitle,
        view_description: gateDesc,
        embed_title: gateTitle,
        embed: gateDesc,
        error_title: gateTitle,
        error_message: gateDesc,
        harvest_title: '',
        harvest_description: '',
        top_text: `## ${em('su_sparkle')} CẬP NHẬT MỚI v${LATEST_VERSION}\n• Bấm xác nhận hoặc gõ /updates để nhận **${bundle.summary}** rồi bấm lại lệnh này!`,
        body_text: `Tiên Giới đã cập nhật lên **v${LATEST_VERSION}**! Hãy bấm nút **Tôi Đã Đọc & Xác Nhận** hoặc gõ /updates để nhận **${bundle.summary}** và mở khóa tiếp tục tu luyện.`,
        summary: gateDesc,
        summary_text: gateDesc,
        summary_pets: gateDesc,
        summary_equipment: gateDesc,
        summary_leaderboard: gateDesc,
        filter_summary: '',
        user: { username: 'Tu Sĩ' },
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
        has_image: 'true',
        thumbnail_url: gateImageUrl,
        image_url: gateImageUrl,
        map_image_url: gateImageUrl,
        evolved_image_url: gateImageUrl,
        battle_image_url: gateImageUrl,
        banner_image_url: gateImageUrl,
        web_log_url: '',
        webLogUrl: 'https://wiki.thodong.com/',
        footer: '',
      },
    };
  } catch {
    return { blocked: false, version: LATEST_VERSION };
  }
}

async function grantInventoryItemIgnoreCap(userId, itemId, itemCategory, deltaQty) {
  const addQty = Math.max(0, Math.floor(Number(deltaQty || 0)));
  if (!supabase || addQty <= 0) return addQty;
  const invRes = await adjustInventoryQtyAtomic(userId, itemId, itemCategory || 'consumable', addQty, null, { client: supabase });
  if (!invRes.ok) {
    throw new Error(`Update ack inventory failed (${itemId}): ${invRes.error || 'UNKNOWN'}`);
  }
  return invRes.newQty;
}

async function maybeGrantV28RealmStarterTl(cleanId, targetVersion, now, options = {}) {
  if (options?.grantStarterTl === false) return 0;
  if (compareVersionTuple(targetVersion, '2.8') < 0) return 0;
  // In offline unit-test mode (!supabase), only touch Realm PG when explicitly injected by the caller
  if (!supabase && !options?.realmPool && !options?.realmTx && typeof options?.grantRealmStarterFn !== 'function') {
    return 0;
  }
  try {
    const fn = typeof options?.grantRealmStarterFn === 'function'
      ? options.grantRealmStarterFn
      : grantStarterTriLinhForV28;
    const res = await fn(cleanId, {
      pool: options?.realmPool,
      realmTx: options?.realmTx,
      tx: options?.realmTx,
      nowMs: now.getTime(),
      env: options?.env,
      seasonId: options?.seasonId,
      source: 'update_ack_v28',
    });
    return res?.granted ? Math.max(0, Math.floor(Number(res.grantedTl || 0))) : 0;
  } catch (err) {
    console.warn('[UpdateGate] V2.8 realm starter grant skipped safely:', err?.message || err);
    return 0;
  }
}

export async function acknowledgeUpdate(userId, options = {}) {
  const cleanId = sanitizeUserId(userId);
  const targetVersion = String(options.version || LATEST_VERSION).trim().replace(/^v/i, '') || LATEST_VERSION;
  const now = options.now instanceof Date ? options.now : new Date();
  const okAckTitle = `${em('su_sparkle')} ĐÃ XÁC NHẬN CẬP NHẬT v${targetVersion}`;
  const errAckTitle = `${uiEm('ui_warn')} CHƯA THỂ XÁC NHẬN CẬP NHẬT`;
  if (!cleanId) {
    return {
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      needs_update_ack: 'false',
      title: errAckTitle,
      message: 'ID người dùng không hợp lệ.',
    };
  }

  return withAckLock(cleanId, async () => {
    const bundle = resolveUpdateAckBundle(targetVersion);
    const rawRewardLt = Number(bundle.linh_thach || 0);
    const rawRewardLockedWalletLt = Number(bundle.locked_pet_wallet_lt || 0);
    const rawRewardTt = Number(bundle.red_gold_crystals || 0);
    const rawRewardEssence = Number(bundle.farm_essence || 0);
    const rawRewardItems = bundle.items || [];
    const lt = em('su_linhthach');

    if (!supabase) {
      if (memUpdateUsers) {
        let mUser = memUpdateUsers.get(cleanId);
        if (!mUser) {
          mUser = {
            user_id: cleanId,
            level: 1,
            linh_thach: 0,
            red_gold_crystals: 0,
            farm_essence: 0,
            last_seen_update_version: null,
            last_active: now.toISOString(),
            updated_at: now.toISOString(),
          };
          memUpdateUsers.set(cleanId, mUser);
        }
        const memVer = String(mUser.last_seen_update_version || '').trim();
        if (memVer === targetVersion || (memVer && compareVersionTuple(memVer, targetVersion) >= 0)) {
          setAckCache(cleanId, memVer);
          return {
            success: true,
            title: okAckTitle,
            acknowledged_version: memVer,
            needs_update_ack: 'false',
            granted_lt: 0,
            granted_locked_pet_wallet_lt: 0,
            granted_tt: 0,
            granted_farm_essence: 0,
            granted_items: [],
            already_acknowledged: true,
            linh_thach: mUser.linh_thach,
            message: `${em('su_sparkle')} Bạn đã xác nhận bản cập nhật **v${targetVersion}** trước đó rồi! *(Số dư: **${Number(mUser.linh_thach || 0).toLocaleString('vi-VN')}** ${lt})*`,
          };
        }

        const eligibility = checkUpdateGiftEligibility(cleanId, mUser, now);
        const rewardLt = eligibility.eligible ? rawRewardLt : 0;
        const rewardLockedWalletLt = eligibility.eligible ? rawRewardLockedWalletLt : 0;
        const rewardTt = eligibility.eligible ? rawRewardTt : 0;
        const rewardEssence = eligibility.eligible ? rawRewardEssence : 0;
        const rewardItems = eligibility.eligible ? rawRewardItems : [];

        if (rewardLockedWalletLt > 0) {
          const lockRes = await grantLockedPetWalletLt(cleanId, rewardLockedWalletLt);
          if (!lockRes?.success) {
            throw new Error('Grant locked_pet_wallet_lt failed');
          }
        }
        mUser.last_seen_update_version = targetVersion;
        mUser.linh_thach += rewardLt;
        mUser.red_gold_crystals += rewardTt;
        mUser.farm_essence += rewardEssence;
        const mInv = memUpdateInventory.get(cleanId) || {};
        const grantedItems = [];
        for (const it of rewardItems) {
          mInv[it.item_id] = Number(mInv[it.item_id] || 0) + Number(it.quantity || 1);
          grantedItems.push({ item_id: it.item_id, quantity: it.quantity, ignore_cap: Boolean(it.ignore_cap), total_now: mInv[it.item_id], label: it.label });
        }
        memUpdateInventory.set(cleanId, mInv);
        setAckCache(cleanId, targetVersion);
        const grantedRealmStarterTl = await maybeGrantV28RealmStarterTl(cleanId, targetVersion, now, options);
        const starterSuffix = grantedRealmStarterTl > 0
          ? `\n• **+${grantedRealmStarterTl.toLocaleString('vi-VN')}** ${em('su_realm_star', em('su_sparkle'))} **Tri Linh Khai Quốc** *(Vạn Giới Chinh Đồ • khóa nội bộ)*`
          : '';

        const memMessage = eligibility.eligible
          ? `${em('su_sparkle')} Đã xác nhận cập nhật **v${targetVersion}** & nhận thưởng **${bundle.summary}**!${starterSuffix}`
          : `${em('su_sparkle')} Đã xác nhận cập nhật **v${targetVersion}** — toàn bộ lệnh tu luyện đã mở khóa!${starterSuffix}\n• *Lưu ý quà cập nhật:* Tài khoản chưa đủ điều kiện nhận quà mở bản (${eligibility.reasons.join(' • ')}) — chúc đạo hữu tu luyện vui vẻ!`;

        return {
          success: true,
          title: okAckTitle,
          acknowledged_version: targetVersion,
          needs_update_ack: 'false',
          gift_eligible: eligibility.eligible,
          gift_ineligible_reasons: eligibility.reasons,
          granted_lt: rewardLt,
          granted_locked_pet_wallet_lt: rewardLockedWalletLt,
          granted_realm_starter_tl: grantedRealmStarterTl,
          granted_tt: rewardTt,
          granted_farm_essence: rewardEssence,
          granted_items: grantedItems,
          already_acknowledged: false,
          linh_thach: mUser.linh_thach,
          red_gold_crystals: mUser.red_gold_crystals,
          farm_essence: mUser.farm_essence,
          message: memMessage,
        };
      }
      if (rawRewardLockedWalletLt > 0) {
        await grantLockedPetWalletLt(cleanId, rawRewardLockedWalletLt).catch(() => {});
      }
      const grantedRealmStarterTl = await maybeGrantV28RealmStarterTl(cleanId, targetVersion, now, options);
      setAckCache(cleanId, targetVersion);
      return {
        success: true,
        title: okAckTitle,
        acknowledged_version: targetVersion,
        needs_update_ack: 'false',
        gift_eligible: true,
        gift_ineligible_reasons: [],
        granted_lt: rawRewardLt,
        granted_locked_pet_wallet_lt: rawRewardLockedWalletLt,
        granted_realm_starter_tl: grantedRealmStarterTl,
        granted_tt: rawRewardTt,
        granted_farm_essence: rawRewardEssence,
        granted_items: rawRewardItems.map((i) => ({ item_id: i.item_id, quantity: i.quantity, ignore_cap: Boolean(i.ignore_cap) })),
        already_acknowledged: false,
        message: `${em('su_sparkle')} Đã xác nhận cập nhật **v${targetVersion}** & nhận thưởng **${bundle.summary}**!`,
      };
    }

    let preUser = null;
    if (supabase) {
      const { data: preRow } = await supabase
        .from('users')
        .select('last_daily, last_chat_exp_at, voice_joined_at, updated_at')
        .eq('user_id', cleanId)
        .maybeSingle();
      if (preRow) preUser = preRow;
    }

    await ensureUserInitialized(cleanId);
    const { data: user, error: selUserErr } = await supabase
      .from('users')
      .select('level, linh_thach, red_gold_crystals, farm_essence, last_seen_update_version, last_daily, last_chat_exp_at, voice_joined_at, updated_at')
      .eq('user_id', cleanId)
      .maybeSingle();
    if (selUserErr) {
      throw new Error(`Update ack user query failed: ${selUserErr.message}`);
    }

    const currentVer = String(user?.last_seen_update_version || '').trim();
    const currentBal = Number(user?.linh_thach || 0);
    if (currentVer === targetVersion || (currentVer && compareVersionTuple(currentVer, targetVersion) >= 0)) {
      setAckCache(cleanId, currentVer);
      return {
        success: true,
        title: okAckTitle,
        acknowledged_version: currentVer,
        needs_update_ack: 'false',
        granted_lt: 0,
        granted_locked_pet_wallet_lt: 0,
        granted_tt: 0,
        granted_farm_essence: 0,
        granted_items: [],
        already_acknowledged: true,
        linh_thach: currentBal,
        message: `${em('su_sparkle')} Bạn đã xác nhận bản cập nhật **v${targetVersion}** trước đó rồi! *(Số dư: **${currentBal.toLocaleString('vi-VN')}** ${lt})*`,
      };
    }

    const userForEligibility = {
      ...user,
      last_daily: preUser?.last_daily ?? user?.last_daily,
      last_chat_exp_at: preUser?.last_chat_exp_at ?? user?.last_chat_exp_at,
      voice_joined_at: preUser?.voice_joined_at ?? user?.voice_joined_at,
      updated_at: preUser?.updated_at ?? user?.updated_at,
    };
    const eligibility = checkUpdateGiftEligibility(cleanId, userForEligibility, now);
    const rewardLt = eligibility.eligible ? rawRewardLt : 0;
    const rewardLockedWalletLt = eligibility.eligible ? rawRewardLockedWalletLt : 0;
    const rewardTt = eligibility.eligible ? rawRewardTt : 0;
    const rewardEssence = eligibility.eligible ? rawRewardEssence : 0;
    const rewardItems = eligibility.eligible ? rawRewardItems : [];

    const prevTt = Number(user?.red_gold_crystals || 0);
    const prevEssence = Number(user?.farm_essence || 0);
    const nextTt = prevTt + rewardTt;
    const nextEssence = prevEssence + rewardEssence;
    const nowIso = now.toISOString();
    const { data: updatedRows, error: updErr } = await supabase
      .from('users')
      .update({
        last_seen_update_version: targetVersion,
        red_gold_crystals: nextTt,
        farm_essence: nextEssence,
        updated_at: nowIso,
      })
      .eq('user_id', cleanId)
      .or(`last_seen_update_version.is.null,last_seen_update_version.neq.${targetVersion}`)
      .select('linh_thach, red_gold_crystals, farm_essence, last_seen_update_version');

    if (updErr) {
      throw new Error(`Update ack failed: ${updErr.message}`);
    }

    const updatedRow = Array.isArray(updatedRows) ? updatedRows[0] : updatedRows;
    if (!updatedRow) {
      setAckCache(cleanId, targetVersion);
      return {
        success: true,
        title: okAckTitle,
        acknowledged_version: targetVersion,
        needs_update_ack: 'false',
        granted_lt: 0,
        granted_locked_pet_wallet_lt: 0,
        granted_tt: 0,
        granted_farm_essence: 0,
        granted_items: [],
        already_acknowledged: true,
        linh_thach: currentBal,
        message: `${em('su_sparkle')} Bạn đã xác nhận bản cập nhật **v${targetVersion}** trước đó rồi!`,
      };
    }

    const revertCas = async () => {
      try {
        await supabase
          .from('users')
          .update({
            last_seen_update_version: user?.last_seen_update_version ?? null,
            red_gold_crystals: prevTt,
            farm_essence: prevEssence,
            updated_at: new Date().toISOString(),
          })
          .eq('user_id', cleanId);
      } catch {
        // ignore rollback error
      }
    };

    let finalBal = Number(updatedRow.linh_thach ?? currentBal);
    if (rewardLt > 0) {
      const ltRes = await adjustUserLinhThachAtomic(cleanId, rewardLt, { client: supabase });
      if (!ltRes.ok) {
        await revertCas();
        throw new Error(`Update ack LT credit failed: ${ltRes.error || 'UNKNOWN'}`);
      }
      finalBal = Number(ltRes.newBalance ?? (currentBal + rewardLt));
    }

    // Cấp locked_pet_wallet_lt & vật phẩm quà tặng SAU khi CAS last_seen_update_version thành công (tránh double-grant race)
    if (rewardLockedWalletLt > 0) {
      const lockRes = await grantLockedPetWalletLt(cleanId, rewardLockedWalletLt);
      if (!lockRes?.success) {
        if (rewardLt > 0) {
          await adjustUserLinhThachAtomic(cleanId, -rewardLt, { client: supabase }).catch(() => {});
        }
        await revertCas();
        throw new Error(`Grant locked_pet_wallet_lt failed after CAS: ${lockRes?.error || 'UNKNOWN'}`);
      }
    }

    // Cấp vật phẩm quà tặng — BỎ QUA GIỚI HẠN TRẦN (ví dụ +5 Thẻ Reset Tháp Đơn, +5 Thẻ Reset Tháp 3, +1 Thẻ Tournament đẩy thẳng vào túi!)
    const grantedItems = [];
    try {
      for (const it of rewardItems) {
        const nextQty = await grantInventoryItemIgnoreCap(cleanId, it.item_id, it.item_category || 'consumable', it.quantity);
        grantedItems.push({ item_id: it.item_id, item_category: it.item_category || 'consumable', quantity: it.quantity, total_now: nextQty, label: it.label });
      }
    } catch (itemGrantErr) {
      for (const gi of grantedItems) {
        await adjustInventoryQtyAtomic(cleanId, gi.item_id, gi.item_category || 'consumable', -Math.abs(Number(gi.quantity || 0)), null, { client: supabase }).catch(() => {});
      }
      if (rewardLt > 0) {
        await adjustUserLinhThachAtomic(cleanId, -rewardLt, { client: supabase }).catch(() => {});
      }
      await revertCas();
      throw itemGrantErr;
    }
    setAckCache(cleanId, targetVersion);
    if (grantedItems.length > 0) {
      invalidateInventoryCache(cleanId);
    }
    const grantedRealmStarterTl = await maybeGrantV28RealmStarterTl(cleanId, targetVersion, now, options);

    const finalTt = Number(updatedRow.red_gold_crystals ?? nextTt);
    const finalEss = Number(updatedRow.farm_essence ?? nextEssence);
    const starterLine = grantedRealmStarterTl > 0
      ? `• **+${grantedRealmStarterTl.toLocaleString('vi-VN')}** ${em('su_realm_star', em('su_sparkle'))} **Tri Linh Khai Quốc** *(Vạn Giới Chinh Đồ • khóa nội bộ)*`
      : null;

    if (!eligibility.eligible) {
      return {
        success: true,
        title: okAckTitle,
        acknowledged_version: targetVersion,
        needs_update_ack: 'false',
        gift_eligible: false,
        gift_ineligible_reasons: eligibility.reasons,
        granted_lt: 0,
        granted_locked_pet_wallet_lt: 0,
        granted_realm_starter_tl: grantedRealmStarterTl,
        granted_tt: 0,
        granted_farm_essence: 0,
        granted_items: [],
        already_acknowledged: false,
        linh_thach: finalBal,
        red_gold_crystals: finalTt,
        farm_essence: finalEss,
        message: [
          `${em('su_sparkle')} **Xác nhận cập nhật v${targetVersion} thành công!** Toàn bộ lệnh tu luyện đã sẵn sàng.`,
          ...(starterLine ? [starterLine] : []),
          `• **Lưu ý quà mở bản:** Tài khoản chưa đủ điều kiện nhận quà cập nhật (${eligibility.reasons.join(' • ')}) — chúc đạo hữu tu luyện vui vẻ!`,
        ].join('\n'),
      };
    }

    const rewardLines = [
      ...(rewardLt > 0 ? [`• **+${rewardLt.toLocaleString('vi-VN')}** ${lt} Linh Thạch *(Ví: **${finalBal.toLocaleString('vi-VN')} LT**)*`] : []),
      ...(rewardLockedWalletLt > 0 ? [`• **+${rewardLockedWalletLt.toLocaleString('vi-VN')}** ${em('pet_wallet_pouch', lt)} **Quỹ Ví Tiêu Vặt Pet (Khóa V2.0)**`] : []),
      ...(starterLine ? [starterLine] : []),
      ...(rewardTt > 0 ? [`• **+${rewardTt}** ${em('red_gold_crystal', em('su_sparkle'))} Xích Kim Tinh Thạch (TT) *(Hiện có: **${finalTt} TT**)*`] : []),
      ...(rewardEssence > 0 ? [`• **+${rewardEssence.toLocaleString('vi-VN')}** ${farmEmoji('farm_essence') || em('su_sprout')} Linh Quả *(Hiện có: **${finalEss.toLocaleString('vi-VN')}**)*`] : []),
      ...grantedItems.map((gi) => `• **+${gi.quantity}** ${em(gi.item_id, em('su_sparkle'))} **${gi.label || gi.item_id}** *(Hiện có trong túi: **${gi.total_now}** — quà không giới hạn trần)*`),
    ];

    return {
      success: true,
      title: okAckTitle,
      acknowledged_version: targetVersion,
      needs_update_ack: 'false',
      gift_eligible: true,
      gift_ineligible_reasons: [],
      granted_lt: rewardLt,
      granted_locked_pet_wallet_lt: rewardLockedWalletLt,
      granted_realm_starter_tl: grantedRealmStarterTl,
      granted_tt: rewardTt,
      granted_farm_essence: rewardEssence,
      granted_items: grantedItems,
      already_acknowledged: false,
      linh_thach: finalBal,
      red_gold_crystals: finalTt,
      farm_essence: finalEss,
      message: `${em('su_sparkle')} **Xác nhận cập nhật v${targetVersion} thành công & nhận trọn gói quà mở bản!**\n${rewardLines.join('\n')}\nToàn bộ lệnh tu luyện đã sẵn sàng — chúc đạo hữu tu luyện vui vẻ!`,
    };
  });
}
