/**
 * src/services/teaHouseService.js
 * Trà Đạo Quán (/thuongtra) — SuMi Family Ver 1.7.1 Mini:
 * - Chủ ấm được pha trà miễn phí 3 ấm/ngày (UTC+7), nhận ngay 200–300 LT.
 * - Tối đa 2 khách khác nhau bấm [Ké Chén] trên tin nhắn trong vòng 2 phút (120s).
 * - Mỗi người tối đa Ké Chén 3 lần/ngày (không tự ké ấm mình, không ké trùng 1 ấm).
 * - Mỗi lượt Ké Chén thành công:
 *     + Khách nhận: (200–300 LT) + (%Luck khách × 5 LT)
 *     + Chủ ấm nhận thêm: (200–300 LT) + (%Luck chủ ấm × 5 LT)
 * Tuyệt đối KHÔNG dùng emoji Unicode Windows.
 */

import crypto from 'node:crypto';
import { supabase as _supabase } from '../config/supabase.js';
import { withGlobalUserLock } from '../utils/userMutex.js';
import { adjustUserLinhThachAtomic } from '../utils/atomicLedger.js';
import { ASSET_CDN_BASE_URL } from '../data/catalog.js';
let supabase = _supabase;
import { em, uiEm } from '../config/emojiHelper.js';
import { sanitizeUserId, ensureUserInitialized, pickCleanDisplayValue } from './profileService.js';
import { getVnDateKey, getEffectiveLuckAndFortune, formatLuckSummaryLines } from './luckAndFortuneService.js';
import { applyAllSourceLtBonus } from './petBondService.js';
import { getRuntimeConfig } from './runtimeConfigService.js';

export const TEA_DAILY_POINTS_MAX = 3;
export const TEA_MAX_BREWS_PER_DAY = TEA_DAILY_POINTS_MAX;
export const TEA_MAX_GUEST_JOINS_PER_DAY = TEA_DAILY_POINTS_MAX;
export const TEA_MAX_GUESTS_PER_POT = 2;

export function getDailyTeaPointsUsed(dailyRow) {
  return Number(dailyRow?.brew_count || 0) + Number(dailyRow?.guest_join_count || 0);
}
export const TEA_BASE_LT_MIN = 100;
export const TEA_BASE_LT_MAX = 160;
export const TEA_LUCK_LT_MULT = 2;
export const TEA_LUCK_BONUS_CAP_LT = 160;
export const TEA_HOST_JOIN_SHARE_RATIO = 0.50;

export function computeTeaLuckBonusLt(totalLuckPct, mult = TEA_LUCK_LT_MULT, cap = TEA_LUCK_BONUS_CAP_LT) {
  return Math.min(cap, Math.max(0, Math.round(Number(totalLuckPct || 0) * mult)));
}

export function computeTeaHostJoinShareLt(guestLt) {
  return Math.round(Math.max(0, Number(guestLt || 0)) * TEA_HOST_JOIN_SHARE_RATIO);
}
export const TEA_SESSION_TTL_MS = 2 * 60 * 1000;
export const TEA_POT_IMAGE_URL = `${ASSET_CDN_BASE_URL}/v1_7_1_mini/tea_ceremony_pot.webp?v=3`;
export const TEA_CHEERS_IMAGE_URL = `${ASSET_CDN_BASE_URL}/v1_7_1_mini/tea_cup_cheers.webp?v=3`;

const memTeaStore = {
  users: new Map(),
  daily: new Map(),
  sessions: new Map(),
};

export function __resetTeaHouseTestStore(seedUsers = null) {
  supabase = seedUsers !== null ? null : _supabase;
  memTeaStore.users.clear();
  memTeaStore.daily.clear();
  memTeaStore.sessions.clear();
  if (seedUsers && typeof seedUsers === 'object') {
    for (const [uid, data] of Object.entries(seedUsers)) {
      memTeaStore.users.set(String(uid), {
        user_id: String(uid),
        username: data.username || `TuSi_${uid}`,
        linh_thach: Number(data.linh_thach ?? data.coins ?? 0),
        streak: Number(data.streak || 0),
        last_daily: data.last_daily || null,
        incense_date: data.incense_date || null,
        incense_luck_pct: Number(data.incense_luck_pct || 0),
      });
    }
  }
}

export function __getTeaHouseTestState(userId) {
  return {
    user: memTeaStore.users.get(String(userId)) || null,
    daily: Array.from(memTeaStore.daily.values()).filter((d) => d.user_id === String(userId)),
    sessions: Array.from(memTeaStore.sessions.values()),
  };
}

async function withTeaLock(key, fn) {
  return withGlobalUserLock(key || 'global', fn);
}

function randomInt(min, max, rng = Math.random) {
  const lo = Math.ceil(min);
  const hi = Math.floor(max);
  return Math.floor(rng() * (hi - lo + 1)) + lo;
}

async function getDailyTeaRecord(userId, dateKey) {
  if (supabase) {
    const { data } = await supabase
      .from('user_tea_daily')
      .select('*')
      .eq('user_id', userId)
      .eq('date_key', dateKey)
      .maybeSingle();
    return data || { user_id: userId, date_key: dateKey, brew_count: 0, guest_join_count: 0, total_lt_earned: 0 };
  }
  const key = `${userId}:${dateKey}`;
  return memTeaStore.daily.get(key) || { user_id: userId, date_key: dateKey, brew_count: 0, guest_join_count: 0, total_lt_earned: 0 };
}

async function upsertDailyTeaRecord(record, nowIso) {
  if (supabase) {
    const { error } = await supabase
      .from('user_tea_daily')
      .upsert({ ...record, updated_at: nowIso }, { onConflict: 'user_id,date_key' });
    if (error) throw new Error(`Upsert user_tea_daily failed: ${error.message}`);
    return;
  }
  memTeaStore.daily.set(`${record.user_id}:${record.date_key}`, { ...record, updated_at: nowIso });
}

async function creditUserLt(userId, deltaLt, nowIso, displayOpts = {}) {
  const gain = Math.max(0, Math.round(Number(deltaLt) || 0));
  if (supabase) {
    const { user } = await ensureUserInitialized(userId, displayOpts);
    if (gain <= 0) {
      return { balance: Number(user?.linh_thach || 0), username: user?.username || displayOpts.username || `Tu sĩ ${userId}` };
    }
    const ltRes = await adjustUserLinhThachAtomic(userId, gain, { client: supabase });
    if (!ltRes.ok) {
      throw new Error(`Tea credit LT failed: ${ltRes.error || 'UNKNOWN'}`);
    }
    return {
      balance: Number(ltRes.newBalance ?? (Number(user?.linh_thach || 0) + gain)),
      username: user?.username || displayOpts.username || `Tu sĩ ${userId}`,
    };
  }
  const cur = memTeaStore.users.get(userId) || { user_id: userId, username: displayOpts.username || `TuSi_${userId}`, linh_thach: 0 };
  cur.linh_thach = Number(cur.linh_thach || 0) + gain;
  memTeaStore.users.set(userId, cur);
  return { balance: cur.linh_thach, username: cur.username };
}

function buildTeaSessionEmbedPayload(session, dailyRow, luckInfo, now = new Date()) {
  const lt = em('su_linhthach');
  const potEm = em('tea_ceremony_pot', em('su_sprout'));
  const cupEm = em('tea_cup_cheers', em('su_sparkle'));
  const guests = Array.isArray(session.guests_json) ? session.guests_json : [];
  const expiresMs = new Date(session.expires_at).getTime();
  const remSec = Math.max(0, Math.ceil((expiresMs - now.getTime()) / 1000));
  const isExpired = remSec <= 0 && guests.length < TEA_MAX_GUESTS_PER_POT;
  const isFull = guests.length >= TEA_MAX_GUESTS_PER_POT;

  const statusLine = isFull
    ? `${uiEm('ui_check')} **Ấm trà đã đủ ${TEA_MAX_GUESTS_PER_POT}/${TEA_MAX_GUESTS_PER_POT} khách đối ẩm — viên mãn!**`
    : isExpired
      ? `${uiEm('ui_clock_timer')} **Ấm trà đã nguội (hết 2 phút chờ khách).**`
      : `${uiEm('ui_clock_timer')} **Đang mở mời khách [Ké Chén]:** Còn **${remSec}s** *(tối đa ${guests.length}/${TEA_MAX_GUESTS_PER_POT} khách)*`;

  const guestLines = guests.length > 0
    ? guests.map((g, idx) => (
      `  ${idx + 1}. ${cupEm} <@${g.user_id}>: nhận **+${Number(g.guest_total_lt).toLocaleString('vi-VN')}** ${lt} *(${g.guest_base_lt} gốc + ${g.guest_luck_bonus_lt} từ \`${g.guest_luck_pct}% Luck\`)* — Chủ ấm thêm **+${Number(g.host_total_lt).toLocaleString('vi-VN')}** ${lt}`
    ))
    : [`  ◦ *Chưa có đạo hữu nào ghé ké chén — bấm nút **Ké Chén** bên dưới để cùng thưởng trà!*`];

  const hostTotalInPot = Number(session.host_brew_lt || 0) + guests.reduce((s, g) => s + Number(g.host_total_lt || 0), 0);

  const econCfg = getRuntimeConfig('economy_misc');
  const teaDailyPots = Number(econCfg.teaDailyPots ?? TEA_DAILY_POINTS_MAX);
  const teaLtMin = Number(econCfg.teaBaseLtMin ?? TEA_BASE_LT_MIN);
  const teaLtMax = Math.max(teaLtMin, Number(econCfg.teaBaseLtMax ?? TEA_BASE_LT_MAX));
  const teaLuckMult = Number(econCfg.teaLuckMult ?? TEA_LUCK_LT_MULT);

  const hostPointsUsed = getDailyTeaPointsUsed(dailyRow);
  const hostPointsRemaining = Math.max(0, teaDailyPots - hostPointsUsed);

  const lines = [
    `${potEm} **Chủ Ấm:** <@${session.host_user_id}> *(Điểm Trà hôm nay: đã dùng **${hostPointsUsed}/${teaDailyPots}**, còn **${hostPointsRemaining}** điểm • Pha & Ké đều -1 điểm)*`,
    `• **Thưởng Pha Ấm:** **+${Number(session.host_brew_lt).toLocaleString('vi-VN')}** ${lt} *(Tổng ấm hiện thu về: **${hostTotalInPot.toLocaleString('vi-VN')}** ${lt})*`,
    `• ${statusLine}`,
    '',
    `**${cupEm} Bàn Trà Đối Ẩm (${guests.length}/${TEA_MAX_GUESTS_PER_POT}):**`,
    ...guestLines,
    '',
    luckInfo ? formatLuckSummaryLines(luckInfo) : '',
    `> *Mỗi lượt Ké Chén trong 2 phút: Khách nhận \`${teaLtMin}–${teaLtMax} LT + min(${TEA_LUCK_BONUS_CAP_LT}, %Luck × ${teaLuckMult} LT)\`, Chủ Ấm nhận thêm \`50%\` thưởng của khách!*`,
  ].filter(Boolean);

  return {
    title: `${potEm} TRÀ ĐẠO QUÁN — ĐỐI ẨM THƯỞNG TRÀ (/thuongtra)`,
    description: lines.join('\n'),
    message: lines.join('\n'),
    image_url: guests.length > 0 ? TEA_CHEERS_IMAGE_URL : TEA_POT_IMAGE_URL,
    color: isFull ? '#22c55e' : isExpired ? '#64748b' : '#f59e0b',
    can_join: !isFull && !isExpired,
    should_disable_button: isFull || isExpired,
  };
}

export async function brewTea(userId, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    const msg = 'ID người dùng không hợp lệ.';
    return {
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      title: `${em('tea_ceremony_pot', em('su_warn'))} KHÔNG THỂ PHA TRÀ`,
      description: msg,
      color: '#ef4444',
      message: msg,
    };
  }

  const now = opts.now instanceof Date ? opts.now : new Date();
  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;
  const dateKey = getVnDateKey(now);
  const nowIso = now.toISOString();

  return withTeaLock(cleanId, async () => {
    const econCfg = getRuntimeConfig('economy_misc');
    const teaDailyPots = Number(econCfg.teaDailyPots ?? TEA_DAILY_POINTS_MAX);
    const teaLtMin = Number(econCfg.teaBaseLtMin ?? TEA_BASE_LT_MIN);
    const teaLtMax = Math.max(teaLtMin, Number(econCfg.teaBaseLtMax ?? TEA_BASE_LT_MAX));
    const daily = await getDailyTeaRecord(cleanId, dateKey);
    const pointsUsed = getDailyTeaPointsUsed(daily);
    if (pointsUsed >= teaDailyPots) {
      return {
        success: false,
        status: 200,
        error: 'TEA_BREW_LIMIT_REACHED',
        brews_used: daily.brew_count,
        guest_joins_used: daily.guest_join_count,
        points_used: pointsUsed,
        points_max: teaDailyPots,
        points_remaining: 0,
        brews_remaining: 0,
        title: `${em('tea_ceremony_pot', em('su_warn'))} ĐÃ HẾT ${teaDailyPots}/${teaDailyPots} ĐIỂM THƯỞNG TRÀ HÔM NAY`,
        description: `Hôm nay đạo hữu đã dùng hết **${teaDailyPots}/${teaDailyPots} Điểm Thưởng Trà** *(Pha ấm \`${daily.brew_count}\` lần + Ké Chén \`${daily.guest_join_count}\` lần — mỗi lượt đều tốn \`-1 điểm\`)*. Hãy chờ qua \`00:00\` UTC+7 ngày mai nhé!`,
        message: `Hôm nay đạo hữu đã dùng hết **${teaDailyPots}/${teaDailyPots} Điểm Thưởng Trà**!`,
      };
    }

    const displayOpts = {
      username: pickCleanDisplayValue(opts.username, opts.fallbackUsername),
      avatarUrl: pickCleanDisplayValue(opts.avatarUrl),
    };
    const luckInfo = await getEffectiveLuckAndFortune(cleanId, now);
    const rawHostBrewLt = randomInt(teaLtMin, teaLtMax, rng);
    const hostBrewLt = (await applyAllSourceLtBonus(cleanId, rawHostBrewLt)).finalLt;
    const creditRes = await creditUserLt(cleanId, hostBrewLt, nowIso, displayOpts);

    const nextDaily = {
      ...daily,
      brew_count: Number(daily.brew_count || 0) + 1,
      total_lt_earned: Number(daily.total_lt_earned || 0) + hostBrewLt,
    };
    await upsertDailyTeaRecord(nextDaily, nowIso);
    const nextPointsUsed = getDailyTeaPointsUsed(nextDaily);
    const nextPointsRemaining = Math.max(0, teaDailyPots - nextPointsUsed);

    const sessionKey = `tea_${crypto.randomBytes(6).toString('hex')}`;
    const expiresAt = new Date(now.getTime() + TEA_SESSION_TTL_MS).toISOString();
    const sessionRow = {
      session_key: sessionKey,
      host_user_id: cleanId,
      host_brew_lt: hostBrewLt,
      host_luck_pct: Math.max(0, Math.round(Number(luckInfo.totalLuckPct || 0))),
      max_guests: TEA_MAX_GUESTS_PER_POT,
      expires_at: expiresAt,
      guests_json: [],
      status: 'open',
      created_at: nowIso,
      updated_at: nowIso,
    };

    if (supabase) {
      const { data: inserted, error } = await supabase
        .from('tea_sessions')
        .insert(sessionRow)
        .select('*')
        .single();
      if (error) throw new Error(`Create tea session failed: ${error.message}`);
      Object.assign(sessionRow, inserted);
    } else {
      sessionRow.id = memTeaStore.sessions.size + 1;
      memTeaStore.sessions.set(sessionKey, sessionRow);
    }

    const embed = buildTeaSessionEmbedPayload(sessionRow, nextDaily, luckInfo, now);
    return {
      success: true,
      session_key: sessionRow.session_key,
      session_id: sessionRow.id || sessionRow.session_key,
      host_user_id: cleanId,
      host_brew_lt: hostBrewLt,
      host_luck_pct: sessionRow.host_luck_pct,
      linh_thach: creditRes.balance,
      brews_used: nextDaily.brew_count,
      guest_joins_used: nextDaily.guest_join_count,
      points_used: nextPointsUsed,
      points_max: teaDailyPots,
      points_remaining: nextPointsRemaining,
      brews_remaining: nextPointsRemaining,
      expires_at: expiresAt,
      luck_info: luckInfo,
      ...embed,
    };
  });
}

export async function joinTeaPot(sessionKeyOrId, guestUserId, opts = {}) {
  const cleanGuestId = sanitizeUserId(guestUserId);
  const rawKey = String(sessionKeyOrId || '').trim();
  const potTitle = `${em('tea_ceremony_pot', em('su_warn'))} KHÔNG THỂ KÉ CHÉN TRÀ`;
  if (!cleanGuestId) {
    const msg = 'ID khách không hợp lệ.';
    return { success: false, status: 400, error: 'INVALID_USER_ID', title: potTitle, description: msg, color: '#ef4444', message: msg };
  }
  if (!rawKey) {
    const msg = 'Không tìm thấy mã ấm trà.';
    return { success: false, status: 400, error: 'INVALID_SESSION_ID', title: potTitle, description: msg, color: '#ef4444', message: msg };
  }

  const now = opts.now instanceof Date ? opts.now : new Date();
  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;
  const dateKey = getVnDateKey(now);
  const nowIso = now.toISOString();

  async function loadTeaSession(keyStr) {
    if (supabase) {
      const q = /^\d+$/.test(keyStr)
        ? supabase.from('tea_sessions').select('*').eq('id', Number(keyStr)).maybeSingle()
        : supabase.from('tea_sessions').select('*').eq('session_key', keyStr).maybeSingle();
      const { data } = await q;
      return data || null;
    }
    return memTeaStore.sessions.get(keyStr)
      || Array.from(memTeaStore.sessions.values()).find((s) => String(s.id) === keyStr)
      || null;
  }

  const preSession = await loadTeaSession(rawKey);
  if (!preSession) {
    return { success: false, status: 200, error: 'TEA_SESSION_NOT_FOUND', message: 'Không tìm thấy ấm trà này hoặc phiên đã đóng.' };
  }

  const normalizedPotKey = `pot:${preSession.session_key || rawKey}`;
  const hostId = String(preSession.host_user_id || '').trim();
  const lockKeys = hostId ? [cleanGuestId, hostId, normalizedPotKey] : [cleanGuestId, normalizedPotKey];

  return withTeaLock(lockKeys, async () => {
    const session = await loadTeaSession(preSession.session_key || rawKey);

    if (!session) {
      return { success: false, status: 200, error: 'TEA_SESSION_NOT_FOUND', message: 'Không tìm thấy ấm trà này hoặc phiên đã đóng.' };
    }

    if (String(session.host_user_id) === cleanGuestId) {
      return {
        success: false,
        status: 200,
        error: 'CANNOT_JOIN_OWN_TEA',
        message: `${em('tea_cup_cheers', em('su_warn'))} Đây là ấm trà của chính bạn! Hãy để **1–2 đạo hữu khác** bấm **Ké Chén** để cả hai cùng nhận thưởng nhé!`,
      };
    }

    const guests = Array.isArray(session.guests_json) ? [...session.guests_json] : [];
    if (guests.some((g) => String(g.user_id) === cleanGuestId)) {
      return {
        success: false,
        status: 200,
        error: 'ALREADY_JOINED_POT',
        message: `${em('tea_cup_cheers', em('su_warn'))} Bạn đã **Ké Chén** ấm trà này rồi!`,
      };
    }

    if (session.status === 'full' || guests.length >= Number(session.max_guests || TEA_MAX_GUESTS_PER_POT)) {
      return {
        success: false,
        status: 200,
        error: 'TEA_POT_FULL',
        should_disable_button: true,
        message: `${em('tea_ceremony_pot', em('su_warn'))} Ấm trà này đã đủ **2/2 khách** rồi!`,
      };
    }

    if (now.getTime() > new Date(session.expires_at).getTime() || session.status === 'expired') {
      if (supabase && session.status !== 'expired') {
        await supabase.from('tea_sessions').update({ status: 'expired', updated_at: nowIso }).eq('session_key', session.session_key);
      } else {
        session.status = 'expired';
      }
      return {
        success: false,
        status: 200,
        error: 'TEA_SESSION_EXPIRED',
        should_disable_button: true,
        message: `${uiEm('ui_clock_timer')} Ấm trà đã hết hạn **2 phút** rồi — hẹn đạo hữu ở ấm sau nhé!`,
      };
    }

    const econCfg = getRuntimeConfig('economy_misc');
    const teaDailyPots = Number(econCfg.teaDailyPots ?? TEA_DAILY_POINTS_MAX);
    const teaLtMin = Number(econCfg.teaBaseLtMin ?? TEA_BASE_LT_MIN);
    const teaLtMax = Math.max(teaLtMin, Number(econCfg.teaBaseLtMax ?? TEA_BASE_LT_MAX));
    const teaLuckMult = Number(econCfg.teaLuckMult ?? TEA_LUCK_LT_MULT);

    const guestDaily = await getDailyTeaRecord(cleanGuestId, dateKey);
    const guestPointsUsed = getDailyTeaPointsUsed(guestDaily);
    if (guestPointsUsed >= teaDailyPots) {
      return {
        success: false,
        status: 200,
        error: 'TEA_GUEST_LIMIT_REACHED',
        points_used: guestPointsUsed,
        points_max: teaDailyPots,
        points_remaining: 0,
        message: `${em('tea_cup_cheers', em('su_warn'))} Hôm nay bạn đã dùng hết **${teaDailyPots}/${teaDailyPots} Điểm Thưởng Trà** *(Pha ấm \`${guestDaily.brew_count}\` + Ké Chén \`${guestDaily.guest_join_count}\` — mỗi lần đều tốn \`-1 điểm\`)*! Hẹn bạn ngày mai nhé.`,
      };
    }

    const [guestLuck, hostLuck] = await Promise.all([
      getEffectiveLuckAndFortune(cleanGuestId, now),
      getEffectiveLuckAndFortune(session.host_user_id, now),
    ]);

    const guestLuckPct = Math.max(0, Math.round(Number(guestLuck.totalLuckPct || 0)));
    const hostLuckPct = Math.max(0, Math.round(Number(hostLuck.totalLuckPct || 0)));

    const guestBaseLt = randomInt(teaLtMin, teaLtMax, rng);
    const guestLuckBonusLt = computeTeaLuckBonusLt(guestLuckPct, teaLuckMult, TEA_LUCK_BONUS_CAP_LT);
    const guestTotalLt = (await applyAllSourceLtBonus(cleanGuestId, guestBaseLt + guestLuckBonusLt)).finalLt;

    const hostTotalLt = computeTeaHostJoinShareLt(guestTotalLt);
    const hostBaseLt = hostTotalLt;
    const hostLuckBonusLt = 0;

    const displayOpts = {
      username: pickCleanDisplayValue(opts.username, opts.fallbackUsername),
      avatarUrl: pickCleanDisplayValue(opts.avatarUrl),
    };

    const [guestBalRes, hostBalRes, hostDaily] = await Promise.all([
      creditUserLt(cleanGuestId, guestTotalLt, nowIso, displayOpts),
      creditUserLt(session.host_user_id, hostTotalLt, nowIso),
      getDailyTeaRecord(session.host_user_id, dateKey),
    ]);

    const nextGuestDaily = {
      ...guestDaily,
      guest_join_count: Number(guestDaily.guest_join_count || 0) + 1,
      total_lt_earned: Number(guestDaily.total_lt_earned || 0) + guestTotalLt,
    };
    const nextHostDaily = {
      ...hostDaily,
      total_lt_earned: Number(hostDaily.total_lt_earned || 0) + hostTotalLt,
    };
    await Promise.all([
      upsertDailyTeaRecord(nextGuestDaily, nowIso),
      upsertDailyTeaRecord(nextHostDaily, nowIso),
    ]);

    const guestEntry = {
      user_id: cleanGuestId,
      username: guestBalRes.username,
      guest_base_lt: guestBaseLt,
      guest_luck_pct: guestLuckPct,
      guest_luck_bonus_lt: guestLuckBonusLt,
      guest_total_lt: guestTotalLt,
      host_base_lt: hostBaseLt,
      host_luck_pct: hostLuckPct,
      host_luck_bonus_lt: hostLuckBonusLt,
      host_total_lt: hostTotalLt,
      joined_at: nowIso,
    };
    guests.push(guestEntry);
    const nextStatus = guests.length >= Number(session.max_guests || TEA_MAX_GUESTS_PER_POT) ? 'full' : 'open';
    session.guests_json = guests;
    session.status = nextStatus;
    session.updated_at = nowIso;

    if (supabase) {
      await supabase
        .from('tea_sessions')
        .update({ guests_json: guests, status: nextStatus, updated_at: nowIso })
        .eq('session_key', session.session_key);
    }

    const embed = buildTeaSessionEmbedPayload(session, nextHostDaily, hostLuck, now);
    const lt = em('su_linhthach');
    const cupEm = em('tea_cup_cheers', em('su_sparkle'));
    const nextGuestPointsUsed = getDailyTeaPointsUsed(nextGuestDaily);
    const nextGuestPointsRemaining = Math.max(0, teaDailyPots - nextGuestPointsUsed);
    const guestReplyMsg = [
      `${cupEm} <@${cleanGuestId}> vừa **Ké Chén** ấm trà của <@${session.host_user_id}>! *(-1 Điểm Trà)*`,
      `• **Bạn nhận:** **+${guestTotalLt.toLocaleString('vi-VN')}** ${lt} *(${guestBaseLt} gốc + ${guestLuckBonusLt} từ \`${guestLuckPct}% Luck\` • Còn **${nextGuestPointsRemaining}/${teaDailyPots}** điểm hôm nay)*`,
      `• **Chủ ấm nhận thêm (50%):** **+${hostTotalLt.toLocaleString('vi-VN')}** ${lt}`,
    ].join('\n');

    return {
      success: true,
      session_key: session.session_key,
      session_status: nextStatus,
      guests_count: guests.length,
      max_guests: Number(session.max_guests || TEA_MAX_GUESTS_PER_POT),
      is_full: nextStatus === 'full',
      should_disable_button: embed.should_disable_button,
      guest_reward: {
        user_id: cleanGuestId,
        base_lt: guestBaseLt,
        luck_pct: guestLuckPct,
        luck_bonus_lt: guestLuckBonusLt,
        total_lt: guestTotalLt,
        linh_thach: guestBalRes.balance,
        guest_joins_used: nextGuestDaily.guest_join_count,
        points_used: nextGuestPointsUsed,
        points_remaining: nextGuestPointsRemaining,
        guest_joins_remaining: nextGuestPointsRemaining,
      },
      host_reward: {
        user_id: session.host_user_id,
        base_lt: hostBaseLt,
        luck_pct: hostLuckPct,
        luck_bonus_lt: hostLuckBonusLt,
        total_lt: hostTotalLt,
        linh_thach: hostBalRes.balance,
      },
      guest_reply_message: guestReplyMsg,
      guest_image_url: TEA_CHEERS_IMAGE_URL,
      updated_embed: embed,
      ...embed,
    };
  });
}
