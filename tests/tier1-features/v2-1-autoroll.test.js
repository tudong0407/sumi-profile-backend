import test from 'node:test';
import assert from 'node:assert/strict';
import { autoRollGacha, clearAutoRollCooldownForTest } from '../../src/services/economyService.js';
import { buildAutoRollV21Command } from '../../scripts/deploy_v2_1_botghost.mjs';
import { validateGraph } from '../../scripts/ga_builder_lib.mjs';

const FORBIDDEN_UNICODE_EMOJI_RE = /[\u{1F300}-\u{1FAFF}]/u;

test('autoRollGacha stops on target hit, charges +5% surcharge on LT rolls, and 0% on ticket rolls', async () => {
  clearAutoRollCooldownForTest();
  let calls = 0;
  let simBalance = 50000;
  const res = await autoRollGacha('900000000000000088', {
    pool: 'equipment',
    target: 'mythic',
    maxRolls: 100,
    reserveLt: 1000,
    skipCooldown: true,
    testCtx: {
      getBalance: async () => simBalance,
      deductFee: async (feeLt) => { simBalance -= feeLt; return simBalance; },
      countUnownedUnique: async () => 5,
      runBatch: async (batchCount) => {
        calls += 1;
        assert.equal(batchCount, 10);
        simBalance -= 1000;
        if (calls === 2) {
          return {
            success: true,
            paid_with: 'linh_thach',
            cost: 1000,
            refund_linh_thach: 0,
            autosell_linh_thach: 100,
            linh_thach: simBalance,
            add_role_ids: [],
            results: [{ item_id: 'weapon_mythic_1', name: 'Thần Kiếm', rarity_key: 'mythic' }],
          };
        }
        return {
          success: true,
          paid_with: 'linh_thach',
          cost: 1000,
          refund_linh_thach: 0,
          autosell_linh_thach: 50,
          linh_thach: simBalance,
          add_role_ids: [],
          results: [{ item_id: 'weapon_common_1', name: 'Kiếm Gỗ', rarity_key: 'common' }],
        };
      },
    },
  });

  assert.equal(res.success, true);
  assert.equal(res.target_hit, true);
  assert.equal(res.rolls_executed, 20);
  assert.equal(res.base_lt_spent, 2000);
  assert.equal(res.surcharge_lt, 200); // 10% of 2000 (Ver 2.7)
  assert.equal(res.total_lt_spent, 2200);
  assert.equal(simBalance, 50000 - 2000 - 200);

  // Ticket rolls incur 0 surcharge
  let tBalance = 1000;
  const ticketRes = await autoRollGacha('900000000000000089', {
    pool: 'pet',
    target: 'epic',
    maxRolls: 100,
    useTicket: true,
    skipCooldown: true,
    testCtx: {
      getBalance: async () => tBalance,
      deductFee: async (feeLt) => { tBalance -= feeLt; return tBalance; },
      countUnownedUnique: async () => 5,
      runBatch: async () => ({
        success: true,
        paid_with: 'gacha_ticket_pet',
        cost: 0,
        refund_linh_thach: 0,
        autosell_linh_thach: 0,
        linh_thach: tBalance,
        add_role_ids: [],
        results: [{ pet_type: 'pet_epic_1', name: 'Linh Thú Tiên Phẩm', rarity_key: 'epic' }],
      }),
    },
  });
  assert.equal(ticketRes.success, true);
  assert.equal(ticketRes.surcharge_lt, 0);
  assert.equal(tBalance, 1000);
});

test('autoRollGacha pre-flight rejects unique target when 0 unowned unique slots remain with 0 LT spent', async () => {
  clearAutoRollCooldownForTest();
  let ran = false;
  const res = await autoRollGacha('900000000000000090', {
    pool: 'domain',
    target: 'unique',
    maxRolls: 100,
    skipCooldown: true,
    testCtx: {
      getBalance: async () => 50000,
      deductFee: async () => 50000,
      countUnownedUnique: async () => 0,
      runBatch: async () => { ran = true; return { success: true, results: [] }; },
    },
  });
  assert.equal(res.success, false);
  assert.equal(ran, false);
  assert.equal(res.total_lt_spent || 0, 0);
});

test('autoRollGacha respects reserveLt, maxRolls, permanent_role target, and 15s cooldown', async () => {
  clearAutoRollCooldownForTest();
  let bal = 2500;
  const r1 = await autoRollGacha('900000000000000091', {
    pool: 'role',
    target: 'permanent_role',
    maxRolls: 100,
    reserveLt: 2000,
    now: new Date('2026-12-03T10:00:00Z'),
    testCtx: {
      getBalance: async () => bal,
      deductFee: async (f) => { bal -= f; return bal; },
      countUnownedUnique: async () => 1,
      runBatch: async (cnt) => {
        bal -= cnt * 100;
        return {
          success: true,
          paid_with: 'linh_thach',
          cost: cnt * 100,
          refund_linh_thach: 0,
          autosell_linh_thach: 0,
          linh_thach: bal,
          add_role_ids: ['123456'],
          results: [{ role_id: '123456', name: 'Role Vĩnh Viễn', duration_days: null, is_permanent: true, rarity_key: 'mythic' }],
        };
      },
    },
  });
  assert.equal(r1.success, true);
  assert.equal(r1.target_hit, true);
  assert.equal(r1.add_role_csv, '123456');

  // Cooldown within 15s blocks immediate second call
  const cdRes = await autoRollGacha('900000000000000091', {
    pool: 'role',
    target: 'permanent_role',
    now: new Date('2026-12-03T10:00:05Z'),
    testCtx: { getBalance: async () => 50000, countUnownedUnique: async () => 1, runBatch: async () => ({}) },
  });
  assert.equal(cdRes.success, false);
  assert.match(cdRes.message, /chờ/i);
});

test('buildAutoRollV21Command builds valid BotGhost graph with unique api_action names and 0 Unicode emojis', () => {
  const cmd = buildAutoRollV21Command();
  const els = cmd.elements || cmd;
  assert.deepEqual(validateGraph(els), []);
  const serialized = JSON.stringify(els);
  assert.equal(FORBIDDEN_UNICODE_EMOJI_RE.test(serialized), false);
  const apiNames = els
    .filter((e) => e.type === 'action' && e.data?.data?.type === 'api_action')
    .map((e) => e.data.data.name);
  assert.equal(new Set(apiNames).size, apiNames.length);
});
