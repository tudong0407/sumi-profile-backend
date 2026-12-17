/**
 * src/services/minigameService.js
 * Xử lý 4 Minigame Giải Trí Tiên Giới: /coinflip, /blackjack, /slots (4 ô), /crash.
 * Hạn mức cược 10 - 10.000 Linh Thạch/ván • Cooldown 5 giây • Chống race condition theo User ID.
 */

import crypto from 'crypto';
import { supabase } from '../config/supabase.js';
import { em, minigameEmoji, uiEm } from '../config/emojiHelper.js';
import { ensureUserInitialized } from './profileService.js';
import { trackQuestActivity } from './questService.js';
import { getRuntimeConfig } from './runtimeConfigService.js';
import { withGlobalUserLock, parsePositiveSafeInt } from '../utils/userMutex.js';
import { adjustUserLinhThachAtomic } from '../utils/atomicLedger.js';

export const MINIGAME_MIN_BET = 10;
export const MINIGAME_MAX_BET = 10000;
export const MINIGAME_COOLDOWN_MS = 5000;

export function getMinigameConfig() {
  return getRuntimeConfig('minigames');
}

const CRASH_LADDER = [1.00, 1.35, 1.75, 2.00, 2.60, 3.50, 5.00];
// Survival probability from start through each step index 1..6 (Step 3 = 2.00x)
const CRASH_STEP_REACH_PROB = [1.0, 0.63, 0.53, 0.45, 0.34, 0.25, 0.18];

const SLOT_SYMBOLS = [
  { id: 'slot_fox', label: 'Cửu Vĩ Kim Hồ', jackpot4: 5.0 },
  { id: 'slot_jade', label: 'Cực Phẩm Linh Thạch', jackpot4: 4.0 },
  { id: 'slot_sword', label: 'Tiên Kiếm', jackpot4: 3.0 },
  { id: 'slot_pill', label: 'Kim Đan', jackpot4: 3.0 },
  { id: 'slot_lotus', label: 'Huyết Liên', jackpot4: 2.5 },
  { id: 'slot_scroll', label: 'Cổ Phù', jackpot4: 2.5 },
];

const SUITS = [`${uiEm('ui_suit_spade')}`, `${uiEm('ui_suit_heart')}`, `${uiEm('ui_suit_diamond')}`, `${uiEm('ui_suit_club')}`];
const RANKS = [
  { rank: 'A', val: 11 },
  { rank: '2', val: 2 },
  { rank: '3', val: 3 },
  { rank: '4', val: 4 },
  { rank: '5', val: 5 },
  { rank: '6', val: 6 },
  { rank: '7', val: 7 },
  { rank: '8', val: 8 },
  { rank: '9', val: 9 },
  { rank: '10', val: 10 },
  { rank: 'J', val: 10 },
  { rank: 'Q', val: 10 },
  { rank: 'K', val: 10 },
];

const MINIGAME_SESSION_TTL_MS = 15 * 60 * 1000;
const LAST_PLAY_MAP_MAX = 2000;
const lastPlayMap = new Map();
const activeBlackjackSessions = new Map();
const activeCrashSessions = new Map();

function recordLastPlay(userId, nowMs = Date.now()) {
  if (!userId) return;
  if (lastPlayMap.has(userId)) lastPlayMap.delete(userId);
  lastPlayMap.set(userId, nowMs);
  if (lastPlayMap.size > LAST_PLAY_MAP_MAX) {
    const cutoff = nowMs - MINIGAME_SESSION_TTL_MS;
    for (const [uid, ts] of lastPlayMap.entries()) {
      if (lastPlayMap.size <= LAST_PLAY_MAP_MAX && ts >= cutoff) break;
      lastPlayMap.delete(uid);
    }
  }
}

function sanitizeUserId(id) {
  if (!id) return null;
  const s = String(id).trim();
  return /^[0-9]{15,22}$/.test(s) ? s : null;
}

async function withMinigameLock(userId, fn) {
  return withGlobalUserLock(userId || 'global', fn);
}

function isNullOrEmptyBet(raw) {
  return raw === null || raw === undefined || (typeof raw === 'string' && raw.trim() === '');
}

function validateRawBetFormat(rawBet) {
  const cfg = getRuntimeConfig('minigames');
  const minBet = Number(cfg.minBet ?? MINIGAME_MIN_BET);
  const maxBet = Number(cfg.maxBet ?? MINIGAME_MAX_BET);
  const bet = parsePositiveSafeInt(rawBet, { min: minBet, max: maxBet });
  if (bet === null) {
    return {
      ok: false,
      status: 400,
      error: 'INVALID_BET_AMOUNT',
      message: `Số tiền cược phải là số nguyên dương trong khoảng **${minBet.toLocaleString('vi-VN')} – ${maxBet.toLocaleString('vi-VN')}** ${em('su_linhthach')} Linh Thạch!`,
    };
  }
  return { ok: true, bet, minBet, maxBet, cfg };
}

function validateBetAndCooldown(userId, rawBet, userBalance, options = {}) {
  const fmt = validateRawBetFormat(rawBet);
  if (!fmt.ok) return fmt;
  const { bet, cfg } = fmt;
  const cooldownMs = Number(cfg.cooldownMs ?? MINIGAME_COOLDOWN_MS);
  if (!options.bypassCooldown) {
    const prevMs = lastPlayMap.get(userId) || 0;
    const elapsed = Date.now() - prevMs;
    if (elapsed < cooldownMs) {
      const waitSec = Math.ceil((cooldownMs - elapsed) / 1000);
      return {
        ok: false,
        status: 429,
        error: 'MINIGAME_COOLDOWN',
        cooldown_seconds: waitSec,
        message: `${em('su_thunder_hax')} Thao tác quá nhanh! Vui lòng chờ **${waitSec} giây** trước khi bắt đầu ván mới.`,
      };
    }
  }
  const bal = Number(userBalance || 0);
  if (bal < bet) {
    return {
      ok: false,
      status: 400,
      error: 'INSUFFICIENT_LINH_THACH',
      message: `Ví Linh Thạch không đủ! Cần **${bet.toLocaleString('vi-VN')}** ${em('su_linhthach')}, hiện có **${bal.toLocaleString('vi-VN')}**.`,
    };
  }
  return { ok: true, bet, bal };
}

function slotIcon(id) {
  return minigameEmoji(id, `${em('su_linhthach')}`);
}

function pickDistinctSymbols(count, rng, excludeIds = new Set()) {
  const pool = SLOT_SYMBOLS.filter((s) => !excludeIds.has(s.id));
  const out = [];
  while (out.length < count && pool.length > 0) {
    const idx = Math.floor(rng() * pool.length) % pool.length;
    out.push(pool.splice(idx, 1)[0]);
  }
  return out;
}

function shuffleArr(arr, rng) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// =========================================================================
// 1. /coinflip (Tiên Ấn vs Liên Ấn • Tỷ lệ thưởng 1:2)
// =========================================================================
export async function playCoinflip(userId, rawBet, rawChoice = 'heads', options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  const preBet = validateRawBetFormat(rawBet);
  if (!preBet.ok) return { success: false, status: preBet.status, error: preBet.error, message: preBet.message };
  const dbClient = options.client || supabase;
  if (!dbClient) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Cơ sở dữ liệu chưa sẵn sàng.' };

  const rng = typeof options.rng === 'function' ? options.rng : Math.random;

  return withMinigameLock(cleanId, async () => {
    let user = null;
    if (options.client) {
      const { data } = await dbClient.from('users').select('*').eq('user_id', cleanId).maybeSingle();
      user = data || null;
    } else {
      const initRes = await ensureUserInitialized(cleanId, {
        username: options.username,
        fallbackUsername: options.fallbackUsername,
        avatarUrl: options.avatarUrl,
      });
      user = initRes?.user || null;
    }
    if (!user) return minigameSessionError(500, 'USER_INIT_FAILED', 'Không thể khởi tạo hồ sơ.');

    const check = validateBetAndCooldown(cleanId, rawBet, user.linh_thach, options);
    if (!check.ok) return minigameSessionError(check.status, check.error, check.message);

    // Debit -bet atomically BEFORE rolling RNG so concurrent balance drains can NEVER free-roll wins
    const debitRes = await adjustUserLinhThachAtomic(cleanId, -check.bet, { client: dbClient });
    if (!debitRes.ok) {
      return {
        success: false,
        status: debitRes.error === 'INSUFFICIENT_LT' ? 400 : 500,
        error: debitRes.error === 'INSUFFICIENT_LT' ? 'INSUFFICIENT_LINH_THACH' : (debitRes.error || 'LEDGER_UPDATE_FAILED'),
        message: debitRes.error === 'INSUFFICIENT_LT' ? 'Ví Linh Thạch không đủ!' : 'Không thể cập nhật Linh Thạch lúc này.',
      };
    }
    recordLastPlay(cleanId);
    const afterDebitBal = debitRes.newBalance !== null ? Number(debitRes.newBalance) : Math.max(0, check.bal - check.bet);

    const choiceNorm = String(rawChoice || 'heads').trim().toLowerCase();
    const playerChoice = (choiceNorm === 'tails' || choiceNorm === 'up' || choiceNorm === 'úp' || choiceNorm === 'lien') ? 'tails' : 'heads';
    const oppositeSide = playerChoice === 'heads' ? 'tails' : 'heads';

    const cfg = getRuntimeConfig('minigames');
    const winRate = Number(cfg.coinflipWinRate ?? 0.45);
    const payoutMult = Number(cfg.coinflipPayoutMult ?? 2.0);
    const win = rng() < winRate;
    const outcome = win ? playerChoice : oppositeSide;
    const payout = win ? Math.round(check.bet * payoutMult) : 0;
    const netDelta = payout - check.bet;

    let actualBal = afterDebitBal;
    if (payout > 0) {
      let creditRes = await adjustUserLinhThachAtomic(cleanId, payout, { client: dbClient });
      if (!creditRes.ok) {
        creditRes = await adjustUserLinhThachAtomic(cleanId, payout, { client: dbClient });
      }
      if (!creditRes.ok) {
        console.error(`[Minigame/Coinflip] Payout credit failed after debit for uid=${cleanId}, bet=${check.bet}, payout=${payout}:`, creditRes.error);
        await adjustUserLinhThachAtomic(cleanId, check.bet, { client: dbClient }).catch((rbErr) => {
          console.error(`[Minigame/Coinflip] Stake refund failed for uid=${cleanId}:`, rbErr?.message || rbErr);
        });
        return {
          success: false,
          status: 500,
          error: creditRes.error || 'LEDGER_PAYOUT_FAILED',
          message: 'Không thể cộng thưởng Linh Thạch lúc này — tiền cược đã được hoàn trả an toàn.',
        };
      }
      actualBal = creditRes.newBalance !== null ? Number(creditRes.newBalance) : Math.max(0, afterDebitBal + payout);
    }
    await trackQuestActivity(cleanId, { minigameDelta: 1 });

    const sideLabel = (s) => (s === 'heads' ? `${minigameEmoji('coin_heads', `${uiEm('ui_coin_gold')}`)} Ngửa (Tiên Ấn)` : `${minigameEmoji('coin_tails', `${em('su_realm_star')}`)} Úp (Liên Ấn)`);
    const coinSpin = minigameEmoji('coin_spin', `${uiEm('ui_coin_gold')}`);
    const lt = em('su_linhthach');

    return {
      success: true,
      game: 'coinflip',
      bet: check.bet,
      choice: playerChoice,
      outcome,
      won: win,
      payout,
      net_delta: netDelta,
      linh_thach: actualBal,
      spin_embed: {
        title: `${coinSpin} ĐANG TUNG ĐỒNG XU TIÊN GIỚI...`,
        description: [
          `• **Tu Sĩ:** **${user.username}**`,
          `• **Đặt Cược:** **${check.bet.toLocaleString('vi-VN')}** ${lt} vào **${sideLabel(playerChoice)}**`,
          `• ${coinSpin} *Đồng xu đang xoay giữa linh khí...*`,
        ].join('\n'),
        color: '#f59e0b',
      },
      result_embed: {
        title: win
          ? `${minigameEmoji(outcome === 'heads' ? 'coin_heads' : 'coin_tails', `${uiEm('ui_coin_gold')}`)} TUNG XU THẮNG LỚN (1:${payoutMult})!`
          : `${minigameEmoji(outcome === 'heads' ? 'coin_heads' : 'coin_tails', `${uiEm('ui_coin_gold')}`)} TUNG XU — CHƯA MAY MẮN`,
        description: [
          `• **Tu Sĩ Chọn:** **${sideLabel(playerChoice)}**`,
          `• **Kết Quả Ra:** **${sideLabel(outcome)}**`,
          win
            ? `• **Nhận Thưởng:** **+${payout.toLocaleString('vi-VN')}** ${lt} *(Lãi ròng +${netDelta.toLocaleString('vi-VN')} LT)*`
            : `• **Khấu Trừ:** **-${check.bet.toLocaleString('vi-VN')}** ${lt}`,
          `• **Số Dư Hiện Tại:** **${actualBal.toLocaleString('vi-VN')}** ${lt}`,
        ].join('\n'),
        color: win ? '#10b981' : '#f43f5e',
      },
    };
  });
}

export function evaluateSlotsOutcome(roll, rng = Math.random) {
  const cfg = getRuntimeConfig('minigames');
  const t1 = Number(cfg.slotsP1 ?? 0.0015);
  const t2 = t1 + Number(cfg.slotsP2 ?? 0.0025);
  const t3 = t2 + Number(cfg.slotsP3 ?? 0.004);
  const t4 = t3 + Number(cfg.slotsP4 ?? 0.008);
  const t5 = t4 + Number(cfg.slotsP5 ?? 0.434);
  const m1 = Number(cfg.slotsM1 ?? 5.0);
  const m2 = Number(cfg.slotsM2 ?? 4.0);
  const m3 = Number(cfg.slotsM3 ?? 3.0);
  const m4 = Number(cfg.slotsM4 ?? 2.5);
  const m5 = Number(cfg.slotsM5 ?? 2.0);

  if (roll < t1) {
    const fox = SLOT_SYMBOLS[0];
    return { reels: [fox, fox, fox, fox], multiplier: m1, tierLabel: `ĐẠI JACKPOT TỨ QUÝ CỬU VĨ (1:${m1})` };
  }
  if (roll < t2) {
    const jade = SLOT_SYMBOLS[1];
    return { reels: [jade, jade, jade, jade], multiplier: m2, tierLabel: `TỨ QUÝ LINH THẠCH (1:${m2})` };
  }
  if (roll < t3) {
    const midSym = rng() < 0.5 ? SLOT_SYMBOLS[2] : SLOT_SYMBOLS[3];
    return { reels: [midSym, midSym, midSym, midSym], multiplier: m3, tierLabel: `TỨ QUÝ ${midSym.label.toUpperCase()} (1:${m3})` };
  }
  if (roll < t4) {
    const [mainSym, filler] = pickDistinctSymbols(2, rng);
    return { reels: shuffleArr([mainSym, mainSym, mainSym, filler], rng), multiplier: m4, tierLabel: `TAM LIÊN HỢP BẢO (1:${m4})` };
  }
  if (roll < t5) {
    const [symA, symB] = pickDistinctSymbols(2, rng);
    return { reels: shuffleArr([symA, symA, symB, symB], rng), multiplier: m5, tierLabel: `SONG ĐÔI CÁT TƯỜNG (1:${m5})` };
  }
  const [s1, s2, s3, s4] = pickDistinctSymbols(4, rng);
  return {
    reels: rng() < 0.45 ? shuffleArr([s1, s1, s2, s3], rng) : [s1, s2, s3, s4],
    multiplier: 0,
    tierLabel: 'Chưa Trúng Thưởng',
  };
}

// =========================================================================
// 2. /slots (4 Ô Quay • Jackpot Tối Đa 1:5)
// =========================================================================
export async function playSlots(userId, rawBet, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  const preBet = validateRawBetFormat(rawBet);
  if (!preBet.ok) return { success: false, status: preBet.status, error: preBet.error, message: preBet.message };
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Cơ sở dữ liệu chưa sẵn sàng.' };

  const rng = typeof options.rng === 'function' ? options.rng : Math.random;

  return withMinigameLock(cleanId, async () => {
    const { user } = await ensureUserInitialized(cleanId, {
      username: options.username,
      fallbackUsername: options.fallbackUsername,
      avatarUrl: options.avatarUrl,
    });
    if (!user) return minigameSessionError(500, 'USER_INIT_FAILED', 'Không thể khởi tạo hồ sơ.');

    const check = validateBetAndCooldown(cleanId, rawBet, user.linh_thach, options);
    if (!check.ok) return minigameSessionError(check.status, check.error, check.message);

    const debitRes = await adjustUserLinhThachAtomic(cleanId, -check.bet);
    if (!debitRes.ok) {
      return {
        success: false,
        status: debitRes.error === 'INSUFFICIENT_LT' ? 400 : 500,
        error: debitRes.error === 'INSUFFICIENT_LT' ? 'INSUFFICIENT_LINH_THACH' : (debitRes.error || 'LEDGER_UPDATE_FAILED'),
        message: debitRes.error === 'INSUFFICIENT_LT' ? 'Ví Linh Thạch không đủ!' : 'Không thể cập nhật Linh Thạch lúc này.',
      };
    }
    recordLastPlay(cleanId);
    const afterDebitBal = debitRes.newBalance !== null ? Number(debitRes.newBalance) : Math.max(0, check.bal - check.bet);

    const roll = rng();
    const { reels, multiplier, tierLabel } = evaluateSlotsOutcome(roll, rng);

    const won = multiplier > 0;
    const payout = won ? Math.round(check.bet * multiplier) : 0;
    const netDelta = payout - check.bet;

    let actualBal = afterDebitBal;
    if (payout > 0) {
      let creditRes = await adjustUserLinhThachAtomic(cleanId, payout);
      if (!creditRes.ok) {
        creditRes = await adjustUserLinhThachAtomic(cleanId, payout);
      }
      if (!creditRes.ok) {
        console.error(`[Minigame/Slots] Payout credit failed after debit for uid=${cleanId}, bet=${check.bet}, payout=${payout}:`, creditRes.error);
        await adjustUserLinhThachAtomic(cleanId, check.bet).catch((rbErr) => {
          console.error(`[Minigame/Slots] Stake refund failed for uid=${cleanId}:`, rbErr?.message || rbErr);
        });
        return {
          success: false,
          status: 500,
          error: creditRes.error || 'LEDGER_PAYOUT_FAILED',
          message: 'Không thể cộng thưởng Linh Thạch lúc này — tiền cược đã được hoàn trả an toàn.',
        };
      }
      actualBal = creditRes.newBalance !== null ? Number(creditRes.newBalance) : Math.max(0, afterDebitBal + payout);
    }
    await trackQuestActivity(cleanId, { minigameDelta: 1 });

    const spinGif = minigameEmoji('slot_spin', `${em('su_gacha_dice')}`);
    const reelIcons = reels.map((s) => slotIcon(s.id));
    const reelBar = reelIcons.join('  |  ');
    const lt = em('su_linhthach');

    const makeRevealFrame = (revealedCount) => {
      const cells = reelIcons.map((ic, idx) => (idx < revealedCount ? ic : spinGif));
      const statusText = revealedCount === 0
        ? '*Cả 4 cuộn bảo vật đang xoay nhanh...*'
        : `*Đã khóa ô #${revealedCount}/4 — các cuộn còn lại đang dừng dần...*`;
      return {
        title: `${spinGif} MÁY QUAY TỨ BẢO TIÊN GIỚI (${revealedCount}/4 Ô)...`,
        description: [
          `**[ ${cells.join('  |  ')} ]**`,
          `• **Tu Sĩ:** **${user.username}** • **Đặt Cược:** **${check.bet.toLocaleString('vi-VN')}** ${lt}`,
          `• ${statusText}`,
        ].join('\n'),
        color: '#a855f7',
      };
    };

    const revealFrames = [
      makeRevealFrame(0),
      makeRevealFrame(1),
      makeRevealFrame(2),
      makeRevealFrame(3),
    ];

    return {
      success: true,
      game: 'slots',
      bet: check.bet,
      won,
      multiplier,
      tier_label: tierLabel,
      reels: reels.map((r) => r.id),
      payout,
      net_delta: netDelta,
      linh_thach: actualBal,
      spin_embed: revealFrames[0],
      frame_1_embed: revealFrames[1],
      frame_2_embed: revealFrames[2],
      frame_3_embed: revealFrames[3],
      reveal_frames: revealFrames,
      result_embed: {
        title: won
          ? `${minigameEmoji('slot_fox', `${em('cuu_vi_hong_ho')}`)} KẾT QUẢ TỨ BẢO — ${tierLabel}`
          : `${slotIcon(reels[0].id)} KẾT QUẢ TỨ BẢO — CHƯA MAY MẮN`,
        description: [
          `**[ ${reelBar} ]**`,
          `• **Tu Sĩ:** **${user.username}** • **Mức Cược:** **${check.bet.toLocaleString('vi-VN')}** ${lt}`,
          won
            ? `• **Thưởng Thắng (×${multiplier}):** **+${payout.toLocaleString('vi-VN')}** ${lt} *(Lãi ròng +${netDelta.toLocaleString('vi-VN')} LT)*`
            : `• **Khấu Trừ:** **-${check.bet.toLocaleString('vi-VN')}** ${lt}`,
          `• **Số Dư Hiện Tại:** **${actualBal.toLocaleString('vi-VN')}** ${lt}`,
        ].join('\n'),
        color: won ? (multiplier >= 4 ? '#f59e0b' : '#10b981') : '#f43f5e',
      },
    };
  });
}

// =========================================================================
// 3. /blackjack (Xì Dách Tiên Giới • Hit / Stand / Double • Trả thưởng 1:2)
// =========================================================================
function createBlackjackDeck(rng) {
  const deck = [];
  for (const suit of SUITS) {
    for (const r of RANKS) {
      deck.push({ rank: r.rank, suit, val: r.val, label: `${r.rank}${suit}` });
    }
  }
  return shuffleArr(deck, rng);
}

function handValue(cards) {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    total += c.val;
    if (c.rank === 'A') aces += 1;
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }
  return total;
}

function formatCardToken(card) {
  return `**${card.rank}**${card.suit}`;
}

function formatHand(cards, hideSecond = false) {
  if (hideSecond && cards.length >= 2) {
    const back = minigameEmoji('card_back', '[?]');
    return `${formatCardToken(cards[0])}  ${back}`;
  }
  return cards.map(formatCardToken).join('  ');
}

function drawBiasedCard(deck, rng, biasMode = 'normal') {
  if (deck.length === 0) return { rank: '7', suit: `${uiEm('ui_suit_spade')}`, val: 7, label: `7${uiEm('ui_suit_spade')}` };
  const cfg = getRuntimeConfig('minigames');
  const dealerBias = Number(cfg.blackjackDealerStrongBias ?? 0.02);
  const playerBias = Number(cfg.blackjackPlayerStiffBias ?? 0.02);
  if (biasMode === 'dealer_strong' && rng() < dealerBias) {
    const idx = deck.findIndex((c) => c.val >= 9);
    if (idx !== -1) return deck.splice(idx, 1)[0];
  }
  if (biasMode === 'player_stiff' && rng() < playerBias) {
    const idx = deck.findIndex((c) => c.val >= 4 && c.val <= 7);
    if (idx !== -1) return deck.splice(idx, 1)[0];
  }
  return deck.shift();
}

function resolveDealerDraw(session) {
  const rng = session.rng || Math.random;
  while (handValue(session.dealerHand) < 17) {
    const cur = handValue(session.dealerHand);
    const mode = cur >= 7 && cur <= 11 ? 'dealer_strong' : 'normal';
    session.dealerHand.push(drawBiasedCard(session.deck, rng, mode));
  }
}

function settleBlackjackOutcome(playerHand, dealerHand, bet, isDouble = false) {
  const pScore = handValue(playerHand);
  const dScore = handValue(dealerHand);
  const effectiveBet = isDouble ? bet * 2 : bet;
  const winMult = Number(getRuntimeConfig('minigames').blackjackWinMult ?? 2.0);

  if (pScore > 21) {
    return { status: 'bust', won: false, push: false, payout: 0, netDelta: -effectiveBet, pScore, dScore };
  }
  if (dScore > 21 || pScore > dScore) {
    const payout = Math.round(effectiveBet * winMult);
    return { status: 'win', won: true, push: false, payout, netDelta: payout - effectiveBet, pScore, dScore };
  }
  if (pScore === dScore) {
    // Push refunds stake cleanly, keeping netDelta 0
    return { status: 'push', won: false, push: true, payout: effectiveBet, netDelta: 0, pScore, dScore };
  }
  return { status: 'lose', won: false, push: false, payout: 0, netDelta: -effectiveBet, pScore, dScore };
}

function buildBlackjackEmbed(session, username, balance, settled = null) {
  const lt = em('su_linhthach');
  const dealGif = minigameEmoji('card_deal', `${em('su_gacha_dice')}`);
  const winIcon = minigameEmoji('card_win', `${em('su_winner_trophy')}`);
  const bustIcon = minigameEmoji('card_bust', `${em('su_crit_boom')}`);

  if (!settled) {
    const pScore = handValue(session.playerHand);
    return {
      title: `${dealGif} XÌ DÁCH TIÊN GIỚI — ĐANG CHIA BÀI`,
      description: [
        `• **Tu Sĩ:** **${username}** (${formatHand(session.playerHand)}) → **${pScore} Điểm**`,
        `• **Nhà Cái:** ${formatHand(session.dealerHand, true)} *(1 lá úp)*`,
        `• **Cược Hiện Tại:** **${session.bet.toLocaleString('vi-VN')}** ${lt} • **Trả thưởng:** \`1:2\``,
        `• Chọn **Rút Bài (Hit)**, **Dừng (Stand)** hoặc **Nhân Đôi (Double)** ở nút phía dưới.`,
      ].join('\n'),
      color: '#6366f1',
    };
  }

  const headIcon = settled.won ? winIcon : bustIcon;
  const headerTxt = settled.status === 'bust'
    ? 'QUẮC BÀI (> 21 ĐIỂM)'
    : settled.status === 'win'
      ? (settled.pScore === 21 && session.playerHand.length === 2 ? 'XÌ DÁCH HOÀN HẢO (1:2)!' : 'CHIẾN THẮNG NHÀ CÁI (1:2)!')
      : settled.status === 'push'
        ? 'HÒA ĐIỂM — HOÀN CƯỢC'
        : 'NHÀ CÁI THẮNG';

  return {
    title: `${headIcon} XÌ DÁCH — ${headerTxt}`,
    description: [
      `• **Bài Của Bạn:** ${formatHand(session.playerHand)} → **${settled.pScore} Điểm**`,
      `• **Bài Nhà Cái:** ${formatHand(session.dealerHand, false)} → **${settled.dScore} Điểm**`,
      settled.won
        ? `• **Nhận Thưởng:** **+${settled.payout.toLocaleString('vi-VN')}** ${lt}`
        : settled.push
          ? `• **Hoàn Cược:** **+${settled.payout.toLocaleString('vi-VN')}** ${lt}`
          : `• **Thất Bại:** **-${(session.bet).toLocaleString('vi-VN')}** ${lt}`,
      `• **Số Dư Hiện Tại:** **${balance.toLocaleString('vi-VN')}** ${lt}`,
    ].join('\n'),
    color: settled.won ? '#10b981' : settled.push ? '#f59e0b' : '#f43f5e',
  };
}

function minigameSessionError(status, error, message) {
  const title = `${uiEm('ui_warn')} KHÔNG THỂ TIẾP TỤC VÁN CHƠI`;
  return {
    success: false,
    status,
    error,
    title,
    description: message,
    message,
    embed: {
      title,
      description: message,
      color: '#ef4444',
    },
  };
}

function parseCrashAutoCashoutInput(explicitAutoInput, ladder = CRASH_LADDER) {
  const cleaned = String(explicitAutoInput ?? '')
    .trim()
    .replace(/^\{[\w.]+\}$/, '')
    .replace(/[x×]$/i, '')
    .replace(/,/g, '.')
    .trim();
  if (!cleaned) {
    return { ok: true, hasTarget: false, target: 0 };
  }
  const minTarget = Number(ladder[1] ?? 1.35);
  const maxTarget = Number(ladder[ladder.length - 1] ?? 5.00);
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(cleaned)) {
    return {
      ok: false,
      error: 'INVALID_AUTO_CASHOUT',
      message: `Mốc rút tự động (\`muc_rut\`) không hợp lệ! Vui lòng nhập số từ **${minTarget.toFixed(2)}** đến **${maxTarget.toFixed(2)}** (hoặc để trống).`,
    };
  }
  const val = Number(cleaned);
  if (!Number.isFinite(val) || val < minTarget || val > maxTarget) {
    return {
      ok: false,
      error: 'INVALID_AUTO_CASHOUT',
      message: `Mốc rút tự động (\`muc_rut\`) phải nằm trong khoảng **${minTarget.toFixed(2)}×** đến **${maxTarget.toFixed(2)}×**!`,
    };
  }
  return { ok: true, hasTarget: true, target: val };
}

export async function startBlackjack(userId, rawBet, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return minigameSessionError(400, 'INVALID_USER_ID', 'ID người dùng không hợp lệ.');
  if (!isNullOrEmptyBet(rawBet)) {
    const preBet = validateRawBetFormat(rawBet);
    if (!preBet.ok) return minigameSessionError(preBet.status, preBet.error, preBet.message);
  }
  if (!supabase) return minigameSessionError(503, 'DB_UNAVAILABLE', 'Cơ sở dữ liệu chưa sẵn sàng.');

  const rng = typeof options.rng === 'function' ? options.rng : Math.random;

  return withMinigameLock(cleanId, async () => {
    const existingSession = activeBlackjackSessions.get(cleanId);
    if (existingSession) {
      if (existingSession.finished) {
        activeBlackjackSessions.delete(cleanId);
      } else if (Date.now() - Number(existingSession.createdAt || 0) > MINIGAME_SESSION_TTL_MS) {
        const refundBet = Math.max(0, Math.floor(Number(existingSession.bet || 0)));
        if (refundBet > 0) {
          await adjustUserLinhThachAtomic(cleanId, refundBet).catch(() => null);
        }
        existingSession.finished = true;
        activeBlackjackSessions.delete(cleanId);
      } else {
        const { user: curUser } = await ensureUserInitialized(cleanId, {
          username: options.username,
          fallbackUsername: options.fallbackUsername,
          avatarUrl: options.avatarUrl,
        });
        const curBal = Number(curUser?.linh_thach || 0);
        const pScore = handValue(existingSession.playerHand);
        return {
          success: true,
          reused_active_session: true,
          game: 'blackjack',
          session_id: existingSession.sessionId,
          finished: false,
          bet: existingSession.bet,
          player_score: pScore,
          player_hand: existingSession.playerHand.map((c) => c.label),
          dealer_visible: existingSession.dealerHand[0].label,
          can_double: existingSession.playerHand.length === 2 && curBal >= existingSession.bet,
          linh_thach: curBal,
          embed: buildBlackjackEmbed(existingSession, existingSession.username || curUser?.username, curBal, null),
        };
      }
    }

    const { user } = await ensureUserInitialized(cleanId, {
      username: options.username,
      fallbackUsername: options.fallbackUsername,
      avatarUrl: options.avatarUrl,
    });
    if (!user) return minigameSessionError(500, 'USER_INIT_FAILED', 'Không thể khởi tạo hồ sơ.');

    const check = validateBetAndCooldown(cleanId, rawBet, user.linh_thach, options);
    if (!check.ok) return minigameSessionError(check.status, check.error, check.message);

    const afterBetBal = check.bal - check.bet;
    const deck = createBlackjackDeck(rng);
    const dealerHand = [drawBiasedCard(deck, rng, 'dealer_strong'), drawBiasedCard(deck, rng, 'dealer_strong')];
    const playerHand = [drawBiasedCard(deck, rng, 'player_stiff'), drawBiasedCard(deck, rng, 'normal')];

    const sessionId = crypto.randomBytes(6).toString('hex');
    const session = {
      sessionId,
      userId: cleanId,
      username: user.username,
      bet: check.bet,
      deck,
      playerHand,
      dealerHand,
      finished: false,
      rng,
      createdAt: Date.now(),
    };

    const initScore = handValue(playerHand);
    if (initScore === 21) {
      resolveDealerDraw(session);
      const settled = settleBlackjackOutcome(playerHand, session.dealerHand, check.bet, false);
      const netInit = settled.payout - check.bet;
      const ltRes = netInit !== 0 ? await adjustUserLinhThachAtomic(cleanId, netInit) : { ok: true, newBalance: check.bal };
      if (!ltRes.ok) {
        return minigameSessionError(
          ltRes.error === 'INSUFFICIENT_LT' ? 400 : 500,
          ltRes.error === 'INSUFFICIENT_LT' ? 'INSUFFICIENT_LINH_THACH' : (ltRes.error || 'LEDGER_UPDATE_FAILED'),
          'Không thể cập nhật Linh Thạch cho ván Xì Dách.',
        );
      }
      lastPlayMap.set(cleanId, Date.now());
      const finalBal = ltRes.newBalance !== null ? Number(ltRes.newBalance) : (afterBetBal + settled.payout);
      session.finished = true;
      await trackQuestActivity(cleanId, { minigameDelta: 1 });
      return {
        success: true,
        game: 'blackjack',
        session_id: sessionId,
        finished: true,
        ...settled,
        bet: check.bet,
        linh_thach: finalBal,
        embed: buildBlackjackEmbed(session, user.username, finalBal, settled),
      };
    }

    const betRes = await adjustUserLinhThachAtomic(cleanId, -check.bet);
    if (!betRes.ok) {
      return minigameSessionError(
        betRes.error === 'INSUFFICIENT_LT' ? 400 : 500,
        betRes.error === 'INSUFFICIENT_LT' ? 'INSUFFICIENT_LINH_THACH' : (betRes.error || 'LEDGER_UPDATE_FAILED'),
        betRes.error === 'INSUFFICIENT_LT' ? 'Ví Linh Thạch không đủ!' : 'Không thể trừ cược Linh Thạch.',
      );
    }
    lastPlayMap.set(cleanId, Date.now());
    const updatedAfterBetBal = betRes.newBalance !== null ? Number(betRes.newBalance) : afterBetBal;
    activeBlackjackSessions.set(cleanId, session);
    await trackQuestActivity(cleanId, { minigameDelta: 1 });

    return {
      success: true,
      game: 'blackjack',
      session_id: sessionId,
      finished: false,
      bet: check.bet,
      player_score: initScore,
      player_hand: playerHand.map((c) => c.label),
      dealer_visible: dealerHand[0].label,
      can_double: updatedAfterBetBal >= check.bet,
      linh_thach: updatedAfterBetBal,
      embed: buildBlackjackEmbed(session, user.username, updatedAfterBetBal, null),
    };
  });
}

export async function blackjackAction(userId, rawAction = 'hit', options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return minigameSessionError(400, 'INVALID_USER_ID', 'ID người dùng không hợp lệ.');
  if (!supabase) return minigameSessionError(503, 'DB_UNAVAILABLE', 'Cơ sở dữ liệu chưa sẵn sàng.');

  return withMinigameLock(cleanId, async () => {
    const session = activeBlackjackSessions.get(cleanId);
    if (!session || session.finished) {
      return minigameSessionError(
        404,
        'NO_ACTIVE_BLACKJACK',
        'Bạn chưa có ván Xì Dách nào đang mở. Hãy dùng `/blackjack cuoc:<số LT>` để mở bàn mới!',
      );
    }

    const { user } = await ensureUserInitialized(cleanId);
    const curBal = Number(user?.linh_thach || 0);
    const act = String(rawAction || 'stand').trim().toLowerCase();
    const rng = options.rng || session.rng || Math.random;

    if (act === 'double') {
      if (session.playerHand.length !== 2) {
        return minigameSessionError(400, 'DOUBLE_NOT_ALLOWED', 'Chỉ được Nhân Đôi ở 2 lá bài đầu!');
      }
      if (curBal < session.bet) {
        return minigameSessionError(400, 'INSUFFICIENT_LINH_THACH', 'Không đủ Linh Thạch để Nhân Đôi cược!');
      }
      const doubleCost = session.bet;
      const dblRes = await adjustUserLinhThachAtomic(cleanId, -doubleCost);
      if (!dblRes.ok) {
        return minigameSessionError(
          dblRes.error === 'INSUFFICIENT_LT' ? 400 : 500,
          dblRes.error === 'INSUFFICIENT_LT' ? 'INSUFFICIENT_LINH_THACH' : (dblRes.error || 'LEDGER_UPDATE_FAILED'),
          'Không đủ Linh Thạch để Nhân Đôi cược!',
        );
      }
      const nextBalAfterDouble = dblRes.newBalance !== null ? Number(dblRes.newBalance) : (curBal - doubleCost);
      session.bet *= 2;
      session.playerHand.push(drawBiasedCard(session.deck, rng, 'player_stiff'));
      if (handValue(session.playerHand) <= 21) {
        resolveDealerDraw(session);
      }
      const settled = settleBlackjackOutcome(session.playerHand, session.dealerHand, session.bet / 2, true);
      let finalBal = nextBalAfterDouble;
      if (settled.payout > 0) {
        const payRes = await adjustUserLinhThachAtomic(cleanId, settled.payout);
        if (!payRes.ok) {
          await adjustUserLinhThachAtomic(cleanId, doubleCost).catch(() => {});
          session.bet = doubleCost;
          session.playerHand.pop();
          return minigameSessionError(
            500,
            payRes.error || 'PAYOUT_FAILED',
            'Lỗi cộng thưởng Linh Thạch khi Nhân Đôi, cược Nhân Đôi đã được hoàn lại.',
          );
        }
        finalBal = payRes.newBalance !== null ? Number(payRes.newBalance) : (nextBalAfterDouble + settled.payout);
      }
      session.finished = true;
      activeBlackjackSessions.delete(cleanId);
      return {
        success: true,
        game: 'blackjack',
        session_id: session.sessionId,
        finished: true,
        ...settled,
        bet: session.bet,
        linh_thach: finalBal,
        embed: buildBlackjackEmbed(session, session.username, finalBal, settled),
      };
    }

    if (act === 'hit') {
      session.playerHand.push(drawBiasedCard(session.deck, rng, handValue(session.playerHand) >= 12 ? 'normal' : 'player_stiff'));
      const pScore = handValue(session.playerHand);
      if (pScore > 21) {
        const settled = settleBlackjackOutcome(session.playerHand, session.dealerHand, session.bet, false);
        session.finished = true;
        activeBlackjackSessions.delete(cleanId);
        return {
          success: true,
          game: 'blackjack',
          session_id: session.sessionId,
          finished: true,
          ...settled,
          bet: session.bet,
          linh_thach: curBal,
          embed: buildBlackjackEmbed(session, session.username, curBal, settled),
        };
      }
      if (pScore === 21) {
        resolveDealerDraw(session);
        const settled = settleBlackjackOutcome(session.playerHand, session.dealerHand, session.bet, false);
        let finalBal = curBal;
        if (settled.payout > 0) {
          const payRes = await adjustUserLinhThachAtomic(cleanId, settled.payout);
          if (!payRes.ok) {
            session.playerHand.pop();
            return minigameSessionError(500, payRes.error || 'PAYOUT_FAILED', 'Lỗi cộng thưởng Linh Thạch, vui lòng thử lại.');
          }
          finalBal = payRes.newBalance !== null ? Number(payRes.newBalance) : (curBal + settled.payout);
        }
        session.finished = true;
        activeBlackjackSessions.delete(cleanId);
        return {
          success: true,
          game: 'blackjack',
          session_id: session.sessionId,
          finished: true,
          ...settled,
          bet: session.bet,
          linh_thach: finalBal,
          embed: buildBlackjackEmbed(session, session.username, finalBal, settled),
        };
      }
      return {
        success: true,
        game: 'blackjack',
        session_id: session.sessionId,
        finished: false,
        bet: session.bet,
        player_score: pScore,
        player_hand: session.playerHand.map((c) => c.label),
        dealer_visible: session.dealerHand[0].label,
        can_double: false,
        linh_thach: curBal,
        embed: buildBlackjackEmbed(session, session.username, curBal, null),
      };
    }

    // stand
    resolveDealerDraw(session);
    const settled = settleBlackjackOutcome(session.playerHand, session.dealerHand, session.bet, false);
    let finalBal = curBal;
    if (settled.payout > 0) {
      const payRes = await adjustUserLinhThachAtomic(cleanId, settled.payout);
      if (!payRes.ok) {
        return minigameSessionError(500, payRes.error || 'PAYOUT_FAILED', 'Lỗi cộng thưởng Linh Thạch, vui lòng thử lại.');
      }
      finalBal = payRes.newBalance !== null ? Number(payRes.newBalance) : (curBal + settled.payout);
    }
    session.finished = true;
    activeBlackjackSessions.delete(cleanId);
    return {
      success: true,
      game: 'blackjack',
      session_id: session.sessionId,
      finished: true,
      ...settled,
      bet: session.bet,
      linh_thach: finalBal,
      embed: buildBlackjackEmbed(session, session.username, finalBal, settled),
    };
  });
}

// =========================================================================
// 4. /crash (Phi Kiếm Độ Kiếp • Thang hệ số 1.00x -> 5.00x)
// =========================================================================
function sampleMaxSurvivableStepIndex(rng) {
  const cfg = getRuntimeConfig('minigames');
  const ladder = Array.isArray(cfg.crashLadder) && cfg.crashLadder.length > 0 ? cfg.crashLadder : CRASH_LADDER;
  const probs = Array.isArray(cfg.crashStepReachProb) && cfg.crashStepReachProb.length > 0 ? cfg.crashStepReachProb : CRASH_STEP_REACH_PROB;
  const r = rng();
  for (let idx = ladder.length - 1; idx >= 1; idx -= 1) {
    if (r < (probs[idx] ?? 0)) return idx;
  }
  return 0;
}

function buildCrashEmbed(session, username, balance, stateTag = 'flying') {
  const lt = em('su_linhthach');
  const flyGif = minigameEmoji('crash_fly', '[Bay]');
  const boomGif = minigameEmoji('crash_boom', `${em('su_crit_boom')}`);
  const winIcon = minigameEmoji('crash_cashout', `${uiEm('ui_coin_gold')}`);
  const ladder = session.ladder || getRuntimeConfig('minigames').crashLadder || CRASH_LADDER;

  const curMult = ladder[session.stepIndex];
  const nextMult = ladder[session.stepIndex + 1] || null;
  const curPayout = Math.round(session.bet * curMult);

  if (stateTag === 'boom') {
    const failMult = ladder[Math.min(ladder.length - 1, session.stepIndex + 1)];
    return {
      title: `${boomGif} THIÊN LÔI ĐÁNH NỔ PHI KIẾM TẠI ${failMult.toFixed(2)}×!`,
      description: [
        `• **Tu Sĩ:** **${username}** • **Đặt Cược:** **${session.bet.toLocaleString('vi-VN')}** ${lt}`,
        `• ${boomGif} *Phi kiếm đã tan vỡ trước khi kịp thu hồi!*`,
        `• **Số Dư Hiện Tại:** **${balance.toLocaleString('vi-VN')}** ${lt}`,
      ].join('\n'),
      color: '#f43f5e',
    };
  }

  if (stateTag === 'cashout') {
    return {
      title: `${winIcon} ĐỘ KIẾP THÀNH CÔNG — RÚT TẠI ${curMult.toFixed(2)}×!`,
      description: [
        `• **Tu Sĩ:** **${username}** • **Đặt Cược:** **${session.bet.toLocaleString('vi-VN')}** ${lt}`,
        `• **Nhận Thưởng (×${curMult.toFixed(2)}):** **+${curPayout.toLocaleString('vi-VN')}** ${lt}`,
        `• **Số Dư Hiện Tại:** **${balance.toLocaleString('vi-VN')}** ${lt}`,
      ].join('\n'),
      color: '#10b981',
    };
  }

  return {
    title: `${flyGif} PHI KIẾM ĐỘ KIẾP ĐANG BAY — ${curMult.toFixed(2)}×`,
    description: [
      `• **Tu Sĩ:** **${username}** • **Đặt Cược:** **${session.bet.toLocaleString('vi-VN')}** ${lt}`,
      `• **Hệ Số Hiện Tại:** \`${curMult.toFixed(2)}×\` → **Có thể rút ngay:** **${curPayout.toLocaleString('vi-VN')}** ${lt}`,
      nextMult ? `• **Bậc Kế Tiếp:** \`${nextMult.toFixed(2)}×\` *(+nút **Bay Tiếp** hoặc **Rút Linh Thạch**)*` : `• **ĐÃ ĐẠT ĐỈNH TỐI ĐA ${curMult.toFixed(2)}×!**`,
    ].join('\n'),
    color: '#06b6d4',
  };
}

export async function crashGame(userId, rawActionOrBet, rawExtra = null, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return minigameSessionError(400, 'INVALID_USER_ID', 'ID người dùng không hợp lệ.');
  const actStr = String(rawActionOrBet || '').trim().toLowerCase();
  const isButtonAction = actStr === 'step' || actStr === 'cashout';
  const rawBetInput = actStr === 'start' ? (options.bet ?? rawExtra) : rawActionOrBet;
  if (!isButtonAction && !isNullOrEmptyBet(rawBetInput)) {
    const preBet = validateRawBetFormat(rawBetInput);
    if (!preBet.ok) return minigameSessionError(preBet.status, preBet.error, preBet.message);
  }
  const preCfg = getRuntimeConfig('minigames');
  const preLadder = Array.isArray(preCfg.crashLadder) && preCfg.crashLadder.length > 0 ? preCfg.crashLadder : CRASH_LADDER;
  if (!isButtonAction) {
    const preAutoCheck = parseCrashAutoCashoutInput(options.autoCashout ?? (actStr === 'start' ? '' : rawExtra), preLadder);
    if (!preAutoCheck.ok) {
      return minigameSessionError(400, preAutoCheck.error, preAutoCheck.message);
    }
  }
  if (!supabase) return minigameSessionError(503, 'DB_UNAVAILABLE', 'Cơ sở dữ liệu chưa sẵn sàng.');
  const rng = typeof options.rng === 'function' ? options.rng : Math.random;

  return withMinigameLock(cleanId, async () => {
    const { user } = await ensureUserInitialized(cleanId, {
      username: options.username,
      fallbackUsername: options.fallbackUsername,
      avatarUrl: options.avatarUrl,
    });
    if (!user) return minigameSessionError(500, 'USER_INIT_FAILED', 'Không thể khởi tạo hồ sơ.');

    if (isButtonAction) {
      const session = activeCrashSessions.get(cleanId);
      if (!session || session.finished) {
        return minigameSessionError(
          404,
          'NO_ACTIVE_CRASH',
          'Bạn chưa có ván Phi Kiếm Độ Kiếp nào đang bay. Hãy dùng `/crash cuoc:<số LT>` để khởi động!',
        );
      }

      const curBal = Number(user.linh_thach || 0);
      const ladder = session.ladder || getRuntimeConfig('minigames').crashLadder || CRASH_LADDER;
      if (actStr === 'cashout') {
        const curMult = ladder[session.stepIndex];
        const payout = Math.round(session.bet * curMult);
        let finalBal = curBal;
        if (payout > 0) {
          const payRes = await adjustUserLinhThachAtomic(cleanId, payout);
          if (!payRes.ok) {
            return minigameSessionError(
              500,
              payRes.error || 'PAYOUT_FAILED',
              'Lỗi cộng thưởng Linh Thạch khi rút Phi Kiếm, vui lòng thử lại.',
            );
          }
          finalBal = payRes.newBalance !== null ? Number(payRes.newBalance) : (curBal + payout);
        }
        session.finished = true;
        activeCrashSessions.delete(cleanId);
        return {
          success: true,
          game: 'crash',
          session_id: session.sessionId,
          finished: true,
          crashed: false,
          multiplier: curMult,
          payout,
          net_delta: payout - session.bet,
          linh_thach: finalBal,
          embed: buildCrashEmbed(session, session.username, finalBal, 'cashout'),
        };
      }

      // actStr === 'step': climb 1 step
      const nextIdx = session.stepIndex + 1;
      if (nextIdx > session.maxSurvivableStep || nextIdx >= ladder.length) {
        session.finished = true;
        activeCrashSessions.delete(cleanId);
        return {
          success: true,
          game: 'crash',
          session_id: session.sessionId,
          finished: true,
          crashed: true,
          multiplier: 0,
          payout: 0,
          net_delta: -session.bet,
          linh_thach: curBal,
          embed: buildCrashEmbed(session, session.username, curBal, 'boom'),
        };
      }

      session.stepIndex = nextIdx;
      const curMult = ladder[nextIdx];
      // Auto cashout cleanly if reached top step
      if (nextIdx === ladder.length - 1) {
        const payout = Math.round(session.bet * curMult);
        let finalBal = curBal;
        if (payout > 0) {
          const payRes = await adjustUserLinhThachAtomic(cleanId, payout);
          if (!payRes.ok) {
            session.stepIndex = nextIdx - 1;
            return minigameSessionError(
              500,
              payRes.error || 'PAYOUT_FAILED',
              'Lỗi cộng thưởng Linh Thạch khi đạt đỉnh Phi Kiếm, vui lòng thử lại.',
            );
          }
          finalBal = payRes.newBalance !== null ? Number(payRes.newBalance) : (curBal + payout);
        }
        session.finished = true;
        activeCrashSessions.delete(cleanId);
        return {
          success: true,
          game: 'crash',
          session_id: session.sessionId,
          finished: true,
          crashed: false,
          multiplier: curMult,
          payout,
          net_delta: payout - session.bet,
          linh_thach: finalBal,
          embed: buildCrashEmbed(session, session.username, finalBal, 'cashout'),
        };
      }

      return {
        success: true,
        game: 'crash',
        session_id: session.sessionId,
        finished: false,
        crashed: false,
        step_index: nextIdx,
        multiplier: curMult,
        potential_payout: Math.round(session.bet * curMult),
        linh_thach: curBal,
        embed: buildCrashEmbed(session, session.username, curBal, 'flying'),
      };
    }

    // Start new Crash session (reuse active unfinished session first)
    const existingCrash = activeCrashSessions.get(cleanId);
    if (existingCrash) {
      if (existingCrash.finished) {
        activeCrashSessions.delete(cleanId);
      } else if (Date.now() - Number(existingCrash.createdAt || 0) > MINIGAME_SESSION_TTL_MS) {
        const refundBet = Math.max(0, Math.floor(Number(existingCrash.bet || 0)));
        if (refundBet > 0) {
          const refRes = await adjustUserLinhThachAtomic(cleanId, refundBet).catch(() => null);
          if (refRes?.ok) {
            user.linh_thach = refRes.newBalance !== null ? Number(refRes.newBalance) : (Number(user.linh_thach || 0) + refundBet);
          }
        }
        existingCrash.finished = true;
        activeCrashSessions.delete(cleanId);
      } else {
        const curBal = Number(user.linh_thach || 0);
        const curLadder = existingCrash.ladder || getRuntimeConfig('minigames').crashLadder || CRASH_LADDER;
        const curMult = curLadder[existingCrash.stepIndex];
        return {
          success: true,
          reused_active_session: true,
          game: 'crash',
          session_id: existingCrash.sessionId,
          finished: false,
          crashed: false,
          step_index: existingCrash.stepIndex,
          multiplier: curMult,
          potential_payout: Math.round(existingCrash.bet * curMult),
          linh_thach: curBal,
          embed: buildCrashEmbed(existingCrash, existingCrash.username || user.username, curBal, 'flying'),
        };
      }
    }

    const rawBet = rawBetInput;
    const check = validateBetAndCooldown(cleanId, rawBet, user.linh_thach, options);
    if (!check.ok) return minigameSessionError(check.status, check.error, check.message);

    const cfg = getRuntimeConfig('minigames');
    const ladder = Array.isArray(cfg.crashLadder) && cfg.crashLadder.length > 0 ? [...cfg.crashLadder] : [...CRASH_LADDER];

    // If auto-cashout multiplier is supplied (e.g. muc_rut: 2.0) — validate BEFORE deducting -check.bet
    const rawAutoTarget = options.autoCashout ?? (actStr === 'start' ? 0 : rawExtra) ?? 0;
    const autoParsed = parseCrashAutoCashoutInput(
      options.autoCashout ?? (actStr === 'start' ? '' : rawExtra ?? (rawAutoTarget || '')),
      ladder,
    );
    if (!autoParsed.ok) {
      return minigameSessionError(400, autoParsed.error, autoParsed.message);
    }
    const autoTarget = autoParsed.hasTarget ? autoParsed.target : 0;

    const maxStep = sampleMaxSurvivableStepIndex(rng);
    const sessionId = crypto.randomBytes(6).toString('hex');
    const session = {
      sessionId,
      userId: cleanId,
      username: user.username,
      bet: check.bet,
      ladder,
      stepIndex: 0,
      maxSurvivableStep: maxStep,
      finished: false,
      createdAt: Date.now(),
    };

    const betRes = await adjustUserLinhThachAtomic(cleanId, -check.bet);
    if (!betRes.ok) {
      return minigameSessionError(
        betRes.error === 'INSUFFICIENT_LT' ? 400 : 500,
        betRes.error === 'INSUFFICIENT_LT' ? 'INSUFFICIENT_LINH_THACH' : (betRes.error || 'LEDGER_UPDATE_FAILED'),
        betRes.error === 'INSUFFICIENT_LT' ? 'Ví Linh Thạch không đủ!' : 'Không thể trừ cược Linh Thạch.',
      );
    }
    lastPlayMap.set(cleanId, Date.now());
    const afterBetBal = betRes.newBalance !== null ? Number(betRes.newBalance) : (check.bal - check.bet);
    await trackQuestActivity(cleanId, { minigameDelta: 1 });

    if (autoTarget >= (ladder[1] ?? 1.35)) {
      const targetIdx = ladder.findIndex((m) => m >= autoTarget);
      const desiredIdx = targetIdx === -1 ? ladder.length - 1 : targetIdx;
      const reached = maxStep >= desiredIdx;
      session.stepIndex = reached ? desiredIdx : maxStep;
      session.finished = true;
      const payout = reached ? Math.round(check.bet * ladder[desiredIdx]) : 0;
      let finalBal = afterBetBal;
      if (payout > 0) {
        const payRes = await adjustUserLinhThachAtomic(cleanId, payout);
        if (!payRes.ok) {
          await adjustUserLinhThachAtomic(cleanId, check.bet).catch(() => {});
          return minigameSessionError(
            500,
            payRes.error || 'PAYOUT_FAILED',
            'Lỗi cộng thưởng Linh Thạch cho Phi Kiếm, cược đã được hoàn lại.',
          );
        }
        finalBal = payRes.newBalance !== null ? Number(payRes.newBalance) : (afterBetBal + payout);
      }
      return {
        success: true,
        game: 'crash',
        session_id: sessionId,
        finished: true,
        crashed: !reached,
        multiplier: reached ? ladder[desiredIdx] : 0,
        payout,
        net_delta: payout - check.bet,
        linh_thach: finalBal,
        embed: buildCrashEmbed(session, user.username, finalBal, reached ? 'cashout' : 'boom'),
      };
    }

    activeCrashSessions.set(cleanId, session);
    return {
      success: true,
      game: 'crash',
      session_id: sessionId,
      finished: false,
      crashed: false,
      step_index: 0,
      multiplier: ladder[0] ?? 1.00,
      potential_payout: Math.round(check.bet * (ladder[0] ?? 1.00)),
      linh_thach: afterBetBal,
      embed: buildCrashEmbed(session, user.username, afterBetBal, 'flying'),
    };
  });
}
