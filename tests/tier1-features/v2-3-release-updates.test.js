import test from 'node:test';
import assert from 'node:assert/strict';
import LZString from 'lz-string';

import {
  LATEST_VERSION,
  CURRENT_UPDATE_VERSION,
  V23_CHANGELOG,
  CHANGELOGS,
  getChangelogPayload,
  getUpdateAckBundle,
  getUpdateAckReward,
} from '../../src/data/changelogs.js';
import {
  checkUpdateGate,
  acknowledgeUpdate,
  __resetUpdateGateTestStore,
  __getUpdateGateTestState,
} from '../../src/services/updateGateService.js';
import { WIKI_METADATA } from '../../src/services/wikiService.js';
import { buildUpdatesV22Command, ACK_BTN_V23_LABEL } from '../../scripts/deploy_v2_2_wave5_botghost.mjs';
import {
  patchCommandV22ToV23AckLabels,
  findStaleV22AckRefsInInventory,
  buildReleaseBumpPlanFromInventory,
} from '../../scripts/deploy_v2_3_release_bump_botghost.mjs';
import { UPDATE_GATE_DONE_TITLE_V23 } from '../../scripts/ga_builder_lib.mjs';

const UNICODE_EMOJI_RE = /(?:\p{Extended_Pictographic}|\uFE0F)/u;
const WINRATE_LEAK_RE = /45%|55%/;

test('1. V23_CHANGELOG historical integrity & /updates v2.3 reward bundle (+2.000 LT + 3x fish_feed_basic)', () => {
  assert.equal(LATEST_VERSION, '2.7');
  assert.equal(CURRENT_UPDATE_VERSION, '2.7');
  assert.equal(WIKI_METADATA.version, '2.7');
  assert.ok(CHANGELOGS.includes(V23_CHANGELOG));
  assert.equal(V23_CHANGELOG.version, '2.3');
  assert.equal(getUpdateAckReward('2.3'), 2000);

  const bundle = getUpdateAckBundle('2.3');
  assert.equal(bundle.linh_thach, 2000);
  assert.equal(bundle.items.length, 1);
  assert.equal(bundle.items[0].item_id, 'fish_feed_basic');
  assert.equal(bundle.items[0].quantity, 3);
  assert.equal(bundle.items[0].ignore_cap, true);
  assert.match(bundle.summary, /2\.000 LT/);
  assert.match(bundle.summary, /Cám Linh Thảo/);

  const p1 = getChangelogPayload('2.3', 1);
  const p2 = getChangelogPayload('2.3', 2);
  assert.equal(p1.success, true);
  assert.equal(p2.success, true);
  assert.equal(p1.total_pages, 2);
  assert.equal(p1.latest_version, '2.7');
  assert.ok(p1.description.length < 3950);
  assert.ok(p2.description.length < 3950);

  const combined = [V23_CHANGELOG.title, V23_CHANGELOG.summary, p1.title, p1.description, p2.title, p2.description].join('\n');
  assert.equal(UNICODE_EMOJI_RE.test(combined), false, 'V23_CHANGELOG must have 0 Unicode emojis');
  assert.equal(WINRATE_LEAK_RE.test(combined), false, 'V23_CHANGELOG must have 0 45%/55% leaks');
  assert.equal(/\u00A0\u00A0\u00A0\u00A0↳/.test(combined), false, 'V23_CHANGELOG must use single-level ↳ only');
  assert.equal(/\(1h\)|\(6h\)|Web Log 6h|TTL 6 giờ/i.test(combined), false, 'V23_CHANGELOG must avoid stale 6h tournament labels');
});

test('2. acknowledgeUpdate grants latest v2.7 (+2x wish_silk_ribbon, 0 LT) and guards duplicate claims', async () => {
  const uid = '757091869183311872';
  __resetUpdateGateTestStore({
    [uid]: {
      level: 50,
      linh_thach: 1000,
      red_gold_crystals: 0,
      last_seen_update_version: '2.6',
      inventory: { fish_feed_basic: 199 },
    },
  });
  try {
    const gate = await checkUpdateGate(uid);
    assert.equal(gate.version, '2.7');

    const [ack1, ack2] = await Promise.all([acknowledgeUpdate(uid), acknowledgeUpdate(uid)]);
    assert.equal((ack1.granted_lt || 0) + (ack2.granted_lt || 0), 0);
    assert.equal((ack1.granted_tt || 0) + (ack2.granted_tt || 0), 0);
    const totalRibbons = (ack1.granted_items?.[0]?.quantity || 0) + (ack2.granted_items?.[0]?.quantity || 0);
    assert.equal(totalRibbons, 2);

    const state = __getUpdateGateTestState(uid);
    assert.equal(state.user.last_seen_update_version, '2.7');
    assert.equal(state.user.linh_thach, 1000);
    assert.equal(state.user.red_gold_crystals, 0);
    assert.equal(state.inventory.wish_silk_ribbon, 2);
    assert.equal(state.inventory.fish_feed_basic, 199);

    const dup = await acknowledgeUpdate(uid);
    assert.equal(dup.already_acknowledged, true);
    assert.equal(dup.granted_lt, 0);
    assert.deepEqual(dup.granted_items, []);
  } finally {
    __resetUpdateGateTestStore(null);
  }
});

test('3. BotGhost /updates builder (20 versions v2.6..v1.1), patchCommandV22ToV23AckLabels idempotency & non-ack preservation', () => {
  assert.match(ACK_BTN_V23_LABEL, /v2\.6/);
  assert.match(UPDATE_GATE_DONE_TITLE_V23, /v2\.6/);

  const upd = buildUpdatesV22Command();
  const sel = upd.elements.find((e) => e.id === 'sel_upds_ver');
  const opts = sel?.data?.data?.basic_options || [];
  assert.equal(opts.length, 20, 'History dropdown should list all 20 versions (v2.6 .. v1.1)');
  assert.equal(opts[0].value, '2.6');
  assert.equal(opts[1].value, '2.5');
  assert.ok(upd.elements.some((e) => e.id === 'upds_btn_wiki_0'), 'Must keep upds_btn_wiki_0');

  const syntheticCmd = [
    { id: 'root', type: 'root', position: { x: 0, y: 0 }, data: { title: 'shop', data: { command_type: 'slash', validated: true } } },
    {
      id: 'sh_gate_btn',
      type: 'advMessageButton',
      position: { x: 0, y: 100 },
      data: { data: { label: 'Xác Nhận Đã Đọc & Nhận Quà v2.2', style: 'SUCCESS', validated: true } },
    },
    {
      id: 'sh_gate_done_msg',
      type: 'action',
      position: { x: 0, y: 200 },
      data: {
        data: {
          type: 'advanced_message',
          validated: true,
          message: {
            embeds: [{
              title: '<a:su_sparkle:1573411649543737426> ĐÃ XÁC NHẬN CẬP NHẬT v2.2',
              description: '2.200 LT • Linh Phẩm',
              thumbnail: { url: 'https://api.thodong.com/api/profile/{user_id}.webp?v=2.2' },
            }],
          },
        },
      },
    },
    {
      id: 'svg_icon',
      type: 'action',
      position: { x: 0, y: 300 },
      data: { data: { validated: true, d: 'M256.12 245.96c-13.25 0-24 10.74-24 24 2.24z' } },
    },
  ];

  const pass1 = patchCommandV22ToV23AckLabels(syntheticCmd);
  assert.equal(pass1.changed, true);
  assert.equal(pass1.patchedStrings, 2);
  assert.equal(pass1.elements[1].data.data.label, 'Xác Nhận Đã Đọc & Nhận Quà v2.3');
  assert.equal(pass1.elements[2].data.data.message.embeds[0].title, '<a:su_sparkle:1573411649543737426> ĐÃ XÁC NHẬN CẬP NHẬT v2.3');
  assert.equal(pass1.elements[2].data.data.message.embeds[0].description, '2.200 LT • Linh Phẩm', 'Must NOT alter 2.200 LT prices');
  assert.match(pass1.elements[2].data.data.message.embeds[0].thumbnail.url, /\?v=2\.2$/, 'Must NOT alter query ?v=2.2');
  assert.match(pass1.elements[3].data.data.d, /2\.24z$/, 'Must NOT alter SVG icon path coordinates');

  const pass2 = patchCommandV22ToV23AckLabels(pass1.elements);
  assert.equal(pass2.changed, false, 'patchCommandV22ToV23AckLabels must be idempotent');

  const postInv = {
    slash: [
      { name: 'updates', compressed_tree: LZString.compressToBase64(JSON.stringify(upd.elements)) },
      { name: 'shop', compressed_tree: LZString.compressToBase64(JSON.stringify(pass1.elements)) },
    ],
  };
  assert.deepEqual(findStaleV22AckRefsInInventory(postInv), []);

  const planFromMinimal = buildReleaseBumpPlanFromInventory({
    slash: [
      { name: 'shop', compressed_tree: LZString.compressToBase64(JSON.stringify(syntheticCmd)) },
      { name: 'updates', compressed_tree: LZString.compressToBase64(JSON.stringify(upd.elements)) },
    ],
  });
  assert.equal(planFromMinimal.length, 2);
});
