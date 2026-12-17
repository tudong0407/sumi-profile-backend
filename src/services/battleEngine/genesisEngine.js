/**
 * src/services/battleEngine/genesisEngine.js
 * Hệ Thống Tiến Hóa Hồn Nguyên & Độc Bản Genesis Divine (SuMi Ver 2.0):
 * - Cấp bậc TIER_RANK (0..6): Common..Mythic (0..3) < Chân Thần (4) < Hồn Nguyên (5) < Fuyumi Supreme Sovereign (6).
 * - Định Luật 1 (Mirror Rank >= 5 vs Rank >= 5): Nén hiệu ứng công kích địch về 10%–20%, tự cường hóa về 30%–40%,
 *   chuyển đổi khóa lượt < 1 hiệp thành xác suất RNG tất định.
 * - Định Luật 2 (Đạo Uy Hồn Nguyên — Rank(actor) > Rank(target)):
 *   + Ngân sách mất máu cộng dồn theo hiệp (`state.genesisTurnHpLoss`): H1–2 15%, H3–5 8%, H6–9 3%, H10+ 1% (tổng <= 69%) + Sàn 25% entryHp.
 *   + Chặn triệt để cheese cấp thấp: instantExecute, hpSwap, attackSelf, haxLock, maxHpCutPct, man_da_la_linh_thu, weapon_mythic_3, reflect <= 5%.
 *   + Đạo Uy Phán Quyết (H6–12): Giữ kịch tính H1–2 cho Tank dưới cấp, H6–12 áp chế Bất Tử/Hồi Sinh/Khiên/Giảm ST/Kháng Chuẩn/Né & AoE hậu phương 3v3 -> KO chắc chắn H6–12!
 * - Miễn trừ công bằng: Vein Raid Boss SS..SSS+ (`isBoss: true`) & `/dungeon` (`dungeonRules: true` / `mode === 'dungeon'`).
 * - 31/31 Kỹ năng Genesis Divine Độc Bản (`GENESIS_SKILL_REGISTRY`): 100% khác biệt cơ chế, 0 trùng lặp, không `[0]`, không Windows Unicode emoji.
 */

import { PET_BY_TYPE, FUYUMI_USER_ID, normalizeRarityKey } from '../../data/catalog.js';
import { V30_GEN2_GENESIS_BY_PET } from '../../data/v30Gen2PetsCatalog.js';
import {
  isVampirePetType,
  V30_VAMPIRE_GENESIS_BY_PET,
  V30_VAMPIRE_SIG_DOMAIN_BY_ID,
  isVampireSignatureDomainOffOwner,
} from '../../data/v30VampireCatalog.js';
import {
  V26_SIGNATURE_BY_ID,
  normalizeSignatureStage,
  isSignatureRelicOffOwner,
  getSignatureRelicGenesisForStage,
} from '../../data/v26SignatureRelicsCatalog.js';
import { em, tierEmoji } from '../../config/emojiHelper.js';
import {
  applyHeal,
  addShield,
  applyBurnSource,
  applyPoisonSource,
  applyDebuffSource,
  syncPoisonState,
  syncBurnState,
  cleanseCombatantDebuffs,
  getTrueDamageResistPct,
  getDotResistance,
  rollControlResist,
  isControlImmune,
  absorbDamageWithShield,
  isCombatantImmortal,
  getEffectiveCombatSpd,
} from './haxEngine.js';
import {
  addDomainEnergy,
  drainEnemyDomainEnergy,
  syncDomainModifiersAndMaxHp,
  syncVampireModeShockState,
} from './domainEngine.js';

function runVampireBloodTaxTurnEnd(ctx, cfg = {}) {
  const { actor, enemies, turnNumber } = ctx;
  if (!actor || actor.currentHp <= 0 || !isVampirePetType(actor)) return { taxedCount: 0, totalDmg: 0 };
  syncVampireModeShockState(actor, enemies, turnNumber, null, {
    mode: ctx.mode,
    dungeonRules: ctx.dungeonRules,
    fastMode: ctx.fastMode,
  });

  const taxScale = Number(cfg.taxScale || 1.0);
  const taxLabel = cfg.taxLabel || 'Huyết Thuế Phệ Dưỡng';
  let taxedCount = 0;
  let totalDmg = 0;

  for (const foe of enemies) {
    if (!foe || foe.currentHp <= 0) continue;
    if (isLaw2Superior(foe, actor, { mode: ctx.mode, dungeonRules: ctx.dungeonRules })) continue;
    const fg = getOrCreateGenesisState(foe);
    const rawH = Number(foe.state?._vampRawHeal || 0);
    const rawS = Number(foe.state?._vampRawShield || 0);

    const isSustain = (rawH >= foe.maxHp * 0.12)
      || (rawS >= foe.maxHp * 0.36)
      || Boolean(fg.flags.samsaraBloomTier >= 1);
    if (!isSustain) continue;

    taxedCount += 1;
    const tax = Math.min(6, (Number(fg.flags._vampTax || 0)) + 1);
    fg.flags._vampTax = tax;
    fg.healGainReductionPct = Math.min(0.95, Math.max(Number(fg.healGainReductionPct || 0), 0.36 + tax * 0.14));
    fg.shieldGainReductionPct = Math.min(0.92, Math.max(Number(fg.shieldGainReductionPct || 0), 0.32 + tax * 0.14));

    if (foe.shield > 0) {
      const stripRatio = Math.min(0.85, 0.34 + tax * 0.09);
      foe.shield = Math.max(0, Math.floor(foe.shield * (1 - stripRatio)));
    }

    const baseMax = Math.max(1000, Number(fg.baseMaxHp || foe.maxHp || 1000));
    const cutPct = Math.min(0.18, (0.065 + tax * 0.024) * taxScale);
    const nextMax = Math.max(Math.floor(baseMax * 0.25), Math.floor(foe.maxHp * (1 - cutPct)));
    if (nextMax < foe.maxHp) {
      foe.maxHp = nextMax;
      if (foe.currentHp > nextMax) {
        guardGenesisIncomingHpChange(foe, foe.currentHp - nextMax, turnNumber, {
          attacker: actor,
          minHp: 1,
          channel: 'vampire_blood_tax_cut',
          mode: ctx.mode,
          dungeonRules: ctx.dungeonRules,
        });
      }
    }

    const rawTaxDmg = Math.min(
      Math.floor(actor.atk * 1.55 * taxScale),
      Math.floor((foe.maxHp * (0.065 + tax * 0.030) + rawH * 0.45 + rawS * 0.32) * taxScale),
    );
    if (rawTaxDmg > 0) {
      const res = ctx.dealGenesisDmg(foe, rawTaxDmg, 'absolute', taxLabel);
      totalDmg += Number(res.hpLoss || 0);
    }
  }
  return { taxedCount, totalDmg };
}

export const TIER_RANK = Object.freeze({
  common: 0,
  rare: 1,
  epic: 2,
  mythic: 3,
  unique_supreme: 4,
  evolved_supreme: 4,
  hon_nguyen: 5,
  genesis_supreme: 5,
  supreme: 6,
});

const RAID_BOSS_TIER_CODES = new Set(['SS', 'SS+', 'SSS', 'SSS+']);
const RAID_BOSS_PET_TYPES = new Set(['vein_mine_ss', 'vein_mine_ssp', 'vein_mine_sss', 'vein_mine_sssp']);
const _oppTeamMap = new WeakMap();

/**
 * Resolve tier rank 0..6 directly from petType / petRarityKey / isHonNguyen (NEVER uses hasPet()).
 */
export function getTierRank(combatant) {
  if (!combatant || typeof combatant !== 'object') return 0;
  const petType = String(combatant.petType || combatant.pet?.pet_type || '').trim();
  const rawRk = String(combatant.petRarityKey || combatant.pet?.rarity_key || '').trim().toLowerCase();
  const suppressFuyumi = Boolean(
    combatant.suppressFuyumiSupreme
    || combatant.pet?.suppress_fuyumi_supreme,
  );
  const isExclusiveFuyumi = Boolean(
    !suppressFuyumi && (
      combatant.pet?.is_exclusive_fuyumi
      || combatant.is_exclusive_fuyumi
      || petType === 'cuu_vi_hong_ho'
      || rawRk === 'supreme'
    ),
  );
  if (isExclusiveFuyumi) return TIER_RANK.supreme; // 6

  const isHn = Boolean(
    combatant.isHonNguyen
    || combatant.is_hon_nguyen
    || combatant.pet?.is_hon_nguyen
    || combatant.pet?.isHonNguyen
    || rawRk === 'hon_nguyen'
    || rawRk === 'genesis_supreme',
  );
  if (isHn) return TIER_RANK.hon_nguyen; // 5

  const rawRarityStr = String(combatant.petRarity || combatant.pet?.rarity || '').trim();
  const normRk = normalizeRarityKey(rawRk || rawRarityStr);
  if (normRk === 'hon_nguyen') return TIER_RANK.hon_nguyen;
  if (normRk === 'supreme') return TIER_RANK.supreme;
  if (
    normRk === 'evolved_supreme'
    || normRk === 'unique_supreme'
    || Boolean(combatant.is_unique || combatant.pet?.is_unique)
    || Boolean(combatant.isEvolved || combatant.is_evolved || combatant.pet?.is_evolved || combatant.pet?.isEvolved)
    || Boolean(PET_BY_TYPE[petType]?.is_unique)
  ) {
    return TIER_RANK.evolved_supreme; // 4
  }
  if (normRk === 'mythic') return TIER_RANK.mythic; // 3
  if (normRk === 'epic') return TIER_RANK.epic; // 2
  if (normRk === 'rare') return TIER_RANK.rare; // 1
  return TIER_RANK.common; // 0
}

export const resolveCombatantTierRank = getTierRank;

export function isGenesisExemptBoss(unit) {
  if (!unit || !unit.isBoss) return false;
  const code = String(unit.bossTierCode || '').toUpperCase().trim();
  const pt = String(unit.petType || unit.pet?.pet_type || '').toLowerCase().trim();
  if (RAID_BOSS_TIER_CODES.has(code) || RAID_BOSS_PET_TYPES.has(pt)) return true;
  if (!code && !pt.startsWith('vein_mine_')) return true;
  return false;
}

export function isGenesisExemptUnit(unit, opts = {}) {
  if (opts?.dungeonRules || opts?.mode === 'dungeon') return true;
  if (!unit) return false;
  if (unit.state?.dungeonNoHeal || unit.state?.dungeonNoRevive || unit.state?.genesis?.exemptMode) return true;
  return isGenesisExemptBoss(unit);
}

export function isGenesisExemptBattle(unitA, unitB, opts = {}) {
  return Boolean(
    opts?.dungeonRules
    || opts?.mode === 'dungeon'
    || isGenesisExemptUnit(unitA, opts)
    || isGenesisExemptUnit(unitB, opts),
  );
}

export function isLaw2Superior(actor, target, opts = {}) {
  if (!actor || !target) return false;
  if (isGenesisExemptBattle(actor, target, opts)) return false;
  const actorRank = getTierRank(actor);
  const targetRank = getTierRank(target);
  return actorRank >= TIER_RANK.hon_nguyen && actorRank > targetRank;
}

export function getGenesisTurnLossRate(turnNumber = 1) {
  const t = Math.max(1, Number(turnNumber || 1));
  if (t <= 2) return 0.15;
  if (t <= 5) return 0.08;
  if (t <= 9) return 0.03;
  return 0.01;
}

export function getGenesisLawStage(turnNumber = 1) {
  const t = Math.max(1, Number(turnNumber || 1));
  if (t <= 2) return 1;
  if (t <= 5) return 2;
  if (t <= 9) return 3;
  return 4;
}

export function getLaw2OffensiveSuppression(actor, target, turnNumber = 1, opts = {}) {
  const superior = isLaw2Superior(actor, target, opts);
  if (!superior) {
    return {
      isLaw2Superior: false,
      stage: 0,
      lawPen: 0,
      ignoreDodge: false,
      bypassGuaranteedDodge: false,
      ignoreDmgRed: false,
      ignoreTrueDmgResist: false,
      shieldPiercePct: 0,
      suppressImmortal: false,
      dodgeMult: 1,
      passiveBlindMult: 1,
    };
  }
  const t = Math.max(1, Number(turnNumber || 1));
  if (t <= 2) {
    // H1–2: Cho phép tank dưới cấp trụ giữ kịch tính
    return {
      isLaw2Superior: true,
      stage: 1,
      lawPen: 0,
      ignoreDodge: false,
      bypassGuaranteedDodge: false,
      ignoreDmgRed: false,
      ignoreTrueDmgResist: false,
      shieldPiercePct: 0,
      suppressImmortal: false,
      dodgeMult: 1,
      passiveBlindMult: 1,
    };
  }
  if (t <= 5) {
    return {
      isLaw2Superior: true,
      stage: 2,
      lawPen: 0.60,
      ignoreDodge: false,
      bypassGuaranteedDodge: t >= 4,
      ignoreDmgRed: false,
      ignoreTrueDmgResist: false,
      shieldPiercePct: 0.60,
      suppressImmortal: false,
      dodgeMult: 0.40,
      passiveBlindMult: 0.40,
    };
  }
  return {
    isLaw2Superior: true,
    stage: t <= 9 ? 3 : 4,
    lawPen: t <= 9 ? 0.90 : 1.0,
    ignoreDodge: true,
    bypassGuaranteedDodge: true,
    ignoreDmgRed: true,
    ignoreTrueDmgResist: true,
    shieldPiercePct: 1.0,
    suppressImmortal: true,
    dodgeMult: 0,
    passiveBlindMult: 0,
  };
}

export function getLaw1MirrorDamping(skillMeta, category = 'enemyDmg') {
  const isSelf = category.startsWith('self');
  if (isSelf) {
    const raw = Number(skillMeta?.mirrorSelfFactor ?? 0.35);
    return Math.min(0.40, Math.max(0.30, raw));
  }
  const raw = Number(skillMeta?.mirrorEnemyFactor ?? 0.15);
  return Math.min(0.20, Math.max(0.10, raw));
}

export function compressTurnLockToProc(rawTurns, mirrorFactor) {
  const scaled = Math.max(0, Number(rawTurns || 0) * Number(mirrorFactor || 0.15));
  if (scaled >= 1) {
    return { turns: Math.floor(scaled), chance: 1.0 };
  }
  return { turns: 1, chance: Math.max(0.05, Math.min(1.0, scaled)) };
}

function getOrCreateGenesisState(unit) {
  if (!unit) return null;
  if (!unit.state) unit.state = {};
  if (!unit.state.genesis) {
    const rank = getTierRank(unit);
    unit.state.genesis = {
      initialized: false,
      tierRank: rank,
      isGenesis: rank === 5,
      isSupreme: rank === 6,
      skillIds: [],
      entryHp: Math.max(1, Number(unit.currentHp || unit.maxHp || 1)),
      baseMaxHp: Math.max(1, Number(unit.maxHp || 1)),
      exemptMode: false,
      opposingMaxRank: 0,
      hasEnemyPeerOrHigher: false,
      hasLivingEnemyLaw2: false,
      flags: {},
      cooldowns: {},
      triggerCounts: {},
      ccTurnsTakenFromLower: 0,
      lowerHealMult: 1,
      lowerShieldMult: 1,
      healGainReductionPct: 0,
      shieldGainReductionPct: 0,
      antiTrueResistSuppressed: false,
      haxProcBonus: 0,
      haxProcPenalty: 0,
      trueDmgResistBonus: 0,
      dotResistBonus: 0,
      reflectResistBonus: 0,
      critResistBonus: 0,
      cleanseWardTurns: 0,
      cleanseWardGrantedTurn: -1,
      sakuraSeals: 0,
      cleanseTrapCount: 0,
      soulSeveredTurns: 0,
      ultCooldownDelay: 0,
      tempMaxHpBonusPct: 0,
      deferredEarthPool: 0,
      deferredEarthTurns: 0,
      mirageUsed: false,
      karmicEchoStored: 0,
      karmicMarks: 0,
      extraHitsQueue: [],
    };
  }
  return unit.state.genesis;
}

function ensureTurnLossTracker(target, turnNumber) {
  if (!target.state) target.state = {};
  const t = Math.max(1, Number(turnNumber || target.state.turnCount || 1));
  const entryHp = Math.max(1, Number(target.state?.genesis?.entryHp || target.initialMaxHp || target.maxHp || target.currentHp || 1));
  const refMaxHp = Math.max(1, Number(target.maxHp || entryHp));
  const budgetBase = Math.min(refMaxHp, entryHp);
  const rate = getGenesisTurnLossRate(t);
  const budget = Math.max(1, Math.floor(budgetBase * rate));
  if (!target.state.genesisTurnHpLoss || target.state.genesisTurnHpLoss.turn !== t) {
    target.state.genesisTurnHpLoss = { turn: t, lost: 0, budget };
  } else {
    target.state.genesisTurnHpLoss.budget = budget;
  }
  return { tracker: target.state.genesisTurnHpLoss, entryHp, refMaxHp, turn: t };
}

export function resetTurnGenesisBudgets(units = [], turnNumber = 1) {
  const list = Array.isArray(units) ? units : [units];
  for (let i = 0; i < list.length; i += 1) {
    const u = list[i];
    if (!u) continue;
    ensureTurnLossTracker(u, turnNumber);
    if (u.state) {
      u.state._vampRawHeal = 0;
      u.state._vampRawShield = 0;
    }
  }
}

export function classifyCodexChannel(meta = {}) {
  const ch = String(meta?.channel || meta?.damageType || '').toLowerCase();
  if (meta?.isReflect || ch === 'reflect' || ch === 'cc_reflect' || ch.includes('reflect')) return 'reflect';
  if (meta?.isDot || ch === 'dot' || ch === 'domain_dot' || ch.includes('dot') || ch.includes('burn') || ch.includes('poison')) return 'dot';
  if (meta?.isUltimate || ch.startsWith('ultimate') || ch === 'ult') return 'ult';
  if (meta?.isHax || meta?.isSkill || ch === 'skill' || ch === 'hax' || ch === 'true_damage' || ch === 'genesis_skill' || ch === 'genesis_absolute' || ch === 'genesis_judgment' || ch === 'backlash') return 'hax';
  return 'normal';
}

export function applyGenesisCodexChannelCheck(target, rawDmg, meta = {}) {
  const amt = Math.max(0, Math.floor(Number(rawDmg) || 0));
  if (!target || amt <= 0) return { damage: amt, channel: 'normal', recorded: false, reduced: false };
  const skills = resolveCombatantGenesisSkills(target);
  const codexSkill = skills.find((s) => s.petType === 'thai_at_bach_trach_co');
  if (!codexSkill) return { damage: amt, channel: 'normal', recorded: false, reduced: false };

  const ch = classifyCodexChannel(meta);
  if (ch === 'normal' && meta?.skipNormal) {
    return { damage: amt, channel: ch, recorded: false, reduced: false };
  }
  const g = getOrCreateGenesisState(target);
  if (!g.flags.codexChannels) g.flags.codexChannels = {};
  const prevCount = Number(g.flags.codexChannels[ch] || 0);
  g.flags.codexChannels[ch] = prevCount + 1;

  if (prevCount >= 1) {
    const exempt = Boolean(meta?.bypassLaw2)
      || isGenesisExemptBattle(target, meta?.attacker, meta)
      || Boolean(g.exemptMode);
    const targetRank = getTierRank(target);
    const attackerRank = meta?.attacker
      ? getTierRank(meta.attacker)
      : Number(g.opposingMaxRank ?? 0);
    const isMirror = !exempt && targetRank >= TIER_RANK.hon_nguyen && attackerRank >= TIER_RANK.hon_nguyen;
    const selfMult = isMirror ? getLaw1MirrorDamping(codexSkill, 'selfDr') : 1.0;
    const antibodyDr = Math.min(0.50, (0.36 + Math.min(3, prevCount - 1) * 0.04) * selfMult);
    const reducedDmg = Math.max(1, Math.floor(amt * (1 - antibodyDr)));
    return { damage: reducedDmg, channel: ch, recorded: true, reduced: reducedDmg < amt, antibodyDr };
  }
  return { damage: amt, channel: ch, recorded: true, reduced: false, antibodyDr: 0 };
}

/**
 * Guard ALL incoming HP loss sites across battleService, teamBattleService, domainEngine, haxEngine, ultimateEngine.
 * Enforces cumulative per-turn loss budget (`state.genesisTurnHpLoss`), lower-tier reflect cap (<= 5% maxHp),
 * and 25% entryHp life floor when `Rank(target) >= 5 && Rank(target) > Rank(attacker)` (unless exempt).
 */
export function guardGenesisIncomingHpChange(target, rawLoss, turnNumber = 1, meta = {}) {
  let loss = Math.max(0, Math.floor(Number(rawLoss) || 0));
  const initialCurHp = Math.max(0, Number(target?.currentHp || 0));
  if (!target || loss <= 0 || initialCurHp <= 0) {
    return {
      appliedLoss: 0,
      originalLoss: loss,
      capped: false,
      lifeFloored: false,
      newHp: initialCurHp,
    };
  }
  if (!meta?.codexHandled) {
    const codexRes = applyGenesisCodexChannelCheck(target, loss, { ...meta, skipNormal: true });
    if (codexRes.recorded) {
      loss = codexRes.damage;
    }
  }
  const curHp = Math.max(0, Number(target.currentHp || 0));
  const minHp = Math.min(curHp, Math.max(0, Number(meta?.minHp || 0)));
  const targetRank = getTierRank(target);
  const exempt = Boolean(meta?.bypassLaw2)
    || isGenesisExemptBattle(target, meta?.attacker, meta)
    || Boolean(target.state?.genesis?.exemptMode);
  const attackerRank = meta?.attacker
    ? getTierRank(meta.attacker)
    : Number(target.state?.genesis?.opposingMaxRank ?? 0);
  const isProtected = !exempt && targetRank >= TIER_RANK.hon_nguyen && targetRank > attackerRank;

  if (!isProtected) {
    const appliedLoss = Math.min(loss, Math.max(0, curHp - minHp));
    target.currentHp = Math.max(minHp, curHp - appliedLoss);
    if (curHp > 0 && target.currentHp <= 0 && target.state) {
      target.state._pendingLethalCheck = true;
      target.state._lethalKiller = meta?.attacker || null;
      target.state._lethalSource = meta?.channel || 'hp_loss';
      target.state._lethalTurn = Number(turnNumber || 1);
    }
    if (meta?.attacker && meta.attacker !== target && meta.attacker.state && appliedLoss > 0) {
      meta.attacker.state._totalDmgDealt = Number(meta.attacker.state._totalDmgDealt || 0) + appliedLoss;
    }
    return {
      appliedLoss,
      originalLoss: loss,
      capped: false,
      lifeFloored: false,
      newHp: target.currentHp,
    };
  }

  const { tracker, entryHp, refMaxHp, turn } = ensureTurnLossTracker(target, turnNumber);
  let cappedRaw = loss;
  if (meta?.isReflect) {
    const reflectCapPct = turn <= 2 ? 0.05 : (turn <= 5 ? 0.02 : 0);
    const reflectCap = Math.floor(refMaxHp * reflectCapPct);
    cappedRaw = Math.min(cappedRaw, reflectCap);
  }

  const lifeFloor = Math.max(minHp, Math.max(1, Math.floor(entryHp * 0.25)));
  const remainingBudget = Math.max(0, tracker.budget - Number(tracker.lost || 0));
  const remainingAboveFloor = Math.max(0, curHp - lifeFloor);
  const appliedLoss = Math.min(cappedRaw, remainingBudget, remainingAboveFloor);

  tracker.lost = Number(tracker.lost || 0) + appliedLoss;
  target.currentHp = Math.max(0, curHp - appliedLoss);
  if (curHp > 0 && target.currentHp <= 0 && target.state) {
    target.state._pendingLethalCheck = true;
    target.state._lethalKiller = meta?.attacker || null;
    target.state._lethalSource = meta?.channel || 'hp_loss';
    target.state._lethalTurn = Number(turnNumber || 1);
  }
  if (meta?.attacker && meta.attacker !== target && meta.attacker.state && appliedLoss > 0) {
    meta.attacker.state._totalDmgDealt = Number(meta.attacker.state._totalDmgDealt || 0) + appliedLoss;
  }

  return {
    appliedLoss,
    originalLoss: loss,
    capped: appliedLoss < loss,
    lifeFloored: appliedLoss < cappedRaw && remainingAboveFloor <= remainingBudget,
    newHp: target.currentHp,
  };
}

function isCombatantGenesisSkillUnlocked(combatant) {
  if (!combatant || typeof combatant !== 'object') return false;
  return Boolean(
    combatant.isHonNguyen
    || combatant.is_hon_nguyen
    || combatant.pet?.is_hon_nguyen
    || combatant.pet?.isHonNguyen
    || combatant.petRarityKey === 'hon_nguyen'
    || combatant.pet?.rarity_key === 'hon_nguyen'
    || combatant.genesisSkillId,
  );
}

function addCombatantStatPct(unit, statKey, pct, capMult = 2.5) {
  if (!unit || !Number.isFinite(pct) || pct === 0) return 0;
  const g = getOrCreateGenesisState(unit);
  const baseKey = statKey === 'atk' ? 'baseAtk' : (statKey === 'def' ? 'baseDef' : 'baseSpd');
  const orig = Math.max(100, Number(unit[baseKey] || unit[statKey] || 100));
  const maxStat = Math.round(orig * capMult);
  const cur = Math.max(50, Number(unit[statKey] || orig));
  const rawDelta = Math.round(orig * pct);
  const next = Math.min(maxStat, Math.max(50, cur + rawDelta));
  const actual = next - cur;
  unit[statKey] = next;
  if (g) {
    g.flags[`added_${statKey}`] = (g.flags[`added_${statKey}`] || 0) + actual;
  }
  return actual;
}

function computeGenesisDmg(actor, victim, rawDmg, turnNumber, opts = {}) {
  const amt = Math.max(0, Math.floor(Number(rawDmg) || 0));
  if (!victim || amt <= 0 || victim.currentHp <= 0) return { hpLoss: 0, absorbed: 0 };
  const dmgType = opts.dmgType || 'normal';
  const law2Sup = isLaw2Superior(actor, victim, opts) && turnNumber >= 6;
  if (!law2Sup && isCombatantImmortal(victim)) {
    return { hpLoss: 0, absorbed: 0, immortalBlocked: true };
  }
  let effDmg = amt;
  if (dmgType === 'true' && !law2Sup) {
    const tr = getTrueDamageResistPct(victim, actor);
    effDmg = Math.max(1, Math.floor(effDmg * Math.max(0.15, 1 - tr)));
  }
  const pierceRatio = law2Sup || dmgType === 'absolute' || dmgType === 'true'
    ? 1.0
    : Math.min(1, Math.max(0, Number(opts.shieldPiercePct || 0)));

  const res = absorbDamageWithShield(victim, effDmg, {
    damageType: dmgType === 'absolute' ? 'genesis_absolute' : 'genesis_skill',
    pierceRatio,
    ignoresShield: pierceRatio >= 1,
    minHp: Number(opts.minHp || 0),
    turnNumber,
    attacker: actor,
    mode: opts.mode,
    dungeonRules: opts.dungeonRules,
  });
  const totalDealt = res.hpLoss + res.absorbed;
  if (totalDealt > 0) {
    if (actor?.state?.ultimate?.active) actor.state.ultimate.dmgDealt += totalDealt;
    if (victim?.state?.ultimate?.active) victim.state.ultimate.dmgTaken += totalDealt;
  }
  return res;
}

function buildSkillCtx({
  actor,
  target = null,
  allies = null,
  enemies = null,
  rng = Math.random,
  turnNumber = 1,
  fastMode = false,
  mode = null,
  dungeonRules = false,
  skill,
  tags = null,
}) {
  const allyList = Array.isArray(allies) && allies.length > 0 ? allies : [actor];
  const enemyList = Array.isArray(enemies) && enemies.length > 0 ? enemies : (target ? [target] : []);
  const actorRank = getTierRank(actor);
  const targetRank = target ? getTierRank(target) : 0;
  const exempt = isGenesisExemptBattle(actor, target, { mode, dungeonRules })
    || allyList.some((u) => isGenesisExemptUnit(u, { mode, dungeonRules }))
    || enemyList.some((u) => isGenesisExemptUnit(u, { mode, dungeonRules }));
  const hasEnemyGenesis = !exempt && enemyList.some((e) => e && e.currentHp > 0 && getTierRank(e) >= 5);
  const isMirrorEnemy = !exempt && actorRank >= 5 && targetRank >= 5;
  const isLaw2Suppressor = !exempt && actorRank >= 5 && actorRank > targetRank;

  const scale = (rawVal, category = 'enemyDmg') => {
    const val = Number(rawVal) || 0;
    if (category.startsWith('self')) {
      return hasEnemyGenesis ? val * getLaw1MirrorDamping(skill, category) : val;
    }
    if (isMirrorEnemy || exempt) {
      return val * getLaw1MirrorDamping(skill, category);
    }
    return val;
  };

  const log = (msg) => {
    if (!fastMode && tags && msg) tags.push(msg);
  };

  return {
    actor,
    target,
    allies: allyList,
    enemies: enemyList,
    rng,
    turnNumber,
    fastMode,
    mode,
    dungeonRules,
    skill,
    pairCtx: {
      actorRank,
      targetRank,
      exempt,
      hasEnemyGenesis,
      isMirrorEnemy,
      isLaw2Suppressor,
      tierGap: actorRank - targetRank,
    },
    scale,
    log,
    heal: (unit, rawAmt, label) => {
      const gained = applyHeal(unit, rawAmt);
      if (gained > 0 && label) log(`${label} (+${gained.toLocaleString('vi-VN')} HP)`);
      return gained;
    },
    shield: (unit, rawAmt, label) => {
      const gained = addShield(unit, rawAmt);
      if (gained > 0 && label) log(`${label} (+${gained.toLocaleString('vi-VN')} Khiên)`);
      return gained;
    },
    applyDebuff: (victim, bucket, srcId, rawPct, turns, label) => {
      if (!victim || victim.currentHp <= 0) return false;
      const pct = scale(rawPct, 'enemyDebuff');
      const ok = applyDebuffSource(victim, bucket, srcId, pct, turns);
      if (ok && label) log(label);
      return ok;
    },
    applyBurn: (victim, srcId, cfg, label) => {
      if (!victim || victim.currentHp <= 0) return false;
      const pct = scale(cfg.pct, 'enemyDot');
      const ok = applyBurnSource(victim, srcId, { ...cfg, pct });
      if (ok && label) log(label);
      return ok;
    },
    applyPoison: (victim, srcId, cfg, label) => {
      if (!victim || victim.currentHp <= 0) return false;
      const pct = scale(cfg.pct, 'enemyDot');
      const ok = applyPoisonSource(victim, srcId, { ...cfg, pct });
      if (ok && label) log(label);
      return ok;
    },
    dealGenesisDmg: (victim, rawDmg, dmgType = 'true', label = '') => {
      let effRaw = Number(rawDmg) || 0;
      if (exempt && victim && effRaw > Number(actor.atk || 500) * 2.5) {
        effRaw = Math.round(Number(actor.atk || 500) * 2.5);
      }
      const prevShield = Number(victim?.shield || 0);
      const res = computeGenesisDmg(actor, victim, effRaw, turnNumber, {
        dmgType,
        mode,
        dungeonRules,
        minHp: 0,
      });
      if (!fastMode && tags && label) {
        if (res.immortalBlocked) {
          log(`${label} (Bất Tử miễn nhiễm)`);
        } else if (res.hpLoss > 0 && res.absorbed === 0) {
          const isShieldBypass = dmgType === 'true' || dmgType === 'absolute' || prevShield > 0;
          const bypassTag = isShieldBypass ? ' • ST chuẩn xuyên khiên' : '';
          log(`${label} (-${res.hpLoss.toLocaleString('vi-VN')} HP${bypassTag})`);
        } else if (res.hpLoss > 0 && res.absorbed > 0) {
          log(`${label} (-${res.hpLoss.toLocaleString('vi-VN')} HP • khiên chặn ${res.absorbed.toLocaleString('vi-VN')})`);
        } else if (res.hpLoss === 0 && res.absorbed > 0) {
          log(`${label} (-0 HP • khiên chặn ${res.absorbed.toLocaleString('vi-VN')})`);
        }
      }
      return res;
    },
    cleanse: (unit, count, label) => {
      const cl = cleanseCombatantDebuffs(unit, count, turnNumber);
      if (cl.length > 0 && label) log(`${label} (${cl.join(' + ')})`);
      return cl;
    },
  };
}

// =========================================================================
// 31/31 ZERO-DUPLICATE GENESIS DIVINE SKILL REGISTRY
// =========================================================================
const RAW_GENESIS_SKILLS = [
  // -----------------------------------------------------------------------
  // #0 / #11: Fuyumi Exclusive — cuu_vi_hong_ho
  // -----------------------------------------------------------------------
  {
    petType: 'cuu_vi_hong_ho',
    genesisId: 'gen_fuyumi_hong_mong_de_sac',
    name: 'Hồng Mông Sáng Thế — Cửu Vĩ Đế Sắc',
    mechanicTag: 'supreme_chaos_tails_and_domain_drain',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.40,
    desc: 'Khai mở 9 Vĩ Bất Tử tái tạo (+2 mỗi 3 hiệp; Mirror 3 Vĩ), rút -2 Linh Mạch địch mỗi hiệp, +100% toàn chỉ số & giáng 50% MaxHP ST Hỗn Độn.',
    onBattleStart(ctx) {
      const { actor, scale, log } = ctx;
      const tails = ctx.pairCtx.hasEnemyGenesis ? 3 : 9;
      if ((actor.state?.antiImmortalityTurns || 0) <= 0) {
        actor.state.immortalHits = Math.max(actor.state.immortalHits || 0, tails);
      }
      addCombatantStatPct(actor, 'atk', scale(0.80, 'selfStat'));
      addCombatantStatPct(actor, 'def', scale(0.80, 'selfStat'));
      addCombatantStatPct(actor, 'spd', scale(0.80, 'selfStat'));
      const g = getOrCreateGenesisState(actor);
      g.trueDmgResistBonus = Math.max(g.trueDmgResistBonus, scale(1.0, 'selfDr'));
      g.dotResistBonus = Math.max(g.dotResistBonus, scale(1.0, 'selfDr'));
      ctx.shield(actor, actor.maxHp * scale(0.90, 'selfShield'), 'Đế Sắc Hộ Thuẫn');
      log(`Cửu Vĩ Đế Sắc (${(actor.state?.antiImmortalityTurns || 0) > 0 ? 'Bị Khóa Bất Tử' : `${tails} Vĩ Bất Tử`})`);
    },
    onTurnStart(ctx) {
      const { actor, target, turnNumber, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      if (!ctx.pairCtx.hasEnemyGenesis && turnNumber > 1 && turnNumber % 3 === 0 && (actor.state?.antiImmortalityTurns || 0) <= 0) {
        actor.state.immortalHits = Math.min(9, (actor.state.immortalHits || 0) + 2);
        log('Tái Tạo +2 Vĩ Bất Tử');
      }
      if (target && target.currentHp > 0) {
        const drainSide = target.domainRuntime?.side;
        if (drainSide && drainSide.hasDomain && drainSide.activated && !drainSide.indestructible && drainSide.energy > 0) {
          const drainAmt = ctx.pairCtx.isMirrorEnemy ? 0 : 2;
          if (drainAmt > 0) {
            const ownSide = actor.domainRuntime?.side || null;
            const dRes = drainEnemyDomainEnergy(ownSide, drainSide, drainAmt, {
              sourceLabel: 'Đoạt Linh Mạch Vực',
              ownerId: actor.id,
              targetName: target.name,
            });
            if (target.domainRuntime?.own) target.domainRuntime.own.energy = drainSide.energy;
            if (dRes.brokeEnemyDomain && ownSide && drainSide) {
              const syncEvs = [];
              syncDomainModifiersAndMaxHp(actor, target, { attacker: ownSide, defender: drainSide }, syncEvs, turnNumber, {
                mode: ctx.mode,
                dungeonRules: ctx.dungeonRules,
              });
              for (const sev of syncEvs) {
                if (sev?.skill) log(sev.skill);
              }
            }
            if (dRes.drained > 0) {
              log(`Đoạt -${dRes.drained} Linh Mạch Vực${dRes.brokeEnemyDomain ? ' (Vỡ Vực!)' : ''}`);
            }
          }
        }
        ctx.applyDebuff(target, 'atk', 'gen_fuyumi_decree', 0.45, 2);
        ctx.applyDebuff(target, 'def', 'gen_fuyumi_decree', 0.45, 2);
        const decreePct = scale(0.42, 'enemyDmg');
        ctx.dealGenesisDmg(target, target.maxHp * decreePct, 'true', 'Sáng Thế Đế Sắc');
      }
      g.triggerCounts.decree = (g.triggerCounts.decree || 0) + 1;
    },
    onPreAttack(ctx, hitCtx) {
      const { scale } = ctx;
      hitCtx.lifestealPct = Math.max(hitCtx.lifestealPct || 0, scale(0.45, 'selfHeal'));
      hitCtx.dodgeIgnorePct = Math.max(hitCtx.dodgeIgnorePct || 0, ctx.pairCtx.isMirrorEnemy ? 0.15 : 1.0);
      hitCtx.ignoreEnemyDmgRedPct = Math.max(hitCtx.ignoreEnemyDmgRedPct || 0, ctx.pairCtx.isMirrorEnemy ? 0.15 : 1.0);
    },
  },

  // -----------------------------------------------------------------------
  // #1: hong_mong_cuu_vy_tien — Karma Buff-Strip / Inversion & Dealt Siphon
  // -----------------------------------------------------------------------
  {
    petType: 'hong_mong_cuu_vy_tien',
    genesisId: 'gen_hong_mong_nhan_qua_dao_nghich',
    name: 'Hồng Mông Nhân Quả — Nghịch Mệnh Cửu Ấn',
    mechanicTag: 'karma_buff_strip_and_inversion',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.35,
    desc: 'Khởi đầu tích 3 Ấn Nhân Quả; mỗi hiệp tước buff/khiên địch đảo ngược thành ATK & Khiên bản thân, kèm bùng nổ Nhân Quả ST chuẩn.',
    onBattleStart(ctx) {
      const g = getOrCreateGenesisState(ctx.actor);
      g.karmicMarks = 3;
      ctx.shield(ctx.actor, ctx.actor.maxHp * ctx.scale(0.50, 'selfShield'), 'Nhân Quả Hộ Thuẫn');
      ctx.log('Nhân Quả Cửu Ấn (3 Ấn)');
    },
    onTurnStart(ctx) {
      const { actor, target, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.karmicMarks += 1;
      if (g.karmicMarks >= 2 && target && target.currentHp > 0) {
        g.karmicMarks -= 2;
        let invertedVal = 0;
        if (target.shield > 0) {
          const stripPct = ctx.pairCtx.isMirrorEnemy ? 0.15 : 0.80;
          const stolenSh = Math.floor(target.shield * stripPct);
          target.shield = Math.max(0, target.shield - stolenSh);
          invertedVal += stolenSh;
        }
        if ((target.state?.damageReductionTurns || 0) > 0 && !ctx.pairCtx.isMirrorEnemy) {
          target.state.damageReductionTurns = 0;
          target.state.damageReductionPct = 0;
          invertedVal += Math.floor(target.maxHp * 0.08);
        }
        ctx.applyDebuff(target, 'atk', 'gen_karma_inv', 0.36, 2);
        ctx.applyDebuff(target, 'def', 'gen_karma_inv', 0.36, 2);
        if (invertedVal > 0) {
          ctx.shield(actor, invertedVal * scale(0.80, 'selfShield'), 'Nghịch Chuyển Khiên');
        }
        const burst = target.maxHp * scale(0.24, 'enemyDmg') + Math.min(actor.maxHp * 0.25, invertedVal * scale(0.5, 'enemyDmg'));
        ctx.dealGenesisDmg(target, burst, 'true', 'Nhân Quả Phán Quyết');
        log('Nghịch Mệnh Tước Ấn');
      }
    },
  },

  // -----------------------------------------------------------------------
  // #2: huyet_nguyet_thien_lang_nu — Blood-Moon Contract (Overheal->Shield + CurrentHP Rip + Execute <35%)
  // -----------------------------------------------------------------------
  {
    petType: 'huyet_nguyet_thien_lang_nu',
    genesisId: 'gen_huyet_nguyet_khe_uoc',
    name: 'Huyết Nguyệt Khế Ước — Phệ Mệnh Huyết Tế',
    mechanicTag: 'blood_contract_overheal_shield_and_execute',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.35,
    desc: 'Chuyển 100% Hồi Máu dư thành Huyết Thuẫn; mỗi đòn rút 18% CurrentHP ST Chuẩn, giảm 100% Hồi Máu & Kết Liễu dưới 35% HP.',
    onBattleStart(ctx) {
      const { actor, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.flags.overhealToShieldRatio = scale(1.0, 'selfShield');
      addCombatantStatPct(actor, 'atk', scale(0.40, 'selfStat'));
      addCombatantStatPct(actor, 'spd', scale(0.28, 'selfStat'));
      log('Huyết Nguyệt Khế Ước');
    },
    onPreAttack(ctx, hitCtx) {
      hitCtx.lifestealPct = Math.max(hitCtx.lifestealPct || 0, ctx.scale(0.45, 'selfHeal'));
    },
    onPostDamage(ctx, postCtx) {
      const { actor, target, scale, rng, log } = ctx;
      if (!target || target.currentHp <= 0 || postCtx.isExtraStrike) return;
      const ripRaw = Math.max(target.maxHp * scale(0.08, 'enemyDmg'), target.currentHp * scale(0.16, 'enemyDmg'));
      ctx.dealGenesisDmg(target, ripRaw, 'true', 'Phệ Mệnh Huyết Nhận');
      ctx.applyDebuff(target, 'healRed', 'gen_blood_contract', 0.85, 2);

      // Threshold Execute < 35% HP (Mirror: 15% proc at < 15% HP)
      const hpRatio = target.currentHp / Math.max(1, target.maxHp);
      const canExec = ctx.pairCtx.isMirrorEnemy
        ? (hpRatio < 0.12 && rng() < 0.15)
        : (ctx.pairCtx.isLaw2Suppressor && ctx.turnNumber >= 3 && hpRatio < 0.35);
      if (canExec) {
        guardGenesisIncomingHpChange(target, target.currentHp + 1, ctx.turnNumber, {
          attacker: actor,
          minHp: 0,
          channel: 'genesis_execute',
          mode: ctx.mode,
          dungeonRules: ctx.dungeonRules,
        });
        log('Huyết Tế Kết Liễu');
      }
    },
  },

  // -----------------------------------------------------------------------
  // #3: xich_diem_phuong_hoang_co — Multi-Rebirth (3x) + Ash Supernova Detonation
  // -----------------------------------------------------------------------
  {
    petType: 'xich_diem_phuong_hoang_co',
    genesisId: 'gen_xich_diem_tan_diem_niet_ban',
    name: 'Niết Bàn Tẫn Diệm — Phượng Hoàng Trọng Sinh Vực',
    mechanicTag: 'phoenix_multi_rebirth_and_ash_supernova',
    mirrorEnemyFactor: 0.20,
    mirrorSelfFactor: 0.35,
    desc: 'Tái sinh tối đa 3 lần (Mirror 1 lần) xuyên khóa Bất Tử cấp thấp; mỗi 2 hiệp kích nổ Siêu Tân Tinh bằng 200% lượng Thiêu Đốt.',
    onBattleStart(ctx) {
      const g = getOrCreateGenesisState(ctx.actor);
      g.flags.phoenixRebirthsLeft = ctx.pairCtx.hasEnemyGenesis ? 1 : 3;
      addCombatantStatPct(ctx.actor, 'atk', ctx.scale(0.45, 'selfStat'));
      g.dotResistBonus = Math.max(g.dotResistBonus, ctx.scale(0.40, 'selfDr'));
      if (ctx.target) {
        ctx.applyBurn(ctx.target, 'gen_phoenix_ash', { pct: 0.14, turns: 3, ignoresShield: true, label: 'Tẫn Diệm' }, 'Gieo Tẫn Diệm');
      }
    },
    onTurnStart(ctx) {
      const { actor, target, turnNumber, scale, log } = ctx;
      if (!target || target.currentHp <= 0) return;
      ctx.applyBurn(target, 'gen_phoenix_ash', { pct: 0.14, turns: 3, ignoresShield: true, label: 'Tẫn Diệm' });
      if (turnNumber % 2 === 0) {
        const activeBurnPct = Number(target.state?.burnPct || 0.08);
        const novaDmg = target.maxHp * (activeBurnPct * scale(2.0, 'enemyDmg') + scale(0.14, 'enemyDmg'));
        ctx.dealGenesisDmg(target, novaDmg, 'true', 'Siêu Tân Tinh Tẫn Diệm');
        log('Phượng Hoàng Tân Tinh Nổ');
      }
    },
    onFatalCheck(ctx) {
      const { actor, scale, log } = ctx;
      if ((actor.state?.antiImmortalityTurns || 0) > 0) return null;
      const g = getOrCreateGenesisState(actor);
      if ((g.flags.phoenixRebirthsLeft || 0) <= 0) return null;
      g.flags.phoenixRebirthsLeft -= 1;
      const mirrorCut = Math.max(0, Math.min(0.60, Number(g.flags.soulSeveredMirrorReviveCut || 0)));
      const revHp = Math.max(1, Math.floor(actor.maxHp * scale(0.75, 'selfHeal') * (1 - mirrorCut)));
      actor.currentHp = revHp;
      ctx.cleanse(actor, 99);
      ctx.shield(actor, actor.maxHp * scale(0.45, 'selfShield'), 'Niết Bàn Diệm Thuẫn');
      addCombatantStatPct(actor, 'atk', scale(0.30, 'selfStat'));
      log(`Phượng Hoàng Niết Bàn (còn ${g.flags.phoenixRebirthsLeft} lần)`);
      return {
        survived: true,
        hp: revHp,
        label: 'Niết Bàn Tẫn Diệm Trọng Sinh',
      };
    },
  },

  // -----------------------------------------------------------------------
  // #4: bach_de_kiem_ho_quan — Permanent Armor Shatter + DEF Siphon + 2nd-Hit Severance
  // -----------------------------------------------------------------------
  {
    petType: 'bach_de_kiem_ho_quan',
    genesisId: 'gen_bach_de_kiem_y_toai_giap',
    name: 'Bạch Đế Kiếm Ý — Vạn Giáp Câu Toái',
    mechanicTag: 'permanent_armor_shatter_and_severance',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.40,
    desc: 'Phá vĩnh viễn DEF địch mỗi đòn hấp thụ 50% thành ATK, +50% Tỷ Lệ & +80% ST Bạo Kích, đòn chẵn chém 260% ATK Đoạn Mệnh.',
    onBattleStart(ctx) {
      const { actor, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      actor.critRate = Math.min(1.0, (actor.critRate || 0.05) + scale(0.45, 'selfStat'));
      addCombatantStatPct(actor, 'atk', scale(0.35, 'selfStat'));
      g.reflectResistBonus = Math.max(g.reflectResistBonus, scale(0.40, 'selfDr'));
      g.flags.swordHits = 0;
      log('Bạch Đế Kiếm Ý Khai Trận');
    },
    onPreAttack(ctx, hitCtx) {
      const { scale } = ctx;
      hitCtx.critDmgBonusPct = (hitCtx.critDmgBonusPct || 0) + scale(0.75, 'selfStat');
      hitCtx.defPiercePct = Math.max(hitCtx.defPiercePct || 0, ctx.pairCtx.isMirrorEnemy ? 0.15 : 1.0);
      hitCtx.shieldPiercePct = Math.max(hitCtx.shieldPiercePct || 0, ctx.pairCtx.isMirrorEnemy ? 0.15 : 1.0);
      hitCtx.ignoreEnemyDmgRedPct = Math.max(hitCtx.ignoreEnemyDmgRedPct || 0, ctx.pairCtx.isMirrorEnemy ? 0.15 : 1.0);
    },
    onPostDamage(ctx, postCtx) {
      const { actor, target, scale, log } = ctx;
      if (!target || target.currentHp <= 0 || postCtx.isExtraStrike) return;
      const g = getOrCreateGenesisState(actor);
      g.flags.swordHits = (g.flags.swordHits || 0) + 1;
      const shredPct = scale(0.22, 'enemyDebuff');
      const rawShred = Math.floor(Number(target.def || 0) * shredPct);
      if (rawShred > 0 && (g.flags.totalShattered || 0) < (target.baseDef || target.def) * 0.85) {
        target.def = Math.max(50, target.def - rawShred);
        g.flags.totalShattered = (g.flags.totalShattered || 0) + rawShred;
        const absorb = Math.floor(rawShred * scale(0.50, 'selfStat'));
        actor.atk += absorb;
        log(`Toái Giáp -${rawShred} DEF → +${absorb} ATK`);
      }
      if (g.flags.swordHits % 2 === 0) {
        const sevDmg = actor.atk * scale(2.40, 'enemyDmg') + target.maxHp * scale(0.20, 'enemyDmg');
        ctx.dealGenesisDmg(target, sevDmg, 'true', 'Kiếm Ý Đoạn Mệnh');
      }
    },
  },

  // -----------------------------------------------------------------------
  // #5: thuong_hai_long_nu — Cryo-Cleanse Tide Shield + Shield-Scaled Hydro Surge + SPD Crush/Freeze
  // -----------------------------------------------------------------------
  {
    petType: 'thuong_hai_long_nu',
    genesisId: 'gen_thuong_hai_ap_trieu',
    name: 'Thương Hải Áp Triều — Long Cung Bất Diệt Hải',
    mechanicTag: 'tide_shield_scaled_hydro_surge_and_cryo_crush',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.40,
    desc: 'Khởi tạo Hộ Thuẫn Thủy Triều 90% MaxHP (+32%/hiệp), thanh tẩy 2 debuff/hiệp, nghiền -55% SPD địch & giáng Sóng Triều theo 100% Khiên hiện tại.',
    onBattleStart(ctx) {
      const { actor, scale } = ctx;
      addCombatantStatPct(actor, 'def', scale(0.45, 'selfStat'));
      ctx.shield(actor, actor.maxHp * scale(0.90, 'selfShield'), 'Long Cung Thủy Triều Thuẫn');
    },
    onTurnStart(ctx) {
      const { actor, target, scale, rng, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.trueDmgResistBonus = Math.max(g.trueDmgResistBonus, scale(0.40, 'selfDr'));
      ctx.cleanse(actor, ctx.pairCtx.hasEnemyGenesis ? 1 : 2, 'Hải Triều Tẩy Trần');
      ctx.shield(actor, actor.maxHp * scale(0.32, 'selfShield'), 'Hải Triều Tái Tạo');
      if (target && target.currentHp > 0) {
        ctx.applyDebuff(target, 'spd', 'gen_tide_crush', 0.55, 2, 'Áp Triều Giảm Tốc');
        ctx.applyDebuff(target, 'atk', 'gen_tide_crush', 0.35, 2);
        const freezeProc = compressTurnLockToProc(1, ctx.pairCtx.isMirrorEnemy ? scale(1, 'enemyLock') : 0.45);
        if (rng() < freezeProc.chance) {
          const res = rollControlResist(target, rng, 'freeze');
          if (!res.resisted) {
            target.state.isStunned = true;
            log('Băng Triều Phong Tỏa');
          }
        }
        const surge = (actor.shield || 0) * scale(0.95, 'enemyDmg') + target.maxHp * scale(0.18, 'enemyDmg');
        ctx.dealGenesisDmg(target, surge, 'true', 'Thương Hải Sóng Triều');
      }
    },
  },

  // -----------------------------------------------------------------------
  // #6: tu_tieu_loi_ho_quan — Supreme First Strike + 4-Arc Chain Lightning + Shield Overload
  // -----------------------------------------------------------------------
  {
    petType: 'tu_tieu_loi_ho_quan',
    genesisId: 'gen_tu_tieu_cuu_thien_loi_lien',
    name: 'Cửu Tiêu Lôi Liên — Tật Điện Phá Vực',
    mechanicTag: 'supreme_priority_and_multi_arc_chain_lightning',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.35,
    desc: 'Ưu tiên Tiên Thủ tối cao, +55% SPD & phóng 4 Tia Lôi Liên hoàn 85% ATK/tia xuyên DEF, phá 300% Khiên & cướp SPD.',
    firstStrikePriority: 2,
    onBattleStart(ctx) {
      const { actor, scale, log } = ctx;
      addCombatantStatPct(actor, 'spd', scale(0.55, 'selfStat'));
      addCombatantStatPct(actor, 'atk', scale(0.35, 'selfStat'));
      const g = getOrCreateGenesisState(actor);
      g.reflectResistBonus = Math.max(g.reflectResistBonus, scale(0.35, 'selfDr'));
      log('Cửu Tiêu Tiên Thủ Khai Trận');
    },
    onPreAttack(ctx, hitCtx) {
      hitCtx.dodgeIgnorePct = Math.max(hitCtx.dodgeIgnorePct || 0, ctx.pairCtx.isMirrorEnemy ? 0.35 : 1.0);
    },
    onPostDamage(ctx, postCtx) {
      const { actor, target, scale, rng, log } = ctx;
      if (!target || target.currentHp <= 0 || postCtx.isExtraStrike) return;
      const g = getOrCreateGenesisState(actor);
      const arcs = ctx.pairCtx.isMirrorEnemy ? 1 : 4;
      const ratio = ctx.pairCtx.isMirrorEnemy ? scale(3.40, 'enemyDmg') : 0.85;
      for (let i = 0; i < arcs; i += 1) {
        g.extraHitsQueue.push({
          label: `Lôi Liên Tia #${i + 1}`,
          atkRatio: ratio,
          defPierce: ctx.pairCtx.isMirrorEnemy ? 0.15 : 1.0,
          shieldDamageMult: ctx.pairCtx.isMirrorEnemy ? 1.45 : 3.0,
          dodgeIgnore: ctx.pairCtx.isMirrorEnemy ? 0.35 : 1.0,
        });
      }
      const stealPct = scale(0.25, 'enemyDrain');
      const stolen = Math.floor(target.spd * stealPct);
      if (stolen > 0) {
        target.spd = Math.max(50, target.spd - stolen);
        actor.spd += stolen;
      }
      const stunProc = ctx.pairCtx.isMirrorEnemy ? scale(0.60, 'enemyLock') : 0.55;
      if (rng() < stunProc) {
        const res = rollControlResist(target, rng, 'stun');
        if (!res.resisted) target.state.isStunned = true;
      }
      log(`Phóng ${arcs} Tia Lôi Liên`);
    },
  },

  // -----------------------------------------------------------------------
  // #7: van_hoa_linh_loc_co — World-Tree HoT + Permanent MaxHP Bloom Expansion + Poison-to-Heal
  // -----------------------------------------------------------------------
  {
    petType: 'van_hoa_linh_loc_co',
    genesisId: 'gen_van_hoa_the_gioi_thu',
    name: 'Thế Giới Thụ Thanh Hoa — Vạn Độc Quy Sinh',
    mechanicTag: 'world_tree_maxhp_bloom_and_poison_sustain',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.35,
    desc: 'Mỗi 2 hiệp nở Hoa Thế Giới Thụ vĩnh viễn mở rộng +15% MaxHP (tối đa +60%), hồi 26% MaxHP/hiệp & chuyển 100% ST Độc Gốc Cây thành HP.',
    onBattleStart(ctx) {
      const g = getOrCreateGenesisState(ctx.actor);
      g.dotResistBonus = Math.max(g.dotResistBonus, ctx.scale(0.80, 'selfDr'));
      g.flags.bloomStacks = 0;
      ctx.log('Thế Giới Thụ Thanh Hoa');
    },
    onTurnStart(ctx) {
      const { actor, target, turnNumber, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      ctx.heal(actor, actor.maxHp * scale(0.24, 'selfHeal'), 'Thanh Hoa Hồi Sinh');
      if (turnNumber % 2 === 1 && (g.flags.bloomStacks || 0) < 4) {
        g.flags.bloomStacks += 1;
        const pct = scale(0.15, 'selfStat');
        const gainHp = Math.round((g.baseMaxHp || actor.maxHp) * pct);
        const sdCap = Number(actor.state?._suddenDeathMaxHpCap || 0);
        const nextMax = sdCap > 0 ? Math.min(sdCap, actor.maxHp + gainHp) : (actor.maxHp + gainHp);
        const actualGain = Math.max(0, nextMax - actor.maxHp);
        if (actualGain > 0) {
          actor.maxHp = nextMax;
          actor.currentHp = Math.min(actor.maxHp, actor.currentHp + actualGain);
          log(`Thế Giới Thụ Nở Hoa (+${Math.round(pct * 100)}% MaxHP)`);
        }
      }
      if (target && target.currentHp > 0) {
        const poisonPct = Math.min(0.24, 0.13 + (g.flags.bloomStacks || 0) * 0.03);
        ctx.applyPoison(target, 'gen_world_tree_root', { pct: poisonPct, turns: 3, ignoresShield: true, label: 'Rễ Thế Giới Thụ' });
        const bloomDmg = ctx.dealGenesisDmg(target, target.maxHp * scale(0.22, 'enemyDmg'), 'true', 'Thanh Hoa Độc Nổ');
        if (bloomDmg.hpLoss > 0) {
          ctx.heal(actor, bloomDmg.hpLoss * scale(0.80, 'selfHeal'));
        }
      }
    },
  },

  // -----------------------------------------------------------------------
  // #8: thai_am_ngoc_tho_tien — Lunar Full-Moon Evasion + Eclipse Time-Stop (1/3t in Mirror!)
  // -----------------------------------------------------------------------
  {
    petType: 'thai_am_ngoc_tho_tien',
    genesisId: 'gen_thai_am_thuc_nguyet_ngung_dong',
    name: 'Thái Âm Thực Nguyệt — Nguyệt Thần Ngưng Thời',
    mechanicTag: 'lunar_evasion_cycle_and_time_stop_stasis',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 1 / 3,
    desc: 'Khởi đầu nhận 3 tầng Nguyệt Ảnh Né Tuyệt Đối (tái tạo 1 tầng mỗi 3 hiệp ở Mirror = 33.3%), Thực Nguyệt Ngưng Thời bỏ qua lượt địch & kích Liên Hoàn Đòn.',
    onBattleStart(ctx) {
      const { actor, scale, log } = ctx;
      const charges = ctx.pairCtx.hasEnemyGenesis ? 1 : 3;
      actor.state.guaranteedDodgeHits = Math.max(actor.state.guaranteedDodgeHits || 0, charges);
      addCombatantStatPct(actor, 'atk', scale(0.40, 'selfStat'));
      addCombatantStatPct(actor, 'spd', scale(0.35, 'selfStat'));
      log(`Nguyệt Ảnh Toàn Phần (${charges} tầng Né)`);
    },
    onTurnStart(ctx) {
      const { actor, target, turnNumber, rng, log } = ctx;
      const isMirror = ctx.pairCtx.hasEnemyGenesis;
      // R-H3 & Task Brief: 1/3 (33.3%) per-turn proc in Mirror (NO double cycle gate!); 2-turn full cycle outside Mirror
      if (isMirror) {
        const procChance = compressTurnLockToProc(1, 1 / 3).chance;
        if (rng() < procChance) {
          actor.state.guaranteedDodgeHits = Math.max(actor.state.guaranteedDodgeHits || 0, 1);
          log('Nguyệt Ảnh Tái Tạo (1 Né • 33.3%)');
        }
        if (rng() < procChance) {
          actor.state.isDoubleTurn = true;
          log('Thực Nguyệt Gia Tốc (33.3%)');
        }
        if (target && target.currentHp > 0 && rng() < procChance) {
          const res = rollControlResist(target, rng, 'freeze');
          if (!res.resisted) {
            target.state.isStunned = true;
            log('Thực Nguyệt Ngưng Thời (33.3%)');
          }
        }
        if (target && target.currentHp > 0 && turnNumber % 3 === 0) {
          ctx.applyDebuff(target, 'enemyAcc', 'gen_lunar_eclipse', 0.45, 2);
          const crescent = actor.atk * ctx.scale(2.10, 'enemyDmg') + target.maxHp * ctx.scale(0.18, 'enemyDmg');
          ctx.dealGenesisDmg(target, crescent, 'true', 'Nguyệt Luân Xuyên Không');
        }
      } else if (turnNumber % 2 === 0) {
        actor.state.guaranteedDodgeHits = Math.max(actor.state.guaranteedDodgeHits || 0, 2);
        log('Nguyệt Ảnh Tái Tạo (2 Né)');
        actor.state.isDoubleTurn = true;
        log('Thực Nguyệt Ngưng Thời (Thêm Lượt)');
        if (target && target.currentHp > 0) {
          target.state.isStunned = true;
          log('Ngưng Đọng Thời Không');
          ctx.applyDebuff(target, 'enemyAcc', 'gen_lunar_eclipse', 0.45, 2);
          const crescent = actor.atk * ctx.scale(2.10, 'enemyDmg') + target.maxHp * ctx.scale(0.18, 'enemyDmg');
          ctx.dealGenesisDmg(target, crescent, 'true', 'Nguyệt Luân Xuyên Không');
        }
      }
    },
  },

  // -----------------------------------------------------------------------
  // #9: tinh_ha_nguyet_mieu_co — Void Single-Hit Cap (20% MaxHP) + 1.5x Debuff Mirror
  // -----------------------------------------------------------------------
  {
    petType: 'tinh_ha_nguyet_mieu_co',
    genesisId: 'gen_tinh_ha_triet_diep_hu_khong',
    name: 'Tinh Hà Triết Điệp — Hư Không Hoán Vị Kính',
    mechanicTag: 'void_single_hit_cap_and_debuff_mirror',
    mirrorEnemyFactor: 0.20,
    mirrorSelfFactor: 0.35,
    desc: 'Khóa trần sát thương mỗi đòn đơn lẻ tối đa 20% MaxHP (Mirror giảm 35% phần dư); phản chiếu 100% debuff địch lên đối thủ ở hiệu lực 1.5x.',
    onBattleStart(ctx) {
      addCombatantStatPct(ctx.actor, 'spd', ctx.scale(0.35, 'selfStat'));
      ctx.log('Hư Không Hoán Vị Kính');
    },
    onReceiveDamage(ctx, dmgCtx) {
      const { actor, scale, log } = ctx;
      const cap = Math.floor(actor.maxHp * 0.20);
      if (dmgCtx.incomingDamage > cap) {
        if (ctx.pairCtx.isMirrorEnemy) {
          const excess = dmgCtx.incomingDamage - cap;
          dmgCtx.incomingDamage = cap + Math.floor(excess * (1 - scale(1.0, 'selfDr')));
        } else {
          dmgCtx.incomingDamage = cap;
          log(`Hư Không Giới Hạn (Trần ${cap.toLocaleString('vi-VN')})`);
        }
      }
    },
    onTurnStart(ctx) {
      const { actor, target, scale, rng, log } = ctx;
      if (!target || target.currentHp <= 0) return;
      const mirrorMult = ctx.pairCtx.isMirrorEnemy ? 1.0 : 1.5;
      const mirrorChance = ctx.pairCtx.isMirrorEnemy ? scale(1.0, 'enemyLock') : 1.0;
      if (rng() < mirrorChance && actor.state?.debuffSources) {
        let reflected = 0;
        for (const bucket of ['atk', 'def', 'spd', 'healRed']) {
          const map = actor.state.debuffSources[bucket];
          const keys = map ? Object.keys(map) : [];
          if (keys.length > 0) {
            const k = keys[0];
            const entry = map[k];
            delete map[k];
            applyDebuffSource(target, bucket, `void_mirror_${k}`, Math.min(0.65, entry.pct * mirrorMult), entry.turns);
            reflected += 1;
          }
        }
        if (reflected > 0) log(`Hư Vô Phản Kính (${reflected} Debuff)`);
      }
      ctx.dealGenesisDmg(target, target.maxHp * scale(0.20, 'enemyDmg'), 'true', 'Tinh Hà Thứ Nguyên Liệt');
    },
  },

  // -----------------------------------------------------------------------
  // #10: hoang_thien_ky_lan_quan — Exclusive Incoming-Damage Storage -> Tectonic Counter-Quake
  // -----------------------------------------------------------------------
  {
    petType: 'hoang_thien_ky_lan_quan',
    genesisId: 'gen_hoang_thien_bat_bai_bao_luy',
    name: 'Hoàng Thiên Bảo Lũy — Bất Động Địa Chấn',
    mechanicTag: 'exclusive_incoming_dmg_storage_tectonic_counter',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.40,
    desc: 'Lưu trữ sát thương gánh chịu & Khiên chặn để phản giật Địa Chấn 160% DEF + lượng ST đã lưu (bộ lưu trữ duy nhất toàn game).',
    onBattleStart(ctx) {
      const { actor, scale, log } = ctx;
      addCombatantStatPct(actor, 'def', scale(0.75, 'selfStat'));
      const g = getOrCreateGenesisState(actor);
      g.trueDmgResistBonus = Math.max(g.trueDmgResistBonus, scale(0.50, 'selfDr'));
      g.dotResistBonus = Math.max(g.dotResistBonus, scale(0.45, 'selfDr'));
      g.flags.tectonicPool = 0;
      ctx.shield(actor, actor.maxHp * scale(0.85, 'selfShield'), 'Hoàng Thiên Bảo Lũy');
      log('Đế Tôn Địa Mạch Hộ Thể');
    },
    onPostDamage(ctx, postCtx) {
      if (!postCtx?.isDefenderCounterCheck) return;
      const { actor, target, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      const absorbedPlusTaken = Number(postCtx.damageDealt || 0) + Number(postCtx.absorbedByShield || 0);
      if (absorbedPlusTaken > 0) {
        g.flags.tectonicPool = Math.min(actor.maxHp * 1.5, (g.flags.tectonicPool || 0) + absorbedPlusTaken);
      }
      if (target && target.currentHp > 0 && g.flags.tectonicPool > 0) {
        const storedRelease = Math.floor(g.flags.tectonicPool * scale(0.85, 'enemyDmg'));
        g.flags.tectonicPool = 0;
        const quake = actor.def * scale(1.50, 'enemyDmg') + storedRelease;
        ctx.dealGenesisDmg(target, quake, 'true', 'Địa Chấn Phản Xung');
        ctx.applyDebuff(target, 'atk', 'gen_tectonic', 0.30, 2);
        log('Phóng Thích Địa Chấn');
      }
    },
    onTurnStart(ctx) {
      if (ctx.turnNumber % 2 === 0) {
        ctx.shield(ctx.actor, ctx.actor.maxHp * ctx.scale(0.30, 'selfShield'), 'Bảo Lũy Tái Lập');
      }
    },
  },

  // -----------------------------------------------------------------------
  // #12 (V20 #1): linh_tieu_ngan_hac_co — Kinetic Quill-Stack & Stored-Velocity SPD Multi-Volley
  // -----------------------------------------------------------------------
  {
    petType: 'linh_tieu_ngan_hac_co',
    genesisId: 'gen_thien_hac_kiem_vu',
    name: 'Thiên Hạc Kiếm Vũ — Phản Ảnh Lưu Quang',
    mechanicTag: 'kinetic_quill_stack_spd_scaled_volley',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.35,
    desc: 'Tích Ngân Vũ khi né hoặc chịu đòn; đủ 3 Vũ phóng 3 Kiếm Vũ cộng dồn 35% SPD gây 240% sát thương & giảm 25% Tỷ lệ Bạo địch.',
    onBattleStart(ctx) {
      const g = getOrCreateGenesisState(ctx.actor);
      g.flags.silverQuills = 1;
      addCombatantStatPct(ctx.actor, 'spd', ctx.scale(0.30, 'selfStat'));
    },
    onPostDamage(ctx, postCtx) {
      if (!postCtx?.isDefenderCounterCheck) return;
      const g = getOrCreateGenesisState(ctx.actor);
      g.flags.silverQuills = (g.flags.silverQuills || 0) + 1;
    },
    onTurnStart(ctx) {
      const { actor, target, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.flags.silverQuills = (g.flags.silverQuills || 0) + 1;
      if (g.flags.silverQuills >= 3 && target && target.currentHp > 0) {
        g.flags.silverQuills -= 3;
        const volleyDmg = (actor.atk + actor.spd * 0.35) * scale(2.40, 'enemyDmg');
        ctx.dealGenesisDmg(target, volleyDmg, 'normal', 'Thiên Hạc Tam Vũ Trảm');
        target.state.critDebuffPct = Math.min(0.60, (target.state.critDebuffPct || 0) + scale(0.25, 'enemyDebuff'));
        target.state.critDebuffTurns = Math.max(target.state.critDebuffTurns || 0, 2);
        log('Ngân Vũ Lưu Quang (-Crit Địch)');
      }
    },
  },

  // -----------------------------------------------------------------------
  // #13 (V20 #2): han_kim_tuyet_bao_co — Exposed Vitals 2-Turn 100% Auto-Crit Lock + Overdrive
  // -----------------------------------------------------------------------
  {
    petType: 'han_kim_tuyet_bao_co',
    genesisId: 'gen_tuyet_nguyen_huyet_trao',
    name: 'Tuyết Nguyên Huyết Trảo — Đoạn Mạch Liên Kích',
    mechanicTag: 'exposed_vitals_auto_crit_lock_overdrive',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.35,
    desc: 'Mỗi 2 đòn Bạo Kích hoặc ở Hiệp 2 kích hoạt Cuồng Bạo Bạo Kích (100% Crit Rate + +65% Crit DMG trong 2 hiệp) & chém Trảo Huyết.',
    onBattleStart(ctx) {
      const g = getOrCreateGenesisState(ctx.actor);
      g.flags.autoCritTurns = 0;
      g.flags.critTicks = 0;
    },
    onTurnStart(ctx) {
      const g = getOrCreateGenesisState(ctx.actor);
      if (g.flags.autoCritTurns > 0) g.flags.autoCritTurns -= 1;
      if (ctx.turnNumber === 2 && g.flags.autoCritTurns === 0) {
        g.flags.autoCritTurns = ctx.pairCtx.hasEnemyGenesis ? 1 : 2;
        ctx.log('Tuyết Nguyên Khóa Bạo Kích');
      }
    },
    onPreAttack(ctx, hitCtx) {
      const g = getOrCreateGenesisState(ctx.actor);
      if ((g.flags.autoCritTurns || 0) > 0) {
        hitCtx.critRateAdd = (hitCtx.critRateAdd || 0) + ctx.scale(1.0, 'selfStat');
        hitCtx.critDmgBonusPct = (hitCtx.critDmgBonusPct || 0) + ctx.scale(0.65, 'selfStat');
      }
    },
    onPostDamage(ctx, postCtx) {
      const { actor, target, scale, log } = ctx;
      if (!target || target.currentHp <= 0 || postCtx.isExtraStrike) return;
      const g = getOrCreateGenesisState(actor);
      if (postCtx.isCrit) {
        g.flags.critTicks = (g.flags.critTicks || 0) + 1;
        if (g.flags.critTicks >= 2) {
          g.flags.critTicks = 0;
          g.flags.autoCritTurns = ctx.pairCtx.hasEnemyGenesis ? 1 : 2;
          ctx.dealGenesisDmg(target, actor.atk * scale(1.65, 'enemyDmg'), 'true', 'Huyết Trảo Đoạn Mạch');
          log('Khóa 100% Crit (Cuồng Bạo)');
        }
      }
    },
  },

  // -----------------------------------------------------------------------
  // #14 (V20 #3): luc_anh_khong_tuoc_co — Non-Consuming DoT Extension + Epidemic Heal/Shield Cut (R-H4 FIX!)
  // -----------------------------------------------------------------------
  {
    petType: 'luc_anh_khong_tuoc_co',
    genesisId: 'gen_khong_tuoc_khai_binh',
    name: 'Khổng Tước Khai Bình — Vạn Độc Sinh Hoa',
    mechanicTag: 'dot_extension_epidemic_heal_shield_cut_and_3v3_spread',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.35,
    desc: 'Không bao giờ xóa DoT; mỗi đòn kéo dài +1 hiệp mọi Độc/Đốt trên địch, tích Ấn Mắt Công (-12%/tầng Hồi Máu & Khiên) & lan Độc hậu phương 3v3.',
    onBattleStart(ctx) {
      const g = getOrCreateGenesisState(ctx.actor);
      g.flags.peacockEyes = 0;
      ctx.log('Khổng Tước Vạn Độc Sinh Hoa');
    },
    onPostDamage(ctx, postCtx) {
      const { actor, target, enemies, scale, log } = ctx;
      if (!target || target.currentHp <= 0 || postCtx.isExtraStrike) return;
      const g = getOrCreateGenesisState(actor);
      const tg = getOrCreateGenesisState(target);
      g.flags.peacockEyes = Math.min(5, (g.flags.peacockEyes || 0) + 1);
      const cutPct = Math.min(0.60, g.flags.peacockEyes * scale(0.12, 'enemyDebuff'));
      tg.healGainReductionPct = Math.max(tg.healGainReductionPct || 0, cutPct);
      tg.shieldGainReductionPct = Math.max(tg.shieldGainReductionPct || 0, cutPct);

      // Extend all active DoT durations on target by +1 turn (capped at 4 turns) & sync state
      const ext = ctx.pairCtx.isMirrorEnemy ? (ctx.rng() < 0.45 ? 1 : 0) : 1;
      if (ext > 0 && target.state) {
        for (const src of Object.values(target.state.poisonSources || {})) {
          if (Number.isFinite(src.turns)) src.turns = Math.min(4, src.turns + ext);
        }
        for (const src of Object.values(target.state.burnSources || {})) {
          if (Number.isFinite(src.turns)) src.turns = Math.min(4, src.turns + ext);
        }
        syncPoisonState(target, ctx.turnNumber);
        syncBurnState(target);
      }
      // Siphon 8% enemy DEF into ATK & SPD
      const siphAmt = Math.floor(target.def * scale(0.08, 'enemyDrain'));
      if (siphAmt > 0) {
        actor.atk += Math.floor(siphAmt * scale(1.0, 'selfStat'));
        actor.spd += Math.floor(siphAmt * scale(0.5, 'selfStat'));
      }
      // 3v3 Epidemic Poison spread to backline allies
      for (const foe of enemies) {
        if (foe && foe.id !== target.id && foe.currentHp > 0) {
          ctx.applyPoison(foe, 'gen_peacock_epidemic', { pct: 0.05, turns: 2, ignoresShield: true, label: 'Độc Khổng Tước Lan' });
        }
      }
      log(`Mắt Công x${g.flags.peacockEyes} (Kéo Dài DoT)`);
    },
  },

  // -----------------------------------------------------------------------
  // #15 (V20 #4): lac_anh_dao_linh_tien — Pre-Planted Reactive Sakura Seals (Pre-Application CC Intercept)
  // -----------------------------------------------------------------------
  {
    petType: 'lac_anh_dao_linh_tien',
    genesisId: 'gen_bach_hoa_phieu_linh',
    name: 'Bách Hoa Phiêu Linh — Xuân Tức Luân Chuyển',
    mechanicTag: 'reactive_pre_planted_sakura_cc_intercept_seals',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.35,
    desc: 'Gắn sẵn 3 Ấn Anh Đào (Mirror 1 Ấn); tự động chặn CC/Debuff trước khi dính lên bản thân, hồi 18% MaxHP & giảm 18% ATK kẻ đánh.',
    onBattleStart(ctx) {
      const g = getOrCreateGenesisState(ctx.actor);
      g.sakuraSeals = ctx.pairCtx.hasEnemyGenesis ? 1 : 3;
      ctx.log(`Gắn ${g.sakuraSeals} Ấn Anh Đào Hộ Mệnh`);
    },
    onTurnStart(ctx) {
      const g = getOrCreateGenesisState(ctx.actor);
      if (ctx.turnNumber > 1 && ctx.turnNumber % 3 === 0) {
        g.sakuraSeals = ctx.pairCtx.hasEnemyGenesis ? 1 : 3;
        ctx.log(`Tái Gắn ${g.sakuraSeals} Ấn Anh Đào`);
      }
    },
    onReceiveDamage(ctx) {
      const { actor, target, scale } = ctx;
      const g = getOrCreateGenesisState(actor);
      if ((g.flags.pendingSakuraCounterHeal || 0) > 0) {
        g.flags.pendingSakuraCounterHeal = 0;
        ctx.heal(actor, actor.maxHp * scale(0.18, 'selfHeal'), 'Anh Đào Nở Hồi Máu');
        if (target) ctx.applyDebuff(target, 'atk', 'gen_sakura_seal', 0.18, 2);
      }
    },
  },

  // -----------------------------------------------------------------------
  // #16 (V20 #5): hong_lien_cam_ly_tien — Karmic Sustain Echo (Punishes Enemy Healing & Shielding — R-H4 FIX!)
  // -----------------------------------------------------------------------
  {
    petType: 'hong_lien_cam_ly_tien',
    genesisId: 'gen_cam_ly_duoc_long_mon',
    name: 'Hồng Liên Nghịch Thủy — Nhân Quả Tế Đàn',
    mechanicTag: 'karmic_sustain_echo_punishes_enemy_heal_shield',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.35,
    desc: 'Mỗi khi địch Hồi Máu hoặc tạo Khiên sẽ tích Liên Hoa Ấn lưu 45% giá trị; đủ 3 Ấn hoặc mỗi 2 hiệp bùng nổ ST Nhân Quả xuyên Khiên.',
    onBattleStart(ctx) {
      const g = getOrCreateGenesisState(ctx.actor);
      g.karmicEchoStored = 0;
      g.karmicMarks = 0;
      ctx.log('Nhân Quả Tế Đàn Khai Mở');
    },
    onTurnStart(ctx) {
      const { actor, target, turnNumber, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      if (target && target.currentHp > 0 && g.karmicEchoStored > 0 && (turnNumber % 2 === 0 || g.karmicMarks >= 3)) {
        const cap = Math.floor(actor.maxHp * scale(0.22, 'enemyDmg'));
        const dmg = Math.min(cap, Math.floor(g.karmicEchoStored * scale(1.0, 'enemyDmg')));
        g.karmicEchoStored = 0;
        g.karmicMarks = 0;
        if (dmg > 0) {
          ctx.dealGenesisDmg(target, dmg, 'true', 'Liên Hoa Nhân Quả Phản Hồi');
        }
        if (!ctx.pairCtx.hasEnemyGenesis || ctx.rng() < scale(1.0, 'selfHeal')) {
          ctx.cleanse(actor, 1, 'Hồng Liên Tịnh Tâm');
        }
        log('Liên Hoa Ấn Bùng Nổ');
      }
    },
  },

  // -----------------------------------------------------------------------
  // #17 (V20 #6): u_lam_hai_mau_co — Abyssal Pressure Stacks + Sleep + Shield Crush (R-H4 FIX!)
  // -----------------------------------------------------------------------
  {
    petType: 'u_lam_hai_mau_co',
    genesisId: 'gen_thuong_hai_mong_mac',
    name: 'Uyên Hải Áp Suất — Trầm Luân Minh Điện',
    mechanicTag: 'abyssal_pressure_sleep_and_shield_crush',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.35,
    desc: 'Mỗi hiệp tích 1 tầng Uyên Áp (tối đa 6 tầng: +5% Kháng Bạo & Xuyên Khiên); mỗi 3 đòn nghiền 30% Khiên địch, trễ +1h/giảm 20% tích lũy Ult, -15% Tỷ lệ HAX & ru Ngủ 1 hiệp.',
    onBattleStart(ctx) {
      const g = getOrCreateGenesisState(ctx.actor);
      g.flags.abyssStacks = 1;
      g.flags.hitsTaken = 0;
      g.critResistBonus = ctx.scale(0.05, 'selfDr');
      ctx.log('Uyên Hải Áp Suất');
    },
    onTurnStart(ctx) {
      const g = getOrCreateGenesisState(ctx.actor);
      g.flags.abyssStacks = Math.min(6, (g.flags.abyssStacks || 0) + 1);
      g.critResistBonus = g.flags.abyssStacks * ctx.scale(0.05, 'selfDr');
    },
    onPreAttack(ctx, hitCtx) {
      const g = getOrCreateGenesisState(ctx.actor);
      const stacks = g.flags.abyssStacks || 0;
      hitCtx.shieldPiercePct = (hitCtx.shieldPiercePct || 0) + stacks * ctx.scale(0.05, 'enemyDmg');
    },
    onReceiveDamage(ctx) {
      const { actor, target, scale, rng, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.flags.hitsTaken = (g.flags.hitsTaken || 0) + 1;
      if (target && target.currentHp > 0 && (g.flags.hitsTaken % 3 === 0 || (g.flags.abyssStacks || 0) >= 3)) {
        if (target.shield > 0) {
          const crush = Math.floor(target.shield * scale(0.30, 'enemyDrain'));
          target.shield = Math.max(0, target.shield - crush);
        }
        if (!isLaw2Superior(target, actor, ctx)) {
          const tg = getOrCreateGenesisState(target);
          const haxCut = scale(0.15, 'enemyDebuff');
          tg.haxProcPenalty = Math.min(0.60, Math.max(tg.haxProcPenalty || 0, haxCut));
          const u = target.state?.ultimate;
          if (u?.active) {
            const delayTurns = ctx.pairCtx.isMirrorEnemy ? (rng() < 0.15 ? 1 : 0) : 1;
            if (delayTurns > 0) {
              if ((u.cooldown || 0) > 0) {
                u.cooldown += delayTurns;
              } else {
                tg.ultCooldownDelay = Math.min(2, (tg.ultCooldownDelay || 0) + delayTurns);
              }
            }
            const accumCut = ctx.pairCtx.isMirrorEnemy ? scale(0.20, 'enemyDebuff') : 0.20;
            u.dmgDealt = Math.floor(Number(u.dmgDealt || 0) * (1 - accumCut));
            u.dmgTaken = Math.floor(Number(u.dmgTaken || 0) * (1 - accumCut));
            u.hitsLanded = Math.floor(Number(u.hitsLanded || 0) * (1 - accumCut));
          }
        }
        const sleepProc = ctx.pairCtx.isMirrorEnemy ? scale(0.80, 'enemyLock') : 0.70;
        if (rng() < sleepProc) {
          const res = rollControlResist(target, rng, 'sleep');
          if (!res.resisted) {
            target.state.isStunned = true;
            log('Uyên Hải Ru Ngủ & Trễ Ult');
          }
        }
        ctx.dealGenesisDmg(target, actor.maxHp * scale(0.12, 'enemyDmg'), 'true', 'Áp Suất Biển Sâu');
      }
    },
  },

  // -----------------------------------------------------------------------
  // #18 (V20 #7): xich_nhat_kim_o_nu — Solar Shield-Melt Burn
  // -----------------------------------------------------------------------
  {
    petType: 'xich_nhat_kim_o_nu',
    genesisId: 'gen_phu_tang_thap_nhat',
    name: 'Phù Tang Thập Nhật — Chân Hỏa Thực Thuẫn',
    mechanicTag: 'solar_shield_melt_true_fire_conversion',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.35,
    desc: 'Thiêu chảy 35% Khiên địch mỗi hiệp và chuyển 45% lượng Khiên bị đốt thành ST Chuẩn, kèm Chân Hỏa 11% MaxHP xuyên Khiên.',
    onBattleStart(ctx) {
      addCombatantStatPct(ctx.actor, 'atk', ctx.scale(0.32, 'selfStat'));
      ctx.log('Thập Nhật Chân Hỏa Ấn');
    },
    onTurnStart(ctx) {
      const { target, scale, log } = ctx;
      if (!target || target.currentHp <= 0) return;
      ctx.applyBurn(target, 'gen_solar_melt', { pct: 0.11, turns: 3, ignoresShield: true, label: 'Thái Dương Thực Thuẫn' });
      ctx.applyDebuff(target, 'healRed', 'gen_solar_melt', 0.65, 2);
      if (target.shield > 0) {
        const melt = Math.floor(target.shield * scale(0.35, 'enemyDrain'));
        if (melt > 0) {
          target.shield = Math.max(0, target.shield - melt);
          const meltDmg = Math.max(100, Math.floor(melt * scale(0.45, 'enemyDmg')));
          ctx.dealGenesisDmg(target, meltDmg, 'true', 'Thiêu Chảy Khiên');
          log(`Đốt -${melt.toLocaleString('vi-VN')} Khiên`);
        }
      }
    },
  },

  // -----------------------------------------------------------------------
  // #19 (V20 #8): xich_tieu_huynh_hoa_co — Cascading 4-Spark Independent Crit Escalation
  // -----------------------------------------------------------------------
  {
    petType: 'xich_tieu_huynh_hoa_co',
    genesisId: 'gen_tinh_huynh_liet_khong',
    name: 'Tinh Huỳnh Liệt Không — Liên Châu Bạo Diệm',
    mechanicTag: 'cascading_4_spark_crit_amplification',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.35,
    desc: 'Mỗi 3 đòn hoặc Hiệp 2 bắn 4 Tia Lửa Huỳnh Độc Lập (55% ATK/tia); mỗi tia Bạo Kích khuếch đại tia kế tiếp +25% ST theo cấp số nhân.',
    onBattleStart(ctx) {
      ctx.actor.critRate = Math.min(1.0, (ctx.actor.critRate || 0.05) + ctx.scale(0.28, 'selfStat'));
      ctx.log('Huỳnh Hỏa Tụ Quang');
    },
    onPostDamage(ctx, postCtx) {
      const { actor, target, scale, rng, log } = ctx;
      if (!target || target.currentHp <= 0 || postCtx.isExtraStrike) return;
      const g = getOrCreateGenesisState(actor);
      g.flags.sparkHits = (g.flags.sparkHits || 0) + 1;
      if (g.flags.sparkHits >= 2 || ctx.turnNumber === 2) {
        g.flags.sparkHits = 0;
        let cascadeMult = 1.0;
        let totalSparkDmg = 0;
        let critSparks = 0;
        for (let i = 0; i < 4; i += 1) {
          let sDmg = actor.atk * scale(0.55, 'enemyDmg') * cascadeMult;
          if (rng() < Math.min(0.95, actor.critRate || 0.25)) {
            sDmg *= 1.50;
            cascadeMult *= (1 + scale(0.25, 'selfStat'));
            critSparks += 1;
          }
          totalSparkDmg += sDmg;
        }
        ctx.dealGenesisDmg(target, totalSparkDmg, 'normal', `Liên Châu 4 Tia (${critSparks} Bạo)`);
        log(`Bạo Diệm Khuếch Đại ×${cascadeMult.toFixed(2)}`);
      }
    },
  },

  // -----------------------------------------------------------------------
  // #20 (V20 #9): cuu_tran_ngoc_quy_co — Deferred Earth Stagger Pool (R-H4 FIX — NO Single-Hit Cap!)
  // -----------------------------------------------------------------------
  {
    petType: 'cuu_tran_ngoc_quy_co',
    genesisId: 'gen_hau_tho_bat_tran',
    name: 'Cửu Trấn Bất Động — Trì Hoãn Địa Mạch',
    mechanicTag: 'deferred_damage_stagger_pool_def_mitigation',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.35,
    desc: 'Trì hoãn 45% sát thương dồn vào Hồ Địa Mạch trong 3 hiệp; mỗi hiệp giảm tải bởi DEF/(DEF+1000) & cộng dồn +12% DEF (tối đa 4 tầng).',
    onBattleStart(ctx) {
      const g = getOrCreateGenesisState(ctx.actor);
      g.deferredEarthPool = 0;
      g.flags.earthStacks = 0;
      ctx.shield(ctx.actor, ctx.actor.def * ctx.scale(0.80, 'selfShield'), 'Địa Mạch Quy Thuẫn');
    },
    onReceiveDamage(ctx, dmgCtx) {
      const { actor, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      const staggerPct = scale(0.45, 'selfDr');
      const deferred = Math.floor(dmgCtx.incomingDamage * staggerPct);
      if (deferred > 0) {
        dmgCtx.incomingDamage -= deferred;
        g.deferredEarthPool = (g.deferredEarthPool || 0) + deferred;
        g.deferredEarthTurns = 3;
        if ((g.flags.earthStacks || 0) < 4) {
          g.flags.earthStacks += 1;
          addCombatantStatPct(actor, 'def', scale(0.12, 'selfStat'));
        }
        log(`Trì Hoãn Địa Mạch (${deferred.toLocaleString('vi-VN')} ST)`);
      }
    },
    onTurnStart(ctx) {
      const { actor, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      if ((g.deferredEarthPool || 0) > 0 && (g.deferredEarthTurns || 0) > 0) {
        const slice = Math.floor(g.deferredEarthPool / g.deferredEarthTurns);
        g.deferredEarthPool = Math.max(0, g.deferredEarthPool - slice);
        g.deferredEarthTurns -= 1;
        const mit = actor.def / (actor.def + (ctx.pairCtx.hasEnemyGenesis ? 2500 : 1000));
        const finalTick = Math.max(0, Math.floor(slice * (1 - mit)));
        if (finalTick > 0) {
          guardGenesisIncomingHpChange(actor, finalTick, ctx.turnNumber, {
            attacker: ctx.target,
            minHp: 1,
            channel: 'earth_stagger',
            mode: ctx.mode,
            dungeonRules: ctx.dungeonRules,
          });
          log(`Tiêu Giải Địa Mạch (-${finalTick.toLocaleString('vi-VN')} HP)`);
        }
      }
    },
  },

  // -----------------------------------------------------------------------
  // #21 (V20 #10): cuu_sac_linh_duong_co — Elemental Disadvantage Flip + Radiant Reflect Healing
  // -----------------------------------------------------------------------
  {
    petType: 'cuu_sac_linh_duong_co',
    genesisId: 'gen_don_hoang_cuu_thai',
    name: 'Đôn Hoàng Cửu Thải — Nghịch Chuyển Ngũ Hành',
    mechanicTag: 'elemental_disadvantage_flip_and_radiant_reflect_heal',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.35,
    desc: 'Lật ngược bất lợi Ngũ Hành thành tối thiểu 1.35x Tương Khắc, +25% Né & chuyển hóa sát thương phản đòn thành Máu hồi phục.',
    onBattleStart(ctx) {
      const g = getOrCreateGenesisState(ctx.actor);
      g.flags.elementFlipActive = true;
      ctx.log('Đôn Hoàng Ngũ Hành Đảo Nghịch');
    },
    onPreAttack(ctx, hitCtx) {
      const { actor, scale } = ctx;
      const g = getOrCreateGenesisState(actor);
      if (g.flags.elementFlipActive) {
        hitCtx.minElemMultiplier = ctx.pairCtx.hasEnemyGenesis ? 1.0 + scale(0.35, 'selfStat') : 1.35;
        hitCtx.dmgMult = (hitCtx.dmgMult || 1) * (1 + scale(0.25, 'selfStat'));
      }
    },
    onReceiveDamage(ctx, dmgCtx) {
      const refOut = Number(dmgCtx.reflectDamage || 0);
      if (refOut > 0) {
        ctx.heal(ctx.actor, refOut * ctx.scale(0.35, 'selfHeal'), 'Hào Quang Chữa Lành');
      }
    },
  },

  // -----------------------------------------------------------------------
  // #22 (V20 #11): kinh_loi_tu_yen_co — Turn-Order Hijack & 120% SPD-Gap True Scaling
  // -----------------------------------------------------------------------
  {
    petType: 'kinh_loi_tu_yen_co',
    genesisId: 'gen_tat_loi_tu_yen',
    name: 'Tật Lôi Tử Yến — Đoạt Nhịp Tốc Kích',
    mechanicTag: 'turn_order_hijack_and_spd_gap_true_scaling',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.35,
    desc: 'Chiếm quyền Tiên Thủ tuyệt đối 2 hiệp đầu, +35% SPD & mỗi đòn cộng thêm ST Chuẩn bằng 120% chênh lệch SPD với mục tiêu.',
    firstStrikePriority: 1,
    onBattleStart(ctx) {
      const { actor, scale, log } = ctx;
      addCombatantStatPct(actor, 'spd', scale(0.35, 'selfStat'));
      actor.state.guaranteedDodgeHits = Math.max(actor.state.guaranteedDodgeHits || 0, ctx.pairCtx.hasEnemyGenesis ? 0 : 1);
      log('Tử Yến Đoạt Nhịp Tiên Thủ');
    },
    onPreAttack(ctx, hitCtx) {
      const { actor, target, scale } = ctx;
      if (!target) return;
      const gap = Math.max(0, Number(actor.spd || 0) - Number(target.spd || 0));
      const bonus = Math.max(actor.atk * scale(0.35, 'enemyDmg'), gap * scale(1.20, 'enemyDmg'));
      hitCtx.bonusTrueDmg = (hitCtx.bonusTrueDmg || 0) + Math.floor(bonus);
    },
  },

  // -----------------------------------------------------------------------
  // #23 (V20 #12): thien_am_loi_thien_co — Mid-Battle Passive HAX Silence + Enemy Ult Cooldown Delay
  // -----------------------------------------------------------------------
  {
    petType: 'thien_am_loi_thien_co',
    genesisId: 'gen_loi_thien_chan_hon',
    name: 'Lôi Thiền Chấn Hồn Khúc — Cộng Hưởng Phá HAX',
    mechanicTag: 'mid_battle_passive_hax_silence_and_ult_delay',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.35,
    desc: 'Câm lặng nội tại HAX cấp thấp của địch 2 hiệp giữa trận, kéo dài +1 hiệp hồi chiêu Ultimate địch & giáng Lôi Âm Chấn Phạt.',
    onBattleStart(ctx) {
      const g = getOrCreateGenesisState(ctx.actor);
      g.flags.sonicHits = 0;
      addCombatantStatPct(ctx.actor, 'atk', ctx.scale(0.35, 'selfStat'));
    },
    onPostDamage(ctx, postCtx) {
      const { actor, target, scale, log } = ctx;
      if (!target || target.currentHp <= 0 || postCtx.isExtraStrike) return;
      const g = getOrCreateGenesisState(actor);
      g.flags.sonicHits = (g.flags.sonicHits || 0) + 1;
      if (g.flags.sonicHits >= 2 || ctx.turnNumber === 2) {
        g.flags.sonicHits = 0;
        if (!ctx.pairCtx.isMirrorEnemy && getTierRank(target) < 6 && target.state) {
          target.state.haxLockedTurns = Math.max(target.state.haxLockedTurns || 0, 2);
          if (target.state.ultimate?.active) {
            target.state.ultimate.cooldown = (target.state.ultimate.cooldown || 0) + 1;
          }
          log('Lôi Âm Câm Lặng HAX & Trì Hoãn Ult (+1h)');
        } else if (!isLaw2Superior(target, actor, ctx)) {
          const tg = getOrCreateGenesisState(target);
          tg.haxProcPenalty = Math.max(tg.haxProcPenalty || 0, scale(1.0, 'enemyLock'));
          log('Lôi Âm Nhiễu Tỷ Lệ HAX');
        }
        ctx.dealGenesisDmg(target, actor.atk * scale(1.85, 'enemyDmg'), 'true', 'Lôi Thiền Sóng Âm');
      }
    },
  },

  // -----------------------------------------------------------------------
  // #24 (V20 #13): dao_tri_bach_nga_co — Overheal-to-Temp-MaxHP Expansion + Cleanse Halo (R-H4 FIX!)
  // -----------------------------------------------------------------------
  {
    petType: 'dao_tri_bach_nga_co',
    genesisId: 'gen_thanh_vu_ngan_ha',
    name: 'Dao Trì Thánh Vũ — Tịnh Hóa Bành Trướng',
    mechanicTag: 'overheal_to_temp_maxhp_and_cleanse_ward_halo',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.35,
    desc: 'Chuyển 100% Hồi Máu dư thành MaxHP Tạm Thời (tối đa +35% MaxHP gốc); mỗi lần Thanh Tẩy nhận Hộ Mệnh Kháng CC 1 hiệp & Phản Quang 12% MaxHP.',
    onBattleStart(ctx) {
      const g = getOrCreateGenesisState(ctx.actor);
      g.flags.overhealToMaxHpRatio = ctx.scale(1.0, 'selfHeal');
      ctx.log('Dao Trì Thánh Vũ Khai Mở');
    },
    onPostDamage(ctx, postCtx) {
      if (!postCtx?.isDefenderCounterCheck) return;
      const { actor, target, scale } = ctx;
      if (!target || target.currentHp <= 0 || postCtx.isExtraStrike) return;
      const g = getOrCreateGenesisState(actor);
      if (g.flags.lightCounterArmed) {
        g.flags.lightCounterArmed = false;
        ctx.dealGenesisDmg(target, actor.maxHp * scale(0.12, 'enemyDmg'), 'true', 'Bạch Nga Tịnh Hóa Phản Quang');
      }
    },
  },

  // -----------------------------------------------------------------------
  // #25 (V20 #14): thien_quang_huyen_diep_tien — Battlefield Highest-Stat Sync + HAX Proc Amplifier
  // -----------------------------------------------------------------------
  {
    petType: 'thien_quang_huyen_diep_tien',
    genesisId: 'gen_that_thai_quang_duc',
    name: 'Thất Thải Quang Dực — Cộng Minh Chân Linh',
    mechanicTag: 'battlefield_highest_stat_sync_and_hax_proc_amp',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.35,
    desc: 'Đồng bộ +25% chỉ số ATK/DEF/SPD cao nhất toàn chiến trường trong 3 hiệp, tăng +25% tỷ lệ kích HAX bản thân & hồi 20% MaxHP.',
    onBattleStart(ctx) {
      const { actor, allies, enemies, scale, log } = ctx;
      const all = [...allies, ...enemies].filter((u) => u && u.currentHp > 0);
      let topAtk = actor.atk;
      let topDef = actor.def;
      let topSpd = actor.spd;
      for (const u of all) {
        if (u.atk > topAtk) topAtk = u.atk;
        if (u.def > topDef) topDef = u.def;
        if (u.spd > topSpd) topSpd = u.spd;
      }
      const ratio = scale(0.22, 'selfStat');
      actor.atk += Math.floor(topAtk * ratio);
      actor.def += Math.floor(topDef * ratio);
      actor.spd += Math.floor(topSpd * ratio);
      const g = getOrCreateGenesisState(actor);
      const synBonus = Number(actor?.synergyBonuses?.haxBonusPct || 0) / 100;
      g.haxProcBonus = Math.max(g.haxProcBonus || 0, scale(0.25, 'selfStat') + synBonus);
      log(`Quang Dực Cộng Minh (+${Math.round(ratio * 100)}% Đỉnh Chỉ Số)`);
    },
    onTurnStart(ctx) {
      if (ctx.turnNumber % 2 === 0) {
        ctx.heal(ctx.actor, ctx.actor.maxHp * ctx.scale(0.18, 'selfHeal'), 'Thất Thải Chúc Phúc');
        ctx.cleanse(ctx.actor, 1);
      }
    },
  },

  // -----------------------------------------------------------------------
  // #26 (V20 #15): tuyet_da_ngan_xa_co — Cleanse-Trap Anchor Venom + Permanent MaxHP Erosion
  // -----------------------------------------------------------------------
  {
    petType: 'tuyet_da_ngan_xa_co',
    genesisId: 'gen_ngan_xa_doan_mach',
    name: 'Ngân Xà Đoạn Mạch — Cổ Độc Phá Thuẫn Vĩnh Viễn',
    mechanicTag: 'cleanse_trap_anchor_venom_and_maxhp_erosion',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.35,
    desc: 'Gieo Bẫy Cổ Độc nuốt 1 lượt Thanh Tẩy của địch, đồng thời ăn mòn vĩnh viễn 14% MaxHP mục tiêu mỗi lần kích hoạt (tối đa 30%).',
    onBattleStart(ctx) {
      addCombatantStatPct(ctx.actor, 'atk', ctx.scale(0.25, 'selfStat'));
    },
    onPostDamage(ctx, postCtx) {
      const { actor, target, scale, log } = ctx;
      if (!target || target.currentHp <= 0 || postCtx.isExtraStrike) return;
      const g = getOrCreateGenesisState(actor);
      const tg = getOrCreateGenesisState(target);
      g.flags.venomHits = (g.flags.venomHits || 0) + 1;
      if (g.flags.venomHits >= 2 || ctx.turnNumber === 1) {
        g.flags.venomHits = 0;
        if (!isLaw2Superior(target, actor, ctx)) {
          if (!ctx.pairCtx.isMirrorEnemy) {
            tg.cleanseTrapCount = Math.min(2, (tg.cleanseTrapCount || 0) + 1);
          }
          const erodePct = scale(0.12, 'enemyDrain');
          const origMax = tg.baseMaxHp || target.maxHp;
          const maxErodeFloor = Math.max(200, Math.floor(origMax * (1 - scale(0.30, 'enemyDrain'))));
          const nextMax = Math.max(maxErodeFloor, Math.floor(target.maxHp * (1 - erodePct)));
          if (nextMax < target.maxHp) {
            target.maxHp = nextMax;
            if (target.currentHp > nextMax) {
              guardGenesisIncomingHpChange(target, target.currentHp - nextMax, ctx.turnNumber, {
                attacker: actor,
                minHp: 1,
                channel: 'genesis_maxhp_erode',
                mode: ctx.mode,
                dungeonRules: ctx.dungeonRules,
              });
            }
            log(`Ăn Mòn MaxHP (${nextMax.toLocaleString('vi-VN')})`);
          }
        }
        ctx.applyPoison(target, 'gen_anchor_venom', { pct: 0.08, turns: 3, ignoresShield: true, label: 'Cổ Độc Ngân Xà' });
        ctx.applyDebuff(target, 'healRed', 'gen_anchor_venom', 0.50, 2);
      }
    },
  },

  // -----------------------------------------------------------------------
  // #27 (V20 #16): da_uyen_huyen_nha_co — Missing-HP Scaling + Soul-Severing Anti-Revive Curse (R-H4 FIX!)
  // -----------------------------------------------------------------------
  {
    petType: 'da_uyen_huyen_nha_co',
    genesisId: 'gen_hac_vu_doat_menh',
    name: 'Huyền Nha Đoạt Mệnh — Tử Vong Ấn Ký',
    mechanicTag: 'missing_hp_scaling_and_soul_severing_anti_revive',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.35,
    desc: 'Tăng +12% Crit DMG & +8% Xuyên Giáp mỗi 10% HP địch đã mất; tích 3 Ấn Ám Nha kích Tuyệt Mệnh Hồn Ấn phong ấn Hồi Sinh & Bất Tử.',
    onBattleStart(ctx) {
      ctx.actor.critRate = Math.min(1.0, (ctx.actor.critRate || 0.05) + ctx.scale(0.30, 'selfStat'));
    },
    onPreAttack(ctx, hitCtx) {
      const { target, scale } = ctx;
      if (!target) return;
      const missingSteps = Math.floor(Math.max(0, 1 - target.currentHp / Math.max(1, target.maxHp)) * 10);
      if (missingSteps > 0) {
        hitCtx.critDmgBonusPct = (hitCtx.critDmgBonusPct || 0) + missingSteps * scale(0.12, 'enemyDmg');
        hitCtx.defPiercePct = (hitCtx.defPiercePct || 0) + missingSteps * scale(0.08, 'enemyDmg');
      }
    },
    onPostDamage(ctx, postCtx) {
      const { actor, target, log } = ctx;
      if (!target || target.currentHp <= 0 || postCtx.isExtraStrike) return;
      const g = getOrCreateGenesisState(actor);
      const tg = getOrCreateGenesisState(target);
      g.flags.ravenMarks = (g.flags.ravenMarks || 0) + 1;
      if (g.flags.ravenMarks >= 3) {
        g.flags.ravenMarks = 0;
        if (ctx.pairCtx.isMirrorEnemy) {
          tg.flags.soulSeveredMirrorReviveCut = 0.35;
          log('Tuyệt Mệnh Ấn (Giảm 35% Hồi Sinh)');
        } else {
          tg.soulSeveredTurns = Math.max(tg.soulSeveredTurns || 0, 3);
          log('Tuyệt Mệnh Hồn Ấn (Phong Ấn Hồi Sinh)');
        }
      }
    },
  },

  // -----------------------------------------------------------------------
  // #28 (V20 #17): ngan_ha_tinh_kinh_co — Anti-Pierce Barrier + Domain Linh Mạch Recovery
  // -----------------------------------------------------------------------
  {
    petType: 'ngan_ha_tinh_kinh_co',
    genesisId: 'gen_tinh_hai_kinh_ca',
    name: 'Tinh Hải Kình Ca — Bất Xuyên Hư Thuẫn',
    mechanicTag: 'anti_pierce_gravitational_barrier_and_linh_mach_recovery',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.35,
    desc: 'Giảm 70% Xuyên Khiên & Xuyên Giáp của địch trong 3 hiệp, hồi +1 Linh Mạch Linh Vực & phản 25% sát thương xuyên bị chặn.',
    onBattleStart(ctx) {
      const g = getOrCreateGenesisState(ctx.actor);
      g.flags.antiPierceTurns = 3;
      g.flags.antiPierceCutPct = ctx.scale(0.70, 'selfDr');
      ctx.shield(ctx.actor, ctx.actor.maxHp * ctx.scale(0.45, 'selfShield'), 'Tinh Hải Trọng Lực Thuẫn');
    },
    onReceiveDamage(ctx, dmgCtx) {
      const { actor, target, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      if ((g.flags.antiPierceTurns || 0) > 0) {
        const red = scale(0.32, 'selfDr');
        const reduced = Math.floor(dmgCtx.incomingDamage * red);
        dmgCtx.incomingDamage = Math.max(0, dmgCtx.incomingDamage - reduced);
        if (reduced > 0 && target && target.currentHp > 0) {
          dmgCtx.reflectDamage = (dmgCtx.reflectDamage || 0) + Math.floor(reduced * scale(0.25, 'enemyDmg'));
        }
      }
      if ((g.flags.antiPierceTriggered || 0) === 0 && ctx.turnNumber >= 2) {
        g.flags.antiPierceTriggered = 1;
        const lmRes = addDomainEnergy(actor, 1);
        if (lmRes.added > 0) {
          log(`Kình Ca Phục Hồi +${lmRes.added} Linh Mạch`);
        }
      }
    },
    onTurnStart(ctx) {
      const g = getOrCreateGenesisState(ctx.actor);
      if ((g.flags.antiPierceTurns || 0) > 0) g.flags.antiPierceTurns -= 1;
      if (ctx.turnNumber % 3 === 0) {
        g.flags.antiPierceTurns = 3;
        g.flags.antiPierceCutPct = ctx.scale(0.70, 'selfDr');
        ctx.shield(ctx.actor, ctx.actor.maxHp * ctx.scale(0.35, 'selfShield'), 'Tinh Hải Hộ Thuẫn');
      }
    },
  },

  // -----------------------------------------------------------------------
  // #29 (V20 #18): luu_ly_tinh_nga_co — Buff-Duration Shear + Debuff-Count Scaling + Crystal Mirage (R-H4 FIX!)
  // -----------------------------------------------------------------------
  {
    petType: 'luu_ly_tinh_nga_co',
    genesisId: 'gen_luu_ly_khuc_xa',
    name: 'Lưu Ly Tinh Trần — Khúc Xạ Nhật Thực',
    mechanicTag: 'buff_duration_shear_debuff_count_scaling_and_mirage',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.35,
    desc: 'Cắt -1 hiệp toàn bộ buff địch khi giao chiến, tăng +10% Né & +15% Crit DMG mỗi loại debuff/DoT đang có mặt & 1 lần Hóa Kính giảm 50% đòn nặng + Mù 2 hiệp.',
    onBattleStart(ctx) {
      const g = getOrCreateGenesisState(ctx.actor);
      g.mirageUsed = false;
      ctx.log('Lưu Ly Tinh Trần Khúc Xạ');
    },
    onPreAttack(ctx, hitCtx) {
      const { actor, target, scale } = ctx;
      let distinctDebuffs = 0;
      for (const u of [actor, target]) {
        if (!u?.state) continue;
        if (u.state.poisonActive) distinctDebuffs += 1;
        if ((u.state.burnTurns || 0) > 0) distinctDebuffs += 1;
        if ((u.state.atkDebuffTurns || 0) > 0) distinctDebuffs += 1;
        if ((u.state.defDebuffTurns || 0) > 0) distinctDebuffs += 1;
        if ((u.state.spdDebuffTurns || 0) > 0) distinctDebuffs += 1;
      }
      const stacks = Math.min(4, distinctDebuffs);
      if (stacks > 0) {
        hitCtx.critDmgBonusPct = (hitCtx.critDmgBonusPct || 0) + stacks * scale(0.15, 'selfStat');
      }
    },
    onReceiveDamage(ctx, dmgCtx) {
      const { actor, target, scale, rng, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      // Shear -1 turn off enemy buffs (properly clean up stat amounts if sheared down to 0)
      if (target?.state && (!ctx.pairCtx.isMirrorEnemy || rng() < 0.15)) {
        if ((target.state.damageReductionTurns || 0) > 0) {
          target.state.damageReductionTurns -= 1;
          if (target.state.damageReductionTurns <= 0) {
            target.state.damageReductionTurns = 0;
            target.state.damageReductionPct = 0;
          }
        }
        if ((target.state.earlySpdBonusTurns || 0) > 0) {
          target.state.earlySpdBonusTurns -= 1;
          if (target.state.earlySpdBonusTurns <= 0) {
            target.state.earlySpdBonusTurns = 0;
            target.state.earlySpdBonusPct = 0;
          }
        }
        if (target.state.ultAtkBuff?.turns > 0) {
          target.state.ultAtkBuff.turns -= 1;
          if (target.state.ultAtkBuff.turns <= 0) {
            target.atk = Math.max(50, Number(target.atk || 50) - Number(target.state.ultAtkBuff.amount || 0));
            target.state.ultAtkBuff = null;
          }
        }
        if (target.state.ultDefBuff?.turns > 0) {
          target.state.ultDefBuff.turns -= 1;
          if (target.state.ultDefBuff.turns <= 0) {
            target.def = Math.max(50, Number(target.def || 50) - Number(target.state.ultDefBuff.amount || 0));
            target.state.ultDefBuff = null;
          }
        }
      }
      // 1x Crystal Mirage halving heavy hit & inflicting Blind
      if (!g.mirageUsed && dmgCtx.incomingDamage > actor.maxHp * 0.10) {
        g.mirageUsed = true;
        const cutPct = ctx.pairCtx.hasEnemyGenesis ? scale(0.50, 'selfDr') : 0.50;
        dmgCtx.incomingDamage = Math.floor(dmgCtx.incomingDamage * (1 - cutPct));
        if (target && target.currentHp > 0 && (!ctx.pairCtx.isMirrorEnemy || rng() < 0.15)) {
          target.state.blindTurns = Math.max(target.state.blindTurns || 0, ctx.pairCtx.isMirrorEnemy ? 1 : 2);
        }
        log('Kính Ảo Lưu Ly (Giảm Nửa Đòn + Mù)');
      }
    },
  },

  // -----------------------------------------------------------------------
  // #30 (V20 #19): cuu_thien_long_phuong_co — Dual-Polar Dragon Burn + Phoenix Bleed Fusion
  // -----------------------------------------------------------------------
  {
    petType: 'cuu_thien_long_phuong_co',
    genesisId: 'gen_long_phuong_hon_nguyen',
    name: 'Long Phượng Hỗn Nguyên — Âm Dương Song Kiếp',
    mechanicTag: 'dual_polar_burn_bleed_ignition_and_atk_def_steal',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.35,
    desc: 'Gieo đồng thời Long Diệm (7% MaxHP) + Phượng Huyết (7% MaxHP) xuyên Khiên, cướp 15% ATK & DEF địch trong 2 hiệp & chém 180% ATK.',
    onBattleStart(ctx) {
      addCombatantStatPct(ctx.actor, 'atk', ctx.scale(0.28, 'selfStat'));
    },
    onPostDamage(ctx, postCtx) {
      const { actor, target, scale, log } = ctx;
      if (!target || target.currentHp <= 0 || postCtx.isExtraStrike) return;
      const g = getOrCreateGenesisState(actor);
      g.flags.dualTicks = (g.flags.dualTicks || 0) + 1;
      if (g.flags.dualTicks >= 2 || ctx.turnNumber === 1) {
        g.flags.dualTicks = 0;
        ctx.applyBurn(target, 'gen_dragon_burn', { pct: 0.07, turns: 3, ignoresShield: true, label: 'Long Diệm' });
        ctx.applyBurn(target, 'gen_phoenix_bleed', { pct: 0.07, turns: 3, ignoresShield: true, label: 'Phượng Huyết' });
        const stealA = Math.floor(target.atk * scale(0.15, 'enemyDrain'));
        const stealD = Math.floor(target.def * scale(0.15, 'enemyDrain'));
        if (stealA > 0) { target.atk = Math.max(50, target.atk - stealA); actor.atk += stealA; }
        if (stealD > 0) { target.def = Math.max(50, target.def - stealD); actor.def += stealD; }
        ctx.dealGenesisDmg(target, actor.atk * scale(1.75, 'enemyDmg'), 'normal', 'Song Diễm Long Phượng Kích');
        log('Âm Dương Song Kiếp');
      }
    },
  },

  // -----------------------------------------------------------------------
  // #31 (V20 #20): hong_mong_dao_lien_co — Threat-Scanning Adaptive Dual-Mode Shield
  // -----------------------------------------------------------------------
  {
    petType: 'hong_mong_dao_lien_co',
    genesisId: 'gen_thanh_lien_khai_dao',
    name: 'Thanh Liên Khai Đạo — Vạn Pháp Bất Xâm Thuẫn',
    mechanicTag: 'threat_scanning_adaptive_dual_mode_shield',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.35,
    desc: 'Tự quét hồ sơ sát thương của địch để khóa Khiên Chuyên Biệt Kháng DoT hoặc Kháng Xuyên/Bạo (50% MaxHP) + hồi 10% HP & 12% Khiên/hiệp.',
    onBattleStart(ctx) {
      const { actor, target, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      const isDotThreat = Boolean(
        target && (
          target.state?.poisonActive
          || (target.state?.burnTurns || 0) > 0
          || /độc|thiêu|đốt/i.test(String(target.hax?.petDesc || target.pet?.hax_description || ''))
        ),
      );
      g.flags.adaptiveMode = isDotThreat ? 'anti_dot' : 'anti_pierce';
      if (isDotThreat) {
        g.dotResistBonus = Math.max(g.dotResistBonus, scale(0.45, 'selfDr'));
      } else {
        g.trueDmgResistBonus = Math.max(g.trueDmgResistBonus, scale(0.35, 'selfDr'));
      }
      ctx.shield(actor, actor.maxHp * scale(0.50, 'selfShield'), `Đạo Liên Thuẫn (${isDotThreat ? 'Kháng DoT' : 'Kháng Xuyên'})`);
      log(`Quét Mối Đe Dọa: ${isDotThreat ? 'Kháng DoT' : 'Kháng Bạo/Xuyên'}`);
    },
    onReceiveDamage(ctx, dmgCtx) {
      const g = getOrCreateGenesisState(ctx.actor);
      if (g.flags.adaptiveMode === 'anti_pierce') {
        dmgCtx.incomingDamage = Math.floor(dmgCtx.incomingDamage * (1 - ctx.scale(0.30, 'selfDr')));
      }
    },
    onTurnStart(ctx) {
      const { actor, scale } = ctx;
      ctx.heal(actor, actor.maxHp * scale(0.10, 'selfHeal'), 'Thanh Liên Sinh Tức');
      ctx.shield(actor, actor.maxHp * scale(0.12, 'selfShield'), 'Đạo Liên Bổ Thuẫn');
    },
  },

  // =========================================================================
  // VER 2.6 — 5 NEW FEMALE KEMONOMIMI + 5 FEMALE ANTI-HERO ELF SOVEREIGNS (#32..#41)
  // =========================================================================

  // -----------------------------------------------------------------------
  // #32 (V26 Kemo #1): kim_si_dai_bang_co — Altitude Wing-Graze & Velocity Dive Slash
  // -----------------------------------------------------------------------
  {
    petType: 'kim_si_dai_bang_co',
    genesisId: 'gen_kim_si_cuu_van_dam_bang_duc',
    name: 'Cửu Vạn Dặm Bằng Dực — Liệt Không Phong Nhận',
    mechanicTag: 'altitude_wing_graze_and_velocity_dive_slash',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.35,
    desc: 'Tích 1-3 tầng Độ Cao Thượng Không biến đòn mặt đất thành Sượt Cánh (-32% ST) & lao xuống chém Thiên Dực Trảm xuyên Giảm ST cố định theo quãng tốc độ tích lũy.',
    onBattleStart(ctx) {
      const { actor, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.flags.rocAltitude = 2;
      g.flags.rocVelocityBank = Math.round(Number(actor.spd || 500) * 0.5);
      addCombatantStatPct(actor, 'spd', scale(0.24, 'selfStat'));
      log('Thượng Không Độ Cao Tầng 2');
    },
    onTurnStart(ctx) {
      const { actor, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      const curAlt = Math.min(3, (g.flags.rocAltitude || 0) + 1);
      g.flags.rocAltitude = curAlt;
      g.flags.rocVelocityBank = Math.min(
        Math.round(Number(actor.baseSpd || actor.spd || 500) * 4),
        (g.flags.rocVelocityBank || 0) + Math.round(Number(actor.spd || 500) * 0.65),
      );
      log(`Bằng Dực Độ Cao ${curAlt}/3`);
    },
    onReceiveDamage(ctx, dmgCtx) {
      const { actor, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      if ((g.flags.rocAltitude || 0) > 0 && dmgCtx.incomingDamage > 0) {
        const grazeCut = Math.min(0.45, scale(0.32, 'selfDr') * (0.7 + 0.15 * g.flags.rocAltitude));
        dmgCtx.incomingDamage = Math.max(1, Math.floor(dmgCtx.incomingDamage * (1 - grazeCut)));
        log(`Sượt Cánh (-${Math.round(grazeCut * 100)}% ST)`);
      }
    },
    onPreAttack(ctx, hitCtx) {
      const { actor, scale } = ctx;
      const g = getOrCreateGenesisState(actor);
      if ((g.flags.rocAltitude || 0) >= 3) {
        hitCtx.ignoreEnemyDmgRedPct = Math.max(hitCtx.ignoreEnemyDmgRedPct || 0, ctx.pairCtx.isMirrorEnemy ? 0.20 : 1.0);
        hitCtx.dodgeIgnorePct = Math.max(hitCtx.dodgeIgnorePct || 0, ctx.pairCtx.isMirrorEnemy ? 0.20 : 0.85);
        hitCtx.defPiercePct = Math.max(hitCtx.defPiercePct || 0, scale(0.45, 'enemyDebuff'));
      }
    },
    onPostDamage(ctx, postCtx) {
      const { actor, target, scale, log } = ctx;
      if (!target || target.currentHp <= 0 || postCtx.isExtraStrike) return;
      const g = getOrCreateGenesisState(actor);
      if ((g.flags.rocAltitude || 0) >= 3) {
        const velBonus = Math.min(actor.atk * 1.4, (g.flags.rocVelocityBank || 0) * 0.75);
        const diveDmg = (actor.atk * 1.15 + velBonus) * scale(1.0, 'enemyDmg');
        g.flags.rocAltitude = 1;
        g.flags.rocVelocityBank = Math.round((g.flags.rocVelocityBank || 0) * 0.35);
        ctx.dealGenesisDmg(target, diveDmg, 'true', 'Thiên Dực Trảm');
        log('Lao Xuống Liệt Không Phong Nhận');
      }
    },
  },

  // -----------------------------------------------------------------------
  // #33 (V26 Kemo #2): thai_at_bach_trach_co — Codex Damage-Channel Antibody & Herbal Team Amp
  // -----------------------------------------------------------------------
  {
    petType: 'thai_at_bach_trach_co',
    genesisId: 'gen_thai_at_bach_trach_do_giam',
    name: 'Bạch Trạch Đồ Giám — Thấu Thị Vạn Pháp',
    mechanicTag: 'codex_damage_channel_antibody_and_team_herbal_amp',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.38,
    desc: 'Đồ Giám ghi chép từng loại nguồn sát thương địch đã dùng (Đòn thường/HAX/Ult/DoT/Phản) dựng kháng thể giảm sâu hiệu lực nguồn đó & khuếch đại Thảo Dược Hồi Phục toàn đội.',
    onBattleStart(ctx) {
      const { actor, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.flags.codexChannels = {};
      g.dotResistBonus = Math.max(g.dotResistBonus, scale(0.35, 'selfDr'));
      ctx.shield(actor, actor.maxHp * scale(0.32, 'selfShield'), 'Bạch Trạch Bảo Giám');
      log('Khai Mở Bạch Trạch Đồ Giám');
    },
    onReceiveDamage(ctx, dmgCtx) {
      const { actor, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      if (!g.flags.codexChannels) g.flags.codexChannels = {};
      const ch = dmgCtx.isReflect
        ? 'reflect'
        : (dmgCtx.isDot ? 'dot' : (dmgCtx.isUltimate ? 'ult' : (dmgCtx.isHax || dmgCtx.isSkill ? 'hax' : 'normal')));
      const prevCount = Number(g.flags.codexChannels[ch] || 0);
      g.flags.codexChannels[ch] = prevCount + 1;
      if (prevCount >= 1 && dmgCtx.incomingDamage > 0) {
        const antibodyDr = Math.min(0.50, scale(0.36, 'selfDr') + Math.min(3, prevCount - 1) * scale(0.04, 'selfDr'));
        dmgCtx.incomingDamage = Math.max(1, Math.floor(dmgCtx.incomingDamage * (1 - antibodyDr)));
        log(`Kháng Thể Đồ Giám [${ch}] (-${Math.round(antibodyDr * 100)}%)`);
      } else {
        log(`Ghi Chép Nguồn [${ch}]`);
      }
    },
    onTurnStart(ctx) {
      const { actor, allies, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      const recordedCount = Object.keys(g.flags.codexChannels || {}).length;
      const herbalPct = (0.07 + Math.min(5, recordedCount) * 0.018) * scale(1.0, 'selfHeal');
      const livingAllies = allies.filter((u) => u && u.currentHp > 0);
      let healedAny = false;
      for (const ally of livingAllies) {
        const gained = applyHeal(ally, ally.maxHp * herbalPct);
        if (gained > 0) healedAny = true;
      }
      if (healedAny) {
        log(`Thảo Dược Đồ Giám (${recordedCount} nguồn, +${Math.round(herbalPct * 100)}% HP đội)`);
      }
    },
  },

  // -----------------------------------------------------------------------
  // #34 (V26 Kemo #3): thuong_minh_giao_nhan_co — Pearl Tear Overflow Refraction & Harmonic Cleanse
  // -----------------------------------------------------------------------
  {
    petType: 'thuong_minh_giao_nhan_co',
    genesisId: 'gen_thuong_minh_chau_le_am_ba',
    name: 'Thương Minh Châu Lệ — Huyễn Hải Âm Ba',
    mechanicTag: 'pearl_tear_overflow_refraction_and_harmonic_cleanse',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.36,
    desc: 'Kết tinh 1-5 viên Giao Châu Ngọc Lệ khúc xạ phần sát thương vượt ngưỡng thành Bọt Biển Hồi Phục cho đồng minh thấp máu nhất & dệt Khúc Ca Hòa Âm rửa debuff.',
    onBattleStart(ctx) {
      const { actor, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.flags.pearlTears = 2;
      ctx.shield(actor, actor.maxHp * scale(0.36, 'selfShield'), 'Giao Châu Thủy Mạc');
      log('Kết Tinh 2 Giao Châu Ngọc Lệ');
    },
    onReceiveDamage(ctx, dmgCtx) {
      const { actor, allies, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      const threshold = Math.floor(actor.maxHp * 0.12);
      if ((g.flags.pearlTears || 0) > 0 && dmgCtx.incomingDamage > threshold) {
        g.flags.pearlTears -= 1;
        const overflow = dmgCtx.incomingDamage - threshold;
        const refracted = Math.floor(overflow * scale(0.45, 'selfDr'));
        dmgCtx.incomingDamage = Math.max(1, dmgCtx.incomingDamage - refracted);
        const living = allies.filter((u) => u && u.currentHp > 0);
        const lowest = living.reduce(
          (best, cur) => ((cur.currentHp / Math.max(1, cur.maxHp)) < (best.currentHp / Math.max(1, best.maxHp)) ? cur : best),
          living[0] || actor,
        );
        const foamHeal = applyHeal(lowest, refracted * scale(0.90, 'selfHeal'));
        log(`Khúc Xạ Giao Châu (-${refracted.toLocaleString('vi-VN')} ST → Bọt Biển +${foamHeal.toLocaleString('vi-VN')} HP cho ${lowest.name})`);
      }
    },
    onTurnStart(ctx) {
      const { actor, allies, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.flags.pearlTears = Math.min(5, (g.flags.pearlTears || 0) + 1);
      const living = allies.filter((u) => u && u.currentHp > 0);
      for (const ally of living) {
        const cleared = cleanseCombatantDebuffs(ally, 1, ctx.turnNumber);
        if (cleared.length > 0) {
          log(`Khúc Ca Hòa Âm rửa ${ally.name} (${cleared.join(' + ')})`);
        }
      }
      ctx.shield(actor, actor.maxHp * scale(0.09, 'selfShield'), `Giao Châu (${g.flags.pearlTears}/5)`);
    },
  },

  // -----------------------------------------------------------------------
  // #35 (V26 Kemo #4): xich_viem_thien_su_nu — Sovereign Will Comparison Crit-Lock & War Flame
  // -----------------------------------------------------------------------
  {
    petType: 'xich_viem_thien_su_nu',
    genesisId: 'gen_xich_viem_ba_vuong_su_hong',
    name: 'Bá Vương Sư Hống — Vạn Thú Khuất Phục',
    mechanicTag: 'sovereign_will_comparison_crit_lock_and_war_flame',
    mirrorEnemyFactor: 0.16,
    mirrorSelfFactor: 0.36,
    desc: 'So sánh trực diện Chiến Ý công-thủ đóng dấu Khuất Phục khóa bạo kích cực đại của kẻ yếu thế hơn & tích Chiến Diễm Bá Vương tăng uy lực cận chiến qua từng hiệp.',
    onBattleStart(ctx) {
      const { actor, enemies, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.flags.warFlameStacks = 1;
      const myWill = Number(actor.atk || 0) + Number(actor.def || 0);
      let subdued = 0;
      for (const foe of enemies) {
        if (!foe || foe.currentHp <= 0) continue;
        const foeWill = Number(foe.atk || 0) + Number(foe.def || 0);
        const fg = getOrCreateGenesisState(foe);
        if (myWill >= foeWill * 0.90) {
          fg.flags.subduedByLion = true;
          foe.critRate = Math.max(0.05, Number(foe.critRate || 0.05) - scale(0.35, 'enemyDebuff'));
          ctx.applyDebuff(foe, 'atk', 'gen_lion_subdue', 0.22, 3);
          subdued += 1;
        }
      }
      g.critResistBonus = Math.max(g.critResistBonus, scale(0.45, 'selfDr'));
      log(`Sư Hống Chiến Ý (Khuất Phục ${subdued} mục tiêu)`);
    },
    onTurnStart(ctx) {
      const { actor, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.flags.warFlameStacks = Math.min(5, (g.flags.warFlameStacks || 0) + 1);
      addCombatantStatPct(actor, 'atk', scale(0.08, 'selfStat'));
      log(`Chiến Diễm Bá Vương (${g.flags.warFlameStacks}/5)`);
    },
    onPreAttack(ctx, hitCtx) {
      const { actor, target, scale } = ctx;
      const g = getOrCreateGenesisState(actor);
      const stacks = Number(g.flags.warFlameStacks || 1);
      hitCtx.critDmgBonusPct = (hitCtx.critDmgBonusPct || 0) + stacks * scale(0.10, 'selfStat');
      hitCtx.shieldPiercePct = Math.max(hitCtx.shieldPiercePct || 0, Math.min(0.52, stacks * scale(0.09, 'enemyDebuff')));
      if (target?.state?.genesis?.flags?.subduedByLion) {
        hitCtx.defPiercePct = Math.max(hitCtx.defPiercePct || 0, scale(0.40, 'enemyDebuff'));
      }
    },
    onPostDamage(ctx, postCtx) {
      const { actor, target, scale, log } = ctx;
      if (!target || target.currentHp <= 0 || postCtx.isExtraStrike) return;
      const g = getOrCreateGenesisState(actor);
      if (target.state?.genesis?.flags?.subduedByLion) {
        const pressDmg = actor.atk * (0.28 + 0.08 * Number(g.flags.warFlameStacks || 1)) * scale(1.0, 'enemyDmg');
        ctx.dealGenesisDmg(target, pressDmg, 'normal', 'Bá Vương Áp Chế');
        log('Chiến Diễm Cận Chiến');
      }
    },
  },

  // -----------------------------------------------------------------------
  // #36 (V26 Kemo #5): hoang_sa_linh_mieu_co — Quicksand Gravity Sinking, Sand Armor & Haste Lock
  // -----------------------------------------------------------------------
  {
    petType: 'hoang_sa_linh_mieu_co',
    genesisId: 'gen_hoang_sa_luu_sa_thon_phe',
    name: 'Hoàng Sa Huyễn Vực — Lưu Sa Thôn Phệ',
    mechanicTag: 'quicksand_gravity_sinking_sand_armor_and_haste_lock',
    mirrorEnemyFactor: 0.16,
    mirrorSelfFactor: 0.36,
    desc: 'Tích 1-4 nấc Trọng Lực Cát Lún dưới chân địch mỗi khi địch hành động, rớt Giáp Cát về cho Linh Miêu Cơ & ở nấc sâu nhất cuốn chìm khóa cứng tăng tốc/nhảy lượt.',
    onBattleStart(ctx) {
      const { actor, scale, log } = ctx;
      ctx.shield(actor, actor.maxHp * scale(0.30, 'selfShield'), 'Giáp Cát Khởi Trận');
      log('Triển Khai Hoàng Sa Huyễn Vực');
    },
    onReceiveDamage(ctx) {
      const { actor, target, scale, log } = ctx;
      if (!target || target.currentHp <= 0) return;
      const fg = getOrCreateGenesisState(target);
      const nextDepth = Math.min(4, Number(fg.flags.quicksandDepth || 0) + 1);
      fg.flags.quicksandDepth = nextDepth;
      ctx.applyDebuff(target, 'spd', 'gen_quicksand_gravity', 0.09 * nextDepth, 2);
      ctx.shield(actor, actor.maxHp * scale(0.08, 'selfShield'), `Rớt Giáp Cát (Nấc ${nextDepth}/4)`);
      if (nextDepth >= 4) {
        if (target.state) {
          target.state.earlySpdBonusTurns = 0;
          target.state.earlySpdBonusPct = 0;
          target.state.doubleTurnUsed = true;
          if (target.state.ultSpdBuff?.turns > 0) {
            target.spd = Math.max(50, Number(target.spd || 50) - Number(target.state.ultSpdBuff.amount || 0));
            target.state.ultSpdBuff = null;
          }
        }
        if (Array.isArray(fg.extraHitsQueue)) fg.extraHitsQueue.length = 0;
        fg.flags.quicksandDepth = 2;
        ctx.dealGenesisDmg(target, target.maxHp * scale(0.14, 'enemyDmg'), 'true', 'Lưu Sa Cuốn Chìm');
        log('Lưu Sa Nấc 4: Khóa Cứng Tăng Tốc & Nhảy Lượt');
      }
    },
    onTurnEnd(ctx) {
      const { enemies, scale } = ctx;
      for (const foe of enemies) {
        if (!foe || foe.currentHp <= 0) continue;
        const depth = Number(foe.state?.genesis?.flags?.quicksandDepth || 0);
        if (depth > 0) {
          ctx.dealGenesisDmg(foe, foe.maxHp * (0.025 * depth) * scale(1.0, 'enemyDmg'), 'true', `Cát Lún Nấc ${depth}`);
        }
      }
    },
  },

  // -----------------------------------------------------------------------
  // #37 (V26 Elf #1): vinh_da_huyet_tinh_elf — 100% Pure Sustained Vein Blood-Tax Contract
  // -----------------------------------------------------------------------
  {
    petType: 'vinh_da_huyet_tinh_elf',
    genesisId: 'gen_vinh_da_huyet_khe_cong_sinh',
    name: 'Huyết Khế Cộng Sinh — Tĩnh Mạch Thuế',
    mechanicTag: 'vein_blood_tax_sustained_debt_and_siphon',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.35,
    desc: 'Khắc Khế Ước Tĩnh Mạch suốt trận: mỗi khi địch ra đòn phải nộp Thuế Huyết Khế chuyển 16% ATK hiện tại thành 1-4 tầng Huyết Nợ rỉ máu duy trì 3 hiệp (0 nổ shock) truyền ngược nuôi Máu & Huyết Giáp.',
    onBattleStart(ctx) {
      const { actor, enemies, scale, log } = ctx;
      for (const foe of enemies) {
        if (!foe || foe.currentHp <= 0) continue;
        const fg = getOrCreateGenesisState(foe);
        fg.flags.veinContractActive = true;
        fg.flags.bloodDebtStacks = 1;
        fg.flags.bloodDebtTurns = 3;
        fg.flags.bloodDebtTaxUnit = Math.max(120, Math.floor(Number(foe.atk || 500) * 0.16));
      }
      ctx.shield(actor, actor.maxHp * scale(0.24, 'selfShield'), 'Huyết Giáp Khế Ước');
      log('Khắc Khế Ước Tĩnh Mạch');
    },
    onReceiveDamage(ctx) {
      const { target, log } = ctx;
      if (!target || target.currentHp <= 0) return;
      const fg = getOrCreateGenesisState(target);
      fg.flags.veinContractActive = true;
      fg.flags.bloodDebtStacks = Math.min(4, Number(fg.flags.bloodDebtStacks || 0) + 1);
      fg.flags.bloodDebtTurns = 3;
      fg.flags.bloodDebtTaxUnit = Math.max(120, Math.floor(Number(target.atk || 500) * 0.16));
      log(`Thuế Huyết Khế (${fg.flags.bloodDebtStacks}/4 tầng Huyết Nợ)`);
    },
    onTurnEnd(ctx) {
      const { actor, enemies, scale, log } = ctx;
      let totalSiphoned = 0;
      for (const foe of enemies) {
        if (!foe || foe.currentHp <= 0) continue;
        const fg = foe.state?.genesis;
        if (!fg || (fg.flags?.bloodDebtTurns || 0) <= 0 || (fg.flags?.bloodDebtStacks || 0) <= 0) continue;
        const stacks = Number(fg.flags.bloodDebtStacks);
        const taxUnit = Number(fg.flags.bloodDebtTaxUnit || Math.floor(Number(foe.atk || 500) * 0.16));
        const sustainedBleed = Math.max(100, Math.floor(taxUnit * stacks * scale(1.0, 'enemyDot')));
        const res = ctx.dealGenesisDmg(foe, sustainedBleed, 'true', `Huyết Nợ ${stacks} tầng`);
        totalSiphoned += res.hpLoss + res.absorbed;
        fg.flags.bloodDebtTurns -= 1;
        if (fg.flags.bloodDebtTurns <= 0) fg.flags.bloodDebtStacks = 0;
      }
      if (totalSiphoned > 0 && actor.currentHp > 0) {
        const healCap = Math.max(100, Math.floor(actor.maxHp * scale(0.18, 'selfHeal')));
        const shCap = Math.max(100, Math.floor(actor.maxHp * scale(0.15, 'selfShield')));
        const healAmt = applyHeal(actor, Math.min(healCap, Math.floor(totalSiphoned * 0.55)));
        const shAmt = addShield(actor, Math.min(shCap, Math.floor(totalSiphoned * 0.45)));
        log(`Tĩnh Mạch Truyền Ngược (+${healAmt.toLocaleString('vi-VN')} HP / +${shAmt.toLocaleString('vi-VN')} Huyết Giáp)`);
      }
    },
  },

  // -----------------------------------------------------------------------
  // #38 (V26 Elf #2): hu_vo_doan_tuyet_elf — 100% Pure Sustained Thermodynamic Half-Life Decay
  // -----------------------------------------------------------------------
  {
    petType: 'hu_vo_doan_tuyet_elf',
    genesisId: 'gen_hu_vo_ban_ra_hao_quang',
    name: 'Định Luật Nhiệt Động Hư Vô — Bán Rã Hào Quang',
    mechanicTag: 'thermodynamic_buff_domain_half_life_decay',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.35,
    desc: 'Chu kỳ Bán Rã Trạng Thái mỗi hiệp làm suy giảm hiệu lực Buff chỉ số & Lãnh Địa địch (-18%/hiệp, tối đa -54%), hóa phần phân rã thành Bụi Phân Rã 2 hiệp, ăn mòn Lệch Pha theo SPD khi nhanh hơn địch, hồi phục Màn Chắn Pha & nhịp hút máu/xuyên giáp duy trì.',
    onBattleStart(ctx) {
      const { actor, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.flags.halfLifeStage = 0;
      addCombatantStatPct(actor, 'spd', scale(0.22, 'selfStat'));
      ctx.shield(actor, actor.maxHp * scale(0.24, 'selfShield'), 'Màn Chắn Pha Khai Trận');
      log('Khởi Động Chu Kỳ Bán Rã Hư Vô');
    },
    onTurnStart(ctx) {
      const { actor, enemies, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      const nextStage = Math.min(3, Number(g.flags.halfLifeStage || 0) + 1);
      g.flags.halfLifeStage = nextStage;
      const decayPct = Math.min(0.54, 0.18 * nextStage);
      let decayedEvents = 0;
      const actorSpd = getEffectiveCombatSpd(actor);

      for (const foe of enemies) {
        if (!foe || foe.currentHp <= 0) continue;
        const scaledDecay = decayPct * scale(1.0, 'enemyDebuff');
        if (foe.state) {
          if ((foe.state.damageReductionPct || 0) > 0) {
            foe.state.damageReductionPct = Math.max(0, Number(foe.state.damageReductionPct) * (1 - scaledDecay));
            decayedEvents += 1;
          }
          if ((foe.state.earlySpdBonusPct || 0) > 0) {
            foe.state.earlySpdBonusPct = Math.max(0, Number(foe.state.earlySpdBonusPct) * (1 - scaledDecay));
            decayedEvents += 1;
          }
        }
        if (foe.domainRuntime?.own?.buffs) {
          for (const [bk, bv] of Object.entries(foe.domainRuntime.own.buffs)) {
            if (typeof bv === 'number' && bv > 0) {
              foe.domainRuntime.own.buffs[bk] = Number((bv * (1 - scaledDecay)).toFixed(4));
              decayedEvents += 1;
            }
          }
        }
        ctx.applyDebuff(foe, 'atk', 'gen_void_halflife', decayPct * 0.45, 2);
        ctx.applyPoison(foe, 'gen_void_decay_dust', {
          pct: 0.045 + 0.015 * nextStage,
          turns: 2,
          ignoresShield: true,
          label: 'Bụi Phân Rã Hư Không',
        });
        if (actorSpd > getEffectiveCombatSpd(foe)) {
          const phaseErosion = Math.max(
            100,
            Math.floor((actorSpd * 0.36 + foe.maxHp * (0.025 + 0.01 * nextStage)) * scale(1.0, 'enemyDot')),
          );
          ctx.dealGenesisDmg(foe, phaseErosion, 'true', 'Lệch Pha Thời Không');
        }
      }

      const phaseShield = actor.maxHp * (0.07 + Math.min(4, decayedEvents) * 0.015) * scale(1.0, 'selfShield');
      ctx.shield(actor, phaseShield, 'Màn Chắn Pha');
      ctx.heal(actor, actor.maxHp * 0.075 * scale(1.0, 'selfHeal'), 'Hồi Pha Hư Không');
      addCombatantStatPct(actor, 'spd', scale(0.05, 'selfStat'));
      log(`Bán Rã Hào Quang -${Math.round(decayPct * 100)}% (${decayedEvents} nguồn suy rã)`);
    },
    onPreAttack(ctx, hitCtx) {
      const { actor, target, scale, pairCtx } = ctx;
      hitCtx.lifestealPct = Math.max(hitCtx.lifestealPct || 0, scale(0.26, 'selfHeal'));
      if (target && getEffectiveCombatSpd(actor) > getEffectiveCombatSpd(target)) {
        hitCtx.defPiercePct = Math.max(hitCtx.defPiercePct || 0, pairCtx.isMirrorEnemy ? 0.16 : 0.42);
      }
    },
  },

  // -----------------------------------------------------------------------
  // #39 (V26 Elf #3): tu_nguc_phan_quyet_elf — 100% Pure Sustained Inductive Voltage Grid & 3v3 Arc
  // -----------------------------------------------------------------------
  {
    petType: 'tu_nguc_phan_quyet_elf',
    genesisId: 'gen_tu_nguc_tu_truong_cong_nghiep',
    name: 'Pháp Trường Cấm Hành — Từ Trường Cộng Nghiệp',
    mechanicTag: 'inductive_voltage_grid_and_chain_arc_sustained',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.35,
    desc: 'Lưới Cảm Ứng Điện Áp suốt trận: mục tiêu hành động liên tiếp hoặc tung chiêu khi mang Ấn Lôi Hình tự tích 1-6 tầng Điện Áp Cấm Chế giảm 7%/tầng ST đầu ra & phóng dòng điện rỉa máu duy trì cuối hiệp (3v3 tự truyền sang kẻ đứng cạnh, 0 nổ shock).',
    onBattleStart(ctx) {
      const { enemies, log } = ctx;
      for (const foe of enemies) {
        if (!foe || foe.currentHp <= 0) continue;
        const fg = getOrCreateGenesisState(foe);
        fg.flags.voltageStacks = 1;
      }
      log('Triển Khai Lưới Cảm Ứng Điện Áp');
    },
    onReceiveDamage(ctx) {
      const { target, log } = ctx;
      if (!target || target.currentHp <= 0) return;
      const fg = getOrCreateGenesisState(target);
      const hasBrand = Boolean((target.state?.burnTurns || 0) > 0 || (target.state?.defDebuffPct || 0) > 0);
      const gain = hasBrand ? 2 : 1;
      const nextStacks = Math.min(6, Number(fg.flags.voltageStacks || 0) + gain);
      fg.flags.voltageStacks = nextStacks;
      ctx.applyDebuff(target, 'enemyDmg', 'gen_voltage_grid', 0.07 * nextStacks, 2);
      log(`Điện Áp Cấm Chế ${nextStacks}/6 (-${nextStacks * 7}% ST)`);
    },
    onTurnEnd(ctx) {
      const { enemies, scale, log } = ctx;
      const livingEnemies = enemies.filter((e) => e && e.currentHp > 0);
      for (let i = 0; i < livingEnemies.length; i += 1) {
        const foe = livingEnemies[i];
        const stacks = Number(foe.state?.genesis?.flags?.voltageStacks || 0);
        if (stacks <= 0) continue;
        const steadyCurrent = Math.max(100, Math.floor(foe.maxHp * (0.022 * stacks) * scale(1.0, 'enemyDot')));
        ctx.dealGenesisDmg(foe, steadyCurrent, 'true', `Dòng Điện Cấm Chế (${stacks} tầng)`);
        // 3v3 sustained chain arc to adjacent living enemy (0 shock burst)
        const adjacent = livingEnemies[i + 1] || (i > 0 ? livingEnemies[i - 1] : null);
        if (adjacent && adjacent.id !== foe.id && adjacent.currentHp > 0) {
          const arcCurrent = Math.max(60, Math.floor(steadyCurrent * 0.50));
          ctx.dealGenesisDmg(adjacent, arcCurrent, 'true', `Truyền Điện → ${adjacent.name}`);
          const ag = getOrCreateGenesisState(adjacent);
          ag.flags.voltageStacks = Math.min(6, Number(ag.flags.voltageStacks || 0) + 1);
        }
      }
      if (livingEnemies.length > 0) log('Từ Trường Cộng Nghiệp Duy Trì');
    },
  },

  // -----------------------------------------------------------------------
  // #40 (V26 Elf #4): thai_thuc_doa_quang_elf — 100% Pure Sustained Eclipse Scale Indictment
  // -----------------------------------------------------------------------
  {
    petType: 'thai_thuc_doa_quang_elf',
    genesisId: 'gen_thai_thuc_thien_binh_cao_toi',
    name: 'Thánh Luật Đọa Quang — Thiên Bình Cáo Tội',
    mechanicTag: 'eclipse_scale_indictment_def_burn_and_regen_shield',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.36,
    desc: 'Thiên Bình Nhật Thực suốt trận: trích 28% sát thương trực diện địch đánh vào thành 1-5 tầng Ấn Cáo Tội khắc ngược lên kẻ ra đòn; cuối mỗi hiệp thiêu đốt đều đặn theo DEF Nữ Hoàng & tái tạo Vầng Khiên Nhật Thực.',
    onBattleStart(ctx) {
      const { actor, scale, log } = ctx;
      ctx.shield(actor, Math.max(actor.maxHp * 0.25, actor.def * 2.2) * scale(1.0, 'selfShield'), 'Vầng Khiên Nhật Thực');
      log('Cân Bằng Thiên Bình Nhật Thực');
    },
    onReceiveDamage(ctx, dmgCtx) {
      const { target, scale, log } = ctx;
      if (!target || target.currentHp <= 0 || !(dmgCtx.incomingDamage > 0)) return;
      const fg = getOrCreateGenesisState(target);
      const extractPct = scale(0.28, 'selfDr');
      const extracted = Math.floor(dmgCtx.incomingDamage * extractPct);
      if (extracted > 0) {
        dmgCtx.incomingDamage = Math.max(1, dmgCtx.incomingDamage - extracted);
      }
      fg.flags.indictmentPool = Math.min(target.maxHp * 0.35, Number(fg.flags.indictmentPool || 0) + extracted);
      fg.flags.indictmentStacks = Math.min(5, Number(fg.flags.indictmentStacks || 0) + 1);
      log(`Ấn Cáo Tội ${fg.flags.indictmentStacks}/5 (Trích ${extracted.toLocaleString('vi-VN')})`);
    },
    onTurnEnd(ctx) {
      const { actor, enemies, scale, log } = ctx;
      let totalStacks = 0;
      let totalAmortized = 0;
      for (const foe of enemies) {
        if (!foe || foe.currentHp <= 0) continue;
        const fg = foe.state?.genesis;
        const stacks = Number(fg?.flags?.indictmentStacks || 0);
        const poolAmt = Number(fg?.flags?.indictmentPool || 0);
        if (stacks <= 0 && poolAmt <= 0) continue;
        totalStacks += stacks;
        const amortized = poolAmt > 0 ? Math.max(1, Math.floor(poolAmt * 0.35)) : 0;
        if (fg?.flags && amortized > 0) {
          fg.flags.indictmentPool = Math.max(0, poolAmt - amortized);
          totalAmortized += amortized;
        }
        const defBaseBurn = stacks > 0 ? Math.floor((Number(actor.def || 500) * 0.42 * stacks) * scale(1.0, 'enemyDot')) : 0;
        const poolBurn = Math.floor(amortized * scale(1.0, 'enemyDot'));
        const totalBurn = Math.max(100, defBaseBurn + poolBurn);
        ctx.dealGenesisDmg(foe, totalBurn, 'true', `Thiêu Đốt Cáo Tội (${stacks} tầng)`);
      }
      if (actor.currentHp > 0) {
        const regenShield = Math.max(
          200,
          Math.floor((Number(actor.def || 500) * (1.2 + 0.25 * Math.min(5, totalStacks)) + totalAmortized * 0.45) * scale(1.0, 'selfShield')),
        );
        ctx.shield(actor, regenShield, 'Tái Tạo Vầng Khiên Nhật Thực');
      }
      if (totalStacks > 0 || totalAmortized > 0) log(`Thiên Bình Nhật Thực (${totalStacks} Ấn)`);
    },
  },

  // -----------------------------------------------------------------------
  // #41 (V26 Elf #5): hoang_tuyen_bi_ngan_elf — 100% Pure Sustained Parasitic Samsara Roots
  // -----------------------------------------------------------------------
  {
    petType: 'hoang_tuyen_bi_ngan_elf',
    genesisId: 'gen_hoang_tuyen_ky_sinh_luan_hoi_can',
    name: 'Vong Xuyên Bỉ Ngạn — Ký Sinh Luân Hồi Căn',
    mechanicTag: 'parasitic_samsara_roots_bloom_and_petal_persistence',
    mirrorEnemyFactor: 0.15,
    mirrorSelfFactor: 0.36,
    desc: 'Rễ Bỉ Ngạn Ký Sinh nở hoa 1->5 bậc (không thể thanh tẩy) thu dưỡng chất từ mọi DoT/Debuff trên sân thành HoT + Sương Hộ Thể & +1 Linh Mạch mỗi 2 hiệp; từ bậc 3+ chịu đòn chí tử tàn 1 bậc hoa giữ Hóa Thân Bỉ Ngạn bất diệt duy trì.',
    onBattleStart(ctx) {
      const { actor, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.flags.samsaraBloomTier = 1;
      g.flags.lastWiltTurn = -1;
      ctx.shield(actor, actor.maxHp * scale(0.24, 'selfShield'), 'Sương Hộ Thể Bỉ Ngạn');
      log('Gieo Rễ Bỉ Ngạn Ký Sinh (Bậc 1/5)');
    },
    onTurnStart(ctx) {
      const { actor, allies, enemies, turnNumber, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      const nextBloom = Math.min(5, Number(g.flags.samsaraBloomTier || 0) + 1);
      g.flags.samsaraBloomTier = nextBloom;

      // Harvest nutrients from ALL active DoT/Debuffs across field
      let activeFieldEffects = 0;
      for (const unit of [...allies, ...enemies]) {
        if (!unit || unit.currentHp <= 0 || !unit.state) continue;
        if (unit.state.poisonActive) activeFieldEffects += 1;
        if ((unit.state.burnTurns || 0) > 0) activeFieldEffects += 1;
        if ((unit.state.atkDebuffTurns || 0) > 0) activeFieldEffects += 1;
        if ((unit.state.defDebuffTurns || 0) > 0) activeFieldEffects += 1;
        if ((unit.state.spdDebuffTurns || 0) > 0) activeFieldEffects += 1;
        if ((unit.state.healReductionTurns || 0) > 0) activeFieldEffects += 1;
      }

      const hotPct = (0.05 + 0.014 * nextBloom + Math.min(5, activeFieldEffects) * 0.01) * scale(1.0, 'selfHeal');
      const mistShPct = (0.045 + 0.012 * nextBloom) * scale(1.0, 'selfShield');
      ctx.heal(actor, actor.maxHp * hotPct, `HoT Bỉ Ngạn Bậc ${nextBloom}/5`);
      ctx.shield(actor, actor.maxHp * mistShPct, 'Sương Hộ Thể');

      // Gentle sustained root drain on enemies (0 burst shock)
      for (const foe of enemies) {
        if (!foe || foe.currentHp <= 0) continue;
        ctx.applyPoison(foe, 'gen_samsara_root_blight', {
          pct: 0.035 + 0.01 * nextBloom,
          turns: 2,
          ignoresShield: true,
          label: 'Rễ Bỉ Ngạn Ký Sinh',
        });
      }

      if (turnNumber >= 2 && turnNumber % 2 === 0) {
        const lmRes = addDomainEnergy(actor, 1);
        if (lmRes.added > 0) {
          log(`+${lmRes.added} Linh Mạch Vong Xuyên`);
        }
      }
    },
    onFatalCheck(ctx) {
      const { actor, turnNumber, scale, log } = ctx;
      if ((actor.state?.antiImmortalityTurns || 0) > 0) return null;
      const g = getOrCreateGenesisState(actor);
      const tier = Number(g.flags.samsaraBloomTier || 0);
      if (tier < 3 || g.flags.lastWiltTurn === turnNumber) return null;
      g.flags.samsaraBloomTier = tier - 1;
      g.flags.lastWiltTurn = turnNumber;
      const sustainHp = Math.max(1, Math.floor(actor.maxHp * Math.min(0.24, 0.16 * scale(1.0, 'selfHeal') + 0.08)));
      actor.currentHp = sustainHp;
      log(`Tàn 1 Bậc Hoa (${g.flags.samsaraBloomTier}/5) — Giữ Hóa Thân Bỉ Ngạn`);
      return {
        survived: true,
        hp: sustainHp,
        label: 'Hóa Thân Bỉ Ngạn Bất Diệt Duy Trì',
      };
    },
  },

  // -----------------------------------------------------------------------
  // Ver 2.7 Batch 3: 13 Linh Thú Hồn Nguyên Mới (5 Kemo + 3 Elf + 5 Angel)
  // -----------------------------------------------------------------------

  // #42 (Kemo 1): ngoc_ho_tien_co
  {
    petType: 'ngoc_ho_tien_co',
    genesisId: 'gen_v27_ngoc_ho_tien_co',
    name: 'Băng Kính Ngọc Hồ Mị Hồn Giới',
    mechanicTag: 'glacier_fox_charm_mirror_halo',
    desc: 'Khai trận dựng Băng Kính Hộ Tâm (14% MaxHP) + 25% Kháng Phản; đánh mục tiêu bị Đóng Băng/Mị Hoặc +18% Xuyên DEF & gây 5% MaxHP hàn khí; khi trúng đòn phản hàn giảm 12% SPD địch & chuyển 14% ST nhận thành Khiên Băng.',
    onBattleStart(ctx) {
      const { actor, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.reflectResistBonus = Math.max(g.reflectResistBonus, scale(0.25, 'selfDr'));
      ctx.shield(actor, actor.maxHp * scale(0.14, 'selfShield'), 'Băng Kính Hộ Tâm');
      log('Ngọc Hồ Băng Kính Khai Giới');
    },
    onPreAttack(ctx, hitCtx) {
      const { actor, target, scale } = ctx;
      if (!target) return;
      const targetFrozenOrCharmed = Boolean(
        target.state?.isStunned || target.state?.isCharmed || (target.state?.spdDebuffPct || 0) > 0,
      );
      if (targetFrozenOrCharmed) {
        hitCtx.defPiercePct = Math.max(hitCtx.defPiercePct || 0, scale(0.18, 'selfStat'));
        hitCtx.bonusTrueDmg = (hitCtx.bonusTrueDmg || 0) + Math.floor(actor.maxHp * scale(0.05, 'enemyDmg'));
      }
    },
    onReceiveDamage(ctx, dmgCtx) {
      const { actor, target, scale, log } = ctx;
      if (target && target.currentHp > 0 && target.id !== actor.id) {
        ctx.applyDebuff(target, 'spd', 'gen_v27_fox_chill', 0.12, 2);
      }
      const inc = Number(dmgCtx?.incomingDamage || 0);
      if (inc > 0 && actor.currentHp > 0) {
        const gain = Math.min(Math.floor(actor.maxHp * 0.10), Math.floor(inc * scale(0.14, 'selfShield')));
        if (gain > 0) {
          addShield(actor, gain);
          log(`Hồ Kính Kết Băng (+${gain.toLocaleString('vi-VN')} Khiên)`);
        }
      }
    },
  },

  // #43 (Kemo 2): huyen_ung_nu_de
  {
    petType: 'huyen_ung_nu_de',
    genesisId: 'gen_v27_huyen_ung_nu_de',
    name: 'Cửu Tiêu Huyền Ưng Lôi Dực Trảm',
    mechanicTag: 'sky_falcon_altitude_feather_barrage',
    firstStrikePriority: 1,
    desc: 'Ưng Tốc tiên phong (First-Strike Bậc 1) & +16% SPD 2 hiệp đầu; tích tối đa 4 Lôi Vũ (+6% SPD/tầng & +18% ATK Lôi Kích mỗi đòn); cuối hiệp giáng Lôi Vũ gây 18% SPD ST lên địch thấp máu nhất.',
    onBattleStart(ctx) {
      const { actor, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.flags.falconFeathers = 1;
      actor.state.earlySpdBonusTurns = Math.max(actor.state.earlySpdBonusTurns || 0, 2);
      actor.state.earlySpdBonusPct = Math.max(actor.state.earlySpdBonusPct || 0, 0.16);
      log('Cửu Tiêu Lôi Dực Tiên Phong');
    },
    onPreAttack(ctx, hitCtx) {
      const { actor, scale } = ctx;
      const g = getOrCreateGenesisState(actor);
      const feathers = Math.min(4, Number(g.flags.falconFeathers || 1));
      hitCtx.bonusTrueDmg = (hitCtx.bonusTrueDmg || 0) + Math.floor(actor.atk * feathers * scale(0.14, 'enemyDmg'));
      hitCtx.dodgeIgnorePct = Math.max(hitCtx.dodgeIgnorePct || 0, scale(0.24, 'selfStat'));
    },
    onTurnEnd(ctx) {
      const { actor, enemies, scale } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.flags.falconFeathers = Math.min(4, Number(g.flags.falconFeathers || 0) + 1);
      const victim = enemies.filter((e) => e && e.currentHp > 0).sort((a, b) => a.currentHp - b.currentHp)[0];
      if (victim) {
        const effSpd = getEffectiveCombatSpd(actor);
        ctx.dealGenesisDmg(victim, Math.floor(effSpd * scale(0.22, 'enemyDmg')), 'true', 'Huyền Ưng Lôi Vũ');
      }
    },
  },

  // #44 (Kemo 3): bich_loc_thanh_nu
  {
    petType: 'bich_loc_thanh_nu',
    genesisId: 'gen_v27_bich_loc_thanh_nu',
    name: 'Thái Cổ Bích Lộc Vạn Sinh Mạch',
    mechanicTag: 'emerald_stag_vital_sanctuary_spring',
    desc: 'Tăng +25% Kháng DoT & +20% Kháng Phản; mỗi đầu hiệp thanh tẩy 1 debuff, hồi 7% MaxHP cho đồng minh thấp máu nhất & +4% Khiên Mộc; mỗi 2 hiệp hồi +1 Linh Mạch nếu Linh Vực đang mở.',
    onBattleStart(ctx) {
      const { actor, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.dotResistBonus = Math.max(g.dotResistBonus, scale(0.25, 'selfDr'));
      g.reflectResistBonus = Math.max(g.reflectResistBonus, scale(0.20, 'selfDr'));
      ctx.shield(actor, actor.maxHp * scale(0.10, 'selfShield'), 'Bích Lộc Thánh Mộc');
      log('Vạn Sinh Thánh Tuyền Khai Mạch');
    },
    onTurnStart(ctx) {
      const { allies, scale } = ctx;
      const livingAllies = allies.filter((a) => a && a.currentHp > 0).sort((a, b) => (a.currentHp / Math.max(1, a.maxHp)) - (b.currentHp / Math.max(1, b.maxHp)));
      const lowest = livingAllies[0];
      if (lowest) {
        ctx.cleanse(lowest, 1, 'Thanh Tẩy Bích Lộc');
        ctx.heal(lowest, lowest.maxHp * scale(0.07, 'selfHeal'), 'Cam Lộ Trường Sinh');
        ctx.shield(lowest, lowest.maxHp * scale(0.04, 'selfShield'));
      }
    },
    onTurnEnd(ctx) {
      const { actor, turnNumber, log } = ctx;
      if (turnNumber >= 2 && turnNumber % 2 === 0) {
        const lmRes = addDomainEnergy(actor, 1);
        if (lmRes.added > 0) {
          log(`+${lmRes.added} Linh Mạch Trường Sinh`);
        }
      }
    },
  },

  // #45 (Kemo 4): xich_long_nu_vuong
  {
    petType: 'xich_long_nu_vuong',
    genesisId: 'gen_v27_xich_long_nu_vuong',
    name: 'Phần Thế Xích Long Huyết Viêm Ấn',
    mechanicTag: 'crimson_dragon_scale_hellfire_detonation',
    desc: 'Mỗi đòn đánh khắc 1 tầng Xích Long Phần Ấn (tối đa 4 tầng) & thiêu 4% MaxHP xuyên khiên; mỗi tầng cộng +6% ST đòn kế; đủ 4 tầng kích nổ Long Viêm gây 10% MaxHP đích (giới hạn 1.8× ATK) ST Chuẩn.',
    onBattleStart(ctx) {
      const { actor, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.flags.dragonEmberMark = 0;
      log('Xích Long Viêm Uy Giáng Thế');
    },
    onPreAttack(ctx, hitCtx) {
      const { actor } = ctx;
      const g = getOrCreateGenesisState(actor);
      const marks = Math.min(4, Number(g.flags.dragonEmberMark || 0));
      if (marks > 0) {
        hitCtx.dmgMult = (hitCtx.dmgMult || 1) * (1 + marks * 0.06);
      }
    },
    onPostDamage(ctx) {
      const { actor, target, scale } = ctx;
      if (!target || target.currentHp <= 0) return;
      const g = getOrCreateGenesisState(actor);
      ctx.applyBurn(target, 'gen_v27_dragon_flame', { pct: 0.04, turns: 2, ignoresShield: true, label: 'Xích Long Hỏa Ấn' });
      const next = Number(g.flags.dragonEmberMark || 0) + 1;
      if (next >= 4) {
        g.flags.dragonEmberMark = 0;
        const burstRaw = Math.min(Math.floor(actor.atk * 1.80), Math.floor(target.maxHp * scale(0.10, 'enemyDmg')));
        ctx.dealGenesisDmg(target, burstRaw, 'true', 'Xích Long Phần Ấn Bạo Nổ');
      } else {
        g.flags.dragonEmberMark = next;
      }
    },
  },

  // #46 (Kemo 5): ngan_lang_vuong_co
  {
    petType: 'ngan_lang_vuong_co',
    genesisId: 'gen_v27_ngan_lang_vuong_co',
    name: 'Ngân Lang Sát Phạt Bạch Kim Trận',
    mechanicTag: 'silver_wolf_pack_armor_rend_fang',
    desc: 'Tăng +12% tỉ lệ Bạo & +20% ST Bạo; trước khi chém bào mòn 18% Khiên địch & +16% Xuyên Khiên; sau khi trúng đòn phá hủy 12% DEF mục tiêu trong 2 hiệp.',
    onBattleStart(ctx) {
      const { actor, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.critResistBonus = Math.max(g.critResistBonus, scale(0.15, 'selfDr'));
      log('Ngân Lang Vương Cơ Khai Trận');
    },
    onPreAttack(ctx, hitCtx) {
      const { target, scale } = ctx;
      hitCtx.critRateAdd = (hitCtx.critRateAdd || 0) + 0.12;
      hitCtx.critDmgBonusPct = (hitCtx.critDmgBonusPct || 0) + scale(0.20, 'selfStat');
      hitCtx.shieldPiercePct = Math.max(hitCtx.shieldPiercePct || 0, scale(0.16, 'selfStat'));
      if (target && Number(target.shield || 0) > 0) {
        const eroded = Math.floor(target.shield * scale(0.18, 'enemyDmg'));
        if (eroded > 0) target.shield = Math.max(0, target.shield - eroded);
      }
    },
    onPostDamage(ctx) {
      const { target } = ctx;
      if (!target || target.currentHp <= 0) return;
      ctx.applyDebuff(target, 'def', 'gen_v27_wolf_rend', 0.12, 2, 'Lang Trảo Phá Giáp');
    },
  },

  // #47 (Elf 1): han_suong_elf
  {
    petType: 'han_suong_elf',
    genesisId: 'gen_v27_han_suong_elf',
    name: 'Vĩnh Đông Tinh Linh Băng Phách Lĩnh',
    mechanicTag: 'permafrost_elf_crystalline_stasis_shatter',
    desc: 'Đầu trận tạo Băng Tinh Giáp (15% MaxHP) & áp Hàn Sương giảm 12% SPD toàn địch 2 hiệp; đầu hiệp tiếp tục giảm 8% SPD địch nhanh nhất & hồi 4% HP nếu còn khiên; đánh mục tiêu giảm tốc +16% Xuyên DEF & +12% ST.',
    onBattleStart(ctx) {
      const { actor, enemies, scale, log } = ctx;
      ctx.shield(actor, actor.maxHp * scale(0.15, 'selfShield'), 'Băng Phách Đế Giáp');
      for (const foe of enemies) {
        if (foe && foe.currentHp > 0) {
          ctx.applyDebuff(foe, 'spd', 'gen_v27_permafrost_start', 0.12, 2);
        }
      }
      log('Vĩnh Đông Băng Phách Giáng Lâm');
    },
    onTurnStart(ctx) {
      const { actor, enemies, scale } = ctx;
      const fastest = enemies.filter((e) => e && e.currentHp > 0).sort((a, b) => getEffectiveCombatSpd(b) - getEffectiveCombatSpd(a))[0];
      if (fastest) ctx.applyDebuff(fastest, 'spd', 'gen_v27_permafrost_pulse', 0.08, 2);
      if ((actor.shield || 0) > 0) {
        ctx.heal(actor, actor.maxHp * scale(0.04, 'selfHeal'), 'Băng Tâm Tự Dưỡng');
      }
    },
    onPreAttack(ctx, hitCtx) {
      const { target, scale } = ctx;
      if (target && ((target.state?.spdDebuffPct || 0) > 0 || target.state?.isStunned)) {
        hitCtx.defPiercePct = Math.max(hitCtx.defPiercePct || 0, scale(0.16, 'selfStat'));
        hitCtx.dmgMult = (hitCtx.dmgMult || 1) * 1.12;
      }
    },
  },

  // #48 (Elf 2): tram_nguyet_elf
  {
    petType: 'tram_nguyet_elf',
    genesisId: 'gen_v27_tram_nguyet_elf',
    name: 'Trầm Nguyệt Thực Ảnh Đoạt Huyết Chú',
    mechanicTag: 'shadow_eclipse_elf_blood_moon_siphon',
    desc: '+22% Kháng Phản Đòn & +16% Hút Máu; mỗi đòn trúng áp Nguyệt Thực giảm 24% Hồi Máu địch 2 hiệp & rút 4% MaxHP địch (tối đa 0.8× ATK); 1 lần/trận cuối hiệp dưới 45% HP tự hồi 24% HP & dựng 14% Khiên.',
    onBattleStart(ctx) {
      const { actor, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.reflectResistBonus = Math.max(g.reflectResistBonus, scale(0.22, 'selfDr'));
      g.flags.eclipseSustainUsed = false;
      log('Trầm Nguyệt Thực Ảnh Khai Ấn');
    },
    onPreAttack(ctx, hitCtx) {
      hitCtx.lifestealPct = Math.max(hitCtx.lifestealPct || 0, ctx.scale(0.16, 'selfHeal'));
    },
    onPostDamage(ctx) {
      const { actor, target, scale } = ctx;
      if (!target || target.currentHp <= 0) return;
      ctx.applyDebuff(target, 'healRed', 'gen_v27_eclipse_blight', 0.24, 2);
      const siphonAmt = Math.min(Math.floor(actor.atk * 0.80), Math.floor(target.maxHp * scale(0.04, 'enemyDmg')));
      if (siphonAmt > 0) {
        const res = ctx.dealGenesisDmg(target, siphonAmt, 'true', 'Nguyệt Thực Hấp Huyết');
        if (res.hpLoss > 0) ctx.heal(actor, Math.floor(res.hpLoss * 0.60));
      }
    },
    onTurnEnd(ctx) {
      const { actor, scale } = ctx;
      const g = getOrCreateGenesisState(actor);
      if (!g.flags.eclipseSustainUsed && actor.currentHp > 0 && actor.currentHp < actor.maxHp * 0.45) {
        g.flags.eclipseSustainUsed = true;
        ctx.heal(actor, actor.maxHp * scale(0.24, 'selfHeal'), 'Trầm Nguyệt Hoàn Sinh');
        ctx.shield(actor, actor.maxHp * scale(0.14, 'selfShield'));
      }
    },
  },

  // #49 (Elf 3): tinh_hai_elf
  {
    petType: 'tinh_hai_elf',
    genesisId: 'gen_v27_tinh_hai_elf',
    name: 'Tinh Hải Chức Nữ Thiên Võng Giới',
    mechanicTag: 'astral_weaver_void_thread_nullifier',
    desc: 'Khởi trận cắt 20% Khiên đầu trận của địch & dựng Tinh Võng; mỗi hiệp lẻ làm yếu 1 tầng Buff ATK/SPD địch & nhận 8% Khiên Hư Không; đòn đánh xuyên 18% DEF, bỏ qua 22% Né & giáng thêm 18% SPD thành ST Chuẩn.',
    onBattleStart(ctx) {
      const { enemies, scale, log } = ctx;
      for (const foe of enemies) {
        if (foe && foe.shield > 0) {
          foe.shield = Math.max(0, foe.shield - Math.floor(foe.shield * scale(0.20, 'enemyDmg')));
        }
      }
      log('Tinh Hải Thiên Võng Giăng Màn');
    },
    onTurnStart(ctx) {
      const { actor, enemies, turnNumber, scale } = ctx;
      if (turnNumber % 2 === 1) {
        ctx.shield(actor, actor.maxHp * scale(0.08, 'selfShield'), 'Tinh Ti Hộ Thuẫn');
        for (const foe of enemies) {
          if (foe && foe.currentHp > 0 && (foe.state?.earlySpdBonusTurns || 0) > 0) {
            foe.state.earlySpdBonusTurns = 0;
            foe.state.earlySpdBonusPct = 0;
          }
        }
      }
    },
    onPreAttack(ctx, hitCtx) {
      const { actor, scale } = ctx;
      hitCtx.defPiercePct = Math.max(hitCtx.defPiercePct || 0, scale(0.18, 'selfStat'));
      hitCtx.dodgeIgnorePct = Math.max(hitCtx.dodgeIgnorePct || 0, scale(0.22, 'selfStat'));
      hitCtx.bonusTrueDmg = (hitCtx.bonusTrueDmg || 0) + Math.floor(getEffectiveCombatSpd(actor) * scale(0.18, 'enemyDmg'));
    },
  },

  // #50 (Angel 1 — Quang Support): thanh_linh_angel
  {
    petType: 'thanh_linh_angel',
    genesisId: 'gen_v27_thanh_linh_angel',
    name: 'Thánh Linh Quang Dực Vạn Tượng Hộ Pháp',
    mechanicTag: 'seraph_lumina_speed_sanctuary_chorus',
    desc: 'Thiên Sứ Quang Minh: Khai trận thanh tẩy & dựng Thánh Dực Khiên (12% MaxHP); đầu mỗi hiệp chuyển hóa SPD thành Hồi Phục (35% SPD, trần 10% MaxHP) + Khiên Quang (45% SPD) cho đồng minh; 1 lần/trận chặn đòn chí tử giữ 18% HP + Thánh Thuẫn.',
    onBattleStart(ctx) {
      const { allies, scale, log } = ctx;
      const g = getOrCreateGenesisState(ctx.actor);
      g.flags.seraphReviveUsed = false;
      for (const ally of allies) {
        if (!ally || ally.currentHp <= 0) continue;
        ctx.cleanse(ally, 1);
        ctx.shield(ally, ally.maxHp * scale(0.12, 'selfShield'), 'Thánh Dực Kết Giới');
      }
      log('Thánh Linh Quang Ca Giáng Trần');
    },
    onTurnStart(ctx) {
      const { actor, allies, scale } = ctx;
      const effSpd = getEffectiveCombatSpd(actor);
      const lowest = allies.filter((a) => a && a.currentHp > 0).sort((a, b) => (a.currentHp / Math.max(1, a.maxHp)) - (b.currentHp / Math.max(1, b.maxHp)))[0];
      if (lowest) {
        const healAmt = Math.min(Math.floor(lowest.maxHp * 0.10), Math.floor(effSpd * scale(0.35, 'selfHeal')));
        const shAmt = Math.min(Math.floor(lowest.maxHp * 0.14), Math.floor(effSpd * scale(0.45, 'selfShield')));
        ctx.cleanse(lowest, 1);
        if (healAmt > 0) ctx.heal(lowest, healAmt, 'Quang Dực Tốc Dược');
        if (shAmt > 0) ctx.shield(lowest, shAmt);
      }
    },
    onFatalCheck(ctx) {
      const { actor, scale, log } = ctx;
      if ((actor.state?.antiImmortalityTurns || 0) > 0) return null;
      const g = getOrCreateGenesisState(actor);
      if (g.flags.seraphReviveUsed) return null;
      g.flags.seraphReviveUsed = true;
      const revHp = Math.max(1, Math.floor(actor.maxHp * Math.min(0.24, scale(0.18, 'selfHeal'))));
      actor.currentHp = revHp;
      ctx.shield(actor, Math.min(Math.floor(actor.maxHp * 0.18), Math.floor(getEffectiveCombatSpd(actor) * 0.50)));
      log('Thánh Ca Phục Sinh (18% HP)');
      return {
        survived: true,
        hp: revHp,
        label: 'Thánh Linh Dục Quang Phục Sinh',
      };
    },
  },

  // #51 (Angel 2 — Lôi DPS): loi_phat_angel
  {
    petType: 'loi_phat_angel',
    genesisId: 'gen_v27_loi_phat_angel',
    name: 'Cửu Thiên Lôi Phạt Thần Tốc Đế Luật',
    mechanicTag: 'thunder_seraph_velocity_judgment_arc',
    firstStrikePriority: 2,
    desc: 'Lôi Sứ Tốc Luật: Tiên phong tối cao (First-Strike Bậc 2) & +14% SPD 2 hiệp đầu; khi dẫn trước SPD nhận +18% Xuyên DEF, +20% Xuyên Khiên & cộng 32% chênh lệch SPD vào ST Lôi Chuẩn; cuối hiệp phóng hồ quang 25% SPD lên tối đa 2 địch.',
    onBattleStart(ctx) {
      const { actor, log } = ctx;
      actor.state.earlySpdBonusTurns = Math.max(actor.state.earlySpdBonusTurns || 0, 2);
      actor.state.earlySpdBonusPct = Math.max(actor.state.earlySpdBonusPct || 0, 0.14);
      log('Cửu Thiên Lôi Phạt Tiên Chế');
    },
    onPreAttack(ctx, hitCtx) {
      const { actor, target, scale } = ctx;
      if (!target) return;
      const spdLead = Math.max(0, getEffectiveCombatSpd(actor) - getEffectiveCombatSpd(target));
      if (spdLead > 0) {
        hitCtx.defPiercePct = Math.max(hitCtx.defPiercePct || 0, scale(0.18, 'selfStat'));
        hitCtx.shieldPiercePct = Math.max(hitCtx.shieldPiercePct || 0, scale(0.20, 'selfStat'));
        const shockAdd = Math.min(Math.floor(actor.atk * 0.65), Math.floor(spdLead * scale(0.32, 'enemyDmg')));
        hitCtx.bonusTrueDmg = (hitCtx.bonusTrueDmg || 0) + shockAdd;
      }
    },
    onTurnEnd(ctx) {
      const { actor, enemies, scale } = ctx;
      const effSpd = getEffectiveCombatSpd(actor);
      const targets = enemies.filter((e) => e && e.currentHp > 0).slice(0, 2);
      for (const foe of targets) {
        const arc = Math.min(Math.floor(actor.atk * 0.85), Math.floor(effSpd * scale(0.25, 'enemyDmg')));
        if (arc > 0) ctx.dealGenesisDmg(foe, arc, 'true', 'Lôi Phạt Tốc Hồ Quang');
      }
    },
  },

  // #52 (Angel 3 — Ám Fallen Counter DPS): doa_lac_angel
  {
    petType: 'doa_lac_angel',
    genesisId: 'gen_v27_doa_lac_angel',
    name: 'Đọa Lạc Thiên Sứ Huyết Dực Phản Luật',
    mechanicTag: 'fallen_seraph_crimson_retribution_wings',
    desc: 'Huyết Dực Phản Luật: +16% Kháng Phản & khi mở trận dựng 10% Khiên Huyết Dực; mỗi khi bị tấn công phản kích 36% SPD thành ST Chuẩn & giảm 25% Hồi Máu kẻ đánh 2 hiệp; dưới 75% HP khi đánh +16% Xuyên Khiên.',
    onBattleStart(ctx) {
      const { actor, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.reflectResistBonus = Math.max(g.reflectResistBonus, scale(0.16, 'selfDr'));
      ctx.shield(actor, actor.maxHp * scale(0.10, 'selfShield'), 'Huyết Dực Hộ Tâm');
      log('Đọa Thiên Huyết Luật Khai Ấn');
    },
    onPreAttack(ctx, hitCtx) {
      const { actor, scale } = ctx;
      if (actor.currentHp < actor.maxHp * 0.75) {
        hitCtx.shieldPiercePct = Math.max(hitCtx.shieldPiercePct || 0, scale(0.16, 'selfStat'));
      }
    },
    onPostDamage(ctx, postCtx) {
      const { actor, target, scale } = ctx;
      if (!postCtx?.isDefenderCounterCheck || !target || target.currentHp <= 0) return;
      const rawCtr = Math.min(Math.floor(actor.atk * 0.90), Math.floor(getEffectiveCombatSpd(actor) * scale(0.36, 'enemyDmg')));
      if (rawCtr > 0) {
        ctx.dealGenesisDmg(target, rawCtr, 'true', 'Huyết Dực Tốc Phản');
      }
      ctx.applyDebuff(target, 'healRed', 'gen_v27_fallen_curse', 0.25, 2);
    },
  },

  // #53 (Angel 4 — Thổ Tank): thanh_thu_angel
  {
    petType: 'thanh_thu_angel',
    genesisId: 'gen_v27_thanh_thu_angel',
    name: 'Thánh Thành Kim Giáp Bất Diệt Thần Vực',
    mechanicTag: 'bastion_seraph_aegis_fortress_conversion',
    desc: 'Thánh Thành Thủ Luật: Giảm 22% Xuyên DEF địch xuyên suốt trận & chuyển 55% SPD + 14% MaxHP thành Kim Giáp Khai Trận; đầu hiệp củng cố 48% SPD thành Khiên (trần 12% MaxHP) + thanh tẩy 1 debuff; 1 lần/trận kích hoạt Bất Diệt 1 hiệp (giữ 15% HP).',
    onBattleStart(ctx) {
      const { actor, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.flags.aegisSaveUsed = false;
      g.flags.antiPierceTurns = 99;
      g.flags.antiPierceCutPct = Math.max(Number(g.flags.antiPierceCutPct || 0), 0.22);
      const startSh = Math.min(Math.floor(actor.maxHp * 0.30), Math.floor(actor.maxHp * scale(0.14, 'selfShield') + getEffectiveCombatSpd(actor) * 0.55));
      ctx.shield(actor, startSh, 'Thánh Thành Kim Giáp');
      log('Kim Giáp Thánh Thành Khai Pháo Đài');
    },
    onTurnStart(ctx) {
      const { actor, allies, scale } = ctx;
      const effSpd = getEffectiveCombatSpd(actor);
      const frontline = allies.filter((a) => a && a.currentHp > 0)[0] || actor;
      if (frontline) {
        const fort = Math.min(Math.floor(frontline.maxHp * 0.12), Math.floor(effSpd * scale(0.48, 'selfShield')));
        if (fort > 0) ctx.shield(frontline, fort, 'Tốc Thủ Gia Cố');
        ctx.cleanse(frontline, 1);
      }
    },
    onFatalCheck(ctx) {
      const { actor, turnNumber, scale, log } = ctx;
      if ((actor.state?.antiImmortalityTurns || 0) > 0) return null;
      const g = getOrCreateGenesisState(actor);
      if (g.flags.aegisSaveUsed) return null;
      g.flags.aegisSaveUsed = true;
      const keepHp = Math.max(1, Math.floor(actor.maxHp * Math.min(0.22, scale(0.15, 'selfHeal'))));
      actor.currentHp = keepHp;
      actor.state.isImmortalTurns = Math.max(actor.state.isImmortalTurns || 0, 1);
      actor.state.immortalGrantedTurn = turnNumber;
      log('Thánh Thành Bất Diệt (15% HP • 1h Bất Tử)');
      return {
        survived: true,
        hp: keepHp,
        label: 'Thánh Thành Bất Diệt Kết Giới',
      };
    },
  },

  // #54 (Angel 5 — Hư Không Hybrid): tinh_khong_angel
  {
    petType: 'tinh_khong_angel',
    genesisId: 'gen_v27_tinh_khong_angel',
    name: 'Tinh Không Đoạn Tội Thời Luân Khởi Nguyên',
    mechanicTag: 'chronos_seraph_spacetime_cadence_collapse',
    desc: 'Thời Luân Đoạn Luật: Khai trận áp Thời Trệ giảm 10% SPD toàn địch 2 hiệp; đầu mỗi hiệp chẵn tăng +12% SPD & hồi +1 Linh Mạch; cuối hiệp giáng Tinh Không Đoạn Tội gây 34% SPD (×1.40 nếu địch <= 40% HP).',
    onBattleStart(ctx) {
      const { actor, enemies, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.flags.chronoTicks = 0;
      for (const foe of enemies) {
        if (foe && foe.currentHp > 0) {
          ctx.applyDebuff(foe, 'spd', 'gen_v27_chrono_drag', 0.10, 2);
        }
      }
      log('Thời Không Đoạn Tội Khởi Động');
    },
    onTurnStart(ctx) {
      const { actor, turnNumber, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.flags.chronoTicks = Number(g.flags.chronoTicks || 0) + 1;
      if (turnNumber % 2 === 0) {
        actor.state.earlySpdBonusTurns = Math.max(actor.state.earlySpdBonusTurns || 0, 1);
        actor.state.earlySpdBonusPct = Math.max(actor.state.earlySpdBonusPct || 0, 0.12);
        const lmRes = addDomainEnergy(actor, 1);
        if (lmRes.added > 0) {
          log(`+${lmRes.added} Thời Luân Linh Mạch`);
        }
      }
    },
    onTurnEnd(ctx) {
      const { actor, enemies, scale } = ctx;
      const victim = enemies.find((e) => e && e.currentHp > 0);
      if (!victim) return;
      const effSpd = getEffectiveCombatSpd(actor);
      const hpRatio = victim.maxHp > 0 ? victim.currentHp / victim.maxHp : 1;
      const mult = hpRatio <= 0.40 ? 1.40 : 1.0;
      const dmg = Math.min(Math.floor(actor.atk * 1.15 * mult), Math.floor(effSpd * scale(0.34, 'enemyDmg') * mult));
      if (dmg > 0) {
        ctx.dealGenesisDmg(victim, dmg, 'true', mult > 1 ? 'Tinh Không Đoạn Tội (×1.40)' : 'Tinh Không Thời Kích');
      }
    },
  },

  // =========================================================================
  // VER 3.0 GEN-2 HUMANOID PETS (15/15 UNIQUE 1-OF-1 GENESIS SKILLS)
  // =========================================================================

  // #55 (Gen-2 Angel 1 — Kim DPS): canh_kim_than_su_angel
  {
    ...V30_GEN2_GENESIS_BY_PET.canh_kim_than_su_angel,
    onBattleStart(ctx) {
      const { actor, enemies, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.flags.gildedSwordRebirthUsed = false;
      actor.state.earlySpdBonusTurns = Math.max(actor.state.earlySpdBonusTurns || 0, 2);
      actor.state.earlySpdBonusPct = Math.max(actor.state.earlySpdBonusPct || 0, 0.16);
      ctx.shield(actor, actor.maxHp * scale(0.20, 'selfShield'), 'Bạch Kim Thánh Kiếm Khiên');
      for (const foe of enemies) {
        if (foe && foe.currentHp > 0 && !isLaw2Superior(foe, actor, ctx)) {
          ctx.applyDebuff(foe, 'healRed', 'gen_v30_canhkim_healred', 0.34, 3);
        }
      }
      log('Canh Kim Thánh Kiếm Tiên Chế');
    },
    onPreAttack(ctx, hitCtx) {
      const { actor, target, scale } = ctx;
      if (!target) return;
      hitCtx.defPiercePct = Math.max(hitCtx.defPiercePct || 0, scale(0.26, 'selfStat'));
      hitCtx.shieldPiercePct = Math.max(hitCtx.shieldPiercePct || 0, scale(0.26, 'selfStat'));
      const effSpd = getEffectiveCombatSpd(actor);
      const spdLead = Math.max(0, effSpd - getEffectiveCombatSpd(target));
      const rawBonus = Math.max(Math.floor(effSpd * scale(0.26, 'enemyDmg')), Math.floor(spdLead * scale(0.40, 'enemyDmg')));
      const bladeTrue = Math.min(Math.floor(actor.atk * 0.92), rawBonus);
      hitCtx.bonusTrueDmg = (hitCtx.bonusTrueDmg || 0) + bladeTrue;
    },
    onReceiveDamage(ctx, dmgCtx) {
      const { scale } = ctx;
      if (Number(dmgCtx.incomingDamage || 0) > 0) {
        const cut = Math.min(0.20, scale(0.14, 'selfDr'));
        dmgCtx.incomingDamage = Math.max(1, Math.floor(Number(dmgCtx.incomingDamage) * (1 - cut)));
      }
    },
    onTurnEnd(ctx) {
      const { actor, enemies, scale } = ctx;
      const effSpd = getEffectiveCombatSpd(actor);
      const targets = enemies.filter((e) => e && e.currentHp > 0).slice(0, 2);
      for (const foe of targets) {
        const arc = Math.min(Math.floor(actor.atk * 1.05), Math.floor(effSpd * scale(0.36, 'enemyDmg')));
        if (arc > 0) ctx.dealGenesisDmg(foe, arc, 'true', 'Canh Kim Thánh Kiếm Hồ Quang');
      }
    },
    onFatalCheck(ctx) {
      const { actor, scale, log } = ctx;
      if ((actor.state?.antiImmortalityTurns || 0) > 0) return null;
      const g = getOrCreateGenesisState(actor);
      if (g.flags.gildedSwordRebirthUsed) return null;
      g.flags.gildedSwordRebirthUsed = true;
      const revHp = Math.max(1, Math.floor(actor.maxHp * Math.min(0.28, scale(0.24, 'selfHeal'))));
      actor.currentHp = revHp;
      ctx.shield(actor, actor.maxHp * scale(0.16, 'selfShield'), 'Bạch Kim Kiếm Hồn Khiên');
      log('Bạch Kim Kiếm Hồn Tái Sinh (24% HP)');
      return { survived: true, hp: revHp, label: 'Bạch Kim Kiếm Hồn Tái Sinh' };
    },
  },

  // #56 (Gen-2 Angel 2 — Mộc Support): thanh_moc_sinh_menh_angel
  {
    ...V30_GEN2_GENESIS_BY_PET.thanh_moc_sinh_menh_angel,
    mirrorEnemyFactor: 0.18,
    mirrorSelfFactor: 0.38,
    onBattleStart(ctx) {
      const { allies, scale, log } = ctx;
      const g = getOrCreateGenesisState(ctx.actor);
      g.flags.edenRebirthUsed = false;
      for (const ally of allies) {
        if (!ally || ally.currentHp <= 0) continue;
        ctx.cleanse(ally, 1);
        ctx.shield(ally, ally.maxHp * scale(0.18, 'selfShield'), 'Sinh Mệnh Eden Khiên');
      }
      log('Thanh Mộc Eden Khai Vườn Thánh');
    },
    onTurnStart(ctx) {
      const { actor, allies, scale } = ctx;
      const effSpd = getEffectiveCombatSpd(actor);
      const lowest = allies
        .filter((a) => a && a.currentHp > 0)
        .sort((a, b) => (a.currentHp / Math.max(1, a.maxHp)) - (b.currentHp / Math.max(1, b.maxHp)))[0];
      if (lowest) {
        const healAmt = Math.min(Math.floor(lowest.maxHp * 0.13), Math.floor(effSpd * scale(0.44, 'selfHeal')));
        const shAmt = Math.min(Math.floor(lowest.maxHp * 0.18), Math.floor(effSpd * scale(0.56, 'selfShield')));
        ctx.cleanse(lowest, 1);
        if (healAmt > 0) ctx.heal(lowest, healAmt, 'Eden Tốc Dược');
        if (shAmt > 0) ctx.shield(lowest, shAmt);
      }
    },
    onPreAttack(ctx, hitCtx) {
      const { actor, target, scale } = ctx;
      if (!target) return;
      hitCtx.shieldPiercePct = Math.max(hitCtx.shieldPiercePct || 0, scale(0.24, 'selfStat'));
      const edenTrue = Math.min(Math.floor(actor.atk * 0.90), Math.floor(getEffectiveCombatSpd(actor) * scale(0.32, 'enemyDmg')));
      hitCtx.bonusTrueDmg = (hitCtx.bonusTrueDmg || 0) + edenTrue;
      ctx.applyDebuff(target, 'healRed', 'gen_v30_eden_sanction', 0.38, 2);
    },
    onReceiveDamage(ctx, dmgCtx) {
      const { actor, scale } = ctx;
      if (Number(actor.shield || 0) > 0 && Number(dmgCtx.incomingDamage || 0) > 0) {
        const cut = Math.min(0.22, scale(0.18, 'selfDr'));
        dmgCtx.incomingDamage = Math.max(1, Math.floor(Number(dmgCtx.incomingDamage) * (1 - cut)));
      }
    },
    onTurnEnd(ctx) {
      const { actor, enemies, scale } = ctx;
      const victim = enemies.find((e) => e && e.currentHp > 0);
      if (!victim) return;
      const effSpd = getEffectiveCombatSpd(actor);
      const judgment = Math.min(Math.floor(actor.atk * 1.10), Math.floor(effSpd * scale(0.40, 'enemyDmg')));
      if (judgment > 0) ctx.dealGenesisDmg(victim, judgment, 'true', 'Eden Thánh Phán');
    },
    onFatalCheck(ctx) {
      const { actor, scale, log } = ctx;
      if ((actor.state?.antiImmortalityTurns || 0) > 0) return null;
      const g = getOrCreateGenesisState(actor);
      if (g.flags.edenRebirthUsed) return null;
      g.flags.edenRebirthUsed = true;
      const revHp = Math.max(1, Math.floor(actor.maxHp * Math.min(0.28, scale(0.24, 'selfHeal'))));
      actor.currentHp = revHp;
      ctx.shield(actor, actor.maxHp * scale(0.20, 'selfShield'), 'Eden Phục Sinh Khiên');
      log('Eden Sinh Mệnh Phục Sinh (24% HP)');
      return { survived: true, hp: revHp, label: 'Thanh Mộc Eden Phục Sinh' };
    },
  },

  // #57 (Gen-2 Angel 3 — Thủy Control/Hybrid): hai_trieu_thien_su_angel
  {
    ...V30_GEN2_GENESIS_BY_PET.hai_trieu_thien_su_angel,
    onBattleStart(ctx) {
      const { actor, enemies, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.flags.tidalRebirthUsed = false;
      ctx.shield(actor, actor.maxHp * scale(0.20, 'selfShield'), 'Ngân Hà Triều Khiên');
      for (const foe of enemies) {
        if (foe && foe.currentHp > 0) {
          ctx.applyDebuff(foe, 'spd', 'gen_v30_tidal_drag', 0.16, 2);
        }
      }
      log('Ngân Hà Triều Tịch Giáng Lâm');
    },
    onTurnStart(ctx) {
      const { actor, turnNumber, log } = ctx;
      if (turnNumber % 2 === 0) {
        actor.state.earlySpdBonusTurns = Math.max(actor.state.earlySpdBonusTurns || 0, 1);
        actor.state.earlySpdBonusPct = Math.max(actor.state.earlySpdBonusPct || 0, 0.16);
        const lmRes = addDomainEnergy(actor, 1);
        if (lmRes.added > 0) log(`+${lmRes.added} Triều Tịch Linh Mạch`);
      }
    },
    onPreAttack(ctx, hitCtx) {
      const { actor, scale } = ctx;
      hitCtx.defPiercePct = Math.max(hitCtx.defPiercePct || 0, scale(0.24, 'selfStat'));
      const tidalTrue = Math.min(Math.floor(actor.atk * 0.90), Math.floor(getEffectiveCombatSpd(actor) * scale(0.32, 'enemyDmg')));
      hitCtx.bonusTrueDmg = (hitCtx.bonusTrueDmg || 0) + tidalTrue;
    },
    onReceiveDamage(ctx, dmgCtx) {
      const { scale } = ctx;
      if (Number(dmgCtx.incomingDamage || 0) > 0) {
        const cut = Math.min(0.21, scale(0.15, 'selfDr'));
        dmgCtx.incomingDamage = Math.max(1, Math.floor(Number(dmgCtx.incomingDamage) * (1 - cut)));
      }
    },
    onTurnEnd(ctx) {
      const { actor, enemies, scale, log } = ctx;
      const victim = enemies.find((e) => e && e.currentHp > 0);
      if (!victim) return;
      const effSpd = getEffectiveCombatSpd(actor);
      if (Number(victim.shield || 0) > 0 && !isLaw2Superior(victim, actor, ctx)) {
        const erode = Math.floor(Number(victim.shield) * Math.min(0.30, scale(0.24, 'enemyDmg')));
        if (erode > 0) {
          victim.shield = Math.max(0, Number(victim.shield) - erode);
          log(`Bào Mòn Khiên -${erode.toLocaleString('vi-VN')}`);
        }
      }
      const waveDmg = Math.min(Math.floor(actor.atk * 1.15), Math.floor(effSpd * scale(0.42, 'enemyDmg')));
      if (waveDmg > 0) ctx.dealGenesisDmg(victim, waveDmg, 'true', 'Sóng Triều Ngân Hà');
    },
    onFatalCheck(ctx) {
      const { actor, scale, log } = ctx;
      if ((actor.state?.antiImmortalityTurns || 0) > 0) return null;
      const g = getOrCreateGenesisState(actor);
      if (g.flags.tidalRebirthUsed) return null;
      g.flags.tidalRebirthUsed = true;
      const revHp = Math.max(1, Math.floor(actor.maxHp * Math.min(0.28, scale(0.24, 'selfHeal'))));
      actor.currentHp = revHp;
      ctx.shield(actor, actor.maxHp * scale(0.18, 'selfShield'), 'Ngân Hà Triều Sinh Khiên');
      log('Ngân Hà Triều Sinh (24% HP)');
      return { survived: true, hp: revHp, label: 'Ngân Hà Triều Sinh Tái Sinh' };
    },
  },

  // #58 (Gen-2 Angel 4 — Hỏa Counter/Revive): thien_hoa_chuc_phuc_angel
  {
    ...V30_GEN2_GENESIS_BY_PET.thien_hoa_chuc_phuc_angel,
    onBattleStart(ctx) {
      const { actor, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.flags.pyreRebirthUsed = false;
      g.reflectResistBonus = Math.max(g.reflectResistBonus, scale(0.20, 'selfDr'));
      ctx.shield(actor, actor.maxHp * scale(0.18, 'selfShield'), 'Xích Dực Hỏa Khiên');
      log('Thiên Hỏa Thánh Hoàng Khai Dực');
    },
    onPreAttack(ctx, hitCtx) {
      const { actor, target, scale } = ctx;
      if (!target) return;
      ctx.applyBurn(target, 'gen_v30_thien_hoa_burn', {
        pct: 0.06,
        turns: 2,
        mode: 'max',
        ignoresShield: true,
        label: 'Thiên Hỏa Chúc Phúc',
      });
      const fireTrue = Math.min(Math.floor(actor.atk * 0.90), Math.floor(getEffectiveCombatSpd(actor) * scale(0.34, 'enemyDmg')));
      hitCtx.bonusTrueDmg = (hitCtx.bonusTrueDmg || 0) + fireTrue;
    },
    onReceiveDamage(ctx, dmgCtx) {
      const { scale } = ctx;
      if (Number(dmgCtx.incomingDamage || 0) > 0) {
        const cut = Math.min(0.18, scale(0.12, 'selfDr'));
        dmgCtx.incomingDamage = Math.max(1, Math.floor(Number(dmgCtx.incomingDamage) * (1 - cut)));
      }
    },
    onPostDamage(ctx, postCtx) {
      const { actor, target, scale } = ctx;
      if (!postCtx?.isDefenderCounterCheck || !target || target.currentHp <= 0) return;
      const rawCtr = Math.min(Math.floor(actor.atk * 1.05), Math.floor(getEffectiveCombatSpd(actor) * scale(0.42, 'enemyDmg')));
      if (rawCtr > 0) ctx.dealGenesisDmg(target, rawCtr, 'true', 'Xích Dực Hỏa Phản');
      ctx.applyDebuff(target, 'healRed', 'gen_v30_thien_hoa_scorch', 0.32, 2);
    },
    onFatalCheck(ctx) {
      const { actor, enemies, scale, log } = ctx;
      if ((actor.state?.antiImmortalityTurns || 0) > 0) return null;
      const g = getOrCreateGenesisState(actor);
      if (g.flags.pyreRebirthUsed) return null;
      g.flags.pyreRebirthUsed = true;
      const revHp = Math.max(1, Math.floor(actor.maxHp * Math.min(0.28, scale(0.24, 'selfHeal'))));
      actor.currentHp = revHp;
      ctx.shield(actor, actor.maxHp * scale(0.16, 'selfShield'), 'Xích Diệm Niết Bàn Khiên');
      const victim = enemies.find((e) => e && e.currentHp > 0);
      if (victim) {
        const burst = Math.min(Math.floor(actor.atk * 1.05), Math.floor(getEffectiveCombatSpd(actor) * scale(0.40, 'enemyDmg')));
        if (burst > 0) ctx.dealGenesisDmg(victim, burst, 'true', 'Xích Diệm Niết Bàn Bộc Phát');
      }
      log('Thiên Hỏa Niết Bàn (24% HP)');
      return { survived: true, hp: revHp, label: 'Thiên Hỏa Niết Bàn Tái Sinh' };
    },
  },

  // #59 (Gen-2 Angel 5 — Hỗn Độn Apex #1 Public Sovereign): hon_don_so_nguyen_angel
  {
    ...V30_GEN2_GENESIS_BY_PET.hon_don_so_nguyen_angel,
    onBattleStart(ctx) {
      const { actor, enemies, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.flags.primordialRebirthUsed = false;
      g.flags.antiPierceTurns = 99;
      g.flags.antiPierceCutPct = Math.max(Number(g.flags.antiPierceCutPct || 0), 0.26);
      ctx.shield(actor, actor.maxHp * scale(0.26, 'selfShield'), 'Sơ Nguyên Sáng Thế Khiên');
      for (const foe of enemies) {
        if (foe && foe.currentHp > 0 && !isLaw2Superior(foe, actor, ctx)) {
          ctx.applyDebuff(foe, 'spd', 'gen_v30_primordial_drag', 0.18, 3);
          ctx.applyDebuff(foe, 'healRed', 'gen_v30_primordial_seal', 0.40, 3);
        }
      }
      log('Sơ Nguyên Sáng Thế Khai Cân');
    },
    onTurnStart(ctx) {
      const { actor, turnNumber, scale, log } = ctx;
      ctx.cleanse(actor, 1);
      ctx.heal(actor, actor.maxHp * scale(0.08, 'selfHeal'), 'Sơ Nguyên Sáng Thế Hồi Nguyên');
      const lmRes = addDomainEnergy(actor, 1);
      if (lmRes.added > 0) log(`+${lmRes.added} Sơ Nguyên Linh Mạch`);
      if (turnNumber % 2 === 0) {
        actor.state.earlySpdBonusTurns = Math.max(actor.state.earlySpdBonusTurns || 0, 1);
        actor.state.earlySpdBonusPct = Math.max(actor.state.earlySpdBonusPct || 0, 0.18);
      }
    },
    onPreAttack(ctx, hitCtx) {
      const { actor, target, scale } = ctx;
      hitCtx.defPiercePct = Math.max(hitCtx.defPiercePct || 0, scale(0.28, 'selfStat'));
      hitCtx.shieldPiercePct = Math.max(hitCtx.shieldPiercePct || 0, scale(0.26, 'selfStat'));
      const chaosSpd = Math.min(Math.floor(actor.atk * 1.15), Math.floor(getEffectiveCombatSpd(actor) * scale(0.36, 'enemyDmg')));
      const chaosHp = target ? Math.min(Math.floor(actor.atk * 0.95), Math.floor(target.maxHp * scale(0.06, 'enemyDmg'))) : 0;
      hitCtx.bonusTrueDmg = (hitCtx.bonusTrueDmg || 0) + chaosSpd + chaosHp;
      if (target && !isLaw2Superior(target, actor, ctx)) {
        ctx.applyDebuff(target, 'healRed', 'gen_v30_primordial_hit_seal', 0.35, 2);
      }
    },
    onReceiveDamage(ctx, dmgCtx) {
      const { scale } = ctx;
      if (Number(dmgCtx.incomingDamage || 0) > 0) {
        const cut = Math.min(0.24, scale(0.18, 'selfDr'));
        dmgCtx.incomingDamage = Math.max(1, Math.floor(Number(dmgCtx.incomingDamage) * (1 - cut)));
      }
    },
    onTurnEnd(ctx) {
      const { actor, enemies, scale, log } = ctx;
      const victim = enemies.find((e) => e && e.currentHp > 0 && !isLaw2Superior(e, actor, ctx));
      if (!victim) return;
      if (Number(victim.shield || 0) > 0) {
        const erode = Math.floor(Number(victim.shield) * Math.min(0.30, scale(0.24, 'enemyDmg')));
        if (erode > 0) {
          victim.shield = Math.max(0, Number(victim.shield) - erode);
          log(`Sơ Nguyên Phá Khiên -${erode.toLocaleString('vi-VN')}`);
        }
      }
      const effSpd = getEffectiveCombatSpd(actor);
      const hpRatio = victim.maxHp > 0 ? victim.currentHp / victim.maxHp : 1;
      const mult = hpRatio <= 0.45 ? 1.50 : 1.0;
      const dmg = Math.min(Math.floor(actor.atk * 1.45 * mult), Math.floor(effSpd * scale(0.48, 'enemyDmg') * mult));
      if (dmg > 0) ctx.dealGenesisDmg(victim, dmg, 'true', mult > 1 ? 'Sơ Nguyên Phán Quyết (×1.50)' : 'Sơ Nguyên Thiên Cân');
    },
    onFatalCheck(ctx) {
      const { actor, scale, log } = ctx;
      if ((actor.state?.antiImmortalityTurns || 0) > 0) return null;
      const g = getOrCreateGenesisState(actor);
      if (g.flags.primordialRebirthUsed) return null;
      g.flags.primordialRebirthUsed = true;
      const revHp = Math.max(1, Math.floor(actor.maxHp * Math.min(0.32, scale(0.28, 'selfHeal'))));
      actor.currentHp = revHp;
      ctx.shield(actor, actor.maxHp * scale(0.24, 'selfShield'), 'Sáng Thế Hỗn Độn Khiên');
      log('Sáng Thế Hỗn Độn Tái Sinh (28% HP)');
      return { survived: true, hp: revHp, label: 'Sáng Thế Hỗn Độn Tái Sinh' };
    },
  },

  // #60 (Gen-2 Elf 1 — Kim Armor-Shred): canh_kim_tinh_linh_elf
  {
    ...V30_GEN2_GENESIS_BY_PET.canh_kim_tinh_linh_elf,
    onBattleStart(ctx) {
      const { enemies, log } = ctx;
      for (const foe of enemies) {
        if (foe && foe.currentHp > 0) {
          ctx.applyDebuff(foe, 'def', 'gen_v30_blade_prison_start', 0.14, 2);
        }
      }
      log('Vạn Kiếm Lồng Giam Khắc Ấn');
    },
    onPreAttack(ctx, hitCtx) {
      const { actor, target, scale } = ctx;
      if (!target) return;
      hitCtx.shieldPiercePct = Math.max(hitCtx.shieldPiercePct || 0, scale(0.20, 'selfStat'));
      hitCtx.bonusTrueDmg = (hitCtx.bonusTrueDmg || 0) + Math.floor(actor.atk * scale(0.22, 'enemyDmg'));
      ctx.applyDebuff(target, 'def', 'gen_v30_blade_prison_hit', 0.14, 2);
    },
    onTurnEnd(ctx) {
      const { actor, enemies, scale } = ctx;
      const victim = enemies.find((e) => e && e.currentHp > 0);
      if (!victim) return;
      const hasDefDown = Boolean(victim.state?.defDebuffTurns > 0 || (victim.state?.debuffSources?.def && Object.keys(victim.state.debuffSources.def).length > 0));
      const mult = hasDefDown ? 1.35 : 1.0;
      const dmg = Math.min(Math.floor(actor.atk * 1.10 * mult), Math.floor(victim.maxHp * scale(0.08, 'enemyDmg') * mult));
      if (dmg > 0) ctx.dealGenesisDmg(victim, dmg, 'true', hasDefDown ? 'Kiếm Ngục Nghiền Ép (×1.35)' : 'Kiếm Ngục Lồng Giam');
    },
  },

  // #61 (Gen-2 Elf 2 — Mộc Poison Drain): co_moc_u_lam_elf
  {
    ...V30_GEN2_GENESIS_BY_PET.co_moc_u_lam_elf,
    onBattleStart(ctx) {
      const { actor, enemies, scale, log } = ctx;
      ctx.shield(actor, actor.maxHp * scale(0.14, 'selfShield'), 'U Lâm Độc Căn Khiên');
      for (const foe of enemies) {
        if (foe && foe.currentHp > 0) {
          ctx.applyPoison(foe, 'gen_v30_briar_start', { pct: 0.06, turns: 3, label: 'U Lâm Độc Căn' });
        }
      }
      log('Vĩnh Hằng Độc Căn Khai Mầm');
    },
    onTurnStart(ctx) {
      const { actor, scale } = ctx;
      ctx.cleanse(actor, 1);
      ctx.heal(actor, actor.maxHp * scale(0.08, 'selfHeal'), 'U Lâm Dưỡng Căn');
    },
    onPreAttack(ctx, hitCtx) {
      const { actor, target, scale } = ctx;
      if (!target) return;
      ctx.applyDebuff(target, 'healRed', 'gen_v30_briar_rot', 0.26, 2);
      if (target.state?.poisonActive) {
        const drain = Math.min(Math.floor(actor.atk * 0.90), Math.floor(target.maxHp * scale(0.07, 'enemyDmg')));
        hitCtx.bonusTrueDmg = (hitCtx.bonusTrueDmg || 0) + drain;
        ctx.shield(actor, Math.floor(drain * 0.70), 'Độc Căn Hấp Thuẫn');
      } else {
        ctx.applyPoison(target, 'gen_v30_briar_hit', { pct: 0.06, turns: 2, label: 'U Lâm Độc Hoa' });
      }
    },
  },

  // #62 (Gen-2 Elf 3 — Hỏa Ash Detonation): tan_hoa_tro_tan_elf
  {
    ...V30_GEN2_GENESIS_BY_PET.tan_hoa_tro_tan_elf,
    onBattleStart(ctx) {
      const { actor, enemies, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.flags.ashRebirthUsed = false;
      for (const foe of enemies) {
        if (foe && foe.currentHp > 0) {
          ctx.applyBurn(foe, 'gen_v30_ash_start', { pct: 0.05, turns: 3, mode: 'max', ignoresShield: false, label: 'Hỏa Tẫn Tro Tàn' });
        }
      }
      log('Dư Tẫn Bạo Viêm Khai Hỏa');
    },
    onPreAttack(ctx, hitCtx) {
      const { actor, target, scale } = ctx;
      if (!target) return;
      hitCtx.ignoreEnemyDmgRedPct = Math.max(hitCtx.ignoreEnemyDmgRedPct || 0, scale(0.16, 'selfStat'));
      if (Number(target.state?.burnTurns || 0) > 0) {
        const detonate = Math.min(Math.floor(actor.atk * 0.85), Math.floor(target.maxHp * scale(0.06, 'enemyDmg')));
        hitCtx.bonusTrueDmg = (hitCtx.bonusTrueDmg || 0) + detonate;
      }
    },
    onTurnEnd(ctx) {
      const { actor, enemies, scale } = ctx;
      const burning = enemies.find((e) => e && e.currentHp > 0 && Number(e.state?.burnTurns || 0) > 0);
      if (!burning) return;
      const rawDrain = Math.min(Math.floor(actor.atk * 0.90), Math.floor(burning.maxHp * scale(0.06, 'enemyDmg')));
      const res = ctx.dealGenesisDmg(burning, rawDrain, 'true', 'Dư Tẫn Hút Viêm');
      if (res.hpLoss > 0) ctx.heal(actor, Math.floor(res.hpLoss * 0.55), 'Tro Tàn Tái Nhiên');
    },
    onFatalCheck(ctx) {
      const { actor, enemies, scale, log } = ctx;
      if ((actor.state?.antiImmortalityTurns || 0) > 0) return null;
      const g = getOrCreateGenesisState(actor);
      if (g.flags.ashRebirthUsed) return null;
      g.flags.ashRebirthUsed = true;
      const revHp = Math.max(1, Math.floor(actor.maxHp * Math.min(0.24, scale(0.20, 'selfHeal'))));
      actor.currentHp = revHp;
      const foe = enemies.find((e) => e && e.currentHp > 0);
      if (foe) {
        const ashBlast = Math.min(Math.floor(actor.atk * 0.95), Math.floor(foe.maxHp * scale(0.08, 'enemyDmg')));
        if (ashBlast > 0) ctx.dealGenesisDmg(foe, ashBlast, 'true', 'Bạo Tẫn Phục Sinh');
      }
      log('Tàn Hỏa Tro Tàn Tái Sinh (20% HP)');
      return { survived: true, hp: revHp, label: 'Tàn Hỏa Tro Tàn Phục Sinh' };
    },
  },

  // #63 (Gen-2 Elf 4 — Thổ Obsidian Fortress): hoang_tho_thach_vuong_elf
  {
    ...V30_GEN2_GENESIS_BY_PET.hoang_tho_thach_vuong_elf,
    onBattleStart(ctx) {
      const { actor, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.flags.antiPierceTurns = 99;
      g.flags.antiPierceCutPct = Math.max(Number(g.flags.antiPierceCutPct || 0), 0.26);
      ctx.shield(actor, actor.maxHp * scale(0.18, 'selfShield'), 'Trọng Uyên Hắc Thạch Khiên');
      log('Hoàng Thổ Trọng Uyên Bất Động');
    },
    onTurnStart(ctx) {
      const { actor, scale } = ctx;
      const fort = Math.min(Math.floor(actor.maxHp * 0.14), Math.floor(Number(actor.def || 0) * scale(0.45, 'selfShield')));
      if (fort > 0) ctx.shield(actor, fort, 'Hắc Thạch Gia Cố');
    },
    onReceiveDamage(ctx, dmgCtx) {
      const { scale } = ctx;
      if (Number(dmgCtx.incomingDamage || 0) > 0) {
        const cut = Math.min(0.22, scale(0.16, 'selfDr'));
        dmgCtx.incomingDamage = Math.max(1, Math.floor(Number(dmgCtx.incomingDamage) * (1 - cut)));
      }
    },
    onPostDamage(ctx, postCtx) {
      const { actor, target, scale } = ctx;
      if (!postCtx?.isDefenderCounterCheck || !target || target.currentHp <= 0) return;
      const quake = Math.min(Math.floor(actor.atk * 0.95), Math.floor(Number(actor.def || 0) * scale(0.28, 'enemyDmg')));
      if (quake > 0) ctx.dealGenesisDmg(target, quake, 'true', 'Trọng Uyên Địa Chấn Phản');
    },
  },

  // #64 (Gen-2 Elf 5 — Quang Fallen Sun Judge): thien_quang_doa_lac_elf
  {
    ...V30_GEN2_GENESIS_BY_PET.thien_quang_doa_lac_elf,
    onBattleStart(ctx) {
      const { actor, enemies, scale, log } = ctx;
      ctx.shield(actor, actor.maxHp * scale(0.14, 'selfShield'), 'Nhật Thực Quang Khiên');
      for (const foe of enemies) {
        if (foe && foe.currentHp > 0) {
          ctx.applyDebuff(foe, 'enemyAcc', 'gen_v30_eclipse_blind', 0.16, 2);
        }
      }
      log('Nhật Thực Đoạn Pháp Khai Ấn');
    },
    onPreAttack(ctx, hitCtx) {
      const { actor, scale } = ctx;
      hitCtx.defPiercePct = Math.max(hitCtx.defPiercePct || 0, scale(0.22, 'selfStat'));
      hitCtx.dodgeIgnorePct = Math.max(hitCtx.dodgeIgnorePct || 0, scale(0.24, 'selfStat'));
      hitCtx.bonusTrueDmg = (hitCtx.bonusTrueDmg || 0) + Math.floor(actor.atk * scale(0.20, 'enemyDmg'));
    },
    onTurnEnd(ctx) {
      const { actor, enemies, scale } = ctx;
      const alive = enemies.filter((e) => e && e.currentHp > 0);
      if (alive.length === 0) return;
      const target = alive.sort((a, b) => (Number(b.shield || 0) + (b.state?.atkStacks || 0) * 500) - (Number(a.shield || 0) + (a.state?.atkStacks || 0) * 500))[0];
      const dmg = Math.min(Math.floor(actor.atk * 1.15), Math.floor(target.maxHp * scale(0.09, 'enemyDmg')));
      if (dmg > 0) ctx.dealGenesisDmg(target, dmg, 'true', 'Nhật Thực Đoạn Pháp Trừng Phạt');
    },
  },

  // #65 (Gen-2 Kemo 1 — Quang Radiant Stag): quang_minh_linh_loc_co
  {
    ...V30_GEN2_GENESIS_BY_PET.quang_minh_linh_loc_co,
    onBattleStart(ctx) {
      const { allies, scale, log } = ctx;
      const g = getOrCreateGenesisState(ctx.actor);
      g.flags.stagSanctuarySaveUsed = false;
      for (const ally of allies) {
        if (!ally || ally.currentHp <= 0) continue;
        ctx.cleanse(ally, 1);
        ctx.shield(ally, ally.maxHp * scale(0.18, 'selfShield'), 'Thánh Giác Quang Khiên');
      }
      log('Quang Minh Thánh Giác Tịnh Thế');
    },
    onTurnStart(ctx) {
      const { allies, scale } = ctx;
      const lowest = allies
        .filter((a) => a && a.currentHp > 0)
        .sort((a, b) => (a.currentHp / Math.max(1, a.maxHp)) - (b.currentHp / Math.max(1, b.maxHp)))[0];
      if (lowest) {
        ctx.cleanse(lowest, 1);
        ctx.heal(lowest, lowest.maxHp * scale(0.09, 'selfHeal'), 'Thánh Giác Tịnh Dược');
      }
    },
    onPreAttack(ctx, hitCtx) {
      const { actor, target, scale } = ctx;
      if (!target) return;
      hitCtx.bonusTrueDmg = (hitCtx.bonusTrueDmg || 0) + Math.floor(actor.atk * scale(0.24, 'enemyDmg'));
      ctx.applyDebuff(target, 'healRed', 'gen_v30_stag_seal', 0.34, 2);
    },
    onReceiveDamage(ctx, dmgCtx) {
      const { scale } = ctx;
      if (Number(dmgCtx.incomingDamage || 0) > 0) {
        const cut = Math.min(0.21, scale(0.15, 'selfDr'));
        dmgCtx.incomingDamage = Math.max(1, Math.floor(Number(dmgCtx.incomingDamage) * (1 - cut)));
      }
    },
    onTurnEnd(ctx) {
      const { actor, enemies, scale } = ctx;
      const victim = enemies.find((e) => e && e.currentHp > 0);
      if (!victim) return;
      const dmg = Math.min(Math.floor(actor.atk * 1.05), Math.floor(victim.maxHp * scale(0.07, 'enemyDmg')));
      if (dmg > 0) ctx.dealGenesisDmg(victim, dmg, 'true', 'Thánh Giác Quang Phán');
    },
    onFatalCheck(ctx) {
      const { actor, turnNumber, scale, log } = ctx;
      if ((actor.state?.antiImmortalityTurns || 0) > 0) return null;
      const g = getOrCreateGenesisState(actor);
      if (g.flags.stagSanctuarySaveUsed) return null;
      g.flags.stagSanctuarySaveUsed = true;
      const keepHp = Math.max(1, Math.floor(actor.maxHp * Math.min(0.26, scale(0.22, 'selfHeal'))));
      actor.currentHp = keepHp;
      actor.state.isImmortalTurns = Math.max(actor.state.isImmortalTurns || 0, 1);
      actor.state.immortalGrantedTurn = turnNumber;
      log('Thánh Giác Thủ Hộ (22% HP • 1h Bất Tử)');
      return { survived: true, hp: keepHp, label: 'Thánh Giác Tịnh Thế Bất Tử' };
    },
  },

  // #66 (Gen-2 Kemo 2 — Ám Night Cat Assassin): vinh_da_huyen_mieu_co
  {
    ...V30_GEN2_GENESIS_BY_PET.vinh_da_huyen_mieu_co,
    onBattleStart(ctx) {
      const { actor, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.flags.nineLivesRebirthUsed = false;
      actor.state.earlySpdBonusTurns = Math.max(actor.state.earlySpdBonusTurns || 0, 2);
      actor.state.earlySpdBonusPct = Math.max(actor.state.earlySpdBonusPct || 0, 0.14);
      actor.state.ultDodgeBuffTurns = Math.max(actor.state.ultDodgeBuffTurns || 0, 2);
      actor.state.ultDodgeBuffPct = Math.max(actor.state.ultDodgeBuffPct || 0, 0.16);
      log('Vĩnh Dạ Huyền Miêu Ẩn Ảnh');
    },
    onPreAttack(ctx, hitCtx) {
      const { actor, target, scale } = ctx;
      if (!target) return;
      hitCtx.shieldPiercePct = Math.max(hitCtx.shieldPiercePct || 0, scale(0.24, 'selfStat'));
      const lowBonus = (target.maxHp > 0 && target.currentHp / target.maxHp <= 0.50) ? 1.35 : 1.0;
      hitCtx.bonusTrueDmg = (hitCtx.bonusTrueDmg || 0) + Math.floor(actor.atk * scale(0.26, 'enemyDmg') * lowBonus);
    },
    onReceiveDamage(ctx, dmgCtx) {
      const { actor, scale } = ctx;
      if (Number(dmgCtx.incomingDamage || 0) > 0) {
        const cut = dmgCtx.isCrit ? Math.min(0.26, scale(0.20, 'selfDr')) : Math.min(0.20, scale(0.14, 'selfDr'));
        dmgCtx.incomingDamage = Math.max(1, Math.floor(Number(dmgCtx.incomingDamage) * (1 - cut)));
        if (dmgCtx.isCrit) ctx.heal(actor, actor.maxHp * scale(0.08, 'selfHeal'), 'Cửu Mệnh Nguyệt Ấn');
      }
    },
    onFatalCheck(ctx) {
      const { actor, scale, log } = ctx;
      if ((actor.state?.antiImmortalityTurns || 0) > 0) return null;
      const g = getOrCreateGenesisState(actor);
      if (g.flags.nineLivesRebirthUsed) return null;
      g.flags.nineLivesRebirthUsed = true;
      const revHp = Math.max(1, Math.floor(actor.maxHp * Math.min(0.26, scale(0.22, 'selfHeal'))));
      actor.currentHp = revHp;
      actor.state.guaranteedDodgeHits = Math.max(actor.state.guaranteedDodgeHits || 0, 1);
      log('Cửu Mệnh Nguyệt Ảnh Tái Sinh (22% HP)');
      return { survived: true, hp: revHp, label: 'Cửu Mệnh Nguyệt Ảnh Tái Sinh' };
    },
  },

  // #67 (Gen-2 Kemo 3 — Hư Không Astral Butterfly): hu_khong_ngan_diep_co
  {
    ...V30_GEN2_GENESIS_BY_PET.hu_khong_ngan_diep_co,
    onBattleStart(ctx) {
      const { actor, enemies, scale, log } = ctx;
      ctx.shield(actor, actor.maxHp * scale(0.18, 'selfShield'), 'Ngân Điệp Huyễn Khiên');
      for (const foe of enemies) {
        if (foe && foe.currentHp > 0) {
          ctx.applyDebuff(foe, 'atk', 'gen_v30_mirage_atk_down', 0.16, 2);
        }
      }
      log('Ngân Điệp Đảo Ảnh Khai Kính');
    },
    onTurnStart(ctx) {
      const { actor, enemies, turnNumber, scale, log } = ctx;
      if (turnNumber % 2 === 0) {
        const lmRes = addDomainEnergy(actor, 1);
        if (lmRes.added > 0) log(`+${lmRes.added} Tinh Điệp Linh Mạch`);
        const shielded = enemies.find((e) => e && e.currentHp > 0 && Number(e.shield || 0) > 0 && !isLaw2Superior(e, actor, ctx));
        if (shielded) {
          const stolen = Math.floor(Number(shielded.shield) * Math.min(0.26, scale(0.20, 'enemyDmg')));
          if (stolen > 0) {
            shielded.shield = Math.max(0, Number(shielded.shield) - stolen);
            ctx.shield(actor, stolen, 'Đoạt Khiên Ngân Điệp');
          }
        }
      }
    },
    onPreAttack(ctx, hitCtx) {
      const { actor, scale } = ctx;
      hitCtx.dodgeIgnorePct = Math.max(hitCtx.dodgeIgnorePct || 0, scale(0.24, 'selfStat'));
      hitCtx.shieldPiercePct = Math.max(hitCtx.shieldPiercePct || 0, scale(0.20, 'selfStat'));
      const voidTrue = Math.min(Math.floor(actor.atk * 0.85), Math.floor(getEffectiveCombatSpd(actor) * scale(0.26, 'enemyDmg')));
      hitCtx.bonusTrueDmg = (hitCtx.bonusTrueDmg || 0) + voidTrue;
    },
    onReceiveDamage(ctx, dmgCtx) {
      const { scale } = ctx;
      if (Number(dmgCtx.incomingDamage || 0) > 0) {
        const cut = Math.min(0.18, scale(0.12, 'selfDr'));
        dmgCtx.incomingDamage = Math.max(1, Math.floor(Number(dmgCtx.incomingDamage) * (1 - cut)));
      }
    },
    onTurnEnd(ctx) {
      const { actor, enemies, scale } = ctx;
      const foe = enemies.find((e) => e && e.currentHp > 0);
      if (!foe) return;
      const drain = Math.min(Math.floor(actor.atk * 0.98), Math.floor(foe.maxHp * scale(0.065, 'enemyDmg')));
      if (drain > 0) {
        const res = ctx.dealGenesisDmg(foe, drain, 'true', 'Ngân Điệp Hư Ảnh Phệ Hồn');
        if (res.hpLoss > 0) ctx.heal(actor, Math.floor(res.hpLoss * 0.45), 'Ngân Điệp Hồi Hồn');
      }
    },
  },

  // #68 (Gen-2 Kemo 4 — Hỗn Độn Primordial Dragon): hon_don_thai_co_long_co
  {
    ...V30_GEN2_GENESIS_BY_PET.hon_don_thai_co_long_co,
    onBattleStart(ctx) {
      const { actor, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.flags.dragonVeinRebirthUsed = false;
      g.reflectResistBonus = Math.max(g.reflectResistBonus, scale(0.20, 'selfDr'));
      ctx.shield(actor, actor.maxHp * scale(0.18, 'selfShield'), 'Thái Cổ Long Lân Khiên');
      log('Hỗn Độn Long Mạch Thức Tỉnh');
    },
    onPreAttack(ctx, hitCtx) {
      const { actor, target, scale } = ctx;
      hitCtx.defPiercePct = Math.max(hitCtx.defPiercePct || 0, scale(0.22, 'selfStat'));
      hitCtx.bonusTrueDmg = (hitCtx.bonusTrueDmg || 0) + Math.floor(actor.atk * scale(0.24, 'enemyDmg'));
      if (target && Number(target.shield || 0) > 0 && !isLaw2Superior(target, actor, ctx)) {
        const erode = Math.floor(Number(target.shield) * Math.min(0.24, scale(0.18, 'enemyDmg')));
        if (erode > 0) target.shield = Math.max(0, Number(target.shield) - erode);
      }
    },
    onReceiveDamage(ctx, dmgCtx) {
      const { scale } = ctx;
      if (Number(dmgCtx.incomingDamage || 0) > 0) {
        const cut = Math.min(0.18, scale(0.12, 'selfDr'));
        dmgCtx.incomingDamage = Math.max(1, Math.floor(Number(dmgCtx.incomingDamage) * (1 - cut)));
      }
    },
    onTurnEnd(ctx) {
      const { actor, enemies, scale } = ctx;
      ctx.heal(actor, actor.maxHp * scale(0.07, 'selfHeal'), 'Hỗn Độn Long Mạch Hồi Phục');
      const foe = enemies.find((e) => e && e.currentHp > 0);
      if (foe) {
        const roar = Math.min(Math.floor(actor.atk * 1.00), Math.floor(foe.maxHp * scale(0.06, 'enemyDmg')));
        if (roar > 0) ctx.dealGenesisDmg(foe, roar, 'true', 'Thái Cổ Long Uy Chấn');
      }
    },
    onFatalCheck(ctx) {
      const { actor, scale, log } = ctx;
      if ((actor.state?.antiImmortalityTurns || 0) > 0) return null;
      const g = getOrCreateGenesisState(actor);
      if (g.flags.dragonVeinRebirthUsed) return null;
      g.flags.dragonVeinRebirthUsed = true;
      const revHp = Math.max(1, Math.floor(actor.maxHp * Math.min(0.26, scale(0.22, 'selfHeal'))));
      actor.currentHp = revHp;
      ctx.shield(actor, actor.maxHp * scale(0.16, 'selfShield'), 'Thái Cổ Long Mạch Khiên');
      log('Thái Cổ Long Mạch Tái Sinh (22% HP)');
      return { survived: true, hp: revHp, label: 'Thái Cổ Long Mạch Tái Sinh' };
    },
  },

  // #69 (Gen-2 Kemo 5 — Lôi Thunder Falcon): cuu_thien_loi_ung_co
  {
    ...V30_GEN2_GENESIS_BY_PET.cuu_thien_loi_ung_co,
    onBattleStart(ctx) {
      const { actor, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.flags.falconRebirthUsed = false;
      actor.state.earlySpdBonusTurns = Math.max(actor.state.earlySpdBonusTurns || 0, 2);
      actor.state.earlySpdBonusPct = Math.max(actor.state.earlySpdBonusPct || 0, 0.16);
      ctx.shield(actor, actor.maxHp * scale(0.16, 'selfShield'), 'Phong Lôi Ưng Dực Khiên');
      log('Cửu Thiên Lôi Ưng Phong Lôi Tiên Chế');
    },
    onPreAttack(ctx, hitCtx) {
      const { actor, target, scale } = ctx;
      if (!target) return;
      hitCtx.defPiercePct = Math.max(hitCtx.defPiercePct || 0, scale(0.24, 'selfStat'));
      const effSpd = getEffectiveCombatSpd(actor);
      const spdLead = Math.max(0, effSpd - getEffectiveCombatSpd(target));
      const rawBolt = Math.max(Math.floor(effSpd * scale(0.20, 'enemyDmg')), Math.floor(spdLead * scale(0.30, 'enemyDmg')));
      const boltTrue = Math.min(Math.floor(actor.atk * 0.80), rawBolt);
      hitCtx.bonusTrueDmg = (hitCtx.bonusTrueDmg || 0) + boltTrue;
    },
    onTurnEnd(ctx) {
      const { actor, enemies, scale } = ctx;
      const effSpd = getEffectiveCombatSpd(actor);
      const targets = enemies.filter((e) => e && e.currentHp > 0).slice(0, 2);
      for (const foe of targets) {
        const gale = Math.min(Math.floor(actor.atk * 0.95), Math.floor(effSpd * scale(0.32, 'enemyDmg')));
        if (gale > 0) ctx.dealGenesisDmg(foe, gale, 'true', 'Lôi Dực Xung Kích');
      }
    },
    onFatalCheck(ctx) {
      const { actor, scale, log } = ctx;
      if ((actor.state?.antiImmortalityTurns || 0) > 0) return null;
      const g = getOrCreateGenesisState(actor);
      if (g.flags.falconRebirthUsed) return null;
      g.flags.falconRebirthUsed = true;
      const revHp = Math.max(1, Math.floor(actor.maxHp * Math.min(0.24, scale(0.20, 'selfHeal'))));
      actor.currentHp = revHp;
      log('Lôi Dực Phục Sinh (20% HP)');
      return { survived: true, hp: revHp, label: 'Cửu Thiên Lôi Dực Phục Sinh' };
    },
  },

  // -----------------------------------------------------------------------
  // #70..#74: SuMi Ver 3.0 — 5 Tộc Vampire Mắt Đỏ Phát Quang (Huyết Vực Cứu Cực)
  // -----------------------------------------------------------------------

  // #70 (Vampire 1 — Hỗn Độn Progenitor Sovereign): huyet_to_nu_so_vampire
  {
    ...V30_VAMPIRE_GENESIS_BY_PET.huyet_to_nu_so_vampire,
    onBattleStart(ctx) {
      const { actor, enemies, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.flags.nuSoBloodCocoonUsed = false;
      ctx.shield(actor, actor.maxHp * scale(0.16, 'selfShield'), 'Chân Tổ Huyết Màn');
      for (const foe of enemies) {
        if (foe && foe.currentHp > 0 && !isLaw2Superior(foe, actor, ctx)) {
          ctx.applyDebuff(foe, 'healRed', 'gen_v30_nuso_healred', 0.42, 3);
        }
      }
      log('Chân Tổ Huyết Hải Nguyên Sơ Khai Ấn');
    },
    onPreAttack(ctx, hitCtx) {
      const { actor, target, scale } = ctx;
      if (!target) return;
      hitCtx.defPiercePct = Math.max(hitCtx.defPiercePct || 0, scale(0.18, 'selfStat'));
      hitCtx.shieldPiercePct = Math.max(hitCtx.shieldPiercePct || 0, scale(0.15, 'selfStat'));
      hitCtx.bonusTrueDmg = (hitCtx.bonusTrueDmg || 0) + Math.floor(actor.atk * scale(0.18, 'enemyDmg'));
      if (actor.state?.vampModeShock && !isLaw2Superior(target, actor, ctx)) {
        hitCtx.dmgMult = Number(hitCtx.dmgMult || 1) * 1.07;
      }
    },
    onTurnEnd(ctx) {
      const { actor, enemies, scale } = ctx;
      runVampireBloodTaxTurnEnd(ctx, { taxScale: 1.08, taxLabel: 'Chân Tổ Huyết Thuế Phệ Dưỡng' });
      const living = enemies.filter((e) => e && e.currentHp > 0 && !isLaw2Superior(e, actor, ctx));
      for (const foe of living.slice(0, 2)) {
        const pulse = Math.min(Math.floor(actor.atk * 0.85), Math.floor(foe.maxHp * scale(0.042, 'enemyDmg')));
        if (pulse > 0) {
          const res = ctx.dealGenesisDmg(foe, pulse, 'true', 'Huyết Hải Chân Tổ Hút Mệnh');
          if (res.hpLoss > 0) ctx.heal(actor, Math.floor(res.hpLoss * 0.35), 'Chân Tổ Huyết Dưỡng');
        }
      }
    },
    onFatalCheck(ctx) {
      const { actor, scale, log } = ctx;
      if ((actor.state?.antiImmortalityTurns || 0) > 0) return null;
      const g = getOrCreateGenesisState(actor);
      if (g.flags.nuSoBloodCocoonUsed) return null;
      g.flags.nuSoBloodCocoonUsed = true;
      const revHp = Math.max(1, Math.floor(actor.maxHp * Math.min(0.20, scale(0.16, 'selfHeal'))));
      actor.currentHp = revHp;
      log('Chân Tổ Huyết Kén Tái Sinh');
      return { survived: true, hp: revHp, label: 'Chân Tổ Huyết Kén Tái Sinh' };
    },
  },

  // #71 (Vampire 2 — Ám Eternal Night Countess): huyet_nguyet_ba_tuoc_vampire
  {
    ...V30_VAMPIRE_GENESIS_BY_PET.huyet_nguyet_ba_tuoc_vampire,
    onBattleStart(ctx) {
      const { actor, enemies, scale, log } = ctx;
      const g = getOrCreateGenesisState(actor);
      g.flags.baTuocBatMistUsed = false;
      actor.state.earlySpdBonusTurns = Math.max(actor.state.earlySpdBonusTurns || 0, 2);
      actor.state.earlySpdBonusPct = Math.max(actor.state.earlySpdBonusPct || 0, 0.16);
      ctx.shield(actor, actor.maxHp * scale(0.18, 'selfShield'), 'Vĩnh Dạ Huyết Nguyệt Màn');
      for (const foe of enemies) {
        if (foe && foe.currentHp > 0 && !isLaw2Superior(foe, actor, ctx)) {
          ctx.applyDebuff(foe, 'healRed', 'gen_v30_batuoc_healred', 0.36, 3);
        }
      }
      log('Vĩnh Dạ Huyết Nguyệt Khai Màn');
    },
    onPreAttack(ctx, hitCtx) {
      const { actor, target, scale } = ctx;
      if (!target) return;
      const hpRatio = target.maxHp > 0 ? (target.currentHp / target.maxHp) : 1;
      if (hpRatio < 0.65) {
        hitCtx.dmgMult = Number(hitCtx.dmgMult || 1) * (1 + scale(0.20, 'selfStat'));
      }
      hitCtx.bonusTrueDmg = (hitCtx.bonusTrueDmg || 0) + Math.floor(actor.atk * scale(0.22, 'enemyDmg'));
    },
    onTurnEnd(ctx) {
      const { actor, enemies, scale } = ctx;
      runVampireBloodTaxTurnEnd(ctx, { taxScale: 1.04, taxLabel: 'Vĩnh Dạ Huyết Thuế Phệ Dưỡng' });
      const foe = enemies.find((e) => e && e.currentHp > 0 && !isLaw2Superior(e, actor, ctx));
      if (!foe) return;
      const missingHp = Math.max(0, foe.maxHp - foe.currentHp);
      const reap = Math.min(Math.floor(actor.atk * 1.05), Math.floor(missingHp * scale(0.10, 'enemyDmg') + foe.maxHp * scale(0.035, 'enemyDmg')));
      if (reap > 0) {
        const res = ctx.dealGenesisDmg(foe, reap, 'true', 'Huyết Nguyệt Đoạt Hồn');
        if (res.hpLoss > 0) ctx.heal(actor, Math.floor(res.hpLoss * 0.45), 'Huyết Nguyệt Hấp Tinh');
      }
    },
    onFatalCheck(ctx) {
      const { actor, scale, log } = ctx;
      if ((actor.state?.antiImmortalityTurns || 0) > 0) return null;
      const g = getOrCreateGenesisState(actor);
      if (g.flags.baTuocBatMistUsed) return null;
      g.flags.baTuocBatMistUsed = true;
      const revHp = Math.max(1, Math.floor(actor.maxHp * Math.min(0.24, scale(0.20, 'selfHeal'))));
      actor.currentHp = revHp;
      log('Vĩnh Dạ Hóa Dơi Tái Sinh');
      return { survived: true, hp: revHp, label: 'Vĩnh Dạ Hóa Dơi Tái Sinh' };
    },
  },

  // #72 (Vampire 3 — Lôi Silver-Blood Vein-Sever Sovereign): ngan_huyet_thanh_vuong_vampire
  {
    ...V30_VAMPIRE_GENESIS_BY_PET.ngan_huyet_thanh_vuong_vampire,
    onBattleStart(ctx) {
      const { actor, enemies, scale, log } = ctx;
      actor.state.earlySpdBonusTurns = Math.max(actor.state.earlySpdBonusTurns || 0, 2);
      actor.state.earlySpdBonusPct = Math.max(actor.state.earlySpdBonusPct || 0, 0.14);
      ctx.shield(actor, actor.maxHp * scale(0.16, 'selfShield'), 'Ngân Huyết Kiếm Hộ');
      for (const foe of enemies) {
        if (foe && foe.currentHp > 0 && !isLaw2Superior(foe, actor, ctx)) {
          ctx.applyDebuff(foe, 'def', 'gen_v30_thanhvuong_def', 0.16, 2);
        }
      }
      log('Đoạn Mạch Ngân Huyết Khai Kiếm');
    },
    onPreAttack(ctx, hitCtx) {
      const { actor, target, scale } = ctx;
      if (!target) return;
      hitCtx.defPiercePct = Math.max(hitCtx.defPiercePct || 0, scale(0.26, 'selfStat'));
      hitCtx.dodgeIgnorePct = Math.max(hitCtx.dodgeIgnorePct || 0, scale(0.22, 'selfStat'));
      const spdBonus = getEffectiveCombatSpd(actor) > getEffectiveCombatSpd(target) ? 0.24 : 0.18;
      hitCtx.bonusTrueDmg = (hitCtx.bonusTrueDmg || 0) + Math.floor(actor.atk * scale(spdBonus, 'enemyDmg'));
    },
    onTurnEnd(ctx) {
      const { actor, enemies, scale } = ctx;
      runVampireBloodTaxTurnEnd(ctx, { taxScale: 1.02, taxLabel: 'Đoạn Mạch Huyết Thuế Phệ Dưỡng' });
      const effSpd = getEffectiveCombatSpd(actor);
      const foe = enemies.find((e) => e && e.currentHp > 0 && !isLaw2Superior(e, actor, ctx));
      if (!foe) return;
      const sever = Math.min(Math.floor(actor.atk * 0.98), Math.floor(effSpd * scale(0.28, 'enemyDmg')));
      if (sever > 0) ctx.dealGenesisDmg(foe, sever, 'true', 'Ngân Huyết Lôi Kiếm Đoạn Mạch');
    },
  },

  // #73 (Vampire 4 — Hỏa Crimson Blood Array Princess): xich_hong_cong_chua_vampire
  {
    ...V30_VAMPIRE_GENESIS_BY_PET.xich_hong_cong_chua_vampire,
    onBattleStart(ctx) {
      const { actor, enemies, scale, log } = ctx;
      ctx.shield(actor, actor.maxHp * scale(0.18, 'selfShield'), 'Tinh Huyết Tam Hoàn Khiên');
      for (const foe of enemies) {
        if (foe && foe.currentHp > 0 && !isLaw2Superior(foe, actor, ctx)) {
          ctx.applyBurn(foe, 'gen_v30_congchua_burn', { pct: 0.055, turns: 3, mode: 'max', ignoresShield: true, label: 'Tinh Huyết Thánh Viêm' });
        }
      }
      log('Tinh Huyết Tam Hoàn Khai Trận');
    },
    onPreAttack(ctx, hitCtx) {
      const { actor, target, scale } = ctx;
      if (!target) return;
      hitCtx.ignoreEnemyDmgRedPct = Math.max(hitCtx.ignoreEnemyDmgRedPct || 0, scale(0.18, 'selfStat'));
      if (Number(target.state?.burnTurns || 0) > 0) {
        const burst = Math.min(Math.floor(actor.atk * 0.95), Math.floor(target.maxHp * scale(0.06, 'enemyDmg')));
        hitCtx.bonusTrueDmg = (hitCtx.bonusTrueDmg || 0) + burst;
      }
    },
    onTurnEnd(ctx) {
      const { actor, enemies, scale } = ctx;
      runVampireBloodTaxTurnEnd(ctx, { taxScale: 1.04, taxLabel: 'Tinh Huyết Huyết Thuế Phệ Dưỡng' });
      const burning = enemies.find((e) => e && e.currentHp > 0 && !isLaw2Superior(e, actor, ctx));
      if (!burning) return;
      const drain = Math.min(Math.floor(actor.atk * 0.85), Math.floor(burning.maxHp * scale(0.042, 'enemyDmg')));
      const res = ctx.dealGenesisDmg(burning, drain, 'true', 'Tinh Huyết Thánh Trận Hấp Viêm');
      if (res.hpLoss > 0) {
        ctx.heal(actor, Math.floor(res.hpLoss * 0.35), 'Tinh Huyết Tái Nhiên');
        ctx.shield(actor, Math.floor(res.hpLoss * 0.25), 'Tinh Huyết Hộ Trận');
      }
    },
  },

  // #74 (Vampire 5 — Hư Không Spider-Lily Phantom Maiden): u_huyet_co_nuong_vampire
  {
    ...V30_VAMPIRE_GENESIS_BY_PET.u_huyet_co_nuong_vampire,
    mirrorEnemyFactor: 0.17,
    mirrorSelfFactor: 0.37,
    onBattleStart(ctx) {
      const { actor, enemies, scale, log } = ctx;
      ctx.shield(actor, actor.maxHp * scale(0.17, 'selfShield'), 'Bỉ Ngạn Huyết Hoa Màn');
      for (const foe of enemies) {
        if (foe && foe.currentHp > 0 && !isLaw2Superior(foe, actor, ctx)) {
          ctx.applyDebuff(foe, 'enemyAcc', 'gen_v30_conuong_acc', 0.14, 2);
          ctx.applyPoison(foe, 'gen_v30_conuong_poison', { pct: 0.05, turns: 3, ignoresShield: true, label: 'Bỉ Ngạn Huyết Độc' });
        }
      }
      log('Bỉ Ngạn Huyễn Huyết Khai Mộng');
    },
    onPreAttack(ctx, hitCtx) {
      const { actor, target, scale } = ctx;
      if (!target) return;
      const isDebuffed = Boolean(target.state?.poisonActive || target.state?.burnTurns > 0 || target.state?.healReductionTurns > 0);
      if (isDebuffed) {
        hitCtx.dmgMult = Number(hitCtx.dmgMult || 1) * (1 + scale(0.16, 'selfStat'));
      }
      hitCtx.bonusTrueDmg = (hitCtx.bonusTrueDmg || 0) + Math.floor(actor.atk * scale(0.20, 'enemyDmg'));
    },
    onPostDamage(ctx, postCtx) {
      const { actor, target, scale } = ctx;
      if (!postCtx?.isDefenderCounterCheck || !target || target.currentHp <= 0) return;
      if (isLaw2Superior(target, actor, ctx)) return;
      const mist = Math.min(Math.floor(actor.atk * 0.85), Math.floor(actor.atk * scale(0.22, 'enemyDmg')));
      if (mist > 0) ctx.dealGenesisDmg(target, mist, 'true', 'Bỉ Ngạn Huyết Vụ Phản Kích');
    },
    onTurnEnd(ctx) {
      const { actor, enemies, scale } = ctx;
      runVampireBloodTaxTurnEnd(ctx, { taxScale: 1.00, taxLabel: 'Bỉ Ngạn Huyết Thuế Phệ Dưỡng' });
      const foe = enemies.find((e) => e && e.currentHp > 0 && !isLaw2Superior(e, actor, ctx));
      if (!foe) return;
      const miasma = Math.min(Math.floor(actor.atk * 0.90), Math.floor(foe.maxHp * scale(0.05, 'enemyDmg')));
      if (miasma > 0) {
        const res = ctx.dealGenesisDmg(foe, miasma, 'true', 'Bỉ Ngạn Phệ Hồn Sương');
        if (res.hpLoss > 0) ctx.heal(actor, Math.floor(res.hpLoss * 0.45), 'Huyết Hoa Hồi Hồn');
      }
    },
  },
];

export const GENESIS_SKILL_REGISTRY = Object.freeze(
  Object.fromEntries(RAW_GENESIS_SKILLS.map((s) => [s.petType, Object.freeze(s)])),
);

export const GENESIS_SKILL_BY_ID = Object.freeze(
  Object.fromEntries(RAW_GENESIS_SKILLS.map((s) => [s.genesisId, Object.freeze(s)])),
);

export function resolveCombatantGenesisSkills(combatant, opts = {}) {
  if (!combatant || !isCombatantGenesisSkillUnlocked(combatant)) return [];
  const pt = String(combatant.petType || combatant.pet?.pet_type || '').trim();
  const explicitId = combatant.genesisSkillId ? String(combatant.genesisSkillId).trim() : '';
  const found = (explicitId && GENESIS_SKILL_BY_ID[explicitId]) || GENESIS_SKILL_REGISTRY[pt] || null;
  if (!found) return [];
  const g = combatant.state?.genesis;
  if (!opts?.ignoreTeamSuppression && g?.initialized && Array.isArray(g.skillIds)) {
    return g.skillIds.includes(found.genesisId) ? [found] : [];
  }
  return [found];
}

export function getGenesisSkillMeta(combatant) {
  const list = resolveCombatantGenesisSkills(combatant);
  if (list.length === 0) return null;
  const s = list[0];
  return {
    id: s.genesisId,
    name: s.name,
    desc: s.desc,
    mechanicTag: s.mechanicTag,
  };
}

export function getGenesisFirstStrikeTier(unit, turnNumber = 1) {
  const skills = resolveCombatantGenesisSkills(unit);
  let best = 0;
  const t = Number(turnNumber || 1);
  for (let i = 0; i < skills.length; i += 1) {
    const sk = skills[i];
    if (sk.petType === 'kinh_loi_tu_yen_co' && t > 2) continue;
    const p = Number(sk.firstStrikePriority || 0);
    if (p > best) best = p;
  }
  return best;
}

export function hasGenesisActiveUnit(units, opts = {}) {
  const list = Array.isArray(units) ? units : [units];
  return list.some((u) => u && u.currentHp > 0 && getTierRank(u) >= TIER_RANK.hon_nguyen && !isGenesisExemptUnit(u, opts));
}

// =========================================================================
// LIFECYCLE INITIALIZATION & 7 HOOK DISPATCHERS
// =========================================================================
export function initGenesisBattleState(sideA = [], sideB = [], opts = {}) {
  const unitsA = Array.isArray(sideA) ? sideA : [sideA];
  const unitsB = Array.isArray(sideB) ? sideB : [sideB];
  const exemptBattle = Boolean(
    opts?.dungeonRules
    || opts?.mode === 'dungeon'
    || unitsA.some((u) => isGenesisExemptUnit(u, opts))
    || unitsB.some((u) => isGenesisExemptUnit(u, opts)),
  );
  const maxRankA = unitsA.reduce((m, u) => Math.max(m, getTierRank(u)), 0);
  const maxRankB = unitsB.reduce((m, u) => Math.max(m, getTierRank(u)), 0);

  for (const [list, oppMax, oppList] of [[unitsA, maxRankB, unitsB], [unitsB, maxRankA, unitsA]]) {
    const seenSideSkillIds = new Set();
    for (const u of list) {
      if (!u) continue;
      const g = getOrCreateGenesisState(u);
      const rank = getTierRank(u);
      const rawSkills = resolveCombatantGenesisSkills(u, { ignoreTeamSuppression: true });
      const activeSkills = [];
      const suppressedDuplicateSkillIds = [];
      for (const sk of rawSkills) {
        if (seenSideSkillIds.has(sk.genesisId)) {
          suppressedDuplicateSkillIds.push(sk.genesisId);
        } else {
          seenSideSkillIds.add(sk.genesisId);
          activeSkills.push(sk);
        }
      }
      g.initialized = true;
      g.tierRank = rank;
      g.isGenesis = rank === 5;
      g.isSupreme = rank === 6;
      g.skillIds = activeSkills.map((s) => s.genesisId);
      g.suppressedDuplicateSkillIds = suppressedDuplicateSkillIds;
      g.entryHp = Math.max(1, Number(u.currentHp || u.maxHp || 1));
      g.baseMaxHp = Math.max(1, Number(u.maxHp || 1));
      g.mode = opts?.mode || null;
      g.exemptMode = exemptBattle;
      g.opposingMaxRank = oppMax;
      g.hasEnemyPeerOrHigher = !exemptBattle && oppMax >= 5;
      g.hasLivingEnemyLaw2 = !exemptBattle && oppList.some((e) => e && e.currentHp > 0 && getTierRank(e) >= 5 && getTierRank(e) > rank);
      _oppTeamMap.set(u, oppList);
      ensureTurnLossTracker(u, 1);
    }
  }
}

export const initTeamGenesis = initGenesisBattleState;
export const initBattleGenesis = initGenesisBattleState;

export function triggerGenesisBattleStart(sideA = [], sideB = [], rng = Math.random, opts = {}) {
  const unitsA = Array.isArray(sideA) ? sideA : [sideA];
  const unitsB = Array.isArray(sideB) ? sideB : [sideB];
  const fastMode = Boolean(opts?.fastMode);
  const events = [];
  const exempt = isGenesisExemptBattle(unitsA[0], unitsB[0], opts)
    || unitsA.some((u) => isGenesisExemptUnit(u, opts))
    || unitsB.some((u) => isGenesisExemptUnit(u, opts));

  const maxA = unitsA.reduce((m, u) => Math.max(m, getTierRank(u)), 0);
  const maxB = unitsB.reduce((m, u) => Math.max(m, getTierRank(u)), 0);
  const icon = tierEmoji('hon_nguyen', em('su_realm_star'));

  if (!fastMode && !exempt && (maxA >= 5 || maxB >= 5)) {
    if (maxA >= 5 && maxB >= 5) {
      events.push({
        actor: unitsA[0]?.id,
        action: 'genesis_law',
        skill: `${icon} **[Luật Hồn Nguyên — Đồng Cấp]** Kỹ năng đối kháng địch 10%–20% • Tự cường hóa 30%–40%`,
      });
    } else {
      const supUnit = maxA >= 5 ? unitsA.find((u) => getTierRank(u) >= 5) : unitsB.find((u) => getTierRank(u) >= 5);
      events.push({
        actor: supUnit?.id,
        action: 'genesis_law',
        skill: `${icon} **[Đạo Uy Hồn Nguyên]** ${supUnit?.petName || supUnit?.name} áp chế cảnh giới thấp hơn`,
      });
    }
  }

  for (const [allies, enemies] of [[unitsA, unitsB], [unitsB, unitsA]]) {
    for (const actor of allies) {
      if (!actor || actor.currentHp <= 0) continue;
      const suppressedDups = actor.state?.genesis?.suppressedDuplicateSkillIds || [];
      if (!fastMode && suppressedDups.length > 0) {
        events.push({
          actor: actor.id,
          action: 'genesis_guard',
          skill: `${icon} **[Chống Cộng Dồn Hồn Nguyên]** ${actor.petName || actor.name} không kích hoạt trùng kỹ năng đội (${suppressedDups.join(', ')})`,
        });
      }
      const skills = resolveCombatantGenesisSkills(actor);
      const target = enemies.find((e) => e && e.currentHp > 0) || enemies[0] || null;
      for (const skill of skills) {
        if (typeof skill.onBattleStart !== 'function') continue;
        const tags = fastMode ? null : [];
        const ctx = buildSkillCtx({
          actor,
          target,
          allies,
          enemies,
          rng,
          turnNumber: 0,
          fastMode,
          mode: opts.mode,
          dungeonRules: opts.dungeonRules,
          skill,
          tags,
        });
        skill.onBattleStart(ctx);
        if (!fastMode && tags.length > 0) {
          events.push({
            actor: actor.id,
            action: 'genesis_start',
            skill: `${icon} **[${skill.name}]** ${tags.join(' • ')}`,
          });
        }
      }

      // Stage-3 Signature Relic Bespoke 3-Axis Genesis (Đỉnh Cao Hồn Nguyên)
      const sigGens = getCombatantSignatureGenesisList(actor);
      if (sigGens.length > 0) {
        const gSt = getOrCreateGenesisState(actor);
        gSt.signatureGenesisIds = sigGens.map((sg) => sg.id);
        const sigIcon = tierEmoji('cuu_cuc', icon);
        if (!fastMode) {
          const names = sigGens.map((sg) => sg.name).join(' • ');
          const syncTag = actor.signatureSetBonus?.synchronizedAll3 ? ' [Đồng Kích 3/3 Cứu Cực]' : '';
          events.push({
            actor: actor.id,
            action: 'genesis_start',
            skill: `${sigIcon} **[Thần Kỹ Trấn Bảo Dạng 3${syncTag}]** ${names}`,
          });
        }
      }
    }
  }

  return events;
}

const STUNNED_PASSIVE_TICK_PETS = new Set([
  'cuu_tran_ngoc_quy_co',
  'ngan_ha_tinh_kinh_co',
  'u_lam_hai_mau_co',
  'hong_mong_dao_lien_co',
  'hoang_thien_ky_lan_quan',
  'thien_quang_huyen_diep_tien',
  'lac_anh_dao_linh_tien',
  'thuong_hai_long_nu',
  'hong_lien_cam_ly_tien',
  'thai_at_bach_trach_co',
  'thuong_minh_giao_nhan_co',
  'vinh_da_huyet_tinh_elf',
  'hu_vo_doan_tuyet_elf',
  'thai_thuc_doa_quang_elf',
  'hoang_tuyen_bi_ngan_elf',
]);

export function triggerGenesisTurnStart(actor, target, rng = Math.random, turnNumber = 1, opts = {}) {
  const fastMode = Boolean(opts?.fastMode);
  const onlyPassiveTicks = Boolean(opts?.onlyPassiveTicks);
  const events = [];
  if (!actor || actor.currentHp <= 0) return { events, skipTurn: false };

  const g = getOrCreateGenesisState(actor);
  const tNum = Number(turnNumber || actor.state?.turnCount || 1);
  if ((g.cleanseWardTurns || 0) > 0 && tNum > (g.cleanseWardGrantedTurn ?? -1)) {
    g.cleanseWardTurns -= 1;
  }
  if ((g.soulSeveredTurns || 0) > 0) g.soulSeveredTurns -= 1;

  const allies = opts.allies || [actor];
  const enemies = opts.enemies || (target ? [target] : []);
  const exempt = isGenesisExemptBattle(actor, target, opts);
  const hasOppLaw2 = !exempt && enemies.some((e) => e && e.currentHp > 0 && isLaw2Superior(e, actor, opts));

  if (hasOppLaw2) {
    const st = getGenesisLawStage(turnNumber);
    g.lowerHealMult = st === 2 ? 0.50 : (st === 3 ? 0.15 : (st >= 4 ? 0 : 1));
    g.lowerShieldMult = st === 2 ? 0.50 : (st >= 3 ? 0 : 1);
  } else {
    g.lowerHealMult = 1;
    g.lowerShieldMult = 1;
  }

  const skills = resolveCombatantGenesisSkills(actor);
  const sigGens = getCombatantSignatureGenesisList(actor);
  if (skills.length === 0 && sigGens.length === 0) return { events, skipTurn: false };

  const icon = tierEmoji('hon_nguyen', em('su_realm_star'));
  for (const skill of skills) {
    if (typeof skill.onTurnStart !== 'function') continue;
    if (onlyPassiveTicks && !STUNNED_PASSIVE_TICK_PETS.has(skill.petType)) continue;
    const tags = fastMode ? null : [];
    const ctx = buildSkillCtx({
      actor,
      target,
      allies,
      enemies,
      rng,
      turnNumber,
      fastMode,
      mode: opts.mode,
      dungeonRules: opts.dungeonRules,
      skill,
      tags,
    });
    skill.onTurnStart(ctx);
    if (!fastMode && tags.length > 0) {
      events.push({
        actor: actor.id,
        action: 'genesis_turn_start',
        skill: `${icon} **[${skill.name}]** ${tags.join(' • ')}`,
      });
    }
  }

  if (sigGens.length > 0 && !onlyPassiveTicks && actor.currentHp > 0) {
    const sigIcon = tierEmoji('cuu_cuc', icon);
    const peerDamp = (!exempt && g.hasEnemyPeerOrHigher) ? 0.35 : 1.0;
    for (const sg of sigGens) {
      const p = sg.params || {};
      const tags = fastMode ? null : [];
      if (sg.axis === 'sanctuary') {
        if (Number(p.turnShieldPct || 0) > 0) {
          const sh = addShield(actor, Math.floor(actor.maxHp * Number(p.turnShieldPct) * peerDamp * (g.lowerShieldMult ?? 1)));
          if (sh > 0 && tags) tags.push(`Khiên Trấn +${sh.toLocaleString('vi-VN')}`);
        }
        if (Number(p.turnHealPct || 0) > 0) {
          const hl = applyHeal(actor, Math.floor(actor.maxHp * Number(p.turnHealPct) * peerDamp * (g.lowerHealMult ?? 1)));
          if (hl > 0 && tags) tags.push(`Hồi Trấn +${hl.toLocaleString('vi-VN')} HP`);
        }
      } else if (sg.axis === 'cadence') {
        if (Number(p.veinEvery2Turns || 0) > 0 && tNum % 2 === 0) {
          const lmRes = addDomainEnergy(actor, p.veinEvery2Turns);
          if (tags && lmRes.added > 0) tags.push(`+${lmRes.added} Linh Mạch`);
        }
        if (Number(p.ultCdReduce || 0) > 0 && tNum % 3 === 0 && actor.state?.ultimate?.cooldown > 0) {
          actor.state.ultimate.cooldown = Math.max(0, actor.state.ultimate.cooldown - Number(p.ultCdReduce));
          if (tags) tags.push(`-${p.ultCdReduce}h CD Tuyệt Kỹ`);
        }
        if (Number(p.spdPulsePct || 0) > 0 && !g.flags[`sigSpdApplied_${sg.id}`]) {
          const addSpd = Math.floor(Number(actor.baseSpd || actor.spd || 100) * Number(p.spdPulsePct) * peerDamp);
          if (addSpd > 0) {
            actor.spd = Number(actor.spd || 0) + addSpd;
            g.flags[`sigSpdApplied_${sg.id}`] = true;
            if (tags) tags.push(`+${Math.round(Number(p.spdPulsePct) * peerDamp * 100)}% SPD Trấn`);
          }
        }
      }
      if (!fastMode && tags && tags.length > 0) {
        events.push({
          actor: actor.id,
          action: 'genesis_turn_start',
          skill: `${sigIcon} **[${sg.name}]** ${tags.join(' • ')}`,
        });
      }
    }
  }

  return { events, skipTurn: false };
}

export function triggerGenesisPreAttack(actor, target, hitCtx = {}, rng = Math.random, opts = {}) {
  const fastMode = Boolean(opts?.fastMode);
  const notes = fastMode ? null : [];
  if (!actor || !target) return hitCtx;

  const turnNumber = Number(opts?.turnNumber || actor.state?.turnCount || 1);
  const lawSup = getLaw2OffensiveSuppression(actor, target, turnNumber, opts);
  if (lawSup.isLaw2Superior) {
    hitCtx.law2Stage = lawSup.stage;
    hitCtx.lawPen = Math.max(hitCtx.lawPen || 0, lawSup.lawPen);
    if (lawSup.ignoreDodge) hitCtx.forcedDodgeIgnore = true;
    if (lawSup.bypassGuaranteedDodge) hitCtx.bypassGuaranteedDodge = true;
    if (lawSup.ignoreDmgRed) hitCtx.ignoreEnemyDmgRedPct = Math.max(hitCtx.ignoreEnemyDmgRedPct || 0, 1.0);
    if (lawSup.shieldPiercePct > 0) hitCtx.shieldPiercePct = Math.max(hitCtx.shieldPiercePct || 0, lawSup.shieldPiercePct);
  }

  const skills = resolveCombatantGenesisSkills(actor);
  for (const skill of skills) {
    if (typeof skill.onPreAttack !== 'function') continue;
    const ctx = buildSkillCtx({
      actor,
      target,
      allies: opts.allies || [actor],
      enemies: opts.enemies || [target],
      rng,
      turnNumber,
      fastMode,
      mode: opts.mode,
      dungeonRules: opts.dungeonRules,
      skill,
      tags: notes,
    });
    skill.onPreAttack(ctx, hitCtx);
  }

  // Stage-3 Signature Weapon Axis (Offensive / Execution Law Mutation)
  const sigWeaponGens = getCombatantSignatureGenesisList(actor).filter((sg) => sg.axis === 'offensive');
  if (sigWeaponGens.length > 0) {
    const exempt = isGenesisExemptBattle(actor, target, opts);
    const isPeer = !exempt && getTierRank(target) >= 5;
    const offDamp = isPeer ? 0.18 : 1.0;
    for (const sg of sigWeaponGens) {
      const p = sg.params || {};
      if (Number(p.shieldErodePct || 0) > 0 && Number(target.shield || 0) > 0) {
        const cut = Math.floor(Number(target.shield) * Number(p.shieldErodePct) * offDamp);
        if (cut > 0) target.shield = Math.max(0, Number(target.shield) - cut);
      }
      if (Number(p.dmgMult || 0) > 0) {
        const allowBonus = !p.lowHpThreshold || (target.maxHp > 0 && (target.currentHp / target.maxHp) <= Number(p.lowHpThreshold));
        if (allowBonus) {
          const boost = Number(p.dmgMult) * (isPeer ? 0.35 : 1.0);
          hitCtx.dmgMult = Number(hitCtx.dmgMult || 1.0) * (1 + boost);
          if (notes) notes.push(`${sg.name} (+${Math.round(boost * 100)}% ST)`);
        }
      }
      if (Number(p.trueAtkPct || 0) > 0) {
        const bonusTrue = Math.floor(Number(actor.atk || 0) * Number(p.trueAtkPct) * offDamp);
        if (bonusTrue > 0) {
          hitCtx.bonusTrueDamage = Number(hitCtx.bonusTrueDamage || 0) + bonusTrue;
        }
      }
      if (Number(p.defScaleTruePct || 0) > 0) {
        const bonusTrue = Math.floor(Number(actor.def || 0) * Number(p.defScaleTruePct) * offDamp);
        if (bonusTrue > 0) {
          hitCtx.bonusTrueDamage = Number(hitCtx.bonusTrueDamage || 0) + bonusTrue;
        }
      }
      if (Number(p.spdScaleTruePct || 0) > 0) {
        const bonusTrue = Math.floor(getEffectiveCombatSpd(actor) * Number(p.spdScaleTruePct) * offDamp);
        if (bonusTrue > 0) {
          hitCtx.bonusTrueDamage = Number(hitCtx.bonusTrueDamage || 0) + bonusTrue;
        }
      }
      if (Number(p.shieldToTruePct || 0) > 0 && Number(actor.shield || 0) > 0) {
        const bonusTrue = Math.min(Math.floor(actor.maxHp * 0.15), Math.floor(Number(actor.shield) * Number(p.shieldToTruePct) * offDamp));
        if (bonusTrue > 0) {
          hitCtx.bonusTrueDamage = Number(hitCtx.bonusTrueDamage || 0) + bonusTrue;
        }
      }
      if (Number(p.burnBonusPct || 0) > 0 && getDotResistance(target) < 1) {
        const hasBurn = Number(target.state?.burnTurns || 0) > 0;
        if (hasBurn) {
          const burnBurst = Math.floor(Number(target.maxHp || 0) * Number(p.burnBonusPct) * offDamp * (1 - getDotResistance(target)));
          if (burnBurst > 0) {
            hitCtx.bonusTrueDamage = Number(hitCtx.bonusTrueDamage || 0) + burnBurst;
            if (notes) notes.push(`Nổ Hỏa Trấn +${burnBurst.toLocaleString('vi-VN')}`);
          }
        } else {
          applyBurnSource(target, `sig_gen_${sg.id}`, {
            pct: Number(p.burnBonusPct),
            turns: 2,
            mode: 'max',
            ignoresShield: true,
            label: sg.name,
          });
        }
      }
      if (Number(p.venomTruePct || 0) > 0 && getDotResistance(target) < 1) {
        const hasPoison = Boolean(target.state?.poisonActive);
        if (hasPoison) {
          const venomBurst = Math.floor(Number(target.maxHp || 0) * Number(p.venomTruePct) * offDamp * (1 - getDotResistance(target)));
          if (venomBurst > 0) {
            hitCtx.bonusTrueDamage = Number(hitCtx.bonusTrueDamage || 0) + venomBurst;
            if (notes) notes.push(`Nổ Độc Trấn +${venomBurst.toLocaleString('vi-VN')}`);
          }
        } else {
          applyPoisonSource(target, `sig_gen_${sg.id}`, {
            pct: Number(p.venomTruePct),
            turns: 2,
            label: sg.name,
          });
        }
      }
      if (Number(p.stealAtkPct || 0) > 0 && !isControlImmune(target, 'debuff')) {
        const gActor = getOrCreateGenesisState(actor);
        const stealKey = `sigAtkSteal_${sg.id}`;
        const curStacks = Number(gActor.flags[stealKey] || 0);
        if (curStacks < 4) {
          const stealAmt = Math.floor(Number(target.atk || 0) * Number(p.stealAtkPct) * offDamp);
          if (stealAmt > 0) {
            target.atk = Math.max(50, Number(target.atk || 50) - stealAmt);
            actor.atk = Number(actor.atk || 0) + stealAmt;
            gActor.flags[stealKey] = curStacks + 1;
            if (notes) notes.push(`Đoạt +${stealAmt.toLocaleString('vi-VN')} ATK`);
          }
        }
      }
      if (Number(p.siphonPct || 0) > 0 && target.currentHp > 0 && !isCombatantImmortal(target)) {
        const rawSiphon = Math.max(50, Math.floor(Number(target.maxHp || 0) * Number(p.siphonPct) * offDamp));
        const gSiph = guardGenesisIncomingHpChange(target, rawSiphon, turnNumber, {
          attacker: actor,
          minHp: 0,
          channel: 'genesis_signature_siphon',
          mode: opts.mode,
          dungeonRules: opts.dungeonRules,
        });
        const drained = Number(gSiph?.appliedLoss || 0);
        if (drained > 0) {
          const hAmt = applyHeal(actor, Math.floor(drained * 0.65));
          const sAmt = addShield(actor, Math.floor(drained * 0.35));
          if (notes) notes.push(`Hút Huyết Trấn -${drained.toLocaleString('vi-VN')} (+${hAmt.toLocaleString('vi-VN')} HP/+${sAmt.toLocaleString('vi-VN')} Khiên)`);
        }
      }
    }
  }

  if (notes && notes.length > 0) {
    hitCtx.notes = notes;
  }
  return hitCtx;
}

export function triggerGenesisReceiveDamage(target, attacker, dmgCtx = {}, rng = Math.random, opts = {}) {
  const fastMode = Boolean(opts?.fastMode);
  const events = [];
  if (!target) return dmgCtx;

  const callerHadDamageKey = Object.prototype.hasOwnProperty.call(dmgCtx, 'damage');
  if (dmgCtx.incomingDamage === undefined && callerHadDamageKey) {
    dmgCtx.incomingDamage = Number(dmgCtx.damage || 0);
  }

  const turnNumber = Number(opts?.turnNumber || target.state?.turnCount || 1);
  const skills = resolveCombatantGenesisSkills(target);
  const icon = tierEmoji('hon_nguyen', em('su_realm_star'));
  for (const skill of skills) {
    if (typeof skill.onReceiveDamage !== 'function') continue;
    const tags = fastMode ? null : [];
    const ctx = buildSkillCtx({
      actor: target,
      target: attacker,
      allies: opts.allies || [target],
      enemies: opts.enemies || (attacker ? [attacker] : []),
      rng,
      turnNumber,
      fastMode,
      mode: opts.mode,
      dungeonRules: opts.dungeonRules,
      skill,
      tags,
    });
    skill.onReceiveDamage(ctx, dmgCtx);
    if (!fastMode && tags.length > 0) {
      events.push({
        actor: target.id,
        action: 'genesis_defend',
        skill: `${icon} ${tags.join(' • ')}`,
      });
    }
  }

  // Stage-3 Signature Gem Axis (Sanctuary / Ward Law Mutation)
  const sigGemGens = getCombatantSignatureGenesisList(target).filter((sg) => sg.axis === 'sanctuary');
  if (sigGemGens.length > 0 && !(attacker && isLaw2Superior(attacker, target, opts) && turnNumber >= 6)) {
    const exempt = isGenesisExemptBattle(target, attacker, opts);
    const selfDamp = (!exempt && attacker && getTierRank(attacker) >= 5) ? 0.35 : 1.0;
    const sigIcon = tierEmoji('cuu_cuc', icon);
    for (const sg of sigGemGens) {
      const cutPct = Math.min(0.25, Number(sg.params?.wardDmgCutPct || 0) * selfDamp);
      if (cutPct > 0 && Number(dmgCtx.incomingDamage || 0) > 0) {
        dmgCtx.incomingDamage = Math.max(1, Math.floor(Number(dmgCtx.incomingDamage) * (1 - cutPct)));
        if (!fastMode) {
          events.push({
            actor: target.id,
            action: 'genesis_defend',
            skill: `${sigIcon} ${sg.name} (-${Math.round(cutPct * 100)}% ST)`,
          });
        }
      }
    }
  }

  if (callerHadDamageKey) {
    dmgCtx.damage = dmgCtx.incomingDamage;
  }

  if (!fastMode && events.length > 0) {
    dmgCtx.events = [...(dmgCtx.events || []), ...events];
  }
  return dmgCtx;
}

const DEFENDER_REACTIVE_POST_PETS = new Set([
  'hoang_thien_ky_lan_quan',
  'dao_tri_bach_nga_co',
  'linh_tieu_ngan_hac_co',
  'doa_lac_angel',
  'thien_hoa_chuc_phuc_angel',
  'hoang_tho_thach_vuong_elf',
  'u_huyet_co_nuong_vampire',
]);

export function triggerGenesisPostDamage(target, attacker, postCtx = {}, rng = Math.random, opts = {}) {
  const fastMode = Boolean(opts?.fastMode);
  const events = [];
  if (!target || !attacker || postCtx?.nullified) return events;

  const turnNumber = Number(opts?.turnNumber || target.state?.turnCount || attacker.state?.turnCount || 1);
  const icon = tierEmoji('hon_nguyen', em('su_realm_star'));

  // Attacker offensive Genesis post-damage hooks (excludes defender-only reactive hooks)
  if (attacker.currentHp > 0) {
    const offPostCtx = { ...postCtx, isDefenderCounterCheck: false };
    for (const skill of resolveCombatantGenesisSkills(attacker)) {
      if (DEFENDER_REACTIVE_POST_PETS.has(skill.petType)) continue;
      if (typeof skill.onPostDamage !== 'function') continue;
      const tags = fastMode ? null : [];
      const ctx = buildSkillCtx({
        actor: attacker,
        target,
        allies: opts.allies || [attacker],
        enemies: opts.enemies || [target],
        rng,
        turnNumber,
        fastMode,
        mode: opts.mode,
        dungeonRules: opts.dungeonRules,
        skill,
        tags,
      });
      skill.onPostDamage(ctx, offPostCtx);
      if (!fastMode && tags.length > 0) {
        events.push({ actor: attacker.id, action: 'genesis_post', skill: `${icon} ${tags.join(' • ')}` });
      }
    }
  }

  // Defender reactive Genesis post-damage hooks (Hoàng Thiên Bảo Lũy tectonic counter, Bạch Nga light counter, Ngân Hạc quill stack)
  if (target.currentHp > 0 && attacker.id !== target.id) {
    const defPostCtx = { ...postCtx, isDefenderCounterCheck: true };
    for (const skill of resolveCombatantGenesisSkills(target)) {
      if (!DEFENDER_REACTIVE_POST_PETS.has(skill.petType)) continue;
      if (typeof skill.onPostDamage !== 'function') continue;
      const tags = fastMode ? null : [];
      const ctx = buildSkillCtx({
        actor: target,
        target: attacker,
        allies: opts.allies || [target],
        enemies: opts.enemies || [attacker],
        rng,
        turnNumber,
        fastMode,
        mode: opts.mode,
        dungeonRules: opts.dungeonRules,
        skill,
        tags,
      });
      skill.onPostDamage(ctx, defPostCtx);
      if (!fastMode && tags.length > 0) {
        events.push({ actor: target.id, action: 'genesis_post', skill: `${icon} ${tags.join(' • ')}` });
      }
    }
  }

  return events;
}

export function triggerGenesisFatalCheck(victim, killer, rng = Math.random, turnNumber = 1, opts = {}) {
  if (!victim) return null;
  if (isGenesisExemptBattle(victim, killer, opts)) return null;

  // Check if victim's Genesis skill itself provides revival (e.g. Phoenix 3x rebirth)
  for (const skill of resolveCombatantGenesisSkills(victim)) {
    if (typeof skill.onFatalCheck !== 'function') continue;
    const tags = [];
    const ctx = buildSkillCtx({
      actor: victim,
      target: killer,
      rng,
      turnNumber,
      fastMode: Boolean(opts?.fastMode),
      mode: opts.mode,
      dungeonRules: opts.dungeonRules,
      skill,
      tags,
    });
    const res = skill.onFatalCheck(ctx);
    if (res?.survived) {
      return {
        survived: true,
        skill: res.label || skill.name,
        desc: `${victim.name} kích hoạt ${res.label || skill.name}!`,
      };
    }
  }

  // Law 2 Sovereign Life Floor Backstop (Rank(victim) >= 5 && Rank(victim) > Rank(killer))
  if (killer && isLaw2Superior(victim, killer, opts)) {
    const entryHp = Math.max(1, Number(victim.state?.genesis?.entryHp || victim.initialMaxHp || victim.maxHp || 1));
    const floor = Math.max(1, Math.floor(entryHp * 0.25));
    victim.currentHp = Math.max(victim.currentHp, floor);
    return {
      survived: true,
      skill: 'Đạo Uy Hồn Nguyên (Bất Diệt Đạo Khu)',
      desc: `${victim.name} giữ vững sàn sinh mệnh Hồn Nguyên (${victim.currentHp.toLocaleString('vi-VN')} HP)!`,
    };
  }
  return null;
}

/**
 * Đạo Uy Phán Quyết: Runs at Turn End across 1v1 and 3v3.
 * - Turns 1–2: allows lower-tier tanks to survive for dramatic pacing.
 * - Turns 3–5: escalating pressure (10% -> 12% -> 15% target maxHp).
 * - Turns 6–12: suppresses cheatDeath, revive, isImmortalTurns, immortalHits; pierces shield/dmgRed/trueDmgResist/dodge;
 *   deals AoE Absolute Genesis Judgment across all living lower-tier foes (including 3v3 backline) >= 100% MaxHP by Turn 9–11 -> KO <= Turn 12!
 */
export function applyGenesisTurnSuppressionEscalation(sideA = [], sideB = [], turnNumber = 1, rng = Math.random, opts = {}) {
  const unitsA = Array.isArray(sideA) ? sideA : [sideA];
  const unitsB = Array.isArray(sideB) ? sideB : [sideB];
  const fastMode = Boolean(opts?.fastMode);
  const events = [];
  if (opts?.dungeonRules || opts?.mode === 'dungeon') return events;
  if (unitsA.some((u) => isGenesisExemptUnit(u, opts)) || unitsB.some((u) => isGenesisExemptUnit(u, opts))) {
    return events;
  }

  const t = Math.max(1, Number(turnNumber || 1));
  const icon = tierEmoji('hon_nguyen', em('su_realm_star'));

  // Escalating %MaxHP Judgment schedule:
  // T1-2: 0 (dramatic pacing); T3: 10%, T4: 12%, T5: 15%
  // T6: 20%, T7: 25%, T8: 32%, T9: 40% (T6-T9 sum = 117% >= 100%!), T10: 55%, T11: 100%, T12+: 200%
  const judgmentRate = t <= 2 ? 0
    : (t === 3 ? 0.10 : (t === 4 ? 0.12 : (t === 5 ? 0.15
      : (t === 6 ? 0.20 : (t === 7 ? 0.25 : (t === 8 ? 0.32 : (t === 9 ? 0.40 : (t === 10 ? 0.55 : (t === 11 ? 1.00 : 2.00)))))))));

  for (const [myTeam, enemyTeam] of [[unitsA, unitsB], [unitsB, unitsA]]) {
    const livingG = myTeam.filter((u) => u && u.currentHp > 0 && getTierRank(u) >= TIER_RANK.hon_nguyen);
    if (livingG.length === 0) continue;
    const topG = livingG.reduce((best, cur) => (getTierRank(cur) > getTierRank(best) ? cur : best), livingG[0]);
    const topGRank = getTierRank(topG);

    const lowerTargets = enemyTeam.filter((e) => e && e.currentHp > 0 && getTierRank(e) < topGRank);
    if (lowerTargets.length === 0) continue;

    if (t >= 6) {
      for (const foe of lowerTargets) {
        if (!foe.state) foe.state = {};
        foe.state.isImmortalTurns = 0;
        foe.state.immortalHits = 0;
        foe.state.antiImmortalityTurns = 99;
        foe.state.cheatDeathUsed = true;
        foe.state.reviveUsed = true;
        foe.state.hpSwapUsed = true;
        foe.shield = 0;
      }
    }

    if (judgmentRate > 0) {
      const hitNotes = fastMode ? null : [];
      for (const foe of lowerTargets) {
        // In T3–5, respect active immortality if not yet Turn 6
        if (t < 6 && isCombatantImmortal(foe)) continue;
        const dmg = Math.max(100, Math.floor(foe.maxHp * judgmentRate));
        if (t >= 6) {
          // Absolute Đạo Uy Phán Quyết bypasses shield, DR, trueDmgResist, dodge, immortality
          const prevFoeHp = Number(foe.currentHp || 0);
          const applied = Math.min(dmg, foe.currentHp);
          foe.currentHp = Math.max(0, foe.currentHp - applied);
          if (prevFoeHp > 0 && foe.currentHp <= 0 && foe.state) {
            foe.state._pendingLethalCheck = true;
            foe.state._lethalKiller = topG || null;
            foe.state._lethalSource = 'genesis_judgment';
            foe.state._lethalTurn = t;
          }
          if (hitNotes) {
            hitNotes.push(`**${foe.name}** -${applied.toLocaleString('vi-VN')} HP`);
          }
        } else {
          const res = absorbDamageWithShield(foe, dmg, {
            damageType: 'genesis_judgment',
            pierceRatio: 0.60,
            minHp: 1,
            turnNumber: t,
            attacker: topG,
            mode: opts.mode,
            dungeonRules: opts.dungeonRules,
          });
          if (hitNotes && res.hpLoss > 0) {
            hitNotes.push(`**${foe.name}** -${res.hpLoss.toLocaleString('vi-VN')} HP`);
          }
        }
      }
      if (!fastMode && hitNotes.length > 0) {
        events.push({
          actor: topG.id,
          action: 'genesis_phase',
          skill: `${icon} **[Đạo Uy Phán Quyết]** ${hitNotes.join(' • ')}`,
        });
      }
    }
  }

  return events;
}

export function triggerGenesisTurnEnd(sideA = [], sideB = [], rng = Math.random, turnNumber = 1, opts = {}) {
  const unitsA = Array.isArray(sideA) ? sideA : [sideA];
  const unitsB = Array.isArray(sideB) ? sideB : [sideB];
  const fastMode = Boolean(opts?.fastMode);
  const events = [];

  for (const [allies, enemies] of [[unitsA, unitsB], [unitsB, unitsA]]) {
    for (const actor of allies) {
      if (!actor || actor.currentHp <= 0) continue;
      const target = enemies.find((e) => e && e.currentHp > 0) || enemies[0] || null;
      for (const skill of resolveCombatantGenesisSkills(actor)) {
        if (typeof skill.onTurnEnd !== 'function') continue;
        const tags = fastMode ? null : [];
        const ctx = buildSkillCtx({
          actor,
          target,
          allies,
          enemies,
          rng,
          turnNumber,
          fastMode,
          mode: opts.mode,
          dungeonRules: opts.dungeonRules,
          skill,
          tags,
        });
        skill.onTurnEnd(ctx);
        if (!fastMode && tags.length > 0) {
          events.push({ actor: actor.id, action: 'genesis_phase', skill: tags.join(' • ') });
        }
      }
    }
  }

  const escEvents = applyGenesisTurnSuppressionEscalation(unitsA, unitsB, turnNumber, rng, opts);
  if (!fastMode && escEvents.length > 0) {
    events.push(...escEvents);
  }
  return events;
}

// =========================================================================
// REACTIVE EVENT ADAPTERS CALLED FROM haxEngine / battleService / teamBattleService
// =========================================================================
export function onGenesisHealApplied(combatant, rawHeal, actualHeal, overheal, enemyTeam = null, opts = {}) {
  if (!combatant || combatant.currentHp <= 0) return;
  const g = getOrCreateGenesisState(combatant);
  const oppList = Array.isArray(enemyTeam) ? enemyTeam : (_oppTeamMap.get(combatant) || null);
  // #2 huyet_nguyet_thien_lang_nu: Overheal -> Blood Shield (cap 80% MaxHP)
  if ((g.flags.overhealToShieldRatio || 0) > 0 && overheal > 0) {
    const capShield = Math.floor(combatant.maxHp * (g.hasEnemyPeerOrHigher ? 0.28 : 0.80));
    const room = Math.max(0, capShield - Number(combatant.shield || 0));
    const addSh = Math.min(room, Math.floor(overheal * g.flags.overhealToShieldRatio));
    if (addSh > 0) addShield(combatant, addSh);
  }
  // #24 dao_tri_bach_nga_co: Overheal -> Temp MaxHP Expansion (cap +35% base MaxHP)
  if ((g.flags.overhealToMaxHpRatio || 0) > 0 && overheal > 0) {
    const capBonus = Math.floor((g.baseMaxHp || combatant.maxHp) * (g.hasEnemyPeerOrHigher ? 0.1225 : 0.35));
    const curBonus = Number(g.flags.tempMaxHpAdded || 0);
    const room = Math.max(0, capBonus - curBonus);
    const rawAddHp = Math.min(room, Math.floor(overheal * g.flags.overhealToMaxHpRatio));
    const sdCap = Number(combatant.state?._suddenDeathMaxHpCap || 0);
    const maxRoom = sdCap > 0 ? Math.max(0, sdCap - combatant.maxHp) : rawAddHp;
    const addHp = Math.min(rawAddHp, maxRoom);
    if (addHp > 0) {
      g.flags.tempMaxHpAdded = curBonus + addHp;
      combatant.maxHp += addHp;
      combatant.currentHp = Math.min(combatant.maxHp, combatant.currentHp + addHp);
    }
  }
  // #16 hong_lien_cam_ly_tien: Karmic Sustain Echo watches enemy heals
  if (Array.isArray(oppList)) {
    for (const foe of oppList) {
      if (!foe || foe.currentHp <= 0) continue;
      if (String(foe.petType || foe.pet?.pet_type) === 'hong_lien_cam_ly_tien' && isCombatantGenesisSkillUnlocked(foe)) {
        const fg = getOrCreateGenesisState(foe);
        const exempt = Boolean(g.exemptMode || fg.exemptMode || isGenesisExemptBattle(foe, combatant, opts));
        const factor = (getTierRank(combatant) >= 5 && !exempt) ? 0.15 : 1.0;
        fg.karmicEchoStored = (fg.karmicEchoStored || 0) + Math.floor(actualHeal * 0.45 * factor);
        fg.karmicMarks = Math.min(3, (fg.karmicMarks || 0) + 1);
      }
    }
  }
}

export function onGenesisShieldGained(combatant, gained, enemyTeam = null, opts = {}) {
  const oppList = Array.isArray(enemyTeam) ? enemyTeam : (_oppTeamMap.get(combatant) || null);
  if (!combatant || gained <= 0 || !Array.isArray(oppList)) return;
  const g = combatant?.state?.genesis;
  for (const foe of oppList) {
    if (!foe || foe.currentHp <= 0) continue;
    if (String(foe.petType || foe.pet?.pet_type) === 'hong_lien_cam_ly_tien' && isCombatantGenesisSkillUnlocked(foe)) {
      const fg = getOrCreateGenesisState(foe);
      const exempt = Boolean(g?.exemptMode || fg.exemptMode || isGenesisExemptBattle(foe, combatant, opts));
      const factor = (getTierRank(combatant) >= 5 && !exempt) ? 0.15 : 1.0;
      fg.karmicEchoStored = (fg.karmicEchoStored || 0) + Math.floor(gained * 0.45 * factor);
      fg.karmicMarks = Math.min(3, (fg.karmicMarks || 0) + 1);
    }
  }
}

export function onGenesisCleanseApplied(combatant, cleansedCount, turnNumber = null) {
  if (!combatant || cleansedCount <= 0) return;
  if (String(combatant.petType || combatant.pet?.pet_type) === 'dao_tri_bach_nga_co' && isCombatantGenesisSkillUnlocked(combatant)) {
    const g = getOrCreateGenesisState(combatant);
    const t = Number(turnNumber ?? combatant.state?.turnCount ?? 0);
    g.cleanseWardTurns = Math.max(g.cleanseWardTurns || 0, 1);
    g.cleanseWardGrantedTurn = t;
    g.flags.lightCounterArmed = true;
  }
}

export function onGenesisDodgeSuccess(combatant) {
  if (!combatant || combatant.currentHp <= 0) return;
  if (String(combatant.petType || combatant.pet?.pet_type) === 'linh_tieu_ngan_hac_co' && isCombatantGenesisSkillUnlocked(combatant)) {
    const g = getOrCreateGenesisState(combatant);
    g.flags.silverQuills = (g.flags.silverQuills || 0) + 1;
  }
}

export function getGenesisDodgeBonus(target, attacker = null, opts = {}) {
  if (!target || !isCombatantGenesisSkillUnlocked(target)) return 0;
  const skills = resolveCombatantGenesisSkills(target);
  if (skills.length === 0) return 0;
  const g = target.state?.genesis;
  const exempt = isGenesisExemptBattle(target, attacker, opts);
  const hasEnemyPeer = !exempt && (Boolean(g?.hasEnemyPeerOrHigher) || (attacker ? getTierRank(attacker) >= 5 : false));
  let bonus = 0;
  for (const sk of skills) {
    const mult = hasEnemyPeer ? getLaw1MirrorDamping(sk, 'selfStat') : 1.0;
    if (sk.petType === 'cuu_sac_linh_duong_co') {
      bonus += 0.25 * mult;
    } else if (sk.petType === 'luu_ly_tinh_nga_co') {
      let distinctDebuffs = 0;
      for (const u of [target, attacker]) {
        if (!u?.state) continue;
        if (u.state.poisonActive) distinctDebuffs += 1;
        if ((u.state.burnTurns || 0) > 0) distinctDebuffs += 1;
        if ((u.state.atkDebuffTurns || 0) > 0) distinctDebuffs += 1;
        if ((u.state.defDebuffTurns || 0) > 0) distinctDebuffs += 1;
        if ((u.state.spdDebuffTurns || 0) > 0) distinctDebuffs += 1;
      }
      const stacks = Math.min(4, distinctDebuffs);
      if (stacks > 0) {
        bonus += stacks * 0.10 * mult;
      }
    }
  }
  return bonus;
}

export function getGenesisAntiPierceCut(target, attacker = null, turnNumber = 1, opts = {}) {
  const g = target?.state?.genesis;
  if (!g || (g.flags?.antiPierceTurns || 0) <= 0) return 0;
  if (attacker && isLaw2Superior(attacker, target, opts) && Number(turnNumber || 1) >= 6) {
    return 0;
  }
  return Math.min(0.85, Math.max(0, Number(g.flags.antiPierceCutPct ?? 0.70)));
}

export function checkGenesisCleanseTrap(combatant) {
  const g = combatant?.state?.genesis;
  if (!g || (g.cleanseTrapCount || 0) <= 0) return false;
  g.cleanseTrapCount -= 1;
  return true;
}

export function checkGenesisSakuraSeal(combatant, kind = 'cc') {
  if (!combatant || kind === 'dot') return false;
  const g = combatant?.state?.genesis;
  if (!g || (g.sakuraSeals || 0) <= 0) return false;
  g.sakuraSeals -= 1;
  g.flags.pendingSakuraCounterHeal = (g.flags.pendingSakuraCounterHeal || 0) + 1;
  return true;
}

export function consumeGenesisExtraHits(actor) {
  const g = actor?.state?.genesis;
  if (!g || !Array.isArray(g.extraHitsQueue) || g.extraHitsQueue.length === 0) return [];
  const hits = g.extraHitsQueue.slice();
  g.extraHitsQueue.length = 0;
  return hits;
}

export function isLaw2ImmortalitySuppressed(victim, attacker, turnNumber = 1, opts = {}) {
  if (victim?.state?.genesis?.soulSeveredTurns > 0) return true;
  if (!attacker) return false;
  return isLaw2Superior(attacker, victim, opts) && Number(turnNumber || 1) >= 6;
}

/**
 * Trả về danh sách Thần Kỹ Sáng Thế 3 Trục của các Cứu Cực Trấn Bảo Dạng 3 đang hoạt động trên combatant.
 * Bỏ qua hoàn toàn món Sai Chủ Nhân (Dormant Stage 0) hoặc Dạng 1 / Dạng 2.
 */
export function getSignatureRelicGenesisMeta(itemOrId, stage = 3, isDormant = false) {
  return getSignatureRelicGenesisForStage(itemOrId, stage, isDormant);
}

export function getCombatantSignatureGenesisList(combatant) {
  if (!combatant || combatant.state?.haxLockedTurns > 0) return [];
  const pt = String(combatant.petType || combatant.pet?.pet_type || '').trim();
  const out = [];

  if (isVampirePetType(pt)) {
    const dl = combatant.domainLoadout;
    if (!dl) return out;
    for (const slot of ['domain', 'sense', 'realm']) {
      const piece = dl[slot];
      const id = String(piece?.domain_id || piece?.sense_id || piece?.realm_id || piece?.entity_id || piece?.item_id || piece?.id || '').trim();
      if (!id) continue;
      if (!piece?.is_signature_domain && !V30_VAMPIRE_SIG_DOMAIN_BY_ID[id]) continue;
      if (isVampireSignatureDomainOffOwner(id, pt)) continue;
      const stage = normalizeSignatureStage(piece.signature_stage || 1);
      if (stage < 3) continue;
      const meta = getSignatureRelicGenesisForStage(id, stage, false);
      if (meta) out.push(meta);
    }
    return out;
  }

  const eq = combatant.equipment;
  if (!eq) return out;
  for (const slot of ['weapon', 'gem', 'soul']) {
    const piece = eq[slot];
    if (!piece?.item_id) continue;
    if (!piece.is_signature && !V26_SIGNATURE_BY_ID[piece.item_id]) continue;
    const isLockedOffOwner = Boolean(
      !pt
      || piece.signature_off_owner
      || piece.signature_dormant
      || isSignatureRelicOffOwner(piece.item_id, pt),
    );
    if (isLockedOffOwner) continue;
    const stage = normalizeSignatureStage(piece.signature_stage || 1);
    if (stage < 3) continue;
    const meta = getSignatureRelicGenesisForStage(piece.item_id, stage, false);
    if (meta) out.push(meta);
  }
  return out;
}
