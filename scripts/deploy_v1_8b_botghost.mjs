/**
 * scripts/deploy_v1_8b_botghost.mjs
 * Đồng bộ SuMi Family Ver 1.8B lên BotGhost Dashboard qua Edge CDP (9222):
 *   1. /pet_role [CLONE]  — Bảo tồn toàn bộ lệnh /pet cấp role cũ (38 els) sang tên /pet_role.
 *   2. /pet      [NEW]    — Hệ thống Thiện Cảm & Tâm Tình Linh Thú:
 *                           • 6 nút tương tác trực tiếp (Xoa Đầu, Ôm Ấp, Cho Ăn, Chải Lông, Chơi Đùa, Ngủ Cùng)
 *                           • Nút Trò Chuyện -> Modal -> AI Chat (dùng cùng Gemini config với AI Mention) / Kho Thoại
 *                           • Nút Tặng Quà -> Dropdown 6 món -> Modal Số lượng -> /api/pet/gift
 *   3. AI Mention [PATCH] — Cập nhật tri thức Ver 1.8B (/pet Thiện Cảm, Tự Thu Hoạch Farm, 41 Viền Chân Thần, /pet_role).
 *
 * Usage:
 *   node scripts/deploy_v1_8b_botghost.mjs --dry-run
 *   node scripts/deploy_v1_8b_botghost.mjs [--only=pet_role,pet,ai]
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
import { em, emId } from '../src/config/emojiHelper.js';
import { PET_BOND_GIFT_CATALOG } from '../src/data/v18PetBondCatalog.js';

const PROFILE_GROUP_ID = '1782127263978';
const BACKEND_BASE = 'https://sumi-profile-backend.onrender.com';
const AI_MENTION_INT_ID = '4cc5db30-029c-4a55-86e6-6e6850012afd';
const AUTHOR_ONLY_MSG = 'Chỉ người gọi lệnh mới được thao tác trên bảng này! Hãy tự gọi lệnh của bạn nhé.';
const ACK_BTN_LABEL_V171 = 'Xác Nhận v1.8 (+Quà)';

const CUSTOM_EMOJIS_RAW = JSON.parse(
  fs.readFileSync(new URL('../src/config/custom_emojis.json', import.meta.url), 'utf8'),
);

function uidEm(name, fallbackKey = 'su_sparkle') {
  const row = CUSTOM_EMOJIS_RAW[name] || CUSTOM_EMOJIS_RAW[fallbackKey];
  if (row?.id) return row.animated ? `<a:${row.name}:${row.id}>` : `<:${row.name}:${row.id}>`;
  return em(name) || '';
}

function uidId(name, fallbackKey = 'su_sparkle') {
  return CUSTOM_EMOJIS_RAW[name]?.id || CUSTOM_EMOJIS_RAW[fallbackKey]?.id || emId(fallbackKey) || '';
}

class V18BGraphBuilder extends GraphBuilder {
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
      throw new Error(`Select menu "${id}" must have 1..25 options (got ${basic_options?.length})`);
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

  modal(id, {
    modalId,
    title,
    label,
    variable,
    placeholder = '',
    defaultValue = '',
    minLength = '1',
    maxLength = '100',
    required = true,
    inputStyle = 'SHORT',
    x = 0,
    y = 0,
  }) {
    return this._addNode({
      id,
      type: 'action',
      draggable: true,
      position: { x, y },
      width: 396,
      height: 93,
      data: {
        node_options: { __ACT_OPT__: 'modal' },
        data: {
          type: 'modal',
          modal_id: modalId,
          modal_settings: {
            title: String(title).slice(0, 45),
            components: [{
              label: String(label).slice(0, 45),
              variable,
              maxLength: String(maxLength),
              minLength: String(minLength),
              placeholder: String(placeholder).slice(0, 100),
              required,
              inputStyle,
              defaultValue: String(defaultValue),
              hidden: '',
            }],
          },
          ephemeral: false,
          validated: true,
          linked: true,
        },
      },
    });
  }
}

function apiAction(gb, id, name, method, url, rawBody = '', pos = { x: 0, y: 0 }, extraOpts = null) {
  const isPost = method === 'POST';
  return gb.act(id, 'api_action', {
    name,
    ephemeral: false,
    request_options: extraOpts || {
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
  color = '#ec4899',
  imageUrl = '',
  thumbnailUrl = '',
  footer = '',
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
        thumbnail: { url: thumbnailUrl || '' },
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

function attachUpdateAckBranch(gb, pfx, apiNodeId, resVar, { editId = null, x = 0, y = 420 } = {}) {
  const condId = `${pfx}_gate_cond`;
  const yesBr = `${pfx}_gate_yes`;
  const noBr = `${pfx}_gate_no`;
  gb.cond(condId, 'comparison', { base_value: `{${resVar}.response.needs_update_ack}`, target: { self: true } }, { x: x + 300, y });
  gb.link(apiNodeId, condId);
  gb.branch(condId, yesBr, 'comparison', { type: 'equal_to', comparison_value: 'true', ignoreCase: true }, { x: x + 640, y: y + 140 });
  gb.elseBranch(condId, noBr, 'comparison', { x, y: y + 140 });

  const gateMsgId = `${pfx}_gate_msg`;
  embedMsg(gb, gateMsgId, {
    ...(editId ? { action_id: editId, target: { editId } } : { target: { reply: true } }),
    title: `{${resVar}.response.update_title}`,
    description: `{${resVar}.response.update_description}`,
    color: '#f59e0b',
  }, { x: x + 640, y: y + 290 });
  gb.link(yesBr, gateMsgId);

  const ackBtnId = `${pfx}_ack_btn`;
  gb.advBtn(ackBtnId, gateMsgId, btnCfg(ACK_BTN_LABEL_V171, 'SUCCESS', 'su_sparkle', '1', '1', 'show'), { x: x + 640, y: y + 430 });

  const ackApiId = `${pfx}_ack_api`;
  const ackResVar = `${pfx}_ack_res`;
  apiAction(gb, ackApiId, ackResVar, 'POST', `${BACKEND_BASE}/api/update/ack`,
    '{"userId":"{user_id}","username":"{user_displayName}","avatarUrl":"{user_icon}"}', { x: x + 640, y: y + 570 });
  gb.link(ackBtnId, ackApiId);

  const ackReplyId = `${pfx}_ack_reply`;
  embedMsg(gb, ackReplyId, {
    title: `${uidEm('su_level_up')} ĐÃ XÁC NHẬN CẬP NHẬT`,
    description: `{${ackResVar}.response.message}`,
    color: '#10b981',
    target: { reply: true },
  }, { x: x + 640, y: y + 710 });
  gb.link(ackApiId, ackReplyId);

  return noBr;
}

// ============================================================================
// 1. /pet [NEW] — Hub Tương Tác & Trò Chuyện Tâm Tình Linh Thú (Ver 1.8B)
// ============================================================================
export function buildPetBondCmd(geminiApiCfg = null) {
  const gb = new V18BGraphBuilder();
  gb.rootSlash('pet', 'Chăm sóc, tặng quà, trò chuyện AI & nâng Thiện Cảm Linh Thú', { ephemeral: false });
  gb.errorHandlerWait();

  // Gửi ACK tức thì trong ~200ms để không bao giờ kẹt "Nhiễm Nhiễm đang suy nghĩ..." (Discord 3s limit)
  embedMsg(gb, 'pet_hub_ack', {
    editId: 'pet_hub_ack',
    title: `${uidEm('su_pet_paw', 'su_sparkle')} Đang triệu hồi Linh Thú...`,
    description: 'Đang đồng bộ chỉ số Thiện Cảm, sinh hoạt hôm nay và quyền lợi đồng hành...',
    color: '#ec4899',
    target: { reply: true },
  }, { x: 0, y: 140 });
  gb.link('root', 'pet_hub_ack');

  apiAction(
    gb,
    'pet_hub_api',
    'pet_hub_res',
    'POST',
    `${BACKEND_BASE}/api/pet/hub`,
    '{"userId":"{user_id}","username":"{user_displayName}","avatarUrl":"{user_icon}"}',
    { x: 0, y: 310 },
  );
  gb.link('pet_hub_ack', 'pet_hub_api');

  const noAckBr = attachUpdateAckBranch(gb, 'pb', 'pet_hub_api', 'pet_hub_res', { editId: 'pet_hub_ack', x: 0, y: 460 });

  gb.cond('pb_api_ok_cond', 'comparison', { base_value: '{pet_hub_res.response.success}', target: { self: true } }, { x: 0, y: 630 });
  gb.link(noAckBr, 'pb_api_ok_cond');
  gb.branch('pb_api_ok_cond', 'pb_api_ok_yes', 'comparison', { type: 'equal_to', comparison_value: 'true', ignoreCase: true }, { x: 0, y: 760 });
  gb.elseBranch('pb_api_ok_cond', 'pb_api_ok_no', 'comparison', { x: -780, y: 760 });

  embedMsg(gb, 'pet_msg_err', {
    action_id: 'pet_hub_ack',
    title: `${uidEm('ui_warn', 'su_warn')} KHÔNG THỂ TẢI LINH THÚ`,
    description: 'Máy chủ đang bận hoặc kết nối tạm gián đoạn. Vui lòng thử lại `/pet` sau vài giây!\n{pet_hub_res.response.message}',
    color: '#ef4444',
    target: { editId: 'pet_hub_ack' },
  }, { x: -780, y: 920 });
  gb.link('pb_api_ok_no', 'pet_msg_err');

  gb.cond('pb_has_pet_cond', 'comparison', { base_value: '{pet_hub_res.response.has_pet}', target: { self: true } }, { x: 0, y: 900 });
  gb.link('pb_api_ok_yes', 'pb_has_pet_cond');
  gb.branch('pb_has_pet_cond', 'pb_has_pet_yes', 'comparison', { type: 'equal_to', comparison_value: 'true', ignoreCase: true }, { x: 0, y: 1030 });
  gb.elseBranch('pb_has_pet_cond', 'pb_has_pet_no', 'comparison', { x: -460, y: 1030 });

  embedMsg(gb, 'pet_msg_nopet', {
    action_id: 'pet_hub_ack',
    title: `${uidEm('su_pet_paw', 'su_sparkle')} LINH THÚ TÂM GIAO (/pet)`,
    description: '{pet_hub_res.response.description}',
    color: '#f59e0b',
    target: { editId: 'pet_hub_ack' },
  }, { x: -460, y: 1180 });
  gb.link('pb_has_pet_no', 'pet_msg_nopet');

  embedMsg(gb, 'pet_msg_hub', {
    action_id: 'pet_hub_ack',
    title: '{pet_hub_res.response.title}',
    description: '{pet_hub_res.response.description}',
    color: '#ec4899',
    target: { editId: 'pet_hub_ack' },
  }, { x: 0, y: 1180 });
  gb.link('pb_has_pet_yes', 'pet_msg_hub');

  // Row 1: 5 nút tương tác trực tiếp (Xoa Đầu, Ôm Ấp, Cho Ăn, Chải Lông, Chơi Đùa)
  const row1Acts = [
    { key: 'pat', label: 'Xoa Đầu', style: 'PRIMARY', emoji: 'pet_act_pat', w: '1', x: -840 },
    { key: 'hug', label: 'Ôm Ấp', style: 'SUCCESS', emoji: 'pet_act_hug', w: '2', x: -420 },
    { key: 'snack', label: 'Cho Ăn', style: 'PRIMARY', emoji: 'pet_act_snack', w: '3', x: 0 },
    { key: 'brush', label: 'Chải Lông', style: 'SECONDARY', emoji: 'pet_act_brush', w: '4', x: 420 },
    { key: 'play', label: 'Chơi Đùa', style: 'SUCCESS', emoji: 'pet_act_play', w: '5', x: 840 },
  ];

  // Row 2: Ngủ Cùng + Trò Chuyện + Tặng Quà
  const directActs = [
    ...row1Acts.map((a) => ({ ...a, row: '1', y: 1380 })),
    { key: 'sleep', label: 'Ngủ Cùng', style: 'SECONDARY', emoji: 'pet_act_sleep', row: '2', w: '1', x: -480, y: 2060 },
  ];

  for (const act of directActs) {
    const btnId = `btn_pet_${act.key}`;
    const apiId = `api_pet_${act.key}`;
    const condId = `cond_pet_${act.key}_ok`;
    const yesBr = `br_pet_${act.key}_yes`;
    const noBr = `br_pet_${act.key}_no`;
    const msgId = `msg_pet_${act.key}`;
    const errId = `err_pet_${act.key}`;
    const resVar = `pet_${act.key}_res`;

    gb.advBtn(btnId, 'pet_msg_hub', btnCfg(act.label, act.style, act.emoji, act.row, act.w, 'hide', 'user'), { x: act.x, y: act.y });
    apiAction(
      gb,
      apiId,
      resVar,
      'POST',
      `${BACKEND_BASE}/api/pet/interact`,
      `{"userId":"{user_id}","action":"${act.key}","username":"{user_displayName}","avatarUrl":"{user_icon}"}`,
      { x: act.x, y: act.y + 150 },
    );
    gb.link(btnId, apiId);

    gb.cond(condId, 'comparison', { base_value: `{${resVar}.response.success}`, target: { self: true } }, { x: act.x, y: act.y + 300 });
    gb.link(apiId, condId);
    gb.branch(condId, yesBr, 'comparison', { type: 'equal_to', comparison_value: 'true', ignoreCase: true }, { x: act.x - 100, y: act.y + 430 });
    gb.elseBranch(condId, noBr, 'comparison', { x: act.x + 120, y: act.y + 430 });

    embedMsg(gb, msgId, {
      action_id: 'pet_hub_ack',
      title: `{${resVar}.response.title}`,
      description: `{${resVar}.response.description}`,
      color: '#ec4899',
      target: { editId: 'pet_hub_ack' },
    }, { x: act.x - 100, y: act.y + 560 });
    gb.link(yesBr, msgId);

    embedMsg(gb, errId, {
      title: `${uidEm('ui_warn', 'su_warn')} KHÔNG THỂ TƯƠNG TÁC`,
      description: `Không thể tương tác lúc này.\n{${resVar}.response.message}`,
      color: '#ef4444',
      ephemeral: true,
      target: { reply: true },
    }, { x: act.x + 120, y: act.y + 560 });
    gb.link(noBr, errId);
  }

  // Row 2 Button 2: Trò Chuyện -> Modal -> Ack ngay -> prepare -> [AI Gemini -> save] / [Sample] -> Edit Ack
  gb.advBtn('btn_pet_chat', 'pet_msg_hub', btnCfg('Trò Chuyện', 'PRIMARY', 'pet_act_chat', '2', '2', 'show', 'user'), { x: 240, y: 1740 });
  gb.modal('pet_chat_modal', {
    modalId: 'pet_chat_input',
    title: 'Trò Chuyện Cùng Linh Thú',
    label: 'Lời nhắn gửi đến Linh Thú',
    variable: 'msg',
    placeholder: 'VD: Hôm nay bạn cảm thấy thế nào?',
    defaultValue: '',
    minLength: '1',
    maxLength: '300',
    required: true,
    inputStyle: 'SHORT',
    x: 240,
    y: 1900,
  });
  gb.link('btn_pet_chat', 'pet_chat_modal');

  embedMsg(gb, 'msg_pet_chat_thinking', {
    editId: 'msg_pet_chat_thinking',
    title: `${uidEm('pet_act_chat', 'su_sparkle')} Linh Thú đang lắng nghe...`,
    description: 'Đang chuẩn bị câu trả lời cho bạn...',
    color: '#ec4899',
    target: { reply: true },
  }, { x: 240, y: 2050 });
  gb.link('pet_chat_modal', 'msg_pet_chat_thinking');

  apiAction(
    gb,
    'pet_chat_prep_api',
    'pet_chat_prep',
    'POST',
    `${BACKEND_BASE}/api/pet/chat/prepare`,
    '{"userId":"{user_id}","message":"{pet_chat_input.msg}","username":"{user_displayName}","avatarUrl":"{user_icon}"}',
    { x: 240, y: 2200 },
  );
  gb.link('msg_pet_chat_thinking', 'pet_chat_prep_api');

  gb.cond('pet_chat_prep_ok', 'comparison', { base_value: '{pet_chat_prep.response.success}', target: { self: true } }, { x: 240, y: 2350 });
  gb.link('pet_chat_prep_api', 'pet_chat_prep_ok');
  gb.branch('pet_chat_prep_ok', 'pet_chat_prep_yes', 'comparison', { type: 'equal_to', comparison_value: 'true', ignoreCase: true }, { x: 240, y: 2480 });
  gb.elseBranch('pet_chat_prep_ok', 'pet_chat_prep_no', 'comparison', { x: -440, y: 2480 });

  embedMsg(gb, 'msg_pet_chat_err', {
    action_id: 'msg_pet_chat_thinking',
    title: `${uidEm('ui_warn', 'su_warn')} KHÔNG THỂ TRÒ CHUYỆN`,
    description: '{pet_chat_prep.response.message}',
    color: '#ef4444',
    target: { editId: 'msg_pet_chat_thinking' },
  }, { x: -440, y: 2630 });
  gb.link('pet_chat_prep_no', 'msg_pet_chat_err');

  gb.cond('pet_chat_ai_cond', 'comparison', { base_value: '{pet_chat_prep.response.mode}', target: { self: true } }, { x: 240, y: 2620 });
  gb.link('pet_chat_prep_yes', 'pet_chat_ai_cond');
  gb.branch('pet_chat_ai_cond', 'pet_chat_ai_yes', 'comparison', { type: 'equal_to', comparison_value: 'ai', ignoreCase: true }, { x: 620, y: 2760 });
  gb.elseBranch('pet_chat_ai_cond', 'pet_chat_ai_no', 'comparison', { x: -120, y: 2760 });

  // Sample fallback branch (Phàm/Linh/Tiên hoặc hết quota AI)
  embedMsg(gb, 'msg_pet_chat_sample', {
    action_id: 'msg_pet_chat_thinking',
    title: '{pet_chat_prep.response.title}',
    description: '{pet_chat_prep.response.description}',
    color: '#ec4899',
    target: { editId: 'msg_pet_chat_thinking' },
  }, { x: -120, y: 2910 });
  gb.link('pet_chat_ai_no', 'msg_pet_chat_sample');

  // AI branch: dùng URL & API Key trực tiếp từ Gemini config của AI Mention
  const gemUrl = geminiApiCfg?.url || 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent';
  const gemHeaders = geminiApiCfg?.headers || [{ key: 'Content-Type', value: 'application/json' }];
  const gemBody = JSON.stringify({
    systemInstruction: { parts: [{ text: '{pet_chat_prep.response.gemini_system_prompt}' }] },
    contents: [{
      role: 'user',
      parts: [{
        text: 'Lịch sử trò chuyện gần đây:\n{pet_chat_prep.response.gemini_history_text}\n\nLời nhắn mới từ chủ nhân:\n{pet_chat_prep.response.user_message}',
      }],
    }],
    generationConfig: { temperature: 0.85, maxOutputTokens: 220 },
  });

  apiAction(gb, 'pet_chat_gemini_api', 'pet_ai_res', 'POST', gemUrl, gemBody, { x: 620, y: 2910 }, {
    method: 'POST',
    url: gemUrl,
    headers: gemHeaders,
    params: [],
    body: [],
    rawBody: gemBody,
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
  });
  gb.link('pet_chat_ai_yes', 'pet_chat_gemini_api');

  apiAction(
    gb,
    'pet_chat_save_api',
    'pet_chat_save',
    'POST',
    `${BACKEND_BASE}/api/pet/chat/save`,
    '{"userId":"{user_id}","userMessage":"{pet_chat_prep.response.user_message}","petReply":"{pet_ai_res.response.candidates.0.content.parts.0.text}","usedAi":true,"petId":"{pet_chat_prep.response.pet_id}","username":"{user_displayName}","avatarUrl":"{user_icon}"}',
    { x: 620, y: 3060 },
  );
  gb.link('pet_chat_gemini_api', 'pet_chat_save_api');

  gb.cond('pet_chat_save_ok', 'comparison', { base_value: '{pet_chat_save.response.success}', target: { self: true } }, { x: 620, y: 3190 });
  gb.link('pet_chat_save_api', 'pet_chat_save_ok');
  gb.branch('pet_chat_save_ok', 'pet_chat_save_yes', 'comparison', { type: 'equal_to', comparison_value: 'true', ignoreCase: true }, { x: 480, y: 3310 });
  gb.elseBranch('pet_chat_save_ok', 'pet_chat_save_no', 'comparison', { x: 780, y: 3310 });

  embedMsg(gb, 'msg_pet_chat_ai', {
    action_id: 'msg_pet_chat_thinking',
    title: '{pet_chat_save.response.title}',
    description: '{pet_chat_save.response.description}',
    color: '#ec4899',
    target: { editId: 'msg_pet_chat_thinking' },
  }, { x: 480, y: 3450 });
  gb.link('pet_chat_save_yes', 'msg_pet_chat_ai');

  embedMsg(gb, 'msg_pet_chat_save_err', {
    action_id: 'msg_pet_chat_thinking',
    title: `${uidEm('ui_warn', 'su_warn')} KHÔNG THỂ TRẢ LỜI LÚC NÀY`,
    description: 'Linh Thú tạm mất kết nối hoặc quá tải khi suy nghĩ. Hãy thử trò chuyện lại sau vài giây nhé!\n{pet_chat_save.response.message}',
    color: '#ef4444',
    target: { editId: 'msg_pet_chat_thinking' },
  }, { x: 780, y: 3450 });
  gb.link('pet_chat_save_no', 'msg_pet_chat_save_err');

  // Row 2 Button 3: Tặng Quà -> Chọn Quà (SelectMenu) -> Modal Số Lượng -> Ack ngay -> /api/pet/gift -> Edit Ack
  gb.advBtn('btn_pet_gift', 'pet_msg_hub', btnCfg('Tặng Quà', 'SUCCESS', 'pet_act_gift', '2', '3', 'show', 'user'), { x: 1180, y: 1740 });
  const giftLines = Object.values(PET_BOND_GIFT_CATALOG)
    .map((g) => `• ${uidEm(g.emoji_key, 'bond_gift_box')} **${g.name}:** ${g.desc}`)
    .join('\n');
  embedMsg(gb, 'msg_pet_gift_pick', {
    title: `${uidEm('pet_act_gift', 'bond_gift_box')} TẶNG QUÀ LINH THÚ`,
    description: `Chọn 1 vật phẩm ở menu bên dưới rồi nhập số lượng muốn tặng:\n\n${giftLines}`,
    color: '#f59e0b',
    target: { reply: true },
  }, { x: 1180, y: 1900 });
  gb.link('btn_pet_gift', 'msg_pet_gift_pick');

  const giftOptions = Object.values(PET_BOND_GIFT_CATALOG).map((g) => ({
    label: g.name,
    description: g.desc,
    emoji_id: uidId(g.emoji_key, 'bond_gift_box'),
    value: g.item_id,
  }));
  gb.advSelectMenu('sel_pet_gift', 'msg_pet_gift_pick', {
    placeholder: 'Chọn quà tặng cho Linh Thú...',
    customVariableName: 'picked_pet_gift',
    basic_options: giftOptions,
    row: '1',
    weight: '1',
    showReplies: 'show',
  }, { x: 1180, y: 2050 });

  gb.modal('pet_gift_qty_modal', {
    modalId: 'pet_gift_qty',
    title: 'Nhập Số Lượng Quà Tặng',
    label: 'Số lượng muốn tặng (Min: 1)',
    variable: 'qty',
    placeholder: 'Nhập số lượng (VD: 1, 5, 10...)',
    defaultValue: '1',
    minLength: '1',
    maxLength: '4',
    required: true,
    inputStyle: 'SHORT',
    x: 1180,
    y: 2210,
  });
  gb.link('sel_pet_gift', 'pet_gift_qty_modal');

  embedMsg(gb, 'msg_pet_gift_thinking', {
    editId: 'msg_pet_gift_thinking',
    title: `${uidEm('pet_act_gift', 'bond_gift_box')} Đang gửi quà cho Linh Thú...`,
    description: 'Đang xử lý vật phẩm tặng...',
    color: '#f59e0b',
    target: { reply: true },
  }, { x: 1180, y: 2360 });
  gb.link('pet_gift_qty_modal', 'msg_pet_gift_thinking');

  apiAction(
    gb,
    'pet_gift_api',
    'pet_gift_res',
    'POST',
    `${BACKEND_BASE}/api/pet/gift`,
    '{"userId":"{user_id}","itemId":"{picked_pet_gift}","quantity":"{pet_gift_qty.qty}","username":"{user_displayName}","avatarUrl":"{user_icon}"}',
    { x: 1180, y: 2510 },
  );
  gb.link('msg_pet_gift_thinking', 'pet_gift_api');

  gb.cond('pet_gift_ok_cond', 'comparison', { base_value: '{pet_gift_res.response.success}', target: { self: true } }, { x: 1180, y: 2660 });
  gb.link('pet_gift_api', 'pet_gift_ok_cond');
  gb.branch('pet_gift_ok_cond', 'pet_gift_ok_yes', 'comparison', { type: 'equal_to', comparison_value: 'true', ignoreCase: true }, { x: 980, y: 2800 });
  gb.elseBranch('pet_gift_ok_cond', 'pet_gift_ok_no', 'comparison', { x: 1380, y: 2800 });

  embedMsg(gb, 'msg_pet_gift_ok', {
    action_id: 'msg_pet_gift_thinking',
    title: '{pet_gift_res.response.title}',
    description: '{pet_gift_res.response.description}',
    color: '#10b981',
    target: { editId: 'msg_pet_gift_thinking' },
  }, { x: 980, y: 2950 });
  gb.link('pet_gift_ok_yes', 'msg_pet_gift_ok');

  embedMsg(gb, 'msg_pet_gift_err', {
    action_id: 'msg_pet_gift_thinking',
    title: `${uidEm('su_warn', 'ui_warn')} KHÔNG THỂ TẶNG QUÀ`,
    description: '{pet_gift_res.response.message}',
    color: '#ef4444',
    target: { editId: 'msg_pet_gift_thinking' },
  }, { x: 1380, y: 2950 });
  gb.link('pet_gift_ok_no', 'msg_pet_gift_err');

  return [...gb.nodes, ...gb.edges];
}

// ============================================================================
// 1B. /frames — Kho Sở Hữu Khung Avatar & Ảnh Nền (Tách Riêng + Filter Hạng)
// ============================================================================
const FRAMES_FILTER_OPTS = [
  {
    label: 'Khung Viền Đã Có (Hạng Cao → Thấp)',
    description: 'Chỉ hiện Khung Avatar đang sở hữu, xếp hạng cao trước',
    emoji_id: uidId('frame_unlock_token', 'su_sparkle'),
    value: 'frames:rarity_desc',
  },
  {
    label: 'Khung Viền Đã Có (Hạng Thấp → Cao)',
    description: 'Chỉ hiện Khung Avatar đang sở hữu, xếp hạng thấp trước',
    emoji_id: uidId('frame_unlock_token', 'su_sparkle'),
    value: 'frames:rarity_asc',
  },
  {
    label: 'Ảnh Nền Đã Có (Hạng Cao → Thấp)',
    description: 'Chỉ hiện Ảnh Nền đang sở hữu, xếp hạng cao trước',
    emoji_id: uidId('su_pin_sigil', 'su_sparkle'),
    value: 'backgrounds:rarity_desc',
  },
  {
    label: 'Ảnh Nền Đã Có (Hạng Thấp → Cao)',
    description: 'Chỉ hiện Ảnh Nền đang sở hữu, xếp hạng thấp trước',
    emoji_id: uidId('su_pin_sigil', 'su_sparkle'),
    value: 'backgrounds:rarity_asc',
  },
];

export function buildFramesCmd() {
  const gb = new V18BGraphBuilder();
  gb.rootSlash('frames', 'Kho sở hữu Khung Avatar & Ảnh Nền (tách riêng, lọc hạng & trang bị bằng ID)', { ephemeral: false });
  gb.errorHandlerWait();
  gb.option('loai', 'string', 'Nhóm muốn xem (frames: Khung Viền | backgrounds: Ảnh Nền)', {
    required: false,
    choices: ['frames', 'backgrounds'],
    x: 420,
    y: 0,
  });
  gb.option('sap_xep', 'string', 'Thứ tự hạng (rarity_desc: Cao -> Thấp | rarity_asc: Thấp -> Cao)', {
    required: false,
    choices: ['rarity_desc', 'rarity_asc'],
    x: 700,
    y: 0,
  });
  gb.option('trang', 'string', 'Số trang (mặc định 1)', { required: false, x: 980, y: 0 });

  apiAction(
    gb,
    'frames_init_api',
    'fr_res_0',
    'GET',
    `${BACKEND_BASE}/api/frames/{user_id}?tab={option_loai}&sort={option_sap_xep}&page={option_trang}&username={user_displayName}&avatar={user_icon}`,
    '',
    { x: 0, y: 240 },
  );
  gb.link('root', 'frames_init_api');

  const noAckBr = attachUpdateAckBranch(gb, 'fr', 'frames_init_api', 'fr_res_0', { x: 0, y: 400 });

  embedMsg(gb, 'frames_msg_0', {
    editId: 'frames_msg_0',
    title: '{fr_res_0.response.title}',
    description: '{fr_res_0.response.description}',
    color: '#a855f7',
    target: { reply: true },
  }, { x: 0, y: 740 });
  gb.link(noAckBr, 'frames_msg_0');

  // Modal Trang Bị Bằng ID dùng chung cho mọi hop nút [Trang Bị Bằng ID]
  gb.modal('frames_equip_modal', {
    modalId: 'frames_equip_in',
    title: 'Trang Bị Khung / Ảnh Nền',
    label: 'Dán Mã ID (từ bảng /frames)',
    variable: 'ma_id',
    placeholder: 'VD: frame_bond_cuu_vi_hong_ho hoặc bg_15_fuyumi_paradise.png',
    defaultValue: '',
    minLength: '2',
    maxLength: '100',
    required: true,
    inputStyle: 'SHORT',
    x: 1120,
    y: 940,
  });

  embedMsg(gb, 'frames_equip_thinking', {
    editId: 'frames_equip_thinking',
    title: `${uidEm('su_crossed_swords', 'su_sparkle')} Đang trang bị...`,
    description: 'Đang cập nhật `{frames_equip_in.ma_id}`...',
    color: '#3b82f6',
    target: { reply: true },
  }, { x: 1120, y: 1100 });
  gb.link('frames_equip_modal', 'frames_equip_thinking');

  apiAction(
    gb,
    'frames_equip_api',
    'frames_eq_res',
    'POST',
    `${BACKEND_BASE}/api/equip`,
    '{"userId":"{user_id}","targetId":"{frames_equip_in.ma_id}"}',
    { x: 1120, y: 1260 },
  );
  gb.link('frames_equip_thinking', 'frames_equip_api');

  gb.cond('frames_eq_ok_cond', 'comparison', { base_value: '{frames_eq_res.response.success}', target: { self: true } }, { x: 1120, y: 1420 });
  gb.link('frames_equip_api', 'frames_eq_ok_cond');
  gb.branch('frames_eq_ok_cond', 'frames_eq_yes', 'comparison', { type: 'equal_to', comparison_value: 'true', ignoreCase: true }, { x: 960, y: 1560 });
  gb.elseBranch('frames_eq_ok_cond', 'frames_eq_no', 'comparison', { x: 1280, y: 1560 });

  embedMsg(gb, 'frames_eq_ok_msg', {
    action_id: 'frames_equip_thinking',
    title: `${uidEm('frame_unlock_token', 'su_sparkle')} TRANG BỊ THÀNH CÔNG`,
    description: '{frames_eq_res.response.message}',
    color: '#10b981',
    target: { editId: 'frames_equip_thinking' },
  }, { x: 960, y: 1700 });
  gb.link('frames_eq_yes', 'frames_eq_ok_msg');

  embedMsg(gb, 'frames_eq_err_msg', {
    action_id: 'frames_equip_thinking',
    title: `${uidEm('ui_warn', 'su_warn')} KHÔNG THỂ TRANG BỊ`,
    description: '{frames_eq_res.response.message}',
    color: '#ef4444',
    target: { editId: 'frames_equip_thinking' },
  }, { x: 1280, y: 1700 });
  gb.link('frames_eq_no', 'frames_eq_err_msg');

  // Modal & Luồng Xem Trước Viền Chân Thần Bậc 10 theo tên / mã pet_type / UID Pet
  gb.modal('frames_bond_modal', {
    modalId: 'frames_bond_in',
    title: 'Xem Viền Chân Thần Bậc 10',
    label: 'Tên Pet, mã pet_type hoặc UID Pet',
    variable: 'query',
    placeholder: 'VD: Hỗn Độn Chi Tổ Long, nguyet anh diep, hoặc UID Pet...',
    defaultValue: '',
    minLength: '1',
    maxLength: '100',
    required: true,
    inputStyle: 'SHORT',
    x: 1620,
    y: 940,
  });

  embedMsg(gb, 'frames_bond_thinking', {
    editId: 'frames_bond_thinking',
    title: `${uidEm('bond_tier_max', 'su_sparkle')} Đang tra cứu Viền Chân Thần Bậc 10...`,
    description: 'Đang tìm khung Bậc 10 cho `{frames_bond_in.query}`...',
    color: '#ec4899',
    target: { reply: true },
  }, { x: 1620, y: 1100 });
  gb.link('frames_bond_modal', 'frames_bond_thinking');

  apiAction(
    gb,
    'frames_bond_api',
    'frames_bp_res',
    'POST',
    `${BACKEND_BASE}/api/frames/bond-preview`,
    '{"userId":"{user_id}","query":"{frames_bond_in.query}"}',
    { x: 1620, y: 1260 },
  );
  gb.link('frames_bond_thinking', 'frames_bond_api');

  gb.cond('frames_bond_ok_cond', 'comparison', { base_value: '{frames_bp_res.response.success}', target: { self: true } }, { x: 1620, y: 1420 });
  gb.link('frames_bond_api', 'frames_bond_ok_cond');
  gb.branch('frames_bond_ok_cond', 'frames_bond_yes', 'comparison', { type: 'equal_to', comparison_value: 'true', ignoreCase: true }, { x: 1460, y: 1560 });
  gb.elseBranch('frames_bond_ok_cond', 'frames_bond_no', 'comparison', { x: 1780, y: 1560 });

  embedMsg(gb, 'frames_bond_ok_msg', {
    action_id: 'frames_bond_thinking',
    title: '{frames_bp_res.response.title}',
    description: '{frames_bp_res.response.description}',
    imageUrl: '{frames_bp_res.response.image_url}',
    thumbnailUrl: '{frames_bp_res.response.thumbnail_url}',
    color: '#f43f5e',
    target: { editId: 'frames_bond_thinking' },
  }, { x: 1460, y: 1700 });
  gb.link('frames_bond_yes', 'frames_bond_ok_msg');

  embedMsg(gb, 'frames_bond_err_msg', {
    action_id: 'frames_bond_thinking',
    title: `${uidEm('ui_warn', 'su_warn')} KHÔNG THỂ XEM VIỀN BẬC 10`,
    description: 'Không tìm thấy Viền Bậc 10 phù hợp.\n{frames_bp_res.response.message}',
    color: '#ef4444',
    target: { editId: 'frames_bond_thinking' },
  }, { x: 1780, y: 1700 });
  gb.link('frames_bond_no', 'frames_bond_err_msg');

  // Unroll cây 2 nhánh (Bộ Lọc Hạng + Chuyển Trang) qua 4 cấp với biến API riêng biệt ở mỗi node -> 0 lỗi trùng biến trong BotGhost & luôn giữ đủ Filter + Nút!
  let frSeq = 0;
  function attachFramesControls(parentMsgId, curResVar, depth, bx, by) {
    frSeq += 1;
    const eqBtnId = `btn_fr_eq_${frSeq}`;
    gb.advBtn(eqBtnId, parentMsgId, btnCfg('Trang Bị Bằng ID', 'SUCCESS', 'su_crossed_swords', '2', '1', 'show', 'user'), { x: bx + 260, y: by + 160 });
    gb.link(eqBtnId, 'frames_equip_modal');

    const bpBtnId = `btn_fr_bp_${frSeq}`;
    gb.advBtn(bpBtnId, parentMsgId, btnCfg('Xem Viền Bậc 10', 'PRIMARY', 'bond_tier_max', '2', '3', 'show', 'user'), { x: bx + 520, y: by + 160 });
    gb.link(bpBtnId, 'frames_bond_modal');

    if (depth >= 4) return;

    const spread = Math.max(280, 1400 >> depth);

    // Nhánh 1: Select Menu Filter (Tách Khung / Ảnh Nền & Xếp Hạng Cao <-> Thấp)
    frSeq += 1;
    const sIdx = frSeq;
    const selId = `sel_fr_flt_${sIdx}`;
    const selVar = `picked_fr_flt_${sIdx}`;
    const selApiId = `api_fr_flt_${sIdx}`;
    const selResVar = `fr_flt_res_${sIdx}`;
    const selMsgId = `frames_msg_flt_${sIdx}`;

    gb.advSelectMenu(selId, parentMsgId, {
      placeholder: 'Bộ lọc kho sở hữu (Khung / Ảnh Nền • Hạng)...',
      customVariableName: selVar,
      basic_options: FRAMES_FILTER_OPTS,
      row: '1',
      weight: '1',
      showReplies: 'hide',
    }, { x: bx - spread, y: by + 160 });

    apiAction(
      gb,
      selApiId,
      selResVar,
      'GET',
      `${BACKEND_BASE}/api/frames/{user_id}?filter={${selVar}}&page=1&username={user_displayName}&avatar={user_icon}`,
      '',
      { x: bx - spread, y: by + 310 },
    );
    gb.link(selId, selApiId);

    embedMsg(gb, selMsgId, {
      action_id: 'frames_msg_0',
      title: `{${selResVar}.response.title}`,
      description: `{${selResVar}.response.description}`,
      color: '#a855f7',
      target: { editId: 'frames_msg_0' },
    }, { x: bx - spread, y: by + 460 });
    gb.link(selApiId, selMsgId);
    attachFramesControls(selMsgId, selResVar, depth + 1, bx - spread, by + 460);

    // Nhánh 2: Button [Đổi Trang] (lần lượt 1 -> 2 -> ... -> 1)
    frSeq += 1;
    const pIdx = frSeq;
    const pgBtnId = `btn_fr_next_${pIdx}`;
    const pgApiId = `api_fr_next_${pIdx}`;
    const pgResVar = `fr_pg_res_${pIdx}`;
    const pgMsgId = `frames_msg_pg_${pIdx}`;

    gb.advBtn(pgBtnId, parentMsgId, btnCfg('Trang Sau', 'PRIMARY', 'su_arrow_right', '2', '2', 'hide', 'user'), { x: bx + spread, y: by + 160 });
    apiAction(
      gb,
      pgApiId,
      pgResVar,
      'GET',
      `${BACKEND_BASE}/api/frames/{user_id}?filter={${curResVar}.response.filter}&page={${curResVar}.response.next_page}&username={user_displayName}&avatar={user_icon}`,
      '',
      { x: bx + spread, y: by + 310 },
    );
    gb.link(pgBtnId, pgApiId);

    embedMsg(gb, pgMsgId, {
      action_id: 'frames_msg_0',
      title: `{${pgResVar}.response.title}`,
      description: `{${pgResVar}.response.description}`,
      color: '#a855f7',
      target: { editId: 'frames_msg_0' },
    }, { x: bx + spread, y: by + 460 });
    gb.link(pgApiId, pgMsgId);
    attachFramesControls(pgMsgId, pgResVar, depth + 1, bx + spread, by + 460);
  }

  attachFramesControls('frames_msg_0', 'fr_res_0', 0, 0, 740);

  return [...gb.nodes, ...gb.edges];
}

// ============================================================================
// 1C. PATCH /shop & /shop_dacbiet Dropdowns — Sửa mô tả dài bị cắt cụt
// ============================================================================
const SHOP_CONS_SHORT_DESCS = {
  gacha_ticket_equip: 'Thay 50 LT khi quay Gacha Pháp Bảo (/roll)',
  gacha_ticket_pet: 'Thay 50 LT khi quay Gacha Linh Thú (/roll)',
  gacha_ticket_domain: 'Thay 60 LT khi quay Linh Vực • Thần Thức • Thần Cảnh',
  pet_star_stone: 'Nguyên liệu đột phá Sao (1 -> 10★) cho Linh Thú',
  tower_reset_card: 'Hồi ngay 5/5 lượt Tháp Thí Luyện • Mua max 5/ngày, giữ 15',
  enchant_stone: 'Cường hóa Khắc Ấn D→S cho Pet & Pháp Bảo • Mua max 5/ngày',
  title_rename_card: 'Đổi danh hiệu hiển thị tùy chỉnh trên /profile',
  food_survival_pill: 'Thức ăn /explorer (A): +8% tỉ lệ sống sót cho Linh Thú',
  food_yield_tea: 'Thức ăn /explorer (B): +18% Linh Thạch thu về nếu sống',
  food_speed_fruit: 'Thức ăn /explorer (C): Rút ngắn 25% thời gian thám hiểm',
  explorer_revive_elixir: 'Hồi phục hoàn toàn Linh Thú Độc Nhất trọng thương (/explorer)',
  potion_luck_minor: '+20% Luck cho 40 lượt /roll hoặc Đổ Thạch (dùng bằng /equip)',
  potion_luck_major: '+40% Luck cho 60 lượt /roll hoặc Đổ Thạch (dùng bằng /equip)',
  potion_luck_supreme: '+60% Luck cho 80 lượt /roll hoặc Đổ Thạch (dùng bằng /equip)',
  farm_protect_card: 'Tự gia hạn +2h cứu ô /farm sắp héo (1 lần/vụ • max 16)',
  alchemy_protect_card: 'Tự gia hạn +2h cứu Lò Luyện Đan sắp nổ (1 lần/mẻ • max 8)',
};

const SPECIAL_SHOP_SHORT_DESCS = {
  evo_crystal: 'Tối đa 1/tuần • Tiến hóa Pet Tối Thượng (Lv.40, 8★) lên Chân Thần',
  mythic_selector_card: 'Tối đa 1/tuần • Chọn 1/7 nhóm Thần Thoại (3% cơ hội ra Độc Nhất!)',
  enchant_stone_absolute: 'Tối đa 1/tuần • Khắc Ấn thành công 100% mọi bậc D→S',
  frame_v17_06_crimson_raven: 'Tối đa 1/vĩnh viễn • Khung Cánh Quạ Đỏ Huyết Cầu (+10% EXP & LT)',
  abs_enchant_charm: 'Tối đa 2/tuần • Tăng rơi Đá Tuyệt Ấn /explorer (5% -> 25%, 5 lần)',
  chaos_essence_shard: 'Tối đa 3/tuần • 3 Mảnh + 1 Đồ Thần Thoại + 2.5k LT chế Tiến Hóa Tinh',
  frame_v17_01_moon_fox: 'Tối đa 1/vĩnh viễn • Khung Bạch Hồ Trăng Khuyết (+10% EXP & LT)',
  frame_v17_02_azure_dragon: 'Tối đa 1/vĩnh viễn • Khung Thanh Long Cuộn Mây (+10% EXP & LT)',
  frame_v17_04_lotus_feather: 'Tối đa 1/vĩnh viễn • Khung Sen Hồng Lông Vũ Ngọc (+10% EXP & LT)',
  frame_v17_09_sapphire_butterfly: 'Tối đa 1/vĩnh viễn • Khung Bướm Lam Pha Lê (+10% EXP & LT)',
  farm_auto_card: 'Tối đa 3/tuần • Tự tưới (-30p chín) & tự thu hoạch DM 24 giờ',
  farm_growth_med: 'Tối đa 4/tuần • Rút ngắn 25% thời gian chín cho 1 đợt /farm',
  farm_yield_starch: 'Tối đa 4/tuần • Tăng +30% Linh Thạch & Linh Quả 1 đợt thu hoạch',
};

function patchShopDacBietSelectorModal(tree) {
  const selOpenCard = tree.find((el) => el.id === 'sel_ss_open_card');
  const cardApi = tree.find((el) => el.id === 'ss_card_api');
  const cardMsg = tree.find((el) => el.id === 'ss_card_msg');
  if (!selOpenCard || !cardApi || !cardMsg) return false;

  if (selOpenCard.data?.data) {
    selOpenCard.data.data.placeholder = 'Mở Thẻ Chọn Thần Thoại (1–10 thẻ/lượt) — chọn 1/7 nhóm...';
    selOpenCard.data.data.customVariableName = 'picked_ss_card_group';
    selOpenCard.data.data.showReplies = 'show';
    selOpenCard.data.data.who_can_press = 'user';
    selOpenCard.data.data.who_can_press_message = AUTHOR_ONLY_MSG;
  }

  const removeIds = new Set(['ss_card_modal', 'ss_card_ack']);
  const dropEdgePairs = new Set([
    'sel_ss_open_card->ss_card_api',
    'sel_ss_open_card->ss_card_modal',
    'ss_card_modal->ss_card_ack',
    'ss_card_ack->ss_card_api',
  ]);
  for (let i = tree.length - 1; i >= 0; i--) {
    const el = tree[i];
    if (removeIds.has(el.id) || (el.source && el.target && dropEdgePairs.has(`${el.source}->${el.target}`))) {
      tree.splice(i, 1);
    }
  }

  const sx = selOpenCard.position?.x ?? 740;
  const sy = selOpenCard.position?.y ?? 1200;

  const tmpGb = new V18BGraphBuilder();
  tmpGb.modal('ss_card_modal', {
    modalId: 'ss_card_qty',
    title: 'Mở Thẻ Chọn Thần Thoại',
    label: 'Số lượng thẻ muốn mở (1–10)',
    variable: 'qty',
    placeholder: 'Min: 1 • Max: 10 thẻ/lượt (ưu tiên món chưa có)',
    defaultValue: '1',
    minLength: '1',
    maxLength: '2',
    x: sx,
    y: sy + 130,
  });
  embedMsg(tmpGb, 'ss_card_ack', {
    editId: 'ss_card_ack',
    title: `${uidEm('mythic_selector_card', 'su_tier_thanthoai')} Đang mở Thẻ Chọn Thần Thoại...`,
    description: 'Đang mở **{ss_card_qty.qty}** Thẻ Chọn Thần Thoại, vui lòng đợi trong giây lát...',
    color: '#ec4899',
    target: { reply: true },
    ephemeral: false,
  }, { x: sx, y: sy + 260 });

  if (cardApi.position) {
    cardApi.position = { x: sx, y: sy + 410 };
  }
  if (cardApi.data?.data?.request_options) {
    cardApi.data.data.request_options.rawBody = '{"userId":"{user_id}","category":"{picked_ss_card_group}","qty":"{ss_card_qty.qty}"}';
  }

  if (cardMsg.position) {
    cardMsg.position = { x: sx, y: sy + 570 };
  }
  if (cardMsg.data?.data) {
    cardMsg.data.data.ephemeral = false;
    cardMsg.data.data.target = { editId: 'ss_card_ack' };
    cardMsg.data.data.action_id = 'ss_card_ack';
    if (cardMsg.data.data.message?.embeds?.[0]) {
      cardMsg.data.data.message.embeds[0].description = '{ss_card_res.response.message}';
    }
  }

  tree.push(
    ...tmpGb.nodes,
    {
      source: 'sel_ss_open_card',
      sourceHandle: 'action',
      target: 'ss_card_modal',
      targetHandle: 'action',
      animated: false,
      arrowHeadType: 'arrowclosed',
      type: 'custom',
      id: 'reactflow__edge-sel_ss_open_cardaction-ss_card_modalaction',
    },
    {
      source: 'ss_card_modal',
      sourceHandle: 'action',
      target: 'ss_card_ack',
      targetHandle: 'action',
      animated: false,
      arrowHeadType: 'arrowclosed',
      type: 'custom',
      id: 'reactflow__edge-ss_card_modalaction-ss_card_ackaction',
    },
    {
      source: 'ss_card_ack',
      sourceHandle: 'action',
      target: 'ss_card_api',
      targetHandle: 'action',
      animated: false,
      arrowHeadType: 'arrowclosed',
      type: 'custom',
      id: 'reactflow__edge-ss_card_ackaction-ss_card_apiaction',
    },
  );
  return true;
}

// ============================================================================
// 1D. /buff [Thay thế /exp] — Xem Toàn Bộ Tổng Luck, EXP, LT, Explorer & Farm
// ============================================================================
export function buildBuffCmd() {
  const gb = new V18BGraphBuilder();
  gb.rootSlash('buff', 'Xem toàn bộ tổng Luck, EXP, Linh Thạch, Giảm giá, Lực Pet, Explorer & Farm đang kích hoạt', { ephemeral: false });
  gb.errorHandlerWait();
  gb.option('user', 'user', 'Thành viên muốn xem (bỏ trống để xem của bản thân)', { required: false, x: 420, y: 0 });

  embedMsg(gb, 'buff_ack', {
    editId: 'buff_ack',
    title: `${uidEm('su_sparkle')} Đang tổng hợp toàn bộ chỉ số Buff...`,
    description: 'Đang kiểm tra Luck, EXP, Linh Thạch, Explorer & Farm...',
    color: '#3b82f6',
    target: { reply: true },
  }, { x: 0, y: 200 });
  gb.link('root', 'buff_ack');

  gb.cond('buff_has_u', 'comparison', { base_value: '{option_user}', target: { self: true } }, { x: 0, y: 360 });
  gb.link('buff_ack', 'buff_has_u');
  gb.branch('buff_has_u', 'buff_has_u_yes', 'comparison', { type: 'matches_pattern', comparison_value: '^[0-9]+$' }, { x: -300, y: 500 });
  gb.elseBranch('buff_has_u', 'buff_has_u_no', 'comparison', { x: 300, y: 500 });

  apiAction(
    gb,
    'buff_opt_api',
    'buff_opt_res',
    'GET',
    `${BACKEND_BASE}/api/buff/{option_user}?fallbackUserId={user_id}&fallbackName={encode_text[{user_displayName[option_user]}]}`,
    '',
    { x: -300, y: 660 },
  );
  gb.link('buff_has_u_yes', 'buff_opt_api');
  embedMsg(gb, 'buff_opt_msg', {
    action_id: 'buff_ack',
    title: '{buff_opt_res.response.title}',
    description: '{buff_opt_res.response.description}',
    color: '#a855f7',
    target: { editId: 'buff_ack' },
  }, { x: -300, y: 830 });
  gb.link('buff_opt_api', 'buff_opt_msg');

  apiAction(
    gb,
    'buff_self_api',
    'buff_self_res',
    'GET',
    `${BACKEND_BASE}/api/buff/{user_id}?fallbackName={encode_text[{user_displayName}]}`,
    '',
    { x: 300, y: 660 },
  );
  gb.link('buff_has_u_no', 'buff_self_api');
  embedMsg(gb, 'buff_self_msg', {
    action_id: 'buff_ack',
    title: '{buff_self_res.response.title}',
    description: '{buff_self_res.response.description}',
    color: '#a855f7',
    target: { editId: 'buff_ack' },
  }, { x: 300, y: 830 });
  gb.link('buff_self_api', 'buff_self_msg');

  return [...gb.nodes, ...gb.edges];
}

function patchDropdownDescs(tree, menuIds, descMap) {
  let count = 0;
  for (const el of tree) {
    if (el.type !== 'advMessageSelectMenu' || !menuIds.includes(el.id)) continue;
    const opts = el.data?.data?.basic_options || [];
    for (const o of opts) {
      const next = descMap[o.value];
      if (next) {
        o.description = next;
        count += 1;
      }
    }
  }
  return count;
}

function updateAiPromptV18B(oldPrompt) {
  let text = String(oldPrompt || '');
  text = text.replace(/v1\.8A/g, 'v1.8');
  if (!text.includes('Thiện Cảm Linh Thú')) {
    text = text.replace(
      '/shop, /shop_dacbiet, /exchange hỗ trợ Modal nhập số lượng trực tiếp (tới 50×/lần).',
      '/shop, /shop_dacbiet, /exchange hỗ trợ Modal nhập số lượng trực tiếp (tới 50×/lần). Mới Ver 1.8: /pet là hub Thiện Cảm & Tâm Tình AI với Linh Thú (lệnh chọn role Pet đổi tên thành /pet_role) gồm 5 thang bậc (3/5/7/8/10), tối đa +40% Lực Pet, +30% EXP /upgrade, +15% Sống /explorer, +50% EXP Tu Sĩ, +15% LT toàn nguồn (trừ minigames/tách/đổi), Tự Thu Hoạch Farm (Bậc 5-10), Quà Đồng Hành (Bậc 4+), và 40 Khung Avatar Chân Thần độc quyền (+50% LT Điểm danh/Nghề & +50% EXP Chat/Voice). Dùng /frames để xem toàn bộ Khung Avatar & Ảnh Nền kèm ID trang bị qua /equip.',
    );
  } else if (!text.includes('/frames')) {
    text += ' Dùng /frames để xem toàn bộ Khung Avatar & Ảnh Nền hiện có kèm mã ID trang bị qua /equip.';
  }
  return text;
}

function validateTreeStrict(els, label) {
  for (const el of els) {
    if (el.type === 'advMessageSelectMenu') {
      const opts = el.data?.data?.basic_options || [];
      if (opts.length === 0 || opts.length > 25) {
        throw new Error(`Select menu "${el.id}" in ${label} has ${opts.length} options`);
      }
    }
    if (el.type === 'conditionChild') {
      const d = el.data?.data || {};
      if (d.type === 'matches_pattern') {
        const p = d.comparison_value ?? d.value;
        if (typeof p === 'string') validateRegexSafety(p, `${label}.${el.id}`);
      }
    }
  }
  const v = validateGraph(els);
  if (Array.isArray(v) && v.length > 0) {
    throw new Error(`validateGraph failed for ${label}: ${v.join('; ')}`);
  }
  if (v && !Array.isArray(v) && (v.ok === false || v.valid === false || (Array.isArray(v.errors) && v.errors.length > 0))) {
    throw new Error(`validateGraph failed for ${label}: ${JSON.stringify(v)}`);
  }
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
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const onlyArg = args.find((a) => a.startsWith('--only='));
  const onlySet = onlyArg ? new Set(onlyArg.slice(7).split(',').map((s) => s.trim().toLowerCase())) : null;
  const shouldRun = (k) => !onlySet || onlySet.has(k);

  console.log(`\n============================================================`);
  console.log(`SuMi Family Ver 1.8B BotGhost Deployer (${dryRun ? 'DRY RUN' : 'LIVE CDP'})`);
  console.log(`============================================================\n`);

  if (dryRun) {
    const elsPet = buildPetBondCmd(null);
    validateTreeStrict(elsPet, 'pet');
    const elsFrames = buildFramesCmd();
    validateTreeStrict(elsFrames, 'frames');
    console.log(`[DRY-RUN OK] /pet: ${elsPet.length} els | /frames: ${elsFrames.length} els`);
    return;
  }

  const liveState = await fetchLiveState();
  const cmdMap = new Map(liveState.cmds.map((c) => [c.name, c]));
  const aiEv = liveState.events.find((e) => e.id === AI_MENTION_INT_ID || e.int_id === AI_MENTION_INT_ID);
  if (!aiEv) throw new Error('AI Mention event not found in live BotGhost state!');

  const aiTree = JSON.parse(LZString.decompressFromBase64(aiEv.compressed_tree));
  const gemNode = aiTree.find((el) => el.id === 'act_other_api_gemini' || (el.data?.data?.type === 'api_action' && String(el.data?.data?.request_options?.url || '').includes('generativelanguage.googleapis.com')));
  const gemCfg = gemNode?.data?.data?.request_options
    ? { url: gemNode.data.data.request_options.url, headers: gemNode.data.data.request_options.headers }
    : null;
  if (!gemCfg) throw new Error('Could not read Gemini API config from live AI Mention event!');

  const specs = [];

  // 1. /pet_role [CLONE of old /pet] (CHỈ clone nếu /pet cũ chưa phải là Pet Bond Hub)
  if (shouldRun('pet_role')) {
    const oldPet = cmdMap.get('pet');
    const oldPetRole = cmdMap.get('pet_role');
    if (oldPet && !oldPetRole) {
      const oldTree = JSON.parse(LZString.decompressFromBase64(oldPet.compressed_tree));
      const rootNode = oldTree.find((e) => e.id === 'root');
      if (rootNode?.data && !oldTree.some((e) => e.id === 'pet_hub_api')) {
        rootNode.data.title = 'pet_role';
        validateTreeStrict(oldTree, 'pet_role');
        specs.push({ name: 'pet_role', kind: 'slash', groupId: oldPet.groupId || PROFILE_GROUP_ID, enabled: oldPet.enabled, elements: oldTree });
      }
    } else if (oldPetRole) {
      console.log('  [SKIP] /pet_role already exists cleanly.');
    }
  }

  // 2. /pet [Ver 1.8B Bond Hub]
  if (shouldRun('pet')) {
    const els = buildPetBondCmd(gemCfg);
    validateTreeStrict(els, 'pet');
    specs.push({ name: 'pet', kind: 'slash', groupId: PROFILE_GROUP_ID, enabled: true, elements: els });
  }

  // 2B. /frames [Kho Sở Hữu Khung Avatar & Ảnh Nền]
  if (shouldRun('frames')) {
    const els = buildFramesCmd();
    validateTreeStrict(els, 'frames');
    specs.push({ name: 'frames', kind: 'slash', groupId: PROFILE_GROUP_ID, enabled: true, elements: els });
  }

  // 2C. /shop & /shop_dacbiet [PATCH Dropdowns — Không Cụt Chữ]
  if (shouldRun('shop')) {
    const shopCmd = cmdMap.get('shop');
    if (shopCmd?.compressed_tree) {
      const shopTree = JSON.parse(LZString.decompressFromBase64(shopCmd.compressed_tree));
      const patched = patchDropdownDescs(shopTree, ['sel_shop_cons', 'sel_shop_cons_2'], SHOP_CONS_SHORT_DESCS);
      if (patched > 0) {
        validateTreeStrict(shopTree, 'shop');
        specs.push({ name: 'shop', kind: 'slash', groupId: shopCmd.groupId || PROFILE_GROUP_ID, enabled: shopCmd.enabled, elements: shopTree });
      }
    }
  }
  if (shouldRun('shop_dacbiet')) {
    const ssCmd = cmdMap.get('shop_dacbiet');
    if (ssCmd?.compressed_tree) {
      const ssTree = JSON.parse(LZString.decompressFromBase64(ssCmd.compressed_tree));
      const patched = patchDropdownDescs(ssTree, ['sel_ss_buy'], SPECIAL_SHOP_SHORT_DESCS);
      const modalPatched = patchShopDacBietSelectorModal(ssTree);
      if (patched > 0 || modalPatched) {
        validateTreeStrict(ssTree, 'shop_dacbiet');
        specs.push({ name: 'shop_dacbiet', kind: 'slash', groupId: ssCmd.groupId || PROFILE_GROUP_ID, enabled: ssCmd.enabled, elements: ssTree });
      }
    }
  }

  // 2D. /buff [Thay thế /exp] + Tắt /exp cũ
  if (shouldRun('buff')) {
    const els = buildBuffCmd();
    validateTreeStrict(els, 'buff');
    specs.push({ name: 'buff', kind: 'slash', groupId: PROFILE_GROUP_ID, enabled: true, elements: els });
    const oldExp = cmdMap.get('exp');
    if (oldExp?.compressed_tree && oldExp.enabled !== false) {
      const expTree = JSON.parse(LZString.decompressFromBase64(oldExp.compressed_tree));
      const rootNode = expTree.find((n) => n.id === 'root');
      if (rootNode?.data) rootNode.data.enabled = false;
      specs.push({ name: 'exp', kind: 'slash', groupId: oldExp.groupId || PROFILE_GROUP_ID, enabled: false, elements: expTree });
    }
  }

  // 3. AI Mention [PATCH Ver 1.8B]
  if (shouldRun('ai')) {
    let patchedCount = 0;
    for (const el of aiTree) {
      if (el.type === 'action' && el.data?.data?.type === 'api_action' && typeof el.data?.data?.request_options?.rawBody === 'string') {
        const raw = el.data.data.request_options.rawBody;
        if (!/KIẾN THỨC CHÍNH THỨC/.test(raw)) continue;
        const bodyObj = JSON.parse(raw);
        if (bodyObj?.systemInstruction?.parts?.[0]?.text) {
          bodyObj.systemInstruction.parts[0].text = updateAiPromptV18B(bodyObj.systemInstruction.parts[0].text);
          el.data.data.request_options.rawBody = JSON.stringify(bodyObj);
          patchedCount += 1;
        }
      }
    }
    if (patchedCount > 0) {
      validateTreeStrict(aiTree, aiEv.name);
      specs.push({ name: aiEv.name, kind: 'event', groupId: aiEv.groupId || PROFILE_GROUP_ID, enabled: aiEv.enabled, elements: aiTree });
    }
  }

  console.log(`Deploying ${specs.length} BotGhost updates via Edge CDP...`);
  for (let i = 0; i < specs.length; i++) {
    const sp = specs[i];
    console.log(`[${i + 1}/${specs.length}] Deploying ${sp.kind} "${sp.name}" (${sp.elements.length} els)...`);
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
    console.log(`  [OK] ${sp.kind}:${sp.name} | prob=${res.probText} | canSave=${res.canSave} | builderSaveRequired=${res.builderSaveRequired} | nodes=${res.savedSummary?.decompressedCount}`);
    if (i + 1 < specs.length) await new Promise((r) => setTimeout(r, 800));
  }
  console.log('\n[DONE] Ver 1.8B BotGhost deployed & verified!');
}

const isCli = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isCli) {
  main().catch((err) => {
    console.error('[DEPLOY FAILED]', err);
    process.exit(1);
  });
}
