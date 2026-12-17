/**
 * src/services/battleEngine/ecpEvaluator.js
 * SuMi-ECP v3.0 — Thuật Toán Đo Sức Mạnh Chiến Đấu Tất Định (Deterministic Effective Combat Power):
 * - Sử dụng 100% chỉ số biên dịch thực tế từ `statsCompiler.js` (`compileCombatant`) kết hợp trọng số
 *   tất định trên 5 trục sức mạnh HAX (`offensive`, `defensive`, `sustain`, `controlTempo`, `genesisSynergy`).
 * - KHÔNG dùng mô phỏng Monte Carlo / tỉ lệ thắng; cùng một đầu vào luôn trả kết quả đồng nhất tuyệt đối.
 * - Tách bạch StatECP thuần (Base × Chân Thần × Hồn Nguyên × Trấn Bảo × Set) khỏi các nội tại chuyển hóa
 *   chỉ số trong HAX (`permanentDefBonusPct`, `permanentSpdBonusPct`, `spdToDefPct`, `flatCritPct`) để
 *   không tính trùng (zero double-counting) và đánh giá công bằng giữa Tank, Support, Hybrid và DPS.
 * - Tuyệt đối 0 Windows Unicode pictograph emojis.
 */

import {
  PET_BY_TYPE,
  ALL_V20_HON_NGUYEN_BY_PET,
  V26_SIGNATURE_BY_PET,
  EQUIPMENT_BY_ID,
  V27_ANGEL_PETS,
  V27_ELF_PETS,
  V27_KEMO_PETS,
} from '../../data/catalog.js';
import {
  isVampirePetType,
  V30_VAMPIRE_SIG_DOMAINS_BY_PET,
} from '../../data/v30VampireCatalog.js';
import { compileCombatant } from './statsCompiler.js';
import { computeScaledPetBaseStats } from '../inventoryService.js';
import { getCombatantV13HaxList } from './v13HaxRegistry.js';
import { combinePierceSources } from './haxEngine.js';
import { getActiveSignatureRelicUltimates } from './ultimateEngine.js';
import {
  GENESIS_SKILL_REGISTRY,
  getTierRank,
  getCombatantSignatureGenesisList,
} from './genesisEngine.js';

export const ECP_VERSION = '3.0';

const GENESIS_HOOK_WEIGHTS = Object.freeze({
  onBattleStart: 0.14,
  onTurnStart: 0.17,
  onPreAttack: 0.18,
  onReceiveDamage: 0.17,
  onPostDamage: 0.17,
  onFatalCheck: 0.22,
  onTurnEnd: 0.17,
});

function round4(n) {
  return Number(Number(n || 0).toFixed(4));
}

export function normalizeFactionKey(raw) {
  const s = String(raw || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
  if (s === 'angel' || s.includes('thien than') || s.includes('thien_than')) return 'angel';
  if (s === 'elf' || s.includes('tinh linh') || s.includes('tinh_linh')) return 'elf';
  if (s === 'kemo' || s === 'kemonomimi' || s.includes('thu nhan') || s.includes('thu_nhan')) return 'kemo';
  if (s === 'vampire' || s.includes('huyet toc') || s.includes('huyet_toc')) return 'vampire';
  if (s === 'sovereign' || s === 'supreme' || s === 'fuyumi') return 'sovereign';
  return 'beast';
}

export function resolvePetFaction(petOrType) {
  const pet = typeof petOrType === 'string' ? PET_BY_TYPE[petOrType] : petOrType;
  if (!pet) return 'beast';
  if (pet.pet_type === 'cuu_vi_hong_ho' || pet.is_exclusive_fuyumi) return 'sovereign';
  if (pet.is_angel || pet.species_tag === 'angel') return 'angel';
  if (pet.is_elf || pet.species_tag === 'elf') return 'elf';
  if (pet.is_vampire || pet.species_tag === 'vampire') return 'vampire';
  if (pet.is_kemonomimi || pet.species_tag === 'kemo' || pet.species_tag === 'kemonomimi') return 'kemo';
  return 'beast';
}

function combineIndep(values = []) {
  let miss = 1;
  for (const raw of values) {
    const p = Math.min(0.95, Math.max(0, Number(raw || 0)));
    if (p > 0) miss *= (1 - p);
  }
  return 1 - miss;
}

function scoreUltimateDef(ultDef, isPetUlt = false) {
  if (!ultDef || typeof ultDef !== 'object') return 0;
  const ef = ultDef.effect || {};
  const cd = Math.max(1, Number(ultDef.cooldownTurns || (isPetUlt ? 4 : 3)));
  const cadenceFactor = 3 / cd;

  let raw = 0;
  const atkRatio = Number(ef.atkDmgPct || ef.atkRatio || 0);
  if (atkRatio > 0) raw += atkRatio * 0.16;
  if (ef.trueAtkRatio > 0) raw += Number(ef.trueAtkRatio) * 0.34;
  if (ef.trueMaxHpDmgPct > 0) raw += Number(ef.trueMaxHpDmgPct) * 1.15;
  if (ef.defScalePct > 0) raw += Number(ef.defScalePct) * 0.18;
  if (ef.defPierce > 0) raw += Number(ef.defPierce) * 0.18;
  if (ef.shieldPierce > 0) raw += Number(ef.shieldPierce) * 0.16;
  if (ef.guaranteeCrit) raw += 0.10;
  if (ef.ignoreDmgRed) raw += 0.10;
  if (ef.ignoreDodge) raw += 0.08;
  if (ef.destroyEnemyShield) raw += 0.12;

  const healPct = Number(ef.healMaxHpPct || ef.healPct || 0);
  const shieldPct = Number(ef.shieldMaxHpPct || ef.shieldPct || 0);
  if (healPct > 0) raw += healPct * 0.45;
  if (shieldPct > 0) raw += shieldPct * 0.40;
  if (ef.cleanseAll) raw += 0.10;
  if (ef.reflectAllDebuffs) raw += 0.14;
  if (ef.stripAllBuffs) raw += 0.14;
  else if (ef.stripBuffCount > 0) raw += Number(ef.stripBuffCount) * 0.06;
  if (ef.guaranteeDodgeNextHit) raw += 0.10;

  if (ef.freezeTurns > 0) raw += Number(ef.freezeTurns) * 0.14;
  if (ef.freezeChance > 0) raw += Number(ef.freezeChance) * 0.16;
  if (ef.stunChance > 0) raw += Number(ef.stunChance) * 0.16;
  if (ef.blindTurns > 0) raw += Number(ef.blindTurns) * 0.07;

  if (ef.burnPct > 0) raw += Number(ef.burnPct) * (ef.burnIgnoresShield ? 1.25 : 0.95);
  if (ef.poisonPct > 0) raw += Number(ef.poisonPct) * 1.20;
  if (ef.bleedPct > 0) raw += Number(ef.bleedPct) * 1.00;
  if (ef.lifestealUltPct > 0) raw += Number(ef.lifestealUltPct) * 0.22;

  if (ef.atkBuffPct > 0) raw += Number(ef.atkBuffPct) * 0.30;
  if (ef.defBuffPct > 0) raw += Number(ef.defBuffPct) * 0.25;
  if (ef.spdBuffPct > 0) raw += Number(ef.spdBuffPct) * 0.30;
  if (ef.dodgeBuffPct > 0) raw += Number(ef.dodgeBuffPct) * 0.30;
  if (ef.dmgRedPct > 0) raw += Number(ef.dmgRedPct) * 0.32;
  if (ef.trueDmgResistBuffPct > 0) raw += Number(ef.trueDmgResistBuffPct) * 0.24;
  if (ef.shieldReflectPct > 0) raw += Number(ef.shieldReflectPct) * 0.20;
  if (ef.spdStealPct > 0) raw += Number(ef.spdStealPct) * 0.40;
  if (ef.spdDebuffPct > 0) raw += Number(ef.spdDebuffPct) * 0.30;
  if (ef.atkDebuffPct > 0) raw += Number(ef.atkDebuffPct) * 0.25;
  if (ef.defDebuffPct > 0) raw += Number(ef.defDebuffPct) * 0.25;
  if (ef.enemyDmgDebuffPct > 0) raw += Number(ef.enemyDmgDebuffPct) * 0.30;
  if (ef.healReductionPct > 0) raw += Number(ef.healReductionPct) * 0.20;
  if (ef.stealAtkDefPct > 0) raw += Number(ef.stealAtkDefPct) * 0.65;
  if (ef.addLinhMach > 0) raw += Number(ef.addLinhMach) * 0.08;
  if (ef.stealAndNullifyEnemyUlt) raw += 0.45;

  if (ef.sustainedAura && typeof ef.sustainedAura === 'object') {
    const a = ef.sustainedAura;
    const dur = Math.max(1, Number(a.durationTurns || 3));
    const durFactor = Math.min(1.35, dur / 3);
    let auraScore = 0;
    if (a.siphonDotPct > 0) auraScore += Number(a.siphonDotPct) * 3.8;
    if (a.shockDotPct > 0) auraScore += Number(a.shockDotPct) * 3.0;
    if (a.judgmentDotPct > 0) auraScore += Number(a.judgmentDotPct) * 3.0;
    if (a.mistDotPct > 0) auraScore += Number(a.mistDotPct) * 3.0;
    if (a.healPerTurnPct > 0) auraScore += Number(a.healPerTurnPct) * 2.4;
    if (a.defShieldPerTurnMult > 0) auraScore += Number(a.defShieldPerTurnMult) * 0.38;
    if (a.shieldErodePct > 0) auraScore += Number(a.shieldErodePct) * 0.70;
    if (a.spdSlowPct > 0) auraScore += Number(a.spdSlowPct) * 0.85;
    if (a.stripBuffPerTurn > 0) auraScore += Number(a.stripBuffPerTurn) * 0.12;
    if (a.linhMachPerTurn > 0) auraScore += Number(a.linhMachPerTurn) * 0.12;
    raw += auraScore * durFactor;
  }

  return raw * cadenceFactor * (isPetUlt ? 0.62 : 0.42);
}

function scoreSignatureGenesisLaw(sg) {
  if (!sg || typeof sg !== 'object') return 0;
  const p = sg.params || {};
  let s = 0;
  if (p.dmgMult > 0) s += Number(p.dmgMult) * 1.10;
  if (p.trueAtkPct > 0) s += Number(p.trueAtkPct) * 0.65;
  if (p.defScaleTruePct > 0) s += Number(p.defScaleTruePct) * 0.62;
  if (p.spdScaleTruePct > 0) s += Number(p.spdScaleTruePct) * 0.65;
  if (p.shieldToTruePct > 0) s += Number(p.shieldToTruePct) * 0.65;
  if (p.shieldErodePct > 0) s += Number(p.shieldErodePct) * 0.60;
  if (p.burnBonusPct > 0) s += Number(p.burnBonusPct) * 2.40;
  if (p.venomTruePct > 0) s += Number(p.venomTruePct) * 2.40;
  if (p.stealAtkPct > 0) s += Number(p.stealAtkPct) * 1.65;
  if (p.siphonPct > 0) s += Number(p.siphonPct) * 2.80;
  if (p.wardDmgCutPct > 0) s += Number(p.wardDmgCutPct) * 1.35;
  if (p.turnShieldPct > 0) s += Number(p.turnShieldPct) * 1.65;
  if (p.turnHealPct > 0) s += Number(p.turnHealPct) * 1.85;
  if (p.veinEvery2Turns > 0) s += Number(p.veinEvery2Turns) * 0.12;
  if (p.spdPulsePct > 0) s += Number(p.spdPulsePct) * 1.15;
  if (p.ultCdReduce > 0) s += Number(p.ultCdReduce) * 0.10;
  return s;
}

function scorePetGenesisSkill(skill, tierRank = 5) {
  if (!skill || typeof skill !== 'object') return 0;
  let score = 0;
  for (const [hook, weight] of Object.entries(GENESIS_HOOK_WEIGHTS)) {
    if (typeof skill[hook] === 'function') {
      score += weight;
    }
  }
  if (Number(skill.firstStrikePriority || 0) > 0) {
    score += Number(skill.firstStrikePriority) * 0.08;
  }

  // Deterministic quantitative intensity extracted from real skill parameters (desc % clauses or explicit potency specs)
  const desc = String(skill.desc || '');
  const pctMatches = [...desc.matchAll(/(\d+(?:\.\d+)?)\s*%/g)].map((m) => Number(m[1]) || 0);
  const cappedPctSum = pctMatches.reduce((acc, v) => acc + Math.min(80, v), 0);
  score += Math.min(0.45, (cappedPctSum / 100) * 0.16);

  if (tierRank >= 6) {
    score += 0.65; // Law 2 Supreme Sovereign absolute authority
  }
  return score;
}

function evaluateHaxAxes(combatant, stage, includeSignatureSet) {
  const list = getCombatantV13HaxList(combatant);
  const spdFactor = Math.min(1.55, Math.max(0.65, Number(combatant.spd || 1000) / 42000));
  const critRate = Math.min(0.95, Math.max(0.05, Number(combatant.critRate || 0.05)));
  const isFuyumi = combatant.petType === 'cuu_vi_hong_ho' && !combatant.suppressFuyumiSupreme;

  // --- Axis 1: Offensive ---
  const defPierceList = [];
  const shieldPierceList = [];
  let critDefPierce = 0;
  let critShieldPierce = 0;
  let critDmgBonus = 0;
  let critBonusTrueAtk = 0;
  let bonusTrueAtk = 0;
  let bonusMaxHpDmg = 0;
  let ignoreDmgRed = 0;
  let dodgeIgnore = 0;
  let antiShieldDmg = 0;
  let shieldDmgMultExcess = 0;
  let bonusTrueShieldBreak = 0;
  let shieldActiveAtk = 0;
  let condDmgBonus = 0;
  let extraStrikeScore = 0;
  let atkStackScore = 0;
  let executeScore = 0;
  let dotOffense = 0;
  let spdToAtk = 0;
  let defToAtk = 0;
  let flatCrit = 0;
  let spdAdvShock = 0;
  let spdEndTurnBurst = 0;

  // --- Axis 2: Defensive ---
  let permDef = 0;
  let spdToDef = 0;
  let startShield = 0;
  let turnShieldPerTurn = 0;
  let spdToTurnShield = 0;
  let shieldBonus = 0;
  let shieldExplode = 0;
  let shieldMitigate = 0;
  let dmgRed = 0;
  let earlyDmgRed = 0;
  let shieldActiveDmgRed = 0;
  let spdToDmgRed = 0;
  let trueDmgResist = 0;
  let dotResist = 0;
  let dotShieldResist = 0;
  let critDmgRed = 0;
  let critResist = 0;
  let reflectSum = 0;
  let reflectExtras = 0;
  let counterScore = 0;
  let spdCounter = 0;
  let dodgeSum = 0;
  let dodgeCapBonus = 0;
  let spdLeadDodge = 0;
  let deathDefy = 0;

  // --- Axis 3: Sustain ---
  let turnHealPerTurn = 0;
  let healBonus = 0;
  let spdToHealBonus = 0;
  let lifesteal = 0;
  let onDodgeHeal = 0;
  let emergencyHeal = 0;
  let absorbShield = 0;
  let dmgToShield = 0;
  let poisonToShield = 0;
  let cleansePerTurn = 0;

  // --- Axis 4: Control & Tempo ---
  let permSpd = 0;
  let firstStrike = false;
  let doubleTurnOnce = false;
  let phaseShiftScore = 0;
  let earlySpdBonus = 0;
  let startSpdSteal = 0;
  let haxLockTurns = 0;
  const ccChances = [];
  const charmChances = [];
  const debuffReflChances = [];
  let blindChance = 0;
  let debuffOffense = 0;
  let healRed = 0;
  let stripRate = 0;
  let stealShieldRate = 0;
  let ccDefense = 0;
  let flatAcc = 0;

  for (const e of list) {
    // Offensive
    if (e.defPiercePct > 0) defPierceList.push(Number(e.defPiercePct));
    if (e.shieldPiercePct > 0) shieldPierceList.push(Number(e.shieldPiercePct));
    if (e.critDefPiercePct > 0) critDefPierce = Math.max(critDefPierce, Number(e.critDefPiercePct));
    if (e.critShieldPiercePct > 0) critShieldPierce = Math.max(critShieldPierce, Number(e.critShieldPiercePct));
    if (e.critDmgBonusPct > 0) critDmgBonus += Number(e.critDmgBonusPct);
    if (e.critBonusTrueAtkPct > 0) critBonusTrueAtk += Number(e.critBonusTrueAtkPct);
    if (e.bonusTrueAtkPct > 0) bonusTrueAtk += Number(e.bonusTrueAtkPct);
    if (e.bonusMaxHpDmgPct > 0) {
      const iv = Math.max(1, Number(e.bonusMaxHpInterval || 1));
      bonusMaxHpDmg += Number(e.bonusMaxHpDmgPct) / iv;
    }
    if (e.ignoreEnemyDmgRedPct > 0) ignoreDmgRed += Number(e.ignoreEnemyDmgRedPct);
    if (e.dodgeIgnorePct > 0) dodgeIgnore += Number(e.dodgeIgnorePct);
    if (e.critDodgeIgnorePct > 0) dodgeIgnore += Number(e.critDodgeIgnorePct) * critRate;
    if (e.antiShieldDmgBonusPct > 0) antiShieldDmg += Number(e.antiShieldDmgBonusPct);
    if (e.shieldDamageMult > 1) shieldDmgMultExcess += Math.min(2.0, Number(e.shieldDamageMult) - 1);
    if (e.bonusTrueOnShieldBreakPct > 0) bonusTrueShieldBreak += Number(e.bonusTrueOnShieldBreakPct);
    if (e.shieldActiveAtkBonusPct > 0) shieldActiveAtk += Number(e.shieldActiveAtkBonusPct);
    if (e.lowEnemyHpBonusDmgPct > 0) condDmgBonus += Number(e.lowEnemyHpBonusDmgPct) * 0.55;
    if (e.highHpBonusDmgPct > 0) condDmgBonus += Number(e.highHpBonusDmgPct) * 0.55;
    if (e.lowHpBonusDmgPct > 0) condDmgBonus += Number(e.lowHpBonusDmgPct) * 0.50;
    if (e.domainActiveDmgBonusPct > 0) condDmgBonus += Number(e.domainActiveDmgBonusPct) * 0.70;

    if (e.extraStrike && typeof e.extraStrike === 'object') {
      const ch = Number(e.extraStrike.chance ?? (e.extraStrike.spdLeadThreshold ? 0.50 : 0.30));
      const ratio = Number(e.extraStrike.atkRatio || 0.50);
      const dp = Number(e.extraStrike.defPierce || 0);
      const sp = Number(e.extraStrike.shieldPierce || 0);
      extraStrikeScore += ch * ratio * (1 + 0.30 * dp + 0.25 * sp);
    }
    if (e.every2TurnStrike && typeof e.every2TurnStrike === 'object') {
      const ratio = Number(e.every2TurnStrike.atkRatio || 0.70);
      const dp = Number(e.every2TurnStrike.defPierce || 0);
      const sp = Number(e.every2TurnStrike.shieldPierce || 0);
      extraStrikeScore += 0.50 * ratio * (1 + 0.30 * dp + 0.25 * sp);
    }
    if (e.atkStackPct > 0) {
      const maxSt = Math.min(6, Number(e.atkStackMax || 5));
      atkStackScore += Number(e.atkStackPct) * maxSt * 0.55;
    }
    if (e.stealAtkPerHitPct > 0) {
      const maxSt = Math.min(6, Number(e.stealAtkMaxStacks || 4));
      atkStackScore += Number(e.stealAtkPerHitPct) * maxSt * 0.85;
    }
    if (e.executeHpPct > 0 && e.executeChance > 0) {
      executeScore += Number(e.executeHpPct) * Number(e.executeChance) * 1.75;
    }
    if (e.burnOnHitPct > 0) {
      const ch = Number(e.burnChance ?? 1.0);
      const shieldBoost = e.burnIgnoresShield ? 1.25 : 0.90;
      dotOffense += Number(e.burnOnHitPct) * ch * shieldBoost;
    }
    if (e.poisonPct > 0) {
      const shieldBoost = e.poisonIgnoresShield ? 1.25 : 0.95;
      dotOffense += Number(e.poisonPct) * shieldBoost;
    }
    if (e.poisonScaling && typeof e.poisonScaling === 'object') {
      const avgP = (Number(e.poisonScaling.base || 0.05) + Number(e.poisonScaling.max || 0.11)) / 2;
      dotOffense += avgP * (e.poisonIgnoresShield ? 1.25 : 1.05);
    }
    if (e.spdToAtkPct > 0) spdToAtk += Number(e.spdToAtkPct);
    if (e.defToAtkPct > 0) defToAtk += Number(e.defToAtkPct);
    if (e.flatCritPct > 0) flatCrit += Number(e.flatCritPct) > 1 ? Number(e.flatCritPct) / 100 : Number(e.flatCritPct);
    if (e.spdAdvShockTrueDmgPct > 0) spdAdvShock += Number(e.spdAdvShockTrueDmgPct);
    if (e.spdEndTurnBurstPct > 0) {
      const execAmp = e.spdEndTurnExecuteThreshold > 0 ? 1.22 : 1.0;
      spdEndTurnBurst += Number(e.spdEndTurnBurstPct) * execAmp;
    }

    // Defensive
    if (e.permanentDefBonusPct > 0) permDef += Number(e.permanentDefBonusPct);
    if (e.spdToDefPct > 0) spdToDef += Number(e.spdToDefPct);
    if (e.startShieldPct > 0) startShield += Number(e.startShieldPct);
    if (e.turnShieldPct > 0) {
      const iv = Math.max(1, Number(e.turnShieldInterval || 1));
      turnShieldPerTurn += Number(e.turnShieldPct) / iv;
    }
    if (e.spdToTurnShieldPct > 0) spdToTurnShield += Number(e.spdToTurnShieldPct);
    if (e.shieldBonusPct > 0) shieldBonus += Number(e.shieldBonusPct);
    if (e.shieldExplodePct > 0) shieldExplode += Number(e.shieldExplodePct);
    if (e.shieldMitigatePct > 0) shieldMitigate += Number(e.shieldMitigatePct);
    if (e.dmgRedPct > 0) dmgRed += Number(e.dmgRedPct);
    if (e.earlyDmgRedPct > 0) earlyDmgRed += Number(e.earlyDmgRedPct) * Math.min(1, Number(e.earlyDmgRedTurns || 2) / 4);
    if (e.shieldActiveDmgRedPct > 0) shieldActiveDmgRed += Number(e.shieldActiveDmgRedPct) * 0.70;
    if (e.spdToDmgRedPct > 0) spdToDmgRed += Number(e.spdToDmgRedPct);
    if (e.trueDmgResistPct > 0) trueDmgResist += Number(e.trueDmgResistPct);
    if (e.dotResistPct > 0) dotResist += Number(e.dotResistPct);
    if (e.dotShieldResistPct > 0) dotShieldResist += Math.min(0.65, Number(e.dotShieldResistPct));
    if (e.critDmgRedPct > 0) critDmgRed += Number(e.critDmgRedPct);
    if (e.critResistPct > 0) critResist += Number(e.critResistPct);
    if (e.reflectPct > 0) reflectSum += Number(e.reflectPct);
    if (e.reflectBurnPct > 0) reflectExtras += Number(e.reflectBurnPct) * 1.1;
    if (e.reflectFreezeChance > 0) reflectExtras += Number(e.reflectFreezeChance) * 0.42;
    if (e.reflectStunChance > 0) reflectExtras += Number(e.reflectStunChance) * 0.42;
    if (e.reflectAtkDebuffPct > 0) reflectExtras += Number(e.reflectAtkDebuffPct) * 0.50;
    if (e.counterOnHitAtkRatio > 0) {
      counterScore += Number(e.counterOnHitAtkRatio) * (1 + 0.25 * Number(e.counterOnHitDefPierce || 0) + 0.25 * Number(e.counterOnHitShieldPierce || 0));
    }
    if (e.spdToCounterTrueDmgPct > 0) {
      spdCounter += Number(e.spdToCounterTrueDmgPct) * (1 + 0.20 * Number(e.counterOnHitShieldPierce || 0));
    }
    if (e.dodgePct > 0) dodgeSum += Number(e.dodgePct);
    if (e.dodgeCapBonus > 0) dodgeCapBonus += Number(e.dodgeCapBonus);
    if (e.spdLeadDodgeMaxPct > 0) spdLeadDodge += Number(e.spdLeadDodgeMaxPct);
    if (e.dodgeCounterAtkRatio > 0) counterScore += Number(e.dodgeCounterAtkRatio) * 0.42;
    if (e.cheatDeathHpPct > 0) {
      deathDefy += 0.20 + Number(e.cheatDeathHpPct) * 0.35 + Number(e.cheatDeathImmortalTurns || 0) * 0.14;
    }
    if (e.cheatDeathMinHp1ImmortalTurns > 0) {
      deathDefy += 0.18 + Number(e.cheatDeathMinHp1ImmortalTurns) * 0.14;
    }
    if (e.reviveHpPct > 0) {
      deathDefy += 0.18 + Number(e.reviveHpPct) * 0.34 + Number(e.reviveShieldPct || 0) * 0.20;
    }
    if (e.executeBlock) deathDefy += 0.12;

    // Sustain
    if (e.turnHealPct > 0) {
      const iv = Math.max(1, Number(e.turnHealInterval || 1));
      turnHealPerTurn += Number(e.turnHealPct) / iv;
    }
    if (e.healBonusPct > 0) healBonus += Number(e.healBonusPct);
    if (e.spdToHealBonusPct > 0) spdToHealBonus += Number(e.spdToHealBonusPct);
    if (e.lifestealPct > 0) lifesteal += Number(e.lifestealPct);
    if (e.critLifestealPct > 0) lifesteal += Number(e.critLifestealPct) * critRate;
    if (e.onDodgeHealPct > 0) onDodgeHeal += Number(e.onDodgeHealPct);
    if (e.emergencyHealPct > 0) emergencyHeal += Number(e.emergencyHealPct) + Number(e.emergencyDefBonusPct || 0) * 0.40;
    if (e.absorbDmgAsShieldPct > 0) absorbShield += Number(e.absorbDmgAsShieldPct);
    if (e.dmgDealtToShieldPct > 0) dmgToShield += Number(e.dmgDealtToShieldPct);
    if (e.poisonToShieldPct > 0) poisonToShield += Number(e.poisonToShieldPct);
    if (e.siphonEvery3TurnsPct > 0) turnHealPerTurn += (Number(e.siphonEvery3TurnsPct) / 3) * 1.4;
    if (e.turnCleanse > 0) cleansePerTurn += Number(e.turnCleanse);
    if (e.turnCleanseInterval > 0) cleansePerTurn += 1 / Math.max(1, Number(e.turnCleanseInterval));
    if (e.emergencyCleanseCount > 0) cleansePerTurn += 0.25;
    if (e.cleanseTurn2) cleansePerTurn += 0.20;

    // Control & Tempo
    if (e.permanentSpdBonusPct > 0) permSpd += Number(e.permanentSpdBonusPct);
    if (e.firstStrike) firstStrike = true;
    if (e.doubleTurnOnce) doubleTurnOnce = true;
    if (e.phaseShift && typeof e.phaseShift === 'object') {
      phaseShiftScore += 0.26 + Number(e.phaseShift.healPct || 0) * 0.40 + (e.phaseShift.doubleTurn ? 0.14 : 0);
    }
    if (e.earlySpdBonusPct > 0) earlySpdBonus += Number(e.earlySpdBonusPct) * Math.min(1, Number(e.earlySpdBonusTurns || 2) / 3);
    if (e.startSpdStealPct > 0) startSpdSteal += Number(e.startSpdStealPct);
    if (e.startHaxLockTurns > 0) haxLockTurns = Math.max(haxLockTurns, Number(e.startHaxLockTurns));
    if (e.ccProc && typeof e.ccProc === 'object' && e.ccProc.chance > 0) ccChances.push(Number(e.ccProc.chance));
    if (e.charmPct > 0) charmChances.push(Number(e.charmPct));
    if (e.debuffReflectChance > 0) debuffReflChances.push(Number(e.debuffReflectChance));
    if (e.passiveBlindChance > 0) blindChance += Number(e.passiveBlindChance);
    if (e.spdDebuffOnHitPct > 0) debuffOffense += Math.min(0.55, Number(e.spdDebuffMaxTotal || e.spdDebuffOnHitPct * 2.5)) * 0.65;
    if (e.startSpdDebuffPct > 0) debuffOffense += Number(e.startSpdDebuffPct) * 0.70;
    if (e.startAtkDebuffPct > 0) debuffOffense += Number(e.startAtkDebuffPct) * 0.75;
    if (e.atkDebuffPct > 0) debuffOffense += Number(e.atkDebuffPct) * 0.65;
    if (e.defDebuffPerHitPct > 0) debuffOffense += Math.min(0.60, Number(e.defDebuffMaxTotal || e.defDebuffPerHitPct * 3)) * 0.65;
    if (e.defDebuffPct > 0) debuffOffense += Number(e.defDebuffPct) * 0.60;
    if (e.hitEnemyDmgDebuffPct > 0) debuffOffense += Number(e.hitEnemyDmgDebuffPct) * 0.75;
    if (e.enemyAccDebuffPct > 0) debuffOffense += Number(e.enemyAccDebuffPct) * 0.65;
    if (e.enemyCritDebuffPct > 0) debuffOffense += Number(e.enemyCritDebuffPct) * 0.45;
    if (e.enemyHealRedPct > 0) healRed = Math.max(healRed, Number(e.enemyHealRedPct));
    if (e.healRedOnHitPct > 0) healRed = Math.max(healRed, Number(e.healRedOnHitPct));
    if (e.stripEnemyBuffInterval > 0) stripRate += 1 / Math.max(1, Number(e.stripEnemyBuffInterval));
    if (e.stealShieldEvery2TurnsPct > 0) stealShieldRate += Number(e.stealShieldEvery2TurnsPct) * 0.5;
    if (e.ccImmuneAll) ccDefense = Math.max(ccDefense, 0.36);
    else if (e.ccImmuneBasic) ccDefense = Math.max(ccDefense, 0.24);
    if (e.ccResistPct > 0) ccDefense = Math.max(ccDefense, Math.min(0.85, Number(e.ccResistPct)) * 0.34);
    if (e.stunImmuneTurns > 0) ccDefense = Math.max(ccDefense, Math.min(3, Number(e.stunImmuneTurns)) * 0.06);
    if (e.flatAccuracyBonus > 0) flatAcc += Number(e.flatAccuracyBonus);
    if (e.onDodgeStealAtkPct > 0) debuffOffense += Number(e.onDodgeStealAtkPct) * 0.90;
    if (e.onDodgeAtkBuffPct > 0) atkStackScore += Number(e.onDodgeAtkBuffPct) * 1.10;
  }

  // Combine capped offensive stats
  const effDefPierce = combinePierceSources(defPierceList, 0.72);
  const effShieldPierce = combinePierceSources(shieldPierceList, isFuyumi ? 0.75 : 0.65);
  const effSpdToAtk = Math.min(0.65, spdToAtk);
  const effDefToAtk = Math.min(0.65, defToAtk);
  const effFlatCrit = Math.min(0.90, flatCrit);

  const offensive = round4(
    effDefPierce * 0.85
    + effShieldPierce * 0.78
    + critDefPierce * critRate * 0.50
    + critShieldPierce * critRate * 0.45
    + Math.min(0.80, critDmgBonus) * critRate * 0.90
    + Math.min(0.60, critBonusTrueAtk) * critRate * 1.10
    + Math.min(0.60, bonusTrueAtk) * 1.25
    + Math.min(0.25, bonusMaxHpDmg) * 2.40
    + Math.min(0.65, ignoreDmgRed) * 0.95
    + Math.min(0.85, dodgeIgnore) * 0.55
    + Math.min(0.60, antiShieldDmg) * 0.55
    + Math.min(2.00, shieldDmgMultExcess) * 0.16
    + Math.min(0.30, bonusTrueShieldBreak) * 0.85
    + Math.min(0.50, shieldActiveAtk) * 0.65
    + Math.min(0.60, condDmgBonus) * 0.75
    + Math.min(1.20, extraStrikeScore) * 0.85
    + Math.min(0.80, atkStackScore) * 0.80
    + Math.min(0.40, executeScore) * 0.85
    + Math.min(0.32, dotOffense) * 2.60
    + effSpdToAtk * 0.95 * spdFactor
    + effDefToAtk * 0.90
    + effFlatCrit * 0.68
    + Math.min(1.60, spdAdvShock) * 0.36 * spdFactor
    + Math.min(1.50, spdEndTurnBurst) * 0.40 * spdFactor
    + (isFuyumi ? 0.45 : 0)
  );

  // Combine capped defensive stats
  const effPermDef = Math.min(0.35, permDef);
  const effSpdToDef = Math.min(0.65, spdToDef);
  const effReflect = Math.min(0.65, reflectSum);
  const effDodge = Math.min(0.55 + Math.min(0.15, dodgeCapBonus), dodgeSum);
  const effDotResist = Math.min(0.55, dotResist);
  const effDmgRed = Math.min(0.65, dmgRed);
  const effTrueRes = Math.min(0.65, trueDmgResist);

  const defensive = round4(
    effPermDef * 0.85
    + effSpdToDef * 0.65 * spdFactor
    + Math.min(2.00, startShield) * 0.30
    + Math.min(0.40, turnShieldPerTurn) * 1.65
    + Math.min(2.20, spdToTurnShield) * 0.24 * spdFactor
    + Math.min(0.60, shieldBonus) * 0.50
    + Math.min(0.45, shieldExplode) * 0.60
    + Math.min(0.60, shieldMitigate) * 0.42
    + effDmgRed * 1.10
    + Math.min(0.35, earlyDmgRed) * 0.70
    + Math.min(0.45, shieldActiveDmgRed) * 0.65
    + Math.min(0.50, spdToDmgRed) * 1.25 * spdFactor
    + effTrueRes * 0.78
    + effDotResist * 0.55
    + Math.min(0.65, dotShieldResist) * 0.25
    + Math.min(0.60, critDmgRed) * 0.42
    + Math.min(0.60, critResist) * 0.42
    + effReflect * 0.68
    + Math.min(0.50, reflectExtras) * 0.55
    + Math.min(1.40, counterScore) * 0.42
    + Math.min(1.60, spdCounter) * 0.32 * spdFactor
    + effDodge * 0.95
    + Math.min(0.45, spdLeadDodge) * 0.65 * spdFactor
    + Math.min(0.85, deathDefy) * 0.85
    + (isFuyumi ? 0.40 : 0)
  );

  // Combine sustain
  const effLifesteal = Math.min(0.65, lifesteal);
  const effTurnHeal = Math.min(0.34, turnHealPerTurn);
  const effHealBonus = Math.min(0.80, healBonus);
  const sustain = round4(
    effTurnHeal * 2.25
    + effHealBonus * 0.45
    + Math.min(0.75, spdToHealBonus) * 0.50 * spdFactor
    + effLifesteal * 0.95
    + Math.min(0.25, onDodgeHeal) * 0.95
    + Math.min(0.65, emergencyHeal) * 0.45
    + Math.min(0.60, absorbShield) * 0.68
    + Math.min(0.50, dmgToShield) * 0.65
    + Math.min(0.65, poisonToShield) * 0.42
    + Math.min(2.00, cleansePerTurn) * 0.24
  );

  // Combine control & tempo
  const effPermSpd = Math.min(0.30, permSpd);
  const effSpdSteal = Math.min(0.32, startSpdSteal);
  const effCc = combineIndep(ccChances);
  const effCharm = combineIndep(charmChances);
  const effDebuffRefl = combineIndep(debuffReflChances);

  const controlTempo = round4(
    effPermSpd * 1.15
    + (firstStrike ? 0.16 : 0)
    + (doubleTurnOnce ? 0.24 : 0)
    + Math.min(0.55, phaseShiftScore)
    + Math.min(0.30, earlySpdBonus) * 0.65
    + effSpdSteal * 0.95
    + Math.min(3, haxLockTurns) * 0.14
    + effCc * 0.72
    + effCharm * 0.72
    + effDebuffRefl * 0.48
    + Math.min(0.45, blindChance) * 0.55
    + Math.min(0.90, debuffOffense) * 0.60
    + Math.min(0.85, healRed) * 0.40
    + Math.min(1.00, stripRate) * 0.28
    + Math.min(0.50, stealShieldRate) * 0.55
    + ccDefense
    + Math.min(0.40, flatAcc) * 0.45
  );

  // Axis 5: Genesis & Ultimate Synergy
  const isEvoOrHigher = stage === 'chan_than' || stage === 'hon_nguyen';
  const isHn = stage === 'hon_nguyen' && Boolean(ALL_V20_HON_NGUYEN_BY_PET[combatant.petType] || isFuyumi);
  const petUltScore = isEvoOrHigher ? scoreUltimateDef(combatant.ultimateDef, true) : 0;

  let relicUltScore = 0;
  let relicGenesisScore = 0;
  let sigSetScore = 0;
  if (includeSignatureSet) {
    const activeRelicUlts = getActiveSignatureRelicUltimates(combatant);
    for (const u of activeRelicUlts) {
      relicUltScore += scoreUltimateDef(u, false);
    }
    const activeSigGen = getCombatantSignatureGenesisList(combatant);
    for (const sg of activeSigGen) {
      relicGenesisScore += scoreSignatureGenesisLaw(sg);
    }
    const sb = combatant.signatureSetBonus || {};
    if (sb.active) {
      sigSetScore += (Number(sb.skillPowerBonusPct || 0) / 100) * 0.65;
      sigSetScore += (Number(sb.defPiercePct || 0) / 100) * 0.45;
      sigSetScore += Number(sb.bonusStartingLinhMach || 0) * 0.06;
      if (sb.daoHoTuyetDoi) sigSetScore += 0.08;
    }
  }

  const tierRank = getTierRank(combatant);
  const petGenesisScore = isHn ? scorePetGenesisSkill(GENESIS_SKILL_REGISTRY[combatant.petType], tierRank) : 0;
  const genesisSynergy = round4(petUltScore + relicUltScore + petGenesisScore + relicGenesisScore + sigSetScore);

  const totalHaxPotency = round4(offensive + defensive + sustain + controlTempo + genesisSynergy);
  const haxMult = round4(1 + 0.32 * Math.pow(Math.max(0, totalHaxPotency), 0.78));

  return {
    haxMult,
    haxBreakdown: {
      offensive,
      defensive,
      sustain,
      controlTempo,
      genesisSynergy,
      spdFactor: round4(spdFactor),
      petUltScore: round4(petUltScore),
      relicUltScore: round4(relicUltScore),
      petGenesisScore: round4(petGenesisScore),
      relicGenesisScore: round4(relicGenesisScore),
      sigSetScore: round4(sigSetScore),
      totalHaxPotency,
    },
  };
}

/**
 * Tính SuMi-ECP v3.0 tất định cho một Linh Thú ở cảnh giới & cấu hình Trấn Bảo chỉ định.
 */
export async function computePetECP(petType, { stage = 'hon_nguyen', includeSignatureSet = true } = {}) {
  const cleanId = String(petType || '').trim();
  const catalogPet = PET_BY_TYPE[cleanId];
  if (!catalogPet) {
    throw new Error(`computePetECP: Unknown petType "${cleanId}"`);
  }

  const normStage = stage === 'base' || stage === 'chan_than' ? stage : 'hon_nguyen';
  const hasHn = Boolean(ALL_V20_HON_NGUYEN_BY_PET[cleanId] || cleanId === 'cuu_vi_hong_ho');
  const isEvolved = normStage === 'chan_than' || normStage === 'hon_nguyen';
  const isHonNguyen = normStage === 'hon_nguyen' && hasHn;
  const sigStage = normStage === 'hon_nguyen' ? 3 : (normStage === 'chan_than' ? 2 : 1);

  const isVamp = isVampirePetType(cleanId);
  const sigSet = includeSignatureSet ? (V26_SIGNATURE_BY_PET[cleanId] || null) : null;
  const vampDomSet = includeSignatureSet && isVamp ? (V30_VAMPIRE_SIG_DOMAINS_BY_PET[cleanId] || null) : null;
  const equipment = sigSet
    ? {
        weapon: sigSet.weapon ? { ...sigSet.weapon, enchant_grade: 'S', signature_stage: sigStage, signature_refine: 5 } : null,
        gem: sigSet.gem ? { ...sigSet.gem, enchant_grade: 'S', signature_stage: sigStage, signature_refine: 5 } : null,
        soul: sigSet.soul ? { ...sigSet.soul, enchant_grade: 'S', signature_stage: sigStage, signature_refine: 5 } : null,
      }
    : (vampDomSet
      ? {
          weapon: EQUIPMENT_BY_ID.sig_weapon_vinh_da_huyet_tinh_elf ? { ...EQUIPMENT_BY_ID.sig_weapon_vinh_da_huyet_tinh_elf, enchant_grade: 'S', signature_stage: sigStage, signature_refine: 5 } : null,
          gem: EQUIPMENT_BY_ID.sig_gem_doa_lac_angel ? { ...EQUIPMENT_BY_ID.sig_gem_doa_lac_angel, enchant_grade: 'S', signature_stage: sigStage, signature_refine: 5 } : null,
          soul: EQUIPMENT_BY_ID.sig_soul_tram_nguyet_elf ? { ...EQUIPMENT_BY_ID.sig_soul_tram_nguyet_elf, enchant_grade: 'S', signature_stage: sigStage, signature_refine: 5 } : null,
        }
      : { weapon: null, gem: null, soul: null });
  const domainLoadout = vampDomSet
    ? {
        domain: vampDomSet.domain ? { ...vampDomSet.domain, enchant_grade: 'S', signature_stage: sigStage, signature_refine: 5 } : null,
        sense: vampDomSet.sense ? { ...vampDomSet.sense, enchant_grade: 'S', signature_stage: sigStage, signature_refine: 5 } : null,
        realm: vampDomSet.realm ? { ...vampDomSet.realm, enchant_grade: 'S', signature_stage: sigStage, signature_refine: 5 } : null,
      }
    : { domain: null, sense: null, realm: null };

  const scaled = computeScaledPetBaseStats(catalogPet, 100, 10, isEvolved, isHonNguyen);
  const combatant = await compileCombatant(
    {
      user_id: `ecp_v30_${cleanId}`,
      username: `ECP_${cleanId}`,
      level: 100,
      pet: {
        pet_type: cleanId,
        level: 100,
        star: 10,
        atk: scaled.atk,
        def: scaled.def,
        spd: scaled.spd,
        enchant_grade: 'S',
        is_evolved: isEvolved,
        is_hon_nguyen: isHonNguyen,
        evo_stats_applied: isEvolved,
        hn_stats_applied: isHonNguyen,
      },
      equipment,
      domain_loadout: domainLoadout,
    },
    'attacker',
    { ignoreDiscontent: true, skipExplorerCheck: true },
  );

  // Tách bạch các buff chuyển hóa chỉ số đến từ HAX ra khỏi StatECP thuần (chúng được chấm điểm đầy đủ trong haxMult!)
  const activeV13 = getCombatantV13HaxList(combatant);
  const permDefBonus = Math.min(0.35, activeV13.reduce((s, e) => s + Number(e.permanentDefBonusPct || 0), 0));
  const permSpdBonus = Math.min(0.30, activeV13.reduce((s, e) => s + Number(e.permanentSpdBonusPct || 0), 0));
  const spdToDefPct = Math.min(0.65, Number(combatant.state?._compiledSpdToDefPct || 0));

  const setMult = (1 + (Number(combatant.setBonus?.statBonusPct || 0) / 100))
    * (1 + (Number(combatant.signatureSetBonus?.statBonusPct || 0) / 100))
    * (1 + (Number(combatant.signatureSetBonus?.bondResonancePct || 0) / 100));

  const preSpdDef = Math.max(1, combatant.def - Math.round(combatant.spd * spdToDefPct));
  const pureDef = preSpdDef / (1 + permDefBonus);
  const pureSpd = combatant.spd / (1 + permSpdBonus);
  const pureAtk = combatant.atk;
  const defDeltaForHp = Math.max(0, (combatant.def - pureDef) / Math.max(0.01, setMult));
  const hnHpMult = isHonNguyen ? Number(ALL_V20_HON_NGUYEN_BY_PET[cleanId]?.hp_mult || 1) : 1;
  const combatHpMult = Number(catalogPet.combat_hp_mult || 1) || 1;
  const pureMaxHp = Math.max(500, combatant.maxHp - Math.round(defDeltaForHp * 7 * hnHpMult * combatHpMult * setMult));
  const pureCrit = Math.min(0.95, 0.05 + (Number(combatant.bonusCrit || 0) / 100));

  const offenseScore = pureAtk * (1 + 0.50 * pureCrit);
  const durabilityScore = (pureMaxHp / 25) * (1 + pureDef / (pureDef + 22000));
  const tempoScore = pureSpd;
  const tierRank = getTierRank(combatant);
  const tierRankMult = tierRank >= 6 ? 1.25 : 1.0;

  const statEcp = Math.round(
    Math.pow(Math.max(1, offenseScore), 0.42)
    * Math.pow(Math.max(1, durabilityScore), 0.36)
    * Math.pow(Math.max(1, tempoScore), 0.22)
    * tierRankMult,
  );

  const hasSigBundle = Boolean(includeSignatureSet && (sigSet || vampDomSet));
  const { haxMult, haxBreakdown } = evaluateHaxAxes(combatant, normStage, hasSigBundle);
  const totalEcp = Math.round(statEcp * haxMult);

  return {
    petType: cleanId,
    faction: resolvePetFaction(catalogPet),
    stage: normStage,
    includeSignatureSet: hasSigBundle,
    totalEcp,
    statEcp,
    haxMult,
    statBreakdown: {
      atk: Math.round(pureAtk),
      def: Math.round(pureDef),
      spd: Math.round(pureSpd),
      maxHp: Math.round(pureMaxHp),
      critRate: round4(pureCrit),
      compiledAtk: combatant.atk,
      compiledDef: combatant.def,
      compiledSpd: combatant.spd,
      compiledMaxHp: combatant.maxHp,
      compiledCritRate: round4(combatant.critRate),
      offenseScore: Math.round(offenseScore),
      durabilityScore: Math.round(durabilityScore),
      tempoScore: Math.round(tempoScore),
      powerScore: combatant.powerScore,
      tierRank,
      tierRankMult,
    },
    haxBreakdown,
  };
}

/**
 * Tính ngưỡng chuẩn SuMi-ECP v3.0 của thế hệ Gen-1 (Ver 2.7) theo từng chủng tộc (angel / elf / kemo).
 */
export async function computeFactionBaselineECP(faction, { stage = 'hon_nguyen', includeSignatureSet = true } = {}) {
  const normFaction = normalizeFactionKey(faction);
  const factionPetMap = {
    angel: V27_ANGEL_PETS.map((p) => p.pet_type),
    elf: V27_ELF_PETS.map((p) => p.pet_type),
    kemo: V27_KEMO_PETS.map((p) => p.pet_type),
  };
  const petTypes = factionPetMap[normFaction] || [];
  if (petTypes.length === 0) {
    throw new Error(`computeFactionBaselineECP: Unsupported or empty Gen-1 faction "${faction}"`);
  }

  const pets = [];
  for (const pt of petTypes) {
    pets.push(await computePetECP(pt, { stage, includeSignatureSet }));
  }

  const count = pets.length;
  const meanTotalEcp = Math.round(pets.reduce((s, r) => s + r.totalEcp, 0) / count);
  const meanStatEcp = Math.round(pets.reduce((s, r) => s + r.statEcp, 0) / count);
  const meanHaxMult = round4(pets.reduce((s, r) => s + r.haxMult, 0) / count);

  return {
    faction: normFaction,
    generation: 'gen1_v27',
    stage,
    includeSignatureSet,
    petTypes,
    count,
    meanTotalEcp,
    meanStatEcp,
    meanHaxMult,
    pets,
  };
}
