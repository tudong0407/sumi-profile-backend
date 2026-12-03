import test from 'node:test';
import assert from 'node:assert/strict';
import {
  __resetQuanliTestStore,
  __seedQuanliTestUser,
  getQuanliHub,
  performQuanliAction,
  normalizeQuanliAction,
  normalizeUpgradeAxis,
  normalizeShopTypeInput,
  normalizeAllowanceMode,
} from '../../src/services/quanliService.js';
import { buildQuanliV21Command } from '../../scripts/deploy_v2_1_botghost.mjs';
import { validateGraph } from '../../scripts/ga_builder_lib.mjs';

const FORBIDDEN_UNICODE_EMOJI_RE = /[\u{1F300}-\u{1FAFF}]/u;

test('Vietnamese normalizers map accented, unaccented, numeric, and legacy English inputs cleanly', () => {
  assert.equal(normalizeQuanliAction('bảo dưỡng'), 'maintain');
  assert.equal(normalizeQuanliAction('bao_duong'), 'maintain');
  assert.equal(normalizeQuanliAction('maintain'), 'maintain');
  assert.equal(normalizeQuanliAction('tự động bảo dưỡng'), 'auto_maintain_toggle');
  assert.equal(normalizeQuanliAction('auto_maintain'), 'auto_maintain_toggle');
  assert.equal(normalizeQuanliAction('nâng cấp'), 'upgrade');
  assert.equal(normalizeQuanliAction('upgrade'), 'upgrade');
  assert.equal(normalizeQuanliAction('đổi quán'), 'renovate');
  assert.equal(normalizeQuanliAction('nhập hàng'), 'supply');
  assert.equal(normalizeQuanliAction('xoa dịu'), 'relief');
  assert.equal(normalizeQuanliAction('nạp'), 'deposit');
  assert.equal(normalizeQuanliAction('rút'), 'withdraw');
  assert.equal(normalizeQuanliAction('tiêu vặt'), 'allowance');
  assert.equal(normalizeQuanliAction('nhật ký'), 'logs');

  assert.equal(normalizeUpgradeAxis('Hiệu suất'), 'eff');
  assert.equal(normalizeUpgradeAxis('1'), 'eff');
  assert.equal(normalizeUpgradeAxis('eff'), 'eff');
  assert.equal(normalizeUpgradeAxis('Danh tiếng'), 'rep');
  assert.equal(normalizeUpgradeAxis('2'), 'rep');
  assert.equal(normalizeUpgradeAxis('Sức chứa'), 'cap');
  assert.equal(normalizeUpgradeAxis('3'), 'cap');
  assert.equal(normalizeUpgradeAxis('scale'), 'cap');

  assert.equal(normalizeShopTypeInput('Trà Sữa'), 'milk_tea');
  assert.equal(normalizeShopTypeInput('tra sua'), 'milk_tea');
  assert.equal(normalizeShopTypeInput('1'), 'milk_tea');
  assert.equal(normalizeShopTypeInput('shop_milk_tea'), 'milk_tea');
  assert.equal(normalizeShopTypeInput('Thịt Nướng'), 'bbq_meat');
  assert.equal(normalizeShopTypeInput('Nướng BBQ'), 'bbq_meat');
  assert.equal(normalizeShopTypeInput('2'), 'bbq_meat');
  assert.equal(normalizeShopTypeInput('shop_bbq'), 'bbq_meat');

  assert.equal(normalizeAllowanceMode('Tắt'), 'off');
  assert.equal(normalizeAllowanceMode('0'), 'off');
  assert.equal(normalizeAllowanceMode('Tối thiểu'), 'min');
  assert.equal(normalizeAllowanceMode('1'), 'min');
  assert.equal(normalizeAllowanceMode('Vừa đủ'), 'cp');
  assert.equal(normalizeAllowanceMode('Cân bằng'), 'cp');
  assert.equal(normalizeAllowanceMode('2'), 'cp');
  assert.equal(normalizeAllowanceMode('Tối đa'), 'max');
  assert.equal(normalizeAllowanceMode('3'), 'max');
});

test('getQuanliHub and performQuanliAction work end-to-end with 100% Vietnamese inputs', async () => {
  const uid = '900000000000000066';
  __resetQuanliTestStore({});
  __seedQuanliTestUser(uid, {
    user: { user_id: uid, username: 'VietTester', level: 50, linh_thach: 100000, farm_essence: 100 },
    pets: [{ pet_id: 11, pet_type: 'hoa_linh_tieu_ho', pet_name: 'Hỏa Linh Hồ', is_active: true, status: 'ready' }],
    shops: [{ shop_id: 1, user_id: uid, slot_index: 1, shop_type: 'milk_tea', eff_level: 1, rep_level: 1, cap_level: 1, condition_pct: 60 }],
  });

  try {
    const hub = await getQuanliHub(uid);
    assert.equal(hub.success, true);
    assert.match(hub.description, /Hiệu suất/);
    assert.match(hub.description, /Danh tiếng/);
    assert.match(hub.description, /Sức chứa/);
    assert.match(hub.description, /Độ bền/);
    assert.match(hub.description, /Tự Động Bảo Dưỡng/);
    assert.equal(/E1\/R1\/C1/.test(hub.description), false);

    const upRes = await performQuanliAction(uid, { action: 'nâng cấp', shop_id: '1', axis: 'Sức chứa' });
    assert.equal(upRes.success, true);

    const mRes = await performQuanliAction(uid, { action: 'bảo dưỡng', shop_id: '1' });
    assert.equal(mRes.success, true);

    const amRes = await performQuanliAction(uid, { action: 'tự động bảo dưỡng' });
    assert.equal(amRes.success, true);
    assert.equal(amRes.auto_maintain, true);

    const alRes = await performQuanliAction(uid, { action: 'tiêu vặt', mode: 'Tối đa' });
    assert.equal(alRes.success, true);
  } finally {
    __resetQuanliTestStore();
  }
});

test('buildQuanliV21Command builds valid 100% Vietnamese menu with unique api_action names', () => {
  const cmd = buildQuanliV21Command();
  const els = cmd.elements || cmd;
  assert.deepEqual(validateGraph(els), []);

  const serialized = JSON.stringify(els);
  assert.equal(FORBIDDEN_UNICODE_EMOJI_RE.test(serialized), false);
  for (const forbidden of [
    'upgrade/renovate/assign_staff',
    'cap | scale | shop_bbq',
    'off/min/cp/max',
    'deposit/withdraw/allowance',
  ]) {
    assert.equal(serialized.includes(forbidden), false, `Found English modal hint: ${forbidden}`);
  }

  const apiNames = els
    .filter((e) => e.type === 'action' && e.data?.data?.type === 'api_action')
    .map((e) => e.data.data.name);
  assert.equal(new Set(apiNames).size, apiNames.length, 'Every api_action block must have a unique name');
});
