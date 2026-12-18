import test from 'node:test';
import assert from 'node:assert/strict';
import LZString from 'lz-string';

import {
  V31_PROTECTED_COMMANDS,
  V31_DELETE_OFF_COMMANDS,
  V31_TIER1_MERGE_GROUPS,
  V31_EXPECTED_FINAL_ON_COUNT,
  SANTHU_MAX_ELEMENTS,
  buildSanthuV31Command,
  validateV31CutoverSpec,
  runOfflineDryRun,
} from '../../scripts/deploy_botghost_v3_1_tier1_and_santhu.mjs';

test('Task 9 spec locks 8 OFF deletions, 7 Tier-1 merges (-11 ON), +1 /santhu -> 71/100, and ZERO overlap with 9 protected commands', () => {
  assert.equal(V31_PROTECTED_COMMANDS.length, 9);
  assert.deepEqual([...V31_PROTECTED_COMMANDS].sort(), [
    'banggia',
    'delticket',
    'dongphu',
    'getorder',
    'giveaway_create',
    'lendon',
    'play',
    'qr',
    'ticket',
  ]);

  assert.equal(V31_DELETE_OFF_COMMANDS.length, 8);
  assert.deepEqual([...V31_DELETE_OFF_COMMANDS].sort(), [
    'blackjack',
    'crash',
    'divorce',
    'dothach',
    'exp',
    'pet_role',
    'slots',
    'thaplinhhuong',
  ]);

  assert.equal(V31_TIER1_MERGE_GROUPS.length, 7);
  assert.deepEqual(
    V31_TIER1_MERGE_GROUPS.map((g) => g.parent).sort(),
    ['exchange', 'farm', 'giveaway', 'music', 'profile', 'roll', 'sticky'],
  );

  assert.equal(V31_EXPECTED_FINAL_ON_COUNT, 71);
  assert.equal(SANTHU_MAX_ELEMENTS, 68);

  const check = validateV31CutoverSpec();
  assert.equal(check.ok, true, JSON.stringify(check.errors));
  assert.equal(check.protectedOverlapCount, 0);
  assert.equal(check.deletedOffCount, 8);
  assert.equal(check.tier1NetOnDelta, -11);
  assert.equal(check.finalOnCount, 71);
});

test('Review Focus #5: validateV31CutoverSpec rejects ANY overlap with protected commands (e.g. /qr or /giveaway_create)', () => {
  const bad1 = validateV31CutoverSpec({
    deleteOffCommands: [...V31_DELETE_OFF_COMMANDS, 'qr'],
  });
  assert.equal(bad1.ok, false);
  assert.ok(bad1.protectedOverlapCount >= 1);

  const bad2 = validateV31CutoverSpec({
    mergeGroups: [
      ...V31_TIER1_MERGE_GROUPS,
      { parent: 'giveaway', existingParent: false, absorbed: ['giveaway_create'] },
    ],
  });
  assert.equal(bad2.ok, false);
  assert.ok(bad2.protectedOverlapCount >= 1);
});

test('buildSanthuV31Command builds <= 68 element BotGhost V8 graph with 15m shield, editId, and all 7 /api/v31/santhu/* routes', () => {
  const cmd = buildSanthuV31Command();
  assert.equal(cmd.name, 'santhu');
  assert.equal(cmd.kind, 'slash');
  assert.equal(cmd.enabled, true);
  assert.ok(Array.isArray(cmd.elements));
  assert.ok(cmd.elements.length <= 68, `Expected <= 68 elements, got ${cmd.elements.length}`);

  const jsonStr = JSON.stringify(cmd.elements);
  for (const route of [
    '/api/v31/santhu/hub/',
    '/api/v31/santhu/hunt',
    '/api/v31/santhu/alpha-reply',
    '/api/v31/santhu/codex/',
    '/api/v31/santhu/furnace',
    '/api/v31/santhu/lure',
    '/api/v31/santhu/bounty',
  ]) {
    assert.ok(jsonStr.includes(route), `Missing /santhu route: ${route}`);
  }

  // 15m shield checks: native root simple error mode + err_expired_15m_msg wired to all editId actions
  const root = cmd.elements.find((e) => e && !e.source && e.id === 'root');
  assert.ok(root);
  assert.equal(root.data?.data?.error_mode, 'simple');
  assert.equal(root.data?.data?.error_ephemeral, true);
  assert.equal(root.data?.data?.error_stop, true);

  const expiredNode = cmd.elements.find((e) => e && !e.source && e.id === 'err_expired_15m_msg');
  assert.ok(expiredNode, 'Missing 15m shield node err_expired_15m_msg');

  const editNodes = cmd.elements.filter((e) => e && !e.source && e.data?.data?.target?.editId === 'st_msg_0');
  assert.ok(editNodes.length >= 7, 'Expected editId targets on interactive handlers');
  for (const en of editNodes) {
    assert.equal(en.data.data.success_handles, true);
    const hasErrEdge = cmd.elements.some(
      (edge) => edge.source === en.id && edge.sourceHandle === 'error_actions' && edge.target === 'err_expired_15m_msg',
    );
    assert.equal(hasErrEdge, true, `Missing 15m error_actions edge on ${en.id}`);
  }

  // LZString round-trip parity
  const compressed = LZString.compressToBase64(jsonStr);
  const decompressed = JSON.parse(LZString.decompressFromBase64(compressed));
  assert.equal(decompressed.length, cmd.elements.length);
});

test('runOfflineDryRun succeeds with 0 live mutations, 71/100 final ON roster, and 9/9 protected commands intact', () => {
  const report = runOfflineDryRun();
  assert.equal(report.ok, true, JSON.stringify(report.errors));
  assert.equal(report.mode, 'offline-dry-run');
  assert.equal(report.liveMutations, 0);
  assert.equal(report.roster.finalOnCount, 71);
  assert.equal(report.roster.finalOffCount, 0);
  assert.equal(report.roster.protectedIntactCount, 9);
  assert.ok(report.santhu.elementCount <= 68);
  assert.equal(report.santhu.lzRoundTripOk, true);
});
