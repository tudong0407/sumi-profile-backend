/**
 * src/services/stoneCuttingService.js
 * Hệ thống Đổ Thạch (Cắt Nguyên Thạch) — Ver 1.6:
 * - Tách biệt 100% khỏi /roll (không dùng chung hay tăng Pity 350).
 * - 4 Phân khúc × 5 loài = 20 loại đá với Sạp Đá Phiên Cá Nhân 3 viên/lần.
 * - Manh mối Bán-Chân-Thật (65% phản ánh chất lượng ẩn, 35% bẫy/nhiễu).
 * - Tối Thượng Cực Phẩm (0.01%–0.05% gốc, tăng theo Luck Potion + /gieoque)
 *   lưu Hộp Chọn DB-persisted và cho chọn 1 trong 7 nhóm Thần Thoại không độc nhất.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { supabase } from '../config/supabase.js';
import { withGlobalUserLock, parsePositiveSafeInt } from '../utils/userMutex.js';
import { adjustUserLinhThachAtomic } from '../utils/atomicLedger.js';
import { invalidateInventoryCache } from './inventoryService.js';
import { appendUniqueCacheParams } from './wikiService.js';
import {
  PET_CATALOG,
  EQUIPMENT_CATALOG,
  DOMAIN_CATALOG,
  DIVINE_SENSE_CATALOG,
  DIVINE_REALM_CATALOG,
  PUBLIC_BASE_URL,
  publicAssetUrl,
  rollDefaultEnchantGrade,
  ENCHANT_GRADE_ORDER,
  normalizeEnchantGrade,
} from '../data/catalog.js';

const DEFAULT_STONE_FALLBACK_URL =
  publicAssetUrl('stones/stone_c1.webp') || `${PUBLIC_BASE_URL}/assets/stones/stone_c1.webp?v=1.6`;

function compareEnchantGrades(a, b) {
  return ENCHANT_GRADE_ORDER.indexOf(normalizeEnchantGrade(a)) - ENCHANT_GRADE_ORDER.indexOf(normalizeEnchantGrade(b));
}
import {
  STONE_TIERS,
  STONE_TIER_BY_KEY,
  STONE_SPECIES,
  STONE_SPECIES_BY_ID,
  STONE_CLUES,
  SUPREME_PICK_CATEGORIES,
} from '../data/v16ExpansionCatalog.js';
import { em, tierEmoji, petEmoji, itemEmoji, domainEmoji } from '../config/emojiHelper.js';
import {
  sanitizeUserId,
  ensureUserInitialized,
  pickCleanDisplayValue,
} from './profileService.js';
import {
  getEffectiveLuckAndFortune,
  consumeLuckCharges,
  refundLuckCharges,
  formatLuckSummaryLines,
} from './luckAndFortuneService.js';
import { addInventoryItem, trackQuestActivity } from './questService.js';
import { getRuntimeConfig } from './runtimeConfigService.js';

export function getEffectiveStoneTier(tierKey) {
  const base = STONE_TIER_BY_KEY[tierKey] || STONE_TIER_BY_KEY.common;
  const cfg = getRuntimeConfig('stone_cutting');
  const rt = cfg.tiers?.[base.tier_key];
  const baseEpic = base.payouts?.epic || {};
  const patchedEpic = { ...baseEpic };
  if (base.tier_key === 'epic') {
    patchedEpic.absStoneChance = Number(cfg.epicAbsChance ?? baseEpic.absStoneChance ?? 0.18);
  } else if (base.tier_key === 'mythic') {
    patchedEpic.absStoneChance = Number(cfg.mythicAbsChance ?? baseEpic.absStoneChance ?? 0.35);
    patchedEpic.doubleAbsChance = Number(cfg.mythicDoubleAbsChance ?? baseEpic.doubleAbsChance ?? 0.08);
  }
  return {
    ...base,
    price: Number(rt?.price ?? base.price),
    reroll_cost: Number(rt?.rerollCost ?? base.reroll_cost),
    supreme_rate: Number(rt?.supreme ?? base.supreme_rate),
    epic_rate: Number(rt?.epic ?? base.epic_rate),
    high_rate: Number(rt?.high ?? base.high_rate),
    mid_rate: Number(rt?.mid ?? base.mid_rate),
    low_rate: Number(rt?.low ?? base.low_rate),
    empty_rate: Number(rt?.empty ?? base.empty_rate),
    payouts: {
      ...base.payouts,
      epic: patchedEpic,
    },
  };
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STONES_ASSET_DIR = path.resolve(__dirname, '../../assets/stones');

const memStalls = new Map();
const memRewards = new Map();

/**
 * Quy đổi kết quả cắt đá sang 3 trạng thái ảnh sau cắt:
 * - 'loss' (LỖ VỐN): empty (Đá Rỗng) hoặc low (Hạ Phẩm hoàn dưới vốn)
 * - 'mid' (TRUNG BÌNH): mid (Trung Phẩm Linh Ngọc)
 * - 'win' (ĐẠI LÃI): high (Cực Hưng Thủy Ngọc), epic (Cực/Thần Phẩm), supreme (Tối Thượng Cực Phẩm)
 */
export function mapOutcomeToCutState(outcome) {
  const k = String(outcome || '').trim().toLowerCase();
  if (k === 'high' || k === 'epic' || k === 'supreme') return 'win';
  if (k === 'mid') return 'mid';
  return 'loss';
}

/**
 * Chọn URL ảnh kết quả sau khi cắt theo trạng thái LỖ VỐN / TRUNG BÌNH / ĐẠI LÃI.
 */
export function resolveStoneCutImageUrl(stoneId, tierKey, outcome) {
  const cutState = mapOutcomeToCutState(outcome);
  const candidates = [
    { rel: `${stoneId}_${cutState}.webp`, file: path.join(STONES_ASSET_DIR, `${stoneId}_${cutState}.webp`) },
    { rel: `cut/${stoneId}_${cutState}.webp`, file: path.join(STONES_ASSET_DIR, 'cut', `${stoneId}_${cutState}.webp`) },
    { rel: `${tierKey}_${cutState}.webp`, file: path.join(STONES_ASSET_DIR, `${tierKey}_${cutState}.webp`) },
    { rel: `cut/${tierKey}_${cutState}.webp`, file: path.join(STONES_ASSET_DIR, 'cut', `${tierKey}_${cutState}.webp`) },
  ];
  for (const c of candidates) {
    if (fs.existsSync(c.file)) {
      return `${PUBLIC_BASE_URL}/assets/stones/${c.rel}?v=1.6`;
    }
  }
  return `${PUBLIC_BASE_URL}/assets/stones/${stoneId}.webp?v=1.6`;
}

export function getAvailableStonesForTier(tierKey) {
  const allForTier = STONE_SPECIES.filter((s) => s.tier_key === tierKey);
  const withAssets = allForTier.filter((s) => fs.existsSync(path.join(STONES_ASSET_DIR, `${s.stone_id}.webp`)));
  return withAssets.length >= 3 ? withAssets : allForTier;
}

async function withStoneLock(userId, fn) {
  return withGlobalUserLock(userId || 'global', fn);
}

function randomInt(min, max, rng = Math.random) {
  return Math.floor(rng() * (max - min + 1)) + min;
}

function pickUniqueClues(bucketName, count, rng = Math.random, usedSet = null) {
  const rawPool = STONE_CLUES[bucketName] || STONE_CLUES.neutral;
  const filtered = usedSet ? rawPool.filter((c) => !usedSet.has(c)) : rawPool;
  const pool = filtered.length >= count ? [...filtered] : [...rawPool];
  const out = [];
  while (out.length < count && pool.length > 0) {
    const idx = Math.floor(rng() * pool.length);
    const chosen = pool.splice(idx, 1)[0];
    out.push(chosen);
    if (usedSet) usedSet.add(chosen);
  }
  return out;
}

/**
 * Sinh 3 viên đá cá nhân hóa cho 1 phân khúc, kèm manh mối Bán-Chân-Thật (không trùng câu giữa 3 viên cùng sạp)
 */
export function generateStallStones(tierKey, rng = Math.random) {
  const speciesPool = getAvailableStonesForTier(tierKey);
  const shuffled = [...speciesPool].sort(() => rng() - 0.5).slice(0, 3);
  const usedClues = new Set();
  const cfg = getRuntimeConfig('stone_cutting');
  const dim = Math.max(0, Number(cfg.dimBandProb ?? 0.44));
  const neutral = Math.max(0, Number(cfg.neutralBandProb ?? 0.34));
  const radiant = Math.max(0, Number(cfg.radiantBandProb ?? 0.22));
  const bandTotal = Math.max(1e-9, dim + neutral + radiant);
  const dimCut = dim / bandTotal;
  const neutralCut = (dim + neutral) / bandTotal;
  const clueTruthProb = Number(cfg.clueTruthProb ?? 0.65);

  return shuffled.map((sp, idx) => {
    const bandRoll = rng();
    const hiddenBand = bandRoll < dimCut ? 'dim' : bandRoll < neutralCut ? 'neutral' : 'radiant';

    // 65% manh mối khớp sắc thái thật, 35% nhiễu/bẫy ngược
    const truthful = rng() < clueTruthProb;
    let clueBucket = hiddenBand;
    if (!truthful) {
      const alt = ['dim', 'neutral', 'radiant'].filter((b) => b !== hiddenBand);
      clueBucket = alt[Math.floor(rng() * alt.length)];
    }
    const clues = pickUniqueClues(clueBucket, 2, rng, usedClues);

    return {
      slot: idx + 1,
      stone_id: sp.stone_id,
      name: sp.name,
      lore: sp.lore,
      hidden_band: hiddenBand,
      clues,
    };
  });
}

async function loadOrCreateStall(userId, tierKey, rng = Math.random, forceNew = false) {
  const memKey = `${userId}:${tierKey}`;
  if (!forceNew) {
    if (supabase) {
      const { data } = await supabase
        .from('user_stone_stalls')
        .select('stones_json')
        .eq('user_id', userId)
        .eq('tier_key', tierKey)
        .maybeSingle();
      if (Array.isArray(data?.stones_json) && data.stones_json.length === 3) {
        return data.stones_json;
      }
    } else if (memStalls.has(memKey)) {
      return memStalls.get(memKey);
    }
  }

  const fresh = generateStallStones(tierKey, rng);
  if (supabase) {
    await supabase
      .from('user_stone_stalls')
      .upsert({
        user_id: userId,
        tier_key: tierKey,
        stones_json: fresh,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'user_id,tier_key' });
  } else {
    memStalls.set(memKey, fresh);
  }
  return fresh;
}

async function getStoneRewardsRow(userId) {
  if (supabase) {
    const { data } = await supabase
      .from('user_stone_rewards')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();
    return {
      pending_supreme_picks: Number(data?.pending_supreme_picks || 0),
      total_cuts: Number(data?.total_cuts || 0),
      total_supreme_hits: Number(data?.total_supreme_hits || 0),
    };
  }
  return memRewards.get(userId) || { pending_supreme_picks: 0, total_cuts: 0, total_supreme_hits: 0 };
}

async function saveStoneRewardsRow(userId, patch) {
  const cur = await getStoneRewardsRow(userId);
  const next = { ...cur, ...patch };
  if (supabase) {
    await supabase
      .from('user_stone_rewards')
      .upsert({ user_id: userId, ...next, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  } else {
    memRewards.set(userId, next);
  }
  return next;
}

function formatLuckLine(luck) {
  return formatLuckSummaryLines(luck, { compact: true });
}

export async function getStoneStall(userId, rawTier = 'common', options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };

  const tierKey = STONE_TIER_BY_KEY[String(rawTier || 'common').trim().toLowerCase()] ? String(rawTier).trim().toLowerCase() : 'common';
  const tier = getEffectiveStoneTier(tierKey);
  const rng = typeof options.rng === 'function' ? options.rng : Math.random;

  return withStoneLock(cleanId, async () => {
    let balance = 0;
    if (supabase) {
      const { user } = await ensureUserInitialized(cleanId, {
        username: pickCleanDisplayValue(options.username, options.fallbackUsername),
        avatarUrl: pickCleanDisplayValue(options.avatarUrl),
      });
      balance = Number(user?.linh_thach || 0);
    }

    const [stones, luck, rw] = await Promise.all([
      loadOrCreateStall(cleanId, tierKey, rng, false),
      getEffectiveLuckAndFortune(cleanId),
      getStoneRewardsRow(cleanId),
    ]);

    const effSupremePct = (tier.supreme_rate * 100 * luck.luckMultiplier).toFixed(4).replace(/\.?0+$/, '');
    const lt = em('su_linhthach');

    const lines = [
      `${lt} **Số dư:** **${balance.toLocaleString('vi-VN')} LT** • **Giá cắt/viên:** **${tier.price.toLocaleString('vi-VN')} LT** • **Đổi lô mới:** \`${tier.reroll_cost} LT\``,
      formatLuckLine(luck),
      `${em('dao_ap_crest')} **Hộp Thần Thoại Cực Phẩm:** \`${effSupremePct}%\` *(tự chọn 1 Thần Thoại không độc nhất ở 7 nhóm)*`,
      rw.pending_supreme_picks > 0
        ? `${em('su_winner_trophy')} **BẠN ĐANG CÓ \`${rw.pending_supreme_picks}\` HỘP THẦN THOẠI CỰC PHẨM CHỜ MỞ!** Hãy chọn nhóm quà ở menu bên dưới!`
        : '',
      '',
      `**3 Viên Đá Đang Bày Tại Sạp (${tier.short_name}):**`,
      ...stones.map((st) => [
        `• **Đá #${st.slot} — ${st.name}**`,
        `  *Manh mối 1:* ${st.clues[0]}`,
        `  *Manh mối 2:* ${st.clues[1]}`,
      ].join('\n')),
      '',
      `*Bấm **Soi Đá #1/#2/#3** để soi ảnh cận cảnh & cắt Thiết Thạch, hoặc **Đổi Lô Mới**! (Tách biệt hoàn toàn khỏi Pity /roll)*`,
    ].filter(Boolean);

    return {
      success: true,
      tier_key: tierKey,
      tier_name: tier.name,
      price: tier.price,
      reroll_cost: tier.reroll_cost,
      balance,
      pending_supreme_picks: rw.pending_supreme_picks,
      stones: stones.map(({ slot, stone_id, name, lore, clues }) => ({ slot, stone_id, name, lore, clues })),
      title: `${em('su_realm_star')} PHƯỜNG ĐỔ THẠCH — ${tier.name.toUpperCase()}`,
      description: lines.join('\n'),
      color: tier.color,
      image_url: `${PUBLIC_BASE_URL}/assets/stones/${stones[0].stone_id}.webp?v=1.6`,
      footer: '',
    };
  });
}

export async function previewStallStone(userId, rawTier = 'common', slotIndex = 1, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };

  const tierKey = STONE_TIER_BY_KEY[String(rawTier || 'common').trim().toLowerCase()] ? String(rawTier).trim().toLowerCase() : 'common';
  const tier = getEffectiveStoneTier(tierKey);
  const slot = Math.min(3, Math.max(1, Math.floor(Number(slotIndex) || 1)));

  return withStoneLock(cleanId, async () => {
    const [stones, luck, rw] = await Promise.all([
      loadOrCreateStall(cleanId, tierKey),
      getEffectiveLuckAndFortune(cleanId),
      getStoneRewardsRow(cleanId),
    ]);
    const st = stones.find((s) => s.slot === slot) || stones[0];
    const effSupremePct = (tier.supreme_rate * 100 * luck.luckMultiplier).toFixed(4).replace(/\.?0+$/, '');

    const lines = [
      `${tierEmoji(tierKey)} **Phân khúc:** ${tier.name} • **Giá Thiết Thạch:** **${tier.price.toLocaleString('vi-VN')}** ${em('su_linhthach')}`,
      formatLuckLine(luck),
      `${em('dao_ap_crest')} **Tỉ lệ Hộp Thần Thoại Cực Phẩm:** \`${effSupremePct}%\``,
      '',
      `**Đặc Điểm Bề Mặt:** *${st.lore}*`,
      `**Manh Mối Giám Định:**`,
      `• ${st.clues[0]}`,
      `• ${st.clues[1]}`,
      '',
      `*Bấm **Thiết Thạch** bên dưới để cắt ngay viên đá này!*`,
    ];

    return {
      success: true,
      tier_key: tierKey,
      slot: st.slot,
      stone_id: st.stone_id,
      stone_name: st.name,
      pending_supreme_picks: rw.pending_supreme_picks,
      title: `${em('su_realm_star')} ĐÁ #${st.slot}: ${st.name.toUpperCase()}`,
      description: lines.join('\n'),
      color: tier.color,
      image_url: `${PUBLIC_BASE_URL}/assets/stones/${st.stone_id}.webp?v=1.6`,
      footer: '',
    };
  });
}

export async function rerollStoneStall(userId, rawTier = 'common', options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };

  const tierKey = STONE_TIER_BY_KEY[String(rawTier || 'common').trim().toLowerCase()] ? String(rawTier).trim().toLowerCase() : 'common';
  const tier = getEffectiveStoneTier(tierKey);
  const rng = typeof options.rng === 'function' ? options.rng : Math.random;

  return withStoneLock(cleanId, async () => {
    let deductedReroll = false;
    if (supabase) {
      await ensureUserInitialized(cleanId, {
        username: pickCleanDisplayValue(options.username, options.fallbackUsername),
        avatarUrl: pickCleanDisplayValue(options.avatarUrl),
      });
      const ltRes = await adjustUserLinhThachAtomic(cleanId, -tier.reroll_cost, { client: supabase });
      if (!ltRes.ok) {
        if (ltRes.error === 'INSUFFICIENT_LT') {
          const bal = Number(ltRes.newBalance ?? 0);
          const msg = `Cần **${tier.reroll_cost} LT** để đổi lô đá mới (Số dư: **${bal.toLocaleString('vi-VN')} LT**).`;
          return {
            success: false,
            status: 200,
            error: 'INSUFFICIENT_FUNDS',
            title: `${em('su_linhthach')} KHÔNG ĐỦ LINH THẠCH`,
            description: msg,
            image_url: DEFAULT_STONE_FALLBACK_URL,
            message: msg,
          };
        }
        return {
          success: false,
          status: 500,
          error: ltRes.error || 'LT_DEDUCT_FAILED',
          message: 'Không thể trừ Linh Thạch để đổi lô đá mới.',
        };
      }
      deductedReroll = true;
    }
    try {
      await loadOrCreateStall(cleanId, tierKey, rng, true);
    } catch (err) {
      if (deductedReroll && supabase) {
        await adjustUserLinhThachAtomic(cleanId, tier.reroll_cost, { client: supabase }).catch(() => {});
      }
      throw err;
    }
    return null;
  }).then(async (errRes) => {
    if (errRes) return errRes;
    const stall = await getStoneStall(cleanId, tierKey, options);
    stall.description = `${em('su_sparkle')} *Đã chi **${tier.reroll_cost} LT** đổi lô 3 viên đá mới!*\n\n${stall.description}`;
    return stall;
  });
}

/**
 * Quyết định kết quả cắt 1 viên đá dựa trên phân khúc, Luck Multiplier & hidden_band (65/35 semi-signal)
 */
export function resolveStoneCutOutcome(tier, hiddenBand, luckMultiplier, rng = Math.random, forceOutcome = null) {
  if (forceOutcome) return forceOutcome;

  const cfg = getRuntimeConfig('stone_cutting');
  const rtTier = tier?.tier_key ? cfg.tiers?.[tier.tier_key] : null;
  const supremeRate = Number(rtTier?.supreme ?? tier.supreme_rate);
  const epicRate = Number(rtTier?.epic ?? tier.epic_rate);
  const highRate = Number(rtTier?.high ?? tier.high_rate);
  const midRate = Number(rtTier?.mid ?? tier.mid_rate);
  const lowRate = Number(rtTier?.low ?? tier.low_rate);

  // Hệ số nhẹ từ hidden_band (tổng kỳ vọng giữ cân bằng vì 44% dim, 34% neutral, 22% radiant)
  const radiantBias = Number(cfg.radiantBias ?? 1.12);
  const dimBias = Number(cfg.dimBias ?? 0.90);
  const neutralBias = Number(cfg.neutralBias ?? 1.00);
  const bandBias = hiddenBand === 'radiant' ? radiantBias : hiddenBand === 'dim' ? dimBias : neutralBias;
  const effMult = Math.max(0.5, luckMultiplier * bandBias);

  const supremeProb = Math.min(Number(cfg.supremeCap ?? 0.01), supremeRate * effMult);
  const epicProb = Math.min(Number(cfg.epicCap ?? 0.104), epicRate * effMult);
  const highProb = Math.min(Number(cfg.highCap ?? 0.16), highRate * (1 + (effMult - 1) * Number(cfg.highLuckDamp ?? 0.45)));
  const midProb = midRate;
  const lowProb = lowRate;

  const r = rng();
  if (r < supremeProb) return 'supreme';
  if (r < supremeProb + epicProb) return 'epic';
  if (r < supremeProb + epicProb + highProb) return 'high';
  if (r < supremeProb + epicProb + highProb + midProb) return 'mid';
  if (r < supremeProb + epicProb + highProb + midProb + lowProb) return 'low';
  return 'empty';
}

export async function cutStallStone(userId, rawTier = 'common', slotIndex = 1, options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };

  const tierKey = STONE_TIER_BY_KEY[String(rawTier || 'common').trim().toLowerCase()] ? String(rawTier).trim().toLowerCase() : 'common';
  const tier = getEffectiveStoneTier(tierKey);
  const slot = slotIndex === undefined ? 1 : parsePositiveSafeInt(slotIndex, { min: 1, max: 3 });
  if (slot === null) {
    return { success: false, status: 400, error: 'INVALID_SLOT', message: 'Vị trí viên đá phải là số nguyên từ 1 đến 3.' };
  }
  const rng = typeof options.rng === 'function' ? options.rng : Math.random;

  return withStoneLock(cleanId, async () => {
    let balance = 10000;
    let deductedCut = false;
    if (supabase) {
      const { user } = await ensureUserInitialized(cleanId, {
        username: pickCleanDisplayValue(options.username, options.fallbackUsername),
        avatarUrl: pickCleanDisplayValue(options.avatarUrl),
      });
      if (!user) return { success: false, status: 500, error: 'USER_INIT_FAILED', message: 'Không thể khởi tạo hồ sơ.' };
      const ltDed = await adjustUserLinhThachAtomic(cleanId, -tier.price, { client: supabase });
      if (!ltDed.ok) {
        if (ltDed.error === 'INSUFFICIENT_LT') {
          const curBal = Number(ltDed.newBalance ?? user.linh_thach ?? 0);
          const msg = `Không đủ Linh Thạch! Cần **${tier.price.toLocaleString('vi-VN')} LT** để cắt **${tier.short_name}** (Số dư: **${curBal.toLocaleString('vi-VN')} LT**).`;
          return {
            success: false,
            status: 200,
            error: 'INSUFFICIENT_FUNDS',
            title: `${em('su_linhthach')} KHÔNG ĐỦ LINH THẠCH`,
            description: msg,
            image_url: DEFAULT_STONE_FALLBACK_URL,
            message: msg,
          };
        }
        return {
          success: false,
          status: 500,
          error: ltDed.error || 'LT_DEDUCT_FAILED',
          message: 'Không thể trừ Linh Thạch cắt đá lúc này.',
        };
      }
      deductedCut = true;
      balance = Number(ltDed.newBalance ?? Math.max(0, Number(user.linh_thach || 0) - tier.price));
    }

    let outcome = 'empty';
    let pickedStone;
    let luckInfo;
    let chargeRes;
    let gainedLt = 0;
    let gainedEnchant = 0;
    let gainedStar = 0;
    let gainedAbs = 0;
    let triggeredSupreme = false;
    let updatedRw;

    try {
      const stones = await loadOrCreateStall(cleanId, tierKey, rng, false);
      pickedStone = stones.find((s) => s.slot === slot) || stones[0];

      luckInfo = await getEffectiveLuckAndFortune(cleanId);
      chargeRes = await consumeLuckCharges(cleanId, 1);

      outcome = resolveStoneCutOutcome(
        tier,
        pickedStone.hidden_band,
        luckInfo.luckMultiplier,
        rng,
        options.forceOutcome || null,
      );

      if (outcome === 'low') {
        gainedLt = randomInt(tier.payouts.low.ltMin, tier.payouts.low.ltMax, rng);
      } else if (outcome === 'mid') {
        gainedLt = randomInt(tier.payouts.mid.ltMin, tier.payouts.mid.ltMax, rng);
      } else if (outcome === 'high') {
        gainedLt = randomInt(tier.payouts.high.ltMin, tier.payouts.high.ltMax, rng);
      } else if (outcome === 'epic') {
        const ep = tier.payouts.epic;
        gainedLt = randomInt(ep.ltMin, ep.ltMax, rng);
        gainedEnchant = ep.enchantStones || 0;
        gainedStar = ep.starStones || 0;
        if (ep.doubleAbsChance && rng() < ep.doubleAbsChance) gainedAbs = 2;
        else if (ep.absStoneChance && rng() < ep.absStoneChance) gainedAbs = 1;
      } else if (outcome === 'supreme') {
        triggeredSupreme = true;
      }

      if (supabase) {
        if (gainedLt > 0) {
          const ltGainRes = await adjustUserLinhThachAtomic(cleanId, gainedLt, { client: supabase });
          if (!ltGainRes.ok) {
            throw new Error(`Stone cut LT payout failed: ${ltGainRes.error || 'UNKNOWN'}`);
          }
          balance = Number(ltGainRes.newBalance ?? (balance + gainedLt));
        }
        if (gainedEnchant > 0) await addInventoryItem(cleanId, 'enchant_stone', 'consumable', gainedEnchant);
        if (gainedStar > 0) await addInventoryItem(cleanId, 'pet_star_stone', 'consumable', gainedStar);
        if (gainedAbs > 0) await addInventoryItem(cleanId, 'enchant_stone_absolute', 'consumable', gainedAbs);
        await trackQuestActivity(cleanId, { minigameDelta: 1 });
      }

      const curRw = await getStoneRewardsRow(cleanId);
      updatedRw = await saveStoneRewardsRow(cleanId, {
        total_cuts: curRw.total_cuts + 1,
        total_supreme_hits: curRw.total_supreme_hits + (triggeredSupreme ? 1 : 0),
        pending_supreme_picks: curRw.pending_supreme_picks + (triggeredSupreme ? 1 : 0),
      });

      // Tự làm mới sạp 3 viên mới miễn phí sau khi cắt
      await loadOrCreateStall(cleanId, tierKey, rng, true);
    } catch (err) {
      if (chargeRes?.chargesUsed > 0) {
        await refundLuckCharges(cleanId, chargeRes.chargesUsed).catch(() => {});
      }
      if (deductedCut && supabase) {
        await adjustUserLinhThachAtomic(cleanId, tier.price, { client: supabase }).catch(() => {});
      }
      throw err;
    }

    const lt = em('su_linhthach');
    let outcomeTitle = '';
    let outcomeLine = '';
    let color = tier.color;

    if (outcome === 'empty') {
      outcomeTitle = 'THIẾT THẠCH — ĐÁ RỖNG (MẤT VỐN)';
      outcomeLine = `Lưỡi cưa xẻ đôi **${pickedStone.name}** — bên trong chỉ là tạp thạch xám đục, không thấy tia ngọc nào! *(-${tier.price.toLocaleString('vi-VN')} LT)*`;
      color = '#64748b';
    } else if (outcome === 'low' || outcome === 'mid' || outcome === 'high') {
      const tierLabel = outcome === 'high' ? 'CỰC HƯNG THỦY NGỌC (ĐẠI LÃI!)' : outcome === 'mid' ? 'TRUNG PHẨM LINH NGỌC' : 'HẠ PHẨM TẠP NGỌC';
      outcomeTitle = `THIẾT THẠCH — ${tierLabel}`;
      outcomeLine = `Ánh ngọc bừng sáng từ lõi **${pickedStone.name}**! Thu về **+${gainedLt.toLocaleString('vi-VN')}** ${lt} **Linh Thạch**!`;
      color = outcome === 'high' ? '#10b981' : '#38bdf8';
    } else if (outcome === 'epic') {
      outcomeTitle = 'THIẾT THẠCH — CỰC / THẦN PHẨM BẢO KHOÁNG!';
      const rewardParts = [`**+${gainedLt.toLocaleString('vi-VN')}** ${lt}`];
      if (gainedEnchant > 0) rewardParts.push(`**+${gainedEnchant}** ${em('enchant_stone')} Đá Khắc Ấn`);
      if (gainedStar > 0) rewardParts.push(`**+${gainedStar}** ${em('pet_star_stone')} Tinh Thạch`);
      if (gainedAbs > 0) rewardParts.push(`**+${gainedAbs}** ${em('enchant_stone_absolute')} **Thiên Đạo Tuyệt Ấn Thạch**`);
      outcomeLine = `Mạch khoáng thuần khiết vỡ òa trong **${pickedStone.name}**! Nhận ngay: ${rewardParts.join(' • ')}!`;
      color = '#a855f7';
    } else {
      outcomeTitle = `${em('su_winner_trophy')} HỘP THẦN THOẠI CỰC PHẨM XUẤT THẾ!!`;
      outcomeLine = `Thiên địa dị tượng! Lõi **${pickedStone.name}** bộc phát kim quang **HỘP THẦN THOẠI CỰC PHẨM**! Bạn nhận được **1 Hộp Thần Thoại Cực Phẩm** *(chọn ngay bên dưới trong 7 nhóm: Linh Thú / 3 Pháp Bảo / Linh Vực / Thần Thức / Thần Cảnh — không độc nhất)*!`;
      color = '#f59e0b';
    }

    const luckNote = chargeRes.chargesUsed > 0
      ? `\n• ${em('su_sparkle')} Đã dùng 1 lượt **${chargeRes.potionName}** *(còn **${chargeRes.remainingCharges}** lượt • Tổng Luck: **${luckInfo.totalLuckPct >= 0 ? '+' : ''}${luckInfo.totalLuckPct}%**)*`
      : Number(luckInfo.totalLuckPct || 0) !== 0
        ? `\n• ${formatLuckSummaryLines(luckInfo, { compact: true })}`
        : '';

    const cutState = mapOutcomeToCutState(outcome);
    const cutImageUrl = resolveStoneCutImageUrl(pickedStone.stone_id, tierKey, outcome);

    return {
      success: true,
      outcome,
      cut_state: cutState,
      triggered_supreme: triggeredSupreme,
      pending_supreme_picks: updatedRw.pending_supreme_picks,
      tier_key: tierKey,
      stone_id: pickedStone.stone_id,
      stone_name: pickedStone.name,
      gained_lt: gainedLt,
      gained_enchant: gainedEnchant,
      gained_star: gainedStar,
      gained_abs: gainedAbs,
      balance,
      title: outcomeTitle,
      description: [
        outcomeLine,
        `• ${lt} **Số dư hiện tại:** **${balance.toLocaleString('vi-VN')} LT** • Sạp đá đã tự bày **3 viên mới**!`,
        luckNote,
      ].filter(Boolean).join('\n'),
      color,
      image_url: cutImageUrl,
      footer: '',
    };
  });
}

/**
 * Mở Hộp Chọn Tối Thượng Cực Phẩm (random 1 Thần Thoại KHÔNG độc nhất theo đúng nhóm đã chọn)
 */
export async function claimSupremeStonePick(userId, pickCategory = 'pet', options = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };

  const catKey = String(pickCategory || '').trim().toLowerCase();
  if (!SUPREME_PICK_CATEGORIES.some((c) => c.key === catKey)) {
    return { success: false, status: 400, error: 'INVALID_CATEGORY', message: `Nhóm '${pickCategory}' không hợp lệ.` };
  }
  const rng = typeof options.rng === 'function' ? options.rng : Math.random;

  return withStoneLock(cleanId, async () => {
    const rw = await getStoneRewardsRow(cleanId);
    if (rw.pending_supreme_picks <= 0) {
      const msg = 'Bạn chưa có Hộp Thần Thoại Cực Phẩm nào đang chờ mở! Hãy cắt Nguyên Thạch để săn **Hộp Thần Thoại Cực Phẩm** trước.';
      return {
        success: false,
        status: 200,
        error: 'NO_PENDING_PICK',
        title: `${em('dao_ap_crest')} CHƯA CÓ HỘP THẦN THOẠI CỰC PHẨM`,
        description: msg,
        image_url: DEFAULT_STONE_FALLBACK_URL,
        message: msg,
      };
    }

    let pool = [];
    if (catKey === 'pet') {
      pool = PET_CATALOG.filter((p) => p.rarity_key === 'mythic' && !p.is_unique && !p.is_exclusive_fuyumi && !p.is_hon_nguyen_only);
    } else if (['weapon', 'gem', 'soul'].includes(catKey)) {
      pool = EQUIPMENT_CATALOG.filter((e) => e.item_type === catKey && e.rarity_key === 'mythic' && !e.is_unique && !e.is_exclusive_fuyumi && !e.is_hon_nguyen_only);
    } else if (catKey === 'domain') {
      pool = DOMAIN_CATALOG.filter((d) => d.rarity_key === 'mythic' && !d.is_unique && !d.is_exclusive_fuyumi && !d.is_hon_nguyen_only);
    } else if (catKey === 'sense') {
      pool = DIVINE_SENSE_CATALOG.filter((s) => s.rarity_key === 'mythic' && !s.is_unique && !s.is_exclusive_fuyumi && !s.is_hon_nguyen_only);
    } else if (catKey === 'realm') {
      pool = DIVINE_REALM_CATALOG.filter((r) => r.rarity_key === 'mythic' && !r.is_unique && !r.is_exclusive_fuyumi && !r.is_hon_nguyen_only);
    }

    if (pool.length === 0) {
      return { success: false, status: 500, error: 'EMPTY_POOL', message: 'Không tìm thấy vật phẩm Thần Thoại phù hợp.' };
    }

    const picked = pool[Math.floor(rng() * pool.length)];

    let label = '';
    let imageUrl = '';

    if (catKey === 'pet') {
      label = `${petEmoji(picked.pet_type)} **${picked.pet_name}**`;
      imageUrl = appendUniqueCacheParams(
        `${PUBLIC_BASE_URL}/api/wiki/pet/${picked.pet_type}.webp`,
        { owner: picked.is_unique ? { user_id: cleanId } : null, kind: 'pet', id: picked.pet_type },
      );
      if (supabase) {
        const grade = rollDefaultEnchantGrade(rng);
        const { data: ex } = await supabase.from('user_pets').select('pet_id, quantity, enchant_grade').eq('user_id', cleanId).eq('pet_type', picked.pet_type).maybeSingle();
        if (ex) {
          const bestGrade = compareEnchantGrades(grade, ex.enchant_grade) > 0 ? grade : ex.enchant_grade;
          const { error: updErr } = await supabase.from('user_pets').update({ quantity: Number(ex.quantity || 1) + 1, enchant_grade: bestGrade }).eq('pet_id', ex.pet_id);
          if (updErr) throw new Error(`Stone pet update failed: ${updErr.message}`);
        } else {
          const { error: insErr } = await supabase.from('user_pets').insert({
            user_id: cleanId,
            pet_type: picked.pet_type,
            pet_name: picked.pet_name,
            pet_rarity: picked.rarity,
            element: picked.element,
            level: 1,
            star: 1,
            atk: picked.base_atk,
            def: picked.base_def,
            spd: picked.base_spd,
            is_active: false,
            is_unique: false,
            source: 'stone_cutting',
            paid_price: 0,
            hax_skill: picked.hax_skill,
            hax_description: picked.hax_description,
            enchant_grade: grade,
            enchant_pity: 0,
            quantity: 1,
          });
          if (insErr) throw new Error(`Stone pet insert failed: ${insErr.message}`);
        }
      }
    } else if (['weapon', 'gem', 'soul'].includes(catKey)) {
      label = `${itemEmoji(picked.item_id)} **${picked.item_name}**`;
      imageUrl = appendUniqueCacheParams(
        `${PUBLIC_BASE_URL}/api/wiki/item/${picked.item_id}.webp`,
        { owner: picked.is_unique ? { user_id: cleanId } : null, kind: 'item', id: picked.item_id },
      );
      if (supabase) {
        const grade = rollDefaultEnchantGrade(rng);
        const { data: ex } = await supabase.from('user_pet_items').select('id, quantity, enchant_grade').eq('user_id', cleanId).eq('item_id', picked.item_id).maybeSingle();
        if (ex) {
          const bestGrade = compareEnchantGrades(grade, ex.enchant_grade) > 0 ? grade : ex.enchant_grade;
          const { error: updErr } = await supabase.from('user_pet_items').update({ quantity: Number(ex.quantity || 1) + 1, enchant_grade: bestGrade }).eq('id', ex.id);
          if (updErr) throw new Error(`Stone item update failed: ${updErr.message}`);
        } else {
          const { error: insErr } = await supabase.from('user_pet_items').insert({
            user_id: cleanId,
            item_id: picked.item_id,
            equipped_to_pet: null,
            slot: null,
            source: 'stone_cutting',
            paid_price: 0,
            enchant_grade: grade,
            enchant_pity: 0,
            quantity: 1,
            is_unique: false,
          });
          if (insErr) throw new Error(`Stone item insert failed: ${insErr.message}`);
        }
      }
    } else {
      const entityId = picked.domain_id || picked.sense_id || picked.realm_id;
      label = `${domainEmoji(entityId, em('su_realm_star'))} **${picked.name}**`;
      imageUrl = `${PUBLIC_BASE_URL}/assets/domains/${entityId}.webp?v=1.5`;
      if (supabase) {
        const { data: ex } = await supabase.from('user_domains').select('id, quantity').eq('user_id', cleanId).eq('entity_kind', catKey).eq('entity_id', entityId).maybeSingle();
        if (ex) {
          const { error: updErr } = await supabase.from('user_domains').update({ quantity: Number(ex.quantity || 1) + 1 }).eq('id', ex.id);
          if (updErr) throw new Error(`Stone domain update failed: ${updErr.message}`);
        } else {
          const { error: insErr } = await supabase.from('user_domains').insert({
            user_id: cleanId,
            entity_kind: catKey,
            entity_id: entityId,
            quantity: 1,
            is_equipped: false,
            is_unique: false,
          });
          if (insErr) throw new Error(`Stone domain insert failed: ${insErr.message}`);
        }
      }
    }

    await saveStoneRewardsRow(cleanId, {
      pending_supreme_picks: Math.max(0, rw.pending_supreme_picks - 1),
    });
    if (supabase) invalidateInventoryCache(cleanId);

    return {
      success: true,
      category: catKey,
      picked_id: picked.pet_type || picked.item_id || picked.domain_id || picked.sense_id || picked.realm_id,
      picked_name: picked.pet_name || picked.item_name || picked.name,
      is_unique: Boolean(picked.is_unique),
      is_exclusive_fuyumi: Boolean(picked.is_exclusive_fuyumi),
      pending_supreme_picks: Math.max(0, rw.pending_supreme_picks - 1),
      title: `${em('su_winner_trophy')} MỞ HỘP THẦN THOẠI CỰC PHẨM THÀNH CÔNG!`,
      description: `${tierEmoji('mythic')} Chúc mừng đạo hữu đã nhận được ${label} *(Thần Thoại)* vào kho đồ!`,
      image_url: imageUrl,
      color: '#f59e0b',
      footer: '',
    };
  });
}
