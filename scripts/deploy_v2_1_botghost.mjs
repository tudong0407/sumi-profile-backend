/**
 * scripts/deploy_v2_1_botghost.mjs
 * Triển khai các lệnh Ver 2.1 lên BotGhost Dashboard qua Edge CDP (http://127.0.0.1:9222):
 *   - --only=tienhoa   (Task 4: 4-Tab Hướng A + Modal tiếng Việt sạch)
 *   - --only=quanli    (Task 6: Việt hóa 100% + Bảo Dưỡng Quán)
 *   - --only=testbuild (Task 7: Đấu thử Bộ 1/2/3)
 *   - --only=wiki      (Task 9: Rút gọn /wiki thành Cổng Link Web)
 *   - --only=autoroll  (Task 10: /autoroll)
 * Usage:
 *   node scripts/deploy_v2_1_botghost.mjs --only=tienhoa --dry-run
 *   node scripts/deploy_v2_1_botghost.mjs --only=tienhoa --apply
 */
import WebSocket from 'ws';
globalThis.WebSocket = WebSocket;

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import LZString from 'lz-string';
import {
  GraphBuilder,
  GA_GROUP_ID,
  deployViaCDP,
  validateGraph,
  attachUpdateAckBranch,
} from './ga_builder_lib.mjs';
import { em, emId } from '../src/config/emojiHelper.js';

const BACKEND_BASE = 'https://api.thodong.com';
const AUTHOR_ONLY_MSG = `${em('ui_warn') || '[!]'} Chỉ người dùng lệnh mới được thao tác trên bảng này! Hãy tự gọi lệnh của bạn nhé.`;
const CUSTOM_EMOJIS_RAW = JSON.parse(
  fs.readFileSync(new URL('../src/config/custom_emojis.json', import.meta.url), 'utf8'),
);

function uidId(name, fallbackKey = 'su_sparkle') {
  return CUSTOM_EMOJIS_RAW[name]?.id || CUSTOM_EMOJIS_RAW[fallbackKey]?.id || emId(fallbackKey) || '';
}

function apiAction(gb, id, resVar, method, url, rawBody = '', pos = { x: 0, y: 0 }) {
  return gb.act(id, 'api_action', {
    name: resVar,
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
  }, pos);
}

function embedMsg(
  gb,
  id,
  { title = '', description = '', color = '#8b5cf6', imageUrl = '', footer = '', editId = null, actionId = null, ephemeral = false },
  pos = { x: 0, y: 0 },
) {
  const data = {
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
        thumbnail: { url: '' },
        image: { url: imageUrl || '' },
        footer: { text: footer || '', icon_url: '' },
      }],
    },
    components: [],
    componentsV2Data: null,
    reactions: '',
  };
  if (editId) {
    data.editId = editId;
    data.action_id = editId;
  } else if (actionId) {
    data.editId = actionId;
    data.action_id = actionId;
  }
  return gb.act(id, 'advanced_message', data, pos);
}

const STYLE_ALIAS = {
  '1': 'PRIMARY',
  '2': 'SECONDARY',
  '3': 'SUCCESS',
  '4': 'DANGER',
  '5': 'LINK',
};

function btnCfg(label, style = 'PRIMARY', _customId = '', row = '1', weight = '1', showReplies = 'hide', whoCanPress = 'user', emojiKey = 'su_sparkle') {
  const eid = uidId(emojiKey);
  const rawStyle = String(style || 'PRIMARY').trim().toUpperCase();
  return {
    label,
    style: STYLE_ALIAS[rawStyle] || rawStyle || 'PRIMARY',
    emoji: eid ? { id: eid, name: emojiKey, animated: false } : undefined,
    emoji_id: eid || undefined,
    row: String(row),
    weight: String(weight),
    orderComponent: true,
    showReplies,
    who_can_press: whoCanPress,
    ...(whoCanPress === 'user' ? { who_can_press_message: AUTHOR_ONLY_MSG } : {}),
  };
}

function multiModalAct(gb, id, modalId, title, fields, pos = { x: 0, y: 0 }) {
  return gb.act(id, 'modal', {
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
  }, pos);
}

function addSelectMenu(gb, id, parentMsgId, {
  placeholder,
  customVariableName,
  basic_options,
  row = '1',
  weight = '1',
  showReplies = 'hide',
  who_can_press = 'user',
  who_can_press_message = AUTHOR_ONLY_MSG,
}, { x = 0, y = 0 } = {}) {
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
        placeholder: String(placeholder || 'Chọn thao tác...').slice(0, 140),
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
// TASK 4: /tienhoa (Hướng A: Overview + 4 Tabs + Clean Vietnamese Modals)
// ============================================================================
export function buildTienHoaV21Command() {
  const gb = new GraphBuilder();
  gb.rootSlash('tienhoa', 'Điện Tiến Hóa Chân Thần & Đột Phá Hồn Nguyên (/tienhoa)', { ephemeral: false });
  gb.errorHandlerWait();

  gb.option('che_do', 'string', 'Chế độ nhanh: xem (mặc định), tienhoa (Pet), chetao (Hồng Mông)', {
    required: false,
    choices: ['xem', 'tienhoa', 'chetao'],
    x: 420,
    y: 0,
  });
  gb.option('linh_thu', 'string', 'Mã/UID Linh Thú (tienhoa) hoặc Đồ Thần Thoại thường (chetao)', {
    required: false,
    x: 700,
    y: 0,
  });
  gb.option('muc_phi', 'string', 'Gói phí LT Tiến Hóa Pet (mặc định 9000 = 100%)', {
    required: false,
    choices: ['1000', '3000', '5000', '7000', '9000'],
    x: 980,
    y: 0,
  });

  embedMsg(gb, 'th_ack', {
    title: `${em('evo_crystal', em('su_sparkle'))} Đang mở Điện Tiến Hóa Chân Thần...`,
    description: 'Đang tải Linh Thạch, đá tiến hóa và danh sách Linh Thú / Vũ Khí của bạn...',
    color: '#fb7185',
    actionId: 'th_ack',
  }, { x: 0, y: 170 });
  gb.link('root', 'th_ack');

  const cMode = gb.cond('th_mode_cond', 'comparison', { base_value: '{option_che_do}', target: { self: true } }, { x: 0, y: 340 });
  gb.link('th_ack', cMode);
  const brEvo = gb.branch(cMode, 'th_br_evo', 'comparison', { type: 'equal_to', comparison_value: 'tienhoa', ignoreCase: true }, { x: -1600, y: 500 });
  const brCraft = gb.branch(cMode, 'th_br_craft', 'comparison', { type: 'equal_to', comparison_value: 'chetao', ignoreCase: true }, { x: 1600, y: 500 });
  const brHub = gb.elseBranch(cMode, 'th_br_hub', 'comparison', { x: 0, y: 500 });

  // --- Legacy Shortcut A: /tienhoa che_do:tienhoa ---
  apiAction(gb, 'th_evo_slash_api', 'th_evo_slash_res', 'POST', `${BACKEND_BASE}/api/tienhoa/evolve`, JSON.stringify({
    userId: '{user_id}',
    petType: '{option_linh_thu}',
    ltTier: '{option_muc_phi}',
  }), { x: -1600, y: 660 });
  gb.link(brEvo, 'th_evo_slash_api');
  const evoSlashOk = attachUpdateAckBranch(gb, 'ths_e', 'th_evo_slash_api', 'th_evo_slash_res', { editId: 'th_ack', x: -1600, y: 820 });
  embedMsg(gb, 'th_evo_slash_msg', {
    title: '{th_evo_slash_res.response.title}',
    description: '{th_evo_slash_res.response.message}',
    imageUrl: '{th_evo_slash_res.response.evolved_image_url}',
    color: '#f43f5e',
    editId: 'th_ack',
  }, { x: -1600, y: 1020 });
  gb.link(evoSlashOk, 'th_evo_slash_msg');

  // --- Legacy Shortcut B: /tienhoa che_do:chetao ---
  apiAction(gb, 'th_craft_slash_prev', 'th_cp_slash_res', 'POST', `${BACKEND_BASE}/api/tienhoa/craft-crystal`, JSON.stringify({
    userId: '{user_id}',
    targetPetType: '{option_linh_thu}',
    confirmed: false,
  }), { x: 1600, y: 660 });
  gb.link(brCraft, 'th_craft_slash_prev');
  const craftSlashOk = attachUpdateAckBranch(gb, 'ths_c', 'th_craft_slash_prev', 'th_cp_slash_res', { editId: 'th_ack', x: 1600, y: 820 });
  const cSlashConfirm = gb.cmp('th_cp_slash_need', '{th_cp_slash_res.response.requires_confirmation}', 'true', 'equal_to', { ignoreCase: true }, { x: 1600, y: 1000 });
  gb.link(craftSlashOk, cSlashConfirm.condId);

  embedMsg(gb, 'th_cp_slash_msg', {
    title: `${em('chaos_essence_shard', em('su_sparkle'))} XÁC NHẬN RÈN HỒNG MÔNG TINH (1/2)`,
    description: '{th_cp_slash_res.response.message}',
    color: '#f59e0b',
    editId: 'th_ack',
  }, { x: 1450, y: 1180 });
  gb.link(cSlashConfirm.yes, 'th_cp_slash_msg');
  const bSlashConfirm = gb.advBtn('th_btn_slash_confirm', 'th_cp_slash_msg', btnCfg('Xác Nhận Rèn Hồng Mông', '4', 'th_slash_confirm', '1', '1', 'hide', 'user', 'evo_crystal'), { x: 1450, y: 1340 });
  const aSlashExec = apiAction(gb, 'th_craft_slash_exec', 'th_ce_slash_res', 'POST', `${BACKEND_BASE}/api/tienhoa/craft-crystal`, JSON.stringify({
    userId: '{user_id}',
    targetPetId: '{th_cp_slash_res.response.target_pet_id}',
    targetPetType: '{option_linh_thu}',
    confirmed: true,
  }), { x: 1450, y: 1500 });
  const msgSlashDone = embedMsg(gb, 'th_craft_slash_done', {
    title: '{th_ce_slash_res.response.title}',
    description: '{th_ce_slash_res.response.message}',
    color: '#10b981',
    editId: 'th_ack',
  }, { x: 1450, y: 1660 });
  gb.chain([bSlashConfirm, aSlashExec, msgSlashDone]);

  embedMsg(gb, 'th_cp_slash_err', {
    title: '{th_cp_slash_res.response.title}',
    description: '{th_cp_slash_res.response.message}',
    color: '#ef4444',
    editId: 'th_ack',
  }, { x: 1750, y: 1180 });
  gb.link(cSlashConfirm.no, 'th_cp_slash_err');

  // --- Helper: attach Action Modals for each Tab ---
  const attachTabActions = (tabKey, msgId, xCenter, yBase, tagPrefix) => {
    if (tabKey === 'pet_evo') {
      const b = gb.advBtn(`th_${tagPrefix}_b_pet`, msgId, btnCfg('Tiến Hóa Linh Thú', '1', `th_${tagPrefix}_pet`, '1', '1', 'hide', 'user', 'su_tier_toithuong'), { x: xCenter, y: yBase });
      const m = multiModalAct(gb, `th_${tagPrefix}_m_pet`, `th_${tagPrefix}_m_pet`, 'Tiến Hóa Linh Thú Chân Thần', [
        { label: 'Mã hoặc UID Linh Thú (vd: cuu_vi_hong_ho)', variable: 'pet_ref', placeholder: 'Nhập mã hoặc UID Linh Thú...', required: true },
        { label: 'Mức phí LT (1000 / 3000 / 5000 / 7000 / 9000)', variable: 'lt_tier', placeholder: '9000 (100% thành công)', required: false, defaultValue: '9000' },
      ], { x: xCenter, y: yBase + 130 });
      const a = apiAction(gb, `th_${tagPrefix}_a_pet`, `th_${tagPrefix}_r_pet`, 'POST', `${BACKEND_BASE}/api/tienhoa/evolve`, JSON.stringify({
        userId: '{user_id}',
        petType: `{th_${tagPrefix}_m_pet.pet_ref}`,
        ltTier: `{th_${tagPrefix}_m_pet.lt_tier}`,
      }), { x: xCenter, y: yBase + 260 });
      const out = embedMsg(gb, `th_${tagPrefix}_o_pet`, {
        title: `{th_${tagPrefix}_r_pet.response.title}`,
        description: `{th_${tagPrefix}_r_pet.response.message}`,
        imageUrl: `{th_${tagPrefix}_r_pet.response.evolved_image_url}`,
        color: '#f43f5e',
        ephemeral: true,
      }, { x: xCenter, y: yBase + 390 });
      gb.chain([b, m, a, out]);
    } else if (tabKey === 'weapon_evo') {
      const b = gb.advBtn(`th_${tagPrefix}_b_wep`, msgId, btnCfg('Tiến Hóa Vũ Khí', '1', `th_${tagPrefix}_wep`, '1', '1', 'hide', 'user', 'su_crossed_swords'), { x: xCenter, y: yBase });
      const m = multiModalAct(gb, `th_${tagPrefix}_m_wep`, `th_${tagPrefix}_m_wep`, 'Tiến Hóa Vũ Khí Chân Thần', [
        { label: 'Mã hoặc UID Vũ Khí (bỏ trống = tự chọn)', variable: 'item_id', placeholder: 'VD: weapon_mythic_1 (hoặc bỏ trống)', required: false, defaultValue: '' },
        { label: 'Vũ Khí phôi hiến tế (bỏ trống = tự lấy dư)', variable: 'sac_id', placeholder: 'Bỏ trống để tự lấy Vũ Khí Thần Thoại dư', required: false, defaultValue: '' },
      ], { x: xCenter, y: yBase + 130 });
      const a = apiAction(gb, `th_${tagPrefix}_a_wep`, `th_${tagPrefix}_r_wep`, 'POST', `${BACKEND_BASE}/api/evolution/weapon`, JSON.stringify({
        userId: '{user_id}',
        itemId: `{th_${tagPrefix}_m_wep.item_id}`,
        sacrificeItemId: `{th_${tagPrefix}_m_wep.sac_id}`,
      }), { x: xCenter, y: yBase + 260 });
      const out = embedMsg(gb, `th_${tagPrefix}_o_wep`, {
        title: `{th_${tagPrefix}_r_wep.response.title}`,
        description: `{th_${tagPrefix}_r_wep.response.message}`,
        imageUrl: `{th_${tagPrefix}_r_wep.response.evolved_image_url}`,
        color: '#8b5cf6',
        ephemeral: true,
      }, { x: xCenter, y: yBase + 390 });
      gb.chain([b, m, a, out]);
    } else if (tabKey === 'hon_nguyen') {
      const b = gb.advBtn(`th_${tagPrefix}_b_hn`, msgId, btnCfg('Đột Phá Hồn Nguyên', '4', `th_${tagPrefix}_hn`, '1', '1', 'hide', 'user', 'su_tier_honnguyen'), { x: xCenter, y: yBase });
      const m = multiModalAct(gb, `th_${tagPrefix}_m_hn`, `th_${tagPrefix}_m_hn`, 'Đột Phá Tối Thượng Hồn Nguyên', [
        { label: 'Mã hoặc UID Thú Nhân (bỏ trống = Pet Chính)', variable: 'pet_ref', placeholder: 'VD: cuu_vi_hong_ho hoặc bỏ trống', required: false, defaultValue: '' },
      ], { x: xCenter, y: yBase + 130 });
      const a = apiAction(gb, `th_${tagPrefix}_a_hn`, `th_${tagPrefix}_r_hn`, 'POST', `${BACKEND_BASE}/api/evolution/hon-nguyen`, JSON.stringify({
        userId: '{user_id}',
        petId: `{th_${tagPrefix}_m_hn.pet_ref}`,
        petType: `{th_${tagPrefix}_m_hn.pet_ref}`,
      }), { x: xCenter, y: yBase + 260 });
      const out = embedMsg(gb, `th_${tagPrefix}_o_hn`, {
        title: `{th_${tagPrefix}_r_hn.response.title}`,
        description: `{th_${tagPrefix}_r_hn.response.message}`,
        imageUrl: `{th_${tagPrefix}_r_hn.response.evolved_image_url}`,
        color: '#ec4899',
        ephemeral: true,
      }, { x: xCenter, y: yBase + 390 });
      gb.chain([b, m, a, out]);
    } else if (tabKey === 'craft') {
      // Action 1: Rèn Hồng Mông Tiến Hóa Tinh (2-step safe confirmation!)
      const bHm = gb.advBtn(`th_${tagPrefix}_b_hm`, msgId, btnCfg('Rèn Hồng Mông Tinh', '1', `th_${tagPrefix}_hm`, '1', '1', 'hide', 'user', 'evo_crystal'), { x: xCenter - 150, y: yBase });
      const mHm = multiModalAct(gb, `th_${tagPrefix}_m_hm`, `th_${tagPrefix}_m_hm`, 'Rèn Hồng Mông Tiến Hóa Tinh', [
        { label: 'Mã hoặc UID Đồ Thần Thoại thường làm phôi', variable: 'sac_ref', placeholder: 'VD: weapon_mythic_4 hoặc tên Pet/Vực', required: true },
      ], { x: xCenter - 150, y: yBase + 130 });
      const aHmPrev = apiAction(gb, `th_${tagPrefix}_a_hm_p`, `th_${tagPrefix}_r_hm_p`, 'POST', `${BACKEND_BASE}/api/tienhoa/craft-crystal`, JSON.stringify({
        userId: '{user_id}',
        targetPetType: `{th_${tagPrefix}_m_hm.sac_ref}`,
        confirmed: false,
      }), { x: xCenter - 150, y: yBase + 260 });
      const cHmNeed = gb.cmp(`th_${tagPrefix}_c_hm`, `{th_${tagPrefix}_r_hm_p.response.requires_confirmation}`, 'true', 'equal_to', { ignoreCase: true }, { x: xCenter - 150, y: yBase + 390 });
      gb.chain([bHm, mHm, aHmPrev, cHmNeed.condId]);

      const msgHmPrev = embedMsg(gb, `th_${tagPrefix}_o_hm_p`, {
        title: `${em('chaos_essence_shard', em('su_sparkle'))} XÁC NHẬN RÈN HỒNG MÔNG TINH`,
        description: `{th_${tagPrefix}_r_hm_p.response.message}`,
        color: '#f59e0b',
        ephemeral: true,
      }, { x: xCenter - 260, y: yBase + 520 });
      gb.link(cHmNeed.yes, msgHmPrev);
      const bHmConf = gb.advBtn(`th_${tagPrefix}_b_hm_ok`, msgHmPrev, btnCfg('Xác Nhận Rèn Ngay', '4', `th_${tagPrefix}_hm_ok`, '1', '1', 'hide', 'user', 'evo_crystal'), { x: xCenter - 260, y: yBase + 650 });
      const aHmExec = apiAction(gb, `th_${tagPrefix}_a_hm_e`, `th_${tagPrefix}_r_hm_e`, 'POST', `${BACKEND_BASE}/api/tienhoa/craft-crystal`, JSON.stringify({
        userId: '{user_id}',
        targetPetId: `{th_${tagPrefix}_r_hm_p.response.target_pet_id}`,
        targetPetType: `{th_${tagPrefix}_m_hm.sac_ref}`,
        confirmed: true,
      }), { x: xCenter - 260, y: yBase + 780 });
      const msgHmDone = embedMsg(gb, `th_${tagPrefix}_o_hm_e`, {
        title: `{th_${tagPrefix}_r_hm_e.response.title}`,
        description: `{th_${tagPrefix}_r_hm_e.response.message}`,
        color: '#10b981',
        ephemeral: true,
      }, { x: xCenter - 260, y: yBase + 910 });
      gb.chain([bHmConf, aHmExec, msgHmDone]);

      embedMsg(gb, `th_${tagPrefix}_o_hm_err`, {
        title: `{th_${tagPrefix}_r_hm_p.response.title}`,
        description: `{th_${tagPrefix}_r_hm_p.response.message}`,
        color: '#ef4444',
        ephemeral: true,
      }, { x: xCenter - 40, y: yBase + 520 });
      gb.link(cHmNeed.no, `th_${tagPrefix}_o_hm_err`);

      // Action 2: Rèn Chân Thần Binh Tinh (1 clean field!)
      const bBt = gb.advBtn(`th_${tagPrefix}_b_bt`, msgId, btnCfg('Rèn Chân Thần Binh Tinh', '3', `th_${tagPrefix}_bt`, '1', '2', 'hide', 'user', 'chan_than_binh_tinh'), { x: xCenter + 150, y: yBase });
      const mBt = multiModalAct(gb, `th_${tagPrefix}_m_bt`, `th_${tagPrefix}_m_bt`, 'Rèn Chân Thần Binh Tinh', [
        { label: 'Vũ Khí Thần Thoại phôi (bỏ trống = tự chọn)', variable: 'sac_id', placeholder: 'Bỏ trống để tự lấy Vũ Khí Thần Thoại dư', required: false, defaultValue: '' },
      ], { x: xCenter + 150, y: yBase + 130 });
      const aBt = apiAction(gb, `th_${tagPrefix}_a_bt`, `th_${tagPrefix}_r_bt`, 'POST', `${BACKEND_BASE}/api/evolution/craft-binh-tinh`, JSON.stringify({
        userId: '{user_id}',
        sacrificeItemId: `{th_${tagPrefix}_m_bt.sac_id}`,
      }), { x: xCenter + 150, y: yBase + 260 });
      const outBt = embedMsg(gb, `th_${tagPrefix}_o_bt`, {
        title: `{th_${tagPrefix}_r_bt.response.title}`,
        description: `{th_${tagPrefix}_r_bt.response.message}`,
        color: '#10b981',
        ephemeral: true,
      }, { x: xCenter + 150, y: yBase + 390 });
      gb.chain([bBt, mBt, aBt, outBt]);
    }
  };

  // --- Helper: attach 4 Tab buttons to an Overview message ---
  const TABS = [
    { key: 'pet_evo', label: '1. Pet Chân Thần', style: '1', emoji: 'su_tier_toithuong', color: '#fb7185' },
    { key: 'weapon_evo', label: '2. Vũ Khí Chân Thần', style: '1', emoji: 'su_crossed_swords', color: '#8b5cf6' },
    { key: 'hon_nguyen', label: '3. Hồn Nguyên', style: '4', emoji: 'su_tier_honnguyen', color: '#ec4899' },
    { key: 'craft', label: '4. Xưởng Rèn Đá', style: '3', emoji: 'evo_crystal', color: '#10b981' },
  ];

  // Overview Cycle 0
  apiAction(gb, 'th_hub_api_0', 'th_hub_res_0', 'GET', `${BACKEND_BASE}/api/tienhoa/hub/{user_id}?tab=overview`, '', { x: 0, y: 660 });
  gb.link(brHub, 'th_hub_api_0');
  const hubOk0 = attachUpdateAckBranch(gb, 'thh0', 'th_hub_api_0', 'th_hub_res_0', { editId: 'th_ack', x: 0, y: 820 });
  const ovMsg0 = embedMsg(gb, 'th_ov_msg_0', {
    title: '{th_hub_res_0.response.title}',
    description: '{th_hub_res_0.response.description}',
    color: '#fb7185',
    editId: 'th_ack',
  }, { x: 0, y: 1000 });
  gb.link(hubOk0, ovMsg0);

  TABS.forEach((t, idx) => {
    const xTab = -900 + idx * 600;
    const bTab = gb.advBtn(`th_c0_btn_${t.key}`, ovMsg0, btnCfg(t.label, t.style, `th_c0_${t.key}`, '1', String(idx + 1), 'hide', 'user', t.emoji), { x: xTab, y: 1180 });
    const aTab = apiAction(gb, `th_c0_api_${t.key}`, `th_c0_res_${t.key}`, 'GET', `${BACKEND_BASE}/api/tienhoa/hub/{user_id}?tab=${t.key}`, '', { x: xTab, y: 1310 });
    const mTab = embedMsg(gb, `th_c0_msg_${t.key}`, {
      title: `{th_c0_res_${t.key}.response.title}`,
      description: `{th_c0_res_${t.key}.response.description}`,
      color: t.color,
      editId: 'th_ack',
    }, { x: xTab, y: 1440 });
    gb.chain([bTab, aTab, mTab]);

    attachTabActions(t.key, mTab, xTab - 80, 1620, `c0_${t.key}`);

    // Row 2: Về Tổng Quan (Cycle 1 -> allows switching to another Tab!)
    const bBack = gb.advBtn(`th_c0_back_${t.key}`, mTab, btnCfg('Về Tổng Quan', '2', `th_c0_back_${t.key}`, '2', '1', 'hide', 'user', 'su_wiki_scroll'), { x: xTab + 140, y: 1620 });
    const aBack = apiAction(gb, `th_c1_api_${t.key}`, `th_c1_res_${t.key}`, 'GET', `${BACKEND_BASE}/api/tienhoa/hub/{user_id}?tab=overview`, '', { x: xTab + 140, y: 1750 });
    const ovMsg1 = embedMsg(gb, `th_ov_msg_1_${t.key}`, {
      title: `{th_c1_res_${t.key}.response.title}`,
      description: `{th_c1_res_${t.key}.response.description}`,
      color: '#fb7185',
      editId: 'th_ack',
    }, { x: xTab + 140, y: 1880 });
    gb.chain([bBack, aBack, ovMsg1]);

    // Cycle 1: 4 Tab buttons -> Action Modals
    TABS.forEach((t2, idx2) => {
      const x2 = xTab + (idx2 - 1.5) * 140;
      const bTab2 = gb.advBtn(`th_c1_${t.key}_btn_${t2.key}`, ovMsg1, btnCfg(t2.label, t2.style, `th_c1_${t.key}_${t2.key}`, '1', String(idx2 + 1), 'hide', 'user', t2.emoji), { x: x2, y: 2040 });
      const aTab2 = apiAction(gb, `th_c1_${t.key}_api_${t2.key}`, `th_c1_${t.key}_res_${t2.key}`, 'GET', `${BACKEND_BASE}/api/tienhoa/hub/{user_id}?tab=${t2.key}`, '', { x: x2, y: 2170 });
      const mTab2 = embedMsg(gb, `th_c1_${t.key}_msg_${t2.key}`, {
        title: `{th_c1_${t.key}_res_${t2.key}.response.title}`,
        description: `{th_c1_${t.key}_res_${t2.key}.response.description}`,
        color: t2.color,
        editId: 'th_ack',
      }, { x: x2, y: 2300 });
      gb.chain([bTab2, aTab2, mTab2]);
      attachTabActions(t2.key, mTab2, x2, 2460, `c1_${t.key}_${t2.key}`);
    });
  });

  return { name: 'tienhoa', kind: 'slash', groupId: GA_GROUP_ID, enabled: true, elements: gb.elements() };
}

// ============================================================================
// TASK 6: /quanli (100% Tiếng Việt + Bảo Dưỡng Quán)
// ============================================================================
export function buildQuanliV21Command() {
  const gb = new GraphBuilder();
  const root = gb.rootSlash('quanli', 'Phố Thương Nghiệp Tiên Giới (/quanli) — Mở quán, Bảo dưỡng, Ví Bé & thu Linh Thạch', { ephemeral: false });
  gb.errorHandlerWait();

  const ack = embedMsg(gb, 'ql_ack', {
    title: `${em('su_sparkle')} Đang mở Phố Thương Nghiệp /quanli...`,
    description: 'Đang tải danh sách quán, độ bền bảo dưỡng, mùa hiện tại và doanh thu của bạn...',
    color: '#ec4899',
    actionId: 'ql_main',
  }, { x: 0, y: 120 });
  gb.link(root, ack);

  const hubApi = apiAction(gb, 'ql_hub_api', 'ql_res', 'POST', `${BACKEND_BASE}/api/quanli/hub`, JSON.stringify({
    userId: '{user_id}',
    username: '{user_displayName}',
    avatarUrl: '{user_icon}',
  }), { x: 0, y: 260 });
  gb.link(ack, hubApi);

  const noAck = attachUpdateAckBranch(gb, 'ql_u', hubApi, 'ql_res', { editId: 'ql_main', x: 0, y: 380 });

  const hubMsg = embedMsg(gb, 'ql_hub_msg', {
    title: '{ql_res.response.title}',
    description: '{ql_res.response.message}',
    color: '#ec4899',
    editId: 'ql_main',
  }, { x: 0, y: 540 });
  gb.link(noAck, hubMsg);

  // Row 1: 100% Vietnamese Select Menu (12 options)
  const menuId = addSelectMenu(gb, 'ql_sel_action', hubMsg, {
    placeholder: 'Chọn thao tác Phố / Bảo Dưỡng / Ví Bé (Tiếng Việt)...',
    customVariableName: 'ql_menu_pick',
    row: '1',
    weight: '1',
    showReplies: 'hide',
    basic_options: [
      { value: 'maintain', label: 'Bảo Dưỡng Quán (Khôi Phục 100%)', description: 'Sửa độ bền về 100% Khang Trang (+3% LT & +5% VIP)', emoji_id: uidId('su_enchant_anvil', 'su_sparkle') },
      { value: 'auto_maintain_toggle', label: 'Bật / Tắt Tự Động Bảo Dưỡng', description: 'Tự sửa quán về 100% khi độ bền xuống dưới 70%', emoji_id: uidId('su_sparkle') },
      { value: 'upgrade', label: 'Nâng Cấp Quán', description: 'Tăng Hiệu suất, Danh tiếng hoặc Sức chứa quán', emoji_id: uidId('su_sparkle') },
      { value: 'renovate', label: 'Đổi Loại Quán (Cải Tạo)', description: 'Đổi sang loại quán khác hợp mùa & khẩu vị Pet', emoji_id: uidId('shop_milk_tea', 'su_sparkle') },
      { value: 'supply', label: 'Nhập Nguyên Liệu Quán', description: 'Nhập gói hàng tăng doanh thu & tỉ lệ Khách Quý', emoji_id: uidId('su_linhthach') },
      { value: 'assign_staff', label: 'Xếp Linh Thú Làm Nhân Viên', description: 'Đặt Pet rảnh vào quán để tăng thưởng phục vụ', emoji_id: uidId('su_pet_paw') },
      { value: 'unassign_staff', label: 'Rút Nhân Viên Về Kho', description: 'Rút Linh Thú đang đứng quán về lại kho', emoji_id: uidId('su_pet_paw') },
      { value: 'relief', label: 'Xoa Dịu Độ Khó Chịu Pet', description: 'Bồi thường khẩn giúp Pet hết đình công ngay', emoji_id: uidId('pet_wallet_pouch', 'su_linhthach') },
      { value: 'deposit', label: 'Nạp Linh Thạch Vào Ví Bé', description: 'Chuyển Linh Thạch từ ví chính sang Ví Bé', emoji_id: uidId('pet_wallet_pouch', 'su_linhthach') },
      { value: 'withdraw', label: 'Rút Linh Thạch Từ Ví Bé', description: 'Rút Linh Thạch cá nhân từ Ví Bé về ví chính', emoji_id: uidId('su_linhthach') },
      { value: 'allowance', label: 'Cài Đặt Tiền Tiêu Vặt Tự Động', description: 'Chọn mức cấp tiêu vặt hằng ngày: Tắt/Tối thiểu/Vừa đủ/Tối đa', emoji_id: uidId('pet_wallet_pouch', 'su_linhthach') },
      { value: 'logs', label: 'Xem Nhật Ký Mua Sắm Của Bé', description: 'Xem các món & quà Pet đã mua khi đi dạo phố', emoji_id: uidId('shop_guestbook', 'su_wiki_scroll') },
    ],
  }, { x: -450, y: 740 });

  const condMenu = gb.cond('ql_menu_cond', 'comparison', { base_value: '{ql_menu_pick}', target: { self: true } }, { x: -450, y: 900 });
  gb.link(menuId, condMenu);

  const MENU_BRANCHES = [
    {
      key: 'maintain',
      title: 'BẢO DƯỠNG QUÁN',
      color: '#10b981',
      modal: {
        title: 'Bảo Dưỡng Quán (Khôi Phục 100%)',
        fields: [
          { label: 'Số thứ tự quán (1–4, bỏ trống = tất cả)', variable: 'shop_id', placeholder: 'VD: 1 hoặc bỏ trống để bảo dưỡng mọi quán', required: false, defaultValue: '' },
        ],
      },
      body: { userId: '{user_id}', action: 'maintain', shopId: '{ql_m_maintain.shop_id}' },
    },
    {
      key: 'auto_maintain_toggle',
      title: 'TỰ ĐỘNG BẢO DƯỠNG QUÁN',
      color: '#14b8a6',
      modal: null,
      body: { userId: '{user_id}', action: 'auto_maintain_toggle' },
    },
    {
      key: 'upgrade',
      title: 'NÂNG CẤP QUÁN',
      color: '#8b5cf6',
      modal: {
        title: 'Nâng Cấp Quán',
        fields: [
          { label: 'Số thứ tự quán (1–4)', variable: 'shop_id', placeholder: '1', required: true, defaultValue: '1' },
          { label: 'Mục nâng (Hiệu suất / Danh tiếng / Sức chứa)', variable: 'axis', placeholder: 'Hiệu suất | Danh tiếng | Sức chứa', required: true, defaultValue: 'Hiệu suất' },
        ],
      },
      body: { userId: '{user_id}', action: 'upgrade', shopId: '{ql_m_upgrade.shop_id}', axis: '{ql_m_upgrade.axis}' },
    },
    {
      key: 'renovate',
      title: 'ĐỔI LOẠI QUÁN',
      color: '#ec4899',
      modal: {
        title: 'Đổi Loại Quán (Cải Tạo)',
        fields: [
          { label: 'Số thứ tự quán (1–4)', variable: 'shop_id', placeholder: '1', required: true, defaultValue: '1' },
          { label: 'Tên quán mới (vd: Trà Sữa, Thịt Nướng)', variable: 'shop_type', placeholder: 'Trà Sữa | Thịt Nướng | Suối Nóng | Kem Tuyết', required: true, defaultValue: 'Trà Sữa' },
        ],
      },
      body: { userId: '{user_id}', action: 'renovate', shopId: '{ql_m_renovate.shop_id}', newShopType: '{ql_m_renovate.shop_type}' },
    },
    {
      key: 'supply',
      title: 'NHẬP NGUYÊN LIỆU QUÁN',
      color: '#f59e0b',
      modal: {
        title: 'Nhập Nguyên Liệu Quán',
        fields: [
          { label: 'Số thứ tự quán (1–4)', variable: 'shop_id', placeholder: '1', required: true, defaultValue: '1' },
          { label: 'Chọn gói nhập hàng (1, 2 hoặc 3)', variable: 'tier', placeholder: '1', required: true, defaultValue: '1' },
        ],
      },
      body: { userId: '{user_id}', action: 'supply', shopId: '{ql_m_supply.shop_id}', tier: '{ql_m_supply.tier}' },
    },
    {
      key: 'assign_staff',
      title: 'XẾP NHÂN VIÊN QUÁN',
      color: '#6366f1',
      modal: {
        title: 'Xếp Linh Thú Làm Nhân Viên',
        fields: [
          { label: 'Số thứ tự quán (1–4)', variable: 'shop_id', placeholder: '1', required: true, defaultValue: '1' },
          { label: 'UID Linh Thú cần xếp', variable: 'pet_id', placeholder: 'Nhập UID Pet trong /linhthu...', required: true, defaultValue: '' },
          { label: 'Vị trí ô nhân viên (1 hoặc 2)', variable: 'slot_pos', placeholder: '1', required: false, defaultValue: '1' },
        ],
      },
      body: { userId: '{user_id}', action: 'assign_staff', shopId: '{ql_m_assign_staff.shop_id}', petId: '{ql_m_assign_staff.pet_id}', slotPos: '{ql_m_assign_staff.slot_pos}' },
    },
    {
      key: 'unassign_staff',
      title: 'RÚT NHÂN VIÊN QUÁN',
      color: '#64748b',
      modal: {
        title: 'Rút Nhân Viên Về Kho',
        fields: [
          { label: 'UID Linh Thú cần rút về kho', variable: 'pet_id', placeholder: 'Nhập UID Pet đang đứng quán...', required: true, defaultValue: '' },
        ],
      },
      body: { userId: '{user_id}', action: 'unassign_staff', petId: '{ql_m_unassign_staff.pet_id}' },
    },
    {
      key: 'relief',
      title: 'XOA DỊU ĐỘ KHÓ CHỊU PET',
      color: '#f43f5e',
      modal: null,
      body: { userId: '{user_id}', action: 'relief' },
    },
    {
      key: 'deposit',
      title: 'NẠP LINH THẠCH VÍ BÉ',
      color: '#ec4899',
      modal: {
        title: 'Nạp Linh Thạch Vào Ví Bé',
        fields: [
          { label: 'Số Linh Thạch cần nạp (vd: 5000)', variable: 'amount', placeholder: '5000', required: true, defaultValue: '5000' },
          { label: 'UID Pet (bỏ trống = Pet Chính)', variable: 'pet_id', placeholder: 'Bỏ trống nếu dùng Pet Chính', required: false, defaultValue: '' },
        ],
      },
      body: { userId: '{user_id}', action: 'deposit', amount_lt: '{ql_m_deposit.amount}', pet_id: '{ql_m_deposit.pet_id}' },
    },
    {
      key: 'withdraw',
      title: 'RÚT LINH THẠCH VÍ BÉ',
      color: '#f59e0b',
      modal: {
        title: 'Rút Linh Thạch Từ Ví Bé',
        fields: [
          { label: 'Số Linh Thạch cần rút (vd: 5000)', variable: 'amount', placeholder: '5000', required: true, defaultValue: '5000' },
          { label: 'UID Pet (bỏ trống = Pet Chính)', variable: 'pet_id', placeholder: 'Bỏ trống nếu dùng Pet Chính', required: false, defaultValue: '' },
        ],
      },
      body: { userId: '{user_id}', action: 'withdraw', amount_lt: '{ql_m_withdraw.amount}', pet_id: '{ql_m_withdraw.pet_id}' },
    },
    {
      key: 'allowance',
      title: 'CÀI ĐẶT TIỀN TIÊU VẶT',
      color: '#8b5cf6',
      modal: {
        title: 'Tiền Tiêu Vặt Tự Động Hằng Ngày',
        fields: [
          { label: 'Chế độ (Tắt / Tối thiểu / Vừa đủ / Tối đa)', variable: 'mode', placeholder: 'Tắt | Tối thiểu | Vừa đủ | Tối đa', required: true, defaultValue: 'Vừa đủ' },
          { label: 'UID Pet (bỏ trống = Pet Chính)', variable: 'pet_id', placeholder: 'Bỏ trống nếu dùng Pet Chính', required: false, defaultValue: '' },
        ],
      },
      body: { userId: '{user_id}', action: 'allowance', mode: '{ql_m_allowance.mode}', pet_id: '{ql_m_allowance.pet_id}' },
    },
    {
      key: 'logs',
      title: 'NHẬT KÝ MUA SẮM CỦA BÉ',
      color: '#6366f1',
      modal: null,
      body: { userId: '{user_id}', action: 'logs' },
    },
  ];

  MENU_BRANCHES.forEach((br, idx) => {
    const bx = -1650 + idx * 300;
    const brNode = gb.branch(condMenu, `ql_br_${br.key}`, 'comparison', {
      type: 'equal_to',
      comparison_value: br.key,
      ignoreCase: true,
    }, { x: bx, y: 1060 });

    if (br.modal) {
      // Proven 2-step safe pattern: SelectMenu (showReplies: 'hide') -> condition -> ephemeral prep card + Button (showReplies: 'show') -> Modal -> apiAction -> ephemeral reply
      const fieldHints = br.modal.fields
        .map((f) => `• **${f.label}**${f.placeholder ? ` *(${f.placeholder})*` : ''}`)
        .join('\n');
      const prepCard = embedMsg(gb, `ql_prep_${br.key}`, {
        title: `${em('su_sparkle')} ${br.title}`,
        description: `Nhấn **Mở Form Nhập Liệu** bên dưới để điền thông tin:\n${fieldHints}`,
        color: br.color,
        ephemeral: true,
      }, { x: bx, y: 1180 });
      const openBtn = gb.advBtn(
        `ql_open_${br.key}`,
        prepCard,
        btnCfg('Mở Form Nhập Liệu', 'PRIMARY', '', '1', '1', 'show', 'user', 'su_sparkle'),
        { x: bx, y: 1300 },
      );
      const modalNode = multiModalAct(gb, `ql_mod_${br.key}`, `ql_m_${br.key}`, br.modal.title, br.modal.fields, { x: bx, y: 1420 });
      const apiNode = apiAction(gb, `ql_api_${br.key}`, `ql_res_${br.key}`, 'POST', `${BACKEND_BASE}/api/quanli/action`, JSON.stringify(br.body), { x: bx, y: 1550 });
      const msgNode = embedMsg(gb, `ql_msg_${br.key}`, {
        title: `${em('su_sparkle')} ${br.title}`,
        description: `{ql_res_${br.key}.response.message}`,
        color: br.color,
        ephemeral: true,
      }, { x: bx, y: 1680 });
      gb.chain([brNode, prepCard, openBtn, modalNode, apiNode, msgNode]);
    } else {
      const apiNode = apiAction(gb, `ql_api_${br.key}`, `ql_res_${br.key}`, 'POST', `${BACKEND_BASE}/api/quanli/action`, JSON.stringify(br.body), { x: bx, y: 1220 });
      const msgNode = embedMsg(gb, `ql_msg_${br.key}`, {
        title: `${em('su_sparkle')} ${br.title}`,
        description: `{ql_res_${br.key}.response.message}`,
        color: br.color,
        ephemeral: true,
      }, { x: bx, y: 1380 });
      gb.chain([brNode, apiNode, msgNode]);
    }
  });

  const elseBr = gb.elseBranch(condMenu, 'ql_br_else', 'comparison', { x: 1950, y: 1060 });
  const elseMsg = embedMsg(gb, 'ql_msg_else', {
    title: `${em('su_sparkle')} Vui Lòng Chọn Lại Thao Tác`,
    description: 'Không nhận diện được lựa chọn từ menu (`/quanli`). Hãy mở lại bảng `/quanli` hoặc dùng nút bên dưới nhé.',
    color: '#f59e0b',
    ephemeral: true,
  }, { x: 1950, y: 1220 });
  gb.link(elseBr, elseMsg);

  // Row 2 quick 1-click buttons + LINK button (showReplies: 'hide' auto-defers ephemerally, matching /pet & /linhthu)
  const bClaim = gb.advBtn('ql_btn_claim', hubMsg, btnCfg('Thu Doanh Thu', 'SUCCESS', '', '2', '1', 'hide', 'user', 'su_linhthach'), { x: 150, y: 740 });
  const bUnlock = gb.advBtn('ql_btn_unlock', hubMsg, btnCfg('Mở Khóa Ô Quán', 'PRIMARY', '', '2', '2', 'hide', 'user', 'su_sparkle'), { x: 420, y: 740 });
  const bVac = gb.advBtn('ql_btn_vac', hubMsg, btnCfg('Nghỉ Phép Quán', 'SECONDARY', '', '2', '3', 'hide', 'user', 'su_pet_paw'), { x: 690, y: 740 });
  const bLogs = gb.advBtn('ql_btn_logs', hubMsg, btnCfg('Sổ Khách Quý', 'SECONDARY', '', '2', '4', 'hide', 'user', 'shop_guestbook'), { x: 960, y: 740 });
  const wikiEmoji = uidId('su_wiki_scroll');
  gb.advBtn('ql_btn_web', hubMsg, {
    label: 'Web Wiki /quanli',
    style: 'LINK',
    URL: 'https://wiki.thodong.com/quanli/',
    ...(wikiEmoji ? { emoji: { id: wikiEmoji, name: 'su_wiki_scroll', animated: false }, emoji_id: wikiEmoji } : {}),
    row: '2',
    weight: '5',
    orderComponent: true,
  }, { x: 1230, y: 740 });

  const claimApi = apiAction(gb, 'ql_claim_api', 'ql_claim_res', 'POST', `${BACKEND_BASE}/api/quanli/action`, JSON.stringify({ userId: '{user_id}', action: 'claim_all' }), { x: 150, y: 920 });
  const claimMsg = embedMsg(gb, 'ql_claim_msg', { title: `${em('su_linhthach')} THU DOANH THU QUÁN`, description: '{ql_claim_res.response.message}', color: '#10b981', ephemeral: true }, { x: 150, y: 1080 });
  gb.chain([bClaim, claimApi, claimMsg]);

  const unlockApi = apiAction(gb, 'ql_unlock_api', 'ql_unlock_res', 'POST', `${BACKEND_BASE}/api/quanli/action`, JSON.stringify({ userId: '{user_id}', action: 'unlock_slot' }), { x: 420, y: 920 });
  const unlockMsg = embedMsg(gb, 'ql_unlock_msg', { title: `${em('su_sparkle')} MỞ KHÓA Ô QUÁN`, description: '{ql_unlock_res.response.message}', color: '#8b5cf6', ephemeral: true }, { x: 420, y: 1080 });
  gb.chain([bUnlock, unlockApi, unlockMsg]);

  const vacApi = apiAction(gb, 'ql_vac_api', 'ql_vac_res', 'POST', `${BACKEND_BASE}/api/quanli/action`, JSON.stringify({ userId: '{user_id}', action: 'vacation_toggle' }), { x: 690, y: 920 });
  const vacMsg = embedMsg(gb, 'ql_vac_msg', { title: `${em('su_pet_paw')} CHẾ ĐỘ NGHỈ PHÉP`, description: '{ql_vac_res.response.message}', color: '#f59e0b', ephemeral: true }, { x: 690, y: 1080 });
  gb.chain([bVac, vacApi, vacMsg]);

  const logsApi = apiAction(gb, 'ql_logs_api', 'ql_logs_res', 'POST', `${BACKEND_BASE}/api/quanli/logs`, JSON.stringify({ userId: '{user_id}' }), { x: 960, y: 920 });
  const logsMsg = embedMsg(gb, 'ql_logs_msg', { title: '{ql_logs_res.response.title}', description: '{ql_logs_res.response.message}', color: '#6366f1', ephemeral: true }, { x: 960, y: 1080 });
  gb.chain([bLogs, logsApi, logsMsg]);

  return { name: 'quanli', kind: 'slash', groupId: GA_GROUP_ID, enabled: true, elements: gb.elements() };
}

// ============================================================================
// TASK 7: /testbuild (So kèo 2 bộ trang bị — 1 Trận hoặc 10 Trận)
// ============================================================================
export function buildTestBuildV21Command() {
  const gb = new GraphBuilder();
  gb.rootSlash('testbuild', 'Đấu thử so kèo 2 bộ trang bị (Bộ 1 / Bộ 2 / Bộ 3) (/testbuild)', { ephemeral: false });
  gb.errorHandlerWait();

  gb.option('bo_1', 'string', 'Chọn bộ trang bị thứ nhất (mặc định: Bộ 1)', {
    required: false,
    choices: [
      { name: 'Bộ 1', value: '1' },
      { name: 'Bộ 2', value: '2' },
      { name: 'Bộ 3', value: '3' },
    ],
  });
  gb.option('bo_2', 'string', 'Chọn bộ trang bị thứ hai (mặc định: Bộ 2)', {
    required: false,
    choices: [
      { name: 'Bộ 1', value: '1' },
      { name: 'Bộ 2', value: '2' },
      { name: 'Bộ 3', value: '3' },
    ],
  });
  gb.option('che_do', 'string', 'Chế độ đấu thử: 1 Trận hoặc 10 Trận', {
    required: false,
    choices: [
      { name: '1 Trận (Battle Card + Web Log)', value: 'single' },
      { name: '10 Trận (Thống Kê Tỷ Lệ Thắng)', value: 'series10' },
    ],
  });

  const ackMsg = embedMsg(
    gb,
    'tb_ack',
    {
      title: `${em('su_crossed_swords')} Đang mô phỏng đấu thử...`,
      description: 'Đang biên dịch chỉ số Bộ 1 / Bộ 2 / Bộ 3 và chạy mô phỏng chiến đấu...',
      color: '#f59e0b',
      actionId: 'tb_ack',
    },
    { x: 400, y: 120 },
  );

  const tbApi = apiAction(
    gb,
    'tb_run_api',
    'tb_res',
    'POST',
    `${BACKEND_BASE}/api/battle/test-build`,
    JSON.stringify({
      userId: '{user_id}',
      channelId: '{channel_id}',
      username: '{user_name}',
      slotA: '{option_bo_1}',
      slotB: '{option_bo_2}',
      mode: '{option_che_do}',
    }),
    { x: 400, y: 260 },
  );

  const cOk = gb.cmp('tb_ok_cond', '{tb_res.response.success}', 'true', 'equal_to', { ignoreCase: true }, { x: 400, y: 400 });
  const okMsg = embedMsg(
    gb,
    'tb_ok_msg',
    {
      title: '{tb_res.response.title}',
      description: '{tb_res.response.description}',
      imageUrl: '{tb_res.response.image_url}',
      color: '#f59e0b',
      editId: 'tb_ack',
    },
    { x: 240, y: 560 },
  );
  const errMsg = embedMsg(
    gb,
    'tb_err_msg',
    {
      title: `${em('su_crossed_swords')} KHÔNG THỂ ĐẤU THỬ`,
      description: '{tb_res.response.message}',
      color: '#ef4444',
      editId: 'tb_ack',
    },
    { x: 560, y: 560 },
  );

  gb.chain(['root', ackMsg, tbApi, cOk.condId]);
  gb.link(cOk.yes, okMsg);
  gb.link(cOk.no, errMsg);

  return { name: 'testbuild', kind: 'slash', groupId: GA_GROUP_ID, enabled: true, elements: gb.elements() };
}

// ============================================================================
// TASK 9: /wiki (Cổng Link Web Wiki 5 Trang — Siêu Gọn < 20 Blocks)
// ============================================================================
export function buildWikiPortalV21Command() {
  const gb = new GraphBuilder();
  gb.rootSlash('wiki', 'Cổng tra cứu Cẩm Nang & Từ Điển Tiên Giới (wiki.thodong.com)', { ephemeral: false });
  gb.errorHandlerWait();

  const msg = embedMsg(
    gb,
    'wiki_portal_msg',
    {
      title: `${em('su_wiki_scroll')} CẨM NANG & TỪ ĐIỂN TIÊN GIỚI (wiki.thodong.com)`,
      description: [
        'Toàn bộ dữ liệu **Linh Thú, Pháp Bảo, Lãnh Địa, Roles, Khung Viền**, hướng dẫn từng bước và máy tính ROI `/quanli` đã được chuyển lên **Web Wiki chính thức**:',
        '',
        '• **Từ Điển Codex (`/`):** Tra cứu chỉ số, Tiến Hóa Chân Thần, Hồn Nguyên, So Sánh Pet, 40 Roles & Khung Viền.',
        '• **Hướng Dẫn Chơi (`/guides/`):** Lộ trình tân thủ, Cảnh Giới, `/tienhoa`, `/farm`, `/alchemy`, `/explorer`, `/testbuild`, `/autoroll`.',
        '• **Thuật Ngữ & Chiến Đấu (`/glossary/`):** Giáp Hyperbolic, 4 loại Sát Thương, Khiên, Sơ đồ Ngũ Hành & Dị Tố.',
        '• **Danh Bạ Lệnh (`/commands/`):** Toàn bộ lệnh Discord kèm cú pháp & sao chép 1 chạm.',
        '• **Phố Thương Mại (`/quanli/`):** 12 Quán, 4 Mùa, Khẩu Vị 231 Pet & Bảo Dưỡng Quán.',
      ].join('\n'),
      color: '#ec4899',
      ephemeral: false,
    },
    { x: 400, y: 180 },
  );
  gb.link('root', msg);

  const links = [
    { id: 'wk_b_codex', label: 'Từ Điển Codex', url: 'https://wiki.thodong.com/', row: '1', weight: '1', emoji: 'su_wiki_scroll', x: 80 },
    { id: 'wk_b_guides', label: 'Hướng Dẫn Chơi', url: 'https://wiki.thodong.com/guides/', row: '1', weight: '2', emoji: 'su_sprout', x: 260 },
    { id: 'wk_b_glossary', label: 'Thuật Ngữ & Chiến Đấu', url: 'https://wiki.thodong.com/glossary/', row: '1', weight: '3', emoji: 'su_crossed_swords', x: 440 },
    { id: 'wk_b_commands', label: 'Danh Bạ Lệnh', url: 'https://wiki.thodong.com/commands/', row: '2', weight: '1', emoji: 'su_sparkle', x: 620 },
    { id: 'wk_b_quanli', label: 'Phố /quanli', url: 'https://wiki.thodong.com/quanli/', row: '2', weight: '2', emoji: 'shop_milk_tea', x: 800 },
  ];

  for (const lk of links) {
    const eid = uidId(lk.emoji);
    gb.advBtn(
      lk.id,
      msg,
      {
        label: lk.label,
        style: 'LINK',
        URL: lk.url,
        ...(eid ? { emoji: { id: eid, name: lk.emoji, animated: false }, emoji_id: eid } : {}),
        row: lk.row,
        weight: lk.weight,
        orderComponent: true,
      },
      { x: lk.x, y: 380 },
    );
  }

  return { name: 'wiki', kind: 'slash', groupId: GA_GROUP_ID, enabled: true, elements: gb.elements() };
}

// ============================================================================
// TASK 10: /autoroll (Hướng A • Tự Động Quay Gacha • Phụ Phí +5%)
// ============================================================================
export function buildAutoRollV21Command() {
  const gb = new GraphBuilder();
  gb.rootSlash('autoroll', 'Tự động quay Gacha tới khi trúng mục tiêu (+5% phí tiện ích) (/autoroll)', { ephemeral: false });
  gb.errorHandlerWait();

  gb.option('loai', 'string', 'Chọn kho muốn quay tự động', {
    required: true,
    choices: [
      { name: 'Pháp Bảo', value: 'equipment' },
      { name: 'Linh Thú', value: 'pet' },
      { name: 'Lãnh Địa', value: 'domain' },
      { name: 'Role Quyền Năng', value: 'role' },
    ],
  });
  gb.option('muc_tieu', 'string', 'Mục tiêu dừng Auto-Roll', {
    required: true,
    choices: [
      { name: 'Tiên Phẩm trở lên', value: 'epic' },
      { name: 'Thần Thoại trở lên', value: 'mythic' },
      { name: 'Độc Nhất', value: 'unique' },
      { name: 'Role Vĩnh Viễn', value: 'permanent_role' },
    ],
  });
  gb.option('toi_da', 'string', 'Giới hạn số lượt quay tối đa (mặc định: 350)', {
    required: false,
    choices: ['100', '350', '500', '1000'],
  });
  gb.option('giu_lai_lt', 'string', 'Số Linh Thạch tối thiểu muốn giữ lại (mặc định: 0)', {
    required: false,
  });
  gb.option('tu_ban_rac', 'string', 'Tự động bán rác tạm thời trong phiên này', {
    required: false,
    choices: ['default', 'common_rare', 'common_rare_epic'],
  });
  gb.option('dung_ve', 'string', 'Dùng Vé Quay miễn phí nếu có (0% phụ phí)', {
    required: false,
    choices: ['false', 'true'],
  });

  const ackMsg = embedMsg(
    gb,
    'ar_ack',
    {
      title: `${em('su_sparkle')} Đang chạy Auto-Roll...`,
      description: 'Đang quay gộp phía server và kiểm tra mục tiêu của bạn...',
      color: '#a855f7',
      actionId: 'ar_ack',
    },
    { x: 400, y: 120 },
  );

  const arApi = apiAction(
    gb,
    'ar_run_api',
    'ar_res',
    'POST',
    `${BACKEND_BASE}/api/roll/autoroll`,
    JSON.stringify({
      userId: '{user_id}',
      username: '{user_name}',
      pool: '{option_loai}',
      target: '{option_muc_tieu}',
      maxRolls: '{option_toi_da}',
      reserveLt: '{option_giu_lai_lt}',
      autosellPreset: '{option_tu_ban_rac}',
      useTicket: '{option_dung_ve}',
    }),
    { x: 400, y: 260 },
  );

  const cOk = gb.cmp('ar_ok_cond', '{ar_res.response.success}', 'true', 'equal_to', { ignoreCase: true }, { x: 400, y: 400 });
  const okMsg = embedMsg(
    gb,
    'ar_ok_msg',
    {
      title: '{ar_res.response.title}',
      description: '{ar_res.response.description}',
      color: '#10b981',
      editId: 'ar_ack',
    },
    { x: 240, y: 560 },
  );
  const errMsg = embedMsg(
    gb,
    'ar_err_msg',
    {
      title: `${em('su_sparkle')} KHÔNG THỂ CHẠY AUTO-ROLL`,
      description: '{ar_res.response.message}',
      color: '#ef4444',
      editId: 'ar_ack',
    },
    { x: 560, y: 560 },
  );

  gb.chain(['root', ackMsg, arApi, cOk.condId]);
  gb.link(cOk.yes, okMsg);
  gb.link(cOk.no, errMsg);

  return { name: 'autoroll', kind: 'slash', groupId: GA_GROUP_ID, enabled: true, elements: gb.elements() };
}

async function main() {
  const apply = process.argv.includes('--apply');
  const dryRun = process.argv.includes('--dry-run') || !apply;
  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const only = onlyArg ? onlyArg.slice('--only='.length).trim().toLowerCase() : 'all';

  const builders = {
    tienhoa: buildTienHoaV21Command,
    quanli: buildQuanliV21Command,
    testbuild: buildTestBuildV21Command,
    wiki: buildWikiPortalV21Command,
    autoroll: buildAutoRollV21Command,
  };

  const targets = only === 'all' ? Object.keys(builders) : [only];
  for (const key of targets) {
    const fn = builders[key];
    if (!fn) throw new Error(`Unknown --only target: ${key}`);
    const cmd = fn();
    const els = cmd.elements || cmd;
    const errs = validateGraph(els);
    if (errs.length) {
      console.error(`[OFFLINE VALIDATION FAILED: ${key}]`, errs);
      process.exit(1);
    }
    const apiNames = els.filter((e) => e.type === 'action' && e.data?.data?.type === 'api_action').map((e) => e.data.data.name);
    if (new Set(apiNames).size !== apiNames.length) {
      throw new Error(`Duplicate api_action name detected in ${key}`);
    }
    const comp = LZString.compressToBase64(JSON.stringify(els));
    console.log(`[v2.1 ${key}] Validated ${els.length} elements cleanly (compressed ${(comp.length / 1024).toFixed(1)} KB).`);

    if (!dryRun) {
      const res = await deployViaCDP({
        groupId: cmd.groupId || GA_GROUP_ID,
        mode: 'command',
        name: cmd.name,
        elements: els,
        enabled: true,
      });
      console.log(`[DEPLOY /${cmd.name} RESULT]`, res);
      if (!res?.ok) process.exit(1);
    }
  }
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  main().catch((err) => {
    console.error('[deploy_v2_1_botghost ERROR]', err);
    process.exit(1);
  });
}
