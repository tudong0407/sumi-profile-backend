import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  absorbDamageWithShield,
  applyPostShieldReflect,
  getDotResistance,
  triggerAttackPhase,
  evaluateTargetDodgePhase,
  triggerTurnStart,
  applyHeal,
  rollControlResist,
} from '../../src/services/battleEngine/haxEngine.js';
import { getElementalAdvantage } from '../../src/services/battleEngine/elementalMatrix.js';
import { compileCombatant, createInitialCombatState } from '../../src/services/battleEngine/statsCompiler.js';
import {
  V17_PET_EVOLUTIONS,
  V17_EQUIP_HAX,
} from '../../src/data/v17ExpansionCatalog.js';
import { V13_PET_HAX, V13_EQUIP_HAX } from '../../src/services/battleEngine/v13HaxRegistry.js';
import { V20_EVOLVED_WEAPON_HAX } from '../../src/data/v20ExpansionCatalog.js';

function makeUnit(overrides = {}) {
  return {
    id: overrides.id || 'u1',
    name: overrides.name || 'Unit',
    petType: overrides.petType || 'hoa_thach_nham_nham',
    element: overrides.element || 'Kim',
    atk: 5000,
    def: 5000,
    spd: 2000,
    maxHp: 50000,
    currentHp: 50000,
    shield: 0,
    critRate: 0.05,
    equipment: {},
    state: createInitialCombatState(),
    _v13CacheList: overrides._v13Hax || [],
    _v13Pet: overrides.petType || 'hoa_thach_nham_nham',
    _v13W: overrides.equipment?.weapon?.item_id || '',
    _v13WEvo: Boolean(overrides.equipment?.weapon?.is_evolved || overrides.equipment?.weapon?.isEvolved),
    _v13G: overrides.equipment?.gem?.item_id || '',
    _v13S: overrides.equipment?.soul?.item_id || '',
    ...overrides,
  };
}

describe('Ver 2.0 Phase 3 — Meta Rebalance (B + DoT-A* + P1 + E2-Hybrid + C1 + R1 + Rong-1)', () => {
  it('1. Hyperbolic DEF (M=2.00, K=10000), finalDef * 7 MaxHP, and Elemental Matrix HonDon 60% DEF pierce', async () => {
    const c = await compileCombatant({
      user_id: 'u1',
      level: 10,
      pet: { pet_type: 'hoa_thach_nham_nham', level: 1, star: 1, base_atk: 100, base_def: 1000, base_spd: 100 },
    });
    assert.equal(c.maxHp, 10 * 100 + c.def * 7);

    const elem = getElementalAdvantage('Hỗn Độn', 'Kim');
    assert.equal(elem.multiplier, 1.20);
    assert.equal(elem.isTrueDamage, false);
    assert.equal(elem.defPiercePct, 0.60);

    const atkUnit = makeUnit({ atk: 10000, def: 1000, critRate: 0 });
    const defUnit = makeUnit({ id: 'u2', def: 10000, element: 'Kim' });
    const res = triggerAttackPhase(atkUnit, defUnit, 0, () => 0.99, { multiplier: 1, isTrueDamage: false }, { fastMode: true });
    // mit = 10000 / 20000 = 0.5 -> 10000 * 2.00 * 0.5 = 10000
    assert.equal(res.damage, 10000);
  });

  it('2. Specialized Shields: Anti-DoT Shield (100% normal DoT block, 80/20 Elite flip) & 5 Type Shields + DEF-to-Shield-DR', () => {
    const antiDotTarget = makeUnit({
      id: 't_ad',
      def: 0,
      shield: 20000,
      _v13Hax: [{ id: 'test_ad', dotShieldResistPct: 0.80 }],
    });
    const rNorm = absorbDamageWithShield(antiDotTarget, 4000, { damageType: 'dot', isEliteDot: false });
    assert.equal(rNorm.hpLoss, 0);
    assert.equal(rNorm.absorbed, 4000);
    assert.equal(antiDotTarget.shield, 18000); // -50% shield depletion

    const rElite = absorbDamageWithShield(antiDotTarget, 5000, { damageType: 'dot', isEliteDot: true });
    assert.equal(rElite.hpLoss, 1000); // 20% HP
    assert.equal(rElite.absorbed, 4000); // 80% Shield

    const critShieldTarget = makeUnit({
      id: 't_crit',
      def: 10000, // DEF-to-Shield-DR = min(0.25, 10000/40000) = 0.25
      shield: 10000,
      _v13Hax: [{ id: 'test_cs', shieldMitigateType: 'crit', shieldMitigatePct: 0.40 }],
    });
    const rCrit = absorbDamageWithShield(critShieldTarget, 10000, { damageType: 'crit' });
    assert.equal(rCrit.hpLoss, 0);
    // 10000 * (1 - 0.25) * (1 - 0.40) = 4500 shield cost
    assert.equal(critShieldTarget.shield, 5500);
  });

  it('3. DoT-A*: 7 former dotImmune converted, getDotResistance <= 0.55, weapon/soul burnIgnoresShield stripped', () => {
    for (const id of ['gem_unique_5', 'gem_unique_17', 'soul_unique_9', 'thanh_de_van_co_long', 'thanh_de_moc_long']) {
      if (V13_PET_HAX[id]) assert.ok(!V13_PET_HAX[id].dotImmune, `${id} must not have dotImmune`);
      if (V13_EQUIP_HAX[id]) assert.ok(!V13_EQUIP_HAX[id].dotImmune, `${id} must not have dotImmune`);
    }
    assert.ok(!V17_EQUIP_HAX.gem_unique_12.dotImmune && !V17_EQUIP_HAX.gem_unique_16.dotImmune);
    assert.equal(V13_EQUIP_HAX.gem_mythic_7.dotResistPct, 0.50);

    for (const wId of ['weapon_mythic_7', 'weapon_unique_2', 'weapon_unique_12', 'weapon_unique_16', 'soul_unique_2', 'soul_unique_12', 'soul_unique_16']) {
      const h = V13_EQUIP_HAX[wId] || V17_EQUIP_HAX[wId];
      assert.ok(!h.burnIgnoresShield, `${wId} must not ignore shield`);
      if (V20_EVOLVED_WEAPON_HAX[wId]) {
        assert.ok(!V20_EVOLVED_WEAPON_HAX[wId].burnIgnoresShield, `${wId} evo must not ignore shield`);
      }
    }

    const cappedTarget = makeUnit({
      _v13Hax: [{ id: 'g1', dotResistPct: 0.50 }, { id: 'g2', dotResistPct: 0.40 }],
    });
    assert.equal(getDotResistance(cappedTarget), 0.55);
  });

  it('4. E2-Hybrid (45% evade cap + 20% Graze) & Rong-1 tinh_ha_hu_khong_long buffs', () => {
    const dragonEvo = V17_PET_EVOLUTIONS.tinh_ha_hu_khong_long;
    assert.deepEqual(dragonEvo.stat_mult, { atk: 1.50, def: 1.48, spd: 1.52, hp: 1.48 });
    assert.equal(dragonEvo.ultimate.trigger.kind, 'dodgesOrHitsTaken');
    assert.equal(dragonEvo.ultimate.effect.trueMaxHpDmgPct, 0.38);

    const target = makeUnit({
      id: 'd1',
      spd: 2000,
      _v13Hax: [{ id: 'ev', dodgePct: 0.85 }], // 0.45 evade, 0.20 graze (cap)
    });
    const attacker = makeUnit({ id: 'a1', spd: 2000 });
    // Roll at 0.50 -> falls in [0.45, 0.65) -> Graze!
    const gRes = evaluateTargetDodgePhase(attacker, target, () => 0.50, { fastMode: true });
    assert.equal(gRes.isGraze, true);
    assert.equal(gRes.grazeMult, 0.50);
    assert.equal(gRes.isCrit, false);
  });

  it('5. C1 (CC DR, 0.22 heal cap, Heal Fatigue T8+) & R1 (post-shield 70/30 reflect & weapon_mythic_3 24%)', () => {
    const ccTarget = makeUnit({ id: 'cc_t', _v13Hax: [{ id: 'cc_b', ccResistPct: 0.10 }] });
    // First CC hits (rng=0.5 >= 0.10) -> increments ccDrStacks to 1 (+40%)
    const r1 = rollControlResist(ccTarget, () => 0.50, 'stun');
    assert.equal(r1.resisted, false);
    assert.equal(ccTarget.state.ccDrStacks, 1);
    // Second CC with rng=0.45 < 0.50 -> resisted!
    const r2 = rollControlResist(ccTarget, () => 0.45, 'stun');
    assert.equal(r2.resisted, true);

    const healUnit = makeUnit({ id: 'hu', maxHp: 10000, currentHp: 1000 });
    healUnit.state.turnCount = 10; // -24% Heal Fatigue
    const hActual = applyHeal(healUnit, 1000);
    assert.equal(hActual, 760);

    const refDef = makeUnit({ id: 'rd', maxHp: 50000, _lastReflectMeta: { cappedReflectPct: 0.50, atkIsSup: false, atkReflectRes: 0 } });
    const refAtk = makeUnit({ id: 'ra', maxHp: 50000, shield: 10000, currentHp: 50000 });
    // reflectBase = 4000 + 0.5 * 2000 = 5000 -> 50% = 2500 -> 70% shield (1750) / 30% HP (750)
    const refOut = applyPostShieldReflect(refDef, refAtk, { nullified: false }, 4000, 2000, { turnNumber: 1 });
    assert.equal(refOut.hpLoss, 750);
    assert.equal(refOut.absorbed, 1750);

    // Check triggerTurnStart heal cap 0.22
    const megaHealer = makeUnit({ id: 'mh', maxHp: 10000, currentHp: 1000, _v13Hax: [{ id: 'h1', turnHealPct: 0.40 }] });
    triggerTurnStart(megaHealer, refAtk, () => 0.99, 1, { fastMode: true });
    assert.equal(megaHealer.currentHp, 3200); // capped at 22% (2200)
  });
});
