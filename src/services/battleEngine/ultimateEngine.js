/**
 * src/services/battleEngine/ultimateEngine.js
 * Hệ thống 40 Skill Ultimate Tái Kích Hoạt (Tối Thượng Chân Thần — SuMi Ver 1.7).
 * - Kích hoạt tự động lặp lại suốt trận (1v1 / 3v3 / 3vBoss) khi đủ Điều Kiện Kích Hoạt & hết Cooldown.
 * - Dùng unified helpers từ haxEngine.js: cleanseCombatantDebuffs(), getTrueDamageResistPct(), applyHeal(),
 *   addShield(), applyBurnSource(), applyPoisonSource(), applyDebuffSource(), rollControlResist(),
 *   isControlImmune(), getDotResistance(), isCombatantImmortal().
 * - Sửa triệt để: addLinhMach cộng trực tiếp vào domainSide.energy, stripAllBuffs hoàn trả atk/def đã stack,
 *   tôn trọng Bất Tử / Kháng DoT / Kháng CC / antiShieldTurns / ignoreDodge, và hỗ trợ fastMode cho benchmark.
 * Tuyệt đối KHÔNG dùng emoji Unicode Windows.
 */

import {
  cleanseCombatantDebuffs,
  getTrueDamageResistPct,
  applyHeal,
  triggerLethalInterception,
  resolveLethalForUnits,
  addShield,
  absorbDamageWithShield,
  applyBurnSource,
  applyPoisonSource,
  applyDebuffSource,
  rollControlResist,
  isControlImmune,
  getDotResistance,
  isCombatantImmortal,
  hasPet,
  hasItem,
} from './haxEngine.js';
import {
  getLaw2OffensiveSuppression,
  guardGenesisIncomingHpChange,
  isLaw2Superior,
} from './genesisEngine.js';
import { getCombatantV13HaxList } from './v13HaxRegistry.js';
import { addDomainEnergy } from './domainEngine.js';
import {
  V26_SIGNATURE_BY_ID,
  normalizeSignatureStage,
  isSignatureRelicOffOwner,
  getSignatureRelicUltimateForStage,
} from '../../data/v26SignatureRelicsCatalog.js';
import {
  isVampirePetType,
  V30_VAMPIRE_SIG_DOMAIN_BY_ID,
  isVampireSignatureDomainOffOwner,
} from '../../data/v30VampireCatalog.js';

export function getActiveSignatureRelicUltimates(combatant) {
  if (!combatant || combatant.state?.haxLockedTurns > 0) return [];
  const pt = String(combatant.petType || combatant.pet?.pet_type || '').trim();
  const list = [];

  if (isVampirePetType(pt)) {
    const dl = combatant.domainLoadout;
    if (!dl) return list;
    for (const slot of ['domain', 'sense', 'realm']) {
      const piece = dl[slot];
      const id = String(piece?.domain_id || piece?.sense_id || piece?.realm_id || piece?.entity_id || piece?.item_id || piece?.id || '').trim();
      if (!id) continue;
      if (!piece?.is_signature_domain && !V30_VAMPIRE_SIG_DOMAIN_BY_ID[id]) continue;
      if (isVampireSignatureDomainOffOwner(id, pt)) continue;
      const stage = normalizeSignatureStage(piece.signature_stage || 1);
      if (stage < 2) continue;
      const ultDef = getSignatureRelicUltimateForStage(id, stage, false);
      if (ultDef) list.push(ultDef);
    }
    return list;
  }

  const eq = combatant.equipment;
  if (!eq) return list;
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
    if (stage < 2) continue;
    const ultDef = getSignatureRelicUltimateForStage(piece.item_id, stage, false);
    if (ultDef) list.push(ultDef);
  }
  return list;
}

export function createUltimateState(ultimateDef = null, isEvolved = false) {
  return {
    active: Boolean(isEvolved && ultimateDef),
    ultDef: ultimateDef || null,
    cooldown: 0,
    triggerCount: 0,
    dmgDealt: 0,
    dmgTaken: 0,
    crits: 0,
    dodges: 0,
    hitsTaken: 0,
    burnTicksApplied: 0,
    poisonTicksApplied: 0,
    reviveTriggered: false,
    healsPctAccum: 0,
    healEvents: 0,
    cleanses: 0,
    turnsLived: 0,
    shieldTurns: 0,
    shieldAbsorbed: 0,
    shieldEvents: 0,
    firstStrikes: 0,
    stunsApplied: 0,
    hitsLanded: 0,
    hitsOnBuffed: 0,
    countersTriggered: 0,
    debuffsApplied: 0,
    enemyShieldBroken: false,
    ownShieldBroken: false,
    activeAuras: [],
    relicCooldowns: {},
    relicTriggerCounts: {},
  };
}

function resetAccumulators(u) {
  u.dmgDealt = 0;
  u.dmgTaken = 0;
  u.crits = 0;
  u.dodges = 0;
  u.hitsTaken = 0;
  u.burnTicksApplied = 0;
  u.poisonTicksApplied = 0;
  u.reviveTriggered = false;
  u.healsPctAccum = 0;
  u.healEvents = 0;
  u.cleanses = 0;
  u.turnsLived = 0;
  u.shieldTurns = 0;
  u.shieldAbsorbed = 0;
  u.shieldEvents = 0;
  u.firstStrikes = 0;
  u.stunsApplied = 0;
  u.hitsLanded = 0;
  u.hitsOnBuffed = 0;
  u.countersTriggered = 0;
  u.debuffsApplied = 0;
  u.enemyShieldBroken = false;
  u.ownShieldBroken = false;
}

export function tickUltimateTurn(combatant, turnNumber = 1, target = null, opts = {}) {
  const u = combatant?.state?.ultimate;
  if (!u) return { auraLogs: [] };
  if (u.relicCooldowns && typeof u.relicCooldowns === 'object') {
    for (const k of Object.keys(u.relicCooldowns)) {
      if (u.relicCooldowns[k] > 0) u.relicCooldowns[k] = Math.max(0, u.relicCooldowns[k] - 1);
    }
  }
  if (u.active && u.ultDef) {
    if (u.cooldown > 0) u.cooldown = Math.max(0, u.cooldown - 1);
    u.turnsLived += 1;
    if (Number(combatant.shield || 0) > 0) u.shieldTurns += 1;
    if (opts?.isFirstStrike === true) {
      u.firstStrikes += 1;
    }
  }

  const auraLogs = [];
  const fastMode = Boolean(opts?.fastMode);
  const rng = typeof opts?.rng === 'function' ? opts.rng : Math.random;
  const lawOpts = { mode: opts?.mode || null, dungeonRules: Boolean(opts?.dungeonRules) };

  // Luôn tick u.activeAuras kể cả khi Pet Ultimate không kích hoạt (để Relic Ultimate sustainedAura luôn chạy!)
  if (Array.isArray(u.activeAuras) && u.activeAuras.length > 0 && combatant.currentHp > 0) {
    const nextAuras = [];
    for (const aura of u.activeAuras) {
      if (!aura || aura.turnsLeft <= 0) continue;
      aura.turnsLeft -= 1;
      const cfg = aura.cfg || {};
      const parts = [];
      const hasLivingTarget = Boolean(target && target.currentHp > 0);
      const lawSup = hasLivingTarget ? getLaw2OffensiveSuppression(combatant, target, turnNumber, lawOpts) : null;
      const targetImmortal = hasLivingTarget && !(lawSup?.suppressImmortal) && isCombatantImmortal(target);

      if (hasLivingTarget && !targetImmortal) {
        if (cfg.siphonDotPct > 0) {
          const rawDrain = Math.max(80, Math.floor(target.maxHp * Number(cfg.siphonDotPct)));
          const gRes = guardGenesisIncomingHpChange(target, rawDrain, turnNumber, {
            attacker: combatant,
            minHp: 0,
            channel: 'ultimate_sustained_siphon',
            ...lawOpts,
          });
          const drained = gRes.appliedLoss;
          if (drained > 0) {
            const hAmt = cfg.siphonToHealRatio > 0 ? applyHeal(combatant, drained * Number(cfg.siphonToHealRatio)) : 0;
            const sAmt = cfg.siphonToShieldRatio > 0 ? addShield(combatant, drained * Number(cfg.siphonToShieldRatio)) : 0;
            if (!fastMode) parts.push(`Rút -${drained.toLocaleString('vi-VN')} HP (+${hAmt.toLocaleString('vi-VN')} HP / +${sAmt.toLocaleString('vi-VN')} Khiên)`);
          }
        }
        if (cfg.shieldErodePct > 0 && Number(target.shield || 0) > 0 && !isLaw2Superior(target, combatant, lawOpts)) {
          const cut = Math.max(1, Math.floor(Number(target.shield) * Number(cfg.shieldErodePct)));
          target.shield = Math.max(0, Number(target.shield) - cut);
          if (!fastMode) parts.push(`Ăn Mòn -${cut.toLocaleString('vi-VN')} Khiên`);
        }
        if (cfg.stripBuffPerTurn > 0 && target.state && !isLaw2Superior(target, combatant, lawOpts)) {
          let stripped = 0;
          let left = Number(cfg.stripBuffPerTurn);
          if (left > 0 && (target.state.damageReductionTurns || 0) > 0) {
            target.state.damageReductionTurns = 0;
            target.state.damageReductionPct = 0;
            stripped += 1;
            left -= 1;
          }
          if (left > 0 && target.state.ultAtkBuff?.turns > 0) {
            target.atk = Math.max(50, Number(target.atk || 50) - Number(target.state.ultAtkBuff.amount || 0));
            target.state.ultAtkBuff = null;
            stripped += 1;
            left -= 1;
          }
          if (left > 0 && target.state.ultDefBuff?.turns > 0) {
            target.def = Math.max(50, Number(target.def || 50) - Number(target.state.ultDefBuff.amount || 0));
            target.state.ultDefBuff = null;
            stripped += 1;
            left -= 1;
          }
          if (left > 0 && (target.state.earlySpdBonusTurns || 0) > 0) {
            target.state.earlySpdBonusTurns = 0;
            target.state.earlySpdBonusPct = 0;
            stripped += 1;
            left -= 1;
          }
          if (left > 0 && Number(target.shield || 0) > 0) {
            const cut = Math.floor(Number(target.shield) * 0.25);
            target.shield = Math.max(0, Number(target.shield) - cut);
            stripped += 1;
          }
          if (stripped > 0 && !fastMode) parts.push(`Bóc ${stripped} Buff`);
        }
        const dotRes = getDotResistance(target);
        if (cfg.shockDotPct > 0 && dotRes < 1 && target.currentHp > 0) {
          const raw = Math.max(80, Math.floor(target.maxHp * Number(cfg.shockDotPct) * (1 - dotRes)));
          const gRes = guardGenesisIncomingHpChange(target, raw, turnNumber, {
            attacker: combatant,
            minHp: 0,
            channel: 'ultimate_sustained_shock',
            ...lawOpts,
          });
          if (gRes.appliedLoss > 0 && !fastMode) parts.push(`Lôi Hình -${gRes.appliedLoss.toLocaleString('vi-VN')} HP`);
        }
        if (cfg.spdSlowPct > 0 && target.currentHp > 0 && !isControlImmune(target, 'slow')) {
          applyDebuffSource(target, 'spd', aura.sourceId, Number(cfg.spdSlowPct), 2);
          if (!fastMode) parts.push(`Tê Liệt -${Math.round(cfg.spdSlowPct * 100)}% SPD`);
        }
        if (cfg.judgmentDotPct > 0 && dotRes < 1 && target.currentHp > 0) {
          const raw = Math.max(80, Math.floor(target.maxHp * Number(cfg.judgmentDotPct) * (1 - dotRes)));
          const gRes = guardGenesisIncomingHpChange(target, raw, turnNumber, {
            attacker: combatant,
            minHp: 0,
            channel: 'ultimate_sustained_judgment',
            ...lawOpts,
          });
          if (gRes.appliedLoss > 0 && !fastMode) parts.push(`Ấn Thẩm Phán -${gRes.appliedLoss.toLocaleString('vi-VN')} HP`);
        }
        if (cfg.mistDotPct > 0 && dotRes < 1 && target.currentHp > 0) {
          const raw = Math.max(80, Math.floor(target.maxHp * Number(cfg.mistDotPct) * (1 - dotRes)));
          const gRes = guardGenesisIncomingHpChange(target, raw, turnNumber, {
            attacker: combatant,
            minHp: 0,
            channel: 'ultimate_sustained_mist',
            ...lawOpts,
          });
          if (gRes.appliedLoss > 0 && !fastMode) parts.push(`Sương Hoàng Tuyền -${gRes.appliedLoss.toLocaleString('vi-VN')} HP`);
        }
        for (const ev of resolveLethalForUnits([target, combatant], (u) => (u === target ? combatant : target), rng, turnNumber, lawOpts)) {
          if (ev?.skill && !fastMode) parts.push(ev.skill);
        }
      }

      if (cfg.defShieldPerTurnMult > 0) {
        const sh = addShield(combatant, Math.max(100, Math.floor(Number(combatant.def || 0) * Number(cfg.defShieldPerTurnMult))));
        if (sh > 0 && !fastMode) parts.push(`Khiên Nhật Thực +${sh.toLocaleString('vi-VN')}`);
      }
      if (cfg.healPerTurnPct > 0) {
        const h = applyHeal(combatant, combatant.maxHp * Number(cfg.healPerTurnPct));
        if (h > 0 && !fastMode) parts.push(`Hồi +${h.toLocaleString('vi-VN')} HP`);
      }
      if (cfg.linhMachPerTurn > 0) {
        const lmRes = addDomainEnergy(combatant, cfg.linhMachPerTurn);
        if (!fastMode && lmRes.added > 0) parts.push(`+${lmRes.added} Linh Mạch`);
      }

      if (!fastMode && parts.length > 0) {
        auraLogs.push(`[${cfg.label || 'Duy Trì Tuyệt Kỹ'}] ${parts.join(' • ')}`);
      }
      if (aura.turnsLeft > 0) nextAuras.push(aura);
    }
    u.activeAuras = nextAuras;
  }

  return { auraLogs };
}

export function recordUltimateCombatMetrics(actor, target, metrics = {}) {
  const au = actor?.state?.ultimate;
  const tu = target?.state?.ultimate;
  if (au && au.active) {
    if (metrics.damageDealt > 0) au.dmgDealt += Number(metrics.damageDealt);
    if (metrics.damageDealt > 0 || metrics.hitLanded) au.hitsLanded += 1;
    if (metrics.hitOnBuffed) au.hitsOnBuffed += 1;
    if (metrics.isCrit) au.crits += 1;
    if (metrics.burnApplied) au.burnTicksApplied += 1;
    if (metrics.poisonApplied) au.poisonTicksApplied += Number(metrics.poisonApplied === true ? 1 : metrics.poisonApplied);
    if (metrics.debuffApplied) au.debuffsApplied += Number(metrics.debuffApplied === true ? 1 : metrics.debuffApplied);
    if (metrics.stunApplied) au.stunsApplied += 1;
    if (metrics.healPct > 0 || metrics.healed) {
      au.healsPctAccum += Number(metrics.healPct || 0);
      au.healEvents += 1;
    }
    if (metrics.cleanses > 0) au.cleanses += Number(metrics.cleanses);
    if (metrics.firstStrike) au.firstStrikes += 1;
    if (metrics.counterTriggered) au.countersTriggered += 1;
    if (metrics.enemyShieldBroken) au.enemyShieldBroken = true;
  }
  if (tu && tu.active) {
    if (metrics.damageDealt > 0) tu.dmgTaken += Number(metrics.damageDealt);
    if (metrics.damageDealt > 0 || metrics.shieldAbsorbed > 0) tu.hitsTaken = (tu.hitsTaken || 0) + 1;
    if (metrics.shieldAbsorbed > 0) tu.shieldAbsorbed += Number(metrics.shieldAbsorbed);
    if (metrics.ownShieldBroken) tu.ownShieldBroken = true;
    if (metrics.dodgedByTarget || metrics.missedByActor || metrics.controlResisted) tu.dodges += 1;
    if (metrics.targetCounterTriggered) tu.countersTriggered += 1;
    if (metrics.reviveTriggered) tu.reviveTriggered = true;
  }
}

export function isUltimateReadyToFire(actor, target) {
  const u = actor?.state?.ultimate;
  if (!u || !u.active || !u.ultDef || u.cooldown > 0) return false;
  if (!actor || actor.currentHp <= 0 || !target || target.currentHp <= 0) return false;

  const tr = u.ultDef.trigger || {};
  const maxHp = Math.max(1, Number(actor.maxHp || 1000));
  const targetMaxHp = Math.max(1, Number(target.maxHp || 1000));
  const dmgPct = (fallback) => Number(tr.pctMaxHp ?? tr.dmgPctMaxHp ?? fallback);

  switch (tr.kind) {
    case 'dmgDealtAndTaken':
      return (u.dmgDealt + u.dmgTaken) >= maxHp * dmgPct(2.0);
    case 'burnStacksOrRevive':
      return u.burnTicksApplied >= Number(tr.stacks || 3) || u.reviveTriggered;
    case 'critsOrDmgDealt':
      return u.crits >= Number(tr.crits || 3) || u.dmgDealt >= maxHp * dmgPct(2.0);
    case 'dmgTaken':
      return u.dmgTaken >= maxHp * dmgPct(1.2);
    case 'turnsOrDodges':
      return u.turnsLived >= Number(tr.turns || 3) || u.dodges >= Number(tr.dodges || 2);
    case 'dodgesOrHitsTaken':
      return u.dodges >= Number(tr.dodges || 3) || (u.hitsTaken || 0) >= Number(tr.hitsTaken || tr.hits || 3);
    case 'healsOrCleanses':
      if (tr.heals != null || tr.cleanses != null) {
        return (u.healEvents || 0) >= Number(tr.heals || 3)
          || (u.cleanses || 0) >= Number(tr.cleanses || 2);
      }
      return (u.healEvents + u.cleanses) >= Number(tr.count || tr.cleanses || 3)
        || u.healsPctAccum >= dmgPct(0.5);
    case 'dmgOrLowEnemyHp':
      return u.dmgDealt >= maxHp * dmgPct(1.6)
        || (target.currentHp / targetMaxHp) <= Number(tr.enemyHpLt ?? tr.enemyHpBelow ?? 0.45);
    case 'shieldTurnsOrHeal':
      return u.shieldTurns >= Number(tr.turns ?? tr.shieldTurns ?? 3)
        || u.healsPctAccum >= Number(tr.healPctMaxHp || 0.8);
    case 'firstStrikesOrStuns':
      return (u.stunsApplied + u.firstStrikes) >= Number(tr.count || 2);
    case 'poisonStacksOrShieldAbsorb':
      return (u.poisonTicksApplied || 0) >= Number(tr.stacks ?? tr.ticks ?? 4)
        || (u.shieldAbsorbed || 0) >= maxHp * Number(tr.shieldAbsorbPct || 1.2);
    case 'hitsOrCounters':
      return (u.hitsLanded || 0) >= Number(tr.hits || 5)
        || (u.countersTriggered || 0) >= Number(tr.counters || 3);
    case 'burnStacksOrDmg':
      return (u.burnTicksApplied || 0) >= Number(tr.stacks || 5)
        || (u.dmgDealt || 0) >= maxHp * dmgPct(2.1);
    case 'hitsOnBuffedOrShielded':
      return (u.hitsOnBuffed || 0) >= Number(tr.count || tr.hits || 4);
    case 'critsOrDefShred':
      return (u.crits || 0) >= Number(tr.crits || 4)
        || Number(target.state?.defDebuffTotalPct || target.state?.defDebuffPct || 0) >= Number(tr.defShredPct || 0.24);
    case 'countersOrDmg':
      return (u.countersTriggered || 0) >= Number(tr.counters || 3)
        || ((u.dmgDealt || 0) + (u.dmgTaken || 0)) >= maxHp * dmgPct(1.9);
    case 'debuffsOrDmgTaken':
      return (u.debuffsApplied || 0) >= Number(tr.count ?? tr.debuffs ?? 4)
        || (u.dmgTaken || 0) >= maxHp * dmgPct(1.6);
    case 'shieldsOrCleanses':
      return (u.shieldEvents || 0) >= Number(tr.shields || 4)
        || (u.cleanses || 0) >= Number(tr.cleanses || 2);
    case 'healsOrShields':
      if (tr.heals != null || tr.shields != null) {
        return (u.healEvents || 0) >= Number(tr.heals || 3)
          || (u.shieldEvents || 0) >= Number(tr.shields || 3);
      }
      return ((u.healEvents || 0) + (u.shieldEvents || 0)) >= Number(tr.count || 4);
    case 'debuffsOrHealPct':
      return (u.debuffsApplied || 0) >= Number(tr.count ?? tr.debuffs ?? 4)
        || (u.healsPctAccum || 0) >= dmgPct(0.6);
    case 'debuffsOrLowEnemyHp':
      return (u.debuffsApplied || 0) >= Number(tr.count ?? tr.debuffs ?? 4)
        || (target.currentHp / targetMaxHp) <= Number(tr.enemyHpLt ?? tr.enemyHpBelow ?? 0.45);
    case 'shieldBreakOrDmg':
      return Boolean(u.enemyShieldBroken)
        || (u.dmgDealt || 0) >= maxHp * dmgPct(1.9);
    case 'shieldTurnsOrDmg':
      return (u.shieldTurns || 0) >= Number(tr.turns ?? tr.shieldTurns ?? 4)
        || (u.dmgDealt || 0) >= maxHp * dmgPct(1.75);
    case 'shieldsOrDmgTaken':
      return (u.shieldEvents || 0) >= Number(tr.shields || 4)
        || (u.dmgTaken || 0) >= maxHp * dmgPct(1.65);
    case 'healsOrDodges':
      if (tr.heals != null || tr.dodges != null) {
        return (u.healEvents || 0) >= Number(tr.heals || 3)
          || (u.dodges || 0) >= Number(tr.dodges || 2);
      }
      return ((u.healEvents || 0) + (u.dodges || 0)) >= Number(tr.count || 4);
    case 'dmgTakenOrOwnShieldBreak':
      return (u.dmgTaken || 0) >= maxHp * dmgPct(1.6)
        || Boolean(u.ownShieldBroken);
    default:
      return u.dmgDealt >= maxHp * 1.5;
  }
}

function getTargetDodgeForUltimate(target, actor = null, turnNumber = 1, opts = {}) {
  const lawSup = actor ? getLaw2OffensiveSuppression(actor, target, turnNumber, opts) : null;
  if (lawSup?.ignoreDodge) return 0;
  const targetV13 = (target?.state?.haxLockedTurns || 0) > 0 ? [] : getCombatantV13HaxList(target);
  let dodge = Number(target?.domainRuntime?.own?.buffs?.dodgeBonusPct || 0);
  for (const e of targetV13) {
    if (typeof e.dodgePct === 'number') dodge += e.dodgePct;
  }
  if (hasPet(target, 'thai_am_ngoc_tho')) dodge += 0.30;
  if (hasPet(target, 'phong_vu_tieu_tuoc')) dodge += 0.12;
  if (hasItem(target, 'soul_epic_5')) dodge += 0.25;
  if (hasItem(target, 'weapon_rare_4')) dodge += 0.10;
  if (hasItem(target, 'soul_common_2')) dodge += 0.05;
  // Ultimate giảm một nửa khả năng né thường trừ khi có ignoreDodge (né = 0)
  return Math.min(0.35, dodge * 0.5) * (lawSup?.dodgeMult ?? 1);
}

function amplifyStolenEffect(rawEffect = {}, amp = 1.25) {
  if (!rawEffect || typeof rawEffect !== 'object') return {};
  const ef = { ...rawEffect };
  delete ef.stealAndNullifyEnemyUlt;
  delete ef.stolenAmpMult;

  const mult = Number(amp) || 1.25;
  const round4 = (v) => Math.round(Number(v) * mult * 10000) / 10000;
  for (const key of ['trueMaxHpDmgPct', 'atkDmgPct', 'drainEnemyCurrHpPct', 'healMaxHpPct', 'restoreMissingHpPct', 'shieldMaxHpPct']) {
    if (ef[key] > 0) ef[key] = round4(ef[key]);
  }
  if (ef.defDebuffPct > 0) ef.defDebuffPct = Math.min(0.75, round4(ef.defDebuffPct));
  if (ef.burnPct > 0) ef.burnPct = Math.min(0.25, round4(ef.burnPct));
  if (ef.poisonPct > 0) ef.poisonPct = Math.min(0.25, round4(ef.poisonPct));
  if (ef.spdStealPct > 0) ef.spdStealPct = Math.min(0.50, round4(ef.spdStealPct));
  if (ef.healReductionPct > 0) ef.healReductionPct = Math.min(0.90, round4(ef.healReductionPct));
  if (ef.dmgRedPct > 0) ef.dmgRedPct = Math.min(0.75, round4(ef.dmgRedPct));
  if (ef.stunChance > 0) ef.stunChance = Math.min(1, round4(ef.stunChance));
  if (ef.addLinhMach > 0) ef.addLinhMach = Math.max(1, Math.round(Number(ef.addLinhMach) * mult));
  return ef;
}

function mergeSovereignAndStolenEffect(baseEffect = {}, enemyUltDef = null) {
  const cleanBase = { ...baseEffect };
  delete cleanBase.stealAndNullifyEnemyUlt;
  delete cleanBase.stolenAmpMult;

  if (!enemyUltDef?.effect || enemyUltDef.effect.stealAndNullifyEnemyUlt) {
    return cleanBase;
  }
  const stolen = amplifyStolenEffect(enemyUltDef.effect, baseEffect.stolenAmpMult || 1.25);
  const merged = { ...stolen, ...cleanBase };
  for (const [k, v] of Object.entries(stolen)) {
    if (typeof v === 'number' && v > 0) {
      merged[k] = Math.max(Number(cleanBase[k] || 0), v);
    } else if (typeof v === 'boolean' && v) {
      merged[k] = true;
    }
  }
  return merged;
}

function copyActiveDebuffsOntoTarget(actor, target, rng = Math.random) {
  const st = actor?.state;
  if (!st || !target?.state) return 0;
  let copiedCount = 0;

  if (st.isStunned) {
    const res = rollControlResist(target, rng, 'stun');
    if (!res.resisted) target.state.isStunned = true;
    copiedCount += 1;
  }
  if ((st.blindTurns || 0) > 0) {
    if (!isControlImmune(target, 'blind')) {
      target.state.blindTurns = Math.max(target.state.blindTurns || 0, Number(st.blindTurns));
    }
    copiedCount += 1;
  }
  const pKeys = Object.keys(st.poisonSources || {});
  if (pKeys.length > 0) {
    if (getDotResistance(target) < 1) {
      for (const k of pKeys) {
        const src = st.poisonSources[k];
        if (!src) continue;
        applyPoisonSource(target, `ult_reflect_${k}`, {
          pct: Number(src.pct || 0),
          scaling: src.scaling || null,
          turns: src.turns ?? 2,
          ignoresShield: src.ignoresShield !== false,
          label: src.label || k,
        });
      }
    }
    copiedCount += 1;
  } else if (st.poisonActive && (st.poisonPct > 0 || st.poisonScaling)) {
    if (getDotResistance(target) < 1) {
      applyPoisonSource(target, 'ult_reflect_poison', {
        pct: Number(st.poisonPct || 0),
        scaling: st.poisonScaling || null,
        turns: st.poisonTurns || 2,
        ignoresShield: st.poisonIgnoresShield !== false,
      });
    }
    copiedCount += 1;
  }

  const bKeys = Object.keys(st.burnSources || {});
  if (bKeys.length > 0) {
    if (getDotResistance(target) < 1) {
      for (const k of bKeys) {
        const src = st.burnSources[k];
        if (!src || src.turns <= 0 || src.pct <= 0) continue;
        applyBurnSource(target, `ult_reflect_${k}`, {
          pct: Number(src.pct),
          turns: Number(src.turns),
          mode: src.mode || 'max',
          ignoresShield: Boolean(src.ignoresShield),
          label: src.label || k,
        });
      }
    }
    copiedCount += 1;
  } else if ((st.burnTurns || 0) > 0 && (st.burnPct || 0) > 0) {
    if (getDotResistance(target) < 1) {
      applyBurnSource(target, 'ult_reflect_burn', {
        pct: Number(st.burnPct),
        turns: Number(st.burnTurns),
        mode: st.burnMode || 'max',
        ignoresShield: Boolean(st.burnIgnoresShield),
      });
    }
    copiedCount += 1;
  }

  const bucketMeta = [
    { key: 'atk', pctKey: 'atkDebuffPct', turnsKey: 'atkDebuffTurns', immuneKind: 'debuff' },
    { key: 'def', pctKey: 'defDebuffPct', turnsKey: 'defDebuffTurns', immuneKind: 'debuff' },
    { key: 'spd', pctKey: 'spdDebuffPct', turnsKey: 'spdDebuffTurns', immuneKind: 'slow' },
    { key: 'healRed', pctKey: 'healReductionPct', turnsKey: 'healReductionTurns', immuneKind: 'debuff' },
    { key: 'enemyDmg', pctKey: 'enemyDmgDebuffPct', turnsKey: 'enemyDmgDebuffTurns', immuneKind: 'debuff' },
    { key: 'enemyAcc', pctKey: 'enemyAccDebuffPct', turnsKey: 'enemyAccDebuffTurns', immuneKind: 'blind' },
  ];
  for (const bm of bucketMeta) {
    const map = st.debuffSources?.[bm.key];
    const mKeys = map ? Object.keys(map) : [];
    if (mKeys.length > 0) {
      if (!isControlImmune(target, bm.immuneKind)) {
        for (const k of mKeys) {
          const entry = map[k];
          if (!entry || entry.turns <= 0 || entry.pct <= 0) continue;
          applyDebuffSource(target, bm.key, `ult_reflect_${k}`, entry.pct, entry.turns);
        }
      }
      copiedCount += 1;
    } else if ((st[bm.turnsKey] || 0) > 0 && (st[bm.pctKey] || 0) > 0) {
      if (!isControlImmune(target, bm.immuneKind)) {
        applyDebuffSource(target, bm.key, `ult_reflect_${bm.key}`, Number(st[bm.pctKey]), Number(st[bm.turnsKey]));
      }
      copiedCount += 1;
    }
  }
  return copiedCount;
}

function applyUltimateEffects(actor, target, def, { rng, turnNumber = 1, fastMode = false, mode = null, dungeonRules = false } = {}) {
  const ef = def?.effect || {};
  const logs = fastMode ? null : [];
  const pushLog = (s) => { if (logs) logs.push(s); };
  let totalDamage = 0;
  let totalShieldAbsorbed = 0;
  let totalHeal = 0;
  const lawOpts = { mode, dungeonRules };
  const lawSup = getLaw2OffensiveSuppression(actor, target, turnNumber, lawOpts);
  const targetImmortal = lawSup.suppressImmortal ? false : isCombatantImmortal(target);
  const ptMods = actor?.phapTuongEffects?.mods || {};
  const ptUltScale = 1 + Math.max(0, Number(ptMods.ultimateGenesisScalePct || 0)) + Math.max(0, Number(ptMods.skillPurityScalePct || 0)) * 0.5;
  const sigSkillPowerMult = (1 + (Math.max(0, Number(actor?.signatureSetBonus?.skillPowerBonusPct || 0)) / 100)) * ptUltScale;
  const effAtkRatio = Number(ef.atkDmgPct || ef.atkRatio || 0);
  const effTrueAtkRatio = Number(ef.trueAtkRatio || 0);
  const effHealPct = Number(ef.healMaxHpPct || ef.healPct || 0);
  const effShieldPct = Number(ef.shieldMaxHpPct || ef.shieldPct || 0);

  // Phần tấn công lên mục tiêu (tôn trọng Bất Tử của mục tiêu trước cả phá khiên!)
  if (targetImmortal && (ef.destroyEnemyShield || ef.trueMaxHpDmgPct > 0 || effAtkRatio > 0 || effTrueAtkRatio > 0 || ef.drainEnemyCurrHpPct > 0)) {
    if (!fastMode) pushLog('Kim Thân Miễn Nhiễm ST');
  } else {
    if (ef.destroyEnemyShield && target.currentHp > 0 && !isLaw2Superior(target, actor, lawOpts)) {
      const shBefore = Number(target.shield || 0);
      if (shBefore > 0) {
        if (shBefore < (Number(target.maxHp || 1000) * 0.40)) {
          target.shield = 0;
          if (!fastMode) pushLog('Phá Sạch Khiên Địch');
        } else {
          const cut = Math.floor(shBefore * 0.60);
          target.shield = Math.max(0, shBefore - cut);
          if (!fastMode) pushLog('Phá 60% Khiên Địch');
        }
      }
    }

    // 1. Sát thương chuẩn theo % MaxHP địch (bỏ qua DEF/Khiên)
    if (ef.trueMaxHpDmgPct > 0) {
      const resist = lawSup.ignoreTrueDmgResist ? 0 : getTrueDamageResistPct(target, actor);
      const rawDmg = Math.max(100, Math.floor(target.maxHp * Number(ef.trueMaxHpDmgPct) * sigSkillPowerMult * (1 - resist)));
      const gRes = guardGenesisIncomingHpChange(target, rawDmg, turnNumber, {
        attacker: actor,
        minHp: 0,
        channel: 'ultimate_true',
        mode,
        dungeonRules,
      });
      const dmg = gRes.appliedLoss;
      totalDamage += dmg;
      if (!fastMode) pushLog(`ST Chuẩn -${dmg.toLocaleString('vi-VN')} HP`);
    }

    // 1b. Sát thương chuẩn theo % ATK (Trấn Bảo Tuyệt Kỹ)
    if (effTrueAtkRatio > 0 && target.currentHp > 0) {
      const resist = lawSup.ignoreTrueDmgResist ? 0 : getTrueDamageResistPct(target, actor);
      const rawTrueAtk = Math.max(80, Math.floor(Number(actor.atk || 500) * effTrueAtkRatio * sigSkillPowerMult * (1 - resist)));
      const gRes = guardGenesisIncomingHpChange(target, rawTrueAtk, turnNumber, {
        attacker: actor,
        minHp: 0,
        channel: 'ultimate_true',
        mode,
        dungeonRules,
      });
      const dmg = gRes.appliedLoss;
      totalDamage += dmg;
      if (!fastMode && dmg > 0) pushLog(`Trấn Chuẩn -${dmg.toLocaleString('vi-VN')} HP`);
    }

    // 2. Sát thương theo % ATK (hỗ trợ defScalePct + guaranteeCrit + defPierce + ignoreDodge + shieldPierce + ignoreDmgRed)
    const hasDefOnlyStrike = effAtkRatio <= 0 && Number(ef.defScalePct || 0) > 0;
    if ((effAtkRatio > 0 || hasDefOnlyStrike) && target.currentHp > 0) {
      const dodged = !ef.ignoreDodge && !lawSup.ignoreDodge && rng() < getTargetDodgeForUltimate(target, actor, turnNumber, lawOpts);
      if (dodged) {
        if (!fastMode) pushLog('Địch Né Tránh Đòn ATK');
      } else {
        const atkWithDef = hasDefOnlyStrike
          ? Math.floor(Number(actor.def || 0) * Number(ef.defScalePct))
          : (Number(actor.atk || 500) + (ef.defScalePct ? Math.floor(Number(actor.def || 0) * Number(ef.defScalePct)) : 0));
        const strikeMult = hasDefOnlyStrike ? 1.0 : effAtkRatio;
        const defPierce = Math.min(1, Math.max(0, Number(ef.defPierce || 0), lawSup.lawPen));
        const totalDefRed = Math.min(0.75, (target.state?.defDebuffPct || 0) + Number(target.domainRuntime?.incomingDebuffs?.defReductionPct || 0));
        const baseTargetDef = Math.max(0, Math.round(Number(target.def || 0) * (1 - totalDefRed)));
        const effTargetDef = Math.floor(baseTargetDef * (1 - defPierce));
        const defMit = effTargetDef / (effTargetDef + 10000);
        let baseDmg = Math.max(120, Math.floor(atkWithDef * 2.00 * strikeMult * sigSkillPowerMult * (1 - defMit)));
        if (ef.guaranteeCrit) {
          baseDmg = Math.floor(baseDmg * 1.75);
        }
        const rawDmgRed = (ef.ignoreDmgRed || lawSup.ignoreDmgRed) ? 0 : Math.min(0.65, Number(target.state?.damageReductionPct || 0));
        const effectiveIgnoreRed = ef.guaranteeCrit ? Math.max(0.25, ef.ignoreDmgRed ? 1 : 0) : (ef.ignoreDmgRed ? 1 : 0);
        const dmgRed = rawDmgRed * (1 - Math.max(effectiveIgnoreRed, lawSup.lawPen));
        const finalRaw = Math.max(120, Math.floor(baseDmg * (1 - dmgRed)));
        const pierce = Math.min(1, Math.max(0, Number(ef.shieldPierce || 0), lawSup.shieldPiercePct));
        const ultAbs = absorbDamageWithShield(target, finalRaw, {
          damageType: 'skill',
          channel: 'ultimate_skill',
          pierceRatio: pierce,
          minHp: 0,
          turnNumber,
          attacker: actor,
          mode,
          dungeonRules,
        });
        const absorbed = ultAbs.absorbed;
        const intoHp = ultAbs.hpLoss;
        totalDamage += intoHp;
        totalShieldAbsorbed += absorbed;
        if (!fastMode) pushLog(`-${intoHp.toLocaleString('vi-VN')} HP${absorbed > 0 ? ` *(khiên chặn ${absorbed.toLocaleString('vi-VN')})*` : ''}`);
      }
    }

    // 3. Rút % HP hiện tại của địch (hút máu)
    if (ef.drainEnemyCurrHpPct > 0 && target.currentHp > 0) {
      const rawDrain = Math.max(80, Math.floor(target.currentHp * Number(ef.drainEnemyCurrHpPct)));
      const gRes = guardGenesisIncomingHpChange(target, rawDrain, turnNumber, {
        attacker: actor,
        minHp: 0,
        channel: 'ultimate_drain',
        mode,
        dungeonRules,
      });
      const drain = gRes.appliedLoss;
      totalDamage += drain;
      const healed = applyHeal(actor, drain);
      totalHeal += healed;
      if (!fastMode) pushLog(`Hút Hồn -${drain.toLocaleString('vi-VN')} HP`);
    }
  }

  // 4. Hồi máu & Hồi theo % HP đã mất (bản thân)
  if (effHealPct > 0 && actor.currentHp > 0) {
    const healed = applyHeal(actor, actor.maxHp * effHealPct);
    if (healed > 0) {
      totalHeal += healed;
      if (!fastMode) pushLog(`Hồi +${healed.toLocaleString('vi-VN')} HP`);
    }
  }
  if (effShieldPct > 0 && actor.currentHp > 0 && !ef.shieldMaxHpPct) {
    const gainedSh = addShield(actor, actor.maxHp * effShieldPct);
    if (gainedSh > 0 && !fastMode) pushLog(`Khiên +${gainedSh.toLocaleString('vi-VN')}`);
  }
  if (ef.restoreMissingHpPct > 0 && actor.currentHp > 0) {
    const missing = Math.max(0, actor.maxHp - actor.currentHp);
    const healed = applyHeal(actor, missing * Number(ef.restoreMissingHpPct));
    if (healed > 0) {
      totalHeal += healed;
      if (!fastMode) pushLog(`Phục Sinh +${healed.toLocaleString('vi-VN')} HP`);
    }
  }

  // 5. Tạo Khiên % MaxHP bản thân (dùng addShield chuẩn hóa — tôn trọng antiShieldTurns & Buff Vực!)
  if (ef.shieldMaxHpPct > 0 && actor.currentHp > 0) {
    const sh = addShield(actor, actor.maxHp * Number(ef.shieldMaxHpPct));
    if (sh > 0) {
      if (!fastMode) pushLog(`+${sh.toLocaleString('vi-VN')} Khiên`);
    }
  }

  // 6. Thanh tẩy toàn bộ debuff bản thân (nếu có reflectAllDebuffs thì giữ debuff tới Bước 10 để phản trước khi cleanse!)
  let cleansedSelf = false;
  if (ef.cleanseAll && !ef.reflectAllDebuffs && actor.currentHp > 0) {
    cleanseCombatantDebuffs(actor, 99, turnNumber);
    cleansedSelf = true;
    if (!fastMode) pushLog('Thanh Tẩy Toàn Bộ Debuff');
  }

  // 7. Giảm sát thương nhận vào
  if (ef.dmgRedPct > 0 && actor.currentHp > 0) {
    actor.state.damageReductionPct = Math.max(Number(actor.state.damageReductionPct || 0), Number(ef.dmgRedPct));
    actor.state.damageReductionTurns = Math.max(Number(actor.state.damageReductionTurns || 0), Number(ef.dmgRedTurns || 2));
    if (!fastMode) pushLog(`Giảm ${Math.round(ef.dmgRedPct * 100)}% ST (${ef.dmgRedTurns || 2}h)`);
  }

  // 8. Xóa buff địch (Strip all enemy buffs / shield — tôn trọng Bất Tử & Định Luật 2!)
  if (ef.stripAllBuffs && target.currentHp > 0 && !targetImmortal && !isLaw2Superior(target, actor, lawOpts)) {
    target.shield = 0;
    if (target.state) {
      if ((target.state.atkBonusApplied || 0) > 0) {
        target.atk = Math.max(50, target.atk - target.state.atkBonusApplied);
        target.state.atkBonusApplied = 0;
      }
      if ((target.state.defBonusApplied || 0) > 0) {
        target.def = Math.max(50, target.def - target.state.defBonusApplied);
        target.state.defBonusApplied = 0;
      }
      target.state.atkStacks = 0;
      target.state.atkStacksBySource = {};
      target.state.defStacks = 0;
      target.state.damageReductionTurns = 0;
      target.state.damageReductionPct = 0;
      target.state.earlySpdBonusTurns = 0;
      target.state.earlySpdBonusPct = 0;
      target.state.stunImmuneTurns = 0;
    }
    if (!fastMode) pushLog('Xóa Sạch Buff Địch');
  }

  // 9. Tích tầng Linh Mạch (qua addDomainEnergy chuẩn hóa trần 20)
  if (ef.addLinhMach > 0) {
    const lmRes = addDomainEnergy(actor, ef.addLinhMach);
    if (!fastMode) {
      if (lmRes.indestructible) {
        pushLog('Linh Mạch ∞ Bất Hoại');
      } else if (lmRes.added > 0) {
        pushLog(`+${lmRes.added} Linh Mạch`);
      }
    }
  }

  // 10. Debuff địch (tôn trọng Bất Tử, Kháng CC, Kháng DoT & cộng dồn theo nguồn!)
  if (target.currentHp > 0 && target.state && !targetImmortal) {
    const ultSrc = def.id || 'ultimate';
    if (ef.defDebuffPct > 0 && !isControlImmune(target, 'debuff')) {
      applyDebuffSource(target, 'def', ultSrc, Number(ef.defDebuffPct), Number(ef.defDebuffTurns || 2));
      if (!fastMode) pushLog(`Giảm ${Math.round(ef.defDebuffPct * 100)}% DEF`);
    }
    if (ef.atkDebuffPct > 0 && !isControlImmune(target, 'debuff')) {
      applyDebuffSource(target, 'atk', ultSrc, Number(ef.atkDebuffPct), Number(ef.atkDebuffTurns || 2));
      if (!fastMode) pushLog(`Giảm ${Math.round(ef.atkDebuffPct * 100)}% ATK`);
    }
    if (ef.spdDebuffPct > 0 && !isControlImmune(target, 'slow')) {
      applyDebuffSource(target, 'spd', ultSrc, Number(ef.spdDebuffPct), Number(ef.spdDebuffTurns || 2));
      if (!fastMode) pushLog(`Giảm ${Math.round(ef.spdDebuffPct * 100)}% SPD`);
    }
    if (ef.freezeTurns > 0) {
      const res = rollControlResist(target, rng, 'freeze');
      if (!res.resisted) {
        target.state.isStunned = true;
        if (!fastMode) pushLog('Đóng Băng (Mất Lượt)');
      } else {
        if (!fastMode) pushLog(`${res.source} (Kháng Đóng Băng)`);
      }
    } else if (ef.freezeChance > 0 && rng() < Number(ef.freezeChance)) {
      const res = rollControlResist(target, rng, 'freeze');
      if (!res.resisted) {
        target.state.isStunned = true;
        if (!fastMode) pushLog('Đóng Băng (Mất Lượt)');
      } else {
        if (!fastMode) pushLog(`${res.source} (Kháng Đóng Băng)`);
      }
    }
    if (ef.stunChance > 0 && rng() < Number(ef.stunChance)) {
      const res = rollControlResist(target, rng, 'stun');
      if (!res.resisted) {
        target.state.isStunned = true;
        if (!fastMode) pushLog('Choáng Lôi Phạt');
      } else {
        if (!fastMode) pushLog(`${res.source} (Kháng Choáng)`);
      }
    }
    if (ef.burnPct > 0 && getDotResistance(target) < 1) {
      applyBurnSource(target, ultSrc, {
        pct: Number(ef.burnPct),
        turns: Number(ef.burnTurns || 2),
        mode: 'max',
        ignoresShield: ef.burnIgnoresShield !== undefined ? Boolean(ef.burnIgnoresShield) : true,
        label: def.name,
      });
      if (!fastMode) pushLog(`Thiêu Đốt ${Math.round(ef.burnPct * 100)}% MaxHP`);
    }
    if (ef.poisonPct > 0 && getDotResistance(target) < 1) {
      applyPoisonSource(target, ultSrc, {
        pct: Number(ef.poisonPct),
        turns: Number(ef.poisonTurns || 2),
        label: def.name,
      });
      if (!fastMode) pushLog(`Trúng Độc ${Math.round(ef.poisonPct * 100)}%`);
    }
    if (ef.healReductionPct > 0 && !isControlImmune(target, 'debuff')) {
      applyDebuffSource(target, 'healRed', ultSrc, Number(ef.healReductionPct), Number(ef.healReductionTurns || 2));
      if (!fastMode) pushLog(`Giảm ${Math.round(ef.healReductionPct * 100)}% Hồi Máu`);
    }
    if (ef.spdStealPct > 0 && !isLaw2Superior(target, actor, lawOpts)) {
      const res = rollControlResist(target, rng, 'steal');
      if (!res.resisted) {
        const stealAmt = Math.round(Number(target.baseSpd || target.spd || 300) * Number(ef.spdStealPct));
        target.spd = Math.max(50, Number(target.spd || 300) - stealAmt);
        actor.spd = Number(actor.spd || 300) + stealAmt;
        if (!fastMode) pushLog(`Cướp ${Math.round(ef.spdStealPct * 100)}% SPD`);
      }
    }
    if (ef.bleedPct > 0 && getDotResistance(target) < 1) {
      applyBurnSource(target, `${ultSrc}_bleed`, {
        pct: Number(ef.bleedPct),
        turns: Number(ef.bleedTurns || 2),
        mode: 'max',
        ignoresShield: true,
        label: 'Chảy Máu',
      });
      if (!fastMode) pushLog(`Chảy Máu ${Math.round(ef.bleedPct * 100)}% MaxHP`);
    }
    if (ef.stealAtkDefPct > 0 && !isLaw2Superior(target, actor, lawOpts) && !isControlImmune(target, 'steal')) {
      const stAtk = Math.floor(Number(target.atk || 0) * Number(ef.stealAtkDefPct));
      const stDef = Math.floor(Number(target.def || 0) * Number(ef.stealAtkDefPct));
      target.atk = Math.max(50, target.atk - stAtk);
      target.def = Math.max(50, target.def - stDef);
      actor.atk += stAtk;
      actor.def += stDef;
      if (!fastMode) pushLog(`Cướp ${Math.round(ef.stealAtkDefPct * 100)}% ATK/DEF`);
    }
    if (ef.blindTurns > 0 && !isLaw2Superior(target, actor, lawOpts) && !isControlImmune(target, 'blind')) {
      target.state.blindTurns = Math.max(target.state.blindTurns || 0, Number(ef.blindTurns));
      if (!fastMode) pushLog(`Mù ${ef.blindTurns} Hiệp`);
    }
    if (ef.enemyDmgDebuffPct > 0 && !isControlImmune(target, 'debuff')) {
      applyDebuffSource(target, 'enemyDmg', ultSrc, Number(ef.enemyDmgDebuffPct), Number(ef.enemyDmgDebuffTurns || 2));
      if (!fastMode) pushLog(`Giảm ${Math.round(ef.enemyDmgDebuffPct * 100)}% ST Địch`);
    }
    if (ef.reflectAllDebuffs) {
      copyActiveDebuffsOntoTarget(actor, target, rng);
      const cl = cleanseCombatantDebuffs(actor, 99, turnNumber);
      cleansedSelf = true;
      if (cl.length > 0 && !fastMode) pushLog(`Phản Ngược ${cl.length} Debuff`);
    }
    if (ef.stripBuffCount > 0 && !targetImmortal && !isLaw2Superior(target, actor, lawOpts)) {
      let left = Number(ef.stripBuffCount);
      if (left > 0 && !targetImmortal && target.shield > 0) { target.shield = 0; left -= 1; }
      if (left > 0 && target.state.damageReductionTurns > 0) { target.state.damageReductionTurns = 0; target.state.damageReductionPct = 0; left -= 1; }
      if (!fastMode) pushLog(`Xóa ${ef.stripBuffCount} Buff Địch`);
    }
  }
  if (ef.cleanseAll && !cleansedSelf && actor.currentHp > 0) {
    cleanseCombatantDebuffs(actor, 99, turnNumber);
    if (!fastMode) pushLog('Thanh Tẩy Toàn Bộ Debuff');
  }

  // 11. Buff bản thân thêm của Ultimate (Né, ATK/DEF/SPD, Kháng ST chuẩn, Khiên Phản, Hút máu Ult)
  if (actor.currentHp > 0 && actor.state) {
    if (ef.lifestealUltPct > 0 && totalDamage > 0) {
      const hUlt = applyHeal(actor, totalDamage * Number(ef.lifestealUltPct));
      if (hUlt > 0) {
        totalHeal += hUlt;
        if (!fastMode) pushLog(`Hút Máu Tuyệt Kỹ +${hUlt.toLocaleString('vi-VN')} HP`);
      }
    }
    if (ef.guaranteeDodgeNextHit) {
      actor.state.guaranteedDodgeHits = Math.max(actor.state.guaranteedDodgeHits || 0, 1);
      if (!fastMode) pushLog('Né 100% Đòn Kế');
    }
    if (ef.dodgeBuffPct > 0) {
      actor.state.ultDodgeBuffPct = Math.max(actor.state.ultDodgeBuffPct || 0, Number(ef.dodgeBuffPct));
      actor.state.ultDodgeBuffTurns = Math.max(actor.state.ultDodgeBuffTurns || 0, Number(ef.dodgeBuffTurns || 1));
      if (!fastMode) pushLog(`+${Math.round(ef.dodgeBuffPct * 100)}% Né`);
    }
    if (ef.trueDmgResistBuffPct > 0) {
      actor.state.ultTrueDmgResistPct = Math.max(actor.state.ultTrueDmgResistPct || 0, Number(ef.trueDmgResistBuffPct));
      actor.state.ultTrueDmgResistTurns = Math.max(actor.state.ultTrueDmgResistTurns || 0, Number(ef.trueDmgResistBuffTurns || 2));
      if (!fastMode) pushLog(`+${Math.round(ef.trueDmgResistBuffPct * 100)}% Kháng ST Chuẩn`);
    }
    if (ef.shieldReflectPct > 0) {
      actor.state.ultShieldReflectPct = Math.max(actor.state.ultShieldReflectPct || 0, Number(ef.shieldReflectPct));
      actor.state.ultShieldReflectTurns = Math.max(actor.state.ultShieldReflectTurns || 0, Number(ef.shieldReflectTurns || 2));
      if (!fastMode) pushLog(`Khiên Phản ${Math.round(ef.shieldReflectPct * 100)}% ST`);
    }
    if (ef.atkBuffPct > 0 && !actor.state.ultAtkBuff) {
      const addA = Math.floor(actor.atk * Number(ef.atkBuffPct));
      actor.atk += addA;
      actor.state.ultAtkBuff = { amount: addA, turns: Number(ef.atkBuffTurns || 2) };
      if (!fastMode) pushLog(`+${Math.round(ef.atkBuffPct * 100)}% ATK`);
    }
    if (ef.defBuffPct > 0 && !actor.state.ultDefBuff) {
      const addD = Math.floor(actor.def * Number(ef.defBuffPct));
      actor.def += addD;
      actor.state.ultDefBuff = { amount: addD, turns: Number(ef.defBuffTurns || 2) };
      if (!fastMode) pushLog(`+${Math.round(ef.defBuffPct * 100)}% DEF`);
    }
    if (ef.spdBuffPct > 0 && !actor.state.ultSpdBuff) {
      const addS = Math.floor(actor.spd * Number(ef.spdBuffPct));
      actor.spd += addS;
      actor.state.ultSpdBuff = { amount: addS, turns: Number(ef.spdBuffTurns || 2) };
      if (!fastMode) pushLog(`+${Math.round(ef.spdBuffPct * 100)}% SPD`);
    }
    if (ef.sustainedAura && typeof ef.sustainedAura === 'object' && actor.state.ultimate) {
      if (!Array.isArray(actor.state.ultimate.activeAuras)) actor.state.ultimate.activeAuras = [];
      const srcId = def.id || 'ultimate_sustained';
      const dur = Math.max(1, Number(ef.sustainedAura.durationTurns || 3));
      const existing = actor.state.ultimate.activeAuras.find((a) => a.sourceId === srcId);
      if (existing) {
        existing.turnsLeft = dur;
        existing.cfg = ef.sustainedAura;
      } else {
        actor.state.ultimate.activeAuras.push({ sourceId: srcId, turnsLeft: dur, cfg: ef.sustainedAura });
      }
      if (!fastMode) pushLog(`Khai Mở ${ef.sustainedAura.label || def.name} (${dur}h Duy Trì)`);
    }
  }

  if (totalDamage + totalShieldAbsorbed > 0 && target?.state?.ultimate?.active) {
    target.state.ultimate.dmgTaken += (totalDamage + totalShieldAbsorbed);
  }

  // Check Lethal Interception nếu target/actor về 0 HP sau Ultimate
  for (const ev of resolveLethalForUnits([target, actor], (u) => (u === target ? actor : target), rng, turnNumber, lawOpts)) {
    if (ev?.skill && !fastMode) pushLog(ev.skill);
  }

  return {
    damage: totalDamage,
    shieldAbsorbed: totalShieldAbsorbed,
    healAmt: totalHeal,
    logs: logs || [],
  };
}

/**
 * Thử kích hoạt Skill Ultimate nếu đủ điều kiện & hết cooldown.
 * Hỗ trợ cơ chế Vô Hiệu Hóa & Cướp Ultimate đối phương của Cửu Vĩ Hồng Hồ (Fuyumi) không lặp vô hạn.
 */
export function tryTriggerUltimate(actor, target, options = {}) {
  if (!isUltimateReadyToFire(actor, target)) {
    return { triggered: false };
  }

  const rng = typeof options.rng === 'function' ? options.rng : Math.random;
  const turnNumber = Number(options.turnNumber || 1);
  const fastMode = Boolean(options.fastMode);
  const mode = options.mode || null;
  const dungeonRules = Boolean(options.dungeonRules);
  const u = actor.state.ultimate;
  const def = u.ultDef;
  const ef = def.effect || {};
  const targetUlt = target?.state?.ultimate;

  const canTargetIntercept = Boolean(
    targetUlt?.active
    && targetUlt?.ultDef?.effect?.stealAndNullifyEnemyUlt
    && actor.id !== target.id
    && !ef.stealAndNullifyEnemyUlt
    && !options._skipInterception
  );

  if (canTargetIntercept) {
    const stolenDef = {
      ...def,
      id: `stolen_${def.id}`,
      name: `Cướp Đạo • ${def.name}`,
      effect: amplifyStolenEffect(ef, targetUlt.ultDef.effect.stolenAmpMult || 1.25),
    };
    const genUltDelay = Math.max(0, Number(actor.state?.genesis?.ultCooldownDelay || 0));
    if (actor.state?.genesis) actor.state.genesis.ultCooldownDelay = 0;
    u.cooldown = Math.max(1, Number(def.cooldownTurns || 4)) + genUltDelay;
    u.nullifiedCount = Number(u.nullifiedCount || 0) + 1;
    resetAccumulators(u);

    const res = applyUltimateEffects(target, actor, stolenDef, { rng, turnNumber, fastMode, mode, dungeonRules });
    targetUlt.triggerCount += 1;

    return {
      triggered: true,
      nullifiedAndStolen: true,
      interceptorId: target.id,
      interceptorName: target.name,
      interceptorPetName: target.petName,
      stolenFromId: actor.id,
      stolenFromName: actor.name,
      ultimateId: stolenDef.id,
      ultimateName: `VÔ HIỆU & CƯỚP ULTIMATE (${def.name})`,
      triggerCount: targetUlt.triggerCount,
      cooldownTurns: u.cooldown,
      damage: res.damage,
      shieldAbsorbed: res.shieldAbsorbed,
      healAmt: res.healAmt,
      logs: fastMode ? [] : [`Vô Hiệu Hóa [${def.name}] của ${actor.petName}`, ...res.logs],
      ko: actor.currentHp === 0,
    };
  }

  let activeDef = def;
  const prefixLogs = [];
  if (ef.stealAndNullifyEnemyUlt) {
    if (targetUlt?.active && targetUlt?.ultDef?.effect?.stealAndNullifyEnemyUlt) {
      const mirrorClean = { ...ef };
      delete mirrorClean.stealAndNullifyEnemyUlt;
      delete mirrorClean.stolenAmpMult;
      activeDef = { ...def, name: `${def.name} (Hồng Mông Tương Ánh)`, effect: mirrorClean };
      if (!fastMode) prefixLogs.push('Hồng Mông Tương Ánh (Chống Cướp Lặp)');
    } else if (targetUlt?.active && targetUlt?.ultDef) {
      activeDef = {
        ...def,
        name: `${def.name} × Cướp [${targetUlt.ultDef.name}]`,
        effect: mergeSovereignAndStolenEffect(ef, targetUlt.ultDef),
      };
      targetUlt.cooldown = Math.max(Number(targetUlt.cooldown || 0), Number(targetUlt.ultDef.cooldownTurns || 4));
      targetUlt.nullifiedCount = Number(targetUlt.nullifiedCount || 0) + 1;
      resetAccumulators(targetUlt);
      if (!fastMode) prefixLogs.push(`Đoạt Ấn [${targetUlt.ultDef.name}] (Khóa ${targetUlt.cooldown}h)`);
    } else {
      const cleanEf = { ...ef };
      delete cleanEf.stealAndNullifyEnemyUlt;
      delete cleanEf.stolenAmpMult;
      activeDef = { ...def, effect: cleanEf };
    }
  }

  const res = applyUltimateEffects(actor, target, activeDef, { rng, turnNumber, fastMode, mode, dungeonRules });
  u.triggerCount += 1;
  const genOwnDelay = Math.max(0, Number(actor.state?.genesis?.ultCooldownDelay || 0));
  if (actor.state?.genesis) actor.state.genesis.ultCooldownDelay = 0;
  u.cooldown = Math.max(1, Number(activeDef.cooldownTurns || 4)) + genOwnDelay;
  resetAccumulators(u);

  return {
    triggered: true,
    ultimateId: activeDef.id,
    ultimateName: activeDef.name,
    triggerCount: u.triggerCount,
    cooldownTurns: u.cooldown,
    damage: res.damage,
    shieldAbsorbed: res.shieldAbsorbed,
    healAmt: res.healAmt,
    logs: fastMode ? [] : [...prefixLogs, ...res.logs],
    ko: target.currentHp === 0,
  };
}

/**
 * Kích hoạt Tuyệt Kỹ Trấn Bảo Cứu Cực (Dạng 2: Thức Tỉnh Chân Thần & Dạng 3: Đỉnh Cao Hồn Nguyên).
 * Khi kích hoạt Set 3/3 (synchronizedAll3), các Trấn Bảo cùng đồng kích đồng bộ trong cùng lượt!
 * Sai chủ nhân (Dormant Stage 0) hoặc Dạng 1: 0 Tuyệt Kỹ Trấn Bảo.
 */
export function tryTriggerSignatureRelicUltimates(actor, target, options = {}) {
  if (!actor || !target || actor.currentHp <= 0 || target.currentHp <= 0) return [];
  const relicUlts = getActiveSignatureRelicUltimates(actor);
  if (relicUlts.length === 0) return [];
  const rng = typeof options.rng === 'function' ? options.rng : Math.random;
  const turnNumber = Number(options.turnNumber || 1);
  const fastMode = Boolean(options.fastMode);
  const mode = options.mode || null;
  const dungeonRules = Boolean(options.dungeonRules);

  if (!actor.state) actor.state = {};
  if (!actor.state.ultimate) actor.state.ultimate = createUltimateState(null, false);
  const u = actor.state.ultimate;
  if (!u.relicCooldowns) u.relicCooldowns = {};
  if (!u.relicTriggerCounts) u.relicTriggerCounts = {};

  const fired = [];
  const syncAll3 = Boolean(actor.signatureSetBonus?.synchronizedAll3);
  for (const rDef of relicUlts) {
    if (actor.currentHp <= 0 || target.currentHp <= 0) break;
    const cdLeft = Number(u.relicCooldowns[rDef.itemId] || 0);
    if (cdLeft > 0) continue;
    const res = applyUltimateEffects(actor, target, rDef, { rng, turnNumber, fastMode, mode, dungeonRules });
    u.relicTriggerCounts[rDef.itemId] = Number(u.relicTriggerCounts[rDef.itemId] || 0) + 1;
    u.relicCooldowns[rDef.itemId] = Math.max(1, Number(rDef.cooldownTurns || 3));
    fired.push({
      triggered: true,
      isSignatureRelicUltimate: true,
      itemId: rDef.itemId,
      slot: rDef.slot,
      stage: rDef.stage,
      ultimateId: rDef.id,
      ultimateName: rDef.name,
      triggerCount: u.relicTriggerCounts[rDef.itemId],
      cooldownTurns: u.relicCooldowns[rDef.itemId],
      synchronized: syncAll3,
      damage: res.damage,
      shieldAbsorbed: res.shieldAbsorbed,
      healAmt: res.healAmt,
      logs: fastMode ? [] : res.logs,
      ko: target.currentHp === 0,
    });
    if (!syncAll3) break;
  }
  return fired;
}
