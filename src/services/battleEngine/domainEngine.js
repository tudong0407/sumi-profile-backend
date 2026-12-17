/**
 * src/services/battleEngine/domainEngine.js
 * Hệ thống Lãnh Địa (Linh Vực • Thần Thức • Thần Cảnh) kích hoạt từ Hiệp 2 trong mọi trận đấu.
 * v1.4 Nâng cấp:
 * - Debuff Cấp 2 « Đạo Áp » cho toàn bộ 16 Linh Vực Thần Thoại & Tối Thượng:
 *   Chỉ kích hoạt ở đầu hiệp kế tiếp sau khi đánh vỡ Linh Vực đang hoạt động của đối thủ
 *   (KHÔNG kích nếu địch vốn không mang Linh Vực). Duy trì 1-2 lượt (Thần Thoại Thường)
 *   hoặc tối đa 3 lượt (Thần Thoại Độc Nhất & Tối Thượng), mạnh hơn debuff gốc +20%..+30%.
 * - Hook chuẩn `drainEnemyDomainEnergy()` cho tương lai gắn Vũ Khí / Pet có HAX bào mòn Linh Mạch địch.
 */

import { V13_DOMAIN_ELEMENTS } from '../../data/v13ExpansionCatalog.js';
import { V14_DAO_AP_CONFIG } from '../../data/v14ExpansionCatalog.js';
import { em, domainElementEmoji, senseEmoji, realmEmojiById } from '../../config/emojiHelper.js';
import {
  absorbDamageWithShield,
  cleanseCombatantDebuffs,
  getDotResistance,
  isCombatantImmortal,
} from './haxEngine.js';
import {
  guardGenesisIncomingHpChange,
  isLaw2Superior,
} from './genesisEngine.js';
import {
  isVampirePetType,
  isVampireSignatureDomainItem,
} from '../../data/v30VampireCatalog.js';

export const DOMAIN_MODIFIER_KEYS = Object.freeze({
  buffs: Object.freeze([
    'defPiercePct',
    'shieldPiercePct',
    'haxProcBonusPct',
    'haxDamageBonusPct',
    'dodgeBonusPct',
    'lifestealPct',
    'shieldStrengthBonusPct',
    'controlResistPct',
    'trueDmgResistPct',
    'critResistPct',
    'reflectResistPct',
    'cleansePerTurn',
    'dotResistPct',
    'dodgeIgnorePct',
    'defToAtkPct',
  ]),
  debuffs: Object.freeze([
    'defReductionPct',
    'accuracyDownPct',
    'healReductionPct',
    'dotMaxHpPct',
    'critTakenBonusPct',
    'shieldDecayPct',
    'haxFailPct',
    'maxHpCutPct',
    'enemyShieldCapReductionPct',
  ]),
});

function getEquipDomainBonuses(combatantOrEquip) {
  let extraEnergy = 0;
  let buffBonusPct = 0;
  let debuffBonusPct = 0;
  let drainResistChance = 0;

  const eq = combatantOrEquip?.equipment || combatantOrEquip || {};
  const pieces = Array.isArray(eq) ? eq : [eq.weapon, eq.gem, eq.soul];
  for (const piece of pieces) {
    if (!piece) continue;
    const id = String(piece.item_id || '').toLowerCase();
    if (id === 'gem_mythic_22') extraEnergy += 1;
    if (id === 'gem_unique_10') {
      extraEnergy += 1;
      drainResistChance += 0.25;
      buffBonusPct += 0.10;
    }
    if (id === 'weapon_mythic_6') buffBonusPct += 0.15;
    if (id === 'weapon_mythic_18') buffBonusPct += 0.10;
    if (id === 'weapon_unique_10') {
      buffBonusPct += 0.20;
      debuffBonusPct += 0.10;
    }
    if (id === 'soul_mythic_20') debuffBonusPct += 0.12;
    if (id === 'soul_unique_10') {
      extraEnergy += 2;
      debuffBonusPct += 0.20;
    }
  }
  return { extraEnergy, buffBonusPct, debuffBonusPct, drainResistChance: Math.min(0.95, drainResistChance) };
}

export const DOMAIN_ENERGY_HARD_CAP = 20;

export function computeEffectiveDomainEnergy({ domain, sense = null, equipment = null, setBonus = null, signatureSetBonus = null } = {}) {
  if (!domain) {
    return {
      hasDomain: false,
      isInfinite: false,
      baseEnergy: 0,
      senseBonus: 0,
      extraFromEquip: 0,
      extraFromSet: 0,
      extraFromSignatureSet: 0,
      rawTotalEnergy: 0,
      capped: false,
      totalEnergy: 0,
      eqBonuses: { extraEnergy: 0, buffBonusPct: 0, debuffBonusPct: 0, drainResistChance: 0 },
      label: 'Chưa khai mở',
    };
  }
  const eqBonuses = getEquipDomainBonuses(equipment);
  const isInfinite = Boolean(domain.is_exclusive_fuyumi) || Number(domain.base_energy) >= 999 || Number(sense?.bonus_energy) >= 999;
  if (isInfinite) {
    return {
      hasDomain: true,
      isInfinite: true,
      baseEnergy: 999,
      senseBonus: 0,
      extraFromEquip: 0,
      extraFromSet: 0,
      extraFromSignatureSet: 0,
      rawTotalEnergy: 999,
      capped: false,
      totalEnergy: 999,
      eqBonuses,
      label: '∞ (Bất Hoại)',
    };
  }
  const baseEnergy = Number(domain.base_energy || 3);
  const senseBonus = Number(sense?.bonus_energy || 0);
  const extraFromEquip = Number(eqBonuses.extraEnergy || 0);
  const extraFromSet = Number(setBonus?.bonusStartingLinhMach || 0);
  const extraFromSignatureSet = Number(signatureSetBonus?.bonusStartingLinhMach || 0);
  const rawTotalEnergy = baseEnergy + senseBonus + extraFromEquip + extraFromSet + extraFromSignatureSet;
  const capped = rawTotalEnergy > DOMAIN_ENERGY_HARD_CAP;
  const totalEnergy = Math.min(DOMAIN_ENERGY_HARD_CAP, rawTotalEnergy);
  return {
    hasDomain: true,
    isInfinite: false,
    baseEnergy,
    senseBonus,
    extraFromEquip,
    extraFromSet,
    extraFromSignatureSet,
    rawTotalEnergy,
    capped,
    totalEnergy,
    eqBonuses,
    label: `${totalEnergy} Linh Mạch`,
  };
}

export function addDomainEnergy(combatant, amount) {
  const domSide = combatant?.domainRuntime?.side;
  if (!domSide || !domSide.hasDomain || !domSide.activated || Number(domSide.energy || 0) <= 0) {
    return {
      added: 0,
      energy: Number(domSide?.energy || 0),
      maxEnergy: Number(domSide?.maxEnergy || 0),
      capped: false,
      indestructible: Boolean(domSide?.indestructible),
    };
  }
  if (domSide.indestructible) {
    return {
      added: 0,
      energy: domSide.energy,
      maxEnergy: domSide.maxEnergy,
      capped: false,
      indestructible: true,
    };
  }
  const gain = Math.max(0, Math.floor(Number(amount) || 0));
  if (gain <= 0) {
    return {
      added: 0,
      energy: domSide.energy,
      maxEnergy: domSide.maxEnergy,
      capped: domSide.energy >= DOMAIN_ENERGY_HARD_CAP,
      indestructible: false,
    };
  }
  const prevEnergy = Number(domSide.energy || 0);
  const nextEnergy = Math.min(DOMAIN_ENERGY_HARD_CAP, prevEnergy + gain);
  const added = Math.max(0, nextEnergy - prevEnergy);
  domSide.energy = nextEnergy;
  domSide.maxEnergy = Math.min(DOMAIN_ENERGY_HARD_CAP, Math.max(Number(domSide.maxEnergy || 0), nextEnergy));
  if (combatant.domainRuntime?.own) {
    combatant.domainRuntime.own.energy = domSide.energy;
    combatant.domainRuntime.own.maxEnergy = domSide.maxEnergy;
  }
  return {
    added,
    energy: domSide.energy,
    maxEnergy: domSide.maxEnergy,
    capped: domSide.energy >= DOMAIN_ENERGY_HARD_CAP,
    indestructible: false,
  };
}

function getDaoApConfigForDomain(domain) {
  if (!domain) return null;
  return domain.dao_ap || V14_DAO_AP_CONFIG[domain.domain_id] || null;
}

export function createDomainCombatSide(combatant) {
  const loadout = combatant?.domainLoadout || {};
  const domain = loadout.domain || null;
  const sense = loadout.sense || null;
  const realm = loadout.realm || null;
  const eqBonuses = getEquipDomainBonuses(combatant);

  if (!domain) {
    return {
      hasDomain: false,
      domain: null,
      sense: null,
      realm: null,
      activated: false,
      indestructible: false,
      maxEnergy: 0,
      energy: 0,
      eqBonuses,
      appliedMaxHpCutPct: 0,
      originalMaxHp: Number(combatant?.maxHp || 0),
      daoApArmed: false,
      daoApActiveTurns: 0,
      daoApUsed: false,
      isVampireHuyetVuc: false,
      vampExtraDrainThisTurn: 0,
      vampDrainCapPerTurn: 2,
      vampModeShock: false,
      vampModeShockTurn: 0,
      hadEnemyDomainAtStart: false,
    };
  }

  const energyCalc = computeEffectiveDomainEnergy({
    domain,
    sense,
    equipment: combatant?.equipment,
    setBonus: combatant?.setBonus,
    signatureSetBonus: combatant?.signatureSetBonus,
  });

  return {
    hasDomain: true,
    domain,
    sense,
    realm,
    activated: false,
    indestructible: energyCalc.isInfinite,
    maxEnergy: energyCalc.totalEnergy,
    energy: energyCalc.totalEnergy,
    eqBonuses: energyCalc.eqBonuses,
    appliedMaxHpCutPct: 0,
    originalMaxHp: Number(combatant?.maxHp || 0),
    daoApArmed: false,
    daoApActiveTurns: 0,
    daoApUsed: false,
    isVampireHuyetVuc: Boolean(isVampireSignatureDomainItem(domain)),
    vampExtraDrainThisTurn: 0,
    vampDrainCapPerTurn: 2,
    vampModeShock: false,
    vampModeShockTurn: 0,
    hadEnemyDomainAtStart: false,
  };
}

export function initDomainBattleState(attacker, defender) {
  const state = {
    attacker: createDomainCombatSide(attacker),
    defender: createDomainCombatSide(defender),
    activatedAtTurn2: false,
  };
  state.attacker.hadEnemyDomainAtStart = Boolean(state.defender.hasDomain);
  state.defender.hadEnemyDomainAtStart = Boolean(state.attacker.hasDomain);
  if (attacker) attacker.domainRuntime = { modifiers: null, side: state.attacker };
  if (defender) defender.domainRuntime = { modifiers: null, side: state.defender };
  return state;
}

export function isVampireHuyetVucSide(side) {
  return Boolean(
    side?.hasDomain
    && side.activated
    && side.energy > 0
    && (side.isVampireHuyetVuc || isVampireSignatureDomainItem(side.domain)),
  );
}

/**
 * Huyết Vực Bào Mạch (Task 9):
 * - Cứng trần tối đa <= 2 Linh Mạch bào thêm mỗi hiệp (tôn trọng DOMAIN_ENERGY_HARD_CAP = 20).
 * - Tuyệt đối miễn nhiễm với Linh Vực bất hoại ∞ của Fuyumi (`targetSide.indestructible === true`).
 * - Khi đánh vỡ Vực địch, tự động đánh dấu `vampModeShock = true` vĩnh viễn.
 */
export function applyVampireDomainVeinBurn(sourceSide, targetSide, amount = 1, { sourceLabel = 'Huyết Vực Bào Mạch', events = null, ownerId = null, targetName = '' } = {}) {
  const cap = Math.max(1, Math.min(2, Number(sourceSide?.vampDrainCapPerTurn || 2)));
  const used = Math.max(0, Number(sourceSide?.vampExtraDrainThisTurn || 0));
  const remaining = Math.max(0, cap - used);
  if (remaining <= 0) {
    return { drained: 0, brokeEnemyDomain: false, usedThisTurn: used, cap, capped: true };
  }
  if (!targetSide?.hasDomain || !targetSide.activated || targetSide.indestructible || targetSide.energy <= 0) {
    return { drained: 0, brokeEnemyDomain: false, usedThisTurn: used, cap, capped: false };
  }
  const req = Math.min(remaining, Math.max(0, Math.floor(Number(amount) || 0)));
  if (req <= 0) {
    return { drained: 0, brokeEnemyDomain: false, usedThisTurn: used, cap, capped: false };
  }
  const res = drainEnemyDomainEnergy(sourceSide, targetSide, req, {
    sourceLabel,
    events,
    ownerId,
    targetName,
  });
  if (sourceSide) {
    sourceSide.vampExtraDrainThisTurn = used + res.drained;
    if (res.brokeEnemyDomain) {
      sourceSide.vampModeShock = true;
    }
  }
  return {
    ...res,
    usedThisTurn: sourceSide ? sourceSide.vampExtraDrainThisTurn : used + res.drained,
    cap,
    capped: (used + res.drained) >= cap,
  };
}

/**
 * Đồng bộ trạng thái Mode Shock Vĩnh Viễn cho Vampire (1v1 & 3v3):
 * - Kích hoạt NGAY khi Linh Vực đối thủ tan vỡ (`enemySide.hasDomain && activated && energy <= 0 && !indestructible`)
 *   HOẶC tại Hiệp >= 4 nếu đối thủ không mang Linh Vực.
 * - Đối thủ bất hoại (Fuyumi ∞ Hỗn Độn Vực) KHÔNG bao giờ vỡ -> KHÔNG kích Mode Shock & KHÔNG bị khóa hồi máu (Law 2).
 */
export function syncVampireModeShockState(actor, enemies, turnNumber = 1, events = null, opts = {}) {
  if (!actor || actor.currentHp <= 0 || !isVampirePetType(actor)) {
    return { active: false, newlyTriggered: false };
  }
  const enemyList = Array.isArray(enemies) ? enemies.filter(Boolean) : (enemies ? [enemies] : []);
  const mySide = actor.domainRuntime?.side || null;
  const enemySide = enemyList.find((e) => e?.domainRuntime?.side)?.domainRuntime?.side || null;

  const alreadyLocked = Boolean(actor.state?.vampModeShock || mySide?.vampModeShock);
  const enemyDomainBroken = Boolean(
    enemySide?.hasDomain
    && enemySide.activated
    && !enemySide.indestructible
    && Number(enemySide.energy || 0) <= 0,
  );
  const enemyHasNoDomainTurn4 = Boolean(
    (!enemySide || !enemySide.hasDomain)
    && Number(turnNumber || 1) >= 4,
  );

  const shouldLock = alreadyLocked || enemyDomainBroken || enemyHasNoDomainTurn4;
  if (!shouldLock) {
    return { active: false, newlyTriggered: false };
  }

  const newlyTriggered = !actor.state?.vampModeShock;
  if (!actor.state) actor.state = {};
  actor.state.vampModeShock = true;
  if (!actor.state.vampModeShockTurn) actor.state.vampModeShockTurn = Number(turnNumber || 1);
  if (mySide) {
    mySide.vampModeShock = true;
    if (!mySide.vampModeShockTurn) mySide.vampModeShockTurn = Number(turnNumber || 1);
  }

  for (const foe of enemyList) {
    if (!foe || foe.currentHp <= 0) continue;
    if (isLaw2Superior(foe, actor, opts)) continue;
    if (!foe.state) foe.state = {};
    foe.state._vampModeShockHealBlock = true;
  }

  if (newlyTriggered && Array.isArray(events) && !opts?.fastMode) {
    events.push({
      actor: actor.id,
      action: 'vampire_mode_shock',
      skill: 'CHUYỂN ĐỔI VĨNH VIỄN: MODE SHOCK (ĐOẠN MẠCH HUYẾT TẾ)',
      desc: `${actor.name} phá tan linh mạch phòng thủ, vĩnh viễn khai mở **Mode Shock** (+Sát Thương Huyết Tộc, +22% Xuyên Khiên & Khóa 100% Hồi Máu địch)!`,
    });
  }

  return { active: true, newlyTriggered };
}

export function getDomainElementCounterResult(elemA, elemB) {
  if (!elemA || !elemB) return { aCountersB: false, bCountersA: false };
  const isChaosA = elemA === V13_DOMAIN_ELEMENTS.supreme;
  const isChaosB = elemB === V13_DOMAIN_ELEMENTS.supreme;
  if (isChaosA && !isChaosB) return { aCountersB: true, bCountersA: false, isChaos: true };
  if (isChaosB && !isChaosA) return { aCountersB: false, bCountersA: true, isChaos: true };
  if (isChaosA && isChaosB) return { aCountersB: false, bCountersA: false, isChaos: true };
  return {
    aCountersB: V13_DOMAIN_ELEMENTS.counters[elemA] === elemB,
    bCountersA: V13_DOMAIN_ELEMENTS.counters[elemB] === elemA,
    isChaos: false,
  };
}

/**
 * Helper chuẩn hóa cho tương lai: bất kỳ Vũ Khí / Linh Thú nào có HAX bào mòn Linh Mạch đối thủ
 * đều gọi hàm này để giảm energy đối phương và tự động kích chờ « Đạo Áp » nếu vừa đánh vỡ Vực địch!
 */
export function drainEnemyDomainEnergy(sourceSide, targetSide, amount, { sourceLabel = 'Phá Vực HAX', events = null, ownerId = null, targetName = '' } = {}) {
  const drain = Math.max(0, Math.floor(Number(amount) || 0));
  if (!targetSide?.hasDomain || !targetSide.activated || targetSide.indestructible || targetSide.energy <= 0 || drain <= 0) {
    return { drained: 0, brokeEnemyDomain: false };
  }
  const prevEnergy = targetSide.energy;
  targetSide.energy = Math.max(0, prevEnergy - drain);
  const actualDrained = prevEnergy - targetSide.energy;
  const brokeEnemyDomain = prevEnergy > 0 && targetSide.energy === 0;

  if (Array.isArray(events) && actualDrained > 0) {
    events.push({
      actor: ownerId || 'system',
      action: 'domain_erode',
      skill: `${sourceLabel} (-${actualDrained} Linh Mạch Địch)`,
    });
  }

  if (brokeEnemyDomain) {
    if (Array.isArray(events)) {
      events.push({
        actor: ownerId || 'system',
        action: 'domain_break',
        skill: `Vỡ Linh Vực (${targetSide.domain.name})`,
        desc: `${targetSide.domain.name}${targetName ? ` của ${targetName}` : ''} đã bị đánh vỡ hoàn toàn!`,
      });
    }
    armDaoApIfEligible(sourceSide, targetSide);
  }

  return { drained: actualDrained, brokeEnemyDomain };
}

/**
 * Ghi nhận chờ kích hoạt « Đạo Áp » vào hiệp kế tiếp khi Linh Vực Thần Thoại còn đứng vững
 * vừa đánh vỡ một Linh Vực đang tồn tại của đối thủ.
 */
function armDaoApIfEligible(winnerSide, brokenEnemySide) {
  if (!winnerSide?.hasDomain || !winnerSide.activated || winnerSide.energy <= 0) return false;
  if (!brokenEnemySide?.hasDomain || !brokenEnemySide.activated || brokenEnemySide.energy > 0) return false;
  if (winnerSide.daoApUsed || winnerSide.daoApArmed || winnerSide.daoApActiveTurns > 0) return false;
  const cfg = getDaoApConfigForDomain(winnerSide.domain);
  if (!cfg) return false;
  winnerSide.daoApArmed = true;
  return true;
}

export function combineModifierMaps(
  baseMap = {},
  extraMap = {},
  scale = 1.0,
  daoApBaseScale = 1.0,
  { isExclusiveFuyumi = false, isV30PlusDomain = false, isCuuCucDomain = false } = {},
) {
  const out = {};
  if (scale <= 0) return out;
  const addEntry = (k, val, mult) => {
    const n = Number(val) || 0;
    if (n <= 0) return;
    if (k === 'cleansePerTurn') {
      out[k] = Math.min(isExclusiveFuyumi ? 2 : 1, (out[k] || 0) + Math.max(1, Math.round(n)));
    } else {
      out[k] = (out[k] || 0) + n * mult;
    }
  };
  for (const [k, v] of Object.entries(baseMap || {})) addEntry(k, v, scale * daoApBaseScale);
  for (const [k, v] of Object.entries(extraMap || {})) addEntry(k, v, scale);

  // An toàn biên độ thực chiến (Ver 3.0 tier caps: 0.45/0.40 legacy -> 0.52/0.48 V3.0 -> 0.55/0.52 Cứu Cực -> 0.60/0.60 Fuyumi)
  const defPierceCap = isExclusiveFuyumi
    ? 0.60
    : (isCuuCucDomain ? 0.55 : (isV30PlusDomain ? 0.52 : 0.45));
  const shieldPierceCap = isExclusiveFuyumi
    ? 0.60
    : (isCuuCucDomain ? 0.52 : (isV30PlusDomain ? 0.48 : 0.40));
  if (out.defPiercePct) out.defPiercePct = Math.min(defPierceCap, out.defPiercePct);
  if (out.shieldPiercePct) out.shieldPiercePct = Math.min(shieldPierceCap, out.shieldPiercePct);
  if (out.haxProcBonusPct) out.haxProcBonusPct = Math.min(0.55, out.haxProcBonusPct);
  if (out.haxDamageBonusPct) out.haxDamageBonusPct = Math.min(0.50, out.haxDamageBonusPct);
  if (out.dodgeBonusPct) out.dodgeBonusPct = Math.min(0.28, out.dodgeBonusPct);
  if (out.lifestealPct) out.lifestealPct = Math.min(0.35, out.lifestealPct);
  if (out.shieldStrengthBonusPct) out.shieldStrengthBonusPct = Math.min(0.55, out.shieldStrengthBonusPct);
  if (out.controlResistPct) out.controlResistPct = Math.min(0.75, out.controlResistPct);
  if (out.trueDmgResistPct) out.trueDmgResistPct = Math.min(0.65, out.trueDmgResistPct);
  if (out.critResistPct) out.critResistPct = Math.min(0.65, out.critResistPct);
  if (out.reflectResistPct) out.reflectResistPct = Math.min(0.55, out.reflectResistPct);
  if (out.dotResistPct) out.dotResistPct = Math.min(0.55, out.dotResistPct);
  if (out.dodgeIgnorePct) out.dodgeIgnorePct = Math.min(0.90, out.dodgeIgnorePct);
  if (out.defToAtkPct) out.defToAtkPct = Math.min(0.65, out.defToAtkPct);

  if (out.defReductionPct) out.defReductionPct = Math.min(0.75, out.defReductionPct);
  if (out.accuracyDownPct) out.accuracyDownPct = Math.min(0.48, out.accuracyDownPct);
  if (out.healReductionPct) out.healReductionPct = Math.min(0.90, out.healReductionPct);
  if (out.dotMaxHpPct) out.dotMaxHpPct = Math.min(0.16, out.dotMaxHpPct);
  if (out.critTakenBonusPct) out.critTakenBonusPct = Math.min(0.58, out.critTakenBonusPct);
  if (out.shieldDecayPct) out.shieldDecayPct = Math.min(0.58, out.shieldDecayPct);
  if (out.haxFailPct) out.haxFailPct = Math.min(0.42, out.haxFailPct);
  if (out.maxHpCutPct) out.maxHpCutPct = Math.min(0.48, out.maxHpCutPct);
  if (out.enemyShieldCapReductionPct) out.enemyShieldCapReductionPct = Math.min(0.62, out.enemyShieldCapReductionPct);

  return out;
}

export function resolveSideModifiers(mySide, enemySide) {
  if (!mySide?.hasDomain || !mySide.activated || mySide.energy <= 0) {
    return {
      active: false,
      energy: 0,
      maxEnergy: mySide?.maxEnergy || 0,
      isDominating: false,
      pierceRatio: 0,
      daoApActive: false,
      daoApTurnsLeft: 0,
      daoApScale: 1.0,
      isExclusiveFuyumi: false,
      isCuuCucDomain: false,
      isV30PlusDomain: false,
      buffs: {},
      debuffsOnEnemy: {},
    };
  }

  const enemyStanding = Boolean(enemySide?.hasDomain && enemySide.activated && enemySide.energy > 0);
  const isFuyumi = Boolean(mySide.domain.is_exclusive_fuyumi);
  const isDomainCuuCuc = Boolean(
    mySide.domain?.is_cuu_cuc_domain
    || mySide.domain?.is_cuu_cuc
    || mySide.domain?.rarity_key === 'cuu_cuc',
  );
  const isSenseCuuCuc = Boolean(
    mySide.sense?.is_cuu_cuc_domain
    || mySide.sense?.is_cuu_cuc
    || mySide.sense?.rarity_key === 'cuu_cuc',
  );
  const isRealmCuuCuc = Boolean(
    mySide.realm?.is_cuu_cuc_domain
    || mySide.realm?.is_cuu_cuc
    || mySide.realm?.rarity_key === 'cuu_cuc',
  );
  const isCuuCucDomain = isDomainCuuCuc || isSenseCuuCuc || isRealmCuuCuc;
  const isDomainV30 = Boolean(
    isDomainCuuCuc
    || mySide.domain?.is_v30_domain
    || /^domain_v30_/i.test(String(mySide.domain?.domain_id || '')),
  );
  const isSenseV30 = Boolean(
    isSenseCuuCuc
    || mySide.sense?.is_v30_domain
    || /^sense_v30_/i.test(String(mySide.sense?.sense_id || '')),
  );
  const isRealmV30 = Boolean(
    isRealmCuuCuc
    || mySide.realm?.is_v30_domain
    || /^realm_v30_/i.test(String(mySide.realm?.realm_id || '')),
  );
  const isV30PlusDomain = isDomainV30 || isSenseV30 || isRealmV30;
  const buffCapOpts = {
    isExclusiveFuyumi: isFuyumi,
    isV30PlusDomain: isDomainV30 || isSenseV30,
    isCuuCucDomain: isDomainCuuCuc || isSenseCuuCuc,
  };
  const debuffCapOpts = {
    isExclusiveFuyumi: isFuyumi,
    isV30PlusDomain: isDomainV30 || isRealmV30,
    isCuuCucDomain: isDomainCuuCuc || isRealmCuuCuc,
  };

  let buffScale = 1 + Number(mySide.sense?.buff_boost_pct || 0) + Number(mySide.eqBonuses?.buffBonusPct || 0);
  if (enemyStanding && !isFuyumi) {
    const enemySuppress = Number(enemySide.domain?.enemy_buff_suppression || 0);
    if (enemySuppress > 0) buffScale *= Math.max(0.25, 1 - enemySuppress);
  }

  let pierceRatio = 1.0;
  if (enemyStanding) {
    if (enemySide.domain?.lock_enemy_debuffs && !isFuyumi) {
      pierceRatio = 0;
    } else {
      pierceRatio = Number(mySide.domain?.enemy_active_debuff_pierce || 0);
    }
  }

  const realmDebuffBoost = Number(mySide.realm?.debuff_boost_pct || 0) + Number(mySide.eqBonuses?.debuffBonusPct || 0);
  const debuffScale = pierceRatio > 0 ? pierceRatio * (1 + realmDebuffBoost) : 0;

  const daoApCfg = getDaoApConfigForDomain(mySide.domain);
  const daoApActive = Boolean(!enemyStanding && daoApCfg && mySide.daoApActiveTurns > 0);
  const daoApBaseScale = daoApActive ? Number(daoApCfg.scaleFactor || 1.25) : 1.0;

  return {
    active: true,
    domainName: mySide.domain.name,
    domainElement: mySide.domain.element,
    senseName: mySide.sense?.name || null,
    realmName: mySide.realm?.name || null,
    energy: mySide.energy,
    maxEnergy: mySide.maxEnergy,
    isDominating: !enemyStanding,
    pierceRatio,
    daoApActive,
    daoApTurnsLeft: daoApActive ? mySide.daoApActiveTurns : 0,
    daoApScale: daoApBaseScale,
    isExclusiveFuyumi: isFuyumi,
    isCuuCucDomain,
    isV30PlusDomain,
    buffs: combineModifierMaps(mySide.domain.buffs, mySide.sense?.extra_buffs, buffScale, 1.0, buffCapOpts),
    debuffsOnEnemy: debuffScale > 0
      ? combineModifierMaps(mySide.domain.debuffs, mySide.realm?.extra_debuffs, debuffScale, daoApBaseScale, debuffCapOpts)
      : {},
  };
}

export function syncDomainModifiersAndMaxHp(attacker, defender, domainState, events, turnNumber = 1, opts = {}) {
  const atkMod = resolveSideModifiers(domainState.attacker, domainState.defender);
  const defMod = resolveSideModifiers(domainState.defender, domainState.attacker);

  attacker.domainRuntime = {
    own: atkMod,
    incomingDebuffs: defMod.debuffsOnEnemy || {},
    side: domainState.attacker,
  };
  defender.domainRuntime = {
    own: defMod,
    incomingDebuffs: atkMod.debuffsOnEnemy || {},
    side: domainState.defender,
  };

  for (const [victim, caster, enemyMod, victimSide, casterName] of [
    [defender, attacker, atkMod, domainState.defender, attacker.name],
    [attacker, defender, defMod, domainState.attacker, defender.name],
  ]) {
    if (isLaw2Superior(victim, caster, opts)) continue;
    const targetCut = Math.min(0.48, Number(enemyMod.debuffsOnEnemy?.maxHpCutPct || 0));
    if ((caster?.currentHp || 0) > 0 && targetCut > victimSide.appliedMaxHpCutPct && (victim?.currentHp || 0) > 0) {
      victimSide.appliedMaxHpCutPct = targetCut;
      const newMax = Math.max(200, Math.floor(victimSide.originalMaxHp * (1 - targetCut)));
      if (newMax < victim.maxHp) {
        victim.maxHp = newMax;
        if (victim.currentHp > newMax) {
          guardGenesisIncomingHpChange(victim, victim.currentHp - newMax, turnNumber, {
            attacker: caster,
            minHp: 1,
            channel: 'domain_hp_cut',
            mode: opts.mode,
            dungeonRules: opts.dungeonRules,
          });
        }
        events.push({
          actor: victim.id,
          action: 'domain_hp_cut',
          skill: enemyMod.daoApActive
            ? `${em('dao_ap_crest')} Đạo Áp Cắt Trần HP (-${Math.round(targetCut * 100)}% HP Tối Đa)`
            : `Thần Cảnh Áp Chế (-${Math.round(targetCut * 100)}% Trần HP Tối Đa)`,
          desc: `Linh Vực từ ${casterName} ép giảm trần máu của ${victim.name} xuống còn ${newMax.toLocaleString('vi-VN')} HP!`,
        });
      }
    }
  }
}

/**
 * Chạy pha Linh Vực đầu mỗi hiệp >= 2 trước khi các Linh Thú ra đòn.
 */
export function processTurnDomainPhase(turnNumber, attacker, defender, domainState, rng = Math.random, opts = {}) {
  const fastMode = Boolean(opts?.fastMode);
  const events = [];
  if (!domainState || turnNumber < 2) return events;

  const sideA = domainState.attacker;
  const sideB = domainState.defender;
  sideA.vampExtraDrainThisTurn = 0;
  sideB.vampExtraDrainThisTurn = 0;

  if (!sideA.hasDomain && !sideB.hasDomain) {
    syncVampireModeShockState(attacker, [defender], turnNumber, events, opts);
    syncVampireModeShockState(defender, [attacker], turnNumber, events, opts);
    return events;
  }

  // 0. Cập nhật vòng đời « Đạo Áp » đầu hiệp:
  //    - Giảm lượt Đạo Áp đã chạy xong từ hiệp trước
  //    - Nếu vừa phá Vực địch ở hiệp trước (daoApArmed = true), chính thức khai mở « Đạo Áp » ngay đầu hiệp này!
  for (const [side, enemySide, owner, enemyOwner] of [
    [sideA, sideB, attacker, defender],
    [sideB, sideA, defender, attacker],
  ]) {
    if (side.daoApActiveTurns > 0) {
      side.daoApActiveTurns = Math.max(0, side.daoApActiveTurns - 1);
      if (side.daoApActiveTurns === 0) {
        events.push({
          actor: owner.id,
          action: 'dao_ap_end',
          skill: `Dư Chấn Đạo Áp tan dần (${side.domain?.name || 'Linh Vực'})`,
        });
      }
    }

    if ((owner?.currentHp || 0) > 0 && side.daoApArmed && side.hasDomain && side.energy > 0 && (!enemySide.hasDomain || enemySide.energy === 0)) {
      const cfg = getDaoApConfigForDomain(side.domain);
      side.daoApArmed = false;
      side.daoApUsed = true;
      if (cfg) {
        side.daoApActiveTurns = cfg.durationTurns;
        const crest = em('dao_ap_crest');
        events.push({
          actor: owner.id,
          action: 'dao_ap_activate',
          skill: `${crest} KHAI MỞ ĐẠO ÁP — ${cfg.label} (${cfg.durationTurns} hiệp)`,
          desc: `${crest} Linh Vực **${side.domain.name}** của ${owner.name} nghiền nát tàn tích Vực địch, giáng **Đạo Áp Cấp 2** (+${Math.round((cfg.scaleFactor - 1) * 100)}% uy lực) lên ${enemyOwner.name} trong **${cfg.durationTurns} hiệp**!`,
        });
      }
    }
  }

  // 1. Kích hoạt lần đầu tại Hiệp 2
  if (turnNumber === 2 && !domainState.activatedAtTurn2) {
    domainState.activatedAtTurn2 = true;
    for (const [side, owner] of [[sideA, attacker], [sideB, defender]]) {
      if (!side.hasDomain || (owner?.currentHp || 0) <= 0) continue;
      side.activated = true;
      if (fastMode) continue;
      const eLabel = side.indestructible ? '∞' : side.maxEnergy;
      const domElIcon = domainElementEmoji(side.domain.element, em('su_realm_star'));
      const senseTxt = side.sense ? `${senseEmoji(side.sense.sense_id, em('su_sparkle'))} ${side.sense.name}`.trim() : null;
      const realmTxt = side.realm ? `${realmEmojiById(side.realm.realm_id, em('su_arena'))} ${side.realm.name}`.trim() : null;
      const extras = [senseTxt, realmTxt].filter(Boolean).join(' • ');
      const otherSide = side === sideA ? sideB : sideA;
      const waitNote = otherSide.hasDomain && !side.domain.is_exclusive_fuyumi && Number(side.domain.enemy_active_debuff_pierce || 0) === 0
        ? ' *(Debuff Vực/Cảnh chờ Vực địch vỡ)*'
        : '';
      events.push({
        actor: owner.id,
        action: 'domain_open',
        skill: `Khai Mở Linh Vực: ${domElIcon} ${side.domain.name}`,
        desc: `${owner.name} triển khai ${domElIcon} **${side.domain.name}** (${side.domain.element} • ${eLabel} Linh Mạch${extras ? ` • ${extras}` : ''})${waitNote}!`,
      });
    }
  }

  // 2. Tính tương khắc & tiêu hao Linh Mạch mỗi hiệp từ Hiệp 2 trở đi
  const aUp = sideA.hasDomain && sideA.activated && sideA.energy > 0;
  const bUp = sideB.hasDomain && sideB.activated && sideB.energy > 0;

  if (aUp && bUp) {
    const prevA = sideA.energy;
    const prevB = sideB.energy;
    const counter = getDomainElementCounterResult(sideA.domain.element, sideB.domain.element);
    let drainA = 1;
    let drainB = 1;

    if (counter.aCountersB) {
      drainB = 2 + Number(sideA.sense?.extra_enemy_drain || 0);
      drainA = sideA.indestructible ? 0 : 1;
    } else if (counter.bCountersA) {
      drainA = 2 + Number(sideB.sense?.extra_enemy_drain || 0);
      drainB = sideB.indestructible ? 0 : 1;
    } else {
      drainA = sideA.indestructible ? 0 : 1;
      drainB = sideB.indestructible ? 0 : 1;
    }

    if (drainA > 1 && !sideB.indestructible) {
      const resistChance = Math.min(0.95, Number(sideA.sense?.clash_resist_chance || 0) + Number(sideA.eqBonuses?.drainResistChance || 0));
      if (resistChance > 0 && rng() < resistChance) drainA = 1;
    }
    if (drainB > 1 && !sideA.indestructible) {
      const resistChance = Math.min(0.95, Number(sideB.sense?.clash_resist_chance || 0) + Number(sideB.eqBonuses?.drainResistChance || 0));
      if (resistChance > 0 && rng() < resistChance) drainB = 1;
    }

    if (!sideA.indestructible) sideA.energy = Math.max(0, sideA.energy - drainA);
    if (!sideB.indestructible) sideB.energy = Math.max(0, sideB.energy - drainB);

    if (!fastMode && counter.aCountersB) {
      const eA = domainElementEmoji(sideA.domain.element, em('su_realm_star'));
      const eB = domainElementEmoji(sideB.domain.element, em('su_realm_star'));
      events.push({
        actor: attacker.id,
        action: 'domain_clash',
        skill: `Khắc Chế Hệ Vực (${eA} ${sideA.domain.element} ▸ ${eB} ${sideB.domain.element})`,
        desc: `${eA} ${sideA.domain.name} áp chế ${eB} ${sideB.domain.name} (${sideA.indestructible ? '∞' : `${sideA.energy}/${sideA.maxEnergy}`} vs ${sideB.energy}/${sideB.maxEnergy} Linh Mạch)!`,
      });
    } else if (!fastMode && counter.bCountersA) {
      const eB = domainElementEmoji(sideB.domain.element, em('su_realm_star'));
      const eA = domainElementEmoji(sideA.domain.element, em('su_realm_star'));
      events.push({
        actor: defender.id,
        action: 'domain_clash',
        skill: `Khắc Chế Hệ Vực (${eB} ${sideB.domain.element} ▸ ${eA} ${sideA.domain.element})`,
        desc: `${eB} ${sideB.domain.name} áp chế ${eA} ${sideA.domain.name} (${sideB.indestructible ? '∞' : `${sideB.energy}/${sideB.maxEnergy}`} vs ${sideA.energy}/${sideA.maxEnergy} Linh Mạch)!`,
      });
    }

    const aBroke = prevA > 0 && sideA.energy === 0 && !sideA.indestructible;
    const bBroke = prevB > 0 && sideB.energy === 0 && !sideB.indestructible;

    if (aBroke) {
      events.push({ actor: attacker.id, action: 'domain_break', skill: `Vỡ Linh Vực (${sideA.domain.name})`, desc: `${sideA.domain.name} đã cạn Linh Mạch và tan vỡ!` });
      armDaoApIfEligible(sideB, sideA);
    }
    if (bBroke) {
      events.push({ actor: defender.id, action: 'domain_break', skill: `Vỡ Linh Vực (${sideB.domain.name})`, desc: `${sideB.domain.name} đã cạn Linh Mạch và tan vỡ!` });
      armDaoApIfEligible(sideA, sideB);
    }
  } else if (aUp || bUp) {
    const activeSide = aUp ? sideA : sideB;
    const owner = aUp ? attacker : defender;
    if (!activeSide.indestructible) {
      activeSide.energy = Math.max(0, activeSide.energy - 1);
      if (activeSide.energy === 0) {
        activeSide.daoApActiveTurns = 0;
        activeSide.daoApArmed = false;
        events.push({ actor: owner.id, action: 'domain_break', skill: `Vỡ Linh Vực (${activeSide.domain.name})`, desc: `${activeSide.domain.name} đã cạn Linh Mạch!` });
      }
    }
  }

  // 3. Đồng bộ Buff/Debuff & áp Debuff giảm trần HP nếu có
  syncDomainModifiersAndMaxHp(attacker, defender, domainState, events, turnNumber, opts);

  // 4. Hiệu ứng đầu hiệp (DoT, Bào Mòn Khiên, Thanh Tẩy Sân Nhà) & Vũ Khí phá Linh Mạch (hook drainEnemyDomainEnergy)
  for (const [mySide, enemySide, owner, enemyOwner] of [
    [sideA, sideB, attacker, defender],
    [sideB, sideA, defender, attacker],
  ]) {
    if (
      owner?.currentHp > 0
      && owner.equipment?.weapon?.item_id === 'weapon_mythic_22'
      && (owner.state?.haxLockedTurns || 0) === 0
      && (turnNumber % 3 === 0)
    ) {
      drainEnemyDomainEnergy(mySide, enemySide, 1, {
        sourceLabel: 'Xuyên Vực Tiễn',
        events,
        ownerId: owner.id,
        targetName: enemyOwner.name,
      });
    }

    if (
      owner?.currentHp > 0
      && isVampirePetType(owner)
      && isVampireHuyetVucSide(mySide)
      && (owner.state?.haxLockedTurns || 0) === 0
      && enemySide?.hasDomain
      && enemySide.activated
      && !enemySide.indestructible
      && enemySide.energy > 0
    ) {
      const vampDrain = applyVampireDomainVeinBurn(mySide, enemySide, 1, {
        sourceLabel: `${mySide.domain?.name || 'Huyết Vực'} Bào Mạch`,
        events,
        ownerId: owner.id,
        targetName: enemyOwner.name,
      });
      if (vampDrain.brokeEnemyDomain) {
        syncDomainModifiersAndMaxHp(attacker, defender, domainState, events, turnNumber, opts);
      }
    }

    const mods = owner?.domainRuntime?.own;
    if (!mods?.active) continue;

    const cleanCount = Number(mods.buffs?.cleansePerTurn || 0);
    if ((owner?.currentHp || 0) > 0 && cleanCount > 0) {
      const cleansed = cleanseCombatantDebuffs(owner, cleanCount, turnNumber);
      if (cleansed.length > 0) {
        events.push({
          actor: owner.id,
          action: 'domain_cleanse',
          skill: `Linh Vực Thanh Tẩy (${cleansed.join(' + ')})`,
        });
      }
    }

    const shieldDecayPct = Number(mods.debuffsOnEnemy?.shieldDecayPct || 0);
    if ((owner?.currentHp || 0) > 0 && shieldDecayPct > 0 && (enemyOwner?.currentHp || 0) > 0 && enemyOwner.shield > 0) {
      enemyOwner.shield = Math.max(0, Math.floor(enemyOwner.shield * (1 - shieldDecayPct)));
    }

    const dotPct = Number(mods.debuffsOnEnemy?.dotMaxHpPct || 0);
    if ((owner?.currentHp || 0) > 0 && dotPct > 0 && (enemyOwner?.currentHp || 0) > 1) {
      if (isCombatantImmortal(enemyOwner)) {
        if (!fastMode) {
          events.push({
            actor: enemyOwner.id,
            action: 'immune',
            skill: 'Kim Thân Miễn Nhiễm ST Vực',
          });
        }
      } else {
        const dotRes = getDotResistance(enemyOwner);
        if (dotRes < 1) {
          const rawDotDmg = Math.max(1, Math.floor(enemyOwner.maxHp * dotPct * (1 - dotRes)));
          const dotPierce = Number(mods.debuffsOnEnemy?.dotPierceRatio ?? 0);
          const dotResAbs = absorbDamageWithShield(enemyOwner, rawDotDmg, {
            damageType: 'domain_dot',
            pierceRatio: dotPierce,
            ignoresShield: dotPierce >= 1,
            minHp: 1,
            turnNumber,
            attacker: owner,
            mode: opts.mode,
            dungeonRules: opts.dungeonRules,
          });
          const dotDmg = dotResAbs.hpLoss;
          const totalDomDot = dotResAbs.hpLoss + dotResAbs.absorbed;
          if (enemyOwner.state?.ultimate?.active) enemyOwner.state.ultimate.dmgTaken += totalDomDot;
          if (owner.state?.ultimate?.active) owner.state.ultimate.dmgDealt += totalDomDot;
          if (!fastMode) {
            const hasBaseDomainDot = Number(mySide.domain?.debuffs?.dotMaxHpPct || 0) > 0;
            const dotTitle = (mods.daoApActive && hasBaseDomainDot)
              ? `${em('dao_ap_crest')} Đạo Áp Phệ Hồn`
              : (hasBaseDomainDot ? 'Linh Vực Phệ Hồn' : 'Thần Cảnh Phệ Hồn');
            const resNote = dotRes > 0 ? `, đã kháng ${Math.round(dotRes * 100)}%` : '';
            const shNote = dotResAbs.absorbed > 0 ? `, khiên chặn ${dotResAbs.absorbed.toLocaleString('vi-VN')}` : '';
            events.push({
              actor: owner.id,
              action: 'domain_dot',
              skill: `${dotTitle} → ${enemyOwner.petName || enemyOwner.name} (-${dotDmg.toLocaleString('vi-VN')} HP${shNote}${resNote})`,
            });
          }
        }
      }
    }
  }

  syncVampireModeShockState(attacker, [defender], turnNumber, events, opts);
  syncVampireModeShockState(defender, [attacker], turnNumber, events, opts);

  return events;
}
