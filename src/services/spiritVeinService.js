/**
 * src/services/spiritVeinService.js
 * Hệ thống Chiếm Đoạt Linh Mạch (/linhmach):
 * - Mở vào 6 Khung Giờ Vàng cố định mỗi ngày (UTC+7): 08:00, 12:00, 18:00, 20:00, 21:00, 22:00 (mỗi đợt 60 phút).
 * - Mỗi đợt spawn 3 Linh Mạch ngẫu nhiên theo tỉ lệ F -> S+ (F 20%, E 19%, D 17%, C 14%, B 11%, A 8%, S 6%, S+ 5%).
 * - Boss lực chiến từ 25k (F) -> 5.2M (S) -> 8.5M+ (S+); sản lượng 6 -> 56 LT/phút.
 * - Chia ĐỀU Linh Thạch sản sinh theo số thành viên giữ mỏ (+15% bonus vào Ngân Khố Gia Tộc nếu cả đội cùng Gia Tộc).
 * - Fatigue (Mệt Mỏi): mỗi lần chiếm mỏ thắng cộng +25% mệt mỏi (tối đa 75%), giảm dần -10% mỗi giờ nghỉ.
 */

import crypto from 'crypto';
import { supabase as _supabase } from '../config/supabase.js';
let supabase = _supabase;
const memVeinFatigue = new Map();

export function __setSpiritVeinTestStore(seedFatigue = null) {
  supabase = seedFatigue !== null ? null : _supabase;
  memVeinFatigue.clear();
  if (seedFatigue && typeof seedFatigue === 'object') {
    for (const [uid, row] of Object.entries(seedFatigue)) {
      memVeinFatigue.set(String(uid), { user_id: String(uid), ...row });
    }
  }
}

export function __setSupabaseMockForSpiritVein(mockClient) {
  supabase = mockClient === undefined ? _supabase : mockClient;
}
import { withGlobalUserLock } from '../utils/userMutex.js';
import { adjustUserLinhThachAtomic } from '../utils/atomicLedger.js';
import { V14_SPIRIT_VEIN_TIERS } from '../data/v14ExpansionCatalog.js';
import { DOMAIN_BY_ID, DIVINE_SENSE_BY_ID, DIVINE_REALM_BY_ID } from '../data/catalog.js';
import { em, uiEm } from '../config/emojiHelper.js';
import { sanitizeUserId, ensureUserInitialized } from './profileService.js';
import { getUserPartyRecord } from './partyService.js';
import { compileCombatant } from './battleEngine/statsCompiler.js';
import { applyFatigueToCombatant, simulateTeamBattle } from './battleEngine/teamBattleService.js';
import { getCachedTurnBuffer, setCachedTurnBuffer } from './battleEngine/battleLogStore.js';
import { withCanvasRenderSlot } from '../canvas/drawUtils.js';
import { renderTeamBattleCard } from '../canvas/teamBattleRenderer.js';
import { grantCombatBondPoints, applyAllSourceLtBonus, getActivePetBondBuffs } from './petBondService.js';
import { getRuntimeConfig } from './runtimeConfigService.js';
import { getActivePetDiscontentState, consumeSouvenirBuff } from './quanliService.js';
import { tryGrantResetCardDrop, SPIRIT_VEIN_SP_PLUS_TIERS } from '../data/v23ResetDropCatalog.js';

export const GOLDEN_HOURS_VN = [8, 12, 18, 20, 21, 22];
export const VEIN_SLOTS_PER_HOUR = 4;
export const FATIGUE_GAIN_PER_CAPTURE = 25;
export const FATIGUE_PVP_ROBBED_HEAL = 15;
export const FATIGUE_MAX_PCT = 90;
export const FATIGUE_DECAY_PER_HOUR = 10;
export const VEIN_RESET_DROP_MIN_HOLD_MINUTES = 15;

async function withVeinLock(key, fn) {
  return withGlobalUserLock(key || '~vein_global', fn);
}

/**
 * Xây dựng snapshot PvP cho phe thủ mỏ Linh Mạch:
 * - Bảo toàn đầy đủ `phapTuong`, `phapTuongEffects`, `ptCritRatePreScaled`, `signatureSetBonus`, `bonusCrit`.
 * - Đánh dấu `fatigueApplied: true` vì `challengerUnits` đã được `applyFatigueToCombatant` trừ % mệt mỏi 1 lần khi công mỏ.
 */
export function buildHolderSnapshotUnit(u, isLeader = false) {
  return {
    id: u.id,
    name: u.name,
    avatarUrl: u.avatarUrl || null,
    petType: u.petType || u.pet?.pet_type || 'hoa_thach_nham_nham',
    isEvolved: Boolean(u.isEvolved || u.pet?.is_evolved),
    isHonNguyen: Boolean(u.isHonNguyen || u.pet?.is_hon_nguyen || u.pet?.isHonNguyen),
    petRarity: u.petRarity || u.pet?.rarity || 'Phàm Phẩm',
    petRarityKey: u.petRarityKey || u.pet?.rarity_key || 'common',
    ultimateDef: u.ultimateDef || u.state?.ultimate?.ultDef || null,
    ultimateActive: Boolean(u.state?.ultimate?.active || u.ultimateActive),
    setBonus: u.setBonus || null,
    signatureSetBonus: u.signatureSetBonus || null,
    phapTuong: u.phapTuong || null,
    phapTuongEffects: u.phapTuongEffects || null,
    ptCritRatePreScaled: Boolean(u.ptCritRatePreScaled || u.state?._ptCritRatePreScaled),
    bonusCrit: Number(u.bonusCrit || 0),
    pet: {
      ...(u.pet || {}),
      pet_type: u.pet?.pet_type || u.petType || 'hoa_thach_nham_nham',
      is_evolved: Boolean(u.isEvolved || u.pet?.is_evolved),
      evolved_at: u.pet?.evolved_at || u.evolved_at || null,
      is_hon_nguyen: Boolean(u.isHonNguyen || u.pet?.is_hon_nguyen || u.pet?.isHonNguyen),
      hon_nguyen_at: u.pet?.hon_nguyen_at || u.hon_nguyen_at || null,
      rarity_key: u.pet?.rarity_key || u.petRarityKey || 'common',
    },
    equipment: u.equipment || {},
    domainLoadout: (isLeader || u.slotIndex === 0) ? (u.domainLoadout || {}) : {},
    baseAtk: u.baseAtk ?? u.atk,
    baseDef: u.baseDef ?? u.def,
    baseSpd: u.baseSpd ?? u.spd,
    atk: u.atk,
    def: u.def,
    spd: u.spd,
    maxHp: u.maxHp,
    critRate: u.critRate || 0,
    powerScore: u.powerScore || 0,
    fatigueStacks: u.fatigueStacks || 0,
    fatiguePct: u.fatiguePct ?? u.fatiguePenaltyPct ?? 0,
    fatigueApplied: true,
  };
}

/**
 * Khôi phục đơn vị phòng thủ PvP từ `holder_snapshot` mà TUYỆT ĐỐI KHÔNG trừ Mệt Mỏi lần 2.
 * - Snapshot mới có `fatigueApplied: true` (hoặc snapshot cũ trong DB đã bị scale sẵn so với `baseAtk`):
 *   chuẩn hóa combat state với `fatiguePct: 0` rồi giữ nguyên `fatiguePct` hiển thị.
 * - Snapshot chưa scale (`fatigueApplied: false` hoặc raw stats): áp `applyFatigueToCombatant` ĐÚNG 1 LẦN (trần 90%).
 */
export function buildDefenderUnitFromSnapshot(u) {
  const rawPct = Number(
    u?.fatiguePct
    ?? u?.fatiguePenaltyPct
    ?? ((Number(u?.fatigueStacks || 0)) * FATIGUE_GAIN_PER_CAPTURE),
  );
  const snapPct = Math.min(FATIGUE_MAX_PCT, Math.max(0, Math.round(Number.isFinite(rawPct) ? rawPct : 0)));
  const snapStacks = snapPct > 0 ? Math.min(4, Math.ceil(snapPct / 25)) : 0;
  const mult = Math.max(0.10, 1 - snapPct / 100);
  const isLegacyAlreadyScaled = u?.fatigueApplied === undefined
    && snapPct > 0
    && Number.isFinite(Number(u?.baseAtk))
    && Number(u?.baseAtk) > 0
    && Number(u?.atk) < Number(u?.baseAtk)
    && Math.abs(Number(u?.atk) - Math.max(10, Math.round(Number(u.baseAtk) * mult))) <= 2;

  if (u?.fatigueApplied === true || isLegacyAlreadyScaled) {
    const normalized = applyFatigueToCombatant(u, { fatiguePct: 0 });
    return {
      ...normalized,
      fatiguePct: snapPct,
      fatiguePenaltyPct: snapPct,
      fatigueStacks: snapStacks,
      fatigueApplied: true,
    };
  }

  const scaled = applyFatigueToCombatant(u, { fatiguePct: snapPct });
  return {
    ...scaled,
    fatigueApplied: true,
  };
}

export function getVnHourInfo(date = new Date()) {
  const vn = new Date(date.getTime() + 7 * 3600 * 1000);
  const dateKey = vn.toISOString().slice(0, 10);
  const hour = vn.getUTCHours();
  const minute = vn.getUTCMinutes();
  const hourKey = `${dateKey}_${String(hour).padStart(2, '0')}`;
  const isGoldenHour = GOLDEN_HOURS_VN.includes(hour);

  // Start & end of current UTC+7 hour in real UTC timestamps
  const startUtcMs = Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate(), hour, 0, 0) - 7 * 3600 * 1000;
  const endUtcMs = startUtcMs + 60 * 60 * 1000;

  // Next golden hour label
  let nextHour = GOLDEN_HOURS_VN.find((h) => h > hour);
  const nextLabel = nextHour !== undefined ? `${String(nextHour).padStart(2, '0')}:00 hôm nay` : `${String(GOLDEN_HOURS_VN[0]).padStart(2, '0')}:00 ngày mai`;

  // Previous golden hour key (for consecutive fatigue check!)
  let prevHourKey = null;
  const curIdx = GOLDEN_HOURS_VN.indexOf(hour);
  if (curIdx > 0) {
    prevHourKey = `${dateKey}_${String(GOLDEN_HOURS_VN[curIdx - 1]).padStart(2, '0')}`;
  } else {
    const yesterdayVn = new Date(vn.getTime() - 24 * 3600 * 1000);
    const yKey = yesterdayVn.toISOString().slice(0, 10);
    prevHourKey = `${yKey}_${String(GOLDEN_HOURS_VN[GOLDEN_HOURS_VN.length - 1]).padStart(2, '0')}`;
  }

  return {
    dateKey,
    hour,
    minute,
    hourKey,
    prevHourKey,
    isGoldenHour,
    startsAtIso: new Date(startUtcMs).toISOString(),
    endsAtIso: new Date(endUtcMs).toISOString(),
    remainingMinutes: Math.max(0, Math.ceil((endUtcMs - date.getTime()) / 60000)),
    nextGoldenHourLabel: nextLabel,
  };
}

export function deterministicPickWeightedTier(hourKey, slotNum = 1) {
  const pool = V14_SPIRIT_VEIN_TIERS;
  const totalWeight = pool.reduce((sum, t) => sum + Math.max(0, Number(t.spawn_weight || 0)), 0) || 100;
  const hash = crypto.createHash('sha256').update(`sumi-vein-v147:${hourKey}:slot_${slotNum}`).digest();
  const roll = ((hash.readUInt32BE(0) % 10000) / 10000) * totalWeight;

  let acc = 0;
  for (const tier of pool) {
    acc += Math.max(0, Number(tier.spawn_weight || 0));
    if (roll < acc) return tier;
  }
  return pool[pool.length - 1];
}

export function computeCurrentFatigueInfo(fatRow, now = new Date()) {
  if (!fatRow) {
    return { fatiguePct: 0, remainingPowerPct: 100, nextDecayMinutes: 0, hoursToFullClear: 0 };
  }
  const econCfg = getRuntimeConfig('economy_misc');
  const fatiguePerCap = Number(econCfg.veinFatiguePerCap ?? FATIGUE_GAIN_PER_CAPTURE);
  const fatigueMax = Number(econCfg.veinFatigueMax ?? FATIGUE_MAX_PCT);
  const hasStoredPct = fatRow.fatigue_pct !== undefined && fatRow.fatigue_pct !== null;
  const rawStored = hasStoredPct
    ? Number(fatRow.fatigue_pct)
    : Number(fatRow.consecutive_wins || 0) * fatiguePerCap;
  const storedPct = Math.max(0, Math.min(fatigueMax, Math.round(Number(rawStored) || 0)));
  if (storedPct <= 0) {
    return { fatiguePct: 0, remainingPowerPct: 100, nextDecayMinutes: 0, hoursToFullClear: 0 };
  }

  const refRaw = fatRow.fatigue_updated_at || fatRow.updated_at || now;
  const refMs = new Date(refRaw).getTime();
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const elapsedMs = Number.isFinite(refMs) ? Math.max(0, nowMs - refMs) : 0;
  const elapsedHours = Math.floor(elapsedMs / 3600000);
  const fatiguePct = Math.max(0, Math.min(FATIGUE_MAX_PCT, storedPct - elapsedHours * FATIGUE_DECAY_PER_HOUR));
  const nextDecayMinutes = fatiguePct > 0
    ? Math.max(1, Math.ceil((3600000 - (elapsedMs % 3600000)) / 60000))
    : 0;
  const hoursToFullClear = fatiguePct > 0 ? Math.ceil(fatiguePct / FATIGUE_DECAY_PER_HOUR) : 0;

  return {
    fatiguePct,
    remainingPowerPct: Math.max(0, 100 - fatiguePct),
    nextDecayMinutes,
    hoursToFullClear,
  };
}

export function resolveBossRarityKey(tierCode) {
  const code = String(tierCode || '').toUpperCase().trim();
  if (code === 'F') return 'common';
  if (code === 'E') return 'rare';
  if (code === 'D' || code === 'C') return 'epic';
  if (code === 'B' || code === 'A') return 'mythic';
  if (code === 'S' || code === 'S+') return 'unique_supreme';
  if (code === 'SS' || code === 'SS+' || code === 'SSS' || code === 'SSS+') return 'evolved_supreme';
  return 'mythic';
}

export function buildBossCombatant(tier) {
  const bossDomain = tier.domain_id ? DOMAIN_BY_ID[tier.domain_id] : null;
  const bossSense = tier.sense_id ? DIVINE_SENSE_BY_ID[tier.sense_id] : null;
  const bossRealm = tier.realm_id ? DIVINE_REALM_BY_ID[tier.realm_id] : null;
  const startShield = Math.round(Number(tier.stats.hp || 0) * Number(tier.start_shield_pct || 0));
  const dmgRedPct = Number(tier.damage_reduction_pct || 0);
  const initialState = {};
  if (dmgRedPct > 0) {
    initialState.damageReductionPct = dmgRedPct;
    initialState.damageReductionTurns = 99;
  }
  const bossRarityKey = tier.rarity_key || resolveBossRarityKey(tier.tier_code);

  return {
    id: `boss_${tier.boss_id}`,
    name: `[BOSS ${tier.tier_code}] ${tier.boss_name}`,
    avatarUrl: null,
    isBoss: true,
    bossTierCode: tier.tier_code,
    bossImageFile: `veins/${tier.boss_id}.png`,
    petType: tier.boss_id,
    petRarityKey: bossRarityKey,
    pet: {
      pet_type: tier.boss_id,
      pet_name: tier.boss_name,
      element: tier.element,
      rarity: tier.tier_group === 'high' ? 'Thần Thoại' : 'Tiên Phẩm',
      rarity_key: bossRarityKey,
      level: tier.tier_group === 'high' ? 100 : 60,
      star: tier.tier_group === 'high' ? 10 : 5,
    },
    equipment: {},
    domainLoadout: (bossDomain || bossSense || bossRealm)
      ? { domain: bossDomain || null, sense: bossSense || null, realm: bossRealm || null }
      : {},
    bossConfig: {
      reflectPct: Number(tier.reflect_pct || 0),
      ccImmuneBasic: Boolean(tier.cc_immune_basic),
      ccImmuneAll: Boolean(tier.cc_immune_all),
      ccResistPct: Number(tier.cc_resist_pct || 0),
      dotResistPct: Number(tier.dot_resist_pct || 0),
      trueDamageResistPct: Number(tier.true_damage_resist_pct || 0),
      turnCleanse: Number(tier.turn_cleanse || 0),
      turnHealPct: Number(tier.turn_heal_pct || 0),
      turnShieldInterval: Number(tier.turn_shield_interval || 0),
      turnShieldPct: Number(tier.turn_shield_pct || 0),
      defPiercePct: Number(tier.def_pierce_pct || 0),
      shieldPiercePct: Number(tier.shield_pierce_pct || 0),
      lifestealPct: Number(tier.lifesteal_pct || 0),
      stunChance: Number(tier.stun_chance || 0),
      healRedOnHitPct: Number(tier.heal_red_on_hit_pct || 0),
      defDebuffOnHitPct: Number(tier.def_debuff_on_hit_pct || 0),
      burnOnHitPct: Number(tier.burn_on_hit_pct || 0),
      antiImmortalityStartTurns: Number(tier.anti_immortality_start_turns || 0),
      reviveHpPct: Number(tier.revive_hp_pct || 0),
      reviveShieldPct: Number(tier.revive_shield_pct || 0),
    },
    atk: tier.stats.atk,
    def: tier.stats.def,
    spd: tier.stats.spd,
    maxHp: tier.stats.hp,
    currentHp: tier.stats.hp,
    shield: startShield,
    critRate: Number(tier.crit_rate || (tier.tier_group === 'high' ? 0.22 : 0.12)),
    aoeSplashPct: Number(tier.aoe_splash_pct || 0),
    powerScore: tier.boss_power,
    ...(Object.keys(initialState).length > 0 ? { statePatch: initialState } : {}),
  };
}

/**
 * Tất toán lượng Linh Thạch tích lũy cho đội đang giữ mỏ từ `last_settled_at` -> `settleUntil`.
 * Chia đều cho từng thành viên trong đội + thưởng thêm 15% vào Ngân Khố Gia Tộc nếu cả đội cùng Clan!
 */
export async function settleVeinIncomeSegment(session, settleUntilDate = new Date(), markSettled = false, opts = {}) {
  const db = opts.supabase !== undefined ? opts.supabase : supabase;
  if (!db || !session) return { paidTotal: 0, perMember: 0, clanBonus: 0, minutes: 0, resetCardDrops: [] };

  return withVeinLock(`~vein_settle:${session.session_id}`, async () => {
    const { data: fresh } = await db
      .from('spirit_vein_sessions')
      .select('*')
      .eq('session_id', session.session_id)
      .maybeSingle();

    const cur = fresh || session;
    if (markSettled && cur.status === 'settled') {
      return { paidTotal: 0, perMember: 0, clanBonus: 0, minutes: 0, resetCardDrops: [] };
    }

    const endCap = Math.min(settleUntilDate.getTime(), new Date(cur.ends_at).getTime());
    const startMs = cur.last_settled_at
      ? new Date(cur.last_settled_at).getTime()
      : (cur.captured_at ? new Date(cur.captured_at).getTime() : endCap);

    const minutes = Math.max(0, Math.floor((endCap - startMs) / 60000));
    const members = Array.isArray(cur.holder_member_ids) ? cur.holder_member_ids.filter(Boolean) : [];
    let paidTotal = 0;
    let perMember = 0;
    let clanBonus = 0;
    const resetCardDrops = [];

    if (minutes > 0 && members.length > 0) {
      paidTotal = minutes * Number(cur.lt_per_min || 6);
      perMember = Math.floor(paidTotal / members.length);

      const nowIso = new Date().toISOString();
      if (perMember > 0) {
        const isSpPlusVein = SPIRIT_VEIN_SP_PLUS_TIERS.has(String(cur.tier_code || '').trim());
        // Chống farm thẻ Reset bằng cướp/bỏ mỏ mỗi 1 phút: chỉ roll khi tất toán cuối giờ (markSettled)
        // HOẶC khi giữ mỏ thực sự >= 15 phút (và không phải tự ý bỏ mỏ đi /explorer).
        const eligibleForResetDrop = isSpPlusVein
          && (Boolean(markSettled) || (!opts.skipResetCardDrop && minutes >= VEIN_RESET_DROP_MIN_HOLD_MINUTES));
        const dropRng = typeof opts.dropRng === 'function'
          ? opts.dropRng
          : (typeof opts.rng === 'function' ? opts.rng : Math.random);

        for (const uid of members) {
          const ltRes = db === _supabase
            ? await applyAllSourceLtBonus(uid, perMember).catch(() => ({ finalLt: perMember }))
            : { finalLt: perMember };
          const memberPayout = Number(ltRes?.finalLt || perMember);
          if (memberPayout > 0) {
            await adjustUserLinhThachAtomic(uid, memberPayout, { client: db });
          }
          if (eligibleForResetDrop) {
            const crossDrop = await tryGrantResetCardDrop(db, uid, 'life_skill', { rng: dropRng });
            if (crossDrop.granted || crossDrop.capped) {
              resetCardDrops.push({
                user_id: uid,
                item_id: crossDrop.itemId,
                granted: Boolean(crossDrop.granted),
                capped: Boolean(crossDrop.capped),
              });
            }
          }
        }
      }

      // Bonus +15% vào Ngân Khố Gia Tộc nếu có holder_clan_id (cả đội chung Gia Tộc)
      if (cur.holder_clan_id) {
        clanBonus = Math.floor(paidTotal * 0.15);
        if (clanBonus > 0) {
          for (let attempt = 0; attempt < 3; attempt += 1) {
            const { data: clan } = await db
              .from('clans')
              .select('clan_treasury')
              .eq('clan_id', cur.holder_clan_id)
              .maybeSingle();
            if (!clan) break;
            const prevTreasury = Number(clan.clan_treasury || 0);
            const { data: updatedClan, error: clanErr } = await db
              .from('clans')
              .update({ clan_treasury: prevTreasury + clanBonus, updated_at: nowIso })
              .eq('clan_id', cur.holder_clan_id)
              .eq('clan_treasury', prevTreasury)
              .select('clan_id')
              .maybeSingle();
            if (!clanErr && updatedClan) break;
          }
        }
      }
    }

    const nextSettledIso = minutes > 0
      ? new Date(startMs + minutes * 60000).toISOString()
      : (cur.last_settled_at || new Date(endCap).toISOString());

    await db
      .from('spirit_vein_sessions')
      .update({
        last_settled_at: nextSettledIso,
        total_lt_paid: Number(cur.total_lt_paid || 0) + paidTotal,
        status: markSettled ? 'settled' : cur.status,
        updated_at: new Date().toISOString(),
      })
      .eq('session_id', cur.session_id);

    return { paidTotal, perMember, clanBonus, minutes, resetCardDrops };
  });
}

/**
 * Tự động tất toán mọi phiên Linh Mạch đã hết hạn (dùng bởi Cron 12m & trước mọi thao tác /linhmach).
 */
export async function settleExpiredSpiritVeins(now = new Date(), opts = {}) {
  const db = opts.supabase !== undefined ? opts.supabase : supabase;
  if (!db) return [];
  return withVeinLock('~vein_expire', async () => {
    const nowIso = now.toISOString();
    const { data: expired } = await db
      .from('spirit_vein_sessions')
      .select('*')
      .eq('status', 'active')
      .lte('ends_at', nowIso);

    const settled = [];
    for (const s of expired || []) {
      const res = await settleVeinIncomeSegment(s, now, true, opts);
      settled.push({ session_id: s.session_id, slot_key: s.slot_key, tier_code: s.tier_code, ...res });
    }
    return settled;
  });
}

/**
 * Khi người chơi xuất phát /explorer trong lúc đang giữ Linh Mạch:
 * Tự động hủy trấn giữ mỏ Linh Mạch (tất toán phần phút đã giữ trước đó nếu có) NHƯNG GIỮ NGUYÊN độ Mệt Mỏi (+25%/mỏ đã cộng, không heal)!
 */
export async function forfeitUserSpiritVeinsForExplorer(userId, now = new Date()) {
  const cleanId = sanitizeUserId(userId || '');
  if (!cleanId || !supabase) return [];

  const { data: activeRows } = await supabase
    .from('spirit_vein_sessions')
    .select('*')
    .eq('status', 'active');

  const heldRows = (activeRows || []).filter((r) => {
    const members = Array.isArray(r.holder_member_ids) ? r.holder_member_ids.map(String) : [];
    return r.holder_leader_id === cleanId || members.includes(cleanId);
  });

  const cancelled = [];
  const nowIso = now.toISOString();
  for (const vein of heldRows) {
    await settleVeinIncomeSegment(vein, now, false, { skipResetCardDrop: true }).catch(() => {});
    const oldMembers = Array.isArray(vein.holder_member_ids) ? vein.holder_member_ids.filter(Boolean) : [];
    const remainingMembers = oldMembers.filter((uid) => String(uid) !== cleanId);
    const shouldClearWholeMine = vein.holder_leader_id === cleanId || remainingMembers.length === 0;

    if (shouldClearWholeMine) {
      await supabase
        .from('spirit_vein_sessions')
        .update({
          holder_party_id: null,
          holder_leader_id: null,
          holder_clan_id: null,
          holder_member_ids: [],
          holder_snapshot: [],
          captured_at: null,
          last_settled_at: null,
          updated_at: nowIso,
        })
        .eq('session_id', vein.session_id);
    } else {
      const nextSnapshot = (Array.isArray(vein.holder_snapshot) ? vein.holder_snapshot : [])
        .filter((u) => String(u?.id) !== cleanId);
      await supabase
        .from('spirit_vein_sessions')
        .update({
          holder_member_ids: remainingMembers,
          holder_snapshot: nextSnapshot,
          updated_at: nowIso,
        })
        .eq('session_id', vein.session_id);
    }

    cancelled.push({
      session_id: vein.session_id,
      slot_key: vein.slot_key,
      tier_code: vein.tier_code,
      boss_name: vein.boss_name,
      cleared_mine: shouldClearWholeMine,
    });
  }

  return cancelled;
}

/**
 * Lấy trạng thái 3 Linh Mạch hiện tại (tự mở nếu đang trong 6 Khung Giờ Vàng hoặc forceOpen).
 */
export async function getSpiritVeinsOverview(userId = null, opts = {}) {
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Supabase chưa sẵn sàng.' };

  const now = opts.now instanceof Date ? opts.now : new Date();
  if (!opts.skipSettleExpired) {
    await settleExpiredSpiritVeins(now);
  }

  const info = getVnHourInfo(now);
  const canOpen = info.isGoldenHour || Boolean(opts.forceOpen);
  const activeVeins = [];

  if (canOpen) {
    const { data: existingRows } = await supabase
      .from('spirit_vein_sessions')
      .select('*')
      .eq('hour_key', info.hourKey);

    const bySlotKey = new Map((existingRows || []).map((r) => [r.slot_key, r]));
    const legacyLow = bySlotKey.get(`${info.hourKey}_low`) || null;
    const legacyHigh = bySlotKey.get(`${info.hourKey}_high`) || null;

    const slotSpecs = (legacyLow || legacyHigh)
      ? [
          { slotIndex: 1, slotKey: legacyLow ? `${info.hourKey}_low` : `${info.hourKey}_slot_1`, existing: legacyLow || bySlotKey.get(`${info.hourKey}_slot_1`) },
          { slotIndex: 2, slotKey: legacyHigh ? `${info.hourKey}_high` : `${info.hourKey}_slot_2`, existing: legacyHigh || bySlotKey.get(`${info.hourKey}_slot_2`) },
          { slotIndex: 3, slotKey: `${info.hourKey}_slot_3`, existing: bySlotKey.get(`${info.hourKey}_slot_3`) },
          { slotIndex: 4, slotKey: `${info.hourKey}_slot_4`, existing: bySlotKey.get(`${info.hourKey}_slot_4`) },
        ]
      : [1, 2, 3, 4].map((idx) => ({
          slotIndex: idx,
          slotKey: `${info.hourKey}_slot_${idx}`,
          existing: bySlotKey.get(`${info.hourKey}_slot_${idx}`) || null,
        }));

    for (const sp of slotSpecs) {
      let row = sp.existing;
      if (!row) {
        const forcedCode = opts.forceTiers?.[sp.slotIndex] || opts.forceTiers?.[String(sp.slotIndex)];
        const tier = (forcedCode ? V14_SPIRIT_VEIN_TIERS.find((t) => t.tier_code === forcedCode) : null)
          || deterministicPickWeightedTier(info.hourKey, sp.slotIndex);

        const { data: inserted } = await supabase
          .from('spirit_vein_sessions')
          .upsert({
            slot_key: sp.slotKey,
            hour_key: info.hourKey,
            tier_group: tier.tier_group,
            tier_code: tier.tier_code,
            boss_id: tier.boss_id,
            boss_name: tier.boss_name,
            boss_power: tier.boss_power,
            lt_per_min: tier.lt_per_min,
            starts_at: info.startsAtIso,
            ends_at: info.endsAtIso,
            holder_member_ids: [],
            status: 'active',
          }, { onConflict: 'slot_key' })
          .select('*')
          .single();
        row = inserted;
      }
      if (row) activeVeins.push({ ...row, slot_index: sp.slotIndex });
    }
  }

  // Tính Fatigue theo giờ (-10%/giờ)
  let userFatigueInfo = computeCurrentFatigueInfo(null, now);
  const cleanId = sanitizeUserId(userId || '');
  if (cleanId) {
    const { data: fat } = await supabase
      .from('spirit_vein_fatigue')
      .select('consecutive_wins, fatigue_pct, fatigue_updated_at, last_hour_key, last_slot_hour, updated_at')
      .eq('user_id', cleanId)
      .maybeSingle();
    userFatigueInfo = computeCurrentFatigueInfo(fat, now);
  }
  const econCfg = getRuntimeConfig('economy_misc');
  const fatiguePerCap = Number(econCfg.veinFatiguePerCap ?? FATIGUE_GAIN_PER_CAPTURE);
  const fatigueMax = Number(econCfg.veinFatigueMax ?? FATIGUE_MAX_PCT);
  const userFatiguePct = userFatigueInfo.fatiguePct;
  const userFatigueStacks = userFatiguePct > 0 ? Math.min(4, Math.ceil(userFatiguePct / Math.max(1, fatiguePerCap))) : 0;

  const lt = em('su_linhthach');
  if (!canOpen) {
    return {
      success: true,
      is_open: false,
      hour_key: info.hourKey,
      golden_hours: GOLDEN_HOURS_VN,
      next_golden_hour: info.nextGoldenHourLabel,
      user_fatigue_pct: userFatiguePct,
      user_fatigue_info: userFatigueInfo,
      user_fatigue_stacks: userFatigueStacks,
      veins: [],
      title: `${em('vein_mine_sssp', em('vein_mine_sp'))} CHIẾM ĐOẠT LINH MẠCH — NGOÀI KHUNG GIỜ VÀNG`,
      description: [
        `• Hiện tại đang ngoài khung giờ mở Linh Mạch.`,
        `• **6 Khung Giờ Vàng mỗi ngày (UTC+7):** \`08:00\`, \`12:00\`, \`18:00\`, \`20:00\`, \`21:00\`, \`22:00\` *(mỗi đợt mở 60 phút gồm **4 Mỏ** xuất hiện theo tỉ lệ Hạng F → SSS+)*.`,
        `• **Đợt tiếp theo:** **${info.nextGoldenHourLabel}**`,
        `• **Tỉ lệ ra mỏ:** F \`17%\` • E \`16%\` • D \`15%\` • C \`13%\` • B \`10%\` • A \`8%\` • S \`6%\` • S+ \`5%\` • SS \`4%\` • SS+ \`3%\` • SSS \`2%\` • SSS+ \`1%\``,
        userFatiguePct > 0
          ? `• ${uiEm('ui_warn')} **Mệt mỏi hiện tại:** **-${userFatiguePct}%** *(tối đa **${fatigueMax}%**, giảm **-10%/giờ**, giảm tiếp sau **${userFatigueInfo.nextDecayMinutes} phút**, hồi sạch sau ~**${userFatigueInfo.hoursToFullClear} giờ**)*.`
          : `• Hãy tranh thủ lập Tổ Đội 3 người bằng \`/party\` trước giờ mở mỏ nhé!`,
      ].join('\n'),
    };
  }

  const nowMs = now.getTime();
  let personalHeldCount = 0;
  let personalAccrued = 0;
  let personalProjected = 0;

  const enrichedVeins = activeVeins.map((v) => {
    const members = Array.isArray(v.holder_member_ids) ? v.holder_member_ids.filter(Boolean) : [];
    const memberCount = members.length;
    let accruedPerMember = 0;
    let projectedPerMember = 0;

    if (v.holder_leader_id && memberCount > 0) {
      const capMs = v.captured_at ? new Date(v.captured_at).getTime() : nowMs;
      const settledMs = v.last_settled_at ? new Date(v.last_settled_at).getTime() : 0;
      const startMs = Math.max(capMs, settledMs);
      const endMs = v.ends_at ? new Date(v.ends_at).getTime() : nowMs;
      const effectiveNowMs = Math.min(nowMs, endMs);
      const heldMins = Math.max(0, Math.floor((effectiveNowMs - startMs) / 60000));
      const totalProjectedMins = Math.max(0, Math.floor((endMs - startMs) / 60000));
      const rate = Number(v.lt_per_min || 6);
      accruedPerMember = Math.floor((heldMins * rate) / memberCount);
      projectedPerMember = Math.floor((totalProjectedMins * rate) / memberCount);

      if (cleanId && members.includes(cleanId)) {
        personalHeldCount += 1;
        personalAccrued += accruedPerMember;
        personalProjected += projectedPerMember;
      }
    }

    return {
      ...v,
      accrued_per_member: accruedPerMember,
      projected_per_member: projectedPerMember,
    };
  });

  const bondInfo = cleanId ? await getActivePetBondBuffs(cleanId).catch(() => null) : null;
  const bondLtPct = Number(bondInfo?.buffs?.allSourceLtPct || 0);

  const tierByCode = Object.fromEntries(V14_SPIRIT_VEIN_TIERS.map((t) => [t.tier_code, t]));
  const mineBlocks = enrichedVeins.map((v) => {
    const icon = em(v.boss_id || 'vein_mine_f', em('vein_mine_sp', em('vein_mine_f')));
    const memberCount = (v.holder_member_ids || []).length;
    const holderTxt = v.holder_leader_id
      ? `${uiEm('ui_flag_capture')} Đang chiếm bởi đội <@${v.holder_leader_id}> (${memberCount} người${v.holder_clan_id ? ` • ${em('su_clan_castle')} Gia Tộc \`${v.holder_clan_id}\`` : ''})`
      : `${em('su_shield_def')} **Chưa có chủ** *(Đánh Boss 3v1 để chiếm ngay!)*`;
    const incomeTxt = v.holder_leader_id
      ? `• Đã tích lũy: **+${v.accrued_per_member.toLocaleString('vi-VN')}** ${lt}/người • Dự kiến: **~${v.projected_per_member.toLocaleString('vi-VN')}** ${lt}/người *(chia đều ${memberCount} người)*`
      : null;
    const haxSummary = tierByCode[v.tier_code]?.hax_summary || null;

    return [
      `${icon} **[MỎ #${v.slot_index} — HẠNG ${v.tier_code}] ${v.boss_name}**`,
      `• Lực Chiến Boss: **${Number(v.boss_power).toLocaleString('vi-VN')}** • Sản Lượng: **${v.lt_per_min} ${lt}/phút** *(chia đều đội +15% Ngân Khố Tộc nếu cùng Clan)*`,
      haxSummary ? `• ${em('su_sparkle')} HAX Boss: *${haxSummary}*` : null,
      `• Trạng Thái: ${holderTxt}`,
      incomeTxt,
    ].filter(Boolean).join('\n');
  });

  const closeHourStr = `${String((info.hour + 1) % 24).padStart(2, '0')}:00`;
  const personalLine = personalHeldCount > 0
    ? `${lt} **Tổng Của Bạn (${personalHeldCount} mỏ):** Đã tích lũy **+${personalAccrued.toLocaleString('vi-VN')}** ${lt} • Dự kiến hết giờ: **~${personalProjected.toLocaleString('vi-VN')}** ${lt} *(đã chia đội${bondLtPct > 0 ? ` • nhận thêm +${bondLtPct}% Thiện Cảm Pet khi chốt` : ''}, tự trả lúc \`${closeHourStr}\`)*`
    : null;

  const fatigueLine = userFatiguePct > 0
    ? `${uiEm('ui_warn')} **Mệt Mỏi Hiện Tại:** **-${userFatiguePct}% Chiến Lực** *(Còn **${userFatigueInfo.remainingPowerPct}%** sức mạnh • Trần **${fatigueMax}%**, tự giảm **-10%/giờ**, giảm tiếp sau **${userFatigueInfo.nextDecayMinutes} phút**, hồi sạch sau ~**${userFatigueInfo.hoursToFullClear} giờ**)*`
    : `${em('su_sparkle')} **Trạng Thái Chiến Đấu:** Sung mãn (**100% Chiến Lực**, 0% Mệt Mỏi • mỗi mỏ thắng **+${fatiguePerCap}%**, trần **${fatigueMax}%**, giảm **-10%/giờ**).`;

  const description = [
    `${uiEm('ui_clock_timer')} **Khung Giờ Vàng:** \`${String(info.hour).padStart(2, '0')}:00 – ${closeHourStr}\` *(Còn **${info.remainingMinutes} phút** • 4 Mỏ/đợt • Tỉ lệ SSS+ **1%**)*`,
    '',
    mineBlocks.join('\n\n───────────────────\n\n'),
    '',
    personalLine,
    fatigueLine,
    '',
    `*Bấm **[${em('su_crossed_swords')} Chiếm Mỏ #1..#4]** bên dưới (hỗ trợ cả đi lẻ hoặc Tổ Đội 3 người \`/party\`)!*`,
  ].filter((x) => x !== null).join('\n');

  return {
    success: true,
    is_open: true,
    hour_key: info.hourKey,
    remaining_minutes: info.remainingMinutes,
    user_fatigue_pct: userFatiguePct,
    user_fatigue_info: userFatigueInfo,
    user_fatigue_stacks: userFatigueStacks,
    personal_held_count: personalHeldCount,
    personal_accrued_lt: personalAccrued,
    personal_projected_lt: personalProjected,
    veins: enrichedVeins,
    title: `${em('vein_mine_sp')} CHIẾM ĐOẠT LINH MẠCH — ĐANG MỞ (${String(info.hour).padStart(2, '0')}:00)`,
    description,
    message: description,
  };
}

/**
 * Kiểm tra xem có thành viên nào trong đội đang có Pet chính bận đi /explorer hoặc bị trọng thương không.
 */
async function checkTeamPetsReady(memberIds) {
  const { data: activePets } = await supabase
    .from('user_pets')
    .select('user_id, pet_name, status, discontent, pet_rarity')
    .in('user_id', memberIds)
    .eq('is_active', true);

  const petMap = new Map((activePets || []).map((p) => [p.user_id, p]));
  for (const uid of memberIds) {
    const p = petMap.get(uid);
    if (!p) return { ok: false, message: `<@${uid}> chưa có Linh Thú xuất trận nào!` };
    if (p.status === 'exploring') {
      return {
        ok: false,
        error: 'PET_BUSY_EXPLORING',
        message: `Linh Thú chính **${p.pet_name}** của <@${uid}> đang đi **Khám Phá Bản Đồ** (\`/explorer\`)! Hãy đổi sang Linh Thú phụ khác bằng \`/linhthu\` trước khi đi Địa Mạch.`,
      };
    }
    if (p.status === 'injured') {
      return {
        ok: false,
        error: 'PET_INJURED',
        message: `Linh Thú chính **${p.pet_name}** của <@${uid}> đang bị **Trọng Thương**! Hãy dùng **Cửu Chuyển Hoàn Hồn Lộ** trong \`/explorer\` hoặc đổi Linh Thú khác.`,
      };
    }
    const discState = await getActivePetDiscontentState(uid).catch(() => null);
    if (discState?.isStrike) {
      return {
        ok: false,
        error: 'PET_DISCONTENT_STRIKE',
        discontent: discState.discontent,
        message: `Linh Thú chính **${p.pet_name}** của <@${uid}> đang **Đình Công (100% Khó Chịu)**! Hãy mở \`/quanli\` dùng **Bồi Thường Khẩn** để hạ \`100% -> 65%\` trước khi đi Địa Mạch.`,
      };
    }
  }
  return { ok: true };
}

/**
 * Tổ đội (hoặc cá nhân) khiêu chiến Mỏ #1 / #2 / #3 (hoặc tham số cũ 'low'/'high').
 */
export async function challengeSpiritVein(userId, rawSlotOrGroup = 1, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID không hợp lệ.' };
  const cleanOwner = opts.ownerId ? sanitizeUserId(opts.ownerId) : null;
  if (cleanOwner && cleanOwner !== cleanId) {
    return {
      success: false,
      status: 403,
      error: 'NOT_COMMAND_OWNER',
      message: `${uiEm('ui_warn')} Bảng \`/linhmach\` này thuộc về <@${cleanOwner}>. Hãy tự gõ \`/linhmach\` để khiêu chiến Linh Mạch nhé!`,
    };
  }
  if (!supabase) return { success: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Supabase chưa sẵn sàng.' };

  const targetStr = String(rawSlotOrGroup ?? '1').trim().toLowerCase();
  const slotMatch = targetStr.match(/^(?:slot_)?([1-4])$/);
  const requestedSlot = slotMatch ? Number(slotMatch[1]) : null;
  const legacyGroup = targetStr === 'high' ? 'high' : (targetStr === 'low' ? 'low' : null);
  const lockKey = requestedSlot ? `~vein:slot_${requestedSlot}` : `~vein:${legacyGroup || 'slot_1'}`;
  const now = opts.now instanceof Date ? opts.now : new Date();

  await settleExpiredSpiritVeins(now);

  // Khóa theo toàn bộ thành viên tổ đội TRƯỚC khi khóa ô mỏ (`userId < ~vein:slot_N`) để:
  // 1) Chống đánh song song 2 mỏ khác nhau né +25% Mệt Mỏi và ghi đè `spirit_vein_fatigue`.
  // 2) Đảm bảo thứ tự khóa toàn cục không bao giờ gây LOCK_ORDER_VIOLATION / deadlock.
  let initialParty = await getUserPartyRecord(cleanId);
  let lockedMemberIds = initialParty ? initialParty.member_ids.slice(0, 3) : [cleanId];
  let challengeOutcome = null;

  for (let lockAttempt = 0; lockAttempt < 2; lockAttempt += 1) {
    let retryMembers = null;

    challengeOutcome = await withGlobalUserLock(lockedMemberIds, async () => {
      const party = await getUserPartyRecord(cleanId);
      if (party && party.leader_id !== cleanId) {
        return {
          earlyReturn: {
            success: false,
            status: 403,
            error: 'ONLY_LEADER_CAN_CHALLENGE',
            message: `Chỉ **Đội Trưởng** (<@${party.leader_id}>) mới có thể phát lệnh dẫn cả Tổ Đội đi chiếm Linh Mạch!`,
          },
        };
      }

      const memberIds = party ? party.member_ids.slice(0, 3) : [cleanId];
      const lockedSet = new Set(lockedMemberIds.map(String));
      const membershipChanged = memberIds.length !== lockedMemberIds.length
        || memberIds.some((uid) => !lockedSet.has(String(uid)));
      if (membershipChanged && lockAttempt === 0) {
        retryMembers = memberIds;
        return null;
      }

      const veinResult = await withVeinLock(lockKey, async () => {
        const overview = await getSpiritVeinsOverview(cleanId, { now, forceOpen: opts.forceOpen, forceTiers: opts.forceTiers, skipSettleExpired: true });
        if (!overview.success) return { earlyReturn: overview };
        if (!overview.is_open) {
          return { earlyReturn: { success: false, status: 400, error: 'VEIN_CLOSED', message: overview.description } };
        }

        const veins = overview.veins || [];
        let vein = null;
        if (requestedSlot) {
          vein = veins.find((v) => Number(v.slot_index) === requestedSlot) || veins[requestedSlot - 1] || null;
        } else if (legacyGroup === 'high') {
          vein = veins.find((v) => v.tier_group === 'high') || veins[veins.length - 1] || null;
        } else {
          vein = veins.find((v) => v.tier_group === 'low') || veins[0] || null;
        }
        if (!vein) {
          return { earlyReturn: { success: false, status: 404, error: 'VEIN_NOT_FOUND', message: 'Không tìm thấy mỏ Linh Mạch hiện tại.' } };
        }

        // Chặn bất kỳ thành viên nào (kể cả cựu đồng đội đã rời party) tự tấn công mỏ mình đang trấn giữ
        const holderIds = new Set(
          [
            ...(Array.isArray(vein.holder_member_ids) ? vein.holder_member_ids : []),
            vein.holder_leader_id,
          ].filter(Boolean).map(String),
        );
        const overlappingMemberId = memberIds.find((uid) => holderIds.has(String(uid)));
        if (overlappingMemberId) {
          return {
            earlyReturn: {
              success: false,
              status: 400,
              error: 'ALREADY_HOLDING_VEIN',
              message: `Thành viên <@${overlappingMemberId}> trong đội của bạn đang trấn giữ **Mỏ #${vein.slot_index || 1} — Linh Mạch Hạng ${vein.tier_code}** rồi!`,
            },
          };
        }

        // Kiểm tra trạng thái Pet đang bận khám phá / trọng thương
        const readyCheck = await checkTeamPetsReady(memberIds);
        if (!readyCheck.ok) {
          return { earlyReturn: { success: false, status: 400, error: readyCheck.error || 'TEAM_NOT_READY', message: readyCheck.message } };
        }

        const info = getVnHourInfo(now);

        // Đọc Fatigue (% mệt mỏi hồi phục -10%/giờ) cho từng thành viên (đã được khóa theo user_id ở vòng ngoài)
        const { data: fatRows } = await supabase
          .from('spirit_vein_fatigue')
          .select('user_id, consecutive_wins, fatigue_pct, fatigue_updated_at, last_hour_key, last_slot_hour, updated_at')
          .in('user_id', memberIds);
        const fatMap = new Map((fatRows || []).map((f) => [String(f.user_id), f]));

        // Compile chiến sĩ phe Công
        const challengerUnits = [];
        const { data: memberUsers } = await supabase.from('users').select('user_id, clan_id').in('user_id', memberIds);
        const clanSet = new Set((memberUsers || []).map((u) => u.clan_id).filter(Boolean));
        const sharedClanId = (clanSet.size === 1 && (memberUsers || []).length === memberIds.length)
          ? Array.from(clanSet)[0]
          : null;

        for (const uid of memberIds) {
          await ensureUserInitialized(uid, {});
          const compiled = await compileCombatant(uid, 'attacker');
          const fi = computeCurrentFatigueInfo(fatMap.get(String(uid)), now);
          challengerUnits.push(applyFatigueToCombatant(compiled, { fatiguePct: fi.fatiguePct }));
        }

        // Xác định phe Thủ: BOSS Linh Mạch (nếu mỏ trống) HOẶC Snapshot đội đang giữ mỏ (3v3!)
        // Dùng buildDefenderUnitFromSnapshot để KHÔNG trừ Mệt Mỏi lần 2 lên snapshot đã scale sẵn!
        let defenderUnits = [];
        let isPvpTakeover = false;
        if (vein.holder_leader_id && Array.isArray(vein.holder_snapshot) && vein.holder_snapshot.length > 0) {
          isPvpTakeover = true;
          defenderUnits = vein.holder_snapshot.map((u) => buildDefenderUnitFromSnapshot(u));
        } else {
          const tierDef = V14_SPIRIT_VEIN_TIERS.find((t) => t.tier_code === vein.tier_code) || V14_SPIRIT_VEIN_TIERS[0];
          defenderUnits = [buildBossCombatant(tierDef)];
        }

        // Chạy mô phỏng trận chiến Tổ Đội!
        const battle = simulateTeamBattle(challengerUnits, defenderUnits, {
          mode: isPvpTakeover ? '3v3' : '3vBoss',
          maxTurns: 60,
          defenderWinsOnTimeout: !isPvpTakeover,
          veinLabel: `MỎ #${vein.slot_index || 1} • HẠNG ${vein.tier_code} • ${vein.boss_name}`,
          rng: opts.rng,
        });

        if (opts.preRender !== false && battle?.battleId) {
          void withCanvasRenderSlot(`vein:${battle.battleId}:webp`, async () => {
            const hit = getCachedTurnBuffer(battle.battleId, 'team_final');
            if (hit) return hit;
            const buf = await renderTeamBattleCard(battle, { format: 'webp', renderTarget: 'team_battle' });
            if (buf) setCachedTurnBuffer(battle.battleId, 'team_final', buf);
            return buf;
          }).catch(() => null);
        }

        const won = battle.winnerSide === 'A';
        let oldHolderSettlement = null;
        let robbedIds = [];
        const econCfg = getRuntimeConfig('economy_misc');
        const fatiguePerCap = Number(econCfg.veinFatiguePerCap ?? FATIGUE_GAIN_PER_CAPTURE);
        const fatigueMax = Number(econCfg.veinFatigueMax ?? FATIGUE_MAX_PCT);
        const nowIso = now.toISOString();

        if (won) {
          // Nếu cướp từ đội khác -> tất toán phần LT đội cũ đã tích lũy & ghi nhận danh sách hồi -15% Mệt Mỏi
          if (vein.holder_leader_id) {
            oldHolderSettlement = await settleVeinIncomeSegment(vein, now, false);
            const oldMemberIds = Array.isArray(vein.holder_member_ids) && vein.holder_member_ids.length > 0
              ? vein.holder_member_ids.filter(Boolean)
              : [vein.holder_leader_id];
            robbedIds = oldMemberIds.filter((oid) => !memberIds.map(String).includes(String(oid)));
          }

          const snapshotPayload = challengerUnits.map((u, idx) => buildHolderSnapshotUnit(u, idx === 0));

          await supabase
            .from('spirit_vein_sessions')
            .update({
              holder_party_id: party?.party_id || null,
              holder_leader_id: cleanId,
              holder_clan_id: sharedClanId,
              holder_member_ids: memberIds,
              holder_snapshot: snapshotPayload,
              captured_at: nowIso,
              last_settled_at: nowIso,
              updated_at: nowIso,
            })
            .eq('session_id', vein.session_id);
        }

        return {
          vein,
          memberIds,
          sharedClanId,
          isPvpTakeover,
          battle,
          won,
          oldHolderSettlement,
          robbedIds,
          fatMap,
          fatiguePerCap,
          fatigueMax,
          info,
          nowIso,
        };
      });

      if (!veinResult || veinResult.earlyReturn) {
        return veinResult;
      }

      // Cập nhật Fatigue của đội công NGAY TRONG `withGlobalUserLock(memberIds)` sau khi nhả khóa mỏ,
      // đồng thời đọc lại bảng `spirit_vein_fatigue` mới nhất để không bao giờ ghi đè cập nhật mới hơn.
      if (veinResult.won && veinResult.info) {
        const { memberIds: mIds, fatMap: preFatMap, fatiguePerCap: fPerCap, fatigueMax: fMax, info: pInfo, nowIso: pNowIso } = veinResult;
        const { data: freshFatRows } = await supabase
          .from('spirit_vein_fatigue')
          .select('user_id, consecutive_wins, fatigue_pct, fatigue_updated_at, last_hour_key, last_slot_hour, updated_at')
          .in('user_id', mIds);
        const freshFatMap = new Map((freshFatRows || []).map((f) => [String(f.user_id), f]));

        for (const uid of mIds) {
          const fRow = freshFatMap.get(String(uid)) || preFatMap.get(String(uid));
          const curInfo = computeCurrentFatigueInfo(fRow, now);
          const onsenCharm = await consumeSouvenirBuff(uid, 'souvenir_onsen_charm', now).catch(() => null);
          const effFatigueAdd = Math.max(0, fPerCap - Number(onsenCharm?.fatigue_reduce_pct || 0));
          const nextPct = Math.min(fMax, curInfo.fatiguePct + effFatigueAdd);
          await supabase.from('spirit_vein_fatigue').upsert({
            user_id: uid,
            fatigue_pct: nextPct,
            fatigue_updated_at: pNowIso,
            consecutive_wins: nextPct > 0 ? Math.min(4, Math.ceil(nextPct / Math.max(1, fPerCap))) : 0,
            last_slot_hour: pInfo.hourKey,
            last_hour_key: pInfo.hourKey,
            updated_at: pNowIso,
          }, { onConflict: 'user_id' });
        }
      }

      for (const uid of veinResult.memberIds || []) {
        await grantCombatBondPoints(uid, 'tower_vein', 3, { now }).catch(() => null);
      }

      return veinResult;
    });

    if (retryMembers) {
      lockedMemberIds = retryMembers;
      continue;
    }
    break;
  }

  if (!challengeOutcome) {
    return { success: false, status: 500, error: 'VEIN_CHALLENGE_FAILED', message: 'Không thể hoàn tất khiêu chiến Linh Mạch.' };
  }
  if (challengeOutcome.earlyReturn) {
    return challengeOutcome.earlyReturn;
  }

  // Hồi -15% Mệt Mỏi cho đội bị cướp sau khi đã nhả khóa của phe công (khóa theo `robbedIds` chống race)
  let robbedFatigueHealApplied = false;
  if (challengeOutcome.won && Array.isArray(challengeOutcome.robbedIds) && challengeOutcome.robbedIds.length > 0) {
    const { robbedIds, fatiguePerCap, info } = challengeOutcome;
    await withGlobalUserLock(robbedIds, async () => {
      const { data: oldFatRows } = await supabase
        .from('spirit_vein_fatigue')
        .select('user_id, consecutive_wins, fatigue_pct, fatigue_updated_at, last_hour_key, last_slot_hour, updated_at')
        .in('user_id', robbedIds);
      const oldFatMap = new Map((oldFatRows || []).map((r) => [String(r.user_id), r]));
      const healNowIso = now.toISOString();
      for (const oid of robbedIds) {
        const oRow = oldFatMap.get(String(oid));
        const oInfo = computeCurrentFatigueInfo(oRow, now);
        if (oInfo.fatiguePct <= 0) continue;
        const healedPct = Math.max(0, oInfo.fatiguePct - FATIGUE_PVP_ROBBED_HEAL);
        await supabase.from('spirit_vein_fatigue').upsert({
          user_id: oid,
          fatigue_pct: healedPct,
          fatigue_updated_at: healNowIso,
          consecutive_wins: healedPct > 0 ? Math.min(4, Math.ceil(healedPct / Math.max(1, fatiguePerCap))) : 0,
          last_slot_hour: oRow?.last_slot_hour || info.hourKey,
          last_hour_key: oRow?.last_hour_key || info.hourKey,
          updated_at: healNowIso,
        }, { onConflict: 'user_id' });
        robbedFatigueHealApplied = true;
      }
    });
  }

  const { vein, memberIds, sharedClanId, isPvpTakeover, battle, won, oldHolderSettlement } = challengeOutcome;
  const lt = em('su_linhthach');
  const perMinEach = Math.floor(Number(vein.lt_per_min) / memberIds.length);
  const outcomeMsg = [
    battle.summaryLine,
    won
      ? `${uiEm('ui_flag_capture')} **CHIẾM MỎ THÀNH CÔNG!** Đội của <@${cleanId}> (**${memberIds.length} người**) đã tiếp quản **Linh Mạch Hạng ${vein.tier_code}** (**${vein.lt_per_min} ${lt}/phút**, chia đều ~**${perMinEach} ${lt}/phút/người**${sharedClanId ? ' + **15% vào Ngân Khố Gia Tộc**' : ''})!`
      : `${uiEm('ui_heart_broken')} **KHIÊU CHIẾN THẤT BẠI!** ${isPvpTakeover ? `Đội của <@${vein.holder_leader_id}> vẫn giữ vững Linh Mạch Hạng ${vein.tier_code}!` : `BOSS **${vein.boss_name}** quá hùng mạnh — hãy rủ đủ Tổ Đội 3 người bằng \`/party\` nhé!`}`,
    oldHolderSettlement?.paidTotal > 0
      ? `• *(Đội cũ đã được tất toán **${oldHolderSettlement.paidTotal.toLocaleString('vi-VN')}** ${lt} cho **${oldHolderSettlement.minutes} phút** giữ mỏ trước đó)*`
      : '',
    robbedFatigueHealApplied
      ? `• *(Đội bị cướp mỏ được hồi **-${FATIGUE_PVP_ROBBED_HEAL}% Mệt Mỏi** — chỉ còn giữ **10%** mệt mỏi cho mỏ vừa mất)*`
      : '',
    battle.highlights.length > 0 ? `\n**Diễn Biến Tiêu Biểu:**\n${battle.highlights.slice(0, 4).map((h) => `• ${h}`).join('\n')}` : '',
    battle.webLogUrl ? `• ${em('su_wiki_scroll')} [Xem Full Nhật Ký Chiến Báo Trên Web](${battle.webLogUrl})` : '',
  ].filter(Boolean).join('\n');

  const outcomeTitle = `${em('vein_mine_sp')} CHIẾN BÁO MỎ #${vein.slot_index || 1} — HẠNG ${vein.tier_code}`;
  return {
    success: true,
    won,
    is_pvp_takeover: isPvpTakeover,
    vein_tier: vein.tier_code,
    battle_id: battle.battleId,
    title: outcomeTitle,
    description: outcomeMsg,
    battle_image_url: battle.imageUrl,
    image_url: battle.imageUrl,
    web_log_url: battle.webLogUrl,
    battle,
    message: outcomeMsg,
  };
}

/**
 * Giảm trực tiếp % Mệt Mỏi /linhmach (dùng bởi Canh Hải Sâm Tuyết Liên `dish_tuyet_lien_hai_sam` -> -20%).
 */
export async function reduceUserVeinFatiguePct(userId, reducePct = 20, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  }
  const cleanReduce = Math.max(0, Math.round(Number(reducePct) || 0));
  const now = opts.now instanceof Date ? opts.now : new Date();
  const nowIso = now.toISOString();
  const info = getVnHourInfo(now);

  const exec = async () => {
    let fatRow = null;
    if (!supabase) {
      fatRow = memVeinFatigue.get(cleanId) || null;
    } else {
      const { data, error } = await supabase
        .from('spirit_vein_fatigue')
        .select('user_id, consecutive_wins, fatigue_pct, fatigue_updated_at, last_hour_key, last_slot_hour, updated_at')
        .eq('user_id', cleanId)
        .maybeSingle();
      if (error) {
        return {
          success: false,
          status: 500,
          error: 'FATIGUE_READ_FAILED',
          message: 'Không thể kiểm tra trạng thái Mệt Mỏi Linh Mạch lúc này.',
        };
      }
      fatRow = data || null;
    }

    const curInfo = computeCurrentFatigueInfo(fatRow, now);
    if (curInfo.fatiguePct <= 0) {
      return {
        success: false,
        status: 200,
        error: 'NO_FATIGUE_TO_REDUCE',
        prev_fatigue_pct: 0,
        new_fatigue_pct: 0,
        reduced_pct: 0,
        remaining_power_pct: 100,
        message: `${em('dish_tuyet_lien_hai_sam', em('su_sparkle'))} Đạo hữu hiện đang sung mãn (**0% Mệt Mỏi** tại \`/linhmach\`), chưa cần dùng **Canh Hải Sâm Tuyết Liên**!`,
      };
    }

    const econCfg = getRuntimeConfig('economy_misc');
    const fatiguePerCap = Number(econCfg.veinFatiguePerCap ?? FATIGUE_GAIN_PER_CAPTURE);
    const newFatiguePct = Math.max(0, curInfo.fatiguePct - cleanReduce);
    const reducedPct = curInfo.fatiguePct - newFatiguePct;
    const nextPayload = {
      user_id: cleanId,
      fatigue_pct: newFatiguePct,
      fatigue_updated_at: nowIso,
      consecutive_wins: newFatiguePct > 0 ? Math.min(4, Math.ceil(newFatiguePct / Math.max(1, fatiguePerCap))) : 0,
      last_slot_hour: fatRow?.last_slot_hour || info.hourKey,
      last_hour_key: fatRow?.last_hour_key || info.hourKey,
      updated_at: nowIso,
    };

    if (!supabase) {
      memVeinFatigue.set(cleanId, nextPayload);
    } else {
      const { error: upErr } = await supabase
        .from('spirit_vein_fatigue')
        .upsert(nextPayload, { onConflict: 'user_id' });
      if (upErr) {
        return {
          success: false,
          status: 500,
          error: 'FATIGUE_UPDATE_FAILED',
          message: 'Không thể cập nhật giảm Mệt Mỏi Linh Mạch lúc này.',
        };
      }
    }

    const remPower = Math.max(0, 100 - newFatiguePct);
    const msg = [
      `${em('dish_tuyet_lien_hai_sam', em('su_sparkle'))} **ĐÃ DÙNG CANH HẢI SÂM TUYẾT LIÊN!**`,
      `• **Mệt Mỏi \`/linhmach\`:** \`${curInfo.fatiguePct}%\` -> **\`${newFatiguePct}%\`** *(Giảm **-${reducedPct}%**)*`,
      `• **Chiến Lực Tranh Mỏ Hiện Tại:** **${remPower}%**`,
    ].join('\n');

    return {
      success: true,
      status: 200,
      user_id: cleanId,
      prev_fatigue_pct: curInfo.fatiguePct,
      new_fatigue_pct: newFatiguePct,
      reduced_pct: reducedPct,
      remaining_power_pct: remPower,
      title: `${em('dish_tuyet_lien_hai_sam', em('su_sparkle'))} HỒI PHỤC LINH MẠCH — CANH HẢI SÂM TUYẾT LIÊN`,
      description: msg,
      message: msg,
    };
  };

  return opts.skipLock ? exec() : withVeinLock(cleanId, exec);
}
