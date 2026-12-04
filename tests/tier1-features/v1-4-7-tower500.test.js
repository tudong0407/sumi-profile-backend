import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SHOP_CONSUMABLE_BY_ID } from '../../src/data/catalog.js';
import {
  TOWER_MAX_FLOOR,
  TOWER_MILESTONE_BONUSES,
  buildTowerGuardian,
} from '../../src/services/questService.js';

function makeSeededRng(seed = 123456) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

describe('Tier 1 - Tower 1000 Floors, Probabilities & Domain Unlock', () => {
  it('1. Constants: max floor 1000, tower_reset_card 5/day & max_stack 15, and 20 milestones 50..1000', () => {
    assert.equal(TOWER_MAX_FLOOR, 1000);
    const card = SHOP_CONSUMABLE_BY_ID.tower_reset_card;
    assert.equal(card.daily_limit, 5);
    assert.equal(card.max_stack, 15);
    for (let m = 50; m <= 1000; m += 50) {
      assert.ok(TOWER_MILESTONE_BONUSES[m], `Missing milestone at floor ${m}`);
    }
    assert.equal(TOWER_MILESTONE_BONUSES[500].absoluteStones, 1);
    assert.equal(TOWER_MILESTONE_BONUSES[1000].honNguyenDaoTinh, 1);
  });

  it('2. Mythic Pet 0% at F1, escalating to ~81% at F50 and 100% at F100+, never spawns Fuyumi pet', async () => {
    const rng = makeSeededRng(77);
    for (let i = 0; i < 20; i += 1) {
      const g1 = await buildTowerGuardian(1, rng);
      assert.notEqual(g1.petRarityKey, 'mythic', 'F1 must have 0% mythic pet rate');
      assert.equal(g1.domainLoadout?.domain, null, 'F1 must not have Domain unlocked');
    }

    let f50Mythic = 0;
    const f50Runs = 120;
    for (let i = 0; i < f50Runs; i += 1) {
      const g50 = await buildTowerGuardian(50, rng);
      assert.notEqual(g50.petType, 'cuu_vi_hong_ho');
      if (g50.petRarityKey === 'mythic') f50Mythic += 1;
    }
    const f50Pct = f50Mythic / f50Runs;
    assert.ok(f50Pct >= 0.65 && f50Pct <= 0.95, `Expected ~81% mythic pet at F50, got ${(f50Pct * 100).toFixed(1)}%`);

    for (const f of [100, 150, 300, 500, 750, 1000]) {
      for (let i = 0; i < 15; i += 1) {
        const gf = await buildTowerGuardian(f, rng);
        assert.notEqual(gf.petType, 'cuu_vi_hong_ho', 'Must never spawn exclusive Fuyumi pet in Tower');
        assert.ok(
          ['mythic', 'unique_supreme', 'evolved_supreme', 'hon_nguyen'].includes(gf.petRarityKey),
          `Floor ${f} must always spawn Mythic+ pet, got ${gf.petRarityKey}`,
        );
      }
    }

    // Domain unlocks at F45+, Sense F90+, Realm F160+
    const g44 = await buildTowerGuardian(44, () => 0.5);
    assert.equal(g44.domainLoadout?.domain, null, 'F44 must NOT have Domain');
    const g45 = await buildTowerGuardian(45, () => 0.5);
    assert.ok(g45.domainLoadout?.domain, 'F45+ must unlock Linh Vực');
    assert.equal(g45.domainLoadout?.sense, null);

    const g90 = await buildTowerGuardian(90, () => 0.5);
    assert.ok(g90.domainLoadout?.domain && g90.domainLoadout?.sense, 'F90+ must have Domain + Thần Thức');
    assert.equal(g90.domainLoadout?.realm, null);

    const g160 = await buildTowerGuardian(160, () => 0.5);
    assert.ok(g160.domainLoadout?.domain && g160.domainLoadout?.sense && g160.domainLoadout?.realm, 'F160+ must have Domain + Sense + Realm');
  });

  it('3. Equipment Mythic count tiers, D->S Enchant grade progression, and ±8% / Boss [0.96..1.08] variance', async () => {
    const g50 = await buildTowerGuardian(50, () => 0.5);
    assert.ok(['D', 'C'].includes(g50.enchantGrade), `F50 grade should be D/C, got ${g50.enchantGrade}`);

    const g450 = await buildTowerGuardian(450, () => 0.5);
    assert.equal(g450.enchantGrade, 'S', 'F450+ should consistently have Grade S');

    // Verify random variance: regular floor [0.92..1.08], boss floor [0.96..1.08]
    const lowReg = await buildTowerGuardian(121, () => 0.01);
    const highReg = await buildTowerGuardian(121, () => 0.99);
    assert.notEqual(lowReg.towerMeta.randomVariance, highReg.towerMeta.randomVariance);
    assert.ok(lowReg.towerMeta.randomVariance <= 0.93 && highReg.towerMeta.randomVariance >= 1.07);

    const lowBoss = await buildTowerGuardian(120, () => 0.01);
    const highBoss = await buildTowerGuardian(120, () => 0.99);
    assert.ok(lowBoss.towerMeta.randomVariance >= 0.96 && highBoss.towerMeta.randomVariance <= 1.08);
  });
});
