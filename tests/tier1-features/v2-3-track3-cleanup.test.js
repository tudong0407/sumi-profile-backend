import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import LZString from 'lz-string';

import {
  __resetQuanliTestStore,
  getPetShoppingLogs,
  getPetShoppingLog,
} from '../../src/services/quanliService.js';
import { buildCaucaV22Command, buildQuanliV22Command } from '../../scripts/deploy_v2_2_wave4_botghost.mjs';
import {
  stripWikiLinkButtonsFromTree,
  cleanupBotGhostInventory,
  validateCleanedTree,
} from '../../scripts/deploy_v2_3_botghost_cleanup.mjs';
import { validateGraph, validateRegexSafety } from '../../scripts/ga_builder_lib.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');
const BACKUP_PATH = path.join(ROOT, 'tmp/botghost_v2_2B_pre_apply_backup.json');
const UNICODE_EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/u;

// ============================================================================
// Task 9: Pet Shopping Pause Status (getPetShoppingLogs)
// ============================================================================
test('Task 9 Case 1: vacation_mode=true returns shopping_paused=true, pause_reason=vacation_mode, formatted VN date & zero Unicode emojis', async () => {
  const uid = '880000000000009001';
  const startedAt = '2026-12-03T00:09:52+07:00';
  __resetQuanliTestStore({
    [uid]: {
      username: 'VacTester',
      level: 45,
      profile: {
        vacation_mode: true,
        vacation_started_at: startedAt,
        locked_pet_wallet_lt: 5000,
      },
      pets: [{
        pet_id: 901,
        pet_type: 'bach_kim_ho_tu',
        pet_name: 'Hổ Con Nghỉ Phép',
        rarity_key: 'rare',
        is_active: true,
        status: 'ready',
        wallet_lt: 1200,
        discontent: 15,
      }],
    },
  });

  const res = await getPetShoppingLogs(uid);
  assert.equal(res.success, true);
  assert.equal(res.has_pet, true);
  assert.equal(res.shopping_paused, true);
  assert.equal(res.pause_reason, 'vacation_mode');
  assert.equal(res.vacation_started_at, startedAt);
  assert.ok(res.description.includes('• **Trạng Thái Dạo Phố:**'), `Missing top-level status bullet:\n${res.description}`);
  assert.ok(res.description.includes('Đang tạm dừng'), `Missing Đang tạm dừng:\n${res.description}`);
  assert.ok(res.description.includes('Nghỉ Phép'), `Missing Nghỉ Phép:\n${res.description}`);
  assert.ok(res.description.includes('03/12 00:09'), `Missing formatted VN date 03/12 00:09:\n${res.description}`);
  assert.equal(res.message, res.description);
  assert.equal(UNICODE_EMOJI_RE.test(res.description), false, `Unicode emoji leaked:\n${res.description}`);
  assert.equal(res.description.includes('\u00A0\u00A0\u00A0\u00A0↳'), false, 'Must not use 2-level indent');
});

test('Task 9 Case 2: pet.status=exploring returns shopping_paused=true, pause_reason=exploring & mentions Thám Hiểm', async () => {
  const uid = '880000000000009002';
  __resetQuanliTestStore({
    [uid]: {
      username: 'ExpTester',
      level: 45,
      profile: { vacation_mode: false, vacation_started_at: null },
      pets: [{
        pet_id: 902,
        pet_type: 'bach_kim_ho_tu',
        pet_name: 'Hổ Thám Hiểm',
        rarity_key: 'rare',
        is_active: true,
        status: 'exploring',
        wallet_lt: 800,
        discontent: 10,
      }],
    },
  });

  const res = await getPetShoppingLogs(uid);
  assert.equal(res.success, true);
  assert.equal(res.shopping_paused, true);
  assert.equal(res.pause_reason, 'exploring');
  assert.equal(res.vacation_started_at, null);
  assert.ok(res.description.includes('• **Trạng Thái Dạo Phố:**'));
  assert.ok(res.description.includes('Đang tạm dừng'));
  assert.ok(res.description.includes('Thám Hiểm'), `Expected Thám Hiểm in:\n${res.description}`);
  assert.equal(UNICODE_EMOJI_RE.test(res.description), false);
});

test('Task 9 Case 3: pet.status=injured returns shopping_paused=true, pause_reason=injured & mentions Bị Thương', async () => {
  const uid = '880000000000009003';
  __resetQuanliTestStore({
    [uid]: {
      username: 'InjTester',
      level: 45,
      profile: { vacation_mode: false, vacation_started_at: null },
      pets: [{
        pet_id: 903,
        pet_type: 'bach_kim_ho_tu',
        pet_name: 'Hổ Bị Thương',
        rarity_key: 'rare',
        is_active: true,
        status: 'injured',
        wallet_lt: 800,
        discontent: 20,
      }],
    },
  });

  const res = await getPetShoppingLogs(uid);
  assert.equal(res.success, true);
  assert.equal(res.shopping_paused, true);
  assert.equal(res.pause_reason, 'injured');
  assert.equal(res.vacation_started_at, null);
  assert.ok(res.description.includes('• **Trạng Thái Dạo Phố:**'));
  assert.ok(res.description.includes('Đang tạm dừng'));
  assert.ok(res.description.includes('Bị Thương'), `Expected Bị Thương in:\n${res.description}`);
  assert.equal(UNICODE_EMOJI_RE.test(res.description), false);
});

test('Task 9 Case 4: vacation_mode=false and pet.status=ready returns shopping_paused=false, pause_reason=null & Đang hoạt động', async () => {
  const uid = '880000000000009004';
  __resetQuanliTestStore({
    [uid]: {
      username: 'ActiveTester',
      level: 45,
      profile: { vacation_mode: false, vacation_started_at: null },
      pets: [{
        pet_id: 904,
        pet_type: 'bach_kim_ho_tu',
        pet_name: 'Hổ Chăm Chỉ',
        rarity_key: 'rare',
        is_active: true,
        status: 'ready',
        wallet_lt: 3000,
        discontent: 0,
      }],
    },
  });

  const res = await getPetShoppingLog(uid);
  assert.equal(res.success, true);
  assert.equal(res.shopping_paused, false);
  assert.equal(res.pause_reason, null);
  assert.equal(res.vacation_started_at, null);
  assert.ok(res.description.includes('• **Trạng Thái Dạo Phố:**'));
  assert.ok(res.description.includes('Đang hoạt động'), `Expected Đang hoạt động in:\n${res.description}`);
  assert.equal(UNICODE_EMOJI_RE.test(res.description), false);
});

// ============================================================================
// Task 10: BotGhost Wiki Button Cleanup (/cauca & /quanli only)
// ============================================================================
test('Task 10.1: buildCaucaV22Command & buildQuanliV22Command omit cc_btn_web & ql_btn_web while preserving all controls and valid graphs', () => {
  const cauca = buildCaucaV22Command();
  const els = cauca.elements || [];
  assert.equal(els.some((e) => e.id === 'cc_btn_web'), false, 'cc_btn_web node must be removed');
  assert.equal(els.some((e) => e.source === 'cc_btn_web' || e.target === 'cc_btn_web'), false, 'cc_btn_web edge must be removed');
  assert.equal(JSON.stringify(els).includes('Web Wiki /cauca'), false);
  assert.equal(JSON.stringify(els).includes('https://wiki.thodong.com/cauca/'), false);

  for (const keepId of ['cc_btn_sell_all', 'cc_btn_sell_one', 'cc_btn_refresh', 'cc_btn_hub_boss', 'cc_btn_trap_place', 'cc_btn_trap_claim', 'cc_u_gate_btn']) {
    assert.ok(els.some((e) => e.id === keepId), `Preserved node ${keepId} missing`);
  }
  assert.deepEqual(validateGraph(els), []);

  const quanli = buildQuanliV22Command();
  const qlEls = quanli.elements || [];
  assert.equal(qlEls.some((e) => e.id === 'ql_btn_web'), false, 'ql_btn_web node must be removed');
  assert.equal(qlEls.some((e) => e.source === 'ql_btn_web' || e.target === 'ql_btn_web'), false, 'ql_btn_web edge must be removed');
  assert.equal(JSON.stringify(qlEls).includes('Web Wiki /quanli'), false);
  assert.equal(JSON.stringify(qlEls).includes('https://wiki.thodong.com/quanli/'), false);

  for (const keepId of ['ql_sel_action', 'ql_btn_claim', 'ql_btn_unlock', 'ql_btn_vac', 'ql_btn_logs', 'ql_shift_chef', 'ql_shift_vip_tea', 'ql_shift_festival_drum', 'ql_u_gate_btn']) {
    assert.ok(qlEls.some((e) => e.id === keepId), `Preserved node ${keepId} missing`);
  }
  assert.deepEqual(validateGraph(qlEls), []);
});

test('Task 10.2: stripWikiLinkButtonsFromTree cleanly strips ql_btn_web & cc_btn_web from live backup while keeping /updates & /wiki intact', () => {
  assert.ok(fs.existsSync(BACKUP_PATH), `Missing ${BACKUP_PATH}`);
  const backup = JSON.parse(fs.readFileSync(BACKUP_PATH, 'utf8'));

  const qlCmd = backup.slash.find((c) => c.name === 'quanli');
  const ccCmd = backup.slash.find((c) => c.name === 'cauca');
  const updCmd = backup.slash.find((c) => c.name === 'updates');
  const wikiCmd = backup.slash.find((c) => c.name === 'wiki');
  assert.ok(qlCmd && ccCmd && updCmd && wikiCmd, 'Expected quanli, cauca, updates, wiki in backup');

  const qlOrig = JSON.parse(LZString.decompressFromBase64(qlCmd.compressed_tree));
  const ccOrig = JSON.parse(LZString.decompressFromBase64(ccCmd.compressed_tree));
  assert.ok(qlOrig.some((e) => e.id === 'ql_btn_web'), 'Live backup /quanli must have ql_btn_web before cleanup');
  assert.ok(ccOrig.some((e) => e.id === 'cc_btn_web'), 'Live backup /cauca must have cc_btn_web before cleanup');

  const qlClean = stripWikiLinkButtonsFromTree(qlOrig, ['ql_btn_web']);
  assert.equal(qlClean.changed, true);
  assert.deepEqual(qlClean.removedNodeIds, ['ql_btn_web']);
  assert.equal(qlClean.removedEdgeIds.length, 1);
  assert.equal(qlClean.elements.length, qlOrig.length - 2);
  assert.equal(qlClean.elements.some((e) => e.id === 'ql_btn_web' || e.source === 'ql_btn_web' || e.target === 'ql_btn_web'), false);
  assert.deepEqual(validateGraph(qlClean.elements), []);
  assert.equal(validateCleanedTree(qlClean.elements, '/quanli').ok, true);
  for (const keepId of ['ql_btn_claim', 'ql_btn_unlock', 'ql_btn_vac', 'ql_btn_logs', 'ql_shift_chef', 'ql_shift_vip_tea', 'ql_shift_festival_drum', 'ql_u_gate_btn', 'ql_u_gate']) {
    const origNode = qlOrig.find((e) => e.id === keepId);
    const nextNode = qlClean.elements.find((e) => e.id === keepId);
    assert.deepEqual(nextNode, origNode, `Node ${keepId} in /quanli must remain identical`);
  }
  assert.equal(
    qlClean.elements.filter((e) => e.data?.data?.who_can_press).length,
    qlOrig.filter((e) => e.data?.data?.who_can_press).length,
    'Every who_can_press guard in /quanli must be preserved',
  );

  // Idempotent on second run
  const qlAgain = stripWikiLinkButtonsFromTree(qlClean.elements, ['ql_btn_web']);
  assert.equal(qlAgain.changed, false);
  assert.deepEqual(qlAgain.removedNodeIds, []);
  assert.deepEqual(qlAgain.removedEdgeIds, []);

  const ccClean = stripWikiLinkButtonsFromTree(ccOrig, ['cc_btn_web']);
  assert.equal(ccClean.changed, true);
  assert.deepEqual(ccClean.removedNodeIds, ['cc_btn_web']);
  assert.equal(ccClean.removedEdgeIds.length, 1);
  assert.equal(ccClean.elements.length, ccOrig.length - 2);
  assert.equal(ccClean.elements.some((e) => e.id === 'cc_btn_web' || e.source === 'cc_btn_web' || e.target === 'cc_btn_web'), false);
  assert.deepEqual(validateGraph(ccClean.elements), []);
  assert.equal(validateCleanedTree(ccClean.elements, '/cauca').ok, true);
  for (const keepId of ['cc_btn_sell_all', 'cc_btn_sell_one', 'cc_btn_refresh', 'cc_btn_hub_boss', 'cc_u_gate_btn', 'cc_u_gate']) {
    const origNode = ccOrig.find((e) => e.id === keepId);
    const nextNode = ccClean.elements.find((e) => e.id === keepId);
    assert.deepEqual(nextNode, origNode, `Node ${keepId} in /cauca must remain identical`);
  }
  assert.equal(
    ccClean.elements.filter((e) => e.data?.data?.who_can_press).length,
    ccOrig.filter((e) => e.data?.data?.who_can_press).length,
    'Every who_can_press guard in /cauca must be preserved',
  );

  // Regex safety & preserved /updates + /wiki checks via cleanupBotGhostInventory
  const invRes = cleanupBotGhostInventory(backup);
  assert.equal(invRes.ok, true);
  assert.equal(invRes.planned.length, 2);
  assert.equal(invRes.preservedCheck.updatesHasWikiBtn, true, '/updates must keep upds_btn_wiki_0');
  assert.equal(invRes.preservedCheck.wikiButtonCount, 7, '/wiki must keep all 7 buttons');
  for (const item of invRes.planned) {
    for (const el of item.nextElements) {
      if (el?.type === 'conditionChild' && (el.data?.data?.type === 'matches_pattern' || el.data?.data?.type === 'not_matches_pattern')) {
        assert.deepEqual(validateRegexSafety(el.data.data.comparison_value), []);
      }
    }
  }
});
