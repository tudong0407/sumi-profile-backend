import { supabase } from '../config/supabase.js';
import {
  BET_EPOCH_MS,
  BET_RESULT_COOLDOWN_SECONDS,
  BET_MIN_WAGER,
  BET_MAX_WAGER,
  BET_CASHOUT_FEE_RATE,
  BET_PAYOUT_MULTIPLIER,
  BET_BOT_FIGHTERS,
  BET_SHOP_ITEMS,
  BET_SHOP_BY_ID,
} from '../data/v19BetCatalog.js';
import { V19_CDN_BASE } from '../data/v19DungeonCatalog.js';
import {
  PET_CATALOG,
  EQUIPMENT_CATALOG,
  DOMAIN_CATALOG,
  DIVINE_SENSE_CATALOG,
  DIVINE_REALM_CATALOG,
} from '../data/catalog.js';
import { simulateBattle } from './battleEngine/battleService.js';
import { renderBattleCard } from '../canvas/battleRenderer.js';
import { em, uiEm } from '../config/emojiHelper.js';
import { invalidateInventoryCache } from './inventoryService.js';

export const BET_LOCK_SECONDS = BET_RESULT_COOLDOWN_SECONDS;
const PUBLIC_BASE_URL = 'https://sumi-profile-backend.onrender.com';
const _betBattleCache = new Map();
const _betCardBufferCache = new Map();

let _memStore = null;

export function __resetBetTestStore(seed = null) {
  if (!seed) {
    _memStore = null;
    return;
  }
  _memStore = {
    users: new Map(Object.entries(seed.users || {})),
    wagers: [...(seed.wagers || [])],
    purchases: new Map(),
    inventory: new Map(Object.entries(seed.inventory || {})),
    nowMs: seed.nowMs || null,
  };
}

function nowMs() {
  return _memStore?.nowMs || Date.now();
}

function seededRand(seed) {
  let x = (Number(seed) ^ 0x9e3779b9) >>> 0;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}

export function getBetEpochInfo(ts = nowMs()) {
  const epoch = Math.floor(ts / BET_EPOCH_MS);
  const startMs = epoch * BET_EPOCH_MS;
  const endMs = startMs + BET_EPOCH_MS;
  const remainingSec = Math.max(0, Math.ceil((endMs - ts) / 1000));
  const bettingRemainingSec = Math.max(0, remainingSec - BET_LOCK_SECONDS);
  const cooldownRemainingSec = remainingSec <= BET_LOCK_SECONDS ? remainingSec : 0;
  return { epoch, startMs, endMs, remainingSec, bettingRemainingSec, cooldownRemainingSec };
}

function pickByRng(arr, rng) {
  if (!Array.isArray(arr) || arr.length === 0) return null;
  return arr[Math.floor(rng() * arr.length)];
}

function buildFullBotLoadout(seed, opts = {}, sideTag = 'A') {
  const rng = seededRand(seed);
  const petsPublic = PET_CATALOG.filter((p) => !p.is_exclusive_fuyumi);
  const pickPetPool = (rarities) => {
    const pool = petsPublic.filter((p) => rarities.includes(p.rarity_key));
    return pool.length ? pool : petsPublic;
  };
  const pickEquipPool = (slot, rarities) => {
    const pool = EQUIPMENT_CATALOG.filter((e) => e.item_type === slot && rarities.includes(e.rarity_key));
    return pool.length ? pool : EQUIPMENT_CATALOG.filter((e) => e.item_type === slot);
  };
  const pickDomPool = (list, rarities) => {
    const pool = list.filter((d) => !d.is_exclusive_fuyumi && rarities.includes(d.rarity_key));
    return pool.length ? pool : list.filter((d) => !d.is_exclusive_fuyumi);
  };

  const level = Number.isFinite(opts.level) ? opts.level : (80 + Math.floor(rng() * 6));
  const star = Number.isFinite(opts.star) ? opts.star : (7 + Math.floor(rng() * 2));
  const grade = opts.grade || (rng() < 0.5 ? 'A' : 'B');
  const petRarities = opts.rarities || ['mythic'];
  const eqRarities = opts.rarities || ['mythic'];
  const domRarities = opts.rarities || ['mythic'];

  const pet = pickByRng(pickPetPool(petRarities), rng);
  const weapon = { ...pickByRng(pickEquipPool('weapon', eqRarities), rng), enchant_grade: grade };
  const gem = { ...pickByRng(pickEquipPool('gem', eqRarities), rng), enchant_grade: grade };
  const soul = { ...pickByRng(pickEquipPool('soul', eqRarities), rng), enchant_grade: grade };
  const domain = pickByRng(pickDomPool(DOMAIN_CATALOG, domRarities), rng);
  const sense = pickByRng(pickDomPool(DIVINE_SENSE_CATALOG, domRarities), rng);
  const realm = pickByRng(pickDomPool(DIVINE_REALM_CATALOG, domRarities), rng);

  const realmLabel = level >= 90 ? 'Đại Thừa Vô Cực' : (level >= 80 ? 'Hóa Thần Hậu Kỳ' : (level >= 70 ? 'Hóa Thần Sơ Kỳ' : 'Nguyên Anh Chân Quân'));
  const icon = em(pet.pet_type, em('su_pet_paw'));
  const name = pet.pet_name.replace(/[«»]/g, '').trim();

  const profile = {
    user_id: `bet_bot_${sideTag}_${seed}`,
    username: `Cửa ${sideTag} • ${name}`,
    level,
    avatar_frame: 'default',
    avatar_url: `${PUBLIC_BASE_URL}/assets/${pet.image_file || 'pets/bach_ho.webp'}`,
    pet: {
      name: pet.pet_name,
      pet_type: pet.pet_type,
      rarity: pet.rarity,
      element: pet.element,
      hax_skill: pet.hax_skill,
      hax_desc: pet.hax_description,
      level,
      star,
      enchant_grade: grade,
      atk: pet.base_atk,
      def: pet.base_def,
      spd: pet.base_spd,
      base_atk: pet.base_atk,
      base_def: pet.base_def,
      base_spd: pet.base_spd,
      bonus_atk: 0,
      bonus_def: 0,
      bonus_spd: 0,
      bonus_hp: 0,
      equipment: { weapon, gem, soul },
    },
    domain_loadout: { domain, sense, realm },
  };

  return {
    id: profile.user_id,
    name,
    realm: realmLabel,
    element: pet.element,
    level,
    star,
    grade,
    basePower: Math.round((pet.base_power || 3000) * (1 + level * 0.055) * (1 + star * 0.14)),
    icon,
    weaponName: weapon?.item_name?.replace(/[«»]/g, '').trim() || 'Không có',
    gemName: gem?.item_name?.replace(/[«»]/g, '').trim() || 'Không có',
    soulName: soul?.item_name?.replace(/[«»]/g, '').trim() || 'Không có',
    domainName: domain?.name || 'Không có',
    senseName: sense?.name || 'Không có',
    realmName: realm?.name || 'Không có',
    profile,
  };
}

export function computeBetMatchup(epoch) {
  const rng = seededRand(epoch * 7919 + 131);
  const isMismatch = false;

  const sharedLevel = 80 + Math.floor(rng() * 6);
  const sharedStar = 7 + Math.floor(rng() * 2);
  const sharedGrade = rng() < 0.5 ? 'A' : 'B';
  const sharedRarities = ['mythic'];

  const botA = buildFullBotLoadout(epoch * 101 + 1, {
    level: sharedLevel,
    star: sharedStar,
    grade: sharedGrade,
    rarities: sharedRarities,
  }, 'A');

  let bSeedOffset = 2;
  let botB = buildFullBotLoadout(epoch * 101 + bSeedOffset, {
    level: sharedLevel + (rng() < 0.35 ? 1 : 0),
    star: sharedStar,
    grade: sharedGrade,
    rarities: sharedRarities,
  }, 'B');
  while (
    bSeedOffset < 12 &&
    (botB.profile.pet.pet_type === botA.profile.pet.pet_type || botB.domainName === botA.domainName)
  ) {
    bSeedOffset += 1;
    botB = buildFullBotLoadout(epoch * 101 + bSeedOffset, {
      level: sharedLevel + (rng() < 0.35 ? 1 : 0),
      star: sharedStar,
      grade: sharedGrade,
      rarities: sharedRarities,
    }, 'B');
  }

  const diff = (botA.basePower - botB.basePower) / 6000;
  const winProbA = Math.max(44, Math.min(56, Math.round(50 + diff)));

  const winnerSide = rng() * 100 < winProbA ? 'A' : 'B';
  const rounds = 4 + Math.floor(rng() * 5);

  return {
    epoch,
    isMismatch,
    modeLabel: '100% Cân Sức',
    botA,
    botB,
    winProbA,
    winProbB: 100 - winProbA,
    winnerSide,
    winnerBot: winnerSide === 'A' ? botA : botB,
    rounds,
  };
}

export async function resolveBetBattle(epoch) {
  const ep = Number(epoch);
  if (_betBattleCache.has(ep)) return _betBattleCache.get(ep);
  const match = computeBetMatchup(ep);
  const battleResult = await simulateBattle(match.profileA || match.botA.profile, match.profileB || match.botB.profile, {
    seed: ep * 7919 + 997,
    mode: 'bet_arena',
    forcedBattleId: `bet_${ep}`,
    applyRewards: false,
    enforceCooldown: false,
    skipExplorerPetCheck: true,
    preRender: false,
  });
  const winnerId = battleResult?.winner?.id || '';
  const winnerSide = winnerId === match.botA.profile.user_id ? 'A' : 'B';
  const resolved = {
    epoch: ep,
    match,
    battleResult,
    winnerSide,
    winnerBot: winnerSide === 'A' ? match.botA : match.botB,
    rounds: battleResult?.totalTurns || match.rounds,
    webLogUrl: `${PUBLIC_BASE_URL}/battle/logs/bet_${ep}`,
  };
  if (_betBattleCache.size >= 30) {
    const firstKey = _betBattleCache.keys().next().value;
    _betBattleCache.delete(firstKey);
  }
  _betBattleCache.set(ep, resolved);
  return resolved;
}

export async function getBetCardBuffer(epoch, isPreview, format = 'webp') {
  const ep = Number(epoch);
  const fmt = format === 'png' ? 'png' : 'webp';
  const cacheKey = `${ep}:${isPreview ? 'preview' : 'final'}:${fmt}`;
  if (_betCardBufferCache.has(cacheKey)) return _betCardBufferCache.get(cacheKey);
  const resolved = await resolveBetBattle(ep);
  const frameOpt = isPreview
    ? {
      isFinal: false,
      currentTurn: 0,
      attackerHp: resolved.battleResult.initialHp.attacker,
      defenderHp: resolved.battleResult.initialHp.defender,
      statusText: 'CHUẨN BỊ ĐẤU',
      turnHeadline: 'ĐANG MỞ CƯỢC',
      turnLabel: 'Soi trang bị & chọn cửa A hoặc B',
    }
    : null;
  const buf = await renderBattleCard(resolved.battleResult, {
    format: fmt,
    scale: 1.0,
    webpQuality: 75,
    frame: frameOpt,
  });
  if (_betCardBufferCache.size >= 16) {
    const firstKey = _betCardBufferCache.keys().next().value;
    _betCardBufferCache.delete(firstKey);
  }
  _betCardBufferCache.set(cacheKey, buf);
  return buf;
}

function getTodayKey() {
  return new Date(nowMs() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

function getIsoWeekKey() {
  const d = new Date(nowMs() + 7 * 3600 * 1000);
  const tmp = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((tmp - yearStart) / 86400000) + 1) / 7);
  return `${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

async function getUserRow(userId) {
  const uid = String(userId);
  const wk = getIsoWeekKey();
  if (_memStore) {
    const row = _memStore.users.get(uid) || {
      user_id: uid,
      linh_thach: 0,
      bet_chips: 0,
      bet_win_streak: 0,
      bet_weekly_profit: 0,
      bet_weekly_key: wk,
    };
    if (row.bet_weekly_key !== wk) {
      row.bet_weekly_profit = 0;
      row.bet_weekly_key = wk;
    }
    return row;
  }
  const { data, error } = await supabase
    .from('users')
    .select('user_id, linh_thach, bet_chips, bet_win_streak, bet_weekly_profit, bet_weekly_key')
    .eq('user_id', uid)
    .maybeSingle();
  if (error) throw error;
  if (!data) {
    return { user_id: uid, linh_thach: 0, bet_chips: 0, bet_win_streak: 0, bet_weekly_profit: 0, bet_weekly_key: wk };
  }
  if (data.bet_weekly_key !== wk) {
    data.bet_weekly_profit = 0;
    data.bet_weekly_key = wk;
    await supabase.from('users').update({ bet_weekly_profit: 0, bet_weekly_key: wk }).eq('user_id', uid);
  }
  return data;
}

async function updateUserRow(userId, patch) {
  const uid = String(userId);
  if (_memStore) {
    const cur = await getUserRow(uid);
    const next = { ...cur, ...patch };
    _memStore.users.set(uid, next);
    return next;
  }
  const { error } = await supabase.from('users').update(patch).eq('user_id', uid);
  if (error) throw error;
  return { user_id: uid, ...patch };
}

async function fetchUserAndWagers(uid, currentEpoch, settleCurrent = false) {
  const wk = getIsoWeekKey();
  const maxSettleRound = settleCurrent ? currentEpoch : currentEpoch - 1;
  if (_memStore) {
    const user = await getUserRow(uid);
    const pending = _memStore.wagers.filter((w) => w.user_id === uid && w.status === 'open' && Number(w.round_id) <= maxSettleRound);
    const currentWager = _memStore.wagers.find((w) => w.user_id === uid && w.round_id === currentEpoch) || null;
    return { user, pending, currentWager };
  }
  const [{ data: uData, error: uErr }, { data: wRows }] = await Promise.all([
    supabase
      .from('users')
      .select('user_id, linh_thach, bet_chips, bet_win_streak, bet_weekly_profit, bet_weekly_key')
      .eq('user_id', uid)
      .maybeSingle(),
    supabase
      .from('bet_wagers')
      .select('id, round_id, side, amount, status')
      .eq('user_id', uid)
      .or(`status.eq.open,round_id.eq.${currentEpoch}`)
      .order('round_id', { ascending: true }),
  ]);
  if (uErr) throw uErr;
  const user = uData
    ? { ...uData }
    : { user_id: uid, linh_thach: 0, bet_chips: 0, bet_win_streak: 0, bet_weekly_profit: 0, bet_weekly_key: wk };
  if (user.bet_weekly_key !== wk) {
    user.bet_weekly_profit = 0;
    user.bet_weekly_key = wk;
    if (uData) {
      supabase.from('users').update({ bet_weekly_profit: 0, bet_weekly_key: wk }).eq('user_id', uid).then(() => {}).catch(() => {});
    }
  }
  const allRows = wRows || [];
  const pending = allRows.filter((w) => w.status === 'open' && Number(w.round_id) <= maxSettleRound);
  const currentWager = allRows.find((w) => Number(w.round_id) === currentEpoch) || null;
  return { user, pending, currentWager };
}

async function settlePreloadedWagers(uid, user, pending) {
  if (!pending || pending.length === 0) return { user, settledLogs: [] };
  const wk = getIsoWeekKey();
  let chips = Number(user.bet_chips || 0);
  let streak = Number(user.bet_win_streak || 0);
  let weeklyProfit = Number(user.bet_weekly_profit || 0);
  const settledLogs = [];

  if (_memStore) {
    for (const w of pending) {
      const match = computeBetMatchup(w.round_id);
      const won = w.side === match.winnerSide;
      let payout = 0;
      if (won) {
        streak += 1;
        const streakBonusRate = streak >= 3 ? Math.min(0.25, (streak - 2) * 0.05) : 0;
        payout = Math.round(w.amount * BET_PAYOUT_MULTIPLIER * (1 + streakBonusRate));
        chips += payout;
        weeklyProfit += payout - w.amount;
      } else {
        streak = 0;
        weeklyProfit -= w.amount;
      }
      w.status = won ? 'won' : 'lost';
      w.payout = payout;
      settledLogs.push({ epoch: w.round_id, side: w.side, winnerSide: match.winnerSide, amount: w.amount, won, payout });
    }
    const nextUser = await updateUserRow(uid, { bet_chips: chips, bet_win_streak: streak, bet_weekly_profit: weeklyProfit, bet_weekly_key: wk });
    return { user: nextUser, settledLogs };
  }

  const updateTasks = [];
  for (const w of pending) {
    const resolved = await resolveBetBattle(w.round_id);
    const won = w.side === resolved.winnerSide;
    let payout = 0;
    if (won) {
      streak += 1;
      const streakBonusRate = streak >= 3 ? Math.min(0.25, (streak - 2) * 0.05) : 0;
      payout = Math.round(w.amount * BET_PAYOUT_MULTIPLIER * (1 + streakBonusRate));
      chips += payout;
      weeklyProfit += payout - w.amount;
    } else {
      streak = 0;
      weeklyProfit -= w.amount;
    }
    updateTasks.push(
      supabase.from('bet_wagers').update({ status: won ? 'won' : 'lost', payout }).eq('id', w.id),
    );
    settledLogs.push({ epoch: w.round_id, side: w.side, winnerSide: resolved.winnerSide, amount: w.amount, won, payout });
  }
  const nextPatch = { bet_chips: chips, bet_win_streak: streak, bet_weekly_profit: weeklyProfit, bet_weekly_key: wk };
  await Promise.all([...updateTasks, supabase.from('users').update(nextPatch).eq('user_id', uid)]);
  return { user: { ...user, ...nextPatch }, settledLogs };
}

async function settlePastWagers(userId) {
  const { epoch: currentEpoch } = getBetEpochInfo();
  const uid = String(userId);
  const { user, pending } = await fetchUserAndWagers(uid, currentEpoch);
  const { settledLogs } = await settlePreloadedWagers(uid, user, pending);
  return settledLogs;
}

function formatBotLoadoutText(side, bot) {
  const domParts = [bot.domainName, bot.senseName, bot.realmName].filter((x) => x && x !== 'Không có');
  return (
    `• **Cửa ${side}:** ${bot.icon} **${bot.name}** *(${bot.realm} • ${bot.element} • Lv.${bot.level} ${bot.star}★)*\n` +
    `  ↳ **Pháp Bảo [${bot.grade}]:** ${bot.weaponName} • ${bot.gemName} • ${bot.soulName}\n` +
    `  ↳ **Lãnh Địa:** ${domParts.join(' • ') || 'Không có'} • **Lực:** \`${bot.basePower.toLocaleString('vi-VN')}\``
  );
}

export async function getBetHub(userId, actionNote = '', preloaded = null) {
  const uid = String(userId);
  const epochInfo = preloaded?.epochInfo || getBetEpochInfo();
  const { epoch, remainingSec } = epochInfo;
  const bettingRemainingSec = Number.isFinite(epochInfo.bettingRemainingSec)
    ? epochInfo.bettingRemainingSec
    : Math.max(0, remainingSec - BET_LOCK_SECONDS);
  const phase = remainingSec <= BET_LOCK_SECONDS ? 'fighting' : 'betting';
  let user;
  let currentWager;
  let settledLogs;

  if (preloaded) {
    user = preloaded.user;
    currentWager = preloaded.currentWager || null;
    settledLogs = preloaded.settledLogs || [];
  } else {
    const fetched = await fetchUserAndWagers(uid, epoch, phase === 'fighting');
    currentWager = fetched.currentWager;
    if (fetched.pending.length > 0) {
      const settled = await settlePreloadedWagers(uid, fetched.user, fetched.pending);
      user = settled.user;
      settledLogs = settled.settledLogs;
    } else {
      user = fetched.user;
      settledLogs = [];
    }
  }

  const match = computeBetMatchup(epoch);
  const displaySec = phase === 'fighting' ? remainingSec : bettingRemainingSec;
  const mm = String(Math.floor(displaySec / 60)).padStart(2, '0');
  const ss = String(displaySec % 60).padStart(2, '0');
  const chipEm = em('bet_chip', em('su_coin'));

  let liveOutcomeNote = '';
  let resolvedCurrent = null;
  if (phase === 'fighting' && !_memStore) {
    resolvedCurrent = await resolveBetBattle(epoch);
    liveOutcomeNote = `\n${uiEm('ui_sparkle')} **Khai Chiến Phiên #${epoch}:** **Cửa ${resolvedCurrent.winnerSide}** (${resolvedCurrent.winnerBot.name}) thắng sau \`${resolvedCurrent.rounds}\` hiệp!`;
  }

  const settledNote = settledLogs.length > 0
    ? `\n${uiEm('ui_sparkle')} **Kết quả vừa chốt:** ${settledLogs.map((l) => (l.won ? `Phiên #${l.epoch} Thắng +${l.payout.toLocaleString('vi-VN')} Chip` : `Phiên #${l.epoch} Thua -${l.amount.toLocaleString('vi-VN')} Chip`)).join(' • ')}`
    : '';

  const wagerLine = currentWager
    ? `${uiEm('ui_check')} **Cược hiện tại:** Cửa **${currentWager.side}** • \`${currentWager.amount.toLocaleString('vi-VN')}\` ${chipEm}${phase === 'fighting' ? ` *(đợi \`${remainingSec}s\` sang phiên #${epoch + 1})*` : ''}`
    : `${uiEm('ui_sparkle')} ${phase === 'fighting' ? `Phiên #${epoch} đã công bố kết quả — đợi \`${remainingSec}s\` để sang phiên #${epoch + 1}.` : `Soi kỹ trang bị bên dưới và chọn **Cửa A** hoặc **Cửa B** cho phiên #${epoch}.`}`;

  const topText =
    `## ${chipEm} Đấu Trường Cá Cược Huyền Vũ — Phiên #${epoch}\n` +
    `• **Số dư:** \`${Number(user.linh_thach || 0).toLocaleString('vi-VN')}\` LT • \`${Number(user.bet_chips || 0).toLocaleString('vi-VN')}\` ${chipEm} *(Chuỗi thắng: ${Number(user.bet_win_streak || 0)})*\n` +
    `• **Trạng thái:** \`${mm}:${ss}\` • ${phase === 'fighting' ? `**Đã công bố kết quả • Đợi ${remainingSec}s sang phiên mới**` : '**Đang mở cược**'} • **${match.modeLabel}**`;

  const prevEpoch = Math.max(1, epoch - 1);
  const inspectUrl = `${PUBLIC_BASE_URL}/battle/logs/bet_${epoch}`;
  const prevLogUrl = `${PUBLIC_BASE_URL}/battle/logs/bet_${prevEpoch}`;
  const webLogUrl = phase === 'fighting' ? inspectUrl : prevLogUrl;

  const bodyText =
    `${actionNote ? `${actionNote}\n\n` : ''}` +
    `**Thông Số Trang Bị & Lãnh Địa 2 Cửa:**\n` +
    `${formatBotLoadoutText('A', match.botA)}\n` +
    `${formatBotLoadoutText('B', match.botB)}\n\n` +
    `${wagerLine}${liveOutcomeNote}${settledNote}\n` +
    `• ${uiEm('ui_sparkle')} [Soi Full HAX & Trang Bị Phiên #${epoch} (Web)](${inspectUrl})\n` +
    `• ${uiEm('ui_sparkle')} [Xem Kết Quả Phiên Trước #${prevEpoch} (Web)](${prevLogUrl})`;

  const imageUrl = `${PUBLIC_BASE_URL}/api/bet/card/${epoch}.webp?p=${phase}&t=${Math.floor(nowMs() / 10000)}`;
  const thumbnailUrl = `${V19_CDN_BASE}/banner_bet_arena.webp`;

  if (!_memStore) {
    void getBetCardBuffer(epoch, phase === 'betting', 'webp').catch(() => {});
  }

  return {
    success: true,
    epoch,
    remainingSec,
    phase,
    user: {
      linh_thach: Number(user.linh_thach || 0),
      bet_chips: Number(user.bet_chips || 0),
      bet_win_streak: Number(user.bet_win_streak || 0),
      bet_weekly_profit: Number(user.bet_weekly_profit || 0),
    },
    currentWager,
    match,
    title: `${chipEm} Đấu Trường Cá Cược Huyền Vũ — Phiên #${epoch}`,
    description: `${topText.replace(/^## [^\n]+\n/, '')}\n\n${bodyText}`,
    top_text: topText,
    body_text: bodyText,
    thumbnail_url: thumbnailUrl,
    image_url: imageUrl,
    web_log_url: webLogUrl,
    shopItems: BET_SHOP_ITEMS,
  };
}

function betErrorPayload(title, description) {
  const { epoch } = getBetEpochInfo();
  return {
    success: false,
    title,
    description,
    top_text: `## ${title}\n${description}`,
    body_text: description,
    thumbnail_url: `${V19_CDN_BASE}/banner_bet_arena.webp`,
    image_url: `${V19_CDN_BASE}/banner_bet_arena.webp`,
    web_log_url: `${PUBLIC_BASE_URL}/battle/logs/bet_${Math.max(1, epoch - 1)}`,
  };
}

export async function convertBetChips(userId, direction, rawAmount) {
  const amount = Math.floor(Number(rawAmount || 0));
  if (!Number.isFinite(amount) || amount <= 0) {
    return betErrorPayload('Số lượng không hợp lệ', 'Vui lòng nhập số lượng dương (> 0).');
  }

  const uid = String(userId);
  const epochInfo = getBetEpochInfo();
  const fetched = await fetchUserAndWagers(uid, epochInfo.epoch);
  let user = fetched.user;
  let settledLogs = [];
  if (fetched.pending.length > 0) {
    const settled = await settlePreloadedWagers(uid, user, fetched.pending);
    user = settled.user;
    settledLogs = settled.settledLogs;
  }

  const lt = Number(user.linh_thach || 0);
  const chips = Number(user.bet_chips || 0);
  const chipEm = em('bet_chip', em('su_coin'));

  if (direction === 'lt_to_chip') {
    if (lt < amount) {
      return betErrorPayload('Không đủ Linh Thạch', `Bạn chỉ có \`${lt.toLocaleString('vi-VN')}\` LT.`);
    }
    const nextLt = lt - amount;
    const nextChips = chips + amount;
    await updateUserRow(uid, { linh_thach: nextLt, bet_chips: nextChips });
    const nextUser = { ...user, linh_thach: nextLt, bet_chips: nextChips };
    const note = `${uiEm('ui_check')} **Quy đổi thành công:** \`-${amount.toLocaleString('vi-VN')}\` LT → \`+${amount.toLocaleString('vi-VN')}\` ${chipEm} *(1:1)*.`;
    const hub = await getBetHub(uid, note, { user: nextUser, currentWager: fetched.currentWager, settledLogs, epochInfo });
    return {
      ...hub,
      success: true,
      linh_thach: nextLt,
      bet_chips: nextChips,
      title: `${chipEm} Quy Đổi Linh Thạch → Chip Thành Công`,
    };
  }

  if (direction === 'chip_to_lt') {
    if (chips < amount) {
      return betErrorPayload('Không đủ Chip', `Bạn chỉ có \`${chips.toLocaleString('vi-VN')}\` ${chipEm}.`);
    }
    const fee = Math.max(1, Math.floor(amount * BET_CASHOUT_FEE_RATE));
    const ltGain = Math.max(0, amount - fee);
    const nextLt = lt + ltGain;
    const nextChips = chips - amount;
    await updateUserRow(uid, { linh_thach: nextLt, bet_chips: nextChips });
    const nextUser = { ...user, linh_thach: nextLt, bet_chips: nextChips };
    const note = `${uiEm('ui_check')} **Rút Chip thành công:** \`-${amount.toLocaleString('vi-VN')}\` ${chipEm} → \`+${ltGain.toLocaleString('vi-VN')}\` LT *(phí 2%: ${fee.toLocaleString('vi-VN')})*.`;
    const hub = await getBetHub(uid, note, { user: nextUser, currentWager: fetched.currentWager, settledLogs, epochInfo });
    return {
      ...hub,
      success: true,
      linh_thach: nextLt,
      bet_chips: nextChips,
      fee,
      ltGain,
      title: `${chipEm} Quy Đổi Chip → Linh Thạch Thành Công`,
    };
  }

  return { success: false, title: 'Hướng quy đổi không hợp lệ', description: 'Chọn `lt_to_chip` hoặc `chip_to_lt`.' };
}

export async function placeBetWager(userId, side, rawAmount) {
  const normSide = String(side || '').trim().toUpperCase();
  if (normSide !== 'A' && normSide !== 'B') {
    return betErrorPayload('Cửa cược không hợp lệ', 'Chỉ được chọn Cửa `A` hoặc Cửa `B`.');
  }

  const amount = Math.floor(Number(rawAmount || 0));
  if (!Number.isFinite(amount) || amount < BET_MIN_WAGER || amount > BET_MAX_WAGER) {
    return betErrorPayload(
      'Mức cược ngoài giới hạn',
      `Mỗi phiên chỉ được cược từ \`${BET_MIN_WAGER}\` đến \`${BET_MAX_WAGER.toLocaleString('vi-VN')}\` Chip.`,
    );
  }

  const epochInfo = getBetEpochInfo();
  const { epoch, remainingSec } = epochInfo;
  if (remainingSec <= BET_LOCK_SECONDS) {
    return betErrorPayload(
      'Đã Khóa Sổ Cược Phiên Này',
      `Phiên #${epoch} đã đóng sổ & công bố kết quả! Vui lòng đợi \`${remainingSec}s\` để sang phiên #${epoch + 1}.`,
    );
  }
  const uid = String(userId);
  const fetched = await fetchUserAndWagers(uid, epoch);
  let user = fetched.user;
  let settledLogs = [];
  if (fetched.pending.length > 0) {
    const settled = await settlePreloadedWagers(uid, user, fetched.pending);
    user = settled.user;
    settledLogs = settled.settledLogs;
  }

  const chips = Number(user.bet_chips || 0);
  const chipEm = em('bet_chip', em('su_coin'));

  if (chips < amount) {
    return betErrorPayload('Không đủ Chip', `Bạn chỉ có \`${chips.toLocaleString('vi-VN')}\` ${chipEm}. Hãy quy đổi LT → Chip trước!`);
  }

  if (_memStore) {
    const existing = _memStore.wagers.find((w) => w.user_id === uid && w.round_id === epoch);
    if (existing) {
      return betErrorPayload('Đã đặt cược phiên này', `Mỗi phiên chỉ được cược 1 cửa (đã cược Cửa **${existing.side}** \`${existing.amount}\` Chip).`);
    }
    _memStore.wagers.push({
      id: _memStore.wagers.length + 1,
      user_id: uid,
      round_id: epoch,
      side: normSide,
      amount,
      status: 'open',
      payout: 0,
    });
    const nextChips = chips - amount;
    await updateUserRow(uid, { bet_chips: nextChips });
    const match = computeBetMatchup(epoch);
    const chosen = normSide === 'A' ? match.botA : match.botB;
    return {
      success: true,
      epoch,
      side: normSide,
      amount,
      bet_chips: nextChips,
      title: `${chipEm} Đặt Cược Phiên #${epoch} Thành Công`,
      description: `• Đã đặt \`${amount.toLocaleString('vi-VN')}\` ${chipEm} vào **Cửa ${normSide}**: ${chosen.icon} **${chosen.name}**.\n• Thắng nhận **x2** *(+ thưởng chuỗi)* • Còn lại: \`${nextChips.toLocaleString('vi-VN')}\` ${chipEm}.`,
    };
  }

  if (fetched.currentWager) {
    return betErrorPayload('Đã đặt cược phiên này', `Mỗi phiên chỉ được cược 1 cửa (đã cược Cửa **${fetched.currentWager.side}** \`${fetched.currentWager.amount}\` Chip).`);
  }

  const nextChips = chips - amount;
  const newWager = { user_id: uid, round_id: epoch, side: normSide, amount, status: 'open' };
  const [{ error: insErr }] = await Promise.all([
    supabase.from('bet_wagers').insert(newWager),
    updateUserRow(uid, { bet_chips: nextChips }),
  ]);
  if (insErr) throw insErr;

  const nextUser = { ...user, bet_chips: nextChips };
  const match = computeBetMatchup(epoch);
  const chosen = normSide === 'A' ? match.botA : match.botB;
  const note = `${uiEm('ui_check')} **Đã đặt cược:** \`${amount.toLocaleString('vi-VN')}\` ${chipEm} vào **Cửa ${normSide}** (${chosen.icon} **${chosen.name}**).`;
  const hub = await getBetHub(uid, note, { user: nextUser, currentWager: { side: normSide, amount }, settledLogs, epochInfo });
  return {
    ...hub,
    success: true,
    epoch,
    side: normSide,
    amount,
    bet_chips: nextChips,
    title: `${chipEm} Đặt Cược Phiên #${epoch} Thành Công`,
  };
}

export async function buyBetShopItem(userId, itemId, rawQty = 1) {
  await settlePastWagers(userId);
  const item = BET_SHOP_BY_ID[String(itemId || '').trim()];
  if (!item) {
    return { success: false, title: 'Vật phẩm không tồn tại', description: 'Không tìm thấy vật phẩm trong Quầy Đổi Chip.' };
  }

  const qty = Math.max(1, Math.min(10, Math.floor(Number(rawQty || 1))));
  const uid = String(userId);
  const today = getTodayKey();
  const user = await getUserRow(uid);
  const chips = Number(user.bet_chips || 0);
  const totalCost = item.chip_price * qty;

  let boughtToday = 0;
  const memKey = `${uid}:${today}:${item.item_id}`;
  if (_memStore) {
    boughtToday = Number(_memStore.purchases.get(memKey) || 0);
  } else {
    const { data } = await supabase
      .from('bet_shop_purchases')
      .select('qty')
      .eq('user_id', uid)
      .eq('date_key', today)
      .eq('item_id', item.item_id)
      .maybeSingle();
    boughtToday = Number(data?.qty || 0);
  }

  if (boughtToday + qty > item.daily_limit) {
    return {
      success: false,
      title: 'Vượt giới hạn mua trong ngày',
      description: `${item.icon} **${item.name}** chỉ được mua tối đa \`${item.daily_limit}\` lần/ngày (đã mua \`${boughtToday}/${item.daily_limit}\`).`,
    };
  }

  if (chips < totalCost) {
    return {
      success: false,
      title: 'Không đủ Chip',
      description: `Cần \`${totalCost.toLocaleString('vi-VN')}\` Chip nhưng bạn chỉ có \`${chips.toLocaleString('vi-VN')}\` Chip.`,
    };
  }

  const nextChips = chips - totalCost;
  await updateUserRow(uid, { bet_chips: nextChips });

  if (_memStore) {
    _memStore.purchases.set(memKey, boughtToday + qty);
    const invKey = `${uid}:${item.item_id}`;
    _memStore.inventory.set(invKey, (_memStore.inventory.get(invKey) || 0) + qty);
  } else {
    const nowIso = new Date().toISOString();
    const { error: purErr } = await supabase.from('bet_shop_purchases').upsert(
      { user_id: uid, date_key: today, item_id: item.item_id, qty: boughtToday + qty },
      { onConflict: 'user_id,date_key,item_id' }
    );
    if (purErr) {
      await updateUserRow(uid, { bet_chips: chips }).catch(() => {});
      throw new Error(`Không thể ghi lịch sử Quầy Đổi Chip: ${purErr.message}`);
    }
    const { data: existingInv, error: selInvErr } = await supabase
      .from('user_inventory')
      .select('id, quantity')
      .eq('user_id', uid)
      .eq('item_id', item.item_id)
      .maybeSingle();
    let invErr = selInvErr || null;
    if (!invErr && existingInv) {
      const { error } = await supabase
        .from('user_inventory')
        .update({ quantity: Number(existingInv.quantity || 0) + qty, item_category: 'consumable', updated_at: nowIso })
        .eq('id', existingInv.id);
      invErr = error || null;
    } else if (!invErr) {
      const { error } = await supabase.from('user_inventory').insert({
        user_id: uid,
        item_id: item.item_id,
        item_category: 'consumable',
        quantity: qty,
        updated_at: nowIso,
      });
      invErr = error || null;
    }
    if (invErr) {
      await updateUserRow(uid, { bet_chips: chips }).catch(() => {});
      if (boughtToday > 0) {
        await supabase.from('bet_shop_purchases').upsert(
          { user_id: uid, date_key: today, item_id: item.item_id, qty: boughtToday },
          { onConflict: 'user_id,date_key,item_id' }
        ).catch(() => {});
      } else {
        await supabase.from('bet_shop_purchases').delete().eq('user_id', uid).eq('date_key', today).eq('item_id', item.item_id).catch(() => {});
      }
      throw new Error(`Không thể cộng vật phẩm vào túi đồ: ${invErr.message}`);
    }
    invalidateInventoryCache(uid);
  }

  return {
    success: true,
    item_id: item.item_id,
    quantity: qty,
    bet_chips: nextChips,
    title: `${item.icon} Đổi Quà Thành Công`,
    description: `• Đã đổi \`${qty}x\` **${item.name}** với giá \`${totalCost.toLocaleString('vi-VN')}\` Chip.\n• Chip còn lại: \`${nextChips.toLocaleString('vi-VN')}\` Chip.`,
  };
}

export async function getBetHistoryAndLeaderboard(userId) {
  await settlePastWagers(userId);
  const uid = String(userId);
  const { epoch: currentEpoch, remainingSec } = getBetEpochInfo();
  const canViewRoundLog = (ep) => Number(ep) < currentEpoch || (Number(ep) === currentEpoch && remainingSec <= BET_LOCK_SECONDS);
  const formatHistRow = (h) => {
    const statusTxt = h.status !== 'open'
      ? (h.status === 'won' ? `**THẮNG** \`+${Number(h.payout || 0).toLocaleString('vi-VN')}\`` : `**THUA** \`-${Number(h.amount || 0).toLocaleString('vi-VN')}\``)
      : `Đang mở (\`${Number(h.amount || 0).toLocaleString('vi-VN')}\` Chip)`;
    const logLink = canViewRoundLog(h.round_id) ? ` • [Xem Trận](${PUBLIC_BASE_URL}/battle/logs/bet_${h.round_id})` : '';
    return `• Phiên #${h.round_id} (Cửa **${h.side}**): ${statusTxt}${logLink}`;
  };

  if (_memStore) {
    const history = _memStore.wagers.filter((w) => w.user_id === uid).slice(-8).reverse();
    const top = [..._memStore.users.values()]
      .sort((a, b) => Number(b.bet_weekly_profit || 0) - Number(a.bet_weekly_profit || 0))
      .slice(0, 5);
    const desc =
      `**8 Phiên Cược Gần Nhất:**\n` +
      (history.length ? history.map(formatHistRow).join('\n') : '• Chưa có lịch sử cược.') +
      `\n\n**Top Lời Chip Tuần:**\n` +
      top.map((u, i) => `• #${i + 1} <@${u.user_id}>: \`${Number(u.bet_weekly_profit || 0).toLocaleString('vi-VN')}\` Chip`).join('\n');
    return {
      success: true,
      title: `${em('bet_chip', em('su_coin'))} Lịch Sử & BXH Cá Cược Tuần`,
      description: desc,
      top_text: `## ${em('bet_chip', em('su_coin'))} Lịch Sử & BXH Cá Cược Tuần\n${desc}`,
      thumbnail_url: `${V19_CDN_BASE}/banner_bet_arena.webp`,
    };
  }

  const [{ data: history }, { data: top }] = await Promise.all([
    supabase.from('bet_wagers').select('round_id, side, amount, status, payout').eq('user_id', uid).order('round_id', { ascending: false }).limit(8),
    supabase.from('users').select('user_id, bet_weekly_profit').order('bet_weekly_profit', { ascending: false }).limit(5),
  ]);

  const desc =
    `**8 Phiên Cược Gần Nhất:**\n` +
    (history?.length ? history.map(formatHistRow).join('\n') : '• Chưa có lịch sử cược.') +
    `\n\n**Top Lời Chip Tuần:**\n` +
    (top?.length
      ? top.map((u, i) => `• #${i + 1} <@${u.user_id}>: \`${Number(u.bet_weekly_profit || 0).toLocaleString('vi-VN')}\` Chip`).join('\n')
      : '• Chưa có dữ liệu BXH.');

  return {
    success: true,
    title: `${em('bet_chip', em('su_coin'))} Lịch Sử & BXH Cá Cược Tuần`,
    description: desc,
    top_text: `## ${em('bet_chip', em('su_coin'))} Lịch Sử & BXH Cá Cược Tuần\n${desc}`,
    thumbnail_url: `${V19_CDN_BASE}/banner_bet_arena.webp`,
  };
}
