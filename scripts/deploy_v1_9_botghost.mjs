/**
 * scripts/deploy_v1_9_botghost.mjs
 * Triển khai SuMi Family Ver 1.9 lên BotGhost Dashboard qua Edge CDP (9222):
 *   1. Lệnh mới (Components V2 + {user_id} + {option_*} + attachUpdateAckBranch): /bet, /dungeon, /use, /autofarm
 *   2. Cập nhật: /updates (v1.9 • +1.500 LT • +200 LQ • +5 TT), /farm (plantAll),
 *      /roll (Tay Hắc Ám nút đỏ dùng {user_id}), /explorer (.success guard & map power), /inv (giữ nút Bộ 1/2/3),
 *      AI Mention (v1.9 — KHÔNG nhắc minigame 45%/55%), Global Sweep ACK button -> Xác Nhận v1.9 (+Quà).
 */
import WebSocket from 'ws';
globalThis.WebSocket = WebSocket;

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import LZString from 'lz-string';
import {
  GraphBuilder,
  cdpEval,
  deployViaCDP,
  validateGraph,
  validateRegexSafety,
  attachUpdateAckBranch,
} from './ga_builder_lib.mjs';
import { em, emId } from '../src/config/emojiHelper.js';

const PROFILE_GROUP_ID = '1782127263978';
const BACKEND_BASE = 'https://sumi-profile-backend.onrender.com';
const AI_MENTION_INT_ID = '4cc5db30-029c-4a55-86e6-6e6850012afd';
const AUTHOR_ONLY_MSG = 'Chỉ người gọi lệnh mới được thao tác trên bảng này! Hãy tự gọi lệnh của bạn nhé.';
const ACK_BTN_V19 = 'Xác Nhận v1.9 (+Quà)';
const DRY_RUN = process.argv.includes('--dry-run');

const CUSTOM_EMOJIS_RAW = JSON.parse(
  fs.readFileSync(new URL('../src/config/custom_emojis.json', import.meta.url), 'utf8'),
);

function uidId(name, fallbackKey = 'su_sparkle') {
  return CUSTOM_EMOJIS_RAW[name]?.id || CUSTOM_EMOJIS_RAW[fallbackKey]?.id || emId(fallbackKey) || '';
}

class V19GraphBuilder extends GraphBuilder {
  constructor() {
    super();
    this._v2Seq = 0;
  }

  _nextCompId(prefix) {
    this._v2Seq += 1;
    return `comp_v19_${prefix}_${this._v2Seq}`;
  }

  v2CardMessage(id, {
    accentColor = '#8b5cf6',
    topText = '',
    thumbnailUrl = '',
    bodyText = '',
    imageUrl = '',
    actionRows = [],
    target = { reply: true },
    editId = null,
    action_id = null,
    ephemeral = false,
  }, { x = 0, y = 0 } = {}) {
    const containerId = this._nextCompId('cnt');
    const v2Components = [
      {
        id: containerId,
        type: 'container',
        parent_id: null,
        data: { accent_color: accentColor || '', spoiler: false },
      },
    ];

    if (thumbnailUrl && String(thumbnailUrl).trim()) {
      const secId = this._nextCompId('sec');
      v2Components.push(
        { id: secId, type: 'section', parent_id: containerId, data: {} },
        { id: this._nextCompId('txt'), type: 'text', parent_id: secId, data: { content: String(topText || 'SuMi Family'), allowed_mentions: [] } },
        { id: this._nextCompId('thm'), type: 'thumbnail', parent_id: secId, data: { url: String(thumbnailUrl).trim(), description: '', spoiler: false } },
      );
    } else {
      v2Components.push({
        id: this._nextCompId('txt'),
        type: 'text',
        parent_id: containerId,
        data: { content: String(topText || 'SuMi Family'), allowed_mentions: [] },
      });
    }

    if (bodyText && String(bodyText).trim()) {
      v2Components.push(
        { id: this._nextCompId('sep'), type: 'separator', parent_id: containerId, data: { spacing: 'SMALL', divider: 'true' } },
        { id: this._nextCompId('txt'), type: 'text', parent_id: containerId, data: { content: String(bodyText), allowed_mentions: [] } },
      );
    }

    if (imageUrl && String(imageUrl).trim()) {
      v2Components.push(
        { id: this._nextCompId('sep'), type: 'separator', parent_id: containerId, data: { spacing: 'SMALL', divider: 'true' } },
        {
          id: this._nextCompId('gal'),
          type: 'media_gallery',
          parent_id: containerId,
          data: { items: [{ url: String(imageUrl).trim(), description: '', spoiler: false }] },
        },
      );
    }

    const createdChildren = [];
    actionRows.forEach((rowItems, rowIdx) => {
      if (!Array.isArray(rowItems) || rowItems.length === 0) return;
      const rowId = this._nextCompId(`row${rowIdx}`);
      v2Components.push({ id: rowId, type: 'action_row', parent_id: null, data: { components: [] } });

      rowItems.forEach((item, colIdx) => {
        const compId = item.v2ComponentId || this._nextCompId(item.kind === 'select' ? 'sel' : 'btn');
        if (item.kind === 'select') {
          if (!Array.isArray(item.basic_options) || item.basic_options.length === 0 || item.basic_options.length > 25) {
            throw new Error(`V2 select "${item.nodeId}" must have 1..25 options`);
          }
          const selData = {
            type: 'adv_select_menu',
            menu_type: 'basic',
            multiselect: false,
            minOptions: '1',
            maxOptions: '1',
            basic_options: item.basic_options.map((o) => ({
              label: String(o.label).slice(0, 95),
              description: String(o.description || '').slice(0, 95),
              emoji_id: o.emoji_id ? String(o.emoji_id) : '',
              value: String(o.value).slice(0, 95),
            })),
            type_options: {},
            validated: true,
            customVariableName: item.customVariableName,
            v2ComponentId: compId,
            placeholder: String(item.placeholder || 'Chọn một mục...').slice(0, 140),
            showReplies: item.showReplies || 'hide',
            ...(item.who_can_press ? {
              who_can_press: item.who_can_press,
              ...(item.who_can_press === 'user' ? { who_can_press_message: item.who_can_press_message || AUTHOR_ONLY_MSG } : {}),
            } : {}),
          };
          const nodeOpts = { title: 'Select Menu', description: 'ComponentsV2 select_menu', v2ComponentId: compId, v2ParentId: rowId };
          v2Components.push({ id: compId, type: 'select_menu', parent_id: rowId, data: { node_options: nodeOpts, data: selData, __selected: false } });
          const childNodeId = item.nodeId || `v2_sel_${compId}`;
          this._addNode({
            id: childNodeId,
            type: 'advMessageSelectMenu',
            draggable: true,
            position: { x: x + colIdx * 240, y: y + 160 + rowIdx * 90 },
            width: 260,
            height: 82,
            data: { node_options: nodeOpts, data: selData, __selected: false },
          });
          this._addEdge({
            source: id,
            sourceHandle: 'components_source',
            target: childNodeId,
            type: 'step',
            animated: false,
            arrowHeadType: 'arrowclosed',
            id: `reactflow__edge-${id}components_source-${childNodeId}`,
          });
          createdChildren.push({ kind: 'select', nodeId: childNodeId, compId });
        } else {
          const isLink = item.style === 'LINK' || Boolean(item.URL);
          const btnData = {
            type: 'button',
            label: String(item.label).slice(0, 80),
            style: isLink ? 'LINK' : (item.style || 'SECONDARY'),
            v2ComponentId: compId,
            validated: true,
            ...(isLink ? { URL: String(item.URL) } : {
              showReplies: item.showReplies || 'hide',
              ...(item.who_can_press ? {
                who_can_press: item.who_can_press,
                ...(item.who_can_press === 'user' ? { who_can_press_message: item.who_can_press_message || AUTHOR_ONLY_MSG } : {}),
              } : {}),
            }),
            ...(item.emoji_id ? { emoji_id: String(item.emoji_id) } : {}),
          };
          const nodeOpts = { title: 'Button', description: 'ComponentsV2 button', v2ComponentId: compId, v2ParentId: rowId };
          v2Components.push({ id: compId, type: 'button', parent_id: rowId, data: { node_options: nodeOpts, data: btnData, __selected: false } });
          if (!isLink) {
            const childNodeId = item.nodeId || `v2_btn_${compId}`;
            this._addNode({
              id: childNodeId,
              type: 'advMessageButton',
              draggable: true,
              position: { x: x + (colIdx - 1) * 230, y: y + 160 + rowIdx * 90 },
              width: 240,
              height: 80,
              data: { node_options: nodeOpts, data: btnData, __selected: false },
            });
            this._addEdge({
              source: id,
              sourceHandle: 'components_source',
              target: childNodeId,
              type: 'step',
              animated: false,
              arrowHeadType: 'arrowclosed',
              id: `reactflow__edge-${id}components_source-${childNodeId}`,
            });
            createdChildren.push({ kind: 'button', nodeId: childNodeId, compId, item });
          }
        }
      });
    });

    if (v2Components.length > 40) {
      throw new Error(`V2 message "${id}" exceeds 40 components (${v2Components.length})`);
    }

    const isEdit = Boolean(editId);
    const resolvedActionId = isEdit ? editId : undefined;
    const resolvedEditId = !isEdit && action_id ? action_id : undefined;

    const msgData = {
      type: 'advanced_message',
      useComponentsV2: true,
      ephemeral: Boolean(ephemeral),
      target: isEdit ? { editId } : target,
      messageType: 'basic',
      message: { content: '', embeds: [] },
      components: [],
      componentsV2Data: { version: 2, components: v2Components },
      reactions: '',
    };
    if (resolvedEditId) msgData.editId = resolvedEditId;
    if (resolvedActionId) msgData.action_id = resolvedActionId;

    this.act(id, 'advanced_message', msgData, { x, y });
    return { msgId: id, children: createdChildren };
  }
}

function apiAction(gb, id, name, method, url, rawBody = '', pos = { x: 0, y: 0 }) {
  const isPost = method === 'POST';
  return gb.act(id, 'api_action', {
    name,
    ephemeral: false,
    request_options: {
      method,
      url,
      headers: isPost
        ? [{ key: 'Content-Type', value: 'application/json' }, { key: 'x-api-key', value: '{SECRET_BACKEND_KEY}' }]
        : [],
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
        ...(isPost ? { bodyMode: 'raw', contentType: 'application/json' } : {}),
        failOnError: false,
      },
    },
  }, pos);
}

function embedMsg(gb, id, {
  title = '',
  description = '',
  color = '#8b5cf6',
  footer = '',
  imageUrl = '',
  fields = [],
  ephemeral = false,
  target = { reply: true },
  action_id = '',
  editId = '',
} = {}, pos = { x: 0, y: 0 }) {
  const isEdit = Boolean(editId);
  const resolvedActionId = isEdit ? editId : undefined;
  const resolvedEditId = !isEdit && action_id ? action_id : undefined;
  return gb.act(id, 'advanced_message', {
    messageType: 'basic',
    useComponentsV2: false,
    ephemeral,
    ...(resolvedActionId ? { action_id: resolvedActionId } : {}),
    ...(resolvedEditId ? { editId: resolvedEditId } : {}),
    target: isEdit ? { editId } : target,
    message: {
      content: '',
      embeds: [{
        title: title || '',
        description: description || '',
        color,
        timestamp: false,
        author: { name: '', iconURL: '', url: '' },
        footer: footer ? { text: footer, iconURL: '' } : { text: '', iconURL: '' },
        image: { url: imageUrl || '' },
        thumbnail: { url: '' },
        fields,
      }],
    },
  }, pos);
}

function btnCfg(label, style, emojiKey, row = '1', weight = '1', showReplies = 'hide', whoCanPress = 'user') {
  const emoji_id = emojiKey ? uidId(emojiKey, 'su_sparkle') : '';
  return {
    label,
    style,
    emoji_id: emoji_id || undefined,
    row: String(row),
    weight: String(weight),
    orderComponent: true,
    showReplies,
    who_can_press: whoCanPress,
    ...(whoCanPress === 'user' ? { who_can_press_message: AUTHOR_ONLY_MSG } : {}),
  };
}

function modalAct(gb, id, {
  modalId,
  title,
  label,
  variable = 'amt',
  placeholder = 'Nhập số lượng...',
  defaultValue = '1',
  minLength = '1',
  maxLength = '6',
}, pos = { x: 0, y: 0 }) {
  return gb.act(id, 'modal', {
    modal_id: modalId,
    modal_settings: {
      title: String(title).slice(0, 45),
      components: [{
        label: String(label).slice(0, 45),
        variable,
        maxLength: String(maxLength),
        minLength: String(minLength),
        placeholder: String(placeholder).slice(0, 100),
        required: true,
        inputStyle: 'SHORT',
        defaultValue: String(defaultValue),
        hidden: '',
      }],
    },
    ephemeral: false,
    validated: true,
    linked: true,
  }, pos);
}

function buildBetCommand() {
  const gb = new V19GraphBuilder();
  const root = gb.rootSlash('bet', 'Đấu Trường Cá Cược Huyền Vũ (/bet) — Cược Bot 3p/phiên & Đổi Chip -10%', { ephemeral: false });
  gb.errorHandlerWait();
  gb.option('cua', 'string', 'Cửa cược nhanh (A hoặc B)', {
    required: false,
    choices: ['A', 'B'],
    x: 420, y: -40,
  });
  gb.option('so_chip', 'string', 'Số Chip cược nhanh (50–5000)', { required: false, x: 420, y: 60 });

  const ackMsg = gb.v2CardMessage('bet_ack_msg', {
    accentColor: '#8b5cf6',
    topText: '## Đang mở Đấu Trường Cá Cược Huyền Vũ...\n• Đang tải thông số phiên cược & trang bị 2 cửa...',
    action_id: 'bet_hub_msg_id',
  }, { x: 0, y: 120 });
  gb.link(root, ackMsg.msgId);

  const { condId: condQuick, yes: yesQuick, no: noQuick } = gb.cmp('bet_cond_quick', '{option_cua}', '^[AB]$', 'matches_pattern', { ignoreCase: true }, { x: 0, y: 240 });
  gb.link(ackMsg.msgId, condQuick);

  const quickApi = apiAction(gb, 'bet_quick_api', 'bet_res', 'POST', `${BACKEND_BASE}/api/bet/wager`, JSON.stringify({
    userId: '{user_id}', side: '{option_cua}', amount: '{option_so_chip}',
  }), { x: -320, y: 340 });
  const quickMsg = gb.v2CardMessage('bet_quick_msg', {
    accentColor: '#8b5cf6',
    topText: '{bet_res.response.top_text}',
    thumbnailUrl: '{bet_res.response.thumbnail_url}',
    bodyText: '{bet_res.response.body_text}',
    imageUrl: '{bet_res.response.image_url}',
    editId: 'bet_hub_msg_id',
  }, { x: -320, y: 500 });
  gb.chain([yesQuick, quickApi]);
  const noAckQ = attachUpdateAckBranch(gb, 'bet_q', quickApi, 'bet_res', { editId: 'bet_hub_msg_id', x: -320, y: 420 });
  gb.link(noAckQ, quickMsg.msgId);

  const hubApi = apiAction(gb, 'bet_hub_api', 'bet_hub', 'GET', `${BACKEND_BASE}/api/bet/hub/{user_id}`, '', { x: 260, y: 340 });
  const betRows = [
    [
      { kind: 'button', nodeId: 'bet_btn_conv_lt', label: 'Đổi LT → Chip', style: 'SUCCESS', emoji_id: uidId('bet_chip', 'su_coin'), showReplies: 'show', who_can_press: 'user' },
      { kind: 'button', nodeId: 'bet_btn_cash_lt', label: 'Rút Chip → LT', style: 'SECONDARY', emoji_id: uidId('su_linhthach', 'su_coin'), showReplies: 'show', who_can_press: 'user' },
      { kind: 'button', nodeId: 'bet_btn_hist', label: 'Lịch Sử Cược', style: 'SECONDARY', emoji_id: uidId('su_wiki_scroll', 'su_sparkle'), showReplies: 'show', who_can_press: 'user' },
      { kind: 'button', nodeId: 'bet_btn_ref', label: 'Làm Mới Phiên', style: 'SECONDARY', emoji_id: uidId('su_arena', 'su_sparkle'), showReplies: 'show', who_can_press: 'user' },
    ],
    [
      { kind: 'button', nodeId: 'bet_btn_a', label: 'Cược Cửa A', style: 'PRIMARY', emoji_id: uidId('su_crossed_swords', 'su_sparkle'), showReplies: 'show', who_can_press: 'user' },
      { kind: 'button', nodeId: 'bet_btn_b', label: 'Cược Cửa B', style: 'PRIMARY', emoji_id: uidId('su_crossed_swords', 'su_sparkle'), showReplies: 'show', who_can_press: 'user' },
    ],
    [
      {
        kind: 'select',
        nodeId: 'bet_shop_sel',
        placeholder: 'Quầy Đổi Chip (-10% & Thẻ Thiện Cảm)',
        customVariableName: 'bet_shop_item',
        showReplies: 'show',
        who_can_press: 'user',
        basic_options: [
          { label: 'Thẻ Thiện Cảm Linh Thú (3500 Chip)', value: 'pet_bond_card', description: '+250đ Thiện Cảm không trần ngày (1/ngày)', emoji_id: uidId('pet_bond_card') },
          { label: 'Tinh Thạch Nâng Sao (-10% = 90 Chip)', value: 'pet_star_stone', description: 'Giới hạn 5/ngày', emoji_id: uidId('pet_star_stone') },
          { label: 'Đá Khắc Ấn (-10% = 135 Chip)', value: 'enchant_stone', description: 'Giới hạn 5/ngày', emoji_id: uidId('enchant_stone') },
          { label: 'Vé Rèn Pháp Bảo (-10% = 72 Chip)', value: 'gacha_ticket_equip', description: 'Giới hạn 5/ngày', emoji_id: uidId('gacha_ticket_equip') },
          { label: 'Vé Triệu Hồi Linh Thú (-10% = 72 Chip)', value: 'gacha_ticket_pet', description: 'Giới hạn 5/ngày', emoji_id: uidId('gacha_ticket_pet') },
          { label: 'Vé Khai Mở Linh Vực (-10% = 81 Chip)', value: 'gacha_ticket_domain', description: 'Giới hạn 5/ngày', emoji_id: uidId('gacha_ticket_domain') },
          { label: 'Thẻ Reset Lượt Tháp (-10% = 180 Chip)', value: 'tower_reset_card', description: 'Giới hạn 2/ngày', emoji_id: uidId('tower_reset_card') },
        ],
      },
    ],
  ];

  const hubMsg = gb.v2CardMessage('bet_hub_msg', {
    accentColor: '#8b5cf6',
    topText: '{bet_hub.response.top_text}',
    thumbnailUrl: '{bet_hub.response.thumbnail_url}',
    bodyText: '{bet_hub.response.body_text}',
    imageUrl: '{bet_hub.response.image_url}',
    actionRows: betRows,
    editId: 'bet_hub_msg_id',
  }, { x: 260, y: 500 });

  gb.chain([noQuick, hubApi]);
  const noAckH = attachUpdateAckBranch(gb, 'bet_h', hubApi, 'bet_hub', { editId: 'bet_hub_msg_id', x: 260, y: 420 });
  gb.link(noAckH, hubMsg.msgId);

  const actSpecs = [
    {
      id: 'bet_btn_conv_lt',
      modal: { modalId: 'bet_m_conv_lt', title: 'Đổi Linh Thạch → Chip', label: 'Số Linh Thạch muốn đổi (tối thiểu 10)', variable: 'amt', placeholder: 'Ví dụ: 500, 2000, 10000', defaultValue: '500', minLength: '2', maxLength: '7' },
      method: 'POST', url: '/api/bet/convert', body: { userId: '{user_id}', direction: 'lt_to_chip', amount: '{bet_m_conv_lt.amt}' }, eph: false, showImg: false,
    },
    {
      id: 'bet_btn_cash_lt',
      modal: { modalId: 'bet_m_cash_lt', title: 'Rút Chip → Linh Thạch', label: 'Số Chip muốn rút về LT (tối thiểu 10)', variable: 'amt', placeholder: 'Ví dụ: 500, 2000, 5000', defaultValue: '500', minLength: '2', maxLength: '7' },
      method: 'POST', url: '/api/bet/convert', body: { userId: '{user_id}', direction: 'chip_to_lt', amount: '{bet_m_cash_lt.amt}' }, eph: false, showImg: false,
    },
    {
      id: 'bet_btn_a',
      modal: { modalId: 'bet_m_a', title: 'Đặt Cược Cửa A', label: 'Số Chip đặt Cửa A (50 - 5000)', variable: 'amt', placeholder: 'Min: 50 • Max: 5000', defaultValue: '500', minLength: '2', maxLength: '4' },
      method: 'POST', url: '/api/bet/wager', body: { userId: '{user_id}', side: 'A', amount: '{bet_m_a.amt}' }, eph: false, showImg: false,
    },
    {
      id: 'bet_btn_b',
      modal: { modalId: 'bet_m_b', title: 'Đặt Cược Cửa B', label: 'Số Chip đặt Cửa B (50 - 5000)', variable: 'amt', placeholder: 'Min: 50 • Max: 5000', defaultValue: '500', minLength: '2', maxLength: '4' },
      method: 'POST', url: '/api/bet/wager', body: { userId: '{user_id}', side: 'B', amount: '{bet_m_b.amt}' }, eph: false, showImg: false,
    },
    { id: 'bet_btn_ref', method: 'GET', url: '/api/bet/hub/{user_id}', eph: false, showImg: true },
    { id: 'bet_btn_hist', method: 'GET', url: '/api/bet/history/{user_id}', eph: true, showImg: false },
  ];

  actSpecs.forEach((bs, i) => {
    const x = -300 + i * 210;
    const varName = `bet_act_${i}`;
    const api = apiAction(gb, `${bs.id}_api`, varName, bs.method, `${BACKEND_BASE}${bs.url}`, bs.body ? JSON.stringify(bs.body) : '', { x, y: 800 });
    const msg = bs.eph
      ? gb.v2CardMessage(`${bs.id}_msg`, {
          accentColor: '#8b5cf6',
          topText: `{${varName}.response.top_text}`,
          thumbnailUrl: `{${varName}.response.thumbnail_url}`,
          ephemeral: true,
        }, { x, y: 950 })
      : gb.v2CardMessage(`${bs.id}_msg`, {
          accentColor: '#8b5cf6',
          topText: `{${varName}.response.top_text}`,
          thumbnailUrl: `{${varName}.response.thumbnail_url}`,
          bodyText: `{${varName}.response.body_text}`,
          ...(bs.showImg ? { imageUrl: `{${varName}.response.image_url}` } : {}),
          ephemeral: true,
        }, { x, y: 950 });

    if (bs.modal) {
      modalAct(gb, bs.modal.modalId, bs.modal, { x, y: 680 });
      gb.chain([bs.id, bs.modal.modalId, api, msg.msgId]);
    } else {
      gb.chain([bs.id, api, msg.msgId]);
    }
  });

  modalAct(gb, 'bet_m_shop', {
    modalId: 'bet_m_shop',
    title: 'Quầy Đổi Chip Huyền Vũ',
    label: 'Số lượng vật phẩm muốn đổi (1 - 10)',
    variable: 'qty',
    placeholder: 'Min: 1 • Max: 10',
    defaultValue: '1',
    minLength: '1',
    maxLength: '2',
  }, { x: 1020, y: 680 });

  const shopApi = apiAction(gb, 'bet_shop_api', 'bet_shop_res', 'POST', `${BACKEND_BASE}/api/bet/shop`, JSON.stringify({
    userId: '{user_id}', itemId: '{bet_shop_item}', quantity: '{bet_m_shop.qty}',
  }), { x: 1020, y: 800 });
  const shopMsg = embedMsg(gb, 'bet_shop_msg', {
    title: '{bet_shop_res.response.title}',
    description: '{bet_shop_res.response.description}',
    color: '#10b981',
    ephemeral: true,
  }, { x: 1020, y: 950 });
  gb.chain(['bet_shop_sel', 'bet_m_shop', shopApi, shopMsg]);

  return { name: 'bet', kind: 'slash', groupId: PROFILE_GROUP_ID, enabled: true, elements: gb.elements() };
}

function buildDungeonCommand() {
  const gb = new V19GraphBuilder();
  const root = gb.rootSlash('dungeon', 'Bí Cảnh Cổ Mộ 12 Tầng (/dungeon) — 2 lượt/ngày, săn 1.000–4.000 LT & Đá Sao/Khắc Ấn', { ephemeral: false });
  gb.errorHandlerWait();
  const hubApi = apiAction(gb, 'dg_hub_api', 'dg_hub', 'GET', `${BACKEND_BASE}/api/dungeon/hub/{user_id}`, '', { x: 0, y: 120 });
  gb.link(root, hubApi);

  const hubCond = gb.cond('dg_init_state', 'comparison', { base_value: '{dg_hub.response.ui_state}', target: { self: true } }, { x: 0, y: 260 });
  const noAckDg = attachUpdateAckBranch(gb, 'dg_ack', hubApi, 'dg_hub', { x: 0, y: 190 });
  gb.link(noAckDg, hubCond);

  const bHub = gb.branch(hubCond, 'dg_b_hub', 'comparison', { type: 'equal_to', comparison_value: 'hub', ignoreCase: true, option: '', not: false }, { x: -450, y: 390 });
  const bDoors = gb.branch(hubCond, 'dg_b_doors', 'comparison', { type: 'equal_to', comparison_value: 'doors', ignoreCase: true, option: '', not: false }, { x: 0, y: 390 });
  const bBoss = gb.branch(hubCond, 'dg_b_boss', 'comparison', { type: 'equal_to', comparison_value: 'boss', ignoreCase: true, option: '', not: false }, { x: 450, y: 390 });
  const bEnded = gb.elseBranch(hubCond, 'dg_b_ended', 'comparison', { x: 850, y: 390 });

  // Helper: 1 unique Retreat + 1 unique Back-to-Hub API shared safely via unique branch-specific calls?
  // Note: BotGhost requires each api_action name to be unique, so we create 1 Retreat API (`dg_ret`) and 1 Boss Fight API (`dg_boss_fight`) and 1 Back API (`dg_back`).
  const retApi = apiAction(gb, 'dg_ret_api', 'dg_ret', 'POST', `${BACKEND_BASE}/api/dungeon/retreat`, JSON.stringify({ userId: '{user_id}' }), { x: 1400, y: 400 });
  const retMsg = gb.v2CardMessage('dg_ret_msg', {
    accentColor: '#6366f1',
    topText: '{dg_ret.response.top_text}',
    thumbnailUrl: '{dg_ret.response.thumbnail_url}',
    bodyText: '{dg_ret.response.body_text}',
    imageUrl: '{dg_ret.response.image_url}',
    editId: 'dg_main_msg_id',
  }, { x: 1400, y: 560 });
  gb.link(retApi, retMsg.msgId);

  const bossFightApi = apiAction(gb, 'dg_boss_fight_api', 'dg_boss_res', 'POST', `${BACKEND_BASE}/api/dungeon/door`, JSON.stringify({ userId: '{user_id}', doorIdx: 0 }), { x: 1050, y: 400 });
  const bossEndMsg = gb.v2CardMessage('dg_boss_end_msg', {
    accentColor: '#6366f1',
    topText: '{dg_boss_res.response.top_text}',
    thumbnailUrl: '{dg_boss_res.response.thumbnail_url}',
    bodyText: '{dg_boss_res.response.body_text}',
    imageUrl: '{dg_boss_res.response.image_url}',
    editId: 'dg_main_msg_id',
  }, { x: 1050, y: 580 });
  gb.link(bossFightApi, bossEndMsg.msgId);

  // 1. Hub Screen (idle): ONLY 1 button "Tiến Vào Bí Cảnh"
  const hubMsg = gb.v2CardMessage('dg_hub_msg', {
    accentColor: '#6366f1',
    topText: '{dg_hub.response.top_text}',
    thumbnailUrl: '{dg_hub.response.thumbnail_url}',
    bodyText: '{dg_hub.response.body_text}',
    imageUrl: '{dg_hub.response.image_url}',
    actionRows: [[
      { kind: 'button', nodeId: 'dg_btn_enter', label: 'Tiến Vào Bí Cảnh', style: 'SUCCESS', emoji_id: uidId('dungeon_portal', 'su_portal'), showReplies: 'hide', who_can_press: 'user' },
    ]],
    action_id: 'dg_main_msg_id',
  }, { x: -450, y: 520 });
  gb.link(bHub, hubMsg.msgId);

  const startApi = apiAction(gb, 'dg_start_api', 'dg_start', 'POST', `${BACKEND_BASE}/api/dungeon/start`, JSON.stringify({ userId: '{user_id}' }), { x: -450, y: 720 });
  gb.link('dg_btn_enter', startApi);

  // Initial Boss & Ended screens (direct reply with action_id)
  const initBossMsg = gb.v2CardMessage('dg_init_boss_msg', {
    accentColor: '#dc2626',
    topText: '{dg_hub.response.top_text}',
    thumbnailUrl: '{dg_hub.response.thumbnail_url}',
    bodyText: '{dg_hub.response.body_text}',
    imageUrl: '{dg_hub.response.image_url}',
    actionRows: [[
      { kind: 'button', nodeId: 'dg_btn_fight_init', label: 'Khiêu Chiến Trùm Cuối', style: 'DANGER', emoji_id: uidId('dg_boss_1', 'su_crossed_swords'), showReplies: 'hide', who_can_press: 'user' },
      { kind: 'button', nodeId: 'dg_btn_ret_init_boss', label: 'Rút Lui (Giữ 100%)', style: 'SECONDARY', emoji_id: uidId('su_shield', 'su_sparkle'), showReplies: 'hide', who_can_press: 'user' },
    ]],
    action_id: 'dg_main_msg_id',
  }, { x: 450, y: 520 });
  gb.link(bBoss, initBossMsg.msgId);
  gb.link('dg_btn_fight_init', bossFightApi);
  gb.link('dg_btn_ret_init_boss', retApi);

  const endedStaticMsg = gb.v2CardMessage('dg_ended_init_msg', {
    accentColor: '#6366f1',
    topText: '{dg_hub.response.top_text}',
    thumbnailUrl: '{dg_hub.response.thumbnail_url}',
    bodyText: '{dg_hub.response.body_text}',
    imageUrl: '{dg_hub.response.image_url}',
    action_id: 'dg_main_msg_id',
  }, { x: 750, y: 520 });
  gb.link(bEnded, endedStaticMsg.msgId);

  // 2. Floor 1..11 Sequential Hops (1 unique API `dg_s{k}` + 1-click Cửa 1/2/3 buttons + Rút Lui)
  const MAX_HOPS = 11;
  const doorActionRow = (prefix) => ([
    { kind: 'button', nodeId: `${prefix}_d0`, label: 'Cửa 1', style: 'PRIMARY', emoji_id: uidId('dungeon_chest_buff', 'su_sparkle'), showReplies: 'hide', who_can_press: 'user' },
    { kind: 'button', nodeId: `${prefix}_d1`, label: 'Cửa 2', style: 'PRIMARY', emoji_id: uidId('dungeon_miniboss_sigil', 'su_sparkle'), showReplies: 'hide', who_can_press: 'user' },
    { kind: 'button', nodeId: `${prefix}_d2`, label: 'Cửa 3', style: 'PRIMARY', emoji_id: uidId('dungeon_portal', 'su_sparkle'), showReplies: 'hide', who_can_press: 'user' },
    { kind: 'button', nodeId: `${prefix}_ret`, label: 'Rút Lui (Giữ 100%)', style: 'DANGER', emoji_id: uidId('su_shield', 'su_sparkle'), showReplies: 'hide', who_can_press: 'user' },
  ]);
  const wireDoorButtons = (prefix, targetApiId, baseX, baseY) => {
    for (let idx = 0; idx < 3; idx++) {
      const setId = `${prefix}_set_${idx}`;
      gb.act(setId, 'set_unique_variable', { reference: 'dg_door_pick', value: String(idx), success_handles: false }, { x: baseX + (idx - 1) * 160, y: baseY });
      gb.link(`${prefix}_d${idx}`, setId);
      gb.link(setId, targetApiId);
    }
    gb.link(`${prefix}_ret`, retApi);
  };

  // Hop 0 from initial 'doors' (reads dg_hub) & from 'start' (reads dg_start), both converge onto dg_s0
  const initDoorsMsg = gb.v2CardMessage('dg_init_doors_msg', {
    accentColor: '#6366f1',
    topText: '{dg_hub.response.top_text}',
    thumbnailUrl: '{dg_hub.response.thumbnail_url}',
    bodyText: '{dg_hub.response.body_text}',
    imageUrl: '{dg_hub.response.image_url}',
    actionRows: [doorActionRow('dg_init')],
    action_id: 'dg_main_msg_id',
  }, { x: 0, y: 520 });
  gb.link(bDoors, initDoorsMsg.msgId);

  const startDoorsMsg = gb.v2CardMessage('dg_start_doors_msg', {
    accentColor: '#6366f1',
    topText: '{dg_start.response.top_text}',
    thumbnailUrl: '{dg_start.response.thumbnail_url}',
    bodyText: '{dg_start.response.body_text}',
    imageUrl: '{dg_start.response.image_url}',
    actionRows: [doorActionRow('dg_start')],
    editId: 'dg_main_msg_id',
  }, { x: -450, y: 980 });

  const startBossMsg = gb.v2CardMessage('dg_start_boss_msg', {
    accentColor: '#dc2626',
    topText: '{dg_start.response.top_text}',
    thumbnailUrl: '{dg_start.response.thumbnail_url}',
    bodyText: '{dg_start.response.body_text}',
    imageUrl: '{dg_start.response.image_url}',
    actionRows: [[
      { kind: 'button', nodeId: 'dg_btn_fight_st', label: 'Khiêu Chiến Trùm Cuối', style: 'DANGER', emoji_id: uidId('dg_boss_1', 'su_crossed_swords'), showReplies: 'hide', who_can_press: 'user' },
      { kind: 'button', nodeId: 'dg_btn_ret_st_boss', label: 'Rút Lui (Giữ 100%)', style: 'SECONDARY', emoji_id: uidId('su_shield', 'su_sparkle'), showReplies: 'hide', who_can_press: 'user' },
    ]],
    editId: 'dg_main_msg_id',
  }, { x: -200, y: 980 });
  gb.link('dg_btn_fight_st', bossFightApi);
  gb.link('dg_btn_ret_st_boss', retApi);

  const startEndMsg = gb.v2CardMessage('dg_start_end_msg', {
    accentColor: '#6366f1',
    topText: '{dg_start.response.top_text}',
    thumbnailUrl: '{dg_start.response.thumbnail_url}',
    bodyText: '{dg_start.response.body_text}',
    imageUrl: '{dg_start.response.image_url}',
    editId: 'dg_main_msg_id',
  }, { x: 40, y: 980 });

  const startCond = gb.cond('dg_start_cnd', 'comparison', { base_value: '{dg_start.response.ui_state}', target: { self: true } }, { x: -450, y: 840 });
  const sDoors = gb.branch(startCond, 'dg_s_doors', 'comparison', { type: 'equal_to', comparison_value: 'doors', ignoreCase: true, option: '', not: false }, { x: -580, y: 900 });
  const sBoss = gb.branch(startCond, 'dg_s_boss', 'comparison', { type: 'equal_to', comparison_value: 'boss', ignoreCase: true, option: '', not: false }, { x: -320, y: 900 });
  const sEnd = gb.elseBranch(startCond, 'dg_s_end', 'comparison', { x: -100, y: 900 });
  gb.link(startApi, startCond);
  gb.link(sDoors, startDoorsMsg.msgId);
  gb.link(sBoss, startBossMsg.msgId);
  gb.link(sEnd, startEndMsg.msgId);

  // Chain Hops 0..10: dg_s{k} -> dg_h{k}_cnd -> (doors: hop k+1 | boss: boss_s{k} | ended: end_s{k})
  let prevDoorPrefixes = ['dg_init', 'dg_start'];

  for (let k = 0; k < MAX_HOPS; k++) {
    const yBase = 1150 + k * 460;
    const varName = `dg_s${k}`;
    const api = apiAction(gb, `dg_s${k}_api`, varName, 'POST', `${BACKEND_BASE}/api/dungeon/door`, JSON.stringify({
      userId: '{user_id}', doorIdx: '{dg_door_pick}',
    }), { x: 0, y: yBase });
    prevDoorPrefixes.forEach((pfx, idx) => wireDoorButtons(pfx, api, -220 + idx * 440, yBase - 80));

    const cnd = gb.cond(`dg_h${k}_cnd`, 'comparison', { base_value: `{${varName}.response.ui_state}`, target: { self: true } }, { x: 0, y: yBase + 130 });
    gb.link(api, cnd);

    const brDoors = gb.branch(cnd, `dg_h${k}_to_doors`, 'comparison', { type: 'equal_to', comparison_value: 'doors', ignoreCase: true, option: '', not: false }, { x: -240, y: yBase + 220 });
    const brBoss = gb.branch(cnd, `dg_h${k}_to_boss`, 'comparison', { type: 'equal_to', comparison_value: 'boss', ignoreCase: true, option: '', not: false }, { x: 240, y: yBase + 220 });
    const brEnd = gb.elseBranch(cnd, `dg_h${k}_to_end`, 'comparison', { x: 560, y: yBase + 220 });

    const bossM = gb.v2CardMessage(`dg_boss_s${k}_msg`, {
      accentColor: '#dc2626',
      topText: `{${varName}.response.top_text}`,
      thumbnailUrl: `{${varName}.response.thumbnail_url}`,
      bodyText: `{${varName}.response.body_text}`,
      imageUrl: `{${varName}.response.image_url}`,
      actionRows: [[
        { kind: 'button', nodeId: `dg_fight_s${k}`, label: 'Khiêu Chiến Trùm Cuối', style: 'DANGER', emoji_id: uidId('dg_boss_1', 'su_crossed_swords'), showReplies: 'hide', who_can_press: 'user' },
        { kind: 'button', nodeId: `dg_ret_boss_s${k}`, label: 'Rút Lui (Giữ 100%)', style: 'SECONDARY', emoji_id: uidId('su_shield', 'su_sparkle'), showReplies: 'hide', who_can_press: 'user' },
      ]],
      editId: 'dg_main_msg_id',
    }, { x: 240, y: yBase + 330 });
    gb.link(brBoss, bossM.msgId);
    gb.link(`dg_fight_s${k}`, bossFightApi);
    gb.link(`dg_ret_boss_s${k}`, retApi);

    const endLogM = gb.v2CardMessage(`dg_end_s${k}_msg`, {
      accentColor: '#ef4444',
      topText: `{${varName}.response.top_text}`,
      thumbnailUrl: `{${varName}.response.thumbnail_url}`,
      bodyText: `{${varName}.response.body_text}`,
      imageUrl: `{${varName}.response.image_url}`,
      editId: 'dg_main_msg_id',
    }, { x: 560, y: yBase + 330 });
    gb.link(brEnd, endLogM.msgId);

    if (k < MAX_HOPS - 1) {
      const nextPrefix = `dg_h${k + 1}`;
      const nextMsg = gb.v2CardMessage(`dg_hop_${k + 1}_msg`, {
        accentColor: '#6366f1',
        topText: `{${varName}.response.top_text}`,
        thumbnailUrl: `{${varName}.response.thumbnail_url}`,
        bodyText: `{${varName}.response.body_text}`,
        imageUrl: `{${varName}.response.image_url}`,
        actionRows: [doorActionRow(nextPrefix)],
        editId: 'dg_main_msg_id',
      }, { x: -240, y: yBase + 330 });
      gb.link(brDoors, nextMsg.msgId);
      prevDoorPrefixes = [nextPrefix];
    } else {
      gb.link(brDoors, bossM.msgId);
    }
  }

  return { name: 'dungeon', kind: 'slash', groupId: PROFILE_GROUP_ID, enabled: true, elements: gb.elements() };
}

function buildUseCommand() {
  const gb = new V19GraphBuilder();
  const root = gb.rootSlash('use', 'Sử dụng vật phẩm tiêu hao, Thẻ Triệu Hồi Độc Nhất & Thẻ Thiện Cảm (/use)', { ephemeral: false });
  gb.errorHandlerWait();
  gb.option('vat_pham', 'string', 'Mã hoặc tên vật phẩm (vd: unique_selector_card, pet_bond_card)', { required: false, x: 420, y: -40 });
  gb.option('nhom', 'string', 'Nhóm nhận (tùy chọn, chỉ dùng cho Thẻ Độc Nhất / Thẻ Chọn Thần Thoại)', {
    required: false,
    choices: ['pet', 'weapon', 'gem', 'soul', 'domain', 'sense', 'realm'],
    x: 420, y: 60,
  });
  gb.option('so_luong', 'string', 'Số lượng muốn dùng (mặc định 1)', { required: false, x: 420, y: 160 });

  const itemApi = apiAction(gb, 'use_item_api', 'use_res', 'POST', `${BACKEND_BASE}/api/use/item`, JSON.stringify({
    userId: '{user_id}', itemId: '{option_vat_pham}', category: '{option_nhom}', quantity: '{option_so_luong}',
  }), { x: 0, y: 140 });
  const { condId: hasImgCond, yes: hasImgYes, no: hasImgNo } = gb.cmp('use_item_has_img', '{use_res.response.has_image}', 'true', 'equal_to', {}, { x: 0, y: 360 });
  const itemMsgImg = embedMsg(gb, 'use_item_msg_img', {
    title: '{use_res.response.title}',
    description: '{use_res.response.description}',
    imageUrl: '{use_res.response.image_url}',
    color: '#f59e0b',
    target: { reply: true },
  }, { x: -200, y: 560 });
  const itemMsg = embedMsg(gb, 'use_item_msg', {
    title: '{use_res.response.title}',
    description: '{use_res.response.description}',
    color: '#f59e0b',
    target: { reply: true },
  }, { x: 200, y: 560 });

  gb.link(root, itemApi);
  const noAckUi = attachUpdateAckBranch(gb, 'use_i', itemApi, 'use_res', { x: 0, y: 240 });
  gb.link(noAckUi, hasImgCond);
  gb.link(hasImgYes, itemMsgImg);
  gb.link(hasImgNo, itemMsg);

  return { name: 'use', kind: 'slash', groupId: PROFILE_GROUP_ID, enabled: true, elements: gb.elements() };
}

function buildAutofarmCommand() {
  const gb = new V19GraphBuilder();
  const root = gb.rootSlash('autofarm', 'Cấu hình tự động trồng lại hạt giống & trứng sau thu hoạch (/autofarm)', { ephemeral: false });
  gb.errorHandlerWait();
  gb.option('trang_thai', 'string', 'Bật hoặc Tắt tự động trồng lại', {
    required: false,
    choices: ['true', 'false'],
    x: 420, y: -40,
  });
  gb.option('hat_giong', 'string', 'Hạt giống Linh Điền mặc định', {
    required: false,
    choices: ['seed_linh_thao', 'seed_tien_thao', 'seed_than_moc'],
    x: 420, y: 60,
  });
  gb.option('trung', 'string', 'Trứng Linh Các mặc định', {
    required: false,
    choices: ['egg_linh_thu', 'egg_tien_thu', 'egg_than_thu'],
    x: 420, y: 160,
  });

  const { condId: afCond, yes: afYes, no: afNo } = gb.cmp('af_has_param', '{option_trang_thai}{option_hat_giong}{option_trung}', '', 'not_equal_to', {}, { x: 0, y: 120 });
  gb.link(root, afCond);

  const setApi = apiAction(gb, 'af_set_api', 'af_res', 'POST', `${BACKEND_BASE}/api/farm/autofarm`, JSON.stringify({
    userId: '{user_id}', enabled: '{option_trang_thai}', seedId: '{option_hat_giong}', eggId: '{option_trung}',
  }), { x: -220, y: 260 });
  const setMsg = embedMsg(gb, 'af_set_msg', {
    title: '{af_res.response.title}',
    description: '{af_res.response.description}',
    color: '#10b981',
  }, { x: -220, y: 460 });
  gb.chain([afYes, setApi]);
  const noAckAs = attachUpdateAckBranch(gb, 'af_s', setApi, 'af_res', { x: -220, y: 360 });
  gb.link(noAckAs, setMsg);

  const getApi = apiAction(gb, 'af_get_api', 'af_view', 'GET', `${BACKEND_BASE}/api/farm/autofarm/{user_id}`, '', { x: 220, y: 260 });
  const getMsg = embedMsg(gb, 'af_get_msg', {
    title: '{af_view.response.title}',
    description: '{af_view.response.description}',
    color: '#10b981',
  }, { x: 220, y: 460 });
  gb.chain([afNo, getApi]);
  const noAckAg = attachUpdateAckBranch(gb, 'af_g', getApi, 'af_view', { x: 220, y: 360 });
  gb.link(noAckAg, getMsg);

  return { name: 'autofarm', kind: 'slash', groupId: PROFILE_GROUP_ID, enabled: true, elements: gb.elements() };
}

function buildLinhThuCommand() {
  const gb = new V19GraphBuilder();
  const root = gb.rootSlash('linhthu', 'Quản lý kho Linh Thú: xem, sắp xếp, lật trang & chọn Pet xuất trận (Nâng Lv/Sao: dùng /upgrade)', { ephemeral: false });
  gb.errorHandlerWait();
  gb.option('hanh_dong', 'string', 'Chọn thao tác: list (Xem Kho & Thanh EXP) hoặc active (Xuất trận)', {
    required: true,
    choices: ['list', 'active'],
    x: 420, y: -40,
  });
  gb.option('linh_thu', 'string', 'Mã hoặc tên Linh Thú (vd: hoa_thach_nham_nham)', { required: false, x: 420, y: 60 });
  gb.option('trang', 'int', 'Số trang muốn mở nhanh (mặc định: 1)', { required: false, x: 420, y: 160 });

  const cond = gb.cond('lt_mode', 'comparison', { base_value: '{option_hanh_dong}', target: { self: true } }, { x: 0, y: 180 });
  const bActive = gb.branch(cond, 'lt_b_active', 'comparison', { type: 'equal_to', comparison_value: 'active', ignoreCase: true, option: '', not: false }, { x: -380, y: 320 });
  const bList = gb.elseBranch(cond, 'lt_b_list', 'comparison', { x: 240, y: 320 });
  gb.link(root, cond);

  // Active branch
  const actApi = apiAction(gb, 'lt_act_api', 'pet_act_res', 'POST', `${BACKEND_BASE}/api/pet/active`, JSON.stringify({
    userId: '{user_id}', petType: '{option_linh_thu}',
  }), { x: -380, y: 480 });
  gb.link(bActive, actApi);
  const actAck = attachUpdateAckBranch(gb, 'lt_a', actApi, 'pet_act_res', { x: -380, y: 620 });
  const actMsg = embedMsg(gb, 'lt_act_msg', {
    title: `${em('su_pet_paw')} XUẤT TRẬN LINH THÚ`,
    description: '{pet_act_res.response.message}',
    color: '#10b981',
  }, { x: -380, y: 780 });
  gb.link(actAck, actMsg);

  // List branch (Hop 0 + 6 unrolled edit-in-place hops)
  const listApi0 = apiAction(
    gb,
    'lt_list_api_0',
    'pet_list_0',
    'GET',
    `${BACKEND_BASE}/api/pet/{user_id}?page={option_trang}&username={encode_text[{user_displayName}]}&avatar={encode_text[{user_icon}]}`,
    '',
    { x: 240, y: 480 },
  );
  gb.link(bList, listApi0);
  const listAck0 = attachUpdateAckBranch(gb, 'lt_l0', listApi0, 'pet_list_0', { x: 240, y: 620 });

  const sortOptions = [
    { label: 'Chiến Lực Cao → Thấp (Mặc định)', description: 'Ưu tiên Pet chiến lực mạnh nhất lên đầu', emoji_id: uidId('su_crossed_swords'), value: 'power_desc' },
    { label: 'Phẩm Cao → Thấp', description: 'Thần Thoại → Tiên → Linh → Phàm', emoji_id: uidId('su_tier_mythic'), value: 'rarity_desc' },
    { label: 'Phẩm Thấp → Cao', description: 'Phàm → Linh → Tiên → Thần Thoại', emoji_id: uidId('su_tier_common'), value: 'rarity_asc' },
    { label: 'Cấp Độ (Lv) Cao → Thấp', description: 'Sắp theo cấp độ đã nâng', emoji_id: uidId('su_level_up'), value: 'level_desc' },
    { label: 'Số Sao (★) Cao → Thấp', description: 'Sắp theo bậc đột phá sao cao nhất', emoji_id: uidId('su_star_stone'), value: 'star_desc' },
    { label: 'Theo Nguyên Tố (Ngũ Hành)', description: 'Nhóm theo Kim • Mộc • Thủy • Hỏa • Thổ • Dị Tố', emoji_id: uidId('su_wiki_scroll'), value: 'element_asc' },
  ];

  const makeRowsForHop = (hop) => ([
    [{
      kind: 'select',
      nodeId: `lt_sel_sort_${hop}`,
      placeholder: 'Sắp xếp Linh Thú (Cao -> Thấp / Sao / Nguyên Tố)',
      customVariableName: `picked_lt_sort_${hop}`,
      basic_options: sortOptions,
      showReplies: 'hide',
      who_can_press: 'user',
    }],
    [
      { kind: 'button', nodeId: `lt_btn_prev_${hop}`, label: 'Trang Trước', style: 'PRIMARY', emoji_id: uidId('su_pet_paw', 'su_sparkle'), showReplies: 'hide', who_can_press: 'user' },
      { kind: 'button', nodeId: `lt_btn_next_${hop}`, label: 'Trang Sau', style: 'PRIMARY', emoji_id: uidId('su_pet_paw', 'su_sparkle'), showReplies: 'hide', who_can_press: 'user' },
    ],
  ]);

  const MAX_HOPS = 6;
  const hop0Msg = gb.v2CardMessage('lt_list_msg_0', {
    accentColor: '#ec4899',
    topText: `## ${em('su_pet_paw')} KHO LINH THÚ CỦA {pet_list_0.response.user.username}\n{pet_list_0.response.summary_pets}`,
    actionRows: makeRowsForHop(0),
    action_id: 'lt_list_msg_id',
  }, { x: 240, y: 780 });
  gb.link(listAck0, hop0Msg.msgId);

  for (let hop = 1; hop <= MAX_HOPS; hop += 1) {
    const prevHop = hop - 1;
    const prevVar = `pet_list_${prevHop}`;
    const curVar = `pet_list_${hop}`;
    const yBase = 1080 + hop * 460;

    const apiId = apiAction(
      gb,
      `lt_hop_${hop}_api`,
      curVar,
      'GET',
      `${BACKEND_BASE}/api/pet/{user_id}?sort={lt_nav_sort}&page={lt_nav_page}&username={encode_text[{user_displayName}]}&avatar={encode_text[{user_icon}]}`,
      '',
      { x: 240, y: yBase + 160 },
    );

    const setSortFromSel = `lt_set_s_sel_${prevHop}`;
    const setPageFromSel = `lt_set_p_sel_${prevHop}`;
    gb.act(setSortFromSel, 'set_unique_variable', { reference: 'lt_nav_sort', value: `{picked_lt_sort_${prevHop}}`, success_handles: false }, { x: -160, y: yBase });
    gb.act(setPageFromSel, 'set_unique_variable', { reference: 'lt_nav_page', value: '1', success_handles: false }, { x: -160, y: yBase + 80 });
    gb.chain([`lt_sel_sort_${prevHop}`, setSortFromSel, setPageFromSel, apiId]);

    const setSortPrev = `lt_set_s_prev_${prevHop}`;
    const setPagePrev = `lt_set_p_prev_${prevHop}`;
    gb.act(setSortPrev, 'set_unique_variable', { reference: 'lt_nav_sort', value: `{${prevVar}.response.sort}`, success_handles: false }, { x: 240, y: yBase });
    gb.act(setPagePrev, 'set_unique_variable', { reference: 'lt_nav_page', value: `{${prevVar}.response.prev_page}`, success_handles: false }, { x: 240, y: yBase + 80 });
    gb.chain([`lt_btn_prev_${prevHop}`, setSortPrev, setPagePrev, apiId]);

    const setSortNext = `lt_set_s_next_${prevHop}`;
    const setPageNext = `lt_set_p_next_${prevHop}`;
    gb.act(setSortNext, 'set_unique_variable', { reference: 'lt_nav_sort', value: `{${prevVar}.response.sort}`, success_handles: false }, { x: 640, y: yBase });
    gb.act(setPageNext, 'set_unique_variable', { reference: 'lt_nav_page', value: `{${prevVar}.response.next_page}`, success_handles: false }, { x: 640, y: yBase + 80 });
    gb.chain([`lt_btn_next_${prevHop}`, setSortNext, setPageNext, apiId]);

    const msgOpts = {
      accentColor: '#ec4899',
      topText: `## ${em('su_pet_paw')} KHO LINH THÚ CỦA {${curVar}.response.user.username}\n{${curVar}.response.summary_pets}`,
      editId: 'lt_list_msg_id',
      ...(hop < MAX_HOPS ? { actionRows: makeRowsForHop(hop) } : {}),
    };
    const nextMsg = gb.v2CardMessage(`lt_list_msg_${hop}`, msgOpts, { x: 240, y: yBase + 290 });
    gb.link(apiId, nextMsg.msgId);
  }

  return { name: 'linhthu', kind: 'slash', groupId: PROFILE_GROUP_ID, enabled: true, elements: gb.elements() };
}

function patchUpdatesTreeV19(elements) {
  const cloned = JSON.parse(JSON.stringify(elements));
  for (const el of cloned) {
    if (el.type === 'slashCommand') {
      el.data.description = 'Xem bản cập nhật mới nhất (v1.9 • +1.5k LT, +200 LQ, +5 TT) và lịch sử cập nhật';
    }
    if (el.type === 'slashCommandOption' && el.data?.name === 'phien_ban') {
      const choices = Array.isArray(el.data.choices) ? el.data.choices : [];
      if (!choices.some((c) => c.value === '1.9')) {
        choices.unshift({ name: 'v1.9 — Cá Cược /bet, Bí Cảnh /dungeon, /use & /autofarm (Mới nhất)', value: '1.9' });
        el.data.choices = choices.slice(0, 25);
      }
    }
    const raw = JSON.stringify(el);
    if (raw.includes('version=1.8') || raw.includes('"1.8"')) {
      const updated = JSON.parse(
        raw
          .split('version=1.8').join('version=1.9')
          .split('Xác Nhận v1.8 (+Quà)').join(ACK_BTN_V19),
      );
      Object.assign(el, updated);
    }
  }
  return cloned;
}

function patchFarmTreeV19(elements) {
  const cloned = JSON.parse(JSON.stringify(elements));
  for (const el of cloned) {
    if (el.type === 'action' && el.data?.data?.type === 'api_action' && String(el.data?.data?.request_options?.url || '').includes('/api/farm/plant')) {
      const rawBody = el.data.data.request_options.rawBody;
      if (typeof rawBody === 'string' && rawBody.trim().startsWith('{') && !rawBody.includes('plantAll')) {
        const b = JSON.parse(rawBody);
        b.plantAll = true;
        el.data.data.request_options.rawBody = JSON.stringify(b);
      }
    }
  }
  return cloned;
}

export function patchRollTreeV19(elements) {
  const rawOld = JSON.stringify(elements).split('{user.id}').join('{user_id}');
  const parsed = JSON.parse(rawOld);
  const cloned = parsed.filter((el) => {
    if (el.source && el.target) {
      return !String(el.source).startsWith('roll_dark_hand_') && !String(el.target).startsWith('roll_dark_hand_');
    }
    return !String(el.id || '').startsWith('roll_dark_hand_');
  });

  const rlGateNo = cloned.find((el) => el.id === 'rl_gate_no');
  const rollMsg = cloned.find((el) => el.id === 'rl_edit')
    || cloned.find((el) => el.type === 'action' && el.data?.data?.type === 'advanced_message' && JSON.stringify(el).includes('roll_res.response.message'));
  if (!rollMsg) return cloned;

  if (rlGateNo) {
    for (let i = cloned.length - 1; i >= 0; i -= 1) {
      const e = cloned[i];
      if (e.source === rlGateNo.id && e.target === rollMsg.id) {
        cloned.splice(i, 1);
      }
    }
  }

  const gb = new V19GraphBuilder();
  const baseX = (rollMsg.position?.x || 240) + 360;
  const baseY = rollMsg.position?.y || 780;

  const { condId: dhCond, yes: dhYes, no: dhNo } = gb.cmp('roll_dark_hand_cond', '{roll_res.response.has_dark_hand}', 'true', 'equal_to', {}, { x: baseX, y: baseY - 120 });
  const alertMsg = embedMsg(gb, 'roll_dark_hand_alert_msg', {
    title: 'Tay Hắc Ám Xuất Hiện!',
    description: '{roll_res.response.dark_hand_alert_desc}',
    color: '#ef4444',
    editId: 'rl_ack',
  }, { x: baseX, y: baseY + 120 });
  const alertNode = gb.nodes.find((n) => n.id === alertMsg);
  if (alertNode?.data?.data) {
    alertNode.data.data.editId = 'rl_ack';
    alertNode.data.data.action_id = 'rl_ack';
  }

  const btn = gb.advBtn('roll_dark_hand_btn', alertMsg, btnCfg('Đẩy Lùi Tay Hắc Ám (7s)!', '4', 'dark_hand_curse', '1', '1', 'hide', 'user'), { x: baseX, y: baseY + 260 });
  const dhAckMsg = embedMsg(gb, 'roll_dark_hand_ack_msg', {
    title: '🛡️ Đang Đẩy Lùi Tay Hắc Ám...',
    description: 'Đang xác nhận và mở chiến lợi phẩm lượt quay...',
    color: '#f59e0b',
    editId: 'rl_ack',
  }, { x: baseX, y: baseY + 340 });
  const dhAckNode = gb.nodes.find((n) => n.id === dhAckMsg);
  if (dhAckNode?.data?.data) {
    dhAckNode.data.data.editId = 'rl_ack';
    dhAckNode.data.data.action_id = 'rl_ack';
  }
  const api = apiAction(gb, 'roll_dark_hand_api', 'dh_res', 'POST', `${BACKEND_BASE}/api/roll/dark-hand/claim`, JSON.stringify({
    userId: '{user_id}', escrowId: '{roll_res.response.dark_hand_escrow_id}',
  }), { x: baseX, y: baseY + 460 });
  const { condId: dhOkCond, yes: dhOkYes, no: dhOkNo } = gb.cmp('roll_dark_hand_has_ok', '{dh_res.response.success}', '^(true|false)$', 'matches_pattern', {}, { x: baseX, y: baseY + 580 });
  const msg = embedMsg(gb, 'roll_dark_hand_msg', {
    title: '{dh_res.response.title}',
    description: '{dh_res.response.description}',
    color: '#10b981',
    editId: 'rl_ack',
  }, { x: baseX - 180, y: baseY + 740 });
  const msgNode = gb.nodes.find((n) => n.id === msg);
  if (msgNode?.data?.data) {
    msgNode.data.data.editId = 'rl_ack';
    msgNode.data.data.action_id = 'rl_ack';
  }
  const errMsg = embedMsg(gb, 'roll_dark_hand_err_msg', {
    title: '⚠️ Kết Nối Gián Đoạn',
    description: 'Máy chủ phản hồi chậm hoặc tạm bận khi đẩy lùi Tay Hắc Ám. Vui lòng thử `/roll` lại sau vài giây!',
    color: '#ef4444',
    editId: 'rl_ack',
  }, { x: baseX + 180, y: baseY + 740 });
  const errMsgNode = gb.nodes.find((n) => n.id === errMsg);
  if (errMsgNode?.data?.data) {
    errMsgNode.data.data.editId = 'rl_ack';
    errMsgNode.data.data.action_id = 'rl_ack';
  }

  if (rlGateNo) {
    gb.link(rlGateNo.id, dhCond);
    gb.link(dhNo, rollMsg.id);
  } else {
    gb.link(rollMsg.id, dhCond);
  }
  gb.chain([dhYes, alertMsg]);
  gb.chain([btn, dhAckMsg, api, dhOkCond]);
  gb.link(dhOkYes, msg);
  gb.link(dhOkNo, errMsg);

  return [...cloned, ...gb.elements()];
}

function patchExplorerTreeV19(elements) {
  let raw = JSON.stringify(elements);
  raw = raw.split('10k..1.000k').join('3.5k–112k');
  raw = raw.split('10k - 1.000k').join('3.5k–112k');
  return JSON.parse(raw);
}

function patchAiPromptV19(text) {
  return String(text || '')
    .replace(/v1\.8/g, 'v1.9')
    + '\n\n[CẬP NHẬT v1.9 MỚI NHẤT]:\n'
    + '- /bet: Đấu Trường Cá Cược Bot 3 phút/phiên, đổi LT ↔ Chip (vào 1:1, rút thuế 5%), cược 50–5.000 Chip (trần nhận 5.000 Chip/ngày, thắng x2 + thưởng chuỗi), Quầy Đổi Chip (-10%) & Thẻ Thiện Cảm Linh Thú (+250đ không trần ngày, 1/ngày).\n'
    + '- /dungeon: Bí Cảnh Cổ Mộ 12 tầng (2 lượt/ngày, 1.000–4.000 LT theo Lực Chiến), >2.800 manh mối 90/5/5, cấm hồi máu/hồi sinh/bất tử & khiên x0.5, hạ 3–4 Tinh Anh để chạm trần 4.000 LT.\n'
    + '- /use & /autofarm: Kho dùng vật phẩm tiêu hao (Thẻ Triệu Hồi Độc Nhất, Thẻ Thiện Cảm, đan/thuốc) & Tự trồng lại giống/trứng sau thu hoạch dưới Thẻ Tự Động 24h.\n'
    + '- Cân bằng v1.9: Battle thắng 40–50 LT & người bị đánh thua không mất LT; /doiqua 1.000 EXP → 100 LT; /job +15% làm tròn 10 LT; /nhiemvu 7 NV ngày & 4 HĐ tuần; /dothach -10% đá rỗng & +30% Đá Khắc Ấn; /roll 80 LT (Đồ/Pet) & 90 LT (Linh Vực) kèm Tay Hắc Ám chống spam <3s.';
}

async function fetchLiveState() {
  const raw = await cdpEval(`(() => {
    const root = document.querySelector('#root');
    if (!root) throw new Error('No #root (not on BotGhost tab?)');
    const rk = Object.keys(root).find(k => k.startsWith('__reactContainer') || k.startsWith('__reactFiber'));
    let f = root[rk], store = null;
    const seen = new Set();
    const walk = (n) => {
      if (!n || seen.has(n) || store) return;
      seen.add(n);
      const s1 = n.memoizedProps?.store;
      if (s1?.getState?.()?.data?.bot?.commands?.slash) store = s1;
      const s2 = n.stateNode?.store;
      if (!store && s2?.getState?.()?.data?.bot?.commands?.slash) store = s2;
      if (n.child) walk(n.child);
      if (n.sibling) walk(n.sibling);
    };
    walk(f);
    if (!store) throw new Error('BotGhost Redux store not found');
    const st = store.getState();
    const rawCmds = st.data.bot.commands.slash.commands || {};
    const rawEvents = st.data.bot.commands.custom_events.events || {};
    return JSON.stringify({
      cmds: Object.values(rawCmds).filter(c => c && c.name && c.compressed_tree)
        .map(c => ({ name: c.name, enabled: c.enabled !== false, groupId: c.groupId || '', compressed_tree: c.compressed_tree })),
      events: Object.values(rawEvents).filter(e => e && e.name && e.compressed_tree)
        .map(e => ({ id: e.id || e.int_id, int_id: e.int_id || e.id, name: e.name, enabled: e.enabled !== false, groupId: e.groupId || '', compressed_tree: e.compressed_tree })),
    });
  })()`, 30000);
  return JSON.parse(raw);
}

async function main() {
  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const onlySet = onlyArg
    ? new Set(onlyArg.slice('--only='.length).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean))
    : null;

  let specs = [
    buildBetCommand(),
    buildDungeonCommand(),
    buildUseCommand(),
    buildAutofarmCommand(),
    buildLinhThuCommand(),
  ];
  if (onlySet) {
    specs = specs.filter((s) => onlySet.has(s.name.toLowerCase()));
  }

  for (const sp of specs) {
    const raw = JSON.stringify(sp.elements);
    if (raw.includes('{user.id}')) {
      throw new Error(`slash:${sp.name} contains invalid {user.id}! Must use {user_id}.`);
    }
    validateGraph(sp.elements);
    validateRegexSafety(sp.elements);
    console.log(`[VALIDATED] slash:${sp.name} (${sp.elements.length} els)`);
  }

  if (DRY_RUN) {
    console.log(`[DRY-RUN OK] All ${specs.length} Ver 1.9 V2 commands validated cleanly with zero {user.id}.`);
    return;
  }

  const patchableLiveCmds = ['updates', 'farm', 'roll', 'explorer'];
  const needLivePatch = !onlySet || patchableLiveCmds.some((k) => onlySet.has(k));
  if (needLivePatch) {
    const liveState = await fetchLiveState();
    const cmdMap = new Map(liveState.cmds.map((c) => [c.name, c]));

    if ((!onlySet || onlySet.has('updates')) && cmdMap.has('updates')) {
      const oldUpd = JSON.parse(LZString.decompressFromBase64(cmdMap.get('updates').compressed_tree));
      specs.push({ name: 'updates', kind: 'slash', groupId: cmdMap.get('updates').groupId || PROFILE_GROUP_ID, enabled: cmdMap.get('updates').enabled ?? true, elements: patchUpdatesTreeV19(oldUpd) });
    }
    if ((!onlySet || onlySet.has('farm')) && cmdMap.has('farm')) {
      const oldFarm = JSON.parse(LZString.decompressFromBase64(cmdMap.get('farm').compressed_tree));
      specs.push({ name: 'farm', kind: 'slash', groupId: cmdMap.get('farm').groupId || PROFILE_GROUP_ID, enabled: cmdMap.get('farm').enabled ?? true, elements: patchFarmTreeV19(oldFarm) });
    }
    if ((!onlySet || onlySet.has('roll')) && cmdMap.has('roll')) {
      const oldRoll = JSON.parse(LZString.decompressFromBase64(cmdMap.get('roll').compressed_tree));
      specs.push({ name: 'roll', kind: 'slash', groupId: cmdMap.get('roll').groupId || PROFILE_GROUP_ID, enabled: cmdMap.get('roll').enabled ?? true, elements: patchRollTreeV19(oldRoll) });
    }
    if ((!onlySet || onlySet.has('explorer')) && cmdMap.has('explorer')) {
      const oldExp = JSON.parse(LZString.decompressFromBase64(cmdMap.get('explorer').compressed_tree));
      specs.push({ name: 'explorer', kind: 'slash', groupId: cmdMap.get('explorer').groupId || PROFILE_GROUP_ID, enabled: cmdMap.get('explorer').enabled ?? true, elements: patchExplorerTreeV19(oldExp) });
    }

    if (!onlySet) {
      const aiEv = liveState.events.find((e) => e.id === AI_MENTION_INT_ID || e.int_id === AI_MENTION_INT_ID);
      if (aiEv) {
        const aiTree = JSON.parse(LZString.decompressFromBase64(aiEv.compressed_tree));
        let patched = 0;
        for (const el of aiTree) {
          if (el.type === 'action' && el.data?.data?.type === 'api_action' && typeof el.data?.data?.request_options?.rawBody === 'string') {
            const raw = el.data.data.request_options.rawBody;
            if (!/KIẾN THỨC CHÍNH THỨC/.test(raw)) continue;
            const bodyObj = JSON.parse(raw);
            if (bodyObj?.systemInstruction?.parts?.[0]?.text && !bodyObj.systemInstruction.parts[0].text.includes('[CẬP NHẬT v1.9 MỚI NHẤT]')) {
              bodyObj.systemInstruction.parts[0].text = patchAiPromptV19(bodyObj.systemInstruction.parts[0].text);
              el.data.data.request_options.rawBody = JSON.stringify(bodyObj);
              patched += 1;
            }
          }
        }
        if (patched > 0) {
          specs.push({ name: aiEv.name, kind: 'event', groupId: aiEv.groupId || PROFILE_GROUP_ID, enabled: aiEv.enabled ?? true, elements: aiTree });
        }
      }

      const handled = new Set(specs.map((s) => `${s.kind}:${s.name}`));
      for (const c of liveState.cmds) {
        if (handled.has(`slash:${c.name}`) || !c.compressed_tree) continue;
        const raw = LZString.decompressFromBase64(c.compressed_tree);
        if (!raw || !raw.includes('Xác Nhận v1.8 (+Quà)')) continue;
        const newTree = JSON.parse(raw.split('Xác Nhận v1.8 (+Quà)').join(ACK_BTN_V19));
        specs.push({ name: c.name, kind: 'slash', groupId: c.groupId || PROFILE_GROUP_ID, enabled: c.enabled ?? true, elements: newTree });
      }
    }
  }

  console.log(`Deploying ${specs.length} BotGhost updates via Edge CDP...`);
  for (let i = 0; i < specs.length; i++) {
    const sp = specs[i];
    validateGraph(sp.elements);
    const res = await deployViaCDP({
      groupId: sp.groupId || PROFILE_GROUP_ID,
      mode: sp.kind,
      name: sp.name,
      elements: sp.elements,
      enabled: sp.enabled ?? true,
    });
    if (!res?.ok) {
      throw new Error(`Deploy failed for ${sp.kind}:${sp.name} -> ${JSON.stringify(res)}`);
    }
    console.log(`  [OK ${i + 1}/${specs.length}] ${sp.kind}:${sp.name} | prob=${res.probText} | canSave=${res.canSave} | builderSaveRequired=${res.builderSaveRequired} | nodes=${res.savedSummary?.decompressedCount}`);
    if (i + 1 < specs.length) await new Promise((r) => setTimeout(r, 600));
  }
  console.log('\n[DONE] Ver 1.9 BotGhost V2 deployed & verified cleanly!');
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  main().catch((err) => {
    console.error('[deploy_v1_9_botghost] FAILED:', err);
    process.exit(1);
  });
}
