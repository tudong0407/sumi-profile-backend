/**
 * scripts/deploy_v2_0_botghost.mjs
 * Triển khai SuMi Family Ver 2.0 lên BotGhost Dashboard qua Edge CDP (9222):
 *   1. Lệnh mới: /quanli (Components V2 + nút Thu Doanh Thu, Mở Ô, Nghỉ Phép, Sổ Khách Quý, Cẩm Nang, Modal Thao Tác, Link Wiki)
 *   2. Cập nhật /updates (v2.0 • +5.000 LT • +30.000 Ví Pet • +20 TT • +200 LQ • +1 Thẻ Chọn Thần Thoại)
 *   3. Cập nhật /tienhoa (gắn 3 nút Modal Ver 2.0 lên th_hub_msg: Hồn Nguyên, Tiến Hóa Vũ Khí, Chế Tạo Bình Tinh)
 *   4. Cập nhật AI Mention (kiến thức Ver 2.0, KHÔNG nhắc minigame 45%/55%)
 *   5. Global Sweep nút "Xác Nhận v1.9 (+Quà)" -> "Xác Nhận v2.0 (+Quà)" trên toàn bộ lệnh slash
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
const BACKEND_BASE = 'https://api.thodong.com';
const AI_MENTION_INT_ID = '4cc5db30-029c-4a55-86e6-6e6850012afd';
const AUTHOR_ONLY_MSG = 'Chỉ người gọi lệnh mới được thao tác trên bảng này! Hãy tự gọi lệnh của bạn nhé.';
const ACK_BTN_V19 = 'Xác Nhận v1.9 (+Quà)';
const ACK_BTN_V20 = 'Xác Nhận v2.0 (+Quà)';
const DRY_RUN = process.argv.includes('--dry-run');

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
      headers: [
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

function embedMsg(gb, id, { title = '', description = '', color = '#8b5cf6', editId = null, actionId = null, ephemeral = false }, pos = { x: 0, y: 0 }) {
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
        image: { url: '' },
        footer: { text: '', icon_url: '' },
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

function replaceAckLabels(elements) {
  let raw = JSON.stringify(elements);
  raw = raw.split(ACK_BTN_V19).join(ACK_BTN_V20);
  raw = raw.split('Tôi Đã Đọc & Xác Nhận (+500 LT)').join(ACK_BTN_V20);
  return JSON.parse(raw);
}

function buildQuanliCommand() {
  const gb = new GraphBuilder();
  const root = gb.rootSlash('quanli', 'Phố Thương Nghiệp Tiên Giới (/quanli) — Mở quán, Ví Bé & thu Linh Thạch', { ephemeral: false });
  gb.errorHandlerWait();

  const ack = embedMsg(gb, 'ql_ack', {
    title: `${em('su_sparkle')} Đang mở Phố Thương Nghiệp /quanli...`,
    description: 'Đang tải danh sách quán, mùa hiện tại và doanh thu của bạn...',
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

  // Row 1 buttons on hubMsg
  const bClaim = gb.advBtn('ql_btn_claim', hubMsg, btnCfg('Thu Doanh Thu', '3', 'ql_claim_all', '1', '1', 'hide', 'user', 'su_linhthach'), { x: -450, y: 740 });
  const bUnlock = gb.advBtn('ql_btn_unlock', hubMsg, btnCfg('Mở Khóa Ô Quán', '1', 'ql_unlock_slot', '1', '2', 'hide', 'user', 'su_sparkle'), { x: -150, y: 740 });
  const bVac = gb.advBtn('ql_btn_vac', hubMsg, btnCfg('Nghỉ Phép Quán', '2', 'ql_vacation', '1', '3', 'hide', 'user', 'su_pet_paw'), { x: 150, y: 740 });
  const bModal = gb.advBtn('ql_btn_modal', hubMsg, btnCfg('Thao Tác Quán', '1', 'ql_modal_open', '1', '4', 'hide', 'user', 'su_enchant_anvil'), { x: 450, y: 740 });

  // Row 2 buttons on hubMsg (includes Ví Bé & Tiêu Vặt + proper LINK button)
  const bWallet = gb.advBtn('ql_btn_wallet', hubMsg, btnCfg('Ví Bé & Tiêu Vặt', '4', 'ql_wallet_open', '2', '1', 'hide', 'user', 'pet_wallet_pouch'), { x: -450, y: 840 });
  const bLogs = gb.advBtn('ql_btn_logs', hubMsg, btnCfg('Sổ Khách Quý', '2', 'ql_logs', '2', '2', 'hide', 'user', 'shop_guestbook'), { x: -150, y: 840 });
  const bWiki = gb.advBtn('ql_btn_wiki', hubMsg, btnCfg('Cẩm Nang /quanli', '2', 'ql_wiki', '2', '3', 'hide', 'user', 'su_wiki_scroll'), { x: 150, y: 840 });
  const wikiEmoji = uidId('su_wiki_scroll');
  gb.advBtn('ql_btn_web', hubMsg, {
    label: 'Web Wiki /quanli',
    style: 'LINK',
    URL: 'https://wiki.thodong.com/quanli/',
    ...(wikiEmoji ? { emoji: { id: wikiEmoji, name: 'su_wiki_scroll', animated: false }, emoji_id: wikiEmoji } : {}),
    row: '2',
    weight: '4',
    orderComponent: true,
  }, { x: 450, y: 840 });

  const claimApi = apiAction(gb, 'ql_claim_api', 'ql_claim_res', 'POST', `${BACKEND_BASE}/api/quanli/action`, JSON.stringify({ userId: '{user_id}', action: 'claim_all' }), { x: -450, y: 980 });
  const claimMsg = embedMsg(gb, 'ql_claim_msg', { title: `${em('su_linhthach')} THU DOANH THU QUÁN`, description: '{ql_claim_res.response.message}', color: '#10b981', ephemeral: true }, { x: -450, y: 1120 });
  gb.chain([bClaim, claimApi, claimMsg]);

  const unlockApi = apiAction(gb, 'ql_unlock_api', 'ql_unlock_res', 'POST', `${BACKEND_BASE}/api/quanli/action`, JSON.stringify({ userId: '{user_id}', action: 'unlock_slot' }), { x: -150, y: 980 });
  const unlockMsg = embedMsg(gb, 'ql_unlock_msg', { title: `${em('su_sparkle')} MỞ KHÓA Ô QUÁN`, description: '{ql_unlock_res.response.message}', color: '#8b5cf6', ephemeral: true }, { x: -150, y: 1120 });
  gb.chain([bUnlock, unlockApi, unlockMsg]);

  const vacApi = apiAction(gb, 'ql_vac_api', 'ql_vac_res', 'POST', `${BACKEND_BASE}/api/quanli/action`, JSON.stringify({ userId: '{user_id}', action: 'vacation_toggle' }), { x: 150, y: 980 });
  const vacMsg = embedMsg(gb, 'ql_vac_msg', { title: `${em('su_pet_paw')} CHẾ ĐỘ NGHỈ PHÉP`, description: '{ql_vac_res.response.message}', color: '#f59e0b', ephemeral: true }, { x: 150, y: 1120 });
  gb.chain([bVac, vacApi, vacMsg]);

  const mNode = multiModalAct(gb, 'ql_modal_act', 'ql_m_action', 'Thao Tác Phố /quanli', [
    { label: 'Lệnh (upgrade/renovate/assign_staff/...)', variable: 'act', placeholder: 'upgrade | renovate | assign_staff | unassign_staff | supply | relief', required: true, defaultValue: 'upgrade' },
    { label: 'Mã hoặc STT Quán (vd: 1 hoặc shop_milk_tea)', variable: 'shop_id', placeholder: '1', required: false, defaultValue: '1' },
    { label: 'UID Pet (nếu xếp/rút nhân viên)', variable: 'pet_id', placeholder: 'VD: 123 (bỏ trống nếu không dùng)', required: false, defaultValue: '' },
    { label: 'Tham số phụ (axis / shopType / slotPos)', variable: 'extra', placeholder: 'cap | scale | shop_bbq | 1', required: false, defaultValue: '' },
  ], { x: 450, y: 980 });
  const mApi = apiAction(gb, 'ql_modal_api', 'ql_m_res', 'POST', `${BACKEND_BASE}/api/quanli/action`, JSON.stringify({
    userId: '{user_id}',
    action: '{ql_m_action.act}',
    shopId: '{ql_m_action.shop_id}',
    petId: '{ql_m_action.pet_id}',
    axis: '{ql_m_action.extra}',
    shopType: '{ql_m_action.extra}',
    newShopType: '{ql_m_action.extra}',
  }), { x: 450, y: 1120 });
  const mMsg = embedMsg(gb, 'ql_modal_msg', { title: `${em('su_enchant_anvil')} KẾT QUẢ THAO TÁC /QUANLI`, description: '{ql_m_res.response.message}', color: '#ec4899', ephemeral: true }, { x: 450, y: 1260 });
  gb.chain([bModal, mNode, mApi, mMsg]);

  const wNode = multiModalAct(gb, 'ql_wallet_act', 'ql_m_wallet', 'Ví Bé & Tiêu Vặt Linh Thú', [
    { label: 'Thao tác (deposit/withdraw/allowance/logs)', variable: 'mode', placeholder: 'deposit | withdraw | allowance | logs', required: true, defaultValue: 'deposit' },
    { label: 'Số LT nạp/rút HOẶC mức (off/min/cp/max)', variable: 'val', placeholder: 'VD: 5000 hoặc max', required: false, defaultValue: '5000' },
    { label: 'UID Pet (bỏ trống = Pet chính ra trận)', variable: 'pet_id', placeholder: 'Bỏ trống nếu dùng Pet chính', required: false, defaultValue: '' },
  ], { x: -450, y: 1280 });
  const wApi = apiAction(gb, 'ql_wallet_api', 'ql_wallet_res', 'POST', `${BACKEND_BASE}/api/quanli/action`, JSON.stringify({
    userId: '{user_id}',
    action: '{ql_m_wallet.mode}',
    amount_lt: '{ql_m_wallet.val}',
    mode: '{ql_m_wallet.val}',
    pet_id: '{ql_m_wallet.pet_id}',
  }), { x: -450, y: 1410 });
  const wMsg = embedMsg(gb, 'ql_wallet_msg', { title: `${em('pet_wallet_pouch', em('su_linhthach'))} VÍ BÉ & TIÊU VẶT`, description: '{ql_wallet_res.response.message}', color: '#f43f5e', ephemeral: true }, { x: -450, y: 1540 });
  gb.chain([bWallet, wNode, wApi, wMsg]);

  const logsApi = apiAction(gb, 'ql_logs_api', 'ql_logs_res', 'POST', `${BACKEND_BASE}/api/quanli/logs`, JSON.stringify({ userId: '{user_id}' }), { x: -150, y: 1280 });
  const logsMsg = embedMsg(gb, 'ql_logs_msg', { title: '{ql_logs_res.response.title}', description: '{ql_logs_res.response.message}', color: '#6366f1', ephemeral: true }, { x: -150, y: 1410 });
  gb.chain([bLogs, logsApi, logsMsg]);

  const wikiApi = apiAction(gb, 'ql_wiki_api', 'ql_wiki_res', 'POST', `${BACKEND_BASE}/api/quanli/wiki`, '{}', { x: 150, y: 1280 });
  const wikiMsg = embedMsg(gb, 'ql_wiki_msg', { title: '{ql_wiki_res.response.title}', description: '{ql_wiki_res.response.message}', color: '#14b8a6', ephemeral: true }, { x: 150, y: 1410 });
  gb.chain([bWiki, wikiApi, wikiMsg]);

  return { name: 'quanli', kind: 'slash', groupId: PROFILE_GROUP_ID, enabled: true, elements: replaceAckLabels(gb.elements()) };
}

function patchUpdatesTreeV20(elements) {
  const cleaned = replaceAckLabels(elements).filter((el) => {
    const id = String(el.id || '');
    const src = String(el.source || '');
    const tgt = String(el.target || '');
    return !id.includes('upds_btn_wiki') && !src.includes('upds_btn_wiki') && !tgt.includes('upds_btn_wiki');
  });
  for (const el of cleaned) {
    if (el.type === 'slashCommand') {
      el.data.description = 'Xem bản cập nhật mới nhất (v2.0 • +5k LT, +30k Ví Pet, +20 TT, +200 LQ, +1 Thẻ Mythic) & lịch sử';
    }
    if (el.type === 'slashCommandOption' && el.data?.name === 'phien_ban') {
      const choices = Array.isArray(el.data.choices) ? el.data.choices : [];
      if (!choices.some((c) => c.value === '2.0')) {
        choices.unshift({ name: 'v2.0 — Khai Nguyên Hồn Nguyên, Phố /quanli & Vũ Khí Chân Thần (Mới nhất)', value: '2.0' });
        el.data.choices = choices.slice(0, 25);
      }
    }
    if (el.id === 'btn_upds_claim_1' && el.data?.data) {
      el.data.data.label = 'Nhận Quà v2.0 (+5k LT & Thẻ)';
    }
    const raw = JSON.stringify(el);
    if (raw.includes('version=1.9') || raw.includes('"1.9"')) {
      Object.assign(el, JSON.parse(raw.split('version=1.9').join('version=2.0')));
    }
  }
  const gb = new GraphBuilder();
  const wikiEmoji = uidId('su_wiki_scroll');
  const targets = [
    { msgId: 'upds_msg_0', btnId: 'upds_btn_wiki_0', row: '3', dx: 340, dy: 160 },
    { msgId: 'upds_p1_msg', btnId: 'upds_btn_wiki_1', row: '1', dx: 0, dy: 150 },
    { msgId: 'upds_p2_msg', btnId: 'upds_btn_wiki_2', row: '1', dx: 0, dy: 150 },
  ];
  for (const t of targets) {
    const msg = cleaned.find((e) => e.id === t.msgId);
    if (!msg) continue;
    gb.advBtn(t.btnId, t.msgId, {
      label: 'Mở Web Wiki SuMi',
      style: 'LINK',
      URL: 'https://wiki.thodong.com/',
      ...(wikiEmoji ? { emoji: { id: wikiEmoji, name: 'su_wiki_scroll', animated: false }, emoji_id: wikiEmoji } : {}),
      row: t.row,
      weight: '1',
      orderComponent: true,
    }, { x: (msg.position?.x || 0) + t.dx, y: (msg.position?.y || 0) + t.dy });
  }
  return [...cleaned, ...gb.elements()];
}

function patchWikiTreeV20(elements) {
  const cloned = JSON.parse(JSON.stringify(elements));
  const hub = cloned.find((e) => e.id === 'msg_wiki_v2_hub');
  const comps = hub?.data?.data?.componentsV2Data?.components;
  if (Array.isArray(comps)) {
    const filtered = comps.filter((c) => c.id !== 'comp_wiki_v2_row_web' && c.parent_id !== 'comp_wiki_v2_row_web');
    const rowId = 'comp_wiki_v2_row_web';
    const wikiEmoji = uidId('su_wiki_scroll');
    const qlEmoji = uidId('su_sparkle');
    filtered.push(
      { id: rowId, type: 'action_row', parent_id: null, data: { components: [] } },
      {
        id: 'comp_wiki_v2_btn_web',
        type: 'button',
        parent_id: rowId,
        data: {
          node_options: { title: 'Button', description: 'ComponentsV2 button', v2ComponentId: 'comp_wiki_v2_btn_web', v2ParentId: rowId },
          data: {
            type: 'button',
            label: 'Mở Web Wiki SuMi',
            style: 'LINK',
            URL: 'https://wiki.thodong.com/',
            v2ComponentId: 'comp_wiki_v2_btn_web',
            validated: true,
            ...(wikiEmoji ? { emoji_id: wikiEmoji } : {}),
          },
          __selected: false,
        },
      },
      {
        id: 'comp_wiki_v2_btn_qlweb',
        type: 'button',
        parent_id: rowId,
        data: {
          node_options: { title: 'Button', description: 'ComponentsV2 button', v2ComponentId: 'comp_wiki_v2_btn_qlweb', v2ParentId: rowId },
          data: {
            type: 'button',
            label: 'Phố Thương Mại /quanli',
            style: 'LINK',
            URL: 'https://wiki.thodong.com/quanli/',
            v2ComponentId: 'comp_wiki_v2_btn_qlweb',
            validated: true,
            ...(qlEmoji ? { emoji_id: qlEmoji } : {}),
          },
          __selected: false,
        },
      },
    );
    hub.data.data.componentsV2Data.components = filtered;
  }
  return cloned;
}

function patchTienhoaTreeV20(elements) {
  const cleaned = replaceAckLabels(elements).filter((el) => {
    const id = String(el.id || '');
    const src = String(el.source || '');
    const tgt = String(el.target || '');
    return !id.startsWith('th_v2_') && !src.startsWith('th_v2_') && !tgt.startsWith('th_v2_');
  });
  const hubMsg = cleaned.find((e) => e.id === 'th_hub_msg');
  if (!hubMsg) return cleaned;

  const gb = new GraphBuilder();
  const bx = hubMsg.position?.x || 0;
  const by = (hubMsg.position?.y || 600) + 180;

  // 1. Hồn Nguyên Modal
  const bHn = gb.advBtn('th_v2_btn_hn', 'th_hub_msg', btnCfg('Tiến Hóa Hồn Nguyên', '4', 'th_v2_hn', '1', '1', 'hide', 'user', 'su_sparkle'), { x: bx - 320, y: by });
  const mHn = multiModalAct(gb, 'th_v2_m_hn', 'th_v2_m_hn', 'Tiến Hóa Hồn Nguyên (Ver 2.0)', [
    { label: 'UID Pet cần tiến hóa (vd: 45)', variable: 'pet_id', placeholder: 'Nhập UID Pet...', required: true },
    { label: 'Hoặc mã Pet Type (tùy chọn)', variable: 'pet_type', placeholder: 'Bỏ trống nếu đã nhập UID', required: false, defaultValue: '' },
  ], { x: bx - 320, y: by + 130 });
  const aHn = apiAction(gb, 'th_v2_api_hn', 'th_hn_res', 'POST', `${BACKEND_BASE}/api/evolution/hon-nguyen`, JSON.stringify({
    userId: '{user_id}', petId: '{th_v2_m_hn.pet_id}', petType: '{th_v2_m_hn.pet_type}',
  }), { x: bx - 320, y: by + 260 });
  const msgHn = embedMsg(gb, 'th_v2_msg_hn', { title: `${em('su_sparkle')} TIẾN HÓA HỒN NGUYÊN`, description: '{th_hn_res.response.message}', color: '#f43f5e', ephemeral: true }, { x: bx - 320, y: by + 390 });
  gb.chain([bHn, mHn, aHn, msgHn]);

  // 2. Tiến Hóa Vũ Khí Modal
  const bWp = gb.advBtn('th_v2_btn_wp', 'th_hub_msg', btnCfg('Tiến Hóa Vũ Khí', '1', 'th_v2_wp', '1', '2', 'hide', 'user', 'su_crossed_swords'), { x: bx, y: by });
  const mWp = multiModalAct(gb, 'th_v2_m_wp', 'th_v2_m_wp', 'Tiến Hóa Vũ Khí Chân Thần', [
    { label: 'UID hoặc Mã Vũ Khí cần nâng', variable: 'item_id', placeholder: 'Nhập UID/ID vũ khí...', required: true },
    { label: 'UID Vũ Khí Hiến Tế (tùy chọn)', variable: 'sac_id', placeholder: 'Nếu cần hiến tế phôi', required: false, defaultValue: '' },
  ], { x: bx, y: by + 130 });
  const aWp = apiAction(gb, 'th_v2_api_wp', 'th_wp_res', 'POST', `${BACKEND_BASE}/api/evolution/weapon`, JSON.stringify({
    userId: '{user_id}', itemId: '{th_v2_m_wp.item_id}', sacrificeItemId: '{th_v2_m_wp.sac_id}',
  }), { x: bx, y: by + 260 });
  const msgWp = embedMsg(gb, 'th_v2_msg_wp', { title: `${em('su_crossed_swords')} TIẾN HÓA VŨ KHÍ`, description: '{th_wp_res.response.message}', color: '#8b5cf6', ephemeral: true }, { x: bx, y: by + 390 });
  gb.chain([bWp, mWp, aWp, msgWp]);

  // 3. Chế Tạo Bình Tinh Modal
  const bBt = gb.advBtn('th_v2_btn_bt', 'th_hub_msg', btnCfg('Chế Tạo Bình Tinh', '3', 'th_v2_bt', '1', '3', 'hide', 'user', 'evo_crystal'), { x: bx + 320, y: by });
  const mBt = multiModalAct(gb, 'th_v2_m_bt', 'th_v2_m_bt', 'Chế Tạo Chân Thần Bình Tinh', [
    { label: 'UID Trang Bị Hiến Tế', variable: 'sac_id', placeholder: 'Nhập UID trang bị hiến tế...', required: true },
    { label: 'Mục tiêu chế tạo (tùy chọn)', variable: 'target', placeholder: 'chan_than_binh_tinh', required: false, defaultValue: 'chan_than_binh_tinh' },
  ], { x: bx + 320, y: by + 130 });
  const aBt = apiAction(gb, 'th_v2_api_bt', 'th_bt_res', 'POST', `${BACKEND_BASE}/api/evolution/craft-binh-tinh`, JSON.stringify({
    userId: '{user_id}', sacrificeItemId: '{th_v2_m_bt.sac_id}', targetAsset: '{th_v2_m_bt.target}',
  }), { x: bx + 320, y: by + 260 });
  const msgBt = embedMsg(gb, 'th_v2_msg_bt', { title: `${em('evo_crystal')} CHẾ TẠO BÌNH TINH`, description: '{th_bt_res.response.message}', color: '#10b981', ephemeral: true }, { x: bx + 320, y: by + 390 });
  gb.chain([bBt, mBt, aBt, msgBt]);

  return [...cleaned, ...gb.elements()];
}

function patchAiPromptV20(text) {
  return String(text || '').replace(/v1\.9/g, 'v2.0')
    + '\n\n[CẬP NHẬT v2.0 MỚI NHẤT]:\n'
    + '- Hồn Nguyên & Chân Thần: Khai mở 31 Linh Thú Hồn Nguyên (30 Thú Nhân + Cửu Vĩ Hồng Hồ) với 31 kỹ năng Genesis độc bản (Law 1 & Law 2), cùng 30 Vũ Khí Chân Thần tiến hóa tại chỗ giữ nguyên Khắc Ấn qua /tienhoa.\n'
    + '- /quanli (Phố Thương Nghiệp Tiên Giới): Mở & nâng cấp tối đa 12 quán theo 4 mùa Xuân/Hạ/Thu/Đông, xếp Linh Thú làm nhân viên hợp khẩu vị để nhận Linh Thạch, Độ Thiện Cảm (300–600/ngày) và Ví Tiêu Vặt Pet.\n'
    + '- Web Codex Chính Thức: https://wiki.thodong.com/ và https://wiki.thodong.com/quanli/ tra cứu full chỉ số, khẩu vị 231 Pet, 304 Pháp Bảo, 204 Lãnh Địa/Thần Thức/Thần Cảnh.\n'
    + '- Tái cân bằng Meta v2.0: Hyperbolic DEF (K=10.000), Hỗn Độn/Hư Không 60% xuyên Giáp, Khiên Chuyên Biệt chống DoT, Mệt Mỏi Hồi Máu từ hiệp 8, Lướt (Graze 50% ST) & Tháp 500 tầng tăng thưởng mốc 100..500.';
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
      if (n.memoizedProps?.store?.getState?.()?.data?.bot?.commands?.slash) store = n.memoizedProps.store;
      if (!store && n.stateNode?.store?.getState?.()?.data?.bot?.commands?.slash) store = n.stateNode.store;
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
  const onlySet = onlyArg ? new Set(onlyArg.slice('--only='.length).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)) : null;

  let specs = (!onlySet || onlySet.has('quanli')) ? [buildQuanliCommand()] : [];
  for (const sp of specs) {
    if (JSON.stringify(sp.elements).includes('{user.id}')) throw new Error(`Invalid {user.id} in ${sp.name}`);
    validateGraph(sp.elements);
    validateRegexSafety(sp.elements);
    console.log(`[VALIDATED] slash:${sp.name} (${sp.elements.length} els)`);
  }

  if (DRY_RUN) {
    console.log('[DRY-RUN OK] /quanli validated cleanly.');
    return;
  }

  const liveState = await fetchLiveState();
  const cmdMap = new Map(liveState.cmds.map((c) => [c.name, c]));

  if ((!onlySet || onlySet.has('updates')) && cmdMap.has('updates')) {
    const oldUpd = JSON.parse(LZString.decompressFromBase64(cmdMap.get('updates').compressed_tree));
    specs.push({ name: 'updates', kind: 'slash', groupId: cmdMap.get('updates').groupId || PROFILE_GROUP_ID, enabled: cmdMap.get('updates').enabled ?? true, elements: patchUpdatesTreeV20(oldUpd) });
  }
  if ((!onlySet || onlySet.has('wiki')) && cmdMap.has('wiki')) {
    const oldWiki = JSON.parse(LZString.decompressFromBase64(cmdMap.get('wiki').compressed_tree));
    specs.push({ name: 'wiki', kind: 'slash', groupId: cmdMap.get('wiki').groupId || PROFILE_GROUP_ID, enabled: cmdMap.get('wiki').enabled ?? true, elements: patchWikiTreeV20(oldWiki) });
  }
  if ((!onlySet || onlySet.has('tienhoa')) && cmdMap.has('tienhoa')) {
    const oldTh = JSON.parse(LZString.decompressFromBase64(cmdMap.get('tienhoa').compressed_tree));
    specs.push({ name: 'tienhoa', kind: 'slash', groupId: cmdMap.get('tienhoa').groupId || PROFILE_GROUP_ID, enabled: cmdMap.get('tienhoa').enabled ?? true, elements: patchTienhoaTreeV20(oldTh) });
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
          if (bodyObj?.systemInstruction?.parts?.[0]?.text && !bodyObj.systemInstruction.parts[0].text.includes('[CẬP NHẬT v2.0 MỚI NHẤT]')) {
            bodyObj.systemInstruction.parts[0].text = patchAiPromptV20(bodyObj.systemInstruction.parts[0].text);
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
      if (!raw || !raw.includes(ACK_BTN_V19)) continue;
      specs.push({ name: c.name, kind: 'slash', groupId: c.groupId || PROFILE_GROUP_ID, enabled: c.enabled ?? true, elements: JSON.parse(raw.split(ACK_BTN_V19).join(ACK_BTN_V20)) });
    }
  }

  console.log(`Deploying ${specs.length} Ver 2.0 BotGhost updates via Edge CDP...`);
  for (let i = 0; i < specs.length; i += 1) {
    const sp = specs[i];
    validateGraph(sp.elements);
    const res = await deployViaCDP({
      groupId: sp.groupId || PROFILE_GROUP_ID,
      mode: sp.kind,
      name: sp.name,
      elements: sp.elements,
      enabled: sp.enabled ?? true,
    });
    if (!res?.ok) throw new Error(`Deploy failed for ${sp.kind}:${sp.name} -> ${JSON.stringify(res)}`);
    console.log(`  [OK ${i + 1}/${specs.length}] ${sp.kind}:${sp.name} | prob=${res.probText} | canSave=${res.canSave} | builderSaveRequired=${res.builderSaveRequired}`);
    if (i + 1 < specs.length) await new Promise((r) => setTimeout(r, 600));
  }
  console.log('\n[DONE] Ver 2.0 BotGhost deployed & verified cleanly!');
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  main().catch((err) => {
    console.error('[deploy_v2_0_botghost] FAILED:', err);
    process.exit(1);
  });
}
