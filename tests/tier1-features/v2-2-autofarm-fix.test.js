/**
 * tests/tier1-features/v2-2-autofarm-fix.test.js
 * SuMi Ver 2.2 — /autofarm Systematic Debugging & Independent Review Regression Suite:
 *   1. validateGraph() rejects invalid conditionChild operator `not_equal_to` via VALID_CONDITION_CHILD_TYPES
 *      (including `time_before` / `time_after` and incoming-edge parent `condition_type` resolution).
 *   2. buildAutofarmV22Command() & deploy_v1_9_botghost buildAutofarmCommand() route
 *      root -> af_set_api (POST https://api.thodong.com/api/farm/autofarm) -> attachUpdateAckBranch -> af_set_msg
 *      with `'clear'` choice on `hat_giong` & `trung`, `CDP_SAVE_TIMEOUT_MS === 55000`, and non-overwriting
 *      `resolveNodeOptionsFromInventory`.
 *   3. getAutoFarmSettings(), updateAutoFarmSettings() & normalizeAutofarmBoolInput():
 *      full save, partial toggle preserve, 0-option zero-write view, plot-type validation, `'clear'`/`'none'`,
 *      expired/null `farm_auto_until`, invalid `userId` & invalid `enabled`, DB read error fail-closed,
 *      and uninitialized user auto-init via `ensureUserInitializedWithClient`.
 *   4. GET /api/farm/autofarm/:userId & POST /api/farm/autofarm Express HTTP routes:
 *      raw BotGhost `{option_*}` placeholders, `'clear'`/`'none'`, invalid `enabled`, invalid `userId`,
 *      and HTTP `401` when `x-api-key` is missing/wrong.
 *   5. runFarmAutoProtectAndAutomation() Step 3 end-to-end background auto-replant:
 *      harvests matured `linh_dien` + `linh_cac`, credits harvest LT/essence, uses `nextBal` to deduct
 *      `550 + 825 = 1375 LT`, replants `seed_than_moc` + `egg_than_thu` (`pet_auto_rolled_cycle: null`),
 *      re-fetches fresh `uRow` inside lock, skips when `autofarm_enabled: false` / insufficient LT / plot_type mismatch,
 *      and refunds `cost_lt` if a plot `.update()` fails.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import LZString from 'lz-string';

import * as gaLib from '../../scripts/ga_builder_lib.mjs';
import * as farmSvc from '../../src/services/farmService.js';
import { markUserAckedInCache, clearUpdateGateCache } from '../../src/services/updateGateService.js';

const { GraphBuilder, validateGraph } = gaLib;
const { getAutoFarmSettings, updateAutoFarmSettings } = farmSvc;

function createAutofarmMockSupabase(initial = {}) {
  const initialUsers = Array.isArray(initial) ? initial : (initial.users || []);
  const state = {
    users: initialUsers.map((u) => ({ ...u })),
    user_pets: (initial.user_pets || []).map((p) => ({ ...p })),
    user_farm_plots: (initial.user_farm_plots || []).map((p) => ({ ...p })),
    user_inventory: (initial.user_inventory || []).map((i) => ({ ...i })),
  };
  let writeCount = 0;
  let nextSelectError = null;
  let failPlotUpdateIds = new Set();

  const conflictKeysByTable = {
    users: ['user_id'],
    user_farm_plots: ['user_id', 'slot_index'],
    user_inventory: ['user_id', 'item_id'],
  };

  return {
    state,
    get writeCount() {
      return writeCount;
    },
    resetWriteCount() {
      writeCount = 0;
    },
    setNextSelectError(errObj) {
      nextSelectError = errObj;
    },
    setFailPlotUpdateIds(ids = []) {
      failPlotUpdateIds = new Set(ids.map((x) => String(x)));
    },
    from(table) {
      if (!state[table]) state[table] = [];
      const filters = [];
      const orders = [];
      let limitN = null;
      let mode = 'select';
      let payload = null;
      let upsertOpts = null;

      const applyFilters = (rows) => rows.filter((row) => filters.every((fn) => fn(row)));

      const execute = () => {
        const rows = state[table];
        if (mode === 'select') {
          if (nextSelectError && (!nextSelectError.table || nextSelectError.table === table)) {
            const err = { message: nextSelectError.message || 'mock_select_error' };
            nextSelectError = null;
            return { data: null, error: err };
          }
          let out = applyFilters(rows).map((r) => ({ ...r }));
          for (const ord of orders) {
            out.sort((a, b) => {
              const va = a[ord.col];
              const vb = b[ord.col];
              if (va === vb) return 0;
              if (va === undefined || va === null) return 1;
              if (vb === undefined || vb === null) return -1;
              return ord.ascending ? (va > vb ? 1 : -1) : (va < vb ? 1 : -1);
            });
          }
          if (limitN !== null) out = out.slice(0, limitN);
          return { data: out, error: null };
        }

        if (mode === 'update') {
          writeCount += 1;
          const matched = applyFilters(rows);
          if (table === 'user_farm_plots' && matched.some((r) => failPlotUpdateIds.has(String(r.id)))) {
            return { data: null, error: { message: 'simulated_plot_update_failure' } };
          }
          for (const row of matched) {
            Object.assign(row, payload);
          }
          return { data: matched.map((r) => ({ ...r })), error: null };
        }

        if (mode === 'insert' || mode === 'upsert') {
          writeCount += 1;
          const items = Array.isArray(payload) ? payload : [payload];
          const keys = upsertOpts?.onConflict
            ? String(upsertOpts.onConflict).split(',').map((s) => s.trim())
            : (conflictKeysByTable[table] || []);
          const out = [];
          for (const item of items) {
            let existing = null;
            if (mode === 'upsert' && keys.length > 0) {
              existing = rows.find((r) => keys.every((k) => String(r[k]) === String(item[k])));
            }
            if (existing) {
              if (!upsertOpts?.ignoreDuplicates) {
                Object.assign(existing, item);
              }
              out.push({ ...existing });
            } else {
              const inserted = { ...item };
              if (table === 'user_pets' && (inserted.pet_id === undefined || inserted.pet_id === null)) {
                inserted.pet_id = rows.reduce((m, r) => Math.max(m, Number(r.pet_id || 0)), 0) + 1;
              } else if (table === 'user_farm_plots' && (inserted.id === undefined || inserted.id === null)) {
                inserted.id = rows.reduce((m, r) => Math.max(m, Number(r.id || 0)), 0) + 1;
              }
              rows.push(inserted);
              out.push({ ...inserted });
            }
          }
          return { data: out, error: null };
        }

        throw new Error(`Unsupported mock mode: ${mode}`);
      };

      const builder = {
        select() {
          if (mode === 'select') mode = 'select';
          return builder;
        },
        update(nextPatch) {
          mode = 'update';
          payload = nextPatch;
          return builder;
        },
        insert(nextPayload) {
          mode = 'insert';
          payload = nextPayload;
          return builder;
        },
        upsert(nextPayload, opts = {}) {
          mode = 'upsert';
          payload = nextPayload;
          upsertOpts = opts;
          return builder;
        },
        eq(col, val) {
          filters.push((row) => String(row[col]) === String(val));
          return builder;
        },
        in(col, vals) {
          const set = new Set((vals || []).map((v) => String(v)));
          filters.push((row) => set.has(String(row[col])));
          return builder;
        },
        gt(col, val) {
          filters.push((row) => {
            const rv = row[col];
            if (rv === undefined || rv === null) return false;
            return String(rv) > String(val);
          });
          return builder;
        },
        order(col, { ascending = true } = {}) {
          orders.push({ col, ascending });
          return builder;
        },
        limit(n) {
          limitN = n;
          return builder;
        },
        async maybeSingle() {
          const res = execute();
          if (res.error) return { data: null, error: res.error };
          return { data: res.data[0] || null, error: null };
        },
        then(resolve, reject) {
          try {
            resolve(execute());
          } catch (err) {
            if (reject) reject(err);
            else throw err;
          }
        },
      };
      return builder;
    },
  };
}

test('1. validateGraph() enforces VALID_CONDITION_CHILD_TYPES (incl. time_before/time_after & parent condition_type edge lookup)', () => {
  const { VALID_CONDITION_CHILD_TYPES } = gaLib;
  const expectedOps = [
    'equal_to',
    'not',
    'greater_than',
    'greater_than_equal_to',
    'less_than',
    'less_than_equal_to',
    'contains',
    'not_contains',
    'starts_with',
    'not_starts_with',
    'ends_with',
    'not_ends_with',
    'matches_pattern',
    'not_matches_pattern',
    'array_contains',
    'array_not_contain',
    'time_before',
    'time_after',
    'else',
  ];
  assert.ok(VALID_CONDITION_CHILD_TYPES instanceof Set, 'VALID_CONDITION_CHILD_TYPES must be exported as a Set');
  for (const op of expectedOps) {
    assert.equal(VALID_CONDITION_CHILD_TYPES.has(op), true, `VALID_CONDITION_CHILD_TYPES missing "${op}"`);
  }
  assert.equal(VALID_CONDITION_CHILD_TYPES.has('not_equal_to'), false, '"not_equal_to" must NOT be allowed');

  const buildSampleWithOp = (op) => {
    const gb = new GraphBuilder();
    const root = gb.rootSlash('autofarm', 'Test');
    gb.errorHandlerWait();
    const { condId, yes, no } = gb.cmp('af_has_param', '{option_trang_thai}', '', op);
    const yesMsg = gb.act('m_yes', 'advanced_message', { target: { reply: true }, message: { content: 'yes', embeds: [] } });
    const noMsg = gb.act('m_no', 'advanced_message', { target: { reply: true }, message: { content: 'no', embeds: [] } });
    gb.link(root, condId);
    gb.link(yes, yesMsg);
    gb.link(no, noMsg);
    return gb.elements();
  };

  const badErrs = validateGraph(buildSampleWithOp('not_equal_to'));
  assert.ok(badErrs.length > 0, 'validateGraph must reject conditionChild type "not_equal_to"');
  assert.ok(
    badErrs.some((e) => e.includes('af_has_param_yes') && e.includes('not_equal_to')),
    `Expected error mentioning af_has_param_yes & not_equal_to, got: ${JSON.stringify(badErrs)}`,
  );

  // Saved BotGhost trees can strip/replace conditionChild.data.node_options.type -> must resolve parent condition_type via incoming edge!
  const strippedComparisonEls = buildSampleWithOp('not_equal_to').map((el) => {
    if (el.id === 'af_has_param_yes') {
      return { ...el, data: { ...el.data, node_options: { title: 'Branch' } } };
    }
    return el;
  });
  const strippedErrs = validateGraph(strippedComparisonEls);
  assert.ok(
    strippedErrs.some((e) => e.includes('af_has_param_yes') && e.includes('not_equal_to')),
    'validateGraph must resolve parent condition_type="comparison" via incoming edge even if node_options.type is absent',
  );

  // Permissions parent condition with stripped child node_options.type must allow `has_one`
  const permGb = new GraphBuilder();
  const pRoot = permGb.rootSlash('permtest', 'Test');
  permGb.errorHandlerWait();
  const pCond = permGb.cond('p_cond', 'permissions', {});
  const pYes = permGb.branch(pCond, 'p_yes', 'permissions', { type: 'has_one', permissions: ['MANAGE_MESSAGES'] });
  const pNo = permGb.elseBranch(pCond, 'p_no', 'permissions');
  const pMsg = permGb.act('p_msg', 'advanced_message', { target: { reply: true }, message: { content: 'ok', embeds: [] } });
  permGb.link(pRoot, pCond);
  permGb.link(pYes, pMsg);
  permGb.link(pNo, pMsg);
  const permElsNoChildOpt = permGb.elements().map((el) => (
    el.type === 'conditionChild' ? { ...el, data: { ...el.data, node_options: {} } } : el
  ));
  assert.deepEqual(validateGraph(permElsNoChildOpt), []);

  assert.deepEqual(validateGraph(buildSampleWithOp('not')), []);
  assert.deepEqual(validateGraph(buildSampleWithOp('equal_to')), []);
  assert.deepEqual(validateGraph(buildSampleWithOp('time_after')), []);
});

test('2. buildAutofarmV22Command() & buildAutofarmCommand() include clear choices, 55s save timeout & non-overwriting node_options resolver', async () => {
  const deployerMod = await import('../../scripts/deploy_v2_2_autofarm_fix_botghost.mjs');
  const { buildAutofarmV22Command, CDP_SAVE_TIMEOUT_MS, resolveNodeOptionsFromInventory } = deployerMod;
  const { buildAutofarmCommand } = await import('../../scripts/deploy_v1_9_botghost.mjs');

  assert.equal(CDP_SAVE_TIMEOUT_MS, 55000, 'CDP_SAVE_TIMEOUT_MS must be 55000ms so inner poll returns structured diagnostics');
  assert.equal(typeof resolveNodeOptionsFromInventory, 'function', 'resolveNodeOptionsFromInventory must be exported');

  for (const [label, fn] of [
    ['deploy_v2_2_autofarm_fix_botghost.buildAutofarmV22Command', buildAutofarmV22Command],
    ['deploy_v1_9_botghost.buildAutofarmCommand', buildAutofarmCommand],
  ]) {
    assert.equal(typeof fn, 'function', `${label} must be exported`);
    const cmd = fn();
    assert.equal(cmd.name, 'autofarm');
    assert.equal(cmd.kind, 'slash');
    assert.deepEqual(validateGraph(cmd.elements), [], `${label} failed validateGraph()`);

    const rawJson = JSON.stringify(cmd.elements);
    assert.equal(rawJson.includes('onrender.com'), false, `${label} must have 0 onrender.com URLs`);
    assert.equal(rawJson.includes('not_equal_to'), false, `${label} must have 0 not_equal_to operators`);
    assert.equal(
      /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/u.test(rawJson),
      false,
      `${label} must have 0 Unicode pictograph emojis`,
    );

    const nodes = new Map(cmd.elements.filter((e) => !e.source).map((n) => [n.id, n]));
    const edgeSet = new Set(cmd.elements.filter((e) => e.source && e.target).map((e) => `${e.source}->${e.target}`));

    assert.equal(nodes.has('af_has_param'), false);
    assert.equal(nodes.has('af_get_api'), false);
    assert.equal(edgeSet.has('root->af_set_api'), true);
    assert.equal(edgeSet.has('af_set_api->af_s_gate'), true);
    assert.equal(edgeSet.has('af_s_gate_no->af_set_msg'), true);

    const apiNode = nodes.get('af_set_api');
    assert.equal(apiNode?.data?.data?.request_options?.method, 'POST');
    assert.equal(apiNode?.data?.data?.request_options?.url, 'https://api.thodong.com/api/farm/autofarm');
    assert.deepEqual(JSON.parse(apiNode.data.data.request_options.rawBody), {
      userId: '{user_id}',
      enabled: '{option_trang_thai}',
      seedId: '{option_hat_giong}',
      eggId: '{option_trung}',
    });

    const seedChoices = nodes.get('opt_hat_giong')?.data?.data?.choices || [];
    const eggChoices = nodes.get('opt_trung')?.data?.data?.choices || [];
    assert.deepEqual(seedChoices, ['seed_linh_thao', 'seed_tien_thao', 'seed_than_moc', 'clear'], `${label} hat_giong must include 'clear'`);
    assert.deepEqual(eggChoices, ['egg_linh_thu', 'egg_tien_thu', 'egg_than_thu', 'clear'], `${label} trung must include 'clear'`);

    const compressed = LZString.compressToBase64(rawJson);
    const decompressed = JSON.parse(LZString.decompressFromBase64(compressed));
    assert.equal(decompressed.length, cmd.elements.length);
  }

  // Minor #8: resolveNodeOptionsFromInventory must NOT overwrite clean default block labels with custom titles from inventory
  const cmdV22 = buildAutofarmV22Command();
  const noisyTree = LZString.compressToBase64(JSON.stringify([
    { id: 'a1', type: 'action', data: { node_options: { title: 'Custom Dirty API Label', description: 'dirty' }, data: { type: 'api_action' } } },
    { id: 'c1', type: 'condition', data: { node_options: { title: 'Custom Dirty Cond Label', description: 'dirty' }, data: { condition_type: 'comparison' } } },
    { id: 'o1', type: 'option', data: { node_options: { title: 'Custom Dirty Opt Label', description: 'dirty' }, data: { type: 'string' } } },
  ]));
  const resolved = resolveNodeOptionsFromInventory(cmdV22.elements, {
    slash: [{ name: 'other', compressed_tree: noisyTree }],
    event: [],
    custom: [],
  });
  const resMap = new Map(resolved.filter((e) => !e.source).map((n) => [n.id, n]));
  assert.equal(resMap.get('af_set_api').data.node_options.title, 'Send an API Request');
  assert.equal(resMap.get('af_s_gate').data.node_options.title, 'Compare values');
  assert.equal(resMap.get('opt_hat_giong').data.node_options.title, 'Text');
});

test('3. getAutoFarmSettings & updateAutoFarmSettings: full/partial/0-opt, clear/none, expired/null card, invalid inputs, DB error fail-closed & auto-init', async () => {
  const { normalizeAutofarmBoolInput } = farmSvc;
  assert.equal(typeof normalizeAutofarmBoolInput, 'function', 'normalizeAutofarmBoolInput must be exported');
  assert.equal(normalizeAutofarmBoolInput(undefined), undefined);
  assert.equal(normalizeAutofarmBoolInput(null), undefined);
  assert.equal(normalizeAutofarmBoolInput(''), undefined);
  assert.equal(normalizeAutofarmBoolInput('{option_trang_thai}'), undefined);
  assert.equal(normalizeAutofarmBoolInput(true), true);
  assert.equal(normalizeAutofarmBoolInput('TRUE'), true);
  assert.equal(normalizeAutofarmBoolInput(false), false);
  assert.equal(normalizeAutofarmBoolInput('false'), false);
  assert.equal(normalizeAutofarmBoolInput('invalid'), 'INVALID');
  assert.equal(normalizeAutofarmBoolInput('1'), 'INVALID');
  assert.equal(normalizeAutofarmBoolInput(123), 'INVALID');

  const uid = '900000000000001234';
  const expiredUid = '900000000000001235';
  const nullCardUid = '900000000000001236';
  const brandNewUid = '900000000000001237';

  const mockSb = createAutofarmMockSupabase([
    {
      user_id: uid,
      farm_auto_until: new Date(Date.now() + 12 * 3600000).toISOString(),
      autofarm_enabled: false,
      autofarm_seed_id: null,
      autofarm_egg_id: null,
    },
    {
      user_id: expiredUid,
      farm_auto_until: new Date(Date.now() - 2 * 3600000).toISOString(),
      autofarm_enabled: true,
      autofarm_seed_id: 'seed_linh_thao',
      autofarm_egg_id: null,
    },
    {
      user_id: nullCardUid,
      farm_auto_until: null,
      autofarm_enabled: false,
      autofarm_seed_id: null,
      autofarm_egg_id: null,
    },
  ]);

  // (a) Full configuration saves enabled + seed_than_moc + egg_than_thu
  const resFull = await updateAutoFarmSettings(uid, {
    enabled: true,
    seedId: 'seed_than_moc',
    eggId: 'egg_than_thu',
  }, { supabase: mockSb });
  assert.equal(resFull.success, true);
  assert.equal(resFull.auto_card_active, true);
  assert.match(resFull.description, /Đang bật \*\(còn \d+h/);
  assert.equal(resFull.autofarm_enabled, true);
  assert.equal(resFull.autofarm_seed_id, 'seed_than_moc');
  assert.equal(resFull.autofarm_egg_id, 'egg_than_thu');
  assert.equal(mockSb.writeCount, 1);

  // (b) Partial toggle with null/empty/{option_*} MUST NOT wipe saved seed_than_moc & egg_than_thu
  mockSb.resetWriteCount();
  const resToggleOff = await updateAutoFarmSettings(uid, {
    enabled: false,
    seedId: null,
    eggId: '',
  }, { supabase: mockSb });
  assert.equal(resToggleOff.success, true);
  assert.equal(resToggleOff.autofarm_enabled, false);
  assert.equal(resToggleOff.autofarm_seed_id, 'seed_than_moc');
  assert.equal(resToggleOff.autofarm_egg_id, 'egg_than_thu');
  assert.equal(mockSb.writeCount, 1);

  // (c) Zero-option call short-circuits to getAutoFarmSettings with ZERO DB writes
  mockSb.resetWriteCount();
  const resViewOnly = await updateAutoFarmSettings(uid, {
    enabled: undefined,
    seedId: '{option_hat_giong}',
    eggId: undefined,
  }, { supabase: mockSb });
  assert.equal(resViewOnly.success, true);
  assert.equal(resViewOnly.autofarm_seed_id, 'seed_than_moc');
  assert.equal(resViewOnly.autofarm_egg_id, 'egg_than_thu');
  assert.equal(mockSb.writeCount, 0);

  // (d) Invalid plot-type mismatch & invalid enabled & invalid userId -> 0 DB writes
  mockSb.resetWriteCount();
  const badSeed = await updateAutoFarmSettings(uid, { seedId: 'egg_than_thu' }, { supabase: mockSb });
  assert.equal(badSeed.success, false);
  assert.match(badSeed.title, /Giống không hợp lệ/);
  assert.equal(mockSb.writeCount, 0);

  const badEgg = await updateAutoFarmSettings(uid, { eggId: 'seed_than_moc' }, { supabase: mockSb });
  assert.equal(badEgg.success, false);
  assert.match(badEgg.title, /Trứng không hợp lệ/);
  assert.equal(mockSb.writeCount, 0);

  const badEnabled = await updateAutoFarmSettings(uid, { enabled: 'invalid', seedId: 'seed_linh_thao' }, { supabase: mockSb });
  assert.equal(badEnabled.success, false);
  assert.equal(badEnabled.title, 'Trạng thái không hợp lệ');
  assert.match(badEnabled.description, /trang_thai/);
  assert.equal(mockSb.writeCount, 0);
  assert.equal(mockSb.state.users[0].autofarm_seed_id, 'seed_than_moc', 'Rejected invalid enabled must perform 0 DB writes');

  const badUser = await updateAutoFarmSettings('{user_id}', { enabled: true }, { supabase: mockSb });
  assert.equal(badUser.success, false);
  assert.equal(mockSb.writeCount, 0);

  // (e) Explicit 'clear' and 'none' clear individual slots
  const clearedSeed = await updateAutoFarmSettings(uid, { seedId: 'clear' }, { supabase: mockSb });
  assert.equal(clearedSeed.success, true);
  assert.equal(clearedSeed.autofarm_seed_id, null);
  assert.equal(clearedSeed.autofarm_egg_id, 'egg_than_thu');

  const clearedEgg = await updateAutoFarmSettings(uid, { eggId: 'none' }, { supabase: mockSb });
  assert.equal(clearedEgg.success, true);
  assert.equal(clearedEgg.autofarm_seed_id, null);
  assert.equal(clearedEgg.autofarm_egg_id, null);

  // (f) Expired & null farm_auto_until report auto_card_active === false
  const expView = await getAutoFarmSettings(expiredUid, { supabase: mockSb });
  assert.equal(expView.success, true);
  assert.equal(expView.auto_card_active, false);
  assert.match(expView.description, /Chưa kích hoạt/);

  const nullView = await getAutoFarmSettings(nullCardUid, { supabase: mockSb });
  assert.equal(nullView.success, true);
  assert.equal(nullView.auto_card_active, false);

  // (g) DB read error in getAutoFarmSettings fails closed instead of pretending settings are empty
  mockSb.setNextSelectError({ table: 'users', message: 'connection_timeout' });
  const errView = await getAutoFarmSettings(uid, { supabase: mockSb });
  assert.equal(errView.success, false);
  assert.equal(errView.title, 'Lỗi tải cấu hình');
  assert.match(errView.description, /Không thể tải cấu hình AutoFarm lúc này/);

  // (h) Uninitialized brand-new user auto-initializes via ensureUserInitializedWithClient before updating users
  assert.equal(mockSb.state.users.some((u) => u.user_id === brandNewUid), false);
  const newUserSaved = await updateAutoFarmSettings(brandNewUid, {
    enabled: true,
    seedId: 'seed_tien_thao',
    eggId: 'egg_tien_thu',
  }, { supabase: mockSb });
  assert.equal(newUserSaved.success, true);
  assert.equal(newUserSaved.autofarm_enabled, true);
  assert.equal(newUserSaved.autofarm_seed_id, 'seed_tien_thao');
  assert.equal(newUserSaved.autofarm_egg_id, 'egg_tien_thu');
  assert.equal(mockSb.state.users.some((u) => u.user_id === brandNewUid), true);
});

test('4. GET /api/farm/autofarm/:userId & POST /api/farm/autofarm Express HTTP routes (placeholders, clear/none, invalid enabled/userId, 401 x-api-key)', async () => {
  const { default: app } = await import('../../src/server.js');
  const { createTestServer } = await import('../helpers/testServer.js');
  const uid = '900000000000005678';
  const prevApiKey = process.env.BACKEND_API_KEY;
  process.env.BACKEND_API_KEY = 'test-autofarm-secret-key';

  const mockSb = createAutofarmMockSupabase([
    {
      user_id: uid,
      farm_auto_until: new Date(Date.now() + 6 * 3600000).toISOString(),
      autofarm_enabled: false,
      autofarm_seed_id: null,
      autofarm_egg_id: null,
    },
  ]);

  app.locals.supabase = mockSb;
  markUserAckedInCache(uid);
  const srv = await createTestServer();
  const headers = {
    'Content-Type': 'application/json',
    'x-api-key': 'test-autofarm-secret-key',
  };

  try {
    // 4a. Missing or wrong x-api-key on POST /api/farm/autofarm returns HTTP 401
    const rUnauth = await srv.fetch('/api/farm/autofarm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: uid, enabled: 'true' }),
    });
    assert.equal(rUnauth.status, 401);
    assert.equal(mockSb.writeCount, 0);

    // 4b. Full BotGhost payload + GET /api/farm/autofarm/:userId readback
    const rFull = await srv.fetch('/api/farm/autofarm', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        userId: uid,
        enabled: 'true',
        seedId: 'seed_than_moc',
        eggId: 'egg_than_thu',
      }),
    });
    assert.equal(rFull.status, 200);
    const jFull = await rFull.json();
    assert.equal(jFull.success, true);
    assert.equal(jFull.autofarm_enabled, true);
    assert.equal(jFull.autofarm_seed_id, 'seed_than_moc');
    assert.equal(jFull.autofarm_egg_id, 'egg_than_thu');

    mockSb.resetWriteCount();
    const rGet = await srv.fetch(`/api/farm/autofarm/${uid}`);
    assert.equal(rGet.status, 200);
    const jGet = await rGet.json();
    assert.equal(jGet.success, true);
    assert.equal(jGet.autofarm_enabled, true);
    assert.equal(jGet.autofarm_seed_id, 'seed_than_moc');
    assert.equal(jGet.autofarm_egg_id, 'egg_than_thu');
    assert.equal(jGet.auto_card_active, true);
    assert.equal(mockSb.writeCount, 0);

    // 4c. Partial BotGhost payload with unresolved {option_hat_giong} & {option_trung}
    const rPartial = await srv.fetch('/api/farm/autofarm', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        userId: uid,
        enabled: 'false',
        seedId: '{option_hat_giong}',
        eggId: '{option_trung}',
      }),
    });
    const jPartial = await rPartial.json();
    assert.equal(jPartial.success, true);
    assert.equal(jPartial.autofarm_enabled, false);
    assert.equal(jPartial.autofarm_seed_id, 'seed_than_moc');
    assert.equal(jPartial.autofarm_egg_id, 'egg_than_thu');

    // 4d. Zero-option BotGhost payload -> 0 DB writes
    mockSb.resetWriteCount();
    const rZero = await srv.fetch('/api/farm/autofarm', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        userId: uid,
        enabled: '{option_trang_thai}',
        seedId: '{option_hat_giong}',
        eggId: '{option_trung}',
      }),
    });
    const jZero = await rZero.json();
    assert.equal(jZero.success, true);
    assert.equal(mockSb.writeCount, 0);

    // 4e. Invalid enabled ("invalid") & invalid userId ("{user_id}") via HTTP -> rejected with 0 DB writes
    mockSb.resetWriteCount();
    const rBadBool = await srv.fetch('/api/farm/autofarm', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        userId: uid,
        enabled: 'invalid',
        seedId: '{option_hat_giong}',
        eggId: '{option_trung}',
      }),
    });
    assert.equal(rBadBool.status, 200);
    const jBadBool = await rBadBool.json();
    assert.equal(jBadBool.success, false);
    assert.equal(jBadBool.title, 'Trạng thái không hợp lệ');
    assert.equal(mockSb.writeCount, 0);

    const rBadUid = await srv.fetch('/api/farm/autofarm', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        userId: '{user_id}',
        enabled: 'true',
      }),
    });
    const jBadUid = await rBadUid.json();
    assert.equal(jBadUid.success, false);
    assert.equal(mockSb.writeCount, 0);

    // 4f. 'clear' & 'none' via HTTP POST /api/farm/autofarm
    const rClearSeed = await srv.fetch('/api/farm/autofarm', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        userId: uid,
        enabled: '{option_trang_thai}',
        seedId: 'clear',
        eggId: '{option_trung}',
      }),
    });
    const jClearSeed = await rClearSeed.json();
    assert.equal(jClearSeed.success, true);
    assert.equal(jClearSeed.autofarm_seed_id, null);
    assert.equal(jClearSeed.autofarm_egg_id, 'egg_than_thu');

    const rNoneEgg = await srv.fetch('/api/farm/autofarm', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        userId: uid,
        enabled: '{option_trang_thai}',
        seedId: '{option_hat_giong}',
        eggId: 'none',
      }),
    });
    const jNoneEgg = await rNoneEgg.json();
    assert.equal(jNoneEgg.success, true);
    assert.equal(jNoneEgg.autofarm_seed_id, null);
    assert.equal(jNoneEgg.autofarm_egg_id, null);
  } finally {
    if (prevApiKey === undefined) delete process.env.BACKEND_API_KEY;
    else process.env.BACKEND_API_KEY = prevApiKey;
    delete app.locals.supabase;
    clearUpdateGateCache(uid);
    await srv.close();
  }
});

test('5. runFarmAutoProtectAndAutomation() Step 3 end-to-end background auto-replant, guards, and plot failure LT refund', async () => {
  const { runFarmAutoProtectAndAutomation } = farmSvc;
  assert.equal(typeof runFarmAutoProtectAndAutomation, 'function', 'runFarmAutoProtectAndAutomation must be exported');

  const now = new Date('2026-12-05T06:00:00.000Z');
  const planted25hAgo = new Date(now.getTime() - 25 * 3600000).toISOString();
  const cared2hAgo = new Date(now.getTime() - 2 * 3600000).toISOString();
  const activeUntil = new Date(now.getTime() + 10 * 3600000).toISOString();

  // 5a. Matured linh_dien (seed_than_moc: +1050 LT, +110 LQ, cost 550) + linh_cac (egg_than_thu: +1600 LT, +165 LQ, cost 825)
  const uidA = '900000000000009001';
  const sbA = createAutofarmMockSupabase({
    users: [{
      user_id: uidA,
      linh_thach: 100,
      farm_essence: 10,
      farm_slots_unlocked: 4,
      farm_auto_until: activeUntil,
      farm_yield_starch_active: false,
      autofarm_enabled: true,
      autofarm_seed_id: 'seed_than_moc',
      autofarm_egg_id: 'egg_than_thu',
    }],
    user_farm_plots: [
      { id: 1, user_id: uidA, slot_index: 1, plot_type: 'linh_dien', seed_id: 'seed_than_moc', status: 'ready', planted_at: planted25hAgo, last_cared_at: cared2hAgo, care_count: 3, pet_auto_rolled_cycle: 'stale_cycle' },
      { id: 2, user_id: uidA, slot_index: 2, plot_type: 'linh_dien', seed_id: null, status: 'empty', care_count: 0 },
      { id: 3, user_id: uidA, slot_index: 3, plot_type: 'linh_cac', seed_id: 'egg_than_thu', status: 'ready', planted_at: planted25hAgo, last_cared_at: cared2hAgo, care_count: 3, pet_auto_rolled_cycle: 'stale_cycle' },
      { id: 4, user_id: uidA, slot_index: 4, plot_type: 'linh_cac', seed_id: null, status: 'empty', care_count: 0 },
    ],
  });

  const dmA = await runFarmAutoProtectAndAutomation({ now, userIds: [uidA], supabase: sbA });
  assert.ok(dmA && dmA.has_notification === true);
  assert.equal(dmA.source, 'farm_auto_card');
  // 100 + (1050 + 1600) - (550 + 825) = 1375 LT; 10 + (110 + 165) = 285 LQ
  assert.equal(sbA.state.users[0].linh_thach, 1375);
  assert.equal(sbA.state.users[0].farm_essence, 285);
  const p1 = sbA.state.user_farm_plots.find((p) => p.id === 1);
  const p3 = sbA.state.user_farm_plots.find((p) => p.id === 3);
  assert.equal(p1.status, 'growing');
  assert.equal(p1.seed_id, 'seed_than_moc');
  assert.equal(p1.pet_auto_rolled_cycle, null, 'Replanted plot must reset pet_auto_rolled_cycle to null');
  assert.equal(p3.status, 'growing');
  assert.equal(p3.seed_id, 'egg_than_thu');
  assert.equal(p3.pet_auto_rolled_cycle, null);
  assert.match(dmA.dm_description, /Tự trồng lại \*\*2 ô\*\* \(-`1375` LT\)/);

  // 5b. Skips replant when autofarm_enabled: false, when LT is insufficient, or when DB slot seed mismatches plot_type
  const uidDisabled = '900000000000009002';
  const uidPoor = '900000000000009003';
  const sbGuards = createAutofarmMockSupabase({
    users: [
      {
        user_id: uidDisabled,
        linh_thach: 5000,
        farm_essence: 0,
        farm_slots_unlocked: 4,
        farm_auto_until: activeUntil,
        autofarm_enabled: false,
        autofarm_seed_id: 'seed_than_moc',
        autofarm_egg_id: 'egg_than_thu',
      },
      {
        user_id: uidPoor,
        linh_thach: 0,
        farm_essence: 0,
        farm_slots_unlocked: 4,
        farm_auto_until: activeUntil,
        autofarm_enabled: true,
        // Corrupted cross-type seed on linh_dien + expensive egg_than_thu (825 LT) vs seed_linh_thao harvest (+210 LT)
        autofarm_seed_id: 'egg_than_thu',
        autofarm_egg_id: 'egg_than_thu',
      },
    ],
    user_farm_plots: [
      { id: 11, user_id: uidDisabled, slot_index: 1, plot_type: 'linh_dien', seed_id: 'seed_than_moc', status: 'ready', planted_at: planted25hAgo, last_cared_at: cared2hAgo, care_count: 3 },
      { id: 21, user_id: uidPoor, slot_index: 1, plot_type: 'linh_dien', seed_id: 'seed_linh_thao', status: 'ready', planted_at: planted25hAgo, last_cared_at: cared2hAgo, care_count: 1 },
      { id: 23, user_id: uidPoor, slot_index: 3, plot_type: 'linh_cac', seed_id: 'egg_linh_thu', status: 'ready', planted_at: planted25hAgo, last_cared_at: cared2hAgo, care_count: 1 },
    ],
  });

  const dmDisabled = await runFarmAutoProtectAndAutomation({ now, userIds: [uidDisabled], supabase: sbGuards });
  assert.equal(dmDisabled?.has_notification, true);
  assert.equal(sbGuards.state.users.find((u) => u.user_id === uidDisabled).linh_thach, 6050, 'Disabled autofarm must credit +1050 LT and deduct 0');
  assert.equal(sbGuards.state.user_farm_plots.find((p) => p.id === 11).status, 'empty');

  const dmPoor = await runFarmAutoProtectAndAutomation({ now, userIds: [uidPoor], supabase: sbGuards });
  assert.equal(dmPoor?.has_notification, true);
  // Harvests seed_linh_thao (+145 LT) + egg_linh_thu (+220 LT) = 365 LT (< 825 LT for egg_than_thu, and plot #1 rejects egg_than_thu on linh_dien)
  const poorUser = sbGuards.state.users.find((u) => u.user_id === uidPoor);
  assert.equal(poorUser.linh_thach, 365, 'Insufficient LT & plot_type mismatch must skip replant without deducting LT');
  assert.equal(sbGuards.state.user_farm_plots.find((p) => p.id === 21).status, 'empty');
  assert.equal(sbGuards.state.user_farm_plots.find((p) => p.id === 23).status, 'empty');

  // Re-fetched uRow inside lock with expired farm_auto_until early-returns null with 0 harvest/replant
  const uidRaceExpired = '900000000000009005';
  const sbRaceExp = createAutofarmMockSupabase({
    users: [{
      user_id: uidRaceExpired,
      linh_thach: 500,
      farm_essence: 0,
      farm_slots_unlocked: 4,
      farm_auto_until: activeUntil,
      autofarm_enabled: true,
      autofarm_seed_id: 'seed_than_moc',
      autofarm_egg_id: 'egg_than_thu',
    }],
    user_farm_plots: [
      { id: 41, user_id: uidRaceExpired, slot_index: 1, plot_type: 'linh_dien', seed_id: 'seed_than_moc', status: 'ready', planted_at: planted25hAgo, last_cared_at: cared2hAgo, care_count: 3 },
    ],
  });
  let usersSelectSeen = 0;
  const origFromRace = sbRaceExp.from.bind(sbRaceExp);
  sbRaceExp.from = (tbl) => {
    const b = origFromRace(tbl);
    if (tbl === 'users') {
      const origMaybe = b.maybeSingle.bind(b);
      b.maybeSingle = async () => {
        usersSelectSeen += 1;
        if (usersSelectSeen === 1) {
          sbRaceExp.state.users[0].farm_auto_until = new Date(now.getTime() - 1000).toISOString();
        }
        return origMaybe();
      };
    }
    return b;
  };
  const dmRaceExp = await runFarmAutoProtectAndAutomation({ now, userIds: [uidRaceExpired], supabase: sbRaceExp });
  assert.equal(dmRaceExp, null, 'Expired farm_auto_until on re-fetched uRow inside withFarmLock must abort cleanly');
  assert.equal(sbRaceExp.state.users[0].linh_thach, 500);
  assert.equal(sbRaceExp.state.user_farm_plots[0].status, 'ready');

  // 5c. Plot .update() failure on 1 of 2 replanted plots refunds that failed plot's cost_lt (825 LT) via adjustUserLinhThachAtomic
  const uidPartialFail = '900000000000009004';
  const sbFail = createAutofarmMockSupabase({
    users: [{
      user_id: uidPartialFail,
      linh_thach: 100,
      farm_essence: 0,
      farm_slots_unlocked: 4,
      farm_auto_until: activeUntil,
      autofarm_enabled: true,
      autofarm_seed_id: 'seed_than_moc',
      autofarm_egg_id: 'egg_than_thu',
    }],
    user_farm_plots: [
      { id: 31, user_id: uidPartialFail, slot_index: 1, plot_type: 'linh_dien', seed_id: 'seed_than_moc', status: 'ready', planted_at: planted25hAgo, last_cared_at: cared2hAgo, care_count: 3 },
      { id: 33, user_id: uidPartialFail, slot_index: 3, plot_type: 'linh_cac', seed_id: 'egg_than_thu', status: 'ready', planted_at: planted25hAgo, last_cared_at: cared2hAgo, care_count: 3 },
    ],
  });

  // Fail plot #33 ONLY during the replant update (after harvest resets it to empty)
  const origFrom = sbFail.from.bind(sbFail);
  sbFail.from = (tbl) => {
    const b = origFrom(tbl);
    if (tbl === 'user_farm_plots') {
      const origUpdate = b.update.bind(b);
      b.update = (patch) => {
        if (patch && patch.status === 'growing' && patch.seed_id === 'egg_than_thu') {
          sbFail.setFailPlotUpdateIds([33]);
        } else {
          sbFail.setFailPlotUpdateIds([]);
        }
        return origUpdate(patch);
      };
    }
    return b;
  };

  const dmPartialFail = await runFarmAutoProtectAndAutomation({ now, userIds: [uidPartialFail], supabase: sbFail });
  assert.equal(dmPartialFail?.has_notification, true);
  // 100 + 2650 - 550 (only plot #31 succeeded; plot #33's 825 LT refunded!) = 2200 LT
  assert.equal(sbFail.state.users[0].linh_thach, 2200, 'Failed plot replant must refund 825 LT');
  assert.equal(sbFail.state.user_farm_plots.find((p) => p.id === 31).status, 'growing');
  assert.equal(sbFail.state.user_farm_plots.find((p) => p.id === 33).status, 'empty');
  assert.match(dmPartialFail.dm_description, /Tự trồng lại \*\*1 ô\*\* \(-`550` LT\)/);
});
