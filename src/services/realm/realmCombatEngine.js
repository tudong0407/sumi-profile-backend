/**
 * src/services/realm/realmCombatEngine.js
 * Lanchester R^1.5 army clash resolver, 5-class Counter Wheel + Siege/Worker modifiers,
 * adjacent Ranged/Mage support fire (blocked when Hidden), 3-angle encirclement recovery drop,
 * Pet vs Army skirmish profiles (1.6x / 2.2x / 3.0x), and Pet vs Pet battle delegation with
 * Met Moi Linh Luc (5%-35% stat fatigue).
 *
 * Rules:
 * - Zero top-level emojiHelper or raw Unicode pictograph emojis.
 * - Zero modifications to core battleEngine files; delegates directly to `simulateBattle`.
 */

import { supabase as defaultSupabase } from '../../config/supabase.js';
import { UNIT_BY_ID } from '../../data/v28RealmCatalog.js';
import { applyEliteTrainingLv10, makeRealmError } from './realmLogisticsEngine.js';
import { simulateBattle } from '../battleEngine/battleService.js';
import { compileCombatant } from '../battleEngine/statsCompiler.js';

/**
 * 5-class tactical Counter Wheel:
 * Infantry > Mage > Shield > Cavalry > Archer > Infantry (+25% dealt / -25% taken).
 */
export const COUNTER_WHEEL = Object.freeze({
  infantry: Object.freeze({ beats: 'mage', losesTo: 'archer' }),
  mage: Object.freeze({ beats: 'shield', losesTo: 'infantry' }),
  shield: Object.freeze({ beats: 'cavalry', losesTo: 'mage' }),
  cavalry: Object.freeze({ beats: 'archer', losesTo: 'shield' }),
  archer: Object.freeze({ beats: 'infantry', losesTo: 'cavalry' }),
});

const MYTHIC_SKIRMISH_PROFILE = Object.freeze({
  tierKey: 'mythic',
  atk: 160,
  def: 170,
  equivalentInfantryPower: 1.6,
});

const UNIQUE_SKIRMISH_PROFILE = Object.freeze({
  tierKey: 'unique',
  atk: 220,
  def: 235,
  equivalentInfantryPower: 2.2,
});

const CHAN_THAN_SKIRMISH_PROFILE = Object.freeze({
  tierKey: 'chan_than',
  atk: 300,
  def: 315,
  equivalentInfantryPower: 3.0,
});

const LOWER_SKIRMISH_PROFILES = Object.freeze({
  common: Object.freeze({ tierKey: 'common', atk: 110, def: 115, equivalentInfantryPower: 1.1 }),
  linh_pham: Object.freeze({ tierKey: 'common', atk: 110, def: 115, equivalentInfantryPower: 1.1 }),
  pham_pham: Object.freeze({ tierKey: 'common', atk: 110, def: 115, equivalentInfantryPower: 1.1 }),
  rare: Object.freeze({ tierKey: 'rare', atk: 125, def: 130, equivalentInfantryPower: 1.25 }),
  linh_thu: Object.freeze({ tierKey: 'rare', atk: 125, def: 130, equivalentInfantryPower: 1.25 }),
  epic: Object.freeze({ tierKey: 'epic', atk: 140, def: 150, equivalentInfantryPower: 1.4 }),
  tien_pham: Object.freeze({ tierKey: 'epic', atk: 140, def: 150, equivalentInfantryPower: 1.4 }),
});

export const PET_SKIRMISH_PROFILES = Object.freeze({
  ...LOWER_SKIRMISH_PROFILES,
  mythic: MYTHIC_SKIRMISH_PROFILE,
  than_thoai: MYTHIC_SKIRMISH_PROFILE,
  unique: UNIQUE_SKIRMISH_PROFILE,
  toi_thuong: UNIQUE_SKIRMISH_PROFILE,
  unique_supreme: UNIQUE_SKIRMISH_PROFILE,
  supreme: UNIQUE_SKIRMISH_PROFILE,
  chan_than: CHAN_THAN_SKIRMISH_PROFILE,
  evolved: CHAN_THAN_SKIRMISH_PROFILE,
  evolved_supreme: CHAN_THAN_SKIRMISH_PROFILE,
  hon_nguyen: CHAN_THAN_SKIRMISH_PROFILE,
  mythic_supreme: CHAN_THAN_SKIRMISH_PROFILE,
});

function normalizeUnitType(rawType, fallback = 'infantry') {
  const clean = String(rawType ?? '').trim().toLowerCase();
  return clean || fallback;
}

function resolveGroupCombatProfile(group, defaultType = 'infantry') {
  const unitType = normalizeUnitType(group?.type ?? group?.unitType ?? group?.unit_type, defaultType);
  const count = Math.max(0, Math.floor(Number(group?.count ?? group?.qty ?? 0) || 0));
  const unitMeta = UNIT_BY_ID[unitType] || null;
  const trainLv = Number(group?.trainLv ?? group?.train_level ?? 0) || 0;
  const trained = unitMeta
    ? applyEliteTrainingLv10(unitType, trainLv)
    : { level: Math.max(0, Math.min(10, Math.floor(trainLv))), atkMult: 1, defMult: 1 };

  const isWorker = unitType === 'worker';
  const baseAtk = isWorker ? 0 : Math.max(0, Number(group?.atk ?? unitMeta?.atk ?? 100));
  const baseDef = isWorker ? 0 : Math.max(0, Number(group?.def ?? unitMeta?.def ?? 100));
  const shieldBonusDef = isWorker ? 0 : Math.max(0, Number(group?.shieldBonusDef ?? 0) || 0);

  return {
    type: unitType,
    count,
    trainLv: trained.level,
    atk: baseAtk * trained.atkMult,
    def: (baseDef + shieldBonusDef) * trained.defMult,
  };
}

function resolveFatigueFraction(rawFatigue) {
  if (rawFatigue === true) return 0.15;
  if (!rawFatigue) return 0;
  const n = Number(rawFatigue);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const frac = n > 1 ? n / 100 : n;
  return Math.max(0, Math.min(0.5, frac));
}

function splitCasualties(initialCount, lossRatio, woundedRecoveryRate) {
  if (initialCount <= 0 || lossRatio <= 0) {
    return { survivors: initialCount, losses: 0, wounded: 0, dead: 0 };
  }
  const losses = Math.min(initialCount, Math.max(0, Math.round(initialCount * lossRatio)));
  const wounded = Math.floor(losses * woundedRecoveryRate);
  const dead = losses - wounded;
  const survivors = initialCount - losses;
  return { survivors, losses, wounded, dead };
}

function resolvePetSkirmishProfile(petUnit) {
  if (petUnit?.isHonNguyen || petUnit?.is_hon_nguyen || petUnit?.isEvolved || petUnit?.is_evolved) {
    return CHAN_THAN_SKIRMISH_PROFILE;
  }
  const rawKey = String(petUnit?.rarityKey ?? petUnit?.rarity_key ?? '').trim().toLowerCase();
  if (rawKey && Object.hasOwn(PET_SKIRMISH_PROFILES, rawKey)) {
    return PET_SKIRMISH_PROFILES[rawKey];
  }
  if (petUnit?.isUnique || petUnit?.is_unique) {
    return UNIQUE_SKIRMISH_PROFILE;
  }
  return MYTHIC_SKIRMISH_PROFILE;
}

/**
 * Returns counter modifiers (`dealMult`, `takeMult`) between two Realm troop types,
 * including the 5-class wheel (+25%/-25%), Siege wall bonus (+50%), and Siege vs Cavalry (-25% DEF).
 */
export function getCounterModifiers(attackerType, defenderType, opts = {}) {
  const atkType = normalizeUnitType(attackerType);
  const defType = normalizeUnitType(defenderType);
  const isCitadelDefense = Boolean(opts?.isCitadelDefense);

  const wheel = COUNTER_WHEEL[atkType];
  if (wheel) {
    if (wheel.beats === defType) {
      return { relation: 'advantage', dealMult: 1.25, takeMult: 0.75 };
    }
    if (wheel.losesTo === defType) {
      return { relation: 'disadvantage', dealMult: 0.75, takeMult: 1.25 };
    }
  }

  if (atkType === 'siege') {
    return {
      relation: defType === 'cavalry'
        ? 'vulnerable_to_cavalry'
        : (isCitadelDefense ? 'siege_wall_breaker' : 'neutral'),
      dealMult: isCitadelDefense ? 1.5 : 1.0,
      takeMult: defType === 'cavalry' ? 1.25 : 1.0,
    };
  }

  if (defType === 'siege' && atkType === 'cavalry') {
    return { relation: 'counters_siege', dealMult: 1.25, takeMult: 1.0 };
  }

  return { relation: 'neutral', dealMult: 1.0, takeMult: 1.0 };
}

/**
 * Resolves a troop-vs-troop clash using the Lanchester R^1.5 anti-mutual-wipe formula,
 * Counter Wheel, adjacent ranged support (skipped if defender is Hidden), Citadel walls,
 * Night bonuses/fatigue, and >= 3-angle encirclement wounded recovery reduction (50% -> 15%).
 */
export function resolveArmyClash(attackerGroup, defenderGroup, context = {}) {
  const atkStats = resolveGroupCombatProfile(attackerGroup, 'infantry');
  const defStats = resolveGroupCombatProfile(defenderGroup, 'infantry');
  const isCitadelDefense = Boolean(context?.isCitadelDefense);
  const defenderCampedAtNight = Boolean(context?.defenderCampedAtNight);
  const defenderHidden = Boolean(context?.defenderHidden);
  const encirclementAngles = Math.max(0, Math.floor(Number(context?.encirclementAngles) || 0));

  const counter = getCounterModifiers(atkStats.type, defStats.type, { isCitadelDefense });
  const defCounter = getCounterModifiers(defStats.type, atkStats.type, { isCitadelDefense: false });

  const atkFatigueMult = 1 - resolveFatigueFraction(context?.attackerNightFatigue);
  const rawSupport = Math.min(2, Math.max(0, Math.floor(Number(context?.supportRangedStacks) || 0)));
  const supportStacksApplied = defenderHidden ? 0 : rawSupport;
  const supportMult = 1 + 0.30 * supportStacksApplied;

  const atkOffense = atkStats.atk * counter.dealMult * atkFatigueMult;
  const atkDefense = atkStats.def * (2 - counter.takeMult);
  const attackerPower = Number((atkStats.count * ((atkOffense + atkDefense) / 2) * supportMult).toFixed(4));

  const defOffense = defStats.atk * defCounter.dealMult * (isCitadelDefense ? 0.7 : 1.0);
  const defDefense = defStats.def
    * (2 - defCounter.takeMult)
    * (isCitadelDefense ? 1.5 : 1.0)
    * (defenderCampedAtNight ? 1.25 : 1.0);
  const defenderPower = Number((defStats.count * ((defOffense + defDefense) / 2)).toFixed(4));

  const woundedRecoveryRate = encirclementAngles >= 3 ? 0.15 : 0.50;

  if ((atkStats.count === 0 && defStats.count === 0) || (attackerPower === 0 && defenderPower === 0)) {
    return {
      attackerWon: false,
      winner: 'draw',
      attackerPower,
      defenderPower,
      powerRatio: 0,
      supportStacksApplied,
      counter,
      woundedRecoveryRate,
      attackerSurvivors: atkStats.count,
      attackerLosses: 0,
      attackerWounded: 0,
      attackerDead: 0,
      defenderSurvivors: defStats.count,
      defenderLosses: 0,
      defenderWounded: 0,
      defenderDead: 0,
    };
  }

  const attackerWon = attackerPower > defenderPower;
  const strongerPower = Math.max(attackerPower, defenderPower);
  const weakerPower = Math.min(attackerPower, defenderPower);
  const powerRatio = strongerPower > 0 ? weakerPower / strongerPower : 0;

  const winnerLossRatio = strongerPower > 0
    ? Math.min(0.75, 0.65 * Math.pow(powerRatio, 1.5))
    : 0;
  const loserLossRatio = weakerPower === 0
    ? 1.0
    : Math.min(1.0, 0.85 + 0.15 * (1 - powerRatio));

  const atkCasualties = splitCasualties(
    atkStats.count,
    attackerWon ? winnerLossRatio : loserLossRatio,
    woundedRecoveryRate,
  );
  const defCasualties = splitCasualties(
    defStats.count,
    attackerWon ? loserLossRatio : winnerLossRatio,
    woundedRecoveryRate,
  );

  return {
    attackerWon,
    winner: attackerWon ? 'attacker' : 'defender',
    attackerPower,
    defenderPower,
    powerRatio: Number(powerRatio.toFixed(6)),
    supportStacksApplied,
    counter,
    woundedRecoveryRate,
    attackerSurvivors: atkCasualties.survivors,
    attackerLosses: atkCasualties.losses,
    attackerWounded: atkCasualties.wounded,
    attackerDead: atkCasualties.dead,
    defenderSurvivors: defCasualties.survivors,
    defenderLosses: defCasualties.losses,
    defenderWounded: defCasualties.wounded,
    defenderDead: defCasualties.dead,
  };
}

/**
 * Resolves a solo deployed Pet vs Army skirmish using locked Mythic (1.6x),
 * Unique/Supreme (2.2x), and Chan Than/Hon Nguyen (3.0x) power profiles plus
 * +15% damage per flanking angle when encircled from >= 3 directions.
 */
export function resolvePetVsArmySkirmish(petUnit, armyGroup, context = {}) {
  if (!petUnit || typeof petUnit !== 'object') {
    throw makeRealmError('INVALID_PET_UNIT', 'petUnit must be a valid object');
  }
  const profile = resolvePetSkirmishProfile(petUnit);
  const petTrainLv = applyEliteTrainingLv10('pet', petUnit.trainLv ?? petUnit.train_level ?? 0).level;
  const rawPetAtk = Number(petUnit.atk);
  const rawPetDef = Number(petUnit.def);
  const petAtk = Number.isFinite(rawPetAtk) && rawPetAtk > 0 ? rawPetAtk : profile.atk;
  const petDef = Number.isFinite(rawPetDef) && rawPetDef > 0 ? rawPetDef : profile.def;
  const initialHpPct = Math.max(
    0,
    Math.min(100, Number(petUnit.current_hp_pct ?? petUnit.hp_pct ?? petUnit.hpPct ?? 100)),
  );
  const autoRetreatPct = Math.max(
    0,
    Math.min(95, Number(petUnit.auto_retreat_pct ?? petUnit.autoRetreatPct ?? 25)),
  );

  const armyStats = resolveGroupCombatProfile(armyGroup, 'infantry');
  const encirclementAngles = Math.max(0, Math.floor(Number(context?.encirclementAngles) || 0));
  const encirclementApplied = encirclementAngles >= 3;
  const flankDamageMult = encirclementApplied ? 1 + 0.15 * encirclementAngles : 1;

  const petUnitScale = (petAtk + petDef) / (profile.atk + profile.def);
  const petPower = profile.equivalentInfantryPower * 100 * petUnitScale;
  const armyUnitScore = (armyStats.atk + armyStats.def) / 200;
  const armyPower = armyStats.count * armyUnitScore;

  const petWon = petPower >= armyPower;
  let baseDmgPct = 0;
  let armyLossRatio = 0;

  if (armyStats.count > 0 && armyPower > 0) {
    const ratio = armyPower / Math.max(1, petPower);
    if (petWon) {
      baseDmgPct = Math.min(80, 45 * Math.pow(ratio, 1.5));
      armyLossRatio = Math.min(1, 0.70 + 0.30 * (1 - Math.min(1, ratio)));
    } else {
      baseDmgPct = Math.min(100, 50 + 30 * Math.min(1.5, ratio - 1));
      armyLossRatio = Math.min(0.75, 0.65 * Math.pow(petPower / armyPower, 1.5));
    }
  }

  const hpDamagePct = Math.min(
    initialHpPct,
    Number((baseDmgPct * flankDamageMult).toFixed(2)),
  );
  const remainingHpPct = Math.max(0, Number((initialHpPct - hpDamagePct).toFixed(2)));
  const isLethal = remainingHpPct <= 0;
  const shouldAutoRetreat = !isLethal && remainingHpPct <= autoRetreatPct;

  const armyLosses = armyStats.count > 0
    ? Math.min(armyStats.count, Math.max(0, Math.round(armyStats.count * armyLossRatio)))
    : 0;
  const armySurvivors = armyStats.count - armyLosses;

  return {
    petWon,
    petTrainLv,
    equivalentInfantryPower: profile.equivalentInfantryPower,
    petAtk,
    petDef,
    initialHpPct,
    remainingHpPct,
    hpDamagePct,
    shouldAutoRetreat,
    isLethal,
    armyLosses,
    armySurvivors,
    encirclementApplied,
    encirclementAngles,
    flankDamageMult,
  };
}

function isPrecompiledCombatant(unit) {
  return Boolean(
    unit
    && typeof unit === 'object'
    && unit.currentHp !== undefined
    && unit.maxHp !== undefined
    && unit.petName !== undefined,
  );
}

function normalizeToProfileInput(petRow, role) {
  if (petRow?.pet && (petRow.username || petRow.name || petRow.userId || petRow.user_id)) {
    const eq = petRow.equipment || petRow.equip || petRow.pet.equipment || petRow.pet.equip;
    const dom = petRow.domainLoadout || petRow.domain_loadout || petRow.domains;
    return {
      ...petRow,
      ...(eq ? { equipment: eq } : {}),
      ...(dom && !petRow.domainLoadout && !petRow.domain_loadout ? { domainLoadout: dom } : {}),
      pet: {
        ...petRow.pet,
        ...(eq && !petRow.pet.equipment ? { equipment: eq } : {}),
      },
    };
  }
  const uid = String(petRow?.user_id || petRow?.userId || `realm_${role}`);
  const uname = String(petRow?.username || petRow?.name || petRow?.pet_name || petRow?.petName || `Linh Thu ${role}`);
  const equipment = petRow?.equipment || petRow?.equip || {};
  const domainLoadout = petRow?.domainLoadout || petRow?.domain_loadout || petRow?.domains || undefined;
  return {
    user_id: uid,
    username: uname,
    equipment,
    ...(domainLoadout ? { domainLoadout } : {}),
    pet: {
      ...petRow,
      pet_type: petRow?.pet_type || petRow?.petType || 'hoa_thach_nham_nham',
      pet_name: petRow?.pet_name || petRow?.petName,
      equipment,
    },
  };
}

function scalePrecompiledCombatant(unit, factor) {
  const cloned = {
    ...unit,
    pet: unit.pet ? { ...unit.pet } : undefined,
    equipment: unit.equipment ? { ...unit.equipment } : undefined,
    state: unit.state ? { ...unit.state } : undefined,
  };
  cloned.atk = Math.max(1, Math.round(Number(cloned.atk || 1) * factor));
  cloned.def = Math.max(1, Math.round(Number(cloned.def || 1) * factor));
  cloned.spd = Math.max(1, Math.round(Number(cloned.spd || 1) * factor));
  cloned.baseAtk = cloned.atk;
  cloned.baseDef = cloned.def;
  cloned.baseSpd = cloned.spd;
  cloned.maxHp = Math.max(1, Math.round(Number(cloned.maxHp || 1) * factor));
  if (cloned.initialMaxHp != null) {
    cloned.initialMaxHp = Math.max(1, Math.round(Number(cloned.initialMaxHp) * factor));
  }
  cloned.currentHp = Math.max(1, Math.round(Number(cloned.currentHp ?? cloned.maxHp) * factor));
  if (cloned.pet) {
    if (cloned.pet.atk !== undefined) cloned.pet.atk = Math.max(1, Math.round(Number(cloned.pet.atk) * factor));
    if (cloned.pet.def !== undefined) cloned.pet.def = Math.max(1, Math.round(Number(cloned.pet.def) * factor));
    if (cloned.pet.spd !== undefined) cloned.pet.spd = Math.max(1, Math.round(Number(cloned.pet.spd) * factor));
  }
  return cloned;
}

async function prepareCombatantForRealmBattle(petRow, role, shouldApplyFatigue, factor, compileOpts, deps = {}) {
  if (typeof petRow === 'string') {
    const uid = petRow.trim();
    if (!uid) {
      throw makeRealmError('INVALID_COMBATANT', `${role} userId must be a non-empty string`);
    }
    const customCompiler = typeof deps?.compileCombatant === 'function' ? deps.compileCombatant : null;
    const activeSupabase = deps?.supabase !== undefined ? deps.supabase : defaultSupabase;
    if (shouldApplyFatigue && !customCompiler && !activeSupabase) {
      throw makeRealmError(
        'UNCOMPILABLE_COMBATANT_FOR_FATIGUE',
        `cannot apply fatiguePct to string ${role} userId '${uid}' without database or compileCombatant`,
      );
    }
    if (!customCompiler && !activeSupabase) {
      return uid;
    }
    const compiler = customCompiler || compileCombatant;
    const compiled = await compiler(uid, role, compileOpts);
    if (!compiled || typeof compiled !== 'object' || compiled.atk == null || compiled.maxHp == null) {
      if (shouldApplyFatigue) {
        throw makeRealmError(
          'UNCOMPILABLE_COMBATANT_FOR_FATIGUE',
          `compileCombatant did not return a scalable unit for ${role} userId '${uid}'`,
        );
      }
      return compiled ?? uid;
    }
    return shouldApplyFatigue ? scalePrecompiledCombatant(compiled, factor) : compiled;
  }
  if (!petRow || typeof petRow !== 'object') {
    throw makeRealmError('INVALID_COMBATANT', `${role} pet payload must be an object or user ID`);
  }

  let unit;
  if (isPrecompiledCombatant(petRow)) {
    unit = {
      ...petRow,
      pet: petRow.pet ? { ...petRow.pet } : undefined,
      equipment: petRow.equipment ? { ...petRow.equipment } : undefined,
      state: petRow.state ? { ...petRow.state } : undefined,
    };
  } else {
    const profileInput = normalizeToProfileInput(petRow, role);
    const compiler = typeof deps?.compileCombatant === 'function' ? deps.compileCombatant : compileCombatant;
    unit = await compiler(profileInput, role, compileOpts);
    const rawHpPct = petRow?.current_hp_pct ?? petRow?.hp_pct;
    if (rawHpPct !== undefined && rawHpPct !== null && Number.isFinite(Number(rawHpPct))) {
      const clampedPct = Math.max(1, Math.min(100, Number(rawHpPct)));
      if (clampedPct < 100) {
        unit.currentHp = Math.max(1, Math.round(unit.maxHp * (clampedPct / 100)));
      }
    }
  }

  return shouldApplyFatigue ? scalePrecompiledCombatant(unit, factor) : unit;
}

/**
 * Resolves a real Pet vs Pet battle by applying clamped Met Moi Linh Luc (5%..35% when > 0)
 * to the fatigued side(s) and delegating directly to `simulateBattle` from `battleService.js`.
 */
export async function resolvePetVsPetRealBattle(attackerPetRow, defenderPetRow, fatiguePct = 0, deps = {}) {
  const rawFatigue = Number(fatiguePct);
  const appliedFatiguePct = Number.isFinite(rawFatigue) && rawFatigue > 0
    ? Math.max(5, Math.min(35, rawFatigue))
    : 0;
  const factor = 1 - appliedFatiguePct / 100;
  const fatiguedSide = String(deps?.fatiguedSide || 'attacker').trim().toLowerCase();
  const applyAtkFatigue = appliedFatiguePct > 0 && (fatiguedSide === 'attacker' || fatiguedSide === 'both');
  const applyDefFatigue = appliedFatiguePct > 0 && (fatiguedSide === 'defender' || fatiguedSide === 'both');

  const compileOpts = { skipExplorerCheck: true, ignoreDiscontent: true };
  const [attackerUnit, defenderUnit] = await Promise.all([
    prepareCombatantForRealmBattle(attackerPetRow, 'attacker', applyAtkFatigue, factor, compileOpts, deps),
    prepareCombatantForRealmBattle(defenderPetRow, 'defender', applyDefFatigue, factor, compileOpts, deps),
  ]);

  const runBattle = deps?.simulateBattle || simulateBattle;
  const battleOptions = {
    skipExplorerCheck: true,
    skipExplorerPetCheck: true,
    ignoreDiscontent: true,
    ...(deps?.battleOptions || {}),
  };

  const battleResult = await runBattle(attackerUnit, defenderUnit, battleOptions);
  return {
    appliedFatiguePct,
    fatiguedSide,
    attackerUnit,
    defenderUnit,
    battleResult,
  };
}
