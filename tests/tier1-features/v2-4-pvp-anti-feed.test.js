import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  applyBattleLinhThachReward,
  __setSupabaseMockForBattle,
  BATTLE_LOSS_LT,
  BATTLE_WIN_LT_MIN,
  BATTLE_WIN_LT_MAX,
  PVP_DAILY_LT_LIMIT,
  PVP_PER_TARGET_DAILY_LIMIT,
  PVP_DEF_PER_ATTACKER_DAILY_LIMIT,
  PVP_DEF_DAILY_WIN_LIMIT,
  PVP_ATK_MIN_TARGET_POWER_RATIO,
  PVP_DEF_MIN_ATTACKER_POWER_RATIO,
} from '../../src/services/battleEngine/battleService.js';
import {
  trackQuestActivity,
  __setSupabaseMockForQuest,
} from '../../src/services/questService.js';

function createInMemoryBattleDb(initialBalances = {}, initialQuests = {}) {
  const balances = new Map(Object.entries(initialBalances));
  const quests = new Map(
    Object.entries(initialQuests).map(([k, v]) => [k, structuredClone(v)]),
  );

  const mockSupabase = {
    from(table) {
      if (table !== 'user_quests') {
        throw new Error(`Unexpected table in mock: ${table}`);
      }
      return {
        select() {
          return {
            eq(col, val) {
              assert.equal(col, 'user_id');
              return {
                async maybeSingle() {
                  const row = quests.get(String(val)) || null;
                  return { data: row ? structuredClone(row) : null, error: null };
                },
              };
            },
          };
        },
        async upsert(payload) {
          const uid = String(payload.user_id);
          const prev = quests.get(uid) || { user_id: uid };
          quests.set(uid, structuredClone({ ...prev, ...payload }));
          return { data: null, error: null };
        },
      };
    },
  };

  const deps = {
    ensureUserFn: async (uid) => {
      const id = String(uid);
      if (!balances.has(id)) balances.set(id, 0);
      return { user: { user_id: id, linh_thach: balances.get(id) } };
    },
    applyLtBonusFn: async (_uid, baseLt) => ({
      finalLt: Math.round(Number(baseLt) * 1.28),
      bonusPct: 28,
    }),
    adjustLtFn: async (uid, delta) => {
      const id = String(uid);
      const cur = Math.max(0, Math.trunc(Number(balances.get(id) ?? 0)));
      const d = Math.trunc(Number(delta) || 0);
      if (d < 0 && cur < Math.abs(d)) {
        return { ok: false, error: 'INSUFFICIENT_LT', newBalance: cur };
      }
      const next = Math.max(0, cur + d);
      balances.set(id, next);
      return { ok: true, newBalance: next };
    },
  };

  return { mockSupabase, deps, balances, quests };
}

describe('PvP Anti-Clone Silent Hotfix', () => {
  const DAY1 = new Date('2026-12-07T08:00:00.000Z'); // 2026-12-07 15:00 UTC+7
  const DAY2 = new Date('2026-12-08T08:00:00.000Z'); // 2026-12-08 15:00 UTC+7
  const CLONE_ID = '1027878267325272155';
  const MAIN_ID = '941676836142874694';

  afterEach(() => {
    __setSupabaseMockForBattle(undefined);
    __setSupabaseMockForQuest(undefined);
  });

  it('blocks screenshot suicide-clone exploit: weak clone loses -5 LT and main receives +0 LT', async () => {
    const db = createInMemoryBattleDb({ [CLONE_ID]: 500, [MAIN_ID]: 4500 });
    __setSupabaseMockForBattle(db.mockSupabase);

    const res = await applyBattleLinhThachReward({
      mode: 'pvp',
      attackerId: CLONE_ID,
      defenderId: MAIN_ID,
      attackerWon: false,
      attackerPower: 3600,
      defenderPower: 52000,
      now: DAY1,
      _deps: db.deps,
    });

    assert.equal(res.applied, true);
    assert.equal(res.delta, -BATTLE_LOSS_LT);
    assert.equal(res.defender_delta, 0);
    assert.equal(db.balances.get(CLONE_ID), 495);
    assert.equal(db.balances.get(MAIN_ID), 4500);
    assert.match(res.reward_summary, /Bên Công \*\*-5 LT\*\* • Bên Thủ \*\*\+0 LT\*\*/);
    assert.match(res.reward_summary, new RegExp(`\\(1/${PVP_DAILY_LT_LIMIT} trận hôm nay\\)`));
  });

  it('prevents out-of-thin-air minting when broke attacker (0 LT) loses to defender', async () => {
    const db = createInMemoryBattleDb({ [CLONE_ID]: 0, [MAIN_ID]: 1000 });
    __setSupabaseMockForBattle(db.mockSupabase);

    const res = await applyBattleLinhThachReward({
      mode: 'pvp',
      attackerId: CLONE_ID,
      defenderId: MAIN_ID,
      attackerWon: false,
      attackerPower: 40000,
      defenderPower: 40000,
      now: DAY1,
      _deps: db.deps,
    });

    assert.equal(res.applied, true);
    assert.equal(res.delta, 0);
    assert.equal(res.defender_delta, 0);
    assert.equal(db.balances.get(CLONE_ID), 0);
    assert.equal(db.balances.get(MAIN_ID), 1000);
  });

  it('caps fair defense win to confiscated LT (max +5, zero buff inflation), 1/attacker/day and 5 total/day', async () => {
    const attackers = [
      '100000000000000001',
      '100000000000000002',
      '100000000000000003',
      '100000000000000004',
      '100000000000000005',
      '100000000000000006',
    ];
    const initBal = { [MAIN_ID]: 1000 };
    for (const id of attackers) initBal[id] = 100;
    const db = createInMemoryBattleDb(initBal);
    __setSupabaseMockForBattle(db.mockSupabase);

    // 1st fair loss by attacker[0] (>= 65% power): -5 attacker, +5 defender (exact transfer, no 1.28x buff)
    const r1 = await applyBattleLinhThachReward({
      mode: 'pvp',
      attackerId: attackers[0],
      defenderId: MAIN_ID,
      attackerWon: false,
      attackerPower: Math.ceil(40000 * PVP_DEF_MIN_ATTACKER_POWER_RATIO),
      defenderPower: 40000,
      now: DAY1,
      _deps: db.deps,
    });
    assert.equal(r1.delta, -5);
    assert.equal(r1.defender_delta, 5);
    assert.equal(db.balances.get(MAIN_ID), 1005);

    // 2nd loss by SAME attacker[0] on same day: attacker -5, defender +0 (per-attacker defense cap = 1)
    assert.equal(PVP_DEF_PER_ATTACKER_DAILY_LIMIT, 1);
    const r1Repeat = await applyBattleLinhThachReward({
      mode: 'pvp',
      attackerId: attackers[0],
      defenderId: MAIN_ID,
      attackerWon: false,
      attackerPower: 40000,
      defenderPower: 40000,
      now: DAY1,
      _deps: db.deps,
    });
    assert.equal(r1Repeat.delta, -5);
    assert.equal(r1Repeat.defender_delta, 0);
    assert.equal(db.balances.get(MAIN_ID), 1005);

    // 4 more distinct fair attackers (total defense wins reaches 5/5)
    for (let i = 1; i <= 4; i += 1) {
      const r = await applyBattleLinhThachReward({
        mode: 'pvp',
        attackerId: attackers[i],
        defenderId: MAIN_ID,
        attackerWon: false,
        attackerPower: 40000,
        defenderPower: 40000,
        now: DAY1,
        _deps: db.deps,
      });
      assert.equal(r.delta, -5);
      assert.equal(r.defender_delta, 5);
    }
    assert.equal(db.balances.get(MAIN_ID), 1000 + PVP_DEF_DAILY_WIN_LIMIT * 5);

    // 6th distinct attacker on same day: defender capped at 5/day -> +0 LT
    const r6 = await applyBattleLinhThachReward({
      mode: 'pvp',
      attackerId: attackers[5],
      defenderId: MAIN_ID,
      attackerWon: false,
      attackerPower: 40000,
      defenderPower: 40000,
      now: DAY1,
      _deps: db.deps,
    });
    assert.equal(r6.delta, -5);
    assert.equal(r6.defender_delta, 0);
    assert.equal(db.balances.get(MAIN_ID), 1025);
  });

  it('blocks reverse punchbag farming (main -> weak clone <40% power) and enforces 2/target/day cap with UTC+7 reset', async () => {
    const db = createInMemoryBattleDb({ [MAIN_ID]: 1000, [CLONE_ID]: 100 });
    __setSupabaseMockForBattle(db.mockSupabase);

    // Extreme power mismatch: main (52,000) beats naked clone (3,600 < 40%) -> 0 LT, slot NOT consumed
    const bully = await applyBattleLinhThachReward({
      mode: 'pvp',
      attackerId: MAIN_ID,
      defenderId: CLONE_ID,
      attackerWon: true,
      attackerPower: 52000,
      defenderPower: 3600,
      now: DAY1,
      _deps: db.deps,
    });
    assert.equal(bully.applied, false);
    assert.equal(bully.delta, 0);
    assert.equal(bully.defender_delta, 0);
    assert.equal(bully.used_today, 0);
    assert.equal(db.balances.get(MAIN_ID), 1000);
    assert.match(bully.reward_summary, /chênh lệch thực lực quá lớn/);

    // Comparable opponent (>= 40% power): 1st and 2nd wins grant normal buffed LT
    const fairTargetPower = Math.ceil(52000 * PVP_ATK_MIN_TARGET_POWER_RATIO);
    const minBuffed = Math.round(BATTLE_WIN_LT_MIN * 1.28);
    const maxBuffed = Math.round(BATTLE_WIN_LT_MAX * 1.28);

    const w1 = await applyBattleLinhThachReward({
      mode: 'pvp',
      attackerId: MAIN_ID,
      defenderId: CLONE_ID,
      attackerWon: true,
      attackerPower: 52000,
      defenderPower: fairTargetPower,
      now: DAY1,
      _deps: db.deps,
    });
    assert.equal(w1.applied, true);
    assert.ok(w1.delta >= minBuffed && w1.delta <= maxBuffed);
    assert.equal(w1.defender_delta, 0);
    assert.equal(w1.used_today, 1);

    const w2 = await applyBattleLinhThachReward({
      mode: 'pvp',
      attackerId: MAIN_ID,
      defenderId: CLONE_ID,
      attackerWon: true,
      attackerPower: 52000,
      defenderPower: fairTargetPower,
      now: DAY1,
      _deps: db.deps,
    });
    assert.equal(w2.applied, true);
    assert.ok(w2.delta >= minBuffed && w2.delta <= maxBuffed);
    assert.equal(w2.used_today, 2);

    // 3rd match against same opponent on DAY1 -> capped at 2/target/day (0 LT, slot remains 2)
    const balAfter2 = db.balances.get(MAIN_ID);
    const w3 = await applyBattleLinhThachReward({
      mode: 'pvp',
      attackerId: MAIN_ID,
      defenderId: CLONE_ID,
      attackerWon: true,
      attackerPower: 52000,
      defenderPower: fairTargetPower,
      now: DAY1,
      _deps: db.deps,
    });
    assert.equal(w3.applied, false);
    assert.equal(w3.delta, 0);
    assert.equal(w3.used_today, 2);
    assert.equal(db.balances.get(MAIN_ID), balAfter2);
    assert.match(w3.reward_summary, new RegExp(`${PVP_PER_TARGET_DAILY_LIMIT}/${PVP_PER_TARGET_DAILY_LIMIT}`));

    // Next day UTC+7 resets per-target cap cleanly
    const wNextDay = await applyBattleLinhThachReward({
      mode: 'pvp',
      attackerId: MAIN_ID,
      defenderId: CLONE_ID,
      attackerWon: true,
      attackerPower: 52000,
      defenderPower: fairTargetPower,
      now: DAY2,
      _deps: db.deps,
    });
    assert.equal(wNextDay.applied, true);
    assert.ok(wNextDay.delta >= minBuffed && wNextDay.delta <= maxBuffed);
    assert.equal(wNextDay.used_today, 1);
  });

  it('preserves daily_progress._pvp_guard across questService.trackQuestActivity even on quest_date rollover', async () => {
    // Seed attacker with YESTERDAY quest_date so trackQuestActivity rolls quest_date -> 2026-12-07
    const db = createInMemoryBattleDb(
      { [MAIN_ID]: 1000, [CLONE_ID]: 100 },
      {
        [MAIN_ID]: {
          user_id: MAIN_ID,
          quest_date: '2026-12-06',
          daily_progress: { farm: 3, _tower_claims: { f500: true } },
        },
      },
    );
    __setSupabaseMockForBattle(db.mockSupabase);
    __setSupabaseMockForQuest(db.mockSupabase);

    // Match 1 writes _pvp_guard for 2026-12-07
    const w1 = await applyBattleLinhThachReward({
      mode: 'pvp',
      attackerId: MAIN_ID,
      defenderId: CLONE_ID,
      attackerWon: true,
      attackerPower: 40000,
      defenderPower: 35000,
      now: DAY1,
      _deps: db.deps,
    });
    assert.equal(w1.applied, true);

    // trackQuestActivity runs right after battle (rolling quest_date from 2026-12-06 -> 2026-12-07)
    const qRes = await trackQuestActivity(MAIN_ID, { battleDelta: 1, winDelta: 1, now: DAY1 });
    assert.ok(qRes);

    const savedRow = db.quests.get(MAIN_ID);
    assert.equal(savedRow.quest_date, '2026-12-07');
    assert.equal(savedRow.daily_progress._pvp_guard?.date, '2026-12-07');
    assert.equal(savedRow.daily_progress._pvp_guard?.atk_targets?.[CLONE_ID], 1);
    assert.deepEqual(savedRow.daily_progress._tower_claims, { f500: true });

    // Match 2 + trackQuestActivity -> count becomes 2
    const w2 = await applyBattleLinhThachReward({
      mode: 'pvp',
      attackerId: MAIN_ID,
      defenderId: CLONE_ID,
      attackerWon: true,
      attackerPower: 40000,
      defenderPower: 35000,
      now: DAY1,
      _deps: db.deps,
    });
    assert.equal(w2.applied, true);
    await trackQuestActivity(MAIN_ID, { battleDelta: 1, winDelta: 1, now: DAY1 });

    // Match 3 must STILL be blocked by the preserved _pvp_guard!
    const w3 = await applyBattleLinhThachReward({
      mode: 'pvp',
      attackerId: MAIN_ID,
      defenderId: CLONE_ID,
      attackerWon: true,
      attackerPower: 40000,
      defenderPower: 35000,
      now: DAY1,
      _deps: db.deps,
    });
    assert.equal(w3.applied, false);
    assert.equal(w3.delta, 0);
  });
});
