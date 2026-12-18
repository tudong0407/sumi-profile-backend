import test from 'node:test';
import assert from 'node:assert/strict';

import * as rtCfg from '../../src/services/runtimeConfigService.js';
import { getEffectiveSignaturePricing } from '../../src/services/signatureRelicService.js';
import { computeDecayMultiplier, applySoftDecayLt } from '../../src/services/activePveDecayService.js';

test('RUNTIME_CONFIG_DEFAULTS & SCHEMA expose validated gacha PA B2 and santhu hot-valves', () => {
  assert.ok(rtCfg.RUNTIME_CONFIG_DEFAULTS, 'RUNTIME_CONFIG_DEFAULTS must be exported');
  assert.ok(rtCfg.RUNTIME_CONFIG_SCHEMA.gacha, 'gacha schema must exist');
  assert.ok(rtCfg.RUNTIME_CONFIG_SCHEMA.santhu, 'santhu schema must exist');

  assert.equal(rtCfg.RUNTIME_CONFIG_DEFAULTS.gacha.ltPerTicket, 225);
  assert.equal(rtCfg.RUNTIME_CONFIG_DEFAULTS.gacha.lt10xCost, 2000);
  assert.equal(rtCfg.RUNTIME_CONFIG_DEFAULTS.gacha.lt15BundleCost, 3375);
  assert.equal(rtCfg.RUNTIME_CONFIG_DEFAULTS.gacha.dailyLtTicketCap, 15);
  assert.equal(rtCfg.RUNTIME_CONFIG_DEFAULTS.gacha.autoRollSurchargeRate, 0.10);

  assert.equal(rtCfg.RUNTIME_CONFIG_DEFAULTS.santhu.tier1Lt, 100);
  assert.equal(rtCfg.RUNTIME_CONFIG_DEFAULTS.santhu.tier2Lt, 130);
  assert.equal(rtCfg.RUNTIME_CONFIG_DEFAULTS.santhu.tier3Lt, 150);
  assert.deepEqual(rtCfg.RUNTIME_CONFIG_DEFAULTS.santhu.decayMults, [1, 0.6, 0.3, 0.15]);
  assert.equal(rtCfg.RUNTIME_CONFIG_DEFAULTS.santhu.alphaMinFights, 12);
  assert.equal(rtCfg.RUNTIME_CONFIG_DEFAULTS.santhu.alphaMaxFights, 15);
  assert.equal(rtCfg.RUNTIME_CONFIG_DEFAULTS.santhu.veinBonusPct, 25);
});

test('Valid gacha and santhu overrides reflect immediately in getEffectiveSignaturePricing() and computeDecayMultiplier()', () => {
  rtCfg.__setRuntimeConfigForTest(null);
  try {
    const validGacha = rtCfg.validateAndClampModulePatch('gacha', {
      ltPerTicket: 250,
      lt10xCost: 2250,
      lt15BundleCost: 3750,
      dailyLtTicketCap: 20,
      autoRollSurchargeRate: 0.15,
    });
    assert.equal(validGacha.ok, true, JSON.stringify(validGacha.errors));

    rtCfg.__setRuntimeConfigForTest('gacha', {
      ltPerTicket: 250,
      lt10xCost: 2250,
      lt15BundleCost: 3750,
      dailyLtTicketCap: 20,
      autoRollSurchargeRate: 0.15,
    });
    const effPricing = getEffectiveSignaturePricing();
    assert.equal(effPricing.ltPerTicket, 250);
    assert.equal(effPricing.lt10xCost, 2250);
    assert.equal(effPricing.lt15BundleCost, 3750);
    assert.equal(effPricing.dailyLtTicketCap, 20);
    assert.equal(effPricing.autoRollSurchargeRate, 0.15);

    const validSanthu = rtCfg.validateAndClampModulePatch('santhu', {
      tier1Lt: 110,
      tier2Lt: 140,
      tier3Lt: 170,
      decayMults: [1.0, 0.7, 0.4, 0.2],
      alphaMinFights: 10,
      alphaMaxFights: 14,
      veinBonusPct: 30,
    });
    assert.equal(validSanthu.ok, true, JSON.stringify(validSanthu.errors));

    rtCfg.__setRuntimeConfigForTest('santhu', {
      decayMults: [1.0, 0.7, 0.4, 0.2],
    });
    assert.equal(computeDecayMultiplier(1).mult, 1.0);
    assert.equal(computeDecayMultiplier(25).mult, 0.7);
    assert.equal(computeDecayMultiplier(60).mult, 0.4);
    assert.equal(computeDecayMultiplier(120).mult, 0.2);
    assert.equal(applySoftDecayLt(150, 120, { externalRoleLtPct: 200 }), 30);
  } finally {
    rtCfg.__setRuntimeConfigForTest(null);
  }
});

test('Out-of-range and invariant-violating gacha & santhu patches are strictly rejected', () => {
  // Gacha strict bounds rejections
  const badGachaCases = [
    { ltPerTicket: -1 },
    { ltPerTicket: 0 },
    { ltPerTicket: 99999 },
    { lt10xCost: -100 },
    { lt10xCost: 10 },
    { lt15BundleCost: 50 },
    { dailyLtTicketCap: 0 },
    { dailyLtTicketCap: 500 },
    { autoRollSurchargeRate: -0.05 },
    { autoRollSurchargeRate: 0.9 },
    { ltPerTicket: 500, lt10xCost: 400 }, // lt10xCost < ltPerTicket
  ];
  for (const patch of badGachaCases) {
    const res = rtCfg.validateAndClampModulePatch('gacha', patch);
    assert.equal(res.ok, false, `Expected gacha patch ${JSON.stringify(patch)} to be rejected`);
  }

  // Santhu strict bounds & invariant rejections
  const badSanthuCases = [
    { decayMults: [5, 1, 1, 1] },
    { decayMults: [1, 0.6, 0.8, 0.15] }, // non-monotonic
    { decayMults: [1, 0.6, 0.3] }, // wrong length
    { decayMults: [1, 0.6, 0.3, -0.1] },
    { tier1Lt: -10 },
    { tier1Lt: 5 },
    { tier3Lt: 99999 },
    { tier1Lt: 160, tier2Lt: 130, tier3Lt: 150 }, // tier1 > tier2
    { alphaMinFights: 20, alphaMaxFights: 12 }, // min > max
    { alphaMinFights: 1 },
    { veinBonusPct: -5 },
    { veinBonusPct: 500 },
  ];
  for (const patch of badSanthuCases) {
    const res = rtCfg.validateAndClampModulePatch('santhu', patch);
    assert.equal(res.ok, false, `Expected santhu patch ${JSON.stringify(patch)} to be rejected`);
  }
});
