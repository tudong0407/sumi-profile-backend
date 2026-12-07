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
      linh_thach: Number(data.linh_thach || 0),
      red_gold_crystals: Number(data.red_gold_crystals || 0),
      farm_essence: Number(data.farm_essence || 0),
      last_seen_update_version: data.last_seen_update_version || null,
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
    const rewardLt = getUpdateAckReward(LATEST_VERSION);
    const bundle = getUpdateAckBundle(LATEST_VERSION);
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

export async function acknowledgeUpdate(userId) {
  const cleanId = sanitizeUserId(userId);
  const okAckTitle = `${em('su_sparkle')} ĐÃ XÁC NHẬN CẬP NHẬT v${LATEST_VERSION}`;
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
    const bundle = getUpdateAckBundle(LATEST_VERSION);
    const rewardLt = bundle.linh_thach;
    const rewardLockedWalletLt = Number(bundle.locked_pet_wallet_lt || 0);
    const rewardTt = bundle.red_gold_crystals;
    const rewardEssence = bundle.farm_essence;
    const rewardItems = bundle.items || [];
    const lt = em('su_linhthach');

    if (!supabase) {
      if (memUpdateUsers) {
        let mUser = memUpdateUsers.get(cleanId);
        if (!mUser) {
          mUser = { user_id: cleanId, linh_thach: 0, red_gold_crystals: 0, farm_essence: 0, last_seen_update_version: null };
          memUpdateUsers.set(cleanId, mUser);
        }
        const memVer = String(mUser.last_seen_update_version || '').trim();
        if (memVer === LATEST_VERSION || (memVer && compareVersionTuple(memVer, LATEST_VERSION) >= 0)) {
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
            message: `${em('su_sparkle')} Bạn đã xác nhận bản cập nhật **v${LATEST_VERSION}** trước đó rồi! *(Số dư: **${Number(mUser.linh_thach || 0).toLocaleString('vi-VN')}** ${lt})*`,
          };
        }
        if (rewardLockedWalletLt > 0) {
          const lockRes = await grantLockedPetWalletLt(cleanId, rewardLockedWalletLt);
          if (!lockRes?.success) {
            throw new Error('Grant locked_pet_wallet_lt failed');
          }
        }
        mUser.last_seen_update_version = LATEST_VERSION;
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
        setAckCache(cleanId, LATEST_VERSION);
        return {
          success: true,
          title: okAckTitle,
          acknowledged_version: LATEST_VERSION,
          needs_update_ack: 'false',
          granted_lt: rewardLt,
          granted_locked_pet_wallet_lt: rewardLockedWalletLt,
          granted_tt: rewardTt,
          granted_farm_essence: rewardEssence,
          granted_items: grantedItems,
          already_acknowledged: false,
          linh_thach: mUser.linh_thach,
          red_gold_crystals: mUser.red_gold_crystals,
          farm_essence: mUser.farm_essence,
          message: `${em('su_sparkle')} Đã xác nhận cập nhật **v${LATEST_VERSION}** & nhận thưởng **${bundle.summary}**!`,
        };
      }
      if (rewardLockedWalletLt > 0) {
        await grantLockedPetWalletLt(cleanId, rewardLockedWalletLt).catch(() => {});
      }
      setAckCache(cleanId, LATEST_VERSION);
      return {
        success: true,
        title: okAckTitle,
        acknowledged_version: LATEST_VERSION,
        needs_update_ack: 'false',
        granted_lt: rewardLt,
        granted_locked_pet_wallet_lt: rewardLockedWalletLt,
        granted_tt: rewardTt,
        granted_farm_essence: rewardEssence,
        granted_items: rewardItems.map((i) => ({ item_id: i.item_id, quantity: i.quantity, ignore_cap: Boolean(i.ignore_cap) })),
        already_acknowledged: false,
        message: `${em('su_sparkle')} Đã xác nhận cập nhật **v${LATEST_VERSION}** & nhận thưởng **${bundle.summary}**!`,
      };
    }

    await ensureUserInitialized(cleanId);
    const { data: user, error: selUserErr } = await supabase
      .from('users')
      .select('linh_thach, red_gold_crystals, farm_essence, last_seen_update_version')
      .eq('user_id', cleanId)
      .maybeSingle();
    if (selUserErr) {
      throw new Error(`Update ack user query failed: ${selUserErr.message}`);
    }

    const currentVer = String(user?.last_seen_update_version || '').trim();
    const currentBal = Number(user?.linh_thach || 0);
    if (currentVer === LATEST_VERSION || (currentVer && compareVersionTuple(currentVer, LATEST_VERSION) >= 0)) {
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
        message: `${em('su_sparkle')} Bạn đã xác nhận bản cập nhật **v${LATEST_VERSION}** trước đó rồi! *(Số dư: **${currentBal.toLocaleString('vi-VN')}** ${lt})*`,
      };
    }

    const prevTt = Number(user?.red_gold_crystals || 0);
    const prevEssence = Number(user?.farm_essence || 0);
    const nextTt = prevTt + rewardTt;
    const nextEssence = prevEssence + rewardEssence;
    const nowIso = new Date().toISOString();
    const { data: updatedRows, error: updErr } = await supabase
      .from('users')
      .update({
        last_seen_update_version: LATEST_VERSION,
        red_gold_crystals: nextTt,
        farm_essence: nextEssence,
        updated_at: nowIso,
      })
      .eq('user_id', cleanId)
      .or(`last_seen_update_version.is.null,last_seen_update_version.neq.${LATEST_VERSION}`)
      .select('linh_thach, red_gold_crystals, farm_essence, last_seen_update_version');

    if (updErr) {
      throw new Error(`Update ack failed: ${updErr.message}`);
    }

    const updatedRow = Array.isArray(updatedRows) ? updatedRows[0] : updatedRows;
    if (!updatedRow) {
      setAckCache(cleanId, LATEST_VERSION);
      return {
        success: true,
        title: okAckTitle,
        acknowledged_version: LATEST_VERSION,
        needs_update_ack: 'false',
        granted_lt: 0,
        granted_locked_pet_wallet_lt: 0,
        granted_tt: 0,
        granted_farm_essence: 0,
        granted_items: [],
        already_acknowledged: true,
        linh_thach: currentBal,
        message: `${em('su_sparkle')} Bạn đã xác nhận bản cập nhật **v${LATEST_VERSION}** trước đó rồi!`,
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

    // Cấp vật phẩm quà tặng — BỎ QUA GIỚI HẠN TRẦN (ví dụ +5 Thẻ Reset Tháp đẩy thẳng lên bất kể túi đang có 15/15!)
    const grantedItems = [];
    for (const it of rewardItems) {
      const nextQty = await grantInventoryItemIgnoreCap(cleanId, it.item_id, it.item_category || 'consumable', it.quantity);
      grantedItems.push({ item_id: it.item_id, quantity: it.quantity, total_now: nextQty, label: it.label });
    }
    setAckCache(cleanId, LATEST_VERSION);
    invalidateInventoryCache(cleanId);

    const finalTt = Number(updatedRow.red_gold_crystals ?? nextTt);
    const finalEss = Number(updatedRow.farm_essence ?? nextEssence);
    const rewardLines = [
      `• **+${rewardLt.toLocaleString('vi-VN')}** ${lt} Linh Thạch *(Ví: **${finalBal.toLocaleString('vi-VN')} LT**)*`,
      ...(rewardLockedWalletLt > 0 ? [`• **+${rewardLockedWalletLt.toLocaleString('vi-VN')}** ${em('pet_wallet_pouch', lt)} **Quỹ Ví Tiêu Vặt Pet (Khóa V2.0)**`] : []),
      ...(rewardTt > 0 ? [`• **+${rewardTt}** ${em('red_gold_crystal', em('su_sparkle'))} Xích Kim Tinh Thạch (TT) *(Hiện có: **${finalTt} TT**)*`] : []),
      ...(rewardEssence > 0 ? [`• **+${rewardEssence.toLocaleString('vi-VN')}** ${farmEmoji('farm_essence') || em('su_sprout')} Linh Quả *(Hiện có: **${finalEss.toLocaleString('vi-VN')}**)*`] : []),
      ...grantedItems.map((gi) => `• **+${gi.quantity}** ${em(gi.item_id, em('su_sparkle'))} **${gi.label || gi.item_id}** *(Hiện có trong túi: **${gi.total_now}** — quà không giới hạn trần)*`),
    ];

    return {
      success: true,
      title: okAckTitle,
      acknowledged_version: LATEST_VERSION,
      needs_update_ack: 'false',
      granted_lt: rewardLt,
      granted_locked_pet_wallet_lt: rewardLockedWalletLt,
      granted_tt: rewardTt,
      granted_farm_essence: rewardEssence,
      granted_items: grantedItems,
      already_acknowledged: false,
      linh_thach: finalBal,
      red_gold_crystals: finalTt,
      farm_essence: finalEss,
      message: `${em('su_sparkle')} **Xác nhận cập nhật v${LATEST_VERSION} thành công & nhận trọn gói quà mở bản!**\n${rewardLines.join('\n')}\nToàn bộ lệnh tu luyện đã sẵn sàng — chúc đạo hữu tu luyện vui vẻ!`,
    };
  });
}
