/**
 * scripts/deploy_v2_6_release_botghost.mjs
 *
 * Official SuMi Ver 2.6 Offline-First Release Deployer (Phương Án 2):
 *   1. `buildDongPhuV26Command()` — `/dongphu` slash command (`who_can_press: 'user'`,
 *      Ack Gate `v2.6`, `?bg=1`, Hub + Rent dropdown `8` chambers + Use Potion dropdown `6`
 *      potions + Harvest + Switch Modal + Truyền Công Modal + Refresh).
 *   2. `buildThuTrieuV26Command()` — `/thutrieu` slash command (`who_can_press: 'user'`,
 *      Ack Gate `v2.6`, `?bg=1`, Hub + 4 mode entry buttons + Wave tactical buttons
 *      `strike/guard/burst/retreat` + Egg 3 care buttons `qi/herb/groom` + Vân Du 3 choice
 *      buttons `safe/risk/bloodline` + Hộ Đạo Start/Harvest + Weekly Leaderboard).
 *   3. `patchShopCommandWithPotionsTab(shopElements)` — adds `'potions'` (`Linh Dược & Đan Lộ`)
 *      as 8th select option (`8/25` on `sel_shop_cat` & `sel_shop_cat_2`, `9/25` on `opt_danh_muc`),
 *      adds `sel_shop_potions` (`9/25` options = 3 `potion_luck_*` + 6 `potion_dp_*`), and trims
 *      the 3 `potion_luck_*` from `sel_shop_cons` / `sel_shop_cons_2` / `sel_shop_cons_leaf` (`20 -> 17/25`).
 *   4. `buildUpdatesV22Command()` (rebuilt for `v2.6`, `20` versions `2.6..1.1`, `+2.000 LT`,
 *      keeping `upds_btn_wiki_0`) + `patchCommandV25ToV26AckLabels(elements)` sweeping `v2.5 -> v2.6`
 *      Ack Gate strings without touching prices or URLs.
 *   5. `buildDongPhuV26CustomEvents(channelIds)` — Phương Án 2 (4 isolated Custom Events):
 *      - `SuMi — Động Phủ (Join)` (`voiceChannelJoin`)
 *      - `SuMi — Động Phủ (Leave)` (`voiceChannelLeave`)
 *      - `SuMi — Động Phủ (Switch)` (`voiceChannelSwitch`)
 *      - `SuMi — Động Phủ (Overflow Tick 2m)` (`timedEvent`, `guild_id: "1026096141273661450"`)
 *
 * Usage:
 *   node scripts/deploy_v2_6_release_botghost.mjs --offline-dry-run
 *   node scripts/deploy_v2_6_release_botghost.mjs --dry-run
 *   node scripts/deploy_v2_6_release_botghost.mjs --apply --channels tmp/v2_6_dongphu_rooms.json
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import LZString from 'lz-string';
import { em, uiEm, getEmojiEntry } from '../src/config/emojiHelper.js';
import { SHOP_POTIONS } from '../src/data/catalog.js';
import {
  DONG_PHU_CHAMBERS,
  DONG_PHU_POTIONS,
} from '../src/data/v26DongPhuCatalog.js';
import {
  GA_GROUP_ID,
  GraphBuilder,
  attachUpdateAckBranch,
  cdpEval,
  validateGraph,
  validateRegexSafety,
} from './ga_builder_lib.mjs';
import {
  buildUpdatesV22Command,
  assertStrictBotGhostGraph,
  resolveNodeOptionsFromInventory,
  AUTHOR_ONLY_MSG,
  ACK_BTN_V26_LABEL,
} from './deploy_v2_2_wave5_botghost.mjs';

export { buildUpdatesV22Command };

if (!globalThis.WebSocket) {
  globalThis.WebSocket = WebSocket;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

export const BACKEND_BASE = 'https://api.thodong.com';
export const SUMI_GUILD_ID = '1026096141273661450';
export const PROFILE_GROUP_ID = '1782127263978';

const UNICODE_PICTO_RE = /(?:\p{Extended_Pictographic}|\uFE0F)/u;

export const DEFAULT_OFFLINE_BACKUPS = [
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\brain\\6c4e030b-fb59-4575-8414-9779337f61d9\\scratch\\botghost_v2_5_pre_release_backup.json',
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\scratch\\botghost_v2_4_pre_release_bump_backup.json',
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\scratch\\botghost_v2_4_pre_apply_backup.json',
  path.join(ROOT, 'tmp/botghost_v2_3_pre_release_bump_backup.json'),
];

export const DEFAULT_PLACEHOLDER_CHANNEL_IDS = Object.freeze([
  '1900000000000000001',
  '1900000000000000002',
  '1900000000000000003',
  '1900000000000000004',
  '1900000000000000005',
  '1900000000000000006',
  '1900000000000000007',
  '1900000000000000008',
]);

export const DEFAULT_TRACKED_DONG_PHU_CHANNELS_PATH = path.join(
  ROOT,
  'src/config/dong_phu_channels.json',
);

export function extractDongPhuChannelIdsFromConfig(chRaw) {
  if (Array.isArray(chRaw)) {
    return chRaw.map((v) => String(v || '').trim()).filter(Boolean);
  }
  if (chRaw && typeof chRaw === 'object') {
    const mapSource =
      chRaw.channel_map && typeof chRaw.channel_map === 'object'
        ? chRaw.channel_map
        : chRaw;
    const fromMap = DONG_PHU_CHAMBERS.map((c) =>
      String(mapSource?.[c.chamber_id] || '').trim(),
    ).filter(Boolean);
    if (fromMap.length > 0) return fromMap;
    if (Array.isArray(chRaw.channels)) {
      const byChamber = new Map(
        chRaw.channels
          .filter((item) => item?.chamber_id && item?.channel_id)
          .map((item) => [String(item.chamber_id), String(item.channel_id).trim()]),
      );
      return DONG_PHU_CHAMBERS.map((c) => byChamber.get(c.chamber_id) || '').filter(Boolean);
    }
  }
  return [];
}

export function resolveDeployDongPhuChannelIds({
  channelsFilePath = '',
  channelIds = undefined,
  defaultConfigPath = DEFAULT_TRACKED_DONG_PHU_CHANNELS_PATH,
} = {}) {
  if (channelsFilePath) {
    const absPath = path.isAbsolute(channelsFilePath)
      ? channelsFilePath
      : path.resolve(channelsFilePath);
    const chRaw = JSON.parse(fs.readFileSync(absPath, 'utf8'));
    return extractDongPhuChannelIdsFromConfig(chRaw);
  }
  if (channelIds !== undefined && channelIds !== null) {
    return channelIds;
  }
  if (defaultConfigPath && fs.existsSync(defaultConfigPath)) {
    try {
      const trackedRaw = JSON.parse(fs.readFileSync(defaultConfigPath, 'utf8'));
      const extracted = extractDongPhuChannelIdsFromConfig(trackedRaw);
      if (extracted.length === 8) {
        return assertValidLiveDongPhuChannelIds(extracted);
      }
    } catch {
      // fall back to DEFAULT_PLACEHOLDER_CHANNEL_IDS (safe for dry-run, rejected by assertValidLiveDongPhuChannelIds on --apply)
    }
  }
  return DEFAULT_PLACEHOLDER_CHANNEL_IDS;
}

export const DONG_PHU_OVERFLOW_TIMER_ID = 'sumidongphuoverflow2m';
export const DONG_PHU_OVERFLOW_TIMED_EVENT_SPEC = Object.freeze({
  id: DONG_PHU_OVERFLOW_TIMER_ID,
  name: 'Every 2 Minutes (SuMi Động Phủ Overflow)',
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

export const DEFAULT_RELEASE_BACKUP_OUT_PATH =
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\brain\\6c4e030b-fb59-4575-8414-9779337f61d9\\scratch\\botghost_v2_6_pre_release_backup.json';

const CDP_LIST_URL = 'http://127.0.0.1:9222/json/list';
const CDP_TIMEOUT_MS = 22000;
const CDP_SAVE_TIMEOUT_MS = 65000;

const STALE_PRE_V26_ACK_PATTERNS = [
  /Xác Nhận Đã Đọc & Nhận Quà v2\.[0-5](?![0-9])/i,
  /ĐÃ XÁC NHẬN CẬP NHẬT v2\.[0-5](?![0-9])/i,
  /CẬP NHẬT MỚI v2\.[0-5](?![0-9])/i,
  /Phúc Lợi Đọc Bản Tin v2\.[0-5](?![0-9])/i,
  /Bản Cập Nhật Lớn v2\.[0-5](?![0-9])/i,
];

const LUCK_POTION_ID_SET = new Set([
  'potion_luck_minor',
  'potion_luck_major',
  'potion_luck_supreme',
]);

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

function waitSec(gb, id, seconds = '1', pos = { x: 0, y: 0 }) {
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
    color = '#38bdf8',
    imageUrl = '',
    thumbnailUrl = '',
    footer = '',
    editId = null,
    actionId = null,
    dmUserId = null,
    ephemeral = false,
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
    messageType: 'basic',
    useComponentsV2: false,
    target,
    success_handles: Boolean(dmUserId),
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

function attachUpdateAckV26(gb, prefix, sourceNodeId, resVarName, opts = {}) {
  const whoCanPress = opts.who_can_press || 'user';
  const noBranchId = attachUpdateAckBranch(gb, prefix, sourceNodeId, resVarName, {
    ...opts,
    who_can_press: whoCanPress,
  });
  for (const n of gb.nodes) {
    if (n.id === `${prefix}_gate_btn` && n.data?.data) {
      n.data.data.label = ACK_BTN_V26_LABEL;
      n.data.data.who_can_press = whoCanPress;
      n.data.data.who_can_press_message = AUTHOR_ONLY_MSG;
    }
    if (n.id === `${prefix}_gate_msg` && n.data?.data?.message?.embeds?.[0]) {
      n.data.data.message.embeds[0].title = `${em('su_level_up')} CẬP NHẬT MỚI v2.6`;
    }
    if (n.id === `${prefix}_gate_done_msg` && n.data?.data?.message?.embeds?.[0]) {
      n.data.data.message.embeds[0].title = `${em('su_sparkle')} ĐÃ XÁC NHẬN CẬP NHẬT v2.6 (+2.000 LT)`;
    }
  }
  return noBranchId;
}

// ============================================================================
// 1. /dongphu — Động Phủ Tiên Khí (Ver 2.6)
// ============================================================================
export function buildDongPhuV26Command() {
  const gb = new GraphBuilder();
  gb.rootSlash(
    'dongphu',
    'Động Phủ Tiên Khí — Thuê 8 kênh thoại tu luyện, tích Tụ Bảo Bồn & quản trị Trọc Khí',
    { ephemeral: false },
  );
  gb.errorHandlerWait();

  const hubApi = apiAction(
    gb,
    'dp_hub_api',
    'dp_hub_res',
    'GET',
    `${BACKEND_BASE}/api/dongphu/hub/{user_id}?bg=1`,
    '',
    { x: 0, y: 180 },
  );
  gb.link('root', hubApi);

  const okBranch = attachUpdateAckV26(gb, 'dp_ack', hubApi, 'dp_hub_res', { x: 0, y: 360 });

  const hubMsg = embedMsg(
    gb,
    'dp_hub_msg',
    {
      title: '{dp_hub_res.response.title}',
      description: '{dp_hub_res.response.description}',
      color: '#10b981',
      actionId: 'dp_hub_msg',
    },
    { x: 0, y: 560 },
  );
  gb.link(okBranch, hubMsg);

  // Row 1: Rent / Extend 1 of 8 Chambers (18.000 LT / 7d)
  const chamberOpts = DONG_PHU_CHAMBERS.map((ch) => ({
    label: `${ch.name} — 18.000 LT / 7 Ngày`,
    description: `${(ch.elements || []).join(' • ')} • Đặc sản: ${ch.specialtySummary || ch.groupLabel}`,
    emoji_id: emojiId(ch.emoji_key, 'su_sparkle'),
    value: ch.chamber_id,
  }));
  const rentSel = addSelectMenu(
    gb,
    'sel_dp_rent',
    hubMsg,
    {
      placeholder: 'Khai mở / Gia hạn Động Phủ Tiên Khí (18.000 LT / 7 ngày)...',
      customVariableName: 'dp_pick_chamber',
      basic_options: chamberOpts,
      row: '1',
      weight: '1',
      showReplies: 'show',
      who_can_press: 'user',
    },
    { x: -900, y: 760 },
  );
  const rentApi = apiAction(
    gb,
    'dp_rent_api',
    'dp_rent_res',
    'POST',
    `${BACKEND_BASE}/api/dongphu/rent?bg=1`,
    JSON.stringify({
      userId: '{user_id}',
      chamberId: '{dp_pick_chamber}',
      weeks: 1,
    }),
    { x: -900, y: 920 },
  );
  const rentMsg = embedMsg(
    gb,
    'dp_rent_msg',
    {
      title: '{dp_rent_res.response.title}',
      description: '{dp_rent_res.response.description}',
      color: '{dp_rent_res.response.color}',
    },
    { x: -900, y: 1080 },
  );
  gb.chain([rentSel, rentApi, rentMsg]);

  // Row 2: Use 1 of 6 Động Phủ Potions from Inventory
  const potionOpts = DONG_PHU_POTIONS.map((pot) => ({
    label: `${pot.name} (Dùng từ túi • Mua ${Number(pot.price).toLocaleString('vi-VN')} LT)`,
    description: stripDiscordAndUnicodeTags(pot.effect_desc || pot.description || 'Linh Dược Động Phủ'),
    emoji_id: emojiId(pot.emoji_key || pot.item_id, 'potion_luck_minor'),
    value: pot.item_id,
  }));
  const potSel = addSelectMenu(
    gb,
    'sel_dp_potion',
    hubMsg,
    {
      placeholder: 'Dùng nhanh Linh Dược Tịnh Hóa & Hộ Mạch trong túi (6 loại)...',
      customVariableName: 'dp_pick_potion',
      basic_options: potionOpts,
      row: '2',
      weight: '1',
      showReplies: 'show',
      who_can_press: 'user',
    },
    { x: -500, y: 760 },
  );
  const potApi = apiAction(
    gb,
    'dp_pot_api',
    'dp_pot_res',
    'POST',
    `${BACKEND_BASE}/api/dongphu/use-potion?bg=1`,
    JSON.stringify({
      userId: '{user_id}',
      itemId: '{dp_pick_potion}',
    }),
    { x: -500, y: 920 },
  );
  const potMsg = embedMsg(
    gb,
    'dp_pot_msg',
    {
      title: '{dp_pot_res.response.title}',
      description: '{dp_pot_res.response.description}',
      color: '{dp_pot_res.response.color}',
    },
    { x: -500, y: 1080 },
  );
  gb.chain([potSel, potApi, potMsg]);

  // Row 3: [Thu Hoạch Tụ Bảo Bồn] + [Đổi Phòng (Giữ Hạn)] + [Truyền Công Đồng Đạo] + [Làm Mới]
  const bHarvest = gb.advBtn(
    'dp_btn_harvest',
    hubMsg,
    btnCfg('Thu Hoạch Tụ Bảo Bồn', 'SUCCESS', '3', '1', 'show', 'user', 'su_chest'),
    { x: -120, y: 760 },
  );
  const harvApi = apiAction(
    gb,
    'dp_harv_api',
    'dp_harv_res',
    'POST',
    `${BACKEND_BASE}/api/dongphu/harvest?bg=1`,
    JSON.stringify({ userId: '{user_id}' }),
    { x: -120, y: 920 },
  );
  const harvMsg = embedMsg(
    gb,
    'dp_harv_msg',
    {
      title: '{dp_harv_res.response.title}',
      description: '{dp_harv_res.response.description}',
      color: '{dp_harv_res.response.color}',
    },
    { x: -120, y: 1080 },
  );
  gb.chain([bHarvest, harvApi, harvMsg]);

  const bSwitch = gb.advBtn(
    'dp_btn_switch',
    hubMsg,
    btnCfg('Đổi Phòng (3.000 LT • Giữ Hạn)', 'PRIMARY', '3', '2', 'hide', 'user', 'dp_1_thanh_van'),
    { x: 240, y: 760 },
  );
  const mSwitch = modalAction(
    gb,
    'dp_sw_modal',
    'dp_sw_m',
    'Chuyển Đổi Hợp Đồng Động Phủ (Giữ 100% Hạn)',
    [
      {
        label: 'Mã phòng đang thuê (fromChamberId)',
        variable: 'from_id',
        placeholder: 'VD: dp_1_thanh_van',
        maxLength: '32',
        required: true,
      },
      {
        label: 'Mã phòng muốn chuyển sang (toChamberId)',
        variable: 'to_id',
        placeholder: 'VD: dp_8_thai_hu',
        maxLength: '32',
        required: true,
      },
    ],
    { x: 240, y: 920 },
  );
  const swApi = apiAction(
    gb,
    'dp_sw_api',
    'dp_sw_res',
    'POST',
    `${BACKEND_BASE}/api/dongphu/switch?bg=1`,
    JSON.stringify({
      userId: '{user_id}',
      fromChamberId: '{dp_sw_m.from_id}',
      toChamberId: '{dp_sw_m.to_id}',
    }),
    { x: 240, y: 1080 },
  );
  const swMsg = embedMsg(
    gb,
    'dp_sw_msg',
    {
      title: '{dp_sw_res.response.title}',
      description: '{dp_sw_res.response.description}',
      color: '{dp_sw_res.response.color}',
    },
    { x: 240, y: 1240 },
  );
  gb.chain([bSwitch, mSwitch, swApi, swMsg]);

  const bAssist = gb.advBtn(
    'dp_btn_assist',
    hubMsg,
    btnCfg('Truyền Công Đồng Đạo', 'PRIMARY', '3', '3', 'hide', 'user', 'su_sparkle'),
    { x: 600, y: 760 },
  );
  const mAssist = modalAction(
    gb,
    'dp_ast_modal',
    'dp_ast_m',
    'Truyền Công Tịnh Hóa Trọc Khí (+80 LT)',
    [
      {
        label: 'Discord ID đồng đạo đang cùng Động Phủ',
        variable: 'target_id',
        placeholder: 'Nhập ID người nhận Truyền Công (-10% Trọc Khí)',
        maxLength: '32',
        required: true,
      },
    ],
    { x: 600, y: 920 },
  );
  const astApi = apiAction(
    gb,
    'dp_ast_api',
    'dp_ast_res',
    'POST',
    `${BACKEND_BASE}/api/dongphu/assist?bg=1`,
    JSON.stringify({
      userId: '{user_id}',
      targetUserId: '{dp_ast_m.target_id}',
    }),
    { x: 600, y: 1080 },
  );
  const astMsg = embedMsg(
    gb,
    'dp_ast_msg',
    {
      title: '{dp_ast_res.response.title}',
      description: '{dp_ast_res.response.description}',
      color: '{dp_ast_res.response.color}',
    },
    { x: 600, y: 1240 },
  );
  gb.chain([bAssist, mAssist, astApi, astMsg]);

  const bRefresh = gb.advBtn(
    'dp_btn_refresh',
    hubMsg,
    btnCfg('Làm Mới', 'SECONDARY', '3', '4', 'hide', 'user', 'ui_refresh'),
    { x: 960, y: 760 },
  );
  const refApi = apiAction(
    gb,
    'dp_ref_api',
    'dp_ref_res',
    'GET',
    `${BACKEND_BASE}/api/dongphu/hub/{user_id}?bg=1`,
    '',
    { x: 960, y: 920 },
  );
  const refMsg = embedMsg(
    gb,
    'dp_ref_msg',
    {
      title: '{dp_ref_res.response.title}',
      description: '{dp_ref_res.response.description}',
      color: '#10b981',
      editId: 'dp_hub_msg',
    },
    { x: 960, y: 1080 },
  );
  gb.chain([bRefresh, refApi, refMsg]);

  return {
    name: 'dongphu',
    kind: 'slash',
    groupId: PROFILE_GROUP_ID,
    enabled: true,
    elements: gb.elements(),
  };
}

// ============================================================================
// 2. /thutrieu — Tổ Hợp 4 Minigame Linh Thú & BXH Tuần (Ver 2.6)
// ============================================================================
export function buildThuTrieuV26Command() {
  const gb = new GraphBuilder();
  gb.rootSlash(
    'thutrieu',
    'Đài Thú Triều & Du Ngoạn Linh Thú — 4 Minigame (10 lượt/ngày • CD 90p), 16 Ấu Linh & BXH Tuần',
    { ephemeral: false },
  );
  gb.errorHandlerWait();

  const hubApi = apiAction(
    gb,
    'tt_hub_api',
    'tt_hub_res',
    'GET',
    `${BACKEND_BASE}/api/thutrieu/hub/{user_id}?bg=1`,
    '',
    { x: 0, y: 180 },
  );
  gb.link('root', hubApi);

  const okBranch = attachUpdateAckV26(gb, 'tt_ack', hubApi, 'tt_hub_res', { x: 0, y: 360 });

  const hubMsg = embedMsg(
    gb,
    'tt_hub_msg',
    {
      title: '{tt_hub_res.response.title}',
      description: '{tt_hub_res.response.description}',
      color: '#f59e0b',
      actionId: 'tt_hub_msg',
    },
    { x: 0, y: 560 },
  );
  gb.link(okBranch, hubMsg);

  // --- Mode 1: Thú Triều Sinh Tồn (Endless Wave Survival) ---
  const bWaveEntry = gb.advBtn(
    'tt_btn_mode_wave',
    hubMsg,
    btnCfg('Thú Triều Sinh Tồn', 'DANGER', '1', '1', 'show', 'user', 'thutrieu_wave'),
    { x: -1050, y: 760 },
  );
  const wStartApi = apiAction(
    gb,
    'tt_w_start_api',
    'tt_w_start_res',
    'POST',
    `${BACKEND_BASE}/api/thutrieu/wave/start?bg=1`,
    JSON.stringify({ userId: '{user_id}' }),
    { x: -1050, y: 920 },
  );
  const waveMsg = embedMsg(
    gb,
    'tt_wave_msg',
    {
      title: '{tt_w_start_res.response.title}',
      description: '{tt_w_start_res.response.description}',
      color: '{tt_w_start_res.response.color}',
      actionId: 'tt_wave_msg',
    },
    { x: -1050, y: 1080 },
  );
  gb.chain([bWaveEntry, wStartApi, waveMsg]);

  const waveCards = [
    { key: 'strike', label: 'Xung Kích', style: 'DANGER', emojiKey: 'su_crossed_swords', weight: '1', dx: -450 },
    { key: 'guard', label: 'Hộ Thể', style: 'PRIMARY', emojiKey: 'su_shield_def', weight: '2', dx: -150 },
    { key: 'burst', label: 'Bạo Phát', style: 'SUCCESS', emojiKey: 'su_thunder_hax', weight: '3', dx: 150 },
    { key: 'retreat', label: 'Thu Quân Chốt Thưởng', style: 'SECONDARY', emojiKey: 'su_chest', weight: '4', dx: 450 },
  ];
  for (const card of waveCards) {
    const bCard = gb.advBtn(
      `tt_btn_w_${card.key}`,
      waveMsg,
      btnCfg(card.label, card.style, '1', card.weight, 'hide', 'user', card.emojiKey),
      { x: -1050 + card.dx, y: 1260 },
    );
    const aCard = apiAction(
      gb,
      `tt_w_${card.key}_api`,
      `tt_w_${card.key}_res`,
      'POST',
      `${BACKEND_BASE}/api/thutrieu/wave/act?bg=1`,
      JSON.stringify({ userId: '{user_id}', action: card.key }),
      { x: -1050 + card.dx, y: 1420 },
    );
    const mCard = embedMsg(
      gb,
      `tt_w_${card.key}_msg`,
      {
        title: `{tt_w_${card.key}_res.response.title}`,
        description: `{tt_w_${card.key}_res.response.description}`,
        color: `{tt_w_${card.key}_res.response.color}`,
        editId: 'tt_wave_msg',
      },
      { x: -1050 + card.dx, y: 1580 },
    );
    gb.chain([bCard, aCard, mCard]);
  }

  // --- Mode 2: Ấp Linh Đản & 16 Sổ Ấu Linh ---
  const bEggEntry = gb.advBtn(
    'tt_btn_mode_egg',
    hubMsg,
    btnCfg('Ấp Linh Đản (16 Ấu Linh)', 'SUCCESS', '1', '2', 'show', 'user', 'thutrieu_egg'),
    { x: -350, y: 760 },
  );
  const eggPanelMsg = embedMsg(
    gb,
    'tt_egg_panel_msg',
    {
      title: `${em('thutrieu_egg')} ẤP LINH ĐẢN & SỔ ẤU LINH 16 LOÀI`,
      description: [
        `• **Cách Ấp Trứng:** Chọn **1 trong 3 phương pháp dưỡng đản** bên dưới *(tiêu hao \`1/10\` lượt \`/thutrieu\` & mở Cooldown \`90 phút\`)*.`,
        `• **Đột Phá & Thưởng Sổ:** Đủ **\`5/5\` điểm ấp** sẽ nở ngẫu nhiên \`1/16\` loài **Tiểu Ấu Linh** *(sưu tầm đủ \`16/16\` nhận **\`+5% LT\` Động Phủ vĩnh viễn**; nở trùng thăng sao Ấu Linh \`1 Sao -> 5 Sao\`, cộng thêm \`+180 LT\` thưởng trùng & \`+12 Thiện Cảm\`)*!`,
      ].join('\n'),
      color: '#10b981',
      actionId: 'tt_egg_panel_msg',
    },
    { x: -350, y: 920 },
  );
  gb.link(bEggEntry, eggPanelMsg);

  const eggCareModes = [
    { key: 'qi', label: 'Truyền Linh Khí', style: 'PRIMARY', emojiKey: 'su_sparkle', weight: '1', dx: -240 },
    { key: 'herb', label: 'Đút Linh Thảo', style: 'SUCCESS', emojiKey: 'seed_linh_thao', weight: '2', dx: 0 },
    { key: 'groom', label: 'Chải Chuốt Ủ Ấm', style: 'SECONDARY', emojiKey: 'pet_act_hug', weight: '3', dx: 240 },
  ];
  for (const care of eggCareModes) {
    const bCare = gb.advBtn(
      `tt_btn_egg_${care.key}`,
      eggPanelMsg,
      btnCfg(care.label, care.style, '1', care.weight, 'hide', 'user', care.emojiKey),
      { x: -350 + care.dx, y: 1100 },
    );
    const aCare = apiAction(
      gb,
      `tt_egg_${care.key}_api`,
      `tt_egg_${care.key}_res`,
      'POST',
      `${BACKEND_BASE}/api/thutrieu/egg/care?bg=1`,
      JSON.stringify({ userId: '{user_id}', careAction: care.key }),
      { x: -350 + care.dx, y: 1260 },
    );
    const mCare = embedMsg(
      gb,
      `tt_egg_${care.key}_msg`,
      {
        title: `{tt_egg_${care.key}_res.response.title}`,
        description: `{tt_egg_${care.key}_res.response.description}`,
        color: `{tt_egg_${care.key}_res.response.color}`,
        editId: 'tt_egg_panel_msg',
      },
      { x: -350 + care.dx, y: 1420 },
    );
    gb.chain([bCare, aCare, mCare]);
  }

  // --- Mode 3: Vân Du Tầm Bảo (3-Step Adventure) ---
  const bVanduEntry = gb.advBtn(
    'tt_btn_mode_vandu',
    hubMsg,
    btnCfg('Vân Du Tầm Bảo (3 Bước)', 'PRIMARY', '1', '3', 'show', 'user', 'thutrieu_vandu'),
    { x: 350, y: 760 },
  );
  const vdStartApi = apiAction(
    gb,
    'tt_vd_start_api',
    'tt_vd_start_res',
    'POST',
    `${BACKEND_BASE}/api/thutrieu/vandu/start?bg=1`,
    JSON.stringify({ userId: '{user_id}' }),
    { x: 350, y: 920 },
  );
  const vanduMsg = embedMsg(
    gb,
    'tt_vandu_msg',
    {
      title: '{tt_vd_start_res.response.title}',
      description: '{tt_vd_start_res.response.description}',
      color: '{tt_vd_start_res.response.color}',
      actionId: 'tt_vandu_msg',
    },
    { x: 350, y: 1080 },
  );
  gb.chain([bVanduEntry, vdStartApi, vanduMsg]);

  const vanduChoices = [
    { key: 'safe', label: 'Đạo Lộ An Toàn', style: 'SECONDARY', emojiKey: 'ui_compass_dir', weight: '1', dx: -240 },
    { key: 'risk', label: 'Hiểm Địa Kỳ Ngộ', style: 'DANGER', emojiKey: 'su_crossed_swords', weight: '2', dx: 0 },
    { key: 'bloodline', label: 'Huyết Mạch Cảm Ứng', style: 'PRIMARY', emojiKey: 'su_realm_star', weight: '3', dx: 240 },
  ];
  for (const ch of vanduChoices) {
    const bCh = gb.advBtn(
      `tt_btn_vd_${ch.key}`,
      vanduMsg,
      btnCfg(ch.label, ch.style, '1', ch.weight, 'hide', 'user', ch.emojiKey),
      { x: 350 + ch.dx, y: 1260 },
    );
    const aCh = apiAction(
      gb,
      `tt_vd_${ch.key}_api`,
      `tt_vd_${ch.key}_res`,
      'POST',
      `${BACKEND_BASE}/api/thutrieu/vandu/choose?bg=1`,
      JSON.stringify({ userId: '{user_id}', choiceKey: ch.key }),
      { x: 350 + ch.dx, y: 1420 },
    );
    const mCh = embedMsg(
      gb,
      `tt_vd_${ch.key}_msg`,
      {
        title: `{tt_vd_${ch.key}_res.response.title}`,
        description: `{tt_vd_${ch.key}_res.response.description}`,
        color: `{tt_vd_${ch.key}_res.response.color}`,
        editId: 'tt_vandu_msg',
      },
      { x: 350 + ch.dx, y: 1580 },
    );
    gb.chain([bCh, aCh, mCh]);
  }

  // --- Mode 4: Hộ Đạo Trấn Mạch (25m Passive Dispatch) ---
  const bHodaoEntry = gb.advBtn(
    'tt_btn_mode_hodao',
    hubMsg,
    btnCfg('Hộ Đạo Trấn Mạch (25p)', 'SECONDARY', '1', '4', 'show', 'user', 'thutrieu_hodao'),
    { x: 1050, y: 760 },
  );
  const hdPanelMsg = embedMsg(
    gb,
    'tt_hd_panel_msg',
    {
      title: `${em('thutrieu_hodao')} HỘ ĐẠO TRẤN MẠCH — ỦY THÁC NHÀN NHÃ (25 PHÚT)`,
      description: [
        `• **Phái Linh Thú Trấn Mạch:** Khởi động phiên **\`25 phút\`** tự động tích lũy Linh Thạch & phần thưởng mà không cần thao tác tay.`,
        `• **Tịnh Hóa Trọc Khí:** Khi thu hoạch đủ \`25 phút\` sẽ tự động **xả \`-18%\` Trọc Khí** và kích hoạt **\`+10% LT\` Động Phủ trong \`2 giờ\`**!`,
      ].join('\n'),
      color: '#38bdf8',
      actionId: 'tt_hd_panel_msg',
    },
    { x: 1050, y: 920 },
  );
  gb.link(bHodaoEntry, hdPanelMsg);

  const bHdStart = gb.advBtn(
    'tt_btn_hd_start',
    hdPanelMsg,
    btnCfg('Bắt Đầu Hộ Đạo (25p)', 'PRIMARY', '1', '1', 'hide', 'user', 'thutrieu_hodao'),
    { x: 920, y: 1100 },
  );
  const aHdStart = apiAction(
    gb,
    'tt_hd_start_api',
    'tt_hd_start_res',
    'POST',
    `${BACKEND_BASE}/api/thutrieu/hodao/start?bg=1`,
    JSON.stringify({ userId: '{user_id}' }),
    { x: 920, y: 1260 },
  );
  const mHdStart = embedMsg(
    gb,
    'tt_hd_start_msg',
    {
      title: '{tt_hd_start_res.response.title}',
      description: '{tt_hd_start_res.response.description}',
      color: '{tt_hd_start_res.response.color}',
      editId: 'tt_hd_panel_msg',
    },
    { x: 920, y: 1420 },
  );
  gb.chain([bHdStart, aHdStart, mHdStart]);

  const bHdHarvest = gb.advBtn(
    'tt_btn_hd_harvest',
    hdPanelMsg,
    btnCfg('Thu Hoạch Hộ Đạo', 'SUCCESS', '1', '2', 'hide', 'user', 'su_chest'),
    { x: 1180, y: 1100 },
  );
  const aHdHarvest = apiAction(
    gb,
    'tt_hd_harv_api',
    'tt_hd_harv_res',
    'POST',
    `${BACKEND_BASE}/api/thutrieu/hodao/harvest?bg=1`,
    JSON.stringify({ userId: '{user_id}' }),
    { x: 1180, y: 1260 },
  );
  const mHdHarvest = embedMsg(
    gb,
    'tt_hd_harv_msg',
    {
      title: '{tt_hd_harv_res.response.title}',
      description: '{tt_hd_harv_res.response.description}',
      color: '{tt_hd_harv_res.response.color}',
      editId: 'tt_hd_panel_msg',
    },
    { x: 1180, y: 1420 },
  );
  gb.chain([bHdHarvest, aHdHarvest, mHdHarvest]);

  // --- Row 2 on Hub: [BXH Thú Triều Tuần] + [Thu Hoạch Hộ Đạo Nhanh] + [Làm Mới] ---
  const bLb = gb.advBtn(
    'tt_btn_lb',
    hubMsg,
    btnCfg('BXH Thú Triều Tuần', 'PRIMARY', '2', '1', 'show', 'user', 'ui_crown_king'),
    { x: -300, y: 1760 },
  );
  const lbApi = apiAction(
    gb,
    'tt_lb_api',
    'tt_lb_res',
    'GET',
    `${BACKEND_BASE}/api/thutrieu/leaderboard/{user_id}?bg=1`,
    '',
    { x: -300, y: 1920 },
  );
  const lbMsg = embedMsg(
    gb,
    'tt_lb_msg',
    {
      title: '{tt_lb_res.response.title}',
      description: '{tt_lb_res.response.description}',
      color: '{tt_lb_res.response.color}',
    },
    { x: -300, y: 2080 },
  );
  gb.chain([bLb, lbApi, lbMsg]);

  const bHdQuick = gb.advBtn(
    'tt_btn_hd_quick',
    hubMsg,
    btnCfg('Thu Hoạch Hộ Đạo Nhanh', 'SUCCESS', '2', '2', 'show', 'user', 'su_chest'),
    { x: 0, y: 1760 },
  );
  const hdQuickApi = apiAction(
    gb,
    'tt_hd_quick_api',
    'tt_hd_quick_res',
    'POST',
    `${BACKEND_BASE}/api/thutrieu/hodao/harvest?bg=1`,
    JSON.stringify({ userId: '{user_id}' }),
    { x: 0, y: 1920 },
  );
  const hdQuickMsg = embedMsg(
    gb,
    'tt_hd_quick_msg',
    {
      title: '{tt_hd_quick_res.response.title}',
      description: '{tt_hd_quick_res.response.description}',
      color: '{tt_hd_quick_res.response.color}',
    },
    { x: 0, y: 2080 },
  );
  gb.chain([bHdQuick, hdQuickApi, hdQuickMsg]);

  const bRefresh = gb.advBtn(
    'tt_btn_refresh',
    hubMsg,
    btnCfg('Làm Mới', 'SECONDARY', '2', '3', 'hide', 'user', 'ui_refresh'),
    { x: 300, y: 1760 },
  );
  const refApi = apiAction(
    gb,
    'tt_ref_api',
    'tt_ref_res',
    'GET',
    `${BACKEND_BASE}/api/thutrieu/hub/{user_id}?bg=1`,
    '',
    { x: 300, y: 1920 },
  );
  const refMsg = embedMsg(
    gb,
    'tt_ref_msg',
    {
      title: '{tt_ref_res.response.title}',
      description: '{tt_ref_res.response.description}',
      color: '#f59e0b',
      editId: 'tt_hub_msg',
    },
    { x: 300, y: 2080 },
  );
  gb.chain([bRefresh, refApi, refMsg]);

  return {
    name: 'thutrieu',
    kind: 'slash',
    groupId: PROFILE_GROUP_ID,
    enabled: true,
    elements: gb.elements(),
  };
}

// ============================================================================
// 3. /shop Tab 8 `potions` (« Linh Dược & Đan Lộ ») Pure Patcher
// ============================================================================
function buildShopPotionsEmbedSpec() {
  const lt = em('su_linhthach');
  const lines = SHOP_POTIONS.map((p) => {
    const pid = p.item_id || p.id;
    const icon = em(p.emoji_key || pid, em('potion_luck_minor'));
    const cleanDesc = stripDiscordAndUnicodeTags(p.effect_desc || p.description || '');
    return `• ${icon} **${p.name}** — **${Number(p.price).toLocaleString('vi-VN')}** ${lt} *(${cleanDesc})*`;
  });
  return {
    title: `${em('potion_dp_calm_minor', em('potion_luck_minor'))} QUẦY LINH DƯỢC & ĐAN LỘ (9 MÓN)`,
    description: lines.join('\n'),
  };
}

function buildShopPotionsSelectOptions() {
  return SHOP_POTIONS.map((p) => {
    const pid = p.item_id || p.id;
    return {
      label: stripUnicodePictographs(`${p.name} (${Number(p.price).toLocaleString('vi-VN')} LT)`).slice(0, 95),
      description: stripDiscordAndUnicodeTags(p.effect_desc || p.description || 'Linh Dược & Đan Lộ (/use)').slice(0, 95),
      emoji_id: emojiId(p.emoji_key || pid, 'potion_luck_minor'),
      value: pid,
    };
  });
}

export function patchShopCommandWithPotionsTab(rawShopElements) {
  const els = cloneJson(
    Array.isArray(rawShopElements) ? rawShopElements : rawShopElements?.elements || [],
  );
  const nodes = els.filter((e) => !e.source);
  const edges = els.filter((e) => e.source);

  const hasNode = (id) => nodes.some((n) => n.id === id);
  const hasEdge = (id) => edges.some((e) => e.id === id);
  const pushNode = (n) => {
    if (!hasNode(n.id)) nodes.push(n);
  };
  const pushEdge = (e) => {
    if (!hasEdge(e.id)) edges.push(e);
  };

  // Clone canonical node_options from existing `/shop` nodes so BotGhost UI icons match 100%
  const sampleAdvMsgOpts = cloneJson(
    nodes.find((n) => n.id === 'msg_shop_cons')?.data?.node_options || {
      title: 'Send or Edit a Message',
      description: 'Send or edit a message with optional buttons and select menus.',
      isActionBlock: false,
    },
  );
  const sampleBuyMsgOpts = cloneJson(
    nodes.find((n) => n.id === 'shc1_buy_msg')?.data?.node_options || sampleAdvMsgOpts,
  );
  const sampleModalOpts = cloneJson(
    nodes.find((n) => n.id === 'shc1_modal' || n.id === 'shc2_modal')?.data?.node_options || {
      title: 'Send a Form',
      description: 'Send a form or modal and wait for a response',
      isActionBlock: false,
    },
  );
  const sampleApiOpts = cloneJson(
    nodes.find((n) => n.id === 'shc1_buy_api' || n.id === 'shc2_buy_api')?.data?.node_options || {
      title: 'Send an API Request',
      description: 'Send an HTTP request',
      isActionBlock: false,
    },
  );

  // 1. `opt_danh_muc` choices: 8 -> 9/25
  const optDanhMuc = nodes.find((n) => n.id === 'opt_danh_muc' && n.type === 'option');
  if (optDanhMuc?.data?.data && Array.isArray(optDanhMuc.data.data.choices)) {
    if (!optDanhMuc.data.data.choices.includes('potions')) {
      optDanhMuc.data.data.choices.push('potions');
    }
  }

  // 2. `sel_shop_cat` & `sel_shop_cat_2`: update `consumables` label (17 món) & add `potions` (8/25)
  const potionsCatOption = {
    label: 'Linh Dược & Đan Lộ (9 món)',
    description: '3 Lọ Luck (+20/40/60%) & 6 Linh Dược Tịnh Hóa / Hộ Mạch Động Phủ',
    emoji_id: emojiId('potion_dp_calm_minor', 'potion_luck_minor'),
    value: 'potions',
  };
  for (const catSelId of ['sel_shop_cat', 'sel_shop_cat_2']) {
    const selNode = nodes.find((n) => n.id === catSelId && n.type === 'advMessageSelectMenu');
    if (!selNode?.data?.data) continue;
    selNode.data.data.placeholder = 'Chọn Quầy Cửa Hàng Tiên Giới (8 danh mục)...';
    const opts = selNode.data.data.basic_options || [];
    const consOpt = opts.find((o) => o.value === 'consumables');
    if (consOpt) {
      consOpt.label = 'Vật Phẩm Tiêu Hao & Bảo Vệ (17 món)';
      consOpt.description = 'Vé Gacha, Đá Sao, Khắc Ấn, Reset Tháp, Lương Thảo, Thẻ Bảo Vệ & Cám Cá';
    }
    if (!opts.some((o) => o.value === 'potions')) {
      opts.push(cloneJson(potionsCatOption));
    }
  }

  // 3. Update `msg_shop_home` & `msg_shop_home_2` overview descriptions
  const potHomeLine = `${em('potion_dp_calm_minor', em('potion_luck_minor'))} **Linh Dược & Đan Lộ (9 món)**: **3 Lọ Luck Potion (+20%/+40%/+60%)** & **6 Linh Dược Tịnh Hóa / Hộ Mạch Động Phủ** (\`/dongphu\`).`;
  for (const homeId of ['msg_shop_home', 'msg_shop_home_2']) {
    const homeNode = nodes.find((n) => n.id === homeId);
    const emb = homeNode?.data?.data?.message?.embeds?.[0];
    if (!emb || typeof emb.description !== 'string') continue;
    emb.description = emb.description.replace(
      /\*\*Vật Phẩm Tiêu Hao, Bảo Vệ & Luck \(20 món\)\*\*:[^\n]*/,
      `**Vật Phẩm Tiêu Hao & Bảo Vệ (17 món)**: Vé Gacha, Đá Sao, Đá Khắc Ấn, Reset Tháp, Lương Thảo \`/explorer\`, **Thẻ Bảo Vệ Cây & Đan**, **3 Bậc Thức Ăn Hồ Cá**.\n${potHomeLine}`,
    );
  }

  // 4. Trim 3 `potion_luck_*` from `sel_shop_cons`, `sel_shop_cons_2`, `sel_shop_cons_leaf` (20 -> 17/25)
  for (const consSelId of ['sel_shop_cons', 'sel_shop_cons_2', 'sel_shop_cons_leaf']) {
    const selNode = nodes.find((n) => n.id === consSelId && n.type === 'advMessageSelectMenu');
    if (!selNode?.data?.data) continue;
    selNode.data.data.basic_options = (selNode.data.data.basic_options || [])
      .filter((o) => !LUCK_POTION_ID_SET.has(o.value))
      .map((o) => ({
        ...o,
        label: String(o.label || '').replace(/(\d+)\s*\u2605/g, '$1 Sao').replace(/\u2605/g, 'Sao'),
        description: String(o.description || '').replace(/(\d+)\s*\u2605/g, '$1 Sao').replace(/\u2605/g, 'Sao'),
      }));
    selNode.data.data.placeholder = 'Chọn Vật Phẩm Tiêu Hao & Bảo Vệ (17 món)...';
  }

  // 5. Trim 3 `potion_luck_*` lines from `msg_shop_cons`, `msg_shop_cons_2`, `shop_cons_leaf_msg`
  for (const consMsgId of ['msg_shop_cons', 'msg_shop_cons_2', 'shop_cons_leaf_msg']) {
    const msgNode = nodes.find((n) => n.id === consMsgId);
    const emb = msgNode?.data?.data?.message?.embeds?.[0];
    if (!emb) continue;
    if (typeof emb.title === 'string') {
      emb.title = emb.title.replace(/& LUCK POTION \(20 MÓN\)/i, '(17 MÓN)').replace(/\(20 MÓN\)/i, '(17 MÓN)');
    }
    if (typeof emb.description === 'string') {
      emb.description = emb.description
        .split('\n')
        .filter(
          (line) =>
            !line.includes('potion_luck_minor') &&
            !line.includes('potion_luck_major') &&
            !line.includes('potion_luck_supreme'),
        )
        .map((line) => line.replace(/(\d+)\s*\u2605/g, '$1 Sao').replace(/\u2605/g, 'Sao'))
        .join('\n');
    }
  }

  // 6. Add Layer 1 & Layer 2 `potions` branches (`msg_shop_potions` & `msg_shop_potions_2`)
  const potEmbed = buildShopPotionsEmbedSpec();
  const potOptions = buildShopPotionsSelectOptions();
  const refreshMeta = emojiMeta('ui_refresh', 'su_sparkle');

  const addPotionsBranch = ({
    suffix,
    msgId,
    selId,
    pickVar,
    modalNodeId,
    modalId,
    apiNodeId,
    resVar,
    outMsgId,
    includeBackBtn,
    baseX,
    baseY,
  }) => {
    pushNode({
      id: msgId,
      type: 'action',
      position: { x: baseX, y: baseY },
      width: 430,
      height: 111,
      data: {
        node_options: cloneJson(sampleAdvMsgOpts),
        data: {
          type: 'advanced_message',
          validated: true,
          linked: true,
          messageType: 'advanced',
          useComponentsV2: false,
          target: { editId: 'shop_main_msg' },
          action_id: 'shop_boot_msg',
          success_handles: false,
          message: {
            content: '',
            embeds: [
              {
                title: potEmbed.title,
                description: potEmbed.description,
                color: '#38bdf8',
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

    pushNode({
      id: selId,
      type: 'advMessageSelectMenu',
      position: { x: baseX, y: baseY + 180 },
      width: 290,
      height: 158,
      data: {
        node_options: {},
        data: {
          type: 'adv_select_menu',
          menu_type: 'basic',
          placeholder: 'Chọn Linh Dược & Đan Lộ cần mua (9 món)...',
          multiselect: false,
          minOptions: '1',
          maxOptions: '1',
          basic_options: cloneJson(potOptions),
          type_options: {},
          options: [],
          orderComponent: true,
          row: '1',
          weight: '1',
          showReplies: 'hide',
          validated: true,
          customVariableName: pickVar,
          who_can_press: 'user',
          who_can_press_message: AUTHOR_ONLY_MSG,
        },
      },
    });

    pushEdge({
      source: msgId,
      sourceHandle: 'components_source',
      target: selId,
      type: 'step',
      animated: false,
      arrowHeadType: 'arrowclosed',
      id: `reactflow__edge-${msgId}components_source-${selId}`,
    });

    if (includeBackBtn) {
      const backBtnId = `btn_sh_back_${msgId}`;
      pushNode({
        id: backBtnId,
        type: 'advMessageButton',
        position: { x: baseX + 320, y: baseY + 180 },
        width: 290,
        height: 140,
        data: {
          node_options: {},
          data: {
            type: 'button',
            style: 'SECONDARY',
            orderComponent: true,
            weight: '1',
            row: '2',
            showReplies: 'hide',
            validated: true,
            label: 'Về Danh Mục Shop',
            ...(refreshMeta ? { emoji_id: refreshMeta.id, emoji: refreshMeta } : {}),
            who_can_press: 'user',
            who_can_press_message: AUTHOR_ONLY_MSG,
          },
        },
      });
      pushEdge({
        source: msgId,
        sourceHandle: 'components_source',
        target: backBtnId,
        type: 'step',
        animated: false,
        arrowHeadType: 'arrowclosed',
        id: `reactflow__edge-${msgId}components_source-${backBtnId}`,
      });
      pushEdge({
        source: backBtnId,
        sourceHandle: 'action',
        target: 'msg_shop_home_2',
        targetHandle: 'action',
        type: 'custom',
        animated: false,
        arrowHeadType: 'arrowclosed',
        id: `reactflow__edge-${backBtnId}action-msg_shop_home_2action`,
      });
    }

    pushNode({
      id: modalNodeId,
      type: 'action',
      position: { x: baseX, y: baseY + 360 },
      width: 340,
      height: 111,
      data: {
        node_options: cloneJson(sampleModalOpts),
        data: {
          type: 'modal',
          modal_id: modalId,
          modal_settings: {
            title: 'Mua Linh Dược & Đan Lộ',
            components: [
              {
                label: 'Số lượng cần mua (Min: 1 • Max: 20)',
                variable: 'qty',
                maxLength: '2',
                minLength: '1',
                placeholder: 'Nhập số lượng Linh Dược muốn mua (VD: 1, 3, 5)',
                required: true,
                inputStyle: 'SHORT',
                defaultValue: '1',
                hidden: '',
              },
            ],
          },
          ephemeral: false,
          validated: true,
          linked: true,
        },
      },
    });

    pushNode({
      id: apiNodeId,
      type: 'action',
      position: { x: baseX, y: baseY + 540 },
      width: 420,
      height: 111,
      data: {
        node_options: cloneJson(sampleApiOpts),
        data: {
          type: 'api_action',
          validated: true,
          linked: true,
          name: resVar,
          ephemeral: false,
          request_options: {
            method: 'POST',
            url: `${BACKEND_BASE}/api/shop/buy`,
            headers: [
              { key: 'Content-Type', value: 'application/json' },
              { key: 'x-api-key', value: '{SECRET_BACKEND_KEY}' },
            ],
            params: [],
            body: [],
            rawBody: JSON.stringify({
              userId: '{user_id}',
              username: '{user_displayName}',
              avatarUrl: '{user_icon}',
              category: 'potions',
              itemId: `{${pickVar}}`,
              quantity: `{${modalId}.qty}`,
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
        },
      },
    });

    pushNode({
      id: outMsgId,
      type: 'action',
      position: { x: baseX, y: baseY + 720 },
      width: 420,
      height: 111,
      data: {
        node_options: cloneJson(sampleBuyMsgOpts),
        data: {
          type: 'advanced_message',
          validated: true,
          linked: true,
          messageType: 'basic',
          useComponentsV2: false,
          ephemeral: false,
          target: { reply: true },
          message: {
            content: '',
            embeds: [
              {
                title: `${em('potion_dp_calm_minor', em('su_sparkle'))} QUẦY LINH DƯỢC & ĐAN LỘ`,
                description: `{${resVar}.response.message}`,
                color: '#10b981',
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

    pushEdge({
      source: selId,
      sourceHandle: 'action',
      target: modalNodeId,
      targetHandle: 'action',
      type: 'custom',
      animated: false,
      arrowHeadType: 'arrowclosed',
      id: `reactflow__edge-${selId}action-${modalNodeId}action`,
    });
    pushEdge({
      source: modalNodeId,
      sourceHandle: 'action',
      target: apiNodeId,
      targetHandle: 'action',
      type: 'custom',
      animated: false,
      arrowHeadType: 'arrowclosed',
      id: `reactflow__edge-${modalNodeId}action-${apiNodeId}action`,
    });
    pushEdge({
      source: apiNodeId,
      sourceHandle: 'action',
      target: outMsgId,
      targetHandle: 'action',
      type: 'custom',
      animated: false,
      arrowHeadType: 'arrowclosed',
      id: `reactflow__edge-${apiNodeId}action-${outMsgId}action`,
    });
    return suffix;
  };

  addPotionsBranch({
    suffix: '1',
    msgId: 'msg_shop_potions',
    selId: 'sel_shop_potions',
    pickVar: 'picked_shop_pot_1',
    modalNodeId: 'shp1_modal',
    modalId: 'shop_pot_qty_1',
    apiNodeId: 'shp1_buy_api',
    resVar: 'shp1_res',
    outMsgId: 'shp1_buy_msg',
    includeBackBtn: true,
    baseX: 1650,
    baseY: 1380,
  });

  addPotionsBranch({
    suffix: '2',
    msgId: 'msg_shop_potions_2',
    selId: 'sel_shop_potions_2',
    pickVar: 'picked_shop_pot_2',
    modalNodeId: 'shp2_modal',
    modalId: 'shop_pot_qty_2',
    apiNodeId: 'shp2_buy_api',
    resVar: 'shp2_res',
    outMsgId: 'shp2_buy_msg',
    includeBackBtn: false,
    baseX: 3450,
    baseY: 1580,
  });

  // Wire conditionChild branches on `sh_root_cat`, `sh_sel_cat`, and `sh_sel_cat_2`
  const addComparisonBranchBeforeElse = (condId, branchId, targetMsgId, pos) => {
    if (hasNode(branchId)) return;
    const branchNode = {
      id: branchId,
      type: 'conditionChild',
      position: pos,
      width: 260,
      height: 100,
      data: {
        node_options: { type: 'comparison' },
        data: {
          validated: true,
          type: 'equal_to',
          comparison_value: 'potions',
          ignoreCase: true,
          option: '',
          not: false,
        },
      },
    };
    // Insert before the condition's `else` child so BotGhost evaluates `potions` BEFORE `else`!
    const elseEdge = edges.find((e) => {
      if (e.source !== condId) return false;
      const child = nodes.find((n) => n.id === e.target);
      return child?.data?.data?.type === 'else';
    });
    const elseNodeIdx = elseEdge ? nodes.findIndex((n) => n.id === elseEdge.target) : -1;
    if (elseNodeIdx >= 0) {
      nodes.splice(elseNodeIdx, 0, branchNode);
    } else {
      nodes.push(branchNode);
    }

    const condEdge = {
      source: condId,
      target: branchId,
      type: 'step',
      animated: false,
      arrowHeadType: 'arrowclosed',
      id: `reactflow__edge-${condId}-${branchId}`,
    };
    const elseEdgeIdx = elseEdge ? edges.indexOf(elseEdge) : -1;
    if (elseEdgeIdx >= 0) {
      edges.splice(elseEdgeIdx, 0, condEdge);
    } else {
      edges.push(condEdge);
    }

    pushEdge({
      source: branchId,
      sourceHandle: 'action',
      target: targetMsgId,
      targetHandle: 'action',
      type: 'custom',
      animated: false,
      arrowHeadType: 'arrowclosed',
      id: `reactflow__edge-${branchId}action-${targetMsgId}action`,
    });
  };

  addComparisonBranchBeforeElse('sh_root_cat', 'shr_potions', 'msg_shop_potions', { x: 820, y: 420 });
  addComparisonBranchBeforeElse('sh_sel_cat', 'shs_potions', 'msg_shop_potions', { x: 1650, y: 1180 });
  addComparisonBranchBeforeElse('sh_sel_cat_2', 'shs2_potions', 'msg_shop_potions_2', { x: 3450, y: 1360 });

  return [...nodes, ...edges];
}

// ============================================================================
// 4. Ack Gate Sweep (`v2.5 -> v2.6`)
// ============================================================================
function replaceV25ToV26AckString(str) {
  if (typeof str !== 'string' || (!str.includes('2.5') && !str.includes('2.4'))) return str;
  let next = str;
  next = next.replace(
    /ĐÃ XÁC NHẬN CẬP NHẬT v2\.[45] \(\+[0-9.]+ LT(?:\s*\+\s*15 TT)?\)/g,
    'ĐÃ XÁC NHẬN CẬP NHẬT v2.6 (+2.000 LT)',
  );
  next = next.replace(/ĐÃ XÁC NHẬN CẬP NHẬT v2\.[45]/g, 'ĐÃ XÁC NHẬN CẬP NHẬT v2.6');
  next = next.replace(/Xác Nhận Đã Đọc & Nhận Quà v2\.[45]/g, 'Xác Nhận Đã Đọc & Nhận Quà v2.6');
  next = next.replace(/CẬP NHẬT MỚI v2\.[45]/g, 'CẬP NHẬT MỚI v2.6');
  next = next.replace(/QUÀ CẬP NHẬT v2\.[45]/g, 'QUÀ CẬP NHẬT v2.6');
  return next;
}

export function patchCommandV25ToV26AckLabels(rawElements) {
  const els = cloneJson(Array.isArray(rawElements) ? rawElements : rawElements?.elements || []);
  let patchedStrings = 0;

  const walk = (val) => {
    if (typeof val === 'string') {
      const updated = replaceV25ToV26AckString(val);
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
// 5. Phương Án 2 — 4 Isolated Custom Events (`buildDongPhuV26CustomEvents`)
// ============================================================================
function normalizeDongPhuChannelIds(channelIds) {
  const list = Array.isArray(channelIds) && channelIds.length > 0
    ? channelIds.map((x) => String(x || '').trim()).filter(Boolean)
    : [...DEFAULT_PLACEHOLDER_CHANNEL_IDS];
  if (list.length !== 8) {
    throw new Error(`buildDongPhuV26CustomEvents requires 8 channel IDs, received ${list.length}`);
  }
  for (const id of list) {
    if (!/^\d{15,21}$/.test(id)) {
      throw new Error(`Invalid Discord channel snowflake ID for Động Phủ regex filter: "${id}"`);
    }
  }
  return list;
}

function attachVoiceKickAndDmTail(gb, prefix, apiNodeId, resVar, userExpr, baseX, baseY) {
  const kickCond = gb.cmp(
    `${prefix}_kick_cond`,
    `{${resVar}.response.kick_voice}`,
    'true',
    'equal_to',
    { ignoreCase: true },
    { x: baseX, y: baseY },
  );
  gb.link(apiNodeId, kickCond.condId);

  const kickApi = apiAction(
    gb,
    `${prefix}_kick_api`,
    `${prefix}_kick_res`,
    'PATCH',
    `https://discord.com/api/v10/guilds/${SUMI_GUILD_ID}/members/${userExpr}`,
    JSON.stringify({ channel_id: null }),
    { x: baseX - 200, y: baseY + 180 },
    {
      headers: [
        { key: 'Authorization', value: 'Bot {TOKEN_SECRET}' },
        { key: 'Content-Type', value: 'application/json' },
      ],
      failOnError: false,
    },
  );
  const wait1s = waitSec(gb, `${prefix}_wait_1s`, '1', { x: baseX - 200, y: baseY + 340 });
  gb.chain([kickCond.yes, kickApi, wait1s]);

  const dmCond = gb.cmp(
    `${prefix}_dm_cond`,
    `{${resVar}.response.send_dm}`,
    'true',
    'equal_to',
    { ignoreCase: true },
    { x: baseX, y: baseY + 520 },
  );
  gb.link(wait1s, dmCond.condId);
  gb.link(kickCond.no, dmCond.condId);

  const dmMsg = embedMsg(
    gb,
    `${prefix}_dm_msg`,
    {
      title: `{${resVar}.response.dm_title}`,
      description: `{${resVar}.response.dm_description}`,
      color: '#ef4444',
      dmUserId: userExpr,
    },
    { x: baseX - 180, y: baseY + 700 },
  );
  gb.link(dmCond.yes, dmMsg);
}

export function buildDongPhuV26CustomEvents(channelIds = DEFAULT_PLACEHOLDER_CHANNEL_IDS) {
  const ids = normalizeDongPhuChannelIds(channelIds);
  const exactRegex = `^(${ids.join('|')})$`;
  const switchPipeRegex = `(^|\\|)(${ids.join('|')})(\\||$)`;

  // 1. SuMi — Động Phủ (Join) (`voiceChannelJoin`)
  const buildJoinEvent = () => {
    const gb = new GraphBuilder();
    gb.rootEvent('SuMi — Động Phủ (Join)', 'voiceChannelJoin');
    gb.errorHandlerWait('err_wait', { attachFallback: false });

    const srv = gb.cmp('dpj_srv', '{server_id}', SUMI_GUILD_ID, 'equal_to', {}, { x: 0, y: 200 });
    gb.link('root', srv.condId);

    const bot = gb.cmp('dpj_bot', '{isBot}', 'true', 'equal_to', { ignoreCase: true }, { x: -180, y: 380 });
    gb.link(srv.yes, bot.condId);

    const chan = gb.cmp('dpj_chan', '{VoiceState.channelId}', exactRegex, 'matches_pattern', {}, { x: 0, y: 560 });
    gb.link(bot.no, chan.condId);

    const vApi = apiAction(
      gb,
      'dpj_api',
      'dpj_res',
      'POST',
      `${BACKEND_BASE}/api/dongphu/voice-event?bg=1`,
      JSON.stringify({
        userId: '{event_user_id}',
        username: '{event_user_display_name}',
        roleIds: '{user_role_ids[{event_user_id}]},{user_role_ids}',
        isBot: '{isBot}',
        action: 'join',
        channelId: '{VoiceState.channelId}',
      }),
      { x: -180, y: 740 },
    );
    gb.link(chan.yes, vApi);

    attachVoiceKickAndDmTail(gb, 'dpj', vApi, 'dpj_res', '{event_user_id}', -180, 920);

    return {
      name: 'SuMi — Động Phủ (Join)',
      kind: 'event',
      event_type: 'voiceChannelJoin',
      groupId: GA_GROUP_ID,
      enabled: true,
      elements: gb.elements(),
    };
  };

  // 2. SuMi — Động Phủ (Leave) (`voiceChannelLeave`)
  const buildLeaveEvent = () => {
    const gb = new GraphBuilder();
    gb.rootEvent('SuMi — Động Phủ (Leave)', 'voiceChannelLeave');
    gb.errorHandlerWait('err_wait', { attachFallback: false });

    const srv = gb.cmp('dpl_srv', '{server_id}', SUMI_GUILD_ID, 'equal_to', {}, { x: 0, y: 200 });
    gb.link('root', srv.condId);

    const bot = gb.cmp('dpl_bot', '{isBot}', 'true', 'equal_to', { ignoreCase: true }, { x: -180, y: 380 });
    gb.link(srv.yes, bot.condId);

    const chan = gb.cmp('dpl_chan', '{VoiceState.channelId}', exactRegex, 'matches_pattern', {}, { x: 0, y: 560 });
    gb.link(bot.no, chan.condId);

    const vApi = apiAction(
      gb,
      'dpl_api',
      'dpl_res',
      'POST',
      `${BACKEND_BASE}/api/dongphu/voice-event?bg=1`,
      JSON.stringify({
        userId: '{event_user_id}',
        username: '{event_user_display_name}',
        isBot: '{isBot}',
        action: 'leave',
        oldChannelId: '{VoiceState.channelId}',
      }),
      { x: -180, y: 740 },
    );
    gb.link(chan.yes, vApi);

    return {
      name: 'SuMi — Động Phủ (Leave)',
      kind: 'event',
      event_type: 'voiceChannelLeave',
      groupId: GA_GROUP_ID,
      enabled: true,
      elements: gb.elements(),
    };
  };

  // 3. SuMi — Động Phủ (Switch) (`voiceChannelSwitch`)
  const buildSwitchEvent = () => {
    const gb = new GraphBuilder();
    gb.rootEvent('SuMi — Động Phủ (Switch)', 'voiceChannelSwitch');
    gb.errorHandlerWait('err_wait', { attachFallback: false });

    const srv = gb.cmp('dps_srv', '{server_id}', SUMI_GUILD_ID, 'equal_to', {}, { x: 0, y: 200 });
    gb.link('root', srv.condId);

    const bot = gb.cmp('dps_bot', '{isBot}', 'true', 'equal_to', { ignoreCase: true }, { x: -180, y: 380 });
    gb.link(srv.yes, bot.condId);

    const chan = gb.cmp(
      'dps_chan',
      '{OldVoiceState.channelId}|{NewVoiceState.channelId}|{VoiceState.channelId}',
      switchPipeRegex,
      'matches_pattern',
      {},
      { x: 0, y: 560 },
    );
    gb.link(bot.no, chan.condId);

    const vApi = apiAction(
      gb,
      'dps_api',
      'dps_res',
      'POST',
      `${BACKEND_BASE}/api/dongphu/voice-event?bg=1`,
      JSON.stringify({
        userId: '{event_user_id}',
        username: '{event_user_display_name}',
        roleIds: '{user_role_ids[{event_user_id}]},{user_role_ids}',
        isBot: '{isBot}',
        action: 'switch',
        newChannelId: '{NewVoiceState.channelId}',
        oldChannelId: '{OldVoiceState.channelId}',
      }),
      { x: -180, y: 740 },
    );
    gb.link(chan.yes, vApi);

    attachVoiceKickAndDmTail(gb, 'dps', vApi, 'dps_res', '{event_user_id}', -180, 920);

    return {
      name: 'SuMi — Động Phủ (Switch)',
      kind: 'event',
      event_type: 'voiceChannelSwitch',
      groupId: GA_GROUP_ID,
      enabled: true,
      elements: gb.elements(),
    };
  };

  // 4. SuMi — Động Phủ (Overflow Tick 2m) (`timedEvent`, `timer_id: "sumidongphuoverflow2m"`, `guild_id: "1026096141273661450"`)
  const buildOverflowTickEvent = () => {
    const gb = new GraphBuilder();
    gb.rootEvent('SuMi — Động Phủ (Overflow Tick 2m)', 'timedEvent', {
      timer_id: DONG_PHU_OVERFLOW_TIMER_ID,
      guild_id: SUMI_GUILD_ID,
    });
    gb.errorHandlerWait('err_wait', { attachFallback: false });

    const gateApi = apiAction(
      gb,
      'dpt_gate_api',
      'dpt_gate_res',
      'POST',
      `${BACKEND_BASE}/api/dongphu/tick?bg=1`,
      JSON.stringify({ limit: 1 }),
      { x: 0, y: 200 },
    );
    gb.link('root', gateApi);

    const gateHas = gb.cmp(
      'dpt_gate_has',
      '{dpt_gate_res.response.has_task}',
      'true',
      'equal_to',
      { ignoreCase: true },
      { x: 0, y: 380 },
    );
    gb.link(gateApi, gateHas.condId);

    const loop = gb.loopCount('dpt_loop', '8', { x: -180, y: 560, timeout: '1000' });
    gb.link(gateHas.yes, loop.loopId);

    const wait2s = waitSec(gb, 'dpt_wait_2s', '2', { x: 40, y: 740 });
    const pollApi = apiAction(
      gb,
      'dpt_poll_api',
      'dpt_cur_res',
      'POST',
      `${BACKEND_BASE}/api/dongphu/tick?bg=1`,
      JSON.stringify({ limit: 1 }),
      { x: 40, y: 900 },
    );
    gb.chain([loop.actsId, wait2s, pollApi]);

    const curHas = gb.cmp(
      'dpt_cur_has',
      '{dpt_cur_res.response.has_task}',
      'true',
      'equal_to',
      { ignoreCase: true },
      { x: 40, y: 1080 },
    );
    gb.link(pollApi, curHas.condId);

    const brk = gb.act('dpt_break', 'break_loop', { success_handles: false }, { x: 260, y: 1260 });
    gb.link(curHas.no, brk);

    const targetUid = '{dpt_cur_res.response.first_task.user_id}';
    const vsApi = apiAction(
      gb,
      'dpt_vs_api',
      'dpt_vs_res',
      'GET',
      `https://discord.com/api/v10/guilds/${SUMI_GUILD_ID}/voice-states/${targetUid}`,
      '',
      { x: -180, y: 1260 },
      {
        headers: [{ key: 'Authorization', value: 'Bot {TOKEN_SECRET}' }],
        failOnError: false,
      },
    );
    const recApi = apiAction(
      gb,
      'dpt_rec_api',
      'dpt_rec_res',
      'POST',
      `${BACKEND_BASE}/api/dongphu/reconcile?bg=1`,
      JSON.stringify({
        userId: targetUid,
        actualChannelId: '{dpt_vs_res.response.channel_id}',
        voiceStatus: '{dpt_vs_res.status}',
      }),
      { x: -180, y: 1420 },
    );
    gb.chain([curHas.yes, vsApi, recApi]);

    attachVoiceKickAndDmTail(gb, 'dpt', recApi, 'dpt_rec_res', targetUid, -180, 1600);

    return {
      name: 'SuMi — Động Phủ (Overflow Tick 2m)',
      kind: 'event',
      event_type: 'timedEvent',
      groupId: GA_GROUP_ID,
      enabled: true,
      elements: gb.elements(),
    };
  };

  return [
    buildJoinEvent(),
    buildLeaveEvent(),
    buildSwitchEvent(),
    buildOverflowTickEvent(),
  ];
}

// ============================================================================
// 6. Unified Release Plan, Hardened CDP `--apply` Runner & Post-Save Audit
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

export function assertValidLiveDongPhuChannelIds(channelIds) {
  if (!Array.isArray(channelIds) || channelIds.length !== 8) {
    throw new Error(
      `--apply requires exactly 8 provisioned Động Phủ Discord Voice Channel IDs (--channels); got ${Array.isArray(channelIds) ? channelIds.length : typeof channelIds}.`,
    );
  }
  const placeholderSet = new Set(DEFAULT_PLACEHOLDER_CHANNEL_IDS);
  const seen = new Set();
  for (let i = 0; i < channelIds.length; i += 1) {
    const id = String(channelIds[i] || '').trim();
    if (!/^\d{17,20}$/.test(id)) {
      throw new Error(`Invalid Discord channel Snowflake at index ${i}: "${id}"`);
    }
    if (placeholderSet.has(id)) {
      throw new Error(
        `Refusing --apply with placeholder Động Phủ channel ID "${id}" (DEFAULT_PLACEHOLDER_CHANNEL_IDS). Provision real Discord channels first and pass --channels <rooms.json>.`,
      );
    }
    if (seen.has(id)) {
      throw new Error(`Duplicate Động Phủ channel Snowflake "${id}" in --channels.`);
    }
    seen.add(id);
  }
  return channelIds.map((id) => String(id).trim());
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

export function findStalePreV26AckRefsInInventory(inventory) {
  const findings = [];
  for (const kind of ['slash', 'custom', 'event']) {
    for (const item of inventory?.[kind] || []) {
      const decomp = decompressBotGhostTree(item);
      if (!Array.isArray(decomp)) continue;
      for (const el of decomp) {
        const json = JSON.stringify(el);
        for (const re of STALE_PRE_V26_ACK_PATTERNS) {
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

/**
 * Builds the unified Ver 2.6 BotGhost release deployment plan from a live or offline inventory:
 *   - Rebuilds `/updates` (20 versions `2.6..1.1`, `+2.000 LT`, preserves `upds_btn_wiki_0`).
 *   - Creates/rebuilds `/dongphu` and `/thutrieu`.
 *   - Chains `patchCommandV25ToV26AckLabels` + `patchShopCommandWithPotionsTab` onto `/shop` as ONE unified item.
 *   - Sweeps all remaining `v2.5 -> v2.6` Ack-Gate slash commands.
 *   - Builds & resolves `node_options` for the 4 Phương Án 2 Custom Events (incl. `timer_id: sumidongphuoverflow2m`).
 */
export function buildV26ReleasePlanFromInventory(
  inventory,
  channelIds = DEFAULT_PLACEHOLDER_CHANNEL_IDS,
) {
  const safeInv = inventory || { slash: [], event: [], custom: [] };

  const updatesRaw = buildUpdatesV22Command();
  const dongphuRaw = buildDongPhuV26Command();
  const thutrieuRaw = buildThuTrieuV26Command();

  const updatesEls = resolveNodeOptionsFromInventory(updatesRaw.elements, safeInv);
  const dongphuEls = resolveNodeOptionsFromInventory(dongphuRaw.elements, safeInv);
  const thutrieuEls = resolveNodeOptionsFromInventory(thutrieuRaw.elements, safeInv);

  const updsVerified = assertStrictBotGhostGraph(updatesEls, '/updates (v2.6)');
  const dpVerified = assertStrictBotGhostGraph(dongphuEls, '/dongphu');
  const ttVerified = assertStrictBotGhostGraph(thutrieuEls, '/thutrieu');

  const existingUpdates = (safeInv.slash || []).find((c) => c?.name === 'updates');
  const existingDongPhu = (safeInv.slash || []).find((c) => c?.name === 'dongphu');
  const existingThuTrieu = (safeInv.slash || []).find((c) => c?.name === 'thutrieu');

  const slashQueue = [
    {
      kind: 'slash',
      name: 'updates',
      groupId: existingUpdates?.groupId || updatesRaw.groupId || GA_GROUP_ID,
      elements: updatesEls,
      allowCreate: false,
      strictSymbols: true,
      compressedKb: Number((updsVerified.comp.length / 1024).toFixed(2)),
      reason: 'rebuild-updates-v2.6-20vers',
    },
    {
      kind: 'slash',
      name: 'dongphu',
      groupId: existingDongPhu?.groupId || dongphuRaw.groupId || PROFILE_GROUP_ID,
      elements: dongphuEls,
      allowCreate: true,
      strictSymbols: true,
      compressedKb: Number((dpVerified.comp.length / 1024).toFixed(2)),
      reason: existingDongPhu ? 'rebuild-dongphu-v2.6' : 'create-dongphu-v2.6',
    },
    {
      kind: 'slash',
      name: 'thutrieu',
      groupId: existingThuTrieu?.groupId || thutrieuRaw.groupId || PROFILE_GROUP_ID,
      elements: thutrieuEls,
      allowCreate: true,
      strictSymbols: true,
      compressedKb: Number((ttVerified.comp.length / 1024).toFixed(2)),
      reason: existingThuTrieu ? 'rebuild-thutrieu-v2.6' : 'create-thutrieu-v2.6',
    },
  ];

  const rebuiltSet = new Set(['updates', 'dongphu', 'thutrieu']);
  let sweptCommandsCount = 0;
  let sweptStringsCount = 0;
  let shopBeforeElements = 0;
  let shopAfterElements = 0;
  let foundShop = false;

  for (const cmd of safeInv.slash || []) {
    if (!cmd || rebuiltSet.has(cmd.name)) continue;
    const rawEls = decompressBotGhostTree(cmd);
    if (!Array.isArray(rawEls)) continue;

    const ackSwept = patchCommandV25ToV26AckLabels(rawEls);
    let currentEls = ackSwept.elements;
    const reasons = [];

    if (ackSwept.patchedStrings > 0) {
      sweptCommandsCount += 1;
      sweptStringsCount += ackSwept.patchedStrings;
      reasons.push('ack-gate-v2.6');
    }

    if (cmd.name === 'shop') {
      foundShop = true;
      shopBeforeElements = rawEls.length;
      currentEls = patchShopCommandWithPotionsTab(currentEls);
      shopAfterElements = currentEls.length;
      reasons.push('shop-tab8-potions-v2.6');

      // Verify idempotency of both chained transforms on /shop
      const secondAck = patchCommandV25ToV26AckLabels(currentEls);
      if (secondAck.patchedStrings !== 0) {
        throw new Error('Non-idempotent Ack sweep after /shop potions patch');
      }
      const secondShop = patchShopCommandWithPotionsTab(currentEls);
      if (secondShop.length !== currentEls.length) {
        throw new Error('Non-idempotent /shop Tab 8 potions patch');
      }
      assertStrictValidElements(currentEls, '/shop (v2.6 chained)', { strictSymbols: true });
    } else {
      if (reasons.length === 0) continue;
      if (cmd.name === 'cauca' && currentEls.length !== rawEls.length) {
        throw new Error(
          `/cauca element count changed (${rawEls.length} -> ${currentEls.length}); must remain 242 untouched`,
        );
      }
      const secondAck = patchCommandV25ToV26AckLabels(currentEls);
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
      strictSymbols: cmd.name === 'shop',
      patchedStrings: ackSwept.patchedStrings,
      reason: reasons.join('+'),
    });
  }

  if (!foundShop) {
    throw new Error('Inventory is missing /shop slash command');
  }

  const rawEvents = buildDongPhuV26CustomEvents(channelIds);
  const eventQueue = [];
  const eventSummaries = [];

  for (const ev of rawEvents) {
    const resolvedEvEls = resolveNodeOptionsFromInventory(ev.elements, safeInv);
    const evVerified = assertStrictBotGhostGraph(resolvedEvEls, ev.name);
    assertStrictValidElements(resolvedEvEls, ev.name, { strictSymbols: true });
    const existingEv = (safeInv.event || []).find((x) => x?.name === ev.name);

    eventQueue.push({
      kind: 'event',
      name: ev.name,
      event_type: ev.event_type,
      groupId: existingEv?.groupId || ev.groupId || GA_GROUP_ID,
      elements: resolvedEvEls,
      allowCreate: true,
      strictSymbols: true,
      timedEventSpec:
        ev.event_type === 'timedEvent' ? DONG_PHU_OVERFLOW_TIMED_EVENT_SPEC : null,
      reason: existingEv ? 'update-dongphu-event-v2.6' : 'create-dongphu-event-v2.6',
    });

    eventSummaries.push({
      name: ev.name,
      event_type: ev.event_type,
      elements: evVerified.els.length,
      compressed_kb: Number((evVerified.comp.length / 1024).toFixed(2)),
    });
  }

  return {
    slashQueue,
    eventQueue,
    timedEventSpec: DONG_PHU_OVERFLOW_TIMED_EVENT_SPEC,
    stats: {
      newSlashCommands: [
        {
          name: '/dongphu',
          elements: dpVerified.els.length,
          compressed_kb: Number((dpVerified.comp.length / 1024).toFixed(2)),
        },
        {
          name: '/thutrieu',
          elements: ttVerified.els.length,
          compressed_kb: Number((ttVerified.comp.length / 1024).toFixed(2)),
        },
      ],
      rebuiltUpdates: {
        name: '/updates',
        versions: 20,
        latest: '2.6',
        ack_reward: '+2.000 LT',
        elements: updsVerified.els.length,
      },
      patchedShop: {
        name: '/shop',
        before_elements: shopBeforeElements,
        after_elements: shopAfterElements,
        potions_options: SHOP_POTIONS.length,
      },
      ackSweep: {
        commands_swept: sweptCommandsCount,
        strings_updated: sweptStringsCount,
      },
      customEvents: eventSummaries,
    },
  };
}

export function runOfflineDryRunValidation(channelIds = DEFAULT_PLACEHOLDER_CHANNEL_IDS) {
  const { path: backupPath, inventory } = loadOfflineInventorySnapshot();
  const plan = buildV26ReleasePlanFromInventory(inventory, channelIds);

  return {
    ok: true,
    mode: 'offline-dry-run',
    backup_source: backupPath,
    total_slash_to_deploy: plan.slashQueue.length,
    total_events_to_deploy: plan.eventQueue.length,
    new_slash_commands: plan.stats.newSlashCommands,
    rebuilt_updates: plan.stats.rebuiltUpdates,
    patched_shop: plan.stats.patchedShop,
    ack_sweep_v25_to_v26: plan.stats.ackSweep,
    custom_events_phuong_an_2: plan.stats.customEvents,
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
  let tabs = await getCdpTabs(4000);
  if (!Array.isArray(tabs)) {
    throw new Error('Edge CDP 127.0.0.1:9222 is offline');
  }
  let bg = tabs.find((t) => t?.type === 'page' && String(t?.url || '').includes('botghost.com'));
  if (!bg) {
    const targetUrl = 'https://dashboard.botghost.com/dashboard/customcommands';
    await fetch(`http://127.0.0.1:9222/json/new?${encodeURIComponent(targetUrl)}`, {
      method: 'PUT',
      signal: AbortSignal.timeout(10000),
    });
    for (let i = 0; i < 20; i += 1) {
      await new Promise((r) => setTimeout(r, 1000));
      tabs = await getCdpTabs(4000);
      bg = (tabs || []).find(
        (t) => t?.type === 'page' && String(t?.url || '').includes('botghost.com'),
      );
      if (bg) break;
    }
  }
  if (!bg) {
    throw new Error('Could not find or open BotGhost tab on Edge CDP 127.0.0.1:9222');
  }

  // Wake minimized Edge window & Sleeping Tabs so Blink macrotask queue & cb.save() fetch run unthrottled
  try {
    const { default: WebSocket } = await import('ws');
    const cdpOneShot = (wsUrl, calls) =>
      new Promise((resolve) => {
        if (!wsUrl) return resolve();
        const ws = new WebSocket(wsUrl);
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          try {
            ws.close();
          } catch {}
          resolve();
        };
        const timer = setTimeout(finish, 4000);
        ws.on('error', () => {
          clearTimeout(timer);
          finish();
        });
        ws.on('open', async () => {
          try {
            let nextId = 1;
            const send = (method, params = {}) =>
              new Promise((res) => {
                const id = nextId++;
                const t = setTimeout(() => {
                  ws.off('message', onMsg);
                  res(null);
                }, 1500);
                const onMsg = (raw) => {
                  try {
                    const m = JSON.parse(raw.toString());
                    if (m.id !== id) return;
                    clearTimeout(t);
                    ws.off('message', onMsg);
                    res(m.result || null);
                  } catch {}
                };
                ws.on('message', onMsg);
                ws.send(JSON.stringify({ id, method, params }));
              });
            await calls(send);
          } catch {}
          clearTimeout(timer);
          finish();
        });
      });

    const verRes = await fetch('http://127.0.0.1:9222/json/version', {
      signal: AbortSignal.timeout(3000),
    }).catch(() => null);
    const ver = verRes && verRes.ok ? await verRes.json().catch(() => null) : null;
    if (ver?.webSocketDebuggerUrl && bg.id) {
      await cdpOneShot(ver.webSocketDebuggerUrl, async (send) => {
        const win = await send('Browser.getWindowForTarget', { targetId: bg.id });
        if (win?.windowId && win?.bounds?.windowState === 'minimized') {
          await send('Browser.setWindowBounds', {
            windowId: win.windowId,
            bounds: { windowState: 'normal' },
          });
        }
      });
    }
    if (bg.webSocketDebuggerUrl) {
      await cdpOneShot(bg.webSocketDebuggerUrl, async (send) => {
        await send('Page.bringToFront');
        await send('Emulation.setFocusEmulationEnabled', { enabled: true });
        await send('Page.setWebLifecycleState', { state: 'active' });
      });
    }
  } catch {
    // Non-fatal wake-up guard
  }

  return bg;
}

export async function ensureBuilderMounted20s() {
  await ensureBotGhostTabOpen();
  const probeExpr = `(() => {
    const rootEl = document.getElementById('root') || document.body;
    const rk = rootEl && Object.keys(rootEl).find(k => k.startsWith('__reactContainer') || k.startsWith('__reactFiber'));
    if (!rk) return { hasStore: false, hasCb: false, hasBot: false, url: location.href };
    const q = [rootEl[rk]], seen = new Set();
    let store = null, cb = null;
    while (q.length) {
      const n = q.shift();
      if (!n || seen.has(n)) continue;
      seen.add(n);
      if (!store && (n.memoizedProps?.store?.getState || n.stateNode?.getState)) store = n.memoizedProps?.store || n.stateNode;
      if (!cb && n.stateNode && typeof n.stateNode.validateSave === 'function' && typeof n.stateNode.buildCommand === 'function') cb = n.stateNode;
      if (store && cb) break;
      if (n.child) q.push(n.child);
      if (n.sibling) q.push(n.sibling);
    }
    const hasBot = Boolean(store?.getState?.()?.data?.bot?.id);
    return { hasStore: !!store, hasCb: !!cb, hasBot, url: location.href };
  })()`;

  let check = null;
  for (let i = 0; i < 25; i += 1) {
    check = await cdpEval(probeExpr, CDP_TIMEOUT_MS).catch(() => null);
    if (check?.hasStore && check?.hasBot) break;
    await new Promise((r) => setTimeout(r, 1000));
  }
  if (!check?.hasStore || !check?.hasBot) {
    throw new Error(
      `BotGhost Redux store failed to hydrate (may require login): ${JSON.stringify(check)}`,
    );
  }
  if (check.hasCb) return check;

  await cdpEval(
    `(async () => {
      if (!location.pathname.includes('/dashboard/customcommands')) {
        window.history.pushState({}, '', '/dashboard/customcommands');
        window.dispatchEvent(new PopStateEvent('popstate'));
        await new Promise(r => setTimeout(r, 1500));
      }
      for (let i = 0; i < 20; i++) {
        const openBtn = [...document.querySelectorAll('button')].find(b => /Open builder|Start building|Build a new command|New Command/i.test(b.innerText || ''));
        if (openBtn) {
          openBtn.click();
          return true;
        }
        if (i === 2 || i === 6 || i === 10) {
          const card = [...document.querySelectorAll('h3, h4, [role="button"], .cursor-pointer')].find(el => new RegExp('^/?(updates|exchange|roles|shop|use|wiki|profile)$', 'i').test((el.innerText || '').trim()));
          if (card) card.click();
        }
        await new Promise(r => setTimeout(r, 400));
      }
      return false;
    })()`,
    CDP_TIMEOUT_MS,
  );

  for (let i = 0; i < 12; i += 1) {
    await new Promise((r) => setTimeout(r, 500));
    const after = await cdpEval(probeExpr, CDP_TIMEOUT_MS);
    if (after?.hasStore && after?.hasCb) return after;
  }
  const finalCheck = await cdpEval(probeExpr, CDP_TIMEOUT_MS);
  throw new Error(`CommandBuilder not mounted on BotGhost tab: ${JSON.stringify(finalCheck)}`);
}

export async function scanBotGhostInventory() {
  const raw = await cdpEval(
    `(() => {
      const rootEl = document.getElementById('root') || document.body;
      const rk = Object.keys(rootEl).find(k => k.startsWith('__reactContainer') || k.startsWith('__reactFiber'));
      if (!rk) throw new Error('React root container not found on BotGhost tab');
      const q = [rootEl[rk]], seen = new Set();
      let store = null;
      while (q.length) {
        const n = q.shift();
        if (!n || seen.has(n)) continue;
        seen.add(n);
        if (n.memoizedProps?.store?.getState || n.stateNode?.getState) {
          store = n.memoizedProps?.store || n.stateNode;
          break;
        }
        if (n.child) q.push(n.child);
        if (n.sibling) q.push(n.sibling);
      }
      if (!store) throw new Error('BotGhost Redux store not found');
      const bot = store.getState().data.bot;
      const normalizeList = (container, kind) => {
        if (!container) return [];
        const entries = Array.isArray(container)
          ? container.map((item, idx) => [idx, item])
          : Object.entries(container).map(([k, item]) => [Number.isNaN(Number(k)) ? k : Number(k), item]);
        return entries
          .filter(([, item]) => item && typeof item === 'object' && item.compressed_tree)
          .map(([index, item]) => ({
            kind,
            index,
            id: item.id || null,
            int_id: item.int_id || null,
            name: item.name || item.title || String(index),
            groupId: item.groupId || null,
            enabled: item.enabled !== false,
            compressed_tree: item.compressed_tree,
          }));
      };
      const timedEvents = Array.isArray(bot.commands?.timed_events?.events)
        ? bot.commands.timed_events.events
        : [];
      return JSON.stringify({
        exportedAt: new Date().toISOString(),
        botId: bot.id || null,
        botName: bot.name || null,
        last_save: bot.last_save || null,
        slash: normalizeList(bot.commands?.slash?.commands, 'slash'),
        custom: normalizeList(bot.commands?.custom_commands?.commands, 'custom'),
        event: normalizeList(bot.commands?.custom_events?.events, 'event'),
        timed_events: timedEvents,
      });
    })()`,
    CDP_TIMEOUT_MS,
  );

  return JSON.parse(raw);
}

async function syncTimedEventViaCDP(timedEventSpec) {
  const payloadJson = JSON.stringify(timedEventSpec);
  const browserFn = (specStr) => {
    const spec = JSON.parse(specStr);
    const rootEl = document.getElementById('root') || document.body;
    const rk = Object.keys(rootEl).find(
      (k) => k.startsWith('__reactContainer') || k.startsWith('__reactFiber'),
    );
    if (!rk) return { ok: false, error: 'No react root' };
    const q = [rootEl[rk]];
    const seen = new Set();
    let store = null;
    let cb = null;
    while (q.length) {
      const n = q.shift();
      if (!n || seen.has(n)) continue;
      seen.add(n);
      if (!store && (n.memoizedProps?.store?.getState || n.stateNode?.getState)) {
        store = n.memoizedProps?.store || n.stateNode;
      }
      if (
        !cb &&
        n.stateNode &&
        typeof n.stateNode.validateSave === 'function' &&
        typeof n.stateNode.buildCommand === 'function'
      ) {
        cb = n.stateNode;
      }
      if (store && cb) break;
      if (n.child) q.push(n.child);
      if (n.sibling) q.push(n.sibling);
    }
    if (!store) return { ok: false, error: 'Missing Redux store' };

    const curMod = store.getState().data?.bot?.commands?.timed_events || {
      timezone: 'Asia/Ho_Chi_Minh',
      timezone_default: false,
      events: [],
    };
    const nextEvents = Array.isArray(curMod.events) ? [...curMod.events] : [];
    const idx = nextEvents.findIndex((e) => e && e.id === spec.id);
    if (idx >= 0) nextEvents[idx] = { ...nextEvents[idx], ...spec };
    else nextEvents.push(spec);

    const nextMod = { ...curMod, events: nextEvents };
    if (cb?.props?.setBotModule) {
      cb.props.setBotModule({ module: 'timed_events', module_data: nextMod });
    } else {
      store.dispatch({
        type: 'SET_BOT_MODULE',
        payload: { module: 'timed_events', module_data: nextMod },
      });
    }
    const verify = (store.getState().data?.bot?.commands?.timed_events?.events || []).some(
      (e) => e && e.id === spec.id,
    );
    return { ok: verify, id: spec.id, totalTimedEvents: nextEvents.length };
  };

  const expr = `(${browserFn.toString()})(${JSON.stringify(payloadJson)})`;
  const res = await cdpEval(expr, CDP_TIMEOUT_MS);
  if (!res?.ok) {
    throw new Error(`Failed to register timed_events schedule in Redux: ${JSON.stringify(res)}`);
  }
  return res;
}

export async function deployItemViaHardenedCDP({
  kind = 'slash',
  groupId = GA_GROUP_ID,
  name,
  elements,
  allowCreate = false,
  strictSymbols = false,
  timedEventSpec = null,
}) {
  const payloadJson = JSON.stringify({
    kind,
    name,
    groupId,
    elements,
    allowCreate,
    timedEventSpec,
  });

  const browserFn = async (jsonStr) => {
    const cfg = JSON.parse(jsonStr);
    const rootEl = document.getElementById('root') || document.body;
    const rk = Object.keys(rootEl).find(
      (k) => k.startsWith('__reactContainer') || k.startsWith('__reactFiber'),
    );
    if (!rk) return { ok: false, error: 'No react root' };
    const q = [rootEl[rk]];
    const seen = new Set();
    let store = null;
    let cb = null;
    while (q.length) {
      const n = q.shift();
      if (!n || seen.has(n)) continue;
      seen.add(n);
      if (!store && (n.memoizedProps?.store?.getState || n.stateNode?.getState)) {
        store = n.memoizedProps?.store || n.stateNode;
      }
      if (
        !cb &&
        n.stateNode &&
        typeof n.stateNode.validateSave === 'function' &&
        typeof n.stateNode.buildCommand === 'function'
      ) {
        cb = n.stateNode;
      }
      if (store && cb) break;
      if (n.child) q.push(n.child);
      if (n.sibling) q.push(n.sibling);
    }
    if (!store || !cb) return { ok: false, error: 'Missing store or CommandBuilder' };

    if (cfg.timedEventSpec) {
      const curMod = store.getState().data?.bot?.commands?.timed_events || {
        timezone: 'Asia/Ho_Chi_Minh',
        timezone_default: false,
        events: [],
      };
      const nextEvents = Array.isArray(curMod.events) ? [...curMod.events] : [];
      const tIdx = nextEvents.findIndex((e) => e && e.id === cfg.timedEventSpec.id);
      if (tIdx >= 0) nextEvents[tIdx] = { ...nextEvents[tIdx], ...cfg.timedEventSpec };
      else nextEvents.push(cfg.timedEventSpec);
      const nextMod = { ...curMod, events: nextEvents };
      if (cb.props?.setBotModule) {
        cb.props.setBotModule({ module: 'timed_events', module_data: nextMod });
      } else {
        store.dispatch({
          type: 'SET_BOT_MODULE',
          payload: { module: 'timed_events', module_data: nextMod },
        });
      }
    }

    const isEvent = cfg.kind === 'event';
    const listInit = isEvent
      ? store.getState().data.bot.commands.custom_events?.events || []
      : store.getState().data.bot.commands.slash?.commands || [];

    let targetIdx = null;
    if (Array.isArray(listInit)) {
      const found = listInit.findIndex((x) => x && x.name === cfg.name);
      targetIdx = found >= 0 ? found : null;
    } else if (listInit && typeof listInit === 'object') {
      const foundEntry = Object.entries(listInit).find(([, x]) => x && x.name === cfg.name);
      if (foundEntry) {
        const [k] = foundEntry;
        targetIdx = Number.isNaN(Number(k)) ? k : Number(k);
      }
    }
    if (targetIdx === null && !cfg.allowCreate) {
      return { ok: false, error: `${cfg.kind} "${cfg.name}" not found in Redux` };
    }

    cb.props.setBuilderMode(
      isEvent
        ? {
            mode: 'event',
            components: { Guild: true, Channel: true, User: true, Member: true, Message: true },
          }
        : {
            mode: 'command',
            components: { Guild: true, Channel: true, User: true, Member: true, Interaction: true },
          },
    );
    cb.props.setBuilderIndex(targetIdx);
    store.dispatch({ type: 'SET_GROUP_ID', payload: cfg.groupId ?? null });
    cb.props.setSelected(null);
    cb.props.setElements(cfg.elements);
    await new Promise((r) => setTimeout(r, 340));

    const firstTestNode = cfg.elements.find((e) => e.type === 'action' || e.type === 'condition');
    if (firstTestNode) {
      cb.props.setSelected(String(firstTestNode.id));
      await new Promise((r) => setTimeout(r, 70));
      cb.props.setSelected(null);
      await new Promise((r) => setTimeout(r, 70));
    }

    const probBtn = [...document.querySelectorAll('button')].find((b) =>
      /Problems|No problems/i.test(b.innerText || ''),
    );
    const probText = probBtn ? probBtn.innerText.trim().replace(/\s+/g, ' ') : null;
    const canSave = cb.validateSave();
    if (!canSave || !probText || !/No problems/i.test(probText) || /Problems\s+[1-9]/.test(probText)) {
      return { ok: false, blocked: true, canSave, probText };
    }

    const findSaveErrorToast = () => {
      const nodes = [
        ...document.querySelectorAll(
          '[role="alert"], [role="dialog"], .Toastify__toast, [class*="toast"], [class*="alert"], [class*="notification"]',
        ),
      ];
      for (const el of nodes) {
        const txt = (el.innerText || '').trim();
        if (
          /save\s*failed|failed\s*to\s*save|unauthorized|forbidden|permission\s*denied|error\s*saving|someone\s*saved\s*this\s*bot/i.test(
            txt,
          )
        ) {
          return txt.slice(0, 300);
        }
      }
      return null;
    };

    const beforeSave = store.getState().data.bot.last_save;
    const saveBtnRe = isEvent ? /^Save Event$/i : /^Save Command$/i;
    let saveBtn = null;
    for (let w = 0; w < 30; w += 1) {
      saveBtn = [...document.querySelectorAll('button')].find(
        (b) => saveBtnRe.test((b.innerText || '').trim()) && !b.disabled,
      );
      if (saveBtn) break;
      await new Promise((r) => setTimeout(r, 150));
    }
    if (saveBtn) {
      await new Promise((r) => setTimeout(r, 180));
      saveBtn.click();
    } else if (typeof cb.save === 'function') {
      await cb.save();
    } else {
      return { ok: false, error: 'Save button not found', canSave, probText };
    }

    for (let i = 0; i < 160; i += 1) {
      await new Promise((r) => setTimeout(r, 250));
      const errToast = findSaveErrorToast();
      if (errToast) {
        return { ok: false, saveFailed: true, toastText: errToast, name: cfg.name, probText, canSave };
      }
      const st = store.getState();
      if (st.data.bot.last_save !== beforeSave) {
        let saveRequired = st.builder.builderSaveRequired ?? st.builder.saveRequired ?? false;
        for (let settle = 0; settle < 8 && saveRequired !== false; settle += 1) {
          await new Promise((r) => setTimeout(r, 250));
          const stSettle = store.getState();
          saveRequired =
            stSettle.builder.builderSaveRequired ?? stSettle.builder.saveRequired ?? false;
        }
        const stDone = store.getState();
        const postList = isEvent
          ? stDone.data.bot.commands.custom_events?.events || []
          : stDone.data.bot.commands.slash?.commands || [];
        const saved = Array.isArray(postList)
          ? postList.find((x) => x && x.name === cfg.name)
          : Object.values(postList || {}).find((x) => x && x.name === cfg.name);
        if (!saved?.compressed_tree) {
          return { ok: false, error: 'Saved item missing compressed_tree' };
        }
        return {
          ok: (stDone.builder.builderSaveRequired ?? stDone.builder.saveRequired ?? false) === false,
          kind: cfg.kind,
          name: cfg.name,
          probText,
          canSave: cb.validateSave(),
          builderSaveRequired:
            stDone.builder.builderSaveRequired ?? stDone.builder.saveRequired ?? false,
          beforeSave,
          afterSave: stDone.data.bot.last_save,
          compressed_tree: saved.compressed_tree,
        };
      }
    }
    return { ok: false, timeout: true, probText, canSave };
  };

  const expr = `(${browserFn.toString()})(${JSON.stringify(payloadJson)})`;
  const res = await cdpEval(expr, CDP_SAVE_TIMEOUT_MS);
  if (!res?.ok) {
    throw new Error(`CDP deploy failed for ${kind}:${name}: ${JSON.stringify(res)}`);
  }
  if (
    res.canSave !== true ||
    res.builderSaveRequired !== false ||
    !/No problems/i.test(res.probText || '')
  ) {
    throw new Error(`UI post-save assertion failed for ${kind}:${name}: ${JSON.stringify(res)}`);
  }
  const decomp = JSON.parse(LZString.decompressFromBase64(res.compressed_tree) || 'null');
  assertStrictValidElements(decomp, `saved:${kind}:${name}`, { strictSymbols });
  return {
    ok: true,
    kind,
    name: res.name,
    probText: res.probText,
    canSave: res.canSave,
    builderSaveRequired: res.builderSaveRequired,
    beforeSave: res.beforeSave,
    afterSave: res.afterSave,
    decompressedCount: decomp.length,
  };
}

export function verifyPostSaveV26Inventory(postInv) {
  const staleRefs = findStalePreV26AckRefsInInventory(postInv);

  const getSlashDecomp = (cmdName) => {
    const item = (postInv?.slash || []).find((c) => c?.name === cmdName);
    return item ? decompressBotGhostTree(item) || [] : [];
  };
  const getEventDecomp = (evName) => {
    const item = (postInv?.event || []).find((e) => e?.name === evName);
    return item ? decompressBotGhostTree(item) || [] : [];
  };

  const updDecomp = getSlashDecomp('updates');
  const updatesHasWikiBtn = updDecomp.some((e) => e.id === 'upds_btn_wiki_0');
  const updVerSel = updDecomp.find((e) => e.id === 'sel_upds_ver');
  const updatesVersionChoices = updVerSel?.data?.data?.basic_options?.length || 0;
  const updatesLatestValue = updVerSel?.data?.data?.basic_options?.[0]?.value || null;

  const dpDecomp = getSlashDecomp('dongphu');
  const ttDecomp = getSlashDecomp('thutrieu');
  const shopDecomp = getSlashDecomp('shop');
  const shopPotionsSel = shopDecomp.find((e) => e.id === 'sel_shop_potions');
  const shopPotionsOptionCount = shopPotionsSel?.data?.data?.basic_options?.length || 0;

  const expectedEventNames = [
    'SuMi — Động Phủ (Join)',
    'SuMi — Động Phủ (Leave)',
    'SuMi — Động Phủ (Switch)',
    'SuMi — Động Phủ (Overflow Tick 2m)',
  ];
  let customEventsVerifiedCount = 0;
  for (const evName of expectedEventNames) {
    const evEls = getEventDecomp(evName);
    if (evEls.length > 0) {
      assertStrictValidElements(evEls, `post-audit:${evName}`, { strictSymbols: true });
      customEventsVerifiedCount += 1;
    }
  }

  const tickEls = getEventDecomp('SuMi — Động Phủ (Overflow Tick 2m)');
  const tickRoot = tickEls.find((e) => e.id === 'root');
  const tickRootTimerId = tickRoot?.data?.data?.timer_id || null;
  const overflowTimerRegistered =
    tickRootTimerId === DONG_PHU_OVERFLOW_TIMER_ID &&
    (postInv?.timed_events || []).some((t) => t && t.id === DONG_PHU_OVERFLOW_TIMER_ID);

  const summary = {
    stalePreV26AckCount: staleRefs.length,
    staleRefs,
    updatesHasWikiBtn,
    updatesVersionChoices,
    updatesLatestValue,
    dongphuElements: dpDecomp.length,
    thutrieuElements: ttDecomp.length,
    shopPotionsOptionCount,
    customEventsVerifiedCount,
    tickRootTimerId,
    overflowTimerRegistered,
  };

  if (
    staleRefs.length > 0 ||
    !updatesHasWikiBtn ||
    updatesVersionChoices !== 20 ||
    updatesLatestValue !== '2.6' ||
    dpDecomp.length < 30 ||
    ttDecomp.length < 40 ||
    shopPotionsOptionCount !== 9 ||
    customEventsVerifiedCount !== 4 ||
    !overflowTimerRegistered
  ) {
    throw new Error(`Post-save v2.6 verification failed: ${JSON.stringify(summary)}`);
  }

  return summary;
}

export async function executeV26ReleaseDeploy({
  apply = false,
  channelIds = undefined,
  channelsFilePath = '',
  defaultConfigPath = DEFAULT_TRACKED_DONG_PHU_CHANNELS_PATH,
  backupOutPath = DEFAULT_RELEASE_BACKUP_OUT_PATH,
  deps = {},
} = {}) {
  const effectiveChannelIds = resolveDeployDongPhuChannelIds({
    channelsFilePath,
    channelIds,
    defaultConfigPath,
  });

  if (!apply) {
    return runOfflineDryRunValidation(effectiveChannelIds);
  }

  const validChannelIds = assertValidLiveDongPhuChannelIds(effectiveChannelIds);

  const ensureBuilderMountedFn = deps.ensureBuilderMountedFn || ensureBuilderMounted20s;
  const scanInventoryFn = deps.scanInventoryFn || scanBotGhostInventory;
  const syncTimedEventFn = deps.syncTimedEventFn || syncTimedEventViaCDP;
  const deployItemFn = deps.deployItemFn || deployItemViaHardenedCDP;
  const writeBackupFn =
    deps.writeBackupFn ||
    ((filePath, invData) => {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, JSON.stringify(invData, null, 2), 'utf8');
    });

  await ensureBuilderMountedFn();
  const preInventory = await scanInventoryFn();
  writeBackupFn(backupOutPath, preInventory);

  const plan = buildV26ReleasePlanFromInventory(preInventory, validChannelIds);

  const savedSlash = [];
  for (let i = 0; i < plan.slashQueue.length; i += 1) {
    await ensureBuilderMountedFn();
    const item = plan.slashQueue[i];
    const res = await deployItemFn(item);
    if (!res?.ok) {
      throw new Error(`Failed saving slash /${item.name}: ${JSON.stringify(res)}`);
    }
    savedSlash.push(res);
  }

  await ensureBuilderMountedFn();
  await syncTimedEventFn(plan.timedEventSpec);

  const savedEvents = [];
  for (let i = 0; i < plan.eventQueue.length; i += 1) {
    await ensureBuilderMountedFn();
    const evItem = plan.eventQueue[i];
    const res = await deployItemFn(evItem);
    if (!res?.ok) {
      throw new Error(`Failed saving custom event "${evItem.name}": ${JSON.stringify(res)}`);
    }
    savedEvents.push(res);
  }

  const postInv = await scanInventoryFn();
  const audit = verifyPostSaveV26Inventory(postInv);

  return {
    ok: true,
    mode: 'live-cdp-apply',
    backup_saved_to: backupOutPath,
    saved_slash_count: savedSlash.length,
    saved_event_count: savedEvents.length,
    audit,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const isApply = args.includes('--apply');
  const chIdx = args.indexOf('--channels');
  const channelsFilePath = chIdx >= 0 && args[chIdx + 1] ? args[chIdx + 1] : '';

  const result = await executeV26ReleaseDeploy({
    apply: isApply,
    channelsFilePath,
  });

  if (isApply) {
    console.log('[deploy_v2_6_release_botghost] LIVE CDP --apply & POST-SAVE AUDIT PASSED:');
  } else {
    console.log('[deploy_v2_6_release_botghost] OFFLINE DRY-RUN VALIDATION PASSED:');
  }
  console.log(JSON.stringify(result, null, 2));
}

const isDirectCli =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectCli) {
  main().catch((err) => {
    console.error('[deploy_v2_6_release_botghost] FATAL:', err);
    process.exitCode = 1;
  });
}
