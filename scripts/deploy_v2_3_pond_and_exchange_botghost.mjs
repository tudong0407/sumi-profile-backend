/**
 * scripts/deploy_v2_3_pond_and_exchange_botghost.mjs
 *
 * Ver 2.3 Track 6 (Wave 5B) BotGhost Deployer & Offline Validator:
 *  1. /cauca: Ensures `cc_btn_web` stays absent, adds Row 4 `[Hồ Nuôi Cá (8 Ô)]` (`cc_btn_pond_hub`) ->
 *     `GET /api/fishing/pond/hub/{user_id}` -> dedicated `cc_pond_hub_msg` sub-hub (`image_url` = 1600x900 Pond Card)
 *     with Cho Ăn Hồ (3 feed select + modal), Thả Cá Giống (modal), Thu Hoạch Cá Con, Mở Khóa Ô,
 *     Xả Ô (modal), Bán Cá (/exchange fish shortcut + LT quick-sell), and Làm Mới Hồ (< 250 total elements).
 *  2. /exchange: Adds `'fish'` to `opt_hanh_dong` choices (`['list', 'buy', 'fish']`), adds `ex_mode_fish` branch
 *     + Row 2 `[Quầy Thu Mua Cá Nuôi]` (`ex_btn_fish_hub`) on `ex_l_edit` converging cleanly to shared
 *     `GET /api/exchange/fish/{user_id}` + `exf_gate` ack check -> `ex_fish_hub_msg` with
 *     `[Bán Hết Cá Nuôi -> LT]`, `[Đổi Cá -> Ngư Phù (120/ngày)]`, and `[Bán Lẻ Theo Loài]` (modal).
 *  3. /shop: Adds 3 fish pond feeds (`fish_feed_basic` 165 LT, `fish_feed_spirit` 475 LT, `fish_feed_mythic` 950 LT)
 *     idempotently into all 3 Consumables select menus (`sel_shop_cons`, `sel_shop_cons_2`, `sel_shop_cons_leaf`:
 *     17 -> 20/25 options) and updates `msg_shop_cons*` / `msg_shop_home*` / `sel_shop_cat*` counts & descriptions.
 *
 * Usage:
 *   node scripts/deploy_v2_3_pond_and_exchange_botghost.mjs --offline-dry-run
 *   node scripts/deploy_v2_3_pond_and_exchange_botghost.mjs --dry-run
 *   node scripts/deploy_v2_3_pond_and_exchange_botghost.mjs --apply
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import LZString from 'lz-string';
import {
  GA_GROUP_ID,
  AUTHOR_ONLY_WARN_MSG,
  UPDATE_GATE_BTN_LABEL_V22,
  UPDATE_GATE_DONE_TITLE_V22,
  cdpEval,
  validateGraph,
  validateRegexSafety,
} from './ga_builder_lib.mjs';

if (!globalThis.WebSocket) {
  globalThis.WebSocket = WebSocket;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

export const BACKEND_BASE = 'https://api.thodong.com';
export const DEFAULT_BACKUP_REL_PATH = 'tmp/botghost_v2_2B_pre_apply_backup.json';
export const PRE_APPLY_BACKUP_REL_PATH = 'tmp/botghost_v2_3_wave5b_pre_apply_backup.json';
const CDP_TIMEOUT_MS = 22000;
const CDP_PROBE_TIMEOUT_MS = 2500;
const CDP_SAVE_TIMEOUT_MS = 65000;
const UNICODE_EMOJI_RE = /(?:\p{Extended_Pictographic}|\uFE0F)/u;

const CUSTOM_EMOJIS_RAW = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'src/config/custom_emojis.json'), 'utf8'),
);

function getEmojiObj(key, fallbackKey = 'su_sparkle') {
  const entry = CUSTOM_EMOJIS_RAW[key] || CUSTOM_EMOJIS_RAW[fallbackKey];
  if (!entry?.id) return undefined;
  return {
    id: String(entry.id),
    name: String(entry.name || key),
    animated: Boolean(entry.animated),
  };
}

export const EMOJI_IDS = Object.freeze({
  fish_feed_basic: String(CUSTOM_EMOJIS_RAW.fish_feed_basic?.id || '1578802778699075646'),
  fish_feed_spirit: String(CUSTOM_EMOJIS_RAW.fish_feed_spirit?.id || '1578802791466405928'),
  fish_feed_mythic: String(CUSTOM_EMOJIS_RAW.fish_feed_mythic?.id || '1578802807912407070'),
  fish_token_ngu_phu: String(CUSTOM_EMOJIS_RAW.fish_token_ngu_phu?.id || '1578394482628624388'),
  su_linhthach: String(CUSTOM_EMOJIS_RAW.su_linhthach?.id || '1573411086739439656'),
  su_sparkle: String(CUSTOM_EMOJIS_RAW.su_sparkle?.id || '1573411649543737426'),
  ui_warn: String(CUSTOM_EMOJIS_RAW.ui_warn?.id || '1574471892511891537'),
  fish_p1_nguyet_anh_cam_ly: String(CUSTOM_EMOJIS_RAW.fish_p1_nguyet_anh_cam_ly?.id || '1578394527415271485'),
});

export const POND_FEED_SHOP_OPTIONS = Object.freeze([
  {
    value: 'fish_feed_basic',
    label: 'Cám Linh Thảo (165 LT)',
    description: 'Thức ăn Hồ Cá +24h/túi (Phàm/Linh 1.0x, Tiên 0.4x • max 200)',
    emoji_id: EMOJI_IDS.fish_feed_basic,
  },
  {
    value: 'fish_feed_spirit',
    label: 'Tiên Tảo Dưỡng Ngư (475 LT)',
    description: 'Thức ăn Hồ Cá +24h/túi (1.2x + 8% Ánh Kim tới bậc Tiên • max 200)',
    emoji_id: EMOJI_IDS.fish_feed_spirit,
  },
  {
    value: 'fish_feed_mythic',
    label: 'Hồng Mông Long Tủy Hoàn (950 LT)',
    description: 'Thức ăn Hồ Cá +24h/túi (Mọi bậc 1.4x + 18% Ánh Kim • max 200)',
    emoji_id: EMOJI_IDS.fish_feed_mythic,
  },
]);

const POND_FEED_EMBED_LINES = [
  `• <:fish_feed_basic:${EMOJI_IDS.fish_feed_basic}> **Cám Linh Thảo** — **165** <a:su_linhthach:${EMOJI_IDS.su_linhthach}> *(Thức ăn Hồ Cá +24h/túi: Phàm/Linh 1.0x • max 200)*`,
  `• <:fish_feed_spirit:${EMOJI_IDS.fish_feed_spirit}> **Tiên Tảo Dưỡng Ngư** — **475** <a:su_linhthach:${EMOJI_IDS.su_linhthach}> *(Thức ăn Hồ Cá +24h/túi: 1.2x + 8% Ánh Kim • max 200)*`,
  `• <:fish_feed_mythic:${EMOJI_IDS.fish_feed_mythic}> **Hồng Mông Long Tủy Hoàn** — **950** <a:su_linhthach:${EMOJI_IDS.su_linhthach}> *(Thức ăn Hồ Cá +24h/túi: mọi bậc 1.4x + 18% Ánh Kim • max 200)*`,
];

function cloneJson(val) {
  return JSON.parse(JSON.stringify(val));
}

function makeStepEdge(source, target, sourceHandle = 'components_source') {
  return {
    source,
    ...(sourceHandle ? { sourceHandle } : {}),
    target,
    type: 'step',
    animated: false,
    arrowHeadType: 'arrowclosed',
    id: `reactflow__edge-${source}${sourceHandle || ''}-${target}`,
  };
}

function makeCustomEdge(source, target) {
  return {
    source,
    target,
    sourceHandle: 'action',
    targetHandle: 'action',
    type: 'custom',
    animated: false,
    arrowHeadType: 'arrowclosed',
    id: `reactflow__edge-${source}action-${target}action`,
  };
}

function extractSampleNodeOptions(els) {
  const sampleApi = els.find((e) => e.type === 'action' && e.data?.data?.type === 'api_action');
  const sampleMsg = els.find((e) => e.type === 'action' && e.data?.data?.type === 'advanced_message' && !e.data.data.useComponentsV2);
  const sampleModal = els.find((e) => e.type === 'action' && e.data?.data?.type === 'modal');
  const sampleCmp = els.find((e) => e.type === 'condition' && e.data?.data?.condition_type === 'comparison');
  const sampleCmpChild = els.find((e) => e.type === 'conditionChild');
  const sampleBtn = els.find((e) => e.type === 'advMessageButton');
  const sampleSel = els.find((e) => e.type === 'advMessageSelectMenu');

  return {
    apiOpts: cloneJson(sampleApi?.data?.node_options || {
      title: 'Send an API Request',
      description: 'Send an API Request',
      isActionBlock: true,
    }),
    msgOpts: cloneJson(sampleMsg?.data?.node_options || {
      title: 'Send or Edit a Message',
      description: 'Send or edit a message with optional buttons and select menus.',
      value: 'advanced_message',
      isActionBlock: false,
    }),
    modalOpts: cloneJson(sampleModal?.data?.node_options || {
      title: 'Send a Form',
      description: 'Send a form or modal and wait for a response',
      isActionBlock: false,
    }),
    cmpOpts: cloneJson(sampleCmp?.data?.node_options || {
      title: 'Compare values',
      description: 'Compare two values',
      isActionBlock: false,
    }),
    cmpChildOpts: cloneJson(sampleCmpChild?.data?.node_options || { type: 'comparison' }),
    btnOpts: cloneJson(sampleBtn?.data?.node_options || {}),
    selOpts: cloneJson(sampleSel?.data?.node_options || {}),
    apiDims: { width: sampleApi?.width || 480, height: sampleApi?.height || 109 },
    msgDims: { width: sampleMsg?.width || 430, height: sampleMsg?.height || 109 },
    modalDims: { width: sampleModal?.width || 507, height: sampleModal?.height || 109 },
    cmpDims: { width: sampleCmp?.width || 350, height: sampleCmp?.height || 109 },
  };
}

function makeApiNode(opts, { id, name, method, url, rawBody = '', pos = { x: 0, y: 0 } }) {
  return {
    id,
    type: 'action',
    draggable: true,
    position: pos,
    width: opts.apiDims.width,
    height: opts.apiDims.height,
    data: {
      node_options: cloneJson(opts.apiOpts),
      data: {
        type: 'api_action',
        validated: true,
        linked: true,
        name,
        ephemeral: false,
        request_options: {
          method,
          url,
          headers: method === 'GET'
            ? [{ key: 'x-api-key', value: '{SECRET_BACKEND_KEY}' }]
            : [
                { key: 'Content-Type', value: 'application/json' },
                { key: 'x-api-key', value: '{SECRET_BACKEND_KEY}' },
              ],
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
            failOnError: false,
          },
        },
        success_handles: false,
      },
    },
  };
}

function makeMsgNode(opts, {
  id,
  title = '',
  description = '',
  color = '#0ea5e9',
  imageUrl = '',
  thumbnailUrl = '',
  ephemeral = true,
  editId = null,
  pos = { x: 0, y: 0 },
}) {
  const data = {
    type: 'advanced_message',
    validated: true,
    linked: true,
    messageType: 'basic',
    useComponentsV2: false,
    target: editId ? { editId } : { reply: true },
    success_handles: false,
    ephemeral,
    message: {
      content: '',
      embeds: [{
        title,
        description,
        color,
        url: '',
        thumbnail: { url: thumbnailUrl || '' },
        image: { url: imageUrl || '' },
        footer: { text: '', icon_url: '' },
      }],
    },
    components: [],
    componentsV2Data: null,
    reactions: '',
    ...(ephemeral ? { message_hidden: true, stay_hidden: true } : {}),
    ...(editId ? { action_id: editId } : {}),
  };
  return {
    id,
    type: 'action',
    draggable: true,
    position: pos,
    width: opts.msgDims.width,
    height: opts.msgDims.height,
    data: {
      node_options: cloneJson(opts.msgOpts),
      data,
    },
  };
}

function makeBtnNode(opts, {
  id,
  label,
  style = 'PRIMARY',
  row = '1',
  weight = '1',
  showReplies = 'hide',
  whoCanPress = 'user',
  emojiKey = 'su_sparkle',
  pos = { x: 0, y: 0 },
}) {
  const emoji = getEmojiObj(emojiKey);
  return {
    id,
    type: 'advMessageButton',
    draggable: true,
    position: pos,
    width: 260,
    height: 85,
    data: {
      node_options: cloneJson(opts.btnOpts),
      data: {
        type: 'button',
        label: String(label).slice(0, 80),
        style,
        ...(emoji ? { emoji, emoji_id: emoji.id } : {}),
        row: String(row),
        weight: String(weight),
        orderComponent: true,
        showReplies,
        who_can_press: whoCanPress,
        ...(whoCanPress === 'user' ? { who_can_press_message: AUTHOR_ONLY_WARN_MSG } : {}),
        validated: true,
      },
    },
  };
}

function makeSelectNode(opts, {
  id,
  placeholder,
  customVariableName,
  basicOptions,
  row = '1',
  weight = '1',
  showReplies = 'show',
  whoCanPress = 'user',
  pos = { x: 0, y: 0 },
}) {
  return {
    id,
    type: 'advMessageSelectMenu',
    draggable: true,
    position: pos,
    width: 280,
    height: 90,
    data: {
      node_options: cloneJson(opts.selOpts),
      data: {
        type: 'adv_select_menu',
        menu_type: 'basic',
        placeholder: String(placeholder || 'Chọn thao tác...').slice(0, 140),
        multiselect: false,
        minOptions: '1',
        maxOptions: '1',
        basic_options: basicOptions.map((opt) => ({
          label: String(opt.label).slice(0, 95),
          description: String(opt.description || '').slice(0, 95),
          emoji_id: opt.emoji_id ? String(opt.emoji_id) : '',
          value: String(opt.value).slice(0, 95),
        })),
        type_options: {},
        options: [],
        orderComponent: true,
        row: String(row),
        weight: String(weight),
        showReplies,
        who_can_press: whoCanPress,
        ...(whoCanPress === 'user' ? { who_can_press_message: AUTHOR_ONLY_WARN_MSG } : {}),
        validated: true,
        customVariableName,
      },
    },
  };
}

function makeModalNode(opts, { id, modalId, title, fields, pos = { x: 0, y: 0 } }) {
  return {
    id,
    type: 'action',
    draggable: true,
    position: pos,
    width: opts.modalDims.width,
    height: opts.modalDims.height,
    data: {
      node_options: cloneJson(opts.modalOpts),
      data: {
        type: 'modal',
        modal_id: modalId,
        modal_settings: {
          title: String(title).slice(0, 45),
          components: fields.map((f) => ({
            label: String(f.label).slice(0, 45),
            variable: f.variable,
            maxLength: String(f.maxLength || '64'),
            minLength: String(f.minLength || '0'),
            placeholder: String(f.placeholder || '').slice(0, 100),
            required: Boolean(f.required),
            inputStyle: 'SHORT',
            defaultValue: String(f.defaultValue ?? ''),
            hidden: '',
          })),
        },
        ephemeral: false,
        validated: true,
        linked: true,
      },
    },
  };
}

function makeCmpNode(opts, { id, baseValue, pos = { x: 0, y: 0 } }) {
  return {
    id,
    type: 'condition',
    draggable: true,
    position: pos,
    width: opts.cmpDims.width,
    height: opts.cmpDims.height,
    data: {
      node_options: cloneJson(opts.cmpOpts),
      data: {
        type: 'condition',
        condition_type: 'comparison',
        multiple: false,
        validated: true,
        linked: true,
        base_value: baseValue,
        target: { self: true },
      },
    },
  };
}

function makeCmpChild(opts, { id, type = 'equal_to', comparisonValue = '', ignoreCase = true, pos = { x: 0, y: 0 } }) {
  if (type === 'else') {
    return {
      id,
      type: 'conditionChild',
      draggable: true,
      position: pos,
      width: 260,
      height: 91,
      data: {
        node_options: cloneJson(opts.cmpChildOpts),
        data: { type: 'else', validated: true, actions: [] },
      },
    };
  }
  return {
    id,
    type: 'conditionChild',
    draggable: true,
    position: pos,
    width: 300,
    height: 91,
    data: {
      node_options: cloneJson(opts.cmpChildOpts),
      data: {
        type,
        comparison_value: comparisonValue,
        ignoreCase: Boolean(ignoreCase),
        option: '',
        not: false,
        validated: true,
        actions: [],
      },
    },
  };
}

/**
 * Shared pure Pond Sub-Hub builder (used by BOTH live-tree patcher and buildCaucaV22Command parity).
 */
export function buildPondSubHubElements(opts, {
  hubMsgId = 'cc_hub_msg',
  anchorPos = { x: 3250, y: 820 },
  backendBase = BACKEND_BASE,
} = {}) {
  const bx = Number(anchorPos.x || 3250);
  const by = Number(anchorPos.y || 820);
  const nodes = [];
  const edges = [];

  // Entry button on /cauca Row 4 -> GET /api/fishing/pond/hub/{user_id} -> cc_pond_hub_msg
  nodes.push(makeBtnNode(opts, {
    id: 'cc_btn_pond_hub',
    label: 'Hồ Nuôi Cá (8 Ô)',
    style: 'PRIMARY',
    row: '4',
    weight: '2',
    showReplies: 'hide',
    whoCanPress: 'user',
    emojiKey: 'fish_feed_mythic',
    pos: { x: bx, y: by },
  }));
  edges.push(makeStepEdge(hubMsgId, 'cc_btn_pond_hub', 'components_source'));

  nodes.push(makeApiNode(opts, {
    id: 'cc_pond_hub_api',
    name: 'cc_pond_hub_res',
    method: 'GET',
    url: `${backendBase}/api/fishing/pond/hub/{user_id}?username={encode_text[{user_displayName}]}&avatar={encode_text[{user_icon}]}`,
    pos: { x: bx, y: by + 150 },
  }));
  edges.push(makeCustomEdge('cc_btn_pond_hub', 'cc_pond_hub_api'));

  nodes.push(makeMsgNode(opts, {
    id: 'cc_pond_hub_msg',
    title: '{cc_pond_hub_res.response.title}',
    description: '{cc_pond_hub_res.response.description}',
    imageUrl: '{cc_pond_hub_res.response.image_url}',
    color: '#0ea5e9',
    ephemeral: true,
    pos: { x: bx, y: by + 310 },
  }));
  edges.push(makeCustomEdge('cc_pond_hub_api', 'cc_pond_hub_msg'));

  // Row 1: Select Feed -> Modal (slot_index, bags) -> POST /api/fishing/pond/feed
  nodes.push(makeSelectNode(opts, {
    id: 'cc_pond_sel_feed',
    placeholder: 'Cho Ăn Hồ (Chọn Cám -> Nhập Ô & Số Túi)...',
    customVariableName: 'cc_pond_feed_pick',
    row: '1',
    weight: '1',
    showReplies: 'show',
    whoCanPress: 'user',
    basicOptions: POND_FEED_SHOP_OPTIONS.map((f) => ({ ...f })),
    pos: { x: bx - 780, y: by + 510 },
  }));
  edges.push(makeStepEdge('cc_pond_hub_msg', 'cc_pond_sel_feed', 'components_source'));

  nodes.push(makeModalNode(opts, {
    id: 'cc_pond_mod_feed',
    modalId: 'cc_pm_feed',
    title: 'Cho Ăn Hồ Cá Linh Ngư Trì',
    fields: [
      { label: 'Vị trí ô cho ăn (all hoặc 1-8)', variable: 'slot_index', placeholder: 'all (mọi ô tương thích) hoặc 1..8', required: false, defaultValue: 'all' },
      { label: 'Số túi mỗi ô (mặc định 1 túi = +24h)', variable: 'bags', placeholder: '1 (tối đa 3 túi = 72h/ô)', required: false, defaultValue: '1' },
    ],
    pos: { x: bx - 780, y: by + 670 },
  }));
  edges.push(makeCustomEdge('cc_pond_sel_feed', 'cc_pond_mod_feed'));

  nodes.push(makeApiNode(opts, {
    id: 'cc_pond_feed_api',
    name: 'cc_pond_feed_res',
    method: 'POST',
    url: `${backendBase}/api/fishing/pond/feed`,
    rawBody: JSON.stringify({
      userId: '{user_id}',
      feedId: '{cc_pond_feed_pick}',
      slotIndex: '{cc_pm_feed.slot_index}',
      bags: '{cc_pm_feed.bags}',
    }),
    pos: { x: bx - 780, y: by + 830 },
  }));
  edges.push(makeCustomEdge('cc_pond_mod_feed', 'cc_pond_feed_api'));

  nodes.push(makeMsgNode(opts, {
    id: 'cc_pond_feed_msg',
    title: '{cc_pond_feed_res.response.title}',
    description: '{cc_pond_feed_res.response.description}',
    imageUrl: '{cc_pond_feed_res.response.image_url}',
    color: '#10b981',
    ephemeral: true,
    pos: { x: bx - 780, y: by + 990 },
  }));
  edges.push(makeCustomEdge('cc_pond_feed_api', 'cc_pond_feed_msg'));

  // Row 2: [Thả Cá Giống (2 Con)] (w3) | [Thu Hoạch Cá Con] (w2) | [Mở Khóa Ô Kế Tiếp] (w1)
  nodes.push(makeBtnNode(opts, {
    id: 'cc_pond_btn_stock',
    label: 'Thả Cá Giống (2 Con)',
    style: 'PRIMARY',
    row: '2',
    weight: '3',
    showReplies: 'show',
    whoCanPress: 'user',
    emojiKey: 'fish_p1_nguyet_anh_cam_ly',
    pos: { x: bx - 480, y: by + 510 },
  }));
  edges.push(makeStepEdge('cc_pond_hub_msg', 'cc_pond_btn_stock', 'components_source'));

  nodes.push(makeModalNode(opts, {
    id: 'cc_pond_mod_stock',
    modalId: 'cc_pm_stock',
    title: 'Thả 2 Cá Thường Vào Linh Ngư Trì',
    fields: [
      { label: 'Mã hoặc Tên loài cá (cần 2 con thường)', variable: 'fish_id', placeholder: 'VD: Nguyệt Ảnh Cẩm Lý hoặc fish_p1_nguyet_anh_cam_ly', required: true, defaultValue: '' },
      { label: 'Số ô Hồ Nuôi (1-8, bỏ trống = tự chọn)', variable: 'slot_index', placeholder: 'Bỏ trống để tự chọn ô trống', required: false, defaultValue: '' },
    ],
    pos: { x: bx - 480, y: by + 670 },
  }));
  edges.push(makeCustomEdge('cc_pond_btn_stock', 'cc_pond_mod_stock'));

  nodes.push(makeApiNode(opts, {
    id: 'cc_pond_stock_api',
    name: 'cc_pond_stock_res',
    method: 'POST',
    url: `${backendBase}/api/fishing/pond/stock`,
    rawBody: JSON.stringify({
      userId: '{user_id}',
      fishId: '{cc_pm_stock.fish_id}',
      slotIndex: '{cc_pm_stock.slot_index}',
    }),
    pos: { x: bx - 480, y: by + 830 },
  }));
  edges.push(makeCustomEdge('cc_pond_mod_stock', 'cc_pond_stock_api'));

  nodes.push(makeMsgNode(opts, {
    id: 'cc_pond_stock_msg',
    title: '{cc_pond_stock_res.response.title}',
    description: '{cc_pond_stock_res.response.description}',
    imageUrl: '{cc_pond_stock_res.response.image_url}',
    color: '#0ea5e9',
    ephemeral: true,
    pos: { x: bx - 480, y: by + 990 },
  }));
  edges.push(makeCustomEdge('cc_pond_stock_api', 'cc_pond_stock_msg'));

  nodes.push(makeBtnNode(opts, {
    id: 'cc_pond_btn_harvest',
    label: 'Thu Hoạch Cá Con',
    style: 'SUCCESS',
    row: '2',
    weight: '2',
    showReplies: 'hide',
    whoCanPress: 'user',
    emojiKey: 'fish_token_ngu_phu',
    pos: { x: bx - 180, y: by + 510 },
  }));
  edges.push(makeStepEdge('cc_pond_hub_msg', 'cc_pond_btn_harvest', 'components_source'));

  nodes.push(makeApiNode(opts, {
    id: 'cc_pond_harvest_api',
    name: 'cc_pond_harvest_res',
    method: 'POST',
    url: `${backendBase}/api/fishing/pond/harvest`,
    rawBody: JSON.stringify({ userId: '{user_id}', slotIndex: 'all' }),
    pos: { x: bx - 180, y: by + 670 },
  }));
  edges.push(makeCustomEdge('cc_pond_btn_harvest', 'cc_pond_harvest_api'));

  nodes.push(makeMsgNode(opts, {
    id: 'cc_pond_harvest_msg',
    title: '{cc_pond_harvest_res.response.title}',
    description: '{cc_pond_harvest_res.response.description}',
    imageUrl: '{cc_pond_harvest_res.response.image_url}',
    color: '#10b981',
    ephemeral: true,
    pos: { x: bx - 180, y: by + 830 },
  }));
  edges.push(makeCustomEdge('cc_pond_harvest_api', 'cc_pond_harvest_msg'));

  nodes.push(makeBtnNode(opts, {
    id: 'cc_pond_btn_unlock',
    label: 'Mở Khóa Ô Kế Tiếp',
    style: 'PRIMARY',
    row: '2',
    weight: '1',
    showReplies: 'hide',
    whoCanPress: 'user',
    emojiKey: 'su_linhthach',
    pos: { x: bx + 120, y: by + 510 },
  }));
  edges.push(makeStepEdge('cc_pond_hub_msg', 'cc_pond_btn_unlock', 'components_source'));

  nodes.push(makeApiNode(opts, {
    id: 'cc_pond_unlock_api',
    name: 'cc_pond_unlock_res',
    method: 'POST',
    url: `${backendBase}/api/fishing/pond/unlock`,
    rawBody: JSON.stringify({ userId: '{user_id}' }),
    pos: { x: bx + 120, y: by + 670 },
  }));
  edges.push(makeCustomEdge('cc_pond_btn_unlock', 'cc_pond_unlock_api'));

  nodes.push(makeMsgNode(opts, {
    id: 'cc_pond_unlock_msg',
    title: '{cc_pond_unlock_res.response.title}',
    description: '{cc_pond_unlock_res.response.description}',
    imageUrl: '{cc_pond_unlock_res.response.image_url}',
    color: '#8b5cf6',
    ephemeral: true,
    pos: { x: bx + 120, y: by + 830 },
  }));
  edges.push(makeCustomEdge('cc_pond_unlock_api', 'cc_pond_unlock_msg'));

  // Row 3: [Xả Ô / Rút Giống] (w3) | [Bán Cá (/exchange fish)] (w2) | [Làm Mới Hồ] (w1)
  nodes.push(makeBtnNode(opts, {
    id: 'cc_pond_btn_clear',
    label: 'Xả Ô / Rút Giống',
    style: 'DANGER',
    row: '3',
    weight: '3',
    showReplies: 'show',
    whoCanPress: 'user',
    emojiKey: 'ui_warn',
    pos: { x: bx + 420, y: by + 510 },
  }));
  edges.push(makeStepEdge('cc_pond_hub_msg', 'cc_pond_btn_clear', 'components_source'));

  nodes.push(makeModalNode(opts, {
    id: 'cc_pond_mod_clear',
    modalId: 'cc_pm_clear',
    title: 'Xả Ô Linh Ngư Trì (Trả 2 Cá Gốc)',
    fields: [
      { label: 'Số ô Hồ Nuôi cần xả (1-8)', variable: 'slot_index', placeholder: 'Nhập 1..8 (cá con chuyển sang /exchange fish)', required: true, defaultValue: '1' },
    ],
    pos: { x: bx + 420, y: by + 670 },
  }));
  edges.push(makeCustomEdge('cc_pond_btn_clear', 'cc_pond_mod_clear'));

  nodes.push(makeApiNode(opts, {
    id: 'cc_pond_clear_api',
    name: 'cc_pond_clear_res',
    method: 'POST',
    url: `${backendBase}/api/fishing/pond/clear`,
    rawBody: JSON.stringify({
      userId: '{user_id}',
      slotIndex: '{cc_pm_clear.slot_index}',
    }),
    pos: { x: bx + 420, y: by + 830 },
  }));
  edges.push(makeCustomEdge('cc_pond_mod_clear', 'cc_pond_clear_api'));

  nodes.push(makeMsgNode(opts, {
    id: 'cc_pond_clear_msg',
    title: '{cc_pond_clear_res.response.title}',
    description: '{cc_pond_clear_res.response.description}',
    imageUrl: '{cc_pond_clear_res.response.image_url}',
    color: '#f59e0b',
    ephemeral: true,
    pos: { x: bx + 420, y: by + 990 },
  }));
  edges.push(makeCustomEdge('cc_pond_clear_api', 'cc_pond_clear_msg'));

  nodes.push(makeBtnNode(opts, {
    id: 'cc_pond_btn_ex',
    label: 'Bán Cá (/exchange fish)',
    style: 'SUCCESS',
    row: '3',
    weight: '2',
    showReplies: 'hide',
    whoCanPress: 'user',
    emojiKey: 'fish_token_ngu_phu',
    pos: { x: bx + 720, y: by + 510 },
  }));
  edges.push(makeStepEdge('cc_pond_hub_msg', 'cc_pond_btn_ex', 'components_source'));

  nodes.push(makeApiNode(opts, {
    id: 'cc_pond_ex_api',
    name: 'cc_pond_ex_res',
    method: 'GET',
    url: `${backendBase}/api/exchange/fish/{user_id}`,
    pos: { x: bx + 720, y: by + 670 },
  }));
  edges.push(makeCustomEdge('cc_pond_btn_ex', 'cc_pond_ex_api'));

  nodes.push(makeMsgNode(opts, {
    id: 'cc_pond_ex_msg',
    title: '{cc_pond_ex_res.response.title}',
    description: '{cc_pond_ex_res.response.description}',
    imageUrl: '{cc_pond_ex_res.response.image_url}',
    color: '#10b981',
    ephemeral: true,
    pos: { x: bx + 720, y: by + 830 },
  }));
  edges.push(makeCustomEdge('cc_pond_ex_api', 'cc_pond_ex_msg'));

  nodes.push(makeBtnNode(opts, {
    id: 'cc_pond_ex_btn_lt',
    label: 'Bán Hết Cá Nuôi -> LT',
    style: 'SUCCESS',
    row: '1',
    weight: '1',
    showReplies: 'hide',
    whoCanPress: 'user',
    emojiKey: 'su_linhthach',
    pos: { x: bx + 720, y: by + 990 },
  }));
  edges.push(makeStepEdge('cc_pond_ex_msg', 'cc_pond_ex_btn_lt', 'components_source'));

  nodes.push(makeApiNode(opts, {
    id: 'cc_pond_ex_lt_api',
    name: 'cc_pond_ex_lt_res',
    method: 'POST',
    url: `${backendBase}/api/exchange/fish/sell`,
    rawBody: JSON.stringify({ userId: '{user_id}', currency: 'lt', sellAll: true }),
    pos: { x: bx + 720, y: by + 1150 },
  }));
  edges.push(makeCustomEdge('cc_pond_ex_btn_lt', 'cc_pond_ex_lt_api'));

  nodes.push(makeMsgNode(opts, {
    id: 'cc_pond_ex_lt_msg',
    title: '{cc_pond_ex_lt_res.response.title}',
    description: '{cc_pond_ex_lt_res.response.description}',
    imageUrl: '{cc_pond_ex_lt_res.response.image_url}',
    color: '#10b981',
    ephemeral: true,
    pos: { x: bx + 720, y: by + 1310 },
  }));
  edges.push(makeCustomEdge('cc_pond_ex_lt_api', 'cc_pond_ex_lt_msg'));

  nodes.push(makeBtnNode(opts, {
    id: 'cc_pond_btn_refresh',
    label: 'Làm Mới Hồ',
    style: 'SECONDARY',
    row: '3',
    weight: '1',
    showReplies: 'hide',
    whoCanPress: 'user',
    emojiKey: 'su_sparkle',
    pos: { x: bx + 1020, y: by + 510 },
  }));
  edges.push(makeStepEdge('cc_pond_hub_msg', 'cc_pond_btn_refresh', 'components_source'));

  nodes.push(makeApiNode(opts, {
    id: 'cc_pond_ref_api',
    name: 'cc_pond_ref_res',
    method: 'GET',
    url: `${backendBase}/api/fishing/pond/hub/{user_id}?username={encode_text[{user_displayName}]}&avatar={encode_text[{user_icon}]}`,
    pos: { x: bx + 1020, y: by + 670 },
  }));
  edges.push(makeCustomEdge('cc_pond_btn_refresh', 'cc_pond_ref_api'));

  nodes.push(makeMsgNode(opts, {
    id: 'cc_pond_ref_msg',
    title: '{cc_pond_ref_res.response.title}',
    description: '{cc_pond_ref_res.response.description}',
    imageUrl: '{cc_pond_ref_res.response.image_url}',
    color: '#0ea5e9',
    ephemeral: true,
    pos: { x: bx + 1020, y: by + 830 },
  }));
  edges.push(makeCustomEdge('cc_pond_ref_api', 'cc_pond_ref_msg'));

  return { nodes, edges };
}

/**
 * Pure patcher for /cauca BotGhost tree:
 *  - Strips `cc_btn_web` if present
 *  - Orders Row 4 button weights cleanly (`4 > 3 > 2 > 1`)
 *  - Adds Pond Hub (`cc_btn_pond_hub` -> `cc_pond_hub_api` -> `cc_pond_hub_msg` + 7 sub-controls) idempotently
 */
export function patchCaucaPondTree(rawElements = []) {
  let els = cloneJson(Array.isArray(rawElements) ? rawElements : []);
  let changed = false;

  // 1. Strip cc_btn_web if still present
  const beforeLen = els.length;
  els = els.filter((e) => e && e.id !== 'cc_btn_web' && e.source !== 'cc_btn_web' && e.target !== 'cc_btn_web');
  if (els.length !== beforeLen) changed = true;

  // 2. Ensure Row 4 weights are cleanly ordered (higher weight = further left)
  const row4Weights = {
    cc_btn_sell_all: '4',
    cc_btn_sell_one: '3',
    cc_btn_pond_hub: '2',
    cc_btn_refresh: '1',
  };
  for (const el of els) {
    if (el?.type === 'advMessageButton' && row4Weights[el.id]) {
      const targetW = row4Weights[el.id];
      if (String(el.data?.data?.weight || '') !== targetW || el.data?.data?.orderComponent !== true) {
        el.data.data.weight = targetW;
        el.data.data.orderComponent = true;
        changed = true;
      }
    }
  }

  // 3. Add Pond Hub nodes & edges idempotently
  const byId = new Map(els.map((e) => [e.id, e]));
  const existingEdgeIds = new Set(els.filter((e) => e.source && e.target && e.id).map((e) => e.id));
  const opts = extractSampleNodeOptions(els);
  const hubMsg = byId.get('cc_hub_msg') || els.find(
    (e) => e.type === 'action' && e.data?.data?.type === 'advanced_message' && JSON.stringify(e.data.data).includes('cc_hub_res'),
  );
  if (!hubMsg) throw new Error('Missing cc_hub_msg in /cauca tree');

  const pondPack = buildPondSubHubElements(opts, {
    hubMsgId: hubMsg.id,
    anchorPos: { x: 3250, y: 820 },
  });

  for (const node of pondPack.nodes) {
    if (!byId.has(node.id)) {
      els.push(node);
      byId.set(node.id, node);
      changed = true;
    }
  }
  for (const edge of pondPack.edges) {
    if (!existingEdgeIds.has(edge.id)) {
      els.push(edge);
      existingEdgeIds.add(edge.id);
      changed = true;
    }
  }

  return {
    elements: els,
    changed,
    elementCount: els.length,
  };
}

/**
 * Pure patcher for /exchange BotGhost tree:
 *  - Adds `'fish'` to `opt_hanh_dong` choices (`['list', 'buy', 'fish']`)
 *  - Branches `ex_mode` on `'fish'` -> shared `ex_fish_hub_api` (`GET /api/exchange/fish/{user_id}`)
 *  - Adds Row 2 button `ex_btn_fish_hub` (`Quầy Thu Mua Cá Nuôi`) on `ex_l_edit` -> SAME `ex_fish_hub_api`
 *  - Attaches `exf_gate` ack branch -> `ex_fish_hub_msg` + `[Bán Hết Cá Nuôi -> LT]`, `[Đổi Cá -> Ngư Phù (120/ngày)]`, `[Bán Lẻ Theo Loài]`
 */
export function patchExchangeFishTree(rawElements = []) {
  const els = cloneJson(Array.isArray(rawElements) ? rawElements : []);
  let changed = false;
  const byId = new Map(els.map((e) => [e.id, e]));
  const existingEdgeIds = new Set(els.filter((e) => e.source && e.target && e.id).map((e) => e.id));
  const opts = extractSampleNodeOptions(els);

  // 1. Update opt_hanh_dong choices
  const optMode = byId.get('opt_hanh_dong') || els.find((e) => e.type === 'option' && e.data?.data?.name === 'hanh_dong');
  if (!optMode) throw new Error('Missing opt_hanh_dong in /exchange tree');
  const choices = Array.isArray(optMode.data.data.choices) ? optMode.data.data.choices : [];
  if (!choices.includes('fish')) {
    optMode.data.data.choices = [...choices, 'fish'];
    changed = true;
  }
  const desiredOptDesc = 'Chọn thao tác: list (Linh Quả), buy (Đổi quà Farm) hoặc fish (Quầy Thu Mua Cá Nuôi)';
  if (optMode.data.data.description !== desiredOptDesc) {
    optMode.data.data.description = desiredOptDesc;
    changed = true;
  }

  // 2. Locate ex_mode & ex_l_edit
  const exMode = byId.get('ex_mode');
  const exLEdit = byId.get('ex_l_edit');
  if (!exMode || !exLEdit) throw new Error('Missing ex_mode or ex_l_edit in /exchange tree');

  const bx = 980;
  const by = 640;
  const newNodes = [
    makeCmpChild(opts, {
      id: 'ex_mode_fish',
      type: 'equal_to',
      comparisonValue: 'fish',
      ignoreCase: true,
      pos: { x: 420, y: 360 },
    }),
    makeBtnNode(opts, {
      id: 'ex_btn_fish_hub',
      label: 'Quầy Thu Mua Cá Nuôi',
      style: 'PRIMARY',
      row: '2',
      weight: '1',
      showReplies: 'hide',
      whoCanPress: 'user',
      emojiKey: 'fish_token_ngu_phu',
      pos: { x: 640, y: 800 },
    }),
    makeApiNode(opts, {
      id: 'ex_fish_hub_api',
      name: 'ex_fish_res',
      method: 'GET',
      url: `${BACKEND_BASE}/api/exchange/fish/{user_id}`,
      pos: { x: bx, y: by },
    }),
    makeCmpNode(opts, {
      id: 'exf_gate',
      baseValue: '{ex_fish_res.response.needs_update_ack}',
      pos: { x: bx, y: by + 160 },
    }),
    makeCmpChild(opts, {
      id: 'exf_gate_yes',
      type: 'equal_to',
      comparisonValue: 'true',
      ignoreCase: true,
      pos: { x: bx - 240, y: by + 320 },
    }),
    makeCmpChild(opts, {
      id: 'exf_gate_no',
      type: 'else',
      pos: { x: bx + 200, y: by + 320 },
    }),
    makeMsgNode(opts, {
      id: 'exf_gate_msg',
      title: '{ex_fish_res.response.update_title}',
      description: '{ex_fish_res.response.update_description}',
      color: '#ec4899',
      ephemeral: true,
      pos: { x: bx - 320, y: by + 480 },
    }),
    makeBtnNode(opts, {
      id: 'exf_gate_btn',
      label: UPDATE_GATE_BTN_LABEL_V22,
      style: 'SUCCESS',
      row: '1',
      weight: '1',
      showReplies: 'show',
      whoCanPress: 'user',
      emojiKey: 'su_sparkle',
      pos: { x: bx - 320, y: by + 640 },
    }),
    makeApiNode(opts, {
      id: 'exf_gate_ack_api',
      name: 'exf_ack_res',
      method: 'POST',
      url: `${BACKEND_BASE}/api/update/ack`,
      rawBody: '{"userId":"{user_id}","username":"{user_displayName}","avatarUrl":"{user_icon}"}',
      pos: { x: bx - 320, y: by + 800 },
    }),
    makeMsgNode(opts, {
      id: 'exf_gate_done_msg',
      title: UPDATE_GATE_DONE_TITLE_V22,
      description: '{exf_ack_res.response.message}',
      color: '#10b981',
      ephemeral: true,
      pos: { x: bx - 320, y: by + 960 },
    }),
    makeMsgNode(opts, {
      id: 'ex_fish_hub_msg',
      title: '{ex_fish_res.response.title}',
      description: '{ex_fish_res.response.description}',
      imageUrl: '{ex_fish_res.response.image_url}',
      color: '#0ea5e9',
      ephemeral: true,
      pos: { x: bx + 240, y: by + 480 },
    }),
    // Row 1 buttons on ex_fish_hub_msg (weight: 3 > 2 > 1)
    makeBtnNode(opts, {
      id: 'ex_fish_btn_sell_lt',
      label: 'Bán Hết Cá Nuôi -> LT',
      style: 'SUCCESS',
      row: '1',
      weight: '3',
      showReplies: 'hide',
      whoCanPress: 'user',
      emojiKey: 'su_linhthach',
      pos: { x: bx + 40, y: by + 670 },
    }),
    makeApiNode(opts, {
      id: 'ex_fish_lt_api',
      name: 'ex_fish_lt_res',
      method: 'POST',
      url: `${BACKEND_BASE}/api/exchange/fish/sell`,
      rawBody: JSON.stringify({
        userId: '{user_id}',
        currency: 'lt',
        sellAll: true,
        username: '{user_displayName}',
      }),
      pos: { x: bx + 40, y: by + 830 },
    }),
    makeMsgNode(opts, {
      id: 'ex_fish_lt_msg',
      title: '{ex_fish_lt_res.response.title}',
      description: '{ex_fish_lt_res.response.description}',
      imageUrl: '{ex_fish_lt_res.response.image_url}',
      color: '#10b981',
      ephemeral: true,
      pos: { x: bx + 40, y: by + 990 },
    }),
    makeBtnNode(opts, {
      id: 'ex_fish_btn_sell_np',
      label: 'Đổi Cá -> Ngư Phù (120/ngày)',
      style: 'PRIMARY',
      row: '1',
      weight: '2',
      showReplies: 'hide',
      whoCanPress: 'user',
      emojiKey: 'fish_token_ngu_phu',
      pos: { x: bx + 340, y: by + 670 },
    }),
    makeApiNode(opts, {
      id: 'ex_fish_np_api',
      name: 'ex_fish_np_res',
      method: 'POST',
      url: `${BACKEND_BASE}/api/exchange/fish/sell`,
      rawBody: JSON.stringify({
        userId: '{user_id}',
        currency: 'ngu_phu',
        sellAll: true,
        username: '{user_displayName}',
      }),
      pos: { x: bx + 340, y: by + 830 },
    }),
    makeMsgNode(opts, {
      id: 'ex_fish_np_msg',
      title: '{ex_fish_np_res.response.title}',
      description: '{ex_fish_np_res.response.description}',
      imageUrl: '{ex_fish_np_res.response.image_url}',
      color: '#0ea5e9',
      ephemeral: true,
      pos: { x: bx + 340, y: by + 990 },
    }),
    makeBtnNode(opts, {
      id: 'ex_fish_btn_sell_one',
      label: 'Bán Lẻ Theo Loài',
      style: 'SECONDARY',
      row: '1',
      weight: '1',
      showReplies: 'show',
      whoCanPress: 'user',
      emojiKey: 'su_sparkle',
      pos: { x: bx + 640, y: by + 670 },
    }),
    makeModalNode(opts, {
      id: 'ex_fish_mod_one',
      modalId: 'ex_fm_one',
      title: 'Bán Lẻ Cá Hồ Nuôi (/exchange fish)',
      fields: [
        { label: 'Mã hoặc Tên loài cá thu hoạch', variable: 'fish_id', placeholder: 'VD: Nguyệt Ảnh Cẩm Lý hoặc fish_p1_...', required: true, defaultValue: '' },
        { label: 'Đơn vị nhận (lt hoặc ngu_phu)', variable: 'currency', placeholder: 'lt | ngu_phu', required: true, defaultValue: 'lt' },
        { label: 'Số lượng cần bán (trống = bán hết loài)', variable: 'qty', placeholder: 'VD: 2 hoặc bỏ trống để bán hết loài', required: false, defaultValue: '' },
      ],
      pos: { x: bx + 640, y: by + 830 },
    }),
    makeApiNode(opts, {
      id: 'ex_fish_one_api',
      name: 'ex_fish_one_res',
      method: 'POST',
      url: `${BACKEND_BASE}/api/exchange/fish/sell`,
      rawBody: JSON.stringify({
        userId: '{user_id}',
        fishId: '{ex_fm_one.fish_id}',
        currency: '{ex_fm_one.currency}',
        qty: '{ex_fm_one.qty}',
        sellAll: true,
        username: '{user_displayName}',
      }),
      pos: { x: bx + 640, y: by + 990 },
    }),
    makeMsgNode(opts, {
      id: 'ex_fish_one_msg',
      title: '{ex_fish_one_res.response.title}',
      description: '{ex_fish_one_res.response.description}',
      imageUrl: '{ex_fish_one_res.response.image_url}',
      color: '#10b981',
      ephemeral: true,
      pos: { x: bx + 640, y: by + 1150 },
    }),
  ];

  const newEdges = [
    makeStepEdge(exMode.id, 'ex_mode_fish', null),
    makeCustomEdge('ex_mode_fish', 'ex_fish_hub_api'),
    makeStepEdge(exLEdit.id, 'ex_btn_fish_hub', 'components_source'),
    makeCustomEdge('ex_btn_fish_hub', 'ex_fish_hub_api'),
    makeCustomEdge('ex_fish_hub_api', 'exf_gate'),
    makeStepEdge('exf_gate', 'exf_gate_yes', null),
    makeStepEdge('exf_gate', 'exf_gate_no', null),
    makeCustomEdge('exf_gate_yes', 'exf_gate_msg'),
    makeStepEdge('exf_gate_msg', 'exf_gate_btn', 'components_source'),
    makeCustomEdge('exf_gate_btn', 'exf_gate_ack_api'),
    makeCustomEdge('exf_gate_ack_api', 'exf_gate_done_msg'),
    makeCustomEdge('exf_gate_no', 'ex_fish_hub_msg'),
    makeStepEdge('ex_fish_hub_msg', 'ex_fish_btn_sell_lt', 'components_source'),
    makeCustomEdge('ex_fish_btn_sell_lt', 'ex_fish_lt_api'),
    makeCustomEdge('ex_fish_lt_api', 'ex_fish_lt_msg'),
    makeStepEdge('ex_fish_hub_msg', 'ex_fish_btn_sell_np', 'components_source'),
    makeCustomEdge('ex_fish_btn_sell_np', 'ex_fish_np_api'),
    makeCustomEdge('ex_fish_np_api', 'ex_fish_np_msg'),
    makeStepEdge('ex_fish_hub_msg', 'ex_fish_btn_sell_one', 'components_source'),
    makeCustomEdge('ex_fish_btn_sell_one', 'ex_fish_mod_one'),
    makeCustomEdge('ex_fish_mod_one', 'ex_fish_one_api'),
    makeCustomEdge('ex_fish_one_api', 'ex_fish_one_msg'),
  ];

  for (const node of newNodes) {
    if (!byId.has(node.id)) {
      els.push(node);
      byId.set(node.id, node);
      changed = true;
    }
  }
  for (const edge of newEdges) {
    if (!existingEdgeIds.has(edge.id)) {
      els.push(edge);
      existingEdgeIds.add(edge.id);
      changed = true;
    }
  }

  return {
    elements: els,
    changed,
    elementCount: els.length,
  };
}

/**
 * Pure patcher for /shop BotGhost tree:
 *  - Adds 3 fish feeds (`fish_feed_basic`, `fish_feed_spirit`, `fish_feed_mythic`) into ALL 3
 *    Consumables select menus (`sel_shop_cons`, `sel_shop_cons_2`, `sel_shop_cons_leaf`: 17 -> 20 options)
 *  - Updates `msg_shop_cons`, `msg_shop_cons_2`, `shop_cons_leaf_msg`, `msg_shop_home*`, `sel_shop_cat*`
 */
export function patchShopPondFeedsTree(rawElements = []) {
  const els = cloneJson(Array.isArray(rawElements) ? rawElements : []);
  let changed = false;

  for (const selId of ['sel_shop_cons', 'sel_shop_cons_2', 'sel_shop_cons_leaf']) {
    const sel = els.find((e) => e.id === selId);
    if (!sel || !Array.isArray(sel.data?.data?.basic_options)) {
      throw new Error(`Missing consumables select menu ${selId} in /shop tree`);
    }
    const existingVals = new Set(sel.data.data.basic_options.map((o) => o.value));
    for (const feedOpt of POND_FEED_SHOP_OPTIONS) {
      if (!existingVals.has(feedOpt.value)) {
        sel.data.data.basic_options.push(cloneJson(feedOpt));
        existingVals.add(feedOpt.value);
        changed = true;
      }
    }
  }

  for (const msgId of ['msg_shop_cons', 'msg_shop_cons_2', 'shop_cons_leaf_msg']) {
    const msg = els.find((e) => e.id === msgId);
    const embed = msg?.data?.data?.message?.embeds?.[0];
    if (!embed) continue;
    if (String(embed.title || '').includes('(17 MÓN)')) {
      embed.title = embed.title.replace('(17 MÓN)', '(20 MÓN)');
      changed = true;
    }
    const desc = String(embed.description || '');
    if (!desc.includes('Cám Linh Thảo')) {
      const nextDesc = `${desc.trimEnd()}\n${POND_FEED_EMBED_LINES.join('\n')}`;
      if (nextDesc.length > 4096) {
        throw new Error(`${msgId} description length ${nextDesc.length} > 4096`);
      }
      embed.description = nextDesc;
      changed = true;
    }
  }

  for (const homeId of ['msg_shop_home', 'msg_shop_home_2']) {
    const home = els.find((e) => e.id === homeId);
    const embed = home?.data?.data?.message?.embeds?.[0];
    if (!embed) continue;
    if (String(embed.description || '').includes('(17 món)')) {
      embed.description = embed.description
        .replace('(17 món)', '(20 món)')
        .replace('**Thẻ Bảo Vệ Cây & Đan**.', '**Thẻ Bảo Vệ Cây & Đan**, **3 Bậc Thức Ăn Hồ Cá**.');
      changed = true;
    }
  }

  for (const catSelId of ['sel_shop_cat', 'sel_shop_cat_2']) {
    const catSel = els.find((e) => e.id === catSelId);
    const consOpt = catSel?.data?.data?.basic_options?.find((o) => o.value === 'consumables');
    if (consOpt && String(consOpt.label || '').includes('(17 món)')) {
      consOpt.label = consOpt.label.replace('(17 món)', '(20 món)');
      changed = true;
    }
  }

  return {
    elements: els,
    changed,
    elementCount: els.length,
  };
}

/**
 * Strict validation suite for transformed BotGhost trees.
 */
export function assertStrictWave5BGraph(elements, label = 'command') {
  const els = Array.isArray(elements) ? elements : (elements?.elements || []);
  const errs = validateGraph(els);

  const jsonStr = JSON.stringify(els);
  if (jsonStr.includes('onrender.com')) {
    errs.push(`[${label}] Contains forbidden onrender.com URL`);
  }
  if (UNICODE_EMOJI_RE.test(jsonStr)) {
    errs.push(`[${label}] Contains forbidden Unicode emoji`);
  }

  const apiNames = els
    .filter((e) => e.type === 'action' && e.data?.data?.type === 'api_action')
    .map((e) => e.data?.data?.name);
  if (new Set(apiNames).size !== apiNames.length) {
    const counts = new Map();
    for (const n of apiNames) counts.set(n, (counts.get(n) || 0) + 1);
    const dups = [...counts.entries()].filter(([, c]) => c > 1).map(([k]) => k);
    errs.push(`[${label}] Duplicate api_action name(s): ${dups.join(', ')}`);
  }

  // Verify <= 25 options per select menu & <= 5 buttons per row per message
  const byId = new Map(els.filter((e) => !e.source).map((e) => [e.id, e]));
  const rowCountsByMsg = new Map();
  for (const el of els) {
    if (el.source && el.target) {
      const child = byId.get(el.target);
      if (child?.type === 'advMessageButton') {
        const r = String(child.data?.data?.row || '1');
        const key = `${el.source}::row${r}`;
        rowCountsByMsg.set(key, (rowCountsByMsg.get(key) || 0) + 1);
      }
      continue;
    }
    if (el.type === 'advMessageSelectMenu') {
      const optsCount = el.data?.data?.basic_options?.length || 0;
      if (optsCount > 25) {
        errs.push(`[${label}] Select ${el.id} has ${optsCount} > 25 options`);
      }
    }
    if (el.type === 'conditionChild') {
      const cd = el.data?.data;
      if (cd && (cd.type === 'matches_pattern' || cd.type === 'not_matches_pattern')) {
        for (const rErr of validateRegexSafety(cd.comparison_value)) {
          errs.push(`[${label}] Regex error on ${el.id}: ${rErr}`);
        }
      }
    }
  }
  for (const [k, cnt] of rowCountsByMsg.entries()) {
    if (cnt > 5) errs.push(`[${label}] ${k} exceeds 5 buttons/row (${cnt})`);
  }

  if (label.includes('cauca') && els.length >= 250) {
    errs.push(`[${label}] Exceeds 250-element budget (${els.length} >= 250)`);
  }
  if (label.includes('cauca') && els.some((e) => e.id === 'cc_btn_web' || e.id === 'ql_btn_web')) {
    errs.push(`[${label}] Forbidden link button cc_btn_web/ql_btn_web present`);
  }

  const compressed = LZString.compressToBase64(jsonStr);
  const decompRaw = LZString.decompressFromBase64(compressed);
  if (!decompRaw) {
    errs.push(`[${label}] LZString Base64 roundtrip returned empty`);
  } else {
    try {
      const parsed = JSON.parse(decompRaw);
      if (!Array.isArray(parsed) || parsed.length !== els.length) {
        errs.push(`[${label}] LZString roundtrip count mismatch (${parsed?.length} != ${els.length})`);
      }
    } catch (e) {
      errs.push(`[${label}] LZString roundtrip parse error: ${e.message}`);
    }
  }

  return {
    ok: errs.length === 0,
    errors: errs,
    compressedSizeBytes: compressed.length,
    compressed,
    elements: els,
  };
}

/**
 * Pure offline/live planner patching `/cauca`, `/exchange`, and `/shop` from an inventory payload.
 */
export function buildPatchedWave5BFromInventory(inventory) {
  const slash = Array.isArray(inventory?.slash) ? inventory.slash : [];
  const patchSpecs = [
    { name: 'cauca', fn: patchCaucaPondTree },
    { name: 'exchange', fn: patchExchangeFishTree },
    { name: 'shop', fn: patchShopPondFeedsTree },
  ];

  const out = {};
  const errors = [];

  for (const spec of patchSpecs) {
    const entry = slash.find((c) => c?.name === spec.name);
    if (!entry?.compressed_tree) {
      errors.push(`Missing /${spec.name} in BotGhost inventory`);
      continue;
    }
    const rawJson = LZString.decompressFromBase64(entry.compressed_tree);
    if (!rawJson) {
      errors.push(`Failed to LZ-decompress /${spec.name}`);
      continue;
    }
    const origEls = JSON.parse(rawJson);
    const patched = spec.fn(origEls);
    const secondPass = spec.fn(patched.elements);
    const val = assertStrictWave5BGraph(patched.elements, `/${spec.name}`);
    if (!val.ok) errors.push(...val.errors);
    if (secondPass.changed) {
      errors.push(`[/${spec.name}] Patcher is not idempotent on second pass`);
    }

    out[spec.name] = {
      meta: entry,
      beforeCount: origEls.length,
      afterCount: patched.elements.length,
      changed: patched.changed,
      idempotent: !secondPass.changed,
      compressedSizeBytes: val.compressedSizeBytes,
      compressed: val.compressed,
      elements: val.elements,
      validationErrors: val.errors,
    };
  }

  return {
    ok: errors.length === 0,
    errors,
    commands: out,
  };
}

function isEdgeCdpOnline(timeoutMs = CDP_PROBE_TIMEOUT_MS) {
  return new Promise((resolve) => {
    const req = http.get('http://127.0.0.1:9222/json/list', (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          const tabs = JSON.parse(data);
          resolve(Array.isArray(tabs) && tabs.some((t) => t?.type === 'page' && String(t?.url || '').includes('botghost.com')));
        } catch {
          resolve(false);
        }
      });
    });
    req.on('error', () => resolve(false));
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function ensureBuilderMounted20s() {
  const probeExpr = `(() => {
    const rootEl = document.getElementById('root') || document.body;
    const rk = Object.keys(rootEl).find(k => k.startsWith('__reactContainer') || k.startsWith('__reactFiber'));
    if (!rk) return { hasStore: false, hasCb: false, url: location.href };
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
    return { hasStore: !!store, hasCb: !!cb, url: location.href };
  })()`;

  const check = await cdpEval(probeExpr, CDP_TIMEOUT_MS);
  if (check?.hasStore && check?.hasCb) return check;

  await cdpEval(`(async () => {
    window.history.pushState({}, '', '/dashboard/customcommands');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await new Promise(r => setTimeout(r, 1500));
    for (let i = 0; i < 15; i++) {
      const openBtn = [...document.querySelectorAll('button')].find(b => /Open builder|Start building|Build a new command|New Command/i.test(b.innerText || ''));
      if (openBtn) {
        openBtn.click();
        return { clickedOpenBuilder: true };
      }
      await new Promise(r => setTimeout(r, 400));
    }
    return { clickedOpenBuilder: false, url: location.href };
  })()`, CDP_TIMEOUT_MS);

  await new Promise((r) => setTimeout(r, 2000));
  const after = await cdpEval(probeExpr, CDP_TIMEOUT_MS);
  if (!after?.hasStore || !after?.hasCb) {
    throw new Error(`CommandBuilder not mounted on BotGhost tab: ${JSON.stringify(after)}`);
  }
  return after;
}

async function scanBotGhostInventory() {
  const raw = await cdpEval(`(() => {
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
          groupId: item.groupId ?? null,
          enabled: item.enabled !== false,
          compressed_tree: item.compressed_tree,
        }));
    };
    return JSON.stringify({
      exportedAt: new Date().toISOString(),
      botId: bot.id || null,
      botName: bot.name || null,
      last_save: bot.last_save || null,
      slash: normalizeList(bot.commands?.slash?.commands, 'slash'),
      custom: normalizeList(bot.commands?.custom_commands?.commands, 'custom'),
      event: normalizeList(bot.commands?.custom_events?.events, 'event'),
    });
  })()`, CDP_TIMEOUT_MS);
  return JSON.parse(raw);
}

async function deployCommandViaHardenedCDP({ groupId = GA_GROUP_ID, name, elements }) {
  const payloadJson = JSON.stringify({ kind: 'slash', name, groupId, elements });
  const browserFn = async (jsonStr) => {
    const cfg = JSON.parse(jsonStr);
    const rootEl = document.getElementById('root') || document.body;
    const rk = Object.keys(rootEl).find((k) => k.startsWith('__reactContainer') || k.startsWith('__reactFiber'));
    if (!rk) return { ok: false, error: 'No react root' };
    const q = [rootEl[rk]];
    const seen = new Set();
    let store = null;
    let cb = null;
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
    if (!store || !cb) return { ok: false, error: 'Missing store or CommandBuilder' };

    const listInit = store.getState().data.bot.commands.slash?.commands || [];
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
    if (targetIdx === null) return { ok: false, error: `Command /${cfg.name} not found in Redux` };

    cb.props.setBuilderMode({
      mode: 'command',
      components: { Guild: true, Channel: true, User: true, Member: true, Interaction: true },
    });
    cb.props.setBuilderIndex(targetIdx);
    store.dispatch({ type: 'SET_GROUP_ID', payload: cfg.groupId ?? null });
    cb.props.setSelected(null);
    cb.props.setElements(cfg.elements);
    await new Promise((r) => setTimeout(r, 350));

    const fitBtn = document.querySelector('.react-flow__controls-fitview');
    if (fitBtn) fitBtn.click();
    await new Promise((r) => setTimeout(r, 150));

    const firstTestNode = cfg.elements.find((e) => e.type === 'action' || e.type === 'condition');
    if (firstTestNode) {
      cb.props.setSelected(String(firstTestNode.id));
      await new Promise((r) => setTimeout(r, 80));
      cb.props.setSelected(null);
      await new Promise((r) => setTimeout(r, 80));
    }

    const probBtn = [...document.querySelectorAll('button')].find((b) => /Problems|No problems/i.test(b.innerText || ''));
    const probText = probBtn ? probBtn.innerText.trim().replace(/\s+/g, ' ') : null;
    const canSave = cb.validateSave();

    if (!canSave || (probText && /Problems\s+[1-9]/.test(probText))) {
      return { ok: false, blocked: true, canSave, probText };
    }

    const beforeSave = store.getState().data.bot.last_save;
    let saveBtn = null;
    for (let w = 0; w < 15; w++) {
      saveBtn = [...document.querySelectorAll('button')].find((b) => /^Save Command$/i.test((b.innerText || '').trim()));
      if (saveBtn) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    if (saveBtn) {
      await new Promise((r) => setTimeout(r, 250));
      saveBtn.click();
    } else if (typeof cb.save === 'function') {
      await cb.save();
    } else {
      return { ok: false, error: 'Save button not found', canSave, probText };
    }

    for (let i = 0; i < 160; i++) {
      await new Promise((r) => setTimeout(r, 250));
      const st = store.getState();
      if (st.data.bot.last_save !== beforeSave) {
        let saveRequired = st.builder.builderSaveRequired ?? st.builder.saveRequired ?? false;
        for (let settle = 0; settle < 8 && saveRequired !== false; settle++) {
          await new Promise((r) => setTimeout(r, 250));
          const stSettle = store.getState();
          saveRequired = stSettle.builder.builderSaveRequired ?? stSettle.builder.saveRequired ?? false;
        }
        const stDone = store.getState();
        const postList = stDone.data.bot.commands.slash?.commands || [];
        const saved = Array.isArray(postList)
          ? postList.find((x) => x && x.name === cfg.name)
          : Object.values(postList || {}).find((x) => x && x.name === cfg.name);
        if (!saved?.compressed_tree) return { ok: false, error: 'Saved item missing compressed_tree' };
        return {
          ok: (stDone.builder.builderSaveRequired ?? stDone.builder.saveRequired ?? false) === false,
          name: cfg.name,
          probText,
          canSave: cb.validateSave(),
          builderSaveRequired: stDone.builder.builderSaveRequired ?? stDone.builder.saveRequired ?? false,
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
    throw new Error(`CDP deploy failed for /${name}: ${JSON.stringify(res)}`);
  }
  if (res.canSave !== true || res.builderSaveRequired !== false || !/No problems/i.test(res.probText || '')) {
    throw new Error(`UI post-save assertion failed for /${name}: ${JSON.stringify(res)}`);
  }
  const decomp = JSON.parse(LZString.decompressFromBase64(res.compressed_tree) || 'null');
  const check = assertStrictWave5BGraph(decomp, `saved:/${name}`);
  if (!check.ok) {
    throw new Error(`Post-save cloud verification failed for /${name}: ${check.errors.join('; ')}`);
  }
  return {
    ok: true,
    name: res.name,
    probText: res.probText,
    canSave: res.canSave,
    builderSaveRequired: res.builderSaveRequired,
    beforeSave: res.beforeSave,
    afterSave: res.afterSave,
    decompressedCount: decomp.length,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const doApply = args.includes('--apply');
  const offlineDryRun = args.includes('--offline-dry-run');
  const dryRun = !doApply;

  let inventory = null;
  let sourceMode = 'offline-dry-run';

  if (offlineDryRun) {
    const backupPath = path.join(ROOT, DEFAULT_BACKUP_REL_PATH);
    inventory = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
    sourceMode = 'offline-dry-run';
  } else if (doApply) {
    await ensureBuilderMounted20s();
    inventory = await scanBotGhostInventory();
    const bakPath = path.join(ROOT, PRE_APPLY_BACKUP_REL_PATH);
    fs.mkdirSync(path.dirname(bakPath), { recursive: true });
    fs.writeFileSync(bakPath, JSON.stringify(inventory, null, 2), 'utf8');
    sourceMode = 'live-cdp-apply';
  } else {
    const cdpLive = await isEdgeCdpOnline();
    if (cdpLive) {
      await ensureBuilderMounted20s();
      inventory = await scanBotGhostInventory();
      sourceMode = 'live-cdp-dry-run';
    } else {
      const backupPath = path.join(ROOT, DEFAULT_BACKUP_REL_PATH);
      inventory = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
      sourceMode = 'dry-run-offline-fallback';
    }
  }

  const plan = buildPatchedWave5BFromInventory(inventory);
  const summary = {
    mode: dryRun ? 'dry-run' : 'apply',
    sourceMode,
    ok: plan.ok,
    errors: plan.errors,
    commands: Object.fromEntries(
      Object.entries(plan.commands).map(([k, v]) => [
        k,
        {
          beforeCount: v.beforeCount,
          afterCount: v.afterCount,
          changed: v.changed,
          idempotent: v.idempotent,
          compressedSizeBytes: v.compressedSizeBytes,
          validationErrors: v.validationErrors,
        },
      ]),
    ),
  };

  if (!plan.ok) {
    console.error(JSON.stringify(summary, null, 2));
    process.exit(1);
  }

  if (doApply) {
    const saved = {};
    for (const cmdName of ['cauca', 'exchange', 'shop']) {
      const entry = plan.commands[cmdName];
      await ensureBuilderMounted20s();
      saved[cmdName] = await deployCommandViaHardenedCDP({
        groupId: entry.meta.groupId || GA_GROUP_ID,
        name: cmdName,
        elements: entry.elements,
      });
    }
    const postInventory = await scanBotGhostInventory();
    const postCheck = buildPatchedWave5BFromInventory(postInventory);
    summary.saved = saved;
    summary.postApplyZeroPendingChanges = Object.values(postCheck.commands).every((c) => !c.changed);
    if (!postCheck.ok || !summary.postApplyZeroPendingChanges) {
      console.error(JSON.stringify(summary, null, 2));
      process.exit(1);
    }
  }

  console.log(JSON.stringify(summary, null, 2));
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  main().catch((err) => {
    console.error('[deploy_v2_3_pond_and_exchange_botghost ERROR]', err);
    process.exit(1);
  });
}
