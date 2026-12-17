/**
 * scripts/deploy_v3_0_release_botghost.mjs
 *
 * Official SuMi Ver 3.0 Mega Expansion Offline-First BotGhost V8 Release Deployer:
 *   1. `buildTruyTinhV30Command()` — `/truytinh` slash command (« Quan Tinh Trích Nguyệt »,
 *      Lv.1+, 0 LT capital, Ack Gate `v3.0`, `who_can_press: 'user'`, 3 Observe buttons
 *      `thu_tinh_vong` / `ngung_nguyet_kinh` / `dan_thien_khi` + `Thu Bình Lưu Ly` +
 *      `Nâng Kính Tinh Bàn` + `Làm Mới Đài`, `messageType: 'basic'` on all in-place `editId` edits).
 *   2. `buildBatDiepV30Command()` — `/batdiep` slash command (« Bách Hoa Bộ Điệp »,
 *      Lv.1+, 0 LT capital, Ack Gate `v3.0`, `who_can_press: 'user'`, 3 Catch buttons
 *      `vot_nhe` / `don_gio` / `chieu_huong` + `Thu Chuông Gió` + `Nâng Vợt Tơ Tiên` +
 *      `Làm Mới Vườn`, `messageType: 'basic'` on all in-place `editId` edits).
 *   3. `buildThuongDoanV30Command()` — `/thuongdoan` slash command (« Vân Hải Tiên Chu Thương Đoàn »,
 *      Lv.45+, Heavy Investment 100% principal safety, Ack Gate `v3.0`, `who_can_press: 'user'`,
 *      Route Select Menu (`thanh_long_hai_dao`, `bach_ho_thuong_lo`, `chu_tuoc_van_khung`),
 *      3 Event Resolution buttons (`optimal`, `cautious`, `risky`), `Quyết Toán Chuyến`,
 *      `Nâng Bậc Tiên Chu`, `Làm Mới Bến`, `messageType: 'basic'` on all in-place `editId` edits).
 *   4. `buildTuLongV30Command()` — `/tulong` slash command (« Long Mạch Tụ Linh Đại Trận »,
 *      Lv.75+, 100% Private PvE, Ack Gate `v3.0`, `who_can_press: 'user'`, Vein Select Menu
 *      (`huyen_bang_mach`, `xich_hoa_mach`, `hon_don_tuy_mach`), 3 Stabilize buttons
 *      (`optimal`, `cautious`, `risky`), `Thu Hoạch Nguyên Khối`, `Nâng Cấp Đại Trận`,
 *      `Làm Mới Trận`, `messageType: 'basic'` on all in-place `editId` edits).
 *   5. `buildUpdatesV30Command()` — `/updates` slash command (`23` versions `3.0 .. 1.1` in
 *      `sel_upds_ver`, `3` page buttons `btn_upds_p1..p3`, `ACK_BTN_V30_LABEL`
 *      `+50.000 LT + 5 Tháp Đơn + 5 Tháp 3 + 1 Tournament`, preserves `upds_btn_wiki_0`).
 *   6. In-place Ver 3.0 command patchers:
 *      - `patchEnchantV30Command(rawElements)` — adds `"domain"` to `opt_loai.choices` & Huyết Vực copy.
 *      - `patchQuayTranV30Command(rawElements)` — updates `qt_m_wish` (`73 Pet Công Khai`) & `qt_m_awk` (`sig_domain_*` / Huyết Vực).
 *      - `patchTienHoaV30Command(rawElements)` — updates Tab 2 buttons & modals (`*_weapon_evo_m_wep`) to `Pháp Bảo Chân Thần (Vũ Khí • Bảo Ngọc • 34 Chiến Hồn)`.
 *   7. `patchCommandV28ToV30AckLabels(rawElements)` — sweeps `v2.8 -> v3.0` Ack Gate labels
 *      idempotently across existing slash commands without touching URLs, `?v=`, or prices.
 *
 * STRICT HOLD SAFETY:
 *   - Defaults to `--dry-run` (0 live CDP calls, 0 BotGhost mutations).
 *   - Backup path: `tmp/botghost_v3_0_pre_release_backup.json`.
 *   - Live CDP `--apply` uses `deployItemViaHardenedCDP` (`setSelected(stringIdOrNull)` only,
 *     LZString post-save verification, `validateSave === true`, `builderSaveRequired === false`).
 *
 * Usage:
 *   node scripts/deploy_v3_0_release_botghost.mjs --dry-run
 *   node scripts/deploy_v3_0_release_botghost.mjs --offline-dry-run
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import LZString from 'lz-string';

import { em, getEmojiEntry } from '../src/config/emojiHelper.js';
import { THUONGDOAN_ROUTES, TULONG_VEINS } from '../src/data/v30HeavyModesCatalog.js';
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
export const SUMI_GUILD_ID = '1026096141273661450';
export const ECONOMY_GROUP_ID = '1797485000003'; // Tu Tiên — Sinh Hoạt & Kinh Tế
export const PROFILE_GROUP_ID = '1772428218758'; // Tu Tiên — Hồ Sơ & Hệ Thống

export const V30_BOTGHOST_COMMAND_NAMES = Object.freeze([
  'truytinh',
  'batdiep',
  'thuongdoan',
  'tulong',
  'updates',
]);

// 65 chars <= 80 Discord button label limit
export const ACK_BTN_V30_LABEL = 'Xác Nhận & Nhận +50.000 LT + 5 Tháp Đơn + 5 Tháp 3 + 1 Tournament';
export const ACK_DONE_TITLE_V30 = `${em('su_sparkle')} ĐÃ XÁC NHẬN CẬP NHẬT v3.0 (+50.000 LT + 5 Tháp Đơn + 5 Tháp 3 + 1 Tournament)`;

const UNICODE_PICTO_RE = /(?:\p{Extended_Pictographic}|\uFE0F)/u;

export const DEFAULT_V30_BACKUP_OUT_PATH = path.join(
  ROOT,
  'tmp',
  'botghost_v3_0_pre_release_backup.json',
);
export const DEFAULT_RELEASE_BACKUP_OUT_PATH = DEFAULT_V30_BACKUP_OUT_PATH;

export const DEFAULT_OFFLINE_BACKUPS = [
  path.resolve(ROOT, '../sumi-profile-backend/tmp/botghost_lendon_v2_pre_apply_backup.json'),
  DEFAULT_V30_BACKUP_OUT_PATH,
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\brain\\6c4e030b-fb59-4575-8414-9779337f61d9\\scratch\\botghost_v2_8_pre_release_backup.json',
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\brain\\6c4e030b-fb59-4575-8414-9779337f61d9\\scratch\\botghost_v2_7_pre_release_backup.json',
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\brain\\6c4e030b-fb59-4575-8414-9779337f61d9\\scratch\\botghost_v2_6_pre_release_backup.json',
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\brain\\6c4e030b-fb59-4575-8414-9779337f61d9\\scratch\\botghost_v2_5_pre_release_backup.json',
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\scratch\\botghost_v2_4_pre_release_bump_backup.json',
  path.join(ROOT, 'tmp', 'botghost_v2_3_pre_release_bump_backup.json'),
];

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

function embedMsg(
  gb,
  id,
  {
    title = '',
    description = '',
    color = '#6366f1',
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
  fallbackEmojiKey = 'su_sparkle',
) {
  const meta = emojiMeta(emojiKey, fallbackEmojiKey);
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

function stampV30AckGateNodes(gb, prefix) {
  for (const n of gb.nodes) {
    if (n.id === `${prefix}_gate_btn` && n.data?.data) {
      n.data.data.label = ACK_BTN_V30_LABEL;
    }
    if (n.id === `${prefix}_gate_done_msg` && n.data?.data?.message?.embeds?.[0]) {
      n.data.data.message.embeds[0].title = ACK_DONE_TITLE_V30;
    }
  }
}

function attachPacedActionButton(gb, mainMsgId, {
  btnId,
  apiId,
  resVar,
  msgId,
  label,
  style,
  row,
  weight,
  emojiKey,
  fallbackEmojiKey = 'su_sparkle',
  method,
  url,
  rawBody = '',
  color = '#6366f1',
  x = 0,
  yBase = 760,
}) {
  const btn = gb.advBtn(
    btnId,
    mainMsgId,
    btnCfg(label, style, row, weight, 'hide', 'user', emojiKey, fallbackEmojiKey),
    { x, y: yBase },
  );
  const api = apiAction(gb, apiId, resVar, method, url, rawBody, { x, y: yBase + 160 });
  const msg = embedMsg(
    gb,
    msgId,
    {
      title: `{${resVar}.response.title}`,
      description: `{${resVar}.response.description}`,
      color,
      footer: `{${resVar}.response.footer}`,
      editId: mainMsgId,
      messageType: 'basic',
    },
    { x, y: yBase + 320 },
  );
  gb.chain([btn, api, msg]);
  return btn;
}

// ============================================================================
// 1. /truytinh — « Quan Tinh Trích Nguyệt » (Lv.1+, 0 LT capital, 8 turns/day)
// ============================================================================
export function buildTruyTinhV30Command() {
  const gb = new GraphBuilder();
  gb.rootSlash(
    'truytinh',
    'Quan Tinh Trích Nguyệt — Đài Quan Tinh hằng ngày (Lv.1+, 0 LT vốn, 8 lượt & Bình Lưu Ly 12h)',
    { ephemeral: false },
  );
  gb.errorHandlerWait();

  const hubApi = apiAction(
    gb,
    'tt_hub_api',
    'tt_hub_res',
    'GET',
    `${BACKEND_BASE}/api/v30/truytinh/hub/{user_id}?bg=1&username={user_displayName}`,
    '',
    { x: 0, y: 180 },
  );
  gb.link('root', hubApi);

  const noAckBranch = attachUpdateAckBranch(gb, 'tt', hubApi, 'tt_hub_res', {
    ackUrl: `${BACKEND_BASE}/api/update/ack?bg=1`,
    who_can_press: 'user',
    x: 0,
    y: 360,
  });
  stampV30AckGateNodes(gb, 'tt');

  const mainMsg = embedMsg(
    gb,
    'tt_msg_0',
    {
      title: '{tt_hub_res.response.title}',
      description: '{tt_hub_res.response.description}',
      color: '#6366f1',
      footer: '{tt_hub_res.response.footer}',
      actionId: 'tt_msg_0',
      messageType: 'advanced',
    },
    { x: 320, y: 560 },
  );
  gb.link(noAckBranch, mainMsg);

  // Row 1: 3 Observe Action buttons (`thu_tinh_vong`, `ngung_nguyet_kinh`, `dan_thien_khi`)
  const observeSpecs = [
    { key: 'vong', action: 'thu_tinh_vong', label: 'Thu Tinh Võng', emoji: 'tt_sao_bang', fb: 'su_realm_star', weight: '1', x: -600 },
    { key: 'kinh', action: 'ngung_nguyet_kinh', label: 'Ngưng Nguyệt Kính', emoji: 'tt_nguyet_hoa', fb: 'su_el_quang', weight: '2', x: -240 },
    { key: 'khi', action: 'dan_thien_khi', label: 'Dẫn Thiên Khí', emoji: 'tt_tinh_van', fb: 'su_el_hondon', weight: '3', x: 120 },
  ];
  for (const sp of observeSpecs) {
    attachPacedActionButton(gb, mainMsg, {
      btnId: `tt_btn_${sp.key}`,
      apiId: `tt_api_${sp.key}`,
      resVar: `tt_res_${sp.key}`,
      msgId: `tt_msg_${sp.key}`,
      label: sp.label,
      style: 'PRIMARY',
      row: '1',
      weight: sp.weight,
      emojiKey: sp.emoji,
      fallbackEmojiKey: sp.fb,
      method: 'POST',
      url: `${BACKEND_BASE}/api/v30/truytinh/observe?bg=1`,
      rawBody: JSON.stringify({
        userId: '{user_id}',
        action: sp.action,
        username: '{user_displayName}',
      }),
      color: '#6366f1',
      x: sp.x,
    });
  }

  // Row 2: [Thu Bình Lưu Ly] + [Nâng Kính Tinh Bàn] + [Làm Mới Đài]
  attachPacedActionButton(gb, mainMsg, {
    btnId: 'tt_btn_jar',
    apiId: 'tt_api_jar',
    resVar: 'tt_res_jar',
    msgId: 'tt_msg_jar',
    label: 'Thu Bình Lưu Ly',
    style: 'SUCCESS',
    row: '2',
    weight: '1',
    emojiKey: 'tt_binh_luu_ly',
    fallbackEmojiKey: 'potion_luck_major',
    method: 'POST',
    url: `${BACKEND_BASE}/api/v30/truytinh/claim-jar?bg=1`,
    rawBody: JSON.stringify({ userId: '{user_id}', username: '{user_displayName}' }),
    color: '#10b981',
    x: 480,
  });

  attachPacedActionButton(gb, mainMsg, {
    btnId: 'tt_btn_upg',
    apiId: 'tt_api_upg',
    resVar: 'tt_res_upg',
    msgId: 'tt_msg_upg',
    label: 'Nâng Kính Tinh Bàn',
    style: 'SECONDARY',
    row: '2',
    weight: '2',
    emojiKey: 'tt_kinh_tinh_ban',
    fallbackEmojiKey: 'su_realm_star',
    method: 'POST',
    url: `${BACKEND_BASE}/api/v30/truytinh/upgrade-tool?bg=1`,
    rawBody: JSON.stringify({ userId: '{user_id}', username: '{user_displayName}' }),
    color: '#10b981',
    x: 840,
  });

  attachPacedActionButton(gb, mainMsg, {
    btnId: 'tt_btn_ref',
    apiId: 'tt_api_ref',
    resVar: 'tt_res_ref',
    msgId: 'tt_msg_ref',
    label: 'Làm Mới Đài',
    style: 'SECONDARY',
    row: '2',
    weight: '3',
    emojiKey: 'tt_tinh_huy',
    fallbackEmojiKey: 'su_sparkle',
    method: 'GET',
    url: `${BACKEND_BASE}/api/v30/truytinh/hub/{user_id}?bg=1&username={user_displayName}`,
    rawBody: '',
    color: '#6366f1',
    x: 1200,
  });

  return {
    name: 'truytinh',
    kind: 'slash',
    groupId: ECONOMY_GROUP_ID,
    enabled: true,
    elements: gb.elements(),
  };
}

// ============================================================================
// 2. /batdiep — « Bách Hoa Bộ Điệp » (Lv.1+, 0 LT capital, 12 turns/day)
// ============================================================================
export function buildBatDiepV30Command() {
  const gb = new GraphBuilder();
  gb.rootSlash(
    'batdiep',
    'Bách Hoa Bộ Điệp — Vườn Bách Hoa hằng ngày (Lv.1+, 0 LT vốn, 12 lượt & 2 Chuông Gió 6h)',
    { ephemeral: false },
  );
  gb.errorHandlerWait();

  const hubApi = apiAction(
    gb,
    'bd_hub_api',
    'bd_hub_res',
    'GET',
    `${BACKEND_BASE}/api/v30/batdiep/hub/{user_id}?bg=1&username={user_displayName}`,
    '',
    { x: 0, y: 180 },
  );
  gb.link('root', hubApi);

  const noAckBranch = attachUpdateAckBranch(gb, 'bd', hubApi, 'bd_hub_res', {
    ackUrl: `${BACKEND_BASE}/api/update/ack?bg=1`,
    who_can_press: 'user',
    x: 0,
    y: 360,
  });
  stampV30AckGateNodes(gb, 'bd');

  const mainMsg = embedMsg(
    gb,
    'bd_msg_0',
    {
      title: '{bd_hub_res.response.title}',
      description: '{bd_hub_res.response.description}',
      color: '#ec4899',
      footer: '{bd_hub_res.response.footer}',
      actionId: 'bd_msg_0',
      messageType: 'advanced',
    },
    { x: 320, y: 560 },
  );
  gb.link(noAckBranch, mainMsg);

  // Row 1: 3 Catch Action buttons (`vot_nhe`, `don_gio`, `chieu_huong`)
  const catchSpecs = [
    { key: 'vot', action: 'vot_nhe', label: 'Vợt Nhẹ', emoji: 'bd_vot_to_tien', fb: 'ui_compass_dir', weight: '1', x: -600 },
    { key: 'gio', action: 'don_gio', label: 'Đón Gió', emoji: 'bd_diep_xuan_ha', fb: 'su_sakura', weight: '2', x: -240 },
    { key: 'huong', action: 'chieu_huong', label: 'Chiếu Hương', emoji: 'bd_diep_thu_dong', fb: 'su_el_thuy', weight: '3', x: 120 },
  ];
  for (const sp of catchSpecs) {
    attachPacedActionButton(gb, mainMsg, {
      btnId: `bd_btn_${sp.key}`,
      apiId: `bd_api_${sp.key}`,
      resVar: `bd_res_${sp.key}`,
      msgId: `bd_msg_${sp.key}`,
      label: sp.label,
      style: 'PRIMARY',
      row: '1',
      weight: sp.weight,
      emojiKey: sp.emoji,
      fallbackEmojiKey: sp.fb,
      method: 'POST',
      url: `${BACKEND_BASE}/api/v30/batdiep/catch?bg=1`,
      rawBody: JSON.stringify({
        userId: '{user_id}',
        action: sp.action,
        username: '{user_displayName}',
      }),
      color: '#ec4899',
      x: sp.x,
    });
  }

  // Row 2: [Thu Chuông Gió] + [Nâng Vợt Tơ Tiên] + [Làm Mới Vườn]
  attachPacedActionButton(gb, mainMsg, {
    btnId: 'bd_btn_chime',
    apiId: 'bd_api_chime',
    resVar: 'bd_res_chime',
    msgId: 'bd_msg_chime',
    label: 'Thu Chuông Gió',
    style: 'SUCCESS',
    row: '2',
    weight: '1',
    emojiKey: 'bd_chuong_gio',
    fallbackEmojiKey: 'shop_flower_tea',
    method: 'POST',
    url: `${BACKEND_BASE}/api/v30/batdiep/claim-chime?bg=1`,
    rawBody: JSON.stringify({ userId: '{user_id}', slot: 'all', username: '{user_displayName}' }),
    color: '#10b981',
    x: 480,
  });

  attachPacedActionButton(gb, mainMsg, {
    btnId: 'bd_btn_upg',
    apiId: 'bd_api_upg',
    resVar: 'bd_res_upg',
    msgId: 'bd_msg_upg',
    label: 'Nâng Vợt Tơ Tiên',
    style: 'SECONDARY',
    row: '2',
    weight: '2',
    emojiKey: 'bd_phan_tien',
    fallbackEmojiKey: 'su_sparkle',
    method: 'POST',
    url: `${BACKEND_BASE}/api/v30/batdiep/upgrade-net?bg=1`,
    rawBody: JSON.stringify({ userId: '{user_id}', username: '{user_displayName}' }),
    color: '#10b981',
    x: 840,
  });

  attachPacedActionButton(gb, mainMsg, {
    btnId: 'bd_btn_ref',
    apiId: 'bd_api_ref',
    resVar: 'bd_res_ref',
    msgId: 'bd_msg_ref',
    label: 'Làm Mới Vườn',
    style: 'SECONDARY',
    row: '2',
    weight: '3',
    emojiKey: 'bd_linh_mat',
    fallbackEmojiKey: 'potion_luck_supreme',
    method: 'GET',
    url: `${BACKEND_BASE}/api/v30/batdiep/hub/{user_id}?bg=1&username={user_displayName}`,
    rawBody: '',
    color: '#ec4899',
    x: 1200,
  });

  return {
    name: 'batdiep',
    kind: 'slash',
    groupId: ECONOMY_GROUP_ID,
    enabled: true,
    elements: gb.elements(),
  };
}

// ============================================================================
// 3. /thuongdoan — « Vân Hải Tiên Chu Thương Đoàn » (Lv.45+, Heavy CapEx)
// ============================================================================
export function buildThuongDoanV30Command() {
  const gb = new GraphBuilder();
  gb.rootSlash(
    'thuongdoan',
    'Vân Hải Tiên Chu Thương Đoàn — Đầu tư thương hội Lv.45+ (an toàn 100% gốc, chu kỳ 24h)',
    { ephemeral: false },
  );
  gb.errorHandlerWait();

  const hubApi = apiAction(
    gb,
    'td_hub_api',
    'td_hub_res',
    'GET',
    `${BACKEND_BASE}/api/v30/thuongdoan/hub/{user_id}?bg=1&username={user_displayName}`,
    '',
    { x: 0, y: 180 },
  );
  gb.link('root', hubApi);

  const noAckBranch = attachUpdateAckBranch(gb, 'td', hubApi, 'td_hub_res', {
    ackUrl: `${BACKEND_BASE}/api/update/ack?bg=1`,
    who_can_press: 'user',
    x: 0,
    y: 360,
  });
  stampV30AckGateNodes(gb, 'td');

  const mainMsg = embedMsg(
    gb,
    'td_msg_0',
    {
      title: '{td_hub_res.response.title}',
      description: '{td_hub_res.response.description}',
      color: '#d97706',
      footer: '{td_hub_res.response.footer}',
      actionId: 'td_msg_0',
      messageType: 'advanced',
    },
    { x: 320, y: 560 },
  );
  gb.link(noAckBranch, mainMsg);

  // Row 1: Select Menu — Dispatch Voyage on one of 3 routes
  const routeOpts = THUONGDOAN_ROUTES.map((r) => ({
    label: `Xuất Bến: ${r.name} (${r.riskLabel})`,
    description: `${r.region} • Hợp hệ: ${r.affinityLabel}`,
    emoji_id: emojiId(r.emoji_key, 'ui_compass_dir'),
    value: r.id,
  }));
  const routeSel = addSelectMenu(
    gb,
    'sel_td_route',
    mainMsg,
    {
      placeholder: 'Chọn tuyến hải lộ để xuất bến Thương Đoàn (24h)...',
      customVariableName: 'sel_td_route',
      basic_options: routeOpts,
      row: '1',
      weight: '1',
      showReplies: 'hide',
      who_can_press: 'user',
    },
    { x: -720, y: 760 },
  );
  const dispatchApi = apiAction(
    gb,
    'td_api_dispatch',
    'td_res_dispatch',
    'POST',
    `${BACKEND_BASE}/api/v30/thuongdoan/dispatch?bg=1`,
    JSON.stringify({
      userId: '{user_id}',
      routeId: '{sel_td_route}',
      username: '{user_displayName}',
    }),
    { x: -720, y: 920 },
  );
  const dispatchMsg = embedMsg(
    gb,
    'td_msg_dispatch',
    {
      title: '{td_res_dispatch.response.title}',
      description: '{td_res_dispatch.response.description}',
      color: '#d97706',
      footer: '{td_res_dispatch.response.footer}',
      editId: mainMsg,
      messageType: 'basic',
    },
    { x: -720, y: 1080 },
  );
  gb.chain([routeSel, dispatchApi, dispatchMsg]);

  // Row 2: 3 Event Resolution buttons (`optimal`, `cautious`, `risky`)
  const evtSpecs = [
    { key: 'opt', choice: 'optimal', label: 'Xử Lý Chuẩn Xác', style: 'PRIMARY', emoji: 'td_an_thuong_hoi', fb: 'daily_shop_emblem', weight: '1', x: -340 },
    { key: 'safe', choice: 'cautious', label: 'Phương Án An Toàn', style: 'SECONDARY', emoji: 'td_hai_do_cuu_chau', fb: 'su_wiki_scroll', weight: '2', x: 20 },
    { key: 'risk', choice: 'risky', label: 'Mạo Hiểm Đột Phá', style: 'DANGER', emoji: 'td_bao_linh_khi', fb: 'su_el_loi', weight: '3', x: 380 },
  ];
  for (const sp of evtSpecs) {
    attachPacedActionButton(gb, mainMsg, {
      btnId: `td_btn_evt_${sp.key}`,
      apiId: `td_api_evt_${sp.key}`,
      resVar: `td_res_evt_${sp.key}`,
      msgId: `td_msg_evt_${sp.key}`,
      label: sp.label,
      style: sp.style,
      row: '2',
      weight: sp.weight,
      emojiKey: sp.emoji,
      fallbackEmojiKey: sp.fb,
      method: 'POST',
      url: `${BACKEND_BASE}/api/v30/thuongdoan/resolve-event?bg=1`,
      rawBody: JSON.stringify({
        userId: '{user_id}',
        choice: sp.choice,
        username: '{user_displayName}',
      }),
      color: '#10b981',
      x: sp.x,
    });
  }

  // Row 3: [Quyết Toán Chuyến] + [Nâng Bậc Tiên Chu] + [Làm Mới Bến]
  attachPacedActionButton(gb, mainMsg, {
    btnId: 'td_btn_claim',
    apiId: 'td_api_claim',
    resVar: 'td_res_claim',
    msgId: 'td_msg_claim',
    label: 'Quyết Toán Chuyến',
    style: 'SUCCESS',
    row: '3',
    weight: '1',
    emojiKey: 'td_kien_hang_si',
    fallbackEmojiKey: 'dungeon_chest_buff',
    method: 'POST',
    url: `${BACKEND_BASE}/api/v30/thuongdoan/claim?bg=1`,
    rawBody: JSON.stringify({ userId: '{user_id}', username: '{user_displayName}' }),
    color: '#10b981',
    x: 740,
  });

  attachPacedActionButton(gb, mainMsg, {
    btnId: 'td_btn_upg',
    apiId: 'td_api_upg',
    resVar: 'td_res_upg',
    msgId: 'td_msg_upg',
    label: 'Nâng Bậc Tiên Chu',
    style: 'PRIMARY',
    row: '3',
    weight: '2',
    emojiKey: 'td_phi_thuyen_t4',
    fallbackEmojiKey: 'dao_ap_crest',
    method: 'POST',
    url: `${BACKEND_BASE}/api/v30/thuongdoan/upgrade?bg=1`,
    rawBody: JSON.stringify({ userId: '{user_id}', username: '{user_displayName}' }),
    color: '#10b981',
    x: 1100,
  });

  attachPacedActionButton(gb, mainMsg, {
    btnId: 'td_btn_ref',
    apiId: 'td_api_ref',
    resVar: 'td_res_ref',
    msgId: 'td_msg_ref',
    label: 'Làm Mới Bến',
    style: 'SECONDARY',
    row: '3',
    weight: '3',
    emojiKey: 'td_phi_thuyen_t1',
    fallbackEmojiKey: 'ui_compass_dir',
    method: 'GET',
    url: `${BACKEND_BASE}/api/v30/thuongdoan/hub/{user_id}?bg=1&username={user_displayName}`,
    rawBody: '',
    color: '#d97706',
    x: 1460,
  });

  return {
    name: 'thuongdoan',
    kind: 'slash',
    groupId: ECONOMY_GROUP_ID,
    enabled: true,
    elements: gb.elements(),
  };
}

// ============================================================================
// 4. /tulong — « Long Mạch Tụ Linh Đại Trận » (Lv.75+, 100% Private PvE)
// ============================================================================
export function buildTuLongV30Command() {
  const gb = new GraphBuilder();
  gb.rootSlash(
    'tulong',
    'Long Mạch Tụ Linh Đại Trận — Mật thất PvE cá nhân Lv.75+ (an toàn 100% gốc, chu kỳ 24h)',
    { ephemeral: false },
  );
  gb.errorHandlerWait();

  const hubApi = apiAction(
    gb,
    'tl_hub_api',
    'tl_hub_res',
    'GET',
    `${BACKEND_BASE}/api/v30/tulong/hub/{user_id}?bg=1&username={user_displayName}`,
    '',
    { x: 0, y: 180 },
  );
  gb.link('root', hubApi);

  const noAckBranch = attachUpdateAckBranch(gb, 'tl', hubApi, 'tl_hub_res', {
    ackUrl: `${BACKEND_BASE}/api/update/ack?bg=1`,
    who_can_press: 'user',
    x: 0,
    y: 360,
  });
  stampV30AckGateNodes(gb, 'tl');

  const mainMsg = embedMsg(
    gb,
    'tl_msg_0',
    {
      title: '{tl_hub_res.response.title}',
      description: '{tl_hub_res.response.description}',
      color: '#0ea5e9',
      footer: '{tl_hub_res.response.footer}',
      actionId: 'tl_msg_0',
      messageType: 'advanced',
    },
    { x: 320, y: 560 },
  );
  gb.link(noAckBranch, mainMsg);

  // Row 1: Select Menu — Activate Private PvE Dragon Vein
  const veinOpts = TULONG_VEINS.map((v) => ({
    label: `Khai Mạch: ${v.name} (${v.riskLabel})`,
    description: v.depth,
    emoji_id: emojiId(v.emoji_key, 'su_realm_star'),
    value: v.id,
  }));
  const veinSel = addSelectMenu(
    gb,
    'sel_tl_vein',
    mainMsg,
    {
      placeholder: 'Chọn Long Mạch để khai trận tụ linh 24h (100% PvE riêng)...',
      customVariableName: 'sel_tl_vein',
      basic_options: veinOpts,
      row: '1',
      weight: '1',
      showReplies: 'hide',
      who_can_press: 'user',
    },
    { x: -720, y: 760 },
  );
  const activateApi = apiAction(
    gb,
    'tl_api_activate',
    'tl_res_activate',
    'POST',
    `${BACKEND_BASE}/api/v30/tulong/activate?bg=1`,
    JSON.stringify({
      userId: '{user_id}',
      veinId: '{sel_tl_vein}',
      username: '{user_displayName}',
    }),
    { x: -720, y: 920 },
  );
  const activateMsg = embedMsg(
    gb,
    'tl_msg_activate',
    {
      title: '{tl_res_activate.response.title}',
      description: '{tl_res_activate.response.description}',
      color: '#0ea5e9',
      footer: '{tl_res_activate.response.footer}',
      editId: mainMsg,
      messageType: 'basic',
    },
    { x: -720, y: 1080 },
  );
  gb.chain([veinSel, activateApi, activateMsg]);

  // Row 2: 3 Stabilize Action buttons (`optimal`, `cautious`, `risky`)
  const stbSpecs = [
    { key: 'opt', action: 'optimal', label: 'Trấn Mạch Chuẩn Xác', style: 'PRIMARY', emoji: 'tl_tran_ban_bat_quai', fb: 'ui_compass_dir', weight: '1', x: -340 },
    { key: 'safe', action: 'cautious', label: 'Ổn Định An Toàn', style: 'SECONDARY', emoji: 'tl_tran_ky', fb: 'dao_ap_crest', weight: '2', x: 20 },
    { key: 'risk', action: 'risky', label: 'Cưỡng Ép Đột Phá', style: 'DANGER', emoji: 'tl_dia_hoa_xung', fb: 'su_el_hoa', weight: '3', x: 380 },
  ];
  for (const sp of stbSpecs) {
    attachPacedActionButton(gb, mainMsg, {
      btnId: `tl_btn_stb_${sp.key}`,
      apiId: `tl_api_stb_${sp.key}`,
      resVar: `tl_res_stb_${sp.key}`,
      msgId: `tl_msg_stb_${sp.key}`,
      label: sp.label,
      style: sp.style,
      row: '2',
      weight: sp.weight,
      emojiKey: sp.emoji,
      fallbackEmojiKey: sp.fb,
      method: 'POST',
      url: `${BACKEND_BASE}/api/v30/tulong/stabilize?bg=1`,
      rawBody: JSON.stringify({
        userId: '{user_id}',
        action: sp.action,
        username: '{user_displayName}',
      }),
      color: '#10b981',
      x: sp.x,
    });
  }

  // Row 3: [Thu Hoạch Nguyên Khối] + [Nâng Cấp Đại Trận] + [Làm Mới Trận]
  attachPacedActionButton(gb, mainMsg, {
    btnId: 'tl_btn_harv',
    apiId: 'tl_api_harv',
    resVar: 'tl_res_harv',
    msgId: 'tl_msg_harv',
    label: 'Thu Hoạch Nguyên Khối',
    style: 'SUCCESS',
    row: '3',
    weight: '1',
    emojiKey: 'tl_nguyen_khoi_cuc_pham',
    fallbackEmojiKey: 'su_el_hondon',
    method: 'POST',
    url: `${BACKEND_BASE}/api/v30/tulong/harvest?bg=1`,
    rawBody: JSON.stringify({ userId: '{user_id}', username: '{user_displayName}' }),
    color: '#10b981',
    x: 740,
  });

  attachPacedActionButton(gb, mainMsg, {
    btnId: 'tl_btn_upg',
    apiId: 'tl_api_upg',
    resVar: 'tl_res_upg',
    msgId: 'tl_msg_upg',
    label: 'Nâng Cấp Đại Trận',
    style: 'PRIMARY',
    row: '3',
    weight: '2',
    emojiKey: 'tl_long_mach_cuc',
    fallbackEmojiKey: 'su_realm_star',
    method: 'POST',
    url: `${BACKEND_BASE}/api/v30/tulong/upgrade?bg=1`,
    rawBody: JSON.stringify({ userId: '{user_id}', username: '{user_displayName}' }),
    color: '#10b981',
    x: 1100,
  });

  attachPacedActionButton(gb, mainMsg, {
    btnId: 'tl_btn_ref',
    apiId: 'tl_api_ref',
    resVar: 'tl_res_ref',
    msgId: 'tl_msg_ref',
    label: 'Làm Mới Trận',
    style: 'SECONDARY',
    row: '3',
    weight: '3',
    emojiKey: 'tl_linh_thach_moi',
    fallbackEmojiKey: 'su_linhthach',
    method: 'GET',
    url: `${BACKEND_BASE}/api/v30/tulong/hub/{user_id}?bg=1&username={user_displayName}`,
    rawBody: '',
    color: '#0ea5e9',
    x: 1460,
  });

  return {
    name: 'tulong',
    kind: 'slash',
    groupId: ECONOMY_GROUP_ID,
    enabled: true,
    elements: gb.elements(),
  };
}

// ============================================================================
// 5. /updates — Ver 3.0 (23 versions 3.0 .. 1.1, 3 page buttons, Wiki button)
// ============================================================================
export function buildUpdatesV30Command() {
  const gb = new GraphBuilder();
  gb.rootSlash(
    'updates',
    'Xem bản cập nhật mới nhất (v3.0 — +50.000 LT + 5 Tháp Đơn + 5 Tháp 3 + 1 Tournament)',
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
      color: '#f59e0b',
      actionId: 'upds_msg_0',
      messageType: 'advanced',
    },
    { x: 0, y: 360 },
  );
  gb.link(updsApi, mainMsg);

  // Row 1 (4 buttons): [Ack v3.0] + [Trang 1/3] .. [Trang 3/3]
  const bClaim = gb.advBtn(
    'btn_upds_claim_1',
    mainMsg,
    btnCfg(ACK_BTN_V30_LABEL, 'SUCCESS', '1', '1', 'show', 'user', 'su_linhthach'),
    { x: -800, y: 560 },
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
    { x: -800, y: 720 },
  );
  const claimMsg = embedMsg(
    gb,
    'upds_claim_msg',
    {
      title: `${em('su_level_up')} QUÀ CẬP NHẬT v3.0`,
      description: '{upds_claim_res.response.message}',
      color: '#10b981',
    },
    { x: -800, y: 880 },
  );
  gb.chain([bClaim, claimApi, claimMsg]);

  const pageSpecs = [
    { page: 1, label: 'Trang 1/3', emoji: 'su_crossed_swords', weight: '2', x: -420 },
    { page: 2, label: 'Trang 2/3', emoji: 'su_realm_star', weight: '3', x: -60 },
    { page: 3, label: 'Trang 3/3', emoji: 'su_linhthach', weight: '4', x: 300 },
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
      `${BACKEND_BASE}/api/update?version=3.0&page=${ps.page}&bg=1`,
      '',
      { x: ps.x, y: 720 },
    );
    const pMsg = embedMsg(
      gb,
      `upds_p${ps.page}_msg`,
      {
        title: `{upds_p${ps.page}_res.response.title}`,
        description: `{upds_p${ps.page}_res.response.description}`,
        color: '#f59e0b',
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
    { x: 700, y: 560 },
  );
  const linkNode = gb.nodes.find((n) => n.id === 'upds_btn_wiki_0');
  if (linkNode?.data?.data) {
    delete linkNode.data.data.showReplies;
  }

  // Row 3: Version History Select Menu (23 versions: v3.0 .. v1.1, <= 25 Discord max)
  const verOpts = [
    { label: 'Phiên bản v3.0 (Mới nhất • +50k LT + 11 Thẻ Reset)', description: '5 Vampire + 15 Huyết Vực, 15 Gen-2, 34 Chiến Hồn CT, 90 Món Mới & 4 Mode Kinh Tế', emoji_id: emojiId('su_crossed_swords', 'su_sparkle'), value: '3.0' },
    { label: 'Phiên bản v2.8 (Vạn Giới Chinh Đồ)', description: 'Cổng Web realm.thodong.com, /chinhdo, 900x900, 5 Pet Sinh Tử, Mê Cung Slime & Tri Linh', emoji_id: emojiId('explorer_world_map_v14', 'su_realm_star'), value: '2.8' },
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
    { label: 'Phiên bản v1.6 (+1.000 LT)', description: 'Gieo Quẻ (/gieoque), Luck Potion & /nhiemvu', emoji_id: emojiId('su_sparkle', 'su_sparkle'), value: '1.6' },
    { label: 'Phiên bản v1.5.2 (+500 LT)', description: 'Chuẩn hóa thuật ngữ chiến đấu, /wiki Linh Vực & /farm DM', emoji_id: emojiId('su_wiki_scroll', 'su_sparkle'), value: '1.5.2' },
    { label: 'Phiên bản v1.5 (Big Update)', description: 'Cân bằng PvE, +550% Pet, Khắc Ấn D->S, Buff SET & Pity 350', emoji_id: emojiId('su_sparkle', 'su_sparkle'), value: '1.5' },
    { label: 'Phiên bản v1.4.7 (+800 LT)', description: '/autosell, Tháp 500 tầng, Web Battle Logs & cân bằng', emoji_id: emojiId('su_gacha_dice', 'su_sparkle'), value: '1.4.7' },
    { label: 'Phiên bản v1.4 (+800 LT)', description: 'Đạo Áp, Shop Ngày, Chiếm Đoạt Linh Mạch & /explorer 12 Map', emoji_id: emojiId('su_crossed_swords', 'su_sparkle'), value: '1.4' },
    { label: 'Phiên bản v1.3 (+800 LT)', description: 'Linh Vực, 50 Pet, 100 Pháp Bảo, Nông Trại /farm & /exchange', emoji_id: emojiId('su_thunder_hax', 'su_sparkle'), value: '1.3' },
    { label: 'Phiên bản v1.2 (+800 LT)', description: 'Khắc Ấn D->S, 6 Việc Làm /job, Tháp Thí Luyện & Túi Đồ /inv', emoji_id: emojiId('su_enchant_anvil', 'su_sparkle'), value: '1.2' },
    { label: 'Phiên bản v1.1 (+800 LT)', description: 'Kích hoạt HAX Engine, PvE Tự Do, /info, /phapbao & /linhthu', emoji_id: emojiId('su_wiki_scroll', 'su_sparkle'), value: '1.1' },
  ];

  const histSel = addSelectMenu(
    gb,
    'sel_upds_ver',
    mainMsg,
    {
      placeholder: 'Xem lại lịch sử các phiên bản (v3.0 .. v1.1)...',
      customVariableName: 'sel_upds_ver',
      basic_options: verOpts,
      row: '3',
      weight: '1',
      showReplies: 'hide',
      who_can_press: 'user',
    },
    { x: 1080, y: 560 },
  );

  const histApi = apiAction(
    gb,
    'upds_hist_api',
    'upds_hres',
    'GET',
    `${BACKEND_BASE}/api/update?version={sel_upds_ver}&page=1&bg=1`,
    '',
    { x: 1080, y: 720 },
  );
  const histMsg = embedMsg(
    gb,
    'upds_hist_msg',
    {
      title: '{upds_hres.response.title}',
      description: '{upds_hres.response.description}',
      color: '#f59e0b',
      editId: 'upds_msg_0',
    },
    { x: 1080, y: 880 },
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
// 6. In-Place Command Patchers (/enchant, /quaytran, /tienhoa) & Ack Sweep
// ============================================================================
export const V30_PATCHED_COMMAND_NAMES = Object.freeze([
  'enchant',
  'quaytran',
  'tienhoa',
]);

export function patchEnchantV30Command(rawElements) {
  const els = cloneJson(Array.isArray(rawElements) ? rawElements : rawElements?.elements || []);
  let patchedCount = 0;

  const nextLoaiDesc = 'Chọn loại mục tiêu Khắc Ấn: pet (Linh Thú), item (Pháp Bảo) hoặc domain (Huyết Vực Cứu Cực)';
  const nextTargetDesc = 'Mã ID, Emoji hoặc tên Linh Thú / Pháp Bảo / Huyết Vực Cứu Cực (vd: active, sig_domain_nu_so)';
  const nextRootDesc = 'Khắc Ấn Linh Thú, Pháp Bảo hoặc Huyết Vực Cứu Cực bậc D → S (tăng +0% đến +40% toàn chỉ số)';

  for (const el of els) {
    if (el.id === 'root' && el.data && typeof el.data.description === 'string') {
      if (el.data.description !== nextRootDesc && !el.data.description.includes('Huyết Vực')) {
        el.data.description = nextRootDesc;
        patchedCount += 1;
      }
      continue;
    }

    const d = el.data?.data;
    if (!d) continue;

    if (el.id === 'opt_loai' || (el.type === 'option' && d.name === 'loai')) {
      if (!Array.isArray(d.choices)) {
        d.choices = ['pet', 'item', 'domain'];
        patchedCount += 1;
      } else {
        const hasDomain = d.choices.some((c) =>
          typeof c === 'string'
            ? c.toLowerCase() === 'domain'
            : String(c?.value || c?.name || '').toLowerCase() === 'domain',
        );
        if (!hasDomain) {
          if (d.choices.length > 0 && typeof d.choices[0] === 'object' && d.choices[0] !== null) {
            d.choices.push({ name: 'domain', value: 'domain' });
          } else {
            d.choices.push('domain');
          }
          patchedCount += 1;
        }
      }
      if (d.description !== nextLoaiDesc) {
        d.description = nextLoaiDesc;
        patchedCount += 1;
      }
    } else if (el.id === 'opt_muc_tieu' || (el.type === 'option' && d.name === 'muc_tieu')) {
      if (d.description !== nextTargetDesc) {
        d.description = nextTargetDesc;
        patchedCount += 1;
      }
    }
  }

  return Object.assign(els, { elements: els, patchedCount });
}

export function patchQuayTranV30Command(rawElements) {
  const els = cloneJson(Array.isArray(rawElements) ? rawElements : rawElements?.elements || []);
  let patchedCount = 0;

  const nextAwkLabel = 'Mã Trấn Bảo / Huyết Vực (sig_weapon/domain)';
  const nextAwkPlaceholder = 'VD: sig_weapon_kim_si_dai_bang_co, sig_domain_nu_so (Huyết Vực)';

  for (const el of els) {
    const d = el.data?.data;
    if (!d || d.type !== 'modal' || !d.modal_settings) continue;

    if (el.id === 'qt_m_wish' || d.modal_id === 'qt_m_wish') {
      const curTitle = String(d.modal_settings.title || '');
      const nextTitle = curTitle.replace(/\b53\s+Pet(?:\s+Công\s+Khai)?\b/g, '73 Pet Công Khai');
      if (nextTitle !== curTitle) {
        d.modal_settings.title = nextTitle;
        patchedCount += 1;
      }
    } else if (el.id === 'qt_m_awk' || d.modal_id === 'qt_m_awk') {
      const comp0 = Array.isArray(d.modal_settings.components) ? d.modal_settings.components[0] : null;
      if (comp0) {
        if (comp0.label !== nextAwkLabel) {
          comp0.label = nextAwkLabel;
          patchedCount += 1;
        }
        if (comp0.placeholder !== nextAwkPlaceholder) {
          comp0.placeholder = nextAwkPlaceholder;
          patchedCount += 1;
        }
      }
    }
  }

  return Object.assign(els, { elements: els, patchedCount });
}

export function patchTienHoaV30Command(rawElements) {
  const els = cloneJson(Array.isArray(rawElements) ? rawElements : rawElements?.elements || []);
  let patchedCount = 0;

  const nextTabLabel = '2. Pháp Bảo Chân Thần (Vũ Khí • Bảo Ngọc • 34 Chiến Hồn)';
  const nextActLabel = 'Tiến Hóa Pháp Bảo Chân Thần';
  const nextModalTitle = 'Pháp Bảo Chân Thần (VK•Ngọc•34 Chiến Hồn)';
  const nextC0Label = 'Mã/UID Pháp Bảo (VK•Ngọc•34 Hồn, trống=tự)';
  const nextC0Placeholder = 'Pháp Bảo Chân Thần (Vũ Khí • Bảo Ngọc • 34 Chiến Hồn): weapon_mythic_1, soul_mythic_1';
  const nextC1Label = 'Pháp Bảo phôi hiến tế (trống = tự lấy dư)';
  const nextC1Placeholder = 'Bỏ trống để tự lấy Vũ Khí / Bảo Ngọc / Chiến Hồn Thần Thoại dư';

  for (const el of els) {
    const d = el.data?.data;
    if (!d) continue;

    if (el.type === 'advMessageButton' && /(?:^|_)btn_weapon_evo$/.test(String(el.id || ''))) {
      if (d.label !== nextTabLabel) {
        d.label = nextTabLabel;
        patchedCount += 1;
      }
    } else if (el.type === 'advMessageButton' && /_weapon_evo_b_wep$/.test(String(el.id || ''))) {
      if (d.label !== nextActLabel) {
        d.label = nextActLabel;
        patchedCount += 1;
      }
    } else if (d.type === 'modal' && /_weapon_evo_m_wep$/.test(String(el.id || '')) && d.modal_settings) {
      if (d.modal_settings.title !== nextModalTitle) {
        d.modal_settings.title = nextModalTitle;
        patchedCount += 1;
      }
      const comps = Array.isArray(d.modal_settings.components) ? d.modal_settings.components : [];
      if (comps[0]) {
        if (comps[0].label !== nextC0Label) {
          comps[0].label = nextC0Label;
          patchedCount += 1;
        }
        if (comps[0].placeholder !== nextC0Placeholder) {
          comps[0].placeholder = nextC0Placeholder;
          patchedCount += 1;
        }
      }
      if (comps[1]) {
        if (comps[1].label !== nextC1Label) {
          comps[1].label = nextC1Label;
          patchedCount += 1;
        }
        if (comps[1].placeholder !== nextC1Placeholder) {
          comps[1].placeholder = nextC1Placeholder;
          patchedCount += 1;
        }
      }
    }
  }

  return Object.assign(els, { elements: els, patchedCount });
}

function replaceV28ToV30AckString(str) {
  if (typeof str !== 'string') return str;
  let next = str;
  next = next.replace(
    /ĐÃ XÁC NHẬN CẬP NHẬT v2\.[0-8](?![0-9])\s*\((?:\+25\.000 LT \+ 10k Tri Linh|\+2x Dải Lụa Cầu Phúc Miễn Phí)\)/g,
    'ĐÃ XÁC NHẬN CẬP NHẬT v3.0 (+50.000 LT + 5 Tháp Đơn + 5 Tháp 3 + 1 Tournament)',
  );
  next = next.replace(
    /Xác Nhận & Nhận (?:\+25\.000 LT \+ 10k Tri Linh|\+2x Dải Lụa Cầu Phúc Miễn Phí)/g,
    ACK_BTN_V30_LABEL,
  );
  next = next.replace(/ĐÃ XÁC NHẬN CẬP NHẬT v2\.[0-8](?![0-9])/g, 'ĐÃ XÁC NHẬN CẬP NHẬT v3.0');
  next = next.replace(/Xác Nhận Đã Đọc & Nhận Quà v2\.[0-8](?![0-9])/g, 'Xác Nhận Đã Đọc & Nhận Quà v3.0');
  next = next.replace(/CẬP NHẬT MỚI v2\.[0-8](?![0-9])/g, 'CẬP NHẬT MỚI v3.0');
  next = next.replace(/QUÀ CẬP NHẬT v2\.[0-8](?![0-9])/g, 'QUÀ CẬP NHẬT v3.0');
  next = next.replace(/Bản Cập Nhật Lớn v2\.[0-8](?![0-9])/g, 'Bản Cập Nhật Lớn v3.0');
  return next;
}

export function patchCommandV28ToV30AckLabels(rawElements) {
  const els = cloneJson(Array.isArray(rawElements) ? rawElements : rawElements?.elements || []);
  let patchedStrings = 0;

  const walk = (val) => {
    if (typeof val === 'string') {
      const updated = replaceV28ToV30AckString(val);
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
// 7. Offline Snapshot Loader, Strict Validator & Release Plan Builder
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
      return { path: candidate, inventory: inv };
    }
  }
  return {
    path: null,
    inventory: { slash: [], event: [], custom: [] },
  };
}

export function validateV30BotGhostElements(els, label, { strictSymbols = true } = {}) {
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
        try {
          new RegExp(val.trim(), 'i');
        } catch (reErr) {
          errs.push(`[${label}] Invalid RegExp on ${el.id}: ${reErr?.message || reErr}`);
        }
      }
    }
  }

  if (strictSymbols) {
    try {
      assertStrictBotGhostGraph(els, label);
    } catch (e) {
      errs.push(e?.message || String(e));
    }

    // Prevent BotGhost button-wipe bug: editId messages with messageType='advanced' and 0 child components wipe buttons on edit!
    const componentParents = new Set(
      els
        .filter((e) => e?.source && e?.sourceHandle === 'components_source')
        .map((e) => e.source),
    );
    for (const el of els) {
      const d = el?.data?.data;
      if (
        el?.type === 'action'
        && d?.type === 'advanced_message'
        && d?.target?.editId
        && d?.messageType === 'advanced'
        && !componentParents.has(el.id)
      ) {
        errs.push(
          `[${label}] Button-wipe hazard on ${el.id}: editId message uses messageType='advanced' with 0 component children (must use 'basic')`,
        );
      }
    }
  }

  return errs;
}

export function buildV30BotGhostPlan(inventory = null) {
  const resolvedInv =
    inventory || loadOfflineInventorySnapshot().inventory || { slash: [], event: [], custom: [] };
  const retiredSet = new Set(RETIRED_V27_COMMANDS);
  const validationErrors = [];

  const rawCommands = [
    { raw: buildTruyTinhV30Command(), reasonCreate: 'create-truytinh-v3.0', reasonRebuild: 'rebuild-truytinh-v3.0' },
    { raw: buildBatDiepV30Command(), reasonCreate: 'create-batdiep-v3.0', reasonRebuild: 'rebuild-batdiep-v3.0' },
    { raw: buildThuongDoanV30Command(), reasonCreate: 'create-thuongdoan-v3.0', reasonRebuild: 'rebuild-thuongdoan-v3.0' },
    { raw: buildTuLongV30Command(), reasonCreate: 'create-tulong-v3.0', reasonRebuild: 'rebuild-tulong-v3.0' },
    { raw: buildUpdatesV30Command(), reasonCreate: 'create-updates-v3.0-23vers', reasonRebuild: 'rebuild-updates-v3.0-23vers' },
  ];

  const commands = [];
  for (const spec of rawCommands) {
    const resolvedEls = resolveNodeOptionsFromInventory(spec.raw.elements, resolvedInv);
    validationErrors.push(
      ...validateV30BotGhostElements(resolvedEls, `/${spec.raw.name} (v3.0)`, { strictSymbols: true }),
    );
    const existing = (resolvedInv.slash || []).find((c) => c?.name === spec.raw.name);
    const existingGroupId = existing?.groupId && existing.groupId !== GA_GROUP_ID ? existing.groupId : null;
    commands.push({
      ...spec.raw,
      groupId: existingGroupId || spec.raw.groupId || PROFILE_GROUP_ID,
      elements: resolvedEls,
      allowCreate: true,
      strictSymbols: true,
      compressedKb: Number((LZString.compressToBase64(JSON.stringify(resolvedEls)).length / 1024).toFixed(2)),
      reason: existing ? spec.reasonRebuild : spec.reasonCreate,
    });
  }

  // In-place Ver 3.0 patches for existing /enchant, /quaytran, /tienhoa (+ combined Ack Gate sweep)
  const patchSpecs = [
    { name: 'enchant', patchFn: patchEnchantV30Command, reason: 'patch-enchant-v3.0-domain' },
    { name: 'quaytran', patchFn: patchQuayTranV30Command, reason: 'patch-quaytran-v3.0-73pets-domain' },
    { name: 'tienhoa', patchFn: patchTienHoaV30Command, reason: 'patch-tienhoa-v3.0-tab2-34souls' },
  ];
  const patchedCommands = [];
  const patchedNames = new Set();
  for (const ps of patchSpecs) {
    const existing = (resolvedInv.slash || []).find((c) => c?.name === ps.name);
    if (!existing) continue;
    const rawEls = decompressBotGhostTree(existing);
    if (!Array.isArray(rawEls)) continue;

    const patched = ps.patchFn(rawEls);
    const ackCombined = patchCommandV28ToV30AckLabels(patched.elements);

    const idempPatch = ps.patchFn(ackCombined.elements);
    if (idempPatch.patchedCount !== 0) {
      validationErrors.push(`In-place Ver 3.0 patch idempotency check failed for /${ps.name}`);
    }
    const idempAck = patchCommandV28ToV30AckLabels(ackCombined.elements);
    if (idempAck.patchedStrings !== 0) {
      validationErrors.push(`Ack sweep idempotency check failed for patched /${ps.name}`);
    }
    validationErrors.push(
      ...validateV30BotGhostElements(ackCombined.elements, `patch:/${ps.name}`, { strictSymbols: false }),
    );
    patchedNames.add(ps.name);
    if (patched.patchedCount === 0 && ackCombined.patchedStrings === 0) continue;

    patchedCommands.push({
      kind: 'slash',
      name: ps.name,
      groupId: existing.groupId || PROFILE_GROUP_ID,
      elements: ackCombined.elements,
      allowCreate: false,
      strictSymbols: false,
      patchedFields: patched.patchedCount,
      patchedAckStrings: ackCombined.patchedStrings,
      compressedKb: Number((LZString.compressToBase64(JSON.stringify(ackCombined.elements)).length / 1024).toFixed(2)),
      reason: ps.reason,
    });
  }

  // Sweep v2.8 -> v3.0 Ack Gate labels across all other non-retired slash commands
  const sweptCommands = [];
  let sweptStrings = 0;
  const rebuiltNames = new Set(V30_BOTGHOST_COMMAND_NAMES);
  for (const cmd of resolvedInv.slash || []) {
    if (!cmd || rebuiltNames.has(cmd.name) || patchedNames.has(cmd.name) || retiredSet.has(cmd.name)) continue;
    const rawEls = decompressBotGhostTree(cmd);
    if (!Array.isArray(rawEls)) continue;
    const ackSwept = patchCommandV28ToV30AckLabels(rawEls);
    if (ackSwept.patchedStrings === 0) continue;
    const secondPass = patchCommandV28ToV30AckLabels(ackSwept.elements);
    if (secondPass.patchedStrings !== 0) {
      validationErrors.push(`Ack sweep idempotency check failed for /${cmd.name}`);
    }
    validationErrors.push(
      ...validateV30BotGhostElements(ackSwept.elements, `ack-sweep:/${cmd.name}`, { strictSymbols: false }),
    );
    sweptStrings += ackSwept.patchedStrings;
    sweptCommands.push({
      kind: 'slash',
      name: cmd.name,
      groupId: cmd.groupId || PROFILE_GROUP_ID,
      elements: ackSwept.elements,
      allowCreate: false,
      strictSymbols: false,
      patchedStrings: ackSwept.patchedStrings,
      reason: 'ack-gate-v3.0',
    });
  }

  return {
    ok: validationErrors.length === 0,
    commands,
    patchedCommands,
    sweptCommands,
    validationErrors,
    summary: {
      commands: commands.map((c) => ({
        name: c.name,
        groupId: c.groupId,
        elements: c.elements.length,
        compressedKb: c.compressedKb,
        reason: c.reason,
      })),
      patchedCommands: patchedCommands.map((c) => ({
        name: c.name,
        groupId: c.groupId,
        elements: c.elements.length,
        patchedFields: c.patchedFields,
        patchedAckStrings: c.patchedAckStrings,
        compressedKb: c.compressedKb,
        reason: c.reason,
      })),
      ackSweep: {
        commands_swept: sweptCommands.length,
        strings_updated: sweptStrings,
      },
      updatesVersions: 23,
      backupOutPath: DEFAULT_V30_BACKUP_OUT_PATH,
    },
  };
}

export function verifyPostSaveV30Inventory(postInv) {
  const getSlash = (cmdName) => (postInv?.slash || []).find((c) => c?.name === cmdName) || null;
  const getSlashDecomp = (cmdName) => {
    const item = getSlash(cmdName);
    return item ? decompressBotGhostTree(item) || [] : [];
  };

  const economyNames = ['truytinh', 'batdiep', 'thuongdoan', 'tulong'];
  const economyElementCounts = {};
  let newEconomyCommandsVerified = 0;
  for (const name of economyNames) {
    const els = getSlashDecomp(name);
    economyElementCounts[name] = els.length;
    if (els.length >= 25) newEconomyCommandsVerified += 1;
  }

  const updDecomp = getSlashDecomp('updates');
  const updVerSel = updDecomp.find((e) => e.id === 'sel_upds_ver');
  const updatesVersionChoices = updVerSel?.data?.data?.basic_options?.length || 0;
  const updatesLatestValue = updVerSel?.data?.data?.basic_options?.[0]?.value || null;
  const updatesHasWikiBtn = updDecomp.some((e) => e.id === 'upds_btn_wiki_0');

  const patchChecks = {
    enchantDomainChoice: null,
    quaytranV30Copy: null,
    tienhoaTab2Copy: null,
  };
  const encDecomp = getSlashDecomp('enchant');
  if (encDecomp.length > 0) {
    patchChecks.enchantDomainChoice = patchEnchantV30Command(encDecomp).patchedCount === 0;
  }
  const qtDecomp = getSlashDecomp('quaytran');
  if (qtDecomp.length > 0) {
    patchChecks.quaytranV30Copy = patchQuayTranV30Command(qtDecomp).patchedCount === 0;
  }
  const thDecomp = getSlashDecomp('tienhoa');
  if (thDecomp.length > 0) {
    patchChecks.tienhoaTab2Copy = patchTienHoaV30Command(thDecomp).patchedCount === 0;
  }

  const retiredSet = new Set(RETIRED_V27_COMMANDS);
  const staleRefs = [];
  for (const cmd of postInv?.slash || []) {
    if (!cmd || retiredSet.has(cmd.name) || cmd.name === 'updates') continue;
    const rawEls = decompressBotGhostTree(cmd);
    if (!Array.isArray(rawEls)) continue;
    const check = patchCommandV28ToV30AckLabels(rawEls);
    if (check.patchedStrings > 0) {
      staleRefs.push({ name: cmd.name, count: check.patchedStrings });
    }
  }

  const summary = {
    economyElementCounts,
    newEconomyCommandsVerified,
    updatesElements: updDecomp.length,
    updatesVersionChoices,
    updatesLatestValue,
    updatesHasWikiBtn,
    patchChecks,
    staleV28AckCount: staleRefs.length,
    staleRefs,
  };

  if (
    newEconomyCommandsVerified !== 4
    || updatesVersionChoices !== 23
    || updatesLatestValue !== '3.0'
    || !updatesHasWikiBtn
    || patchChecks.enchantDomainChoice === false
    || patchChecks.quaytranV30Copy === false
    || patchChecks.tienhoaTab2Copy === false
    || staleRefs.length > 0
  ) {
    throw new Error(`Post-save v3.0 BotGhost verification failed: ${JSON.stringify(summary)}`);
  }
  return summary;
}

export async function applyV30ReleaseViaLiveCDP({
  backupOutPath = DEFAULT_V30_BACKUP_OUT_PATH,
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

  const plan = buildV30BotGhostPlan(preInventory);
  if (!plan.ok) {
    throw new Error(`v3.0 BotGhost live plan validation failed: ${plan.validationErrors.join(' | ')}`);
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
      await new Promise((r) => setTimeout(r, 1000));
    }
    return res;
  };

  const savedCommands = [];
  for (const cmd of plan.commands) {
    console.log(`[deploy_v3_0_release_botghost] Deploying /${cmd.name} (${cmd.reason})...`);
    savedCommands.push(await deployWithRetry(cmd, `slash /${cmd.name}`));
  }

  const savedPatched = [];
  for (const cmd of plan.patchedCommands || []) {
    console.log(
      `[deploy_v3_0_release_botghost] Patching /${cmd.name} (${cmd.reason}: ${cmd.patchedFields} fields, ${cmd.patchedAckStrings} ack strings)...`,
    );
    savedPatched.push(await deployWithRetry(cmd, `patch /${cmd.name}`));
  }

  const savedSwept = [];
  for (let i = 0; i < plan.sweptCommands.length; i += 1) {
    const cmd = plan.sweptCommands[i];
    console.log(
      `[deploy_v3_0_release_botghost] Ack-sweeping [${i + 1}/${plan.sweptCommands.length}] /${cmd.name} (${cmd.patchedStrings} strings)...`,
    );
    savedSwept.push(await deployWithRetry(cmd, `ack-sweep /${cmd.name}`));
  }

  await ensureBuilderFn();
  const postInventory = await scanInventoryFn();
  const audit = verifyPostSaveV30Inventory(postInventory);

  return {
    ok: true,
    mode: 'live-cdp-apply',
    backup_saved_to: backupOutPath,
    saved_commands: savedCommands.length,
    saved_patched: savedPatched.length,
    saved_ack_swept: savedSwept.length,
    audit,
  };
}

export function executeV30ReleaseDeploy({ apply = false } = {}) {
  if (apply) {
    throw new Error('LIVE_CDP_APPLY_DISABLED_IN_OFFLINE_STAGE: use applyV30ReleaseViaLiveCDP() or CLI --apply.');
  }
  const { path: backupPath, inventory } = loadOfflineInventorySnapshot();
  const plan = buildV30BotGhostPlan(inventory);
  if (!plan.ok) {
    throw new Error(`v3.0 BotGhost offline dry-run validation failed: ${plan.validationErrors.join(' | ')}`);
  }
  return {
    ok: true,
    mode: 'offline-dry-run',
    backup_source: backupPath,
    backup_out_path: DEFAULT_V30_BACKUP_OUT_PATH,
    validationErrors: plan.validationErrors,
    summary: plan.summary,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const isApply = args.includes('--apply');
  if (isApply) {
    const result = await applyV30ReleaseViaLiveCDP();
    console.log('[deploy_v3_0_release_botghost] LIVE CDP --apply PASSED:');
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  const result = executeV30ReleaseDeploy({ apply: false });
  console.log('[deploy_v3_0_release_botghost] OFFLINE DRY-RUN VALIDATION PASSED:');
  console.log(JSON.stringify(result, null, 2));
}

const isDirectCli = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectCli) {
  main().catch((err) => {
    console.error('[deploy_v3_0_release_botghost] FATAL:', err);
    process.exitCode = 1;
  });
}

export {
  ensureBuilderMounted20s,
  scanBotGhostInventoryV26,
  deployItemViaHardenedCDP,
};
