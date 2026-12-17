/**
 * src/services/expService.js
 * Hệ thống tích lũy EXP Chat (15–25 EXP / 45s cooldown) & Voice (50–100 EXP / 5 phút).
 * Tự động khởi tạo hồ sơ tân thủ Lv.1 + Pet Phàm Phẩm mặc định (Hóa Thạch Nham Nham Thú) vào Supabase.
 */

import { supabase } from '../config/supabase.js';
import { withGlobalUserLock } from '../utils/userMutex.js';
import { adjustUserLinhThachAtomic } from '../utils/atomicLedger.js';
import {
  FUYUMI_USER_ID,
  LEVEL_ROLE_MILESTONES,
  LEVEL_ROLE_BUFF_CONFIG,
  ROLE_BUFF_CONFIG,
  ROLE_FARM_LT_CAP_PCT,
  ROLE_QUANLI_LT_CAP_PCT,
  ROLE_EXPLORER_LT_CAP_PCT,
  ROLE_BY_ID,
  STARTER_PET,
  getClanLevelConfig,
  computeCosmeticBuffTotals,
} from '../data/catalog.js';
import { em, realmEmoji, uiEm } from '../config/emojiHelper.js';
import { computeMarriageBuffs } from './marryService.js';
import { recordClanWarScore } from './clanService.js';
import { trackQuestActivity } from './questService.js';
import { getEffectiveLuckAndFortune, getAbsEnchantCharmRuns } from './luckAndFortuneService.js';
import { getActivePetBondBuffs } from './petBondService.js';
import { getRuntimeConfig } from './runtimeConfigService.js';
import { getActiveSouvenirBuffsForUser } from './quanliService.js';
import { getActiveWishMultipliers } from './wishTreeService.js';
import { computeAquariumBuffs } from '../data/v22FishingCatalog.js';
import {
  sanitizeUserId,
  getRealmByLevel,
  getExpForNextLevel,
  getMaxRoleSlotsByLevel,
  ensureUserInitialized,
  pickCleanDisplayValue,
  computeRoleBuffTotals,
  computeActiveRoleBuffTotals,
  getUserActiveRoleBuffTotals,
} from './profileService.js';

export { computeActiveRoleBuffTotals, getUserActiveRoleBuffTotals };

export const CHAT_COOLDOWN_MS = 45 * 1000;
export const CHAT_EXP_MIN = 23;
export const CHAT_EXP_MAX = 35;
export const VOICE_BLOCK_MINUTES = 5;
export const VOICE_EXP_MIN = 85;
export const VOICE_EXP_MAX = 135;
export const MAX_VOICE_SESSION_MINUTES = 240;

export function computeSingleLevelRewardLt(lv) {
  const lvl = Math.min(100, Math.max(1, Math.floor(Number(lv) || 1)));
  if (lvl <= 1) return 0;
  const baseLt = lvl <= 19 ? 150 : lvl <= 39 ? 300 : lvl <= 59 ? 550 : lvl <= 79 ? 900 : 1500;
  const milestoneBonus = lvl % 10 === 0 ? (lvl === 100 ? 15000 : lvl * 60) : 0;
  return baseLt + milestoneBonus;
}

export function computeLevelUpLinhThachReward(highestClaimed, newLevel) {
  const prevClaimed = Math.max(1, Number(highestClaimed) || 1);
  const targetLvl = Math.min(100, Math.max(1, Number(newLevel) || 1));
  if (targetLvl <= prevClaimed) {
    return { totalReward: 0, newHighestClaimed: prevClaimed, newlyClaimedLevels: [] };
  }

  let totalReward = 0;
  const newlyClaimedLevels = [];
  for (let lvl = prevClaimed + 1; lvl <= targetLvl; lvl += 1) {
    const reward = computeSingleLevelRewardLt(lvl);
    totalReward += reward;
    newlyClaimedLevels.push({ level: lvl, reward });
  }

  return {
    totalReward,
    newHighestClaimed: targetLvl,
    newlyClaimedLevels,
  };
}

const LOCKED_XP_ROLES = new Set([
  '1471111216423370792', // Locked XP
  '1474776271883079681', // Cách Ly
]);

// In-memory fallback store used ONLY when Supabase is unavailable
const memoryUsers = new Map();
export const memoryDailyActivityStats = new Map();
// Per-user async queue lock delegated to global userMutex

export function getVnDateKey(date = new Date()) {
  const vn = new Date(date.getTime() + 7 * 3600 * 1000);
  return vn.toISOString().slice(0, 10);
}

export function resetMemoryDailyActivityStats() {
  memoryDailyActivityStats.clear();
}

export async function recordDailyActivityStat(userId, {
  username = '',
  chatExp = 0,
  chatCount = 0,
  voiceExp = 0,
  voiceMinutes = 0,
  now = new Date(),
} = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return null;
  const cExp = Math.max(0, Math.floor(Number(chatExp) || 0));
  const cCnt = Math.max(0, Math.floor(Number(chatCount) || 0));
  const vExp = Math.max(0, Math.floor(Number(voiceExp) || 0));
  const vMin = Math.max(0, Math.floor(Number(voiceMinutes) || 0));
  if (cExp === 0 && cCnt === 0 && vExp === 0 && vMin === 0) return null;

  const dateKey = getVnDateKey(now instanceof Date ? now : new Date(now));
  const nowIso = (now instanceof Date ? now : new Date(now)).toISOString();

  // Always maintain in-memory fallback (for offline tests or fallback reads)
  let dayMap = memoryDailyActivityStats.get(dateKey);
  if (!dayMap) {
    dayMap = new Map();
    memoryDailyActivityStats.set(dateKey, dayMap);
  }
  const prevMem = dayMap.get(cleanId) || {
    date_key: dateKey,
    user_id: cleanId,
    username: username || cleanId,
    chat_exp: 0,
    chat_count: 0,
    voice_exp: 0,
    voice_minutes: 0,
  };
  const nextMem = {
    date_key: dateKey,
    user_id: cleanId,
    username: username || prevMem.username || cleanId,
    chat_exp: prevMem.chat_exp + cExp,
    chat_count: prevMem.chat_count + cCnt,
    voice_exp: prevMem.voice_exp + vExp,
    voice_minutes: prevMem.voice_minutes + vMin,
    updated_at: nowIso,
  };
  dayMap.set(cleanId, nextMem);

  if (!supabase) return nextMem;

  try {
    const { data: ex } = await supabase
      .from('daily_activity_stats')
      .select('chat_exp, chat_count, voice_exp, voice_minutes')
      .eq('date_key', dateKey)
      .eq('user_id', cleanId)
      .maybeSingle();

    const merged = {
      date_key: dateKey,
      user_id: cleanId,
      chat_exp: Number(ex?.chat_exp || 0) + cExp,
      chat_count: Number(ex?.chat_count || 0) + cCnt,
      voice_exp: Number(ex?.voice_exp || 0) + vExp,
      voice_minutes: Number(ex?.voice_minutes || 0) + vMin,
      updated_at: nowIso,
    };

    await supabase
      .from('daily_activity_stats')
      .upsert(merged, { onConflict: 'date_key,user_id' });

    return { ...merged, username: username || cleanId };
  } catch (err) {
    console.warn('[ExpService] recordDailyActivityStat failed:', err.message);
    return nextMem;
  }
}

async function withUserLock(userId, fn) {
  return withGlobalUserLock(userId || 'global', fn);
}

export function resetMemoryExpStore() {
  memoryUsers.clear();
}

function randomInt(min, max, rng = Math.random) {
  return Math.floor(rng() * (max - min + 1)) + min;
}

function parseRoleIdSet(roleIds) {
  const set = new Set();
  if (!roleIds) return set;
  if (Array.isArray(roleIds)) {
    for (const r of roleIds) {
      const m = String(r).match(/[0-9]{17,20}/);
      if (m) set.add(m[0]);
    }
  } else if (typeof roleIds === 'string') {
    const matches = roleIds.match(/[0-9]{17,20}/g) || [];
    for (const m of matches) set.add(m);
  }
  return set;
}

/**
 * Tìm toàn bộ Level Role mà thành viên đã đủ cấp nhưng chưa có trên Discord (phục vụ tự động cấp bù).
 * Chỉ trả về khi `roleIdSet` có dữ liệu role thực tế từ BotGhost.
 */
export function computeMissingLevelRoleIds(level, roleIdSet) {
  if (!(roleIdSet instanceof Set) || roleIdSet.size === 0) return [];
  const lvl = Number(level) || 1;
  const missing = [];
  for (const m of LEVEL_ROLE_MILESTONES) {
    if (lvl >= m.level && !roleIdSet.has(m.roleId)) {
      missing.push(m.roleId);
    }
  }
  return missing;
}

function computeLevelProgression(startLevel, startExp, gainedExp) {
  let level = Math.max(1, Number(startLevel) || 1);
  let exp = Math.max(0, Number(startExp) || 0) + Math.max(0, Number(gainedExp) || 0);
  const previousLevel = level;

  while (level < 100) {
    const needed = getExpForNextLevel(level);
    if (exp >= needed) {
      exp -= needed;
      level += 1;
    } else {
      break;
    }
  }

  if (level >= 100) {
    level = 100;
    exp = Math.min(500000, exp);
  }

  const leveledUp = level > previousLevel;
  let unlockedRole = null;
  if (leveledUp) {
    for (const m of LEVEL_ROLE_MILESTONES) {
      if (m.level > previousLevel && m.level <= level) {
        unlockedRole = m;
      }
    }
  }

  return {
    previousLevel,
    level,
    exp,
    nextLevelExp: getExpForNextLevel(level),
    realm: getRealmByLevel(level),
    leveledUp,
    unlockedRole,
  };
}

async function resolveUserAquariumBuffs(userId, fortuneInfo = null) {
  if (fortuneInfo && typeof fortuneInfo.aquariumExpPct === 'number') {
    return {
      activeSlots: Number(fortuneInfo.aquariumActiveSlots || 0),
      expPct: Math.min(6, Math.max(0, Number(fortuneInfo.aquariumExpPct || 0))),
      luckPct: Math.min(6, Math.max(0, Number(fortuneInfo.aquariumLuckPct || 0))),
    };
  }
  if (supabase && userId) {
    try {
      const { data } = await supabase
        .from('user_fishing_profiles')
        .select('aquarium_slots_json')
        .eq('user_id', userId)
        .maybeSingle();
      return computeAquariumBuffs(data?.aquarium_slots_json || []);
    } catch {
      return computeAquariumBuffs([]);
    }
  }
  return computeAquariumBuffs([]);
}

export async function computeExpMultiplier(userId, roleIdSet, userRow = null, now = new Date()) {
  // Chống bypass: Khi có Supabase, chỉ tính Buff từ Role do Bot cấp trong bảng user_roles (không đọc roleIdSet tự gắn ngoài Discord)
  const fallbackRoles = supabase ? [] : [...roleIdSet];
  const roleBuffs = await computeRoleBuffTotals(userId, Number(userRow?.level || 1), fallbackRoles, now);
  let bonus = (roleBuffs.expBonusPct || 0) / 100;

  // Buff Tiên Lữ (/marry): Nhẫn Cưới + Streak + Ngày Kỷ Niệm
  if (userRow?.marry_user_id) {
    const mBuffs = computeMarriageBuffs(userRow.marry_ring_id || 'ring_common', userRow.marry_date, now);
    bonus += (mBuffs.total_exp_bonus_pct || 0) / 100;
  }

  // Buff Gia Tộc (/giatoc) theo Clan Level 1..10
  if (userRow?.clan_id && supabase) {
    try {
      const { data: clan } = await supabase
        .from('clans')
        .select('clan_level')
        .eq('clan_id', userRow.clan_id)
        .maybeSingle();
      if (clan) {
        bonus += getClanLevelConfig(clan.clan_level).expBonusPct / 100;
      }
    } catch {
      // ignore clan buff lookup error
    }
  }

  // Buff Viền Avatar & Ảnh Nền đang trang bị (Phàm +2% • Linh +4% • Tiên +7% • Thần Thoại +10% mỗi món)
  const cosmeticBuffs = computeCosmeticBuffTotals(userRow?.avatar_frame, userRow?.background_url);
  bonus += (cosmeticBuffs.expPct || 0) / 100;

  // Khí Vận /gieoque đầu ngày (-5%..+15%) & Bể Thủy Cung /cauca (+1..6% EXP, 0% PvP)
  const fortuneInfo = await getEffectiveLuckAndFortune(userId, now);
  bonus += Number(fortuneInfo?.fortuneExpPct || 0) / 100;
  const aquariumInfo = await resolveUserAquariumBuffs(userId, fortuneInfo);
  bonus += Number(aquariumInfo?.expPct || 0) / 100;

  // Thiện Cảm Linh Thú Chính (+5%/Bậc, tối đa +50% EXP Tu Sĩ Chat/Voice/Nghề)
  const bondInfo = await getActivePetBondBuffs(userId).catch(() => null);
  bonus += Number(bondInfo?.buffs?.userExpPct || 0) / 100;

  // Quà Mang Về Phố Thương Mại (/quanli): Trà Sữa Full Topping (+8% EXP Chat/Voice trong 2h)
  const souvenirBuffs = await getActiveSouvenirBuffsForUser(userId, now).catch(() => null);
  bonus += Number(souvenirBuffs?.expPct || 0) / 100;

  // Phúc Lợi /uocnguyen (+10% EXP) & Mưa Hoa Tiên Giới toàn server (+12% EXP)
  const wishMultipliers = await getActiveWishMultipliers(userId, { now, supabase }).catch(() => null);
  bonus += Number(wishMultipliers?.totalExpPct || 0) / 100;

  return Number(Math.max(0.5, 1 + bonus).toFixed(2));
}

async function loadOrInitUser(userId, { username, fallbackUsername, avatarUrl }) {
  if (supabase) {
    const { user, initializedNewUser, error: initErr } = await ensureUserInitialized(userId, { username, fallbackUsername, avatarUrl });
    if (user) {
      return { user, initializedNewUser, persisted: true, dbUnavailable: false };
    }
    if (initErr) {
      return { user: null, initializedNewUser: false, persisted: false, dbUnavailable: true, error: initErr };
    }
  }

  let mem = memoryUsers.get(userId);
  let initializedNewUser = false;
  const resolvedName = pickCleanDisplayValue(username, fallbackUsername);
  const resolvedAvatar = pickCleanDisplayValue(avatarUrl);
  if (!mem) {
    mem = {
      user_id: userId,
      username: resolvedName || `Tu Sĩ #${userId.slice(-4)}`,
      avatar_url: resolvedAvatar || 'assets/default_avatar.png',
      level: userId === FUYUMI_USER_ID ? 100 : 1,
      exp: userId === FUYUMI_USER_ID ? 450000 : 0,
      linh_thach: userId === FUYUMI_USER_ID ? 999999 : 0,
      max_role_slots: userId === FUYUMI_USER_ID ? 5 : 1,
      last_chat_exp_at: null,
      voice_joined_at: null,
      total_voice_minutes: 0,
      starter_pet: STARTER_PET.pet_type,
    };
    memoryUsers.set(userId, mem);
    initializedNewUser = userId !== FUYUMI_USER_ID;
  } else if (userId !== FUYUMI_USER_ID) {
    if (resolvedName && (!mem.username || mem.username.startsWith('Tu Sĩ '))) {
      mem.username = resolvedName;
    }
    if (resolvedAvatar && (!mem.avatar_url || mem.avatar_url === 'assets/default_avatar.png')) {
      mem.avatar_url = resolvedAvatar;
    }
  }
  return { user: mem, initializedNewUser, persisted: false };
}

async function persistUserExpUpdate(userId, patch, persisted) {
  if (persisted && supabase) {
    const { error } = await supabase
      .from('users')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('user_id', userId);
    if (error) {
      throw new Error(`Supabase update failed: ${error.message}`);
    }
  } else {
    const mem = memoryUsers.get(userId);
    if (mem) Object.assign(mem, patch);
  }
}

/**
 * Cộng EXP khi thành viên chat (15–25 EXP, cooldown 45s)
 */
export async function grantChatExp(params = {}, opts = {}) {
  const cleanId = sanitizeUserId(params.userId || params.user_id || '');
  if (!cleanId || !/^[0-9]{17,20}$/.test(cleanId)) {
    return {
      success: false,
      status: 400,
      error: 'Invalid userId',
      message: 'Thiếu hoặc sai định dạng Discord userId (17-20 chữ số).',
    };
  }

  if (params.isBot === true || String(params.isBot).toLowerCase() === 'true') {
    return {
      success: true,
      awarded: false,
      reason: 'bot_ignored',
      leveled_up: false,
      user_id: cleanId,
    };
  }

  const roleIdSet = parseRoleIdSet(params.roleIds || params.role_ids);
  for (const locked of LOCKED_XP_ROLES) {
    if (roleIdSet.has(locked)) {
      return {
        success: true,
        awarded: false,
        reason: 'locked_xp',
        leveled_up: false,
        user_id: cleanId,
      };
    }
  }

  const nowMs = opts.now instanceof Date ? opts.now.getTime() : (typeof opts.now === 'number' ? opts.now : Date.now());
  const nowIso = new Date(nowMs).toISOString();
  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;

  return withUserLock(cleanId, async () => {
    const initResult = await loadOrInitUser(cleanId, {
      username: params.username || params.displayName || null,
      fallbackUsername: params.fallbackUsername || params.fallback_username || null,
      avatarUrl: params.avatarUrl || params.avatar_url || null,
    });
    if (initResult.dbUnavailable || !initResult.user) {
      return {
        success: false,
        status: 503,
        awarded: false,
        reason: 'db_unavailable',
        error: 'DATABASE_UNAVAILABLE',
        message: 'Cơ sở dữ liệu tạm thời gián đoạn, vui lòng thử lại sau.',
      };
    }
    const { user, initializedNewUser, persisted } = initResult;

    const currentLevel = Number(user.level) || 1;
    const currentExp = Number(user.exp) || 0;

    if (user.last_chat_exp_at) {
      const lastMs = Date.parse(user.last_chat_exp_at);
      if (!Number.isNaN(lastMs)) {
        const elapsed = nowMs - lastMs;
        if (elapsed >= 0 && elapsed < CHAT_COOLDOWN_MS) {
          const missingIds = computeMissingLevelRoleIds(currentLevel, roleIdSet);
          return {
            success: true,
            awarded: false,
            reason: 'cooldown',
            cooldown_remaining_sec: Math.ceil((CHAT_COOLDOWN_MS - elapsed) / 1000),
            user_id: cleanId,
            username: user.username,
            level: currentLevel,
            exp: currentExp,
            next_level_exp: getExpForNextLevel(currentLevel),
            realm: getRealmByLevel(currentLevel),
            leveled_up: false,
            unlocked_level_role_id: missingIds[missingIds.length - 1] || '',
            sync_level_role_ids: missingIds.join(','),
            initialized_new_user: initializedNewUser,
          };
        }
      }
    }

    const econCfg = getRuntimeConfig('economy_misc');
    const chatMin = Number(econCfg.chatExpMin ?? CHAT_EXP_MIN);
    const chatMax = Math.max(chatMin, Number(econCfg.chatExpMax ?? CHAT_EXP_MAX));
    const multiplier = await computeExpMultiplier(cleanId, roleIdSet, user, new Date(nowMs));
    const rawGain = randomInt(chatMin, chatMax, rng);
    const expGained = Math.max(1, Math.round(rawGain * multiplier));

    const prog = computeLevelProgression(currentLevel, currentExp, expGained);
    const newMaxSlots = Math.max(Number(user.max_role_slots) || 1, getMaxRoleSlotsByLevel(prog.level));
    const currentHighestClaimed = Math.max(currentLevel, Number(user.highest_level_claimed) || 1);
    const ltReward = computeLevelUpLinhThachReward(currentHighestClaimed, prog.level);
    let newBalance = Number(user.linh_thach || 0) + ltReward.totalReward;

    const patch = {
      level: prog.level,
      exp: prog.exp,
      max_role_slots: newMaxSlots,
      last_chat_exp_at: nowIso,
    };
    if (ltReward.totalReward > 0 && !persisted) {
      patch.linh_thach = newBalance;
    }
    if (ltReward.newHighestClaimed > (Number(user.highest_level_claimed) || 1) && persisted) {
      patch.highest_level_claimed = ltReward.newHighestClaimed;
    }

    await persistUserExpUpdate(cleanId, patch, persisted);
    if (persisted && supabase && ltReward.totalReward > 0) {
      const ltRes = await adjustUserLinhThachAtomic(cleanId, ltReward.totalReward, { client: supabase });
      if (ltRes.ok && ltRes.newBalance !== null) {
        newBalance = ltRes.newBalance;
      }
    }

    if (expGained > 0) {
      await recordDailyActivityStat(cleanId, {
        username: user.username,
        chatExp: expGained,
        chatCount: 1,
        now: new Date(nowMs),
      });
    }

    if (user.clan_id && expGained > 0) {
      await recordClanWarScore(user.clan_id, expGained);
    }
    if (persisted && expGained > 0) {
      await trackQuestActivity(cleanId, { expDelta: expGained, now: new Date(nowMs) });
    }

    const missingIds = computeMissingLevelRoleIds(prog.level, roleIdSet);
    const syncSet = new Set(missingIds);
    if (prog.unlockedRole?.roleId) syncSet.add(prog.unlockedRole.roleId);
    const syncIds = [...syncSet];

    const ltNote = ltReward.totalReward > 0
      ? ` Nhận **+${ltReward.totalReward.toLocaleString('vi-VN')}** ${em('su_linhthach')} **Linh Thạch** vượt cấp!`
      : '';

    return {
      success: true,
      awarded: true,
      source: 'chat',
      user_id: cleanId,
      username: user.username,
      exp_gained: expGained,
      multiplier,
      previous_level: prog.previousLevel,
      level: prog.level,
      exp: prog.exp,
      next_level_exp: prog.nextLevelExp,
      realm: prog.realm,
      max_role_slots: newMaxSlots,
      leveled_up: prog.leveledUp,
      level_up_linh_thach: ltReward.totalReward,
      highest_level_claimed: ltReward.newHighestClaimed,
      linh_thach: newBalance,
      unlocked_level_role_id: prog.unlockedRole?.roleId || syncIds[syncIds.length - 1] || '',
      unlocked_level_role_name: prog.unlockedRole?.name || '',
      sync_level_role_ids: syncIds.join(','),
      initialized_new_user: initializedNewUser,
      level_up_message: prog.leveledUp
        ? `${em('su_level_up')} <@${cleanId}> đột phá lên **Cấp ${prog.level}** — ${realmEmoji(prog.level)} Cảnh giới **${prog.realm}**!${ltNote}${prog.unlockedRole ? ` Mở khóa danh hiệu **${prog.unlockedRole.name}**.` : ''}`
        : '',
    };
  });
}

/**
 * Ghi nhận & cộng EXP khi thành viên hoạt động trong Voice Channel (50–100 EXP mỗi 5 phút)
 */
export async function handleVoiceExp(params = {}, opts = {}) {
  const cleanId = sanitizeUserId(params.userId || params.user_id || '');
  if (!cleanId || !/^[0-9]{17,20}$/.test(cleanId)) {
    return {
      success: false,
      status: 400,
      error: 'Invalid userId',
      message: 'Thiếu hoặc sai định dạng Discord userId (17-20 chữ số).',
    };
  }

  if (params.isBot === true || String(params.isBot).toLowerCase() === 'true') {
    return {
      success: true,
      awarded: false,
      reason: 'bot_ignored',
      leveled_up: false,
      user_id: cleanId,
    };
  }

  const roleIdSet = parseRoleIdSet(params.roleIds || params.role_ids);
  for (const locked of LOCKED_XP_ROLES) {
    if (roleIdSet.has(locked)) {
      return {
        success: true,
        awarded: false,
        reason: 'locked_xp',
        leveled_up: false,
        user_id: cleanId,
      };
    }
  }

  const action = String(params.action || 'heartbeat').trim().toLowerCase();
  if (!['join', 'leave', 'heartbeat', 'switch'].includes(action)) {
    return {
      success: false,
      status: 400,
      error: 'Invalid action',
      message: 'Hành động voice phải là một trong: join, leave, heartbeat, switch.',
    };
  }

  const nowMs = opts.now instanceof Date ? opts.now.getTime() : (typeof opts.now === 'number' ? opts.now : Date.now());
  const nowIso = new Date(nowMs).toISOString();
  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;

  return withUserLock(cleanId, async () => {
    const initResult = await loadOrInitUser(cleanId, {
      username: params.username || params.displayName || null,
      fallbackUsername: params.fallbackUsername || params.fallback_username || null,
      avatarUrl: params.avatarUrl || params.avatar_url || null,
    });
    if (initResult.dbUnavailable || !initResult.user) {
      return {
        success: false,
        status: 503,
        awarded: false,
        reason: 'db_unavailable',
        error: 'DATABASE_UNAVAILABLE',
        message: 'Cơ sở dữ liệu tạm thời gián đoạn, vui lòng thử lại sau.',
      };
    }
    const { user, initializedNewUser, persisted } = initResult;

    const currentLevel = Number(user.level) || 1;
    const currentExp = Number(user.exp) || 0;

    if (action === 'join') {
      await persistUserExpUpdate(cleanId, { voice_joined_at: nowIso }, persisted);
      const joinMissing = computeMissingLevelRoleIds(currentLevel, roleIdSet);
      return {
        success: true,
        action: 'join',
        awarded: false,
        user_id: cleanId,
        username: user.username,
        level: currentLevel,
        exp: currentExp,
        next_level_exp: getExpForNextLevel(currentLevel),
        realm: getRealmByLevel(currentLevel),
        leveled_up: false,
        unlocked_level_role_id: joinMissing[joinMissing.length - 1] || '',
        sync_level_role_ids: joinMissing.join(','),
        initialized_new_user: initializedNewUser,
        voice_joined_at: nowIso,
      };
    }

    // leave / heartbeat / switch: compute elapsed minutes
    let elapsedMinutes = 0;
    let joinedMs = user.voice_joined_at ? Date.parse(user.voice_joined_at) : NaN;

    if (!Number.isNaN(joinedMs)) {
      elapsedMinutes = Math.max(0, Math.floor((nowMs - joinedMs) / 60000));
    } else if (params.minutes !== undefined && params.minutes !== null && Number.isFinite(Number(params.minutes))) {
      elapsedMinutes = Math.max(0, Math.floor(Number(params.minutes)));
    }

    elapsedMinutes = Math.min(MAX_VOICE_SESSION_MINUTES, elapsedMinutes);
    const blocks = Math.floor(elapsedMinutes / VOICE_BLOCK_MINUTES);

    let expGained = 0;
    const multiplier = blocks > 0 ? await computeExpMultiplier(cleanId, roleIdSet, user, new Date(nowMs)) : 1;
    if (blocks > 0) {
      const econCfg = getRuntimeConfig('economy_misc');
      const vMin = Number(econCfg.voiceExpMin ?? VOICE_EXP_MIN);
      const vMax = Math.max(vMin, Number(econCfg.voiceExpMax ?? VOICE_EXP_MAX));
      let rawTotal = 0;
      for (let i = 0; i < blocks; i++) {
        rawTotal += randomInt(vMin, vMax, rng);
      }
      expGained = Math.max(1, Math.round(rawTotal * multiplier));
    }

    const prog = computeLevelProgression(currentLevel, currentExp, expGained);
    const newMaxSlots = Math.max(Number(user.max_role_slots) || 1, getMaxRoleSlotsByLevel(prog.level));
    const currentHighestClaimed = Math.max(currentLevel, Number(user.highest_level_claimed) || 1);
    const ltReward = computeLevelUpLinhThachReward(currentHighestClaimed, prog.level);
    let newBalance = Number(user.linh_thach || 0) + ltReward.totalReward;

    const rewardedMinutes = blocks * VOICE_BLOCK_MINUTES;
    const creditedVoiceMinutes = action === 'leave' ? elapsedMinutes : rewardedMinutes;
    const newTotalVoiceMinutes = (Number(user.total_voice_minutes) || 0) + creditedVoiceMinutes;

    let nextVoiceJoinedAt = null;
    if (action === 'leave') {
      nextVoiceJoinedAt = null;
    } else if (action === 'switch' || action === 'heartbeat') {
      if (!Number.isNaN(joinedMs) && rewardedMinutes > 0) {
        const advancedMs = joinedMs + rewardedMinutes * 60000;
        nextVoiceJoinedAt = advancedMs < nowMs - MAX_VOICE_SESSION_MINUTES * 60000
          ? nowIso
          : new Date(advancedMs).toISOString();
      } else if (!Number.isNaN(joinedMs)) {
        nextVoiceJoinedAt = user.voice_joined_at;
      } else {
        nextVoiceJoinedAt = nowIso;
      }
    }

    const patch = {
      level: prog.level,
      exp: prog.exp,
      max_role_slots: newMaxSlots,
      voice_joined_at: nextVoiceJoinedAt,
      total_voice_minutes: newTotalVoiceMinutes,
    };
    if (ltReward.totalReward > 0 && !persisted) {
      patch.linh_thach = newBalance;
    }
    if (ltReward.newHighestClaimed > (Number(user.highest_level_claimed) || 1) && persisted) {
      patch.highest_level_claimed = ltReward.newHighestClaimed;
    }

    await persistUserExpUpdate(cleanId, patch, persisted);
    if (persisted && supabase && ltReward.totalReward > 0) {
      const ltRes = await adjustUserLinhThachAtomic(cleanId, ltReward.totalReward, { client: supabase });
      if (ltRes.ok && ltRes.newBalance !== null) {
        newBalance = ltRes.newBalance;
      }
    }

    if (expGained > 0 || creditedVoiceMinutes > 0) {
      await recordDailyActivityStat(cleanId, {
        username: user.username,
        voiceExp: expGained,
        voiceMinutes: creditedVoiceMinutes,
        now: new Date(nowMs),
      });
    }

    if (user.clan_id && expGained > 0) {
      await recordClanWarScore(user.clan_id, expGained);
    }
    if (persisted && expGained > 0) {
      await trackQuestActivity(cleanId, { expDelta: expGained, now: new Date(nowMs) });
    }

    const missingIds = computeMissingLevelRoleIds(prog.level, roleIdSet);
    const syncSet = new Set(missingIds);
    if (prog.unlockedRole?.roleId) syncSet.add(prog.unlockedRole.roleId);
    const syncIds = [...syncSet];

    const ltNote = ltReward.totalReward > 0
      ? ` Nhận **+${ltReward.totalReward.toLocaleString('vi-VN')}** ${em('su_linhthach')} **Linh Thạch** vượt cấp!`
      : '';

    return {
      success: true,
      action,
      source: 'voice',
      awarded: expGained > 0,
      user_id: cleanId,
      username: user.username,
      elapsed_minutes: elapsedMinutes,
      blocks_rewarded: blocks,
      total_voice_minutes: newTotalVoiceMinutes,
      exp_gained: expGained,
      multiplier,
      previous_level: prog.previousLevel,
      level: prog.level,
      exp: prog.exp,
      next_level_exp: prog.nextLevelExp,
      realm: prog.realm,
      max_role_slots: newMaxSlots,
      leveled_up: prog.leveledUp,
      level_up_linh_thach: ltReward.totalReward,
      highest_level_claimed: ltReward.newHighestClaimed,
      linh_thach: newBalance,
      unlocked_level_role_id: prog.unlockedRole?.roleId || syncIds[syncIds.length - 1] || '',
      unlocked_level_role_name: prog.unlockedRole?.name || '',
      sync_level_role_ids: syncIds.join(','),
      initialized_new_user: initializedNewUser,
      level_up_message: prog.leveledUp
        ? `${em('su_level_up')} <@${cleanId}> thiền định Voice đột phá lên **Cấp ${prog.level}** — ${realmEmoji(prog.level)} Cảnh giới **${prog.realm}**!${ltNote}${prog.unlockedRole ? ` Mở khóa danh hiệu **${prog.unlockedRole.name}**.` : ''}`
        : '',
    };
  });
}

/**
 * Quét toàn bộ tu sĩ đang treo trong phòng thoại (voice_joined_at != null) để cộng EXP định kỳ mỗi 12 phút
 */
export async function processVoiceHeartbeat(opts = {}) {
  if (!supabase) {
    return {
      success: true,
      scanned: 0,
      awarded_count: 0,
      total_exp_awarded: 0,
      total_lt_awarded: 0,
      leveled_up_users: [],
      role_grants: [],
      first_role_user_id: '',
      first_role_id: '',
      first_level_up_message: '',
    };
  }

  const { data: rows, error } = await supabase
    .from('users')
    .select('user_id')
    .not('voice_joined_at', 'is', null);

  if (error) {
    throw new Error(`Voice heartbeat scan failed: ${error.message}`);
  }

  let awardedCount = 0;
  let totalExp = 0;
  let totalLt = 0;
  const leveledUpUsers = [];

  for (const row of (rows || [])) {
    try {
      const r = await handleVoiceExp({ userId: row.user_id, action: 'heartbeat' }, opts);
      if (r.awarded) {
        awardedCount += 1;
        totalExp += Number(r.exp_gained || 0);
      }
      if (Number(r.level_up_linh_thach || 0) > 0) {
        totalLt += Number(r.level_up_linh_thach || 0);
      }
      if (r.leveled_up) {
        leveledUpUsers.push({
          user_id: r.user_id,
          level: r.level,
          level_up_message: r.level_up_message,
          unlocked_level_role_id: r.unlocked_level_role_id,
        });
      }
    } catch {
      // keep scanning other voice users
    }
  }

  const roleGrants = leveledUpUsers
    .filter((u) => u.unlocked_level_role_id)
    .map((u) => ({ user_id: u.user_id, role_id: u.unlocked_level_role_id, level: u.level }));

  return {
    success: true,
    scanned: (rows || []).length,
    awarded_count: awardedCount,
    total_exp_awarded: totalExp,
    total_lt_awarded: totalLt,
    leveled_up_users: leveledUpUsers,
    role_grants: roleGrants,
    first_role_user_id: roleGrants[0]?.user_id || '',
    first_role_id: roleGrants[0]?.role_id || '',
    first_level_up_message: leveledUpUsers[0]?.level_up_message || '',
  };
}

function fmtExpNum(v) {
  const n = Number(v || 0);
  if (Number.isInteger(n)) return n.toLocaleString('vi-VN');
  return n.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

/**
 * Thống kê TOÀN BỘ Buff đang hiệu lực của thành viên (/buff, kế thừa /exp):
 * EXP Chat/Voice/Nghề, Luck 5 nguồn, Linh Thạch, Giảm giá Shop/Roll, Lực Pet Chính, EXP /upgrade, Explorer & Farm.
 */
export async function getUserExpBoostSummary(rawUserId, opts = {}) {
  const now = opts.now instanceof Date ? opts.now : new Date();
  let cleanId = sanitizeUserId(rawUserId || '');
  if (!cleanId || !/^[0-9]{17,20}$/.test(cleanId)) {
    cleanId = sanitizeUserId(opts.fallbackUserId || '');
  }
  if (!cleanId || !/^[0-9]{17,20}$/.test(cleanId)) {
    return {
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      title: `${uiEm('ui_warn')} KHÔNG THỂ TRA CỨU BUFF`,
      description: 'ID thành viên không hợp lệ. Vui lòng chọn đúng thành viên hoặc bỏ trống để xem của bản thân.',
      footer: '',
    };
  }

  const fallbackName = pickCleanDisplayValue(opts.username, opts.fallbackName);
  const loaded = opts.user ? { user: opts.user } : await loadOrInitUser(cleanId, { username: fallbackName });
  const user = loaded.user || { user_id: cleanId, level: 1, exp: 0 };
  const level = Math.max(1, Number(user.level || 1));
  const currentExp = Math.max(0, Number(user.exp || 0));
  const displayName = pickCleanDisplayValue(user.username, fallbackName) || `Tu Sĩ #${cleanId.slice(-4)}`;

  const skipExt = Boolean(opts.skipExternalDb);
  const [rolesRes, clanRes, bondInfo, fortuneInfo, absCharmRuns] = await Promise.all([
    Array.isArray(opts.equippedRoles)
      ? Promise.resolve({ data: opts.equippedRoles })
      : (supabase && !skipExt
          ? supabase.from('user_roles').select('role_id, role_name, is_permanent, expires_at, equipped_slot').eq('user_id', cleanId).eq('is_equipped', true)
          : Promise.resolve({ data: [] })),
    supabase && !skipExt && user.clan_id
      ? supabase.from('clans').select('clan_id, clan_name, clan_tag, clan_level').eq('clan_id', user.clan_id).maybeSingle()
      : Promise.resolve({ data: null }),
    skipExt ? Promise.resolve(null) : getActivePetBondBuffs(cleanId).catch(() => null),
    skipExt ? Promise.resolve(null) : getEffectiveLuckAndFortune(cleanId, now),
    skipExt ? Promise.resolve(0) : getAbsEnchantCharmRuns(cleanId).catch(() => 0),
  ]);
  const bondBuffs = bondInfo?.buffs || {};
  const bondExpPct = Number(bondBuffs.userExpPct || 0);
  const bondPetPowerPct = Number(bondBuffs.petPowerPct || 0);
  const bondPetUpgradeExpPct = Number(bondBuffs.petExpPct ?? bondBuffs.petUpgradeExpPct ?? 0);
  const bondExplorerSurvivePct = Number(bondBuffs.explorerSurvivePct || 0);
  const bondAllSourceLtPct = Number(bondBuffs.allSourceLtPct || 0);
  const bondFarmAutoChancePct = Number(bondBuffs.autoFarmChancePct ?? bondBuffs.farmAutoChancePct ?? 0);

  const levelBuff = LEVEL_ROLE_BUFF_CONFIG.find((c) => level >= c.level) || null;
  const nextLevelBuff = [...LEVEL_ROLE_BUFF_CONFIG].reverse().find((c) => c.level > level) || null;
  const roleTotals = computeActiveRoleBuffTotals(rolesRes?.data || [], level, now);
  const levelExpPct = roleTotals.levelExpPct;
  const levelDailyLtPct = roleTotals.levelDailyLtPct;
  const levelPetPowerPct = roleTotals.levelPetPowerPct;
  const equippedRoleItems = roleTotals.activeRoles;
  const equippedRolesExpPct = roleTotals.equippedRolesExpPct;
  const equippedRolesDailyLtPct = roleTotals.equippedRolesDailyLtPct;
  const equippedRolesFarmLtPct = roleTotals.farmLtBonusPct;
  const equippedRolesQuanliLtPct = roleTotals.quanliLtBonusPct;
  const equippedRolesExplorerLtPct = roleTotals.explorerLtBonusPct;
  const equippedRolesPetPowerPct = roleTotals.equippedRolesPetPowerPct;
  const shopDiscountPct = roleTotals.shopDiscountPct;
  const gachaDiscountPct = roleTotals.gachaDiscountPct;

  let marriageExpPct = 0;
  let marriagePetPowerPct = 0;
  let marriageDetail = 'Chưa kết hôn (`/marry`)';
  if (user.marry_user_id) {
    const mBuffs = computeMarriageBuffs(user.marry_ring_id || 'ring_common', user.marry_date, now);
    marriageExpPct = Number(mBuffs?.total_exp_bonus_pct || 0);
    marriagePetPowerPct = Number(mBuffs?.total_power_bonus_pct || 0);
    marriageDetail = `${mBuffs?.ring_name || 'Nhẫn Cưới'} • ${mBuffs?.married_days || 0} ngày${mBuffs?.is_anniversary_day ? ` • ${uiEm('ui_party_celebrate')} Kỷ Niệm` : ''}`;
  }

  let clanExpPct = 0;
  let clanLtPct = 0;
  let clanDetail = 'Chưa vào Gia Tộc (`/giatoc`)';
  const clanRow = clanRes?.data || null;
  if (clanRow) {
    const cfg = getClanLevelConfig(clanRow.clan_level);
    clanExpPct = Number(cfg.expBonusPct || 0);
    clanLtPct = Number(cfg.ltBonusPct || 0);
    clanDetail = `[${clanRow.clan_tag}] ${clanRow.clan_name} *(Lv.${clanRow.clan_level})*`;
  }

  const cosmeticBuffs = computeCosmeticBuffTotals(user.avatar_frame, user.background_url);
  const cosmeticExpPct = Number(cosmeticBuffs.expPct || 0);
  const cosmeticLtPct = Number(cosmeticBuffs.ltPct || 0);
  const cosmeticDailyJobLtPct = Number(cosmeticBuffs.dailyJobLtPct ?? cosmeticLtPct);

  const fortuneExpPct = Number(fortuneInfo?.fortuneExpPct || 0);
  const fortuneLtPct = Number(fortuneInfo?.fortuneLtPct || 0);
  const fortuneLuckPct = Number(fortuneInfo?.fortuneLuckPct || 0);
  const totalLuckPct = Number(fortuneInfo?.totalLuckPct || 0);
  const luckMultiplier = Number(fortuneInfo?.luckMultiplier || 1);

  const [souvenirBuffs, aquariumInfo, wishMultipliers] = skipExt
    ? [null, { activeSlots: 0, expPct: 0, luckPct: 0 }, null]
    : await Promise.all([
        getActiveSouvenirBuffsForUser(cleanId, now).catch(() => null),
        resolveUserAquariumBuffs(cleanId, fortuneInfo),
        getActiveWishMultipliers(cleanId, { now, supabase }).catch(() => null),
      ]);
  const souvenirExpPct = Number(souvenirBuffs?.expPct || 0);
  const aquariumSlots = Number(aquariumInfo?.activeSlots || 0);
  const aquariumExpPct = Number(aquariumInfo?.expPct || 0);
  const aquariumLuckPct = Number(aquariumInfo?.luckPct || 0);
  const wishPersonalExpPct = Number(wishMultipliers?.expPct || 0);
  const wishServerRainExpPct = Number(wishMultipliers?.serverRainExpPct || 0);
  const wishExpPct = wishPersonalExpPct + wishServerRainExpPct;
  const totalChatBoostPct = levelExpPct + equippedRolesExpPct + marriageExpPct + clanExpPct + cosmeticExpPct + fortuneExpPct + bondExpPct + souvenirExpPct + aquariumExpPct + wishExpPct;
  const totalVoiceBoostPct = totalChatBoostPct;
  const chatMultiplier = Number((1 + totalChatBoostPct / 100).toFixed(2));
  const voiceMultiplier = Number((1 + totalVoiceBoostPct / 100).toFixed(2));

  const econCfg = getRuntimeConfig('economy_misc');
  const rawChatMin = Number(econCfg.chatExpMin ?? CHAT_EXP_MIN);
  const rawChatMax = Math.max(rawChatMin, Number(econCfg.chatExpMax ?? CHAT_EXP_MAX));
  const rawVoiceMin = Number(econCfg.voiceExpMin ?? VOICE_EXP_MIN);
  const rawVoiceMax = Math.max(rawVoiceMin, Number(econCfg.voiceExpMax ?? VOICE_EXP_MAX));
  const baseChatAvg = (rawChatMin + rawChatMax) / 2;
  const baseVoiceAvg = (rawVoiceMin + rawVoiceMax) / 2;
  const chatMin = Math.round(rawChatMin * chatMultiplier);
  const chatMax = Math.round(rawChatMax * chatMultiplier);
  const chatAvg = Number((baseChatAvg * chatMultiplier).toFixed(1));
  const voiceMin = Math.round(rawVoiceMin * voiceMultiplier);
  const voiceMax = Math.round(rawVoiceMax * voiceMultiplier);
  const voiceAvg = Number((baseVoiceAvg * voiceMultiplier).toFixed(1));
  const voiceHourAvg = Math.round(voiceAvg * (60 / VOICE_BLOCK_MINUTES));

  const nextLevelExp = getExpForNextLevel(level);
  const remainingExp = level >= 100 ? 0 : Math.max(0, nextLevelExp - currentExp);
  const estMessages = remainingExp > 0 ? Math.ceil(remainingExp / Math.max(1, chatAvg)) : 0;
  const estVoiceMinutes = remainingExp > 0 ? Math.ceil(remainingExp / Math.max(1, voiceAvg)) * VOICE_BLOCK_MINUTES : 0;

  const totalPetPowerPct = levelPetPowerPct + equippedRolesPetPowerPct + marriagePetPowerPct + bondPetPowerPct;
  const dailyStreak = Math.max(0, Number(fortuneInfo?.dailyStreak ?? user.streak ?? 0));
  const longStreakCapPct = Number(econCfg.dailyLongStreakCapPct ?? 200);
  const longStreakDailyLtPct = Math.min(longStreakCapPct, Math.floor(dailyStreak / 10) * 5);
  const totalDailyLtPct = longStreakDailyLtPct + levelDailyLtPct + equippedRolesDailyLtPct + clanLtPct + cosmeticDailyJobLtPct + fortuneLtPct + bondAllSourceLtPct;

  const autoFarmUntilMs = user.farm_auto_until ? new Date(user.farm_auto_until).getTime() : 0;
  const autoFarmRemMs = autoFarmUntilMs > now.getTime() ? autoFarmUntilMs - now.getTime() : 0;
  const autoFarmText = autoFarmRemMs > 0
    ? `Thẻ Auto 24h **BẬT** *(còn ${Math.floor(autoFarmRemMs / 3600000)}h ${Math.floor((autoFarmRemMs % 3600000) / 60000)}p)*`
    : bondFarmAutoChancePct > 0
      ? `Thiện Cảm Pet **${bondFarmAutoChancePct}%** tự chăm & thu hoạch`
      : 'Chưa kích hoạt';

  const indent1 = '\u00A0\u00A0↳';
  const auspiciousText = fortuneInfo?.auspiciousHourActive
    ? `**+${fortuneInfo.auspiciousHourLuckPct}%** *(${fortuneInfo.auspiciousHourRemainingMinutes}p)*`
    : '**+0%**';
  const potionText = fortuneInfo?.potionCharges > 0
    ? `**+${fortuneInfo.potionLuckPct}%** *(còn ${fortuneInfo.potionCharges} lượt)*`
    : '**+0%**';

  const realm = getRealmByLevel(level);
  const realmName = typeof realm === 'string' ? realm : (realm?.name || 'I. Luyện Khí Sơ Kỳ');
  const expRoleNames = equippedRoleItems.filter((x) => x.expPct > 0);
  const expRoleLines = expRoleNames.length > 0
    ? expRoleNames.map((x) => `${indent1} ${x.name}: **+${x.expPct}%**`)
    : [`${indent1} *Chưa đeo Role cộng EXP*`];

  const cleanClanDetail = clanRow
    ? `[${clanRow.clan_tag}] ${clanRow.clan_name} • Lv.${clanRow.clan_level}`
    : 'Chưa vào Gia Tộc (`/giatoc`)';

  const farmExtras = [
    user.farm_growth_med_active ? 'Thuốc `-25% giờ` **Bật**' : null,
    user.farm_yield_starch_active ? 'Bột `+30% SL` **Bật**' : null,
  ].filter(Boolean);

  const desc = [
    `• **Tu Sĩ:** **${displayName}** — ${realmEmoji(level)} **Lv.${level}** *(${realmName})*`,
    `• **Thiện Cảm Pet Chính (\`/pet\`):** ${bondInfo?.hasPet ? `**Bậc ${bondInfo.tier}/${bondInfo.maxTier}** — ${bondInfo.tierLabel}` : 'Chưa có Linh Thú'}`,
    '',
    `**${em('su_sparkle')} 1. BUFF LUCK (/roll & /quaytran)**`,
    `• **Tổng Luck:** **${totalLuckPct >= 0 ? '+' : ''}${totalLuckPct}%** *(×${luckMultiplier} Thần Thoại thường)*`,
    `${indent1} Bùa Linh Lộ: ${potionText}`,
    `${indent1} Gieo Quẻ (\`/gieoque\`): **${fortuneLuckPct >= 0 ? '+' : ''}${fortuneLuckPct}%** • Thắp Hương: **+${fortuneInfo?.incenseLuckPct || 0}%**`,
    `${indent1} Chuỗi \`/daily\`: **+${fortuneInfo?.dailyStreakLuckPct || 0}%** • Giờ Hoàng Đạo: ${auspiciousText}${aquariumLuckPct > 0 ? ` • Thủy Cung: **+${aquariumLuckPct}%** *(${aquariumSlots}/6 ô)*` : ''}`,
    '',
    `**${em('su_level_up')} 2. BUFF EXP TU SĨ (Chat • Voice • /job)**`,
    `• **Tổng Buff EXP:** **+${totalChatBoostPct}%** *(×${chatMultiplier})*`,
    `${indent1} Chat (45s): **${chatMin}–${chatMax} EXP** *(TB ${fmtExpNum(chatAvg)})*`,
    `${indent1} Voice (5p): **${voiceMin}–${voiceMax} EXP** *(≈ ${voiceHourAvg.toLocaleString('vi-VN')} EXP/giờ)*`,
    `• **Mốc Level:** **+${levelExpPct}%** • **Viền/Nền:** **+${cosmeticExpPct}%** • **Thiện Cảm:** **+${bondExpPct}%** • **Quẻ:** **${fortuneExpPct >= 0 ? '+' : ''}${fortuneExpPct}%**`,
    `• **Roles Quyền Năng:** **+${equippedRolesExpPct}%**`,
    ...expRoleLines,
    `• **Tiên Lữ Song Tu:** **+${marriageExpPct}%** *(${marriageDetail})*`,
    `• **Gia Tộc:** **+${clanExpPct}%** *(${cleanClanDetail})*`,
    aquariumExpPct > 0
      ? `• **Bể Thủy Cung (\`/cauca\`):** **+${aquariumExpPct}% EXP** *(${aquariumSlots}/6 ô • 0% PvP)*`
      : null,
    souvenirExpPct > 0
      ? `• **Quà Mang Về (\`/quanli\`):** **+${souvenirExpPct}% EXP** *(${souvenirBuffs?.teaBuff?.name || 'Trà Sữa Full Topping'})*`
      : null,
    wishExpPct > 0
      ? `• **Linh Thụ Ước Nguyện (\`/uocnguyen\`):** **+${wishExpPct}% EXP**`
      : null,
    wishPersonalExpPct > 0
      ? `${indent1} ${em('wish_buff_exp')} Hương Hoa Tĩnh Tâm: **+${wishPersonalExpPct}% EXP**`
      : null,
    wishServerRainExpPct > 0
      ? `${indent1} ${em('wish_tree_bloom')} Mưa Hoa Tiên Giới: **+${wishServerRainExpPct}% EXP**`
      : null,
    '',
    `**${em('su_linhthach')} 3. LINH THẠCH, CHIẾN LỰC & GIẢM GIÁ**`,
    `• **LT Toàn Nguồn (\`/pet\`):** **+${bondAllSourceLtPct}%**`,
    `• **Thưởng \`/daily\`:** **${totalDailyLtPct >= 0 ? '+' : ''}${totalDailyLtPct}%**`,
    `${indent1} Mốc Lv: **+${levelDailyLtPct}%** • Role: **+${equippedRolesDailyLtPct}%** • Viền/Nền: **+${cosmeticDailyJobLtPct}%** • Thiện Cảm: **+${bondAllSourceLtPct}%** • Gia Tộc: **+${clanLtPct}%** • Chuỗi: **+${longStreakDailyLtPct}%**${fortuneLtPct !== 0 ? ` • Quẻ: **${fortuneLtPct >= 0 ? '+' : ''}${fortuneLtPct}%**` : ''}`,
    `• **LT Nghề Nghiệp Từ Roles:**`,
    `${indent1} LT Nông Trại (\`/farm\`): **+${equippedRolesFarmLtPct}%** *(trần +${ROLE_FARM_LT_CAP_PCT}%)*`,
    `${indent1} LT Phố (\`/quanli\`): **+${equippedRolesQuanliLtPct}%** *(trần +${ROLE_QUANLI_LT_CAP_PCT}%)* • LT Viễn Chinh (\`/explorer\`): **+${equippedRolesExplorerLtPct}%** *(trần +${ROLE_EXPLORER_LT_CAP_PCT}%)*`,
    `• **Lực Chiến Pet Chính:** **+${totalPetPowerPct}%**`,
    `${indent1} Thiện Cảm (\`/pet\`): **+${bondPetPowerPct}%** • Role: **+${levelPetPowerPct + equippedRolesPetPowerPct}%** • Phu Thê: **+${marriagePetPowerPct}%**`,
    `• **EXP \`/upgrade\` Pet:** **+${bondPetUpgradeExpPct}%** • **Giảm Giá:** Shop **-${shopDiscountPct}%** • \`/roll\` **-${gachaDiscountPct}%**`,
    '',
    `**${em('explorer_world_map_v14', em('su_compass'))} 4. KHÁM PHÁ (/explorer) & NÔNG TRẠI (/farm)**`,
    `• **Sống Sót \`/explorer\`:** **+${bondExplorerSurvivePct}%** • **Bùa Tuyệt Ấn:** **${absCharmRuns} chuyến** *(5% → 25%)*`,
    `• **Nông Trại (\`/farm\`):** ${autoFarmText}${farmExtras.length ? ` • ${farmExtras.join(' • ')}` : ''}`,
    '',
    level >= 100
      ? `${em('su_sparkle')} **Đã đạt Cảnh Giới tối cao Lv.100!**`
      : `${uiEm('ui_clock_timer')} **Lên Lv.${level + 1}:** Còn **${remainingExp.toLocaleString('vi-VN')} EXP** *(≈ **${estMessages.toLocaleString('vi-VN')} tin** hoặc **${estVoiceMinutes.toLocaleString('vi-VN')}p Voice**)*`,
  ].filter((x, idx, arr) => x !== null && !(x === '' && arr[idx - 1] === '')).join('\n').slice(0, 3950);

  return {
    success: true,
    user_id: cleanId,
    username: displayName,
    level,
    exp: currentExp,
    next_level_exp: nextLevelExp,
    remaining_exp: remainingExp,
    chat_boost_pct: totalChatBoostPct,
    voice_boost_pct: totalVoiceBoostPct,
    chat_multiplier: chatMultiplier,
    voice_multiplier: voiceMultiplier,
    chat_exp_min: chatMin,
    chat_exp_max: chatMax,
    chat_exp_avg: chatAvg,
    voice_exp_min: voiceMin,
    voice_exp_max: voiceMax,
    voice_exp_avg: voiceAvg,
    voice_exp_hour_avg: voiceHourAvg,
    est_messages_to_next: estMessages,
    est_voice_minutes_to_next: estVoiceMinutes,
    buff_summary: {
      total_luck_pct: totalLuckPct,
      luck_multiplier: luckMultiplier,
      total_exp_pct: totalChatBoostPct,
      souvenir_exp_pct: souvenirExpPct,
      aquarium_exp_pct: aquariumExpPct,
      aquarium_luck_pct: aquariumLuckPct,
      aquarium_slots: aquariumSlots,
      all_source_lt_pct: bondAllSourceLtPct,
      daily_lt_pct: totalDailyLtPct,
      role_farm_lt_pct: equippedRolesFarmLtPct,
      role_quanli_lt_pct: equippedRolesQuanliLtPct,
      role_explorer_lt_pct: equippedRolesExplorerLtPct,
      pet_power_pct: totalPetPowerPct,
      pet_upgrade_exp_pct: bondPetUpgradeExpPct,
      explorer_survive_pct: bondExplorerSurvivePct,
      abs_enchant_charm_runs: absCharmRuns,
      farm_auto_chance_pct: bondFarmAutoChancePct,
      farm_auto_card_remaining_ms: autoFarmRemMs,
      shop_discount_pct: shopDiscountPct,
      gacha_discount_pct: gachaDiscountPct,
    },
    breakdown: {
      level_exp_pct: levelExpPct,
      level_role_label: levelBuff?.label || null,
      next_level_milestone: nextLevelBuff ? { level: nextLevelBuff.level, expPct: nextLevelBuff.expPct, label: nextLevelBuff.label } : null,
      equipped_roles_exp_pct: equippedRolesExpPct,
      equipped_roles_farm_lt_pct: equippedRolesFarmLtPct,
      equipped_roles_quanli_lt_pct: equippedRolesQuanliLtPct,
      equipped_roles_explorer_lt_pct: equippedRolesExplorerLtPct,
      equipped_exp_roles: equippedRoleItems,
      marriage_exp_pct: marriageExpPct,
      clan_exp_pct: clanExpPct,
      cosmetic_exp_pct: cosmeticExpPct,
      cosmetic_lt_pct: cosmeticLtPct,
      frame_exp_pct: cosmeticBuffs.frameExpPct,
      bg_exp_pct: cosmeticBuffs.bgExpPct,
      souvenir_exp_pct: souvenirExpPct,
      aquarium_exp_pct: aquariumExpPct,
      aquarium_luck_pct: aquariumLuckPct,
      aquarium_slots: aquariumSlots,
    },
    title: `${em('su_sparkle')} TỔNG BUFF ĐANG KÍCH HOẠT — ${displayName.toUpperCase()}`,
    description: desc,
    footer: '',
  };
}

export const getUserBuffSummary = getUserExpBoostSummary;
