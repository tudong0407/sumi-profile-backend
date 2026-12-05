/**
 * scripts/deploy_v2_2_wave3_botghost.mjs
 * Trien khai Ver 2.2 Wave 3 len BotGhost Dashboard qua Edge CDP (http://127.0.0.1:9222):
 *   - /tienhoa: nang cap 5 Tab (+ Tab 5: Dung Luyen Doc Nhat voi 2-step needs_confirm + The Tay Tran)
 *   - /nhiemvu: nang cap Thap 1000 Tang + Tam Thu Than Thap (1-Click Tu Xep Toi Uu, Chep Tu Bo 1-2-3, Khieu Chien Tang Tiep + Battle Card + Web Log)
 *
 * Usage:
 *   node scripts/deploy_v2_2_wave3_botghost.mjs --dry-run
 *   node scripts/deploy_v2_2_wave3_botghost.mjs [--only=tienhoa|nhiemvu] --apply
 */
import WebSocket from 'ws';
globalThis.WebSocket = WebSocket;

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import LZString from 'lz-string';
import {
  GraphBuilder,
  GA_GROUP_ID,
  validateGraph,
  validateRegexSafety,
  attachUpdateAckBranch,
} from './ga_builder_lib.mjs';
import { em, emId } from '../src/config/emojiHelper.js';

const CDP_TIMEOUT_MS = 20000;
const CDP_SAVE_TIMEOUT_MS = 45000;
const CDP_LIST_URL = 'http://127.0.0.1:9222/json/list';
const BACKUP_REL_PATH = 'tmp/botghost_v2_2_wave3_pre_backup.json';

const BACKEND_BASE = 'https://api.thodong.com';
const PROFILE_GROUP_ID = '1782127263978';
const AUTHOR_ONLY_MSG = `${em('ui_warn') || '[!]'} Chỉ người dùng lệnh mới được thao tác trên bảng này! Hãy tự gọi lệnh của bạn nhé.`;

const CUSTOM_EMOJIS_RAW = JSON.parse(
  fs.readFileSync(new URL('../src/config/custom_emojis.json', import.meta.url), 'utf8'),
);

function uidId(name, fallbackKey = 'su_sparkle') {
  return CUSTOM_EMOJIS_RAW[name]?.id || CUSTOM_EMOJIS_RAW[fallbackKey]?.id || emId(fallbackKey) || '';
}

function uidEm(name, fallbackKey = 'su_sparkle') {
  return em(name, em(fallbackKey)) || '';
}

const STYLE_ALIAS = {
  '1': 'PRIMARY',
  '2': 'SECONDARY',
  '3': 'SUCCESS',
  '4': 'DANGER',
  '5': 'LINK',
};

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
    data.action_id = editId;
  } else if (actionId) {
    data.editId = actionId;
  }
  return gb.act(id, 'advanced_message', data, pos);
}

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

// ============================================================================
// 1. /tienhoa Ver 2.2 (5 Tabs: Pet, Vu Khi, Hon Nguyen, Xuong Ren Da + Dung Luyen Doc Nhat)
// ============================================================================
export function buildTienHoaV22Command() {
  const gb = new GraphBuilder();
  gb.rootSlash('tienhoa', 'Điện Tiến Hóa Chân Thần, Hồn Nguyên & Dung Luyện Độc Nhất (/tienhoa)', { ephemeral: false });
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
    description: 'Đang tải Linh Thạch, đá tiến hóa và lò Dung Luyện Độc Nhất...',
    color: '#fb7185',
    actionId: 'th_ack',
  }, { x: 0, y: 170 });
  gb.link('root', 'th_ack');

  const cMode = gb.cond('th_mode_cond', 'comparison', { base_value: '{option_che_do}', target: { self: true } }, { x: 0, y: 340 });
  gb.link('th_ack', cMode);
  const brEvo = gb.branch(cMode, 'th_br_evo', 'comparison', { type: 'equal_to', comparison_value: 'tienhoa', ignoreCase: true }, { x: -1600, y: 500 });
  const brCraft = gb.branch(cMode, 'th_br_craft', 'comparison', { type: 'equal_to', comparison_value: 'chetao', ignoreCase: true }, { x: 1600, y: 500 });
  const brHub = gb.elseBranch(cMode, 'th_br_hub', 'comparison', { x: 0, y: 500 });

  // Shortcut A: /tienhoa che_do:tienhoa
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

  // Shortcut B: /tienhoa che_do:chetao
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

  // Attach Tab actions (all 5 Tabs)
  const attachTabActions = (tabKey, msgId, xCenter, yBase, tagPrefix) => {
    if (tabKey === 'pet_evo') {
      const b = gb.advBtn(`th_${tagPrefix}_b_pet`, msgId, btnCfg('Tiến Hóa Linh Thú', '1', `th_${tagPrefix}_pet`, '1', '1', 'show', 'user', 'su_tier_toithuong'), { x: xCenter, y: yBase });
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
      const b = gb.advBtn(`th_${tagPrefix}_b_wep`, msgId, btnCfg('Tiến Hóa Vũ Khí', '1', `th_${tagPrefix}_wep`, '1', '1', 'show', 'user', 'su_crossed_swords'), { x: xCenter, y: yBase });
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
      const b = gb.advBtn(`th_${tagPrefix}_b_hn`, msgId, btnCfg('Đột Phá Hồn Nguyên', '4', `th_${tagPrefix}_hn`, '1', '1', 'show', 'user', 'su_tier_honnguyen'), { x: xCenter, y: yBase });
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
      const bHm = gb.advBtn(`th_${tagPrefix}_b_hm`, msgId, btnCfg('Rèn Hồng Mông Tinh', '1', `th_${tagPrefix}_hm`, '1', '1', 'show', 'user', 'evo_crystal'), { x: xCenter - 150, y: yBase });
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

      const bBt = gb.advBtn(`th_${tagPrefix}_b_bt`, msgId, btnCfg('Rèn Chân Thần Binh Tinh', '3', `th_${tagPrefix}_bt`, '1', '2', 'show', 'user', 'chan_than_binh_tinh'), { x: xCenter + 150, y: yBase });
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
    } else if (tabKey === 'unique_forge') {
      const attachDoor = (doorKey, btnLabel, emojiKey, weight, dx) => {
        const b = gb.advBtn(`th_${tagPrefix}_b_${doorKey}`, msgId, btnCfg(btnLabel, '1', `th_${tagPrefix}_${doorKey}`, '1', String(weight), 'hide', 'user', emojiKey), { x: xCenter + dx, y: yBase });
        const aPrev = apiAction(gb, `th_${tagPrefix}_a_${doorKey}_p`, `th_${tagPrefix}_r_${doorKey}_p`, 'POST', `${BACKEND_BASE}/api/tienhoa/unique-forge/execute`, JSON.stringify({
          userId: '{user_id}',
          door: doorKey,
          confirmedHighValue: false,
          username: '{user_displayName}',
          avatarUrl: '{user_icon}',
        }), { x: xCenter + dx, y: yBase + 140 });
        gb.chain([b, aPrev]);
        const prevAckOk = attachUpdateAckBranch(gb, `thp_${tagPrefix}_${doorKey}`, aPrev, `th_${tagPrefix}_r_${doorKey}_p`, { ephemeral: true, x: xCenter + dx, y: yBase + 240 });
        const cNeed = gb.cmp(`th_${tagPrefix}_c_${doorKey}`, `{th_${tagPrefix}_r_${doorKey}_p.response.needs_confirm}`, 'true', 'equal_to', { ignoreCase: true }, { x: xCenter + dx, y: yBase + 340 });
        gb.link(prevAckOk, cNeed.condId);

        const msgPrev = embedMsg(gb, `th_${tagPrefix}_o_${doorKey}_p`, {
          title: `{th_${tagPrefix}_r_${doorKey}_p.response.title}`,
          description: `{th_${tagPrefix}_r_${doorKey}_p.response.description}`,
          color: '#f59e0b',
          ephemeral: true,
        }, { x: xCenter + dx - 110, y: yBase + 480 });
        gb.link(cNeed.yes, msgPrev);
        const bOk = gb.advBtn(`th_${tagPrefix}_b_${doorKey}_ok`, msgPrev, btnCfg(`Xác Nhận ${btnLabel}`, '4', `th_${tagPrefix}_${doorKey}_ok`, '1', '1', 'hide', 'user', 'v22_unique_forge_cauldron'), { x: xCenter + dx - 110, y: yBase + 620 });
        const aExec = apiAction(gb, `th_${tagPrefix}_a_${doorKey}_e`, `th_${tagPrefix}_r_${doorKey}_e`, 'POST', `${BACKEND_BASE}/api/tienhoa/unique-forge/execute`, JSON.stringify({
          userId: '{user_id}',
          door: doorKey,
          confirmedHighValue: true,
          username: '{user_displayName}',
          avatarUrl: '{user_icon}',
        }), { x: xCenter + dx - 110, y: yBase + 760 });
        gb.chain([bOk, aExec]);
        const execAckOk = attachUpdateAckBranch(gb, `the_${tagPrefix}_${doorKey}`, aExec, `th_${tagPrefix}_r_${doorKey}_e`, { ephemeral: true, x: xCenter + dx - 110, y: yBase + 860 });
        const msgDone = embedMsg(gb, `th_${tagPrefix}_o_${doorKey}_e`, {
          title: `{th_${tagPrefix}_r_${doorKey}_e.response.title}`,
          description: `{th_${tagPrefix}_r_${doorKey}_e.response.message}`,
          imageUrl: `{th_${tagPrefix}_r_${doorKey}_e.response.evolved_image_url}`,
          color: '#10b981',
          ephemeral: true,
        }, { x: xCenter + dx - 110, y: yBase + 960 });
        gb.link(execAckOk, msgDone);

        embedMsg(gb, `th_${tagPrefix}_o_${doorKey}_out`, {
          title: `{th_${tagPrefix}_r_${doorKey}_p.response.title}`,
          description: `{th_${tagPrefix}_r_${doorKey}_p.response.message}`,
          imageUrl: `{th_${tagPrefix}_r_${doorKey}_p.response.evolved_image_url}`,
          color: '#f43f5e',
          ephemeral: true,
        }, { x: xCenter + dx + 110, y: yBase + 480 });
        gb.link(cNeed.no, `th_${tagPrefix}_o_${doorKey}_out`);
      };

      attachDoor('pet', 'Dung Luyện Linh Thú', 'su_tier_toithuong', 1, -260);
      attachDoor('vault', 'Dung Luyện Vạn Bảo', 'v22_unique_forge_cauldron', 2, 40);

      // Button 3: Dung The Tay Tran (1-click reset 7d cooldown)
      const bUfRst = gb.advBtn(`th_${tagPrefix}_b_ufr`, msgId, btnCfg('Dùng Thẻ Tẩy Trần', '3', `th_${tagPrefix}_ufr`, '1', '3', 'hide', 'user', 'unique_forge_reset_card'), { x: xCenter + 340, y: yBase });
      const aUfRst = apiAction(gb, `th_${tagPrefix}_a_ufr`, `th_${tagPrefix}_r_ufr`, 'POST', `${BACKEND_BASE}/api/tienhoa/unique-forge/reset-card`, JSON.stringify({
        userId: '{user_id}',
        username: '{user_displayName}',
        avatarUrl: '{user_icon}',
      }), { x: xCenter + 340, y: yBase + 140 });
      gb.chain([bUfRst, aUfRst]);
      const rstAckOk = attachUpdateAckBranch(gb, `thufr_${tagPrefix}`, aUfRst, `th_${tagPrefix}_r_ufr`, { ephemeral: true, x: xCenter + 340, y: yBase + 240 });
      const outUfRst = embedMsg(gb, `th_${tagPrefix}_o_ufr`, {
        title: `{th_${tagPrefix}_r_ufr.response.title}`,
        description: `{th_${tagPrefix}_r_ufr.response.message}`,
        imageUrl: `{th_${tagPrefix}_r_ufr.response.evolved_image_url}`,
        color: '#10b981',
        ephemeral: true,
      }, { x: xCenter + 340, y: yBase + 340 });
      gb.link(rstAckOk, outUfRst);
    }
  };

  const TABS = [
    { key: 'pet_evo', label: '1. Pet Chân Thần', style: '1', emoji: 'su_tier_toithuong', color: '#fb7185', hubUrl: (u) => `${BACKEND_BASE}/api/tienhoa/hub/${u}?tab=pet_evo` },
    { key: 'weapon_evo', label: '2. Vũ Khí Chân Thần', style: '1', emoji: 'su_crossed_swords', color: '#8b5cf6', hubUrl: (u) => `${BACKEND_BASE}/api/tienhoa/hub/${u}?tab=weapon_evo` },
    { key: 'hon_nguyen', label: '3. Hồn Nguyên', style: '4', emoji: 'su_tier_honnguyen', color: '#ec4899', hubUrl: (u) => `${BACKEND_BASE}/api/tienhoa/hub/${u}?tab=hon_nguyen` },
    { key: 'craft', label: '4. Xưởng Rèn Đá', style: '3', emoji: 'evo_crystal', color: '#10b981', hubUrl: (u) => `${BACKEND_BASE}/api/tienhoa/hub/${u}?tab=craft` },
    { key: 'unique_forge', label: '5. Dung Luyện Độc Nhất', style: '2', emoji: 'v22_unique_forge_cauldron', color: '#f59e0b', hubUrl: (u) => `${BACKEND_BASE}/api/tienhoa/unique-forge/hub/${u}?tab=all&username={user_displayName}&avatar={user_icon}` },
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
    const xTab = -1400 + idx * 700;
    const bTab = gb.advBtn(`th_c0_btn_${t.key}`, ovMsg0, btnCfg(t.label, t.style, `th_c0_${t.key}`, '1', String(idx + 1), 'hide', 'user', t.emoji), { x: xTab, y: 1180 });
    const aTab = apiAction(gb, `th_c0_api_${t.key}`, `th_c0_res_${t.key}`, 'GET', t.hubUrl('{user_id}'), '', { x: xTab, y: 1310 });
    const mTab = embedMsg(gb, `th_c0_msg_${t.key}`, {
      title: `{th_c0_res_${t.key}.response.title}`,
      description: `{th_c0_res_${t.key}.response.description}`,
      imageUrl: t.key === 'unique_forge' ? `{th_c0_res_${t.key}.response.evolved_image_url}` : '',
      color: t.color,
      editId: 'th_ack',
    }, { x: xTab, y: 1440 });
    gb.chain([bTab, aTab, mTab]);

    attachTabActions(t.key, mTab, xTab - 80, 1620, `c0_${t.key}`);

    // Row 2: Ve Tong Quan -> Cycle 1
    const bBack = gb.advBtn(`th_c0_back_${t.key}`, mTab, btnCfg('Về Tổng Quan', '2', `th_c0_back_${t.key}`, '2', '1', 'hide', 'user', 'su_wiki_scroll'), { x: xTab + 180, y: 1620 });
    const aBack = apiAction(gb, `th_c1_api_${t.key}`, `th_c1_res_${t.key}`, 'GET', `${BACKEND_BASE}/api/tienhoa/hub/{user_id}?tab=overview`, '', { x: xTab + 180, y: 1750 });
    const ovMsg1 = embedMsg(gb, `th_ov_msg_1_${t.key}`, {
      title: `{th_c1_res_${t.key}.response.title}`,
      description: `{th_c1_res_${t.key}.response.description}`,
      color: '#fb7185',
      editId: 'th_ack',
    }, { x: xTab + 180, y: 1880 });
    gb.chain([bBack, aBack, ovMsg1]);

    // Cycle 1: allow opening any of the 5 Tabs cleanly
    TABS.forEach((t2, idx2) => {
      const x2 = xTab + (idx2 - 2) * 140;
      const bTab2 = gb.advBtn(`th_c1_${t.key}_btn_${t2.key}`, ovMsg1, btnCfg(t2.label, t2.style, `th_c1_${t.key}_${t2.key}`, '1', String(idx2 + 1), 'hide', 'user', t2.emoji), { x: x2, y: 2040 });
      const aTab2 = apiAction(gb, `th_c1_${t.key}_api_${t2.key}`, `th_c1_${t.key}_res_${t2.key}`, 'GET', t2.hubUrl('{user_id}'), '', { x: x2, y: 2170 });
      const mTab2 = embedMsg(gb, `th_c1_${t.key}_msg_${t2.key}`, {
        title: `{th_c1_${t.key}_res_${t2.key}.response.title}`,
        description: `{th_c1_${t.key}_res_${t2.key}.response.description}`,
        imageUrl: t2.key === 'unique_forge' ? `{th_c1_${t.key}_res_${t2.key}.response.evolved_image_url}` : '',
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
// 2. /nhiemvu Ver 2.2 (Hang Ngay + Hop Dong Tuan + Thap 1000 Tang + Tam Thu Than Thap)
// ============================================================================
export function buildNhiemvuV22Command() {
  const gb = new GraphBuilder();
  gb.rootSlash('nhiemvu', 'Bảng Nhiệm Vụ, Tháp 1000 Tầng & Tam Thú Thần Tháp (/nhiemvu)', { ephemeral: false });
  gb.errorHandlerWait();

  gb.option('hanh_dong', 'string', 'Chọn hành động hoặc bỏ trống để mở Bảng Nhiệm Vụ', {
    required: false,
    choices: ['status', 'weekly', 'tower_view', 'team_tower', 'claim', 'claim_weekly', 'tower', 'reset'],
    x: 420,
    y: 0,
  });

  const cMode = gb.cond('nv_mode', 'comparison', { base_value: '{option_hanh_dong}', target: { self: true } }, { x: 0, y: 180 });
  gb.link('root', cMode);

  const brClaim = gb.branch(cMode, 'nv_br_claim', 'comparison', { type: 'equal_to', comparison_value: 'claim', ignoreCase: true }, { x: -1200, y: 340 });
  const brWeekly = gb.branch(cMode, 'nv_br_weekly', 'comparison', { type: 'equal_to', comparison_value: 'claim_weekly', ignoreCase: true }, { x: -900, y: 340 });
  const brTower = gb.branch(cMode, 'nv_br_tower', 'comparison', { type: 'equal_to', comparison_value: 'tower', ignoreCase: true }, { x: -600, y: 340 });
  const brReset = gb.branch(cMode, 'nv_br_reset', 'comparison', { type: 'equal_to', comparison_value: 'reset', ignoreCase: true }, { x: -300, y: 340 });
  const brTwView = gb.branch(cMode, 'nv_br_tw_view', 'comparison', { type: 'equal_to', comparison_value: 'tower_view', ignoreCase: true }, { x: 0, y: 340 });
  const brWkView = gb.branch(cMode, 'nv_br_wk_view', 'comparison', { type: 'equal_to', comparison_value: 'weekly', ignoreCase: true }, { x: 200, y: 340 });
  const brTeamTw = gb.branch(cMode, 'nv_br_team_tw', 'comparison', { type: 'equal_to', comparison_value: 'team_tower', ignoreCase: true }, { x: 480, y: 340 });
  const brStatus = gb.elseBranch(cMode, 'nv_br_status', 'comparison', { x: 1100, y: 340 });

  // Direct slash actions (root -> api -> reply directly; zero intermediate nv_ack PATCH!)
  apiAction(gb, 'nv_api_claim', 'nv_c_res', 'POST', `${BACKEND_BASE}/api/quest/claim`,
    '{"userId":"{user_id}","username":"{user_displayName}","avatarUrl":"{user_icon}"}', { x: -1200, y: 500 });
  gb.link(brClaim, 'nv_api_claim');
  const nvClaimOk = attachUpdateAckBranch(gb, 'nvc', 'nv_api_claim', 'nv_c_res', { x: -1200, y: 660 });
  embedMsg(gb, 'nv_msg_claim', { title: `${uidEm('su_quest_scroll')} NHẬN THƯỞNG NHIỆM VỤ NGÀY`, description: '{nv_c_res.response.message}', color: '#10b981' }, { x: -1200, y: 860 });
  gb.link(nvClaimOk, 'nv_msg_claim');

  apiAction(gb, 'nv_api_cwk', 'nv_w_res', 'POST', `${BACKEND_BASE}/api/quest/claim-weekly`,
    '{"userId":"{user_id}","username":"{user_displayName}","avatarUrl":"{user_icon}"}', { x: -900, y: 500 });
  gb.link(brWeekly, 'nv_api_cwk');
  const nvWkOk = attachUpdateAckBranch(gb, 'nvw', 'nv_api_cwk', 'nv_w_res', { x: -900, y: 660 });
  embedMsg(gb, 'nv_msg_cwk', { title: `${uidEm('su_quest_scroll')} NHẬN THƯỞNG HỢP ĐỒNG TUẦN`, description: '{nv_w_res.response.message}', color: '#a855f7' }, { x: -900, y: 860 });
  gb.link(nvWkOk, 'nv_msg_cwk');

  // Solo Tower 1000 challenge
  apiAction(gb, 'nv_api_tw', 'nv_t_res', 'POST', `${BACKEND_BASE}/api/quest/tower`,
    '{"userId":"{user_id}","username":"{user_displayName}","avatarUrl":"{user_icon}"}', { x: -600, y: 500 });
  gb.link(brTower, 'nv_api_tw');
  const nvTwOk = attachUpdateAckBranch(gb, 'nvt', 'nv_api_tw', 'nv_t_res', { x: -600, y: 660 });
  const cTwHasImg = gb.cmp('nv_tw_has_img', '{nv_t_res.response.image_url}', '^https://', 'matches_pattern', { option: '', not: false }, { x: -600, y: 840 });
  gb.link(nvTwOk, cTwHasImg.condId);

  embedMsg(gb, 'nv_msg_tw', {
    title: '',
    description: '{nv_t_res.response.message}',
    imageUrl: '{nv_t_res.response.image_url}',
    color: '#3b82f6',
  }, { x: -760, y: 1020 });
  gb.link(cTwHasImg.yes, 'nv_msg_tw');
  const linkWeblogEid = uidId('su_realm_star');
  gb.advBtn('btn_nv_tw_weblog', 'nv_msg_tw', {
    style: 'LINK',
    label: 'Xem Chi Tiết Trên Web',
    ...(linkWeblogEid ? { emoji: { id: linkWeblogEid, name: 'su_realm_star', animated: false }, emoji_id: linkWeblogEid } : {}),
    URL: '{nv_t_res.response.webLogUrl}',
    orderComponent: true,
    row: '1',
    weight: '1',
    showReplies: 'hide',
  }, { x: -760, y: 1180 });

  // Guard against raw unresolved '{nv_t_res.response.message}', empty/whitespace, or literal 'undefined'/'null' (uses \x7b to avoid forbidden '{' brace in BotGhost regex)
  const cTwMsgRaw = gb.cmp('nv_tw_msg_guard', '{nv_t_res.response.message}', '^(\\s*$|\\s*\\x7b|undefined$|null$)', 'matches_pattern', { ignoreCase: true }, { x: -460, y: 1020 });
  gb.link(cTwHasImg.no, cTwMsgRaw.condId);

  embedMsg(gb, 'nv_msg_tw_fallback', {
    title: `${uidEm('ui_warn')} THÁP THÍ LUYỆN TẠM BẬN`,
    description: 'Hệ thống Tháp Thí Luyện đang phản hồi chậm hoặc tạm gián đoạn. Đạo hữu vui lòng thử lại lệnh `/nhiemvu hanh_dong:tower` sau vài giây nhé!',
    imageUrl: '',
    color: '#f59e0b',
  }, { x: -580, y: 1200 });
  gb.link(cTwMsgRaw.yes, 'nv_msg_tw_fallback');

  embedMsg(gb, 'nv_msg_tw_noimg', {
    title: '',
    description: '{nv_t_res.response.message}',
    imageUrl: '',
    color: '#3b82f6',
  }, { x: -340, y: 1200 });
  gb.link(cTwMsgRaw.no, 'nv_msg_tw_noimg');

  apiAction(gb, 'nv_api_rst', 'nv_r_res', 'POST', `${BACKEND_BASE}/api/quest/tower/reset`,
    '{"userId":"{user_id}","username":"{user_displayName}","avatarUrl":"{user_icon}"}', { x: -300, y: 500 });
  gb.link(brReset, 'nv_api_rst');
  const nvRstOk = attachUpdateAckBranch(gb, 'nvr', 'nv_api_rst', 'nv_r_res', { x: -300, y: 660 });
  embedMsg(gb, 'nv_msg_rst', { title: `${uidEm('tower_reset_card')} HỒI LƯỢT THÁP THÍ LUYỆN 1000 TẦNG`, description: '{nv_r_res.response.message}', color: '#f59e0b' }, { x: -300, y: 860 });
  gb.link(nvRstOk, 'nv_msg_rst');

  let uidCounter = 0;
  const nextTag = (pfx) => `${pfx}_${++uidCounter}`;

  apiAction(gb, 'nv_api_tw_view', 'nv_tv_res', 'GET', `${BACKEND_BASE}/api/quest/status/{user_id}?tab=tower&username={user_displayName}&avatar={user_icon}`, '', { x: 0, y: 500 });
  gb.link(brTwView, 'nv_api_tw_view');
  const nvTvOk = attachUpdateAckBranch(gb, 'nvtv', 'nv_api_tw_view', 'nv_tv_res', { x: 0, y: 660 });
  const nvTvMsg = embedMsg(gb, 'nv_tv_msg', { title: '{nv_tv_res.response.embed_title}', description: '{nv_tv_res.response.message}', color: '#f59e0b', actionId: 'nv_tv_msg' }, { x: 0, y: 860 });
  gb.link(nvTvOk, nvTvMsg);

  apiAction(gb, 'nv_api_wk_view', 'nv_wv_res', 'GET', `${BACKEND_BASE}/api/quest/status/{user_id}?tab=weekly&username={user_displayName}&avatar={user_icon}`, '', { x: 200, y: 500 });
  gb.link(brWkView, 'nv_api_wk_view');
  const nvWvOk = attachUpdateAckBranch(gb, 'nvwv', 'nv_api_wk_view', 'nv_wv_res', { x: 200, y: 660 });
  const nvWvMsg = embedMsg(gb, 'nv_wv_msg', { title: '{nv_wv_res.response.embed_title}', description: '{nv_wv_res.response.message}', color: '#a855f7', actionId: 'nv_wv_msg' }, { x: 200, y: 860 });
  gb.link(nvWvOk, nvWvMsg);

  // Helper: attach Tam Thu Than Thap buttons to a Team Tower Hub message
  // Supports depth <= 2 for full actions + always preserves Khieu Chien Tang Tiep up to depth <= 3
  function attachTeamTowerButtons(parentMsgId, depth, { includeAuto = true, includeCopy = true, includeBack = true, allowHomeTabsOnBack = false, boardEditId = 'nv_board_msg', x = 480, y = 1080 } = {}) {
    if (depth > 3) return;
    let weight = 1;
    const isLeafOnly = depth > 2;

    // 1. 1-Click Tu Xep Toi Uu
    if (!isLeafOnly && includeAuto) {
      const t = nextTag('ttauto');
      const bId = `btn_${t}`;
      const apiAuto = `api_${t}`;
      const cOkId = `cmp_${t}_ok`;
      const msgEdit = `msg_${t}`;
      const msgErr = `msg_${t}_err`;
      gb.advBtn(bId, parentMsgId, btnCfg('1-Click Tự Xếp Tối Ưu', '3', bId, '1', String(weight++), 'hide', 'user', 'su_sparkle'), { x: x - 340, y });
      apiAction(gb, apiAuto, `${t}_res`, 'POST', `${BACKEND_BASE}/api/team-tower/auto-fill`, '{"userId":"{user_id}","username":"{user_displayName}","avatarUrl":"{user_icon}"}', { x: x - 340, y: y + 130 });
      gb.chain([bId, apiAuto]);
      const ackOk = attachUpdateAckBranch(gb, `${t}_ack`, apiAuto, `${t}_res`, { editId: boardEditId, x: x - 340, y: y + 230 });
      const cmpOk = gb.cmp(cOkId, `{${t}_res.response.success}`, 'true', 'equal_to', { ignoreCase: true }, { x: x - 340, y: y + 340 });
      gb.link(ackOk, cmpOk.condId);

      embedMsg(gb, msgEdit, {
        title: `{${t}_res.response.title}`,
        description: `{${t}_res.response.description}`,
        imageUrl: `{${t}_res.response.banner_image_url}`,
        color: '#10b981',
        editId: boardEditId,
      }, { x: x - 440, y: y + 480 });
      gb.link(cmpOk.yes, msgEdit);
      attachTeamTowerButtons(msgEdit, depth + 1, {
        includeAuto: false,
        includeCopy: depth < 1,
        includeBack: false,
        allowHomeTabsOnBack: false,
        boardEditId,
        x: x - 440,
        y: y + 630,
      });

      embedMsg(gb, msgErr, {
        title: `{${t}_res.response.title}`,
        description: `{${t}_res.response.description}`,
        color: '#ef4444',
        ephemeral: true,
      }, { x: x - 240, y: y + 480 });
      gb.link(cmpOk.no, msgErr);
    }

    // 2. Chep Tu Bo 1-2-3
    if (!isLeafOnly && includeCopy) {
      const t = nextTag('ttcopy');
      const bId = `btn_${t}`;
      const apiCopy = `api_${t}`;
      const cOkId = `cmp_${t}_ok`;
      const msgEdit = `msg_${t}`;
      const msgErr = `msg_${t}_err`;
      gb.advBtn(bId, parentMsgId, btnCfg('Chép Từ Bộ 1•2•3', '1', bId, '1', String(weight++), 'hide', 'user', 'su_wiki_scroll'), { x, y });
      apiAction(gb, apiCopy, `${t}_res`, 'POST', `${BACKEND_BASE}/api/team-tower/copy-loadouts`, '{"userId":"{user_id}","username":"{user_displayName}","avatarUrl":"{user_icon}"}', { x, y: y + 130 });
      gb.chain([bId, apiCopy]);
      const ackOk = attachUpdateAckBranch(gb, `${t}_ack`, apiCopy, `${t}_res`, { editId: boardEditId, x, y: y + 230 });
      const cmpOk = gb.cmp(cOkId, `{${t}_res.response.success}`, 'true', 'equal_to', { ignoreCase: true }, { x, y: y + 340 });
      gb.link(ackOk, cmpOk.condId);

      embedMsg(gb, msgEdit, {
        title: `{${t}_res.response.title}`,
        description: `{${t}_res.response.description}`,
        imageUrl: `{${t}_res.response.banner_image_url}`,
        color: '#3b82f6',
        editId: boardEditId,
      }, { x: x - 100, y: y + 480 });
      gb.link(cmpOk.yes, msgEdit);
      attachTeamTowerButtons(msgEdit, depth + 1, {
        includeAuto: depth < 1,
        includeCopy: false,
        includeBack: false,
        allowHomeTabsOnBack: false,
        boardEditId,
        x: x - 100,
        y: y + 630,
      });

      embedMsg(gb, msgErr, {
        title: `{${t}_res.response.title}`,
        description: `{${t}_res.response.description}`,
        color: '#ef4444',
        ephemeral: true,
      }, { x: x + 100, y: y + 480 });
      gb.link(cmpOk.no, msgErr);
    }

    // 3. Khieu Chien Tang Tiep (ALWAYS available even at depth=3 after Daily+Weekly -> 1-Click/Copy!)
    {
      const t = nextTag('ttfight');
      const bId = `btn_${t}`;
      const apiFight = `api_${t}`;
      const cImg = `cmp_${t}_img`;
      const msgCard = `msg_${t}_card`;
      const msgErr = `msg_${t}_err`;

      gb.advBtn(bId, parentMsgId, btnCfg('Khiêu Chiến Tầng Tiếp', '4', bId, '1', String(weight++), 'hide', 'user', 'v22_tri_beast_tower_crest'), { x: x + 320, y });
      apiAction(gb, apiFight, `${t}_res`, 'POST', `${BACKEND_BASE}/api/team-tower/challenge`, '{"userId":"{user_id}","username":"{user_displayName}","avatarUrl":"{user_icon}"}', { x: x + 320, y: y + 130 });
      gb.chain([bId, apiFight]);
      const fightAckOk = attachUpdateAckBranch(gb, `${t}_ack`, apiFight, `${t}_res`, { ephemeral: true, x: x + 320, y: y + 230 });
      const cmpImg = gb.cmp(cImg, `{${t}_res.response.battle_image_url}`, '^https://', 'matches_pattern', { option: '', not: false }, { x: x + 320, y: y + 340 });
      gb.link(fightAckOk, cmpImg.condId);

      embedMsg(gb, msgCard, {
        title: `{${t}_res.response.title}`,
        description: `{${t}_res.response.description}`,
        imageUrl: `{${t}_res.response.battle_image_url}`,
        color: '#f59e0b',
        ephemeral: false,
      }, { x: x + 220, y: y + 480 });
      gb.link(cmpImg.yes, msgCard);
      const starEid = uidId('su_realm_star');
      gb.advBtn(`btn_${t}_weblog`, msgCard, {
        style: 'LINK',
        label: 'Xem Chiến Báo Chi Tiết',
        ...(starEid ? { emoji: { id: starEid, name: 'su_realm_star', animated: false }, emoji_id: starEid } : {}),
        URL: `{${t}_res.response.battle_log_url}`,
        orderComponent: true,
        row: '1',
        weight: '1',
        showReplies: 'hide',
      }, { x: x + 220, y: y + 620 });

      embedMsg(gb, msgErr, {
        title: `{${t}_res.response.title}`,
        description: `{${t}_res.response.description}`,
        color: '#ef4444',
        ephemeral: true,
      }, { x: x + 440, y: y + 480 });
      gb.link(cmpImg.no, msgErr);
    }

    // 4. Ngay & Hop Dong Tuan (Back button when depth <= 2)
    if (!isLeafOnly && includeBack) {
      const t = nextTag('ttbk');
      const bId = `btn_${t}`;
      const apiStat = `api_${t}_s`;
      const msgEdit = `msg_${t}`;
      const bx = x + 620;
      gb.advBtn(bId, parentMsgId, btnCfg('Ngày & Hợp Đồng Tuần', '2', bId, '1', String(weight++), 'hide', 'user', 'su_quest_scroll'), { x: bx, y });
      apiAction(gb, apiStat, `${t}_sres`, 'GET', `${BACKEND_BASE}/api/quest/status/{user_id}?tab=daily&username={user_displayName}&avatar={user_icon}`, '', { x: bx, y: y + 130 });
      embedMsg(gb, msgEdit, {
        title: `{${t}_sres.response.embed_title}`,
        description: `{${t}_sres.response.message}`,
        color: '#06b6d4',
        editId: boardEditId,
      }, { x: bx, y: y + 260 });
      gb.chain([bId, apiStat, msgEdit]);
      attachHomeButtons(msgEdit, depth + 1, {
        includeClaimDaily: true,
        includeClaimWeekly: true,
        includeTabs: allowHomeTabsOnBack && depth === 0,
        boardEditId,
        x: bx,
        y: y + 410,
      });
    }
  }

  function attachTowerButtons(parentMsgId, depth, { includeReset = true, includeBack = true, allowHomeTabsOnBack = false, boardEditId = 'nv_board_msg', x = 880, y = 1480 } = {}) {
    if (depth > 3) return;
    let weight = 1;

    // 1. Quay lai Ngay & Hop Dong Tuan (Edit tai cho)
    if (includeBack && depth <= 2) {
      const t = nextTag('nvbk');
      const bId = `btn_${t}`;
      const apiStat = `api_${t}_s`;
      const msgEdit = `msg_${t}`;

      gb.advBtn(bId, parentMsgId, btnCfg('Ngày & Hợp Đồng Tuần', '1', bId, '1', String(weight++), 'hide', 'user', 'su_quest_scroll'), { x: x - 160, y });
      apiAction(gb, apiStat, `${t}_sres`, 'GET', `${BACKEND_BASE}/api/quest/status/{user_id}?tab=daily&username={user_displayName}&avatar={user_icon}`, '', { x: x - 160, y: y + 130 });
      embedMsg(gb, msgEdit, {
        title: `{${t}_sres.response.embed_title}`,
        description: `{${t}_sres.response.message}`,
        color: '#06b6d4',
        editId: boardEditId,
      }, { x: x - 160, y: y + 260 });
      gb.chain([bId, apiStat, msgEdit]);

      attachHomeButtons(msgEdit, depth + 1, {
        includeClaimDaily: true,
        includeClaimWeekly: true,
        includeTabs: allowHomeTabsOnBack && depth === 0,
        boardEditId,
        x: x - 160,
        y: y + 410,
      });
    }

    // 2. Hoi Luot Thap (POST reset -> success == 'true' ? GET tab=tower -> edit boardEditId : ephemeral reply)
    if (includeReset && depth <= 2) {
      const t = nextTag('nvrs');
      const bId = `btn_${t}`;
      const apiRst = `api_${t}_r`;
      const cOkId = `cmp_${t}_ok`;
      const apiStat = `api_${t}_s`;
      const msgEdit = `msg_${t}`;
      const msgErr = `msg_${t}_err`;

      gb.advBtn(bId, parentMsgId, btnCfg('Hồi Lượt Tháp', '2', bId, '1', String(weight++), 'hide', 'user', 'tower_reset_card'), { x: x + 160, y });
      apiAction(gb, apiRst, `${t}_rres`, 'POST', `${BACKEND_BASE}/api/quest/tower/reset`, '{"userId":"{user_id}","username":"{user_displayName}","avatarUrl":"{user_icon}"}', { x: x + 160, y: y + 130 });
      const cmpOk = gb.cmp(cOkId, `{${t}_rres.response.success}`, 'true', 'equal_to', { ignoreCase: true }, { x: x + 160, y: y + 260 });
      gb.chain([bId, apiRst, cmpOk.condId]);

      apiAction(gb, apiStat, `${t}_sres`, 'GET', `${BACKEND_BASE}/api/quest/status/{user_id}?tab=tower&username={user_displayName}&avatar={user_icon}`, '', { x: x + 60, y: y + 400 });
      gb.link(cmpOk.yes, apiStat);
      embedMsg(gb, msgEdit, {
        title: `{${t}_sres.response.embed_title}`,
        description: `{${t}_rres.response.message}\n────────────────────────\n{${t}_sres.response.message}`,
        color: '#f59e0b',
        editId: boardEditId,
      }, { x: x + 60, y: y + 530 });
      gb.link(apiStat, msgEdit);
      attachTowerButtons(msgEdit, Math.min(2, depth + 1), { includeReset: false, includeBack: true, allowHomeTabsOnBack: false, boardEditId, x: x + 60, y: y + 680 });

      embedMsg(gb, msgErr, {
        title: `${uidEm('tower_reset_card')} HỒI LƯỢT THÁP THẤT BẠI`,
        description: `{${t}_rres.response.message}`,
        color: '#ef4444',
        ephemeral: true,
      }, { x: x + 280, y: y + 400 });
      gb.link(cmpOk.no, msgErr);
    }
  }

  // Direct slash /nhiemvu hanh_dong:team_tower
  apiAction(gb, 'nv_api_team_tw_slash', 'nv_tts_res', 'GET', `${BACKEND_BASE}/api/team-tower/hub/{user_id}?username={user_displayName}&avatar={user_icon}`, '', { x: 480, y: 500 });
  gb.link(brTeamTw, 'nv_api_team_tw_slash');
  const nvTeamTwOk = attachUpdateAckBranch(gb, 'nvtt_s', 'nv_api_team_tw_slash', 'nv_tts_res', { x: 480, y: 660 });
  const nvTeamTwMsg = embedMsg(gb, 'nv_tts_msg', {
    title: '{nv_tts_res.response.title}',
    description: '{nv_tts_res.response.description}',
    imageUrl: '{nv_tts_res.response.banner_image_url}',
    color: '#f59e0b',
    actionId: 'nv_tts_msg',
  }, { x: 480, y: 860 });
  gb.link(nvTeamTwOk, nvTeamTwMsg);
  attachTeamTowerButtons(nvTeamTwMsg, 0, { allowHomeTabsOnBack: true, boardEditId: 'nv_tts_msg', x: 480, y: 1080 });

  // Default combined board view (Hang Ngay + Hop Dong Tuan + buttons for Thap 1000 & Tam Thu Than Thap)
  apiAction(gb, 'nv_api_status', 'nv_res', 'GET', `${BACKEND_BASE}/api/quest/status/{user_id}?tab=daily&username={user_displayName}&avatar={user_icon}`, '', { x: 1100, y: 500 });
  gb.link(brStatus, 'nv_api_status');
  const nvStatusOk = attachUpdateAckBranch(gb, 'nvs', 'nv_api_status', 'nv_res', { x: 1100, y: 660 });
  const boardMsg = embedMsg(gb, 'nv_board_msg', {
    title: '{nv_res.response.embed_title}',
    description: '{nv_res.response.message}',
    color: '#06b6d4',
    actionId: 'nv_board_msg',
  }, { x: 1100, y: 860 });
  gb.link(nvStatusOk, boardMsg);

  function attachHomeButtons(parentMsgId, depth, { includeClaimDaily = true, includeClaimWeekly = true, includeTabs = true, boardEditId = 'nv_board_msg', x = 1100, y = 1080 } = {}) {
    if (depth > 2) return;
    let weight = 1;

    if (includeClaimDaily) {
      const t = nextTag('nvcd');
      const bId = `btn_${t}`;
      const apiClaim = `api_${t}_c`;
      const apiStat = `api_${t}_s`;
      const msgEdit = `msg_${t}`;
      const bx = x - 360;

      gb.advBtn(bId, parentMsgId, btnCfg('Nhận Thưởng Ngày', '3', bId, '1', String(weight++), 'hide', 'user', 'su_linhthach'), { x: bx, y });
      apiAction(gb, apiClaim, `${t}_cres`, 'POST', `${BACKEND_BASE}/api/quest/claim`, '{"userId":"{user_id}","username":"{user_displayName}","avatarUrl":"{user_icon}"}', { x: bx, y: y + 130 });
      apiAction(gb, apiStat, `${t}_sres`, 'GET', `${BACKEND_BASE}/api/quest/status/{user_id}?tab=daily&username={user_displayName}&avatar={user_icon}`, '', { x: bx, y: y + 260 });
      embedMsg(gb, msgEdit, {
        title: `{${t}_sres.response.embed_title}`,
        description: `{${t}_cres.response.message}\n────────────────────────\n{${t}_sres.response.message}`,
        color: '#10b981',
        editId: boardEditId,
      }, { x: bx, y: y + 390 });
      gb.chain([bId, apiClaim, apiStat, msgEdit]);
      attachHomeButtons(msgEdit, depth + 1, { includeClaimDaily: false, includeClaimWeekly, includeTabs, boardEditId, x: bx, y: y + 540 });
    }

    if (includeClaimWeekly) {
      const t = nextTag('nvcw');
      const bId = `btn_${t}`;
      const apiClaim = `api_${t}_c`;
      const apiStat = `api_${t}_s`;
      const msgEdit = `msg_${t}`;
      const bx = x - 100;

      gb.advBtn(bId, parentMsgId, btnCfg('Nhận Thưởng Tuần', '1', bId, '1', String(weight++), 'hide', 'user', 'su_wiki_scroll'), { x: bx, y });
      apiAction(gb, apiClaim, `${t}_cres`, 'POST', `${BACKEND_BASE}/api/quest/claim-weekly`, '{"userId":"{user_id}","username":"{user_displayName}","avatarUrl":"{user_icon}"}', { x: bx, y: y + 130 });
      apiAction(gb, apiStat, `${t}_sres`, 'GET', `${BACKEND_BASE}/api/quest/status/{user_id}?tab=daily&username={user_displayName}&avatar={user_icon}`, '', { x: bx, y: y + 260 });
      embedMsg(gb, msgEdit, {
        title: `{${t}_sres.response.embed_title}`,
        description: `{${t}_cres.response.message}\n────────────────────────\n{${t}_sres.response.message}`,
        color: '#a855f7',
        editId: boardEditId,
      }, { x: bx, y: y + 390 });
      gb.chain([bId, apiClaim, apiStat, msgEdit]);
      attachHomeButtons(msgEdit, depth + 1, { includeClaimDaily, includeClaimWeekly: false, includeTabs, boardEditId, x: bx, y: y + 540 });
    }

    // Tab 3: Thap 1000 Tang (Solo Tower)
    if (includeTabs) {
      const t = nextTag('nvtw');
      const bId = `btn_${t}`;
      const apiStat = `api_${t}_s`;
      const msgEdit = `msg_${t}`;
      const bx = x + 160;

      gb.advBtn(bId, parentMsgId, btnCfg('Tháp 1000 Tầng', '2', bId, '1', String(weight++), 'hide', 'user', 'su_arena'), { x: bx, y });
      apiAction(gb, apiStat, `${t}_tres`, 'GET', `${BACKEND_BASE}/api/quest/status/{user_id}?tab=tower&username={user_displayName}&avatar={user_icon}`, '', { x: bx, y: y + 130 });
      embedMsg(gb, msgEdit, {
        title: `{${t}_tres.response.embed_title}`,
        description: `{${t}_tres.response.message}`,
        color: '#f59e0b',
        editId: boardEditId,
      }, { x: bx, y: y + 260 });
      gb.chain([bId, apiStat, msgEdit]);
      attachTowerButtons(msgEdit, depth, { includeReset: true, includeBack: true, allowHomeTabsOnBack: false, boardEditId, x: bx, y: y + 400 });
    }

    // Tab 4: Tam Thu Than Thap
    if (includeTabs) {
      const t = nextTag('nvteam');
      const bId = `btn_${t}`;
      const apiHub = `api_${t}_hub`;
      const msgHub = `msg_${t}_hub`;
      const bx = x + 460;

      gb.advBtn(bId, parentMsgId, btnCfg('Tam Thú Thần Tháp', '4', bId, '1', String(weight++), 'hide', 'user', 'v22_tri_beast_tower_crest'), { x: bx, y });
      apiAction(gb, apiHub, `${t}_res`, 'GET', `${BACKEND_BASE}/api/team-tower/hub/{user_id}?username={user_displayName}&avatar={user_icon}`, '', { x: bx, y: y + 130 });
      embedMsg(gb, msgHub, {
        title: `{${t}_res.response.title}`,
        description: `{${t}_res.response.description}`,
        imageUrl: `{${t}_res.response.banner_image_url}`,
        color: '#f59e0b',
        editId: boardEditId,
      }, { x: bx, y: y + 260 });
      gb.chain([bId, apiHub, msgHub]);
      attachTeamTowerButtons(msgHub, depth, { allowHomeTabsOnBack: false, boardEditId, x: bx, y: y + 420 });
    }
  }

  attachTowerButtons(nvTvMsg, 0, { includeReset: true, includeBack: true, allowHomeTabsOnBack: true, boardEditId: 'nv_tv_msg', x: 0, y: 1080 });
  attachHomeButtons(nvWvMsg, 2, { includeClaimDaily: false, includeClaimWeekly: true, includeTabs: true, boardEditId: 'nv_wv_msg', x: 200, y: 1080 });
  attachHomeButtons(boardMsg, 0, { includeClaimDaily: true, includeClaimWeekly: true, includeTabs: true, boardEditId: 'nv_board_msg', x: 1100, y: 1080 });

  return { name: 'nhiemvu', kind: 'slash', groupId: PROFILE_GROUP_ID, enabled: true, elements: gb.elements() };
}

// ============================================================================
// Hardened Edge CDP Deployment (20s WS/HTTP timeout, 45s save poll, pre-backup, LZString verify)
// ============================================================================
function fetchJsonWithTimeout(url, timeoutMs = CDP_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        if (res.statusCode && res.statusCode >= 400) {
          reject(new Error(`HTTP ${res.statusCode} fetching ${url}`));
          return;
        }
        try {
          resolve(JSON.parse(data));
        } catch (err) {
          reject(new Error(`Invalid JSON from ${url}: ${err.message}`));
        }
      });
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`HTTP timeout fetching ${url} after ${timeoutMs}ms`));
    });
  });
}

async function cdpEval20s(expr, timeoutMs = CDP_TIMEOUT_MS) {
  const targets = await fetchJsonWithTimeout(CDP_LIST_URL, timeoutMs);
  const tab = targets.find((x) => x.type === 'page' && x.url && x.url.includes('dashboard.botghost.com'))
    || targets.find((x) => x.type === 'page' && x.url && x.url.includes('botghost.com'));
  if (!tab) throw new Error('No BotGhost tab found on Edge CDP 9222');

  return new Promise((resolve, reject) => {
    const ws = new WebSocket(tab.webSocketDebuggerUrl);
    let settled = false;
    const finish = (fn, arg) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { ws.close(); } catch {}
      fn(arg);
    };

    const timer = setTimeout(() => {
      finish(reject, new Error(`CDP WebSocket timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ id: 998, method: 'Emulation.setFocusEmulationEnabled', params: { enabled: true } }));
      ws.send(JSON.stringify({ id: 999, method: 'Page.bringToFront', params: {} }));
      ws.send(JSON.stringify({
        id: 1,
        method: 'Runtime.evaluate',
        params: { expression: expr, awaitPromise: true, returnByValue: true },
      }));
    });

    ws.addEventListener('message', (ev) => {
      const rawData = typeof ev.data === 'string' ? ev.data : ev.data.toString();
      let msg;
      try { msg = JSON.parse(rawData); } catch { return; }
      if (msg.id === 1) {
        if (msg.result?.exceptionDetails) {
          finish(reject, new Error('CDP Exception: ' + JSON.stringify(msg.result.exceptionDetails)));
        } else {
          finish(resolve, msg.result?.result?.value);
        }
      }
    });

    ws.addEventListener('error', (err) => finish(reject, err));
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

  const check = await cdpEval20s(probeExpr, CDP_TIMEOUT_MS);
  if (check?.hasStore && check?.hasCb) return check;

  await cdpEval20s(`(async () => {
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
  const after = await cdpEval20s(probeExpr, CDP_TIMEOUT_MS);
  if (!after?.hasStore || !after?.hasCb) {
    throw new Error(`CommandBuilder not mounted on BotGhost tab: ${JSON.stringify(after)}`);
  }
  return after;
}

async function scanBotGhostInventory() {
  const raw = await cdpEval20s(`(() => {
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

function resolveNodeOptionsFromInventory(elements, inventory) {
  const actMap = {
    wait_action: { title: 'Wait before running another action', description: 'Wait before running another action', isActionBlock: true },
    set_unique_variable: { title: 'Set a unique variable', description: 'Set a unique variable', isActionBlock: true },
    advanced_message: { title: 'Send or Edit a Message', description: 'Send or edit a message', isActionBlock: false },
    api_action: { title: 'Send an API Request', description: 'Send an API Request', isActionBlock: true },
    modal: { title: 'Show a Modal', description: 'Show a modal to the user', isActionBlock: false },
    role_add: { title: 'Add Roles', description: 'Adds one or more roles to a user', isActionBlock: false },
    role_remove: { title: 'Remove Roles', description: 'Removes one or more roles from a user', isActionBlock: false },
    loop: { title: 'Run a Loop', description: 'Run blocks again and again: a set number of times, for each item or member, or while something is true', isActionBlock: false },
  };
  const condMap = {
    comparison: { title: 'Compare values', description: 'Compare two values', isActionBlock: false },
  };
  const optMap = {
    string: { title: 'Text', description: 'A text option', isActionBlock: false },
    int: { title: 'Number', description: 'A number option', isActionBlock: false },
    user: { title: 'User', description: 'Select a member from the server', isActionBlock: false },
    channel: { title: 'Channel', description: 'Select a channel from the server', isActionBlock: false },
    role: { title: 'Role', description: 'Select a role from the server', isActionBlock: false },
    boolean: { title: 'Choice', description: 'A True or False option', isActionBlock: false },
    attachment: { title: 'Attachment', description: 'An attachment option', isActionBlock: false },
  };
  let liveErrOpts = { title: 'Error Handler', description: 'Handle errors that occur during the command execution' };

  for (const item of [...(inventory.slash || []), ...(inventory.event || []), ...(inventory.custom || [])]) {
    const raw = LZString.decompressFromBase64(item.compressed_tree);
    if (!raw) continue;
    let els;
    try { els = JSON.parse(raw); } catch { continue; }
    for (const el of els) {
      if (el.type === 'error' && el.data?.node_options?.title) liveErrOpts = el.data.node_options;
      if (el.type === 'action' && el.data?.data?.type && el.data?.node_options?.title) {
        const t = el.data.data.type;
        actMap[`${t}:${el.data.node_options.title}`] = el.data.node_options;
        if (!actMap[t] || el.data.node_options.title !== 'Delete Variable') actMap[t] = el.data.node_options;
      }
      if (el.type === 'condition' && el.data?.data?.condition_type && el.data?.node_options?.title) {
        condMap[el.data.data.condition_type] = el.data.node_options;
      }
      if (el.type === 'option' && el.data?.data?.type && el.data?.node_options?.title) {
        optMap[el.data.data.type] = el.data.node_options;
      }
    }
  }

  const missingOpts = [];
  const resolvedEls = elements.map((el) => {
    const copy = JSON.parse(JSON.stringify(el));
    if (copy.data?.node_options?.__LIVE_ERR__) {
      copy.data.node_options = JSON.parse(JSON.stringify(liveErrOpts));
    } else if (copy.data?.node_options?.__ACT_OPT__) {
      const k = copy.data.node_options.__ACT_OPT__;
      if (!actMap[k]) missingOpts.push(`act:${k}`);
      else copy.data.node_options = JSON.parse(JSON.stringify(actMap[k]));
    } else if (copy.data?.node_options?.__COND_OPT__) {
      const k = copy.data.node_options.__COND_OPT__;
      if (!condMap[k]) missingOpts.push(`cond:${k}`);
      else copy.data.node_options = JSON.parse(JSON.stringify(condMap[k]));
    } else if (copy.data?.node_options?.__OPT_TYPE__) {
      const t = copy.data.node_options.__OPT_TYPE__;
      if (!optMap[t]) missingOpts.push(`opt:${t}`);
      else copy.data.node_options = JSON.parse(JSON.stringify(optMap[t]));
    }
    return copy;
  });
  if (missingOpts.length) {
    throw new Error(`Missing node_options during live resolution: ${missingOpts.join(', ')}`);
  }
  return resolvedEls;
}

async function deployCommandViaHardenedCDP({ groupId = GA_GROUP_ID, name, elements, inventory }) {
  const resolvedEls = resolveNodeOptionsFromInventory(elements, inventory);
  const payloadJson = JSON.stringify({ kind: 'slash', name, groupId, elements: resolvedEls });

  const browserFn = async function (payloadStr) {
    const cfg = JSON.parse(payloadStr);
    const rootEl = document.getElementById('root') || document.body;
    const rk = Object.keys(rootEl).find(k => k.startsWith('__reactContainer') || k.startsWith('__reactFiber'));
    const findInFiber = (pred) => {
      const q = [rootEl[rk]], seen = new Set();
      while (q.length) {
        const n = q.shift();
        if (!n || seen.has(n)) continue;
        seen.add(n);
        const r = pred(n);
        if (r) return r;
        if (n.child) q.push(n.child);
        if (n.sibling) q.push(n.sibling);
      }
      return null;
    };

    const store = findInFiber(n => n.memoizedProps?.store?.getState ? n.memoizedProps.store : (n.stateNode?.getState ? n.stateNode : null));
    const cb = findInFiber(n => n.stateNode && typeof n.stateNode.validateSave === 'function' && typeof n.stateNode.buildCommand === 'function' ? n.stateNode : null);
    if (!store || !cb) return { ok: false, error: 'Missing store or CommandBuilder instance', url: location.href };

    const st0 = store.getState();
    const list = st0.data.bot.commands.slash?.commands || [];
    let targetIdx = null;
    if (Array.isArray(list)) {
      const found = list.findIndex(x => x && x.name === cfg.name);
      targetIdx = found >= 0 ? found : null;
    } else if (list && typeof list === 'object') {
      const foundEntry = Object.entries(list).find(([, x]) => x && x.name === cfg.name);
      if (foundEntry) {
        const [k] = foundEntry;
        targetIdx = Number.isNaN(Number(k)) ? k : Number(k);
      }
    }

    cb.props.setBuilderMode({
      mode: 'command',
      components: { Guild: true, Channel: true, User: true, Member: true, Interaction: true },
    });
    cb.props.setBuilderIndex(targetIdx);
    store.dispatch({ type: 'SET_GROUP_ID', payload: cfg.groupId ?? null });
    cb.props.setSelected(null);
    cb.props.setElements(cfg.elements);
    await new Promise(r => setTimeout(r, 350));

    const fitBtn = document.querySelector('.react-flow__controls-fitview');
    if (fitBtn) fitBtn.click();
    await new Promise(r => setTimeout(r, 150));

    const firstTestNode = cfg.elements.find(e => e.type === 'action' || e.type === 'condition');
    if (firstTestNode) {
      cb.props.setSelected(String(firstTestNode.id));
      await new Promise(r => setTimeout(r, 80));
      cb.props.setSelected(null);
      await new Promise(r => setTimeout(r, 80));
    }

    const probBtn = [...document.querySelectorAll('button')].find(b => /Problems|No problems/i.test(b.innerText || ''));
    const probText = probBtn ? probBtn.innerText.trim().replace(/\s+/g, ' ') : null;
    const canSave = cb.validateSave();

    if (!canSave || !probText || !/No problems/i.test(probText) || /Problems\s+[1-9]/.test(probText)) {
      if (probBtn && /Problems\s+[1-9]/.test(probText || '')) probBtn.click();
      await new Promise(r => setTimeout(r, 200));
      const stBad = store.getState();
      const invalidNodes = (stBad.builder.elements || [])
        .filter(e => e.data?.data && e.data.data.validated === false)
        .map(e => ({ id: e.id, type: e.data.data.type }));
      return { ok: false, blocked: true, canSave, probText, invalidNodes, name: cfg.name };
    }

    const beforeSave = store.getState().data.bot.last_save;
    const saveBtnRe = /^Save Command$/i;
    let saveBtn = null;
    for (let w = 0; w < 15; w++) {
      saveBtn = [...document.querySelectorAll('button')].find(b => saveBtnRe.test((b.innerText || '').trim()));
      if (saveBtn) break;
      await new Promise(r => setTimeout(r, 200));
    }
    if (saveBtn) {
      await new Promise(r => setTimeout(r, 250));
      saveBtn.click();
    } else if (typeof cb.save === 'function') {
      await cb.save();
    } else {
      return { ok: false, error: 'Save button not found', name: cfg.name, canSave, probText };
    }

    const findSaveErrorToast = () => {
      const nodes = [...document.querySelectorAll('[role="alert"], [role="dialog"], .Toastify__toast, [class*="toast"], [class*="alert"], [class*="notification"]')];
      for (const el of nodes) {
        const txt = (el.innerText || '').trim();
        if (/save\s*failed|failed\s*to\s*save|unauthorized|forbidden|permission\s*denied|error\s*saving|someone\s*saved\s*this\s*bot/i.test(txt)) {
          return txt.slice(0, 300);
        }
      }
      return null;
    };

    for (let i = 0; i < 140; i++) {
      await new Promise(r => setTimeout(r, 250));
      const errToast = findSaveErrorToast();
      if (errToast) {
        return {
          ok: false,
          saveFailed: true,
          toastText: errToast,
          name: cfg.name,
          probText,
          canSave,
          beforeSave,
          afterSave: store.getState().data.bot.last_save,
        };
      }
      const st = store.getState();
      if (i === 48 && st.data.bot.last_save === beforeSave) {
        if (typeof cb.save === 'function') {
          try { cb.save(); } catch {}
        } else {
          const retryBtn = [...document.querySelectorAll('button')].find(b => saveBtnRe.test((b.innerText || '').trim()) && !b.disabled);
          if (retryBtn) retryBtn.click();
        }
      }
      if (st.data.bot.last_save !== beforeSave) {
        let saveRequired = st.builder.builderSaveRequired ?? st.builder.saveRequired ?? false;
        for (let settle = 0; settle < 8 && saveRequired !== false; settle++) {
          await new Promise(r => setTimeout(r, 250));
          const stSettle = store.getState();
          saveRequired = stSettle.builder.builderSaveRequired ?? stSettle.builder.saveRequired ?? false;
        }
        const stDone = store.getState();
        const postProbBtn = [...document.querySelectorAll('button')].find(b => /Problems|No problems/i.test(b.innerText || ''));
        const postProbText = postProbBtn ? postProbBtn.innerText.trim().replace(/\s+/g, ' ') : probText;
        const postList = stDone.data.bot.commands.slash?.commands || [];
        const saved = Array.isArray(postList)
          ? postList.find(x => x && x.name === cfg.name)
          : Object.values(postList || {}).find(x => x && x.name === cfg.name);
        return {
          ok: Boolean(saved?.compressed_tree) && (stDone.builder.builderSaveRequired ?? stDone.builder.saveRequired ?? false) === false,
          name: cfg.name,
          probText: postProbText,
          canSave: cb.validateSave(),
          builderSaveRequired: stDone.builder.builderSaveRequired ?? stDone.builder.saveRequired ?? false,
          beforeSave,
          afterSave: stDone.data.bot.last_save,
          compressed_tree: saved?.compressed_tree || null,
          inputCount: cfg.elements.length,
        };
      }
    }

    const stEnd = store.getState();
    return {
      ok: false,
      timeout: true,
      name: cfg.name,
      probText,
      canSave,
      beforeSave,
      afterSave: stEnd.data.bot.last_save,
      builderSaveRequired: stEnd.builder.builderSaveRequired ?? stEnd.builder.saveRequired ?? null,
    };
  };

  const expr = `(${browserFn.toString()})(${JSON.stringify(payloadJson)})`;
  const res = await cdpEval20s(expr, CDP_SAVE_TIMEOUT_MS);
  if (!res?.ok || !res.compressed_tree) {
    throw new Error(`CDP save verification failed for /${name}: ${JSON.stringify({ ...res, compressed_tree: Boolean(res?.compressed_tree) })}`);
  }
  if (res.canSave !== true || res.builderSaveRequired !== false || !/No problems/i.test(res.probText || '')) {
    throw new Error(`UI post-save assertion failed for /${name}: ${JSON.stringify({ canSave: res.canSave, builderSaveRequired: res.builderSaveRequired, probText: res.probText })}`);
  }

  const decompressedJson = LZString.decompressFromBase64(res.compressed_tree);
  if (!decompressedJson) {
    throw new Error(`Post-save LZString decompress failed for /${name}`);
  }
  const decompressedEls = JSON.parse(decompressedJson);
  const { els: verifiedEls } = assertStrictBotGhostGraph(decompressedEls, `saved:/${name}`);

  return {
    ok: true,
    name: res.name,
    probText: res.probText,
    canSave: res.canSave,
    builderSaveRequired: res.builderSaveRequired,
    beforeSave: res.beforeSave,
    afterSave: res.afterSave,
    inputCount: res.inputCount,
    decompressedCount: verifiedEls.length,
  };
}

function assertStrictBotGhostGraph(cmd, label) {
  const els = cmd.elements || cmd;
  const errs = validateGraph(els);
  if (errs.length) {
    throw new Error(`[OFFLINE VALIDATION FAILED: ${label}] ${JSON.stringify(errs)}`);
  }

  const jsonStr = JSON.stringify(els);
  if (jsonStr.includes('onrender.com')) {
    throw new Error(`[${label}] Contains forbidden onrender.com URL`);
  }
  if (/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/u.test(jsonStr)) {
    throw new Error(`[${label}] Contains forbidden Unicode pictograph emoji`);
  }

  const apiNames = els
    .filter((e) => e.type === 'action' && e.data?.data?.type === 'api_action')
    .map((e) => e.data.data.name);
  if (new Set(apiNames).size !== apiNames.length) {
    throw new Error(`[${label}] Duplicate api_action name detected`);
  }

  for (const el of els) {
    if (el.type === 'action' && el.data?.data?.type === 'advanced_message' && el.data.data.useComponentsV2 && el.data.data.componentsV2Data) {
      const cLen = (el.data.data.componentsV2Data.components || []).length;
      if (cLen > 40) throw new Error(`[${label}] Node ${el.id} exceeds 40 ComponentsV2 (${cLen})`);
    }
    if (el.type === 'conditionChild') {
      const cd = el.data?.data;
      if (cd && (cd.type === 'matches_pattern' || cd.type === 'not_matches_pattern')) {
        const rErrs = validateRegexSafety(cd.comparison_value);
        if (rErrs.length) throw new Error(`[${label}] Regex error on ${el.id}: ${rErrs.join('; ')}`);
      }
    }
  }

  const comp = LZString.compressToBase64(jsonStr);
  const decomp = JSON.parse(LZString.decompressFromBase64(comp));
  if (!Array.isArray(decomp) || decomp.length !== els.length) {
    throw new Error(`[${label}] LZString roundtrip count mismatch`);
  }

  return { els, comp };
}

async function main() {
  const apply = process.argv.includes('--apply');
  const dryRun = process.argv.includes('--dry-run') || !apply;
  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const only = onlyArg ? onlyArg.slice('--only='.length).trim().toLowerCase() : 'all';

  const builders = {
    tienhoa: buildTienHoaV22Command,
    nhiemvu: buildNhiemvuV22Command,
  };

  const targets = only === 'all' ? Object.keys(builders) : only.split(',').map((s) => s.trim()).filter(Boolean);
  let preInventory = null;
  if (!dryRun) {
    await ensureBuilderMounted20s();
    preInventory = await scanBotGhostInventory();
    const backupPath = path.resolve(process.cwd(), BACKUP_REL_PATH);
    if (!fs.existsSync(backupPath) || process.argv.includes('--refresh-backup')) {
      fs.mkdirSync(path.dirname(backupPath), { recursive: true });
      fs.writeFileSync(backupPath, JSON.stringify(preInventory, null, 2), 'utf8');
      console.log(`[v2.2 backup] Saved pre-deploy compressed_tree backup to ${backupPath}`);
    }
  }

  for (const key of targets) {
    const fn = builders[key];
    if (!fn) throw new Error(`Unknown --only target: ${key}`);
    const cmd = fn();
    const { els, comp } = assertStrictBotGhostGraph(cmd, `/${cmd.name}`);
    console.log(`[v2.2 ${key}] Validated ${els.length} elements cleanly (compressed ${(comp.length / 1024).toFixed(1)} KB, dryRun=${dryRun}).`);

    if (!dryRun) {
      await ensureBuilderMounted20s();
      const res = await deployCommandViaHardenedCDP({
        groupId: cmd.groupId || GA_GROUP_ID,
        name: cmd.name,
        elements: els,
        inventory: preInventory,
      });
      console.log(`[DEPLOY /${cmd.name} RESULT]`, res);
      if (!res?.ok) process.exit(1);
    }
  }
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  main().catch((err) => {
    console.error('[deploy_v2_2_wave3_botghost ERROR]', err);
    process.exit(1);
  });
}
