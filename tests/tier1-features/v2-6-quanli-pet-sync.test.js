/**
 * tests/tier1-features/v2-6-quanli-pet-sync.test.js
 * Regression suite verifying 100% /quanli <-> /pet synchronization:
 * - Opening /pet first on a new VN day runs lazy pet shopping/allowance settlement
 *   and displays the exact same Ví Bé, Quỹ Khóa V2.0, Độ Khó Chịu, and Vietnamese
 *   Tự động label (Tắt / Tối thiểu / Vừa đủ / Tối đa) as /quanli.
 * - interactWithPet & giftToPet (which already hold withGlobalUserLock) do NOT deadlock
 *   when fetching settled quanli state.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  __resetQuanliTestStore,
  __getQuanliTestState,
  getQuanliHub,
  togglePetAllowance,
  formatAllowanceModeVi,
} from '../../src/services/quanliService.js';
import {
  __resetPetBondTestStore,
  getPetBondHub,
  interactWithPet,
  giftToPet,
} from '../../src/services/petBondService.js';

const EMOJI_RE = /\p{Extended_Pictographic}/u;

test('1. formatAllowanceModeVi maps all internal modes to clean Vietnamese labels', () => {
  assert.equal(formatAllowanceModeVi('off'), 'Tắt');
  assert.equal(formatAllowanceModeVi('min'), 'Tối thiểu');
  assert.equal(formatAllowanceModeVi('cp'), 'Vừa đủ');
  assert.equal(formatAllowanceModeVi('max'), 'Tối đa');
  assert.equal(formatAllowanceModeVi('CP'), 'Vừa đủ');
  assert.equal(formatAllowanceModeVi(''), 'Tắt');
});

test('2. Opening /pet first settles stale pet wallet identically to /quanli & prevents mutex deadlock on interact/gift', async (t) => {
  t.after(() => {
    __resetQuanliTestStore(null);
    __resetPetBondTestStore(null);
  });

  const uid = '941676836142874694';
  const yesterdayIso = '2026-12-09T15:00:00.000Z'; // 2026-12-09 22:00 UTC+7
  const nowToday = new Date('2026-12-10T16:05:00.000Z'); // 2026-12-10 23:05 UTC+7

  const seededPet = {
    pet_id: 4346,
    pet_type: 'thai_am_ngoc_tho_tien',
    pet_name: 'Thái Âm Ngọc Thố Tiên (Chân Thần)',
    level: 80,
    star: 10,
    is_active: true,
    is_evolved: true,
    is_hon_nguyen: false,
    status: 'ready',
    wallet_lt: 25000,
    grace_free_lt: 25000,
    auto_allowance_mode: 'cp',
    auto_allowance_daily: 6272,
    auto_allowance_last_date: '2026-12-09',
    discontent: 0,
    last_shopping_settled_at: yesterdayIso,
    affection_tier: 9,
    affection_points: 9500,
  };

  __resetQuanliTestStore({
    [uid]: {
      username: 'thanh',
      level: 43,
      linh_thach: 259525,
      farm_essence: 200,
      profile: { locked_pet_wallet_lt: 0, vacation_mode: false },
      pets: [{ ...seededPet }],
      shops: [],
    },
  });

  __resetPetBondTestStore({
    [uid]: {
      username: 'thanh',
      level: 43,
      linh_thach: 259525,
      farm_essence: 200,
      pets: [{ ...seededPet }],
      inventory: { pet_bond_card: 2 },
    },
  });

  // Step A: Call /pet FIRST on the new day (before /quanli has ever been opened today)
  const petHub = await getPetBondHub(uid, { now: nowToday });
  assert.equal(petHub.success, true);

  // Step B: Call /quanli right after
  const quanliHub = await getQuanliHub(uid, { now: nowToday });
  assert.equal(quanliHub.success, true);

  // Both must have settled the 2026-12-10 shopping spend (wallet_lt < 25000) and match 100%!
  assert.ok(
    petHub.quanli.wallet_lt < 25000,
    `Expected /pet to trigger lazy settlement and deduct daily shopping spend from 25000, got ${petHub.quanli.wallet_lt}`,
  );
  assert.equal(petHub.quanli.wallet_lt, quanliHub.active_pet_state.wallet_lt);
  assert.equal(petHub.quanli.locked_wallet_lt, quanliHub.active_pet_state.locked_wallet_lt);
  assert.equal(petHub.quanli.discontent, quanliHub.active_pet_state.discontent);
  assert.equal(petHub.quanli.auto_allowance_mode, 'cp');
  assert.equal(petHub.quanli.auto_allowance_label, 'Vừa đủ');

  // Both embeds show friendly Vietnamese "Vừa đủ" (never raw cryptic "CP") and zero Unicode emojis
  const expectedWalletStr = petHub.quanli.wallet_lt.toLocaleString('vi-VN');
  assert.match(petHub.description, new RegExp(`Ví Bé \\(\\*\\*Thái Âm Ngọc Thố Tiên \\(Chân Thần\\)\\*\\*\\): \\*\\*${expectedWalletStr.replace(/\./g, '\\.')} LT\\*\\*`));
  assert.match(petHub.description, /Tự động: \*\*Vừa đủ\*\*/);
  assert.ok(!/Tự động: \*\*CP\*\*/.test(petHub.description), 'Raw CP label must not appear in /pet embed');

  assert.match(quanliHub.description, new RegExp(`Ví Bé: \\*\\*${expectedWalletStr.replace(/\./g, '\\.')} LT\\*\\*`));
  assert.match(quanliHub.description, /Tự động: \*\*Vừa đủ\*\*/);

  assert.equal(EMOJI_RE.test(petHub.description.replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, '')), false);
  assert.equal(EMOJI_RE.test(quanliHub.description.replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, '')), false);

  // Step C: Verify togglePetAllowance formats Vietnamese label too
  const toggleRes = await togglePetAllowance(uid, 'cp');
  assert.equal(toggleRes.success, true);
  assert.match(toggleRes.message, /\*\*Vừa đủ\*\*/);
  assert.ok(!/`CP`/.test(toggleRes.message));

  // Step D: Verify interactWithPet and giftToPet (inside withGlobalUserLock) do NOT deadlock
  const t0 = Date.now();
  const interRes = await interactWithPet(uid, 'pat', { now: new Date(nowToday.getTime() + 60_000) });
  assert.equal(interRes.success, true);
  assert.equal(interRes.quanli.wallet_lt, quanliHub.active_pet_state.wallet_lt);

  const giftRes = await giftToPet(uid, 'pet_bond_card', 1, { now: new Date(nowToday.getTime() + 120_000) });
  assert.equal(giftRes.success, true);
  assert.equal(giftRes.quanli.wallet_lt, quanliHub.active_pet_state.wallet_lt);
  assert.ok(Date.now() - t0 < 2000, 'interactWithPet & giftToPet must complete without mutex deadlock');

  const qState = __getQuanliTestState(uid);
  assert.equal(qState.pets[0].wallet_lt, petHub.quanli.wallet_lt);
});
