import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildV20RuntimeConfigDdlStatements,
  runMigration,
} from '../../scripts/migrate_v2_0_runtime_config.mjs';

import {
  CANVAS_RENDER_DEFAULTS,
  RUNTIME_CONFIG_SCHEMA,
  RUNTIME_CONFIG_PRESETS,
  getRuntimeConfig,
  getRuntimeConfigRevision,
  warmRuntimeConfigCache,
  invalidateRuntimeConfigCache,
  validateAndClampModulePatch,
  updateRuntimeConfig,
  rollbackRuntimeConfig,
  computeMinigameRtp,
  __setRuntimeConfigForTest,
} from '../../src/services/runtimeConfigService.js';

const EXPECTED_MODULES = [
  'minigames',
  'bet',
  'stone_cutting',
  'gacha',
  'luck',
  'alchemy',
  'explorer',
  'dungeon',
  'enchant',
  'evolution',
  'farm_bond',
  'economy_misc',
  'canvas_render',
  'shop_street',
  'santhu',
];

const EXPECTED_CANVAS_TARGETS = [
  'profile',
  'rank',
  'battle_final',
  'battle_mid',
  'bet_card',
  'dungeon_card',
  'team_battle',
  'team_battle_turn',
  'wiki_cards',
  'frame_preview',
];

test('Migration script exports DDL builder and dry-run runner for server_runtime_config tables', async () => {
  const stmts = buildV20RuntimeConfigDdlStatements();
  assert.ok(Array.isArray(stmts) && stmts.length >= 3);
  const joined = stmts.join('\n');
  assert.match(joined, /public\.server_runtime_config\b/);
  assert.match(joined, /public\.server_runtime_config_audit\b/);
  assert.match(joined, /idx_runtime_config_audit_key_time/);

  const dryRun = await runMigration([]);
  assert.equal(dryRun.mode, 'dry-run');
  assert.equal(dryRun.ddl_count, stmts.length);
});

test('RUNTIME_CONFIG_SCHEMA defines all 15 modules with complete field metadata', () => {
  assert.deepEqual(Object.keys(RUNTIME_CONFIG_SCHEMA).sort(), [...EXPECTED_MODULES].sort());

  for (const modKey of EXPECTED_MODULES) {
    const mod = RUNTIME_CONFIG_SCHEMA[modKey];
    assert.equal(typeof mod.label, 'string');
    assert.equal(typeof mod.group, 'string');
    assert.ok(mod.fields && typeof mod.fields === 'object');

    for (const [fieldKey, meta] of Object.entries(mod.fields)) {
      assert.ok(meta.type, `${modKey}.${fieldKey} missing type`);
      assert.ok('default' in meta, `${modKey}.${fieldKey} missing default`);
      assert.equal(typeof meta.min, 'number', `${modKey}.${fieldKey} min must be number`);
      assert.equal(typeof meta.max, 'number', `${modKey}.${fieldKey} max must be number`);
      assert.equal(typeof meta.step, 'number', `${modKey}.${fieldKey} step must be number`);
      assert.ok(
        meta.visibility === 'public' || meta.visibility === 'hidden',
        `${modKey}.${fieldKey} invalid visibility: ${meta.visibility}`
      );
      assert.equal(typeof meta.label, 'string', `${modKey}.${fieldKey} missing label`);
    }
  }
});

test('CANVAS_RENDER_DEFAULTS defines all 10 targets with exact audited specs', () => {
  assert.deepEqual(Object.keys(CANVAS_RENDER_DEFAULTS).sort(), [...EXPECTED_CANVAS_TARGETS].sort());
  assert.equal(CANVAS_RENDER_DEFAULTS.team_battle.baseW, 2000);
  assert.equal(CANVAS_RENDER_DEFAULTS.team_battle.baseH, 1150);
  assert.equal(CANVAS_RENDER_DEFAULTS.team_battle.scale, 0.85);
  assert.equal(CANVAS_RENDER_DEFAULTS.team_battle.width, 1700);
  assert.equal(CANVAS_RENDER_DEFAULTS.team_battle.height, 978);
  assert.equal(CANVAS_RENDER_DEFAULTS.team_battle.webpQuality, 88);

  assert.equal(CANVAS_RENDER_DEFAULTS.profile.scale, 1.6);
  assert.equal(CANVAS_RENDER_DEFAULTS.profile.width, 1600);
  assert.equal(CANVAS_RENDER_DEFAULTS.profile.height, 800);
  assert.equal(CANVAS_RENDER_DEFAULTS.profile.webpQuality, 86);
  assert.equal(CANVAS_RENDER_DEFAULTS.battle_final.scale, 1.6);
  assert.equal(CANVAS_RENDER_DEFAULTS.battle_final.width, 1600);
  assert.equal(CANVAS_RENDER_DEFAULTS.battle_final.height, 800);
  assert.equal(CANVAS_RENDER_DEFAULTS.wiki_cards.scale, 1.6);
  assert.equal(CANVAS_RENDER_DEFAULTS.wiki_cards.width, 1600);
  assert.equal(CANVAS_RENDER_DEFAULTS.wiki_cards.height, 800);
  assert.equal(CANVAS_RENDER_DEFAULTS.frame_preview.width, 320);
  assert.equal(CANVAS_RENDER_DEFAULTS.frame_preview.height, 320);

  for (const [k, t] of Object.entries(CANVAS_RENDER_DEFAULTS)) {
    assert.ok(t.width >= 200 && t.height >= 200, `${k} dim below 200`);
    assert.ok(t.width * t.height <= 3_200_000, `${k} exceeds 3.2M pixels`);
    assert.ok(t.webpQuality >= 50 && t.webpQuality <= 98, `${k} webpQuality out of [50..98]`);
    assert.ok(t.scale >= 0.5 && t.scale <= 2.0, `${k} scale out of [0.5..2.0]`);
  }
});

test('Default minigames RTP calculation matches exact audited baselines', () => {
  __setRuntimeConfigForTest(null);
  const cfg = getRuntimeConfig('minigames');
  const rtp = computeMinigameRtp(cfg);

  assert.equal(rtp.coinflipRtpPct, 90);
  assert.equal(rtp.slotsWinRatePct, 45);
  assert.equal(rtp.slotsRtpPct, 91.75);
  assert.equal(rtp.crashStepRtpPct.length, 7);
  assert.equal(rtp.crashStepRtpPct[0], 100);
  assert.equal(rtp.crashStepRtpPct[1], 85.05);
  assert.equal(rtp.crashStepRtpPct[2], 92.75);
  assert.equal(rtp.crashStepRtpPct[3], 90);
});

test('Validation rejects NaN, negative odds, non-monotonic crash arrays, invalid stone_cutting sums, and invalid canvas_render caps', () => {
  // NaN
  const nanRes = validateAndClampModulePatch('minigames', { coinflipWinRate: Number.NaN });
  assert.equal(nanRes.ok, false);

  // Negative odds
  const negOddsRes = validateAndClampModulePatch('minigames', { coinflipWinRate: -0.1 });
  assert.equal(negOddsRes.ok, false);

  const negSlotRes = validateAndClampModulePatch('minigames', { slotsP1: -0.001 });
  assert.equal(negSlotRes.ok, false);

  // Non-monotonic crashStepReachProb
  const nonMonoReach = validateAndClampModulePatch('minigames', {
    crashStepReachProb: [1.0, 0.60, 0.65, 0.45, 0.34, 0.25, 0.18],
  });
  assert.equal(nonMonoReach.ok, false);

  // crashStepReachProb not starting at 1.0
  const badStartReach = validateAndClampModulePatch('minigames', {
    crashStepReachProb: [0.95, 0.63, 0.53, 0.45, 0.34, 0.25, 0.18],
  });
  assert.equal(badStartReach.ok, false);

  // Non-monotonic crashLadder
  const nonMonoLadder = validateAndClampModulePatch('minigames', {
    crashLadder: [1.0, 1.5, 1.4, 2.0, 2.6, 3.5, 5.0],
  });
  assert.equal(nonMonoLadder.ok, false);

  // stone_cutting tier probability sum > 1.0
  const badStoneTier = validateAndClampModulePatch('stone_cutting', {
    tiers: {
      common: {
        supreme: 0.2,
        epic: 0.3,
        high: 0.3,
        mid: 0.2,
        low: 0.2,
        empty: 0.1,
      },
    },
  });
  assert.equal(badStoneTier.ok, false);

  // luck fortuneWeights <= 0
  const badFortune = validateAndClampModulePatch('luck', {
    fortuneWeights: { dai_hung: 0 },
  });
  assert.equal(badFortune.ok, false);

  // canvas_render width < 200
  const smallCanvas = validateAndClampModulePatch('canvas_render', {
    targets: { profile: { mode: 'custom', width: 150, height: 300 } },
  });
  assert.equal(smallCanvas.ok, false);

  // canvas_render pixels > 3_200_000
  const hugeCanvas = validateAndClampModulePatch('canvas_render', {
    targets: { profile: { mode: 'custom', width: 2500, height: 1500 } },
  });
  assert.equal(hugeCanvas.ok, false);
});

test('Valid patches clamp or pass cleanly, presets validate, and __setRuntimeConfigForTest overrides & resets', async () => {
  __setRuntimeConfigForTest(null);

  // Valid patch with clamping
  const clampedMini = validateAndClampModulePatch('minigames', { maxBet: 999_999_999 });
  assert.equal(clampedMini.ok, true);
  assert.equal(clampedMini.value.maxBet, RUNTIME_CONFIG_SCHEMA.minigames.fields.maxBet.max);

  // Valid canvas_render scale clamp & webpQuality clamp + proportional pixel cap on team_battle
  const clampedCanvas = validateAndClampModulePatch('canvas_render', {
    targets: {
      team_battle: { mode: 'scale', scale: 2.0, webpQuality: 99 },
      dungeon_card: { mode: 'scale', scale: 0.2, webpQuality: 20 },
    },
  });
  assert.equal(clampedCanvas.ok, true);
  const tb = clampedCanvas.value.targets.team_battle;
  assert.equal(tb.webpQuality, 98);
  assert.ok(tb.width <= 2560 && tb.height <= 1600);
  assert.ok(tb.width * tb.height <= 3_200_000);
  assert.ok(Math.abs(tb.width / tb.height - 2000 / 1150) < 0.02);

  const dc = clampedCanvas.value.targets.dungeon_card;
  assert.equal(dc.scale, 0.5);
  assert.equal(dc.webpQuality, 50);
  assert.equal(dc.width, 500);
  assert.equal(dc.height, 250);

  // Presets validate cleanly
  assert.ok(RUNTIME_CONFIG_PRESETS.default);
  assert.ok(RUNTIME_CONFIG_PRESETS.event_x2);
  assert.ok(RUNTIME_CONFIG_PRESETS.tight_economy);
  for (const [presetKey, preset] of Object.entries(RUNTIME_CONFIG_PRESETS)) {
    for (const [modKey, modPatch] of Object.entries(preset.modules || {})) {
      const res = validateAndClampModulePatch(modKey, modPatch);
      assert.equal(res.ok, true, `Preset ${presetKey}.${modKey} failed validation: ${JSON.stringify(res.errors)}`);
    }
  }

  // Test override hook & reset
  const baseWinRate = getRuntimeConfig('minigames').coinflipWinRate;
  assert.equal(baseWinRate, 0.45);
  __setRuntimeConfigForTest('minigames', { coinflipWinRate: 0.5 });
  assert.equal(getRuntimeConfig('minigames').coinflipWinRate, 0.5);
  assert.equal(computeMinigameRtp().coinflipRtpPct, 100);

  __setRuntimeConfigForTest('minigames', null);
  assert.equal(getRuntimeConfig('minigames').coinflipWinRate, 0.45);

  // Revision & cache invalidation
  assert.equal(typeof getRuntimeConfigRevision('minigames'), 'number');
  invalidateRuntimeConfigCache(['minigames']);
  assert.equal(getRuntimeConfig('minigames').coinflipWinRate, 0.45);

  // Exported async functions exist & warmRuntimeConfigCache fails open / loads cleanly
  assert.equal(typeof warmRuntimeConfigCache, 'function');
  assert.equal(typeof updateRuntimeConfig, 'function');
  assert.equal(typeof rollbackRuntimeConfig, 'function');

  const warmRes = await warmRuntimeConfigCache();
  assert.equal(typeof warmRes.ok, 'boolean');
  assert.equal(getRuntimeConfig('minigames').coinflipWinRate, 0.45);
});

test('Additional cross-field invariants and unknown module rejections', () => {
  // Unknown module
  assert.equal(validateAndClampModulePatch('unknown_mod', {}).ok, false);

  // Minigames slots prob sum > 1.0 and minBet > maxBet
  assert.equal(validateAndClampModulePatch('minigames', { slotsP1: 0.6, slotsP5: 0.5 }).ok, false);
  assert.equal(validateAndClampModulePatch('minigames', { minBet: 5000, maxBet: 1000 }).ok, false);

  // Stone cutting all 4 tiers valid by default, reject > 1.0 on rare
  assert.equal(validateAndClampModulePatch('stone_cutting', { tiers: { rare: { empty: 0.99 } } }).ok, false);
  assert.equal(validateAndClampModulePatch('stone_cutting', { dimBandProb: 0.8, neutralBandProb: 0.5 }).ok, false);

  // Gacha rarity sum > 100
  assert.equal(validateAndClampModulePatch('gacha', { epicBasePct: 80, rarePct: 30 }).ok, false);

  // Dungeon clue sum > 1.0
  assert.equal(validateAndClampModulePatch('dungeon', { clueAccurateProb: 0.95, clueNoisyProb: 0.1 }).ok, false);

  // Enchant init grade sum > 100
  assert.equal(validateAndClampModulePatch('enchant', { initD: 90, initC: 20 }).ok, false);
});

test('Round 1 regressions: non-object patch.targets rejected cleanly & single-axis lockAspect recalculates', () => {
  for (const badTargets of [null, [], 'bad', 123]) {
    const res = validateAndClampModulePatch('canvas_render', { targets: badTargets });
    assert.equal(res.ok, false);
    assert.ok(Array.isArray(res.errors) && res.errors.length > 0);
  }

  // Single-axis custom width with lockAspect: true derives height proportionally (1500 -> 750 for 1000x500 base)
  const wOnly = validateAndClampModulePatch('canvas_render', {
    targets: { profile: { mode: 'custom', width: 1500, lockAspect: true } },
  });
  assert.equal(wOnly.ok, true);
  assert.equal(wOnly.value.targets.profile.width, 1500);
  assert.equal(wOnly.value.targets.profile.height, 750);

  // Single-axis custom height with lockAspect: true derives width proportionally (400 -> 800 for 1000x500 base)
  const hOnly = validateAndClampModulePatch('canvas_render', {
    targets: { profile: { mode: 'custom', height: 400, lockAspect: true } },
  });
  assert.equal(hOnly.ok, true);
  assert.equal(hOnly.value.targets.profile.width, 800);
  assert.equal(hOnly.value.targets.profile.height, 400);

  // Single-axis height that derives width > MAX_W (2560) / pixels > 3.2M rejects
  const hTooBig = validateAndClampModulePatch('canvas_render', {
    targets: { profile: { mode: 'custom', height: 1500, lockAspect: true } },
  });
  assert.equal(hTooBig.ok, false);
});
