/**
 * scripts/deploy_v2_7_release_botghost.mjs
 *
 * Official SuMi Ver 2.7 Offline-First Release Deployer:
 *   1. `buildUocNguyenV27Command()` — `/uocnguyen` slash command (`who_can_press: 'user'`,
 *      Ack Gate `v2.7`, `?bg=1`, Hub + 3 Nấc Dâng Lễ buttons + Chọn Phúc Lợi Hoa Đăng dropdown
 *      + Quầy Đổi Phúc Duyên 10-item dropdown + Hái Lộc Linh Thụ + Bảng Công Đức + Đeo Danh Hiệu Modal + Làm Mới).
 *   2. `buildUpdatesV27Command()` — `/updates` slash command (`21` versions `2.7..1.1` in `sel_upds_ver`,
 *      `4` page buttons `btn_upds_p1..p4`, `ACK_BTN_V27_LABEL` `+2x Dải Lụa Cầu Phúc Miễn Phí`, keeps `upds_btn_wiki_0`).
 *   3. `patchGieoQueWithIncense(rawElements)` — merges `/thaplinhhuong` into `/gieoque` via `[Thắp Linh Hương]`
 *      button (`POST /api/gieoque/incense?bg=1`) on both `gq_draw_msg` & `gq_draw_msg_clean` (`who_can_press: 'user'`).
 *   4. `patchMarryWithTwoStepDivorce(rawElements)` — merges `/divorce` into `/marry` via `[Ly Hôn]` button
 *      when `can_divorce == true` -> 2-step confirmation (`POST /api/marry/divorce-confirm?bg=1`,
 *      `POST /api/marry/divorce-execute?bg=1`, `POST /api/marry/divorce-cancel?bg=1`, `who_can_press: 'user'`).
 *   5. `patchAutorollWithSignaturePool(rawElements)` — adds `signature` (Đài Quay Trấn — Cứu Cực, `10%` phí)
 *      to `opt_loai` and `cuu_cuc` to `opt_muc_tieu` on `/autoroll` (`POST /api/autoroll?bg=1`).
 *   6. `patchCommandV26ToV27AckLabels(rawElements)` — sweeps `v2.6 -> v2.7` Ack Gate labels across remaining commands
 *      without altering prices, `?v=` query strings, or SVG coordinates.
 *   7. `RETIRED_V27_COMMANDS = ['dothach', 'blackjack', 'slots', 'crash', 'thaplinhhuong', 'divorce']`
 *      (explicitly preserving `/coinflip`, `/bet`, `/thutrieu`).
 *
 * Usage:
 *   node scripts/deploy_v2_7_release_botghost.mjs --offline-dry-run
 *   node scripts/deploy_v2_7_release_botghost.mjs --dry-run
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import LZString from 'lz-string';

import { em, getEmojiEntry } from '../src/config/emojiHelper.js';
import {
  WISH_BLESSING_SHOP_ITEMS,
  WISH_LIFESTYLE_BUFFS,
} from '../src/data/v27WishCatalog.js';
import {
  GA_GROUP_ID,
  GraphBuilder,
  attachUpdateAckBranch,
  cdpEval,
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

if (!globalThis.WebSocket) {
  globalThis.WebSocket = WebSocket;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

export const BACKEND_BASE = 'https://api.thodong.com';
export const SUMI_GUILD_ID = '1026096141273661450';
export const PROFILE_GROUP_ID = '1782127263978';

export const ACK_BTN_V27_LABEL = 'Xác Nhận & Nhận +2x Dải Lụa Cầu Phúc Miễn Phí';
export const ACK_DONE_TITLE_V27 = `${em('su_sparkle')} ĐÃ XÁC NHẬN CẬP NHẬT v2.7 (+2x Dải Lụa Cầu Phúc Miễn Phí)`;

export const RETIRED_V27_COMMANDS = Object.freeze([
  'dothach',
  'blackjack',
  'slots',
  'crash',
  'thaplinhhuong',
  'divorce',
]);

export const PRESERVED_V27_MINIGAME_COMMANDS = Object.freeze([
  'coinflip',
  'bet',
  'thutrieu',
]);

const UNICODE_PICTO_RE = /(?:\p{Extended_Pictographic}|\uFE0F)/u;

export const DEFAULT_OFFLINE_BACKUPS = [
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\brain\\6c4e030b-fb59-4575-8414-9779337f61d9\\scratch\\botghost_v2_6_pre_release_backup.json',
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\brain\\6c4e030b-fb59-4575-8414-9779337f61d9\\scratch\\botghost_v2_5_pre_release_backup.json',
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\scratch\\botghost_v2_4_pre_release_bump_backup.json',
  path.join(ROOT, 'tmp/botghost_v2_3_pre_release_bump_backup.json'),
];

export const DEFAULT_RELEASE_BACKUP_OUT_PATH =
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\brain\\6c4e030b-fb59-4575-8414-9779337f61d9\\scratch\\botghost_v2_7_pre_release_backup.json';

const CDP_LIST_URL = 'http://127.0.0.1:9222/json/list';
const CDP_TIMEOUT_MS = 22000;
const CDP_SAVE_TIMEOUT_MS = 65000;

const STALE_PRE_V27_ACK_PATTERNS = [
  /Xác Nhận Đã Đọc & Nhận Quà v2\.[0-6](?![0-9])/i,
  /ĐÃ XÁC NHẬN CẬP NHẬT v2\.[0-6](?![0-9])/i,
  /CẬP NHẬT MỚI v2\.[0-6](?![0-9])/i,
  /QUÀ CẬP NHẬT v2\.[0-6](?![0-9])/i,
  /Phúc Lợi Đọc Bản Tin v2\.[0-6](?![0-9])/i,
  /Bản Cập Nhật Lớn v2\.[0-6](?![0-9])/i,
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

function stripDiscordAndUnicodeTags(raw = '') {
  return stripUnicodePictographs(
    String(raw || '').replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, ''),
  );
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
    color = '#f472b6',
    imageUrl = '',
    thumbnailUrl = '',
    footer = '',
    editId = null,
    actionId = null,
    ephemeral = false,
  },
  pos = { x: 0, y: 0 },
) {
  const target = editId ? { editId } : { reply: true };
  const data = {
    messageType: 'basic',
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

function modalAction(gb, id, modalId, title, fields, pos = { x: 0, y: 0 }) {
  return gb.act(
    id,
    'modal',
    {
      modal_id: modalId,
      modal_settings: {
        title: stripUnicodePictographs(title).slice(0, 45),
        components: fields.map((f) => ({
          label: stripUnicodePictographs(f.label).slice(0, 45),
          variable: f.variable,
          maxLength: String(f.maxLength || '64'),
          minLength: String(f.minLength || '1'),
          placeholder: stripUnicodePictographs(f.placeholder || '').slice(0, 100),
          required: f.required !== false,
          inputStyle: 'SHORT',
          defaultValue: String(f.defaultValue ?? ''),
          hidden: '',
        })),
      },
      ephemeral: false,
      validated: true,
      linked: true,
    },
    pos,
  );
}

function attachUpdateAckV27(gb, prefix, sourceNodeId, resVarName, opts = {}) {
  const whoCanPress = opts.who_can_press || 'user';
  const noBranchId = attachUpdateAckBranch(gb, prefix, sourceNodeId, resVarName, {
    ...opts,
    who_can_press: whoCanPress,
  });
  for (const n of gb.nodes) {
    if (n.id === `${prefix}_gate_btn` && n.data?.data) {
      n.data.data.label = ACK_BTN_V27_LABEL;
      n.data.data.who_can_press = whoCanPress;
      n.data.data.who_can_press_message = AUTHOR_ONLY_MSG;
    }
    if (n.id === `${prefix}_gate_msg` && n.data?.data?.message?.embeds?.[0]) {
      n.data.data.message.embeds[0].title = `${em('su_level_up')} CẬP NHẬT MỚI v2.7`;
    }
    if (n.id === `${prefix}_gate_done_msg` && n.data?.data?.message?.embeds?.[0]) {
      n.data.data.message.embeds[0].title = ACK_DONE_TITLE_V27;
    }
  }
  return noBranchId;
}

// ============================================================================
// 1. /uocnguyen — Linh Thụ Ước Nguyện & Thả Hoa Đăng (Ver 2.7)
// ============================================================================
export function buildUocNguyenV27Command() {
  const gb = new GraphBuilder();
  gb.rootSlash(
    'uocnguyen',
    'Linh Thụ Ước Nguyện & Thả Hoa Đăng — 3 nấc lễ vật, Phúc Lợi sinh hoạt & Quầy Phúc Duyên (0% PvP)',
    { ephemeral: false },
  );
  gb.errorHandlerWait();

  const hubApi = apiAction(
    gb,
    'un_hub_api',
    'un_hub_res',
    'GET',
    `${BACKEND_BASE}/api/uocnguyen/hub/{user_id}?bg=1`,
    '',
    { x: 0, y: 180 },
  );
  gb.link('root', hubApi);

  const okBranch = attachUpdateAckV27(gb, 'un_ack', hubApi, 'un_hub_res', { x: 0, y: 360 });

  const hubMsg = embedMsg(
    gb,
    'un_hub_msg',
    {
      title: '{un_hub_res.response.title}',
      description: '{un_hub_res.response.description}',
      color: '#f472b6',
      actionId: 'un_hub_msg',
    },
    { x: 0, y: 560 },
  );
  gb.link(okBranch, hubMsg);

  // Row 1: 3 Offering Tiers (2.000 / 6.000 / 18.000 LT)
  const bTier1 = gb.advBtn(
    'un_btn_tier1',
    hubMsg,
    btnCfg('Treo Dải Lụa (2.000 LT)', 'SUCCESS', '1', '1', 'show', 'user', 'wish_silk_ribbon'),
    { x: -1050, y: 760 },
  );
  const t1Api = apiAction(
    gb,
    'un_t1_api',
    'un_t1_res',
    'POST',
    `${BACKEND_BASE}/api/uocnguyen/offer?bg=1`,
    JSON.stringify({
      userId: '{user_id}',
      tier: 'silk_ribbon',
      username: '{user_displayName}',
    }),
    { x: -1050, y: 920 },
  );
  const t1Msg = embedMsg(
    gb,
    'un_t1_msg',
    {
      title: '{un_t1_res.response.title}',
      description: '{un_t1_res.response.description}',
      color: '{un_t1_res.response.color}',
    },
    { x: -1050, y: 1080 },
  );
  gb.chain([bTier1, t1Api, t1Msg]);

  const bTier2 = gb.advBtn(
    'un_btn_tier2',
    hubMsg,
    btnCfg('Thả Hoa Đăng (6.000 LT)', 'PRIMARY', '1', '2', 'show', 'user', 'wish_sky_lantern'),
    { x: -720, y: 760 },
  );
  const t2Api = apiAction(
    gb,
    'un_t2_api',
    'un_t2_res',
    'POST',
    `${BACKEND_BASE}/api/uocnguyen/offer?bg=1`,
    JSON.stringify({
      userId: '{user_id}',
      tier: 'sky_lantern',
      username: '{user_displayName}',
    }),
    { x: -720, y: 920 },
  );
  const t2Msg = embedMsg(
    gb,
    'un_t2_msg',
    {
      title: '{un_t2_res.response.title}',
      description: '{un_t2_res.response.description}',
      color: '{un_t2_res.response.color}',
    },
    { x: -720, y: 1080 },
  );
  gb.chain([bTier2, t2Api, t2Msg]);

  const bTier3 = gb.advBtn(
    'un_btn_tier3',
    hubMsg,
    btnCfg('Đèn Thiên Hà (18.000 LT)', 'DANGER', '1', '3', 'show', 'user', 'wish_celestial_lantern'),
    { x: -390, y: 760 },
  );
  const t3Api = apiAction(
    gb,
    'un_t3_api',
    'un_t3_res',
    'POST',
    `${BACKEND_BASE}/api/uocnguyen/offer?bg=1`,
    JSON.stringify({
      userId: '{user_id}',
      tier: 'celestial_lantern',
      buffType: 'all',
      username: '{user_displayName}',
    }),
    { x: -390, y: 920 },
  );
  const t3Msg = embedMsg(
    gb,
    'un_t3_msg',
    {
      title: '{un_t3_res.response.title}',
      description: '{un_t3_res.response.description}',
      color: '{un_t3_res.response.color}',
    },
    { x: -390, y: 1080 },
  );
  gb.chain([bTier3, t3Api, t3Msg]);

  // Row 2: [Hái Lộc Linh Thụ] + [Bảng Công Đức] + [Đeo Danh Hiệu] + [Làm Mới]
  const bBloom = gb.advBtn(
    'un_btn_bloom',
    hubMsg,
    btnCfg('Hái Lộc Linh Thụ (50/50)', 'SUCCESS', '2', '1', 'show', 'user', 'wish_tree_bloom'),
    { x: -60, y: 760 },
  );
  const bloomApi = apiAction(
    gb,
    'un_bloom_api',
    'un_bloom_res',
    'POST',
    `${BACKEND_BASE}/api/uocnguyen/claim-bloom?bg=1`,
    JSON.stringify({ userId: '{user_id}' }),
    { x: -60, y: 920 },
  );
  const bloomMsg = embedMsg(
    gb,
    'un_bloom_msg',
    {
      title: '{un_bloom_res.response.title}',
      description: '{un_bloom_res.response.description}',
      color: '{un_bloom_res.response.color}',
    },
    { x: -60, y: 1080 },
  );
  gb.chain([bBloom, bloomApi, bloomMsg]);

  const bDonors = gb.advBtn(
    'un_btn_donors',
    hubMsg,
    btnCfg('Bảng Công Đức', 'SECONDARY', '2', '2', 'show', 'user', 'wish_celestial_lantern'),
    { x: 240, y: 760 },
  );
  const donorsApi = apiAction(
    gb,
    'un_donors_api',
    'un_donors_res',
    'GET',
    `${BACKEND_BASE}/api/uocnguyen/donors?bg=1`,
    '',
    { x: 240, y: 920 },
  );
  const donorsMsg = embedMsg(
    gb,
    'un_donors_msg',
    {
      title: '{un_donors_res.response.title}',
      description: '{un_donors_res.response.description}',
      color: '#a855f7',
    },
    { x: 240, y: 1080 },
  );
  gb.chain([bDonors, donorsApi, donorsMsg]);

  const bTitle = gb.advBtn(
    'un_btn_equip_title',
    hubMsg,
    btnCfg('Đeo Danh Hiệu', 'PRIMARY', '2', '3', 'hide', 'user', 'wish_blessing_point'),
    { x: 540, y: 760 },
  );
  const mTitle = modalAction(
    gb,
    'un_title_modal',
    'un_title_m',
    'Trang Bị / Gỡ Danh Hiệu Linh Thụ',
    [
      {
        label: 'Mã hoặc Tên Danh Hiệu (để "none" để gỡ)',
        variable: 'title_id',
        placeholder: 'VD: wish_title_hoa_dang, wish_title_linh_thu_chi_ton, none',
        maxLength: '64',
        required: true,
      },
    ],
    { x: 540, y: 920 },
  );
  const titleApi = apiAction(
    gb,
    'un_title_api',
    'un_title_res',
    'POST',
    `${BACKEND_BASE}/api/uocnguyen/equip-title?bg=1`,
    JSON.stringify({
      userId: '{user_id}',
      titleId: '{un_title_m.title_id}',
    }),
    { x: 540, y: 1080 },
  );
  const titleMsg = embedMsg(
    gb,
    'un_title_msg',
    {
      title: '{un_title_res.response.title}',
      description: '{un_title_res.response.description}',
      color: '{un_title_res.response.color}',
    },
    { x: 540, y: 1240 },
  );
  gb.chain([bTitle, mTitle, titleApi, titleMsg]);

  const bRefresh = gb.advBtn(
    'un_btn_refresh',
    hubMsg,
    btnCfg('Làm Mới', 'SECONDARY', '2', '4', 'hide', 'user', 'ui_refresh'),
    { x: 840, y: 760 },
  );
  const refApi = apiAction(
    gb,
    'un_ref_api',
    'un_ref_res',
    'GET',
    `${BACKEND_BASE}/api/uocnguyen/hub/{user_id}?bg=1`,
    '',
    { x: 840, y: 920 },
  );
  const refMsg = embedMsg(
    gb,
    'un_ref_msg',
    {
      title: '{un_ref_res.response.title}',
      description: '{un_ref_res.response.description}',
      color: '#f472b6',
      editId: 'un_hub_msg',
    },
    { x: 840, y: 1080 },
  );
  gb.chain([bRefresh, refApi, refMsg]);

  // Row 3: Quầy Đổi Phúc Duyên Select Menu (10 items from WISH_BLESSING_SHOP_ITEMS)
  const shopOpts = WISH_BLESSING_SHOP_ITEMS.map((item) => ({
    label: `${item.name} (${item.cost_points} Phúc Duyên)`,
    description: stripDiscordAndUnicodeTags(item.description || 'Quầy Đổi Phúc Duyên'),
    emoji_id: emojiId(item.emoji_key, 'wish_blessing_point'),
    value: item.shop_id,
  }));
  const shopSel = addSelectMenu(
    gb,
    'sel_un_shop',
    hubMsg,
    {
      placeholder: 'Quầy Đổi Phúc Duyên — Chọn Danh hiệu, Đạo Cảnh, Khung & Vật phẩm tuần...',
      customVariableName: 'un_pick_shop',
      basic_options: shopOpts,
      row: '3',
      weight: '1',
      showReplies: 'show',
      who_can_press: 'user',
    },
    { x: 1160, y: 760 },
  );
  const shopApi = apiAction(
    gb,
    'un_shop_api',
    'un_shop_res',
    'POST',
    `${BACKEND_BASE}/api/uocnguyen/shop-buy?bg=1`,
    JSON.stringify({
      userId: '{user_id}',
      shopId: '{un_pick_shop}',
    }),
    { x: 1160, y: 920 },
  );
  const shopMsg = embedMsg(
    gb,
    'un_shop_msg',
    {
      title: '{un_shop_res.response.title}',
      description: '{un_shop_res.response.description}',
      color: '{un_shop_res.response.color}',
    },
    { x: 1160, y: 1080 },
  );
  gb.chain([shopSel, shopApi, shopMsg]);

  // Row 4: Chọn Phúc Lợi khi Thả Hoa Đăng (6.000 LT)
  const buffOpts = WISH_LIFESTYLE_BUFFS.map((b) => ({
    label: `Thả Hoa Đăng + ${b.name} (6.000 LT • 3g)`,
    description: stripDiscordAndUnicodeTags(b.effect_summary),
    emoji_id: emojiId(b.emoji_key, 'wish_sky_lantern'),
    value: b.buff_id,
  }));
  const buffSel = addSelectMenu(
    gb,
    'sel_un_sky_buff',
    hubMsg,
    {
      placeholder: 'Thả Hoa Đăng Chọn Phúc Lợi (6.000 LT • 3 giờ)...',
      customVariableName: 'un_pick_buff',
      basic_options: buffOpts,
      row: '4',
      weight: '1',
      showReplies: 'show',
      who_can_press: 'user',
    },
    { x: 1500, y: 760 },
  );
  const buffApi = apiAction(
    gb,
    'un_sky_buff_api',
    'un_sky_buff_res',
    'POST',
    `${BACKEND_BASE}/api/uocnguyen/offer?bg=1`,
    JSON.stringify({
      userId: '{user_id}',
      tier: 'sky_lantern',
      buffType: '{un_pick_buff}',
      username: '{user_displayName}',
    }),
    { x: 1500, y: 920 },
  );
  const buffMsg = embedMsg(
    gb,
    'un_sky_buff_msg',
    {
      title: '{un_sky_buff_res.response.title}',
      description: '{un_sky_buff_res.response.description}',
      color: '{un_sky_buff_res.response.color}',
    },
    { x: 1500, y: 1080 },
  );
  gb.chain([buffSel, buffApi, buffMsg]);

  return {
    name: 'uocnguyen',
    kind: 'slash',
    groupId: PROFILE_GROUP_ID,
    enabled: true,
    elements: gb.elements(),
  };
}

// ============================================================================
// 2. /updates — Synced for Ver 2.7 (21 versions 2.7..1.1, 4 pages, +2x Ribbon)
// ============================================================================
export function buildUpdatesV27Command() {
  const gb = new GraphBuilder();
  gb.rootSlash(
    'updates',
    'Xem bản cập nhật mới nhất (v2.7 — /uocnguyen, Chủng tộc Thiên Thần & Kinh tế 2.7B • +2x Dải Lụa Cầu Phúc)',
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
      color: '#f472b6',
      actionId: 'upds_msg_0',
    },
    { x: 0, y: 360 },
  );
  gb.link(updsApi, mainMsg);

  // Row 1 (5 buttons): [Ack v2.7] + [Trang 1/4] + [Trang 2/4] + [Trang 3/4] + [Trang 4/4]
  const bClaim = gb.advBtn(
    'btn_upds_claim_1',
    mainMsg,
    btnCfg(ACK_BTN_V27_LABEL, 'SUCCESS', '1', '1', 'show', 'user', 'wish_silk_ribbon'),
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
      title: `${em('su_level_up')} QUÀ CẬP NHẬT v2.7`,
      description: '{upds_claim_res.response.message}',
      color: '#10b981',
    },
    { x: -900, y: 880 },
  );
  gb.chain([bClaim, claimApi, claimMsg]);

  const pageSpecs = [
    { page: 1, label: 'Trang 1/4', emoji: 'wish_tree_bloom', weight: '2', x: -550 },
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
      `${BACKEND_BASE}/api/update?version=2.7&page=${ps.page}&bg=1`,
      '',
      { x: ps.x, y: 720 },
    );
    const pMsg = embedMsg(
      gb,
      `upds_p${ps.page}_msg`,
      {
        title: `{upds_p${ps.page}_res.response.title}`,
        description: `{upds_p${ps.page}_res.response.description}`,
        color: '#f472b6',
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

  // Row 3: Version History Select Menu (21 versions: v2.7 .. v1.1)
  const verOpts = [
    { label: 'Phiên bản v2.7 (Mới nhất • +2x Dải Lụa)', description: '/uocnguyen, 33 Pet (Thiên Thần Angel), 526 Pháp Bảo, 96 Vực, Kinh tế 2.7B & Chống Clone', emoji_id: emojiId('wish_tree_bloom', 'su_sparkle'), value: '2.7' },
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
      placeholder: 'Xem lại lịch sử các phiên bản (v2.7 .. v1.1)...',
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
      color: '#f472b6',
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
// 3. Patch /gieoque — Merge /thaplinhhuong -> [Thắp Linh Hương] button
// ============================================================================
export function patchGieoQueWithIncense(rawElements) {
  const els = cloneJson(Array.isArray(rawElements) ? rawElements : rawElements?.elements || []);
  const nodesById = new Map(els.filter((e) => !e.source).map((e) => [e.id, e]));

  const hasAlready = nodesById.has('gq_btn_incense_rr') && nodesById.has('gq_btn_incense_clean');
  if (hasAlready) {
    return els;
  }

  const drawMsg = nodesById.get('gq_draw_msg');
  const drawMsgClean = nodesById.get('gq_draw_msg_clean');
  if (!drawMsg || !drawMsgClean) {
    throw new Error('/gieoque snapshot missing gq_draw_msg or gq_draw_msg_clean');
  }

  // Ensure gq_draw_msg_clean allows attached components
  if (drawMsgClean.data?.data) {
    drawMsgClean.data.data.messageType = 'advanced';
  }

  const sampleBtnNode = els.find((e) => e.type === 'advMessageButton');
  const sampleApiNode = els.find((e) => e.type === 'action' && e.data?.data?.type === 'api_action');
  const sampleMsgNode = els.find((e) => e.type === 'action' && e.data?.data?.type === 'advanced_message');
  const incenseMeta = emojiMeta('spirit_incense_burner', 'su_sparkle');

  const attachIncenseBranch = (parentMsgId, suffix, resVar, baseX, baseY) => {
    const btnId = `gq_btn_incense_${suffix}`;
    const apiId = `gq_inc_api_${suffix}`;
    const msgId = `gq_inc_msg_${suffix}`;
    if (nodesById.has(btnId)) return;

    const btnNode = {
      id: btnId,
      type: 'advMessageButton',
      draggable: true,
      position: { x: baseX, y: baseY },
      width: 240,
      height: 80,
      data: {
        node_options: sampleBtnNode?.data?.node_options
          ? cloneJson(sampleBtnNode.data.node_options)
          : { title: 'Button', description: 'A message button', isActionBlock: false },
        data: {
          type: 'button',
          label: 'Thắp Linh Hương',
          style: 'SUCCESS',
          ...(incenseMeta ? { emoji: incenseMeta, emoji_id: incenseMeta.id } : {}),
          row: '1',
          weight: '2',
          orderComponent: true,
          showReplies: 'show',
          who_can_press: 'user',
          who_can_press_message: AUTHOR_ONLY_MSG,
          validated: true,
        },
      },
    };

    const apiNode = {
      id: apiId,
      type: 'action',
      draggable: true,
      position: { x: baseX, y: baseY + 160 },
      width: 300,
      height: 109,
      data: {
        node_options: sampleApiNode?.data?.node_options
          ? cloneJson(sampleApiNode.data.node_options)
          : { title: 'Send HTTP Request', description: 'Send an HTTP request', isActionBlock: false },
        data: {
          type: 'api_action',
          validated: true,
          linked: true,
          name: resVar,
          ephemeral: false,
          request_options: {
            method: 'POST',
            url: `${BACKEND_BASE}/api/gieoque/incense?bg=1`,
            headers: [
              { key: 'Content-Type', value: 'application/json' },
              { key: 'x-api-key', value: '{SECRET_BACKEND_KEY}' },
            ],
            params: [],
            body: [],
            rawBody: JSON.stringify({
              userId: '{user_id}',
              username: '{user_displayName}',
              fallbackUsername: '{user_displayName}',
              avatarUrl: '{user_icon}',
            }),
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
              failOnError: false,
            },
          },
          success_handles: false,
        },
      },
    };

    const msgNode = {
      id: msgId,
      type: 'action',
      draggable: true,
      position: { x: baseX, y: baseY + 320 },
      width: 430,
      height: 109,
      data: {
        node_options: sampleMsgNode?.data?.node_options
          ? cloneJson(sampleMsgNode.data.node_options)
          : { title: 'Send or Edit a Message', description: 'Send Others AI Reply', isActionBlock: false },
        data: {
          type: 'advanced_message',
          validated: true,
          linked: true,
          messageType: 'basic',
          useComponentsV2: false,
          target: { reply: true },
          success_handles: false,
          ephemeral: false,
          message: {
            content: '',
            embeds: [
              {
                title: `{${resVar}.response.title}`,
                description: `{${resVar}.response.description}`,
                color: '#ec4899',
                url: '',
                thumbnail: { url: '' },
                image: { url: '' },
                footer: { text: '', icon_url: '' },
              },
            ],
          },
          components: [],
          componentsV2Data: null,
          reactions: '',
        },
      },
    };

    els.push(
      btnNode,
      apiNode,
      msgNode,
      {
        id: `reactflow__edge-${parentMsgId}components_source-${btnId}`,
        source: parentMsgId,
        sourceHandle: 'components_source',
        target: btnId,
        type: 'step',
        animated: false,
        arrowHeadType: 'arrowclosed',
      },
      {
        id: `reactflow__edge-${btnId}action-${apiId}action`,
        source: btnId,
        sourceHandle: 'action',
        target: apiId,
        targetHandle: 'action',
        type: 'custom',
        animated: false,
        arrowHeadType: 'arrowclosed',
      },
      {
        id: `reactflow__edge-${apiId}action-${msgId}action`,
        source: apiId,
        sourceHandle: 'action',
        target: msgId,
        targetHandle: 'action',
        type: 'custom',
        animated: false,
        arrowHeadType: 'arrowclosed',
      },
    );
    nodesById.set(btnId, btnNode);
    nodesById.set(apiId, apiNode);
    nodesById.set(msgId, msgNode);
  };

  attachIncenseBranch('gq_draw_msg', 'rr', 'gq_inc_res_1', -200, 1260);
  attachIncenseBranch('gq_draw_msg_clean', 'clean', 'gq_inc_res_2', 520, 1260);
  return els;
}

// ============================================================================
// 4. Patch /marry — Merge /divorce -> 2-step [Ly Hôn] flow on status
// ============================================================================
export function patchMarryWithTwoStepDivorce(rawElements) {
  const els = cloneJson(Array.isArray(rawElements) ? rawElements : rawElements?.elements || []);
  const nodesById = new Map(els.filter((e) => !e.source).map((e) => [e.id, e]));

  if (nodesById.has('m_btn_divorce_confirm')) {
    return els;
  }

  const statMsg = nodesById.get('msg_marry_stat');
  const mstGateNo = nodesById.get('mst_gate_no');
  if (!statMsg || !mstGateNo) {
    throw new Error('/marry snapshot missing msg_marry_stat or mst_gate_no');
  }

  const sampleCondNode = els.find((e) => e.type === 'condition');
  const sampleCondEq = els.find((e) => e.type === 'conditionChild' && e.data?.data?.type === 'equal_to');
  const sampleCondElse = els.find((e) => e.type === 'conditionChild' && e.data?.data?.type === 'else');
  const sampleBtnNode = els.find((e) => e.type === 'advMessageButton');
  const sampleApiNode = els.find((e) => e.type === 'action' && e.data?.data?.type === 'api_action');
  const sampleMsgNode = els.find((e) => e.type === 'action' && e.data?.data?.type === 'advanced_message');

  // Rewire mst_gate_no -> m_can_div_cond -> (yes -> msg_marry_stat_married, else -> msg_marry_stat)
  for (let i = els.length - 1; i >= 0; i -= 1) {
    const e = els[i];
    if (e.source === 'mst_gate_no' && e.target === 'msg_marry_stat') {
      els.splice(i, 1);
    }
  }

  const baseX = (statMsg.position?.x ?? 500) + 280;
  const baseY = (statMsg.position?.y ?? 940);

  const condId = 'm_can_div_cond';
  const condYesId = 'm_can_div_yes';
  const condNoId = 'm_can_div_no';
  const marriedMsgId = 'msg_marry_stat_married';

  const condNode = {
    id: condId,
    type: 'condition',
    draggable: true,
    position: { x: baseX - 140, y: baseY - 120 },
    width: 240,
    height: 110,
    data: {
      node_options: sampleCondNode?.data?.node_options
        ? cloneJson(sampleCondNode.data.node_options)
        : { title: 'Condition', description: 'Compare values', isActionBlock: false },
      data: {
        type: 'condition',
        condition_type: 'comparison',
        multiple: false,
        validated: true,
        linked: true,
        base_value: '{m_stat_res.response.can_divorce}',
        target: { self: true },
      },
    },
  };
  const condYesNode = {
    id: condYesId,
    type: 'conditionChild',
    draggable: true,
    position: { x: baseX, y: baseY - 10 },
    width: 200,
    height: 80,
    data: {
      node_options: sampleCondEq?.data?.node_options ? cloneJson(sampleCondEq.data.node_options) : {},
      data: {
        validated: true,
        type: 'equal_to',
        comparison_value: 'true',
        ignoreCase: true,
        option: '',
        not: false,
      },
    },
  };
  const condNoNode = {
    id: condNoId,
    type: 'conditionChild',
    draggable: true,
    position: { x: baseX - 280, y: baseY - 10 },
    width: 200,
    height: 80,
    data: {
      node_options: sampleCondElse?.data?.node_options ? cloneJson(sampleCondElse.data.node_options) : {},
      data: { type: 'else' },
    },
  };

  const marriedMsgNode = cloneJson(statMsg);
  marriedMsgNode.id = marriedMsgId;
  marriedMsgNode.position = { x: baseX, y: baseY + 110 };
  marriedMsgNode.data.data.messageType = 'advanced';
  marriedMsgNode.data.data.action_id = undefined;
  marriedMsgNode.data.data.editId = marriedMsgId;

  const warnMeta = emojiMeta('ui_warn', 'su_sparkle');
  const brokenMeta = emojiMeta('ui_heart_broken', 'ui_warn');
  const sparkleMeta = emojiMeta('su_sparkle');

  const btnDivConfirm = {
    id: 'm_btn_divorce_confirm',
    type: 'advMessageButton',
    draggable: true,
    position: { x: baseX, y: baseY + 280 },
    width: 220,
    height: 80,
    data: {
      node_options: sampleBtnNode?.data?.node_options
        ? cloneJson(sampleBtnNode.data.node_options)
        : { title: 'Button', description: 'A message button', isActionBlock: false },
      data: {
        type: 'button',
        label: 'Ly Hôn',
        style: 'DANGER',
        ...(brokenMeta ? { emoji: brokenMeta, emoji_id: brokenMeta.id } : {}),
        row: '1',
        weight: '1',
        orderComponent: true,
        showReplies: 'hide',
        who_can_press: 'user',
        who_can_press_message: AUTHOR_ONLY_MSG,
        validated: true,
      },
    },
  };

  const makeApi = (id, resVar, url, x, y) => ({
    id,
    type: 'action',
    draggable: true,
    position: { x, y },
    width: 300,
    height: 109,
    data: {
      node_options: sampleApiNode?.data?.node_options
        ? cloneJson(sampleApiNode.data.node_options)
        : { title: 'Send HTTP Request', description: 'Send an HTTP request', isActionBlock: false },
      data: {
        type: 'api_action',
        validated: true,
        linked: true,
        name: resVar,
        ephemeral: false,
        request_options: {
          method: 'POST',
          url,
          headers: [
            { key: 'Content-Type', value: 'application/json' },
            { key: 'x-api-key', value: '{SECRET_BACKEND_KEY}' },
          ],
          params: [],
          body: [],
          rawBody: JSON.stringify({ userId: '{user_id}' }),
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
            failOnError: false,
          },
        },
        success_handles: false,
      },
    },
  });

  const makeMsg = (id, title, desc, color, { editId = null, actionId = null, messageType = 'basic', x = 0, y = 0 }) => ({
    id,
    type: 'action',
    draggable: true,
    position: { x, y },
    width: 430,
    height: 109,
    data: {
      node_options: sampleMsgNode?.data?.node_options
        ? cloneJson(sampleMsgNode.data.node_options)
        : { title: 'Send or Edit a Message', description: 'Send Others AI Reply', isActionBlock: false },
      data: {
        type: 'advanced_message',
        validated: true,
        linked: true,
        messageType,
        useComponentsV2: false,
        target: editId ? { editId } : { reply: true },
        ...(editId ? { action_id: editId } : {}),
        ...(actionId && !editId ? { editId: actionId } : {}),
        success_handles: false,
        ephemeral: false,
        message: {
          content: '',
          embeds: [
            {
              title,
              description: desc,
              color,
              url: '',
              thumbnail: { url: '' },
              image: { url: '' },
              footer: { text: '', icon_url: '' },
            },
          ],
        },
        components: [],
        componentsV2Data: null,
        reactions: '',
      },
    },
  });

  const divConfApi = makeApi('m_div_conf_api', 'm_divc_res', `${BACKEND_BASE}/api/marry/divorce-confirm?bg=1`, baseX, baseY + 420);
  const divConfMsg = makeMsg(
    'm_div_conf_msg',
    '{m_divc_res.response.title}',
    '{m_divc_res.response.description}',
    '#f59e0b',
    { actionId: 'm_div_conf_msg', messageType: 'advanced', x: baseX, y: baseY + 560 },
  );

  const btnDivExec = {
    id: 'm_btn_div_exec',
    type: 'advMessageButton',
    draggable: true,
    position: { x: baseX - 180, y: baseY + 720 },
    width: 220,
    height: 80,
    data: {
      node_options: cloneJson(btnDivConfirm.data.node_options),
      data: {
        type: 'button',
        label: 'Xác Nhận Ly Hôn',
        style: 'DANGER',
        ...(warnMeta ? { emoji: warnMeta, emoji_id: warnMeta.id } : {}),
        row: '1',
        weight: '1',
        orderComponent: true,
        showReplies: 'hide',
        who_can_press: 'user',
        who_can_press_message: AUTHOR_ONLY_MSG,
        validated: true,
      },
    },
  };
  const divExecApi = makeApi('m_div_exec_api', 'm_dive_res', `${BACKEND_BASE}/api/marry/divorce-execute?bg=1`, baseX - 180, baseY + 860);
  const divExecMsg = makeMsg(
    'm_div_exec_msg',
    '{m_dive_res.response.title}',
    '{m_dive_res.response.description}',
    '#ef4444',
    { editId: 'm_div_conf_msg', x: baseX - 180, y: baseY + 1000 },
  );

  const btnDivCancel = {
    id: 'm_btn_div_cancel',
    type: 'advMessageButton',
    draggable: true,
    position: { x: baseX + 180, y: baseY + 720 },
    width: 220,
    height: 80,
    data: {
      node_options: cloneJson(btnDivConfirm.data.node_options),
      data: {
        type: 'button',
        label: 'Hủy',
        style: 'SECONDARY',
        ...(sparkleMeta ? { emoji: sparkleMeta, emoji_id: sparkleMeta.id } : {}),
        row: '1',
        weight: '2',
        orderComponent: true,
        showReplies: 'hide',
        who_can_press: 'user',
        who_can_press_message: AUTHOR_ONLY_MSG,
        validated: true,
      },
    },
  };
  const divCancelApi = makeApi('m_div_cancel_api', 'm_divx_res', `${BACKEND_BASE}/api/marry/divorce-cancel?bg=1`, baseX + 180, baseY + 860);
  const divCancelMsg = makeMsg(
    'm_div_cancel_msg',
    '{m_divx_res.response.title}',
    '{m_divx_res.response.description}',
    '#10b981',
    { editId: 'm_div_conf_msg', x: baseX + 180, y: baseY + 1000 },
  );

  const linkCustom = (s, t, sh = 'action', th = 'action') => ({
    id: `reactflow__edge-${s}${sh}-${t}${th}`,
    source: s,
    sourceHandle: sh,
    target: t,
    targetHandle: th,
    type: 'custom',
    animated: false,
    arrowHeadType: 'arrowclosed',
  });
  const linkStep = (s, t, sh = '') => ({
    id: `reactflow__edge-${s}${sh}-${t}`,
    source: s,
    ...(sh ? { sourceHandle: sh } : {}),
    target: t,
    type: 'step',
    animated: false,
    arrowHeadType: 'arrowclosed',
  });

  els.push(
    condNode,
    condYesNode,
    condNoNode,
    marriedMsgNode,
    btnDivConfirm,
    divConfApi,
    divConfMsg,
    btnDivExec,
    divExecApi,
    divExecMsg,
    btnDivCancel,
    divCancelApi,
    divCancelMsg,
    linkCustom('mst_gate_no', condId),
    linkStep(condId, condYesId),
    linkStep(condId, condNoId),
    linkCustom(condNoId, 'msg_marry_stat'),
    linkCustom(condYesId, marriedMsgId),
    linkStep(marriedMsgId, 'm_btn_divorce_confirm', 'components_source'),
    linkCustom('m_btn_divorce_confirm', 'm_div_conf_api'),
    linkCustom('m_div_conf_api', 'm_div_conf_msg'),
    linkStep('m_div_conf_msg', 'm_btn_div_exec', 'components_source'),
    linkStep('m_div_conf_msg', 'm_btn_div_cancel', 'components_source'),
    linkCustom('m_btn_div_exec', 'm_div_exec_api'),
    linkCustom('m_div_exec_api', 'm_div_exec_msg'),
    linkCustom('m_btn_div_cancel', 'm_div_cancel_api'),
    linkCustom('m_div_cancel_api', 'm_div_cancel_msg'),
  );

  return els;
}

// ============================================================================
// 5. Patch /autoroll — Add Cứu Cực (`signature`) pool & target + /api/autoroll?bg=1
// ============================================================================
export const AUTOROLL_DESC_V27 = 'Tự động quay Gacha & Đài Quay Trấn (+10% phí LT, 0% phí Vé) (/autoroll)';

export function patchAutorollWithSignaturePool(rawElements) {
  const els = cloneJson(Array.isArray(rawElements) ? rawElements : rawElements?.elements || []);
  const nodesById = new Map(els.filter((e) => !e.source).map((e) => [e.id, e]));

  const rootNode = nodesById.get('root');
  if (rootNode?.data) {
    rootNode.data.description = AUTOROLL_DESC_V27;
  }

  const optLoai = nodesById.get('opt_loai');
  const optMucTieu = nodesById.get('opt_muc_tieu');
  const optDungVe = nodesById.get('opt_dung_ve');
  const arApi = nodesById.get('ar_run_api');
  if (!optLoai || !optMucTieu || !arApi) {
    throw new Error('/autoroll snapshot missing opt_loai, opt_muc_tieu, or ar_run_api');
  }

  const loaiChoices = Array.isArray(optLoai.data?.data?.choices) ? optLoai.data.data.choices : [];
  if (!loaiChoices.some((c) => c?.value === 'signature')) {
    loaiChoices.push({
      name: 'Đài Quay Trấn (Cứu Cực • 10% phí)',
      value: 'signature',
    });
    optLoai.data.data.choices = loaiChoices;
  }

  const targetChoices = Array.isArray(optMucTieu.data?.data?.choices) ? optMucTieu.data.data.choices : [];
  if (!targetChoices.some((c) => c?.value === 'cuu_cuc')) {
    targetChoices.push({
      name: 'Cứu Cực Trấn Bảo (Đài Quay Trấn)',
      value: 'cuu_cuc',
    });
    optMucTieu.data.data.choices = targetChoices;
  }

  const ticketChoices = Array.isArray(optDungVe?.data?.data?.choices) ? optDungVe.data.data.choices : null;
  if (ticketChoices) {
    const trueChoice = ticketChoices.find((c) => c?.value === 'true');
    if (trueChoice) {
      trueChoice.name = 'Ưu tiên dùng Vé (Gacha / Cầu Trấn)';
    }
  }

  const reqOpts = arApi.data?.data?.request_options;
  if (reqOpts) {
    reqOpts.url = `${BACKEND_BASE}/api/autoroll?bg=1`;
  }

  return els;
}

// ============================================================================
// 5B. Patch /quaytran — Update D2/D3 Awakening Fees, Prices & Auto-Roll Button
// ============================================================================
export const QUAYTRAN_AWAKEN_MODAL_TITLE_V27 = 'Thức Tỉnh Trấn (80TT+80kLT | 160TT+180kLT)';
export const QUAYTRAN_WISHLIST_MODAL_TITLE_V27 = 'Chọn Pet Tâm Nguyện (53 Pet Công Khai)';
export const QUAYTRAN_AUTOROLL_MODAL_TITLE_V27 = 'Auto-Roll Đài Quay Trấn (+10% phí LT)';

export function patchQuayTranWithAwakenFees(rawElements) {
  const els = cloneJson(Array.isArray(rawElements) ? rawElements : rawElements?.elements || []);
  const nodesById = new Map(els.filter((e) => !e.source).map((e) => [e.id, e]));

  const awkModal = nodesById.get('qt_m_awk');
  if (!awkModal?.data?.data?.modal_settings) {
    throw new Error('/quaytran snapshot missing qt_m_awk modal');
  }
  awkModal.data.data.modal_settings.title = QUAYTRAN_AWAKEN_MODAL_TITLE_V27;

  const wishModal = nodesById.get('qt_m_wish');
  if (wishModal?.data?.data?.modal_settings) {
    wishModal.data.data.modal_settings.title = QUAYTRAN_WISHLIST_MODAL_TITLE_V27;
  }

  const btnR1 = nodesById.get('qt_btn_r1');
  if (btnR1?.data?.data) btnR1.data.data.label = 'Quay 1x (1 Vé / 200 LT)';
  const btnR10 = nodesById.get('qt_btn_r10');
  if (btnR10?.data?.data) btnR10.data.data.label = 'Quay 10x (9 Vé / 1.800 LT)';
  const btnTt = nodesById.get('qt_btn_tt');
  if (btnTt?.data?.data) btnTt.data.data.label = 'Đổi 3 TT -> 15 Vé';
  const btnLt = nodesById.get('qt_btn_lt');
  if (btnLt?.data?.data) btnLt.data.data.label = 'Mua 15 Vé (3.000 LT)';

  if (!nodesById.has('qt_btn_ar')) {
    const sparkleMeta = getEmojiEntry('su_sparkle') || { id: '1573411649543737426', name: 'su_sparkle', animated: true };
    const arNodes = [
      {
        id: 'qt_btn_ar',
        type: 'advMessageButton',
        draggable: true,
        position: { x: 0, y: 760 },
        width: 290,
        height: 140,
        data: {
          node_options: {},
          data: {
            type: 'button',
            style: 'PRIMARY',
            orderComponent: true,
            weight: '4',
            row: '1',
            showReplies: 'show',
            validated: true,
            label: 'Auto-Roll Cứu Cực',
            emoji: {
              id: String(sparkleMeta.id),
              name: sparkleMeta.name || 'su_sparkle',
              animated: Boolean(sparkleMeta.animated),
            },
            emoji_id: String(sparkleMeta.id),
            who_can_press: 'user',
            who_can_press_message: AUTHOR_ONLY_MSG,
          },
        },
      },
      {
        id: 'qt_m_ar',
        type: 'action',
        draggable: true,
        position: { x: 0, y: 920 },
        width: 430,
        height: 111,
        data: {
          node_options: {
            title: 'Send a Form',
            description: 'Send a form or modal and wait for a response',
            isActionBlock: false,
          },
          data: {
            type: 'modal',
            validated: true,
            linked: true,
            modal_id: 'qt_m_ar',
            modal_settings: {
              title: QUAYTRAN_AUTOROLL_MODAL_TITLE_V27,
              components: [
                {
                  label: 'Số lượt tối đa (100/350/500/1000)',
                  variable: 'max_rolls',
                  maxLength: '10',
                  minLength: '0',
                  placeholder: '100, 350, 500 hoặc 1000 (mặc định 350)',
                  required: false,
                  inputStyle: 'SHORT',
                  defaultValue: '350',
                  hidden: '',
                },
                {
                  label: 'Linh Thạch giữ lại tối thiểu',
                  variable: 'reserve_lt',
                  maxLength: '16',
                  minLength: '0',
                  placeholder: 'VD: 50000 (mặc định 0)',
                  required: false,
                  inputStyle: 'SHORT',
                  defaultValue: '0',
                  hidden: '',
                },
                {
                  label: 'Dùng Vé Cầu Trấn? (co = Vé / khong = LT)',
                  variable: 'use_ticket',
                  maxLength: '16',
                  minLength: '0',
                  placeholder: 'co (dùng Vé, 0% phí) hoặc khong (trả LT +10%)',
                  required: false,
                  inputStyle: 'SHORT',
                  defaultValue: 'co',
                  hidden: '',
                },
              ],
            },
            ephemeral: false,
          },
        },
      },
      {
        id: 'qt_ack_ar',
        type: 'action',
        draggable: true,
        position: { x: 0, y: 1080 },
        width: 430,
        height: 111,
        data: {
          node_options: {
            title: 'Send or Edit a Message',
            description: 'Send Others AI Reply',
            isActionBlock: false,
          },
          data: {
            type: 'advanced_message',
            validated: true,
            linked: true,
            messageType: 'basic',
            useComponentsV2: false,
            target: { reply: true },
            success_handles: false,
            ephemeral: false,
            message: {
              content: '',
              embeds: [
                {
                  title: `${em('su_sparkle')} Đang chạy Auto-Roll Đài Quay Trấn...`,
                  description: 'Đang quay gộp phía server (tối đa 11.5s mỗi đợt)...',
                  color: '#a855f7',
                  url: '',
                  thumbnail: { url: '' },
                  image: { url: '' },
                  footer: { text: '', icon_url: '' },
                },
              ],
            },
            components: [],
            componentsV2Data: null,
            reactions: '',
            editId: 'qt_ack_ar',
          },
        },
      },
      {
        id: 'qt_a_ar',
        type: 'action',
        draggable: true,
        position: { x: 0, y: 1240 },
        width: 568,
        height: 111,
        data: {
          node_options: {
            title: 'Send an API Request',
            description: 'Call Gemini 3.5 Flash Lite API for Others',
            isActionBlock: false,
          },
          data: {
            type: 'api_action',
            validated: true,
            linked: true,
            name: 'qt_r_ar',
            ephemeral: false,
            request_options: {
              method: 'POST',
              url: `${BACKEND_BASE}/api/autoroll?bg=1`,
              headers: [
                { key: 'Content-Type', value: 'application/json' },
                { key: 'x-api-key', value: '{SECRET_BACKEND_KEY}' },
              ],
              params: [],
              body: [],
              rawBody: JSON.stringify({
                userId: '{user_id}',
                username: '{user_displayName}',
                fallbackUsername: '{user_displayName}',
                avatarUrl: '{user_icon}',
                pool: 'signature',
                target: 'cuu_cuc',
                maxRolls: '{qt_m_ar.max_rolls}',
                reserveLt: '{qt_m_ar.reserve_lt}',
                useTicket: '{qt_m_ar.use_ticket}',
              }),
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
                failOnError: false,
              },
            },
            success_handles: false,
          },
        },
      },
      {
        id: 'qt_o_ar',
        type: 'action',
        draggable: true,
        position: { x: 0, y: 1400 },
        width: 430,
        height: 111,
        data: {
          node_options: {
            title: 'Send or Edit a Message',
            description: 'Send Others AI Reply',
            isActionBlock: false,
          },
          data: {
            type: 'advanced_message',
            validated: true,
            linked: true,
            messageType: 'basic',
            useComponentsV2: false,
            target: { editId: 'qt_ack_ar' },
            success_handles: false,
            ephemeral: false,
            message: {
              content: '',
              embeds: [
                {
                  title: '{qt_r_ar.response.title}',
                  description: '{qt_r_ar.response.description}',
                  color: '#f59e0b',
                  url: '',
                  thumbnail: { url: '' },
                  image: { url: '' },
                  footer: { text: '', icon_url: '' },
                },
              ],
            },
            components: [],
            componentsV2Data: null,
            reactions: '',
            action_id: 'qt_ack_ar',
          },
        },
      },
    ];
    const arEdges = [
      {
        source: 'qt_hub_msg',
        sourceHandle: 'components_source',
        target: 'qt_btn_ar',
        type: 'step',
        animated: false,
        arrowHeadType: 'arrowclosed',
        id: 'reactflow__edge-qt_hub_msgcomponents_source-qt_btn_ar',
      },
      {
        source: 'qt_btn_ar',
        target: 'qt_m_ar',
        sourceHandle: 'action',
        targetHandle: 'action',
        type: 'custom',
        animated: false,
        arrowHeadType: 'arrowclosed',
        id: 'reactflow__edge-qt_btn_araction-qt_m_araction',
      },
      {
        source: 'qt_m_ar',
        target: 'qt_ack_ar',
        sourceHandle: 'action',
        targetHandle: 'action',
        type: 'custom',
        animated: false,
        arrowHeadType: 'arrowclosed',
        id: 'reactflow__edge-qt_m_araction-qt_ack_araction',
      },
      {
        source: 'qt_ack_ar',
        target: 'qt_a_ar',
        sourceHandle: 'action',
        targetHandle: 'action',
        type: 'custom',
        animated: false,
        arrowHeadType: 'arrowclosed',
        id: 'reactflow__edge-qt_ack_araction-qt_a_araction',
      },
      {
        source: 'qt_a_ar',
        target: 'qt_o_ar',
        sourceHandle: 'action',
        targetHandle: 'action',
        type: 'custom',
        animated: false,
        arrowHeadType: 'arrowclosed',
        id: 'reactflow__edge-qt_a_araction-qt_o_araction',
      },
    ];
    els.push(...arNodes, ...arEdges);
  }

  return els;
}

// ============================================================================
// 6. Ack Gate Sweep (`v2.6 -> v2.7` & legacy pre-2.7 -> `v2.7`)
// ============================================================================
function replaceV26ToV27AckString(str) {
  if (typeof str !== 'string') return str;
  if (!/v2\.[456]\b/.test(str)) return str;
  let next = str;
  next = next.replace(
    /ĐÃ XÁC NHẬN CẬP NHẬT v2\.[456] \(\+[^)]+\)/g,
    'ĐÃ XÁC NHẬN CẬP NHẬT v2.7 (+2x Dải Lụa Cầu Phúc Miễn Phí)',
  );
  next = next.replace(/ĐÃ XÁC NHẬN CẬP NHẬT v2\.[456]\b/g, 'ĐÃ XÁC NHẬN CẬP NHẬT v2.7');
  next = next.replace(/Xác Nhận Đã Đọc & Nhận Quà v2\.[456]\b/g, ACK_BTN_V27_LABEL);
  next = next.replace(/CẬP NHẬT MỚI v2\.[456]\b/g, 'CẬP NHẬT MỚI v2.7');
  next = next.replace(/QUÀ CẬP NHẬT v2\.[456]\b/g, 'QUÀ CẬP NHẬT v2.7');
  return next;
}

export function patchCommandV26ToV27AckLabels(rawElements) {
  const els = cloneJson(Array.isArray(rawElements) ? rawElements : rawElements?.elements || []);
  let patchedStrings = 0;

  const walk = (val) => {
    if (typeof val === 'string') {
      const updated = replaceV26ToV27AckString(val);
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
// 7. Unified Release Plan, Validators & Offline Dry-Run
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
  throw new Error('No offline BotGhost backup JSON found for --offline-dry-run.');
}

function assertStrictValidElements(els, label, { strictSymbols = false } = {}) {
  if (strictSymbols) {
    assertStrictBotGhostGraph(els, label);
  } else {
    const vgErrs = validateGraph(els);
    if (vgErrs.length) {
      throw new Error(`[${label}] validateGraph failed: ${vgErrs.join('; ')}`);
    }
    const jsonStr = JSON.stringify(els);
    if (jsonStr.includes('onrender.com')) {
      throw new Error(`[${label}] Contains forbidden onrender.com URL`);
    }
    if (UNICODE_PICTO_RE.test(jsonStr)) {
      throw new Error(`[${label}] Contains forbidden Extended_Pictographic emoji`);
    }
    const comp = LZString.compressToBase64(jsonStr);
    const decomp = JSON.parse(LZString.decompressFromBase64(comp));
    if (!Array.isArray(decomp) || decomp.length !== els.length) {
      throw new Error(`[${label}] LZ roundtrip mismatch`);
    }
  }
  for (const el of els) {
    if (el.type === 'conditionChild') {
      const cd = el.data?.data;
      if (cd && (cd.type === 'matches_pattern' || cd.type === 'not_matches_pattern')) {
        const val = String(cd.comparison_value || '');
        if (val.length > 500) throw new Error(`[${label}] Regex > 500 chars on ${el.id}`);
        if (/\{[0-9,]+\}/.test(val)) throw new Error(`[${label}] Brace quantifier on ${el.id}`);
        const rErrs = validateRegexSafety(val);
        if (rErrs.length) throw new Error(`[${label}] Unsafe regex on ${el.id}: ${rErrs.join('; ')}`);
      }
    }
  }
  return els;
}

export function findStalePreV27AckRefsInInventory(inventory) {
  const retiredSet = new Set(RETIRED_V27_COMMANDS);
  const findings = [];
  for (const kind of ['slash', 'custom', 'event']) {
    for (const item of inventory?.[kind] || []) {
      if (kind === 'slash' && retiredSet.has(item?.name)) continue;
      const decomp = decompressBotGhostTree(item);
      if (!Array.isArray(decomp)) continue;
      for (const el of decomp) {
        const json = JSON.stringify(el);
        for (const re of STALE_PRE_V27_ACK_PATTERNS) {
          if (re.test(json)) {
            findings.push({ kind, name: item.name, nodeId: el.id, pattern: re.source });
            break;
          }
        }
      }
    }
  }
  return findings;
}

export function buildV27ReleasePlanFromInventory(inventory) {
  const safeInv = inventory || { slash: [], event: [], custom: [] };
  const retiredSet = new Set(RETIRED_V27_COMMANDS);

  const uocnguyenRaw = buildUocNguyenV27Command();
  const updatesRaw = buildUpdatesV27Command();

  const uocnguyenEls = resolveNodeOptionsFromInventory(uocnguyenRaw.elements, safeInv);
  const updatesEls = resolveNodeOptionsFromInventory(updatesRaw.elements, safeInv);

  const unVerified = assertStrictBotGhostGraph(uocnguyenEls, '/uocnguyen (v2.7)');
  const updsVerified = assertStrictBotGhostGraph(updatesEls, '/updates (v2.7)');

  const existingUocNguyen = (safeInv.slash || []).find((c) => c?.name === 'uocnguyen');
  const existingUpdates = (safeInv.slash || []).find((c) => c?.name === 'updates');

  const slashQueue = [
    {
      kind: 'slash',
      name: 'uocnguyen',
      groupId: existingUocNguyen?.groupId || uocnguyenRaw.groupId || PROFILE_GROUP_ID,
      elements: uocnguyenEls,
      allowCreate: true,
      strictSymbols: true,
      compressedKb: Number((unVerified.comp.length / 1024).toFixed(2)),
      reason: existingUocNguyen ? 'rebuild-uocnguyen-v2.7' : 'create-uocnguyen-v2.7',
    },
    {
      kind: 'slash',
      name: 'updates',
      groupId: existingUpdates?.groupId || updatesRaw.groupId || PROFILE_GROUP_ID,
      elements: updatesEls,
      allowCreate: false,
      strictSymbols: true,
      compressedKb: Number((updsVerified.comp.length / 1024).toFixed(2)),
      reason: 'rebuild-updates-v2.7-21vers',
    },
  ];

  const rebuiltSet = new Set(['uocnguyen', 'updates']);
  let sweptCommandsCount = 0;
  let sweptStringsCount = 0;
  let patchedGieoQue = null;
  let patchedMarry = null;
  let patchedAutoroll = null;
  let patchedQuayTran = null;

  for (const cmd of safeInv.slash || []) {
    if (!cmd || rebuiltSet.has(cmd.name) || retiredSet.has(cmd.name)) continue;
    const rawEls = decompressBotGhostTree(cmd);
    if (!Array.isArray(rawEls)) continue;

    const ackSwept = patchCommandV26ToV27AckLabels(rawEls);
    let currentEls = ackSwept.elements;
    const reasons = [];

    if (ackSwept.patchedStrings > 0) {
      sweptCommandsCount += 1;
      sweptStringsCount += ackSwept.patchedStrings;
      reasons.push('ack-gate-v2.7');
    }

    if (cmd.name === 'gieoque') {
      const beforeCount = currentEls.length;
      currentEls = patchGieoQueWithIncense(currentEls);
      // Verify idempotency
      if (patchGieoQueWithIncense(currentEls).length !== currentEls.length) {
        throw new Error('Non-idempotent /gieoque incense merge patch');
      }
      assertStrictValidElements(currentEls, '/gieoque (v2.7 incense)', { strictSymbols: true });
      patchedGieoQue = { before_elements: beforeCount, after_elements: currentEls.length };
      reasons.push('merge-thaplinhhuong-v2.7');
    } else if (cmd.name === 'marry') {
      const beforeCount = currentEls.length;
      currentEls = patchMarryWithTwoStepDivorce(currentEls);
      if (patchMarryWithTwoStepDivorce(currentEls).length !== currentEls.length) {
        throw new Error('Non-idempotent /marry 2-step divorce merge patch');
      }
      assertStrictValidElements(currentEls, '/marry (v2.7 2-step divorce)', { strictSymbols: true });
      patchedMarry = { before_elements: beforeCount, after_elements: currentEls.length };
      reasons.push('merge-divorce-2step-v2.7');
    } else if (cmd.name === 'autoroll') {
      const beforeCount = currentEls.length;
      currentEls = patchAutorollWithSignaturePool(currentEls);
      const secondAr = patchAutorollWithSignaturePool(currentEls);
      if (JSON.stringify(secondAr) !== JSON.stringify(currentEls)) {
        throw new Error('Non-idempotent /autoroll signature pool patch');
      }
      assertStrictValidElements(currentEls, '/autoroll (v2.7 signature pool)', { strictSymbols: true });
      patchedAutoroll = { before_elements: beforeCount, after_elements: currentEls.length };
      reasons.push('autoroll-signature-v2.7');
    } else if (cmd.name === 'quaytran') {
      const beforeCount = currentEls.length;
      currentEls = patchQuayTranWithAwakenFees(currentEls);
      const secondQt = patchQuayTranWithAwakenFees(currentEls);
      if (JSON.stringify(secondQt) !== JSON.stringify(currentEls)) {
        throw new Error('Non-idempotent /quaytran awaken fee patch');
      }
      assertStrictValidElements(currentEls, '/quaytran (v2.7 awaken fees)', { strictSymbols: true });
      patchedQuayTran = { before_elements: beforeCount, after_elements: currentEls.length };
      reasons.push('quaytran-awaken-fees-v2.7');
    } else {
      if (reasons.length === 0) continue;
      const secondAck = patchCommandV26ToV27AckLabels(currentEls);
      if (secondAck.patchedStrings !== 0) {
        throw new Error(`Ack sweep idempotency check failed for /${cmd.name}`);
      }
      assertStrictValidElements(currentEls, `ack-sweep:/${cmd.name}`, { strictSymbols: false });
    }

    slashQueue.push({
      kind: 'slash',
      name: cmd.name,
      groupId: cmd.groupId || GA_GROUP_ID,
      elements: currentEls,
      allowCreate: false,
      strictSymbols: ['gieoque', 'marry', 'autoroll', 'quaytran'].includes(cmd.name),
      patchedStrings: ackSwept.patchedStrings,
      reason: reasons.join('+'),
    });
  }

  const retireQueue = RETIRED_V27_COMMANDS.map((cmdName) => {
    const found = (safeInv.slash || []).find((c) => c?.name === cmdName);
    return {
      name: cmdName,
      presentInSnapshot: Boolean(found),
      currentlyEnabled: found ? found.enabled !== false : false,
      action: 'disable_or_delete',
    };
  });

  const preservedCoinflip = (safeInv.slash || []).find((c) => c?.name === 'coinflip');

  return {
    slashQueue,
    retireQueue,
    preservedCommands: PRESERVED_V27_MINIGAME_COMMANDS,
    coinflipPresentInSnapshot: Boolean(preservedCoinflip),
    stats: {
      newSlashCommands: [
        {
          name: '/uocnguyen',
          elements: unVerified.els.length,
          compressed_kb: Number((unVerified.comp.length / 1024).toFixed(2)),
        },
      ],
      rebuiltUpdates: {
        name: '/updates',
        versions: 21,
        latest: '2.7',
        ack_reward: '+2x Dải Lụa Cầu Phúc Miễn Phí',
        elements: updsVerified.els.length,
      },
      patchedGieoQue,
      patchedMarry,
      patchedAutoroll,
      patchedQuayTran,
      ackSweep: {
        commands_swept: sweptCommandsCount,
        strings_updated: sweptStringsCount,
      },
      retiredCommands: RETIRED_V27_COMMANDS,
    },
  };
}

export function runOfflineDryRunValidation() {
  const { path: backupPath, inventory } = loadOfflineInventorySnapshot();
  const plan = buildV27ReleasePlanFromInventory(inventory);

  return {
    ok: true,
    mode: 'offline-dry-run',
    backup_source: backupPath,
    total_slash_to_deploy: plan.slashQueue.length,
    total_commands_to_retire: plan.retireQueue.length,
    coinflip_preserved: plan.coinflipPresentInSnapshot,
    new_slash_commands: plan.stats.newSlashCommands,
    rebuilt_updates: plan.stats.rebuiltUpdates,
    patched_gieoque: plan.stats.patchedGieoQue,
    patched_marry: plan.stats.patchedMarry,
    patched_autoroll: plan.stats.patchedAutoroll,
    patched_quaytran: plan.stats.patchedQuayTran,
    ack_sweep_v26_to_v27: plan.stats.ackSweep,
    retired_commands: plan.retireQueue,
  };
}

function getCdpTabs(timeoutMs = 2500) {
  return new Promise((resolve) => {
    const req = http.get(CDP_LIST_URL, (res) => {
      let data = '';
      res.on('data', (c) => {
        data += c;
      });
      res.on('end', () => {
        try {
          const tabs = JSON.parse(data);
          resolve(Array.isArray(tabs) ? tabs : null);
        } catch {
          resolve(null);
        }
      });
    });
    req.on('error', () => resolve(null));
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      resolve(null);
    });
  });
}

async function ensureBotGhostTabOpen() {
  const tabs = await getCdpTabs(4000);
  if (!Array.isArray(tabs)) {
    throw new Error('Edge CDP 127.0.0.1:9222 is offline');
  }
  const bg = tabs.find((t) => t?.type === 'page' && String(t?.url || '').includes('botghost.com'));
  if (!bg) {
    throw new Error('BotGhost dashboard tab not open in Edge CDP');
  }
  return bg;
}

async function scanBotGhostInventory() {
  const raw = await cdpEval(
    `(() => {
      const rootEl = document.getElementById('root') || document.body;
      const rk = Object.keys(rootEl).find(k => k.startsWith('__reactContainer') || k.startsWith('__reactFiber'));
      const q = [rootEl[rk]], seen = new Set();
      let store = null;
      while (q.length && !store) {
        const n = q.shift();
        if (!n || seen.has(n)) continue;
        seen.add(n);
        if (n.memoizedProps?.store?.getState) store = n.memoizedProps.store;
        if (n.child) q.push(n.child);
        if (n.sibling) q.push(n.sibling);
      }
      if (!store) return { error: 'No Redux store' };
      const st = store.getState();
      const cmds = st.data?.bot?.commands || {};
      return {
        slash: Array.isArray(cmds.slash?.commands) ? cmds.slash.commands : Object.values(cmds.slash?.commands || {}),
        custom: Array.isArray(cmds.custom?.commands) ? cmds.custom.commands : Object.values(cmds.custom?.commands || {}),
        event: Array.isArray(cmds.custom_events?.events) ? cmds.custom_events.events : Object.values(cmds.custom_events?.events || {}),
      };
    })()`,
    CDP_TIMEOUT_MS,
  );
  if (!raw || raw.error) {
    throw new Error(`scanBotGhostInventory failed: ${JSON.stringify(raw)}`);
  }
  return raw;
}

export async function retireSlashCommandViaCDP(retireSpec, preInventory) {
  const cmdName = String(retireSpec?.name || '').trim();
  if (!cmdName || !RETIRED_V27_COMMANDS.includes(cmdName) || PRESERVED_V27_MINIGAME_COMMANDS.includes(cmdName)) {
    throw new Error(`Refusing to retire non-retired command '${cmdName}'`);
  }
  const found = (preInventory?.slash || []).find((c) => c?.name === cmdName);
  if (!found) {
    return { ok: true, name: cmdName, skipped: true, reason: 'not_present' };
  }
  if (found.enabled === false) {
    return { ok: true, name: cmdName, skipped: true, reason: 'already_disabled' };
  }
  const elements = decompressBotGhostTree(found);
  if (!Array.isArray(elements)) {
    throw new Error(`Cannot decompress retired command '${cmdName}'`);
  }
  const nextEls = cloneJson(elements);
  const rootNode = nextEls.find((e) => e?.id === 'root' || e?.type === 'root');
  if (rootNode?.data) {
    rootNode.data.enabled = false;
  }
  const res = await deployItemViaHardenedCDP({
    kind: 'slash',
    groupId: found.groupId || GA_GROUP_ID,
    name: cmdName,
    elements: nextEls,
    allowCreate: false,
    strictSymbols: false,
  });
  return { ...res, retired: true };
}

export function verifyPostSaveV27Inventory(postInv) {
  const staleRefs = findStalePreV27AckRefsInInventory(postInv);
  const getSlash = (cmdName) => (postInv?.slash || []).find((c) => c?.name === cmdName) || null;
  const getSlashDecomp = (cmdName) => {
    const item = getSlash(cmdName);
    return item ? decompressBotGhostTree(item) || [] : [];
  };

  const uocDecomp = getSlashDecomp('uocnguyen');
  const updDecomp = getSlashDecomp('updates');
  const updVerSel = updDecomp.find((e) => e.id === 'sel_upds_ver');
  const updatesVersionChoices = updVerSel?.data?.data?.basic_options?.length || 0;
  const updatesLatestValue = updVerSel?.data?.data?.basic_options?.[0]?.value || null;

  const gqDecomp = getSlashDecomp('gieoque');
  const gqHasIncense = JSON.stringify(gqDecomp).includes('/api/gieoque/incense');

  const marryDecomp = getSlashDecomp('marry');
  const marryHasDivorce = JSON.stringify(marryDecomp).includes('/api/marry/divorce-');

  const arDecomp = getSlashDecomp('autoroll');
  const arHasSignature = JSON.stringify(arDecomp).includes('signature');

  const qtDecomp = getSlashDecomp('quaytran');
  const qtHasFees = JSON.stringify(qtDecomp).includes('80TT+80kLT | 160TT+180kLT');

  const coinflipAlive = Boolean(getSlash('coinflip'));
  const unretiredCommands = [];
  for (const rName of RETIRED_V27_COMMANDS) {
    const item = getSlash(rName);
    if (!item) continue;
    const rootNode = (decompressBotGhostTree(item) || []).find((e) => e?.id === 'root' || e?.type === 'root');
    const rootEnabled = rootNode?.data?.enabled !== false;
    if (item.enabled !== false && rootEnabled) {
      unretiredCommands.push(rName);
    }
  }

  const summary = {
    stalePreV27AckCount: staleRefs.length,
    staleRefs,
    uocnguyenElements: uocDecomp.length,
    updatesVersionChoices,
    updatesLatestValue,
    gqHasIncense,
    marryHasDivorce,
    arHasSignature,
    qtHasFees,
    coinflipAlive,
    unretiredCommands,
  };

  if (
    staleRefs.length > 0
    || uocDecomp.length < 40
    || updatesVersionChoices !== 21
    || updatesLatestValue !== '2.7'
    || !gqHasIncense
    || !marryHasDivorce
    || !arHasSignature
    || !qtHasFees
    || !coinflipAlive
    || unretiredCommands.length > 0
  ) {
    throw new Error(`Post-save v2.7 verification failed: ${JSON.stringify(summary)}`);
  }
  return summary;
}

export async function executeV27ReleaseDeploy({
  apply = false,
  backupOutPath = DEFAULT_RELEASE_BACKUP_OUT_PATH,
  deps = {},
} = {}) {
  if (!apply) {
    return runOfflineDryRunValidation();
  }

  const ensureBuilderFn = deps.ensureBuilderMountedFn || ensureBuilderMounted20s;
  const scanInventoryFn = deps.scanInventoryFn || scanBotGhostInventoryV26;
  const deployItemFn = deps.deployItemFn || deployItemViaHardenedCDP;
  const retireItemFn = deps.retireItemFn || retireSlashCommandViaCDP;
  const writeBackupFn =
    deps.writeBackupFn ||
    ((filePath, invData) => {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, JSON.stringify(invData, null, 2), 'utf8');
    });

  await ensureBuilderFn();
  const preInventory = await scanInventoryFn();
  writeBackupFn(backupOutPath, preInventory);
  const plan = buildV27ReleasePlanFromInventory(preInventory);

  const savedSlash = [];
  const isLiveCdpRun = !deps.deployItemFn;
  for (const item of plan.slashQueue) {
    let res = null;
    let lastErr = null;
    const maxAttempts = isLiveCdpRun ? 3 : 1;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        await ensureBuilderFn();
        res = await deployItemFn(item);
        if (res?.ok) break;
        lastErr = new Error(`Failed saving slash /${item.name}: ${JSON.stringify(res)}`);
      } catch (err) {
        lastErr = err;
      }
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 2500 * attempt));
      }
    }
    if (!res?.ok) throw lastErr || new Error(`Failed saving slash /${item.name}: ${JSON.stringify(res)}`);
    savedSlash.push(res);
    if (isLiveCdpRun) {
      await new Promise((r) => setTimeout(r, 750));
    }
  }

  const retiredResults = [];
  for (const rItem of plan.retireQueue) {
    if (!rItem.presentInSnapshot) {
      retiredResults.push({ ok: true, name: rItem.name, skipped: true, reason: 'not_present' });
      continue;
    }
    await ensureBuilderFn();
    const res = await retireItemFn(rItem, preInventory);
    if (!res?.ok) throw new Error(`Failed retiring slash /${rItem.name}: ${JSON.stringify(res)}`);
    retiredResults.push(res);
  }

  const postInventory = await scanInventoryFn();
  const audit = verifyPostSaveV27Inventory(postInventory);

  return {
    ok: true,
    mode: 'live-cdp-apply',
    backup_saved_to: backupOutPath,
    saved_slash_count: savedSlash.length,
    retired_commands: retiredResults,
    audit,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const isApply = args.includes('--apply');
  const result = await executeV27ReleaseDeploy({ apply: isApply });

  if (isApply) {
    console.log('[deploy_v2_7_release_botghost] LIVE CDP --apply PASSED:');
  } else {
    console.log('[deploy_v2_7_release_botghost] OFFLINE DRY-RUN VALIDATION PASSED:');
  }
  console.log(JSON.stringify(result, null, 2));
}

const isDirectCli =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectCli) {
  main().catch((err) => {
    console.error('[deploy_v2_7_release_botghost] FATAL:', err);
    process.exitCode = 1;
  });
}
