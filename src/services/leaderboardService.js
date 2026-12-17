/**
 * src/services/leaderboardService.js
 * Bảng Xếp Hạng Server (/top) — v1.4:
 * - Ẩn hoàn toàn Tiểu thư Fuyumi (757091869183311872) khỏi mọi BXH cá nhân (level, power, wealth, marry);
 *   vẫn giữ nguyên Fuyumi trong bảng Gia Tộc (/giatoc).
 * - Tổng kết & tự động trao quà Top 10 Lực Chiến vào 19:00 Chủ Nhật hàng tuần (UTC+7).
 */

import { supabase } from '../config/supabase.js';
import { MARRY_RING_RANK, FUYUMI_USER_ID, NHIEM_NHIEM_BOT_ID } from '../data/catalog.js';
export const EXCLUDED_LEADERBOARD_IDS = new Set([FUYUMI_USER_ID, NHIEM_NHIEM_BOT_ID]);
import { em, uiEm, ringEmoji, realmEmoji, petEmoji } from '../config/emojiHelper.js';
import { getRealmByLevel } from './profileService.js';
import { computeMarriageBuffs } from './marryService.js';
import { getVnDateKey, memoryDailyActivityStats } from './expService.js';
import { getQuanliLeaderboardRows, __isQuanliTestMode } from './quanliService.js';
import { invalidateInventoryCache } from './inventoryService.js';
import { withGlobalUserLock } from '../utils/userMutex.js';
import { adjustUserLinhThachAtomic, adjustInventoryQtyAtomic } from '../utils/atomicLedger.js';

export const VALID_LEADERBOARD_TYPES = ['level', 'power', 'wealth', 'marry', 'chat', 'voice', 'merchant', 'fishing'];

let _fishingCatalogCache = null;
async function loadFishingCatalogSafe() {
  if (_fishingCatalogCache) return _fishingCatalogCache;
  try {
    _fishingCatalogCache = await import('../data/v22FishingCatalog.js');
    return _fishingCatalogCache;
  } catch {
    return null;
  }
}
export const DAILY_ACTIVITY_REWARDS = [2000, 1400, 900];
export const WEEKLY_ANNOUNCEMENT_CHANNEL_ID = '1033227438735507488';

export const WEEKLY_POWER_REWARD_TIERS = [
  {
    minRank: 1,
    maxRank: 1,
    linh_thach: 15000,
    items: [
      { item_id: 'tower_reset_card', qty: 2 },
      { item_id: 'enchant_stone', qty: 8 },
      { item_id: 'food_survival_pill', qty: 3 },
      { item_id: 'food_yield_tea', qty: 2 },
      { item_id: 'food_speed_fruit', qty: 2 },
      { item_id: 'gacha_ticket_domain', qty: 3 },
    ],
  },
  {
    minRank: 2,
    maxRank: 2,
    linh_thach: 11000,
    items: [
      { item_id: 'tower_reset_card', qty: 2 },
      { item_id: 'enchant_stone', qty: 6 },
      { item_id: 'food_survival_pill', qty: 2 },
      { item_id: 'food_yield_tea', qty: 2 },
      { item_id: 'food_speed_fruit', qty: 1 },
      { item_id: 'gacha_ticket_domain', qty: 2 },
    ],
  },
  {
    minRank: 3,
    maxRank: 3,
    linh_thach: 8000,
    items: [
      { item_id: 'tower_reset_card', qty: 1 },
      { item_id: 'enchant_stone', qty: 5 },
      { item_id: 'food_survival_pill', qty: 2 },
      { item_id: 'food_yield_tea', qty: 1 },
      { item_id: 'food_speed_fruit', qty: 1 },
      { item_id: 'gacha_ticket_domain', qty: 2 },
    ],
  },
  {
    minRank: 4,
    maxRank: 5,
    linh_thach: 5000,
    items: [
      { item_id: 'tower_reset_card', qty: 1 },
      { item_id: 'enchant_stone', qty: 3 },
      { item_id: 'food_survival_pill', qty: 1 },
      { item_id: 'food_yield_tea', qty: 1 },
      { item_id: 'gacha_ticket_equip', qty: 1 },
    ],
  },
  {
    minRank: 6,
    maxRank: 10,
    linh_thach: 3000,
    items: [
      { item_id: 'enchant_stone', qty: 2 },
      { item_id: 'food_survival_pill', qty: 1 },
      { item_id: 'food_speed_fruit', qty: 1 },
    ],
  },
];

function rankBadge(idx) {
  if (idx === 0) return uiEm('ui_medal_1');
  if (idx === 1) return uiEm('ui_medal_2');
  if (idx === 2) return uiEm('ui_medal_3');
  return `\`#${idx + 1}\``;
}

export function getRewardTierForRank(rank) {
  const r = Number(rank) || 0;
  return WEEKLY_POWER_REWARD_TIERS.find((t) => r >= t.minRank && r <= t.maxRank) || null;
}

export function getVnIsoWeekKey(date = new Date()) {
  const vn = new Date(date.getTime() + 7 * 3600 * 1000);
  const d = new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function isSundayWeeklySettlementWindow(date = new Date()) {
  const vn = new Date(date.getTime() + 7 * 3600 * 1000);
  return vn.getUTCDay() === 0 && vn.getUTCHours() >= 19;
}

async function grantInventoryItem(userId, itemId, qty) {
  if (!supabase || !userId || !itemId || qty <= 0) return;
  const res = await adjustInventoryQtyAtomic(userId, itemId, 'consumable', qty, null, { client: supabase });
  if (!res.ok) {
    throw new Error(`Leaderboard inventory grant failed (${itemId}): ${res.error || 'UNKNOWN'}`);
  }
  invalidateInventoryCache(userId);
}

const leaderboardCache = new Map();
const LEADERBOARD_CACHE_TTL_MS = 30 * 1000;

export function clearLeaderboardCache() {
  leaderboardCache.clear();
}

export async function getServerLeaderboard(rawType = 'level', limitRaw = 10, options = {}) {
  const cleanType = String(rawType || 'level').trim().toLowerCase();
  const type = VALID_LEADERBOARD_TYPES.includes(cleanType) ? cleanType : 'level';
  const limit = Math.max(1, Math.min(20, Number(limitRaw) || 10));
  const db = options.supabase !== undefined ? options.supabase : supabase;

  const useCache = process.env.NODE_ENV !== 'test'
    && !options.noCache
    && !options.dateKey
    && !options.now
    && options.supabase === undefined;
  const cacheKey = `${type}:${limit}`;
  if (useCache) {
    const cached = leaderboardCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }
  }

  if (!db && type !== 'chat' && type !== 'voice' && !(type === 'merchant' && __isQuanliTestMode())) {
    const msg = 'Supabase chưa sẵn sàng.';
    return {
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      title: 'THIÊN BẢNG TẠM GIÁN ĐOẠN',
      summary_leaderboard: msg,
      description: msg,
      message: msg,
    };
  }

  let title = '';
  let entries = [];
  let extraFishingRecords = null;

  if (type === 'level') {
    title = `${em('su_level_up')} BẢNG XẾP HẠNG • CAO THỦ TU VI (TOP ${limit})`;
    const { data, error } = await db
      .from('users')
      .select('user_id, username, level, exp')
      .neq('user_id', FUYUMI_USER_ID)
      .neq('user_id', NHIEM_NHIEM_BOT_ID)
      .order('level', { ascending: false })
      .order('exp', { ascending: false })
      .limit(limit);
    if (error) throw new Error(`Leaderboard level query failed: ${error.message}`);

    entries = (data || [])
      .filter((u) => !EXCLUDED_LEADERBOARD_IDS.has(String(u.user_id)))
      .slice(0, limit)
      .map((u, idx) => ({
        rank: idx + 1,
        user_id: u.user_id,
        username: u.username,
        level: Number(u.level) || 1,
        exp: Number(u.exp) || 0,
        realm: getRealmByLevel(Number(u.level) || 1),
        line: `${rankBadge(idx)} **${u.username}** — ${realmEmoji(u.level)} **Lv.${u.level}** *(${u.realm || getRealmByLevel(u.level)} • ${Number(u.exp || 0).toLocaleString('vi-VN')} EXP)*`,
      }));
  } else if (type === 'wealth') {
    title = `${em('su_linhthach')} BẢNG XẾP HẠNG • PHÚ HỘ LINH THẠCH (TOP ${limit})`;
    const { data, error } = await db
      .from('users')
      .select('user_id, username, level, linh_thach')
      .neq('user_id', FUYUMI_USER_ID)
      .neq('user_id', NHIEM_NHIEM_BOT_ID)
      .order('linh_thach', { ascending: false })
      .order('level', { ascending: false })
      .limit(limit);
    if (error) throw new Error(`Leaderboard wealth query failed: ${error.message}`);

    entries = (data || [])
      .filter((u) => !EXCLUDED_LEADERBOARD_IDS.has(String(u.user_id)))
      .slice(0, limit)
      .map((u, idx) => ({
        rank: idx + 1,
        user_id: u.user_id,
        username: u.username,
        level: Number(u.level) || 1,
        linh_thach: Number(u.linh_thach) || 0,
        line: `${rankBadge(idx)} **${u.username}** — **${Number(u.linh_thach || 0).toLocaleString('vi-VN')}** ${em('su_linhthach')} *(Lv.${Number(u.level) || 1})*`,
      }));
  } else if (type === 'power') {
    title = `${em('su_crossed_swords')} BẢNG XẾP HẠNG • CHIẾN THẦN LINH THÚ (TOP ${limit})`;
    const { data: pets, error } = await db
      .from('user_pets')
      .select('user_id, pet_name, pet_type, level, star, power_score, is_evolved, is_hon_nguyen')
      .eq('is_active', true)
      .neq('user_id', FUYUMI_USER_ID)
      .neq('user_id', NHIEM_NHIEM_BOT_ID)
      .order('power_score', { ascending: false })
      .limit(limit * 2);
    if (error) throw new Error(`Leaderboard power query failed: ${error.message}`);

    // Deduplicate by user_id (keep highest active pet power) & strictly exclude Fuyumi + Bot Nhiễm Nhiễm
    const seenUsers = new Set();
    const filteredPets = [];
    for (const p of pets || []) {
      const uid = String(p.user_id || '');
      if (!uid || EXCLUDED_LEADERBOARD_IDS.has(uid) || seenUsers.has(uid)) continue;
      seenUsers.add(uid);
      filteredPets.push(p);
      if (filteredPets.length >= limit) break;
    }

    const uids = filteredPets.map((p) => p.user_id).filter(Boolean);
    const { data: users } = uids.length
      ? await db.from('users').select('user_id, username, level').in('user_id', uids)
      : { data: [] };
    const userMap = new Map((users || []).map((u) => [u.user_id, u]));

    entries = filteredPets.map((p, idx) => {
      const owner = userMap.get(p.user_id);
      const ownerName = owner?.username || `Tu Sĩ #${String(p.user_id || '').slice(-4)}`;
      const pwr = Number(p.power_score) || 0;
      return {
        rank: idx + 1,
        user_id: p.user_id,
        username: ownerName,
        pet_name: p.pet_name,
        pet_type: p.pet_type,
        power_score: pwr,
        line: `${rankBadge(idx)} **${ownerName}** — ${petEmoji(p.pet_type, em('su_pet_paw'), Boolean(p.is_evolved), Boolean(p.is_hon_nguyen))} **${p.pet_name}** *(Lv.${p.level} • ${p.star}★)* — **${pwr.toLocaleString('vi-VN')} Lực**`,
      };
    });
  } else if (type === 'chat' || type === 'voice') {
    const now = options.now instanceof Date ? options.now : new Date();
    const dateKey = options.dateKey || getVnDateKey(now);
    const isChat = type === 'chat';
    title = isChat
      ? `${uiEm('ui_chat_bubble')} BẢNG XẾP HẠNG • TOP CHAT NGÀY (${dateKey} • TOP ${limit})`
      : `${uiEm('ui_voice_mic')} BẢNG XẾP HẠNG • TOP VOICE NGÀY (${dateKey} • TOP ${limit})`;

    let rows = [];
    if (db) {
      const orderCol = isChat ? 'chat_exp' : 'voice_exp';
      const { data, error } = await db
        .from('daily_activity_stats')
        .select('user_id, chat_exp, chat_count, voice_exp, voice_minutes')
        .eq('date_key', dateKey)
        .neq('user_id', FUYUMI_USER_ID)
        .neq('user_id', NHIEM_NHIEM_BOT_ID)
        .gt(orderCol, 0)
        .order(orderCol, { ascending: false })
        .limit(limit);
      if (error) throw new Error(`Leaderboard ${type} query failed: ${error.message}`);

      const uids = (data || []).map((r) => r.user_id).filter(Boolean);
      const { data: users } = uids.length
        ? await db.from('users').select('user_id, username').in('user_id', uids)
        : { data: [] };
      const uMap = new Map((users || []).map((u) => [String(u.user_id), u.username]));
      rows = (data || []).map((r) => ({
        ...r,
        username: uMap.get(String(r.user_id)) || `Tu Sĩ #${String(r.user_id).slice(-4)}`,
      }));
    } else {
      const dayMap = memoryDailyActivityStats.get(dateKey);
      const all = dayMap ? [...dayMap.values()] : [];
      rows = all
        .filter((r) => !EXCLUDED_LEADERBOARD_IDS.has(String(r.user_id)) && (isChat ? r.chat_exp > 0 : r.voice_exp > 0))
        .sort((a, b) => (isChat ? b.chat_exp - a.chat_exp : b.voice_exp - a.voice_exp))
        .slice(0, limit);
    }

    entries = rows
      .filter((r) => !EXCLUDED_LEADERBOARD_IDS.has(String(r.user_id)))
      .slice(0, limit)
      .map((r, idx) => {
        const expVal = Number(isChat ? r.chat_exp : r.voice_exp) || 0;
        const unitTxt = isChat
          ? `${Number(r.chat_count || 0).toLocaleString('vi-VN')} tin nhắn`
          : `${Number(r.voice_minutes || 0).toLocaleString('vi-VN')} phút voice`;
        return {
          rank: idx + 1,
          user_id: r.user_id,
          username: r.username,
          exp: expVal,
          ...(isChat ? { chat_count: Number(r.chat_count || 0) } : { voice_minutes: Number(r.voice_minutes || 0) }),
          line: `${rankBadge(idx)} **${r.username}** — **${expVal.toLocaleString('vi-VN')} EXP** *(${unitTxt})*`,
        };
      });
  } else if (type === 'merchant') {
    title = `${em('shop_milk_tea', em('su_sparkle'))} BẢNG XẾP HẠNG • ĐẠI THƯƠNG TIÊN GIỚI (TOP ${limit})`;
    const mRows = await getQuanliLeaderboardRows(EXCLUDED_LEADERBOARD_IDS);
    entries = mRows
      .filter((r) => !EXCLUDED_LEADERBOARD_IDS.has(String(r.user_id)))
      .slice(0, limit)
      .map((r, idx) => ({
        rank: idx + 1,
        user_id: r.user_id,
        username: r.username,
        level: Number(r.level || 1),
        merchant_score: Number(r.merchant_score || 0),
        line: `${rankBadge(idx)} **${r.username}** *(Lv.${Number(r.level || 1)})* — **${Number(r.merchant_score || 0).toLocaleString('vi-VN')} Điểm Thương Hội**`,
      }));
  } else if (type === 'fishing') {
    title = `${em('rod_t6_hon_don', em('su_winner_trophy'))} BẢNG XẾP HẠNG • NGƯ BẢNG TIÊN HỒ (TOP ${limit})`;
    const [profilesRes, recordsRes, fishCat] = await Promise.all([
      db
        .from('user_fishing_profiles')
        .select('*')
        .order('total_catches', { ascending: false })
        .limit(Math.max(50, limit * 3)),
      Promise.resolve()
        .then(() => {
          const tbl = db.from('server_fish_records');
          return tbl
            ? tbl.select('*').order('record_weight_kg', { ascending: false }).limit(15)
            : { data: [], error: null };
        })
        .catch(() => ({ data: [], error: null })),
      loadFishingCatalogSafe(),
    ]);

    if (profilesRes?.error) {
      throw new Error(`Leaderboard fishing query failed: ${profilesRes.error.message}`);
    }

    const fishById = fishCat?.FISH_BY_ID || {};
    const rankedRows = (profilesRes?.data || [])
      .filter((r) => {
        const uid = String(r?.user_id || '');
        if (!uid || EXCLUDED_LEADERBOARD_IDS.has(uid)) return false;
        return (
          Number(r.total_catches || 0) > 0
          || Number(r.best_weight_kg || 0) > 0
          || Number(r.total_boss_kills || 0) > 0
        );
      })
      .sort((a, b) => (
        (Number(b.total_catches || 0) - Number(a.total_catches || 0))
        || (Number(b.best_weight_kg || 0) - Number(a.best_weight_kg || 0))
        || (Number(b.total_boss_kills || 0) - Number(a.total_boss_kills || 0))
      ))
      .slice(0, limit);

    const rawRecords = Array.isArray(recordsRes?.data) ? recordsRes.data : [];
    const filteredRecords = rawRecords
      .filter((rec) => {
        const holderId = String(rec?.user_id ?? rec?.holder_user_id ?? '');
        if (holderId && EXCLUDED_LEADERBOARD_IDS.has(holderId)) return false;
        return Number(rec?.record_weight_kg ?? rec?.weight_kg ?? 0) > 0;
      })
      .sort((a, b) => Number(b.record_weight_kg ?? b.weight_kg ?? 0) - Number(a.record_weight_kg ?? a.weight_kg ?? 0))
      .slice(0, 5);

    const allLookupUids = [
      ...new Set([
        ...rankedRows.map((r) => String(r.user_id)).filter(Boolean),
        ...filteredRecords.map((r) => String(r?.user_id ?? r?.holder_user_id ?? '')).filter(Boolean),
      ]),
    ];

    const usersRes = allLookupUids.length > 0
      ? await db.from('users').select('user_id, username, level').in('user_id', allLookupUids)
      : { data: [] };
    const userMap = new Map((usersRes?.data || []).map((u) => [String(u.user_id), u]));

    entries = rankedRows.map((r, idx) => {
      const uid = String(r.user_id);
      const owner = userMap.get(uid);
      const ownerName = owner?.username || `Tu Sĩ #${uid.slice(-4)}`;
      const ownerLv = Number(owner?.level || 1);
      const totalCatches = Math.max(0, Math.floor(Number(r.total_catches || 0)));
      const bestWeightKg = Math.max(0, Number(r.best_weight_kg || 0));
      const totalBossKills = Math.max(0, Math.floor(Number(r.total_boss_kills || 0)));
      const rodTier = Math.max(1, Math.floor(Number(r.rod_tier || 1)));
      return {
        rank: idx + 1,
        user_id: uid,
        username: ownerName,
        level: ownerLv,
        rod_tier: rodTier,
        total_catches: totalCatches,
        best_weight_kg: Number(bestWeightKg.toFixed(2)),
        total_boss_kills: totalBossKills,
        line: `${rankBadge(idx)} **${ownerName}** — **${totalCatches.toLocaleString('vi-VN')} cá** • Kỷ lục **${bestWeightKg.toFixed(2)} kg** • Hạ Boss **${totalBossKills.toLocaleString('vi-VN')}**`,
      };
    });

    extraFishingRecords = filteredRecords.map((rec) => {
      const fishId = String(rec.fish_id || '');
      const meta = fishById[fishId] || {};
      const holderId = String(rec.user_id ?? rec.holder_user_id ?? '');
      const owner = userMap.get(holderId);
      const holderName = rec.holder_name
        || rec.username
        || rec.holder_username
        || owner?.username
        || (holderId ? `Tu Sĩ #${holderId.slice(-4)}` : 'Ẩn Danh');
      const weightKg = Number(Number(rec.record_weight_kg ?? rec.weight_kg ?? 0).toFixed(2));
      const fishName = rec.fish_name || meta.name || meta.fish_name || fishId;
      return {
        fish_id: fishId,
        fish_name: fishName,
        user_id: holderId,
        holder_user_id: holderId,
        username: holderName,
        holder_name: holderName,
        record_weight_kg: weightKg,
        is_golden: Boolean(rec.is_golden),
        set_at: rec.set_at || rec.caught_at || rec.updated_at || null,
        caught_at: rec.set_at || rec.caught_at || rec.updated_at || null,
      };
    });
  } else {
    title = `${em('ring_mythic')} BẢNG XẾP HẠNG • TIÊN LỮ VĨNH KẾT (TOP ${limit})`;
    const { data: marriedUsers, error } = await db
      .from('users')
      .select('user_id, username, marry_user_id, marry_username, marry_ring_id, marry_date')
      .not('marry_user_id', 'is', null);
    if (error) throw new Error(`Leaderboard marry query failed: ${error.message}`);

    const seenPairs = new Set();
    const pairs = [];
    const now = new Date();
    for (const u of marriedUsers || []) {
      if (EXCLUDED_LEADERBOARD_IDS.has(String(u.user_id)) || EXCLUDED_LEADERBOARD_IDS.has(String(u.marry_user_id))) continue;
      const pairKey = [String(u.user_id), String(u.marry_user_id)].sort().join(':');
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);

      const mBuffs = computeMarriageBuffs(u.marry_ring_id || 'ring_common', u.marry_date, now);
      pairs.push({
        user_id: u.user_id,
        username: u.username,
        partner_id: u.marry_user_id,
        partner_name: u.marry_username || `Tu Sĩ #${String(u.marry_user_id).slice(-4)}`,
        ring_id: mBuffs.ring_id,
        ring_name: mBuffs.ring_name,
        ring_rank: MARRY_RING_RANK[mBuffs.ring_id] || 1,
        married_days: mBuffs.married_days,
        exp_bonus_pct: mBuffs.total_exp_bonus_pct,
      });
    }

    pairs.sort((a, b) => (b.married_days - a.married_days) || (b.ring_rank - a.ring_rank));
    entries = pairs.slice(0, limit).map((cp, idx) => ({
      rank: idx + 1,
      ...cp,
      line: `${rankBadge(idx)} **${cp.username}** ${uiEm('ui_heart_couple')} **${cp.partner_name}** — ${ringEmoji(cp.ring_id)} *${cp.ring_name}* (**${cp.married_days} ngày** • +${cp.exp_bonus_pct}% EXP)`,
    }));
  }

  const dailyRewardNote = (type === 'chat' || type === 'voice')
    ? `\n\n${uiEm('ui_gift_box')} *Chốt sổ lúc **00:00 (UTC+7)** mỗi ngày: Top 1 **${DAILY_ACTIVITY_REWARDS[0].toLocaleString('vi-VN')}** • Top 2 **${DAILY_ACTIVITY_REWARDS[1].toLocaleString('vi-VN')}** • Top 3 **${DAILY_ACTIVITY_REWARDS[2].toLocaleString('vi-VN')}** ${em('su_linhthach')}!*`
    : '';

  const fishingRecordSuffix = (type === 'fishing' && Array.isArray(extraFishingRecords) && extraFishingRecords.length > 0)
    ? [
        '',
        '',
        `• ${em('fish_p7_thai_co_con_bang_au', em('su_winner_trophy'))} **Kỷ Lục Đại Ngư Toàn Server:**`,
        ...extraFishingRecords.map(
          (rec) => `\u00A0\u00A0↳ ${em(rec.fish_id, em('su_sparkle'))} **${rec.fish_name}:** **${rec.record_weight_kg.toFixed(2)} kg** — *${rec.username}*`,
        ),
      ].join('\n')
    : '';

  const summaryLeaderboard = entries.length > 0
    ? (entries.map((e) => e.line).join('\n') + fishingRecordSuffix + dailyRewardNote).slice(0, 1900)
    : (`• Chưa có dữ liệu xếp hạng cho mục này.${fishingRecordSuffix}${dailyRewardNote}`).slice(0, 1900);

  const result = {
    success: true,
    type,
    limit,
    title,
    entries,
    ...(type === 'fishing' ? { records: extraFishingRecords || [], server_records: extraFishingRecords || [] } : {}),
    summary_leaderboard: summaryLeaderboard,
    description: summaryLeaderboard,
    message: `${title}\n\n${summaryLeaderboard}`,
  };
  if (useCache) {
    leaderboardCache.set(cacheKey, { value: result, expiresAt: Date.now() + LEADERBOARD_CACHE_TTL_MS });
  }
  return result;
}

/**
 * Tổng kết & tự động trao quà Top 10 Lực Chiến lúc 19:00 Chủ Nhật (UTC+7).
 * Idempotent theo week_key trong bảng public.weekly_leaderboard_runs.
 */
export async function settleWeeklyPowerLeaderboard(opts = {}) {
  if (!supabase) {
    return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Supabase chưa sẵn sàng.' };
  }

  const now = opts.now instanceof Date ? opts.now : new Date();
  const force = Boolean(opts.force);
  const weekKey = opts.weekKey || getVnIsoWeekKey(now);

  if (!force && !isSundayWeeklySettlementWindow(now)) {
    return {
      success: true,
      settled: false,
      should_announce: false,
      reason: 'NOT_SETTLEMENT_WINDOW',
      week_key: weekKey,
      message: 'Chưa tới khung giờ tổng kết 19:00 Chủ Nhật (UTC+7).',
    };
  }

  return withGlobalUserLock(`weekly_lb:${weekKey}`, async () => {
    // Atomic check/lock
    const { data: existingRun } = await supabase
      .from('weekly_leaderboard_runs')
      .select('week_key, distributed_at')
      .eq('week_key', weekKey)
      .maybeSingle();

    if (existingRun) {
      return {
        success: true,
        settled: false,
        already_settled: true,
        should_announce: false,
        week_key: weekKey,
        message: `Bảng xếp hạng tuần ${weekKey} đã được phát quà trước đó.`,
      };
    }

    const lb = await getServerLeaderboard('power', 10);
    if (!lb.success) return lb;

    const topEntries = (lb.entries || []).filter((e) => !EXCLUDED_LEADERBOARD_IDS.has(String(e.user_id)));
    const rewardLines = [];
    const distributedRecords = [];

    // Lock row first to prevent duplicate payout on concurrent cron calls
    const { error: lockErr } = await supabase
      .from('weekly_leaderboard_runs')
      .insert({
        week_key: weekKey,
        distributed_at: now.toISOString(),
        top_entries: [],
        announcement_text: '',
      });

    if (lockErr) {
      return {
        success: true,
        settled: false,
        already_settled: true,
        should_announce: false,
        week_key: weekKey,
        message: `Tuần ${weekKey} đang hoặc đã được tổng kết (${lockErr.message}).`,
      };
    }

    const ltIcon = em('su_linhthach');
    for (const entry of topEntries) {
      const tier = getRewardTierForRank(entry.rank);
      if (!tier) continue;

      if (!opts.dryRun) {
        const ltRes = await adjustUserLinhThachAtomic(entry.user_id, tier.linh_thach, { client: supabase });
        if (!ltRes.ok) {
          console.warn('[Leaderboard] Weekly LT payout skipped/failed:', entry.user_id, ltRes.error);
        }
        for (const it of tier.items) {
          await grantInventoryItem(entry.user_id, it.item_id, it.qty);
        }
      }

      const itemBadgeStr = tier.items
        .map((it) => `${em(it.item_id)}×${it.qty}`)
        .join(' ');
      rewardLines.push(
        `${rankBadge(entry.rank - 1)} <@${entry.user_id}> (**${Number(entry.power_score).toLocaleString('vi-VN')} Lực**) → **+${tier.linh_thach.toLocaleString('vi-VN')}** ${ltIcon} + ${itemBadgeStr}`,
      );
      distributedRecords.push({
        rank: entry.rank,
        user_id: entry.user_id,
        username: entry.username,
        power_score: entry.power_score,
        linh_thach: tier.linh_thach,
        items: tier.items,
      });
    }

    const announcementTitle = `${em('su_winner_trophy')} TỔNG KẾT TOP 10 LỰC CHIẾN TUẦN ${weekKey} (19:00 CHỦ NHẬT)`;
    const announcementDesc = [
      `Chúc mừng các Cao Thủ đã xưng bá Bảng Xếp Hạng Chiến Lực Tu Tiên Giới tuần **${weekKey}**! Toàn bộ Linh Thạch, Đá Khắc Ấn, Thẻ Reset Tháp & Lương Thảo Khám Phá đã tự động gửi thẳng vào túi đồ:`,
      '',
      ...(rewardLines.length > 0 ? rewardLines : ['• Tuần này chưa có tu sĩ ghi danh bảng lực chiến.']),
      '',
      `*${em('su_sparkle')} Hẹn gặp lại vào **19:00 Chủ Nhật tuần tới** — dùng \`/top loai:power\` để theo dõi thứ hạng mỗi ngày!*`,
    ].join('\n');

    await supabase
      .from('weekly_leaderboard_runs')
      .update({
        top_entries: distributedRecords,
        announcement_text: announcementDesc,
      })
      .eq('week_key', weekKey);

    return {
      success: true,
      settled: true,
      should_announce: topEntries.length > 0,
      channel_id: WEEKLY_ANNOUNCEMENT_CHANNEL_ID,
      week_key: weekKey,
      winners_count: distributedRecords.length,
      distributed: distributedRecords,
      announcement_embed: {
        title: announcementTitle,
        description: announcementDesc.slice(0, 3900),
        color: '#f59e0b',
        footer: '',
      },
    };
  });
}

const memoryDailySettledKeys = new Set();

export function resetMemoryDailySettledKeys() {
  memoryDailySettledKeys.clear();
}

/**
 * Tổng kết & tự động trao thưởng Top 1–3 Chat & Top 1–3 Voice mỗi ngày lúc 00:00 (UTC+7).
 * - Top 1: 500 LT • Top 2: 400 LT • Top 3: 300 LT (trao riêng biệt cho cả Top Chat và Top Voice).
 * - Ẩn hoàn toàn Tiểu thư Fuyumi (757091869183311872) khỏi danh sách nhận thưởng.
 */
export async function settleDailyActivityLeaderboard(now = new Date(), { force = false, targetDateKey = null } = {}) {
  const refDate = now instanceof Date ? now : new Date(now);
  const yesterdayDate = new Date(refDate.getTime() - 24 * 3600 * 1000);
  const dateKey = targetDateKey || getVnDateKey(yesterdayDate);

  return withGlobalUserLock(`daily_lb:${dateKey}`, async () => {
    if (supabase) {
      if (!force) {
        const { error: claimErr } = await supabase
          .from('daily_activity_settlements')
          .insert({
            date_key: dateKey,
            winners_json: { chat: [], voice: [] },
            settled_at: new Date().toISOString(),
          });
        if (claimErr) {
          if (claimErr.code === '23505' || /duplicate|unique/i.test(claimErr.message || '')) {
            return {
              success: true,
              settled: false,
              already_settled: true,
              should_announce: false,
              date_key: dateKey,
            };
          }
          throw new Error(`Claim daily activity settlement failed: ${claimErr.message}`);
        }
      } else {
        const { error: forceErr } = await supabase
          .from('daily_activity_settlements')
          .upsert({
            date_key: dateKey,
            winners_json: { chat: [], voice: [] },
            settled_at: new Date().toISOString(),
          }, { onConflict: 'date_key' });
        if (forceErr) {
          throw new Error(`Force-claim daily activity settlement failed: ${forceErr.message}`);
        }
      }
    } else {
      if (!force && memoryDailySettledKeys.has(dateKey)) {
        return {
          success: true,
          settled: false,
          already_settled: true,
          should_announce: false,
          date_key: dateKey,
        };
      }
      memoryDailySettledKeys.add(dateKey);
    }

    const [chatLb, voiceLb] = await Promise.all([
      getServerLeaderboard('chat', 3, { dateKey }),
      getServerLeaderboard('voice', 3, { dateKey }),
    ]);

    const chatTop = (chatLb.entries || []).slice(0, 3).filter((e) => !EXCLUDED_LEADERBOARD_IDS.has(String(e.user_id)));
    const voiceTop = (voiceLb.entries || []).slice(0, 3).filter((e) => !EXCLUDED_LEADERBOARD_IDS.has(String(e.user_id)));

    const rewardUser = async (uid, amount) => {
      if (!supabase || !uid || amount <= 0) return;
      const ltRes = await adjustUserLinhThachAtomic(uid, amount, { client: supabase });
      if (!ltRes.ok) {
        console.warn('[Leaderboard] Daily LT payout failed:', uid, ltRes.error);
      }
    };

    const chatWinners = [];
    for (let i = 0; i < chatTop.length; i += 1) {
      const entry = chatTop[i];
      const ltReward = DAILY_ACTIVITY_REWARDS[i] || 900;
      await rewardUser(entry.user_id, ltReward);
      chatWinners.push({
        rank: i + 1,
        user_id: entry.user_id,
        username: entry.username,
        exp: entry.exp,
        chat_count: entry.chat_count || 0,
        linh_thach: ltReward,
      });
    }

    const voiceWinners = [];
    for (let i = 0; i < voiceTop.length; i += 1) {
      const entry = voiceTop[i];
      const ltReward = DAILY_ACTIVITY_REWARDS[i] || 900;
      await rewardUser(entry.user_id, ltReward);
      voiceWinners.push({
        rank: i + 1,
        user_id: entry.user_id,
        username: entry.username,
        exp: entry.exp,
        voice_minutes: entry.voice_minutes || 0,
        linh_thach: ltReward,
      });
    }

    const winnersJson = { chat: chatWinners, voice: voiceWinners };
    if (supabase) {
      const { error: updErr } = await supabase
        .from('daily_activity_settlements')
        .update({
          winners_json: winnersJson,
          settled_at: new Date().toISOString(),
        })
        .eq('date_key', dateKey);
      if (updErr) {
        console.warn('[Leaderboard] Failed updating daily_activity_settlements winners:', updErr.message);
      }
    }

    const lt = em('su_linhthach');
    const formatWinnerLines = (list, isChat) => {
      if (!list.length) return ['• *Chưa có tu sĩ đạt mốc hôm qua.*'];
      return list.map((w, idx) => {
        const unitTxt = isChat
          ? `${Number(w.chat_count || 0).toLocaleString('vi-VN')} tin`
          : `${Number(w.voice_minutes || 0).toLocaleString('vi-VN')} phút`;
        return `${rankBadge(idx)} <@${w.user_id}> — **${Number(w.exp || 0).toLocaleString('vi-VN')} EXP** *(${unitTxt})* → **+${w.linh_thach}** ${lt}`;
      });
    };

    const hasWinners = chatWinners.length > 0 || voiceWinners.length > 0;
    const title = `${uiEm('ui_announce_horn')} VINH DANH TOP CHAT & TOP VOICE NGÀY ${dateKey}`;
    const description = [
      `${uiEm('ui_chat_bubble')} **TOP 3 CHAT NGÀY:**`,
      ...formatWinnerLines(chatWinners, true),
      '',
      `${uiEm('ui_voice_mic')} **TOP 3 VOICE NGÀY:**`,
      ...formatWinnerLines(voiceWinners, false),
      '',
      `${em('su_sparkle')} *Đã tự động cộng Linh Thạch vào tài khoản! Chốt sổ mỗi ngày lúc **00:00 (UTC+7)**.*`,
    ].join('\n');

    return {
      success: true,
      settled: true,
      should_announce: hasWinners,
      announcement_channel_id: WEEKLY_ANNOUNCEMENT_CHANNEL_ID,
      channel_id: WEEKLY_ANNOUNCEMENT_CHANNEL_ID,
      date_key: dateKey,
      title,
      description,
      winners: winnersJson,
      announcement_embed: {
        title,
        description,
        color: '#ec4899',
        footer: '',
      },
    };
  });
}
