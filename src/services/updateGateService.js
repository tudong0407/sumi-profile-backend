/**
 * src/services/updateGateService.js
 * Cổng xác nhận Nhật Ký Cập Nhật lần đầu (First-Command Update Ack Gate — v1.2):
 * - Cache RAM `ackVersionCache` cho 0ms overhead sau khi user đã bấm Xác Nhận.
 * - Chỉ chặn 18 lệnh gameplay (KHÔNG bao giờ chặn Chat/Voice EXP, /updates, /wiki, /info, /profile, /rank, /top, /health).
 */

import { supabase as _supabase } from '../config/supabase.js';
import { withGlobalUserLock } from '../utils/userMutex.js';
import {
  adjustUserLinhThachAtomic,
  adjustInventoryQtyAtomic,
  adjustUserSignatureTicketsAtomic,
} from '../utils/atomicLedger.js';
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

export const V31_UPDATE_GIFT_BUNDLE = Object.freeze({
  linh_thach: 30000,
  locked_pet_wallet_lt: 30000,
  realm_starter_tl: 0,
  signature_tickets: 15,
  santhu_ma_hon_tinh: 30,
  santhu_lure_count: 2,
  santhu_lure_charges: 40,
  red_gold_crystals: 0,
  farm_essence: 0,
  items: Object.freeze([
    Object.freeze({
      item_id: 'potion_luck_supreme',
      item_category: 'consumable',
      quantity: 1,
      ignore_cap: true,
      label: 'Hồng Mông Khí Vận Dịch',
    }),
    Object.freeze({
      item_id: 'tower_reset_card',
      item_category: 'consumable',
      quantity: 3,
      ignore_cap: true,
      label: 'Thẻ Tẩy Tủy Tháp Thí Luyện',
    }),
    Object.freeze({
      item_id: 'team_tower_reset_card',
      item_category: 'consumable',
      quantity: 3,
      ignore_cap: true,
      label: 'Thẻ Tẩy Tủy Tam Thú',
    }),
    Object.freeze({
      item_id: 'dungeon_reset_card',
      item_category: 'consumable',
      quantity: 1,
      ignore_cap: true,
      label: 'Thẻ Reset Bí Cảnh',
    }),
    Object.freeze({
      item_id: 'tournament_reset_card',
      item_category: 'consumable',
      quantity: 1,
      ignore_cap: true,
      label: 'Thẻ Chiêu Chiến Vạn Giới',
    }),
    Object.freeze({
      item_id: 'wish_silk_ribbon',
      item_category: 'consumable',
      quantity: 2,
      ignore_cap: true,
      label: 'Dải Lụa Cầu Phúc Miễn Phí',
    }),
    Object.freeze({
      item_id: 'frost_crystal',
      item_category: 'avatar_frame',
      quantity: 1,
      ignore_cap: true,
      label: 'Khung Hàn Băng Lưu Ly',
    }),
  ]),
  summary:
    '+30.000 LT + 30.000 LT Ví Pet Khóa + 15× Vé Cầu Trận + 2× Hương Dụ (40 lượt) + 30× Ma Hồn Tinh + 1× Hồng Mông Khí Vận Dịch + 3× Tháp Đơn + 3× Tháp 3 + 1× Bí Cảnh + 1× Tournament + 2× Dải Lụa Cầu Phúc + Khung Hàn Băng Lưu Ly',
});

export function resolveUpdateAckBundle(version = LATEST_VERSION) {
  const cleanVer = String(version || LATEST_VERSION).trim().replace(/^v/i, '');
  if (cleanVer === '3.1') {
    const fromLog = getUpdateAckBundle(cleanVer);
    const ids = new Set((Array.isArray(fromLog?.items) ? fromLog.items : []).map((it) => it?.item_id));
    if (
      Number(fromLog?.linh_thach || 0) === 30000
      && Number(fromLog?.locked_pet_wallet_lt || 0) === 30000
      && Number(fromLog?.signature_tickets || 0) === 15
      && Number(fromLog?.santhu_ma_hon_tinh || 0) === 30
      && Number(fromLog?.santhu_lure_charges || 0) === 40
      && ids.has('frost_crystal')
    ) {
      return fromLog;
    }
    return {
      ...V31_UPDATE_GIFT_BUNDLE,
      items: V31_UPDATE_GIFT_BUNDLE.items.map((it) => ({ ...it })),
    };
  }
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

async function grantInventoryItemIgnoreCap(userId, itemId, itemCategory, deltaQty, nowIso = new Date().toISOString()) {
  const addQty = Math.max(0, Math.floor(Number(deltaQty || 0)));
  if (!supabase || addQty <= 0) {
    return { item_id: itemId, item_category: itemCategory || 'consumable', quantity: addQty, totalNow: addQty, invCredited: false, frameNewlyInserted: false, alreadyOwnedFrame: false };
  }
  const cat = itemCategory || 'consumable';
  let frameNewlyInserted = false;
  let alreadyOwnedFrame = false;

  if (cat === 'avatar_frame') {
    const { data: existingFrame, error: readFrameErr } = await supabase
      .from('user_frames')
      .select('frame_id, purchased_at')
      .eq('user_id', userId)
      .eq('frame_id', itemId)
      .maybeSingle();
    if (readFrameErr) {
      throw new Error(`Update ack user_frames read failed (${itemId}): ${readFrameErr.message}`);
    }
    if (!existingFrame) {
      const { error: upsertFrameErr } = await supabase
        .from('user_frames')
        .upsert(
          { user_id: userId, frame_id: itemId, purchased_at: nowIso },
          { onConflict: 'user_id,frame_id' },
        );
      if (upsertFrameErr) {
        throw new Error(`Update ack user_frames upsert failed (${itemId}): ${upsertFrameErr.message}`);
      }
      frameNewlyInserted = true;
    } else {
      // Preserve pre-existing frame row & original purchased_at (never clobber or delete on rollback)
      alreadyOwnedFrame = true;
    }
    return {
      item_id: itemId,
      item_category: cat,
      quantity: alreadyOwnedFrame ? 0 : 1,
      totalNow: 1,
      invCredited: false,
      frameNewlyInserted,
      alreadyOwnedFrame,
    };
  }

  const invRes = await adjustInventoryQtyAtomic(userId, itemId, cat, addQty, null, { client: supabase });
  if (!invRes.ok) {
    throw new Error(`Update ack inventory failed (${itemId}): ${invRes.error || 'UNKNOWN'}`);
  }
  return {
    item_id: itemId,
    item_category: cat,
    quantity: addQty,
    totalNow: invRes.newQty,
    invCredited: true,
    frameNewlyInserted: false,
    alreadyOwnedFrame: false,
  };
}

async function grantSanthuRewardsAtomic(userId, addMht, addLureCharges, nowIso = new Date().toISOString()) {
  const mhtDelta = Math.max(0, Math.floor(Number(addMht || 0)));
  const lureDelta = Math.max(0, Math.floor(Number(addLureCharges || 0)));
  if (!supabase || (mhtDelta <= 0 && lureDelta <= 0)) {
    return { applied: false, inserted: false, mhtDelta: 0, lureDelta: 0, totalMht: 0, totalLureCharges: 0 };
  }
  const MAX_ATTEMPTS = 8;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const { data: existing, error: readErr } = await supabase
      .from('santhu_user_state')
      .select('ma_hon_tinh, lure_charges')
      .eq('user_id', userId)
      .maybeSingle();
    if (readErr) {
      throw new Error(`Update ack santhu_user_state read failed: ${readErr.message}`);
    }
    if (!existing) {
      const { error: insErr } = await supabase
        .from('santhu_user_state')
        .insert({
          user_id: userId,
          ma_hon_tinh: mhtDelta,
          lure_charges: lureDelta,
          updated_at: nowIso,
        });
      if (!insErr) {
        return {
          applied: true,
          inserted: true,
          mhtDelta,
          lureDelta,
          totalMht: mhtDelta,
          totalLureCharges: lureDelta,
        };
      }
      if (insErr.code === '23505' || /duplicate/i.test(insErr.message || '')) continue;
      throw new Error(`Update ack santhu_user_state insert failed: ${insErr.message}`);
    }
    const curMht = Math.max(0, Math.floor(Number(existing.ma_hon_tinh || 0)));
    const curLure = Math.max(0, Math.floor(Number(existing.lure_charges || 0)));
    const nextMht = curMht + mhtDelta;
    const nextLure = curLure + lureDelta;
    const { data: updated, error: updErr } = await supabase
      .from('santhu_user_state')
      .update({ ma_hon_tinh: nextMht, lure_charges: nextLure, updated_at: nowIso })
      .eq('user_id', userId)
      .eq('ma_hon_tinh', curMht)
      .eq('lure_charges', curLure)
      .select('ma_hon_tinh, lure_charges')
      .maybeSingle();
    if (updErr) {
      throw new Error(`Update ack santhu_user_state update failed: ${updErr.message}`);
    }
    const updRow = Array.isArray(updated) ? updated[0] : updated;
    if (updRow) {
      return {
        applied: true,
        inserted: false,
        mhtDelta,
        lureDelta,
        totalMht: Number(updRow.ma_hon_tinh ?? nextMht),
        totalLureCharges: Number(updRow.lure_charges ?? nextLure),
      };
    }
  }
  throw new Error('Update ack santhu_user_state CAS conflict exhausted retries');
}

async function rollbackSanthuRewardsAtomic(userId, santhuRec) {
  if (!supabase || !santhuRec?.applied) return { ok: true };
  try {
    if (santhuRec.inserted) {
      const { error } = await supabase.from('santhu_user_state').delete().eq('user_id', userId);
      if (error) return { ok: false, error: error.message };
      return { ok: true };
    }
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const { data: existing, error: readErr } = await supabase
        .from('santhu_user_state')
        .select('ma_hon_tinh, lure_charges')
        .eq('user_id', userId)
        .maybeSingle();
      if (readErr) return { ok: false, error: readErr.message };
      if (!existing) return { ok: true };
      const curMht = Math.max(0, Math.floor(Number(existing.ma_hon_tinh || 0)));
      const curLure = Math.max(0, Math.floor(Number(existing.lure_charges || 0)));
      const { data: updated, error: updErr } = await supabase
        .from('santhu_user_state')
        .update({
          ma_hon_tinh: Math.max(0, curMht - santhuRec.mhtDelta),
          lure_charges: Math.max(0, curLure - santhuRec.lureDelta),
          updated_at: new Date().toISOString(),
        })
        .eq('user_id', userId)
        .eq('ma_hon_tinh', curMht)
        .eq('lure_charges', curLure)
        .select('ma_hon_tinh')
        .maybeSingle();
      if (updErr) return { ok: false, error: updErr.message };
      if (updated) return { ok: true };
    }
    return { ok: false, error: 'SANTHU_ROLLBACK_CAS_CONFLICT' };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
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
    const rawRewardTickets = Math.max(0, Math.floor(Number(bundle.signature_tickets || 0)));
    const rawRewardSanthuMht = Math.max(0, Math.floor(Number(bundle.santhu_ma_hon_tinh || 0)));
    const rawRewardSanthuLureCount = Math.max(0, Math.floor(Number(bundle.santhu_lure_count || 0)));
    const rawRewardSanthuLureCharges = Math.max(0, Math.floor(Number(bundle.santhu_lure_charges || 0)));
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
            granted_signature_tickets: 0,
            granted_santhu_ma_hon_tinh: 0,
            granted_santhu_lure_charges: 0,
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
        const rewardTickets = eligibility.eligible ? rawRewardTickets : 0;
        const rewardSanthuMht = eligibility.eligible ? rawRewardSanthuMht : 0;
        const rewardSanthuLureCharges = eligibility.eligible ? rawRewardSanthuLureCharges : 0;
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
        mUser.signature_tickets = Number(mUser.signature_tickets || 0) + rewardTickets;
        mUser.santhu_ma_hon_tinh = Number(mUser.santhu_ma_hon_tinh || 0) + rewardSanthuMht;
        mUser.santhu_lure_charges = Number(mUser.santhu_lure_charges || 0) + rewardSanthuLureCharges;
        mUser.red_gold_crystals += rewardTt;
        mUser.farm_essence += rewardEssence;
        const mInv = memUpdateInventory.get(cleanId) || {};
        const grantedItems = [];
        for (const it of rewardItems) {
          if (it.item_category === 'avatar_frame') {
            grantedItems.push({ item_id: it.item_id, item_category: 'avatar_frame', quantity: it.quantity, ignore_cap: true, total_now: 1, label: it.label });
          } else {
            mInv[it.item_id] = Number(mInv[it.item_id] || 0) + Number(it.quantity || 1);
            grantedItems.push({ item_id: it.item_id, item_category: it.item_category || 'consumable', quantity: it.quantity, ignore_cap: Boolean(it.ignore_cap), total_now: mInv[it.item_id], label: it.label });
          }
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
          granted_signature_tickets: rewardTickets,
          granted_santhu_ma_hon_tinh: rewardSanthuMht,
          granted_santhu_lure_charges: rewardSanthuLureCharges,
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
    const rewardTickets = eligibility.eligible ? rawRewardTickets : 0;
    const rewardSanthuMht = eligibility.eligible ? rawRewardSanthuMht : 0;
    const rewardSanthuLureCount = eligibility.eligible ? rawRewardSanthuLureCount : 0;
    const rewardSanthuLureCharges = eligibility.eligible ? rawRewardSanthuLureCharges : 0;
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
    let ltCredited = false;
    if (rewardLt > 0) {
      const ltRes = await adjustUserLinhThachAtomic(cleanId, rewardLt, { client: supabase });
      if (!ltRes.ok) {
        await revertCas();
        throw new Error(`Update ack LT credit failed: ${ltRes.error || 'UNKNOWN'}`);
      }
      ltCredited = true;
      finalBal = Number(ltRes.newBalance ?? (currentBal + rewardLt));
    }

    const grantedRecords = [];
    let ticketsCredited = false;
    let finalTickets = 0;
    let santhuRec = { applied: false, inserted: false, mhtDelta: 0, lureDelta: 0, totalMht: 0, totalLureCharges: 0 };

    const compensateAndMaybeRevertCas = async (reason, extraFailures = []) => {
      const rollbackFailures = [...extraFailures];
      if (santhuRec.applied) {
        const srRb = await rollbackSanthuRewardsAtomic(cleanId, santhuRec);
        if (!srRb.ok) rollbackFailures.push({ step: 'santhu_user_state', error: srRb.error });
      }
      if (ticketsCredited && rewardTickets > 0) {
        const tkRb = await adjustUserSignatureTicketsAtomic(cleanId, -rewardTickets, { client: supabase }).catch((e) => ({ ok: false, error: e?.message || String(e) }));
        if (!tkRb?.ok) rollbackFailures.push({ step: 'signature_tickets', error: tkRb?.error || 'FAILED' });
      }
      for (let i = grantedRecords.length - 1; i >= 0; i -= 1) {
        const rec = grantedRecords[i];
        if (rec.frameNewlyInserted) {
          const { error: dfErr } = await supabase.from('user_frames').delete().eq('user_id', cleanId).eq('frame_id', rec.item_id);
          if (dfErr) rollbackFailures.push({ step: 'user_frames_delete', item_id: rec.item_id, error: dfErr.message });
        }
        if (rec.invCredited && rec.quantity > 0) {
          const invRb = await adjustInventoryQtyAtomic(cleanId, rec.item_id, rec.item_category || 'consumable', -Math.abs(rec.quantity), null, { client: supabase }).catch((e) => ({ ok: false, error: e?.message || String(e) }));
          if (!invRb?.ok) rollbackFailures.push({ step: 'user_inventory_debit', item_id: rec.item_id, error: invRb?.error || 'FAILED' });
        }
      }
      if (ltCredited && rewardLt > 0) {
        const ltRb = await adjustUserLinhThachAtomic(cleanId, -rewardLt, { client: supabase }).catch((e) => ({ ok: false, error: e?.message || String(e) }));
        if (!ltRb?.ok) rollbackFailures.push({ step: 'linh_thach_debit', error: ltRb?.error || 'FAILED' });
      }
      if (rollbackFailures.length === 0) {
        await revertCas();
      } else {
        setAckCache(cleanId, targetVersion);
        console.error('[UpdateGate][CRITICAL_RECONCILIATION_REQUIRED]', { userId: cleanId, targetVersion, reason, rollbackFailures });
      }
    };

    // Cấp vật phẩm quà tặng — BỎ QUA GIỚI HẠN TRẦN (user_frames giữ nguyên purchased_at nếu đã có)
    const grantedItems = [];
    try {
      for (const it of rewardItems) {
        const rec = await grantInventoryItemIgnoreCap(cleanId, it.item_id, it.item_category || 'consumable', it.quantity, nowIso);
        grantedRecords.push(rec);
        grantedItems.push({
          item_id: it.item_id,
          item_category: rec.item_category,
          quantity: rec.quantity,
          total_now: rec.totalNow,
          label: it.label,
          already_owned: Boolean(rec.alreadyOwnedFrame),
        });
      }
      if (rewardTickets > 0) {
        const tktRes = await adjustUserSignatureTicketsAtomic(cleanId, rewardTickets, { client: supabase });
        if (!tktRes?.ok) {
          throw new Error(`Update ack signature_tickets credit failed: ${tktRes?.error || 'UNKNOWN'}`);
        }
        ticketsCredited = true;
        finalTickets = Number(tktRes.newBalance ?? rewardTickets);
      }
      if (rewardSanthuMht > 0 || rewardSanthuLureCharges > 0) {
        santhuRec = await grantSanthuRewardsAtomic(cleanId, rewardSanthuMht, rewardSanthuLureCharges, nowIso);
      }
    } catch (itemGrantErr) {
      await compensateAndMaybeRevertCas(itemGrantErr?.message || String(itemGrantErr));
      throw itemGrantErr;
    }

    // Cấp locked_pet_wallet_lt SAU khi CAS & vật phẩm thành công (xác minh & rollback chống double-claim!)
    if (rewardLockedWalletLt > 0) {
      let prevLockedWalletLt = null;
      try {
        const { data: preQp } = await supabase
          .from('user_quanli_profiles')
          .select('locked_pet_wallet_lt')
          .eq('user_id', cleanId)
          .maybeSingle();
        if (preQp && preQp.locked_pet_wallet_lt !== undefined && preQp.locked_pet_wallet_lt !== null) {
          prevLockedWalletLt = Math.max(0, Math.floor(Number(preQp.locked_pet_wallet_lt || 0)));
        }
      } catch {
        prevLockedWalletLt = null;
      }
      let lockRes = null;
      let lockErr = null;
      try {
        lockRes = await grantLockedPetWalletLt(cleanId, rewardLockedWalletLt);
      } catch (err) {
        lockErr = err;
      }
      if (lockErr || !lockRes?.success) {
        const lockedRbFailures = [];
        try {
          const { data: postQp, error: postQpErr } = await supabase
            .from('user_quanli_profiles')
            .select('locked_pet_wallet_lt')
            .eq('user_id', cleanId)
            .maybeSingle();
          if (postQpErr && lockErr) {
            lockedRbFailures.push({ step: 'locked_pet_wallet_lt_verify', error: postQpErr.message });
          } else if (postQp && postQp.locked_pet_wallet_lt !== null && postQp.locked_pet_wallet_lt !== undefined) {
            const curLocked = Math.max(0, Math.floor(Number(postQp.locked_pet_wallet_lt || 0)));
            if (curLocked > (prevLockedWalletLt ?? 0)) {
              const { error: rbErr } = await supabase
                .from('user_quanli_profiles')
                .update({ locked_pet_wallet_lt: Math.max(0, curLocked - rewardLockedWalletLt), updated_at: new Date().toISOString() })
                .eq('user_id', cleanId)
                .eq('locked_pet_wallet_lt', curLocked);
              if (rbErr) lockedRbFailures.push({ step: 'locked_pet_wallet_lt_debit', error: rbErr.message });
            }
          }
        } catch (ex) {
          if (lockErr) lockedRbFailures.push({ step: 'locked_pet_wallet_lt_verify', error: ex?.message || String(ex) });
        }
        await compensateAndMaybeRevertCas(`Grant locked_pet_wallet_lt failed: ${lockErr?.message || lockRes?.error || 'UNKNOWN'}`, lockedRbFailures);
        throw new Error(`Grant locked_pet_wallet_lt failed after CAS: ${lockErr?.message || lockRes?.error || 'UNKNOWN'}`);
      }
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
      ...(rewardLockedWalletLt > 0 ? [`• **+${rewardLockedWalletLt.toLocaleString('vi-VN')}** ${em('pet_wallet_pouch', lt)} **Quỹ Ví Tiêu Vặt Pet (Khóa)**`] : []),
      ...(rewardTickets > 0 ? [`• **+${rewardTickets}** ${em('ve_cau_tran', em('su_gacha_dice'))} **Vé Cầu Trận** *(Hiện có: **${finalTickets}**)*`] : []),
      ...(rewardSanthuLureCharges > 0 ? [`• **+${rewardSanthuLureCount || Math.floor(rewardSanthuLureCharges / 20)}×** ${em('santhu_lure', em('su_sparkle'))} **Hương Dụ Thú Linh** *(+${rewardSanthuLureCharges} lượt • tổng **${santhuRec.totalLureCharges}** lượt)*`] : []),
      ...(rewardSanthuMht > 0 ? [`• **+${rewardSanthuMht}** ${em('ma_hon_tinh', em('evo_crystal'))} **Ma Hồn Tinh** *(Kho `/santhu`: **${santhuRec.totalMht}**)*`] : []),
      ...(starterLine ? [starterLine] : []),
      ...(rewardTt > 0 ? [`• **+${rewardTt}** ${em('red_gold_crystal', em('su_sparkle'))} Xích Kim Tinh Thạch (TT) *(Hiện có: **${finalTt} TT**)*`] : []),
      ...(rewardEssence > 0 ? [`• **+${rewardEssence.toLocaleString('vi-VN')}** ${farmEmoji('farm_essence') || em('su_sprout')} Linh Quả *(Hiện có: **${finalEss.toLocaleString('vi-VN')}**)*`] : []),
      ...grantedItems.map((gi) => (
        gi.already_owned
          ? `• ${em(gi.item_id, em('su_sparkle'))} **${gi.label || gi.item_id}** *(đã sở hữu từ trước — giữ nguyên)*`
          : `• **+${gi.quantity}** ${em(gi.item_id, em('su_sparkle'))} **${gi.label || gi.item_id}** *(Hiện có trong túi: **${gi.total_now}** — quà không giới hạn trần)*`
      )),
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
      granted_signature_tickets: rewardTickets,
      granted_santhu_ma_hon_tinh: rewardSanthuMht,
      granted_santhu_lure_charges: rewardSanthuLureCharges,
      granted_realm_starter_tl: grantedRealmStarterTl,
      granted_tt: rewardTt,
      granted_farm_essence: rewardEssence,
      granted_items: grantedItems,
      already_acknowledged: false,
      linh_thach: finalBal,
      signature_tickets: finalTickets,
      red_gold_crystals: finalTt,
      farm_essence: finalEss,
      message: `${em('su_sparkle')} **Xác nhận cập nhật v${targetVersion} thành công & nhận trọn gói quà Noel!**\n${rewardLines.join('\n')}\nToàn bộ lệnh tu luyện đã sẵn sàng — chúc đạo hữu Giáng Sinh an lành!`,
    };
  });
}
