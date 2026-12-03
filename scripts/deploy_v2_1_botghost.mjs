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

function btnCfg(label, style = '1', customId = '', row = '1', weight = '1', showReplies = 'hide', whoCanPress = 'user', emojiKey = 'su_sparkle') {
  const eid = uidId(emojiKey);
  return {
    label,
    style: String(style),
    customId,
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

async function main() {
  const apply = process.argv.includes('--apply');
  const dryRun = process.argv.includes('--dry-run') || !apply;
  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const only = onlyArg ? onlyArg.slice('--only='.length).trim().toLowerCase() : 'all';

  const builders = {
    tienhoa: buildTienHoaV21Command,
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
