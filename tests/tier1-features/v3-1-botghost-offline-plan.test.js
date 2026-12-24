import test from 'node:test';
import assert from 'node:assert/strict';
import LZString from 'lz-string';

import {
  SANTHU_ALPHA_ACTIONS,
  SANTHU_TIERS,
  SANTHU_ZONE_LIST,
} from '../../src/data/santhuCatalog.js';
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
  // 6 interactive editId handlers (read-only st_btn_codex is ephemeral so Ver 4.0 Ack Gate fits <= 68/68 elements)
  assert.ok(editNodes.length >= 6, 'Expected editId targets on interactive handlers');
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

test('C1 + I2 + M2 regression: /santhu graph has ZERO undefined strings, binds thumbnail_url on embeds, uses omenText/baseMht/elementLabel, and exposes BOTH normal (3.500 LT) & elite (7.500 LT) bounties', () => {
  const cmd = buildSanthuV31Command();
  const jsonStr = JSON.stringify(cmd.elements);

  // Zero stray "undefined" anywhere in serialized BotGhost elements
  assert.equal(/\bundefined\b/i.test(jsonStr), false, 'Found literal "undefined" in /santhu BotGhost graph');

  // Every non-error advanced_message embed must bind {<resVar>.response.thumbnail_url}
  const embedMsgs = cmd.elements.filter(
    (e) =>
      e &&
      !e.source &&
      e.type === 'action' &&
      e.data?.data?.type === 'advanced_message' &&
      e.id !== 'err_expired_15m_msg',
  );
  assert.ok(embedMsgs.length >= 8, `Expected >= 8 /santhu embedMsg nodes, got ${embedMsgs.length}`);
  for (const node of embedMsgs) {
    const thumbUrl = node.data?.data?.message?.embeds?.[0]?.thumbnail?.url || '';
    assert.match(
      thumbUrl,
      /^\{[a-zA-Z0-9_]+\.response\.thumbnail_url\}$/,
      `Node ${node.id} missing thumbnail_url binding (got "${thumbUrl}")`,
    );
  }

  // Zone + Tier select menu uses elementLabel (no undefined), valid emoji_id, baseMht, and non-duplicated tier label
  const zoneSel = cmd.elements.find((e) => e && !e.source && e.id === 'st_sel_zone');
  assert.ok(zoneSel, 'Missing st_sel_zone select menu');
  const zoneOpts = zoneSel.data?.data?.basic_options || [];
  for (const z of SANTHU_ZONE_LIST) {
    const opt = zoneOpts.find((o) => o.value === z.key);
    assert.ok(opt, `Missing zone option ${z.key}`);
    assert.ok(opt.label.includes(`(${z.elementLabel})`), `Zone ${z.key} label missing elementLabel: ${opt.label}`);
    assert.ok(opt.description.includes(z.elementLabel), `Zone ${z.key} desc missing elementLabel: ${opt.description}`);
    assert.ok(opt.emoji_id && /^\d{17,20}$/.test(opt.emoji_id), `Zone ${z.key} missing valid emoji_id`);
  }
  for (const t of [1, 2, 3]) {
    const cfg = SANTHU_TIERS[t];
    const opt = zoneOpts.find((o) => o.value === `tier:${t}`);
    assert.ok(opt, `Missing tier option tier:${t}`);
    assert.equal(opt.label, `${cfg.name} (${cfg.baseLt} LT nền)`);
    assert.ok(opt.description.includes(`+${cfg.baseMht} Ma Hồn Tinh`), `Tier ${t} desc missing baseMht: ${opt.description}`);
  }

  // Alpha select menu uses a.omenText
  const alphaSel = cmd.elements.find((e) => e && !e.source && e.id === 'st_sel_alpha');
  assert.ok(alphaSel, 'Missing st_sel_alpha select menu');
  for (const opt of alphaSel.data?.data?.basic_options || []) {
    const act = SANTHU_ALPHA_ACTIONS[opt.value];
    assert.ok(act, `Unknown alpha action ${opt.value}`);
    assert.equal(opt.description, act.omenText);
  }

  // Both normal (3.500 LT) AND elite (7.500 LT) Truy Nã bounties must be reachable and wired to /api/v31/santhu/bounty
  const bountySel = cmd.elements.find((e) => e && !e.source && e.id === 'st_sel_bounty');
  assert.ok(bountySel, 'Missing st_sel_bounty select menu');
  const bountyOpts = bountySel.data?.data?.basic_options || [];
  const normalOpt = bountyOpts.find((o) => o.value === 'normal');
  const eliteOpt = bountyOpts.find((o) => o.value === 'elite');
  assert.ok(normalOpt && normalOpt.label.includes('3.500 LT'), `Missing normal 3.500 LT bounty option: ${JSON.stringify(normalOpt)}`);
  assert.ok(eliteOpt && eliteOpt.label.includes('7.500 LT'), `Missing elite 7.500 LT bounty option: ${JSON.stringify(eliteOpt)}`);

  const bountyApi = cmd.elements.find((e) => e && !e.source && e.id === 'st_api_bounty');
  assert.ok(bountyApi, 'Missing st_api_bounty api_action');
  assert.ok(bountyApi.data?.data?.request_options?.url?.includes('/api/v31/santhu/bounty'));
  assert.ok(bountyApi.data?.data?.request_options?.rawBody?.includes('{st_bounty_val}'));
});
