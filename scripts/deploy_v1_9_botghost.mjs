/**
 * scripts/deploy_v1_9_botghost.mjs
 * Triển khai SuMi Family Ver 1.9 lên BotGhost Dashboard qua Edge CDP (9222):
 *   1. Lệnh mới: /bet, /dungeon, /use, /autofarm
 *   2. Cập nhật: /updates (v1.9 • +1.500 LT • +200 LQ • +5 TT), /farm (plantAll),
 *      /roll (Tay Hắc Ám nút đỏ), /explorer (.success guard & map power), /inv (giữ nút Bộ 1/2/3),
 *      AI Mention (v1.9 — KHÔNG nhắc minigame 45%/55%), Global Sweep ACK button -> Xác Nhận v1.9 (+Quà).
 */
import WebSocket from 'ws';
globalThis.WebSocket = WebSocket;

import fs from 'node:fs';
import LZString from 'lz-string';
import {
  GraphBuilder,
  cdpEval,
  deployViaCDP,
  validateGraph,
  validateRegexSafety,
} from './ga_builder_lib.mjs';
import { emId } from '../src/config/emojiHelper.js';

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
  advSelectMenu(id, parentMsgId, {
    placeholder,
    customVariableName,
    basic_options,
    row = '1',
    weight = '1',
    showReplies = 'show',
    who_can_press = 'user',
    who_can_press_message = AUTHOR_ONLY_MSG,
  }, { x = 0, y = 0 } = {}) {
    if (!Array.isArray(basic_options) || basic_options.length === 0 || basic_options.length > 25) {
      throw new Error(`Select menu "${id}" must have 1..25 options`);
    }
    this._addNode({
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
          placeholder: String(placeholder || 'Chọn một mục...').slice(0, 140),
          multiselect: false,
          minOptions: '1',
          maxOptions: '1',
          basic_options: basic_options.map((opt) => ({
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
          ...(who_can_press ? { who_can_press, who_can_press_message } : {}),
          validated: true,
          customVariableName,
        },
      },
    });
    this._addEdge({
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
  return gb.act(id, 'advanced_message', {
    messageType: 'basic',
    useComponentsV2: false,
    ephemeral,
    ...(action_id ? { action_id } : {}),
    ...(editId ? { editId } : {}),
    target,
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

function buildBetCommand() {
  const gb = new V19GraphBuilder();
  const root = gb.rootSlash('bet', 'Đấu Trường Cá Cược Huyền Vũ (/bet) — Cược Bot 5p/phiên & Đổi Chip -10%', { ephemeral: false });
  gb.option('cua', 'string', 'Cửa cược nhanh (A hoặc B)', {
    required: false,
    choices: [{ name: 'Cửa A', value: 'A' }, { name: 'Cửa B', value: 'B' }],
    x: 420, y: -40,
  });
  gb.option('so_chip', 'string', 'Số Chip cược nhanh (50–5000)', { required: false, x: 420, y: 60 });

  const { condId: condQuick, yes: yesQuick, no: noQuick } = gb.cmp('bet_cond_quick', '{cua}', '', 'not_equal_to', {}, { x: 0, y: 120 });
  gb.link(root, condQuick);

  const quickApi = apiAction(gb, 'bet_quick_api', 'bet_res', 'POST', `${BACKEND_BASE}/api/bet/wager`, JSON.stringify({
    userId: '{user.id}', side: '{cua}', amount: '{so_chip}',
  }), { x: -260, y: 260 });
  const quickMsg = embedMsg(gb, 'bet_quick_msg', {
    title: '{bet_res.response.title}',
    description: '{bet_res.response.description}',
    color: '#8b5cf6',
  }, { x: -260, y: 380 });
  gb.chain([yesQuick, quickApi, quickMsg]);

  const hubApi = apiAction(gb, 'bet_hub_api', 'bet_hub', 'GET', `${BACKEND_BASE}/api/bet/hub/{user.id}`, '', { x: 220, y: 260 });
  const hubMsg = embedMsg(gb, 'bet_hub_msg', {
    title: '{bet_hub.response.title}',
    description: '{bet_hub.response.description}',
    imageUrl: '{bet_hub.response.image_url}',
    color: '#8b5cf6',
    action_id: 'bet_hub_msg_id',
  }, { x: 220, y: 380 });
  gb.chain([noQuick, hubApi, hubMsg]);

  const btnSpecs = [
    { id: 'bet_btn_conv500', label: 'Đổi 500 LT→Chip', style: '3', row: '1', weight: '1', method: 'POST', url: '/api/bet/convert', body: { userId: '{user.id}', direction: 'lt_to_chip', amount: 500 } },
    { id: 'bet_btn_conv2k', label: 'Đổi 2000 LT→Chip', style: '3', row: '1', weight: '2', method: 'POST', url: '/api/bet/convert', body: { userId: '{user.id}', direction: 'lt_to_chip', amount: 2000 } },
    { id: 'bet_btn_cash500', label: 'Rút 500 Chip→LT', style: '2', row: '1', weight: '3', method: 'POST', url: '/api/bet/convert', body: { userId: '{user.id}', direction: 'chip_to_lt', amount: 500 } },
    { id: 'bet_btn_a500', label: 'Cược Cửa A (500)', style: '1', row: '2', weight: '1', method: 'POST', url: '/api/bet/wager', body: { userId: '{user.id}', side: 'A', amount: 500 } },
    { id: 'bet_btn_b500', label: 'Cược Cửa B (500)', style: '1', row: '2', weight: '2', method: 'POST', url: '/api/bet/wager', body: { userId: '{user.id}', side: 'B', amount: 500 } },
    { id: 'bet_btn_hist', label: 'Lịch Sử & BXH', style: '2', row: '2', weight: '3', method: 'GET', url: '/api/bet/history/{user.id}' },
    { id: 'bet_btn_ref', label: 'Làm Mới Phiên', style: '2', row: '2', weight: '4', method: 'GET', url: '/api/bet/hub/{user.id}' },
  ];

  btnSpecs.forEach((bs, i) => {
    const x = -240 + i * 160;
    const varName = `bet_act_${i}`;
    const bid = gb.advBtn(bs.id, hubMsg, btnCfg(bs.label, bs.style, 'bet_chip', bs.row, bs.weight, 'hide', 'user'), { x, y: 500 });
    const api = apiAction(gb, `${bs.id}_api`, varName, bs.method, `${BACKEND_BASE}${bs.url}`, bs.body ? JSON.stringify(bs.body) : '', { x, y: 620 });
    const msg = embedMsg(gb, `${bs.id}_msg`, {
      title: `{${varName}.response.title}`,
      description: `{${varName}.response.description}`,
      color: '#8b5cf6',
      editId: 'bet_hub_msg_id',
    }, { x, y: 740 });
    gb.chain([bid, api, msg]);
  });

  const shopSel = gb.advSelectMenu('bet_shop_sel', hubMsg, {
    placeholder: 'Quầy Đổi Chip (-10% & Thẻ Thiện Cảm)',
    customVariableName: 'bet_shop_item',
    row: '3',
    weight: '1',
    basic_options: [
      { label: 'Thẻ Thiện Cảm Linh Thú (3500 Chip)', value: 'pet_bond_card', description: '+250đ Thiện Cảm không trần ngày (1/ngày)', emoji_id: uidId('pet_bond_card') },
      { label: 'Tinh Thạch Nâng Sao (-10% = 90 Chip)', value: 'pet_star_stone', description: 'Giới hạn 5/ngày', emoji_id: uidId('pet_star_stone') },
      { label: 'Đá Khắc Ấn (-10% = 135 Chip)', value: 'enchant_stone', description: 'Giới hạn 5/ngày', emoji_id: uidId('enchant_stone') },
      { label: 'Vé Rèn Pháp Bảo (-10% = 72 Chip)', value: 'gacha_ticket_equip', description: 'Giới hạn 5/ngày', emoji_id: uidId('gacha_ticket_equip') },
      { label: 'Vé Triệu Hồi Linh Thú (-10% = 72 Chip)', value: 'gacha_ticket_pet', description: 'Giới hạn 5/ngày', emoji_id: uidId('gacha_ticket_pet') },
      { label: 'Vé Khai Mở Linh Vực (-10% = 81 Chip)', value: 'gacha_ticket_domain', description: 'Giới hạn 5/ngày', emoji_id: uidId('gacha_ticket_domain') },
      { label: 'Thẻ Reset Lượt Tháp (-10% = 180 Chip)', value: 'tower_reset_card', description: 'Giới hạn 2/ngày', emoji_id: uidId('tower_reset_card') },
    ],
  }, { x: 900, y: 500 });
  const shopApi = apiAction(gb, 'bet_shop_api', 'bet_shop_res', 'POST', `${BACKEND_BASE}/api/bet/shop`, JSON.stringify({
    userId: '{user.id}', itemId: '{bet_shop_item}', quantity: 1,
  }), { x: 900, y: 620 });
  const shopMsg = embedMsg(gb, 'bet_shop_msg', {
    title: '{bet_shop_res.response.title}',
    description: '{bet_shop_res.response.description}',
    color: '#10b981',
    ephemeral: true,
  }, { x: 900, y: 740 });
  gb.chain([shopSel, shopApi, shopMsg]);

  return { name: 'bet', kind: 'slash', groupId: PROFILE_GROUP_ID, enabled: true, elements: gb.elements() };
}

function buildDungeonCommand() {
  const gb = new V19GraphBuilder();
  const root = gb.rootSlash('dungeon', 'Bí Cảnh Cổ Mộ 12 Tầng (/dungeon) — 2 lượt/ngày, săn 1.000–4.000 LT & Đá Sao/Khắc Ấn', { ephemeral: false });
  const hubApi = apiAction(gb, 'dg_hub_api', 'dg_res', 'GET', `${BACKEND_BASE}/api/dungeon/hub/{user.id}`, '', { x: 0, y: 140 });
  const hubMsg = embedMsg(gb, 'dg_hub_msg', {
    title: '{dg_res.response.title}',
    description: '{dg_res.response.description}',
    imageUrl: '{dg_res.response.image_url}',
    color: '#6366f1',
    action_id: 'dg_hub_msg_id',
  }, { x: 0, y: 260 });
  gb.chain([root, hubApi, hubMsg]);

  const actions = [
    { id: 'dg_btn_start', label: 'Tiến Vào / Tiếp Tục', style: '3', weight: '1', emoji: 'dungeon_portal', url: '/api/dungeon/start', body: { userId: '{user.id}' } },
    { id: 'dg_btn_d0', label: 'Cửa 1', style: '1', weight: '2', emoji: 'dungeon_chest_buff', url: '/api/dungeon/door', body: { userId: '{user.id}', doorIdx: 0 } },
    { id: 'dg_btn_d1', label: 'Cửa 2', style: '1', weight: '3', emoji: 'dungeon_miniboss_sigil', url: '/api/dungeon/door', body: { userId: '{user.id}', doorIdx: 1 } },
    { id: 'dg_btn_d2', label: 'Cửa 3 / Đánh Boss', style: '1', weight: '4', emoji: 'dg_boss_1', url: '/api/dungeon/door', body: { userId: '{user.id}', doorIdx: 2 } },
    { id: 'dg_btn_retreat', label: 'Rút Lui (Giữ 100%)', style: '4', weight: '5', emoji: 'su_shield', url: '/api/dungeon/retreat', body: { userId: '{user.id}' } },
  ];

  actions.forEach((act, i) => {
    const x = -320 + i * 160;
    const varName = `dg_step_${i}`;
    const bid = gb.advBtn(act.id, hubMsg, btnCfg(act.label, act.style, act.emoji, '1', act.weight, 'hide', 'user'), { x, y: 420 });
    const api = apiAction(gb, `${act.id}_api`, varName, 'POST', `${BACKEND_BASE}${act.url}`, JSON.stringify(act.body), { x, y: 540 });
    const msg = embedMsg(gb, `${act.id}_msg`, {
      title: `{${varName}.response.title}`,
      description: `{${varName}.response.description}`,
      imageUrl: `{${varName}.response.image_url}`,
      color: '#6366f1',
      editId: 'dg_hub_msg_id',
    }, { x, y: 660 });
    gb.chain([bid, api, msg]);
  });

  return { name: 'dungeon', kind: 'slash', groupId: PROFILE_GROUP_ID, enabled: true, elements: gb.elements() };
}

function buildUseCommand() {
  const gb = new V19GraphBuilder();
  const root = gb.rootSlash('use', 'Sử dụng vật phẩm tiêu hao, Thẻ Triệu Hồi Độc Nhất & Thẻ Thiện Cảm (/use)', { ephemeral: false });
  gb.option('vat_pham', 'string', 'Mã hoặc tên vật phẩm (vd: unique_selector_card, pet_bond_card)', { required: false, x: 420, y: -40 });
  gb.option('nhom', 'string', 'Nhóm nhận (dành cho Thẻ Độc Nhất / Thẻ Chọn Thần Thoại)', {
    required: false,
    choices: [
      { name: 'Linh Thú (Pet)', value: 'pet' },
      { name: 'Vũ Khí', value: 'weapon' },
      { name: 'Bảo Ngọc', value: 'gem' },
      { name: 'Chiến Hồn', value: 'soul' },
      { name: 'Linh Vực', value: 'domain' },
      { name: 'Thần Thức', value: 'sense' },
      { name: 'Thần Cảnh', value: 'realm' },
    ],
    x: 420, y: 60,
  });
  gb.option('so_luong', 'string', 'Số lượng muốn dùng (mặc định 1)', { required: false, x: 420, y: 160 });

  const { condId: useCond, yes: useYes, no: useNo } = gb.cmp('use_has_item', '{vat_pham}', '', 'not_equal_to', {}, { x: 0, y: 120 });
  gb.link(root, useCond);

  const itemApi = apiAction(gb, 'use_item_api', 'use_res', 'POST', `${BACKEND_BASE}/api/use/item`, JSON.stringify({
    userId: '{user.id}', itemId: '{vat_pham}', category: '{nhom}', quantity: '{so_luong}',
  }), { x: -200, y: 260 });
  const itemMsg = embedMsg(gb, 'use_item_msg', {
    title: '{use_res.response.title}',
    description: '{use_res.response.description}',
    imageUrl: '{use_res.response.image_url}',
    color: '#f59e0b',
  }, { x: -200, y: 380 });
  gb.chain([useYes, itemApi, itemMsg]);

  const hubApi = apiAction(gb, 'use_hub_api', 'use_hub', 'GET', `${BACKEND_BASE}/api/use/hub/{user.id}`, '', { x: 200, y: 260 });
  const hubMsg = embedMsg(gb, 'use_hub_msg', {
    title: '{use_hub.response.title}',
    description: '{use_hub.response.description}',
    imageUrl: '{use_hub.response.image_url}',
    color: '#f59e0b',
  }, { x: 200, y: 380 });
  gb.chain([useNo, hubApi, hubMsg]);

  return { name: 'use', kind: 'slash', groupId: PROFILE_GROUP_ID, enabled: true, elements: gb.elements() };
}

function buildAutofarmCommand() {
  const gb = new V19GraphBuilder();
  const root = gb.rootSlash('autofarm', 'Cấu hình tự động trồng lại hạt giống & trứng sau thu hoạch (/autofarm)', { ephemeral: false });
  gb.option('trang_thai', 'string', 'Bật hoặc Tắt tự động trồng lại', {
    required: false,
    choices: [{ name: 'BẬT Tự Trồng Lại', value: 'true' }, { name: 'TẮT Tự Trồng Lại', value: 'false' }],
    x: 420, y: -40,
  });
  gb.option('hat_giong', 'string', 'Hạt giống Linh Điền mặc định', {
    required: false,
    choices: [
      { name: 'Hạt Giống Linh Thảo (88 LT)', value: 'seed_linh_thao' },
      { name: 'Hạt Giống Tiên Thảo (220 LT)', value: 'seed_tien_thao' },
      { name: 'Hạt Giống Thần Mộc (550 LT)', value: 'seed_than_moc' },
    ],
    x: 420, y: 60,
  });
  gb.option('trung', 'string', 'Trứng Linh Các mặc định', {
    required: false,
    choices: [
      { name: 'Trứng Linh Thú (132 LT)', value: 'egg_linh_thu' },
      { name: 'Trứng Tiên Thú (330 LT)', value: 'egg_tien_thu' },
      { name: 'Trứng Thần Thú (825 LT)', value: 'egg_than_thu' },
    ],
    x: 420, y: 160,
  });

  const { condId: afCond, yes: afYes, no: afNo } = gb.cmp('af_has_param', '{trang_thai}{hat_giong}{trung}', '', 'not_equal_to', {}, { x: 0, y: 120 });
  gb.link(root, afCond);

  const setApi = apiAction(gb, 'af_set_api', 'af_res', 'POST', `${BACKEND_BASE}/api/farm/autofarm`, JSON.stringify({
    userId: '{user.id}', enabled: '{trang_thai}', seedId: '{hat_giong}', eggId: '{trung}',
  }), { x: -200, y: 260 });
  const setMsg = embedMsg(gb, 'af_set_msg', {
    title: '{af_res.response.title}',
    description: '{af_res.response.description}',
    color: '#10b981',
  }, { x: -200, y: 380 });
  gb.chain([afYes, setApi, setMsg]);

  const getApi = apiAction(gb, 'af_get_api', 'af_view', 'GET', `${BACKEND_BASE}/api/farm/autofarm/{user.id}`, '', { x: 200, y: 260 });
  const getMsg = embedMsg(gb, 'af_get_msg', {
    title: '{af_view.response.title}',
    description: '{af_view.response.description}',
    color: '#10b981',
  }, { x: 200, y: 380 });
  gb.chain([afNo, getApi, getMsg]);

  return { name: 'autofarm', kind: 'slash', groupId: PROFILE_GROUP_ID, enabled: true, elements: gb.elements() };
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
          .split('Xác Nhận v1.8 (+Quà)').join(ACK_BTN_V19)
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

function patchRollTreeV19(elements) {
  const cloned = JSON.parse(JSON.stringify(elements));
  const alreadyHas = cloned.some((el) => el.id === 'roll_dark_hand_btn');
  if (alreadyHas) return cloned;

  const rollMsg = cloned.find((el) => el.type === 'action' && el.data?.data?.type === 'advanced_message' && JSON.stringify(el).includes('roll_res.response.summary_results'))
    || cloned.find((el) => el.type === 'action' && el.data?.data?.type === 'advanced_message' && JSON.stringify(el).includes('roll_res.response.message'));
  if (!rollMsg) return cloned;

  const gb = new V19GraphBuilder();
  const baseX = (rollMsg.position?.x || 0) + 360;
  const baseY = rollMsg.position?.y || 0;

  const { condId: dhCond, yes: dhYes } = gb.cmp('roll_dark_hand_cond', '{roll_res.response.has_dark_hand}', 'true', 'equal_to', {}, { x: baseX, y: baseY });
  const alertMsg = embedMsg(gb, 'roll_dark_hand_alert_msg', {
    title: 'Tay Hắc Ám Xuất Hiện!',
    description: 'Bấm nút đỏ trong **7 giây** để đẩy lùi Tay Hắc Ám và giữ lại toàn bộ chiến lợi phẩm!',
    color: '#ef4444',
    action_id: 'roll_dh_alert_id',
  }, { x: baseX, y: baseY + 120 });
  const btn = gb.advBtn('roll_dark_hand_btn', alertMsg, btnCfg('Đẩy Lùi Tay Hắc Ám (7s)!', '4', 'dark_hand_curse', '1', '1', 'hide', 'user'), { x: baseX, y: baseY + 240 });
  const api = apiAction(gb, 'roll_dark_hand_api', 'dh_res', 'POST', `${BACKEND_BASE}/api/roll/dark-hand/claim`, JSON.stringify({
    userId: '{user.id}', escrowId: '{roll_res.response.dark_hand_escrow_id}',
  }), { x: baseX, y: baseY + 360 });
  const msg = embedMsg(gb, 'roll_dark_hand_msg', {
    title: '{dh_res.response.title}',
    description: '{dh_res.response.description}',
    color: '#ef4444',
    editId: 'roll_dh_alert_id',
  }, { x: baseX, y: baseY + 480 });
  gb.link(rollMsg.id, dhCond);
  gb.chain([dhYes, alertMsg]);
  gb.chain([btn, api, msg]);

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
    + '- /bet: Đấu Trường Cá Cược Bot 5 phút/phiên, đổi LT ↔ Chip (vào 1:1, rút phí 2%), cược 50–5.000 Chip (thắng x2 + thưởng chuỗi), Quầy Đổi Chip (-10%) & Thẻ Thiện Cảm Linh Thú (+250đ không trần ngày, 1/ngày).\n'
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
  const specs = [
    buildBetCommand(),
    buildDungeonCommand(),
    buildUseCommand(),
    buildAutofarmCommand(),
  ];

  for (const sp of specs) {
    validateGraph(sp.elements);
    validateRegexSafety(sp.elements);
    console.log(`[VALIDATED] slash:${sp.name} (${sp.elements.length} els)`);
  }

  if (DRY_RUN) {
    console.log('[DRY-RUN OK] All 4 new Ver 1.9 commands validated cleanly.');
    return;
  }

  const liveState = await fetchLiveState();
  const cmdMap = new Map(liveState.cmds.map((c) => [c.name, c]));

  if (cmdMap.has('updates')) {
    const oldUpd = JSON.parse(LZString.decompressFromBase64(cmdMap.get('updates').compressed_tree));
    specs.push({ name: 'updates', kind: 'slash', groupId: cmdMap.get('updates').groupId || PROFILE_GROUP_ID, enabled: cmdMap.get('updates').enabled ?? true, elements: patchUpdatesTreeV19(oldUpd) });
  }
  if (cmdMap.has('farm')) {
    const oldFarm = JSON.parse(LZString.decompressFromBase64(cmdMap.get('farm').compressed_tree));
    specs.push({ name: 'farm', kind: 'slash', groupId: cmdMap.get('farm').groupId || PROFILE_GROUP_ID, enabled: cmdMap.get('farm').enabled ?? true, elements: patchFarmTreeV19(oldFarm) });
  }
  if (cmdMap.has('roll')) {
    const oldRoll = JSON.parse(LZString.decompressFromBase64(cmdMap.get('roll').compressed_tree));
    specs.push({ name: 'roll', kind: 'slash', groupId: cmdMap.get('roll').groupId || PROFILE_GROUP_ID, enabled: cmdMap.get('roll').enabled ?? true, elements: patchRollTreeV19(oldRoll) });
  }
  if (cmdMap.has('explorer')) {
    const oldExp = JSON.parse(LZString.decompressFromBase64(cmdMap.get('explorer').compressed_tree));
    specs.push({ name: 'explorer', kind: 'slash', groupId: cmdMap.get('explorer').groupId || PROFILE_GROUP_ID, enabled: cmdMap.get('explorer').enabled ?? true, elements: patchExplorerTreeV19(oldExp) });
  }

  // AI Mention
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

  // Global Sweep ACK buttons across all other commands
  const handled = new Set(specs.map((s) => `${s.kind}:${s.name}`));
  for (const c of liveState.cmds) {
    if (handled.has(`slash:${c.name}`) || !c.compressed_tree) continue;
    const raw = LZString.decompressFromBase64(c.compressed_tree);
    if (!raw || !raw.includes('Xác Nhận v1.8 (+Quà)')) continue;
    const newTree = JSON.parse(raw.split('Xác Nhận v1.8 (+Quà)').join(ACK_BTN_V19));
    specs.push({ name: c.name, kind: 'slash', groupId: c.groupId || PROFILE_GROUP_ID, enabled: c.enabled ?? true, elements: newTree });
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
  console.log('\n[DONE] Ver 1.9 BotGhost deployed & verified cleanly!');
}

main().catch((err) => {
  console.error('[deploy_v1_9_botghost] FAILED:', err);
  process.exit(1);
});
