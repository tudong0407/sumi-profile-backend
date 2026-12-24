import test from 'node:test';
import assert from 'node:assert/strict';

import {
  V31_UPDATE_GIFT_BUNDLE,
  resolveUpdateAckBundle,
  acknowledgeUpdate,
  __resetUpdateGateTestStore,
  __getUpdateGateTestState,
} from '../../src/services/updateGateService.js';
import { __resetQuanliTestStore } from '../../src/services/quanliService.js';

const ELIGIBLE_USER_ID = '1000000000000000001';
const LOW_LVL_USER_ID = '1000000000000000002';

test('Ver 3.1 Noel 2026 (Gói 2) bundle matches exact approved specification', () => {
  const b = resolveUpdateAckBundle('3.1');
  assert.equal(b.linh_thach, 30000);
  assert.equal(b.locked_pet_wallet_lt, 30000);
  assert.equal(b.signature_tickets, 15);
  assert.equal(b.santhu_ma_hon_tinh, 30);
  assert.equal(b.santhu_lure_count, 2);
  assert.equal(b.santhu_lure_charges, 40);
  assert.equal(b.red_gold_crystals, 0);

  const byId = Object.fromEntries(b.items.map((it) => [it.item_id, it]));
  assert.equal(byId.potion_luck_supreme?.quantity, 1);
  assert.equal(byId.tower_reset_card?.quantity, 3);
  assert.equal(byId.team_tower_reset_card?.quantity, 3);
  assert.equal(byId.dungeon_reset_card?.quantity, 1);
  assert.equal(byId.tournament_reset_card?.quantity, 1);
  assert.equal(byId.wish_silk_ribbon?.quantity, 2);
  assert.equal(byId.frost_crystal?.item_category, 'avatar_frame');
  assert.equal(byId.frost_crystal?.quantity, 1);
  assert.equal(V31_UPDATE_GIFT_BUNDLE.items.length, 7);
});

test('Ver 3.1 Noel 2026 acknowledgeUpdate enforces anti-clone, grants all rewards cleanly, and is idempotent', async () => {
  __resetQuanliTestStore({});
  __resetUpdateGateTestStore({
    [ELIGIBLE_USER_ID]: {
      level: 25,
      linh_thach: 1000,
      last_seen_update_version: '3.0',
      last_active: new Date().toISOString(),
    },
    [LOW_LVL_USER_ID]: {
      level: 5,
      linh_thach: 100,
      last_seen_update_version: '3.0',
      last_active: new Date().toISOString(),
    },
  });

  try {
    const res = await acknowledgeUpdate(ELIGIBLE_USER_ID, { version: '3.1', grantStarterTl: false });
    assert.equal(res.success, true);
    assert.equal(res.gift_eligible, true);
    assert.equal(res.already_acknowledged, false);
    assert.equal(res.granted_lt, 30000);
    assert.equal(res.granted_locked_pet_wallet_lt, 30000);
    assert.equal(res.granted_signature_tickets, 15);
    assert.equal(res.granted_santhu_ma_hon_tinh, 30);
    assert.equal(res.granted_santhu_lure_charges, 40);

    const st = __getUpdateGateTestState(ELIGIBLE_USER_ID);
    assert.equal(st.user.linh_thach, 31000);
    assert.equal(st.user.signature_tickets, 15);
    assert.equal(st.user.santhu_ma_hon_tinh, 30);
    assert.equal(st.user.santhu_lure_charges, 40);
    assert.equal(st.inventory.tower_reset_card, 3);
    assert.equal(st.inventory.team_tower_reset_card, 3);
    assert.equal(st.inventory.dungeon_reset_card, 1);
    assert.equal(st.inventory.tournament_reset_card, 1);
    assert.equal(st.inventory.potion_luck_supreme, 1);
    assert.equal(st.inventory.wish_silk_ribbon, 2);

    // Repeat ack must be idempotent (0 double-grant)
    const dup = await acknowledgeUpdate(ELIGIBLE_USER_ID, { version: '3.1', grantStarterTl: false });
    assert.equal(dup.success, true);
    assert.equal(dup.already_acknowledged, true);
    assert.equal(dup.granted_lt, 0);
    assert.equal(dup.granted_signature_tickets, 0);
    assert.equal(dup.granted_santhu_ma_hon_tinh, 0);

    // Low-level user still unlocks gameplay with 0 gift
    const low = await acknowledgeUpdate(LOW_LVL_USER_ID, { version: '3.1', grantStarterTl: false });
    assert.equal(low.success, true);
    assert.equal(low.gift_eligible, false);
    assert.equal(low.granted_lt, 0);
    assert.equal(low.granted_signature_tickets, 0);
    assert.equal(low.granted_santhu_ma_hon_tinh, 0);
  } finally {
    __resetUpdateGateTestStore(null);
    __resetQuanliTestStore(null);
  }
});
