/**
 * scripts/deploy_v2_8_release_botghost.mjs
 *
 * Official SuMi Ver 2.8 (« Vạn Giới Chinh Đồ ») Offline-First Release Deployer:
 *   1. `buildChinhDoV28Command()` — `/chinhdo` slash command (`who_can_press: 'user'`,
 *      Ack Gate `v2.8`, `GET /api/realm/discord/hub/{user_id}?bg=1`, Embed + Link Button
 *      `Mở Bản Đồ Vạn Giới` (`https://realm.thodong.com`) + `[Làm Mới]` button).
 *   2. `buildRealmAlert2mTimerEvent()` — `sumirealmalert2m` (`timedEvent`,
 *      `Every 2 Minutes`, calls `POST /api/realm/discord/dm-poll` with `x-api-key: {SECRET_BACKEND_KEY}`,
 *      loops deliveries with `2s` wait pacing, sends Radar/Permadeath/Shield/Vassal DMs).
 *   3. `buildUpdatesV28Command()` — `/updates` slash command (`22` versions `2.8..1.1`
 *      in `sel_upds_ver`, `4` page buttons `btn_upds_p1..p4`, `ACK_BTN_V28_LABEL`,
 *      preserves `upds_btn_wiki_0`).
 *   4. `patchCommandV27ToV28AckLabels(rawElements)` — sweeps `v2.7 -> v2.8` Ack Gate
 *      labels across existing commands idempotently without mutating prices/URLs/SVG.
 *
 * Usage:
 *   node scripts/deploy_v2_8_release_botghost.mjs --offline-dry-run
 *   node scripts/deploy_v2_8_release_botghost.mjs --dry-run
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import LZString from 'lz-string';

import { em, getEmojiEntry } from '../src/config/emojiHelper.js';
import {
  GA_GROUP_ID,
  GraphBuilder,
  attachUpdateAckBranch,
  validateGraph,
  validateRegexSafety,
} from './ga_builder_lib.mjs';
import {
  AUTHOR_ONLY_MSG,
  assertStrictBotGhostGraph,
  resolveNodeOptionsFromInventory,
} from './deploy_v2_2_wave5_botghost.mjs';
import {
  ensureBuilderMounted20s,
  scanBotGhostInventory as scanBotGhostInventoryV26,
  deployItemViaHardenedCDP,
} from './deploy_v2_6_release_botghost.mjs';
import { RETIRED_V27_COMMANDS } from './deploy_v2_7_release_botghost.mjs';

if (!globalThis.WebSocket) {
  globalThis.WebSocket = WebSocket;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

export const BACKEND_BASE = 'https://api.thodong.com';
export const REALM_PORTAL_URL = 'https://realm.thodong.com';
export const SUMI_GUILD_ID = '1026096141273661450';
export const PROFILE_GROUP_ID = '1782127263978';

export const REALM_ALERT_TIMER_ID = 'sumirealmalert2m';
export const REALM_ALERT_TIMED_EVENT_SPEC = Object.freeze({
  id: REALM_ALERT_TIMER_ID,
  name: 'Every 2 Minutes (SuMi Vạn Giới Radar DM)',
  type: 'interval',
  time: Object.freeze({ seconds: 0, minutes: 2, hours: 0, days: 0 }),
  days: Object.freeze({
    mon: true,
    tue: true,
    wed: true,
    thu: true,
    fri: true,
    sat: true,
    sun: true,
  }),
});

export const ACK_BTN_V28_LABEL = 'Xác Nhận & Nhận +25.000 LT + 10k Tri Linh';
export const ACK_DONE_TITLE_V28 = `${em('su_sparkle')} ĐÃ XÁC NHẬN CẬP NHẬT v2.8 (+25.000 LT + 10k Tri Linh)`;

const UNICODE_PICTO_RE = /(?:\p{Extended_Pictographic}|\uFE0F)/u;

export const DEFAULT_OFFLINE_BACKUPS = [
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\brain\\6c4e030b-fb59-4575-8414-9779337f61d9\\scratch\\botghost_v2_7_pre_release_backup.json',
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\brain\\6c4e030b-fb59-4575-8414-9779337f61d9\\scratch\\botghost_v2_6_pre_release_backup.json',
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\brain\\6c4e030b-fb59-4575-8414-9779337f61d9\\scratch\\botghost_v2_5_pre_release_backup.json',
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\scratch\\botghost_v2_4_pre_release_bump_backup.json',
  path.join(ROOT, 'tmp/botghost_v2_3_pre_release_bump_backup.json'),
];

export const DEFAULT_RELEASE_BACKUP_OUT_PATH =
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\brain\\6c4e030b-fb59-4575-8414-9779337f61d9\\scratch\\botghost_v2_8_pre_release_backup.json';

function cloneJson(x) {
  return JSON.parse(JSON.stringify(x));
}

function stripUnicodePictographs(raw = '') {
  return String(raw || '')
    .replace(/(\d+)\s*\u2605/g, '$1 Sao')
    .replace(/\u2605/g, 'Sao')
    .replace(/(?:\p{Extended_Pictographic}|\uFE0F)/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function emojiMeta(key, fallbackKey = 'su_sparkle') {
  const entry = getEmojiEntry(key) || getEmojiEntry(fallbackKey);
  if (!entry?.id) return null;
  return {
    id: String(entry.id),
    name: String(entry.name || key),
    animated: Boolean(entry.animated),
  };
}

function emojiId(key, fallbackKey = 'su_sparkle') {
  return emojiMeta(key, fallbackKey)?.id || '';
}

function apiAction(
  gb,
  id,
  resVar,
  method,
  url,
  rawBody = '',
  pos = { x: 0, y: 0 },
  { headers = null, failOnError = false } = {},
) {
  const resolvedHeaders =
    headers ||
    (method === 'GET'
      ? [{ key: 'x-api-key', value: '{SECRET_BACKEND_KEY}' }]
      : [
          { key: 'Content-Type', value: 'application/json' },
          { key: 'x-api-key', value: '{SECRET_BACKEND_KEY}' },
        ]);

  return gb.act(
    id,
    'api_action',
    {
      name: resVar,
      ephemeral: false,
      request_options: {
        method,
        url,
        headers: resolvedHeaders,
        params: [],
        body: [],
        rawBody,
        contentType: 'application/json',
        options: {
          excludeEmptyFields: true,
          replaceParams: true,
          replaceURL: true,
          replaceHeaders: true,
          replaceBody: true,
          jsonSafeVariables: true,
          bodyMode: 'raw',
          contentType: 'application/json',
          failOnError: Boolean(failOnError),
        },
      },
      success_handles: false,
    },
    pos,
  );
}

function waitSec(gb, id, seconds = '2', pos = { x: 0, y: 0 }) {
  return gb.act(
    id,
    'wait_action',
    {
      seconds: String(seconds),
      success_handles: false,
    },
    pos,
  );
}

function embedMsg(
  gb,
  id,
  {
    title = '',
    description = '',
    color = '#0ea5e9',
    imageUrl = '',
    thumbnailUrl = '',
    footer = '',
    editId = null,
    actionId = null,
    dmUserId = null,
    ephemeral = false,
    messageType = 'basic',
  },
  pos = { x: 0, y: 0 },
) {
  let target = { reply: true };
  if (dmUserId) {
    target = { dm_user_id: dmUserId };
  } else if (editId) {
    target = { editId };
  }

  const data = {
    messageType,
    useComponentsV2: false,
    target,
    success_handles: false,
    ephemeral,
    message: {
      content: '',
      embeds: [
        {
          title,
          description,
          color,
          url: '',
          thumbnail: { url: thumbnailUrl || '' },
          image: { url: imageUrl || '' },
          footer: { text: footer || '', icon_url: '' },
        },
      ],
    },
    components: [],
    componentsV2Data: null,
    reactions: '',
  };
  if (editId) {
    data.action_id = editId;
  } else if (actionId) {
    data.editId = actionId;
  }
  return gb.act(id, 'advanced_message', data, pos);
}

function btnCfg(
  label,
  style = 'PRIMARY',
  row = '1',
  weight = '1',
  showReplies = 'hide',
  whoCanPress = 'user',
  emojiKey = 'su_sparkle',
) {
  const meta = emojiMeta(emojiKey);
  return {
    label: stripUnicodePictographs(label).slice(0, 80),
    style: String(style || 'PRIMARY').toUpperCase(),
    ...(meta ? { emoji: meta, emoji_id: meta.id } : {}),
    row: String(row),
    weight: String(weight),
    orderComponent: true,
    showReplies,
    ...(whoCanPress ? { who_can_press: whoCanPress } : {}),
    ...(whoCanPress === 'user' ? { who_can_press_message: AUTHOR_ONLY_MSG } : {}),
  };
}

function addSelectMenu(
  gb,
  id,
  parentMsgId,
  {
    placeholder,
    customVariableName,
    basic_options,
    row = '1',
    weight = '1',
    showReplies = 'hide',
    who_can_press = 'user',
    who_can_press_message = AUTHOR_ONLY_MSG,
  },
  { x = 0, y = 0 } = {},
) {
  gb._addNode({
    id,
    type: 'advMessageSelectMenu',
    draggable: true,
    position: { x, y },
    width: 280,
    height: 90,
    data: {
      node_options: {},
      data: {
        type: 'adv_select_menu',
        menu_type: 'basic',
        placeholder: stripUnicodePictographs(placeholder || 'Chọn thao tác...').slice(0, 140),
        multiselect: false,
        minOptions: '1',
        maxOptions: '1',
        basic_options: basic_options.map((opt) => ({
          label: stripUnicodePictographs(opt.label).slice(0, 95),
          description: stripUnicodePictographs(opt.description || '').slice(0, 95),
          emoji_id: opt.emoji_id ? String(opt.emoji_id) : '',
          value: String(opt.value).slice(0, 95),
        })),
        type_options: {},
        options: [],
        orderComponent: true,
        row: String(row),
        weight: String(weight),
        showReplies,
        ...(who_can_press ? { who_can_press, who_can_press_message } : {}),
        validated: true,
        customVariableName,
      },
    },
  });
  gb._addEdge({
    source: parentMsgId,
    sourceHandle: 'components_source',
    target: id,
    animated: false,
    arrowHeadType: 'arrowclosed',
    type: 'step',
    id: `reactflow__edge-${parentMsgId}components_source-${id}`,
  });
  return id;
}

// ============================================================================
// 1. /chinhdo — Cổng Chiến Lược Web Vạn Giới Chinh Đồ (realm.thodong.com)
// ============================================================================
export function buildChinhDoV28Command() {
  const gb = new GraphBuilder();
  gb.rootSlash(
    'chinhdo',
    'Mở Cổng Chiến Lược Web Vạn Giới Chinh Đồ (realm.thodong.com) & xem nhanh Thành Chính',
    { ephemeral: false },
  );
  gb.errorHandlerWait();

  const cdApi = apiAction(
    gb,
    'cd_api',
    'cd_res',
    'GET',
    `${BACKEND_BASE}/api/realm/discord/hub/{user_id}?bg=1`,
    '',
    { x: 0, y: 180 },
  );
  gb.link('root', cdApi);

  const noAckBranch = attachUpdateAckBranch(gb, 'cd', cdApi, 'cd_res', {
    ackUrl: `${BACKEND_BASE}/api/update/ack?bg=1`,
    who_can_press: 'user',
    x: 0,
    y: 360,
  });

  // Stamp Ver 2.8 Ack button label & done title on attached gate nodes
  for (const n of gb.nodes) {
    if (n.id === 'cd_gate_btn' && n.data?.data) {
      n.data.data.label = ACK_BTN_V28_LABEL;
    }
    if (n.id === 'cd_gate_done_msg' && n.data?.data?.message?.embeds?.[0]) {
      n.data.data.message.embeds[0].title = ACK_DONE_TITLE_V28;
    }
  }

  const mainMsg = embedMsg(
    gb,
    'cd_msg_0',
    {
      title: '{cd_res.response.title}',
      description: '{cd_res.response.description}',
      color: '#0ea5e9',
      footer: '{cd_res.response.footer}',
      actionId: 'cd_msg_0',
      messageType: 'advanced',
    },
    { x: 320, y: 560 },
  );
  gb.link(noAckBranch, mainMsg);

  // Row 1 Weight 1: Link Button -> https://realm.thodong.com
  const portalMeta = emojiMeta('explorer_world_map_v14', 'su_realm_star');
  gb.advBtn(
    'cd_btn_web',
    mainMsg,
    {
      label: 'Mở Bản Đồ Vạn Giới',
      style: 'LINK',
      URL: REALM_PORTAL_URL,
      ...(portalMeta ? { emoji: portalMeta, emoji_id: portalMeta.id } : {}),
      row: '1',
      weight: '1',
      orderComponent: true,
    },
    { x: 140, y: 760 },
  );
  const webBtnNode = gb.nodes.find((n) => n.id === 'cd_btn_web');
  if (webBtnNode?.data?.data) {
    delete webBtnNode.data.data.showReplies;
    delete webBtnNode.data.data.who_can_press;
    delete webBtnNode.data.data.who_can_press_message;
  }

  // Row 1 Weight 2: [Làm Mới] Button (`who_can_press: 'user'`)
  const refreshBtn = gb.advBtn(
    'cd_btn_refresh',
    mainMsg,
    btnCfg('Làm Mới', 'PRIMARY', '1', '2', 'hide', 'user', 'su_realm_star'),
    { x: 480, y: 760 },
  );
  const refreshApi = apiAction(
    gb,
    'cd_ref_api',
    'cd_ref_res',
    'GET',
    `${BACKEND_BASE}/api/realm/discord/hub/{user_id}?bg=1`,
    '',
    { x: 480, y: 920 },
  );
  const refreshMsg = embedMsg(
    gb,
    'cd_ref_msg',
    {
      title: '{cd_ref_res.response.title}',
      description: '{cd_ref_res.response.description}',
      color: '#0ea5e9',
      footer: '{cd_ref_res.response.footer}',
      editId: 'cd_msg_0',
      messageType: 'advanced',
    },
    { x: 480, y: 1080 },
  );
  gb.chain([refreshBtn, refreshApi, refreshMsg]);

  return {
    name: 'chinhdo',
    kind: 'slash',
    groupId: PROFILE_GROUP_ID,
    enabled: true,
    elements: gb.elements(),
  };
}

// ============================================================================
// 2. sumirealmalert2m — Radar 2m DM Poller (`timedEvent`)
// ============================================================================
export function buildRealmAlert2mTimerEvent() {
  const gb = new GraphBuilder();
  gb.rootEvent(REALM_ALERT_TIMER_ID, 'timedEvent', {
    timer_id: REALM_ALERT_TIMER_ID,
    guild_id: SUMI_GUILD_ID,
    interval: 'Every 2 Minutes',
  });
  gb.errorHandlerWait('err_wait', { attachFallback: false });

  const loop = gb.loopCount('rldm_loop', '10', { x: 0, y: 200, timeout: '1000' });
  gb.link('root', loop.loopId);

  const paceWait = waitSec(gb, 'rldm_wait_2s', '2', { x: 0, y: 380 });
  const pollApi = apiAction(
    gb,
    'rldm_poll_api',
    'rldm_poll_res',
    'POST',
    `${BACKEND_BASE}/api/realm/discord/dm-poll`,
    JSON.stringify({ limit: 1 }),
    { x: 0, y: 560 },
    {
      headers: [
        { key: 'Content-Type', value: 'application/json' },
        { key: 'x-api-key', value: '{SECRET_BACKEND_KEY}' },
      ],
      failOnError: false,
    },
  );
  gb.chain([loop.actsId, paceWait, pollApi]);

  const hasAlerts = gb.cmp(
    'rldm_has_alerts',
    '{rldm_poll_res.response.deliveries_count}',
    '0',
    'greater_than',
    {},
    { x: 0, y: 740 },
  );
  gb.link(pollApi, hasAlerts.condId);

  const brk = gb.act('rldm_break', 'break_loop', { success_handles: false }, { x: 260, y: 940 });
  gb.link(hasAlerts.no, brk);

  const dmMsg = embedMsg(
    gb,
    'rldm_dm_msg',
    {
      title: '{rldm_poll_res.response.first_delivery.title}',
      description: '{rldm_poll_res.response.first_delivery.description}',
      color: '#ef4444',
      footer: '{rldm_poll_res.response.first_delivery.footer}',
      dmUserId: '{rldm_poll_res.response.first_delivery.user_id}',
    },
    { x: -180, y: 940 },
  );
  gb.link(hasAlerts.yes, dmMsg);

  return {
    name: REALM_ALERT_TIMER_ID,
    timer_id: REALM_ALERT_TIMER_ID,
    kind: 'event',
    event_type: 'timedEvent',
    groupId: GA_GROUP_ID,
    enabled: true,
    timedEventSpec: REALM_ALERT_TIMED_EVENT_SPEC,
    elements: gb.elements(),
  };
}

// ============================================================================
// 3. /updates — Ver 2.8 (22 versions 2.8 .. 1.1, 4 page buttons, Wiki button)
// ============================================================================
export function buildUpdatesV28Command() {
  const gb = new GraphBuilder();
  gb.rootSlash(
    'updates',
    'Xem bản cập nhật mới nhất (v2.8 — Vạn Giới Chinh Đồ /chinhdo • +25.000 LT + 10k Tri Linh)',
    { ephemeral: false },
  );
  gb.errorHandlerWait();

  const updsApi = apiAction(
    gb,
    'upds_api',
    'upds_res',
    'GET',
    `${BACKEND_BASE}/api/update?page=1&bg=1`,
    '',
    { x: 0, y: 180 },
  );
  gb.link('root', updsApi);

  const mainMsg = embedMsg(
    gb,
    'upds_msg_0',
    {
      title: '{upds_res.response.title}',
      description: '{upds_res.response.description}',
      color: '#0ea5e9',
      actionId: 'upds_msg_0',
      messageType: 'advanced',
    },
    { x: 0, y: 360 },
  );
  gb.link(updsApi, mainMsg);

  // Row 1 (5 buttons): [Ack v2.8] + [Trang 1/4] .. [Trang 4/4]
  const bClaim = gb.advBtn(
    'btn_upds_claim_1',
    mainMsg,
    btnCfg(ACK_BTN_V28_LABEL, 'SUCCESS', '1', '1', 'show', 'user', 'su_linhthach'),
    { x: -900, y: 560 },
  );
  const claimApi = apiAction(
    gb,
    'upds_claim_api',
    'upds_claim_res',
    'POST',
    `${BACKEND_BASE}/api/update/ack?bg=1`,
    JSON.stringify({
      userId: '{user_id}',
      username: '{user_displayName}',
      avatarUrl: '{user_icon}',
    }),
    { x: -900, y: 720 },
  );
  const claimMsg = embedMsg(
    gb,
    'upds_claim_msg',
    {
      title: `${em('su_level_up')} QUÀ CẬP NHẬT v2.8`,
      description: '{upds_claim_res.response.message}',
      color: '#10b981',
    },
    { x: -900, y: 880 },
  );
  gb.chain([bClaim, claimApi, claimMsg]);

  const pageSpecs = [
    { page: 1, label: 'Trang 1/4', emoji: 'explorer_world_map_v14', weight: '2', x: -550 },
    { page: 2, label: 'Trang 2/4', emoji: 'su_realm_star', weight: '3', x: -200 },
    { page: 3, label: 'Trang 3/4', emoji: 'su_linhthach', weight: '4', x: 150 },
    { page: 4, label: 'Trang 4/4', emoji: 'su_sparkle', weight: '5', x: 500 },
  ];
  for (const ps of pageSpecs) {
    const bPage = gb.advBtn(
      `btn_upds_p${ps.page}`,
      mainMsg,
      btnCfg(ps.label, 'SECONDARY', '1', ps.weight, 'hide', 'user', ps.emoji),
      { x: ps.x, y: 560 },
    );
    const pApi = apiAction(
      gb,
      `upds_p${ps.page}_api`,
      `upds_p${ps.page}_res`,
      'GET',
      `${BACKEND_BASE}/api/update?version=2.8&page=${ps.page}&bg=1`,
      '',
      { x: ps.x, y: 720 },
    );
    const pMsg = embedMsg(
      gb,
      `upds_p${ps.page}_msg`,
      {
        title: `{upds_p${ps.page}_res.response.title}`,
        description: `{upds_p${ps.page}_res.response.description}`,
        color: '#0ea5e9',
        editId: 'upds_msg_0',
      },
      { x: ps.x, y: 880 },
    );
    gb.chain([bPage, pApi, pMsg]);
  }

  // Row 2: [Mở Web Wiki SuMi] LINK button (`upds_btn_wiki_0`)
  const wikiMeta = emojiMeta('su_wiki_scroll');
  gb.advBtn(
    'upds_btn_wiki_0',
    mainMsg,
    {
      label: 'Mở Web Wiki SuMi',
      style: 'LINK',
      URL: 'https://wiki.thodong.com/',
      ...(wikiMeta ? { emoji: wikiMeta, emoji_id: wikiMeta.id } : {}),
      row: '2',
      weight: '1',
      orderComponent: true,
    },
    { x: 850, y: 560 },
  );
  const linkNode = gb.nodes.find((n) => n.id === 'upds_btn_wiki_0');
  if (linkNode?.data?.data) {
    delete linkNode.data.data.showReplies;
  }

  // Row 3: Version History Select Menu (22 versions: v2.8 .. v1.1)
  const verOpts = [
    { label: 'Phiên bản v2.8 (Mới nhất • Vạn Giới Chinh Đồ)', description: 'Cổng Web realm.thodong.com, /chinhdo, 900x900, 5 Pet Sinh Tử, Mê Cung Slime & Tri Linh', emoji_id: emojiId('explorer_world_map_v14', 'su_realm_star'), value: '2.8' },
    { label: 'Phiên bản v2.7 (+2x Dải Lụa Cầu Phúc)', description: '/uocnguyen, 33 Pet (Thiên Thần Angel), 526 Pháp Bảo, 96 Vực, Kinh tế 2.7B & Chống Clone', emoji_id: emojiId('wish_tree_bloom', 'su_sparkle'), value: '2.7' },
    { label: 'Phiên bản v2.6 (+2.000 LT)', description: '8 Động Phủ Tiên Khí (/dongphu), 4 Minigame Thú Triều (/thutrieu) & Tab 8 Shop Linh Dược', emoji_id: emojiId('dp_1_thanh_van', 'su_sparkle'), value: '2.6' },
    { label: 'Phiên bản v2.5 (+4.000 LT + 15 TT)', description: '10 Pet Mới, 123 Trấn Cứu Cực R1-R5, Pháp Tướng Thái Sơ, 25 Ngọc CT & +4 Thẻ Reset', emoji_id: emojiId('cuu_vi_hong_ho_hn', 'su_sparkle'), value: '2.5' },
    { label: 'Phiên bản v2.4 (+2.000 LT)', description: '65 Role Quyền Năng + 65 Icon, Buff Farm/Quán/Exp, 5 Chí Tôn & Đổi Ngày 2:1', emoji_id: emojiId('role_icon_01_hong_mong_chi_ton', 'su_sparkle'), value: '2.4' },
    { label: 'Phiên bản v2.3 (+2.000 LT + 3 Cám)', description: 'Linh Ngư Trì 8 Ô, 3 Thẻ Reset, AI Mention 3 Tầng, /tournament 30/30 Card & Wiki', emoji_id: emojiId('fish_feed_basic', 'su_sparkle'), value: '2.3' },
    { label: 'Phiên bản v2.2 (+1.500 LT)', description: 'Giải Đấu /tournament 30 Ải, /cauca 40 Cá, Tháp F1000, Tam Thú F300 & Wiki /me', emoji_id: emojiId('tourn_crest_emblem', 'su_sparkle'), value: '2.2' },
    { label: 'Phiên bản v2.1 (+1.500 LT)', description: '/tienhoa & /quanli Việt hóa, Bảo Dưỡng Quán, /testbuild, /autoroll & Wiki', emoji_id: emojiId('evo_crystal', 'su_sparkle'), value: '2.1' },
    { label: 'Phiên bản v2.0 (Đại Cập Nhật)', description: 'Khai Nguyên Hồn Nguyên, Phố Thương Mại /quanli 12 Quán & Vũ Khí Chân Thần', emoji_id: emojiId('su_realm_star', 'su_sparkle'), value: '2.0' },
    { label: 'Phiên bản v1.9 (+1.500 LT)', description: 'Cá Cược /bet, Bí Cảnh /dungeon 12 Tầng, /use, /autofarm & Tay Hắc Ám', emoji_id: emojiId('dungeon_portal', 'su_sparkle'), value: '1.9' },
    { label: 'Phiên bản v1.8 (+1.500 LT)', description: 'Thiện Cảm /pet + AI Chat, Tự Thu Farm, 41 Viền Chân Thần & /upgrade', emoji_id: emojiId('pet_act_hug', 'su_sparkle'), value: '1.8' },
    { label: 'Phiên bản v1.7.1 (+800 LT)', description: '/linhmach 4 mỏ SS..SSS+, /daily x2, /thuongtra & /thaplinhhuong', emoji_id: emojiId('tea_ceremony_pot', 'su_sparkle'), value: '1.7.1' },
    { label: 'Phiên bản v1.7 (Đại Cập Nhật)', description: 'Tiến Hóa Chân Thần (/tienhoa), +260 món & /shop_dacbiet Chủ Nhật', emoji_id: emojiId('su_tier_toithuong', 'su_sparkle'), value: '1.7' },
    { label: 'Phiên bản v1.6.1 (+1.500 LT)', description: 'Lò Luyện Đan /luyendan 6 mẻ/ngày, /farm 8 ô & /inv 3 Loadouts', emoji_id: emojiId('su_el_hoa', 'su_sparkle'), value: '1.6.1' },
    { label: 'Phiên bản v1.6 (+1.000 LT)', description: 'Gieo Quẻ (/gieoque), Luck Potion & /nhiemvu', emoji_id: emojiId('su_sparkle'), value: '1.6' },
    { label: 'Phiên bản v1.5.2 (+500 LT)', description: 'Chuẩn hóa thuật ngữ chiến đấu, /wiki Linh Vực & /farm DM', emoji_id: emojiId('su_wiki_scroll'), value: '1.5.2' },
    { label: 'Phiên bản v1.5 (Big Update)', description: 'Cân bằng PvE, +550% Pet, Khắc Ấn D->S, Buff SET & Pity 350', emoji_id: emojiId('su_sparkle'), value: '1.5' },
    { label: 'Phiên bản v1.4.7 (+800 LT)', description: '/autosell, Tháp 500 tầng, Web Battle Logs & cân bằng', emoji_id: emojiId('su_gacha_dice'), value: '1.4.7' },
    { label: 'Phiên bản v1.4 (+800 LT)', description: 'Đạo Áp, Shop Ngày, Chiếm Đoạt Linh Mạch & /explorer 12 Map', emoji_id: emojiId('su_crossed_swords'), value: '1.4' },
    { label: 'Phiên bản v1.3 (+800 LT)', description: 'Linh Vực, 50 Pet, 100 Pháp Bảo, Nông Trại /farm & /exchange', emoji_id: emojiId('su_thunder_hax'), value: '1.3' },
    { label: 'Phiên bản v1.2 (+800 LT)', description: 'Khắc Ấn D->S, 6 Việc Làm /job, Tháp Thí Luyện & Túi Đồ /inv', emoji_id: emojiId('su_enchant_anvil'), value: '1.2' },
    { label: 'Phiên bản v1.1 (+800 LT)', description: 'Kích hoạt HAX Engine, PvE Tự Do, /info, /phapbao & /linhthu', emoji_id: emojiId('su_wiki_scroll'), value: '1.1' },
  ];

  const histSel = addSelectMenu(
    gb,
    'sel_upds_ver',
    mainMsg,
    {
      placeholder: 'Xem lại lịch sử các phiên bản (v2.8 .. v1.1)...',
      customVariableName: 'sel_upds_ver',
      basic_options: verOpts,
      row: '3',
      weight: '1',
      showReplies: 'hide',
      who_can_press: 'user',
    },
    { x: 1200, y: 560 },
  );

  const histApi = apiAction(
    gb,
    'upds_hist_api',
    'upds_hres',
    'GET',
    `${BACKEND_BASE}/api/update?version={sel_upds_ver}&page=1&bg=1`,
    '',
    { x: 1200, y: 720 },
  );
  const histMsg = embedMsg(
    gb,
    'upds_hist_msg',
    {
      title: '{upds_hres.response.title}',
      description: '{upds_hres.response.description}',
      color: '#0ea5e9',
      editId: 'upds_msg_0',
    },
    { x: 1200, y: 880 },
  );
  gb.chain([histSel, histApi, histMsg]);

  return {
    name: 'updates',
    kind: 'slash',
    groupId: PROFILE_GROUP_ID,
    enabled: true,
    elements: gb.elements(),
  };
}

// ============================================================================
// 4. Ack Gate Label Sweep (`v2.7 -> v2.8`)
// ============================================================================
function replaceV27ToV28AckString(str) {
  if (typeof str !== 'string') return str;
  let next = str;
  next = next.replace(/ĐÃ XÁC NHẬN CẬP NHẬT v2\.[0-7](?![0-9])\s*\(\+2x Dải Lụa Cầu Phúc Miễn Phí\)/g, 'ĐÃ XÁC NHẬN CẬP NHẬT v2.8 (+25.000 LT + 10k Tri Linh)');
  next = next.replace(/Xác Nhận & Nhận \+2x Dải Lụa Cầu Phúc Miễn Phí/g, ACK_BTN_V28_LABEL);
  next = next.replace(/ĐÃ XÁC NHẬN CẬP NHẬT v2\.[0-7](?![0-9])/g, 'ĐÃ XÁC NHẬN CẬP NHẬT v2.8');
  next = next.replace(/Xác Nhận Đã Đọc & Nhận Quà v2\.[0-7](?![0-9])/g, 'Xác Nhận Đã Đọc & Nhận Quà v2.8');
  next = next.replace(/CẬP NHẬT MỚI v2\.[0-7](?![0-9])/g, 'CẬP NHẬT MỚI v2.8');
  next = next.replace(/QUÀ CẬP NHẬT v2\.[0-7](?![0-9])/g, 'QUÀ CẬP NHẬT v2.8');
  next = next.replace(/Bản Cập Nhật Lớn v2\.[0-7](?![0-9])/g, 'Bản Cập Nhật Lớn v2.8');
  return next;
}

export function patchCommandV27ToV28AckLabels(rawElements) {
  const els = cloneJson(Array.isArray(rawElements) ? rawElements : rawElements?.elements || []);
  let patchedStrings = 0;

  const walk = (val) => {
    if (typeof val === 'string') {
      const updated = replaceV27ToV28AckString(val);
      if (updated !== val) patchedStrings += 1;
      return updated;
    }
    if (Array.isArray(val)) {
      for (let i = 0; i < val.length; i += 1) {
        val[i] = walk(val[i]);
      }
      return val;
    }
    if (val && typeof val === 'object') {
      for (const k of Object.keys(val)) {
        val[k] = walk(val[k]);
      }
      return val;
    }
    return val;
  };

  walk(els);
  return Object.assign(els, { elements: els, patchedStrings });
}

// ============================================================================
// 5. Offline Snapshot Loader, Strict Validator & Release Plan Builder
// ============================================================================
function decompressBotGhostTree(entry) {
  if (Array.isArray(entry?.elements)) return entry.elements;
  if (!entry?.compressed_tree) return null;
  const raw =
    LZString.decompressFromBase64(entry.compressed_tree) ||
    LZString.decompress(entry.compressed_tree) ||
    LZString.decompressFromUTF16(entry.compressed_tree);
  if (!raw) return null;
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : parsed?.elements || null;
}

export function loadOfflineInventorySnapshot() {
  for (const candidate of DEFAULT_OFFLINE_BACKUPS) {
    if (fs.existsSync(candidate)) {
      const raw = JSON.parse(fs.readFileSync(candidate, 'utf8'));
      const inv = raw.slash ? raw : { slash: Object.values(raw.commands || {}), event: [] };
      return {
        path: candidate,
        inventory: inv,
      };
    }
  }
  return {
    path: null,
    inventory: { slash: [], event: [], custom: [] },
  };
}

function validateItemElements(els, label, { strictSymbols = true } = {}) {
  const errs = [];
  const vgErrs = validateGraph(els);
  if (vgErrs.length) errs.push(`[${label}] validateGraph: ${vgErrs.join('; ')}`);

  const jsonStr = JSON.stringify(els);
  if (jsonStr.includes('onrender.com')) {
    errs.push(`[${label}] Contains forbidden onrender.com URL`);
  }
  if (UNICODE_PICTO_RE.test(jsonStr)) {
    errs.push(`[${label}] Contains forbidden Unicode pictograph emoji`);
  }

  for (const el of els) {
    if (el.type === 'conditionChild') {
      const cd = el.data?.data;
      if (cd && (cd.type === 'matches_pattern' || cd.type === 'not_matches_pattern')) {
        const val = String(cd.comparison_value || '');
        if (val.length > 500) errs.push(`[${label}] Regex > 500 chars on ${el.id}`);
        if (/[{}]/.test(val)) errs.push(`[${label}] Brace quantifier on ${el.id}`);
        const rErrs = validateRegexSafety(val);
        if (rErrs.length) errs.push(`[${label}] Unsafe regex on ${el.id}: ${rErrs.join('; ')}`);
      }
    }
  }

  if (strictSymbols) {
    try {
      assertStrictBotGhostGraph(els, label);
    } catch (e) {
      errs.push(e?.message || String(e));
    }
  }

  return errs;
}

export function buildV28BotGhostPlan(inventory = null) {
  const resolvedInv = inventory || loadOfflineInventorySnapshot().inventory || { slash: [], event: [], custom: [] };
  const retiredSet = new Set(RETIRED_V27_COMMANDS);
  const validationErrors = [];

  const chinhDoRaw = buildChinhDoV28Command();
  const updatesRaw = buildUpdatesV28Command();
  const timerRaw = buildRealmAlert2mTimerEvent();

  const chinhDoEls = resolveNodeOptionsFromInventory(chinhDoRaw.elements, resolvedInv);
  const updatesEls = resolveNodeOptionsFromInventory(updatesRaw.elements, resolvedInv);
  const timerEls = resolveNodeOptionsFromInventory(timerRaw.elements, resolvedInv);

  validationErrors.push(...validateItemElements(chinhDoEls, '/chinhdo (v2.8)', { strictSymbols: true }));
  validationErrors.push(...validateItemElements(updatesEls, '/updates (v2.8)', { strictSymbols: true }));
  validationErrors.push(...validateItemElements(timerEls, REALM_ALERT_TIMER_ID, { strictSymbols: true }));

  const existingChinhDo = (resolvedInv.slash || []).find((c) => c?.name === 'chinhdo');
  const existingUpdates = (resolvedInv.slash || []).find((c) => c?.name === 'updates');
  const existingTimer = (resolvedInv.event || []).find(
    (e) => e?.name === REALM_ALERT_TIMER_ID || e?.timer_id === REALM_ALERT_TIMER_ID,
  );

  const commands = [
    {
      ...chinhDoRaw,
      groupId: existingChinhDo?.groupId || chinhDoRaw.groupId || PROFILE_GROUP_ID,
      elements: chinhDoEls,
      allowCreate: true,
      strictSymbols: true,
      compressedKb: Number((LZString.compressToBase64(JSON.stringify(chinhDoEls)).length / 1024).toFixed(2)),
      reason: existingChinhDo ? 'rebuild-chinhdo-v2.8' : 'create-chinhdo-v2.8',
    },
    {
      ...updatesRaw,
      groupId: existingUpdates?.groupId || updatesRaw.groupId || PROFILE_GROUP_ID,
      elements: updatesEls,
      allowCreate: true,
      strictSymbols: true,
      compressedKb: Number((LZString.compressToBase64(JSON.stringify(updatesEls)).length / 1024).toFixed(2)),
      reason: 'rebuild-updates-v2.8-22vers',
    },
  ];

  const timers = [
    {
      ...timerRaw,
      groupId: existingTimer?.groupId || timerRaw.groupId || GA_GROUP_ID,
      elements: timerEls,
      allowCreate: true,
      strictSymbols: true,
      compressedKb: Number((LZString.compressToBase64(JSON.stringify(timerEls)).length / 1024).toFixed(2)),
      reason: existingTimer ? 'update-realm-dm-poller-2m' : 'create-realm-dm-poller-2m',
    },
  ];

  // Sweep v2.7 -> v2.8 Ack Gate strings across existing slash commands
  const sweptCommands = [];
  let sweptStrings = 0;
  const rebuiltNames = new Set(['chinhdo', 'updates']);
  for (const cmd of resolvedInv.slash || []) {
    if (!cmd || rebuiltNames.has(cmd.name) || retiredSet.has(cmd.name)) continue;
    const rawEls = decompressBotGhostTree(cmd);
    if (!Array.isArray(rawEls)) continue;
    const ackSwept = patchCommandV27ToV28AckLabels(rawEls);
    if (ackSwept.patchedStrings === 0) continue;
    const secondPass = patchCommandV27ToV28AckLabels(ackSwept.elements);
    if (secondPass.patchedStrings !== 0) {
      validationErrors.push(`Ack sweep idempotency check failed for /${cmd.name}`);
    }
    validationErrors.push(...validateItemElements(ackSwept.elements, `ack-sweep:/${cmd.name}`, { strictSymbols: false }));
    sweptStrings += ackSwept.patchedStrings;
    sweptCommands.push({
      kind: 'slash',
      name: cmd.name,
      groupId: cmd.groupId || GA_GROUP_ID,
      elements: ackSwept.elements,
      allowCreate: false,
      strictSymbols: false,
      patchedStrings: ackSwept.patchedStrings,
      reason: 'ack-gate-v2.8',
    });
  }

  return {
    ok: validationErrors.length === 0,
    commands,
    timers,
    sweptCommands,
    validationErrors,
    summary: {
      commands: commands.map((c) => ({ name: c.name, elements: c.elements.length, compressedKb: c.compressedKb, reason: c.reason })),
      timers: timers.map((t) => ({ name: t.name, timer_id: t.timer_id, elements: t.elements.length, compressedKb: t.compressedKb, reason: t.reason })),
      ackSweep: {
        commands_swept: sweptCommands.length,
        strings_updated: sweptStrings,
      },
      updatesVersions: 22,
    },
  };
}

const DEFAULT_V28_RELEASE_BACKUP_OUT_PATH =
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\brain\\6c4e030b-fb59-4575-8414-9779337f61d9\\scratch\\botghost_v2_8_pre_release_backup.json';

export function verifyPostSaveV28Inventory(postInv) {
  const getSlash = (cmdName) => (postInv?.slash || []).find((c) => c?.name === cmdName) || null;
  const getSlashDecomp = (cmdName) => {
    const item = getSlash(cmdName);
    return item ? decompressBotGhostTree(item) || [] : [];
  };
  const getEvent = (evName) => (postInv?.event || []).find((e) => e?.name === evName || e?.timer_id === evName) || null;
  const getEventDecomp = (evName) => {
    const item = getEvent(evName);
    return item ? decompressBotGhostTree(item) || [] : [];
  };

  const chinhDoDecomp = getSlashDecomp('chinhdo');
  const updDecomp = getSlashDecomp('updates');
  const updVerSel = updDecomp.find((e) => e.id === 'sel_upds_ver');
  const updatesVersionChoices = updVerSel?.data?.data?.basic_options?.length || 0;
  const updatesLatestValue = updVerSel?.data?.data?.basic_options?.[0]?.value || null;
  const updatesHasWikiBtn = updDecomp.some((e) => e.id === 'upds_btn_wiki_0');

  const timerDecomp = getEventDecomp(REALM_ALERT_TIMER_ID);
  const timerRegistered = (postInv?.timed_events || []).some((t) => t && t.id === REALM_ALERT_TIMER_ID);

  // Check for any remaining stale v2.7 Ack strings on non-retired commands
  const retiredSet = new Set(RETIRED_V27_COMMANDS);
  const staleRefs = [];
  for (const cmd of postInv?.slash || []) {
    if (!cmd || retiredSet.has(cmd.name) || cmd.name === 'updates') continue;
    const rawEls = decompressBotGhostTree(cmd);
    if (!Array.isArray(rawEls)) continue;
    const check = patchCommandV27ToV28AckLabels(rawEls);
    if (check.patchedStrings > 0) {
      staleRefs.push({ name: cmd.name, count: check.patchedStrings });
    }
  }

  const summary = {
    chinhDoElements: chinhDoDecomp.length,
    updatesElements: updDecomp.length,
    updatesVersionChoices,
    updatesLatestValue,
    updatesHasWikiBtn,
    timerElements: timerDecomp.length,
    timerRegistered,
    staleV27AckCount: staleRefs.length,
    staleRefs,
  };

  if (
    chinhDoDecomp.length < 20
    || updatesVersionChoices !== 22
    || updatesLatestValue !== '2.8'
    || !updatesHasWikiBtn
    || timerDecomp.length < 15
    || !timerRegistered
    || staleRefs.length > 0
  ) {
    throw new Error(`Post-save v2.8 BotGhost verification failed: ${JSON.stringify(summary)}`);
  }
  return summary;
}

export async function applyV28ReleaseViaLiveCDP({
  backupOutPath = DEFAULT_V28_RELEASE_BACKUP_OUT_PATH,
  deps = {},
} = {}) {
  const ensureBuilderFn = deps.ensureBuilderMountedFn || ensureBuilderMounted20s;
  const scanInventoryFn = deps.scanInventoryFn || scanBotGhostInventoryV26;
  const deployItemFn = deps.deployItemFn || deployItemViaHardenedCDP;
  const writeBackupFn = deps.writeBackupFn || ((filePath, invData) => {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(invData, null, 2), 'utf8');
  });

  await ensureBuilderFn();
  const preInventory = await scanInventoryFn();
  writeBackupFn(backupOutPath, preInventory);

  const plan = buildV28BotGhostPlan(preInventory);
  if (!plan.ok) {
    throw new Error(`v2.8 BotGhost live plan validation failed: ${plan.validationErrors.join(' | ')}`);
  }

  const isLiveCdpRun = !deps.deployItemFn;
  const deployWithRetry = async (item, label) => {
    let res = null;
    let lastErr = null;
    const maxAttempts = isLiveCdpRun ? 3 : 1;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        await ensureBuilderFn();
        res = await deployItemFn(item);
        if (res?.ok) break;
        lastErr = new Error(`Failed saving ${label}: ${JSON.stringify(res)}`);
      } catch (err) {
        lastErr = err;
      }
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 2500 * attempt));
      }
    }
    if (!res?.ok) throw lastErr || new Error(`Failed saving ${label}: ${JSON.stringify(res)}`);
    if (isLiveCdpRun) {
      await new Promise((r) => setTimeout(r, 750));
    }
    return res;
  };

  const savedCommands = [];
  for (const cmd of plan.commands) {
    console.log(`[deploy_v2_8_release_botghost] Deploying /${cmd.name} (${cmd.reason})...`);
    savedCommands.push(await deployWithRetry(cmd, `slash /${cmd.name}`));
  }

  const savedTimers = [];
  for (const timer of plan.timers) {
    console.log(`[deploy_v2_8_release_botghost] Deploying timer ${timer.name} (${timer.reason})...`);
    savedTimers.push(await deployWithRetry(timer, `timer ${timer.name}`));
  }

  const savedSwept = [];
  for (let i = 0; i < plan.sweptCommands.length; i += 1) {
    const cmd = plan.sweptCommands[i];
    console.log(`[deploy_v2_8_release_botghost] Ack-sweeping [${i + 1}/${plan.sweptCommands.length}] /${cmd.name} (${cmd.patchedStrings} strings)...`);
    savedSwept.push(await deployWithRetry(cmd, `ack-sweep /${cmd.name}`));
  }

  await ensureBuilderFn();
  const postInventory = await scanInventoryFn();
  const audit = verifyPostSaveV28Inventory(postInventory);

  return {
    ok: true,
    mode: 'live-cdp-apply',
    backup_saved_to: backupOutPath,
    saved_commands: savedCommands.length,
    saved_timers: savedTimers.length,
    saved_ack_swept: savedSwept.length,
    audit,
  };
}

export function executeV28ReleaseDeploy({ apply = false } = {}) {
  if (apply) {
    throw new Error('LIVE_CDP_APPLY_DISABLED_IN_OFFLINE_STAGE: use applyV28ReleaseViaLiveCDP() or CLI --apply.');
  }
  const { path: backupPath, inventory } = loadOfflineInventorySnapshot();
  const plan = buildV28BotGhostPlan(inventory);
  if (!plan.ok) {
    throw new Error(`v2.8 BotGhost offline dry-run validation failed: ${plan.validationErrors.join(' | ')}`);
  }
  return {
    ok: true,
    mode: 'offline-dry-run',
    backup_source: backupPath,
    validationErrors: plan.validationErrors,
    summary: plan.summary,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const isApply = args.includes('--apply');
  if (isApply) {
    const result = await applyV28ReleaseViaLiveCDP();
    console.log('[deploy_v2_8_release_botghost] LIVE CDP --apply PASSED:');
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  const result = executeV28ReleaseDeploy({ apply: false });
  console.log('[deploy_v2_8_release_botghost] OFFLINE DRY-RUN VALIDATION PASSED:');
  console.log(JSON.stringify(result, null, 2));
}

const isDirectCli = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectCli) {
  main().catch((err) => {
    console.error('[deploy_v2_8_release_botghost] FATAL:', err);
    process.exitCode = 1;
  });
}

export {
  ensureBuilderMounted20s,
  scanBotGhostInventoryV26,
  deployItemViaHardenedCDP,
};
