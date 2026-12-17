/**
 * src/services/battleEngine/teamBattleService.js
 * Động cơ Chiến Đấu Tổ Đội (1–3 người vs BOSS hoặc 3v3) cho Chiếm Đoạt Linh Mạch:
 * - Thứ tự đánh mỗi hiệp: toàn bộ đấu thủ còn sống cả 2 phe xếp theo SPD cao nhất đánh trước (ưu tiên Lôi Quang Tốc).
 * - Linh Vực: chỉ dùng DUY NHẤT Linh Vực + Thần Thức + Thần Cảnh của Đội Trưởng mỗi phe (áp dụng cho cả 3 người trong đội, hỗ trợ đầy đủ « Đạo Áp »!).
 * - Mệt Mỏi (Fatigue): giảm 25% chỉ số chiến đấu mỗi mỏ chiếm thành công liên tiếp (trần -90%).
 */

import crypto from 'crypto';
import { getElementalAdvantage } from './elementalMatrix.js';
import {
  initDomainBattleState,
  processTurnDomainPhase,
  isVampireHuyetVucSide,
  applyVampireDomainVeinBurn,
  syncVampireModeShockState,
  syncDomainModifiersAndMaxHp,
} from './domainEngine.js';
import { isVampirePetType } from '../../data/v30VampireCatalog.js';
import { createInitialCombatState } from './statsCompiler.js';
import { evaluateSetBonus } from './setBonusEngine.js';
import {
  triggerBattleStart,
  triggerTurnStart,
  triggerAttackPhase,
  evaluateTargetDodgePhase,
  triggerDamageReceived,
  applyPostShieldReflect,
  triggerPostDamage,
  triggerLethalInterception,
  resolveLethalForUnits,
  triggerHaxTurnEnd,
  applyHeal,
  hasPet,
  hasItem,
  hasTruTienWeapon,
  hasFirstStrikePriority,
  getEffectiveCombatSpd,
  getConvertedBonusAtk,
  shouldTriggerExtraStrike,
  getTrueDamageResistPct,
  computeEffectiveDefPiercePct,
  computeEffectiveShieldPiercePct,
  clampSubStrikeDefPierce,
  clampSubStrikeShieldPierce,
  getDotResistance,
  isCombatantImmortal,
  tickEndOfTurnImmortality,
  tickEndOfTurnAntiEffects,
  getHaxProcMultiplier,
  applyPoisonSource,
  applyDebuffSource,
  absorbDamageWithShield,
  clearDodgeAtkSteals,
} from './haxEngine.js';
import {
  getTierRank,
  getGenesisSkillMeta,
  isLaw2Superior,
  getLaw2OffensiveSuppression,
  guardGenesisIncomingHpChange,
  resetTurnGenesisBudgets,
  initGenesisBattleState,
  triggerGenesisBattleStart,
  triggerGenesisPreAttack,
  triggerGenesisTurnEnd,
  consumeGenesisExtraHits,
  getGenesisFirstStrikeTier,
  getGenesisAntiPierceCut,
  hasGenesisActiveUnit,
} from './genesisEngine.js';
import { applySuddenDeathTurnEnd } from './suddenDeathEngine.js';
import {
  createUltimateState,
  tickUltimateTurn,
  recordUltimateCombatMetrics,
  tryTriggerUltimate,
  tryTriggerSignatureRelicUltimates,
} from './ultimateEngine.js';
import { getCombatantV13HaxList } from './v13HaxRegistry.js';
import { em, uiEm, tierEmoji, petEmoji, itemEmoji, domainEmoji, domainElementEmoji, senseEmoji, realmEmojiById } from '../../config/emojiHelper.js';
import {
  PUBLIC_BASE_URL,
  PET_BY_TYPE,
  EQUIPMENT_BY_ID,
  DOMAIN_BY_ID,
  DIVINE_SENSE_BY_ID,
  DIVINE_REALM_BY_ID,
  ALL_PET_EVOLUTIONS,
  FUYUMI_SUPREME_EVOLUTION,
  ALL_EQUIP_EVOLUTIONS,
  upgradeHonNguyenUltimateDef,
} from '../../data/catalog.js';
import { renderTeamBattleCard } from '../../canvas/teamBattleRenderer.js';
import {
  withCanvasRenderSlot,
  buildStructuredPhapTuongForWeb,
  mapEquipmentItemForWeb,
} from './battleService.js';
import {
  BATTLE_LOG_TTL_MS,
  getCachedTurnBuffer,
  setCachedTurnBuffer,
  saveBattleLogRecord,
  loadBattleLogRecord,
} from './battleLogStore.js';
import {
  renderExpiredBattleLogHtml,
  renderInteractiveBattleLogPage,
  stripDiscordTagsToHtml,
} from './webBattleLogHtml.js';
import {
  SUBSTEP_LABELS,
  cleanInlineMarkdown,
  dedupeNoteList,
  splitFlatTagsToSubSteps,
  createTurnChronoCollector,
} from './battleLogFormatter.js';

const TEAM_BATTLE_CACHE_MAX = 20;
const teamBattleCache = new Map();
const latestTeamBattleByUser = new Map();

export function getTeamBattleCacheStats() {
  return {
    reports: teamBattleCache.size,
    limit: TEAM_BATTLE_CACHE_MAX,
  };
}

export function clearTeamBattleCache() {
  const clearedReports = teamBattleCache.size;
  const clearedUsers = latestTeamBattleByUser.size;
  teamBattleCache.clear();
  latestTeamBattleByUser.clear();
  return { clearedReports, clearedUsers };
}

function normalizeUnitPetAndPower(u) {
  if (!u || typeof u !== 'object') return u;
  const p = u.pet && typeof u.pet === 'object' ? u.pet : {};
  const petType = p.pet_type || u.petType || 'hoa_thach_nham_nham';
  const isEvolved = Boolean(u.isEvolved || u.is_evolved || p.is_evolved);
  const isHonNguyen = Boolean(u.isHonNguyen || u.is_hon_nguyen || p.is_hon_nguyen || p.isHonNguyen || p.hon_nguyen_at || u.hon_nguyen_at);
  const suppressFuyumiSupreme = Boolean(u.suppressFuyumiSupreme || p.suppress_fuyumi_supreme);
  const isFuyumiFox = petType === 'cuu_vi_hong_ho' && !suppressFuyumiSupreme;
  const rawUltDef = u.ultimateDef
    || u.state?.ultimate?.ultDef
    || (isFuyumiFox ? FUYUMI_SUPREME_EVOLUTION.ultimate : (!suppressFuyumiSupreme && isEvolved ? ALL_PET_EVOLUTIONS[petType]?.ultimate : null))
    || null;
  const ultimateDef = !u.ultimateDef && !u.state?.ultimate?.ultDef && isHonNguyen && rawUltDef
    ? upgradeHonNguyenUltimateDef(rawUltDef)
    : rawUltDef;
  const normalizedPet = {
    ...p,
    pet_type: petType,
    pet_name: p.pet_name || u.petName || 'Linh Thú',
    is_evolved: isEvolved,
    evolved_at: p.evolved_at || u.evolved_at || null,
    is_hon_nguyen: isHonNguyen,
    hon_nguyen_at: p.hon_nguyen_at || u.hon_nguyen_at || null,
    suppress_fuyumi_supreme: suppressFuyumiSupreme,
    element: p.element || u.element || 'Thổ',
    rarity: p.rarity || u.petRarity || 'Phàm Phẩm',
    rarity_key: p.rarity_key || u.petRarityKey || 'common',
    level: Number(p.level || u.level || 1),
    star: Number(p.star || u.star || 1),
    enchant_grade: String(p.enchant_grade || u.enchantGrade || u.enchant_grade || 'D').toUpperCase(),
    hax_skill: p.hax_skill ?? u.petHaxName ?? u.hax?.pet ?? null,
    hax_description: p.hax_description ?? u.petHaxDesc ?? null,
  };
  const computedPower = Number(u.powerScore || u.power || 0)
    || (Number(u.atk || 0) * 3 + Number(u.def || 0) * 2 + Number(u.spd || 0) * 2 + normalizedPet.level * 50);
  const normalizedOut = {
    ...u,
    petType,
    isEvolved,
    isHonNguyen,
    suppressFuyumiSupreme,
    petRarityKey: u.petRarityKey || normalizedPet.rarity_key,
    ultimateDef,
    phapTuong: u.phapTuong || u.phap_tuong || p.phap_tuong || null,
    phapTuongEffects: u.phapTuongEffects || null,
    ptCritRatePreScaled: Boolean(u.ptCritRatePreScaled || u.state?._ptCritRatePreScaled),
    pet: normalizedPet,
    powerScore: Math.max(100, Math.round(computedPower)),
  };
  normalizedOut.tierRank = Number(u.tierRank ?? getTierRank(normalizedOut));
  normalizedOut.genesisSkill = u.genesisSkill || getGenesisSkillMeta(normalizedOut) || null;
  return normalizedOut;
}

export function cacheTeamBattle(battleId, result) {
  if (!battleId || !result) return;
  if (teamBattleCache.has(battleId)) teamBattleCache.delete(battleId);
  while (teamBattleCache.size >= TEAM_BATTLE_CACHE_MAX) {
    const oldest = teamBattleCache.keys().next().value;
    if (!oldest) break;
    teamBattleCache.delete(oldest);
  }
  const now = Date.now();
  const expiresAtMs = Number(result.expiresAtMs) || (now + BATTLE_LOG_TTL_MS);
  teamBattleCache.set(battleId, { result, createdAt: now, expiresAtMs });
  const seenOwners = new Set();
  for (const u of [...(result.teamA || []), ...(result.teamB || [])]) {
    const uid = String(u?.ownerUserId || u?.id || '').trim();
    if (/^[0-9]{15,22}$/.test(uid) && !seenOwners.has(uid)) {
      seenOwners.add(uid);
      latestTeamBattleByUser.delete(uid);
      latestTeamBattleByUser.set(uid, battleId);
      if (latestTeamBattleByUser.size > 300) {
        const oldestU = latestTeamBattleByUser.keys().next().value;
        if (oldestU) latestTeamBattleByUser.delete(oldestU);
      }
    }
  }
}

export function getCachedTeamBattle(battleId) {
  const entry = teamBattleCache.get(battleId);
  if (!entry) return null;
  const expMs = Number(entry.expiresAtMs) || (entry.createdAt + BATTLE_LOG_TTL_MS);
  if (Date.now() > expMs) {
    teamBattleCache.delete(battleId);
    return null;
  }
  return entry.result;
}

export async function loadTeamBattleReport(battleId) {
  const cleanId = String(battleId || '').trim();
  return getCachedTeamBattle(cleanId) || await loadBattleLogRecord({ battleId: cleanId, battleKind: 'team' });
}

export function applyFatigueToCombatant(combatant, fatigueInput = 0) {
  const baseUnit = normalizeUnitPetAndPower(combatant);
  let rawPct = 0;
  if (fatigueInput && typeof fatigueInput === 'object') {
    rawPct = Number(fatigueInput.fatiguePct ?? fatigueInput.fatigue_pct ?? 0);
  } else {
    const num = Math.max(0, Number(fatigueInput) || 0);
    // Tương thích ngược: <= 4 là số stack (25%/stack, trần 90%), > 4 là % mệt mỏi trực tiếp (0..90)
    rawPct = num <= 4 ? Math.min(90, num * 25) : num;
  }
  const penaltyPctInt = Math.min(90, Math.max(0, Math.round(rawPct)));
  const penaltyPct = penaltyPctInt / 100;
  const stacks = penaltyPctInt > 0 ? Math.min(4, Math.ceil(penaltyPctInt / 25)) : 0;
  const mult = Math.max(0.10, 1 - penaltyPct);

  const atk = Math.max(10, Math.round(Number(baseUnit.atk || 100) * mult));
  const def = Math.max(10, Math.round(Number(baseUnit.def || 100) * mult));
  const spd = Math.max(10, Math.round(Number(baseUnit.spd || 100) * mult));
  const maxHp = Math.max(200, Math.round(Number(baseUnit.maxHp || 1000) * mult));

  const ultDef = baseUnit.ultimateDef || baseUnit.state?.ultimate?.ultDef || null;
  const ultActive = Boolean(
    baseUnit.state?.ultimate?.active
    || (ultDef && (baseUnit.isEvolved || (baseUnit.petType === 'cuu_vi_hong_ho' && !baseUnit.suppressFuyumiSupreme) || baseUnit.ultimateActive)),
  );
  const preservedState = createInitialCombatState(ultDef, ultActive);
  if (baseUnit.state?.ultimate) {
    preservedState.ultimate = {
      ...preservedState.ultimate,
      ...baseUnit.state.ultimate,
      active: ultActive,
      ultDef,
    };
  }

  return {
    ...baseUnit,
    atk,
    def,
    spd,
    maxHp,
    currentHp: maxHp,
    shield: Number(baseUnit.shield || 0),
    fatigueStacks: stacks,
    fatiguePct: penaltyPctInt,
    fatiguePenaltyPct: penaltyPctInt,
    powerScore: Math.round(Number(baseUnit.powerScore || 0) * mult),
    ultimateActive: ultActive,
    state: preservedState,
  };
}

function pickFrontlineTarget(enemyTeam) {
  return enemyTeam.find((u) => u.currentHp > 0) || null;
}

function hasThunderFirstStrike(unit) {
  return hasFirstStrikePriority(unit);
}

export function cloneDomainRuntime(rt) {
  return {
    own: rt?.own
      ? {
          ...rt.own,
          buffs: { ...(rt.own.buffs || {}) },
          debuffsOnEnemy: { ...(rt.own.debuffsOnEnemy || {}) },
        }
      : {},
    incomingDebuffs: { ...(rt?.incomingDebuffs || {}) },
    side: rt?.side || null,
  };
}

/**
 * Mô phỏng trận chiến tổ đội (sideA: 1..3 người, sideB: 1..3 người hoặc 1 Boss Địa Mạch).
 */
export function simulateTeamBattle(sideARaw, sideBRaw, opts = {}) {
  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;
  const maxTurns = Math.max(1, Math.min(100, Number(opts.maxTurns) || 60));

  const prepareTeamUnit = (raw, side, idx) => {
    const u = normalizeUnitPetAndPower(raw);
    const maxHp = Number(u.maxHp || 1000);
    const ultDef = u.ultimateDef || u.state?.ultimate?.ultDef || null;
    const ultActive = Boolean(
      u.state?.ultimate?.active
      || (ultDef && (u.isEvolved || (u.petType === 'cuu_vi_hong_ho' && !u.suppressFuyumiSupreme) || u.ultimateActive)),
    );
    const baseState = createInitialCombatState(ultDef, ultActive);
    const mergedUltimate = u.state?.ultimate
      ? { ...baseState.ultimate, ...u.state.ultimate, active: ultActive, ultDef }
      : createUltimateState(ultDef, ultActive);
    const ownerUserId = String(raw?.ownerUserId || raw?.userId || raw?.id || (side === 'A' ? `teamA_${idx + 1}` : `teamB_${idx + 1}`)).trim();
    const rawUnitId = String(raw?.id || raw?.userId || ownerUserId).trim();
    return {
      ...u,
      id: rawUnitId,
      ownerUserId,
      side,
      slotIndex: idx,
      baseAtk: u.baseAtk ?? u.atk,
      baseDef: u.baseDef ?? u.def,
      baseSpd: u.baseSpd ?? u.spd,
      critRate: Number(u.critRate || 0) > 1 ? Number(u.critRate) / 100 : Number(u.critRate || 0.05),
      initialMaxHp: maxHp,
      currentHp: Math.max(0, Number(u.currentHp ?? maxHp)),
      maxHp,
      shield: Number(u.shield || 0),
      avatarFrame: u.avatarFrame || 'default',
      domainRuntime: cloneDomainRuntime(u.domainRuntime),
      hax: u.hax || {
        pet: u.pet?.hax_skill || u.pet?.hax_description || null,
        petDesc: u.pet?.hax_description || null,
        weapon: u.equipment?.weapon?.hax_skill || u.equipment?.weapon?.hax_description || null,
        gem: u.equipment?.gem?.hax_skill || u.equipment?.gem?.hax_description || null,
        soul: u.equipment?.soul?.hax_skill || u.equipment?.soul?.hax_description || null,
      },
      state: {
        ...baseState,
        ...(u.state || {}),
        ...(u.statePatch || {}),
        _totalDmgDealt: 0,
        ultimate: mergedUltimate,
      },
    };
  };

  const teamA = (sideARaw || []).slice(0, 3).map((raw, idx) => prepareTeamUnit(raw, 'A', idx));
  const teamB = (sideBRaw || []).slice(0, 3).map((raw, idx) => prepareTeamUnit(raw, 'B', idx));

  const disambiguateTeamUnitIds = (team, side) => {
    const counts = new Map();
    for (const u of team) {
      const base = String(u.id || (side === 'A' ? 'teamA' : 'teamB')).trim();
      counts.set(base, (counts.get(base) || 0) + 1);
    }
    const used = new Set();
    team.forEach((u, idx) => {
      const base = String(u.id || (side === 'A' ? `teamA_${idx + 1}` : `teamB_${idx + 1}`)).trim();
      let candidate = counts.get(base) > 1 ? `${base}#${idx + 1}` : base;
      let suffix = 1;
      while (used.has(candidate)) {
        candidate = `${base}#${idx + 1}_${suffix}`;
        suffix += 1;
      }
      used.add(candidate);
      u.id = candidate;
    });
  };
  disambiguateTeamUnitIds(teamA, 'A');
  disambiguateTeamUnitIds(teamB, 'B');

  const leaderA = teamA[0];
  const leaderB = teamB[0];

  if (opts.shareLeaderDomainForSetBonus === true) {
    const isBetterSetBonus = (cand, base) => {
      const cStat = Number(cand?.statBonusPct || 0);
      const bStat = Number(base?.statBonusPct || 0);
      if (cStat !== bStat) return cStat > bStat;
      const cPierce = Number(cand?.defPiercePct || 0);
      const bPierce = Number(base?.defPiercePct || 0);
      if (cPierce !== bPierce) return cPierce > bPierce;
      return Number(cand?.count || 0) > Number(base?.count || 0);
    };
    for (const [team, leader] of [[teamA, leaderA], [teamB, leaderB]]) {
      const sharedDomainLoadout = leader?.domainLoadout || {};
      for (let i = 1; i < team.length; i += 1) {
        const member = team[i];
        if (!member || member.isBoss) continue;
        const memberPetMeta = {
          ...(member.pet || {}),
          element: member.pet?.element || member.element,
          rarity_key: member.petRarityKey || member.pet?.rarity_key,
        };
        const ownDomainLoadout = member.domainLoadout || {};
        const oldPct = Number(member.setBonus?.statBonusPct || 0);
        const ownSet = evaluateSetBonus({
          pet: memberPetMeta,
          equipment: member.equipment || {},
          domainLoadout: ownDomainLoadout,
        });
        const sharedSet = sharedDomainLoadout.domain
          ? evaluateSetBonus({
              pet: memberPetMeta,
              equipment: member.equipment || {},
              domainLoadout: sharedDomainLoadout,
            })
          : null;
        // Sharing Leader's Domain may only upgrade a member's Set Bonus — never downgrade their own matching Domain!
        const nextSet = sharedSet && isBetterSetBonus(sharedSet, ownSet) ? sharedSet : ownSet;
        const newPct = Number(nextSet.statBonusPct || 0);
        if (newPct !== oldPct) {
          const scale = (1 + newPct / 100) / Math.max(0.01, 1 + oldPct / 100);
          member.atk = Math.max(10, Math.round(Number(member.atk || 0) * scale));
          member.def = Math.max(10, Math.round(Number(member.def || 0) * scale));
          member.spd = Math.max(10, Math.round(Number(member.spd || 0) * scale));
          member.baseAtk = Math.max(10, Math.round(Number(member.baseAtk || member.atk) * scale));
          member.baseDef = Math.max(10, Math.round(Number(member.baseDef || member.def) * scale));
          member.baseSpd = Math.max(10, Math.round(Number(member.baseSpd || member.spd) * scale));
          const prevMaxHp = Number(member.maxHp || 1000);
          const nextMaxHp = Math.max(500, Math.round(prevMaxHp * scale));
          const prevHp = Number(member.currentHp ?? prevMaxHp);
          const hpRatio = prevMaxHp > 0 ? Math.max(0, Math.min(1, prevHp / prevMaxHp)) : 1;
          member.maxHp = nextMaxHp;
          member.initialMaxHp = nextMaxHp;
          member.currentHp = prevHp > 0 ? Math.max(1, Math.round(nextMaxHp * hpRatio)) : 0;
          member.powerScore = Math.max(100, Math.round(Number(member.powerScore || 0) * scale));
        }
        const synDefPierce = Number(member.synergyBonuses?.defPiercePct || 0);
        member.setBonus = {
          ...nextSet,
          defPiercePct: Math.min(85, Number(nextSet.defPiercePct || 0) + synDefPierce),
        };
        if (synDefPierce > 0) member._synergyDefPierceApplied = true;
      }
    }
  }

  for (const u of [...teamA, ...teamB]) {
    if (!u._synergyDefPierceApplied && Number(u.synergyBonuses?.defPiercePct || 0) > 0) {
      u.setBonus = {
        ...(u.setBonus || { active: false, statBonusPct: 0, defPiercePct: 0, bonusStartingLinhMach: 0 }),
        defPiercePct: Math.min(85, Number(u.setBonus?.defPiercePct || 0) + Number(u.synergyBonuses.defPiercePct)),
      };
      u._synergyDefPierceApplied = true;
    }
    u.initialAtk = Number(u.atk || 0);
    u.initialDef = Number(u.def || 0);
    u.initialSpd = Number(u.spd || 0);
  }

  const gCtxOpts = {
    mode: opts.mode || (teamB.length === 1 && teamB[0]?.isBoss ? '3vBoss' : '3v3'),
    dungeonRules: Boolean(opts.dungeonRules),
    suddenDeathEnabled: opts.suddenDeathEnabled,
    suddenDeathStartTurn: opts.suddenDeathStartTurn,
    symmetricSuddenDeath: Boolean(opts.symmetricSuddenDeath),
  };

  initGenesisBattleState(teamA, teamB, gCtxOpts);
  for (const u of [...teamA, ...teamB]) {
    if (Number(u.synergyBonuses?.haxBonusPct || 0) > 0 && u.state?.genesis && !u.state.genesis._synergyHaxBonusApplied) {
      u.state.genesis.haxProcBonus = Number(u.state.genesis.haxProcBonus || 0) + Number(u.synergyBonuses.haxBonusPct) / 100;
      u.state.genesis._synergyHaxBonusApplied = true;
    }
  }

  // Chỉ sử dụng DUY NHẤT Linh Vực của Đội Trưởng mỗi phe!
  const domainState = initDomainBattleState(leaderA, leaderB);

  const turnLogs = [];
  const highlights = [];
  const turnDetailLines = [];

  // Kích hoạt HAX Đầu Trận (Khiên đầu trận, Khóa HAX, Cướp Tốc, Miễn Nhiễm...)
  // Lưu ý: chỉ gọi 1 lần cho cặp Đội Trưởng (leaderA vs leaderB) để tránh nhân đôi khiên/buff!
  const openingCollector = createTurnChronoCollector(0);
  const resolveUnitNameById = (uid) => {
    const found = [...teamA, ...teamB].find((x) => String(x.id) === String(uid));
    return found?.name || '';
  };
  const startHaxLines = [];
  const seenStartPairs = new Set();
  const pushStartEvents = (events, filterActorId = null) => {
    for (const ev of events || []) {
      if (filterActorId && String(ev.actor) !== String(filterActorId)) continue;
      const key = `${ev.actor}:${ev.skill}:${ev.desc}`;
      if (seenStartPairs.has(key)) continue;
      seenStartPairs.add(key);
      const rawTxt = cleanInlineMarkdown(ev.desc || ev.skill || '');
      if (rawTxt) {
        startHaxLines.push(`  • ${em('su_sparkle')} **[Khai Trận HAX]** ${rawTxt}`);
        openingCollector.push({
          phase: 'opening',
          actor: resolveUnitNameById(ev.actor),
          headline: rawTxt,
        });
      }
    }
  };
  const applyTruTienTeamSuppression = (wielder, enemies) => {
    if (!wielder || !hasTruTienWeapon(wielder)) return false;
    let appliedAny = false;
    for (const foe of enemies || []) {
      if (!foe || foe.currentHp <= 0) continue;
      if (isLaw2Superior(foe, wielder, gCtxOpts)) continue;
      const maxLockAllowed = Math.max(1, Math.min(3, Number(foe?.signatureSetBonus?.truTienMaxLockTurns ?? 3)));
      foe.state.antiImmortalityTurns = Math.max(foe.state.antiImmortalityTurns || 0, maxLockAllowed);
      foe.state.antiShieldTurns = Math.max(foe.state.antiShieldTurns || 0, maxLockAllowed);
      foe.state.immortalHits = 0;
      foe.state.isImmortalTurns = 0;
      foe.shield = 0;
      appliedAny = true;
    }
    return appliedAny;
  };
  // Pre-apply Tru Tiên suppression across all living enemies BEFORE Genesis & Legacy start hooks
  // so suppressed foes do not falsely generate start shields, shieldExplodePct, or immortalHits logs.
  for (const [allies, enemies] of [[teamA, teamB], [teamB, teamA]]) {
    for (const wielder of allies) {
      applyTruTienTeamSuppression(wielder, enemies);
    }
  }
  if (leaderA && leaderB) {
    pushStartEvents(triggerBattleStart(leaderA, leaderB, rng, gCtxOpts));
    applyTruTienTeamSuppression(leaderA, teamB);
    applyTruTienTeamSuppression(leaderB, teamA);
    const bossAntiImm = Number(leaderB.bossConfig?.antiImmortalityStartTurns || 0);
    if (leaderB.isBoss && bossAntiImm > 0) {
      for (const ally of teamA.slice(1)) {
        ally.state.antiImmortalityTurns = Math.max(ally.state.antiImmortalityTurns || 0, bossAntiImm);
      }
    }
  }
  for (const unit of [...teamA.slice(1), ...teamB.slice(1)]) {
    const enemyLeader = unit.side === 'A' ? leaderB : leaderA;
    const enemyTeam = unit.side === 'A' ? teamB : teamA;
    if (!enemyLeader) continue;
    const dummyEnemy = {
      id: enemyLeader.id,
      ownerUserId: enemyLeader.ownerUserId,
      name: enemyLeader.name,
      spd: enemyLeader.spd,
      atk: enemyLeader.atk,
      def: enemyLeader.def,
      maxHp: enemyLeader.maxHp,
      currentHp: enemyLeader.currentHp,
      shield: enemyLeader.shield || 0,
      equipment: enemyLeader.equipment || {},
      hax: enemyLeader.hax || {},
      petType: enemyLeader.petType || enemyLeader.pet?.pet_type || '',
      petRarityKey: enemyLeader.petRarityKey || enemyLeader.pet?.rarity_key || 'common',
      isEvolved: Boolean(enemyLeader.isEvolved),
      isHonNguyen: Boolean(enemyLeader.isHonNguyen),
      isBoss: Boolean(enemyLeader.isBoss),
      tierRank: enemyLeader.tierRank,
      bossTierCode: enemyLeader.bossTierCode || null,
      pet: enemyLeader.pet || null,
      domainLoadout: enemyLeader.domainLoadout || {},
      domainRuntime: enemyLeader.domainRuntime || { own: null, incomingDebuffs: {} },
      state: {
        ...createInitialCombatState(),
        haxLockedTurns: Number(enemyLeader.state?.haxLockedTurns || 0),
        antiImmortalityTurns: Number(enemyLeader.state?.antiImmortalityTurns || 0),
        antiShieldTurns: Number(enemyLeader.state?.antiShieldTurns || 0),
        stunImmuneTurns: Number(enemyLeader.state?.stunImmuneTurns || 0),
      },
    };
    const prevDummySpd = Number(dummyEnemy.spd || 0);
    pushStartEvents(triggerBattleStart(unit, dummyEnemy, rng, gCtxOpts), unit.id);
    const spdStealDelta = Math.max(0, prevDummySpd - Number(dummyEnemy.spd || 0));
    if (spdStealDelta > 0) {
      enemyLeader.spd = Math.max(10, Number(enemyLeader.spd || 0) - spdStealDelta);
    }
    for (const [srcId, pSrc] of Object.entries(dummyEnemy.state.poisonSources || {})) {
      applyPoisonSource(enemyLeader, `${unit.id}_${srcId}`, pSrc);
    }
    for (const bucket of ['atk', 'def', 'spd', 'healRed', 'enemyDmg', 'enemyAcc']) {
      for (const [srcId, dSrc] of Object.entries(dummyEnemy.state.debuffSources?.[bucket] || {})) {
        applyDebuffSource(enemyLeader, bucket, `${unit.id}_${srcId}`, dSrc.pct, dSrc.turns);
      }
    }
    if (hasTruTienWeapon(unit)) {
      applyTruTienTeamSuppression(unit, enemyTeam);
    } else {
      if (dummyEnemy.state.antiImmortalityTurns > 0) {
        enemyLeader.state.antiImmortalityTurns = Math.max(enemyLeader.state.antiImmortalityTurns || 0, dummyEnemy.state.antiImmortalityTurns);
      }
      if (dummyEnemy.state.antiShieldTurns > 0) {
        enemyLeader.state.antiShieldTurns = Math.max(enemyLeader.state.antiShieldTurns || 0, dummyEnemy.state.antiShieldTurns);
        enemyLeader.shield = 0;
      }
    }
    if (dummyEnemy.state.haxLockedTurns > 0) {
      enemyLeader.state.haxLockedTurns = Math.max(enemyLeader.state.haxLockedTurns || 0, dummyEnemy.state.haxLockedTurns || 0);
    }
    if (dummyEnemy.state.blindTurns > 0) {
      enemyLeader.state.blindTurns = Math.max(enemyLeader.state.blindTurns || 0, dummyEnemy.state.blindTurns || 0);
    }
    if (dummyEnemy.state.critDebuffTurns > 0 && dummyEnemy.state.critDebuffPct > 0) {
      enemyLeader.state.critDebuffPct = Math.min(
        0.60,
        (enemyLeader.state.critDebuffPct || 0) + dummyEnemy.state.critDebuffPct,
      );
      enemyLeader.state.critDebuffTurns = Math.max(
        enemyLeader.state.critDebuffTurns || 0,
        dummyEnemy.state.critDebuffTurns || 0,
      );
    }
  }
  pushStartEvents(triggerGenesisBattleStart(teamA, teamB, rng, gCtxOpts));
  // Đảm bảo không thành viên nào trong đội địch giữ lại khiên / bất tử đầu trận khi phe ta có Tru Tiên
  for (const [allies, enemies] of [[teamA, teamB], [teamB, teamA]]) {
    for (const wielder of allies) {
      applyTruTienTeamSuppression(wielder, enemies);
    }
  }
  for (const u of [...teamA, ...teamB]) {
    const startShieldPct = Number(u.synergyBonuses?.startShieldPct || 0);
    if (startShieldPct > 0 && !(u.state?.antiShieldTurns > 0)) {
      const bonusShield = Math.max(1, Math.round((u.maxHp || u.initialMaxHp || 0) * (startShieldPct / 100)));
      u.shield = Number(u.shield || 0) + bonusShield;
      const synergyLabel = u.synergyBonuses?.label || 'Cộng Hưởng Chủng Tộc';
      startHaxLines.push(`  • ${em('su_sparkle')} **[${synergyLabel}]** ${u.name} nhận **+${bonusShield.toLocaleString('en-US')} Khiên** (${startShieldPct}% HP)!`);
      openingCollector.push({
        phase: 'opening',
        actor: u.name,
        headline: `**[${synergyLabel}]** ${u.name} nhận **+${bonusShield.toLocaleString('en-US')} Khiên** (${startShieldPct}% HP)!`,
      });
    }
  }
  for (const liStart of resolveLethalForUnits([...teamA, ...teamB], (u) => (u.side === 'A' ? teamB[0] : teamA[0]), rng, 1, gCtxOpts)) {
    if (liStart?.skill) {
      const cleanLi = cleanInlineMarkdown(liStart.skill);
      startHaxLines.push(`  • ${em('su_shield_def')} **[Bất Tử]** **${liStart.unit.name}**: ${cleanLi}`);
      openingCollector.push({
        phase: 'lethal',
        actor: liStart.unit.name,
        headline: `**${liStart.unit.name}**: ${cleanLi}`,
        subSteps: [{ kind: 'lethal', label: SUBSTEP_LABELS.lethal, text: cleanLi }],
      });
    }
  }
  if (startHaxLines.length > 0) {
    turnDetailLines.push('• **Khai Trận HAX (Đầu Trận):**');
    turnDetailLines.push(...startHaxLines);
  }

  const leaderDomAInit = leaderA?.domainLoadout?.domain || null;
  const leaderDomBInit = leaderB?.domainLoadout?.domain || null;
  const formatTeamDomainLabel = () => {
    if (!leaderDomAInit && !leaderDomBInit) return '';
    const fa = leaderDomAInit ? `${leaderDomAInit.name}: ${domainState.attacker.indestructible ? '∞' : domainState.attacker.energy}/${domainState.attacker.indestructible ? '∞' : domainState.attacker.maxEnergy}` : 'Trống';
    const fb = leaderDomBInit ? `${leaderDomBInit.name}: ${domainState.defender.indestructible ? '∞' : domainState.defender.energy}/${domainState.defender.indestructible ? '∞' : domainState.defender.maxEnergy}` : 'Trống';
    return `Linh Mạch Đội Trưởng: ${fa} vs ${fb}`;
  };
  if (openingCollector.getEntries().length === 0) {
    openingCollector.push({
      phase: 'opening',
      headline: `**Khai Trận:** ${teamA.map((u) => u.name).join(', ')} vs ${teamB.map((u) => u.name).join(', ')}`,
    });
  }
  const openingTurnOrder = [...teamA, ...teamB]
    .filter((u) => u.currentHp > 0)
    .sort((u1, u2) => getEffectiveCombatSpd(u2) - getEffectiveCombatSpd(u1))
    .map((u) => ({ name: u.name, petName: u.pet?.pet_name || '', side: u.side, spd: getEffectiveCombatSpd(u) }));
  const turnSnapshots = [
    {
      turn: 0,
      isFinal: false,
      domainAEnergy: domainState.attacker.energy,
      domainBEnergy: domainState.defender.energy,
      domainLabel: formatTeamDomainLabel(),
      turnOrder: openingTurnOrder,
      structuredEvents: openingCollector.getEntries(),
      teamAHp: teamA.map((u) => u.currentHp),
      teamBHp: teamB.map((u) => u.currentHp),
      hpBars: [
        ...teamA.map((u) => ({ side: 'A', label: `${u.name} (${u.pet.pet_name})`, hp: u.currentHp, prevHp: u.initialMaxHp, maxHp: u.initialMaxHp, effectiveMaxHp: u.maxHp, shield: u.shield || 0 })),
        ...teamB.map((u) => ({ side: 'B', label: `${u.name} (${u.pet.pet_name})`, hp: u.currentHp, prevHp: u.initialMaxHp, maxHp: u.initialMaxHp, effectiveMaxHp: u.maxHp, shield: u.shield || 0 })),
      ],
      events: [
        `• **Khai Trận:** ${teamA.map((u) => u.name).join(', ')} ${em('su_crossed_swords')} ${teamB.map((u) => u.name).join(', ')}`,
        ...startHaxLines.map((l) => l.trim()),
      ],
    },
  ];
  let turnCount = 0;
  let lastSuddenDeathResult = null;
  let suddenDeathHighlightAdded = false;

  const isTeamAlive = (team) => team.some((u) => u.currentHp > 0);
  const resolveTeamKiller = (u) => u?.state?._lethalKiller || pickFrontlineTarget(u?.side === 'A' ? teamB : teamA) || (u?.side === 'A' ? teamB[0] : teamA[0]) || null;

  for (let turn = 1; turn <= maxTurns; turn += 1) {
    if (!isTeamAlive(teamA) || !isTeamAlive(teamB)) break;
    turnCount = turn;
    resetTurnGenesisBudgets([...teamA, ...teamB], turn);
    const prevAHp = teamA.map((u) => u.currentHp);
    const prevBHp = teamB.map((u) => u.currentHp);

    const turnEvents = [];
    const thisTurnLines = [];
    const turnCollector = createTurnChronoCollector(turn);

    // 1. Pha Linh Vực Đội Trưởng (Hiệp >= 2, bao gồm Đạo Áp!)
    if (turn >= 2) {
      const domEvents = processTurnDomainPhase(turn, leaderA, leaderB, domainState, rng, gCtxOpts);
      for (const ev of domEvents) {
        turnEvents.push(ev);
        const domTxt = cleanInlineMarkdown(ev.desc || ev.skill || '');
        if (domTxt) {
          thisTurnLines.push(`  • ${em('su_realm_star')} **[Linh Vực]** ${domTxt}`);
          const actorObj = [...teamA, ...teamB].find((u) => String(u.id) === String(ev.actor));
          turnCollector.push({
            phase: 'domain',
            actor: actorObj?.name || '',
            headline: domTxt,
          });
        }
        if (['domain_open', 'domain_break', 'dao_ap_activate'].includes(ev.action)) {
          highlights.push(`**Hiệp ${turn}:** ${ev.desc || ev.skill}`);
        }
      }

      // Đảm bảo currentHp không vượt maxHp sau khi Linh Vực cắt giảm MaxHP (qua guardGenesisIncomingHpChange)
      for (const u of [...teamA, ...teamB]) {
        if (u.currentHp > u.maxHp) {
          const oppLeader = u.side === 'A' ? leaderB : leaderA;
          guardGenesisIncomingHpChange(u, u.currentHp - u.maxHp, turn, {
            attacker: oppLeader,
            minHp: 1,
            channel: 'domain_maxhp_clamp',
            ...gCtxOpts,
          });
        }
      }

      // Lan tỏa Buff/Debuff Linh Vực Đội Trưởng cho toàn bộ thành viên trong đội (clone riêng để không dùng chung object mutable)
      const runtimeA = leaderA.domainRuntime || { own: {}, incomingDebuffs: {}, side: domainState.attacker };
      const runtimeB = leaderB.domainRuntime || { own: {}, incomingDebuffs: {}, side: domainState.defender };
      for (const u of teamA) u.domainRuntime = u === leaderA ? runtimeA : cloneDomainRuntime(runtimeA);
      for (const u of teamB) u.domainRuntime = u === leaderB ? runtimeB : cloneDomainRuntime(runtimeB);

      // Đồng bộ trạng thái Mode Shock vĩnh viễn cho mọi Vampire ở cả 2 đội 3v3 (không chỉ Đội Trưởng)
      const shockEvents = [];
      for (const u of teamA) syncVampireModeShockState(u, teamB, turn, shockEvents, gCtxOpts);
      for (const u of teamB) syncVampireModeShockState(u, teamA, turn, shockEvents, gCtxOpts);
      for (const ev of shockEvents) {
        turnEvents.push(ev);
        const sTxt = cleanInlineMarkdown(ev.desc || ev.skill || '');
        if (sTxt) {
          thisTurnLines.push(`  • ${em('su_realm_star')} **[Huyết Vực]** ${sTxt}`);
          const actorObj = [...teamA, ...teamB].find((u) => String(u.id) === String(ev.actor));
          turnCollector.push({
            phase: 'domain',
            actor: actorObj?.name || '',
            headline: sTxt,
          });
          highlights.push(`**Hiệp ${turn}:** ${ev.desc || ev.skill}`);
        }
      }

      // DoT Linh Vực lên các đồng đội khác ngoài Đội Trưởng (tôn trọng Bất Tử + Kháng DoT + Shield Wrapper + Guard!)
      for (const [allies, enemyRuntime, enemyLeader] of [[teamA.slice(1), runtimeB, leaderB], [teamB.slice(1), runtimeA, leaderA]]) {
        if (!((enemyLeader?.currentHp || 0) > 0)) continue;
        const dotPct = Number(enemyRuntime?.own?.debuffsOnEnemy?.dotMaxHpPct || 0);
        if (dotPct > 0) {
          for (const member of allies) {
            if (member.currentHp > 1 && !isCombatantImmortal(member)) {
              const dotRes = getDotResistance(member);
              if (dotRes < 1) {
                const rawDot = Math.max(1, Math.floor(member.maxHp * dotPct * 0.65 * (1 - dotRes)));
                const dotPierce = Number(enemyRuntime?.own?.debuffsOnEnemy?.dotPierceRatio ?? 0);
                const dotAbs = absorbDamageWithShield(member, rawDot, {
                  damageType: 'domain_dot',
                  pierceRatio: dotPierce,
                  ignoresShield: dotPierce >= 1,
                  minHp: 1,
                  turnNumber: turn,
                  attacker: enemyLeader,
                  ...gCtxOpts,
                });
                const totalDomDot = (dotAbs.hpLoss || 0) + (dotAbs.absorbed || 0);
                if (totalDomDot > 0) {
                  if (member.state?.ultimate?.active) member.state.ultimate.dmgTaken = (member.state.ultimate.dmgTaken || 0) + totalDomDot;
                  if (enemyLeader?.state?.ultimate?.active) enemyLeader.state.ultimate.dmgDealt = (enemyLeader.state.ultimate.dmgDealt || 0) + totalDomDot;
                }
                const shTag = dotAbs.absorbed > 0 ? ` *(khiên chặn ${dotAbs.absorbed.toLocaleString('vi-VN')})*` : '';
                thisTurnLines.push(`  • ${em('su_el_hoa')} **[Thiêu Đốt Vực]** **${member.name}** chịu \`-${dotAbs.hpLoss.toLocaleString('vi-VN')} HP\`${shTag} *(còn ${member.currentHp.toLocaleString('vi-VN')}/${member.maxHp.toLocaleString('vi-VN')})*`);
                turnCollector.push({
                  phase: 'domain',
                  actor: enemyLeader?.name || '',
                  target: member.name,
                  headline: `**[Thiêu Đốt Vực]** **${member.name}** chịu -${dotAbs.hpLoss.toLocaleString('vi-VN')} HP`,
                  subSteps: dotAbs.absorbed > 0
                    ? [{ kind: 'shield', label: SUBSTEP_LABELS.shield, text: `khiên chặn ${dotAbs.absorbed.toLocaleString('vi-VN')}` }]
                    : [],
                  hpText: `HP còn ${member.currentHp.toLocaleString('vi-VN')}/${member.maxHp.toLocaleString('vi-VN')}`,
                });
              }
            }
          }
        }
      }
      for (const liDom of resolveLethalForUnits([...teamA, ...teamB], resolveTeamKiller, rng, turn, gCtxOpts)) {
        if (liDom?.skill) {
          const cleanLi = cleanInlineMarkdown(liDom.skill);
          thisTurnLines.push(`  • ${em('su_shield_def')} **[Bất Tử]** **${liDom.unit.name}**: ${cleanLi}`);
          highlights.push(`**Hiệp ${turn}:** ${liDom.unit.name} kích hoạt **${cleanLi}**!`);
          turnCollector.push({
            phase: 'lethal',
            actor: liDom.unit.name,
            headline: `**${liDom.unit.name}**: ${cleanLi}`,
            subSteps: [{ kind: 'lethal', label: SUBSTEP_LABELS.lethal, text: cleanLi }],
          });
        }
      }
    }

    // 2. Sắp xếp tất cả đấu thủ còn sống theo SPD giảm dần (Tiên Thủ Hồn Nguyên & Lôi Quang Tốc ưu tiên đầu)
    const livingAll = [...teamA, ...teamB].filter((u) => u.currentHp > 0);
    livingAll.sort((u1, u2) => {
      const g1 = getGenesisFirstStrikeTier(u1, turn);
      const g2 = getGenesisFirstStrikeTier(u2, turn);
      if (g1 !== g2) return g2 - g1;
      const p1 = hasThunderFirstStrike(u1) ? 1 : 0;
      const p2 = hasThunderFirstStrike(u2) ? 1 : 0;
      if (p1 !== p2) return p2 - p1;
      const spdDiff = getEffectiveCombatSpd(u2) - getEffectiveCombatSpd(u1);
      if (spdDiff !== 0) return spdDiff;
      return rng() < 0.5 ? -1 : 1;
    });
    const turnOrder = livingAll.map((u) => ({
      name: u.name,
      petName: u.pet?.pet_name || '',
      side: u.side,
      spd: getEffectiveCombatSpd(u),
    }));

    // 3. Từng đấu thủ ra đòn theo đúng thứ tự SPD (tích hợp full HAX Engine!)
    for (let actorIdx = 0; actorIdx < livingAll.length; actorIdx += 1) {
      const actor = livingAll[actorIdx];
      if (actor.currentHp <= 0) continue;
      const enemies = actor.side === 'A' ? teamB : teamA;
      const alliesTeam = actor.side === 'A' ? teamA : teamB;
      let target = pickFrontlineTarget(enemies);
      if (!target) break;

      // 3a. Pha Đầu Lượt (triggerTurnStart: hồi máu, giải khống chế, choáng/đóng băng, đốt DoT)
      const actorStartTags = [];
      const ultTick = tickUltimateTurn(actor, turn, target, { rng, ...gCtxOpts });
      if (actorIdx === 0) {
        recordUltimateCombatMetrics(actor, target, { firstStrike: true });
      }
      for (const aLog of ultTick?.auraLogs || []) {
        const cleanALog = cleanInlineMarkdown(aLog);
        if (cleanALog) {
          thisTurnLines.push(`  • ${em('su_sparkle')} **[Đầu lượt ${actor.name}]** ${cleanALog}`);
          actorStartTags.push(cleanALog);
        }
      }
      for (const liUltTick of resolveLethalForUnits([...teamA, ...teamB], resolveTeamKiller, rng, turn, gCtxOpts)) {
        if (liUltTick?.skill) {
          const cleanLi = cleanInlineMarkdown(liUltTick.skill);
          thisTurnLines.push(`  • ${em('su_shield_def')} **[Bất Tử]** **${liUltTick.unit.name}**: ${cleanLi}`);
          highlights.push(`**Hiệp ${turn}:** ${liUltTick.unit.name} kích hoạt **${cleanLi}**!`);
          actorStartTags.push(`[${liUltTick.unit.name}] ${cleanLi}`);
        }
      }
      if (target.currentHp <= 0) {
        target = pickFrontlineTarget(enemies);
        if (!target) break;
      }
      const turnStartRes = triggerTurnStart(actor, target, rng, turn, {
        ...gCtxOpts,
        allies: alliesTeam,
        enemies,
      });
      for (const ev of turnStartRes?.events || []) {
        const tsTxt = cleanInlineMarkdown(ev?.desc || ev?.skill || '');
        if (tsTxt) {
          thisTurnLines.push(`  • ${em('su_sparkle')} **[Đầu lượt ${actor.name}]** ${tsTxt}`);
          actorStartTags.push(tsTxt);
        }
      }
      for (const liTs of resolveLethalForUnits([actor, target, ...enemies, ...alliesTeam], (u) => (u === actor ? target : actor), rng, turn, gCtxOpts)) {
        if (liTs?.skill) {
          const cleanLi = cleanInlineMarkdown(liTs.skill);
          thisTurnLines.push(`  • ${em('su_shield_def')} **[Bất Tử]** **${liTs.unit.name}**: ${cleanLi}`);
          highlights.push(`**Hiệp ${turn}:** ${liTs.unit.name} kích hoạt **${cleanLi}**!`);
          actorStartTags.push(`[${liTs.unit.name}] ${cleanLi}`);
        }
      }
      if (actor.currentHp <= 0 || turnStartRes?.skipTurn) {
        if (turnStartRes?.skipTurn && actor.currentHp > 0) {
          turnEvents.push({ actor: actor.id, target: target.id, action: 'stun', dmg: 0 });
          if (actorStartTags.length === 0) {
            thisTurnLines.push(`  • ${em('su_shield_def')} **[Đầu lượt ${actor.name}]** Mất lượt do khống chế`);
          }
          turnCollector.push({
            phase: 'turn_start',
            actor: actor.name,
            headline: `**[Đầu lượt ${actor.name}]** Mất lượt do khống chế`,
            subSteps: splitFlatTagsToSubSteps(actorStartTags.length > 0 ? actorStartTags : ['Mất lượt do khống chế'], 'on_hit'),
            hpText: `HP còn ${actor.currentHp.toLocaleString('vi-VN')}/${actor.maxHp.toLocaleString('vi-VN')}`,
          });
        } else if (actorStartTags.length > 0) {
          turnCollector.push({
            phase: 'turn_start',
            actor: actor.name,
            headline: `**[Đầu lượt ${actor.name}]**`,
            subSteps: splitFlatTagsToSubSteps(actorStartTags, 'pre_attack'),
            ko: actor.currentHp <= 0,
          });
        }
        continue;
      }
      if (actorStartTags.length > 0) {
        turnCollector.push({
          phase: 'turn_start',
          actor: actor.name,
          headline: `**[Đầu lượt ${actor.name}]**`,
          subSteps: splitFlatTagsToSubSteps(actorStartTags, 'pre_attack'),
          hpText: `HP còn ${actor.currentHp.toLocaleString('vi-VN')}/${actor.maxHp.toLocaleString('vi-VN')}`,
        });
      }
      if (target.currentHp <= 0) {
        target = pickFrontlineTarget(enemies);
        if (!target) break;
      }

      const executeTeamStrike = ({
        striker,
        defender,
        forcedDamage = null,
        forcedDefPiercePct = 0,
        forcedShieldPiercePct = 0,
        forcedShieldDamageMult = 1.0,
        forcedDodgeIgnorePct = 0,
        rollForcedDodge = false,
        extraLabel = null,
        allowAoe = true,
        isExtraStrike = false,
        hitKind = null,
      }) => {
        const resolvedPhase = hitKind || (isExtraStrike ? 'extra_strike' : 'attack');
        const strikerAllies = striker.side === 'A' ? teamA : teamB;
        const strikerEnemies = striker.side === 'A' ? teamB : teamA;
        const elemAdv = getElementalAdvantage(
          striker.pet?.element || striker.element || 'Kim',
          defender.pet?.element || defender.element || 'Kim',
        );

        let attackPhase;
        let preAttackLabelParts = null;
        if (forcedDamage !== null) {
          const lawSup = getLaw2OffensiveSuppression(striker, defender, turn, gCtxOpts);
          const genHitCtx = triggerGenesisPreAttack(striker, defender, {
            critRateAdd: 0,
            critDmgBonusPct: 0,
            defPiercePct: 0,
            shieldPiercePct: 0,
            ignoreEnemyDmgRedPct: 0,
            dodgeIgnorePct: 0,
            forcedDodgeIgnore: false,
            bypassGuaranteedDodge: false,
            shieldDamageMult: 1.0,
            lifestealPct: 0,
            dmgMult: 1.0,
            minElemMultiplier: 0,
            bonusTrueDmg: 0,
          }, rng, { ...gCtxOpts, turnNumber: turn, allies: strikerAllies, enemies: strikerEnemies });
          const dodgeRes = rollForcedDodge && !elemAdv.isTrueDamage && !lawSup.ignoreDodge && !genHitCtx.forcedDodgeIgnore
            ? evaluateTargetDodgePhase(striker, defender, rng, {
              extraDodgeIgnorePct: Math.max(forcedDodgeIgnorePct, Number(genHitCtx.dodgeIgnorePct || 0)),
              dodgeMult: lawSup.dodgeMult ?? 1,
              turnNumber: turn,
              fastMode: false,
              ...gCtxOpts,
              checkGuaranteedDodge: !(lawSup.bypassGuaranteedDodge || genHitCtx.bypassGuaranteedDodge),
            })
            : null;
          if (dodgeRes && !dodgeRes.isGraze) {
            attackPhase = dodgeRes;
          } else {
            const totalDefRed = Math.min(0.75, (defender.state?.defDebuffPct || 0) + Number(defender.domainRuntime?.incomingDebuffs?.defReductionPct || 0));
            const baseDef = elemAdv.isTrueDamage
              ? 0
              : Math.max(0, Math.round(defender.def * (1 - totalDefRed)));
            const targetAntiPierceCut = getGenesisAntiPierceCut(defender, striker, turn, gCtxOpts);
            const { defPiercePct: effDefPierce } = computeEffectiveDefPiercePct(striker, {
              elemData: elemAdv,
              genDefPiercePct: Number(genHitCtx.defPiercePct || 0),
              forcedDefPiercePct: forcedDefPiercePct || 0,
              includeActorPassives: false,
              targetAntiPierceCut,
            });
            const effDef = effDefPierce >= 1.0 ? 0 : Math.floor(baseDef * (1 - effDefPierce));
            const effElemMult = Math.max(Number(elemAdv.multiplier || 1), Number(genHitCtx.minElemMultiplier || 0));
            const targetTrueRes = getTrueDamageResistPct(defender, striker, turn, gCtxOpts);
            const forcedDefMit = effDef / (effDef + 10000);
            let computedForcedDmg = Math.max(50, Math.floor(forcedDamage * 2.00 * (1 - forcedDefMit) * effElemMult * Number(genHitCtx.dmgMult || 1)))
              + Math.floor((Number(genHitCtx.bonusTrueDmg || 0) + Number(genHitCtx.bonusTrueDamage || 0)) * Math.max(0, 1 - targetTrueRes));
            if (dodgeRes?.isGraze) {
              computedForcedDmg = Math.max(1, Math.floor(computedForcedDmg * Number(dodgeRes.grazeMult || 0.5)));
            }
            const { shieldPiercePct: effShieldPierce } = computeEffectiveShieldPiercePct(striker, defender, {
              genShieldPiercePct: Number(genHitCtx.shieldPiercePct || 0),
              forcedShieldPiercePct,
              includeActorPassives: false,
              targetAntiPierceCut,
            });
            preAttackLabelParts = [
              extraLabel,
              dodgeRes?.isGraze ? dodgeRes.haxTriggered : null,
              ...(Array.isArray(genHitCtx.notes) ? genHitCtx.notes : []),
            ].filter(Boolean);
            const mergedLabel = preAttackLabelParts.join(' + ') || null;
            attackPhase = {
              damage: computedForcedDmg,
              isCrit: false,
              isMiss: false,
              isGraze: Boolean(dodgeRes?.isGraze),
              defPiercePct: effDefPierce,
              shieldPiercePct: effShieldPierce,
              shieldDamageMult: Math.max(1.0, Number(forcedShieldDamageMult || 1.0), Number(genHitCtx.shieldDamageMult || 1.0)),
              lifestealPct: Math.min(0.65, Number(genHitCtx.lifestealPct || 0)),
              onHitMaxHpHealPct: 0,
              applyOnHitEffects: null,
              ignoreEnemyDmgRedPct: Math.min(1.0, Number(genHitCtx.ignoreEnemyDmgRedPct || 0)),
              isTrueDamage: Boolean(elemAdv.isTrueDamage),
              bonusTrueOnShieldBreakPct: 0,
              haxTriggered: mergedLabel,
            };
          }
        } else {
          const rawBaseDamage = Math.max(20, Math.round(striker.atk * (1.25 + rng() * 0.25)));
          attackPhase = triggerAttackPhase(striker, defender, rawBaseDamage, rng, {
            multiplier: Number(elemAdv.multiplier || 1.0),
            isTrueDamage: Boolean(elemAdv.isTrueDamage),
            defPiercePct: Number(elemAdv.defPiercePct || 0),
            elementAdvantage: elemAdv.elementAdvantage || elemAdv.label || null,
          }, {
            deferOnHitEffects: true,
            turnNumber: turn,
            allies: strikerAllies,
            enemies: strikerEnemies,
            ...gCtxOpts,
          });
        }

        if (attackPhase.isMiss) {
          if (attackPhase.isDodged) {
            recordUltimateCombatMetrics(striker, defender, { dodgedByTarget: true });
          } else {
            recordUltimateCombatMetrics(striker, defender, { missedByActor: true });
          }
          const missReason = cleanInlineMarkdown(attackPhase.haxTriggered || 'Né Tránh');
          turnEvents.push({ actor: striker.id, target: defender.id, action: 'miss', dmg: 0 });
          thisTurnLines.push(`  • ${uiEm('ui_wind_spd')} **${striker.name}** tung đòn vào **${defender.name}** nhưng bị **${missReason}** *(0 ST)*`);
          turnCollector.push({
            phase: resolvedPhase,
            actor: striker.name,
            target: defender.name,
            headline: `**${striker.name}** → **${defender.name}**: Trượt (${missReason})`,
            subSteps: [{
              kind: attackPhase.isDodged ? 'defense' : 'pre_attack',
              label: attackPhase.isDodged ? SUBSTEP_LABELS.defense : SUBSTEP_LABELS.pre_attack,
              text: missReason,
            }],
            hpText: `HP còn ${defender.currentHp.toLocaleString('vi-VN')}/${defender.maxHp.toLocaleString('vi-VN')}`,
          });
          return { attackPhase, dmgToApply: 0 };
        }

        const damageRecv = triggerDamageReceived(defender, attackPhase.damage, striker, rng, {
          ignoreEnemyDmgRedPct: attackPhase.ignoreEnemyDmgRedPct || 0,
          isTrueDamage: Boolean(attackPhase.isTrueDamage),
          isCrit: Boolean(attackPhase.isCrit),
          turnNumber: turn,
          ...gCtxOpts,
        });

        const subSteps = [];
        const notes = [];
        const pushSubStep = (kind, rawText, { addToNotes = true } = {}) => {
          if (!rawText) return;
          const cleaned = cleanInlineMarkdown(rawText);
          if (!cleaned) return;
          subSteps.push({
            kind,
            label: SUBSTEP_LABELS[kind] || SUBSTEP_LABELS.pre_attack,
            text: cleaned,
          });
          if (addToNotes) {
            notes.push(cleaned);
          }
        };

        if (extraLabel && forcedDamage === null) pushSubStep('pre_attack', extraLabel);
        if (preAttackLabelParts && preAttackLabelParts.length > 0) {
          for (const p of preAttackLabelParts) pushSubStep('pre_attack', p);
        } else if (attackPhase.haxTriggered) {
          pushSubStep('pre_attack', attackPhase.haxTriggered);
        }

        if (!damageRecv.nullified && typeof attackPhase.applyOnHitEffects === 'function') {
          const onHitNotes = attackPhase.applyOnHitEffects();
          for (const hn of onHitNotes) pushSubStep('on_hit', hn);
        }
        if (!damageRecv.nullified && striker.id !== defender.id && isVampirePetType(striker.petType) && striker.currentHp > 0 && (striker.state?.haxLockedTurns || 0) === 0) {
          const hasBurnOrPoison = Boolean(defender.state?.burnTurns > 0 || defender.state?.poisonActive);
          if (attackPhase.isCrit || hasBurnOrPoison) {
            const strikerSide = striker.side === 'A' ? domainState.attacker : domainState.defender;
            const defSide = striker.side === 'A' ? domainState.defender : domainState.attacker;
            if (strikerSide && defSide && isVampireHuyetVucSide(strikerSide)) {
              const burnRes = applyVampireDomainVeinBurn(strikerSide, defSide, 1, {
                sourceLabel: attackPhase.isCrit ? 'Huyết Bạo Bào Mạch' : 'Huyết Độc Bào Mạch',
                ownerId: striker.id,
                targetName: defender.name,
              });
              if (burnRes.drained > 0) {
                pushSubStep('on_hit', `Bào -${burnRes.drained} Linh Mạch địch${burnRes.brokeEnemyDomain ? ' (Vỡ Vực → Mode Shock!)' : ''}`);
              }
              if (burnRes.brokeEnemyDomain) {
                const syncEvents = [];
                syncDomainModifiersAndMaxHp(leaderA, leaderB, domainState, syncEvents, turn, gCtxOpts);
                for (const ev of syncEvents) {
                  turnEvents.push(ev);
                  const eTxt = cleanInlineMarkdown(ev?.desc || ev?.skill || '');
                  if (eTxt) pushSubStep('on_hit', ev.skill || eTxt);
                }
                const runtimeA = leaderA.domainRuntime || { own: {}, incomingDebuffs: {}, side: domainState.attacker };
                const runtimeB = leaderB.domainRuntime || { own: {}, incomingDebuffs: {}, side: domainState.defender };
                for (const u of teamA) u.domainRuntime = u === leaderA ? runtimeA : cloneDomainRuntime(runtimeA);
                for (const u of teamB) u.domainRuntime = u === leaderB ? runtimeB : cloneDomainRuntime(runtimeB);
                const oppTeam = striker.side === 'A' ? teamB : teamA;
                const allyTeam = striker.side === 'A' ? teamA : teamB;
                const shockEvents = [];
                for (const u of allyTeam) syncVampireModeShockState(u, oppTeam, turn, shockEvents, gCtxOpts);
                for (const sev of shockEvents) {
                  turnEvents.push(sev);
                  const sTxt = cleanInlineMarkdown(sev.desc || sev.skill || '');
                  if (sTxt) {
                    pushSubStep('on_hit', sev.skill || sTxt);
                    highlights.push(`**Hiệp ${turn}:** ${sev.desc || sev.skill}`);
                  }
                }
              }
            }
          }
        }
        for (const ev of damageRecv.events || []) {
          if (ev?.skill) pushSubStep('defense', ev.skill);
        }

        let dmgToApply = damageRecv.finalDamage;
        let absorbedByShield = 0;
        const targetHadShieldOrBuff = (defender.shield || 0) > 0
          || (defender.state?.damageReductionTurns || 0) > 0
          || Boolean(defender.state?.ultAtkBuff)
          || Boolean(defender.state?.ultDefBuff)
          || Boolean(defender.state?.ultSpdBuff)
          || (defender.state?.ultDodgeBuffTurns || 0) > 0
          || (defender.state?.ultTrueDmgResistTurns || 0) > 0
          || (defender.state?.ultShieldReflectTurns || 0) > 0
          || Boolean(defender.domainRuntime?.own?.active);

        const hadShield = (defender.shield || 0) > 0;
        const prevDefenderShield = defender.shield || 0;
        const hitDmgType = attackPhase.isTrueDamage ? 'true' : (attackPhase.isCrit ? 'crit' : 'phys');
        const piercePct = Math.min(1, Math.max(0, Number(attackPhase.shieldPiercePct || 0)));
        const hitAbs = absorbDamageWithShield(defender, dmgToApply, {
          damageType: hitDmgType,
          pierceRatio: piercePct,
          shieldDamageMult: Number(attackPhase.shieldDamageMult) || 1.0,
          minHp: 0,
          turnNumber: turn,
          attacker: striker,
          ...gCtxOpts,
        });
        absorbedByShield = hitAbs.absorbed;
        dmgToApply = hitAbs.hpLoss;

        if (absorbedByShield > 0) {
          pushSubStep('shield', `khiên chặn ${absorbedByShield.toLocaleString('vi-VN')}`, { addToNotes: false });
        } else if (hadShield && dmgToApply > 0 && (attackPhase.isTrueDamage || piercePct >= 1)) {
          pushSubStep('shield', `Xuyên 100% khiên (${prevDefenderShield.toLocaleString('vi-VN')} khiên bị bỏ qua)`, { addToNotes: false });
        }

        if (hadShield && defender.shield === 0) {
          if (attackPhase.bonusTrueOnShieldBreakPct > 0) {
            const breakBonus = Math.floor(defender.maxHp * attackPhase.bonusTrueOnShieldBreakPct * (1 - getTrueDamageResistPct(defender, striker, turn, gCtxOpts)));
            const brRes = guardGenesisIncomingHpChange(defender, breakBonus, turn, { attacker: striker, minHp: 0, channel: 'true_damage', ...gCtxOpts });
            dmgToApply += brRes.appliedLoss;
            pushSubStep('shield', `Vỡ Khiên +${brRes.appliedLoss.toLocaleString('vi-VN')} ST Chuẩn`);
          }
          if (defender.state?.shieldExplodePct > 0) {
            const pct = defender.state.shieldExplodePct;
            defender.state.shieldExplodePct = 0;
            if (!isCombatantImmortal(striker)) {
              const explodeDmg = Math.floor(defender.maxHp * pct * (1 - getTrueDamageResistPct(striker, defender, turn, gCtxOpts)));
              const exRes = guardGenesisIncomingHpChange(striker, explodeDmg, turn, {
                attacker: defender,
                minHp: 0,
                channel: 'shield_explode',
                ...gCtxOpts,
              });
              if (exRes.appliedLoss > 0) {
                pushSubStep('shield', `Nổ Hộ Thuẫn (-${exRes.appliedLoss.toLocaleString('vi-VN')} ST chuẩn, bỏ qua khiên)`);
              }
              if (striker.currentHp <= 0) {
                const li = triggerLethalInterception(striker, defender, rng, turn, gCtxOpts);
                if (li.survived && li.skill) pushSubStep('lethal', li.skill);
              }
            } else {
              pushSubStep('shield', 'Kim Thân Miễn Nhiễm Nổ Hộ Thuẫn');
            }
          }
        }
        recordUltimateCombatMetrics(striker, defender, {
          damageDealt: dmgToApply + absorbedByShield,
          isCrit: attackPhase.isCrit,
          shieldAbsorbed: absorbedByShield,
          enemyShieldBroken: absorbedByShield > 0 && defender.shield === 0,
          ownShieldBroken: absorbedByShield > 0 && defender.shield === 0,
          hitOnBuffed: targetHadShieldOrBuff,
        });

        // Hút máu (attackPhase.lifestealPct đã gồm cả HAX + Linh Vực, applyHeal đã trừ Giảm Hồi Máu — KHÔNG tính trùng 2 lần!)
        const totalLifestealPct = Math.min(0.65, Number(attackPhase.lifestealPct || 0));
        const lifestealBaseDmg = (attackPhase.lifestealPiercesShield || isVampirePetType(striker.petType))
          ? (dmgToApply + absorbedByShield)
          : dmgToApply;
        if (totalLifestealPct > 0 && lifestealBaseDmg > 0 && striker.currentHp > 0 && striker.id !== defender.id) {
          const healAmt = applyHeal(striker, lifestealBaseDmg * totalLifestealPct);
          if (healAmt > 0) pushSubStep('sustain', `Hút +${healAmt.toLocaleString('vi-VN')} HP`);
        }
        if (!damageRecv.nullified && attackPhase.onHitMaxHpHealPct > 0 && striker.currentHp > 0 && striker.id !== defender.id) {
          const healAmt = applyHeal(striker, striker.maxHp * attackPhase.onHitMaxHpHealPct);
          if (healAmt > 0) pushSubStep('sustain', `Hồi Đòn Đánh +${healAmt.toLocaleString('vi-VN')} HP`);
        }

        // Phản sát thương (R1 post-shield 70/30 + tôn trọng Bất Tử + Guard!)
        if ((damageRecv.reflectedDamage > 0 || defender._lastReflectMeta?.cappedReflectPct > 0) && striker.currentHp > 0 && striker.id !== defender.id) {
          if (isCombatantImmortal(striker)) {
            defender._lastReflectMeta = null;
            pushSubStep('reflect', 'Kim Thân Miễn Nhiễm Phản Đòn');
          } else {
            const refRes = applyPostShieldReflect(defender, striker, damageRecv, dmgToApply, absorbedByShield, { turnNumber: turn, ...gCtxOpts });
            const totalRefOut = refRes.hpLoss + refRes.absorbed;
            if (totalRefOut > 0) {
              if (striker.state?.ultimate?.active) striker.state.ultimate.dmgTaken = (striker.state.ultimate.dmgTaken || 0) + totalRefOut;
              if (defender.state?.ultimate?.active) defender.state.ultimate.dmgDealt = (defender.state.ultimate.dmgDealt || 0) + totalRefOut;
              const shTag = refRes.absorbed > 0 ? ` (khiên chặn ${refRes.absorbed.toLocaleString('vi-VN')})` : '';
              pushSubStep('reflect', `Phản Đòn -${refRes.hpLoss.toLocaleString('vi-VN')} ST${shTag}`);
            }
            if (striker.currentHp <= 0) {
              const liActor = triggerLethalInterception(striker, defender, rng, turn, gCtxOpts);
              if (liActor.survived && liActor.skill) pushSubStep('lethal', liActor.skill);
            }
          }
        }

        // Phản Trảm độc lập (counterOnHitAtkRatio -> counterStrikeDamage qua Khiên & DEF!)
        if (damageRecv.counterStrikeDamage > 0 && striker.currentHp > 0 && striker.id !== defender.id) {
          if (isCombatantImmortal(striker)) {
            pushSubStep('reflect', 'Kim Thân Miễn Nhiễm Phản Trảm');
          } else {
            const ctrRes = absorbDamageWithShield(striker, damageRecv.counterStrikeDamage, {
              damageType: 'counter_strike',
              pierceRatio: damageRecv.counterStrikeShieldPierce ?? 0.25,
              minHp: 0,
              turnNumber: turn,
              attacker: defender,
              ...gCtxOpts,
            });
            if (striker.state?.ultimate?.active) striker.state.ultimate.dmgTaken += ctrRes.hpLoss + ctrRes.absorbed;
            if (defender.state?.ultimate?.active) defender.state.ultimate.dmgDealt += ctrRes.hpLoss + ctrRes.absorbed;
            const shTag = ctrRes.absorbed > 0 ? ` (khiên chặn ${ctrRes.absorbed.toLocaleString('vi-VN')})` : '';
            pushSubStep('reflect', `Phản Trảm -${ctrRes.hpLoss.toLocaleString('vi-VN')} ST${shTag}`);
            if (striker.currentHp <= 0) {
              const liActor = triggerLethalInterception(striker, defender, rng, turn, gCtxOpts);
              if (liActor.survived && liActor.skill) pushSubStep('lethal', liActor.skill);
            }
          }
        }

        if (striker.currentHp <= 0 && striker.id !== defender.id) {
          const liRecv = triggerLethalInterception(striker, defender, rng, turn, gCtxOpts);
          if (liRecv.survived && liRecv.skill) pushSubStep('lethal', liRecv.skill);
        }

        // Chặn Đòn Chí Tử (Bất Tử / Kim Thân Hộ Mệnh) hoặc Hậu Sát Thương
        if (defender.currentHp > 0) {
          const postEvents = triggerPostDamage(defender, striker, {
            incomingDamage: dmgToApply + absorbedByShield,
            damageDealt: dmgToApply,
            absorbedByShield,
            shieldConsumed: hitAbs.shieldConsumed,
            isCrit: Boolean(attackPhase.isCrit),
            isExtraStrike: Boolean(isExtraStrike),
            nullified: Boolean(damageRecv.nullified),
            turnNumber: turn,
            allies: strikerAllies,
            enemies: strikerEnemies,
            rng,
            ...gCtxOpts,
          }) || [];
          for (const pev of postEvents) {
            if (pev?.skill) pushSubStep('post_damage', pev.skill);
          }
        }
        for (const liPost of resolveLethalForUnits([defender, striker, ...strikerEnemies, ...strikerAllies], (u) => (u === defender ? striker : defender), rng, turn, gCtxOpts)) {
          if (liPost?.skill) {
            pushSubStep('lethal', liPost.skill);
            highlights.push(`**Hiệp ${turn}:** ${liPost.unit.name} kích hoạt **${cleanInlineMarkdown(liPost.skill)}**!`);
          }
        }

        turnEvents.push({
          actor: striker.id,
          actorName: striker.name,
          target: defender.id,
          targetName: defender.name,
          action: attackPhase.isCrit ? 'crit' : 'attack',
          phase: resolvedPhase,
          dmg: dmgToApply,
          ko: defender.currentHp === 0,
        });

        const cleanNotes = dedupeNoteList(notes, absorbedByShield);
        const phaseTag = resolvedPhase === 'counter'
          ? '**[Phản Công]** '
          : (resolvedPhase === 'extra_strike' ? '**[Liên Kích]** ' : '');
        const critTag = attackPhase.isCrit ? `${em('su_crit_boom')} **BẠO KÍCH!** ` : `${em('su_crossed_swords')} `;
        const elemTag = elemAdv?.description ? ` *(${elemAdv.description})*` : (elemAdv?.label ? ` *(${elemAdv.label})*` : '');
        const shieldTag = absorbedByShield > 0 ? ` *(khiên chặn ${absorbedByShield.toLocaleString('vi-VN')})*` : '';
        const haxTag = cleanNotes.length > 0 ? ` • *(${cleanNotes.join(' • ')})*` : '';
        const koTag = defender.currentHp === 0 ? ` — ${uiEm('ui_skull_ko')} **HẠ GỤC!**` : ` *(HP còn ${defender.currentHp.toLocaleString('vi-VN')}/${defender.maxHp.toLocaleString('vi-VN')})*`;
        thisTurnLines.push(`  • ${critTag}${phaseTag}**${striker.name}** → **${defender.name}**${elemTag}: **-${dmgToApply.toLocaleString('vi-VN')} ST**${shieldTag}${haxTag}${koTag}`);

        const critShort = attackPhase.isCrit ? ' [CRIT]' : '';
        const shShort = absorbedByShield > 0 ? ` (khiên chặn ${absorbedByShield.toLocaleString('vi-VN')})` : '';
        turnCollector.push({
          phase: resolvedPhase,
          actor: striker.name,
          target: defender.name,
          headline: `**${striker.name}** → **${defender.name}**: **-${dmgToApply.toLocaleString('vi-VN')} ST**${critShort}${shShort}`,
          subSteps,
          hpText: defender.currentHp === 0
            ? `HẠ GỤC! (0/${defender.maxHp.toLocaleString('vi-VN')})`
            : `HP ${defender.name}: ${defender.currentHp.toLocaleString('vi-VN')}/${defender.maxHp.toLocaleString('vi-VN')}${defender.shield > 0 ? ` | Khiên: ${defender.shield.toLocaleString('vi-VN')}` : ''}`,
          ko: defender.currentHp === 0,
        });

        if (defender.currentHp === 0) {
          highlights.push(`**Hiệp ${turn}:** ${striker.name} hạ gục **${defender.name}** (${dmgToApply.toLocaleString('vi-VN')} ST)!`);
        }

        // Dư Chấn AoE cho Boss Linh Mạch Hạng Cao (A / S / S+) & Boss Tam Thú Thần Tháp
        const aoeSplashPct = allowAoe ? Number(striker.aoeSplashPct ?? striker.bossAoeSplashPct ?? 0) : 0;
        const hitPreShieldTotal = dmgToApply + Number(absorbedByShield || 0);
        if (aoeSplashPct > 0 && !attackPhase.isMiss && !damageRecv.nullified && hitPreShieldTotal > 0 && striker.currentHp > 0) {
          const defenderEnemies = striker.side === 'A' ? teamB : teamA;
          const backline = defenderEnemies.filter((m) => m.id !== defender.id && m.currentHp > 0);
          if (backline.length > 0) {
            const splashParts = [];
            const splashSubSteps = [];
            for (const ally of backline) {
              const rawSplash = Math.max(1, Math.round(hitPreShieldTotal * aoeSplashPct));
              const splashRecv = triggerDamageReceived(ally, rawSplash, striker, rng, {
                isTrueDamage: false,
                turnNumber: turn,
                ...gCtxOpts,
              });
              const splashAbs = absorbDamageWithShield(ally, Math.max(0, Number(splashRecv.finalDamage || 0)), {
                damageType: 'skill',
                pierceRatio: 0,
                minHp: 0,
                turnNumber: turn,
                attacker: striker,
                channel: 'aoe_splash',
                ...gCtxOpts,
              });
              const splashApply = splashAbs.hpLoss;
              let liNote = '';
              if (ally.currentHp === 0) {
                const liAlly = triggerLethalInterception(ally, striker, rng, turn, gCtxOpts);
                if (liAlly?.survived && liAlly.skill) {
                  const cleanLi = cleanInlineMarkdown(liAlly.skill);
                  liNote = ` [${cleanLi}]`;
                  highlights.push(`**Hiệp ${turn}:** ${ally.name} kích hoạt **${cleanLi}**!`);
                }
              }
              const shNote = splashAbs.absorbed > 0 ? ` *(khiên chặn ${splashAbs.absorbed.toLocaleString('vi-VN')})*` : '';
              const shPlain = splashAbs.absorbed > 0 ? ` (khiên chặn ${splashAbs.absorbed.toLocaleString('vi-VN')})` : '';
              splashParts.push(`**${ally.name}** -${splashApply.toLocaleString('vi-VN')}${shNote}${liNote} *(còn ${ally.currentHp.toLocaleString('vi-VN')})*`);
              splashSubSteps.push({
                kind: 'post_damage',
                label: 'Dư Chấn',
                text: `**${ally.name}**: -${splashApply.toLocaleString('vi-VN')} ST${shPlain}${liNote} (còn ${ally.currentHp.toLocaleString('vi-VN')})`,
              });
            }
            if (splashParts.length > 0) {
              thisTurnLines.push(`    ${em('su_crit_boom')} **[Dư Chấn AoE ${Math.round(aoeSplashPct * 100)}%]** Quét hậu phương: ${splashParts.join(' • ')}`);
              turnCollector.push({
                phase: 'aoe',
                actor: striker.name,
                target: 'Hậu phương',
                headline: `**[Dư Chấn AoE ${Math.round(aoeSplashPct * 100)}%]** ${striker.name} quét hậu phương`,
                subSteps: splashSubSteps,
                ko: backline.some((m) => m.currentHp === 0),
              });
            }
          }
        }

        return { attackPhase, dmgToApply };
      };

      // Mị Hoặc (attackSelf): ép actor tự đánh chính mình nếu kích hoạt
      const actualTarget = turnStartRes?.attackSelf ? actor : target;
      const mainRes = executeTeamStrike({
        striker: actor,
        defender: actualTarget,
        allowAoe: !turnStartRes?.attackSelf,
        hitKind: 'attack',
      });

      // Phản công khi né đòn thành công (Thái Âm Ngọc Thỏ, Thiên Cơ Ngọc Hồ, Tinh Hồ Hoán Ảnh...)
      if (mainRes.attackPhase?.triggerCounter && actualTarget.currentHp > 0 && actor.currentHp > 0 && actualTarget.id !== actor.id) {
        recordUltimateCombatMetrics(actor, actualTarget, { targetCounterTriggered: true });
        const ratio = mainRes.attackPhase.counterAtkRatio || 0.80;
        const pierce = mainRes.attackPhase.counterDefPierce || 0;
        const cLabel = mainRes.attackPhase.counterLabel || 'Nguyệt Hoa Phản Công';
        executeTeamStrike({
          striker: actualTarget,
          defender: actor,
          forcedDamage: Math.floor(actualTarget.atk * ratio),
          forcedDefPiercePct: pierce,
          extraLabel: cLabel,
          allowAoe: false,
          hitKind: 'counter',
        });
      }

      // Liên kích phụ & Tuyệt kỹ chu kỳ 2 hiệp (chỉ kích hoạt khi không bị Mị Hoặc tự đánh mình)
      if (!turnStartRes?.attackSelf && actor.currentHp > 0 && actualTarget.currentHp > 0) {
        if (hasPet(actor, 'cuu_thien_loi_phuong') && rng() < Math.min(0.55, 0.30 * getHaxProcMultiplier(actor))) {
          executeTeamStrike({
            striker: actor,
            defender: actualTarget,
            forcedDamage: Math.floor(actor.atk * 0.60),
            forcedDefPiercePct: 0.30,
            extraLabel: 'Lôi Kiếp Liên Hoàn (60% ATK • Xuyên 30% Giáp)',
            allowAoe: false,
            isExtraStrike: true,
            hitKind: 'extra_strike',
          });
        }
        if (actor.currentHp > 0 && actualTarget.currentHp > 0 && turn % 2 === 0 && hasItem(actor, 'soul_mythic_4')) {
          executeTeamStrike({
            striker: actor,
            defender: actualTarget,
            forcedDamage: Math.floor(actor.atk * 0.70),
            forcedDefPiercePct: 0.45,
            extraLabel: 'Vạn Kiếm Quy Tông (70% ATK • Xuyên 45% Giáp)',
            allowAoe: false,
            isExtraStrike: true,
            hitKind: 'extra_strike',
          });
        }
        if (actor.currentHp > 0 && actualTarget.currentHp > 0 && (actor.state?.haxLockedTurns || 0) === 0) {
          const actorV13 = getCombatantV13HaxList(actor);
          const haxBoost = getHaxProcMultiplier(actor);
          for (const h of actorV13) {
            if (h.extraStrike && actor.currentHp > 0 && actualTarget.currentHp > 0) {
              const es = h.extraStrike;
              const shouldTrigger = shouldTriggerExtraStrike(es, actor, actualTarget, turn, rng, haxBoost);
              if (shouldTrigger) {
                executeTeamStrike({
                  striker: actor,
                  defender: actualTarget,
                  forcedDamage: Math.floor((actor.atk + getConvertedBonusAtk(actor)) * h.extraStrike.atkRatio),
                  forcedDefPiercePct: clampSubStrikeDefPierce(h.extraStrike.defPierce || 0, h, actor),
                  forcedShieldPiercePct: clampSubStrikeShieldPierce(h.extraStrike.shieldPierce || 0, h, actor),
                  forcedDodgeIgnorePct: h.extraStrike.dodgeIgnore || 0,
                  rollForcedDodge: true,
                  extraLabel: h.extraStrike.label,
                  allowAoe: false,
                  isExtraStrike: true,
                  hitKind: 'extra_strike',
                });
              }
            }
            if (h.every2TurnStrike && turn % 2 === 0 && actor.currentHp > 0 && actualTarget.currentHp > 0) {
              executeTeamStrike({
                striker: actor,
                defender: actualTarget,
                forcedDamage: Math.floor(actor.atk * h.every2TurnStrike.atkRatio),
                forcedDefPiercePct: clampSubStrikeDefPierce(h.every2TurnStrike.defPierce || 0, h, actor),
                forcedShieldPiercePct: clampSubStrikeShieldPierce(h.every2TurnStrike.shieldPierce || 0, h, actor),
                extraLabel: h.every2TurnStrike.label,
                allowAoe: false,
                isExtraStrike: true,
                hitKind: 'extra_strike',
              });
            }
          }
        }
        const genExtras = consumeGenesisExtraHits(actor);
        for (let ei = 0; ei < genExtras.length; ei += 1) {
          if (actor.currentHp <= 0) break;
          const gTarget = actualTarget.currentHp > 0 ? actualTarget : pickFrontlineTarget(enemies);
          if (!gTarget) break;
          const gh = genExtras[ei];
          executeTeamStrike({
            striker: actor,
            defender: gTarget,
            forcedDamage: Math.floor(actor.atk * Number(gh.atkRatio || 0.75)),
            forcedDefPiercePct: Number(gh.defPierce || 0),
            forcedShieldPiercePct: Number(gh.shieldPierce || 0),
            forcedShieldDamageMult: Number(gh.shieldDamageMult || 1.0),
            forcedDodgeIgnorePct: Number(gh.dodgeIgnore || 0),
            rollForcedDodge: true,
            extraLabel: gh.label || 'Hồn Nguyên Liên Kích',
            allowAoe: false,
            isExtraStrike: true,
            hitKind: 'extra_strike',
          });
        }
      }

      // Skill Ultimate Tái Kích Hoạt (40 Pet Tối Thượng Chân Thần & Cửu Vĩ Hồng Hồ)
      if (!turnStartRes?.attackSelf && actor.currentHp > 0 && actualTarget.currentHp > 0) {
        const ultRes = tryTriggerUltimate(actor, actualTarget, { rng, turnNumber: turn, ...gCtxOpts });
        if (ultRes.triggered) {
          const ultSource = ultRes.nullifiedAndStolen ? actualTarget : actor;
          const ultVictim = ultRes.nullifiedAndStolen ? actor : actualTarget;
          const prefixTag = ultRes.nullifiedAndStolen ? 'VÔ HIỆU & CƯỚP ULTIMATE' : 'ULTIMATE';
          const cleanUltLogs = (ultRes.logs || []).map((l) => cleanInlineMarkdown(l)).filter(Boolean);
          turnEvents.push({
            actor: ultSource.id,
            actorName: ultSource.name,
            target: ultVictim.id,
            targetName: ultVictim.name,
            action: 'ultimate',
            dmg: ultRes.damage || 0,
            ko: ultRes.ko,
          });
          thisTurnLines.push(`  • ${tierEmoji('evolved_supreme')} **[${prefixTag} #${ultRes.triggerCount}] ${ultSource.name} — ${ultRes.ultimateName}:** ${cleanUltLogs.join(' • ')}${ultVictim.currentHp === 0 ? ` — ${uiEm('ui_skull_ko')} **HẠ GỤC!**` : ''}`);
          highlights.push(`**Hiệp ${turn}:** ${ultSource.name} tung **${ultRes.ultimateName}** (${cleanUltLogs.join(' • ')})!`);
          turnCollector.push({
            phase: 'ultimate',
            actor: ultSource.name,
            target: ultVictim.name,
            headline: `**[${prefixTag} #${ultRes.triggerCount}] ${ultSource.name}** — ${ultRes.ultimateName}`,
            subSteps: splitFlatTagsToSubSteps(cleanUltLogs, 'pre_attack'),
            hpText: ultVictim.currentHp === 0
              ? `HẠ GỤC! (0/${ultVictim.maxHp.toLocaleString('vi-VN')})`
              : `HP ${ultVictim.name}: ${ultVictim.currentHp.toLocaleString('vi-VN')}/${ultVictim.maxHp.toLocaleString('vi-VN')}`,
            ko: ultVictim.currentHp === 0,
          });
        }

        // Tuyệt Kỹ Trấn Bảo Cứu Cực (Dạng 2 / Dạng 3) trong 3v3 / 3vBoss
        if (actor.currentHp > 0 && actualTarget.currentHp > 0) {
          const relicUlts = tryTriggerSignatureRelicUltimates(actor, actualTarget, { rng, turnNumber: turn, ...gCtxOpts });
          for (const ru of relicUlts) {
            const syncTag = ru.synchronized ? ' ĐỒNG KÍCH' : '';
            const cleanRelicLogs = (ru.logs || []).map((l) => cleanInlineMarkdown(l)).filter(Boolean);
            turnEvents.push({
              actor: actor.id,
              actorName: actor.name,
              target: actualTarget.id,
              targetName: actualTarget.name,
              action: 'ultimate',
              dmg: ru.damage || 0,
              ko: ru.ko,
            });
            thisTurnLines.push(`  • ${tierEmoji('cuu_cuc')} **[TRẤN BẢO ULTIMATE${syncTag} #${ru.triggerCount}] ${actor.name} — ${ru.ultimateName}:** ${cleanRelicLogs.join(' • ')}${actualTarget.currentHp === 0 ? ` — ${uiEm('ui_skull_ko')} **HẠ GỤC!**` : ''}`);
            turnCollector.push({
              phase: 'ultimate',
              actor: actor.name,
              target: actualTarget.name,
              headline: `**[TRẤN BẢO ULTIMATE${syncTag} #${ru.triggerCount}] ${actor.name}** — ${ru.ultimateName}`,
              subSteps: splitFlatTagsToSubSteps(cleanRelicLogs, 'pre_attack'),
              hpText: actualTarget.currentHp === 0
                ? `HẠ GỤC! (0/${actualTarget.maxHp.toLocaleString('vi-VN')})`
                : `HP ${actualTarget.name}: ${actualTarget.currentHp.toLocaleString('vi-VN')}/${actualTarget.maxHp.toLocaleString('vi-VN')}`,
              ko: actualTarget.currentHp === 0,
            });
          }
        }
      }

      // Thời Không Đình Chỉ / Nguyệt Thần Bạch Vĩ Hồ: Đánh thêm 1 lượt
      if (actor.state.isDoubleTurn) {
        actor.state.isDoubleTurn = false;
        if (actor.currentHp > 0) {
          const nextTarget = pickFrontlineTarget(enemies);
          if (nextTarget) {
            executeTeamStrike({
              striker: actor,
              defender: nextTarget,
              extraLabel: 'Liên Hoàn Đòn (Thêm Lượt)',
              allowAoe: true,
              hitKind: 'extra_strike',
            });
          }
        }
      }
    }

    const haxEndEvents = triggerHaxTurnEnd(teamA, teamB, rng, turn, gCtxOpts) || [];
    for (const hev of haxEndEvents) {
      if (hev?.skill) {
        const cleanHev = cleanInlineMarkdown(hev.skill);
        thisTurnLines.push(`  • ${em('su_sparkle')} **[Cuối hiệp]** ${cleanHev}`);
        turnEvents.push({ actor: hev.actor, action: 'hax_turn_end', skill: cleanHev, damage: hev.damage || 0 });
        turnCollector.push({
          phase: 'turn_end',
          actor: resolveUnitNameById(hev.actor),
          headline: cleanHev,
        });
      }
    }
    for (const liHaxEnd of resolveLethalForUnits([...teamA, ...teamB], resolveTeamKiller, rng, turn, gCtxOpts)) {
      if (liHaxEnd?.skill) {
        const cleanLi = cleanInlineMarkdown(liHaxEnd.skill);
        thisTurnLines.push(`  • ${em('su_shield_def')} **[Bất Tử]** **${liHaxEnd.unit.name}**: ${cleanLi}`);
        highlights.push(`**Hiệp ${turn}:** ${liHaxEnd.unit.name} kích hoạt **${cleanLi}**!`);
        turnCollector.push({
          phase: 'lethal',
          actor: liHaxEnd.unit.name,
          headline: `**${liHaxEnd.unit.name}**: ${cleanLi}`,
          subSteps: [{ kind: 'lethal', label: SUBSTEP_LABELS.lethal, text: cleanLi }],
        });
      }
    }

    const genEndEvents = triggerGenesisTurnEnd(teamA, teamB, rng, turn, gCtxOpts) || [];
    for (const gev of genEndEvents) {
      if (gev?.skill) {
        const cleanGev = cleanInlineMarkdown(gev.skill);
        thisTurnLines.push(`  • **[Cuối hiệp]** ${cleanGev}`);
        turnEvents.push({ actor: gev.actor, action: 'genesis_phase', skill: cleanGev });
        turnCollector.push({
          phase: 'turn_end',
          actor: resolveUnitNameById(gev.actor),
          headline: cleanGev,
        });
      }
    }
    for (const liEnd of resolveLethalForUnits([...teamA, ...teamB], resolveTeamKiller, rng, turn, gCtxOpts)) {
      if (liEnd?.skill) {
        const cleanLi = cleanInlineMarkdown(liEnd.skill);
        thisTurnLines.push(`  • ${em('su_shield_def')} **[Bất Tử]** **${liEnd.unit.name}**: ${cleanLi}`);
        highlights.push(`**Hiệp ${turn}:** ${liEnd.unit.name} kích hoạt **${cleanLi}**!`);
        turnCollector.push({
          phase: 'lethal',
          actor: liEnd.unit.name,
          headline: `**${liEnd.unit.name}**: ${cleanLi}`,
          subSteps: [{ kind: 'lethal', label: SUBSTEP_LABELS.lethal, text: cleanLi }],
        });
      }
    }

    const sdRes = applySuddenDeathTurnEnd(teamA, teamB, turn, {
      ...gCtxOpts,
      defenderWinsOnTimeout: Boolean(opts.defenderWinsOnTimeout),
    });
    if (sdRes?.triggered) {
      lastSuddenDeathResult = sdRes;
      if (!suddenDeathHighlightAdded) {
        suddenDeathHighlightAdded = true;
        highlights.push(
          gCtxOpts.symmetricSuddenDeath
            ? `**Hiệp ${turn}:** Thiên Kiếp Suy Kiệt giáng thế (-10% HP & Trần HP mỗi hiệp cho cả hai đội & Boss)!`
            : `**Hiệp ${turn}:** Thiên Kiếp Suy Kiệt giáng thế (-10% HP & Trần HP mỗi hiệp; Boss giảm 5%)!`,
        );
      }
      for (const sev of sdRes.events) {
        const shTag = sev.shieldAbsorbed > 0 ? ` *(khiên chặn ${sev.shieldAbsorbed.toLocaleString('vi-VN')})*` : '';
        const cleanSubSh = sev.shieldAbsorbed > 0 ? `khiên chặn ${sev.shieldAbsorbed.toLocaleString('vi-VN')}` : '';
        const msg = `**[Thiên Kiếp • ${sev.actorName}]** -${sev.hpLoss.toLocaleString('vi-VN')} HP${shTag} [Trần HP: ${sev.newMaxHp.toLocaleString('vi-VN')}]`;
        thisTurnLines.push(`  • ${em('su_thunder_hax')} ${msg}`);
        turnEvents.push({ actor: sev.actor, action: 'sudden_death', skill: cleanInlineMarkdown(msg), damage: sev.hpLoss, ko: sev.ko });
        turnCollector.push({
          phase: 'turn_end',
          actor: sev.actorName,
          headline: `**[Thiên Kiếp Suy Kiệt • ${sev.actorName}]** -${sev.hpLoss.toLocaleString('vi-VN')} HP [Trần HP: ${sev.newMaxHp.toLocaleString('vi-VN')}]`,
          subSteps: cleanSubSh ? [{ kind: 'shield', label: SUBSTEP_LABELS.shield, text: cleanSubSh }] : [],
          hpText: sev.ko
            ? `HẠ GỤC! (0/${sev.newMaxHp.toLocaleString('vi-VN')})`
            : `HP ${sev.actorName}: ${sev.newHp.toLocaleString('vi-VN')}/${sev.newMaxHp.toLocaleString('vi-VN')}`,
          ko: sev.ko,
        });
      }
    }

    for (const u of [...teamA, ...teamB]) {
      tickEndOfTurnImmortality(u, turn);
      tickEndOfTurnAntiEffects(u);
      if (u.currentHp <= 0) clearDodgeAtkSteals(u);
    }

    if (thisTurnLines.length > 0) {
      turnDetailLines.push(`• **Hiệp ${turn}:** *(Thứ tự SPD: ${livingAll.map((u) => `${u.name} (${getEffectiveCombatSpd(u).toLocaleString('vi-VN')})`).join(' → ')})*`);
      turnDetailLines.push(...thisTurnLines);
    }

    turnSnapshots.push({
      turn,
      isFinal: false,
      domainAEnergy: domainState.attacker.energy,
      domainBEnergy: domainState.defender.energy,
      domainLabel: formatTeamDomainLabel(),
      turnOrder,
      structuredEvents: turnCollector.getEntries(),
      teamAHp: teamA.map((u) => u.currentHp),
      teamBHp: teamB.map((u) => u.currentHp),
      hpBars: [
        ...teamA.map((u, idx) => ({ side: 'A', label: `${u.name} (${u.pet.pet_name})`, hp: u.currentHp, prevHp: prevAHp[idx], maxHp: u.initialMaxHp, effectiveMaxHp: u.maxHp, shield: u.shield || 0 })),
        ...teamB.map((u, idx) => ({ side: 'B', label: `${u.name} (${u.pet.pet_name})`, hp: u.currentHp, prevHp: prevBHp[idx], maxHp: u.initialMaxHp, effectiveMaxHp: u.maxHp, shield: u.shield || 0 })),
      ],
      events: thisTurnLines.length ? thisTurnLines.map((l) => l.trim()) : ['• Đôi bên thăm dò thế trận.'],
    });

    turnLogs.push({ turn, events: turnEvents });
  }

  for (const u of [...teamA, ...teamB]) {
    clearDodgeAtkSteals(u);
  }

  if (turnSnapshots.length > 0) {
    turnSnapshots[turnSnapshots.length - 1].isFinal = true;
  }

  const useInitHpDenom = Boolean(lastSuddenDeathResult?.triggered);
  const hpPctA = teamA.reduce((s, u) => s + u.currentHp, 0) / Math.max(1, teamA.reduce((s, u) => s + (useInitHpDenom ? (u.initialMaxHp || u.maxHp) : u.maxHp), 0));
  const hpPctB = teamB.reduce((s, u) => s + u.currentHp, 0) / Math.max(1, teamB.reduce((s, u) => s + (useInitHpDenom ? (u.initialMaxHp || u.maxHp) : u.maxHp), 0));
  const rankAliveA = hasGenesisActiveUnit(teamA, gCtxOpts)
    ? Math.max(...teamA.filter((u) => u && u.currentHp > 0).map((u) => getTierRank(u)))
    : 0;
  const rankAliveB = hasGenesisActiveUnit(teamB, gCtxOpts)
    ? Math.max(...teamB.filter((u) => u && u.currentHp > 0).map((u) => getTierRank(u)))
    : 0;
  const bothAlive = isTeamAlive(teamA) && isTeamAlive(teamB);
  const bothDead = !isTeamAlive(teamA) && !isTeamAlive(teamB);
  const timedOutBothAlive = Boolean(bothAlive && turnCount >= maxTurns);
  const winnerSide = isTeamAlive(teamA) && !isTeamAlive(teamB)
    ? 'A'
    : !isTeamAlive(teamA) && isTeamAlive(teamB)
      ? 'B'
      : bothDead
        ? (lastSuddenDeathResult?.mutualWipe ? lastSuddenDeathResult.winnerSide : 'B')
        : (opts.defenderWinsOnTimeout === true && timedOutBothAlive)
          ? 'B'
          : rankAliveA !== rankAliveB
            ? (rankAliveA > rankAliveB ? 'A' : 'B')
            : (hpPctA >= hpPctB ? 'A' : 'B');

  const battleId = crypto.randomBytes(6).toString('hex');
  const webLogUrl = `${PUBLIC_BASE_URL}/api/vein/battle/${battleId}/view`;
  const leaderDomA = leaderA?.domainLoadout?.domain || null;
  const leaderDomB = leaderB?.domainLoadout?.domain || null;
  const contextTitle = opts.contextTitle || opts.veinLabel || 'Tranh Đoạt Linh Mạch';
  const logContextTitle = opts.contextTitle || opts.veinLabel || 'Chiếm Đoạt Linh Mạch';
  const winText = opts.winText || 'ĐỘI KHIÊU CHIẾN CHIẾM MỎ THÀNH CÔNG!';
  const loseText = opts.loseText || 'PHE PHÒNG THỦ GIỮ VỮNG LINH MẠCH!';
  const synergySummaryA = opts.synergySummaryA || null;
  const bannerFile = opts.bannerFile || null;

  const formatRosterLine = (u, idx) => {
    const eqList = [u.equipment?.weapon, u.equipment?.gem, u.equipment?.soul]
      .filter(Boolean)
      .map((e) => `${e.item_name || e.item_id} (${String(e.enchant_grade || 'D').toUpperCase()})`)
      .join(', ') || 'Không';
    const fatTxt = u.fatiguePenaltyPct > 0 ? ` • Mệt -${u.fatiguePenaltyPct}%` : '';
    const domTxt = idx === 0 && u.domainLoadout?.domain ? ` • Vực Đội Trưởng: **${u.domainLoadout.domain.name}**` : '';
    const setTxt = u.setBonus?.active ? ` • ${u.setBonus.badgeText}` : '';
    const dispAtk = Number(u.initialAtk ?? u.atk ?? 0);
    const dispDef = Number(u.initialDef ?? u.def ?? 0);
    const dispSpd = Number(u.initialSpd ?? u.spd ?? 0);
    return `• ${idx === 0 ? `${uiEm('ui_crown_king')} ` : ''}**${u.name}** (${u.pet.pet_name} • Hệ ${u.pet.element} • Lv.${u.pet.level} • ${u.pet.star} Sao${fatTxt}) — \`${Number(u.powerScore).toLocaleString('vi-VN')} Lực\` | ATK \`${dispAtk.toLocaleString('vi-VN')}\` • DEF \`${dispDef.toLocaleString('vi-VN')}\` • SPD \`${dispSpd.toLocaleString('vi-VN')}\` • HP \`${u.initialMaxHp.toLocaleString('vi-VN')}\` | Pháp Bảo: ${eqList}${domTxt}${setTxt}`;
  };

  const leftRosterHeading = opts.leftTitle || `Phe Khiêu Chiến (${teamA.length} người)`;
  const rightRosterHeading = opts.rightTitle || `Phe Phòng Thủ (${teamB[0]?.isBoss ? 'BOSS LINH MẠCH' : `${teamB.length} người`})`;

  const untruncatedLogLines = [
    `**1. Đội Hình & Chỉ Số Đầu Trận (${logContextTitle})**`,
    `${uiEm('ui_flag_capture')} **${leftRosterHeading}:**`,
    ...teamA.map(formatRosterLine),
    ...(synergySummaryA ? [`• ${em('su_sparkle')} **Cộng Hưởng Đội Hình:** ${synergySummaryA}`] : []),
    `${em('su_shield_def')} **${rightRosterHeading}:**`,
    ...teamB.map(formatRosterLine),
    '',
    '**2. Diễn Biến Từng Hiệp (Theo Thứ Tự SPD)**',
    ...turnDetailLines,
    '',
    `**3. Kết Quả Trận Đấu (${turnCount} Hiệp)**`,
    `• **KẾT QUẢ:** ${winnerSide === 'A' ? `${em('su_winner_trophy')} **${winText}**` : `${em('su_shield_def')} **${loseText}**`}`,
    `• **Phe A còn sống:** ${teamA.filter((u) => u.currentHp > 0).length}/${teamA.length} • **Phe B còn sống:** ${teamB.filter((u) => u.currentHp > 0).length}/${teamB.length}`,
    `• ${em('su_wiki_scroll')} **Xem Bản Web Đầy Đủ:** [Mở Chiến Báo Chi Tiết](${webLogUrl})`,
  ];

  const teamFooterLines = [
    '',
    `**3. Kết Quả Trận Đấu (${turnCount} Hiệp)**`,
    `• **KẾT QUẢ:** ${winnerSide === 'A' ? `${em('su_winner_trophy')} **${winText}**` : `${em('su_shield_def')} **${loseText}**`}`,
    `• **Phe A còn sống:** ${teamA.filter((u) => u.currentHp > 0).length}/${teamA.length} • **Phe B còn sống:** ${teamB.filter((u) => u.currentHp > 0).length}/${teamB.length}`,
    `• ${em('su_wiki_scroll')} **Xem Bản Web Đầy Đủ:** [Mở Chiến Báo Chi Tiết](${webLogUrl})`,
  ];
  const teamBodyLines = untruncatedLogLines.slice(0, untruncatedLogLines.length - teamFooterLines.length);
  const teamFooterBlock = '\n' + teamFooterLines.join('\n');
  const maxTeamBodyLen = Math.max(400, 3880 - teamFooterBlock.length);

  let teamBody = '';
  for (const line of teamBodyLines) {
    if ((teamBody + '\n' + line).length > maxTeamBodyLen) {
      teamBody += `\n• *... (Còn tiếp chi tiết từng hiệp tại [Trang Web Nhật Ký Đầy Đủ](${webLogUrl}))*`;
      break;
    }
    teamBody += (teamBody ? '\n' : '') + line;
  }
  let fullBattleLog = `${teamBody}${teamFooterBlock}`;
  if (fullBattleLog.length > 3950) {
    const safeMaxBody = Math.max(400, 3920 - teamFooterBlock.length - 4);
    const clippedTeamBody = teamBody.length > safeMaxBody ? `${teamBody.slice(0, safeMaxBody)}\n…` : teamBody;
    fullBattleLog = `${clippedTeamBody}${teamFooterBlock}`;
    if (fullBattleLog.length > 3950) {
      fullBattleLog = fullBattleLog.slice(0, 3940) + '\n…';
    }
  }

  const rawLogTtl = Number(opts.battleLogTtlMs);
  const logTtlMs = Number.isFinite(rawLogTtl) && rawLogTtl > 0
    ? Math.max(60_000, rawLogTtl)
    : BATTLE_LOG_TTL_MS;
  const nowCreatedMs = Date.now();
  const expiresAtMs = nowCreatedMs + logTtlMs;

  const result = {
    battleId,
    createdAtMs: nowCreatedMs,
    expiresAtMs,
    mode: opts.mode || (teamB.length === 1 && teamB[0].isBoss ? '3vBoss' : '3v3'),
    contextTitle,
    veinLabel: opts.veinLabel || contextTitle,
    winText,
    loseText,
    synergySummaryA,
    bannerFile,
    leftTitle: opts.leftTitle || null,
    rightTitle: opts.rightTitle || null,
    winnerSide,
    turnCount,
    turnSnapshots,
    webLogUrl,
    untruncatedLogLines,
    fullBattleLog,
    footer: '',
    teamA: teamA.map((u) => ({
      id: u.id,
      ownerUserId: u.ownerUserId || u.id,
      name: u.name,
      avatarUrl: u.avatarUrl || null,
      avatarFrame: u.avatarFrame || 'default',
      userLevel: u.userLevel || 1,
      setBonus: u.setBonus || null,
      pet: u.pet,
      ultCount: Number(u.state?.ultimate?.triggerCount || 0),
      equipment: u.equipment || {},
      atk: u.initialAtk ?? u.atk,
      def: u.initialDef ?? u.def,
      spd: u.initialSpd ?? u.spd,
      finalAtk: u.atk,
      finalDef: u.def,
      finalSpd: u.spd,
      maxHp: u.initialMaxHp,
      effectiveMaxHp: u.maxHp,
      currentHp: u.currentHp,
      powerScore: u.powerScore || 0,
      fatigueStacks: u.fatigueStacks || 0,
      fatiguePenaltyPct: u.fatiguePenaltyPct || 0,
      isLeader: u.slotIndex === 0,
      isBoss: Boolean(u.isBoss),
      teamTowerBoss: Boolean(u.teamTowerBoss),
      tournamentBoss: Boolean(u.tournamentBoss),
      totalDmgDealt: Number(u.state?._totalDmgDealt || 0),
      isEvolved: Boolean(u.isEvolved || u.pet?.is_evolved),
      isHonNguyen: Boolean(u.isHonNguyen),
      suppressFuyumiSupreme: Boolean(u.suppressFuyumiSupreme || u.pet?.suppress_fuyumi_supreme),
      tierRank: Number(u.tierRank ?? getTierRank(u)),
      genesisSkill: u.genesisSkill || getGenesisSkillMeta(u) || null,
      ultimateDef: u.ultimateDef || null,
      petHaxName: u.petHaxName || u.pet?.hax_skill || null,
      petHaxDesc: u.petHaxDesc || u.pet?.hax_description || null,
      phapTuong: u.phapTuong || u.pet?.phap_tuong || null,
      phapTuongEffects: u.phapTuongEffects || null,
      reviveUsed: Boolean(u.state?.reviveUsed),
      cheatDeathUsed: Boolean(u.state?.cheatDeathUsed),
      pendingLethalCheck: Boolean(u.state?._pendingLethalCheck),
    })),
    teamB: teamB.map((u) => ({
      id: u.id,
      ownerUserId: u.ownerUserId || u.id,
      name: u.name,
      avatarUrl: u.avatarUrl || null,
      avatarFrame: u.avatarFrame || 'default',
      userLevel: u.userLevel || 1,
      setBonus: u.setBonus || null,
      pet: u.pet,
      ultCount: Number(u.state?.ultimate?.triggerCount || 0),
      equipment: u.equipment || {},
      atk: u.initialAtk ?? u.atk,
      def: u.initialDef ?? u.def,
      spd: u.initialSpd ?? u.spd,
      finalAtk: u.atk,
      finalDef: u.def,
      finalSpd: u.spd,
      maxHp: u.initialMaxHp,
      effectiveMaxHp: u.maxHp,
      currentHp: u.currentHp,
      powerScore: u.powerScore || 0,
      fatigueStacks: u.fatigueStacks || 0,
      fatiguePenaltyPct: u.fatiguePenaltyPct || 0,
      isLeader: u.slotIndex === 0,
      isBoss: Boolean(u.isBoss),
      teamTowerBoss: Boolean(u.teamTowerBoss),
      tournamentBoss: Boolean(u.tournamentBoss),
      totalDmgDealt: Number(u.state?._totalDmgDealt || 0),
      bossImageFile: u.bossImageFile || null,
      isEvolved: Boolean(u.isEvolved || u.pet?.is_evolved),
      isHonNguyen: Boolean(u.isHonNguyen),
      suppressFuyumiSupreme: Boolean(u.suppressFuyumiSupreme || u.pet?.suppress_fuyumi_supreme),
      tierRank: Number(u.tierRank ?? getTierRank(u)),
      genesisSkill: u.genesisSkill || getGenesisSkillMeta(u) || null,
      ultimateDef: u.ultimateDef || null,
      petHaxName: u.petHaxName || u.pet?.hax_skill || null,
      petHaxDesc: u.petHaxDesc || u.pet?.hax_description || null,
      phapTuong: u.phapTuong || u.pet?.phap_tuong || null,
      phapTuongEffects: u.phapTuongEffects || null,
      reviveUsed: Boolean(u.state?.reviveUsed),
      cheatDeathUsed: Boolean(u.state?.cheatDeathUsed),
      pendingLethalCheck: Boolean(u.state?._pendingLethalCheck),
    })),
    leaderDomainA: leaderDomA
      ? {
          domain_id: leaderDomA.domain_id,
          name: leaderDomA.name,
          element: leaderDomA.element,
          sense: leaderA.domainLoadout?.sense || null,
          realm: leaderA.domainLoadout?.realm || null,
          finalEnergy: domainState.attacker.energy,
          maxEnergy: domainState.attacker.maxEnergy,
          indestructible: domainState.attacker.indestructible,
          daoApUsed: domainState.attacker.daoApUsed,
        }
      : null,
    leaderDomainB: leaderDomB
      ? {
          domain_id: leaderDomB.domain_id,
          name: leaderDomB.name,
          element: leaderDomB.element,
          sense: leaderB.domainLoadout?.sense || null,
          realm: leaderB.domainLoadout?.realm || null,
          finalEnergy: domainState.defender.energy,
          maxEnergy: domainState.defender.maxEnergy,
          indestructible: domainState.defender.indestructible,
          daoApUsed: domainState.defender.daoApUsed,
        }
      : null,
    highlights: highlights.slice(0, 8),
    imageUrl: `${PUBLIC_BASE_URL}/api/vein/battle/${battleId}.webp`,
    summaryLine: [
      `${em('su_crossed_swords')} **${opts.contextTitle || opts.veinLabel || 'CHIẾN BÁO TỔ ĐỘI'}** (${turnCount} Hiệp)`,
      `• **Kết Quả:** ${winnerSide === 'A' ? `${em('su_winner_trophy')} **${winText}**` : `${em('su_shield_def')} **${loseText}**`}`,
      synergySummaryA ? `• **Cộng Hưởng Đội Hình:** ${synergySummaryA}` : '',
      leaderDomA || leaderDomB
        ? `• **Linh Vực Đội Trưởng:** ${leaderDomA ? `${domainElementEmoji(leaderDomA.element)} ${leaderDomA.name}` : 'Không'} vs ${leaderDomB ? `${domainElementEmoji(leaderDomB.element)} ${leaderDomB.name}` : 'Không'}`
        : '',
    ].filter(Boolean).join('\n'),
  };

  if (opts.saveBattleLog !== false) {
    cacheTeamBattle(battleId, result);
    void saveBattleLogRecord({
      battleId,
      battleKind: 'team',
      participantIds: [...new Set([...teamA, ...teamB].map((u) => u.ownerUserId || u.id).filter(Boolean))],
      payload: result,
      nowMs: nowCreatedMs,
      ttlMs: logTtlMs,
    });
  }
  return result;
}

export async function renderSingleTeamBattleTurnOnDemand(battleId, rawTurn) {
  const cleanId = String(battleId || '').trim();
  const r = await loadTeamBattleReport(cleanId);
  if (!r) return null;

  const snaps = Array.isArray(r.turnSnapshots) && r.turnSnapshots.length > 0
    ? r.turnSnapshots
    : [{ turn: Number(r.turnCount || 1), isFinal: true, teamAHp: (r.teamA || []).map((u) => u.currentHp), teamBHp: (r.teamB || []).map((u) => u.currentHp) }];

  const targetTurn = Math.max(0, Math.min(Number(r.turnCount || 1), Number(rawTurn) || 0));
  const cacheKey = `vein-turn:${targetTurn}`;
  const hit = getCachedTurnBuffer(cleanId, cacheKey);
  if (hit) return hit;

  const snap = snaps.find((s) => Number(s.turn) === targetTurn) || snaps[snaps.length - 1];
  const frameObj = {
    turn: Number(snap.turn || 0),
    totalTurns: Number(r.turnCount || 1),
    isFinal: Boolean(snap.isFinal) || Number(snap.turn) >= Number(r.turnCount || 1),
    teamAHp: snap.teamAHp,
    teamBHp: snap.teamBHp,
    domainAEnergy: snap.domainAEnergy,
    domainBEnergy: snap.domainBEnergy,
  };
  const buf = await withCanvasRenderSlot(`vein:${cleanId}:${cacheKey}`, () => renderTeamBattleCard(r, {
    format: 'webp',
    renderTarget: 'team_battle_turn',
    frame: frameObj,
  }));
  if (buf) {
    const remTtlMs = r.expiresAtMs ? Math.max(60_000, Number(r.expiresAtMs) - Date.now()) : BATTLE_LOG_TTL_MS;
    setCachedTurnBuffer(cleanId, cacheKey, buf, remTtlMs);
  }
  return buf;
}

export async function renderAllTeamBattleTurnsOnDemand(battleId) {
  const cleanId = String(battleId || '').trim();
  const r = await loadTeamBattleReport(cleanId);
  if (!r) return { success: false, found: false, rendered_count: 0, urls: [] };

  const snaps = Array.isArray(r.turnSnapshots) && r.turnSnapshots.length > 0
    ? r.turnSnapshots
    : [{ turn: Number(r.turnCount || 1), isFinal: true }];

  const urls = [];
  for (const snap of snaps) {
    const t = Number(snap.turn || 0);
    await renderSingleTeamBattleTurnOnDemand(cleanId, t);
    urls.push(`/api/vein/battle/${encodeURIComponent(cleanId)}/turn/${t}.webp`);
  }
  return {
    success: true,
    found: true,
    battle_id: cleanId,
    rendered_count: urls.length,
    total_turns: Number(r.turnCount || 1),
    urls,
  };
}

export async function getTeamBattleLogPayload({ battleId, userId } = {}) {
  const cleanId = battleId && !/^\{/.test(String(battleId)) ? String(battleId).trim() : null;
  let r = cleanId ? getCachedTeamBattle(cleanId) : null;
  if (!r) {
    r = await loadBattleLogRecord({ battleId: cleanId, userId, battleKind: 'team' });
  }

  if (!r) {
    return {
      success: true,
      found: false,
      battleId: null,
      webLogUrl: `${PUBLIC_BASE_URL}/api/vein/battle/expired/view`,
      title: `${em('su_wiki_scroll')} NHẬT KÝ CHIẾN BÁO LINH MẠCH`,
      description: 'Nhật ký trận Linh Mạch này đã quá hạn lưu trữ (tối đa 6 giờ) hoặc không tồn tại. Hãy mở trận `/linhmach` mới để xem chi tiết!',
      footer: '',
    };
  }

  return {
    success: true,
    found: true,
    battleId: r.battleId,
    webLogUrl: r.webLogUrl,
    title: `${em('su_wiki_scroll')} NHẬT KÝ CHIẾN BÁO • ${r.contextTitle || r.veinLabel}`,
    description: r.fullBattleLog || r.summaryLine,
    footer: '',
  };
}

function resolveTeamLeaderDomainMeta(leaderDomObj) {
  if (!leaderDomObj) return null;
  const dom = leaderDomObj.domain_id ? (DOMAIN_BY_ID[leaderDomObj.domain_id] || leaderDomObj) : leaderDomObj;
  if (!dom?.name) return null;
  const rawSense = leaderDomObj.sense;
  const sense = rawSense?.sense_id ? (DIVINE_SENSE_BY_ID[rawSense.sense_id] || rawSense) : rawSense;
  const rawRealm = leaderDomObj.realm;
  const realm = rawRealm?.realm_id ? (DIVINE_REALM_BY_ID[rawRealm.realm_id] || rawRealm) : rawRealm;
  const maxEnergy = Number(leaderDomObj.maxEnergy || dom.base_energy || 0);
  const lm = (leaderDomObj.indestructible || maxEnergy >= 999)
    ? '∞ Linh Mạch'
    : `${maxEnergy} Linh Mạch`;
  return {
    iconTag: domainEmoji(dom.domain_id, em('su_realm_star')),
    name: dom.name,
    elementTag: domainElementEmoji(dom.element, em('su_realm_star')),
    element: dom.element || '',
    energyLabel: lm,
    buffDesc: dom.buff_desc || '',
    debuffDesc: dom.debuff_desc || '',
    daoApLabel: dom.dao_ap?.label || '',
    sense: sense?.name ? { iconTag: senseEmoji(sense.sense_id, em('su_sparkle')), name: sense.name, desc: sense.desc || '' } : null,
    realm: realm?.name ? { iconTag: realmEmojiById(realm.realm_id, em('su_arena')), name: realm.name, desc: realm.desc || '' } : null,
  };
}

function buildTeamStructuredUnits(units = [], leaderDomObj = null) {
  const leaderDomain = resolveTeamLeaderDomainMeta(leaderDomObj);
  return (units || []).map((u, idx) => {
    const p = u.pet || {};
    const catPet = p.pet_type ? PET_BY_TYPE[p.pet_type] : null;
    const isHn = Boolean(p.is_hon_nguyen || p.hon_nguyen_at || u.isHonNguyen || u.is_hon_nguyen || u.hon_nguyen_at);
    const isPlainBoss = Boolean(u.isBoss && !u.teamTowerBoss && !u.tournamentBoss);
    const resolvedGenesis = u.genesisSkill || (isHn ? getGenesisSkillMeta({ ...u, petType: p.pet_type, isHonNguyen: true }) : null);
    const resolvedPhapTuong = buildStructuredPhapTuongForWeb(
      u.phapTuong || u.phap_tuong || p.phap_tuong || null,
      u.phapTuongEffects || null,
      p.element || catPet?.element || 'Thổ',
      { ...(catPet || {}), ...p, is_hon_nguyen: isHn },
      isPlainBoss,
    );
    return {
      roleBadge: (u.isBoss || u.teamTowerBoss || u.tournamentBoss) ? 'BOSS' : (idx === 0 ? `${uiEm('ui_crown_king')} Đội Trưởng` : `Thành Viên #${idx + 1}`),
      playerName: u.name || 'Tu Sĩ',
      petIconTag: petEmoji(p.pet_type, em('su_pet_paw'), {
        isEvolved: Boolean(p.is_evolved || u.isEvolved || u.is_evolved),
        isHonNguyen: isHn,
      }),
      petName: p.pet_name || catPet?.pet_name || 'Linh Thú',
      isHonNguyen: isHn,
      tierRank: Number(u.tierRank ?? getTierRank(u)),
      genesisSkill: resolvedGenesis,
      phapTuong: resolvedPhapTuong,
      setBonus: u.setBonus || null,
      metaLine: `${p.rarity || catPet?.rarity || 'Phàm Phẩm'} • Hệ ${p.element || catPet?.element || 'Thổ'} • Lv.${p.level || 1} • ${p.star || 1} Sao`,
      stats: { atk: u.atk || 0, def: u.def || 0, spd: u.spd || 0, hp: u.maxHp || 0 },
      fatiguePct: Number(u.fatiguePenaltyPct || 0),
      petHax: (() => {
        const isSuppressedFuyumi = p.pet_type === 'cuu_vi_hong_ho' && Boolean(u.suppressFuyumiSupreme || p.suppress_fuyumi_supreme);
        if (isSuppressedFuyumi) {
          const name = u.petHaxName || p.hax_skill || (p.is_evolved ? 'Hồng Hồ Phong Ấn (Chân Thần Ảo)' : 'Hồng Hồ Phong Ấn (Tới Ải 25)');
          const desc = u.petHaxDesc || p.hax_description || 'Phong ấn Chí Tôn tạm thời trong Giải Đấu: +22% Xuyên DEF, +16% Xuyên Khiên, +12% Hút Máu, +10% Giảm ST, +4% Đốt.';
          return { name, desc };
        }
        const name = u.petHaxName || p.hax_skill || catPet?.hax_skill || '';
        const desc = u.petHaxDesc || p.hax_description || catPet?.hax_description || '';
        return name ? { name, desc } : null;
      })(),
      ultimate: (() => {
        const isSuppressedFuyumi = p.pet_type === 'cuu_vi_hong_ho' && Boolean(u.suppressFuyumiSupreme || p.suppress_fuyumi_supreme);
        const isFuyumiFox = p.pet_type === 'cuu_vi_hong_ho' && !isSuppressedFuyumi;
        const rawUDef = u.ultimateDef
          || (isFuyumiFox ? FUYUMI_SUPREME_EVOLUTION.ultimate : null)
          || (!isSuppressedFuyumi && p.is_evolved ? ALL_PET_EVOLUTIONS[p.pet_type]?.ultimate : null);
        const uDef = !u.ultimateDef && (p.is_hon_nguyen || u.isHonNguyen) && rawUDef
          ? upgradeHonNguyenUltimateDef(rawUDef)
          : rawUDef;
        return uDef && (p.is_evolved || isFuyumiFox || u.state?.ultimate?.enabled)
          ? {
              name: uDef.name,
              desc: uDef.desc || '',
              triggerCount: Number(u.ultCount || 0),
            }
          : null;
      })(),
      showDomain: idx === 0,
      domain: idx === 0 ? leaderDomain : null,
      equipment: isPlainBoss
        ? []
        : [
            mapEquipmentItemForWeb(u.equipment?.weapon, 'Vũ Khí', em('su_crossed_swords')),
            mapEquipmentItemForWeb(u.equipment?.gem, 'Bảo Ngọc', em('su_linhthach')),
            mapEquipmentItemForWeb(u.equipment?.soul, 'Chiến Hồn', em('su_sparkle')),
          ],
    };
  });
}

export async function renderTeamBattleLogHtml(battleId) {
  const cleanId = String(battleId || '').trim();
  const r = await loadTeamBattleReport(cleanId);
  if (!r) {
    return {
      found: false,
      html: renderExpiredBattleLogHtml(cleanId, true),
    };
  }

  const snaps = Array.isArray(r.turnSnapshots) && r.turnSnapshots.length > 0
    ? r.turnSnapshots
    : [{
        turn: Number(r.turnCount || 1),
        isFinal: true,
        teamAHp: (r.teamA || []).map((u) => u.currentHp),
        teamBHp: (r.teamB || []).map((u) => u.currentHp),
        hpBars: [
          ...(r.teamA || []).map((u) => ({ side: 'A', label: u.name, hp: u.currentHp, prevHp: u.maxHp, maxHp: u.maxHp, shield: 0 })),
          ...(r.teamB || []).map((u) => ({ side: 'B', label: u.name, hp: u.currentHp, prevHp: u.maxHp, maxHp: u.maxHp, shield: 0 })),
        ],
        events: (r.untruncatedLogLines || []).slice(0, 20),
      }];

  const headerEndIdx = (r.untruncatedLogLines || []).findIndex((l) => l.startsWith('**2.'));
  const rosterHtmlLines = headerEndIdx > 0 ? r.untruncatedLogLines.slice(0, headerEndIdx) : [];
  const rosterStructured = {
    leftTitle: r.leftTitle || `Phe Khiêu Chiến (${(r.teamA || []).length} người)`,
    rightTitle: r.rightTitle || (r.teamB?.[0]?.isBoss ? 'Phe Phòng Thủ (BOSS Linh Mạch)' : `Phe Phòng Thủ (${(r.teamB || []).length} người)`),
    leftUnits: buildTeamStructuredUnits(r.teamA, r.leaderDomainA),
    rightUnits: buildTeamStructuredUnits(r.teamB, r.leaderDomainB),
    openingEvents: (r.highlights || []).slice(0, 6).map((h) => `• ${em('su_thunder_hax')} ${h}`),
  };
  const winnerSummaryHtml = stripDiscordTagsToHtml(
    r.winnerSide === 'A'
      ? `${em('su_winner_trophy')} **${r.winText || 'ĐỘI KHIÊU CHIẾN CHIẾM MỎ THÀNH CÔNG'}** sau **${r.turnCount} hiệp**!`
      : `${em('su_shield_def')} **${r.loseText || 'PHE PHÒNG THỦ GIỮ VỮNG LINH MẠCH'}** sau **${r.turnCount} hiệp**!`,
  );

  const html = renderInteractiveBattleLogPage({
    battleId: cleanId,
    title: r.contextTitle || r.veinLabel || 'Chiến Báo Linh Mạch',
    subtitle: `${r.mode || 'Tổ Đội'} • ${(r.teamA || []).map((u) => u.name).join(', ')} vs ${(r.teamB || []).map((u) => u.name).join(', ')}${r.synergySummaryA ? ` • ${r.synergySummaryA}` : ''}`,
    totalTurns: r.turnCount || 1,
    createdAtMs: r.createdAtMs || null,
    expiresAtMs: r.expiresAtMs || ((r.createdAtMs || Date.now()) + BATTLE_LOG_TTL_MS),
    renderAllUrl: `/api/vein/battle/${encodeURIComponent(cleanId)}/render-all`,
    turnImageTemplate: `/api/vein/battle/${encodeURIComponent(cleanId)}/turn/{turn}.webp`,
    snapshots: snaps,
    rosterHtmlLines,
    rosterStructured,
    winnerSummaryHtml,
    themeAccent: '#f59e0b',
  });

  return { found: true, html };
}
