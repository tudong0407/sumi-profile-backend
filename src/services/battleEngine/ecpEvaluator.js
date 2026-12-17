/**
 * src/services/battleEngine/ecpEvaluator.js
 * SuMi-ECP v3.0 — Thuật Toán Đo Sức Mạnh Chiến Đấu Tất Định (Deterministic Effective Combat Power):
 * - Sử dụng 100% chỉ số biên dịch thực tế từ `statsCompiler.js` (`compileCombatant`) kết hợp trọng số
 *   thực chiến 60 hiệp trên 5 trục sức mạnh HAX (`offensive`, `defensive`, `sustain`, `controlTempo`, `genesisSynergy`).
 * - KHÔNG dùng mô phỏng Monte Carlo / tỉ lệ thắng; cùng một đầu vào luôn trả kết quả đồng nhất tuyệt đối.
 * - Phản ánh đầy đủ cơ chế thực chiến Ver 3.0:
 *   + Trần thực tế của engine (`turnCleanse <= 1`, trần cộng dồn Burn/Poison xuyên Khiên).
 *   + Toàn bộ 3/3 Huyết Vực Cứu Cực của Tộc Vampire (`combineModifierMaps`, bào Linh Mạch, Mode Shock,
 *     hút máu xuyên Khiên `lifestealPiercesShield`, Huyết Thuế Phệ Dưỡng) đối xứng với 3/3 Trấn Pháp Bảo.
 *   + Định lượng thực chiến Thần Kỹ Sáng Thế (`scorePetGenesisSkill`) theo sát thương MaxHP%, DoT,
 *     duy trì/thanh tẩy, giảm ST, DEF-scale, Bán Rã Buff/Vực & Bỉ Ngạn Luân Hồi (không đếm số hook thô).
 * - Tách bạch StatECP thuần khỏi các nội tại chuyển hóa chỉ số trong HAX để không tính trùng.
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
import { combineModifierMaps } from './domainEngine.js';
import { getActiveSignatureRelicUltimates } from './ultimateEngine.js';
import {
  GENESIS_SKILL_REGISTRY,
  getTierRank,
  getCombatantSignatureGenesisList,
} from './genesisEngine.js';

export const ECP_VERSION = '3.0';

// Calibrated 60-turn Lv.100 10-star analytical combat weights (100% general, zero pet-ID hardcodes)
const ECP_AXIS_WEIGHTS = Object.freeze({
  pierce: 0.78,
  petDot: 6.40,
  dotIgnoreShield: 1.40,
  spdOffense: 0.50,
  defCounter: 1.55,
  dmgRed: 0.85,
  spdToDmgRed: 1.35,
  petResist: 5.50,
  allResist: 1.70,
  dodge: 2.00,
  turnHeal: 2.35,
  lifesteal: 0.65,
  cleanse: 0.48,
  ccMult: 0.62,
  healRed: 0.65,
  debuffOff: 1.50,
  haxLock: 0.38,
  strip: 0.48,
  genesisMaxHp: 8.40,
  genesisSustain: 1.25,
  genesisLaw: 4.70,
  genesisDef: 1.70,
  vampireDomainSuppress: 0.98,
  vampireDomainEvasion: 1.38,
  vampireDomainModScale: 0.38,
  kitBalanceSynergy: 0.45,
  noCleanseSlowPenalty: 0.85,
  pureHealAntiHealPenalty: 1.15,
  haxCoef: 0.22,
  haxPowExp: 0.80,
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
  if (atkRatio > 0) raw += atkRatio * 0.12;
  if (ef.trueAtkRatio > 0) raw += Number(ef.trueAtkRatio) * 0.26;
  if (ef.trueMaxHpDmgPct > 0) raw += Number(ef.trueMaxHpDmgPct) * 1.45;
  if (ef.defScalePct > 0) raw += Number(ef.defScalePct) * 0.18;
  if (ef.defPierce > 0) raw += Number(ef.defPierce) * 0.15;
  if (ef.shieldPierce > 0) raw += Number(ef.shieldPierce) * 0.17;
  if (ef.guaranteeCrit) raw += 0.06;
  if (ef.ignoreDmgRed) raw += 0.12;
  if (ef.ignoreDodge) raw += 0.08;
  if (ef.destroyEnemyShield) raw += 0.14;

  const healPct = Number(ef.healMaxHpPct || ef.healPct || 0);
  const shieldPct = Number(ef.shieldMaxHpPct || ef.shieldPct || 0);
  if (healPct > 0) raw += healPct * 0.36;
  if (shieldPct > 0) raw += shieldPct * 0.42;
  if (ef.cleanseAll) raw += 0.12;
  if (ef.reflectAllDebuffs) raw += 0.12;
  if (ef.stripAllBuffs) raw += 0.16;
  else if (ef.stripBuffCount > 0) raw += Number(ef.stripBuffCount) * 0.06;
  if (ef.guaranteeDodgeNextHit) raw += 0.08;

  if (ef.freezeTurns > 0) raw += Number(ef.freezeTurns) * 0.28;
  if (ef.freezeChance > 0) raw += Number(ef.freezeChance) * 0.24;
  if (ef.stunChance > 0) raw += Number(ef.stunChance) * 0.18;
  if (ef.blindTurns > 0) raw += Number(ef.blindTurns) * 0.08;

  if (ef.burnPct > 0) raw += Number(ef.burnPct) * (ef.burnIgnoresShield ? 2.00 : 1.10);
  if (ef.poisonPct > 0) raw += Number(ef.poisonPct) * 1.85;
  if (ef.bleedPct > 0) raw += Number(ef.bleedPct) * 1.10;
  if (ef.lifestealUltPct > 0) raw += Number(ef.lifestealUltPct) * 0.25;

  if (ef.atkBuffPct > 0) raw += Number(ef.atkBuffPct) * 0.18;
  if (ef.defBuffPct > 0) raw += Number(ef.defBuffPct) * 0.16;
  if (ef.spdBuffPct > 0) raw += Number(ef.spdBuffPct) * 0.18;
  if (ef.dodgeBuffPct > 0) raw += Number(ef.dodgeBuffPct) * 0.24;
  if (ef.dmgRedPct > 0) raw += Number(ef.dmgRedPct) * 0.32;
  if (ef.trueDmgResistBuffPct > 0) raw += Number(ef.trueDmgResistBuffPct) * 0.28;
  if (ef.shieldReflectPct > 0) raw += Number(ef.shieldReflectPct) * 0.16;
  if (ef.spdStealPct > 0) raw += Number(ef.spdStealPct) * 0.38;
  if (ef.spdDebuffPct > 0) raw += Number(ef.spdDebuffPct) * 0.22;
  if (ef.atkDebuffPct > 0) raw += Number(ef.atkDebuffPct) * 0.18;
  if (ef.defDebuffPct > 0) raw += Number(ef.defDebuffPct) * 0.20;
  if (ef.enemyDmgDebuffPct > 0) raw += Number(ef.enemyDmgDebuffPct) * 0.24;
  if (ef.healReductionPct > 0) raw += Number(ef.healReductionPct) * 0.34;
  if (ef.stealAtkDefPct > 0) raw += Number(ef.stealAtkDefPct) * 0.50;
  if (ef.addLinhMach > 0) raw += Number(ef.addLinhMach) * 0.08;
  if (ef.stealAndNullifyEnemyUlt) raw += 0.40;

  if (ef.sustainedAura && typeof ef.sustainedAura === 'object') {
    const a = ef.sustainedAura;
    const dur = Math.max(1, Number(a.durationTurns || 3));
    const durFactor = Math.min(1.35, dur / 3);
    let auraScore = 0;
    if (a.siphonDotPct > 0) auraScore += Number(a.siphonDotPct) * 4.8;
    if (a.shockDotPct > 0) auraScore += Number(a.shockDotPct) * 3.5;
    if (a.judgmentDotPct > 0) auraScore += Number(a.judgmentDotPct) * 3.5;
    if (a.mistDotPct > 0) auraScore += Number(a.mistDotPct) * 4.0;
    if (a.healPerTurnPct > 0) auraScore += Number(a.healPerTurnPct) * 2.2;
    if (a.defShieldPerTurnMult > 0) auraScore += Number(a.defShieldPerTurnMult) * 0.40;
    if (a.shieldErodePct > 0) auraScore += Number(a.shieldErodePct) * 0.80;
    if (a.spdSlowPct > 0) auraScore += Number(a.spdSlowPct) * 0.70;
    if (a.stripBuffPerTurn > 0) auraScore += Number(a.stripBuffPerTurn) * 0.16;
    if (a.linhMachPerTurn > 0) auraScore += Number(a.linhMachPerTurn) * 0.10;
    raw += auraScore * durFactor;
  }

  return raw * cadenceFactor * (isPetUlt ? 0.62 : 0.34);
}

function scoreSignatureGenesisLaw(sg) {
  if (!sg || typeof sg !== 'object') return 0;
  const p = sg.params || {};
  let s = 0;
  if (p.dmgMult > 0) s += Number(p.dmgMult) * 0.90;
  if (p.trueAtkPct > 0) s += Number(p.trueAtkPct) * 0.55;
  if (p.defScaleTruePct > 0) s += Number(p.defScaleTruePct) * 0.65;
  if (p.spdScaleTruePct > 0) s += Number(p.spdScaleTruePct) * 0.48;
  if (p.shieldToTruePct > 0) s += Number(p.shieldToTruePct) * 0.58;
  if (p.shieldErodePct > 0) s += Number(p.shieldErodePct) * 0.60;
  if (p.burnBonusPct > 0) s += Number(p.burnBonusPct) * 2.80;
  if (p.venomTruePct > 0) s += Number(p.venomTruePct) * 2.80;
  if (p.stealAtkPct > 0) s += Number(p.stealAtkPct) * 1.40;
  if (p.siphonPct > 0) s += Number(p.siphonPct) * 3.20;
  if (p.wardDmgCutPct > 0) s += Number(p.wardDmgCutPct) * 1.50;
  if (p.turnShieldPct > 0) s += Number(p.turnShieldPct) * 1.60;
  if (p.turnHealPct > 0) s += Number(p.turnHealPct) * 1.80;
  if (p.veinEvery2Turns > 0) s += Number(p.veinEvery2Turns) * 0.10;
  if (p.spdPulsePct > 0) s += Number(p.spdPulsePct) * 0.80;
  if (p.ultCdReduce > 0) s += Number(p.ultCdReduce) * 0.08;
  return s;
}

const _genesisAnalysisCache = new WeakMap();

function analyzePetGenesisSkill(skill) {
  if (!skill || typeof skill !== 'object') {
    return {
      gDot: 0,
      gPreMaxHp: 0,
      gEndMaxHp: 0,
      gTurnHeal: 0,
      gSustainCalls: 0,
      gDefScale: 0,
      gCutEnemyPierce: 0,
      gCleanse: 0,
      gDr: 0,
      gHealRed: 0,
      gPreShieldSiphon: 0,
      gBloodTaxScale: 0,
      gBuffDecay: 0,
      gBingan: 0,
      gIgnoreDr: 0,
      gRevive: 0,
      gFirstStrike: 0,
      gEndShieldErode: 0,
      gSpdDebuff: 0,
      gVeinGen: 0,
      gEndSpdTrue: 0,
      gPreSpdTrue: 0,
      gPreAtkTrue: 0,
      gPostCounter: 0,
    };
  }
  const cached = _genesisAnalysisCache.get(skill);
  if (cached) return cached;

  const hookSrc = (h) => (typeof skill[h] === 'function' ? skill[h].toString() : '');
  const sBattle = hookSrc('onBattleStart');
  const sTurnStart = hookSrc('onTurnStart');
  const sPreAtk = hookSrc('onPreAttack');
  const sRecv = hookSrc('onReceiveDamage');
  const sPost = hookSrc('onPostDamage');
  const sTurnEnd = hookSrc('onTurnEnd');
  const allSrc = [sBattle, sTurnStart, sPreAtk, sRecv, sPost, hookSrc('onFatalCheck'), sTurnEnd].join('\n');
  const desc = String(skill.desc || '');

  const gDot = Math.min(
    0.16,
    [...allSrc.matchAll(/apply(?:Burn|Poison)\([^)]*pct:\s*([0-9.]+)/g)]
      .map((m) => Number(m[1]) || 0)
      .reduce((a, b) => a + b, 0),
  );
  const gPreMaxHp = Math.min(
    0.12,
    [...sPreAtk.matchAll(/(?:target|foe)\.maxHp\s*\*\s*(?:scale\()?([0-9.]+)/g)]
      .map((m) => Number(m[1]) || 0)
      .reduce((a, b) => a + b, 0),
  );
  const gEndMaxHp = Math.min(
    0.12,
    [...sTurnEnd.matchAll(/(?:target|foe|burning)\.maxHp\s*\*\s*(?:scale\()?([0-9.]+)/g)]
      .map((m) => Number(m[1]) || 0)
      .reduce((a, b) => a + b, 0),
  );
  const gTurnHealMatches = [
    ...sTurnStart.matchAll(/(?:ctx\.heal|applyHeal)\([^)]*?(?:scale\(\s*([0-9.]+)\s*,\s*['"]selfHeal['"]|maxHp\s*\*\s*([0-9.]+))/g),
  ].map((m) => Number(m[1] || m[2] || 0));
  const gTurnHeal = gTurnHealMatches.length ? Math.min(0.14, Math.max(...gTurnHealMatches)) : 0;
  const gSustainCalls = Math.min(4, (sTurnStart + sTurnEnd).match(/(?:ctx\.heal|applyHeal|ctx\.shield|addShield)\(/g)?.length || 0);
  const gDefScale = Math.min(
    0.90,
    [...allSrc.matchAll(/actor\.def\s*\*\s*scale\(\s*([0-9.]+)/g)]
      .map((m) => Number(m[1]) || 0)
      .reduce((a, b) => a + b, 0),
  );
  const gCutEnemyPierce = (/enemyDefPiercePenalty|defPierceCut|piercePenalty/.test(allSrc) || /giảm\s+\d+%\s+Xuyên\s+DEF/.test(desc)) ? 1 : 0;
  const gCleanse = /ctx\.cleanse\(|cleanseCombatantDebuffs/.test(sTurnStart) ? 1 : 0;
  const gDrMatches = [...sRecv.matchAll(/scale\(\s*([0-9.]+)\s*,\s*['"]selfDr['"]\s*\)/g)].map((m) => Number(m[1]) || 0);
  const gDr = gDrMatches.length ? Math.min(0.22, Math.max(...gDrMatches)) : 0;
  const gHealRedMatches = [...allSrc.matchAll(/applyDebuff\([^)]*['"]healRed['"][^,]*,[^,]*,\s*([0-9.]+)/g)].map((m) => Number(m[1]) || 0);
  const gHealRed = gHealRedMatches.length ? Math.min(0.50, Math.max(...gHealRedMatches)) : 0;
  const gPreShieldSiphon = /ctx\.shield\(|addShield\(/.test(sPreAtk) ? 1 : 0;
  const taxMatch = allSrc.match(/taxScale:\s*([0-9.]+)/);
  const gBloodTaxScale = taxMatch ? Number(taxMatch[1]) : (/runVampireBloodTaxTurnEnd/.test(allSrc) ? 1.0 : 0);
  const gBuffDecay = /halfLifeStage|domainRuntime\.own\.buffs/.test(allSrc) ? 1 : 0;
  const gBingan = /Bỉ Ngạn Ký Sinh|spiderLily|petalStage/.test(allSrc + desc) ? 1 : 0;
  const gIgnoreDr = /ignoreEnemyDmgRedPct/.test(sPreAtk) ? 1 : 0;
  const gRevive = typeof skill.onFatalCheck === 'function' ? 1 : 0;
  const gFirstStrike = Number(skill.firstStrikePriority || 0);
  const gEndShieldErode = /shield\s*=\s*Math\.max/.test(sTurnEnd) ? 1 : 0;
  const gSpdDebuff = /applyDebuff\([^)]*['"]spd['"]/.test(sBattle) ? 1 : 0;
  const gVeinGen = /addDomainEnergy\(/.test(sTurnStart) ? 1 : 0;
  const gEndSpdTrue = Math.min(
    0.55,
    [...sTurnEnd.matchAll(/(?:effSpd|getEffectiveCombatSpd\(actor\))\s*\*\s*scale\(\s*([0-9.]+)/g)]
      .map((m) => Number(m[1]) || 0)
      .reduce((a, b) => a + b, 0),
  );
  const gPreSpdTrue = Math.min(
    0.45,
    [...sPreAtk.matchAll(/(?:effSpd|getEffectiveCombatSpd\(actor\))\s*\*\s*scale\(\s*([0-9.]+)/g)]
      .map((m) => Number(m[1]) || 0)
      .reduce((a, b) => a + b, 0),
  );
  const gPreAtkTrue = Math.min(
    0.35,
    [...sPreAtk.matchAll(/actor\.atk\s*\*\s*scale\(\s*([0-9.]+)/g)]
      .map((m) => Number(m[1]) || 0)
      .reduce((a, b) => a + b, 0),
  );
  const gPostCounter = typeof skill.onPostDamage === 'function' && /dealGenesisDmg/.test(sPost) ? 1 : 0;

  const analysis = {
    gDot,
    gPreMaxHp,
    gEndMaxHp,
    gTurnHeal,
    gSustainCalls,
    gDefScale,
    gCutEnemyPierce,
    gCleanse,
    gDr,
    gHealRed,
    gPreShieldSiphon,
    gBloodTaxScale,
    gBuffDecay,
    gBingan,
    gIgnoreDr,
    gRevive,
    gFirstStrike,
    gEndShieldErode,
    gSpdDebuff,
    gVeinGen,
    gEndSpdTrue,
    gPreSpdTrue,
    gPreAtkTrue,
    gPostCounter,
  };
  _genesisAnalysisCache.set(skill, analysis);
  return analysis;
}

function scorePetGenesisSkill(skill, tierRank = 5) {
  if (!skill || typeof skill !== 'object') return { score: 0, meta: analyzePetGenesisSkill(null) };
  const m = analyzePetGenesisSkill(skill);
  const W = ECP_AXIS_WEIGHTS;
  const score =
    0.25
    + (m.gDot * 0.85 + m.gPreMaxHp * 1.15 + m.gEndMaxHp * 0.95) * W.genesisMaxHp
    + (m.gTurnHeal * 2.1 + m.gSustainCalls * 0.14 + m.gCleanse * 0.32 + m.gDr * 1.55 + m.gPreShieldSiphon * 0.35 + m.gRevive * 0.22) * W.genesisSustain
    + (m.gBuffDecay * 1.05 + m.gBingan * 0.95) * W.genesisLaw
    + (m.gDefScale * 1.15 + m.gCutEnemyPierce * 0.45) * W.genesisDef
    + (m.gBloodTaxScale > 0 ? (0.35 + (m.gBloodTaxScale - 1.0) * 5.5) : 0)
    + m.gIgnoreDr * 0.24
    + m.gSpdDebuff * 0.22
    + m.gVeinGen * 0.16
    + m.gEndShieldErode * 0.18
    + m.gPostCounter * 0.24
    + m.gHealRed * 0.55
    + m.gFirstStrike * 0.10
    + (m.gEndSpdTrue + m.gPreSpdTrue + m.gPreAtkTrue) * 0.48
    + (tierRank >= 6 ? 1.10 : 0);
  return { score, meta: m };
}

function evaluateHaxAxes(combatant, stage, includeSignatureSet, pureSpd = 0) {
  const W = ECP_AXIS_WEIGHTS;
  const list = getCombatantV13HaxList(combatant);
  // Softened speed factor so extreme SPD cannot over-distort non-SPD axes (always strictly < 1.55)
  const spdFactor = Math.min(1.48, Math.max(0.76, 0.72 + (Number(combatant.spd || 1000) / 42000) * 0.28));
  const critRate = Math.min(0.95, Math.max(0.05, Number(combatant.critRate || 0.05)));
  const isFuyumi = combatant.petType === 'cuu_vi_hong_ho' && !combatant.suppressFuyumiSupreme;
  const isVamp = isVampirePetType(combatant.petType);

  // --- Axis 1: Offensive ---
  const defPierceList = [];
  const shieldPierceList = [];
  let burnSum = 0;
  let poisonSum = 0;
  let burnIgn = 0;
  let poisonIgn = 0;
  let petBurnPoison = 0;
  let bonusTrueAtk = 0;
  let bonusMaxHpDmg = 0;
  let ignoreDmgRed = 0;
  let dodgeIgnore = 0;
  let antiShield = 0;
  let extraStrike = 0;
  let atkStack = 0;
  let executeScore = 0;
  let spdToAtk = 0;
  let defToAtk = 0;
  let flatCrit = 0;
  let spdBurst = 0;
  let critBonus = 0;
  let condDmg = 0;

  // --- Axis 2: Defensive ---
  let permDef = 0;
  let spdToDef = 0;
  let startShield = 0;
  let turnShield = 0;
  let spdTurnShield = 0;
  let shieldBonus = 0;
  let dmgRed = 0;
  let petDmgRed = 0;
  let spdToDmgRed = 0;
  let trueDmgResist = 0;
  let petTrueRes = 0;
  let dotResist = 0;
  let petDotRes = 0;
  let critDef = 0;
  let reflect = 0;
  let reflectFreeze = 0;
  let counter = 0;
  let dodge = 0;
  let dodgeCap = 0;
  let spdDodge = 0;
  let deathDefy = 0;

  // --- Axis 3: Sustain ---
  let turnHeal = 0;
  let petTurnHeal = 0;
  let healBonus = 0;
  let lifesteal = 0;
  let petLifesteal = 0;
  let lifestealPiercesShield = false;
  let onDodgeHeal = 0;
  let emergHeal = 0;
  let shieldSustain = 0;
  let poisonToShield = 0;
  let cleanse = 0;
  let petCleanse = 0;

  // --- Axis 4: Control & Tempo ---
  let permSpd = 0;
  let firstStrike = false;
  let tempoTricks = 0;
  let startSpdSteal = 0;
  let haxLock = 0;
  const ccChances = [];
  const charmChances = [];
  const debuffReflChances = [];
  let debuffOff = 0;
  let healRed = 0;
  let petHealRed = 0;
  let stripRate = 0;
  let stealShieldRate = 0;
  let ccDef = 0;
  let flatAcc = 0;

  for (const e of list) {
    const isPet = e._slot === 'pet';

    // Offensive
    if (e.defPiercePct > 0) defPierceList.push(Number(e.defPiercePct));
    if (e.shieldPiercePct > 0) shieldPierceList.push(Number(e.shieldPiercePct));
    if (e.critDefPiercePct > 0) defPierceList.push(Number(e.critDefPiercePct) * critRate * 0.65);
    if (e.critShieldPiercePct > 0) shieldPierceList.push(Number(e.critShieldPiercePct) * critRate * 0.65);
    if (e.critDmgBonusPct > 0) critBonus += Number(e.critDmgBonusPct) * critRate;
    if (e.critBonusTrueAtkPct > 0) bonusTrueAtk += Number(e.critBonusTrueAtkPct) * critRate * 0.85;
    if (e.bonusTrueAtkPct > 0) bonusTrueAtk += Number(e.bonusTrueAtkPct);
    if (e.bonusMaxHpDmgPct > 0) {
      const iv = Math.max(1, Number(e.bonusMaxHpInterval || 1));
      bonusMaxHpDmg += Number(e.bonusMaxHpDmgPct) / iv;
    }
    if (e.ignoreEnemyDmgRedPct > 0) ignoreDmgRed += Number(e.ignoreEnemyDmgRedPct);
    if (e.dodgeIgnorePct > 0) dodgeIgnore += Number(e.dodgeIgnorePct);
    if (e.critDodgeIgnorePct > 0) dodgeIgnore += Number(e.critDodgeIgnorePct) * critRate;
    if (e.antiShieldDmgBonusPct > 0) antiShield += Number(e.antiShieldDmgBonusPct);
    if (e.shieldDamageMult > 1) antiShield += Math.min(2.0, Number(e.shieldDamageMult) - 1) * 0.35;
    if (e.bonusTrueOnShieldBreakPct > 0) antiShield += Number(e.bonusTrueOnShieldBreakPct) * 1.4;
    if (e.shieldActiveAtkBonusPct > 0) condDmg += Number(e.shieldActiveAtkBonusPct) * 0.8;
    if (e.lowEnemyHpBonusDmgPct > 0) condDmg += Number(e.lowEnemyHpBonusDmgPct) * 0.55;
    if (e.highHpBonusDmgPct > 0) condDmg += Number(e.highHpBonusDmgPct) * 0.55;
    if (e.lowHpBonusDmgPct > 0) condDmg += Number(e.lowHpBonusDmgPct) * 0.50;
    if (e.domainActiveDmgBonusPct > 0) condDmg += Number(e.domainActiveDmgBonusPct) * 0.70;

    if (e.extraStrike && typeof e.extraStrike === 'object') {
      const ch = Number(e.extraStrike.chance ?? (e.extraStrike.spdLeadThreshold ? 0.50 : 0.30));
      const ratio = Number(e.extraStrike.atkRatio || 0.50);
      const dp = Number(e.extraStrike.defPierce || 0);
      const sp = Number(e.extraStrike.shieldPierce || 0);
      extraStrike += ch * ratio * (1 + 0.30 * dp + 0.25 * sp);
    }
    if (e.every2TurnStrike && typeof e.every2TurnStrike === 'object') {
      const ratio = Number(e.every2TurnStrike.atkRatio || 0.70);
      const dp = Number(e.every2TurnStrike.defPierce || 0);
      const sp = Number(e.every2TurnStrike.shieldPierce || 0);
      extraStrike += 0.55 * ratio * (1 + 0.30 * dp + 0.25 * sp);
    }
    if (e.atkStackPct > 0) {
      const maxSt = Math.min(6, Number(e.atkStackMax || 5));
      atkStack += Number(e.atkStackPct) * maxSt * 0.55;
    }
    if (e.stealAtkPerHitPct > 0) {
      const maxSt = Math.min(6, Number(e.stealAtkMaxStacks || 4));
      atkStack += Number(e.stealAtkPerHitPct) * maxSt * 0.85;
    }
    if (e.executeHpPct > 0 && e.executeChance > 0) {
      executeScore += Number(e.executeHpPct) * Number(e.executeChance) * 1.60;
    }
    if (e.burnOnHitPct > 0) {
      const b = Math.min(0.14, Number(e.burnOnHitPct)) * Number(e.burnChance ?? 1.0);
      burnSum += b;
      if (e.burnIgnoresShield) burnIgn += b;
      if (isPet) petBurnPoison += b * (e.burnIgnoresShield ? 1.25 : 0.90);
    }
    if (e.poisonPct > 0) {
      const p = Number(e.poisonPct);
      poisonSum += p;
      if (e.poisonIgnoresShield) poisonIgn += p;
      if (isPet) petBurnPoison += p * (e.poisonIgnoresShield ? 1.25 : 0.90);
    }
    if (e.poisonScaling && typeof e.poisonScaling === 'object') {
      const avgP = (Number(e.poisonScaling.base || 0.05) + Number(e.poisonScaling.max || 0.11)) / 2;
      poisonSum += avgP;
      if (e.poisonIgnoresShield) poisonIgn += avgP;
      if (isPet) petBurnPoison += avgP * (e.poisonIgnoresShield ? 1.35 : 1.00);
    }
    if (e.spdToAtkPct > 0) spdToAtk += Number(e.spdToAtkPct);
    if (e.defToAtkPct > 0) defToAtk += Number(e.defToAtkPct);
    if (e.flatCritPct > 0) flatCrit += Number(e.flatCritPct) > 1 ? Number(e.flatCritPct) / 100 : Number(e.flatCritPct);
    if (e.spdAdvShockTrueDmgPct > 0) spdBurst += Number(e.spdAdvShockTrueDmgPct) * 0.75;
    if (e.spdEndTurnBurstPct > 0) {
      const execAmp = e.spdEndTurnExecuteThreshold > 0 ? 1.25 : 1.0;
      spdBurst += Number(e.spdEndTurnBurstPct) * execAmp;
    }

    // Defensive
    if (e.permanentDefBonusPct > 0) permDef += Number(e.permanentDefBonusPct);
    if (e.spdToDefPct > 0) spdToDef += Number(e.spdToDefPct);
    if (e.startShieldPct > 0) startShield += Number(e.startShieldPct);
    if (e.turnShieldPct > 0) {
      const iv = Math.max(1, Number(e.turnShieldInterval || 1));
      turnShield += Number(e.turnShieldPct) / iv;
    }
    if (e.spdToTurnShieldPct > 0) spdTurnShield += Number(e.spdToTurnShieldPct);
    if (e.shieldBonusPct > 0) shieldBonus += Number(e.shieldBonusPct);
    if (e.shieldExplodePct > 0) shieldBonus += Number(e.shieldExplodePct) * 1.1;
    if (e.shieldMitigatePct > 0) shieldBonus += Number(e.shieldMitigatePct) * 0.85;
    if (e.dmgRedPct > 0) {
      dmgRed += Number(e.dmgRedPct);
      if (isPet) petDmgRed += Number(e.dmgRedPct);
    }
    if (e.earlyDmgRedPct > 0) dmgRed += Number(e.earlyDmgRedPct) * Math.min(1, Number(e.earlyDmgRedTurns || 2) / 4) * 0.55;
    if (e.shieldActiveDmgRedPct > 0) dmgRed += Number(e.shieldActiveDmgRedPct) * 0.55;
    if (e.spdToDmgRedPct > 0) spdToDmgRed += Number(e.spdToDmgRedPct);
    if (e.trueDmgResistPct > 0) {
      trueDmgResist += Number(e.trueDmgResistPct);
      if (isPet) petTrueRes += Number(e.trueDmgResistPct);
    }
    if (e.dotResistPct > 0) {
      dotResist += Number(e.dotResistPct);
      if (isPet) petDotRes += Number(e.dotResistPct);
    }
    if (e.dotShieldResistPct > 0) dotResist += Math.min(0.65, Number(e.dotShieldResistPct)) * 0.12;
    if (e.critDmgRedPct > 0) critDef += Number(e.critDmgRedPct);
    if (e.critResistPct > 0) critDef += Number(e.critResistPct);
    if (e.reflectPct > 0) reflect += Number(e.reflectPct);
    if (e.reflectBurnPct > 0) reflect += Number(e.reflectBurnPct) * 1.4;
    if (e.reflectFreezeChance > 0) reflectFreeze += Number(e.reflectFreezeChance);
    if (e.reflectStunChance > 0) reflectFreeze += Number(e.reflectStunChance);
    if (e.reflectAtkDebuffPct > 0) debuffOff += Number(e.reflectAtkDebuffPct) * 0.50;
    if (e.counterOnHitAtkRatio > 0) {
      counter += Number(e.counterOnHitAtkRatio) * (1 + 0.25 * Number(e.counterOnHitDefPierce || 0));
    }
    if (e.spdToCounterTrueDmgPct > 0) counter += Number(e.spdToCounterTrueDmgPct) * 0.85 * spdFactor;
    if (e.dodgePct > 0) dodge += Number(e.dodgePct);
    if (e.dodgeCapBonus > 0) dodgeCap += Number(e.dodgeCapBonus);
    if (e.spdLeadDodgeMaxPct > 0) spdDodge += Number(e.spdLeadDodgeMaxPct);
    if (e.dodgeCounterAtkRatio > 0) counter += Number(e.dodgeCounterAtkRatio) * 0.45;
    if (e.cheatDeathHpPct > 0) {
      deathDefy += 0.22 + Number(e.cheatDeathHpPct) * 0.35 + Number(e.cheatDeathImmortalTurns || 0) * 0.16;
    }
    if (e.cheatDeathMinHp1ImmortalTurns > 0) {
      deathDefy += 0.20 + Number(e.cheatDeathMinHp1ImmortalTurns) * 0.16;
    }
    if (e.reviveHpPct > 0) {
      deathDefy += 0.20 + Number(e.reviveHpPct) * 0.34 + Number(e.reviveShieldPct || 0) * 0.20;
    }
    if (e.executeBlock) deathDefy += 0.20;

    // Sustain
    if (e.turnHealPct > 0) {
      const th = Number(e.turnHealPct) / Math.max(1, Number(e.turnHealInterval || 1));
      turnHeal += th;
      if (isPet) petTurnHeal += th;
    }
    if (e.healBonusPct > 0) healBonus += Number(e.healBonusPct);
    if (e.spdToHealBonusPct > 0) healBonus += Number(e.spdToHealBonusPct) * 0.85 * spdFactor;
    if (e.lifestealPct > 0) {
      lifesteal += Number(e.lifestealPct);
      if (isPet) petLifesteal += Number(e.lifestealPct);
    }
    if (e.lifestealPiercesShield) lifestealPiercesShield = true;
    if (e.critLifestealPct > 0) lifesteal += Number(e.critLifestealPct) * critRate;
    if (e.onDodgeHealPct > 0) onDodgeHeal += Number(e.onDodgeHealPct);
    if (e.emergencyHealPct > 0) emergHeal += Number(e.emergencyHealPct);
    if (e.absorbDmgAsShieldPct > 0) shieldSustain += Number(e.absorbDmgAsShieldPct);
    if (e.dmgDealtToShieldPct > 0) shieldSustain += Number(e.dmgDealtToShieldPct);
    if (e.poisonToShieldPct > 0) poisonToShield += Number(e.poisonToShieldPct);
    if (e.siphonEvery3TurnsPct > 0) turnHeal += (Number(e.siphonEvery3TurnsPct) / 3) * 1.4;
    if (e.turnCleanse > 0) {
      cleanse += Number(e.turnCleanse);
      if (isPet) petCleanse = 1;
    }
    if (e.turnCleanseInterval > 0) cleanse += 1 / Math.max(1, Number(e.turnCleanseInterval));
    if (e.emergencyCleanseCount > 0) cleanse += 0.25;
    if (e.cleanseTurn2) cleanse += 0.20;

    // Control & Tempo
    if (e.permanentSpdBonusPct > 0) permSpd += Number(e.permanentSpdBonusPct);
    if (e.firstStrike) firstStrike = true;
    if (e.doubleTurnOnce) tempoTricks += 0.24;
    if (e.phaseShift && typeof e.phaseShift === 'object') {
      tempoTricks += 0.28 + Number(e.phaseShift.healPct || 0) * 0.40;
    }
    if (e.earlySpdBonusPct > 0) tempoTricks += Number(e.earlySpdBonusPct) * 0.40;
    if (e.startSpdStealPct > 0) startSpdSteal += Number(e.startSpdStealPct);
    if (e.startHaxLockTurns > 0) haxLock = Math.max(haxLock, Number(e.startHaxLockTurns));
    if (e.ccProc && typeof e.ccProc === 'object' && e.ccProc.chance > 0) ccChances.push(Number(e.ccProc.chance));
    if (e.charmPct > 0) charmChances.push(Number(e.charmPct));
    if (e.debuffReflectChance > 0) debuffReflChances.push(Number(e.debuffReflectChance));
    if (e.passiveBlindChance > 0) debuffOff += Number(e.passiveBlindChance) * 0.80;
    if (e.spdDebuffOnHitPct > 0) debuffOff += Math.min(0.55, Number(e.spdDebuffMaxTotal || e.spdDebuffOnHitPct * 2.5)) * 0.65;
    if (e.startSpdDebuffPct > 0) debuffOff += Number(e.startSpdDebuffPct) * 0.70;
    if (e.startAtkDebuffPct > 0) debuffOff += Number(e.startAtkDebuffPct) * 0.75;
    if (e.atkDebuffPct > 0) debuffOff += Number(e.atkDebuffPct) * 0.65;
    if (e.defDebuffPerHitPct > 0) debuffOff += Math.min(0.60, Number(e.defDebuffMaxTotal || e.defDebuffPerHitPct * 3)) * 0.85;
    if (e.defDebuffPct > 0) debuffOff += Number(e.defDebuffPct) * 0.65;
    if (e.hitEnemyDmgDebuffPct > 0) debuffOff += Number(e.hitEnemyDmgDebuffPct) * 0.75;
    if (e.enemyAccDebuffPct > 0) debuffOff += Number(e.enemyAccDebuffPct) * 0.85;
    if (e.enemyCritDebuffPct > 0) debuffOff += Number(e.enemyCritDebuffPct) * 0.45;
    if (e.enemyHealRedPct > 0) {
      healRed = Math.max(healRed, Number(e.enemyHealRedPct));
      if (isPet) petHealRed = Math.max(petHealRed, Number(e.enemyHealRedPct));
    }
    if (e.healRedOnHitPct > 0) {
      healRed = Math.max(healRed, Number(e.healRedOnHitPct));
      if (isPet) petHealRed = Math.max(petHealRed, Number(e.healRedOnHitPct));
    }
    if (e.stripEnemyBuffInterval > 0) stripRate += 1 / Math.max(1, Number(e.stripEnemyBuffInterval));
    if (e.stealShieldEvery2TurnsPct > 0) stealShieldRate += Number(e.stealShieldEvery2TurnsPct) * 0.5;
    if (e.ccImmuneAll) ccDef = Math.max(ccDef, 0.36);
    else if (e.ccImmuneBasic) ccDef = Math.max(ccDef, 0.24);
    if (e.ccResistPct > 0) ccDef = Math.max(ccDef, Math.min(0.85, Number(e.ccResistPct)) * 0.34);
    if (e.stunImmuneTurns > 0) ccDef = Math.max(ccDef, Math.min(3, Number(e.stunImmuneTurns)) * 0.06);
    if (e.flatAccuracyBonus > 0) flatAcc += Number(e.flatAccuracyBonus);
    if (e.onDodgeStealAtkPct > 0) debuffOff += Number(e.onDodgeStealAtkPct) * 0.90;
    if (e.onDodgeAtkBuffPct > 0) atkStack += Number(e.onDodgeAtkBuffPct) * 1.10;
  }

  // Vampire 3/3 Huyết Vực Cứu Cực real domain modifiers (symmetric credit for 3 signature domain slots)
  let sigDomainScore = 0;
  const dom = combatant.domainLoadout?.domain;
  const sense = combatant.domainLoadout?.sense;
  const realm = combatant.domainLoadout?.realm;
  if (includeSignatureSet && dom?.is_signature_domain) {
    const buffs = combineModifierMaps(dom.buffs, sense?.extra_buffs, 1 + Number(sense?.buff_boost_pct || 0), 1.0, { isCuuCucDomain: true });
    const debuffs = combineModifierMaps(dom.debuffs, realm?.extra_debuffs, 1 + Number(realm?.debuff_boost_pct || 0), 1.0, { isCuuCucDomain: true });
    const dS = W.vampireDomainModScale;
    if (buffs.defPiercePct > 0) defPierceList.push(buffs.defPiercePct * dS);
    if (buffs.shieldPiercePct > 0) shieldPierceList.push(buffs.shieldPiercePct * dS);
    if (buffs.haxDamageBonusPct > 0) condDmg += buffs.haxDamageBonusPct * 0.85 * dS;
    if (buffs.lifestealPct > 0) lifesteal += buffs.lifestealPct * 0.50 * dS;
    if (buffs.dotResistPct > 0) dotResist += buffs.dotResistPct * 0.95 * dS;
    if (buffs.trueDmgResistPct > 0) trueDmgResist += buffs.trueDmgResistPct * 0.85 * dS;
    if (buffs.dodgeBonusPct > 0) dodge += buffs.dodgeBonusPct * 1.15 * dS;
    if (buffs.dodgeIgnorePct > 0) dodgeIgnore += buffs.dodgeIgnorePct * 0.70 * dS;
    if (buffs.controlResistPct > 0) ccDef = Math.max(ccDef, buffs.controlResistPct * 0.42);

    if (debuffs.dotMaxHpPct > 0) {
      burnSum += debuffs.dotMaxHpPct * 0.30 * dS;
      burnIgn += debuffs.dotMaxHpPct * 0.30 * dS;
    }
    if (debuffs.healReductionPct > 0) healRed = Math.max(healRed, debuffs.healReductionPct * 0.85);
    if (debuffs.shieldDecayPct > 0) antiShield += debuffs.shieldDecayPct * 0.75 * dS;
    if (debuffs.maxHpCutPct > 0) bonusMaxHpDmg += debuffs.maxHpCutPct * 0.32 * dS;
    if (debuffs.defReductionPct > 0) debuffOff += debuffs.defReductionPct * 0.45 * dS;
    if (debuffs.accuracyDownPct > 0) debuffOff += debuffs.accuracyDownPct * 1.35 * dS;
    if (debuffs.enemyShieldCapReductionPct > 0) antiShield += debuffs.enemyShieldCapReductionPct * 0.60 * dS;
    if (debuffs.critTakenBonusPct > 0) condDmg += debuffs.critTakenBonusPct * 0.35 * dS;

    const pierce = Number(dom.enemy_active_debuff_pierce || 0.68);
    const clashRes = Number(sense?.clash_resist_chance || 0.80);
    const maxHpCut = Number(debuffs.maxHpCutPct || 0);
    const shieldCapCut = Number(debuffs.enemyShieldCapReductionPct || 0);
    const shieldDec = Number(debuffs.shieldDecayPct || 0);
    const ctrlRes = Number(buffs.controlResistPct || 0);
    const healBlockVal = Number(debuffs.healReductionPct || 0);
    const vampDomSuppress =
      (pierce - 0.62) * 5.0
      + (clashRes - 0.75) * 4.0
      + maxHpCut * 2.2
      + shieldCapCut * 1.4
      + shieldDec * 1.2
      + ctrlRes * 1.4
      + healBlockVal * 0.6;
    const vampEvasion =
      (buffs.dodgeBonusPct || 0) * (debuffs.accuracyDownPct || 0) * 14.0
      + Math.max(0, (buffs.dotResistPct || 0) - 0.30) * 3.8;
    sigDomainScore = vampDomSuppress * W.vampireDomainSuppress + vampEvasion * W.vampireDomainEvasion;
  }

  // Real-engine stacked caps: burn <= 0.22, poison <= 0.20, turnCleanse <= 1 (haxEngine.js:1539)
  const effDefPierce = combinePierceSources(defPierceList, 0.72);
  const effShieldPierce = combinePierceSources(shieldPierceList, isFuyumi ? 0.75 : 0.65);
  const effBurn = Math.min(0.22, burnSum);
  const effPoison = Math.min(0.20, poisonSum);
  const effDotIgn = Math.min(0.32, burnIgn + poisonIgn);
  const effPetDot = Math.min(0.28, petBurnPoison);
  const effCleanse = Math.min(1.0, cleanse);
  const effDodge = Math.min(0.55 + Math.min(0.15, dodgeCap), dodge);

  const offensive = round4(
    (effDefPierce + effShieldPierce) * W.pierce
    + Math.min(0.60, bonusTrueAtk) * 1.15
    + Math.min(0.25, bonusMaxHpDmg) * 2.60
    + Math.min(0.65, ignoreDmgRed) * 0.90
    + Math.min(0.85, dodgeIgnore) * 0.62
    + Math.min(0.80, antiShield) * 0.55
    + Math.min(1.20, extraStrike) * 0.72
    + Math.min(0.80, atkStack) * 0.60
    + Math.min(0.40, executeScore) * 0.68
    + effPetDot * W.petDot
    + (effBurn + effPoison) * 1.10
    + effDotIgn * W.dotIgnoreShield
    + (Math.min(0.65, spdToAtk) * 0.70 + Math.min(1.60, spdBurst) * 0.35) * W.spdOffense * spdFactor
    + Math.min(0.65, defToAtk) * (0.60 + W.defCounter * 0.45)
    + Math.min(0.90, flatCrit) * 0.55
    + Math.min(0.80, critBonus) * 0.65
    + Math.min(0.80, condDmg) * 0.62
    + (isFuyumi ? 0.65 : 0),
  );

  const defensive = round4(
    Math.min(0.35, permDef) * 0.65
    + Math.min(0.65, spdToDef) * 0.38 * spdFactor
    + Math.min(2.00, startShield) * 0.24
    + Math.min(0.40, turnShield) * 1.35
    + Math.min(2.20, spdTurnShield) * 0.18 * spdFactor
    + Math.min(0.90, shieldBonus) * 0.52
    + (Math.min(0.65, dmgRed) + Math.min(0.35, petDmgRed) * 0.6) * W.dmgRed
    + Math.min(0.50, spdToDmgRed) * W.spdToDmgRed * spdFactor
    + (Math.min(0.55, petDotRes) + Math.min(0.45, petTrueRes)) * W.petResist
    + (Math.min(0.55, dotResist) + Math.min(0.65, trueDmgResist)) * W.allResist
    + Math.min(0.80, critDef) * 0.38
    + Math.min(0.65, reflect) * 0.42
    + Math.min(0.50, reflectFreeze) * 0.85
    + Math.min(1.60, counter) * (0.30 + W.defCounter * 0.38)
    + effDodge * W.dodge
    + Math.min(0.45, spdDodge) * 0.55 * spdFactor
    + Math.min(0.85, deathDefy) * 0.78
    + (isFuyumi ? 0.60 : 0),
  );

  const sustain = round4(
    (Math.min(0.34, turnHeal) + Math.min(0.20, petTurnHeal) * 0.8) * W.turnHeal
    + Math.min(0.90, healBonus) * 0.24
    + (Math.min(0.65, lifesteal) * (lifestealPiercesShield ? 1.25 : 1.0) + Math.min(0.35, petLifesteal) * 0.8) * W.lifesteal
    + Math.min(0.25, onDodgeHeal) * 0.85
    + Math.min(0.65, emergHeal) * 0.35
    + Math.min(0.80, shieldSustain) * 0.65
    + Math.min(0.65, poisonToShield) * 1.25
    + (effCleanse + petCleanse * 0.45) * W.cleanse,
  );

  // Axis 5: Genesis & Ultimate Synergy (computed before Control so CC lethality scaling includes Pet Ult)
  const isEvoOrHigher = stage === 'chan_than' || stage === 'hon_nguyen';
  const isHn = stage === 'hon_nguyen' && Boolean(ALL_V20_HON_NGUYEN_BY_PET[combatant.petType] || isFuyumi);
  const petUltScore = isEvoOrHigher ? scoreUltimateDef(combatant.ultimateDef, true) : 0;

  // CC value scales with real offensive lethality (prevents zero-lethality freeze bots from inflating)
  const lethalityScale = Math.min(1.5, Math.max(0.35, (offensive + petUltScore) / 3.2));
  const controlTempo = round4(
    Math.min(0.30, permSpd) * 0.80
    + (firstStrike ? 0.14 : 0)
    + Math.min(0.80, tempoTricks)
    + Math.min(0.32, startSpdSteal) * 1.15
    + Math.min(3, haxLock) * W.haxLock
    + (combineIndep(ccChances) * 1.40 + Math.min(0.50, reflectFreeze) * 0.65) * W.ccMult * lethalityScale
    + combineIndep(charmChances) * 0.70 * lethalityScale
    + combineIndep(debuffReflChances) * 0.40
    + Math.min(1.10, debuffOff) * W.debuffOff
    + (Math.min(0.85, healRed) + Math.min(0.70, petHealRed) * 0.65) * W.healRed
    + Math.min(1.20, stripRate) * W.strip
    + Math.min(0.50, stealShieldRate) * 1.00
    + ccDef
    + Math.min(0.40, flatAcc) * 0.30,
  );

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
      sigSetScore += (Number(sb.skillPowerBonusPct || 0) / 100) * 0.55;
      sigSetScore += (Number(sb.defPiercePct || 0) / 100) * 0.40;
      sigSetScore += Number(sb.bonusStartingLinhMach || 0) * 0.05;
      if (sb.daoHoTuyetDoi) sigSetScore += 0.08;
    }
  }

  const tierRank = getTierRank(combatant);
  const genesisEval = isHn
    ? scorePetGenesisSkill(GENESIS_SKILL_REGISTRY[combatant.petType], tierRank)
    : { score: 0, meta: analyzePetGenesisSkill(null) };
  const petGenesisScore = genesisEval.score;
  const gm = genesisEval.meta;
  const genesisSynergy = round4(petUltScore + relicUltScore + petGenesisScore + relicGenesisScore + sigSetScore + sigDomainScore);

  // Complete-kit balance synergy + meta anti-heal / zero-cleanse vulnerability adjustments
  const kitBalanceSynergy = Math.sqrt(
    Math.max(0, offensive + gm.gPreMaxHp * 8 + gm.gEndMaxHp * 7)
    * Math.max(0, defensive + sustain),
  ) * W.kitBalanceSynergy;
  const antiHealFragility = (
    lifesteal < 0.05
    && dmgRed < 0.15
    && trueDmgResist < 0.18
    && turnHeal > 0.04
  ) ? W.pureHealAntiHealPenalty : 0;
  const slowNoCleansePenalty = (
    isHn
    && petCleanse === 0
    && gm.gCleanse === 0
    && effCleanse < 0.75
    && pureSpd < 43500
    && effDodge < 0.15
    && gm.gBingan === 0
    && !isVamp
    && gm.gDefScale === 0
  ) ? W.noCleanseSlowPenalty : 0;

  const rawPotency = offensive + defensive + sustain + controlTempo + genesisSynergy + kitBalanceSynergy - antiHealFragility - slowNoCleansePenalty;
  const totalHaxPotency = round4(Math.max(0, rawPotency));
  const haxMult = round4(1 + W.haxCoef * Math.pow(totalHaxPotency, W.haxPowExp));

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
      sigDomainScore: round4(sigDomainScore),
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

  const offenseScore = pureAtk * (1 + 0.45 * pureCrit);
  const durabilityScore = (pureMaxHp / 25) * (1 + pureDef / (pureDef + 22000));
  const tempoScore = pureSpd;
  const tierRank = getTierRank(combatant);
  const tierRankMult = tierRank >= 6 ? 1.25 : 1.0;

  const statEcp = Math.round(
    Math.pow(Math.max(1, offenseScore), 0.42)
    * Math.pow(Math.max(1, durabilityScore), 0.37)
    * Math.pow(Math.max(1, tempoScore), 0.21)
    * tierRankMult,
  );

  const hasSigBundle = Boolean(includeSignatureSet && (sigSet || vampDomSet));
  const { haxMult, haxBreakdown } = evaluateHaxAxes(combatant, normStage, hasSigBundle, pureSpd);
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
