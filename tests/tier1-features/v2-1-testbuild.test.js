import test from 'node:test';
import assert from 'node:assert/strict';
import { runBuildTest, clearBuildTestCooldownForTest } from '../../src/services/buildTestService.js';
import { buildTestBuildV21Command } from '../../scripts/deploy_v2_1_botghost.mjs';
import { validateGraph } from '../../scripts/ga_builder_lib.mjs';

const FORBIDDEN_UNICODE_EMOJI_RE = /[\u{1F300}-\u{1FAFF}]/u;

function makeMockBuildTestData() {
  return {
    user: {
      user_id: '900000000000000077',
      username: 'BuildTester',
      level: 80,
      linh_thach: 12345,
      active_loadout_slot: 1,
    },
    pets: [
      {
        pet_id: 1,
        pet_type: 'hong_mong_cuu_vy_tien',
        pet_name: 'Hồng Mông Cửu Vĩ Tiên',
        level: 80,
        star: 10,
        is_evolved: true,
        is_hon_nguyen: false,
        is_active: true,
        status: 'exploring',
        enchant_grade: 'S',
      },
      {
        pet_id: 2,
        pet_type: 'linh_tieu_ngan_hac_co',
        pet_name: 'Linh Tiêu Ngân Hạc Cơ',
        level: 80,
        star: 10,
        is_evolved: true,
        is_hon_nguyen: false,
        is_active: false,
        status: 'ready',
        enchant_grade: 'A',
      },
    ],
    items: [
      { id: 10, item_id: 'weapon_mythic_1', enchant_grade: 'S', is_evolved: true, quantity: 1 },
      { id: 11, item_id: 'weapon_common_1', enchant_grade: 'D', is_evolved: false, quantity: 1 },
    ],
    domains: [
      { entity_kind: 'domain', entity_id: 'kiem_vuc_cuu_thien', quantity: 1 },
    ],
    loadouts: [
      {
        slot_index: 1,
        is_initialized: true,
        pet_id: '1',
        pet_type: 'hong_mong_cuu_vy_tien',
        weapon_id: 'weapon_mythic_1',
        gem_id: null,
        soul_id: null,
        domain_id: 'kiem_vuc_cuu_thien',
        sense_id: null,
        realm_id: null,
      },
      {
        slot_index: 2,
        is_initialized: true,
        pet_id: '1',
        pet_type: 'hong_mong_cuu_vy_tien',
        weapon_id: 'weapon_common_1',
        gem_id: null,
        soul_id: null,
        domain_id: null,
        sense_id: null,
        realm_id: null,
      },
      {
        slot_index: 3,
        is_initialized: true,
        pet_id: '2',
        pet_type: 'linh_tieu_ngan_hac_co',
        weapon_id: 'weapon_mythic_1',
        gem_id: null,
        soul_id: null,
        domain_id: null,
        sense_id: null,
        realm_id: null,
      },
    ],
  };
}

test('runBuildTest rejects identical slots and uninitialized loadouts cleanly', async () => {
  clearBuildTestCooldownForTest();
  const td = makeMockBuildTestData();
  const sameRes = await runBuildTest('900000000000000077', { slotA: 1, slotB: 1, testData: td, skipCooldown: true });
  assert.equal(sameRes.success, false);
  assert.match(sameRes.message, /khác nhau/i);

  td.loadouts = td.loadouts.filter((l) => l.slot_index !== 2);
  const emptyRes = await runBuildTest('900000000000000077', { slotA: 1, slotB: 2, testData: td, skipCooldown: true });
  assert.equal(emptyRes.success, false);
  assert.match(emptyRes.message, /Bộ 2|chưa/i);
});

test('runBuildTest single mode compares same-pet different-gear loadouts without mutating LT', async () => {
  clearBuildTestCooldownForTest();
  const td = makeMockBuildTestData();
  const res = await runBuildTest('900000000000000077', {
    slotA: 1,
    slotB: 2,
    mode: 'single',
    testData: td,
    skipCooldown: true,
  });
  assert.equal(res.success, true);
  assert.equal(res.mode, 'single');
  assert.ok([1, 2].includes(res.winner_slot));
  assert.match(res.image_url, /^https?:\/\//);
  assert.match(res.web_log_url, /^https?:\/\//);
  assert.match(res.description, /Bộ 1/);
  assert.match(res.description, /Bộ 2/);
  assert.equal(td.user.linh_thach, 12345);
});

test('runBuildTest series10 runs 10 balanced-seat matches quickly with sample card & web log', async () => {
  clearBuildTestCooldownForTest();
  const td = makeMockBuildTestData();
  const t0 = Date.now();
  const res = await runBuildTest('900000000000000077', {
    slotA: 1,
    slotB: 3,
    mode: 'series10',
    testData: td,
    skipCooldown: true,
  });
  const elapsed = Date.now() - t0;
  assert.equal(res.success, true);
  assert.equal(res.mode, 'series10');
  assert.equal(res.wins_a + res.wins_b, 10);
  assert.equal(res.win_rate_a_pct + res.win_rate_b_pct, 100);
  assert.ok(res.avg_turns > 0);
  assert.match(res.image_url, /^https?:\/\//);
  assert.match(res.web_log_url, /^https?:\/\//);
  assert.ok(elapsed < 3000, `Expected < 3000ms, took ${elapsed}ms`);
});

test('runBuildTest series10 awards 10-0 to dominant build (regression for attackerWon vs winnerRole)', async () => {
  clearBuildTestCooldownForTest();
  const td = {
    user: {
      user_id: '900000000000000078',
      username: 'DominantTester',
      level: 100,
      linh_thach: 50000,
      active_loadout_slot: 1,
    },
    pets: [
      {
        pet_id: 1,
        pet_type: 'hon_don_chi_to_long',
        pet_name: 'Hỗn Độn Chi Tổ Long',
        level: 100,
        star: 10,
        is_evolved: true,
        is_hon_nguyen: true,
        is_active: true,
        status: 'ready',
        enchant_grade: 'S',
      },
      {
        pet_id: 2,
        pet_type: 'hoa_thach_nham_nham',
        pet_name: 'Hóa Thạch Nham Nham Thú',
        level: 1,
        star: 1,
        is_evolved: false,
        is_hon_nguyen: false,
        is_active: false,
        status: 'ready',
        enchant_grade: 'D',
      },
    ],
    items: [
      { id: 10, item_id: 'weapon_mythic_1', enchant_grade: 'S', is_evolved: true, quantity: 1 },
      { id: 11, item_id: 'gem_mythic_1', enchant_grade: 'S', is_evolved: false, quantity: 1 },
      { id: 12, item_id: 'soul_mythic_1', enchant_grade: 'S', is_evolved: false, quantity: 1 },
    ],
    domains: [
      { entity_kind: 'domain', entity_id: 'domain_unique_1', quantity: 1 },
      { entity_kind: 'sense', entity_id: 'sense_unique_1', quantity: 1 },
      { entity_kind: 'realm', entity_id: 'realm_unique_1', quantity: 1 },
    ],
    loadouts: [
      {
        slot_index: 1,
        is_initialized: true,
        pet_id: '1',
        pet_type: 'hon_don_chi_to_long',
        weapon_id: 'weapon_mythic_1',
        gem_id: 'gem_mythic_1',
        soul_id: 'soul_mythic_1',
        domain_id: 'domain_unique_1',
        sense_id: 'sense_unique_1',
        realm_id: 'realm_unique_1',
      },
      {
        slot_index: 2,
        is_initialized: true,
        pet_id: '2',
        pet_type: 'hoa_thach_nham_nham',
        weapon_id: null,
        gem_id: null,
        soul_id: null,
        domain_id: null,
        sense_id: null,
        realm_id: null,
      },
    ],
  };

  const res = await runBuildTest('900000000000000078', {
    slotA: 1,
    slotB: 2,
    mode: 'series10',
    testData: td,
    skipCooldown: true,
  });
  assert.equal(res.success, true);
  assert.equal(res.mode, 'series10');
  assert.equal(res.wins_a, 10, `Expected dominant Slot 1 to win 10/10, got ${res.wins_a}-${res.wins_b}`);
  assert.equal(res.wins_b, 0);
  assert.equal(res.win_rate_a_pct, 100);
  assert.equal(res.win_rate_b_pct, 0);
});

test('buildTestBuildV21Command builds valid BotGhost graph with unique api_action names', () => {
  const cmd = buildTestBuildV21Command();
  const els = cmd.elements || cmd;
  assert.deepEqual(validateGraph(els), []);
  const serialized = JSON.stringify(els);
  assert.equal(FORBIDDEN_UNICODE_EMOJI_RE.test(serialized), false);
  const apiNames = els
    .filter((e) => e.type === 'action' && e.data?.data?.type === 'api_action')
    .map((e) => e.data.data.name);
  assert.equal(new Set(apiNames).size, apiNames.length);
});
