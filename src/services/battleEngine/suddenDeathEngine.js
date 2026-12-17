/**
 * src/services/battleEngine/suddenDeathEngine.js
 * Cơ chế Thiên Kiếp Suy Kiệt (Sudden Death — SuMi Ver 2.8):
 * - Kích hoạt ở Cuối Hiệp (End of Turn) từ Hiệp 51 trở đi (`turn >= 51`).
 * - Mỗi hiệp:
 *   1. Thiêu đốt thẳng trước: 10% initialMaxHp (5% đánh thẳng HP + 5% ưu tiên trừ Khiên, tràn vào HP).
 *      PvE Boss nhận một nửa tốc độ: 5% initialMaxHp (2.5% HP + 2.5% Khiên trước).
 *   2. Cắt trần MaxHP tuyệt đối theo initialMaxHp (`step = turn - 50`):
 *      - Đấu thủ thường: H51=90% .. H59=10%, H60 giữ sàn 1% initialMaxHp (sống sót nếu còn khiên dày).
 *      - PvE Boss: H51=95% .. H60=50% initialMaxHp (tối thiểu 1%).
 * - Bỏ qua thuần túy mọi giảm ST, khiên đặc thù, kháng DoT/Chuẩn, Bất Tử và KHÔNG kích Hồi Sinh / Cheat-Death.
 * - Tuyệt đối không dùng Unicode pictograph Windows.
 */

import { getEffectiveCombatSpd } from './haxEngine.js';

export const SUDDEN_DEATH_START_TURN = 51;
export const SUDDEN_DEATH_STANDARD_RATE = 0.10;
export const SUDDEN_DEATH_BOSS_RATE = 0.05;
export const SUDDEN_DEATH_MIN_CEILING_PCT = 0.01;

const BOSS_MODES = new Set(['tower', 'dungeon', '3vBoss', 'sea_boss']);

export function isSuddenDeathBossUnit(u, side = u?.side || 'A', opts = {}) {
  if (!u) return false;
  if (u.isBoss || u.teamTowerBoss || u.tournamentBoss) return true;
  const mode = String(opts?.mode || '').trim();
  const isSideB = side === 'B' || side === 'defender';
  return isSideB && BOSS_MODES.has(mode);
}

function buildSideSnapshot(units = []) {
  const list = (Array.isArray(units) ? units : [units]).filter(Boolean);
  const living = list.filter((u) => Number(u.currentHp || 0) > 0);
  const baseMaxSum = Math.max(
    1,
    list.reduce((sum, u) => sum + Math.max(1, Number(u.initialMaxHp || u.maxHp || 1)), 0),
  );
  const preHpSum = living.reduce((sum, u) => sum + Math.max(0, Number(u.currentHp || 0)), 0);
  const preShieldSum = living.reduce((sum, u) => sum + Math.max(0, Number(u.shield || 0)), 0);
  const totalDmgDealt = list.reduce(
    (sum, u) => sum + Math.max(0, Number(u.state?._totalDmgDealt || u.totalDmgDealt || u.state?.ultimate?.dmgDealt || 0)),
    0,
  );
  const spdPool = living.length > 0 ? living : list;
  const maxSpd = spdPool.reduce(
    (best, u) => Math.max(best, Number(getEffectiveCombatSpd(u) || u.spd || 0)),
    0,
  );
  return {
    preHpSum,
    preShieldSum,
    baseMaxSum,
    preHpPct: preHpSum / baseMaxSum,
    preShieldPct: preShieldSum / baseMaxSum,
    totalDmgDealt,
    maxSpd,
  };
}

function normalizeTieSnapshot(raw, units) {
  if (!raw) return buildSideSnapshot(units);
  const fallback = buildSideSnapshot(units);
  const base = Math.max(1, Number(raw.baseMaxSum ?? raw.initialMaxHp ?? fallback.baseMaxSum ?? 1));
  const preHpPct = raw.preHpPct !== undefined
    ? Number(raw.preHpPct)
    : (raw.preHp !== undefined ? Number(raw.preHp) / base : fallback.preHpPct);
  const preShieldPct = raw.preShieldPct !== undefined
    ? Number(raw.preShieldPct)
    : (raw.preShield !== undefined ? Number(raw.preShield) / base : fallback.preShieldPct);
  const totalDmgDealt = raw.totalDmgDealt !== undefined ? Number(raw.totalDmgDealt) : fallback.totalDmgDealt;
  const maxSpd = raw.maxSpd !== undefined ? Number(raw.maxSpd) : fallback.maxSpd;
  return {
    preHpPct,
    preShieldPct,
    totalDmgDealt,
    maxSpd,
  };
}

export function resolveSuddenDeathMutualWipeWinner(sideA, sideB, preSnapshot = null, opts = {}) {
  if (opts?.defenderWinsOnTimeout === true) return 'B';
  const unitsA = (Array.isArray(sideA) ? sideA : [sideA]).filter(Boolean);
  const unitsB = (Array.isArray(sideB) ? sideB : [sideB]).filter(Boolean);
  const snapA = normalizeTieSnapshot(preSnapshot?.A || preSnapshot?.sideA, unitsA);
  const snapB = normalizeTieSnapshot(preSnapshot?.B || preSnapshot?.sideB, unitsB);

  if (Math.abs(snapA.preHpPct - snapB.preHpPct) > 1e-12) {
    return snapA.preHpPct > snapB.preHpPct ? 'A' : 'B';
  }
  if (Math.abs(snapA.preShieldPct - snapB.preShieldPct) > 1e-12) {
    return snapA.preShieldPct > snapB.preShieldPct ? 'A' : 'B';
  }
  if (snapA.totalDmgDealt !== snapB.totalDmgDealt) {
    return snapA.totalDmgDealt > snapB.totalDmgDealt ? 'A' : 'B';
  }
  if (snapA.maxSpd !== snapB.maxSpd) {
    return snapA.maxSpd > snapB.maxSpd ? 'A' : 'B';
  }
  return 'A';
}

export function applySuddenDeathTurnEnd(sideA, sideB, turnNumber, opts = {}) {
  const unitsA = (Array.isArray(sideA) ? sideA : [sideA]).filter(Boolean);
  const unitsB = (Array.isArray(sideB) ? sideB : [sideB]).filter(Boolean);
  const aliveA = unitsA.some((u) => Number(u.currentHp || 0) > 0);
  const aliveB = unitsB.some((u) => Number(u.currentHp || 0) > 0);

  if (opts?.suddenDeathEnabled === false) {
    return {
      active: false,
      triggered: false,
      step: 0,
      preSnapshot: null,
      events: [],
      sideAAllDead: !aliveA,
      sideBAllDead: !aliveB,
      mutualWipe: false,
      winnerSide: null,
    };
  }

  const startTurn = Math.max(1, Math.floor(Number(opts?.suddenDeathStartTurn ?? SUDDEN_DEATH_START_TURN)));
  const turn = Math.floor(Number(turnNumber || 0));
  if (turn < startTurn || (unitsA.length > 0 && unitsB.length > 0 && (!aliveA || !aliveB))) {
    return {
      active: false,
      triggered: false,
      step: 0,
      preSnapshot: null,
      events: [],
      sideAAllDead: !aliveA,
      sideBAllDead: !aliveB,
      mutualWipe: false,
      winnerSide: null,
    };
  }

  const step = turn - startTurn + 1;
  const preSnapshot = {
    turn,
    step,
    A: buildSideSnapshot(unitsA),
    B: buildSideSnapshot(unitsB),
  };

  const fastMode = Boolean(opts?.fastMode);
  const events = [];

  for (const [side, units] of [['A', unitsA], ['B', unitsB]]) {
    for (let i = 0; i < units.length; i += 1) {
      const u = units[i];
      const prevHp = Math.max(0, Number(u.currentHp || 0));
      if (prevHp <= 0) continue;

      const isBoss = opts?.symmetricSuddenDeath === true ? false : isSuddenDeathBossUnit(u, side, opts);
      const rate = isBoss ? SUDDEN_DEATH_BOSS_RATE : SUDDEN_DEATH_STANDARD_RATE;
      const baseMax = Math.max(1, Number(u.initialMaxHp || u.maxHp || 1));

      // 1. Burn first: 50% always hits HP, 50% hits Shield first with overflow to HP
      const totalBurn = Math.max(1, Math.floor(baseMax * rate));
      const hpDirect = Math.floor(totalBurn / 2);
      const shieldHalf = totalBurn - hpDirect;
      const curShield = Math.max(0, Number(u.shield || 0));
      const shieldAbsorbed = Math.min(curShield, shieldHalf);
      u.shield = Math.max(0, curShield - shieldAbsorbed);
      const overflow = shieldHalf - shieldAbsorbed;
      const hpBurn = Math.min(prevHp, hpDirect + overflow);
      const afterBurnHp = Math.max(0, prevHp - hpBurn);

      // 2. Absolute MaxHP ceiling cut & clamp (1% sliver floor at step >= 10 for standard units)
      const rawRemainingPct = Math.round((1 - rate * step) * 10000) / 10000;
      const ceilingPct = isBoss
        ? Math.max(SUDDEN_DEATH_MIN_CEILING_PCT, rawRemainingPct)
        : (step >= 10 ? SUDDEN_DEATH_MIN_CEILING_PCT : Math.max(SUDDEN_DEATH_MIN_CEILING_PCT, rawRemainingPct));
      const ceiling = Math.max(1, Math.floor(baseMax * ceilingPct));
      if (u.state) {
        u.state._suddenDeathMaxHpCap = ceiling;
        u.state._pendingLethalCheck = false;
      }
      if (Number(u.maxHp || 0) > ceiling) u.maxHp = ceiling;
      const nextHp = afterBurnHp > u.maxHp ? u.maxHp : afterBurnHp;
      const ceilingTrim = afterBurnHp > u.maxHp ? afterBurnHp - u.maxHp : 0;
      u.currentHp = nextHp;

      if (!fastMode) {
        const petLabel = u.petName || u.pet?.pet_name || u.name || 'Linh Thú';
        events.push({
          side,
          actor: u.id,
          actorName: u.name || petLabel,
          petName: petLabel,
          isBoss,
          rate,
          step,
          turn,
          hpLoss: prevHp - nextHp,
          hpBurn,
          ceilingTrim,
          shieldAbsorbed,
          newHp: nextHp,
          newMaxHp: u.maxHp,
          newShield: u.shield,
          ko: nextHp <= 0,
        });
      }
    }
  }

  const sideAAllDead = !unitsA.some((u) => Number(u.currentHp || 0) > 0);
  const sideBAllDead = !unitsB.some((u) => Number(u.currentHp || 0) > 0);
  const mutualWipe = Boolean(unitsA.length > 0 && unitsB.length > 0 && sideAAllDead && sideBAllDead);
  const winnerSide = mutualWipe
    ? resolveSuddenDeathMutualWipeWinner(unitsA, unitsB, preSnapshot, opts)
    : (sideBAllDead && !sideAAllDead ? 'A' : (sideAAllDead && !sideBAllDead ? 'B' : null));

  return {
    active: true,
    triggered: true,
    step,
    preSnapshot,
    events,
    sideAAllDead,
    sideBAllDead,
    mutualWipe,
    winnerSide,
  };
}
