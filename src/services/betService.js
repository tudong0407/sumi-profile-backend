import { supabase } from '../config/supabase.js';
import {
  BET_EPOCH_MS,
  BET_MIN_WAGER,
  BET_MAX_WAGER,
  BET_CASHOUT_FEE_RATE,
  BET_PAYOUT_MULTIPLIER,
  BET_BOT_FIGHTERS,
  BET_SHOP_ITEMS,
  BET_SHOP_BY_ID,
} from '../data/v19BetCatalog.js';
import { V19_CDN_BASE } from '../data/v19DungeonCatalog.js';
import { em, uiEm } from '../config/emojiHelper.js';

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
  return { epoch, startMs, endMs, remainingSec };
}

export function computeBetMatchup(epoch) {
  const rng = seededRand(epoch * 7919 + 131);
  const isMismatch = rng() < 0.05;
  const evenPool = BET_BOT_FIGHTERS.filter((b) => b.basePower < 50000);
  const bossPool = BET_BOT_FIGHTERS.filter((b) => b.basePower >= 50000);

  let botA;
  let botB;
  let winProbA = 0.5;

  if (isMismatch && bossPool.length > 0) {
    const boss = bossPool[Math.floor(rng() * bossPool.length)];
    const normal = evenPool[Math.floor(rng() * evenPool.length)];
    const bossOnA = rng() < 0.5;
    botA = bossOnA ? boss : normal;
    botB = bossOnA ? normal : boss;
    winProbA = bossOnA ? 0.88 : 0.12;
  } else {
    const idxA = Math.floor(rng() * evenPool.length);
    let idxB = Math.floor(rng() * evenPool.length);
    if (idxB === idxA) idxB = (idxA + 1) % evenPool.length;
    botA = evenPool[idxA];
    botB = evenPool[idxB];
    const diff = (botA.basePower - botB.basePower) / 100000;
    winProbA = Math.max(0.45, Math.min(0.55, 0.5 + diff));
  }

  const winnerSide = rng() < winProbA ? 'A' : 'B';
  const rounds = 4 + Math.floor(rng() * 5);

  return {
    epoch,
    isMismatch,
    modeLabel: isMismatch ? 'Kèo Lệch Cảnh Giới (5%)' : 'Kèo Cân Tài Cân Sức (95%)',
    botA,
    botB,
    winProbA: Math.round(winProbA * 100),
    winProbB: 100 - Math.round(winProbA * 100),
    winnerSide,
    winnerBot: winnerSide === 'A' ? botA : botB,
    rounds,
  };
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
  return getUserRow(uid);
}

async function settlePastWagers(userId) {
  const { epoch: currentEpoch } = getBetEpochInfo();
  const uid = String(userId);
  const wk = getIsoWeekKey();

  if (_memStore) {
    const pending = _memStore.wagers.filter((w) => w.user_id === uid && w.status === 'open' && w.round_id < currentEpoch);
    if (pending.length === 0) return [];
    const user = await getUserRow(uid);
    let chips = Number(user.bet_chips || 0);
    let streak = Number(user.bet_win_streak || 0);
    let weeklyProfit = Number(user.bet_weekly_profit || 0);
    const settledLogs = [];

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
    await updateUserRow(uid, { bet_chips: chips, bet_win_streak: streak, bet_weekly_profit: weeklyProfit, bet_weekly_key: wk });
    return settledLogs;
  }

  const { data: pending, error } = await supabase
    .from('bet_wagers')
    .select('id, round_id, side, amount, status')
    .eq('user_id', uid)
    .eq('status', 'open')
    .lt('round_id', currentEpoch)
    .order('round_id', { ascending: true });
  if (error || !pending || pending.length === 0) return [];

  const user = await getUserRow(uid);
  let chips = Number(user.bet_chips || 0);
  let streak = Number(user.bet_win_streak || 0);
  let weeklyProfit = Number(user.bet_weekly_profit || 0);
  const settledLogs = [];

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
    await supabase
      .from('bet_wagers')
      .update({ status: won ? 'won' : 'lost', payout })
      .eq('id', w.id);
    settledLogs.push({ epoch: w.round_id, side: w.side, winnerSide: match.winnerSide, amount: w.amount, won, payout });
  }

  await updateUserRow(uid, { bet_chips: chips, bet_win_streak: streak, bet_weekly_profit: weeklyProfit, bet_weekly_key: wk });
  return settledLogs;
}

export async function getBetHub(userId) {
  const settledLogs = await settlePastWagers(userId);
  const user = await getUserRow(userId);
  const { epoch, remainingSec } = getBetEpochInfo();
  const match = computeBetMatchup(epoch);
  const uid = String(userId);

  let currentWager = null;
  if (_memStore) {
    currentWager = _memStore.wagers.find((w) => w.user_id === uid && w.round_id === epoch) || null;
  } else {
    const { data } = await supabase
      .from('bet_wagers')
      .select('side, amount')
      .eq('user_id', uid)
      .eq('round_id', epoch)
      .maybeSingle();
    currentWager = data || null;
  }

  const mm = String(Math.floor(remainingSec / 60)).padStart(2, '0');
  const ss = String(remainingSec % 60).padStart(2, '0');
  const chipEm = em('bet_chip', em('su_coin'));

  const settledNote = settledLogs.length > 0
    ? `\n\n${uiEm('ui_sparkle')} **Kết quả phiên trước:** ${settledLogs.map((l) => (l.won ? `Thắng +${l.payout.toLocaleString('vi-VN')} Chip` : `Thua -${l.amount.toLocaleString('vi-VN')} Chip`)).join(' • ')}`
    : '';

  const wagerLine = currentWager
    ? `${uiEm('ui_check')} **Cược hiện tại:** Cửa **${currentWager.side}** • \`${currentWager.amount.toLocaleString('vi-VN')}\` ${chipEm}`
    : `${uiEm('ui_info')} Bạn chưa đặt cược phiên #${epoch}.`;

  const shopLines = BET_SHOP_ITEMS.slice(0, 5)
    .map((it) => `• ${it.icon} **${it.name}** — \`${it.chip_price.toLocaleString('vi-VN')}\` Chip *(tối đa ${it.daily_limit}/ngày)*`)
    .join('\n');

  return {
    success: true,
    epoch,
    remainingSec,
    user: {
      linh_thach: Number(user.linh_thach || 0),
      bet_chips: Number(user.bet_chips || 0),
      bet_win_streak: Number(user.bet_win_streak || 0),
      bet_weekly_profit: Number(user.bet_weekly_profit || 0),
    },
    currentWager,
    match,
    title: `${chipEm} Đấu Trường Cá Cược Huyền Vũ — Phiên #${epoch}`,
    description:
      `• **Số dư hiện có:** \`${Number(user.linh_thach || 0).toLocaleString('vi-VN')}\` LT • \`${Number(user.bet_chips || 0).toLocaleString('vi-VN')}\` ${chipEm} *(Chuỗi thắng: ${Number(user.bet_win_streak || 0)})*\n` +
      `• **Thời gian còn lại:** \`${mm}:${ss}\` • **${match.modeLabel}**\n\n` +
      `**Cặp Đấu Phiên #${epoch}:**\n` +
      `• **Cửa A:** ${match.botA.icon} **${match.botA.name}** *(${match.botA.realm} • ${match.botA.element} • ${match.winProbA}%)*\n` +
      `• **Cửa B:** ${match.botB.icon} **${match.botB.name}** *(${match.botB.realm} • ${match.botB.element} • ${match.winProbB}%)*\n\n` +
      `${wagerLine}${settledNote}\n\n` +
      `**Quầy Đổi Chip (-10% & Thẻ Thiện Cảm):**\n${shopLines}`,
    image_url: `${V19_CDN_BASE}/banner_bet_arena.webp`,
    shopItems: BET_SHOP_ITEMS,
  };
}

export async function convertBetChips(userId, direction, rawAmount) {
  await settlePastWagers(userId);
  const amount = Math.floor(Number(rawAmount || 0));
  if (!Number.isFinite(amount) || amount <= 0) {
    return { success: false, title: 'Số lượng không hợp lệ', description: 'Vui lòng nhập số lượng dương (> 0).' };
  }

  const user = await getUserRow(userId);
  const lt = Number(user.linh_thach || 0);
  const chips = Number(user.bet_chips || 0);
  const chipEm = em('bet_chip', em('su_coin'));

  if (direction === 'lt_to_chip') {
    if (lt < amount) {
      return { success: false, title: 'Không đủ Linh Thạch', description: `Bạn chỉ có \`${lt.toLocaleString('vi-VN')}\` LT.` };
    }
    const nextLt = lt - amount;
    const nextChips = chips + amount;
    await updateUserRow(userId, { linh_thach: nextLt, bet_chips: nextChips });
    return {
      success: true,
      linh_thach: nextLt,
      bet_chips: nextChips,
      title: `${chipEm} Quy Đổi Linh Thạch → Chip Thành Công`,
      description: `• Đã đổi \`${amount.toLocaleString('vi-VN')}\` LT → \`+${amount.toLocaleString('vi-VN')}\` ${chipEm} *(1:1)*.\n• Số dư mới: \`${nextLt.toLocaleString('vi-VN')}\` LT • \`${nextChips.toLocaleString('vi-VN')}\` ${chipEm}.`,
    };
  }

  if (direction === 'chip_to_lt') {
    if (chips < amount) {
      return { success: false, title: 'Không đủ Chip', description: `Bạn chỉ có \`${chips.toLocaleString('vi-VN')}\` ${chipEm}.` };
    }
    const fee = Math.max(1, Math.floor(amount * BET_CASHOUT_FEE_RATE));
    const ltGain = Math.max(0, amount - fee);
    const nextLt = lt + ltGain;
    const nextChips = chips - amount;
    await updateUserRow(userId, { linh_thach: nextLt, bet_chips: nextChips });
    return {
      success: true,
      linh_thach: nextLt,
      bet_chips: nextChips,
      fee,
      ltGain,
      title: `${chipEm} Quy Đổi Chip → Linh Thạch Thành Công`,
      description: `• Đã đổi \`${amount.toLocaleString('vi-VN')}\` ${chipEm} → \`+${ltGain.toLocaleString('vi-VN')}\` LT *(phí sàn 2%: ${fee.toLocaleString('vi-VN')})*.\n• Số dư mới: \`${nextLt.toLocaleString('vi-VN')}\` LT • \`${nextChips.toLocaleString('vi-VN')}\` ${chipEm}.`,
    };
  }

  return { success: false, title: 'Hướng quy đổi không hợp lệ', description: 'Chọn `lt_to_chip` hoặc `chip_to_lt`.' };
}

export async function placeBetWager(userId, side, rawAmount) {
  await settlePastWagers(userId);
  const normSide = String(side || '').trim().toUpperCase();
  if (normSide !== 'A' && normSide !== 'B') {
    return { success: false, title: 'Cửa cược không hợp lệ', description: 'Chỉ được chọn Cửa `A` hoặc Cửa `B`.' };
  }

  const amount = Math.floor(Number(rawAmount || 0));
  if (!Number.isFinite(amount) || amount < BET_MIN_WAGER || amount > BET_MAX_WAGER) {
    return {
      success: false,
      title: 'Mức cược ngoài giới hạn',
      description: `Mỗi phiên chỉ được cược từ \`${BET_MIN_WAGER}\` đến \`${BET_MAX_WAGER.toLocaleString('vi-VN')}\` Chip.`,
    };
  }

  const { epoch } = getBetEpochInfo();
  const uid = String(userId);
  const user = await getUserRow(uid);
  const chips = Number(user.bet_chips || 0);
  const chipEm = em('bet_chip', em('su_coin'));

  if (chips < amount) {
    return { success: false, title: 'Không đủ Chip', description: `Bạn chỉ có \`${chips.toLocaleString('vi-VN')}\` ${chipEm}. Hãy quy đổi LT → Chip trước!` };
  }

  if (_memStore) {
    const existing = _memStore.wagers.find((w) => w.user_id === uid && w.round_id === epoch);
    if (existing) {
      return { success: false, title: 'Đã đặt cược phiên này', description: `Mỗi phiên chỉ được cược 1 cửa (đã cược Cửa **${existing.side}** \`${existing.amount}\` Chip).` };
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

  const { data: existing } = await supabase
    .from('bet_wagers')
    .select('side, amount')
    .eq('user_id', uid)
    .eq('round_id', epoch)
    .maybeSingle();

  if (existing) {
    return { success: false, title: 'Đã đặt cược phiên này', description: `Mỗi phiên chỉ được cược 1 cửa (đã cược Cửa **${existing.side}** \`${existing.amount}\` Chip).` };
  }

  const nextChips = chips - amount;
  const { error: insErr } = await supabase.from('bet_wagers').insert({
    user_id: uid,
    round_id: epoch,
    side: normSide,
    amount,
    status: 'open',
  });
  if (insErr) throw insErr;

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
    await supabase.from('bet_shop_purchases').upsert(
      { user_id: uid, date_key: today, item_id: item.item_id, qty: boughtToday + qty },
      { onConflict: 'user_id,date_key,item_id' }
    );
    const { data: existingInv } = await supabase
      .from('user_inventory')
      .select('id, quantity')
      .eq('user_id', uid)
      .eq('item_id', item.item_id)
      .maybeSingle();
    if (existingInv) {
      await supabase.from('user_inventory').update({ quantity: Number(existingInv.quantity || 0) + qty }).eq('id', existingInv.id);
    } else {
      await supabase.from('user_inventory').insert({
        user_id: uid,
        item_id: item.item_id,
        category: 'consumable',
        quantity: qty,
      });
    }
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

  if (_memStore) {
    const history = _memStore.wagers.filter((w) => w.user_id === uid).slice(-5).reverse();
    const top = [..._memStore.users.values()]
      .sort((a, b) => Number(b.bet_weekly_profit || 0) - Number(a.bet_weekly_profit || 0))
      .slice(0, 5);
    return {
      success: true,
      title: `${em('bet_chip', em('su_coin'))} Lịch Sử & BXH Cá Cược Tuần`,
      description:
        `**5 Phiên Gần Nhất:**\n` +
        (history.length ? history.map((h) => `• Phiên #${h.round_id} (${h.side}): ${h.status !== 'open' ? (h.status === 'won' ? `Thắng +${h.payout}` : `Thua -${h.amount}`) : 'Đang chờ'}`).join('\n') : '• Chưa có lịch sử.') +
        `\n\n**Top Lời Chip Tuần:**\n` +
        top.map((u, i) => `• #${i + 1} <@${u.user_id}>: \`${Number(u.bet_weekly_profit || 0).toLocaleString('vi-VN')}\` Chip`).join('\n'),
    };
  }

  const [{ data: history }, { data: top }] = await Promise.all([
    supabase.from('bet_wagers').select('round_id, side, amount, status, payout').eq('user_id', uid).order('round_id', { ascending: false }).limit(5),
    supabase.from('users').select('user_id, bet_weekly_profit').order('bet_weekly_profit', { ascending: false }).limit(5),
  ]);

  return {
    success: true,
    title: `${em('bet_chip', em('su_coin'))} Lịch Sử & BXH Cá Cược Tuần`,
    description:
      `**5 Phiên Gần Nhất:**\n` +
      (history?.length
        ? history.map((h) => `• Phiên #${h.round_id} (Cửa ${h.side}): ${h.status !== 'open' ? (h.status === 'won' ? `Thắng +${Number(h.payout || 0).toLocaleString('vi-VN')}` : `Thua -${Number(h.amount || 0).toLocaleString('vi-VN')}`) : 'Đang chờ kết quả'}`).join('\n')
        : '• Chưa có lịch sử cược.') +
      `\n\n**Top Lời Chip Tuần:**\n` +
      (top?.length
        ? top.map((u, i) => `• #${i + 1} <@${u.user_id}>: \`${Number(u.bet_weekly_profit || 0).toLocaleString('vi-VN')}\` Chip`).join('\n')
        : '• Chưa có dữ liệu BXH.'),
  };
}
